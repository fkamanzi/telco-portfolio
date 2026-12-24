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
/* CO-06 Roaming Check */
(function () {
  const DAY = 86400000;
  const D1 = Date.UTC(2026, 9, 11), D0 = D1 - 14 * DAY;
  const P = [
    { tadig: "XXA03", name: "Partner 03", mnc: "003", gtp: ["192.0.2.0/26"], pub: "2025-11-12", v: 21 },
    { tadig: "XXA07", name: "Partner 07", mnc: "007", gtp: ["198.51.100.0/25", "203.0.113.64/27"], pub: "2026-09-28", v: 14, newRange: "203.0.113.64/27", from: 4 },
    { tadig: "XXB11", name: "Partner 11", mnc: "011", gtp: ["192.0.2.128/26"], pub: "2024-06-03", v: 6 },
    { tadig: "XXC18", name: "Partner 18", mnc: "118", oldMnc: "018", gtp: ["198.51.100.192/27"], pub: "2026-10-03", v: 9, from: 6 },
    { tadig: "XXD24", name: "Partner 24", mnc: "024", gtp: ["203.0.113.0/27"], pub: "2026-03-30", v: 11 },
  ];
  const realm = (mnc) => `epc.mnc${mnc}.mcc001.3gppnetwork.org`;

  function sample() {
    const R = TK.rng(606);
    const ir21 = P.map((p) => ({ name: `${p.tadig}_IR21_v${p.v}.xml`, data: `<?xml version="1.0" encoding="UTF-8"?>\n<IR21 tadig="${p.tadig}" organisation="${p.name}" published="${p.pub}" version="${p.v}">\n <NetworkInfo><PLMN mcc="001" mnc="${p.mnc}"/></NetworkInfo>\n <DiameterInterworking><Realm>${realm(p.mnc)}</Realm><EdgeAgentHost>dea1.${realm(p.mnc)}</EdgeAgentHost></DiameterInterworking>\n <PacketDataInterworking>${p.gtp.map((g) => `<GtpAddressRange>${g}</GtpAddressRange>`).join("")}<AutonomousSystem>${64500 + Number(p.mnc) % 30}</AutonomousSystem></PacketDataInterworking>\n <DnsInterworking><DnsServer>${p.gtp[0].replace(/\.\d+\/\d+$/, ".53")}</DnsServer></DnsInterworking>\n</IR21>\n` }));
    const routing = ["realm,next_hop,priority,comment", ...P.map((p) => `${realm(p.oldMnc || p.mnc)},ipx-dea-1,10,${p.name}`)].join("\n");
    const fw = ["rule_id,action,source_cidr,protocol,port,comment", ...P.flatMap((p, i) => p.gtp.filter((g) => g !== p.newRange).map((g, k) => `GRX-${100 + i * 10 + k},permit,${g},udp,2152,${p.name} GTP-U`)), ...P.flatMap((p, i) => p.gtp.filter((g) => g !== p.newRange).map((g, k) => `GRX-${200 + i * 10 + k},permit,${g},udp,2123,${p.name} GTP-C`))].join("\n");
    const st = ["date,partner_tadig,direction,procedure,attempts,successes"];
    for (let d = D0; d < D1; d += DAY) {
      const di = (d - D0) / DAY;
      for (const p of P) {
        for (const [dir, proc, base, ok] of [["inbound", "attach", 5200, 0.992], ["inbound", "data session", 4100, 0.985], ["outbound", "attach", 2600, 0.99], ["outbound", "data session", 2300, 0.981]]) {
          const vol = Math.round(base * (p.name === "Partner 03" ? 1.4 : p.name === "Partner 11" ? 0.6 : 1) * (0.9 + R() * 0.2));
          let r = ok + R.norm(0, 0.002);
          if (p.name === "Partner 07" && dir === "inbound" && proc === "data session" && di >= 14 - p.from) r = 0.11 + R() * 0.03;
          if (p.name === "Partner 18" && dir === "inbound" && di >= 14 - p.from) r = proc === "attach" ? 0.6 + R() * 0.03 : 0.57 + R() * 0.03;
          if (p.name === "Partner 11" && dir === "outbound") r -= 0.03;
          st.push([TK.fmtTime(d, { dateOnly: true }), p.tadig, dir, proc, vol, Math.round(vol * Math.min(1, r))].join(","));
        }
      }
    }
    const sums = ["date,partner_tadig,inbound_visitors,outbound_subscribers,inbound_data_mb", ...P.flatMap((p) => TK.range(14).map((i) => [TK.fmtTime(D0 + i * DAY, { dateOnly: true }), p.tadig, Math.round(1800 * (0.9 + R() * 0.2) * (p.name === "Partner 03" ? 1.4 : 1)), Math.round(900 * (0.9 + R() * 0.2)), Math.round(52000 * (0.9 + R() * 0.2))].join(",")))].join("\n");
    return { ir21, cfg: [{ name: "dea_realm_routing.csv", data: routing }, { name: "grx_firewall_allowlist.csv", data: fw }], stats: [{ name: "roaming_success_per_partner_daily.csv", data: st.join("\n") }], sums: [{ name: "roaming_summary_daily.csv", data: sums }] };
  }

  /* ---------- parsing ---------- */
  const dayTime = (v) => (typeof v === "number" && Number.isInteger(v) && v > 20000 && v < 80000 ? (v - 25569) * 86400000 : TK.parseTime(v, /^\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*$/.test(String(v)) ? { offset: 0 } : undefined));   // a date without a clock time is a calendar day, not midnight in your zone
  const CIDR = /\b(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})\b/g, REALM = /\b((?:[a-z0-9-]+\.)+3gppnetwork\.org)\b/gi;
  const ip2n = (ip) => ip.split(".").reduce((a, b) => a * 256 + Number(b), 0);
  const range = (c) => { const [ip, bits] = c.split("/"); const n = ip2n(ip), size = 2 ** (32 - Number(bits)); const lo = Math.floor(n / size) * size; return { lo, hi: lo + size - 1, c }; };
  const covered = (r, rules) => { let cur = r.lo; const rs = rules.slice().sort((a, b) => a.lo - b.lo); for (const x of rs) { if (x.lo <= cur && x.hi >= cur) cur = x.hi + 1; if (cur > r.hi) return true; } return cur > r.hi; };
  const opens = (spec, port) => { const s = String(spec || "").trim(); if (!s || /any|all|\*/i.test(s)) return true; return s.split(/[,;\s]+/).some((x) => { const m = /^(\d+)(?:-(\d+))?$/.exec(x); return m && port >= Number(m[1]) && port <= Number(m[2] || m[1]); }); };
  async function parseIr21(ctx, f) {
    const text = f.text().replace(/<\?xml[^>]*\?>/, ""); const out = { file: f.name, tadig: "", org: "", pub: NaN, version: "", realms: [], ranges: [], hosts: [] };
    const tg = /tadig[^>]*?["'>:=\s]+([A-Z]{3}[A-Z0-9]{2})\b/i.exec(text) || /\b([A-Z]{3}[A-Z0-9]{2})_IR\.?21/i.exec(f.name); if (tg) out.tadig = tg[1].toUpperCase();
    const og = /organi[sz]ation[^>]*?=\s*"([^"]+)"/i.exec(text) || /<(?:organi[sz]ation[a-z]*|operatorName)>([^<]+)</i.exec(text); if (og) out.org = og[1].trim();
    const pd = /(?:published|publication[ _-]?date|effective[ _-]?date|date)[^>]*?[=>]\s*"?(\d{4}-\d{2}-\d{2})/i.exec(text); if (pd) out.pub = dayTime(pd[1]);
    const vs = /version[^>]*?[=>]\s*"?([\w.]+)/i.exec(text); if (vs) out.version = vs[1];
    out.realms = TK.uniq((text.match(REALM) || []).map((x) => x.toLowerCase())).filter((r) => !/^[a-z0-9-]+\d+\.epc\./.test(r) || true);
    out.hosts = out.realms.filter((r) => r.split(".").length > 5 && !/^epc\./.test(r));
    out.realms = out.realms.filter((r) => !out.hosts.includes(r));
    let m; CIDR.lastIndex = 0; while ((m = CIDR.exec(text))) out.ranges.push(`${m[1]}/${m[2]}`);
    out.ranges = TK.uniq(out.ranges);
    return out;
  }

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const drop = o.drop > 0 ? o.drop : 5, ageM = o.age > 0 ? o.age : 12;
    const irF = await TK.core.expand(ctx, F.ir21), cfgF = await TK.core.expand(ctx, F.cfg), stF = await TK.core.expand(ctx, F.stats);
    if (!irF.length) ctx.fail("Each partner's IR.21 is needed to compare against your configuration.", [{ what: "Partner IR.21 files", how: "Current versions from the GSMA roaming database, as published (XML or the extract you keep)." }]);
    if (!cfgF.length) ctx.fail("Your roaming configuration is needed for the comparison.", [{ what: "Diameter realm routing and GRX/IPX firewall allow-list", how: "Exports from your edge agent and firewall managers, CSV or text, with realms and source ranges." }]);
    const asof = dayTime(String(o.asof || ""));
    if (!Number.isFinite(asof)) ctx.fail("The date of the check is needed to work out how old each IR.21 is.", [{ what: "Date of the check", how: "Type it as year-month-day, for example 2026-10-11." }]);
    ctx.step(0, "run");
    const irs = []; for (const f of irF) irs.push(await parseIr21(ctx, f));
    irs.forEach((x) => ctx.log(`${x.file}: ${x.tadig || "TADIG not found"} · version ${x.version || "?"} · published ${Number.isFinite(x.pub) ? TK.fmtTime(x.pub, { dateOnly: true }) : "date not found"} · ${x.realms.length} realm(s), ${x.ranges.length} address range(s)`));
    ctx.step(0, "ok", `${irF.length} IR.21 file(s), ${cfgF.length} configuration export(s), ${stF.length} statistics file(s)`);
    ctx.step(1, "ok", `${irs.length} partners · ${TK.sum(irs.map((x) => x.realms.length))} realms · ${TK.sum(irs.map((x) => x.ranges.length))} GTP/IPX ranges read from the IR.21 content`);
    // configuration
    const routes = [], rules = [];
    for (const f of cfgF) {
      for (const t of await f.sheets()) {
        const ri = t.idx([/^(realm|destination[ _]?realm|dest[ _]?realm)$/i, /realm/i]), ci = t.idx([/^(source[ _]?cidr|source|src|cidr|prefix|network|range)$/i, /cidr|source|prefix/i]), ai = t.idx([/^action$/i, /action/i]), pi = t.idx([/^port$/i, /port/i]), ii = t.idx([/^(rule[ _]?id|id|name)$/i]), ni = t.idx([/^(next[ _]?hop|peer|route|destination)$/i, /hop|peer/i], { not: [ri] });
        if (ri >= 0) t.rows.forEach((r) => routes.push({ realm: String(r[ri]).trim().toLowerCase(), hop: ni >= 0 ? r[ni] : "", file: f.name }));
        if (ci >= 0) t.rows.forEach((r) => { const c = String(r[ci]).trim(); if (/^\d+\.\d+\.\d+\.\d+\/\d+$/.test(c) && (ai < 0 || /permit|allow|accept/i.test(String(r[ai])))) rules.push(Object.assign(range(c), { id: ii >= 0 ? r[ii] : "", port: pi >= 0 ? String(r[pi]) : "", file: f.name })); });
        if (ri < 0 && ci < 0) { const txt = f.text(); (txt.match(REALM) || []).forEach((x) => routes.push({ realm: x.toLowerCase(), hop: "", file: f.name })); let m; CIDR.lastIndex = 0; while ((m = CIDR.exec(txt))) rules.push(Object.assign(range(`${m[1]}/${m[2]}`), { id: "", port: "", file: f.name })); }
      }
      ctx.log(`${f.name}: read as configuration`);
    }
    ctx.log(`Configuration: ${routes.length} realm route(s), ${rules.length} permit rule(s) with a source range`);
    // compare
    const mism = [];
    const partners = irs.map((x) => {
      const name = x.org || x.tadig; const issues = [];
      for (const r of x.realms) if (!routes.some((q) => q.realm === r)) {
        const old = routes.find((q) => q.realm.replace(/mnc\d+/, "") === r.replace(/mnc\d+/, "") && q.realm !== r && !irs.some((y) => y.realms.includes(q.realm)));
        issues.push({ field: "Diameter realm", theirs: r, yours: old ? `${old.realm} (route to ${old.hop || "?"})` : "no route", side: "yours", kind: "realm", fix: old ? `Route ${r} instead of ${old.realm}` : `Add a route for ${r}` });
      }
      for (const c of x.ranges) {   // both GTP ports must be open; a rule without a port counts for both
        const shut = [[2123, "GTP-C"], [2152, "GTP-U"]].filter(([port]) => !covered(range(c), rules.filter((q) => opens(q.port, port)))).map(([port, n]) => `${n} (UDP ${port})`);
        if (shut.length) issues.push({ field: "GTP / IPX address range", theirs: c, yours: shut.length === 2 ? "no permit rule covers it" : `not permitted for ${shut[0]}`, side: "yours", kind: "range", fix: `Permit ${c} for ${shut.join(" and ")}` });
      }
      const age = Number.isFinite(x.pub) ? (asof - x.pub) / (30.4375 * DAY) : NaN;
      if (Number.isFinite(age) && age > ageM) issues.push({ field: "IR.21 publication", theirs: TK.fmtTime(x.pub, { dateOnly: true }), yours: `older than ${ageM} months`, side: "theirs", kind: "stale", fix: "Ask the partner for its current IR.21" });
      issues.forEach((i) => { i.partner = name; i.tadig = x.tadig; mism.push(i); });
      return { name, tadig: x.tadig, pub: x.pub, version: x.version, realms: x.realms, ranges: x.ranges, issues, age };
    });
    ctx.step(2, mism.length ? "warn" : "ok", `${mism.filter((m) => m.kind !== "stale").length} configuration mismatch(es), ${mism.filter((m) => m.kind === "stale").length} IR.21 older than ${ageM} months`);
    // traffic
    const daily = new Map(); let srow = 0;
    for (const f of stF) for (const t of await f.sheets()) {
      const di = t.idx([/^(date|day|time|period)$/i, /date|time/i]), pi = t.idx([/^(partner[ _]?tadig|tadig|partner|plmn)$/i, /tadig|partner/i], { not: [di] }), dri = t.idx([/direction|dir/i]), pri = t.idx([/procedure|proc|kpi/i]), ai = t.idx([/attempt|att\b|req/i]), si = t.idx([/success|succ/i]);
      if (di < 0 || pi < 0 || ai < 0 || si < 0) { ctx.log(`${f.name}: needs date, partner, attempts and successes; skipped`, "w"); continue; }
      t.rows.forEach((r) => { const d = dayTime(r[di]); if (!Number.isFinite(d)) return; srow++; const key = `${String(r[pi]).trim().toUpperCase()}|${dri >= 0 ? String(r[dri]).toLowerCase() : "both"} ${pri >= 0 ? String(r[pri]).toLowerCase() : ""}`; if (!daily.has(key)) daily.set(key, []); daily.get(key).push({ d: Math.floor(d / DAY) * DAY, a: TK.num(r[ai]) || 0, s: TK.num(r[si]) || 0 }); });
    }
    const st = TK.time.stats; ctx.step(3, "ok", `${TK.fmt(srow)} daily rows · ${TK.fmt(st.noZone)} dates read as ${TK.fmtOffset(TK.time.defaultOffset)}`);
    const cols = ["inbound attach", "inbound data session", "outbound attach", "outbound data session"];
    for (const p of partners) {
      p.kpi = {};
      for (const c of cols) {
        const a = (daily.get(`${p.tadig}|${c}`) || []).sort((x, y) => x.d - y.d); if (!a.length) continue;
        const ser = a.map((x) => ({ d: x.d, v: x.a ? (100 * x.s) / x.a : NaN, a: x.a, s: x.s }));
        const last3 = ser.slice(-3), base = ser.slice(0, Math.max(1, ser.length - 7));
        const now = TK.sum(last3.map((x) => x.s)) / Math.max(1, TK.sum(last3.map((x) => x.a))) * 100, was = TK.sum(base.map((x) => x.s)) / Math.max(1, TK.sum(base.map((x) => x.a))) * 100;
        const first = ser.find((x, i) => i >= base.length - 1 && was - x.v >= drop) || ser.find((x) => was - x.v >= drop);
        p.kpi[c] = { ser, now, was, delta: now - was, start: first ? first.d : NaN, end: ser[ser.length - 1].d, lost: TK.sum(ser.filter((x) => first && x.d >= first.d).map((x) => (x.a * (was - x.v)) / 100)) };
      }
      const hit = Object.entries(p.kpi).filter(([, k]) => k.was - k.now >= drop);
      p.hit = hit.map(([c, k]) => ({ c, k }));
      // trace each failure to a mismatched field: data sessions to address ranges, attach to realms, by timing against the IR.21 date
      p.hit.forEach((h) => { const kind = /data/.test(h.c) ? "range" : "realm"; const is = p.issues.find((i) => i.kind === kind) || p.issues.find((i) => i.kind !== "stale"); h.cause = is || null; if (is) is.evidence = `${h.c} fell from ${TK.fmt(h.k.was, 1)} % to ${TK.fmt(h.k.now, 1)} % since ${TK.fmtTime(h.k.start, { dateOnly: true })}${Number.isFinite(p.pub) ? `; IR.21 v${p.version} published ${TK.fmtTime(p.pub, { dateOnly: true })}` : ""}`; });
    }
    ctx.step(4, "ok", `${partners.filter((p) => p.hit.length).length} partner(s) below their own success by ${drop} pt or more · each checked against the mismatches`);
    const unexplained = partners.filter((p) => p.hit.length && p.hit.some((h) => !h.cause));
    if (unexplained.length) ctx.log(`${unexplained.map((p) => p.name).join(", ")}: success dropped with no mismatched field found · check their side or the summaries`, "w");
    // summaries (volumes only; money stays your figure)
    const vol = new Map();
    for (const f of F.sums || []) for (const t of await f.sheets()) { const pi = t.idx([/tadig|partner/i]), vi = t.idx([/inbound[ _]?visitors|visitors/i]); if (pi < 0 || vi < 0) continue; t.rows.forEach((r) => { const k = String(r[pi]).trim().toUpperCase(); vol.set(k, (vol.get(k) || []).concat(TK.num(r[vi]) || 0)); }); }
    partners.forEach((p) => { const v = vol.get(p.tadig); p.visitors = v ? TK.mean(v) : NaN; p.days = Math.max(0, ...p.hit.map((h) => (Number.isFinite(h.k.start) ? Math.max(0, Math.round((h.k.end - h.k.start) / DAY) + 1) : 0))); });
    ctx.step(5, "ok", `${mism.length} item(s) reported, each with the field, both values and the side that must change`);
    partners.sort((a, b) => b.hit.length - a.hit.length || b.issues.length - a.issues.length);
    return { partners, mism, drop, ageM, cols, rows: srow, rules: rules.length };
  }

  const pc = (v) => (Number.isFinite(v) ? TK.fmt(v, 1) + " %" : "–");
  function matrix(res) {
    const P2 = res.partners;
    const vals = P2.map((p) => res.cols.map((c) => (p.kpi[c] ? TK.clamp(0.05 + Math.max(0, 100 - p.kpi[c].now) / 50, 0.04, 0.98) : NaN)));
    const txt = P2.map((p) => res.cols.map((c) => (p.kpi[c] ? TK.fmt(p.kpi[c].now, 0) + " %" : "–")));
    const marks = []; P2.forEach((p, i) => p.hit.forEach((h) => marks.push({ r: i, c: res.cols.indexOf(h.c) })));
    return TK.viz.heat(P2.map((p) => `${p.name} · ${p.tadig}`), ["Inbound attach", "Inbound data", "Outbound attach", "Outbound data"], vals, txt, { lw: 210, cw: 130, marks });
  }
  function trend(res) {
    const hits = res.partners.flatMap((p) => p.hit.map((h) => ({ p, h }))); if (!hits.length) return null;
    const ser = hits.slice(0, 3).map(({ p, h }, k) => ({ name: `${p.name} · ${h.c}`, values: h.k.ser.map((x) => x.v), color: ["var(--red)", "var(--amber)", "var(--purple)"][k] }));
    const xl = hits[0].h.k.ser.map((x) => TK.fmtTime(x.d, { dateOnly: true }).slice(5));
    const marks = hits.slice(0, 3).filter((x, i, a) => a.findIndex((y) => y.p === x.p) === i).map(({ p, h }) => { const i = h.k.ser.findIndex((x) => x.d === h.k.start); return i >= 0 ? { i, v: h.k.ser[i].v, label: `${p.name} drops`, color: "var(--red)", below: h.k.ser[i].v > 25 } : null; }).filter(Boolean);
    return TK.viz.line(ser, xl, { ylabel: "Success % per day", marks, legend: true, h: 270, ymin: 0, ymax: 100 });
  }
  function findings(res) {
    const f = [];
    for (const p of res.partners.filter((x) => x.hit.length)) for (const h of p.hit) {
      const c = h.cause;
      f.push({ t: `${p.name}: ${h.c} fell from ${pc(h.k.was)} to ${pc(h.k.now)}${c ? `. Mismatch in: ${c.field}` : ""}`, x: c ? `IR.21 says ${c.theirs}; in your configuration: ${c.yours}. Fix on ${c.side === "yours" ? "your side" : "their side"}: ${c.fix}. Failing since ${TK.fmtTime(h.k.start, { dateOnly: true })}${Number.isFinite(p.pub) ? h.k.start >= p.pub ? `. IR.21 v${p.version} was published on ${TK.fmtTime(p.pub, { dateOnly: true })}` : "" : ""}.` : "No mismatched field was found between the IR.21 and your configuration. Look at your own causes, then ask the partner.", ref: `${p.tadig} · IR.21 v${p.version}`, tone: "red" });
    }
    const other = res.mism.filter((m) => !res.partners.some((p) => p.hit.some((h) => h.cause === m)));
    other.forEach((m) => f.push({ t: `${m.partner}: ${m.field}${m.kind === "stale" ? " out of date" : " mismatch, no traffic impact yet"}`, x: m.kind === "stale" ? `Published ${m.theirs}, ${m.yours}. ${m.fix}.` : `IR.21: ${m.theirs}; yours: ${m.yours}. ${m.fix}.`, ref: m.tadig, tone: "amber" }));
    const clean = res.partners.filter((p) => !p.hit.length && !p.issues.length);
    if (clean.length) f.push({ t: `${clean.length} partner${clean.length === 1 ? "" : "s"} consistent and on usual success`, x: clean.map((p) => p.name).join(", "), tone: "green" });
    return f;
  }
  const wrap = (s) => String(s).replace(/\.(?=[a-z])/gi, ".\u200b");   // long realm names may break after a dot
  function render(res, el) {
    const hitP = res.partners.filter((p) => p.hit.length);
    el.append(TK.ui.tiles([
      { k: "Partners checked", v: String(res.partners.length), d: "IR.21 against your configuration and traffic", state: "info" },
      { k: "Partners failing", v: String(hitP.length), d: hitP.map((p) => p.name).join(", ") || "none", state: hitP.length ? "bad" : "good" },
      { k: "Configuration mismatches", v: String(res.mism.filter((m) => m.kind !== "stale").length), d: TK.uniq(res.mism.filter((m) => m.kind !== "stale").map((m) => m.field)).join(" · ") || "none", state: res.mism.some((m) => m.kind !== "stale") ? "bad" : "good" },
      { k: "IR.21 out of date", v: String(res.mism.filter((m) => m.kind === "stale").length), d: `older than ${res.ageM} months`, state: res.mism.some((m) => m.kind === "stale") ? "warn" : "good" },
    ]));
    const m = matrix(res); el.appendChild(TK.ui.card("Inbound and outbound success, last 3 days", m, { svg: m, png: "Roaming_Partner_Matrix", src: `outlined = ${res.drop} points or more below its own past` }));
    el.appendChild(TK.ui.findings(findings(res)));
    const tr = trend(res); if (tr) el.appendChild(TK.ui.card("Failing partners, daily success", tr, { svg: tr, png: "Partner_Success_Trend", src: "per day, UTC" }));
    el.appendChild(TK.ui.card("Configuration mismatches", TK.ui.table(["Partner", "Field", "In their IR.21", "In your configuration", "Fix side", "Fix"], res.mism.map((x) => [x.partner, x.field, wrap(x.theirs), wrap(x.yours), x.side === "yours" ? TK.ui.pill("your side", "red") : TK.ui.pill("their side", "amber"), wrap(x.fix)]))));
  }

  TK.tool({
    code: "CO-06", name: "Roaming Check", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Compares each roaming partner's IR.21 with your realm routing and firewall list, and ties every drop in roaming success to the field that no longer matches.",
    intro: "Load the partners' current IR.21 files, your realm routing and firewall exports, and daily success per partner. Realms and address ranges are read from the IR.21 and looked up in your configuration, then the mismatches are set against the traffic.",
    /* page text */
    who: "For roaming, core and firewall teams.",
    seo: "Compare partner IR.21 files with your Diameter realm routing and GRX firewall list, and see which mismatch explains each drop in roaming success.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["It compares Diameter realms, GTP and IPX address ranges and the publication date. Other IR.21 sections, such as SCCP ranges and test numbers, are not checked.", "A partner counts as failing when its last 3 days are below its own earlier level by more than your setting. The earlier level is every day except the last seven, so load at least ten days.", "A mismatch and a drop in the same partner are shown together. That is strong evidence, but only a test after the change proves it.", "Only IPv4 ranges are compared."],
    sources: ["GSMA PRD IR.21: the roaming database template each partner publishes", ["3GPP TS 23.003", "https://www.3gpp.org/dynareport/23003.htm", "realm names of the form epc.mncXXX.mccXXX.3gppnetwork.org"], ["3GPP TS 29.060 and 29.281", "https://www.3gpp.org/dynareport/29281.htm", "GTP ports 2123 and 2152"]],
    verdict: (r) => { const n = r.partners.length, f = r.partners.filter((p) => p.hit.length), m = r.mism.filter((x) => x.kind !== "stale").length; if (!f.length) return `${r.rows ? `None of the <b>${n}</b> partners has fallen by ${r.drop} points or more. ` : ""}${m ? `${m} field${m === 1 ? "" : "s"} in your configuration ${m === 1 ? "does" : "do"} not match the IR.21 of the partner, first ${r.mism.find((x) => x.kind !== "stale").field} for ${r.mism.find((x) => x.kind !== "stale").partner}.` : `Realms and address ranges match for all ${n} partners.`}`; const say = (p) => { const h = p.hit.slice().sort((a, b) => a.k.now - b.k.now)[0]; return `<b>${p.name}</b>: ${h.c} is at <b>${pc(h.k.now)}</b> against ${pc(h.k.was)} before, since ${TK.fmtTime(h.k.start, { dateOnly: true })}. ${h.cause ? (h.cause.kind === "realm" ? `Its realm ${h.cause.theirs} has no route on your side.` : h.cause.kind === "range" ? `Its range ${h.cause.theirs} is not fully permitted in your firewall list.` : `Its IR.21 is out of date.`) : "No mismatched field explains it."}`; }; return `${f.length} of ${n} partners ${f.length === 1 ? "is" : "are"} failing. ${f.slice(0, 2).map(say).join(" ")}`; },
    facts: (r) => { const f = r.partners.filter((p) => p.hit.length), h = f.flatMap((p) => p.hit.map((x) => ({ p, x }))).sort((a, b) => a.x.k.now - b.x.k.now)[0]; return { partners: r.partners.length, rows: r.rows, failing: f.map((p) => p.tadig).sort().join(" "), realms_missing: r.mism.filter((x) => x.kind === "realm").map((x) => x.theirs).sort().join(" "), ranges_shut: r.mism.filter((x) => x.kind === "range").map((x) => x.theirs).sort().join(" "), stale: r.mism.filter((x) => x.kind === "stale").map((x) => x.tadig).sort().join(" "), worst: h ? `${h.p.tadig} ${h.x.c}` : "", now: h ? h.x.k.now : -1, was: h ? h.x.k.was : -1, since: h ? TK.fmtTime(h.x.k.start, { dateOnly: true }) : "", lost: h ? h.x.k.lost : 0 }; },
    /* end page text */
    inputs: [
      { id: "ir21", name: "Partner IR.21 files", get: "GSMA roaming database", fmt: "Current versions as published: XML, text or ZIP", accept: ".xml,.txt,.csv,.zip,.html" },
      { id: "cfg", name: "Routing, DNS and firewall configuration", get: "Core, DNS and firewall managers", fmt: "CSV or text: realms with their next hop, permitted source ranges with ports", accept: ".csv,.xlsx,.txt,.xml,.zip" },
      { id: "stats", name: "Per-partner success statistics", get: "Core and signalling element managers", fmt: "CSV, one row per day: partner, direction, procedure, attempts, successes", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "sums", name: "Roaming summaries", get: "Wholesale or clearing reports", fmt: "CSV: date, partner, inbound visitors", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "drop", name: "Success drop that flags a partner", get: "Your roaming quality policy", fmt: "Points below the partner's own earlier success", field: { type: "number", value: 5, unit: "pt", step: 1, min: 0.5, sample: true } },
      { id: "age", name: "IR.21 age flagged after", get: "Your roaming governance", fmt: "Months since publication", field: { type: "number", value: 12, unit: "months", step: 1, min: 1, sample: true } },
      { id: "asof", name: "Date of the check", get: "You", fmt: "Year-month-day. The age of each IR.21 is counted up to this day.", field: { type: "text", value: "2026-10-11", placeholder: "2026-10-11", sample: true } },
    ],
    steps: ["Integrity check", "IR.21 parsed", "Fields compared", "Time to UTC", "Checked against traffic", "Mismatches reported"],
    miss: "IR.21 files and your configuration are needed. Without success statistics the mismatches are still listed, with no statement about traffic. An IR.21 with no publication date is not aged.",
    sample, run, render,
    deliver: [
      { name: "Roaming_Partner_Scorecard", fmt: ["xlsx", "html"], desc: "Inbound and outbound success per partner with the daily figures and the status of each.", make: async (res, f) => {
        const rows = res.partners.map((p) => [p.name, p.tadig, p.version, Number.isFinite(p.pub) ? TK.fmtTime(p.pub, { dateOnly: true }) : ""].concat(res.cols.map((c) => (p.kpi[c] ? +p.kpi[c].now.toFixed(2) : ""))).concat([p.hit.length ? "FAILING" : p.issues.length ? "MISMATCH" : "ok"]));
        const hd = ["Partner", "TADIG", "IR.21 version", "Published", "Inbound attach %", "Inbound data %", "Outbound attach %", "Outbound data %", "Status"];
        if (f === "html") return TK.htmlReport({ title: "Roaming partner scorecard", meta: TK.reportMeta(TK.S.ctx), blocks: [{ svg: matrix(res), caption: "Last 3 days" }, { h: "Findings" }, { bullets: findings(res).map((x) => `${x.t}. ${x.x || ""}`) }, { table: { headers: hd, rows } }] });
        return TK.xlsx.write([{ name: "Scorecard", headers: hd, rows, flagCol: 8 }, { name: "Daily success", headers: ["Partner", "KPI", "Date", "Attempts", "Successes", "Success %"], rows: res.partners.flatMap((p) => Object.entries(p.kpi).flatMap(([c, k]) => k.ser.map((x) => [p.name, c, TK.fmtTime(x.d, { dateOnly: true }), x.a, x.s, +x.v.toFixed(2)]))) }], { title: "Roaming partner scorecard" });
      } },
      { name: "Config_Mismatches", fmt: ["xlsx"], desc: "Each field that differs, with both values, the side that must change it and the change.", make: async (res) => TK.xlsx.write([{ name: "Mismatches", headers: ["Partner", "TADIG", "Field", "Partner value (IR.21)", "Your value", "Fix side", "Fix", "Traffic evidence"], rows: res.mism.map((x) => [x.partner, x.tadig, x.field, x.theirs, x.yours, x.side === "yours" ? "your side" : "partner side", x.fix, x.evidence || ""]) }, { name: "IR.21 read", headers: ["Partner", "TADIG", "Version", "Published", "Realms", "Address ranges"], rows: res.partners.map((p) => [p.name, p.tadig, p.version, Number.isFinite(p.pub) ? TK.fmtTime(p.pub, { dateOnly: true }) : "", p.realms.join(" "), p.ranges.join(" ")]) }], { title: "Configuration mismatches" }) },
      { name: "Revenue_At_Risk", fmt: ["pdf"], desc: "Failing partners with days and lost successes, and an empty column for your revenue per day.", make: async (res, f) => {
        const at = res.partners.filter((p) => p.hit.length);
        const blocks = [{ callout: { text: at.length ? `${at.length} partner(s) failing: ${at.map((p) => `${p.name} for ${p.days} day(s)`).join(", ")}.` : "No partner failing.", tone: at.length ? "red" : "green" } }];
        const tr = trend(res); if (tr) blocks.push({ svg: tr, caption: "Daily success of the failing partners" });
        blocks.push({ h: "Volumes at risk" }, { table: { headers: ["Partner", "Failing since", "Days", "KPI", "Lost successes", "Inbound visitors per day"], rows: at.flatMap((p) => p.hit.map((h) => [p.name, TK.fmtTime(h.k.start, { dateOnly: true }), p.days, h.c, Math.round(h.k.lost), Number.isFinite(p.visitors) ? Math.round(p.visitors) : "–"])) } });
        blocks.push({ h: "Valuing it at your rates" }, { p: "Revenue at risk = failing days × the partner's daily roaming revenue. Daily revenue per partner comes from your wholesale team; it is not in these files and is not estimated here." }, { table: { headers: ["Partner", "Failing days", "Daily roaming revenue (your figure)", "Revenue at risk"], rows: at.map((p) => [p.name, p.days, "", ""]) } });
        return TK.makeDoc({ title: "Roaming revenue at risk", subtitle: "Partners failing, with volumes; values at your rates", meta: TK.reportMeta(TK.S.ctx), blocks }, f);
      } },
    ],
    money: { terms: [{ id: "a", label: "Failure days avoided", auto: (res) => { const d = TK.sum(res.partners.map((p) => p.days)); return d > 0 ? d : NaN; } }, { id: "b", label: "Daily roaming revenue per partner" }], ops: ["×"], expr: "a*b", result: "Revenue protected", note: "Failure days are counted in your files, added up over the failing partners. Revenue per partner per day comes from your wholesale team." },
    tech: ["Check a new IR.21 against your routing on the day it arrives.", "Give the firewall team the exact range and port to open, with the date the traffic fell.", "Find partners whose IR.21 is older than your policy allows."],
  });
})();
