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
TK.docs.fromHtml = (html) => {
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
  for (const r of tb.rows) { const name = String(r[ni] || "").trim(); if (!name) continue; const fields = tb.headers.map((h, i) => (i === ni || r[i] === "" || r[i] === undefined ? null : `${h}: ${r[i]}`)).filter(Boolean); chunks.push({ text: `${name} — ${fields.join(" · ")}`, section: name, def: { name, fields: Object.fromEntries(tb.headers.map((h, i) => [h, String(r[i] === undefined ? "" : r[i])])) } }); }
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

/* @engines: docs */
/* RF-02 Link Budget */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  // operating bands, uplink and downlink in MHz: 3GPP TS 36.101 Table 5.5-1 (LTE), TS 38.101-1 Table 5.2-1 (NR FR1)
  const BANDS = { B1: [1920, 1980, 2110, 2170], B3: [1710, 1785, 1805, 1880], B7: [2500, 2570, 2620, 2690], B8: [880, 915, 925, 960], B20: [832, 862, 791, 821], B28: [703, 748, 758, 803], B38: [2570, 2620, 2570, 2620], B40: [2300, 2400, 2300, 2400], B41: [2496, 2690, 2496, 2690], n1: [1920, 1980, 2110, 2170], n3: [1710, 1785, 1805, 1880], n7: [2500, 2570, 2620, 2690], n8: [880, 915, 925, 960], n20: [832, 862, 791, 821], n28: [703, 748, 758, 803], n41: [2496, 2690, 2496, 2690], n77: [3300, 4200, 3300, 4200], n78: [3300, 3800, 3300, 3800] };
  const fUL = (b) => (BANDS[b][0] + BANDS[b][1]) / 2, fDL = (b) => (BANDS[b][2] + BANDS[b][3]) / 2;
  const ENVS = [["urban", "Urban"], ["dense", "Dense urban"], ["suburban", "Suburban"], ["rural", "Rural"]];
  // inverse normal, Abramowitz and Stegun 26.2.23 (error under 4.5e-4)
  const zOf = (p) => { const q = p > 0.5 ? 1 - p : p, t = Math.sqrt(-2 * Math.log(q)), z = t - (2.515517 + 0.802853 * t + 0.010328 * t * t) / (1 + 1.432788 * t + 0.189269 * t * t + 0.001308 * t * t * t); return p > 0.5 ? z : -z; };
  const dBm = (w) => 10 * Math.log10(w * 1000);

  /* ---------- sample: datasheets as PDF, cable runs, policy, a drive test on B3; illustrative ---------- */
  async function sample() {
    const doc = (title, sub, lines) => TK.makeDoc({ title, subtitle: sub, meta: [["Document", "Product description, illustrative"]], blocks: lines.map((l) => (typeof l === "string" ? { p: l } : l)) }, "pdf");
    const ru = await doc("RU-2840 radio unit", "Product description (illustrative)", [{ h: "Bands" }, "Supported bands: B20 (UL 832-862 MHz, DL 791-821 MHz) and B3 (UL 1710-1785 MHz, DL 1805-1880 MHz)", { h: "Transmitter" }, "Band B20 maximum output power: 2 × 40 W per port", "Band B3 maximum output power: 2 × 60 W per port", { h: "Receiver" }, "Receiver noise figure: 2.5 dB (typical, both bands)", "Reference sensitivity: -101.5 dBm (10 MHz, FRC A1-3)"]);
    const aau = await doc("AAU-6478 active antenna unit", "Product description (illustrative)", [{ h: "Band" }, "Band n78 (3300-3800 MHz), 64T64R, TDD", { h: "Transmitter" }, "Maximum output power: 200 W (53.0 dBm) total", "Antenna array gain: 24.5 dBi", { h: "Receiver" }, "Receiver noise figure: 3.5 dB"]);
    const ant = await doc("XDB-6517 dual-band panel antenna", "Product description (illustrative)", [{ h: "Electrical" }, "790-960 MHz: gain 15.9 dBi, HPBW 65°, VPBW 13°", "1710-2690 MHz: gain 17.8 dBi, HPBW 63°, VPBW 6.5°"]);
    const rnd = TK.rng(202), sites = TK.geo.sampleSites(-1.95, 30.06, 16, 9);
    const cab = ["site,cell,band,lat,lon,antenna_height_m,azimuth,feeder_length_m,feeder_loss_db_per_100m,jumpers_connectors_db"];
    const cells = [];
    sites.forEach((s, i) => [0, 120, 240].forEach((az0, k) => {
      const az = (az0 + 20 + Math.round((rnd() - 0.5) * 20) + 360) % 360;
      ["B20", "B3"].forEach((b) => { const len = Math.round(s.h + 8 + rnd() * 14), lpm = b === "B20" ? 2.3 : 3.9; cab.push(`${s.id},${s.id}${k + 1},${b},${s.lat},${s.lon},${s.h},${az},${len},${lpm},0.6`); cells.push({ cell: `${s.id}${k + 1}`, band: b, lat: s.lat, lon: s.lon, h: s.h, az, loss: (len * lpm) / 100 + 0.6 }); });
      if (i % 2 === 0) cab.push(`${s.id},${s.id}${k + 1}N,n78,${s.lat},${s.lon},${s.h},${az},0,0,0`);
    }));
    const pol = ["term,band,link,value,unit,source",
      "UE transmit power,all,UL,23,dBm,3GPP TS 36.101 §6.2.2 and TS 38.101-1 §6.2.1 power class 3",
      "UE antenna gain,all,both,0,dBi,Planning policy 2026 §4.1",
      "Body loss,all,both,3,dB,Planning policy 2026 §4.2 (voice in hand)",
      "Penetration loss in-car,all,both,7,dB,Planning policy 2026 §4.3",
      "Penetration loss indoor,B20,both,12,dB,Planning policy 2026 §4.3",
      "Penetration loss indoor,B3,both,16,dB,Planning policy 2026 §4.3",
      "Penetration loss indoor,n78,both,20,dB,Planning policy 2026 §4.3",
      "Interference margin,all,UL,2,dB,Planning policy 2026 §5.1 (UL noise rise)",
      "Interference margin,n78,UL,3,dB,Planning policy 2026 §5.1",
      "Interference margin,all,DL,4,dB,Planning policy 2026 §5.2 (cell-edge load)",
      "SINR required,all,UL,-2,dB,Vendor link-level results (VoLTE 2 PRB)",
      "SINR required,n78,UL,-1,dB,Vendor link-level results (1 Mbit/s edge)",
      "SINR required,all,DL,-1,dB,Vendor link-level results (1 Mbit/s edge)",
      "PRBs at cell edge,all,UL,2,PRB,Planning policy 2026 §3 (voice edge)",
      "PRBs at cell edge,n78,UL,10,PRB,Planning policy 2026 §3",
      "PRBs at cell edge,all,DL,10,PRB,Planning policy 2026 §3",
      "PRBs at cell edge,n78,DL,50,PRB,Planning policy 2026 §3",
      "Carrier PRBs,B20,DL,50,PRB,10 MHz carrier: TS 36.101 Table 5.6-1",
      "Carrier PRBs,B3,DL,100,PRB,20 MHz carrier: TS 36.101 Table 5.6-1",
      "Carrier PRBs,n78,DL,273,PRB,100 MHz at 30 kHz: TS 38.101-1 Table 5.3.2-1",
      "Subcarrier spacing,n78,both,30,kHz,Carrier configuration",
      "UE noise figure,all,DL,7,dB,Planning policy 2026 §4.4",
      "UE noise figure,n78,DL,9,dB,",
      "Shadowing standard deviation,all,both,8,dB,Planning policy 2026 §6 (used without a drive test)",
      "Mobile height,all,both,1.5,m,Planning policy 2026 §6"].join("\n");
    // drive test on B3: RSRP from the true path loss (COST-231 urban plus 4 dB, 7 dB shadowing) and the antenna pattern
    const rs = 10 * Math.log10(60 * 1000) - 10 * Math.log10(12 * 100); const dt = ["time,lat,lon,earfcn,serving_cell,rsrp_dbm"]; const b3 = cells.filter((c) => c.band === "B3");
    let t = Date.UTC(2026, 9, 6, 7, 0, 0);
    for (let r = 0; r < 14; r++) {
      let la = -1.95 + (rnd() - 0.5) * 0.06, lo = 30.06 + (rnd() - 0.5) * 0.06, hd = rnd() * 360;
      for (let i = 0; i < 130; i++) {
        hd += (rnd() - 0.5) * 40; la += 0.00035 * Math.cos((hd * Math.PI) / 180); lo += 0.00035 * Math.sin((hd * Math.PI) / 180); t += 2000;
        let best = null; for (const c of b3) { const d = Math.max(0.05, TK.haversine(c.lat, c.lon, la, lo)); const phi = TK.angDiff(TK.bearing(c.lat, c.lon, la, lo), c.az); const g = 17.8 - Math.min(12 * (phi / 63) ** 2, 25); const pl = TK.geo.hata(Math.max(d, 0.05), 1842.5, Math.max(c.h, 30), 1.5, "urban") + 4; const v = rs + g - c.loss - pl; if (!best || v > best.v) best = { c, v }; }
        if (!best) continue; const sh = Math.sqrt(-2 * Math.log(1 - rnd() * 0.999)) * Math.cos(2 * Math.PI * rnd()) * 7;
        const p = best.v + sh; if (p < -125) continue;
        dt.push(`${new Date(t).toISOString()},${la.toFixed(6)},${lo.toFixed(6)},1300,${best.c.cell},${p.toFixed(1)}`);
      }
    }
    return { ds: [{ name: "RU-2840_radio_unit_datasheet.pdf", data: ru }, { name: "AAU-6478_active_antenna_datasheet.pdf", data: aau }, { name: "XDB-6517_antenna_datasheet.pdf", data: ant }], cab: [{ name: "site_build_cable_runs.csv", data: cab.join("\n") }], mar: [{ name: "planning_policy_margins_2026.csv", data: pol }], dt: [{ name: "drive_test_b3_calibration_route.csv", data: dt.join("\n") }] };
  }

  /* ---------- datasheet reading: every value with its file, page and line ---------- */
  const bandIn = (s) => { const m = /\b(B\d{1,2}|n\d{1,3})\b/.exec(s) || /\bband\s*(\d{1,2})\b/i.exec(s); if (!m) return ""; const b = m[1].startsWith("B") || m[1].startsWith("n") ? m[1] : "B" + m[1]; return BANDS[b] ? b : ""; };
  async function readSheets(ctx, files) {
    const vals = [];
    for (const f of files) {
      const lines = [];
      try {
        if (f.kind === "pdf") (await TK.docs.pdfText(f.bytes)).forEach((p, i) => p.split(/\n/).forEach((l) => { const t = l.replace(/\s+/g, " ").trim(); if (t) lines.push({ t, at: `page ${i + 1}` }); }));
        else if (f.kind === "xlsx" || /\.(csv|tsv)$/i.test(f.name)) { const tb = await f.table(); lines.push({ t: tb.headers.join(" "), at: "header" }); tb.rows.forEach((r, i) => lines.push({ t: r.join(" "), at: `row ${i + 2}` })); }
        else if (f.kind === "docx") { const d = await TK.docs.fromDocx(f.bytes); d.chunks.forEach((c, i) => lines.push({ t: c.text, at: `paragraph ${i + 1}` })); }
        else f.text().split(/\n/).forEach((l, i) => { const t = l.trim(); if (t) lines.push({ t, at: `line ${i + 1}` }); });
      } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      let lastRange = null, lastBand = ""; const fileBands = TK.uniq(lines.map((l) => bandIn(l.t)).filter(Boolean));
      const model = (lines[0] || { t: f.name }).t.slice(0, 60);
      for (const { t, at } of lines) {
        const s = t.replace(/−/g, "-"); const src = { file: f.name, at, text: t.slice(0, 120), model };
        const rg = /(\d{3,4}(?:\.\d+)?)\s*[-–]\s*(\d{3,4}(?:\.\d+)?)\s*MHz/.exec(s); if (rg && !/UL|DL/.test(s.slice(0, rg.index + 3))) lastRange = [Number(rg[1]), Number(rg[2])];
        const b = bandIn(s); if (b) lastBand = b;
        if (/(output|transmit|tx|rf)\s*power/i.test(s)) {
          let m = /(\d+)\s*[×x]\s*(\d+(?:\.\d+)?)\s*W/i.exec(s), w = NaN, ports = 1; if (m) { ports = Number(m[1]); w = Number(m[2]); } else if ((m = /(\d+(?:\.\d+)?)\s*W\b/.exec(s))) w = Number(m[1]);
          const d = /(-?\d+(?:\.\d+)?)\s*dBm/.exec(s); const v = Number.isFinite(w) ? dBm(w) : d ? Number(d[1]) : NaN;
          if (Number.isFinite(v)) vals.push(Object.assign({ key: "power", value: v, unit: "dBm", ports, total: /total/i.test(s), band: b || (fileBands.length === 1 ? fileBands[0] : ""), note: Number.isFinite(w) ? `${m && ports > 1 ? `${ports} × ` : ""}${w} W` : "" }, src));
        }
        if (/noise\s*figure/i.test(s)) { const m = /(\d+(?:\.\d+)?)\s*dB\b/.exec(s.replace(/^[^:]*noise\s*figure/i, "")); if (m) vals.push(Object.assign({ key: "nf", value: Number(m[1]), unit: "dB", band: b, bands: fileBands }, src)); }
        if (/sensitivity/i.test(s)) { const m = /(-\d+(?:\.\d+)?)\s*dBm/.exec(s); if (m) vals.push(Object.assign({ key: "sens", value: Number(m[1]), unit: "dBm", band: b, bands: fileBands }, src)); }
        if (/gain/i.test(s) && /dBi/.test(s)) { const m = /(\d+(?:\.\d+)?)\s*dBi/.exec(s); const range = rg ? [Number(rg[1]), Number(rg[2])] : lastRange; const hb = /HPBW\s*(\d+(?:\.\d+)?)/i.exec(s), vb = /VPBW\s*(\d+(?:\.\d+)?)/i.exec(s); if (m) vals.push(Object.assign({ key: "gain", value: Number(m[1]), unit: "dBi", range, band: b || (fileBands.length === 1 ? fileBands[0] : ""), hbw: hb ? Number(hb[1]) : NaN, vbw: vb ? Number(vb[1]) : NaN, array: /array/i.test(s) }, src)); }
      }
    }
    return vals;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const rel = o.rel > 50 && o.rel < 99.9 ? o.rel : 90, env = o.env || "urban";
    if (!(F.ds || []).length && !(F.mar || []).length) ctx.fail("Datasheets or your planning terms are needed: no term is assumed.", [{ what: "Radio and antenna datasheets", how: "Vendor product documentation (PDF): output power, noise figure or sensitivity, antenna gain per frequency range." }, { what: "Planning margins", how: "Your planning policy as a table: term, band, link, value, unit, source." }]);
    ctx.step(0, "run");
    const ds = await readSheets(ctx, F.ds || []);
    // policy terms
    const pol = [];
    for (const f of F.mar || []) { const tb = await f.table(); const ti = tb.idx([/^(term|item|parameter|name)$/i, /term/i]), bi = tb.idx([/^(band|layer)$/i]), li = tb.idx([/^(link|direction|ul\/?dl)$/i]), vi = tb.idx([/^(value|val|setting)$/i, /value/i]), ui = tb.idx([/^unit$/i]), si = tb.idx([/^(source|reference|ref|basis)$/i, /source/i]); if (ti < 0 || vi < 0) { ctx.log(`${f.name}: needs term and value columns`, "e"); continue; } tb.rows.forEach((r, i) => { const term = String(r[ti] || "").trim(); if (!term) return; pol.push({ term, band: bi >= 0 ? String(r[bi] || "all").trim() || "all" : "all", link: li >= 0 ? String(r[li] || "both").trim().toUpperCase() : "BOTH", value: TK.num(r[vi]), unit: ui >= 0 ? String(r[ui] || "").trim() : "", source: si >= 0 ? String(r[si] || "").trim() : "", file: f.name, row: i + 2 }); }); }
    const cab = []; for (const f of F.cab || []) { const tb = await f.table(); const si = tb.idx([/^(site|site[ _]?(id|name))$/i]), ci = tb.idx([/^(cell|cell[ _]?(id|name)|sector)$/i, /cell/i]), bi = tb.idx([/^(band|layer)$/i]), la = tb.idx([/^(lat|latitude)$/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i]), hi = tb.idx([/^(antenna[ _]?height(_m)?|height(_m)?|agl)$/i, /height/i]), ai = tb.idx([/^(az|azimuth)$/i, /azim/i]), li = tb.idx([/^(feeder[ _]?length(_m)?|length(_m)?|cable[ _]?length(_m)?)$/i, /length/i]), pi = tb.idx([/per[ _]?100|db[ _]?\/[ _]?100|loss[ _]?per/i]), ji = tb.idx([/jumper|connector/i]), ti = tb.idx([/^(total[ _]?loss(_db)?|cable[ _]?loss(_db)?|loss(_db)?)$/i]); tb.rows.forEach((r) => { const total = ti >= 0 && Number.isFinite(TK.num(r[ti])) ? TK.num(r[ti]) : (li >= 0 && pi >= 0 ? (TK.num(r[li]) * TK.num(r[pi])) / 100 : 0) + (ji >= 0 ? TK.num(r[ji]) || 0 : 0); cab.push({ site: si >= 0 ? String(r[si]) : "", cell: ci >= 0 ? String(r[ci]).trim() : "", band: bi >= 0 ? bandIn(String(r[bi])) || String(r[bi]).trim() : "", lat: la >= 0 ? TK.num(r[la]) : NaN, lon: lo >= 0 ? TK.num(r[lo]) : NaN, h: hi >= 0 ? TK.num(r[hi]) : NaN, az: ai >= 0 ? TK.num(r[ai]) : NaN, loss: total, file: f.name }); }); }
    ctx.step(0, "ok", `${ds.length} value${nS(ds.length)} read from ${(F.ds || []).length} datasheet${nS((F.ds || []).length)}; ${pol.length} policy term${nS(pol.length)}; ${cab.length} cable run${nS(cab.length)}`);

    // step 1: sources recorded, per band
    ctx.step(1, "run");
    const bands = TK.uniq(ds.map((v) => v.band).concat(pol.map((p) => (p.band.toLowerCase() === "all" ? "" : bandIn(p.band) || p.band))).concat(cab.map((c) => c.band)).filter((b) => BANDS[b]));
    if (!bands.length) ctx.fail("No band could be identified in the files.", [{ what: "Band per radio", how: "Name the band (e.g. B3, B20, n78) in the datasheet, the policy or the cable runs." }]);
    const P = (b, re, link) => { const L = (link || "").toUpperCase(); const ok = (p) => re.test(p.term) && (!link || p.link === "BOTH" || p.link === L || p.link === "UL/DL"); return pol.find((p) => ok(p) && bandIn(p.band) === b) || pol.find((p) => ok(p) && /^all$/i.test(p.band)) || null; };
    const budgets = []; const open = [];
    for (const b of bands) {
      const nr = b.startsWith("n"), radio = ds.filter((v) => (v.band === b || (!v.band && v.bands && v.bands.includes(b))) || (v.key !== "gain" && !v.band && (!v.bands || !v.bands.length)));
      const pick = (k, pref) => radio.filter((v) => v.key === k).sort((x, y) => (y.band === b ? 1 : 0) - (x.band === b ? 1 : 0))[0] || null;
      const fmid = fDL(b);
      const ant = ds.filter((v) => v.key === "gain" && ((v.range && fmid >= v.range[0] && fmid <= v.range[1]) || v.band === b)).sort((x, y) => (y.band === b ? 1 : 0) - (x.band === b ? 1 : 0))[0] || null;
      const term = (name, val, unit, src, kind) => { const t = { name, value: val, unit, src: src || "", kind: kind || "", open: !src || !Number.isFinite(val) }; if (t.open) open.push(`${b} · ${name}`); return t; };
      const pp = (re, link, name, unit, fallback) => { const p = P(b, re, link); return p ? term(name, p.value, p.unit || unit, p.source ? `${p.source} (${p.file} row ${p.row})` : "", "policy") : term(name, fallback !== undefined ? fallback : NaN, unit, "", "policy"); };
      const power = pick("power"), nf = pick("nf"), sens = pick("sens");
      const scs = pp(/subcarrier|scs/i, "", "Subcarrier spacing", "kHz", nr ? NaN : 15); if (!nr && !scs.src) { scs.src = "LTE numerology: 15 kHz, TS 36.211"; scs.open = false; open.splice(open.indexOf(`${b} · Subcarrier spacing`), 1); }
      const prbHz = 12 * scs.value * 1000;   // a 5G band without its subcarrier spacing stays incomplete
      const cabB = cab.filter((c) => c.band === b && Number.isFinite(c.loss)); const cabMed = cabB.length ? TK.median(cabB.map((c) => c.loss)) : NaN; const hMed = TK.median(cabB.map((c) => c.h).filter(Number.isFinite));
      const integrated = ant ? ant.array : false;
      const B = {
        band: b, nr, fUL: fUL(b), fDL: fDL(b),
        txUE: pp(/ue.*(transmit|tx).*power|ue.*power/i, "UL", "Phone transmit power", "dBm"),
        gUE: pp(/ue.*antenna.*gain|ue.*gain/i, "", "Phone antenna gain", "dBi", 0),
        body: pp(/body/i, "", "Body loss", "dB"),
        txBS: power ? term(power.total ? "Base station transmit power, total" : "Base station transmit power per port", power.value, "dBm", `${power.model}: ${power.note || ""} · ${power.file} ${power.at}`, "datasheet") : term("Base station transmit power", NaN, "dBm", "", "datasheet"),
        gBS: ant ? term(ant.array ? "Antenna array gain" : "Antenna gain", ant.value, "dBi", `${ant.model} · ${ant.file} ${ant.at}`, "datasheet") : term("Antenna gain", NaN, "dBi", "", "datasheet"),
        cable: term("Cable and connectors", Number.isFinite(cabMed) ? cabMed : integrated || nr ? 0 : NaN, "dB", Number.isFinite(cabMed) ? `median of ${cabB.length} cable run${nS(cabB.length)} (${TK.fmt(Math.min(...cabB.map((c) => c.loss)), 1)} to ${TK.fmt(Math.max(...cabB.map((c) => c.loss)), 1)} dB) · ${cabB[0].file}` : integrated || nr ? "integrated antenna: no feeder" : "", "records"),
        nfBS: nf ? term("Base station noise figure", nf.value, "dB", `${nf.model} · ${nf.file} ${nf.at}`, "datasheet") : term("Base station noise figure", NaN, "dB", "", "datasheet"),
        nfUE: pp(/ue.*noise/i, "DL", "Phone noise figure", "dB"),
        sinrUL: pp(/sinr/i, "UL", "SINR required, uplink", "dB"), sinrDL: pp(/sinr/i, "DL", "SINR required, downlink", "dB"),
        prbUL: pp(/prb.*edge|edge.*prb/i, "UL", "PRBs at the cell edge, uplink", "PRB"), prbDL: pp(/prb.*edge|edge.*prb/i, "DL", "PRBs at the cell edge, downlink", "PRB"),
        prbC: pp(/carrier.*prb|prb.*carrier|total.*prb/i, "DL", "PRBs in the carrier", "PRB"),
        imUL: pp(/interference/i, "UL", "Interference margin, uplink", "dB"), imDL: pp(/interference/i, "DL", "Interference margin, downlink", "dB"),
        sigma: pp(/shadow|standard deviation|sigma/i, "", "Shadowing standard deviation", "dB"),
        hm: pp(/mobile.*height|ue.*height/i, "", "Phone height", "m", 1.5),
        pen: { incar: pp(/in-?car|vehicle/i, "", "Penetration loss, in car", "dB"), indoor: pp(/indoor|building/i, "", "Penetration loss, indoor", "dB") },
        antHbw: ant && Number.isFinite(ant.hbw) ? ant.hbw : 65, hb: Number.isFinite(hMed) ? hMed : 30, scs, prbHz, sens, cabB,
      };
      if (!Number.isFinite(hMed)) open.push(`${b} · Antenna height, 30 m used`);
      budgets.push(B);
    }
    ctx.step(1, open.length ? "warn" : "ok", `${bands.length} band${nS(bands.length)}: ${bands.join(", ")}; ${open.length ? `${open.length} term${nS(open.length)} without a source, shown as open inputs` : "every term has its source"}`);

    // step 2: units checked
    ctx.step(2, "run");
    const warn = [];
    budgets.forEach((B) => { if (Number.isFinite(B.txUE.value) && (B.txUE.value < 10 || B.txUE.value > 33)) warn.push(`${B.band}: phone power ${B.txUE.value} dBm looks outside power classes`); if (Number.isFinite(B.gBS.value) && B.gBS.value > 30) warn.push(`${B.band}: antenna gain ${B.gBS.value} dBi is unusually high`); if (Number.isFinite(B.cable.value) && B.cable.value > 8) warn.push(`${B.band}: cable loss ${TK.fmt(B.cable.value, 1)} dB is high`); if (Number.isFinite(B.prbUL.value) && Number.isFinite(B.prbC.value) && B.prbUL.value > B.prbC.value) warn.push(`${B.band}: edge PRBs exceed the carrier`); });
    ctx.step(2, warn.length ? "warn" : "ok", warn.length ? warn.join("; ") : "dBm, dB, dBi, PRB and kHz units consistent; W converted to dBm");

    // step 3: budgets, uplink and downlink side by side
    ctx.step(3, "run");
    const zE = zOf(rel / 100);
    const calOf = new Map();   // filled in step 4, used for the shadowing margin
    // step 4 first needs the raw budgets for the RS power: compute model calibration now
    ctx.step(4, "run");
    const pts = []; for (const f of F.dt || []) { const tb = await f.table(); const la = tb.idx([/^(lat|latitude)$/i, /lat/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i, /lon/i]), ri = tb.idx([/^(rsrp|rsrp[ _]?dbm|ss[ _-]?rsrp|serving[ _]?rsrp)$/i, /rsrp/i]), ci = tb.idx([/^(serving[ _]?cell|cell|cell[ _]?(id|name))$/i, /serving|cell/i]), ei = tb.idx([/^(earfcn|arfcn|nrarfcn|channel)$/i]), bi = tb.idx([/^(band)$/i]); if (la < 0 || lo < 0 || ri < 0) { ctx.log(`${f.name}: needs latitude, longitude and RSRP`, "e"); continue; } tb.rows.forEach((r) => pts.push({ lat: TK.num(r[la]), lon: TK.num(r[lo]), rsrp: TK.num(r[ri]), cell: ci >= 0 ? String(r[ci]).trim() : "", ch: ei >= 0 ? TK.num(r[ei]) : NaN, band: bi >= 0 ? bandIn(String(r[bi])) : "" })); }
    const cabByCell = new Map(cab.filter((c) => c.cell).map((c) => [`${c.cell.toUpperCase()}|${c.band}`, c]));   // one cell name can hold several bands, each with its own cable
    const earfcnBand = (n) => (n >= 0 && n <= 599 ? "B1" : n >= 1200 && n <= 1949 ? "B3" : n >= 2750 && n <= 3449 ? "B7" : n >= 3450 && n <= 3799 ? "B8" : n >= 6150 && n <= 6449 ? "B20" : n >= 9210 && n <= 9659 ? "B28" : n >= 620000 && n <= 653333 ? "n78" : "");
    for (const B of budgets) {
      const ps = pts.filter((p) => Number.isFinite(p.rsrp) && (p.band === B.band || earfcnBand(p.ch) === B.band || (!Number.isFinite(p.ch) && !p.band && budgets.length === 1)));
      if (!ps.length) continue;
      const rsPow = B.txBS.value - 10 * Math.log10(12 * B.prbC.value);
      if (!Number.isFinite(rsPow + B.gBS.value)) { ctx.log(`${B.band}: calibration skipped, base station power, antenna gain or carrier PRBs missing`, "w"); continue; }
      const env2 = env, f = B.fDL; const model = (d) => (f > 2000 ? TK.geo.uma(d, f, B.hb, B.hm.value || 1.5) : TK.geo.hata(Math.max(d, 0.02), f, Math.min(Math.max(B.hb, 30), 200), B.hm.value || 1.5, env2));
      const rows = [];
      for (const p of ps) { const c = cabByCell.get(`${p.cell.toUpperCase()}|${B.band}`) || cabByCell.get(`${p.cell.toUpperCase()}|`); if (!c || !Number.isFinite(c.lat)) continue; const d = TK.haversine(c.lat, c.lon, p.lat, p.lon); if (d < 0.1) continue; const phi = Number.isFinite(c.az) ? TK.angDiff(TK.bearing(c.lat, c.lon, p.lat, p.lon), c.az) : 0; if (phi > 60) continue; const gH = -Math.min(12 * (phi / B.antHbw) ** 2, 25); const pl = rsPow + B.gBS.value + gH - (Number.isFinite(c.loss) ? c.loss : B.cable.value) - p.rsrp; rows.push({ d, pl, m: model(d) }); }
      if (rows.length < 30) { ctx.log(`${B.band}: ${rows.length} usable drive-test point${nS(rows.length)} within 60° of boresight; calibration skipped`, "w"); continue; }
      const x = rows.map((r) => Math.log10(r.d)), y = rows.map((r) => r.pl - r.m); const mx = TK.mean(x), my = TK.mean(y); let sxy = 0, sxx = 0; for (let i = 0; i < x.length; i++) { sxy += (x[i] - mx) * (y[i] - my); sxx += (x[i] - mx) ** 2; }
      const spread = Math.max(...x) - Math.min(...x); let b1 = spread >= 0.5 && sxx > 0 ? sxy / sxx : 0; b1 = Math.max(-10, Math.min(10, b1)); const a = my - b1 * mx;
      const resid = rows.map((r, i) => y[i] - (a + b1 * x[i])); const sd = Math.sqrt(TK.mean(resid.map((v) => v * v)));
      const dmin = Math.min(...rows.map((r) => r.d)), dmax = Math.max(...rows.map((r) => r.d)); const curve = Array.from({ length: 31 }, (_, i) => { const d = Math.pow(10, Math.log10(dmin) + ((Math.log10(dmax) - Math.log10(dmin)) * i) / 30); return [d, model(d)]; });
      calOf.set(B.band, { curve, n: rows.length, a, b: b1, mean0: my, rmse0: Math.sqrt(TK.mean(y.map((v) => v * v))), sd, dmin: Math.min(...rows.map((r) => r.d)), dmax: Math.max(...rows.map((r) => r.d)), rows: rows.length > 1200 ? rows.filter((_, i) => i % Math.ceil(rows.length / 1200) === 0) : rows, model: f > 2000 ? "3GPP TR 38.901 UMa NLOS" : f > 1500 ? "COST-231 Hata" : "Okumura-Hata" });
    }
    const cals = Array.from(calOf.entries());
    ctx.step(4, cals.length ? "ok" : "warn", cals.length ? cals.map(([b, c]) => `${b}: ${c.n} points, ${c.model} ${c.a + c.b * TK.mean([Math.log10(c.dmin), Math.log10(c.dmax)]) >= 0 ? "+" : ""}${TK.fmt(c.a + c.b * TK.mean([Math.log10(c.dmin), Math.log10(c.dmax)]), 1)} dB mid-range, spread ${TK.fmt(c.sd, 1)} dB (it was ${TK.fmt(c.rmse0, 1)} dB before)`).join("; ") + (budgets.length > cals.length ? `; ${budgets.filter((B) => !calOf.has(B.band)).map((B) => B.band).join(", ")} not calibrated: range indicative` : "") : "no drive test: models uncalibrated, ranges indicative");

    // budgets (step 3 shown after the calibration, which sets σ)
    for (const B of budgets) {
      const cal = calOf.get(B.band); const sig = cal ? cal.sd : B.sigma.value; B.sigmaUsed = sig; B.sigmaSrc = cal ? `drive test, ${cal.n} points` : B.sigma.src || "";
      B.shadow = term2("Shadowing margin", -zE * sig, "dB", `${TK.fmt(zE, 2)} × a spread of ${TK.fmt(sig, 1)} dB for ${rel} % at the cell edge; spread from ${B.sigmaSrc || "no source"}`, !Number.isFinite(sig) || !B.sigmaSrc);
      const noise = (bwHz, nf, sinr) => -174 + 10 * Math.log10(bwHz) + nf + sinr;
      const bwUL = B.prbUL.value * B.prbHz, bwDL = B.prbDL.value * B.prbHz;
      B.sensUL = noise(bwUL, B.nfBS.value, B.sinrUL.value); B.sensDL = noise(bwDL, B.nfUE.value, B.sinrDL.value);
      B.shareDL = 10 * Math.log10(B.prbDL.value / B.prbC.value);
      B.ul = { tx: B.txUE.value, gtx: B.gUE.value, ltx: 0, body: -B.body.value, grx: B.gBS.value, lrx: -B.cable.value, sens: B.sensUL, shadow: B.shadow.value, im: -B.imUL.value };
      B.dl = { tx: B.txBS.value + B.shareDL, gtx: B.gBS.value, ltx: -B.cable.value, body: -B.body.value, grx: B.gUE.value, lrx: 0, sens: B.sensDL, shadow: B.shadow.value, im: -B.imDL.value };
      const mapl = (L) => L.tx + L.gtx + L.ltx + L.body + L.grx + L.lrx - L.sens + L.shadow + L.im;
      B.maplUL = mapl(B.ul); B.maplDL = mapl(B.dl); B.limit = B.maplUL <= B.maplDL ? "uplink" : "downlink"; B.mapl = Math.min(B.maplUL, B.maplDL);
      // range per environment, on the calibrated model
      const f = B.limit === "uplink" ? B.fUL : B.fDL; const cal2 = calOf.get(B.band);
      const model = (d) => (f > 2000 ? TK.geo.uma(d, f, B.hb, B.hm.value || 1.5) : TK.geo.hata(Math.max(d, 0.02), f, Math.min(Math.max(B.hb, 30), 200), B.hm.value || 1.5, env)) + (cal2 ? cal2.a + cal2.b * Math.log10(Math.max(d, 0.02)) : 0);
      const solve = (pl) => { let lo = 0.02, hi = 60; if (model(lo) > pl) return 0; if (model(hi) < pl) return hi; for (let i = 0; i < 60; i++) { const m = Math.sqrt(lo * hi); if (model(m) < pl) lo = m; else hi = m; } return Math.sqrt(lo * hi); };
      B.ranges = [["Outdoor", 0], ["In car", B.pen.incar.value], ["Indoor", B.pen.indoor.value]].filter(([, v]) => Number.isFinite(v)).map(([n, pen]) => ({ env: n, pen, mapl: B.mapl - pen, km: solve(B.mapl - pen) }));
      B.modelName = (f > 2000 ? "3GPP TR 38.901 UMa NLOS" : f > 1500 ? "COST-231 Hata" : "Okumura-Hata") + (f > 2000 ? "" : ` · ${ENVS.find((e) => e[0] === env)[1].toLowerCase()}`);
      B.valid = f > 2000 ? B.ranges.every((r) => r.km <= 5) : B.ranges.every((r) => r.km >= 1 && r.km <= 20) && f <= 2000;
      B.cal = cal2 || null;
    }
    function term2(name, val, unit, src, isOpen) { return { name, value: val, unit, src, open: !!isOpen }; }
    const finite = budgets.filter((B) => Number.isFinite(B.mapl));
    ctx.step(3, finite.length === budgets.length ? "ok" : "warn", finite.map((B) => `${B.band}: UL ${TK.fmt(B.maplUL, 1)} dB, DL ${TK.fmt(B.maplDL, 1)} dB, ${B.limit}-limited`).join(" · ") + (finite.length < budgets.length ? ` · ${budgets.length - finite.length} band${nS(budgets.length - finite.length)} incomplete: open inputs` : ""));
    ctx.step(5, "ok", finite.map((B) => `${B.band} ${B.ranges.map((r) => `${r.env.toLowerCase()} ${TK.fmt(r.km, 2)} km`).join(", ")}${B.cal ? "" : " (indicative)"}`).join(" · "));
    return { budgets, open, rel, zE, env, cals: cals.map(([b, c]) => Object.assign({ band: b }, c)), ds, pol: pol.length };
  }

  /* ---------- visuals ---------- */
  const f1 = (v) => (Number.isFinite(v) ? TK.fmt(v, 1) : "open");
  const rowsOf = (B, L, link) => { const s = link === "UL" ? B.ul : B.dl; return [
    { label: link === "UL" ? "Phone transmit power" : `Base station power for ${B.prbDL.value} PRB`, value: s.tx, kind: "base", text: `${f1(s.tx)} dBm` },
    { label: "Transmit antenna gain", value: s.gtx, text: `${s.gtx >= 0 ? "+" : ""}${f1(s.gtx)} dB` },
    { label: "Transmit cable and connectors", value: s.ltx, text: `${f1(s.ltx)} dB` },
    { label: "Body loss", value: s.body, text: `${f1(s.body)} dB` },
    { label: "Receive antenna gain", value: s.grx, text: `+${f1(s.grx)} dB` },
    { label: "Receive cable and connectors", value: s.lrx, text: `${f1(s.lrx)} dB` },
    { label: "Shadowing margin", value: s.shadow, text: `${f1(s.shadow)} dB` },
    { label: "Interference margin", value: s.im, text: `${f1(s.im)} dB` },
    { label: "Receiver sensitivity", value: -s.sens, text: `${f1(s.sens)} dBm` },
    { label: "Maximum path loss", value: 0, kind: "total", text: `${f1(link === "UL" ? B.maplUL : B.maplDL)} dB` },
  ].filter((r) => r.kind || Math.abs(r.value) > 0.001); };
  function wfSvg(B, link) { return TK.viz.waterfall(rowsOf(B, null, link)); }
  function balanceSvg(res) { const items = []; res.budgets.forEach((B) => { items.push({ label: `${B.band} · uplink`, sub: B.limit === "uplink" ? "limiting" : "", value: B.maplUL, text: `${f1(B.maplUL)} dB`, color: B.limit === "uplink" ? "var(--red)" : "var(--navy)" }, { label: `${B.band} · downlink`, sub: B.limit === "downlink" ? "limiting" : "", value: B.maplDL, text: `${f1(B.maplDL)} dB`, color: B.limit === "downlink" ? "var(--red)" : "var(--navy)" }); }); return TK.viz.bars(items.filter((i) => Number.isFinite(i.value)), { lw: 200, vw: 80, max: Math.max(...items.map((i) => i.value).filter(Number.isFinite)) + 5 }); }
  function rangeSvg(res) { const items = []; res.budgets.forEach((B) => B.ranges.forEach((r) => items.push({ label: `${B.band} · ${r.env.toLowerCase()}`, sub: `${f1(r.mapl)} dB, ${B.cal ? "calibrated" : "indicative"}${B.fUL <= 2000 && r.km < 1 ? ", under 1 km" : ""}`, value: r.km, text: `${TK.fmt(r.km, 2)} km`, color: r.env === "Outdoor" ? "var(--navy)" : r.env === "In car" ? "var(--blue)" : "var(--amber)" }))); return TK.viz.bars(items, { lw: 200, vw: 80 }); }
  function calSvg(c) {
    const w = 760, h = 340, L = 56, R = 16, T = 30, B = 44; const xs = c.rows.map((r) => Math.log10(r.d)), lo = Math.floor(Math.min(...xs) * 4) / 4, hi = Math.ceil(Math.max(...xs) * 4) / 4;
    const ys = c.rows.map((r) => r.pl).concat(c.curve.map((p) => p[1])); const nk = TK.viz.nice(Math.min(...ys), Math.max(...ys), 5);
    const X = (v) => L + ((w - L - R) * (v - lo)) / (hi - lo || 1), Y = (v) => T + (h - T - B) * (1 - (v - nk.lo) / (nk.hi - nk.lo));
    let s = ""; for (const t of nk.ticks) s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${t}</text>`;
    [0.1, 0.2, 0.5, 1, 2, 5, 10].forEach((d) => { const v = Math.log10(d); if (v >= lo && v <= hi) s += `<text x="${X(v)}" y="${h - B + 18}" text-anchor="middle" class="vs">${d} km</text>`; });
    c.rows.forEach((r) => (s += `<circle cx="${X(Math.log10(r.d)).toFixed(1)}" cy="${Y(r.pl).toFixed(1)}" r="2.2" fill="var(--teal)" opacity="0.35"/>`));
    const poly = (fn, col, dash) => `<polyline points="${c.curve.map(([d, m]) => `${X(Math.log10(d)).toFixed(1)},${Y(fn(d, m)).toFixed(1)}`).join(" ")}" fill="none" stroke="${col}" stroke-width="2.5" ${dash ? 'stroke-dasharray="7 5"' : ""}/>`;
    s += poly((d, m) => m, "var(--muted)", true) + poly((d, m) => m + c.a + c.b * Math.log10(d), "var(--red)");
    s += `<text x="${L}" y="${T - 12}" class="vs">Measured path loss (dB), drive-test points within 60° of the antenna</text><text x="${(L + w - R) / 2}" y="${h - 8}" text-anchor="middle" class="vs">Distance to the serving site, log scale</text>`;
    s += `<line x1="${w - 300}" x2="${w - 278}" y1="${T + 6}" y2="${T + 6}" stroke="var(--muted)" stroke-width="2.5" stroke-dasharray="7 5"/><text x="${w - 272}" y="${T + 10}" class="vs">${c.model}, as published</text><line x1="${w - 300}" x2="${w - 278}" y1="${T + 24}" y2="${T + 24}" stroke="var(--red)" stroke-width="2.5"/><text x="${w - 272}" y="${T + 28}" class="vs" fill="var(--red)">calibrated on your drive test</text>`;
    return TK.viz.svg(w, h, s);
  }

  function render(res, el) {
    const B0 = res.budgets.find((B) => Number.isFinite(B.mapl)) || res.budgets[0];
    el.append(TK.ui.tiles(res.budgets.slice(0, 3).map((B) => ({ k: `${B.band} · ${B.limit}-limited`, v: Number.isFinite(B.mapl) ? `${f1(B.mapl)} dB` : "open inputs", d: B.ranges.length ? `${B.ranges.map((r) => `${r.env.toLowerCase()} ${TK.fmt(r.km, 2)} km`).slice(0, 2).join(" · ")}${B.cal ? "" : " · indicative"}` : "", state: Number.isFinite(B.mapl) ? (B.cal ? "good" : "warn") : "bad" })).concat([{ k: "Terms without a source", v: String(res.open.length), d: res.open.length ? res.open.slice(0, 2).join("; ") : "every term sourced", state: res.open.length ? "warn" : "good" }])));
    if (res.open.length) el.appendChild(TK.ui.findings([{ t: `${res.open.length} term${nS(res.open.length)} ${res.open.length === 1 ? "has" : "have"} no source.`, x: `${res.open.join("; ")}. Add the source to your planning margins, or replace the value.`, tone: "amber" }]));
    const lim = B0.limit === "uplink" ? "UL" : "DL";
    const ws = wfSvg(B0, lim); el.appendChild(TK.ui.card(`${lim === "UL" ? "Uplink" : "Downlink"} budget · ${B0.band} · the limiting link`, ws, { svg: ws, png: `Budget_${B0.band}_${lim}`, src: `${res.rel} % at the cell edge · every term with its source below`, note: `${B0.band} is ${B0.limit}-limited: ${f1(B0.maplUL)} dB uplink against ${f1(B0.maplDL)} dB downlink. Design range on ${f1(B0.mapl)} dB.` }));
    const bs = balanceSvg(res); el.appendChild(TK.ui.card("Uplink and downlink, side by side", bs, { svg: bs, png: "Link_Balance", src: "maximum allowed path loss per band · red: limiting" }));
    const c0 = res.cals[0]; if (c0) { const cs = calSvg(c0); el.appendChild(TK.ui.card(`${c0.band} · model calibrated on your drive test`, cs, { svg: cs, png: `Calibration_${c0.band}`, src: `${TK.fmt(c0.n)} points, ${TK.fmt(c0.dmin, 2)} to ${TK.fmt(c0.dmax, 2)} km`, note: `The published ${c0.model} is ${c0.mean0 >= 0 ? "optimistic" : "pessimistic"} here by ${TK.fmt(Math.abs(c0.mean0), 1)} dB on average; after calibration the spread is ${TK.fmt(c0.sd, 1)} dB, which sets the shadowing margin.` })); }
    const rs = rangeSvg(res); el.appendChild(TK.ui.card("Cell range per band and environment", rs, { svg: rs, png: "Range_Per_Band", src: `${ENVS.find((e) => e[0] === res.env)[1]} model · ranges on the limiting link`, note: "The Hata models are published for 1 to 20 km. A range marked under 1 km is read below that distance: trust it only where the drive test calibrated the model." }));
    el.appendChild(TK.ui.card(`${B0.band} · every term and its source`, TK.ui.table(["Term", "Uplink", "Downlink", "Unit", "Source"], termRows(B0).map((r) => [r[0], r[1], r[2], r[3], r[4] || "OPEN INPUT"]))));
  }
  const termRows = (B) => [
    ["Phone transmit power", f1(B.txUE.value), "", "dBm", B.txUE.src],
    [B.txBS.name, "", f1(B.txBS.value), "dBm", B.txBS.src],
    ["Share of the carrier at the edge", "", f1(B.shareDL), "dB", `${B.prbDL.value} of ${B.prbC.value} PRB · ${B.prbC.src || "open"}`],
    ["Antenna gain, base station", f1(B.gBS.value), f1(B.gBS.value), "dBi", B.gBS.src],
    ["Cable and connectors", f1(-B.cable.value), f1(-B.cable.value), "dB", B.cable.src],
    ["Phone antenna gain", f1(B.gUE.value), f1(B.gUE.value), "dBi", B.gUE.src],
    ["Body loss", f1(-B.body.value), f1(-B.body.value), "dB", B.body.src],
    ["Noise figure", f1(B.nfBS.value), f1(B.nfUE.value), "dB", `UL: ${B.nfBS.src || "open"} · DL: ${B.nfUE.src || "open"}`],
    ["Bandwidth at the edge", `${B.prbUL.value} PRB`, `${B.prbDL.value} PRB`, "PRB", `${B.prbUL.src || "open"} · ${B.scs.value} kHz subcarriers`],
    ["SINR required", f1(B.sinrUL.value), f1(B.sinrDL.value), "dB", `${B.sinrUL.src || "open"}`],
    ["Receiver sensitivity", f1(B.sensUL), f1(B.sensDL), "dBm", "−174 dBm/Hz + 10·log10(bandwidth) + noise figure + SINR"],
    ["Shadowing margin", f1(B.shadow.value), f1(B.shadow.value), "dB", B.shadow.src],
    ["Interference margin", f1(-B.imUL.value), f1(-B.imDL.value), "dB", `${B.imUL.src || "open"}`],
    ["Maximum allowed path loss", f1(B.maplUL), f1(B.maplDL), "dB", `${B.limit} limits`],
  ];

  /* ---------- deliverables ---------- */
  const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : undefined);
  async function workbook(res) {
    const sheets = res.budgets.map((B) => {
      // live workbook: change a value and the path loss follows
      const rows = [
        ["Phone transmit power (UL) / base station power per port (DL)", B.txUE.value, B.txBS.value, "dBm", B.txUE.src + " | " + B.txBS.src],
        ["PRBs in the carrier", "", B.prbC.value, "PRB", B.prbC.src],
        ["PRBs at the cell edge", B.prbUL.value, B.prbDL.value, "PRB", B.prbUL.src + " | " + B.prbDL.src],
        ["Subcarrier spacing", B.scs.value, B.scs.value, "kHz", B.scs.src],
        ["Transmitted power for the edge allocation", { f: "B2", v: r2(B.ul.tx) }, { f: "C2+10*LOG10(C4/C3)", v: r2(B.dl.tx) }, "dBm", "DL: power per port shared over the carrier's PRBs"],
        ["Transmit antenna gain", B.gUE.value, B.gBS.value, "dBi", B.gUE.src + " | " + B.gBS.src],
        ["Transmit cable and connectors", 0, -B.cable.value, "dB", B.cable.src],
        ["Body loss", -B.body.value, -B.body.value, "dB", B.body.src],
        ["Receive antenna gain", B.gBS.value, B.gUE.value, "dBi", B.gBS.src + " | " + B.gUE.src],
        ["Receive cable and connectors", -B.cable.value, 0, "dB", B.cable.src],
        ["Noise figure", B.nfBS.value, B.nfUE.value, "dB", B.nfBS.src + " | " + B.nfUE.src],
        ["SINR required", B.sinrUL.value, B.sinrDL.value, "dB", B.sinrUL.src + " | " + B.sinrDL.src],
        ["Receiver sensitivity", { f: "-174+10*LOG10(B4*12*B5*1000)+B12+B13", v: r2(B.sensUL) }, { f: "-174+10*LOG10(C4*12*C5*1000)+C12+C13", v: r2(B.sensDL) }, "dBm", "thermal noise -174 dBm/Hz, bandwidth, noise figure, SINR"],
        ["Shadowing margin", B.shadow.value, B.shadow.value, "dB", B.shadow.src],
        ["Interference margin", -B.imUL.value, -B.imDL.value, "dB", B.imUL.src + " | " + B.imDL.src],
        ["Maximum allowed path loss", { f: "B6+B7+B8+B9+B10+B11-B14+B15+B16", v: r2(B.maplUL) }, { f: "C6+C7+C8+C9+C10+C11-C14+C15+C16", v: r2(B.maplDL) }, "dB", "sum of the terms above"],
      ];
      return { name: B.band, headers: ["Term", "Uplink", "Downlink", "Unit", "Source"], rows: rows.map((r) => r.map((v) => (typeof v === "number" ? (Number.isFinite(v) ? Math.round(v * 100) / 100 : "") : v))) };
    });
    sheets.push({ name: "Range", headers: ["Band", "Limiting link", "Environment", "Penetration loss (dB)", "Path loss budget (dB)", "Range (km)", "Model", "Inside the model's distance range", "Calibrated"], rows: res.budgets.flatMap((B) => B.ranges.map((r) => [B.band, B.limit, r.env, r.pen, Math.round(r.mapl * 10) / 10, Math.round(r.km * 100) / 100, B.modelName, (B.fUL > 2000 ? r.km <= 5 && r.km >= 0.01 : r.km >= 1 && r.km <= 20) ? "yes" : "no: extrapolated", B.cal ? `yes, ${B.cal.n} points, spread ${TK.fmt(B.cal.sd, 1)} dB` : "no: indicative"])) });
    sheets.push({ name: "Datasheet values", headers: ["Value", "Number", "Unit", "File", "Where", "Line"], rows: res.ds.map((v) => [v.key === "power" ? "Output power" : v.key === "nf" ? "Noise figure" : v.key === "sens" ? "Sensitivity" : "Antenna gain", Math.round(v.value * 100) / 100, v.unit, v.file, v.at, v.text]) });
    if (res.open.length) sheets.push({ name: "Open inputs", headers: ["Band and term"], rows: res.open.map((x) => [x]) });
    return TK.xlsx.write(sheets, { title: "Link budget" });
  }
  async function summary(res) {
    const blocks = [];
    res.budgets.forEach((B, i) => {
      if (i) blocks.push({ pagebreak: true });
      blocks.push({ h: `${B.band} · ${B.limit}-limited at ${f1(B.mapl)} dB` }, { callout: { tone: Number.isFinite(B.mapl) ? "navy" : "amber", text: `Uplink ${f1(B.maplUL)} dB, downlink ${f1(B.maplDL)} dB: plan on the ${B.limit}. ${B.ranges.map((r) => `${r.env} ${TK.fmt(r.km, 2)} km`).join(", ")}${B.cal ? `, on a model calibrated with ${TK.fmt(B.cal.n)} drive-test points (spread ${TK.fmt(B.cal.sd, 1)} dB).` : ", on an uncalibrated model: indicative."}` } });
      blocks.push({ svg: wfSvg(B, B.limit === "uplink" ? "UL" : "DL"), caption: `${B.limit === "uplink" ? "Uplink" : "Downlink"} budget, ${B.band}` });
      blocks.push({ table: { headers: ["Term", "UL", "DL", "Unit", "Source"], rows: termRows(B).map((r) => [r[0], r[1], r[2], r[3], r[4] || "OPEN INPUT"]) } });
    });
    return TK.makeDoc({ title: "Limiting link summary", subtitle: res.budgets.map((B) => `${B.band}: ${B.limit}`).join(" · "), meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  TK.tool({
    code: "RF-02", name: "Link Budget", cat: "RF Planning & Coverage",
    value: "Works out how far a cell reaches on each band, outdoors, in a car and indoors, and whether the uplink or the downlink runs out first.",
    who: "For radio planners and for whoever must defend a site count.",
    intro: "Load the radio and antenna datasheets, the cable runs, your planning margins and, if you have one, a drive test. Values are read from the datasheets with their page, and the drive test corrects the propagation model before any range is quoted.",
    inputs: [
      { id: "ds", name: "Radio and antenna datasheets", get: "the product description of your radio and antenna", fmt: "PDF, Word or text: output power, noise figure, antenna gain with its frequency range", accept: ".pdf,.txt,.csv,.xlsx,.docx" },
      { id: "cab", name: "Cable runs and losses", get: "site build records", fmt: "CSV or Excel, one row per cell: band, latitude, longitude, antenna height, azimuth, feeder length, loss per 100 m, jumper and connector loss", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "mar", name: "Planning margins", get: "your planning policy", fmt: "CSV or Excel, one row per term: term, band, link, value, unit, source", accept: ".csv,.xlsx,.txt" },
      { id: "dt", name: "Drive test for calibration", get: "CSV export of your drive-test tool", fmt: "Latitude, longitude, EARFCN, serving cell, RSRP", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "rel", name: "Cell-edge reliability", get: "your planning policy", fmt: "Sets the shadowing margin together with the spread of the signal.", field: { type: "number", value: 90, unit: "%", step: 1, min: 50, sample: true } },
      { id: "env", name: "Environment", get: "the area you plan", fmt: "Picks the variant of the Hata model below 1500 MHz.", choice: ENVS },
    ],
    steps: ["Integrity check", "Sources recorded", "Units checked", "Budget computed", "Model calibrated", "Range quoted"],
    miss: "A term without a value leaves its band incomplete, and a term without a source is listed. Without a drive test the ranges are marked indicative.",
    limits: ["One range per band stands for a typical cell with the median height and cable loss. It is not a map: hills and buildings are in the margin, not in the picture.", "Above 1500 MHz the suburban and rural choice changes nothing, because the COST-231 model is an urban one.", "Datasheet reading looks for plain lines of text. A value inside a drawing or a scanned page is not found."],
    sources: [["ITU-R P.1546 and the Okumura-Hata model", "https://www.itu.int/rec/R-REC-P.1546/en", "path loss below 1500 MHz"], "COST Action 231 final report: the Hata model extended to 2000 MHz", ["3GPP TR 38.901", "https://www.3gpp.org/dynareport/38901.htm", "urban macro path loss above 2000 MHz"], ["3GPP TS 36.101", "https://www.3gpp.org/dynareport/36101.htm", "LTE bands and phone power class"], ["3GPP TS 38.101-1", "https://www.3gpp.org/dynareport/38101-1.htm", "5G bands below 7 GHz"]],
    sample, run, render,
    facts: (r) => { const o = { open_terms: r.open.length, limiting: r.budgets.map((B) => `${B.band} ${B.limit}`).sort().join(", ") }; r.budgets.forEach((B) => { o[`${B.band}_uplink_db`] = B.maplUL; o[`${B.band}_downlink_db`] = B.maplDL; B.ranges.forEach((x) => (o[`${B.band}_${x.env.toLowerCase().replace(" ", "_")}_km`] = x.km)); }); r.cals.forEach((c) => { o[`${c.band}_model_error_db`] = c.mean0; o[`${c.band}_spread_db`] = c.sd; o[`${c.band}_points`] = c.n; }); return o; },
    verdict: (r) => {
      const ok = r.budgets.filter((B) => Number.isFinite(B.mapl) && B.ranges.length), km = (B, e) => { const x = B.ranges.find((y) => y.env === e); return x ? x.km : NaN; }; if (!ok.length) return `No band has a complete budget yet: ${r.open.length} term${nS(r.open.length)} missing or without a source.`;
      const far = ok.slice().sort((a, b) => km(b, "Outdoor") - km(a, "Outdoor"))[0], near = ok.filter((B) => Number.isFinite(km(B, "Indoor"))).sort((a, b) => km(a, "Indoor") - km(b, "Indoor"))[0], ul = ok.filter((B) => B.limit === "uplink");
      return `<b>${far.band} reaches ${TK.fmt(km(far, "Outdoor"), 2)} km outdoors</b> at ${TK.fmt(r.rel)} % edge reliability${near ? `; indoors the shortest is <b>${near.band} at ${TK.fmt(km(near, "Indoor"), 2)} km</b>` : ""}. ${ul.length === ok.length ? `The uplink runs out first on ${ok.length === 1 ? "this band" : ok.length === 2 ? "both bands" : `all ${ok.length} bands`}` : ul.length ? `The uplink runs out first on ${ul.map((B) => B.band).join(", ")}, the downlink on ${ok.filter((B) => B.limit !== "uplink").map((B) => B.band).join(", ")}` : "The downlink runs out first"}. ${r.cals.length ? `Only ${r.cals.map((c) => c.band).join(", ")} is backed by a drive test` : "No drive test backs these ranges yet"}.`.replace(/Only ([^.]*) is backed/, (m, b) => (r.cals.length === ok.length ? `${b} ${r.cals.length === 1 ? "is" : "are"} backed` : r.cals.length > 1 ? `Only ${b} are backed` : m));
    },
    deliver: [
      { name: "Link_Budget_All_Bands", fmt: ["xlsx"], desc: "One sheet per band with live formulas: change a term and the path loss follows.", make: async (res) => workbook(res) },
      { name: "Range_Table", fmt: ["csv"], desc: "Range and path loss per band, outdoors, in a car and indoors.", make: async (res) => TK.csv.stringify(["band", "limiting_link", "environment", "penetration_loss_db", "path_loss_budget_db", "range_km", "model", "calibrated"], res.budgets.flatMap((B) => B.ranges.map((r) => [B.band, B.limit, r.env, r.pen, Math.round(r.mapl * 10) / 10, Math.round(r.km * 1000) / 1000, B.modelName, B.cal ? "yes" : "no"]))) },
      { name: "Limiting_Link_Summary", fmt: ["pdf"], desc: "One page per band: the limiting link term by term, with sources.", make: async (res) => summary(res) },
    ],
    money: { terms: [{ id: "a", label: "Sites avoided" }, { id: "b", label: "Lifetime cost per site" }], ops: ["×"], expr: "a*b", result: "Lifetime cost avoided", note: "Compare the site count from the old range with the count from this one; the cost per site comes from your finance team." },
    tech: ["When a new band or radio is chosen and the site count must be defended", "To see whether more base station power would help, or whether the phone is the limit", "To tune the planning model of a town with one afternoon of driving", "To check a vendor's coverage claim term by term"],
  });
})();
