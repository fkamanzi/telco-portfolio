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
/* CO-07 IMS Voice Check */
(function () {
  const DAY = 86400000, HOUR = 3600000;
  const D1 = Date.UTC(2026, 9, 11), D0 = D1 - 7 * DAY;
  const local = (t) => TK.fmtTime(t + 120 * 60000, { sec: true, noZone: true });
  const OWN = { IMS: "var(--purple)", RAN: "var(--blue)", "EPC": "var(--amber)", "CS core": "var(--navy)", "5G core": "var(--teal)", Incomplete: "var(--muted)" };

  function sample() {
    const R = TK.rng(707);
    const cells = TK.range(60).map((i) => `${String(400 + Math.floor(i / 3)).padStart(4, "0")}${"ABC"[i % 3]}`);
    const badCells = cells.filter((_, i) => i % 3 === 1).slice(0, 18);
    const restart = D0 + 3 * DAY + 14 * HOUR;
    const cdr = ["start_time,icid,a_party,b_party,p_cscf,s_cscf,cell_id,access,final_sip_code,reason,setup_ms,duration_s,end"];
    const rx = ["time,icid,pcrf,interface,result,experimental_result_code"];
    const rel = new Map();
    let n = 0;
    for (let d = D0; d < D1; d += DAY) {
      for (let k = 0; k < 900; k++) {
        const t = d + Math.floor(R() * DAY); const h = ((t / HOUR) % 24 + 2) % 24; if (h < 6 && R() < 0.7) continue;
        const icid = "icid-" + (TK.hash32("c" + n++) >>> 0).toString(16).padStart(8, "0");
        const sc = R() < 0.5 ? "S-CSCF-1" : "S-CSCF-2", pc = R() < 0.55 ? "P-CSCF-1" : "P-CSCF-2", cell = R() < 0.3 ? R.pick(badCells) : R.pick(cells), acc = R() < 0.82 ? "LTE" : "NR";
        const a = "+1555010" + String(R.int(0, 9999)).padStart(4, "0"), b = "+1555020" + String(R.int(0, 9999)).padStart(4, "0");
        let code = 200, reason = "", end = "normal", dur = R.int(20, 420), setup = R.int(1800, 3200), rxr = ["accepted", ""];
        const u = R();
        if (sc === "S-CSCF-2" && t >= restart && u < 0.06) { code = 503; reason = 'SIP;cause=503;text="Service Unavailable"'; end = "failed"; dur = 0; }
        else if (acc === "LTE" && u < 0.022) { code = 580; reason = ""; end = "failed"; dur = 0; rxr = ["rejected", 5065]; }
        else if (badCells.includes(cell) && u < 0.06 + 0.012) { end = "dropped"; dur = R.int(15, 200); const hk = cell + "|" + Math.floor((t + dur * 1000) / HOUR) * HOUR; rel.set(hk, (rel.get(hk) || 0) + 1); }
        else if (u < 0.105) { code = R.pick([486, 487, 603, 480]); end = "not answered"; dur = 0; }
        const n5gap = acc === "NR" && code === 200 && R() < 0.012;            // N5 record never exported for this call
        if (n5gap) { code = 580; end = "failed"; dur = 0; }
        cdr.push([local(t), icid, a, b, pc, sc, cell, acc, code, reason, code === 200 ? setup : "", dur, end].join(","));
        if (code !== 503 && !n5gap) rx.push(acc === "LTE" ? [local(t), icid, "PCRF-1", "Rx", rxr[0], rxr[1]].join(",") : [local(t), icid, "PCF-1", "N5", "accepted", ""].join(","));
      }
    }
    // release causes per cell and hour (MME/AMF PM); radio losses on the 18 cells, a few elsewhere
    const rl = ["hour,node,cell_id,cause,count"];
    for (const [k, c] of rel) { const [cell, hr] = k.split("|"); rl.push([local(Number(hr)), "MME-1", cell, "radio-connection-with-ue-lost", c + R.int(0, 3)].join(",")); }
    for (let i = 0; i < 40; i++) rl.push([local(D0 + R.int(0, 7 * 24 - 1) * HOUR), "MME-1", R.pick(cells), R.pick(["user-inactivity", "normal-release"]), R.int(5, 40)].join(","));
    // SRVCC and EPS fallback statistics per node and day
    const fb = ["day,node,procedure,attempts,successes,failure_cause"];
    for (let d = D0; d < D1; d += DAY) {
      for (const [node, att, ok] of [["MSC-1", 160, 0.985], ["MSC-2", 150, d >= D0 + 2 * DAY ? 0.95 : 0.985]]) { const a = att + R.int(-10, 10); fb.push([TK.fmtTime(d, { dateOnly: true }), node, "SRVCC to 3G", a, Math.round(a * ok), ok < 0.98 ? "GTPv2 #94" : ""].join(",")); }
      for (const [node, att, ok] of [["AMF pool 1", 140, d >= D0 + 1 * DAY ? 0.965 : 0.992], ["AMF pool 2", 120, 0.992]]) { const a = att + R.int(-10, 10); fb.push([TK.fmtTime(d, { dateOnly: true }), node, "EPS fallback", a, Math.round(a * ok), ok < 0.98 ? "handover preparation failure" : ""].join(",")); }
    }
    return { ims: [{ name: "ims_call_cdrs_7d.csv", data: cdr.join("\n") }], bearer: [{ name: "pcrf_rx_voice_bearers_7d.csv", data: rx.join("\n") }], rel: [{ name: "mme_release_causes_hourly.csv", data: rl.join("\n") }], fb: [{ name: "srvcc_epsfb_daily.csv", data: fb.join("\n") }] };
  }

  const dayTime = (v) => (typeof v === "number" && Number.isInteger(v) && v > 20000 && v < 80000 ? (v - 25569) * 86400000 : TK.parseTime(v, /^\s*\d{4}[-/.]\d{1,2}[-/.]\d{1,2}\s*$/.test(String(v)) ? { offset: 0 } : undefined));   // a date without a clock time is a calendar day, not midnight in your zone
  async function tables(files) { const o = []; for (const f of files || []) for (const t of await f.sheets()) o.push({ f, t }); return o; }

  async function run(ctx) {
    const F = ctx.files;
    const ims = await TK.core.expand(ctx, F.ims);
    if (!ims.length) ctx.fail("IMS call records are needed: each failed call starts from its SIP outcome.", [{ what: "IMS statistics and CDRs", how: "From the P-CSCF, S-CSCF and application server managers: one row per call with the final SIP code, nodes, cell (P-Access-Network-Info) and charging ID, last 7 days." }]);
    ctx.step(0, "run");
    const calls = []; const idCols = new Set();
    for (const { f, t } of await tables(ims)) {
      const ti = t.idx([/^(start[ _]?time|time|setup[ _]?time|timestamp|date[ _]?time)$/i, /time/i]), ii = t.idx([/^(icid|ims[ _]?charging[ _]?id|charging[ _]?id|call[ _]?id)$/i, /icid|charging|call[ _]?id/i]);
      const ci = t.idx([/^(final[ _]?sip[ _]?code|sip[ _]?code|final[ _]?code|response[ _]?code|status)$/i, /sip.*code|final/i]), ei = t.idx([/^(end|outcome|result|call[ _]?result|end[ _]?type)$/i, /outcome|end/i], { not: [ci] });
      const si = t.idx([/s[-_ ]?cscf/i]), pi = t.idx([/p[-_ ]?cscf/i]), celli = t.idx([/^(cell[ _]?id|cell|ecgi|ncgi|pani)$/i, /cell|ecgi|ncgi/i]), ri = t.idx([/^reason$/i, /reason/i]), ai = t.idx([/^(access|rat|access[ _]?type)$/i]), dui = t.idx([/^(duration|duration[ _]?s|dur|call[ _]?duration)$/i, /duration/i]);
      if (ti < 0 || ci < 0) { ctx.log(`${f.name}: needs a time and a final SIP code; skipped`, "w"); continue; }
      t.headers.forEach((h) => { if (TK.mask.idColumn(h)) idCols.add(h); });
      for (const r of t.rows) {
        const tm = TK.parseTime(r[ti]); if (!Number.isFinite(tm)) continue;
        t.headers.forEach((h, k) => { if (TK.mask.idColumn(h)) r[k] = TK.mask.value(r[k], TK.mask.typeOf(h)); });
        const code = Number(r[ci]); const end = ei >= 0 ? String(r[ei]).toLowerCase() : code >= 300 ? "failed" : "normal";
        calls.push({ t: tm, tEnd: tm + (dui >= 0 ? TK.num(r[dui]) || 0 : 0) * 1000, icid: ii >= 0 ? String(r[ii]) : "", code, end, scscf: si >= 0 ? r[si] : "", pcscf: pi >= 0 ? r[pi] : "", cell: celli >= 0 ? String(r[celli]) : "", reason: ri >= 0 ? TK.mask.text(String(r[ri] || "")) : "", access: ai >= 0 ? String(r[ai]) : "" });
      }
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} call records · charging ID ${ii >= 0 ? "✓" : "–"} · cell ${celli >= 0 ? "✓" : "–"} · S-CSCF ${si >= 0 ? "✓" : "–"}`);
    }
    if (!calls.length) ctx.fail("No call record with a readable time and SIP code.", [{ what: "IMS CDR export with time and final SIP code columns", how: "CSV from the IMS node managers or your CDR mediation." }]);
    ctx.step(0, "ok", `${TK.fmt(calls.length)} calls · ${TK.fmtTime(calls.reduce((m, c) => Math.min(m, c.t), Infinity), { dateOnly: true })} to ${TK.fmtTime(calls.reduce((m, c) => Math.max(m, c.t), -Infinity), { dateOnly: true })}`);
    ctx.step(1, "ok", `${TK.fmt(TK.mask.count)} identities masked in ${idCols.size} column(s): ${Array.from(idCols).join(", ") || "none found"}`);
    // bearer records
    const bearer = new Map(); let bRows = 0;
    for (const { f, t } of await tables(await TK.core.expand(ctx, F.bearer))) {
      const ii = t.idx([/icid|charging|call[ _]?id/i]), ri = t.idx([/^(result|outcome|status)$/i, /result/i]), ci = t.idx([/experimental|result[ _]?code|code|cause/i], { not: [ri] }), pi = t.idx([/^(pcrf|pcf|node)$/i, /pcrf|pcf/i]), xi = t.idx([/^interface$/i, /interface|if/i]);
      if (ii < 0) { ctx.log(`${f.name}: no charging ID column to join on; skipped`, "w"); continue; }
      t.rows.forEach((r) => { bRows++; bearer.set(String(r[ii]), { ok: ri >= 0 ? /accept|success|ok|2001/i.test(String(r[ri])) : true, code: ci >= 0 ? TK.num(r[ci]) : NaN, node: pi >= 0 ? r[pi] : "PCRF", ifc: xi >= 0 ? String(r[xi]) : "Rx" }); });
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} voice bearer records`);
    }
    // release causes per cell-hour
    const rel = new Map(); let relN = 0;
    for (const { f, t } of await tables(await TK.core.expand(ctx, F.rel))) {
      const ti = t.idx([/hour|time|date/i]), ci = t.idx([/cell|ecgi|ncgi/i]), ki = t.idx([/^cause$/i, /cause/i]), ni = t.idx([/^(count|n|releases|value)$/i, /count/i]);
      if (ti < 0 || ci < 0 || ki < 0) { ctx.log(`${f.name}: needs hour, cell and cause columns; skipped`, "w"); continue; }
      t.rows.forEach((r) => { const tm = TK.parseTime(r[ti]); if (!Number.isFinite(tm)) return; relN++; const k = String(r[ci]) + "|" + Math.floor(tm / HOUR) * HOUR; const a = rel.get(k) || []; a.push({ cause: String(r[ki]), n: ni >= 0 ? TK.num(r[ni]) || 1 : 1 }); rel.set(k, a); });
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} release-cause rows per cell and hour`);
    }
    const st = TK.time.stats; ctx.step(2, "ok", `${TK.fmt(st.noZone)} naive times read as ${TK.fmtOffset(TK.time.defaultOffset)}, ${TK.fmt(st.withZone)} with a zone · all in UTC`);
    // per call: first failure and owner
    const fails = []; let joined = 0;
    for (const c of calls) {
      const normal = c.end === "normal" || c.code === 200 && c.end !== "dropped" && c.end !== "failed";
      if (normal || /not answered|cancel|busy|declin/.test(c.end) || [486, 487, 603, 480].includes(c.code)) continue;
      const b = c.icid ? bearer.get(c.icid) : null; if (b) joined++;
      let owner = "", what = "", node = "", ref = "";
      if (b && !b.ok) { owner = /n5|n7|pcf/i.test(b.ifc + b.node) ? "5G core" : "EPC"; what = "Voice bearer refused"; node = b.node; const l = TK.std.lookup("Diameter-3GPP", b.code); ref = `${b.ifc} Experimental-Result ${b.code} ${l.name}`; }
      else if (c.end === "dropped") {
        const r = rel.get(c.cell + "|" + Math.floor(c.tEnd / HOUR) * HOUR) || [];
        const lost = r.find((x) => /radio.?connection.?with.?ue.?lost|radio.*lost|rlf/i.test(x.cause));
        if (lost) { owner = "RAN"; what = "Radio contact lost"; node = c.cell; ref = `MME/AMF release cause ${lost.cause}`; } else { owner = "Incomplete"; what = "Dropped, no release cause for its cell and hour"; node = c.cell || "?"; ref = "Add release causes per cell for this window"; }
      } else if (c.code === 580 && !b) { owner = "Incomplete"; what = "SIP 580, bearer leg missing"; node = c.pcscf; ref = "No voice bearer record for its charging ID: add the PCRF or PCF export for this window"; }
      else if (c.code >= 500 || c.code === 408) { owner = "IMS"; what = `SIP ${c.code}`; node = c.scscf || c.pcscf || "IMS"; const l = TK.std.lookup("SIP", c.code); ref = `${l.name} · ${l.ref}${c.reason ? " · Reason " + c.reason : ""}`; }
      else { owner = "IMS"; what = `SIP ${c.code}`; node = c.scscf || c.pcscf; const l = TK.std.lookup("SIP", c.code); ref = `${l.name} · ${l.ref}`; }
      fails.push(Object.assign({}, c, { owner, what, node, ref }));
    }
    ctx.step(3, "ok", `${TK.fmt(fails.length)} failed or dropped calls · ${TK.fmt(joined)} joined to their bearer record, ${TK.fmt(relN)} release-cause rows used`);
    // SRVCC and EPS fallback
    const fb = []; for (const { f, t } of await tables(await TK.core.expand(ctx, F.fb))) {
      const di = t.idx([/day|date|time/i]), ni = t.idx([/^(node|ne|pool|msc|amf)$/i, /node|pool/i], { not: [di] }), pi = t.idx([/procedure|proc/i]), ai = t.idx([/attempt/i]), si = t.idx([/success/i]), ci = t.idx([/cause/i]);
      if (ni < 0 || pi < 0 || ai < 0 || si < 0) { ctx.log(`${f.name}: needs node, procedure, attempts and successes; skipped`, "w"); continue; }
      t.rows.forEach((r) => fb.push({ d: di >= 0 ? dayTime(r[di]) : NaN, node: String(r[ni]), proc: String(r[pi]), a: TK.num(r[ai]) || 0, s: TK.num(r[si]) || 0, cause: ci >= 0 ? String(r[ci] || "") : "" }));
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} SRVCC / EPS fallback rows`);
    }
    const fbG = Array.from(TK.groupBy(fb, (x) => x.proc + "|" + x.node).entries()).map(([k, rs]) => { const [proc, node] = k.split("|"); const a = TK.sum(rs.map((x) => x.a)), s = TK.sum(rs.map((x) => x.s)); const causes = TK.uniq(rs.map((x) => x.cause).filter(Boolean)); return { proc, node, a, s, fail: a - s, pct: a ? (100 * s) / a : NaN, rs: rs.sort((p, q) => p.d - q.d), causes, owner: /srvcc/i.test(proc) ? "CS core" : /fallback|epsfb/i.test(proc) ? "5G core" : "Core" }; });
    const bestOf = (proc) => Math.max(0, ...fbG.filter((g) => g.proc === proc).map((g) => g.pct).filter(Number.isFinite));
    fbG.forEach((g) => (g.base = bestOf(g.proc)));
    const fbBase = Math.max(0, ...fbG.map((g) => g.pct).filter(Number.isFinite));
    // groups: failure x node, with owners; SRVCC / EPS FB failures above the best node's rate count as failures of their own
    const groups = Array.from(TK.groupBy(fails, (x) => x.owner === "RAN" ? "RAN|Radio contact lost" : x.owner + "|" + x.what + "|" + x.node).entries()).map(([k, rs]) => ({ key: k, owner: rs[0].owner, what: rs[0].what, node: rs[0].owner === "RAN" ? `${TK.uniq(rs.map((r) => r.cell)).length} cells` : rs[0].node, n: rs.length, first: Math.min(...rs.map((r) => r.t)), last: Math.max(...rs.map((r) => r.t)), ref: rs[0].ref, rs }));
    for (const g of fbG) { const excess = Math.round(g.a * Math.max(0, (g.base - g.pct) / 100)); if (excess > 0 && g.base - g.pct >= 0.5) groups.push({ key: g.proc + g.node, owner: g.owner, what: `${g.proc} rejected`, node: g.node, n: excess, first: g.rs.find((x) => x.a && (100 * x.s) / x.a < g.base - 0.5) ? g.rs.find((x) => x.a && (100 * x.s) / x.a < g.base - 0.5).d : NaN, ref: g.causes.length ? g.causes.map((c) => { const m = /GTPv2\s*#?(\d+)/i.exec(c); return m ? `${c} ${TK.std.lookup("GTPv2", Number(m[1])).name}` : c; }).join("; ") : "cause as exported: none", fb: g }); }
    groups.sort((a, b) => b.n - a.n);
    const total = TK.sum(groups.map((g) => g.n));
    groups.forEach((g) => (g.share = total ? (100 * g.n) / total : 0));
    const byOwner = Array.from(TK.groupBy(groups, (g) => g.owner).entries()).map(([o, gs]) => ({ owner: o, n: TK.sum(gs.map((g) => g.n)) })).sort((a, b) => b.n - a.n);
    ctx.step(4, "ok", byOwner.map((o) => `${o.owner} ${TK.fmt((100 * o.n) / Math.max(1, total), 0)} %`).join(" · "));
    const inc = fails.filter((x) => x.owner === "Incomplete").length;
    ctx.step(5, inc ? "warn" : "ok", inc ? `${inc} call(s) marked incomplete: a leg is missing, not blamed` : "Every failed call has all its legs");
    fails.sort((a, b) => a.t - b.t);
    const d0 = calls.reduce((m, c) => Math.min(m, c.t), Infinity), d1 = calls.reduce((m, c) => Math.max(m, c.t), -Infinity), nDays = Math.floor(d1 / DAY) - Math.floor(d0 / DAY) + 1;
    const days = TK.range(Math.min(nDays, 62)).map((i) => Math.floor(d0 / DAY) * DAY + i * DAY);
    return { calls, nDays, fails, groups, byOwner, total, fbG, fbBase, days, inc };
  }

  function rankSvg(res) {
    return TK.viz.bars(res.groups.slice(0, 7).map((g, i) => ({ label: `${g.what} · ${g.node}`, sub: g.ref.split(" · Reason")[0], value: g.share, text: `${TK.fmt(g.share, 0)} %`, tag: g.owner.toUpperCase(), tagColor: OWN[g.owner] || "var(--navy)", color: OWN[g.owner] || "var(--red)", focus: i === 0 })), { lw: 430, tagw: 120 });
  }
  function splitSvg(res) { return TK.viz.split(res.byOwner.map((o) => ({ label: o.owner, value: o.n, color: OWN[o.owner] }))); }
  function daySvg(res) {
    const owners = res.byOwner.map((o) => o.owner).filter((o) => o !== "Incomplete");
    const series = owners.map((o) => ({ name: o, color: OWN[o], values: res.days.map((d) => TK.sum(res.groups.filter((g) => g.owner === o).map((g) => (g.fb ? (g.fb.rs.filter((x) => Math.floor(x.d / DAY) * DAY === d).reduce((s, x) => s + Math.max(0, Math.round(x.a * (g.fb.base - (100 * x.s) / Math.max(1, x.a)) / 100)), 0)) : g.rs.filter((r) => Math.floor(r.t / DAY) * DAY === d).length)))) }));
    return TK.viz.line(series, res.days.map((d) => TK.fmtTime(d, { dateOnly: true }).slice(5)), { ylabel: "Failed calls per day, by owner", legend: true, h: 260, ymin: 0 });
  }
  function fbSvg(res) {
    if (!res.fbG.length) return null;
    return TK.viz.bars(res.fbG.map((g) => ({ label: `${g.proc} · ${g.node}`, sub: g.causes.join(", ") || "no failure cause exported", value: g.pct, text: `${TK.fmt(g.pct, 1)} %`, tag: `${TK.fmt(g.fail)} failed`, tagColor: g.pct < g.base - 0.5 ? "var(--red)" : "var(--muted)", color: g.pct < g.base - 0.5 ? "var(--red)" : "var(--teal)" })), { lw: 300, max: 100 });
  }
  function findings(res) {
    return res.groups.slice(0, 6).map((g, i) => ({ t: `${i + 1}. ${g.what} · ${g.node}: ${TK.fmt(g.share, 0)} % of failures, ${g.owner === "Incomplete" ? "owner not known" : `owned by ${g.owner}`}`, x: `${TK.fmt(g.n)} ${g.fb ? `more failures than the best node would have had, below it since ${Number.isFinite(g.first) ? TK.fmtTime(g.first, { dateOnly: true }) : "the first day"}` : `call${g.n === 1 ? "" : "s"}, first seen ${TK.fmtTime(g.first)}`}.`, ref: g.ref, tone: g.owner === "Incomplete" ? "amber" : "red" }));
  }
  function render(res, el) {
    const top = res.groups[0];
    el.append(TK.ui.tiles([
      { k: "Calls analysed", v: TK.fmt(res.calls.length), d: `${res.nDays} day${res.nDays === 1 ? "" : "s"} of IMS records`, state: "info" },
      { k: "Failed or dropped calls", v: TK.fmt(res.fails.length), d: `${TK.pct(res.fails.length / Math.max(1, res.calls.length), 1)} of calls${res.total > res.fails.length ? `, plus ${TK.fmt(res.total - res.fails.length)} fallback failures` : ""}`, state: res.fails.length ? "bad" : "good" },
      { k: "Top owner", v: res.byOwner[0] ? res.byOwner[0].owner : "–", d: res.byOwner[0] ? `${TK.fmt((100 * res.byOwner[0].n) / Math.max(1, res.total), 0)} % of failures` : "", state: "warn" },
      { k: "Owner not known", v: TK.fmt(res.inc), d: "a record is missing", state: res.inc ? "warn" : "good" },
    ]));
    const rk = rankSvg(res); el.appendChild(TK.ui.card("Failed voice calls by code and node", rk, { svg: rk, png: "Voice_Failure_Ranking", src: "share of failures · on the right, the domain that owns it" }));
    el.appendChild(TK.ui.findings(findings(res)));
    const sp = splitSvg(res); el.appendChild(TK.ui.card("Who owns the failures", sp, { svg: sp, png: "Voice_Failure_Split", src: "failed calls per domain" }));
    const ds = daySvg(res); el.appendChild(TK.ui.card("Failures per domain, per day", ds, { svg: ds, png: "Failures_Per_Day", src: "UTC days" }));
    const fs = fbSvg(res); if (fs) el.appendChild(TK.ui.card("SRVCC and EPS fallback success per node", fs, { svg: fs, png: "Fallback_Success", src: "whole period" }));
    el.appendChild(TK.ui.card("Failed calls, one per row (masked)", TK.ui.table(["Time (UTC)", "Owner", "Failure", "Node or cell", "SIP", "Evidence"], res.fails.slice(0, 200).map((x) => [TK.fmtTime(x.t), x.owner, x.what, x.node, x.code, x.ref]), { max: 25 })));
  }

  TK.tool({
    code: "CO-07", name: "IMS Voice Check", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Joins every failed voice call with its bearer record and its cell, and says whether radio, packet core, IMS or fallback lost it.",
    intro: "Load IMS call records with their SIP codes and, if you have them, the voice bearer records, release causes per cell and the SRVCC and EPS fallback counts. Numbers are masked first. Busy, cancelled, declined and unanswered calls are left out.",
    /* page text */
    who: "For VoLTE and VoNR teams and the people who assign voice trouble tickets.",
    seo: "Join IMS call records, voice bearer records and release causes to see whether radio, packet core or IMS lost each failed VoLTE or VoNR call.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}@media(min-width:1000px){body[data-layout=\"board\"] .res{row-gap:0}body[data-layout=\"board\"] .res>*{margin:0 0 16px}}",
    limits: ["A dropped call is put on radio when its cell reported a loss of radio contact in the hour the call ended. That is a match by cell and hour, not a trace of the call.", "Fallback failures are counted above the rate of the best node in the same procedure, and only from half a point of difference.", "It reads call records and counters. Speech quality and one-way audio are not in them.", "When a call shows more than one failure, the bearer refusal is taken before the SIP code."],
    sources: [["RFC 3261", "https://www.rfc-editor.org/rfc/rfc3261", "SIP response codes"], ["3GPP TS 29.214", "https://www.3gpp.org/dynareport/29214.htm", "Rx result codes for voice bearers"], ["3GPP TS 36.413", "https://www.3gpp.org/dynareport/36413.htm", "S1 release causes, such as radio connection with UE lost"], ["3GPP TS 23.216", "https://www.3gpp.org/dynareport/23216.htm", "SRVCC"]],
    verdict: (r) => { if (!r.total) return `None of the <b>${TK.fmt(r.calls.length)}</b> calls failed, once busy, cancelled and unanswered calls are left out.`; const o = r.byOwner.filter((x) => x.owner !== "Incomplete"), g = r.groups[0], p = (n) => TK.fmt((100 * n) / r.total, 0); return `<b>${TK.fmt(r.fails.length)}</b> of ${TK.fmt(r.calls.length)} calls failed or dropped${r.total > r.fails.length ? `, and ${TK.fmt(r.total - r.fails.length)} fallbacks failed on top` : ""}. ${o.length ? `${o.slice(0, 3).map((x, i) => `${i ? "" : "<b>"}${x.owner} owns ${p(x.n)} %${i ? "" : "</b>"}`).join(", ")}. ` : ""}The largest group is ${g.what.replace(/^[A-Z](?=[a-z])/, (c) => c.toLowerCase())} on ${g.node}, ${TK.fmt(g.n)} time${g.n === 1 ? "" : "s"}.${r.inc ? ` For ${r.inc} call${r.inc === 1 ? "" : "s"} a record is missing, so no domain is named.` : ""}`; },
    facts: (r) => { const n = (o) => { const x = r.byOwner.find((y) => y.owner === o); return x ? x.n : 0; }, s = r.groups.find((g) => g.what === "SIP 503"); return { calls: r.calls.length, failed: r.fails.length, ran: n("RAN"), epc: n("EPC"), ims: n("IMS"), cs_core: n("CS core"), core_5g: n("5G core"), unknown: n("Incomplete"), top: r.groups[0].what + " / " + r.groups[0].node, first_503: s ? Math.round(s.first / 1000) : -1, order: r.byOwner.map((x) => x.owner).join(" > ") }; },
    /* end page text */
    inputs: [
      { id: "ims", name: "IMS statistics and CDRs", get: "P-CSCF, S-CSCF and TAS managers", fmt: "CSV, one row per call: time, final SIP code, nodes, cell, charging ID, duration, how it ended", accept: ".csv,.xlsx,.zip,.txt" },
      { id: "bearer", name: "Voice bearer records", get: "PCRF or PCF · Rx, Gx, N5, N7", fmt: "CSV: charging ID, result, result code, node", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "rel", name: "Release causes", get: "MME and AMF element managers", fmt: "CSV: hour, cell, cause, count", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "fb", name: "SRVCC and EPS fallback statistics", get: "MME, MSC and AMF managers", fmt: "CSV: day, node, procedure, attempts, successes, cause", accept: ".csv,.xlsx,.zip,.txt", optional: true },
    ],
    steps: ["Integrity check", "Identities masked", "Time to UTC", "Joined per call", "Domain assigned", "Gaps marked"],
    miss: "Only the IMS records are needed. A call whose bearer or release record is not in the files is marked as owner not known, never put on a domain by guess.",
    sample, run, render,
    deliver: [
      { name: "Voice_Failure_Split", fmt: ["pdf", "png"], desc: "The failures per domain, node and day with the evidence for each group.", make: async (res, f) => {
        if (f === "png") return (await TK.svgRaster(rankSvg(res), "png")).bytes;
        return TK.makeDoc({ title: "Voice failure split", subtitle: "Every failed call, owned by one domain", meta: TK.reportMeta(TK.S.ctx), blocks: [{ callout: { text: res.groups[0] ? `Top failure: ${res.groups[0].what} on ${res.groups[0].node}, ${TK.fmt(res.groups[0].share, 0)} % of failed calls, owned by ${res.groups[0].owner}.` : "No failed calls.", tone: "red" } }, { svg: rankSvg(res), caption: "Share of failed calls by code and node" }, { svg: splitSvg(res), caption: "Failed calls per domain" }, { svg: daySvg(res), caption: "Per UTC day" }, { h: "Findings" }, { bullets: findings(res).map((x) => `${x.t}. ${x.x} ${x.ref}`) }, { h: "Method" }, { bullets: ["Busy, cancelled, declined and unanswered calls are normal outcomes and are not counted.", "A call refused at the PCRF or PCF belongs to the packet core; a drop with a radio-loss release on its cell in the same hour belongs to the RAN; SIP 5xx from an IMS node belongs to the IMS.", "SRVCC and EPS fallback failures above the best node's rate are counted for their node.", "Calls with a missing leg are marked incomplete and never assigned."] }] }, f);
      } },
      { name: "SIP_Codes_By_Node", fmt: ["xlsx"], desc: "Each SIP code per node with its count and first and last time, and the failed calls one per row.", make: async (res) => TK.xlsx.write([{ name: "Codes by node", headers: ["SIP code", "Meaning", "Node", "Owner", "Count", "First seen (UTC)", "Last seen (UTC)", "Reference"], rows: Array.from(TK.groupBy(res.fails, (x) => x.code + "|" + (x.scscf || x.pcscf)).entries()).map(([k, rs]) => { const l = TK.std.lookup("SIP", rs[0].code); return [rs[0].code, l.name, rs[0].scscf || rs[0].pcscf, TK.uniq(rs.map((r) => r.owner)).join(", "), rs.length, TK.fmtTime(Math.min(...rs.map((r) => r.t))), TK.fmtTime(Math.max(...rs.map((r) => r.t))), l.ref]; }).sort((a, b) => b[4] - a[4]) }, { name: "Failed calls", headers: ["Time (UTC)", "Owner", "Failure", "Node or cell", "SIP code", "Evidence"], rows: res.fails.map((x) => [TK.fmtTime(x.t), x.owner, x.what, x.node, x.code, x.ref]) }], { title: "SIP codes by node" }) },
      { name: "Fallback_Success", fmt: ["xlsx", "png"], desc: "SRVCC and EPS fallback attempts, successes and causes per node and per day.", make: async (res, f) => {
        if (f === "png") { const s = fbSvg(res); if (!s) throw new Error("No SRVCC or EPS fallback statistics in the files"); return (await TK.svgRaster(s, "png")).bytes; }
        return TK.xlsx.write([{ name: "Per node", headers: ["Procedure", "Node", "Attempts", "Successes", "Success %", "Failure causes as exported"], rows: res.fbG.map((g) => [g.proc, g.node, g.a, g.s, +g.pct.toFixed(2), g.causes.join("; ")]) }, { name: "Per day", headers: ["Day", "Procedure", "Node", "Attempts", "Successes"], rows: res.fbG.flatMap((g) => g.rs.map((x) => [TK.fmtTime(x.d, { dateOnly: true }), g.proc, g.node, x.a, x.s])) }], { title: "Fallback success" });
      } },
    ],
    money: { terms: [{ id: "a", label: "Failed calls avoided per month", auto: (res) => (res.total ? (res.total * 30) / res.nDays : NaN) }, { id: "b", label: "Revenue per call" }, { id: "c", label: "Escalation hours saved" }, { id: "d", label: "Engineering rate" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per month", note: "Failures per month are scaled from the days in your files. The other three figures are yours." },
    tech: ["Send each group of failed calls to one team, with the node and the code.", "Follow the failures per domain and per day after a restart or a change.", "Compare SRVCC and EPS fallback between nodes that should behave alike."],
  });
})();
