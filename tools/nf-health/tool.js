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
/* CO-04 NF Health */
(function () {
  const MIN = 60000, HOUR = 3600000, DAY = 86400000;
  const T1 = Date.UTC(2026, 9, 11, 9, 0), T0 = T1 - 6 * HOUR;       // sample window: 03:00 to 09:00 UTC
  const NFS = [["AMF-1", "AMF"], ["AMF-2", "AMF"], ["SMF-1", "SMF"], ["SMF-2", "SMF"], ["UPF-1", "UPF"], ["UDM-1", "UDM"], ["PCF-1", "PCF"], ["AUSF-1", "AUSF"]];
  const SIGNS = ["Registration", "Discovery failures", "HTTP/2 errors", "CPU", "Memory", "Restarts", "Licence used"];
  const iso = (t) => new Date(t).toISOString().replace(".000Z", "Z");

  function sample() {
    const R = TK.rng(404);
    const ramp = (t, a, b, from, to) => (t <= from ? a : t >= to ? b : a + ((b - a) * (t - from)) / (to - from));
    // NRF registration and discovery statistics, per minute
    const nrf = ["time,nf_name,nf_type,nf_instance_id,nrf_status,heartbeat_late,disc_req,disc_fail,active_sessions"];
    const base = { "AMF-1": 1210000, "AMF-2": 1150000, "SMF-1": 412000, "SMF-2": 396000, "UPF-1": 640000, "UDM-1": 2050000, "PCF-1": 805000, "AUSF-1": 0 };
    for (let t = T0; t < T1; t += MIN) {
      for (const [n, ty] of NFS) {
        const req = ty === "UPF" ? 0 : ty === "UDM" || ty === "AUSF" ? R.int(20, 40) : R.int(160, 220);
        let fr = 0.002 + R() * 0.0015;
        if (n === "SMF-2") fr = t < T1 - 75 * MIN ? fr : ramp(t, 0.004, 0.043, T1 - 75 * MIN, T1 - 12 * MIN) + R() * 0.004;
        const late = n === "AMF-2" && t === T1 - 200 * MIN ? 1 : 0;
        nrf.push([iso(t), n, ty, "9f1c" + TK.hash32(n).toString(16).slice(0, 4) + "-0b7e-4c1d-a1f0-" + TK.hash32(n + "x").toString(16).padStart(8, "0") + "aa01", "REGISTERED", late, req, Math.round(req * fr), base[n] ? Math.round(base[n] * (1 + 0.02 * Math.sin((t - T0) / (3 * HOUR))) + R.int(-800, 800)) : ""].join(","));
      }
    }
    // HTTP/2 responses per producer function, per status, every 5 minutes
    const http = ["time,nf,service,status,count"];
    const svc = { AMF: "namf-comm", SMF: "nsmf-pdusession", UPF: "", UDM: "nudm-sdm", PCF: "npcf-smpolicycontrol", AUSF: "nausf-auth" };
    for (let t = T0; t < T1; t += 5 * MIN) {
      for (const [n, ty] of NFS) {
        if (!svc[ty]) continue;
        const tot = R.int(9000, 12000);
        let e5 = 0.0006, e4 = 0.0008;
        if (n === "SMF-2") e5 = ramp(t, 0.0008, 0.024, T1 - 70 * MIN, T1 - 10 * MIN);
        const c503 = Math.round(tot * e5 * 0.7), c504 = Math.round(tot * e5 * 0.3), c404 = Math.round(tot * e4), c429 = n === "SMF-2" && t > T1 - 40 * MIN ? R.int(8, 20) : 0;
        const ok = tot - c503 - c504 - c404 - c429;
        [[201, Math.round(ok * 0.4)], [200, ok - Math.round(ok * 0.4)], [404, c404], [429, c429], [503, c503], [504, c504]].forEach(([st, c]) => { if (c > 0) http.push([iso(t), n, svc[ty], st, c].join(",")); });
      }
    }
    // pod metrics: Prometheus text export with timestamps, every 5 minutes
    const pods = [["amf-1-7c9d4f-k2x9p", 0.42, 0.66], ["amf-2-7c9d4f-r8w2c", 0.40, 0.63], ["smf-1-5f7c9b-d4n6t", 0.47, 0.71], ["smf-2-5f7c9b-x8k2p", 0.55, 0.74], ["smf-2-5f7c9b-q7m3n", 0.46, 0.69],
      ["upf-1-0", 0.58, 0.71], ["udm-1-6b8d2c-h5v7q", 0.38, 0.60], ["pcf-1-84f6d1-m2j8s", 0.35, 0.58], ["ausf-1-55c7e9-z9l4f", 0.22, 0.41]];
    const L = ["# TYPE container_memory_working_set_bytes gauge", "# TYPE container_cpu_usage_seconds_total counter", "# TYPE kube_pod_container_status_restarts_total counter", "# TYPE kube_pod_container_resource_limits gauge"];
    const cpuLim = 4, memLim = 8 * 1024 ** 3; const cpuAcc = {};
    for (const [p] of pods) {
      const c = p.split("-")[0];
      L.push(`kube_pod_container_resource_limits{namespace="core",pod="${p}",container="${c}",resource="cpu",unit="core"} ${cpuLim} ${T0}`);
      L.push(`kube_pod_container_resource_limits{namespace="core",pod="${p}",container="${c}",resource="memory",unit="byte"} ${memLim} ${T0}`);
      cpuAcc[p] = 1.5e6 + R.int(0, 5e5);
    }
    for (let t = T0; t <= T1; t += 5 * MIN) {
      for (const [p, cpu, mem] of pods) {
        const c = p.split("-")[0];
        let m = mem + 0.01 * Math.sin((t - T0) / HOUR) + R() * 0.006, u = cpu + 0.05 * Math.sin((t - T0) / (2 * HOUR)) + R() * 0.03;
        if (p === "smf-2-5f7c9b-x8k2p") { m = ramp(t, 0.745, 0.921, T1 - 120 * MIN, T1) + R() * 0.003; u = ramp(t, 0.55, 0.78, T1 - 90 * MIN, T1) + R() * 0.02; }
        cpuAcc[p] += u * cpuLim * 300;
        L.push(`container_memory_working_set_bytes{namespace="core",pod="${p}",container="${c}"} ${Math.round(m * memLim)} ${t}`);
        L.push(`container_cpu_usage_seconds_total{namespace="core",pod="${p}",container="${c}"} ${cpuAcc[p].toFixed(1)} ${t}`);
        L.push(`kube_pod_container_status_restarts_total{namespace="core",pod="${p}",container="${c}"} ${p === "upf-1-0" && t >= T1 - 4 * HOUR ? 1 : 0} ${t}`);
      }
    }
    // licence reports: daily peak usage against licensed capacity, 8 weeks
    const lic = ["date,nf,licensed_capacity,peak_usage,unit"];
    const capd = { "AMF-1": [2000000, 990000, 4000], "AMF-2": [2000000, 957000, 3500], "SMF-1": [800000, 346000, 1200], "SMF-2": [800000, 335000, 1100], "UPF-1": [1000000, 502000, 2500], "UDM-1": [2500000, 1700000, 6400], "PCF-1": [1500000, 695000, 2000] };
    for (let d = 55; d >= 0; d--) {
      const day = Math.floor(T1 / DAY) * DAY - d * DAY;
      for (const [n, [cap, b, g]] of Object.entries(capd)) lic.push([TK.fmtTime(day, { dateOnly: true }), n, cap, Math.round(b + g * (55 - d) + R.int(-3000, 3000) * (cap / 1e6)), n.startsWith("UDM") ? "subscribers" : n.startsWith("AMF") ? "registered UEs" : "sessions"].join(","));
    }
    return {
      nrf: [{ name: "nrf_nf_statistics_1min.csv", data: nrf.join("\n") }], http: [{ name: "sbi_http2_status_5min.csv", data: http.join("\n") }],
      pods: [{ name: "core_pods_metrics.prom", data: L.join("\n") }], lic: [{ name: "licence_usage_report.csv", data: lic.join("\n") }],
    };
  }

  const dayTime = (v) => (typeof v === "number" && Number.isInteger(v) && v > 20000 && v < 80000 ? (v - 25569) * 86400000 : TK.parseTime(v, /^\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*$/.test(String(v)) ? { offset: 0 } : undefined));   // a date without a clock time is a calendar day, not midnight in your zone
  async function readTables(files) { const out = []; for (const f of files || []) for (const t of await f.sheets()) out.push({ f, t }); return out; }

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const lim = { disc: o.disc > 0 ? o.disc : 2, err: o.err > 0 ? o.err : 1, res: o.res > 0 ? o.res : 85, lic: o.licw > 0 ? o.licw : 80 };
    const win = Number(o.win) || 15; const hz = { lic: Number(String(o.ahead || "30/6").split("/")[0]) || 30, res: Number(String(o.ahead || "30/6").split("/")[1]) || 6 };
    const files = { nrf: await TK.core.expand(ctx, F.nrf), http: await TK.core.expand(ctx, F.http), pods: await TK.core.expand(ctx, F.pods), lic: await TK.core.expand(ctx, F.lic) };
    if (!files.nrf.length && !files.http.length) ctx.fail("Service metrics are needed: NRF statistics or HTTP/2 status counts per function.", [{ what: "NRF registration and discovery statistics", how: "From the core element manager or your observability stack, per minute, last 6 hours: function, status, heartbeats, discovery requests and failures." }, { what: "HTTP/2 status counts per function", how: "Same source: per function, service and status code." }]);
    ctx.step(0, "run");
    // service statistics
    const nf = new Map(); const getNf = (n) => { if (!nf.has(n)) nf.set(n, { name: n, type: TK.core.typeOf(n), status: [], disc: [], http: [], sess: [], pods: new Map(), lic: [] }); return nf.get(n); };
    let nrows = 0;
    for (const { f, t } of await readTables(files.nrf)) {
      const ti = t.idx([/^(time|timestamp|start[ _]?time|date[ _]?time)$/i, /time/i]), ni = t.idx([/^(nf[ _]?name|nf|name|node|function|instance[ _]?name)$/i, /name/i], { not: [ti] });
      if (ti < 0 || ni < 0) { ctx.log(`${f.name}: no time or function column, skipped`, "w"); continue; }
      const yi = t.idx([/^(nf[ _]?type|type)$/i]), si = t.idx([/^(nrf[ _]?status|status|registration[ _]?status|nf[ _]?status)$/i]), hi = t.idx([/heartbeat/i]);
      const ri = t.idx([/^(disc|discovery)[ _]?(req|requests|att|attempts)$/i, /disc.*(req|att)/i]), fi = t.idx([/^(disc|discovery)[ _]?(fail|failures|err|errors)$/i, /disc.*(fail|err)/i]);
      const ai = t.idx([/^(active[ _]?sessions|sessions|registered[ _]?(ues|subscribers)|subscribers|usage|load)$/i, /session|subscriber/i]);
      for (const r of t.rows) {
        const tm = TK.parseTime(r[ti]); if (!Number.isFinite(tm)) continue; const x = getNf(String(r[ni]).trim()); nrows++;
        if (yi >= 0 && r[yi]) x.type = String(r[yi]).toUpperCase();
        if (si >= 0) x.status.push({ t: tm, s: String(r[si]).toUpperCase(), late: hi >= 0 ? TK.num(r[hi]) || 0 : 0 });
        if (ri >= 0 && fi >= 0) x.disc.push({ t: tm, req: TK.num(r[ri]) || 0, fail: TK.num(r[fi]) || 0 });
        if (ai >= 0 && Number.isFinite(TK.num(r[ai]))) x.sess.push({ t: tm, v: TK.num(r[ai]) });
      }
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} rows · registration ${si >= 0 ? "✓" : "–"} · discovery ${ri >= 0 && fi >= 0 ? "✓" : "–"} · sessions ${ai >= 0 ? "✓" : "–"}`);
    }
    for (const { f, t } of await readTables(files.http)) {
      const ti = t.idx([/^(time|timestamp|start[ _]?time)$/i, /time/i]), ni = t.idx([/^(nf|nf[ _]?name|producer|function|node)$/i, /nf|producer/i], { not: [ti] });
      const ci = t.idx([/^(status|status[ _]?code|http[ _]?status|code)$/i, /status/i]), ki = t.idx([/^(count|responses|value|n)$/i, /count/i]);
      if (ti < 0 || ni < 0 || ci < 0 || ki < 0) { ctx.log(`${f.name}: needs time, function, status and count columns; skipped`, "w"); continue; }
      for (const r of t.rows) { const tm = TK.parseTime(r[ti]); if (!Number.isFinite(tm)) continue; getNf(String(r[ni]).trim()).http.push({ t: tm, st: Number(r[ci]), n: TK.num(r[ki]) || 0 }); }
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} rows of HTTP/2 status counts`);
    }
    const intervals = TK.uniq([].concat(...Array.from(nf.values()).map((x) => x.disc.map((d) => d.t)))).sort((a, b) => a - b);
    const tEnd = Math.max(...Array.from(nf.values()).flatMap((x) => x.disc.map((d) => d.t).concat(x.http.map((h) => h.t)))) + MIN;
    ctx.step(0, "ok", `${nf.size} functions · ${TK.fmt(nrows)} service rows · window ends ${TK.fmtTime(tEnd)}`);
    const st = TK.time.stats; ctx.step(1, "ok", `${TK.fmt(st.withZone)} times with a zone, ${TK.fmt(st.noZone)} without (read as ${TK.fmtOffset(TK.time.defaultOffset)})`);
    ctx.step(2, "ok", `per-minute and 5-minute series aligned on the minute · now = last ${win} min`);

    // pods
    const nfNames = Array.from(nf.keys()); let mapped = 0, unmapped = [];
    for (const f of files.pods) {
      let rows = [];
      if (/^\s*[{#a-z_]/i.test(f.text().slice(0, 200)) && /\{[^}]*pod=|"metric"/.test(f.text().slice(0, 4000))) rows = TK.core.prom(f.text());
      else { const t = await f.table(); const ti = t.idx([/time/i]), pi = t.idx([/^(pod|pod[ _]?name|vm|instance|container)$/i, /pod|vm/i]); const ci = t.idx([/cpu.*(pct|%|percent|util)/i]), mi = t.idx([/mem.*(pct|%|percent|util)/i]), xi = t.idx([/restart/i]);
        t.rows.forEach((r) => { const tm = TK.parseTime(r[ti]); if (ci >= 0) rows.push({ metric: "cpu_pct", labels: { pod: r[pi] }, value: TK.num(r[ci]), t: tm }); if (mi >= 0) rows.push({ metric: "mem_pct", labels: { pod: r[pi] }, value: TK.num(r[mi]), t: tm }); if (xi >= 0) rows.push({ metric: "restarts", labels: { pod: r[pi] }, value: TK.num(r[xi]), t: tm }); }); }
      ctx.log(`${f.name}: ${TK.fmt(rows.length)} samples (${TK.uniq(rows.map((r) => r.metric)).length} metrics)`);
      const byPod = TK.groupBy(rows.filter((r) => r.labels.pod), (r) => r.labels.pod);
      for (const [pod, rs] of byPod) {
        const n = TK.core.podNf(pod, nfNames); if (!n) { unmapped.push(pod); continue; } mapped++;
        const limC = rs.find((r) => r.metric === "kube_pod_container_resource_limits" && r.labels.resource === "cpu"), limM = rs.find((r) => r.metric === "kube_pod_container_resource_limits" && r.labels.resource === "memory");
        const ser = (name) => rs.filter((r) => r.metric === name && Number.isFinite(r.t)).sort((a, b) => a.t - b.t);
        const mem = limM ? ser("container_memory_working_set_bytes").map((r) => ({ t: r.t, v: (100 * r.value) / limM.value })) : ser("mem_pct").map((r) => ({ t: r.t, v: r.value }));
        let cpu = []; const cs = ser("container_cpu_usage_seconds_total");
        if (cs.length > 1 && limC) for (let i = 1; i < cs.length; i++) { const dt = (cs[i].t - cs[i - 1].t) / 1000; if (dt > 0 && cs[i].value >= cs[i - 1].value) cpu.push({ t: cs[i].t, v: (100 * (cs[i].value - cs[i - 1].value)) / dt / limC.value }); }
        if (!cpu.length) cpu = ser("cpu_pct").map((r) => ({ t: r.t, v: r.value }));
        const rsr = ser("kube_pod_container_status_restarts_total").concat(ser("restarts"));
        const restarts = rsr.length ? Math.max(0, rsr[rsr.length - 1].value - rsr[0].value) : NaN;
        nf.get(n).pods.set(pod, { pod, mem, cpu, restarts, limits: !!(limC && limM) });
      }
    }
    if (unmapped.length) ctx.log(`${unmapped.length} pod(s) not matched to a function: ${unmapped.slice(0, 4).join(", ")} · add a pod-to-function list`, "w");
    ctx.step(3, files.pods.length ? (unmapped.length ? "warn" : "ok") : "warn", files.pods.length ? `${mapped} pods mapped to functions${unmapped.length ? `, ${unmapped.length} unmatched` : ""}` : "No platform metrics: health shows service signs only");

    // licences
    for (const { f, t } of await readTables(files.lic)) {
      const di = t.idx([/^(date|day|time)$/i, /date|time/i]), ni = t.idx([/^(nf|nf[ _]?name|function|node|name)$/i, /nf|function|node/i], { not: [di] });
      const ci = t.idx([/capacity|licen[cs]ed/i]), ui = t.idx([/peak|usage|used/i], { not: [ci] });
      if (ni < 0 || ci < 0) { ctx.log(`${f.name}: needs function and licensed capacity columns; skipped`, "w"); continue; }
      for (const r of t.rows) { const n = String(r[ni]).trim(); if (!nf.has(n)) continue; nf.get(n).lic.push({ t: di >= 0 ? dayTime(r[di]) : NaN, cap: TK.num(r[ci]), use: ui >= 0 ? TK.num(r[ui]) : NaN }); }
      ctx.log(`${f.name}: licensed capacity for ${TK.uniq(t.rows.map((r) => String(r[ni]).trim())).length} functions`);
    }

    // vital signs per function
    const from = tEnd - win * MIN; const inWin = (a) => a.filter((x) => x.t >= from && x.t < tEnd);
    const board = [];
    for (const x of nf.values()) {
      const s = {};
      const lastSt = x.status.length ? x.status[x.status.length - 1] : null; const late = inWin(x.status).reduce((a, b) => a + b.late, 0) + 0; const late6 = x.status.reduce((a, b) => a + b.late, 0);
      s["Registration"] = lastSt ? { short: late6 ? `${late6} late heartbeat(s)` : "heartbeats on time", v: lastSt.s === "REGISTERED" ? "Registered" : lastSt.s.toLowerCase(), state: lastSt.s !== "REGISTERED" ? "alarm" : late ? "watch" : "ok", note: lastSt.s !== "REGISTERED" ? "not registered in the NRF" : late6 ? `${late6} late heartbeat(s) in the period` : "heartbeats on time" } : null;
      const dw = inWin(x.disc); const req = TK.sum(dw.map((d) => d.req)), fl = TK.sum(dw.map((d) => d.fail));
      const discSer = bucket(x.disc, 15 * MIN, (a) => { const r = TK.sum(a.map((d) => d.req)); return r ? (100 * TK.sum(a.map((d) => d.fail))) / r : NaN; });
      s["Discovery failures"] = req ? { v: (100 * fl) / req, unit: "%", short: `of discovery requests, last ${win} min`, state: (100 * fl) / req >= lim.disc ? "alarm" : "ok", spark: discSer.map((p) => p.v), note: `${TK.fmt(fl)} of ${TK.fmt(req)} requests failed in the last ${win} min` } : null;
      const hw = inWin(x.http); const tot = TK.sum(hw.map((h) => h.n)), bad = TK.sum(hw.filter((h) => h.st >= 500 || h.st === 429).map((h) => h.n));
      const codes = TK.groupBy(hw.filter((h) => h.st >= 500 || h.st === 429), (h) => h.st);
      s["HTTP/2 errors"] = tot ? { v: (100 * bad) / tot, unit: "%", short: bad ? "5xx and 429 responses" : "clean", state: (100 * bad) / tot >= lim.err ? "alarm" : "ok", spark: bucket(x.http, 15 * MIN, (a) => { const t2 = TK.sum(a.map((h) => h.n)); return t2 ? (100 * TK.sum(a.filter((h) => h.st >= 500 || h.st === 429).map((h) => h.n))) / t2 : NaN; }).map((p) => p.v), note: Array.from(codes.entries()).map(([c, a]) => `${c} ${TK.std.lookup("HTTP", c).name || ""} ×${TK.fmt(TK.sum(a.map((h) => h.n)))}`).join(" · ") || "no 5xx or 429" } : null;
      const pods = Array.from(x.pods.values());
      const top = (key) => { let best = null; for (const p of pods) { const w = inWin(p[key]); const v = w.length ? TK.mean(w.map((q) => q.v)) : NaN; if (Number.isFinite(v) && (!best || v > best.v)) best = { v, pod: p.pod, ser: p[key] }; } return best; };
      for (const [k, key] of [["CPU", "cpu"], ["Memory", "mem"]]) {
        const b = top(key); if (!b) { s[k] = null; continue; }
        const lastH = b.ser.filter((q) => q.t >= tEnd - HOUR); const lr = lastH.length > 2 ? TK.linreg(lastH.map((q) => (q.t - tEnd) / HOUR), lastH.map((q) => q.v)) : null; const slope = lr ? lr.slope : 0;
        const toLimit = slope > 0.5 && b.v < 100 ? (100 - b.v) / slope : NaN;
        s[k] = { v: b.v, unit: "%", pod: b.pod, slope, toLimit, state: b.v >= lim.res ? "alarm" : Number.isFinite(toLimit) && toLimit < hz.res ? "watch" : "ok", short: b.pod, spark: bucket(b.ser, 15 * MIN, (a) => TK.mean(a.map((q) => q.v))).map((p) => p.v), note: `${b.pod}${slope > 0.5 ? `, rising ${TK.fmt(slope, 1)} pt per hour` : ""}${Number.isFinite(toLimit) ? `, 100 % in about ${TK.fmt(toLimit, 1)} h at this rate` : ""}` };
      }
      const rs = pods.filter((p) => Number.isFinite(p.restarts)); const rsum = TK.sum(rs.map((p) => p.restarts));
      s["Restarts"] = rs.length ? { v: rsum, state: rsum > 0 ? "watch" : "ok", note: rsum ? rs.filter((p) => p.restarts > 0).map((p) => `${p.pod} ×${p.restarts}`).join(", ") : "none in the period" } : null;
      const lic = x.lic.filter((l) => Number.isFinite(l.cap) && l.cap > 0).sort((a, b) => a.t - b.t);
      const curUse = x.sess.length ? TK.mean(inWin(x.sess).map((q) => q.v)) : NaN;
      if (lic.length) {
        const cap = lic[lic.length - 1].cap; const use = Number.isFinite(curUse) ? curUse : lic[lic.length - 1].use;
        const hist = lic.filter((l) => Number.isFinite(l.use) && Number.isFinite(l.t)); const lr = hist.length > 6 ? TK.linreg(hist.map((l) => (l.t - hist[0].t) / DAY), hist.map((l) => l.use)) : null;
        const perDay = lr ? lr.slope : 0; const peak = hist.length ? Math.max(...hist.slice(-7).map((l) => l.use)) : use;
        const dWarn = perDay > 0 ? (cap * lim.lic / 100 - peak) / perDay : NaN, dFull = perDay > 0 ? (cap - peak) / perDay : NaN;
        x.fc = { cap, use, peak, perDay, dWarn, dFull, hist, lr, t0: hist.length ? hist[0].t : NaN };
        s["Licence used"] = { v: (100 * use) / cap, unit: "%", state: (100 * use) / cap >= lim.lic ? "alarm" : Number.isFinite(dWarn) && dWarn < hz.lic ? "watch" : "ok", short: perDay > 0 && dFull > 0 ? `full in about ${TK.fmt(dFull / 7, 0)} weeks` : `${TK.fmt(use)} of ${TK.fmt(cap)}`, note: `${TK.fmt(use)} of ${TK.fmt(cap)} licensed${perDay > 0 ? `, growing ${TK.fmt(perDay * 7)} per week; full in ${dFull > 0 ? TK.fmt(dFull / 7, 0) + " weeks" : "now"}` : ""}` };
      } else s["Licence used"] = null;
      const meas = SIGNS.filter((k) => s[k]); const okN = meas.filter((k) => s[k].state === "ok").length, wN = meas.filter((k) => s[k].state === "watch").length;
      const score = meas.length ? Math.round((100 * (okN + 0.5 * wN)) / meas.length) : NaN;
      const why = meas.filter((k) => s[k].state !== "ok").sort((a, b) => (s[a].state === "alarm" ? 0 : 1) - (s[b].state === "alarm" ? 0 : 1));
      board.push({ nf: x.name, type: x.type, s, score, why, x });
    }
    board.sort((a, b) => a.score - b.score);
    ctx.step(4, board.some((b) => b.why.length) ? "warn" : "ok", `${board.length} functions scored on ${SIGNS.length} vital signs · ${board.filter((b) => b.why.some((k) => b.s[k].state === "alarm")).length} over a limit`);
    const warns = [];
    for (const b of board) for (const k of b.why) warns.push({ nf: b.nf, sign: k, state: b.s[k].state, v: b.s[k].v, unit: b.s[k].unit || "", pod: b.s[k].pod || "", note: b.s[k].note, limit: { "Discovery failures": lim.disc, "HTTP/2 errors": lim.err, CPU: lim.res, Memory: lim.res, "Licence used": lim.lic }[k] });
    ctx.step(5, "ok", `${warns.length} warning(s), each with the metric${warns.some((w) => w.pod) ? " and the pod" : ""} behind it`);
    return { board, warns, lim, hz, win, tEnd, intervals, hasPods: files.pods.length > 0 };
  }
  function bucket(arr, size, agg) { const g = TK.groupBy(arr, (a) => Math.floor(a.t / size) * size); return Array.from(g.entries()).sort((a, b) => a[0] - b[0]).map(([t, a]) => ({ t, v: agg(a) })); }

  const fmtV = (s) => (!s ? "–" : typeof s.v === "string" ? s.v : s.unit === "%" ? TK.fmt(s.v, s.v < 10 ? 1 : 0) + "\u00a0%" : TK.fmt(s.v));
  const tone = (st) => (st === "alarm" ? "bad" : st === "watch" ? "warn" : "good");
  function tiles(res) {
    const picks = [];
    const pref = ["Discovery failures", "Memory", "HTTP/2 errors", "CPU", "Licence used", "Registration", "Restarts"];
    for (const b of res.board) b.why.filter((k) => b.s[k].state === "alarm").sort((x, y) => pref.indexOf(x) - pref.indexOf(y)).slice(0, 2).forEach((k) => picks.push([b, k]));
    for (const b of res.board) b.why.filter((k) => b.s[k].state === "watch").slice(0, 1).forEach((k) => picks.push([b, k]));
    const t = (b, k, d) => ({ k: `${b.nf} · ${k === "Registration" ? "NRF registration" : k}`, v: fmtV(b.s[k]), d: d || b.s[k].short || "", state: tone(b.s[k].state), spark: b.s[k].spark });
    const out = picks.slice(0, 3).map(([b, k]) => t(b, k));
    const clean = res.board.filter((b) => !b.why.length && b.s["HTTP/2 errors"]).sort((a, b) => (b.type === "PCF" ? 1 : 0) - (a.type === "PCF" ? 1 : 0))[0];
    if (clean) out.push(t(clean, "HTTP/2 errors", "within your limit"));
    const reg = res.board.filter((b) => b.s.Registration && b.s.Registration.state === "ok").sort((a, b) => (b.type === "AMF" ? 1 : 0) - (a.type === "AMF" ? 1 : 0))[0];
    if (reg) out.push(t(reg, "Registration"));
    return out.slice(0, 5);
  }
  function heat(res) {
    const rows = res.board.map((b) => `${b.nf} · ${b.score}`);
    const val = (st) => (st === "alarm" ? 0.95 : st === "watch" ? 0.5 : 0.1);
    const vals = res.board.map((b) => SIGNS.map((k) => (b.s[k] ? val(b.s[k].state) : NaN)));
    const txt = res.board.map((b) => SIGNS.map((k) => (b.s[k] ? (k === "Registration" ? (b.s[k].state === "ok" ? "OK" : b.s[k].v === "Registered" ? "late HB" : b.s[k].v) : fmtV(b.s[k])) : "–")));
    return TK.viz.heat(rows, ["NRF reg.", "Discovery", "HTTP/2 err", "CPU", "Memory", "Restarts", "Licence"], vals, txt, { lw: 150, cw: 92 });
  }
  function discChart(res) {
    const series = res.board.filter((b) => b.s["Discovery failures"]).map((b) => ({ name: b.nf, values: b.s["Discovery failures"].spark, color: b.s["Discovery failures"].state === "alarm" ? "var(--red)" : "var(--muted)" }));
    if (!series.length) return null;
    const n = Math.max(...series.map((s) => s.values.length)); const xl = TK.range(n).map((i) => TK.fmtTime(res.tEnd - (n - i) * 15 * MIN, { timeOnly: true }));
    return TK.viz.line(series.sort((a, b) => (a.color === "var(--red)" ? 1 : 0) - (b.color === "var(--red)" ? 1 : 0)), xl, { limit: { v: res.lim.disc, label: `your limit ${res.lim.disc} %` }, ylabel: "Discovery failures · % per 15 min", h: 260 });
  }
  function memChart(res) {
    const b = res.board.find((x) => x.s.Memory && x.s.Memory.state !== "ok") || res.board.find((x) => x.s.Memory); if (!b) return null;
    const pods = Array.from(b.x.pods.values()); if (!pods.length) return null;
    const series = pods.map((p, k) => ({ name: p.pod, values: bucket(p.mem, 5 * MIN, (a) => TK.mean(a.map((q) => q.v))).map((q) => q.v), color: p.pod === b.s.Memory.pod && b.s.Memory.state !== "ok" ? "var(--red)" : k ? "var(--navy)" : "var(--teal)" }));
    const n = Math.max(...series.map((s) => s.values.length)); const xl = TK.range(n).map((i) => TK.fmtTime(res.tEnd - (n - i) * 5 * MIN, { timeOnly: true }));
    return { svg: TK.viz.line(series, xl, { limit: { v: res.lim.res, label: `your limit ${res.lim.res} %` }, ylabel: `${b.nf} pods · memory % of limit`, h: 260, legend: true }), nf: b.nf };
  }
  function fcChart(res) {
    const b = res.board.filter((x) => x.x.fc && x.x.fc.perDay > 0).sort((a, b2) => a.x.fc.dFull - b2.x.fc.dFull)[0]; if (!b) return null;
    const fc = b.x.fc; const hist = fc.hist.slice(-42); const horizon = Math.min(Math.max(14, Math.ceil(fc.dFull + 7)), 140);
    const pts = hist.map((h) => (100 * h.use) / fc.cap); const lastT = hist[hist.length - 1].t; const fut = [], fl = [];
    for (let d = 1; d <= horizon; d++) { fut.push((100 * (fc.peak + fc.perDay * d)) / fc.cap); fl.push(TK.fmtTime(lastT + d * DAY, { dateOnly: true }).slice(5)); }
    const values = pts.concat(fut), xl = hist.map((h) => TK.fmtTime(h.t, { dateOnly: true }).slice(5)).concat(fl);
    return { svg: TK.viz.line([{ name: b.nf, values, color: "var(--amber)" }], xl, { fc: pts.length - 1, limit: { v: 100, label: "licensed capacity" }, ylabel: `${b.nf} · licence used, daily peak %`, h: 260, ymax: Math.max(105, Math.max(...values) + 3) }), nf: b.nf, fc };
  }
  function findings(res) {
    const f = [];
    for (const b of res.board.filter((x) => x.why.length).slice(0, 4)) {
      const alarm = b.why.filter((k) => b.s[k].state === "alarm"); const peersClean = res.board.filter((y) => y.type === b.type && y.nf !== b.nf && !y.why.length).map((y) => y.nf);
      f.push({ t: `${b.nf}: health ${b.score} · ${b.why.map((k) => `${k} ${fmtV(b.s[k])}`).join(", ")}`, x: b.why.map((k) => `${k}: ${b.s[k].note}`).join(". ") + "." + (peersClean.length && alarm.length ? ` ${peersClean.join(", ")} ${peersClean.length === 1 ? "is" : "are"} clean on the same signs, which points at ${b.nf} before anything shared.` : ""), ref: alarm.length ? "Over your limit" : b.why.every((k) => k === "Restarts") ? "Restarted in the period: check the pod's events" : "Trend reaches your limit within your horizon", tone: alarm.length ? "red" : "amber" });
    }
    const clean = res.board.filter((x) => !x.why.length).map((x) => x.nf);
    if (clean.length) f.push({ t: `${clean.length} function${clean.length === 1 ? "" : "s"} with every vital sign within your limits`, x: clean.join(", "), tone: "green" });
    if (!res.hasPods) f.push({ t: "Platform metrics not supplied", x: "CPU, memory and restarts are not scored. Add a Kubernetes or OpenStack metrics export (CSV or Prometheus) for the same window.", tone: "amber" });
    return f;
  }

  function render(res, el) {
    el.append(TK.ui.tiles(tiles(res)));
    const h = heat(res); el.appendChild(TK.ui.card("Health board: every function, every vital sign", h, { svg: h, png: "NF_Health_Board", src: `last ${res.win} min to ${TK.fmtTime(res.tEnd, { timeOnly: true })} UTC · score = share of signs within your limits` }));
    el.appendChild(TK.ui.findings(findings(res)));
    const dc = discChart(res); if (dc) el.appendChild(TK.ui.card("Discovery failures per function", dc, { svg: dc, png: "Discovery_Failures", src: "last 6 hours, 15-minute steps, UTC" }));
    const mc = memChart(res); if (mc) el.appendChild(TK.ui.card(`Memory per pod · ${mc.nf}`, mc.svg, { svg: mc.svg, png: "Pod_Memory", src: "platform metrics, 5-minute steps" }));
    const fc = fcChart(res); if (fc) el.appendChild(TK.ui.card(`Licence headroom · ${fc.nf}`, fc.svg, { svg: fc.svg, png: "Headroom_Forecast", src: `daily peak vs licensed capacity · dashed = trend carried forward` }));
    el.appendChild(TK.ui.card("Early warnings", TK.ui.table(["Function", "Sign", "Now", "Your limit", "State", "Pod", "Detail"], res.warns.map((w) => [w.nf, w.sign, typeof w.v === "number" ? (w.unit ? TK.fmt(w.v, w.v < 10 ? 1 : 0) + "\u00a0" + w.unit : TK.fmt(w.v)) : w.v, w.limit !== undefined ? w.limit + "\u00a0%" : "–", TK.ui.pill(w.state === "alarm" ? "over limit" : "watch", w.state === "alarm" ? "red" : "amber"), w.pod || "–", w.note]), { max: 30 })));
  }

  function boardHtml(res) {
    const blocks = [{ tiles: tiles(res) }, { h: "Health board" }, { svg: heat(res), caption: `Last ${res.win} minutes · score = share of vital signs within your limits (watch counts half)` }, { h: "Findings" }, { bullets: findings(res).map((x) => `${x.t}. ${x.x || ""}`) }];
    const dc = discChart(res); if (dc) blocks.push({ h: "Discovery failures" }, { svg: dc, caption: "Per function, 15-minute steps, UTC" });
    const mc = memChart(res); if (mc) blocks.push({ h: "Memory per pod" }, { svg: mc.svg, caption: mc.nf });
    blocks.push({ h: "Every vital sign" }, { table: { headers: ["Function", "Score"].concat(SIGNS), rows: res.board.map((b) => [b.nf, b.score].concat(SIGNS.map((k) => (b.s[k] ? `${fmtV(b.s[k])}${b.s[k].state === "alarm" ? " (over limit)" : b.s[k].state === "watch" ? " (watch)" : ""}` : "–")))) } });
    return TK.htmlReport({ title: "NF health board", subtitle: `Window ending ${TK.fmtTime(res.tEnd)}`, meta: TK.reportMeta(TK.S.ctx, [["Your limits", `discovery ${res.lim.disc} % · HTTP/2 errors ${res.lim.err} % · CPU/memory ${res.lim.res} % · licence ${res.lim.lic} %`]]), blocks });
  }

  TK.tool({
    code: "CO-04", name: "NF Health", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Scores every network function on seven vital signs, from discovery failures and HTTP/2 errors to memory and licence use, and gives the time left before a limit is reached.",
    intro: "Load the service statistics of your network functions and, if you have them, the metrics of their pods and the licence report. Service signs and platform signs are put side by side per function, against limits you set.",
    /* page text */
    who: "For 5G core operations and capacity teams.",
    seo: "Score AMF, SMF, UPF and UDM health from NRF statistics, HTTP/2 codes, pod metrics and licence reports, with the time left before each limit.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["It reads exports. It does not connect to your platform and does not poll it.", "The time to full is a straight line through recent samples: one hour for CPU and memory, all days in the report for licences. A sudden jump breaks it.", "A sign counts 1 when it is within your limit, one half when its trend reaches the limit within your horizon, and 0 when it is over. The score is the share of points.", "Pods are matched to functions by name. A pod with an unrelated name is listed in the log and not scored."],
    sources: [["3GPP TS 29.510", "https://www.3gpp.org/dynareport/29510.htm", "NRF registration, heartbeat and discovery services"], ["3GPP TS 29.500", "https://www.3gpp.org/dynareport/29500.htm", "HTTP status codes on the service based interfaces"], ["Prometheus text format", "https://prometheus.io/docs/instrumenting/exposition_formats/", "layout of the metrics export"]],
    verdict: (r) => { const n = r.board.length, a = r.board.filter((b) => b.why.some((k) => b.s[k].state === "alarm")), b = a[0], g = r.board.filter((x) => x.why.length && !a.includes(x)); if (!b) return `All <b>${n}</b> functions are within your limits.${g.length ? ` ${g.map((x) => x.nf).join(", ")} ${g.length === 1 ? "is" : "are"} worth watching: ${g[0].why.map((k) => g[0].s[k].note).join("; ")}.` : ""}`; const over = b.why.filter((k) => b.s[k].state === "alarm"), m = b.s.Memory, c = b.s.CPU, t = [m, c].filter((x) => x && Number.isFinite(x.toLimit)).sort((x, y) => x.toLimit - y.toLimit)[0]; return `<b>${b.nf}</b> is the weakest function with a score of ${b.score}: ${over.map((k) => `${k === "CPU" || k.startsWith("HTTP") ? k : k.toLowerCase()} at <b>${fmtV(b.s[k])}</b>`).join(", ")}.${t ? ` Pod ${t.pod} reaches its ${t === m ? "memory" : "CPU"} limit in about ${TK.fmt(t.toLimit, 1)} hours at this rate.` : ""}${a.length > 1 ? ` ${a.slice(1).map((x) => x.nf).join(", ")} ${a.length === 2 ? "is" : "are"} over a limit too.` : ""} ${n - a.length} of ${n} functions are within your limits.`; },
    facts: (r) => { const w = r.board[0], v = (k) => (w.s[k] ? w.s[k].v : -1), f = r.board.filter((b) => b.x.fc && b.x.fc.perDay > 0).sort((a, b) => a.x.fc.dFull - b.x.fc.dFull)[0]; return { functions: r.board.length, worst: w.nf, score: w.score, discovery_pct: v("Discovery failures"), http_pct: v("HTTP/2 errors"), memory_pct: v("Memory"), memory_pod: w.s.Memory ? w.s.Memory.pod : "", cpu_pct: v("CPU"), over_limit: r.warns.filter((x) => x.state === "alarm").length, watch: r.warns.filter((x) => x.state === "watch").length, first_full: f ? f.nf : "", days_to_full: f ? f.x.fc.dFull : -1, scores: r.board.map((b) => b.nf + ":" + b.score).sort().join(" ") }; },
    /* end page text */
    inputs: [
      { id: "nrf", name: "NRF and discovery statistics", get: "Core element manager or observability stack", fmt: "CSV, one row per function and minute: status, late heartbeats, discovery requests and failures, sessions", accept: ".csv,.xlsx,.json,.zip,.txt" },
      { id: "http", name: "HTTP/2 error counts per function", get: "Same source", fmt: "CSV: time, function, service, status code, count", accept: ".csv,.xlsx,.json,.zip,.txt", optional: true },
      { id: "pods", name: "Pod CPU, memory, restarts", get: "Kubernetes or OpenStack metrics export", fmt: "Prometheus text or query export, or a CSV with pod, CPU % and memory %", accept: ".prom,.txt,.json,.csv,.zip", optional: true },
      { id: "lic", name: "Licence capacities", get: "Licence reports", fmt: "CSV: date, function, licensed capacity, daily peak", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "disc", name: "Discovery failure limit", get: "Your alarm policy", fmt: "Share of discovery requests failing", field: { type: "number", value: 2, unit: "%", step: 0.5, min: 0.1, sample: true } },
      { id: "err", name: "HTTP/2 error limit", get: "Your alarm policy", fmt: "Share of 5xx and 429 responses", field: { type: "number", value: 1, unit: "%", step: 0.5, min: 0.1, sample: true } },
      { id: "res", name: "CPU and memory limit", get: "Your platform policy", fmt: "Use of the pod's limit", field: { type: "number", value: 85, unit: "%", step: 1, min: 10, sample: true } },
      { id: "licw", name: "Licence warning level", get: "Your capacity policy", fmt: "Share of licensed capacity in use", field: { type: "number", value: 80, unit: "%", step: 1, min: 10, sample: true } },
      { id: "ahead", name: "Warn ahead by", get: "Your capacity practice", fmt: "Licence forecast and resource trend horizons", choice: [["30/6", "30 days for licences, 6 hours for CPU and memory"], ["60/12", "60 days, 12 hours"], ["14/3", "14 days, 3 hours"]] },
      { id: "win", name: "Window for 'now'", get: "Your NOC practice", fmt: "Minutes averaged for each vital sign", choice: [["15", "Last 15 minutes"], ["30", "Last 30 minutes"], ["60", "Last 60 minutes"]] },
    ],
    steps: ["Integrity check", "Time to UTC", "Aligned per minute", "Pods mapped to functions", "Scored per function", "Reason recorded"],
    miss: "Without platform metrics the score uses the service signs only and says so. A sign with no data is left out of the score, never counted as healthy.",
    sample, run, render,
    deliver: [
      { name: "NF_Health_Board", fmt: ["html"], desc: "One page with every sign of every function, the findings and the curves.", make: async (res) => boardHtml(res) },
      { name: "Headroom_Forecast", fmt: ["xlsx", "png"], desc: "The date each licence reaches your warning level and its capacity, and the hours left on CPU and memory.", make: async (res, f) => {
        if (f === "png") { const fc = fcChart(res); if (!fc) throw new Error("No licence history in the files"); return (await TK.svgRaster(fc.svg, "png")).bytes; }
        const rows = res.board.filter((b) => b.x.fc).map((b) => { const fc = b.x.fc; const d = (n) => (Number.isFinite(n) && n > 0 ? TK.fmtTime(res.tEnd + n * DAY, { dateOnly: true }) : n <= 0 ? "already" : "no growth"); return [b.nf, b.type, fc.cap, Math.round(fc.peak), +((100 * fc.peak) / fc.cap).toFixed(1), Math.round(fc.perDay * 7), d(fc.dWarn), d(fc.dFull)]; });
        const res2 = res.board.flatMap((b) => ["CPU", "Memory"].filter((k) => b.s[k]).map((k) => [b.nf, k, b.s[k].pod, +b.s[k].v.toFixed(1), +b.s[k].slope.toFixed(2), Number.isFinite(b.s[k].toLimit) ? +b.s[k].toLimit.toFixed(1) : ""]));
        return TK.xlsx.write([{ name: "Licence headroom", headers: ["Function", "Type", "Licensed capacity", "Peak last 7 days", "Used %", "Growth per week", `Reaches ${res.lim.lic} %`, "Reaches 100 %"], rows, flagCol: 7 },
          { name: "Resource trend", headers: ["Function", "Resource", "Busiest pod", "Now % of limit", "Slope pt per hour", "Hours to 100 %"], rows: res2 },
          { name: "Method", headers: ["Item", "How"], rows: [["Licence trend", "Least-squares line through the daily peaks in the licence report"], ["Resource trend", "Least-squares line through the last hour of the pod's samples"], ["Limits", `Your settings: licence ${res.lim.lic} %, CPU/memory ${res.lim.res} %`]] }], { title: "Headroom forecast" });
      } },
      { name: "Early_Warnings", fmt: ["csv"], desc: "One row per warning: function, sign, value, your limit, pod and detail.", make: async (res) => TK.csv.stringify(["time_utc", "function", "sign", "value", "limit", "state", "pod", "detail"], res.warns.map((w) => [TK.fmtTime(res.tEnd), w.nf, w.sign, typeof w.v === "number" ? w.v.toFixed(2) : w.v, w.limit !== undefined ? w.limit : "", w.state, w.pod, w.note])) },
    ],
    money: { terms: [{ id: "a", label: "Refused sessions avoided per year" }, { id: "b", label: "Revenue per session" }, { id: "c", label: "Emergency licence buys avoided" }, { id: "d", label: "Their premium" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per year", note: "All four figures are yours. The board gives the date and the sign for each warning, so you can count them." },
    tech: ["Tie a rise in discovery failures to the pod that is running out of memory.", "Order a licence extension weeks before the peak reaches the capacity you bought.", "Compare two instances of the same function to see whether a fault is local."],
  });
})();
