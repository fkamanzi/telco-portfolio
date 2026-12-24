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
/* CO-05 Signalling Monitor */
(function () {
  const Q = 900000, HOUR = 3600000;
  const T1 = Date.UTC(2026, 9, 11, 6, 0), T0 = T1 - 24 * HOUR;   // sample: last 24 hours, 15-minute intervals
  const PARTNERS = [["Roaming hub A", "Diameter", "hub-a.example.net"], ["Partner 07", "SS7", "4-120-3"], ["Partner 12", "Diameter", "epc.partner12.example.org"], ["Partner 21", "SEPP", "sepp.partner21.example.com"], ["National STP pair", "SS7", "2-101-1"]];
  const local = (t) => TK.fmtTime(t + 120 * 60000, { sec: true, noZone: true });

  function sample() {
    const R = TK.rng(505);
    const prof = (t) => { const h = ((t / HOUR) % 24 + 2) % 24; return 0.3 + 0.7 * Math.max(0, Math.sin((Math.PI * (h - 5)) / 19)); };
    const flapAt = new Set([18, 19, 22, 47, 48, 49, 63, 64, 71, 80, 81, 88].map((i) => T0 + i * Q));
    const stp = ["interval_start,linkset,adjacent_pc,links_up,links_total,changeovers,unavailable_s,msu_tx,msu_rx,tcap_dialogues,tcap_timeouts,sccp_returned"];
    const dia = ["interval_start,peer_host,peer_realm,direction,application,result_type,result_code,count"];
    const sepp = ["interval_start,remote_sepp,direction,status,count"];
    for (let t = T0; t < T1; t += Q) {
      const p = prof(t);
      for (const [ls, pc, vol] of [["LS_NAT_A", "2-101-1", 9000], ["LS_P07", "4-120-3", 2600]]) {
        const flap = ls === "LS_P07" && flapAt.has(t); const dlg = Math.round(vol * p + R.int(0, 60));
        const to = ls === "LS_P07" ? (flap ? Math.round(dlg * (0.09 + R() * 0.05)) : Math.round(dlg * (0.006 + R() * 0.006))) : Math.round(dlg * 0.0004);
        stp.push([local(t), ls, pc, flap ? 1 : 2, 2, flap ? R.int(2, 4) : 0, flap ? R.int(20, 90) : 0, Math.round(dlg * 2.1), Math.round(dlg * 2.05), dlg, to, Math.round(dlg * 0.001)].join(","));
      }
      const dpeer = (host, realm, app, out, inn, codesOut) => {
        const nOut = Math.round(out * p + R.int(0, 20)), nIn = Math.round(inn * p + R.int(0, 20));
        let rest = nOut; for (const [ty, c, f] of codesOut) { const k = Math.round(nOut * f * (0.8 + R() * 0.4)); rest -= k; if (k > 0) dia.push([local(t), host, realm, "sent_by_us", app, ty, c, k].join(",")); }
        dia.push([local(t), host, realm, "sent_by_us", app, "base", 2001, rest].join(","));
        const to = Math.round(nIn * 0.0005); dia.push([local(t), host, realm, "sent_by_peer", app, "base", 2001, nIn - to].join(","));
        if (to) dia.push([local(t), host, realm, "sent_by_peer", app, "base", 3002, to].join(","));
      };
      dpeer("dra1.hub-a.example.net", "hub-a.example.net", "S6a", 5200, 4800, [["experimental", 5420, 0.0006], ["timeout", "timeout", 0.0008]]);
      dpeer("hss2.partner12.example.org", "epc.partner12.example.org", "S6a", 1800, 1500, t > T0 + 4 * HOUR ? [["experimental", 5004, 0.0105], ["base", 3002, 0.0045], ["timeout", "timeout", 0.0008]] : [["timeout", "timeout", 0.0008]]);
      const ns = Math.round(1400 * p + R.int(0, 30));
      const e = [[200, 0.9958], [201, 0.0015], [404, 0.0012], [503, 0.0008], ["timeout", 0.0007]];
      for (const [st, f] of e) sepp.push([local(t), "sepp.partner21.example.com", "outbound", st, Math.round(ns * f)].join(","));
      sepp.push([local(t), "sepp.partner21.example.com", "inbound", 200, Math.round(ns * 0.9)].join(","));
    }
    const plist = ["partner,interface,identifier,contact", "Roaming hub A,Diameter,hub-a.example.net,noc@hub-a.example.net", "Partner 07,SS7,4-120-3,interconnect@partner07.example", "Partner 07,SS7,LS_P07,", "Partner 12,Diameter,epc.partner12.example.org,roaming@partner12.example.org", "Partner 21,SEPP,sepp.partner21.example.com,", "National STP pair,SS7,2-101-1,", "National STP pair,SS7,LS_NAT_A,"].join("\n");
    return { stp: [{ name: "stp_linkset_stats_15min.csv", data: stp.join("\n") }], dia: [{ name: "dea_peer_result_codes_15min.csv", data: dia.join("\n") }], sepp: [{ name: "sepp_partner_status_15min.csv", data: sepp.join("\n") }], partners: [{ name: "interconnect_partners.csv", data: plist }] };
  }

  async function tables(files) { const o = []; for (const f of files || []) for (const t of await f.sheets()) o.push({ f, t }); return o; }

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const lim = { to: o.to > 0 ? o.to : 1, err: o.err > 0 ? o.err : 1 };
    const fs = { stp: await TK.core.expand(ctx, F.stp), dia: await TK.core.expand(ctx, F.dia), sepp: await TK.core.expand(ctx, F.sepp) };
    if (!fs.stp.length && !fs.dia.length && !fs.sepp.length) ctx.fail("Peer statistics are needed from at least one signalling edge.", [{ what: "STP link and route statistics", how: "STP element manager, CSV, 5 or 15-minute, last 24 hours: linkset, adjacent point code, changeovers, TCAP dialogues and timeouts." }, { what: "Diameter peer statistics", how: "DEA or DRA manager: per peer and direction, answers per result code and timeouts." }, { what: "SEPP statistics", how: "SEPP manager: HTTP/2 status per partner and direction." }]);
    ctx.step(0, "run");
    // partner list
    const pmap = new Map(); const contacts = {};
    for (const { t } of await tables(F.partners)) {
      const pi = t.idx([/^(partner|name|operator|carrier)$/i, /partner|name/i]), ii = t.idx([/^(identifier|id|point[ _]?code|pc|realm|sepp|fqdn|linkset)$/i, /ident|code|realm|sepp/i], { not: [pi] }), ci = t.idx([/contact|email|noc/i]), yi = t.idx([/^(interface|type|protocol)$/i]);
      if (pi < 0 || ii < 0) continue;
      t.rows.forEach((r) => { const id = String(r[ii]).trim().toLowerCase(); if (id) pmap.set(id, { name: String(r[pi]).trim(), type: yi >= 0 ? String(r[yi]) : "" }); if (ci >= 0 && r[ci]) contacts[String(r[pi]).trim()] = String(r[ci]); });
    }
    const unknown = new Set();
    const who = (...ids) => { for (const id of ids) { if (!id) continue; const k = String(id).trim().toLowerCase(); if (pmap.has(k)) return pmap.get(k).name; const dom = k.split(".").slice(1).join("."); if (dom && pmap.has(dom)) return pmap.get(dom).name; } const u = ids.find(Boolean) || "?"; unknown.add(String(u)); return `Unknown (${u})`; };
    const P = new Map(); const get = (n, proto) => { if (!P.has(n)) P.set(n, { name: n, protos: new Set(), iv: new Map(), codes: new Map(), ourCodes: new Map(), flaps: [] }); const x = P.get(n); x.protos.add(proto); return x; };
    const iv = (x, t) => { if (!x.iv.has(t)) x.iv.set(t, { t, req: 0, ok: 0, to: 0, err: 0, co: 0, unav: 0, oursErr: 0, oursReq: 0 }); return x.iv.get(t); };
    let rows = 0, intervals = new Set();
    for (const { f, t } of await tables(fs.stp)) {
      const ti = t.idx([/^(interval[ _]?start|start[ _]?time|time|timestamp)$/i, /time|start/i]), li = t.idx([/^(linkset|link[ _]?set|ls)$/i, /linkset/i]), pci = t.idx([/^(adjacent[ _]?pc|apc|dpc|point[ _]?code)$/i, /pc|point/i]);
      const di = t.idx([/tcap.*(dialog|begin|att)/i, /dialog/i]), toi = t.idx([/tcap.*time.?out|time.?out/i]), coi = t.idx([/change.?over|^co$/i]), ui = t.idx([/unavail/i]), ri = t.idx([/sccp.*return|udts|returned/i]);
      if (ti < 0 || (li < 0 && pci < 0)) { ctx.log(`${f.name}: needs a time and a linkset or point code column; skipped`, "w"); continue; }
      for (const r of t.rows) {
        const tm = TK.parseTime(r[ti]); if (!Number.isFinite(tm)) continue; rows++; intervals.add(tm);
        const x = get(who(pci >= 0 ? r[pci] : null, li >= 0 ? r[li] : null), "SS7"); const e = iv(x, tm);
        const dlg = TK.num(r[di]) || 0, to = TK.num(r[toi]) || 0; e.req += dlg; e.to += to; e.ok += dlg - to - (TK.num(r[ri]) || 0); e.err += TK.num(r[ri]) || 0;
        const co = TK.num(r[coi]) || 0; e.co += co; e.unav += TK.num(r[ui]) || 0;
        if (co) x.flaps.push({ t: tm, ls: li >= 0 ? r[li] : "", pc: pci >= 0 ? r[pci] : "", co, unav: TK.num(r[ui]) || 0 });
      }
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} linkset intervals · changeovers ${coi >= 0 ? "✓" : "–"} · TCAP timeouts ${toi >= 0 ? "✓" : "–"}`);
    }
    let ambiguous = 0;
    for (const { f, t } of await tables(fs.dia)) {
      const ti = t.idx([/^(interval[ _]?start|start[ _]?time|time|timestamp)$/i, /time/i]), hi = t.idx([/^(peer[ _]?host|origin[ _]?host|host|peer)$/i, /host|peer/i]), rli = t.idx([/realm/i]);
      const dii = t.idx([/direction|dir/i]), ai = t.idx([/^(application|app|interface)$/i]), yi = t.idx([/result[ _]?type|type/i]), ci = t.idx([/^(result[ _]?code|code|result)$/i, /code/i]), ki = t.idx([/^(count|n|answers|value)$/i, /count/i]);
      if (ti < 0 || ci < 0 || ki < 0 || (hi < 0 && rli < 0)) { ctx.log(`${f.name}: needs time, peer, result code and count columns; skipped`, "w"); continue; }
      for (const r of t.rows) {
        const tm = TK.parseTime(r[ti]); if (!Number.isFinite(tm)) continue; rows++; intervals.add(tm);
        const x = get(who(rli >= 0 ? r[rli] : null, hi >= 0 ? r[hi] : null), "Diameter"); const e = iv(x, tm);
        const n = TK.num(r[ki]) || 0, code = String(r[ci]).trim(), ty = yi >= 0 ? String(r[yi]).toLowerCase() : "";
        const ours = dii >= 0 && /peer|in/i.test(String(r[dii])) && !/by_us|out/i.test(String(r[dii]));
        if (ours) { e.oursReq += n; if (!/^2\d{3}$/.test(code)) { e.oursErr += n; x.ourCodes.set(code, (x.ourCodes.get(code) || 0) + n); } continue; }
        e.req += n;
        if (/time/i.test(code) || /time/i.test(ty)) { e.to += n; continue; }
        if (/^2\d{3}$/.test(code)) { e.ok += n; continue; }
        e.err += n; const key = (/exp/i.test(ty) ? "E" : /base/i.test(ty) ? "B" : "?") + code; if (key[0] === "?") ambiguous += n;
        x.codes.set(key, (x.codes.get(key) || 0) + n);
      }
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} rows · directions ${dii >= 0 ? "✓" : "–"} · result type ${yi >= 0 ? "✓" : "– (5xxx codes ambiguous)"}`);
    }
    for (const { f, t } of await tables(fs.sepp)) {
      const ti = t.idx([/^(interval[ _]?start|start[ _]?time|time|timestamp)$/i, /time/i]), si = t.idx([/^(remote[ _]?sepp|sepp|partner|peer|plmn)$/i, /sepp|peer|plmn/i]), dii = t.idx([/direction|dir/i]), ci = t.idx([/^(status|status[ _]?code|code)$/i, /status/i]), ki = t.idx([/^(count|n|value)$/i, /count/i]);
      if (ti < 0 || si < 0 || ci < 0 || ki < 0) { ctx.log(`${f.name}: needs time, SEPP, status and count columns; skipped`, "w"); continue; }
      for (const r of t.rows) {
        const tm = TK.parseTime(r[ti]); if (!Number.isFinite(tm)) continue; rows++; intervals.add(tm);
        const x = get(who(r[si]), "SEPP"); const e = iv(x, tm); const n = TK.num(r[ki]) || 0, st = String(r[ci]).trim();
        const ours = dii >= 0 && /in/i.test(String(r[dii])) && !/out/i.test(String(r[dii]));
        if (ours) { e.oursReq += n; if (!/^2\d\d$/.test(st)) { e.oursErr += n; x.ourCodes.set("H" + st, (x.ourCodes.get("H" + st) || 0) + n); } continue; }
        e.req += n; if (/time/i.test(st)) e.to += n; else if (/^2\d\d$/.test(st)) e.ok += n; else { e.err += n; x.codes.set("H" + st, (x.codes.get("H" + st) || 0) + n); }
      }
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} rows of HTTP/2 status per partner`);
    }
    if (!P.size) ctx.fail("No peer rows could be read from the statistics.", [{ what: "Peer statistics with a time column and a peer identifier", how: "Point code or linkset for SS7, host or realm for Diameter, SEPP FQDN for HTTP/2." }]);
    const ivs = Array.from(intervals).sort((a, b) => a - b); const step = ivs.length > 1 ? TK.median(ivs.slice(1).map((t, i) => t - ivs[i])) : Q;
    ctx.step(0, "ok", `${TK.fmt(rows)} rows · ${P.size} peers · ${ivs.length} intervals`);
    const st = TK.time.stats; ctx.step(1, "ok", `${TK.fmt(st.noZone)} naive times read as ${TK.fmtOffset(TK.time.defaultOffset)} · ${TK.fmtTime(ivs[0])} to ${TK.fmtTime(ivs[ivs.length - 1] + step)}`);
    ctx.step(2, "ok", `${step / 60000}-minute intervals aligned across STP, DEA and SEPP`);
    if (ambiguous) ctx.log(`${TK.fmt(ambiguous)} Diameter answers carry a 5xxx code without saying Result-Code or Experimental-Result: both meanings are shown`, "w");
    if (unknown.size) ctx.log(`${unknown.size} peer(s) not in the partner list: ${Array.from(unknown).slice(0, 4).join(", ")} · shown as unknown until named`, "w");
    // decode
    const decode = (key) => {
      const ty = key[0], c = key.slice(1);
      if (ty === "H") { const l = TK.std.lookup("HTTP", Number(c)); return { label: `HTTP ${c}`, name: l.name, ref: l.ref }; }
      if (ty === "E") { const l = TK.std.lookup("Diameter-3GPP", Number(c)); return { label: `Experimental-Result ${c}`, name: l.name, ref: l.ref }; }
      if (ty === "B") { const l = TK.std.lookup("Diameter", Number(c)); return { label: `Result-Code ${c}`, name: l.name, ref: l.ref }; }
      const a = TK.std.lookup("Diameter", Number(c)), b = TK.std.lookup("Diameter-3GPP", Number(c));
      return { label: `Code ${c}`, name: b.known && a.known && a.name !== b.name ? `${a.name} as Result-Code, or ${b.name} as Experimental-Result` : a.known ? a.name : b.name, ref: `${a.ref} / ${b.ref}` };
    };
    ctx.step(3, "ok", `${TK.sum(Array.from(P.values()).map((x) => x.codes.size + x.ourCodes.size))} distinct result and status codes decoded with their standard tables`);
    // per partner
    const peers = Array.from(P.values()).map((x) => {
      const a = Array.from(x.iv.values()).sort((p, q) => p.t - q.t);
      const req = TK.sum(a.map((e) => e.req)), to = TK.sum(a.map((e) => e.to)), err = TK.sum(a.map((e) => e.err)), ok = TK.sum(a.map((e) => e.ok)), co = TK.sum(a.map((e) => e.co)), unav = TK.sum(a.map((e) => e.unav));
      const oursReq = TK.sum(a.map((e) => e.oursReq)), oursErr = TK.sum(a.map((e) => e.oursErr));
      const toFlap = TK.sum(a.filter((e) => e.co > 0).map((e) => e.to)), ivFlap = a.filter((e) => e.co > 0).length;
      const maxHourCo = Math.max(0, ...Array.from(TK.groupBy(a, (e) => Math.floor(e.t / HOUR)).values()).map((g) => TK.sum(g.map((e) => e.co))));
      const link = x.protos.has("SS7") ? (co === 0 ? "up" : maxHourCo >= 2 || ivFlap >= 3 ? "flapping" : "changed") : to && to === req ? "down" : "up";
      const codes = Array.from(x.codes.entries()).sort((p, q) => q[1] - p[1]).map(([k, n]) => Object.assign({ key: k, n }, decode(k)));
      const ourCodes = Array.from(x.ourCodes.entries()).sort((p, q) => q[1] - p[1]).map(([k, n]) => Object.assign({ key: k, n }, decode(k)));
      const toP = req ? (100 * to) / req : NaN, errP = req ? (100 * err) / req : NaN, okP = req ? (100 * ok) / req : NaN, oursP = oursReq ? (100 * oursErr) / oursReq : NaN;
      let verdict = "healthy", side = "";
      if (toP >= lim.to && co > 0) { verdict = "timeouts on a flapping link"; side = "transport on the interconnect"; }
      else if (toP >= lim.to) { verdict = "timeouts"; side = "partner side, no answer"; }
      else if (errP >= lim.err) { verdict = "error answers from the partner"; side = "partner side, application"; }
      if (oursP >= lim.err) { verdict = verdict === "healthy" ? "errors in our answers" : verdict + " + errors in our answers"; side = side ? side + "; our side too" : "our side"; }
      return { name: x.name, protos: Array.from(x.protos).join("+"), a, req, to, err, ok, co, unav, toP, errP, okP, oursP, toFlap, ivFlap, link, codes, ourCodes, verdict, side, flaps: x.flaps, contact: contacts[x.name] || "" };
    }).sort((p, q) => (q.verdict !== "healthy") - (p.verdict !== "healthy") || q.toP + q.errP - (p.toP + p.errP));
    ctx.step(4, "ok", `${peers.filter((p) => p.protos.includes("Diameter") || p.protos.includes("SEPP")).length} peers with both directions joined: answers from them and answers from us`);
    const bad = peers.filter((p) => p.verdict !== "healthy");
    ctx.step(5, bad.length ? "warn" : "ok", bad.length ? `${bad.length} peer(s) flagged: ${bad.map((p) => `${p.name} (${p.verdict})`).join("; ")}` : "Every peer within your limits");
    return { peers, bad, lim, ivs, step, rows, unknownN: unknown.size };
  }

  const pc = (v) => (Number.isFinite(v) ? TK.fmt(v, v < 10 || v >= 90 ? 2 : 1) + "\u00a0%" : "–");
  function matrix(res) {
    const sev = (v, l) => (Number.isFinite(v) ? TK.clamp(0.1 + (0.8 * v) / (2 * l), 0.05, 0.98) : NaN);
    const vals = res.peers.map((p) => [Number.isFinite(p.okP) ? TK.clamp((100 - p.okP) / (2 * Math.max(res.lim.to, res.lim.err)), 0.04, 0.98) : NaN, sev(p.toP, res.lim.to), sev(p.errP, res.lim.err), p.link === "flapping" ? 0.85 : p.link === "changed" ? 0.5 : p.link === "down" ? 0.98 : 0.05]);
    const txt = res.peers.map((p) => [pc(p.okP), pc(p.toP), pc(p.errP), p.link]);
    const marks = []; res.peers.forEach((p, i) => { if (p.toP >= res.lim.to) marks.push({ r: i, c: 1 }); if (p.errP >= res.lim.err) marks.push({ r: i, c: 2 }); });
    return TK.viz.heat(res.peers.map((p) => `${p.name} · ${p.protos}`), ["Success", "Timeouts", "Errors", "Link state"], vals, txt, { lw: 240, cw: 130, marks });
  }
  function flapChart(res) {
    const p = res.peers.find((x) => x.co > 0 && x.toP >= res.lim.to) || res.peers.find((x) => x.co > 0); if (!p) return null;
    const xl = p.a.map((e) => TK.fmtTime(e.t, { timeOnly: true }));
    const marks = p.a.map((e, i) => (e.co ? { i, v: e.req ? (100 * e.to) / e.req : 0, label: "", color: "var(--amber)" } : null)).filter(Boolean);
    const svg = TK.viz.line([{ name: `${p.name} · TCAP timeouts %`, values: p.a.map((e) => (e.req ? (100 * e.to) / e.req : NaN)), color: "var(--red)" }], xl, { limit: { v: res.lim.to, label: `your limit ${res.lim.to} %` }, marks, ylabel: "Timeouts % per interval · circles = link changeovers", h: 260 });
    return { svg, p };
  }
  function codeBars(res) {
    const p = res.peers.find((x) => x.errP >= res.lim.err) || res.peers.find((x) => x.codes.length); if (!p || !p.codes.length) return null;
    return { svg: TK.viz.bars(p.codes.slice(0, 6).map((c, i) => ({ label: c.label, sub: c.name, value: c.n, text: TK.fmt(c.n), tag: c.ref.replace(/ \/ .*/, ""), tagColor: "var(--muted)", focus: i === 0 })), { lw: 330, tagw: 170 }), p };
  }
  function findings(res) {
    const f = [];
    for (const p of res.bad) {
      const x = [];
      if (p.toP >= res.lim.to) x.push(`${pc(p.toP)} of ${TK.fmt(p.req)} dialogues or requests timed out${p.co ? `; ${TK.fmt(p.toFlap)} of the ${TK.fmt(p.to)} timeouts fell in the ${p.ivFlap} interval${p.ivFlap === 1 ? "" : "s"} with link changeovers (${p.co} changeovers, ${TK.fmt(p.unav)} s unavailable)` : ""}`);
      if (p.errP >= res.lim.err) x.push(`${pc(p.errP)} of our requests came back with an error: ${p.codes.slice(0, 3).map((c) => `${c.label} ${c.name} ×${TK.fmt(c.n)}`).join("; ")}`);
      if (p.oursP >= res.lim.err) x.push(`our answers to them: ${pc(p.oursP)} errors (${p.ourCodes.slice(0, 2).map((c) => c.label).join(", ")})`);
      else if (Number.isFinite(p.oursP)) x.push(`our answers to them are clean (${pc(p.oursP)} errors)`);
      f.push({ t: `${p.name} · ${p.protos}: ${p.verdict}`, x: x.map((s) => s[0].toUpperCase() + s.slice(1)).join(". ") + ".", ref: `Where to look: ${p.side}${p.contact ? ` · contact ${p.contact}` : ""}${p.codes[0] ? ` · ${p.codes[0].ref}` : ""}`, tone: "red" });
    }
    const good = res.peers.filter((p) => p.verdict === "healthy");
    if (good.length) f.push({ t: `${good.length} peer${good.length === 1 ? "" : "s"} within your limits`, x: good.map((p) => `${p.name} ${pc(p.okP)} success`).join(" · "), tone: "green" });
    return f;
  }

  function render(res, el) {
    const worst = res.bad[0];
    el.append(TK.ui.tiles([
      { k: "Peers watched", v: String(res.peers.length), d: `${TK.uniq(res.peers.flatMap((p) => p.protos.split("+"))).join(" · ")} · ${res.ivs.length} intervals`, state: "info" },
      { k: "Peers flagged", v: String(res.bad.length), d: res.bad.map((p) => p.name).join(", ") || "none", state: res.bad.length ? "bad" : "good" },
      { k: "Worst timeouts", v: pc(Math.max(...res.peers.map((p) => p.toP).filter(Number.isFinite))), d: res.peers.slice().sort((a, b) => b.toP - a.toP)[0].name, state: res.peers.some((p) => p.toP >= res.lim.to) ? "bad" : "good" },
      { k: "Link changeovers", v: TK.fmt(TK.sum(res.peers.map((p) => p.co))), d: res.peers.filter((p) => p.co).map((p) => `${p.name} ${p.co}`).join(", ") || "none", state: res.peers.some((p) => p.co) ? "warn" : "good" },
    ]));
    const m = matrix(res); el.appendChild(TK.ui.card("Signalling peers: success, timeouts, errors, link state", m, { svg: m, png: "Peer_Health_Matrix", src: `last ${TK.fmt((res.ivs.length * res.step) / HOUR, 0)} hours · outlined = over your limit` }));
    el.appendChild(TK.ui.findings(findings(res)));
    const fc = flapChart(res); if (fc) el.appendChild(TK.ui.card(`${fc.p.name}: timeouts against link changeovers`, fc.svg, { svg: fc.svg, png: "Timeouts_vs_Flaps", src: "per interval, UTC" }));
    const cb = codeBars(res); if (cb) el.appendChild(TK.ui.card(`${cb.p.name}: error answers by code`, cb.svg, { svg: cb.svg, png: "Error_Codes", src: "decoded with the standard tables" }));
    el.appendChild(TK.ui.card("Every peer", TK.ui.table(["Peer", "Interface", "Requests", "Success", "Timeouts", "Errors", "Our answers in error", "Link", "Verdict"], res.peers.map((p) => [p.name, p.protos, p.req, pc(p.okP), pc(p.toP), pc(p.errP), pc(p.oursP), p.link, p.verdict === "healthy" ? TK.ui.pill("healthy", "green") : TK.ui.pill(p.verdict, "red")]), { rowClass: (r) => (r[8].tone === "red" ? "flag" : "") })));
  }

  async function evidence(res, fmt) {
    const p = res.bad[0] || res.peers[0];
    const rows = p.a.filter((e) => e.to || e.err || e.co).map((e) => [TK.fmtTime(e.t), e.req, e.to, e.err, e.co, e.unav]);
    const name = TK.slug(p.name) + "_Fault_Evidence";
    if (fmt === "csv") return { filename: TK.fileName(name, "csv"), data: TK.csv.stringify(["interval_start_utc", "requests", "timeouts", "error_answers", "link_changeovers", "unavailable_s"], rows) };
    const blocks = [{ callout: { text: `${p.name}: ${p.verdict}. ${p.side ? "Where to look: " + p.side + "." : ""}`, tone: "red" } },
      { kv: [["Period (UTC)", `${TK.fmtTime(res.ivs[0])} to ${TK.fmtTime(res.ivs[res.ivs.length - 1] + res.step)}`], ["Interface", p.protos], ["Requests or dialogues", TK.fmt(p.req)], ["Timeouts", `${TK.fmt(p.to)} (${pc(p.toP)})`], ["Error answers", `${TK.fmt(p.err)} (${pc(p.errP)})`], ["Link changeovers", `${p.co} · ${TK.fmt(p.unav)} s unavailable`], ["Our answers to you", Number.isFinite(p.oursP) ? `${pc(p.oursP)} in error` : "not measured"]] }];
    const fc = flapChart(res); if (fc && fc.p === p) blocks.push({ h: "Timeouts against link changeovers" }, { svg: fc.svg, caption: "Per interval, UTC; circles mark intervals with changeovers" });
    if (p.codes.length) blocks.push({ h: "Error answers, decoded" }, { table: { headers: ["Code", "Meaning", "Count", "Reference"], rows: p.codes.map((c) => [c.label, c.name, c.n, c.ref]) } });
    blocks.push({ h: "Intervals with timeouts, errors or changeovers" }, { table: { headers: ["Interval start (UTC)", "Requests", "Timeouts", "Errors", "Changeovers", "Unavailable s"], rows: rows.slice(0, 60) } });
    blocks.push({ h: "What we ask" }, { bullets: [p.co ? "Check the interconnect links on your side for the intervals listed: changeovers and unavailable seconds match the timeouts." : "Check the answers from your nodes for the codes listed, with the timestamps above.", "Reply with your own counters for the same intervals, so both directions can be compared.", "Counts come from our edge statistics as exported; times are UTC."] });
    return { filename: TK.fileName(name, "pdf"), data: await TK.makeDoc({ title: `Fault evidence, ${p.name}`, subtitle: "Signalling statistics from our side, codes decoded", meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf") };
  }

  TK.tool({
    code: "CO-05", name: "Signalling Monitor", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Shows which signalling partner is failing over SS7, Diameter or SEPP, whether the cause is lost answers, error answers or a link that keeps dropping, and in which 15 minutes.",
    intro: "Load the peer statistics of your STPs, Diameter edge agents and SEPPs, with the partner list. Each row is matched to its partner, codes are explained from their standard tables, and answers sent by the partner are kept apart from answers sent by you.",
    /* page text */
    who: "For interconnect, roaming and signalling engineers.",
    seo: "Load STP, Diameter edge and SEPP statistics to see which interconnect partner is failing, with timeouts, error codes and link changeovers per interval.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["It works on counters per interval, so it does not name the subscribers or the single dialogues that failed.", "A link counts as flapping with two or more changeovers in one hour, or changeovers in three or more intervals.", "A 5xxx Diameter code can mean two things. When the export does not say whether it is a Result-Code or an Experimental-Result, both meanings are shown.", "Timeouts on a link that changes over point at transport. They do not say which end of the link is at fault."],
    sources: [["RFC 6733", "https://www.rfc-editor.org/rfc/rfc6733", "Diameter result codes"], ["3GPP TS 29.272", "https://www.3gpp.org/dynareport/29272.htm", "S6a experimental result codes"], ["RFC 9110", "https://www.rfc-editor.org/rfc/rfc9110", "HTTP status codes"], ["ITU-T Q.704", "https://www.itu.int/rec/T-REC-Q.704", "changeover on SS7 links"]],
    verdict: (r) => { const n = r.peers.length, b = r.bad; if (!b.length) return `All <b>${n}</b> peers are within your limits of ${r.lim.to} % timeouts and ${r.lim.err} % errors over ${r.ivs.length} intervals.`; const say = (p) => { const x = []; if (p.toP >= r.lim.to) x.push(`<b>${pc(p.toP)}</b> of requests timed out${p.co ? `, ${TK.fmt((100 * p.toFlap) / p.to, 0)} % of them in the ${p.ivFlap} intervals when its link changed over` : ""}`); if (p.errP >= r.lim.err) x.push(`<b>${pc(p.errP)}</b> of requests came back with an error, mostly ${p.codes[0] ? `${p.codes[0].label} (${p.codes[0].name})` : "returned messages"}`); if (p.oursP >= r.lim.err) x.push(`${pc(p.oursP)} of our own answers to it carry an error`); return `<b>${p.name}</b>: ${x.join("; ")}.`; }; return `${b.length} of ${n} peers ${b.length === 1 ? "is" : "are"} over your limits. ${b.slice(0, 2).map(say).join(" ")}`; },
    facts: (r) => { const by = (k) => r.peers.filter((p) => k !== "errP" || p.codes.length).sort((a, b) => b[k] - a[k])[0], w = by("toP"), e = by("errP"); return { rows: r.rows, intervals: r.ivs.length, peers: r.peers.length, flagged: r.bad.map((p) => p.name).sort().join(", "), timeouts_worst: w.name, timeouts_pct: w.toP, timeouts_in_flaps: w.toFlap, flap_intervals: w.ivFlap, changeovers: w.co, errors_worst: e ? e.name : "", errors_pct: e ? e.errP : -1, top_code: e ? e.codes[0].label : "", top_code_n: e ? e.codes[0].n : -1, our_error_pct: e ? e.oursP : -1 }; },
    /* end page text */
    inputs: [
      { id: "stp", name: "STP link and route statistics", get: "STP element manager", fmt: "CSV in 5 or 15-minute rows: linkset, point code, changeovers, TCAP dialogues and timeouts", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "dia", name: "Diameter peer statistics", get: "Diameter edge agent (DEA or DRA) manager", fmt: "CSV: time, peer, direction, result type, result code, count", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "sepp", name: "SEPP statistics", get: "SEPP manager", fmt: "CSV: time, remote SEPP, direction, HTTP status, count", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "partners", name: "Partner list", get: "Interconnect and roaming teams", fmt: "CSV: partner name with its point code, linkset, realm or SEPP name", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "to", name: "Timeout share that flags a peer", get: "Your interconnect agreement or alarm policy", fmt: "Share of requests with no answer", field: { type: "number", value: 1, unit: "%", step: 0.5, min: 0.1, sample: true } },
      { id: "err", name: "Error share that flags a peer", get: "Your interconnect agreement or alarm policy", fmt: "Share of answers carrying an error", field: { type: "number", value: 1, unit: "%", step: 0.5, min: 0.1, sample: true } },
    ],
    steps: ["Integrity check", "Time to UTC", "Aligned per interval", "Codes decoded", "Both directions joined", "Faults attributed"],
    miss: "One of the three statistics files is enough to start. A peer that is not in the partner list is shown as unknown with its identifier until you add it.",
    sample, run, render,
    deliver: [
      { name: "Peer_Health_Matrix", fmt: ["html"], desc: "One page with success, timeouts, errors and link state for every peer.", make: async (res) => TK.htmlReport({ title: "Signalling peer health", subtitle: `${TK.fmtTime(res.ivs[0])} to ${TK.fmtTime(res.ivs[res.ivs.length - 1] + res.step)}`, meta: TK.reportMeta(TK.S.ctx, [["Your limits", `timeouts ${res.lim.to} % · errors ${res.lim.err} %`]]), blocks: [{ svg: matrix(res), caption: "Outlined cells are over your limits" }, { h: "Findings" }, { bullets: findings(res).map((x) => `${x.t}. ${x.x || ""} ${x.ref || ""}`) }, { h: "Every peer" }, { table: { headers: ["Peer", "Interface", "Requests", "Success", "Timeouts", "Errors", "Link", "Verdict"], rows: res.peers.map((p) => [p.name, p.protos, p.req, pc(p.okP), pc(p.toP), pc(p.errP), p.link, p.verdict]) } }] }) },
      { name: "Partner_Fault_Evidence", fmt: ["pdf", "csv"], desc: "The worst partner's codes, counts and intervals, written so that it can be sent to them.", make: (res, f) => evidence(res, f) },
      { name: "Link_State_History", fmt: ["xlsx"], desc: "Every changeover per linkset, the counts per interval and all codes.", make: async (res) => TK.xlsx.write([
        { name: "Changeovers", headers: ["Interval start (UTC)", "Partner", "Linkset", "Point code", "Changeovers", "Unavailable s"], rows: res.peers.flatMap((p) => p.flaps.map((x) => [TK.fmtTime(x.t), p.name, x.ls, x.pc, x.co, x.unav])) },
        { name: "Per interval", headers: ["Interval start (UTC)", "Partner", "Requests", "Timeouts", "Errors", "Changeovers"], rows: res.peers.flatMap((p) => p.a.map((e) => [TK.fmtTime(e.t), p.name, e.req, e.to, e.err, e.co])) },
        { name: "Codes", headers: ["Partner", "Direction", "Code", "Meaning", "Count", "Reference"], rows: res.peers.flatMap((p) => p.codes.map((c) => [p.name, "answers from partner", c.label, c.name, c.n, c.ref]).concat(p.ourCodes.map((c) => [p.name, "our answers", c.label, c.name, c.n, c.ref]))) }], { title: "Link state history" }) },
    ],
    money: { terms: [{ id: "a", label: "Failure hours avoided" }, { id: "b", label: "Roaming and termination revenue per hour" }, { id: "c", label: "Dispute hours saved" }, { id: "d", label: "Engineer hourly cost" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per incident", note: "All four figures are yours. The evidence file gives the failing intervals, so the hours can be counted." },
    tech: ["Send a partner the intervals, the codes and the counts instead of a sentence saying roaming is bad.", "Check your own answers to a partner before you open a ticket with them.", "Tell a transport fault on an interconnect link from an application that refuses requests."],
  });
})();
