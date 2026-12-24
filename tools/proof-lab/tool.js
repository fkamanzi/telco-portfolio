/* Core-network helpers shared by the CO tools: ZIP uploads unpacked, PM loading with the APN/DNN folded into the
   measured object, node and DNN parsing, the node inventory, procedure KPI templates and daily baselines. */
TK.core = {};

TK.core.expand = async function (ctx, files) {
  const out = [];
  for (const f of files || []) {
    if (f.kind !== "zip") { out.push(f); continue; }
    let ents;
    try { ents = TK.zip.read(f.bytes); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
    let n = 0;
    for (const en of ents) {
      if (en.dir) continue;
      try { out.push(new TK.File(en.name.split("/").pop(), await en.bytes(), f.sample)); n++; } catch (e) { ctx.log(`${f.name} › ${en.name}: ${e.message}`, "e"); }
    }
    ctx.log(`${f.name}: ZIP, ${n} file(s) unpacked`);
  }
  return out;
};

TK.core.nodeOf = (obj) => {
  const s = String(obj); const m = /ManagedElement=([^,/]+)/i.exec(s) || /MeContext=([^,/]+)/i.exec(s);
  if (m) return m[1].trim();
  return s.split(/[,/|·]/)[0].replace(/^[A-Za-z]+=/, "").trim();
};
TK.core.dnnOf = (obj) => { const m = /(?:dnn|apn)[A-Za-z]*\s*[=:]\s*([^,/|·]+)/i.exec(String(obj)); return m ? m[1].trim() : ""; };
TK.core.label = (obj) => { const n = TK.core.nodeOf(obj), d = TK.core.dnnOf(obj); return d ? `${n} · ${d}` : n; };
TK.core.TYPES = /^(MME|AMF|SMF|UPF|PGW|SGW|GGSN|SGSN|HSS|UDM|UDR|AUSF|PCF|PCRF|NRF|NSSF|SCP|SEPP|P-?CSCF|S-?CSCF|I-?CSCF|TAS|MSC|MSS|MGW|STP|DRA|DEA|DSC|CHF|OCS|HLR|SMSC|BSF|NEF)/i;
TK.core.typeOf = (node, inv) => {
  const i = inv && inv.get(node); if (i && i.type) return i.type.toUpperCase();
  const m = TK.core.TYPES.exec(String(node)); return m ? m[1].toUpperCase().replace(/^([PSI])-?CSCF/, "$1-CSCF") : "NF";
};

/* PM from 3GPP XML, wide or long CSV/XLSX; rows keep their own granularity */
TK.core.loadPm = async function (ctx, files) {
  const rows = []; const meta = { files: [], formats: new Set(), vendors: new Set(), releases: new Map(), perFile: [] };
  for (const f of files) {
    let p; const st = TK.time.stats; const s0 = { w: st.withZone, n: st.noZone, o: Object.assign({}, st.offsets) };
    try { p = await f.pm(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
    if (!f._c.tstat) { const o = {}; for (const k in st.offsets) { const d = st.offsets[k] - (s0.o[k] || 0); if (d) o[k] = d; } f._c.tstat = { withZone: st.withZone - s0.w, noZone: st.noZone - s0.n, offsets: o }; }
    const ts_ = f._c.tstat; meta.tz = meta.tz || { withZone: 0, noZone: 0, offsets: {} }; meta.tz.withZone += ts_.withZone; meta.tz.noZone += ts_.noZone; for (const k in ts_.offsets) meta.tz.offsets[k] = (meta.tz.offsets[k] || 0) + ts_.offsets[k];
    const n0 = rows.length; let noTime = 0;
    // a file without a stated granularity takes it from the spacing of its own timestamps, per object
    if (p.rows.length && p.rows.every((r) => !r.dur)) {
      const step = new Map();
      for (const [obj, rs] of TK.groupBy(p.rows.filter((r) => Number.isFinite(r.t)), (r) => String(r.obj))) {
        const ts = TK.uniq(rs.map((r) => r.t)).sort((a, b) => a - b); const d = []; for (let i = 1; i < ts.length; i++) d.push((ts[i] - ts[i - 1]) / 1000);
        const m = TK.median(d); if (Number.isFinite(m) && m > 0) step.set(obj, [60, 300, 600, 900, 1800, 3600, 86400].reduce((b, x) => (Math.abs(x - m) < Math.abs(b - m) ? x : b), 900));
      }
      p.rows.forEach((r) => { if (step.has(String(r.obj))) r.dur = step.get(String(r.obj)); });
    }
    for (const r of p.rows) {
      if (!Number.isFinite(r.t)) { noTime++; continue; }
      let obj = String(r.obj); const ex = r.extra || {};
      const dk = Object.keys(ex).find((k) => /^(apn|dnn|apn[ _]?name|dnn[ _]?name|data[ _]?network([ _]?name)?)$/i.test(k));
      if (dk && String(ex[dk]).trim() && !TK.core.dnnOf(obj)) obj += ",Dnn=" + String(ex[dk]).trim();
      rows.push({ t: r.t, obj, counter: r.counter, value: r.value, dur: r.dur || 900, suspect: r.suspect });
    }
    const fmt = p.meta && p.meta.format ? p.meta.format : "table";
    meta.files.push(f.name); meta.formats.add(fmt);
    if (p.meta && p.meta.vendor) meta.vendors.add(p.meta.vendor);
    if (p.meta && p.meta.elements) p.meta.elements.forEach((e) => { if (e.sw) meta.releases.set(TK.core.nodeOf(e.dn), e.sw); });
    meta.perFile.push({ name: f.name, format: fmt, rows: rows.length - n0, noTime, counters: (p.counters || []).length });
  }
  const seen = new Set(); const clean = []; let dup = 0;
  for (const r of rows) { const k = r.obj + "|" + r.t + "|" + r.counter; if (seen.has(k)) { dup++; continue; } seen.add(k); clean.push(r); }
  const times = TK.uniq(clean.map((r) => r.t)).sort((a, b) => a - b);
  return { rows: clean, counters: TK.uniq(clean.map((r) => r.counter)), objs: TK.uniq(clean.map((r) => r.obj)), times, dup,
    nil: clean.filter((r) => !Number.isFinite(r.value)).length, gaps: TK.core.gaps(clean), meta, from: times[0], to: times[times.length - 1],
    steps: TK.uniq(clean.map((r) => r.dur)).sort((a, b) => a - b) };
};
/* missing intervals per object, each object on its own granularity */
TK.core.gaps = (rows) => {
  const list = []; let total = 0;
  for (const [obj, rs] of TK.groupBy(rows, (r) => r.obj)) {
    const step = TK.median(rs.map((r) => r.dur)) || 900; const ts = TK.uniq(rs.map((r) => r.t)).sort((a, b) => a - b);
    for (let i = 1; i < ts.length; i++) { const miss = Math.round((ts[i] - ts[i - 1]) / (step * 1000)) - 1; if (miss > 0) { total += miss; list.push({ obj, from: ts[i - 1] + step * 1000, to: ts[i] - step * 1000, missing: miss, step }); } }
  }
  return { list, total };
};

/* node inventory: node, type, vendor, release, APN/DNN list */
TK.core.nodes = async function (files) {
  const map = new Map();
  for (const f of files || []) {
    const tb = await f.table();
    const ni = tb.idx([/^(node|ne|ne[ _]?name|node[ _]?name|name|element|nf|function|host)$/i, /node|name/i]);
    if (ni < 0) continue;
    const ti = tb.idx([/^(type|ne[ _]?type|node[ _]?type|nf[ _]?type|function[ _]?type|role)$/i, /type/i]);
    const vi = tb.idx([/^(vendor|supplier|manufacturer)$/i, /vendor/i]);
    const ri = tb.idx([/^(release|sw|software|sw[ _]?version|software[ _]?release|version|load)$/i, /release|version/i]);
    const ai = tb.idx([/^(apn|dnn|apn[ _]?dnn|apns|dnns|apn_dnn|data[ _]?networks?)$/i, /apn|dnn/i]);
    const si = tb.idx([/^(site|location|data[ _]?cent(er|re)|dc|pool)$/i]);
    for (const r of tb.rows) {
      const n = String(r[ni] || "").trim(); if (!n) continue;
      map.set(n, { node: n, type: ti >= 0 ? String(r[ti]).trim() : "", vendor: vi >= 0 ? String(r[vi]).trim() : "", release: ri >= 0 ? String(r[ri]).trim() : "",
        dnns: ai >= 0 ? String(r[ai]).split(/[;|,\s]+/).filter(Boolean) : [], site: si >= 0 ? String(r[si]).trim() : "" });
    }
  }
  return map;
};

/* Procedure KPI templates: roles matched on the counter names found in your files; formulas stay editable */
TK.core.TEMPLATES = [
  { name: "Attach success", short: "Attach", group: "Mobility", nf: "MME", roles: { att: [/attach.*(att|req)/i], succ: [/attach.*succ/i] }, formula: "100*{succ}/{att}" },
  { name: "Registration success", short: "Register", group: "Mobility", nf: "AMF", roles: { att: [/^(?!.*ims)(?!.*sip).*(regist|reg_init|reginit|^reg_).*(att|req)/i], succ: [/^(?!.*ims)(?!.*sip).*(regist|reg_init|reginit|^reg_).*succ/i] }, formula: "100*{succ}/{att}" },
  { name: "Paging success", short: "Paging", group: "Mobility", nf: "MME/AMF", roles: { att: [/pag.*(att|req)/i], succ: [/pag.*succ/i] }, formula: "100*{succ}/{att}" },
  { name: "Tracking area update success", short: "TAU", group: "Mobility", nf: "MME", roles: { att: [/(tau|tracking.?area).*(att|req)/i], succ: [/(tau|tracking.?area).*succ/i] }, formula: "100*{succ}/{att}" },
  { name: "PDU session success", short: "PDU", group: "Sessions", nf: "SMF", roles: { att: [/pdu.*(att|req)/i], succ: [/pdu.*succ/i] }, formula: "100*{succ}/{att}" },
  { name: "Session creation success", short: "Create", group: "Sessions", nf: "PGW/SGW", roles: { att: [/(create|crt).*sess.*(att|req)/i], succ: [/(create|crt).*sess.*succ/i] }, formula: "100*{succ}/{att}" },
  { name: "Signalling success · S6a", short: "S6a", group: "Subscriber data", nf: "HSS", roles: { att: [/(ulr|update.?loc).*(att|req)/i], succ: [/(ulr|update.?loc).*succ/i] }, formula: "100*{succ}/{att}" },
  { name: "Authentication success", short: "Auth", group: "Subscriber data", nf: "UDM/AUSF", roles: { att: [/auth.*(att|req)/i], succ: [/auth.*succ/i] }, formula: "100*{succ}/{att}" },
  { name: "IMS registration success", short: "IMS reg", group: "IMS", nf: "CSCF", roles: { att: [/(ims.*reg|sip.*register).*(att|req)/i], succ: [/(ims.*reg|sip.*register).*succ/i] }, formula: "100*{succ}/{att}" },
];
TK.core.denominator = (formula) => { const m = /\/\s*\(?\s*([A-Za-z_][\w.\-[\]:]*)\s*\)?\s*$/.exec(String(formula)); return m ? m[1] : null; };

/* per object x KPI: daily values, last day vs the previous days, sorted worst first */
TK.core.assess = function (ds, defs, o) {
  o = o || {};
  const tab = TK.kpi.table(ds, defs, { period: "day" });
  const items = [];
  for (const ob of tab.objs) {
    for (const d of defs) {
      const ser = ob.series[d.name].filter((p) => Number.isFinite(p.v));
      if (!ser.length) continue;
      const dr = ser.length >= 2 ? TK.kpi.drift(ser, o.baseDays || 7) : null;
      const sign = d.better === "lower" ? -1 : 1;
      const last = ser[ser.length - 1]; const den = TK.core.denominator(d.formula);
      items.push({ obj: ob.obj, node: TK.core.nodeOf(ob.obj), dnn: TK.core.dnnOf(ob.obj), def: d, today: last.v, t: last.t,
        base: dr ? dr.base : NaN, delta: dr ? dr.delta : NaN, worse: dr ? -sign * dr.delta : NaN, series: ser,
        attempts: den && last.e && Number.isFinite(last.e.c[den]) ? last.e.c[den] : NaN, skipped: last.e ? last.e.skipped : 0 });
    }
  }
  items.sort((a, b) => (Number.isFinite(b.worse) ? b.worse : -1e9) - (Number.isFinite(a.worse) ? a.worse : -1e9));
  return { items, periods: tab.periods, tab };
};
/* hourly series of one KPI on one object (for the first-breach time and the trend chart) */
TK.core.hourly = function (ds, def, obj) {
  const sub = { rows: ds.rows.filter((r) => r.obj === obj) };
  const tab = TK.kpi.table(sub, [def], { period: "hour" });
  const ob = tab.objs[0]; return ob ? ob.series[def.name] : [];
};

/* Prometheus text exposition (one sample per line, optional epoch-ms timestamp) and Prometheus range-query JSON */
TK.core.prom = function (text) {
  const out = []; const t0 = text.trimStart();
  if (t0.startsWith("{")) {
    const j = JSON.parse(text); const res = (j.data && j.data.result) || [];
    for (const s of res) { const lb = Object.assign({}, s.metric || {}); const name = lb.__name__ || "value"; delete lb.__name__; for (const [ts, v] of s.values || (s.value ? [s.value] : [])) out.push({ metric: name, labels: lb, value: Number(v), t: Number(ts) * 1000 }); }
    return out;
  }
  for (const line of text.split(/\r?\n/)) {
    if (!line || line[0] === "#") continue;
    const m = /^([a-zA-Z_:][\w:]*)(\{([^}]*)\})?\s+(\S+)(?:\s+(\d+))?\s*$/.exec(line.trim()); if (!m) continue;
    const labels = {}; (m[3] || "").replace(/(\w+)="((?:[^"\\]|\\.)*)"/g, (x, k, v) => { labels[k] = v; return ""; });
    out.push({ metric: m[1], labels, value: Number(m[4]), t: m[5] ? Number(m[5]) : NaN });
  }
  return out;
};
TK.core.key = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, "");
/* pod or VM name to its network function: trailing replica/hash segments are dropped until a known function matches */
TK.core.podNf = (pod, nfs, map) => {
  if (map && map.has(pod)) return map.get(pod);
  const keys = new Map(nfs.map((n) => [TK.core.key(n), n]));
  const parts = String(pod).split(/[-_.]/);
  for (let k = parts.length; k >= 1; k--) { const c = TK.core.key(parts.slice(0, k).join("")); if (keys.has(c)) return keys.get(c); }
  return null;
};
TK.core.minute = (t) => Math.floor(t / 60000) * 60000;

