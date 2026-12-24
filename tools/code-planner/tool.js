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
    ctx.log(`${f.name}: ZIP, ${n} file${nS(n)} unpacked`);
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
/* RF-01 Code Planner */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  // code spaces: LTE PCI 0–503 and NR PCI 0–1007 (PCI = 3·N_ID(1) + N_ID(2), TS 36.211 §6.11, TS 38.211 §7.4.2.1),
  // UMTS primary scrambling codes 0–511 (TS 25.213 §5.2.2), GSM BSIC = NCC·8 + BCC (TS 23.003 §4.3.2), PRACH logical roots 0–837 (TS 36.211 §5.7.2)
  const SPACE = { LTE: 504, NR: 1008, UMTS: 512 };
  const KT = { collision: { t: "Collision", c: "var(--red)" }, confusion: { t: "Confusion", c: "var(--purple)" }, mod3: { t: "Mod-3 on one site", c: "var(--amber)" }, prach: { t: "PRACH roots overlap", c: "var(--blue)" } };

  /* ---------- sample: cluster 4, 30 sites on five layers, 3 new sites; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(404), lat0 = -1.952, lon0 = 30.045;
    const sites = []; for (let r = 0; r < 5; r++) for (let c = 0; c < 6; c++) sites.push({ id: 4001 + r * 6 + c, lat: lat0 + r * 0.0098 + (rnd() - 0.5) * 0.0012, lon: lon0 + c * 0.0103 + (r % 2) * 0.0051 + (rnd() - 0.5) * 0.0012 });
    const az = (k) => [15, 135, 255][k] + Math.round((rnd() - 0.5) * 20);
    const cells = [];
    sites.forEach((s, i) => {
      const a = [0, 1, 2].map(az);
      a.forEach((x, k) => cells.push({ cell: `L${s.id}${k + 1}`, site: s.id, tech: "LTE", freq: "1300", az: x, s }));
      if (i % 2 === 0) a.forEach((x, k) => cells.push({ cell: `E${s.id}${k + 1}`, site: s.id, tech: "LTE", freq: "6300", az: x, s }));
      if ([7, 8, 9, 13, 14, 15, 20, 21].includes(i)) a.forEach((x, k) => cells.push({ cell: `N${s.id}${k + 1}`, site: s.id, tech: "NR", freq: "636666", az: x, s }));
      if (i < 20) a.forEach((x, k) => cells.push({ cell: `U${s.id}${k + 1}`, site: s.id, tech: "UMTS", freq: "10663", az: x, s }));
      if (i >= 10) a.forEach((x, k) => cells.push({ cell: `G${s.id}${k + 1}`, site: s.id, tech: "GSM", freq: "", az: x, s }));
    });
    // the operator's plan: PCI groups 40–60 reused across the cluster on B3, 100–114 on B20; NR 500+; PSC 0–95; BCCH 2–13 with NCC 3
    const bySite = (c) => sites.findIndex((s) => s.id === c.site), k = (c) => Number(c.cell.slice(-1)) - 1;
    cells.forEach((c) => {
      const i = bySite(c);
      const j = i * 3 + k(c);
      if (c.tech === "LTE" && c.freq === "1300") { c.pci = 3 * (40 + (i % 24)) + k(c); c.rsi = (j * 28) % 836; }        // 24 groups for 30 sites: reuse four rows apart
      if (c.tech === "LTE" && c.freq === "6300") { c.pci = 3 * (100 + i / 2) + k(c); c.rsi = (j * 28) % 836; }
      if (c.tech === "NR") { c.pci = 3 * (170 + i) + k(c); c.rsi = (j * 28) % 836; }
      if (c.tech === "UMTS") c.psc = 8 * ((i * 7) % 20) + k(c);
      if (c.tech === "GSM") { const g = (i - 10) * 3 + k(c); c.bcch = 2 + (g % 12); c.ncc = 3; c.bcc = Math.floor(g / 12) % 8; }
    });
    const C = (n) => cells.find((c) => c.cell === n);
    C("L40082").pci = 211; C("L40092").pci = 211;                 // collision: two neighbours on 211
    C("L40142").pci = 88; C("L40162").pci = 88;                   // confusion: L40151 hears both
    C("L40232").pci = 225;                                        // two sectors of one site on the same mod 3
    C("L40122").rsi = C("L40111").rsi + 2;                        // PRACH ranges overlap on neighbours
    C("U40052").psc = C("U40061").psc;                            // PSC collision
    C("G40162").bcch = C("G40142").bcch; C("G40162").bcc = C("G40142").bcc;   // G40153 hears two cells on one BCCH and BSIC
    const codes = ["cell,site,technology,frequency,pci,prach_rsi,psc,bcch,ncc,bcc"].concat(cells.map((c) => [c.cell, c.site, c.tech, c.freq, c.pci ?? "", c.rsi ?? "", c.psc ?? "", c.bcch ?? "", c.ncc ?? "", c.bcc ?? ""].join(","))).join("\n");
    const geo = ["site,cell,lat,lon,azimuth,height_m"].concat(cells.map((c) => `${c.site},${c.cell},${c.s.lat.toFixed(6)},${c.s.lon.toFixed(6)},${(c.az + 360) % 360},${25 + (c.site % 4) * 5}`)).join("\n");
    // relations: same layer, within 2 km and in front of the cell, plus co-site; both directions; co-site LTE layers
    const dist = (a, b) => TK.ran.dist(a.s.lat, a.s.lon, b.s.lat, b.s.lon), front = (a, b) => TK.ran.angle(a.az, TK.ran.bearing(a.s.lat, a.s.lon, b.s.lat, b.s.lon)) < 80;
    const rel = new Set();
    for (const a of cells) for (const b of cells) {
      if (a === b) continue; const same = a.tech === b.tech && a.freq === b.freq;
      if (same && (a.site === b.site || (dist(a, b) < 2.0 && front(a, b)))) { rel.add(`${a.cell},${b.cell}`); rel.add(`${b.cell},${a.cell}`); }
      else if (a.site === b.site && a.tech === "LTE" && b.tech === "LTE" && a.az === b.az) rel.add(`${a.cell},${b.cell}`);
    }
    ["L40082,L40092", "L40092,L40082", "L40151,L40142", "L40151,L40162", "L40111,L40122", "L40122,L40111", "U40052,U40061", "U40061,U40052", "G40153,G40142", "G40153,G40162"].forEach((x) => rel.add(x));
    const nbr = ["source_cell,target_cell"].concat(Array.from(rel)).join("\n");
    const nw = [{ id: 4031, lat: lat0 + 1.5 * 0.0098, lon: lon0 + 2.5 * 0.0103 + 0.0051 }, { id: 4032, lat: lat0 + 2.5 * 0.0098, lon: lon0 + 4.5 * 0.0103 }, { id: 4033, lat: lat0 + 4.6 * 0.0098, lon: lon0 + 1.2 * 0.0103 }];
    const ns = ["site,cell,lat,lon,azimuth,technology,frequency"];
    nw.forEach((s, j) => [0, 1, 2].forEach((k2) => { const a = [40, 160, 280][k2]; ns.push(`${s.id},L${s.id}${k2 + 1},${s.lat.toFixed(6)},${s.lon.toFixed(6)},${a},LTE,1300`); if (j === 0) ns.push(`${s.id},E${s.id}${k2 + 1},${s.lat.toFixed(6)},${s.lon.toFixed(6)},${a},LTE,6300`); if (j === 1) ns.push(`${s.id},N${s.id}${k2 + 1},${s.lat.toFixed(6)},${s.lon.toFixed(6)},${a},NR,636666`); }));
    return { codes: [{ name: "cm_export_codes_all_layers_cluster4.csv", data: codes }], geo: [{ name: "planning_sites_azimuths.csv", data: geo }], nbr: [{ name: "neighbour_relations_both_directions.csv", data: nbr }], new: [{ name: "rollout_new_sites_q4.csv", data: ns.join("\n") }] };
  }

  /* ---------- helpers ---------- */
  const techOf = (s, cell) => { const t = String(s || "").toUpperCase(); if (/NR|5G/.test(t)) return "NR"; if (/LTE|4G|EUTRA|E-UTRA/.test(t)) return "LTE"; if (/UMTS|3G|WCDMA|UTRA/.test(t)) return "UMTS"; if (/GSM|2G|GERAN/.test(t)) return "GSM"; return ""; };
  const parseRanges = (txt) => { const out = { LTE: new Set(), NR: new Set(), UMTS: new Set() }; String(txt || "").split(/;|\n/).forEach((p) => { const m = /(LTE|NR|UMTS|PSC)\D*?(\d+)\s*[-–]\s*(\d+)/i.exec(p); if (m) { const k = /PSC|UMTS/i.test(m[1]) ? "UMTS" : m[1].toUpperCase(); for (let v = Number(m[2]); v <= Number(m[3]); v++) out[k].add(v); } }); return out; };
  const rootsFor = (ncs) => (ncs > 0 ? Math.ceil(64 / Math.floor(839 / ncs)) : 64);   // 839-long sequences; a shift of 0 gives one preamble per root
  const overlap = (a, b, n) => { const d = (((b - a) % 838) + 838) % 838; return d < n || 838 - d < n; };

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const nbrKm = o.dkm > 0 ? o.dkm : 2.5, ncs = o.ncs >= 0 && o.ncs < 420 ? o.ncs : NaN, nRoot = rootsFor(ncs), reserved = parseRanges(o.res);
    if (!(F.codes || []).length) ctx.fail("The codes in use are needed: every plan is checked against them.", [{ what: "Codes in use, every layer", how: "OSS bulk CM export (ENM, U2020/MAE, NetAct, UME), XML or CSV: cell, technology, frequency and PCI, PSC, BSIC or PRACH root." }]);
    if (!(F.geo || []).length) ctx.fail("Site coordinates and azimuths are needed: reuse is measured on the map.", [{ what: "Site coordinates and azimuths", how: "Planning tool export (Atoll, Planet, Asset): site, cell, latitude, longitude, azimuth." }]);
    if (!Number.isFinite(ncs)) ctx.fail("The PRACH cyclic shift is needed: it sets how many root sequences each cell uses.", [{ what: "PRACH cyclic shift (Ncs)", how: "A number from 0 to 419, read from the PRACH settings of the layer." }]);
    ctx.step(0, "run");
    const cells = new Map();
    const add = (c) => { const k = TK.ran.cid(c.cell); const x = cells.get(k) || {}; cells.set(k, Object.assign(x, c, { key: k })); return cells.get(k); };
    for (const f of F.codes) {
      const tb = await f.table(); const ci = tb.idx([/^(cell|cell[ _]?(id|name)|cellname|eutrancell|nrcell|object)$/i, /cell/i]), ti = tb.idx([/^(tech|technology|rat|layer|system)$/i]), fi = tb.idx([/^(freq|frequency|earfcn|arfcn|uarfcn|nrarfcn|nr[ _]?arfcn|dl[ _]?earfcn|carrier)$/i, /arfcn|freq/i]), si = tb.idx([/^(site|site[ _]?(id|name)|enodeb|gnodeb|node)$/i]);
      const pi = tb.idx([/^(pci|phy[ _]?cell[ _]?id|physical[ _]?cell[ _]?id|nr[ _]?pci)$/i, /pci/i]), ri = tb.idx([/^(prach[ _]?rsi|rsi|root[ _]?sequence[ _]?index|prach[ _]?root|rootseq)$/i, /rsi|root/i]), qi = tb.idx([/^(psc|primary[ _]?scrambling[ _]?code|scrambling[ _]?code|sc)$/i, /psc|scrambl/i]);
      const bi = tb.idx([/^(bcch|bcch[ _]?arfcn|bcchno)$/i, /bcch/i]), ni = tb.idx([/^ncc$/i]), bci = tb.idx([/^bcc$/i]), bsi = tb.idx([/^bsic$/i]);
      if (ci < 0) { ctx.log(`${f.name}: no cell column`, "e"); continue; }
      tb.rows.forEach((r) => {
        const cell = String(r[ci] || "").trim(); if (!cell) return;
        let tech = techOf(ti >= 0 ? r[ti] : "", cell); if (!tech) tech = qi >= 0 && r[qi] !== "" ? "UMTS" : bi >= 0 && r[bi] !== "" ? "GSM" : pi >= 0 && TK.num(r[pi]) > 503 ? "NR" : "LTE";
        const c = { cell, tech, freq: fi >= 0 ? String(r[fi] || "").trim() : "", site: si >= 0 ? String(r[si] || "").trim() : "" };
        const num = (i) => (i >= 0 && String(r[i]).trim() !== "" ? TK.num(r[i]) : NaN);
        if (tech === "LTE" || tech === "NR") { c.pci = num(pi); c.rsi = num(ri); }
        if (tech === "UMTS") c.psc = num(qi);
        if (tech === "GSM") { c.bcch = num(bi); let ncc = num(ni), bcc = num(bci); if (!Number.isFinite(ncc) && bsi >= 0) { const s = String(r[bsi]).trim(); if (/^[0-7][0-7]$/.test(s)) { ncc = Number(s[0]); bcc = Number(s[1]); } else { const v = TK.num(s); if (v >= 0 && v < 64) { ncc = Math.floor(v / 8); bcc = v % 8; } } } c.ncc = ncc; c.bcc = bcc; c.freq = Number.isFinite(c.bcch) ? String(c.bcch) : c.freq; }
        add(c);
      });
    }
    let noGeo = 0;
    for (const f of F.geo) { const tb = await f.table(); const ci = tb.idx([/^(cell|cell[ _]?(id|name))$/i, /cell/i]), si = tb.idx([/^(site|site[ _]?(id|name))$/i]), la = tb.idx([/^(lat|latitude)$/i, /lat/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i, /lon/i]), ai = tb.idx([/^(az|azimuth|bearing|direction)$/i, /azim/i]); if (ci < 0 || la < 0 || lo < 0) { ctx.log(`${f.name}: needs cell, latitude and longitude`, "e"); continue; } tb.rows.forEach((r) => { const k = TK.ran.cid(r[ci]); const c = cells.get(k); if (!c) return; c.lat = TK.num(r[la]); c.lon = TK.num(r[lo]); c.az = ai >= 0 ? TK.num(r[ai]) : NaN; if (si >= 0 && !c.site) c.site = String(r[si]).trim(); }); }
    const newCells = [];
    for (const f of F.new || []) { const tb = await f.table(); const ci = tb.idx([/^(cell|cell[ _]?(id|name))$/i, /cell/i]), si = tb.idx([/^(site|site[ _]?(id|name))$/i]), la = tb.idx([/^(lat|latitude)$/i, /lat/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i, /lon/i]), ai = tb.idx([/^(az|azimuth|bearing)$/i, /azim/i]), ti = tb.idx([/^(tech|technology|rat|layer)$/i]), fi = tb.idx([/^(freq|frequency|earfcn|arfcn|uarfcn|bcch)$/i, /arfcn|freq/i]); if (ci < 0) continue; tb.rows.forEach((r) => { const cell = String(r[ci] || "").trim(); if (!cell) return; const tech = techOf(ti >= 0 ? r[ti] : "", cell) || "LTE"; const c = add({ cell, tech, freq: fi >= 0 ? String(r[fi] || "").trim() : "", site: si >= 0 ? String(r[si]).trim() : "", lat: la >= 0 ? TK.num(r[la]) : NaN, lon: lo >= 0 ? TK.num(r[lo]) : NaN, az: ai >= 0 ? TK.num(r[ai]) : NaN, isNew: true }); newCells.push(c); }); }
    const all = Array.from(cells.values()); all.forEach((c) => { if (!Number.isFinite(c.lat) || !Number.isFinite(c.lon)) { c.noGeo = true; noGeo++; } });
    ctx.step(0, all.length ? "ok" : "bad", `${all.length - newCells.length} cells on air, ${newCells.length} new; ${noGeo ? `${noGeo} without coordinates, held out and listed` : "all with coordinates"}`);

    // step 1: layers separated
    ctx.step(1, "run");
    const layerOf = (c) => `${c.tech}|${c.freq}`; const layers = TK.groupBy(all, layerOf);
    const rel = new Map(); let nRel = 0;
    for (const f of F.nbr || []) { const tb = await f.table(); const si = tb.idx([/^(source|source[ _]?cell|from|serving|cell)$/i, /source|from|serv/i]), ti = tb.idx([/^(target|target[ _]?cell|to|neighbou?r|neighbou?r[ _]?cell)$/i, /target|neigh|to/i]); if (si < 0 || ti < 0 || si === ti) continue; tb.rows.forEach((r) => { const a = TK.ran.cid(r[si]), b = TK.ran.cid(r[ti]); if (!cells.has(a) || !cells.has(b) || a === b) return; if (!rel.has(a)) rel.set(a, new Set()); if (!rel.get(a).has(b)) { rel.get(a).add(b); nRel++; } }); }
    // new cells have no relations yet: predicted from geometry (same layer, in front or co-site, within the distance you set)
    const dist = (a, b) => TK.ran.dist(a.lat, a.lon, b.lat, b.lon);
    const front = (a, b) => !Number.isFinite(a.az) || TK.ran.angle(a.az, TK.ran.bearing(a.lat, a.lon, b.lat, b.lon)) < 80;
    const geoN = (c) => all.filter((x) => x !== c && !x.noGeo && layerOf(x) === layerOf(c) && (x.site === c.site || (dist(c, x) < nbrKm && (front(c, x) || front(x, c)))));
    const noRel = new Set(all.filter((c) => c.isNew || !rel.has(c.key)));   // decided before any relation is predicted, so the order of the cells does not matter
    for (const c of all) if (noRel.has(c) && !c.noGeo) { const s = rel.get(c.key) || new Set(); geoN(c).forEach((x) => { s.add(x.key); if (!rel.has(x.key)) rel.set(x.key, new Set()); rel.get(x.key).add(c.key); }); rel.set(c.key, s); c.predicted = true; }
    const nb = (c) => Array.from(rel.get(c.key) || []).map((k) => cells.get(k)).filter(Boolean);
    ctx.step(1, "ok", `${layers.size} layers: ${Array.from(layers).map(([k, v]) => `${k.replace("|", " ")} (${v.length})`).join(", ")}; ${TK.fmt(nRel)} relations read${newCells.length ? `, new cells' relations predicted within ${nbrKm} km` : ""}`);

    // code access per technology
    const codeOf = (c) => (c.tech === "LTE" || c.tech === "NR" ? c.pci : c.tech === "UMTS" ? c.psc : Number.isFinite(c.ncc) && Number.isFinite(c.bcc) ? c.ncc * 8 + c.bcc : NaN);
    const codeTxt = (c, v) => (c.tech === "GSM" ? (Number.isFinite(v) ? `BSIC ${Math.floor(v / 8)}${v % 8}` : "–") : c.tech === "UMTS" ? `PSC ${v}` : `PCI ${v}`);
    // step 2: clashes found
    ctx.step(2, "run");
    const clashes = [], pairs = new Map(), seen = new Set();
    const pairOf = (a, b, code, layer) => { const [x, y] = a.key < b.key ? [a, b] : [b, a]; const k = `${layer}|${code}|${x.key}|${y.key}`; if (!pairs.has(k)) pairs.set(k, { a: x, b: y, code, layer, heard: new Set(), direct: false }); return pairs.get(k); };
    for (const c of all) {
      if (c.isNew) continue; const v = codeOf(c); const ns = nb(c).filter((x) => !x.isNew);
      for (const x of ns) {
        if (layerOf(x) === layerOf(c) && Number.isFinite(v) && codeOf(x) === v) pairOf(c, x, v, layerOf(c)).direct = true;
        if ((c.tech === "LTE" || c.tech === "NR") && layerOf(x) === layerOf(c) && Number.isFinite(c.rsi) && Number.isFinite(x.rsi) && overlap(c.rsi, x.rsi, nRoot)) { const k = [c.key, x.key].sort().join("|"); if (!seen.has(k)) { seen.add(k); clashes.push({ kind: "prach", a: c, b: x, code: c.rsi, code2: x.rsi, layer: layerOf(c), heard: [] }); } }
      }
      const byCode = TK.groupBy(ns.filter((x) => Number.isFinite(codeOf(x))), (x) => layerOf(x) + "#" + codeOf(x));
      for (const [, xs] of byCode) for (let i = 0; i < xs.length; i++) for (let j2 = i + 1; j2 < xs.length; j2++) pairOf(xs[i], xs[j2], codeOf(xs[i]), layerOf(xs[i])).heard.add(c);
    }
    for (const p of pairs.values()) clashes.push({ kind: p.direct ? "collision" : "confusion", a: p.a, b: p.b, code: p.code, layer: p.layer, heard: Array.from(p.heard), via: p.direct ? null : Array.from(p.heard)[0] });
    for (const [lk, cs] of layers) { if (!/^(LTE|NR)\|/.test(lk)) continue; for (const [site, xs] of TK.groupBy(cs.filter((c) => !c.isNew && Number.isFinite(c.pci) && c.site), (c) => c.site)) { const g = TK.groupBy(xs, (c) => c.pci % 3); for (const [m, ys] of g) if (ys.length > 1) for (let i = 1; i < ys.length; i++) if (ys[i].pci !== ys[0].pci) clashes.push({ kind: "mod3", a: ys[0], b: ys[i], code: m, layer: lk, heard: [] }); } }
    const nK = (k) => clashes.filter((x) => x.kind === k).length;
    ctx.step(2, clashes.length ? "bad" : "ok", clashes.length ? `${nK("collision")} collision${nS(nK("collision"))}, ${nK("confusion")} confusion${nS(nK("confusion"))}, ${nK("mod3")} mod-3 clash${nS(nK("mod3"), "es")} on a site, ${nK("prach")} PRACH overlap${nS(nK("prach"))} (${nRoot} roots per cell at Ncs ${ncs}); ${TK.uniq(clashes.flatMap((x) => x.heard.map((h) => h.cell))).length} cells hear a clashing pair` : "no clash on air");

    // step 3: reuse measured, per layer and code
    ctx.step(3, "run");
    const reuse = (c, v, layer, skip) => { let best = Infinity, who = null; for (const x of layers.get(layer) || []) { if (x === c || x.noGeo || (skip && skip.has(x))) continue; const xv = x.plan !== undefined ? x.plan : codeOf(x); if (xv === v && !c.noGeo) { const d = dist(c, x); if (d < best) { best = d; who = x; } } } return { d: best, who }; };
    const onAir = all.filter((c) => !c.isNew && !c.noGeo && Number.isFinite(codeOf(c)));
    onAir.forEach((c) => { const r = reuse(c, codeOf(c), layerOf(c)); c.reuse0 = r.d; c.reuseWho0 = r.who; });
    const fin = onAir.map((c) => c.reuse0).filter(Number.isFinite);
    ctx.step(3, "ok", fin.length ? `nearest reuse of the same code on the same layer: median ${TK.fmt(TK.median(fin), 1)} km, shortest ${TK.fmt(Math.min(...fin), 2)} km; ${onAir.length - fin.length} cell${nS(onAir.length - fin.length)} with a code used once in these files` : "no code reused within these files");

    // step 4: codes proposed for new cells and for one cell per clash
    ctx.step(4, "run");
    const bad = (c, v, kindTech) => { // a code is refused when a neighbour, or a neighbour's neighbour on the same layer, already holds it
      for (const x of nb(c)) { if (layerOf(x) !== layerOf(c)) continue; const xv = x.plan !== undefined ? x.plan : codeOf(x); if (xv === v) return true; }
      for (const x of nb(c)) for (const y of nb(x)) { if (y === c || layerOf(y) !== layerOf(c)) continue; const yv = y.plan !== undefined ? y.plan : codeOf(y); if (yv === v) return true; }
      return false;
    };
    const fixes = [], plan = [];
    const space = (c) => { if (c.tech === "GSM") { const ncc = TK.median(all.filter((x) => x.tech === "GSM" && Number.isFinite(x.ncc)).map((x) => x.ncc)); const n = Number.isFinite(ncc) ? ncc : 0; return Array.from({ length: 8 }, (_, b) => n * 8 + b); } const n = SPACE[c.tech] || 504; const res = reserved[c.tech] || new Set(); return Array.from({ length: n }, (_, i) => i).filter((v) => !res.has(v)); };
    const choose = (c, cands) => { let best = null; for (const v of cands) { if (bad(c, v)) continue; const r = reuse(c, v, layerOf(c)); const sc = r.d === Infinity ? 1e6 : r.d; if (!best || sc > best.sc + 1e-9) best = { v, sc, r }; } return best; };
    // a clash is fixed by changing one cell: the confusion's later target, the collision's cell with fewer relations, the second sector in a mod-3 clash
    const toFix = new Map();
    for (const x of clashes) { if (x.kind === "prach") continue; const pickC = x.kind === "collision" ? ((rel.get(x.a.key) || new Set()).size <= (rel.get(x.b.key) || new Set()).size ? x.a : x.b) : x.b; if (!toFix.has(pickC.key)) toFix.set(pickC.key, { c: pickC, why: [] }); toFix.get(pickC.key).why.push(x); }
    for (const { c, why } of toFix.values()) {
      const cur = codeOf(c); let cands = space(c);
      if (c.tech === "LTE" || c.tech === "NR") { const siteMods = new Set(all.filter((x) => x !== c && x.site === c.site && layerOf(x) === layerOf(c)).map((x) => (x.plan !== undefined ? x.plan : x.pci) % 3)); const want = why.some((w) => w.kind === "mod3") ? [0, 1, 2].filter((m) => !siteMods.has(m)) : [cur % 3]; cands = cands.filter((v) => want.includes(v % 3)); }
      const b = choose(c, cands.filter((v) => v !== cur)); if (!b) continue; c.plan = b.v;
      fixes.push({ c, from: cur, to: b.v, why, reuse: b.r.d, who: b.r.who });
    }
    for (const x of clashes.filter((y) => y.kind === "prach")) { const c = x.b; if (c.rsiPlan !== undefined) continue; const used = nb(c).filter((y) => layerOf(y) === layerOf(c)).map((y) => (y.rsiPlan !== undefined ? y.rsiPlan : y.rsi)).filter(Number.isFinite); let best = null; for (let v = 0; v < 838; v += nRoot) { if (used.some((u) => overlap(v, u, nRoot))) continue; const same = all.filter((y) => y !== c && layerOf(y) === layerOf(c) && !y.noGeo && overlap(v, y.rsiPlan !== undefined ? y.rsiPlan : y.rsi, nRoot)); const d = same.length ? Math.min(...same.map((y) => dist(c, y))) : Infinity; if (!best || d > best.d) best = { v, d }; } if (best) { c.rsiPlan = best.v; fixes.push({ c, from: c.rsi, to: best.v, why: [x], reuse: best.d, prach: true }); } }
    // new sites: LTE and NR take a whole PCI group per site so the three sectors differ in mod 3
    const nbySite = TK.groupBy(newCells.filter((c) => !c.noGeo), (c) => c.site + "|" + layerOf(c));
    for (const [, cs] of nbySite) {
      const t = cs[0].tech; cs.sort((a, b) => (a.az || 0) - (b.az || 0));
      if (t === "LTE" || t === "NR") {
        const groups = Math.floor(SPACE[t] / 3), res = reserved[t] || new Set(); let best = null;
        for (let g = 0; g < groups; g++) {
          const vs = cs.map((_, i) => 3 * (g + Math.floor(i / 3)) + (i % 3)); if (vs.some((v) => v >= SPACE[t] || res.has(v))) continue;
          if (cs.some((c, i) => bad(c, vs[i]))) continue;
          const d = Math.min(...cs.map((c, i) => reuse(c, vs[i], layerOf(c)).d)); const sc = d === Infinity ? 1e6 : d;
          if (!best || sc > best.sc + 1e-9) best = { vs, sc };
          if (sc >= 1e6 && g > 0 && best.sc >= 1e6) break;
        }
        if (best) cs.forEach((c, i) => (c.plan = best.vs[i]));
      } else cs.forEach((c) => { const b = choose(c, space(c)); if (b) c.plan = b.v; });
      if (t === "LTE" || t === "NR") cs.forEach((c) => { const used = nb(c).filter((y) => layerOf(y) === layerOf(c)).map((y) => (y.rsiPlan !== undefined ? y.rsiPlan : y.rsi)).filter(Number.isFinite); let best = null; for (let v = 0; v < 838; v += nRoot) { if (used.some((u) => overlap(v, u, nRoot))) continue; const same = all.filter((y) => y !== c && layerOf(y) === layerOf(c) && !y.noGeo && Number.isFinite(y.rsiPlan !== undefined ? y.rsiPlan : y.rsi) && overlap(v, y.rsiPlan !== undefined ? y.rsiPlan : y.rsi, nRoot)); const d = same.length ? Math.min(...same.map((y) => dist(c, y))) : Infinity; if (!best || d > best.d) best = { v, d }; } if (best) c.rsiPlan = best.v; });
      cs.forEach((c) => { const r = reuse(c, c.plan, layerOf(c)); plan.push({ c, code: c.plan, rsi: c.rsiPlan, reuse: r.d, who: r.who }); });
    }
    ctx.step(4, "ok", `${plan.length} new cell${nS(plan.length)} planned on ${TK.uniq(plan.map((p) => p.c.site)).length} site${nS(TK.uniq(plan.map((p) => p.c.site)).length)}; ${fixes.length} change${nS(fixes.length)} on air, one cell per clash`);

    // step 5: every proposal tested against all neighbours again
    ctx.step(5, "run");
    const effective = (c) => (c.plan !== undefined ? c.plan : codeOf(c));
    let left = 0; const leftList = [];
    for (const c of all) { if (c.noGeo) continue; const v = effective(c); if (!Number.isFinite(v)) continue; const ns = nb(c).filter((x) => layerOf(x) === layerOf(c)); if (ns.some((x) => effective(x) === v)) { left++; leftList.push(c.cell); } const g = TK.groupBy(ns.filter((x) => Number.isFinite(effective(x))), (x) => effective(x)); for (const [, xs] of g) if (xs.length > 1) { left++; leftList.push(c.cell); } }
    for (const [lk, cs] of layers) { if (!/^(LTE|NR)\|/.test(lk)) continue; for (const [, xs] of TK.groupBy(cs.filter((c) => Number.isFinite(effective(c)) && c.site), (c) => c.site)) { const ms = xs.map((c) => effective(c) % 3); if (xs.length <= 3 && new Set(ms).size < ms.length) { left++; leftList.push(xs[0].cell); } } }
    all.forEach((c) => { if (c.noGeo) return; const v = effective(c); if (Number.isFinite(v)) { const r = reuse(c, v, layerOf(c)); c.reuse1 = r.d; } });
    const fin1 = all.filter((c) => !c.noGeo && Number.isFinite(c.reuse1)).map((c) => c.reuse1);
    ctx.step(5, left ? "warn" : "ok", left ? `${left} clash${nS(left, "es")} remain after the plan: ${TK.uniq(leftList).slice(0, 6).join(", ")}` : `0 collisions, 0 confusions, mod-3 clean on every site${fin1.length ? `; shortest reuse ${TK.fmt(Math.min(...fin1), 2)} km` : ""}`);
    return { cells: all, layers: Array.from(layers.keys()), clashes, fixes, plan, nRoot, ncs, nbrKm, left, reserved, leftList: TK.uniq(leftList), noGeoList: all.filter((c) => c.noGeo).map((c) => c.cell), codeTxtFn: null, reuse0: fin, reuse1: fin1 };
  }

  /* ---------- visuals ---------- */
  const cTxt = (c, v) => (!Number.isFinite(v) ? "–" : c.tech === "GSM" ? `BSIC ${Math.floor(v / 8)}${v % 8}${Number.isFinite(c.bcch) ? ` · BCCH ${c.bcch}` : ""}` : c.tech === "UMTS" ? `PSC ${v}` : `PCI ${v}`);
  const codeOf = (c) => (c.tech === "LTE" || c.tech === "NR" ? c.pci : c.tech === "UMTS" ? c.psc : Number.isFinite(c.ncc) && Number.isFinite(c.bcc) ? c.ncc * 8 + c.bcc : NaN);
  const km = (d) => (d === Infinity || !Number.isFinite(d) ? "not reused" : `${TK.fmt(d, d < 10 ? 2 : 1)} km`);
  const halo = (svg) => svg.replace(/<text (?=[^>]*class="v[ls]")/g, '<text paint-order="stroke" stroke="var(--mapbg)" stroke-width="4" stroke-linejoin="round" ');
  function mapSvg(res, layer) {
    const cs = res.cells.filter((c) => !c.noGeo && `${c.tech}|${c.freq}` === layer);
    const col = (c) => { const d = c.isNew ? Infinity : c.reuse0; return c.isNew ? "var(--teal)" : res.clashes.some((x) => x.layer === layer && (x.a === c || x.b === c)) ? "var(--red)" : d < 2 ? "var(--amber)" : "var(--navy)"; };
    const sites = Array.from(TK.groupBy(cs, (c) => c.site || c.cell)).map(([id, xs]) => ({ lat: xs[0].lat, lon: xs[0].lon, label: "", r: xs[0].isNew ? 5 : 3, color: xs[0].isNew ? "var(--teal)" : "var(--navy)", sectors: xs.filter((c) => Number.isFinite(c.az)).map((c) => ({ az: c.az, bw: 60, r: c.isNew ? 18 : 14, color: col(c), op: c.isNew ? 0.85 : 0.6 })) }));
    const tip = (c) => { const R = 0.0016, a = ((Number.isFinite(c.az) ? c.az : 0) * Math.PI) / 180; return [c.lat + R * Math.cos(a), c.lon + (R * Math.sin(a)) / Math.cos((c.lat * Math.PI) / 180)]; };
    const lines = [], labels = Array.from(TK.groupBy(cs.filter((c) => c.isNew), (c) => c.site || c.cell)).map(([id, xs]) => ({ lat: xs[0].lat, lon: xs[0].lon, text: `new ${id}`, color: "var(--teal)", anchor: "start", dx: 22, dy: -8 }));
    res.clashes.filter((x) => x.layer === layer && x.kind !== "prach").forEach((x) => {
      if (x.kind === "confusion") { lines.push({ a: tip(x.via), b: tip(x.a), color: KT.confusion.c, w: 2.5, dash: true }, { a: tip(x.via), b: tip(x.b), color: KT.confusion.c, w: 2.5, dash: true }); labels.push({ lat: x.via.lat + 0.0026, lon: x.via.lon, text: `confusion: ${x.code} heard twice`, color: KT.confusion.c, anchor: "middle" }); }
      else if (x.kind === "collision") { lines.push({ a: tip(x.a), b: tip(x.b), color: KT.collision.c, w: 3.5 }); const m = tip(x.a), n = tip(x.b); labels.push({ lat: (m[0] + n[0]) / 2 - 0.0022, lon: (m[1] + n[1]) / 2, text: `collision: ${x.code} twice`, color: KT.collision.c, anchor: "middle" }); }
      else if (x.kind === "mod3") labels.push({ lat: x.a.lat - 0.0024, lon: x.a.lon, text: `mod 3 on site ${x.a.site}`, color: "var(--amber)", anchor: "middle" });
    });
    const la = sites.map((s) => s.lat), room = la.length ? [[Math.min(...la) - (Math.max(...la) - Math.min(...la)) * 0.12, sites[0].lon]] : [];   /* room for the legend under the lowest site */
    return halo(TK.viz.map({ sites, lines, labels, extra: room, h: 500, legend: [{ label: "clash", color: "var(--red)" }, { label: "reuse under 2 km", color: "var(--amber)" }, { label: "clean", color: "var(--navy)" }, { label: "new site", color: "var(--teal)" }] }));
  }
  // the code space of one layer, one square per code: free, in use, reused, clash, changed to, planned, kept out
  function spaceSvg(res, layer) {
    const cs = res.cells.filter((c) => `${c.tech}|${c.freq}` === layer), t = cs[0] ? cs[0].tech : "LTE", N = t === "GSM" ? 64 : SPACE[t] || 504;
    const cols = N > 600 ? 42 : N > 100 ? 28 : 16, rows = Math.ceil(N / cols), sz = Math.min(24, Math.floor(720 / cols)), T = 24, w = cols * sz + 8, h = T + rows * sz + 34;
    const st = Array(N).fill("free"), tip = Array(N).fill("");
    const res2 = res.reserved && res.reserved[t] ? res.reserved[t] : new Set(); res2.forEach((v) => { if (v < N) st[v] = "kept"; });
    const use = TK.groupBy(cs.filter((c) => !c.isNew && Number.isFinite(codeOf(c))), (c) => codeOf(c));
    for (const [v, xs] of use) if (v < N) { st[v] = xs.length > 1 ? "reused" : "used"; tip[v] = xs.map((c) => c.cell).join(", "); }
    res.clashes.filter((x) => x.layer === layer && x.kind !== "prach" && x.kind !== "mod3").forEach((x) => { if (x.code < N) st[x.code] = "clash"; });
    res.clashes.filter((x) => x.layer === layer && x.kind === "mod3").forEach((x) => { const v = codeOf(x.b); if (v < N) st[v] = "clash"; });
    res.fixes.filter((f) => !f.prach && `${f.c.tech}|${f.c.freq}` === layer).forEach((f) => { st[f.to] = "fix"; tip[f.to] = `${f.c.cell}, changed from ${f.from}`; });
    res.plan.filter((p) => `${p.c.tech}|${p.c.freq}` === layer).forEach((p) => { st[p.code] = "new"; tip[p.code] = `${p.c.cell} (new)`; });
    const COL = { free: "var(--soft)", used: "var(--navy)", reused: "var(--purple)", clash: "var(--red)", fix: "var(--green)", new: "var(--teal)", kept: "var(--muted)" };
    let s = `<text x="0" y="14" class="vs">${t === "GSM" ? "BSIC 00 to 77, one square per code" : `${t} ${t === "UMTS" ? "PSC" : "PCI"} 0 to ${N - 1}, one square per code, in rows of ${cols}`}</text>`;
    for (let v = 0; v < N; v++) { const x = (v % cols) * sz, y = T + Math.floor(v / cols) * sz; s += `<rect x="${x + 1}" y="${y + 1}" width="${sz - 2}" height="${sz - 2}" rx="3" fill="${COL[st[v]]}"${st[v] === "free" ? "" : ' opacity="0.92"'}><title>${v}${tip[v] ? ": " + TK.esc(tip[v]) : ""}</title></rect>`; if (["clash", "fix", "new"].includes(st[v]) && sz >= 20) s += `<text x="${x + sz / 2}" y="${y + sz / 2 + 4}" text-anchor="middle" class="vb" style="font-size:${v > 99 ? 9 : 10}px">${v}</text>`; }
    let lx = 0; const ly = T + rows * sz + 22;
    [["in use", "used"], ["reused", "reused"], ["clash", "clash"], ["changed to", "fix"], ["new site", "new"], ["kept out", "kept"], ["free", "free"]].forEach(([l, k]) => { if (k !== "free" && !st.includes(k)) return; s += `<rect x="${lx}" y="${ly - 10}" width="12" height="12" rx="3" fill="${COL[k]}"/><text x="${lx + 17}" y="${ly}" class="vs">${l}</text>`; lx += l.length * 6.6 + 36; });
    return TK.viz.svg(w, h, s);
  }
  function clashSvg(res) { const ks = Object.keys(KT).filter((k) => res.clashes.some((x) => x.kind === k)); return TK.viz.bars(ks.map((k) => ({ label: KT[k].t, sub: TK.uniq(res.clashes.filter((x) => x.kind === k).map((x) => x.layer.replace("|", " "))).join(" · "), value: res.clashes.filter((x) => x.kind === k).length, text: String(res.clashes.filter((x) => x.kind === k).length), color: KT[k].c, tag: `${res.fixes.filter((f) => f.why.some((w) => w.kind === k)).length} fixed`, tagColor: "var(--green)" })), { lw: 250, vw: 40, tagw: 90 }); }

  function render(res, el) {
    const k = (x) => res.clashes.filter((y) => y.kind === x).length;
    const mainL = res.layers.slice().sort((a, b) => res.cells.filter((c) => `${c.tech}|${c.freq}` === b).length - res.cells.filter((c) => `${c.tech}|${c.freq}` === a).length).find((l) => res.clashes.some((x) => x.layer === l)) || res.layers[0];
    el.append(TK.ui.tiles([
      { k: "Clashes on air", v: String(res.clashes.length), d: [["collision", "collision"], ["confusion", "confusion"], ["mod3", "mod-3"], ["prach", "PRACH"]].filter(([x]) => k(x)).map(([x, t]) => `${k(x)} ${t}`).join(", ") || "none found", state: res.clashes.length ? "bad" : "good" },
      { k: "Codes to change", v: String(res.fixes.length), d: res.fixes.length ? "one cell per clash" : "nothing to change", state: res.fixes.length ? "warn" : "good" },
      { k: "New cells planned", v: String(res.plan.length), d: `${TK.uniq(res.plan.map((p) => p.c.site)).length} site${nS(TK.uniq(res.plan.map((p) => p.c.site)).length)}, checked against every neighbour`, state: "info" },
      { k: "After the plan", v: res.left ? `${res.left} left` : "Clean", d: res.left ? "see the list" : "no collision, confusion or mod-3 clash", state: res.left ? "warn" : "good" },
    ]));
    if (res.noGeoList.length) el.appendChild(TK.ui.findings([{ t: `${res.noGeoList.length} cell${nS(res.noGeoList.length)} without coordinates are held out of the plan.`, x: res.noGeoList.slice(0, 12).join(", "), tone: "amber" }]));
    const ms = mapSvg(res, mainL); el.appendChild(TK.ui.card(`${mainL.replace("|", " · ")} · clashes and new sites`, ms, { svg: ms, png: "Code_Map", src: "sector colour: clash, short reuse, clean or new" }));
    const cs = clashSvg(res); if (res.clashes.length) el.appendChild(TK.ui.card("Clashes found, per type", cs, { svg: cs, png: "Clashes" }));
    const sp = spaceSvg(res, mainL); el.appendChild(TK.ui.card(`${mainL.replace("|", " · ")} · the code space`, sp, { svg: sp, png: "Code_Space", src: "hover a square for the cells holding it", note: `${res.fixes.filter((f) => !f.prach && `${f.c.tech}|${f.c.freq}` === mainL).length} clash change${nS(res.fixes.filter((f) => !f.prach && `${f.c.tech}|${f.c.freq}` === mainL).length)} and ${res.plan.filter((p) => `${p.c.tech}|${p.c.freq}` === mainL).length} new cell${nS(res.plan.filter((p) => `${p.c.tech}|${p.c.freq}` === mainL).length)} on this layer take codes that no neighbour, and no neighbour's neighbour, holds.` }));
    if (res.fixes.length) el.appendChild(TK.ui.card("Clean-up on air · one change per clash", TK.ui.table(["Cell", "Layer", "Problem", "With", "Now", "Proposed", "Nearest reuse after"], res.fixes.map((f) => [f.c.cell, `${f.c.tech} ${f.c.freq}`, TK.uniq(f.why.map((w) => KT[w.kind].t)).join(", "), TK.uniq(f.why.map((w) => `${(w.a === f.c ? w.b : w.a).cell}${w.heard.length ? ` · heard together by ${w.heard.length} cell${nS(w.heard.length)}` : ""}`)).join(", "), f.prach ? `root ${f.from} (${res.nRoot})` : cTxt(f.c, f.from), f.prach ? `root ${f.to} (${res.nRoot})` : cTxt(f.c, f.to), km(f.reuse)]))));
    if (res.plan.length) el.appendChild(TK.ui.card("New sites · codes planned", TK.ui.table(["Cell", "Site", "Layer", "Code", "PRACH roots", "Nearest reuse", "Neighbours checked"], res.plan.map((p) => [p.c.cell, p.c.site, `${p.c.tech} ${p.c.freq}`, cTxt(p.c, p.code), Number.isFinite(p.rsi) ? `${p.rsi}–${(p.rsi + res.nRoot - 1) % 838}` : "–", km(p.reuse), p.c.predicted ? "predicted" : "from relations"]))));
  }

  /* ---------- deliverables ---------- */
  function kml(res) {
    const e = TK.esc; let x = `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Reuse distance per code</name>\n<Style id="red"><IconStyle><color>ff2318b4</color></IconStyle></Style><Style id="amber"><IconStyle><color>ff0847b5</color></IconStyle></Style><Style id="ok"><IconStyle><color>ff472a0e</color></IconStyle></Style><Style id="new"><IconStyle><color>ff8c8705</color></IconStyle></Style>\n`;
    for (const c of res.cells) { if (c.noGeo) continue; const v = c.plan !== undefined ? c.plan : codeOf(c); const d = c.reuse1; const st = c.isNew ? "new" : res.clashes.some((y) => y.a === c || y.b === c) ? "red" : d < 2 ? "amber" : "ok"; const R = 0.0009, a = ((Number.isFinite(c.az) ? c.az : 0) * Math.PI) / 180; x += `<Placemark><name>${e(c.cell)} · ${e(cTxt(c, v))}</name><description>${e(`${c.tech} ${c.freq} · nearest reuse ${km(d)}${c.plan !== undefined && !c.isNew ? ` · changed from ${cTxt(c, codeOf(c))}` : ""}`)}</description><styleUrl>#${st}</styleUrl><Point><coordinates>${(c.lon + (R * Math.sin(a)) / Math.cos((c.lat * Math.PI) / 180)).toFixed(6)},${(c.lat + R * Math.cos(a)).toFixed(6)},0</coordinates></Point></Placemark>\n`; }
    return x + "</Document></kml>\n";
  }
  const planRows = (res) => res.plan.map((p) => [p.c.cell, p.c.site, p.c.tech, p.c.freq, p.c.tech === "LTE" || p.c.tech === "NR" ? p.code : "", p.c.tech === "UMTS" ? p.code : "", p.c.tech === "GSM" ? Math.floor(p.code / 8) : "", p.c.tech === "GSM" ? p.code % 8 : "", Number.isFinite(p.rsi) ? p.rsi : "", Number.isFinite(p.rsi) ? res.nRoot : "", p.reuse === Infinity ? "" : Math.round(p.reuse * 100) / 100, p.who ? p.who.cell : "", p.c.predicted ? "predicted from geometry" : "from relations"]);
  const PLANH = ["cell", "site", "technology", "frequency", "pci", "psc", "ncc", "bcc", "prach_rsi", "prach_roots_used", "nearest_reuse_km", "nearest_reuse_cell", "neighbours"];

  TK.tool({
    code: "RF-01", name: "Code Planner", cat: "RF Planning & Coverage",
    value: "Finds cells that share a code with a neighbour on 2G, 3G, 4G and 5G layers, and gives new sites PCI, scrambling, BSIC and PRACH codes that clash with nobody.",
    who: "For radio planners and optimisation engineers.",
    intro: "Load the codes on air with the site coordinates; the relations and the new sites are optional. Each layer is checked on its own, and every code the plan proposes is tested again against the neighbours and their neighbours before it is listed.",
    inputs: [
      { id: "codes", name: "Codes in use, every layer", get: "bulk configuration export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "CSV or Excel, one row per cell: cell, site, technology, frequency, and PCI with PRACH root, PSC, or BCCH with NCC and BCC", accept: ".csv,.xlsx,.txt" },
      { id: "geo", name: "Site coordinates and azimuths", get: "planning tool export (Atoll, Planet, Asset)", fmt: "CSV or Excel: cell, latitude, longitude, azimuth", accept: ".csv,.xlsx,.txt" },
      { id: "nbr", name: "Neighbour relations", get: "the same configuration export", fmt: "CSV or Excel, both directions: source cell, target cell. Cells without a row get their neighbours from the map", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "new", name: "New sites", get: "rollout plan", fmt: "CSV or Excel: site, cell, latitude, longitude, azimuth, technology, frequency", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "ncs", name: "PRACH cyclic shift (Ncs)", get: "your PRACH settings", fmt: "Sets how many root sequences a cell needs for its 64 preambles.", field: { type: "number", value: 46, step: 1, min: 0, max: 419, sample: true } },
      { id: "dkm", name: "Neighbour distance, new sites", get: "your planning rules", fmt: "A new cell has no relations yet, so cells this near and in front of it count as neighbours.", field: { type: "number", value: 2.5, unit: "km", step: 0.1, min: 0.3, sample: true } },
      { id: "res", name: "Codes kept out", get: "your planning rules", fmt: "Ranges the plan must not use, for example LTE 480-503; NR 990-1007.", field: { type: "text", value: "LTE 480-503; NR 990-1007", sample: true } },
    ],
    steps: ["Integrity check", "Layers separated", "Clashes found", "Reuse measured", "Codes proposed", "Proposals tested"],
    miss: "A site without coordinates is held out of the plan and listed. Without relations, neighbours are predicted from the map.",
    limits: ["Neighbours come from your relations and from distance and azimuth. Terrain is not looked at, so a cell on a hill may be heard further away.", "PRACH roots are counted for the long 839 preamble. Layers that use the short 5G preambles need a separate root plan.", "It proposes codes. Loading them, and the cell restart some equipment needs, stays with your change process."],
    sources: [["3GPP TS 36.211", "https://www.3gpp.org/dynareport/36211.htm", "504 LTE physical cell identities and the 838 PRACH root sequences"], ["3GPP TS 38.211", "https://www.3gpp.org/dynareport/38211.htm", "1008 NR physical cell identities"], ["3GPP TS 25.213", "https://www.3gpp.org/dynareport/25213.htm", "512 primary scrambling codes"], ["3GPP TS 23.003", "https://www.3gpp.org/dynareport/23003.htm", "how BSIC is built from NCC and BCC"]],
    sample, run, render,
    facts: (r) => { const n = (k) => r.clashes.filter((x) => x.kind === k).length, ls = (k) => r.clashes.filter((x) => x.kind === k).map((x) => [x.a.cell, x.b.cell].sort().join("+")).sort().join(" "); return { cells_on_air: r.cells.filter((c) => !c.isNew).length, collisions: n("collision"), collision_pairs: ls("collision"), confusions: n("confusion"), confusion_pairs: ls("confusion"), mod3_pairs: ls("mod3"), prach_pairs: ls("prach"), cells_hearing_a_pair: TK.uniq(r.clashes.flatMap((x) => x.heard.map((h) => h.cell))).length, reuse_shortest_km: Math.min(...r.reuse0), reuse_median_km: TK.median(r.reuse0), held_out: r.noGeoList.length }; },
    verdict: (r) => {
      const k = (x) => r.clashes.filter((y) => y.kind === x).length, w = [["collision", "collision"], ["confusion", "confusion"], ["mod3", "mod-3 clash", "es"], ["prach", "PRACH overlap"]].filter(([x]) => k(x)).map(([x, t, e]) => `${k(x)} ${t}${nS(k(x), e)}`), list = w.length > 1 ? w.slice(0, -1).join(", ") + " and " + w[w.length - 1] : w[0], air = r.cells.filter((c) => !c.isNew).length, x = r.clashes.find((y) => y.kind === "collision") || r.clashes[0];
      return (r.clashes.length ? `<b>${r.clashes.length} code clash${nS(r.clashes.length, "es")}</b> on ${TK.fmt(air)} cells on air: ${list}. ${x.kind === "collision" ? `<b>${x.a.cell} and ${x.b.cell}</b> are neighbours with the same code` : x.kind === "confusion" ? `<b>${x.a.cell} and ${x.b.cell}</b> share a code and one cell hears both` : `The first is between <b>${x.a.cell} and ${x.b.cell}</b>`}.` : `No code clash on ${TK.fmt(air)} cells on air.`) + (r.fixes.length || r.plan.length ? ` ${r.left ? `After the plan ${r.left} clash${nS(r.left, "es")} would remain` : `${r.fixes.length ? `Changing ${r.fixes.length} cell${nS(r.fixes.length)} clears ${r.clashes.length === 1 ? "it" : "them all"}` : "The plan adds none"}${r.plan.length ? `, with codes for ${r.plan.length} new cell${nS(r.plan.length)}` : ""}`}.` : "");
    },
    deliver: [
      { name: "Code_Plan_New_Sites", fmt: ["xlsx", "csv"], desc: "Codes for every new cell, the changes on air and the rules used.", make: async (res, f) => (f === "csv" ? TK.csv.stringify(PLANH, planRows(res)) : TK.xlsx.write([{ name: "Code plan", headers: PLANH, rows: planRows(res) }, { name: "Clean-up on air", headers: ["cell", "technology", "frequency", "problem", "now", "proposed", "nearest_reuse_km"], rows: res.fixes.map((x) => [x.c.cell, x.c.tech, x.c.freq, TK.uniq(x.why.map((w) => KT[w.kind].t)).join("; "), x.prach ? `root ${x.from}` : cTxt(x.c, x.from), x.prach ? `root ${x.to}` : cTxt(x.c, x.to), x.reuse === Infinity ? "" : Math.round(x.reuse * 100) / 100]) }, { name: "Rules", headers: ["Rule", "Setting"], rows: [["PRACH roots per cell", `${res.nRoot} (Ncs ${res.ncs}: 64 preambles)`], ["Neighbours of new cells", `predicted within ${res.nbrKm} km, in front or co-site`], ["Refused codes", "any code held by a neighbour or a neighbour's neighbour on the same layer"], ["LTE and NR sites", "one PCI group per site, sectors differ in mod 3"]] }], { title: "Code plan" })) },
      { name: "Clash_Cleanup", fmt: ["csv"], desc: "One row per clash: the two cells, who hears them, and the one change that clears it.", make: async (res) => TK.csv.stringify(["problem", "layer", "cell", "other_cell", "heard_together_by", "code", "change_cell", "change_from", "change_to"], res.clashes.map((x) => { const f = res.fixes.find((y) => y.why.includes(x)); return [KT[x.kind].t, x.layer.replace("|", " "), x.a.cell, x.b.cell, x.heard.map((h) => h.cell).join(" "), x.kind === "prach" ? `roots ${x.code} and ${x.code2}` : cTxt(x.a, x.code), f ? f.c.cell : "", f ? (f.prach ? f.from : codeOf(f.c)) : "", f ? f.to : ""]; })) },
      { name: "Reuse_Map", fmt: ["png", "kml"], desc: "The clash map as a picture, or every cell with its distance to the same code for Google Earth.", make: async (res, f) => (f === "kml" ? { filename: TK.fileName("Reuse_Map", "kml"), data: kml(res) } : { filename: TK.fileName("Reuse_Map", "png"), data: (await TK.svgRaster(mapSvg(res, res.layers.find((l) => res.clashes.some((x) => x.layer === l)) || res.layers[0]), "png", 2)).bytes }) },
    ],
    money: { terms: [{ id: "a", label: "Rework visits avoided" }, { id: "b", label: "Cost per visit" }, { id: "c", label: "Failed handovers removed" }, { id: "d", label: "Value per handover kept" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per rollout", note: "The clash list gives you the cells to count before and after; the costs are your own." },
    tech: ["Before new sites go on air, so that their codes are right on the first day", "When handovers fail between two cells whose settings look correct", "After a swap or a refarming that moved many cells to a new layer", "Before a drive test, to rule out code clashes first"],
  });
})();
