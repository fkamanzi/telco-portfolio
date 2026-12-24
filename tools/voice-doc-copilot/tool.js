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

/* Documentation library engine: read the documents you license (HTML, text, DOCX, PDF text, XML, CSV/XLSX
   reference lists), split them into quotable passages with their page or section, tag each with vendor, node type
   and release, index them (BM25) and answer questions with verbatim passages only. Nothing is generated. */
TK.docs = {};
const DOC_STOP = new Set("a an the of and or to in on for with by is are was be this that which what does do our your from at as it its into per how when where who whom any all can there their them than then not no".split(" "));
TK.docs.tokens = (s) => {
  const out = [];
  String(s).replace(/[A-Za-z][A-Za-z0-9]*(?:[._-][A-Za-z0-9]+)*|\d+(?:\.\d+)?/g, (w) => {
    const lw = w.toLowerCase(); if (!DOC_STOP.has(lw)) out.push(lw);
    const parts = w.replace(/([a-z])([A-Z])/g, "$1 $2").split(/[._\s-]+/).map((x) => x.toLowerCase()).filter((x) => x.length > 1 && !DOC_STOP.has(x));
    if (parts.length > 1) parts.forEach((p) => out.push(p));
    return "";
  });
  return out;
};

/* ---------- readers ---------- */
/* the same reading without a browser's HTML parser: headings and text blocks in document order */
TK.docs.htmlLite = (html) => {
  const s = String(html).replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style|nav)\b[\s\S]*?<\/\1>/gi, ""), strip = (x) => TK.xmlDecode(String(x || "").replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
  const tag = (t) => strip((new RegExp(`<${t}\\b[^>]*>([\\s\\S]*?)<\\/${t}>`, "i").exec(s) || [])[1]), chunks = []; let section = tag("h1") || tag("title");
  s.replace(/<(h[1-4]|p|li|dt|dd|pre|blockquote|tr)\b[^>]*>([\s\S]*?)<\/\1>/gi, (m, t, b) => { const x = strip(b); if (!x) return m; if (/^h/i.test(t)) { section = x; chunks.push({ text: x, section, head: true }); } else chunks.push({ text: x, section }); return m; });
  return { title: tag("title") || tag("h1"), chunks };
};
TK.docs.fromHtml = (html) => {
  if (typeof DOMParser === "undefined") return TK.docs.htmlLite(html);
  const doc = new DOMParser().parseFromString(html, "text/html"); doc.querySelectorAll("script,style,nav").forEach((e) => e.remove());
  const chunks = []; let section = (doc.querySelector("h1,title") || {}).textContent || "";
  const walk = (el) => { for (const c of Array.from(el.children)) { const tg = c.tagName; if (/^H[1-4]$/.test(tg)) { section = c.textContent.trim(); chunks.push({ text: section, section, head: true }); } else if (/^(P|LI|TD|DD|DT|PRE|BLOCKQUOTE|TR)$/.test(tg) && !c.querySelector("p,li,table,div")) { const t = c.textContent.replace(/\s+/g, " ").trim(); if (t) chunks.push({ text: t, section }); } else walk(c); } };
  walk(doc.body || doc.documentElement); return { title: (doc.querySelector("title") || doc.querySelector("h1") || {}).textContent || "", chunks };
};
TK.docs.fromText = (text) => {
  const chunks = []; let section = ""; let page = 1;
  text.split(/\n\s*\n/).forEach((blk) => { const t = blk.replace(/\s+/g, " ").trim(); if (!t) return; if (/\f/.test(blk)) page++; const h = /^#{1,4}\s+(.*)$/.exec(blk.trim()) || (t.length < 80 && /^[A-Z0-9][A-Z0-9 .:_-]+$/.test(t) ? [0, t] : null); if (h) { section = h[1].trim(); chunks.push({ text: section, section, head: true, page }); } else chunks.push({ text: t, section, page }); });
  return { title: chunks[0] ? chunks[0].text.slice(0, 80) : "", chunks };
};
TK.docs.fromDocx = async (bytes) => {
  const ents = TK.zip.read(bytes); const e = ents.find((x) => x.name === "word/document.xml"); if (!e) throw new Error("Not a Word document (word/document.xml missing)");
  const xml = await e.text(); const chunks = []; let section = "";
  for (const p of xml.split(/<\/w:p>/)) { const t = (p.match(/<w:t[^>]*>([^<]*)<\/w:t>/g) || []).map((x) => TK.xmlDecode(x.replace(/<[^>]+>/g, ""))).join("").replace(/\s+/g, " ").trim(); if (!t) continue; const st = /<w:pStyle w:val="([^"]+)"/.exec(p); if (st && /heading|title/i.test(st[1])) { section = t; chunks.push({ text: t, section, head: true }); } else chunks.push({ text: t, section }); }
  return { title: chunks[0] ? chunks[0].text : "", chunks };
};
TK.docs.fromTable = (tb) => {
  const ni = tb.idx([/^(counter|counter[ _]?name|name|alarm[ _]?name|alarm|kpi|measurement|parameter)$/i, /name|counter|alarm/i]); const chunks = [];
  if (ni < 0) return { title: tb.name, chunks };
  for (const r of tb.rows) { const name = String(r[ni] || "").trim(); if (!name) continue; const fields = tb.headers.map((h, i) => (i === ni || r[i] === "" || r[i] === undefined ? null : `${h}: ${r[i]}`)).filter(Boolean); chunks.push({ text: `${name}: ${fields.join(" · ")}`, section: name, def: { name, fields: Object.fromEntries(tb.headers.map((h, i) => [h, String(r[i] === undefined ? "" : r[i])])) } }); }
  return { title: tb.name, chunks };
};

/* PDF text: objects (including object streams), Flate streams, pages, fonts with ToUnicode, Tj/TJ operators */
TK.docs.pdfText = async function (bytes) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const latin = (a, b) => { let s = ""; for (let i = a; i < b; i++) s += String.fromCharCode(u8[i]); return s; };
  const raw = latin(0, u8.length);
  if (/\/Encrypt\s/.test(raw)) throw new Error("PDF is encrypted; export an unprotected copy");
  const objs = new Map();
  const reObj = /(\d+)\s+(\d+)\s+obj\b/g; let m;
  while ((m = reObj.exec(raw))) {
    const start = m.index + m[0].length; const end = raw.indexOf("endobj", start); if (end < 0) break;
    let body = raw.slice(start, end); let stream = null;
    const si = body.indexOf("stream"); if (si >= 0 && /\/Length/.test(body.slice(0, si))) { let ds = start + si + 6; if (u8[ds] === 13) ds++; if (u8[ds] === 10) ds++; const es = raw.lastIndexOf("endstream", end); stream = u8.subarray(ds, es); body = body.slice(0, si); }
    objs.set(Number(m[1]), { dict: body, stream }); reObj.lastIndex = end;
  }
  const decode = async (o) => { if (!o.stream) return null; if (o._d) return o._d; let d = o.stream; if (/\/FlateDecode/.test(o.dict)) { try { d = await TK.zip.inflate(d); } catch (e) { try { d = await TK.zip.inflateRaw(d.subarray(2)); } catch (e2) { return null; } } } else if (/\/Filter/.test(o.dict)) return null; o._d = d; return d; };
  // object streams
  for (const [, o] of Array.from(objs)) if (/\/Type\s*\/ObjStm/.test(o.dict)) { const d = await decode(o); if (!d) continue; const s = TK.decodeText(d); const n = Number((/\/N\s+(\d+)/.exec(o.dict) || [])[1]), first = Number((/\/First\s+(\d+)/.exec(o.dict) || [])[1]); const hdr = s.slice(0, first).trim().split(/\s+/).map(Number); for (let i = 0; i < n; i++) { const id = hdr[2 * i], off = hdr[2 * i + 1], nx = i + 1 < n ? hdr[2 * i + 3] : s.length - first; if (!objs.has(id)) objs.set(id, { dict: s.slice(first + off, first + nx), stream: null }); } }
  const ref = (s, key) => { const r = new RegExp("/" + key + "\\s+(\\d+)\\s+\\d+\\s+R").exec(s); return r ? Number(r[1]) : null; };
  const refs = (s, key) => { const r = new RegExp("/" + key + "\\s*\\[([^\\]]*)\\]").exec(s); if (r) return (r[1].match(/(\d+)\s+\d+\s+R/g) || []).map((x) => Number(x.split(/\s+/)[0])); const one = ref(s, key); return one ? [one] : []; };
  // fonts: ToUnicode maps
  const cmaps = new Map();
  const cmapOf = async (fid) => {
    if (cmaps.has(fid)) return cmaps.get(fid); const fo = objs.get(fid); let map = null;
    if (fo) { const tu = ref(fo.dict, "ToUnicode"); if (tu && objs.get(tu)) { const d = await decode(objs.get(tu)); if (d) { map = { m: new Map(), w: 1 }; const s = TK.decodeText(d); const hex = (h) => parseInt(h, 16); const uni = (h) => { let o = ""; for (let i = 0; i + 4 <= h.length; i += 4) o += String.fromCharCode(hex(h.slice(i, i + 4))); return o; };
      s.replace(/beginbfchar([\s\S]*?)endbfchar/g, (x, b) => { b.replace(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g, (y, a, c) => { map.m.set(hex(a), uni(c)); map.w = Math.max(map.w, a.length / 2); return ""; }); return ""; });
      s.replace(/beginbfrange([\s\S]*?)endbfrange/g, (x, b) => { b.replace(/<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*(<([0-9A-Fa-f]+)>|\[([^\]]*)\])/g, (y, a, z, _, c, arr) => { const lo = hex(a), hi = hex(z); map.w = Math.max(map.w, a.length / 2); if (c) { const base = hex(c); for (let k = lo; k <= hi && k - lo < 5000; k++) map.m.set(k, String.fromCharCode(base + k - lo)); } else (arr.match(/<([0-9A-Fa-f]+)>/g) || []).forEach((h, i) => map.m.set(lo + i, uni(h.slice(1, -1)))); return ""; }); return ""; }); } } }
    cmaps.set(fid, map); return map;
  };
  const strBytes = (tok) => { if (tok[0] === "<") { const h = tok.slice(1, -1).replace(/\s/g, ""); const o = []; for (let i = 0; i < h.length; i += 2) o.push(parseInt(h.slice(i, i + 2).padEnd(2, "0"), 16)); return o; } const o = []; const s = tok.slice(1, -1); for (let i = 0; i < s.length; i++) { let c = s[i]; if (c === "\\") { const n = s[++i]; if (/[0-7]/.test(n)) { let k = n; while (k.length < 3 && /[0-7]/.test(s[i + 1])) k += s[++i]; o.push(parseInt(k, 8)); } else o.push({ n: 10, r: 13, t: 9, b: 8, f: 12 }[n] !== undefined ? { n: 10, r: 13, t: 9, b: 8, f: 12 }[n] : n.charCodeAt(0)); } else o.push(c.charCodeAt(0)); } return o; };
  // simple fonts without a ToUnicode map use WinAnsi: bytes 0x80–0x9F are not Latin-1
  const W = { 0x80: "€", 0x82: "‚", 0x84: "„", 0x85: "…", 0x86: "†", 0x87: "‡", 0x89: "‰", 0x8a: "Š", 0x8b: "‹", 0x8c: "Œ", 0x91: "‘", 0x92: "’", 0x93: "“", 0x94: "”", 0x95: "•", 0x96: "–", 0x97: "—", 0x99: "™", 0x9a: "š", 0x9b: "›", 0x9c: "œ", 0x9f: "Ÿ" };
  const show = (bs, cm) => { if (!cm) return bs.map((b) => W[b] || String.fromCharCode(b)).join(""); let out = ""; for (let i = 0; i < bs.length; i += cm.w) { let code = 0; for (let k = 0; k < cm.w; k++) code = code * 256 + (bs[i + k] || 0); out += cm.m.has(code) ? cm.m.get(code) : cm.w === 1 ? String.fromCharCode(code) : ""; } return out; };
  // pages in order
  const pages = []; const seen = new Set();
  const walkPages = (id) => { if (seen.has(id)) return; seen.add(id); const o = objs.get(id); if (!o) return; if (/\/Type\s*\/Pages\b/.test(o.dict)) refs(o.dict, "Kids").forEach(walkPages); else if (/\/Type\s*\/Page\b/.test(o.dict)) pages.push(id); };
  const cat = Array.from(objs.values()).find((o) => /\/Type\s*\/Catalog/.test(o.dict)); if (cat) { const pr = ref(cat.dict, "Pages"); if (pr) walkPages(pr); }
  if (!pages.length) for (const [id, o] of objs) if (/\/Type\s*\/Page\b/.test(o.dict)) pages.push(id);
  const out = [];
  for (const pid of pages) {
    const po = objs.get(pid); let res = po.dict; const rr = ref(po.dict, "Resources"); if (rr && objs.get(rr)) res = objs.get(rr).dict;
    let fontDict = (/\/Font\s*<<([\s\S]*?)>>/.exec(res) || [])[1] || ""; const fr = ref(res, "Font"); if (!fontDict && fr && objs.get(fr)) fontDict = objs.get(fr).dict;
    const fonts = {}; fontDict.replace(/\/([\w.+-]+)\s+(\d+)\s+\d+\s+R/g, (x, n, id) => { fonts[n] = Number(id); return ""; });
    let text = ""; let cur = null;
    for (const cid of refs(po.dict, "Contents")) {
      const co = objs.get(cid); if (!co) continue; const d = await decode(co); if (!d) continue; const cs = Array.from(d).map((b) => String.fromCharCode(b)).join("");
      const re = /\/([\w.+-]+)\s+[\d.]+\s+Tf|(\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]*>)\s*(Tj|'|")|\[((?:\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]*>|[\s\d.-]+)*)\]\s*TJ|(T\*|Td|TD|ET)\b/g; let x;
      while ((x = re.exec(cs))) {
        if (x[1]) { cur = fonts[x[1]] ? await cmapOf(fonts[x[1]]) : null; continue; }
        if (x[2]) { text += show(strBytes(x[2]), cur); if (x[3] !== "Tj") text += "\n"; continue; }
        if (x[4] !== undefined) { (x[4].match(/\((?:\\.|[^\\)])*\)|<[0-9A-Fa-f\s]*>|-?\d+(?:\.\d+)?/g) || []).forEach((t) => { if (/^-?\d/.test(t)) { if (Number(t) < -200) text += " "; } else text += show(strBytes(t), cur); }); continue; }
        if (x[5]) text += x[5] === "ET" ? "\n" : "\n";
      }
    }
    out.push(text.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n"));
  }
  return out;
};
TK.docs.fromPdf = async (bytes) => {
  const pages = await TK.docs.pdfText(bytes); const chunks = []; let section = "";
  pages.forEach((p, i) => { const lines = p.split(/\n/).map((l) => l.trim()).filter(Boolean); let buf = []; const flush = () => { const t = buf.join(" ").replace(/\s+/g, " ").trim(); if (t) chunks.push({ text: t, section, page: i + 1 }); buf = []; }; for (const l of lines) { if (l.length < 70 && /^(\d+(\.\d+)*\s+)?[A-Z][\w ,()/&.-]{2,}$/.test(l) && !/[.:;]$/.test(l) && buf.length !== 0 && /[.:;)]$/.test(buf[buf.length - 1])) { flush(); section = l; chunks.push({ text: l, section, head: true, page: i + 1 }); } else { buf.push(l); if (/[.;:]$/.test(l) && buf.join(" ").length > 220) flush(); } } flush(); });
  return { title: chunks[0] ? chunks[0].text.slice(0, 80) : "", chunks, pages: pages.length };
};

