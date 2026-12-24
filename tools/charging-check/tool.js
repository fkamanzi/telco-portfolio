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
/* CO-10 Charging Check */
(function () {
  const HOUR = 3600000, DAY = 86400000;
  const D = Date.UTC(2026, 9, 10);                      // sample: yesterday, 10 October 2026
  const local = (t) => TK.fmtTime(t + 120 * 60000, { sec: true, noZone: true });
  const RG = [[10, "Internet", "MB"], [20, "Video bundle", "MB"], [30, "Social bundle", "MB"]];

  function sample() {
    const R = TK.rng(1010);
    const prof = (h) => 0.15 + 0.85 * Math.pow(Math.max(0, Math.sin((Math.PI * (h - 5)) / 19)), 1.2);
    const gw = ["charging_id,imsi,pgw,rating_group,start_time,end_time,volume_ul_mb,volume_dl_mb"];
    const cc = ["request_time,session_id,imsi,ocs_peer,cc_request_type,rating_group,result_code,ccfh,used_units_mb"];
    let n = 0;
    while (n < 7800) {
      const t = D + Math.floor(R() * DAY); const hl = ((t / HOUR) % 24 + 2) % 24; if (R() > prof(hl)) continue; n++;
      const id = "0x" + (TK.hash32("s" + n) >>> 0).toString(16).padStart(8, "0"); const imsi = "0010101" + String(R.int(10000000, 99999999));
      const rg = R() < 0.6 ? 10 : R() < 0.6 ? 20 : 30; const dur = R.int(60, 3600); const dl = +(R() * (rg === 20 ? 450 : 80)).toFixed(2), ul = +(dl * (0.05 + R() * 0.1)).toFixed(2);
      gw.push([id, imsi, "PGW-1", rg, local(t), local(t + dur * 1000), ul, dl].join(","));
      const peer = n % 2 ? "OCS-1" : "OCS-2";
      let code = 2001, ccfh = "CONTINUE";
      const utcH = new Date(t).getUTCHours();
      if (peer === "OCS-2" && utcH >= 16 && utcH < 19) { const u = R(); if (u < 0.085) code = "timeout"; else if (u < 0.14) code = 3004; }
      if (peer === "OCS-1" && t >= D + 10 * HOUR && t < D + 10 * HOUR + 40 * 60000 && R() < 0.35) code = 3002;
      if (code !== 2001 && R() < 0.12) ccfh = "TERMINATE";
      if (R() < 0.004) continue;                               // no credit-control record exported for this session
      cc.push([local(t), id, imsi, peer, "INITIAL", rg, code, ccfh, code === 2001 ? (ul + dl).toFixed(2) : ""].join(","));
    }
    const svc = ["rating_group,service,unit", ...RG.map((r) => r.join(","))].join("\n");
    return { cc: [{ name: "ocs_credit_control_2026-10-10.csv", data: cc.join("\n") }], gw: [{ name: "pgw_charging_cdrs_2026-10-10.csv", data: gw.join("\n") }], svc: [{ name: "services_rating_groups.csv", data: svc }] };
  }

  async function tables(files) { const o = []; for (const f of files || []) for (const t of await f.sheets()) o.push({ f, t }); return o; }
  const decode = (code) => {
    if (code === "timeout") return { label: "No answer in time", name: "credit-control request timed out", ref: "IETF RFC 8506 (formerly RFC 4006): Tx timer and failure handling" };
    const n = Number(code); const l = TK.std.lookup("Diameter", n); return { label: `${n} · ${l.name.replace(/^DIAMETER_/, "").toLowerCase().replace(/_/g, " ")}`, name: l.name, ref: l.ref };
  };

  async function run(ctx) {
    const F = ctx.files;
    if (!(F.cc || []).length || !(F.gw || []).length) ctx.fail("Both sides are needed: credit-control records and gateway usage records for the same days.", [{ what: "Credit-control records", how: "From the OCS or CHF (statistics per session, or Diameter Gy/Ro and Nchf logs), CSV, identities masked or raw (masked on arrival)." }, { what: "Gateway usage records", how: "Charging CDRs from the PGW or SMF for the same days." }]);
    ctx.step(0, "run");
    const S = new Map(); const ccRows = []; const idCols = new Set();
    for (const { f, t } of await tables(await TK.core.expand(ctx, F.cc))) {
      const ti = t.idx([/request[ _]?time|^time|timestamp|event[ _]?time/i, /time/i]), si = t.idx([/session[ _]?id|charging[ _]?id|session/i]), pi = t.idx([/peer|ocs|chf|node/i]), ri = t.idx([/result[ _]?code|result|code/i]), hi = t.idx([/ccfh|failure[ _]?handling/i]), gi = t.idx([/rating[ _]?group|^rg$/i]), ui = t.idx([/used|units|volume/i]);
      if (si < 0 || ri < 0) { ctx.log(`${f.name}: needs session ID and result code columns; skipped`, "w"); continue; }
      const idx = t.headers.map((h, k) => (TK.mask.idColumn(h) ? k : -1)).filter((k) => k >= 0); idx.forEach((k) => idCols.add(t.headers[k]));
      t.rows.forEach((r) => { idx.forEach((k) => (r[k] = TK.mask.value(r[k], TK.mask.typeOf(t.headers[k])))); const tm = ti >= 0 ? TK.parseTime(r[ti]) : NaN; const code = /time/i.test(String(r[ri])) ? "timeout" : String(r[ri]).trim(); ccRows.push({ t: tm, sid: String(r[si]).trim(), peer: pi >= 0 ? r[pi] : "OCS", code, ccfh: hi >= 0 ? String(r[hi]).toUpperCase() : "", rg: gi >= 0 ? String(r[gi]) : "", used: ui >= 0 ? TK.num(r[ui]) : NaN }); });
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} credit-control rows · failure handling ${hi >= 0 ? "✓" : "– (sessions after a failure assumed to continue)"} · rating group ${gi >= 0 ? "✓" : "–"}`);
    }
    for (const c of ccRows) { const k = c.sid + "|" + c.rg; const a = S.get(k) || []; a.push(c); S.set(k, a); }
    const gws = [];
    for (const { f, t } of await tables(await TK.core.expand(ctx, F.gw))) {
      const si = t.idx([/charging[ _]?id|session[ _]?id|session/i]), ti = t.idx([/start/i, /time/i]), gi = t.idx([/rating[ _]?group|^rg$/i]), ui = t.idx([/ul|uplink/i]), di = t.idx([/dl|downlink/i]), vi = t.idx([/^(volume|(total[ _]?)?(volume[ _]?)?(kb|mb|gb|bytes|octets)|total[ _]?volume)$/i]);
      if (si < 0) { ctx.log(`${f.name}: needs a charging or session ID column; skipped`, "w"); continue; }
      const per = (k) => { const h = k >= 0 ? t.headers[k] : ""; return /gb|giga/i.test(h) ? 1024 : /kb|kilo/i.test(h) ? 1 / 1024 : /byte|octet/i.test(h) && !/mb|mega/i.test(h) ? 1 / 1048576 : 1; };   // the column name says the unit; no unit means MB
      const idx = t.headers.map((h, k) => (TK.mask.idColumn(h) ? k : -1)).filter((k) => k >= 0); idx.forEach((k) => idCols.add(t.headers[k]));
      t.rows.forEach((r) => idx.forEach((k) => (r[k] = TK.mask.value(r[k], TK.mask.typeOf(t.headers[k])))));
      t.rows.forEach((r) => gws.push({ sid: String(r[si]).trim(), t: ti >= 0 ? TK.parseTime(r[ti]) : NaN, rg: gi >= 0 ? String(r[gi]) : "", mb: vi >= 0 ? (TK.num(r[vi]) || 0) * per(vi) : (TK.num(r[ui]) || 0) * per(ui) + (TK.num(r[di]) || 0) * per(di) }));
      ctx.log(`${f.name}: ${TK.fmt(t.rows.length)} gateway usage records`);
    }
    ctx.step(0, "ok", `${TK.fmt(ccRows.length)} credit-control rows · ${TK.fmt(gws.length)} gateway records`);
    ctx.step(1, "ok", idCols.size ? `${TK.fmt(TK.mask.count)} values masked in ${Array.from(idCols).join(", ")}; never shown, never exported` : "No identity column found");
    const days = (a) => new Set(a.filter((x) => Number.isFinite(x.t)).map((x) => Math.floor(x.t / DAY)));
    const dc = days(ccRows), dg = days(gws); const both = Array.from(dg).filter((d) => dc.has(d)); const onlyG = Array.from(dg).filter((d) => !dc.has(d)), onlyC = Array.from(dc).filter((d) => !dg.has(d));
    const st = TK.time.stats; ctx.step(2, onlyG.length || onlyC.length ? "warn" : "ok", `${both.length} day(s) on both sides${onlyG.length ? ` · ${onlyG.length} day(s) only in gateway records: not reconciled` : ""}${onlyC.length ? ` · ${onlyC.length} day(s) only in credit control` : ""} · ${TK.fmt(st.noZone)} naive times read as ${TK.fmtOffset(TK.time.defaultOffset)}`);
    if (!both.length) ctx.fail("The two sides share no day, so nothing can be reconciled.", [{ what: "Credit-control and gateway records for the same days", how: `Gateway days: ${Array.from(dg).map((d) => TK.fmtTime(d * DAY, { dateOnly: true })).join(", ") || "none"}; credit-control days: ${Array.from(dc).map((d) => TK.fmtTime(d * DAY, { dateOnly: true })).join(", ") || "none"}.` }]);
    // decode
    const fails = ccRows.filter((c) => c.code !== "2001" && c.code !== "2002");
    const codes = Array.from(TK.groupBy(fails, (c) => c.code).entries()).map(([c, rs]) => Object.assign({ code: c, n: rs.length }, decode(c))).sort((a, b) => b.n - a.n);
    ctx.step(3, "ok", codes.map((c) => `${c.code === "timeout" ? "no answer" : c.code} ×${TK.fmt(c.n)}`).join(" · ") || "every request answered 2001");
    // reconcile per session and rating group
    const svc = new Map(); for (const { t } of await tables(F.svc)) { const gi = t.idx([/rating[ _]?group|^rg$/i]), ni = t.idx([/service|name/i]), ui = t.idx([/unit/i]), ti = t.idx([/tariff|rate|price/i]); if (gi < 0) continue; t.rows.forEach((r) => svc.set(String(r[gi]).trim(), { name: ni >= 0 ? r[ni] : "RG " + r[gi], unit: ui >= 0 ? r[ui] : "MB", tariff: ti >= 0 ? TK.num(r[ti]) : NaN })); }
    const unch = []; let charged = 0, termd = 0, matched = 0;
    for (const g of gws) {
      if (!Number.isFinite(g.t) || !both.includes(Math.floor(g.t / DAY)) || !(g.mb > 0)) continue;
      const cs = S.get(g.sid + "|" + g.rg) || S.get(g.sid + "|") || [];
      if (!cs.length) { unch.push(Object.assign({ why: "No credit-control record", code: "none", peer: "–" }, g)); continue; }
      matched++;
      const ok = cs.some((c) => c.code === "2001" || c.code === "2002");
      if (ok) { charged++; continue; }
      const c = cs[0]; if (c.ccfh === "TERMINATE") { termd++; continue; }
      unch.push(Object.assign({ why: decode(c.code).label, code: c.code, peer: c.peer, ccfh: c.ccfh || "assumed continue", ct: c.t }, g));
    }
    ctx.step(4, "ok", `${TK.fmt(matched)} sessions matched on session ID and rating group · ${TK.fmt(charged)} charged · ${TK.fmt(termd)} stopped by failure handling`);
    ctx.step(5, unch.length ? "warn" : "ok", `${TK.fmt(unch.length)} sessions with usage and no charge, ${TK.fmt(unch.filter((u) => u.code === "none").length)} of them with no credit-control record at all`);
    const byWhy = Array.from(TK.groupBy(unch, (u) => u.why).entries()).map(([w, rs]) => ({ why: w, n: rs.length, mb: TK.sum(rs.map((r) => r.mb)), peers: TK.uniq(rs.map((r) => r.peer)), hours: TK.uniq(rs.map((r) => new Date(r.t).getUTCHours())).sort((a, b) => a - b), code: rs[0].code })).sort((a, b) => b.n - a.n);
    const bySvc = Array.from(TK.groupBy(unch, (u) => u.rg).entries()).map(([rg, rs]) => { const s = svc.get(rg) || { name: "RG " + rg, unit: "MB", tariff: NaN }; return { rg, name: s.name, unit: s.unit, tariff: s.tariff, n: rs.length, mb: TK.sum(rs.map((r) => r.mb)) }; }).sort((a, b) => b.mb - a.mb);
    const peerHour = new Map(); for (const c of fails) { if (!Number.isFinite(c.t)) continue; const k = c.peer + "|" + new Date(c.t).getUTCHours(); peerHour.set(k, (peerHour.get(k) || 0) + 1); }
    const peers = TK.uniq(ccRows.map((c) => c.peer)).sort();
    const reqPeerHour = new Map(); for (const c of ccRows) { if (!Number.isFinite(c.t)) continue; const k = c.peer + "|" + new Date(c.t).getUTCHours(); reqPeerHour.set(k, (reqPeerHour.get(k) || 0) + 1); }
    return { unch, byWhy, bySvc, codes, peers, peerHour, reqPeerHour, charged, termd, matched, both, onlyG, gws, ccRows };
  }

  const WHYC = ["var(--red)", "var(--amber)", "var(--purple)", "var(--navy)", "var(--muted)"];
  function splitSvg(res) { return TK.viz.split(res.byWhy.map((b, i) => ({ label: `${b.why} · ${TK.fmt(b.n)}`, value: b.n, color: WHYC[i % WHYC.length] }))); }
  function heatSvg(res) {
    const hrs = TK.range(24);
    const vals = res.peers.map((p) => hrs.map((h) => { const f = res.peerHour.get(p + "|" + h) || 0, r = res.reqPeerHour.get(p + "|" + h) || 0; return r ? TK.clamp((f / r) * 6, 0, 1) : NaN; }));
    const txt = res.peers.map((p) => hrs.map((h) => { const f = res.peerHour.get(p + "|" + h) || 0, r = res.reqPeerHour.get(p + "|" + h) || 0; return r && f ? TK.fmt((100 * f) / r, 0) : ""; }));
    return TK.viz.heat(res.peers, hrs.map((h) => String(h).padStart(2, "0")), vals, txt, { lw: 90, cw: 34, rh: 34 });
  }
  function svcSvg(res) { return TK.viz.bars(res.bySvc.map((s, i) => ({ label: s.name, sub: `rating group ${s.rg} · ${TK.fmt(s.n)} sessions`, value: s.mb, text: `${TK.fmt(s.mb, 0)} ${s.unit}`, tag: Number.isFinite(s.tariff) ? `× ${s.tariff} per ${s.unit}` : "tariff: your figure", tagColor: "var(--muted)", focus: i === 0 })), { lw: 280, tagw: 160 }); }
  function findings(res) {
    const f = res.byWhy.map((b) => ({ t: `${b.why}: ${TK.fmt(b.n)} sessions, ${TK.fmt(b.mb, 0)} MB uncharged`, x: `${b.code === "none" ? "The gateway wrote usage, and the credit-control file has no record for the session. It is counted as not charged until a record is found." : `Seen towards ${b.peers.join(", ")} in ${b.hours.length > 6 ? `${b.hours.length} different hours` : `the hour${b.hours.length === 1 ? "" : "s"} of ${b.hours.map((h) => String(h).padStart(2, "0") + ":00").join(", ")} UTC`}. Failure handling let the sessions run on without charging.`}`, ref: b.code === "none" ? "Check the mediation export for these session IDs" : decode(b.code).ref, tone: b.code === "none" ? "amber" : "red" }));
    if (res.termd) f.push({ t: `${TK.fmt(res.termd)} sessions stopped by failure handling (TERMINATE)`, x: "No revenue leaks here, but the user lost the session when credit control failed.", ref: "IETF RFC 8506 (formerly RFC 4006): Credit-Control-Failure-Handling AVP", tone: "amber" });
    if (res.onlyG.length) f.push({ t: `${res.onlyG.length} day(s) present only in the gateway records`, x: res.onlyG.map((d) => TK.fmtTime(d * DAY, { dateOnly: true })).join(", ") + ": reconciliation stops there; add the credit-control records for those days.", tone: "amber" });
    return f;
  }
  function render(res, el) {
    const mb = TK.sum(res.unch.map((u) => u.mb));
    el.append(TK.ui.tiles([
      { k: "Sessions with usage", v: TK.fmt(res.charged + res.unch.length + res.termd), d: `${res.both.length} day${res.both.length === 1 ? "" : "s"} compared`, state: "info" },
      { k: "Uncharged sessions", v: TK.fmt(res.unch.length), d: `${TK.pct(res.unch.length / Math.max(1, res.charged + res.unch.length + res.termd), 1)} of sessions with usage`, state: res.unch.length ? "bad" : "good" },
      { k: "Uncharged volume", v: `${TK.fmt(mb / 1024, 1)} GB`, d: res.bySvc[0] ? `most in ${res.bySvc[0].name}` : "", state: mb ? "bad" : "good" },
      { k: "Top cause", v: res.byWhy[0] ? res.byWhy[0].why.split(" · ")[0] : "–", d: res.byWhy[0] ? res.byWhy[0].peers.join(", ") : "", state: "warn" },
    ]));
    const sp = splitSvg(res); el.appendChild(TK.ui.card("Sessions with usage but no charge, by cause", sp, { svg: sp, png: "Uncharged_By_Cause", src: "matched on session ID and rating group" }));
    el.appendChild(TK.ui.findings(findings(res)));
    const hm = heatSvg(res); el.appendChild(TK.ui.card("Credit-control failures per peer and hour", hm, { svg: hm, png: "Result_Codes_Per_Peer", src: "% of requests failing · hour in UTC" }));
    const sv = svcSvg(res); el.appendChild(TK.ui.card("Volume not charged, per service", sv, { svg: sv, png: "Leakage_Per_Service", src: "add a tariff column to see money" }));
    el.appendChild(TK.ui.card("Result codes", TK.ui.table(["Code", "Meaning", "Count", "Reference"], res.codes.map((c) => [c.code === "timeout" ? "no answer" : c.code, c.name, c.n, c.ref]))));
  }

  TK.tool({
    code: "CO-10", name: "Charging Check", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Finds the data sessions that used the network and were never charged, with the result code, the charging node and the hour behind each one.",
    intro: "Load credit-control records from the OCS or CHF and usage records from the PGW or SMF for the same days. They are matched on session and rating group, and every session with volume but no successful charge is counted with its cause.",
    /* page text */
    who: "For charging, revenue assurance and packet core teams.",
    seo: "Match PGW or SMF usage records with OCS or CHF credit-control records and list the data sessions that were never charged, with cause, node and hour.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["A session counts as charged when one request for it succeeded. A session charged for part of its volume is not caught.", "It shows volume, not money, until you give a tariff per rating group or the rate below.", "A missing credit-control record can be a lost export and not lost charging. Look for the record before you count the loss.", "Volume columns are read in MB unless the column name says bytes, KB or GB."],
    sources: [["RFC 8506", "https://www.rfc-editor.org/rfc/rfc8506", "Diameter credit control and its failure handling"], ["RFC 6733", "https://www.rfc-editor.org/rfc/rfc6733", "Diameter result codes"], ["3GPP TS 32.299", "https://www.3gpp.org/dynareport/32299.htm", "online charging on Gy and Ro"]],
    verdict: (r) => { const n = r.charged + r.unch.length + r.termd, mb = TK.sum(r.unch.map((u) => u.mb)), w = r.byWhy.slice().sort((a, b) => b.mb - a.mb)[0], vol = (x) => (x >= 1024 ? `${TK.fmt(x / 1024, 1)} GB` : `${TK.fmt(x, 0)} MB`); if (!r.unch.length) return `All <b>${TK.fmt(n)}</b> sessions with usage ${r.termd ? "were charged or stopped by failure handling" : "were charged"} on the ${r.both.length === 1 ? "day" : `${r.both.length} days`} both files cover.`; return `<b>${TK.fmt(r.unch.length)}</b> of ${TK.fmt(n)} sessions used data and were not charged: <b>${vol(mb)}</b>. The most volume went with ${w.code === "none" ? "sessions that have no credit-control record" : `"${w.why.replace(/^\d+ · /, "").toLowerCase()}"${w.code === "timeout" ? "" : ` (${w.code})`} towards ${w.peers.join(" and ")}`}, ${vol(w.mb)} in ${TK.fmt(w.n)} session${w.n === 1 ? "" : "s"}.`; },
    facts: (r) => { const h = Array.from(r.reqPeerHour.entries()).map(([k, n]) => [k, (100 * (r.peerHour.get(k) || 0)) / n]).sort((a, b) => b[1] - a[1])[0]; return { sessions: r.charged + r.unch.length + r.termd, charged: r.charged, stopped: r.termd, uncharged: r.unch.length, uncharged_mb: TK.sum(r.unch.map((u) => u.mb)), causes: r.byWhy.map((b) => `${b.code}:${b.n}`).sort().join(" "), top_service: r.bySvc[0] ? r.bySvc[0].name : "", top_service_mb: r.bySvc[0] ? r.bySvc[0].mb : 0, worst_hour: h[0], worst_hour_pct: h[1] }; },
    /* end page text */
    inputs: [
      { id: "cc", name: "Credit-control records", get: "OCS or CHF statistics or Diameter logs", fmt: "CSV, one row per request: time, session ID, node, rating group, result code, failure handling", accept: ".csv,.xlsx,.zip,.txt" },
      { id: "gw", name: "Gateway usage records", get: "PGW or SMF charging data", fmt: "CSV, one row per session and rating group: session ID, start time, volume up and down", accept: ".csv,.xlsx,.zip,.txt" },
      { id: "svc", name: "Services and rating groups", get: "Charging configuration", fmt: "CSV: rating group, service, unit, and tariff if you have it", accept: ".csv,.xlsx,.txt", optional: true },
    ],
    steps: ["Integrity check", "Identities masked", "Time to UTC", "Codes decoded", "Records matched", "Unmatched counted"],
    miss: "Both files are needed. A day found on one side only is named and left out of the comparison. Without a failure handling column, a session is taken to have continued after a failed request.",
    sample, run, render,
    deliver: [
      { name: "Result_Codes_Per_Peer", fmt: ["xlsx", "png"], desc: "Requests and failures per charging node and hour, with each result code explained.", make: async (res, f) => f === "png" ? (await TK.svgRaster(heatSvg(res), "png")).bytes : TK.xlsx.write([{ name: "Per peer and hour", headers: ["Peer", "Hour (UTC)", "Requests", "Failures", "Failure %"], rows: res.peers.flatMap((p) => TK.range(24).map((h) => { const r = res.reqPeerHour.get(p + "|" + h) || 0, x = res.peerHour.get(p + "|" + h) || 0; return [p, h, r, x, r ? +((100 * x) / r).toFixed(2) : ""]; })) }, { name: "Codes", headers: ["Code", "Meaning", "Count", "Reference"], rows: res.codes.map((c) => [c.code, c.name, c.n, c.ref]) }], { title: "Result codes per peer" }) },
      { name: "Unmatched_Sessions", fmt: ["csv"], desc: "The sessions with usage and no charge, one per row, without subscriber identities.", make: async (res) => TK.csv.stringify(["session_id", "rating_group", "start_utc", "volume_mb", "cause", "peer", "failure_handling"], res.unch.map((u) => [u.sid, u.rg, TK.fmtTime(u.t), u.mb.toFixed(2), u.why, u.peer, u.ccfh || ""])) },
      { name: "Leakage_Estimate", fmt: ["pdf"], desc: "Volume not charged per service and cause, valued where you gave a tariff.", make: async (res, f) => TK.makeDoc({ title: "Charging leakage estimate", subtitle: "Sessions with usage and no charge, per service", meta: TK.reportMeta(TK.S.ctx), blocks: [{ callout: { text: `${TK.fmt(res.unch.length)} sessions carried ${TK.fmt(TK.sum(res.unch.map((u) => u.mb)), 0)} MB with no charge.`, tone: "red" } }, { svg: splitSvg(res), caption: "By cause" }, { svg: svcSvg(res), caption: "By service" }, { h: "Leakage per service" }, { table: { headers: ["Service", "Rating group", "Sessions", "Uncharged volume", "Tariff (your figure)", "Leakage"], rows: res.bySvc.map((s) => [s.name, s.rg, s.n, `${TK.fmt(s.mb, 0)} ${s.unit}`, Number.isFinite(s.tariff) ? s.tariff : "", Number.isFinite(s.tariff) ? TK.fmt(s.mb * s.tariff, 2) : ""]) } }, { h: "Causes" }, { bullets: findings(res).map((x) => `${x.t}. ${x.x}`) }, { h: "Method" }, { bullets: ["A session counts as charged when a credit-control answer 2001 exists for its session ID and rating group.", "A failed answer with failure handling CONTINUE means the session ran uncharged; TERMINATE means it stopped.", "A gateway session with no credit-control record is counted as not charged."] }] }, f) },
    ],
    money: { terms: [{ id: "a", label: "Uncharged volume per day", unit: "MB", auto: (res) => TK.sum(res.unch.map((u) => u.mb)) / Math.max(1, res.both.length) || NaN }, { id: "b", label: "Rate per MB" }, { id: "c", label: "Days the fault lasts" }], ops: ["×", "×"], expr: "a*b*c", result: "Leakage stopped", note: "The volume comes from your records. The rate and the number of days are yours." },
    tech: ["Check the day after a charging node was busy or restarted.", "See whether failure handling lets sessions run free or cuts them off when the OCS does not answer.", "Give mediation the list of sessions whose credit-control record is missing."],
  });
})();