/* "Key: value" fields from tickets and change requests. Each value runs to the next known label, so text split
   over lines and text run together (PDF, DOCX paragraphs, ticket exports) both work. Keys are matched case-blind,
   with space, underscore or hyphen between words. */
TK.core.fields = (text, keys) => {
  const esc = (k) => k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/ /g, "[ _-]?");
  const re = new RegExp("(?:^|\\n|[\\s·;|,])(" + keys.map(esc).join("|") + ")\\s*[:=]", "gi");
  const norm = (s) => s.toLowerCase().replace(/[ _-]+/g, " ");
  const hits = []; let m;
  while ((m = re.exec(text))) { hits.push({ k: norm(m[1]), s: m.index + m[0].length, b: m.index }); re.lastIndex = m.index + m[0].length; }
  const out = {};
  hits.forEach((h, i) => {
    const e = i + 1 < hits.length ? hits[i + 1].b : text.length;
    const v = text.slice(h.s, e).replace(/\s+/g, " ").trim().replace(/[;,·|]$/, "").trim();
    const key = keys.find((k) => norm(k) === h.k) || h.k;
    if (!(key in out) && v) out[key] = v;
  });
  return out;
};
/* node-like names in free text (SMF-1, UPF-2, FW-CORE-2, gNB-1042), change and ticket references left out */
TK.core.namesIn = (s) => TK.uniq((String(s).match(/\b[A-Za-z][A-Za-z0-9]*(?:-[A-Za-z0-9]+)*-?\d+\b/g) || []).filter((x) => !/^(INC|CHG|CRQ|CR|RFC|TT|REQ|TS|RFC)\b|^(INC|CHG|CRQ|CR|RFC|TT|REQ)-?\d|^\d|^(Rel|R|Release|v)-?\d/i.test(x) && /[A-Za-z]{2}/.test(x) && !/^(UTC|GMT)/i.test(x)));

