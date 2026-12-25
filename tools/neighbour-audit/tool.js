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
/* OP-03 Neighbour Audit */
(function () {
  const KIND = { missing: { t: "Missing", c: "var(--red)", hex: "#C8322C", act: "add" }, oneway: { t: "One-way", c: "var(--amber)", hex: "#C97A08", act: "add" }, far: { t: "Too far", c: "var(--purple)", hex: "#6941C6", act: "delete" }, unused: { t: "Unused", c: "var(--muted)", hex: "#8A94A3", act: "delete" }, pingpong: { t: "Ping-pong", c: "var(--navy)", hex: "#0E2A47", act: "retime" }, timing: { t: "Mistimed", c: "var(--blue)", hex: "#2E6FD8", act: "retime" }, lowsucc: { t: "Low success", c: "var(--teal)", hex: "#05878C", act: "investigate" } };

  const ORDER = Object.keys(KIND).concat(["unobserved"]);

  /* ---------- sample: 12 sites, 36 cells, 14 days of statistics, illustrative ---------- */
  function sample() {
    const rnd = TK.ran.rnd(31); const lat0 = -1.9536, lon0 = 30.0606;
    const sites = TK.geo.sampleSites(lat0, lon0, 12, 7).map((s, i) => Object.assign(s, { id: String(101 + i) }));
    const far = { id: "180", lat: Math.round((lat0 + 0.105) * 1e6) / 1e6, lon: Math.round((lon0 + 0.03) * 1e6) / 1e6 };
    const cells = []; sites.concat([far]).forEach((s, i) => [0, 120, 240].forEach((az, k) => cells.push({ cell: `${s.id}${k + 1}`, site: s.id, lat: s.lat, lon: s.lon, az: (az + ((i * 23) % 40) - 20 + 360) % 360 })));
    const C = new Map(cells.map((c) => [c.cell, c]));
    const geo = (a, b) => ({ d: TK.ran.dist(a.lat, a.lon, b.lat, b.lon), ab: TK.ran.bearing(a.lat, a.lon, b.lat, b.lon), ba: TK.ran.bearing(b.lat, b.lon, a.lat, a.lon) });
    const rel = new Set(); const key = (a, b) => `${a}>${b}`;
    const inCl = cells.filter((c) => c.site !== "180");
    for (const a of inCl) {
      const cands = inCl.filter((b) => b.cell !== a.cell).map((b) => Object.assign({ b }, geo(a, b))).filter((x) => x.b.site === a.site || (x.d <= 3.2 && (TK.ran.angle(x.ab, a.az) <= 75 || TK.ran.angle(x.ba, x.b.az) <= 75))).sort((x, y) => x.d - y.d).slice(0, 9);
      cands.forEach((x) => { rel.add(key(a.cell, x.b.cell)); rel.add(key(x.b.cell, a.cell)); });
    }
    // facing pairs on different sites, nearest first: the first loses both directions, the second one direction
    const facing = []; for (const a of inCl) for (const b of inCl) { if (a.site >= b.site) continue; const g = geo(a, b); if (g.d > 0.9 && g.d < 2.2 && TK.ran.angle(g.ab, a.az) < 35 && TK.ran.angle(g.ba, b.az) < 35) facing.push({ a, b, d: g.d }); }
    facing.sort((x, y) => x.d - y.d);
    const miss = facing[0], one = facing.find((x) => x.a.site !== miss.a.site && x.b.site !== miss.b.site && x.a.site !== miss.b.site && x.b.site !== miss.a.site);
    rel.delete(key(miss.a.cell, miss.b.cell)); rel.delete(key(miss.b.cell, miss.a.cell));
    rel.add(key(one.a.cell, one.b.cell)); rel.delete(key(one.b.cell, one.a.cell));
    const farSrc = inCl.filter((c) => c.site !== miss.a.site && c.site !== one.a.site).sort((a, b) => TK.ran.dist(a.lat, a.lon, far.lat, far.lon) - TK.ran.dist(b.lat, b.lon, far.lat, far.lon))[0];
    rel.add(key(farSrc.cell, "1802"));
    // back-facing relations nobody uses
    const back = []; for (const a of inCl) for (const b of inCl) { if (a.site === b.site || rel.has(key(a.cell, b.cell))) continue; const g = geo(a, b); if (g.d < 2.6 && TK.ran.angle(g.ab, a.az) > 115 && TK.ran.angle(g.ba, b.az) > 115) back.push(key(a.cell, b.cell)); }
    const unusedSet = new Set(back.filter((r, i) => i % 3 === 0).slice(0, 4)); unusedSet.forEach((r) => rel.add(r));
    // ping-pong pair, low-success relation, mistimed relation, one relation with no statistics at all
    const pairs = Array.from(rel).filter((r) => { const [s, t] = r.split(">"); return rel.has(key(t, s)) && C.get(s).site !== C.get(t).site && !unusedSet.has(r) && C.get(t).site !== "180"; });
    const pp = pairs.find((r) => { const [s, t] = r.split(">"); return [s, t].every((x) => ![miss.a.cell, miss.b.cell, one.a.cell, one.b.cell].includes(x)); });
    const [ppA, ppB] = pp.split(">");
    const low = pairs.find((r) => !r.includes(ppA) && !r.includes(ppB) && !unusedSet.has(r));
    const late = pairs.find((r) => r !== low && !r.includes(ppA) && !r.includes(ppB) && !unusedSet.has(r) && r.split(">")[0] !== low.split(">")[0]);
    const unobs = Array.from(rel).find((r) => ![pp, low, late].includes(r) && !unusedSet.has(r) && !r.startsWith(farSrc.cell) && !r.includes(ppA) && C.get(r.split(">")[0]).site !== C.get(r.split(">")[1]).site);
    // statistics, 14 days
    const days = 14, d0 = Date.UTC(2026, 8, 27); const st = ["date,source_cell,target_cell,ho_attempts,ho_success,pingpong_returns,too_early,too_late"]; const dr = ["date,cell,drops,releases"];
    const ds = (k) => new Date(d0 + k * 86400000).toISOString().slice(0, 10);
    for (let k = 0; k < days; k++) {
      for (const r of rel) {
        if (r === unobs) continue;
        const [s, t] = r.split(">"); const a = C.get(s), b = C.get(t); const g = b ? geo(a, b) : { d: 99, ab: 0, ba: 0 };
        let att = a.site === b.site ? 420 + rnd() * 200 : Math.max(0, 900 * Math.exp(-g.d / 1.4) * (TK.ran.angle(g.ab, a.az) < 70 ? 1 : 0.35) * (0.8 + 0.4 * rnd()));
        if (unusedSet.has(r)) att = 0; if (r === key(farSrc.cell, "1802")) att = k === 3 || k === 9 ? 1 : 0; if (r === key(one.a.cell, one.b.cell)) att = 640 + 120 * rnd();
        att = Math.round(att);
        let sr = 0.985 + 0.012 * rnd(); if (r === low) sr = 0.81 + 0.03 * rnd(); if (r === key(farSrc.cell, "1802")) sr = k === 3 ? 0 : 1;
        const succ = Math.round(att * sr);
        const pr = r === pp || r === key(ppB, ppA) ? 0.24 + 0.04 * rnd() : 0.01 + 0.02 * rnd();
        st.push(`${ds(k)},${s},${t},${att},${succ},${Math.round(succ * pr)},${Math.round(att * 0.002 * rnd())},${r === late ? Math.round(att * (0.05 + 0.02 * rnd())) : Math.round(att * 0.003 * rnd())}`);
      }
      for (const c of inCl) { const rels = c.cell === miss.a.cell || c.cell === miss.b.cell ? 0.017 : 0.005 + 0.003 * rnd(); const relN = Math.round(9000 + 4000 * rnd()); dr.push(`${ds(k)},${c.cell},${Math.round(relN * rels)},${relN}`); }
    }
    const nbr = ["source_cell,target_cell"].concat(Array.from(rel).map((r) => r.replace(">", ","))).join("\n");
    const plan = ["site,cell,latitude,longitude,azimuth,beamwidth,height"].concat(cells.map((c) => `${c.site},${c.cell},${c.lat},${c.lon},${c.az},65,30`)).join("\n");
    return { nbr: [{ name: "neighbour_relations_cm_export.csv", data: nbr }], ho: [{ name: "relation_handover_stats_14d.csv", data: st.join("\n") }, { name: "cell_drops_14d.csv", data: dr.join("\n") }], geo: [{ name: "planning_sites_azimuths.csv", data: plan }] };
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const facingKm = o.dmax > 0 ? o.dmax : 2.5, farKm = o.far > 0 ? o.far : 8, ppShare = o.pp > 0 ? o.pp : 15, minHo = o.minho > 0 ? o.minho : 20, lateP = o.late > 0 ? o.late : 3, srMin = o.sr > 0 ? o.sr : 90;
    if (!(F.nbr || []).length) ctx.fail("The neighbour relations are needed: every finding is about one of them.", [{ what: "Neighbour relations", how: "OSS bulk CM export (ENM, U2020/MAE, NetAct, UME), both directions, all layers, as CSV or Excel with a source cell and a target cell column." }]);
    if (!(F.geo || []).length) ctx.fail("Site coordinates and azimuths are needed: distance and facing are computed from them.", [{ what: "Site coordinates and azimuths", how: "Planning tool export (Atoll, Planet, Asset): CSV with cell, latitude, longitude, azimuth." }]);
    ctx.step(0, "run");
    // relations
    const rels = new Map(); let rawRel = 0;
    for (const f of await TK.ran.expand(ctx, F.nbr)) {
      const tb = await f.table(); const si = tb.idx([/^(source|source[ _]?cell|from|from[ _]?cell|cell|serving|s[ _]?cell)$/i, /source|from|serving/i]), ti = tb.idx([/^(target|target[ _]?cell|to|to[ _]?cell|neighbou?r|neighbou?r[ _]?cell|adjacent)$/i, /target|neighbou?r|to[ _]?cell|adj/i]);
      if (si < 0 || ti < 0 || si === ti) { ctx.log(`${f.name}: source and target cell columns not found`, "w"); continue; }
      tb.rows.forEach((r) => { const s = TK.ran.cid(r[si]), t = TK.ran.cid(r[ti]); if (!s || !t || s === t) return; rawRel++; rels.set(`${s}>${t}`, { s, t, file: f.name }); });
    }
    if (!rels.size) ctx.fail("No relation could be read.", [{ what: "Neighbour relations", how: "A source cell column and a target cell column, one row per relation and direction." }]);
    // geometry
    const G = await TK.geo.loadCells(ctx, F.geo); const geo = new Map(G.cells.map((c) => [TK.ran.cid(c.cell), c]));
    // statistics: per relation, and per cell drops
    const stat = new Map(), drops = new Map(); let statRows = 0, days = new Set();
    for (const f of await TK.ran.expand(ctx, F.ho || [])) {
      const tb = await f.table(); const H = tb.headers.join(" ");
      const si = tb.idx([/^(source|source[ _]?cell|from[ _]?cell|serving[ _]?cell)$/i, /source|from|serving/i]), ti = tb.idx([/^(target|target[ _]?cell|to[ _]?cell|neighbou?r[ _]?cell)$/i, /target|neighbou?r/i]), di = tb.idx([/^(date|day|time|start[ _]?time|period)$/i, /date|time/i]);
      if (si >= 0 && ti >= 0) {
        const ai = tb.idx([/att|attempt|request|prep/i]), ki = tb.idx([/succ|success|complete/i]), pi = tb.idx([/ping.?pong|bounce|return/i]), ei = tb.idx([/too[ _]?early/i]), li = tb.idx([/too[ _]?late/i]), wi = tb.idx([/wrong[ _]?cell/i]);
        tb.rows.forEach((r) => { const k = `${TK.ran.cid(r[si])}>${TK.ran.cid(r[ti])}`; let e = stat.get(k); if (!e) stat.set(k, (e = { att: 0, succ: 0, pp: pi >= 0 ? 0 : NaN, early: ei >= 0 ? 0 : NaN, late: li >= 0 ? 0 : NaN, wrong: wi >= 0 ? 0 : NaN, n: 0 })); e.att += TK.num(r[ai]) || 0; e.succ += TK.num(r[ki]) || 0; if (pi >= 0) e.pp += TK.num(r[pi]) || 0; if (ei >= 0) e.early += TK.num(r[ei]) || 0; if (li >= 0) e.late += TK.num(r[li]) || 0; if (wi >= 0) e.wrong += TK.num(r[wi]) || 0; e.n++; if (di >= 0) days.add(String(r[di]).slice(0, 10)); statRows++; });
      } else if (/drop/i.test(H)) {
        const ci = tb.idx([/^(cell|cell[ _]?(id|name)|object)$/i, /cell/i]), dri = tb.idx([/drop/i]), rli = tb.idx([/release|attempt|setup|total/i]);
        tb.rows.forEach((r) => { const c = TK.ran.cid(r[ci]); let e = drops.get(c); if (!e) drops.set(c, (e = { d: 0, r: 0 })); e.d += TK.num(r[dri]) || 0; e.r += TK.num(r[rli]) || 0; if (di >= 0) days.add(String(r[di]).slice(0, 10)); });
      }
    }
    const nDays = Math.max(1, days.size);
    ctx.step(0, "ok", `${rels.size} relation(s), ${geo.size} cell(s) with coordinates, ${TK.fmt(statRows)} statistics row(s) over ${days.size || "?"} day(s)`);
    const cellsIn = TK.uniq(Array.from(rels.values()).flatMap((r) => [r.s, r.t]));
    const noGeo = cellsIn.filter((c) => !geo.has(c));
    ctx.step(1, noGeo.length ? "warn" : "ok", `${cellsIn.length - noGeo.length} of ${cellsIn.length} cells matched to the planning export by identity${noGeo.length ? `; no coordinates for ${noGeo.slice(0, 5).join(", ")}${noGeo.length > 5 ? "…" : ""}` : ""}`);
    const gOf = (a, b) => { const A = geo.get(a), B = geo.get(b); if (!A || !B) return null; return { d: TK.ran.dist(A.lat, A.lon, B.lat, B.lon), ab: TK.ran.bearing(A.lat, A.lon, B.lat, B.lon), ba: TK.ran.bearing(B.lat, B.lon, A.lat, A.lon), A, B, cosite: A.site && A.site === B.site }; };
    ctx.step(2, "ok", `distance and direction computed for ${Array.from(rels.values()).filter((r) => gOf(r.s, r.t)).length} relation(s)`);
    // drop rates, for the border evidence
    const dropRate = (c) => { const e = drops.get(c); return e && e.r > 0 ? (100 * e.d) / e.r : NaN; };
    const medDrop = TK.median(Array.from(drops.keys()).map(dropRate).filter(Number.isFinite));
    // findings
    const out = [];
    for (const r of rels.values()) {
      const g = gOf(r.s, r.t), st = stat.get(`${r.s}>${r.t}`), back = rels.has(`${r.t}>${r.s}`);
      r.g = g; r.st = st;
      if (!st) { out.push({ kind: "unobserved", s: r.s, t: r.t, g, ev: "no statistics for this relation in the files: unobserved, not unused" }); continue; }
      const perDay = st.att / nDays, sr = st.att ? (100 * st.succ) / st.att : NaN;
      if (g && !g.cosite && g.d > farKm && perDay < minHo) { out.push({ kind: "far", s: r.s, t: r.t, g, st, ev: `${TK.fmt(g.d, 1)} km away; ${TK.fmt(st.att)} attempt(s), ${TK.fmt(st.succ)} success(es) in ${nDays} days` }); continue; }
      if (st.att === 0 && !(g && g.cosite)) { out.push({ kind: "unused", s: r.s, t: r.t, g, st, ev: `0 attempts in ${nDays} days${g ? `; ${TK.fmt(g.d, 1)} km, ${Math.round(TK.ran.angle(g.ab, g.A.az))}° off the source azimuth` : ""}` }); continue; }
      if (!back && perDay >= minHo && !(g && g.cosite)) out.push({ kind: "oneway", s: r.t, t: r.s, g: gOf(r.t, r.s), st, ev: `${TK.fmt(st.att)} handovers ${r.s} → ${r.t} in ${nDays} days (${TK.fmt(sr, 1)} % success); no relation ${r.t} → ${r.s}` });
      const b2 = stat.get(`${r.t}>${r.s}`), shareOf = (e) => (e && e.succ > 0 && Number.isFinite(e.pp) ? (100 * e.pp) / e.succ : NaN), mine = shareOf(st), other = shareOf(b2);   // the pair is reported once, from the direction that bounces most
      if (mine >= ppShare && back && !(other > mine || (other === mine && r.s > r.t))) { out.push({ kind: "pingpong", s: r.s, t: r.t, g, st, ev: `${TK.fmt((100 * st.pp) / st.succ, 1)} % of handovers ${r.s} → ${r.t} came back within the bounce-back window${b2 && b2.succ ? `, ${TK.fmt((100 * b2.pp) / b2.succ, 1)} % the other way` : ""}`, share: (100 * st.pp) / st.succ, share2: b2 && b2.succ ? (100 * b2.pp) / b2.succ : NaN }); }
      if (Number.isFinite(st.late) && st.att >= minHo * nDays && (100 * st.late) / st.att >= lateP) out.push({ kind: "timing", s: r.s, t: r.t, g, st, ev: `${TK.fmt((100 * st.late) / st.att, 1)} % of handovers too late${Number.isFinite(st.early) ? `, ${TK.fmt((100 * st.early) / st.att, 1)} % too early` : ""}` });
      if (Number.isFinite(sr) && st.att >= minHo * nDays && sr < srMin) out.push({ kind: "lowsucc", s: r.s, t: r.t, g, st, ev: `${TK.fmt(sr, 1)} % success on ${TK.fmt(st.att)} attempts` });
    }
    // missing: cells facing each other within reach, no relation either way, and drops at the border
    const ids = Array.from(geo.keys());
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j]; if (rels.has(`${a}>${b}`) || rels.has(`${b}>${a}`)) continue;
      const g = gOf(a, b); if (!g || g.cosite || g.d > facingKm) continue;
      const fa = TK.ran.angle(g.ab, g.A.az), fb = TK.ran.angle(g.ba, g.B.az); if (fa > 45 || fb > 45) continue;
      const da = dropRate(a), db = dropRate(b); const hi = [da, db].filter((x) => Number.isFinite(x) && Number.isFinite(medDrop) && x >= 1.5 * medDrop);
      out.push({ kind: "missing", s: a, t: b, g, both: true, hi: hi.length > 0, ev: `facing each other ${TK.fmt(g.d, 1)} km apart (${Math.round(fa)}° and ${Math.round(fb)}° off azimuth); no relation either way${Number.isFinite(da) ? `; drop rate ${a} ${TK.fmt(da, 2)} %` : ""}${Number.isFinite(db) ? `, ${b} ${TK.fmt(db, 2)} %` : ""}${Number.isFinite(medDrop) ? ` (cluster median ${TK.fmt(medDrop, 2)} %)` : ""}` });
    }
    const findings = out.filter((x) => x.kind !== "missing" || x.hi || x.g.d <= facingKm * 0.6).sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
    ctx.step(3, "ok", `both directions joined: ${findings.filter((x) => x.kind === "oneway").length} one-way, ${findings.filter((x) => x.kind === "missing").length} missing`);
    const cnt = (k) => findings.filter((x) => x.kind === k).length;
    ctx.step(4, "ok", Object.keys(KIND).filter(cnt).map((k) => `${cnt(k)} ${KIND[k].t.toLowerCase()}`).join(", ") + (cnt("unobserved") ? `, ${cnt("unobserved")} unobserved` : ""));
    const adds = findings.filter((x) => x.kind === "missing" || x.kind === "oneway").flatMap((x) => x.kind === "missing" ? [{ s: x.s, t: x.t, x }, { s: x.t, t: x.s, x }] : [{ s: x.s, t: x.t, x }]);
    const dels = findings.filter((x) => x.kind === "far" || x.kind === "unused");
    ctx.step(5, "ok", `${adds.length} relation(s) to add, ${dels.length} to delete, ${findings.filter((x) => x.kind === "pingpong" || x.kind === "timing").length} to retime, each with its evidence`);
    return { rels: Array.from(rels.values()), geo: G.cells, findings, adds, dels, nDays, medDrop, facingKm, farKm, ppShare, minHo, noGeo };
  }

  /* ---------- visuals ---------- */
  function mapSvg(res, w, h) {
    const cl = res.geo.filter((c) => res.rels.some((r) => r.s === TK.ran.cid(c.cell) || r.t === TK.ran.cid(c.cell)));
    // the map frames the cells whose relations are not "too far", so a distant target is drawn towards the edge
    const farT = new Set(res.findings.filter((x) => x.kind === "far").map((x) => x.t));
    const frame = cl.filter((c) => !farT.has(TK.ran.cid(c.cell)));
    const bySite = Array.from(TK.groupBy(frame, (c) => c.site || c.cell)).map(([id, cs]) => ({ lat: cs[0].lat, lon: cs[0].lon, label: id, r: 3.5, sectors: cs.filter((c) => Number.isFinite(c.az)).map((c) => ({ az: c.az, bw: 60, r: 16, color: "var(--teal)", op: 0.35 })) }));
    const G = new Map(res.geo.map((c) => [TK.ran.cid(c.cell), c]));
    const tip = (c) => { const R = 0.0011; const a = ((Number.isFinite(c.az) ? c.az : 0) * Math.PI) / 180; return [c.lat + R * Math.cos(a), c.lon + (R * Math.sin(a)) / Math.cos((c.lat * Math.PI) / 180)]; };
    const lines = [], labels = [];
    const la = frame.map((c) => c.lat), lo = frame.map((c) => c.lon), box = [Math.min(...la), Math.max(...la), Math.min(...lo), Math.max(...lo)];
    res.findings.filter((x) => ["missing", "oneway", "far", "pingpong", "unused"].includes(x.kind)).forEach((x) => {
      const A = G.get(x.s), B = G.get(x.t); if (!A || !B) return; const a = tip(A), b = tip(B);
      lines.push({ a, b, color: KIND[x.kind].c, w: x.kind === "unused" ? 1.2 : 3.5, dash: x.kind === "missing" || x.kind === "unused" });
      if (x.kind === "unused") return;
      let t = 0.5; if (x.kind === "far") { const pad = 0.12 * Math.max(box[1] - box[0], 1e-3); for (t = 0.5; t > 0.02; t -= 0.02) { const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; if (p[0] >= box[0] && p[0] <= box[1] - pad && p[1] >= box[2] && p[1] <= box[3]) break; } }
      if (x.kind === "far") labels.push({ lat: a[0] - 0.0032, lon: a[1], text: `too far: ${TK.fmt(x.g.d, 1)} km to ${x.t}, off the map`, color: KIND[x.kind].c });
      else labels.push({ lat: a[0] + (b[0] - a[0]) * t + 0.0016, lon: a[1] + (b[1] - a[1]) * t, text: KIND[x.kind].t.toLowerCase(), color: KIND[x.kind].c });
    });
    return TK.viz.map({ w: w || 760, h: h || 480, sites: bySite, lines, labels, legend: ["missing", "oneway", "far", "pingpong", "unused"].filter((k) => res.findings.some((x) => x.kind === k)).map((k) => ({ label: KIND[k].t, color: KIND[k].c })) }).replace(/(<text [^>]*style=")/g, "$1paint-order:stroke;stroke:var(--mapbg);stroke-width:5px;stroke-linejoin:round;");
  }
  function countSvg(res) {
    const ks = Object.keys(KIND).concat(["unobserved"]); const n = (k) => res.findings.filter((x) => x.kind === k).length;
    return TK.viz.bars(ks.filter(n).map((k) => ({ label: k === "unobserved" ? "Unobserved" : KIND[k].t, sub: k === "unobserved" ? "no statistics: not called unused" : `${KIND[k].act}`, value: n(k), text: String(n(k)), color: k === "unobserved" ? "var(--soft)" : KIND[k].c })), { lw: 220, vw: 50, rh: 42 });
  }
  function render(res, el) {
    const n = (k) => res.findings.filter((x) => x.kind === k).length;
    el.append(TK.ui.tiles([
      { k: "To add", v: String(res.adds.length), d: `${n("missing")} missing pair(s) both ways, ${n("oneway")} one-way`, state: res.adds.length ? "bad" : "good" },
      { k: "To delete", v: String(res.dels.length), d: `${n("far")} too far, ${n("unused")} unused`, state: res.dels.length ? "warn" : "good" },
      { k: "To retime", v: String(n("pingpong") + n("timing")), d: `${n("pingpong")} ping-pong, ${n("timing")} mistimed`, state: n("pingpong") + n("timing") ? "warn" : "good" },
      { k: "Unobserved", v: String(n("unobserved")), d: "no statistics: not called unused", state: n("unobserved") ? "info" : "good" },
    ]));
    const ms = mapSvg(res); el.appendChild(cardT("Findings map", ms, { svg: ms, png: "Neighbour_Findings_Map", src: `${res.rels.length} relations · ${res.nDays} days of statistics` }));
    const cs = countSvg(res); el.appendChild(cardT("Findings by kind", cs, { svg: cs, png: "Findings_by_Kind" }));
    el.appendChild(cardT("Every finding, with its evidence", TK.ui.table(["Kind", "Source", "Target", "Distance", "Action", "Evidence"], res.findings.map((x) => [x.kind === "unobserved" ? TK.ui.pill("Unobserved", "gray") : TK.ui.pill(KIND[x.kind].t, x.kind === "missing" ? "red" : x.kind === "oneway" ? "amber" : x.kind === "far" ? "navy" : x.kind === "lowsucc" ? "teal" : "gray"), x.s, x.t, x.g ? `${TK.fmt(x.g.d, 1)} km` : "–", x.kind === "unobserved" ? "keep, collect statistics" : x.kind === "missing" ? "add, both directions" : KIND[x.kind].act, x.ev])), { max: 40 }));
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-03", name: "Neighbour Audit", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Checks every handover relation between your cells and gives you two lists: relations to add and relations to delete. Each line carries the distance and the handover figures that put it there.",
    intro: "Load the neighbour relations of the area, the position and azimuth of each cell, and two weeks of handover statistics for each relation. A second statistics file with the drops of each cell helps to confirm a missing neighbour.",
    inputs: [
      { id: "nbr", name: "Neighbour relations", get: "OSS bulk CM export · ENM · U2020/MAE · NetAct · UME", fmt: "CSV or Excel: source cell, target cell, one row for each direction, all layers", accept: ".csv,.xlsx,.zip,.txt" },
      { id: "ho", name: "Per-relation handover statistics", get: "OSS PM export", fmt: "CSV or Excel: date, source cell, target cell, attempts, successes, ping-pong returns, too early, too late. Cell drops go in a second file.", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "geo", name: "Site coordinates and azimuths", get: "Planning tool export (Atoll, Planet, Asset)", fmt: "CSV: site, cell, latitude, longitude, azimuth", accept: ".csv,.xlsx,.txt" },
      { id: "dmax", name: "Facing distance", get: "Your neighbour planning rules", fmt: "Two cells that face each other within this distance need a relation.", field: { type: "number", value: 2.5, unit: "km", step: 0.1, min: 0.2, sample: true } },
      { id: "far", name: "Too far", get: "Your neighbour planning rules", fmt: "A relation longer than this and rarely used goes on the delete list.", field: { type: "number", value: 8, unit: "km", step: 0.5, min: 1, sample: true } },
      { id: "pp", name: "Ping-pong share", get: "Your mobility policy", fmt: "Share of handovers that come straight back.", field: { type: "number", value: 15, unit: "%", step: 1, min: 1, sample: true } },
      { id: "minho", name: "Handovers that count", get: "Your mobility policy", fmt: "Handovers a day below which a relation is not judged.", field: { type: "number", value: 20, unit: "per day", step: 5, min: 1, sample: true } },
      { id: "late", name: "Too-late share", get: "Your mobility policy", fmt: "Share of handovers made too late that calls for new timing.", field: { type: "number", value: 3, unit: "%", step: 0.5, min: 0.1, sample: true } },
      { id: "sr", name: "Lowest success rate", get: "Your mobility policy", fmt: "A relation under this success rate is listed to look into.", field: { type: "number", value: 90, unit: "%", step: 1, min: 1, sample: true } },
    ],
    steps: ["Integrity check", "Cells matched by identity", "Distances computed", "Both directions joined", "Findings classified", "Adds and deletes cited"],
    miss: "A relation with no statistics in the files is listed as unobserved and stays in the network. Without any statistics, only the missing pairs that face each other at close range are found.",
    sample, run: runTidy, render: renderTidy,
    who: "For optimisation engineers who own the neighbour tables.",
    limits: ["Facing means that each azimuth points within 45 degrees of the other cell. Hills and buildings between the two are not known to the tool.", "A missing pair is listed when the two cells are close, or when one of them drops at least one and a half times as much as the median cell.", "An unused relation may be there for a neighbour that is switched off for now. Look at the site list before you delete.", "It names what to change and why. The timing values themselves come from your vendor's documentation for that release."],
    sources: [["3GPP TS 36.300", "https://www.3gpp.org/dynareport/36300.htm", "what a too early and a too late handover are in LTE"], "Distances and shares that decide a finding are your settings."],
    facts: (r) => { const of = (k) => r.findings.filter((x) => x.kind === k), L = (xs) => xs.map((x) => `${x.s}>${x.t}`).sort().join(", "), pp = of("pingpong"); return { relations: r.rels.length, to_add: r.adds.length, add_list: L(r.adds).slice(0, 400), delete_list: L(r.dels).slice(0, 400), too_far: of("far").length, unused: of("unused").length, ping_pong: L(pp.map((x) => (x.s < x.t ? x : { s: x.t, t: x.s }))), worst_ping_pong_pct: pp.length ? Math.max(...pp.map((x) => x.share)) : 0, too_late: L(of("timing")), low_success: L(of("lowsucc")), no_statistics: of("unobserved").length, median_drop_pct: r.medDrop }; },
    verdict: (r) => {
      const of = (k) => r.findings.filter((x) => x.kind === k), a = r.adds.length, d = r.dels.length, m = of("missing").sort((x, y) => x.g.d - y.g.d)[0], ow = of("oneway")[0], un = of("unobserved").length, tune = of("pingpong").length + of("timing").length, s = (n, x, y) => `${TK.fmt(n)} ${n === 1 ? x : y}`;
      if (!a && !d && !tune) return `All ${TK.fmt(r.rels.length)} relations look right: nothing to add, delete or retime.${un ? ` ${s(un, "relation has", "relations have")} no statistics.` : ""}`;
      return `Out of ${TK.fmt(r.rels.length)} relations, <b>${s(a, "is", "are")} missing and ${s(d, "can", "can")} go</b>.${m ? ` Cells ${m.s} and ${m.t} face each other ${TK.fmt(m.g.d, 1)} km apart and have no relation.` : ow ? ` Cell ${ow.t} hands over to ${ow.s}, but there is no relation back.` : ""}${tune ? ` ${s(tune, "pair needs", "pairs need")} new timing.` : ""}${un ? ` ${s(un, "relation has", "relations have")} no statistics and ${un === 1 ? "stays" : "stay"} in place.` : ""}`;
    },
    deliver: [
      { name: "Neighbour_Adds", fmt: ["csv"], desc: "The relations to create, one direction for each line, with the reason, the distance and the evidence.", make: async (res) => csvT(["source_cell", "target_cell", "reason", "distance_km", "evidence"], res.adds.map((a) => [a.s, a.t, KIND[a.x.kind].t, a.x.g ? Math.round(a.x.g.d * 100) / 100 : "", a.x.ev])) },
      { name: "Neighbour_Deletes", fmt: ["csv"], desc: "The relations to remove, with attempts, successes and days, so that each one can be defended.", make: async (res) => csvT(["source_cell", "target_cell", "reason", "distance_km", "attempts", "successes", "days", "evidence"], res.dels.map((x) => [x.s, x.t, KIND[x.kind].t, x.g ? Math.round(x.g.d * 100) / 100 : "", x.st ? x.st.att : "", x.st ? x.st.succ : "", res.nDays, x.ev])) },
      { name: "Findings_Map", fmt: ["png", "kml"], desc: "The findings drawn between the cells, as a picture or for a map program.", make: async (res, f) => { if (f === "png") return { filename: TK.fileName("Findings_Map", "png"), data: (await pngT(mapSvg(res, 1100, 760), "png", 2)).bytes }; const G = new Map(res.geo.map((c) => [TK.ran.cid(c.cell), c])); return { filename: TK.fileName("Findings_Map", "kml"), data: TK.geo.kml("Neighbour findings", { styles: Object.keys(KIND).map((k) => ({ id: k, color: KIND[k].hex, width: 3 })).concat([{ id: "site", color: "#05878C" }]), points: TK.uniq(res.geo.map((c) => c.site || c.cell)).map((s) => { const c = res.geo.find((x) => (x.site || x.cell) === s); return { name: `Site ${s}`, lat: c.lat, lon: c.lon, style: "site" }; }), lines: res.findings.filter((x) => KIND[x.kind] && G.get(x.s) && G.get(x.t)).map((x) => ({ name: `${KIND[x.kind].t}: ${x.s} → ${x.t}`, style: x.kind, coords: [[G.get(x.s).lat, G.get(x.s).lon], [G.get(x.t).lat, G.get(x.t).lon]] })) }) }; } },
      { name: "PingPong_Timing", fmt: ["xlsx"], desc: "Relations that bounce back or hand over too late, with the shares in both directions.", make: async (res) => xlsxT([{ name: "Ping-pong", headers: ["Cell A", "Cell B", "Distance (km)", "Bounce-back A→B (%)", "Bounce-back B→A (%)", "Handovers A→B", "Evidence"], rows: res.findings.filter((x) => x.kind === "pingpong").map((x) => [x.s, x.t, x.g ? Math.round(x.g.d * 100) / 100 : "", Math.round(x.share * 10) / 10, Number.isFinite(x.share2) ? Math.round(x.share2 * 10) / 10 : "", x.st.att, x.ev]) }, { name: "Mistimed", headers: ["Source", "Target", "Too late (%)", "Too early (%)", "Attempts", "Evidence"], rows: res.findings.filter((x) => x.kind === "timing").map((x) => [x.s, x.t, Math.round((1000 * x.st.late) / x.st.att) / 10, Number.isFinite(x.st.early) ? Math.round((1000 * x.st.early) / x.st.att) / 10 : "", x.st.att, x.ev]) }, { name: "Note", headers: ["How to use"], rows: [["Retime each relation with the handover timing settings documented for your vendor and release; the bounce-back share is measured again after the change."]] }], { title: "Ping-pong and timing" }) },
    ],
    money: { terms: [{ id: "a", label: "Drops avoided per day" }, { id: "b", label: "Days per month" }, { id: "c", label: "Revenue per session" }, { id: "d", label: "Drive tests avoided" }, { id: "e", label: "Cost per drive test" }], ops: ["×", "×", "+", "×"], expr: "a*b*c+d*e", result: "Value per month", note: "Revenue for a session and the cost of a drive test are yours. Compare the drops of the cells before and after the change to fill in the first box." },
    tech: [
      "When a neighbour table is full and something has to go before a new site can be added.",
      "After a new site or a swap, to find the pairs that face each other and were never defined.",
      "When drops gather at the border between two cells and nobody can say why.",
      "To prepare one change request with adds, deletes and timing work in a single evening.",
    ],
  });
})();
