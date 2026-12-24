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
/* CO-08 CS Route Analyser */
(function () {
  const HOUR = 3600000, DAY = 86400000;
  const D1 = Date.UTC(2026, 9, 11), D0 = D1 - 7 * DAY;
  const local = (t) => TK.fmtTime(t + 120 * 60000, { noZone: true });
  const ROUTES = [
    { route: "OPB_BICC", partner: "Operator B", type: "BICC", inst: 482, insv: 482, peak: 502, hold: 95, msc: "MSC-1" },
    { route: "TRANSIT_ISUP", partner: "Transit carrier", type: "ISUP", inst: 900, insv: 300, peak: 318, hold: 110, msc: "MSC-2" },
    { route: "INTL_GW_SIPI", partner: "International gateway", type: "SIP-I", inst: 170, insv: 170, peak: 158, hold: 140, msc: "MSC-1" },
    { route: "OPC_BICC", partner: "Operator C", type: "BICC", inst: 260, insv: 260, peak: 196, hold: 100, msc: "MSC-2" },
    { route: "FIXED_ISUP", partner: "Fixed incumbent", type: "ISUP", inst: 210, insv: 210, peak: 120, hold: 120, msc: "MSC-1" },
  ];

  function sample() {
    const R = TK.rng(808);
    const prof = (t) => { const h = ((t / HOUR) % 24 + 2) % 24; return 0.12 + 0.88 * Math.pow(Math.max(0, Math.sin((Math.PI * (h - 5)) / 19)), 1.2); };
    const tr = ["period_start,msc,route,direction,call_attempts,overflow,carried_traffic_erl"];
    const cz = ["date,msc,route,q850_cause,count"];
    const daily = {};
    for (let t = D0; t < D1; t += HOUR) {
      for (const r of ROUTES) {
        const A = r.peak * prof(t) * (0.96 + R() * 0.08); const B = TK.erlangB(A, r.insv); const att = Math.round((A * 3600) / r.hold); const of = Math.round(att * B);
        tr.push([local(t), r.msc, r.route, "outgoing", att, of, (A * (1 - B)).toFixed(1)].join(","));
        const dk = r.route + "|" + Math.floor(t / DAY); daily[dk] = (daily[dk] || 0) + of;
      }
    }
    for (const [k, of] of Object.entries(daily)) {
      const [route, d] = k.split("|"); const r = ROUTES.find((x) => x.route === route); const day = TK.fmtTime(Number(d) * DAY, { dateOnly: true });
      const att = Math.round(r.peak * 11 * 3600 / r.hold);
      [[16, Math.round(att * 0.62)], [17, Math.round(att * 0.06)], [19, Math.round(att * 0.05)], [31, Math.round(att * 0.004)], [34, of], [41, Math.round(att * 0.0008)], [44, route === "TRANSIT_ISUP" ? Math.round(of * 0.08) : Math.round(att * 0.0002)]].forEach(([c, n]) => cz.push([day, r.msc, route, c, n].join(",")));
    }
    const rl = ["route,partner,signalling,circuits_installed,circuits_in_service", ...ROUTES.map((r) => [r.route, r.partner, r.type, r.inst, r.insv].join(","))];
    const inr = ["date,scp,service,dialogues,successful,timeouts,aborts"];
    for (let d = D0; d < D1; d += DAY) {
      for (const [scp, svc, n, to] of [["SCP-1", "Prepaid voice", 52000, d >= D0 + 2 * DAY ? 0.034 : 0.002], ["SCP-2", "Prepaid voice", 50000, 0.002], ["SCP-1", "Virtual private network", 9000, 0.001], ["SCP-2", "Number translation", 14000, 0.0008]]) {
        const dl = n + R.int(-800, 800), t2 = Math.round(dl * (to + R() * 0.002)), ab = Math.round(dl * 0.0006);
        inr.push([TK.fmtTime(d, { dateOnly: true }), scp, svc, dl, dl - t2 - ab, t2, ab].join(","));
      }
    }
    return { traffic: [{ name: "msc_route_traffic_hourly.csv", data: tr.join("\n") }], causes: [{ name: "msc_release_causes_daily.csv", data: cz.join("\n") }], routes: [{ name: "route_list_circuits.csv", data: rl.join("\n") }], inst: [{ name: "camel_in_service_stats_daily.csv", data: inr.join("\n") }] };
  }

  const dayTime = (v) => (typeof v === "number" && Number.isInteger(v) && v > 20000 && v < 80000 ? (v - 25569) * 86400000 : TK.parseTime(v, /^\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*$/.test(String(v)) ? { offset: 0 } : undefined));   // a date without a clock time is a calendar day, not midnight in your zone
  async function tables(files) { const o = []; for (const f of files || []) for (const t of await f.sheets()) o.push({ f, t }); return o; }

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const gos = o.gos > 0 ? o.gos : 1, margin = o.margin > 0 ? o.margin : 2;
    const trF = await TK.core.expand(ctx, F.traffic);
    if (!trF.length && !(F.inst || []).length) ctx.fail("Route traffic statistics are needed to measure lost calls.", [{ what: "Route traffic statistics", how: "From each MSC server element manager: per route, call attempts, overflow and carried traffic, 15-minute or hourly, last 7 days." }]);
    ctx.step(0, "run");
    const R = new Map(); const get = (k) => { if (!R.has(k)) R.set(k, { route: k, h: [], causes: new Map(), msc: "" }); return R.get(k); };
    for (const { f, t } of await tables(trF)) {
      const ti = t.idx([/^(period[ _]?start|start[ _]?time|time|date[ _]?time|hour)$/i, /time|period|hour/i]), ri = t.idx([/^(route|route[ _]?name|trunk[ _]?group|trunk)$/i, /route|trunk/i]);
      const ai = t.idx([/attempt|bids|seizure[ _]?att/i]), oi = t.idx([/overflow|congest|blocked|lost/i]), ei = t.idx([/erl|traffic|carried/i], { not: [ai, oi] }), mi = t.idx([/^(msc|msc[ _]?server|node|ne)$/i]);
      if (ti < 0 || ri < 0 || ai < 0 || oi < 0) { ctx.log(`${f.name}: needs time, route, attempts and overflow columns; skipped`, "w"); continue; }
      for (const r of t.rows) { const tm = TK.parseTime(r[ti]); if (!Number.isFinite(tm)) continue; const x = get(String(r[ri]).trim()); if (mi >= 0) x.msc = r[mi]; x.h.push({ t: tm, att: TK.num(r[ai]) || 0, of: TK.num(r[oi]) || 0, erl: ei >= 0 ? TK.num(r[ei]) : NaN }); }
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} route intervals · carried Erlangs ${ei >= 0 ? "✓" : "– (estimated from attempts needs hold time, so not modelled)"}`);
    }
    const st = TK.time.stats; ctx.step(0, "ok", `${R.size} routes · ${TK.fmt(TK.sum(Array.from(R.values()).map((x) => x.h.length)))} route intervals`);
    ctx.step(1, "ok", `${TK.fmt(st.noZone)} naive times read as ${TK.fmtOffset(TK.time.defaultOffset)} · all in UTC`);
    for (const { f, t } of await tables(await TK.core.expand(ctx, F.causes))) {
      const ri = t.idx([/^(route|trunk|route[ _]?name)$/i, /route|trunk/i]), ci = t.idx([/q\.?850|cause/i]), ni = t.idx([/^(count|n|calls|value)$/i, /count/i]);
      if (ri < 0 || ci < 0 || ni < 0) { ctx.log(`${f.name}: needs route, cause and count columns; skipped`, "w"); continue; }
      t.rows.forEach((r) => { const x = get(String(r[ri]).trim()); const c = Number(String(r[ci]).replace(/\D/g, "")); x.causes.set(c, (x.causes.get(c) || 0) + (TK.num(r[ni]) || 0)); });
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} cause rows`);
    }
    ctx.step(2, "ok", `${TK.uniq(Array.from(R.values()).flatMap((x) => Array.from(x.causes.keys()))).length} distinct release causes decoded with ITU-T Q.850`);
    const rl = new Map();
    for (const { t } of await tables(F.routes)) {
      const ri = t.idx([/^(route|trunk|route[ _]?name|trunk[ _]?group)$/i, /route|trunk/i]), pi = t.idx([/partner|operator|carrier|destination/i]), ii = t.idx([/installed|circuits$|^circuits|cic|capacity/i]), si = t.idx([/in[ _]?service|available|working/i]), yi = t.idx([/signalling|protocol|type/i]);
      if (ri < 0) continue;
      t.rows.forEach((r) => rl.set(String(r[ri]).trim(), { partner: pi >= 0 ? r[pi] : "", inst: ii >= 0 ? TK.num(r[ii]) : NaN, insv: si >= 0 ? TK.num(r[si]) : NaN, type: yi >= 0 ? r[yi] : "" }));
    }
    // per route: busy hour, measured vs Erlang B
    const out = [];
    for (const x of R.values()) {
      if (!x.h.length) continue;
      const days = TK.uniq(x.h.map((p) => Math.floor(p.t / DAY))).length || 1;
      const byHour = Array.from(TK.groupBy(x.h, (p) => new Date(p.t).getUTCHours()).entries()).map(([hh, ps]) => ({ hh: Number(hh), erl: TK.mean(ps.map((p) => p.erl)), att: TK.sum(ps.map((p) => p.att)), of: TK.sum(ps.map((p) => p.of)) }));
      const bh = byHour.slice().sort((a, b) => (Number.isFinite(a.erl) && Number.isFinite(b.erl) ? b.erl - a.erl : b.att - a.att))[0];
      const meas = bh.att ? bh.of / bh.att : NaN; const carried = bh.erl; const offered = Number.isFinite(carried) && meas < 1 ? carried / (1 - meas) : NaN;
      const info = rl.get(x.route) || {}; const inst = info.inst, insv = info.insv;
      const pred = Number.isFinite(offered) && inst > 0 ? TK.erlangB(offered, inst) : NaN;
      const predSv = Number.isFinite(offered) && insv > 0 ? TK.erlangB(offered, insv) : NaN;
      const lostDay = TK.sum(x.h.map((p) => p.of)) / days;
      const c34 = (x.causes.get(34) || 0) + (x.causes.get(42) || 0), cAll = TK.sum(Array.from(x.causes.entries()).filter(([c]) => ![16, 17, 18, 19, 31].includes(c)).map(([, n]) => n));
      let diag = "HEALTHY", why = "within the Erlang B prediction for its circuits";
      if (!(inst > 0)) { diag = "NO CIRCUIT COUNT"; why = "circuit count missing from the route list: flagged, not modelled"; }
      else if (!Number.isFinite(pred)) { diag = "NO TRAFFIC FIGURE"; why = `blocking is ${TK.fmt(100 * meas, 1)} % in the busy hour, but the file has no carried Erlangs, so Erlang B is not applied`; }
      else if (100 * (meas - pred) >= margin) { diag = "FAULT"; why = `Measured blocking is ${TK.fmt(100 * meas, 1)} % where Erlang B gives ${TK.fmt(100 * pred, 2)} % for ${inst} circuits${insv > 0 && insv < inst ? `; only ${insv} of ${inst} circuits in service` : ""}`; }
      else if (100 * meas >= gos) { diag = "CAPACITY"; why = `Blocking of ${TK.fmt(100 * meas, 1)} % matches Erlang B (${TK.fmt(100 * pred, 1)} %) for ${inst} circuits at ${TK.fmt(offered, 0)} Erl`; }
      const need = Number.isFinite(offered) ? TK.erlangN(offered, gos / 100) : NaN;
      out.push({ route: x.route, msc: x.msc, partner: info.partner || "", type: info.type || "", inst, insv, bh: bh.hh, offered, carried, meas, pred, predSv, lostDay, diag, why, need, add: Number.isFinite(need) && inst > 0 ? Math.max(0, need - inst) : NaN, causes: Array.from(x.causes.entries()).sort((a, b) => b[1] - a[1]), c34share: cAll ? c34 / cAll : NaN, byHour: byHour.sort((a, b) => a.hh - b.hh) });
    }
    ctx.step(3, "ok", out.map((r) => `${r.route} ${String(r.bh).padStart(2, "0")}:00`).slice(0, 4).join(" · ") + " UTC busy hours");
    ctx.step(4, out.some((r) => r.diag !== "HEALTHY") ? "warn" : "ok", `${out.filter((r) => r.diag === "CAPACITY").length} capacity, ${out.filter((r) => r.diag === "FAULT").length} fault, ${out.filter((r) => r.diag === "HEALTHY").length} healthy`);
    const noCirc = out.filter((r) => !(r.inst > 0));
    ctx.step(5, noCirc.length ? "warn" : "ok", noCirc.length ? `${noCirc.length} route(s) without circuit count, flagged` : "Every route has its circuit count");
    // IN
    const inRows = [];
    for (const { f, t } of await tables(await TK.core.expand(ctx, F.inst))) {
      const di = t.idx([/date|day|time/i]), si = t.idx([/^(scp|platform|node|in[ _]?node)$/i, /scp|node/i]), vi = t.idx([/service/i]), ni = t.idx([/dialog/i]), oi = t.idx([/success|ok/i]), ti = t.idx([/time.?out/i]), ai = t.idx([/abort|fail/i]);
      if (ni < 0 || (ti < 0 && ai < 0)) { ctx.log(`${f.name}: needs dialogues and timeouts or failures; skipped`, "w"); continue; }
      t.rows.forEach((r) => inRows.push({ d: di >= 0 ? dayTime(r[di]) : NaN, scp: si >= 0 ? r[si] : "IN", svc: vi >= 0 ? r[vi] : "service", n: TK.num(r[ni]) || 0, ok: oi >= 0 ? TK.num(r[oi]) : NaN, to: ti >= 0 ? TK.num(r[ti]) || 0 : 0, ab: ai >= 0 ? TK.num(r[ai]) || 0 : 0 }));
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} IN service rows`);
    }
    const inG = Array.from(TK.groupBy(inRows, (r) => r.scp + "|" + r.svc).entries()).map(([k, rs]) => { const [scp, svc] = k.split("|"); rs.sort((a, b) => a.d - b.d); const days = TK.uniq(rs.map((r) => Math.floor(r.d / DAY))).length || 1; const fail = TK.sum(rs.map((r) => r.to + r.ab)); return { scp, svc, rs, n: TK.sum(rs.map((r) => r.n)), fail, perDay: fail / days, lastDay: rs.length ? rs[rs.length - 1].to + rs[rs.length - 1].ab : 0, rate: TK.sum(rs.map((r) => r.n)) ? fail / TK.sum(rs.map((r) => r.n)) : NaN, toShare: fail ? TK.sum(rs.map((r) => r.to)) / fail : NaN }; });
    const base = TK.median(inG.map((g) => g.rate));
    inG.forEach((g) => (g.bad = g.rate > 3 * base && g.rate > 0.005));
    const rank = out.map((r) => ({ name: `${r.partner || r.route} · ${r.type || "route"}`, sub: r.diag === "FAULT" ? "blocking far above Erlang B" : r.diag === "CAPACITY" ? "congestion matches Erlang B" : r.why, v: r.lostDay, tag: r.diag, r })).concat(inG.filter((g) => g.bad).map((g) => ({ name: `${g.svc} · ${g.scp}`, sub: `CAMEL dialogues ${g.toShare > 0.5 ? "timing out" : "failing"}`, v: g.perDay, tag: "IN FAILURE", g }))).sort((a, b) => b.v - a.v);
    return { out, inG, rank, gos, margin };
  }

  const TAGC = { CAPACITY: "var(--amber)", FAULT: "var(--red)", "IN FAILURE": "var(--purple)", HEALTHY: "var(--green)", "NO CIRCUIT COUNT": "var(--muted)", "NO TRAFFIC FIGURE": "var(--muted)" };
  function rankSvg(res) { return TK.viz.bars(res.rank.slice(0, 7).map((x, i) => ({ label: x.name, sub: x.sub, value: x.v, text: TK.fmt(x.v), tag: x.tag, tagColor: TAGC[x.tag], color: TAGC[x.tag], focus: x.tag === "FAULT" && !res.rank.slice(0, i).some((y) => y.tag === "FAULT") })), { lw: 300, tagw: 150 }); }
  function hourSvg(res, r) {
    const xl = r.byHour.map((h) => String(h.hh).padStart(2, "0") + ":00");
    return TK.viz.line([{ name: "Measured blocking %", values: r.byHour.map((h) => (h.att ? (100 * h.of) / h.att : NaN)), color: "var(--red)" }, { name: `Erlang B for ${r.inst} circuits`, values: r.byHour.map((h) => (r.inst > 0 && h.att ? 100 * TK.erlangB(h.erl / Math.max(1e-9, 1 - h.of / h.att), r.inst) : NaN)), color: "var(--teal)", dash: "6 4" }], xl, { ylabel: `${r.partner || r.route} · blocking % by hour of day (UTC)`, legend: true, h: 260, ymin: 0 });
  }
  function causeSvg(r) { return TK.viz.bars(r.causes.filter(([c]) => c >= 32).slice(0, 6).map(([c, n]) => { const l = TK.std.lookup("Q850", c); return { label: `Q.850 #${c}`, sub: l.name, value: n, text: TK.fmt(n), color: c === 34 || c === 42 || c === 44 ? "var(--red)" : "var(--teal)" }; }), { lw: 300 }); }
  function findings(res) {
    const f = res.rank.filter((x) => x.tag !== "HEALTHY").map((x) => x.r ? { t: `${x.r.partner || x.r.route} (${x.r.route}): ${x.tag.toLowerCase()}, ${TK.fmt(x.v)} lost calls per day`, x: `${x.r.why}. Busy hour ${String(x.r.bh).padStart(2, "0")}:00 UTC${Number.isFinite(x.r.offered) ? `, ${TK.fmt(x.r.offered, 0)} Erl offered` : ""}.${x.r.diag === "CAPACITY" ? ` ${x.r.need} circuits meet your ${res.gos} % target: add ${x.r.add}.` : x.r.diag === "FAULT" ? " Restore the circuits that are out of service first. More circuits would not cure it." : ""}`, ref: x.r.causes.some(([c]) => c >= 32) ? x.r.causes.filter(([c]) => c >= 32).slice(0, 2).map(([c, n]) => `Q.850 #${c} ${TK.std.lookup("Q850", c).name} ×${TK.fmt(n)}`).join(" · ") + " · ITU-T Q.850" : "", tone: x.tag === "FAULT" ? "red" : "amber" } : { t: `${x.g.svc} on ${x.g.scp}: IN failure, ${TK.fmt(x.v)} failed dialogues per day`, x: `${TK.pct(x.g.rate, 1)} of dialogues failed over the period (${TK.pct(x.g.toShare, 0)} of them timeouts), ${TK.fmt(x.g.lastDay)} on the last day. The middle value of your services is ${TK.pct(TK.median(res.inG.map((g) => g.rate)), 2)}.`, ref: "CAMEL dialogues: check the SCP and the signalling path to it", tone: "red" });
    const ok = res.out.filter((r) => r.diag === "HEALTHY"); if (ok.length) f.push({ t: `${ok.length} route${ok.length === 1 ? "" : "s"} within prediction`, x: ok.map((r) => `${r.partner || r.route} ${TK.fmt(r.lostDay)} lost/day`).join(" · "), tone: "green" });
    return f;
  }
  function render(res, el) {
    const lost = TK.sum(res.rank.filter((x) => x.tag !== "HEALTHY").map((x) => x.v));
    el.append(TK.ui.tiles([
      { k: "Lost calls per day", v: TK.fmt(lost), d: "on routes and services needing action", state: lost ? "bad" : "good" },
      { k: "Need circuits", v: String(res.out.filter((r) => r.diag === "CAPACITY").length), d: res.out.filter((r) => r.diag === "CAPACITY").map((r) => `${r.partner} +${r.add}`).join(", ") || "none", state: "warn" },
      { k: "Need repair", v: String(res.out.filter((r) => r.diag === "FAULT").length), d: res.out.filter((r) => r.diag === "FAULT").map((r) => r.partner || r.route).join(", ") || "none", state: res.out.some((r) => r.diag === "FAULT") ? "bad" : "good" },
      { k: "IN services failing", v: String(res.inG.filter((g) => g.bad).length), d: res.inG.filter((g) => g.bad).map((g) => `${g.svc} · ${g.scp}`).join(", ") || "none", state: res.inG.some((g) => g.bad) ? "bad" : "good" },
    ]));
    const rk = rankSvg(res); el.appendChild(TK.ui.card("Lost calls per day and what they need", rk, { svg: rk, png: "Route_Lost_Calls", src: "calls or dialogues lost per day · diagnosis on the right" }));
    el.appendChild(TK.ui.findings(findings(res)));
    const box = TK.h("div"); const sel = TK.h("select", { id: "rsel", style: { border: "1px solid var(--line)", borderRadius: "8px", padding: "6px 8px", background: "var(--surface)" }, onchange: (e) => draw(e.target.value) }, res.out.map((r) => TK.h("option", { value: r.route }, `${r.partner || r.route} · ${r.diag.toLowerCase()}`)));
    const draw = (rt) => { box.innerHTML = ""; const r = res.out.find((x) => x.route === rt) || res.out[0]; const h = hourSvg(res, r); box.appendChild(TK.ui.card(`${r.partner || r.route}: measured blocking against Erlang B`, h, { svg: h, png: "Blocking_vs_ErlangB", src: `${r.inst || "?"} circuits installed${r.insv > 0 && r.insv < r.inst ? `, ${r.insv} in service` : ""}` })); const c = causeSvg(r); box.appendChild(TK.ui.card(`${r.partner || r.route}: release causes`, c, { svg: c, png: "Release_Causes", src: "ITU-T Q.850 · failure classes only (normal class 1 to 31 left out)" })); };
    const first = (res.out.find((r) => r.diag === "FAULT") || res.out[0]).route; sel.value = first;
    el.append(TK.h("div.actions", { style: { marginTop: "0", marginBottom: "12px" } }, TK.h("label.setting", { for: "rsel" }, "Route"), sel), box); draw(first);
    el.appendChild(TK.ui.card("Every route", TK.ui.table(["Route", "Partner", "Busy hour", "Offered Erl", "Circuits", "In service", "Measured", "Erlang B", "Lost/day", "Diagnosis"], res.out.map((r) => [r.route, r.partner, String(r.bh).padStart(2, "0") + ":00", Number.isFinite(r.offered) ? TK.fmt(r.offered, 0) : "–", r.inst || "–", r.insv || "–", TK.fmt(100 * r.meas, 2) + " %", Number.isFinite(r.pred) ? TK.fmt(100 * r.pred, 2) + " %" : "–", Math.round(r.lostDay), TK.ui.pill(r.diag.toLowerCase(), r.diag === "FAULT" ? "red" : r.diag === "CAPACITY" ? "amber" : r.diag === "HEALTHY" ? "green" : "gray")]))));
  }

  TK.tool({
    code: "CO-08", name: "CS Route Analyser", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Sets the blocking measured on each voice route against what Erlang B gives for its circuits, so that a route short of circuits is told apart from one with a fault.",
    intro: "Load route traffic from your MSC servers and the route list with circuit counts. The busy hour is found per route and Erlang B is worked out for the traffic offered in it. Release causes and CAMEL or IN dialogues add the reason.",
    /* page text */
    who: "For circuit switched core, interconnect and voice planning engineers.",
    seo: "Compare measured blocking on MSC routes with Erlang B for the circuits installed. See which routes need circuits, which need repair and the calls lost.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["Erlang B assumes calls arrive at random and blocked calls do not try again. Heavy redialling makes real traffic look larger than it is.", "The busy hour is the hour of the day with the most carried traffic on average over your days, in UTC.", "An IN service is called failing when more than 0.5 % of its dialogues fail and that is over three times the middle value of your services.", "Routes that overflow to each other are judged one by one, not as a group."],
    sources: [["ITU-T Q.850", "https://www.itu.int/rec/T-REC-Q.850", "release cause values, such as 34, no circuit or channel available"], ["ITU-T E.520", "https://www.itu.int/rec/T-REC-E.520", "circuits needed on routes without overflow"], ["3GPP TS 23.078", "https://www.3gpp.org/dynareport/23078.htm", "CAMEL dialogues"]],
    verdict: (r) => { const cap = r.out.filter((x) => x.diag === "CAPACITY"), flt = r.out.filter((x) => x.diag === "FAULT"), inb = r.inG.filter((g) => g.bad), nm = (x) => x.partner || x.route, s = []; if (flt.length) s.push(flt.slice(0, 2).map((x) => `<b>${nm(x)}</b> needs a repair: it blocks ${TK.fmt(100 * x.meas, 1)} % of calls where Erlang B gives ${TK.fmt(100 * x.pred, 1)} %${x.insv > 0 && x.insv < x.inst ? `, with ${TK.fmt(x.insv)} of ${TK.fmt(x.inst)} circuits in service` : ""}`).join("; ") + "."); if (cap.length) s.push(cap.slice(0, 3).map((x) => `<b>${nm(x)}</b> needs ${TK.fmt(x.add)} more circuit${x.add === 1 ? "" : "s"}`).join(", ") + ` for ${r.gos} % blocking.`); if (inb.length) s.push(`${inb.map((g) => `${g.svc} on ${g.scp}`).join(", ")} fails ${TK.pct(inb[0].rate, 1)} of its dialogues.`); const n = r.out.filter((x) => x.diag.startsWith("NO ")).length; if (n) s.push(`${n} route${n === 1 ? "" : "s"} could not be judged.`); return s.length ? s.join(" ") : `All <b>${r.out.length}</b> routes block no more than Erlang B gives for their circuits, and none is over ${r.gos} % in its busy hour.`; },
    facts: (r) => { const f = (d) => r.out.filter((x) => x.diag === d), w = r.out.slice().sort((a, b) => b.lostDay - a.lostDay)[0], bad = r.inG.filter((g) => g.bad); return { routes: r.out.length, capacity: f("CAPACITY").map((x) => `${x.route}+${x.add}`).sort().join(" "), fault: f("FAULT").map((x) => x.route).sort().join(" "), not_judged: r.out.filter((x) => x.diag.startsWith("NO ")).map((x) => x.route).sort().join(" "), most_lost: w.route, lost_per_day: w.lostDay, busy_hour: w.bh, offered: w.offered, blocking: w.meas, erlang_b: Number.isFinite(w.pred) ? w.pred : -1, in_failing: bad.map((g) => `${g.svc} ${g.scp}`).sort().join(", "), in_failed_per_day: TK.sum(bad.map((g) => g.perDay)) }; },
    /* end page text */
    inputs: [
      { id: "traffic", name: "Route traffic statistics", get: "MSC server element manager", fmt: "CSV in 15-minute or hourly rows: route, attempts, overflow, carried Erlangs", accept: ".csv,.xlsx,.zip,.txt" },
      { id: "causes", name: "Release cause statistics", get: "Same managers", fmt: "CSV: route, Q.850 cause, count", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "routes", name: "Route list with circuits", get: "MSC configuration export", fmt: "CSV: route, partner, circuits installed, circuits in service", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "inst", name: "CAMEL and IN statistics", get: "SCP or IN platform", fmt: "CSV: date, platform, service, dialogues, timeouts, aborts", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "gos", name: "Grade of service target", get: "Your dimensioning rules", fmt: "Busy-hour blocking allowed per route", field: { type: "number", value: 1, unit: "%", step: 0.1, min: 0.01, sample: true } },
      { id: "margin", name: "Blocking above prediction that means a fault", get: "Your operations practice", fmt: "Points of measured blocking above Erlang B", field: { type: "number", value: 2, unit: "pt", step: 0.5, min: 0.1, sample: true } },
    ],
    steps: ["Integrity check", "Time to UTC", "Causes decoded", "Busy hour found", "Erlang B applied", "Gaps flagged"],
    miss: "A route without a circuit count is flagged and not judged. A traffic file without carried Erlangs still gives lost calls and blocking, but no comparison with Erlang B.",
    sample, run, render,
    deliver: [
      { name: "Route_Lost_Calls", fmt: ["xlsx", "png"], desc: "Lost calls, busy hour, blocking and diagnosis per route, with every release cause.", make: async (res, f) => f === "png" ? (await TK.svgRaster(rankSvg(res), "png")).bytes : TK.xlsx.write([{ name: "Routes", headers: ["Route", "MSC", "Partner", "Signalling", "Busy hour (UTC)", "Offered Erl", "Circuits installed", "In service", "Measured blocking %", "Erlang B %", "Lost calls per day", "Diagnosis", "Why"], rows: res.out.map((r) => [r.route, r.msc, r.partner, r.type, r.bh, Number.isFinite(r.offered) ? +r.offered.toFixed(1) : "", r.inst || "", r.insv || "", +(100 * r.meas).toFixed(3), Number.isFinite(r.pred) ? +(100 * r.pred).toFixed(3) : "", Math.round(r.lostDay), r.diag, r.why]), flagCol: 11 }, { name: "Causes", headers: ["Route", "Q.850 cause", "Meaning", "Count"], rows: res.out.flatMap((r) => r.causes.map(([c, n]) => [r.route, c, TK.std.lookup("Q850", c).name, n])) }], { title: "Route lost calls" }) },
      { name: "Circuit_Plan", fmt: ["xlsx"], desc: "Circuits needed per route for your blocking target, and the method in words.", make: async (res) => TK.xlsx.write([{ name: "Circuit plan", headers: ["Route", "Partner", "Busy-hour offered Erl", "Circuits installed", "In service", `Circuits for ${res.gos} % blocking`, "Add", "Action"], rows: res.out.map((r) => [r.route, r.partner, Number.isFinite(r.offered) ? +r.offered.toFixed(1) : "", r.inst || "", r.insv || "", Number.isFinite(r.need) ? r.need : "", r.diag === "CAPACITY" ? r.add : 0, r.diag === "CAPACITY" ? `Add ${r.add} circuits` : r.diag === "FAULT" ? `Repair: ${r.insv > 0 && r.insv < r.inst ? r.inst - r.insv + " circuits out of service" : "blocking far above prediction"}` : r.diag === "NO CIRCUIT COUNT" ? "Give the circuit count" : r.diag === "NO TRAFFIC FIGURE" ? "Export carried Erlangs" : "No change"]) }, { name: "Method", headers: ["Step", "How"], rows: [["Busy hour", "Hour of day with the highest mean carried Erlangs over the week"], ["Offered traffic", "Carried Erlangs ÷ (1 − measured busy-hour blocking)"], ["Prediction", "Erlang B blocking for the offered traffic on the installed circuits"], ["Circuits needed", `Smallest circuit count with Erlang B blocking at or below ${res.gos} %`]] }], { title: "Circuit plan" }) },
      { name: "IN_Failure_Report", fmt: ["pdf"], desc: "Failed CAMEL and IN dialogues per service, platform and day.", make: async (res, f) => {
        const days = TK.uniq(res.inG.flatMap((g) => g.rs.map((r) => r.d))).sort((a, b) => a - b);
        const svg = TK.viz.line(res.inG.map((g) => ({ name: `${g.svc} · ${g.scp}`, values: days.map((d) => { const r = g.rs.find((x) => x.d === d); return r ? r.to + r.ab : NaN; }), color: g.bad ? "var(--red)" : undefined })), days.map((d) => TK.fmtTime(d, { dateOnly: true }).slice(5)), { ylabel: "Failed CAMEL/IN dialogues per day", legend: true, h: 260 });
        return TK.makeDoc({ title: "IN failure report", subtitle: "CAMEL and IN dialogues per service and platform", meta: TK.reportMeta(TK.S.ctx), blocks: [{ callout: { text: res.inG.filter((g) => g.bad).map((g) => `${g.svc} on ${g.scp}: ${TK.pct(g.rate, 1)} of dialogues failed`).join("; ") || "No IN service failing.", tone: res.inG.some((g) => g.bad) ? "red" : "green" } }, { svg, caption: "Per day, UTC" }, { table: { headers: ["Service", "Platform", "Dialogues", "Failed", "Failed %", "Timeouts share", "Status"], rows: res.inG.map((g) => [g.svc, g.scp, g.n, g.fail, TK.pct(g.rate, 2), TK.pct(g.toShare, 0), g.bad ? "FAILING" : "ok"]), flagCol: 6 } }, { h: "Next step" }, { bullets: ["Check the SCP's load and the TCAP path to it for the days marked.", "A prepaid call whose dialogue times out is either refused or let through without charge, depending on the default handling you set."] }] }, f);
      } },
    ],
    money: { terms: [{ id: "a", label: "Lost calls per day", auto: (res) => TK.sum(res.rank.filter((x) => x.tag !== "HEALTHY").map((x) => x.v)) || NaN }, { id: "b", label: "Revenue per call" }, { id: "c", label: "Days to fix" }, { id: "d", label: "Circuit spend avoided" }], ops: ["×", "×", "+"], expr: "a*b*c+d", result: "Value per month", note: "Lost calls per day come from your files. The other three figures are yours." },
    tech: ["Order circuits only on routes where the blocking matches Erlang B.", "Find circuits that went out of service without an alarm: the blocking is far above what the installed count explains.", "Separate prepaid failures on the IN platform from congestion on the route."],
  });
})();
