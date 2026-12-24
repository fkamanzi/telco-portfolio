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
/* HTML and XML are read tag by tag here, so that a page gives the same passages in every browser. A table row is one passage, its cells kept apart. */
TK.docs.entity = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+\d?);/gi, (m, e) => { if (e[0] === "#") { const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1)); return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ""; } const v = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'", nbsp: " ", middot: "·", ndash: "–", mdash: "—", deg: "°", ge: "≥", le: "≤", times: "×", hellip: "…", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", bull: "•", micro: "µ", copy: "©", reg: "®", trade: "™", plusmn: "±" }[e.toLowerCase()]; return v === undefined ? m : v; });
TK.docs.fromHtml = (html) => {
  const s = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|nav|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, " "), chunks = [], re = /<(\/?)([a-z][a-z0-9:]*)\b(?:"[^"]*"|'[^']*'|[^'">])*>|([^<]+|<)/gi;
  let title = "", h1 = "", section = "", buf = "", head = 0, row = 0, inTitle = false, m;
  const flush = () => { const t = TK.docs.entity(buf).replace(/\s+/g, " ").replace(/(\s*·\s*)+$/, "").trim(); buf = ""; if (!t) return; if (head) { section = t; if (!h1 && head === 1) h1 = t; chunks.push({ text: t, section, head: true }); } else chunks.push({ text: t, section }); };
  while ((m = re.exec(s))) {
    if (m[3] !== undefined) { if (inTitle) title += m[3]; else buf += m[3]; continue; }
    const end = !!m[1], tag = m[2].toLowerCase(), h = /^h[1-6]$/.test(tag);
    if (tag === "title") { inTitle = !end; continue; }
    if (tag === "tr") { flush(); row = end ? 0 : 1; continue; }
    if (tag === "table" || tag === "body") { flush(); row = 0; continue; }
    if (row && (tag === "td" || tag === "th")) { if (end && buf.trim()) buf += " · "; continue; }
    if (h) { flush(); head = end ? 0 : Number(tag[1]) <= 4 ? Number(tag[1]) : 0; continue; }
    if (/^(p|li|dd|dt|pre|blockquote|div|section|article|ul|ol|dl|caption|figcaption|header|footer|main)$/.test(tag)) { if (row) buf += " "; else flush(); continue; }
    if (tag === "br") buf += " ";
  }
  flush(); title = TK.docs.entity(title).replace(/\s+/g, " ").trim(); return { title: title || h1, chunks: chunks.map((c) => (c.section ? c : Object.assign(c, { section: title }))) };
};
TK.docs.fromXml = (xml, name) => {   // leaf elements with enough text, each under the name of its parent
  const s = xml.replace(/<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>/g, " "), chunks = [], st = [], re = /<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([^\s\/>]+)((?:"[^"]*"|'[^']*'|[^'">])*)>|([^<]+)/g; let m;
  while ((m = re.exec(s))) {
    const top = st[st.length - 1];
    if (m[1] !== undefined) { if (top) top.t += m[1]; } else if (m[5] !== undefined) { if (top) top.t += TK.docs.entity(m[5]); }
    else if (m[2]) { const e = st.pop(); if (e && e.leaf) { const t = e.t.replace(/\s+/g, " ").trim(); if (t.length > 20) chunks.push({ text: t, section: st.length ? st[st.length - 1].n : "" }); } }
    else if (!/\/$/.test(m[4])) { if (top) top.leaf = false; st.push({ n: m[3].split(":").pop(), t: "", leaf: true }); } else if (top) top.leaf = false;
  }
  return { title: name, chunks };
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
  else if (f.kind === "xml") r = TK.docs.fromXml(f.text(), f.name);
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
/* definition blocks: "name: field: value · field: value" (tables) or "Name: X / Description: / Trigger: / Unit:" runs */
TK.docs.defs = function (doc) {
  const out = [];
  for (const c of doc.chunks) {
    if (c.def) { out.push({ name: c.def.name, fields: c.def.fields, text: c.text, section: c.section, page: c.page, doc }); continue; }
    const m = /^(?:Counter|Alarm|Measurement|KPI)\s*(?:name)?\s*:\s*(.+?)\s+[—–-]\s+(.*)$/i.exec(c.text) || /^(?:Counter|Alarm|Measurement|KPI)\s*(?:name)?\s*[:—-]\s*([\w.\-[\]]+)\s*(.*)$/i.exec(c.text) || /^([a-z][a-z0-9]*(?:[._][a-z0-9]+)+)\s*[—:-]\s+(.*)$/.exec(c.text);
    if (m) { const fields = {}; String(m[2]).split(/\s*[·;]\s*|\s+(?=(?:Description|Trigger|Unit|Severity|Clearing|Condition|Type)\s*:)/i).forEach((kv) => { const x = /^([A-Z][\w ]{2,20}):\s*(.+)$/.exec(kv.trim()); if (x) fields[x[1].trim()] = x[2].trim(); }); out.push({ name: m[1], fields, text: c.text, section: c.section, page: c.page, doc }); }
  }
  return out;
};

