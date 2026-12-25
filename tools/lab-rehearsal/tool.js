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
/* CO-18 Lab Rehearsal */
(function () {
  const SEC = 1000, MIN = 60000;
  const PHASES = ["baseline", "fault", "fix", "rollback"];
  const PH = { baseline: { t: "Baseline", c: "var(--teal)" }, fault: { t: "Fault", c: "var(--red)" }, fix: { t: "Fix", c: "var(--green)" }, rollback: { t: "Rollback", c: "var(--navy)" } };

  /* ---------- sample: the CO-17 incident, then a lab run of baseline, fault, fix and rollback (illustrative) ---------- */
  function sample() {
    const G = TK.gen;
    const pfcp = (pk, t, a, b, type, seid, seq, ies) => pk.push(G.frame(t, a, b, G.udp(8805, 8805, G.pfcp(type, seid, seq, ies)), 17));
    const rts = G.iep(96, G.u32(3964000000)), nid = (ip) => G.iep(60, G.bytes(G.u8(0), G.ip(ip))), fseid = (s, ip) => G.iep(57, G.bytes(G.u8(2), G.u32(0), G.u32(s), G.ip(ip))), ok = G.iep(19, G.u8(1));
    // incident (production): SMF-1 -> UPF-2 lost 14:02-14:42 UTC
    const inc = [], d = Date.UTC(2026, 9, 11), IP = { SMF: "10.20.1.10", U2: "10.20.3.32" };
    const lf = d + 14 * 3600000 + 2 * MIN, lt = d + 14 * 3600000 + 42 * MIN; let seq = 500, seid = 0x9100;
    for (let m = 0; m < 46; m++) {
      const b = d + 14 * 3600000 + m * MIN, lost = (t) => t >= lf && t < lt;
      { const t = b + 5150, s = seq++; pfcp(inc, t, IP.SMF, IP.U2, 1, null, s, [rts]); if (!lost(t)) pfcp(inc, t + 3.1, IP.U2, IP.SMF, 2, null, s, [rts]); }
      [20000, 50000].forEach((off) => { const t = b + off, s = seq++, id = seid++; pfcp(inc, t, IP.SMF, IP.U2, 50, 0, s, [nid(IP.SMF), fseid(id, IP.SMF)]); if (!lost(t)) pfcp(inc, t + 5.4, IP.U2, IP.SMF, 51, id, s, [nid(IP.U2), ok, fseid(id + 0x10000, IP.U2)]); });
    }
    inc.sort((a, b) => a.t - b.t);
    // lab run: open-source 5G core with simulated phones, 2026-10-12 09:00-09:20 UTC
    const lab = [], L = { SMF: "172.22.0.7", UPF: "172.22.0.8" }, t0 = Date.UTC(2026, 9, 12, 9, 0, 0);
    const F0 = t0 + 5 * MIN, F1 = t0 + 10 * MIN; let assoc = true, missed = 0; seq = 1; seid = 0x100;
    const blocked = (t) => t >= F0 && t < F1;
    pfcp(lab, t0 + 1000, L.SMF, L.UPF, 5, null, seq, [nid(L.SMF), rts]); pfcp(lab, t0 + 1004, L.UPF, L.SMF, 6, null, seq++, [nid(L.UPF), ok, rts]);
    const log = ["utc,phase,event,detail"]; const iso = (t) => new Date(t).toISOString().replace("T", " ").replace(/\.\d+Z$/, "");
    const starts = { baseline: [t0, "pre-change state: PFCP permitted"], fault: [F0, "original change applied in the lab: PFCP blocked between SMF and UPF"], fix: [F1, "corrected change applied: PFCP permitted between SMF and UPF"], rollback: [t0 + 15 * MIN, "corrected change removed: pre-change rule set restored"] };
    const evs = [];
    for (const p of PHASES) { evs.push([starts[p][0], p, "phase start", ""]); evs.push([starts[p][0] + 200, p, "action", starts[p][1]]); }
    for (let k = 0; k < 120; k++) {
      const hb = t0 + 2000 + k * 10 * SEC, at = t0 + 6000 + k * 10 * SEC;
      if (assoc) { const s = seq++; pfcp(lab, hb, L.SMF, L.UPF, 1, null, s, [rts]); if (!blocked(hb)) { pfcp(lab, hb + 2.2, L.UPF, L.SMF, 2, null, s, [rts]); missed = 0; } else if (++missed >= 3) assoc = false; }
      else { const s = seq++; pfcp(lab, hb - 1000, L.SMF, L.UPF, 5, null, s, [nid(L.SMF), rts]); if (!blocked(hb - 1000)) { pfcp(lab, hb - 996, L.UPF, L.SMF, 6, null, s, [nid(L.UPF), ok, rts]); assoc = true; const s2 = seq++; pfcp(lab, hb, L.SMF, L.UPF, 1, null, s2, [rts]); pfcp(lab, hb + 2.1, L.UPF, L.SMF, 2, null, s2, [rts]); } }
      const ph = PHASES.slice().reverse().find((p) => at >= starts[p][0]);
      evs.push([at, ph, "attempt", `ue-${String((k % 10) + 1).padStart(2, "0")}`]);
      if (assoc) { const s = seq++, id = seid++; pfcp(lab, at + 350, L.SMF, L.UPF, 50, 0, s, [nid(L.SMF), fseid(id, L.SMF)]); if (!blocked(at + 350)) pfcp(lab, at + 354.5, L.UPF, L.SMF, 51, id, s, [nid(L.UPF), ok, fseid(id + 0x1000, L.UPF)]); }
    }
    evs.push([t0 + 20 * MIN, "rollback", "end", "capture stopped"]);
    evs.sort((a, b) => a[0] - b[0]).forEach((e) => log.push(`${iso(e[0])},${e[1]},${e[2]},${e[3]}`));
    lab.sort((a, b) => a.t - b.t);
    return {
      inc: [{ name: "n4_smf1_upf2_incident.pcap", data: TK.pcap.write(inc, 1) }],
      proc: [{ name: "failing_procedure.txt", data: "Failing procedure: PDU session establishment, DNN internet\nIncident: INC-2026-1011-07\nPath: SMF-1 to UPF-2 over N4 (PFCP)\nSymptom: PFCP heartbeats from SMF-1 unanswered, then session establishments to UPF-2 unanswered; about half of new PDU sessions failing for 40 minutes" }],
      fix: [{ name: "CHG-2026-0405-R1.txt", data: "Change: CHG-2026-0405-R1\nTitle: Corrected firewall rule update on FW-CORE-2: N4 VLAN policy cleanup with PFCP (UDP 8805) permitted between the SMF and UPF N4 addresses\nReplaces: CHG-2026-0405, rolled back on 2026-10-11\nRollback: restore the FW-CORE-2 rule set saved before the change; confirm PFCP heartbeats answered on every N4 peer within 10 minutes\nVerification: PFCP heartbeats answered on every N4 peer; PDU session success within 2 points of baseline" }],
      rel: [{ name: "releases_involved.csv", data: "node,role,vendor,release\nSMF-1,SMF,Vendor A,A-23.2\nUPF-2,UPF,Vendor B,C-5.1\nFW-CORE-2,Firewall,Vendor C,F-9.4" }],
      lab: [{ name: "lab_rehearsal_run.pcap", data: TK.pcap.write(lab, 1) }, { name: "lab_run_log.csv", data: log.join("\n") }],
    };
  }

  /* ---------- helpers ---------- */
  const hms = (t) => TK.fmtTime(t, { sec: true, timeOnly: true });
  const dur = (ms) => { if (!Number.isFinite(ms)) return "–"; const s = Math.round(Math.abs(ms) / 1000); if (s < 60) return `${s} s`; const m = Math.floor(s / 60), r = s % 60; return r ? `${m} min ${r} s` : `${m} min`; };
  const isHb = (n) => /heartbeat|echo|watchdog|DWR/i.test(n);
  const isSess = (n) => /session establishment|create session|CCR/i.test(n);
  const pct = (a, b) => (b ? (100 * a) / b : NaN);
  async function textOf(f) {
    if (/\.(txt|md|eml|log|csv)$/i.test(f.name)) return f.text();
    if (/\.(png|jpe?g|gif|webp)$/i.test(f.name)) return "";
    const d = await TK.docs.read(f); return d.chunks.map((c) => c.text).join("\n");
  }
  async function capsOf(ctx, files) {
    const out = [];
    for (const f of await TK.core.expand(ctx, files || [])) {
      if (f.kind !== "pcap" && !/\.(pcap|pcapng|cap)$/i.test(f.name)) continue;
      let cap; try { cap = f.pcap(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const ig = TK.pcap.integrity(cap); ig.lines.forEach((l) => ctx.log(`${f.name}: ${l}`, "w"));
      const dec = TK.pcap.decode(cap); out.push({ f, cap, dec, from: cap.packets.length ? cap.packets[0].t : NaN, to: cap.packets.length ? cap.packets[cap.packets.length - 1].t : NaN, trunc: !!(ig.truncatedTail || ig.snapCut) });
    }
    return out;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const target = o.rec > 0 ? o.rec : 60, floor = o.floor > 0 ? o.floor : 99;
    if (!(F.inc || []).length) ctx.fail("The incident capture is needed: the rehearsal reproduces its fault signature, nothing else.", [{ what: "Incident captures or RCA pack", how: "The PCAP on the failing interface, or the CO-17 escalation pack (ZIP) that contains it." }]);
    if (!(F.fix || []).length) ctx.fail("The proposed fix is needed: the rehearsal tries exactly that change.", [{ what: "Proposed fix", how: "The change request or MOP for the fix, with its rollback: text, DOCX or PDF." }]);
    ctx.step(0, "run");

    // incident signature
    const ic = await capsOf(ctx, F.inc);
    if (!ic.length) ctx.fail("No readable capture in the incident files.", [{ what: "Incident capture (PCAP)", how: "Export from the probe or node trace for the incident window; a CO-17 pack carries it." }]);
    const relRows = []; for (const f of F.rel || []) { const tb = await f.table(); relRows.push(...tb.rows.map((r) => Object.fromEntries(tb.headers.map((h, i) => [h.toLowerCase(), r[i]])))); }
    const inv = await TK.core.nodes(F.rel || []);
    // names for incident addresses come from a node list in any CSV of the RCA pack, else stay as addresses
    const ipName = new Map(); for (const f of (await TK.core.expand(ctx, F.inc)).filter((x) => /\.csv$/i.test(x.name))) { try { const tb = await f.table(); const ii = tb.idx([/^(ip|address)$/i]), ni = tb.idx([/^(node|name)$/i]); if (ii >= 0 && ni >= 0) tb.rows.forEach((r) => ipName.set(String(r[ii]), String(r[ni]))); } catch (e) { /* not a node list */ } }
    const incName = (ip) => ipName.get(ip) || ip;
    const icMsgs = ic.flatMap((c) => c.dec.msgs);
    const ipg = TK.core.pairing(icMsgs, incName, (p, a, b) => (p === "PFCP" ? "N4" : p), Math.max(...ic.map((c) => c.to)));
    const sigRun = ipg.runs.slice().sort((a, b) => b.n - a.n)[0] || null;
    // the capture names its pair by address; the failing-procedure text names the nodes when it says "X to Y"
    const procText = (F.proc || []).length ? await textOf(F.proc[0]) : "";
    const pathM = /path\s*[:=]\s*([A-Za-z][\w-]*\d)\s+to\s+([A-Za-z][\w-]*\d)/i.exec(procText) || /\b([A-Z]{2,5}-\d+)\s+(?:to|->|→)\s+([A-Z]{2,5}-\d+)/.exec(procText);
    if (!sigRun && !ipg.causes.length) ctx.fail("The incident capture shows no unanswered or rejected requests: there is no fault signature to reproduce.", [{ what: "Capture on the failing interface", how: "PFCP, GTPv2 or Diameter for the incident window, covering the first failures." }]);
    const sig = sigRun ? { kind: "loss", proto: sigRun.pair.proto, from: pathM ? pathM[1] : sigRun.pair.from, to: pathM ? pathM[2] : sigRun.pair.to, iface: sigRun.pair.proto === "PFCP" ? "N4" : sigRun.pair.proto, names: sigRun.names, n: sigRun.n, first: sigRun.first, last: sigRun.last, order: null } : { kind: "reject", proto: ipg.causes[0].proto, from: incName(ipg.causes[0].from), to: incName(ipg.causes[0].to), names: { [ipg.causes[0].name]: ipg.causes.length }, cause: ipg.causes[0].cause };
    if (sigRun) { const qs = ipg.reqs.filter((q) => !q.ans && q.t >= sigRun.first && q.t <= sigRun.last && q.from === sigRun.pair.fromIp && q.to === sigRun.pair.toIp); const fh = qs.find((q) => isHb(q.name)), fs = qs.find((q) => !isHb(q.name)); sig.order = fh && fs ? (fh.t <= fs.t ? "heartbeats lost first, then session requests" : "session requests lost before heartbeats") : fh ? "heartbeats only" : "requests only"; }
    const sigTxt = sig.kind === "loss" ? `${sig.proto} from ${sig.from} to ${sig.to} unanswered: ${Object.entries(sig.names).map(([k, v]) => `${v} ${k}${v > 1 ? "s" : ""}`).join(", ")}` : `${sig.proto} ${Object.keys(sig.names)[0]} rejected with cause ${sig.cause}`;
    ctx.log(`incident: ${ic.map((c) => c.f.name).join(", ")} · ${icMsgs.length} messages · ${sigTxt}`);

    // the fix and its rollback, quoted
    const fixText = await textOf(F.fix[0]);
    const fv = TK.core.fields(fixText, ["change", "title", "summary", "replaces", "rollback", "back-out", "backout", "verification", "fix"]);
    const fix = { id: (/\b((?:CHG|CR|CRQ|RFC)[-_]?[\w-]*\d[\w-]*)/i.exec(fixText) || [])[1] || F.fix[0].name.replace(/\.[^.]+$/, ""), title: fv.title || fv.summary || fv.fix || fixText.split(/\n/)[0].slice(0, 140), rollback: fv.rollback || fv["back-out"] || fv.backout || "", verification: fv.verification || "", replaces: fv.replaces || "", file: F.fix[0].name };
    const procName = (/(?:failing procedure|procedure)\s*[:=]\s*([^\n]+)/i.exec(procText) || [])[1] || "";

    // lab run
    const lc = await capsOf(ctx, F.lab);
    let runLog = [];
    for (const f of (await TK.core.expand(ctx, F.lab || [])).filter((x) => /\.(csv|txt|xlsx)$/i.test(x.name))) {
      const tb = await f.table(); const ti = tb.idx([/^(utc|time|timestamp|time[ _]?utc)$/i, /time|utc/i]), pi = tb.idx([/^phase$/i, /phase|step/i]), ei = tb.idx([/^event$/i, /event|action|type/i]), di = tb.idx([/^detail$/i, /detail|note|description/i]);
      if (ti < 0 || pi < 0 || ei < 0) { ctx.log(`${f.name}: not a run log (needs utc, phase and event columns)`, "w"); continue; }
      tb.rows.forEach((r) => { const t = typeof r[ti] === "number" && r[ti] < 80000 ? Math.round((r[ti] - 25569) * 86400000) : TK.parseTime(/(Z|UTC|[+-]\d{2}:?\d{2})\s*$/.test(String(r[ti])) ? r[ti] : `${r[ti]} UTC`); if (Number.isFinite(t)) runLog.push({ t, phase: String(r[pi]).trim().toLowerCase(), ev: String(r[ei]).trim().toLowerCase(), detail: di >= 0 ? String(r[di] || "").trim() : "", file: f.name }); });
    }
    runLog.sort((a, b) => a.t - b.t);
    const planned = !lc.length;
    ctx.step(0, "ok", `incident ${ic.reduce((s, c) => s + c.cap.packets.length, 0)} packets${lc.length ? ` · lab ${lc.reduce((s, c) => s + c.cap.packets.length, 0)} packets, run log ${runLog.length} rows` : " · no lab run yet"}`);
    ctx.step(1, "ok", "identities masked in every capture written to the proof pack");
    ctx.step(2, "ok", `${sigTxt}${sig.order ? ` · ${sig.order}` : ""}`);

    const res = { planned, sig, sigTxt, fix, procName, procText, ic, lc, runLog, relRows, inv, target, floor, verdict: null, checks: [], phases: [], vendor: [], ladder: null, requests: [] };
    // vendor-specific behaviour: never proven by an open-source lab
    const nodeRel = (n) => { const r = relRows.find((x) => String(x.node || x.name || "").trim() === n); return r ? `${r.vendor ? r.vendor + " " : ""}${r.release || r.sw || r.version || ""}`.trim() : ""; };
    const vend = [
      { k: `Heartbeat interval and retries before ${sig.to} is declared down`, node: sig.from },
      { k: `What ${sig.from} does with new sessions while ${sig.to} does not answer`, node: sig.from, why: sig.names && Object.keys(sig.names).some((n) => !isHb(n)) ? `the incident shows ${Object.entries(sig.names).filter(([n]) => !isHb(n)).map(([n, v]) => `${v} ${n}s`).join(", ")} sent to the silent peer` : "" },
      { k: `How ${sig.to} rebuilds the association and its sessions when ${sig.proto} returns`, node: sig.to },
    ];
    res.vendor = vend.map((v) => Object.assign(v, { rel: nodeRel(v.node) || "release not supplied", status: "confirm in the vendor's documentation for this release" }));
    if (!relRows.length) res.requests.push({ what: "Releases involved", why: "vendor-specific behaviour is confirmed per release" });

    if (planned) {
      ["Fault reproduced", "Fix applied", "Recovery measured"].forEach((x, i) => ctx.step(3 + i, "warn", "not run yet: the plan and runbook are ready"));
      res.verdict = { go: false, t: "Rehearsal planned, not run yet", d: "Run the runbook, then add the lab capture and its log." };
      res.requests.push({ what: "Lab run captures and run log", why: "run the runbook in the proof pack, then add the capture and the run log here" });
      res.checks = [{ t: "Baseline captured", s2: "not run", s: "plan" }, { t: "Fault reproduced", s2: `expected: ${sigTxt}`, s: "plan" }, { t: "Fix applied", s2: `${fix.id}`, s: "plan" }, { t: "Recovery measured", s2: `target ${target} s`, s: "plan" }, { t: "Vendor-specific behaviour", s2: "a lab cannot show it: confirm with the vendor", s: "info", lab: "ASK" }];
      return res;
    }

    // lab pairing and phases
    const labMsgs = lc.flatMap((c) => c.dec.msgs);
    const lpg = TK.core.pairing(labMsgs, (ip) => ip, (p) => (p === "PFCP" ? "N4" : p), Math.max(...lc.map((c) => c.to)));
    const lPair = lpg.pairs.filter((p) => p.proto === sig.proto).sort((a, b) => b.n - a.n)[0] || null;
    const labFrom = lc[0].from, labTo = Math.max(...lc.map((c) => c.to));
    let bounds = [];
    const ps = runLog.filter((r) => r.ev === "phase start" && PHASES.includes(r.phase));
    if (ps.length) PHASES.forEach((p) => { const r = ps.find((x) => x.phase === p); if (r) bounds.push({ p, t: r.t }); });
    else if (lpg.runs.length) { const r0 = lpg.runs[0]; bounds = [{ p: "baseline", t: labFrom }, { p: "fault", t: r0.first - 1000 }, { p: "fix", t: Number.isFinite(r0.next) ? r0.next - 1000 : labTo }]; res.requests.push({ what: "Lab run log", why: "phases were inferred from the capture; the rollback cannot be told apart without the log" }); }
    else bounds = [{ p: "baseline", t: labFrom }];
    bounds.sort((a, b) => a.t - b.t); bounds.forEach((b, i) => (b.end = i + 1 < bounds.length ? bounds[i + 1].t : (runLog.find((r) => r.ev === "end") || {}).t || labTo));
    const actions = runLog.filter((r) => r.ev === "action");
    const attempts = runLog.filter((r) => r.ev === "attempt");
    // a session counts as established when its PFCP session was accepted within 5 s of the attempt
    const accepted = lpg.reqs.filter((q) => isSess(q.name) && q.ans && (q.cause === undefined || q.cause === 1)).map((q) => q.ans.t).sort((a, b) => a - b);
    const used = new Set(); attempts.forEach((a) => { const k = accepted.findIndex((t, i) => !used.has(i) && t >= a.t && t - a.t <= 5000); a.ok = k >= 0; if (k >= 0) { used.add(k); a.at = accepted[k]; } });
    const sessByTime = !attempts.length ? lpg.reqs.filter((q) => isSess(q.name)) : null;
    const hbs = lpg.reqs.filter((q) => isHb(q.name) && lPair && q.from === lPair.fromIp && q.to === lPair.toIp);
    const assoc = lpg.reqs.filter((q) => /association setup/i.test(q.name));
    res.phases = bounds.map((b) => {
      const inW = (t) => t >= b.t && t < b.end;
      const at = attempts.length ? attempts.filter((a) => inW(a.t)) : sessByTime.filter((q) => inW(q.t)).map((q) => ({ t: q.t, ok: !!q.ans }));
      const hb = hbs.filter((q) => inW(q.t));
      const runs = lpg.runs.filter((r) => r.first >= b.t && r.first < b.end);
      return { p: b.p, from: b.t, to: b.end, att: at.length, ok: at.filter((a) => a.ok).length, hb: hb.length, hbOk: hb.filter((q) => q.ans).length, runs, at, action: (actions.find((a) => a.phase === b.p) || {}).detail || "" };
    });
    const P = (p) => res.phases.find((x) => x.p === p);
    const succ = (ph) => pct(ph.ok, ph.att);
    // judge
    const checks = []; let stop = false;
    const bl = P("baseline");
    if (bl) { const ok = bl.att > 0 && succ(bl) >= floor && bl.hbOk === bl.hb; checks.push({ t: "Baseline captured", s2: `${bl.ok} of ${bl.att} sessions established (${TK.fmt(succ(bl), 1)} %), ${bl.hbOk} of ${bl.hb} heartbeats answered`, s: ok ? "pass" : "fail" }); if (!ok) stop = true; }
    else { checks.push({ t: "Baseline captured", s2: "no baseline phase in the run", s: "fail" }); stop = true; }
    const fl = P("fault");
    let reproduced = false;
    if (!stop && fl) {
      const run = fl.runs.find((r) => r.pair.proto === sig.proto);
      const lostNames = run ? Object.keys(run.names) : [];
      const same = run && Object.keys(sig.names).some((n) => lostNames.includes(n) || (isHb(n) && lostNames.some(isHb)));
      const sessFail = fl.att > 0 && succ(fl) < floor;
      reproduced = !!(same && sessFail);
      const firstFail = (fl.at.find((a) => !a.ok) || {}).t;
      const ord = run && Number.isFinite(firstFail) ? (run.first <= firstFail ? "heartbeats lost first, then sessions failed" : "sessions failed before heartbeats were lost") : "";
      res.labRun = run || null; res.labOrder = ord;
      checks.push({ t: "Fault reproduced", s2: reproduced ? `${Object.entries(run.names).map(([k, v]) => `${v} ${k}${v > 1 ? "s" : ""}`).join(", ")} unanswered; ${fl.att - fl.ok} of ${fl.att} sessions failed${ord ? "; " + ord : ""}` : run ? `requests lost but sessions held (${TK.fmt(succ(fl), 1)} %): not the incident` : "no requests went unanswered: the fault did not reproduce", s: reproduced ? "pass" : "fail" });
      if (!reproduced) stop = true;
    } else if (!stop) { checks.push({ t: "Fault reproduced", s2: "no fault phase in the run", s: "fail" }); stop = true; }
    const fx = P("fix");
    if (!stop && fx) {
      const firstOk = fx.at.find((a) => a.ok), firstHb = hbs.find((q) => q.t >= fx.from && q.ans), aset = assoc.find((q) => q.t >= fx.from && q.ans && (q.cause === undefined || q.cause === 1));
      const rec = firstOk ? (firstOk.at || firstOk.t) - fx.from : NaN;
      const after = fx.at.filter((a) => firstOk && a.t >= firstOk.t);
      const okFix = !!firstOk && pct(after.filter((a) => a.ok).length, after.length) >= floor && !fx.runs.some((r) => r.first > (firstOk ? firstOk.t : fx.from));
      checks.push({ t: "Fix applied", s2: `${fix.id}${aset ? `; association re-established ${dur(aset.ans.t - fx.from)} after` : ""}${firstHb ? `; heartbeats answered from ${hms(firstHb.ans.t)}` : ""}`, s: firstHb || firstOk ? "pass" : "fail" });
      checks.push({ t: "Recovery measured", s2: Number.isFinite(rec) ? `first session established ${dur(rec)} after the fix (target ${target} s); ${after.filter((a) => a.ok).length} of ${after.length} after that` : "no session established after the fix", s: okFix && rec <= target * SEC ? "pass" : "fail" });
      res.recovery = rec; res.assocAt = aset ? aset.ans.t : NaN; res.fixHb = firstHb ? firstHb.ans.t : NaN;
      if (!(okFix && rec <= target * SEC)) stop = true;
    } else if (!stop) { checks.push({ t: "Fix applied", s2: "no fix phase in the run", s: "fail" }); stop = true; }
    const rb = P("rollback");
    if (!stop && rb) { const ok = rb.att > 0 && succ(rb) >= floor && !rb.runs.length; checks.push({ t: "Rollback rehearsed", s2: `${rb.action || "rollback applied"}; ${rb.ok} of ${rb.att} sessions established, ${rb.hbOk} of ${rb.hb} heartbeats answered`, s: ok ? "pass" : "fail" }); res.rollbackOk = ok; }
    else if (!stop) { checks.push({ t: "Rollback rehearsed", s2: "not in this run", s: "warn" }); res.rollbackOk = null; }
    checks.push({ t: "Vendor-specific behaviour", s2: "a lab cannot show it: confirm with the vendor", s: "info", lab: "ASK" });
    res.checks = checks; res.reproduced = reproduced;
    const fails = checks.filter((c) => c.s === "fail");
    res.verdict = fails.length ? { go: false, t: { "Baseline captured": "No proof: the lab was not healthy before the fault", "Fault reproduced": "No proof: the fault did not reproduce", "Fix applied": "No-go: the fix was not shown to work", "Recovery measured": Number.isFinite(res.recovery) && res.recovery > target * SEC ? "No-go: recovery took too long" : "No-go: the fix did not hold in the lab", "Rollback rehearsed": "No-go: the fix works, the rollback does not" }[fails[0].t], d: fails.map((c) => `${c.t}: ${c.s2}`).join("; ") } : res.rollbackOk === null ? { go: false, cond: true, t: "Fix proven in the lab, rollback still to rehearse", d: "Rehearse the rollback before the change window." } : { go: true, t: "Fix proven in the lab", d: `ready for the change window once ${res.vendor.length} points are confirmed with the vendor` };
    ctx.step(3, reproduced ? "ok" : "bad", reproduced ? `${res.labOrder || "fault reproduced"}` : "not reproduced: the rehearsal stops here");
    ctx.step(4, fx && !stop ? "ok" : reproduced ? "bad" : "warn", fx && reproduced ? checks.find((c) => c.t === "Fix applied").s2 : "not judged");
    ctx.step(5, Number.isFinite(res.recovery) ? (res.recovery <= target * SEC ? "ok" : "bad") : "warn", Number.isFinite(res.recovery) ? `${dur(res.recovery)} to the first established session (target ${target} s)` : "not measured");
    // ladder around the fix: the moment the association returns
    if (fx && reproduced) {
      const lane = (ip) => (lPair && ip === lPair.fromIp ? "smf" : "upf");
      const win = labMsgs.filter((m) => m.proto === sig.proto && m.t >= fx.from - 25 * SEC && m.t <= fx.from + 15 * SEC).sort((a, b) => a.t - b.t).slice(0, 14);
      res.ladder = { lanes: [{ id: "smf", label: `${sig.from.replace(/-\d+$/, "")} (lab)` }, { id: "rule", label: "Rule (lab)" }, { id: "upf", label: `${sig.to.replace(/-\d+$/, "")} (lab)` }], rows: win.map((m) => { const q = lpg.reqs.find((x) => x.m === m); const lost = q && !q.ans; return { from: lane(m.src), to: lost ? "rule" : lane(m.dst), label: m.name, sub: lost ? "dropped: no answer" : m.cause === 1 ? "accepted" : "", t: hms(m.t), fail: lost }; }) };
      const at = res.ladder.rows.findIndex((r) => r.t >= hms(fx.from));
      res.ladder.rows.splice(at < 0 ? res.ladder.rows.length : at, 0, { from: "rule", to: "rule", label: "Fix applied", sub: fix.id, t: hms(fx.from), color: "var(--green)" });
    }
    res.lPair = lPair; res.lpg = { pairs: lpg.pairs, runs: lpg.runs.length };
    return res;
  }

  /* ---------- visuals ---------- */
  // text on up to two lines of at most `max` pixels
  function lines(t, max) { const out = [""]; for (const wd of String(t).split(" ")) { const k = out.length - 1, a = out[k] ? `${out[k]} ${wd}` : wd; if (out[k] && TK.viz.tw(a, 12) > max) out.push(wd); else out[k] = a; } return out.length > 2 ? [out[0], TK.viz.fit(out.slice(1).join(" "), 12, false, max)] : out; }
  function checkSvg(res) {
    const w = 760, rh = 72, T = 54, n = res.checks.length, h = T + n * rh + 74;
    let s = `<text x="0" y="22" class="vt">${TK.esc(TK.viz.clip(`${res.sig.proto} ${res.sig.kind === "loss" ? "lost" : "rejected"} between ${res.sig.from} and ${res.sig.to}`, 70))}</text><text x="0" y="42" class="vs">${TK.esc(TK.viz.clip(`${res.fix.id}, ${res.planned ? "planned and not run yet" : "judged on the lab capture"}`, 100))}</text>`;
    res.checks.forEach((c, i) => {
      const y = T + i * rh; const col = c.s === "pass" ? "var(--green)" : c.s === "fail" ? "var(--red)" : c.s === "info" ? "var(--blue)" : "var(--amber)";
      s += `<rect x="0" y="${y}" width="${w}" height="${rh - 8}" rx="12" fill="var(--surface)" stroke="var(--line)"/><circle cx="30" cy="${y + 32}" r="15" fill="${col}"/>`;
      s += c.s === "pass" ? `<path d="M22,${y + 32} l6,6 l11,-12" fill="none" stroke="#fff" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>` : c.s === "fail" ? `<path d="M24,${y + 26} l12,12 M36,${y + 26} l-12,12" stroke="#fff" stroke-width="3.2" stroke-linecap="round"/>` : c.s === "info" ? `<text x="30" y="${y + 38}" text-anchor="middle" class="vb">?</text>` : `<circle cx="30" cy="${y + 32}" r="5" fill="var(--surface)"/>`;
      const ls = lines(c.s2, w - 58 - 76), dy = ls.length > 1 ? 0 : 7; s += `<text x="58" y="${y + 21 + dy}" class="vl">${TK.esc(c.t)}</text>${ls.map((x, k) => `<text x="58" y="${y + 38 + dy + k * 16}" class="vs">${TK.esc(x)}</text>`).join("")}`;
      s += `<text x="${w - 14}" y="${y + 36}" text-anchor="end" class="vtag" fill="${col}">${c.lab || (c.s === "plan" ? "TO RUN" : c.s.toUpperCase())}</text>`;
    });
    const vy = T + n * rh + 4, vc = res.verdict.go ? "var(--green)" : res.verdict.cond ? "var(--amber)" : res.planned ? "var(--navy)" : "var(--red)";
    s += `<rect x="0" y="${vy}" width="${w}" height="56" rx="12" fill="${vc}"/><text x="${w / 2}" y="${vy + 25}" text-anchor="middle" class="vbig">${TK.esc(res.verdict.t)}</text><text x="${w / 2}" y="${vy + 44}" text-anchor="middle" class="vs" fill="var(--surface)">${TK.esc(TK.viz.clip(res.verdict.d, 110))}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function chartSvg(res) {
    if (res.planned || !res.phases.length) return "";
    const w = 760, h = 320, L = 46, R = 12, T = 34, B = 70;
    const t0 = res.phases[0].from, t1 = res.phases[res.phases.length - 1].to, X = (t) => L + ((w - L - R) * (t - t0)) / (t1 - t0);
    const bin = 30 * SEC; const bins = []; for (let t = t0; t < t1; t += bin) bins.push({ t, att: 0, ok: 0 });
    res.phases.forEach((p) => p.at.forEach((a) => { const b = bins[Math.floor((a.t - t0) / bin)]; if (b) { b.att++; if (a.ok) b.ok++; } }));
    const Y = (v) => T + (h - T - B) * (1 - v / 100);
    let s = "";
    res.phases.forEach((p) => { const c = (PH[p.p] || {}).c || "var(--muted)"; s += `<rect x="${X(p.from)}" y="${T}" width="${X(p.to) - X(p.from)}" height="${h - T - B}" fill="${c}" opacity="0.08"/><text x="${(X(p.from) + X(p.to)) / 2}" y="${T - 10}" text-anchor="middle" class="vl" fill="${c}">${(PH[p.p] || { t: p.p }).t} · ${TK.fmt(pct(p.ok, p.att), 0)} %</text>`; });
    [0, 50, 100].forEach((v) => (s += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" class="vs">${v}</text>`));
    s += `<line x1="${L}" x2="${w - R}" y1="${Y(res.floor)}" y2="${Y(res.floor)}" stroke="var(--amber)" stroke-dasharray="6 4"/>`;
    const bw = (w - L - R) / bins.length;
    bins.forEach((b) => { if (!b.att) return; const v = pct(b.ok, b.att); s += `<rect x="${X(b.t) + 1}" y="${Y(v)}" width="${Math.max(1, bw - 2)}" height="${Y(0) - Y(v) + 0.01}" rx="2" fill="${v >= res.floor ? "var(--teal)" : "var(--red)"}"/>`; if (v === 0) s += `<rect x="${X(b.t) + 1}" y="${Y(0) - 3}" width="${Math.max(1, bw - 2)}" height="3" fill="var(--red)"/>`; });
    for (let t = Math.ceil(t0 / (5 * MIN)) * 5 * MIN; t <= t1; t += 5 * MIN) { const x = X(t); s += `<text x="${x}" y="${h - B + 18}" text-anchor="${x > w - R - 20 ? "end" : x < L + 20 ? "start" : "middle"}" class="vs">${TK.fmtTime(t, { timeOnly: true })}</text>`; }
    if (Number.isFinite(res.recovery)) { const fx = res.phases.find((p) => p.p === "fix"); const xr = X(fx.from + res.recovery); s += `<path d="M${X(fx.from)},${h - B + 30} L${Math.max(xr, X(fx.from) + 3)},${h - B + 30}" stroke="var(--green)" stroke-width="4"/><text x="${Math.max(xr, X(fx.from) + 3) + 6}" y="${h - B + 34}" class="vs" fill="var(--green)">recovery ${dur(res.recovery)} after the fix</text>`; }
    s += `<text x="${L}" y="${h - 4}" class="vs">${TK.esc(`Share of session attempts that succeeded, per 30 s, in %. Dashed: the floor of ${res.floor} %. Times in UTC.`)}</text>`;
    return TK.viz.svg(w, h, s);
  }

  function render(res, el) {
    const fixC = res.checks.find((c) => c.t === "Recovery measured");
    el.append(TK.ui.tiles([
      { k: "Verdict", v: res.verdict.go ? "Go" : res.planned ? "Planned" : res.verdict.cond ? "Conditional" : "No-go", d: res.verdict.t, state: res.verdict.go ? "good" : res.planned || res.verdict.cond ? "warn" : "bad" },
      { k: "Fault reproduced", v: res.planned ? "–" : res.reproduced ? "Yes" : "No", d: res.planned ? "lab run not loaded yet" : res.reproduced ? res.labOrder || "same signature as the incident" : "the rehearsal stops here", state: res.planned ? "none" : res.reproduced ? "good" : "bad" },
      { k: "Recovery", v: Number.isFinite(res.recovery) ? dur(res.recovery) : "–", d: fixC && fixC.s !== "plan" ? `from the fix to the first session, target ${res.target} s` : `target ${res.target} s`, state: Number.isFinite(res.recovery) ? (res.recovery <= res.target * SEC ? "good" : "bad") : "none" },
      { k: "To confirm", v: String(res.vendor.length), d: "points with the vendor", state: "warn" },
    ]));
    const cs = checkSvg(res); el.appendChild(TK.ui.card("Rehearsal result", cs, { svg: cs, png: "Rehearsal_Result", src: res.planned ? "plan" : "judged on the lab capture" }));
    const ch = chartSvg(res); if (ch) el.appendChild(TK.ui.card("Before and after", ch, { svg: ch, png: "Before_After_Chart", src: "session success through the rehearsal" }));
    el.appendChild(TK.ui.card("Incident signature against the lab", TK.ui.table(["", "Incident", "Lab fault phase"], [
      ["Requests lost", res.sigTxt, res.labRun ? `${res.labRun.pair.proto} from ${res.labRun.pair.from} to ${res.labRun.pair.to}: ${Object.entries(res.labRun.names).map(([k, v]) => `${v} ${k}${v > 1 ? "s" : ""}`).join(", ")}` : res.planned ? "to run" : "none"],
      ["Order", res.sig.order || "–", res.labOrder || (res.planned ? "to run" : "–")],
      ["Where", `${res.sig.from} to ${res.sig.to} on ${res.sig.iface || res.sig.proto}, production`, res.lPair ? `${res.lPair.from} to ${res.lPair.to}, lab addresses` : "–"],
    ]), { note: "The lab shows how the protocol behaves. The points at the end depend on the vendor's release." }));
    if (res.ladder) { const ld = TK.viz.ladder(res.ladder.lanes, res.ladder.rows); el.appendChild(TK.ui.card("The fix, message by message", ld, { svg: ld, png: "Fix_Ladder", src: "lab capture around the fix" })); }
    if (res.phases.length) el.appendChild(TK.ui.card("Phases", TK.ui.table(["Phase", "Window (UTC)", "Action", "Sessions", "Heartbeats answered", "Result"], res.phases.map((p) => [(PH[p.p] || { t: p.p }).t, `${hms(p.from)} to ${hms(p.to)}`, p.action || "–", `${p.ok} of ${p.att} (${TK.fmt(pct(p.ok, p.att), 0)}\u00a0%)`, `${p.hbOk} of ${p.hb}`, TK.ui.pill(p.p === "fault" ? (res.reproduced ? "reproduced" : "not reproduced") : pct(p.ok, p.att) >= res.floor ? "held" : "below the floor", p.p === "fault" ? (res.reproduced ? "green" : "red") : pct(p.ok, p.att) >= res.floor ? "green" : "red")]))));
    el.appendChild(TK.ui.findings(res.vendor.map((v) => ({ t: v.k, x: `${v.node}, ${v.rel}: ${v.status}${v.why ? `; ${v.why}` : ""}`, ref: "question for the vendor", tone: "amber" })).concat(res.requests.map((r) => ({ t: `Requested: ${r.what}`, x: r.why, tone: "red" })))));
  }

  /* ---------- deliverables ---------- */
  function runbook(res) {
    const s = res.sig, lp = res.lPair;
    const smf = lp ? lp.fromIp : "", upf = lp ? lp.toIp : "";
    const PT = { PFCP: ["udp", 8805], GTPv2: ["udp", 2123], Diameter: ["tcp", 3868] }[s.proto] || ["udp", 8805];
    return [`# Rehearsal runbook: ${res.fix.id}`, "", `Written ${TK.fmtTime(Date.now())}`, "",
      "## What is rehearsed", `- Incident signature: ${res.sigTxt}${s.order ? ` (${s.order})` : ""}.`, `- Fix: ${res.fix.title}`, res.fix.rollback ? `- Rollback (quoted from ${res.fix.file}): ${res.fix.rollback}` : "- Rollback: the change request has none. Add it before the change window.", "",
      "## Lab", "- An open-source 5G core with simulated phones and radio (for example Open5GS with UERANSIM), started and registered per its own documentation.", "- The lab reproduces protocol behaviour only; vendor-specific behaviour is confirmed in the vendor's documentation (list below).", "",
      "## Capture, for the whole run (on the lab host)", "```", `tcpdump -i any -w lab_rehearsal_run.pcap '${PT[0]} port ${PT[1]}'`, "```", "Add `or sctp port 38412` to keep N2 as well.", "",
      "## Phases, 5 minutes each", "1. Baseline: pre-change state. One session attempt every 10 s.", `2. Fault: apply the original change in the lab so that ${s.proto} between the lab ${s.from.replace(/-\d+$/, "")} and ${s.to.replace(/-\d+$/, "")} stops, as in the incident.`, `3. Fix: apply the corrected change (${res.fix.id}).`, "4. Rollback: apply the rollback of the corrected change.", "",
      `## Fault injection on a Docker lab host (${s.proto})`, "```", `A_LAB=${smf || `address of the lab ${s.from.replace(/-\d+$/, "")}`}`, `B_LAB=${upf || `address of the lab ${s.to.replace(/-\d+$/, "")}`}`, `iptables -I DOCKER-USER -s $A_LAB -d $B_LAB -p ${PT[0]} --dport ${PT[1]} -j DROP`, `iptables -I DOCKER-USER -s $B_LAB -d $A_LAB -p ${PT[0]} --dport ${PT[1]} -j DROP`, "# fix: remove both rules", `iptables -D DOCKER-USER -s $A_LAB -d $B_LAB -p ${PT[0]} --dport ${PT[1]} -j DROP`, `iptables -D DOCKER-USER -s $B_LAB -d $A_LAB -p ${PT[0]} --dport ${PT[1]} -j DROP`, "```",
      "Within two heartbeat intervals the heartbeats must go unanswered in the capture. If they do not, the injection did not take effect in this lab: stop, and record that the fault was not reproduced.", "",
      "## Run log (CSV, UTC)", "Columns `utc,phase,event,detail`: a `phase start` row at each phase, an `attempt` row for each session attempt, an `action` row for each change applied, and `end` when the capture stops.", "",
      "## Pass criteria", `- Baseline: at least ${res.floor} % of sessions established and every heartbeat answered.`, "- Fault: the same requests go unanswered as in the incident, and sessions fail.", `- Fix: the first session established within ${res.target} s, then at least ${res.floor} % of sessions.`, `- Rollback: at least ${res.floor} % of sessions and no lost requests.`, "",
      "## Vendor confirmation, outside the lab", ...res.vendor.map((v) => `- ${v.k} (${v.node}, ${v.rel}).`), ""].join("\n");
  }
  const logTemplate = () => "utc,phase,event,detail\n2026-10-12 09:00:00,baseline,phase start,\n2026-10-12 09:00:06,baseline,attempt,ue-01\n2026-10-12 09:05:00,fault,phase start,\n2026-10-12 09:05:00,fault,action,original change applied in the lab\n";
  function proofDoc(res) {
    const ch = chartSvg(res);
    return { title: `Lab rehearsal of ${res.fix.id}`, subtitle: res.verdict.t, meta: TK.reportMeta(TK.S.ctx, [["Fix", res.fix.id], ["Incident signature", res.sigTxt], ["Lab", res.planned ? "not run yet" : res.lc.map((c) => c.f.name).join(", ")]]), blocks: [
      { callout: { text: `Vendor confirmation still needed before the change window: ${res.vendor.map((v) => `${v.k} (${v.node}, ${v.rel})`).join("; ")}.`, tone: "amber" } },
      { h: "Verdict" }, { callout: { text: `${res.verdict.t}. ${res.verdict.d}`, tone: res.verdict.go ? "green" : res.verdict.cond || res.planned ? "amber" : "red" } },
      { svg: checkSvg(res), caption: "Each phase judged on the lab capture against the incident signature" },
      ch ? { svg: ch, caption: "Sessions established per 30 s through the rehearsal" } : { p: "The lab run is not supplied yet: the runbook is in the pack." },
      { h: "Phases" }, res.phases.length ? { table: { headers: ["Phase", "Window (UTC)", "Action", "Sessions", "Heartbeats answered"], rows: res.phases.map((p) => [(PH[p.p] || { t: p.p }).t, `${hms(p.from)} to ${hms(p.to)}`, p.action || "–", `${p.ok} of ${p.att}`, `${p.hbOk} of ${p.hb}`]) } } : { p: "Not run yet." },
      { h: "Incident signature" }, { p: `${res.sigTxt}${res.sig.order ? `; ${res.sig.order}` : ""}. Source: ${res.ic.map((c) => c.f.name).join(", ")}.` },
      { h: "Scope of the proof" }, { p: "The lab shows the protocol behaviour of the fault and of the fix. It does not show how a vendor's release behaves. Confirm those points in the vendor's documentation before the window." },
      res.requests.length ? { h: "Requested" } : { p: "" }, res.requests.length ? { bullets: res.requests.map((r) => `${r.what}: ${r.why}`) } : { p: "" },
    ].filter((b) => b.p !== "") };
  }
  const sha = async (u8) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", u8))).map((b) => b.toString(16).padStart(2, "0")).join("");
  async function proofPack(res) {
    const files = [{ name: "Proof_Report.pdf", data: await TK.makeDoc(proofDoc(res), "pdf") }];
    if (!res.planned) {
      const pk = res.lc.flatMap((c) => c.cap.packets);
      for (const p of res.phases) { const sel = pk.filter((x) => x.t >= p.from && x.t < p.to); if (sel.length) files.push({ name: `captures/${PHASES.indexOf(p.p) + 1}_${p.p}.pcap`, data: TK.pcap.write(sel.map((x) => TK.pcap.maskPacket(x).pkt), res.lc[0].cap.link) }); }
      const ch = chartSvg(res); if (ch) files.push({ name: "Before_After_Chart.png", data: (await TK.svgRaster(ch, "png", 2)).bytes });
      files.push({ name: "run_log.csv", data: TK.csv.stringify(["utc", "phase", "event", "detail", "session_established"], res.runLog.map((r) => [TK.fmtTime(r.t, { sec: true }), r.phase, r.ev, r.detail, r.ev === "attempt" ? (r.ok ? "yes" : "no") : ""])) });
    }
    files.push({ name: "incident_signature.csv", data: TK.csv.stringify(["protocol", "from", "to", "message", "unanswered"], Object.entries(res.sig.names).map(([k, v]) => [res.sig.proto, res.sig.from, res.sig.to, k, v])) });
    files.push({ name: "Rehearsal_Runbook.md", data: runbook(res) }, { name: "run_log_template.csv", data: logTemplate() });
    const man = []; for (const f of files) { const u8 = typeof f.data === "string" ? TK.utf8(f.data) : f.data; man.push([f.name, u8.length, await sha(u8)]); }
    files.push({ name: "MANIFEST.csv", data: TK.csv.stringify(["file", "bytes", "sha256"], man) });
    files.push({ name: "README.txt", data: `Lab rehearsal proof pack for ${res.fix.id}\r\n${res.verdict.t}\r\nGenerated ${TK.fmtTime(Date.now())}. All times UTC. Identities masked in every capture.\r\nVendor items to confirm are on the first page of Proof_Report.pdf.\r\n` });
    return TK.zip.write(files);
  }
  function rollbackDoc(res) {
    const rb = res.phases.find((p) => p.p === "rollback");
    return { title: `Rehearsed rollback of ${res.fix.id}`, subtitle: res.fix.title, meta: TK.reportMeta(TK.S.ctx, [["Fix", res.fix.id], ["Rehearsed", rb ? `${TK.fmtTime(rb.from, { sec: true })} in the lab` : "not yet"]]), blocks: [
      { h: "Rollback steps" }, res.fix.rollback ? { p: `Quoted from ${res.fix.file}: “${res.fix.rollback}”` } : { callout: { text: "The change request has no rollback. Add the documented rollback before the change window.", tone: "red" } },
      { h: "Rehearsal result" }, rb ? { kv: [["Applied", `${TK.fmtTime(rb.from, { sec: true })} · ${rb.action || "rollback"}`], ["Sessions after", `${rb.ok} of ${rb.att} established (${TK.fmt(pct(rb.ok, rb.att), 1)} %)`], ["Heartbeats", `${rb.hbOk} of ${rb.hb} answered`], ["Lost requests", rb.runs.length ? `${rb.runs.length} run(s)` : "none"], ["Result", res.rollbackOk ? "service held through the rollback" : "service did not hold: do not rely on this rollback"]] } : { callout: { text: "The rollback has not been rehearsed in this run.", tone: "amber" } },
      { h: "Triggers" }, { bullets: [`${res.sig.proto} heartbeats unanswered on any peer for two intervals after the change`, `Session success more than the gate below baseline in the first interval`, "A new critical or major alarm on the nodes of the change or their peers", "Less time left in the window than the rollback needs"] },
      { h: "Verification after a rollback" }, { bullets: [res.fix.verification ? `Quoted: ${res.fix.verification}` : `${res.sig.proto} heartbeats answered on every peer; session success at baseline`, "T+30 min, T+24 h and T+7 d checks as in the change"] },
      { h: "Decision" }, { p: "The change owner decides on the rollback when one of the triggers is met." },
    ] };
  }

  TK.tool({
    code: "CO-18", name: "Lab Rehearsal", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Checks in a lab, before the change window, that a fix cures the fault seen in your incident capture, how fast service returns, and that the rollback works.",
    intro: "Load the incident capture and the fix. You get a runbook for an open-source 5G lab with four phases: baseline, fault, fix and rollback. Load the lab capture and its log afterwards, and each phase is judged against the incident.",
    /* page text */
    who: "For core engineers who must show that a corrected change is safe before it goes live again.",
    seo: "Rehearse a core network fix in an open-source 5G lab: the incident fault, the fix, the recovery time and the rollback, each judged on the capture.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["You run the lab yourself. The tool writes the runbook and reads the capture afterwards.", "An open-source core shows protocol behaviour. Timers and recovery of your vendor's release are listed as points to confirm.", "A session counts as established when its PFCP request is accepted within 5 seconds of the attempt in the run log.", "Without a run log the phases are guessed from the capture and the rollback cannot be judged."],
    sources: [["3GPP TS 29.244", "https://www.3gpp.org/dynareport/29244.htm", "PFCP association, heartbeat and session messages"], ["Open5GS", "https://open5gs.org/open5gs/docs/", "open-source core named in the runbook"]],
    verdict: (r) => { const v = r.verdict, f = r.fix.id; if (r.planned) return `<b>Planned, not run yet.</b> The fault to reproduce is ${r.sigTxt}. The runbook for <b>${f}</b> is ready in the proof pack.`; const ph = (p) => r.phases.find((x) => x.p === p), a = ph("fault"), b = ph("rollback"); const bad = r.checks.filter((c) => c.s === "fail"); if (bad.length) return `<b>${v.t}</b>, so ${f} is not ready. ${v.d}.`; return `<b>${f} works in the lab.</b> The fault came back as in the incident (${a.att - a.ok} of ${a.att} sessions failed), the first session returned <b>${dur(r.recovery)}</b> after the fix, ${b ? `and ${b.ok} of ${b.att} sessions held through the rollback` : "but the rollback was not rehearsed"}. ${r.vendor.length} points are left to confirm with the vendor.`; },
    facts: (r) => { const p = (n) => r.phases.find((x) => x.p === n) || { att: 0, ok: 0, hb: 0, hbOk: 0 }; const o = { fix: r.fix.id, lost: r.sig.n || 0, path: `${r.sig.from} ${r.sig.to}`, messages: Object.entries(r.sig.names).map(([k, v]) => `${k} ${v}`).sort().join("; "), go: r.verdict.go ? 1 : 0, reproduced: r.reproduced ? 1 : 0, recovery_s: Number.isFinite(r.recovery) ? r.recovery / 1000 : -1, failed_checks: r.checks.filter((c) => c.s === "fail").map((c) => c.t).join("; ") }; PHASES.forEach((n) => { const x = p(n); o[n] = `${x.ok}/${x.att} ${x.hbOk}/${x.hb}`; }); return o; },
    /* end page text */
    inputs: [
      { id: "inc", name: "Incident captures or RCA pack", get: "Probes, or the CO-17 output", fmt: "PCAP of the failing interface, or the ZIP that the RCA pack saves", accept: ".pcap,.pcapng,.cap,.zip" },
      { id: "proc", name: "Failing procedure", get: "Ladder or ticket description", fmt: "Text, DOCX or PDF. A line such as Path: SMF-1 to UPF-2 names the nodes.", accept: ".txt,.md,.pdf,.docx,.png,.jpg", optional: true },
      { id: "fix", name: "Proposed fix", get: "Change request or MOP", fmt: "Text, DOCX or PDF with number, title, rollback and verification", accept: ".txt,.md,.docx,.pdf" },
      { id: "rel", name: "Releases involved", get: "OSS inventory", fmt: "CSV: node, vendor, release", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "lab", name: "Lab run captures and log", get: "The rehearsal, run from the runbook", fmt: "PCAP and a CSV log with utc, phase, event and detail", accept: ".pcap,.pcapng,.cap,.csv,.zip", optional: true },
      { id: "rec", name: "Recovery target", get: "Your change policy", fmt: "Seconds to the first session after the fix", field: { type: "number", value: 60, unit: "s", step: 5, min: 5, sample: true } },
      { id: "floor", name: "Session success floor", get: "Your change policy", fmt: "Share of sessions that must establish", field: { type: "number", value: 99, unit: "%", step: 0.5, min: 50, sample: true } },
    ],
    steps: ["Integrity check", "Identities masked", "Flow rebuilt", "Fault reproduced", "Fix applied", "Recovery measured"],
    miss: "Without a lab run you get the plan and the runbook, and no result is claimed. If the fault does not reproduce, the rehearsal stops there.",
    sample, run, render,
    deliver: [
      { name: "Proof_Pack", fmt: ["zip"], desc: "Report, one masked capture per phase, run log, chart, runbook and checksums.", make: async (res) => ({ filename: TK.fileName(`Proof_Pack_${res.fix.id}`, "zip"), data: await proofPack(res) }) },
      { name: "Before_After_Chart", fmt: ["png", "pdf"], desc: "Session success per 30 seconds through the four phases.", make: async (res, f) => { const svg = chartSvg(res) || checkSvg(res); if (f === "png") return { filename: TK.fileName(`Before_After_Chart_${res.fix.id}`, "png"), data: (await TK.svgRaster(svg, "png", 2)).bytes }; return { filename: TK.fileName(`Before_After_Chart_${res.fix.id}`, "pdf"), data: await TK.makeDoc({ title: `Before and after ${res.fix.id}`, subtitle: res.verdict.t, meta: TK.reportMeta(TK.S.ctx), blocks: [{ svg, caption: "Sessions established per 30 s through baseline, fault, fix and rollback" }, { svg: checkSvg(res), caption: "Rehearsal result" }] }, "pdf") }; } },
      { name: "Rehearsed_Rollback", fmt: ["pdf"], desc: "The rollback quoted from your change, its result in the lab, triggers and checks.", make: async (res, f) => ({ filename: TK.fileName(`Rehearsed_Rollback_${res.fix.id}`, f), data: await TK.makeDoc(rollbackDoc(res), f) }) },
    ],
    money: { terms: [{ id: "a", label: "Live failures avoided" }, { id: "b", label: "Outage hours added" }, { id: "c", label: "Cost per hour" }, { id: "d", label: "Windows not wasted" }, { id: "e", label: "Cost per window" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Value per change", note: "All five figures are yours." },
    tech: ["Rehearse a corrected firewall or routing change after an outage on N4.", "Attach a proof to the change request: captures per phase, chart and checksums.", "Find out that a rollback does not restore service while it is still only a lab."],
  });
})();
