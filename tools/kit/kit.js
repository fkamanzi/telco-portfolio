/* Toolkit runtime: utilities. Prepared by Frutos Kamanzi, SAANO AI NETWORKS. */
"use strict";
const TK = (typeof window !== "undefined" ? (window.TK = window.TK || {}) : (globalThis.TK = globalThis.TK || {}));

TK.$ = (sel, el) => (el || document).querySelector(sel);
TK.$$ = (sel, el) => Array.from((el || document).querySelectorAll(sel));

/* Hyperscript DOM builder: h("div.card#id", {attrs}, child, ...) */
TK.h = function (tag, attrs, ...kids) {
  const m = /^([a-z0-9]+)?((?:[.#][\w-]+)*)$/i.exec(tag) || [];
  const el = document.createElement(m[1] || "div");
  (m[2] || "").replace(/([.#])([\w-]+)/g, (_, t, v) => {
    if (t === ".") el.classList.add(v); else el.id = v;
  });
  if (attrs && (typeof attrs !== "object" || attrs instanceof Node || Array.isArray(attrs))) {
    kids.unshift(attrs);
    attrs = null;
  }
  for (const k in attrs || {}) {
    const v = attrs[k];
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith("on") && typeof v === "function") el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  const add = (c) => {
    if (c === null || c === undefined || c === false) return;
    if (Array.isArray(c)) return c.forEach(add);
    el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
  };
  kids.forEach(add);
  return el;
};

TK.esc = (s) => String(s === null || s === undefined ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

TK.num = (v) => {
  if (typeof v === "number") return v;
  if (v === null || v === undefined) return NaN;
  const s = String(v).trim().replace(/\s/g, "").replace(/,(?=\d{3}(\D|$))/g, "");
  if (s === "" || s === "-" || /^n\/?a$/i.test(s)) return NaN;
  return Number(s.replace(/%$/, ""));
};
TK.fmt = (v, d = 0) => {
  if (v === null || v === undefined || Number.isNaN(v)) return "–";
  return Number(v).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
};
TK.pct = (v, d = 1) => (Number.isFinite(v) ? TK.fmt(v * 100, d) + " %" : "–");
TK.sum = (a) => a.reduce((s, x) => s + (Number.isFinite(x) ? x : 0), 0);
TK.mean = (a) => { const b = a.filter(Number.isFinite); return b.length ? TK.sum(b) / b.length : NaN; };
TK.stdev = (a) => {
  const b = a.filter(Number.isFinite); if (b.length < 2) return 0;
  const m = TK.mean(b); return Math.sqrt(TK.sum(b.map((x) => (x - m) ** 2)) / (b.length - 1));
};
TK.quantile = (a, q) => {
  const b = a.filter(Number.isFinite).sort((x, y) => x - y); if (!b.length) return NaN;
  const p = (b.length - 1) * q, lo = Math.floor(p), hi = Math.ceil(p);
  return b[lo] + (b[hi] - b[lo]) * (p - lo);
};
TK.median = (a) => TK.quantile(a, 0.5);
TK.clamp = (x, a, b) => Math.max(a, Math.min(b, x));
TK.uniq = (a) => Array.from(new Set(a));
TK.groupBy = (a, f) => {
  const m = new Map();
  for (const x of a) { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }
  return m;
};
TK.sortBy = (a, f, desc) => a.slice().sort((x, y) => {
  const p = f(x), q = f(y); return (p < q ? -1 : p > q ? 1 : 0) * (desc ? -1 : 1);
});
TK.range = (n) => Array.from({ length: n }, (_, i) => i);
TK.slug = (s) => String(s).replace(/&/g, "and").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "");
TK.today = () => {
  const d = new Date(), M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  return String(d.getDate()).padStart(2, "0") + M[d.getMonth()] + d.getFullYear();
};
TK.fileName = (subject, ext, ver) => `${TK.slug(subject)}_v${ver || "1.0"}_${TK.today()}.${ext}`;

/* Linear regression y = a + b x (returns {a,b,r2}) */
TK.linreg = (xs, ys) => {
  const p = xs.map((x, i) => [x, ys[i]]).filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y));
  const n = p.length; if (n < 2) return { a: NaN, b: NaN, slope: NaN, intercept: NaN, r2: NaN };
  const mx = TK.mean(p.map((q) => q[0])), my = TK.mean(p.map((q) => q[1]));
  let sxy = 0, sxx = 0, syy = 0;
  for (const [x, y] of p) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
  const b = sxx ? sxy / sxx : 0, a = my - b * mx;
  return { a, b, slope: b, intercept: a, r2: syy ? (sxy * sxy) / (sxx * syy) : 1 };
};

/* Erlang B blocking for offered traffic A (Erlang) on N circuits (stable recursion) */
TK.erlangB = (A, N) => {
  let B = 1;
  for (let k = 1; k <= N; k++) B = (A * B) / (k + A * B);
  return B;
};
/* Smallest N with blocking <= gos */
TK.erlangN = (A, gos) => { let N = 0, B = 1; while (B > gos && N < 100000) { N++; B = (A * B) / (N + A * B); } return N; };

/* Great-circle distance in km */
TK.haversine = (la1, lo1, la2, lo2) => {
  const R = 6371.0088, r = Math.PI / 180;
  const a = Math.sin(((la2 - la1) * r) / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(((lo2 - lo1) * r) / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
};
TK.bearing = (la1, lo1, la2, lo2) => {
  const r = Math.PI / 180, y = Math.sin((lo2 - lo1) * r) * Math.cos(la2 * r);
  const x = Math.cos(la1 * r) * Math.sin(la2 * r) - Math.sin(la1 * r) * Math.cos(la2 * r) * Math.cos((lo2 - lo1) * r);
  return (Math.atan2(y, x) / r + 360) % 360;
};
TK.angDiff = (a, b) => { const d = Math.abs(((a - b) % 360 + 540) % 360 - 180); return d; };

/* Seeded PRNG for sample data (mulberry32) */
TK.rng = (seed) => {
  let t = seed >>> 0;
  const f = () => { t += 0x6d2b79f5; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; };
  f.int = (a, b) => a + Math.floor(f() * (b - a + 1));
  f.pick = (arr) => arr[Math.floor(f() * arr.length)];
  f.norm = (m = 0, s = 1) => { const u = 1 - f(), v = f(); return m + s * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); };
  return f;
};

/* FNV-1a 32-bit */
TK.hash32 = (s) => {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193); }
  return h >>> 0;
};

/* Text encoding helpers */
TK.utf8 = (s) => new TextEncoder().encode(s);
TK.decodeText = (buf) => {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  if (u8[0] === 0xff && u8[1] === 0xfe) return new TextDecoder("utf-16le").decode(u8.subarray(2));
  if (u8[0] === 0xfe && u8[1] === 0xff) return new TextDecoder("utf-16be").decode(u8.subarray(2));
  let t = new TextDecoder("utf-8", { fatal: false }).decode(u8);
  if (t.charCodeAt(0) === 0xfeff) t = t.slice(1);
  return t;
};
TK.isBinary = (u8) => {
  const n = Math.min(u8.length, 4096); let bad = 0;
  for (let i = 0; i < n; i++) { const c = u8[i]; if (c === 0) return true; if (c < 9 || (c > 13 && c < 32)) bad++; }
  return bad > n * 0.1;
};

/* Time normalisation to UTC, and subscriber-identity masking. */
TK.time = {
  defaultOffset: 0,      // minutes east of UTC applied to timestamps that carry no zone
  dayFirst: true,        // 03/04/2026 read as 3 April
  stats: { withZone: 0, noZone: 0, offsets: {} },
  reset() { this.stats = { withZone: 0, noZone: 0, offsets: {} }; },
};
const MON = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/* Parse a timestamp string; returns UTC milliseconds or NaN. Records whether a zone was present. */
TK.parseTime = function (v, opts) {
  if (v === null || v === undefined) return NaN;
  if (v instanceof Date) return v.getTime();
  if (typeof v === "number") {
    if (v > 1e12) return v;                          // epoch ms
    if (v > 1e9) return v * 1000;                     // epoch s
    if (v > 20000 && v < 80000) return Math.round((v - 25569) * 86400000 - TK.time.defaultOffset * 60000); // Excel serial
    return NaN;
  }
  let s = String(v).trim();
  if (!s) return NaN;
  // "16:03 (UTC+02:00)", "16:03 UTC+2", "16:03 GMT-05:00" -> "16:03 +02:00"
  s = s.replace(/\s*\(?\s*(?:UTC|GMT)\s*([+-])(\d{1,2})(?::?(\d{2}))?\s*\)?\s*$/i, (_, sg, h, mm) => ` ${sg}${h.padStart(2, "0")}:${mm || "00"}`).replace(/\s*\(\s*(UTC|GMT|Z)\s*\)\s*$/i, " $1");
  const st = TK.time.stats;
  const off = (opts && Number.isFinite(opts.offset)) ? opts.offset : TK.time.defaultOffset;
  const zone = (z) => {
    if (!z) return null;
    if (/^z$/i.test(z) || /^utc$|^gmt$/i.test(z)) return 0;
    const m = /^([+-])(\d{2}):?(\d{2})?$/.exec(z);
    return m ? (m[1] === "-" ? -1 : 1) * (Number(m[2]) * 60 + Number(m[3] || 0)) : null;
  };
  const done = (y, mo, d, h, mi, se, ms, z) => {
    let t = Date.UTC(y, mo, d, h || 0, mi || 0, se || 0, ms || 0);
    if (!Number.isFinite(t)) return NaN;
    if (z === null || z === undefined) { st.noZone++; t -= off * 60000; }
    else { st.withZone++; st.offsets[z] = (st.offsets[z] || 0) + 1; t -= z * 60000; }
    return t;
  };
  let m;
  // ISO-like: 2026-10-11T09:14:00.123+02:00 / 2026-10-11 09:14 / 2026/10/11 09:14:00 Z
  if ((m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,6}))?)?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i.exec(s)))
    return done(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), m[7] ? Number(("0." + m[7])) * 1000 : 0, zone(m[8]));
  // 11/10/2026 09:14[:00]
  if ((m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2})(?:[.,](\d{1,6}))?)?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i.exec(s))) {
    let a = +m[1], b = +m[2], day, mon;
    if (a > 12) { day = a; mon = b; } else if (b > 12) { day = b; mon = a; } else if (TK.time.dayFirst) { day = a; mon = b; } else { day = b; mon = a; }
    return done(+m[3], mon - 1, day, +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), m[7] ? Number("0." + m[7]) * 1000 : 0, zone(m[8]));
  }
  // 11-Oct-2026 09:14:00 / 11 Oct 2026 09:14
  if ((m = /^(\d{1,2})[-\s]([A-Za-z]{3})[A-Za-z]*[-\s,]+(\d{4})(?:[T\s,]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i.exec(s)) && MON[m[2].toLowerCase()] !== undefined)
    return done(+m[3], MON[m[2].toLowerCase()], +m[1], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), 0, zone(m[7]));
  // Oct 11 2026 09:14:00 / Sun Oct 11 09:14:00 2026
  if ((m = /^(?:[A-Za-z]{3},?\s+)?([A-Za-z]{3})[a-z]*\s+(\d{1,2}),?\s+(\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*(Z|UTC|GMT|[+-]\d{2}:?\d{2})?$/i.exec(s)) && MON[m[1].toLowerCase()] !== undefined)
    return done(+m[3], MON[m[1].toLowerCase()], +m[2], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0), 0, zone(m[7]));
  // 20261011091400 / 202610110914
  if ((m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?$/.exec(s)))
    return done(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0), 0, null);
  // epoch
  if (/^\d{13}$/.test(s)) return Number(s);
  if (/^\d{10}(\.\d+)?$/.test(s)) return Math.round(Number(s) * 1000);
  // time only (HH:MM[:SS]) relative to opts.date
  if ((m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(s)) && opts && opts.date) {
    const d = new Date(opts.date);
    return done(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), +m[1], +m[2], +(m[3] || 0), 0, null);
  }
  const t = Date.parse(s);
  if (Number.isFinite(t)) { st.withZone++; return t; }
  return NaN;
};