/* read any supported file; vendor, node type and release detected from the name and the first lines */
TK.docs.read = async function (f) {
  let r;
  if (f.kind === "html" || /\.html?$/i.test(f.name)) r = TK.docs.fromHtml(f.text());
  else if (f.kind === "pdf") r = await TK.docs.fromPdf(f.bytes);
  else if (f.kind === "docx") r = await TK.docs.fromDocx(f.bytes);
  else if (f.kind === "xlsx" || /\.csv$/i.test(f.name)) { r = { title: f.name, chunks: [] }; for (const t of await f.sheets()) r.chunks.push(...TK.docs.fromTable(t).chunks); }
  else if (f.kind === "xml") { const d = new DOMParser().parseFromString(f.text(), "application/xml"); const ch = []; Array.from(d.getElementsByTagName("*")).forEach((e) => { if (!e.children.length && e.textContent.trim().length > 20) ch.push({ text: e.textContent.replace(/\s+/g, " ").trim(), section: e.parentNode && e.parentNode.localName ? e.parentNode.localName : "" }); }); r = { title: f.name, chunks: ch }; }
  else if (f.kind === "binary") throw new Error("Binary library container: export its documents as HTML, PDF, DOCX or the reference lists as CSV, then upload those");
  else r = TK.docs.fromText(f.text());
  const head = (f.name + " " + r.title + " " + r.chunks.slice(0, 12).map((c) => c.text).join(" ")).slice(0, 3000);
  const rel = /(?:release|software release|sw release|version)\s*[:=]?\s*([A-Z]{0,3}-?\d+(?:\.\d+){0,3}[A-Za-z]?)/i.exec(head) || /\b([A-Z]{1,3}-\d{2}(?:\.\d+){1,2})\b/.exec(head) || /\b(R\d{2}(?:\.\d+)?[A-Z]?)\b/.exec(head);
  const typ = /\b(MME|AMF|SMF|UPF|PGW|SGW|HSS|UDM|AUSF|PCF|PCRF|NRF|NSSF|P-CSCF|S-CSCF|I-CSCF|TAS|MSC|MGW|STP|DRA|DEA|SEPP|eNodeB|gNodeB|BSC|RNC)\b/i.exec(head);
  const ven = /\b(Ericsson|Huawei|Nokia|ZTE|Samsung|Mavenir|Cisco|Juniper|Vendor [A-Z])\b/i.exec(head);
  const kind = /alarm/i.test(head) ? "alarm reference" : /counter|measurement|pm reference|performance/i.test(head) ? "PM reference" : "document";
  return { file: f.name, title: r.title || f.name, chunks: r.chunks, pages: r.pages || NaN, release: rel ? rel[1] : "", type: typ ? typ[1].toUpperCase() : "", vendor: ven ? ven[1] : "", kind };
};

