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
/* OP-05 Interference Hunter */
(function () {
  const Q = 900000, DAY = 86400000;
  const SIG = { ext: { t: "Outside source", c: "var(--red)", hex: "#C8322C" }, pim: { t: "PIM suspect", c: "var(--purple)", hex: "#027172" }, int: { t: "Inside your network", c: "var(--amber)", hex: "#B0890A" }, unclear: { t: "Raised, signature unclear", c: "var(--navy)", hex: "#002D42" }, clean: { t: "Clean", c: "var(--green)", hex: "#0B7F4B" } };

  /* ---------- sample: 10 sites, 30 cells, 14 days of 15-minute PM, illustrative ---------- */
  function sample() {
    const rnd = TK.ran.rnd(77), tz = 120, lat0 = -1.9441, lon0 = 30.0919;
    const ids = [41, 46, 52, 57, 307, 33, 38, 49, 55, 61];
    const raw = TK.geo.sampleSites(lat0, lon0, 10, 11);
    const sites = ids.map((id, i) => ({ id, lat: raw[i].lat, lon: raw[i].lon }));
    const hot = [41, 46, 52, 57].map((id) => sites.find((s) => s.id === id));
    const src = { lat: TK.mean(hot.map((s) => s.lat)) + 0.0015, lon: TK.mean(hot.map((s) => s.lon)) - 0.001 };
    const cells = []; sites.forEach((s, i) => [0, 1, 2].forEach((k) => { let az = (k * 120 + ((i * 37) % 60) + 10) % 360; const c = { cell: `${s.id}${k + 1}`, site: s.id, lat: s.lat, lon: s.lon, az }; cells.push(c); }));
    // the four hotspot cells face the source
    [["412"], ["461"], ["523"], ["571"]].forEach(([cid]) => { const c = cells.find((x) => x.cell === cid); c.az = Math.round((TK.ran.bearing(c.lat, c.lon, src.lat, src.lon) + (rnd() - 0.5) * 8 + 360) % 360); });
    const w = {}; cells.forEach((c, i) => (w[c.cell] = 0.55 + ((i * 41) % 45) / 100));
    const prof = (h) => 0.1 + 0.9 * Math.exp(-Math.pow((h - 20) / 4.2, 2)) + 0.38 * Math.exp(-Math.pow((h - 12.5) / 3, 2));
    const nbrs = new Map(cells.map((c) => [c.cell, cells.filter((x) => x.site !== c.site).sort((a, b) => TK.ran.dist(c.lat, c.lon, a.lat, a.lon) - TK.ran.dist(c.lat, c.lon, b.lat, b.lon)).slice(0, 6).map((x) => x.cell)]));
    const ext = (c) => { const d = Math.max(0.2, TK.ran.dist(c.lat, c.lon, src.lat, src.lon)); const ang = TK.ran.angle(TK.ran.bearing(c.lat, c.lon, src.lat, src.lon), c.az); const g = ang <= 40 ? 1 : ang <= 80 ? 0.08 : 0.01; return Math.pow(10, (-91 - 25 * Math.log10(d / 0.5)) / 10) * g; };
    const d0 = Date.UTC(2026, 8, 27) - tz * 60000, n = 14 * 96;
    const rows = ["start_time,cell,ul_ni_avg_dbm,prb_dl_util_pct,prb_ul_util_pct"]; const p2 = (x) => String(x).padStart(2, "0");
    for (let i = 0; i < n; i++) {
      const t = d0 + i * Q, d = new Date(t + tz * 60000), h = d.getUTCHours() + d.getUTCMinutes() / 60, stamp = `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`;
      const L = {}; cells.forEach((c) => { const l = Math.min(0.97, prof(h) / 1.12 * w[c.cell] * (0.85 + 0.3 * rnd())); L[c.cell] = { dl: l, ul: Math.min(0.95, l * 0.7 * (0.85 + 0.3 * rnd())) }; });
      for (const c of cells) {
        const nl = TK.mean(nbrs.get(c.cell).map((x) => L[x].ul));
        let base = -118.6 + (rnd() - 0.5) * 1.0 + 1.6 * L[c.cell].ul;
        if (c.cell === "3071") base = -118.4 + 13.5 * Math.pow(L[c.cell].dl, 1.4) + (rnd() - 0.5) * 1.2;
        if (c.cell === "552") base = -117.5 + 21 * nl + (rnd() - 0.5) * 1.0;
        const ni = 10 * Math.log10(Math.pow(10, base / 10) + ext(c) * (0.85 + 0.3 * rnd()));
        rows.push(`${stamp},${c.cell},${Math.round(ni * 10) / 10},${Math.round(L[c.cell].dl * 1000) / 10},${Math.round(L[c.cell].ul * 1000) / 10}`);
      }
    }
    const cfg = ["cell,site,latitude,longitude,azimuth,band,cluster"].concat(cells.map((c) => `${c.cell},${c.site},${c.lat},${c.lon},${c.az},B3,Cluster 7`)).join("\n");
    const al = ["raised_time,cleared_time,managed_object,severity,alarm_name"]; const L2 = (t) => { const d = new Date(t + tz * 60000); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:00`; };
    [2, 5, 6, 9, 12].forEach((k) => { const t = d0 + k * DAY + 20 * 3600000 + 35 * 60000; al.push(`${L2(t)},${L2(t + 42 * 60000)},Site307/RU-1/cell 3071,Minor,VSWR over threshold`); });
    al.push(`${L2(d0 + 3 * DAY + 9 * 3600000)},${L2(d0 + 3 * DAY + 9.5 * 3600000)},Site49/RU-2/cell 492,Warning,RF unit temperature high`, `${L2(d0 + 8 * DAY + 14 * 3600000)},${L2(d0 + 8 * DAY + 15 * 3600000)},Site33/BBU,Minor,Synchronisation reference degraded`);
    return { pm: [{ name: "pm_15min_ul_interference_load_14d.csv", data: rows.join("\n") }], cfg: [{ name: "cell_config_cluster7.csv", data: cfg }], al: [{ name: "alarm_history_14d.csv", data: al.join("\n") }] };
  }

  /* ---------- helpers ---------- */
  const nz = (v) => (Number.isFinite(v) && Math.abs(v) < 0.05 ? 0 : v);
  const corr = (x, y) => { let n = 0, sx = 0, sy = 0, sxx = 0, syy = 0, sxy = 0; for (let i = 0; i < x.length; i++) { const a = x[i], b = y[i]; if (!Number.isFinite(a) || !Number.isFinite(b)) continue; n++; sx += a; sy += b; sxx += a * a; syy += b * b; sxy += a * b; } if (n < 10) return NaN; const v = (n * sxy - sx * sy) / Math.sqrt((n * sxx - sx * sx) * (n * syy - sy * sy)); return Number.isFinite(v) ? v : NaN; };
  const partial = (rxy, rxz, ryz) => { const d = Math.sqrt((1 - rxz * rxz) * (1 - ryz * ryz)); return d > 1e-9 ? (rxy - rxz * ryz) / d : NaN; };
  const lin = (db) => Math.pow(10, db / 10), dbm = (mw) => 10 * Math.log10(mw);
  const meanDb = (a) => { const v = a.filter(Number.isFinite); return v.length ? dbm(TK.mean(v.map(lin))) : NaN; };
  /* least-squares point closest to a set of rays (cell positions and azimuths), in a local metric frame */
  function cross(rays) {
    const lat0 = TK.mean(rays.map((r) => r.lat)), lon0 = TK.mean(rays.map((r) => r.lon)), kx = 111.32 * Math.cos((lat0 * Math.PI) / 180), ky = 110.574;
    let a11 = 0, a12 = 0, a22 = 0, b1 = 0, b2 = 0;
    const P = rays.map((r) => { const x = (r.lon - lon0) * kx, y = (r.lat - lat0) * ky, th = (r.az * Math.PI) / 180, dx = Math.sin(th), dy = Math.cos(th); const nx = -dy, ny = dx; const wt = r.w || 1; a11 += wt * nx * nx; a12 += wt * nx * ny; a22 += wt * ny * ny; const c = nx * x + ny * y; b1 += wt * nx * c; b2 += wt * ny * c; return { x, y, dx, dy, nx, ny }; });
    const det = a11 * a22 - a12 * a12; if (Math.abs(det) < 1e-9) return null;
    const X = (a22 * b1 - a12 * b2) / det, Y = (a11 * b2 - a12 * b1) / det;
    const ahead = P.every((p) => (X - p.x) * p.dx + (Y - p.y) * p.dy > 0);
    const rms = Math.sqrt(TK.mean(P.map((p) => Math.pow(p.nx * X + p.ny * Y - (p.nx * p.x + p.ny * p.y), 2))));
    return { lat: lat0 + Y / ky, lon: lon0 + X / kx, rmsKm: rms, ahead };
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const thr = Number.isFinite(o.thr) && o.thr !== 0 ? o.thr : -108, flatDb = o.flat > 0 ? o.flat : 3, rMin = o.r > 0 ? o.r : 0.6;
    if (!(F.pm || []).length) ctx.fail("PM with the uplink interference is needed: every signature is read from it.", [{ what: "PM counter files · 15-minute", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME), last two weeks, with uplink interference per resource block and the cell load." }]);
    ctx.step(0, "run");
    const ds = await TK.ran.loadPm(ctx, await TK.ran.expand(ctx, F.pm));
    const pick = (re) => ds.counters.find((c) => re.test(c));
    const cNi = pick(/interference|noise|\bni\b|_ni_|rssi|iot/i), cDl = pick(/dl.*(util|prb|load|usage)|(util|prb|load).*dl/i), cUl = pick(/ul.*(util|prb|load|usage)|(util|prb|load).*ul/i);
    if (!cNi) ctx.fail("No uplink interference counter was found in the PM.", [{ what: "Uplink interference per resource block", how: "Add the average uplink noise and interference counter (dBm per PRB) to the export, same cells and window." }]);
    const req = []; if (!cDl) req.push({ what: "Downlink load counter", node: "all cells", window: "same two weeks", why: "the PIM signature compares interference with the cell's own downlink load" }); if (!cUl) req.push({ what: "Uplink load counter", node: "all cells", window: "same two weeks", why: "the inside-the-network signature compares interference with the neighbours' uplink load" });
    ctx.step(0, "ok", `${ds.cells.size} cells · interference ${cNi}${cDl ? `, own load ${cDl}` : ""}${cUl ? `, uplink load ${cUl}` : ""}`);
    // aligned series per cell
    const times = TK.uniq(ds.rows.map((r) => r.t)).sort((a, b) => a - b), ti = new Map(times.map((t, i) => [t, i]));
    const S = new Map(); for (const r of ds.rows) { if (!Number.isFinite(r.value)) continue; let e = S.get(r.obj); if (!e) S.set(r.obj, (e = { ni: new Float64Array(times.length).fill(NaN), dl: new Float64Array(times.length).fill(NaN), ul: new Float64Array(times.length).fill(NaN) })); const i = ti.get(r.t); if (r.counter === cNi) e.ni[i] = r.value; else if (r.counter === cDl) e.dl[i] = r.value; else if (r.counter === cUl) e.ul[i] = r.value; }
    ctx.step(1, ds.gaps.total ? "warn" : "ok", ds.gaps.total ? `${ds.gaps.total} interval(s) missing on ${TK.uniq(ds.gaps.list.map((g) => g.obj)).length} cell(s)` : `${times.length} intervals per cell, none missing`);
    const off = TK.ran.zone(); const hod = (t) => (new Date(t + off * 60000).getUTCHours());
    ctx.step(2, "ok", `hours of day in ${TK.fmtOffset(off)}, the zone in your files`);
    // geometry and neighbours
    const G = await TK.geo.loadCells(ctx, F.cfg || []); const geo = new Map(G.cells.map((c) => [TK.ran.cid(c.cell), c]));
    const cellsAll = Array.from(S.keys()); const noGeo = cellsAll.filter((c) => !geo.has(TK.ran.cid(c)));
    const nbrOf = (c) => { const g = geo.get(TK.ran.cid(c)); if (!g) return []; return cellsAll.filter((x) => { const h = geo.get(TK.ran.cid(x)); return h && h.site !== g.site; }).sort((a, b) => { const A = geo.get(TK.ran.cid(a)), B = geo.get(TK.ran.cid(b)); return TK.ran.dist(g.lat, g.lon, A.lat, A.lon) - TK.ran.dist(g.lat, g.lon, B.lat, B.lon); }).slice(0, 6); };
    ctx.step(3, noGeo.length ? "warn" : "ok", `${cellsAll.length - noGeo.length} of ${cellsAll.length} cells placed from the configuration${noGeo.length ? `; no position for ${noGeo.slice(0, 5).join(", ")}` : ""}`);
    // alarms near the radio
    const alarms = []; for (const f of F.al || []) { const tb = await f.table(); const c = TK.alarm.cols(tb); tb.rows.forEach((r) => alarms.push({ t: TK.parseTime(r[c.raise]), obj: String(r[c.obj] || ""), name: c.name >= 0 ? String(r[c.name]) : "", sev: c.sev >= 0 ? String(r[c.sev]) : "" })); }
    const rfAl = (cell) => alarms.filter((a) => /vswr|return loss|reflect|pim|intermod|antenna|feeder|tma|rf unit|radio unit/i.test(a.name) && new RegExp(`(^|[^0-9])${cell}([^0-9]|$)`).test(a.obj));
    // signatures per cell
    const cells = [];
    for (const c of cellsAll) {
      const e = S.get(c), nb = nbrOf(c);
      const nl = Float64Array.from(times.map((_, i) => TK.mean(nb.map((x) => S.get(x).ul[i]).filter(Number.isFinite))));
      const night = [], busy = [], byH = Array.from({ length: 24 }, () => []), byHl = Array.from({ length: 24 }, () => []);
      times.forEach((t, i) => { const h = hod(t); byH[h].push(e.ni[i]); byHl[h].push(e.dl[i]); });
      const prof = byH.map(meanDb), lprof = byHl.map((a) => TK.mean(a.filter(Number.isFinite)));
      const busyH = lprof.map((v, h) => [v, h]).filter((x) => Number.isFinite(x[0])).sort((a, b) => b[0] - a[0]).slice(0, 3).map((x) => x[1]);
      const nightV = meanDb([2, 3, 4].flatMap((h) => byH[h])), busyV = meanDb(busyH.flatMap((h) => byH[h])), p90 = TK.quantile(Array.from(e.ni).filter(Number.isFinite), 0.9);
      const rOwn = corr(e.ni, e.dl), rNbr = corr(e.ni, nl), rOn = corr(e.dl, nl);
      const pOwn = partial(rOwn, rNbr, rOn), pNbr = partial(rNbr, rOwn, rOn);
      const slope = (() => { const lr = TK.linreg(Array.from(e.dl), Array.from(e.ni)); return lr.slope * 10; })();
      const raised = Number.isFinite(busyV) && busyV >= thr;
      let sig = "clean";
      if (raised) { if (Number.isFinite(nightV) && nightV >= thr - 2 && busyV - nightV <= flatDb) sig = "ext"; else if (pOwn >= rMin && pOwn > (Number.isFinite(pNbr) ? pNbr : 0) + 0.2) sig = "pim"; else if (pNbr >= rMin - 0.1 && pNbr > (Number.isFinite(pOwn) ? pOwn : 0)) sig = "int"; else sig = "unclear"; }
      const g = geo.get(TK.ran.cid(c)) || null;
      const pts = []; if (sig === "pim") { const step = Math.max(1, Math.floor(times.length / 700)); for (let i = 0; i < times.length; i += step) if (Number.isFinite(e.dl[i]) && Number.isFinite(e.ni[i])) pts.push([e.dl[i], e.ni[i]]); }
      cells.push({ cell: c, g, busyV, nightV, p90, flat: busyV - nightV, rOwn, rNbr, pOwn, pNbr, slope, sig, prof, lprof, busyH, al: rfAl(c), nb, _pts: pts });
    }
    const raisedN = cells.filter((x) => x.sig !== "clean").length;
    ctx.step(4, "ok", `${raisedN} cell(s) at or above ${thr} dBm at busy hour: ${["ext", "pim", "int", "unclear"].map((k) => [k, cells.filter((x) => x.sig === k).length]).filter((x) => x[1]).map(([k, n]) => `${n} ${SIG[k].t.replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase())}`).join(", ") || "none"}`);
    // hotspots: outside-source cells grouped where their bearings cross
    const ext = cells.filter((x) => x.sig === "ext" && x.g && Number.isFinite(x.g.az));
    const hotspots = [];
    // one hotspot at a time: cross every ray, drop the rays that miss it or point away, cross again; two sites at least
    let left = ext.slice();
    while (TK.uniq(left.map((x) => x.g.site || x.cell)).length >= 2 && hotspots.length < 4) {
      const ray = (x) => ({ lat: x.g.lat, lon: x.g.lon, az: x.g.az, w: lin(x.busyV) / lin(-110) });
      let grp = left.slice(), pt = cross(grp.map(ray));
      for (let it = 0; it < 3 && pt; it++) {
        const miss = grp.map((x) => { const d = TK.ran.dist(x.g.lat, x.g.lon, pt.lat, pt.lon), b = TK.ran.bearing(x.g.lat, x.g.lon, pt.lat, pt.lon); const off = TK.ran.angle(b, x.g.az); return { x, km: d * Math.sin((Math.min(off, 90) * Math.PI) / 180), ahead: off < 90 }; });
        const lim = Math.max(0.5, 2.5 * TK.median(miss.map((m) => m.km)));
        const keep = miss.filter((m) => m.ahead && m.km <= lim).map((m) => m.x);
        if (keep.length === grp.length || TK.uniq(keep.map((x) => x.g.site || x.cell)).length < 2) break;
        grp = keep; pt = cross(grp.map(ray));
      }
      if (!pt || !pt.ahead || TK.uniq(grp.map((x) => x.g.site || x.cell)).length < 2) break;
      hotspots.push({ id: `H${hotspots.length + 1}`, cells: grp, pt, worst: Math.max(...grp.map((x) => x.busyV)) });
      left = left.filter((x) => !grp.includes(x));
    }
    const lone = left;
    ctx.step(5, "ok", hotspots.length ? hotspots.map((h) => `${h.id}: ${h.cells.length} cells cross within ${TK.fmt(h.pt.rmsKm * 1000, 0)} m${h.pt.ahead ? "" : " (point behind a cell: check azimuths)"}`).join("; ") : "no outside-source hotspot");
    gapsReq(ds, req);
    return { cells, hotspots, lone, thr, flatDb, rMin, cNi, cDl, cUl, req, noGeo, off, from: ds.from, to: ds.to, files: ds.perFile.map((p) => p.name), cluster: "" };
  }
  function gapsReq(ds, req) { for (const [obj, gs] of TK.groupBy(ds.gaps.list, (g) => g.obj)) req.push({ what: "Missing PM intervals", node: `cell ${obj}`, window: gs.map((g) => `${TK.fmtTime(g.from)} → ${TK.fmtTime(g.to, { timeOnly: true })}`).join("; "), why: "the signatures use complete intervals only" }); }

  /* ---------- visuals ---------- */
  function mapSvg(res, w, h) {
    const placed = res.cells.filter((c) => c.g);
    const sites = Array.from(TK.groupBy(placed, (c) => c.g.site || c.cell)).map(([id, cs]) => ({ lat: cs[0].g.lat, lon: cs[0].g.lon, label: `Site ${id}`, r: 3.5, sectors: cs.map((c) => ({ az: c.g.az, bw: 60, r: 26, color: c.sig === "clean" ? "var(--green)" : SIG[c.sig].c, op: c.sig === "clean" ? 0.35 : 0.8 })) }));
    const lines = [], labels = [], points = [];
    res.hotspots.forEach((hs) => { hs.cells.forEach((c) => lines.push({ a: [c.g.lat, c.g.lon], b: [hs.pt.lat, hs.pt.lon], color: "var(--red)", w: 1.8, dash: true })); points.push({ lat: hs.pt.lat, lon: hs.pt.lon, r: 9, color: "var(--red)", op: 0.9 }); labels.push({ lat: hs.pt.lat + 0.0022, lon: hs.pt.lon, text: `Outside source · likely here (${hs.id})`, color: "var(--red)" }); });
    res.cells.filter((c) => c.sig === "pim" && c.g).forEach((c) => labels.push({ lat: c.g.lat - 0.0026, lon: c.g.lon, text: `PIM suspect · cell ${c.cell}`, color: "var(--purple)" }));
    res.cells.filter((c) => c.sig === "int" && c.g).forEach((c) => labels.push({ lat: c.g.lat - 0.0026, lon: c.g.lon, text: `Own network · cell ${c.cell}`, color: "var(--amber)" }));
    return TK.viz.map({ w: w || 760, h: h || 500, sites, lines, labels, points, extra: res.hotspots.map((hs) => [hs.pt.lat, hs.pt.lon]), legend: [{ label: "Clean", color: SIG.clean.hex }, { label: "Outside source", color: SIG.ext.hex }, { label: "PIM suspect", color: SIG.pim.hex }, { label: "Own network", color: SIG.int.hex }] }).replace(/(<text [^>]*style=")/g, "$1paint-order:stroke;stroke:var(--mapbg);stroke-width:5px;stroke-linejoin:round;");
  }
  function profSvg(res) {
    const pick = (k) => res.cells.filter((c) => c.sig === k).sort((a, b) => b.busyV - a.busyV)[0];
    const ser = [["ext", "outside source"], ["pim", "PIM suspect"], ["int", "own network"]].map(([k, t]) => [pick(k), t, k]).filter((x) => x[0]);
    const clean = res.cells.filter((c) => c.sig === "clean")[0]; if (clean) ser.push([clean, "clean", "clean"]);
    return TK.viz.line(ser.map(([c, t, k]) => ({ name: `${t} · ${c.cell}`, values: c.prof, color: SIG[k].c, dash: k === "clean" })), Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`), { ylabel: "Uplink interference by hour of day · dBm per PRB", limit: { v: res.thr, label: `your ${res.thr} dBm` }, h: 300 });
  }
  function scatterSvg(c) {
    const w = 760, h = 300, L = 56, R = 16, T = 26, B = 40;
    const pts = c._pts || []; if (!pts.length) return "";
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]); const x0 = 0, x1 = 100, y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
    const X = (v) => L + ((w - L - R) * (v - x0)) / (x1 - x0), Y = (v) => T + (h - T - B) * (1 - (v - y0) / (y1 - y0 || 1));
    let s = ""; for (let v = y0; v <= y1; v += Math.max(1, Math.round((y1 - y0) / 5))) s += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end" class="vs">${v}</text>`;
    [0, 25, 50, 75, 100].forEach((v) => (s += `<text x="${X(v)}" y="${h - B + 16}" text-anchor="middle" class="vs">${v} %</text>`));
    pts.forEach((p) => (s += `<circle cx="${X(p[0]).toFixed(1)}" cy="${Y(p[1]).toFixed(1)}" r="2.2" fill="var(--purple)" opacity="0.35"/>`));
    const lr = TK.linreg(xs, ys); s += `<line x1="${X(0)}" y1="${Y(lr.intercept)}" x2="${X(100)}" y2="${Y(lr.intercept + lr.slope * 100)}" stroke="var(--red)" stroke-width="2.5"/>`;
    s += `<text x="${L}" y="14" class="vs">Uplink interference, dBm per PRB · cell ${c.cell}</text><text x="${(L + w - R) / 2}" y="${h - 6}" text-anchor="middle" class="vs">Own downlink load · correlation r = ${TK.fmt(c.rOwn, 2)} · +${TK.fmt(lr.slope * 10, 1)} dB per 10 % load</text>`;
    return TK.viz.svg(w, h, s);
  }
  function render(res, el) {
    const n = (k) => res.cells.filter((c) => c.sig === k).length; const pim = res.cells.filter((c) => c.sig === "pim").sort((a, b) => b.pOwn - a.pOwn);
    el.append(TK.ui.tiles([
      { k: "Raised cells", v: String(res.cells.length - n("clean")), d: `at or above ${res.thr} dBm at busy hour`, state: res.cells.length - n("clean") ? "warn" : "good" },
      { k: "Outside source", v: String(res.hotspots.length), d: res.hotspots.length ? `${TK.sum(res.hotspots.map((h) => h.cells.length))} cells point at ${res.hotspots.length === 1 ? "it" : "them"}${res.lone.length ? ` · ${res.lone.length} more raised, not located` : ""}` : "none", state: res.hotspots.length ? "bad" : "good" },
      { k: "PIM suspects", v: String(n("pim")), d: pim.length ? pim.map((c) => c.cell).join(", ") : "none", state: n("pim") ? "bad" : "good" },
      { k: "Own network", v: String(n("int")), d: "to tuning, not to the field", state: n("int") ? "warn" : "good" },
    ]));
    const ms = mapSvg(res); el.appendChild(cardT("Interference map · busy hour", ms, { svg: ms, png: "Interference_Map", src: "each sector coloured by its signature · dashed: bearings to the estimated source" }));
    const ps = profSvg(res); el.appendChild(cardT("Three signatures by hour of day", ps, { svg: ps, png: "Interference_Signatures", src: "flat even at night: outside · tracks own load: PIM · tracks neighbours: own network" }));
    if (pim[0]) { const S = res.cells.find((c) => c === pim[0]); const sc = scatterSvg(S); if (sc) el.appendChild(cardT(`PIM signature · cell ${S.cell}`, sc, { svg: sc, png: "PIM_Signature", src: `partial correlation with own load ${TK.fmt(S.pOwn, 2)}, with neighbours ${TK.fmt(S.pNbr, 2)}`, note: S.al.length ? `${S.al.length} RF alarm(s) on this radio in the window: ${TK.uniq(S.al.map((a) => a.name)).join(", ")}.` : "" })); }
    el.appendChild(cardT("Cells ranked", TK.ui.table(["Cell", "Busy hour", "Night 02–05", "Flat by", "Partial r, own load", "Partial r, neighbours", "Signature", "RF alarms"], res.cells.filter((c) => c.sig !== "clean").sort((a, b) => b.busyV - a.busyV).map((c) => [c.cell, `${TK.fmt(c.busyV, 1)} dBm`, `${TK.fmt(c.nightV, 1)} dBm`, `${TK.fmt(nz(c.flat), 1)} dB`, TK.fmt(nz(c.pOwn), 2), TK.fmt(nz(c.pNbr), 2), TK.ui.pill(SIG[c.sig].t, c.sig === "ext" ? "red" : c.sig === "pim" ? "navy" : "amber"), c.al.length ? String(c.al.length) : "–"]))));
    if (res.req.length) el.appendChild(TK.ui.findings(res.req.map((r) => ({ t: `Requested: ${r.what}`, x: `${r.node} · ${r.window} · ${r.why}`, tone: "amber" }))));
  }

  /* ---------- deliverables ---------- */
  function briefDoc(res, hs) {
    const cs = hs.cells; const ser = cs.map((c, i) => ({ name: `cell ${c.cell}`, values: c.prof, color: TK.viz.PAL[i % TK.viz.PAL.length] }));
    return { title: `Hotspot brief · ${hs.id}`, subtitle: `Outside source · ${cs.length} cells · estimated ${TK.fmt(hs.pt.lat, 5)}, ${TK.fmt(hs.pt.lon, 5)}`, meta: TK.reportMeta(TK.S.ctx, [["Built from", res.files.join(", ")], ["Window", `${TK.fmtTime(res.from)} → ${TK.fmtTime(res.to)}`]]), blocks: [
      { h: "Evidence" }, { table: { headers: ["Cell", "Azimuth", "Busy hour", "Night 02–05", "Flat by", "r own load"], rows: cs.map((c) => [c.cell, `${Math.round(c.g.az)}°`, `${TK.fmt(c.busyV, 1)} dBm`, `${TK.fmt(c.nightV, 1)} dBm`, `${TK.fmt(c.flat, 1)} dB`, TK.fmt(c.pOwn, 2)]) } },
      { svg: TK.viz.line(ser, Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`), { ylabel: "Uplink interference by hour of day · dBm per PRB", limit: { v: res.thr, label: `${res.thr} dBm` }, h: 260 }), caption: "Flat through the night: the source does not follow your traffic" },
      { h: "Bearing" }, { p: `The azimuths of the ${cs.length} cells cross ${hs.pt.ahead ? "in front of every one of them" : "at a point behind at least one cell: check its azimuth"}, at ${TK.fmt(hs.pt.lat, 5)}, ${TK.fmt(hs.pt.lon, 5)}, with the rays passing within ${TK.fmt(hs.pt.rmsKm * 1000, 0)} m of it (root mean square). The estimate assumes the configured azimuths are right.` },
      { svg: mapSvg(res, 760, 420), caption: "Dashed lines: the bearings that cross on the estimated source" },
      { h: "Next step" }, { bullets: ["Take a spectrum analyser with a directional antenna to the estimated point and sweep the uplink band of these cells.", "If the source is outside your network, report it to the spectrum regulator with this brief and the sweep.", "Recheck the busy-hour and night values a week after the source is removed."] },
    ] };
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-05", name: "Interference Hunter", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Finds the cells with high uplink interference and says what kind it is: a source outside your network, a bad connector or antenna (PIM), or your own neighbouring cells. For an outside source it also estimates where to search.",
    intro: "Load two weeks of 15-minute counters with the uplink interference and the load, and the position and azimuth of each cell. Interference that rises with the cell's own downlink load points to PIM, and interference that follows the neighbours' load comes from your own network. When it is as high at three in the morning as in the evening, the source is outside.",
    inputs: [
      { id: "pm", name: "PM counter files · 15-minute", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV: time, cell, average uplink interference in dBm per resource block, downlink load and uplink load in percent", accept: ".xml,.csv,.xlsx,.zip,.gz,.txt" },
      { id: "cfg", name: "Cell configuration export", get: "OSS bulk CM export, same OSS", fmt: "CSV or Excel: cell, site, latitude, longitude, azimuth", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "al", name: "Alarm history", get: "OSS fault management export", fmt: "CSV: time raised, object, severity, alarm name. Alarms about antennas and radio units are shown beside a PIM suspect.", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "thr", name: "Raised level", get: "Your interference policy", fmt: "A cell is raised when its busy-hour interference reaches this.", field: { type: "number", value: -108, unit: "dBm", step: 1, sample: true } },
      { id: "flat", name: "Night flatness", get: "Your interference policy", fmt: "An outside source may differ by at most this much between night and busy hour.", field: { type: "number", value: 3, unit: "dB", step: 0.5, min: 0.5, sample: true } },
      { id: "r", name: "Correlation that counts", get: "Your interference policy", fmt: "From 0 to 1: how closely interference must follow the cell's own load to be called PIM. For the neighbours' load, 0.1 less is enough.", field: { type: "number", value: 0.6, unit: "", step: 0.05, min: 0.1, sample: true } },
    ],
    steps: ["Integrity check", "Gaps listed", "Time to UTC", "Cells placed", "Signatures matched", "Bearings crossed"],
    miss: "Missing intervals are left out and listed with the cell and the hours. Without positions, no neighbour load can be compared and no source can be located.",
    sample, run: runTidy, render: renderTidy,
    who: "For radio engineers and the field teams they send out.",
    limits: ["The estimated position is where the azimuths cross. It is a place to start the search, not the address of the source.", "A sector sees about 60 degrees or more, and a wrong azimuth in the configuration moves the point.", "The PIM test looks at load only. A site measurement with a PIM analyser has to confirm it before parts are changed.", "The night is 02:00 to 05:00 in the time zone of your files, and a cell is flat when the night is within 2 dB of your raised level."],
    sources: ["The three kinds are told apart by partial correlation, a standard statistical method; every level is your setting."],
    facts: (r) => { const of = (k) => r.cells.filter((c) => c.sig === k).map((c) => c.cell).sort().join(", "), w = r.cells.slice().sort((a, b) => b.busyV - a.busyV)[0], h = r.hotspots[0], r4 = (v) => Math.round(v * 1e4) / 1e4; return { cells: r.cells.length, raised: r.cells.filter((c) => c.sig !== "clean").length, outside: of("ext"), pim: of("pim"), own_network: of("int"), unclear: of("unclear"), worst_cell: w.cell, worst_busy_dbm: w.busyV, worst_night_dbm: w.nightV, pim_strength: Math.max(0, ...r.cells.filter((c) => c.sig === "pim").map((c) => c.pOwn)), hotspots: r.hotspots.length, hotspot_cells: h ? h.cells.map((c) => c.cell).sort().join(", ") : "", source_lat: h ? r4(h.pt.lat) : 0, source_lon: h ? r4(h.pt.lon) : 0 }; },
    verdict: (r) => {
      const of = (k) => r.cells.filter((c) => c.sig === k), all = r.cells.filter((c) => c.sig !== "clean"), e = of("ext"), p = of("pim"), i = of("int"), u = of("unclear"), h = r.hotspots[0], names = (xs) => `${xs.length === 1 ? "cell" : "cells"} ${xs.slice(0, 4).map((c) => c.cell).join(", ")}${xs.length > 4 ? ` and ${xs.length - 4} more` : ""}`, cap = (t) => t[0].toUpperCase() + t.slice(1);
      if (!all.length) return `None of the ${r.cells.length} cells reaches ${r.thr} dBm at busy hour.`;
      return `<b>${all.length} of ${r.cells.length} cells</b> ${all.length === 1 ? "has" : "have"} raised uplink interference.${e.length ? ` ${e.length === all.length ? "It" : `On ${e.length} of them it`} comes from <b>outside your network</b>${h ? `; ${h.cells.length} point at one place, near ${TK.fmt(h.pt.lat, 4)}, ${TK.fmt(h.pt.lon, 4)}` : ", and the place cannot be estimated from these cells"}.` : ""}${p.length ? ` ${cap(names(p))} ${p.length === 1 ? "needs" : "need"} a rigger for a PIM check.` : ""}${i.length ? ` ${cap(names(i))} ${i.length === 1 ? "is" : "are"} disturbed by your own neighbouring cells.` : ""}${u.length ? ` ${cap(names(u))} ${u.length === 1 ? "fits" : "fit"} none of the three kinds.` : ""}`;
    },
    deliver: [
      { name: "Interference_Map", fmt: ["png", "kml"], desc: "Every sector coloured by the kind of interference, with the directions to the estimated source.", make: async (res, f) => { if (f === "png") return { filename: TK.fileName("Interference_Map", "png"), data: (await pngT(mapSvg(res, 1100, 760), "png", 2)).bytes }; const styles = Object.keys(SIG).map((k) => ({ id: k, color: SIG[k].hex, width: 3 })); return { filename: TK.fileName("Interference_Map", "kml"), data: TK.geo.kml("Uplink interference", { styles, polys: res.cells.filter((c) => c.g).map((c) => ({ name: `Cell ${c.cell} · ${SIG[c.sig].t}`, desc: `busy hour ${TK.fmt(c.busyV, 1)} dBm, night ${TK.fmt(c.nightV, 1)} dBm`, style: c.sig, coords: TK.geo.sector(c.g.lat, c.g.lon, c.g.az, 60, 0.45) })), lines: res.hotspots.flatMap((hs) => hs.cells.map((c) => ({ name: `${hs.id} bearing from ${c.cell}`, style: "ext", coords: [[c.g.lat, c.g.lon], [hs.pt.lat, hs.pt.lon]] }))), points: res.hotspots.map((hs) => ({ name: `${hs.id} · outside source, likely here`, lat: hs.pt.lat, lon: hs.pt.lon, style: "ext" })) }) }; } },
      { name: "PIM_Suspects_Ranked", fmt: ["xlsx"], desc: "The cells a rigger should inspect, strongest evidence first, and all raised cells.", make: async (res) => xlsxT([{ name: "PIM suspects", headers: ["Cell", "Partial r, own load", "Partial r, neighbours", "dB per 10 % own load", "Busy hour (dBm)", "Night (dBm)", "RF alarms", "Inspect"], rows: res.cells.filter((c) => c.sig === "pim").sort((a, b) => b.pOwn - a.pOwn).map((c) => [c.cell, r3(c.pOwn), r3(c.pNbr), r3(c.slope), r3(c.busyV), r3(c.nightV), c.al.map((a) => a.name).join("; "), "jumpers and connectors on the antenna path, then diplexers, combiners and the antenna itself; clean or replace and remeasure"]) }, { name: "All raised cells", headers: ["Cell", "Signature", "Busy hour (dBm)", "Night (dBm)", "Flat by (dB)", "Partial r own", "Partial r neighbours"], rows: res.cells.filter((c) => c.sig !== "clean").map((c) => [c.cell, SIG[c.sig].t, r3(c.busyV), r3(c.nightV), r3(c.flat), r3(c.pOwn), r3(c.pNbr)]) }, { name: "Built from", headers: ["PM file", "Interference counter", "Load counters"], rows: res.files.map((f) => [f, res.cNi, [res.cDl, res.cUl].filter(Boolean).join(", ")]) }], { title: "PIM suspects" }) },
      { name: "Hotspot_Brief", fmt: ["pdf"], desc: "The strongest outside source on paper: cells, hourly curves, position and what to do on site.", make: async (res, f) => { const hs = res.hotspots[0]; if (!hs) return { filename: TK.fileName("Hotspot_Brief", f), data: await docT({ title: "Hotspot brief", subtitle: "No outside-source hotspot in this window", meta: TK.reportMeta(TK.S.ctx), blocks: [{ p: "No group of cells shows a flat, raised night-time interference with crossing bearings." }] }, f) }; return { filename: TK.fileName(`Hotspot_Brief_${hs.id}`, f), data: await docT(briefDoc(res, hs), f) }; } },
    ],
    money: { terms: [{ id: "a", label: "Trips avoided" }, { id: "b", label: "Cost per trip" }, { id: "c", label: "Days saved" }, { id: "d", label: "Revenue per cell-day" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Return per quarter", note: "The cost of a site trip and the revenue of a cell come from your finance team. The trips avoided are the raised cells that need no rigger." },
    tech: [
      "When uplink throughput is poor on a group of cells and it is not clear whether to send a rigger or a tuning engineer.",
      "To prepare a drive with a spectrum analyser: you leave with a point on the map to start from.",
      "To give the spectrum regulator the measured curves and the position in one document.",
      "After antenna work, to see that a cell no longer reacts to its own load.",
    ],
  });
  const r3 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 + 0 : "");
})();
