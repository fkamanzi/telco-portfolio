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
/* CO-13 Root Alarm Finder */
(function () {
  const SEC = 1000, MIN = 60000, HOUR = 3600000;
  const T0 = Date.UTC(2026, 9, 9, 23, 41, 6);            // storm start, UTC
  const local = (t) => TK.fmtTime(t + 120 * 60000, { sec: true, noZone: true });
  const TOPO = [["SMF-2", "worker-11", "AGG-RTR-B", "DNS-B", "DRA-B"], ["SMF-3", "worker-12", "AGG-RTR-B", "DNS-B", "DRA-B"], ["UPF-2", "worker-13", "AGG-RTR-B", "DNS-B", ""], ["UPF-3", "worker-14", "AGG-RTR-B", "DNS-B", ""], ["MME-2", "vm-host-21", "AGG-RTR-B", "DNS-B", "DRA-B"], ["P-CSCF-2", "worker-15", "AGG-RTR-B", "DNS-B", ""], ["S-CSCF-2", "worker-16", "AGG-RTR-B", "DNS-B", ""], ["HSS-2", "vm-host-22", "AGG-RTR-B", "DNS-B", "DRA-B"], ["SMF-1", "worker-01", "AGG-RTR-A", "DNS-A", "DRA-A"], ["UPF-1", "worker-03", "AGG-RTR-A", "DNS-A", ""], ["MME-1", "vm-host-02", "AGG-RTR-A", "DNS-A", "DRA-A"]];

  function sample() {
    const R = TK.rng(1313);
    const rows = ["alarm_id,raised_time,cleared_time,managed_object,severity,alarm_name"]; let id = 880000;
    const push = (t, obj, sev, name, dur) => rows.push([id++, local(t), dur ? local(t + dur) : "", obj, sev, name].join(","));
    push(T0, "AGG-RTR-B", "Critical", "Port down: ge-0/1/0 uplink to core site B", 9 * MIN);
    const kids = [["SMF-2", "Major", "PFCP peer unreachable"], ["SMF-3", "Major", "PFCP peer unreachable"], ["UPF-2", "Major", "N4 association lost"], ["UPF-3", "Major", "N4 association lost"], ["MME-2", "Critical", "S6a link down"], ["MME-2", "Major", "SGs association down"], ["P-CSCF-2", "Major", "IMS registration failure rate high"], ["S-CSCF-2", "Major", "Diameter Cx peer down"], ["HSS-2", "Major", "Diameter peer down"], ["SMF-2", "Minor", "NRF heartbeat missed"], ["UPF-2", "Minor", "GTP-U path failure"]];
    let n = 0;
    while (n < 304) { const k = kids[Math.floor(R() * kids.length)]; const dt = 4 * SEC + Math.floor(Math.pow(R(), 1.6) * 236 * SEC); push(T0 + dt, k[0], k[1], `${k[2]} (peer ${R.int(1, 40)})`, 8 * MIN + R.int(0, 120) * SEC); n++; }
    push(T0 + 31 * SEC, "CORE-FW-9", "Minor", "Session table high watermark", 5 * MIN);
    push(T0 + 52 * SEC, "LEGACY-STP-4", "Warning", "Linkset congestion level 1", 3 * MIN);
    for (let i = 0; i < 5; i++) push(T0 + 70 * SEC + i * 11 * SEC, "worker-15", "Minor", "Pod readiness probe failed", 2 * MIN);
    // quiet hours before: scattered single alarms
    for (let i = 0; i < 25; i++) { const tp = TOPO[R.int(0, TOPO.length - 1)]; push(T0 - R.int(1, 20) * HOUR - R.int(0, 3600) * SEC, tp[0], R.pick(["Minor", "Warning"]), R.pick(["CPU usage high", "Certificate expires in 30 days", "Disk usage high", "NTP offset high"]), R.int(5, 60) * MIN); }
    const topo = ["function,host,router,dns,signalling_route", ...TOPO.map((r) => r.join(","))].join("\n");
    const tickets = ["ticket_id,opened,title,assigned_group", ...TK.range(47).map((i) => [`INC${String(4521 + i).padStart(7, "0")}`, local(T0 + (40 + i * 9) * SEC), `${kids[i % kids.length][0]} ${kids[i % kids.length][2]}`, R.pick(["Core NOC", "IMS team", "Packet core team", "Cloud team"])].join(","))].join("\n");
    return { alarms: [{ name: "core_alarm_history_ENM_export.csv", data: rows.join("\n") }], topo: [{ name: "core_topology.csv", data: topo }], tickets: [{ name: "itsm_tickets_last_storm.csv", data: tickets }] };
  }

  /* The shared resource behind the storm. Several can cover nearly all of it (the router and the DNS of one site, say):
     the one that raised an alarm itself, earliest, wins. When none did, all with the top count are named. */
  function rootOf(s, topo) {
    const cnt = new Map(); s.events.forEach((e) => (topo.get(e.obj) || []).forEach((r) => cnt.set(r, (cnt.get(r) || 0) + 1)));
    const top = Math.max(0, ...cnt.values()); if (!top) return { resource: null, names: [], rootEv: s.events[0], own: true };
    const first = new Map(); s.events.forEach((e) => { if (!first.has(e.obj)) first.set(e.obj, e); });
    const spoke = Array.from(cnt.entries()).filter(([r, n]) => n >= 0.9 * top && first.has(r)).sort((a, b) => first.get(a[0]).raise - first.get(b[0]).raise || b[1] - a[1])[0];
    if (spoke) return { resource: spoke[0], names: [spoke[0]], rootEv: first.get(spoke[0]), own: true };
    const tied = Array.from(cnt.entries()).filter(([, n]) => n === top).map(([r]) => r); return { resource: tied[0], names: tied, rootEv: null, own: false };
  }

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const gapS = o.gap > 0 ? o.gap : 30, minSize = o.min > 0 ? o.min : 20;
    const af = await TK.core.expand(ctx, F.alarms);
    if (!af.length) ctx.fail("Alarm history is needed to find storms and their roots.", [{ what: "Alarm history", how: "OSS fault export (ENM, U2020/MAE, NetAct, UME) or element managers: raise time, clear time, managed object, severity, alarm text." }]);
    ctx.step(0, "run");
    const A = await TK.alarm.load(ctx, af);
    if (!A.events.length) ctx.fail("No alarm with a readable raise time was found.", [{ what: "Alarm export with a raise-time column", how: "Check the export template: raise time, clear time, object, severity and alarm text." }]);
    ctx.step(0, "ok", `${TK.fmt(A.events.length)} alarms · ${A.open} still open · ${A.dup} duplicate(s) removed${A.noTime ? ` · ${A.noTime} rows without a time` : ""}`);
    const st = TK.time.stats; ctx.step(1, "ok", `${TK.fmt(st.noZone)} naive times read as ${TK.fmtOffset(TK.time.defaultOffset)} · ${TK.fmtTime(A.from)} to ${TK.fmtTime(A.end)}`);
    ctx.step(2, "ok", `${TK.uniq(A.events.map((e) => e.name.replace(/\(.*\)/, "").trim())).length} distinct alarm texts kept as exported`);
    // topology: wide (function + resource columns) or long (node, resource)
    const topo = new Map(); const resOwner = new Map();
    for (const f of F.topo || []) {
      const tb = await f.table(); const ni = tb.idx([/^(function|node|nf|ne|name|element)$/i, /function|node/i]);
      if (ni < 0) { ctx.log(`${f.name}: no function or node column; skipped`, "w"); continue; }
      const ri = tb.idx([/^(resource|depends[ _]?on|dependency|shared)$/i]);
      tb.rows.forEach((r) => { const n = String(r[ni]).trim(); const rs = ri >= 0 ? [String(r[ri]).trim()] : tb.headers.map((h, k) => (k === ni ? "" : String(r[k]).trim())).filter(Boolean); topo.set(n, TK.uniq((topo.get(n) || []).concat(rs))); tb.headers.forEach((h, k) => { if (k !== ni && r[k]) resOwner.set(String(r[k]).trim(), h); }); });
      ctx.log(`${f.name}: ${tb.rows.length} functions with their hosts, links and routes`);
    }
    const known = (o2) => topo.has(o2) || resOwner.has(o2);
    const unknown = TK.uniq(A.events.map((e) => e.obj).filter((x) => !known(x)));
    ctx.step(3, topo.size ? (unknown.length ? "warn" : "ok") : "warn", topo.size ? `${A.events.filter((e) => known(e.obj)).length} of ${A.events.length} alarms on topology objects${unknown.length ? ` · ${unknown.length} unknown object(s) listed` : ""}` : "No topology: storms are found by time, roots by earliest alarm only");
    // storms
    const storms = TK.alarm.storms(A.events, gapS * SEC, minSize).map((s) => {
      const r = topo.size ? rootOf(s, topo) : { resource: null, names: [], rootEv: s.events[0], own: true };
      const rootEv = r.rootEv; const children = s.events.filter((e) => e !== rootEv);
      const behind = r.resource ? children.filter((e) => (topo.get(e.obj) || []).includes(r.resource)) : [];
      const groups = Array.from(TK.groupBy(behind, (e) => `${e.obj} · ${e.name.replace(/\s*\(.*\)/, "")}`).entries()).map(([k, es]) => ({ k, n: es.length, first: es[0].raise })).sort((a, b) => b.n - a.n);
      const lead = behind.length && rootEv ? (behind[0].raise - rootEv.raise) / SEC : NaN, t0 = rootEv ? rootEv.raise : s.first, who = rootEv ? rootEv.obj : r.names.join(" or "), title = rootEv ? `${rootEv.obj} · ${rootEv.name}` : `${who}, which raised no alarm itself`;
      const outside = children.filter((e) => !behind.includes(e));
      return { s, n: s.events.length, from: s.first, to: s.last, resource: r.resource, kind: r.resource ? resOwner.get(r.resource) || "resource" : "", rootEv, behind, outside, groups, lead, t0, who, title };
    }).sort((a, b) => b.n - a.n);
    ctx.step(4, storms.length ? "ok" : "warn", storms.length ? storms.map((x) => `${x.n} alarms in ${TK.fmtDur(x.to - x.from)}, root ${x.who}`).slice(0, 2).join(" · ") : `No burst of ${minSize} alarms within ${gapS} s of each other`);
    ctx.step(5, unknown.length ? "warn" : "ok", unknown.length ? `Unknown objects: ${unknown.slice(0, 5).join(", ")}${unknown.length > 5 ? "…" : ""} · kept in the count` : "Every alarmed object is on the topology");
    let tickets = NaN; for (const f of F.tickets || []) { const tb = await f.table(); tickets = (Number.isFinite(tickets) ? tickets : 0) + tb.rows.length; }
    return { A, storms, unknown, tickets, gapS, minSize, topo };
  }

  const when = (st) => (!Number.isFinite(st.lead) ? (st.rootEv ? "earliest alarm of the storm" : "found on the topology") : st.lead >= 0 ? `raised ${TK.fmt(st.lead, 0)} s before the first child` : `raised ${TK.fmt(-st.lead, 0)} s after the first child`);
  function treeSvg(st) {
    const mids = Array.from(TK.groupBy(st.behind, (e) => { const t = TK.core.typeOf(e.obj); return /SMF|UPF/.test(t) ? "SMF and UPF" : /MME|AMF|HSS|UDM/.test(t) ? t + " signalling" : /CSCF|TAS/.test(t) ? "IMS" : t; }).entries()).map(([k, es]) => ({ label: k, n: es.length })).sort((a, b) => b.n - a.n).slice(0, 4);
    return TK.viz.tree({ title: st.title, detail: `${when(st)}${st.kind ? ` · ${st.kind} shared by ${mids.length} group${mids.length === 1 ? "" : "s"}` : ""}` }, mids.length ? mids : [{ label: "children", n: st.behind.length }], { total: st.behind.length });
  }
  function firstMinutes(st) {
    const bins = []; const span = Math.min(4 * MIN, st.to - st.from + 10 * SEC);
    for (let t = st.from; t <= st.from + span; t += 10 * SEC) bins.push({ t, n: st.s.events.filter((e) => e.raise >= t && e.raise < t + 10 * SEC).length, root: !!st.rootEv && st.rootEv.raise >= t && st.rootEv.raise < t + 10 * SEC });
    return TK.viz.columns(bins.map((b) => ({ label: "+" + Math.round((b.t - st.from) / SEC) + " s", value: b.n, color: b.root ? "var(--red)" : "var(--amber)" })), { h: 230, values: false });
  }
  function findings(res) {
    const f = [];
    for (const st of res.storms.slice(0, 3)) {
      f.push({ t: `${TK.fmt(st.n)} alarms in ${TK.fmtDur(st.to - st.from)}, one root: ${st.title}`, x: st.resource ? `${TK.fmt(st.behind.length)} alarms sit on functions behind ${st.resource} (${st.kind}). ${st.rootEv ? `Its own alarm was ${when(st)}, at ${TK.fmtTime(st.rootEv.raise, { sec: true })}.` : "It is silent in this export, so check it by hand."} Most frequent: ${st.groups.slice(0, 3).map((g) => `${g.k} ×${g.n}`).join("; ")}.${st.outside.length ? ` ${st.outside.length} alarm${st.outside.length === 1 ? "" : "s"} in the same minutes ${st.outside.length === 1 ? "is" : "are"} not behind it and stay${st.outside.length === 1 ? "s" : ""} separate.` : ""}` : "No topology given: the earliest alarm is shown as the root candidate.", ref: `One ticket to the owner of ${st.who}, with the child alarms linked to it`, tone: "red" });
    }
    if (res.unknown.length) f.push({ t: `${res.unknown.length} alarmed object${res.unknown.length === 1 ? "" : "s"} not in the topology`, x: res.unknown.join(", "), ref: "Add them to the topology to place them under a root", tone: "amber" });
    return f;
  }
  function render(res, el) {
    const st = res.storms[0];
    el.append(TK.ui.tiles([
      { k: "Alarms read", v: TK.fmt(res.A.events.length), d: `${res.A.open} still open`, state: "info" },
      { k: "Storms", v: String(res.storms.length), d: `${res.minSize}+ alarms, ≤ ${res.gapS} s apart`, state: res.storms.length ? "warn" : "good" },
      { k: "Biggest storm", v: st ? `${TK.fmt(st.n)} alarms` : "none", d: st ? `one root, ${st.who}` : "", state: st ? "bad" : "good" },
      { k: "Tickets last storm", v: Number.isFinite(res.tickets) ? TK.fmt(res.tickets) : "–", d: Number.isFinite(res.tickets) ? "opened, where one was enough" : "add a ticket export to count them", state: "warn" },
    ]));
    if (!st) { el.appendChild(TK.ui.findings([{ t: "No storm in this export", x: `No run of ${res.minSize} alarms with at most ${res.gapS} s between them.`, tone: "green" }])); return; }
    const tr = treeSvg(st); el.appendChild(TK.ui.card(`Storm of ${TK.fmtTime(st.from, { sec: true })} and its root`, tr, { svg: tr, png: "Storm_Tree", src: `${st.n} alarms, one root` }));
    el.appendChild(TK.ui.findings(findings(res)));
    const fm = firstMinutes(st); el.appendChild(TK.ui.card("The first minutes, alarms per 10 seconds", fm, { svg: fm, png: "First_Minutes_Timeline", src: "red = the bin holding the root alarm" }));
    el.appendChild(TK.ui.card("Children linked to the root", TK.ui.table(["Raised (UTC)", "Object", "Severity", "Alarm text (verbatim)", "Seconds after root"], st.behind.map((e) => [TK.fmtTime(e.raise, { sec: true }), e.obj, e.sev, e.name, Math.round((e.raise - st.t0) / SEC)]), { max: 20 })));
  }

  TK.tool({
    code: "CO-13", name: "Root Alarm Finder", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Groups an alarm flood into storms and names the one shared router, host or route behind each, with the alarm that came first and every alarm that followed from it.",
    intro: "Load your alarm history and a table of the core: each function with its host, router, DNS and signalling route. Alarms raised close together form a storm. The resource that most of them share, and that spoke up first, is the root.",
    /* page text */
    who: "For core NOC shifts and the people who review major incidents.",
    seo: "Load an alarm export and your core topology to see the one router, host or route behind an alarm storm, the first alarm and the alarms that followed.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["It is as good as the topology. A dependency that is not in the table cannot be found.", "If the failed resource raised no alarm, it is still named from the topology, and the report says that it was silent.", "Clocks matter: a node whose clock is wrong can seem to alarm first.", "Two faults in the same minutes make one storm. Alarms not behind the root are kept apart so that a second fault can be seen."],
    sources: [["3GPP TS 32.111-2", "https://www.3gpp.org/dynareport/32111-2.htm", "fields of an alarm: object, severity, raise and clear time"], ["ITU-T X.733", "https://www.itu.int/rec/T-REC-X.733", "severity levels and correlated alarms"]],
    verdict: (r) => { const s = r.storms[0], n = r.storms.length; if (!s) return `No storm: nowhere in <b>${TK.fmt(r.A.events.length)}</b> alarms do ${r.minSize} or more follow each other within ${r.gapS} seconds.`; return `<b>${TK.fmt(s.n)} alarms</b> in ${TK.fmtDur(s.to - s.from)} have one root: <b>${s.title}</b>.${s.rootEv && Number.isFinite(s.lead) ? ` It was ${when(s)}` : ""}${s.resource ? `${s.rootEv && Number.isFinite(s.lead) ? ", and" : ""} ${TK.fmt(s.behind.length)} of the others sit on functions behind it.` : s.rootEv ? " No topology was loaded, so this is only the earliest alarm." : ""}${n > 1 ? ` ${n - 1} smaller storm${n === 2 ? "" : "s"} follow${n === 2 ? "s" : ""} below.` : ""}`; },
    facts: (r) => { const s = r.storms[0]; return { alarms: r.A.events.length, storms: r.storms.length, size: s ? s.n : 0, seconds: s ? (s.to - s.from) / SEC : 0, root: s ? s.who : "", root_alarm: s && s.rootEv ? s.rootEv.name : "silent", behind: s ? s.behind.length : 0, apart: s ? s.outside.length : 0, lead_s: s && Number.isFinite(s.lead) ? s.lead : -1, top_child: s && s.groups[0] ? s.groups[0].n : 0, unknown: r.unknown.slice().sort().join(" "), tickets: r.tickets }; },
    /* end page text */
    inputs: [
      { id: "alarms", name: "Alarm history", get: "OSS fault export · ENM · U2020/MAE · NetAct · UME", fmt: "CSV or XLSX: raise time, clear time, managed object, severity, alarm text", accept: ".csv,.xlsx,.zip,.txt" },
      { id: "topo", name: "Core topology", get: "Inventory or maintained diagram", fmt: "CSV: function, host, router, DNS, signalling route", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "tickets", name: "Tickets from a past storm", get: "ITSM export (ServiceNow, Remedy or similar)", fmt: "CSV, one row per ticket", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "gap", name: "Gap that splits storms", get: "Your NOC practice", fmt: "Seconds between alarms of one storm", field: { type: "number", value: 30, unit: "s", step: 5, min: 1, sample: true } },
      { id: "min", name: "Smallest storm", get: "Your NOC practice", fmt: "Alarms needed to call it a storm", field: { type: "number", value: 20, unit: "alarms", step: 1, min: 3, sample: true } },
    ],
    steps: ["Integrity check", "Time to UTC", "Alarm text kept verbatim", "Objects on topology", "Storms grouped", "Unknown objects listed"],
    miss: "Without a topology the earliest alarm of each storm is shown and no shared resource is named. An alarmed object that is missing from the topology is listed and stays in the count.",
    sample, run, render,
    deliver: [
      { name: "Storm_Root_Report", fmt: ["pdf"], desc: "The root, the shared resource, the first minutes and the child alarms by object.", make: async (res, f) => { const st = res.storms[0]; if (!st) throw new Error("No storm in the files"); return TK.makeDoc({ title: "Storm root report", subtitle: `${TK.fmt(st.n)} alarms from ${TK.fmtTime(st.from, { sec: true })}`, meta: TK.reportMeta(TK.S.ctx), blocks: [{ callout: { text: `Root: ${st.title}. ${st.rootEv ? `It was ${when(st)}, at ${TK.fmtTime(st.rootEv.raise, { sec: true })}. ` : ""}Shared resource: ${st.resource || "not on the topology"}.`, tone: "red" } }, { svg: treeSvg(st), caption: "Storm collapsed onto its root" }, { svg: firstMinutes(st), caption: "Alarms per 10 seconds; red bin holds the root" }, { h: "Children by object and alarm" }, { table: { headers: ["Object · alarm", "Count", "First raised (UTC)"], rows: st.groups.map((g) => [g.k, g.n, TK.fmtTime(g.first, { sec: true })]) } }, { h: "Not behind the root" }, { table: { headers: ["Raised (UTC)", "Object", "Alarm"], rows: st.outside.map((e) => [TK.fmtTime(e.raise, { sec: true }), e.obj, e.name]) } }, { h: "Method" }, { bullets: [`A storm is a run of ${res.minSize} or more alarms with at most ${res.gapS} s between them.`, "The resource behind most of the storm's alarms is found on your topology. If several cover nearly the same alarms, the one that raised an alarm first is taken. Its earliest alarm is the root.", "Alarms not behind it stay separate; unknown objects are listed."] }] }, f); } },
      { name: "Linked_Children", fmt: ["csv"], desc: "One row per alarm of every storm with its root and the seconds between them.", make: async (res) => TK.csv.stringify(["storm_start_utc", "root_alarm_id_or_object", "root_alarm", "child_raised_utc", "child_object", "child_severity", "child_alarm", "seconds_after_root", "behind_root"], res.storms.flatMap((st) => st.s.events.filter((e) => e !== st.rootEv).map((e) => [TK.fmtTime(st.from, { sec: true }), st.who, st.rootEv ? st.rootEv.name : "no alarm from it", TK.fmtTime(e.raise, { sec: true }), e.obj, e.sev, e.name, Math.round((e.raise - st.t0) / SEC), st.behind.includes(e) ? "yes" : "no"]))) },
      { name: "First_Minutes_Timeline", fmt: ["png"], desc: "Alarms per 10 seconds from the start of the storm, as a picture.", make: async (res) => { const st = res.storms[0]; if (!st) throw new Error("No storm in the files"); return (await TK.svgRaster(firstMinutes(st), "png")).bytes; } },
    ],
    money: { terms: [{ id: "a", label: "Storms per month" }, { id: "b", label: "Tickets avoided per storm", auto: (res) => (Number.isFinite(res.tickets) ? res.tickets - 1 : NaN) }, { id: "c", label: "Triage cost per ticket" }, { id: "d", label: "Outage minutes cut" }, { id: "e", label: "Cost per minute" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Value per month", note: "Tickets avoided are the tickets in your export less one. The other figures are yours." },
    tech: ["Open one ticket on the shared resource while the storm is still running.", "Close the child alarms in one go with the list that ties each to the root.", "Review a past storm and count the tickets that one root should have needed."],
  });
})();
