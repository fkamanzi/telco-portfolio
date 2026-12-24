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
/* VOICE-07 Automated RCA */
(function () {
  const MIN = 60000, H = 3600000, DAY = 86400000, WEEK = 7 * DAY, LOOKBACK = 120 * MIN, V = 10415;
  const REVERT = /roll ?back|revert|back ?out|undo/i, COMMIT = /config(uration)?[ _-]*(commit|committed|change[sd]?|saved|applied)/i, CLOCK = /\bntp\b|clock|time ?sync|synchroni[sz]/i;
  const hms = (t) => TK.fmtTime(t, { sec: true, timeOnly: true }), ft = (t) => TK.fmtTime(t, { sec: true });
  const dur = (ms) => { if (!Number.isFinite(ms)) return "–"; const s = Math.round(Math.abs(ms) / 1000); if (s < 60) return `${s} s`; const m = Math.floor(s / 60), r = s % 60; if (m < 60) return r ? `${m} min ${r} s` : `${m} min`; const h = Math.floor(m / 60), mm = m % 60; return mm ? `${h} h ${mm} min` : `${h} h`; };
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;
  const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const has = (txt, word) => !!word && new RegExp(`(^|[^A-Za-z0-9-])${reEsc(word)}([^A-Za-z0-9]|$)`, "i").test(String(txt || ""));
  const between = (t, w) => t >= w[0] && t <= w[1];
  const objLabel = (o) => String(o).replace(/[/,]\s*Region=/i, " · ").replace(/^[A-Za-z]+=/, "");
  const g = (r, i) => (i >= 0 && r[i] !== undefined && r[i] !== null ? String(r[i]).trim() : "");

  /* ---------- sample: incident 4471, a night of VoLTE setup failures in two regions; names, numbers and addresses illustrative ---------- */
  function sample() {
    const G = TK.gen, rnd = TK.rng(4471), avp = G.avp, grp = (code, kids, vend) => G.avp(code, G.bytes(...kids), vend);
    const D0 = Date.UTC(2026, 9, 9), B0 = D0 - WEEK, T = (d, h, m, s) => d + h * H + m * MIN + (s || 0) * 1000;
    const IP = { P1: "10.30.1.10", P2: "10.30.1.20", R1: "10.10.5.50", R2: "10.10.5.60" };
    const realmI = "ims.mnc001.mcc001.3gppnetwork.org", realmE = "epc.mnc001.mcc001.3gppnetwork.org", HOST = { [IP.P1]: "pcscf1." + realmI, [IP.R1]: "pcrf1." + realmE, [IP.R2]: "pcrf2." + realmE };
    const fault = [T(D0, 2, 14, 5), T(D0, 7, 31, 35)], down = T(D0, 2, 14, 50), back = T(D0, 7, 31, 38);
    const files = [{ name: "rx_pcscf1_0155_0300.pcap", w: [T(D0, 1, 55), T(D0, 3, 0)], gap: 12000, pk: [] }, { name: "rx_pcscf1_0715_0800.pcap", w: [T(D0, 7, 15), T(D0, 8, 0)], gap: 3200, pk: [] }];
    let hbh = 0x51a0, tsn = 900, sess = 30100;
    const dia = (f, t, src, dst, cmd, req, app, h, avps) => f.pk.push(G.frame(t, src, dst, G.sctp(3868, 3868, tsn++, 46, G.diameter(cmd, req, app, h, avps)), 132));
    const r1Up = (t) => t < fault[0] || t >= back;   // PCRF-1 reachable from P-CSCF-1
    files.forEach((f) => {
      // watchdogs to both policy servers; towards PCRF-1 none once the association is down
      for (let t = f.w[0] + 7000; t < f.w[1]; t += 30000) [IP.R1, IP.R2].forEach((ip, k) => {
        const tt = t + k * 4100; if (ip === IP.R1 && tt >= down && tt < back) return; const h = hbh++;
        dia(f, tt, IP.P1, ip, 280, true, 0, h, [avp(264, HOST[IP.P1]), avp(296, realmI)]);
        if (ip === IP.R2 || r1Up(tt)) dia(f, tt + 1.1, ip, IP.P1, 280, false, 0, h, [avp(268, 2001), avp(264, HOST[ip]), avp(296, realmE)]);
      });
      // one Rx session per call: the policy server is the one holding the UE's IP-CAN session
      for (let t = f.w[0] + 2500 + rnd() * f.gap; t < f.w[1] - 3000; t += f.gap * (0.55 + 0.9 * rnd())) {
        const onR1 = rnd() < 0.22, sid = `${HOST[IP.P1]};1760${sess};${sess++}`, ue = `100.64.${Math.floor(rnd() * 200) + 20}.${Math.floor(rnd() * 240) + 10}`, num = `1555010${String(Math.floor(rnd() * 10000)).padStart(4, "0")}`, lp = 40000 + Math.floor(rnd() * 900) * 2, rp = 31000 + Math.floor(rnd() * 900) * 2;
        const peer = onR1 && !r1Up(t) && t >= down ? IP.R2 : onR1 ? IP.R1 : IP.R2, h = hbh++;
        dia(f, t, IP.P1, peer, 265, true, 16777236, h, [avp(263, sid), avp(258, 16777236), avp(264, HOST[IP.P1]), avp(296, realmI), avp(283, realmE), avp(504, "IMS Services", V),
          grp(517, [avp(518, 1, V), grp(519, [avp(509, 1, V), avp(507, `permit out 17 from 10.30.9.40 ${rp} to ${ue} ${lp}`, V), avp(507, `permit in 17 from ${ue} ${lp} to 10.30.9.40 ${rp}`, V)], V), avp(520, 0, V), avp(516, 49000, V), avp(515, 49000, V), avp(511, 2, V)], V),
          avp(505, `pcscf1-0a1e010a-${(sess * 7919).toString(16)}`, V), avp(8, G.ip(ue)), avp(513, 2, V), avp(513, 9, V), grp(443, [avp(450, 0), avp(444, num)])]);
        if (onR1 && !r1Up(t)) {
          if (peer === IP.R2) dia(f, t + 5.5 + rnd() * 2, IP.R2, IP.P1, 265, false, 16777236, h, [avp(263, sid), avp(258, 16777236), avp(264, HOST[IP.R2]), avp(296, realmE), grp(297, [avp(266, V), avp(298, 5065)])]);
          continue;   // towards PCRF-1 the request is lost; towards PCRF-2 there is no IP-CAN session to bind it to
        }
        dia(f, t + 7 + rnd() * 5, peer, IP.P1, 265, false, 16777236, h, [avp(263, sid), avp(258, 16777236), avp(264, HOST[peer]), avp(296, realmE), avp(268, 2001)]);
        const te = t + 45000 + rnd() * 140000;
        if (te < f.w[1] - 2000 && (peer === IP.R2 || r1Up(te))) { const h2 = hbh++; dia(f, te, IP.P1, peer, 275, true, 16777236, h2, [avp(263, sid), avp(258, 16777236), avp(264, HOST[IP.P1]), avp(296, realmI), avp(283, realmE), avp(295, 1)]); dia(f, te + 6, peer, IP.P1, 275, false, 16777236, h2, [avp(263, sid), avp(264, HOST[peer]), avp(296, realmE), avp(268, 2001)]); }
      }
    });
    { const f = files[1], h = hbh++; dia(f, back, IP.P1, IP.R1, 257, true, 0, h, [avp(264, HOST[IP.P1]), avp(296, realmI), avp(257, G.bytes(G.u8(0, 1), G.ip(IP.P1))), avp(266, V), avp(269, "IMS core"), avp(258, 16777236)]); dia(f, back + 2.4, IP.R1, IP.P1, 257, false, 0, h, [avp(268, 2001), avp(264, HOST[IP.R1]), avp(296, realmE), avp(257, G.bytes(G.u8(0, 1), G.ip(IP.R1))), avp(266, V), avp(269, "Policy"), avp(258, 16777236)]); }

    // PM: 15-minute VoLTE setup counters per region, local time without a zone as the OSS writes them
    const L = (t) => { const d = new Date(t + 120 * MIN), p = (n) => String(n).padStart(2, "0"); return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`; };
    const prof = (h) => 0.13 + 0.87 / (1 + Math.exp(-(h - 6.3) * 1.5));
    const pm = ["start_time,object,volte_setup_att,volte_setup_succ"];
    [B0, D0].forEach((d) => { for (let i = 0; i < 40; i++) { const t = d + i * 15 * MIN, h = (t - d) / H + 0.125; [["P-CSCF-1", "North", 1], ["P-CSCF-1", "East", 0.8], ["P-CSCF-2", "South", 1.1], ["P-CSCF-2", "West", 0.7]].forEach(([n, r, k]) => {
      if (d === D0 && r === "East" && i === 18) return;   // one interval never collected
      const att = Math.round(2500 * k * prof(h) * (0.93 + 0.14 * rnd())), ov = d === D0 && n === "P-CSCF-1" ? Math.max(0, Math.min(t + 15 * MIN, fault[1]) - Math.max(t, fault[0])) / (15 * MIN) : 0;
      pm.push(`${L(t)},${n}/Region=${r},${att},${Math.round(att * (0.9932 + 0.0028 * rnd()) * (1 - 0.22 * ov))}`); }); } });

    // alarms: NE time and OSS time; P-CSCF-1's clock runs 48 s behind, its NTP alarm says why
    const Z = (t) => new Date(Math.round(t / 1000) * 1000).toISOString().replace(".000Z", "Z");
    const A = (ne, skew, clr, obj, sev, name) => `${Z(ne)},${Z(ne + skew)},${clr ? Z(clr) : ""},${obj},${sev},${name}`;
    const alarms = ["ne_raised_time,oss_received_time,cleared_time_ne,managed_object,severity,alarm_name",
      A(T(D0 - 2 * DAY, 11, 2, 40), 48000, 0, "P-CSCF-1", "Warning", "NTP synchronisation lost"),
      A(T(B0, 3, 1, 10), 2000, T(B0, 3, 44, 0), "TAS-1", "Minor", "Disk usage above 80 %"),
      A(T(B0, 4, 22, 0), 1000, T(B0, 4, 51, 0), "AGG-R1", "Minor", "Fan tray speed low"),
      A(T(D0, 2, 10, 20), 1000, 0, "AGG-R2", "Warning", "Configuration committed"),
      A(T(D0, 2, 13, 59), 48000, T(D0, 7, 30, 57), "P-CSCF-1", "Major", "Diameter peer PCRF-1 unreachable"),
      A(T(D0, 2, 16, 12), 48000, T(D0, 7, 33, 10), "P-CSCF-1", "Major", "Rx session establishment failures above threshold"),
      A(T(D0, 2, 20, 31), 2000, T(D0, 7, 36, 2), "S-CSCF-1", "Minor", "SIP 5xx responses above threshold"),
      A(T(D0, 3, 2, 5), 2000, T(D0, 3, 47, 0), "TAS-1", "Minor", "Disk usage above 80 %"),
      A(T(D0, 4, 25, 0), 1000, T(D0, 4, 52, 0), "AGG-R1", "Minor", "Fan tray speed low"),
      A(T(D0, 7, 31, 2), 1000, 0, "AGG-R2", "Warning", "Configuration committed")].join("\r\n");
    const Lz = (t) => `${L(t)}:${String(new Date(t).getUTCSeconds()).padStart(2, "0")} +02:00`;
    const changes = ["number,short_description,configuration_item,actual_start,actual_end,state,post_change_check",
      `CHG0031185,TAS-1 log rotation schedule,TAS-1,${Lz(T(D0, 1, 30))},${Lz(T(D0, 1, 41))},Closed,log files rotated`,
      `CHG0031187,Route summarisation for the signalling VLANs towards the policy site,AGG-R2,${Lz(T(D0, 2, 10))},${Lz(T(D0, 2, 24))},Closed,ping from the NOC jump host to PCRF-1 and PCRF-2`,
      `CHG0031190,Firmware update on the lab broadband gateway,BNG-LAB-1,${Lz(T(D0, 5, 0))},${Lz(T(D0, 5, 40))},Closed,lab login works`,
      `CHG0031187-RB,Rollback of CHG0031187 on AGG-R2,AGG-R2,${Lz(T(D0, 7, 31))},${Lz(T(D0, 7, 36))},Closed,Rx AAR from P-CSCF-1 answered by PCRF-1`].join("\r\n");
    // tickets: complaints from the morning, and the incident opened from them
    const tk = ["number,type,parent,opened_at,resolved_at,category,short_description,region,caller,state", `INC4471,Incident,,${Lz(T(D0, 6, 58))},${Lz(T(D0, 7, 44))},Voice,Mass complaint: VoLTE calls failing in North and East,North East,,Resolved`];
    const texts = ["Calls fail to connect", "Cannot call out, call ends before ringing", "Outgoing calls drop straight away", "No calls since this morning"];
    let t = T(D0, 6, 40, 12); for (let i = 0; i < 24 && t < T(D0, 7, 40); i++) { tk.push(`CS${104800 + i},Complaint,INC4471,${Lz(t)},${Lz(T(D0, 7, 50) + i * 60000)},Voice,"${texts[i % 4]}",${rnd() < 0.6 ? "North" : "East"},+1555010${String(Math.floor(rnd() * 10000)).padStart(4, "0")},Closed`); t += (rnd() * 3.2 + 0.6) * MIN; }
    const nodes = ["node,type,ip,site,serves,release", "P-CSCF-1,P-CSCF,10.30.1.10,DC-A,North East,IMS-A 21.3 (illustrative)", "P-CSCF-2,P-CSCF,10.30.1.20,DC-B,South West,IMS-A 21.3 (illustrative)", "PCRF-1,PCRF,10.10.5.50,DC-P,,PCRF-B 7.1 (illustrative)", "PCRF-2,PCRF,10.10.5.60,DC-Q,,PCRF-B 7.1 (illustrative)", "S-CSCF-1,S-CSCF,10.30.2.20,DC-A,,", "TAS-1,TAS,10.30.3.30,DC-A,,", "AGG-R1,Router,,DC-A,,", "AGG-R2,Router,,DC-A,,", "AGG-R3,Router,,DC-B,,", "CORE-R1,Router,,DC-P,,", "CORE-R2,Router,,DC-Q,,"].join("\r\n");
    const paths = ["from,to,via", "P-CSCF-1,PCRF-1,AGG-R2 CORE-R1", "P-CSCF-1,PCRF-2,AGG-R1 CORE-R2", "P-CSCF-2,PCRF-1,AGG-R3 CORE-R1", "P-CSCF-2,PCRF-2,AGG-R3 CORE-R2"].join("\r\n");
    return {
      alarms: [{ name: "oss_alarms_2026-10-02_and_10-09.csv", data: alarms }, { name: "itsm_changes_2026-10-09.csv", data: changes }],
      pm: [{ name: "volte_setup_15min_incident_and_week_before.csv", data: pm.join("\r\n") }],
      traces: files.map((f) => ({ name: f.name, data: TK.pcap.write(f.pk.sort((a, b) => a.t - b.t), 1) })),
      tickets: [{ name: "itsm_tickets_INC4471.csv", data: tk.join("\r\n") }],
      topo: [{ name: "voice_nodes.csv", data: nodes }, { name: "signalling_paths.csv", data: paths }],
    };
  }

  /* ---------- masking for the escalation capture: subscriber numbers and the UE's address ---------- */
  const GROUPED = new Set([443, 456, 510, 517, 519, 1001, 1003, 1016, 1018, 1034, 1058]);
  const ipOff = (pkt) => { const d = pkt.data; if (pkt.link === 1) { let o = 14, et = (d[12] << 8) | d[13]; while ((et === 0x8100 || et === 0x88a8) && o + 4 <= d.length) { et = (d[o + 2] << 8) | d[o + 3]; o += 4; } return o; } return { 113: 16, 276: 20, 101: 0, 12: 0, 14: 0, 228: 0, 229: 0, 0: 4, 108: 4 }[pkt.link]; };
  function standIn(ip, salt) { const o = ip.split(".").map(Number), s = TK.hash32(salt + ip); const f = (v, k) => { const r = (s >>> k) % 997; return v < 10 ? (v * 3 + 5 + r) % 10 : v < 100 ? 10 + ((v - 10) * 7 + 31 + r) % 90 : 100 + ((v - 100) * 11 + 47 + r) % 156; }; return [o[0], o[1], f(o[2], 3), f(o[3], 11)].join("."); }
  /* stand-ins never equal a real value seen in the files: a masked number or address must not be someone else's */
  function standIns(ips, salt) { const real = new Set(ips), used = new Set(), out = new Map(); ips.forEach((ip) => { let k = 0, v; do { v = standIn(ip, `${salt}#${k++}`); } while ((real.has(v) || used.has(v)) && k < 60); used.add(v); out.set(ip, v); }); return out; }
  function numMasker(avoid) { const used = new Map(), taken = new Set(); return (d) => { if (used.has(d)) return used.get(d); let k = 0, v; do { const h = TK.hash32(`${TK.mask.salt}|${d}|${k++}`); v = d.slice(0, 5) + Array.from(d.slice(5)).map((c, i) => String((TK.hash32(`${h}:${i}`) >>> 3) % 10)).join(""); } while ((avoid.has(v) || taken.has(v)) && k < 60); taken.add(v); used.set(d, v); return v; }; }
  function maskPkt(pkt, ue, num) {
    const p = TK.pcap.maskPacket({ ...pkt }).pkt; p.link = pkt.link; const d = p.data, o = ipOff(p); if (o === undefined || (d[o] >> 4) !== 4) return p;
    const sw = (pos) => { const to = ue.get(Array.from(d.subarray(pos, pos + 4)).join(".")); if (to) d.set(to.split(".").map(Number), pos); };
    sw(o + 12); sw(o + 16); d[o + 10] = 0; d[o + 11] = 0; const c = TK.gen.sum16(d.subarray(o, o + (d[o] & 15) * 4)); d[o + 10] = c >> 8; d[o + 11] = c & 255;
    const l = TK.pcap.dissect({ data: d, link: p.link }); if (!l) return p;
    const bodies = l.l4 === "SCTP" ? (l.chunks || []).map((x) => x.data).filter(Boolean) : l.payload ? [l.payload] : [];
    for (const b of bodies) {
      if (TK.diam.isHeader(b)) { const walk = (u8) => TK.diam.avps(u8, 0, u8.length).forEach((a) => { if (GROUPED.has(a.code)) walk(a.data); else if (a.code === 8 && a.data.length === 4) { const to = ue.get(Array.from(a.data).join(".")); if (to) a.data.set(to.split(".").map(Number)); } else if (a.code === 444 || a.code === 1 || a.code === 701) { const v = TK.decodeText(a.data); if (num && /^\d{6,15}$/.test(v)) a.data.set(TK.utf8(num(v))); else TK.pcap.maskDigits(a.data, 0, a.data.length, 5); } }); walk(b.subarray(20)); }
      const txt = new TextDecoder("latin1").decode(b);
      ue.forEach((to, ip) => { let at = txt.indexOf(ip); while (at >= 0) { if (!/[\d.]/.test(txt[at - 1] || "") && !/\d/.test(txt[at + ip.length] || "")) for (let k = 0; k < to.length; k++) b[at + k] = to.charCodeAt(k); at = txt.indexOf(ip, at + 1); } });
    }
    if (l.l4 === "UDP" && l.payload) { const off = l.payload.byteOffset - d.byteOffset; d[off - 2] = 0; d[off - 1] = 0; }
    return p;
  }

  /* ---------- request/answer pairing, judged only where a capture runs on past the request ---------- */
  const APPS = { 16777236: "Rx", 16777238: "Gx", 16777251: "S6a", 16777216: "Cx", 16777217: "Sh", 4: "Gy/Ro" };
  const dname = (m) => (TK.diam.cmd[m.code] ? TK.diam.cmd[m.code][m.req ? 0 : 1] : m.name);
  function pairUp(msgs, covers, nameOf, typeOf) {
    const judge = (t) => covers.some((w) => t >= w[0] && t <= w[1] - 5000);
    const open = new Map(), reqs = [], fails = [];
    for (const m of msgs) {
      let isReq = false, key = null, rkey = null;
      if (m.proto === "Diameter") { isReq = m.req; key = `${m.src}>${m.dst}|D${m.hbh}`; rkey = `${m.dst}>${m.src}|D${m.hbh}`; }
      else if (m.proto === "GTPv2") { isReq = TK.gtp2.respOf[m.type] !== undefined; key = `${m.src}>${m.dst}|G${m.seq}`; rkey = `${m.dst}>${m.src}|G${m.seq}`; }
      else if (m.proto === "PFCP") { isReq = m.req; key = `${m.src}>${m.dst}|P${m.seq}`; rkey = `${m.dst}>${m.src}|P${m.seq}`; }
      else continue;
      if (isReq) { const q = { t: m.t, from: m.src, to: m.dst, proto: m.proto, name: m.proto === "Diameter" ? dname(m) : m.name, app: m.app, ans: null, m, judged: judge(m.t) }; reqs.push(q); open.set(key, q); continue; }
      const q = open.get(rkey); if (q && !q.ans) { q.ans = m; q.rt = m.t - q.t; open.delete(rkey); }
      const out = TK.std.outcome(m); if (out && out.ok === false) fails.push({ t: m.t, from: nameOf(m.src), to: nameOf(m.dst), proto: m.proto, name: m.proto === "Diameter" ? `${q ? q.name : dname(m)} answer` : m.name, app: m.app, code: out.code, text: out.text, table: out.table, m });
    }
    const ifaceOf = (qs, a, b) => { const app = TK.uniq(qs.map((q) => q.app).filter((x) => x && APPS[x])); if (app.length) return APPS[app[0]]; const ty = [typeOf(a), typeOf(b)].join(" "); return /CSCF/.test(ty) && /PCRF|PCF/.test(ty) ? "Rx" : /GW/.test(ty) && /PCRF/.test(ty) ? "Gx" : /MME/.test(ty) && /HSS/.test(ty) ? "S6a" : qs[0].proto; };
    const pairs = [], runs = [];
    for (const [, qs] of TK.groupBy(reqs, (q) => `${q.from}>${q.to}|${q.proto}`)) {
      qs.sort((a, b) => a.t - b.t); const from = nameOf(qs[0].from), to = nameOf(qs[0].to);
      const pr = { from, to, fromIp: qs[0].from, toIp: qs[0].to, proto: qs[0].proto, iface: ifaceOf(qs, from, to), n: qs.length, ans: qs.filter((q) => q.ans).length, judged: qs.filter((q) => q.judged).length, ansJ: qs.filter((q) => q.judged && q.ans).length, rt: TK.median(qs.filter((q) => q.ans).map((q) => q.rt)), names: TK.uniq(qs.map((q) => q.name)), first: qs[0].t, last: qs[qs.length - 1].t };
      pairs.push(pr);
      let cur = null, prevAns = NaN;
      for (const q of qs) {
        if (!q.judged && !q.ans) continue;
        if (!q.ans) { if (!cur) cur = { pair: pr, first: q.t, prev: prevAns, last: q.t, n: 0, names: {} }; cur.last = q.t; cur.n++; cur.names[q.name] = (cur.names[q.name] || 0) + 1; }
        else { if (cur) { cur.next = q.t; cur.nextName = q.name; if (cur.n >= 2) runs.push(cur); cur = null; } prevAns = q.t; }
      }
      if (cur && cur.n >= 2) { cur.next = NaN; runs.push(cur); }
    }
    return { reqs, pairs, runs, fails };
  }

  /* ---------- the analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, thr = TK.num(o.thr), recMin = TK.num(o.rec);
    if (!Number.isFinite(thr) || !Number.isFinite(recMin)) ctx.fail('Set "Deviation rule" and "Recovery window": the verdict follows your rule, never a default.', [{ what: "Your rule", how: "Points worse than the same interval a week earlier, and the minutes a fix has to show its effect." }]);
    const evIn = await TK.core.expand(ctx, F.alarms || []), pmIn = await TK.core.expand(ctx, F.pm || []), trIn = await TK.core.expand(ctx, F.traces || []), tkIn = await TK.core.expand(ctx, F.tickets || []);
    if (!evIn.length && !pmIn.length && !trIn.length) ctx.fail("Evidence is needed: a cause is never written without it.", [{ what: "Alarms and change records", how: "OSS fault export and ITSM change export for the incident window: CSV." }, { what: "PM for the affected procedure", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME), incident window and the same window one week earlier." }, { what: "Traces", how: "PCAP from the probes on the involved interfaces, masked or to be masked here." }, { what: "Tickets", how: "ITSM export with first-seen times." }]);
    ctx.step(0, "run");
    const sources = [], requests = [];
    const zoneTag = (s) => (/(UTC|GMT)\s*[+-]\d|[+-]\d{2}:?\d{2}\s*\)?\s*$|\b(UTC|GMT)\b|\dZ$/i.test(String(s)) ? "zone in the file" : `no zone: read as ${TK.fmtOffset(TK.time.defaultOffset)} (your setting)`);

    // topology: node list and signalling paths
    const inv = new Map(), ipName = new Map(), paths = [];
    for (const f of F.topo || []) for (const tb of await f.sheets()) {
      const I = (re) => tb.idx(re), pf = I([/^(from|a[ _]?end|source)$/i]), pt = I([/^(to|b[ _]?end|destination)$/i]), pv = I([/^(via|path|hops|transport)$/i]);
      if (pf >= 0 && pt >= 0 && pv >= 0) { tb.rows.forEach((r) => paths.push({ a: g(r, pf), b: g(r, pt), via: g(r, pv).split(/[\s>,;|]+/).filter(Boolean) })); continue; }
      const n = I([/^(node|ne|name|node[ _]?name|element)$/i]); if (n < 0) continue;
      const ty = I([/^(type|role|node[ _]?type)$/i]), ip = I([/^(ip|ip[ _]?address|address)$/i]), sv = I([/^(serves|regions?|area|coverage)$/i]), rl = I([/^(release|sw|software|version)$/i]);
      tb.rows.forEach((r) => { const nm = g(r, n); if (!nm) return; inv.set(nm, { type: g(r, ty), serves: g(r, sv).split(/[\s,;|]+/).filter(Boolean), release: g(r, rl) }); if (g(r, ip)) ipName.set(g(r, ip), nm); });
    }
    const nameOf = (ip) => ipName.get(ip) || ip, typeOf = (n) => ((inv.get(n) || {}).type || TK.core.typeOf(n)).toUpperCase();
    const viaOf = (a, b) => (paths.find((p) => (p.a === a && p.b === b) || (p.a === b && p.b === a)) || {}).via || [];

    // alarms and change records
    const alarms = [], changes = [];
    for (const f of evIn) {
      let tb; try { tb = await f.table(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const hd = tb.headers.join(" ");
      if (/configuration[ _]?item|\bci\b|post[ _]?change|change[ _]?(number|id)|actual[ _]?start|implementation/i.test(hd) || tb.rows.slice(0, 5).some((r) => /^(CHG|CRQ|RFC|CR)[-_]?\d/i.test(String(r[0])))) {
        const I = (re) => tb.idx(re), ix = { id: I([/^(number|change|change[ _]?(id|number|ref)|id|ref)$/i, /number|change|ref/i]), desc: I([/^(short[ _]?description|summary|title|description)$/i, /desc|summary|title/i]), ci: I([/^(configuration[ _]?item|ci|cmdb[ _]?ci|target|node|element|device)$/i, /config|target|device/i]), start: I([/^(actual[ _]?start|work[ _]?start|start[ _]?time|implementation[ _]?start|start)$/i, /start/i]), end: I([/^(actual[ _]?end|work[ _]?end|end[ _]?time|implementation[ _]?end|end)$/i, /end/i]), check: I([/post[ _]?(change|implementation)[ _]?(check|test|verification)|verification|test[ _]?result/i]) };
        let n = 0; tb.rows.forEach((r, k) => { const st = TK.parseTime(r[ix.start]); if (!Number.isFinite(st)) return; changes.push({ id: g(r, ix.id) || `row ${k + 2}`, desc: g(r, ix.desc), ci: g(r, ix.ci), start: st, end: TK.parseTime(r[ix.end]), check: ix.check >= 0 ? g(r, ix.check) : null, file: f.name, row: k + 2 }); n++; });
        const cs = changes.filter((c) => c.file === f.name); sources.push({ file: f.name, kind: "Changes", rows: plural(n, "change"), from: Math.min(...cs.map((c) => c.start)), to: Math.max(...cs.map((c) => (Number.isFinite(c.end) ? c.end : c.start))), zone: zoneTag(tb.rows[0] ? tb.rows[0][ix.start] : ""), clock: "ITSM: times as people recorded them" });
        continue;
      }
      const c = TK.alarm.cols(tb); if (c.raise < 0 || c.obj < 0) { ctx.log(`${f.name}: neither an alarm export nor a change record`, "w"); continue; }
      const oi = tb.idx([/^(oss|server|system)[ _]?(received[ _]?|receive[ _]?)?(time|timestamp)$/i, /oss.*time|received|server[ _]?time|arrival/i]), ossI = oi === c.raise ? -1 : oi;
      let n = 0; tb.rows.forEach((r, k) => { const ne = TK.parseTime(r[c.raise]); if (!Number.isFinite(ne)) return; alarms.push({ ne, oss: ossI >= 0 ? TK.parseTime(r[ossI]) : NaN, clr: c.clear >= 0 ? TK.parseTime(r[c.clear]) : NaN, obj: TK.core.nodeOf(r[c.obj]), sev: g(r, c.sev), name: c.name >= 0 ? g(r, c.name) : "alarm", file: f.name, row: k + 2 }); n++; });
      const as = alarms.filter((a) => a.file === f.name); sources.push({ file: f.name, kind: "Alarms", rows: plural(n, "alarm"), from: Math.min(...as.map((a) => a.ne)), to: Math.max(...as.map((a) => a.ne)), zone: zoneTag(tb.rows[0] ? tb.rows[0][c.raise] : ""), ossCol: ossI >= 0 });
    }
    const skew = new Map(); for (const [node, as] of TK.groupBy(alarms.filter((a) => Number.isFinite(a.oss)), (a) => a.obj)) skew.set(node, { d: TK.median(as.map((a) => a.oss - a.ne)), n: as.length });
    alarms.forEach((a) => { const s = skew.get(a.obj); a.t = Number.isFinite(a.oss) ? a.oss : a.ne; a.tc = Number.isFinite(a.clr) ? a.clr + (s ? s.d : 0) : NaN; a.commit = COMMIT.test(a.name); a.clock = CLOCK.test(a.name); });
    changes.forEach((c) => { c.revert = REVERT.test(c.desc) || /-RB$|rollback/i.test(c.id); });

    // tickets: the incident and its complaints, masked on arrival
    const tickets = [];
    for (const f of tkIn) {
      let tb; try { tb = await f.table(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      tb.headers.forEach((h, i) => { if (TK.mask.idColumn(h)) tb.rows.forEach((r) => (r[i] = TK.mask.value(r[i], TK.mask.typeOf(h)))); });
      const I = (re) => tb.idx(re), ix = { n: I([/^(number|ticket|id|incident|case)$/i, /number|ticket/i]), ty: I([/^(type|ticket[ _]?type|record[ _]?type|class)$/i]), par: I([/^(parent|parent[ _]?incident|master|related[ _]?incident)$/i, /parent|master/i]), op: I([/^(opened[ _]?at|opened|created|first[ _]?seen|reported[ _]?at|open[ _]?time)$/i, /open|created|first/i]), rs: I([/^(resolved[ _]?at|resolved|closed[ _]?at|restored)$/i, /resolv|restor/i]), ds: I([/^(short[ _]?description|summary|title|description)$/i, /desc|summary/i]), rg: I([/^(region|area|location|site)$/i]) };
      let n = 0, zone = ""; tb.rows.forEach((r, k) => { const op = TK.parseTime(r[ix.op]); if (!Number.isFinite(op)) return; if (!zone) zone = zoneTag(r[ix.op]); tickets.push({ number: g(r, ix.n) || `row ${k + 2}`, type: g(r, ix.ty), parent: g(r, ix.par), opened: op, resolved: TK.parseTime(r[ix.rs]), desc: TK.mask.text(g(r, ix.ds)), region: g(r, ix.rg), file: f.name, row: k + 2 }); n++; });
      const ts = tickets.filter((x) => x.file === f.name); sources.push({ file: f.name, kind: "Tickets", rows: plural(n, "ticket"), from: Math.min(...ts.map((x) => x.opened)), to: Math.max(...ts.map((x) => x.opened)), zone, clock: "ITSM: first-seen as reported" });
    }
    const master = tickets.find((x) => /incident|major|master/i.test(x.type) && !x.parent) || tickets.find((x) => tickets.some((y) => y.parent && y.parent === x.number)) || tickets.slice().sort((a, b) => a.opened - b.opened)[0] || null;
    const complaints = tickets.filter((x) => x !== master).sort((a, b) => a.opened - b.opened);
    const inc = { ref: master ? master.number : "Incident", symptom: master ? master.desc : "symptom not stated in the tickets", scope: master ? master.region : "", opened: master ? master.opened : NaN, resolved: master ? master.resolved : NaN, firstSeen: tickets.length ? Math.min(...tickets.map((x) => x.opened)) : NaN };

    // PM: success over attempts from your counter names, or your formula sheet
    let pm = null; const kpis = [], defs = [];
    const pmFiles = [];
    for (const f of pmIn) { if (f.kind === "xlsx" || f.kind === "text") { const tb = await f.table(); const ki = tb.idx([/^(kpi|name|indicator)$/i]), fi = tb.idx([/^(formula|expression|definition)$/i]), bi = tb.idx([/^(better|direction|good)$/i]); if (ki >= 0 && fi >= 0 && tb.rows.length < 200) { tb.rows.forEach((r) => { if (g(r, fi)) defs.push({ name: g(r, ki), formula: g(r, fi), better: /lower|less|down/i.test(g(r, bi)) ? "lower" : "higher" }); }); continue; } } pmFiles.push(f); }
    if (pmFiles.length) {
      pm = await TK.core.loadPm(ctx, pmFiles);
      if (!defs.length) pm.counters.forEach((a) => { const m = /^(.*?)[_ .-]?(att|attempts?|req|requests?)$/i.exec(a); if (!m) return; const s = pm.counters.find((b) => b !== a && new RegExp(`^${reEsc(m[1])}[_ .-]?(succ|success(es)?|ok)$`, "i").test(b)); if (s) defs.push({ name: m[1].replace(/[_.-]+/g, " ").replace(/\bvolte\b/i, "VoLTE").replace(/\bvonr\b/i, "VoNR").replace(/\bims\b/i, "IMS").replace(/^\w/, (x) => x.toUpperCase()) + " success", formula: `100*${s}/${a}`, better: "higher", att: a, succ: s }); });
      const step = pm.steps[0] || 900;
      for (const [obj, rs] of TK.groupBy(pm.rows.filter((r) => Number.isFinite(r.value)), (r) => r.obj)) {
        const m = new Map(); rs.forEach((r) => { if (!m.has(r.t)) m.set(r.t, {}); const c = m.get(r.t); c[r.counter] = (c[r.counter] || 0) + r.value; });
        for (const d of defs) {
          const att = d.att || TK.core.denominator(d.formula), ts = Array.from(m.keys()).sort((a, b) => a - b);
          const pts = ts.map((t) => { const c = m.get(t), v = TK.kpi.val(d, { c }), bc = m.get(t - WEEK), b = bc ? TK.kpi.val(d, { c: bc }) : NaN; return { t, v, b, att: c[att], worse: d.better === "lower" ? v - b : b - v, dur: step }; }).filter((p) => Number.isFinite(p.v) && Number.isFinite(p.b));
          if (pts.length) kpis.push({ obj, node: TK.core.nodeOf(obj), region: (/Region=([^,/]+)/i.exec(obj) || [])[1] || obj.split(/[/,]/).slice(-1)[0], def: d, pts });
        }
      }
      sources.push({ file: pm.meta.files.join(", "), kind: "PM", rows: `${TK.fmt(pm.rows.length)} values, ${pm.objs.length} objects, ${step / 60}-min intervals`, from: pm.from, to: pm.to + step * 1000, zone: pm.meta.tz && pm.meta.tz.noZone ? `no zone: read as ${TK.fmtOffset(TK.time.defaultOffset)} (your setting)` : "zone in the file", clock: `${step / 60}-min intervals: no ordering inside one` });
    }

    // traces
    const caps = [], msgs = [], ue = new Set();
    for (const f of trIn) {
      let cap; try { cap = f.pcap(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const ig = TK.pcap.integrity(cap); ig.lines.forEach((l) => ctx.log(`${f.name}: ${l}`, "w"));
      const dec = TK.pcap.decode(cap); dec.msgs.forEach((m) => { m.pkt = cap.packets[m.i]; m.link = cap.link; m.file = f.name; if (m.proto === "Diameter") { const fr = (m.avps || []).find((a) => a.code === 8 && a.data.length === 4); if (fr) ue.add(Array.from(fr.data).join(".")); if (m.subscriptionId) m.subscriptionId = TK.mask.value(m.subscriptionId, "msisdn"); if (m.userName) m.userName = TK.mask.value(m.userName, "imsi"); } });
      msgs.push(...dec.msgs); caps.push({ f, from: ig.start, to: ig.end, n: cap.packets.length, m: dec.msgs.length, link: cap.link, ig });
      sources.push({ file: f.name, kind: "Trace", rows: `${TK.fmt(cap.packets.length)} packets, ${TK.fmt(dec.msgs.length)} messages`, from: ig.start, to: ig.end, zone: "capture clock (UTC by format)", clock: "probe clock: no event shared with the OSS" });
    }
    msgs.sort((a, b) => a.t - b.t);
    const covers = caps.map((c) => [c.from, c.to]).sort((a, b) => a[0] - b[0]);
    const pg = pairUp(msgs, covers, nameOf, typeOf);
    const UE = standIns(Array.from(ue), TK.mask.salt);
    ctx.step(0, "ok", `${sources.length} files: ${["Alarms", "Changes", "PM", "Trace", "Tickets"].map((k) => { const s = sources.filter((x) => x.kind === k); return s.length ? `${k.toLowerCase()} ${s.length}` : ""; }).filter(Boolean).join(", ")}; ${plural(alarms.length, "alarm")}, ${plural(changes.length, "change")}, ${plural(tickets.length, "ticket")}${pm ? `, ${TK.fmt(pm.rows.length)} PM values` : ""}${msgs.length ? `, ${TK.fmt(msgs.length)} signalling messages` : ""}`);

    // windows: from the evidence, not from the first complaint
    const anchor = Number.isFinite(inc.firstSeen) ? inc.firstSeen : pm ? pm.to : msgs.length ? msgs[0].t : alarms.length ? Math.max(...alarms.map((a) => a.t)) : Date.now();
    const W = [anchor - 12 * H, (Number.isFinite(inc.resolved) ? inc.resolved : anchor) + 3 * H], BW = [W[0] - WEEK, W[1] - WEEK];
    // deviations from baseline
    const baseAl = alarms.filter((a) => between(a.t, BW)), recurs = (a) => baseAl.some((b) => b.obj === a.obj && b.name === a.name && Math.abs((a.t - WEEK) - b.t) < 3 * H);
    const inW = alarms.filter((a) => between(a.t, W)), alDev = inW.filter((a) => !recurs(a) && !a.commit && !a.clock);
    const kpiDev = kpis.map((k) => ({ k, bad: k.pts.filter((p) => p.worse >= thr && between(p.t, W)) })).filter((x) => x.bad.length);
    const devs = [];
    pg.runs.filter((r) => between(r.first, W)).forEach((r) => devs.push({ t: r.first, g: 0, src: "Trace", nodes: [r.pair.from, r.pair.to], seg: `${r.pair.from} → ${r.pair.to}`, iface: r.pair.iface, what: `${r.pair.iface} requests from ${r.pair.from} to ${r.pair.to} unanswered`, run: r }));
    TK.groupBy(pg.fails.filter((x) => between(x.t, W)), (x) => `${x.from}>${x.to}|${x.code}`).forEach((xs) => { const x = xs[0]; devs.push({ t: x.t, g: 0, src: "Trace", nodes: [x.from, x.to], seg: `${x.from} → ${x.to}`, iface: APPS[x.app] || x.proto, what: `${APPS[x.app] || x.proto} ${x.name} from ${x.from}: ${x.code} ${x.text}`, fa: xs }); });
    alDev.forEach((a) => devs.push({ t: a.t, g: 1000, src: "Alarm", nodes: [a.obj], seg: a.obj, what: `${a.sev} · ${a.name}`, al: a }));
    kpiDev.forEach((x) => { const p = x.bad[0]; devs.push({ t: p.t, g: p.dur * 1000, src: "PM", nodes: [x.k.node], seg: `${x.k.node} · ${x.k.region}`, what: `${x.k.def.name} ${TK.fmt(p.v, 1)} % vs ${TK.fmt(p.b, 1)} % a week earlier (${x.k.region})`, kp: x }); });
    devs.sort((a, b) => a.t - b.t || a.g - b.g);
    let fd = devs[0] || null, coarse = null;
    if (fd && fd.g > 60000) { const fin = devs.filter((d) => d.g <= 60000 && d.t >= fd.t && d.t < fd.t + fd.g); if (fin.length) { coarse = fd; fd = fin[0]; } }

    // gaps in the evidence
    const fdT = fd ? fd.t : W[0], gaps = [];
    for (let i = 1; i < covers.length; i++) if (covers[i][0] - covers[i - 1][1] > 5 * MIN) gaps.push({ kind: "Trace", what: `no capture from ${hms(covers[i - 1][1])} to ${hms(covers[i][0])} UTC`, from: covers[i - 1][1], to: covers[i][0] });
    if (pm) pm.gaps.list.filter((x) => between(x.from, W)).forEach((x) => gaps.push({ kind: "PM", what: `${objLabel(x.obj)}: ${plural(x.missing, "interval")} missing from ${hms(x.from)} UTC`, from: x.from, to: x.to + x.step * 1000, obj: x.obj }));
    caps.forEach((c) => { if (c.ig.truncatedTail) gaps.push({ kind: "Trace", what: `${c.f.name} ends inside a packet` }); });
    ctx.step(1, gaps.length ? "warn" : "ok", gaps.length ? gaps.map((x) => `${x.kind}: ${x.what}`).join("; ") : "no gap in the supplied evidence for the window");

    // clocks onto UTC
    const maxSkew = Math.max(0, ...Array.from(skew.values()).map((s) => Math.abs(s.d)));
    const clockNote = Array.from(skew.entries()).filter(([, v]) => Math.abs(v.d) > 5000).map(([n, v]) => { const why = alarms.find((a) => a.obj === n && a.clock && a.t < W[1] && (!Number.isFinite(a.tc) || a.tc > W[0])); return { node: n, d: v.d, why }; });
    sources.forEach((s) => { if (s.kind === "Alarms") s.clock = s.ossCol ? `NE vs OSS clock per node: ${Array.from(skew.entries()).map(([n, v]) => `${n} ${v.d >= 0 ? "+" : "−"}${dur(v.d)}`).join(", ")}; OSS time used` : "one clock per alarm: skew not measurable"; s.inc = s.to >= W[0] && s.from <= W[1]; s.base = s.kind === "PM" ? kpis.some((k) => k.pts.length) : s.kind === "Alarms" ? alarms.some((a) => a.file === s.file && between(a.t, BW)) : null; });
    ctx.step(2, clockNote.length ? "warn" : "ok", `all times in UTC; ${sources.map((s) => `${s.kind.toLowerCase()} ${s.zone.replace(/ \(your setting\)/, "")}`).filter((v, i, a) => a.indexOf(v) === i).join("; ")}${clockNote.length ? `; ${clockNote.map((c) => `${c.node} NE clock ${c.d < 0 ? "ahead of" : "behind"} the OSS by ${dur(c.d)}${c.why ? ` (active alarm: ${c.why.name})` : ""}`).join("; ")}` : ""}`);

    // masking verified: no subscriber number left in anything that leaves the tool
    const esc = escalationCapture(msgs, fd, UE, covers);
    const leftTxt = [].concat(tickets.map((x) => x.desc), msgs.filter((m) => m.proto === "Diameter").map((m) => `${m.subscriptionId || ""} ${m.userName || ""}`)).join(" ").match(/(?<![\w.])\+?\d{10,15}(?![\w.])/g) || [];
    ctx.step(3, leftTxt.length || esc.left ? "bad" : "ok", `${TK.fmt(TK.mask.count)} identity fields masked on arrival (${Object.entries(TK.mask.byType).map(([k, v]) => `${k} ${v}`).join(", ") || "none found"}), ${plural(UE.size, "UE address")} replaced by stand-ins; checked: ${leftTxt.length + esc.left} left in the outputs and the escalation capture`);

    // candidates from the change record, then the counterfactual
    const cands = [], excl = [];
    if (fd) {
      const onPath = (c) => fd.nodes.some((n) => c.ci === n || has(c.desc, n)) || (fd.nodes.length === 2 && viaOf(fd.nodes[0], fd.nodes[1]).includes(c.ci)) || (fd.iface && has(c.desc, fd.iface));
      for (const c of changes.filter((x) => !x.revert)) {
        const lbl = `${c.id} · ${c.desc}${c.ci ? ` (${c.ci})` : ""}`, endT = Number.isFinite(c.end) ? c.end : c.start;
        if (c.start > fd.t) { excl.push({ item: lbl, why: `started ${dur(c.start - fd.t)} after the first deviation: it cannot have caused it`, ev: `${c.file} row ${c.row}` }); continue; }
        if (fd.t - endT > LOOKBACK) { excl.push({ item: lbl, why: `ended ${dur(fd.t - endT)} before the first deviation`, ev: `${c.file} row ${c.row}` }); continue; }
        if (!onPath(c)) { excl.push({ item: lbl, why: `${c.ci || "its target"} is not on the path ${fd.seg}${paths.length ? " (signalling paths file)" : ""}`, ev: `${c.file} row ${c.row}` }); continue; }
        cands.push({ c, lead: fd.t - c.start, commit: alarms.find((a) => a.commit && a.obj === c.ci && Math.abs(a.t - c.start) < 20 * MIN) });
      }
      cands.sort((a, b) => a.lead - b.lead);
    }
    const cand = cands[0] || null; let cf = null;
    const failsOnPath = fd ? pg.fails.filter((x) => fd.nodes.includes(x.from) || fd.nodes.includes(x.to)) : [];
    if (cand) {
      const rvC = changes.find((c) => c.revert && c.start > cand.c.start && (has(c.desc, cand.c.id) || has(c.id, cand.c.id) || (cand.c.ci && c.ci === cand.c.ci)));
      const rv = rvC ? { t: rvC.start, label: `${rvC.id} at ${hms(rvC.start)} UTC`, src: `${rvC.file} row ${rvC.row}`, c: rvC, commit: alarms.find((a) => a.commit && a.obj === rvC.ci && Math.abs(a.t - rvC.start) < 20 * MIN) } : null;
      const checks = [];
      if (rv) {
        const others = changes.filter((c) => c !== cand.c && c !== rv.c && !c.revert && c.start >= rv.t - 10 * MIN && c.start <= rv.t + recMin * MIN);
        checks.push({ k: "One variable changed", exp: "no other change around the rollback", obs: others.length ? others.map((c) => `${c.id} at ${hms(c.start)}`).join(", ") : "none in the change record", ok: !others.length, ev: rv.src });
        if (fd.run) {
          const r = fd.run, lastBad = Math.max(r.last, ...failsOnPath.filter((x) => x.t < rv.t + MIN).map((x) => x.t)), cov = covers.some((w) => rv.t >= w[0] && rv.t <= w[1]), tol = 2 * MIN;
          checks.push({ k: "Symptom present up to the rollback", exp: `no answer from ${r.pair.to} to ${r.pair.from} before ${hms(rv.t)}; failures until just before it`, obs: `${r.pair.to} silent from ${hms(r.first)}${Number.isFinite(r.next) ? ` until ${hms(r.next)}` : ""}; last failure ${hms(lastBad)} UTC${cov ? "" : " (no capture at the rollback)"}`, ok: (!Number.isFinite(r.next) || r.next >= rv.t) && lastBad >= rv.t - tol && cov, ev: Array.from(new Set(failsOnPath.map((x) => x.m.file).concat([r.pair.from]))).filter((x) => /\./.test(x)).join(", ") || "trace" });
          const after = failsOnPath.filter((x) => x.t > (Number.isFinite(r.next) ? r.next : rv.t) + 5000);
          checks.push({ k: "Symptom gone after the rollback", exp: `${r.pair.to} answers again within ${recMin} min, and no failure after it`, obs: Number.isFinite(r.next) ? `${r.nextName} answered at ${hms(r.next)} UTC, ${dur(r.next - rv.t)} after; ${after.length ? `${after.length} failure(s) after it` : "no failure after it"}` : "never answered again in the capture", ok: Number.isFinite(r.next) && r.next >= rv.t && r.next - rv.t <= recMin * MIN && !after.length, ev: "trace" });
        }
        const devAl = alDev.filter((a) => fd.nodes.includes(a.obj) && a.t >= fd.t - MIN);
        if (devAl.length) { const late = devAl.filter((a) => !(Number.isFinite(a.tc) && a.tc >= rv.t - maxSkew && a.tc - rv.t <= recMin * MIN)); checks.push({ k: "Alarms cleared after the rollback", exp: `cleared within ${recMin} min`, obs: devAl.map((a) => `${a.obj} “${a.name}” ${Number.isFinite(a.tc) ? hms(a.tc) : "still active"}`).join("; ") + (skew.size ? " (OSS clock)" : ""), ok: !late.length, ev: devAl.map((a) => `${a.file} row ${a.row}`).join(", ") }); }
        const kd = kpiDev.filter((x) => x.bad.some((p) => p.t < rv.t));
        if (kd.length) { const obs = kd.map((x) => { const a = x.k.pts.find((p) => p.t >= rv.t); return { x, a }; }); checks.push({ k: "KPI back at baseline", exp: `first interval starting after the rollback within ${thr} pt of the week before`, obs: obs.map(({ x, a }) => (a ? `${x.k.region} ${hms(a.t).slice(0, 5)}: ${TK.fmt(a.v, 1)} % vs ${TK.fmt(a.b, 1)} %` : `${x.k.region}: no interval after it`)).join("; "), ok: obs.every(({ a }) => a && a.worse < thr), ev: pm ? pm.meta.files.join(", ") : "PM" }); }
      }
      const passed = rv && checks.length >= 3 && checks.every((c) => c.ok);
      cf = { cand, rv, checks, passed, label: passed ? "Proven" : "Supported", why: passed ? "the counterfactual passed on your own exports: the change was rolled back, nothing else changed, and every symptom went" : rv ? "timing and path point to the change, but not every counterfactual check passed" : "timing and path point to the change; it was not rolled back, so the counterfactual has not been run" };
    }
    // hypotheses when no change explains it
    const hyps = [];
    if (fd && !cand) {
      if (fd.run) hyps.push({ h: `The transport path ${fd.run.pair.from} ↔ ${fd.run.pair.to}${viaOf(fd.run.pair.from, fd.run.pair.to).length ? ` (${viaOf(fd.run.pair.from, fd.run.pair.to).join(", ")})` : ""}`, need: "alarms, changes and interface counters of the devices on that path for the window" }, { h: `${fd.run.pair.to} stopped answering ${fd.run.pair.iface}`, need: `${fd.run.pair.to} logs and a capture on its side for the window` });
      else hyps.push({ h: `A fault inside ${fd.seg}`, need: `${fd.seg} logs for the window` }, { h: `A dependency of ${fd.seg}`, need: "topology of its peers and their alarms for the window" });
    }
    ctx.step(4, fd ? "ok" : "warn", fd ? `${hms(fd.t)} UTC · ${fd.what}${cand ? `; candidate: ${cand.c.id} on ${cand.c.ci}, ${dur(cand.lead)} before` : "; no change on the path before it"}` : "no deviation from the week-before baseline in the evidence");

    // exclusions from the evidence
    if (fd && fd.run) {
      pg.pairs.filter((p) => p.from === fd.run.pair.from && p.to !== fd.run.pair.to && p.ansJ === p.judged && p.judged > 0).forEach((p) => { const f2 = pg.fails.filter((x) => x.from === p.to && x.to === p.from); excl.push({ item: `${p.from} to ${p.to} (${p.iface})`, why: `every one of ${p.judged} requests answered, median ${TK.fmt(p.rt, 1)} ms: ${p.from}'s sending side and this path work${f2.length ? `; its ${f2.length} ${f2[0].code} answers are sessions moved off ${fd.run.pair.to}, the echo` : ""}`, ev: "trace" }); });
      const before = pg.reqs.filter((q) => nameOf(q.from) === fd.run.pair.from && nameOf(q.to) === fd.run.pair.to && q.t < fd.t && q.judged); if (before.length) excl.push({ item: `${fd.run.pair.to} before ${hms(fd.t)}`, why: `${before.filter((q) => q.ans).length} of ${before.length} requests answered up to the first deviation: it was healthy before`, ev: "trace" });
    }
    inW.filter((a) => recurs(a)).forEach((a) => excl.push({ item: `${a.obj} · ${a.name}`, why: `recurs a week earlier at the same time: background, not a deviation`, ev: `${a.file} row ${a.row}` }));
    alarms.filter((a) => a.t < W[0] && (!Number.isFinite(a.tc) || a.tc > W[0]) && !between(a.t, BW)).forEach((a) => excl.push({ item: `${a.obj} · ${a.name}`, why: `raised ${dur(W[0] - a.t)} before the window and still active: background${a.clock ? "; it explains the node's clock offset" : ""}`, ev: `${a.file} row ${a.row}` }));
    const devObjs = new Set(kpiDev.map((x) => x.k.obj)); kpis.filter((k) => !devObjs.has(k.obj)).forEach((k) => excl.push({ item: `${k.def.name} · ${k.region} (${k.node})`, why: `every interval within ${thr} pt of the week before: no deviation`, ev: pm ? pm.meta.files.join(", ") : "PM" }));
    // contributing factors
    const factors = []; let vendorQ = null;
    if (cand) {
      const c = cand.c, sig = fd.run ? `${fd.run.pair.iface} from ${fd.run.pair.from} to ${fd.run.pair.to}` : `the service on ${fd.seg}`;
      if (c.check === null) factors.push({ t: `The change record has no post-change check for ${c.id}`, ev: c.file });
      else if (!c.check) factors.push({ t: `${c.id} recorded no post-change check`, ev: `${c.file} row ${c.row}` });
      else if (!(fd.run && (has(c.check, fd.run.pair.iface) || /aar|diameter|request|answer/i.test(c.check)))) factors.push({ t: `The post-change check of ${c.id} was “${c.check}”: it did not test ${sig}, the signal that broke`, ev: `${c.file} row ${c.row}` });
    }
    if (fd && fd.run && failsOnPath.length) { const x = failsOnPath[0], n = failsOnPath.length; factors.push({ t: `${fd.run.pair.from} sent the sessions bound to ${fd.run.pair.to} to ${x.from} instead, which answered ${n} of them with ${x.code} ${x.text}: the alternate peer could not hold them, so failover did not protect the calls`, ev: "trace" }); const rel = (inv.get(fd.run.pair.from) || {}).release; vendorQ = { node: fd.run.pair.from, release: rel, q: `While ${fd.run.pair.to} was unreachable from ${hms(fd.run.first)} to ${Number.isFinite(fd.run.next) ? hms(fd.run.next) : "the end of the capture"} UTC, ${fd.run.pair.from} sent ${n} ${fd.run.pair.iface} requests for its sessions to ${x.from}, answered ${x.code} ${x.text}. What is the documented behaviour when the policy server holding a UE's session is unreachable, and which setting governs it in ${rel ? "release " + rel : "your release"}?` }; }
    if (fd && Number.isFinite(inc.opened) && inc.opened > fd.t) { const fa = alDev.filter((a) => a.t >= fd.t).sort((a, b) => a.t - b.t)[0]; factors.push({ t: `Detection: the first alarm came ${fa ? dur(fa.t - fd.t) : "–"} after the first deviation${fa ? ` (${fa.sev}, ${fa.obj})` : ""}; the first complaint ${Number.isFinite(inc.firstSeen) ? dur(inc.firstSeen - fd.t) : "–"} after it; ${inc.ref} was opened ${dur(inc.opened - fd.t)} after it`, ev: `${fa ? fa.file + ", " : ""}${master ? master.file : ""}` }); }
    clockNote.forEach((c) => factors.push({ t: `${c.node}'s clock was ${dur(c.d)} ${c.d > 0 ? "behind" : "ahead of"} the OSS${c.why ? `, with “${c.why.name}” active since ${TK.fmtTime(c.why.t, { dateOnly: true })}` : ""}: its own timestamps would misplace its events; the OSS times are used`, ev: "alarm export" }));

    // impact and recovery
    const recovery = fd && fd.run && Number.isFinite(fd.run.next) ? fd.run.next : cf && cf.rv ? cf.rv.t : Number.isFinite(inc.resolved) ? inc.resolved : NaN;
    const span = fd ? [fd.t - (coarse ? coarse.g : 15 * MIN), Number.isFinite(recovery) ? recovery : W[1]] : null;
    const excess = span ? TK.sum(kpiDev.flatMap((x) => x.k.pts.filter((p) => Number.isFinite(p.att) && p.worse > 0 && p.t + p.dur * 1000 > span[0] && p.t < span[1]).map((p) => (p.att * p.worse) / 100))) : NaN;
    const unobserved = [["RAN", /ENB|GNB|RAN|CELL/], ["Packet core", /MME|SGW|PGW|SMF|UPF|AMF/], ["Policy", /PCRF|PCF/], ["IMS", /CSCF|TAS|SBC|MRF/], ["Transport", /ROUTER|AGG|CORE-R|SWITCH|FW/]].filter(([, re]) => ![].concat(alarms.map((a) => a.obj), kpis.map((k) => k.node), pg.pairs.flatMap((p) => [p.from, p.to])).some((n) => re.test(typeOf(n)) || re.test(n))).map(([k]) => k);

    // requests, by name, node and window
    const wTxt = (w) => `${TK.fmtTime(w[0], { sec: true }).replace(" UTC", "")} to ${hms(w[1])} UTC`;
    gaps.filter((x) => x.kind === "Trace" && x.from).forEach((x) => requests.push({ what: `Capture for the gap`, node: fd && fd.run ? fd.run.pair.from : "the probe", window: wTxt([x.from, x.to]), fmt: "PCAP", why: "the run of failures is shown continuous only where PM and alarms carry it" }));
    gaps.filter((x) => x.kind === "PM" && x.from).forEach((x) => requests.push({ what: "PM for the missing interval", node: objLabel(x.obj), window: wTxt([x.from, x.to]), fmt: "CSV or 3GPP XML", why: "the interval shows a gap, not an estimate" }));
    if (fd && fd.run) requests.push({ what: `Capture at ${fd.run.pair.to} for the onset`, node: fd.run.pair.to, window: wTxt([fd.t - 5 * MIN, fd.t + 10 * MIN]), fmt: "PCAP", why: `whether the requests reached ${fd.run.pair.to} decides which direction of the path was lost` });
    if (cand && !alarms.some((a) => a.obj === cand.c.ci && !a.commit)) requests.push({ what: `${cand.c.ci} configuration before and after ${cand.c.id}, and its log`, node: cand.c.ci, window: wTxt([cand.c.start - 10 * MIN, Number.isFinite(recovery) ? recovery + 10 * MIN : W[1]]), fmt: "configuration diff and log export", why: `names the exact element of ${cand.c.id} to correct before it is re-issued` });
    if (fd && fd.src === "Trace" && alDev.length) requests.push({ what: "Probe and OSS clock state", node: "probe host, OSS", window: wTxt([fd.t - 5 * MIN, fd.t + 5 * MIN]), fmt: "NTP status", why: `the trace leads the first alarm by ${dur(Math.min(...alDev.map((a) => a.t)) - fd.t)}; the order holds unless the two clocks differ by more` });
    if (vendorQ && !vendorQ.release) requests.push({ what: `${vendorQ.node} software release`, node: vendorQ.node, window: "current", fmt: "inventory export", why: "needed for the vendor question" });
    if (!tickets.length) requests.push({ what: "Tickets with first-seen times", node: "ITSM", window: wTxt(W), fmt: "CSV", why: "the customer impact and its timing come from them" });
    if (!changes.length) requests.push({ what: "Change record export", node: "IMS, core and transport", window: wTxt([W[0] - LOOKBACK, W[1]]), fmt: "ITSM CSV", why: "changes cannot be tested as causes without it" });
    unobserved.forEach((u) => requests.push({ what: `${u}: alarms and PM for the window`, node: u, window: wTxt(fd ? [fd.t - 30 * MIN, Number.isFinite(recovery) ? recovery + 30 * MIN : W[1]] : W), fmt: "alarm and PM exports", why: "unobserved: no evidence there is never read as health" }));

    // fix, rollback and verification
    const base = Number.isFinite(inc.resolved) ? inc.resolved : Number.isFinite(recovery) ? recovery : anchor, due = (d) => TK.fmtTime(base + d * DAY, { dateOnly: true });
    const plan = [];
    if (cand) {
      const c = cand.c, sig = fd.run ? `${fd.run.pair.iface} between ${fd.run.pair.from} and ${fd.run.pair.to}` : `the service on ${fd.seg}`;
      if (cf.rv) plan.push({ what: `Keep ${c.id} rolled back (${cf.rv.label})`, where: c.ci, owner: `Owner of ${c.id}`, by: "in place", why: "it restored the service", risk: "none while it stays rolled back", ver: "the checks below hold" });
      plan.push({ what: `Correct ${c.id} and re-issue it as a new change that keeps ${sig} answered in both directions`, where: c.ci, owner: `Owner of ${c.id}`, by: due(5), why: "removes the cause, not the symptom", risk: "the outage returns if the correction is incomplete", ver: `gate: an ${fd.run ? fd.run.pair.iface : ""} request from every P-CSCF answered by every policy server within ${recMin} min of the change` });
      plan.push({ what: `Add “${fd.run ? fd.run.pair.iface + " request answered by every policy server" : "the service answered"}” to the post-change check of transport changes on signalling paths`, where: "change process", owner: "Change manager", by: due(5), why: "the check that ran could not see this fault", risk: "none", ver: "the next change on a signalling path carries the check" });
    } else if (fd) hyps.forEach((h, i) => plan.push({ what: `Test hypothesis ${i + 1}: ${h.h}`, where: fd.seg, owner: "Voice operations", by: due(2), why: "the cause is not proven yet", risk: "none: read-only collection", ver: `evidence: ${h.need}` }));
    if (fd && Number.isFinite(inc.opened) && inc.opened - fd.t > H) plan.push({ what: "Page the night shift on Major alarms that name a policy or signalling peer", where: "NOC process", owner: "NOC manager", by: due(7), why: `${inc.ref} was opened ${dur(inc.opened - fd.t)} after the first deviation`, risk: "none", ver: "the next Major peer alarm at night opens a ticket within 15 min" });
    clockNote.forEach((c) => plan.push({ what: `Restore time synchronisation on ${c.node}`, where: c.node, owner: "IMS operations", by: due(2), why: `its clock is ${dur(c.d)} off`, risk: "low: read the vendor procedure first", ver: "the node's alarm times match the OSS within 1 s" }));
    if (vendorQ) plan.push({ what: "Vendor question: behaviour when the policy server holding a session is unreachable", where: `${vendorQ.node}${vendorQ.release ? ` (${vendorQ.release})` : ""}`, owner: "Voice operations, with the vendor", by: due(3), why: "failover moved the sessions to a peer that could not hold them", risk: "none: a question", ver: "answer from the vendor's manual for this release" });
    const verify = fd ? [
      { when: "T+30 min", check: `${fd.run ? `${fd.run.pair.iface} answered between ${fd.run.pair.from} and every policy server in a fresh capture; ` : ""}no new alarm on ${fd.nodes.join(", ")}${kpiDev.length ? `; ${kpiDev[0].k.def.name} within ${thr} pt of the week before` : ""}`, src: "trace, alarms, PM" },
      { when: "T+24 h", check: `no repeat of ${alDev.filter((a) => fd.nodes.includes(a.obj)).map((a) => `“${a.name}”`).slice(0, 2).join(" or ") || "the deviation"}; every region at baseline across the day; the adjacent path ${fd.run ? `${fd.run.pair.from} to ${pg.pairs.filter((p) => p.from === fd.run.pair.from && p.to !== fd.run.pair.to).map((p) => p.to).join(", ") || "others"}` : ""} unchanged`, src: "alarms, PM, trace" },
      { when: "T+7 d", check: "a full weekly traffic cycle at baseline; close the incident with this evidence attached", src: "PM" },
    ] : [];
    ctx.step(5, cf ? (cf.passed ? "ok" : "warn") : fd ? "warn" : "bad", cf ? `${cf.label}: ${cf.checks.filter((c) => c.ok).length} of ${cf.checks.length} checks passed${cf.rv ? ` around ${cf.rv.label}` : ""}` : fd ? "no change to test: hypotheses listed with the evidence that settles them" : "nothing to test");

    // the timeline, every source on UTC
    const events = [];
    changes.filter((c) => between(c.start, [W[0] - LOOKBACK, W[1]])).forEach((c) => events.push({ t: c.start, t2: c.end, src: "Change", what: `${c.id} ${c.revert ? "rollback" : "start"} · ${c.ci}`, cand: cand && c === cand.c, rev: cf && cf.rv && cf.rv.c === c, ev: `${c.file} row ${c.row}` }));
    pg.runs.filter((r) => between(r.first, W)).forEach((r) => { events.push({ t: r.first, t2: r.last, src: "Trace", what: `${r.pair.iface} requests to ${r.pair.to} unanswered (${r.n})`, dev: true, run: r, ev: "trace" }); if (Number.isFinite(r.next)) events.push({ t: r.next, src: "Trace", what: `${r.pair.to} answers again (${r.nextName})`, ok: true, ev: "trace" }); });
    TK.groupBy(pg.fails.filter((x) => between(x.t, W)), (x) => `${x.from}>${x.to}|${x.code}`).forEach((xs) => events.push({ t: xs[0].t, t2: xs[xs.length - 1].t, src: "Trace", what: `${xs.length} × ${xs[0].code} ${xs[0].text} from ${xs[0].from}`, dev: true, echo: true, ev: "trace" }));
    inW.forEach((a) => events.push({ t: a.t, t2: a.tc, src: "Alarm", what: `${a.obj} · ${a.name}`, dev: alDev.includes(a), commit: a.commit, ev: `${a.file} row ${a.row}` }));
    kpiDev.forEach((x) => x.k.pts.filter((p) => between(p.t, W)).forEach((p) => events.push({ t: p.t, t2: p.t + p.dur * 1000, src: "PM", what: `${x.k.def.name} ${x.k.region} ${TK.fmt(p.v, 1)} % (week before ${TK.fmt(p.b, 1)} %)`, dev: p.worse >= thr, p, k: x.k, ev: pm.meta.files.join(", ") })));
    complaints.filter((x) => between(x.opened, W)).forEach((x) => events.push({ t: x.opened, src: "Ticket", what: `${x.number} · ${x.desc}${x.region ? ` (${x.region})` : ""}`, tk: true, ev: `${x.file} row ${x.row}` }));
    if (master) events.push({ t: master.opened, t2: master.resolved, src: "Ticket", what: `${master.number} opened · ${master.desc}`, master: true, ev: `${master.file} row ${master.row}` });
    events.sort((a, b) => a.t - b.t);
    const res = { inc, master, complaints, W, BW, sources, alarms, alDev, inW, kpis, kpiDev, pg, devs, fd, coarse, cands, cf, hyps, excl, factors, vendorQ, recovery, excess, unobserved, requests, plan, verify, events, gaps, clockNote, thr, recMin, UE, esc, inv, paths, skew: Array.from(skew.entries()).map(([n, v]) => ({ node: n, d: v.d, n: v.n })), pmFiles: pm ? pm.meta.files : [], tickets };
    res.conf = cf ? cf.label : fd ? "Unproven" : "Not established";
    res.cause = cf ? `${cand.c.id} (${cand.c.desc}) on ${cand.c.ci} broke ${fd.run ? `${fd.run.pair.iface} between ${fd.run.pair.from} and ${fd.run.pair.to}` : `the service on ${fd.seg}`}` : fd ? `Not proven: the first deviation is ${fd.what}; ${hyps.length} hypotheses to test` : "No deviation from the week before in the evidence supplied";
    res.statements = statements(res);
    return res;
  }

  /* the escalation capture: the failing pair and its echo around the onset and the rollback, masked */
  function escalationCapture(msgs, fd, UE, covers) {
    if (!fd || !fd.run || !msgs.length) return { pk: [], link: 1, left: 0 };
    const r = fd.run, w = [[r.first - 3 * MIN, r.first + 5 * MIN]].concat(Number.isFinite(r.next) ? [[r.next - 10 * MIN, r.next + 5 * MIN]] : []);
    const pick = msgs.filter((m) => m.pkt && w.some((x) => between(m.t, x)) && (m.src === r.pair.fromIp || m.dst === r.pair.fromIp)), originals = new Set();
    pick.forEach((m) => { if (m.proto === "Diameter") (m.avps || []).forEach(function walk(a) { if (GROUPED.has(a.code)) TK.diam.avps(a.data, 0, a.data.length).forEach(walk); else if (a.code === 444 || a.code === 1) originals.add(TK.decodeText(a.data)); }); });
    const num = numMasker(originals), pk = TK.uniq(pick.map((m) => m.pkt)).map((p) => maskPkt({ ...p, link: pick.find((m) => m.pkt === p).link }, UE, num)), link = pk.length ? pk[0].link : 1;
    // check the written bytes: every digit run and every dotted address in them, against what was masked
    const bytes = TK.pcap.write(pk.sort((a, b) => a.t - b.t), link), text = new TextDecoder("latin1").decode(bytes);
    const runs = new Set(text.match(/\d{8,15}/g) || []), ips = new Set(text.match(/(?<![\d.])\d{1,3}(?:\.\d{1,3}){3}(?!\d)/g) || []);
    let left = 0; originals.forEach((o) => { if (o && runs.has(o)) left++; }); ips.forEach((ip) => { if (UE.has(ip)) left++; });
    return { bytes, n: pk.length, left, link };
  }

  /* every statement in the report, with its confidence and the evidence behind it */
  function statements(res) {
    const S = [], fd = res.fd, cf = res.cf;
    if (fd) S.push({ s: `First deviation: ${fd.what} at ${ft(fd.t)}`, c: "Proven", ev: fd.run ? "trace" : fd.al ? `${fd.al.file} row ${fd.al.row}` : fd.kp ? res.pmFiles.join(", ") : "" , at: ft(fd.t) });
    if (res.coarse) S.push({ s: `It sits inside the PM interval starting ${hms(res.coarse.t)}, where ${res.coarse.what}`, c: "Proven", ev: res.pmFiles.join(", "), at: hms(res.coarse.t) });
    if (cf) { S.push({ s: `Root cause: ${res.cause}`, c: cf.label, ev: `${cf.cand.c.file} row ${cf.cand.c.row}; trace; ${res.pmFiles.join(", ")}`, at: ft(cf.cand.c.start) }); cf.checks.forEach((c) => S.push({ s: `Counterfactual · ${c.k}: ${c.obs}`, c: c.ok ? "Proven" : "Unproven", ev: c.ev, at: cf.rv ? hms(cf.rv.t) : "" })); if (cf.cand.commit) S.push({ s: `${cf.cand.c.ci} logged “${cf.cand.commit.name}” at ${hms(cf.cand.commit.t)}: the change reached the device ${dur(fd.t - cf.cand.commit.t)} before the first deviation`, c: "Proven", ev: `${cf.cand.commit.file} row ${cf.cand.commit.row}`, at: hms(cf.cand.commit.t) }); }
    res.hyps.forEach((h) => S.push({ s: `Hypothesis: ${h.h}`, c: "Unproven", ev: `needs: ${h.need}`, at: "" }));
    res.factors.forEach((f) => S.push({ s: `Contributing: ${f.t}`, c: "Supported", ev: f.ev, at: "" }));
    if (Number.isFinite(res.excess)) S.push({ s: `About ${TK.fmt(Math.round(res.excess))} more failed call setups than the week before`, c: "Supported", ev: res.pmFiles.join(", "), at: "" });
    res.excl.forEach((x) => S.push({ s: `Excluded: ${x.item}: ${x.why}`, c: "Proven", ev: x.ev, at: "" }));
    return S;
  }

  /* ---------- visuals ---------- */
  function keySvg(res) {
    const fd = res.fd, ev = [], cand = res.cf && res.cf.cand;
    if (cand) ev.push({ time: hms(cand.c.start).slice(0, 5), sub: "change record", title: `${cand.c.id} on ${cand.c.ci}`, detail: cand.c.desc, color: "var(--amber)" });
    if (fd) ev.push({ time: hms(fd.t), sub: fd.src.toLowerCase(), title: fd.what, detail: fd.run && Number.isFinite(fd.run.next) ? `no answer until ${hms(fd.run.next)}` : "", color: "var(--red)", first: true, tag: "FIRST DEVIATION" });
    const fa = res.alDev.slice().sort((a, b) => a.t - b.t)[0]; if (fa) ev.push({ time: hms(fa.t), sub: "alarm, OSS time", title: `${fa.obj} · ${fa.name}`, detail: `${fa.sev}`, color: "var(--navy)" });
    const kd = res.kpiDev.map((x) => ({ x, p: x.bad[0] })).sort((a, b) => a.p.t - b.p.t); if (kd.length) ev.push({ time: hms(kd[0].p.t).slice(0, 5), sub: `${kd[0].p.dur / 60}-min PM`, title: `${kd[0].x.k.def.name} falls`, detail: `${TK.uniq(kd.map((y) => y.x.k.region)).join(" and ")} · ${TK.fmt(kd[0].p.v, 1)} % vs ${TK.fmt(kd[0].p.b, 1)} % a week before`, color: "var(--navy)" });
    if (res.complaints.length) ev.push({ time: hms(res.complaints[0].opened).slice(0, 5), sub: "tickets", title: "Complaints start", detail: `${res.complaints.length} by ${hms(res.complaints[res.complaints.length - 1].opened).slice(0, 5)} · the echo, not the cause`, color: "var(--muted)" });
    if (res.master) ev.push({ time: hms(res.master.opened).slice(0, 5), sub: "ticket", title: `${res.master.number} opened`, detail: res.master.desc, color: "var(--muted)" });
    if (res.cf && res.cf.rv) ev.push({ time: hms(res.cf.rv.t).slice(0, 5), sub: "change record", title: `${res.cf.rv.c.id}: rollback`, detail: res.cf.rv.c.desc, color: "var(--green)" });
    if (fd && fd.run && Number.isFinite(fd.run.next)) ev.push({ time: hms(fd.run.next), sub: "trace", title: `${fd.run.pair.to} answers again`, detail: fd.run.nextName, color: "var(--green)" });
    return TK.viz.timeline(ev.sort((a, b) => a.time.localeCompare(b.time)), { w: 900 });
  }
  function laneSvg(res) {
    const lanes = ["Change", "Trace", "Alarm", "PM", "Ticket"].filter((l) => res.events.some((e) => e.src === l)); if (!lanes.length || !res.fd) return "";
    const ts = res.events.map((e) => e.t).concat(res.events.map((e) => e.t2).filter(Number.isFinite)).filter((t) => t >= res.fd.t - 3 * H && t <= (Number.isFinite(res.recovery) ? res.recovery : res.fd.t) + 2 * H);
    const t0 = Math.min(...ts) - 10 * MIN, t1 = Math.max(...ts) + 10 * MIN, w = 900, L = 70, R = 12, T = 44, lh = 42, h = T + lanes.length * lh + 30, X = (t) => L + ((w - L - R) * (TK.clamp(t, t0, t1) - t0)) / (t1 - t0);
    let s = ""; const fd = res.fd;
    if (Number.isFinite(res.recovery)) s += `<rect x="${X(fd.t)}" y="${T - 6}" width="${Math.max(2, X(res.recovery) - X(fd.t))}" height="${lanes.length * lh + 6}" fill="var(--focus)"/>`;
    const stepM = [15, 30, 60, 120].find((m) => (t1 - t0) / (m * MIN) <= 10) || 180;
    for (let t = Math.ceil(t0 / (stepM * MIN)) * stepM * MIN; t <= t1; t += stepM * MIN) s += `<line x1="${X(t)}" x2="${X(t)}" y1="${T - 6}" y2="${T + lanes.length * lh}" stroke="var(--line)"/><text x="${X(t)}" y="${h - 10}" text-anchor="middle" class="vs">${TK.fmtTime(t, { timeOnly: true })}</text>`;
    lanes.forEach((ln, i) => {
      const y = T + i * lh + lh / 2; s += `<text x="0" y="${y + 4}" class="vl">${ln}</text><line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-dasharray="2 4"/>`;
      res.events.filter((e) => e.src === ln).forEach((e) => {
        const x = X(e.t), x2 = Number.isFinite(e.t2) ? X(e.t2) : x;
        if (ln === "PM") { s += `<rect x="${x + 0.5}" y="${y - 9}" width="${Math.max(1.5, x2 - x - 1)}" height="18" rx="2" fill="${e.dev ? "var(--red)" : "var(--teal)"}" opacity="${e.dev ? 0.85 : 0.35}"/>`; return; }
        if (ln === "Trace") { if (e.ok) s += `<path d="M${x},${y - 9} L${x + 7},${y} L${x},${y + 9} L${x - 7},${y} Z" fill="var(--green)"/>`; else s += `<rect x="${x}" y="${y - (e.echo ? 4 : 7)}" width="${Math.max(3, x2 - x)}" height="${e.echo ? 8 : 14}" rx="3" fill="var(--red)" opacity="${e.echo ? 0.45 : 1}"/>`; return; }
        if (ln === "Alarm") { const c = e.commit ? "var(--amber)" : e.dev ? "var(--red)" : "var(--muted)"; if (x2 > x + 2) s += `<line x1="${x}" x2="${x2}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="4" opacity="0.45"/>`; s += `<circle cx="${x}" cy="${y}" r="5.5" fill="${c}"/>`; return; }
        if (ln === "Change") { const c = e.cand ? "var(--amber)" : e.rev ? "var(--green)" : "var(--navy)"; s += `<path d="M${x},${y - 9} L${x + 8},${y} L${x},${y + 9} L${x - 8},${y} Z" fill="${c}"/>`; return; }
        if (ln === "Ticket") s += e.master ? `<rect x="${x - 4}" y="${y - 9}" width="8" height="18" rx="2" fill="var(--navy)"/>` : `<line x1="${x}" x2="${x}" y1="${y - 7}" y2="${y + 7}" stroke="var(--muted)" stroke-width="2"/>`;
      });
    });
    const labels = [{ x: X(fd.t), t: `First deviation ${hms(fd.t)}`, c: "var(--red)" }]; if (res.cf && res.cf.rv) labels.push({ x: X(res.cf.rv.t), t: `Rollback ${hms(res.cf.rv.t)}`, c: "var(--green)" });
    labels.forEach((lb) => { const an = lb.x > w - 170 ? "end" : lb.x < L + 90 ? "start" : "middle"; s += `<line x1="${lb.x}" x2="${lb.x}" y1="${T - 12}" y2="${T + lanes.length * lh}" stroke="${lb.c}" stroke-width="2" stroke-dasharray="5 4"/><text x="${lb.x}" y="16" text-anchor="${an}" class="vl" fill="${lb.c}">${TK.esc(lb.t)}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function kpiSvg(res) {
    const kd = res.kpiDev.slice().sort((a, b) => b.bad.length - a.bad.length).slice(0, 2); if (!kd.length) return "";
    const k0 = kd[0].k, pts = k0.pts.filter((p) => between(p.t, [res.fd ? res.fd.t - 2 * H : res.W[0], (Number.isFinite(res.recovery) ? res.recovery : res.W[1]) + 75 * MIN])), ts = pts.map((p) => p.t);
    const ser = kd.map((x, i) => ({ name: `${x.k.region} · incident`, values: ts.map((t) => (x.k.pts.find((p) => p.t === t) || {}).v), color: ["var(--red)", "var(--amber)"][i] })).concat([{ name: `${k0.region} · week before`, values: ts.map((t) => (k0.pts.find((p) => p.t === t) || {}).b), color: "var(--teal)", dash: true }]);
    const marks = []; const fi = pts.findIndex((p) => p.worse >= res.thr); if (fi >= 0) marks.push({ i: fi, v: pts[fi].v, label: "first interval below", color: "var(--red)", below: true });
    if (res.cf && res.cf.rv) { const ri = pts.findIndex((p) => p.t >= res.cf.rv.t); if (ri >= 0) marks.push({ i: ri, v: pts[ri].v, label: "after the rollback", color: "var(--green)" }); }
    return TK.viz.line(ser, ts.map((t) => TK.fmtTime(t, { timeOnly: true })), { ylabel: `${k0.def.name} · %`, marks, h: 300 });
  }
  function pathSvg(res) {
    const fd = res.fd; if (!fd || !fd.run || !res.paths.length) return "";
    const from = fd.run.pair.from, rows = res.paths.filter((p) => p.a === from || p.b === from), ci = res.cf ? res.cf.cand.c.ci : "";
    const w = 900, rh = 70, h = 34 + rows.length * rh, bw = 128;
    let s = `<text x="0" y="16" class="vs">From ${TK.esc(from)}: each signalling path with the devices it crosses</text>`;
    rows.forEach((p, i) => {
      const a = p.a === from ? p.a : p.b, b = p.a === from ? p.b : p.a, chain = [a].concat(p.via, [b]), y = 34 + i * rh, broken = b === fd.run.pair.to, step = (w - bw) / Math.max(1, chain.length - 1);
      chain.forEach((n, k) => {
        const x = k * step, isCi = n === ci, c = isCi ? "var(--amber)" : broken && (k === chain.length - 1) ? "var(--red)" : "var(--navy)";
        if (k < chain.length - 1) s += `<line x1="${x + bw}" x2="${x + step}" y1="${y + 18}" y2="${y + 18}" stroke="${broken ? "var(--red)" : "var(--green)"}" stroke-width="3" ${broken ? 'stroke-dasharray="7 5"' : ""}/>`;
        s += `<rect x="${x}" y="${y}" width="${bw}" height="36" rx="18" fill="${isCi ? "var(--focus)" : "var(--surface)"}" stroke="${c}" stroke-width="2"/><text x="${x + bw / 2}" y="${y + 23}" text-anchor="middle" class="vl">${TK.esc(TK.viz.clip(n, 16))}</text>`;
        if (isCi) s += `<text x="${x + bw / 2}" y="${y + 52}" text-anchor="middle" class="vs" fill="var(--amber)">${TK.esc(res.cf.cand.c.id)}</text>`;
      });
      const pr = res.pg.pairs.find((q) => q.from === a && q.to === b); s += `<text x="${w}" y="${y + 52}" text-anchor="end" class="vs" fill="${broken ? "var(--red)" : "var(--green)"}">${TK.esc(broken ? `${fd.run.pair.iface}: no answer from ${hms(fd.run.first)}` : pr ? `${fd.run.pair.iface}: ${TK.fmt(pr.ansJ)} of ${TK.fmt(pr.judged)} answered` : "no traffic captured")}</text>`;
    });
    return TK.viz.svg(w, h, s);
  }
  function echoSvg(res) {
    if (!res.complaints.length || !res.fd) return "";
    const t0 = Math.floor(res.complaints[0].opened / (10 * MIN)) * 10 * MIN - 30 * MIN, t1 = Math.max(...res.complaints.map((x) => x.opened)) + 10 * MIN, items = [];
    for (let t = t0; t < t1; t += 10 * MIN) items.push({ label: TK.fmtTime(t, { timeOnly: true }), value: res.complaints.filter((x) => x.opened >= t && x.opened < t + 10 * MIN).length, color: "var(--muted)" });
    return TK.viz.columns(items, { values: true, h: 220 });
  }

  function render(res, el) {
    const fd = res.fd, cf = res.cf;
    el.append(TK.ui.tiles([
      { k: "Root cause", v: res.conf, d: cf ? `${cf.cand.c.id} on ${cf.cand.c.ci}` : res.cause, state: res.conf === "Proven" ? "good" : res.conf === "Supported" ? "warn" : "bad" },
      { k: "First deviation", v: fd ? hms(fd.t) : "–", d: fd ? `UTC · ${fd.seg}` : "none in the evidence", state: fd ? "bad" : "none" },
      { k: "Time to restore", v: fd && Number.isFinite(res.recovery) ? dur(res.recovery - fd.t) : "–", d: Number.isFinite(res.excess) ? `≈ ${TK.fmt(Math.round(res.excess))} more failed call setups than the week before` : "from the first deviation", state: "info" },
      { k: "Requested", v: String(res.requests.length), d: "missing evidence, by name, node and window", state: res.requests.length ? "warn" : "good" },
    ]));
    el.appendChild(TK.ui.findings([{ t: res.cause, x: cf ? `${cf.label}: ${cf.why}.` : fd ? "Hypotheses below stay labelled until evidence settles them." : "Evidence requested below.", ref: cf ? `${cf.cand.c.file} row ${cf.cand.c.row}; trace; PM` : "", tone: res.conf === "Proven" ? "green" : "amber" }]));
    const ks = keySvg(res); el.appendChild(TK.ui.card(`${res.inc.ref} · the evidence in order, UTC`, ks, { svg: ks, png: "RCA_Key_Events", src: "each event from its own file, on UTC with its clock noted" }));
    const ls = laneSvg(res); if (ls) el.appendChild(TK.ui.card("Every source on one UTC axis", ls, { svg: ls, png: "RCA_Timeline", src: "shaded: first deviation to recovery · diamonds: changes · red: deviations · faint red: the echo" }));
    const ps = pathSvg(res); if (ps) el.appendChild(TK.ui.card("Where it broke", ps, { svg: ps, png: "RCA_Service_Path", src: "signalling paths from your topology file · amber: the device the change touched" }));
    const kv = kpiSvg(res); if (kv) el.appendChild(TK.ui.card("Setup success against the week before", kv, { svg: kv, png: "RCA_KPI_vs_Baseline", src: "same clock times seven days earlier" }));
    if (cf) el.appendChild(TK.ui.card(`Counterfactual · ${cf.label}`, TK.ui.table(["Check", "Expected", "Observed", "Result"], cf.checks.map((c) => [c.k, c.exp, c.obs, TK.ui.pill(c.ok ? "pass" : "fail", c.ok ? "green" : "red")])), { note: cf.rv ? `Rolled back: ${cf.rv.label} (${cf.rv.src}).` : "Not run: the change was not rolled back in the window." }));
    if (res.hyps.length) el.appendChild(TK.ui.card("Hypotheses, unproven", TK.ui.table(["Hypothesis", "Evidence that settles it"], res.hyps.map((h) => [h.h, h.need]))));
    el.appendChild(TK.ui.findings(res.factors.map((f) => ({ t: f.t, x: "Contributing factor · Supported", ref: f.ev, tone: "amber" })).concat(res.vendorQ ? [{ t: res.vendorQ.q, x: "Question for the vendor. The answer has to come from the manual of this release.", ref: "escalation pack", tone: "amber" }] : [])));
    const es = echoSvg(res); if (es) el.appendChild(TK.ui.card("Complaints per 10 minutes · the echo", es, { svg: es, png: "RCA_Complaints", src: `${res.complaints.length} complaint tickets · first ${hms(res.complaints[0].opened)} UTC, ${fd ? dur(res.complaints[0].opened - fd.t) + " after the first deviation" : ""}` }));
    el.appendChild(TK.ui.card("Excluded, with the evidence", TK.ui.table(["Item", "Why excluded", "Evidence"], res.excl.map((x) => [x.item, x.why, x.ev]), { max: 20 })));
    el.appendChild(TK.ui.card("Evidence and clocks", TK.ui.table(["File", "Kind", "Content", "Covers (UTC)", "Zone", "Clock"], res.sources.map((s) => [s.file, s.kind, s.rows, Number.isFinite(s.from) ? `${TK.fmtTime(s.from, { noZone: true })} to ${TK.fmtTime(s.to, { noZone: true })}` : "–", s.zone, s.clock || "–"]))));
    el.appendChild(TK.ui.card("Missing evidence, requested by name, node and window", TK.ui.table(["What", "Node", "Window", "Format", "Why"], res.requests.map((r) => [r.what, r.node, r.window, r.fmt, r.why]))));
    if (res.plan.length) el.appendChild(TK.ui.card("Fix, rollback and verification", TK.ui.table(["What", "Where", "Owner", "By", "Verification"], res.plan.map((a) => [a.what, a.where, a.owner, a.by, a.ver]).concat(res.verify.map((v) => [`Verify ${v.when}`, v.check, "Voice operations", v.when, v.src])))));
  }

  /* ---------- deliverables ---------- */
  const tlRows = (res) => res.events.filter((e) => e.src !== "PM" || e.dev).map((e) => [TK.fmtTime(e.t, { sec: true }), Number.isFinite(e.t2) ? TK.fmtTime(e.t2, { sec: true }) : "", e.src, e.what, e.dev ? (e.echo ? "echo" : "deviation") : e.ok ? "recovery" : e.cand ? "candidate cause" : e.rev ? "rollback" : e.commit ? "change on the device" : e.tk ? "complaint" : "", e.ev]);
  /* the report's timeline: PM runs and complaints folded into one row each */
  function tlCompact(res) {
    const rows = res.events.filter((e) => e.src !== "PM" && !e.tk).map((e) => ({ t: e.t, r: [TK.fmtTime(e.t, { sec: true }), Number.isFinite(e.t2) ? TK.fmtTime(e.t2, { sec: true }) : "", e.src, e.what, e.dev ? (e.echo ? "echo" : "deviation") : e.ok ? "recovery" : e.cand ? "candidate cause" : e.rev ? "rollback" : e.commit ? "change on the device" : e.master ? "incident" : ""] }));
    TK.groupBy(res.events.filter((e) => e.src === "PM" && e.dev), (e) => e.k.obj).forEach((es) => { let run = []; const flush = () => { if (!run.length) return; const lo = Math.min(...run.map((e) => e.p.v)); rows.push({ t: run[0].t, r: [TK.fmtTime(run[0].t, { sec: true }), TK.fmtTime(run[run.length - 1].t2, { sec: true }), "PM", `${run[0].k.def.name} ${run[0].k.region}: ${plural(run.length, "interval")} below the week before, lowest ${TK.fmt(lo, 1)} %`, "deviation"] }); run = []; }; es.forEach((e) => { if (run.length && e.t - run[run.length - 1].t2 > 1000) flush(); run.push(e); }); flush(); });
    if (res.complaints.length) { const c = res.complaints; rows.push({ t: c[0].opened, r: [TK.fmtTime(c[0].opened, { sec: true }), TK.fmtTime(c[c.length - 1].opened, { sec: true }), "Ticket", `${plural(c.length, "complaint ticket")} (${TK.uniq(c.map((x) => x.region).filter(Boolean)).join(", ")})`, "echo"] }); }
    return rows.sort((a, b) => a.t - b.t).map((x) => x.r);
  }
  async function report(res, fmt) {
    const fd = res.fd, cf = res.cf, ref = res.inc.ref;
    const blocks = [
      { h: "1. Summary" }, { callout: { text: `${res.cause}. Confidence: ${res.conf}${cf ? `: ${cf.why}` : ""}.`, tone: res.conf === "Proven" ? "green" : "amber" } },
      { tiles: [{ k: "First deviation", v: fd ? ft(fd.t) : "–", d: fd ? fd.what : "" }, { k: "Time to restore", v: fd && Number.isFinite(res.recovery) ? dur(res.recovery - fd.t) : "–" }, { k: "Failed setups above the week before", v: Number.isFinite(res.excess) ? `≈ ${TK.fmt(Math.round(res.excess))}` : "–" }, { k: "Confidence", v: res.conf }] },
      { h: "2. Impact and scope" }, { kv: [["Symptom", res.inc.symptom], ["Scope", res.inc.scope || "–"], ["First complaint", Number.isFinite(res.inc.firstSeen) ? ft(res.inc.firstSeen) : "–"], ["Incident opened", Number.isFinite(res.inc.opened) ? ft(res.inc.opened) : "–"], ["Resolved", Number.isFinite(res.inc.resolved) ? ft(res.inc.resolved) : "–"], ["Measured impact", Number.isFinite(res.excess) ? `about ${TK.fmt(Math.round(res.excess))} more failed call setups than the same intervals a week before, in ${TK.uniq(res.kpiDev.map((x) => x.k.region)).join(" and ")}` : "not measurable from the PM supplied"], ["Complaints", `${res.complaints.length} tickets`]] },
      { h: "3. Timeline (UTC)" }, { svg: keySvg(res), caption: "Key events, each from its own file" }].concat(laneSvg(res) ? [{ svg: laneSvg(res), caption: "Every source on one UTC axis; shaded from the first deviation to recovery" }] : [], [
      { table: { headers: ["Time (UTC)", "Until", "Source", "Event", "Role"], rows: tlCompact(res) } },
      { h: "4. First deviation and the service path" }, { p: fd ? `The earliest deviation, nearest the origin: ${fd.what} at ${ft(fd.t)} (${fd.src.toLowerCase()}).${res.coarse ? ` The PM interval starting ${hms(res.coarse.t)} carries it: ${res.coarse.what}.` : ""} Later deviations are its echo.` : "No deviation from the week before was found in the evidence supplied." },
    ]);
    const ps = pathSvg(res); if (ps) blocks.push({ svg: ps, caption: "Signalling paths from the topology file; amber: the device the change touched" });
    const kv = kpiSvg(res); if (kv) blocks.push({ svg: kv, caption: "Setup success against the same intervals a week before" });
    blocks.push({ h: "5. Root cause and the counterfactual" }, { p: cf ? `${res.cause}. ${cf.cand.c.id} started at ${ft(cf.cand.c.start)}, ${dur(cf.cand.lead)} before the first deviation, on ${cf.cand.c.ci}, a device on the path${cf.cand.commit ? `; ${cf.cand.c.ci} logged “${cf.cand.commit.name}” at ${hms(cf.cand.commit.t)} UTC` : ""}.` : res.hyps.length ? "Not proven. The hypotheses below stay labelled until the evidence named settles them." : "Not established." });
    if (cf) blocks.push({ table: { headers: ["Check", "Expected", "Observed", "Result"], rows: cf.checks.map((c) => [c.k, c.exp, c.obs, c.ok ? "pass" : "fail"]), flagCol: 3 } }, { p: `Verdict: ${cf.label}. ${cf.why}.` });
    if (res.hyps.length) blocks.push({ table: { headers: ["Hypothesis", "Evidence that settles it"], rows: res.hyps.map((h) => [h.h, h.need]) } });
    blocks.push({ h: "6. Contributing factors" }, { bullets: res.factors.map((f) => `${f.t} (Supported · ${f.ev})`).concat(res.vendorQ ? [`Vendor question: ${res.vendorQ.q} The answer has to come from the vendor's manual for this release.`] : []) });
    blocks.push({ h: "7. Excluded, with the evidence" }, { table: { headers: ["Item", "Why excluded", "Evidence"], rows: res.excl.map((x) => [x.item, x.why, x.ev]) } });
    blocks.push({ h: "8. Fix, rollback and verification" }, { table: { headers: ["What", "Where", "Owner", "By", "Why", "Verification"], rows: res.plan.map((a) => [a.what, a.where, a.owner, a.by, a.why, a.ver]) } }, { table: { headers: ["When", "Check", "Evidence"], rows: res.verify.map((v) => [v.when, v.check, v.src]) } }, { p: "Rollback of any corrective change: the change record carries its own pre-staged reverse procedure; the decision to roll back stays with the change owner." });
    blocks.push({ h: "9. Evidence and clocks" }, { table: { headers: ["File", "Kind", "Content", "Zone", "Clock"], rows: res.sources.map((s) => [s.file, s.kind, s.rows, s.zone, s.clock || "–"]) } });
    blocks.push({ h: "10. Missing evidence" }, res.requests.length ? { table: { headers: ["What", "Node", "Window", "Format", "Why"], rows: res.requests.map((r) => [r.what, r.node, r.window, r.fmt, r.why]) } } : { p: "Nothing missing for the statements made." });
    blocks.push({ p: "Statements carry their confidence: Proven (evidence and a passed counterfactual), Supported (consistent evidence, not yet tested), Unproven (a hypothesis). Subscriber identities are masked." });
    const doc = await TK.makeDoc({ title: `Root cause analysis · ${ref}`, subtitle: res.inc.symptom, meta: TK.reportMeta(TK.S.ctx, [["Incident", ref], ["Confidence", res.conf], ["First deviation", fd ? ft(fd.t) : "–"]]), blocks }, fmt);
    return { filename: TK.fileName(`RCA_Report_${ref}`, fmt), data: doc };
  }
  function workbook(res) {
    return TK.xlsx.write([
      { name: "Statements", headers: ["#", "Statement", "Confidence", "Evidence (file and row or interval)", "Time (UTC)"], rows: res.statements.map((x, i) => [i + 1, x.s, x.c, x.ev, x.at]), flagCol: 2 },
      { name: "Timeline", headers: ["Time (UTC)", "Until", "Source", "Event", "Role", "Evidence"], rows: tlRows(res) },
      { name: "Counterfactual", headers: ["Check", "Expected", "Observed", "Result", "Evidence"], rows: res.cf ? res.cf.checks.map((c) => [c.k, c.exp, c.obs, c.ok ? "pass" : "fail", c.ev]) : [["not run", "", "", "", ""]] },
      { name: "PM vs week before", headers: ["Object", "Region", "KPI", "Interval start (UTC)", "Incident %", "Week before %", "Worse by pt", "Attempts"], rows: res.kpis.flatMap((k) => k.pts.filter((p) => between(p.t, res.W)).map((p) => [k.obj, k.region, k.def.name, TK.fmtTime(p.t), Math.round(p.v * 100) / 100, Math.round(p.b * 100) / 100, Math.round(p.worse * 100) / 100, Number.isFinite(p.att) ? p.att : ""])) },
      { name: "Signalling pairs", headers: ["From", "To", "Interface", "Requests", "Judged", "Answered of those judged", "Median answer ms", "Messages"], rows: res.pg.pairs.map((p) => [p.from, p.to, p.iface, p.n, p.judged, p.ansJ, Number.isFinite(p.rt) ? Math.round(p.rt * 10) / 10 : "", p.names.join(", ")]) },
      { name: "Sources and clocks", headers: ["File", "Kind", "Content", "From (UTC)", "To (UTC)", "Zone", "Clock"], rows: res.sources.map((s) => [s.file, s.kind, s.rows, Number.isFinite(s.from) ? TK.fmtTime(s.from, { sec: true }) : "", Number.isFinite(s.to) ? TK.fmtTime(s.to, { sec: true }) : "", s.zone, s.clock || ""]) },
      { name: "Excluded", headers: ["Item", "Why", "Evidence"], rows: res.excl.map((x) => [x.item, x.why, x.ev]) },
      { name: "Missing evidence", headers: ["What", "Node", "Window", "Format", "Why"], rows: res.requests.map((r) => [r.what, r.node, r.window, r.fmt, r.why]) },
    ], { title: `Evidence workbook · ${res.inc.ref}` });
  }
  async function escalation(res) {
    const fd = res.fd, cf = res.cf, files = [];
    const sum = await TK.makeDoc({ title: `Vendor escalation · ${res.inc.ref}`, subtitle: res.inc.symptom, meta: TK.reportMeta(TK.S.ctx, [["Incident", res.inc.ref], ["Confidence", res.conf]]), blocks: [
      { h: "What happened" }, { p: `${res.cause}. Confidence: ${res.conf}.` }, { kv: [["First deviation", fd ? `${ft(fd.t)} · ${fd.what}` : "–"], ["Recovery", Number.isFinite(res.recovery) ? ft(res.recovery) : "–"], ["Impact", Number.isFinite(res.excess) ? `about ${TK.fmt(Math.round(res.excess))} more failed call setups than the week before` : "–"], ["Nodes", fd ? fd.nodes.map((n) => `${n}${(res.inv.get(n) || {}).release ? ` (${res.inv.get(n).release})` : ""}`).join(", ") : "–"]] },
      { h: "Question for the vendor" }, { p: res.vendorQ ? res.vendorQ.q : "No vendor question: the cause sits in the change record." }, { p: "The answer has to come from the vendor's manual for this release: the vendor, not from this pack." },
      { h: "Actions taken" }, { bullets: cf && cf.rv ? [`${cf.rv.c.id}: ${cf.rv.c.desc}, ${ft(cf.rv.t)}`] : ["none recorded"] },
      { h: "In this pack" }, { bullets: ["Escalation_Summary.pdf: this page", "Timeline.csv: every event on UTC with its file and row", "Rx_trace_masked.pcap: the failing pair and its echo around the onset and the recovery, identities masked", "Alarms_window.csv and PM_incident_and_week_before.csv", "Questions_for_vendor.txt", "Evidence_index.csv"] },
    ] }, "pdf");
    files.push({ name: "Escalation_Summary.pdf", data: sum });
    files.push({ name: "Timeline.csv", data: TK.csv.stringify(["time_utc", "until_utc", "source", "event", "role", "evidence"], tlRows(res)) });
    if (res.esc && res.esc.bytes) files.push({ name: "Rx_trace_masked.pcap", data: res.esc.bytes });
    files.push({ name: "Alarms_window.csv", data: TK.csv.stringify(["oss_time_utc", "cleared_utc", "node", "severity", "alarm", "role"], res.inW.map((a) => [ft(a.t), Number.isFinite(a.tc) ? ft(a.tc) : "", a.obj, a.sev, a.name, res.alDev.includes(a) ? "deviation" : a.commit ? "change on the device" : "background"])) });
    files.push({ name: "PM_incident_and_week_before.csv", data: TK.csv.stringify(["object", "kpi", "interval_start_utc", "incident_pct", "week_before_pct", "attempts"], res.kpis.flatMap((k) => k.pts.filter((p) => between(p.t, res.W)).map((p) => [k.obj, k.def.name, TK.fmtTime(p.t), p.v.toFixed(2), p.b.toFixed(2), Number.isFinite(p.att) ? p.att : ""]))) });
    files.push({ name: "Questions_for_vendor.txt", data: [`Vendor questions · ${res.inc.ref}`, "", res.vendorQ ? `1. ${res.vendorQ.q}` : "No question: the cause sits in the change record.", "", "Please answer from the documentation of the release named, with the setting and its reference.", "", "Prepared by Frutos"].join("\r\n") });
    files.push({ name: "Evidence_index.csv", data: TK.csv.stringify(["statement", "confidence", "evidence", "time_utc"], res.statements.map((x) => [x.s, x.c, x.ev, x.at])) });
    return TK.zip.write(files);
  }

  TK.tool({
    code: "VOICE-07", name: "Automated RCA", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Puts alarms, changes, PM, traces and tickets of one incident on one time line, finds the first thing that went wrong, and tests whether the change before it was the cause.",
    intro: "Load the alarms and change records of the incident, and the PM of the affected service for the same hours and for one week before. Traces, tickets and a list of signalling paths are optional. Each one makes the answer firmer.",
    /*who*/ who: "For the engineer who has to write the root cause report the morning after.", /*end*/
    /*limits*/ limits: [
      "Only a change in your change records can be named as the cause. If none fits, it lists hypotheses and the evidence each one needs.",
      "The cause is called proven only when the change was rolled back and all checks passed. In every other case it is called supported at most.",
      "It compares with the same hours one week earlier. A holiday in either week can hide or invent a deviation.",
      "The report is a draft. The engineer who signs it has to read the evidence behind each statement.",
    ], /*end*/
    /*sources*/ sources: [
      ["RFC 6733", "https://www.rfc-editor.org/rfc/rfc6733", "how Diameter requests and answers are matched"],
      ["3GPP TS 29.214", "https://www.3gpp.org/dynareport/29214.htm", "the Rx interface and its result codes, used in the sample"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const f = r.fd, c = r.cf, at = (t) => TK.fmtTime(t, { sec: true });
      if (!f) return "Nothing in the evidence differs from the week before, so no first fault can be named.";
      const s = c ? `<b>${c.cand.c.id}</b> on ${c.cand.c.ci} ${c.passed ? `caused the incident, <b>proven</b> by its rollback: ${c.checks.length} of ${c.checks.length} checks passed.` : `is the likely cause. It is <b>supported, not proven</b>${c.rv ? `: ${c.checks.filter((x) => x.ok).length} of ${c.checks.length} checks passed.` : ", because it was not rolled back."}`}` : `No recorded change explains the incident, so the cause is <b>not proven</b>. ${plural(r.hyps.length, "hypothesis").replace("hypothesises", "hypotheses")} and the evidence they need are listed.`;
      return `${s} The first fault was ${f.what} at ${at(f.t)}${Number.isFinite(r.recovery) ? `, and service came back ${dur(r.recovery - f.t)} later` : ""}.${Number.isFinite(r.excess) && r.excess >= 1 ? ` About <b>${TK.fmt(Math.round(r.excess))}</b> more calls failed than in the week before.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = r.fd, iso = (t) => (Number.isFinite(t) ? new Date(t).toISOString().slice(0, 19) : "none"), o = { first_fault: f ? iso(f.t) : "none", nodes: f ? f.nodes.join(" to ") : "", cause: r.cf ? r.cf.cand.c.id : "none", label: r.conf, checks_passed: r.cf ? r.cf.checks.filter((c) => c.ok).length : 0, back: iso(r.recovery), more_failed_calls: r.excess, complaints: r.complaints.length, messages: TK.sum(r.pg.pairs.map((p) => p.n + p.ans)), regions: r.kpiDev.map((x) => x.k.region).sort().join(", ") };
      if (f && f.run) o.unanswered = f.run.n; r.pg.pairs.forEach((p) => { o[`requests ${p.from} to ${p.to}`] = p.n; o[`answered ${p.from} to ${p.to}`] = p.ans; }); r.clockNote.forEach((c) => { o[`clock ${c.node}`] = c.d / 1000; }); return o;
    }, /*end*/
    seeHint: "The evidence in order, the first deviation, the counterfactual, and the report it writes",
    inputs: [
      { id: "alarms", name: "Alarms and change records", get: "OSS fault export · ITSM change export", fmt: "CSV · incident window and a week earlier", accept: ".csv,.xlsx,.txt,.zip" },
      { id: "pm", name: "PM for the affected procedure", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV · incident window and one week earlier", accept: ".xml,.csv,.xlsx,.zip,.gz" },
      { id: "traces", name: "Traces", get: "Probes or node trace function", fmt: "PCAP · masked here if not at source", accept: ".pcap,.pcapng,.cap,.zip", optional: true },
      { id: "tickets", name: "Tickets", get: "ITSM export (ServiceNow, Remedy or similar)", fmt: "CSV · number, parent, opened, resolved, description", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "topo", name: "Nodes and signalling paths", get: "Your inventory and transport design", fmt: "CSV · node, type, ip, release · from, to, via", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "thr", name: "Deviation rule", get: "Your performance team's rule", fmt: "Points worse than the same interval a week earlier", field: { type: "number", value: 2, unit: "pt", step: 0.5, min: 0.1, sample: true } },
      { id: "rec", name: "Recovery window", get: "Your incident process", fmt: "Minutes a fix has to show its effect", field: { type: "number", value: 10, unit: "min", step: 1, min: 1, sample: true } },
    ],
    steps: ["Integrity check", "Gaps listed", "Time to UTC", "Masking verified", "First deviation found", "Counterfactual tested"],
    miss: "If evidence is missing, the report asks for it by node and time. A gap is never read as a healthy network.",
    sample, run, render,
    deliver: [
      { name: "RCA_Report", fmt: ["docx", "pdf"], desc: "The time line, cause, fix, rollback and checks, as a draft report.", make: (res, f) => report(res, f) },
      { name: "Evidence_Workbook", fmt: ["xlsx"], desc: "Every statement linked to its file and row or time.", make: async (res) => workbook(res) },
      { name: "Vendor_Escalation_Pack", fmt: ["zip"], desc: "The masked capture, the time line and the question for the vendor.", make: async (res) => escalation(res) },
    ],
    money: { terms: [{ id: "a", label: "Incident hours cut" }, { id: "b", label: "Calls lost per hour", auto: (res) => (res.fd && Number.isFinite(res.excess) && Number.isFinite(res.recovery) && res.recovery > res.fd.t ? Math.round(res.excess / ((res.recovery - res.fd.t) / H)) : NaN) }, { id: "c", label: "Revenue per call" }, { id: "d", label: "Repeats avoided" }, { id: "e", label: "Cost per incident" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Value per incident", note: "Calls lost per hour come from the comparison with the week before. The other values are yours." },
    tech: [
      "The report due the next morning, with the time line and the source of each statement.",
      "Seeing whether the first alarm or the first complaint really was the start of the fault.",
      "Opening a vendor case with the masked capture, the times and a precise question.",
      "Finding out why nobody noticed for hours, and which check would have caught it.",
    ],
  });
})();