/* BM25 index over passages */
TK.docs.index = function (docs) {
  const P = []; docs.forEach((d, di) => d.chunks.forEach((c, ci) => { if (c.head) return; P.push(Object.assign({ di, ci, doc: d, toks: TK.docs.tokens(c.text + " " + (c.section || "")) }, c)); }));
  const df = new Map(); P.forEach((p) => new Set(p.toks).forEach((t) => df.set(t, (df.get(t) || 0) + 1)));
  const avg = TK.mean(P.map((p) => p.toks.length)) || 1;
  return { P, df, avg, N: P.length };
};
TK.docs.search = function (ix, q, o) {
  o = o || {}; const qt = TK.uniq(TK.docs.tokens(q)); const k1 = 1.4, b = 0.75; const res = [];
  for (const p of ix.P) {
    if (o.filter && !o.filter(p)) continue;
    let s = 0; const tf = new Map(); p.toks.forEach((t) => tf.set(t, (tf.get(t) || 0) + 1));
    let hits = 0; for (const t of qt) { const f = tf.get(t) || 0; if (!f) continue; hits++; const idf = Math.log(1 + (ix.N - (ix.df.get(t) || 0) + 0.5) / ((ix.df.get(t) || 0) + 0.5)); s += (idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * p.toks.length) / ix.avg)); }
    if (s > 0) res.push({ p, s, cover: hits / Math.max(1, qt.length) });
  }
  return res.sort((x, y) => y.s - x.s).slice(0, o.top || 8);
};
/* definition blocks: "name — field: value · field: value" (tables) or "Name: X / Description: / Trigger: / Unit:" runs */
TK.docs.defs = function (doc) {
  const out = [];
  for (const c of doc.chunks) {
    if (c.def) { out.push({ name: c.def.name, fields: c.def.fields, text: c.text, section: c.section, page: c.page, doc }); continue; }
    const m = /^(?:Counter|Alarm|Measurement|KPI)\s*(?:name)?\s*:\s*(.+?)\s+[—–]\s+(.*)$/i.exec(c.text) || /^(?:Counter|Alarm|Measurement|KPI)\s*(?:name)?\s*[:—-]\s*([\w.\-[\]]+)\s*(.*)$/i.exec(c.text) || /^([a-z][a-z0-9]*(?:[._][a-z0-9]+)+)\s*[—:-]\s+(.*)$/.exec(c.text);
    if (m) { const fields = {}; String(m[2]).split(/\s*[·;]\s*|\s+(?=(?:Description|Trigger|Unit|Severity|Clearing|Condition|Type)\s*:)/i).forEach((kv) => { const x = /^([A-Z][\w ]{2,20}):\s*(.+)$/.exec(kv.trim()); if (x) fields[x[1].trim()] = x[2].trim(); }); out.push({ name: m[1], fields, text: c.text, section: c.section, page: c.page, doc }); }
  }
  return out;
};

