/* RAN helpers shared by the performance tools: KPI formula sheets with per-vendor and per-release variants,
   ratio KPIs split into numerator and denominator so cells, sites and clusters aggregate as ratios of sums,
   cell metadata from the PM files and the hierarchy, local-day bucketing, and sample PM writers. */
TK.ran = {};

/* formula -> expression tree; ratio parts when the top level is N/D (or k*N/D, N/D*k) with a non-constant D */
TK.ran.tree = (src) => { const c = TK.expr.compile(src); const st = []; for (const t of c.rpn) { if (t.num !== undefined) st.push({ k: t.num }); else if (t.id) st.push({ id: t.id }); else { const b = st.pop(), a = st.pop(); st.push({ op: t.op, a, b }); } } return { root: st.pop(), ids: c.ids }; };
TK.ran.ev = (n, v) => { if (!n) return NaN; if (n.k !== undefined) return n.k; if (n.id) return v[n.id] === undefined ? NaN : v[n.id]; const a = TK.ran.ev(n.a, v), b = TK.ran.ev(n.b, v); return n.op === "+" ? a + b : n.op === "-" ? a - b : n.op === "*" ? a * b : b === 0 ? NaN : a / b; };
TK.ran.isConst = (n) => !!n && (n.k !== undefined || (!!n.op && TK.ran.isConst(n.a) && TK.ran.isConst(n.b)));
TK.ran.parts = (root) => {
  if (!root || !root.op) return null;
  if (root.op === "/" && !TK.ran.isConst(root.b)) return { n: root.a, d: root.b, k: 1 };
  if (root.op === "*") {
    if (TK.ran.isConst(root.a) && root.b.op === "/" && !TK.ran.isConst(root.b.b)) return { n: root.b.a, d: root.b.b, k: TK.ran.ev(root.a, {}) };
    if (TK.ran.isConst(root.b) && root.a.op === "/" && !TK.ran.isConst(root.a.b)) return { n: root.a.a, d: root.a.b, k: TK.ran.ev(root.b, {}) };
  }
  return null;
};

/* formula sheet: KPI | Vendor | Release | Formula (or Numerator, Denominator) | Unit | Better | Target | Rank | Group */
TK.ran.sheet = function (tb) {
  const ki = tb.idx([/^(kpi|name|indicator|kpi[ _]?name)$/i, /kpi/i]), fi = tb.idx([/^(formula|expression|definition)$/i, /formula/i]);
  const ni = tb.idx([/^numerator$/i]), di = tb.idx([/^denominator$/i]), vi = tb.idx([/^(vendor|oss|supplier)$/i]), ri = tb.idx([/^(release|sw|software|version|load)$/i]);
  const ui = tb.idx([/^unit$/i]), bi = tb.idx([/^(better|direction|good)$/i]), ti = tb.idx([/^(target|threshold|objective)$/i]), rk = tb.idx([/^(rank|ranking|rank[ _]?by|primary)$/i]), gi = tb.idx([/^(group|family|domain|area)$/i]);
  const out = [];
  tb.rows.forEach((r, k) => {
    const kpi = String(r[ki] || "").trim(); if (!kpi) return;
    let f = fi >= 0 ? String(r[fi] || "").trim() : ""; if (!f && ni >= 0 && di >= 0 && r[ni]) f = `100*(${r[ni]})/(${r[di]})`;
    if (!f) return;
    let tr; try { tr = TK.ran.tree(f); } catch (e) { out.push({ kpi, formula: f, error: e.message, row: k + 2 }); return; }
    out.push({ kpi, vendor: vi >= 0 ? String(r[vi] || "").trim() : "", release: ri >= 0 ? String(r[ri] || "").trim() : "", formula: f, tree: tr, parts: TK.ran.parts(tr.root), ids: tr.ids, unit: ui >= 0 ? String(r[ui] || "").trim() : "", better: bi >= 0 && /low|down|min|less/i.test(String(r[bi])) ? "lower" : "higher", target: ti >= 0 ? TK.num(r[ti]) : NaN, rank: rk >= 0 && /^(y|yes|true|1|x|primary)/i.test(String(r[rk]).trim()), group: gi >= 0 ? String(r[gi] || "") : "", row: k + 2 });
  });
  return out;
};
/* the variant of a KPI for one cell: exact vendor and release, then vendor, then any; counters must exist */
TK.ran.pick = (variants, vendor, release, has) => {
  const ok = (v) => v.ids.every((id) => has(id));
  const score = (v) => (v.vendor && vendor && v.vendor.toLowerCase() === String(vendor).toLowerCase() ? 2 : v.vendor ? -10 : 0) + (v.release && release && v.release === release ? 1 : v.release ? -10 : 0);
  const cands = variants.filter((v) => !v.error).map((v) => ({ v, s: score(v) })).filter((x) => x.s >= 0).sort((a, b) => b.s - a.s);
  const good = cands.find((x) => ok(x.v)); if (good) return { v: good.v, complete: true };
  const best = cands[0] || { v: variants.find((v) => !v.error) }; return { v: best.v, complete: false, missing: best.v ? best.v.ids.filter((id) => !has(id)) : [] };
};

/* the dominant zone offset in the files just read (minutes), for local days */
TK.ran.zone = () => { const o = TK.time.stats.offsets; const k = Object.keys(o).sort((a, b) => o[b] - o[a])[0]; return k !== undefined ? Number(k) : TK.time.defaultOffset; };
TK.ran.day = (t, off) => Math.floor((t + off * 60000) / 86400000) * 86400000 - off * 60000;   // start of the local day, as UTC ms

