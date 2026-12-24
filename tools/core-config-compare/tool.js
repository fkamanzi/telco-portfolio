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
/* CO-14 Core Config Compare */
(function () {
  const AFTER = "2026-10-10", BEFORE = "2026-10-02";
  function mmeXml(name, o) {
    const peers = o.hss.map((h, i) => `   <peer><name>${h}</name><host>${h.toLowerCase()}.epc.mnc001.mcc001.3gppnetwork.org</host><realm>epc.mnc001.mcc001.3gppnetwork.org</realm><priority>${i + 1}</priority></peer>`).join("\n");
    const gws = o.imsGw.map((g) => `     <gateway>${g}</gateway>`).join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>
<config node="${name}" exported="${o.date}T02:00:00+02:00">
 <system><node-name>${name}</node-name><management-address>10.0.${name.endsWith("1") ? 1 : 2}.10</management-address><release>sample-R23.1</release></system>
 <s1-mme><local-address>10.10.${name.endsWith("1") ? 1 : 2}.10</local-address><sctp-heartbeat-interval>30</sctp-heartbeat-interval></s1-mme>
 <s6a>
  <peers>
${peers}
  </peers>
  <watchdog-interval>30</watchdog-interval>
 </s6a>
 <sgs><association><msc>MSC-1</msc></association><association><msc>MSC-2</msc></association></sgs>
 <gateway-selection>
  <apn><name>internet</name><resolution>dns</resolution><gateways><gateway>PGW-1</gateway><gateway>PGW-2</gateway></gateways></apn>
  <apn><name>ims</name><resolution>static</resolution><gateways>
${gws}
  </gateways></apn>
 </gateway-selection>
 <security><ciphering-algorithms>EEA2;EEA1;EEA0</ciphering-algorithms><integrity-algorithms>EIA2;EIA1</integrity-algorithms></security>
 <overload-control><enabled>${o.olc ? "true" : "false"}</enabled><reject-threshold-pct>90</reject-threshold-pct></overload-control>
 <logging><level>${o.log}</level></logging>
 <licence-file encoding="base64">${btoa(name + " licence blob " + o.date).repeat(3)}</licence-file>
</config>
`;
  }
  const amfJson = (name, date) => JSON.stringify({ node: name, exported: date, system: { "node-name": name, "management-address": `10.0.${name.endsWith("1") ? 11 : 12}.10` }, nrf: { uri: "https://nrf-1.5gc.mnc001.mcc001.3gppnetwork.org", "heartbeat-timer": 60 }, guami: { "amf-region-id": 1, "amf-set-id": 1, "amf-pointer": name.endsWith("1") ? 1 : 2 }, "smf-selection": { mode: "nrf" }, "overload-control": { enabled: true } }, null, 1);

  function sample() {
    return {
      cfg: [{ name: `MME-1_${AFTER}.xml`, data: mmeXml("MME-1", { date: AFTER, hss: ["HSS-1", "HSS-2"], imsGw: ["PGW-1", "PGW-2"], olc: true, log: "info" }) }, { name: `MME-2_${AFTER}.xml`, data: mmeXml("MME-2", { date: AFTER, hss: ["HSS-1"], imsGw: ["PGW-1"], olc: false, log: "debug" }) }, { name: `AMF-1_${AFTER}.json`, data: amfJson("AMF-1", AFTER) }, { name: `AMF-2_${AFTER}.json`, data: amfJson("AMF-2", AFTER) }],
      before: [{ name: `MME-1_${BEFORE}.xml`, data: mmeXml("MME-1", { date: BEFORE, hss: ["HSS-1"], imsGw: ["PGW-1", "PGW-2"], olc: true, log: "info" }) }, { name: `MME-2_${BEFORE}.xml`, data: mmeXml("MME-2", { date: BEFORE, hss: ["HSS-1"], imsGw: ["PGW-1"], olc: false, log: "info" }) }],
      pairs: [{ name: "core_pairs.csv", data: "pair,node_a,node_b,may_differ\nMME pool A,MME-1,MME-2,*node-name*;*management-address*;*local-address*;*exported*;*licence-file*\nAMF set 1,AMF-1,AMF-2,*node-name*;*management-address*;*amf-pointer*;*exported*" }],
    };
  }

  /* a small XML reader, enough for configuration exports: elements, attributes, text, CDATA, comments; it stops on a wrong nesting */
  function readXml(txt) {
    const ent = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e) => (e[0] === "#" ? String.fromCodePoint(/^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[e.toLowerCase()]));
    const top = { localName: "", attributes: [], children: [], text: "" }, stack = [top], re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/\s*([^\s>]+)\s*>|<([^\s\/>!?]+)((?:\s+[^\s=>\/]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g; let m, at = 0;
    while ((m = re.exec(txt))) {
      if (m.index !== at) throw new Error("not well formed"); at = re.lastIndex; const cur = stack[stack.length - 1];
      if (m[1] !== undefined) cur.text += m[1]; else if (m[6] !== undefined) cur.text += ent(m[6]);
      else if (m[2]) { if (stack.length < 2 || cur.tag !== m[2]) throw new Error("not well formed"); stack.pop(); }
      else if (m[3]) { const el = { tag: m[3], localName: m[3].split(":").pop(), attributes: [], children: [], text: "" }; (m[4] || "").replace(/([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g, (x, k, a, b) => { el.attributes.push({ name: k, value: ent(a !== undefined ? a : b) }); return ""; }); cur.children.push(el); if (!m[5]) stack.push(el); }
    }
    if (at !== txt.length || stack.length !== 1 || top.children.length !== 1) throw new Error("not well formed");
    return top.children[0];
  }

  /* flatten any export to path -> value; list entries keyed by their name/id child so order does not matter */
  function flatten(f) {
    const out = new Map(); const unparsed = []; const txt = f.text();
    const keyOf = (o) => (o && typeof o === "object" ? o.name || o.id || o.key || o.msc || o.host : null);
    if (f.kind === "json") {
      let j; try { j = JSON.parse(txt); } catch (e) { unparsed.push({ section: "(whole file)", why: "JSON could not be parsed" }); return { out, unparsed }; }
      const walk = (v, p) => { if (Array.isArray(v)) v.forEach((x, i) => walk(x, `${p}[${keyOf(x) || i}]`)); else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, p ? `${p}/${k}` : k); else out.set(p, String(v)); };
      walk(j, ""); return { out, unparsed };
    }
    if (f.kind === "xml" || /^\s*</.test(txt)) {
      let root; try { root = readXml(txt.replace(/^\uFEFF/, "").trim()); } catch (e) { unparsed.push({ section: "(whole file)", why: "XML could not be parsed" }); return { out, unparsed }; }
      const walk = (el, p) => {
        const kids = el.children; const counts = {}; kids.forEach((k) => (counts[k.localName] = (counts[k.localName] || 0) + 1));
        for (const a of el.attributes) if (p && !/^xmlns/.test(a.name)) out.set(`${p}/@${a.name}`, a.value);
        if (!kids.length) { const v = el.text.trim(), enc = el.attributes.find((a) => a.name === "encoding"); if (/base64|binary/i.test(enc ? enc.value : "") || (v.length > 120 && /^[A-Za-z0-9+/=\s]+$/.test(v))) unparsed.push({ section: p, why: "binary or encoded content, not compared" }); else out.set(p, v); return; }
        for (const k of kids) {
          const nm = k.children.length ? k.children.find((c) => !c.children.length && /^(name|id|key|msc|host)$/i.test(c.localName)) : null;
          const listy = counts[k.localName] > 1 || el.localName === k.localName + "s" || el.localName === k.localName + "es";
          const id = nm ? `[${nm.text.trim()}]` : listy ? `[${k.children.length ? kids.filter((x) => x.localName === k.localName).indexOf(k) : k.text.trim()}]` : "";
          walk(k, `${p}/${k.localName}${id}`);
        }
      };
      walk(root, root.localName); return { out, unparsed };
    }
    let sec = "";
    txt.split(/\r?\n/).forEach((l, i) => { const s = l.trim(); if (!s || /^[#;!]/.test(s)) return; const m = /^\[(.+)\]$/.exec(s); if (m) { sec = m[1]; return; } const kv = /^([^=:]+?)\s*[=:]\s*(.*)$/.exec(s); if (kv) out.set(`${sec ? sec + "/" : ""}${kv[1].trim()}`, kv[2].trim()); else unparsed.push({ section: `${sec || "line"} ${i + 1}`, why: "line not in key = value form" }); });
    return { out, unparsed };
  }
  const nodeOfName = (n) => { const m = /([A-Za-z]+-?\d+)/.exec(n); return m ? m[1].toUpperCase() : n.replace(/\.[^.]+$/, ""); };
  const dateOfName = (n) => { const m = /(\d{4})-?(\d{2})-?(\d{2})/.exec(n); return m ? `${m[1]}-${m[2]}-${m[3]}` : ""; };
  const IMPACT = [[3, "failover critical", /peer|neighbo|link|route|association|pool|selection|gateway|apn|dnn|hss|udm|pcrf|pcf|nrf|overload|failover|redundan|heartbeat|watchdog|guami|region|set-id/i], [2, "service", /qos|policy|charging|security|cipher|integrity|auth|timer|threshold/i], [1, "low", /log|trace|description|label|comment|alias|debug/i]];
  const impactOf = (p) => { for (const [w, lab, re] of IMPACT) if (re.test(p)) return { w, lab }; return { w: 2, lab: "service" }; };
  const glob = (pat) => new RegExp("^" + pat.trim().replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*") + "$", "i");

  function compare(A, B, may, nA, nB) {
    const diffs = []; const keys = TK.uniq(Array.from(A.keys()).concat(Array.from(B.keys())));
    const skip = (p) => may.some((re) => re.test(p) || re.test(p.split("/").pop()));
    const norm = (v, n) => String(v).replace(new RegExp(n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi"), "§");
    let same = 0, intended = 0;
    for (const k of keys) {
      if (skip(k)) { intended++; continue; }
      const a = A.get(k), b = B.get(k);
      if (a !== undefined && b !== undefined && norm(a, nA) === norm(b, nB)) { same++; continue; }
      const im = impactOf(k);
      diffs.push({ path: k, a: a === undefined ? "(absent)" : a, b: b === undefined ? "(absent)" : b, kind: a === undefined ? "only on mate" : b === undefined ? "only on this node" : "different", w: im.w + (a === undefined || b === undefined ? 0.5 : 0), impact: im.lab });
    }
    return { diffs: diffs.sort((x, y) => y.w - x.w || x.path.localeCompare(y.path)), same, intended };
  }
  /* group list-entry paths so a missing peer shows once, not once per leaf */
  function group(diffs) {
    const g = new Map();
    for (const d of diffs) { const m = /^(.*\[[^\]]+\])\/?/.exec(d.path); const key = (d.kind !== "different" && m ? m[1] : d.path) + "|" + d.kind; if (!g.has(key)) g.set(key, Object.assign({}, d, { path: key.split("|")[0], leaves: [] })); g.get(key).leaves.push(d); }
    return Array.from(g.values()).sort((x, y) => y.w - x.w);
  }

  async function run(ctx) {
    const F = ctx.files;
    const cf = await TK.core.expand(ctx, F.cfg);
    if (cf.length < 2) ctx.fail("Configuration exports of both nodes of a pair are needed.", [{ what: "Configuration exports, both mates", how: "From the core element manager or a node backup, full configuration, as exported (XML, JSON or key = value text), one file per node named with the node." }]);
    ctx.step(0, "run");
    const nodes = new Map(); const unparsed = [];
    for (const f of cf) { const n = nodeOfName(f.name); const r = flatten(f); nodes.set(n, { file: f.name, date: dateOfName(f.name), map: r.out, broken: r.unparsed.some((u) => u.section === "(whole file)") }); r.unparsed.forEach((u) => unparsed.push(Object.assign({ node: n, file: f.name }, u))); ctx.log(`${f.name}: node ${n} · ${TK.fmt(r.out.size)} items${r.unparsed.length ? ` · ${r.unparsed.length} section(s) not compared` : ""}`); }
    ctx.step(0, "ok", `${cf.length} export(s) · ${nodes.size} node(s)`);
    ctx.step(1, unparsed.length ? "warn" : "ok", `${TK.fmt(TK.sum(Array.from(nodes.values()).map((n) => n.map.size)))} items read with their names as exported`);
    // pairs
    let pairs = [];
    for (const f of F.pairs || []) { const tb = await f.table(); const pi = tb.idx([/^pair|name/i]), ai = tb.idx([/node[ _]?a|^a$|primary|node1/i]), bi = tb.idx([/node[ _]?b|^b$|mate|secondary|node2/i]), mi = tb.idx([/may|differ|exclude|intended/i]); tb.rows.forEach((r) => pairs.push({ name: pi >= 0 ? r[pi] : `${r[ai]} / ${r[bi]}`, a: String(r[ai]).trim().toUpperCase(), b: String(r[bi]).trim().toUpperCase(), may: mi >= 0 ? String(r[mi]).split(/[;|]/).filter(Boolean).map(glob) : [] })); }
    if (!pairs.length) { const ns = Array.from(nodes.keys()).sort(); const byType = TK.groupBy(ns, (n) => n.replace(/-?\d+$/, "")); for (const [t, list] of byType) for (let i = 0; i + 1 < list.length; i += 2) pairs.push({ name: `${t} pair`, a: list[i], b: list[i + 1], may: [/name/i, /address/i, /exported/i] }); ctx.log("No pair list: nodes paired by type and number; names and addresses set aside", "w"); }
    pairs = pairs.filter((p) => nodes.has(p.a) && nodes.has(p.b));
    const bad = Array.from(nodes.entries()).filter(([, n]) => n.broken); pairs = pairs.filter((p) => !bad.some(([n]) => n === p.a || n === p.b));
    if (bad.length && !pairs.length) ctx.fail(`${bad.map(([, n]) => n.file).join(", ")} could not be read, so no pair can be compared.`, [{ what: "A complete export", how: "Export the node again. The file ends early or its tags do not match." }]);
    if (bad.length) ctx.log(`${bad.map(([, n]) => n.file).join(", ")}: not readable, its pair is left out`, "w");
    if (!pairs.length) ctx.fail("No pair found among the exports.", [{ what: "Pair list", how: "CSV with pair, node A, node B and the fields that may differ; node names must match the export file names." }]);
    ctx.step(2, "ok", `${pairs.length} pair(s) · ${TK.sum(pairs.map((p) => p.may.length))} intended-difference pattern(s) set aside`);
    const res = pairs.map((p) => { const c = compare(nodes.get(p.a).map, nodes.get(p.b).map, p.may, p.a, p.b); return Object.assign({}, p, c, { groups: group(c.diffs) }); });
    ctx.step(3, "ok", res.map((r) => `${r.a} vs ${r.b}: ${r.groups.length} difference(s), ${TK.fmt(r.same)} equal`).join(" · "));
    ctx.step(4, "ok", "Ranked by failover impact: peers, routes and selection first, then service, then logging");
    // before / after
    const deltas = [];
    for (const f of await TK.core.expand(ctx, F.before)) { const n = nodeOfName(f.name); const cur = nodes.get(n); if (!cur) { ctx.log(`${f.name}: no current export for ${n}; skipped`, "w"); continue; } const r = flatten(f); const c = compare(r.out, cur.map, [/exported/i, /licence/i], n, n); c.diffs.forEach((d) => deltas.push({ node: n, path: d.path, before: d.a, after: d.b, kind: d.kind === "only on mate" ? "added" : d.kind === "only on this node" ? "removed" : "changed", from: dateOfName(f.name), to: cur.date })); ctx.log(`${f.name}: before snapshot of ${n} · ${c.diffs.length} item(s) changed since`); }
    // changes applied on one node but not its mate
    for (const r of res) for (const g of r.groups) { const onA = deltas.some((d) => d.node === r.a && g.leaves.some((l) => l.path === d.path)), onB = deltas.some((d) => d.node === r.b && g.leaves.some((l) => l.path === d.path)); g.change = onA && !onB ? `changed on ${r.a} since ${deltas.find((d) => d.node === r.a).from}, not on ${r.b}` : onB && !onA ? `changed on ${r.b}, not on ${r.a}` : ""; if (g.change) g.w += 0.25; }
    res.forEach((r) => r.groups.sort((x, y) => y.w - x.w));
    ctx.step(5, unparsed.length ? "warn" : "ok", unparsed.length ? `${unparsed.length} section(s) not compared: ${TK.uniq(unparsed.map((u) => u.section.split("/").pop())).join(", ")}` : "Every section parsed");
    return { res, deltas, unparsed, nodes };
  }

  const short = (p) => p.replace(/^config\//, "").replace(/\//g, " › ");
  function diffSvg(r) {
    const rows = r.groups.slice(0, 8), tail = (p) => { const s = short(p).split(" › "); while (s.length > 2 && TK.viz.tw("… › " + s.join(" › "), 13, true) > 520) s.shift(); const t = s.join(" › "); return TK.viz.fit(t === short(p) ? t : "… › " + t, 13, true, 530); }; const w = 960, rh = 46, h = 50 + rows.length * rh; let s = `<text x="0" y="20" class="vl">Item</text><text x="570" y="20" class="vl">${TK.esc(r.a)}</text><text x="770" y="20" class="vl">${TK.esc(r.b)}</text>`;
    rows.forEach((g, i) => { const y = 34 + i * rh; const c = g.impact === "failover critical" ? "var(--red)" : g.impact === "service" ? "var(--amber)" : "var(--muted)"; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 6}" rx="8" fill="var(--surface)" stroke="${c}"/><rect x="0" y="${y}" width="6" height="${rh - 6}" rx="3" fill="${c}"/>`; const val = (x) => TK.viz.clip(x === "(absent)" ? "absent" : g.leaves.length > 1 && g.kind !== "different" ? "present" : x, 22); s += `<text x="16" y="${y + 17}" class="vl">${TK.esc(tail(g.path))}</text><text x="16" y="${y + 33}" class="vs">${TK.esc(g.impact + (g.change ? " · " + g.change : ""))}</text><text x="570" y="${y + 25}" class="vv">${TK.esc(val(g.a))}</text><text x="770" y="${y + 25}" class="vv" fill="${c}">${TK.esc(val(g.b))}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function split(r) { return TK.viz.split([{ label: `equal ${TK.fmt(r.same)}`, value: r.same, color: "var(--green)" }, { label: `set aside ${r.intended}`, value: r.intended, color: "var(--muted)" }, { label: `different ${r.diffs.length}`, value: Math.max(r.diffs.length, 0.001), color: "var(--red)" }]); }
  function findings(out) {
    const f = [];
    for (const r of out.res) {
      if (!r.groups.length) { f.push({ t: `${r.name}: ${r.a} and ${r.b} aligned`, x: `${TK.fmt(r.same)} items equal, ${r.intended} intended differences set aside.`, tone: "green" }); continue; }
      r.groups.slice(0, 4).forEach((g, i) => f.push({ t: `${r.name}: ${short(g.path)} is ${g.kind === "different" ? "different" : g.kind === "only on mate" ? `only on ${r.b}` : `only on ${r.a}`}`, x: `${r.a}: ${g.leaves.length > 1 ? g.leaves.map((l) => `${l.path.split("/").pop()}=${l.a}`).join(", ") : g.a} · ${r.b}: ${g.leaves.length > 1 ? g.leaves.map((l) => `${l.path.split("/").pop()}=${l.b}`).join(", ") : g.b}.${g.change ? " " + g.change[0].toUpperCase() + g.change.slice(1) + "." : ""}`, ref: `Impact: ${g.impact}`, tone: g.impact === "failover critical" ? "red" : "amber" }));
    }
    if (out.unparsed.length) f.push({ t: `${out.unparsed.length} section${out.unparsed.length === 1 ? "" : "s"} not compared`, x: out.unparsed.map((u) => `${u.node} ${u.section} (${u.why})`).join("; "), ref: "Compare these by hand if they matter", tone: "amber" });
    return f;
  }
  function render(out, el) {
    const crit = out.res.flatMap((r) => r.groups.filter((g) => g.impact === "failover critical"));
    el.append(TK.ui.tiles([
      { k: "Pairs compared", v: String(out.res.length), d: out.res.map((r) => `${r.a}/${r.b}`).join(" · "), state: "info" },
      { k: "Differences", v: String(TK.sum(out.res.map((r) => r.groups.length))), d: "intended ones set aside", state: TK.sum(out.res.map((r) => r.groups.length)) ? "bad" : "good" },
      { k: "Failover critical", v: String(crit.length), d: crit[0] ? short(crit[0].path).split(" › ").slice(-2).join(" › ") : "none", state: crit.length ? "bad" : "good" },
      { k: "Changes not on the mate", v: String(out.res.flatMap((r) => r.groups.filter((g) => g.change)).length), d: out.deltas.length ? `${out.deltas.length} item${out.deltas.length === 1 ? "" : "s"} changed since the before snapshots` : "add before snapshots", state: "warn" },
    ]));
    for (const r of out.res.filter((x) => x.groups.length)) { const d = diffSvg(r); el.appendChild(TK.ui.card(`${r.a} against its mate ${r.b}, largest failover impact first`, d, { svg: d, png: "Pair_Drift", src: "names as exported" })); }
    el.appendChild(TK.ui.findings(findings(out)));
    const r0 = out.res[0]; const sp = split(r0); el.appendChild(TK.ui.card(`${r0.a} and ${r0.b}, every item`, sp, { svg: sp, png: "Pair_Items", src: "equal, set aside as intended, different" }));
    if (out.deltas.length) el.appendChild(TK.ui.card("Before and after, per node", TK.ui.table(["Node", "Item", "Before", "After", "Change"], out.deltas.map((d) => [d.node, short(d.path), d.before, d.after, d.kind]))));
  }

  TK.tool({
    code: "CO-14", name: "Core Config Compare", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Compares the configuration of two nodes that must be able to replace each other, and lists what would be missing on the day one of them fails.",
    intro: "Load the configuration exports of both nodes of a pair, as they come. Fields that are meant to differ, such as names and addresses, are set aside with your pair list. The rest is compared item by item, and peers, routes and selection come first.",
    /* page text */
    who: "For core configuration, change and resilience teams.",
    seo: "Compare the configuration exports of two mated core nodes, set intended differences aside and list the peers, routes and settings missing on one side.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["Impact is judged from the item's name: peer, route, pool, overload and the like come first, then timers and security, then logging. Check the order against your design.", "It says that two nodes differ, not which one is right.", "It reads XML, JSON and plain key = value files. Command scripts with nested blocks are not understood.", "Before and after needs a dated export of the same node, with node and date in the file name."],
    sources: ["No standard is applied. The rule is the design of your own pair."],
    verdict: (o) => { const n = o.res.length, whole = o.unparsed.filter((u) => u.section === "(whole file)"), all = o.res.flatMap((r) => r.groups.map((g) => ({ r, g }))), c = all.filter((x) => x.g.impact === "failover critical"), un = whole.length ? ` ${whole.map((u) => u.file).join(", ")} could not be read, so that pair is not judged.` : o.unparsed.length ? ` ${o.unparsed.length} section${o.unparsed.length === 1 ? "" : "s"} could not be compared.` : ""; if (!all.length) return `No difference beyond the intended ones in <b>${n} pair${n === 1 ? "" : "s"}</b>, over ${TK.fmt(TK.sum(o.res.map((r) => r.same)))} items.${un}`; const f = all[0], where = f.g.kind === "different" ? `${f.r.a} has ${f.g.a} and ${f.r.b} has ${f.g.b}` : `is on ${f.g.kind === "only on mate" ? f.r.b : f.r.a} and not on ${f.g.kind === "only on mate" ? f.r.a : f.r.b}`, ch = all.filter((x) => x.g.change).length; return `<b>${all.length} difference${all.length === 1 ? "" : "s"}</b> in ${n} pair${n === 1 ? "" : "s"}, ${c.length} of them critical for a failover. First comes <b>${short(f.g.path)}</b>${f.g.kind === "different" ? ": " : ", which "}${where}.${ch ? ` ${ch} came${ch === 1 ? "" : ""} from ${ch === 1 ? "a change" : "changes"} made on one node only.` : ""}${un}`; },
    facts: (o) => ({ items: TK.sum(Array.from(o.nodes.values()).map((n) => n.map.size)), equal: TK.sum(o.res.map((r) => r.same)), set_aside: TK.sum(o.res.map((r) => r.intended)), different_items: TK.sum(o.res.map((r) => r.diffs.length)), differences: o.res.flatMap((r) => r.groups.map((g) => `${r.b}:${g.path}`)).sort().join(" "), first: o.res[0].groups[0] ? o.res[0].groups[0].path : "", critical: o.res.flatMap((r) => r.groups).filter((g) => g.impact === "failover critical").length, changed_since: o.deltas.length, one_side_only: o.res.flatMap((r) => r.groups).filter((g) => g.change).length, not_compared: o.unparsed.length }),
    /* end page text */
    inputs: [
      { id: "cfg", name: "Configuration exports", get: "Core element manager or node backup", fmt: "One file per node, node name in the file name: XML, JSON or key = value", accept: ".xml,.json,.txt,.cfg,.conf,.zip" },
      { id: "before", name: "Before and after snapshots", get: "Same source, around each change", fmt: "Earlier exports of the same nodes, with node and date in the file name", accept: ".xml,.json,.txt,.cfg,.conf,.zip", optional: true },
      { id: "pairs", name: "Pair list and intended differences", get: "Core team", fmt: "CSV: pair, node A, node B, patterns of fields that may differ", accept: ".csv,.xlsx,.txt", optional: true },
    ],
    steps: ["Integrity check", "Parsed per vendor", "Intended differences set aside", "Compared field by field", "Ranked by impact", "Unparsed sections listed"],
    miss: "Without a pair list, nodes are paired by type and number, and names and addresses are set aside. A section that cannot be read is listed by name and left out of the comparison.",
    sample, run, render,
    deliver: [
      { name: "Pair_Drift_Report", fmt: ["pdf", "xlsx"], desc: "Every difference with both values, impact and change history, and the sections not compared.", make: async (out, f) => {
        if (f === "xlsx") return TK.xlsx.write([{ name: "Differences", headers: ["Pair", "Node", "Mate", "Item (as exported)", "Node value", "Mate value", "Kind", "Impact", "Change history"], rows: out.res.flatMap((r) => r.groups.flatMap((g) => g.leaves.map((l) => [r.name, r.a, r.b, l.path, l.a, l.b, g.kind, g.impact, g.change || ""]))) }, { name: "Not compared", headers: ["Node", "File", "Section", "Why"], rows: out.unparsed.map((u) => [u.node, u.file, u.section, u.why]) }], { title: "Pair drift" });
        return TK.makeDoc({ title: "Pair drift report", subtitle: "Mated nodes compared item by item", meta: TK.reportMeta(TK.S.ctx), blocks: [{ callout: { text: out.res.map((r) => `${r.a} vs ${r.b}: ${r.groups.length} difference(s)${r.groups[0] ? `, first: ${short(r.groups[0].path)}` : ""}`).join(". ") + ".", tone: out.res.some((r) => r.groups.length) ? "red" : "green" } }].concat(out.res.filter((r) => r.groups.length).map((r) => ({ svg: diffSvg(r), caption: `${r.a} vs ${r.b}` })), [{ h: "Findings" }, { bullets: findings(out).map((x) => `${x.t}. ${x.x}`) }, { h: "Method" }, { bullets: ["Exports are flattened in their own structure; list entries are keyed by their name so order does not matter.", "Patterns from the pair list (and node names inside values) are set aside as intended differences.", "Impact classes: peers, links, routes, selection and overload first; then service; then logging.", "Encoded or binary sections are reported by name and not compared."] }]) }, f);
      } },
      { name: "Change_Delta", fmt: ["xlsx"], desc: "What changed on each node between the earlier export and the current one.", make: async (out) => TK.xlsx.write([{ name: "Delta", headers: ["Node", "Item (as exported)", "Before", "After", "Change", "Before snapshot", "After snapshot"], rows: out.deltas.map((d) => [d.node, d.path, d.before, d.after, d.kind, d.from, d.to]) }], { title: "Change delta" }) },
      { name: "Mate_Fix_List", fmt: ["txt"], desc: "A plain text list of the items to align, for the change request.", make: async (out) => { const L = ["Mate fix list", "Items to align, largest failover impact first. Decide for each which node is right, and apply it through your change procedure.", ""]; out.res.forEach((r) => { if (!r.groups.length) return; L.push(`${r.name}: bring ${r.b} in line with ${r.a}, or ${r.a} with ${r.b} where the mate is right`); r.groups.forEach((g, i) => { L.push(`${i + 1}. [${g.impact}] ${g.path}`); g.leaves.forEach((l) => L.push(`     ${l.path.split("/").pop()}: ${r.b} has ${l.b}; ${r.a} has ${l.a}`)); if (g.change) L.push(`     note: ${g.change}`); }); L.push(""); }); return L.join("\r\n"); } },
    ],
    money: { terms: [{ id: "a", label: "Failed failovers avoided per year" }, { id: "b", label: "Outage hours each" }, { id: "c", label: "Cost per outage hour" }, { id: "d", label: "Change rework saved" }], ops: ["×", "×", "+"], expr: "a*b*c+d", result: "Value per year", note: "All four figures are yours. The tool lists the differences and when each began, if you load the earlier exports." },
    tech: ["Check a pool or a set before a planned switch-over.", "Find a change that went in on one node and was forgotten on the other.", "Attach the difference list to the change record as proof that both nodes match."],
  });
})();
