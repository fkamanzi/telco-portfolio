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
/* CO-11 Signalling Security Audit */
(function () {
  const DAY = 86400000;
  const D1 = Date.UTC(2026, 9, 11), D0 = D1 - 7 * DAY;
  const PARTNERS = [["Partner 03", "99903", "epc.mnc003.mcc001.3gppnetwork.org", "192.0.2.0/26"], ["Partner 07", "99907", "epc.mnc007.mcc001.3gppnetwork.org", "198.51.100.0/25"], ["Partner 11", "99911", "epc.mnc011.mcc001.3gppnetwork.org", "192.0.2.128/26"], ["Partner 18", "99918", "epc.mnc118.mcc001.3gppnetwork.org", "198.51.100.192/27"], ["Partner 24", "99924", "epc.mnc024.mcc001.3gppnetwork.org", "203.0.113.0/27"]];

  function sample() {
    const R = TK.rng(1111); const day = (i) => TK.fmtTime(D0 + i * DAY, { dateOnly: true });
    const ss7 = ["date,operation,calling_gt_prefix,count,firewall_action"];
    for (let i = 0; i < 7; i++) {
      for (const [, gt] of PARTNERS) {
        ss7.push([day(i), "updateLocation", gt, R.int(800, 1600), "allowed"].join(","), [day(i), "sendAuthenticationInfo", gt, R.int(900, 1700), "allowed"].join(","), [day(i), "insertSubscriberData", gt, R.int(200, 400), "allowed"].join(","), [day(i), "provideSubscriberInfo", gt, R.int(20, 60), "allowed"].join(","), [day(i), "mt-forwardSM", gt, R.int(3000, 6000), "allowed"].join(","));
      }
      for (const gt of ["99907", "99918", "99924"]) ss7.push([day(i), "anyTimeInterrogation", gt, R.int(3, 25), "allowed"].join(","));
      ss7.push([day(i), "anyTimeInterrogation", "1555019", R.int(400, 600), "allowed"].join(","));
      ss7.push([day(i), "sendRoutingInfoForSM", "99911", R.int(200, 400), "allowed"].join(","));
    }
    const dia = ["date,command,origin_realm,count,firewall_action,check"];
    for (let i = 0; i < 7; i++) for (const [, , realm] of PARTNERS) { dia.push([day(i), "Update-Location", realm, R.int(900, 1800), "allowed", "realm matches subscriber range"].join(",")); dia.push([day(i), "Authentication-Information", realm, R.int(900, 1800), "allowed", "realm matches subscriber range"].join(",")); dia.push([day(i), "Insert-Subscriber-Data", realm, R.int(150, 300), "allowed", "realm matches subscriber range"].join(",")); if (i === 2 && realm.includes("mnc011")) dia.push([day(i), "Update-Location", "epc.mnc099.mcc001.3gppnetwork.org", 14, "blocked", "realm does not match subscriber range"].join(",")); }
    const gtp = ["date,message,peer_ip,count,firewall_action"];
    for (let i = 0; i < 7; i++) { PARTNERS.forEach(([, , , cidr], k) => gtp.push([day(i), "Create Session Request", cidr.replace(/\.\d+\/\d+$/, "." + (10 + k)), R.int(2000, 5000), "allowed"].join(","))); gtp.push([day(i), "Create Session Request", "203.0.113.200", R.int(5, 30), "allowed"].join(",")); if (i > 3) gtp.push([day(i), "Delete Session Request", "192.0.2.250", R.int(3, 12), "allowed"].join(",")); }
    const rules = ["rule_id,protocol,applies_to,description,state,action", "SS7-HOME-001,SS7,category 2,Home-network-only operations accepted from the roamer's home network only,enabled,block", "SS7-PLAUS-001,SS7,category 3,Location plausibility check on visited-network operations,disabled,block", "SS7-SMS-002,SS7,sendRoutingInfoForSM,SMS home routing for foreign requests,enabled,redirect", "DIA-REALM-001,Diameter,realm and identity,Origin realm must match the subscriber's IMSI range,enabled,block", "DIA-CAT1-001,Diameter,category 1,Never-from-outside commands blocked at the edge,enabled,block"].join("\n");
    const partners = ["partner,gt_prefix,realm,gtp_range", ...PARTNERS.map((p) => p.join(","))].join("\n");
    const base = ["protocol,category,operation_or_check,expected", "SS7,category 1,anyTimeInterrogation,never accepted from outside", "SS7,category 1,sendIMSI,never accepted from outside", "SS7,category 2,provideSubscriberInfo,only from the subscriber's home network", "SS7,category 2,insertSubscriberData,only from the subscriber's home network", "SS7,category 3,updateLocation,location plausibility check", "Diameter,realm and identity,Update-Location,origin realm matches the subscriber's range", "Diameter,category 1,(edge commands for internal use),never accepted from outside", "GTP-C,peer allow-list,Create Session Request,only from partner ranges", "GTP-C,peer allow-list,Delete Session Request,only from partner ranges"].join("\n");
    return { ss7: [{ name: "stp_firewall_ss7_ops_7d.csv", data: ss7.join("\n") }], dia: [{ name: "dea_commands_per_realm_7d.csv", data: dia.join("\n") }], gtp: [{ name: "gtp_firewall_peers_7d.csv", data: gtp.join("\n") }], rules: [{ name: "firewall_rules_export.csv", data: rules }, { name: "partner_list.csv", data: partners }], base: [{ name: "baseline_categories_SAMPLE.csv", data: base }] };
  }

  const dayTime = (v) => (typeof v === "number" && Number.isInteger(v) && v > 20000 && v < 80000 ? (v - 25569) * 86400000 : TK.parseTime(v, /^\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*$/.test(String(v)) ? { offset: 0 } : undefined));   // a date without a clock time is a calendar day, not midnight in your zone
  async function tables(files) { const o = []; for (const f of files || []) for (const t of await f.sheets()) o.push({ f, t }); return o; }
  const ip2n = (ip) => ip.split(".").reduce((a, b) => a * 256 + Number(b), 0);
  const inCidr = (ip, c) => { const [b, bits] = c.split("/"); const size = 2 ** (32 - Number(bits)); const lo = Math.floor(ip2n(b) / size) * size; const n = ip2n(ip); return n >= lo && n < lo + size; };
  const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]/g, "");

  async function run(ctx) {
    const F = ctx.files;
    const fs = { ss7: await TK.core.expand(ctx, F.ss7), dia: await TK.core.expand(ctx, F.dia), gtp: await TK.core.expand(ctx, F.gtp) };
    if (!fs.ss7.length && !fs.dia.length && !fs.gtp.length) ctx.fail("Edge signalling statistics are needed to measure exposure.", [{ what: "SS7 statistics per operation and partner", how: "STP or SS7 firewall manager, CSV, at least a full week." }, { what: "Diameter statistics per command and realm", how: "Diameter edge agent manager." }, { what: "GTP-C statistics per message and peer", how: "GTP firewall or gateway." }]);
    if (!(F.base || []).length) ctx.fail("The category table is needed to sort operations into the GSMA categories.", [{ what: "Baseline category table", how: "From your copy of GSMA FS.11 (SS7), FS.19 (Diameter) and FS.20 (GTP): protocol, category, operation or check, expected handling. The table is not built in here." }]);
    ctx.step(0, "run");
    // partners and rules
    const partners = []; const rules = [];
    for (const { f, t } of await tables(F.rules)) {
      const ri = t.idx([/^(rule[ _]?id|id|rule)$/i]), si = t.idx([/^(state|status|enabled)$/i]), ai = t.idx([/applies|category|scope|match/i]), pi = t.idx([/^protocol$/i, /protocol|interface/i]), di = t.idx([/description|comment|name/i], { not: [ri] });
      const gi = t.idx([/gt|global[ _]?title/i]), rli = t.idx([/realm/i]), ii = t.idx([/range|cidr|ip/i]), ni = t.idx([/^(partner|name|operator)$/i]);
      if (ri >= 0 && si >= 0) { t.rows.forEach((r) => rules.push({ id: r[ri], proto: pi >= 0 ? String(r[pi]) : "", applies: ai >= 0 ? String(r[ai]) : "", desc: di >= 0 ? String(r[di]) : "", enabled: /^(enabled?|on|active|true|yes|1)\b/i.test(String(r[si]).trim()) })); ctx.log(`${f.name}: ${t.rows.length} firewall rule(s)`); }
      else if (ni >= 0) { t.rows.forEach((r) => partners.push({ name: r[ni], gt: gi >= 0 ? String(r[gi]) : "", realm: rli >= 0 ? String(r[rli]).toLowerCase() : "", cidr: ii >= 0 ? String(r[ii]) : "" })); ctx.log(`${f.name}: ${t.rows.length} partner(s)`); }
    }
    const base = []; for (const { t } of await tables(F.base)) { const pi = t.idx([/protocol/i]), ci = t.idx([/category|class|check[ _]?type/i]), oi = t.idx([/operation|command|message|check/i], { not: [ci] }), ei = t.idx([/expected|handling|action/i]); t.rows.forEach((r) => base.push({ proto: String(r[pi]), cat: String(r[ci]), op: String(r[oi]), exp: ei >= 0 ? String(r[ei]) : "" })); }
    ctx.log(`Baseline: ${base.length} item(s) across ${TK.uniq(base.map((b) => b.proto)).join(", ")}`);
    // statistics
    const st = { SS7: [], Diameter: [], "GTP-C": [] };
    for (const { f, t } of await tables(fs.ss7)) { const oi = t.idx([/operation|opcode|op[ _]?name/i]), gi = t.idx([/gt|calling/i]), ni = t.idx([/^(count|n|messages)$/i, /count/i]), ai = t.idx([/action|result|verdict/i]), di = t.idx([/date|day|time/i]); if (oi < 0 || gi < 0) { ctx.log(`${f.name}: needs operation and calling GT columns; skipped`, "w"); continue; } t.rows.forEach((r) => st.SS7.push({ proto: "SS7", d: dayTime(r[di]), op: String(r[oi]), src: String(r[gi]), n: TK.num(r[ni]) || 1, act: ai >= 0 ? String(r[ai]).toLowerCase() : "allowed" })); ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} SS7 rows`); }
    for (const { f, t } of await tables(fs.dia)) { const oi = t.idx([/command|cmd/i]), gi = t.idx([/origin[ _]?realm|realm/i]), ni = t.idx([/^(count|n)$/i, /count/i]), ai = t.idx([/action/i]), ci = t.idx([/^check$/i, /check/i]), di = t.idx([/date|day|time/i]); if (oi < 0 || gi < 0) { ctx.log(`${f.name}: needs command and origin realm; skipped`, "w"); continue; } t.rows.forEach((r) => st.Diameter.push({ proto: "Diameter", d: dayTime(r[di]), op: String(r[oi]), src: String(r[gi]).toLowerCase(), n: TK.num(r[ni]) || 1, act: ai >= 0 ? String(r[ai]).toLowerCase() : "allowed", check: ci >= 0 ? String(r[ci]) : "" })); ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} Diameter rows`); }
    for (const { f, t } of await tables(fs.gtp)) { const oi = t.idx([/message|msg/i]), gi = t.idx([/peer[ _]?ip|peer|ip/i]), ni = t.idx([/^(count|n)$/i, /count/i]), ai = t.idx([/action/i]), di = t.idx([/date|day|time/i]); if (oi < 0 || gi < 0) { ctx.log(`${f.name}: needs message and peer IP; skipped`, "w"); continue; } t.rows.forEach((r) => st["GTP-C"].push({ proto: "GTP-C", d: dayTime(r[di]), op: String(r[oi]), src: String(r[gi]), n: TK.num(r[ni]) || 1, act: ai >= 0 ? String(r[ai]).toLowerCase() : "allowed" })); ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} GTP-C rows`); }
    const all = Object.values(st).reduce((a, b) => a.concat(b), []); const ds = all.map((x) => x.d).filter(Number.isFinite), dMin = ds.reduce((a, b) => Math.min(a, b), Infinity), dMax = ds.reduce((a, b) => Math.max(a, b), -Infinity);
    ctx.step(0, "ok", `${TK.fmt(all.length)} statistic rows · ${partners.length} partners · ${rules.length} rules · ${base.length} baseline items`);
    const tz = TK.time.stats; ctx.step(1, "ok", `${ds.length ? TK.fmtTime(dMin, { dateOnly: true }) + " to " + TK.fmtTime(dMax, { dateOnly: true }) : "no dates"} · ${TK.fmt(tz.noZone)} dates read as ${TK.fmtOffset(TK.time.defaultOffset)}`);
    // resolve partner per row
    const mine = String(ctx.opts.own || "").split(/[;,\s]+/).filter(Boolean), own = (src) => mine.some((g) => String(src).startsWith(g));   // only the prefixes you give are yours; any other unlisted title is an outside source
    const who = (proto, src) => { const p = partners.find((q) => (proto === "SS7" && q.gt && src.startsWith(q.gt)) || (proto === "Diameter" && q.realm === src) || (proto === "GTP-C" && q.cidr && /^\d+\.\d+\.\d+\.\d+$/.test(src) && inCidr(src, q.cidr))); return p ? p.name : null; };
    const known = new Map(); all.forEach((x) => { const k = x.proto + " " + x.src; if (!known.has(k)) known.set(k, { partner: who(x.proto, x.src), ownNet: x.proto === "SS7" && own(x.src) }); Object.assign(x, known.get(k)); });
    ctx.step(2, "ok", `${TK.uniq(all.map((x) => x.proto + ":" + x.op)).length} operations and commands sorted with your baseline table`);
    ctx.step(3, "ok", `${TK.fmt(all.filter((x) => x.partner).length)} rows resolved to a partner, ${TK.fmt(all.filter((x) => !x.partner && !x.ownNet).length)} from outside your partner list`);
    // test each baseline item
    const items = base.map((b) => {
      const op = norm(b.op), cat = norm(b.cat);
      const traffic = all.filter((x) => x.proto.toLowerCase().startsWith(b.proto.toLowerCase().slice(0, 3)) && (norm(x.op) === op || (b.op.startsWith("(") && false)));
      const ext = traffic.filter((x) => !x.ownNet);
      const rule = rules.find((r) => r.proto.toLowerCase().startsWith(b.proto.toLowerCase().slice(0, 3)) && (norm(r.applies) === cat || norm(r.applies) === op || norm(r.applies).includes(op) && op));
      let s = "pass", why = "", ev = "";
      if (/category1/.test(cat)) {
        const acc = ext.filter((x) => !/block|drop|reject/.test(x.act)); const parts = TK.uniq(acc.map((x) => x.partner || x.src));
        if (acc.length) { s = "fail"; why = `accepted from ${parts.length} outside source${parts.length === 1 ? "" : "s"}`; ev = `${TK.fmt(TK.sum(acc.map((x) => x.n)))} messages from ${parts.join(", ")}`; }
        else if (!rule || !rule.enabled) { s = traffic.length ? "warn" : "info"; why = `${rule ? `rule ${rule.id} is disabled` : "no rule found"}, ${ext.length ? "and what arrived was blocked elsewhere" : "and none arrived in this period"}`; }
        else why = `blocked by ${rule.id}`;
      } else if (/peerallowlist|unknownpeer/.test(cat)) {
        const acc = ext.filter((x) => !x.partner && !/block|drop|reject/.test(x.act)); const peers = TK.uniq(acc.map((x) => x.src));
        if (acc.length) { s = "fail"; why = `accepted from ${peers.length} peer${peers.length === 1 ? "" : "s"} outside your partner list`; ev = `${TK.fmt(TK.sum(acc.map((x) => x.n)))} messages from ${peers.join(", ")}`; }
        else why = rule && rule.enabled ? `enforced by ${rule.id}` : "no unknown peer seen; no rule found";
        if (!rule && acc.length) why += ", and the export has no allow-list rule";
      } else {
        if (!rule) { s = "fail"; why = "no rule in the export for this item"; }
        else if (!rule.enabled) { s = "fail"; why = `rule ${rule.id} is there but not enabled`; ev = rule.desc; }
        else { why = `${rule.id} enabled`; const blocked = traffic.filter((x) => /block|drop|reject/.test(x.act)); if (blocked.length) ev = `${TK.fmt(TK.sum(blocked.map((x) => x.n)))} messages blocked in this period${blocked[0].check ? ` (${blocked[0].check})` : ""}`; }
      }
      return Object.assign({}, b, { s, why, ev, rule: rule ? rule.id : "", traffic: TK.sum(traffic.map((x) => x.n)) });
    });
    const tested = items.filter((i) => i.s !== "info"); const ok = tested.filter((i) => i.s === "pass").length;
    const coverage = tested.length ? ok / tested.length : NaN;
    ctx.step(4, "ok", `${items.length} baseline items tested against ${rules.length} rules · coverage ${TK.pct(coverage, 0)}`);
    const gaps = items.filter((i) => i.s === "fail");
    ctx.step(5, gaps.length ? "warn" : "ok", `${gaps.length} gap(s), each with its traffic or rule as evidence`);
    // exposure per protocol per day
    const days = TK.uniq(ds.map((d) => Math.floor(d / DAY) * DAY)).sort((a, b) => a - b);
    const through = (x) => !x.ownNet && !/block|drop|reject/.test(x.act) && gaps.some((g) => x.proto.toLowerCase().startsWith(g.proto.toLowerCase().slice(0, 3)) && norm(g.op) === norm(x.op) && (/peerallowlist|unknownpeer/.test(norm(g.cat)) ? !x.partner : true));
    const cell = new Map(); all.forEach((x) => { if (through(x)) { const k = x.proto + "|" + norm(x.op) + "|" + Math.floor(x.d / DAY) * DAY; cell.set(k, (cell.get(k) || 0) + x.n); } });
    const expo = gaps.map((g) => { const p = Object.keys(st).find((q) => q.toLowerCase().startsWith(g.proto.toLowerCase().slice(0, 3))); return { p: `${g.proto} · ${g.op}`, vals: days.map((d) => cell.get(p + "|" + norm(g.op) + "|" + d) || 0) }; });
    return { items, gaps, coverage, rules, partners, base, all, days, expo, inputs: [].concat(F.ss7 || [], F.dia || [], F.gtp || [], F.rules || [], F.base || []) };
  }

  function checkSvg(res) {
    const its = res.items; const rh = 54, w = 760, h = 20 + its.length * rh;
    let s = "";
    its.forEach((it, i) => {
      const y = 10 + i * rh, c = it.s === "pass" ? "var(--green)" : it.s === "fail" ? "var(--red)" : it.s === "warn" ? "var(--amber)" : "var(--muted)";
      s += `<rect x="0" y="${y}" width="${w}" height="${rh - 8}" rx="10" fill="var(--surface)" stroke="var(--line)"/><circle cx="24" cy="${y + 23}" r="11" fill="${c}"/>`;
      s += `<text x="46" y="${y + 19}" class="vl">${TK.esc(TK.viz.clip(`${it.proto} · ${it.cat} · ${it.op}`, 70))}</text><text x="46" y="${y + 36}" class="vs">${TK.esc(it.why.length + it.ev.length < 100 ? it.why + (it.ev ? ": " + it.ev : "") : TK.viz.clip(it.why, 105))}</text>`;
      s += `<text x="${w - 14}" y="${y + 28}" text-anchor="end" class="vtag" fill="${c}">${it.s === "pass" ? "PASS" : it.s === "fail" ? "GAP" : it.s === "warn" ? "CHECK" : "NOT SEEN"}</text>`;
    });
    return TK.viz.svg(w, h, s);
  }
  function expoSvg(res) { const E = res.expo.filter((e) => e.vals.some((v) => v)), D = res.days.slice(-14), o = res.days.length - D.length; if (!E.length) return null; return TK.viz.heat(E.map((e) => e.p), D.map((d) => TK.fmtTime(d, { dateOnly: true }).slice(5)), E.map((e) => { const m = Math.max(...e.vals); return D.map((d, i) => (e.vals[i + o] ? 0.45 + (0.5 * e.vals[i + o]) / m : 0.02)); }), E.map((e) => D.map((d, i) => TK.fmt(e.vals[i + o]))), { lw: 270, cw: D.length > 8 ? 60 : 84 }); }
  function findings(res) {
    return res.gaps.map((g) => ({ t: `${g.proto} · ${g.cat} · ${g.op}: ${g.why}`, x: g.ev ? `Evidence: ${g.ev}.` : "Evidence: the rule export.", ref: `Baseline: ${g.exp || g.cat} · per your copy of GSMA ${g.proto === "SS7" ? "FS.11" : g.proto === "Diameter" ? "FS.19" : "FS.20"}`, tone: "red" })).concat([{ t: `${TK.pct(res.coverage, 0)} of the baseline items tested hold`, x: `${res.items.filter((i) => i.s === "pass").length} pass, ${res.gaps.length} gap${res.gaps.length === 1 ? "" : "s"}${res.items.some((i) => i.s === "info") ? `, ${res.items.filter((i) => i.s === "info").length} not seen in traffic` : ""}.`, tone: res.gaps.length ? "amber" : "green" }]);
  }
  function render(res, el) {
    el.append(TK.ui.tiles([
      { k: "Baseline items tested", v: String(res.items.length), d: TK.uniq(res.items.map((i) => i.proto)).join(" · "), state: "info" },
      { k: "Gaps", v: String(res.gaps.length), d: res.gaps.map((g) => g.proto).join(", ") || "none", state: res.gaps.length ? "bad" : "good" },
      { k: "Items that hold", v: TK.pct(res.coverage, 0), d: "of the baseline items tested", state: res.coverage >= 0.95 ? "good" : "warn" },
      { k: "Unknown sources accepted", v: TK.fmt(TK.uniq(res.all.filter((x) => !x.partner && !x.ownNet && !/block|drop|reject/.test(x.act)).map((x) => x.src)).length), d: "not in your partner list", state: res.all.some((x) => !x.partner && !x.ownNet && !/block|drop|reject/.test(x.act)) ? "bad" : "good" },
    ]));
    const cs = checkSvg(res); el.appendChild(TK.ui.card("Every baseline item, tested", cs, { svg: cs, png: "Security_Checks", src: "categories from your baseline table · traffic as evidence" }));
    el.appendChild(TK.ui.findings(findings(res)));
    const ex = expoSvg(res); if (ex) el.appendChild(TK.ui.card("Messages that passed each gap, per day", ex, { svg: ex, png: "Exposure_Per_Day", src: "colour compares the days of one row" }));
    el.appendChild(TK.ui.card("Rules as exported", TK.ui.table(["Rule", "Protocol", "Applies to", "State", "Description"], res.rules.map((r) => [r.id, r.proto, r.applies, r.enabled ? TK.ui.pill("enabled", "green") : TK.ui.pill("disabled", "amber"), r.desc]))));
  }
  async function sha(u8) { try { const h = await crypto.subtle.digest("SHA-256", u8); return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join(""); } catch (e) { return "unavailable"; } }
  async function report(res, fmt) {
    return TK.makeDoc({ title: "Signalling exposure report", subtitle: "SS7, Diameter and GTP-C against your baseline", meta: TK.reportMeta(TK.S.ctx, [["Baseline", `${res.base.length} items from your category table`], ["Coverage", TK.pct(res.coverage, 0)]]), blocks: [
      { callout: { text: `${res.gaps.length} gap${res.gaps.length === 1 ? "" : "s"}. ${TK.pct(res.coverage, 0)} of the baseline items tested hold.`, tone: res.gaps.length ? "red" : "green" } },
      { svg: checkSvg(res), caption: "Each baseline item, tested against the rules and the traffic in your files" }, ...(expoSvg(res) ? [{ svg: expoSvg(res), caption: "Messages that passed each gap, per day" }] : []),
      { h: "Gaps" }, { table: { headers: ["Protocol", "Category", "Operation or check", "Finding", "Evidence"], rows: res.gaps.map((g) => [g.proto, g.cat, g.op, g.why, g.ev]) } },
      { h: "Method" }, { bullets: ["Operations and commands are sorted with your baseline table (from your copy of GSMA FS.11, FS.19 and FS.20); the table is not built in.", "Sources are resolved with your partner list: GT prefixes, realms and GTP ranges.", "A never-from-outside item fails when any external source was accepted; a check fails when its rule is missing or disabled; a peer allow-list fails when an unknown peer was accepted."] }] }, fmt);
  }

  TK.tool({
    code: "CO-11", name: "Signalling Security Audit", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Tests your signalling firewall against your own baseline for SS7, Diameter and GTP, and shows which messages from outside got through each gap.",
    intro: "Load a week of statistics from the edge, your firewall rules, your partner list and the category table made from your copy of the GSMA baselines. Every baseline item is checked twice: is there an enabled rule for it, and did the traffic obey.",
    /* page text */
    who: "For signalling security, interconnect and audit teams.",
    seo: "Test SS7, Diameter and GTP firewall rules against your own signalling security baseline, with the outside traffic that passed each gap as evidence.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["It reads counts per operation and source. It sends nothing to your network and does no testing of its own.", "An item that passes on its rule means the rule is enabled. The counts do not show whether the rule decides rightly for every subscriber.", "The baseline is the one you load. The GSMA documents are for members, so their tables are not built in here.", "Messages counted under a missing check are normal traffic plus anything the check would have stopped. They are not all hostile."],
    sources: ["GSMA FS.11 (SS7), FS.19 (Diameter) and FS.20 (GTP): the categories, taken from your own copy", ["3GPP TS 29.002", "https://www.3gpp.org/dynareport/29002.htm", "names of the SS7 MAP operations"], ["3GPP TS 29.274", "https://www.3gpp.org/dynareport/29274.htm", "names of the GTP-C messages"]],
    verdict: (r) => { const n = r.items.length, g = r.gaps, t = r.expo.map((e, i) => ({ g: g[i], n: TK.sum(e.vals) })), un = TK.uniq(r.all.filter((x) => !x.partner && !x.ownNet && !/block|drop|reject/.test(x.act)).map((x) => x.src)), tail = un.length ? ` <b>${un.length}</b> source${un.length === 1 ? " that is" : "s that are"} neither yours nor a partner's got messages in: ${un.slice(0, 3).join(", ")}${un.length > 3 ? " and others" : ""}.` : ""; if (!g.length) return `No gap in <b>${n}</b> baseline items: the rules are enabled and no traffic broke them.${tail}`; const c1 = t.filter((x) => /category\s*1/i.test(x.g.cat) && x.n)[0], f = c1 || t[0]; return `<b>${g.length} of ${n}</b> baseline items ${g.length === 1 ? "has" : "have"} a gap. ${c1 ? `${f.g.op}, which your baseline never allows from outside, was ${f.g.why}, ${TK.fmt(f.n)} message${f.n === 1 ? "" : "s"} in all.` : `First: ${f.g.op} (${f.g.proto}), ${f.g.why}.`}${tail}`; },
    facts: (r) => { const un = TK.uniq(r.all.filter((x) => !x.partner && !x.ownNet && !/block|drop|reject/.test(x.act)).map((x) => x.src)).sort(); return { rows: r.all.length, items: r.items.length, gaps: r.gaps.map((g) => `${g.proto}/${g.op}`).sort().join(", "), pass: r.items.filter((i) => i.s === "pass").map((i) => `${i.proto}/${i.op}`).sort().join(", "), hold_pct: Number.isFinite(r.coverage) ? 100 * r.coverage : -1, unknown: un.join(" "), days: r.days.length, first_day: TK.fmtTime(r.days[0], { dateOnly: true }), through: r.expo.map((e, i) => `${r.gaps[i].op}:${TK.sum(e.vals)}`).sort().join(" "), blocked: TK.sum(r.all.filter((x) => /block|drop|reject/.test(x.act)).map((x) => x.n)) }; },
    /* end page text */
    inputs: [
      { id: "ss7", name: "SS7 statistics per operation", get: "STP or SS7 firewall manager", fmt: "CSV: date, operation, calling title or prefix, count, firewall action", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "dia", name: "Diameter statistics per command", get: "Diameter edge agent manager", fmt: "CSV: date, command, origin realm, count, firewall action", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "gtp", name: "GTP-C statistics per peer", get: "GTP firewall or gateway", fmt: "CSV: date, message, peer address, count, firewall action", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "rules", name: "Firewall rules and partner list", get: "Security and interconnect teams", fmt: "Two CSV files: rules with ID, scope and state; partners with title prefix, realm and address range", accept: ".csv,.xlsx,.txt" },
      { id: "base", name: "Baseline category table", get: "Your copy of GSMA FS.11, FS.19, FS.20", fmt: "CSV: protocol, category, operation or check, expected handling", accept: ".csv,.xlsx,.txt" },
      { id: "own", name: "Your own global title prefixes", get: "Your numbering plan", fmt: "Separated by commas. Titles that start with one of these are inside your network. Any other title that is not a partner counts as an outside source.", field: { type: "text", value: "1555019", placeholder: "e.g. 1555019", sample: true } },
    ],
    steps: ["Integrity check", "Time to UTC", "Operations categorised", "Partners resolved", "Rules tested", "Gaps evidenced"],
    miss: "Rules, partner list and baseline table are needed. One of the three statistics files is enough to start; items for a protocol without statistics are judged on the rules alone.",
    sample, run, render,
    deliver: [
      { name: "Signalling_Exposure_Report", fmt: ["pdf"], desc: "Every baseline item with its result, the gaps and the messages that passed them.", make: (res, f) => report(res, f) },
      { name: "Rule_Gap_List", fmt: ["xlsx"], desc: "One row per gap: category, operation, expected handling, finding, evidence and rule.", make: async (res) => TK.xlsx.write([{ name: "Gaps", headers: ["Protocol", "Category", "Operation or check", "Expected", "Finding", "Evidence", "Rule"], rows: res.gaps.map((g) => [g.proto, g.cat, g.op, g.exp, g.why, g.ev, g.rule || "none"]) }, { name: "All items", headers: ["Protocol", "Category", "Operation or check", "Result", "Finding", "Traffic this week"], rows: res.items.map((i) => [i.proto, i.cat, i.op, i.s.toUpperCase(), i.why, i.traffic]) }], { title: "Rule gap list" }) },
      { name: "Audit_Evidence_Pack", fmt: ["zip"], desc: "The report, the gap list and your input files with a SHA-256 value for each.", make: async (res) => {
        const pdf = await report(res, "pdf"); const files = [{ name: "Signalling_Exposure_Report.pdf", data: pdf }, { name: "gaps.csv", data: TK.csv.stringify(["protocol", "category", "operation", "finding", "evidence"], res.gaps.map((g) => [g.proto, g.cat, g.op, g.why, g.ev])) }];
        const man = [["file", "bytes", "sha256"]]; for (const f of res.inputs) { files.push({ name: "inputs/" + f.name, data: f.bytes }); man.push([f.name, f.size, await sha(f.bytes)]); }
        files.push({ name: "MANIFEST.csv", data: TK.csv.stringify(man[0], man.slice(1)) }, { name: "README.txt", data: `Audit evidence pack\r\nGenerated ${TK.fmtTime(Date.now())}\r\nInputs are included as loaded, with SHA-256 hashes in MANIFEST.csv.\r\nPrepared by Frutos` });
        return TK.zip.write(files);
      } },
    ],
    money: { terms: [{ id: "a", label: "Fraud losses avoided per year" }, { id: "b", label: "Audit days saved" }, { id: "c", label: "Day rate" }, { id: "d", label: "Breach penalties avoided" }], ops: ["+", "×", "+"], expr: "a+b*c+d", result: "Value per year", note: "All figures are yours. The audit counts messages, not losses." },
    tech: ["Show an auditor each baseline item with the rule and the traffic that prove it.", "Find rules that were written and never switched on.", "See sources that are neither yours nor a partner's, and what they were allowed to do."],
  });
})();
