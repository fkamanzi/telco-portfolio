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
/* CO-03 Core KPI Dashboard */
(function () {
  const DAY = 86400000, Q = 900000;
  const D0 = Date.UTC(2026, 9, 4);           // sample: 4 to 11 October 2026, 8 full days
  const isoLocal = (ms) => TK.fmtTime(ms + 120 * 60000, { sec: true, noZone: true }).replace(" ", "T") + "+02:00";
  const local = (ms) => TK.fmtTime(ms + 120 * 60000, { noZone: true });

  function sample() {
    const R = TK.rng(303);
    const prof = (t) => { const h = ((t / 3600000) % 24 + 2) % 24; return 0.18 + 0.82 * Math.pow(Math.max(0, Math.sin((Math.PI * (h - 5)) / 19)), 1.3); };
    const succ = (att, rate) => Math.min(att, Math.max(0, Math.round(att * (rate + R.norm(0, 0.06)) / 100)));
    const last = D0 + 7 * DAY;
    // MME and AMF: wide CSV, 15-minute, local time without zone
    const mme = ["start_time,ne_name,attach_att,attach_succ,paging_att,paging_succ,tau_att,tau_succ"];
    const amf = ["start_time,ne_name,reg_init_att,reg_init_succ,paging_att,paging_succ"];
    const smf = ["start_time,ne_name,dnn,pdu_sess_est_att,pdu_sess_est_succ"];
    const pgw = ["start_time,ne_name,apn,create_sess_att,create_sess_succ"];
    for (let t = D0; t < D0 + 8 * DAY; t += Q) {
      const p = prof(t), today = t >= last;
      for (const [n, k] of [["MME-1", 1], ["MME-2", 0.8]]) {
        const a = Math.round(1200 * k * p + R.int(0, 30)), pg = Math.round(5200 * k * p + R.int(0, 90)), ta = Math.round(3000 * k * p + R.int(0, 60));
        const pr = n === "MME-2" && today && t >= last + 9 * 3600000 ? 94.3 : 94.6;
        mme.push([local(t), n, a, succ(a, 99.35), pg, succ(pg, pr), ta, succ(ta, 99.5)].join(","));
      }
      if (t === D0 + 3 * DAY + 40 * Q) mme.push(mme[mme.length - 1]);            // one row exported twice
      for (const [n, k] of [["AMF-1", 1], ["AMF-2", 0.9]]) {
        const a = Math.round(900 * k * p + R.int(0, 25)), pg = Math.round(3600 * k * p + R.int(0, 60));
        amf.push([local(t), n, a, succ(a, 99.6), pg, succ(pg, 95.2)].join(","));
      }
      for (const [n, k] of [["SMF-1", 1], ["SMF-2", 0.95]]) {
        if (n === "SMF-1" && t >= D0 + 5 * DAY + 48 * Q && t < D0 + 5 * DAY + 51 * Q) continue;   // three intervals never exported
        for (const [dnn, v] of [["internet", 2500], ["ims", 800]]) {
          const a = Math.round(v * k * p + R.int(0, 40));
          const rate = n === "SMF-2" && dnn === "internet" && today && t >= last + 6 * 3600000 ? 96.75 : 98.9;
          smf.push([local(t), n, dnn, a, succ(a, rate)].join(","));
        }
      }
      for (const [apn, v] of [["internet", 1500], ["ims", 600]]) { const a = Math.round(v * p + R.int(0, 30)); pgw.push([local(t), "PGW-1", apn, a, succ(a, 99.2)].join(",")); }
    }
    // HSS, UDM, P-CSCF, S-CSCF: 3GPP TS 32.435 XML, hourly, one file per hour, zipped as delivered by the OSS
    const xmls = [];
    const blocks = [
      { dn: "SubNetwork=Core,ManagedElement=HSS-1", sw: "C-5.1", info: "S6aProcedures", types: ["ulr_att", "ulr_succ"], obj: "HssFunction=1", gen: (p) => { const a = Math.round(8000 * p); return [a, succ(a, 99.9)]; } },
      { dn: "SubNetwork=Core,ManagedElement=UDM-1", sw: "C-5.1", info: "UeAuthentication", types: ["ue_auth_att", "ue_auth_succ"], obj: "UdmFunction=1", gen: (p) => { const a = Math.round(6000 * p); return [a, succ(a, 99.8)]; } },
      { dn: "SubNetwork=Core,ManagedElement=P-CSCF-1", sw: "A-23.2", info: "ImsRegistration", types: ["ims_reg_att", "ims_reg_succ"], obj: "PcscfFunction=1", gen: (p, t) => { const a = Math.round(3000 * p); return [a, t === last + 3 * 3600000 ? NaN : succ(a, 99.45)]; } },
      { dn: "SubNetwork=Core,ManagedElement=S-CSCF-1", sw: "A-23.2", info: "ImsRegistration", types: ["ims_reg_att", "ims_reg_succ"], obj: "ScscfFunction=1", gen: (p) => { const a = Math.round(2900 * p); return [a, succ(a, 99.5)]; } },
    ];
    for (let t = D0; t < D0 + 8 * DAY; t += 3600000) {
      const p = prof(t + 1800000);
      let x = `<?xml version="1.0" encoding="UTF-8"?>\n<measCollecFile xmlns="http://www.3gpp.org/ftp/specs/archive/32_series/32.435#measCollec">\n<fileHeader fileFormatVersion="32.435 V10.0" vendorName="Sample vendor"><fileSender elementType="Core"/><measCollec beginTime="${isoLocal(t)}"/></fileHeader>\n`;
      for (const b of blocks) {
        const v = b.gen(p, t).map((z) => (Number.isFinite(z) ? String(z) : "NIL"));
        x += `<measData><managedElement localDn="${b.dn}" swVersion="${b.sw}"/>\n<measInfo measInfoId="${b.info}"><job jobId="7"/><granPeriod duration="PT3600S" endTime="${isoLocal(t + 3600000)}"/><repPeriod duration="PT3600S"/>\n<measTypes>${b.types.join(" ")}</measTypes>\n<measValue measObjLdn="${b.dn},${b.obj}"><measResults>${v.join(" ")}</measResults><suspect>false</suspect></measValue>\n</measInfo></measData>\n`;
      }
      x += `<fileFooter><measCollec endTime="${isoLocal(t + 3600000)}"/></fileFooter>\n</measCollecFile>\n`;
      xmls.push({ name: `A${TK.fmtTime(t, { noZone: true }).replace(/[-: ]/g, "").slice(0, 12)}_core.xml`, data: x });
    }
    const inv = ["node,type,vendor,release,apn_dnn,site", "MME-1,MME,Vendor A,A-23.2,,DC-North", "MME-2,MME,Vendor B,B-22.4,,DC-South", "AMF-1,AMF,Vendor A,A-23.2,,DC-North", "AMF-2,AMF,Vendor A,A-23.2,,DC-South",
      "SMF-1,SMF,Vendor A,A-23.2,internet;ims,DC-North", "SMF-2,SMF,Vendor B,B-22.4,internet;ims,DC-South", "PGW-1,PGW,Vendor B,B-22.4,internet;ims,DC-North",
      "HSS-1,HSS,Vendor C,C-5.1,,DC-North", "UDM-1,UDM,Vendor C,C-5.1,,DC-North", "P-CSCF-1,P-CSCF,Vendor A,A-23.2,,DC-North", "S-CSCF-1,S-CSCF,Vendor A,A-23.2,,DC-North"].join("\n");
    return {
      mm: [{ name: "mme_pm_15min.csv", data: mme.join("\n") }, { name: "amf_pm_15min.csv", data: amf.join("\n") }],
      sm: [{ name: "smf_pm_15min.csv", data: smf.join("\n") }, { name: "pgw_pm_15min.csv", data: pgw.join("\n") }],
      ims: [{ name: "hss_udm_ims_pm_hourly.zip", data: TK.zip.write(xmls) }],
      nodes: [{ name: "core_nodes.csv", data: inv }],
    };
  }

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const thr = Number.isFinite(o.thr) && o.thr > 0 ? o.thr : 1;
    const baseDays = Number(o.base) || 7;
    const pmFiles = await TK.core.expand(ctx, [].concat(F.mm || [], F.sm || [], F.ims || []));
    if (!pmFiles.length) ctx.fail("PM counter files are needed to build the core view.", [{ what: "PM files from your core functions", how: "Export from each element manager or OSS (MME/AMF, SMF and gateways, HSS/UDM, IMS): 3GPP XML or CSV, 15-minute, at least the last 8 days so each function has a baseline." }]);
    ctx.step(0, "run");
    const ds = await TK.core.loadPm(ctx, pmFiles);
    ds.meta.perFile.slice(0, 8).forEach((p) => ctx.log(`${p.name}: ${p.format}, ${TK.fmt(p.rows)} values${p.noTime ? `, ${p.noTime} rows without a readable time` : ""}`));
    if (ds.meta.perFile.length > 8) ctx.log(`… and ${ds.meta.perFile.length - 8} more files of the same kind`);
    if (!ds.rows.length) ctx.fail("No counter values with a readable time were found.", [{ what: "PM export with a time column and one column per counter (or 3GPP XML)", how: "Check the export template: start time, object (node, APN or DNN) and the counters, 15-minute granularity." }]);
    ds.gaps.list.slice(0, 5).forEach((g) => ctx.log(`Gap: ${TK.core.label(g.obj)} has no data from ${TK.fmtTime(g.from)} to ${TK.fmtTime(g.to + g.step * 1000)} (${g.missing} interval${g.missing > 1 ? "s" : ""})`, "w"));
    if (ds.nil) ctx.log(`${TK.fmt(ds.nil)} counter value(s) empty or NIL: kept as missing, never as zero`, "w");
    ctx.step(0, ds.gaps.total || ds.dup ? "warn" : "ok", `${pmFiles.length} file(s), ${TK.fmt(ds.rows.length)} values · ${ds.gaps.total} missing interval(s) · ${ds.dup} duplicate value(s) removed`);

    const inv = await TK.core.nodes(F.nodes);
    const nodes = TK.uniq(ds.objs.map(TK.core.nodeOf));
    const rel = (n) => { const i = inv.get(n); return i && (i.vendor || i.release) ? `${i.vendor || "vendor ?"} ${i.release || ""}`.trim() : ds.meta.releases.get(n) || "release not given"; };
    const rels = TK.groupBy(nodes, rel);
    ctx.step(1, "ok", `${ds.counters.length} counter names kept as exported · ${rels.size} vendor release(s)`);
    for (const [r, ns] of rels) ctx.log(`${r}: ${ns.join(", ")}`);
    ctx.log("Counter definitions per release come from your vendor's PM reference (not loaded here): formulas use the names exactly as exported.");
    const tz = ds.meta.tz || { withZone: 0, noZone: 0, offsets: {} };
    ctx.step(2, "ok", `${TK.fmt(tz.withZone)} times with a zone, ${TK.fmt(tz.noZone)} without (read as ${TK.fmtOffset(TK.time.defaultOffset)}) · all in UTC`);
    ctx.step(3, "ok", `${TK.fmtTime(ds.from, { dateOnly: true })} to ${TK.fmtTime(ds.to, { dateOnly: true })} · granularity ${ds.steps.map((s) => s / 60 + " min").join(" and ")} · summed per day`);

    // formulas: edited in the page > your formula sheet > templates mapped onto your counter names
    let defs = null, src = "templates";
    if (o.__defs && o.__defs.length) { defs = o.__defs.map((d) => Object.assign({}, d, { _c: null })); src = "edited"; }
    else if (F.kpis && F.kpis.length) { defs = []; for (const f of F.kpis) defs.push(...TK.kpi.defsFromTable(await f.table())); src = "your formula sheet"; }
    if (!defs || !defs.length) { defs = TK.kpi.guess(ds.counters, TK.core.TEMPLATES).map((d) => { const t = TK.core.TEMPLATES.find((x) => x.name === d.name) || {}; return Object.assign(d, { nf: t.nf, short: t.short }); }); src = "templates mapped onto your counter names"; }
    if (!defs.length) ctx.fail("No attempt/success counter pairs were recognised, and no formula sheet was given.", [{ what: "Your KPI formula sheet", how: "CSV or XLSX with columns KPI and Formula written on your counter names, for example 100*succ_counter/att_counter." }]);
    const missing = defs.map((d) => ({ d, m: TK.kpi.missing(d, ds.counters) })).filter((x) => x.m.length);
    missing.forEach((x) => ctx.log(`${x.d.name}: counter(s) ${x.m.join(", ")} not in the files · shown as missing`, "w"));
    const A = TK.core.assess(ds, defs, { baseDays });
    ctx.step(4, A.items.length ? "ok" : "bad", `${defs.length} KPIs (${src}) on ${TK.uniq(A.items.map((i) => i.obj)).length} functions and APN/DNNs`);
    if (A.tab.skipped) ctx.log(`${A.tab.skipped} interval(s) left out of a KPI because one of its counters was missing in that interval (ratio of sums over complete intervals only)`, "w");
    const breach = A.items.filter((i) => Number.isFinite(i.worse) && i.worse >= thr);
    ctx.step(5, breach.length ? "warn" : "ok", breach.length ? `${breach.length} function(s) below baseline by ${thr} pt or more` : `Every function within ${thr} pt of its baseline`);

    // worst item: hourly trend, first breach, peers
    const worst = breach[0] || A.items[0];
    let hourly = null, start = NaN, peers = [];
    if (worst) {
      hourly = TK.core.hourly(ds, worst.def, worst.obj).filter((p) => Number.isFinite(p.v));
      const lastDay = Math.floor(worst.t / DAY) * DAY;
      const hit = hourly.find((p) => p.t >= lastDay && (worst.def.better === "lower" ? p.v - worst.base : worst.base - p.v) >= thr);
      start = hit ? hit.t : NaN;
      peers = A.items.filter((i) => i !== worst && i.def.name === worst.def.name && (i.dnn === worst.dnn || !worst.dnn));
    }
    const typeOf = (n) => TK.core.typeOf(n, inv);
    const extra = breach.reduce((s, i) => s + (Number.isFinite(i.attempts) ? i.attempts * Math.abs(i.delta) / 100 : 0), 0);
    return { ds, defs, src, A, breach, worst, hourly, start, peers, thr, baseDays, inv, rel, typeOf, missing, extra };
  }

  const pts = (v) => (Math.abs(v) < 0.05 ? "0.0 pt" : `${v > 0 ? "+" : "−"}${TK.fmt(Math.abs(v), 1)} pt`);
  function tileItems(res) {
    const out = [];
    for (const d of res.defs) {
      const its = res.A.items.filter((i) => i.def.name === d.name);
      if (!its.length) continue;
      const w = its[0];
      const bad = Number.isFinite(w.worse) && w.worse >= res.thr;
      out.push({ k: `${d.name} · ${TK.core.label(w.obj)}`, v: TK.fmt(w.today, 1) + " %", d: Number.isFinite(w.delta) ? `${pts(w.delta)} vs ${res.baseDays}-day baseline` : "no baseline yet", state: bad ? "bad" : "good", spark: w.series.map((p) => p.v) });
    }
    return out.sort((a, b) => (a.state === "bad" ? 0 : 1) - (b.state === "bad" ? 0 : 1)).slice(0, 5);
  }
  function heat(res) {
    const objs = TK.uniq(res.A.items.map((i) => i.obj)).slice(0, 14);
    const kpis = res.defs.map((d) => d.name).filter((n) => res.A.items.some((i) => i.def.name === n));
    const vals = objs.map((ob) => kpis.map((k) => { const it = res.A.items.find((i) => i.obj === ob && i.def.name === k); return it && Number.isFinite(it.worse) ? TK.clamp(0.15 + 0.85 * it.worse / (2 * res.thr), 0, 1) : NaN; }));
    const txt = objs.map((ob) => kpis.map((k) => { const it = res.A.items.find((i) => i.obj === ob && i.def.name === k); return it ? TK.fmt(it.today, 1) : ""; }));
    const short = (n) => { const d = res.defs.find((x) => x.name === n); return (d && d.short) || n.replace(/ success( rate)?/i, ""); };
    return TK.viz.heat(objs.map(TK.core.label), kpis.map(short), vals, txt, { lw: 170 });
  }
  function trend(res) {
    const w = res.worst; if (!w || !res.hourly || !res.hourly.length) return null;
    const from = res.hourly[res.hourly.length - 1].t - 3 * DAY;
    const hs = res.hourly.filter((p) => p.t > from);
    const xl = hs.map((p) => TK.fmtTime(p.t, { timeOnly: true }) === "00:00" ? TK.fmtTime(p.t, { dateOnly: true }).slice(5) : TK.fmtTime(p.t, { timeOnly: true }));
    const series = [{ name: TK.core.label(w.obj), values: hs.map((p) => p.v), color: "var(--red)" }];
    res.peers.slice(0, 2).forEach((pi, k) => { const ph = TK.core.hourly(res.ds, pi.def, pi.obj); const m = new Map(ph.map((p) => [p.t, p.v])); series.push({ name: TK.core.label(pi.obj), values: hs.map((p) => m.get(p.t)), color: k ? "var(--navy)" : "var(--teal)", dash: k ? "4 4" : null }); });
    const i0 = Number.isFinite(res.start) ? hs.findIndex((p) => p.t === res.start) : -1;
    return TK.viz.line(series, xl, { limit: { v: w.base - (w.def.better === "lower" ? -res.thr : res.thr), label: `baseline − ${res.thr} pt` }, ylabel: w.def.name + " · %", marks: i0 >= 0 ? [{ i: i0, v: hs[i0].v, label: "first hour below", color: "var(--red)" }] : [], legend: true });
  }
  function rankBars(res) {
    const it = res.A.items.filter((i) => Number.isFinite(i.worse)).slice(0, 8);
    return TK.viz.bars(it.map((i, k) => ({ label: `${TK.core.label(i.obj)}`, sub: i.def.name, value: Math.max(0.02, i.worse), text: pts(i.delta), tag: `${TK.fmt(i.today, 2)} %`, tagColor: i.worse >= res.thr ? "var(--red)" : "var(--muted)", color: i.worse >= res.thr ? "var(--red)" : "var(--teal)", focus: k === 0 && i.worse >= res.thr })), { lw: 250 });
  }
  function findings(res) {
    const f = [];
    res.breach.slice(0, 4).forEach((i, k) => {
      const peerTxt = k === 0 && res.peers.length ? ` Peers: ${res.peers.slice(0, 3).map((p) => `${TK.core.label(p.obj)} ${pts(p.delta)}`).join(", ")}${res.peers.every((p) => Math.abs(p.delta) < res.thr / 2) ? ". They are flat, which points at this function before anything shared." : ". They move too, so look at what they share."}` : "";
      f.push({ t: `${TK.core.label(i.obj)} · ${i.def.name}: ${TK.fmt(i.today, 2)} % today vs ${TK.fmt(i.base, 2)} % baseline (${pts(i.delta)})`, x: `${res.typeOf(i.node)} on ${res.rel(i.node)}.${i.skipped ? ` ${i.skipped} interval(s) today left out: a counter was missing.` : ""}${k === 0 && Number.isFinite(res.start) ? ` First hour below: ${TK.fmtTime(res.start)}.` : ""}${peerTxt} Formula: ${i.def.formula}.`, ref: `Counters as exported · ${res.src}`, tone: "red" });
    });
    if (!res.breach.length) f.push({ t: `Every function within ${res.thr} pt of its own baseline`, x: `Worst move today: ${res.A.items[0] ? `${TK.core.label(res.A.items[0].obj)} · ${res.A.items[0].def.name} ${pts(res.A.items[0].delta)}` : "–"}.`, tone: "green" });
    if (res.ds.gaps.total) f.push({ t: `${res.ds.gaps.total} missing interval${res.ds.gaps.total === 1 ? "" : "s"} in the exports`, x: res.ds.gaps.list.slice(0, 3).map((g) => `${TK.core.label(g.obj)} ${TK.fmtTime(g.from)}`).join(" · "), ref: "Re-export those intervals from the element manager to close the gap", tone: "amber" });
    res.missing.forEach((m) => f.push({ t: `${m.d.name}: counter not in the files`, x: m.m.join(", "), ref: "Add the counter to the export template, or edit the formula", tone: "amber" }));
    return f;
  }

  function render(res, el) {
    el.append(TK.ui.tiles(tileItems(res)));
    el.appendChild(TK.ui.card("Every function against its own baseline, last day", heat(res), { svg: heat(res), png: "Core_Heatmap", src: `colour = drop vs ${res.baseDays}-day baseline · red at ${res.thr} pt or more` }));
    el.appendChild(TK.ui.findings(findings(res)));
    const tr = trend(res);
    if (tr) el.appendChild(TK.ui.card(`${res.worst.def.name} · ${TK.core.label(res.worst.obj)} against its peers, hourly`, tr, { svg: tr, png: "Worst_Function_Trend", src: "last 3 days · UTC" }));
    const rb = rankBars(res);
    el.appendChild(TK.ui.card("Largest drops first, change against baseline", rb, { svg: rb, png: "Worst_Functions", src: "points of success rate" }));
    el.appendChild(TK.ui.card("Every KPI on every function", TK.ui.table(["Function", "Type", "Vendor · release", "KPI", "Today %", "Baseline %", "Change", "Status"], res.A.items.map((i) => [TK.core.label(i.obj), res.typeOf(i.node), res.rel(i.node), i.def.name, TK.fmt(i.today, 2), Number.isFinite(i.base) ? TK.fmt(i.base, 2) : "–", Number.isFinite(i.delta) ? pts(i.delta) : "–", Number.isFinite(i.worse) && i.worse >= res.thr ? TK.ui.pill("below baseline", "red") : TK.ui.pill("on baseline", "green")]), { max: 40, rowClass: (r) => (r[7].tone === "red" ? "flag" : "") })));
    el.appendChild(TK.ui.card("KPI formulas on your counter names", TK.ui.formulas(res.defs, res.ds.counters, (defs) => { TK.S.opts.__defs = defs.map((d) => ({ name: d.name, formula: d.formula, unit: d.unit, better: d.better, group: d.group })); TK.rerun(); }), { note: `Source: ${res.src}. Edit a formula and recompute. The edit stays until you close the page.` }));
  }

  /* deliverables */
  function dashHtml(res) {
    const rep = { title: "Core KPI dashboard", subtitle: `${TK.fmtTime(res.ds.to, { dateOnly: true })} · every function against its ${res.baseDays}-day baseline`, meta: TK.reportMeta(TK.S.ctx, [["Red when", `${res.thr} pt or more below baseline`]]), blocks: [
      { tiles: tileItems(res).map((t) => ({ k: t.k, v: t.v, d: t.d, state: t.state })) },
      { h: "Today vs baseline" }, { svg: heat(res), caption: "Each cell: today's success rate; colour: drop against the function's own baseline" },
      { h: "Findings" }, { bullets: findings(res).map((f) => `${f.t}. ${f.x || ""}`) },
    ] };
    const tr = trend(res); if (tr) rep.blocks.push({ h: "Worst function, hourly" }, { svg: tr, caption: "Last 3 days, UTC" });
    rep.blocks.push({ h: "Ranking" }, { svg: rankBars(res), caption: "Change vs baseline, points" }, { h: "Formulas" }, { table: { headers: ["KPI", "Formula", "Source"], rows: res.defs.map((d) => [d.name, d.formula, res.src]) } });
    return TK.htmlReport(rep);
  }
  function worstXlsx(res) {
    return TK.xlsx.write([
      { name: "Worst functions", headers: ["Rank", "Function", "Node", "APN/DNN", "Type", "Vendor · release", "KPI", "Today %", "Baseline %", "Change pt", "Attempts today", "Status"], rows: res.A.items.filter((i) => Number.isFinite(i.worse)).map((i, k) => [k + 1, TK.core.label(i.obj), i.node, i.dnn, res.typeOf(i.node), res.rel(i.node), i.def.name, +i.today.toFixed(3), +i.base.toFixed(3), +i.delta.toFixed(3), Number.isFinite(i.attempts) ? Math.round(i.attempts) : "", i.worse >= res.thr ? "BELOW BASELINE" : "ok"]), flagCol: 11 },
      { name: "Daily values", headers: ["Function", "KPI"].concat(res.A.periods.map((p) => TK.fmtTime(p, { dateOnly: true }))), rows: res.A.items.map((i) => [TK.core.label(i.obj), i.def.name].concat(res.A.periods.map((p) => { const x = i.series.find((s) => s.t === p); return x ? +x.v.toFixed(3) : ""; }))) },
      { name: "Formulas", headers: ["KPI", "Formula", "Unit", "Better", "Source"], rows: res.defs.map((d) => [d.name, d.formula, d.unit || "%", d.better, res.src]) },
      { name: "Data quality", headers: ["Object", "From (UTC)", "To (UTC)", "Missing intervals"], rows: res.ds.gaps.list.map((g) => [TK.core.label(g.obj), TK.fmtTime(g.from), TK.fmtTime(g.to + g.step * 1000), g.missing]) },
    ], { title: "Worst functions daily" });
  }
  async function weeklyPdf(res, fmt) {
    const blocks = [];
    const w = res.worst;
    blocks.push({ callout: { text: res.breach.length ? `${TK.core.label(w.obj)}: ${w.def.name} ${TK.fmt(w.today, 2)} % today, ${pts(w.delta)} against its baseline; ${res.breach.length} function(s) below baseline in total.` : `All core functions within ${res.thr} pt of their baseline.`, tone: res.breach.length ? "red" : "green" } });
    blocks.push({ tiles: tileItems(res) });
    for (const d of res.defs.slice(0, 6)) {
      const its = res.A.items.filter((i) => i.def.name === d.name).slice(0, 5); if (!its.length) continue;
      const xl = res.A.periods.map((p) => TK.fmtTime(p, { dateOnly: true }).slice(5));
      const svg = TK.viz.line(its.map((i, k) => ({ name: TK.core.label(i.obj), values: res.A.periods.map((p) => { const x = i.series.find((s) => s.t === p); return x ? x.v : NaN; }), color: k === 0 && i.worse >= res.thr ? "var(--red)" : undefined })), xl, { ylabel: d.name + " · % per day", legend: true, h: 260 });
      blocks.push({ h: d.name, level: 2 }, { svg, caption: `${d.formula} · daily, UTC` });
    }
    blocks.push({ h: "Findings" }, { bullets: findings(res).map((f) => `${f.t}. ${f.x || ""}`) });
    blocks.push({ h: "Week over week" }, { table: { headers: ["Function", "KPI", "Today %", "Baseline %", "Change"], rows: res.A.items.slice(0, 25).map((i) => [TK.core.label(i.obj), i.def.name, TK.fmt(i.today, 2), TK.fmt(i.base, 2), Number.isFinite(i.delta) ? pts(i.delta) : "–"]), flagCol: 4 } });
    blocks.push({ h: "Method" }, { bullets: [`Counters summed per day per function and APN/DNN, then the formula applied; a missing counter leaves the KPI missing, never zero.`, `Baseline: mean of the previous ${res.baseDays} days for the same function.`, `Formulas: ${res.src}.`, `Times in UTC; naive timestamps read as ${TK.fmtOffset(TK.time.defaultOffset)}.`] });
    return TK.makeDoc({ title: "Weekly core trends", subtitle: `${TK.fmtTime(res.ds.from, { dateOnly: true })} to ${TK.fmtTime(res.ds.to, { dateOnly: true })}`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }

  TK.tool({
    code: "CO-03", name: "Core KPI Dashboard", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Works out the success rate of every core procedure on every function from your counter exports, and puts the function that fell furthest below its own past at the top.",
    intro: "Load the performance exports of your core functions. Counter names stay exactly as exported. Counters are summed per UTC day, each success rate is worked out per function and per APN or DNN, and the last day is compared with the days before it.",
    /* page text */
    who: "For core performance engineers and the morning shift.",
    seo: "Load core counter exports in 3GPP XML or CSV and see attach, session, paging and IMS success rates per function against their own 7-day baseline.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["The last day in the files is taken as today. If it is not complete, compare it with care: a morning alone can differ from a full day.", "Procedures are recognised from the counter names. When yours are named another way, load your formula sheet or edit the formulas on the page.", "It shows where and when a success rate fell. The reason has to come from causes, alarms and changes.", "Days are UTC days."],
    sources: [["3GPP TS 32.435", "https://www.3gpp.org/dynareport/32435.htm", "layout of the XML measurement files"], ["3GPP TS 32.404", "https://www.3gpp.org/dynareport/32404.htm", "how performance measurements are defined"]],
    verdict: (r) => { const w = r.worst, n = r.breach.length; if (!w || !Number.isFinite(w.base)) return "The files hold one day only, so the success rates are shown without a baseline. Load at least two days to see what moved."; const k = r.A.items.length; if (!n) return `All <b>${k}</b> success rates are within ${r.thr} point${r.thr === 1 ? "" : "s"} of their own baseline. The largest move is ${w.def.name.toLowerCase()} on ${TK.core.label(w.obj)}, ${TK.fmt(w.today, 2)} % against ${TK.fmt(w.base, 2)} %.`; return `<b>${TK.core.label(w.obj)}</b> fell furthest: ${w.def.name} is <b>${TK.fmt(w.today, 2)} %</b> on ${TK.fmtTime(w.t, { dateOnly: true })} against ${TK.fmt(w.base, 2)} % before${Number.isFinite(r.start) ? `, starting in the hour of ${TK.fmtTime(r.start, { timeOnly: true })} UTC` : ""}. ${n === 1 ? `It is the only one of ${k} rates` : `${n} of ${k} rates are`} below baseline by ${r.thr} point${r.thr === 1 ? "" : "s"} or more, which is about ${TK.fmt(r.extra, 0)} extra failed attempts that day.`; },
    facts: (r) => { const w = r.worst, i = r.A.items; return { values: r.ds.rows.length, repeated: r.ds.dup, missing_intervals: r.ds.gaps.total, rates: i.length, below: r.breach.length, worst: TK.core.label(w.obj), worst_kpi: w.def.name, today: w.today, baseline: w.base, first_hour_ms: r.breach.length && Number.isFinite(r.start) ? r.start : -1, lost: r.extra, second: i[1] ? TK.core.label(i[1].obj) + " / " + i[1].def.name : "" }; },
    /* end page text */
    inputs: [
      { id: "mm", name: "Mobility management PM", get: "MME and AMF element managers · OSS", fmt: "3GPP XML or CSV in 15-minute rows: time, node, attempts and successes", accept: ".xml,.csv,.xlsx,.zip,.txt" },
      { id: "sm", name: "Session management PM", get: "SMF, gateway and UPF managers", fmt: "Same layout, with an APN or DNN column", accept: ".xml,.csv,.xlsx,.zip,.txt", optional: true },
      { id: "ims", name: "Subscriber data and IMS PM", get: "HSS, UDM and IMS managers", fmt: "Same layout. XML files may come in a ZIP.", accept: ".xml,.csv,.xlsx,.zip,.txt", optional: true },
      { id: "nodes", name: "Node list, APNs and DNNs", get: "Inventory and core configuration", fmt: "CSV · node, type, vendor, release, APN/DNN", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "kpis", name: "Your KPI formula sheet", get: "Your KPI book", fmt: "CSV or XLSX · KPI, Formula on your counter names", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "thr", name: "Drop that turns a function red", get: "Your alarm policy", fmt: "Points of success rate below the function's own baseline", field: { type: "number", value: 1, unit: "pt", step: 0.1, min: 0.1, sample: true } },
      { id: "base", name: "Baseline", get: "Your reporting rules", fmt: "Days averaged before today", choice: [["7", "Previous 7 days"], ["3", "Previous 3 days"], ["14", "Previous 14 days"]] },
    ],
    steps: ["Integrity check", "Counters matched per release", "Time to UTC", "Intervals aligned", "KPIs computed", "Ranked vs baseline"],
    miss: "A counter that is absent is shown as missing, never as zero, and missing intervals are listed with their times. Eight days are needed for a 7-day baseline; with fewer days the baseline uses what is there.",
    sample, run, render,
    deliver: [
      { name: "Core_Dashboard", fmt: ["html"], desc: "One page with every procedure on every function, the findings and the formulas used.", make: async (res) => dashHtml(res) },
      { name: "Worst_Functions_Daily", fmt: ["xlsx"], desc: "All functions ranked by change against baseline, with daily values, formulas and missing intervals.", make: async (res) => worstXlsx(res) },
      { name: "Weekly_Core_Trends", fmt: ["pdf"], desc: "Daily curves per procedure with the findings in words, for the weekly meeting.", make: async (res, f) => weeklyPdf(res, f) },
    ],
    money: { terms: [{ id: "a", label: "Degraded days avoided per incident" }, { id: "b", label: "Sessions affected per day", auto: (res) => (res.extra > 0 ? res.extra : NaN) }, { id: "c", label: "Revenue per session" }], ops: ["×", "×"], expr: "a*b*c", result: "Value per incident", note: "Sessions affected come from your files: attempts on the functions below baseline multiplied by the drop. The other two figures are yours." },
    tech: ["Run it on the overnight exports to see which function to open first.", "Compare one node with its twins on the same day before calling another team.", "Keep one set of formulas across vendors, written on the counter names you already have."],
  });
})();
