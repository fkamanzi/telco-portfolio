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
/* CO-16 MOP Builder */
(function () {
  function sample() {
    const cr = `Change request CHG-2026-0412
Title: SMF software upgrade, pool B
Nodes: SMF-3, SMF-4
From release: B-22.4
To release: B-23.1
Window: Saturday 2026-10-17 01:00 to 04:00 UTC
Reason: vendor fix for PFCP association handling after UPF restarts
Risk: medium · pool B carries about half of the data sessions
Requested by: Core operations`;
    const proc = `<!doctype html><html><head><title>SMF software upgrade procedure</title></head><body>
<h1>SMF software upgrade procedure</h1><p>Vendor B · Release B-23.1 · sample document, illustrative wording</p>
<h2>Prerequisites</h2><ul><li>The target node is drained: no active PDU sessions and new sessions steered to the other pool members.</li><li>A configuration backup of the target node is taken and stored off the node.</li><li>The software package for release B-23.1 is loaded on the element manager and its checksum verified.</li></ul>
<h2>Procedure</h2><ol><li>Confirm the node is drained of sessions in the element manager.</li><li>Take a configuration backup through the element manager and record its identifier.</li><li>Load the software package B-23.1 to the node through the element manager.</li><li>Activate the new software and wait until the node reports ready.</li><li>Verify that the PFCP associations to all UPFs are up.</li><li>Re-enable the node in the pool and confirm new sessions are accepted.</li></ol>
<h2>Verification</h2><ul><li>PDU session establishments are accepted on the node.</li><li>No new critical alarms are raised on the node.</li><li>For the database migration in this release, see the release notes.</li></ul>
</body></html>`;
    return {
      cr: [{ name: "CHG-2026-0412.txt", data: cr }],
      nodes: [{ name: "core_nodes_releases.csv", data: "node,type,pool,release\nSMF-1,SMF,A,B-22.4\nSMF-2,SMF,A,B-22.4\nSMF-3,SMF,B,B-22.4\nSMF-4,SMF,B,B-22.4\nUPF-3,UPF,B,C-5.1\nUPF-4,UPF,B,C-5.1" }],
      proc: [{ name: "VendorB_SMF_Upgrade_Procedure_B-23.1.html", data: proc }],
      topo: [{ name: "core_topology.csv", data: "node,depends_on\nSMF-3,UPF-3\nSMF-3,UPF-4\nSMF-3,NRF-1\nSMF-3,PCF-1\nSMF-4,UPF-3\nSMF-4,UPF-4\nSMF-4,NRF-1\nSMF-4,PCF-1" }, { name: "active_alarms.csv", data: "raised_time,managed_object,severity,alarm_name\n2026-10-10 22:14:00,SMF-4,Minor,Certificate expires in 21 days\n2026-10-11 03:40:00,UPF-4,Major,N4 heartbeat loss with one peer" }],
    };
  }

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const sessGate = o.sess > 0 ? o.sess : 95, kpiGate = o.kpi > 0 ? o.kpi : 1, wait = o.wait > 0 ? o.wait : 30;
    if (!(F.cr || []).length) ctx.fail("The change request is needed: the MOP is built around it.", [{ what: "Change request", how: "As submitted to CAB: text, DOCX or a ticket export, with the nodes, the target release and the window." }]);
    if (!(F.proc || []).length) ctx.fail("The vendor's documented procedure is needed: steps are taken only from it.", [{ what: "Vendor procedure or release notes", how: "From your vendor's documentation for that release: HTML, PDF, DOCX or text." }]);
    ctx.step(0, "run");
    // change request
    const crDoc = await TK.docs.read(F.cr[0]);
    const crText = /\.(txt|md|eml|log|csv)$/i.test(F.cr[0].name) ? F.cr[0].text() : crDoc.chunks.map((c) => c.text).join("\n");
    // fields: each value runs to the next known label, so it works on line-split and run-together text alike
    const KEYS = ["title", "summary", "nodes", "node", "network elements", "from release", "current release", "to release", "target release", "maintenance window", "window", "reason", "justification", "risk", "impact", "requested by", "owner"];
    const keyRe = new RegExp("(?:^|\\n|\\s)(" + KEYS.join("|") + ")\\s*[:=]", "gi");
    const hits = []; let mm; while ((mm = keyRe.exec(crText))) hits.push({ k: mm[1].toLowerCase(), s: mm.index + mm[0].length, b: mm.index });
    const fv = {}; hits.forEach((h, i) => { const e = i + 1 < hits.length ? hits[i + 1].b : crText.length; const v = crText.slice(h.s, e).replace(/\s+/g, " ").trim().replace(/[;,]$/, ""); if (!(h.k in fv)) fv[h.k] = v; });
    const pick = (...ks) => { for (const k of ks) if (fv[k]) return fv[k]; return ""; };
    const refM = /\b((?:CHG|CR|RFC|CRQ)[-_]?[\w-]*\d[\w-]*)/i.exec(crText);
    const cr = { ref: refM ? refM[1] : F.cr[0].name.replace(/\.[^.]+$/, ""), title: pick("title", "summary") || crDoc.title, to: (pick("to release", "target release").match(/[\w.-]+/) || [""])[0], from: (pick("from release", "current release").match(/[\w.-]+/) || [""])[0], window: pick("window", "maintenance window"), reason: pick("reason", "justification"), risk: pick("risk", "impact") };
    const field = (re) => { const m = re.exec(crText); return m ? m[1].trim() : ""; };
    const nodesInCr = TK.core.namesIn(pick("nodes", "node", "network elements") || crText.replace(/\b(CHG|CR|RFC|CRQ)[-_]?[\w-]*/gi, " "));
    if (!nodesInCr.length) ctx.fail(`${F.cr[0].name} names no node.`, [{ what: "The nodes in the change request", how: "Add a line such as: Nodes: SMF-3, SMF-4." }]);
    ctx.log(`${F.cr[0].name}: ${cr.ref} · ${cr.title} · nodes ${nodesInCr.join(", ") || "?"} · to ${cr.to || "release ?"} · window ${cr.window || "?"}`);
    ctx.step(0, "ok", `${cr.ref} · ${nodesInCr.length} node(s)`);
    // nodes and releases
    const inv = await TK.core.nodes(F.nodes);
    const affected = nodesInCr.map((n) => Object.assign({ node: n }, inv.get(n) || { release: "?" }));
    const noRel = affected.filter((a) => !a.release || a.release === "?").map((a) => a.node);
    const relMis = affected.filter((a) => cr.from && a.release && a.release !== "?" && a.release !== cr.from);
    ctx.step(1, relMis.length ? "warn" : "ok", `${affected.map((a) => `${a.node} ${a.release || "?"}`).join(", ")}${relMis.length ? ` · not on ${cr.from}: ${relMis.map((a) => a.node).join(", ")}` : ""}`);
    // procedure
    const pdocs = []; for (const f of await TK.core.expand(ctx, F.proc)) { try { pdocs.push(await TK.docs.read(f)); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); } }
    const stepRe = /procedure|steps|upgrade|activation|execution/i, count = (D) => D.chunks.filter((c) => !c.head && stepRe.test(c.section || "")).length;
    const P = pdocs.slice().sort((a, b) => count(b) - count(a))[0]; if (!P) ctx.fail("The procedure could not be read.", [{ what: "Readable procedure", how: "HTML, PDF with text, DOCX or plain text." }]);
    const docTitle = (P.chunks.find((c) => c.head) || {}).text || "";
    const sect = (re) => { const a = P.chunks.filter((c) => !c.head && c.section !== docTitle && re.test(c.section || "")); return a.length ? a : P.chunks.filter((c) => !c.head && re.test(c.section || "") && /^(\d+[.)]\s+)?[A-Z][a-z]+ /.test(c.text) && !/·/.test(c.text)); };
    const pre = sect(/prereq|preparation|before/i), steps = sect(stepRe), verify = sect(/verif|check|acceptance|post/i), backRe = /roll[ -]?back|fall[ -]?back|revert|recovery/i, back = [P].concat(pdocs.filter((d) => d !== P && (!d.release || d.release === P.release))).map((d) => d.chunks.filter((c) => !c.head && backRe.test(c.section || "")).map((c) => Object.assign({ file: d.file }, c))).find((x) => x.length) || [];
    const procRel = P.release;
    ctx.step(2, "ok", `${P.file}: release ${procRel || "?"} · ${pre.length} prerequisite(s), ${steps.length} step(s), ${verify.length} verification item(s), ${back.length ? back.length + " rollback item(s)" : "no rollback section"}`);
    ctx.step(3, steps.length ? "ok" : "bad", `${steps.length} step(s) quoted verbatim, run on ${affected.length} node(s) one at a time`);
    // topology and alarms
    let deps = [], alarms = [];
    for (const f of F.topo || []) { const tb = await f.table(); const ni = tb.idx([/^(node|function|nf|name)$/i]), di = tb.idx([/depend|shared|peer|resource/i]); const al = TK.alarm.cols(tb); if (ni >= 0 && di >= 0) tb.rows.forEach((r) => deps.push({ node: String(r[ni]).trim(), dep: String(r[di]).trim() })); else if (al.raise >= 0 && al.obj >= 0) tb.rows.forEach((r) => alarms.push({ t: TK.parseTime(r[al.raise]), obj: String(r[al.obj]), sev: al.sev >= 0 ? String(r[al.sev]) : "", name: al.name >= 0 ? String(r[al.name]) : "" })); }
    const touched = TK.uniq(deps.filter((d) => nodesInCr.includes(d.node)).map((d) => d.dep));
    const blockers = alarms.filter((a) => (nodesInCr.includes(a.obj) || touched.includes(a.obj)) && /crit|major/i.test(a.sev));
    const notes = alarms.filter((a) => (nodesInCr.includes(a.obj) || touched.includes(a.obj)) && !/crit|major/i.test(a.sev));
    ctx.step(4, "ok", `${steps.length * affected.length} gated step(s) · adjacent: ${touched.join(", ") || "none listed"}${blockers.length ? ` · ${blockers.length} alarm(s) to clear before start` : ""}`);
    // gaps -> vendor questions
    const qs = [];
    if (!back.length) qs.push({ q: `The procedure for ${procRel || "this release"} has no rollback section. What is the documented rollback from ${cr.to || "the new release"} to ${cr.from || "the current release"}, and its time limit?`, why: "Rollback cannot be written by assumption" });
    if (procRel && cr.to && procRel !== cr.to) qs.push({ q: `The procedure is for release ${procRel}; the change targets ${cr.to}. Is it valid for ${cr.to}?`, why: "Release mismatch" });
    P.chunks.filter((c) => /see (the )?(release notes|document|chapter|section)/i.test(c.text)).forEach((c) => qs.push({ q: `The procedure refers elsewhere: “${c.text}” Please provide that document for ${procRel || "the release"}.`, why: "Referenced document not supplied" }));
    relMis.forEach((a) => qs.push({ q: `${a.node} runs ${a.release}, not ${cr.from}. Is the upgrade path from ${a.release} to ${cr.to} supported?`, why: "Node release differs from the request" }));
    if (!pdocs.some((d) => /release notes/i.test(d.title + d.file))) qs.push({ q: `Release notes for ${cr.to || "the target release"}: known issues and any database or configuration migration.`, why: "Release notes not supplied" });
    ctx.step(5, qs.length ? "warn" : "ok", `${qs.length} gap(s) in the documents turned into questions for the vendor`);
    // assemble
    const order = affected.map((a) => a.node);
    const gates = []; let k = 0;
    const pre2 = [{ t: "State snapshot of every node in the change and its pool", src: "change practice" }, { t: `Active alarms on ${order.concat(touched).join(", ")} reviewed${blockers.length ? `: clear ${blockers.map((b) => `${b.obj} ${b.name}`).join("; ")} before start` : ""}`, src: "alarm export" }, { t: "KPI baseline recorded: session establishment success, active sessions, error responses, for the same hours of the last 7 days", src: "change practice" }].concat(pre.map((c) => ({ t: c.text, src: `${P.file} · ${c.section}` })));
    for (const n of order) { for (const s of steps) gates.push({ id: ++k, node: n, step: s.text, src: `${P.file} · ${s.section}`, gate: "", owner: "Change implementer" }); gates.push({ id: ++k, node: n, step: `Gate after ${n}`, gate: `Active sessions back to ${sessGate} % of the pre-change level within ${wait} min; no new critical or major alarm on ${n} or ${touched.join(", ") || "its peers"}; session establishment success within ${kpiGate} pt of baseline`, src: "your gate settings", owner: "Change verifier", isGate: true }); }
    const rollback = back.length ? back.map((c) => ({ t: c.text, src: `${c.file} · ${c.section}` })) : [];
    const triggers = [`Any gate fails and is not recovered within ${wait} minutes`, `A critical alarm on ${order.join(", ")} or ${touched.join(", ") || "its peers"} that the change caused`, `The window has less time left than the rollback needs`];
    const post = [{ t: "T+30 min", c: "symptom-free, sessions and KPIs at baseline, no new alarms" }, { t: "T+24 h", c: "KPIs stable over a full day, no displaced fault on the adjacent nodes" }, { t: "T+7 d", c: "a full weekly traffic cycle at baseline; close the change" }];
    return { cr, affected, order, P, pre: pre2, gates, rollback, triggers, post, qs, touched, blockers, notes, verify, sessGate, kpiGate, noRel, steps: steps.length, relMis: relMis.map((a) => a.node) };
  }

  function flowSvg(res) {
    const shown = res.order.length > 5 ? res.order.slice(0, 4) : res.order, more = res.order.length - shown.length;
    const stages = [{ t: "Pre-checks", d: `${res.pre.length} items`, c: "var(--navy)" }].concat(shown.map((n) => ({ t: n, d: `${res.gates.filter((g) => g.node === n && !g.isGate).length} steps + gate`, c: "var(--teal)" })), more ? [{ t: `${more} more nodes`, d: "same steps", c: "var(--teal)" }] : [], [{ t: "Post-checks", d: "30 min, 24 h, 7 days", c: "var(--green)" }]);
    const w = 960, bw = (w - (stages.length - 1) * 18) / stages.length; let s = "";
    stages.forEach((st, i) => { const x = i * (bw + 18); s += `<rect x="${x}" y="20" width="${bw}" height="74" rx="12" fill="var(--surface)" stroke="${st.c}" stroke-width="2.5"/><text x="${x + bw / 2}" y="50" text-anchor="middle" class="vl">${TK.esc(st.t)}</text><text x="${x + bw / 2}" y="72" text-anchor="middle" class="vs">${TK.esc(TK.viz.clip(st.d, Math.floor(bw / 6.5)))}</text>`; if (i) s += `<path d="M${x - 16},57 L${x - 4},57" stroke="var(--muted)" stroke-width="2.5"/><path d="M${x - 8},51 L${x - 2},57 L${x - 8},63" fill="none" stroke="var(--muted)" stroke-width="2.5"/>`; });
    s += `<rect x="0" y="116" width="${w}" height="44" rx="10" fill="${res.rollback.length ? "var(--surface)" : "var(--focus)"}" stroke="var(--red)" stroke-dasharray="6 4"/><text x="16" y="143" class="vl" fill="var(--red)">${TK.esc(res.rollback.length ? `Rollback ready before step one: ${res.rollback.length} documented step${res.rollback.length === 1 ? "" : "s"}, ${res.triggers.length} triggers` : "Rollback: not in the vendor's procedure. Ask the vendor before this change goes to the board.")}</text>`;
    return TK.viz.svg(w, 170, s);
  }
  function readiness(res) {
    const items = [{ k: "Steps from the vendor's procedure", open: "no steps found in the procedure", ok: res.gates.some((g) => !g.isGate) }, { k: "Gate after every node", open: "", ok: true }, { k: "Rollback documented", open: "rollback not documented by the vendor", ok: res.rollback.length > 0 }, { k: "Procedure release matches", open: "procedure release differs from the target", ok: !res.P.release || !res.cr.to || res.P.release === res.cr.to }, { k: "Release of every node known", open: `release not known: ${res.noRel.join(", ")}`, ok: !res.noRel.length }, { k: "No blocking alarm open", open: `blocking alarm open (${res.blockers.map((b) => b.obj).join(", ")})`, ok: !res.blockers.length }, { k: "Vendor questions answered", open: `${res.qs.length} question${res.qs.length === 1 ? "" : "s"} to the vendor not answered`, ok: !res.qs.length }];
    return items;
  }
  function readySvg(res) {
    const its = readiness(res), cw = 470, rh = 62; let s = "";
    its.forEach((x, i) => { const X = (i % 2) * (cw + 16), y = 4 + Math.floor(i / 2) * rh, c = x.ok ? "var(--green)" : "var(--red)"; s += `<rect x="${X + 1}" y="${y}" width="${cw}" height="${rh - 10}" rx="10" fill="${x.ok ? "var(--surface)" : "var(--focus)"}" stroke="${x.ok ? "var(--line)" : c}"/><circle cx="${X + 28}" cy="${y + 26}" r="12" fill="${c}"/>${x.ok ? `<path d="M${X + 22},${y + 26} l5,5 l8,-10" fill="none" stroke="var(--surface)" stroke-width="2.5"/>` : `<path d="M${X + 28},${y + 19} v8 M${X + 28},${y + 31} v2.5" stroke="var(--surface)" stroke-width="3"/>`}<text x="${X + 52}" y="${y + (x.ok ? 31 : 22)}" class="vl">${TK.esc(x.k)}</text>${x.ok ? "" : `<text x="${X + 52}" y="${y + 40}" class="vs" fill="var(--red)">${TK.esc(TK.viz.fit(x.open, 12, false, cw - 66))}</text>`}`; });
    return TK.viz.svg(960, 4 + Math.ceil(its.length / 2) * rh, s);
  }
  function render(res, el) {
    const r = readiness(res); const open = r.filter((x) => !x.ok).length;
    el.append(TK.ui.tiles([
      { k: "Nodes to change", v: String(res.order.length), d: `${res.order.slice(0, 4).join(", ")}${res.order.length > 4 ? " and more" : ""}, ${res.cr.ref}`, state: "info" },
      { k: "Steps", v: String(res.gates.filter((g) => !g.isGate).length), d: `and ${res.order.length} gate${res.order.length === 1 ? "" : "s"}, one node at a time`, state: "info" },
      { k: "Vendor questions", v: String(res.qs.length), d: res.qs.length ? "gaps in the documents" : "none", state: res.qs.length ? "warn" : "good" },
      { k: "Ready for the board", v: open ? `${r.length - open} of ${r.length}` : "Ready", d: open ? `${open} item${open === 1 ? "" : "s"} open` : "every item ready", state: open ? "warn" : "good" },
    ]));
    const fl = flowSvg(res); el.appendChild(TK.ui.card(`Order of work: ${res.cr.title}`, fl, { svg: fl, png: "MOP_Flow", src: `window ${res.cr.window || "?"}` }));
    const rs = readySvg(res); el.appendChild(TK.ui.card("What the change board will ask", rs, { svg: rs, png: "CAB_Readiness", src: "green = in place, red = open" }));
    el.appendChild(TK.ui.findings(res.qs.map((q) => ({ t: q.q, x: q.why, ref: "Vendor question", tone: "amber" })).concat(res.blockers.map((b) => ({ t: `Clear before start: ${b.obj} · ${b.name}`, x: `${b.sev}, raised ${TK.fmtTime(b.t)}`, tone: "red" })), res.noRel.length ? [{ t: `Release not known for ${res.noRel.join(", ")}`, x: "The node is in the request and not in the node list, so the upgrade path is not checked.", ref: "Add it to the node list", tone: "amber" }] : [])));
    el.appendChild(TK.ui.card("Steps and gates in order", TK.ui.table(["#", "Node", "Kind", "What to do", "Section"], res.gates.map((g) => [g.id, g.node.replace(/-/g, "\u2011"), g.isGate ? TK.ui.pill("gate", "amber") : "step", g.isGate ? g.gate : g.step, g.src.split(" · ").pop()]), { max: 30, rowClass: (rw) => (rw[2] !== "step" ? "warnrow" : "") }), { note: `Steps are quoted from ${res.P.file}.` }));
  }
  function mopDoc(res) {
    return { title: `MOP: ${res.cr.title}`, subtitle: `${res.cr.ref} · window ${res.cr.window || "to be set"}`, meta: TK.reportMeta(TK.S.ctx, [["Change", res.cr.ref], ["Nodes", res.affected.map((a) => `${a.node} (${a.release || "?"})`).join(", ")], ["Target release", res.cr.to || "?"], ["Procedure", `${res.P.file} · release ${res.P.release || "?"}`]]), blocks: [
      { callout: { text: readiness(res).every((x) => x.ok) ? "CAB-ready: every item in place." : `Not yet CAB-ready. Open: ${readiness(res).filter((x) => !x.ok).map((x) => x.open).join("; ")}.`, tone: readiness(res).every((x) => x.ok) ? "green" : "amber" } },
      { svg: flowSvg(res), caption: "Order of work" },
      { h: "1. Scope" }, { kv: [["Reason", res.cr.reason || "–"], ["Risk", res.cr.risk || "–"], ["Adjacent nodes", res.touched.join(", ") || "none listed"]] },
      { h: "2. Pre-checks" }, { bullets: res.pre.map((p) => `${p.t} (${p.src})`) },
      { h: "3. Steps, one node at a time" }, { table: { headers: ["#", "Node", "Step (quoted from the procedure)", "Gate"], rows: res.gates.map((g) => [g.id, g.node, g.isGate ? "GATE" : g.step, g.gate]) } },
      { h: "4. Rollback" }].concat(res.rollback.length ? [{ bullets: res.rollback.map((x) => `${x.t} (${x.src})`) }] : [{ callout: { text: "The vendor's procedure has no rollback for this release. It is raised as a question below.", tone: "red" } }], [{ p: "Triggers: " + res.triggers.join("; ") + "." },
      { h: "5. Post-checks" }, { table: { headers: ["When", "Check"], rows: res.post.map((p) => [p.t, p.c]) } },
      { h: "6. Vendor questions" }, { bullets: res.qs.map((q) => `${q.q} (${q.why})`) },
      { h: "Rule" }, { p: "Steps are quoted from the vendor's procedure. What the documents do not say is listed as a question. The change owner decides on a rollback." }]) };
  }

  TK.tool({
    code: "CO-16", name: "MOP Builder", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Turns a change request and the vendor's own procedure into a step list, one node at a time with a check after each, and lists what the documents leave open.",
    intro: "Load the change request, the vendor's procedure for the target release, and if you have them the node list, topology and open alarms. Steps are quoted from the procedure, never written here. What the documents do not say becomes a question to the vendor.",
    /* page text */
    who: "For core engineers who write methods of procedure and the board that approves them.",
    seo: "Build a method of procedure from your change request and the vendor's documented steps, with a gate after each node, rollback triggers and open questions.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}@media(min-width:1000px){body[data-layout=\"board\"] .res{row-gap:0}body[data-layout=\"board\"] .res>*{margin:0 0 16px}}",
    limits: ["It checks that the papers are complete. It cannot judge whether the procedure is right for your network.", "Steps are found under headings such as Procedure, Steps or Upgrade. A document without headings gives no steps.", "Pre-checks and the 30 minute, 24 hour and 7 day post-checks are common practice. Change them in the document to match your own rules.", "It sends no command to any node."],
    sources: ["Your vendor's documented procedure: the only source of the steps", "Your change policy: the limits used in the gates"],
    verdict: (r) => { const it = readiness(r), op = it.filter((x) => !x.ok); return `<b>${r.cr.ref}</b>: ${r.steps} step${r.steps === 1 ? "" : "s"} from the vendor's procedure on ${r.order.length} node${r.order.length === 1 ? "" : "s"}, with a gate after each. ${op.length ? `<b>Not ready for the change board</b>: ${op.map((x) => x.open).join("; ")}.` : "<b>Ready for the change board</b>: every item is in place."}`; },
    facts: (r) => ({ change: r.cr.ref, nodes: r.order.join(" "), steps: r.steps, rows: r.gates.length, first_step: r.gates[0] && !r.gates[0].isGate ? r.gates[0].step : "", pre_checks: r.pre.length, rollback_steps: r.rollback.length, questions: r.qs.length, adjacent: r.touched.slice().sort().join(" "), blocking: r.blockers.map((b) => `${b.obj}: ${b.name}`).sort().join("; "), wrong_release: r.relMis.slice().sort().join(" "), release_unknown: r.noRel.slice().sort().join(" "), open_items: readiness(r).filter((x) => !x.ok).length }),
    /* end page text */
    inputs: [
      { id: "cr", name: "Change request", get: "Your change system", fmt: "Text, DOCX or ticket export with nodes, releases, window and reason", accept: ".txt,.docx,.md,.html,.csv" },
      { id: "nodes", name: "Nodes and releases", get: "OSS inventory", fmt: "CSV: node, type, release", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "proc", name: "Vendor procedure or release notes", get: "Your vendor's documentation for that release", fmt: "HTML, PDF, DOCX or text for the target release", accept: ".html,.htm,.pdf,.docx,.txt,.md,.zip" },
      { id: "topo", name: "Topology and current alarms", get: "Inventory and OSS fault export", fmt: "Up to two CSV files: node and what it depends on; open alarms with time, object, severity, text", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "sess", name: "Session recovery gate", get: "Your change policy", fmt: "Share of the sessions from before the change that must be back", field: { type: "number", value: 95, unit: "%", step: 1, min: 50, sample: true } },
      { id: "kpi", name: "KPI gate", get: "Your change policy", fmt: "Points below baseline that stop the change", field: { type: "number", value: 1, unit: "pt", step: 0.5, min: 0.1, sample: true } },
      { id: "wait", name: "Time allowed for recovery", get: "Your change policy", fmt: "Minutes a node may take to pass its gate", field: { type: "number", value: 30, unit: "min", step: 5, min: 1, sample: true } },
    ],
    steps: ["Integrity check", "Releases matched", "Procedure located", "Steps ordered", "Gates attached", "Gaps turned into questions"],
    miss: "A procedure without a rollback, without steps, or for another release is not repaired. The gap is shown in red, listed as a question and counted against readiness.",
    sample, run, render,
    deliver: [
      { name: "MOP", fmt: ["docx", "pdf"], desc: "The method of procedure: scope, pre-checks, quoted steps, gates, rollback, post-checks and open questions.", make: async (res, f) => ({ filename: TK.fileName(`MOP_${res.cr.ref}`, f), data: await TK.makeDoc(mopDoc(res), f) }) },
      { name: "Gate_Checklist", fmt: ["xlsx"], desc: "One row per step and gate with room for initials, time and result.", make: async (res) => TK.xlsx.write([{ name: "Checklist", headers: ["#", "Node", "Step", "Gate", "Source", "Owner", "Done (initials)", "Time (UTC)", "Pass / stop"], rows: res.gates.map((g) => [g.id, g.node, g.isGate ? "GATE" : g.step, g.gate, g.src, g.owner, "", "", ""]) }, { name: "Pre-checks", headers: ["Item", "Source", "Done"], rows: res.pre.map((p) => [p.t, p.src, ""]) }, { name: "Post-checks", headers: ["When", "Check", "Result"], rows: res.post.map((p) => [p.t, p.c, ""]) }], { title: `Gate checklist ${res.cr.ref}` }) },
      { name: "Rollback_Plan", fmt: ["pdf"], desc: "The triggers and the vendor's rollback steps, or a clear note that they are missing.", make: async (res, f) => TK.makeDoc({ title: `Rollback plan ${res.cr.ref}`, subtitle: res.cr.title, meta: TK.reportMeta(TK.S.ctx), blocks: [{ h: "Triggers" }, { bullets: res.triggers }, { h: "Steps" }].concat(res.rollback.length ? [{ bullets: res.rollback.map((x) => `${x.t} (${x.src})`) }] : [{ callout: { text: "The vendor's procedure has no rollback section. The question to the vendor is in the MOP.", tone: "red" } }, { p: "Until it is answered, your files support only this much: keep the nodes that are not yet upgraded in service, keep the configuration backup from the procedure, and stop before the next node." }], [{ h: "Decision" }, { p: "The change owner decides on a rollback when a trigger is met." }]) }, f) },
    ],
    money: { terms: [{ id: "a", label: "Failed changes avoided per year" }, { id: "b", label: "Outage cost each" }, { id: "c", label: "Change windows saved" }, { id: "d", label: "Cost per window" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per year", note: "All four figures are yours." },
    tech: ["Prepare a software upgrade for the change board with every open point already named.", "Give the implementer one checklist row per step, with initials, time and pass or stop.", "See which open alarms on neighbouring nodes should be cleared before the window."],
  });
})();
