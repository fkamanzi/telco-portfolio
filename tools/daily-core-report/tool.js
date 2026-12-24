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
/* CO-19 Daily Core Report */
(function () {
  const H = 3600000, DAY = 86400000, MIN = 60000;

  /* ---------- sample: Thursday 8 Oct 2026, 24 h to 05:00 UTC, illustrative ---------- */
  function sample() {
    let seed = 19; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const end = Date.UTC(2026, 9, 8, 5, 0, 0), start = end - 8 * DAY;
    const iso = (t) => new Date(t).toISOString().replace(".000", "");
    const load = (t) => { const h = new Date(t).getUTCHours(); return 0.25 + 0.75 * Math.max(0, Math.sin(((h - 3) / 24) * Math.PI)) ** 1.4; };
    const pmFile = (hdr, rows) => [hdr].concat(rows).join("\n");
    const amf = [], smf = [], udm = [];
    const dip = Date.UTC(2026, 9, 7, 23, 0, 0);
    for (let t = start; t < end; t += H) {
      const l = load(t);
      { const a = Math.round(52000 * l + 900 * rnd()); amf.push(`${iso(t)},AMF-1,${a},${Math.round(a * (0.9962 - 0.0012 * rnd()))}`); }
      [["SMF-1", 1], ["SMF-2", 0.96]].forEach(([n, k]) => { const a = Math.round(61000 * l * k + 800 * rnd()); let r = 0.9932 - 0.0009 * rnd(); if (n === "SMF-2" && t >= dip) r -= 0.011; smf.push(`${iso(t)},${n},internet,${a},${Math.round(a * r)}`); });
      { const a = Math.round(47000 * l + 700 * rnd()); udm.push(`${iso(t)},UDM-1,${a},${Math.round(a * (0.9981 - 0.0008 * rnd()))}`); }
    }
    // alarms: 23 raised in the window, two service-affecting on the IMS site B links
    const A = [["2026-10-01T09:12:00Z", "", "SMF-1", "Minor", "Certificate expires in 21 days", "no"]];
    const raise = [[7, 6, 14, "AMF-1", "Warning", "NRF heartbeat response delayed"], [7, 7, 2, "UPF-1", "Minor", "CPU load above 80 %"], [7, 8, 40, "UDM-1", "Warning", "Database replication lag"], [7, 9, 5, "AMF-1", "Warning", "NRF heartbeat response delayed"], [7, 10, 31, "PCF-1", "Minor", "Diameter peer flapping"], [7, 11, 2, "UPF-1", "Minor", "CPU load above 80 %"], [7, 12, 18, "SMF-1", "Warning", "DNS response time high"], [7, 13, 44, "P-CSCF-B", "Minor", "SIP overload control active"], [7, 14, 9, "UDM-1", "Warning", "Database replication lag"], [7, 15, 27, "UPF-1", "Minor", "CPU load above 80 %"], [7, 16, 3, "AMF-1", "Warning", "NRF heartbeat response delayed"], [7, 17, 36, "PCF-1", "Minor", "Diameter peer flapping"], [7, 18, 12, "P-CSCF-B", "Major", "Link to S-CSCF site B down"], [7, 18, 13, "P-CSCF-B", "Major", "Link to I-CSCF site B down"], [7, 19, 50, "UPF-1", "Minor", "CPU load above 80 %"], [7, 20, 21, "SMF-1", "Warning", "DNS response time high"], [7, 21, 8, "AMF-1", "Warning", "Tracking area list updated"], [7, 22, 15, "PCF-1", "Warning", "Policy rule reload"], [7, 23, 20, "SMF-2", "Minor", "PDU session establishment failures above threshold"], [8, 0, 46, "UPF-1", "Minor", "CPU load above 80 %"], [8, 1, 33, "UDM-1", "Warning", "Database replication lag"], [8, 2, 58, "AMF-1", "Warning", "NRF heartbeat response delayed"], [8, 4, 11, "SMF-2", "Minor", "IP pool usage above 95 %"]];
    raise.forEach(([d, h, m, n, s, name]) => { const t = Date.UTC(2026, 9, d, h, m, Math.floor(rnd() * 50)); const sa = /Link to/.test(name); const clr = /Link to/.test(name) ? t + 42 * MIN : /failures|pool/.test(name) ? 0 : t + (5 + Math.floor(rnd() * 40)) * MIN; A.push([iso(t), clr ? iso(clr) : "", n, s, name, sa ? "yes" : "no"]); });
    const alarms = ["raised_time_utc,cleared_time_utc,managed_object,severity,alarm_name,service_affecting"].concat(A.map((r) => r.join(","))).join("\n");
    // configuration snapshots: 41 differences, one without a change record
    const snap = (day) => {
      const rows = ["node,mo,parameter,value,last_modified_utc"]; const mod = (t) => (t ? iso(t) : "2026-09-14T10:00:00Z");
      for (let i = 1; i <= 12; i++) rows.push(`AMF-1,tai-list/entry-${i},tac,${day === 8 ? 4100 + i : 3100 + i},${day === 8 ? mod(Date.UTC(2026, 9, 7, 21, 4 + i)) : mod(0)}`);
      for (let i = 1; i <= 20; i++) rows.push(`PCF-1,policy/dnn-internet/rule-${i},precedence,${day === 8 ? 200 + i : 100 + i},${day === 8 ? mod(Date.UTC(2026, 9, 7, 22, 5 + i)) : mod(0)}`);
      ["10.9.0.53", "10.9.0.54", "10.9.1.53", "10.9.1.54"].forEach((ip, i) => { rows.push(`SMF-1,dnn-internet/dns,secondary-${i + 1},${day === 8 ? ip : "10.0.0." + (53 + i)},${day === 8 ? mod(Date.UTC(2026, 9, 7, 20, 3 + i)) : mod(0)}`); rows.push(`SMF-1,dnn-ims/dns,secondary-${i + 1},${day === 8 ? ip : "10.0.1." + (53 + i)},${day === 8 ? mod(Date.UTC(2026, 9, 7, 20, 9 + i)) : mod(0)}`); });
      rows.push(`SMF-2,dnn-internet/ip-pool-b,address-range,${day === 8 ? "10.180.0.0/20" : "10.180.0.0/16"},${day === 8 ? mod(Date.UTC(2026, 9, 7, 23, 2)) : mod(0)}`);
      ["SMF-1", "SMF-2"].forEach((n) => rows.push(`${n},pfcp,heartbeat-interval,60,${mod(0)}`));
      if (day === 7) rows.push(`UPF-1,n4,heartbeat-interval,60,${mod(0)}`);
      return rows.join("\n");
    };
    const cap = ["date,node,resource,limit,used"]; const capRows = [["UDM-1", "Registered subscribers (licence)", 2000000, 1520000, 6667], ["AMF-1", "Registered UEs (capacity)", 1500000, 900000, 2000], ["SMF-1", "PDU sessions (licence)", 1200000, 702000, 60], ["SMF-2", "PDU sessions (licence)", 1200000, 688000, 40], ["PCF-1", "Policy sessions (licence)", 1500000, 1180000, 1850], ["UPF-1", "Busy-hour throughput Gbit/s (capacity)", 100, 61, 0.1]];
    for (let d = 29; d >= 0; d--) { const day = new Date(Date.UTC(2026, 9, 8) - d * DAY).toISOString().slice(0, 10); capRows.forEach(([n, r, lim, u0, sl]) => cap.push(`${day},${n},${r},${lim},${lim > 1000 ? Math.round(u0 + sl * (29 - d) + (rnd() - 0.5) * sl * 1.2) : Math.round((u0 + sl * (29 - d) + (rnd() - 0.5) * 0.6) * 10) / 10}`)); }
    const chg = ["number,short_description,configuration_item,actual_start,actual_end,state", "CHG-2026-0390,AMF-1 tracking area list update,AMF-1,2026-10-07 23:00:00,2026-10-07 23:30:00,Closed", "CHG-2026-0391,PCF-1 policy rules for DNN internet,PCF-1,2026-10-08 00:00:00,2026-10-08 00:40:00,Closed", "CHG-2026-0392,SMF-1 DNS server list update,SMF-1,2026-10-07 22:00:00,2026-10-07 22:20:00,Closed"].join("\n");
    return {
      pm: [{ name: "amf_pm_hourly.csv", data: pmFile("start_time,ne_name,reg_init_att,reg_init_succ", amf) }, { name: "smf_pm_hourly.csv", data: pmFile("start_time,ne_name,dnn,pdu_sess_est_att,pdu_sess_est_succ", smf) }, { name: "udm_pm_hourly.csv", data: pmFile("start_time,ne_name,ueau_auth_att,ueau_auth_succ", udm) }],
      al: [{ name: "core_alarms_last_24h.csv", data: alarms }],
      cfg: [{ name: "core_config_2026-10-07.csv", data: snap(7) }, { name: "core_config_2026-10-08.csv", data: snap(8) }],
      lic: [{ name: "licence_capacity_30d.csv", data: cap.join("\n") }, { name: "itsm_changes_2026-10-07.csv", data: chg }],
    };
  }

  /* ---------- helpers ---------- */
  const hm = (t) => TK.fmtTime(t, { timeOnly: true });
  const dayTime = (v) => (typeof v === "number" && Number.isInteger(v) && v > 20000 && v < 80000 ? (v - 25569) * 86400000 : TK.parseTime(v, /^\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*$/.test(String(v)) ? { offset: 0 } : undefined));   // a date without a clock time is a calendar day, not midnight in your zone
  const nn = (n, w) => `${TK.fmt(n)} ${w}${n === 1 ? "" : "s"}`;
  const chgTxt = (c) => `${c.mo} ${c.p} from ${c.before} to ${c.after}`.trim();
  const dayName = (t) => new Date(t).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  const longDate = (t) => new Date(t).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  const has = (txt, w) => w && new RegExp(`(^|[^A-Za-z0-9-])${String(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z0-9]|$)`, "i").test(txt);
  const weeks = (d) => (d < 14 ? `${Math.round(d)} days` : d < 120 ? `about ${Math.round(d / 7)} weeks` : d <= 365 ? `about ${Math.round(d / 30)} months` : "more than a year");

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const thr = o.thr > 0 ? o.thr : 1, warn = o.warn > 0 ? o.warn : 80, lead = o.lead >= 0 ? o.lead : 30;
    if (!(F.pm || []).length && !(F.al || []).length) ctx.fail("Core PM or the alarm history is needed: the report is built from your own feeds only.", [{ what: "Core PM, daily", how: "Nightly export from the core element managers or OSS: 3GPP XML or CSV, the last day plus the seven before as baseline." }, { what: "Alarm history", how: "OSS fault export, CSV, last 24 hours." }]);
    ctx.step(0, "run");
    const missing = [];
    // PM
    let ds = null, defs = [], items = [], winEnd = NaN, winStart = NaN;
    if ((F.pm || []).length) {
      ds = await TK.core.loadPm(ctx, await TK.core.expand(ctx, F.pm));
      defs = TK.kpi.guess(ds.counters, TK.core.TEMPLATES).map((d) => Object.assign(d, { short: (TK.core.TEMPLATES.find((x) => x.name === d.name) || {}).short || d.name }));
      const step = (ds.steps[0] || 3600) * 1000; winEnd = ds.to + step; winStart = winEnd - DAY;
      const tab = TK.kpi.table(ds, defs, { period: "raw" });
      for (const ob of tab.objs) for (const d of defs) {
        const ser = ob.series[d.name].filter((p) => Number.isFinite(p.v)); if (!ser.length) continue;
        const sign = d.better === "lower" ? -1 : 1, node = TK.core.nodeOf(ob.obj), den = TK.core.denominator(d.formula), num = (/^\s*100\s*\*\s*([A-Za-z_][\w.]*)/.exec(d.formula) || [])[1];
        const byT = new Map(ser.map((p) => [p.t, p]));
        const today = ser.filter((p) => p.t >= winStart && p.t < winEnd);
        if (!today.length) { if (ser.some((p) => p.t < winStart)) missing.push({ feed: "PM", node, what: `${d.name} for ${node}`, why: `no interval in the window ${hm(winStart)}–${hm(winEnd)} UTC; yesterday's figures are not reused` }); continue; }
        const hourly = today.map((p) => { const base = TK.median(TK.range(7).map((k) => byT.get(p.t - (k + 1) * DAY)).filter(Boolean).map((x) => x.v)); return { t: p.t, v: p.v, b: base, worse: Number.isFinite(base) ? sign * (base - p.v) : NaN, e: p.e }; });
        const sumR = (ps) => { const a = TK.sum(ps.map((p) => p.e && p.e.c[den])), s = num ? TK.sum(ps.map((p) => p.e && p.e.c[num])) : NaN; return a > 0 && Number.isFinite(s) ? (100 * s) / a : TK.mean(ps.map((p) => p.v)); };
        const dayV = sumR(today), baseDays = TK.range(7).map((k) => ser.filter((p) => p.t >= winStart - (k + 1) * DAY && p.t < winEnd - (k + 1) * DAY)).filter((x) => x.length).map(sumR), dayB = TK.median(baseDays);
        // onset: the first interval of the closing run that stays at least thr below baseline
        let on = -1; for (let i = hourly.length - 1; i >= 0; i--) { if (hourly[i].worse >= thr) on = i; else break; }
        const run = on >= 0 && hourly.length - on >= 2 ? hourly.slice(on) : null;
        const now = run ? TK.mean(run.map((p) => p.worse)) : NaN;
        items.push({ node, obj: ob.obj, def: d, hourly, dayV, dayB, dayWorse: Number.isFinite(dayB) ? sign * (dayB - dayV) : NaN, onset: run ? run[0].t : NaN, now, att: TK.sum(today.map((p) => p.e && p.e.c[den])), baseN: baseDays.length });
      }
      items.forEach((x) => (x.score = Math.max(Number.isFinite(x.now) ? x.now : -9, Number.isFinite(x.dayWorse) ? x.dayWorse : -9)));
      items.sort((a, b) => b.score - a.score);
      if (!defs.length) missing.push({ feed: "PM", node: "–", what: "procedure KPIs", why: "no procedure recognised from the counter names: add your KPI definitions" });
      const gaps = TK.core.gaps(ds.rows.filter((r) => r.t >= winStart));
      gaps.list.forEach((g) => missing.push({ feed: "PM", node: TK.core.nodeOf(g.obj), what: `${g.missing} interval(s) missing`, why: `${TK.fmtTime(g.from)} to ${hm(g.to)}` }));
    } else missing.push({ feed: "PM", node: "all", what: "Core PM", why: "not received" });
    ctx.step(0, "ok", `${ds ? `${ds.rows.length} PM values, ${defs.length} procedure KPI(s)` : "no PM"} · ${(F.al || []).length} alarm file(s) · ${(F.cfg || []).length} snapshot(s)`);

    // alarms
    const alarms = [];
    for (const f of F.al || []) {
      const tb = await f.table(); const c = TK.alarm.cols(tb);
      const sai = c.sa >= 0 ? c.sa : tb.idx([/service[ _-]?affect|^sa$|traffic[ _-]?affect/i]);
      tb.rows.forEach((r, k) => { const t = TK.parseTime(r[c.raise]); if (!Number.isFinite(t)) return; alarms.push({ t, clr: c.clear >= 0 ? TK.parseTime(r[c.clear]) : NaN, obj: TK.core.nodeOf(r[c.obj]), sev: c.sev >= 0 ? String(r[c.sev]).trim() : "", name: c.name >= 0 ? String(r[c.name]).trim() : "alarm", sa: sai >= 0 ? /^(y|yes|true|1|sa|service)/i.test(String(r[sai]).trim()) : /crit/i.test(String(r[c.sev])), file: f.name, row: k + 2 }); });
    }
    if (!(F.al || []).length) missing.push({ feed: "Alarms", node: "all", what: "Alarm history", why: "not received" });
    if (!Number.isFinite(winEnd)) { winEnd = Math.ceil(alarms.reduce((m, a) => Math.max(m, a.t), -Infinity) / H) * H; winStart = winEnd - DAY; }
    const newAl = alarms.filter((a) => a.t >= winStart && a.t < winEnd).sort((a, b) => a.t - b.t);
    const saAl = newAl.filter((a) => a.sa);
    ctx.step(1, "ok", `report window ${TK.fmtTime(winStart)} to ${hm(winEnd)} UTC`);

    // configuration snapshots: per node, the two latest
    const recs = [];
    for (const f of F.cfg || []) {
      const fdate = (/(\d{4}-\d{2}-\d{2})/.exec(f.name) || [])[1];
      let tb; try { tb = await f.table(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const ni = tb.idx([/^(node|ne|ne[ _]?name|element|nf|host)$/i]), mi = tb.idx([/^(mo|object|path|managed[ _]?object|dn|section)$/i]), pi = tb.idx([/^(parameter|param|attribute|attr|setting|name)$/i]), vi = tb.idx([/^(value|val|setting[ _]?value)$/i]), ti = tb.idx([/last[ _]?modified|modified|changed[ _]?at|update[ _]?time/i]), si = tb.idx([/^(snapshot|exported|export[ _]?time|snapshot[ _]?time)$/i]);
      if (ni < 0 || pi < 0 || vi < 0) { ctx.log(`${f.name}: needs node, parameter and value columns`, "w"); continue; }
      tb.rows.forEach((r) => recs.push({ node: String(r[ni]).trim(), mo: mi >= 0 ? String(r[mi]).trim() : "", p: String(r[pi]).trim(), v: String(r[vi]).trim(), mod: ti >= 0 ? TK.parseTime(r[ti]) : NaN, snap: si >= 0 ? String(r[si]) : fdate || f.name, file: f.name }));
    }
    const allSnaps = TK.uniq(recs.map((r) => r.snap)).sort(), lastSnap = allSnaps[allSnaps.length - 1];
    const changes = []; const snapsByNode = new Map();
    for (const [node, rs] of TK.groupBy(recs, (r) => r.node)) {
      const snaps = TK.uniq(rs.map((r) => r.snap)).sort(); snapsByNode.set(node, snaps);
      if (snaps.length < 2 || snaps[snaps.length - 1] !== lastSnap) continue;   // an old pair of snapshots is not last night's change
      const A = new Map(rs.filter((r) => r.snap === snaps[snaps.length - 2]).map((r) => [`${r.mo}|${r.p}`, r])), B = new Map(rs.filter((r) => r.snap === snaps[snaps.length - 1]).map((r) => [`${r.mo}|${r.p}`, r]));
      for (const k of TK.uniq(Array.from(A.keys()).concat(Array.from(B.keys())))) { const a = A.get(k), b = B.get(k); if (a && b && a.v === b.v) continue; changes.push({ node, mo: (a || b).mo, p: (a || b).p, before: a ? a.v : "(absent)", after: b ? b.v : "(removed)", t: b && Number.isFinite(b.mod) ? b.mod : NaN, from: snaps[snaps.length - 2], to: snaps[snaps.length - 1] }); }
    }
    for (const [node, snaps] of snapsByNode) if (snaps[snaps.length - 1] !== lastSnap) missing.push({ feed: "Configuration", node, what: `Configuration snapshot for ${node}`, why: `not received for ${lastSnap}; last one ${snaps[snaps.length - 1]}, not reused` });
    if (!(F.cfg || []).length) missing.push({ feed: "Configuration", node: "all", what: "Configuration snapshots", why: "not received: changes cannot be counted or matched" });

    // licences, capacity and change records
    const caps = [], crs = [];
    for (const f of F.lic || []) {
      const tb = await f.table(); const H_ = tb.headers.join(" ");
      if (/limit|licen[cs]ed|capacity|max/i.test(H_) && /used|usage|current|in[ _]?use/i.test(H_)) {
        const di = tb.idx([/^(date|day|time|timestamp)$/i, /date/i]), ni = tb.idx([/^(node|ne|nf|element)$/i, /node/i]), ri = tb.idx([/^(resource|item|licen[cs]e|feature|metric)$/i, /resource|licen/i]), li = tb.idx([/^(limit|licen[cs]ed|capacity|max(imum)?)$/i, /limit|licen|capac|max/i]), ui = tb.idx([/^(used|usage|current|in[ _]?use)$/i, /used|usage|current/i]);
        tb.rows.forEach((r) => caps.push({ t: di >= 0 ? dayTime(r[di]) : winEnd, node: String(r[ni]).trim(), res: ri >= 0 ? String(r[ri]).trim() : "capacity", lim: TK.num(r[li]), used: TK.num(r[ui]) }));
      } else {
        const ix = { id: tb.idx([/^(number|change|change[ _]?(id|number)|id|ref)$/i, /number|change/i]), desc: tb.idx([/desc|summary|title/i]), ci: tb.idx([/configuration[ _]?item|^ci$|target|node|device/i]), s: tb.idx([/^actual[ _]?start|^start/i, /start/i]), e: tb.idx([/^actual[ _]?end|^end/i, /end|finish/i]) };
        if (ix.id < 0 || ix.s < 0) { ctx.log(`${f.name}: neither a capacity table nor a change record`, "w"); continue; }
        tb.rows.forEach((r) => crs.push({ id: String(r[ix.id]).trim(), desc: ix.desc >= 0 ? String(r[ix.desc]).trim() : "", ci: ix.ci >= 0 ? String(r[ix.ci]).trim() : "", s: TK.parseTime(r[ix.s]), e: ix.e >= 0 ? TK.parseTime(r[ix.e]) : NaN, file: f.name }));
      }
    }
    if (!caps.length) missing.push({ feed: "Capacity", node: "all", what: "Licence and capacity figures", why: "not received: headroom cannot be projected" });
    if (!crs.length && changes.length) missing.push({ feed: "Changes", node: "all", what: "Change records", why: "not received: no configuration change can be matched to a request" });
    ctx.step(2, missing.length ? "warn" : "ok", missing.length ? `${nn(missing.length, "gap")} in the files, named at the top` : "every feed present and complete");

    // match changes to requests: same element, inside the change window (15 min either side) or within the snapshot interval when the change has no time
    const tol = 15 * MIN;
    changes.forEach((c) => { const m = crs.find((r) => (r.ci === c.node || has(r.desc, c.node)) && (Number.isFinite(c.t) ? c.t >= r.s - tol && c.t <= (Number.isFinite(r.e) ? r.e : r.s) + tol : true)); c.cr = m ? m.id : ""; });
    const unrec = changes.filter((c) => !c.cr);
    ctx.step(3, unrec.length ? "warn" : "ok", `${nn(changes.length, "configuration change")}, ${changes.length - unrec.length} matched to a request${unrec.length ? `, ${unrec.length} without a record` : ""}`);

    // link each worst item to changes and alarms on the same function around its onset
    items.forEach((x) => {
      const ref = Number.isFinite(x.onset) ? x.onset : winStart; const step = ds && ds.steps[0] ? ds.steps[0] * 1000 : H;
      x.chg = changes.filter((c) => c.node === x.node && Number.isFinite(c.t) && c.t >= ref - 2 * H && c.t < ref + step).sort((a, b) => a.t - b.t);
      x.al = newAl.filter((a) => a.obj === x.node && a.t >= ref - H && a.t <= ref + 2 * H);
    });
    const worst = items.filter((x) => x.score >= thr);

    // headroom: linear trend of daily use, days until the limit and until your warning level
    const head = [];
    for (const [k, rs] of TK.groupBy(caps.filter((c) => Number.isFinite(c.lim) && c.lim > 0 && Number.isFinite(c.used)), (c) => c.node + "|" + c.res)) {
      rs.sort((a, b) => a.t - b.t); const last = rs[rs.length - 1]; const pctU = (100 * last.used) / last.lim;
      let slope = NaN, full = NaN, warnAt = NaN, r2 = NaN;
      if (rs.length >= 7) { const lr = TK.linreg(rs.map((r) => (r.t - rs[0].t) / DAY), rs.map((r) => r.used)); slope = lr.slope; r2 = lr.r2; if (slope > 0) { full = (last.lim - last.used) / slope; warnAt = Math.max(0, ((warn / 100) * last.lim - last.used) / slope); } }
      head.push({ node: last.node, res: last.res, lim: last.lim, used: last.used, pct: pctU, slope, full, warnAt, r2, n: rs.length, t: last.t, series: rs, order: Number.isFinite(full) ? last.t + (full - lead) * DAY : NaN });
    }
    head.sort((a, b) => (Number.isFinite(a.full) ? a.full : 1e9) - (Number.isFinite(b.full) ? b.full : 1e9) || b.pct - a.pct);
    const short = head.filter((x) => x.n < 7);
    if (short.length) missing.push({ feed: "Capacity", node: short.map((x) => x.node).join(", "), what: "daily history", why: "fewer than 7 daily values: no projection, only today's use" });
    ctx.step(4, "ok", head.length ? `${nn(head.filter((x) => x.pct >= warn).length, "resource")} at or above ${warn} %${head[0] && Number.isFinite(head[0].full) ? `; nearest full: ${head[0].node} in ${weeks(head[0].full)}` : ""}` : "no capacity figures");

    // actions with proposed owners: unrecorded changes first, then the worst items, service-affecting alarms, headroom, feed gaps
    const owner = (n) => { const t = TK.core.typeOf(n); return /SMF|UPF|PGW|SGW/.test(t) ? `Core operations, ${t}` : /AMF|MME/.test(t) ? "Core operations, mobility" : /UDM|HSS|AUSF|UDR/.test(t) ? "Core operations, subscriber data" : /CSCF|TAS/.test(t) || /CSCF/i.test(n) ? "IMS operations" : /PCF|PCRF/.test(t) ? "Core operations, policy" : "Core operations"; };
    const today = TK.fmtTime(winEnd, { dateOnly: true }), plus = (d) => TK.fmtTime(winEnd + d * DAY, { dateOnly: true });
    const actions = [];
    const stepMs = ds && ds.steps[0] ? ds.steps[0] * 1000 : H;
    for (const [node, cs] of TK.groupBy(unrec, (c) => c.node)) {
      const w = worst.find((x) => x.node === node && x.chg.some((c) => cs.includes(c))); const c0 = cs[0];
      const rel = !w || !Number.isFinite(c0.t) || !Number.isFinite(w.onset) ? "" : c0.t < w.onset ? `, ${Math.round((w.onset - c0.t) / MIN)} min before the ${w.def.name} dip` : c0.t < w.onset + stepMs ? `, inside the first degraded ${stepMs >= H ? "hour" : "interval"} of ${w.def.name} (${hm(w.onset)}–${hm(w.onset + stepMs)} UTC)` : `, after the ${w.def.name} dip began`;
      actions.push({ pr: 1, what: `Review the unrecorded change on ${node}: ${cs.slice(0, 6).map(chgTxt).join("; ")}${cs.length > 6 ? ` and ${cs.length - 6} more` : ""}${Number.isFinite(c0.t) ? ` at ${hm(c0.t)} UTC` : ""}${rel}`, owner: "Change manager", due: today, ev: `configuration snapshots ${c0.from} and ${c0.to}` });
    }
    worst.slice(0, 4).forEach((x) => actions.push({ pr: 2, what: `${x.def.name} on ${x.node}: ${Number.isFinite(x.now) ? `${TK.fmt(x.now, 1)} pt below baseline since ${hm(x.onset)} UTC` : `${TK.fmt(x.dayWorse, 1)} pt below baseline over the day`}${x.chg.length ? `; check the change at ${hm(x.chg[0].t)}` : ""}${x.al.length ? `; alarm ${x.al[0].name}` : ""}`, owner: owner(x.node), due: today, ev: `PM of ${x.node}, last 24 hours` }));
    TK.uniq(saAl.map((a) => a.obj)).forEach((n) => { const as = saAl.filter((a) => a.obj === n); actions.push({ pr: 3, what: `${nn(as.length, "service-affecting alarm")} on ${n}: ${TK.uniq(as.map((a) => a.name)).join("; ")}`, owner: owner(n), due: today, ev: `${as[0].file} row ${as[0].row}` }); });
    head.filter((x) => Number.isFinite(x.full) && x.full <= 90).forEach((x) => actions.push({ pr: 4, what: `${x.node} ${x.res} at ${TK.fmt(x.pct, 0)} %: full in ${weeks(x.full)} at today's growth; start the expansion ${lead} days ahead`, owner: "Core planning", due: TK.fmtTime(Math.max(winEnd, x.order), { dateOnly: true }), ev: `${x.n} daily values, trend +${TK.fmt(x.slope, x.slope < 10 ? 1 : 0)}/day` }));
    head.filter((x) => x.pct >= warn && !(x.full <= 90)).forEach((x) => actions.push({ pr: 4, what: `${x.node} ${x.res} at ${TK.fmt(x.pct, 0)} %, above your warning level of ${warn} %${Number.isFinite(x.full) ? `: full in ${weeks(x.full)} at today's growth` : ", not growing"}`, owner: "Core planning", due: Number.isFinite(x.order) ? TK.fmtTime(Math.max(winEnd, x.order), { dateOnly: true }) : plus(7), ev: nn(x.n, "daily value") }));
    missing.filter((m) => m.feed !== "PM" || !/interval/.test(m.what)).forEach((m) => actions.push({ pr: 5, what: `Restore the missing feed: ${m.what}`, owner: "OSS team", due: plus(1), ev: m.why }));
    actions.sort((a, b) => a.pr - b.pr); actions.forEach((a, i) => (a.n = i + 1));
    ctx.step(5, missing.length ? "warn" : "ok", missing.length ? missing.map((m) => m.what).join("; ") : "no feed missing");

    return { winStart, winEnd, items, worst, newAl, saAl, alarms, changes, unrec, crs, head, actions, missing, thr, warn, lead, ds, defs, stepMs };
  }

  /* ---------- visuals ---------- */
  function worstSvg(res) {
    const its = res.items.slice(0, 7);
    return TK.viz.bars(its.map((x) => ({ label: `${x.node} · ${x.def.name}`, sub: Number.isFinite(x.now) ? `since ${hm(x.onset)} UTC` : `day ${TK.fmt(x.dayV, 2)} % vs ${TK.fmt(x.dayB, 2)} %`, value: Math.max(0.02, x.score), text: Math.abs(x.score) < 0.05 ? "0.0 pt" : x.score > 0 ? `−${TK.fmt(x.score, 1)} pt` : `+${TK.fmt(-x.score, 1)} pt`, color: x.score >= res.thr ? "var(--red)" : x.score >= res.thr / 2 ? "var(--amber)" : "var(--teal)", focus: x === res.worst[0] })), { lw: 300, vw: 70 });
  }
  function trendSvg(x, res) {
    const xl = x.hourly.map((p) => hm(p.t)); const on = x.hourly.findIndex((p) => p.t === x.onset);
    const marks = []; x.chg.forEach((c) => { const i = x.hourly.findIndex((p) => c.t >= p.t && c.t < p.t + res.stepMs); if (i >= 0) marks.push({ i, v: x.hourly[i].v, label: `${c.cr ? c.cr : "change without a record,"} ${hm(c.t)}`, color: c.cr ? "var(--navy)" : "var(--red)", below: true }); });
    return TK.viz.line([{ name: "last 24 h", values: x.hourly.map((p) => p.v), color: "var(--red)" }, { name: "median of the 7 days before", values: x.hourly.map((p) => p.b), color: "var(--teal)", dash: true }], xl, { ylabel: `${x.def.name} · ${x.node} · %`, band: on >= 0 ? { from: on, to: x.hourly.length - 1, label: `${TK.fmt(x.now, 1)} pt below` } : null, marks, h: 290 });
  }
  function headSvg(res) {
    return TK.viz.bars(res.head.slice(0, 8).map((x) => ({ label: `${x.node} · ${x.res.replace(/\s*\(.*\)$/, "")}`, sub: Number.isFinite(x.full) ? `full in ${weeks(x.full)}` : x.n < 7 ? "no trend: under 7 days of data" : "not growing", value: x.pct, text: `${TK.fmt(x.pct, 0)} %`, color: x.pct >= 90 || (Number.isFinite(x.full) && x.full <= res.lead + 14) ? "var(--red)" : x.pct >= res.warn || (Number.isFinite(x.full) && x.full <= 90) ? "var(--amber)" : "var(--teal)" })), { max: 100, lw: 300, vw: 60 });
  }
  function alarmSvg(res) {
    const by = Array.from(TK.groupBy(res.newAl, (a) => a.obj)).map(([n, as]) => ({ n, c: as.length, sa: as.filter((a) => a.sa).length })).sort((a, b) => b.sa - a.sa || b.c - a.c);
    return TK.viz.bars(by.map((x) => ({ label: x.n, sub: x.sa ? `${x.sa} affecting service` : "", value: x.c, text: String(x.c), color: x.sa ? "var(--red)" : "var(--amber)" })), { lw: 200, vw: 50, rh: 40 });
  }

  function render(res, el) {
    const w = res.worst[0];
    if (res.missing.length) el.appendChild(TK.ui.findings(res.missing.map((m) => ({ t: `Missing: ${m.what}`, x: m.why, ref: m.feed, tone: "red" }))));
    el.append(TK.ui.tiles([
      { k: "Worst procedure", v: w ? `${w.node}` : "None", d: w ? `${w.def.name} ${TK.fmt(w.score, 1)} pt down${Number.isFinite(w.onset) ? ` since ${hm(w.onset)} UTC` : ""}` : `nothing ${res.thr} pt or more below normal`, state: w ? "bad" : "good" },
      { k: "Settings changed", v: String(res.changes.length), d: res.unrec.length ? `${res.unrec.length} without a change record` : res.changes.length ? "all matched to a change record" : "no difference found", state: res.unrec.length ? "bad" : "good" },
      { k: "New alarms", v: String(res.newAl.length), d: `${res.saAl.length} affecting service`, state: res.saAl.length ? "warn" : "info" },
      { k: "First to fill up", v: res.head[0] ? `${TK.fmt(res.head[0].pct, 0)} %` : "–", d: res.head[0] ? `${res.head[0].node}${Number.isFinite(res.head[0].full) ? `, full in ${weeks(res.head[0].full)}` : ""}` : "no capacity feed", state: res.head[0] && Number.isFinite(res.head[0].full) && res.head[0].full < 90 ? "warn" : "info" },
    ]));
    el.appendChild(TK.ui.card(`Actions for ${longDate(res.winEnd)}`, TK.ui.table(["#", "Action", "Owner", "Due", "Evidence"], res.actions.map((a) => [a.n, a.what, a.owner, a.due, a.ev])), { src: `24 hours to ${TK.fmtTime(res.winEnd)}`, note: "The owner is a proposal from the type of function. Change it in the action list." }));
    const ws = worstSvg(res); el.appendChild(TK.ui.card("Procedures against baseline", ws, { svg: ws, png: "Worst_Items", src: `points below the median of 7 days, red from ${res.thr}` }));
    if (w) { const ts = trendSvg(w, res); el.appendChild(TK.ui.card(`${w.node} · ${w.def.name}, last 24 h`, ts, { svg: ts, png: "Worst_Item_Trend", src: "against the same hour on the 7 days before", note: w.chg.length ? `Changed on ${w.node} around the start: ${w.chg.slice(0, 5).map((c) => `${chgTxt(c)} at ${hm(c.t)} UTC (${c.cr || "no change record"})`).join("; ")}.${Number.isFinite(w.onset) && w.chg.some((c) => c.t >= w.onset) ? " The change and the first bad value fall in the same interval, so the counters cannot show which came first." : ""}` : "" })); }
    el.appendChild(TK.ui.card("Configuration changes", TK.ui.table(["Node", "Object", "Parameter", "Before", "After", "Modified (UTC)", "Change record"], res.changes.slice().sort((a, b) => (a.cr ? 1 : 0) - (b.cr ? 1 : 0) || (a.t || 0) - (b.t || 0)).map((c) => [c.node, c.mo, c.p, c.before, c.after, Number.isFinite(c.t) ? TK.fmtTime(c.t, { noZone: true }) : "between snapshots", c.cr ? c.cr : TK.ui.pill("none", "red")]), { max: 12 }), { src: `${nn(res.changes.length, "difference")} between the last two snapshots` }));
    const as = alarmSvg(res); if (res.newAl.length) el.appendChild(TK.ui.card("New alarms in the window", as, { svg: as, png: "New_Alarms", src: `${res.newAl.length} raised, red = at least one affects service` }));
    const hs = headSvg(res); if (res.head.length) el.appendChild(TK.ui.card("Headroom outlook", hs, { svg: hs, png: "Headroom_Outlook", src: `use today, with the time to full from the daily trend` }));
  }

  /* ---------- deliverables ---------- */
  function reportDoc(res) {
    const w = res.worst[0];
    return { title: `Core morning report, ${longDate(res.winEnd)}`, subtitle: `The 24 hours to ${TK.fmtTime(res.winEnd)}`, meta: TK.reportMeta(TK.S.ctx), blocks: [
      res.missing.length ? { callout: { text: `Missing feeds: ${res.missing.map((m) => `${m.what} (${m.why})`).join("; ")}.`, tone: "red" } } : { callout: { text: "Every feed received and complete.", tone: "green" } },
      { tiles: [{ k: "Worst", v: w ? `${w.node} · ${w.def.name}` : "none", d: w ? `−${TK.fmt(w.score, 1)} pt${Number.isFinite(w.onset) ? ` since ${hm(w.onset)} UTC` : ""}` : "" }, { k: "Changes", v: String(res.changes.length), d: `${res.unrec.length} without a record` }, { k: "New alarms", v: String(res.newAl.length), d: `${res.saAl.length} service-affecting` }, { k: "Headroom", v: res.head[0] ? `${res.head[0].node} ${TK.fmt(res.head[0].pct, 0)} %` : "–", d: res.head[0] && Number.isFinite(res.head[0].full) ? `full in ${weeks(res.head[0].full)}` : "" }] },
      { h: "Actions" }, { table: { headers: ["#", "Action", "Owner", "Due"], rows: res.actions.map((a) => [a.n, a.what, a.owner, a.due]) } },
      { h: "Procedures against baseline" }, { svg: worstSvg(res), caption: "Points below the median of the 7 days before. Since = the first bad interval that lasted to the end of the window." },
      w ? { svg: trendSvg(w, res), caption: `${w.node} · ${w.def.name}: last 24 h against the median of the same hour on the 7 days before` } : { p: "" },
      { table: { headers: ["Function", "Procedure", "Day %", "Baseline %", "Points", "Since (UTC)", "Linked"], rows: res.items.map((x) => [x.node, x.def.name, TK.fmt(x.dayV, 2), TK.fmt(x.dayB, 2), TK.fmt(x.score, 2), Number.isFinite(x.onset) ? hm(x.onset) : "–", [x.chg.length ? nn(x.chg.length, "change") : "", x.al.length ? nn(x.al.length, "alarm") : ""].filter(Boolean).join(", ") || "–"]) } },
      { h: "Configuration changes" }, { p: `${nn(res.changes.length, "difference")} between the last two snapshots; ${res.changes.length - res.unrec.length} matched to a change record${res.unrec.length ? `, ${res.unrec.length} without one (listed first)` : ""}.` },
      { table: { headers: ["Node", "Object", "Parameter", "Before", "After", "Modified", "Record"], rows: res.changes.slice().sort((a, b) => (a.cr ? 1 : 0) - (b.cr ? 1 : 0)).map((c) => [c.node, c.mo, c.p, c.before, c.after, Number.isFinite(c.t) ? hm(c.t) : "–", c.cr || "none"]) } },
      { h: "New alarms" }, res.newAl.length ? { svg: alarmSvg(res), caption: "Raised in the window, by function" } : { p: "None raised in the window." },
      res.saAl.length ? { table: { headers: ["Raised (UTC)", "Object", "Severity", "Alarm", "Cleared"], rows: res.saAl.map((a) => [TK.fmtTime(a.t, { noZone: true }), a.obj, a.sev, a.name, Number.isFinite(a.clr) ? hm(a.clr) : "active"]) } } : { p: "" },
      { h: "Headroom" }, res.head.length ? { svg: headSvg(res), caption: "Use today and the time to full at the daily trend" } : { p: "No licence or capacity figures received." },
      res.head.length ? { table: { headers: ["Function", "Resource", "Used", "Limit", "Use", "Trend per day", "Full in"], rows: res.head.map((x) => [x.node, x.res, TK.fmt(x.used, 0), TK.fmt(x.lim, 0), `${TK.fmt(x.pct, 1)} %`, Number.isFinite(x.slope) ? TK.fmt(x.slope, x.slope < 10 ? 2 : 0) : "–", Number.isFinite(x.full) ? weeks(x.full) : "not growing"]) } } : { p: "" },
      { p: "The owner of each action is a proposal. Change it in the action list." },
    ].filter((b) => b.p !== "") };
  }
  async function headBook(res) {
    return TK.xlsx.write([
      { name: "Outlook", headers: ["Function", "Resource", "Used", "Limit", "Use %", "Trend per day", "Days to full", "Days to warning level", "Order by", "Daily values", "R²"], rows: res.head.map((x) => [x.node, x.res, x.used, x.lim, Math.round(x.pct * 10) / 10, Number.isFinite(x.slope) ? Math.round(x.slope * 100) / 100 : "", Number.isFinite(x.full) ? Math.round(x.full) : "", Number.isFinite(x.warnAt) ? Math.round(x.warnAt) : "", Number.isFinite(x.order) ? TK.fmtTime(x.order, { dateOnly: true }) : "", x.n, Number.isFinite(x.r2) ? Math.round(x.r2 * 1000) / 1000 : ""]) },
      { name: "History", headers: ["Date", "Function", "Resource", "Used", "Limit"], rows: res.head.flatMap((x) => x.series.map((r) => [TK.fmtTime(r.t, { dateOnly: true }), x.node, x.res, r.used, r.lim])) },
    ], { title: "Headroom outlook" });
  }

  TK.tool({
    code: "CO-19", name: "Daily Core Report", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Turns the last 24 hours of core counters, alarms and configuration into one morning page: what got worse, what was changed without a record, and what fills up first.",
    intro: "Load the core performance data with the seven days before it, and the alarm history. Two configuration snapshots, the licence figures and the change records add the rest. Every finding becomes an action with a date and a proposed owner.",
    /* page text */
    who: "For the core shift lead who opens the morning meeting.",
    seo: "Make a daily core network report from counters, alarms, configuration snapshots and licence use, with changes that have no record and actions with dates.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["The window is the 24 hours up to the last interval in your counters, whatever today's date is.", "The baseline is the median of the same hour on the seven days before, so a public holiday can look like a fault.", "A setting is matched to a change record by node and time, with 15 minutes either side. It does not check that the record allowed that setting.", "Time to full is a straight line through your daily figures and needs at least seven of them."],
    sources: [["3GPP TS 28.552", "https://www.3gpp.org/dynareport/28552.htm", "5G performance measurements, such as registration and PDU session success"], ["3GPP TS 32.435", "https://www.3gpp.org/dynareport/32435.htm", "XML format of performance files"]],
    verdict: (r) => { const w = r.worst[0], u = r.unrec, h = r.head[0], n = r.actions.length; const p = [w ? `<b>${w.node} is worst</b>: ${w.def.name} is ${TK.fmt(w.score, 1)} points below normal${Number.isFinite(w.onset) ? ` since ${hm(w.onset)} UTC` : " over the day"}.` : r.items.length ? `<b>No procedure is ${r.thr} point${r.thr === 1 ? "" : "s"} or more below normal.</b>` : "<b>No procedure could be judged</b> from these files."]; if (r.changes.length) p.push(u.length ? `<b>${u.length} of ${nn(r.changes.length, "changed setting")}</b> ha${u.length === 1 ? "s" : "ve"} no change record.` : `${r.changes.length === 1 ? "The one changed setting has" : `All ${r.changes.length} changed settings have`} a change record.`); if (h && Number.isFinite(h.full) && h.full <= 365) p.push(`${h.node} fills up first, in ${weeks(h.full)}.`); p.push(n ? `${nn(n, "action")} for today's list.` : "There is nothing to act on."); return p.join(" "); },
    facts: (r) => { const w = r.items[0], h = r.head[0]; return { window_end: r.winEnd / 1000, worst: w ? `${w.node} ${w.def.name}` : "", points: w ? w.score : 0, since: w && Number.isFinite(w.onset) ? w.onset / 1000 : 0, day_pct: w ? w.dayV : 0, below_limit: r.worst.length, changes: r.changes.length, unrecorded: r.unrec.map((c) => `${c.node} ${c.mo} ${c.p}`).sort().join("; "), new_alarms: r.newAl.length, affecting: r.saAl.map((a) => `${a.obj}: ${a.name}`).sort().join("; "), fills_first: h ? `${h.node} ${h.res}` : "", use_pct: h ? h.pct : 0, days_to_full: h && Number.isFinite(h.full) ? h.full : -1, over_warning: r.head.filter((x) => x.pct >= r.warn).length, actions: r.actions.length }; },
    /* end page text */
    inputs: [
      { id: "pm", name: "Core PM, daily", get: "Core element managers or OSS · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV per interval: the last day and the seven days before", accept: ".csv,.xlsx,.xml,.gz,.zip,.txt" },
      { id: "al", name: "Alarm history", get: "OSS fault export", fmt: "CSV: raised, cleared, object, severity, alarm text, affects service or not", accept: ".csv,.xlsx,.txt" },
      { id: "cfg", name: "Configuration snapshot", get: "Element managers", fmt: "CSV per day with node, object, parameter and value; the date is read from the file name or a snapshot column", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "lic", name: "Licences, capacity, change records", get: "Licence reports · ITSM", fmt: "CSV: date, node, resource, limit, used. Change records: number, node, start, end", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "thr", name: "KPI deviation", get: "Your operations policy", fmt: "Points below baseline that make an item", field: { type: "number", value: 1, unit: "pt", step: 0.1, min: 0.1, sample: true } },
      { id: "warn", name: "Headroom warning", get: "Your capacity policy", fmt: "Use that turns a resource amber", field: { type: "number", value: 80, unit: "%", step: 1, min: 10, sample: true } },
      { id: "lead", name: "Expansion lead time", get: "Your vendor contracts", fmt: "Days needed to add licence or capacity", field: { type: "number", value: 30, unit: "days", step: 1, min: 0, sample: true } },
    ],
    steps: ["Integrity check", "Time to UTC", "Feeds verified", "Changes matched to requests", "Headroom projected", "Missing feeds named"],
    miss: "A feed that did not arrive is named at the top of the report. Figures from the day before are not used in its place.",
    sample, run, render,
    deliver: [
      { name: "Core_Morning_Report", fmt: ["pdf", "html"], desc: "The page for the meeting: actions, procedures, configuration changes, alarms and headroom.", make: async (res, f) => ({ filename: TK.fileName(`Core_Morning_Report_${TK.fmtTime(res.winEnd, { dateOnly: true })}`, f), data: await TK.makeDoc(reportDoc(res), f) }) },
      { name: "Action_List", fmt: ["xlsx"], desc: "One row per action with owner, date, evidence and status, and a sheet of changes without a record.", make: async (res) => ({ filename: TK.fileName(`Action_List_${TK.fmtTime(res.winEnd, { dateOnly: true })}`, "xlsx"), data: await TK.xlsx.write([{ name: "Actions", headers: ["#", "Action", "Owner", "Due", "Evidence", "Status", "Notes"], rows: res.actions.map((a) => [a.n, a.what, a.owner, a.due, a.ev, "open", ""]) }, { name: "Unrecorded changes", headers: ["Node", "Object", "Parameter", "Before", "After", "Modified (UTC)"], rows: res.unrec.map((c) => [c.node, c.mo, c.p, c.before, c.after, Number.isFinite(c.t) ? TK.fmtTime(c.t, { sec: true }) : "between snapshots"]) }], { title: "Action list" }) }) },
      { name: "Headroom_Outlook", fmt: ["png", "xlsx"], desc: "Use, trend and time to full per licence or capacity, as a picture and as a workbook.", make: async (res, f) => f === "png" ? { filename: TK.fileName("Headroom_Outlook", "png"), data: (await TK.svgRaster(headSvg(res), "png", 2)).bytes } : { filename: TK.fileName("Headroom_Outlook", "xlsx"), data: await headBook(res) } },
    ],
    money: { terms: [{ id: "a", label: "Hours saved each morning" }, { id: "b", label: "Working days a year" }, { id: "c", label: "Hourly cost" }, { id: "d", label: "Degradation days avoided" }, { id: "e", label: "Cost per day" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Value per year", note: "All five figures are yours." },
    tech: ["Open the morning meeting with one page in place of four exports.", "See a setting that someone changed at night without a change record.", "Order a licence before the busy season, with the date set back by your lead time."],
  });
})();
