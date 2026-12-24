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
/* CO-17 RCA Pack */
(function () {
  const MIN = 60000, H = 3600000, DAY = 86400000;
  const PRE = 60 * MIN, POST = 30 * MIN, LOOKBACK = 120 * MIN, BASE = 7 * DAY;
  const REVERT = /roll(ed|ing)?[ -]?back|revert|back(ed|ing)?[ -]?out|undo|undid/i;

  /* ---------- sample: a 40-minute data-session incident, illustrative ---------- */
  function sample() {
    const G = TK.gen, pk = [];
    const IP = { SMF: "10.20.1.10", U1: "10.20.2.21", U2: "10.20.3.32" };
    const day = Date.UTC(2026, 9, 11), base = Date.UTC(2026, 9, 4);
    const lossFrom = day + 14 * H + 2 * MIN, lossTo = day + 14 * H + 42 * MIN;
    const pf = (t, a, b, type, seid, seq, ies) => pk.push(G.frame(t, a, b, G.udp(8805, 8805, G.pfcp(type, seid, seq, ies)), 17));
    const rts = G.iep(96, G.u32(3964000000)), nid = (ip) => G.iep(60, G.bytes(G.u8(0), G.ip(ip))), fseid = (s, ip) => G.iep(57, G.bytes(G.u8(2), G.u32(0), G.u32(s), G.ip(ip)));
    const lost = (t, peer) => peer === IP.U2 && t >= lossFrom && t < lossTo;
    let seq = 100, seid = 0x7100;
    const t0 = day + 13 * H + 50 * MIN;
    for (let m = 0; m < 65; m++) {
      const b = t0 + m * MIN;
      [[IP.U1, 5000, 2.4], [IP.U2, 5150, 3.1]].forEach(([u, off, rt]) => { const t = b + off, s = seq++; pf(t, IP.SMF, u, 1, null, s, [rts]); if (!lost(t, u)) pf(t + rt, u, IP.SMF, 2, null, s, [rts]); });
      [[IP.U1, 12000, 4.8], [IP.U1, 42000, 4.6], [IP.U2, 20000, 5.6], [IP.U2, 50000, 5.2]].forEach(([u, off, rt]) => { const t = b + off, s = seq++, id = seid++; pf(t, IP.SMF, u, 50, 0, s, [nid(IP.SMF), fseid(id, IP.SMF)]); if (!lost(t, u)) pf(t + rt, u, IP.SMF, 51, id, s, [nid(u), G.iep(19, G.u8(1)), fseid(id + 0x10000, u)]); });
    }
    pk.sort((a, b) => a.t - b.t);
    // local time (UTC+02:00), written without a zone as many OSS exports are
    const L = (t) => { const d = new Date(t + 120 * MIN), p = (n) => String(n).padStart(2, "0"); return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}`; };
    let seed = 11; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
    const pm = ["start_time,ne_name,dnn,pdu_sess_est_att,pdu_sess_est_succ"];
    for (const d of [base, day]) for (let i = 0; i < 12; i++) {
      const t = d + 13 * H + i * 15 * MIN, att = Math.round(1900 + 260 * Math.sin(i / 2.2) + 70 * rnd());
      const ov = d === day ? Math.max(0, Math.min(t + 15 * MIN, lossTo + 5000) - Math.max(t, lossFrom + 5000)) / (15 * MIN) : 0;
      const succ = Math.round(att * (1 - 0.004 - 0.002 * rnd()) * (1 - 0.5 * ov));
      pm.push(`${L(t)},SMF-1,internet,${att},${succ}`);
    }
    const A = (ne, skew, clr, obj, sev, name) => `${L(ne)},${L(ne + skew)},${clr ? L(clr) : ""},${obj},${sev},${name}`;
    const alarms = ["raised_time,oss_received_time,cleared_time,managed_object,severity,alarm_name",
      A(base + 14 * H + 20 * MIN + 41000, 1000, base + 14 * H + 24 * MIN + 10000, "AMF-1", "Minor", "NRF heartbeat response delayed"),
      A(base + 14 * H + 31 * MIN + 20000, 38000, base + 15 * H + 2 * MIN, "UPF-2", "Minor", "Disk usage above 80 %"),
      A(day - 2 * H + 14 * MIN, 1000, 0, "SMF-1", "Minor", "Certificate expires in 21 days"),
      A(day + 14 * H + 3 * MIN + 8000, 2000, day + 14 * H + 42 * MIN + 31000, "SMF-1", "Major", "PFCP heartbeat failure with peer UPF-2"),
      A(day + 14 * H + 3 * MIN + 12000, 38000, day + 14 * H + 41 * MIN + 59000, "UPF-2", "Major", "PFCP peer not responding"),
      A(day + 14 * H + 8 * MIN, 2000, day + 14 * H + 47 * MIN, "SMF-1", "Minor", "PDU session establishment failures above threshold"),
      A(day + 14 * H + 22 * MIN + 15000, 1000, day + 14 * H + 25 * MIN + 40000, "AMF-1", "Minor", "NRF heartbeat response delayed")].join("\n");
    const changes = ["number,short_description,configuration_item,actual_start,actual_end,state,post_change_check",
      `CHG-2026-0398,DNS record update for the IMS APN,DNS-1,${L(day + 11 * H + 10 * MIN)},${L(day + 11 * H + 25 * MIN)},Closed,nslookup from OSS`,
      `CHG-2026-0405,Firewall rule update on FW-CORE-2: N4 VLAN policy cleanup,FW-CORE-2,${L(day + 14 * H + 12000)},${L(day + 14 * H + 6 * MIN + 40000)},Closed,ping from management VLAN`,
      `CHG-2026-0405-RB,Rollback of CHG-2026-0405 on FW-CORE-2,FW-CORE-2,${L(day + 14 * H + 41 * MIN + 20000)},${L(day + 14 * H + 42 * MIN)},Closed,PFCP association state checked on SMF-1`,
      `CHG-2026-0409,AMF-1 log level change,AMF-1,${L(day + 15 * H + 30 * MIN)},${L(day + 15 * H + 35 * MIN)},Closed,`].join("\n");
    const ticket = `Incident INC-2026-1011-07
Symptom: new data sessions failing for part of the subscribers; customers report no data after switching on
First seen: 2026-10-11 16:12 (UTC+02:00)
Resolved: 2026-10-11 16:45 (UTC+02:00)
Scope: SMF-1, UPF-1, UPF-2 · DNN internet · about half of new PDU sessions failing
Services: mobile data
Reported by: NOC, from customer complaints
Actions: 16:41 (UTC+02:00) transport team rolled back CHG-2026-0405 on FW-CORE-2`;
    return {
      sym: [{ name: "INC-2026-1011-07.txt", data: ticket }],
      ev: [{ name: "oss_alarms_incident_and_baseline.csv", data: alarms }, { name: "smf_pm_15min_incident_and_baseline.csv", data: pm.join("\n") }],
      tr: [{ name: "n4_smf1_incident.pcap", data: TK.pcap.write(pk, 1) }],
      chg: [{ name: "itsm_changes_2026-10-11.csv", data: changes }],
      nodes: [{ name: "node_addresses.csv", data: `ip,node,interface,release\n${IP.SMF},SMF-1,N4,\n${IP.U1},UPF-1,N4,\n${IP.U2},UPF-2,N4,` }],
    };
  }

  /* ---------- helpers ---------- */
  const hms = (t) => TK.fmtTime(t, { sec: true, timeOnly: true });
  const ft = (t) => TK.fmtTime(t, { sec: true });
  const dur = (ms) => { if (!Number.isFinite(ms)) return "–"; const s = Math.round(Math.abs(ms) / 1000); if (s < 60) return `${s} s`; const m = Math.floor(s / 60), r = s % 60; if (m < 60) return r ? `${m} min ${r} s` : `${m} min`; const h = Math.floor(m / 60), mm = m % 60; return mm ? `${h} h ${mm} min` : `${h} h`; };
  const reEsc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const has = (txt, word) => word && new RegExp(`(^|[^A-Za-z0-9-])${reEsc(word)}([^A-Za-z0-9]|$)`, "i").test(txt);
  const STAGES = [
    { k: "RAN", re: /^(GNB|ENB|NODEB|BTS|CELL|DU|CU|RAN)/i },
    { k: "Access and mobility", re: /^(AMF|MME)/ },
    { k: "Session control", re: /^(SMF|PGW-?C|SGW-?C|GGSN)/ },
    { k: "User plane", re: /^(UPF|PGW-?U|SGW-?U|PGW|SGW)/ },
    { k: "Data network", re: /^(DN|N6|SGI|GI)\b/i },
  ];
  const stageOf = (node, inv) => { const t = TK.core.typeOf(node, inv); const i = STAGES.findIndex((s) => s.re.test(t) || s.re.test(node)); return i; };
  const ifaceOf = (proto, a, b) => {
    const ty = [a, b].map((n) => TK.core.typeOf(n));
    if (proto === "PFCP") return ty.some((x) => /SMF|UPF/.test(x)) ? "N4" : "Sx";
    if (proto === "GTPv2") return ty.some((x) => /MME/.test(x)) ? "S11" : "S5/S8";
    if (proto === "Diameter") return ty.some((x) => /HSS/.test(x)) ? "S6a" : ty.some((x) => /PCRF/.test(x)) ? "Gx" : "Diameter";
    if (proto === "SIP") return "SIP";
    return proto;
  };
  const between = (t, w) => t >= w[0] && t <= w[1];
  const noun = (def) => `${def.name.replace(/\s*success(\s*rate)?\s*$/i, "").replace(/^Signalling\s*·?\s*/i, "")} attempts`;
  const span = (a, b) => (TK.fmtTime(a, { dateOnly: true }) === TK.fmtTime(b, { dateOnly: true }) ? `${TK.fmtTime(a, { noZone: true })} to ${TK.fmtTime(b, { timeOnly: true })}` : `${TK.fmtTime(a, { noZone: true })} to ${TK.fmtTime(b, { noZone: true })}`);

  async function textOf(f) {
    if (["csv", "xlsx", "json"].includes(f.kind)) { const tb = await f.table(); const r = tb.rows[0] || []; return tb.headers.map((h, i) => `${h}: ${r[i] === undefined ? "" : r[i]}`).join("\n"); }
    if (/\.(txt|md|eml|log)$/i.test(f.name)) return f.text();
    const d = await TK.docs.read(f); return d.chunks.map((c) => c.text).join("\n");
  }
  const zoneTag = (s) => (/(UTC|GMT)\s*[+-]\d|[+-]\d{2}:?\d{2}\s*\)?\s*$|\b(UTC|GMT|Z)\b/i.test(String(s)) ? "zone in the file" : `no zone: read as ${TK.fmtOffset(TK.time.defaultOffset)} (your setting)`);

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const thr = o.thr > 0 ? o.thr : 2, recMin = o.rec > 0 ? o.rec : 10;
    if (!(F.sym || []).length) ctx.fail("The symptom with its first-seen time and timezone is needed: every window is set from it.", [{ what: "Symptom and scope", how: "The incident ticket: symptom, first seen with its timezone, resolved time, affected nodes and services." }]);
    if (!(F.ev || []).length) ctx.fail("Alarms or PM for the incident are needed: a cause is never written without evidence.", [{ what: "Alarms and PM, incident and baseline", how: "OSS alarm export and PM for the affected procedures, for the incident window and the same window seven days earlier: CSV or 3GPP XML." }]);
    ctx.step(0, "run");
    const sources = [], requests = [];

    // ticket
    const tf = F.sym[0]; const ttext = await textOf(tf);
    const fv = TK.core.fields(ttext, ["incident", "number", "symptom", "short description", "first seen", "detected", "opened", "start time", "resolved", "restored", "cleared", "end time", "scope", "affected", "services", "impact", "reported by", "actions", "work notes"]);
    const pick = (...ks) => { for (const k of ks) if (fv[k]) return fv[k]; return ""; };
    const fsRaw = pick("first seen", "detected", "opened", "start time"), rsRaw = pick("resolved", "restored", "cleared", "end time");
    const firstSeen = TK.parseTime(fsRaw), resolved = TK.parseTime(rsRaw);
    if (!Number.isFinite(firstSeen)) ctx.fail("The ticket has no readable first-seen time: the incident window is set from it.", [{ what: "First-seen time with its timezone", how: "A line such as “First seen: 2026-10-11 16:12 (UTC+02:00)”, or the ticket's opened time column." }]);
    const inc = { ref: (/\b(INC[-_]?[\w-]*\d[\w-]*)/i.exec(ttext) || [])[1] || pick("incident", "number") || tf.name.replace(/\.[^.]+$/, ""), symptom: pick("symptom", "short description") || "symptom not stated", scope: pick("scope", "affected"), services: pick("services"), impact: pick("impact"), reported: pick("reported by"), firstSeen, resolved, fsRaw, rsRaw };
    inc.nodes = TK.core.namesIn(inc.scope);
    // actions with their own times, read in the ticket's zone and date
    const tDate = (/(\d{4}-\d{2}-\d{2})/.exec(fsRaw) || [])[1], tZone = (/((?:\(?\s*(?:UTC|GMT)\s*[+-]\d{1,2}(?::?\d{2})?\s*\)?)|[+-]\d{2}:\d{2}|\bZ\b|\bUTC\b)\s*$/i.exec(fsRaw) || [])[1] || "";
    const actions = (pick("actions", "work notes") || "").split(/;\s*/).filter(Boolean).map((a) => { const m = /(\d{1,2}:\d{2}(?::\d{2})?)\s*(\((?:UTC|GMT)[^)]*\)|(?:UTC|GMT)\s*[+-]\d{1,2}(?::?\d{2})?|[+-]\d{2}:\d{2})?/.exec(a); return { text: a.trim(), t: m && tDate ? TK.parseTime(`${tDate} ${m[1]} ${m[2] || tZone}`.trim()) : NaN }; });
    const symEnd = Number.isFinite(resolved) ? resolved : firstSeen + H;
    const win = [firstSeen - PRE, symEnd + POST], bwin = [win[0] - BASE, win[1] - BASE];
    sources.push({ file: tf.name, kind: "Ticket", rows: "1 ticket", from: firstSeen, to: resolved, zone: zoneTag(fsRaw), skew: "–", inc: true, base: null });
    ctx.log(`${tf.name}: ${inc.ref} · first seen ${ft(firstSeen)}${Number.isFinite(resolved) ? ` · resolved ${ft(resolved)}` : ""} · scope ${inc.nodes.join(", ") || "not named"}`);

    // node addresses and releases
    const ipMap = new Map(); const inv = await TK.core.nodes(F.nodes || []);
    for (const f of F.nodes || []) { const tb = await f.table(); const ii = tb.idx([/^(ip|ip[ _]?address|address|host[ _]?ip)$/i, /\bip\b|address/i]), ni = tb.idx([/^(node|name|ne|nf|element|host)$/i, /node|name/i]); if (ii >= 0 && ni >= 0) tb.rows.forEach((r) => { const ip = String(r[ii]).trim(); if (ip) ipMap.set(ip, String(r[ni]).trim()); }); }
    const nameOf = (ip) => ipMap.get(ip) || ip;

    // alarms and PM
    const evFiles = await TK.core.expand(ctx, F.ev); const alarms = []; const pmFiles = [];
    for (const f of evFiles) {
      if (f.kind === "pmxml") { pmFiles.push(f); continue; }
      let tb; try { tb = await f.table(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const c = TK.alarm.cols(tb);
      const isAlarm = c.raise >= 0 && c.obj >= 0 && (c.sev >= 0 || tb.headers.some((h) => /alarm|specific[ _]?problem|probable[ _]?cause/i.test(h)));
      if (!isAlarm) { pmFiles.push(f); continue; }
      const oi = tb.idx([/^(oss|server|system)[ _]?(received[ _]?|receive[ _]?)?(time|timestamp)$/i, /oss.*time|received|server[ _]?time|\(st\)|arrival/i]);
      const ossI = oi === c.raise ? -1 : oi;
      let n = 0, bad = 0; const zs = new Set();
      tb.rows.forEach((r, k) => {
        const ne = TK.parseTime(r[c.raise]); if (!Number.isFinite(ne)) { bad++; return; }
        zs.add(zoneTag(r[c.raise]));
        const oss = ossI >= 0 ? TK.parseTime(r[ossI]) : NaN, clr = c.clear >= 0 ? TK.parseTime(r[c.clear]) : NaN;
        alarms.push({ ne, oss, clr, obj: TK.core.nodeOf(r[c.obj]), sev: c.sev >= 0 ? String(r[c.sev]).trim() : "", name: c.name >= 0 ? String(r[c.name]).trim() : "alarm", file: f.name, row: k + 2 }); n++;
      });
      sources.push({ file: f.name, kind: "Alarms", rows: `${n} alarm(s)${bad ? `, ${bad} without a time` : ""}`, from: Math.min(...alarms.filter((a) => a.file === f.name).map((a) => a.ne)), to: Math.max(...alarms.filter((a) => a.file === f.name).map((a) => a.ne)), zone: Array.from(zs).join("; "), ossCol: ossI >= 0 ? tb.headers[ossI] : "", neCol: tb.headers[c.raise] });
    }
    // clock difference NE vs OSS, per node: the same alarm stamped by both clocks
    const skew = new Map();
    for (const [node, as] of TK.groupBy(alarms.filter((a) => Number.isFinite(a.oss)), (a) => a.obj)) skew.set(node, { d: TK.median(as.map((a) => a.oss - a.ne)), n: as.length });
    alarms.forEach((a) => { const s = skew.get(a.obj); a.t = Number.isFinite(a.oss) ? a.oss : a.ne; a.tc = Number.isFinite(a.clr) ? a.clr + (s ? s.d : 0) : NaN; });
    const maxSkew = Math.max(0, ...Array.from(skew.values()).map((s) => Math.abs(s.d)));
    sources.filter((s) => s.kind === "Alarms").forEach((s) => { const as = alarms.filter((a) => a.file === s.file); s.inc = as.some((a) => between(a.t, win)); s.base = as.some((a) => between(a.t, bwin)); s.skew = s.ossCol ? Array.from(skew.entries()).filter(([n]) => as.some((a) => a.obj === n)).map(([n, v]) => `${n} ${v.d >= 0 ? "+" : "−"}${dur(v.d)}`).join(", ") : "not measurable: one clock per alarm"; });
    ctx.step(0, "ok", `${inc.ref} · ${alarms.length} alarm(s), ${pmFiles.length} PM file(s)`);

    // time to UTC
    const zoneNote = sources.map((s) => `${s.file}: ${s.zone}`);
    ctx.step(1, "ok", `windows: incident ${hms(win[0])}–${hms(win[1])} UTC, baseline ${TK.fmtTime(bwin[0], { dateOnly: true })}`);

    // PM
    let ds = null, defs = [], kpi = [];
    if (pmFiles.length) {
      ds = await TK.core.loadPm(ctx, pmFiles);
      defs = TK.kpi.guess(ds.counters, TK.core.TEMPLATES);
      const tab = defs.length ? TK.kpi.table(ds, defs, { period: "raw" }) : { objs: [] };
      for (const ob of tab.objs) for (const d of defs) {
        const ser = ob.series[d.name].filter((p) => Number.isFinite(p.v)); if (!ser.length) continue;
        const byT = new Map(ser.map((p) => [p.t, p])); const den = TK.core.denominator(d.formula);
        const pts = ser.filter((p) => between(p.t, [win[0] - 15 * MIN, win[1]])).map((p) => { const b = byT.get(p.t - BASE); const sign = d.better === "lower" ? -1 : 1; const worse = b ? sign * (b.v - p.v) : NaN; return { t: p.t, v: p.v, b: b ? b.v : NaN, worse, att: den && p.e && Number.isFinite(p.e.c[den]) ? p.e.c[den] : NaN, dur: (ds.rows.find((r) => r.t === p.t && r.obj === ob.obj) || {}).dur || 900 }; });
        if (pts.length) kpi.push({ obj: ob.obj, node: TK.core.nodeOf(ob.obj), def: d, pts });
      }
      const step = ds.steps.length ? ds.steps[0] : 900;
      sources.push({ file: pmFiles.map((f) => f.name).join(", "), kind: "PM", rows: `${ds.rows.length} values, ${ds.objs.length} object(s)`, from: ds.from, to: ds.to + step * 1000, zone: ds.meta.tz && ds.meta.tz.noZone ? `no zone: read as ${TK.fmtOffset(TK.time.defaultOffset)} (your setting)` : "zone in the file", skew: `${step / 60}-min intervals: no ordering inside one`, inc: ds.times.some((t) => between(t, win)), base: ds.times.some((t) => between(t, bwin)) });
      if (!defs.length) requests.push({ what: "KPI definitions for the affected procedure", node: ds.objs.slice(0, 3).map(TK.core.nodeOf).join(", "), window: "–", fmt: "formula with your counter names", why: "no procedure KPI recognised from the counter names in your PM" });
    }

    // traces
    const runs = [], causes = [], pairs = new Map(); let capFrom = Infinity, capTo = -Infinity, nMsg = 0; const caps = [];
    for (const f of await TK.core.expand(ctx, F.tr || [])) {
      let cap; try { cap = f.pcap(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const ig = TK.pcap.integrity(cap); ig.lines.forEach((l) => ctx.log(`${f.name}: ${l}`, "w"));
      const dec = TK.pcap.decode(cap); caps.push({ f, cap, dec });
      const ts = cap.packets.map((p) => p.t); if (ts.length) { capFrom = Math.min(capFrom, ts[0]); capTo = Math.max(capTo, ts[ts.length - 1]); }
      nMsg += dec.msgs.length;
      sources.push({ file: f.name, kind: "Trace", rows: `${cap.packets.length} packets, ${dec.msgs.length} messages`, from: ts[0], to: ts[ts.length - 1], zone: "capture clock (UTC by format)", skew: "not compared: no event shared with the OSS clock", inc: ts.some((t) => between(t, win)), base: ts.some((t) => between(t, bwin)) });
    }
    // request/response pairing per protocol
    const all = caps.flatMap((c) => c.dec.msgs.map((m) => Object.assign(m, { _cap: c })));
    const pg = TK.core.pairing(all, nameOf, ifaceOf, capTo);
    const reqs = pg.reqs; pg.pairs.forEach((p) => pairs.set(`${p.fromIp}>${p.toIp}|${p.proto}`, p)); runs.push(...pg.runs); causes.push(...pg.causes);
    if ((F.tr || []).length) ctx.log(`traces: ${nMsg} messages, ${reqs.length} requests paired, ${runs.length} run(s) of unanswered requests`);

    // changes
    const changes = [];
    for (const f of F.chg || []) {
      const tb = await f.table();
      const ix = { id: tb.idx([/^(number|change|change[ _]?(id|number|ref)|id|ref|reference|ticket)$/i, /number|change|ref/i]), desc: tb.idx([/^(short[ _]?description|summary|title|description)$/i, /desc|summary|title/i]), ci: tb.idx([/^(configuration[ _]?item|ci|cmdb[ _]?ci|target|node|element|device|asset)$/i, /config|target|node|device/i]), start: tb.idx([/^(actual[ _]?start|work[ _]?start|start[ _]?time|implemented[ _]?(at|on)|start)$/i, /start|begin/i]), end: tb.idx([/^(actual[ _]?end|work[ _]?end|end[ _]?time|end|finish)$/i, /end|finish|close/i]), check: tb.idx([/post[ _-]?(change|implementation)?[ _]?(check|test|verification)|verification|test[ _]?plan/i]) };
      tb.rows.forEach((r, k) => { const st = TK.parseTime(r[ix.start]); if (!Number.isFinite(st)) return; changes.push({ id: String(r[ix.id] || `row ${k + 2}`).trim(), desc: ix.desc >= 0 ? String(r[ix.desc]).trim() : "", ci: ix.ci >= 0 ? String(r[ix.ci]).trim() : "", start: st, end: ix.end >= 0 ? TK.parseTime(r[ix.end]) : NaN, check: ix.check >= 0 ? String(r[ix.check] || "").trim() : null, file: f.name, row: k + 2 }); });
      sources.push({ file: f.name, kind: "Changes", rows: `${changes.filter((c) => c.file === f.name).length} change(s)`, from: Math.min(...changes.map((c) => c.start)), to: Math.max(...changes.map((c) => Number.isFinite(c.end) ? c.end : c.start)), zone: zoneTag(tb.rows[0] ? tb.rows[0][ix.start] : ""), skew: "ITSM clock: times as recorded by people", inc: changes.some((c) => between(c.start, win)), base: null });
    }
    changes.forEach((c) => { c.revert = REVERT.test(c.desc); });
    ctx.step(2, maxSkew > 60000 ? "warn" : "ok", skew.size ? `NE vs OSS clock, median per node: ${Array.from(skew.entries()).map(([n, v]) => `${n} ${v.d >= 0 ? "+" : "−"}${dur(v.d)}`).join(", ")}` : "no source stamps the same event twice: skew not measurable");

    // baseline comparison
    const baseAl = alarms.filter((a) => between(a.t, bwin));
    const recurs = (a) => baseAl.some((b) => b.obj === a.obj && b.name === a.name);
    const inWin = alarms.filter((a) => between(a.t, win));
    const alDev = inWin.filter((a) => !recurs(a));
    const kpiDev = kpi.map((k) => ({ k, bad: k.pts.filter((p) => p.worse >= thr && p.t >= win[0] - 15 * MIN) })).filter((x) => x.bad.length);
    ctx.step(3, "ok", `${alDev.length} new alarm(s) vs baseline, ${inWin.length - alDev.length} recurring; ${kpiDev.length ? `${kpiDev.map((x) => `${x.k.def.short || x.k.def.name} on ${x.k.node}`).join(", ")} worse by ≥ ${thr} pt` : "no PM interval worse than baseline"}`);

    // first deviation: earliest, the finest-grained source pins the time inside a coarse interval
    const devs = [];
    runs.forEach((r) => devs.push({ t: r.first, g: Number.isFinite(r.prev) ? r.first - r.prev : 0, src: "Trace", nodes: [r.pair.from, r.pair.to], seg: `${r.pair.from} to ${r.pair.to}`, iface: r.pair.iface, what: `${r.pair.proto} requests from ${r.pair.from} to ${r.pair.to} unanswered`, run: r }));
    causes.forEach((c) => devs.push({ t: c.t, g: 0, src: "Trace", nodes: [nameOf(c.from), nameOf(c.to)], seg: `${nameOf(c.from)} to ${nameOf(c.to)}`, iface: ifaceOf(c.proto, nameOf(c.from), nameOf(c.to)), what: `${c.proto} ${c.name} rejected, cause ${c.cause}` }));
    alDev.forEach((a) => devs.push({ t: a.t, g: 1000, src: "Alarm", nodes: [a.obj], seg: a.obj, what: `${a.sev} · ${a.name}`, al: a }));
    kpiDev.forEach((x) => { const p = x.bad[0]; devs.push({ t: p.t, g: p.dur * 1000, src: "PM", nodes: [x.k.node], seg: x.k.node, what: `${x.k.def.name} ${TK.fmt(p.v, 1)} % vs ${TK.fmt(p.b, 1)} % baseline`, kp: x }); });
    devs.sort((a, b) => a.t - b.t || a.g - b.g);
    // only deviations on nodes the ticket names can be the first one; a new alarm elsewhere is shown apart
    const scoped = devs.filter((d) => d.nodes.some((n) => inc.nodes.includes(n))), cd = scoped.length ? scoped : devs;
    let fd = cd[0] || null, coarse = null;
    if (fd && fd.g > 60000) { const fin = cd.filter((d) => d.g <= 60000 && d.t >= fd.t && d.t < fd.t + fd.g); if (fin.length) { coarse = fd; fd = fin[0]; } }
    const early = fd ? devs.filter((d) => !cd.includes(d) && d.t < fd.t) : [];
    const nextOther = fd ? cd.find((d) => d !== fd && d.src !== fd.src && d.t >= fd.t && d.g <= 60000) : null;
    const order = fd && nextOther ? { lead: nextOther.t - fd.t, next: nextOther, holds: nextOther.t - fd.t > maxSkew } : null;
    ctx.step(4, fd ? "ok" : "warn", fd ? `${hms(fd.t)} UTC · ${fd.what}` : "no deviation from baseline in the evidence");
    if (!fd) {
      requests.push({ what: "Evidence that shows the symptom", node: inc.nodes.join(", ") || "affected nodes", window: `${ft(win[0])} to ${hms(win[1])}`, fmt: "alarms, PM and traces", why: "nothing in the files differs from the baseline" });
    }

    // candidate causes from the change record
    const cands = [], excl = [];
    if (fd) {
      const mention = (c) => fd.nodes.some((n) => c.ci === n || has(c.desc, n)) || (fd.iface && has(c.desc, fd.iface));
      for (const c of changes.filter((x) => !x.revert)) {
        const onPath = mention(c); const endT = Number.isFinite(c.end) ? c.end : c.start; const lbl = `${c.id} · ${c.desc}${c.ci ? ` (${c.ci})` : ""}`;
        if (c.start > fd.t) { excl.push({ item: lbl, why: `started ${dur(c.start - fd.t)} after the first deviation: it cannot have caused it`, ev: `${c.file} row ${c.row}` }); continue; }
        if (fd.t - endT > LOOKBACK) { excl.push({ item: lbl, why: `ended ${dur(fd.t - endT)} before the first deviation${onPath ? "" : `, and ${c.ci || "its target"} is not on the affected path in the evidence`}; reopened if no cause is proven`, ev: `${c.file} row ${c.row}` }); continue; }
        if (!onPath) { excl.push({ item: lbl, why: `${c.ci || "its target"} is not on the affected path in the evidence (${fd.seg}${fd.iface ? ", " + fd.iface : ""})`, ev: `${c.file} row ${c.row}` }); continue; }
        cands.push({ c, lead: fd.t - c.start });
      }
      cands.sort((a, b) => a.lead - b.lead);
    }

    // counterfactual
    const cand = cands[0] || null; let cf = null;
    if (cand) {
      const rvC = changes.find((c) => c.revert && c.start > cand.c.start && (has(c.desc, cand.c.id) || (cand.c.ci && c.ci === cand.c.ci)));
      const rvA = actions.find((a) => REVERT.test(a.text) && (has(a.text, cand.c.id) || (cand.c.ci && has(a.text, cand.c.ci))) && Number.isFinite(a.t));
      const rv = rvC ? { t: rvC.start, label: `${rvC.id} at ${hms(rvC.start)} UTC`, src: `${rvC.file} row ${rvC.row}`, c: rvC } : rvA ? { t: rvA.t, label: `ticket action at ${hms(rvA.t)} UTC`, src: tf.name } : null;
      const checks = [];
      if (rv) {
        const others = changes.filter((c) => c !== cand.c && c !== rv.c && !c.revert && c.start >= rv.t - 10 * MIN && c.start <= rv.t + recMin * MIN);
        checks.push({ k: "One variable changed", exp: "no other change around the revert", obs: others.length ? others.map((c) => `${c.id} at ${hms(c.start)}`).join(", ") : "none in the change record", ok: !others.length });
        if (fd.run) {
          const r = fd.run;
          const gaps = []; for (let i = 1; i < r.ts.length; i++) gaps.push(r.ts[i] - r.ts[i - 1]); const tol = Math.max(2 * MIN, 3 * (TK.median(gaps) || 0));
          checks.push({ k: "Symptom present up to the revert", exp: `${r.pair.proto} to ${r.pair.to} still unanswered just before ${hms(rv.t)}, not answered earlier`, obs: `last unanswered ${hms(r.last)} UTC${Number.isFinite(r.next) ? `, first answered ${hms(r.next)}` : ""}`, ok: r.last >= rv.t - tol && (!Number.isFinite(r.next) || r.next >= rv.t) });
          checks.push({ k: "Symptom gone after the revert", exp: `answered again within ${recMin} min`, obs: Number.isFinite(r.next) ? `first answered ${hms(r.next)} UTC, ${dur(r.next - rv.t)} after` : "never answered again in the capture", ok: Number.isFinite(r.next) && r.next >= rv.t && r.next - rv.t <= recMin * MIN });
        }
        const devAl = alDev.filter((a) => fd.nodes.includes(a.obj) && Number.isFinite(a.tc) && a.t >= fd.t - MIN);
        if (devAl.length) { const late = devAl.filter((a) => !(a.tc >= rv.t - maxSkew && a.tc - rv.t <= recMin * MIN)); checks.push({ k: "Alarms cleared after the revert", exp: `cleared within ${recMin} min`, obs: devAl.map((a) => `${a.obj} ${hms(a.tc)}`).join(", ") + (skew.size ? " (OSS clock)" : ""), ok: !late.length }); }
        const kp = (fd.kp || (coarse && coarse.kp) || kpiDev[0] || {}).k;
        if (kp) { const after = kp.pts.find((p) => p.t >= rv.t); checks.push({ k: "KPI back at baseline", exp: `first interval after the revert within ${thr} pt`, obs: after ? `${hms(after.t)} interval: ${TK.fmt(after.v, 1)} % vs ${TK.fmt(after.b, 1)} %` : "no interval after the revert in the PM", ok: !!after && after.worse < thr }); }
      }
      const passed = rv && checks.length >= 2 && checks.every((c) => c.ok);
      cf = { cand, rv, checks, passed, label: passed ? "Proven" : "Supported", why: passed ? "the change was undone, nothing else changed, and the symptom went" : rv ? "timing and path point to the change, but not every check of its reversal passed" : "timing and path point to the change, but it was not undone, so there is no proof yet" };
    }
    // hypotheses when no change explains the first deviation
    const hyps = [];
    if (fd && !cand) {
      if (fd.run) {
        const healthy = Array.from(pairs.values()).filter((p) => p.from === fd.run.pair.from && p.to !== fd.run.pair.to && p.proto === fd.run.pair.proto && p.ans === p.n);
        hyps.push({ h: `The path between ${fd.run.pair.from} and ${fd.run.pair.to} on ${fd.run.pair.iface}: transport, routing or a filter`, need: `alarms and changes of the transport and security devices on that path, for the window` });
        hyps.push({ h: `${fd.run.pair.to} stopped answering ${fd.run.pair.proto}`, need: `${fd.run.pair.to} logs and a trace on its side for the window` });
        if (!healthy.length) hyps.push({ h: `${fd.run.pair.from} stopped sending valid ${fd.run.pair.proto}`, need: `a trace of ${fd.run.pair.from} towards its other peers` });
      } else hyps.push({ h: `A fault inside ${fd.seg}`, need: `${fd.seg} logs for the window` }, { h: `A dependency of ${fd.seg}`, need: "topology of its peers and their alarms for the window" });
    }

    // exclusions from the evidence
    if (fd && fd.run) {
      Array.from(pairs.values()).filter((p) => p.from === fd.run.pair.from && p.to !== fd.run.pair.to && p.proto === fd.run.pair.proto && p.ans === p.n && p.n > 0).forEach((p) => excl.push({ item: `${p.from} sending ${p.proto}`, why: `${p.from} kept its ${p.proto} schedule towards ${p.to}, and all ${p.n} requests were answered (median ${TK.fmt(p.rt, 1)} ms): ${p.from}'s sending side is not the fault`, ev: "trace" }));
    }
    inWin.filter(recurs).forEach((a) => excl.push({ item: `${a.obj} · ${a.name}`, why: `recurs in the baseline window (${TK.fmtTime(bwin[0], { dateOnly: true })}): background, not a deviation`, ev: `${a.file} row ${a.row}` }));
    alarms.filter((a) => a.t < win[0] && (!Number.isFinite(a.tc) || a.tc > win[0]) && !between(a.t, bwin)).forEach((a) => excl.push({ item: `${a.obj} · ${a.name}`, why: `raised ${dur(win[0] - a.t)} before the window and still active: background`, ev: `${a.file} row ${a.row}` }));
    const evNodes = TK.uniq([].concat(alarms.map((a) => a.obj), kpi.map((k) => k.node), Array.from(pairs.values()).flatMap((p) => [p.from, p.to])));
    const devNodes = new Set(devs.flatMap((d) => d.nodes));
    evNodes.filter((n) => !devNodes.has(n) && !/^\d+\.\d+\.\d+\.\d+$/.test(n)).forEach((n) => excl.push({ item: n, why: "no deviation from baseline in the evidence supplied for it", ev: "alarms, PM, trace" }));

    // contributing factors
    const factors = [];
    if (cand) {
      const c = cand.c; const sig = fd.run ? fd.run.pair.proto : "";
      if (c.check === null) factors.push({ t: `The change record has no post-change check column for ${c.id}`, ev: `${c.file}` });
      else if (!c.check) factors.push({ t: `${c.id} recorded no post-change check`, ev: `${c.file} row ${c.row}` });
      else if (!(has(c.check, sig) || has(c.check, fd.iface) || fd.nodes.some((n) => has(c.check, n)))) factors.push({ t: `The post-change check of ${c.id} was “${c.check}”: it did not test ${sig || "the service"}${fd.iface ? " on " + fd.iface : ""}, the signal that showed this fault`, ev: `${c.file} row ${c.row}` });
    }
    let vendorQ = null;
    if (fd && fd.run) {
      const other = Object.entries(fd.run.names).filter(([nm]) => !/heartbeat|echo|watchdog|DWR|keep ?alive/i.test(nm));
      const hb = Object.entries(fd.run.names).filter(([nm]) => /heartbeat|echo|watchdog|DWR/i.test(nm));
      if (other.length && hb.length) {
        const n = TK.sum(other.map((x) => x[1]));
        factors.push({ t: `${fd.run.pair.from} kept sending ${other.map(([nm, k]) => `${k} ${nm}${k > 1 ? "s" : ""}`).join(" and ")} to ${fd.run.pair.to} while its ${hb[0][0]}s went unanswered`, ev: "trace" });
        const rel = (inv.get(fd.run.pair.from) || {}).release;
        vendorQ = { node: fd.run.pair.from, release: rel || "", n, q: `${fd.run.pair.from} sent ${n} ${other[0][0]}s to ${fd.run.pair.to} between ${hms(fd.run.first)} and ${hms(fd.run.last)} UTC while ${hb[0][1]} ${hb[0][0]}s to it were unanswered. Is ${fd.run.pair.from} expected to stop selecting a peer whose ${hb[0][0]}s fail, and which documented setting governs it in ${rel ? "release " + rel : "its release"}?` };
      }
    }
    if (fd && Number.isFinite(firstSeen) && firstSeen > fd.t) { const fa = alDev.filter((a) => a.t >= fd.t).sort((a, b) => a.t - b.t)[0]; factors.push({ t: `Detection: the first alarm came ${fa ? dur(fa.t - fd.t) : "–"} after the first deviation; the ticket's first-seen time is ${dur(firstSeen - fd.t)} after it`, ev: `${tf.name}${fa ? `, ${fa.file}` : ""}` }); }

    // recovery and impact
    const recovery = fd && fd.run && Number.isFinite(fd.run.next) ? fd.run.next : (() => { const devAl = alDev.filter((a) => fd && fd.nodes.includes(a.obj) && Number.isFinite(a.tc)); return devAl.length ? Math.max(...devAl.map((a) => a.tc)) : resolved; })();
    let excess = NaN, kMain = null;
    const kx = (fd && (fd.kp || (coarse && coarse.kp))) || kpiDev[0]; if (kx) { kMain = kx.k; excess = TK.sum(kMain.pts.filter((p) => Number.isFinite(p.att) && p.worse > 0 && between(p.t, [win[0] - 15 * MIN, win[1]])).map((p) => (p.att * p.worse) / 100)); }

    // unobserved segments
    const stagesSeen = new Set(evNodes.map((n) => stageOf(n, inv)).filter((i) => i >= 0));
    const unobserved = STAGES.map((s, i) => ({ s, i })).filter((x) => !stagesSeen.has(x.i)).map((x) => x.s.k);

    // requests by name, node and window
    const nodesTxt = (inc.nodes.length ? inc.nodes : evNodes).join(", ");
    const winTxt = (w) => `${ft(w[0]).replace(" UTC", "")} to ${hms(w[1])} UTC`;
    if (!pmFiles.length) requests.push({ what: "PM for the affected procedure", node: nodesTxt, window: `${winTxt(win)} and ${winTxt(bwin)}`, fmt: "CSV or 3GPP XML", why: "no PM supplied" });
    else if (!sources.some((s) => s.kind === "PM" && s.base)) requests.push({ what: "PM baseline", node: kpi.map((k) => k.node).join(", ") || nodesTxt, window: winTxt(bwin), fmt: "CSV or 3GPP XML", why: "the PM covers the incident only" });
    if (!alarms.length) requests.push({ what: "Alarm export, active and cleared", node: nodesTxt, window: `${winTxt(win)} and ${winTxt(bwin)}`, fmt: "CSV from the OSS", why: "no alarms supplied" });
    else if (!baseAl.length) requests.push({ what: "Alarm export for the baseline window", node: nodesTxt, window: winTxt(bwin), fmt: "CSV from the OSS", why: "no alarm rows in the baseline window: confirm none, or export it" });
    if (!(F.tr || []).length) requests.push({ what: "Trace on the involved interfaces", node: fd ? fd.nodes.join(", ") : nodesTxt, window: winTxt(win), fmt: "PCAP", why: "no trace supplied: the first deviation is placed only to the alarm second or PM interval" });
    else if (!sources.some((s) => s.kind === "Trace" && s.base) && fd && fd.run) requests.push({ what: `${fd.run.pair.proto} trace, baseline`, node: `${fd.run.pair.from} with ${Array.from(pairs.values()).filter((p) => p.from === fd.run.pair.from).map((p) => p.to).join(", ")}`, window: winTxt(bwin), fmt: "PCAP", why: "the trace covers the incident only; the baseline shows the normal request pattern" });
    if (!(F.chg || []).length) requests.push({ what: "Change record export", node: "all core and transport", window: winTxt([win[0] - LOOKBACK, win[1]]), fmt: "ITSM CSV", why: "no change record supplied: changes cannot be tested as causes" });
    if (cand && !evNodes.includes(cand.c.ci) && cand.c.ci) requests.push({ what: `${cand.c.ci} configuration before and after ${cand.c.id}, and its own log`, node: cand.c.ci, window: winTxt([cand.c.start - 10 * MIN, Number.isFinite(recovery) ? recovery + 10 * MIN : win[1]]), fmt: "configuration diff and log export", why: `names the exact element of ${cand.c.id} that caused the loss, for the corrected change` });
    if (fd && fd.src === "Trace" && order) requests.push({ what: "Capture host clock state", node: "trace probe", window: winTxt(win), fmt: "NTP status", why: `the trace leads the next source by ${dur(order.lead)}; the order holds unless the probe clock is off by more` });
    if (vendorQ && !vendorQ.release) requests.push({ what: `${vendorQ.node} software release`, node: vendorQ.node, window: "current", fmt: "inventory export", why: "needed for the vendor question" });
    unobserved.forEach((u) => requests.push({ what: `${u}: evidence for the window`, node: u, window: winTxt(win), fmt: "alarms and PM", why: "unobserved segment: no evidence there is never read as health" }));

    // fix and verification
    const due = (d) => TK.fmtTime((Number.isFinite(resolved) ? resolved : firstSeen) + d * DAY, { dateOnly: true });
    const actionsPlan = [];
    if (cand) {
      const c = cand.c, sig = fd.run ? `${fd.run.pair.proto} on ${fd.run.pair.iface}` : `the service on ${fd.seg}`;
      if (cf.rv) actionsPlan.push({ what: `Keep ${c.id} undone (${cf.rv.label})`, where: c.ci || fd.seg, owner: `Owner of ${c.id}`, by: "in place", why: cf.passed ? "undoing it restored the service" : "it is the only change on the path before the fault", risk: "none while it stays undone", ver: "the checks below hold" });
      actionsPlan.push({ what: `Correct ${c.id} and re-issue it as a new change that keeps ${sig} between ${fd.nodes.join(" and ")} working${fd.run && fd.run.pair.proto === "PFCP" ? " (PFCP runs on UDP port 8805, 3GPP TS 29.244)" : ""}`, where: c.ci || fd.seg, owner: `Owner of ${c.id}`, by: due(5), why: "removes the cause instead of the symptom", risk: "the loss returns if the correction is incomplete", ver: `gate: ${sig} answered on every peer within ${recMin} min of the change` });
      actionsPlan.push({ what: `Add ${sig}, answered on every peer, to the post-change check of changes on ${c.ci || "this element"}`, where: "change process", owner: "Change manager", by: due(5), why: "the change was closed without a check of this signal", risk: "none", ver: "the next change on it carries the check" });
    } else if (fd) {
      hyps.forEach((h, i) => actionsPlan.push({ what: `Test hypothesis ${i + 1}: ${h.h}`, where: fd.seg, owner: "Core operations", by: due(2), why: "the cause is not proven yet", risk: "none: read-only collection", ver: `evidence: ${h.need}` }));
    }
    if (vendorQ) actionsPlan.push({ what: `Vendor question: peer selection on ${fd.run.pair.proto} heartbeat loss`, where: `${vendorQ.node}${vendorQ.release ? ` (${vendorQ.release})` : " (release requested)"}`, owner: "Core operations, with the vendor", by: due(3), why: `${vendorQ.node} kept selecting ${fd.run.pair.to} while its heartbeats failed`, risk: "open until the vendor answers", ver: "the vendor's answer, with its document and section" });
    const verify = fd ? [
      { when: "T+30 min", check: `${fd.run ? `${fd.run.pair.proto} answered on every ${fd.run.pair.iface} peer in a fresh trace; ` : ""}no new alarm on ${fd.nodes.join(", ")}${kMain ? `; ${kMain.def.short || kMain.def.name} within ${thr} pt of baseline in the next interval` : ""}`, src: "trace, alarms, PM" },
      { when: "T+24 h", check: `no repeat of ${alDev.filter((a) => fd.nodes.includes(a.obj)).map((a) => `“${a.name}”`).slice(0, 2).join(" or ") || "the deviation"}; KPI at baseline across the day; adjacent ${TK.uniq(evNodes.filter((n) => !fd.nodes.includes(n))).slice(0, 3).join(", ") || "nodes"} unchanged`, src: "alarms, PM" },
      { when: "T+7 d", check: "a full weekly traffic cycle at baseline; close the incident with the evidence attached", src: "PM" },
    ] : [];

    ctx.step(5, requests.length ? "warn" : "ok", `${requests.length} item(s) requested by name, node and window`);

    // events for the timeline
    const events = [];
    events.push({ t: firstSeen, src: "Ticket", what: "First seen (ticket)", g: MIN });
    if (Number.isFinite(resolved)) events.push({ t: resolved, src: "Ticket", what: "Resolved (ticket)", g: MIN });
    changes.filter((c) => between(c.start, [win[0] - LOOKBACK, win[1]])).forEach((c) => events.push({ t: c.start, t2: c.end, src: "Change", what: `${c.id} ${c.revert ? "revert" : "start"} · ${c.ci}`, cand: cand && c === cand.c, rev: cf && cf.rv && cf.rv.c === c, g: 1000 }));
    runs.forEach((r) => { events.push({ t: r.first, t2: r.last, src: "Trace", what: `${r.pair.proto} to ${r.pair.to} unanswered (${r.n})`, dev: true, g: 0, run: r }); if (Number.isFinite(r.next)) events.push({ t: r.next, src: "Trace", what: `${r.pair.proto} to ${r.pair.to} answered again`, ok: true, g: 0 }); });
    inWin.forEach((a) => events.push({ t: a.t, t2: a.tc, src: "Alarm", what: `${a.obj} · ${a.name}`, dev: !recurs(a), g: 1000 }));
    if (kMain) kMain.pts.forEach((p) => events.push({ t: p.t, t2: p.t + p.dur * 1000, src: "PM", what: `${kMain.def.short || kMain.def.name} ${TK.fmt(p.v, 1)} %`, dev: p.worse >= thr, g: p.dur * 1000, p }));
    events.sort((a, b) => a.t - b.t);
    const evT = events.map((e) => e.t).concat(events.map((e) => e.t2).filter(Number.isFinite));
    const view = { from: Math.min(...evT.filter((t) => t >= win[0] - LOOKBACK)) - 5 * MIN, to: Math.max(...evT.filter((t) => t <= win[1] + H)) + 5 * MIN };

    const res = { inc, win, bwin, sources, alarms, alDev, inWin, kpi, kpiDev, kMain, excess, runs, pairs: Array.from(pairs.values()), changes, cands, excl, cf, hyps, fd, coarse, order, maxSkew, skew: Array.from(skew.entries()).map(([n, v]) => ({ node: n, d: v.d, n: v.n })), factors, vendorQ, early, recovery, unobserved, requests, actionsPlan, verify, events, view, thr, recMin, devs, zoneNote, caps, tfName: tf.name };
    res.conf = cf ? cf.label : fd ? "Unproven" : "Not established";
    res.cause = cf ? `${cand.c.id} (${cand.c.desc})${cand.c.ci && !has(cand.c.desc, cand.c.ci) ? ` on ${cand.c.ci}` : ""} stopped ${fd.run ? `${fd.run.pair.proto} between ${fd.run.pair.from} and ${fd.run.pair.to}` : `the service on ${fd.seg}`}` : fd ? `Not proven: first deviation ${fd.what}; ${hyps.length} hypotheses to test` : "No deviation in the evidence supplied";
    return res;
  }

  /* ---------- visuals ---------- */
  function laneSvg(res) {
    const lanes = ["Ticket", "Change", "Trace", "Alarm", "PM"].filter((l) => res.events.some((e) => e.src === l));
    const w = 760, L = 70, R = 12, T = 44, lh = 44, h = T + lanes.length * lh + 34;
    const t0 = res.view.from, t1 = res.view.to, X = (t) => L + ((w - L - R) * (TK.clamp(t, t0, t1) - t0)) / (t1 - t0);
    let s = "";
    const fd = res.fd;
    if (fd && Number.isFinite(res.recovery)) s += `<rect x="${X(fd.t)}" y="${T - 6}" width="${Math.max(2, X(res.recovery) - X(fd.t))}" height="${lanes.length * lh + 6}" fill="var(--focus)"/>`;
    const span = t1 - t0, stepM = [5, 10, 15, 30, 60, 120, 240].find((m) => span / (m * MIN) <= 9) || 360;
    for (let t = Math.ceil(t0 / (stepM * MIN)) * stepM * MIN; t <= t1; t += stepM * MIN) s += `<line x1="${X(t)}" x2="${X(t)}" y1="${T - 6}" y2="${T + lanes.length * lh}" stroke="var(--line)"/><text x="${X(t)}" y="${h - 12}" text-anchor="middle" class="vs">${TK.fmtTime(t, { timeOnly: true })}</text>`;
    lanes.forEach((ln, i) => {
      const y = T + i * lh + lh / 2;
      s += `<text x="0" y="${y + 4}" class="vl">${ln}</text><line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-dasharray="2 4"/>`;
      res.events.filter((e) => e.src === ln).forEach((e) => {
        const x = X(e.t), x2 = Number.isFinite(e.t2) ? X(e.t2) : x;
        if (ln === "PM") { const c = e.dev ? "var(--red)" : "var(--muted)"; s += `<rect x="${x + 1}" y="${y - 9}" width="${Math.max(2, x2 - x - 2)}" height="18" rx="3" fill="${c}" opacity="${e.dev ? 0.85 : 0.35}"/>`; return; }
        if (ln === "Trace" && e.run) { s += `<rect x="${x}" y="${y - 7}" width="${Math.max(3, x2 - x)}" height="14" rx="3" fill="var(--red)"/>`; return; }
        if (ln === "Trace" && e.ok) { s += `<path d="M${x},${y - 9} L${x + 7},${y} L${x},${y + 9} L${x - 7},${y} Z" fill="var(--green)"/>`; return; }
        if (ln === "Alarm") { const c = e.dev ? "var(--red)" : "var(--muted)"; if (x2 > x + 2) s += `<line x1="${x}" x2="${x2}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="4" opacity="0.5"/>`; s += `<circle cx="${x}" cy="${y}" r="6" fill="${c}"/>`; return; }
        if (ln === "Change") { const c = e.cand ? "var(--amber)" : e.rev ? "var(--green)" : "var(--navy)"; s += `<path d="M${x},${y - 9} L${x + 8},${y} L${x},${y + 9} L${x - 8},${y} Z" fill="${c}"/>`; return; }
        s += `<path d="M${x},${y - 8} L${x},${y + 8}" stroke="var(--navy)" stroke-width="3"/>`;
      });
    });
    // labels on top: first deviation and revert
    const labels = [];
    if (fd) labels.push({ x: X(fd.t), t: `First deviation ${TK.fmtTime(fd.t, { sec: true, timeOnly: true })}`, c: "var(--red)" });
    if (res.cf && res.cf.rv) labels.push({ x: X(res.cf.rv.t), t: `Undone ${TK.fmtTime(res.cf.rv.t, { sec: true, timeOnly: true })}`, c: "var(--green)" });
    labels.forEach((lb, i) => { const anchor = lb.x > w - 170 ? "end" : lb.x < L + 90 ? "start" : "middle"; s += `<line x1="${lb.x}" x2="${lb.x}" y1="${T - 12}" y2="${T + lanes.length * lh}" stroke="${lb.c}" stroke-width="2" stroke-dasharray="5 4"/><text x="${lb.x + (anchor === "start" ? 4 : anchor === "end" ? -4 : 0)}" y="${16 + i * 0}" text-anchor="${anchor}" class="vl" fill="${lb.c}">${TK.esc(lb.t)}</text>`; });
    const lg = [["var(--amber)", "◆ change named as cause"], ["var(--green)", "◆ undone or answered again"], ["var(--red)", "■ deviation"], ["var(--muted)", "● alarm seen before"], ["var(--muted)", "■ PM as before"]];
    let lx = L; lg.forEach(([c, t]) => { s += `<text x="${lx}" y="${h + 8}" class="vs" fill="${c}">${t}</text>`; lx += t.length * 6.4 + 18; });
    return TK.viz.svg(w, h + 16, s);
  }
  function pathSvg(res) {
    const fd = res.fd; if (!fd) return "";
    const w = 760, h = 250, n = STAGES.length, gap = 26, bw = (w - (n - 1) * gap) / n;
    const fiveG = res.pairs.some((p) => /SMF|UPF/.test(TK.core.typeOf(p.from) + TK.core.typeOf(p.to))) || res.kpi.some((k) => /SMF|AMF/.test(TK.core.typeOf(k.node))) || res.alarms.some((a) => /SMF|UPF|AMF/.test(TK.core.typeOf(a.obj)));
    const IF = fiveG ? ["N2", "N11", "N4", "N6"] : ["S1-MME", "S11", "Sxa/Sxb", "SGi"];
    const nodes = TK.uniq([].concat(res.alarms.map((a) => a.obj), res.kpi.map((k) => k.node), res.pairs.flatMap((p) => [p.from, p.to]), res.inc.nodes));
    const byStage = STAGES.map((st, i) => nodes.filter((nd) => stageOf(nd) === i));
    const devN = new Set(res.devs.flatMap((d) => d.nodes)), fdN = new Set(fd.nodes);
    let s = "";
    STAGES.forEach((st, i) => {
      const x = i * (bw + gap), obs = byStage[i].length > 0;
      s += `<rect x="${x}" y="40" width="${bw}" height="150" rx="12" fill="var(--surface)" stroke="${obs ? "var(--navy)" : "var(--muted)"}" stroke-width="2" ${obs ? "" : 'stroke-dasharray="6 5"'}/>`;
      s += `<text x="${x + bw / 2}" y="30" text-anchor="middle" class="vs">${TK.esc(st.k)}</text>`;
      if (!obs) s += `<text x="${x + bw / 2}" y="112" text-anchor="middle" class="vs">unobserved</text><text x="${x + bw / 2}" y="128" text-anchor="middle" class="vs">no evidence</text>`;
      byStage[i].slice(0, 4).forEach((nd, k) => {
        const y = 52 + k * 34, c = fdN.has(nd) ? "var(--red)" : devN.has(nd) ? "var(--amber)" : "var(--green)";
        s += `<rect x="${x + 10}" y="${y}" width="${bw - 20}" height="26" rx="13" fill="${c}" opacity="0.16" stroke="${c}" stroke-width="1.5"/><text x="${x + bw / 2}" y="${y + 17}" text-anchor="middle" class="vl">${TK.esc(TK.viz.clip(nd, 14))}</text>`;
      });
      if (i < n - 1) { const ax = x + bw; s += `<path d="M${ax + 3},115 L${ax + gap - 5},115" stroke="var(--muted)" stroke-width="2"/><path d="M${ax + gap - 10},110 L${ax + gap - 4},115 L${ax + gap - 10},120" fill="none" stroke="var(--muted)" stroke-width="2"/><text x="${ax + gap / 2}" y="104" text-anchor="middle" class="vs">${IF[i]}</text>`; }
    });
    // first deviation and the shared resource on its interface
    const fx = (() => { const si = fd.nodes.map((nd) => stageOf(nd)).filter((i) => i >= 0); return si.length ? (Math.min(...si) + Math.max(...si) + 1) / 2 * (bw + gap) - gap / 2 : w / 2; })();
    const cand = res.cf && res.cf.cand;
    const bx = 560; s += `<rect x="${TK.clamp(fx - bx / 2, 0, w - bx)}" y="204" width="${bx}" height="42" rx="10" fill="var(--focus)" stroke="var(--red)" stroke-width="1.5"/><text x="${TK.clamp(fx, bx / 2, w - bx / 2)}" y="221" text-anchor="middle" class="vl" fill="var(--red)">${TK.esc(TK.viz.clip(`First deviation · ${fd.seg}${fd.iface ? " · " + fd.iface : ""} · ${TK.fmtTime(fd.t, { sec: true })}`, 74))}</text><text x="${TK.clamp(fx, bx / 2, w - bx / 2)}" y="238" text-anchor="middle" class="vs">${TK.esc(TK.viz.clip(cand && cand.c.ci ? `on the path: ${cand.c.ci}, changed by ${cand.c.id} ${dur(cand.lead)} before` : fd.what, 80))}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function kpiSvg(res) {
    const k = res.kMain; if (!k) return "";
    const pts = k.pts; const xl = pts.map((p) => TK.fmtTime(p.t, { timeOnly: true }));
    const fi = pts.findIndex((p) => p.worse >= res.thr); let li = -1; pts.forEach((p, i) => { if (p.worse >= res.thr) li = i; });
    const marks = []; if (fi >= 0) marks.push({ i: fi, v: pts[fi].v, label: "", color: "var(--red)" });
    return TK.viz.line([{ name: `${TK.fmtTime(pts[0].t, { dateOnly: true })} incident`, values: pts.map((p) => p.v), color: "var(--red)" }, { name: `${TK.fmtTime(pts[0].t - BASE, { dateOnly: true })} baseline`, values: pts.map((p) => p.b), color: "var(--navy)", dash: true }], xl, { ylabel: `${k.def.name} · ${k.node} · %`, band: fi >= 0 ? { from: fi, to: Math.max(fi, li), label: "worse than baseline" } : null, marks, h: 290 });
  }
  const cfRows = (res) => (res.cf ? res.cf.checks.map((c) => [c.k, c.exp, c.obs, TK.ui.pill(c.ok ? "pass" : "fail", c.ok ? "green" : "red")]) : []);

  function render(res, el) {
    const fd = res.fd;
    el.append(TK.ui.tiles([
      { k: "Root cause", v: res.conf, d: res.cf ? `${res.cf.cand.c.id} on ${res.cf.cand.c.ci || res.fd.seg}` : res.cause, state: res.conf === "Proven" ? "good" : res.conf === "Supported" ? "warn" : "bad" },
      { k: "First deviation", v: fd ? TK.fmtTime(fd.t, { sec: true, timeOnly: true }) : "–", d: fd ? `UTC, ${fd.seg}${fd.iface ? " on " + fd.iface : ""}` : "none in the evidence", state: fd ? "bad" : "none" },
      { k: "Time to restore", v: fd && Number.isFinite(res.recovery) ? dur(res.recovery - fd.t) : "–", d: fd && Number.isFinite(res.excess) ? `≈ ${TK.fmt(Math.round(res.excess))} more failed ${noun(res.kMain.def)} than baseline` : "from the first deviation", state: "info" },
      { k: "Evidence still missing", v: String(res.requests.length), d: "items, listed below with node and window", state: res.requests.length ? "warn" : "good" },
    ]));
    el.appendChild(TK.ui.findings([{ t: res.cause, x: res.cf ? `${res.cf.label}: ${res.cf.why}.` : res.fd ? "Hypotheses below stay labelled until evidence settles them." : "Evidence requested below.", ref: res.cf ? `evidence: ${res.cf.cand.c.file} row ${res.cf.cand.c.row}${res.fd.run ? ", trace" : ""}` : "", tone: res.conf === "Proven" ? "green" : "amber" }]));
    const ls = laneSvg(res); el.appendChild(TK.ui.card("Timeline, UTC", ls, { svg: ls, png: "RCA_Timeline", src: "symptom window shaded" }));
    if (fd) { const ps = pathSvg(res); el.appendChild(TK.ui.card("Where on the service path", ps, { svg: ps, png: "RCA_Service_Path", src: "red = first deviation, amber = affected later, green = no deviation" })); }
    const ks = kpiSvg(res); if (ks) el.appendChild(TK.ui.card("Incident against baseline", ks, { svg: ks, png: "RCA_KPI_vs_Baseline", src: "same clock times seven days earlier; the ring marks the first degraded interval" }));
    if (res.cf) el.appendChild(TK.ui.card(`Did undoing the change end the fault? ${res.cf.label}`, TK.ui.table(["Check", "Expected", "Observed", "Result"], cfRows(res)), { note: res.cf.rv ? `Undone: ${res.cf.rv.label} (${res.cf.rv.src}).` : "The change was not undone in the window, so this cannot be tested." }));
    if (res.hyps.length) el.appendChild(TK.ui.card("Hypotheses, unproven", TK.ui.table(["Hypothesis", "Evidence that settles it"], res.hyps.map((h) => [h.h, h.need]))));
    el.appendChild(TK.ui.findings(res.early.slice(0, 4).map((d) => ({ t: `${d.what} on ${d.seg} at ${TK.fmtTime(d.t, { sec: true, timeOnly: true })}, before the first deviation`, x: "The ticket does not name this node. Check whether it belongs to this incident.", ref: d.al ? `${d.al.file} row ${d.al.row}` : "", tone: "amber" })).concat(res.factors.map((f) => ({ t: f.t, x: "Contributing factor", ref: f.ev, tone: "amber" })).concat(res.vendorQ ? [{ t: res.vendorQ.q, x: "Question for the vendor", ref: "in the escalation pack", tone: "amber" }] : []))));
    el.appendChild(TK.ui.card("Excluded, with the evidence", TK.ui.table(["Item", "Why excluded", "Evidence"], res.excl.map((x) => [x.item, x.why, x.ev]), { max: 20 })));
    el.appendChild(TK.ui.card("Evidence and clocks", TK.ui.table(["File", "Kind", "Content", "Covers (UTC)", "Zone", "Clock", "Incident", "Baseline"], res.sources.map((s) => [s.file, s.kind, s.rows, span(s.from, s.to), s.zone, s.skew || "–", s.inc === null ? "–" : TK.ui.pill(s.inc ? "yes" : "no", s.inc ? "green" : "red"), s.base === null || s.base === undefined ? "–" : TK.ui.pill(s.base ? "yes" : "missing", s.base ? "green" : "amber")])), { note: res.order ? `Order check: the first deviation leads ${res.order.next.src.toLowerCase()} evidence by ${dur(res.order.lead)}; the largest measured NE–OSS clock difference is ${dur(res.maxSkew)}, so the order ${res.order.holds ? "holds" : "is not provable at this skew"}.${res.coarse ? ` The ${res.coarse.src} interval from ${TK.fmtTime(res.coarse.t, { timeOnly: true })} also degraded; one interval cannot order events inside itself, so the time comes from the finer source.` : ""}` : "" }));
    el.appendChild(TK.ui.card("Requested, by name, node and window", TK.ui.table(["What", "Node", "Window", "Format", "Why"], res.requests.map((r) => [r.what, r.node, r.window, r.fmt, r.why]))));
    if (res.actionsPlan.length) el.appendChild(TK.ui.card("Fix and verification", TK.ui.table(["What", "Where", "Owner", "By", "Verification"], res.actionsPlan.map((a) => [a.what, a.where, a.owner, a.by, a.ver]).concat(res.verify.map((v) => [`Verify ${v.when}`, v.check, "Core operations", v.when, v.src])))));
  }

  /* ---------- deliverables ---------- */
  function timelineRows(res) { return res.events.map((e) => [TK.fmtTime(e.t, { sec: true }), Number.isFinite(e.t2) ? TK.fmtTime(e.t2, { sec: true }) : "", e.src, e.what, e.dev ? "deviation" : e.ok ? "recovery" : e.cand ? "candidate cause" : e.rev ? "revert" : "", e.g >= 60000 ? `${Math.round(e.g / 60000)} min` : e.g ? "1 s" : "packet"]); }
  function rcaDoc(res) {
    const fd = res.fd, c = res.cf;
    return { title: `Root cause analysis · ${res.inc.ref}`, subtitle: res.inc.symptom, meta: TK.reportMeta(TK.S.ctx, [["Incident", res.inc.ref], ["First seen", TK.fmtTime(res.inc.firstSeen)], ["Resolved", TK.fmtTime(res.inc.resolved)], ["Confidence", res.conf]]), blocks: [
      { h: "1. Summary" },
      { callout: { text: `${res.cause}. Confidence: ${res.conf}${c ? `. ${c.why[0].toUpperCase()}${c.why.slice(1)}` : ""}.`, tone: res.conf === "Proven" ? "green" : "amber" } },
      { tiles: [{ k: "First deviation", v: fd ? TK.fmtTime(fd.t, { sec: true }) : "–", d: fd ? fd.what : "" }, { k: "Time to restore", v: fd && Number.isFinite(res.recovery) ? dur(res.recovery - fd.t) : "–" }, { k: "Failed above baseline", v: Number.isFinite(res.excess) ? `≈ ${TK.fmt(Math.round(res.excess))}` : "–", d: res.kMain ? res.kMain.def.name : "" }] },
      { h: "2. Impact and scope" }, { kv: [["Symptom", res.inc.symptom], ["Scope", res.inc.scope || "–"], ["Services", res.inc.services || "–"], ["Reported by", res.inc.reported || "–"], ["Measured impact", res.kMain && Number.isFinite(res.excess) ? `≈ ${TK.fmt(Math.round(res.excess))} more failed ${noun(res.kMain.def)} than at the baseline rate, from ${res.kMain.node} PM (attempts × points below baseline, summed over the degraded intervals)` : "not measurable from the PM supplied"]] },
      { h: "3. Timeline (UTC)" }, { svg: laneSvg(res), caption: "Ticket, changes, trace, alarms and PM on one UTC axis; symptom window shaded" },
      { table: { headers: ["Time (UTC)", "Until", "Source", "Event", "Role"], rows: timelineRows(res).filter((r) => r[2] !== "PM" || r[4]).map((r) => r.slice(0, 5)) } },
      { h: "4. Evidence and integrity" }, { table: { headers: ["File", "Kind", "Content", "Zone", "Clock", "Incident", "Baseline"], rows: res.sources.map((s) => [s.file, s.kind, s.rows, s.zone, s.skew || "–", s.inc === null ? "–" : s.inc ? "yes" : "no", s.base === null || s.base === undefined ? "–" : s.base ? "yes" : "missing"]) } },
      res.order ? { p: `Order check: the first deviation leads the ${res.order.next.src.toLowerCase()} evidence by ${dur(res.order.lead)}; the largest measured NE–OSS clock difference is ${dur(res.maxSkew)}, so the order ${res.order.holds ? "holds" : "is not provable at this skew"}.` } : { p: "" },
      { h: "5. First deviation" }, res.early.length ? { bullets: res.early.map((d) => `Earlier, on a node the ticket does not name: ${d.what} on ${d.seg} at ${TK.fmtTime(d.t, { sec: true })}`) } : { p: "" },
      fd ? { p: `${TK.fmtTime(fd.t, { sec: true })}: ${fd.what}${fd.run && Number.isFinite(fd.run.prev) ? ` (last answered request ${TK.fmtTime(fd.run.prev, { sec: true, timeOnly: true })}, so the onset lies between the two)` : ""}. Segment: ${fd.seg}${fd.iface ? ", interface " + fd.iface : ""}. Later evidence is read as a result of it.${res.coarse ? ` The ${res.coarse.src} interval from ${TK.fmtTime(res.coarse.t, { timeOnly: true })} also degraded; one interval cannot order events inside itself.` : ""}` } : { p: "No deviation from the baseline was found in the evidence supplied." },
      fd ? { svg: pathSvg(res), caption: "Service path: red marks the first deviation, dashed boxes are unobserved" } : { p: "" },
      { h: "6. Root cause and proof" },
      c ? { p: `${res.cause}. The change started ${dur(c.cand.lead)} before the first deviation and touches its segment.` } : { p: res.hyps.length ? "No change in the record explains the first deviation. The hypotheses below are unproven." : "Not established." },
      c ? { table: { headers: ["Check", "Expected", "Observed", "Result"], rows: c.checks.map((x) => [x.k, x.exp, x.obs, x.ok ? "pass" : "fail"]) } } : res.hyps.length ? { table: { headers: ["Hypothesis", "Evidence that settles it"], rows: res.hyps.map((h) => [h.h, h.need]) } } : { p: "" },
      res.kMain ? { svg: kpiSvg(res), caption: "KPI per interval, incident against the same clock times seven days earlier" } : { p: "" },
      { h: "7. Contributing factors and exclusions" }, { bullets: res.factors.length ? res.factors.map((f) => `${f.t} (${f.ev})`) : ["None evidenced."] },
      { table: { headers: ["Excluded", "Why", "Evidence"], rows: res.excl.map((x) => [x.item, x.why, x.ev]) } },
      { h: "8. Fix" }, { table: { headers: ["What", "Where", "Owner", "By", "Why", "Risk", "Verification"], rows: res.actionsPlan.map((a) => [a.what, a.where, a.owner, a.by, a.why, a.risk, a.ver]) } },
      { h: "9. Verification plan" }, { table: { headers: ["When", "Check", "Evidence"], rows: res.verify.map((v) => [v.when, v.check, v.src]) } },
      { p: "Close each window as closed or reopened, with the reason. Check the fixed segment and its neighbours." },
      { h: "10. Missing items and open questions" }, { table: { headers: ["What", "Node", "Window", "Format", "Why"], rows: res.requests.map((r) => [r.what, r.node, r.window, r.fmt, r.why]) } },
      res.vendorQ ? { callout: { text: `Question for the vendor: ${res.vendorQ.q}`, tone: "amber" } } : { p: "" },
    ].filter((b) => !(b.p === "")) };
  }
  function workbook(res) {
    const k = res.kMain;
    return TK.xlsx.write([
      { name: "Sources", headers: ["File", "Kind", "Content", "From (UTC)", "To (UTC)", "Zone", "Clock", "Incident covered", "Baseline covered"], rows: res.sources.map((s) => [s.file, s.kind, s.rows, TK.fmtTime(s.from, { sec: true }), TK.fmtTime(s.to, { sec: true }), s.zone, s.skew || "", s.inc === null ? "" : s.inc ? "yes" : "no", s.base === null || s.base === undefined ? "" : s.base ? "yes" : "missing"]) },
      { name: "Timeline", headers: ["Time (UTC)", "Until (UTC)", "Source", "Event", "Role", "Granularity"], rows: timelineRows(res) },
      { name: "Clocks", headers: ["Node", "OSS minus NE (s)", "Alarms compared"], rows: res.skew.map((s) => [s.node, Math.round(s.d / 100) / 10, s.n]) },
      { name: "Proof", headers: ["Check", "Expected", "Observed", "Result"], rows: res.cf ? res.cf.checks.map((c) => [c.k, c.exp, c.obs, c.ok ? "pass" : "fail"]) : [["Not run", "", res.hyps.map((h) => h.h).join("; "), ""]] },
      { name: "Exclusions", headers: ["Item", "Why", "Evidence"], rows: res.excl.map((x) => [x.item, x.why, x.ev]) },
      { name: "Requests", headers: ["What", "Node", "Window", "Format", "Why"], rows: res.requests.map((r) => [r.what, r.node, r.window, r.fmt, r.why]) },
      { name: "KPI", headers: ["Interval (UTC)", "Object", "KPI", "Incident %", "Baseline %", "Points worse", "Attempts"], rows: k ? k.pts.map((p) => [TK.fmtTime(p.t), k.obj, k.def.name, Math.round(p.v * 100) / 100, Math.round(p.b * 100) / 100, Math.round(p.worse * 100) / 100, p.att]) : [] },
      { name: "Actions", headers: ["What", "Where", "Owner", "By", "Why", "Risk", "Verification"], rows: res.actionsPlan.map((a) => [a.what, a.where, a.owner, a.by, a.why, a.risk, a.ver]) },
    ], { title: `Evidence workbook ${res.inc.ref}` });
  }
  const sha = async (u8) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", u8))).map((b) => b.toString(16).padStart(2, "0")).join("");
  async function escalationPack(res) {
    const files = [];
    const note = { title: `Escalation · ${res.inc.ref}`, subtitle: res.vendorQ ? `${res.vendorQ.node} · question for the vendor` : "Evidence pack", meta: TK.reportMeta(TK.S.ctx, [["Incident", res.inc.ref], ["Node", res.vendorQ ? `${res.vendorQ.node}${res.vendorQ.release ? " · " + res.vendorQ.release : " · release requested"}` : "–"]]), blocks: [
      { h: "Question" }, { p: res.vendorQ ? res.vendorQ.q : "No vendor question: the cause is on the operator side. The pack is kept for the record." },
      { h: "Root cause on our side" }, { p: `${res.cause}. Confidence: ${res.conf}.` },
      { h: "Timeline (UTC)" }, { table: { headers: ["Time (UTC)", "Source", "Event"], rows: timelineRows(res).filter((r) => r[2] !== "PM").map((r) => [r[0], r[2], r[3]]) } },
      { h: "Evidence in this pack" }, { bullets: ["RCA_Report.pdf: the full analysis", "Evidence_Workbook.xlsx: every source, window and check", "timeline_utc.csv", "trace filtered to the affected pair, identities masked", "alarms and PM for the window"] },
      { p: "Subscriber identities are masked in every file of this pack." }] };
    files.push({ name: "Escalation_Note.pdf", data: await TK.makeDoc(note, "pdf") });
    files.push({ name: "RCA_Report.pdf", data: await TK.makeDoc(rcaDoc(res), "pdf") });
    files.push({ name: "Evidence_Workbook.xlsx", data: await workbook(res) });
    files.push({ name: "timeline_utc.csv", data: TK.csv.stringify(["time_utc", "until_utc", "source", "event", "role", "granularity"], timelineRows(res)) });
    if (res.fd && res.fd.run && res.caps.length) {
      const pr = res.fd.run.pair; const pk = [];
      res.caps.forEach((c) => c.dec.msgs.forEach((m) => { if (m.proto === pr.proto && ((m.src === pr.fromIp && m.dst === pr.toIp) || (m.src === pr.toIp && m.dst === pr.fromIp))) pk.push(c.cap.packets[m.i]); }));
      const sel = TK.uniq(pk).filter(Boolean);
      files.push({ name: `${pr.proto}_${pr.from}_${pr.to}_masked.pcap`.replace(/[^\w.-]+/g, "_"), data: TK.pcap.write(sel.map((p) => TK.pcap.maskPacket(p).pkt), res.caps[0].cap.link) });
    }
    const aw = res.alarms.filter((a) => between(a.t, res.win) || between(a.t, res.bwin));
    files.push({ name: "alarms_window.csv", data: TK.csv.stringify(["raised_ne_utc", "received_oss_utc", "cleared_utc", "object", "severity", "alarm", "window"], aw.map((a) => [TK.fmtTime(a.ne, { sec: true }), TK.fmtTime(a.oss, { sec: true }), TK.fmtTime(a.clr, { sec: true }), a.obj, a.sev, a.name, between(a.t, res.win) ? "incident" : "baseline"])) });
    if (res.kMain) files.push({ name: "pm_window.csv", data: TK.csv.stringify(["interval_utc", "object", "kpi", "incident", "baseline", "points_worse", "attempts"], res.kMain.pts.map((p) => [TK.fmtTime(p.t), res.kMain.obj, res.kMain.def.name, TK.fmt(p.v, 2), TK.fmt(p.b, 2), TK.fmt(p.worse, 2), p.att])) });
    const man = []; for (const f of files) { const u8 = typeof f.data === "string" ? TK.utf8(f.data) : f.data; man.push([f.name, u8.length, await sha(u8)]); }
    files.push({ name: "MANIFEST.csv", data: TK.csv.stringify(["file", "bytes", "sha256"], man) });
    files.push({ name: "README.txt", data: `Escalation pack ${res.inc.ref}\r\nGenerated ${TK.fmtTime(Date.now())}\r\nIncident window ${TK.fmtTime(res.win[0])} to ${TK.fmtTime(res.win[1])}; baseline seven days earlier.\r\nAll times UTC. Subscriber identities masked. SHA-256 of every file in MANIFEST.csv.\r\n` });
    return TK.zip.write(files);
  }

  TK.tool({
    code: "CO-17", name: "RCA Pack", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Puts the ticket, alarms, counters, traces and change record of one incident on a single UTC timeline, finds the first deviation, and tests whether a change caused it.",
    intro: "Load the ticket with the alarms and performance data of the incident and of the same hours a week earlier. Add traces and the change record if you have them. A change is called proven only if undoing it ended the fault while nothing else changed.",
    /* page text */
    who: "For core engineers and incident managers who owe a root cause report after an outage.",
    seo: "Build a root cause report from the ticket, alarms, counters, traces and change record of one incident, with the first deviation and a test of the cause.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}@media(min-width:1000px){body[data-layout=\"board\"] .res{row-gap:0}body[data-layout=\"board\"] .res>*{margin:0 0 16px}}",
    limits: ["It ties a fault to a change in your record. A fault with no change behind it ends in hypotheses, not in a cause.", "The baseline is the same clock time seven days earlier. After a holiday or an earlier outage that week is a poor guide.", "Failed attempts above the baseline are an estimate from the success rate, not a count of affected subscribers.", "Clock differences are measured only where the element and the management system stamp the same alarm."],
    sources: [["3GPP TS 29.244", "https://www.3gpp.org/dynareport/29244.htm", "PFCP messages, cause values and UDP port 8805"], ["3GPP TS 23.501", "https://www.3gpp.org/dynareport/23501.htm", "names of the nodes and interfaces on the service path"]],
    verdict: (r) => { const f = r.fd; if (!f) return "<b>No deviation found.</b> Nothing in the files differs from the same hours seven days earlier, so no cause can be named yet."; const c = r.cf, wh = `${f.what} from <b>${TK.fmtTime(f.t, { sec: true, timeOnly: true })} UTC</b>`; const tail = Number.isFinite(r.recovery) ? ` Service was back ${dur(r.recovery - f.t)} later${Number.isFinite(r.excess) && r.excess >= 1 ? `, after about ${TK.fmt(Math.round(r.excess))} more failed ${noun(r.kMain.def)} than normal` : ""}.` : ""; return c ? `<b>${c.passed ? "Cause proven" : "Likely cause, not proven"}: ${c.cand.c.id}</b>${c.cand.c.ci ? ` on ${c.cand.c.ci}` : ""}. It started ${dur(c.cand.lead)} before the first deviation: ${wh}.${tail}` : `<b>No cause proven.</b> First deviation: ${wh}. No change in the record explains it, so ${r.hyps.length} hypotheses remain to be tested.${tail}`; },
    facts: (r) => { const f = r.fd, c = r.cf; return { confidence: r.conf, first_deviation: f ? Math.round(f.t / 1000) : 0, where: f ? f.nodes.join(" ") : "", unanswered: f && f.run ? f.run.n : 0, restore_s: f && Number.isFinite(r.recovery) ? Math.round((r.recovery - f.t) / 1000) : -1, change: c ? c.cand.c.id : "", lead_s: c ? Math.round(c.cand.lead / 1000) : -1, undone: c && c.rv ? Math.round(c.rv.t / 1000) : 0, tests_passed: c ? c.checks.filter((x) => x.ok).length : 0, tests: c ? c.checks.length : 0, excess_failures: Number.isFinite(r.excess) ? Math.round(r.excess * 100) / 100 : -1, new_alarms: r.alDev.map((a) => `${a.obj}: ${a.name}`).sort().join("; "), clock_s: r.maxSkew / 1000, outside_scope: r.early.length }; },
    /* end page text */
    inputs: [
      { id: "sym", name: "Symptom and scope", get: "Incident ticket", fmt: "First seen and resolved with their time zone, affected nodes, actions taken", accept: ".txt,.md,.docx,.pdf,.csv,.json,.eml" },
      { id: "ev", name: "Alarms and PM, incident and baseline", get: "OSS · ENM · U2020/MAE · NetAct · UME", fmt: "Alarm export and PM as CSV or 3GPP XML, for the incident and the same hours seven days earlier", accept: ".csv,.xlsx,.xml,.gz,.zip,.txt" },
      { id: "tr", name: "Traces on involved interfaces", get: "Probes or node trace function", fmt: "PCAP. Identities are masked in the files you save.", accept: ".pcap,.pcapng,.cap,.zip", optional: true },
      { id: "chg", name: "Change record", get: "ITSM export (ServiceNow, Remedy or similar)", fmt: "One row per change: number, description, target, start, end, check done", accept: ".csv,.xlsx,.json,.txt", optional: true },
      { id: "nodes", name: "Node addresses", get: "IP plan or inventory", fmt: "CSV: ip, node, release", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "thr", name: "PM deviation", get: "Your incident policy", fmt: "Points below baseline that count as a deviation", field: { type: "number", value: 2, unit: "pt", step: 0.5, min: 0.1, sample: true } },
      { id: "rec", name: "Recovery after a revert", get: "Your incident policy", fmt: "Minutes within which the symptom must go", field: { type: "number", value: 10, unit: "min", step: 1, min: 1, sample: true } },
    ],
    steps: ["Integrity check", "Time to UTC", "Clock skew measured", "Baseline compared", "First deviation located", "Missing items requested"],
    miss: "Missing evidence is listed by item, node and time window. Without a change record no change can be tested, and the result stays a list of hypotheses.",
    sample, run, render,
    deliver: [
      { name: "RCA_Report", fmt: ["docx", "pdf"], desc: "Summary, impact, UTC timeline, first deviation, proof, exclusions, fix and verification plan.", make: async (res, f) => ({ filename: TK.fileName(`RCA_${res.inc.ref}`, f), data: await TK.makeDoc(rcaDoc(res), f) }) },
      { name: "Evidence_Workbook", fmt: ["xlsx"], desc: "Eight sheets: sources, timeline, clocks, proof, exclusions, requests, KPI and actions.", make: async (res) => ({ filename: TK.fileName(`Evidence_Workbook_${res.inc.ref}`, "xlsx"), data: await workbook(res) }) },
      { name: "Vendor_Escalation_Pack", fmt: ["zip"], desc: "The question for the vendor with the report, a masked trace of the affected pair, alarms, counters and checksums.", make: async (res) => ({ filename: TK.fileName(`Vendor_Escalation_Pack_${res.inc.ref}`, "zip"), data: await escalationPack(res) }) },
    ],
    money: { terms: [{ id: "a", label: "Repeat incidents avoided" }, { id: "b", label: "Outage cost each" }, { id: "c", label: "Analysis days saved" }, { id: "d", label: "Day rate" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per incident", note: "All four figures are yours." },
    tech: ["Write the report the morning after an outage, with every time already in UTC.", "Test the statement that a change caused the fault before it goes to management.", "Send the vendor one question with a masked trace, the alarms and the counters behind it."],
  });
})();