/* Request/response pairing for PFCP, GTPv2 and Diameter, per direction, with runs of unanswered requests.
   msgs: decoded messages (TK.pcap.decode); nameOf(ip) names an address; ifaceOf(proto, a, b) names the interface.
   A request is judged only when the capture runs at least 5 s past it. Returns {reqs, pairs, runs, causes, capTo}. */
TK.core.pairing = function (msgs, nameOf, ifaceOf, capTo) {
  nameOf = nameOf || ((ip) => ip); ifaceOf = ifaceOf || ((p) => p);
  const all = msgs.slice().sort((a, b) => a.t - b.t);
  const end = Number.isFinite(capTo) ? capTo : all.length ? all[all.length - 1].t : -Infinity;
  const open = new Map(), reqs = [], causes = [];
  for (const m of all) {
    let isReq = false, key = null, rkey = null;
    if (m.proto === "PFCP") { isReq = m.req; key = `${m.src}>${m.dst}|P${m.seq}`; rkey = `${m.dst}>${m.src}|P${m.seq}`; }
    else if (m.proto === "GTPv2") { isReq = TK.gtp2.respOf && TK.gtp2.respOf[m.type] !== undefined; key = `${m.src}>${m.dst}|G${m.seq}`; rkey = `${m.dst}>${m.src}|G${m.seq}`; }
    else if (m.proto === "Diameter") { isReq = m.req; key = `${m.src}>${m.dst}|D${m.hbh}`; rkey = `${m.dst}>${m.src}|D${m.hbh}`; }
    else continue;
    if (isReq) { const q = { t: m.t, from: m.src, to: m.dst, proto: m.proto, name: m.name || (m.proto === "Diameter" && TK.diam.cmd && TK.diam.cmd[m.code] ? TK.diam.cmd[m.code][0] : "request"), ans: null, m }; reqs.push(q); open.set(key, q); }
    else { const q = open.get(rkey); if (q && !q.ans) { q.ans = m; q.rt = m.t - q.t; const cz = m.proto === "Diameter" ? m.result : m.cause; q.cause = cz; if (m.proto === "PFCP" && Number.isFinite(cz) && cz !== 1) causes.push({ t: m.t, from: q.from, to: q.to, proto: "PFCP", name: q.name, cause: cz }); } }
  }
  const judgeable = (q) => q.t < end - 5000;
  const pairs = [], runs = [];
  for (const [, qs] of TK.groupBy(reqs, (q) => `${q.from}>${q.to}|${q.proto}`)) {
    qs.sort((a, b) => a.t - b.t); const fromN = nameOf(qs[0].from), toN = nameOf(qs[0].to);
    const pr = { from: fromN, to: toN, fromIp: qs[0].from, toIp: qs[0].to, proto: qs[0].proto, n: qs.length, ans: qs.filter((q) => q.ans).length, iface: ifaceOf(qs[0].proto, fromN, toN), rt: TK.median(qs.filter((q) => q.ans).map((q) => q.rt)), names: TK.uniq(qs.map((q) => q.name)) };
    pairs.push(pr);
    let cur = null, prevAns = NaN;
    for (const q of qs) {
      if (!judgeable(q)) continue;
      if (!q.ans) { if (!cur) cur = { pair: pr, first: q.t, prev: prevAns, last: q.t, n: 0, names: {}, ts: [] }; cur.last = q.t; cur.n++; cur.ts.push(q.t); cur.names[q.name] = (cur.names[q.name] || 0) + 1; }
      else { if (cur) { cur.next = q.t; cur.nextName = q.name; if (cur.n >= 2) runs.push(cur); cur = null; } prevAns = q.t; }
    }
    if (cur && cur.n >= 2) { cur.next = NaN; runs.push(cur); }
  }
  return { reqs, pairs, runs, causes, capTo: end };
};