/* @engines: core, docs */
/* VOICE-01 Voice Doc Copilot */
(function () {
  const STD = /\b(3GPP|TS ?\d{2}\.\d{3}|GSMA|IR\.\d{2,3}|NG\.\d{3}|ETSI|IETF|RFC ?\d{3,5})\b/i;
  const IMS_T = ["P-CSCF", "S-CSCF", "I-CSCF", "TAS", "IMS", "MRF", "SBC", "ATCF", "ATGW"];

  /* ---------- sample: a small voice library in sample wording (3GPP and GSMA excerpts, two vendor IMS documents, one duplicate), the node list with releases, and a week's questions; illustrative ---------- */
  function sample() {
    const page = (title, sub, body) => `<!doctype html><html><head><title>${title}</title></head><body><h1>${title}</h1><p>${sub} · excerpt in sample wording, illustrative; check the published text</p>${body}</body></html>`;
    const h2 = (t) => `<h2>${t}</h2>`, p = (t) => `<p>${t}</p>`;
    const ts23502 = page("3GPP TS 23.502 Procedures for the 5G System", "3GPP technical specification", h2("4.13.6.1 EPS fallback for IMS voice") +
      p("EPS fallback for IMS voice starts when the network requests the QoS flow for IMS voice through a network-initiated PDU session modification, and the NG-RAN decides that voice cannot be served on NR.") +
      p("The NG-RAN takes the decision from the UE capabilities, the indication from the AMF that redirection for EPS fallback for voice is possible, the network configuration such as N26 availability, and the radio conditions.") +
      p("When EPS fallback is triggered, the NG-RAN rejects the PDU session modification for the voice QoS flow, indicating that mobility due to IMS voice fallback is ongoing, and moves the UE to E-UTRAN by handover or by redirection.") +
      p("Once the UE is on E-UTRAN, the dedicated bearer for voice is set up in EPS and the IMS call continues over LTE.") +
      h2("After the call") + p("After the voice call ends, the UE may return to the 5G System when the radio conditions and the network configuration allow it."));
    const ts23216 = page("3GPP TS 23.216 Single Radio Voice Call Continuity (SRVCC)", "3GPP technical specification", h2("6.2.1 E-UTRAN Attach procedure for (v)SRVCC") +
      p("For SRVCC, the HSS includes STN-SR and C-MSISDN as part of the subscription data sent to the MME.") +
      p("The UE indicates its SRVCC capability to the MME during attach; the MME stores it with the subscription data and uses both when the eNB requests a handover to CS.") +
      h2("SRVCC from E-UTRAN to UTRAN or GERAN") + p("The MME selects the MSC Server enhanced for SRVCC and sends it the STN-SR and C-MSISDN received from the HSS, so the call can be transferred to the circuit-switched domain."));
    const ir92 = page("GSMA IR.92 IMS Profile for Voice and SMS", "GSMA permanent reference document", h2("Bearers for signalling and voice") +
      p("SIP signalling uses the default bearer of the IMS APN with QCI 5.") + p("Voice media uses a dedicated bearer with QCI 1, established by the network when the call is set up."));
    const ng114 = page("GSMA NG.114 IMS Profile for Voice, Video and Messaging over 5GS", "GSMA permanent reference document", h2("QoS flows for signalling and voice") +
      p("IMS signalling uses a QoS flow with 5QI 5 in the PDU session of the IMS DNN.") + p("Voice media uses a QoS flow with 5QI 1, requested by the network when the call is set up; if the NG-RAN does not support voice on NR, EPS fallback applies."));
    const vA = page("Vendor A P-CSCF Feature Guide · Release I-21.3", "Vendor A product documentation · P-CSCF", h2("Voice over NR") +
      p("Release I-21.3 supports voice calls over NR with preconditions, and keeps the call when the network moves the UE to LTE by EPS fallback.") + h2("Access transfer") + p("Release I-21.3 supports access transfer with an ATCF for SRVCC; the ATCF address is provided at registration."));
    const vB = page("Vendor A IMS Release Notes · Release I-22.1", "Vendor A product documentation · P-CSCF and S-CSCF", h2("New in I-22.1") +
      p("Release I-22.1 introduces video calls over NR, with the video media on its own QoS flow.") + p("Release I-22.1 adds EVS codec negotiation for calls that start on NR."));
    return {
      lib: [{ name: "3GPP_TS_23.502_excerpt_sample.html", data: ts23502 }, { name: "3GPP_TS_23.216_excerpt_sample.html", data: ts23216 }, { name: "3GPP_TS_23.216_excerpt_sample (copy).html", data: ts23216 }, { name: "GSMA_IR.92_excerpt_sample.html", data: ir92 }, { name: "GSMA_NG.114_excerpt_sample.html", data: ng114 }, { name: "VendorA_P-CSCF_Feature_Guide_I-21.3.html", data: vA }, { name: "VendorA_IMS_Release_Notes_I-22.1.html", data: vB }],
      nodes: [{ name: "voice_nodes_releases.csv", data: "node,type,vendor,release\nP-CSCF-1,P-CSCF,Vendor A,I-21.3\nS-CSCF-1,S-CSCF,Vendor A,I-21.3\nMME-1,MME,Vendor A,A-23.2\nAMF-1,AMF,Vendor A,A-23.2" }],
      qs: [{ name: "questions_week41.txt", data: "When does EPS fallback start for a voice call?\nWhat does SRVCC need in the subscriber profile?\nDoes our IMS release support video calls over 5G?\nWhich QCI carries VoLTE voice media?\nWhich 5QI carries VoNR voice media?" }],
    };
  }

  /* ---------- analysis ---------- */
  const typeOfQ = (q) => { const m = /\b(P-?CSCF|S-?CSCF|I-?CSCF|IMS|MME|AMF|SMF|UPF|HSS|UDM|PCF|PCRF|SBC|TAS|MSC)\b/i.exec(q); return m ? m[1].toUpperCase().replace(/^([PSI])CSCF$/, "$1-CSCF") : ""; };
  const isIms = (t) => IMS_T.includes(t);
  async function run(ctx) {
    const F = ctx.files, files = await TK.core.expand(ctx, F.lib);
    if (!files.length) ctx.fail("Your documentation library is needed: every answer is quoted from it, never written.", [{ what: "Vendor documentation libraries", how: "Your vendor's documentation for that release, exported as HTML, PDF, DOCX or text, per release." }, { what: "3GPP and GSMA documents", how: "From the public archives, in the versions matching your releases." }]);
    ctx.step(0, "run");
    const docs = [], failed = [];
    for (const f of files) { try { const d = await TK.docs.read(f); d.std = STD.test(`${f.name} ${d.title}`); if (d.std) { d.release = ""; d.vendor = ""; const m = /(TS ?\d{2}\.\d{3}|IR\.\d{2,3}|NG\.\d{3})/i.exec(`${d.title} ${f.name}`); d.spec = m ? m[1].toUpperCase().replace(/^TS ?/, "TS ") : d.title; } if (!d.std && !d.type) { const t = /\b(P-?CSCF|S-?CSCF|IMS)\b/i.exec(`${f.name} ${d.title}`); if (t) d.type = t[1].toUpperCase().replace(/^PCSCF$/, "P-CSCF"); } docs.push(d); } catch (e) { failed.push({ f: f.name, why: e.message }); ctx.log(`${f.name}: ${e.message}`, "e"); } }
    if (!docs.length) ctx.fail("None of the documents could be read.", [{ what: "Readable documents", how: failed.map((x) => `${x.f}: ${x.why}`).join(" · ") }]);
    ctx.step(0, failed.length ? "warn" : "ok", `${docs.length} document(s) read, ${TK.fmt(TK.sum(docs.map((d) => d.chunks.length)))} passages${failed.length ? `; ${failed.length} not readable: ${failed.map((x) => x.f).join(", ")}` : ""}`);
    // releases: vendor documents tagged by product and release, standards by their number
    const nodes = []; for (const f of F.nodes || []) { const tb = await f.table(); const ni = tb.idx([/^(node|ne|name)$/i, /node|name/i]), ti = tb.idx([/^(type|role|function)$/i, /type/i]), ri = tb.idx([/release|version|sw/i]), vi = tb.idx([/vendor/i]); tb.rows.forEach((r) => { if (!r[ni]) return; nodes.push({ node: String(r[ni]), type: ti >= 0 ? String(r[ti]).toUpperCase() : TK.core.typeOf(r[ni]), release: ri >= 0 ? String(r[ri]) : "", vendor: vi >= 0 ? String(r[vi]) : "" }); }); }
    ctx.step(1, docs.some((d) => !d.std && !d.release) ? "warn" : "ok", `${docs.filter((d) => d.std).length} standards documents (${TK.uniq(docs.filter((d) => d.std).map((d) => d.spec)).join(", ")}); ${docs.filter((d) => !d.std).length} vendor documents (${docs.filter((d) => !d.std).map((d) => `${d.type || "?"} ${d.release || "release ?"}`).join(", ")})${nodes.length ? `; ${nodes.length} nodes in your network` : ""}`);
    // duplicates: the same text twice is indexed once
    const seen = new Map(), dups = [];
    docs.forEach((d) => { const k = TK.hash32(d.chunks.map((c) => c.text).join("\n")); if (seen.has(k)) { d.dup = seen.get(k); dups.push(d); } else seen.set(k, d); });
    const keep = docs.filter((d) => !d.dup);
    ctx.step(2, "ok", dups.length ? `${dups.length} duplicate(s) removed: ${dups.map((d) => `${d.file} = ${d.dup.file}`).join("; ")}` : "no duplicates");
    const ix = TK.docs.index(keep), sections = TK.uniq(ix.P.map((p) => `${p.doc.file}|${p.section}`)).length;
    ctx.step(3, "ok", `${TK.fmt(ix.N)} passages indexed under ${TK.fmt(sections)} sections`);
    ctx.step(4, "ok", "read and indexed inside this page: no document leaves your machine");
    // questions
    const qs = []; for (const f of F.qs || []) f.text().split(/\r?\n/).map((l) => l.replace(/^[\d.)\s-]+/, "").trim()).filter((l) => l.length > 6).forEach((l) => qs.push(l));
    if (ctx.opts.q && String(ctx.opts.q).trim()) qs.push(String(ctx.opts.q).trim());
    if (!qs.length) ctx.fail("A question is needed: type one, or load a text file with one question on each line.", [{ what: "Question", how: "For example: when does EPS fallback start for a voice call?" }]);
    const C = { ix, keep, nodes };
    const answers = qs.map((q) => answer(q, C));
    // gaps: releases you run without a vendor document, specifications quoted but absent
    const running = TK.uniq(nodes.map((n) => `${n.type}|${n.release}`)).map((k) => { const [type, release] = k.split("|"); return { type, release, docs: keep.filter((d) => !d.std && d.release === release && (d.type === type || (isIms(type) && isIms(d.type)))).length }; });
    const refd = TK.uniq(keep.flatMap((d) => d.chunks.flatMap((c) => (c.text.match(/\bTS \d{2}\.\d{3}\b/g) || [])))).filter((s) => !keep.some((d) => d.spec === s));
    const gaps = running.filter((r) => !r.docs).map((r) => ({ what: `${r.type} release ${r.release}`, kind: "vendor documentation", why: (() => { const ns = nodes.filter((n) => n.type === r.type && n.release === r.release).map((n) => n.node); return `${ns.join(", ")} ${ns.length === 1 ? "runs" : "run"} it; no document for it in the library`; })() })).concat(refd.map((s) => ({ what: s, kind: "specification", why: "quoted by a document in your library but not in it" }))).concat(answers.filter((a) => a.kind === "other").map((a) => ({ what: `${a.type || "product"} documentation for release ${a.runRel.join(", ") || "you run"}`, kind: "vendor documentation", why: `"${a.q}": only release ${a.otherRel.join(", ")} documents cover it; ask your vendor about your release` })));
    ctx.step(5, answers.some((a) => a.kind !== "found") ? "warn" : "ok", `${answers.length} question(s): ${answers.filter((a) => a.kind === "found").length} answered with the passage, ${answers.filter((a) => a.kind !== "found").length} not found for your releases${gaps.length ? `; ${gaps.length} gap(s) in the library` : ""}`);
    return { docs, keep, dups, ix, nodes, answers, running, gaps, sections };
  }
  const SYN = { subscriber: ["subscription"], profile: ["subscription", "data"], start: ["starts", "triggered"], starts: ["start", "triggered"], need: ["includes", "requires"], needs: ["includes", "requires"], phone: ["ue"], phones: ["ue"], volte: ["lte", "qci"], vonr: ["nr", "5qi"], "5g": ["nr", "5gs"], lte: ["e-utran", "eps"], support: ["supports"], carries: ["uses"], carry: ["uses"] };
  const QSTOP = /^(when|does|what|which|our|do|we|is|are|there|how|why|who|can|will|be|for|the)$/;
  function answer(q, C) {
    const type = typeOfQ(q), runRel = TK.uniq(C.nodes.filter((n) => !type || n.type === type || (isIms(type) && isIms(n.type))).map((n) => n.release));
    const vendorOnly = /\bour\b[^?]*\b(release|version|software|ims|core|network)\b|\bdo we support\b|\bdoes our\b/i.test(q);
    const fits = (p) => (p.doc.std ? !vendorOnly : !runRel.length || !p.doc.release || runRel.includes(p.doc.release));
    // each word of the question with its plural, singular and domain synonyms, kept only when the library uses them
    const qn = q.replace(/\b5G\b/gi, "NR").replace(/\b4G\b/gi, "LTE");
    const raw = TK.uniq(TK.docs.tokens(qn)).filter((w) => !QSTOP.test(w) && !/^\d$|^[a-z]$/.test(w)), df = (w) => C.ix.df.get(w) || 0;
    const groups = raw.map((w) => TK.uniq([w].concat(SYN[w] || [], w.endsWith("s") ? [w.slice(0, -1)] : [w + "s"])).filter((x) => df(x) > 0)).filter((gs) => gs.length);
    const GEN = /^(supports?|release|over|calls?|uses?|carr(y|ies)|starts?|triggered|needs?|includes?|requires?|data|voice|network|ims)$/;
    const key = groups.filter((gs) => !GEN.test(gs[0])).sort((a, b) => Math.max(...a.map(df)) - Math.max(...b.map(df)))[0] || groups[0] || [];
    const front = (p) => p.section === p.doc.title && p.doc.chunks.some((c) => c.head && c.section !== p.doc.title);
    const direct = raw.flatMap((w) => [w].concat(w.endsWith("s") ? [w.slice(0, -1)] : [w + "s"])).filter((x) => df(x) > 0);   // the question's own words count twice, synonyms once
    const all = groups.length ? TK.docs.search(C.ix, direct.concat(direct, groups.flat()).join(" "), { top: 16, filter: (p) => !front(p) }) : [];
    const strong = (h) => key.some((w) => h.p.toks.includes(w)) && groups.filter((gs) => gs.some((w) => h.p.toks.includes(w))).length >= Math.max(1, Math.ceil(groups.length * 0.6));
    if (!vendorOnly) all.forEach((h) => { if (h.p.doc.std) h.s *= 1.35; }); all.sort((a, b) => b.s - a.s);   // behaviour questions: the standard first, product documents after
    const mine = all.filter((h) => fits(h.p) && strong(h)), other = all.filter((h) => !h.p.doc.std && !fits(h.p) && strong(h));
    const topic = raw.filter((w) => df(w) > 0 && !/^\d+$/.test(w)).slice(0, 3).map((w) => (/^[a-z]+$/.test(w) && w.length > 3 ? w[0].toUpperCase() + w.slice(1) : w.toUpperCase()));
    if (mine.length) { const best = mine.slice(0, 2).filter((h, i, a) => i === 0 || h.s >= a[0].s * 0.55).map((h) => ({ text: h.p.text, doc: h.p.doc, section: h.p.section, cite: h.p.doc.std ? `${h.p.doc.spec}${/^\d+(\.\d+)+/.test(h.p.section) ? ` §${h.p.section.split(" ")[0]}` : ""}` : `${h.p.doc.title}`, rel: h.p.doc.std ? "standard" : h.p.doc.release })); return { q, type, runRel, kind: "found", quotes: best, topic }; }
    if (other.length) return { q, type, runRel, kind: "other", otherRel: TK.uniq(other.map((h) => h.p.doc.release)), near: other.slice(0, 1).map((h) => ({ text: h.p.text, doc: h.p.doc, section: h.p.section })), topic };
    return { q, type, runRel, kind: "none", topic, searched: C.keep.length };
  }

  /* ---------- visuals ---------- */
  function coverageSvg(res) {
    const rows = ["3GPP and GSMA"].concat(TK.uniq(res.keep.filter((d) => !d.std).map((d) => d.type || "?").concat(res.nodes.map((n) => n.type))).sort());
    const cols = TK.uniq(["standard"].concat(res.keep.filter((d) => !d.std).map((d) => d.release || "?"), res.nodes.map((n) => n.release))).filter(Boolean);
    const vals = rows.map((r) => cols.map((c) => { if (r === "3GPP and GSMA") return c === "standard" ? 0.1 : NaN; const n = res.keep.filter((d) => !d.std && (d.type === r || (isIms(r) && isIms(d.type))) && (d.release || "?") === c).length, run = res.nodes.some((x) => x.type === r && x.release === c); return n ? 0.1 : run ? 0.95 : NaN; }));
    const txt = rows.map((r) => cols.map((c) => { if (r === "3GPP and GSMA") return c === "standard" ? `${res.keep.filter((d) => d.std).length} documents` : ""; const n = res.keep.filter((d) => !d.std && (d.type === r || (isIms(r) && isIms(d.type))) && (d.release || "?") === c).length, run = res.nodes.some((x) => x.type === r && x.release === c); return n ? `${n} doc${n > 1 ? "s" : ""}${run ? " · running" : ""}` : run ? "missing" : ""; }));
    return TK.viz.heat(rows, cols, vals, txt, { lw: 140, cw: 130 });
  }
  function sourceSvg(res) {
    const cnt = new Map(); res.answers.forEach((a) => (a.quotes || []).forEach((x) => cnt.set(x.cite, (cnt.get(x.cite) || 0) + 1)));
    const items = Array.from(cnt).sort((a, b) => b[1] - a[1]).map(([c, n]) => ({ label: c, sub: "quoted", value: n, text: String(n), color: "var(--teal)" }));
    const nf = res.answers.filter((a) => a.kind !== "found").length; if (nf) items.push({ label: "Not found for your releases", sub: "no passage quoted", value: nf, text: String(nf), color: "var(--amber)" });
    return items.length ? TK.viz.bars(items, { lw: 330, vw: 50 }) : "";
  }
  function qaCard(a) {
    const pill = a.kind === "found" ? ["green", `${a.quotes.length} passage${a.quotes.length > 1 ? "s" : ""} quoted`] : a.kind === "other" ? ["amber", "not in your release"] : ["amber", "not found"];
    const box = TK.h("div.card", TK.h("div.ch", TK.h("h3", a.q), TK.h("span.pill." + pill[0], pill[1])));
    if (a.kind === "found") a.quotes.forEach((x) => box.appendChild(TK.h("blockquote", { style: { margin: "8px 0", padding: "8px 12px", borderLeft: "4px solid var(--teal)", background: "var(--soft)", borderRadius: "0 8px 8px 0" } }, TK.h("div", x.text), TK.h("div.mono", { style: { fontSize: "11.5px", color: "var(--muted)", marginTop: "4px" } }, `${x.cite} · ${x.doc.file}${x.section ? ` · ${x.section}` : ""} · ${x.rel === "standard" ? "standard" : `release ${x.rel || "?"}`}`))));
    else if (a.kind === "other") box.appendChild(TK.ui.findings([{ t: `Not in the documents for the release you run (${a.runRel.join(", ") || "?"}).`, x: `Only release ${a.otherRel.join(", ")} documents mention it: "${a.near[0].text}" (${a.near[0].doc.file}). Nothing is carried over from another release: confirm with your vendor before relying on it.`, ref: "needs a look in the manual for your release", tone: "amber" }]));
    else box.appendChild(TK.ui.findings([{ t: "Not found in your library.", x: `Searched ${a.searched} document(s). Nothing is guessed: add the document that covers it, or ask your vendor.`, ref: "needs a look in the manual for your release", tone: "amber" }]));
    return box;
  }
  function render(res, el) {
    const nf = res.answers.filter((a) => a.kind !== "found").length;
    el.append(TK.ui.tiles([
      { k: "Documents indexed", v: String(res.keep.length), d: `${TK.fmt(res.ix.N)} passages · ${res.sections} sections`, state: "info" },
      { k: "Duplicates removed", v: String(res.dups.length), d: res.dups.length ? "indexed once" : "none", state: "info" },
      { k: "Answered from the page", v: String(res.answers.length - nf), d: `of ${res.answers.length} question(s)`, state: "good" },
      { k: "Not found for your release", v: String(nf), d: nf ? "see the cards below" : "none", state: nf ? "warn" : "good" },
      { k: "Library gaps", v: String(res.gaps.length), d: res.gaps.length ? "listed to fill" : "none", state: res.gaps.length ? "warn" : "good" },
    ]));
    const cv = coverageSvg(res); el.appendChild(TK.ui.card("Your library · products and releases", cv, { svg: cv, png: "Library_Coverage", src: "red: a release your network runs with no document" }));
    res.answers.forEach((a) => el.appendChild(qaCard(a)));
    const sv = sourceSvg(res); if (sv) el.appendChild(TK.ui.card("Where the answers came from", sv, { svg: sv, png: "Answer_Sources", src: "passages quoted per document, and the questions your library can't answer" }));
    const inp = TK.h("input.field", { type: "text", placeholder: "Ask, e.g. which 5QI carries IMS signalling?", style: { flex: "1 1 260px", border: "1px solid var(--line)", borderRadius: "8px", padding: "8px 10px", background: "var(--surface)" }, "aria-label": "Question" });
    const out = TK.h("div"), go = () => { out.innerHTML = ""; if (inp.value.trim().length < 4) return; const a = answer(inp.value.trim(), { ix: res.ix, keep: res.keep, nodes: res.nodes }); res.answers.push(a); out.appendChild(qaCard(a)); };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    el.appendChild(TK.ui.card("Ask your library", TK.h("div", TK.h("div.actions", { style: { marginTop: 0 } }, inp, TK.h("button.btn.primary", { onclick: go }, "Ask")), out), { note: "Each answer is a passage quoted from your documents, with its document, section and release; questions asked here go into the question log." }));
    if (res.gaps.length) el.appendChild(TK.ui.card("Library gaps", TK.ui.table(["Missing", "Kind", "Why it matters"], res.gaps.map((g) => [g.what, g.kind, g.why]))));
  }

  /* ---------- deliverables ---------- */
  const slug = (a) => (a && a.topic && a.topic.length ? a.topic.slice(0, 2).join("_").replace(/[^A-Za-z0-9_]/g, "") : "Question");
  async function noteDoc(res, fmt) {
    const blocks = [];
    res.answers.forEach((a) => { blocks.push({ h: a.q }); if (a.kind === "found") a.quotes.forEach((x) => blocks.push({ callout: { tone: "navy", text: x.text } }, { kv: [["Document", x.doc.title], ["Section", x.section || "–"], ["Release", x.rel === "standard" ? "standard, applies to every release" : x.rel], ["File", x.doc.file]] })); else blocks.push({ callout: { tone: "amber", text: a.kind === "other" ? `Not in the documents for the release you run (${a.runRel.join(", ")}); only release ${a.otherRel.join(", ")} mentions it. Look it up in the manual for your release.` : "Not found in your library. Look it up in the manual for your release." } }); });
    blocks.push({ h: "How answers are made" }, { bullets: ["Every answer is a passage quoted verbatim from your library, never rewritten.", "Vendor documents count only for the release your nodes run; 3GPP and GSMA documents apply to every release.", "When no passage matches, the note says not found instead of filling the gap."] });
    return TK.makeDoc({ title: `Answer note · ${res.answers[0] ? res.answers[0].q : "questions"}`, subtitle: `${res.answers.length} question(s) · quoted from your library`, meta: TK.reportMeta(TK.S.ctx, [["Library", `${res.keep.length} documents, ${TK.fmt(res.ix.N)} passages`]]), blocks }, fmt);
  }

  TK.tool({
    code: "VOICE-01", name: "Voice Doc Copilot", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Finds the passage that answers a voice question in the documents you load, and shows its document, section and release. If no document covers your release, it says so.",
    intro: "Load the vendor guides you are licensed to use and the 3GPP or GSMA documents you work from, together with your questions. With a list of nodes and their releases, vendor documents count only when they match a release you run.",
    /*who*/ who: "For core and IMS engineers who look things up in standards and vendor guides.", /*end*/
    /*limits*/ limits: [
      "It finds and quotes passages. It does not write an answer, and it does not judge whether the passage is right for your case.",
      "It matches words and a short list of telecom synonyms, in English. A question in other words than the document uses can miss a passage that is there.",
      "Scanned PDF pages without text cannot be read.",
      "The sample documents are short texts written for this page. Read the published 3GPP and GSMA documents for real work.",
    ], /*end*/
    /*sources*/ sources: [
      ["3GPP TS 23.502", "https://www.3gpp.org/dynareport/23502.htm", "clause 4.13.6 covers EPS fallback for IMS voice, the subject of one sample question"],
      ["3GPP TS 23.216", "https://www.3gpp.org/dynareport/23216.htm", "SRVCC, including the subscriber data the MME needs"],
      ["GSMA IR.92 and NG.114", "https://www.gsma.com/newsroom/wp-content/uploads/NG.114-v11.0.pdf", "the IMS profiles for voice over LTE and over 5G"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const n = r.answers.length, ok = r.answers.filter((a) => a.kind === "found").length, o = r.answers.find((a) => a.kind === "other"), miss = r.running.filter((x) => !x.docs);
      return `<b>${ok} of ${n}</b> ${n === 1 ? "question is" : "questions are"} answered by a passage in the ${r.keep.length} ${r.keep.length === 1 ? "document" : "documents"} loaded.${o ? ` "${o.q}" is covered only for release ${o.otherRel.join(", ")}, not for the ${o.runRel.join(", ") || "release"} you run.` : ""}${miss.length ? ` No document covers <b>${miss.map((x) => `${x.type} ${x.release}`).join(" or ")}</b>, which your nodes run.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { documents: r.docs.length, duplicates: r.dups.length, passages: r.ix.N, sections: r.sections, questions: r.answers.length, answered: r.answers.filter((a) => a.kind === "found").length, uncovered: r.running.filter((x) => !x.docs).map((x) => `${x.type} ${x.release}`).sort().join(", ") };
      r.answers.forEach((a) => { f[a.q] = a.kind === "found" ? a.quotes[0].doc.file : a.kind === "other" ? `only ${a.otherRel.join(", ")}` : "not found"; }); return f;
    }, /*end*/
    seeHint: "Each question with its quoted passage, document, section and release, or an honest not found",
    inputs: [
      { id: "lib", name: "Vendor documentation and standards", get: "Your vendor's documentation for that release, and the 3GPP and GSMA archives", fmt: "HTML, PDF, DOCX or text · per release · ZIP accepted", accept: ".html,.htm,.pdf,.docx,.txt,.md,.csv,.xlsx,.xml,.zip" },
      { id: "nodes", name: "Node and release inventory", get: "OSS inventory export · ENM · U2020/MAE · NetAct · UME", fmt: "CSV · node, type, vendor, software release", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "qs", name: "Questions", get: "Your team's questions", fmt: "Text · one question per line", accept: ".txt,.csv", optional: true },
      { id: "q", name: "Question", get: "Typed here", fmt: "Asked on every run, after the file's questions", field: { type: "text", value: "", placeholder: "e.g. when does EPS fallback start?" } },
    ],
    steps: ["Integrity check", "Release tagged", "Duplicates removed", "Indexed by section", "Kept in your network", "Questions answered"],
    miss: "If no document covers a release your nodes run, that release is named in the list of gaps. A question without a matching passage is answered with not found.",
    sample, run, render,
    deliver: [
      { name: "Answer_Note", fmt: ["pdf", "docx"], desc: "Each question with the passage quoted, its document, section and release.", make: async (res, f) => ({ filename: TK.fileName(`Answer_Note_${slug(res.answers[0])}`, f), data: await noteDoc(res, f) }) },
      { name: "Question_Log", fmt: ["xlsx"], desc: "Every question with its sources, the gaps and the list of documents.", make: async (res) => ({ filename: TK.fileName("Question_Log", "xlsx"), data: TK.xlsx.write([{ name: "Questions", headers: ["Question", "Node type", "Your release", "Result", "Quoted from", "Section", "Release of the source", "Passage"], rows: res.answers.flatMap((a) => (a.kind === "found" ? a.quotes.map((x, i) => [i ? "" : a.q, a.type || "any", a.runRel.join(", "), i ? "" : "answered", x.cite, x.section || "", x.rel, x.text]) : [[a.q, a.type || "any", a.runRel.join(", "), a.kind === "other" ? `only in release ${a.otherRel.join(", ")}` : "not found", "", "", "", ""]])) }, { name: "Gaps", headers: ["Missing", "Kind", "Why"], rows: res.gaps.map((g) => [g.what, g.kind, g.why]) }, { name: "Library", headers: ["File", "Title", "Kind", "Product", "Release", "Passages", "Duplicate of"], rows: res.docs.map((d) => [d.file, d.title, d.std ? "standard" : "vendor", d.type, d.release, d.chunks.length, d.dup ? d.dup.file : ""]) }], { title: "Question log" }) }) },
      { name: "Library_Gaps", fmt: ["csv"], desc: "The releases and documents your library is missing.", make: async (res) => TK.csv.stringify(["missing", "kind", "why"], res.gaps.map((g) => [g.what, g.kind, g.why])) },
    ],
    money: { terms: [{ id: "a", label: "Questions per month", auto: (res) => res.answers.length }, { id: "b", label: "Hours saved each" }, { id: "c", label: "Hourly cost" }, { id: "d", label: "Incidents avoided" }, { id: "e", label: "Cost per incident" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Monthly value", note: "The number of questions is filled in from this run. Hours and costs are yours." },
    tech: [
      "Checking a statement before it goes into a change request, with the passage to quote.",
      "Seeing which releases in your network have no document in the team's library.",
      "Answering a new colleague's question with the page to read instead of a summary.",
      "Spotting a feature that is described only for a later release than yours.",
    ],
  });
})();
