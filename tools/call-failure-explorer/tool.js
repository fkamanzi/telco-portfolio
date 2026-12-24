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
/* OP-10 Call Failure Explorer */
(function () {
  const DAY = 86400000;
  const FAM = ["Radio link failure", "Handover failure", "Core release", "IMS timeout", "IMS error", "Other network"];
  const FC = { "Radio link failure": "var(--navy)", "Handover failure": "var(--amber)", "Core release": "var(--teal)", "IMS timeout": "var(--purple)", "IMS error": "var(--blue)", "Other network": "var(--muted)" };

  /* ---------- sample: two weeks of masked per-call records, MDT locations and a device table; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(1010), tz = 120, d0 = Date.UTC(2026, 8, 26) - tz * 60000, NDAY = 14;
    const lat0 = -1.955, lon0 = 30.06, sites = [];
    for (let i = 0; i < 20; i++) sites.push({ id: 401 + i, lat: lat0 + Math.floor(i / 5) * 0.018 + (i % 2) * 0.004, lon: lon0 + (i % 5) * 0.02 + Math.floor(i / 5) * 0.003 });
    const cells = sites.flatMap((s) => [0, 120, 240].map((az, k) => ({ c: `L${s.id}${k + 1}`, s, az, w: s.id === 412 && k === 2 ? 1.7 : 0.7 + (((s.id + k) * 37) % 60) / 100 })));
    const cw = TK.sum(cells.map((c) => c.w));
    const DEV = [["35123456", "A", 0.27], ["35987654", "B", 0.24], ["35670012", "C", 0.22], ["35411234", "D", 0.15], ["86990011", "E", 0.07], ["86123456", "F", 0.05]];
    const st = (x) => { const f = Math.floor(x); return f + (rnd() < x - f ? 1 : 0); };
    const hot = cells.find((c) => c.c === "L4123"), A = { lat: hot.s.lat - 0.0052, lon: hot.s.lon - 0.0021 }, B = { lat: hot.s.lat - 0.0068, lon: hot.s.lon - 0.0006 };   // a short road section under cell L4123, an underpass
    const nearRoad = (la, lo) => { const kx = Math.cos((la * Math.PI) / 180) * 111.32, ky = 110.57; const ax = (B.lon - A.lon) * kx, ay = (B.lat - A.lat) * ky, px = (lo - A.lon) * kx, py = (la - A.lat) * ky; const u = Math.max(0, Math.min(1, (px * ax + py * ay) / (ax * ax + ay * ay))); return Math.hypot(px - u * ax, py - u * ay) < 0.13; };
    const p2 = (n) => String(n).padStart(2, "0"), iso = (t) => { const d = new Date(t + tz * 60000); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}+02:00`; };
    const tok = (p, i) => `${p}-${(TK.hash32("s" + i) >>> 0).toString(16).padStart(8, "0").slice(0, 6)}`;
    const rows = ["call_id,start_time,result,cause,cell,subscriber,msisdn,tac,svn,duration_s"], loc = ["call_id,lat,lon"];
    const hourW = Array.from({ length: 24 }, (_, h) => 0.08 + Math.exp(-(((h - 18) / 3.8) ** 2)) + 0.55 * Math.exp(-(((h - 10.5) / 2.6) ** 2))), hw = TK.sum(hourW);
    let id = 100000;
    for (let d = 0; d < NDAY; d++) {
      const n = Math.round(5000 * (new Date(d0 + d * DAY + tz * 60000).getUTCDay() % 6 === 0 ? 0.85 : 1));
      const upd = 1 / (1 + Math.exp(-(d - 8.5) * 1.1));   // model B's software update spreads from day 7
      for (let i = 0; i < n; i++) {
        let r = rnd() * hw, h = 0; while (r > hourW[h]) { r -= hourW[h]; h++; } h = Math.min(23, h);
        const t = d0 + d * DAY + h * 3600000 + Math.floor(rnd() * 3600000);
        let x = rnd() * cw, c = cells[0]; for (const cc of cells) { if (x < cc.w) { c = cc; break; } x -= cc.w; }
        let y = rnd(), dev = DEV[0]; for (const dv of DEV) { if (y < dv[2]) { dev = dv; break; } y -= dv[2]; }
        const svn = dev[1] === "B" ? (rnd() < upd * 0.8 ? "14" : "12") : dev[1] === "C" ? (rnd() < 0.7 ? "07" : "05") : dev[1] === "A" ? "21" : dev[1] === "D" ? "03" : dev[1] === "E" ? "11" : "02";
        const dist = 0.15 + 1.3 * Math.sqrt(rnd()), ang = ((c.az + (rnd() - 0.5) * 110) * Math.PI) / 180;
        let la = c.s.lat + (dist * Math.cos(ang)) / 110.57, lo = c.s.lon + (dist * Math.sin(ang)) / (111.32 * Math.cos((c.s.lat * Math.PI) / 180));
        if (c === hot && rnd() < 0.35) { const u2 = rnd(); la = A.lat + (B.lat - A.lat) * u2 + (rnd() - 0.5) * 0.0006; lo = A.lon + (B.lon - A.lon) * u2 + (rnd() - 0.5) * 0.0006; }   // the road carries a third of the cell's calls
        const p = { rlf: dev[1] === "C" && svn === "07" ? 0.0066 : 0.0019, ho: c === hot && nearRoad(la, lo) ? 0.11 : 0.0015, core: 0.0009, imsT: dev[1] === "B" && svn === "14" ? 0.0095 : 0.0012, imsE: 0.0008 };
        let res = "completed", cause = "S1AP nas:normal-release"; const u = rnd();
        let acc = 0; const pick = (k) => { acc += p[k]; return u < acc; };
        if (pick("rlf")) { res = "dropped"; cause = `S1AP radioNetwork:${rnd() < 0.85 ? "radio-connection-with-ue-lost" : "failure-in-radio-interface-procedure"}`; }
        else if (pick("ho")) { res = "dropped"; cause = "S1AP radioNetwork:tx2relocoverall-expiry"; }
        else if (pick("core")) { res = "dropped"; cause = rnd() < 0.6 ? "S1AP transport:transport-resource-unavailable" : "GTPv2 cause #72"; }
        else if (pick("imsT")) { const setup = rnd() < 0.3; res = setup ? "setup_failed" : "dropped"; cause = rnd() < 0.55 ? "SIP 408 Request Timeout" : "SIP 504 Server Time-out"; }
        else if (pick("imsE")) { res = "setup_failed"; cause = "SIP 503 Service Unavailable"; }
        else if (u < acc + 0.03) { res = "busy"; cause = "SIP 486 Busy Here"; }
        else if (u < acc + 0.07) { res = "cancelled"; cause = "SIP 487 Request Terminated"; }
        const dur = res === "completed" ? Math.round(-Math.log(1 - rnd() * 0.999) * 110 + 5) : res === "dropped" ? Math.round(rnd() * 200 + 3) : 0;
        const sub = Math.floor(rnd() * 12000);
        rows.push(`C${++id},${iso(t)},${res},${cause},${c.c},${tok("SUB", sub)},${tok("NUM", sub + 50000)},${dev[0]},${svn},${dur}`);
        if (rnd() < 0.62) loc.push(`C${id},${la.toFixed(5)},${lo.toFixed(5)}`);
      }
    }
    const tac = ["tac,maker,model"].concat(DEV.map(([t, m], i) => `${t},Maker ${[1, 2, 1, 3, 4, 2][i]},Model ${m}`)).join("\n");
    return { rec: [{ name: "voice_call_records_masked_2_weeks.csv", data: rows.join("\n") }], tac: [{ name: "device_type_table.csv", data: tac }], loc: [{ name: "mdt_call_locations.csv", data: loc.join("\n") }] };
  }

  /* ---------- causes to failure families; normal outcomes are not failures ---------- */
  const NORMAL_SIP = new Set([180, 183, 200, 486, 487, 600, 603, 480, 404, 484]);
  function famOf(result, cause) {
    const r = String(result || "").toLowerCase(), c = String(cause || ""), s = c.toLowerCase().replace(/[_\s]+/g, "-");
    const sip = /sip[^0-9]*(\d{3})/i.exec(c), q = /q\.?850[^0-9]*(\d{1,3})/i.exec(c);
    const okResult = /^(completed|complete|answered|normal|success|ok|busy|cancel|cancelled|no[ _-]?answer|rejected[ _-]?by[ _-]?user|declined)/.test(r);
    const failResult = /drop|abnormal|fail|blocked|lost/.test(r);
    let fam = null;
    if (/radio-?network/.test(s) && /lost|radio-?interface|rlf|radio-?link/.test(s)) fam = "Radio link failure";
    else if (/radio-?network/.test(s) && /reloc|handover|ho-|tx2|txn/.test(s)) fam = "Handover failure";
    else if (/radio-?network/.test(s) && !/inactivity|successful|normal|triggered|redirection/.test(s)) fam = "Radio link failure";
    else if (/(^|[^a-z])(transport|misc|protocol)([^a-z]|$)/.test(s) || /gtp/.test(s) || /diameter/.test(s)) fam = "Core release";
    else if (sip) { const k = Number(sip[1]); fam = k === 408 || k === 504 ? "IMS timeout" : NORMAL_SIP.has(k) ? null : k >= 400 ? "IMS error" : null; }
    else if (q) { const k = Number(q[1]); fam = [16, 17, 18, 19, 21, 31].includes(k) ? null : k >= 34 ? "IMS error" : null; }
    if (fam && okResult && !failResult) fam = null;              // the result column says the call was fine
    if (!fam && failResult) fam = "Other network";                // a failure with an unmapped cause
    return fam;
  }
  const phaseOf = (result) => (/setup|block|fail/.test(String(result).toLowerCase()) && !/drop/.test(String(result).toLowerCase()) ? "setup" : "drop");

  /* Poisson upper tail P(X >= k | lambda): exact for small lambda, normal with continuity correction above */
  const erfc = (x) => { const z = Math.abs(x), t = 1 / (1 + 0.5 * z); const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 + t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277))))))))); return x >= 0 ? r : 2 - r; };   // Numerical Recipes erfcc
  const offLab = (m) => `UTC${m >= 0 ? "+" : "−"}${String(Math.floor(Math.abs(m) / 60)).padStart(2, "0")}:${String(Math.abs(m) % 60).padStart(2, "0")}`;
  const ptail = (k, lam) => { if (k <= lam) return 1; if (lam < 60) { let p = Math.exp(-lam), s = 0; for (let i = 0; i < k; i++) { s += p; p *= lam / (i + 1); } return Math.max(0, 1 - s); } const z = (k - 0.5 - lam) / Math.sqrt(lam); return 0.5 * erfc(z / Math.SQRT2); };

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const minF = o.minF > 0 ? o.minF : 20, L = o.lift > 1 ? o.lift : 2, gridM = o.grid > 0 ? o.grid : 250;
    if (!(F.rec || []).length) ctx.fail("Per-call records are needed: every pattern is counted from real calls.", [{ what: "Per-call records", how: "Probe xDRs or OSS call trace records: start time, result, release cause, serving cell, device type code; IMSI and MSISDN masked at source; two weeks." }]);
    ctx.step(0, "run");
    const tabs = []; for (const f of await TK.ran.expand(ctx, F.rec)) { const tb = await f.table(); tabs.push({ f, tb }); }
    const locT = []; for (const f of await TK.ran.expand(ctx, F.loc || [])) locT.push({ f, tb: await f.table() });
    let nRows = 0; tabs.forEach((x) => (nRows += x.tb.rows.length));
    ctx.step(0, "ok", `${tabs.length} file(s), ${TK.fmt(nRows)} call records, ${tabs[0].tb.headers.length} columns`);

    // step 1: masking verified, before anything else is read
    ctx.step(1, "run");
    const clear = []; let checked = 0;
    for (const { f, tb } of tabs.concat(locT)) {
      tb.headers.forEach((h, k) => {
        const id = TK.mask.idColumn(h), imeiCol = /imei|pei/i.test(h); let n = 0;
        for (let i = 0; i < tb.rows.length; i++) { const v = String(tb.rows[i][k] == null ? "" : tb.rows[i][k]).trim(); if (!v) continue; checked++;
          if ((id || imeiCol) && /^\+?\d{9,17}$/.test(v)) n++;
          else if (!id && v.length >= 9 && /\d{9}/.test(v) && TK.mask.text(v) !== v) n++; }
        if (n) clear.push(`${f.name} · column "${h}": ${n} value(s)`);
      });
    }
    TK.mask.reset();
    if (clear.length) ctx.fail("Identities in clear: the file is rejected before anything else is read.", [{ what: "Records masked at source", how: `Replace IMSI and MSISDN with tokens at export, and keep only the 8-digit type code (and 2-digit software version) of the IMEI. Found: ${clear.slice(0, 4).join("; ")}${clear.length > 4 ? "…" : ""}` }]);
    ctx.step(1, "ok", `${TK.fmt(checked)} values checked: no IMSI, MSISDN or full IMEI in clear`);

    // step 2: time to UTC
    ctx.step(2, "run");
    const calls = [];
    for (const { f, tb } of tabs) {
      const ti = tb.idx([/^(start[ _]?time|setup[ _]?time|call[ _]?start|time|timestamp|start|date[ _]?time)$/i, /start|time/i]), ri = tb.idx([/^(result|outcome|status|call[ _]?result|end[ _]?status|disposition)$/i, /result|outcome/i]);
      const ki = tb.idx([/^(cause|release[ _]?cause|end[ _]?cause|failure[ _]?cause|sip[ _]?(code|cause)|reason)$/i, /cause|reason/i]), ci = tb.idx([/^(cell|cell[ _]?(id|name)|ecgi|ncgi|serving[ _]?cell|last[ _]?cell)$/i, /cell|cgi/i]);
      const ai = tb.idx([/^(tac|type[ _]?code|device[ _]?tac|imei[ _]?tac)$/i, /tac/i]), vi = tb.idx([/^(svn|sw[ _]?version|software[ _]?version|imeisv[ _]?svn|firmware)$/i, /svn|firmware/i]);
      const ii = tb.idx([/^(call[ _]?id|id|record[ _]?id|xdr[ _]?id|correlation[ _]?id)$/i, /call[ _]?id/i]), lai = tb.idx([/^(lat|latitude)$/i]), loi = tb.idx([/^(lon|lng|long|longitude)$/i]), gi = tb.idx([/^(grid|grid[ _]?square|bin|square)$/i]);
      if (ti < 0 || ci < 0 || (ri < 0 && ki < 0)) { ctx.log(`${f.name}: needs time, cell and result or cause columns; found ${tb.headers.join(", ")}`, "e"); continue; }
      for (const r of tb.rows) { const t = TK.parseTime(r[ti]); if (!Number.isFinite(t)) continue; calls.push({ id: ii >= 0 ? String(r[ii]) : "", t, res: ri >= 0 ? String(r[ri] || "") : "", cause: ki >= 0 ? String(r[ki] || "") : "", cell: String(r[ci] || "").trim(), tac: ai >= 0 ? String(r[ai] || "").replace(/\D/g, "").slice(0, 8) : "", svn: vi >= 0 ? String(r[vi] || "").trim() : "", lat: lai >= 0 ? TK.num(r[lai]) : NaN, lon: loi >= 0 ? TK.num(r[loi]) : NaN, grid: gi >= 0 ? String(r[gi] || "") : "" }); }
    }
    if (!calls.length) ctx.fail("No call with a readable time was found.", [{ what: "Per-call records", how: "A start time column, ISO 8601 with a zone preferably." }]);
    const ts = TK.time.stats, offs = Object.keys(ts.offsets).map(Number); const off = TK.ran.zone();
    calls.sort((a, b) => a.t - b.t);
    const from = calls[0].t, to = calls[calls.length - 1].t;
    ctx.step(2, "ok", `${TK.fmt(calls.length)} calls, ${new Date(from).toISOString().slice(0, 16).replace("T", " ")} to ${new Date(to).toISOString().slice(0, 16).replace("T", " ")} UTC · ${ts.withZone ? `${TK.fmt(ts.withZone)} times with a zone (${offs.map(offLab).join(", ")})` : "times without a zone, read in the zone you chose"}`);

    // step 3: causes decoded
    ctx.step(3, "run");
    let nFail = 0; const famN = {}; const unm = new Map();
    for (const c of calls) { c.fam = famOf(c.res, c.cause); c.phase = c.fam ? phaseOf(c.res) : ""; if (c.fam) { nFail++; famN[c.fam] = (famN[c.fam] || 0) + 1; if (c.fam === "Other network") unm.set(c.cause || "(blank)", (unm.get(c.cause || "(blank)") || 0) + 1); } }
    ctx.step(3, nFail ? "ok" : "warn", `${TK.fmt(nFail)} failures in ${TK.fmt(calls.length)} calls (${TK.fmt((10000 * nFail) / calls.length, 0)} per 10,000): ${FAM.filter((k) => famN[k]).map((k) => `${low(k)} ${TK.fmt(famN[k])}`).join(", ")}`);

    // step 4: devices named, locations joined
    ctx.step(4, "run");
    const tacs = new Map(); for (const f of F.tac || []) { const tb = await f.table(); const ai = tb.idx([/^(tac|type[ _]?code)$/i, /tac/i]), mi = tb.idx([/^(maker|brand|manufacturer|vendor|oem)$/i]), di = tb.idx([/^(model|device|marketing[ _]?name|name)$/i, /model/i]), gi = tb.idx([/^(group|device[ _]?group|family|segment)$/i]); if (ai < 0) continue; tb.rows.forEach((r) => { const k = String(r[ai] || "").replace(/\D/g, "").slice(0, 8); if (k) tacs.set(k, { maker: mi >= 0 ? String(r[mi] || "").trim() : "", model: di >= 0 ? String(r[di] || "").trim() : "", group: gi >= 0 ? String(r[gi] || "").trim() : "" }); }); }
    const locs = new Map(); for (const { tb } of locT) { const ii = tb.idx([/^(call[ _]?id|id|record[ _]?id|xdr[ _]?id)$/i, /id/i]), la = tb.idx([/^(lat|latitude)$/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i]), gi = tb.idx([/^(grid|grid[ _]?square|bin|square)$/i]); if (ii < 0) continue; tb.rows.forEach((r) => locs.set(String(r[ii]), { lat: la >= 0 ? TK.num(r[la]) : NaN, lon: lo >= 0 ? TK.num(r[lo]) : NaN, grid: gi >= 0 ? String(r[gi] || "") : "" })); }
    const dLat = gridM / 110570; let named = 0, located = 0;
    for (const c of calls) {
      const d = tacs.get(c.tac); c.dev = d ? (d.group || [d.maker, d.model].filter(Boolean).join(" ") || `TAC ${c.tac}`) : c.tac ? `TAC ${c.tac}` : "unknown device"; if (d) named++;
      c.fw = c.svn ? `${c.dev} · software ${c.svn}` : "";
      if (!Number.isFinite(c.lat) && c.id && locs.has(c.id)) { const l = locs.get(c.id); c.lat = l.lat; c.lon = l.lon; if (!c.grid) c.grid = l.grid; }
      if (Number.isFinite(c.lat) && Number.isFinite(c.lon)) { const row = Math.floor(c.lat / dLat), dLon = gridM / (111320 * Math.cos(((row + 0.5) * dLat * Math.PI) / 180)); c.sq = `${row}:${Math.floor(c.lon / dLon)}`; located++; }
      else if (c.grid) { c.sq = "g:" + c.grid; located++; }
    }
    ctx.step(4, "ok", `${TK.uniq(calls.map((c) => c.dev)).length} device types${tacs.size ? `, ${TK.fmt(100 * named / calls.length, 0)} % named from your table` : " by type code (no device table)"}; ${TK.uniq(calls.map((c) => c.svn).filter(Boolean)).length ? `${TK.uniq(calls.map((c) => c.fw).filter(Boolean)).length} device and software pairs` : "no software version column"}; ${TK.fmt(100 * located / calls.length, 0)} % of calls located${located ? ` on ${gridM} m squares` : ""}`);

    // step 5: patterns grouped across every combination
    ctx.step(5, "run");
    const dims = { cell: (c) => c.cell && "cell:" + c.cell, dev: (c) => "dev:" + c.dev, fw: (c) => c.fw && "fw:" + c.fw, sq: (c) => c.sq && "sq:" + c.sq };
    const pairs = [["dev", "cell"], ["fw", "cell"], ["dev", "sq"], ["fw", "sq"], ["cell", "sq"]];
    const callsBy = new Map(), failBy = new Map(), famTot = {};
    const inc = (m, k) => m.set(k, (m.get(k) || 0) + 1);
    for (const c of calls) {
      const keys = []; for (const d of Object.keys(dims)) { const k = dims[d](c); if (k) keys.push(k); }
      for (const [a, b] of pairs) { const ka = dims[a](c), kb = dims[b](c); if (ka && kb) keys.push(ka + "|" + kb); }
      c.keys = keys; keys.forEach((k) => inc(callsBy, k));
      if (c.fam) { famTot[c.fam] = (famTot[c.fam] || 0) + 1; keys.forEach((k) => inc(failBy, c.fam + "#" + k)); }
    }
    const N = calls.length, cand = []; const nTests = Array.from(failBy.values()).filter((f) => f >= minF).length || 1, alpha = 0.01 / nTests;   // the threshold shared by every combination tested
    for (const [fk, f] of failBy) {
      if (f < minF) continue; const [fam, key] = fk.split("#"); const n = callsBy.get(key) || 0; if (!n) continue;
      const restN = N - n, restF = famTot[fam] - f; const base = restN > 0 ? restF / restN : 0; const rate = f / n; const lift = base > 0 ? rate / base : Infinity;
      if (lift < L) continue; const exp = n * base, p = ptail(f, Math.max(exp, 1e-9)); if (p > alpha) continue;
      cand.push({ fam, key, parts: key.split("|"), n, f, rate, base, lift, excess: f - exp, p });
    }
    cand.sort((a, b) => b.excess - a.excess);
    const covers = (gen, spec) => gen.fam === spec.fam && gen.parts.every((g) => spec.parts.some((s) => s === g || (g.startsWith("dev:") && s.startsWith("fw:") && s.slice(3).startsWith(g.slice(4) + " · "))));
    const kept = [];
    for (const c of cand) {
      const gen = kept.find((k) => covers(k, c)); if (gen) { if (c.excess >= 0.8 * gen.excess) kept.splice(kept.indexOf(gen), 1, c); continue; }
      if (kept.some((k) => covers(c, k) && k.excess >= 0.8 * c.excess)) continue;
      kept.push(c); if (kept.length >= 40) break;
    }
    kept.sort((a, b) => b.excess - a.excess);
    // label, place and timing per pattern
    const sqCenter = (k) => { if (k.startsWith("g:")) return null; const [a, b] = k.split(":").map(Number); const la = (a + 0.5) * dLat; const dLon = gridM / (111320 * Math.cos((la * Math.PI) / 180)); return { lat: la, lon: (b + 0.5) * dLon, dLon }; };
    const sqName = (k) => { const c = sqCenter(k); return c ? `square at ${c.lat.toFixed(4)}, ${c.lon.toFixed(4)}` : `grid square ${k.slice(2)}`; };
    const nice = (p) => (p.startsWith("cell:") ? `cell ${p.slice(5)}` : p.startsWith("dev:") ? p.slice(4) : p.startsWith("fw:") ? p.slice(3) : p.startsWith("sq:") ? sqName(p.slice(3)) : p);
    for (const k of kept) {
      const sq = k.parts.find((p) => p.startsWith("sq:")); k.where = sq ? sqCenter(sq.slice(3)) : null;
      const set = calls.filter((c) => c.fam === k.fam && k.parts.every((p) => c.keys.includes(p)));
      k.first = set.length ? set[0].t : NaN; k.days = TK.uniq(set.map((c) => TK.ran.day(c.t, off))).length;
      k.phase = Math.round((100 * set.filter((c) => c.phase === "setup").length) / (set.length || 1));
      k.cells = TK.uniq(set.map((c) => c.cell)); k.causes = Array.from(TK.groupBy(set, (c) => c.cause)).map(([a, v]) => [a, v.length]).sort((a, b) => b[1] - a[1]);
      if (!sq) { const loc = set.filter((c) => c.sq); const g = Array.from(TK.groupBy(loc, (c) => c.sq)).sort((a, b) => b[1].length - a[1].length)[0]; if (g && g[1].length >= Math.max(10, 0.5 * loc.length)) k.hot = { sq: g[0], n: g[1].length, share: g[1].length / loc.length, located: loc.length, where: sqCenter(g[0]) }; }
    }
    // a street square that only repeats a cell's or a device's pattern is folded into it
    for (const k of kept.slice()) if (k.hot) kept.filter((x) => x !== k && x.fam === k.fam && x.parts.includes("sq:" + k.hot.sq) && x.parts.every((p) => p.startsWith("sq:") || k.parts.includes(p))).forEach((x) => { Object.assign(k.hot, { lift: x.lift, calls: x.n, f: x.f }); kept.splice(kept.indexOf(x), 1); });
    kept.forEach((k) => { k.pl = k.parts.map(nice).join(" · "); k.label = `${k.fam} · ${k.pl}`; k.hotText = k.hot ? `${TK.fmt(100 * k.hot.share, 0)} % of its located failures in one ${gridM} m ${sqName(k.hot.sq)}` : ""; });
    // device view: rate per family per device, and per software version
    const devs = Array.from(TK.groupBy(calls, (c) => c.dev)).map(([dev, cs]) => ({ dev, n: cs.length, f: {}, fws: Array.from(TK.groupBy(cs.filter((c) => c.svn), (c) => c.svn)).map(([svn, x]) => ({ svn, n: x.length, first: x[0].t, f: x.reduce((m, c) => { if (c.fam) m[c.fam] = (m[c.fam] || 0) + 1; return m; }, {}) })).sort((a, b) => a.first - b.first) })).sort((a, b) => b.n - a.n);
    for (const c of calls) if (c.fam) { const d = devs.find((x) => x.dev === c.dev); d.f[c.fam] = (d.f[c.fam] || 0) + 1; }
    // places: failures and calls per square, for the map
    const sqs = Array.from(TK.groupBy(calls.filter((c) => c.sq && !c.sq.startsWith("g:")), (c) => c.sq)).map(([k, cs]) => ({ k, n: cs.length, f: cs.filter((c) => c.fam).length, c: sqCenter(k), cells: TK.uniq(cs.map((c) => c.cell)) }));
    const cellPos = Array.from(TK.groupBy(calls.filter((c) => Number.isFinite(c.lat)), (c) => c.cell)).map(([cell, cs]) => ({ cell, lat: TK.median(cs.map((c) => c.lat)), lon: TK.median(cs.map((c) => c.lon)), n: cs.length }));
    const days = TK.uniq(calls.map((c) => TK.ran.day(c.t, off))).sort((a, b) => a - b);
    ctx.step(5, kept.length ? "ok" : "ok", kept.length ? `${TK.fmt(cand.length)} combinations stand out at ${L}× or more; ${kept.length} pattern(s) kept after merging the overlaps · top: ${kept[0].label}` : `no combination reaches ${L}× with ${minF} failures or more`);
    calls.forEach((c) => delete c.keys);
    return { calls, N, cand: cand.length, nFail, famN, famTot, kept, devs, sqs, cellPos, days, off, L, minF, gridM, unm: Array.from(unm.entries()), located, nTests };
  }

  /* ---------- visuals ---------- */
  const low = (t) => String(t).replace(/^[A-Z](?=[a-z])/, (x) => x.toLowerCase());
  const per10k = (f, n) => (n > 0 ? (10000 * f) / n : NaN);
  function matrixSvg(res) {
    const fams = FAM.filter((k) => res.famTot[k]), top = res.devs.slice(0, 4), cols = top.map((d) => d.dev).concat(res.devs.length > 4 ? ["Others"] : []);
    const colN = top.map((d) => d.n).concat(res.devs.length > 4 ? [TK.sum(res.devs.slice(4).map((d) => d.n))] : []);
    const colF = (fam, j) => (j < top.length ? top[j].f[fam] || 0 : TK.sum(res.devs.slice(4).map((d) => d.f[fam] || 0)));
    const vals = [], txt = [], marks = [];
    fams.forEach((fam, i) => { const base = per10k(res.famTot[fam], res.N); vals.push(cols.map((_, j) => { const r = per10k(colF(fam, j), colN[j]); return Math.max(0, Math.min(1, (r / base - 1) / 1.5)); })); txt.push(cols.map((_, j) => TK.fmt(per10k(colF(fam, j), colN[j]), 0))); cols.forEach((cname, j) => { if (res.kept.some((k) => k.fam === fam && k.parts.some((p) => p === "dev:" + cname || (p.startsWith("fw:") && p.slice(3).startsWith(cname + " · "))))) marks.push({ r: i, c: j }); }); });
    return TK.viz.heat(fams, cols, vals, txt, { lw: 170, marks });
  }
  function patternsSvg(res) { return TK.viz.bars(res.kept.slice(0, 8).map((k) => ({ label: TK.viz.clip(k.pl.replace(/^cell /, "Cell "), 34), sub: `${k.fam} · ${TK.fmt(per10k(k.f, k.n), 0)} vs ${TK.fmt(10000 * k.base, 0)} per 10k`, value: k.excess, text: TK.fmt(k.excess, 0), color: FC[k.fam], tag: `${TK.fmt(k.lift, 1)}× · ${k.f} failures`, tagColor: FC[k.fam] })), { lw: 280, vw: 56, tagw: 150 }); }
  function fwSvg(res, k) {
    const fwp = k.parts.find((p) => p.startsWith("fw:")), dvp = k.parts.find((p) => p.startsWith("dev:"));
    const dev = fwp ? res.devs.find((d) => fwp.slice(3).startsWith(d.dev + " · ")) : dvp ? res.devs.find((d) => d.dev === dvp.slice(4)) : null; if (!dev || !dev.fws.length) return "";
    const svn = fwp ? fwp.slice(3).slice(dev.dev.length + 12) : "";
    const dl = (t) => new Date(t + res.off * 60000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    const items = dev.fws.map((fw) => ({ label: `${dev.dev} · software ${fw.svn}`, sub: `${TK.fmt(fw.n)} calls · first seen ${dl(fw.first)}`, value: per10k(fw.f[k.fam] || 0, fw.n), text: TK.fmt(per10k(fw.f[k.fam] || 0, fw.n), 0), color: fw.svn === svn ? "var(--red)" : "var(--teal)", tag: fw.svn === svn ? "THE PATTERN" : "", tagColor: "var(--red)" }));
    items.push({ label: "Every other phone", sub: `${TK.fmt(res.N - dev.n)} calls`, value: 10000 * ((res.famTot[k.fam] - TK.sum(dev.fws.map((x) => x.f[k.fam] || 0))) / Math.max(1, res.N - dev.n)), text: TK.fmt(10000 * ((res.famTot[k.fam] - TK.sum(dev.fws.map((x) => x.f[k.fam] || 0))) / Math.max(1, res.N - dev.n)), 0), color: "var(--muted)" });
    return TK.viz.bars(items, { lw: 280, vw: 60, tagw: 120 });
  }
  /* what the other versions of the same phone say about the pattern */
  function swNote(res, k) {
    const fwp = k.parts.find((p) => p.startsWith("fw:")), dev = fwp && res.devs.find((d) => fwp.slice(3).startsWith(d.dev + " · ")); if (!dev) return "The pattern covers every software version of this phone.";
    const rest = dev.fws.filter((x) => fwp.slice(3) !== `${dev.dev} · software ${x.svn}`), n = TK.sum(rest.map((x) => x.n)), f = TK.sum(rest.map((x) => x.f[k.fam] || 0)); if (!n) return "All calls of this phone in the file use this software, so it cannot be compared with another version.";
    return f / n < res.L * k.base ? `The other software of the same phone fails at ${TK.fmt(per10k(f, n), 0)} per 10,000, close to all other phones. Look at the phone software first.` : `The other software of the same phone also fails more than other phones (${TK.fmt(per10k(f, n), 0)} per 10,000), so the software alone does not explain it.`;
  }
  function mapSvg(res, k) {
    const sq = res.sqs.filter((s) => s.c && s.n >= 15); if (!sq.length) return "";
    const base = res.nFail / res.N; const hotK = new Set(res.kept.flatMap((x) => x.parts.filter((p) => p.startsWith("sq:")).map((p) => p.slice(3)).concat(x.hot ? [x.hot.sq] : [])));
    const cells = sq.map((s) => { const lift = per10k(s.f, s.n) / (10000 * base); return { lat: s.c.lat, lon: s.c.lon, km: res.gridM / 2000, color: hotK.has(s.k) ? "var(--red)" : lift >= 1.5 ? "var(--amber)" : "var(--teal)", op: hotK.has(s.k) ? 0.9 : Math.min(0.75, 0.15 + s.n / 400) }; });
    const pts = res.cellPos.map((c) => ({ lat: c.lat, lon: c.lon, r: 2.5, color: "var(--navy)", op: 0.7 }));
    const labels = res.kept.filter((x) => x.where || (x.hot && x.hot.where)).slice(0, 3).map((x, i) => { const w = x.where || x.hot.where; return { lat: w.lat, lon: w.lon, text: `${low(x.fam)} · ${x.parts.some((p) => p.startsWith("cell:")) ? x.pl.split(" · ")[0] : TK.fmt(x.lift, 0) + "×"}`, anchor: "start", dx: 14, dy: -6 - i * 16, color: "var(--red)" }; });
    return TK.viz.map({ cells, points: pts, labels, legend: [{ label: "pattern square", color: "var(--red)" }, { label: "1.5× the average or more", color: "var(--amber)" }, { label: "around the average", color: "var(--teal)" }, { label: "cell (middle of its calls)", color: "var(--navy)" }], h: 440 }).replace(/(<text [^>]*style=")/g, "$1paint-order:stroke;stroke:var(--mapbg);stroke-width:5px;stroke-linejoin:round;");
  }

  function render(res, el) {
    const top = res.kept[0], devP = res.kept.find((k) => k.parts.some((p) => p.startsWith("fw:") || p.startsWith("dev:"))), placeP = res.kept.find((k) => k.where || k.hot);
    el.append(TK.ui.tiles([
      { k: "Failures", v: TK.fmt(res.nFail), d: `${TK.fmt(per10k(res.nFail, res.N), 0)} per 10,000 of ${TK.fmt(res.N)} calls`, state: "info" },
      { k: "Patterns", v: String(res.kept.length), d: `${res.L}× or more, ${res.minF}+ failures each`, state: res.kept.length ? "warn" : "good" },
      { k: "Biggest fix", v: top ? TK.fmt(top.excess, 0) : "–", d: top ? `fewer failures after fixing ${top.pl}` : "no pattern stands out", state: top ? "bad" : "good" },
      { k: "Located calls", v: `${TK.fmt((100 * res.located) / res.N, 0)} %`, d: `on ${res.gridM} m squares`, state: "info" },
    ]));
    const ms = matrixSvg(res); el.appendChild(cardT("Failures per 10,000 calls · cause by device type", ms, { svg: ms, png: "Cause_By_Device", src: "colour: against the cause's network average · boxed: a pattern", note: res.kept.filter((k) => k.parts.some((p) => p.startsWith("dev:") || p.startsWith("fw:"))).slice(0, 2).map((k) => `${k.pl}: ${low(k.fam)} ${TK.fmt(k.lift, 1)}× everyone else`).join("; ") }));
    if (res.kept.length) { const ps = patternsSvg(res); el.appendChild(cardT("Patterns, ranked by failures a fix would remove", ps, { svg: ps, png: "Failure_Patterns", src: "bar: failures above the rest of the network's rate" })); }
    if (devP) { const fs = fwSvg(res, devP); if (fs) el.appendChild(cardT(`${devP.pl} · ${low(devP.fam)} by software version`, fs, { svg: fs, png: "Device_Software_Versions", src: "failures per 10,000 calls, each software version of the model", note: `${swNote(res, devP)}${devP.days < 10 ? ` Seen on ${devP.days} day(s) only, since this version appeared.` : ""}` })); }
    const mp = mapSvg(res); if (mp) el.appendChild(cardT("Where failures cluster", mp, { svg: mp, png: "Failure_Hotspots", src: `${res.gridM} m squares with 15+ located calls`, note: placeP ? `${placeP.label}: ${placeP.f} failures in ${TK.fmt(placeP.n)} calls, ${TK.fmt(placeP.lift, 1)}× the rest of the network${placeP.hot ? `; ${placeP.hotText}${placeP.hot.lift ? ` (${TK.fmt(placeP.hot.lift, 0)}× there)` : ""}` : ""}.` : "" }));
    el.appendChild(cardT("Every pattern kept", TK.ui.table(["Pattern", "Cause", "Calls", "Failures", "Per 10,000", "Everyone else", "Lift", "Fix removes", "Days seen", "Setup share"], res.kept.map((k) => [k.pl + (k.hot ? ` · ${TK.fmt(100 * k.hot.share, 0)} % in one square` : ""), k.fam, k.n, k.f, TK.fmt(per10k(k.f, k.n), 0), TK.fmt(10000 * k.base, 0), `${TK.fmt(k.lift, 1)}×`, Math.round(k.excess), k.days, `${k.phase} %`]))));
    if (res.unm.length) el.appendChild(cardT("Failures with a cause not mapped", TK.ui.table(["Cause as exported", "Failures"], res.unm.sort((a, b) => b[1] - a[1]).slice(0, 15))));
  }

  /* ---------- deliverables ---------- */
  const lab = (k) => k.pl;
  const sqText = (k) => { const w = k.where || (k.hot && k.hot.where); return w ? `${w.lat.toFixed(5)}, ${w.lon.toFixed(5)}` : ""; };
  async function patternsDoc(res, f) {
    if (f === "xlsx") return xlsxT([{ name: "Patterns", headers: ["Rank", "Pattern", "Cause", "Calls", "Failures", "Per 10,000 calls", "Everyone else per 10,000", "Lift", "Failures a fix removes", "Days seen", "First failure (UTC)", "Setup failures (%)", "Square centre (lat, lon)", "Cells", "Top cause as exported"], rows: res.kept.map((k, i) => [i + 1, lab(k), k.fam, k.n, k.f, Math.round(per10k(k.f, k.n) * 10) / 10, Math.round(10000 * k.base * 10) / 10, Math.round(k.lift * 100) / 100, Math.round(k.excess), k.days, new Date(k.first).toISOString().slice(0, 16).replace("T", " "), k.phase, sqText(k), k.cells.slice(0, 6).join(", "), k.causes[0] ? k.causes[0][0] : ""]) }, { name: "Cause by device", headers: ["Device"].concat(FAM.filter((x) => res.famTot[x]).map((x) => `${x} per 10,000`)).concat(["Calls"]), rows: res.devs.map((d) => [d.dev].concat(FAM.filter((x) => res.famTot[x]).map((x) => Math.round(per10k(d.f[x] || 0, d.n) * 10) / 10)).concat([d.n])) }], { title: "Failure patterns" });
    const blocks = [{ h: "What stands out" }, { p: `${TK.fmt(res.nFail)} failures in ${TK.fmt(res.N)} calls (${TK.fmt(per10k(res.nFail, res.N), 0)} per 10,000). Every combination of cause with cell, device type, software version and street square was counted; ${res.kept.length} pattern(s) reach ${res.L}× the rate of everything else with ${res.minF} failures or more.` },
      { svg: patternsSvg(res), caption: "Patterns ranked by the failures a fix would remove" }, { svg: matrixSvg(res), caption: "Failures per 10,000 calls, cause by device type; boxed cells hold a pattern" }];
    for (const k of res.kept.slice(0, 6)) {
      blocks.push({ h: `${lab(k)} · ${k.fam}`, level: 2 }, { kv: [["Calls", TK.fmt(k.n)], ["Failures", `${k.f} (${TK.fmt(per10k(k.f, k.n), 0)} per 10,000)`], ["Everyone else", `${TK.fmt(10000 * k.base, 0)} per 10,000`], ["Lift", `${TK.fmt(k.lift, 1)}×`], ["A fix removes", `about ${TK.fmt(k.excess, 0)} failures over the window`], ["Seen on", `${k.days} day(s), first ${new Date(k.first + res.off * 60000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })}`], ["Cells", k.cells.slice(0, 6).join(", ") + (k.cells.length > 6 ? "…" : "")], ["Top cause", k.causes[0] ? `${k.causes[0][0]} (${k.causes[0][1]})` : "–"]].concat(k.where || k.hot ? [["Street square", `${sqText(k)}${k.hot ? ` · ${k.hotText}` : ""}`]] : []) });
      const fs = fwSvg(res, k); if (fs) blocks.push({ svg: fs, caption: "Failures per 10,000 calls, by software version of the model" });
    }
    const mp = mapSvg(res); if (mp) blocks.push({ h: "Where failures cluster" }, { svg: mp, caption: `${res.gridM} m squares · red: pattern squares` });
    blocks.push({ h: "Method" }, { bullets: ["Records were checked for identities in clear before anything else; IMSI and MSISDN arrive as tokens, and only the device type code and software version are kept.", "Each failure's cause is decoded into one family: radio link failure, handover failure, core release, IMS timeout, IMS error; busy, cancelled and declined calls are not failures.", "Every combination of cause with cell, device type, software version and street square is counted; a pattern is kept when its rate is at the lift you set against everything else, with a Poisson test at 1 % shared across every combination tested, so chance hits among thousands of combinations are not reported.", "\"A fix removes\" is the failures above the rate of everything else, the gain if the pattern is fixed."] });
    return docT({ title: "Call failure patterns", subtitle: `${res.kept.length} pattern(s) · ${TK.fmt(res.nFail)} failures · ${TK.fmt(res.N)} calls`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }
  function kml(res) {
    const sq = res.sqs.filter((s) => s.c && s.f > 0), base = res.nFail / res.N, hot = new Set(res.kept.filter((x) => x.where).flatMap((x) => x.parts.filter((p) => p.startsWith("sq:")).map((p) => p.slice(3))));
    const e = TK.esc, dLat = res.gridM / 110570;
    const poly = (s) => { const la = s.c.lat - dLat / 2, lb = s.c.lat + dLat / 2, oa = s.c.lon - s.c.dLon / 2, ob = s.c.lon + s.c.dLon / 2; return `${oa},${la},0 ${ob},${la},0 ${ob},${lb},0 ${oa},${lb},0 ${oa},${la},0`; };
    let x = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Failure hotspots</name>\n<Style id="hot"><LineStyle><color>ff2318b4</color><width>2</width></LineStyle><PolyStyle><color>a02318b4</color></PolyStyle></Style>\n<Style id="warm"><LineStyle><color>ff0847b5</color></LineStyle><PolyStyle><color>6008b7f5</color></PolyStyle></Style>\n<Style id="norm"><LineStyle><color>ff8c8705</color></LineStyle><PolyStyle><color>308c8705</color></PolyStyle></Style>\n`;
    for (const s of sq) { const lift = per10k(s.f, s.n) / (10000 * base); x += `<Placemark><name>${s.f} failures · ${s.n} calls</name><description>${e(`${TK.fmt(per10k(s.f, s.n), 0)} per 10,000 calls (${TK.fmt(lift, 1)}x the average); cells ${s.cells.join(", ")}`)}</description><styleUrl>#${hot.has(s.k) ? "hot" : lift >= 1.5 ? "warm" : "norm"}</styleUrl><Polygon><outerBoundaryIs><LinearRing><coordinates>${poly(s)}</coordinates></LinearRing></outerBoundaryIs></Polygon></Placemark>\n`; }
    return x + "</Document></kml>\n";
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-10", name: "Call Failure Explorer", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Searches two weeks of voice calls for failures that have something in common: the same cell, the same phone model, the same software or the same street. The patterns are ranked by how many failures would go away if you fixed them.",
    intro: "Load call records in which subscriber numbers are already replaced by tokens, a list with the names of phone types, and the call positions if you have them. Every combination of cause, cell, phone and place is counted and compared with all other calls.",
    inputs: [
      { id: "rec", name: "Per-call records", get: "Probe xDRs or OSS call trace records", fmt: "CSV or Excel: call id, start time, result, cause, cell, type code (TAC), software version. IMSI and MSISDN must be tokens already.", accept: ".csv,.xlsx,.txt,.zip,.gz" },
      { id: "tac", name: "Device type names", get: "Your device database (GSMA type code licence)", fmt: "CSV or Excel: type code, maker, model", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "loc", name: "Location, where available", get: "Probes or MDT", fmt: "CSV or Excel: call id with latitude and longitude, or with the name of a square", accept: ".csv,.xlsx,.txt,.zip,.gz", optional: true },
      { id: "minF", name: "Smallest pattern", get: "Your analysis policy", fmt: "A combination needs this many failures to be shown.", field: { type: "number", value: 20, unit: "failures", step: 5, min: 3, sample: true } },
      { id: "lift", name: "Stands out at", get: "Your analysis policy", fmt: "The failure rate must be this many times the rate of all other calls.", field: { type: "number", value: 2, unit: "×", step: 0.5, min: 1.2, sample: true } },
      { id: "grid", name: "Street square", get: "Your analysis policy", fmt: "Length of one side of a map square.", field: { type: "number", value: 250, unit: "m", step: 50, min: 50, sample: true } },
    ],
    steps: ["Integrity check", "Masking verified", "Time to UTC", "Causes decoded", "Devices named", "Patterns grouped"],
    miss: "If a subscriber number, a phone number or a full IMEI is found in clear, the page stops and tells you the column. Without positions the search still runs on cells, phones and software.",
    sample, run: runTidy, render: renderTidy,
    css: 'body[data-layout="board"] .res{row-gap:0}body[data-layout="board"] .res>.card,body[data-layout="board"] .res>.tiles{margin-bottom:16px}',   // the tiles span 40 grid rows: without this the empty rows leave a tall gap under the last card
    who: "For quality teams that handle voice complaints, and for those who talk to phone makers.",
    limits: ["Busy, cancelled, declined and unanswered calls are not failures. SIP 404, 480 and 484 are left out too, because they usually speak of the called side.", "Something in common is not a proof. A phone model that is popular in one town can look bad because of the network there.", "Positions exist for some calls only, so a street with few located calls can be missed.", "A pattern must also pass a chance test: with no real pattern in the files, a false one should show up in fewer than 1 run in 100."],
    sources: [["3GPP TS 36.413", "https://www.3gpp.org/dynareport/36413.htm", "the radio and transport causes"], ["RFC 3261", "https://www.rfc-editor.org/rfc/rfc3261", "the SIP response codes"], ["ITU-T Q.850", "https://www.itu.int/rec/T-REC-Q.850", "the release causes of telephone calls, when the records use them"]],
    facts: (r) => { const t = r.kept[0], F = (k) => r.famN[k] || 0; return { calls: r.N, failures: r.nFail, radio_link: F("Radio link failure"), handover: F("Handover failure"), core: F("Core release"), ims_timeout: F("IMS timeout"), ims_error: F("IMS error"), located_pct: (100 * r.located) / r.N, combinations_over_level: r.cand, patterns: r.kept.length, top_cause: t ? t.fam : "", top_calls: t ? t.n : 0, top_failures: t ? t.f : 0, top_others_per_10000: t ? 1e4 * t.base : 0, top_fix_removes: t ? t.excess : 0, all_fixes_remove: TK.sum(r.kept.map((k) => k.excess)), phone_patterns: r.kept.filter((k) => k.parts.some((p) => p.startsWith("dev:") || p.startsWith("fw:"))).length }; },
    verdict: (r) => {
      const a = `${TK.fmt(r.nFail)} of ${TK.fmt(r.N)} calls failed.`, t = r.kept[0], n = r.kept.length, u = r.kept[1]; if (!t) return `${a} No cell, phone or place stands out at ${r.L} times the rate of all other calls.`;
      const at = (k) => (k.parts.some((p) => p.startsWith("cell:") || p.startsWith("sq:")) ? "in" : "on"), x = (k) => `${TK.fmt(k.lift, k.lift < 10 ? 1 : 0)} times`;
      return `${a} ${n === 1 ? "One pattern stands" : `${n} patterns stand`} out. The largest is <b>${low(t.fam)} ${at(t)} ${t.pl}</b>, ${x(t)} as frequent as elsewhere${t.hot && t.hot.share >= 0.5 ? `, with ${t.hot.share > 0.995 ? "all" : TK.fmt(100 * t.hot.share, 0) + " %"} of its located failures in one ${r.gridM} m square` : ""}. A fix would remove <b>about ${TK.fmt(t.excess, 0)} failures</b> in a period like this one.${u ? ` Next comes ${low(u.fam)} ${at(u)} ${u.pl}.` : ""}`;
    },
    deliver: [
      { name: "Failure_Patterns", fmt: ["pdf", "xlsx"], desc: "Each pattern with its counts, its rate against all other calls, and its place.", make: async (res, f) => ({ filename: TK.fileName("Failure_Patterns", f), data: await patternsDoc(res, f) }) },
      { name: "Device_Issues", fmt: ["xlsx"], desc: "Phone models and software versions with the figures to send to the maker.", make: async (res) => xlsxT([
        { name: "Device issues", headers: ["Device", "Software", "Cause", "Calls", "Failures", "Per 10,000 calls", "Everyone else per 10,000", "Lift", "Failures a fix removes", "First seen (UTC)", "Evidence"], rows: res.kept.filter((k) => k.parts.some((p) => p.startsWith("dev:") || p.startsWith("fw:"))).map((k) => { const fw = k.parts.find((p) => p.startsWith("fw:")), dv = k.parts.find((p) => p.startsWith("dev:")); const dev = fw ? res.devs.find((d) => fw.slice(3).startsWith(d.dev + " · ")) : null; const name = dev ? dev.dev : dv ? dv.slice(4) : ""; const svn = fw && dev ? fw.slice(3).slice(dev.dev.length + 12) : "all"; const others = dev ? dev.fws.filter((x) => x.svn !== svn).map((x) => `software ${x.svn}: ${TK.fmt(per10k(x.f[k.fam] || 0, x.n), 0)} per 10,000`).join("; ") : ""; return [name, svn, k.fam, k.n, k.f, Math.round(per10k(k.f, k.n) * 10) / 10, Math.round(10000 * k.base * 10) / 10, Math.round(k.lift * 100) / 100, Math.round(k.excess), new Date(k.first).toISOString().slice(0, 10), `${k.cells.length} cells, ${k.days} days${others ? `; same model, ${others}` : ""}`]; }) },
        { name: "Software versions", headers: ["Device", "Software", "Calls", "First seen (UTC)"].concat(FAM.filter((x) => res.famTot[x]).map((x) => `${x} per 10,000`)), rows: res.devs.flatMap((d) => d.fws.map((x) => [d.dev, x.svn, x.n, new Date(x.first).toISOString().slice(0, 10)].concat(FAM.filter((y) => res.famTot[y]).map((y) => Math.round(per10k(x.f[y] || 0, x.n) * 10) / 10)))) },
      ], { title: "Device issues" }) },
      { name: "Failure_Hotspots", fmt: ["png", "kml"], desc: "The map squares with their failures, as a picture or for a map program.", make: async (res, f) => (f === "kml" ? { filename: TK.fileName("Failure_Hotspots", "kml"), data: kml(res) } : { filename: TK.fileName("Failure_Hotspots", "png"), data: (await pngT(mapSvg(res) || patternsSvg(res), "png", 2)).bytes }) },
    ],
    money: { terms: [{ id: "a", label: "Failures removed per month" }, { id: "b", label: "Revenue per completed call" }, { id: "c", label: "Retuning avoided" }, { id: "d", label: "Cost of retuning" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per month", note: "The revenue of a call and the cost of retuning are yours. For the first box, take the failures that a fix would remove and scale them to a month." },
    tech: [
      "When the failure rate went up and no single alarm or counter explains it.",
      "After a phone maker released new software and complaints started from one model.",
      "To find a tunnel, a bridge or a short road where calls break at the same spot.",
      "To decide what to fix first when there are more complaints than engineers.",
    ],
  });
})();