/* @engines: core */
/* VOICE-09 Proof Lab */
(function () {
  const SEC = 1000, MIN = 60000, V = 10415;
  const PHASES = ["baseline", "fault", "fix", "rollback"], PH = { baseline: { t: "Baseline", c: "var(--teal)" }, fault: { t: "Fault injected", c: "var(--red)" }, fix: { t: "Fix applied", c: "var(--green)" }, rollback: { t: "Rollback", c: "var(--navy)" } };
  const hms = (t) => TK.fmtTime(t, { sec: true, timeOnly: true });
  const dur = (ms) => { if (!Number.isFinite(ms)) return "–"; const s = Math.round(Math.abs(ms) / 1000); if (s < 60) return `${s} s`; const m = Math.floor(s / 60), r = s % 60; return r ? `${m} min ${r} s` : `${m} min`; };
  const pct = (a, b) => (b ? (100 * a) / b : NaN);
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;
  const g = (r, i) => (i >= 0 && r[i] !== undefined && r[i] !== null ? String(r[i]).trim() : "");
  const APPS = { 16777216: "Cx", 16777217: "Sh", 16777236: "Rx", 16777238: "Gx", 16777251: "S6a" };

  /* ---------- sample: IMS registrations failing in production after a routing change, then lab run 3 on an open-source core and IMS with simulated phones; names and addresses illustrative ---------- */
  function sample() {
    const G = TK.gen, rnd = TK.rng(909), avp = G.avp, realm = "ims.mnc001.mcc001.3gppnetwork.org", erealm = "epc.mnc001.mcc001.3gppnetwork.org";
    let hbh = 0x9a00, tsn = 300;
    const dia = (pk, t, a, b, cmd, req, h, avps) => pk.push(G.frame(t, a, b, G.sctp(3868, 3868, tsn++, 46, G.diameter(cmd, req, 16777216, h, avps)), 132));
    const sip = (pk, t, a, b, lines) => pk.push(G.frame(t, a, b, G.udp(5060, 5060, G.sip(lines)), 17));
    function register(pk, N, t, ph, failP) {
      // one registration: challenge, then the authenticated REGISTER; every Cx query passes the routing agent
      const id = Math.floor(rnd() * 9000) + 1000, num = `+1555010${id}`, imsi = `00101000000${id}`, impu = `sip:${num}@${realm}`, impi = `${imsi}@${realm}`, cid = `${(id * 7919).toString(16)}-${Math.floor(t / 1000) % 100000}@${realm}`, tag = (id * 31).toString(16);
      const vb = (v, br) => `Via: SIP/2.0/UDP ${v}:5060;branch=z9hG4bK${br}-${v.split(".").pop()}`;   // each hop adds its own branch
      const hdr = (m, n, br, via) => [`${m} sip:${realm} SIP/2.0`].concat(via.map((v) => vb(v, br)), [`From: <${impu}>;tag=${tag}`, `To: <${impu}>`, `Call-ID: ${cid}`, `CSeq: ${n} REGISTER`, `Contact: <sip:${num}@${N.ue}:5060>`, "Expires: 600000", "Max-Forwards: 70"].concat(n > 1 ? [`Authorization: Digest username="${impi}", realm="${realm}", nonce="b7c9", uri="sip:${realm}", response="0f3a"`] : []));
      const rsp = (code, why, n, br, via) => [`SIP/2.0 ${code} ${why}`].concat(via.map((v) => vb(v, br)), [`From: <${impu}>;tag=${tag}`, `To: <${impu}>;tag=s${tag}`, `Call-ID: ${cid}`, `CSeq: ${n} REGISTER`]);
      const bad = rnd() < failP;   // the phone's subscriber range is behind the missing route, or it is not
      const cx = (t2, from, cmd) => { const h = hbh++, fail = bad; const host = `${from === "ic" ? "icscf1" : "scscf1"}.${realm}`, q = [avp(263, `${host};${id};${h}`), avp(260, G.bytes(avp(266, V), avp(258, 16777216))), avp(277, 1), avp(264, host), avp(296, realm), avp(283, realm), avp(1, impi), avp(601, impu, V)];
        dia(pk, t2, N[from], N.dra, cmd, true, h, q); if (fail) { dia(pk, t2 + 2.1, N.dra, N[from], cmd, false, h, [avp(263, `${host};${id};${h}`), avp(268, 3002), avp(264, `dra1.${erealm}`), avp(296, erealm)]); return false; }
        if (N.hss) { dia(pk, t2 + 1, N.dra, N.hss, cmd, true, h, q); dia(pk, t2 + 4.2, N.hss, N.dra, cmd, false, h, [avp(263, `${host};${id};${h}`), avp(268, 2001), avp(264, `hss1.${realm}`), avp(296, realm)]); }
        dia(pk, t2 + 5.1, N.dra, N[from], cmd, false, h, [avp(263, `${host};${id};${h}`), avp(268, 2001), avp(264, `hss1.${realm}`), avp(296, realm)].concat(cmd === 300 ? [avp(602, `sip:scscf1.${realm}:6060`, V)] : [])); return true; };
      const leg = (t0, n, final) => {   // one REGISTER through the chain; returns the end time and whether it got past the routing agent
        const br = `${id}${n}`, vias = N.ue ? [N.pc, N.ue] : [N.pc]; let t1 = t0;
        if (N.ue) { sip(pk, t1, N.ue, N.pc, hdr("REGISTER", n, br, [N.ue])); t1 += 2; }
        sip(pk, t1, N.pc, N.ic, hdr("REGISTER", n, br, vias)); t1 += 2;
        if (!cx(t1, "ic", 300)) { sip(pk, t1 + 5, N.ic, N.pc, rsp(480, "Temporarily Unavailable", n, br, vias)); if (N.ue) sip(pk, t1 + 6, N.pc, N.ue, rsp(480, "Temporarily Unavailable", n, br, [N.ue])); return { t: t1 + 6, ok: false }; }
        t1 += 7; sip(pk, t1, N.ic, N.sc, hdr("REGISTER", n, br, [N.ic].concat(vias))); t1 += 2;
        if (!cx(t1, "sc", final ? 301 : 303)) { sip(pk, t1 + 5, N.sc, N.ic, rsp(480, "Temporarily Unavailable", n, br, [N.ic].concat(vias))); sip(pk, t1 + 6, N.ic, N.pc, rsp(480, "Temporarily Unavailable", n, br, vias)); if (N.ue) sip(pk, t1 + 7, N.pc, N.ue, rsp(480, "Temporarily Unavailable", n, br, [N.ue])); return { t: t1 + 7, ok: false }; }
        t1 += 8; const c = final ? [200, "OK"] : [401, "Unauthorized"];
        sip(pk, t1, N.sc, N.ic, rsp(c[0], c[1], n, br, [N.ic].concat(vias))); sip(pk, t1 + 1, N.ic, N.pc, rsp(c[0], c[1], n, br, vias)); if (N.ue) sip(pk, t1 + 2, N.pc, N.ue, rsp(c[0], c[1], n, br, [N.ue])); return { t: t1 + 2, ok: true };
      };
      const a = leg(t, 1, false); if (a.ok) leg(a.t + 260, 2, true);
    }
    // production: the probe at I-CSCF-1 sees its legs; DRA-1 lost the Cx route at 21:44:20
    const prod = [], P = { pc: "10.30.1.10", ic: "10.30.4.40", sc: "10.30.2.20", dra: "10.10.7.70" }, p0 = Date.UTC(2026, 9, 10, 21, 40), pf = p0 + 4 * MIN + 20 * SEC;
    for (let t = p0 + 1500; t < p0 + 16 * MIN; t += 3200 + rnd() * 2400) register(prod, P, t, null, t >= pf ? 0.9 : 0);
    // lab run 3: every node captured on the lab bridge, 20 simulated phones
    const lab = [], L = { pc: "172.22.0.21", ic: "172.22.0.19", sc: "172.22.0.20", dra: "172.22.0.30", hss: "172.22.0.18" }, l0 = Date.UTC(2026, 9, 12, 9, 0), F0 = l0 + 8 * MIN, F1 = l0 + 16 * MIN, END = l0 + 24 * MIN;
    for (let t = l0 + 4000, k = 0; t < END - 2000; t += 7500, k++) register(lab, Object.assign({ ue: `172.22.1.${101 + (k % 20)}` }, L), t, null, t >= F0 && t < F1 ? 0.9 : 0);
    const iso = (t) => new Date(t).toISOString().replace("T", " ").replace(/\.\d+Z$/, "");
    const log = ["run,utc,phase,event,detail", `3,${iso(l0)},baseline,phase start,`, `3,${iso(l0 + 3000)},baseline,action,"Lab routing agent loaded from the production excerpt: realm ${realm}, application Cx, towards the lab HSS"`, `3,${iso(F0)},fault,phase start,`, `3,${iso(F0 + 1000)},fault,action,"Production change replayed: realm route ${realm} for Cx removed from the lab routing agent"`, `3,${iso(F1)},fix,phase start,`, `3,${iso(F1 + 1000)},fix,action,"Fix: realm route ${realm} for Cx restored towards the HSS, as in the corrected excerpt"`, `3,${iso(F1 + 40000)},fix,check,"Cx UAR answered 2001 for every simulated phone"`, `3,${iso(END)},fix,end,capture stopped`];
    const cfg = ["object,parameter,before_change,after_change,corrected", `Realm=${realm}/App=Cx,next_hop,HSS-1 HSS-2,(none),HSS-1 HSS-2`, `Realm=${realm}/App=Sh,next_hop,HSS-1 HSS-2,HSS-1 HSS-2,HSS-1 HSS-2`, `Realm=${erealm}/App=S6a,next_hop,HSS-1 HSS-2,HSS-1 HSS-2,HSS-1 HSS-2`, `Realm=${realm}/App=Cx,priority,10,10,10`];
    const dev = ["model,software_load,share_of_failing_registrations", "Phone model A (illustrative),2.1.7,58 %", "Phone model B (illustrative),5.0.2,42 %"];
    const nodes = ["ip,node,role", `${P.pc},P-CSCF-1,P-CSCF`, `${P.ic},I-CSCF-1,I-CSCF`, `${P.sc},S-CSCF-1,S-CSCF`, `${P.dra},DRA-1,Routing agent`, `${L.pc},lab P-CSCF,P-CSCF`, `${L.ic},lab I-CSCF,I-CSCF`, `${L.sc},lab S-CSCF,S-CSCF`, `${L.dra},lab routing agent,Routing agent`, `${L.hss},lab HSS,HSS`].join("\r\n");
    return {
      prod: [{ name: "icscf1_registration_failures_2026-10-10.pcap", data: TK.pcap.write(prod.sort((a, b) => a.t - b.t), 1) }],
      cfg: [{ name: "dra1_realm_routes_excerpt.csv", data: cfg.join("\r\n") }],
      dev: [{ name: "devices_on_failing_registrations.csv", data: dev.join("\r\n") }],
      lab: [{ name: "lab_run3_capture.pcap", data: TK.pcap.write(lab.sort((a, b) => a.t - b.t), 1) }, { name: "lab_run3_log.csv", data: log.join("\r\n") }, { name: "nodes_production_and_lab.csv", data: nodes }],
    };
  }

  /* ---------- reading ---------- */
  async function capsOf(ctx, files) {
    const out = [];
    for (const f of await TK.core.expand(ctx, files || [])) {
      if (f.kind !== "pcap" && f.kind !== "pcapng" && !/\.(pcap|pcapng|cap)$/i.test(f.name)) continue;
      let cap; try { cap = f.pcap(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const ig = TK.pcap.integrity(cap); ig.lines.forEach((l) => ctx.log(`${f.name}: ${l}`, "w"));
      const dec = TK.pcap.decode(cap); dec.msgs.forEach((m) => { m.pkt = cap.packets[m.i]; m.link = cap.link; m.file = f.name; });
      out.push({ f, cap, dec, from: ig.start, to: ig.end, trunc: !!(ig.truncatedTail || ig.snapCut) });
    }
    return out;
  }
  /* registration outcomes on the leg nearest the phone: 200 counts as success, a challenge is neutral, anything else or silence is a failure */
  function regOutcomes(msgs) {
    const all = msgs.slice().sort((a, b) => a.t - b.t); TK.flow.pair(all, 4000);
    const regs = all.filter((m) => m.proto === "SIP" && m.req === "REGISTER");
    const senders = new Set(regs.map((m) => m.src)), receivers = new Set(regs.map((m) => m.dst));
    const entry = Array.from(senders).filter((s) => !receivers.has(s));
    const tx = regs.filter((m) => entry.includes(m.src) && m.tx).map((m) => m.tx);
    const att = tx.map((t) => ({ t: t.req.t, code: t.resp ? t.resp.status : null, ok: !!(t.resp && t.resp.status === 200), challenge: !!(t.resp && (t.resp.status === 401 || t.resp.status === 407)), none: !t.resp && t.unanswered, m: t.req })).filter((a) => !a.challenge && (a.code !== null || a.none));
    const fails = all.filter((m) => m.out && m.out.ok === false && m.proto === "Diameter");
    return { all, att, entry, fails };
  }
  function signature(o, names) {
    const fa = o.att.filter((a) => !a.ok), codes = TK.groupBy(fa, (a) => (a.code === null ? "no answer" : String(a.code)));
    const topSip = Array.from(codes.entries()).sort((a, b) => b[1].length - a[1].length)[0];
    const dg = TK.groupBy(o.fails, (m) => `${APPS[m.app] || m.appName}|${m.name}|${m.out.code}|${names(m.src)}`), topDia = Array.from(dg.entries()).sort((a, b) => b[1].length - a[1].length)[0];
    const d = topDia ? topDia[1][0] : null;
    return { n: o.att.length, failN: fa.length, sip: topSip ? { code: topSip[0], text: topSip[0] === "no answer" ? "no answer" : (TK.std.tables.SIP.v[topSip[0]] || ""), n: topSip[1].length } : null, dia: d ? { app: APPS[d.app] || d.appName, name: d.name, code: d.out.code, text: d.out.text, by: names(d.src), n: topDia[1].length, req: d.tx && d.tx.req ? d.tx.req.name : d.name.replace(/A$/, "R") } : null };
  }
  const sigTxt = (s) => (s ? [s.dia ? `${s.dia.app} ${s.dia.req} answered ${s.dia.code} ${s.dia.text} by ${s.dia.by} (${s.dia.n})` : "", s.sip ? `SIP REGISTER answered ${s.sip.code} ${s.sip.text} (${s.sip.n})` : ""].filter(Boolean).join("; ") : "–");

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, floor = TK.num(o.floor), recMin = TK.num(o.rec);
    if (!Number.isFinite(floor) || !Number.isFinite(recMin)) ctx.fail('Set "Success floor" and "Recovery limit": the verdict follows your rule, never a default.', [{ what: "Your rule", how: "The registration success the fix must restore, and the minutes it has to do it." }]);
    if (!(F.prod || []).length) ctx.fail("The production traces of the failure are needed: the lab must reproduce their signature, nothing else.", [{ what: "Masked traces of the failure", how: "PCAP of the failing procedure from your probes or the node trace function." }]);
    ctx.step(0, "run");
    const nameMap = new Map();
    for (const f of [].concat(F.lab || [], F.cfg || [])) if (/\.(csv|txt|xlsx)$/i.test(f.name)) { try { const tb = await f.table(); const ii = tb.idx([/^(ip|address|ip[ _]?address)$/i]), ni = tb.idx([/^(node|name)$/i]); if (ii >= 0 && ni >= 0) tb.rows.forEach((r) => nameMap.set(g(r, ii), g(r, ni))); } catch (e) { /* not a node list */ } }
    const names = (ip) => nameMap.get(ip) || ip;
    const pc = await capsOf(ctx, F.prod); if (!pc.length) ctx.fail("No readable capture in the production files.", [{ what: "PCAP of the failure", how: "Save from Wireshark or tcpdump as PCAP or PCAPNG." }]);
    const lc = await capsOf(ctx, F.lab);
    // run log
    const runLog = []; let runNo = "";
    for (const f of await TK.core.expand(ctx, F.lab || [])) { if (!/\.(csv|txt|xlsx)$/i.test(f.name)) continue; const tb = await f.table(); const ti = tb.idx([/^(utc|time|timestamp|time[ _]?utc)$/i]), pi = tb.idx([/^phase$/i]), ei = tb.idx([/^event$/i]), di = tb.idx([/^(detail|note|description)$/i]), ri = tb.idx([/^run$/i]); if (ti < 0 || pi < 0 || ei < 0) continue; tb.rows.forEach((r) => { const t = TK.parseTime(/z$|utc|[+-]\d\d:?\d\d$/i.test(g(r, ti)) ? g(r, ti) : g(r, ti) + " UTC"); if (Number.isFinite(t)) runLog.push({ t, phase: g(r, pi).toLowerCase(), ev: g(r, ei).toLowerCase(), detail: g(r, di) }); if (ri >= 0 && g(r, ri)) runNo = g(r, ri); }); }
    // configuration excerpt: what the change did, object by object
    const cfg = []; for (const f of F.cfg || []) { const tb = await f.table(), I = (re) => tb.idx(re), c = { o: I([/^(object|mo|path|dn)$/i]), p: I([/^(parameter|attribute)$/i]), b: I([/^(before|before[ _]?change|old)$/i]), a: I([/^(after|after[ _]?change|new|current)$/i]), x: I([/^(corrected|fix|fixed|proposed)$/i]) }; if (c.o < 0) continue; tb.rows.forEach((r) => cfg.push({ obj: g(r, c.o), par: g(r, c.p), before: g(r, c.b), after: g(r, c.a), fix: g(r, c.x), file: f.name })); }
    const changed = cfg.filter((x) => x.before !== x.after);
    const devs = []; for (const f of F.dev || []) { if (/\.(csv|xlsx|txt)$/i.test(f.name)) { const tb = await f.table(); const mi = tb.idx([/^(model|device|phone)$/i, /model|device/i]), si = tb.idx([/software|load|version|firmware/i]), sh = tb.idx([/share|percent|%/i]); tb.rows.forEach((r) => devs.push({ model: g(r, mi), sw: g(r, si), share: g(r, sh) })); } }
    ctx.step(0, pc.some((c) => c.trunc) || lc.some((c) => c.trunc) ? "warn" : "ok", `production: ${pc.map((c) => `${c.f.name} (${TK.fmt(c.cap.packets.length)} packets)`).join(", ")}; lab: ${lc.length ? lc.map((c) => `${c.f.name} (${TK.fmt(c.cap.packets.length)} packets)`).join(", ") : "no capture yet"}${runLog.length ? `, run log ${runNo ? "run " + runNo + ", " : ""}${plural(runLog.length, "row")}` : ""}; ${plural(changed.length, "changed object")} in the excerpt; ${plural(devs.length, "device")}`);
    // identities
    [pc, lc].forEach((cs) => cs.forEach((c) => c.dec.msgs.forEach((m) => { if (m.proto === "SIP") { m.from = TK.mask.text(m.from); m.to = TK.mask.text(m.to); } if (m.proto === "Diameter" && m.userName) m.userName = TK.mask.value(m.userName.replace(/@.*/, ""), "imsi"); })));
    ctx.step(1, "ok", `${TK.fmt(TK.mask.count)} identity fields masked on arrival (${Object.entries(TK.mask.byType).map(([k, v]) => `${k} ${v}`).join(", ") || "none found"}); the proof pack captures are masked again when written`);
    // production signature
    const po = regOutcomes(pc.flatMap((c) => c.dec.msgs)), psig = signature(po, names);
    if (!psig.failN) ctx.fail("The production capture shows no failing registration: there is no signature to reproduce.", [{ what: "Capture covering the failures", how: "SIP and Diameter on the failing leg for the incident window." }]);
    const firstFail = po.att.find((a) => !a.ok), afterF = firstFail ? po.att.filter((a) => a.t >= firstFail.t) : [];
    // lab phases
    let res = { psig, po: { att: po.att.length, ok: po.att.filter((a) => a.ok).length, first: firstFail ? firstFail.t : NaN, shareAfter: pct(afterF.filter((a) => !a.ok).length, afterF.length), entry: po.entry.map(names), from: Math.min(...pc.map((c) => c.from)), to: Math.max(...pc.map((c) => c.to)) }, cfg, changed, devs, runLog, runNo, floor, recMin, names, pc, lc, planned: !lc.length };
    if (!lc.length) {
      ctx.step(2, "warn", `signature to rebuild: ${sigTxt(psig)}; lab conditions: ${changed.map((x) => `${x.obj} ${x.par} from ${x.before || "–"} to ${x.after || "–"}`).join("; ") || "from the excerpt"}`);
      ["Fault injected", "Fix applied", "Proof pack saved"].forEach((x, i) => ctx.step(3 + i, "warn", "not run yet: the lab plan is ready"));
      res.verdict = { t: "Rehearsal planned · not yet run", go: false, plan: true }; res.checks = []; res.phases = [];
      return res;
    }
    const lo = regOutcomes(lc.flatMap((c) => c.dec.msgs));
    const ps = runLog.filter((r) => r.ev === "phase start" && PHASES.includes(r.phase)), labFrom = Math.min(...lc.map((c) => c.from)), labTo = Math.max(...lc.map((c) => c.to));
    let bounds = ps.length ? PHASES.map((p) => { const r = ps.find((x) => x.phase === p); return r ? { p, t: r.t } : null; }).filter(Boolean) : [{ p: "baseline", t: labFrom }];
    bounds.sort((a, b) => a.t - b.t); const endT = (runLog.find((r) => r.ev === "end") || {}).t || labTo; bounds.forEach((b, i) => (b.end = i + 1 < bounds.length ? bounds[i + 1].t : endT));
    const actions = runLog.filter((r) => r.ev === "action" || r.ev === "check");
    const phases = bounds.map((b) => { const inW = (t) => t >= b.t && t < b.end; const at = lo.att.filter((a) => inW(a.t)); const fails = lo.fails.filter((m) => inW(m.t)); const sig = signature({ att: at, fails }, names); return { p: b.p, from: b.t, to: b.end, at, att: at.length, ok: at.filter((a) => a.ok).length, sig, action: actions.filter((a) => a.phase === b.p).map((a) => a.detail).join("; ") }; });
    const Pz = (p) => phases.find((x) => x.p === p), succ = (ph) => pct(ph.ok, ph.att);
    // conditions rebuilt: the lab carries the production change on the same objects
    const fl = Pz("fault"), fx = Pz("fix"), bl = Pz("baseline");
    const replay = changed.filter((x) => actions.some((a) => a.phase === "fault" && (a.detail.includes(x.obj.split("/")[0].replace(/^Realm=/, "")) || a.detail.includes(x.obj))));
    ctx.step(2, bl && bl.att && succ(bl) >= floor ? "ok" : "bad", `production signature: ${sigTxt(psig)}; lab baseline ${bl ? `${bl.ok} of ${bl.att} registrations (${TK.fmt(succ(bl), 1)} %)` : "missing"}; ${replay.length ? `the run log replays ${replay.map((x) => `${x.obj} ${x.par}`).join(", ")}` : "the run log names no object from the excerpt"}`);
    const checks = []; let stop = false;
    checks.push({ t: "Clean baseline recorded", s2: bl ? `${bl.ok} of ${bl.att} registrations succeeded (${TK.fmt(succ(bl), 1)} %)` : "no baseline phase in the run", s: bl && bl.att && succ(bl) >= floor ? "pass" : "fail" });
    if (checks[0].s === "fail") stop = true;
    // fault injected: same failing message, same cause
    let same = false;
    if (!stop && fl) {
      const ls = fl.sig; const diaSame = psig.dia && ls.dia && psig.dia.name === ls.dia.name && String(psig.dia.code) === String(ls.dia.code); const sipSame = psig.sip && ls.sip && psig.sip.code === ls.sip.code;
      same = !!((psig.dia ? diaSame : true) && (psig.sip ? sipSame : true) && fl.att && succ(fl) < floor);
      checks.push({ t: "Fault injected · same signature", s2: same ? `${sigTxt(ls)}; ${fl.att - fl.ok} of ${fl.att} registrations failed` : `lab: ${sigTxt(ls)} · production: ${sigTxt(psig)}`, s: same ? "pass" : "fail" });
      if (!same) stop = true;
    } else if (!stop) { checks.push({ t: "Fault injected · same signature", s2: "no fault phase in the run", s: "fail" }); stop = true; }
    ctx.step(3, same ? "ok" : "bad", same ? `reproduced: ${sigTxt(fl.sig)}; production ${TK.fmt(res.po.shareAfter, 1)} % of registrations failing from the first failure, lab ${TK.fmt(100 - succ(fl), 1)} %` : "the lab did not fail in the same way as production, so no fix is judged; confirm on your test nodes");
    // fix applied: back to the floor within the limit
    let rec = NaN;
    if (!stop && fx) {
      const firstOk = fx.at.find((a) => a.ok); rec = firstOk ? firstOk.t - fx.from : NaN;
      const after = firstOk ? fx.at.filter((a) => a.t >= firstOk.t) : [], okAfter = after.filter((a) => a.ok).length, sAfter = pct(okAfter, after.length);
      const ok = Number.isFinite(rec) && rec <= recMin * MIN && sAfter >= floor && !fx.sig.dia;
      checks.push({ t: "Fix applied · recovered", s2: Number.isFinite(rec) ? `first registration ${dur(rec)} after the fix; ${okAfter} of ${after.length} after it (${TK.fmt(sAfter, 1)} %)${fx.sig.dia ? `; still failing: ${sigTxt(fx.sig)}` : ""}` : "no registration succeeded after the fix", s: ok ? "pass" : "fail" });
      if (!ok) stop = true;
    } else if (!stop) { checks.push({ t: "Fix applied · recovered", s2: "no fix phase in the run", s: "fail" }); stop = true; }
    ctx.step(4, !fx ? "bad" : checks[checks.length - 1].s === "pass" ? "ok" : "bad", fx ? `${fx.action || "fix phase"}; ${checks[checks.length - 1].s2}` : "no fix phase");
    checks.push({ t: "Vendor specifics", s2: `An open-source lab cannot show these. Confirm on your test nodes: the behaviour of your vendor's software${devs.length ? `, with ${devs.map((d) => `${d.model} on ${d.sw}`).join(" and ")}` : ""}`, s: "info", lab: "CONFIRM" });
    const fails = checks.filter((c) => c.s === "fail");
    res = Object.assign(res, { lo: { att: lo.att.length, entry: lo.entry.map(names) }, phases, checks, same, rec, replay, actions, bounds, labFrom, labTo: endT,
      verdict: fails.length ? { go: false, t: same ? "The fix did not hold in the lab" : "The failure was not reproduced in the lab", d: fails.map((c) => `${c.t}: ${c.s2}`).join("; ") } : { go: true, t: "The fix held in the lab", d: `fault reproduced with the production signature, recovered ${dur(rec)} after the fix` } });
    // the proof pack: three masked captures and the run log
    const cut = (from, to) => lc.flatMap((c) => c.cap.packets.filter((p) => p.t >= from && p.t < to).map((p) => TK.pcap.maskPacket({ ...p, link: c.cap.link }).pkt));
    res.pack = phases.map((p) => ({ p: p.p, pk: cut(p.from, p.to) }));
    ctx.step(5, "ok", `${res.pack.map((x) => `${x.p} ${plural(x.pk.length, "packet")}`).join(", ")}, masked; run log and chart attached`);
    return res;
  }

  /* ---------- visuals ---------- */
  function chartSvg(res) {
    if (!res.phases || !res.phases.length) return "";
    const t0 = res.phases[0].from, t1 = res.phases[res.phases.length - 1].to, bin = 2 * MIN, bins = [];
    for (let t = t0; t < t1; t += bin) { const at = res.phases.flatMap((p) => p.at).filter((a) => a.t >= t && a.t < t + bin); bins.push({ t, v: at.length ? pct(at.filter((a) => a.ok).length, at.length) : NaN }); }
    const fl = res.phases.find((p) => p.p === "fault"), fx = res.phases.find((p) => p.p === "fix"), ix = (t) => (t - t0) / bin;
    const marks = []; if (fx) { const i = bins.findIndex((b) => b.t >= fx.from); if (i >= 0) marks.push({ i, v: bins[i].v, label: "", color: "var(--green)", below: true }); }
    return TK.viz.line([{ name: "Registration success", values: bins.map((b) => b.v), color: "var(--teal)", dots: true }], bins.map((b) => `${Math.round((b.t - t0) / MIN)} min`), { ymin: 0, ymax: 100, band: fl ? { from: ix(fl.from) - 0.5, to: ix(fl.to) - 0.5, label: "fault phase" } : undefined, limit: { v: res.floor, label: "" }, marks, h: 300, xstep: 1 });
  }
  function matchSvg(res) {
    const ls = (res.phases.find((p) => p.p === "fault") || {}).sig || null, w = 900, rows = [["Failing request", res.psig.dia ? `${res.psig.dia.app} ${res.psig.dia.req}` : "–", ls && ls.dia ? `${ls.dia.app} ${ls.dia.req}` : "–"], ["Answer", res.psig.dia ? `${res.psig.dia.code} ${res.psig.dia.text}` : "–", ls && ls.dia ? `${ls.dia.code} ${ls.dia.text}` : "–"], ["Answered by", res.psig.dia ? res.psig.dia.by : "–", ls && ls.dia ? ls.dia.by : "–"], ["What the phone got", res.psig.sip ? `${res.psig.sip.code} ${res.psig.sip.text}` : "–", ls && ls.sip ? `${ls.sip.code} ${ls.sip.text}` : "–"], ["Registrations failing", `${TK.fmt(res.po.shareAfter, 0)} % from the first failure`, ls ? `${TK.fmt(pct(ls.failN, ls.n), 0)} % in the fault phase` : "–"]];
    const T = 46, rh = 40, h = T + rows.length * rh + 6, c1 = 190, cw = (w - c1 - 60) / 2;
    let s = `<text x="${c1}" y="22" class="vl">Production</text><text x="${c1 + cw + 60}" y="22" class="vl">Lab · fault phase</text>`;
    rows.forEach((r, i) => { const y = T + i * rh, eq = i === 2 ? true : r[1] === r[2] || (i === 4 && r[2] !== "–"); s += `<text x="0" y="${y + 18}" class="vs">${TK.esc(r[0])}</text><rect x="${c1}" y="${y}" width="${cw}" height="${rh - 8}" rx="8" fill="var(--soft)"/><text x="${c1 + 10}" y="${y + 21}" class="vl">${TK.esc(TK.viz.clip(r[1], 40))}</text><rect x="${c1 + cw + 60}" y="${y}" width="${cw}" height="${rh - 8}" rx="8" fill="var(--soft)"/><text x="${c1 + cw + 70}" y="${y + 21}" class="vl">${TK.esc(TK.viz.clip(r[2], 40))}</text><text x="${c1 + cw + 30}" y="${y + 22}" text-anchor="middle" class="vl" fill="${i === 2 || i === 4 ? "var(--muted)" : eq ? "var(--green)" : "var(--red)"}">${i === 2 || i === 4 ? "≈" : eq ? "=" : "≠"}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function phaseSvg(res) {
    if (!res.phases || !res.phases.length) return "";
    return TK.viz.bars(res.phases.map((p) => ({ label: PH[p.p] ? PH[p.p].t : p.p, sub: `${TK.fmtTime(p.from, { timeOnly: true })} to ${TK.fmtTime(p.to, { timeOnly: true })} · ${p.ok} of ${p.att}`, value: pct(p.ok, p.att) || 0, text: `${TK.fmt(pct(p.ok, p.att), 1)} %`, color: PH[p.p] ? PH[p.p].c : "var(--muted)" })), { max: 100, lw: 300 });
  }
  function render(res, el) {
    el.append(TK.ui.tiles([
      { k: "Verdict", v: res.verdict.go ? "Rehearsed" : res.verdict.plan ? "Planned" : "No proof", d: res.verdict.t, state: res.verdict.go ? "good" : res.verdict.plan ? "warn" : "bad" },
      { k: "Production signature", v: res.psig.dia ? `${res.psig.dia.code}` : res.psig.sip ? res.psig.sip.code : "–", d: sigTxt(res.psig), state: "bad" },
      { k: "Reproduced in the lab", v: res.planned ? "–" : res.same ? "Yes" : "No", d: res.planned ? "lab run not supplied yet" : res.same ? "same request, same cause" : "the lab failed in another way, or not at all", state: res.planned ? "warn" : res.same ? "good" : "bad" },
      { k: "Recovery after the fix", v: Number.isFinite(res.rec) ? dur(res.rec) : "–", d: `limit ${res.recMin} min · floor ${res.floor} %`, state: Number.isFinite(res.rec) && res.rec <= res.recMin * MIN ? "good" : "warn" },
    ]));
    const ch = chartSvg(res); if (ch) el.appendChild(TK.ui.card(`Lab registration success · baseline, fault, fix${res.runNo ? ` · run ${res.runNo}` : ""}`, ch, { svg: ch, png: "Lab_Success_Chart", src: `% of registrations reaching 200 OK, per 2 minutes, on the leg nearest the phones · dashed: your ${res.floor} % floor · open-source reference` }));
    if (!res.planned) { const ms = matchSvg(res); el.appendChild(TK.ui.card("Signature: production against the lab", ms, { svg: ms, png: "Signature_Match", src: "the fix is judged only if the failing request and its cause are the same" })); }
    el.appendChild(TK.ui.findings(res.checks.map((c) => ({ t: `${c.t}`, x: c.s2, tone: c.s === "pass" ? "green" : c.s === "fail" ? "red" : "amber", ref: c.lab || c.s.toUpperCase() }))));
    const ps = phaseSvg(res); if (ps) el.appendChild(TK.ui.card("Registration success per phase", ps, { svg: ps, png: "Phase_Success", src: "attempts that reached 200 OK" }));
    if (res.changed.length) el.appendChild(TK.ui.card("The production change, from the configuration excerpt", TK.ui.table(["Object", "Parameter", "Before", "After the change", "Corrected", "Replayed in the lab"], res.changed.map((x) => [x.obj, x.par, x.before || "–", x.after || "–", x.fix || "–", res.replay && res.replay.includes(x) ? TK.ui.pill("yes", "green") : TK.ui.pill("not named", "amber")])), { note: "Names as in your export." }));
    if (res.actions && res.actions.length) el.appendChild(TK.ui.card("What was done in the lab, in order", TK.ui.table(["Time (UTC)", "Phase", "Action or check"], res.actions.map((a) => [hms(a.t), PH[a.phase] ? PH[a.phase].t : a.phase, a.detail]))));
  }

  /* ---------- deliverables ---------- */
  function packZip(res) {
    const files = res.pack.map((x, i) => ({ name: `${String(i + 1).padStart(2, "0")}_${x.p}.pcap`, data: TK.pcap.write(x.pk.sort((a, b) => a.t - b.t), res.lc[0].cap.link) }));
    files.push({ name: "run_log.csv", data: TK.csv.stringify(["utc", "phase", "event", "detail"], res.runLog.map((r) => [TK.fmtTime(r.t, { sec: true }), r.phase, r.ev, r.detail])) });
    files.push({ name: "signature.txt", data: [`Proof pack${res.runNo ? " · run " + res.runNo : ""}`, "", `Production: ${sigTxt(res.psig)}`, `Lab fault phase: ${sigTxt((res.phases.find((p) => p.p === "fault") || {}).sig)}`, `Verdict: ${res.verdict.t}. ${res.verdict.d || ""}`, "", "Open-source reference: vendor-specific behaviour is confirmed on your test nodes.", "", "Prepared by Frutos"].join("\r\n") });
    return { filename: TK.fileName(res.runNo ? `Proof_Pack_Run${res.runNo}` : "Proof_Pack", "zip"), data: TK.zip.write(files) };
  }
  async function mopDoc(res) {
    const fx = res.phases.find((p) => p.p === "fix"), fl = res.phases.find((p) => p.p === "fault");
    const steps = res.actions.filter((a) => a.phase === "fix");
    const blocks = [
      { callout: { text: res.verdict.go ? `Rehearsed: ${res.verdict.d}. Run the same steps in production, in this order.` : `Not ready: ${res.verdict.t}. ${res.verdict.d || ""}`, tone: res.verdict.go ? "green" : "red" } },
      { h: "1. What failed" }, { kv: [["Production", sigTxt(res.psig)], ["Change behind it", res.changed.map((x) => `${x.obj} ${x.par} from ${x.before || "–"} to ${x.after || "–"}`).join("; ") || "–"], ["Phones", res.devs.map((d) => `${d.model} ${d.sw}${d.share ? ` (${d.share})` : ""}`).join("; ") || "–"]] },
      { h: "2. The steps that worked, in order" }, { table: { headers: ["#", "Step", "Lab time (UTC)", "Observed after it"], rows: steps.map((s, i) => [i + 1, s.detail, hms(s.t), i === 0 && Number.isFinite(res.rec) ? `first registration ${dur(res.rec)} later` : ""]) } },
      { h: "3. Expected behaviour" }, { bullets: [fl ? `While the fault holds: ${sigTxt(fl.sig)}.` : "", fx ? `After the fix: registrations recover within ${dur(res.rec)}; ${fx.ok} of ${fx.att} succeeded in the lab fix phase.` : "", `Gate: registration success at or above ${res.floor} % within ${res.recMin} min, otherwise roll back.`].filter(Boolean) },
      { h: "4. Rollback" }, { bullets: res.changed.map((x) => `Back-out of the fix: return ${x.obj} ${x.par} from ${x.fix || "the corrected value"} to ${x.after || "–"}, the state before the fix, only if the fix makes things worse`).concat(["The decision rests with the change owner."]) },
      { h: "5. Before production" }, { bullets: [`Open-source reference: confirm vendor-specific behaviour on your test nodes${res.devs.length ? ` and on test phones ${res.devs.map((d) => `${d.model} ${d.sw}`).join(", ")}` : ""}.`, "Attach the proof pack to the change record."] },
    ];
    const ch = chartSvg(res); if (ch) blocks.splice(1, 0, { svg: ch, caption: "Lab registration success through the run" });
    return { filename: TK.fileName("Rehearsed_MOP", "docx"), data: await TK.makeDoc({ title: "Rehearsed MOP", subtitle: `${sigTxt(res.psig)}`, meta: TK.reportMeta(TK.S.ctx, [["Lab run", res.runNo ? `run ${res.runNo}` : "–"], ["Verdict", res.verdict.t]]), blocks }, "docx") };
  }

  TK.tool({
    code: "VOICE-09", name: "Proof Lab", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Judges a lab rehearsal of a fix. It compares the fault you rebuilt in the lab with the one seen in production, then measures how fast registrations came back after the fix.",
    intro: "Load the masked production traces of the failing registrations, the configuration before and after the change, and the lab run: its capture, its run log and a node list. The fix is judged only if the lab failed in the same way as production.",
    /*who*/ who: "For voice core engineers who try a fix in a lab before they touch production.", /*end*/
    /*limits*/ limits: [
      "It reads IMS registrations over SIP, and the Diameter answers behind them. Other call procedures are not judged.",
      "It does not run the lab. You run it, and the tool judges the files of that run.",
      "An open-source core follows the standards, not your vendor's software. Behaviour that is specific to a vendor has to be confirmed on your own test nodes.",
      "Encrypted SIP cannot be read, so capture at a point where the signalling is in clear.",
    ], /*end*/
    /*sources*/ sources: [
      ["RFC 3261", "https://www.rfc-editor.org/rfc/rfc3261", "SIP registration and its answer codes"],
      ["RFC 6733", "https://www.rfc-editor.org/rfc/rfc6733", "Diameter answers, including 3002, unable to deliver"],
      ["3GPP TS 29.229", "https://www.3gpp.org/dynareport/29229.htm", "the Cx interface between the IMS core and the subscriber server"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      if (r.planned) return `There is no lab run yet. The fault to rebuild is: ${sigTxt(r.psig)}.`;
      const ph = (p) => r.phases.find((x) => x.p === p), fl = ph("fault"), fx = ph("fix");
      if (!r.verdict.go) return `<b>No proof yet.</b> ${r.checks.filter((c) => c.s === "fail").map((c) => `${c.t}: ${c.s2}`).join("; ")}.`;
      return `<b>The fix held in the lab.</b> The lab failed in the same way as production: ${r.psig.dia ? `${r.psig.dia.app} ${r.psig.dia.req} answered ${r.psig.dia.code}` : `REGISTER answered ${r.psig.sip.code}`}, with ${fl.att - fl.ok} of ${fl.att} registrations lost. After the fix <b>${fx.ok} of ${fx.att}</b> succeeded, the first one ${dur(r.rec)} after the fix phase began.`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { production_attempts: r.po.att, production_failed: r.po.att - r.po.ok, production_share_after: r.po.shareAfter, first_failure: new Date(r.po.first).toISOString().slice(0, 19), sip: r.psig.sip ? `${r.psig.sip.code} x ${r.psig.sip.n}` : "none", diameter: r.psig.dia ? `${r.psig.dia.code} by ${r.psig.dia.by} x ${r.psig.dia.n}` : "none", changed: r.changed.map((x) => `${x.obj} ${x.par}`).join(", "), devices: r.devs.length };
      if (!r.planned) { f.result = r.verdict.go ? "held" : "no proof"; f.recovery_seconds = r.rec / 1000; f.replayed = r.replay.length; r.phases.forEach((p) => { f[`${p.p} attempts`] = p.att; f[`${p.p} succeeded`] = p.ok; f[`${p.p} packets`] = r.pack.find((x) => x.p === p.p).pk.length; if (p.sig.dia) f[`${p.p} cause`] = `${p.sig.dia.code} by ${p.sig.dia.by} x ${p.sig.dia.n}`; }); } return f;
    }, /*end*/
    seeHint: "The lab run judged phase by phase, against the production signature",
    inputs: [
      { id: "prod", name: "Masked traces of the failure", get: "Probes or node trace function", fmt: "PCAP · identities masked", accept: ".pcap,.pcapng,.cap,.zip" },
      { id: "cfg", name: "Configuration excerpt", get: "Element manager export, relevant objects only", fmt: "CSV · object, parameter, before, after, corrected", accept: ".csv,.xlsx,.txt,.xml" },
      { id: "dev", name: "Phone and software details", get: "Ticket or device team", fmt: "Model, software load", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "lab", name: "Lab run", get: "Your lab: open-source 5G core and IMS, simulated phones", fmt: "PCAP of the run · run log CSV: utc, phase, event, detail · node list", accept: ".pcap,.pcapng,.cap,.csv,.xlsx,.zip", optional: true },
      { id: "floor", name: "Success floor", get: "Your change policy", fmt: "Registration success the fix must restore", field: { type: "number", value: 99, unit: "%", step: 0.5, min: 50, sample: true } },
      { id: "rec", name: "Recovery limit", get: "Your change policy", fmt: "Minutes the fix has to show it", field: { type: "number", value: 2, unit: "min", step: 1, min: 1, sample: true } },
    ],
    steps: ["Integrity check", "Identities masked", "Conditions rebuilt", "Fault injected", "Fix applied", "Proof pack saved"],
    miss: "If the lab does not show the same failure, no fix is judged. The page then says what differed.",
    sample, run, render, tz: 0,
    deliver: [
      { name: "Proof_Pack", fmt: ["zip"], desc: "One masked capture per phase, the run log and the failure in words.", make: async (res) => packZip(res) },
      { name: "Lab_Success_Chart", fmt: ["png"], desc: "Registration success through the lab run.", make: async (res) => (await TK.svgRaster(chartSvg(res), "png", 2)).bytes },
      { name: "Rehearsed_MOP", fmt: ["docx"], desc: "The steps that worked, in order, with the gate and the way back.", make: (res) => mopDoc(res) },
    ],
    money: { terms: [{ id: "a", label: "Failed changes avoided" }, { id: "b", label: "Cost of each" }, { id: "c", label: "Training days in the lab" }, { id: "d", label: "Cost of a paid course day" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per year", note: "All values are yours. The proof pack records what was rehearsed and with which result." },
    tech: [
      "Trying a routing or configuration fix before the next change window.",
      "Giving the change board a capture of the fault and of the recovery, not only a statement.",
      "Writing the procedure from the steps that worked, in the order in which they were done.",
      "Practising with new engineers on a fault that really happened.",
    ],
  });
})();
