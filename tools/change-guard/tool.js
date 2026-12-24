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
        d.sort((a, b) => a - b); const m = d[Math.floor((d.length - 1) / 4)]; if (Number.isFinite(m) && m > 0) step.set(obj, [60, 300, 600, 900, 1800, 3600, 86400].reduce((b, x) => (Math.abs(x - m) < Math.abs(b - m) ? x : b), 900));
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
  for (const r of rows) { const k = r.obj + "|" + r.t + "|" + r.dur + "|" + r.counter; if (seen.has(k)) { dup++; continue; } seen.add(k); clean.push(r); }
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
/* VOICE-08 Change Guard */
(function () {
  const MIN = 60000, H = 3600000, DAY = 86400000;
  const ft = (t) => TK.fmtTime(t), hm = (t) => TK.fmtTime(t, { timeOnly: true });
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;
  const g = (r, i) => (i >= 0 && r[i] !== undefined && r[i] !== null ? String(r[i]).trim() : "");
  const sg = (x) => { const a = Math.abs(x) < 0.005 ? 0 : x; return `${a > 0 ? "+" : a < 0 ? "−" : ""}${TK.fmt(Math.abs(a), 2)}`; };
  const CHECKS = [{ id: "t30", label: "T+30 min", from: 0, to: 45 * MIN, what: "symptom check" }, { id: "t24", label: "T+24 h", from: 0, to: 24 * H, what: "a full day, adjacent segments" }, { id: "t7", label: "T+7 d", from: 0, to: 7 * DAY, what: "a full weekly traffic cycle" }];

  /* ---------- sample: change CR-2047 on two core routers, its snapshot, the release procedure and a week of voice PM before it and a day after; names, values and wording illustrative ---------- */
  function sample() {
    const rnd = TK.rng(2047), S = Date.UTC(2026, 9, 8, 0, 31), E = Date.UTC(2026, 9, 8, 1, 8), D0 = Date.UTC(2026, 9, 1);
    const cr = `Change request CR-2047
Title: Core routing update · IMS signalling routes for cluster North moved to aggregation pair B
Nodes: CORE-R1, CORE-R2
Release: R-24.2
Segment: cluster North
Adjacent: cluster East, cluster West
Window: 2026-10-08 00:00 to 02:00 UTC
Implemented: 2026-10-08 00:31 to 01:08 UTC
Approver: Change advisory board, 2026-10-06
Owner: Transport operations
Watch KPIs: VoLTE setup success, VoLTE drop rate, SRVCC success, IMS registration success
Planned changes (names illustrative):
CORE-R1 · RoutePolicy=IMS-SIG-NORTH · nextHopGroup = AGG-PAIR-B
CORE-R1 · RoutePolicy=IMS-SIG-NORTH · localPreference = 300
CORE-R2 · RoutePolicy=IMS-SIG-NORTH · nextHopGroup = AGG-PAIR-B
CORE-R2 · RoutePolicy=IMS-SIG-NORTH · localPreference = 300`;
    const snap = ["exported_at,node,release,object,parameter,value"];
    [["CORE-R1", "R-24.2"], ["CORE-R2", "R-24.2"]].forEach(([n, r]) => [["RoutePolicy=IMS-SIG-NORTH", "nextHopGroup", "AGG-PAIR-A"], ["RoutePolicy=IMS-SIG-NORTH", "localPreference", "200"], ["RoutePolicy=IMS-SIG-EAST", "nextHopGroup", "AGG-PAIR-A"], ["RoutePolicy=IMS-SIG-EAST", "localPreference", "200"], ["RoutePolicy=IMS-SIG-WEST", "nextHopGroup", "AGG-PAIR-C"], ["RoutePolicy=IMS-SIG-WEST", "localPreference", "200"], ["NextHopGroup=AGG-PAIR-B", "members", "AGG-R3 AGG-R4"]].forEach(([o, p, v]) => snap.push(`2026-10-07T23:52:10Z,${n},${r},${o},${p},${v}`)));
    const doc = `<!doctype html><html><head><title>Routing policy change procedure</title></head><body>
<h1>Routing policy change procedure</h1><p>Core router · Release R-24.2 · sample document, illustrative wording</p>
<h2>Prerequisites</h2><ul><li>The maintenance window is approved and the change owner is reachable during it.</li><li>The current routing policy configuration of both routers is exported through the element manager and stored off the node.</li><li>Both routers show all routing peer sessions established.</li></ul>
<h2>Procedure</h2><ol><li>Apply the new next-hop group to the routing policy on the first router through the element manager.</li><li>Confirm the policy prefixes now resolve to the new next-hop group and the previous routes are withdrawn.</li><li>Apply the same change on the second router through the element manager.</li><li>Confirm the policy prefixes resolve to the new next-hop group on the second router.</li><li>Confirm no route flaps are reported for 10 minutes.</li></ol>
<h2>Verification</h2><ul><li>Routes for the policy prefixes are stable on both routers.</li><li>Signalling sessions carried by the policy prefixes are established.</li><li>No new critical alarm is raised on either router.</li></ul>
<h2>Rollback</h2><ol><li>Re-apply the exported routing policy configuration on both routers through the element manager.</li><li>Confirm the policy prefixes resolve to the previous next-hop group.</li><li>Confirm the signalling sessions are re-established.</li></ol>
</body></html>`;
    const formulas = ["kpi,formula,better", "VoLTE setup success,100*volte_setup_succ/volte_setup_att,higher", "VoLTE drop rate,100*volte_drop/volte_setup_succ,lower", "SRVCC success,100*srvcc_succ/srvcc_att,higher", "IMS registration success,100*ims_reg_succ/ims_reg_att,higher"];
    const prof = (h) => 0.16 + 0.84 * Math.exp(-Math.pow((h - 13) / 5.2, 2));
    const CL = [["North", 1], ["East", 0.85], ["West", 0.7]];
    const row = (t, cl, k, mins, after) => {
      const h = new Date(t).getUTCHours() + new Date(t).getUTCMinutes() / 60, f = (mins / 60) * k * prof(h);
      const att = Math.round(4200 * f * (0.94 + 0.12 * rnd())), succ = Math.round(att * (0.9938 + 0.0022 * rnd())), drop = Math.round(succ * (0.0031 + 0.0007 * rnd()));
      const sa = Math.round(succ * 0.024 * (0.9 + 0.2 * rnd())); let ss = sa; const pf = cl === "East" && after ? 0.041 : 0.024; for (let j = 0; j < sa; j++) if (rnd() < pf) ss--;
      const ra = Math.round(52000 * f * (0.95 + 0.1 * rnd())), rs = Math.round(ra * (0.9957 + 0.0008 * rnd()));
      return `${new Date(t).toISOString().replace(".000Z", "Z")},Cluster=${cl},${att},${succ},${drop},${sa},${ss},${ra},${rs}`;
    };
    const head = "start_time,object,volte_setup_att,volte_setup_succ,volte_drop,srvcc_att,srvcc_succ,ims_reg_att,ims_reg_succ";
    const base = [head]; for (let t = D0; t < S - 31 * MIN; t += H) CL.forEach(([c, k]) => base.push(row(t, c, k, 60, false)));
    const t30 = [head]; for (let t = Date.UTC(2026, 9, 8, 0, 0); t < Date.UTC(2026, 9, 8, 2, 15); t += 15 * MIN) CL.forEach(([c, k]) => t30.push(row(t, c, k, 15, t >= E)));
    const t24 = [head]; for (let t = Date.UTC(2026, 9, 8, 1, 0); t < Date.UTC(2026, 9, 9, 2, 0); t += H) CL.forEach(([c, k]) => t24.push(row(t, c, k, 60, t >= E - 8 * MIN)));
    return {
      cr: [{ name: "CR-2047.txt", data: cr }],
      snap: [{ name: "config_snapshot_CORE-R1_R2_2026-10-07_2352.csv", data: snap.join("\r\n") }],
      pm: [{ name: "voice_pm_hourly_baseline_7d.csv", data: base.join("\r\n") }, { name: "voice_pm_15min_T+30min.csv", data: t30.join("\r\n") }, { name: "voice_pm_hourly_T+24h.csv", data: t24.join("\r\n") }, { name: "voice_kpi_formulas.csv", data: formulas.join("\r\n") }],
      docs: [{ name: "Router_Routing_Policy_Change_Procedure_R-24.2.html", data: doc }],
    };
  }

  /* counters summed over a window, from the finest granularity that covers it: two granularities are never added together */
  function aggOf(pm, obs, a, b) {
    const rs = pm.rows.filter((r) => obs.includes(r.obj) && Number.isFinite(r.value) && r.t >= a - r.dur * 500 && r.t < b); if (!rs.length) return null;
    const durs = TK.uniq(rs.map((r) => r.dur)).sort((x, y) => x - y);
    for (const d of durs) { const sub = rs.filter((r) => r.dur === d), cover = TK.uniq(sub.map((r) => r.t)).length * d * 1000; if (cover >= 0.85 * (b - a) || d === durs[durs.length - 1]) { const c = {}; sub.forEach((r) => (c[r.counter] = (c[r.counter] || 0) + r.value)); return cover >= 0.5 * (b - a) ? c : null; } }
    return null;
  }

  /* ---------- the change request ---------- */
  function readCr(text, name) {
    const KEYS = ["title", "summary", "nodes", "node", "network elements", "release", "software release", "segment", "scope", "adjacent", "neighbours", "neighbors", "window", "maintenance window", "implemented", "executed", "actual", "approver", "approved by", "owner", "watch kpis", "kpis", "planned changes"];
    const fv = TK.core.fields(text, KEYS), pick = (...ks) => { for (const k of ks) if (fv[k]) return fv[k]; return ""; };
    const refM = /\b((?:CR|CHG|RFC|CRQ)[-_]?\d[\w-]*)/i.exec(text);
    const span = (s) => { const m = /(\d{4}-\d{2}-\d{2}[ T]\d{1,2}:\d{2})\s*(?:to|–|-|→)\s*(\d{4}-\d{2}-\d{2}[ T]\d{1,2}:\d{2}|\d{1,2}:\d{2})\s*(UTC|Z|[+-]\d{2}:?\d{2})?/i.exec(s || ""); if (!m) return null; const z = m[3] || ""; const a = TK.parseTime(`${m[1]} ${z}`.trim()); const b = TK.parseTime(/^\d{1,2}:\d{2}$/.test(m[2]) ? `${m[1].slice(0, 10)} ${m[2]} ${z}`.trim() : `${m[2]} ${z}`.trim()); return Number.isFinite(a) && Number.isFinite(b) ? [a, b] : null; };
    const planned = []; String(text).split(/\r?\n/).forEach((l) => { const m = /^\s*([A-Za-z][\w-]*\d*)\s*·\s*([^·]+?)\s*·\s*([\w.-]+)\s*[:=]\s*(.+?)\s*$/.exec(l); if (m && !/^(title|nodes?|release|segment|adjacent|window|implemented|approver|owner|watch)/i.test(m[1])) planned.push({ node: m[1], obj: m[2].trim(), par: m[3], to: m[4] }); });
    const segOf = (s) => String(s || "").split(/[,;]|\band\b/).map((x) => x.replace(/\b(cluster|region|segment|area)\b/gi, "").trim()).filter(Boolean);
    return { ref: refM ? refM[1].toUpperCase() : name.replace(/\.[^.]+$/, ""), title: pick("title", "summary"), nodes: TK.uniq((pick("nodes", "node", "network elements").match(/\b[A-Za-z][\w-]*\d+\b/g) || [])), release: (pick("release", "software release").match(/[\w.-]+/) || [""])[0], segment: segOf(pick("segment", "scope")), adjacent: segOf(pick("adjacent", "neighbours", "neighbors")), window: span(pick("window", "maintenance window")), done: span(pick("implemented", "executed", "actual")), approver: pick("approver", "approved by"), owner: pick("owner"), watch: ((/^\s*(?:watch kpis?|kpis)\s*[:=]\s*(.+)$/im.exec(text) || [])[1] || "").split(/[,;]/).map((x) => x.trim()).filter(Boolean), planned, windowTxt: pick("window", "maintenance window") };
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, gate = TK.num(o.gate), watch = TK.num(o.watch);
    if (!Number.isFinite(gate) || !Number.isFinite(watch)) ctx.fail('Set "Rollback gate" and "Watch margin": the verdicts follow your change policy, never a default.', [{ what: "Your change policy", how: "Points below baseline that trigger the rollback, and the smaller margin that keeps a change under watch." }]);
    if (!(F.cr || []).length) ctx.fail("The change request is needed: the guard is built around it.", [{ what: "Change request", how: "ITSM change record: scope, nodes, release, window, approver, planned changes; text, DOCX or CSV." }]);
    ctx.step(0, "run");
    const crf = F.cr[0], crText = /\.(txt|md|eml|log|csv)$/i.test(crf.name) ? crf.text() : (await TK.docs.read(crf)).chunks.map((c) => c.text).join("\n");
    const cr = readCr(crText, crf.name);
    const S = cr.done ? cr.done[0] : cr.window ? cr.window[0] : NaN, E = cr.done ? cr.done[1] : cr.window ? cr.window[1] : NaN;
    if (!Number.isFinite(S)) ctx.fail("The change request has no readable window or implementation time: every checkpoint is timed from it.", [{ what: "Window and implementation time with their zone", how: "Lines such as “Window: 2026-10-08 00:00 to 02:00 UTC” and “Implemented: 2026-10-08 00:31 to 01:08 UTC”." }]);
    // snapshot
    const snap = []; let snapAt = NaN; const relOf = new Map();
    for (const f of F.snap || []) { const tb = await f.table(), I = (re) => tb.idx(re), c = { at: I([/^(exported[ _]?at|export[ _]?time|timestamp|time|taken[ _]?at)$/i]), n: I([/^(node|ne|element|name)$/i]), r: I([/^(release|sw|software|version)$/i]), o: I([/^(object|mo|managed[ _]?object|path|dn)$/i]), p: I([/^(parameter|attribute|param|name)$/i]), v: I([/^(value|current[ _]?value|setting)$/i]) }; tb.rows.forEach((r) => { snap.push({ node: g(r, c.n), obj: g(r, c.o), par: g(r, c.p), val: g(r, c.v), file: f.name }); if (g(r, c.r)) relOf.set(g(r, c.n), g(r, c.r)); const t = TK.parseTime(g(r, c.at)); if (Number.isFinite(t)) snapAt = Number.isFinite(snapAt) ? Math.max(snapAt, t) : t; }); }
    // documentation
    const docs = []; for (const f of await TK.core.expand(ctx, F.docs || [])) { try { docs.push(await TK.docs.read(f)); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); } }
    // PM and formulas
    const defs = [], pmFiles = [];
    for (const f of await TK.core.expand(ctx, F.pm || [])) { if (f.kind === "text" || f.kind === "xlsx") { const tb = await f.table(); const ki = tb.idx([/^(kpi|name|indicator)$/i]), fi = tb.idx([/^(formula|expression|definition)$/i]), bi = tb.idx([/^(better|direction|good)$/i]); if (ki >= 0 && fi >= 0) { tb.rows.forEach((r) => { if (g(r, fi)) defs.push({ name: g(r, ki), formula: g(r, fi), better: /lower|less|down/i.test(g(r, bi)) ? "lower" : "higher" }); }); continue; } } pmFiles.push(f); }
    const pm = pmFiles.length ? await TK.core.loadPm(ctx, pmFiles) : null;
    if (pm && !defs.length) pm.counters.forEach((a) => { const m = /^(.*?)[_ .-]?(att|attempts?|req)$/i.exec(a); if (!m) return; const s2 = pm.counters.find((b) => new RegExp(`^${m[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[_ .-]?(succ|success)$`, "i").test(b)); if (s2) defs.push({ name: m[1].replace(/[_.-]+/g, " ") + " success", formula: `100*${s2}/${a}`, better: "higher" }); });
    ctx.step(0, "ok", `${cr.ref} · ${cr.nodes.join(", ") || "nodes ?"} · implemented ${Number.isFinite(S) ? `${ft(S)} to ${hm(E)}` : "?"}; snapshot ${plural(snap.length, "value")}; ${plural(docs.length, "document")}; ${pm ? `${TK.fmt(pm.rows.length)} PM values in ${pm.meta.files.length} file(s), ${plural(defs.length, "KPI")}` : "no PM"}`);

    // release confirmed
    const P = docs[0] || null, rels = cr.nodes.map((n) => ({ node: n, snap: relOf.get(n) || "", cr: cr.release }));
    const relIssues = [];
    rels.forEach((r) => { if (r.snap && cr.release && r.snap !== cr.release) relIssues.push(`${r.node} runs ${r.snap}, the request says ${cr.release}`); });
    if (P && P.release && cr.release && P.release !== cr.release) relIssues.push(`the procedure is for ${P.release}, the nodes run ${cr.release}`);
    if (!P) relIssues.push("no release documentation supplied");
    ctx.step(1, relIssues.length ? "bad" : "ok", relIssues.length ? relIssues.join("; ") : `${rels.map((r) => `${r.node} ${r.snap || r.cr}`).join(", ")} · snapshot, request and ${P.file} all on ${cr.release}`);

    // snapshot kept: every planned value has its old value
    const snapOk = Number.isFinite(snapAt) && snapAt <= S;
    const reverse = cr.planned.map((p) => { const s = snap.find((x) => x.node === p.node && x.obj === p.obj && x.par === p.par); return Object.assign({}, p, { from: s ? s.val : null }); });
    const missingSnap = reverse.filter((r) => r.from === null);
    ctx.step(2, !snap.length || missingSnap.length || !snapOk ? "bad" : "ok", !snap.length ? "no configuration snapshot: the rollback cannot be exact" : `taken ${Number.isFinite(snapAt) ? ft(snapAt) : "at an unstated time"}${snapOk ? `, ${TK.fmtDur(S - snapAt)} before the change` : ", not before the change"}; ${reverse.length - missingSnap.length} of ${reverse.length} planned values have their before value${missingSnap.length ? `; not in the snapshot: ${missingSnap.map((r) => `${r.node} ${r.obj} ${r.par}`).join(", ")}` : ""}`);

    // steps from the manual, each followed by a check
    const docTitle = P ? (P.chunks.find((c) => c.head) || {}).text || "" : "";
    const sect = (re) => (P ? P.chunks.filter((c) => !c.head && c.section !== docTitle && re.test(c.section || "")) : []);
    const pre = sect(/prereq|preparation|before/i), proc = sect(/procedure|steps|execution|implementation/i), ver = sect(/verif|acceptance|post/i), back = sect(/roll ?back|fall ?back|revert|recovery/i);
    const isCheck = (t) => /^(confirm|verify|check|ensure|validate)\b/i.test(t);
    const steps = []; let k = 0;
    proc.forEach((c, i) => { if (isCheck(c.text)) return; const checks = []; for (let j = i + 1; j < proc.length && isCheck(proc[j].text); j++) checks.push(proc[j]); steps.push({ id: ++k, act: c.text, checks: checks.map((x) => ({ t: x.text, src: `${P.file} · ${x.section}` })), src: `${P.file} · ${c.section}` }); });
    steps.forEach((s) => { if (!s.checks.length) s.checks.push({ t: `KPIs of ${cr.segment.join(", ") || "the segment"} and ${cr.adjacent.join(", ") || "its neighbours"} within ${watch} pt of baseline after 15 min`, src: "your watch margin" }); });
    const docGaps = []; if (!proc.length) docGaps.push("the procedure section"); if (!back.length) docGaps.push("the rollback section"); if (!ver.length) docGaps.push("the verification section");
    ctx.step(3, !proc.length ? "bad" : docGaps.length ? "warn" : "ok", proc.length ? `${plural(steps.length, "action")} quoted from ${P.file}, each followed by ${TK.sum(steps.map((s) => s.checks.length))} check(s) in all${docGaps.length ? `; missing in the document: ${docGaps.join(" and ")}` : ""}` : `no procedure section for ${cr.release || "the release"} in the documents: the method of procedure stops here`);

    // rollback built: the snapshot gives the values, the manual gives the steps
    const triggers = [`Any watched KPI of ${cr.segment.join(" and ") || "the segment"} or its neighbours${cr.adjacent.length ? " " + cr.adjacent.join(" and ") : ""} ${gate} pt or more worse than baseline at any checkpoint`, `A critical alarm on ${cr.nodes.join(" or ") || "the target nodes"} raised after the change`].concat(ver.length ? [`A verification item of the procedure fails: ${ver.map((v) => v.text.replace(/\.$/, "").toLowerCase()).join("; ")}`] : []);
    ctx.step(4, missingSnap.length || !back.length ? "warn" : "ok", `${plural(reverse.length - missingSnap.length, "value")} restored from the snapshot${back.length ? `, ${plural(back.length, "documented step")} quoted` : "; the documents have no rollback section, so the steps have to come from your vendor"}; ${plural(triggers.length, "trigger")} written; armed until the T+7 d close`);

    // verification: each checkpoint against the same clock windows before the change, on the segment and its neighbours
    const segs = TK.uniq(cr.segment.concat(cr.adjacent));
    const objOf = (seg) => (pm ? pm.objs.filter((ob) => new RegExp(`(^|[=/,\\s])${seg.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[,/\\s])`, "i").test(ob)) : []);
    const agg = (obs, a, b) => aggOf(pm, obs, a, b);
    const coveredTo = pm ? Math.max(...pm.rows.map((r) => r.t + r.dur * 1000)) : NaN;
    const checks = CHECKS.map((ck) => {
      const a = E + ck.from, b = E + ck.to, have = pm && coveredTo >= b - 10 * MIN;
      const rows = [];
      if (have) segs.forEach((seg) => { const obs = objOf(seg); if (!obs.length) return; defs.forEach((d) => {
        const cur = agg(obs, a, b); const v = cur ? TK.kpi.val(d, { c: cur }) : NaN;
        const days = []; for (let kd = 1; kd <= 14 && days.length < 7; kd++) { const a2 = a - kd * DAY * (ck.id === "t7" ? 7 : 1), b2 = b - kd * DAY * (ck.id === "t7" ? 7 : 1); if (b2 > S - 5 * MIN) continue; const c2 = agg(obs, a2, b2); if (!c2) continue; const v2 = TK.kpi.val(d, { c: c2 }); if (Number.isFinite(v2)) days.push(v2); if (ck.id === "t7") break; }
        const med = TK.median(days), lo = Math.min(...days), hi = Math.max(...days), worse = d.better === "lower" ? v - med : med - v, outside = d.better === "lower" ? v > hi : v < lo;
        const st = !Number.isFinite(v) || !days.length ? "no data" : worse >= gate ? "fail" : worse >= watch && outside ? "watch" : "pass";
        rows.push({ seg, adj: !cr.segment.includes(seg), kpi: d.name, better: d.better, v, med, lo, hi, n: days.length, worse, st });
      }); });
      return Object.assign({}, ck, { a, b, due: b, have, rows, st: !have ? "pending" : rows.some((r) => r.st === "fail") ? "fail" : rows.some((r) => r.st === "watch") ? "watch" : rows.length ? "pass" : "no data" });
    });
    const missingSegs = segs.filter((s) => !objOf(s).length);
    const last = checks.filter((c) => c.have).pop(), open = checks.find((c) => !c.have);
    const verdict = checks.some((c) => c.st === "fail") ? "Rollback recommended" : open ? `Open until ${open.label}` : checks.some((c) => c.st === "watch") ? "Closed with a watch item" : "Closed";
    const watched = checks.flatMap((c) => c.rows.filter((r) => r.st === "watch" || r.st === "fail").map((r) => Object.assign({ ck: c.label }, r)));
    ctx.step(5, checks.some((c) => c.st === "fail") ? "bad" : watched.length || open ? "warn" : "ok", `${checks.map((c) => `${c.label} ${c.have ? c.st : `pending, due ${ft(c.due)}`}`).join(" · ")}${watched.length ? `; ${TK.uniq(watched.map((w) => `${w.kpi} ${w.seg} ${sg(-w.worse)} pt`)).join(", ")}` : ""}${missingSegs.length ? `; no PM for ${missingSegs.join(", ")}` : ""}`);

    return { cr, S, E, snap, snapAt, snapOk, reverse, missingSnap, rels, relIssues, P, pre, proc, ver, back, steps, docGaps, triggers, checks, verdict, watched, open, defs, pm, segs, missingSegs, gate, watch, docs };
  }

  /* ---------- visuals ---------- */
  const COLOR = { pass: "var(--green)", watch: "var(--amber)", fail: "var(--red)", pending: "var(--muted)", "no data": "var(--muted)" };
  function flowSvg(res) {
    const st = [{ t: "Baseline", d: res.pm ? "KPIs before" : "no PM", s: res.pm ? "pass" : "fail" }, { t: "Snapshot", d: res.snapOk && !res.missingSnap.length ? "kept" : "incomplete", s: res.snapOk && !res.missingSnap.length ? "pass" : "fail" }, { t: "Steps", d: res.steps.length ? `${res.steps.length} from the manual` : "not in the manual", s: res.steps.length ? "pass" : "fail" }].concat(res.checks.map((c) => ({ t: c.label, d: c.have ? (c.st === "watch" ? "watch" : c.st) : `due ${TK.fmtTime(c.due, { dateOnly: true }).slice(5)}`, s: c.have ? c.st : "pending" })));
    const w = 900, gap = 14, bw = (w - (st.length - 1) * gap) / st.length; let s = "";
    st.forEach((x, i) => { const X = i * (bw + gap), c = COLOR[x.s] || "var(--navy)"; s += `<rect x="${X}" y="14" width="${bw}" height="70" rx="12" fill="var(--surface)" stroke="${c}" stroke-width="2.5" ${x.s === "pending" ? 'stroke-dasharray="6 5"' : ""}/><text x="${X + bw / 2}" y="42" text-anchor="middle" class="vl">${TK.esc(x.t)}</text><text x="${X + bw / 2}" y="64" text-anchor="middle" class="vs" fill="${c}">${TK.esc(TK.viz.clip(x.d, Math.floor(bw / 6.6)))}</text>`; if (i) s += `<path d="M${X - gap + 2},49 L${X - 2},49" stroke="var(--muted)" stroke-width="2"/>`; });
    const armed = res.verdict !== "Closed"; s += `<rect x="0" y="100" width="${w}" height="40" rx="10" fill="${armed ? "var(--focus)" : "var(--surface)"}" stroke="var(--red)" stroke-dasharray="6 4"/><text x="16" y="125" class="vl" fill="var(--red)">${TK.esc(armed ? `Rollback ARMED · ${res.reverse.length - res.missingSnap.length} values from the snapshot, ${res.back.length} documented steps, ${res.triggers.length} triggers` : "Rollback stood down at the T+7 d close")}</text>`;
    return TK.viz.svg(w, 146, s);
  }
  function heatSvg(res) {
    const rows = []; res.segs.forEach((seg) => res.defs.forEach((d) => rows.push({ seg, kpi: d.name, adj: !res.cr.segment.includes(seg) })));
    const vals = rows.map((r) => res.checks.map((c) => { const x = c.rows.find((y) => y.seg === r.seg && y.kpi === r.kpi); return !c.have || !x || x.st === "no data" ? NaN : x.st === "fail" ? 0.9 : x.st === "watch" ? 0.5 : 0.1; }));
    const txt = rows.map((r) => res.checks.map((c) => { const x = c.rows.find((y) => y.seg === r.seg && y.kpi === r.kpi); return !c.have ? "pending" : !x || x.st === "no data" ? "no data" : `${sg(x.better === "lower" ? x.worse : -x.worse)} pt${x.st === "pass" && x.worse >= res.watch ? " · in range" : ""}`; }));
    return TK.viz.heat(rows.map((r) => `${r.kpi} · ${r.seg}${r.adj ? " (adjacent)" : ""}`), res.checks.map((c) => c.label), vals, txt, { lw: 360, cw: 160 });
  }
  function watchSvg(res) {
    const w0 = res.watched[0] || null, seg = w0 ? w0.seg : res.cr.segment[0], d = res.defs.find((x) => x.name === (w0 ? w0.kpi : (res.defs[0] || {}).name)); if (!d || !res.pm) return "";
    const obs = res.pm.objs.filter((ob) => new RegExp(`(^|[=/,\\s])${seg}($|[,/\\s])`, "i").test(ob)); const pts = [];
    const agg = (a, b) => { const c = aggOf(res.pm, obs, a, b); return c ? TK.kpi.val(d, { c }) : NaN; };
    for (let k = 7; k >= 1; k--) { const a = res.E - k * DAY, b = a + DAY; if (b > res.S) continue; pts.push({ l: TK.fmtTime(a, { dateOnly: true }).slice(5), v: agg(a, b), base: true }); }
    const c24 = res.checks.find((c) => c.id === "t24"); if (c24 && c24.have) pts.push({ l: "24 h after", v: agg(res.E, res.E + DAY) });
    const bv = pts.filter((p) => p.base).map((p) => p.v).filter(Number.isFinite), lo = Math.min(...bv), hi = Math.max(...bv);
    return TK.viz.line([{ name: `${d.name} · ${seg}`, values: pts.map((p) => p.v), color: w0 ? "var(--amber)" : "var(--teal)", dots: true }], pts.map((p) => p.l), { yband: { lo: d.better === "lower" ? lo : lo - res.watch, hi: d.better === "lower" ? hi + res.watch : hi }, marks: c24 && c24.have ? [{ i: pts.length - 1, v: pts[pts.length - 1].v, label: "", color: w0 ? "var(--amber)" : "var(--green)" }] : [], h: 260 });
  }
  function render(res, el) {
    const cks = res.checks;
    el.append(TK.ui.tiles([
      { k: "Change", v: res.cr.ref, d: res.cr.title, state: "info" },
      { k: "Steps from the manual", v: String(res.steps.length), d: res.P ? `${res.P.file.replace(/\.[^.]+$/, "")}` : "no documentation", state: res.steps.length ? "good" : "bad" },
      { k: "Verdict", v: res.verdict.replace(/ until /, " · "), d: res.watched.length ? `${TK.uniq(res.watched.map((w) => `${w.kpi} ${w.seg}`)).join(", ")} under watch` : "no KPI outside its baseline", state: /Rollback/.test(res.verdict) ? "bad" : res.watched.length || res.open ? "warn" : "good" },
      { k: "Rollback", v: res.verdict === "Closed" ? "Stood down" : "Armed", d: `${res.triggers.length} triggers · values from the snapshot`, state: res.verdict === "Closed" ? "good" : "info" },
    ]));
    const fl = flowSvg(res); el.appendChild(TK.ui.card(`${res.cr.ref} · ${res.cr.title || "change"}`, fl, { svg: fl, png: "Change_Guard_Flow", src: `implemented ${ft(res.S)} to ${hm(res.E)} · checkpoints from the end of the change` }));
    const hs = heatSvg(res); el.appendChild(TK.ui.card("Every checkpoint, the segment and its neighbours", hs, { svg: hs, png: "Verification_Matrix", src: `change against the same clock windows before it · green within ${res.watch} pt · amber beyond it and outside the baseline range · red ${res.gate} pt or more` }));
    if (res.watched.length) el.appendChild(TK.ui.findings(res.watched.map((w) => ({ t: `${w.ck} · ${w.kpi} in ${w.seg}${w.adj ? ", the adjacent segment" : ""}: ${TK.fmt(w.v, 2)} % vs ${TK.fmt(w.med, 2)} % baseline (${sg(w.better === "lower" ? w.worse : -w.worse)} pt)`, x: w.st === "fail" ? `Beyond the ${res.gate} pt rollback gate: rollback recommended to the change owner.` : `Beyond the ${res.watch} pt watch margin and outside the ${w.n}-day baseline range (${TK.fmt(w.lo, 2)} to ${TK.fmt(w.hi, 2)} %), inside the ${res.gate} pt gate: raised and watched, rollback stays armed.`, ref: "verification PM", tone: w.st === "fail" ? "red" : "amber" }))));
    const ws = watchSvg(res); if (ws) el.appendChild(TK.ui.card(res.watched.length ? "The watched KPI, day by day" : "The changed segment, day by day", ws, { svg: ws, png: "Watched_KPI", src: `% · the same 24-hour clock window on each day before the change, then the 24 hours after it · band: the baseline range and the ${res.watch} pt watch margin` }));
    el.appendChild(TK.ui.card("Steps from the manual, each with its check", TK.ui.table(["#", "Action (quoted)", "Check after it", "Source"], res.steps.map((s) => [s.id, s.act, s.checks.map((c) => c.t).join(" · "), s.src]))));
    el.appendChild(TK.ui.card("Rollback, exact", TK.ui.table(["Node", "Object", "Parameter", "Changed to", "Restored to (snapshot)"], res.reverse.map((r) => [r.node, r.obj, r.par, r.to, r.from === null ? TK.ui.pill("not in the snapshot", "red") : r.from])), { note: `Snapshot ${Number.isFinite(res.snapAt) ? ft(res.snapAt) : "time not stated"} · names as in your export · triggers: ${res.triggers.join("; ")}.` }));
    const relRows = res.rels.map((r) => [r.node, r.snap || "–", r.cr || "–", res.P ? res.P.release || "–" : "–"]); el.appendChild(TK.ui.card("Release confirmed", TK.ui.table(["Node", "Release in the snapshot", "Release in the request", "Release of the procedure"], relRows), { note: res.relIssues.length ? `Stop: ${res.relIssues.join("; ")}.` : "Snapshot, request and procedure agree." }));
  }

  /* ---------- deliverables ---------- */
  const ckRows = (res) => res.checks.flatMap((c) => (c.have ? c.rows.map((r) => [c.label, ft(c.a), ft(c.b), r.seg, r.adj ? "adjacent" : "changed", r.kpi, Math.round(r.v * 1000) / 1000, Math.round(r.med * 1000) / 1000, `${TK.fmt(r.lo, 2)} to ${TK.fmt(r.hi, 2)}`, r.n, Math.round((r.better === "lower" ? r.worse : -r.worse) * 1000) / 1000, r.st, r.st === "pass" ? "" : r.st]) : [[c.label, ft(c.a), ft(c.b), res.segs.join(", "), "", "all", "", "", "", "", "", `pending, export the PM after ${ft(c.due)}`, ""]]));
  async function mop(res, fmt) {
    const blocks = [
      { callout: { text: res.relIssues.length || !res.steps.length ? `Stop: ${res.relIssues.concat(res.steps.length ? [] : ["no documented steps"]).join("; ")}.` : `Ready for approval: steps from ${res.P.file}, rollback staged from the snapshot, verification at T+30 min, T+24 h and T+7 d on ${res.segs.join(", ")}.`, tone: res.relIssues.length || !res.steps.length ? "red" : "green" } },
      { svg: flowSvg(res), caption: "Order of work, checkpoints and the rollback" },
      { h: "1. Scope" }, { kv: [["Change", `${res.cr.ref} · ${res.cr.title}`], ["Nodes", res.cr.nodes.join(", ")], ["Release", res.cr.release || "–"], ["Segment", res.cr.segment.join(", ") || "–"], ["Adjacent segments", res.cr.adjacent.join(", ") || "–"], ["Window", res.cr.windowTxt || "–"], ["Approver", res.cr.approver || "–"], ["Owner", res.cr.owner || "–"]] },
      { h: "2. Pre-checks" }, { bullets: [`Baseline: ${res.defs.map((d) => d.name).join(", ")} for ${res.segs.join(", ")}, the same clock windows on the 7 days before`, `Configuration snapshot of ${res.cr.nodes.join(", ")} exported before the window${Number.isFinite(res.snapAt) ? ` (${ft(res.snapAt)})` : ""} and stored off the nodes`].concat(res.pre.map((p) => `${p.text} (${res.P.file} · ${p.section})`)) },
      { h: "3. Steps, quoted from the release documentation, each with its check" }, { table: { headers: ["#", "Action", "Check after it", "Source"], rows: res.steps.map((s) => [s.id, s.act, s.checks.map((c) => `${c.t} (${c.src.split(" · ").pop()})`).join(" "), s.src]) } },
      { h: "4. Verification" }, { table: { headers: ["When", "Window", "Checked on", "Pass", "Watch", "Rollback"], rows: res.checks.map((c) => [c.label, `${ft(c.a)} to ${ft(c.b)}`, `${res.defs.map((d) => d.name).join(", ")} · ${res.segs.join(", ")}`, `within ${res.watch} pt of baseline`, `beyond ${res.watch} pt and outside the baseline range`, `${res.gate} pt or more`]) } },
      { h: "5. Rollback" }, { table: { headers: ["Node", "Object", "Parameter", "Changed to", "Restore to"], rows: res.reverse.map((r) => [r.node, r.obj, r.par, r.to, r.from === null ? "NOT IN THE SNAPSHOT" : r.from]) } },
    ].concat(res.back.length ? [{ bullets: res.back.map((b) => `${b.text} (${res.P.file} · ${b.section})`) }] : [{ callout: { text: "The documents hold no rollback section. Get it from your vendor before the window.", tone: "red" } }], [{ p: `Triggers: ${res.triggers.join("; ")}. The change owner decides on rollback; the guard recommends it.` },
      { h: "6. Rule" }, { p: "Steps are quoted from the release documentation only. Names and values come from your snapshot and change request; nothing is filled in by assumption." }]);
    return { filename: TK.fileName(`MOP_${res.cr.ref.replace(/[-_]/g, "")}`, fmt), data: await TK.makeDoc({ title: `MOP · ${res.cr.ref}`, subtitle: res.cr.title, meta: TK.reportMeta(TK.S.ctx, [["Change", res.cr.ref], ["Nodes", res.cr.nodes.join(", ")], ["Release", res.cr.release || "–"]]), blocks }, fmt) };
  }
  function rollbackTxt(res) {
    const L = [`ROLLBACK READY · ${res.cr.ref} · ${res.cr.title}`, `Nodes: ${res.cr.nodes.join(", ")} · release ${res.cr.release || "?"}`, `Snapshot: ${Number.isFinite(res.snapAt) ? ft(res.snapAt) : "time not stated"} (${TK.uniq(res.snap.map((s) => s.file)).join(", ")})`, "", "TRIGGERS"].concat(res.triggers.map((t, i) => `  ${i + 1}. ${t}`), ["", "VALUES TO RESTORE (exact, from the snapshot)"], res.reverse.map((r) => `  ${r.node} · ${r.obj} · ${r.par}: now ${r.to}, restore ${r.from === null ? "NOT IN THE SNAPSHOT: export it before the window" : r.from}`), ["", `STEPS (quoted from ${res.P ? res.P.file : "the release documentation"})`], res.back.length ? res.back.map((b, i) => `  ${i + 1}. ${b.text}`) : ["  The documents hold no rollback section. Get it from your vendor before the window."], ["", "AFTER THE ROLLBACK", `  Re-run the T+30 min check on ${res.segs.join(", ")}; every watched KPI back within ${res.watch} pt of baseline.`, "", "Decision: the change owner, on the guard's recommendation. Names are as in your export.", "", "Prepared by Frutos"]);
    return L.join("\r\n");
  }
  function verLog(res) {
    return TK.xlsx.write([
      { name: "Checkpoints", headers: ["Checkpoint", "From (UTC)", "To (UTC)", "Segment", "Role", "KPI", "After the change %", "Baseline median %", "Baseline range %", "Days in baseline", "Change pt", "Status", "Raised"], rows: ckRows(res), flagCol: 12 },
      { name: "Steps", headers: ["#", "Action (quoted)", "Check after it", "Source", "Done (initials)", "Time (UTC)"], rows: res.steps.map((s) => [s.id, s.act, s.checks.map((c) => c.t).join(" · "), s.src, "", ""]) },
      { name: "Rollback values", headers: ["Node", "Object", "Parameter", "Changed to", "Restore to (snapshot)"], rows: res.reverse.map((r) => [r.node, r.obj, r.par, r.to, r.from === null ? "not in the snapshot" : r.from]) },
    ], { title: `Verification log · ${res.cr.ref}` });
  }
  async function closure(res) {
    const done = res.checks.filter((c) => c.have), due = (d) => TK.fmtTime(res.E + d * DAY, { dateOnly: true });
    const actions = [];
    res.watched.forEach((w) => actions.push([`Investigate ${w.kpi} in ${w.seg}: failure causes per cell and per hour since ${ft(res.E)}, against the week before`, `${w.seg} operations`, due(2), "evidence returned before the T+7 d check"]));
    if (res.open) actions.push([`Export the PM for ${res.segs.join(", ")} after ${ft(res.open.due)} and run the ${res.open.label} check`, "Change verifier", TK.fmtTime(res.open.due + 6 * H, { dateOnly: true }), "the check closes or reopens the change"]);
    actions.push(["Keep the rollback armed until the change is closed", res.cr.owner || "Change owner", res.open ? TK.fmtTime(res.open.due, { dateOnly: true }) : "done", "triggers as in the MOP"]);
    const blocks = [
      { callout: { text: `${res.verdict}.${res.watched.length ? ` Under watch: ${TK.uniq(res.watched.map((w) => `${w.kpi} in ${w.seg}`)).join(", ")}.` : ""}`, tone: /Rollback/.test(res.verdict) ? "red" : res.open || res.watched.length ? "amber" : "green" } },
      { svg: heatSvg(res), caption: "Every checkpoint on the segment and its neighbours" },
      { h: "KPI change against baseline" }, { table: { headers: ["Checkpoint", "Segment", "KPI", "After %", "Baseline %", "Change pt", "Status", "Raised"], rows: done.flatMap((c) => c.rows.map((r) => [c.label, r.seg, r.kpi, TK.fmt(r.v, 2), TK.fmt(r.med, 2), sg(r.better === "lower" ? r.worse : -r.worse), r.st, r.st === "pass" ? "" : r.st])), flagCol: 7 } },
      { h: "Residual risk" }, { p: res.watched.length ? `${TK.uniq(res.watched.map((w) => `${w.kpi} in ${w.seg}`)).join(", ")} moved after the change, inside the rollback gate. The change is not named as its cause: that needs the evidence below.` : "None observed at the checkpoints run." },
      { h: "Actions" }, { table: { headers: ["What", "Owner", "By", "Verification"], rows: actions } },
      { p: res.open ? `Status: open until ${res.open.label} (${ft(res.open.due)}): a full weekly traffic cycle. Closed or reopened then, with the reason.` : "Status: final." },
    ];
    return { filename: TK.fileName(`Closure_Note_${res.cr.ref.replace(/[-_]/g, "")}`, "pdf"), data: await TK.makeDoc({ title: `Closure note · ${res.cr.ref}`, subtitle: res.cr.title, meta: TK.reportMeta(TK.S.ctx, [["Change", res.cr.ref], ["Status", res.verdict]]), blocks }, "pdf") };
  }

  TK.tool({
    code: "VOICE-08", name: "Change Guard", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Prepares a network change from its request, the release document and a snapshot, then checks the voice KPIs after 30 minutes, 24 hours and 7 days, next door as well.",
    intro: "Load the change request, the configuration exported before the change, the procedure for the release on your nodes, and voice PM from before and after. Name the changed segment and its neighbours in the request, so that both are checked.",
    /*who*/ who: "For change owners and the engineers who verify a change after the night shift.", /*end*/
    /*limits*/ limits: [
      "It writes and checks. It does not connect to any node, and it never carries out a step or a rollback.",
      "It judges the KPIs in your files. Alarms and logs after the change have to be watched as well.",
      "A small cell cluster has few calls in 30 minutes. That is why a drop inside the range of earlier days is shown but does not raise a warning.",
      "The steps are quoted as they stand in your document. If the document is wrong, the procedure is wrong too.",
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const f = r.watched.filter((w) => w.st === "fail"), w = TK.sortBy(f.length ? f : r.watched, (x) => -x.worse)[0], done = r.checks.filter((c) => c.have), stop = [].concat(r.relIssues, r.steps.length ? [] : ["the documents hold no procedure"], r.missingSnap.length ? [`${plural(r.missingSnap.length, "planned value")} ${r.missingSnap.length > 1 ? "are" : "is"} not in the snapshot`] : []);
      const a = !done.length ? `<b>${r.cr.ref}</b> has no PM after the change yet.` : f.length ? `<b>${r.cr.ref}</b> has reached your rollback limit.` : r.open ? `<b>${r.cr.ref}</b> stays open until the ${r.open.label} check on ${TK.fmtTime(r.open.due, { dateOnly: true })}.` : `<b>${r.cr.ref}</b> can be closed: all three checks are done.`;
      return `${a}${w ? ` <b>${w.kpi}</b> in ${w.seg}${w.adj ? ", a neighbour of the changed segment," : ""} is ${TK.fmt(w.v, 2)} % at ${w.ck} against a usual ${TK.fmt(w.med, 2)} %.` : done.length ? " No KPI is worse than your limits allow." : ""}${stop.length ? ` The procedure is not ready: ${stop.join("; ")}.` : ` The rollback holds ${plural(r.reverse.length, "exact value")} from the snapshot.`}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { change: r.cr.ref, actions: r.steps.length, checks_after_actions: TK.sum(r.steps.map((s) => s.checks.length)), rollback_steps: r.back.length, restore: r.reverse.map((x) => `${x.node} ${x.par}=${x.from}`).join(", "), warnings: r.watched.map((w) => `${w.ck} ${w.kpi} ${w.seg} ${w.st}`).sort().join(", "), next_check: r.open ? new Date(r.open.due).toISOString().slice(0, 16) : "none" };
      r.checks.forEach((c) => { f[c.label] = c.st; c.rows.forEach((x) => { f[`${c.id} ${x.kpi} ${x.seg}`] = Number.isFinite(x.v) ? x.v : "none"; f[`${c.id} usual ${x.kpi} ${x.seg}`] = Number.isFinite(x.med) ? x.med : "none"; }); }); return f;
    }, /*end*/
    seeHint: "The change, its checkpoints on the segment and next door, and the rollback held ready",
    inputs: [
      { id: "cr", name: "Change request", get: "ITSM change record", fmt: "Document or CSV · scope, window, approver, planned values", accept: ".txt,.docx,.md,.csv,.html,.pdf" },
      { id: "snap", name: "Configuration snapshot", get: "OSS or element manager export, before the change", fmt: "CSV or XML · node, object, parameter, value", accept: ".csv,.xlsx,.txt" },
      { id: "pm", name: "Baseline and verification PM", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "Before, then +30 min, +24 h, +7 days · adjacent segments · KPI formulas", accept: ".xml,.csv,.xlsx,.zip,.gz" },
      { id: "docs", name: "Release documentation", get: "Your vendor's documentation for that release", fmt: "The exact release on the nodes", accept: ".html,.htm,.pdf,.docx,.txt,.md,.zip" },
      { id: "gate", name: "Rollback gate", get: "Your change policy", fmt: "Points worse than baseline that trigger the rollback", field: { type: "number", value: 3, unit: "pt", step: 0.5, min: 0.5, sample: true } },
      { id: "watch", name: "Watch margin", get: "Your change policy", fmt: "Points worse than baseline that keep the change under watch", field: { type: "number", value: 0.5, unit: "pt", step: 0.1, min: 0.1, sample: true } },
    ],
    steps: ["Integrity check", "Release confirmed", "Snapshot kept", "Steps from the manual", "Rollback built", "Verified three times"],
    miss: "If the document has no procedure or no rollback section, the method of procedure stops there and says which section is missing.",
    sample, run, render,
    deliver: [
      { name: "Method_of_Procedure", fmt: ["docx", "pdf"], desc: "Pre-checks, quoted steps, verification and rollback in one document.", make: (res, f) => mop(res, f) },
      { name: "Rollback_Ready", fmt: ["txt"], desc: "The old values and the documented rollback steps, as plain text.", make: async (res) => ({ filename: TK.fileName(`Rollback_Ready_${res.cr.ref.replace(/[-_]/g, "")}`, "txt"), data: rollbackTxt(res) }) },
      { name: "Verification_Log", fmt: ["xlsx"], desc: "Each check on the segment and its neighbours, with the baseline.", make: async (res) => verLog(res) },
      { name: "Closure_Note", fmt: ["pdf"], desc: "What changed in the KPIs and whether the change can be closed.", make: async (res) => closure(res) },
    ],
    money: { terms: [{ id: "a", label: "Change incidents avoided" }, { id: "b", label: "Average cost" }, { id: "c", label: "MOP hours saved" }, { id: "d", label: "Hourly cost" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per quarter", note: "All values are yours. The verification log shows what each check found." },
    tech: [
      "Preparing a night change on routers, core or IMS, with a rollback that holds the exact old values.",
      "The check after 30 minutes, when a neighbour that nobody looked at may have got worse.",
      "Closing a change after a full week, with the numbers in the closure note.",
      "Showing an auditor which document and which release each step came from.",
    ],
  });
})();
