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
/* OP-06 Overshoot Finder */
(function () {
  // metres for one timing advance unit, there and back at the speed of light: LTE 16 Ts (TS 36.213), NR the same divided by 2 for each doubling of the subcarrier spacing (TS 38.213), GSM one bit period of 48/13 microseconds (TS 45.010)
  const LS = 299792458, TA = (16 / 30.72e6) * LS / 2, STEP_M = { LTE: TA, "NR-15": TA, "NR-30": TA / 2, "NR-60": TA / 4, "NR-120": TA / 8, GSM: ((48 / 13) * 1e-6 * LS) / 2 };
  const BINS = [[0, 1], [2, 3], [4, 5], [6, 7], [8, 11], [12, 15], [16, 23], [24, 31], [32, 47], [48, 63], [64, 95], [96, 127], [128, 255]];

  /* ---------- sample: 10 sites, 30 LTE cells, 14 days of busy-hour TA, illustrative ---------- */
  function sample() {
    const rnd = TK.ran.rnd(83), lat0 = -1.9501, lon0 = 30.1189;
    const ids = [52, 55, 61, 58, 47, 49, 63, 66, 44, 69];
    const raw = TK.geo.sampleSites(lat0, lon0, 10, 5); const sites = ids.map((id, i) => ({ id, lat: raw[i].lat, lon: raw[i].lon, h: 24 + ((i * 7) % 18) }));
    const cells = []; sites.forEach((s, i) => [1, 2, 3].forEach((k) => cells.push({ cell: `${s.id}0${k}`, site: s.id, lat: s.lat, lon: s.lon, h: s.h, az: ((k - 1) * 120 + ((i * 29) % 50) + 20) % 360, mt: 2, et: 2 + ((i + k) % 4) })));
    // cell 5203 looks across the cluster with almost no tilt: its users reach 4 km out
    const ov = cells.find((c) => c.cell === "5203"), far = sites.slice().sort((a, b) => TK.ran.dist(ov.lat, ov.lon, b.lat, b.lon) - TK.ran.dist(ov.lat, ov.lon, a.lat, a.lon))[0];
    ov.az = Math.round(TK.ran.bearing(ov.lat, ov.lon, far.lat, far.lon)); ov.mt = 0; ov.et = 1; ov.h = 38;
    const mild = cells.find((c) => c.cell === "6102"); mild.mt = 0; mild.et = 2;
    const rows = ["date,cell,ta_index_from,ta_index_to,samples"];
    for (let d = 0; d < 14; d++) {
      const day = new Date(Date.UTC(2026, 8, 27) + d * 86400000).toISOString().slice(0, 10);
      for (const c of cells) {
        const front = sites.filter((s) => s.id !== c.site).map((s) => ({ d: TK.ran.dist(c.lat, c.lon, s.lat, s.lon), a: TK.ran.angle(TK.ran.bearing(c.lat, c.lon, s.lat, s.lon), c.az) })).filter((x) => x.a <= 60).sort((a, b) => a.d - b.d);
        const ref = front.length ? TK.median(front.slice(0, 3).map((x) => x.d)) : 1.5;
        const n = Math.round(9000 + 3000 * rnd());
        const share = (km) => { // where the connections are, by distance
          let p = Math.exp(-Math.pow((km - 0.35 * ref) / (0.32 * ref), 2)) + 0.25 * Math.exp(-km / (0.6 * ref));
          if (c.cell === "5203") p += 0.85 * Math.exp(-Math.pow((km - 4.0) / 0.55, 2)) + 0.25 * Math.exp(-Math.pow((km - 2.4) / 0.6, 2));
          if (c.cell === "6102") p += 0.28 * Math.exp(-Math.pow((km - 1.25 * ref) / (0.3 * ref), 2));
          return p;
        };
        const ws = BINS.map(([a, b]) => { const km0 = (a * 78.12) / 1000, km1 = ((b + 1) * 78.12) / 1000; let s = 0; for (let k = 0; k < 6; k++) s += share(km0 + ((k + 0.5) * (km1 - km0)) / 6); return (s * (km1 - km0)) / 6; });
        const tot = TK.sum(ws);
        BINS.forEach(([a, b], i) => rows.push(`${day},${c.cell},${a},${b},${Math.round((n * ws[i]) / tot * (0.9 + 0.2 * rnd()))}`));
      }
    }
    const plan = ["site,cell,latitude,longitude,height,azimuth,mechanical_tilt,electrical_tilt,vertical_beamwidth,technology"].concat(cells.map((c) => `${c.site},${c.cell},${c.lat},${c.lon},${c.h},${c.az},${c.mt},${c.et},7,LTE`)).join("\n");
    return { ta: [{ name: "ta_distribution_busy_hours_14d.csv", data: rows.join("\n") }], geo: [{ name: "planning_sites_antennas.csv", data: plan }] };
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const beyond = o.share > 0 ? o.share : 15, vbwDef = o.vbw > 0 ? o.vbw : 7, maxT = o.maxt > 0 ? o.maxt : 4;
    if (!(F.ta || []).length) ctx.fail("The timing advance distribution is needed: distances are read from it.", [{ what: "Timing advance distribution", how: "Switch on the TA (or propagation delay) distribution measurement in the OSS and export two weeks of busy hours per cell, as CSV or Excel." }]);
    if (!(F.geo || []).length) ctx.fail("Site and antenna data are needed: neighbour distances and tilts come from them.", [{ what: "Site and antenna data", how: "Planning tool export (Atoll, Planet, Asset): cell, coordinates, height, azimuth and tilts." }]);
    ctx.step(0, "run");
    const G = await TK.geo.loadCells(ctx, F.geo); const geo = new Map(G.cells.map((c) => [TK.ran.cid(c.cell), c]));
    // vertical beamwidth and technology from the planning export when present
    const extra = new Map(); for (const f of F.geo) { const tb = await f.table(); const ci = tb.idx([/^(cell|cell[ _]?(id|name))$/i, /cell/i]), vi = tb.idx([/vertical[ _]?beam|vbw|v[ _]?bw/i]), ti = tb.idx([/^(tech|technology|rat)$/i]), si = tb.idx([/scs|subcarrier|numerology/i]); tb.rows.forEach((r) => extra.set(TK.ran.cid(r[ci]), { vbw: vi >= 0 ? TK.num(r[vi]) : NaN, tech: ti >= 0 ? String(r[ti]).toUpperCase() : "LTE", scs: si >= 0 ? TK.num(r[si]) : NaN })); }
    // TA distribution: long (cell, from, to, samples) or wide (one column per bin with its range in the name)
    const hist = new Map(); let days = new Set(), fmt = "";
    for (const f of await TK.ran.expand(ctx, F.ta)) {
      const tb = await f.table(); const ci = tb.idx([/^(cell|cell[ _]?(id|name)|object)$/i, /cell/i]), fi = tb.idx([/from|start|low|min/i]), ti = tb.idx([/(^|_)to($|_)|end|high|max/i]), si = tb.idx([/samples|count|connections|value/i]), di = tb.idx([/^(date|day|time|start[ _]?time)$/i]);
      const meters = fi >= 0 && /(_m|meter|metre|distance)/i.test(tb.headers[fi]);
      if (ci >= 0 && fi >= 0 && ti >= 0 && si >= 0) {
        fmt = meters ? "distance bins" : "TA index bins";
        tb.rows.forEach((r) => { const c = TK.ran.cid(r[ci]); const a = TK.num(r[fi]), b = TK.num(r[ti]), n = TK.num(r[si]); if (!Number.isFinite(a) || !Number.isFinite(n)) return; let h = hist.get(c); if (!h) hist.set(c, (h = new Map())); const k = `${a}|${b}`; h.set(k, (h.get(k) || 0) + n); if (di >= 0) days.add(String(r[di]).slice(0, 10)); });
        hist.metersOf = meters;
      } else {
        const bins = tb.headers.map((hd, i) => { const m = /(\d+)\D+(\d+)\D*$/.exec(hd); return m && i !== ci ? { i, a: Number(m[1]), b: Number(m[2]) } : null; }).filter(Boolean);
        if (ci < 0 || !bins.length) { ctx.log(`${f.name}: no cell column or no bin ranges in the column names`, "w"); continue; }
        fmt = "TA index bins (from column names)";
        tb.rows.forEach((r) => { const c = TK.ran.cid(r[ci]); let h = hist.get(c); if (!h) hist.set(c, (h = new Map())); bins.forEach((bn) => { const k = `${bn.a}|${bn.b}`; h.set(k, (h.get(k) || 0) + (TK.num(r[bn.i]) || 0)); }); if (di >= 0) days.add(String(r[di]).slice(0, 10)); });
      }
    }
    if (!hist.size) ctx.fail("No timing advance distribution could be read.", [{ what: "TA distribution per cell", how: "Long format (cell, TA from, TA to, samples) or one column per TA range; switch on the timing advance measurement in the OSS if it is not exported." }]);
    ctx.step(0, "ok", `${hist.size} cell(s) with a TA distribution (${fmt}), ${geo.size} cell(s) in the planning export${days.size ? `, ${days.size} day(s)` : ""}`);
    ctx.step(1, "ok", "busy hours as exported: the distribution is summed over them");
    // bins to distance with each cell's technology step
    const stepOf = (c) => { const e = extra.get(c) || {}; if (/NR|5G/.test(e.tech || "")) return STEP_M["NR-" + (e.scs || 30)] || STEP_M["NR-30"]; if (/GSM|2G/.test(e.tech || "")) return STEP_M.GSM; return STEP_M.LTE; };
    ctx.step(2, "ok", `TA units to metres: ${TK.uniq(Array.from(hist.keys()).map((c) => `${TK.fmt(stepOf(c), 2)} m`)).join(", ")} per unit by technology`);
    const cells = [];
    for (const [c, h] of hist) {
      const g = geo.get(c); const st = stepOf(c);
      const bins = Array.from(h.entries()).map(([k, n]) => { const [a, b] = k.split("|").map(Number); return hist.metersOf ? { km0: a / 1000, km1: b / 1000, n } : { km0: (a * st) / 1000, km1: ((b + 1) * st) / 1000, n }; }).sort((x, y) => x.km0 - y.km0);
      const tot = TK.sum(bins.map((b) => b.n)); if (!tot) continue;
      const q = (p) => { let acc = 0; for (const b of bins) { if (acc + b.n >= p * tot) return b.km0 + ((p * tot - acc) / Math.max(b.n, 1e-9)) * (b.km1 - b.km0); acc += b.n; } return bins[bins.length - 1].km1; };
      let front = [], ref = NaN;
      if (g) { front = G.cells.filter((x) => x.site !== g.site).map((x) => ({ site: x.site, d: TK.ran.dist(g.lat, g.lon, x.lat, x.lon), a: TK.ran.angle(TK.ran.bearing(g.lat, g.lon, x.lat, x.lon), g.az) })).filter((x) => x.a <= 60); front = Array.from(TK.groupBy(front, (x) => x.site)).map(([s, xs]) => xs[0]).sort((a, b) => a.d - b.d); ref = front.length ? TK.median(front.slice(0, 3).map((x) => x.d)) : NaN; }
      const beyondShare = Number.isFinite(ref) ? TK.sum(bins.map((b) => (b.km1 <= ref ? 0 : b.km0 >= ref ? b.n : (b.n * (b.km1 - ref)) / (b.km1 - b.km0)))) / tot : NaN;
      const e = extra.get(c) || {};
      cells.push({ cell: c, g, bins, tot, p50: q(0.5), p90: q(0.9), p95: q(0.95), ref, front: front.slice(0, 4), beyond: beyondShare, vbw: Number.isFinite(e.vbw) ? e.vbw : vbwDef, tilt: g && Number.isFinite(g.tilt) ? g.tilt : NaN, h: g && Number.isFinite(g.h) ? g.h : NaN });
    }
    ctx.step(3, "ok", `nearest sites in front of each cell, within 60° of its azimuth: median ${TK.fmt(TK.median(cells.map((c) => c.ref).filter(Number.isFinite)), 2)} km`);
    // overshoot and the tilt that puts the upper -3 dB edge of the beam on the intended edge (geometric estimate)
    for (const c of cells) {
      c.over = Number.isFinite(c.beyond) && 100 * c.beyond >= beyond && c.p90 > c.ref;
      if (!c.over || !Number.isFinite(c.h) || !Number.isFinite(c.tilt)) continue;
      const edge = 0.9 * c.ref, deg = (r) => (r * 180) / Math.PI;
      const want = deg(Math.atan(c.h / (edge * 1000))) + c.vbw / 2;
      const need = Math.round((want - c.tilt) * 2) / 2; if (need < 0.5) { c.enough = true; continue; }   // the beam already points inside the wanted edge: more tilt is not the answer
      c.prop = Math.min(maxT, need);
      const upper = c.tilt + c.prop - c.vbw / 2; c.edgeNow = c.tilt - c.vbw / 2 > 0 ? c.h / Math.tan(((c.tilt - c.vbw / 2) * Math.PI) / 180) / 1000 : Infinity; c.edgeNew = upper > 0 ? c.h / Math.tan((upper * Math.PI) / 180) / 1000 : Infinity;
    }
    const over = cells.filter((c) => c.over).sort((a, b) => b.beyond - a.beyond);
    ctx.step(4, over.length ? "warn" : "ok", `${over.length} overshooter(s): ${over.slice(0, 4).map((c) => `${c.cell} ${TK.fmt(100 * c.beyond, 0)} % beyond its neighbours`).join(", ") || "none"}`);
    ctx.step(5, "ok", over.length ? `${over.filter((c) => c.prop).length} tilt candidate(s), capped at ${maxT}° per change` : "no tilt proposed");
    return { cells, over, beyond, vbwDef, maxT, days: days.size, fmt };
  }

  /* ---------- visuals ---------- */
  function histSvg(c, w, h) {
    w = w || 760; h = h || 280; const L = 50, R = 14, T = 40, B = 40; const maxKm = Math.max(c.p95 * 1.15, c.ref * 1.6, ...c.front.map((f) => f.d * 1.1)), X = (km) => L + ((w - L - R) * Math.min(km, maxKm)) / maxKm;
    const dens = c.bins.map((b) => (b.n / c.tot) / Math.max(b.km1 - b.km0, 1e-6)); const ym = Math.max(...dens), Y = (v) => T + (h - T - B) * (1 - v / ym);
    let s = "";
    c.bins.forEach((b, i) => { if (b.km0 >= maxKm) return; s += `<rect x="${X(b.km0) + 1}" y="${Y(dens[i])}" width="${Math.max(1, X(b.km1) - X(b.km0) - 2)}" height="${h - B - Y(dens[i])}" fill="${b.km0 >= c.ref ? "var(--red)" : "var(--teal)"}" opacity="${b.km0 >= c.ref ? 0.85 : 0.7}"/>`; });
    for (let k = 0; k <= maxKm; k += maxKm > 6 ? 2 : maxKm > 3 ? 1 : 0.5) s += `<text x="${X(k)}" y="${h - B + 16}" text-anchor="middle" class="vs">${TK.fmt(k, k % 1 ? 1 : 0)} km</text>`;
    if (Number.isFinite(c.ref)) s += `<line x1="${X(c.ref)}" x2="${X(c.ref)}" y1="${T - 6}" y2="${h - B}" stroke="var(--navy)" stroke-width="2" stroke-dasharray="6 4"/><text x="${X(c.ref) - 4}" y="${T - 12}" text-anchor="end" class="vs" fill="var(--navy)">first-tier neighbours ${TK.fmt(c.ref, 1)} km</text>`;
    let lastX = -1e9, row = 0; c.front.slice(0, 3).forEach((f) => { const x = X(f.d); row = x - lastX < 60 ? row + 1 : x < X(c.ref) && x + 60 > X(c.ref) ? 1 : 0; lastX = x; s += `<path d="M${x - 5},${T + 4} l5,8 l5,-8 z" fill="var(--navy)"/><text x="${x + 7}" y="${T + 13 + row * 14}" class="vs" style="paint-order:stroke;stroke:var(--surface);stroke-width:5px;stroke-linejoin:round">Site ${f.site}</text>`; });
    s += `<text x="${w - R}" y="${T + 40}" text-anchor="end" class="vl" fill="var(--red)">${TK.fmt(100 * c.beyond, 0)} % of connections beyond</text><text x="${L}" y="${h - 4}" class="vs">Share of connections per km, from timing advance · cell ${c.cell} · p90 ${TK.fmt(c.p90, 1)} km</text>`;
    return TK.viz.svg(w, h, s);
  }
  function rankSvg(res) { return TK.viz.bars(res.cells.filter((c) => Number.isFinite(c.beyond)).sort((a, b) => b.beyond - a.beyond).slice(0, 8).map((c) => ({ label: `Cell ${c.cell}`, sub: `p90 ${TK.fmt(c.p90, 1)} km · neighbours ${TK.fmt(c.ref, 1)} km`, value: 100 * c.beyond, text: `${TK.fmt(100 * c.beyond, 0)} %`, color: c.over ? "var(--red)" : "var(--teal)", tag: c.over ? (c.prop ? `+${TK.fmt(c.prop, 1)}° tilt` : "overshoot") : "", tagColor: "var(--red)", focus: c === res.over[0] })), { max: 100, lw: 260, vw: 60, tagw: 110 }); }
  function mapSvg(res, w, h) {
    const sites = Array.from(TK.groupBy(res.cells.filter((c) => c.g), (c) => c.g.site)).map(([id, cs]) => ({ lat: cs[0].g.lat, lon: cs[0].g.lon, label: `Site ${id}`, r: 3.5, sectors: cs.map((c) => ({ az: c.g.az, bw: 60, r: 16, color: c.over ? "var(--red)" : "var(--teal)", op: c.over ? 0.85 : 0.35 })) }));
    const lines = [], labels = [], points = [];
    res.over.slice(0, 3).forEach((c) => {
      const end = (km) => [c.g.lat + (km / 110.574) * Math.cos((c.g.az * Math.PI) / 180), c.g.lon + (km / (111.32 * Math.cos((c.g.lat * Math.PI) / 180))) * Math.sin((c.g.az * Math.PI) / 180)];
      const now = end(c.p90), nw = end(Math.min(c.edgeNew, c.p90));
      lines.push({ a: [c.g.lat, c.g.lon], b: now, color: "var(--red)", w: 3 }); points.push({ lat: now[0], lon: now[1], r: 6, color: "var(--red)" });
      // labels hang off the end points, away from the site and from each other
      const east = Math.sin((c.g.az * Math.PI) / 180) >= 0;
      labels.push({ lat: now[0], lon: now[1], text: `Cell ${c.cell}: 90 % within ${TK.fmt(c.p90, 1)} km`, color: "var(--red)", anchor: east ? "start" : "end", dx: east ? 10 : -10, dy: -8 });
      if (c.prop && Number.isFinite(c.edgeNew)) { points.push({ lat: nw[0], lon: nw[1], r: 6, color: "var(--green)" }); labels.push({ lat: nw[0], lon: nw[1], text: `+${TK.fmt(c.prop, 1)}° tilt: edge at about ${TK.fmt(c.edgeNew, 1)} km`, color: "var(--green)", anchor: east ? "start" : "end", dx: east ? 10 : -10, dy: 20 }); }
    });
    return TK.viz.map({ w: w || 760, h: h || 480, sites, lines, labels, points, legend: [{ label: "Overshooter", color: "#C8322C" }, { label: "Within its neighbours", color: "var(--teal)" }, { label: "Expected edge", color: "var(--green)" }] }).replace(/(<text [^>]*style=")/g, "$1paint-order:stroke;stroke:var(--mapbg);stroke-width:5px;stroke-linejoin:round;");
  }
  function render(res, el) {
    const o0 = res.over[0];
    el.append(TK.ui.tiles([
      { k: "Overshooters", v: String(res.over.length), d: `${res.beyond} % or more of connections beyond the first-tier neighbours`, state: res.over.length ? "bad" : "good" },
      { k: "Worst", v: o0 ? `Cell ${o0.cell}` : "–", d: o0 ? `${TK.fmt(100 * o0.beyond, 0)} % beyond ${TK.fmt(o0.ref, 1)} km · p90 ${TK.fmt(o0.p90, 1)} km` : "", state: o0 ? "bad" : "none" },
      { k: "Tilt candidates", v: String(res.over.filter((c) => c.prop).length), d: `capped at ${res.maxT}° per change`, state: "warn" },
      { k: "Cells screened", v: String(res.cells.length), d: res.days ? `${res.days} days of busy hours` : "busy hours as exported", state: "info" },
    ]));
    if (o0) { const hs = histSvg(o0); el.appendChild(cardT(`Cell ${o0.cell} · where its connections come from`, hs, { svg: hs, png: `Distance_Histogram_${o0.cell}`, src: "timing advance, busy hours", note: o0.prop ? `Proposed: +${TK.fmt(o0.prop, 1)}° downtilt (from ${TK.fmt(o0.tilt, 1)}° to ${TK.fmt(o0.tilt + o0.prop, 1)}°, ${TK.fmt(o0.h, 0)} m antenna, ${o0.vbw}° vertical beam): ${Number.isFinite(o0.edgeNew) ? `the upper −3 dB edge of the beam moves to about ${TK.fmt(o0.edgeNew, 1)} km` : "the upper −3 dB edge of the beam still points at the horizon, so a second step is needed"}. This is geometry over flat ground: measure again after the change.` : "" })); }
    const ms = mapSvg(res); el.appendChild(cardT("Reach now and expected edge", ms, { svg: ms, png: "Expected_Footprints", src: "red: distance that holds 90 % of the connections · green: expected edge after the tilt" }));
    const rs = rankSvg(res); el.appendChild(cardT("Cells by share of connections beyond their neighbours", rs, { svg: rs, png: "Overshoot_Ranking" }));
    el.appendChild(cardT("Overshooters and tilt proposals", TK.ui.table(["Cell", "Neighbours at", "p50", "p90", "Beyond", "Height", "Tilt now", "Proposed", "Expected edge"], res.over.map((c) => [c.cell, `${TK.fmt(c.ref, 2)} km`, `${TK.fmt(c.p50, 2)} km`, `${TK.fmt(c.p90, 2)} km`, `${TK.fmt(100 * c.beyond, 0)} %`, Number.isFinite(c.h) ? `${c.h} m` : "–", Number.isFinite(c.tilt) ? `${c.tilt}°` : "–", c.prop ? `+${TK.fmt(c.prop, 1)}°` : c.enough ? "tilt is enough: check azimuth and power" : "height or tilt missing", !c.prop ? "–" : Number.isFinite(c.edgeNew) ? `${TK.fmt(c.edgeNew, 2)} km` : "second step needed"]))));
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-06", name: "Overshoot Finder", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Finds cells that serve phones far behind the neighbouring sites, from the timing advance your network already measures. For each one it proposes a downtilt and shows where the edge of the cell should move.",
    intro: "Load the timing advance distribution of each cell for two weeks of busy hours, and the position, height, azimuth and tilt of the antennas. Timing advance is turned into distance, and the distance is compared with that of the nearest sites in front of the antenna.",
    inputs: [
      { id: "ta", name: "Timing advance distribution", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "CSV or Excel: cell, first and last timing advance value of the range, number of samples; or one column for each range", accept: ".csv,.xlsx,.zip,.gz,.txt" },
      { id: "geo", name: "Site and antenna data", get: "Planning tool export (Atoll, Planet, Asset)", fmt: "CSV: site, cell, latitude, longitude, height, azimuth, tilts, and when you have them vertical beamwidth, technology and subcarrier spacing", accept: ".csv,.xlsx,.txt" },
      { id: "share", name: "Beyond the neighbours", get: "Your RF policy", fmt: "A cell is listed when this share of its connections is farther away than its neighbours.", field: { type: "number", value: 15, unit: "%", step: 1, min: 1, sample: true } },
      { id: "vbw", name: "Vertical beamwidth", get: "Antenna datasheet", fmt: "Used when the planning export has no beamwidth.", field: { type: "number", value: 7, unit: "°", step: 0.5, min: 2, sample: true } },
      { id: "maxt", name: "Largest tilt change", get: "Your change policy", fmt: "No proposal goes above this. Measure again before the next step.", field: { type: "number", value: 4, unit: "°", step: 0.5, min: 0.5, sample: true } },
    ],
    steps: ["Integrity check", "Busy hours picked", "Bins to distance", "Neighbour distances", "Overshoot scored", "Tilt proposed"],
    miss: "Cells without a position are read but cannot be judged. When height or tilt is missing, the cell is listed without a tilt proposal. If your export has no timing advance, switch that measurement on for two weeks first.",
    sample, run: runTidy, render: renderTidy,
    who: "For radio engineers who decide on antenna tilts.",
    limits: ["The neighbour distance is the middle value of the three nearest sites within 60 degrees of the antenna's azimuth.", "The proposal puts the upper edge of the main beam at 90 % of that distance, over flat ground. On a hillside, use your planning tool.", "Repeaters and long fibre runs to a remote radio add delay, so their cells look farther away than they are.", "For NR, a subcarrier spacing of 30 kHz is taken when the file does not give one. LTE is taken when there is no technology column."],
    sources: [["3GPP TS 36.213", "https://www.3gpp.org/dynareport/36213.htm", "the timing advance step in LTE"], ["3GPP TS 38.213", "https://www.3gpp.org/dynareport/38213.htm", "the timing advance step in NR"], ["3GPP TS 45.010", "https://www.3gpp.org/dynareport/45010.htm", "the timing advance step in GSM"]],
    facts: (r) => { const w = r.over[0], f = r.cells.filter((c) => Number.isFinite(c.beyond)); return { cells: r.cells.length, overshooters: r.over.map((c) => c.cell).join(", "), worst_beyond_pct: w ? 100 * w.beyond : 0, worst_neighbours_km: w ? w.ref : 0, worst_p90_km: w ? w.p90 : 0, tilt_changes: r.over.filter((c) => c.prop).map((c) => `${c.cell} +${c.prop}`).join(", "), worst_new_edge_km: w && w.prop && Number.isFinite(w.edgeNew) ? w.edgeNew : 0, connections: TK.sum(r.cells.map((c) => c.tot)), over_neighbours_pct_all: 100 * TK.sum(f.map((c) => c.beyond)) / r.cells.length }; },
    verdict: (r) => {
      const w = r.over[0], n = r.over.length, no = r.cells.filter((c) => !Number.isFinite(c.beyond)).length, tail = no ? ` ${no} cell${no === 1 ? "" : "s"} could not be judged, because no site in front is known.` : "";
      if (!w) return `None of the ${r.cells.length} cells has ${r.beyond} % or more of its connections beyond its neighbours.${tail}`;
      return `<b>${n} of ${r.cells.length} cells reach${n === 1 ? "es" : ""} past ${n === 1 ? "its" : "their"} neighbours</b>. Cell ${w.cell} is the worst: ${TK.fmt(100 * w.beyond, 0)} % of its connections are farther away than the next sites at ${TK.fmt(w.ref, 1)} km.${w.prop ? ` A downtilt of <b>${TK.fmt(w.prop, 1)} degrees</b> ${Number.isFinite(w.edgeNew) ? `should bring its edge back to about ${TK.fmt(w.edgeNew, 1)} km` : "is the most you allow in one step, and it will take a second one"}.` : w.enough ? " Its tilt already points short of them, so look at azimuth, height and power." : " Its height or tilt is missing, so no tilt is proposed."}${tail}`;
    },
    deliver: [
      { name: "Overshooters", fmt: ["xlsx"], desc: "The cells with distances, share of connections beyond the neighbours, tilt now and proposed change.", make: async (res) => xlsxT([{ name: "Overshooters", headers: ["Cell", "First-tier neighbours (km)", "p50 (km)", "p90 (km)", "p95 (km)", "Beyond neighbours (%)", "Connections", "Height (m)", "Tilt now (°)", "Proposed change (°)", "Expected edge (km)"], rows: res.over.map((c) => [c.cell, r2(c.ref), r2(c.p50), r2(c.p90), r2(c.p95), r2(100 * c.beyond), c.tot, c.h, c.tilt, c.prop || "", c.prop ? r2(c.edgeNew) : ""]) }, { name: "All cells", headers: ["Cell", "Neighbours (km)", "p50 (km)", "p90 (km)", "Beyond (%)", "Connections"], rows: res.cells.map((c) => [c.cell, r2(c.ref), r2(c.p50), r2(c.p90), r2(100 * c.beyond), c.tot]) }], { title: "Overshooters" }) },
      { name: "Distance_Histograms", fmt: ["png", "pdf"], desc: "Where the connections of each overshooting cell come from, one chart for each cell.", make: async (res, f) => { const cs = res.over.length ? res.over : res.cells.slice(0, 1); if (f === "png") return { filename: TK.fileName(`Distance_Histogram_${cs[0].cell}`, "png"), data: (await pngT(histSvg(cs[0]), "png", 2)).bytes }; return { filename: TK.fileName("Distance_Histograms", "pdf"), data: await docT({ title: "Distance histograms", subtitle: `${cs.length} cell(s) · timing advance, busy hours`, meta: TK.reportMeta(TK.S.ctx), blocks: cs.flatMap((c) => [{ h: `Cell ${c.cell}`, level: 2 }, { svg: histSvg(c), caption: `${TK.fmt(100 * c.beyond, 0)} % beyond the first-tier neighbours at ${TK.fmt(c.ref, 1)} km${c.prop ? ` · proposed +${TK.fmt(c.prop, 1)}°` : ""}` }]) }, "pdf") }; } },
      { name: "Tilt_Proposals", fmt: ["csv"], desc: "A plain list for the change request: cell, tilt now, change, tilt after.", make: async (res) => csvT(["cell", "antenna_height_m", "tilt_now_deg", "proposed_change_deg", "tilt_after_deg", "expected_edge_km", "basis"], res.over.filter((c) => c.prop).map((c) => [c.cell, c.h, c.tilt, c.prop, c.tilt + c.prop, r2(c.edgeNew), "upper -3 dB edge of the vertical beam on 0.9 x first-tier neighbour distance; geometric estimate, measure again after the change"])) },
      { name: "Expected_Footprints", fmt: ["png", "kml"], desc: "Reach today and expected edge on a map, as a picture or for a map program.", make: async (res, f) => { if (f === "png") return { filename: TK.fileName("Expected_Footprints", "png"), data: (await pngT(mapSvg(res, 1100, 760), "png", 2)).bytes }; return { filename: TK.fileName("Expected_Footprints", "kml"), data: TK.geo.kml("Overshooters and expected edges", { styles: [{ id: "now", color: "#C8322C", width: 3 }, { id: "new", color: "#1A7F37", width: 3 }], polys: res.over.filter((c) => c.g).flatMap((c) => [{ name: `Cell ${c.cell} · reach now (p90 ${TK.fmt(c.p90, 1)} km)`, style: "now", coords: TK.geo.sector(c.g.lat, c.g.lon, c.g.az, 60, c.p90) }].concat(c.prop && Number.isFinite(c.edgeNew) ? [{ name: `Cell ${c.cell} · expected edge after +${c.prop}°`, style: "new", coords: TK.geo.sector(c.g.lat, c.g.lon, c.g.az, 60, Math.min(c.edgeNew, 30)) }] : [])) }) }; } },
    ],
    money: { terms: [{ id: "a", label: "Cells improved" }, { id: "b", label: "Edge traffic regained per cell" }, { id: "c", label: "Revenue per unit" }, { id: "d", label: "Drive tests skipped" }, { id: "e", label: "Cost per drive test" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Value per quarter", note: "Revenue for traffic at the cell edge and the cost of a drive test are yours. Run the tool again two weeks after a tilt to see the share fall." },
    tech: [
      "When a cell drops calls in places where it should not be heard at all.",
      "Before a tilt campaign, to choose the cells by measurement and not by guess.",
      "After a site is added between two others, to find older cells that still reach across it.",
      "To check a tilt that was changed: load the two weeks after it and compare the share.",
    ],
  });
  const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : "");
})();