/* @engines: core, docs */
/* CO-15 Counter & Alarm Lookup */
(function () {
  const html = (title, rel, body) => `<!doctype html><html><head><title>${title}</title></head><body><h1>${title}</h1><p>Vendor A · Release ${rel} · sample document, illustrative wording</p>${body}</body></html>`;
  const def = (name, d) => `<h3>${name}</h3><p>${name}: Description: ${d.desc} · Trigger: ${d.trig} · Unit: ${d.unit}${d.extra ? " · " + d.extra : ""}</p>`;
  const adef = (name, d) => `<h3>${name}</h3><p>Alarm: ${name} - Severity: ${d.sev} · Condition: ${d.cond} · Clearing: ${d.clear} · Type: ${d.type}</p>`;

  async function sample() {
    const mmePm = html("MME PM reference", "A-23.2", "<h2>Mobility management counters</h2>" +
      def("attach_att", { desc: "Number of attach attempts, every Attach Request counted, retransmissions included", trig: "on receipt of an Attach Request from the UE", unit: "count" }) +
      def("attach_att_first", { desc: "Number of attach attempts, retries from the same UE within the guard time left out", trig: "on receipt of the first Attach Request of a UE within the guard time", unit: "count" }) +
      def("attach_succ", { desc: "Number of successful attaches", trig: "on sending Attach Accept", unit: "count" }) +
      def("attach_fail_net", { desc: "Number of attach failures caused by the network, by EMM cause", trig: "on sending Attach Reject with a network-side cause", unit: "count", extra: "Sub-counters: per EMM cause" }) +
      "<h2>Paging counters</h2>" + def("paging_att", { desc: "Number of S1 paging attempts", trig: "on sending S1AP Paging", unit: "count" }) + def("paging_succ", { desc: "Number of successful pagings", trig: "on receipt of a Service Request in response to paging", unit: "count" }));
    const alarm = (rel, sev, clear) => html("MME alarm reference", rel, "<h2>Signalling alarms</h2>" + adef("S6a link down", { sev, cond: "all Diameter connections to an HSS peer are down for 10 s", clear, type: "communication" }) + adef("SGs association down", { sev: "Major", cond: "the SGs association to an MSC is down", clear: "association re-established", type: "communication" }));
    const amfText = { title: "AMF PM reference", subtitle: "Vendor A · Release A-23.2 · sample document, illustrative wording", meta: [], blocks: [{ h: "Registration management counters" }, { p: "reg_init_att: Description: Number of initial registration requests · Trigger: on receipt of a Registration Request of type initial · Unit: count" }, { p: "reg_init_succ: Description: Number of successful initial registrations · Trigger: on sending Registration Accept · Unit: count" }, { h: "Session management counters" }, { p: "pdu_sess_est_att: Description: Number of PDU session establishment requests relayed · Trigger: on receipt of a PDU Session Establishment Request in an N1 SM container · Unit: count" }], footer: "Sample document · illustrative" };
    const pdf = TK.pdf.write(amfText);
    return {
      lib: [{ name: "VendorA_MME_PM_Reference_A-23.2.html", data: mmePm }, { name: "VendorA_MME_Alarm_Reference_A-22.4.html", data: alarm("A-22.4", "Major", "connection to the peer restored") }, { name: "VendorA_MME_Alarm_Reference_A-23.2.html", data: alarm("A-23.2", "Critical", "connection restored and stable for 60 s") }, { name: "VendorA_AMF_PM_Reference_A-23.2.pdf", data: pdf }],
      nodes: [{ name: "core_nodes_releases.csv", data: "node,type,vendor,release\nMME-1,MME,Vendor A,A-23.2\nMME-2,MME,Vendor A,A-23.2\nAMF-1,AMF,Vendor A,A-23.2" }],
      qs: [{ name: "questions.txt", data: "Which counter gives attach failures on our MME release?\nDid the S6a link down alarm change in the new release?\nIs there a 5G paging counter for our AMF release?" }],
    };
  }

  async function run(ctx) {
    const F = ctx.files;
    const files = await TK.core.expand(ctx, F.lib);
    if (!files.length) ctx.fail("Your vendor documents are needed, because every answer is a quotation from them.", [{ what: "Licensed documentation", how: "The PM and alarm references for the releases you run (your vendor's documentation for that release), as HTML, PDF, DOCX, text, or reference lists exported as CSV/XLSX." }]);
    ctx.step(0, "run");
    const docs = []; const failed = [];
    for (const f of files) { try { const d = await TK.docs.read(f); docs.push(d); ctx.log(`${f.name}: ${d.kind} · ${d.type || "type ?"} · release ${d.release || "?"} · ${d.chunks.length} passages${Number.isFinite(d.pages) ? ` on ${d.pages} page(s)` : ""}`); } catch (e) { failed.push({ f: f.name, why: e.message }); ctx.log(`${f.name}: ${e.message}`, "e"); } }
    if (!docs.length) ctx.fail("None of the documents could be read.", [{ what: "Readable documents", how: failed.map((x) => `${x.f}: ${x.why}`).join(" · ") }]);
    ctx.step(0, failed.length ? "warn" : "ok", `${docs.length} document(s) read${failed.length ? `, ${failed.length} not readable` : ""}`);
    const ix = TK.docs.index(docs);
    const rels = TK.uniq(docs.map((d) => `${d.type || "?"} ${d.release || "?"}`));
    ctx.step(1, "ok", `${TK.fmt(ix.N)} passages indexed · ${rels.join(" · ")}`);
    const nodes = []; for (const f of F.nodes || []) { const tb = await f.table(); const ni = tb.idx([/^(node|ne|name)$/i, /node|name/i]), ti = tb.idx([/type/i]), ri = tb.idx([/release|version|sw/i]), vi = tb.idx([/vendor/i]); tb.rows.forEach((r) => nodes.push({ node: r[ni], type: ti >= 0 ? String(r[ti]).toUpperCase() : TK.core.typeOf(r[ni]), release: ri >= 0 ? String(r[ri]) : "", vendor: vi >= 0 ? r[vi] : "" })); }
    const running = TK.uniq(nodes.map((n) => `${n.type} ${n.release}`));
    const missingRel = running.filter((r) => !rels.includes(r));
    ctx.step(2, missingRel.length ? "warn" : "ok", nodes.length ? `${nodes.length} nodes · ${running.join(", ")}${missingRel.length ? ` · not in your library: ${missingRel.join(", ")}` : " · every running release documented"}` : "No node list: answers cover every release in the library");
    const defs = docs.flatMap((d) => TK.docs.defs(d));
    ctx.step(3, "ok", `${defs.length} definitions found and kept verbatim`);
    // questions
    const qs = []; for (const f of F.qs || []) f.text().split(/\r?\n/).map((l) => l.replace(/^[\d.)\s-]+/, "").trim()).filter((l) => l.length > 6).forEach((l) => qs.push(l));
    if (ctx.opts.q && String(ctx.opts.q).trim()) qs.push(String(ctx.opts.q).trim());
    const answers = qs.map((q) => answer(q, { ix, docs, defs, nodes }));
    ctx.step(4, "ok", `${answers.length} question(s): ${answers.filter((a) => a.kind !== "none").length} answered with quotes, ${answers.filter((a) => a.kind === "none").length} not found in the documents`);
    ctx.step(5, missingRel.length ? "warn" : "ok", missingRel.length ? `Missing from your library: ${missingRel.join(", ")}` : "No release missing");
    // release changes across all definitions
    const byName = TK.groupBy(defs.filter((d) => d.doc.release), (d) => d.name.toLowerCase());
    const changes = [];
    for (const [, ds] of byName) { const rs = TK.uniq(ds.map((d) => d.doc.release)).sort(); if (rs.length < 2) continue; for (let i = 1; i < rs.length; i++) { const a = ds.find((d) => d.doc.release === rs[i - 1]), b = ds.find((d) => d.doc.release === rs[i]); const keys = TK.uniq(Object.keys(a.fields).concat(Object.keys(b.fields))); keys.forEach((k) => { if ((a.fields[k] || "") !== (b.fields[k] || "")) changes.push({ name: a.name, field: k, from: rs[i - 1], to: rs[i], old: a.fields[k] || "(absent)", now: b.fields[k] || "(absent)", src: `${a.doc.file} / ${b.doc.file}` }); }); } }
    return { docs, ix, defs, nodes, answers, rels, running, missingRel, changes, failed };
  }

  function answer(q, C) {
    const t = TK.core.TYPES.exec(q.toUpperCase().replace(/5G\b/, "")) || /\b(MME|AMF|SMF|UPF|PGW|SGW|HSS|UDM|AUSF|PCF|PCRF|NRF|NSSF|P-CSCF|S-CSCF|I-CSCF|TAS|MSC|MGW|STP|DRA|DEA|SEPP|IMS)\b/i.exec(q);
    const type = t ? t[1].toUpperCase() : "";
    const runRel = C.nodes.filter((n) => !type || n.type === type).map((n) => n.release);
    const inType = (p) => !type || !p.doc.type || p.doc.type === type;
    const compare = /change|differ|new release|upgrade|compare/i.test(q);
    const subject = TK.docs.tokens(q).filter((w) => !/^(counter|counters|alarm|alarms|release|new|change|changed|gives|give|there|which|failures?|our|mme|amf|smf|5g|4g)$/.test(w));
    const want = /fail/i.test(q) ? ["fail", "reject"] : [];
    if (compare) {
      const hits = TK.docs.search(C.ix, q, { filter: inType, top: 12 }).filter((h) => h.p.def || /alarm|severity/i.test(h.p.text));
      const nm = hits.length ? (C.defs.find((d) => d.text === hits[0].p.text) || {}).name : null;
      const all = nm ? C.defs.filter((d) => d.name.toLowerCase() === nm.toLowerCase()).sort((a, b) => String(a.doc.release).localeCompare(String(b.doc.release))) : [];
      if (all.length >= 2) { const a = all[0], b = all[all.length - 1]; const diff = TK.uniq(Object.keys(a.fields).concat(Object.keys(b.fields))).filter((k) => (a.fields[k] || "") !== (b.fields[k] || "")); return { q, kind: "compare", type, name: nm, a, b, diff, quotes: [a, b].map((d) => ({ text: d.text, src: `${d.doc.file}${d.page ? ` · page ${d.page}` : ""} · ${d.section || ""}`, rel: d.doc.release })) }; }
    }
    const rels = TK.uniq(runRel);
    const filter = (p) => inType(p) && (!rels.length || !p.doc.release || rels.includes(p.doc.release));
    const hits = TK.docs.search(C.ix, q, { filter, top: 10 });
    const strong = hits.filter((h) => subject.every((w) => h.p.toks.includes(w) || h.p.toks.some((x) => x.startsWith(w.slice(0, 5)))));
    if (!strong.length) return { q, kind: "none", type, rels, searched: C.docs.filter((d) => !type || d.type === type).map((d) => `${d.file} (release ${d.release || "?"})`), near: hits.slice(0, 2).map((h) => h.p.text) };
    const cands = strong.map((h) => C.defs.find((d) => d.text === h.p.text)).filter(Boolean).filter((d) => !want.length || want.some((w) => d.text.toLowerCase().includes(w)) || /att/.test(d.name));
    const quotes = (cands.length ? cands : strong.map((h) => ({ text: h.p.text, doc: h.p.doc, page: h.p.page, section: h.p.section }))).slice(0, 4).map((d) => ({ name: d.name || "", text: d.text, src: `${d.doc.file}${d.page ? ` · page ${d.page}` : ""}${d.section ? ` · ${d.section}` : ""}`, rel: d.doc.release }));
    return { q, kind: "found", type, rels, quotes };
  }

  function coverageSvg(res) {
    const types = TK.uniq(res.docs.map((d) => d.type || "?").concat(res.nodes.map((n) => n.type))).sort();
    const rels = TK.uniq(res.docs.map((d) => d.release || "?").concat(res.nodes.map((n) => n.release))).sort();
    const vals = types.map((t) => rels.map((r) => { const n = res.docs.filter((d) => (d.type || "?") === t && (d.release || "?") === r).length; const run = res.nodes.some((x) => x.type === t && x.release === r); return n ? 0.1 : run ? 0.95 : NaN; }));
    const txt = types.map((t) => rels.map((r) => { const n = res.docs.filter((d) => (d.type || "?") === t && (d.release || "?") === r).length; const run = res.nodes.some((x) => x.type === t && x.release === r); return n ? `${n} doc${n > 1 ? "s" : ""}${run ? " · running" : ""}` : run ? "missing" : ""; }));
    return TK.viz.heat(types, rels, vals, txt, { lw: 110, cw: Math.max(150, Math.min(330, Math.floor(840 / Math.max(1, rels.length)))) });
  }
  function diffSvg(a) {
    const keys = TK.uniq(Object.keys(a.a.fields).concat(Object.keys(a.b.fields))); const w = 960, rh = 40, h = 60 + keys.length * rh;
    let s = `<text x="0" y="20" class="vl">${TK.esc(a.name)}</text><text x="170" y="44" class="vs">Release ${TK.esc(a.a.doc.release)}</text><text x="565" y="44" class="vs">Release ${TK.esc(a.b.doc.release)}</text>`;
    keys.forEach((k, i) => { const y = 56 + i * rh; const ch = a.diff.includes(k); s += `<rect x="0" y="${y}" width="${w}" height="${rh - 6}" rx="8" fill="${ch ? "var(--focus)" : "var(--surface)"}" stroke="${ch ? "var(--red)" : "var(--line)"}"/><text x="12" y="${y + 22}" class="vl">${TK.esc(k)}</text><text x="170" y="${y + 22}" class="vs">${TK.esc(TK.viz.fit(a.a.fields[k] || "(absent)", 12, false, 370))}</text><text x="565" y="${y + 22}" class="vs" ${ch ? 'fill="var(--red)"' : ""}>${TK.esc(TK.viz.fit(a.b.fields[k] || "(absent)", 12, false, 370))}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function qaCard(a) {
    const box = TK.h("div.card", TK.h("div.ch", TK.h("h3", a.q), TK.h("span.pill." + (a.kind === "none" ? "amber" : a.kind === "compare" ? "navy" : "green"), a.kind === "none" ? "not in your library" : a.kind === "compare" ? "changed between releases" : `${a.quotes.length} quoted`)));
    if (a.kind === "none") box.appendChild(TK.ui.findings([{ t: `Not in the documents you hold${a.rels && a.rels.length ? ` for release ${a.rels.join(", ")}` : ""}.`, x: `Searched: ${a.searched.join("; ") || "no document for this node type"}. Other releases are not used in its place.`, ref: "Ask your vendor for the definition, or add the document that holds it", tone: "amber" }]));
    else if (a.kind === "compare") { box.appendChild(TK.h("div.vizbox", { html: diffSvg(a) })); a.quotes.forEach((x) => box.appendChild(TK.h("blockquote", { style: { margin: "8px 0", padding: "8px 12px", borderLeft: "4px solid var(--navy)", background: "var(--soft)", borderRadius: "0 8px 8px 0" } }, TK.h("div", x.text), TK.h("div.mono", { style: { fontSize: "11.5px", color: "var(--muted)", marginTop: "4px" } }, `${x.src} · release ${x.rel}`)))); }
    else a.quotes.forEach((x) => box.appendChild(TK.h("blockquote", { style: { margin: "8px 0", padding: "8px 12px", borderLeft: "4px solid var(--teal)", background: "var(--soft)", borderRadius: "0 8px 8px 0" } }, x.name ? TK.h("b", x.name) : null, TK.h("div", x.text), TK.h("div.mono", { style: { fontSize: "11.5px", color: "var(--muted)", marginTop: "4px" } }, `${x.src} · release ${x.rel || "?"}`))));
    return box;
  }
  function render(res, el) {
    el.append(TK.ui.tiles([
      { k: "Documents indexed", v: String(res.docs.length), d: `${TK.fmt(res.ix.N)} passages · ${res.defs.length} definitions`, state: "info" },
      { k: "Releases covered", v: String(res.rels.length), d: res.rels.join(" · "), state: "info" },
      { k: "Answered with quotes", v: String(res.answers.filter((a) => a.kind !== "none").length), d: `of ${res.answers.length} question${res.answers.length === 1 ? "" : "s"}`, state: "good" },
      { k: "Not in your library", v: String(res.answers.filter((a) => a.kind === "none").length + res.missingRel.length), d: res.missingRel.length ? `release missing: ${res.missingRel.join(", ")}` : "no passage answers it", state: "warn" },
    ]));
    const cv = coverageSvg(res); el.appendChild(TK.ui.card("Your documents by node type and release", cv, { svg: cv, png: "Library_Coverage", src: "red = a release you run with no document" }));
    res.answers.forEach((a) => el.appendChild(qaCard(a)));
    // live search
    const inp = TK.h("input.field", { type: "text", placeholder: "Ask about a counter or an alarm, e.g. paging success MME", style: { flex: "1 1 260px", border: "1px solid var(--line)", borderRadius: "8px", padding: "8px 10px", background: "var(--surface)" }, "aria-label": "Question" });
    const out = TK.h("div");
    const go = () => { out.innerHTML = ""; const a = answer(inp.value, { ix: res.ix, docs: res.docs, defs: res.defs, nodes: res.nodes }); out.appendChild(qaCard(a)); };
    inp.addEventListener("keydown", (e) => { if (e.key === "Enter") go(); });
    el.appendChild(TK.ui.card("Ask your library", TK.h("div", TK.h("div.actions", { style: { marginTop: 0 } }, inp, TK.h("button.btn.primary", { onclick: go }, "Search")), out), { note: "Answers are passages quoted from your documents, with file, page and release. A question with no match says so." }));
    if (res.changes.length) el.appendChild(TK.ui.card("Definitions changed between releases", TK.ui.table(["Name", "Field", "From", "To", "Old", "New"], res.changes.map((c) => [c.name, c.field, c.from, c.to, c.old, c.now]))));
  }

  TK.tool({
    code: "CO-15", name: "Counter and Alarm Lookup", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Answers what a counter counts or what clears an alarm with the exact passage from your own vendor documents, for the release each node runs.",
    intro: "Load the counter and alarm references for your releases, and your node list. Documents are read as HTML, PDF, Word, text or exported lists and indexed by node type and release. Each question gets a quotation with its file, page and release.",
    /* page text */
    who: "For performance, fault and KPI engineers who hold the vendor's manuals.",
    seo: "Search your own vendor counter and alarm references and get the exact passage with file, page and release, plus what changed between two releases.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["It searches words, it does not interpret. Ask with the words the manual would use.", "A scanned PDF holds pictures and not text, so it cannot be read. Packed library files must be exported as HTML, PDF or lists first.", "The documents stay yours under your licence with the vendor. They are read in this browser only.", "Node type and release are taken from the file name and the first lines. Check them in the coverage table."],
    sources: ["Your vendor's own documents are the only source of the answers. No counter or alarm definition is built into this page."],
    verdict: (r) => { const a = r.answers, ok = a.filter((x) => x.kind !== "none"), no = a.filter((x) => x.kind === "none"), f = ok.find((x) => x.kind === "found" && x.quotes[0] && x.quotes[0].name), ch = TK.uniq(r.changes.map((c) => c.name)), s = []; s.push(`<b>${r.defs.length} definition${r.defs.length === 1 ? "" : "s"}</b> read from ${r.docs.length} document${r.docs.length === 1 ? "" : "s"}.`); if (a.length) s.push(`<b>${ok.length} of ${a.length}</b> question${a.length === 1 ? "" : "s"} answered with a quotation${f ? `; the closest match for the first is <b>${f.quotes[0].name}</b>` : ""}.`); if (no.length) s.push(`No passage answers "${no[0].q}"${no[0].rels && no[0].rels.length ? ` for release ${no[0].rels.join(", ")}` : ""}.`); if (ch.length) s.push(`${ch.slice(0, 3).join(", ")} ${ch.length === 1 ? "changes" : "change"} between releases.`); if (r.missingRel.length) s.push(`No document covers ${r.missingRel.join(", ")}, which you run.`); return s.join(" "); },
    facts: (r) => ({ documents: r.docs.length, definitions: r.defs.length, names: r.defs.map((d) => d.name).sort().join(", "), releases: r.rels.slice().sort().join(", "), nodes: r.nodes.length, no_document: r.missingRel.slice().sort().join(", "), questions: r.answers.length, not_found: r.answers.filter((a) => a.kind === "none").length, first_match: r.answers.map((a) => (a.kind === "compare" ? a.name : a.kind === "none" ? "-" : a.quotes[0].name)).join(" | "), changes: r.changes.map((c) => `${c.name}/${c.field}: ${c.old} > ${c.now}`).sort().join("; ") }),
    /* end page text */
    inputs: [
      { id: "lib", name: "Licensed documentation", get: "Your vendor's documentation for that release", fmt: "HTML, PDF, DOCX, text, or reference lists in CSV or XLSX. A ZIP is accepted.", accept: ".html,.htm,.pdf,.docx,.txt,.md,.csv,.xlsx,.xml,.zip" },
      { id: "nodes", name: "Node list with releases", get: "OSS inventory", fmt: "CSV: node, type, release", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "qs", name: "Your questions", get: "Typed, or a list of KPIs to verify", fmt: "Text, one question per line", accept: ".txt,.csv", optional: true },
      { id: "q", name: "Question", get: "Typed here", fmt: "Asked on every run, after the file's questions", field: { type: "text", value: "", placeholder: "e.g. which counter counts paging attempts on our MME release?" } },
    ],
    steps: ["Integrity check", "Indexed per release", "Node list matched", "Definitions quoted", "Page kept", "Missing releases listed"],
    miss: "A release you run with no document is shown as missing. A question no passage answers is reported as not found, with the files that were searched. Definitions from another release are never put in their place.",
    sample, run, render,
    deliver: [
      { name: "Definition_Cards", fmt: ["pdf"], desc: "The answers as quotations with their source, one card per question.", make: async (res, f) => TK.makeDoc({ title: "Definition cards", subtitle: "Quoted from your licensed documentation", meta: TK.reportMeta(TK.S.ctx, [["Library", `${res.docs.length} documents · ${res.rels.join(", ")}`]]), blocks: res.answers.flatMap((a) => [{ h: a.q }].concat(a.kind === "none" ? [{ callout: { text: `Not in the documents you hold${a.rels && a.rels.length ? ` for release ${a.rels.join(", ")}` : ""}. Ask your vendor for the definition, or add the document that holds it.`, tone: "amber" } }] : a.kind === "compare" ? [{ svg: diffSvg(a), caption: `${a.name}: ${a.a.doc.release} vs ${a.b.doc.release}` }].concat(a.quotes.map((x) => ({ p: `“${x.text}” (${x.src}, release ${x.rel})` }))) : a.quotes.map((x) => ({ p: `“${x.text}” (${x.src}, release ${x.rel || "?"})` })))).concat([{ h: "Rule" }, { p: "Every answer is a passage copied word for word from the documents listed above." }]) }, f) },
      { name: "KPI_Counter_Map", fmt: ["xlsx"], desc: "Every counter and alarm definition found, by node type and release.", make: async (res) => TK.xlsx.write([{ name: "Counters and alarms", headers: ["Name", "Node type", "Release", "Description", "Trigger", "Unit", "Severity", "Source file", "Section"], rows: res.defs.map((d) => [d.name, d.doc.type, d.doc.release, d.fields.Description || "", d.fields.Trigger || d.fields.Condition || "", d.fields.Unit || "", d.fields.Severity || "", d.doc.file, d.section || ""]) }, { name: "Questions", headers: ["Question", "Result", "Quoted names", "Sources"], rows: res.answers.map((a) => [a.q, a.kind === "none" ? "not in your library" : a.kind, (a.quotes || []).map((x) => x.name).filter(Boolean).join(", "), (a.quotes || []).map((x) => x.src).join(" | ")]) }], { title: "KPI counter map" }) },
      { name: "Release_Change_List", fmt: ["xlsx"], desc: "Definitions that differ between two releases, and releases without a document.", make: async (res) => TK.xlsx.write([{ name: "Changes", headers: ["Name", "Field", "From release", "To release", "Old", "New", "Sources"], rows: res.changes.map((c) => [c.name, c.field, c.from, c.to, c.old, c.now, c.src]) }, { name: "Missing releases", headers: ["Node type and release you run", "Status"], rows: res.running.map((r) => [r, res.missingRel.includes(r) ? "NOT IN YOUR LIBRARY" : "documented"]) }], { title: "Release change list" }) },
    ],
    money: { terms: [{ id: "a", label: "Lookups per month" }, { id: "b", label: "Hours saved each" }, { id: "c", label: "Engineering rate" }, { id: "d", label: "Wrong decisions avoided" }], ops: ["×", "×", "+"], expr: "a*b*c+d", result: "Value per month", note: "All four figures are yours." },
    tech: ["Check which of two similar counters leaves out retries before you put it in a KPI.", "See which alarms changed severity or clearing between two releases, before the upgrade.", "List the releases you run for which nobody has loaded the manual."],
  });
})();