/* load PM per file with the vendor and release each object came from: {rows, cells: Map(obj -> {vendor, release, file})} */
TK.ran.loadPm = async function (ctx, files) {
  const rows = [], cells = new Map(), perFile = [];
  for (const f of files) {
    let p; try { p = await f.pm(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
    const vendor = (p.meta && p.meta.vendor) || ""; const els = (p.meta && p.meta.elements) || [];
    let n = 0, noT = 0;
    for (const r of p.rows) {
      if (!Number.isFinite(r.t)) { noT++; continue; }
      const ldn = String(r.obj); const obj = TK.pm.shortObj(ldn);
      if (!cells.has(obj)) { const el = els.find((e) => e.dn && ldn.startsWith(e.dn)); cells.set(obj, { obj, vendor, release: el ? el.sw : "", file: f.name, ldn }); }
      rows.push({ t: r.t, obj, counter: r.counter, value: r.value, dur: r.dur }); n++;
    }
    perFile.push({ name: f.name, format: p.meta && p.meta.format ? p.meta.format : "table", rows: n, noTime: noT, vendor });
  }
  // a file without a stated granularity takes it from the spacing of its own timestamps
  for (const [obj, rs] of TK.groupBy(rows.filter((r) => !r.dur), (r) => r.obj)) {
    const ts = TK.uniq(rs.map((r) => r.t)).sort((a, b) => a - b); const d = []; for (let i = 1; i < ts.length; i++) d.push((ts[i] - ts[i - 1]) / 1000);
    const m = TK.median(d); const step = Number.isFinite(m) && m > 0 ? [300, 900, 1800, 3600, 86400].reduce((b, x) => (Math.abs(x - m) < Math.abs(b - m) ? x : b), 900) : 900; rs.forEach((r) => (r.dur = step));
  }
  const seen = new Set(), clean = []; let dup = 0; for (const r of rows) { const k = r.obj + "|" + r.t + "|" + r.counter; if (seen.has(k)) { dup++; continue; } seen.add(k); clean.push(r); }
  const times = TK.uniq(clean.map((r) => r.t)).sort((a, b) => a - b);
  return { rows: clean, cells, perFile, dup, counters: TK.uniq(clean.map((r) => r.counter)), from: times[0], to: times[times.length - 1], gaps: TK.ran.gaps(clean) };
};
/* missing intervals per object, each on its own granularity: {list:[{obj, from, to, missing, step}], total} */
TK.ran.gaps = (rows) => {
  const list = []; let total = 0;
  for (const [obj, rs] of TK.groupBy(rows, (r) => r.obj)) {
    const step = TK.median(rs.map((r) => r.dur)) || 900; const ts = TK.uniq(rs.map((r) => r.t)).sort((a, b) => a - b);
    for (let i = 1; i < ts.length; i++) { const miss = Math.round((ts[i] - ts[i - 1]) / (step * 1000)) - 1; if (miss > 0) { total += miss; list.push({ obj, from: ts[i - 1] + step * 1000, to: ts[i] - step * 1000, missing: miss, step }); } }
  }
  return { list, total };
};

/* per cell, per bucket, per KPI: numerator and denominator summed over complete intervals only.
   kpis: [{name, variants}], meta(obj) -> {vendor, release}; bucket(t) -> key. Returns Map(obj -> {kpi: {var, complete, missing, b: Map(key -> {n, d, v, iv, skip})}}) */
TK.ran.compute = function (rows, kpis, meta, bucket) {
  const byObj = TK.groupBy(rows.filter((r) => Number.isFinite(r.value)), (r) => r.obj); const out = new Map();
  for (const [obj, rs] of byObj) {
    const have = new Set(rs.map((r) => r.counter)); const m = meta(obj) || {};
    const byT = new Map(); for (const r of rs) { let e = byT.get(r.t); if (!e) byT.set(r.t, (e = {})); e[r.counter] = (e[r.counter] || 0) + r.value; }
    const res = {};
    for (const k of kpis) {
      const pk = TK.ran.pick(k.variants, m.vendor, m.release, (id) => have.has(id)); const v = pk.v; if (!v) continue;
      const B = new Map();
      for (const [t, c] of byT) {
        const key = bucket(t); let a = B.get(key); if (!a) B.set(key, (a = { n: 0, d: 0, v: 0, iv: 0, skip: 0 }));
        if (!v.ids.every((id) => c[id] !== undefined)) { a.skip++; continue; }
        if (v.parts) { const n = TK.ran.ev(v.parts.n, c), d = TK.ran.ev(v.parts.d, c); if (Number.isFinite(n) && Number.isFinite(d)) { a.n += n; a.d += d; a.iv++; } else a.skip++; }
        else { const x = TK.ran.ev(v.tree.root, c); if (Number.isFinite(x)) { a.v += k.db ? Math.pow(10, x / 10) : x; a.iv++; } else a.skip++; }
      }
      for (const a of B.values()) a.val = TK.ran.val(a, v, k);
      res[k.name] = { var: v, complete: pk.complete, missing: pk.missing || [], b: B };
    }
    out.set(obj, res);
  }
  return out;
};
/* aggregate several cells' buckets into one: numerators and denominators summed (ratio of sums), or values summed */
TK.ran.agg = (entries) => { let n = 0, d = 0, v = 0, iv = 0; for (const e of entries) { if (!e || !e.iv) continue; iv += e.iv; n += e.n; d += e.d; v += e.v; } return { n, d, v, iv }; };
/* value of an aggregate: ratio of sums; a level in dB or dBm is the mean in linear power; any other value is a sum */
TK.ran.val = (a, variant, k) => (!a ? NaN : variant && variant.parts ? (a.d > 0 ? (variant.parts.k * a.n) / a.d : NaN) : !a.iv ? NaN : k && k.db ? 10 * Math.log10(a.v / a.iv) : a.v);

/* cell -> site, sector, cluster, vendor, release from a hierarchy export */
TK.ran.hierarchy = async function (files) {
  const map = new Map();
  for (const f of files || []) {
    const tb = await f.table();
    const ci = tb.idx([/^(cell|cell[ _]?(id|name)|cellname|eutrancell|nrcell|object)$/i, /cell/i]); if (ci < 0) continue;
    const si = tb.idx([/^(site|site[ _]?(id|name)|enodeb|gnodeb|node|bts)$/i, /site/i]), sec = tb.idx([/^(sector|sector[ _]?id)$/i]), cl = tb.idx([/^(cluster|area|region|zone|district)$/i]), vi = tb.idx([/^(vendor|oss)$/i]), ri = tb.idx([/^(release|sw|software)$/i]), ti = tb.idx([/^(tech|technology|rat)$/i]);
    tb.rows.forEach((r) => { const c = String(r[ci] || "").trim(); if (c) map.set(c, { cell: c, site: si >= 0 ? String(r[si]).trim() : "", sector: sec >= 0 ? String(r[sec]).trim() : "", cluster: cl >= 0 ? String(r[cl]).trim() : "", vendor: vi >= 0 ? String(r[vi]).trim() : "", release: ri >= 0 ? String(r[ri]).trim() : "", tech: ti >= 0 ? String(r[ti]).trim() : "" }); });
  }
  return map;
};

/* sample writers: 3GPP TS 32.435 measCollecFile per interval, and a wide CSV */
TK.ran.xml = function (o) {
  // o: {t (interval start ms), gran (s), tz (min), vendor, elements:[{dn, sw, cells:[{ldn, vals:{counter: v}}]}], counters, infoId}
  const iso = (ms) => { const z = o.tz === undefined ? 120 : o.tz; const d = new Date(ms + z * 60000), p = (n) => String(n).padStart(2, "0"); return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())}T${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}${z >= 0 ? "+" : "-"}${p(Math.floor(Math.abs(z) / 60))}:${p(Math.abs(z) % 60)}`; };
  let x = `<?xml version="1.0" encoding="UTF-8"?>\n<measCollecFile xmlns="http://www.3gpp.org/ftp/specs/archive/32_series/32.435#measCollec">\n<fileHeader fileFormatVersion="32.435 V10.0" vendorName="${o.vendor}"><fileSender elementType="${o.elementType || "eNodeB"}"/><measCollec beginTime="${iso(o.t)}"/></fileHeader>\n<measData>\n`;
  for (const el of o.elements) {
    x += `<managedElement localDn="${el.dn}" swVersion="${el.sw || ""}"/>\n<measInfo measInfoId="${o.infoId || "CellGroup"}"><job jobId="1"/><granPeriod duration="PT${o.gran}S" endTime="${iso(o.t + o.gran * 1000)}"/><repPeriod duration="PT${o.gran}S"/>\n<measTypes>${(el.counters || o.counters).join(" ")}</measTypes>\n`;
    for (const c of el.cells) x += `<measValue measObjLdn="${c.ldn}"><measResults>${(el.counters || o.counters).map((k) => (Number.isFinite(c.vals[k]) ? String(Math.round(c.vals[k] * 100) / 100) : "NIL")).join(" ")}</measResults><suspect>false</suspect></measValue>\n`;
    x += `</measInfo>\n`;
  }
  return x + `</measData>\n<fileFooter><measCollec endTime="${iso(o.t + o.gran * 1000)}"/></fileFooter>\n</measCollecFile>\n`;
};
TK.ran.xmlName = (t, gran, tz, sender) => { const z = tz === undefined ? 120 : tz; const d = new Date(t + z * 60000), e = new Date(t + gran * 1000 + z * 60000), p = (n) => String(n).padStart(2, "0"); const off = `${z >= 0 ? "+" : "-"}${p(Math.floor(Math.abs(z) / 60))}${p(Math.abs(z) % 60)}`; return `A${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}.${p(d.getUTCHours())}${p(d.getUTCMinutes())}${off}-${p(e.getUTCHours())}${p(e.getUTCMinutes())}${off}_${sender}.xml`; };
TK.ran.rnd = (seed) => { let s = seed || 1; return () => (s = (s * 9301 + 49297) % 233280) / 233280; };
TK.ran.diurnal = (hLocal) => 0.18 + 0.82 * Math.max(0, Math.sin(((hLocal - 5) / 19) * Math.PI)) ** 1.2;

/* ZIP and GZIP uploads unpacked into their files (nested archives too) */
TK.ran.expand = async function (ctx, files) {
  const out = [];
  for (const f of files || []) {
    const b = f.bytes;
    if (b.length > 2 && b[0] === 0x1f && b[1] === 0x8b) {
      try { const g = new TK.File(f.name.replace(/\.gz$/i, ""), new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()), f.sample); out.push(...(await TK.ran.expand(ctx, [g]))); }
      catch (e) { ctx.log(`${f.name}: could not be decompressed (${e.message})`, "e"); }
      continue;
    }
    if (f.kind !== "zip") { out.push(f); continue; }
    let es; try { es = TK.zip.read(f.bytes); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
    let n = 0; const inner = [];
    for (const en of es) { if (en.dir) continue; try { inner.push(new TK.File(en.name.split("/").pop(), await en.bytes(), f.sample)); n++; } catch (e) { ctx.log(`${f.name} › ${en.name}: ${e.message}`, "e"); } }
    ctx.log(`${f.name}: ZIP, ${n} file(s) unpacked`);
    out.push(...(await TK.ran.expand(ctx, inner)));
  }
  return out;
};

/* great-circle distance (km), initial bearing (degrees from north) and the smallest angle between two bearings */
TK.ran.dist = (la1, lo1, la2, lo2) => { const r = Math.PI / 180, dla = (la2 - la1) * r, dlo = (lo2 - lo1) * r; const a = Math.sin(dla / 2) ** 2 + Math.cos(la1 * r) * Math.cos(la2 * r) * Math.sin(dlo / 2) ** 2; return 2 * 6371.0088 * Math.asin(Math.min(1, Math.sqrt(a))); };
TK.ran.bearing = (la1, lo1, la2, lo2) => { const r = Math.PI / 180; const y = Math.sin((lo2 - lo1) * r) * Math.cos(la2 * r), x = Math.cos(la1 * r) * Math.sin(la2 * r) - Math.sin(la1 * r) * Math.cos(la2 * r) * Math.cos((lo2 - lo1) * r); return (Math.atan2(y, x) / r + 360) % 360; };
TK.ran.angle = (a, b) => { const d = Math.abs((((a - b) % 360) + 360) % 360); return d > 180 ? 360 - d : d; };
/* one cell identity across vendors and files: the last name=value part, without spaces, upper case */
TK.ran.cid = (s) => { const t = String(s == null ? "" : s).trim(); const last = t.split(/[,/]/).pop(); const i = last.indexOf("="); return (i >= 0 ? last.slice(i + 1) : last).replace(/\s+/g, "").toUpperCase(); };

/* @engines: ran */
/* OP-09 VoLTE End-to-End */
(function () {
  const Q = 900000, H = 3600000, DAY = 86400000;
  const DOM = { radio: { n: "Radio", c: "var(--navy)" }, ims: { n: "IMS", c: "var(--purple)" }, core: { n: "Packet core", c: "var(--amber)" }, phone: { n: "Phones", c: "var(--blue)" }, none: { n: "Unclassified", c: "var(--muted)" } };
  const ORDER = ["radio", "ims", "core", "phone", "none"];

  /* ---------- sample: one week, 48 LTE and 12 NR cells, MME and AMF records, IMS statistics; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(909), tz = 120, d0 = Date.UTC(2026, 9, 3) - tz * 60000, NQ = 7 * 96;
    const st = (x) => { const f = Math.floor(x); return f + (rnd() < x - f ? 1 : 0); };
    const cells = [];
    for (let s = 301; s <= 316; s++) for (let k = 1; k <= 3; k++) cells.push({ c: `L${s}${k}`, site: s, tech: "LTE", ran: `eNB${s}`, core: s <= 308 ? "mme01" : "mme02", tr: s <= 306 ? "agg01" : s <= 311 ? "agg02" : "agg03", w: 0.7 + (((s * 3 + k) * 37) % 60) / 100 });
    for (let s = 301; s <= 304; s++) for (let k = 1; k <= 3; k++) cells.push({ c: `N${s}${k}`, site: s, tech: "NR", ran: `gNB${s}`, core: "amf01", tr: "agg01", w: 0.35 + (((s + k) * 29) % 40) / 100 });
    const EDGE = { L3051: 0.016, L3052: 0.019, L3053: 0.013, L3062: 0.015, L3063: 0.012, L3101: 0.018, L3102: 0.014, L3111: 0.017, L3113: 0.012, L3152: 0.015, N3022: 0.016, N3031: 0.013 };
    const HO = { L3081: 0.006, L3082: 0.0055 }, CONG = "L3131";
    const T5 = [[Date.UTC(2026, 9, 5, 14, 10), Date.UTC(2026, 9, 5, 14, 40)], [Date.UTC(2026, 9, 7, 9, 5), Date.UTC(2026, 9, 7, 9, 30)]].map(([a, b]) => [a - tz * 60000, b - tz * 60000]);
    const PGW = [Date.UTC(2026, 9, 8, 20, 0) - tz * 60000, Date.UTC(2026, 9, 8, 20, 30) - tz * 60000];
    // subscribers: masked on read; the type allocation code of the phone is kept
    const TACS = [["35123456", 0.3], ["35987654", 0.25], ["35670012", 0.18], ["35411234", 0.13], ["86990011", 0.08], ["86123456", 0.06]];
    const subs = Array.from({ length: 4000 }, (_, i) => { let r = rnd(), tac = TACS[TACS.length - 1][0]; for (const [t, p] of TACS) { if (r < p) { tac = t; break; } r -= p; } return { imsi: `00101${String(4000000000 + i * 104729).slice(-10)}`, imei: `${tac}${String(100000 + ((i * 7919) % 899999)).slice(-6)}${i % 10}`, tac, sc: i % 2 ? "scscf02" : "scscf01", pc: i % 3 ? "pcscf01" : "pcscf02" }; });
    const pools = { sc2: subs.filter((s) => s.sc === "scscf02"), pc1: subs.filter((s) => s.pc === "pcscf01"), tac: subs.filter((s) => s.tac === "86123456"), other: subs.filter((s) => s.tac !== "86123456") };
    const pick = (k) => { const a = pools[k] || subs; return a[Math.floor(rnd() * a.length)]; };
    const load = (h) => 0.1 + 0.85 * Math.exp(-(((h - 18.5) / 3.6) ** 2)) + 0.38 * Math.exp(-(((h - 11) / 2.6) ** 2));
    const p2 = (n) => String(n).padStart(2, "0"), iso = (t) => { const d = new Date(t + tz * 60000); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}+02:00`; };
    const lt = (t) => { const d = new Date(t + tz * 60000); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
    const pm = ["time,cell,qci1_erab_rel_total,qci1_erab_rel_abnormal,vonr_5qi1_rel_total,vonr_5qi1_rel_abnormal"];
    const rec = ["event_time,imsi,imei,cell,core_node,release_cause,initiator,sip_code,ims_node"];
    const imsDrops = new Map(); const kq = (t, n) => t + "|" + n;
    for (let q = 0; q < NQ; q++) {
      const t = d0 + q * Q, hl = new Date(t + tz * 60000).getUTCHours() + new Date(t + tz * 60000).getUTCMinutes() / 60, wd = new Date(t + tz * 60000).getUTCDay(), we = wd === 0 || wd === 6 ? 0.8 : 1;
      const busy = hl >= 18 && hl < 22;
      for (const c of cells) {
        const rel = st(30 * load(hl) * c.w * we * (0.9 + 0.2 * rnd()));
        const ev = [];   // [domain-ish kind, sub, initiator, sip, ims node, subscriber filter]
        const lte = c.tech === "LTE", P = lte ? "S1AP" : "NGAP";
        const nRad = st(rel * ((EDGE[c.c] || (lte ? 0.0026 : 0.0021)) * (0.85 + 0.3 * rnd())));
        for (let i = 0; i < nRad; i++) ev.push([`${P} radioNetwork:${rnd() < 0.86 ? "radio-connection-with-ue-lost" : "failure-in-radio-interface-procedure"}`, c.ran, "", ""]);
        if (HO[c.c]) for (let i = 0, n = st(rel * HO[c.c]); i < n; i++) ev.push([`${P} radioNetwork:tx2relocoverall-expiry`, c.ran, "", ""]);
        if (c.c === CONG && busy) for (let i = 0, n = st(rel * 0.012); i < n; i++) ev.push([`${P} radioNetwork:radio-resources-not-available`, c.ran, "", ""]);
        // IMS: one S-CSCF times out at the busy hour; a P-CSCF loses a few mid-call transactions all week
        for (let i = 0, n = st(rel * 0.5 * (busy ? 0.0105 : 0.00022)); i < n; i++) ev.push([`${P} nas:normal-release`, "scscf02", "504", "scscf02", "sc2"]);
        for (let i = 0, n = st(rel * 0.67 * 0.00026); i < n; i++) ev.push([`${P} nas:normal-release`, "pcscf01", "408", "pcscf01", "pc1"]);
        // packet core: transport on one aggregation, a gateway out of resources for half an hour, control overload on one MME
        if (c.tr === "agg03" && T5.some(([a, b]) => t + Q > a && t < b)) for (let i = 0, n = st(rel * 0.3); i < n; i++) ev.push([`${P} transport:transport-resource-unavailable`, c.ran, "", ""]);
        if (lte && t + Q > PGW[0] && t < PGW[1]) for (let i = 0, n = st(rel * 0.1); i < n; i++) ev.push(["GTPv2 cause #73", "pgw01", "", ""]);
        if (c.core === "mme02") for (let i = 0, n = st(rel * 0.0004); i < n; i++) ev.push([`${P} misc:control-processing-overload`, "mme02", "", ""]);
        // phones: one model answers mid-call re-INVITEs with 488
        for (let i = 0, n = st(rel * 0.06 * 0.011); i < n; i++) ev.push([`${P} nas:normal-release`, "UE", "488", "", "tac"]);
        for (let i = 0, n = st(rel * 0.00004); i < n; i++) ev.push([`${P} nas:normal-release`, "UE", rnd() < 0.5 ? "500" : "488", "", "other"]);
        // records with no cause, and normal releases that are not drops
        if (rnd() < 0.0008 * c.w) ev.push(["", "", "", "", null, true]);
        const normal = st(rel * 0.0015);
        const drops = ev.filter((e) => e[0] || e[5]).length;
        pm.push(lte ? `${lt(t)},${c.c},${rel},${drops},,` : `${lt(t)},${c.c},,,${rel},${drops}`);
        ev.concat(Array.from({ length: normal }, () => [`${P} radioNetwork:user-inactivity`, c.ran, "", ""])).forEach((e) => {
          if (e[0] !== `${P} radioNetwork:user-inactivity` && rnd() < 0.025) return;   // probe loss: a few drops never reach the records
          const s = pick(e[4]); const tt = t + Math.floor(rnd() * Q);
          if (e[3]) imsDrops.set(kq(t, e[3]), (imsDrops.get(kq(t, e[3])) || 0) + 1);
          rec.push(`${iso(tt)},${s.imsi},${s.imei},${c.c},${c.core},${e[0]},${e[1]},${e[2]},${e[3]}`);
        });
      }
    }
    // IMS element managers: SIP responses per node, method and code, every 15 minutes
    const sip = ["time,node,method,response_code,count"];
    for (let q = 0; q < NQ; q++) {
      const t = d0 + q * Q, hl = new Date(t + tz * 60000).getUTCHours() + new Date(t + tz * 60000).getUTCMinutes() / 60, busy = hl >= 18 && hl < 22, calls = 30 * load(hl) * 52;
      for (const n of ["pcscf01", "pcscf02", "scscf01", "scscf02", "tas01"]) {
        const sh = n === "pcscf01" ? 0.67 : n === "pcscf02" ? 0.33 : n === "tas01" ? 1 : 0.5;
        sip.push(`${lt(t)},${n},INVITE,200,${st(calls * sh * 1.02)}`, `${lt(t)},${n},BYE,200,${st(calls * sh)}`, `${lt(t)},${n},UPDATE,200,${st(calls * sh * 0.6)}`);
        const d = imsDrops.get(kq(t, n)) || 0;
        if (n === "scscf02") { const e = st(d * 1.5 + (busy ? 2.5 : 0.2) * rnd()); if (e) sip.push(`${lt(t)},${n},UPDATE,504,${e}`); }
        if (n === "pcscf01") { const e = st(d * 1.3 + 0.15 * rnd()); if (e) sip.push(`${lt(t)},${n},BYE,408,${e}`); }
        if (rnd() < 0.05) sip.push(`${lt(t)},${n},INVITE,503,${1 + st(rnd())}`);
      }
    }
    const map = ["cell,site,technology,ran_node,core_node,transport_node"].concat(cells.map((c) => `${c.c},${c.site},${c.tech},${c.ran},${c.core},${c.tr}`)).join("\n");
    return { pm: [{ name: "voice_kpis_qci1_5qi1_15min_week41.csv", data: pm.join("\n") }], rel: [{ name: "mme_amf_voice_release_records_week41.csv", data: rec.join("\n") }], sip: [{ name: "ims_sip_responses_per_node_15min_week41.csv", data: sip.join("\n") }], map: [{ name: "cell_to_node_inventory.csv", data: map }] };
  }

  /* ---------- causes: groups from 3GPP TS 36.413 §9.2.1.3 (S1AP) and TS 38.413 §9.3.1.2 (NGAP) ---------- */
  const NORMAL = /user-?inactivity|normal-?release|successful-?handover|handover-?triggered|fallback-?triggered|cs-?fallback|inter-?rat-?redirection|redirection|load-?balancing|detach/;
  const kindOf = (node) => { const s = String(node || "").toLowerCase(); if (!s) return ""; if (/^(ue|device|handset|phone|terminal|mobile|subscriber)$/.test(s)) return "ue"; if (/cscf|tas\b|tas\d|^tas|mrf|sbc|ibcf|bgcf|mgcf|ims|atcf|atgw/.test(s)) return "ims"; if (/mme|amf|sgw|pgw|smf|upf|pcrf|pcf|ggsn|sgsn|hss|udm|epc|core/.test(s)) return "core"; if (/enb|gnb|enodeb|gnodeb|nodeb|bts|ran|cell/.test(s)) return "ran"; return ""; };
  const SIPERR = new Set([408, 480, 481, 488, 500, 502, 503, 504, 580]);
  function parseCause(txt) {
    const raw = String(txt || "").trim(), s = raw.toLowerCase().replace(/[_\s]+/g, "-").replace(/\(\d+\)/g, "");
    if (!s) return { raw, empty: true };
    const proto = /s1ap/.test(s) ? "S1AP" : /ngap/.test(s) ? "NGAP" : /gtp/.test(s) ? "GTPv2" : /diameter|\bgx\b|\brx\b/.test(s) ? "Diameter" : /emm|esm|5gmm|5gsm/.test(s) ? "NAS" : "";
    const group = /radio-?network|radionetwork/.test(s) ? "radioNetwork" : /(^|[^a-z])transport([^a-z]|$)/.test(s) ? "transport" : /(^|[^a-z])nas([^a-z]|$)/.test(s) ? "nas" : /(^|[^a-z])protocol([^a-z]|$)/.test(s) ? "protocol" : /(^|[^a-z])misc([^a-z]|$)/.test(s) ? "misc" : "";
    const value = (s.split(/[:/]/).pop() || "").replace(/^-+|-+$/g, "");
    const num = /#\s*(\d+)|cause[^0-9]*(\d+)\s*$/.exec(raw); const code = num ? Number(num[1] || num[2]) : NaN;
    return { raw, proto, group, value, code, normal: NORMAL.test(s) };
  }
  const radioFamily = (v) => (/lost|radio-?interface|rlf|radio-?link/.test(v) ? "radio link lost" : /reloc|handover|ho-|tx2|txn|tngreloc|ts1reloc/.test(v) ? "handover failure" : /resource|pre-?emption|load|congest|admission/.test(v) ? "congestion" : /cell-?not-?available|outage/.test(v) ? "cell outage" : "other radio");
  const LIKELY = { "radio link lost": "coverage or interference", "handover failure": "neighbours or handover settings", congestion: "capacity at the busy hour", "cell outage": "cell availability", "other radio": "radio, see causes" };

  /* one domain per drop: the lowest layer with an abnormal cause wins: radio, packet core, IMS, then the phone */
  function classify(r) {
    const c = r.c, ik = kindOf(r.init), sipErr = SIPERR.has(r.sip), imsN = r.imsNode || (ik === "ims" ? r.init : "");
    if (c.group === "radioNetwork" && !c.normal) return { d: "radio", sub: radioFamily(c.value), node: r.cell, ev: `${c.proto || "cause"} radio network: ${c.value}` };
    if (c.group === "misc" && ik === "ran") return { d: "radio", sub: "RAN node", node: r.cell, ev: `${c.proto || "cause"} misc from ${r.init}: ${c.value}` };
    if (c.proto === "GTPv2" && Number.isFinite(c.code) && c.code >= 64) { const L = TK.std.lookup("GTPv2", c.code); return { d: "core", sub: "gateway", node: r.init && kindOf(r.init) === "core" ? r.init : r.node || "core", ev: `GTPv2 cause #${c.code} ${L.name}` }; }
    if (c.proto === "Diameter" && Number.isFinite(c.code) && c.code >= 3000) { const L = TK.std.lookup("Diameter", c.code); return { d: "core", sub: "policy", node: r.init || r.node || "core", ev: `Diameter ${c.code} ${L.name}` }; }
    if (c.group === "transport") return { d: "core", sub: "transport", node: r.trNode || r.init || r.node, ev: `${c.proto || "cause"} transport: ${c.value}` };
    if ((c.group === "misc" || c.group === "protocol") && !c.normal) return { d: "core", sub: c.group, node: ik === "core" ? r.init : r.node, ev: `${c.proto || "cause"} ${c.group}: ${c.value}` };
    if (c.group === "nas" && !c.normal) return { d: "core", sub: "NAS", node: r.node, ev: `${c.proto || "cause"} NAS: ${c.value}` };
    if (sipErr && (imsN || (ik !== "ue" && r.imsNode))) { const L = TK.std.lookup("SIP", r.sip); return { d: "ims", sub: `SIP ${r.sip}`, node: imsN, ev: `SIP ${r.sip} ${L.name} from ${imsN}, bearer then released${c.value ? ` (${c.value})` : ""}` }; }
    if ((sipErr && ik === "ue") || (ik === "ue" && !c.normal)) { const L = r.sip ? TK.std.lookup("SIP", r.sip) : null; return { d: "phone", sub: r.sip ? `SIP ${r.sip}` : "phone", node: r.tac || "unknown type", ev: `${r.sip ? `SIP ${r.sip} ${L.name}` : "error"} sent by the phone` }; }
    if (c.normal && !sipErr) return { d: "normal", ev: `${c.value}: a normal release` };
    if (c.empty && !r.sip) return { d: "none", sub: "no cause", node: r.cell, ev: "no release cause or SIP code in the record" };
    return { d: "none", sub: "not mapped", node: r.cell, ev: `cause not mapped to a domain: ${c.raw}${r.sip ? `, SIP ${r.sip}` : ""}` };
  }

  /* formulas: "100*drops/releases; …" one per technology; each cell takes the first whose counters it has */
  const stripK = (n) => (!n || !n.op ? n : n.op === "*" && TK.ran.isConst(n.a) ? stripK(n.b) : n.op === "*" && TK.ran.isConst(n.b) ? stripK(n.a) : n);
  const idsOf = (n, out) => { out = out || []; if (!n) return out; if (n.id && !out.includes(n.id)) out.push(n.id); idsOf(n.a, out); idsOf(n.b, out); return out; };

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; TK.mask.reset();
    if (!(F.pm || []).length && !(F.rel || []).length) ctx.fail("Cell voice KPIs or core release records are needed.", [{ what: "Cell voice KPIs", how: "RAN OSS PM export (ENM, U2020/MAE, NetAct, UME): QCI 1 and 5QI 1 release counters per cell, 15-min, one week." }, { what: "Bearer release causes", how: "MME or AMF element manager, or probe xDRs: one row per dropped voice call with time, cell, cause and initiator; identities may stay in, they are masked on read." }]);
    ctx.step(0, "run");
    // radio PM
    const pmFiles = await TK.ran.expand(ctx, F.pm || []); const ds = pmFiles.length ? await TK.ran.loadPm(ctx, pmFiles) : { rows: [], cells: new Map(), counters: [], gaps: { total: 0 }, perFile: [] };
    let forms = String(o.f || "").split(/;|\n/).map((x) => x.trim()).filter(Boolean);
    if (!forms.length && ds.counters.length) {   // no formula: pair an abnormal voice counter with its total
      const ab = ds.counters.filter((c) => /abn|drop|lost/i.test(c) && /qci.?1|5qi.?1|voice|volte|vonr/i.test(c));
      ab.forEach((a) => { const pre = a.replace(/(abn\w*|drop\w*|lost\w*)$/i, ""); const d = ds.counters.find((c) => c !== a && c.startsWith(pre) && /total|all|rel|att/i.test(c) && !/abn|drop|lost/i.test(c)); if (d) forms.push(`100*${a}/${d}`); });
      if (forms.length) ctx.log(`voice drop formula from the counter names: ${forms.join("; ")}`, "w");
    }
    const vars = []; for (const f of forms) { try { const tr = TK.ran.tree(f), p = TK.ran.parts(tr.root); if (!p) { ctx.log(`"${f}": not a ratio of counters, left out`, "w"); continue; } const n = stripK(p.n), d = stripK(p.d); vars.push({ formula: f, n, d, ids: idsOf(n).concat(idsOf(d)) }); } catch (e) { ctx.log(`"${f}": ${e.message}`, "w"); } }
    const pmQ = new Map(), pmCell = new Map(); let pmDrops = 0, pmRel = 0;
    if (ds.rows.length) {
      if (!vars.length) ctx.fail("No voice drop formula matches your counters.", [{ what: "Voice drop formula", how: `Name your QCI 1 / 5QI 1 counters in the formula field, e.g. 100*abnormal/total; counters found: ${ds.counters.slice(0, 8).join(", ")}${ds.counters.length > 8 ? "…" : ""}` }]);
      const by = new Map(); for (const r of ds.rows) { if (!Number.isFinite(r.value)) continue; const k = r.obj + "|" + r.t; let e = by.get(k); if (!e) by.set(k, (e = { obj: r.obj, t: r.t, c: {} })); e.c[r.counter] = (e.c[r.counter] || 0) + r.value; }
      for (const e of by.values()) {
        const v = vars.find((x) => x.ids.every((id) => e.c[id] !== undefined)); if (!v) continue;
        const dr = TK.ran.ev(v.n, e.c), rl = TK.ran.ev(v.d, e.c); if (!Number.isFinite(dr) || !Number.isFinite(rl)) continue;
        const cid = TK.ran.cid(e.obj), q = Math.floor(e.t / Q) * Q; let a = pmCell.get(cid); if (!a) pmCell.set(cid, (a = { cell: e.obj, drops: 0, rel: 0, f: v.formula })); a.drops += dr; a.rel += rl; pmDrops += dr; pmRel += rl;
        const kq = cid + "|" + q; pmQ.set(kq, (pmQ.get(kq) || 0) + dr);
      }
      if (!pmCell.size) ctx.fail("The voice drop formula found none of its counters in the PM.", [{ what: "Voice drop formula", how: `Counters in your files: ${ds.counters.slice(0, 10).join(", ")}` }]);
    }
    ctx.step(0, "ok", `${ds.rows.length ? `${TK.fmt(ds.rows.length)} PM values, ${pmCell.size} cells, ${TK.fmt(pmDrops, 0)} voice drops in ${TK.fmt(pmRel, 0)} calls` : "no radio PM"}${ds.gaps.total ? ` · ${ds.gaps.total} missing interval(s)` : ""}`);

    // step 1: core records, identities masked on read
    ctx.step(1, "run");
    const recs = []; let idCols = new Set(), noTime = 0;
    for (const f of await TK.ran.expand(ctx, F.rel || [])) {
      const tb = await f.table(); const Hd = tb.headers;
      const ti = tb.idx([/^(time|timestamp|event[ _]?time|release[ _]?time|end[ _]?time|start[ _]?time|date[ _]?time)$/i, /time|date/i]);
      const ci = tb.idx([/^(cell|cell[ _]?(id|name)|ecgi|ncgi|eci|nci|cgi|last[ _]?cell)$/i, /cell|cgi/i]);
      const ni = tb.idx([/^(core[ _]?node|mme|amf|mme[ _]?name|amf[ _]?name|node)$/i, /mme|amf/i]);
      const ki = tb.idx([/^(release[ _]?cause|cause|bearer[ _]?cause|s1ap[ _]?cause|ngap[ _]?cause|cause[ _]?(text|value))$/i, /cause/i]);
      const ii = tb.idx([/^(initiator|release[ _]?(initiator|direction|source)|initiated[ _]?by)$/i, /initiat|direction/i]);
      const si = tb.idx([/^(sip[ _]?(code|status|response|cause)|sip|response[ _]?code)$/i]);
      const mi = tb.idx([/^(ims[ _]?node|sip[ _]?(node|from|sender)|cscf)$/i, /ims[ _]?node|cscf/i]);
      const ei = Hd.findIndex((h) => /imei|pei/i.test(h));
      if (ti < 0 || ci < 0) { ctx.log(`${f.name}: needs a time and a cell column; found ${Hd.join(", ")}`, "e"); continue; }
      Hd.forEach((h) => { if (TK.mask.idColumn(h)) idCols.add(h); });
      for (const r of tb.rows) {
        const tac = ei >= 0 ? TK.mask.tacOf(r[ei]) : "";
        Hd.forEach((h, k) => { if (TK.mask.idColumn(h)) r[k] = TK.mask.value(r[k], TK.mask.typeOf(h)); });
        const t = TK.parseTime(r[ti]); if (!Number.isFinite(t)) { noTime++; continue; }
        recs.push({ t, cell: String(r[ci] || "").trim(), node: ni >= 0 ? String(r[ni] || "").trim() : "", c: parseCause(ki >= 0 ? r[ki] : ""), init: ii >= 0 ? String(r[ii] || "").trim() : "", sip: si >= 0 ? TK.num(r[si]) : NaN, imsNode: mi >= 0 ? String(r[mi] || "").trim() : "", tac, sub: Hd.map((h, k) => (/imsi|supi/i.test(h) ? r[k] : null)).filter(Boolean)[0] || "" });
      }
    }
    ctx.step(1, (F.rel || []).length ? "ok" : "skip", (F.rel || []).length ? `${TK.fmt(recs.length)} release record(s); ${TK.fmt(TK.mask.count)} identities masked in ${idCols.size} column(s)${noTime ? `; ${noTime} without a time skipped` : ""}; phone type codes kept` : "no core records: the split waits for them");

    // step 2: 15-minute alignment, PM against records per cell
    ctx.step(2, "run");
    const off = TK.ran.zone();
    const inv = new Map(); for (const f of F.map || []) { const tb = await f.table(); const ci = tb.idx([/^(cell|cell[ _]?(id|name))$/i, /cell/i]), gi = tb.idx([/^(ecgi|ncgi|cgi|eci|nci)$/i]), si = tb.idx([/^(site|site[ _]?(id|name))$/i]), ti = tb.idx([/^(tech|technology|rat)$/i]), ri = tb.idx([/^(ran[ _]?node|enodeb|gnodeb|enb|gnb|node[ _]?b)$/i]), ki = tb.idx([/^(core[ _]?node|mme|amf|mme[ _]?pool|amf[ _]?set)$/i]), xi = tb.idx([/^(transport[ _]?node|transport|aggregation|agg|router|backhaul)$/i, /transport|aggreg|backhaul/i]); if (ci < 0) continue; tb.rows.forEach((r) => { const v = { cell: String(r[ci]).trim(), site: si >= 0 ? String(r[si]).trim() : "", tech: ti >= 0 ? String(r[ti]).trim() : "", ran: ri >= 0 ? String(r[ri]).trim() : "", core: ki >= 0 ? String(r[ki]).trim() : "", tr: xi >= 0 ? String(r[xi]).trim() : "" }; inv.set(TK.ran.cid(v.cell), v); if (gi >= 0 && r[gi]) inv.set(TK.ran.cid(r[gi]), v); }); }
    recs.forEach((r) => { const v = inv.get(TK.ran.cid(r.cell)); if (v) { r.cellName = v.cell; r.trNode = v.tr; r.site = v.site; r.tech = v.tech; } else r.cellName = r.cell; r.q = Math.floor(r.t / Q) * Q; r.cid = TK.ran.cid(r.cellName); });
    const recQ = new Map(); recs.forEach((r) => { if (r.c.normal && !SIPERR.has(r.sip)) return; const k = r.cid + "|" + r.q; recQ.set(k, (recQ.get(k) || 0) + 1); });
    let covered = 0; for (const [k, v] of pmQ) covered += Math.min(v, recQ.get(k) || 0);
    const cov = pmDrops > 0 ? covered / pmDrops : NaN;
    ctx.step(2, recs.length && pmDrops ? (cov >= 0.9 ? "ok" : "warn") : "ok", recs.length && pmDrops ? `records and PM on the same 15-min intervals: the records explain ${TK.fmt(100 * cov, 1)} % of the drops counted in PM` : recs.length ? "records on 15-min intervals; no PM to check them against" : "PM on 15-min intervals");

    // step 3 and 4: joined and classed
    ctx.step(3, "run");
    const drops = []; let normal = 0; const imsNodes = new Set();
    for (const r of recs) { const k = classify(r); if (k.d === "normal") { normal++; continue; } r.k = k; drops.push(r); if (k.d === "ims") imsNodes.add(k.node); }
    ctx.step(3, recs.length ? "ok" : "skip", recs.length ? `${TK.fmt(drops.length)} drop(s) joined to ${TK.uniq(drops.map((d) => d.cid)).length} cells${inv.size ? `, ${TK.uniq(drops.map((d) => d.trNode).filter(Boolean)).length} transport nodes` : ""} and ${TK.uniq(drops.filter((d) => d.k.d !== "radio" && d.k.d !== "phone").map((d) => d.k.node)).length} core and IMS nodes; ${normal} normal release(s) left out` : "skipped: no core records");
    ctx.step(4, "run");
    const byD = {}; ORDER.forEach((d) => (byD[d] = drops.filter((x) => x.k.d === d)));
    const share = (d) => (drops.length ? byD[d].length / drops.length : 0);
    ctx.step(4, recs.length ? "ok" : "skip", recs.length ? ORDER.filter((d) => byD[d].length).map((d) => `${DOM[d].n} ${TK.fmt(100 * share(d), 0)} %`).join(" · ") : "radio only until the core causes are in");

    // step 5: ranked
    ctx.step(5, "run");
    const hourOf = (t) => new Date(t + off * 60000).getUTCHours();
    const peak4 = (hrs) => { const tot = TK.sum(hrs) || 1; let best = -1, at = 0; for (let i = 0; i < 24; i++) { const s = hrs[i] + hrs[(i + 1) % 24] + hrs[(i + 2) % 24] + hrs[(i + 3) % 24]; if (s > best) { best = s; at = i; } } return { share: best / tot, from: at, to: (at + 4) % 24 }; };
    const hist = (xs) => { const h = Array(24).fill(0); xs.forEach((x) => h[hourOf(x.t)]++); return h; };
    // radio: worst cells
    const cellsAll = new Map(); for (const [cid, a] of pmCell) cellsAll.set(cid, { cid, cell: (inv.get(cid) || {}).cell || a.cell, pmDrops: a.drops, rel: a.rel, rate: a.rel > 0 ? (100 * a.drops) / a.rel : NaN, radio: [], all: 0 });
    drops.forEach((d) => { let c = cellsAll.get(d.cid); if (!c) cellsAll.set(d.cid, (c = { cid: d.cid, cell: d.cellName, pmDrops: NaN, rel: NaN, rate: NaN, radio: [], all: 0 })); c.all++; if (d.k.d === "radio") c.radio.push(d); });
    let radioCells = Array.from(cellsAll.values()).map((c) => { const v = inv.get(c.cid) || {}; const fam = TK.groupBy(c.radio, (d) => d.k.sub); const top = Array.from(fam).sort((a, b) => b[1].length - a[1].length)[0]; const h = hist(c.radio); const pk = peak4(h); return Object.assign(c, { site: v.site || "", tech: v.tech || "", n: c.radio.length, fam: top ? top[0] : "", famShare: top && c.radio.length ? top[1].length / c.radio.length : 0, likely: top ? LIKELY[top[0]] || top[0] : "", causes: Array.from(TK.groupBy(c.radio, (d) => d.k.ev)).map(([k, v]) => [k, v.length]).sort((a, b) => b[1] - a[1]), hrs: h, pk }); });
    if (!recs.length) radioCells.forEach((c) => (c.n = c.pmDrops));
    radioCells = radioCells.filter((c) => c.n > 0).sort((a, b) => b.n - a.n);
    const radioTot = TK.sum(radioCells.map((c) => c.n)); let acc = 0, nHalf = 0; for (const c of radioCells) { acc += c.n; nHalf++; if (acc >= 0.5 * radioTot) break; }
    const medRate = TK.median(radioCells.map((c) => c.rate).filter(Number.isFinite));
    // core and IMS: worst nodes
    const sipQ = new Map(), sipNode = new Map();
    for (const f of F.sip || []) {
      const tb = await f.table(); const ti = tb.idx([/^(time|timestamp|interval|start[ _]?time|date[ _]?time)$/i, /time/i]), ni = tb.idx([/^(node|ims[ _]?node|element|ne|cscf|host)$/i, /node|cscf/i]), mi = tb.idx([/^(method|request|sip[ _]?method)$/i]), ci = tb.idx([/^(response[ _]?code|code|status|sip[ _]?code|response)$/i, /code|status/i]), ki = tb.idx([/^(count|responses|value|number|total)$/i, /count/i]);
      if (ti < 0 || ni < 0 || ci < 0) { ctx.log(`${f.name}: needs time, node and response code columns`, "w"); continue; }
      for (const r of tb.rows) { const t = TK.parseTime(r[ti]); const code = TK.num(r[ci]), n = ki >= 0 ? TK.num(r[ki]) : 1, node = String(r[ni] || "").trim(); if (!Number.isFinite(t) || !Number.isFinite(code) || !node) continue; let s = sipNode.get(node); if (!s) sipNode.set(node, (s = { node, tot: 0, err: 0, codes: {}, hrs: Array(24).fill(0) })); s.tot += n || 0; if (SIPERR.has(code)) { s.err += n || 0; s.codes[code] = (s.codes[code] || 0) + (n || 0); s.hrs[hourOf(t)] += n || 0; const k = node + "|" + Math.floor(t / Q) * Q; sipQ.set(k, (sipQ.get(k) || 0) + (n || 0)); } }
    }
    const corr = (node, list) => { const xs = [], ys = []; const qs = new Map(); list.forEach((d) => qs.set(d.q, (qs.get(d.q) || 0) + 1)); const allQ = TK.uniq(Array.from(sipQ.keys()).filter((k) => k.startsWith(node + "|")).map((k) => Number(k.split("|")[1])).concat(Array.from(qs.keys()))); if (allQ.length < 8) return NaN; allQ.forEach((q) => { xs.push(qs.get(q) || 0); ys.push(sipQ.get(node + "|" + q) || 0); }); const mx = TK.mean(xs), my = TK.mean(ys); let a = 0, b = 0, c = 0; for (let i = 0; i < xs.length; i++) { a += (xs[i] - mx) * (ys[i] - my); b += (xs[i] - mx) ** 2; c += (ys[i] - my) ** 2; } return b > 0 && c > 0 ? a / Math.sqrt(b * c) : NaN; };
    // short windows (an outage, a gateway out of resources) against a daily pattern (a busy hour)
    const bursts = (list) => { const ts = list.map((d) => d.t).sort((a, b) => a - b); const cl = []; let cur = null; for (const t of ts) { if (cur && t - cur.b <= 20 * 60000) { cur.b = t; cur.n++; } else { cur = { a: t, b: t, n: 1 }; cl.push(cur); } } const top = cl.filter((c) => c.n >= Math.max(3, 0.05 * ts.length)).sort((x, y) => y.n - x.n).slice(0, 3); const cov = TK.sum(top.map((c) => c.n)) / (ts.length || 1); return top.length && cov >= 0.8 && top.every((c) => c.b - c.a <= 3 * H) ? top.sort((x, y) => x.a - y.a).map((c) => Object.assign(c, { cov })) : null; };
    const nodes = Array.from(TK.groupBy(drops.filter((d) => d.k.d === "core" || d.k.d === "ims"), (d) => d.k.d + "|" + d.k.node)).map(([k, list]) => {
      const [dom, node] = k.split("|"); const h = hist(list), pk = peak4(h); const causes = Array.from(TK.groupBy(list, (d) => d.k.ev.replace(/\s\(.*\)$/, "").replace(/ from \S+, bearer then released.*/, ""))).map(([c, v]) => [c, v.length]).sort((a, b) => b[1] - a[1]);
      const days = TK.uniq(list.map((d) => TK.ran.day(d.t, off))).length, cellsN = TK.uniq(list.map((d) => d.cid)).length, sp = sipNode.get(node);
      return { dom, node, n: list.length, causes, h, pk, days, cells: cellsN, sip: sp || null, r: sp ? corr(node, list) : NaN, win: bursts(list) };
    }).sort((a, b) => b.n - a.n);
    const phones = Array.from(TK.groupBy(byD.phone, (d) => d.tac || "unknown")).map(([tac, list]) => ({ tac, n: list.length, sips: Array.from(TK.groupBy(list, (d) => d.k.sub)).map(([c, v]) => [c, v.length]).sort((a, b) => b[1] - a[1]), subs: TK.uniq(list.map((d) => d.sub)).length })).sort((a, b) => b.n - a.n);
    const tacAll = Array.from(TK.groupBy(drops, (d) => d.tac || "unknown")).map(([tac, l]) => [tac, l.length]);
    const days = TK.uniq(drops.map((d) => TK.ran.day(d.t, off))).sort((a, b) => a - b);
    const daily = ORDER.map((d) => ({ d, v: days.map((day) => byD[d].filter((x) => TK.ran.day(x.t, off) === day).length) }));
    ctx.step(5, "ok", `radio: ${radioCells.length ? `${nHalf} cell(s) hold half of the radio drops` : "none"} · core and IMS: ${nodes.length ? `${nodes[0].node} leads with ${nodes[0].n}` : "none"}${phones.length ? ` · phones: type ${phones[0].tac} leads` : ""}`);
    return { drops, byD, normal, cov, pmDrops, pmRel, radioCells, nHalf, radioTot, medRate, nodes, phones, tacAll, days, daily, off, hasRec: recs.length > 0, hasPm: ds.rows.length > 0, forms: vars.map((v) => v.formula), sipNodes: sipNode.size, from: drops.length ? Math.min(...drops.map((d) => d.t)) : ds.from, to: drops.length ? Math.max(...drops.map((d) => d.t)) : ds.to, idCols: Array.from(idCols), masked: TK.mask.count };
  }

  /* ---------- visuals ---------- */
  const hh = (i) => `${String(i).padStart(2, "0")}:00`;
  const hm = (res, t) => { const d = new Date(t + res.off * 60000); return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`; };
  const dd = (res, t) => new Date(t + res.off * 60000).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  const whenShort = (res, n) => (n.win ? (n.win.length === 1 ? `${dd(res, n.win[0].a)} ${hm(res, n.win[0].a)}–${hm(res, n.win[0].b)}` : `${n.win.length} short windows · ${pct(n.win[0].cov)}`) : n.pk.share >= 0.5 ? `${hh(n.pk.from)}–${hh(n.pk.to)} · ${pct(n.pk.share)}` : `${n.days} day(s) · ${n.cells} cells`);
  const whenLong = (res, n) => (n.win ? n.win.map((w) => `${dd(res, w.a)} ${hm(res, w.a)}–${hm(res, w.b)} (${w.n})`).join("; ") : n.pk.share >= 0.5 ? `${n.days} day(s), ${pct(n.pk.share)} between ${hh(n.pk.from)} and ${hh(n.pk.to)}` : `spread over ${n.days} day(s); busiest ${hh(n.pk.from)}–${hh(n.pk.to)} (${pct(n.pk.share)})`);
  const pct = (x) => `${TK.fmt(100 * x, 0)} %`;
  function splitSvg(res) { const parts = ORDER.filter((d) => res.byD[d].length).map((d) => ({ label: DOM[d].n, value: res.byD[d].length, color: DOM[d].c })); return TK.viz.split(parts, { w: 760 }); }
  function cellsSvg(res) {
    const FC = { "radio link lost": "var(--navy)", "handover failure": "var(--amber)", congestion: "var(--red)", "cell outage": "var(--purple)" };
    return TK.viz.bars(res.radioCells.slice(0, 12).map((c) => ({ label: `Cell ${c.cell}${c.tech ? " · " + c.tech : ""}`, sub: `${Number.isFinite(c.rate) ? `${TK.fmt(c.rate, 2)} % of calls drop` : ""}${c.site ? ` · site ${c.site}` : ""}`, value: c.n, text: TK.fmt(c.n), color: FC[c.fam] || "var(--teal)", tag: c.fam ? `${c.fam} ${pct(c.famShare)}` : "", tagColor: FC[c.fam] || "var(--navy)" })), { lw: 230, vw: 60, tagw: 200 });
  }
  function nodesSvg(res) { return TK.viz.bars(res.nodes.slice(0, 8).map((n) => ({ label: `${n.node} · ${DOM[n.dom].n}`, sub: n.causes[0] ? TK.viz.clip(n.causes[0][0], 44) : "", value: n.n, text: TK.fmt(n.n), color: DOM[n.dom].c, tag: whenShort(res, n), tagColor: DOM[n.dom].c })), { lw: 260, vw: 60, tagw: 200 }); }
  function patternSvg(res, n) {
    const tot = TK.sum(n.h) || 1, a = n.h.map((v) => (100 * v) / tot), xl = Array.from({ length: 24 }, (_, i) => hh(i));
    const series = [{ name: `drops classed ${DOM[n.dom].n} at ${n.node}`, values: a, color: DOM[n.dom].c }];
    if (n.sip && n.sip.err) { const t2 = TK.sum(n.sip.hrs) || 1; series.push({ name: `SIP errors at ${n.node}`, values: n.sip.hrs.map((v) => (100 * v) / t2), color: "var(--red)", dash: true }); }
    return TK.viz.line(series, xl, { ylabel: "% of the week's total, per hour of day", ymin: 0, band: n.pk.share >= 0.4 && !n.win ? { from: n.pk.from, to: Math.min(23, n.pk.from + 3), label: "" } : undefined, h: 270 });
  }
  function dailySvg(res) { const xl = res.days.map((d) => new Date(d + res.off * 60000).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })); return TK.viz.line(res.daily.filter((s) => TK.sum(s.v) > 0).map((s) => ({ name: DOM[s.d].n, values: s.v, color: DOM[s.d].c, dots: true })), xl, { ylabel: "Voice drops per day", ymin: 0, h: 260 }); }

  function render(res, el) {
    if (!res.hasRec) {
      el.appendChild(TK.ui.findings([{ t: "Core release causes are not in yet: the drops below are the radio PM view, not a split.", x: "Add the MME or AMF release records (or probe xDRs) to split every drop between radio, packet core, IMS and phones.", tone: "amber" }]));
      const cs = cellsSvg(res); el.appendChild(cardT("Cells with the most voice drops (PM)", cs, { svg: cs, png: "Worst_Cells_PM" })); return;
    }
    const r = res.byD, n0 = res.nodes[0], ims0 = res.nodes.find((n) => n.dom === "ims");
    el.append(TK.ui.tiles([
      { k: "Voice drops", v: TK.fmt(res.drops.length), d: Number.isFinite(res.cov) ? `records explain ${TK.fmt(100 * res.cov, 0)} % of PM drops` : `${res.normal} normal releases left out`, state: "info" },
      { k: "Radio", v: pct(res.drops.length ? r.radio.length / res.drops.length : 0), d: res.radioCells.length ? `${res.nHalf} cells hold half of it` : "", state: "warn" },
      { k: "IMS", v: pct(res.drops.length ? r.ims.length / res.drops.length : 0), d: ims0 ? `${ims0.node} leads${!ims0.win && ims0.pk.share >= 0.5 ? `, ${hh(ims0.pk.from)}–${hh(ims0.pk.to)}` : ""}` : "", state: r.ims.length ? "warn" : "good" },
      { k: "Core and phones", v: pct(res.drops.length ? (r.core.length + r.phone.length) / res.drops.length : 0), d: `core ${pct(res.drops.length ? r.core.length / res.drops.length : 0)} · phones ${pct(res.drops.length ? r.phone.length / res.drops.length : 0)}`, state: "info" },
    ]));
    const ss = splitSvg(res); el.appendChild(cardT("Voice drops this week, by domain", ss, { svg: ss, png: "Voice_Drop_Split", src: "each drop classed once, by its lowest abnormal layer", note: `${TK.fmt(res.drops.length)} drops from ${TK.fmt(res.drops.length + res.normal)} release records; ${res.normal} normal releases left out${r.none.length ? `; ${r.none.length} unclassified, listed with the reason` : ""}.` }));
    const cs = cellsSvg(res); el.appendChild(cardT("Radio · worst cells, for the RAN team", cs, { svg: cs, png: "Radio_Worst_Cells", src: "radio-classed drops per cell · tag: dominant radio cause", note: `${res.nHalf} of ${res.radioCells.length} cells hold half of the ${TK.fmt(res.radioTot)} radio drops${Number.isFinite(res.medRate) ? `; the median cell drops ${TK.fmt(res.medRate, 2)} % of its calls` : ""}.` }));
    if (res.nodes.length) { const ns = nodesSvg(res); el.appendChild(cardT("Core and IMS · worst nodes, for the core team", ns, { svg: ns, png: "Core_IMS_Worst_Nodes", src: "drops per node · tag: when they happen" })); }
    const pn = ims0 || n0; if (pn) { const ps = patternSvg(res, pn); el.appendChild(cardT(`${pn.node} · when the drops happen`, ps, { svg: ps, png: `Busy_Hour_${pn.node}`, src: "hour of day, local time", note: `${pn.win ? `Its ${TK.fmt(pn.n)} drops sit in short windows: ${whenLong(res, pn)}` : `${pct(pn.pk.share)} of its ${TK.fmt(pn.n)} drops fall between ${hh(pn.pk.from)} and ${hh(pn.pk.to)}, over ${pn.days} day(s)`}${Number.isFinite(pn.r) ? `; per 15 minutes, its drops follow its SIP errors with r = ${TK.fmt(pn.r, 2)}` : ""}.` })); }
    if (res.days.length > 1) { const dsv = dailySvg(res); el.appendChild(cardT("Day by day, per domain", dsv, { svg: dsv, png: "Drops_Per_Day" })); }
    el.appendChild(cardT("Radio worst cells", TK.ui.table(["Cell", "Site", "Tech", "Radio drops", "All drops (PM)", "Calls (PM)", "Drop rate", "Likely cause", "Top radio cause"], res.radioCells.slice(0, 20).map((c) => [c.cell, c.site || "–", c.tech || "–", c.n, Number.isFinite(c.pmDrops) ? Math.round(c.pmDrops) : "–", Number.isFinite(c.rel) ? Math.round(c.rel) : "–", Number.isFinite(c.rate) ? `${TK.fmt(c.rate, 2)} %` : "–", c.likely || "–", c.causes[0] ? `${c.causes[0][0]} (${c.causes[0][1]})` : "–"]))));
    if (res.nodes.length) el.appendChild(cardT("Core and IMS worst nodes", TK.ui.table(["Node", "Domain", "Drops", "Top cause", "When", "Days", "Cells", "SIP errors at node", "Follows SIP errors"], res.nodes.map((n) => [n.node, DOM[n.dom].n, n.n, n.causes[0] ? `${n.causes[0][0]} (${n.causes[0][1]})` : "–", whenLong(res, n), n.days, n.cells, n.sip ? `${TK.fmt(n.sip.err)} of ${TK.fmt(n.sip.tot)} responses` : "–", Number.isFinite(n.r) ? `r = ${TK.fmt(n.r, 2)}` : "–"]))));
    if (res.phones.length) el.appendChild(cardT("Phones · by device type", TK.ui.table(["Type code (TAC)", "Phone-side drops", "Share", "Users", "SIP sent by the phone"], res.phones.slice(0, 8).map((p) => [p.tac, p.n, pct(p.n / (res.byD.phone.length || 1)), p.subs, p.sips.map(([s, n]) => `${s} (${n})`).join(", ")]))));
    if (r.none.length) el.appendChild(cardT("Unclassified, and why", TK.ui.table(["Reason", "Drops"], Array.from(TK.groupBy(r.none, (d) => d.k.ev)).map(([k, v]) => [k, v.length]))));
  }

  /* ---------- deliverables ---------- */
  const ledger = (res) => res.drops.slice().sort((a, b) => a.t - b.t).map((d) => { const x = new Date(d.t + res.off * 60000); return [x.toISOString().slice(0, 19).replace("T", " "), d.sub || "", d.tac || "", d.cellName, d.site || "", DOM[d.k.d].n, d.k.sub || "", d.k.d === "radio" ? d.cellName : d.k.node, d.k.ev]; });
  async function splitPdf(res) {
    const blocks = [{ h: "The split" }, { svg: splitSvg(res), caption: "Voice drops by domain · each drop counted once" },
      { kv: ORDER.filter((d) => res.byD[d].length).map((d) => [DOM[d].n, `${TK.fmt(res.byD[d].length)} drops · ${pct(res.byD[d].length / (res.drops.length || 1))}`]).concat([["Normal releases left out", String(res.normal)], ["Records against PM", Number.isFinite(res.cov) ? `${TK.fmt(100 * res.cov, 1)} % of PM drops explained` : "no PM"]]) },
      { h: "Radio · worst cells" }, { svg: cellsSvg(res), caption: "Radio-classed drops per cell, with the dominant radio cause" },
      { table: { headers: ["Cell", "Radio drops", "Drop rate", "Likely cause"], rows: res.radioCells.slice(0, 12).map((c) => [c.cell, String(c.n), Number.isFinite(c.rate) ? `${TK.fmt(c.rate, 2)} %` : "–", c.likely]) } }];
    if (res.nodes.length) { blocks.push({ h: "Core and IMS · worst nodes" }, { svg: nodesSvg(res), caption: "Drops per node, with when they happen" }); const pn = res.nodes.find((n) => n.dom === "ims") || res.nodes[0]; blocks.push({ svg: patternSvg(res, pn), caption: `${pn.node}: ${whenLong(res, pn)}` }, { table: { headers: ["Node", "Domain", "Drops", "Top cause", "When"], rows: res.nodes.map((n) => [n.node, DOM[n.dom].n, String(n.n), n.causes[0] ? n.causes[0][0] : "–", whenLong(res, n)]) } }); }
    if (res.phones.length) blocks.push({ h: "Phones" }, { table: { headers: ["Type code (TAC)", "Drops", "SIP sent by the phone"], rows: res.phones.slice(0, 6).map((p) => [p.tac, String(p.n), p.sips.map(([s, n]) => `${s} (${n})`).join(", ")]) } });
    blocks.push({ h: "How each drop is classed" }, { bullets: ["Radio: an S1AP or NGAP radio network cause (3GPP TS 36.413 §9.2.1.3, TS 38.413 §9.3.1.2) that is not a normal release.", "Packet core: a transport, protocol, misc or NAS cause from the core, a GTPv2 error cause (TS 29.274) or a Diameter failure.", "IMS: a SIP error sent by an IMS node (408, 480, 481, 500, 503, 504 and similar), with the bearer then released normally.", "Phones: a SIP error or release sent by the phone itself; the phone's type code (TAC) is kept, everything else is masked.", "The lowest layer with an abnormal cause wins, so a drop is on one list only."] });
    return docT({ title: "Voice drop split", subtitle: `${TK.fmt(res.drops.length)} drops · radio ${pct(res.byD.radio.length / (res.drops.length || 1))} · IMS ${pct(res.byD.ims.length / (res.drops.length || 1))} · core ${pct(res.byD.core.length / (res.drops.length || 1))} · phones ${pct(res.byD.phone.length / (res.drops.length || 1))}`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-09", name: "VoLTE End-to-End", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Takes every dropped voice call of a week and says on which side it was lost: radio, packet core, IMS or the phone itself. Each team gets its own list, with the worst cells or nodes first.",
    intro: "Load the voice counters of your cells, the release records of the MME or AMF, the SIP statistics of the IMS and the list of cells with their nodes. Subscriber numbers are masked while the file is read. Only the type code of the phone is kept, to find a model that misbehaves.",
    inputs: [
      { id: "pm", name: "Cell voice KPIs", get: "RAN OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV, every 15 minutes: voice releases and abnormal voice releases of each cell (QCI 1, 5QI 1)", accept: ".csv,.xlsx,.xml,.zip,.gz,.txt" },
      { id: "rel", name: "Bearer release causes", get: "MME or AMF element manager · probe xDRs", fmt: "CSV or Excel, one row for each release: time, cell, core node, release cause, initiator, and when you have them SIP code, IMS node, IMSI and IMEI", accept: ".csv,.xlsx,.txt,.zip,.gz", optional: true },
      { id: "sip", name: "SIP response statistics", get: "IMS element managers", fmt: "CSV or Excel: time, node, method, response code, count", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "map", name: "Cell-to-node mapping", get: "Inventory export", fmt: "CSV or Excel: cell, site, technology, RAN node, core node, transport node", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "f", name: "Voice drop formulas", get: "Your KPI definitions", fmt: "Written with your own counter names, one for LTE and one for NR, with a semicolon between them.", field: { type: "text", value: "100*qci1_erab_rel_abnormal/qci1_erab_rel_total; 100*vonr_5qi1_rel_abnormal/vonr_5qi1_rel_total", sample: true } },
    ],
    steps: ["Integrity check", "Identities masked", "Intervals aligned", "Joined by cell and node", "Domain assigned", "Ranked"],
    miss: "Without release records the page shows the cells with the most drops, but not the side on which they were lost. A record without a cause stays unclassified and is counted as such.",
    sample, run: runTidy, render: renderTidy,
    who: "For radio, core and IMS teams who have to agree on where a voice call was lost.",
    limits: ["A drop with causes on several layers is counted once, on the lowest one: radio first, then packet core, then IMS, then the phone.", "Radio connection lost is a symptom. The reason can be coverage, interference or a phone in a lift, and only radio measurements can tell.", "It reads records of released calls. Calls that failed at setup are the subject of SAANO Call Failure Explorer.", "The correlation with SIP errors shows that two curves move together. It does not prove a cause."],
    sources: [["3GPP TS 36.413", "https://www.3gpp.org/dynareport/36413.htm", "the release cause groups between eNB and MME"], ["3GPP TS 38.413", "https://www.3gpp.org/dynareport/38413.htm", "the same groups between gNB and AMF"], ["3GPP TS 29.274", "https://www.3gpp.org/dynareport/29274.htm", "the GTPv2 cause values"], ["RFC 3261", "https://www.rfc-editor.org/rfc/rfc3261", "the SIP response codes"]],
    facts: (r) => { const first = (xs, k) => xs.filter((x) => x.n === xs[0].n).map((x) => x[k]).sort()[0], c = r.radioCells, p = r.phones, n = r.nodes.length ? r.nodes.filter((x) => x.n === r.nodes[0].n).sort((a, b) => (a.node < b.node ? -1 : 1))[0] : null; return { drops: r.drops.length, normal_left_out: r.normal, radio: r.byD.radio.length, ims: r.byD.ims.length, core: r.byD.core.length, phones: r.byD.phone.length, unclassified: r.byD.none.length, calls: r.pmRel, pm_drops: r.pmDrops, pm_explained_pct: 100 * r.cov, worst_cell: c.length ? first(c, "cell") : "", worst_cell_drops: c.length ? c[0].n : 0, cells_with_half: r.nHalf, worst_node: n ? n.node : "", worst_node_drops: n ? n.n : 0, worst_node_four_hours_pct: n ? 100 * n.pk.share : 0, worst_node_from_hour: n ? n.pk.from : 0, follows_sip_errors: n && Number.isFinite(n.r) ? n.r : 0, phone_model: p.length ? first(p, "tac") : "", phone_model_drops: p.length ? p[0].n : 0 }; },
    verdict: (r) => {
      if (!r.hasRec) return `The counters show ${TK.fmt(r.pmDrops)} dropped voice calls in ${TK.fmt(r.pmRel)}. <b>Add the release records</b> to see on which side they were lost.`;
      const n = r.drops.length, S = { radio: "on the radio side", ims: "in the IMS", core: "in the packet core", phone: "by the phone", none: "for a reason that the records do not give" }, by = ORDER.filter((d) => r.byD[d].length).sort((a, b) => r.byD[b].length - r.byD[a].length), c = r.radioCells[0], x = r.nodes[0];
      if (!n) return "The records hold no dropped voice call."; const share = (d) => pct(r.byD[d].length / n), t = by.slice(1, 3).map((d) => `${share(d)} ${S[d]}`).join(" and ");
      return `Of ${TK.fmt(n)} dropped voice calls, <b>${share(by[0])} were lost ${S[by[0]]}</b>${t ? `, ${t}` : ""}.${c ? ` ${r.nHalf === 1 ? `Cell ${c.cell} holds` : `${r.nHalf} cells hold`} half of the radio drops${r.nHalf > 1 ? `, with ${c.cell} first` : ""}.` : ""}${x ? ` The node to look at first is <b>${x.node}</b> with ${TK.fmt(x.n)} drops${x.win ? " in short windows" : x.pk.share >= 0.5 ? `, ${pct(x.pk.share)} of them between ${hh(x.pk.from)} and ${hh(x.pk.to)}` : ""}.` : ""}`;
    },
    deliver: [
      { name: "Voice_Drop_Split", fmt: ["png", "pdf"], desc: "The four sides with their counts, as a picture or as a full report.", make: async (res, f) => (f === "png" ? { filename: TK.fileName("Voice_Drop_Split", "png"), data: (await pngT(res.hasRec ? splitSvg(res) : cellsSvg(res), "png", 2)).bytes } : { filename: TK.fileName("Voice_Drop_Split", "pdf"), data: await splitPdf(res) }) },
      { name: "Radio_Worst_Cells", fmt: ["xlsx"], desc: "Cells with their radio drops, main cause and busiest four hours.", make: async (res) => xlsxT([
        { name: "Worst cells", headers: ["Rank", "Cell", "Site", "Technology", "Radio drops", "All drops (PM)", "Calls (PM)", "Drop rate (%)", "Dominant radio cause", "Share of the cell's radio drops", "Likely cause", "Peak 4 hours", "Share in peak"], rows: res.radioCells.map((c, i) => [i + 1, c.cell, c.site, c.tech, c.n, Number.isFinite(c.pmDrops) ? Math.round(c.pmDrops) : "", Number.isFinite(c.rel) ? Math.round(c.rel) : "", Number.isFinite(c.rate) ? Math.round(c.rate * 1000) / 1000 : "", c.fam, Math.round(c.famShare * 1000) / 10, c.likely, `${hh(c.pk.from)}-${hh(c.pk.to)}`, Math.round(c.pk.share * 1000) / 10]) },
        { name: "Causes per cell", headers: ["Cell", "Cause", "Drops"], rows: res.radioCells.flatMap((c) => c.causes.map(([k, n]) => [c.cell, k, n])) },
        { name: "Drop formula", headers: ["Formula (yours)"], rows: res.forms.map((f) => [f]) },
      ], { title: "Radio worst cells" }) },
      { name: "Core_IMS_Worst_Nodes", fmt: ["xlsx"], desc: "Nodes with causes, hours, days and SIP errors, plus the phone types.", make: async (res) => xlsxT([
        { name: "Worst nodes", headers: ["Rank", "Node", "Domain", "Drops", "Top cause", "Second cause", "When", "Peak 4 hours", "Share in peak", "Days with drops", "Cells affected", "SIP error responses", "SIP responses", "Correlation with SIP errors (15 min)"], rows: res.nodes.map((n, i) => [i + 1, n.node, DOM[n.dom].n, n.n, n.causes[0] ? `${n.causes[0][0]} (${n.causes[0][1]})` : "", n.causes[1] ? `${n.causes[1][0]} (${n.causes[1][1]})` : "", whenLong(res, n), `${hh(n.pk.from)}-${hh(n.pk.to)}`, Math.round(n.pk.share * 1000) / 10, n.days, n.cells, n.sip ? n.sip.err : "", n.sip ? n.sip.tot : "", Number.isFinite(n.r) ? Math.round(n.r * 100) / 100 : ""]) },
        { name: "Busy-hour pattern", headers: ["Node", "Domain"].concat(Array.from({ length: 24 }, (_, i) => hh(i))), rows: res.nodes.map((n) => [n.node, DOM[n.dom].n].concat(n.h)) },
        { name: "Phones", headers: ["Type code (TAC)", "Phone-side drops", "Users", "SIP sent by the phone"], rows: res.phones.map((p) => [p.tac, p.n, p.subs, p.sips.map(([s, n]) => `${s} (${n})`).join(", ")]) },
      ], { title: "Core and IMS worst nodes" }) },
      { name: "Drop_Ledger", fmt: ["csv"], desc: "One line for each drop with its side and its evidence. Subscriber numbers are masked.", make: async (res) => csvT(["local_time", "subscriber_masked", "phone_tac", "cell", "site", "domain", "class", "routed_to", "evidence"], ledger(res)) },
    ],
    money: { terms: [{ id: "a", label: "Drops removed per month" }, { id: "b", label: "Share ending in complaints" }, { id: "c", label: "Cost per complaint" }], ops: ["×", "×"], expr: "a*b*c", result: "Monthly value", note: "The share of drops that turn into a complaint and the cost of a complaint come from your care team." },
    tech: [
      "When radio and core teams each say that the voice drops belong to the other.",
      "After an IMS or MME upgrade, to see if drops moved from one side to the other.",
      "When one phone model drops more calls than the rest and you need figures for its maker.",
      "To see if drops come at the same hour every day or in one short window.",
    ],
  });
})();
