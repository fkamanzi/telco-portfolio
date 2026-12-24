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
/* CO-12 Cloud Platform Watch */
(function () {
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  const N0 = Date.UTC(2026, 9, 11, 0, 0), N1 = N0 + 6 * HOUR;          // last night 00:00 to 06:00 UTC
  const PODS = [["smf-a-7c9d4f-k2x9p", "worker-01", "SMF set A"], ["smf-a-7c9d4f-r8w2c", "worker-02", "SMF set A"], ["smf-b-5f7c9b-x8k2p", "worker-07", "SMF set B"], ["smf-b-5f7c9b-q7m3n", "worker-07", "SMF set B"], ["smf-b-5f7c9b-d4n6t", "worker-03", "SMF set B"], ["upf-1-0", "worker-05", "UPF-1"], ["upf-1-1", "worker-06", "UPF-1"], ["amf-1-84f6d1-m2j8s", "worker-02", "AMF-1"]];

  function sample() {
    const R = TK.rng(1212); const iso = (t) => new Date(t).toISOString();
    const ev = [];
    const add = (t, type, reason, kind, name, host, msg) => ev.push({ lastTimestamp: iso(t), type, reason, involvedObject: { kind, name, namespace: "core" }, source: { host }, message: msg });
    // last night's incident on worker-07
    add(N0 + 2 * HOUR + 14 * MIN, "Warning", "NodeHasInsufficientMemory", "Node", "worker-07", "worker-07", "Node worker-07 status is now: NodeHasInsufficientMemory");
    add(N0 + 2 * HOUR + 15 * MIN, "Warning", "EvictionThresholdMet", "Node", "worker-07", "worker-07", "Attempting to reclaim memory");
    add(N0 + 2 * HOUR + 16 * MIN, "Warning", "Evicted", "Pod", "smf-b-5f7c9b-x8k2p", "worker-07", "The node was low on resource: memory.");
    add(N0 + 2 * HOUR + 16 * MIN + 20000, "Warning", "Evicted", "Pod", "smf-b-5f7c9b-q7m3n", "worker-07", "The node was low on resource: memory.");
    add(N0 + 2 * HOUR + 17 * MIN, "Normal", "Scheduled", "Pod", "smf-b-5f7c9b-x8k2p", "worker-03", "Successfully assigned core/smf-b-5f7c9b-x8k2p to worker-03");
    add(N0 + 2 * HOUR + 17 * MIN + 30000, "Normal", "Scheduled", "Pod", "smf-b-5f7c9b-q7m3n", "worker-03", "Successfully assigned core/smf-b-5f7c9b-q7m3n to worker-03");
    add(N0 + 2 * HOUR + 31 * MIN, "Normal", "NodeHasSufficientMemory", "Node", "worker-07", "worker-07", "Node worker-07 status is now: NodeHasSufficientMemory");
    // the week before: repeat pressure on worker-07, restarts on worker-02
    for (const d of [2, 4, 6]) add(N0 - d * DAY + R.int(0, 20) * HOUR, "Warning", "NodeHasInsufficientMemory", "Node", "worker-07", "worker-07", "Node worker-07 status is now: NodeHasInsufficientMemory");
    for (const d of [1, 3, 5]) add(N0 - d * DAY + R.int(0, 20) * HOUR, "Warning", "BackOff", "Pod", "amf-1-84f6d1-m2j8s", "worker-02", "Back-off restarting failed container");
    add(N0 - 3 * DAY + 9 * HOUR, "Warning", "NodeNotReady", "Node", "worker-06", "worker-06", "Node worker-06 status is now: NodeNotReady");
    ev.sort((a, b) => a.lastTimestamp.localeCompare(b.lastTimestamp));
    // host metrics per minute
    const met = ["time,host,mem_used_pct,cpu_steal_pct"];
    for (let t = N0; t < N1; t += MIN) for (const h of ["worker-01", "worker-02", "worker-03", "worker-05", "worker-06", "worker-07"]) {
      let m = 62 + R() * 4, s = 0.4 + R() * 0.5;
      if (h === "worker-07") m = t < N0 + 2 * HOUR ? 78 + ((t - N0) / (2 * HOUR)) * 13 + R() : t < N0 + 2 * HOUR + 17 * MIN ? 93 + R() * 2 : 58 + R() * 3;
      if (h === "worker-03" && t >= N0 + 2 * HOUR + 17 * MIN) m = 74 + R() * 3;
      met.push([iso(t).replace(".000Z", "Z"), h, m.toFixed(1), s.toFixed(2)].join(","));
    }
    // NF KPIs per minute
    const kpi = ["time,nf,kpi,value"];
    for (let t = N0; t < N1; t += MIN) {
      const b = t >= N0 + 2 * HOUR + 17 * MIN && t < N0 + 2 * HOUR + 26 * MIN ? 96.0 + R() * 0.6 : 98.9 + R() * 0.15;
      const a = t >= N0 + 4 * HOUR + 40 * MIN && t < N0 + 4 * HOUR + 52 * MIN ? 97.2 + R() * 0.5 : 98.9 + R() * 0.15;
      kpi.push([iso(t), "SMF set A", "PDU session success %", a.toFixed(2)].join(","), [iso(t), "SMF set B", "PDU session success %", b.toFixed(2)].join(","), [iso(t), "UPF-1", "Throughput Gbps", (41 + 6 * Math.sin((t - N0) / (2 * HOUR)) + R()).toFixed(2)].join(","));
    }
    const inv = ["pod,host,network_function", ...PODS.map((p) => p.join(",")), "mystery-sidecar-0,worker-05,"].join("\n");
    return { events: [{ name: "k8s_events_core_ns.json", data: JSON.stringify({ kind: "List", apiVersion: "v1", items: ev }, null, 1) }], metrics: [{ name: "host_metrics_1min.csv", data: met.join("\n") }], inv: [{ name: "pod_inventory_labels.csv", data: inv }], kpi: [{ name: "nf_kpis_1min.csv", data: kpi.join("\n") }] };
  }

  async function tables(files) { const o = []; for (const f of files || []) for (const t of await f.sheets()) o.push({ f, t }); return o; }
  const PRESS = /insufficient|pressure|evictionthreshold|notready|oom|diskpressure|pidpressure|hosterror|unreachable/i, POD = /evict|oomkill|backoff|killing|crashloop|unhealthy|failed/i;

  const isPress = (r) => PRESS.test(r) && !/hasno|hassufficient/i.test(r), isEvict = (r) => /evict/i.test(r) && !/threshold/i.test(r);   // a node reporting NO pressure is good news; a threshold is not yet an eviction

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const dip = o.dip > 0 ? o.dip : 1.5, win = o.win > 0 ? o.win : 10;
    if (!(F.kpi || []).length) ctx.fail("NF KPIs are needed: the verdict starts from a dip in a network function's KPI.", [{ what: "NF KPIs", how: "From the core element managers, per minute or 5-minute, for the same days as the platform events." }]);
    if (!(F.events || []).length && !(F.metrics || []).length) ctx.fail("Platform events or host metrics are needed to tell the platform from the application.", [{ what: "Platform events", how: "Kubernetes or OpenStack event export (JSON or CSV) with timestamps, for the same days." }]);
    ctx.step(0, "run");
    // events
    const events = [];
    for (const f of await TK.core.expand(ctx, F.events)) {
      let n0 = events.length;
      if (f.kind === "json") { const j = JSON.parse(f.text()); const items = Array.isArray(j) ? j : j.items || j.events || []; for (const e of items) { const t = TK.parseTime(e.lastTimestamp || e.eventTime || e.firstTimestamp || e.timestamp || e.time || (e.metadata && e.metadata.creationTimestamp)); if (!Number.isFinite(t)) continue; const io = e.involvedObject || e.regarding || {}; events.push({ t, type: e.type || "", reason: e.reason || "", kind: io.kind || "", name: io.name || "", host: (e.source && e.source.host) || e.reportingInstance || e.host || "", msg: e.message || e.note || "" }); } }
      else { const tb = await f.table(); const ti = tb.idx([/time|timestamp/i]), ri = tb.idx([/reason|event/i]), ni = tb.idx([/object|name|pod|instance|vm/i], { not: [ri] }), hi = tb.idx([/host|node|hypervisor/i], { not: [ni] }), mi = tb.idx([/message|detail/i]), yi = tb.idx([/^type$/i]); tb.rows.forEach((r) => { const t = TK.parseTime(r[ti]); if (Number.isFinite(t)) events.push({ t, type: yi >= 0 ? r[yi] : "", reason: String(r[ri] || ""), kind: "", name: ni >= 0 ? String(r[ni]) : "", host: hi >= 0 ? String(r[hi]) : "", msg: mi >= 0 ? String(r[mi]) : "" }); }); }
      ctx.log(`${f.name}: ${events.length - n0} platform events`);
    }
    // inventory
    const pod2nf = new Map(), pod2host = new Map(); const unl = [];
    for (const { t } of await tables(F.inv)) { const pi = t.idx([/^(pod|vm|instance|name)$/i, /pod|vm/i]), hi = t.idx([/host|node/i]), ni = t.idx([/network[ _]?function|nf|function|app|label/i], { not: [pi] }); t.rows.forEach((r) => { const p = String(r[pi]).trim(); if (hi >= 0) pod2host.set(p, String(r[hi]).trim()); if (ni >= 0 && String(r[ni]).trim()) pod2nf.set(p, String(r[ni]).trim()); else unl.push(p); }); }
    // pod moves from events (Scheduled to another host)
    events.filter((e) => /scheduled/i.test(e.reason)).forEach((e) => { const m = /to\s+([\w.-]+)\s*$/.exec(e.msg); if (m) e.host = m[1]; });
    // metrics
    const mrows = [];
    for (const { f, t } of await tables(await TK.core.expand(ctx, F.metrics))) { const ti = t.idx([/time/i]), hi = t.idx([/host|node|instance/i]), mi = t.idx([/mem/i]), si = t.idx([/steal/i]); t.rows.forEach((r) => { const tm = TK.parseTime(r[ti]); if (Number.isFinite(tm)) mrows.push({ t: tm, host: String(r[hi]), mem: mi >= 0 ? TK.num(r[mi]) : NaN, steal: si >= 0 ? TK.num(r[si]) : NaN }); }); ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} host metric rows`); }
    // KPIs
    const kser = new Map();
    for (const { f, t } of await tables(await TK.core.expand(ctx, F.kpi))) { const ti = t.idx([/time/i]), ni = t.idx([/^(nf|function|network[ _]?function|ne|node)$/i, /nf|function|node/i]), ki = t.idx([/^(kpi|metric|indicator|name)$/i, /kpi|metric/i], { not: [ni] }), vi = t.idx([/^value$/i, /value/i]); if (ti < 0 || ni < 0 || vi < 0) { ctx.log(`${f.name}: needs time, function and value columns; skipped`, "w"); continue; } t.rows.forEach((r) => { const tm = TK.parseTime(r[ti]); if (!Number.isFinite(tm)) return; const k = `${r[ni]}|${ki >= 0 ? r[ki] : "KPI"}`; if (!kser.has(k)) kser.set(k, []); kser.get(k).push({ t: tm, v: TK.num(r[vi]) }); }); ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} KPI values`); }
    
    events.sort((a, b) => a.t - b.t);
    ctx.step(0, "ok", `${events.length} events · ${TK.fmt(mrows.length)} host metric rows · ${kser.size} KPI series`);
    const tz = TK.time.stats; ctx.step(1, "ok", `${TK.fmt(tz.withZone)} times with a zone, ${TK.fmt(tz.noZone)} without (read as ${TK.fmtOffset(TK.time.defaultOffset)}) · one UTC clock`);
    const nfs = TK.uniq(Array.from(pod2nf.values()));
    ctx.step(2, unl.length ? "warn" : "ok", `${pod2nf.size} pods tied to ${nfs.length} functions${unl.length ? ` · ${unl.length} without a label` : ""}`);
    // events per host
    events.forEach((e) => { if (!e.host && pod2host.has(e.name)) e.host = pod2host.get(e.name); e.platform = isPress(e.reason) || POD.test(e.reason); e.nf = pod2nf.get(e.name) || ""; });
    const hosts = TK.uniq(events.map((e) => e.host).concat(mrows.map((m) => m.host))).filter(Boolean);
    ctx.step(3, "ok", `${events.filter((e) => e.platform).length} platform events on ${TK.uniq(events.filter((e) => e.platform).map((e) => e.host)).length} host(s)`);
    // dips and verdicts
    const incidents = [];
    const rateLike = (k) => /success|rate|ratio|%|availab|accessib|retain/i.test(k);
    const vol = Array.from(kser.keys()).filter((k) => !rateLike(k)); if (vol.length) ctx.log(`${vol.map((k) => k.replace("|", " · ")).join(", ")}: volume KPI(s), shown as context; incidents open on success and availability KPIs`);
    for (const [k, ser] of kser) {
      const [nf, kpi] = k.split("|"); ser.sort((a, b) => a.t - b.t); let open = null; if (!rateLike(k)) continue;
      // baseline: the median of the hour before, without the minutes that belong to a dip; at least 6 values are needed
      const calm = []; let j = 0;
      for (const p of ser) {
        if (!Number.isFinite(p.v)) continue;
        if (!open) while (j < calm.length && calm[j].t < p.t - HOUR) j++;
        const before = open ? null : calm.length - j >= 6 ? calm.slice(j) : calm.slice(-12), base = open ? open.base : before.length >= 6 ? TK.median(before.map((q) => q.v)) : NaN, rel = base ? (100 * (base - p.v)) / base : 0;
        if (rel >= dip && !open) open = { nf, kpi, start: p.t, base, min: p.v, pts: [] };
        if (!open) { calm.push(p); continue; }
        open.pts.push(p); open.min = Math.min(open.min, p.v);
        if (rel < dip / 2) { open.end = p.t; incidents.push(open); open = null; calm.push(p); }
      }
      if (open) { open.end = ser[ser.length - 1].t; incidents.push(open); }
    }
    for (const inc of incidents) {
      const hostsOf = TK.uniq(Array.from(pod2nf.entries()).filter(([, n]) => n === inc.nf).map(([p]) => pod2host.get(p)).filter(Boolean));
      const evs = events.filter((e) => e.platform && e.t >= inc.start - win * MIN && e.t <= inc.start + MIN && (hostsOf.includes(e.host) || e.nf === inc.nf));
      const mem = mrows.filter((m) => hostsOf.includes(m.host) && m.t >= inc.start - win * MIN && m.t <= inc.start).sort((a, b) => b.mem - a.mem)[0];
      const peers = Array.from(kser.keys()).filter((k) => !k.startsWith(inc.nf + "|")).map((k) => { const s = kser.get(k).filter((p) => p.t >= inc.start && p.t <= inc.end); const b = kser.get(k).filter((p) => p.t < inc.start && p.t >= inc.start - HOUR); const mb = TK.median(b.map((p) => p.v)), ms = TK.mean(s.map((p) => p.v)); return { k, rel: mb ? (100 * (mb - ms)) / mb : NaN }; });
      inc.hosts = hostsOf; inc.events = evs; inc.mem = mem; inc.peers = peers;
      inc.verdict = evs.length ? "Platform" : "Application";
      inc.why = evs.length ? `${evs[0].reason} on ${evs[0].host} at ${TK.fmtTime(evs[0].t, { timeOnly: true })} UTC${evs.length > 1 ? `, then ${evs.slice(1).map((e) => `${e.reason}${e.kind === "Pod" || /evict/i.test(e.reason) ? " " + e.name : ""}`).slice(0, 3).join(", ")}` : ""}; the dip starts ${Math.round((inc.start - evs[0].t) / MIN)} minutes later` : `No platform event on ${hostsOf.join(", ") || "its hosts"} in the ${win} minutes before the dip${mem ? `, and host memory was at most ${TK.fmt(mem.mem, 0)} %` : ""}`;
    }
    incidents.sort((a, b) => a.start - b.start);
    ctx.step(4, "ok", `${incidents.length} KPI dip(s) of ${dip} % or more · ${incidents.filter((i) => i.verdict === "Platform").length} platform, ${incidents.filter((i) => i.verdict === "Application").length} application`);
    ctx.step(5, unl.length ? "warn" : "ok", unl.length ? `Unlabelled: ${unl.join(", ")} · name them in the inventory` : "Every pod labelled");
    // host risk over the whole export
    const risk = hosts.map((h) => { const es = events.filter((e) => e.host === h && e.platform); return { host: h, pressure: es.filter((e) => isPress(e.reason) && !/notready/i.test(e.reason)).length, evict: es.filter((e) => isEvict(e.reason)).length, restarts: es.filter((e) => /backoff|crashloop|oomkill|killing/i.test(e.reason)).length, notready: es.filter((e) => /notready/i.test(e.reason)).length, nfs: TK.uniq(Array.from(pod2host.entries()).filter(([, x]) => x === h).map(([p]) => pod2nf.get(p)).filter(Boolean)) }; }).map((r) => Object.assign(r, { score: r.pressure * 2 + r.evict * 2 + r.restarts + r.notready * 3 })).sort((a, b) => b.score - a.score);
    return { incidents, events, mrows, kser, risk, unl, dip, win, hosts };
  }

  function tl(res, inc) {
    const evs = inc.events.map((e) => ({ time: TK.fmtTime(e.t, { sec: true, timeOnly: true }), sub: "platform", title: `${e.host} · ${e.reason}`, detail: e.kind === "Pod" || /evict/i.test(e.reason) ? e.name : e.msg, color: "var(--amber)" }));
    const dip = { time: TK.fmtTime(inc.start, { sec: true, timeOnly: true }), sub: "NF KPI", title: `${inc.kpi} dips · ${inc.nf}`, detail: `from ${TK.fmt(inc.base, 2)} down to ${TK.fmt(inc.min, 2)} for ${Math.round((inc.end - inc.start) / MIN)} min`, color: "var(--red)", first: inc.verdict === "Application" };
    const peers = inc.peers.filter((p) => Number.isFinite(p.rel) && Math.abs(p.rel) < res.dip / 2).slice(0, 2).map((p) => ({ time: TK.fmtTime(inc.start, { sec: true, timeOnly: true }), sub: "NF KPI", title: `${p.k.replace("|", " · ")} flat`, detail: "another function at the same time", color: "var(--green)" }));
    if (evs[0]) evs[0].first = true;
    return TK.viz.timeline(evs.concat([dip], peers), { w: 760 });
  }
  function kpiSvg(res, inc) {
    const from = inc.start - 45 * MIN, to = inc.end + 30 * MIN;
    const ks = [inc.nf + "|" + inc.kpi].concat(Array.from(res.kser.keys()).filter((k) => !k.startsWith(inc.nf + "|")).slice(0, 2));
    const grid = []; for (let t = Math.floor(from / MIN) * MIN; t <= to; t += MIN) grid.push(t);
    const series = ks.map((k, i) => { const m = new Map(res.kser.get(k).map((p) => [Math.floor(p.t / MIN) * MIN, p.v])); const b = TK.median(res.kser.get(k).filter((p) => p.t < inc.start && p.t >= inc.start - HOUR).map((p) => p.v)); return { name: k.replace("|", " · "), values: grid.map((t) => (m.has(t) ? (100 * m.get(t)) / b : NaN)), color: i ? (i === 1 ? "var(--teal)" : "var(--navy)") : "var(--red)" }; });
    const marks = inc.events.slice(0, 4).map((e, j) => ({ i: grid.findIndex((t) => t >= Math.floor(e.t / MIN) * MIN), v: 100, label: j ? "" : "platform events", color: "var(--amber)" })).filter((m) => m.i >= 0);
    return TK.viz.line(series, grid.map((t) => TK.fmtTime(t, { timeOnly: true })), { ylabel: "KPI as % of its own baseline", marks, legend: true, h: 270 });
  }
  function riskSvg(res) { return TK.viz.bars(res.risk.slice(0, 6).map((r, i) => ({ label: r.host, sub: `${r.nfs.join(", ") || "no labelled function"}`, value: Math.max(0.2, r.score), text: `${r.pressure} pressure · ${r.evict} evictions · ${r.restarts} restarts · ${r.notready} not ready`, color: r.score >= 6 ? "var(--red)" : r.score ? "var(--amber)" : "var(--teal)", focus: i === 0 && r.score > 0 })), { lw: 220, vw: 340 }); }
  function findings(res) {
    return res.incidents.map((i) => ({ t: `${TK.fmtTime(i.start)} · ${i.nf}, ${i.kpi} dips: ${i.verdict.toLowerCase()} fault`, x: i.why + ".", ref: i.verdict === "Platform" ? "Start with host memory and pod limits on the platform" : "Start with the network function: the platform was quiet", tone: i.verdict === "Platform" ? "amber" : "red" })).concat(res.unl.length ? [{ t: `${res.unl.length} pod${res.unl.length === 1 ? "" : "s"} without a function label`, x: res.unl.join(", ") + ". Add the function in the inventory to include it.", tone: "amber" }] : []);
  }
  function render(res, el) {
    const plat = res.incidents.filter((i) => i.verdict === "Platform");
    el.append(TK.ui.tiles([
      { k: "KPI dips", v: String(res.incidents.length), d: `of ${res.dip} % or more against the last hour`, state: res.incidents.length ? "warn" : "good" },
      { k: "Platform faults", v: String(plat.length), d: plat.map((i) => i.events[0].host).join(", ") || "none", state: plat.length ? "bad" : "good" },
      { k: "Application faults", v: String(res.incidents.length - plat.length), d: res.incidents.filter((i) => i.verdict === "Application").map((i) => i.nf).join(", ") || "none", state: res.incidents.length - plat.length ? "bad" : "good" },
      { k: "Riskiest host", v: res.risk[0] ? res.risk[0].host : "–", d: res.risk[0] ? `${res.risk[0].pressure} pressure events, ${res.risk[0].evict} evictions` : "", state: "warn" },
    ]));
    const box = TK.h("div");
    const sel = TK.h("select", { id: "isel", style: { border: "1px solid var(--line)", borderRadius: "8px", padding: "6px 8px", background: "var(--surface)" }, onchange: (e) => draw(Number(e.target.value)) }, res.incidents.map((i, k) => TK.h("option", { value: k }, `${TK.fmtTime(i.start, { timeOnly: true })} UTC · ${i.nf} · ${i.verdict.toLowerCase()}`)));
    const draw = (k) => { box.innerHTML = ""; const i = res.incidents[k]; if (!i) return; const t = tl(res, i); box.appendChild(TK.ui.card(`Incident ${TK.fmtTime(i.start)}: ${i.verdict.toLowerCase()} fault`, t, { svg: t, png: "Event_KPI_Timeline", src: "one UTC clock · red ring = where to start" })); const s = kpiSvg(res, i); box.appendChild(TK.ui.card("KPIs around it", s, { svg: s, png: "KPI_Around_Incident", src: "each KPI as % of its own previous hour" })); };
    el.append(TK.h("div.actions", { style: { marginTop: "0", marginBottom: "12px" } }, TK.h("label.setting", { for: "isel" }, "Incident"), sel), box); if (res.incidents.length) draw(0); else el.lastElementChild.previousElementSibling.hidden = true;
    el.appendChild(TK.ui.findings(findings(res)));
    const rs = riskSvg(res); el.appendChild(TK.ui.card("Hosts with repeated trouble", rs, { svg: rs, png: "Host_Risk", src: "whole period of the event file" }));
  }

  TK.tool({
    code: "CO-12", name: "Cloud Platform Watch", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Takes each dip in a network function's KPI and checks what the hosts under its pods were doing just before, so the ticket goes to the platform team or to the vendor of the function.",
    intro: "Load the platform events, the pod inventory with its function labels and the KPIs of the functions for the same hours. Everything is put on one UTC clock. A dip that follows an event on its own hosts is a platform fault; otherwise it stays with the function.",
    /* page text */
    who: "For telco cloud operations and core teams who share one platform.",
    seo: "Put Kubernetes or OpenStack events and network function KPIs on one clock, and see for each KPI dip whether the platform or the application caused it.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["It works on success and availability KPIs. Volumes such as throughput are drawn beside them but never open an incident.", "An event before a dip on the same host is strong evidence and not proof. Read the timeline before you send the ticket.", "Faults that leave no event, such as a slow disk or a busy neighbour, show as application faults. Check host metrics in that case.", "The hour before a dip is its baseline, and at least six values are needed in it."],
    sources: [["Kubernetes: node-pressure eviction", "https://kubernetes.io/docs/concepts/scheduling-eviction/node-pressure-eviction/", "why pods are evicted and which conditions a node reports"]],
    verdict: (r) => { const n = r.incidents.length, p = r.incidents.filter((i) => i.verdict === "Platform"), a = r.incidents.filter((i) => i.verdict !== "Platform"), tm = (t) => TK.fmtTime(t, { timeOnly: true }) + " UTC", rk = r.risk[0]; if (!n) return `No success or availability KPI fell by ${r.dip} % or more against its hour before${rk && rk.score ? `. ${rk.host} had the most platform trouble, with ${rk.pressure} pressure events` : ""}.`; const say = (i) => (i.verdict === "Platform" ? `<b>${i.nf}</b> dipped at ${tm(i.start)}, ${Math.round((i.start - i.events[0].t) / MIN)} minutes after ${i.events[0].reason} on ${i.events[0].host}: a <b>platform fault</b>.` : `<b>${i.nf}</b> dipped at ${tm(i.start)} on quiet hosts: an <b>application fault</b>.`); return `${n === 1 ? "One dip" : `${n} dips`} found. ${[p[0], a[0]].filter(Boolean).sort((x, y) => x.start - y.start).map(say).join(" ")}${n > 2 ? ` In all, ${p.length} on the platform and ${a.length} in the application.` : ""}`; },
    facts: (r) => { const i = r.incidents[0], k = r.risk[0]; return { events: r.events.length, platform_events: r.events.filter((e) => e.platform).length, dips: r.incidents.map((x) => `${x.nf}@${TK.fmtTime(x.start, { timeOnly: true })}=${x.verdict}`).join(", "), first_base: i ? i.base : -1, first_low: i ? i.min : -1, first_minutes: i ? (i.end - i.start) / MIN : -1, first_events: i ? i.events.map((e) => e.reason).join(" ") : "", riskiest: k.host, pressure: k.pressure, evictions: k.evict, no_label: r.unl.slice().sort().join(" ") }; },
    /* end page text */
    inputs: [
      { id: "events", name: "Platform events", get: "Kubernetes or OpenStack · event export", fmt: "JSON as exported by the platform, or CSV: time, reason, object, host, message", accept: ".json,.csv,.xlsx,.zip,.txt" },
      { id: "metrics", name: "Host and pod metrics", get: "Prometheus or monitoring stack", fmt: "CSV per minute: time, host, memory %, CPU steal %", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "inv", name: "Inventory with labels", get: "Platform inventory", fmt: "CSV: pod or VM, host, network function", accept: ".csv,.xlsx,.txt" },
      { id: "kpi", name: "NF KPIs", get: "Core element managers", fmt: "CSV per minute or 5 minutes: time, function, KPI, value", accept: ".csv,.xlsx,.zip,.txt" },
      { id: "dip", name: "KPI dip that opens an incident", get: "Your incident policy", fmt: "Drop against the KPI's own previous hour", field: { type: "number", value: 1.5, unit: "%", step: 0.5, min: 0.1, sample: true } },
      { id: "win", name: "Look-back for platform events", get: "Your incident practice", fmt: "Minutes before the dip searched for events", field: { type: "number", value: 10, unit: "min", step: 1, min: 1, sample: true } },
    ],
    steps: ["Integrity check", "Time to UTC", "Pods tied to functions", "Events per host", "Matched to KPIs", "Unlabelled listed"],
    miss: "Events, inventory and KPIs are needed; host metrics are a help. A pod without a function label is listed for you to name, and its events are not tied to any function.",
    sample, run, render,
    deliver: [
      { name: "Event_KPI_Timeline", fmt: ["html", "png"], desc: "Events and KPIs of each incident on one clock, with the curves around it.", make: async (res, f) => { const i = res.incidents[0]; if (!i) throw new Error("No incident in the files"); if (f === "png") return (await TK.svgRaster(tl(res, i), "png")).bytes; return TK.htmlReport({ title: "Event-to-KPI timeline", subtitle: `${res.incidents.length} incident(s)`, meta: TK.reportMeta(TK.S.ctx), blocks: res.incidents.flatMap((x) => [{ h: `${TK.fmtTime(x.start)} · ${x.nf} · ${x.verdict} fault` }, { svg: tl(res, x), caption: x.why }, { svg: kpiSvg(res, x), caption: "KPIs as % of their own previous hour" }]) }); } },
      { name: "Layer_Verdict", fmt: ["pdf"], desc: "Platform or application for each dip, with the events that support it.", make: async (res, f) => TK.makeDoc({ title: "Platform or application: verdicts", subtitle: "Each KPI dip checked against the platform events on its hosts", meta: TK.reportMeta(TK.S.ctx, [["Dip threshold", `${res.dip} %`], ["Look-back", `${res.win} min`]]), blocks: res.incidents.flatMap((i) => [{ h: `${TK.fmtTime(i.start)} · ${i.nf}` }, { callout: { text: `${i.verdict} fault. ${i.why}.`, tone: i.verdict === "Platform" ? "amber" : "red" } }, { svg: tl(res, i), caption: "Timeline, UTC" }, { table: { headers: ["Time (UTC)", "Host", "Event", "Object"], rows: i.events.map((e) => [TK.fmtTime(e.t, { sec: true }), e.host, e.reason, e.name]) } }]).concat([{ h: "Method" }, { bullets: [`A dip opens when a KPI falls ${res.dip} % below the median of its previous hour, and closes when it is back within half of that.`, `Platform events on the hosts running the function's pods in the ${res.win} minutes before the dip make it a platform fault; otherwise it stays with the application.`, "Pods without a function label are listed, never assigned."] }]) }, f) },
      { name: "Host_Risk_Weekly", fmt: ["xlsx"], desc: "Pressure, evictions, restarts and not-ready events per host, with a score.", make: async (res) => TK.xlsx.write([{ name: "Host risk", headers: ["Host", "Functions on it", "Memory pressure events", "Evictions", "Restarts", "Not ready", "Risk score"], rows: res.risk.map((r) => [r.host, r.nfs.join(", "), r.pressure, r.evict, r.restarts, r.notready, r.score]) }, { name: "Platform events", headers: ["Time (UTC)", "Host", "Reason", "Object", "Message"], rows: res.events.filter((e) => e.platform).map((e) => [TK.fmtTime(e.t, { sec: true }), e.host, e.reason, e.name, e.msg]) }, { name: "Score", headers: ["Item", "Weight"], rows: [["Memory or node pressure", 2], ["Pod eviction", 2], ["Restart or back-off", 1], ["Node not ready", 3]] }], { title: "Host risk weekly" }) },
    ],
    money: { terms: [{ id: "a", label: "Minutes saved per incident" }, { id: "b", label: "Incidents per month" }, { id: "c", label: "Cost per outage minute" }, { id: "d", label: "Wrong-layer escalations avoided" }, { id: "e", label: "Cost per escalation" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Value per month", note: "All five figures are yours. The timeline gives the minutes for each incident." },
    tech: ["Decide in the first call whether the platform team or the function's vendor takes the incident.", "See which host keeps running out of memory, week after week.", "Show that two instances of a function behaved differently because their hosts did."],
  });
})();