TK.fmtTime = (ms, opts) => {
  if (!Number.isFinite(ms)) return "–";
  const d = new Date(ms), p = (n, w = 2) => String(n).padStart(w, "0");
  const date = `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}`;
  const time = `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}` + (opts && opts.sec ? `:${p(d.getUTCSeconds())}` + (opts.ms ? "." + p(d.getUTCMilliseconds(), 3) : "") : "");
  if (opts && opts.timeOnly) return time;
  if (opts && opts.dateOnly) return date;
  return `${date} ${time}` + (opts && opts.noZone ? "" : " UTC");
};
TK.fmtDur = (ms) => {
  if (!Number.isFinite(ms)) return "–";
  const s = Math.abs(ms) / 1000;
  if (s < 1) return `${Math.round(Math.abs(ms))} ms`;
  if (s < 60) return `${s.toFixed(s < 10 ? 1 : 0)} s`;
  const m = s / 60; if (m < 60) return `${Math.round(m)} min`;
  const h = m / 60; if (h < 48) return `${h.toFixed(h < 10 ? 1 : 0)} h`;
  return `${(h / 24).toFixed(1)} days`;
};
TK.fmtOffset = (min) => {
  const s = min < 0 ? "-" : "+", a = Math.abs(min);
  return `UTC${s}${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
};
TK.dayKey = (ms) => TK.fmtTime(ms, { dateOnly: true });
TK.hourOf = (ms) => new Date(ms).getUTCHours();

/* ---------- masking ---------- */
TK.mask = {
  salt: (Math.random() * 1e9).toFixed(0),
  count: 0,
  byType: {},
  seen: new Map(),
  used: new Set(),
  reset() { this.count = 0; this.byType = {}; this.seen = new Map(); this.used = new Set(); },
  token(value, type) {
    const key = String(value).replace(/\D/g, "") || String(value);
    let t = this.seen.get(key);
    if (!t) {
      t = ({ imsi: "SUB", msisdn: "NUM", imei: "DEV" }[type] || "ID") + "-" + TK.hash32(this.salt + key).toString(16).padStart(8, "0").slice(0, 6);
      const base = t, H8 = TK.hash32(this.salt + '~' + key).toString(16).padStart(8, '0'); for (let i = 2; this.used.has(t) && i <= 8; i++) t = base + H8.slice(0, i); this.used.add(t); this.seen.set(key, t);
    }
    this.count++;
    this.byType[type || "id"] = (this.byType[type || "id"] || 0) + 1;
    return t;
  },
  idColumn(h) {
    return /(^|[^a-z])(imsi|supi|msisdn|gpsi|imei|imeisv|pei|subscriber|sub_id|calling|called|a[_ ]?number|b[_ ]?number|anum|bnum|caller|callee|user_?name|subscription[_ ]?id|served_?msisdn|served_?imsi|served_?imei|phone[_ ]?number)([^a-z]|$)/i.test(h);
  },
  typeOf(h) {
    const s = String(h).toLowerCase();
    if (/imei|pei/.test(s)) return "imei";
    if (/imsi|supi/.test(s)) return "imsi";
    return "msisdn";
  },
  /* Keep the 8-digit type allocation code of an IMEI (model identity, not a person) and mask the rest */
  tacOf(imei) { const d = String(imei).replace(/\D/g, ""); return d.length >= 8 ? d.slice(0, 8) : ""; },
  value(v, type) { if (v === null || v === undefined || String(v).trim() === "") return v; return this.token(v, type); },
  text(s) {
    if (!s) return s;
    let out = String(s);
    out = out.replace(/urn:gsma:imei:(\d{8})-?(\d{6})-?(\d)/gi, (m, tac) => "urn:gsma:imei:" + tac + "-" + this.token(m, "imei"));
    out = out.replace(/\b(imsi-|supi-|imsi:|IMSI[=: ]+)?((?:00[1-9]|[2-7]\d{2}|9\d{2})\d{11,12})\b/g, (m, pre, d) => (pre || "") + this.token(d, "imsi"));
    out = out.replace(/((?:sips?|tel):\+?)(\d{6,15})/gi, (m, pre, d) => pre + this.token(d, "msisdn"));
    out = out.replace(/(^|[^\w+])\+(\d{9,15})\b/g, (m, a, d) => a + "+" + this.token(d, "msisdn"));
    out = out.replace(/(msisdn|gpsi|calling|called|a_?number|b_?number)(["'\s:=]+)\+?(\d{6,15})/gi, (m, k, sep, d) => k + sep + this.token(d, "msisdn"));
    return out;
  },
};

/* CSV / table reading, ZIP read+write, XLSX read+write. No external libraries. */

/* ---------- CSV ---------- */
TK.csv = {
  sniff(text) {
    const lines = text.split(/\r?\n/).filter((l) => l.trim()).slice(0, 30);
    let best = ",", bestScore = -1;
    for (const d of [",", ";", "\t", "|"]) {
      const counts = lines.map((l) => { let c = 0, q = false; for (const ch of l) { if (ch === '"') q = !q; else if (ch === d && !q) c++; } return c; });
      const nz = counts.filter((c) => c > 0);
      if (!nz.length) continue;
      const mode = TK.median(nz);
      const score = nz.filter((c) => c === mode).length * 10 + mode;
      if (score > bestScore) { bestScore = score; best = d; }
    }
    return best;
  },
  parse(text, delim) {
    if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
    const d = delim || TK.csv.sniff(text);
    const rows = []; let row = [], f = "", q = false, i = 0;
    const n = text.length;
    while (i < n) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i += 2; continue; } q = false; i++; continue; }
        f += c; i++; continue;
      }
      if (c === '"' && f === "") { q = true; i++; continue; }
      if (c === d) { row.push(f); f = ""; i++; continue; }
      if (c === "\r") { i++; continue; }
      if (c === "\n") { row.push(f); rows.push(row); row = []; f = ""; i++; continue; }
      f += c; i++;
    }
    if (f !== "" || row.length) { row.push(f); rows.push(row); }
    return { delim: d, rows: rows.filter((r) => r.some((x) => String(x).trim() !== "")) };
  },
  /* find the header row: first row whose width equals the dominant width and whose cells are mostly text */
  headerIndex(rows) {
    const widths = rows.slice(0, 60).map((r) => r.length);
    const freq = {}; widths.forEach((w) => (freq[w] = (freq[w] || 0) + 1));
    const dom = Number(Object.keys(freq).sort((a, b) => freq[b] - freq[a] || b - a)[0]);
    for (let i = 0; i < Math.min(rows.length, 60); i++) {
      const r = rows[i];
      if (r.length !== dom) continue;
      const txt = r.filter((x) => String(x).trim() && !Number.isFinite(TK.num(x))).length;
      if (txt >= Math.max(1, Math.ceil(r.length * 0.6))) return i;
    }
    return 0;
  },
  stringify(headers, rows) {
    const q = (v) => {
      if (v === null || v === undefined) return "";
      const s = typeof v === "number" ? (Number.isFinite(v) ? String(Math.round(v * 1e6) / 1e6) : "") : String(v);
      return /[",\n\r;]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
    };
    return [headers.map(q).join(",")].concat(rows.map((r) => r.map(q).join(","))).join("\r\n") + "\r\n";
  },
};

/* ---------- Table abstraction ---------- */
TK.Table = class {
  constructor(name, headers, rows, meta) {
    this.name = name; this.headers = headers.map((h) => String(h).trim()); this.rows = rows; this.meta = meta || {};
  }
  get length() { return this.rows.length; }
  idx(pats, opts) {
    const list = Array.isArray(pats) ? pats : [pats];
    for (const p of list) {
      const re = p instanceof RegExp ? p : new RegExp("^" + String(p).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i");
      const i = this.headers.findIndex((h, k) => re.test(h) && !(opts && opts.not && opts.not.includes(k)));
      if (i >= 0) return i;
    }
    return -1;
  }
  col(i) { return this.rows.map((r) => r[i]); }
  objects() { return this.rows.map((r) => Object.fromEntries(this.headers.map((h, i) => [h, r[i]]))); }
};
TK.tableFromText = (name, text) => {
  const p = TK.csv.parse(text);
  const hi = TK.csv.headerIndex(p.rows);
  const headers = p.rows[hi] || [];
  const body = p.rows.slice(hi + 1).map((r) => { const x = r.slice(0, headers.length); while (x.length < headers.length) x.push(""); return x; });
  return new TK.Table(name, headers, body, { delim: p.delim, skipped: hi });
};

/* ---------- CRC32 ---------- */
TK.crc32 = (() => {
  const T = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; T[n] = c >>> 0; }
  return (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = T[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
})();

/* ---------- ZIP ---------- */
TK.zip = {
  async inflateRaw(u8) {
    if (typeof DecompressionStream === "undefined") throw new Error("This browser cannot unpack compressed files; use a current Chrome, Edge, Firefox or Safari.");
    const ds = new DecompressionStream("deflate-raw");
    const out = new Response(new Blob([u8]).stream().pipeThrough(ds));
    return new Uint8Array(await out.arrayBuffer());
  },
  async inflate(u8) {   // zlib-wrapped
    const ds = new DecompressionStream("deflate");
    return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer());
  },
  read(buf) {
    const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let e = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) if (dv.getUint32(i, true) === 0x06054b50) { e = i; break; }
    if (e < 0) throw new Error("Not a ZIP archive (no central directory).");
    const count = dv.getUint16(e + 10, true); let p = dv.getUint32(e + 16, true);
    const entries = [];
    for (let k = 0; k < count; k++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), usize = dv.getUint32(p + 24, true);
      const nl = dv.getUint16(p + 28, true), xl = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nl));
      p += 46 + nl + xl + cl;
      const lnl = dv.getUint16(lho + 26, true), lxl = dv.getUint16(lho + 28, true);
      const start = lho + 30 + lnl + lxl;
      const raw = u8.subarray(start, start + csize);
      entries.push({
        name, size: usize, method, dir: name.endsWith("/"),
        async bytes() { return method === 0 ? raw.slice() : method === 8 ? TK.zip.inflateRaw(raw) : Promise.reject(new Error("Unsupported ZIP compression " + method)); },
        async text() { return TK.decodeText(await this.bytes()); },
      });
    }
    return entries;
  },
  /* files: [{name, data: Uint8Array|string, date?}] -> Uint8Array (stored, no compression) */
  write(files) {
    const parts = [], central = []; let offset = 0;
    const now = new Date();
    const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | Math.floor(now.getSeconds() / 2);
    const dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (const f of files) {
      const data = typeof f.data === "string" ? TK.utf8(f.data) : f.data;
      const name = TK.utf8(f.name), crc = TK.crc32(data);
      const lh = new Uint8Array(30 + name.length), dv = new DataView(lh.buffer);
      dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0x0800, true); dv.setUint16(8, 0, true);
      dv.setUint16(10, dosTime, true); dv.setUint16(12, dosDate, true); dv.setUint32(14, crc, true);
      dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true); dv.setUint16(26, name.length, true); dv.setUint16(28, 0, true);
      lh.set(name, 30);
      const ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true); cv.setUint16(8, 0x0800, true); cv.setUint16(10, 0, true);
      cv.setUint16(12, dosTime, true); cv.setUint16(14, dosDate, true); cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true); cv.setUint16(28, name.length, true);
      cv.setUint32(42, offset, true); ch.set(name, 46);
      parts.push(lh, data); central.push(ch); offset += lh.length + data.length;
    }
    const cdSize = central.reduce((s, c) => s + c.length, 0);
    const end = new Uint8Array(22), ev = new DataView(end.buffer);
    ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
    ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
    const all = parts.concat(central, [end]);
    const out = new Uint8Array(all.reduce((s, a) => s + a.length, 0)); let o = 0;
    for (const a of all) { out.set(a, o); o += a.length; }
    return out;
  },
};

/* ---------- XML helpers (regex based; work without DOMParser) ---------- */
TK.xmlDecode = (s) => String(s).replace(/&(#x?[0-9a-f]+|lt|gt|amp|quot|apos);/gi, (m, e) => {
  if (e[0] === "#") return String.fromCodePoint(e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[e.toLowerCase()];
});
TK.xmlEsc = (s) => String(s === null || s === undefined ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
TK.attrs = (s) => { const o = {}; String(s).replace(/([\w:.-]+)\s*=\s*("([^"]*)"|'([^']*)')/g, (m, k, _, a, b) => { o[k] = TK.xmlDecode(a !== undefined ? a : b); }); return o; };

/* ---------- XLSX read ---------- */
TK.xlsx = {
  colIndex(ref) { const m = /^([A-Z]+)/.exec(ref); let n = 0; for (const ch of m ? m[1] : "A") n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; },
  colName(i) { let s = ""; i++; while (i > 0) { const r = (i - 1) % 26; s = String.fromCharCode(65 + r) + s; i = Math.floor((i - 1) / 26); } return s; },
  async read(buf) {
    const entries = TK.zip.read(buf);
    const get = async (n) => { const e = entries.find((x) => x.name.replace(/^\//, "") === n); return e ? e.text() : null; };
    const wb = await get("xl/workbook.xml");
    if (!wb) throw new Error("Not an Excel workbook (xl/workbook.xml missing).");
    const rels = (await get("xl/_rels/workbook.xml.rels")) || "";
    const relMap = {};
    rels.replace(/<Relationship\b([^>]*)\/?>/g, (m, a) => { const o = TK.attrs(a); relMap[o.Id] = o.Target; });
    const sst = [];
    const ss = await get("xl/sharedStrings.xml");
    if (ss) ss.replace(/<si>([\s\S]*?)<\/si>/g, (m, si) => { let t = ""; si.replace(/<t\b[^>]*>([\s\S]*?)<\/t>/g, (mm, x) => { t += TK.xmlDecode(x); }); sst.push(t); });
    const sheets = [];
    const sheetTags = []; wb.replace(/<sheet\b([^>]*)\/?>/g, (m, a) => sheetTags.push(TK.attrs(a)));
    for (const st of sheetTags) {
      let target = relMap[st["r:id"]] || "";
      target = target.replace(/^\/?xl\//, "").replace(/^\//, "");
      const xml = await get("xl/" + target);
      if (!xml) continue;
      const rows = [];
      xml.replace(/<row\b([^>]*)>([\s\S]*?)<\/row>/g, (m, ra, inner) => {
        const r = []; const rn = Number(TK.attrs(ra).r || rows.length + 1) - 1;
        inner.replace(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g, (mm, ca, ci) => {
          const a = TK.attrs(ca); const col = TK.xlsx.colIndex(a.r || TK.xlsx.colName(r.length));
          let v = "";
          if (ci) {
            if (a.t === "inlineStr") { ci.replace(/<t\b[^>]*>([\s\S]*?)<\/t>/g, (q, x) => { v += TK.xmlDecode(x); }); }
            else { const vm = /<v>([\s\S]*?)<\/v>/.exec(ci); const raw = vm ? TK.xmlDecode(vm[1]) : "";
              v = a.t === "s" ? (sst[Number(raw)] || "") : a.t === "b" ? (raw === "1" ? "TRUE" : "FALSE") : a.t === "str" || a.t === "e" ? raw : (raw === "" ? "" : Number(raw)); }
          }
          r[col] = v;
        });
        for (let i = 0; i < r.length; i++) if (r[i] === undefined) r[i] = "";
        rows[rn] = r;
      });
      sheets.push({ name: st.name, rows: rows.filter(Boolean) });
    }
    return sheets;
  },
  /* sheets: [{name, headers, rows, widths?}] -> Uint8Array */
  write(sheets, opts) {
    const esc = TK.xmlEsc;
    const sheetXml = (s) => {
      const all = [s.headers].concat(s.rows);
      const widths = s.widths || s.headers.map((h, i) => Math.min(60, Math.max(8, ...all.slice(0, 400).map((r) => String(r[i] === undefined || r[i] === null ? "" : typeof r[i] === "object" ? (r[i].v !== undefined ? r[i].v : "") : r[i]).length + 2))));
      let x = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">';
      x += '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>';
      x += "<cols>" + widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("") + "</cols><sheetData>";
      all.forEach((r, ri) => {
        x += `<row r="${ri + 1}">`;
        r.forEach((v, ci) => {
          const ref = TK.xlsx.colName(ci) + (ri + 1);
          const st = ri === 0 ? ' s="1"' : (s.flagCol !== undefined && ci === s.flagCol && v) ? ' s="2"' : "";
          if (v && typeof v === "object" && v.f) x += `<c r="${ref}"${st}><f>${esc(String(v.f).replace(/^=/, ""))}</f>${Number.isFinite(v.v) ? `<v>${v.v}</v>` : ""}</c>`;   // formula, computed when the file opens
          else if (typeof v === "number" && Number.isFinite(v)) x += `<c r="${ref}"${st}><v>${v}</v></c>`;
          else if (v !== null && v !== undefined && v !== "") x += `<c r="${ref}" t="inlineStr"${st}><is><t xml:space="preserve">${esc(v)}</t></is></c>`;
        });
        x += "</row>";
      });
      x += "</sheetData>";
      if (s.rows.length) x += `<autoFilter ref="A1:${TK.xlsx.colName(s.headers.length - 1)}${s.rows.length + 1}"/>`;
      x += "</worksheet>";
      return x;
    };
    const names = sheets.map((s, i) => (String(s.name || "Sheet" + (i + 1)).replace(/[\\/?*[\]:]/g, " ").slice(0, 31)) || "Sheet" + (i + 1));
    const files = [];
    files.push({ name: "[Content_Types].xml", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' + sheets.map((s, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") + "</Types>" });
    files.push({ name: "_rels/.rels", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>' });
    files.push({ name: "docProps/core.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc((opts && opts.title) || "Workbook")}</dc:title><dc:creator>SAANO tools</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>` });
    files.push({ name: "xl/workbook.xml", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>' + names.map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("") + '</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>' });
    files.push({ name: "xl/_rels/workbook.xml.rels", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' + sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join("") + `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` });
    files.push({ name: "xl/styles.xml", data: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="3"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFB42318"/><name val="Arial"/></font></fonts><fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF0E2A47"/><bgColor indexed="64"/></patternFill></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="3"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/><xf numFmtId="0" fontId="2" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>' });
    sheets.forEach((s, i) => files.push({ name: `xl/worksheets/sheet${i + 1}.xml`, data: sheetXml(s) }));
    return TK.zip.write(files);
  },
};

/* Report writers: one report model -> DOCX, PDF, PPTX, HTML. No external libraries.
   Report model: {title, subtitle, meta:[[k,v]], blocks:[{h,level}|{p}|{bullets}|{table:{headers,rows}}|{kv}|{img:{png,jpg,w,h,caption}}|{callout:{tone,text}}|{pagebreak}]} */

TK.TONES = { red: "B42318", amber: "B54708", green: "1A7F37", navy: "0E2A47", teal: "05878C", gray: "5B6573", purple: "6941C6" };

/* ---------- DOCX ---------- */
TK.docx = {
  write(rep) {
    const esc = TK.xmlEsc, media = [];
    const run = (t, o) => {
      o = o || {};
      const pr = (o.b ? "<w:b/>" : "") + (o.i ? "<w:i/>" : "") + (o.color ? `<w:color w:val="${o.color}"/>` : "") + (o.sz ? `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>` : "") + (o.mono ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : "");
      return `<w:r>${pr ? "<w:rPr>" + pr + "</w:rPr>" : ""}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
    };
    const para = (content, o) => {
      o = o || {};
      const pPr = (o.style ? `<w:pStyle w:val="${o.style}"/>` : "") + (o.shade ? `<w:shd w:val="clear" w:color="auto" w:fill="${o.shade}"/>` : "") +
        (o.border ? `<w:pBdr><w:left w:val="single" w:sz="24" w:space="8" w:color="${o.border}"/></w:pBdr>` : "") +
        (o.ind ? `<w:ind w:left="${o.ind}" w:hanging="${o.hang || 0}"/>` : "") + (o.after !== undefined ? `<w:spacing w:after="${o.after}"/>` : "") + (o.keep ? "<w:keepNext/>" : "");
      return `<w:p>${pPr ? "<w:pPr>" + pPr + "</w:pPr>" : ""}${content}</w:p>`;
    };
    let body = "";
    body += para(run(rep.title, { b: true, sz: 40, color: "0E2A47" }), { after: 60 });
    if (rep.subtitle) body += para(run(rep.subtitle, { sz: 22, color: "5B6573" }), { after: 160 });
    if (rep.meta && rep.meta.length) {
      body += TK.docx.table(["Item", "Detail"], rep.meta, { kv: true });
      body += para("", { after: 120 });
    }
    for (const b of rep.blocks || []) {
      if (b.h) body += para(run(b.h), { style: b.level === 2 ? "Heading2" : "Heading1", keep: true });
      else if (b.p) body += para(run(b.p));
      else if (b.bullets) b.bullets.forEach((x) => { body += para(run("•\t" + x), { ind: 360, hang: 360, after: 60 }); });
      else if (b.table) { body += TK.docx.table(b.table.headers, b.table.rows, b.table); body += para("", { after: 80 }); }
      else if (b.kv) { body += TK.docx.table(["Item", "Detail"], b.kv, { kv: true }); body += para("", { after: 80 }); }
      else if (b.callout) body += para(run(b.callout.text, { b: true, color: TK.TONES[b.callout.tone] || "0E2A47" }), { shade: "F2F4F7", border: TK.TONES[b.callout.tone] || "0E2A47", after: 160 });
      else if (b.code) b.code.split("\n").forEach((l) => { body += para(run(l, { mono: true, sz: 18 }), { after: 0, shade: "F5F6F8" }); });
      else if (b.pagebreak) body += '<w:p><w:r><w:br w:type="page"/></w:r></w:p>';
      else if (b.img && b.img.png) {
        const id = media.length + 1; media.push(b.img.png);
        const cx = 5900000, cy = Math.round(cx * (b.img.h / b.img.w));
        body += `<w:p><w:pPr><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Chart ${id}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="chart${id}.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImg${id}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
        if (b.img.caption) body += para(run(b.img.caption, { i: true, sz: 18, color: "5B6573" }), { after: 160 });
      }
    }
    body += para(run(rep.footer || "Made with SAANO tools · saano-io.pages.dev", { sz: 16, color: "5B6573" }));
    const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:footerReference w:type="default" r:id="rIdFtr"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="567" w:footer="567" w:gutter="0"/></w:sectPr></w:body></w:document>`;
    const footer = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:pPr><w:jc w:val="right"/></w:pPr><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="5B6573"/></w:rPr><w:t xml:space="preserve">${esc(rep.title)} · Made with SAANO tools · page </w:t></w:r><w:r><w:rPr><w:sz w:val="16"/><w:color w:val="5B6573"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/><w:sz w:val="21"/><w:szCs w:val="21"/><w:color w:val="1A1F26"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="276" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="100"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="0E2A47"/><w:sz w:val="28"/></w:rPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:color w:val="05878C"/><w:sz w:val="24"/></w:rPr></w:style><w:style w:type="table" w:styleId="Grid"><w:name w:val="Grid"/><w:tblPr><w:tblBorders><w:top w:val="single" w:sz="4" w:color="D0D5DD"/><w:left w:val="single" w:sz="4" w:color="D0D5DD"/><w:bottom w:val="single" w:sz="4" w:color="D0D5DD"/><w:right w:val="single" w:sz="4" w:color="D0D5DD"/><w:insideH w:val="single" w:sz="4" w:color="D0D5DD"/><w:insideV w:val="single" w:sz="4" w:color="D0D5DD"/></w:tblBorders><w:tblCellMar><w:left w:w="80" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style></w:styles>`;
    const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdFtr" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/>${media.map((m, i) => `<Relationship Id="rIdImg${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image${i + 1}.png"/>`).join("")}</Relationships>`;
    const files = [
      { name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
      { name: "_rels/.rels", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
      { name: "docProps/core.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(rep.title)}</dc:title><dc:creator>SAANO tools</dc:creator><dcterms:created xsi:type="dcterms:W3CDTF">${new Date().toISOString().slice(0, 19)}Z</dcterms:created></cp:coreProperties>` },
      { name: "word/document.xml", data: doc },
      { name: "word/styles.xml", data: styles },
      { name: "word/footer1.xml", data: footer },
      { name: "word/_rels/document.xml.rels", data: rels },
    ].concat(media.map((m, i) => ({ name: `word/media/image${i + 1}.png`, data: m })));
    return TK.zip.write(files);
  },
  table(headers, rows, o) {
    const esc = TK.xmlEsc;
    const cell = (v, head, flag) => {
      const shade = head ? '<w:shd w:val="clear" w:color="auto" w:fill="0E2A47"/>' : "";
      const rpr = head ? '<w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="18"/></w:rPr>' : `<w:rPr>${flag ? '<w:b/><w:color w:val="B42318"/>' : ""}<w:sz w:val="18"/></w:rPr>`;
      return `<w:tc><w:tcPr>${shade}</w:tcPr><w:p><w:pPr><w:spacing w:after="0"/></w:pPr><w:r>${rpr}<w:t xml:space="preserve">${esc(v === null || v === undefined ? "" : (typeof v === "number" ? TK.fmt(v, Number.isInteger(v) ? 0 : 2) : v))}</w:t></w:r></w:p></w:tc>`;
    };
    let x = '<w:tbl><w:tblPr><w:tblStyle w:val="Grid"/><w:tblW w:w="5000" w:type="pct"/></w:tblPr>';
    if (!(o && o.kv)) x += `<w:tr><w:trPr><w:tblHeader/></w:trPr>${headers.map((h) => cell(h, true)).join("")}</w:tr>`;
    rows.forEach((r) => { x += `<w:tr>${r.map((v, i) => cell(v, false, o && o.flagCol === i && v)).join("")}</w:tr>`; });
    return x + "</w:tbl>";
  },
};

/* ---------- PDF (A4, Helvetica, JPEG images) ---------- */
TK.pdf = (() => {
  const HV = [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584];
  const HB = [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584];
  const WIN = { "€": 0x80, "‚": 0x82, "„": 0x84, "…": 0x85, "‘": 0x91, "’": 0x92, "“": 0x93, "”": 0x94, "•": 0x95, "–": 0x96, "—": 0x97, "™": 0x99, "·": 0xb7, "×": 0xd7, "°": 0xb0, "±": 0xb1, "²": 0xb2, "³": 0xb3, "µ": 0xb5, "§": 0xa7, "©": 0xa9, "®": 0xae, "÷": 0xf7, "¼": 0xbc, "½": 0xbd, "¾": 0xbe };
  const SUB = { "→": "->", "←": "<-", "≤": "<=", "≥": ">=", "≠": "!=", "≈": "~", "✓": "OK", "✗": "X", "↑": "+", "↓": "-", α: "alpha", β: "beta", γ: "gamma", δ: "delta", ε: "epsilon", θ: "theta", κ: "kappa", λ: "lambda", μ: "u", π: "pi", ρ: "rho", σ: "sigma", Σ: "sum of ", τ: "tau", φ: "phi", ω: "omega", Ω: "ohm", "Δ": "change in ", "−": "-", " ": " ", " ": " ", " ": " " };
  const enc = (s) => {
    const out = [];
    for (const ch of String(s)) {
      if (SUB[ch]) { for (const c of SUB[ch]) out.push(c.charCodeAt(0)); continue; }
      const c = ch.charCodeAt(0);
      if (c >= 32 && c < 127) out.push(c); else if (WIN[ch]) out.push(WIN[ch]); else if (c >= 160 && c < 256) out.push(c); else out.push(63);
    }
    return out;
  };
  const width = (s, size, bold) => { const t = bold ? HB : HV; let w = 0; for (const c of enc(s)) w += c >= 32 && c < 127 ? t[c - 32] : 556; return (w * size) / 1000; };
  const pstr = (s) => "(" + enc(s).map((c) => (c === 40 || c === 41 || c === 92 ? "\\" + String.fromCharCode(c) : c < 32 || c > 126 ? "\\" + c.toString(8).padStart(3, "0") : String.fromCharCode(c))).join("") + ")";
  const wrap = (s, size, bold, maxw) => {
    const words = String(s).split(/\s+/), lines = []; let cur = "";
    for (const w of words) {
      const t = cur ? cur + " " + w : w;
      if (width(t, size, bold) <= maxw || !cur) cur = t; else { lines.push(cur); cur = w; }
      while (width(cur, size, bold) > maxw && cur.length > 4) { let k = cur.length; while (k > 1 && width(cur.slice(0, k), size, bold) > maxw) k--; lines.push(cur.slice(0, k)); cur = cur.slice(k); }
    }
    if (cur) lines.push(cur);
    return lines.length ? lines : [""];
  };
  const hex = (h) => [parseInt(h.slice(0, 2), 16) / 255, parseInt(h.slice(2, 4), 16) / 255, parseInt(h.slice(4, 6), 16) / 255].map((x) => x.toFixed(3)).join(" ");

  function write(rep) {
    const W = 595.28, H = 841.89, M = 48, CW = W - 2 * M;
    const pages = []; let ops = null, y = 0; const images = [];
    const newPage = () => { ops = []; pages.push(ops); y = H - M; };
    const ensure = (h) => { if (y - h < M + 24) newPage(); };
    const text = (s, x, yy, size, bold, color) => { ops.push(`BT /${bold ? "F2" : "F1"} ${size} Tf ${hex(color || "1A1F26")} rg ${x.toFixed(2)} ${yy.toFixed(2)} Td ${pstr(s)} Tj ET`); };
    const rect = (x, yy, w, h, fill) => { ops.push(`${hex(fill)} rg ${x.toFixed(2)} ${yy.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`); };
    const stroke = (x, yy, w, h, col) => { ops.push(`${hex(col)} RG 0.5 w ${x.toFixed(2)} ${yy.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re S`); };
    const para = (s, size, bold, color, indent) => {
      const lines = wrap(s, size, bold, CW - (indent || 0));
      for (const l of lines) { ensure(size * 1.45); y -= size * 1.35; text(l, M + (indent || 0), y, size, bold, color); }
      y -= size * 0.5;
    };
    newPage();
    // title band
    rect(0, H - 110, W, 110, "0E2A47");
    const tl = wrap(rep.title, 20, true, CW);
    let ty = H - 48; tl.slice(0, 2).forEach((l) => { text(l, M, ty, 20, true, "FFFFFF"); ty -= 24; });
    if (rep.subtitle) text(wrap(rep.subtitle, 10, false, CW)[0], M, H - 98, 10, false, "C9D5E3");
    y = H - 132;
    if (rep.meta && rep.meta.length) {
      for (const [k, v] of rep.meta) { ensure(16); y -= 13; text(String(k), M, y, 8.5, true, "5B6573"); const vl = wrap(String(v), 8.5, false, CW - 130); vl.forEach((l, i) => { if (i) { y -= 11; } text(l, M + 130, y, 8.5, false, "1A1F26"); }); }
      y -= 10;
    }
    const table = (headers, rows, o) => {
      const n = headers.length;
      const cellS = (r, i) => String(r[i] === undefined || r[i] === null ? "" : typeof r[i] === "number" ? TK.fmt(r[i], Number.isInteger(r[i]) ? 0 : 2) : r[i]);
      const wts = headers.map((h, i) => Math.max(width(String(h), 8, true), ...rows.slice(0, 60).map((r) => Math.min(220, width(cellS(r, i), 8, false)))) + 10);
      // a column never narrower than its longest word (up to 90 pt), so dates and IDs stay whole; the rest shared by need
      const mins = headers.map((h, i) => Math.min(90, Math.max(...String(h).split(/\s+/).map((w) => width(w, 8, true)), ...rows.slice(0, 60).map((r) => Math.max(0, ...cellS(r, i).split(/\s+/).map((w) => width(w, 8, false))))) + 10));
      const tot = wts.reduce((a, b) => a + b, 0); let cw;
      if (tot <= CW) cw = wts.map((w) => (w / tot) * CW);
      else { const mt = mins.reduce((a, b) => a + b, 0); if (mt >= CW) cw = mins.map((m) => (m / mt) * CW); else { const extra = wts.map((w, i) => Math.max(0, w - mins[i])); const et = extra.reduce((a, b) => a + b, 0) || 1; cw = mins.map((m, i) => m + (extra[i] / et) * (CW - mt)); } }
      const wrapCells = (cells, head) => cells.map((c, i) => wrap(c === null || c === undefined ? "" : typeof c === "number" ? TK.fmt(c, Number.isInteger(c) ? 0 : 2) : String(c), 8, head, cw[i] - 6));
      const rowH = (cells, head) => Math.max(...wrapCells(cells, head).map((l) => l.length)) * 10 + 6;
      const showHead = !(o && o.kv);
      const drawRow = (cells, head, flag) => {
        const wrapped = wrapCells(cells, head);
        const h = Math.max(...wrapped.map((l) => l.length)) * 10 + 6;
        if (y - h - 2 < M + 24) { newPage(); if (!head && showHead) drawRow(headers, true); }
        let x = M;
        if (head) rect(M, y - h, CW, h, "0E2A47");
        wrapped.forEach((ls, i) => { ls.forEach((l, k) => text(l, x + 3, y - 10 - k * 10, 8, head || (flag && o && o.flagCol === i), head ? "FFFFFF" : (flag && o && o.flagCol === i ? "B42318" : "1A1F26"))); stroke(x, y - h, cw[i], h, "D0D5DD"); x += cw[i]; });
        y -= h;
      };
      ensure((showHead ? rowH(headers, true) : 0) + (rows.length ? Math.min(rowH(rows[0], false), 200) : 0) + 4);
      if (showHead) drawRow(headers, true);
      rows.forEach((r) => drawRow(r, false, true));
      y -= 10;
    };
    const blocks = rep.blocks || [];
    const nextNeed = (nb) => { if (!nb) return 0; if (nb.img && nb.img.jpg) return Math.min(CW * (nb.img.h / nb.img.w) + 24, H - 2 * M - 120); if (nb.table || nb.kv) return 60; if (nb.callout) return 50; return 30; };
    for (let bi = 0; bi < blocks.length; bi++) {
      const b = blocks[bi];
      if (b.h) { ensure(40 + nextNeed(blocks[bi + 1])); y -= b.level === 2 ? 8 : 12; para(b.h, b.level === 2 ? 11.5 : 14, true, b.level === 2 ? "05878C" : "0E2A47"); }
      else if (b.p) para(b.p, 9.5, false);
      else if (b.bullets) b.bullets.forEach((x) => { const lines = wrap(x, 9.5, false, CW - 14); lines.forEach((l, i) => { ensure(14); y -= 13; if (!i) text("•", M + 2, y, 9.5, false, "05878C"); text(l, M + 14, y, 9.5, false); }); y -= 3; });
      else if (b.table) table(b.table.headers, b.table.rows, b.table);
      else if (b.kv) table(["Item", "Detail"], b.kv, { kv: true });
      else if (b.callout) { const col = TK.TONES[b.callout.tone] || "0E2A47"; const lines = wrap(b.callout.text, 10, true, CW - 22); const h = lines.length * 13 + 12; ensure(h + 6); rect(M, y - h, CW, h, "F2F4F7"); rect(M, y - h, 4, h, col); lines.forEach((l, i) => text(l, M + 14, y - 16 - i * 13, 10, true, col)); y -= h + 10; }
      else if (b.code) b.code.split("\n").forEach((l) => { ensure(12); y -= 11; text(l, M, y, 8, false, "344054"); });
      else if (b.pagebreak) newPage();
      else if (b.img && b.img.jpg) {
        const w = CW, h = CW * (b.img.h / b.img.w);
        ensure(h + 24);
        images.push({ data: b.img.jpg, w: b.img.w, h: b.img.h });
        ops.push(`q ${w.toFixed(2)} 0 0 ${h.toFixed(2)} ${M} ${(y - h).toFixed(2)} cm /Im${images.length} Do Q`);
        y -= h + 6;
        if (b.img.caption) para(b.img.caption, 8, false, "5B6573");
      }
    }
    // footers
    pages.forEach((p, i) => { p.push(`BT /F1 7.5 Tf ${hex("5B6573")} rg ${M} 26 Td ${pstr((rep.footer || "Made with SAANO tools · saano-io.pages.dev") + " · " + rep.title)} Tj ET`); p.push(`BT /F1 7.5 Tf ${hex("5B6573")} rg ${(W - M - 40).toFixed(2)} 26 Td ${pstr(`page ${i + 1} of ${pages.length}`)} Tj ET`); });
    // serialise
    const objs = []; const add = (s) => { objs.push(s); return objs.length; };
    const catalog = add(null), pagesId = add(null);
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const imgIds = images.map((im) => add({ stream: im.data, dict: `/Type /XObject /Subtype /Image /Width ${im.w} /Height ${im.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode` }));
    const xo = imgIds.length ? "/XObject << " + imgIds.map((id, i) => `/Im${i + 1} ${id} 0 R`).join(" ") + " >>" : "";
    const pageIds = pages.map((p) => {
      const content = add({ stream: TK.utf8(p.join("\n")), dict: "" });
      return add(`<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> ${xo} >> /Contents ${content} 0 R >>`);
    });
    objs[catalog - 1] = `<< /Type /Catalog /Pages ${pagesId} 0 R >>`;
    objs[pagesId - 1] = `<< /Type /Pages /Kids [${pageIds.map((i) => i + " 0 R").join(" ")}] /Count ${pageIds.length} >>`;
    const info = add(`<< /Title ${pstr(rep.title)} /Author (SAANO tools) /Producer (SAANO tools) >>`);
    const chunks = []; let len = 0; const push = (u) => { chunks.push(u); len += u.length; };
    push(TK.utf8("%PDF-1.4\n%âãÏÓ\n"));
    const offs = [];
    objs.forEach((o, i) => {
      offs.push(len);
      if (typeof o === "string") push(TK.utf8(`${i + 1} 0 obj\n${o}\nendobj\n`));
      else { push(TK.utf8(`${i + 1} 0 obj\n<< ${o.dict} /Length ${o.stream.length} >>\nstream\n`)); push(o.stream); push(TK.utf8("\nendstream\nendobj\n")); }
    });
    const xref = len;
    let x = `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map((o) => String(o).padStart(10, "0") + " 00000 n \n").join("");
    x += `trailer\n<< /Size ${objs.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    push(TK.utf8(x));
    const out = new Uint8Array(len); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
    return out;
  }
  return { write, width, wrap };
})();

/* ---------- PPTX (16:9; title, bullets, one picture per slide) ---------- */
TK.pptx = {
  write(deck) {
    const esc = TK.xmlEsc, E = 12700; // EMU per point
    const SW = 12192000, SH = 6858000; const media = [];
    const sp = (id, name, x, y, w, h, paras, fill) => `<p:sp><p:nvSpPr><p:cNvPr id="${id}" name="${name}"/><p:cNvSpPr txBox="1"/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom>${fill ? `<a:solidFill><a:srgbClr val="${fill}"/></a:solidFill>` : "<a:noFill/>"}</p:spPr><p:txBody><a:bodyPr wrap="square" lIns="91440" tIns="45720" rIns="91440" bIns="45720"><a:normAutofit/></a:bodyPr><a:lstStyle/>${paras}</p:txBody></p:sp>`;
    const p = (t, o) => { o = o || {}; return `<a:p>${o.bullet ? '<a:pPr marL="285750" indent="-285750"><a:buFont typeface="Arial"/><a:buChar char="•"/></a:pPr>' : ""}<a:r><a:rPr lang="en-GB" sz="${o.sz || 1800}"${o.b ? ' b="1"' : ""} dirty="0"><a:solidFill><a:srgbClr val="${o.color || "1A1F26"}"/></a:solidFill><a:latin typeface="${o.font || "Arial"}"/></a:rPr><a:t>${esc(t)}</a:t></a:r></a:p>`; };
    const slideXml = (s, idx) => {
      let shapes = "", id = 2;
      shapes += `<p:sp><p:nvSpPr><p:cNvPr id="${id++}" name="Band"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${SW}" cy="${82 * E}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom><a:solidFill><a:srgbClr val="0E2A47"/></a:solidFill><a:ln><a:noFill/></a:ln></p:spPr></p:sp>`;
      shapes += sp(id++, "Title", 36 * E, 14 * E, SW - 72 * E, 56 * E, p(s.title, { sz: 2600, b: true, color: "FFFFFF" }));
      const hasImg = s.img && s.img.png;
      const full = hasImg && s.full, textW = hasImg ? (full ? 0 : Math.round(SW * 0.36)) : SW - 72 * E;   // full: the picture takes the width, a note sits under it
      let paras = "";
      if (s.kicker) paras += p(s.kicker, { sz: 1400, b: true, color: "05878C" });
      (s.bullets || []).forEach((b) => { paras += p(b, { bullet: true, sz: s.small ? 1300 : 1600 }); });
      if (s.note) paras += p(s.note, { sz: 1200, color: "5B6573" });
      if (paras && !full) shapes += sp(id++, "Body", 36 * E, 100 * E, textW, SH - 150 * E, paras);
      if (full && s.note) shapes += sp(id++, "Note", 36 * E, SH - 74 * E, SW - 72 * E, 30 * E, p(s.note, { sz: 1200, color: "5B6573" }));
      if (hasImg) {
        media.push(s.img.png); const n = media.length;
        const maxW = full ? SW - 72 * E : SW - textW - 100 * E, maxH = SH - (full ? 182 : 150) * E;
        let w = maxW, h = Math.round(w * (s.img.h / s.img.w)); if (h > maxH) { h = maxH; w = Math.round(h * (s.img.w / s.img.h)); }
        const x = full ? Math.round((SW - w) / 2) : SW - 36 * E - w, y = (full ? 96 : 100) * E;
        shapes += `<p:pic><p:nvPicPr><p:cNvPr id="${id++}" name="Chart ${n}"/><p:cNvPicPr><a:picLocks noChangeAspect="1"/></p:cNvPicPr><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rIdImg"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr><a:xfrm><a:off x="${x}" y="${y}"/><a:ext cx="${w}" cy="${h}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></p:spPr></p:pic>`;
        s._img = n;
      }
      shapes += sp(id++, "Footer", 36 * E, SH - 40 * E, SW - 72 * E, 28 * E, p(`${deck.title} · Made with SAANO tools · ${idx + 1}`, { sz: 1000, color: "5B6573" }));
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sld>`;
    };
    const slides = deck.slides.map((s, i) => slideXml(s, i));
    const theme = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Toolkit"><a:themeElements><a:clrScheme name="Toolkit"><a:dk1><a:srgbClr val="1A1F26"/></a:dk1><a:lt1><a:srgbClr val="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="0E2A47"/></a:dk2><a:lt2><a:srgbClr val="F6F4EF"/></a:lt2><a:accent1><a:srgbClr val="05878C"/></a:accent1><a:accent2><a:srgbClr val="DB850A"/></a:accent2><a:accent3><a:srgbClr val="1C944A"/></a:accent3><a:accent4><a:srgbClr val="D1332E"/></a:accent4><a:accent5><a:srgbClr val="7345B8"/></a:accent5><a:accent6><a:srgbClr val="6B7380"/></a:accent6><a:hlink><a:srgbClr val="05878C"/></a:hlink><a:folHlink><a:srgbClr val="7345B8"/></a:folHlink></a:clrScheme><a:fontScheme name="Toolkit"><a:majorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:majorFont><a:minorFont><a:latin typeface="Arial"/><a:ea typeface=""/><a:cs typeface=""/></a:minorFont></a:fontScheme><a:fmtScheme name="Toolkit"><a:fillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:fillStyleLst><a:lnStyleLst><a:ln w="6350"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="12700"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln><a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln></a:lnStyleLst><a:effectStyleLst><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle><a:effectStyle><a:effectLst/></a:effectStyle></a:effectStyleLst><a:bgFillStyleLst><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:bgFillStyleLst></a:fmtScheme></a:themeElements></a:theme>`;
    const master = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="F6F4EF"/></a:solidFill><a:effectLst/></p:bgPr></p:bg><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/><p:sldLayoutIdLst><p:sldLayoutId id="2147483649" r:id="rId1"/></p:sldLayoutIdLst><p:txStyles><p:titleStyle><a:lvl1pPr><a:defRPr sz="2800"/></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>`;
    const layout = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1"><p:cSld name="Blank"><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr/></p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr></p:sldLayout>`;
    const rel = (items) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${items.join("")}</Relationships>`;
    const R = (id, type, target) => `<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/${type}" Target="${target}"/>`;
    const files = [];
    files.push({ name: "[Content_Types].xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/><Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/><Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/><Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/><Override PartName="/ppt/presProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presProps+xml"/><Override PartName="/ppt/viewProps.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.viewProps+xml"/><Override PartName="/ppt/tableStyles.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.tableStyles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>${slides.map((s, i) => `<Override PartName="/ppt/slides/slide${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`).join("")}</Types>` });
    files.push({ name: "_rels/.rels", data: rel([R("rId1", "officeDocument", "ppt/presentation.xml"), `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>`]) });
    files.push({ name: "docProps/core.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(deck.title)}</dc:title><dc:creator>SAANO tools</dc:creator></cp:coreProperties>` });
    files.push({ name: "ppt/presentation.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1"><p:sldMasterIdLst><p:sldMasterId id="2147483648" r:id="rId1"/></p:sldMasterIdLst><p:sldIdLst>${slides.map((s, i) => `<p:sldId id="${256 + i}" r:id="rId${i + 2}"/>`).join("")}</p:sldIdLst><p:sldSz cx="${SW}" cy="${SH}"/><p:notesSz cx="6858000" cy="9144000"/><p:defaultTextStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:defaultTextStyle></p:presentation>` });
    const prRels = [R("rId1", "slideMaster", "slideMasters/slideMaster1.xml")].concat(slides.map((s, i) => R(`rId${i + 2}`, "slide", `slides/slide${i + 1}.xml`)));
    prRels.push(R(`rId${slides.length + 2}`, "presProps", "presProps.xml"), R(`rId${slides.length + 3}`, "viewProps", "viewProps.xml"), R(`rId${slides.length + 4}`, "theme", "theme/theme1.xml"), R(`rId${slides.length + 5}`, "tableStyles", "tableStyles.xml"));
    files.push({ name: "ppt/_rels/presentation.xml.rels", data: rel(prRels) });
    files.push({ name: "ppt/presProps.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:presentationPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"/>` });
    files.push({ name: "ppt/viewProps.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<p:viewPr xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main"><p:normalViewPr><p:restoredLeft sz="15620"/><p:restoredTop sz="94660"/></p:normalViewPr><p:gridSpacing cx="76200" cy="76200"/></p:viewPr>` });
    files.push({ name: "ppt/tableStyles.xml", data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<a:tblStyleLst xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" def="{5C22544A-7EE6-4342-B048-85BDC9FD1C3A}"/>` });
    files.push({ name: "ppt/theme/theme1.xml", data: theme });
    files.push({ name: "ppt/slideMasters/slideMaster1.xml", data: master });
    files.push({ name: "ppt/slideMasters/_rels/slideMaster1.xml.rels", data: rel([R("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"), R("rId2", "theme", "../theme/theme1.xml")]) });
    files.push({ name: "ppt/slideLayouts/slideLayout1.xml", data: layout });
    files.push({ name: "ppt/slideLayouts/_rels/slideLayout1.xml.rels", data: rel([R("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")]) });
    deck.slides.forEach((s, i) => {
      files.push({ name: `ppt/slides/slide${i + 1}.xml`, data: slides[i] });
      const r = [R("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml")];
      if (s._img) r.push(R("rIdImg", "image", `../media/image${s._img}.png`));
      files.push({ name: `ppt/slides/_rels/slide${i + 1}.xml.rels`, data: rel(r) });
    });
    media.forEach((m, i) => files.push({ name: `ppt/media/image${i + 1}.png`, data: m }));
    return TK.zip.write(files);
  },
};

/* ---------- HTML report (self-contained) ---------- */
TK.htmlReport = (rep, imgs) => {
  const e = TK.esc; let b = "";
  for (const x of rep.blocks || []) {
    if (x.h) b += `<h${x.level === 2 ? 3 : 2}>${e(x.h)}</h${x.level === 2 ? 3 : 2}>`;
    else if (x.p) b += `<p>${e(x.p)}</p>`;
    else if (x.bullets) b += "<ul>" + x.bullets.map((y) => `<li>${e(y)}</li>`).join("") + "</ul>";
    else if (x.table || x.kv) { const t = x.table || { headers: ["Item", "Detail"], rows: x.kv, kv: true }; b += '<div class="t"><table>' + (t.kv ? "" : "<thead><tr>" + t.headers.map((h) => `<th>${e(h)}</th>`).join("") + "</tr></thead>") + "<tbody>" + t.rows.map((r) => "<tr>" + r.map((v, i) => `<td${t.flagCol === i && v ? ' class="f"' : ""}>${e(typeof v === "number" ? TK.fmt(v, Number.isInteger(v) ? 0 : 2) : v)}</td>`).join("") + "</tr>").join("") + "</tbody></table></div>"; }
    else if (x.callout) b += `<div class="c ${e(x.callout.tone || "navy")}">${e(x.callout.text)}</div>`;
    else if (x.code) b += `<pre>${e(x.code)}</pre>`;
    else if (x.svg) b += `<figure class="sv">${TK.resolveSvg(x.svg)}<figcaption>${e(x.caption || "")}</figcaption></figure>`;
    else if (x.tiles) b += '<div class="tl">' + x.tiles.map((t) => `<div class="ti ${e(t.state || "")}"><div class="k">${e(t.k)}</div><div class="v">${e(t.v)}</div>${t.d ? `<div class="d">${e(t.d)}</div>` : ""}</div>`).join("") + "</div>";
    else if (x.img && x.img.dataUrl) b += `<figure><img src="${x.img.dataUrl}" alt="${e(x.img.caption || "chart")}"><figcaption>${e(x.img.caption || "")}</figcaption></figure>`;
  }
  const meta = (rep.meta || []).map(([k, v]) => `<tr><th>${e(k)}</th><td>${e(v)}</td></tr>`).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${e(rep.title)}</title><style>
:root{--bg:#F6F4EF;--fg:#1A1F26;--navy:#002D42;--teal:#078691;--line:#D0D5DD;--muted:#5B6573;--red:#B42318;--amber:#896A06;--green:#0B7F4B}
@media (prefers-color-scheme:dark){:root{--bg:#0F151C;--fg:#E7EBF0;--navy:#94C6E3;--teal:#4DC4D0;--line:#2C3845;--muted:#9AA6B4;--red:#F97066;--amber:#EDB911;--green:#47CD89;color-scheme:dark}}
body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.55 system-ui,-apple-system,Segoe UI,Roboto,Arial,sans-serif}
main{max-width:920px;margin:0 auto;padding:32px 20px 60px}
header{border-bottom:3px solid var(--teal);padding-bottom:14px;margin-bottom:18px}
h1{font-size:26px;margin:0 0 4px;color:var(--navy)}h2{font-size:19px;margin:28px 0 8px;color:var(--navy)}h3{font-size:16px;margin:20px 0 6px;color:var(--teal)}
.sub{color:var(--muted)}table{border-collapse:collapse;width:100%;font-size:13px;font-variant-numeric:tabular-nums}th,td{border:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}thead th{background:var(--navy);color:var(--bg)}
.t{overflow-x:auto;margin:8px 0 14px}.meta th{width:180px;color:var(--muted);font-weight:600}.f{color:var(--red);font-weight:700}
.c{border-left:5px solid var(--navy);background:color-mix(in srgb,var(--line) 35%,transparent);padding:10px 14px;margin:12px 0;font-weight:600}.c.red{border-color:var(--red);color:var(--red)}.c.amber{border-color:var(--amber);color:var(--amber)}.c.green{border-color:var(--green);color:var(--green)}
figure{margin:14px 0}img{max-width:100%;border:1px solid var(--line);background:#fff}figcaption{color:var(--muted);font-size:12px}pre{background:color-mix(in srgb,var(--line) 30%,transparent);padding:10px;overflow-x:auto;font-size:12px}
footer{margin-top:36px;color:var(--muted);font-size:12px;border-top:1px solid var(--line);padding-top:10px}
.sv svg{width:100%;height:auto;background:#fff;border:1px solid var(--line);border-radius:10px;padding:8px;box-sizing:border-box}
.tl{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:12px 0}.ti{border:1px solid var(--line);border-top:4px solid var(--teal);border-radius:10px;padding:10px 12px;background:color-mix(in srgb,var(--bg) 60%,#fff)}.ti.bad{border-top-color:var(--red)}.ti.good{border-top-color:var(--green)}.ti.warn{border-top-color:var(--amber)}.ti .k{font-size:12px;color:var(--muted)}.ti .v{font-size:24px;font-weight:800}.ti .d{font-size:12px;font-weight:600}.ti.bad .d{color:var(--red)}.ti.good .d{color:var(--green)}
</style></head><body><main><header><h1>${e(rep.title)}</h1>${rep.subtitle ? `<div class="sub">${e(rep.subtitle)}</div>` : ""}</header>${meta ? `<div class="t"><table class="meta"><tbody>${meta}</tbody></table></div>` : ""}${b}<footer>${e(rep.footer || "Made with SAANO tools · saano-io.pages.dev")}</footer></main></body></html>`;
};

/* PCAP / PCAPNG reading and writing, link/IP/UDP/TCP/SCTP dissection, and protocol decoding
   (SIP, Diameter, GTPv2-C, PFCP, NGAP/S1AP procedure level, DNS). Packet generator for sample captures. */

TK.pcap = {};

/* ---------- read ---------- */
TK.pcap.read = function (buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length < 24) throw new Error("File too short to be a capture.");
  const m = dv.getUint32(0, false);
  const pk = [];
  if (m === 0xa1b2c3d4 || m === 0xd4c3b2a1 || m === 0xa1b23c4d || m === 0x4d3cb2a1) {
    const le = m === 0xd4c3b2a1 || m === 0x4d3cb2a1, ns = m === 0xa1b23c4d || m === 0x4d3cb2a1;
    const link = dv.getUint32(20, le);
    let p = 24; let truncated = false;
    while (p + 16 <= u8.length) {
      const s = dv.getUint32(p, le), f = dv.getUint32(p + 4, le), incl = dv.getUint32(p + 8, le), orig = dv.getUint32(p + 12, le);
      if (p + 16 + incl > u8.length) { truncated = true; break; }
      pk.push({ t: s * 1000 + (ns ? f / 1e6 : f / 1e3), link, data: u8.subarray(p + 16, p + 16 + incl), orig });
      p += 16 + incl;
    }
    return { format: "pcap", link, packets: pk, truncated, nanos: ns };
  }
  if (m === 0x0a0d0d0a) {
    let p = 0, le = true; const ifs = []; let truncated = false;
    while (p + 12 <= u8.length) {
      const type0 = dv.getUint32(p, true);
      if (type0 === 0x0a0d0d0a) { const bom = dv.getUint32(p + 8, true); le = bom === 0x1a2b3c4d; ifs.length = 0; }
      const type = dv.getUint32(p, le), len = dv.getUint32(p + 4, le);
      if (len < 12 || p + len > u8.length) { truncated = true; break; }
      if (type === 1) {
        const link = dv.getUint16(p + 8, le); let res = 1e-6;
        let o = p + 16;
        while (o + 4 <= p + len - 4) {
          const code = dv.getUint16(o, le), ol = dv.getUint16(o + 2, le);
          if (code === 0) break;
          if (code === 9 && ol >= 1) { const v = u8[o + 4]; res = v & 0x80 ? Math.pow(2, -(v & 0x7f)) : Math.pow(10, -(v & 0x7f)); }
          o += 4 + ((ol + 3) & ~3);
        }
        ifs.push({ link, res });
      } else if (type === 6) {
        const id = dv.getUint32(p + 8, le), hi = dv.getUint32(p + 12, le), lo = dv.getUint32(p + 16, le), cap = dv.getUint32(p + 20, le), orig = dv.getUint32(p + 24, le);
        const ifc = ifs[id] || { link: 1, res: 1e-6 };
        const ticks = hi * 4294967296 + lo;
        pk.push({ t: ticks * ifc.res * 1000, link: ifc.link, data: u8.subarray(p + 28, p + 28 + cap), orig, ifid: id });
      } else if (type === 3) {
        const orig = dv.getUint32(p + 8, le); const ifc = ifs[0] || { link: 1 };
        pk.push({ t: NaN, link: ifc.link, data: u8.subarray(p + 12, p + 12 + Math.min(orig, len - 16)), orig });
      } else if (type === 2) {
        const id = dv.getUint16(p + 8, le), hi = dv.getUint32(p + 12, le), lo = dv.getUint32(p + 16, le), cap = dv.getUint32(p + 20, le);
        const ifc = ifs[id] || { link: 1, res: 1e-6 };
        pk.push({ t: (hi * 4294967296 + lo) * ifc.res * 1000, link: ifc.link, data: u8.subarray(p + 28, p + 28 + cap) });
      }
      p += len;
    }
    return { format: "pcapng", link: ifs[0] ? ifs[0].link : 1, packets: pk, truncated };
  }
  throw new Error("Not a PCAP or PCAPNG capture (unknown magic number).");
};

/* ---------- integrity: what a capture is missing ---------- */
TK.pcap.integrity = function (cap, top) {
  const pk = cap.packets; const ts = pk.map((p) => p.t).filter(Number.isFinite);
  const r = { packets: pk.length, start: ts.length ? ts.reduce((m, x) => Math.min(m, x), Infinity) : NaN, end: ts.length ? ts.reduce((m, x) => Math.max(m, x), -Infinity) : NaN, truncatedTail: !!cap.truncated, snapCut: 0, outOfOrder: 0, noTime: pk.length - ts.length, gaps: [] };
  let prev = null; const gaps = [];
  pk.forEach((p, i) => {
    if (p.orig !== undefined && p.data.length < p.orig) r.snapCut++;
    if (!Number.isFinite(p.t)) return;
    if (prev !== null) { if (p.t < prev.t) r.outOfOrder++; else gaps.push({ from: prev.t, to: p.t, ms: p.t - prev.t, after: prev.i + 1 }); }
    prev = { t: p.t, i };
  });
  r.gaps = gaps.sort((a, b) => b.ms - a.ms).slice(0, top || 3);
  r.lastPacket = pk.length; r.lastTime = r.end;
  r.lines = [];
  if (r.truncatedTail) r.lines.push(`File ends inside packet ${TK.fmt(pk.length + 1)}: everything after ${Number.isFinite(r.end) ? TK.fmtTime(r.end, { sec: true, ms: true }) : "the last whole packet"} is missing.`);
  if (r.snapCut) r.lines.push(`${TK.fmt(r.snapCut)} packet(s) cut by the capture snap length: their payload is incomplete and decoded only as far as it goes.`);
  if (r.outOfOrder) r.lines.push(`${TK.fmt(r.outOfOrder)} packet(s) with a timestamp earlier than the one before: probes merged without sorting; messages are re-sorted by time.`);
  if (r.noTime) r.lines.push(`${TK.fmt(r.noTime)} packet(s) without a timestamp (simple packet blocks): kept, but left out of timing.`);
  return r;
};

/* ---------- write (classic pcap, microseconds) ---------- */
TK.pcap.write = function (packets, link) {
  const total = 24 + packets.reduce((s, p) => s + 16 + p.data.length, 0);
  const out = new Uint8Array(total), dv = new DataView(out.buffer);
  dv.setUint32(0, 0xa1b2c3d4, true); dv.setUint16(4, 2, true); dv.setUint16(6, 4, true); dv.setUint32(16, 262144, true); dv.setUint32(20, link === undefined ? 1 : link, true);
  let p = 24;
  for (const k of packets) {
    const t = Number.isFinite(k.t) ? k.t : 0, s = Math.floor(t / 1000), us = Math.round((t - s * 1000) * 1000);
    dv.setUint32(p, s, true); dv.setUint32(p + 4, us, true); dv.setUint32(p + 8, k.data.length, true); dv.setUint32(p + 12, k.orig || k.data.length, true);
    out.set(k.data, p + 16); p += 16 + k.data.length;
  }
  return out;
};

/* ---------- dissect link / network / transport ---------- */
TK.pcap.ip4 = (u8, o) => `${u8[o]}.${u8[o + 1]}.${u8[o + 2]}.${u8[o + 3]}`;
TK.pcap.ip6 = (u8, o) => {
  const g = []; for (let i = 0; i < 16; i += 2) g.push(((u8[o + i] << 8) | u8[o + i + 1]).toString(16));
  return g.join(":").replace(/(^|:)0(:0)+(:|$)/, "::").replace(/:{3,}/, "::");
};
TK.pcap.dissect = function (pkt) {
  const d = pkt.data, dv = new DataView(d.buffer, d.byteOffset, d.byteLength);
  let o = 0, et = 0;
  const L = pkt.link;
  if (L === 1) { if (d.length < 14) return null; et = dv.getUint16(12); o = 14; while ((et === 0x8100 || et === 0x88a8) && o + 4 <= d.length) { et = dv.getUint16(o + 2); o += 4; } }
  else if (L === 113) { if (d.length < 16) return null; et = dv.getUint16(14); o = 16; }
  else if (L === 276) { if (d.length < 20) return null; et = dv.getUint16(0); o = 20; }
  else if (L === 101 || L === 12 || L === 14) { et = (d[0] >> 4) === 6 ? 0x86dd : 0x0800; o = 0; }
  else if (L === 228) { et = 0x0800; o = 0; } else if (L === 229) { et = 0x86dd; o = 0; }
  else if (L === 0 || L === 108) { const fam = dv.getUint32(0, true); et = fam === 2 ? 0x0800 : 0x86dd; o = 4; }
  else return { unsupported: "link type " + L };
  let src, dst, proto, end;
  if (et === 0x0800) {
    if (o + 20 > d.length) return null;
    const ihl = (d[o] & 15) * 4, tot = dv.getUint16(o + 2), frag = dv.getUint16(o + 6);
    proto = d[o + 9]; src = TK.pcap.ip4(d, o + 12); dst = TK.pcap.ip4(d, o + 16);
    end = Math.min(d.length, o + (tot || d.length - o));
    const mf = !!(frag & 0x2000), foff = (frag & 0x1fff) * 8;
    if (mf || foff) return { src, dst, proto, fragment: true, fid: dv.getUint16(o + 4), foff, mf, fdata: d.subarray(o + ihl, end) };
    o += ihl;
  } else if (et === 0x86dd) {
    if (o + 40 > d.length) return null;
    proto = d[o + 6]; src = TK.pcap.ip6(d, o + 8); dst = TK.pcap.ip6(d, o + 24);
    end = Math.min(d.length, o + 40 + dv.getUint16(o + 4)); o += 40;
    while ([0, 43, 60, 44].includes(proto) && o + 8 <= end) { const nh = d[o]; const hl = proto === 44 ? 8 : (d[o + 1] + 1) * 8; if (proto === 44 && (dv.getUint16(o + 2) & 0xfff8)) return { src, dst, proto: nh, fragment: true }; proto = nh; o += hl; }
  } else return { other: "ethertype 0x" + et.toString(16) };
  return TK.pcap.l4({ src, dst, proto }, d, o, end);
};
TK.pcap.l4 = function (r, d, o, end) {
  const dv = new DataView(d.buffer, d.byteOffset, d.byteLength); const proto = r.proto;
  if (proto === 17 && o + 8 <= end) { r.l4 = "UDP"; r.sport = dv.getUint16(o); r.dport = dv.getUint16(o + 2); r.payload = d.subarray(o + 8, end); }
  else if (proto === 6 && o + 20 <= end) { r.l4 = "TCP"; r.sport = dv.getUint16(o); r.dport = dv.getUint16(o + 2); r.seq = dv.getUint32(o + 4); r.flags = d[o + 13]; const off = (d[o + 12] >> 4) * 4; r.payload = d.subarray(o + off, end); }
  else if (proto === 132 && o + 12 <= end) {
    r.l4 = "SCTP"; r.sport = dv.getUint16(o); r.dport = dv.getUint16(o + 2); r.chunks = [];
    let c = o + 12;
    while (c + 4 <= end) {
      const ty = d[c], fl = d[c + 1], ln = dv.getUint16(c + 2); if (ln < 4) break;
      if (ty === 0 && ln >= 16) r.chunks.push({ tsn: dv.getUint32(c + 4), sid: dv.getUint16(c + 8), ppid: dv.getUint32(c + 12), flags: fl, data: d.subarray(c + 16, Math.min(end, c + ln)) });
      else r.chunks.push({ type: ty });
      c += (ln + 3) & ~3;
    }
  } else r.l4 = "IP proto " + proto;
  return r;
};

/* ---------- application decoders ---------- */
const SIP_METHODS = /^(INVITE|ACK|BYE|CANCEL|REGISTER|OPTIONS|PRACK|UPDATE|INFO|SUBSCRIBE|NOTIFY|REFER|MESSAGE|PUBLISH) [^ ]+ SIP\/2\.0/;
TK.sip = {
  is(u8) { const s = TK.decodeText(u8.subarray(0, 24)); return /^SIP\/2\.0 \d{3}/.test(s) || /^(INVITE|ACK|BYE|CANCEL|REGISTER|OPTIONS|PRACK|UPDATE|INFO|SUBSCRIBE|NOTIFY|REFER|MESSAGE|PUBLISH) /.test(s); },
  parse(text) {
    const he = text.indexOf("\r\n\r\n"); const head = he >= 0 ? text.slice(0, he) : text;
    const lines = head.split(/\r?\n/); const first = lines[0];
    const hdr = {};
    for (let i = 1; i < lines.length; i++) {
      const m = /^([\w-]+)\s*:\s*(.*)$/.exec(lines[i]); if (!m) continue;
      const k = TK.sip.compact[m[1].toLowerCase()] || m[1].toLowerCase();
      (hdr[k] = hdr[k] || []).push(m[2]);
    }
    const g = (k) => (hdr[k] ? hdr[k][0] : "");
    let req = null, status = null, reason = "";
    const sm = /^SIP\/2\.0 (\d{3}) ?(.*)$/.exec(first);
    if (sm) { status = Number(sm[1]); reason = sm[2]; } else { const rm = SIP_METHODS.exec(first); req = rm ? rm[1] : first.split(" ")[0]; }
    const cseq = g("cseq"); const cm = /(\d+)\s+(\w+)/.exec(cseq);
    return { req, status, reason, callId: g("call-id"), cseq: cm ? Number(cm[1]) : null, method: cm ? cm[2] : req, from: g("from"), to: g("to"), reasonHdr: (hdr["reason"] || []).join(", "), ua: g("user-agent") || g("server"), pai: g("p-asserted-identity"), headers: hdr, len: Number(g("content-length") || 0), headLen: he >= 0 ? he + 4 : text.length };
  },
  compact: { i: "call-id", f: "from", t: "to", m: "contact", v: "via", l: "content-length", c: "content-type", k: "supported", e: "content-encoding", s: "subject", o: "event", r: "refer-to", u: "allow-events", x: "session-expires" },
};

/* Diameter */
TK.diam = {
  cmd: { 257: ["CER", "CEA"], 280: ["DWR", "DWA"], 282: ["DPR", "DPA"], 258: ["RAR", "RAA"], 271: ["ACR", "ACA"], 272: ["CCR", "CCA"], 274: ["ASR", "ASA"], 275: ["STR", "STA"], 265: ["AAR", "AAA"], 316: ["ULR", "ULA"], 317: ["CLR", "CLA"], 318: ["AIR", "AIA"], 319: ["IDR", "IDA"], 320: ["DSR", "DSA"], 321: ["PUR", "PUA"], 322: ["RSR", "RSA"], 323: ["NOR", "NOA"], 300: ["UAR", "UAA"], 301: ["SAR", "SAA"], 302: ["LIR", "LIA"], 303: ["MAR", "MAA"], 304: ["RTR", "RTA"], 305: ["PPR", "PPA"], 306: ["UDR", "UDA"], 308: ["SNR", "SNA"], 309: ["PNR", "PNA"] },
  app: { 0: "Base", 3: "Accounting", 4: "Credit control (Gy/Ro)", 16777216: "Cx", 16777217: "Sh", 16777236: "Rx", 16777238: "Gx", 16777251: "S6a/S6d", 16777267: "S9", 16777272: "S6b" },
  ccType: { 1: "Initial", 2: "Update", 3: "Termination", 4: "Event" },
  isHeader(u8) { if (u8.length < 20 || u8[0] !== 1) return false; const len = (u8[1] << 16) | (u8[2] << 8) | u8[3]; return len >= 20 && len % 4 === 0 && len <= 1 << 20; },
  parse(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const len = (u8[1] << 16) | (u8[2] << 8) | u8[3], flags = u8[4], code = (u8[5] << 16) | (u8[6] << 8) | u8[7];
    const msg = { len, req: !!(flags & 0x80), proxiable: !!(flags & 0x40), error: !!(flags & 0x20), code, app: dv.getUint32(8), hbh: dv.getUint32(12), e2e: dv.getUint32(16), avps: [] };
    msg.avps = TK.diam.avps(u8, 20, Math.min(len, u8.length));
    const find = (c, list) => { for (const a of list || msg.avps) { if (a.code === c) return a; } return null; };
    const str = (a) => (a ? TK.decodeText(a.data) : "");
    const u32 = (a) => (a && a.data.length >= 4 ? new DataView(a.data.buffer, a.data.byteOffset).getUint32(0) : null);
    msg.sessionId = str(find(263)); msg.originHost = str(find(264)); msg.originRealm = str(find(296)); msg.destRealm = str(find(283)); msg.destHost = str(find(293));
    msg.resultCode = u32(find(268));
    const er = find(297); if (er) { const sub = TK.diam.avps(er.data, 0, er.data.length); msg.expResult = u32(find(298, sub)); msg.expVendor = u32(find(266, sub)); }
    const ccrt = find(416); if (ccrt) msg.ccType = u32(ccrt);
    const ccrn = find(415); if (ccrn) msg.ccNum = u32(ccrn);
    const mscc = msg.avps.filter((a) => a.code === 456).map((a) => { const sub = TK.diam.avps(a.data, 0, a.data.length); return { rg: u32(find(432, sub)), rc: u32(find(268, sub)) }; });
    if (mscc.length) msg.mscc = mscc;
    const un = find(1); if (un) msg.userName = str(un);
    const sid = find(443); if (sid) { const sub = TK.diam.avps(sid.data, 0, sid.data.length); msg.subscriptionId = str(find(444, sub)); msg.subscriptionType = u32(find(450, sub)); }
    const pair = TK.diam.cmd[code]; msg.name = pair ? pair[msg.req ? 0 : 1] : (msg.req ? "Request " : "Answer ") + code;
    msg.appName = TK.diam.app[msg.app] || "App " + msg.app;
    return msg;
  },
  avps(u8, start, end) {
    const out = []; let p = start;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    while (p + 8 <= end) {
      const code = dv.getUint32(p), flags = u8[p + 4], len = (u8[p + 5] << 16) | (u8[p + 6] << 8) | u8[p + 7];
      if (len < 8 || p + len > end) break;
      const vend = flags & 0x80; const hl = vend ? 12 : 8;
      out.push({ code, flags, vendor: vend ? dv.getUint32(p + 8) : 0, data: u8.subarray(p + hl, p + len), off: p + hl });
      p += (len + 3) & ~3;
    }
    return out;
  },
};

/* GTPv2-C */
TK.gtp2 = {
  names: { 1: "Echo Request", 2: "Echo Response", 32: "Create Session Request", 33: "Create Session Response", 34: "Modify Bearer Request", 35: "Modify Bearer Response", 36: "Delete Session Request", 37: "Delete Session Response", 64: "Modify Bearer Command", 65: "Modify Bearer Failure Indication", 66: "Delete Bearer Command", 67: "Delete Bearer Failure Indication", 68: "Bearer Resource Command", 69: "Bearer Resource Failure Indication", 95: "Create Bearer Request", 96: "Create Bearer Response", 97: "Update Bearer Request", 98: "Update Bearer Response", 99: "Delete Bearer Request", 100: "Delete Bearer Response", 128: "Identification Request", 129: "Identification Response", 130: "Context Request", 131: "Context Response", 132: "Context Acknowledge", 133: "Forward Relocation Request", 134: "Forward Relocation Response", 149: "Detach Notification", 150: "Detach Acknowledge", 162: "Suspend Notification", 163: "Suspend Acknowledge", 164: "Resume Notification", 165: "Resume Acknowledge", 170: "Release Access Bearers Request", 171: "Release Access Bearers Response", 176: "Downlink Data Notification", 177: "Downlink Data Notification Acknowledge" },
  respOf: { 1: 2, 32: 33, 34: 35, 36: 37, 95: 96, 97: 98, 99: 100, 128: 129, 130: 131, 133: 134, 149: 150, 162: 163, 164: 165, 170: 171, 176: 177 },
  is(u8) { return u8.length >= 8 && (u8[0] >> 5) === 2; },
  parse(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const T = !!(u8[0] & 0x08), type = u8[1], len = dv.getUint16(2);
    let o = 4, teid = null; if (T) { teid = dv.getUint32(4); o = 8; }
    const seq = (u8[o] << 16) | (u8[o + 1] << 8) | u8[o + 2]; o += 4;
    const msg = { type, name: TK.gtp2.names[type] || "GTPv2 message " + type, teid, seq, ies: [] };
    const end = Math.min(u8.length, 4 + len);
    msg.ies = TK.gtp2.ies(u8, o, end);
    const cause = msg.ies.find((x) => x.type === 2); if (cause) msg.cause = cause.data[0];
    const bc = msg.ies.filter((x) => x.type === 93).map((x) => { const sub = TK.gtp2.ies(x.data, 0, x.data.length); const c = sub.find((y) => y.type === 2); const e = sub.find((y) => y.type === 73); return { cause: c ? c.data[0] : null, ebi: e ? e.data[0] & 15 : null }; });
    if (bc.length) msg.bearers = bc;
    const apn = msg.ies.find((x) => x.type === 71); if (apn) msg.apn = TK.gtp2.labels(apn.data);
    const imsi = msg.ies.find((x) => x.type === 1); if (imsi) msg.imsi = TK.gtp2.tbcd(imsi.data);
    const rat = msg.ies.find((x) => x.type === 82); if (rat) msg.rat = rat.data[0];
    return msg;
  },
  ies(u8, start, end) {
    const out = []; let p = start;
    while (p + 4 <= end) { const type = u8[p], len = (u8[p + 1] << 8) | u8[p + 2], inst = u8[p + 3] & 15; if (p + 4 + len > end) break; out.push({ type, inst, data: u8.subarray(p + 4, p + 4 + len), off: p + 4 }); p += 4 + len; }
    return out;
  },
  tbcd(u8) { let s = ""; for (const b of u8) { const lo = b & 15, hi = b >> 4; if (lo < 10) s += lo; if (hi < 10) s += hi; } return s; },
  labels(u8) { const out = []; let p = 0; while (p < u8.length) { const n = u8[p]; out.push(TK.decodeText(u8.subarray(p + 1, p + 1 + n))); p += n + 1; } return out.join("."); },
};

/* PFCP */
TK.pfcp = {
  names: { 1: "Heartbeat Request", 2: "Heartbeat Response", 3: "PFD Management Request", 4: "PFD Management Response", 5: "Association Setup Request", 6: "Association Setup Response", 7: "Association Update Request", 8: "Association Update Response", 9: "Association Release Request", 10: "Association Release Response", 11: "Version Not Supported Response", 12: "Node Report Request", 13: "Node Report Response", 14: "Session Set Deletion Request", 15: "Session Set Deletion Response", 50: "Session Establishment Request", 51: "Session Establishment Response", 52: "Session Modification Request", 53: "Session Modification Response", 54: "Session Deletion Request", 55: "Session Deletion Response", 56: "Session Report Request", 57: "Session Report Response" },
  is(u8) { return u8.length >= 8 && (u8[0] >> 5) === 1; },
  parse(u8) {
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const S = !!(u8[0] & 1), type = u8[1], len = dv.getUint16(2);
    let o = 4, seid = null; if (S) { seid = dv.getUint32(4) * 4294967296 + dv.getUint32(8); o = 12; }
    const seq = (u8[o] << 16) | (u8[o + 1] << 8) | u8[o + 2]; o += 4;
    const end = Math.min(u8.length, 4 + len); const ies = [];
    let p = o; while (p + 4 <= end) { const t = dv.getUint16(p), l = dv.getUint16(p + 2); if (p + 4 + l > end) break; ies.push({ type: t, data: u8.subarray(p + 4, p + 4 + l) }); p += 4 + l; }
    const msg = { type, name: TK.pfcp.names[type] || "PFCP message " + type, seid, seq, ies, req: type < 50 ? type % 2 === 1 && type !== 11 : type % 2 === 0 };
    const c = ies.find((x) => x.type === 19); if (c) msg.cause = c.data[0];
    const nid = ies.find((x) => x.type === 60); if (nid) { const t = nid.data[0] & 15; msg.nodeId = t === 0 ? Array.from(nid.data.subarray(1, 5)).join(".") : t === 2 ? TK.gtp2.labels(nid.data.subarray(1)) : "node"; }
    return msg;
  },
};

/* NGAP / S1AP (APER): PDU type and procedure code only */
TK.ap = {
  ngap: ["AMFConfigurationUpdate", "AMFStatusIndication", "CellTrafficTrace", "DeactivateTrace", "DownlinkNASTransport", "DownlinkNonUEAssociatedNRPPaTransport", "DownlinkRANConfigurationTransfer", "DownlinkRANStatusTransfer", "DownlinkUEAssociatedNRPPaTransport", "ErrorIndication", "HandoverCancel", "HandoverNotification", "HandoverPreparation", "HandoverResourceAllocation", "InitialContextSetup", "InitialUEMessage", "LocationReportingControl", "LocationReportingFailureIndication", "LocationReport", "NASNonDeliveryIndication", "NGReset", "NGSetup", "OverloadStart", "OverloadStop", "Paging", "PathSwitchRequest", "PDUSessionResourceModify", "PDUSessionResourceModifyIndication", "PDUSessionResourceRelease", "PDUSessionResourceSetup", "PDUSessionResourceNotify", "PrivateMessage", "PWSCancel", "PWSFailureIndication", "PWSRestartIndication", "RANConfigurationUpdate", "RerouteNASRequest", "RRCInactiveTransitionReport", "TraceFailureIndication", "TraceStart", "UEContextModification", "UEContextRelease", "UEContextReleaseRequest", "UERadioCapabilityCheck", "UERadioCapabilityInfoIndication", "UETNLABindingRelease", "UplinkNASTransport", "UplinkNonUEAssociatedNRPPaTransport", "UplinkRANConfigurationTransfer", "UplinkRANStatusTransfer", "UplinkUEAssociatedNRPPaTransport", "WriteReplaceWarning"],
  s1ap: ["HandoverPreparation", "HandoverResourceAllocation", "HandoverNotification", "PathSwitchRequest", "HandoverCancel", "E-RABSetup", "E-RABModify", "E-RABRelease", "E-RABReleaseIndication", "InitialContextSetup", "Paging", "DownlinkNASTransport", "InitialUEMessage", "UplinkNASTransport", "Reset", "ErrorIndication", "NASNonDeliveryIndication", "S1Setup", "UEContextReleaseRequest", "DownlinkS1cdma2000tunnelling", "UplinkS1cdma2000tunnelling", "UEContextModification", "UECapabilityInfoIndication", "UEContextRelease", "eNBStatusTransfer", "MMEStatusTransfer", "DeactivateTrace", "TraceStart", "TraceFailureIndication", "ENBConfigurationUpdate", "MMEConfigurationUpdate", "LocationReportingControl", "LocationReportingFailureIndication", "LocationReport", "OverloadStart", "OverloadStop", "WriteReplaceWarning", "eNBDirectInformationTransfer", "MMEDirectInformationTransfer", "PrivateMessage", "eNBConfigurationTransfer", "MMEConfigurationTransfer", "CellTrafficTrace", "Kill", "DownlinkUEAssociatedLPPaTransport"],
  parse(u8, which) {
    if (u8.length < 2) return null;
    const pdu = (u8[0] >> 5) & 3, proc = u8[1];
    const kind = ["Initiating", "Successful outcome", "Unsuccessful outcome"][pdu] || "PDU";
    const list = which === "NGAP" ? TK.ap.ngap : TK.ap.s1ap;
    const nm = list[proc] || "procedure " + proc;
    return { pdu, proc, procName: nm, name: nm + (pdu === 0 ? "" : pdu === 1 ? " · success" : " · failure"), fail: pdu === 2, kind };
  },
};

/* DNS (header, first question, rcode) */
TK.dns = {
  parse(u8) {
    if (u8.length < 12) return null;
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    const id = dv.getUint16(0), fl = dv.getUint16(2), qd = dv.getUint16(4), an = dv.getUint16(6);
    let p = 12, name = []; let guard = 0;
    while (p < u8.length && u8[p] && guard++ < 64) { const n = u8[p]; if (n >= 192) { p += 2; break; } name.push(TK.decodeText(u8.subarray(p + 1, p + 1 + n))); p += n + 1; }
    const qtype = p + 2 < u8.length ? dv.getUint16(p + 1) : 0;
    return { id, resp: !!(fl & 0x8000), rcode: fl & 15, qname: name.join("."), qtype, answers: an, qd };
  },
  rcodes: { 0: "NOERROR", 1: "FORMERR", 2: "SERVFAIL", 3: "NXDOMAIN", 4: "NOTIMP", 5: "REFUSED" },
  qtypes: { 1: "A", 28: "AAAA", 35: "NAPTR", 33: "SRV", 5: "CNAME", 12: "PTR", 2: "NS", 6: "SOA", 16: "TXT" },
};

/* ---------- decode a whole capture into messages ---------- */
TK.pcap.decode = function (cap, opts) {
  opts = opts || {};
  const msgs = [], stats = { packets: cap.packets.length, ip: 0, udp: 0, tcp: 0, sctp: 0, fragments: 0, other: 0, byProto: {} };
  const tcpFlows = new Map();
  const push = (pi, pkt, l, proto, m) => { m.i = pi; m.t = pkt.t; m.src = l.src; m.dst = l.dst; m.sport = l.sport; m.dport = l.dport; m.proto = proto; m.l4 = l.l4; msgs.push(m); stats.byProto[proto] = (stats.byProto[proto] || 0) + 1; };
  const app = (pi, pkt, l, data, ppid) => {
    const sp = l.sport, dp = l.dport;
    try {
      if (ppid === 60 || sp === 38412 || dp === 38412) { const r = TK.ap.parse(data, "NGAP"); if (r) push(pi, pkt, l, "NGAP", r); return; }
      if (ppid === 18 || sp === 36412 || dp === 36412) { const r = TK.ap.parse(data, "S1AP"); if (r) push(pi, pkt, l, "S1AP", r); return; }
      if ((ppid === 46 || ppid === 47 || sp === 3868 || dp === 3868) && TK.diam.isHeader(data)) {
        let p = 0; while (p + 20 <= data.length && TK.diam.isHeader(data.subarray(p))) { const len = (data[p + 1] << 16) | (data[p + 2] << 8) | data[p + 3]; const m = TK.diam.parse(data.subarray(p, p + len)); m.off = p; push(pi, pkt, l, "Diameter", m); p += len; }
        return;
      }
      if ((sp === 2123 || dp === 2123) && TK.gtp2.is(data)) { push(pi, pkt, l, "GTPv2", TK.gtp2.parse(data)); return; }
      if ((sp === 8805 || dp === 8805) && TK.pfcp.is(data)) { push(pi, pkt, l, "PFCP", TK.pfcp.parse(data)); return; }
      if (sp === 53 || dp === 53) { const r = TK.dns.parse(data); if (r) push(pi, pkt, l, "DNS", r); return; }
      if (data.length > 8 && TK.sip.is(data)) {
        const text = TK.decodeText(data); let p = 0;
        while (p < text.length) { const sub = text.slice(p); if (!/^(SIP\/2\.0|[A-Z]+ )/.test(sub)) break; const s = TK.sip.parse(sub); push(pi, pkt, l, "SIP", s); const step = s.headLen + s.len; if (step <= 0) break; p += step; }
        return;
      }
      if (ppid === 3 || sp === 2905 || dp === 2905) { push(pi, pkt, l, "M3UA", { name: "M3UA (SS7 over IP)" }); return; }
      if (sp === 2152 || dp === 2152) { stats.gtpu = (stats.gtpu || 0) + 1; return; }
    } catch (e) { stats.decodeErrors = (stats.decodeErrors || 0) + 1; }
  };
  const frags = new Map(), sfr = new Map(); stats.reassembled = 0; stats.sctpReassembled = 0;
  cap.packets.forEach((pkt, pi) => {
    let l = TK.pcap.dissect(pkt);
    if (!l || l.other || l.unsupported) { stats.other++; return; }
    stats.ip++;
    if (l.fragment) {
      stats.fragments++;
      if (!l.fdata) return;
      const k = `${l.src}>${l.dst}:${l.proto}:${l.fid}`; let fr = frags.get(k); if (!fr) { fr = { parts: [], last: -1 }; frags.set(k, fr); }
      fr.parts.push({ off: l.foff, data: l.fdata }); if (!l.mf) fr.last = l.foff + l.fdata.length;
      if (fr.last < 0) return;
      fr.parts.sort((a, b) => a.off - b.off); let cov = 0; for (const p of fr.parts) { if (p.off > cov) return; cov = Math.max(cov, p.off + p.data.length); }
      if (cov < fr.last) return;
      const buf = new Uint8Array(fr.last); for (const p of fr.parts) buf.set(p.data.subarray(0, Math.min(p.data.length, fr.last - p.off)), p.off);
      frags.delete(k); stats.reassembled++;
      l = TK.pcap.l4({ src: l.src, dst: l.dst, proto: l.proto }, buf, 0, buf.length);
    }
    if (l.l4 === "UDP") { stats.udp++; app(pi, pkt, l, l.payload); }
    else if (l.l4 === "SCTP") {
      stats.sctp++;
      for (const c of l.chunks) {
        if (!c.data) continue;
        if ((c.flags & 3) === 3) { app(pi, pkt, l, c.data, c.ppid); continue; }
        const k = `${l.src}:${l.sport}>${l.dst}:${l.dport}:${c.sid}`;
        if (c.flags & 2) sfr.set(k, [c.data]); else if (sfr.has(k)) sfr.get(k).push(c.data);
        if ((c.flags & 1) && sfr.has(k)) { const parts = sfr.get(k); sfr.delete(k); const n = parts.reduce((a, b) => a + b.length, 0); const buf = new Uint8Array(n); let o2 = 0; for (const p of parts) { buf.set(p, o2); o2 += p.length; } stats.sctpReassembled++; app(pi, pkt, l, buf, c.ppid); }
      }
    }
    else if (l.l4 === "TCP") {
      stats.tcp++;
      if (l.payload && l.payload.length) {
        const k = `${l.src}:${l.sport}>${l.dst}:${l.dport}`;
        if (!tcpFlows.has(k)) tcpFlows.set(k, { l, segs: [] });
        tcpFlows.get(k).segs.push({ seq: l.seq, data: l.payload, pi, pkt });
      }
    } else stats.other++;
  });
  // simple TCP stream reassembly per flow
  for (const { l, segs } of tcpFlows.values()) {
    segs.sort((a, b) => (a.seq - b.seq) || (a.pi - b.pi));
    const seen = new Set(); const parts = [];
    for (const s of segs) { if (seen.has(s.seq)) continue; seen.add(s.seq); parts.push(s); }
    let buf = new Uint8Array(0), starts = [];
    for (const s of parts) { const nb = new Uint8Array(buf.length + s.data.length); nb.set(buf); nb.set(s.data, buf.length); starts.push({ at: buf.length, s }); buf = nb; }
    const segAt = (off) => { let r = starts[0]; for (const x of starts) if (x.at <= off) r = x; return r.s; };
    let p = 0;
    while (p < buf.length) {
      const rest = buf.subarray(p); const s = segAt(p);
      if (TK.diam.isHeader(rest) && (l.sport === 3868 || l.dport === 3868)) { const len = (rest[1] << 16) | (rest[2] << 8) | rest[3]; if (len > rest.length) break; const m = TK.diam.parse(rest.subarray(0, len)); push(s.pi, s.pkt, l, "Diameter", m); p += len; continue; }
      if (TK.sip.is(rest)) { const text = TK.decodeText(rest.subarray(0, Math.min(rest.length, 65535))); const m = TK.sip.parse(text); push(s.pi, s.pkt, l, "SIP", m); const step = TK.utf8(text.slice(0, m.headLen)).length + m.len; if (step <= 0) break; p += step; continue; }
      break;
    }
  }
  msgs.sort((a, b) => a.t - b.t || a.i - b.i);
  return { msgs, stats };
};

/* ---------- packet generator for sample captures ---------- */
TK.gen = {
  bytes: (...parts) => { const n = parts.reduce((s, p) => s + p.length, 0); const o = new Uint8Array(n); let k = 0; for (const p of parts) { o.set(p, k); k += p.length; } return o; },
  u8: (...v) => new Uint8Array(v),
  u16: (v) => new Uint8Array([(v >> 8) & 255, v & 255]),
  u24: (v) => new Uint8Array([(v >> 16) & 255, (v >> 8) & 255, v & 255]),
  u32: (v) => new Uint8Array([(v >>> 24) & 255, (v >> 16) & 255, (v >> 8) & 255, v & 255]),
  ip: (s) => new Uint8Array(s.split(".").map(Number)),
  sum16(u8) { let s = 0; for (let i = 0; i + 1 < u8.length; i += 2) s += (u8[i] << 8) | u8[i + 1]; if (u8.length & 1) s += u8[u8.length - 1] << 8; while (s >> 16) s = (s & 0xffff) + (s >> 16); return (~s) & 0xffff; },
  eth(payload) { return TK.gen.bytes(TK.gen.u8(0, 0x1b, 0x21, 1, 2, 3, 0, 0x1b, 0x21, 4, 5, 6, 8, 0), payload); },
  ipv4(src, dst, proto, payload, id) {
    const h = TK.gen.bytes(TK.gen.u8(0x45, 0), TK.gen.u16(20 + payload.length), TK.gen.u16(id || 1), TK.gen.u16(0x4000), TK.gen.u8(64, proto), TK.gen.u16(0), TK.gen.ip(src), TK.gen.ip(dst));
    const c = TK.gen.sum16(h); h[10] = c >> 8; h[11] = c & 255;
    return TK.gen.bytes(h, payload);
  },
  udp(sp, dp, payload) { return TK.gen.bytes(TK.gen.u16(sp), TK.gen.u16(dp), TK.gen.u16(8 + payload.length), TK.gen.u16(0), payload); },
  tcp(sp, dp, seq, payload) { return TK.gen.bytes(TK.gen.u16(sp), TK.gen.u16(dp), TK.gen.u32(seq), TK.gen.u32(1), TK.gen.u8(0x50, 0x18), TK.gen.u16(65535), TK.gen.u16(0), TK.gen.u16(0), payload); },
  sctp(sp, dp, tsn, ppid, payload) {
    const len = 16 + payload.length, pad = (4 - (len % 4)) % 4;
    const chunk = TK.gen.bytes(TK.gen.u8(0, 3), TK.gen.u16(len), TK.gen.u32(tsn), TK.gen.u16(0), TK.gen.u16(tsn & 0xffff), TK.gen.u32(ppid), payload, new Uint8Array(pad));
    return TK.gen.bytes(TK.gen.u16(sp), TK.gen.u16(dp), TK.gen.u32(0x1234abcd), TK.gen.u32(0), chunk);
  },
  frame(t, src, dst, l4, proto) { return { t, data: TK.gen.eth(TK.gen.ipv4(src, dst, proto, l4)) }; },
  avp(code, value, vendor) {
    const v = typeof value === "string" ? TK.utf8(value) : typeof value === "number" ? TK.gen.u32(value) : value;
    const hl = vendor ? 12 : 8, len = hl + v.length, pad = (4 - (len % 4)) % 4;
    return TK.gen.bytes(TK.gen.u32(code), TK.gen.u8(vendor ? 0xc0 : 0x40), TK.gen.u24(len), vendor ? TK.gen.u32(vendor) : new Uint8Array(0), v, new Uint8Array(pad));
  },
  diameter(code, req, app, hbh, avps) {
    const body = TK.gen.bytes(...avps);
    return TK.gen.bytes(TK.gen.u8(1), TK.gen.u24(20 + body.length), TK.gen.u8(req ? 0xc0 : 0x40), TK.gen.u24(code), TK.gen.u32(app), TK.gen.u32(hbh), TK.gen.u32(hbh ^ 0x5a5a), body);
  },
  ie2(type, data, inst) { return TK.gen.bytes(TK.gen.u8(type), TK.gen.u16(data.length), TK.gen.u8(inst || 0), data); },
  gtp2(type, teid, seq, ies) { const body = TK.gen.bytes(...ies); return TK.gen.bytes(TK.gen.u8(0x48, type), TK.gen.u16(8 + body.length), TK.gen.u32(teid), TK.gen.u24(seq), TK.gen.u8(0), body); },
  tbcd(digits) { const d = String(digits); const out = []; for (let i = 0; i < d.length; i += 2) out.push(Number(d[i]) | ((i + 1 < d.length ? Number(d[i + 1]) : 15) << 4)); return new Uint8Array(out); },
  apn(s) { return TK.gen.bytes(...s.split(".").map((x) => TK.gen.bytes(TK.gen.u8(x.length), TK.utf8(x)))); },
  iep(type, data) { return TK.gen.bytes(TK.gen.u16(type), TK.gen.u16(data.length), data); },
  pfcp(type, seid, seq, ies) {
    const body = TK.gen.bytes(...ies);
    if (seid === null) return TK.gen.bytes(TK.gen.u8(0x20, type), TK.gen.u16(4 + body.length), TK.gen.u24(seq), TK.gen.u8(0), body);
    return TK.gen.bytes(TK.gen.u8(0x21, type), TK.gen.u16(12 + body.length), TK.gen.u32(Math.floor(seid / 4294967296)), TK.gen.u32(seid % 4294967296), TK.gen.u24(seq), TK.gen.u8(0), body);
  },
  sip(lines, body) { const b = body || ""; return TK.utf8(lines.join("\r\n") + `\r\nContent-Length: ${TK.utf8(b).length}\r\n\r\n` + b); },
};

/* ---------- in-place identity masking for exported captures ---------- */
TK.pcap.maskDigits = (u8, start, end, keep) => { // replace digits [start,end) keeping the first `keep` digits; deterministic pseudo digits
  let k = 0; const seed = TK.hash32(TK.mask.salt + Array.from(u8.subarray(start, end)).join(","));
  for (let i = start; i < end; i++) { if (u8[i] >= 48 && u8[i] <= 57) { if (k >= keep) u8[i] = 48 + ((seed >>> ((k % 8) * 4)) + k * 7) % 10; k++; } }
};
TK.pcap.maskPayload = function (pl) {
  // ASCII identities: sip:/tel:/+digits, imsi-, User-Name style digit runs (10-15 digits)
  let n = 0; const s = new TextDecoder("latin1").decode(pl);
  const re = /(sips?:\+?|tel:\+?|imsi-|supi-|\+)(\d{8,15})|(?<![\d.])(\d{14,15})(?![\d.])/g; let m;
  while ((m = re.exec(s))) { const st = m.index + (m[1] ? m[1].length : 0), len = (m[2] || m[3]).length; TK.pcap.maskDigits(pl, st, st + len, m[1] && /\+|tel|sip/.test(m[1]) ? 3 : 5); n++; }
  return n;
};
TK.pcap.maskGtp = function (pl) {
  if (!TK.gtp2.is(pl)) return 0; let n = 0;
  try { const msg = TK.gtp2.parse(pl); for (const ie of msg.ies) if (ie.type === 1 || ie.type === 76 || ie.type === 75) { for (let i = ie.off + (ie.type === 1 ? 3 : 4); i < ie.off + ie.data.length; i++) pl[i] = (pl[i] & 0xf0) === 0xf0 ? (pl[i] & 0xf0) | ((pl[i] + 3) % 10) : (((pl[i] >> 4) + 5) % 10) << 4 | (((pl[i] & 15) + 3) % 10); n++; } } catch (e) { /* leave as is */ }
  return n;
};
TK.pcap.maskPacket = function (pkt) {
  const data = pkt.data.slice(); const p2 = { t: pkt.t, data, orig: pkt.orig };
  const l = TK.pcap.dissect({ data, link: pkt.link }); let n = 0;
  if (!l || !l.l4) return { pkt: p2, n };
  if (l.l4 === "UDP" && l.payload) { n += TK.pcap.maskPayload(l.payload); if (l.sport === 2123 || l.dport === 2123) n += TK.pcap.maskGtp(l.payload); if (n && !String(l.src).includes(":")) { const off = l.payload.byteOffset - data.byteOffset; data[off - 2] = 0; data[off - 1] = 0; } }
  else if (l.l4 === "SCTP") for (const c of l.chunks) if (c.data) n += TK.pcap.maskPayload(c.data);
  else if (l.l4 === "TCP" && l.payload) n += TK.pcap.maskPayload(l.payload);
  return { pkt: p2, n };
};

/* Standard cause and result-code tables. Values not listed here are reported as "not in the built-in table"
   with the governing specification to check, never guessed. */
TK.std = {};
TK.std.tables = {
  EMM: { ref: "3GPP TS 24.301 §9.9.3.9", v: {
    2: "IMSI unknown in HSS", 3: "Illegal UE", 5: "IMEI not accepted", 6: "Illegal ME", 7: "EPS services not allowed", 8: "EPS services and non-EPS services not allowed",
    9: "UE identity cannot be derived by the network", 10: "Implicitly detached", 11: "PLMN not allowed", 12: "Tracking area not allowed", 13: "Roaming not allowed in this tracking area",
    14: "EPS services not allowed in this PLMN", 15: "No suitable cells in tracking area", 16: "MSC temporarily not reachable", 17: "Network failure", 18: "CS domain not available",
    19: "ESM failure", 20: "MAC failure", 21: "Synch failure", 22: "Congestion", 23: "UE security capabilities mismatch", 24: "Security mode rejected, unspecified",
    25: "Not authorized for this CSG", 26: "Non-EPS authentication unacceptable", 35: "Requested service option not authorized in this PLMN", 39: "CS service temporarily not available",
    40: "No EPS bearer context activated", 42: "Severe network failure", 95: "Semantically incorrect message", 96: "Invalid mandatory information", 97: "Message type non-existent or not implemented",
    98: "Message type not compatible with the protocol state", 99: "Information element non-existent or not implemented", 100: "Conditional IE error", 101: "Message not compatible with the protocol state", 111: "Protocol error, unspecified" } },
  ESM: { ref: "3GPP TS 24.301 §9.9.4.4", v: {
    8: "Operator determined barring", 26: "Insufficient resources", 27: "Missing or unknown APN", 28: "Unknown PDN type", 29: "User authentication failed", 30: "Request rejected by Serving GW or PDN GW",
    31: "Request rejected, unspecified", 32: "Service option not supported", 33: "Requested service option not subscribed", 34: "Service option temporarily out of order", 35: "PTI already in use",
    36: "Regular deactivation", 37: "EPS QoS not accepted", 38: "Network failure", 39: "Reactivation requested", 41: "Semantic error in the TFT operation", 42: "Syntactical error in the TFT operation",
    43: "Invalid EPS bearer identity", 44: "Semantic errors in packet filter(s)", 45: "Syntactical errors in packet filter(s)", 47: "PTI mismatch", 49: "Last PDN disconnection not allowed",
    50: "PDN type IPv4 only allowed", 51: "PDN type IPv6 only allowed", 52: "Single address bearers only allowed", 53: "ESM information not received", 54: "PDN connection does not exist",
    55: "Multiple PDN connections for a given APN not allowed", 56: "Collision with network initiated request", 59: "Unsupported QCI value", 60: "Bearer handling not supported",
    65: "Maximum number of EPS bearers reached", 66: "Requested APN not supported in current RAT and PLMN combination", 81: "Invalid PTI value", 95: "Semantically incorrect message",
    96: "Invalid mandatory information", 97: "Message type non-existent or not implemented", 98: "Message type not compatible with the protocol state", 99: "Information element non-existent or not implemented",
    100: "Conditional IE error", 101: "Message not compatible with the protocol state", 111: "Protocol error, unspecified" } },
  "5GMM": { ref: "3GPP TS 24.501 §9.11.3.2", v: {
    3: "Illegal UE", 5: "PEI not accepted", 6: "Illegal ME", 7: "5GS services not allowed", 9: "UE identity cannot be derived by the network", 10: "Implicitly de-registered",
    11: "PLMN not allowed", 12: "Tracking area not allowed", 13: "Roaming not allowed in this tracking area", 15: "No suitable cells in tracking area", 20: "MAC failure", 21: "Synch failure",
    22: "Congestion", 23: "UE security capabilities mismatch", 24: "Security mode rejected, unspecified", 26: "Non-5G authentication unacceptable", 27: "N1 mode not allowed",
    28: "Restricted service area", 31: "Redirection to EPC required", 43: "LADN not available", 62: "No network slices available", 65: "Maximum number of PDU sessions reached",
    67: "Insufficient resources for specific slice and DNN", 69: "Insufficient resources for specific slice", 71: "ngKSI already in use", 72: "Non-3GPP access to 5GCN not allowed",
    73: "Serving network not authorized", 90: "Payload was not forwarded", 91: "DNN not supported or not subscribed in the slice", 92: "Insufficient user-plane resources for the PDU session",
    95: "Semantically incorrect message", 96: "Invalid mandatory information", 97: "Message type non-existent or not implemented", 98: "Message type not compatible with the protocol state",
    99: "Information element non-existent or not implemented", 100: "Conditional IE error", 101: "Message not compatible with the protocol state", 111: "Protocol error, unspecified" } },
  "5GSM": { ref: "3GPP TS 24.501 §9.11.4.2", v: {
    8: "Operator determined barring", 26: "Insufficient resources", 27: "Missing or unknown DNN", 28: "Unknown PDU session type", 29: "User authentication or authorization failed",
    31: "Request rejected, unspecified", 32: "Service option not supported", 33: "Requested service option not subscribed", 35: "PTI already in use", 36: "Regular deactivation",
    38: "Network failure", 39: "Reactivation requested", 41: "Semantic error in the TFT operation", 42: "Syntactical error in the TFT operation", 43: "Invalid PDU session identity",
    44: "Semantic errors in packet filter(s)", 45: "Syntactical error in packet filter(s)", 46: "Out of LADN service area", 47: "PTI mismatch", 50: "PDU session type IPv4 only allowed",
    51: "PDU session type IPv6 only allowed", 54: "PDU session does not exist", 57: "PDU session type IPv4v6 only allowed", 58: "PDU session type Unstructured only allowed",
    59: "Unsupported 5QI value", 61: "PDU session type Ethernet only allowed", 67: "Insufficient resources for specific slice and DNN", 68: "Not supported SSC mode",
    69: "Insufficient resources for specific slice", 70: "Missing or unknown DNN in a slice", 81: "Invalid PTI value", 82: "Maximum data rate per UE for user-plane integrity protection is too low",
    83: "Semantic error in the QoS operation", 84: "Syntactical error in the QoS operation", 85: "Invalid mapped EPS bearer identity", 95: "Semantically incorrect message",
    96: "Invalid mandatory information", 97: "Message type non-existent or not implemented", 98: "Message type not compatible with the protocol state",
    99: "Information element non-existent or not implemented", 100: "Conditional IE error", 101: "Message not compatible with the protocol state", 111: "Protocol error, unspecified" } },
  GTPv2: { ref: "3GPP TS 29.274 §8.4", ok: (c) => c >= 16 && c <= 19, v: {
    16: "Request accepted", 17: "Request accepted partially", 18: "New PDN type due to network preference", 19: "New PDN type due to single address bearer only",
    64: "Context not found", 65: "Invalid message format", 66: "Version not supported by next peer", 67: "Invalid length", 68: "Service not supported", 69: "Mandatory IE incorrect",
    70: "Mandatory IE missing", 72: "System failure", 73: "No resources available", 74: "Semantic error in the TFT operation", 75: "Syntactic error in the TFT operation",
    76: "Semantic errors in packet filter(s)", 77: "Syntactic errors in packet filter(s)", 78: "Missing or unknown APN", 80: "GRE key not found", 81: "Relocation failure",
    82: "Denied in RAT", 83: "Preferred PDN type not supported", 84: "All dynamic addresses are occupied", 85: "UE context without TFT already activated", 86: "Protocol type not supported",
    87: "UE not responding", 88: "UE refuses", 89: "Service denied", 90: "Unable to page UE", 91: "No memory available", 92: "User authentication failed",
    93: "APN access denied – no subscription", 94: "Request rejected (reason not specified)", 96: "IMSI/IMEI not known", 100: "Remote peer not responding",
    101: "Collision with network initiated request", 103: "Conditional IE missing", 110: "Temporarily rejected due to handover/TAU/RAU procedure in progress",
    113: "APN congestion", 120: "GTP-C entity congestion" } },
  PFCP: { ref: "3GPP TS 29.244 §8.2.1", ok: (c) => c === 1, v: {
    1: "Request accepted (success)", 64: "Request rejected (reason not specified)", 65: "Session context not found", 66: "Mandatory IE missing", 67: "Conditional IE missing",
    68: "Invalid length", 69: "Mandatory IE incorrect", 70: "Invalid forwarding policy", 71: "Invalid F-TEID allocation option", 72: "No established PFCP association",
    73: "Rule creation/modification failure", 74: "PFCP entity in congestion", 75: "No resources available", 76: "Service not supported", 77: "System failure" } },
  Diameter: { ref: "IETF RFC 6733 §7.1", ok: (c) => c >= 2000 && c < 3000, v: {
    1001: "DIAMETER_MULTI_ROUND_AUTH", 2001: "DIAMETER_SUCCESS", 2002: "DIAMETER_LIMITED_SUCCESS", 3001: "DIAMETER_COMMAND_UNSUPPORTED", 3002: "DIAMETER_UNABLE_TO_DELIVER",
    3003: "DIAMETER_REALM_NOT_SERVED", 3004: "DIAMETER_TOO_BUSY", 3005: "DIAMETER_LOOP_DETECTED", 3006: "DIAMETER_REDIRECT_INDICATION", 3007: "DIAMETER_APPLICATION_UNSUPPORTED",
    3008: "DIAMETER_INVALID_HDR_BITS", 3009: "DIAMETER_INVALID_AVP_BITS", 3010: "DIAMETER_UNKNOWN_PEER", 4001: "DIAMETER_AUTHENTICATION_REJECTED", 4002: "DIAMETER_OUT_OF_SPACE",
    4003: "ELECTION_LOST", 5001: "DIAMETER_AVP_UNSUPPORTED", 5002: "DIAMETER_UNKNOWN_SESSION_ID", 5003: "DIAMETER_AUTHORIZATION_REJECTED", 5004: "DIAMETER_INVALID_AVP_VALUE",
    5005: "DIAMETER_MISSING_AVP", 5006: "DIAMETER_RESOURCES_EXCEEDED", 5007: "DIAMETER_CONTRADICTING_AVPS", 5008: "DIAMETER_AVP_NOT_ALLOWED", 5009: "DIAMETER_AVP_OCCURS_TOO_MANY_TIMES",
    5010: "DIAMETER_NO_COMMON_APPLICATION", 5011: "DIAMETER_UNSUPPORTED_VERSION", 5012: "DIAMETER_UNABLE_TO_COMPLY", 5013: "DIAMETER_INVALID_BIT_IN_HEADER",
    5014: "DIAMETER_INVALID_AVP_LENGTH", 5015: "DIAMETER_INVALID_MESSAGE_LENGTH", 5016: "DIAMETER_INVALID_AVP_BIT_COMBO", 5017: "DIAMETER_NO_COMMON_SECURITY" } },
  "Diameter-CC": { ref: "IETF RFC 4006 §9 (updated by RFC 8506)", ok: (c) => c >= 2000 && c < 3000, v: {
    4010: "DIAMETER_END_USER_SERVICE_DENIED", 4011: "DIAMETER_CREDIT_CONTROL_NOT_APPLICABLE", 4012: "DIAMETER_CREDIT_LIMIT_REACHED", 5030: "DIAMETER_USER_UNKNOWN", 5031: "DIAMETER_RATING_FAILED" } },
  "Diameter-3GPP": { ref: "3GPP Experimental-Result (vendor 10415)", ok: (c) => c >= 2000 && c < 3000, v: {
    2001: "DIAMETER_FIRST_REGISTRATION (Cx)", 2002: "DIAMETER_SUBSEQUENT_REGISTRATION (Cx)", 2003: "DIAMETER_UNREGISTERED_SERVICE (Cx)", 2004: "DIAMETER_SUCCESS_SERVER_NAME_NOT_STORED (Cx)",
    4181: "DIAMETER_AUTHENTICATION_DATA_UNAVAILABLE (S6a)", 5001: "DIAMETER_ERROR_USER_UNKNOWN", 5002: "DIAMETER_ERROR_IDENTITIES_DONT_MATCH (Cx)", 5003: "DIAMETER_ERROR_IDENTITY_NOT_REGISTERED (Cx)",
    5004: "DIAMETER_ERROR_ROAMING_NOT_ALLOWED", 5005: "DIAMETER_ERROR_IDENTITY_ALREADY_REGISTERED (Cx)", 5006: "DIAMETER_ERROR_AUTH_SCHEME_NOT_SUPPORTED (Cx)",
    5007: "DIAMETER_ERROR_IN_ASSIGNMENT_TYPE (Cx)", 5008: "DIAMETER_ERROR_TOO_MUCH_DATA (Cx)", 5009: "DIAMETER_ERROR_NOT_SUPPORTED_USER_DATA (Cx)",
    5061: "INVALID_SERVICE_INFORMATION (Rx)", 5062: "FILTER_RESTRICTIONS (Rx)", 5063: "REQUESTED_SERVICE_NOT_AUTHORIZED (Rx)", 5064: "DUPLICATED_AF_SESSION (Rx)", 5065: "IP-CAN_SESSION_NOT_AVAILABLE (Rx)",
    5140: "DIAMETER_ERROR_INITIAL_PARAMETERS (Gx)", 5143: "DIAMETER_ERROR_BEARER_NOT_AUTHORIZED (Gx)", 5144: "DIAMETER_ERROR_TRAFFIC_MAPPING_INFO_REJECTED (Gx)",
    5420: "DIAMETER_ERROR_UNKNOWN_EPS_SUBSCRIPTION (S6a)", 5421: "DIAMETER_ERROR_RAT_NOT_ALLOWED (S6a)", 5422: "DIAMETER_ERROR_EQUIPMENT_UNKNOWN (S6a)", 5423: "DIAMETER_ERROR_UNKNOWN_SERVING_NODE (S6a)" } },
  SIP: { ref: "IETF RFC 3261 §21 (and extensions)", ok: (c) => c < 300, v: {
    100: "Trying", 180: "Ringing", 181: "Call Is Being Forwarded", 182: "Queued", 183: "Session Progress", 200: "OK", 202: "Accepted", 300: "Multiple Choices", 301: "Moved Permanently",
    302: "Moved Temporarily", 305: "Use Proxy", 380: "Alternative Service", 400: "Bad Request", 401: "Unauthorized", 402: "Payment Required", 403: "Forbidden", 404: "Not Found",
    405: "Method Not Allowed", 406: "Not Acceptable", 407: "Proxy Authentication Required", 408: "Request Timeout", 410: "Gone", 413: "Request Entity Too Large", 414: "Request-URI Too Long",
    415: "Unsupported Media Type", 416: "Unsupported URI Scheme", 420: "Bad Extension", 421: "Extension Required", 422: "Session Interval Too Small (RFC 4028)", 423: "Interval Too Brief",
    480: "Temporarily Unavailable", 481: "Call/Transaction Does Not Exist", 482: "Loop Detected", 483: "Too Many Hops", 484: "Address Incomplete", 485: "Ambiguous", 486: "Busy Here",
    487: "Request Terminated", 488: "Not Acceptable Here", 489: "Bad Event (RFC 6665)", 491: "Request Pending", 493: "Undecipherable", 494: "Security Agreement Required (RFC 3329)",
    500: "Server Internal Error", 501: "Not Implemented", 502: "Bad Gateway", 503: "Service Unavailable", 504: "Server Time-out", 505: "Version Not Supported", 513: "Message Too Large",
    580: "Precondition Failure (RFC 3312)", 600: "Busy Everywhere", 603: "Decline", 604: "Does Not Exist Anywhere", 606: "Not Acceptable" } },
  Q850: { ref: "ITU-T Q.850 (ISUP/BICC/DSS1 cause values)", ok: (c) => c === 16 || c === 31, v: {
    1: "Unallocated (unassigned) number", 2: "No route to specified transit network", 3: "No route to destination", 4: "Send special information tone", 5: "Misdialled trunk prefix",
    6: "Channel unacceptable", 7: "Call awarded and being delivered in an established channel", 8: "Preemption", 9: "Preemption – circuit reserved for reuse", 16: "Normal call clearing",
    17: "User busy", 18: "No user responding", 19: "No answer from user (user alerted)", 20: "Subscriber absent", 21: "Call rejected", 22: "Number changed", 23: "Redirection to new destination",
    25: "Exchange routing error", 26: "Non-selected user clearing", 27: "Destination out of order", 28: "Invalid number format (address incomplete)", 29: "Facility rejected",
    30: "Response to STATUS ENQUIRY", 31: "Normal, unspecified", 34: "No circuit/channel available", 38: "Network out of order", 41: "Temporary failure", 42: "Switching equipment congestion",
    43: "Access information discarded", 44: "Requested circuit/channel not available", 46: "Precedence call blocked", 47: "Resource unavailable, unspecified", 49: "Quality of service not available",
    50: "Requested facility not subscribed", 53: "Outgoing calls barred within CUG", 55: "Incoming calls barred within CUG", 57: "Bearer capability not authorized",
    58: "Bearer capability not presently available", 62: "Inconsistency in designated outgoing access information and subscriber class", 63: "Service or option not available, unspecified",
    65: "Bearer capability not implemented", 66: "Channel type not implemented", 69: "Requested facility not implemented", 70: "Only restricted digital information bearer capability is available",
    79: "Service or option not implemented, unspecified", 81: "Invalid call reference value", 82: "Identified channel does not exist", 84: "Call identity in use", 85: "No call suspended",
    86: "Call having the requested call identity has been cleared", 87: "User not member of CUG", 88: "Incompatible destination", 90: "Non-existent CUG", 91: "Invalid transit network selection",
    95: "Invalid message, unspecified", 96: "Mandatory information element is missing", 97: "Message type non-existent or not implemented",
    98: "Message not compatible with call state or message type non-existent or not implemented", 99: "Information element/parameter non-existent or not implemented",
    100: "Invalid information element contents", 101: "Message not compatible with call state", 102: "Recovery on timer expiry", 103: "Parameter non-existent or not implemented, passed on",
    110: "Message with unrecognized parameter, discarded", 111: "Protocol error, unspecified", 127: "Interworking, unspecified" } },
  MAP: { ref: "3GPP TS 29.002 (MAP error codes)", v: {
    1: "unknownSubscriber", 3: "unknownMSC", 5: "unidentifiedSubscriber", 6: "absentSubscriberSM", 7: "unknownEquipment", 8: "roamingNotAllowed", 9: "illegalSubscriber",
    10: "bearerServiceNotProvisioned", 11: "teleserviceNotProvisioned", 12: "illegalEquipment", 13: "callBarred", 21: "facilityNotSupported", 27: "absentSubscriber",
    31: "subscriberBusyForMT-SMS", 32: "sm-DeliveryFailure", 33: "messageWaitingListFull", 34: "systemFailure", 35: "dataMissing", 36: "unexpectedDataValue",
    39: "noRoamingNumberAvailable", 44: "numberChanged", 45: "busySubscriber", 46: "noSubscriberReply", 49: "ati-NotAllowed", 51: "resourceLimitation", 52: "unauthorizedRequestingNetwork" } },
  HTTP: { ref: "IETF RFC 9110 · usage per 3GPP TS 29.500", ok: (c) => c < 300, v: {
    200: "OK", 201: "Created", 204: "No Content", 307: "Temporary Redirect", 308: "Permanent Redirect", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found",
    405: "Method Not Allowed", 406: "Not Acceptable", 408: "Request Timeout", 409: "Conflict", 410: "Gone", 411: "Length Required", 413: "Content Too Large", 414: "URI Too Long",
    415: "Unsupported Media Type", 429: "Too Many Requests", 500: "Internal Server Error", 501: "Not Implemented", 502: "Bad Gateway", 503: "Service Unavailable", 504: "Gateway Timeout" } },
};
/* families */
TK.std.family = (code, proto) => {
  if (proto === "SIP" || proto === "HTTP") return code < 300 ? "success" : code < 400 ? "redirect" : code < 500 ? "client" : code < 600 ? "server" : "global";
  if (proto === "Diameter" || proto === "Diameter-3GPP") return code < 2000 ? "info" : code < 3000 ? "success" : code < 4000 ? "protocol" : code < 5000 ? "transient" : "permanent";
  if (proto === "GTPv2") return code >= 16 && code <= 63 ? "success" : "rejection";
  if (proto === "PFCP") return code === 1 ? "success" : "rejection";
  return "";
};
TK.std.REF3 = { S6a: "3GPP TS 29.272 §7.4", Cx: "3GPP TS 29.229 §6.2", Rx: "3GPP TS 29.214 (Rx)", Gx: "3GPP TS 29.212 (Gx)" };
TK.std.lookup = (proto, code) => {
  let t = TK.std.tables[proto]; const c = Number(code);
  if (!t) return { known: false, name: "Unknown table", ref: "–" };
  if (proto === "Diameter" && !t.v[c] && TK.std.tables["Diameter-CC"].v[c]) t = TK.std.tables["Diameter-CC"];
  let name = t.v[c], ref = t.ref;
  if (name && proto === "Diameter-3GPP") { const m = /\((S6a|Cx|Rx|Gx)\)$/.exec(name); ref = m ? TK.std.REF3[m[1]] : "3GPP TS 29.272 §7.4 / TS 29.229 §6.2"; }
  return { known: !!name, name: name || "Not in the built-in table", ref: name ? ref : t.ref + " (check your release)", ok: t.ok ? t.ok(c) : null, family: TK.std.family(c, proto) };
};
TK.std.label = (proto, code) => (["EMM", "ESM", "5GMM", "5GSM"].includes(proto) ? `${proto} #${code}` : proto === "Q850" ? `Q.850 #${code}` : proto === "Diameter-3GPP" ? `Exp-Result ${code}` : proto === "Diameter-CC" ? `Diameter ${code}` : `${proto} ${code}`);
/* recognise "EMM #15", "5GMM cause 7", "Diameter 3002", "SIP 486", "GTPv2 64", "Q.850 34" ... in free text */
TK.std.scan = (text) => {
  const hits = []; const s = String(text);
  const re = [
    [/\b5GMM(?:\s+cause)?\s*#?\s*(\d{1,3})\b/gi, "5GMM"], [/\b5GSM(?:\s+cause)?\s*#?\s*(\d{1,3})\b/gi, "5GSM"],
    [/\bEMM(?:\s+cause)?\s*#?\s*(\d{1,3})\b/gi, "EMM"], [/\bESM(?:\s+cause)?\s*#?\s*(\d{1,3})\b/gi, "ESM"],
    [/\bGTPv?2?(?:-C)?\s+cause\s*#?\s*(\d{1,3})\b/gi, "GTPv2"], [/\bPFCP\s+cause\s*#?\s*(\d{1,3})\b/gi, "PFCP"],
    [/\b(?:Result-Code|result[_ ]code|Diameter)\s*[=:#]?\s*(\d{4})\b/gi, "Diameter"], [/\bExperimental-Result(?:-Code)?\s*[=:#]?\s*(\d{4})\b/gi, "Diameter-3GPP"],
    [/\bSIP\/2\.0\s+(\d{3})\b/g, "SIP"], [/\bSIP\s+(?:response\s+)?(\d{3})\b/gi, "SIP"],
    [/\b(?:Q\.?850|ISUP|BICC)\b[^\n]{0,24}?\bcause\s*(?:value\s*)?[=:#]?\s*(\d{1,3})\b/gi, "Q850"], [/\bMAP\s+error\s*[=:#]?\s*(\d{1,3})\b/gi, "MAP"],
    [/\b(?:vendor|internal|private|proprietary)[ -](?:reason|cause|error)(?:[ -]code)?\s*[=:#]?\s*(0x[0-9a-f]+|\d+)\b/gi, "Vendor"],
  ];
  for (const [r, p] of re) { let m; while ((m = r.exec(s))) hits.push({ proto: p, code: /^0x/i.test(m[1]) ? m[1] : Number(m[1]), at: m.index, raw: m[0] }); }
  hits.sort((a, b) => a.at - b.at);
  return hits.filter((h, i) => !hits.some((o, j) => j !== i && o.at <= h.at && o.at + o.raw.length >= h.at + h.raw.length && o.raw.length > h.raw.length));
};
/* message outcome for ladders */
TK.std.outcome = (m) => {
  if (m.proto === "SIP") { if (m.status === null) return null; const ok = m.status < 300 || m.status === 401 || m.status === 407; return { ok, code: m.status, text: (TK.std.tables.SIP.v[m.status] || m.reason || "") + (m.status === 401 || m.status === 407 ? " (authentication challenge, normal)" : ""), table: "SIP" }; }
  if (m.proto === "Diameter") { if (m.req) return null; const c = m.expResult || m.resultCode; if (c === null || c === undefined) return null; const tb = m.expResult ? "Diameter-3GPP" : "Diameter"; const L = TK.std.lookup(tb, c); return { ok: c >= 2000 && c < 3000, code: c, text: L.name, table: tb }; }
  if (m.proto === "GTPv2") { if (m.cause === undefined || m.cause === null) return null; const L = TK.std.lookup("GTPv2", m.cause); return { ok: m.cause >= 16 && m.cause <= 63, code: m.cause, text: L.name, table: "GTPv2" }; }
  if (m.proto === "PFCP") { if (m.cause === undefined || m.cause === null) return null; const L = TK.std.lookup("PFCP", m.cause); return { ok: m.cause === 1, code: m.cause, text: L.name, table: "PFCP" }; }
  if (m.proto === "NGAP" || m.proto === "S1AP") { if (m.pdu === 0) return null; return { ok: !m.fail, code: m.pdu, text: m.fail ? "Unsuccessful outcome" : "Successful outcome", table: m.proto }; }
  if (m.proto === "DNS") { if (!m.resp) return null; return { ok: m.rcode === 0, code: m.rcode, text: TK.dns.rcodes[m.rcode] || "rcode " + m.rcode, table: "DNS" }; }
  return null;
};

/* Performance-measurement files: 3GPP XML (TS 32.435 measCollecFile), CSV wide/long exports,
   counter aggregation and KPI formulas evaluated on summed counters. */
TK.pm = {};

TK.pm.isXml = (text) => /<measCollecFile\b|<measData\b|<mdc\b/i.test(text.slice(0, 4000));

/* Parse 3GPP measCollecFile (both measTypes/measResults and measType p/r p styles). Returns long rows. */
TK.pm.parseXml = function (text, fileName) {
  const rows = []; const meta = { file: fileName, elements: [], begin: NaN, format: "3GPP TS 32.435 XML" };
  const hdr = /<measCollec\b([^>]*)beginTime="([^"]+)"/.exec(text); if (hdr) meta.begin = TK.parseTime(hdr[2]);
  const vend = /vendorName="([^"]*)"/.exec(text); if (vend) meta.vendor = vend[1];
  const fs = /<fileSender\b([^>]*)>/.exec(text); if (fs) { const a = TK.attrs(fs[1]); meta.sender = a.localDn || a.senderName || ""; meta.elementType = a.elementType || ""; }
  text.replace(/<managedElement\b([^>]*)\/?>/g, (m, a) => { const o = TK.attrs(a); meta.elements.push({ dn: o.localDn || o.userLabel || "", sw: o.swVersion || "" }); });
  const reInfo = /<measInfo\b([^>]*)>([\s\S]*?)<\/measInfo>/g; let mi;
  while ((mi = reInfo.exec(text))) {
    const body = mi[2];
    const gp = /<granPeriod\b([^>]*)\/?>/.exec(body); const ga = gp ? TK.attrs(gp[1]) : {};
    const dur = TK.pm.isoDur(ga.duration || "PT900S"); const end = TK.parseTime(ga.endTime);
    let types = [];
    const mt = /<measTypes>([\s\S]*?)<\/measTypes>/.exec(body);
    if (mt) types = mt[1].trim().split(/\s+/);
    else { const map = {}; body.replace(/<measType\b[^>]*p="(\d+)"[^>]*>([\s\S]*?)<\/measType>/g, (m, p, n) => { map[p] = n.trim(); }); types = map; }
    const reVal = /<measValue\b([^>]*)>([\s\S]*?)<\/measValue>/g; let mv;
    while ((mv = reVal.exec(body))) {
      const obj = TK.attrs(mv[1]).measObjLdn || ""; const vb = mv[2];
      const suspect = /<suspect>\s*true\s*<\/suspect>/i.test(vb);
      const mr = /<measResults>([\s\S]*?)<\/measResults>/.exec(vb);
      if (mr && Array.isArray(types)) {
        const vals = mr[1].trim().split(/\s+/);
        vals.forEach((v, i) => { if (types[i] !== undefined) rows.push({ t: end - dur * 1000, end, dur, obj, counter: types[i], value: v === "NIL" || v === "" ? NaN : Number(v), suspect }); });
      } else {
        vb.replace(/<r\b[^>]*p="(\d+)"[^>]*>([\s\S]*?)<\/r>/g, (m, p, v) => { const name = Array.isArray(types) ? types[Number(p) - 1] : types[p]; if (name !== undefined) rows.push({ t: end - dur * 1000, end, dur, obj, counter: name, value: v.trim() === "NIL" ? NaN : Number(v), suspect }); });
      }
    }
  }
  return { rows, meta };
};
TK.pm.isoDur = (s) => { const m = /P(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/.exec(s || ""); return m ? (Number(m[1] || 0) * 86400 + Number(m[2] || 0) * 3600 + Number(m[3] || 0) * 60 + Number(m[4] || 0)) : 900; };
TK.pm.shortObj = (ldn) => { const parts = String(ldn).split(","); const last = parts[parts.length - 1]; const i = last.indexOf("="); return i >= 0 ? last.slice(i + 1) : last; };

/* Wide CSV (time, object, counters...) or long CSV (time, object, counter, value) -> long rows */
TK.pm.fromTable = function (tb) {
  const H = tb.headers;
  const ti = tb.idx([/^(start|begin)[ _]?time$/i, /^(result|period|collection)[ _]?(start|time)/i, /^(date[ _]?)?time([ _]?stamp)?$/i, /^date$/i, /time/i, /date/i, /^(week|day|month)([ _]?(start|begin|of|ending|commencing))?$/i]);
  const oi = tb.idx([/^(cell|cell[ _]?name|cellname|eutrancell|nrcell|sector|object|obj|mo|moid|measobjldn)$/i, /^(ne|node|ne[ _]?name|site|element|managed[ _]?element|nf|peer|route|link)$/i, /cell/i, /object|node|element|site|peer|route/i], { not: [ti] });   // the finest object wins: a cell column over a site column
  const ci = tb.idx([/^(counter|measurement|meas[ _]?type|kpi[ _]?name|metric|indicator)$/i]);
  const vi = tb.idx([/^(value|val|count|result)$/i]);
  const di = tb.idx([/^(granularity|duration|period|gp)$/i]);
  const rows = [];
  const dur = (r) => (di >= 0 ? (TK.num(r[di]) || undefined) : undefined);   // no column: left open, the loader infers it from the timestamps
  if (ci >= 0 && vi >= 0) {
    for (const r of tb.rows) rows.push({ t: TK.parseTime(r[ti]), obj: oi >= 0 ? String(r[oi]) : "ALL", counter: String(r[ci]), value: TK.num(r[vi]), dur: dur(r) });
    return { rows, timeCol: H[ti], objCol: H[oi], counters: TK.uniq(rows.map((x) => x.counter)) };
  }
  const skip = new Set([ti, oi, di].filter((x) => x >= 0));
  const numCols = H.map((h, i) => i).filter((i) => !skip.has(i) && tb.rows.slice(0, 200).filter((r) => Number.isFinite(TK.num(r[i]))).length >= Math.min(5, tb.rows.length * 0.5));
  const textCols = H.map((h, i) => i).filter((i) => !skip.has(i) && !numCols.includes(i));
  for (const r of tb.rows) {
    const t = ti >= 0 ? TK.parseTime(r[ti]) : NaN; const obj = oi >= 0 ? String(r[oi]) : "ALL";
    const extra = {}; textCols.forEach((i) => (extra[H[i]] = r[i]));
    for (const i of numCols) rows.push({ t, obj, counter: H[i], value: TK.num(r[i]), dur: dur(r), extra });
  }
  return { rows, timeCol: H[ti], objCol: H[oi], counters: numCols.map((i) => H[i]), textCols: textCols.map((i) => H[i]) };
};

/* Aggregate long rows into a cube: key(obj,time) -> {counter: sum} with interval bookkeeping */
TK.pm.cube = function (rows, opts) {
  opts = opts || {};
  const by = opts.by || ((r) => r.obj + "|" + r.t);
  const m = new Map(); const dupes = { n: 0 }; const seen = new Set();
  for (const r of rows) {
    if (!Number.isFinite(r.value)) continue;
    const dk = r.obj + "|" + r.t + "|" + r.counter;
    if (seen.has(dk)) { dupes.n++; continue; }
    seen.add(dk);
    const k = by(r);
    if (!m.has(k)) m.set(k, { key: k, obj: r.obj, t: r.t, c: {} });
    const e = m.get(k); e.c[r.counter] = (e.c[r.counter] || 0) + r.value;
  }
  return { cells: Array.from(m.values()), duplicates: dupes.n };
};
/* Missing intervals per object, given expected step in seconds */
TK.pm.gaps = function (rows, step) {
  const byObj = TK.groupBy(rows.filter((r) => Number.isFinite(r.t)), (r) => r.obj);
  const out = []; let total = 0;
  for (const [obj, rs] of byObj) {
    const ts = TK.uniq(rs.map((r) => r.t)).sort((a, b) => a - b); if (ts.length < 2) continue;
    for (let i = 1; i < ts.length; i++) { const miss = Math.round((ts[i] - ts[i - 1]) / (step * 1000)) - 1; if (miss > 0) { total += miss; out.push({ obj, from: ts[i - 1] + step * 1000, to: ts[i] - step * 1000, missing: miss }); } }
  }
  return { list: out, total };
};

/* ---------- KPI expressions on counters: "100*(A+B)/C", names may contain . _ - [] : ---------- */
TK.expr = {
  compile(src) {
    const toks = []; const s = String(src); let i = 0;
    while (i < s.length) {
      const c = s[i];
      if (/\s/.test(c)) { i++; continue; }
      if ("+-*/()".includes(c)) { toks.push({ op: c }); i++; continue; }
      const num = /^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(s.slice(i)); if (num) { toks.push({ num: Number(num[0]) }); i += num[0].length; continue; }
      const id = /^(\[[^\]]+\]|[A-Za-z_][\w.:#\[\]]*(?:-(?=[A-Za-z_])[\w.:#\[\]]*)*)/.exec(s.slice(i)); if (id) { toks.push({ id: id[0].replace(/^\[|\]$/g, "") }); i += id[0].length; continue; }
      throw new Error(`Formula error near "${s.slice(i, i + 12)}"`);
    }
    const out = [], ops = [], prec = { "+": 1, "-": 1, "*": 2, "/": 2 }; let prev = null;
    for (const t of toks) {
      if (t.num !== undefined || t.id) out.push(t);
      else if (t.op === "(") ops.push(t);
      else if (t.op === ")") { while (ops.length && ops[ops.length - 1].op !== "(") out.push(ops.pop()); ops.pop(); }
      else { if (t.op === "-" && (!prev || (prev.op && prev.op !== ")"))) out.push({ num: 0 }); while (ops.length && ops[ops.length - 1].op !== "(" && prec[ops[ops.length - 1].op] >= prec[t.op]) out.push(ops.pop()); ops.push(t); }
      prev = t;
    }
    while (ops.length) out.push(ops.pop());
    const ids = TK.uniq(toks.filter((t) => t.id).map((t) => t.id));
    return { rpn: out, ids, src };
  },
  eval(c, vars) {
    const st = [];
    for (const t of c.rpn) {
      if (t.num !== undefined) st.push(t.num);
      else if (t.id) { const v = vars[t.id]; st.push(v === undefined ? NaN : v); }
      else { const b = st.pop(), a = st.pop(); st.push(t.op === "+" ? a + b : t.op === "-" ? a - b : t.op === "*" ? a * b : b === 0 ? NaN : a / b); }
    }
    return st.pop();
  },
};

/* SVG visual components. Colours come from CSS tokens so charts follow the theme;
   exports resolve the tokens to the light palette. */
TK.viz = {};
const V = TK.viz;
V.C = { navy: "var(--navy)", teal: "var(--teal)", red: "var(--red)", amber: "var(--amber)", green: "var(--green)", purple: "var(--purple)", blue: "var(--blue)", gray: "var(--muted)", ink: "var(--ink)", line: "var(--line)", soft: "var(--soft)", surface: "var(--surface)" };
V.PAL = [V.C.teal, V.C.navy, V.C.amber, V.C.purple, V.C.blue, V.C.red, V.C.green, V.C.gray];
V.e = TK.esc;
V.nice = (lo, hi, n) => {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { lo: 0, hi: 1, step: 0.25, ticks: [0, 0.25, 0.5, 0.75, 1] };
  if (lo === hi) { hi = lo + 1; lo = lo - 1; }
  const span = hi - lo, raw = span / (n || 5), mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw) || 10 * mag;
  const a = Math.floor(lo / step) * step, b = Math.ceil(hi / step) * step;
  const ticks = []; for (let v = a; v <= b + step / 2; v += step) ticks.push(Math.round(v / step) * step);
  return { lo: a, hi: b, step, ticks };
};
V.tick = (v, step) => { const d = step < 1 ? Math.min(3, Math.ceil(-Math.log10(step))) : 0; return TK.fmt(v, d); };
V.clip = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
/* Rendered width of a label: measured on a canvas in the page font and in Arial; without a canvas, Arial metrics per glyph (regular / bold, in 20/1000 em steps) plus 6 % */
V.AW = ["115??OD-446@1411??????????11@@@?VDDGGDBJG1<D?MGJDJGDBGDRDDB111:?4??<??1??..<.M????4<1?<G<<<404@", "14;??OG/446@1411??????????44@@@BTGGGGDBJG1?GBMGJDJGDBGDRDDB414@?4?B?B?4BB11?1OBBBB6?4B?J??<616@"];
V.tw = (s, px, bold) => { s = String(s); px = px || 12;
  const est = () => { const t = V.AW[bold ? 1 : 0]; let u = 0; for (const ch of s) { const k = ch.charCodeAt(0) - 32; u += k >= 0 && k < 95 ? (t.charCodeAt(k) - 35) * 20 : ch === "·" ? 278 : ch === "…" || ch === "—" || ch === "→" ? 1000 : 600; } return (u / 1000) * px * 1.06; };
  try {   // measured in the page font and in Arial (used by the PNG export), the wider wins; the table is the fallback
    if (!V._mc) { V._mc = document.createElement("canvas").getContext("2d"); V._ff = (getComputedStyle(document.body).getPropertyValue("--font-ui") || "Arial").trim() || "Arial"; }
    const w = bold ? 600 : 400; V._mc.font = `${w} ${px}px ${V._ff}`; const a = V._mc.measureText(s).width; V._mc.font = `${w} ${px}px Arial, Helvetica, sans-serif`; const b = V._mc.measureText(s).width;
    return Number.isFinite(a) && a > 0 ? Math.max(a, b) * 1.02 : s ? est() : 0;
  } catch (e) { return est(); }
};
/* Up to n lines of a label within a pixel width: whole words per line, the last line fitted */
V.lines = (s, px, bold, maxw, n) => { const ws = String(s).split(/\s+/).filter(Boolean), out = []; let cur = ""; n = n || 2;
  for (let i = 0; i < ws.length; i++) { const t = cur ? cur + " " + ws[i] : ws[i]; if (V.tw(t, px, bold) <= maxw || !cur) { cur = t; continue; } out.push(cur); cur = ws[i]; if (out.length === n - 1) { cur = ws.slice(i).join(" "); break; } }
  if (cur) out.push(cur); return out.slice(0, n).map((l) => V.fit(l, px, bold, maxw)); };
/* Clip a label to a pixel width rather than a letter count */
V.fit = (s, px, bold, maxw) => { s = String(s); if (V.tw(s, px, bold) <= maxw) return s; let lo = 0, hi = s.length - 1; while (lo < hi) { const m = Math.ceil((lo + hi) / 2); if (V.tw(s.slice(0, m).replace(/\s+$/, "") + "…", px, bold) <= maxw) lo = m; else hi = m - 1; } return s.slice(0, Math.max(lo, 1)).replace(/\s+$/, "") + "…"; };   // longest prefix that fits, by halving
/* a fill set on a classed <text> must win over the class colour: CSS rules beat presentation attributes, so it moves into style */
V.textFill = (body) => body.replace(/<text\b([^>]*)>/g, (m, a) => { if (/\sstyle=/.test(a) || !/\sclass=/.test(a)) return m; const f = /\sfill="([^"]+)"/.exec(a); return f ? `<text${a.replace(f[0], "")} style="fill:${f[1]}">` : m; });
V.svg = (w, h, body, cls) => `<svg class="${cls || "viz"}" viewBox="0 0 ${w} ${h}" width="100%" role="img" xmlns="http://www.w3.org/2000/svg" font-family="var(--font-ui)">${V.textFill(body)}</svg>`;

/* Ranked horizontal bars: items [{label, sub, value, text, tag, tagColor, color, flag}] */
V.bars = (items, o) => {
  o = o || {};
  if (typeof window !== "undefined" && window.innerWidth < 600 && !o.wide) {
    const w = 360, rh = 60, top = o.title ? 30 : 2, mx = o.max || Math.max(...items.map((i) => Math.abs(i.value)), 1e-9); let s = o.title ? `<text x="0" y="17" class="vt">${V.e(V.fit(o.title, 15, true, w))}</text>` : "";
    items.forEach((it, i) => { const y = top + i * rh, c = it.color || (it.flag === false ? V.C.teal : o.color || V.C.red), vt = String(it.text !== undefined ? it.text : TK.fmt(it.value, 1)), vw = Math.min(w * 0.55, V.tw(vt, 13, true) * 1.15 + 6), tg = it.tag ? V.fit(it.tag, 11, true, 130) : "", tw = tg ? V.tw(tg, 11, true) * 1.12 + 8 : 0;
      s += `<text x="0" y="${y + 15}" class="vl">${V.e(V.fit(it.label, 13, true, w - vw - 8))}</text><text x="${w}" y="${y + 15}" text-anchor="end" class="vv">${V.e(V.fit(vt, 13, true, w * 0.55))}</text><rect x="0" y="${y + 22}" width="${w}" height="11" rx="5.5" fill="${V.C.soft}"/><rect x="0" y="${y + 22}" width="${Math.max(5, (w * Math.abs(it.value)) / mx)}" height="11" rx="5.5" fill="${c}"/>`;
      if (it.sub) s += `<text x="0" y="${y + 48}" class="vs">${V.e(V.fit(it.sub, 12, false, w - tw - 4))}</text>`; if (tg) s += `<text x="${w}" y="${y + 48}" text-anchor="end" class="vtag" fill="${it.tagColor || V.C.navy}">${V.e(tg)}</text>`; });
    return V.svg(w, top + items.length * rh + 2, s, "viz narrow");
  } const w = o.w || 760, rh = o.rh || 46, top = o.title ? 34 : 6, lw = o.lw || 250, vw = o.vw || 90, tw = items.some((i) => i.tag) ? (o.tagw || 140) : 0;
  const h = top + items.length * rh + 6; const max = o.max || Math.max(...items.map((i) => Math.abs(i.value)), 1e-9);
  const bx = lw + 10, bw = w - lw - vw - tw - 30;
  let s = o.title ? `<text x="0" y="18" class="vt">${V.e(o.title)}</text>` : "";
  items.forEach((it, i) => {
    const y = top + i * rh, c = it.color || (it.flag === false ? V.C.teal : o.color || V.C.red);
    if (it.focus) s += `<rect x="-4" y="${y + 2}" width="${w + 8}" height="${rh - 4}" rx="8" fill="var(--focus)" stroke="${V.C.red}" stroke-width="1.5"/>`;
    s += `<text x="0" y="${y + (it.sub ? 19 : 27)}" class="vl">${V.e(V.fit(it.label, 13, true, lw - 2))}</text>`;
    if (it.sub) s += `<text x="0" y="${y + 36}" class="vs">${V.e(V.fit(it.sub, 12, false, lw - 2))}</text>`;   // labels are fitted to the label column, so they never run into the bar
    s += `<rect x="${bx}" y="${y + 15}" width="${bw}" height="16" rx="8" fill="${V.C.soft}"/>`;
    s += `<rect x="${bx}" y="${y + 15}" width="${Math.max(6, (bw * Math.abs(it.value)) / max)}" height="16" rx="8" fill="${c}"/>`;
    const vt = String(it.text !== undefined ? it.text : TK.fmt(it.value, 1)), mono = vt.length * 13 * 0.62 <= vw - 6;   // a value too long for the bold figure column drops to the smaller label face
    s += `<text x="${bx + bw + 10}" y="${y + 28}" class="${mono ? "vv" : "vs"}">${V.e(mono ? vt : V.fit(vt, 12, false, vw - 8))}</text>`;
    if (it.tag) { const tx = w - 4; s += `<text x="${tx}" y="${y + 28}" text-anchor="end" class="vtag" fill="${it.tagColor || V.C.navy}">${V.e(V.fit(it.tag, 11, true, (tw - 4) / 1.12))}</text>`; }
  });
  return V.svg(w, h, s);
};

/* Line chart: series [{name, values:[...], color, dash, area}], x labels, opts {limit:{v,label}, band:{from,to,label}, marks:[{i,v,label,color}], yfmt, ylabel, fc (forecast start index)} */
V.line = (series, xl, o) => {
  o = o || {}; const w = o.w || 760, h = o.h || 300, L = 54, R = 16, B = 34;
  // the legend gets its own room: beside the axis label when both fit, on a row above it otherwise
  const legS = series.filter((se) => se.legend !== false && String(se.name || "") !== ""), needLeg = (series.length > 1 && legS.length > 0) || (!!o.legend && legS.length > 0), legW = needLeg ? legS.reduce((a, se) => a + String(se.name).length * 6.6 + 26, 0) : 0, ylW = o.ylabel ? String(o.ylabel).length * 6.4 : 0;
  const twoRows = needLeg && !o.title && L + ylW + legW > w - 24, T = o.title ? 40 : needLeg ? (twoRows ? 62 : 44) : 18, legY = o.title ? T - 20 : 16;
  const all = series.flatMap((s) => s.values).filter(Number.isFinite).concat(o.limit ? [o.limit.v] : [], o.yband ? [o.yband.lo, o.yband.hi].filter(Number.isFinite) : []);
  const nk = V.nice(o.ymin !== undefined ? o.ymin : Math.min(...all), o.ymax !== undefined ? o.ymax : Math.max(...all), 5);
  const n = Math.max(...series.map((s) => s.values.length), xl ? xl.length : 0);
  const X = (i) => L + ((w - L - R) * i) / Math.max(n - 1, 1), Y = (v) => T + (h - T - B) * (1 - (v - nk.lo) / (nk.hi - nk.lo));
  let s = o.title ? `<text x="0" y="18" class="vt">${V.e(o.title)}</text>` : "";
  if (o.ylabel) s += `<text x="${L}" y="${Math.max(T - 8, 13)}" class="vs">${V.e(o.ylabel)}</text>`;
  for (const t of nk.ticks) s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="${V.C.line}" stroke-width="1"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${V.e(o.yfmt ? o.yfmt(t) : V.tick(t, nk.step))}</text>`;
  if (o.band) s += `<rect x="${X(o.band.from)}" y="${T}" width="${X(o.band.to) - X(o.band.from)}" height="${h - T - B}" fill="var(--bandfill)"/><text x="${(X(o.band.from) + X(o.band.to)) / 2}" y="${T + 14}" text-anchor="middle" class="vs">${V.e(o.band.label || "")}</text>`;
  if (o.yband && Number.isFinite(o.yband.lo) && Number.isFinite(o.yband.hi)) s += `<rect x="${L}" y="${Y(o.yband.hi)}" width="${w - L - R}" height="${Math.max(3, Y(o.yband.lo) - Y(o.yband.hi))}" fill="var(--bandfill)"/>${o.yband.label ? `<text x="${L + 6}" y="${Y(o.yband.hi) - 5}" class="vs">${V.e(o.yband.label)}</text>` : ""}`;   // a range of values, e.g. a baseline ± its allowed spread
  const step = o.xstep || Math.max(1, Math.ceil(n / 8));
  (xl || []).forEach((x, i) => { if ((i % step === 0 && (n - 1 - i >= Math.max(1, step * 0.6) || i === n - 1)) || i === n - 1) s += `<text x="${X(i)}" y="${h - 12}" text-anchor="${i === n - 1 && n > 1 ? "end" : i === 0 ? "start" : "middle"}" class="vs">${V.e(x)}</text>`; });
  if (o.limit) s += `<line x1="${L}" x2="${w - R}" y1="${Y(o.limit.v)}" y2="${Y(o.limit.v)}" stroke="${V.C.red}" stroke-width="2" stroke-dasharray="7 5"/><text x="${L + 6}" y="${Y(o.limit.v) - 6}" class="vs" fill="${V.C.red}">${V.e(o.limit.label || "")}</text>`;
  series.forEach((se, k) => {
    const c = se.color || V.PAL[k % V.PAL.length]; const pts = se.values.map((v, i) => [X(i), Number.isFinite(v) ? Y(v) : null]);
    const segs = []; let cur = [];
    pts.forEach((p, i) => { if (p[1] === null) { if (cur.length) segs.push(cur); cur = []; } else cur.push([p[0], p[1], i]); });
    if (cur.length) segs.push(cur);
    for (const sg of segs) {
      if (se.area && sg.length > 1) s += `<path d="M${sg.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join("L")}L${sg[sg.length - 1][0].toFixed(1)},${(h - B).toFixed(1)}L${sg[0][0].toFixed(1)},${(h - B).toFixed(1)}Z" fill="${c}" opacity="0.12"/>`;
      if (o.fc !== undefined && !se.noFc) {
        const a = sg.filter((p) => p[2] <= o.fc), b = sg.filter((p) => p[2] >= o.fc);
        if (a.length > 1) s += `<polyline points="${a.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round"/>`;
        if (b.length > 1) s += `<polyline points="${b.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}" fill="none" stroke="${c}" stroke-width="3" stroke-dasharray="8 6"/>`;
      } else if (sg.length > 1) s += `<polyline points="${sg.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}" fill="none" stroke="${c}" stroke-width="${se.width || 3}" stroke-linejoin="round" ${se.dash ? 'stroke-dasharray="6 5"' : ""}/>`;
      if (sg.length === 1 || se.dots) sg.forEach((p) => (s += `<circle cx="${p[0]}" cy="${p[1]}" r="3.5" fill="${c}"/>`));
    }
    const last = [...pts].reverse().find((p) => p[1] !== null); if (last && !se.noEnd) s += `<circle cx="${last[0]}" cy="${last[1]}" r="5" fill="${c}"/>`;
  });
  if (needLeg) { let lx = w - R; [...series].reverse().forEach((se, k) => { if (!legS.includes(se)) return; const c = se.color || V.PAL[(series.length - 1 - k) % V.PAL.length]; const tw = String(se.name).length * 6.6 + 26; lx -= tw; s += `<rect x="${Math.max(0, lx)}" y="${legY - 8}" width="14" height="4" rx="2" fill="${c}"/><text x="${Math.max(0, lx) + 18}" y="${legY}" class="vs">${V.e(se.name)}</text>`; }); }
  (o.marks || []).forEach((m) => { const x = X(m.i), y = Y(m.v); const c = m.color || V.C.red; const hw = V.tw(m.label || "", 13, true) / 2 + 4, below = m.below || y - 28 < 2; s += `<circle cx="${x}" cy="${y}" r="9" fill="none" stroke="${c}" stroke-width="2.5"/><text x="${TK.clamp(x, L + hw, w - R - hw)}" y="${y + (below ? 26 : -14)}" text-anchor="middle" class="vl" fill="${c}">${V.e(m.label)}</text>`; });   // a mark near the top puts its label below
  return V.svg(w, h, s);
};

/* Vertical columns: items [{label, value, color, text}] */
V.columns = (items, o) => {
  o = o || {}; const w = o.w || 760, h = o.h || 260, L = 50, B = 40, T = (o.title ? 38 : 14) + (o.values ? 12 : 0), R = 10;   // value labels above the tallest column need room
  const nk = V.nice(0, Math.max(...items.map((i) => i.value), 1e-9), 4); const n = items.length;
  const bw = Math.min(46, ((w - L - R) / n) * 0.7), X = (i) => L + ((w - L - R) * (i + 0.5)) / n, Y = (v) => T + (h - T - B) * (1 - v / nk.hi);
  let s = o.title ? `<text x="0" y="18" class="vt">${V.e(o.title)}</text>` : "";
  for (const t of nk.ticks) s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="${V.C.line}"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${V.tick(t, nk.step)}</text>`;
  const step = Math.max(1, Math.ceil(n / 12));
  items.forEach((it, i) => {
    s += `<rect x="${X(i) - bw / 2}" y="${Y(it.value)}" width="${bw}" height="${Math.max(0, h - B - Y(it.value))}" rx="4" fill="${it.color || o.color || V.C.teal}"/>`;
    if (o.values) s += `<text x="${X(i)}" y="${Y(it.value) - 6}" text-anchor="middle" class="vs">${V.e(it.text || TK.fmt(it.value))}</text>`;
    if (i % step === 0) s += `<text x="${X(i)}" y="${h - 16}" text-anchor="middle" class="vs">${V.e(V.clip(it.label, 10))}</text>`;
  });
  if (o.limit) s += `<line x1="${L}" x2="${w - R}" y1="${Y(o.limit.v)}" y2="${Y(o.limit.v)}" stroke="${V.C.red}" stroke-width="2" stroke-dasharray="7 5"/><text x="${w - R}" y="${Y(o.limit.v) - 6}" text-anchor="end" class="vs" fill="${V.C.red}">${V.e(o.limit.label)}</text>`;
  return V.svg(w, h, s);
};

/* Heat matrix: rows, cols, vals[r][c] in 0..1 (0 good, 1 bad), txt[r][c] */
V.heat = (rows, cols, vals, txt, o) => {
  o = o || {}; const lw = o.lw || 190, cw = o.cw || Math.max(70, Math.min(130, (720 - lw) / cols.length)), rh = o.rh || 38;
  const flat = cols.every((c) => V.tw(c, 12) <= cw - 4), rad = (32 * Math.PI) / 180;   // headers too wide for their column are set at an angle, in full
  const heads = cols.map((c) => V.fit(c, 12, false, flat ? cw - 4 : 170));
  const T = flat ? 40 : Math.max(40, Math.ceil(Math.sin(rad) * Math.max(...heads.map((c) => V.tw(c, 12)))) + 24);
  const padR = flat ? 6 : Math.max(6, Math.ceil(Math.cos(rad) * V.tw(heads[heads.length - 1], 12) - cw / 2 + 12));
  const w = lw + cols.length * cw + padR, h = T + rows.length * rh + 4;
  const col = (v) => { if (!Number.isFinite(v)) return V.C.soft; return v < 0.33 ? `color-mix(in srgb, var(--green) ${Math.round(82 + v * 50)}%, var(--surface))` : v < 0.66 ? `color-mix(in srgb, var(--amber) ${Math.round(86 + (v - 0.33) * 40)}%, var(--surface))` : `color-mix(in srgb, var(--red) ${Math.round(88 + (v - 0.66) * 35)}%, var(--surface))`; };
  let s = "";
  cols.forEach((c, j) => { const cx = lw + j * cw + cw / 2; s += flat ? `<text x="${cx}" y="${T - 12}" text-anchor="middle" class="vs">${V.e(heads[j])}</text>` : `<text x="${cx - 6}" y="${T - 10}" class="vs" transform="rotate(-32 ${cx - 6} ${T - 10})">${V.e(heads[j])}</text>`; });
  rows.forEach((r, i) => {
    s += `<text x="0" y="${T + i * rh + rh / 2 + 5}" class="vl">${V.e(V.fit(r, 13, true, lw - 6))}</text>`;
    cols.forEach((c, j) => {
      const v = vals[i][j]; const x = lw + j * cw, y = T + i * rh;
      s += `<rect x="${x + 2}" y="${y + 2}" width="${cw - 4}" height="${rh - 4}" rx="6" fill="${col(v)}"/>`;
      if (txt && txt[i] && txt[i][j] !== undefined) s += `<text x="${x + cw / 2}" y="${y + rh / 2 + 5}" text-anchor="middle" class="${Number.isFinite(v) ? "vh" : "vs"}">${V.e(txt[i][j])}</text>`;
      if (o.marks && o.marks.some((m) => m.r === i && m.c === j)) s += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${rh - 2}" rx="7" fill="none" stroke="${V.C.ink}" stroke-width="2.5"/>`;
    });
  });
  return V.svg(w, h, s);
};

/* Ladder (sequence diagram): lanes [{id,label}], msgs [{from,to,label,sub,t,fail,first,color}] */
V.ladder = (lanes, msgs, o) => {
  o = o || {}; const lw = 150, w = Math.max(o.w || 760, lanes.length * lw), T = 50, rh = 44, h = T + msgs.length * rh + 30;
  const X = {}; lanes.forEach((l, i) => (X[l.id] = 70 + ((w - 140) * i) / Math.max(lanes.length - 1, 1)));
  let s = "";
  lanes.forEach((l) => { s += `<line x1="${X[l.id]}" x2="${X[l.id]}" y1="${T - 8}" y2="${h - 10}" stroke="${V.C.line}" stroke-dasharray="4 5"/><rect x="${X[l.id] - 62}" y="4" width="124" height="28" rx="14" fill="${V.C.navy}"/><text x="${X[l.id]}" y="23" text-anchor="middle" class="vb">${V.e(V.fit(l.label, 12, true, 116))}</text>`; });
  msgs.forEach((m, i) => {
    const y = T + i * rh + 18, x1 = X[m.from], x2 = X[m.to]; if (x1 === undefined || x2 === undefined) return;
    const c = m.fail ? V.C.red : m.color || V.C.teal, dir = x2 >= x1 ? 1 : -1;
    if (x1 === x2) { s += `<path d="M${x1},${y} h40 v14 h-40" fill="none" stroke="${c}" stroke-width="2"/>`; }
    else s += `<line x1="${x1}" x2="${x2 - dir * 8}" y1="${y}" y2="${y}" stroke="${c}" stroke-width="${m.fail ? 3 : 2}" ${m.dash ? 'stroke-dasharray="6 4"' : ""}/><path d="M${x2},${y} l${-dir * 10},-5 v10 z" fill="${c}"/>`;
    const self = x1 === x2, mx = self ? x1 + 50 : (x1 + x2) / 2, an = self ? "start" : "middle";
    s += `<text x="${mx}" y="${self ? y + 5 : y - 6}" text-anchor="${an}" class="vl" fill="${m.fail ? V.C.red : m.color || V.C.ink}">${V.e(V.clip(m.label, 46))}</text>`;
    if (m.sub) s += `<text x="${mx}" y="${self ? y + 21 : y + 15}" text-anchor="${an}" class="vs" fill="${m.fail ? V.C.red : V.C.gray}">${V.e(V.clip(m.sub, 60))}</text>`;
    if (m.t !== undefined) s += `<text x="4" y="${y + 4}" class="vs">${V.e(m.t)}</text>`;
    if (m.first) { const tw = Math.max(Math.abs(x2 - x1) + 8, V.tw(V.clip(m.label, 46), 13, true) + 20, m.sub ? V.tw(V.clip(m.sub, 60), 12) + 20 : 0), bx = self ? x1 - 4 : Math.max(0, Math.min(w - tw, mx - tw / 2)); s += `<rect x="${bx}" y="${y - 22}" width="${tw}" height="44" rx="8" fill="none" stroke="${V.C.red}" stroke-width="2" stroke-dasharray="3 3"/>`; }   // the outline holds the arrow and its words
  });
  return V.svg(w, h, s, "viz ladder");
};

/* Timeline: events [{time, sub, title, detail, color, tag, first}] */
V.timeline = (events, o) => {
  o = o || {}; const w = o.w || 760, rh = 58, T = 14, h = T + events.length * rh + 8, AX = 120;
  let s = `<line x1="${AX}" x2="${AX}" y1="${T}" y2="${h - 8}" stroke="${V.C.line}" stroke-width="4" stroke-linecap="round"/>`;
  events.forEach((e, i) => {
    const y = T + i * rh + 22, c = e.color || V.C.navy;
    s += `<text x="${AX - 18}" y="${y}" text-anchor="end" class="vl">${V.e(e.time)}</text>`;
    if (e.sub) s += `<text x="${AX - 18}" y="${y + 16}" text-anchor="end" class="vs">${V.e(e.sub)}</text>`;
    s += `<circle cx="${AX}" cy="${y - 4}" r="8" fill="${c}" stroke="var(--surface)" stroke-width="3"/>`;
    if (e.first) s += `<circle cx="${AX}" cy="${y - 4}" r="14" fill="none" stroke="${V.C.red}" stroke-width="2.5"/>`;
    s += `<text x="${AX + 22}" y="${y}" class="vl">${V.e(V.fit(e.title, 13, true, w - AX - 26 - (e.tag ? V.tw(e.tag, 11, true) * 1.12 + 14 : 0)))}</text>`;
    if (e.detail) s += `<text x="${AX + 22}" y="${y + 16}" class="vs">${V.e(V.fit(e.detail, 12, false, w - AX - 26))}</text>`;
    if (e.tag) s += `<text x="${w - 2}" y="${y}" text-anchor="end" class="vtag" fill="${c}">${V.e(e.tag)}</text>`;
  });
  return V.svg(w, h, s);
};

/* 100% split bar with legend: parts [{label, value, color}] */
V.split = (parts, o) => {
  o = o || {}; const w = o.w || 760; const tot = TK.sum(parts.map((p) => p.value)) || 1; let x = 0, s = "", two = false; const small = [];
  parts.forEach((p, i) => {
    const pw = (w * p.value) / tot; const c = p.color || V.PAL[i % V.PAL.length]; const pct = Math.round((100 * p.value) / tot);
    s += `<rect x="${x + 1}" y="0" width="${Math.max(0, pw - 2)}" height="46" rx="8" fill="${c}"/>`;
    if (pw > 54) s += `<text x="${x + pw / 2}" y="29" text-anchor="middle" class="vb">${pct}%</text>`;
    if (pw >= 70) { const ls = V.lines(p.label, 12, false, pw - 8, 2); ls.forEach((l, j) => (s += `<text x="${x + pw / 2}" y="${68 + j * 16}" text-anchor="middle" class="vs">${V.e(l)}</text>`)); if (ls.length > 1) two = true; }   // a long label takes a second line
    else small.push({ label: p.label, pct, c });
    x += pw;
  });
  let h = two ? 96 : 80;
  if (small.length) { let lx = 0, ly = h + 6; small.forEach((m) => { const t = `${m.label} ${m.pct}%`, iw = V.tw(t, 12) + 34; if (lx > 0 && lx + iw > w) { lx = 0; ly += 22; } s += `<rect x="${lx}" y="${ly}" width="12" height="12" rx="3" fill="${m.c}"/><text x="${lx + 17}" y="${ly + 10}" class="vs">${V.e(V.fit(t, 12, false, w - 17))}</text>`; lx += iw; }); h = ly + 20; }
  return V.svg(w, h, s);
};

/* Funnel: stages [{label, value, text}] */
V.funnel = (stages, o) => {
  o = o || {}; const w = o.w || 760, rh = 54, h = stages.length * (rh + 8); const max = Math.max(...stages.map((s) => s.value), 1); let s = "";
  stages.forEach((st, i) => {
    const bw = Math.max(120, (w * st.value) / max), y = i * (rh + 8);
    s += `<rect x="${(w - bw) / 2}" y="${y}" width="${bw}" height="${rh}" rx="12" fill="${st.color || `color-mix(in srgb, var(--teal) ${100 - i * 18}%, var(--navy))`}"/>`;
    s += `<text x="${w / 2}" y="${y + 22}" text-anchor="middle" class="vb">${V.e(st.label)}</text><text x="${w / 2}" y="${y + 42}" text-anchor="middle" class="vbig">${V.e(st.text || TK.fmt(st.value))}</text>`;
  });
  return V.svg(w, h, s);
};

V.spark = (vals, o) => {
  o = o || {}; const w = o.w || 200, h = o.h || 44; const f = vals.filter(Number.isFinite); if (f.length < 2) return "";
  const lo = Math.min(...f), hi = Math.max(...f), r = hi - lo || 1;
  const pts = vals.map((v, i) => Number.isFinite(v) ? [(w - 6) * (i / (vals.length - 1)) + 3, h - 4 - ((h - 8) * (v - lo)) / r] : null).filter(Boolean);
  const c = o.color || V.C.teal;
  return `<svg class="spark" viewBox="0 0 ${w} ${h}" width="100%" height="${h}" preserveAspectRatio="none"><path d="M${pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join("L")}L${pts[pts.length - 1][0]},${h}L${pts[0][0]},${h}Z" fill="${c}" opacity="0.13"/><polyline points="${pts.map((p) => p[0].toFixed(1) + "," + p[1].toFixed(1)).join(" ")}" fill="none" stroke="${c}" stroke-width="2.2" vector-effect="non-scaling-stroke"/><circle cx="${pts[pts.length - 1][0]}" cy="${pts[pts.length - 1][1]}" r="3" fill="${c}"/></svg>`;
};

V.ring = (frac, o) => {
  o = o || {}; const r = 30, c = 2 * Math.PI * r, col = o.color || V.C.teal;
  return `<svg class="ring" viewBox="0 0 80 80" width="80" height="80"><circle cx="40" cy="40" r="${r}" fill="none" stroke="${V.C.soft}" stroke-width="10"/><circle cx="40" cy="40" r="${r}" fill="none" stroke="${col}" stroke-width="10" stroke-dasharray="${(c * TK.clamp(frac, 0, 1)).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 40 40)" stroke-linecap="round"/><text x="40" y="45" text-anchor="middle" class="vl">${V.e(o.text || Math.round(frac * 100) + "%")}</text></svg>`;
};

/* Geo map: sites [{id,lat,lon,sectors:[{az,bw,color,r}]}], points [{lat,lon,color,r}], lines [{a:[lat,lon],b:[lat,lon],color,dash,w}], labels [{lat,lon,text,color}] */
V.map = (o) => {
  const w = o.w || 760, h = o.h || 460, pad = 30;
  const pts = [].concat((o.sites || []).map((s) => [s.lat, s.lon]), (o.points || []).map((p) => [p.lat, p.lon]), (o.extra || []));
  if (!pts.length) return V.svg(w, h, `<text x="${w / 2}" y="${h / 2}" text-anchor="middle" class="vs">No coordinates in the files</text>`);
  let la0 = Math.min(...pts.map((p) => p[0])), la1 = Math.max(...pts.map((p) => p[0])), lo0 = Math.min(...pts.map((p) => p[1])), lo1 = Math.max(...pts.map((p) => p[1]));
  const kx = Math.cos(((la0 + la1) / 2) * Math.PI / 180);
  const sx = (lo1 - lo0) * kx || 0.01, sy = la1 - la0 || 0.01; const sc = Math.min((w - 2 * pad) / sx, (h - 2 * pad) / sy);
  const ox = (w - sx * sc) / 2, oy = (h - sy * sc) / 2;
  const P = (la, lo) => [ox + (lo - lo0) * kx * sc, h - (oy + (la - la0) * sc)];
  const kmPx = sc / 111.32;
  let s = `<rect x="0" y="0" width="${w}" height="${h}" rx="12" fill="var(--mapbg)"/>`;
  for (let g = 1; g < 6; g++) s += `<line x1="${(w * g) / 6}" x2="${(w * g) / 6}" y1="0" y2="${h}" stroke="${V.C.line}" stroke-width="0.6"/><line y1="${(h * g) / 6}" y2="${(h * g) / 6}" x1="0" x2="${w}" stroke="${V.C.line}" stroke-width="0.6"/>`;
  (o.cells || []).forEach((c) => { const [x, y] = P(c.lat, c.lon); const r = Math.max(2, (c.km || 0.25) * kmPx); s += `<rect x="${(x - r).toFixed(1)}" y="${(y - r).toFixed(1)}" width="${(2 * r).toFixed(1)}" height="${(2 * r).toFixed(1)}" fill="${c.color}" opacity="${c.op || 0.75}"/>`; });
  (o.points || []).forEach((p) => { const [x, y] = P(p.lat, p.lon); s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${p.r || 3}" fill="${p.color || V.C.teal}" opacity="${p.op || 0.9}"/>`; });
  (o.lines || []).forEach((l) => { const [x1, y1] = P(l.a[0], l.a[1]), [x2, y2] = P(l.b[0], l.b[1]); s += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${l.color || V.C.navy}" stroke-width="${l.w || 2}" ${l.dash ? 'stroke-dasharray="6 4"' : ""} opacity="0.9"/>`; });
  (o.sites || []).forEach((st) => {
    const [x, y] = P(st.lat, st.lon);
    (st.sectors || []).forEach((sc2) => {
      const R = sc2.r || 22, a0 = ((sc2.az - (sc2.bw || 65) / 2 - 90) * Math.PI) / 180, a1 = ((sc2.az + (sc2.bw || 65) / 2 - 90) * Math.PI) / 180;
      s += `<path d="M${x},${y} L${(x + R * Math.cos(a0)).toFixed(1)},${(y + R * Math.sin(a0)).toFixed(1)} A${R},${R} 0 0 1 ${(x + R * Math.cos(a1)).toFixed(1)},${(y + R * Math.sin(a1)).toFixed(1)} Z" fill="${sc2.color || V.C.teal}" opacity="${sc2.op || 0.55}" stroke="var(--surface)" stroke-width="1"/>`;
    });
    s += `<circle cx="${x}" cy="${y}" r="${st.r || 4.5}" fill="${st.color || V.C.navy}" stroke="var(--surface)" stroke-width="1.5"/>`;
    if (st.label) { const rt = x + 8 + String(st.label).length * 6.6 > w - 6; s += `<text x="${rt ? x - 8 : x + 8}" y="${y - 7}" text-anchor="${rt ? "end" : "start"}" class="vs" fill="${V.C.ink}">${V.e(st.label)}</text>`; }
  });
  (o.labels || []).forEach((l) => { const [x, y] = P(l.lat, l.lon); let an = l.anchor || "middle", tx = x + (l.dx || 0); const tw = String(l.text).length * 7; if (an === "start" && tx + tw > w - 6) { an = "end"; tx = x - Math.abs(l.dx || 0); } if (an === "end" && tx - tw < 6) { an = "start"; tx = x + Math.abs(l.dx || 0); } if (an === "middle") tx = TK.clamp(tx, tw / 2 + 4, w - tw / 2 - 4); s += `<text x="${tx}" y="${TK.clamp(y + (l.dy || 0), 14, h - 34)}" class="vl" paint-order="stroke" stroke="var(--surface)" stroke-width="4" stroke-linejoin="round" text-anchor="${an}" fill="${l.color || V.C.ink}">${V.e(l.text)}</text>`; });
  if (o.legend) { const lw2 = o.legend.reduce((a, g) => a + g.label.length * 6.5 + 36, 0); s += `<rect x="4" y="${h - 34}" width="${Math.min(w - 8, lw2 + 6)}" height="26" rx="7" fill="var(--surface)" opacity="0.88"/>`; let lx = 12; o.legend.forEach((g) => { s += `<rect x="${lx}" y="${h - 26}" width="12" height="12" rx="3" fill="${g.color}"/><text x="${lx + 17}" y="${h - 16}" class="vs">${V.e(g.label)}</text>`; lx += g.label.length * 6.5 + 36; }); }
  const km = [0.5, 1, 2, 5, 10, 20, 50].find((k) => k * kmPx > 60) || 50; s += `<line x1="${w - 20 - km * kmPx}" x2="${w - 20}" y1="${h - 20}" y2="${h - 20}" stroke="${V.C.ink}" stroke-width="2"/><text x="${w - 20}" y="${h - 26}" text-anchor="end" class="vs">${km} km</text>`;
  return V.svg(w, h, s, "viz map");
};

/* Waterfall (link budget): rows [{label, value, kind:'base'|'step'|'total', text}] */
V.waterfall = (rows, o) => {
  o = o || {}; const w = o.w || 760, rh = 34, lw = 230, T = 6, h = T + rows.length * rh + 10;
  let run = 0; const spans = rows.map((r) => { let a, b; if (r.kind === "base") { a = 0; b = r.value; run = r.value; } else if (r.kind === "total") { a = 0; b = run; } else { a = run; b = run + r.value; run = b; } return [Math.min(a, b), Math.max(a, b)]; });
  const lo = Math.min(0, ...spans.map((x) => x[0])), hi = Math.max(...spans.map((x) => x[1]));
  const X = (v) => lw + 10 + ((w - lw - 112) * (v - lo)) / (hi - lo || 1); let s = "";
  rows.forEach((r, i) => {
    const y = T + i * rh; const [a, b] = spans[i]; const c = r.kind === "total" ? V.C.navy : r.kind === "base" ? V.C.teal : r.value >= 0 ? V.C.green : V.C.red;
    s += `<text x="0" y="${y + 22}" class="vl">${V.e(r.label)}</text><rect x="${X(a)}" y="${y + 8}" width="${Math.max(3, X(b) - X(a))}" height="18" rx="4" fill="${c}"/><text x="${w - 4}" y="${y + 22}" text-anchor="end" class="vv">${V.e(r.text || TK.fmt(r.value, 1))}</text>`;
  });
  return V.svg(w, h, s);
};

/* Storm tree: root {title, detail}, groups [{label, n}], total */
V.tree = (root, groups, o) => {
  o = o || {}; const w = o.w || 760, h = 330; const n = groups.length; let s = "";
  const rnd = TK.rng(7);
  for (let k = 0; k < Math.min(140, o.total || 100); k++) { const g = k % n; const gx = ((g + 0.5) * w) / n; s += `<circle cx="${(gx + rnd.norm(0, w / n / 4)).toFixed(1)}" cy="${(280 + rnd() * 40).toFixed(1)}" r="3.2" fill="${V.C.red}" opacity="${(0.35 + rnd() * 0.5).toFixed(2)}"/>`; }
  groups.forEach((g, i) => { const gx = ((i + 0.5) * w) / n; s += `<path d="M${gx},166 C${gx},120 ${w / 2},130 ${w / 2},96" fill="none" stroke="${V.C.amber}" stroke-width="3"/><path d="M${gx},252 L${gx},206" stroke="${V.C.red}" stroke-width="1.5" stroke-dasharray="3 3"/><rect x="${gx - Math.min(110, w / n / 2 - 8)}" y="166" width="${Math.min(220, w / n - 16)}" height="40" rx="10" fill="var(--surface)" stroke="${V.C.amber}" stroke-width="2"/><text x="${gx}" y="190" text-anchor="middle" class="vl">${V.e(V.clip(g.label + " · " + g.n, Math.floor(Math.min(220, w / n - 16) / 7)))}</text>`; });
  s += `<rect x="${w / 2 - 230}" y="22" width="460" height="74" rx="14" fill="var(--surface)" stroke="${V.C.red}" stroke-width="3"/><text x="${w / 2 - 210}" y="44" class="vtag" fill="${V.C.red}">ROOT ALARM</text><text x="${w / 2 - 210}" y="66" class="vl">${V.e(V.clip(root.title, 58))}</text><text x="${w / 2 - 210}" y="86" class="vs">${V.e(V.clip(root.detail || "", 70))}</text>`;
  return V.svg(w, h, s);
};

/* ---------- export helpers: SVG -> PNG/JPEG with resolved tokens ---------- */
TK.EXPORT_TOKENS = { "--navy": "#1B3A2B", "--teal": "#078691", "--red": "#C8322C", "--amber": "#B0890A", "--green": "#0B7F4B", "--purple": "#027172", "--blue": "#0B7EAC", "--muted": "#5B6573", "--ink": "#1A1F26", "--line": "#D9DDE3", "--soft": "#ECEEF1", "--surface": "#FFFFFF", "--focus": "#FDECEC", "--bandfill": "#E7F4F4", "--mapbg": "#F3F5F7", "--bg": "#FFFFFF", "--panel": "#FFFFFF", "--panel2": "#FAFAF7", "--chip": "#ECEEF1", "--on": "#FFFFFF", "--accent": "#006C9B", "--font-display": "Arial, Helvetica, sans-serif", "--font-mono": "Arial, Helvetica, sans-serif", "--font-ui": "Arial, Helvetica, sans-serif" };
TK.resolveSvg = (svg) => {
  let s = svg.replace(/var\((--[\w-]+)\)/g, (m, k) => TK.EXPORT_TOKENS[k] || "#555");
  s = s.replace(/color-mix\(in srgb,\s*(#[0-9A-Fa-f]{6})\s+(\d+)%,\s*(#[0-9A-Fa-f]{6})\)/g, (m, a, p, b) => {
    const t = Number(p) / 100, h = (x, i) => parseInt(x.slice(1 + i * 2, 3 + i * 2), 16);
    return "#" + [0, 1, 2].map((i) => Math.round(h(a, i) * t + h(b, i) * (1 - t)).toString(16).padStart(2, "0")).join("");
  });
  const css = ".vt{font:700 16px Arial;fill:#1A1F26}.vl{font:600 13px Arial;fill:#1A1F26}.vs{font:12px Arial;fill:#5B6573}.vv{font:700 13px Arial;fill:#1A1F26}.vh{font:700 12px Arial;fill:#FFFFFF}.vb{font:700 12px Arial;fill:#FFFFFF}.vbig{font:800 15px Arial;fill:#FFFFFF}.vtag{font:800 11px Arial;letter-spacing:.06em}";
  return s.replace(/<svg([^>]*)>/, (m, a) => `<svg${a.replace(/width="100%"/, "")}><style>${css}</style>`);
};
TK.svgRaster = (svg, type, scale) => new Promise((res, rej) => {
  const s = TK.resolveSvg(svg); const vb = /viewBox="0 0 ([\d.]+) ([\d.]+)"/.exec(s); const w = Number(vb[1]), h = Number(vb[2]); const k = scale || 2;
  const img = new Image();
  img.onload = () => {
    const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
    const g = c.getContext("2d"); g.fillStyle = "#FFFFFF"; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    c.toBlob(async (b) => { if (!b) return rej(new Error("Image export failed")); res({ bytes: new Uint8Array(await b.arrayBuffer()), w: c.width, h: c.height, dataUrl: c.toDataURL(type === "jpeg" ? "image/jpeg" : "image/png", 0.92) }); }, type === "jpeg" ? "image/jpeg" : "image/png", 0.92);
  };
  img.onerror = () => rej(new Error("Chart could not be rendered to an image"));
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(s.replace(/<svg /, '<svg width="' + w + '" height="' + h + '" '));
});

/* App shell for the pages at /tools/<name>/: files, settings, result, downloads, worth, free runs and trial codes.
   Nothing in this file sends data anywhere: files are read, worked on and saved inside the browser. */
TK.CONTACTS = [["WhatsApp", "+250 788 312 423"], ["Phone", "+250 731 000 163"], ["Email", "saanoainetworks@gmail.com"]];
TK.WA = "250788312423";
TK.FREE_RUNS = 3;
TK.store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage off: the count restarts on each load */ } },
};
TK.FailClosed = class extends Error { constructor(msg, request) { super(msg); this.request = request; } };
TK.save = async function (filename, data) {
  const payload = typeof data === "string" ? TK.utf8(data) : data;
  try {
    const url = URL.createObjectURL(new Blob([payload]));
    const a = document.createElement("a"); a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    setTimeout(() => { URL.revokeObjectURL(url); a.remove(); }, 4000);
    return { ok: true, name: filename };
  } catch (e) { return { ok: false, msg: "This browser did not save the file. Try Chrome, Edge, Firefox or Safari." }; }
};
TK.toast = (msg) => { const t = TK.h("div.toast", { role: "status" }, msg); document.body.appendChild(t); setTimeout(() => t.remove(), 3200); };
/* ---------- uploaded file wrapper ---------- */
TK.File = class {
  constructor(name, bytes, sample) { this.name = name; this.bytes = bytes; this.size = bytes.length; this.sample = !!sample; this._c = {}; }
  get ext() { return (this.name.split(".").pop() || "").toLowerCase(); }
  get kind() {
    if (this._c.kind) return this._c.kind;
    const b = this.bytes; let k = "text";
    if (b.length >= 4) {
      const m = (b[0] << 24 | b[1] << 16 | b[2] << 8 | b[3]) >>> 0;
      if ([0xa1b2c3d4, 0xd4c3b2a1, 0xa1b23c4d, 0x4d3cb2a1].includes(m)) k = "pcap";
      else if (m === 0x0a0d0d0a) k = "pcapng";
      else if (b[0] === 0x50 && b[1] === 0x4b) k = this.ext === "xlsx" || this.ext === "xlsm" ? "xlsx" : this.ext === "docx" ? "docx" : "zip";
      else if (b[0] === 0x25 && b[1] === 0x50 && b[2] === 0x44 && b[3] === 0x46) k = "pdf";
      else if (TK.isBinary(b)) k = "binary";
      else { const head = TK.decodeText(b.subarray(0, 600)).trim(); k = head.startsWith("<") ? (/<measCollecFile|<mdc\b/i.test(TK.decodeText(b.subarray(0, 4000))) ? "pmxml" : /<kml\b/i.test(head) ? "kml" : /<html\b|<!doctype html/i.test(head) ? "html" : "xml") : head.startsWith("{") || head.startsWith("[") ? "json" : "text"; }
    }
    return (this._c.kind = k);
  }
  text() { return this._c.text !== undefined ? this._c.text : (this._c.text = TK.decodeText(this.bytes)); }
  async sheets() {
    if (this._c.sheets) return this._c.sheets;
    if (this.kind === "xlsx") { const sh = await TK.xlsx.read(this.bytes); return (this._c.sheets = sh.map((s) => { const W = Math.max(0, ...s.rows.slice(0, 60).map((r) => r.length)); const hi = TK.csv.headerIndex(s.rows.map((r) => { const x = r.map((v) => String(v)); while (x.length < W) x.push(""); return x; }));   /* rows padded to the sheet's width: empty trailing cells are not written in xlsx */ const hd = (s.rows[hi] || []).map(String); return new TK.Table(this.name + " · " + s.name, hd, s.rows.slice(hi + 1).map((r) => { const x = r.slice(0, hd.length); while (x.length < hd.length) x.push(""); return x; })); }).filter((t) => t.headers.length)); }
    if (this.kind === "json") { const j = JSON.parse(this.text()); const arr = Array.isArray(j) ? j : Object.values(j).find(Array.isArray) || []; const hd = TK.uniq(arr.flatMap((o) => Object.keys(o || {}))); return (this._c.sheets = [new TK.Table(this.name, hd, arr.map((o) => hd.map((h) => (o && o[h] !== undefined ? o[h] : ""))))]); }
    return (this._c.sheets = [TK.tableFromText(this.name, this.text())]);
  }
  async table() { const s = await this.sheets(); return s.sort((a, b) => b.rows.length - a.rows.length)[0] || new TK.Table(this.name, [], []); }
  async pm() {
    if (this._c.pm) return this._c.pm;
    if (this.kind === "pmxml") { const r = TK.pm.parseXml(this.text(), this.name); return (this._c.pm = { rows: r.rows, meta: r.meta, counters: TK.uniq(r.rows.map((x) => x.counter)) }); }
    const tb = await this.table(); const r = TK.pm.fromTable(tb); r.meta = { file: this.name, format: tb.meta && tb.meta.delim ? "CSV (delimiter " + JSON.stringify(tb.meta.delim) + ")" : "Spreadsheet" }; return (this._c.pm = r);
  }
  pcap() { if (this._c.pcap) return this._c.pcap; return (this._c.pcap = TK.pcap.read(this.bytes)); }
  async entries() { return TK.zip.read(this.bytes); }
};

/* ---------- UI helpers ---------- */
TK.ui = {
  tiles(items) {
    return TK.h("div.tiles", items.map((t) => TK.h("div.tile." + (t.state || "none"), TK.h("div.k", t.k), TK.h("div.v", t.v), t.d ? TK.h("div.d", t.d) : null, t.spark ? TK.h("div", { html: TK.viz.spark(t.spark, { color: t.state === "bad" ? "var(--red)" : t.state === "good" ? "var(--green)" : "var(--teal)" }) }) : null)));
  },
  keepDates(s) {   // dates and times stay on one line inside wrapped text
    const re = /\d{4}-\d{2}-\d{2}(?:[ T]\d{2}:\d{2}(?::\d{2})?)?/g; if (s.length < 10 || !/\d{4}-\d{2}-\d{2}/.test(s)) return s;
    const out = []; let k = 0, m; while ((m = re.exec(s))) { if (m.index > k) out.push(s.slice(k, m.index)); out.push(TK.h("span.nw", m[0])); k = m.index + m[0].length; } if (k < s.length) out.push(s.slice(k)); return out;
  },
  findings(items) {
    return TK.h("ul.findings", items.map((f) => TK.h("li." + (f.tone || "navy"), TK.h("div.t", f.t), f.x ? TK.h("div.x", f.x) : null, f.ref ? TK.h("div.ref", f.ref) : null)));
  },
  table(headers, rows, o) {
    o = o || {}; const max = o.max || 60; let sortI = -1, asc = true; const wrap = TK.h("div.tbl");
    const draw = () => {
      wrap.innerHTML = "";
      let rs = rows.slice();
      if (sortI >= 0) rs.sort((a, b) => { const x = a[sortI], y = b[sortI]; const nx = TK.num(x), ny = TK.num(y); const c = Number.isFinite(nx) && Number.isFinite(ny) ? nx - ny : String(x).localeCompare(String(y)); return asc ? c : -c; });
      const t = TK.h("table", TK.h("thead", TK.h("tr", headers.map((h, i) => TK.h("th" + (rows.length && typeof rows.find((r) => r[i] !== null && r[i] !== undefined && r[i] !== "", rows[0])?.[i] === "number" ? ".n" : ""), { onclick: () => { asc = sortI === i ? !asc : false; sortI = i; draw(); }, title: "Sort" }, h + (sortI === i ? (asc ? " ▲" : " ▼") : ""))))));
      const tb = TK.h("tbody");
      rs.slice(0, max).forEach((r, ri) => {
        const cls = o.rowClass ? o.rowClass(r) : "";
        tb.appendChild(TK.h("tr" + (cls ? "." + cls : ""), r.map((v, i) => {
          if (v && typeof v === "object" && v.pill) return TK.h("td", TK.h("span.pill." + (v.tone || "gray"), v.pill));
          const num = typeof v === "number"; return TK.h("td" + (num || (o.num && o.num.includes(i)) ? ".n" : i === 0 && String(v === null || v === undefined ? "" : v).length <= 24 ? ".id" : ""), num ? TK.fmt(v, Number.isInteger(v) ? 0 : (o.dec !== undefined ? o.dec : 2)) : v === null || v === undefined ? "" : TK.ui.keepDates(String(v)));   // short identifiers in the first column never wrap; dates never break
        })));
      });
      t.appendChild(tb); wrap.appendChild(t);
      if (rs.length > max) wrap.appendChild(TK.h("div.more", `Showing ${max} of ${TK.fmt(rs.length)} rows · every row is in the export`));
    };
    draw(); return wrap;
  },
  card(title, body, o) {
    o = o || {};
    const head = TK.h("div.ch", TK.h("h3", title), TK.h("div", { style: { display: "flex", gap: "8px", alignItems: "center" } }, o.src ? TK.h("span.src", o.src) : null,
      o.svg ? TK.h("button.btn.small", { onclick: async () => { try { const im = await TK.svgRaster(o.svg, "png"); const r = await TK.save(TK.fileName(o.png || title, "png"), im.bytes); TK.toast(r.ok ? "Saved " + r.name : r.msg); } catch (e) { TK.toast(e.message); } } }, "Save PNG") : null));
    const box = TK.h("div.card", head);
    if (typeof body === "string") box.appendChild(TK.h("div.vizbox", { html: body })); else if (body) box.appendChild(body);
    if (o.note) box.appendChild(TK.h("p.note", o.note));
    return box;
  },
  pill(text, tone) { return { pill: text, tone }; },
};

/* ---------- trial codes: the same signed 3-day codes as every other tool on the site ---------- */
TK.gate = (() => {
  const PUB = { kty: "EC", crv: "P-256", x: "dd_RAcn7vNcw2otkFdNpoI6U3_RyeEOu6SawgbThnho", y: "zjKzBb8ADm1xZQ2tioXLYUyj-bstyz4fIcvI6VBocrA" }, KID = "fk1-AqEPEA", LS = "fk_codes";
  /* codes withdrawn on 24 Dec 2026, as hashes of their ids */
  const ENDED = ["01b5fdfa1190","03422ed58489","0344a821af7c","040de8380ad6","05d495cec75d","064671544d12","0aa62e43553c","113a1159c1f6","15ddd800d182","181342e2a295","2006a5b37283","201998340880","23b803976da5","24587fa7d992","25ed0f01bb47","2e0df6b099c8","314c995be328","33bc10975e8d","3ceffa168fc0","420c50d2ffec","459dcac5039e","495313a082e0","4a6543619ff8","4be3aeb15822","4ca223db13b6","4e9c2d56e581","50d08cec720f","519cb8c181d4","5531f9a472ba","5658ccba0ec5","5c4d4758178f","61462927c620","6306176676cd","6348112a6277","636af3092ec9","693de829ef36","6d2677c3ff9a","70c8b1cb8f34","7186a89ec6dc","71d666f23198","7268c5d655a0","7b15d5490a2c","7e992b0b66ac","7f5c619d40cb","803ecf233abd","822d12debef8","827ab12b9a9f","86e9eb9b1957","89aa81b26f0d","89ee0b8b940c","8c676a6e3819","8c7237f0e5a7","8c771aca85b3","8cebfe7e02cf","8ea5b6e5ec4d","92b279a1b1aa","9313a441d6f8","98ea3d2b3e20","9a89ee5412fd","9ba14f8337e9","a2413c9a1427","a421d0e882d0","a574b08092c2","a74851c8da97","a7c97792357e","aa0811efdf17","ab4e4c54ea34","b1f191e1ed87","b3c8daeb8726","b4883211bb62","b8eb55fcac7d","bb46a9468481","c0656343984b","c09905a07e55","c0aacc5f69d7","c47bb23686be","c5a7a2191019","c9a954b413f5","cbe472d3baa6","ceab7e6f53ea","d2652ef170f2","d8f89be536f5","d9a284adb485","daab407d25c0","db61b20866df","deaf3270d789","ebaad07e6336","f2ed4b5ece6f","f9f3dfa3e419","fa241987ee02","ff870389a937"];
  const MSG = {
    bad: "That code is not valid. Check that it was copied in full, or ask for a new one.", scope: "That code is for another tool. Ask for a code for this one.",
    expired: "That code's trial has ended. Ask for a new one.", early: "That code is not active yet. Check the date and time on this device.",
    nocrypto: "This browser cannot check trial codes. Open the page in Chrome, Edge, Safari or Firefox.", ended: "That code has been withdrawn. Write to saanoainetworks@gmail.com for a new one.",
  };
  const okC = !!(typeof crypto !== "undefined" && crypto.subtle && typeof TextEncoder !== "undefined");
  const st = { state: "locked", exp: 0, org: "" }; let mem = null, kp = null, waiting = null, slug = "", title = "";
  const $ = (id) => document.getElementById(id), now = () => Date.now() / 1000;
  const b2u = (s) => { s = String(s).replace(/-/g, "+").replace(/_/g, "/"); while (s.length % 4) s += "="; const b = atob(s), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
  const pick = (raw) => { const m = /FK1\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{40,}/.exec(String(raw || "")); return m ? m[0] : null; };
  const all = () => { try { let v = JSON.parse(localStorage.getItem(LS) || "null"); if (v && v.c) v = [v]; return v && v.length ? v : mem || []; } catch (e) { return mem || []; } };
  const put = (l) => { mem = l; try { localStorage.setItem(LS, JSON.stringify(l)); } catch (e) { /* kept for this visit only */ } };
  const sha = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)))).map((x) => x.toString(16).padStart(2, "0")).join("");
  async function check(code, first) {
    if (!okC) return { ok: false, why: "nocrypto" };
    let p; const parts = String(code).split(".");
    try { p = JSON.parse(new TextDecoder().decode(b2u(parts[1]))); } catch (e) { return { ok: false, why: "bad" }; }
    try {
      kp = kp || crypto.subtle.importKey("jwk", PUB, { name: "ECDSA", namedCurve: "P-256" }, false, ["verify"]);
      const good = await crypto.subtle.verify({ name: "ECDSA", hash: { name: "SHA-256" } }, await kp, b2u(parts[2]), new TextEncoder().encode(parts[0] + "." + parts[1]));
      if (!good || !p || p.v !== 1 || p.k !== KID) return { ok: false, why: "bad" };
      if (ENDED.includes((await sha(String(p.n))).slice(0, 12))) return { ok: false, why: "ended", p };
    } catch (e) { return { ok: false, why: "bad" }; }
    const sc = p.s || [], t = now(); let f = first || null, exp;
    if (!sc.includes("*") && !sc.includes(slug)) return { ok: false, why: "scope", p };
    if (t < (p.i || 0) - 600) return { ok: false, why: "early", p };
    if (typeof p.e === "number") exp = p.e;
    else if (typeof p.d === "number" && typeof p.h === "number") { if (!f) f = Math.floor(t); exp = Math.min(f + p.d * 86400, p.h); } else return { ok: false, why: "bad" };
    return t >= exp ? { ok: false, why: "expired", p, exp, first: f } : { ok: true, p, exp, first: f };
  }
  const left = (s) => { const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60); return d > 0 ? `${d} day${d === 1 ? "" : "s"} ${h} h left` : h > 0 ? `${h} h ${m} min left` : `${Math.max(1, m)} min left`; };
  const ok = () => { if (st.state === "ok" && now() >= st.exp) st.state = "expired"; return st.state === "ok"; };
  const used = () => { const u = TK.store.get("saano_free", {}); return Number(u && u[slug]) || 0; };
  const freeLeft = () => Math.max(0, TK.FREE_RUNS - used());
  function paint() {
    const el = $("runs"); if (!el) return; el.innerHTML = "";
    const link = (t) => TK.h("button.glink", { type: "button", onclick: () => open("") }, t);
    if (ok()) el.append(TK.h("span.gdot.ok"), TK.h("span", "Trial unlocked for ", TK.h("b", st.org || "you"), " · " + left(st.exp - now())), link("Change code"));
    else if (freeLeft() > 0) el.append(TK.h("span.gdot.ok"), TK.h("span", "Sample: free · Your own files: ", TK.h("b", `${freeLeft()} of ${TK.FREE_RUNS} free runs left`)), link("I have a code"));
    else el.append(TK.h("span.gdot.end"), TK.h("span", "Sample: free · Your ", String(TK.FREE_RUNS), " free runs are used"), link("Enter a code"));
  }
  const err = (m) => { const e = $("uerr"); if (m) { e.textContent = m; e.hidden = false; } else e.hidden = true; };
  function open(m) {
    const u = $("unlock"); u.hidden = false; err(m); const n = ($("inst") && $("inst").value.trim()) || "my organisation";
    $("uwa").href = `https://wa.me/${TK.WA}?text=${encodeURIComponent(`Muraho Frutos. Please send a 3-day trial code for ${title} for ${n}.`)}`;
    u.scrollIntoView({ behavior: "smooth", block: "center" }); setTimeout(() => { try { $("ucode").focus({ preventScroll: true }); } catch (e) { /* focus is a nicety */ } }, 60);
  }
  async function activate(code, quiet) {
    const prev = all().find((x) => x && x.c === code), r = await check(code, prev ? prev.f : null);
    if (!r.ok) { if (r.why === "ended") put(all().filter((x) => x && x.c !== code)); if (r.why === "expired") { st.state = "expired"; st.exp = r.exp; } paint(); if (!quiet) err(MSG[r.why] || MSG.bad); return r; }
    put([{ c: code, f: r.first || null }].concat(all().filter((x) => x && x.c !== code)).slice(0, 6));
    st.state = "ok"; st.exp = r.exp; st.org = r.p.o || ""; const i = $("inst"); if (i && !i.value.trim() && st.org) i.value = st.org;
    paint(); $("unlock").hidden = true; if (waiting) { const w = waiting; waiting = null; w(); } return r;
  }
  async function init(s, t) {
    slug = s; title = t; paint(); let qc = null;
    try { const q = new URLSearchParams(location.search); qc = q.get("code"); const f = q.get("for"); if (f && $("inst")) $("inst").value = f.slice(0, 60); if (qc !== null) { q.delete("code"); const r = q.toString(); history.replaceState(null, "", location.pathname + (r ? "?" + r : "") + location.hash); } } catch (e) { /* address left as it is */ }
    $("uform").addEventListener("submit", (e) => { e.preventDefault(); const c = pick($("ucode").value); if (!okC) return err(MSG.nocrypto); if (!c) return err(MSG.bad); activate(c, false); });
    $("ucode").addEventListener("keydown", (e) => { if (e.key === "Escape") $("unlock").hidden = true; });
    $("uclose").addEventListener("click", () => { $("unlock").hidden = true; });
    const link = pick(qc); if (qc !== null && !link) open(MSG.bad);
    for (const c of TK.uniq([link].concat(all().map((x) => x && x.c)).filter(Boolean))) { const r = await activate(c, true); if (r.ok) break; if (c === link) open(MSG[r.why] || MSG.bad); }
    setInterval(paint, 60000);
  }
  return { init, ok, freeLeft, paint, open, check,
    allowed: () => ok() || freeLeft() > 0,
    ask(fn) { waiting = fn; open(st.state === "expired" ? "Your 3-day trial has ended. Enter a new code, or ask for one." : ""); },
    count() { if (ok()) return; const u = TK.store.get("saano_free", {}) || {}; u[slug] = used() + 1; TK.store.set("saano_free", u); paint(); } };
})();

/* ---------- the tool ---------- */
TK.tool = function (def) { TK.def = def; if (typeof document === "undefined" || !document.getElementById) return; if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => TK.boot()); else TK.boot(); };

TK.boot = function () {
  const d = TK.def, S = (TK.S = { files: {}, opts: {}, sample: false, res: null, ctx: null }), $ = (id) => document.getElementById(id), body = document.body;
  const isSetting = (i) => !!(i.choice || i.field), name = "SAANO " + (body.dataset.name || d.name);
  if (body.dataset.accent) TK.EXPORT_TOKENS["--teal"] = TK.EXPORT_TOKENS["--accent"] = body.dataset.accent;
  const theme = $("theme"); if (theme) theme.addEventListener("click", () => { const r = document.documentElement, n = r.getAttribute("data-theme") === "dark" ? "light" : "dark"; r.setAttribute("data-theme", n); try { localStorage.setItem("saano_theme", n); } catch (e) { /* not kept */ } });
  d.inputs.forEach((i) => { if (!isSetting(i)) S.files[i.id] = []; });

  /* files and settings */
  const filesEl = TK.h("div.inputs"), setEl = TK.h("div.settings"), chipsFor = {}, resets = [];
  d.inputs.forEach((inp) => {
    if (inp.choice) {
      S.opts[inp.id] = inp.choice[0][0];
      const sel = TK.h("select", { id: "o_" + inp.id, onchange: (e) => { S.opts[inp.id] = e.target.value; TK.rerun(); } }, inp.choice.map(([v, t]) => TK.h("option", { value: v }, t)));
      setEl.appendChild(TK.h("div.set", TK.h("label", { for: "o_" + inp.id }, inp.name), sel, TK.h("p", inp.fmt || inp.get)));
      return;
    }
    if (inp.field) {
      const f = inp.field, isNum = f.type !== "text", read = (v) => (isNum ? TK.num(v) : String(v || "").trim()); S.opts[inp.id] = read(f.value);
      const el = TK.h("input", { id: "o_" + inp.id, type: isNum ? "number" : "text", step: isNum ? f.step || "any" : null, min: f.min, max: f.max, value: f.value !== undefined && f.value !== null ? String(f.value) : "", placeholder: f.placeholder || (isNum ? "your value" : ""), spellcheck: "false" });
      el.addEventListener("change", () => { S.opts[inp.id] = read(el.value); TK.rerun(); });
      setEl.appendChild(TK.h("div.set", TK.h("label", { for: "o_" + inp.id }, inp.name, f.unit ? TK.h("i", f.unit) : null), el, TK.h("p", (f.sample ? "Sample value: put in yours. " : "") + (inp.fmt || inp.get))));
      return;
    }
    const chips = TK.h("div.chips"); chipsFor[inp.id] = chips;
    const fileIn = TK.h("input", { type: "file", multiple: inp.multiple !== false, accept: inp.accept || "", id: "f_" + inp.id, "aria-label": inp.name });
    fileIn.addEventListener("change", async () => { await addFiles(inp.id, Array.from(fileIn.files)); fileIn.value = ""; });   // cleared, so the same file can be chosen again after a correction
    const card = TK.h("div.inp", TK.h("div.ih", TK.h("h3", inp.name), TK.h("span", inp.optional ? "optional" : "needed")), TK.h("p", TK.h("b", "Where from: "), inp.get), TK.h("p", TK.h("b", "What it holds: "), inp.fmt), TK.h("label.drop", { for: "f_" + inp.id }, "Drop a file or ", TK.h("u", "choose one"), fileIn), chips);
    ["dragenter", "dragover"].forEach((ev) => card.addEventListener(ev, (e) => { e.preventDefault(); card.classList.add("drag"); }));
    ["dragleave", "drop"].forEach((ev) => card.addEventListener(ev, (e) => { e.preventDefault(); card.classList.remove("drag"); }));
    card.addEventListener("drop", (e) => addFiles(inp.id, e.dataTransfer.files));
    filesEl.appendChild(card);
  });
  const hasFiles = Object.keys(S.files).length > 0;
  const mine = () => Object.values(S.files).some((a) => a.some((f) => !f.sample));
  const drawChips = () => { for (const inp of d.inputs) { if (isSetting(inp)) continue; const c = chipsFor[inp.id]; c.innerHTML = ""; S.files[inp.id].forEach((f, k) => c.appendChild(TK.h("span.chip" + (f.sample ? ".sample" : ""), TK.h("span", { title: f.name }, f.name), TK.h("i", TK.fmt(f.size / 1024, f.size < 10240 ? 1 : 0) + " KB"), TK.h("button", { type: "button", "aria-label": "Remove " + f.name, onclick: () => { S.files[inp.id].splice(k, 1); drawChips(); } }, "×")))); } runBtn.disabled = hasFiles && !mine(); };
  async function addFiles(id, list) {
    if (!list || !list.length) return;
    Object.keys(S.files).forEach((k) => { S.files[k] = S.files[k].filter((f) => !f.sample); });
    for (const f of Array.from(list)) S.files[id].push(new TK.File(f.name, new Uint8Array(await f.arrayBuffer()), false));
    drawChips();
  }
  const runBtn = TK.h("button.btn#go", { type: "button", disabled: hasFiles, onclick: () => run(false) }, hasFiles ? "Run on my files" : "Run on my figures");
  const saveSample = TK.h("button.btn.ghost#samplefiles", { type: "button", onclick: async () => { const smp = await d.sample(); const fs = Object.values(smp).flat(); const r = await TK.save(TK.fileName((d.code + " sample files"), "zip"), TK.zip.write(fs.map((f) => ({ name: f.name, data: typeof f.data === "string" ? TK.utf8(f.data) : f.data })))); TK.toast(r.ok ? "Saved " + r.name : r.msg); } }, "Save the sample files");
  const tzSel = TK.h("select", { id: "tz", onchange: () => TK.rerun() }, [-300, -240, -180, 0, 60, 120, 180, 240, 300, 330, 420, 480, 540].map((m) => TK.h("option", { value: m, selected: m === (d.tz !== undefined ? d.tz : 120) }, TK.fmtOffset(m))));
  if (d.useTz !== false && hasFiles) setEl.appendChild(TK.h("div.set", TK.h("label", { for: "tz" }, "Time zone"), tzSel, TK.h("p", "Used for times in your files that carry no zone.")));
  const inEl = $("inputs"); inEl.innerHTML = ""; if (hasFiles) inEl.append(filesEl); if (setEl.children.length) inEl.append(setEl);
  const act = $("actions"); act.insertBefore(runBtn, act.firstChild); if (hasFiles) act.append(saveSample);
  $("sample").addEventListener("click", () => loadSample());

  /* steps and log */
  const pipeEl = $("pipe"); pipeEl.innerHTML = ""; d.steps.forEach((s) => pipeEl.appendChild(TK.h("li", TK.h("b", s), TK.h("span", "Waiting for a run"))));
  const setStep = (i, state, note) => { const li = pipeEl.children[i]; if (!li) return; li.className = state || ""; if (note !== undefined) li.lastChild.textContent = note; };
  const logEl = $("log"), logLines = [], log = (m, l) => { logLines.push([m, l]); logEl.innerHTML = ""; logLines.forEach(([x, y]) => logEl.appendChild(TK.h("div" + (y ? "." + y : ""), x))); };

  /* downloads */
  const dlvEl = $("dlv");
  const drawDeliver = () => {
    dlvEl.innerHTML = "";
    d.deliver.forEach((dl) => {
      const st = TK.h("div.st", { role: "status" });
      const btns = dl.fmt.map((f) => TK.h("button.btn.small", { type: "button", disabled: !S.res, "aria-label": `Save ${dl.name} as ${f.toUpperCase()}`, onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; st.className = "st"; st.textContent = "Building…";
        try { const out = await dl.make(S.res, f, S.ctx); const r = await TK.save(out.filename || TK.fileName(dl.name, f), out.data !== undefined ? out.data : out); st.textContent = r.ok ? "Saved " + r.name : r.msg; if (!r.ok) st.className = "st e"; }
        catch (x) { st.className = "st e"; st.textContent = x.message; console.error(x); }
        b.disabled = false;
      } }, f.toUpperCase()));
      dlvEl.appendChild(TK.h("div.dl", TK.h("h3", dl.name.replace(/_/g, " ")), TK.h("p", dl.desc), TK.h("div.row", btns), st));
    });
  };
  drawDeliver();

  /* what it is worth: the visitor's own figures */
  const valEl = $("worth");
  const drawValue = () => {
    if (!valEl) return; const m = d.money, box = valEl.querySelector(".formula-box"); if (!m) return; box.innerHTML = "";
    const form = TK.h("div.formula"), ins = {}, out = TK.h("div.result", TK.h("span", m.result + ":"), TK.h("span.v", "–"), TK.h("span.note", m.note || ""));
    const recalc = () => { const vars = {}; m.terms.forEach((t) => { vars[t.id] = TK.num(ins[t.id].value); }); const v = TK.expr.eval(TK.expr.compile(m.expr), vars); out.children[1].textContent = Number.isFinite(v) ? TK.fmt(v, Math.abs(v) < 100 ? 2 : 0) + (m.unit ? " " + m.unit : "") : "fill in every box with your figures"; };
    m.terms.forEach((t, i) => {
      if (i) form.appendChild(TK.h("span.op", m.ops[i - 1] || "×")); const a = S.res && t.auto ? t.auto(S.res) : null, fin = Number.isFinite(a);
      const inp = TK.h("input", { type: "text", inputmode: "decimal", id: "m_" + t.id, placeholder: t.ph || "your figure", value: fin ? String(Math.round(a * 100) / 100) : "" }); inp.addEventListener("input", recalc); ins[t.id] = inp;
      form.appendChild(TK.h("div.term" + (fin ? ".auto" : ""), TK.h("label", { for: "m_" + t.id }, t.label + (fin ? (S.sample ? " · from the sample" : " · from your files") : t.unit ? " · " + t.unit : "")), inp));
    });
    box.append(form, out); recalc();
  };
  drawValue();

  const rep = $("report"), errEl = $("err");
  async function loadSample(boot) {
    const smp = await d.sample(); Object.keys(S.files).forEach((k) => { S.files[k] = []; });
    for (const [id, l] of Object.entries(smp || {})) for (const f of l) if (S.files[id]) S.files[id].push(new TK.File(f.name, typeof f.data === "string" ? TK.utf8(f.data) : f.data, true));
    drawChips(); await run(true, false, boot);
  }
  const sig = () => Object.entries(S.files).map(([k, a]) => k + ":" + a.map((f) => f.name + "/" + f.size).join(",")).join("|");
  TK.rerun = () => { if (S.res && S.lastSig === sig() && (hasFiles || S.sample || TK.gate.ok() || S.ownDone)) return run(S.sample && hasFiles, true); };
  async function run(isSample, again, boot) {
    if (S.busy) return; if (!isSample && !again && !TK.gate.allowed()) { TK.gate.ask(() => run(false)); return; }
    S.busy = true; S.sample = isSample || (hasFiles && Object.values(S.files).flat().every((f) => f.sample)); errEl.hidden = true; body.classList.add("busy");
    const tz = Number(tzSel.value); if (S.lastTz !== undefined && S.lastTz !== tz) Object.values(S.files).flat().forEach((f) => { f._c = {}; }); S.lastTz = tz;
    TK.time.reset(); TK.time.defaultOffset = tz; TK.mask.reset(); logLines.length = 0; d.steps.forEach((s, i) => setStep(i, "", "Waiting"));
    const ctx = (S.ctx = { files: S.files, opts: S.opts, sample: S.sample, step: setStep, log, def: d, fail: (m, req) => { throw new TK.FailClosed(m, req); } }), all = Object.values(S.files).flat();
    if (all.length) log(`${all.length} file${all.length === 1 ? "" : "s"}, ${TK.fmt(TK.sum(all.map((f) => f.size)) / 1024, 0)} KB${S.sample ? " · made-up sample data" : ""}`);
    if (!boot) await new Promise((r) => setTimeout(r, 20));
    try {
      const res = await d.run(ctx); S.res = res; S.lastSig = sig(); const el = TK.h("div.res"); d.render(res, el, ctx);
      let v = d.verdict ? d.verdict(res, ctx) : ""; if (!v) { const f = el.querySelector(".findings li .t"); v = f ? f.textContent : ""; }
      const vd = TK.h("div.verdict", { role: "status" }, TK.h("p.vh", S.sample ? "What the sample shows · made-up data" : "What your files show")); if (v) vd.appendChild(TK.h("p", { html: TK.esc(v).replace(/&lt;(\/?)b&gt;/g, "<$1b>") }));
      const ld = $("lead"); if (ld) { ld.innerHTML = ""; ld.append(vd); const tl = el.querySelector(".tiles"); if (tl) ld.append(tl); }
      rep.innerHTML = ""; if (!ld) rep.append(vd); rep.append(el); rep.hidden = false; rep.dataset.kind = S.sample ? "sample" : "own";
      if (!S.sample && !again) { TK.gate.count(); S.ownDone = true; TK.toast("Done. The result and the downloads below are from your files."); }
      drawDeliver(); drawValue(); log("Done.", "o");
      if (!again && !boot) rep.scrollIntoView({ behavior: "smooth", block: "start" });
    } catch (e) {
      const known = e instanceof TK.FailClosed; if (!known) console.error(e); S.res = null; rep.innerHTML = ""; if ($("lead")) $("lead").innerHTML = ""; rep.hidden = true; drawDeliver(); errEl.innerHTML = "";
      errEl.append(TK.h("b", known ? "More is needed before this can run. " : "These files could not be read. "), TK.h("span", e.message));
      if (known && e.request) errEl.append(TK.h("ul", e.request.map((r) => TK.h("li", TK.h("b", r.what + ": "), r.how))));
      errEl.append(TK.h("p", "Nothing was guessed, and a run that stops does not use one of your free runs.")); errEl.hidden = false; log("Stopped: " + e.message, "e"); if (!boot) errEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    body.classList.remove("busy"); S.busy = false;
  }
  TK.gate.init(body.dataset.slug, name);
  if (d.autoSample !== false) { const go = () => loadSample(true); if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 900 }); else setTimeout(go, 60); }
};

/* ---------- common report scaffolding ---------- */
TK.reportMeta = (ctx, extra) => {
  const d = TK.def; const all = Object.values(ctx.files).flat();
  return [["Tool", `SAANO ${(typeof document !== "undefined" && document.body && document.body.dataset.name) || d.name}`], ["Prepared for", (typeof document !== "undefined" && document.getElementById("inst") && document.getElementById("inst").value.trim()) || "not stated"], ["Data", ctx.sample ? "Sample data (illustrative)" : `${all.length} file${all.length === 1 ? "" : "s"}: ${all.map((f) => f.name).slice(0, 6).join(", ")}${all.length > 6 ? "…" : ""}`], ["Generated", TK.fmtTime(Date.now())], ["Identities", TK.mask.count ? `${TK.fmt(TK.mask.count)} values masked before analysis` : "No subscriber identities found in the files"]].concat(extra || []);
};
TK.chartImg = async (svg, caption, fmt) => { const im = await TK.svgRaster(svg, fmt === "pdf" ? "jpeg" : "png", 2); return { png: fmt === "pdf" ? null : im.bytes, jpg: fmt === "pdf" ? im.bytes : null, w: im.w, h: im.h, caption, dataUrl: im.dataUrl }; };
/* Report blocks may carry live charts ({svg, caption}) and tiles ({tiles}); they are rasterised for PDF, DOCX and PPTX. */
TK.prepDoc = async (rep, fmt) => {
  const out = Object.assign({}, rep, { blocks: [] });
  for (const b of rep.blocks || []) {
    if (b.svg && (fmt === "pdf" || fmt === "docx" || fmt === "pptx")) out.blocks.push({ img: await TK.chartImg(b.svg, b.caption || "", fmt) });
    else if (b.tiles && fmt !== "html") out.blocks.push({ kv: b.tiles.map((t) => [t.k, `${t.v}${t.d ? " · " + t.d : ""}`]) });
    else out.blocks.push(b);
  }
  return out;
};
TK.makeDoc = async (rep, fmt) => {
  rep = await TK.prepDoc(rep, fmt);
  if (fmt === "pdf") return TK.pdf.write(rep);
  if (fmt === "docx") return TK.docx.write(rep);
  if (fmt === "html") return TK.htmlReport(rep);
  if (fmt === "md" || fmt === "txt") return TK.textReport(rep);
  throw new Error("Unknown format " + fmt);
};
TK.textReport = (rep) => {
  const L = [rep.title, rep.subtitle || "", ""]; (rep.meta || []).forEach(([k, v]) => L.push(`${k}: ${v}`)); L.push("");
  for (const b of rep.blocks || []) {
    if (b.h) L.push("", b.h.toUpperCase()); else if (b.p) L.push(b.p); else if (b.bullets) b.bullets.forEach((x) => L.push(" - " + x));
    else if (b.table) { L.push(b.table.headers.join(" | ")); b.table.rows.forEach((r) => L.push(r.map((x) => (typeof x === "number" ? TK.fmt(x, Number.isInteger(x) ? 0 : 2) : x)).join(" | "))); }
    else if (b.kv) b.kv.forEach(([k, v]) => L.push(`${k}: ${v}`)); else if (b.callout) L.push(">> " + b.callout.text); else if (b.code) L.push(b.code);
    else if (b.img || b.svg) L.push(`[chart: ${(b.img && b.img.caption) || b.caption || "see the PDF or HTML version"}]`);
  }
  L.push("", rep.footer || "Made with SAANO tools · saano-io.pages.dev");
  return L.join("\r\n");
};

/* KPI engine: load PM datasets, aggregate counters per object and period, evaluate formulas, baselines and drift.
   Counter names are always the ones in your files; formulas come from your formula sheet or are shown for you to edit. */
TK.kpi = {};

TK.kpi.load = async function (ctx, files, opts) {
  opts = opts || {};
  const rows = [], meta = { files: [], formats: new Set(), vendors: new Set(), releases: new Map() };
  for (const f of files || []) {
    let p;
    try { p = await f.pm(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
    meta.files.push(f.name); meta.formats.add(p.meta && p.meta.format ? p.meta.format : "table");
    if (p.meta && p.meta.vendor) meta.vendors.add(p.meta.vendor);
    if (p.meta && p.meta.elements) p.meta.elements.forEach((e) => { if (e.sw) meta.releases.set(e.dn || p.meta.sender || f.name, e.sw); });
    const shortName = opts.shortObj !== false && p.meta && p.meta.format && /32\.435/.test(p.meta.format);
    for (const r of p.rows) { if (!Number.isFinite(r.t)) continue; rows.push({ t: r.t, obj: shortName ? TK.pm.shortObj(r.obj) : String(r.obj), ldn: r.obj, counter: r.counter, value: r.value, dur: r.dur, suspect: r.suspect, extra: r.extra }); }
  }
  const times = TK.uniq(rows.map((r) => r.t)).sort((a, b) => a - b);
  const diffs = []; for (let i = 1; i < Math.min(times.length, 400); i++) diffs.push((times[i] - times[i - 1]) / 1000);
  const step = rows.length ? (TK.median(rows.slice(0, 500).map((r) => r.dur).filter(Number.isFinite)) || TK.median(diffs) || 900) : 900;
  rows.forEach((r) => { if (!r.dur) r.dur = step; });   // no stated granularity: the spacing of the timestamps
  const counters = TK.uniq(rows.map((r) => r.counter));
  const objs = TK.uniq(rows.map((r) => r.obj));
  // duplicates (same obj, time, counter) keep first
  const seen = new Set(); const clean = []; let dup = 0, susp = 0;
  for (const r of rows) { const k = r.obj + "|" + r.t + "|" + r.dur + "|" + r.counter; if (seen.has(k)) { dup++; continue; } seen.add(k); if (r.suspect) susp++; clean.push(r); }
  const gaps = TK.pm.gaps(clean, step);
  return { rows: clean, counters, objs, times, step, gaps, dup, suspect: susp, meta: { files: meta.files, formats: Array.from(meta.formats), vendors: Array.from(meta.vendors), releases: Array.from(meta.releases.entries()) }, from: times[0], to: times[times.length - 1] };
};

TK.kpi.bucket = (t, period) => {
  if (period === "hour") return Math.floor(t / 3600000) * 3600000;
  if (period === "day") return Math.floor(t / 86400000) * 86400000;
  if (period === "week") { const d = Math.floor(t / 86400000); const dow = (new Date(d * 86400000).getUTCDay() + 6) % 7; return (d - dow) * 86400000; }
  if (period === "all") return 0;
  return t;
};
/* cube: key(group, bucket) -> counters summed */
TK.kpi.cube = function (ds, opts) {
  opts = opts || {}; const grp = opts.group || ((o) => o); const period = opts.period || "day";
  const m = new Map();
  for (const r of ds.rows) {
    if (!Number.isFinite(r.value)) continue;
    const g = grp(r.obj, r); if (g === null || g === undefined) continue;
    const b = TK.kpi.bucket(r.t, period); const k = g + "|" + b;
    let e = m.get(k); if (!e) { e = { g, t: b, c: {}, n: {} }; m.set(k, e); }
    e.c[r.counter] = (e.c[r.counter] || 0) + r.value; e.n[r.counter] = (e.n[r.counter] || 0) + 1;
  }
  return Array.from(m.values());
};
/* evaluate a compiled KPI on a cube entry; NaN when a counter is missing (shown as incomplete, never zero) */
TK.kpi.val = (def, e) => {
  const c = def._c || (def._c = TK.expr.compile(def.formula));
  for (const id of c.ids) if (e.c[id] === undefined) return NaN;
  const v = TK.expr.eval(c, e.c);
  return Number.isFinite(v) ? v : NaN;
};
TK.kpi.missing = (def, counters) => { const c = def._c || (def._c = TK.expr.compile(def.formula)); return c.ids.filter((id) => !counters.includes(id)); };

/* formula sheet: KPI | Formula (or Numerator/Denominator) | Unit | Better | Target | Group */
TK.kpi.defsFromTable = function (tb) {
  const ki = tb.idx([/^(kpi|name|indicator|kpi[ _]?name)$/i, /kpi/i]);
  const fi = tb.idx([/^(formula|expression|definition)$/i, /formula/i]);
  const ni = tb.idx([/^numerator$/i]), di = tb.idx([/^denominator$/i]);
  const ui = tb.idx([/^unit$/i]), bi = tb.idx([/^(better|direction|good)$/i]), ti = tb.idx([/^(target|threshold|objective)$/i]), gi = tb.idx([/^(group|family|domain|area)$/i]);
  const out = [];
  for (const r of tb.rows) {
    const name = String(r[ki] || "").trim(); if (!name) continue;
    let formula = fi >= 0 ? String(r[fi] || "").trim() : "";
    if (!formula && ni >= 0) formula = `100*(${r[ni]})/(${di >= 0 ? r[di] : 1})`;
    if (!formula) continue;
    out.push({ name, formula, unit: ui >= 0 ? String(r[ui] || "") : "", better: bi >= 0 && /low|down|min|less/i.test(String(r[bi])) ? "lower" : "higher", target: ti >= 0 ? TK.num(r[ti]) : NaN, group: gi >= 0 ? String(r[gi] || "") : "" });
  }
  return out;
};
/* map KPI templates (role regexes) onto the counters present; returns defs with formulas in your counter names */
TK.kpi.guess = function (counters, templates) {
  const out = [];
  for (const t of templates) {
    const map = {}; let ok = true;
    for (const [role, pats] of Object.entries(t.roles)) {
      const hit = counters.find((c) => pats.some((p) => p.test(c)));
      if (!hit) { ok = false; break; } map[role] = hit;
    }
    if (!ok) continue;
    const formula = t.formula.replace(/\{(\w+)\}/g, (m, r) => map[r]);
    out.push({ name: t.name, formula, unit: t.unit || "%", better: t.better || "higher", target: NaN, group: t.group || "", guessed: true });
  }
  return out;
};
/* per object (or group): value per period for each def, as a ratio of sums over complete intervals only:
   an interval where one of the formula's counters is missing is left out of that KPI (and counted), never read as zero.
   returns {objs:[{obj, series:{kpi:[{t, v, e:{c, n, skipped}}]}, entries}], periods, skipped} */
TK.kpi.table = function (ds, defs, opts) {
  opts = opts || {}; const grp = opts.group || ((o) => o); const period = opts.period || "day";
  const byOT = new Map();
  for (const r of ds.rows) {
    if (!Number.isFinite(r.value)) continue;
    const k = r.obj + "|" + r.t; let e = byOT.get(k);
    if (!e) byOT.set(k, (e = { obj: r.obj, t: r.t, c: {}, r }));
    e.c[r.counter] = (e.c[r.counter] || 0) + r.value;
  }
  const comp = defs.map((d) => d._c || (d._c = TK.expr.compile(d.formula)));
  const acc = new Map(); let skipped = 0;
  for (const e of byOT.values()) {
    const g = grp(e.obj, e.r); if (g === null || g === undefined) continue;
    const b = TK.kpi.bucket(e.t, period);
    defs.forEach((d, i) => {
      const ids = comp[i].ids; if (!ids.some((id) => e.c[id] !== undefined)) return;
      const k = i + "|" + g + "|" + b; let a = acc.get(k);
      if (!a) acc.set(k, (a = { di: i, g, t: b, c: {}, n: 0, skipped: 0 }));
      if (!ids.every((id) => e.c[id] !== undefined)) { a.skipped++; skipped++; return; }
      for (const id of ids) a.c[id] = (a.c[id] || 0) + e.c[id];
      a.n++;
    });
  }
  const periods = TK.uniq(Array.from(acc.values()).map((a) => a.t)).sort((x, y) => x - y);
  const byG = TK.groupBy(Array.from(acc.values()), (a) => a.g);
  const objs = [];
  for (const [g, as] of byG) {
    const s = {}; defs.forEach((d) => (s[d.name] = []));
    for (const a of as) s[defs[a.di].name].push({ t: a.t, v: a.n ? TK.expr.eval(comp[a.di], a.c) : NaN, e: a });
    for (const d of defs) { s[d.name].sort((x, y) => x.t - y.t); s[d.name].forEach((p) => { if (!Number.isFinite(p.v)) p.v = NaN; }); }
    objs.push({ obj: g, series: s, entries: as });
  }
  return { objs, periods, skipped };
};
/* last period vs baseline (previous n periods) */
TK.kpi.drift = function (series, n) {
  const pts = series.filter((p) => Number.isFinite(p.v)); if (pts.length < 2) return null;
  const last = pts[pts.length - 1]; const base = pts.slice(Math.max(0, pts.length - 1 - (n || 7)), pts.length - 1).map((p) => p.v);
  const m = TK.mean(base), sd = TK.stdev(base);
  return { last: last.v, t: last.t, base: m, sd, delta: last.v - m, z: sd > 0 ? (last.v - m) / sd : (last.v === m ? 0 : Math.sign(last.v - m) * 9) };
};

/* ---------- sample PM generator (3GPP TS 32.435 XML, measTypes/measResults style) ---------- */
TK.kpi.sampleXml = function (o) {
  // o: {begin (ms), steps, gran (s), elements:[{dn, sw, objs:[ldn...]}], counters:[...], value:(obj, counter, t, i)=>number, vendor, infoId}
  const iso = (ms) => { const d = new Date(ms + (o.tzMin || 120) * 60000); const p = (n) => String(n).padStart(2, "0"); const z = o.tzMin || 120; return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}${z >= 0 ? "+" : "-"}${p(Math.floor(Math.abs(z) / 60))}:${p(Math.abs(z) % 60)}`; };
  const files = [];
  for (let i = 0; i < o.steps; i++) {
    const t = o.begin + i * o.gran * 1000;
    let x = `<?xml version="1.0" encoding="UTF-8"?>\n<measCollecFile xmlns="http://www.3gpp.org/ftp/specs/archive/32_series/32.435#measCollec">\n<fileHeader fileFormatVersion="32.435 V10.0" vendorName="${o.vendor || "Sample vendor"}"><fileSender elementType="${o.elementType || "Sample"}"/><measCollec beginTime="${iso(t)}"/></fileHeader>\n<measData>\n`;
    for (const el of o.elements) {
      x += `<managedElement localDn="${el.dn}" swVersion="${el.sw || ""}"/>\n<measInfo measInfoId="${o.infoId || "SampleGroup"}"><job jobId="1"/><granPeriod duration="PT${o.gran}S" endTime="${iso(t + o.gran * 1000)}"/><repPeriod duration="PT${o.gran}S"/>\n<measTypes>${o.counters.join(" ")}</measTypes>\n`;
      for (const ob of el.objs) {
        const vals = o.counters.map((c) => { const v = o.value(ob, c, t, i); return Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "NIL"; });
        x += `<measValue measObjLdn="${el.dn},${ob}"><measResults>${vals.join(" ")}</measResults><suspect>false</suspect></measValue>\n`;
      }
      x += `</measInfo>\n`;
    }
    x += `</measData>\n<fileFooter><measCollec endTime="${iso(t + o.gran * 1000)}"/></fileFooter>\n</measCollecFile>\n`;
    files.push({ t, xml: x });
  }
  return files;
};
/* wide CSV sample: time, object, counters... */
TK.kpi.sampleCsv = function (o) {
  const L = [["time", o.objCol || "cell"].concat(o.counters).join(",")];
  for (let i = 0; i < o.steps; i++) {
    const t = o.begin + i * o.gran * 1000;
    for (const ob of o.objs) L.push([TK.fmtTime(t + (o.tzMin === undefined ? 120 : o.tzMin) * 60000, { noZone: true }), ob].concat(o.counters.map((c) => { const v = o.value(ob, c, t, i); return Number.isFinite(v) ? Math.round(v * 100) / 100 : ""; })).join(","));
  }
  return L.join("\n");
};

/* KPI formula editor card: edits formulas in place and reruns */
TK.ui.formulas = function (defs, counters, onApply) {
  const rows = defs.map((d, i) => TK.h("tr", TK.h("td", d.name), TK.h("td", TK.h("input", { type: "text", id: "fx_" + i, value: d.formula, style: { width: "100%", fontFamily: "var(--font-mono)", fontSize: "12.5px", border: "1px solid var(--line)", borderRadius: "6px", padding: "4px 6px", background: "var(--surface)" } })), TK.h("td", TK.kpi.missing(d, counters).length ? TK.h("span.pill.amber", "missing: " + TK.kpi.missing(d, counters).join(", ")) : TK.h("span.pill.green", "all counters found"))));
  const tbl = TK.h("div.tbl", TK.h("table", TK.h("thead", TK.h("tr", TK.h("th", "KPI"), TK.h("th", "Formula on your counter names"), TK.h("th", "Check"))), TK.h("tbody", rows)));
  const btn = TK.h("button.btn.small", { onclick: () => { defs.forEach((d, i) => { const v = TK.$("#fx_" + i).value.trim(); if (v && v !== d.formula) { d.formula = v; d._c = null; d.edited = true; } }); onApply(defs); } }, "Recompute with these formulas");
  return TK.h("div", tbl, TK.h("div.actions", btn, TK.h("span.note", "Counter names are read from your files; edit a formula to match your KPI book.")));
};

/* Call-flow engine: name nodes, pair requests with answers, find unanswered requests, group procedures,
   locate the first failing message and build ladders. */
TK.flow = {};
TK.flow.namer = async function (files) {
  const map = new Map();
  for (const f of files || []) {
    const tb = await f.table(); const ii = tb.idx([/^(ip|ip[ _]?address|address|addr|host)$/i, /ip/i]); const ni = tb.idx([/^(node|name|ne|node[ _]?name|function|nf)$/i, /node|name/i]); const fi = tb.idx([/^(interface|if|reference[ _]?point)$/i]);
    if (ii < 0 || ni < 0) continue;
    tb.rows.forEach((r) => map.set(String(r[ii]).trim(), { name: String(r[ni]).trim(), ifc: fi >= 0 ? String(r[fi]) : "" }));
  }
  const fn = (ip) => (map.has(ip) ? map.get(ip).name : ip);
  fn.size = map.size; fn.ifc = (ip) => (map.has(ip) ? map.get(ip).ifc : "");
  return fn;
};
TK.flow.label = (m) => {
  if (m.proto === "SIP") return m.req ? m.req : `${m.status} ${m.reason || ""}`.trim();
  if (m.proto === "Diameter") return `${m.name}${m.ccType ? "-" + (TK.diam.ccType[m.ccType] || m.ccType)[0] : ""} · ${m.appName.replace(/ \(.*\)/, "")}`;
  if (m.proto === "DNS") return `${m.resp ? "DNS answer" : "DNS query"} ${m.qname || ""}`;
  return m.name || m.proto;
};
TK.flow.isReq = (m) => (m.proto === "SIP" ? !!m.req : m.proto === "Diameter" ? m.req : m.proto === "GTPv2" ? !!TK.gtp2.respOf[m.type] : m.proto === "PFCP" ? m.req : m.proto === "DNS" ? !m.resp : m.proto === "NGAP" || m.proto === "S1AP" ? m.pdu === 0 : false);
TK.flow.txKey = (m) => {
  if (m.proto === "SIP") { const v = m.headers && m.headers.via ? m.headers.via[0] : "", br = /branch=([^;,\s]+)/i.exec(v || ""); return `SIP|${m.callId}|${br ? br[1] : ""}|${m.cseq}|${m.method}`; }   // the top Via branch keeps each hop of a proxied request its own transaction
  if (m.proto === "Diameter") return `DIA|${m.hbh}`;
  if (m.proto === "GTPv2") return `GTP|${m.seq}|${[m.src, m.dst].sort().join("-")}`;
  if (m.proto === "PFCP") return `PFCP|${m.seq}|${[m.src, m.dst].sort().join("-")}`;
  if (m.proto === "DNS") return `DNS|${m.id}`;
  if (m.proto === "NGAP" || m.proto === "S1AP") return `${m.proto}|${m.proc}|${[m.src, m.dst].sort().join("-")}`;
  return null;
};
/* pair requests and responses; mark outcome on responses and unanswered requests */
TK.flow.pair = function (msgs, timeoutMs) {
  const open = new Map(); const tx = [];
  for (const m of msgs) {
    m.label = TK.flow.label(m); m.out = TK.std.outcome(m);
    const k = TK.flow.txKey(m); if (!k) continue;
    if (TK.flow.isReq(m)) { if (m.proto === "SIP" && m.req === "ACK") continue; const t = { key: k, req: m, resp: null, prov: [] }; open.set(k, t); tx.push(t); m.tx = t; }
    else {
      const t = open.get(k); if (!t) continue;
      if (m.proto === "SIP" && m.status < 200) { t.prov.push(m); m.tx = t; continue; }
      t.resp = m; m.tx = t; open.delete(k); t.rtt = m.t - t.req.t;
    }
  }
  const last = msgs.length ? msgs[msgs.length - 1].t : 0;
  for (const t of tx) if (!t.resp && last - t.req.t >= (timeoutMs || 4000)) { t.unanswered = true; t.req.unanswered = true; }
  return tx;
};
TK.flow.isFail = (m) => !!(m.unanswered || (m.out && m.out.ok === false));
TK.flow.firstFail = (msgs) => msgs.find((m) => TK.flow.isFail(m)) || null;
/* procedures: SIP dialog, Diameter session, GTP/PFCP session (TEID/SEID) or transaction */
TK.flow.procKey = (m) => {
  if (m.proto === "SIP") return "SIP " + (m.callId || "?");
  if (m.proto === "Diameter") return "Diameter " + (m.sessionId || "hbh " + m.hbh);
  if (m.proto === "PFCP") return m.seid ? "PFCP session " + m.seid.toString(16) : "PFCP node " + [m.src, m.dst].sort().join("-");
  if (m.proto === "GTPv2") return "GTPv2 " + (m.tx ? m.tx.key.split("|").slice(1).join(" ") : m.seq);
  if (m.proto === "DNS") return "DNS " + (m.qname || m.id);
  if (m.proto === "NGAP" || m.proto === "S1AP") return m.proto + " " + [m.src, m.dst].sort().join("-");
  return m.proto;
};
TK.flow.procedures = function (msgs) {
  const g = TK.groupBy(msgs, TK.flow.procKey);
  return Array.from(g.entries()).map(([k, ms]) => {
    const ff = TK.flow.firstFail(ms);
    return { key: k, msgs: ms, start: ms[0].t, end: ms[ms.length - 1].t, protos: TK.uniq(ms.map((x) => x.proto)), fail: ff, n: ms.length };
  }).sort((a, b) => a.start - b.start);
};
TK.flow.window = (msgs, t, before, after) => msgs.filter((m) => m.t >= t - before && m.t <= t + after);
TK.flow.ladder = function (msgs, namer, o) {
  o = o || {}; namer = namer || ((x) => x);
  const lanes = []; const seen = new Set();
  const addLane = (ip) => { const id = namer(ip); if (!seen.has(id)) { seen.add(id); lanes.push({ id, label: id }); } return id; };
  const ff = TK.flow.firstFail(msgs); const t0 = msgs.length ? msgs[0].t : 0;
  const rows = msgs.slice(0, o.max || 40).map((m) => {
    const from = addLane(m.src), to = addLane(m.dst);
    const fail = TK.flow.isFail(m);
    const sub = m.unanswered ? "no answer" : m.out ? (m.out.ok ? "" : `${m.out.table === "GTPv2" ? "cause " : m.out.table === "PFCP" ? "cause " : ""}${m.out.code} · ${m.out.text}`) : (m.proto === "SIP" && m.callId ? "" : "");
    return { from, to, label: `${m.proto} · ${m.label}`, sub, fail, first: m === ff, t: "+" + TK.fmt(m.t - t0, 0) + " ms" };
  });
  return { lanes, rows, first: ff };
};

/* Alarm engine: read fault exports (one row per alarm, or raise/clear event rows), pair raises with clears,
   durations, outage minutes, repeats, storms and roots. Open alarms stay open; nothing is closed by guess. */
TK.alarm = {};
TK.alarm.cols = (tb) => ({
  raise: tb.idx([/^(raised?[ _]?time|raise[ _]?time|first[ _]?occurr?ence|occurr?ence[ _]?time|alarm[ _]?raised|start[ _]?time|event[ _]?time|timestamp)$/i, /raise|occur|start/i, /^time$|date/i]),
  clear: tb.idx([/^(clear(ed)?[ _]?time|cleared|end[ _]?time|recovery[ _]?time|ceased)$/i, /clear|end[ _]?time|recover|cease/i]),
  obj: tb.idx([/^(managed[ _]?object|mo|object|source|resource|ne[ _]?name|ne|node|element|alarm[ _]?source|dn|location)$/i, /object|node|source|element|resource/i]),
  site: tb.idx([/^(site|site[ _]?id|site[ _]?name|station)$/i, /site/i]),
  sev: tb.idx([/^(severity|perceived[ _]?severity|sev|priority|level)$/i, /sever/i]),
  name: tb.idx([/^(alarm[ _]?name|alarm[ _]?text|specific[ _]?problem|problem|description|alarm|event[ _]?name|title)$/i, /name|text|problem|descr/i]),
  code: tb.idx([/^(alarm[ _]?id|alarm[ _]?code|code|alarm[ _]?number|event[ _]?type[ _]?id)$/i]),
  state: tb.idx([/^(state|status|event|event[ _]?type|action)$/i]),
  sa: tb.idx([/^(service[ _]?affecting|sa|service[ _]?impact|traffic[ _]?affecting)$/i]),
  cells: tb.idx([/^(cells?[ _]?affected|cells|affected[ _]?cells)$/i]),
});
TK.alarm.siteOf = (obj, inv) => {
  if (inv && inv.has(obj)) return inv.get(obj);
  const s = String(obj);
  const m = /(?:^|[,;/ ])(?:site|siteid|site_id|me|mecontext|managedelement|bts|enodeb|gnodeb|nodeb)\s*[=:]\s*([^,;/ ]+)/i.exec(s);
  if (m) return m[1];
  const n = /\b([A-Z]{0,4}[-_]?\d{2,6})\b/.exec(s); return n ? n[1] : s.split(/[,;/]/)[0];
};
TK.alarm.load = async function (ctx, files, opts) {
  opts = opts || {}; const evs = []; let open = 0, rows = 0, noTime = 0;
  for (const f of files || []) {
    const tb = await f.table(); const c = TK.alarm.cols(tb); rows += tb.rows.length;
    if (c.raise < 0) { ctx.log(`${f.name}: no raise-time column found (columns: ${tb.headers.slice(0, 12).join(", ")})`, "e"); continue; }
    const eventStyle = c.clear < 0 && c.state >= 0;
    const pend = new Map();
    for (const r of tb.rows) {
      const t = TK.parseTime(r[c.raise]); if (!Number.isFinite(t)) { noTime++; continue; }
      const obj = String(c.obj >= 0 ? r[c.obj] : c.site >= 0 ? r[c.site] : "unknown");
      const site = c.site >= 0 && r[c.site] !== "" ? String(r[c.site]) : TK.alarm.siteOf(obj, opts.inv);
      const name = String(c.name >= 0 ? r[c.name] : c.code >= 0 ? r[c.code] : "alarm").trim();
      const base = { obj, site, name, code: c.code >= 0 ? String(r[c.code]) : "", sev: c.sev >= 0 ? String(r[c.sev]).trim() : "", sa: c.sa >= 0 ? /^(y|yes|true|1|sa|service affecting)$/i.test(String(r[c.sa]).trim()) : null, cells: c.cells >= 0 ? TK.num(r[c.cells]) : NaN, src: f.name };
      if (eventStyle) {
        const st = String(r[c.state]).toLowerCase(); const k = obj + "|" + name;
        if (/clear|cease|end|close/.test(st)) { const q = pend.get(k); if (q && q.length) { const e = q.shift(); e.clear = t; } }
        else { const e = Object.assign({ raise: t, clear: NaN }, base); evs.push(e); if (!pend.has(k)) pend.set(k, []); pend.get(k).push(e); }
      } else {
        const cl = c.clear >= 0 ? TK.parseTime(r[c.clear]) : NaN;
        evs.push(Object.assign({ raise: t, clear: cl }, base));
      }
    }
  }
  evs.forEach((e) => { e.dur = Number.isFinite(e.clear) ? Math.max(0, e.clear - e.raise) : NaN; if (!Number.isFinite(e.clear)) open++; });
  evs.sort((a, b) => a.raise - b.raise);
  const end = evs.length ? evs.reduce((m, e) => Math.max(m, Number.isFinite(e.clear) ? e.clear : e.raise), -Infinity) : NaN;
  // duplicates: same object, name and raise time
  const seen = new Set(); const out = []; let dup = 0;
  for (const e of evs) { const k = e.obj + "|" + e.name + "|" + e.raise; if (seen.has(k)) { dup++; continue; } seen.add(k); out.push(e); }
  return { events: out, open, rows, dup, noTime, end, from: out.length ? out[0].raise : NaN };
};
/* outage classification: service-affecting flag, critical severity, or names matching the user's list */
TK.alarm.isOutage = (e, words) => {
  if (e.sa === true) return true; if (e.sa === false) return false;
  const re = words instanceof RegExp ? words : new RegExp(words || "out of service|cell down|cell unavailable|site down|node down|mains failure|power fail|link down|transmission down|board fault|disabled", "i");
  return re.test(e.name) || /^critical$/i.test(e.sev) && /down|out of service|unavailable|fail/i.test(e.name);
};
/* merge overlapping outage intervals per site -> minutes */
TK.alarm.outageMinutes = (events) => {
  const bySite = TK.groupBy(events.filter((e) => Number.isFinite(e.dur)), (e) => e.site); const out = [];
  for (const [site, es] of bySite) {
    const iv = es.map((e) => [e.raise, e.clear]).sort((a, b) => a[0] - b[0]); let tot = 0, cur = null; const merged = [];
    for (const [a, b] of iv) { if (!cur || a > cur[1]) { if (cur) merged.push(cur); cur = [a, b]; } else cur[1] = Math.max(cur[1], b); }
    if (cur) merged.push(cur);
    merged.forEach(([a, b]) => (tot += b - a));
    out.push({ site, minutes: tot / 60000, outages: merged.length, events: es.length, intervals: merged, causes: TK.uniq(es.map((e) => e.name)) });
  }
  return out.sort((a, b) => b.minutes - a.minutes);
};
TK.alarm.repeats = (events, keyFn, min) => {
  const g = TK.groupBy(events, keyFn || ((e) => e.site + " · " + e.name));
  return Array.from(g.entries()).map(([k, es]) => ({ key: k, n: es.length, first: es[0].raise, last: es[es.length - 1].raise, site: es[0].site, name: es[0].name, obj: es[0].obj, totalMin: TK.sum(es.map((e) => e.dur / 60000)) })).filter((x) => x.n >= (min || 3)).sort((a, b) => b.n - a.n);
};
/* storms: alarms whose raises fall within `gap` ms of the previous one form a storm */
TK.alarm.storms = (events, gapMs, minSize) => {
  const st = []; let cur = null;
  for (const e of events) {
    if (cur && e.raise - cur.last <= gapMs) { cur.events.push(e); cur.last = e.raise; }
    else { if (cur && cur.events.length >= (minSize || 10)) st.push(cur); cur = { first: e.raise, last: e.raise, events: [e] }; }
  }
  if (cur && cur.events.length >= (minSize || 10)) st.push(cur);
  return st;
};
/* root of a storm: shared resource behind most alarmed objects (topology: obj -> [resources]); earliest alarm on it */
TK.alarm.root = (storm, topo) => {
  const cnt = new Map();
  for (const e of storm.events) for (const r of (topo.get(e.obj) || topo.get(e.site) || [])) cnt.set(r, (cnt.get(r) || 0) + 1);
  const ranked = Array.from(cnt.entries()).sort((a, b) => b[1] - a[1]);
  const res = ranked.length ? ranked[0][0] : null;
  const onRes = res ? storm.events.filter((e) => e.obj === res || e.site === res || String(e.obj).includes(res)) : [];
  const rootEv = onRes.length ? onRes[0] : storm.events[0];
  const covered = res ? storm.events.filter((e) => (topo.get(e.obj) || topo.get(e.site) || []).includes(res) || e === rootEv).length : 0;
  return { resource: res, rootEv, covered, ranked };
};
TK.alarm.isRF = (name) => /vswr|return loss|pim|intermod|antenna|feeder|tma|ret\b|rf unit|radio unit.*(power|reflect)/i.test(name);

/* Configuration engine: flatten CM exports (3GPP bulk CM XML with vendor containers, RAML-style XML,
   generic XML with fdn/distName objects, CSV long or wide) into object · parameter · value; compare and check. */
TK.cfg = {};

TK.cfg.flattenXml = function (text) {
  const recs = []; const meta = {};
  const doc = new DOMParser().parseFromString(text, "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("XML could not be parsed (malformed export).");
  const root = doc.documentElement;
  const hdr = root.getElementsByTagNameNS ? Array.from(root.getElementsByTagName("*")).find((e) => /fileHeader/i.test(e.localName)) : null;
  if (hdr) { meta.vendor = hdr.getAttribute("vendorName") || ""; meta.format = hdr.getAttribute("fileFormatVersion") || ""; }
  const leafText = (el) => (el.children.length ? null : el.textContent.trim());
  const add = (obj, cls, param, value) => recs.push({ obj, cls, param, value: String(value) });
  // RAML / generic objects with distName, fdn or dn attributes and <p name=...>/<attr name=...> parameters
  const objEls = Array.from(root.getElementsByTagName("*")).filter((e) => e.hasAttribute("distName") || e.hasAttribute("fdn") || (e.hasAttribute("dn") && !e.hasAttribute("id")));
  if (objEls.length) {
    meta.style = "object list (distName/fdn)";
    for (const o of objEls) {
      const obj = o.getAttribute("distName") || o.getAttribute("fdn") || o.getAttribute("dn"); const cls = o.getAttribute("class") || o.getAttribute("className") || o.localName;
      if (o.getAttribute("version")) meta.release = meta.release || o.getAttribute("version");
      for (const p of Array.from(o.children)) {
        const nm = p.getAttribute("name");
        if (nm && !p.children.length) add(obj, cls, nm, p.textContent.trim());
        else if (nm && p.children.length) Array.from(p.getElementsByTagName("p")).forEach((q, i) => add(obj, cls, `${nm}[${i}]${q.getAttribute("name") ? "." + q.getAttribute("name") : ""}`, q.textContent.trim()));
        else if (!p.children.length && p.localName !== "managedObject") add(obj, cls, p.localName, p.textContent.trim());
      }
    }
    return { recs, meta };
  }
  // 3GPP bulk CM: objects are elements with an id attribute; parameters are leaf children of <attributes> or vsData containers
  meta.style = "3GPP bulk CM";
  const walk = (el, path) => {
    for (const ch of Array.from(el.children)) {
      const ln = ch.localName;
      if (ch.hasAttribute("id") && !/^(attributes)$/i.test(ln)) {
        if (/VsDataContainer/i.test(ln)) {
          const vs = Array.from(ch.getElementsByTagName("*")).find((x) => /^vsData(?!Type|FormatVersion)/.test(x.localName) && x.children.length);
          if (vs) { const cls = vs.localName.replace(/^vsData/, ""); const obj = path + "," + cls + "=" + ch.getAttribute("id"); Array.from(vs.getElementsByTagName("*")).forEach((q) => { const v = leafText(q); if (v !== null) add(obj, cls, q.localName, v); }); }
          continue;
        }
        const p2 = (path ? path + "," : "") + ln + "=" + ch.getAttribute("id");
        const attrs = Array.from(ch.children).find((x) => /^attributes$/i.test(x.localName));
        if (attrs) Array.from(attrs.children).forEach((a) => { const v = leafText(a); if (v !== null) add(p2, ln, a.localName, v); else add(p2, ln, a.localName, Array.from(a.children).map((z) => z.textContent.trim()).join(";")); });
        if (ln === "ManagedElement" && attrs) { const sw = Array.from(attrs.children).find((x) => /swVersion|softwareVersion|swRelease/i.test(x.localName)); if (sw) meta.release = sw.textContent.trim(); }
        walk(ch, p2);
      } else if (!/^attributes$/i.test(ln)) walk(ch, path);
    }
  };
  walk(root, "");
  return { recs, meta };
};

TK.cfg.fromTable = function (tb) {
  const oi = tb.idx([/^(object|mo|moid|dn|fdn|distname|managed[ _]?object|cell|cell[ _]?name|cellname|cell[ _]?id|node|ne|site)$/i, /object|cell|node|^dn$/i]);
  const pi = tb.idx([/^(parameter|param|attribute|attr|setting|name)$/i]);
  const vi = tb.idx([/^(value|val|current[ _]?value|setting[ _]?value)$/i]);
  const ci = tb.idx([/^(class|mo[ _]?class|object[ _]?class|type|mo[ _]?type)$/i]);
  const recs = [];
  if (oi >= 0 && pi >= 0 && vi >= 0) { for (const r of tb.rows) if (r[pi] !== "") recs.push({ obj: String(r[oi]), cls: ci >= 0 ? String(r[ci]) : "", param: String(r[pi]).trim(), value: String(r[vi]).trim() }); return { recs, meta: { style: "long table" } }; }
  if (oi < 0) return { recs, meta: { style: "unrecognised", error: "No object or cell column found" } };
  for (const r of tb.rows) tb.headers.forEach((h, i) => { if (i !== oi && i !== ci && h) recs.push({ obj: String(r[oi]), cls: ci >= 0 ? String(r[ci]) : "", param: h, value: String(r[i] === undefined ? "" : r[i]).trim() }); });
  return { recs, meta: { style: "wide table" } };
};

TK.cfg.load = async function (ctx, files) {
  const recs = []; const metas = [];
  for (const f of files || []) {
    let r;
    try {
      if (f.kind === "xml" || f.kind === "pmxml") r = TK.cfg.flattenXml(f.text());
      else if (f.kind === "zip") { const es = (await f.entries()).filter((e) => /\.(xml|csv|txt)$/i.test(e.name)); r = { recs: [], meta: { style: "zip of " + es.length } }; for (const e of es) { const t = await e.text(); const part = /\.xml$/i.test(e.name) ? TK.cfg.flattenXml(t) : TK.cfg.fromTable(TK.tableFromText(e.name, t)); r.recs.push(...part.recs); Object.assign(r.meta, part.meta); } }
      else r = TK.cfg.fromTable(await f.table());
    } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
    r.recs.forEach((x) => (x.src = f.name)); recs.push(...r.recs); metas.push(Object.assign({ file: f.name, count: r.recs.length }, r.meta));
    if (r.meta.error) ctx.log(`${f.name}: ${r.meta.error}`, "w");
  }
  const objs = new Map();
  for (const x of recs) { let o = objs.get(x.obj); if (!o) { o = { obj: x.obj, cls: x.cls, p: {} }; objs.set(x.obj, o); } o.p[x.param] = x.value; }
  return { recs, objs, metas };
};
TK.cfg.short = (obj) => { const s = String(obj).split(/[,/]/).pop(); const i = s.indexOf("="); return i >= 0 ? s.slice(i + 1) : s.replace(/^[A-Z]+-/, (m) => m); };
TK.cfg.diff = function (A, B, opts) {
  opts = opts || {}; const ign = opts.ignore || /time|stamp|counter|operState|availabilityStatus|lastModification|revision/i; const out = [];
  const keys = TK.uniq(Array.from(A.keys()).concat(Array.from(B.keys())));
  for (const k of keys) {
    const a = A.get(k), b = B.get(k);
    if (!a) { out.push({ obj: k, param: "(object)", a: "", b: "created", kind: "added" }); continue; }
    if (!b) { out.push({ obj: k, param: "(object)", a: "existed", b: "", kind: "removed" }); continue; }
    for (const p of TK.uniq(Object.keys(a.p).concat(Object.keys(b.p)))) { if (ign.test(p)) continue; const x = a.p[p], y = b.p[p]; if (x !== y) out.push({ obj: k, cls: a.cls || b.cls, param: p, a: x === undefined ? "" : x, b: y === undefined ? "" : y, kind: x === undefined ? "added" : y === undefined ? "removed" : "changed" }); }
  }
  return out;
};
/* pick a parameter by name families across vendors (first match wins); returns {name, value} */
TK.cfg.pick = (p, pats) => { for (const re of pats) { const k = Object.keys(p).find((n) => re.test(n)); if (k !== undefined && p[k] !== "") return { name: k, value: p[k] }; } return null; };
TK.cfg.PAT = {
  pci: [/^(pci|phys?CellId|physicalLayerCellId|nRPCI|phyCellId|physicalCellIdentity)$/i, /pci$/i],
  earfcn: [/^(earfcn|earfcnDl|dlEarfcn|dlChannelNumber|eutraCarrierArfcn|earfcndl)$/i, /earfcn/i],
  arfcn: [/^(arfcnDL|nRARFCNDL|ssbFrequency|arfcnDl|nrArfcn|dlNrArfcn|ssbArfcn)$/i, /arfcn/i],
  tac: [/^(tac|trackingAreaCode|nRTAC)$/i], bw: [/^(dlChannelBandwidth|bandwidth|dlBandwidth|bSChannelBwDL|chBw)$/i, /bandwidth/i],
  tilt: [/^(electricalAntennaTilt|eTilt|tilt|retTilt|mechanicalTilt|antennaTilt|digitalTilt)$/i, /tilt/i], azimuth: [/^(azimuth|bearing|antennaAzimuth)$/i, /azimuth/i],
  power: [/^(configuredMaxTxPower|maxTxPower|pMax|maxTransmitPower|referenceSignalPower|txPower)$/i, /maxtxpower|txpower/i],
  lat: [/^(lat|latitude)$/i], lon: [/^(lon|long|longitude)$/i], band: [/^(band|freqBand|frequencyBand|bandIndicator)$/i],
};
/* 3GPP downlink channel-number ranges (TS 36.101 Table 5.7.3-1, TS 38.101-1 Table 5.4.2.3-1) */
TK.cfg.LTE_BANDS = { 1: [0, 599], 2: [600, 1199], 3: [1200, 1949], 4: [1950, 2399], 5: [2400, 2649], 7: [2750, 3449], 8: [3450, 3799], 12: [5010, 5179], 13: [5180, 5279], 17: [5730, 5849], 20: [6150, 6449], 25: [8040, 8689], 26: [8690, 9039], 28: [9210, 9659], 38: [37750, 38249], 40: [38650, 39649], 41: [39650, 41589], 42: [41590, 43589], 66: [66436, 67335], 71: [68586, 68935] };
TK.cfg.NR_BANDS = { 1: [422000, 434000], 2: [386000, 398000], 3: [361000, 376000], 5: [173800, 178800], 7: [524000, 538000], 8: [185000, 192000], 20: [158200, 164200], 25: [386000, 399000], 28: [151600, 160600], 40: [460000, 480000], 41: [499200, 537999], 66: [422000, 440000], 71: [123400, 130400], 77: [620000, 680000], 78: [620000, 653333], 79: [693334, 733333] };
/* UMTS downlink UARFCN ranges, general channels (TS 25.101, UARFCN definition) */
TK.cfg.UMTS_BANDS = { 1: [10562, 10838], 2: [9662, 9938], 4: [1537, 1738], 5: [4357, 4458], 8: [2937, 3088] };
TK.cfg.bandsOf = (ch, nr) => { const T = nr ? TK.cfg.NR_BANDS : TK.cfg.LTE_BANDS; return Object.keys(T).filter((b) => ch >= T[b][0] && ch <= T[b][1]).map(Number); };
TK.cfg.bandTable = (tech) => (tech === "NR" ? TK.cfg.NR_BANDS : tech === "UMTS" ? TK.cfg.UMTS_BANDS : tech === "LTE" ? TK.cfg.LTE_BANDS : null);
TK.cfg.bandsOfT = (ch, tech) => { const T = TK.cfg.bandTable(tech); return T && Number.isFinite(ch) ? Object.keys(T).filter((b) => ch >= T[b][0] && ch <= T[b][1]).map(Number) : []; };
TK.cfg.BAND_SRC = { LTE: "TS 36.101 Table 5.7.3-1", NR: "TS 38.101-1 Table 5.4.2.3-1", UMTS: "TS 25.101 UARFCN definition" };
/* rules table: Class/Type pattern | Parameter | Expected (value or min..max) */
TK.cfg.rules = (tb) => {
  const ci = tb.idx([/^(class|type|cell[ _]?type|object[ _]?type|mo[ _]?class|applies[ _]?to|scope)$/i]); const pi = tb.idx([/^(parameter|setting|attribute|item|param)$/i]);
  const vi = tb.idx([/^(expected|value|golden|agreed|target|baseline)$/i]); const mi = tb.idx([/^min/i]), xi = tb.idx([/^max/i]), ui = tb.idx([/^unit/i]), ri = tb.idx([/release|version/i]), di = tb.idx([/^default/i]), si = tb.idx([/source|reference|page/i]);
  return tb.rows.filter((r) => r[pi]).map((r) => ({ scope: ci >= 0 ? String(r[ci]) : "", param: String(r[pi]).trim(), expect: vi >= 0 ? String(r[vi]).trim() : "", min: mi >= 0 ? TK.num(r[mi]) : NaN, max: xi >= 0 ? TK.num(r[xi]) : NaN, unit: ui >= 0 ? String(r[ui]) : "", release: ri >= 0 ? String(r[ri]) : "", def: di >= 0 ? String(r[di]) : "", source: si >= 0 ? String(r[si]) : "" }));
};
TK.cfg.inScope = (rule, o) => !rule.scope || rule.scope === "*" || new RegExp(rule.scope.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*"), "i").test(o.cls + " " + o.obj + " " + (o.p.cellType || o.p.type || ""));

/* sample bulk CM XML (3GPP style) */
TK.cfg.sampleXml = (sites, vendorName, sw) => {
  let x = `<?xml version="1.0" encoding="UTF-8"?>\n<bulkCmConfigDataFile xmlns="http://www.3gpp.org/ftp/specs/archive/32_series/32.615#configData" xmlns:xn="http://www.3gpp.org/ftp/specs/archive/32_series/32.625#genericNrm" xmlns:en="http://www.3gpp.org/ftp/specs/archive/32_series/32.765#eutranNrm">\n<fileHeader fileFormatVersion="32.615 V9.2" vendorName="${vendorName || "Sample vendor"}"/>\n<configData dnPrefix="SampleNetwork">\n<xn:SubNetwork id="Sample">\n`;
  for (const s of sites) {
    x += `<xn:MeContext id="${s.id}"><xn:ManagedElement id="1"><xn:attributes><xn:swVersion>${sw || "R1"}</xn:swVersion></xn:attributes>\n<en:ENBFunction id="1">\n`;
    for (const c of s.cells) { x += `<en:EUtranCellFDD id="${c.id}"><en:attributes>` + Object.entries(c.p).map(([k, v]) => `<en:${k}>${TK.xmlEsc(v)}</en:${k}>`).join("") + `</en:attributes></en:EUtranCellFDD>\n`; }
    x += `</en:ENBFunction></xn:ManagedElement></xn:MeContext>\n`;
  }
  return x + `</xn:SubNetwork>\n</configData>\n<fileFooter dateTime="2026-10-11T02:00:00+02:00"/>\n</bulkCmConfigDataFile>\n`;
};

/* Geo engine: sites and cells, measurement points, grids, propagation (Hata / COST-231 / free space),
   the 3GPP TR 36.814 sector antenna model, code checks and KML output. */
TK.geo = {};
TK.geo.cellCols = (tb) => ({
  site: tb.idx([/^(site|site[ _]?id|site[ _]?name|enodeb|gnodeb|nodeb|bts|node)$/i, /site/i]),
  cell: tb.idx([/^(cell|cell[ _]?name|cell[ _]?id|cellname|sector|eutrancell|nrcell|ci|ecgi|ncgi)$/i, /cell/i]),
  lat: tb.idx([/^(lat|latitude|y)$/i, /lat/i]), lon: tb.idx([/^(lon|lng|long|longitude|x)$/i, /lon/i]),
  az: tb.idx([/^(azimuth|az|bearing|dir|direction)$/i, /azimuth/i]), bw: tb.idx([/^(beamwidth|hbw|h[ _]?bw|horizontal[ _]?beamwidth|beam[ _]?width)$/i]),
  h: tb.idx([/^(height|antenna[ _]?height|agl|ant[ _]?height|hba)$/i, /height/i]),
  mtilt: tb.idx([/^(mech(anical)?[ _]?tilt|m[ _]?tilt|mtilt)$/i]), etilt: tb.idx([/^(elec(trical)?[ _]?tilt|e[ _]?tilt|etilt|ret)$/i]), tilt: tb.idx([/^(tilt|total[ _]?tilt)$/i]),
  band: tb.idx([/^(band|freq[ _]?band|frequency[ _]?band|layer)$/i]), freq: tb.idx([/^(freq(uency)?|frequency[ _]?mhz|mhz|dl[ _]?freq)$/i]),
  pci: tb.idx([/^(pci|psc|phys[ _]?cell[ _]?id|bsic)$/i]), ch: tb.idx([/^(earfcn|arfcn|uarfcn|nrarfcn|channel|carrier|bcch)$/i]),
  tech: tb.idx([/^(tech|technology|rat|system)$/i]), env: tb.idx([/^(environment|clutter|morphology|area[ _]?type)$/i]),
  power: tb.idx([/^(power|tx[ _]?power|pmax|eirp|power[ _]?dbm)$/i]), gain: tb.idx([/^(gain|antenna[ _]?gain|dbi)$/i]),
});
TK.geo.loadCells = async function (ctx, files) {
  const cells = []; const missing = [];
  for (const f of files || []) {
    const tb = await f.table(); const c = TK.geo.cellCols(tb);
    if (c.lat < 0 || c.lon < 0) { ctx.log(`${f.name}: latitude/longitude columns not found`, "w"); continue; }
    for (const r of tb.rows) {
      const lat = TK.num(r[c.lat]), lon = TK.num(r[c.lon]);
      const cell = { site: c.site >= 0 ? String(r[c.site]) : "", cell: c.cell >= 0 ? String(r[c.cell]) : String(r[c.site]), lat, lon, az: TK.num(r[c.az]), bw: c.bw >= 0 ? TK.num(r[c.bw]) : NaN, h: TK.num(r[c.h]), mtilt: TK.num(r[c.mtilt]), etilt: TK.num(r[c.etilt]), tilt: c.tilt >= 0 ? TK.num(r[c.tilt]) : NaN, band: c.band >= 0 ? String(r[c.band]) : "", freq: TK.num(r[c.freq]), pci: c.pci >= 0 ? TK.num(r[c.pci]) : NaN, ch: c.ch >= 0 ? TK.num(r[c.ch]) : NaN, tech: c.tech >= 0 ? String(r[c.tech]) : "", env: c.env >= 0 ? String(r[c.env]) : "", power: TK.num(r[c.power]), gain: TK.num(r[c.gain]), row: r, src: f.name };
      if (!Number.isFinite(cell.tilt)) cell.tilt = (Number.isFinite(cell.mtilt) ? cell.mtilt : 0) + (Number.isFinite(cell.etilt) ? cell.etilt : 0);
      if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) { missing.push(cell); continue; }
      cells.push(cell);
    }
  }
  return { cells, missing };
};
TK.geo.ptCols = (tb) => ({
  t: tb.idx([/^(time|timestamp|date[ _]?time|utc)$/i, /time/i]), lat: tb.idx([/^(lat|latitude)$/i, /lat/i]), lon: tb.idx([/^(lon|lng|long|longitude)$/i, /lon/i]),
  rsrp: tb.idx([/^(rsrp|ss[ _-]?rsrp|nr[ _-]?rsrp|serving[ _]?rsrp|rscp|rxlev|signal)$/i, /rsrp/i]), rsrq: tb.idx([/^(rsrq|ss[ _-]?rsrq|ecno|ec\/no)$/i, /rsrq/i]),
  sinr: tb.idx([/^(sinr|ss[ _-]?sinr|rs[ _-]?sinr|cinr|snr)$/i, /sinr/i]), pci: tb.idx([/^(pci|serving[ _]?pci|psc)$/i, /pci/i]), cell: tb.idx([/^(cell|serving[ _]?cell|cell[ _]?id|cellname|ci|eci)$/i, /serving/i]),
  tput: tb.idx([/^(throughput|dl[ _]?throughput|tput|thp|dl[ _]?thp|mbps)$/i, /throughput/i]), ta: tb.idx([/^(ta|timing[ _]?advance)$/i]), ch: tb.idx([/^(earfcn|arfcn|channel)$/i]),
  ev: tb.idx([/^(event|call[ _]?event|status|result)$/i]),
});
TK.geo.loadPoints = async function (ctx, files) {
  const pts = []; let dropped = 0;
  for (const f of files || []) {
    const tb = await f.table(); const c = TK.geo.ptCols(tb);
    if (c.lat < 0 || c.lon < 0) { ctx.log(`${f.name}: no latitude/longitude columns; points without location are counted per cell only`, "w"); }
    for (const r of tb.rows) {
      const p = { t: c.t >= 0 ? TK.parseTime(r[c.t]) : NaN, lat: TK.num(r[c.lat]), lon: TK.num(r[c.lon]), rsrp: TK.num(r[c.rsrp]), rsrq: TK.num(r[c.rsrq]), sinr: TK.num(r[c.sinr]), pci: TK.num(r[c.pci]), cell: c.cell >= 0 ? String(r[c.cell]) : "", tput: TK.num(r[c.tput]), ta: TK.num(r[c.ta]), ch: TK.num(r[c.ch]), ev: c.ev >= 0 ? String(r[c.ev]) : "", src: f.name };
      if (!Number.isFinite(p.lat) || !Number.isFinite(p.lon)) { dropped++; p.noLoc = true; }
      pts.push(p);
    }
  }
  return { pts, dropped };
};
/* local metric projection around (lat0, lon0) */
TK.geo.proj = (lat0, lon0) => { const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110574; return { xy: (la, lo) => [(lo - lon0) * kx, (la - lat0) * ky], ll: (x, y) => [lat0 + y / ky, lon0 + x / kx] }; };
TK.geo.grid = (pts, sizeM, valFn) => {
  const ok = pts.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)); if (!ok.length) return [];
  const P = TK.geo.proj(TK.mean(ok.map((p) => p.lat)), TK.mean(ok.map((p) => p.lon)));
  const m = new Map();
  for (const p of ok) { const [x, y] = P.xy(p.lat, p.lon); const i = Math.floor(x / sizeM), j = Math.floor(y / sizeM); const k = i + "," + j; let b = m.get(k); if (!b) { const [la, lo] = P.ll((i + 0.5) * sizeM, (j + 0.5) * sizeM); b = { i, j, lat: la, lon: lo, pts: [] }; m.set(k, b); } b.pts.push(p); }
  return Array.from(m.values()).map((b) => Object.assign(b, valFn ? valFn(b.pts) : {}));
};
/* propagation models (dB). f MHz, hb/hm metres, d km */
TK.geo.fspl = (dkm, f) => 20 * Math.log10(Math.max(dkm, 0.001)) + 20 * Math.log10(f) + 32.44;
TK.geo.hata = (dkm, f, hb, hm, env) => {
  const lf = Math.log10(f), lhb = Math.log10(hb), ld = Math.log10(Math.max(dkm, 0.01));
  const big = env === "dense" || env === "large";
  const ahm = big ? (f >= 400 ? 3.2 * Math.pow(Math.log10(11.75 * hm), 2) - 4.97 : 8.29 * Math.pow(Math.log10(1.54 * hm), 2) - 1.1) : (1.1 * lf - 0.7) * hm - (1.56 * lf - 0.8);
  if (f > 1500) { const cm = big ? 3 : 0; return 46.3 + 33.9 * lf - 13.82 * lhb - ahm + (44.9 - 6.55 * lhb) * ld + cm; }
  let L = 69.55 + 26.16 * lf - 13.82 * lhb - ahm + (44.9 - 6.55 * lhb) * ld;
  if (env === "suburban") L -= 2 * Math.pow(Math.log10(f / 28), 2) + 5.4;
  if (env === "rural" || env === "open") L -= 4.78 * lf * lf - 18.33 * lf + 40.94;
  return L;
};
TK.geo.hataValid = (f, hb, hm, dkm) => f >= 150 && f <= 2000 && hb >= 30 && hb <= 200 && hm >= 1 && hm <= 10 && dkm >= 1 && dkm <= 20;
/* 3GPP TR 38.901 Table 7.4.1-1 UMa NLOS (max of LOS and NLOS); f MHz, d km, heights m */
TK.geo.uma = (dkm, f, hb, hm) => { const fc = f / 1000, d3 = Math.sqrt(Math.pow(dkm * 1000, 2) + Math.pow((hb || 25) - (hm || 1.5), 2)); const los = 28.0 + 22 * Math.log10(d3) + 20 * Math.log10(fc); const nlos = 13.54 + 39.08 * Math.log10(d3) + 20 * Math.log10(fc) - 0.6 * ((hm || 1.5) - 1.5); return Math.max(los, nlos); };
TK.geo.modelName = (f) => (f > 2000 ? "3GPP TR 38.901 UMa NLOS" : f > 1500 ? "COST-231 Hata" : "Okumura-Hata");
/* 3GPP TR 36.814 Table A.2.1.1-2 sector antenna: horizontal 70°, Am 25 dB; vertical 10°, SLAv 20 dB */
TK.geo.antGain = (phiDeg, thetaDeg, tiltDeg, o) => {
  o = o || {}; const h3 = o.h3 || 70, am = o.am || 25, v3 = o.v3 || 10, sla = o.sla || 20;
  const AH = -Math.min(12 * Math.pow(phiDeg / h3, 2), am), AV = -Math.min(12 * Math.pow((thetaDeg - tiltDeg) / v3, 2), sla);
  return -Math.min(-(AH + AV), am);
};
/* received power at a point from a cell (dBm) */
TK.geo.rx = (cell, lat, lon, o) => {
  o = o || {};
  const d = Math.max(TK.haversine(cell.lat, cell.lon, lat, lon), 0.02);
  const brg = TK.bearing(cell.lat, cell.lon, lat, lon); const phi = Number.isFinite(cell.az) ? TK.angDiff(brg, cell.az) : 0;
  const hb = Number.isFinite(cell.h) && cell.h > 0 ? cell.h : (o.hb || 30), hm = o.hm || 1.5;
  const theta = (Math.atan2(hb - hm, d * 1000) * 180) / Math.PI;
  const f = Number.isFinite(cell.freq) ? cell.freq : (o.f || 800);
  const pl = (o.model === "fspl" ? TK.geo.fspl(d, f) : f > 2000 || o.model === "uma" ? TK.geo.uma(d, f, hb, hm) : TK.geo.hata(Math.max(d, 0.05), Math.max(f, 150), Math.min(Math.max(hb, 30), 200), hm, cell.env || o.env || "urban")) + (o.offset || 0);
  const p = Number.isFinite(cell.power) ? cell.power : (o.p || 15.2), g = Number.isFinite(cell.gain) ? cell.gain : (o.g || 17);
  return p + g + TK.geo.antGain(phi, theta, Number.isFinite(cell.tilt) ? cell.tilt : 4) - pl - (o.loss || 3);
};
/* KML */
TK.geo.kml = (name, o) => {
  const esc = TK.xmlEsc; const col = (hex, a) => { const h = String(hex || "#078691").replace("#", ""); return (a || "cc") + h.slice(4, 6) + h.slice(2, 4) + h.slice(0, 2); };
  let k = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${esc(name)}</name><description>Made with SAANO tools</description>\n`;
  (o.styles || []).forEach((s) => (k += `<Style id="${s.id}"><IconStyle><color>${col(s.color)}</color><scale>${s.scale || 0.8}</scale><Icon><href>http://maps.google.com/mapfiles/kml/shapes/shaded_dot.png</href></Icon></IconStyle><LineStyle><color>${col(s.color)}</color><width>${s.width || 2}</width></LineStyle><PolyStyle><color>${col(s.color, "99")}</color><outline>0</outline></PolyStyle></Style>\n`));
  (o.points || []).forEach((p) => (k += `<Placemark><name>${esc(p.name || "")}</name>${p.desc ? `<description>${esc(p.desc)}</description>` : ""}${p.style ? `<styleUrl>#${p.style}</styleUrl>` : ""}<Point><coordinates>${p.lon},${p.lat},0</coordinates></Point></Placemark>\n`));
  (o.lines || []).forEach((l) => (k += `<Placemark><name>${esc(l.name || "")}</name>${l.style ? `<styleUrl>#${l.style}</styleUrl>` : ""}<LineString><coordinates>${l.coords.map((c) => c[1] + "," + c[0] + ",0").join(" ")}</coordinates></LineString></Placemark>\n`));
  (o.polys || []).forEach((p) => (k += `<Placemark><name>${esc(p.name || "")}</name>${p.desc ? `<description>${esc(p.desc)}</description>` : ""}${p.style ? `<styleUrl>#${p.style}</styleUrl>` : ""}<Polygon><outerBoundaryIs><LinearRing><coordinates>${p.coords.concat([p.coords[0]]).map((c) => c[1] + "," + c[0] + ",0").join(" ")}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>\n`));
  return k + "</Document></kml>\n";
};
TK.geo.square = (lat, lon, sizeM) => { const P = TK.geo.proj(lat, lon); const h = sizeM / 2; return [P.ll(-h, -h), P.ll(h, -h), P.ll(h, h), P.ll(-h, h)]; };
TK.geo.sector = (lat, lon, az, bw, rKm, n) => { const pts = [[lat, lon]]; const N = n || 12; for (let i = 0; i <= N; i++) { const a = ((az - bw / 2 + (bw * i) / N) * Math.PI) / 180; pts.push([lat + (rKm / 110.574) * Math.cos(a), lon + (rKm / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.sin(a)]); } return pts; };
/* RSRP colour ramp by user thresholds [good, fair, weak] */
TK.geo.rampColor = (v, th) => (!Number.isFinite(v) ? "var(--muted)" : v >= th[0] ? "var(--green)" : v >= th[1] ? "var(--teal)" : v >= th[2] ? "var(--amber)" : "var(--red)");
TK.geo.rampHex = (v, th) => (!Number.isFinite(v) ? "#8A94A3" : v >= th[0] ? "#0B7F4B" : v >= th[1] ? "#078691" : v >= th[2] ? "#B0890A" : "#C8322C");
/* sample sites around a centre */
TK.geo.sampleSites = (lat0, lon0, n, seed) => {
  const r = TK.rng(seed || 3); const sites = []; const P = TK.geo.proj(lat0, lon0);
  const side = Math.ceil(Math.sqrt(n));
  for (let k = 0; k < n; k++) {
    const i = k % side, j = Math.floor(k / side);
    const [la, lo] = P.ll((i - side / 2) * 1500 + (j % 2) * 750 + r.norm(0, 220), (j - side / 2) * 1300 + r.norm(0, 220));
    sites.push({ id: "S" + String(101 + k), lat: Math.round(la * 1e6) / 1e6, lon: Math.round(lo * 1e6) / 1e6, h: r.int(24, 42) });
  }
  return sites;
};
