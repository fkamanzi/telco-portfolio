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
/* OP-02 Throughput Doctor */
(function () {
  const H = 3600000, DAY = 86400000;
  const ROLES = [
    { id: "thp", name: "User throughput", unit: "Mbps", re: /user.*(thp|throughput)|throughput/i, fam: "throughput" },
    { id: "prb", name: "PRB utilisation", unit: "%", re: /prb|resource[ -]?block/i, fam: "resource-block use" },
    { id: "cqi", name: "Average CQI", unit: "", re: /cqi|channel quality/i, fam: "channel quality" },
    { id: "mod", name: "256QAM share", unit: "%", re: /256|64qam|qam|modulation/i, fam: "modulation" },
    { id: "rank", name: "Rank 2 share", unit: "%", re: /rank|mimo|layer/i, fam: "MIMO rank" },
    { id: "ni", name: "UL interference", unit: "dBm", re: /interference|noise|\bni\b|rssi|iot/i, fam: "uplink interference" },
  ];
  const PRBS = { 1.4: 6, 3: 15, 5: 25, 10: 50, 15: 75, 20: 100 };   // LTE resource blocks per channel bandwidth, 3GPP TS 36.101
  const FACT = { LOAD: { t: "Load", c: "var(--red)", fix: "capacity" }, QUALITY: { t: "Radio quality", c: "var(--amber)", fix: "tuning" }, INTERF: { t: "Interference", c: "var(--purple)", fix: "interference hunt" }, MIXED: { t: "Load and radio quality", c: "var(--navy)", fix: "tuning first, then capacity" }, OPEN: { t: "Not decided", c: "var(--muted)", fix: "evidence needed" } };

  /* ---------- sample: 30 cells, 14 days of hourly PM, illustrative ---------- */
  function sample() {
    const rnd = TK.ran.rnd(23), tz = 120;
    const sites = [220, 104, 307, 512, 441, 601, 602, 603, 604, 605];
    const fixed = { 220: [2206, 2207, 2208], 104: [1041, 1042, 1043], 307: [3071, 3072, 3073], 512: [5120, 5121, 5122], 441: [4410, 4411, 4412] };
    const cells = sites.flatMap((s) => (fixed[s] || [s * 10 + 1, s * 10 + 2, s * 10 + 3]).map((c) => ({ c, s })));
    const spec = { 2207: { thp: 3.1, util: 1.0, cqi: 10.6, q: 0.31, r2: 0.62, ni: -117.5, bw: 10 }, 1043: { thp: 4.0, util: 0.55, cqi: 6.2, q: 0.04, r2: 0.21, ni: -117.0, bw: 20 }, 3071: { thp: 4.4, util: 0.62, cqi: 8.6, q: 0.12, r2: 0.40, ni: -96.0, bw: 20 }, 5120: { thp: 5.2, util: 0.48, cqi: 6.8, q: 0.06, r2: 0.25, ni: -116.5, bw: 15 }, 4410: { thp: 5.6, util: 0.91, cqi: 10.2, q: 0.28, r2: 0.58, ni: -117.8, bw: 15 } };
    cells.forEach((x, i) => { if (!spec[x.c]) spec[x.c] = { thp: 9 + ((i * 53) % 160) / 10, util: 0.35 + ((i * 29) % 40) / 100, cqi: 9.6 + ((i * 17) % 18) / 10, q: 0.22 + ((i * 7) % 15) / 100, r2: 0.5 + ((i * 11) % 20) / 100, ni: -118.5 + ((i * 13) % 25) / 10, bw: [10, 15, 20][i % 3] }; });
    const day0 = Date.UTC(2026, 8, 27) - tz * 60000, hours = 14 * 24;
    const prof = (h) => 0.12 + 0.88 * Math.exp(-Math.pow((h - 20.5) / 3.6, 2)) + 0.3 * Math.exp(-Math.pow((h - 12.5) / 2.6, 2)); const lpeak = prof(20.5);
    const rows = ["time,cell,dl_vol_kbit,dl_active_ms,prb_dl_used_avg,prb_dl_avail,cqi_sum,cqi_samples,qam256_tb,all_tb,rank2_reports,rank_reports_total,ul_ni_dbm"];
    const p2 = (n) => String(n).padStart(2, "0");
    for (let i = 0; i < hours; i++) {
      const t = day0 + i * H, d = new Date(t + tz * 60000), hl = d.getUTCHours();
      const stamp = `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(hl)}:00`;
      for (const x of cells) {
        const sp = spec[x.c], l = Math.min(1, prof(hl + 0.5) / lpeak), avail = PRBS[sp.bw];
        const util = Math.min(0.995, sp.util * l * (0.93 + 0.12 * rnd())), thp = sp.thp * (1 + 1.6 * (1 - l)) * (0.92 + 0.16 * rnd());
        const act = Math.round(2400000 * Math.max(0.05, l) * (sp.bw / 15)), vol = Math.round(thp * act);
        const samples = Math.round(120000 * Math.max(0.05, l)), cqi = sp.cqi + (rnd() - 0.5) * 0.6, tb = Math.round(1800000 * Math.max(0.05, l)), rr = Math.round(90000 * Math.max(0.05, l));
        const ni = sp.ni + (x.c === 3071 ? (rnd() - 0.5) * 2 : (rnd() - 0.5) * 1.2 + 1.5 * l);
        const noRank = x.s === 605;
        rows.push(`${stamp},${x.c},${vol},${act},${Math.round(util * avail * 100) / 100},${avail},${Math.round(cqi * samples)},${samples},${Math.round(tb * sp.q * (0.9 + 0.2 * rnd()))},${tb},${noRank ? "" : Math.round(rr * sp.r2 * (0.92 + 0.16 * rnd()))},${noRank ? "" : rr},${Math.round(ni * 10) / 10}`);
      }
    }
    const cfg = ["cell,site,band,bandwidth_mhz,carriers,mimo"].concat(cells.map((x) => `${x.c},${x.s},${spec[x.c].bw === 10 ? "B20" : "B3"},${spec[x.c].bw},1,${spec[x.c].bw === 20 ? "4x4" : "2x2"}`)).join("\n");
    const sheet = ["Measure,Vendor,Release,Formula,Unit", "User throughput,,,dl_vol_kbit/dl_active_ms,Mbps", "PRB utilisation,,,100*prb_dl_used_avg/prb_dl_avail,%", "Average CQI,,,cqi_sum/cqi_samples,", "256QAM share,,,100*qam256_tb/all_tb,%", "Rank 2 share,,,100*rank2_reports/rank_reports_total,%", "UL interference,,,ul_ni_dbm,dBm"].join("\n");
    return { pm1: [{ name: "pm_hourly_throughput_radio_2026-09-27_10-10.csv", data: rows.join("\n") }], pm2: [], meas: [{ name: "measure_formulas.csv", data: sheet }], cfg: [{ name: "cell_config_bulkcm.csv", data: cfg }] };
  }

  const f1 = (v, u) => (Number.isFinite(v) ? `${TK.fmt(v, u === "dBm" || u === "" ? 1 : u === "Mbps" ? 1 : 0)}${u ? (u === "%" ? " %" : " " + u) : ""}` : "missing");

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const tgt = o.tgt > 0 ? o.tgt : 8, load = o.load > 0 ? o.load : 85, cqiF = o.cqi > 0 ? o.cqi : 8, niF = Number.isFinite(o.ni) && o.ni !== 0 ? o.ni : -108;
    const pmIn = (F.pm1 || []).concat(F.pm2 || []);
    if (!pmIn.length) ctx.fail("Hourly PM is needed: the diagnosis is read from your counters.", [{ what: "Hourly PM, two weeks", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME): throughput, resource-block use, CQI, modulation, MIMO rank and uplink interference, 3GPP XML or CSV." }]);
    ctx.step(0, "run");
    const files = await TK.ran.expand(ctx, pmIn); const ds = await TK.ran.loadPm(ctx, files);
    if (!ds.rows.length) ctx.fail("No PM values could be read.", [{ what: "PM in 3GPP XML or CSV", how: "A time column, a cell column and one column per counter." }]);
    ctx.step(0, "ok", `${files.length} file(s), ${TK.fmt(ds.rows.length)} values, ${ds.cells.size} cells`);
    // measures: your formula sheet, else KPI columns already named like the measures
    let sheet = []; for (const f of F.meas || []) { const tb = await f.table(); const t2 = new TK.Table(tb.name, tb.headers.map((h) => (/^measure$/i.test(h) ? "KPI" : h)), tb.rows); sheet.push(...TK.ran.sheet(t2)); }
    const kpis = ROLES.map((r) => { const vs = sheet.filter((s) => !s.error && (s.kpi.toLowerCase() === r.name.toLowerCase() || r.re.test(s.kpi))); if (!vs.length) { const col = ds.counters.find((c) => r.re.test(c) && !/att|samples|total|avail|tb$|ms$|kbit/i.test(c)); if (col) vs.push(Object.assign(TK.ran.sheet(new TK.Table("auto", ["KPI", "Formula", "Unit"], [[r.name, col, r.unit]]))[0], { auto: true })); } return { name: r.name, id: r.id, fam: r.fam, unit: r.unit, variants: vs, db: r.unit === "dBm" }; }).filter((k) => k.variants.length);
    const missingFam = ROLES.filter((r) => !kpis.some((k) => k.id === r.id));
    const cfg = new Map(); for (const f of F.cfg || []) { const tb = await f.table(); const ci = tb.idx([/^(cell|cell[ _]?(id|name)|cellname)$/i, /cell/i]), bi = tb.idx([/bandwidth|bw/i]), mi = tb.idx([/mimo|antenna|tx/i]), ki = tb.idx([/carrier/i]), bn = tb.idx([/^band$/i]); if (ci >= 0) tb.rows.forEach((r) => cfg.set(String(r[ci]).trim(), { bw: bi >= 0 ? TK.num(r[bi]) : NaN, mimo: mi >= 0 ? String(r[mi]).trim() : "", carriers: ki >= 0 ? TK.num(r[ki]) : NaN, band: bn >= 0 ? String(r[bn]).trim() : "" })); }
    const off = TK.ran.zone();
    // per interval values, then each cell's busy hour from its own resource-block use (or active time)
    const meta = (obj) => ds.cells.get(obj) || {};
    const R = TK.ran.compute(ds.rows, kpis, meta, (t) => t);
    const hod = (t) => new Date(t + off * 60000).getUTCHours();
    const cells = [];
    const famMissing = new Map();
    for (const [obj, ks] of R) {
      const lk = ks["PRB utilisation"] || ks["User throughput"]; if (!lk) continue;
      const prof = new Map(); for (const [t, a] of lk.b) { if (!a.iv) continue; const h = hod(t); const e = prof.get(h) || { s: 0, n: 0 }; e.s += lk.var.parts ? a.n : a.v; e.n++; prof.set(h, e); }
      const bh = Array.from(prof.entries()).sort((a, b) => b[1].s / b[1].n - a[1].s / a[1].n)[0]; if (!bh) continue;
      const bhH = bh[0]; const val = {}, daysAt = {};
      for (const k of kpis) {
        const e = ks[k.name]; if (!e || !e.complete) { val[k.id] = NaN; if (e && !e.complete) { const m = famMissing.get(k.fam) || []; m.push(obj); famMissing.set(k.fam, m); } continue; }
        const bhs = Array.from(e.b.entries()).filter(([t]) => hod(t) === bhH);
        val[k.id] = TK.ran.val(TK.ran.agg(bhs.map(([, a]) => a)), e.var, k);
        if (k.id === "prb") daysAt.prb = bhs.filter(([, a]) => TK.ran.val(a, e.var, k) >= load).length, daysAt.n = bhs.length;
      }
      const c = cfg.get(obj) || {};
      cells.push({ cell: obj, bh: bhH, v: val, days: daysAt, bw: c.bw, mimo: c.mimo, band: c.band, var: Object.fromEntries(kpis.map((k) => [k.id, ks[k.name] ? ks[k.name].var.formula : ""])) });
    }
    ctx.step(1, "ok", `busy hour per cell from its own resource-block use: ${TK.uniq(cells.map((c) => c.bh)).sort((a, b) => a - b).map((h) => String(h).padStart(2, "0") + ":00").join(", ")} local`);
    ctx.step(2, "ok", `hours counted in ${TK.fmtOffset(off)}, the zone in your files`);
    ctx.step(3, missingFam.length || famMissing.size ? "warn" : "ok", `${kpis.length} of ${ROLES.length} counter families${kpis.some((k) => k.variants.some((v) => v.auto)) ? " (some matched by column name: confirm in a formula sheet)" : ""}${missingFam.length ? ` · missing: ${missingFam.map((r) => r.fam).join(", ")}` : ""}${famMissing.size ? ` · ${Array.from(famMissing.entries()).map(([f, cs]) => `${f} missing on ${cs.length} cell(s)`).join("; ")}` : ""}`);
    // diagnosis per slow cell, with the measures that decided it
    const slow = cells.filter((c) => Number.isFinite(c.v.thp) && c.v.thp < tgt).sort((a, b) => a.v.thp - b.v.thp);
    for (const c of cells) {
      const v = c.v; const has = (id) => Number.isFinite(v[id]);
      const hiLoad = has("prb") && v.prb >= load, loQ = has("cqi") && v.cqi < cqiF, hiNI = has("ni") && v.ni >= niF;
      const sc = { load: has("prb") ? v.prb / load : NaN, quality: has("cqi") ? cqiF / v.cqi : NaN, interf: has("ni") ? v.ni - niF : NaN };
      let f = "OPEN", why = [];
      if (hiNI) { f = "INTERF"; why.push(`UL interference ${f1(v.ni, "dBm")} per PRB, ${TK.fmt(v.ni - niF, 1)} dB above your ${niF} dBm`); }
      else if (hiLoad && loQ) { f = "MIXED"; why.push(`PRBs at ${f1(v.prb, "%")} and average CQI ${f1(v.cqi, "")}`); }
      else if (hiLoad) { f = "LOAD"; why.push(`PRBs at ${f1(v.prb, "%")} with radio fine (CQI ${f1(v.cqi, "")}${has("mod") ? `, 256QAM ${f1(v.mod, "%")}` : ""})`); }
      else if (loQ) { f = "QUALITY"; why.push(`average CQI ${f1(v.cqi, "")} with spare PRBs (${f1(v.prb, "%")})${has("mod") ? `, 256QAM ${f1(v.mod, "%")}` : ""}${has("rank") ? `, rank 2 ${f1(v.rank, "%")}` : ""}`); }
      else { why.push(`PRBs ${f1(v.prb, "%")}, CQI ${f1(v.cqi, "")}, interference ${f1(v.ni, "dBm")}: no factor beyond your thresholds`); }
      const gaps = ROLES.filter((r) => !has(r.id)).map((r) => r.fam);
      if (f === "OPEN" && gaps.length) why.push(`decided without ${gaps.join(", ")}: not in the files`);
      c.f = f; c.sc = sc; c.why = why.join("; "); c.gaps = gaps; c.slow = Number.isFinite(v.thp) && v.thp < tgt;
    }
    ctx.step(4, "ok", `${slow.length} cell(s) under ${tgt} Mbps at their busy hour: ${["LOAD", "QUALITY", "INTERF", "MIXED", "OPEN"].map((k) => [k, slow.filter((c) => c.f === k).length]).filter((x) => x[1]).map(([k, n]) => `${n} ${FACT[k].t.toLowerCase()}`).join(", ") || "none"}`);
    ctx.step(5, "ok", slow.length ? `${slow.filter((c) => c.f === "LOAD").length} real capacity case(s) out of ${slow.length} slow cell(s)` : "no slow cell");
    return { cells, slow, kpis, missingFam, famMissing: Array.from(famMissing.entries()), tgt, load, cqiF, niF, off, from: ds.from, to: ds.to, gaps: ds.gaps };
  }

  /* ---------- visuals ---------- */
  function rankSvg(res) {
    return TK.viz.bars(res.slow.slice(0, 10).map((c, i) => ({ label: `Cell ${c.cell}`, sub: c.f === "LOAD" ? `PRBs at ${f1(c.v.prb, "%")}` : c.f === "QUALITY" ? "low CQI, spare PRBs" : c.f === "INTERF" ? "noise floor raised" : c.f === "MIXED" ? "full and low CQI" : "factor not decided", value: c.v.thp, text: `${TK.fmt(c.v.thp, 1)} Mbps`, tag: FACT[c.f].t.toUpperCase(), tagColor: FACT[c.f].c, color: FACT[c.f].c, focus: i === 0 && c.f === "LOAD" })), { lw: 260, vw: 90, tagw: 190, max: res.tgt });
  }
  const HALO = "paint-order:stroke;stroke:var(--surface);stroke-width:5px;stroke-linejoin:round";   // keeps a label readable where it crosses a line
  function scatterSvg(res) {
    const w = 760, h = 360, L = 58, R = 20, T = 30, B = 46;
    const pts = res.cells.filter((c) => Number.isFinite(c.v.prb) && Number.isFinite(c.v.cqi));
    const cq = pts.map((c) => c.v.cqi), y0 = Math.floor(Math.min(4, ...cq)), y1 = Math.ceil(Math.max(14, ...cq));
    const X = (v) => L + ((w - L - R) * v) / 100, Y = (v) => T + (h - T - B) * (1 - (v - y0) / (y1 - y0));
    let s = `<rect x="${X(res.load)}" y="${T}" width="${X(100) - X(res.load)}" height="${Y(res.cqiF) - T}" fill="var(--red)" opacity="0.07"/><rect x="${L}" y="${Y(res.cqiF)}" width="${X(res.load) - L}" height="${h - B - Y(res.cqiF)}" fill="var(--amber)" opacity="0.08"/>`;
    s += `<line x1="${X(res.load)}" x2="${X(res.load)}" y1="${T}" y2="${h - B}" stroke="var(--red)" stroke-dasharray="6 4"/><line x1="${L}" x2="${w - R}" y1="${Y(res.cqiF)}" y2="${Y(res.cqiF)}" stroke="var(--amber)" stroke-dasharray="6 4"/>`;
    s += `<text x="${X(100) - 6}" y="${T + 16}" text-anchor="end" class="vl" style="fill:var(--red);${HALO}">full, radio fine: capacity</text><text x="${L + 6}" y="${h - B - 8}" class="vl" fill="var(--amber)">spare PRBs, low CQI: tuning</text>`;
    [0, 20, 40, 60, 80, 100].forEach((v) => (s += `<text x="${X(v)}" y="${h - B + 18}" text-anchor="middle" class="vs">${v} %</text>`));
    for (let v = y0; v <= y1; v += 2) s += `<text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="vs">${v}</text><line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)" opacity="0.6"/>`;
    s += `<text x="${(L + w - R) / 2}" y="${h - 6}" text-anchor="middle" class="vs">Busy-hour PRB utilisation</text><text x="12" y="${T - 10}" class="vs">Average CQI</text>`;
    const boxes = [];   // labels never overlap: a label that would collide moves down a line
    pts.sort((a, b) => (a.slow ? 1 : 0) - (b.slow ? 1 : 0)).forEach((c) => {
      const col = c.slow ? FACT[c.f].c : "var(--muted)"; s += `<circle cx="${X(c.v.prb)}" cy="${Y(c.v.cqi)}" r="${c.slow ? 8 : 5}" fill="${col}" opacity="${c.slow ? 0.95 : 0.45}" stroke="var(--surface)" stroke-width="1.5"/>`;
      if (!c.slow) return;
      const txt = `${c.cell} · ${TK.fmt(c.v.thp, 1)} Mbps${c.f === "INTERF" ? " · interference" : ""}`, tw = txt.length * 7.2, left = c.v.prb > 80;
      const x0 = left ? X(c.v.prb) - 12 - tw : X(c.v.prb) + 12; let y = Y(c.v.cqi) + 4;
      while (boxes.some((b) => x0 < b.x + b.w && x0 + tw > b.x && Math.abs(y - b.y) < 16)) y += 16;
      boxes.push({ x: x0, y, w: tw });
      if (Math.abs(y - (Y(c.v.cqi) + 4)) > 1) s += `<line x1="${X(c.v.prb)}" y1="${Y(c.v.cqi)}" x2="${left ? x0 + tw + 2 : x0 - 2}" y2="${y - 4}" stroke="${col}" stroke-width="1"/>`;
      s += `<text x="${x0}" y="${y}" class="vl" style="${HALO}">${txt}</text>`;
    });
    return TK.viz.svg(w, h, s);
  }
  function splitSvg(res) {
    const by = ["LOAD", "QUALITY", "INTERF", "MIXED", "OPEN"].map((k) => ({ label: `${FACT[k].t} · ${res.slow.filter((c) => c.f === k).length} cell${res.slow.filter((c) => c.f === k).length === 1 ? "" : "s"}`, value: res.slow.filter((c) => c.f === k).length, color: FACT[k].c })).filter((x) => x.value);
    return by.length ? TK.viz.split(by) : "";
  }

  function render(res, el) {
    const cap = res.slow.filter((c) => c.f === "LOAD");
    el.append(TK.ui.tiles([
      { k: "Slow cells", v: String(res.slow.length), d: `under ${res.tgt} Mbps at their busy hour`, state: res.slow.length ? "warn" : "good" },
      { k: "Need capacity", v: String(cap.length), d: cap.length ? cap.map((c) => c.cell).join(", ") : "none", state: cap.length ? "bad" : "good" },
      { k: "Need tuning", v: String(res.slow.filter((c) => c.f === "QUALITY" || c.f === "MIXED").length), d: "radio quality first", state: "warn" },
      { k: "Interference", v: String(res.slow.filter((c) => c.f === "INTERF").length), d: "handed to the interference hunt", state: "info" },
    ]));
    if (res.slow.length) { const rs = rankSvg(res); el.appendChild(cardT("Slowest cells · busy-hour user throughput", rs, { svg: rs, png: "Slowest_Cells", src: `limiting factor per cell · bar scale up to your ${res.tgt} Mbps target`, note: cap.length && res.slow.length > cap.length ? `Only ${cap.length === 1 ? `cell ${cap[0].cell} needs` : `${cap.length} cells need`} capacity; the other ${res.slow.length - cap.length} need tuning or the interference hunt.` : "" })); }
    const sc = scatterSvg(res); el.appendChild(cardT("Three suspects: load against radio quality", sc, { svg: sc, png: "Load_vs_Quality", src: "every cell at its own busy hour · slow cells coloured by factor" }));
    const sp = splitSvg(res); if (sp) el.appendChild(cardT("Slow cells by limiting factor", sp, { svg: sp, png: "Factors" }));
    el.appendChild(cardT("Diagnosis per slow cell", TK.ui.table(["Cell", "Busy hour", "Throughput", "PRB use", "CQI", "256QAM", "Rank 2", "UL interference", "Factor", "Decided by"], res.slow.map((c) => [c.cell, `${String(c.bh).padStart(2, "0")}:00`, f1(c.v.thp, "Mbps"), f1(c.v.prb, "%"), f1(c.v.cqi, ""), f1(c.v.mod, "%"), f1(c.v.rank, "%"), f1(c.v.ni, "dBm"), TK.ui.pill(FACT[c.f].t, c.f === "LOAD" ? "red" : c.f === "INTERF" ? "navy" : "amber"), c.why]))));
    const fl = [];
    res.missingFam.forEach((r) => fl.push({ t: `Counter family missing: ${r.fam}`, x: "named in every diagnosis it could have changed; add it to the export", tone: "red" }));
    res.famMissing.forEach(([fam, cs]) => fl.push({ t: `${fam} missing on ${cs.length} cell(s): ${cs.slice(0, 6).join(", ")}`, x: "These cells were judged from the other measures.", tone: "amber" }));
    if (fl.length) el.appendChild(TK.ui.findings(fl));
  }

  const csv = (h, rows) => csvT(h, rows);
  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-02", name: "Throughput Doctor", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Says why each slow cell is slow. It reads load, radio quality and uplink interference at the cell's own busy hour and sorts the slow cells into those that need capacity, those that need tuning and those with interference.",
    intro: "Load two weeks of hourly PM. The formula table tells the tool which of your counters make up throughput, resource-block use, channel quality and interference; the cell configuration adds bandwidth and MIMO to the lists.",
    inputs: [
      { id: "pm1", name: "Hourly PM: load and throughput", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV, every hour for two weeks, one column per counter", accept: ".xml,.csv,.xlsx,.zip,.gz,.txt" },
      { id: "pm2", name: "Hourly PM: radio quality", get: "Same export", fmt: "The same format, for channel quality, modulation, MIMO rank and uplink interference when they are in another file", accept: ".xml,.csv,.xlsx,.zip,.gz,.txt", optional: true },
      { id: "meas", name: "Measure formulas", get: "Your performance team, per vendor and release", fmt: "CSV: measure, vendor, release, formula on your counter names, unit", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "cfg", name: "Cell configuration", get: "OSS bulk CM export", fmt: "CSV or Excel: cell, site, band, bandwidth, carriers, MIMO", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "tgt", name: "Throughput target", get: "Your service target", fmt: "A cell under this at its busy hour is slow.", field: { type: "number", value: 8, unit: "Mbps", step: 0.5, min: 0.5, sample: true } },
      { id: "load", name: "Load threshold", get: "Your capacity policy", fmt: "Resource-block use at the busy hour that means full.", field: { type: "number", value: 85, unit: "%", step: 1, min: 10, sample: true } },
      { id: "cqi", name: "CQI floor", get: "Your radio policy", fmt: "Under this average, radio quality is the limit.", field: { type: "number", value: 8, unit: "", step: 0.5, min: 1, sample: true } },
      { id: "ni", name: "Noise floor limit", get: "Your interference policy", fmt: "Uplink interference per PRB at or above this counts as raised.", field: { type: "number", value: -108, unit: "dBm", step: 1, sample: true } },
    ],
    steps: ["Integrity check", "Busy hours per cell", "Time to UTC", "Counters matched per release", "Factor scored", "Diagnosis written"],
    miss: "When a group of counters is missing, the diagnosis names it and is made from the rest. Without throughput or resource-block use the cell cannot be judged.",
    sample, run: runTidy, render: renderTidy,
    who: "For radio optimisation engineers and capacity planners.",
    limits: ["Each cell is judged at one busy hour. A cell that is slow only at another hour does not show.", "The three limits decide the answer. Set them to your own policy before you send a list to anyone.", "It sees the radio side only. A slow transport link or core shows as a cell with no factor beyond your limits."],
    sources: [["3GPP TS 36.101", "https://www.3gpp.org/dynareport/36101.htm", "the number of resource blocks in each LTE bandwidth"], "The throughput target and the limits are your settings."],
    facts: (r) => { const s = r.slow[0], cap = r.slow.filter((c) => c.f === "LOAD"); return { cells: r.cells.length, slow_in_order: r.slow.map((c) => `${c.cell} ${c.f}`).join(", "), slowest_mbps: s ? s.v.thp : 0, slowest_busy_hour: s ? s.bh : -1, slowest_prb_pct: s ? s.v.prb : 0, capacity_cells: cap.map((c) => c.cell).join(", "), first_capacity_days_full: cap.length ? `${cap[0].days.prb} of ${cap[0].days.n}` : "none", lowest_cqi_of_slow: Math.min(...r.slow.map((c) => c.v.cqi)), highest_interference_dbm: Math.max(...r.cells.map((c) => c.v.ni)), cells_without_rank: r.cells.filter((c) => !Number.isFinite(c.v.rank)).map((c) => c.cell).sort().join(", ") }; },
    verdict: (r) => {
      const n = r.slow.length; if (!n) return `No cell falls under ${r.tgt} Mbps at its busy hour, out of ${TK.fmt(r.cells.length)} cells.`;
      const of = (k) => r.slow.filter((c) => c.f === k), list = (k, t, t1) => { const x = of(k); return x.length ? `${x.length} ${x.length === 1 ? t1 : t} (${x.slice(0, 3).map((c) => c.cell).join(", ")}${x.length > 3 ? " and others" : ""})` : ""; }, s = r.slow[0];
      const parts = [list("LOAD", "are full", "is full"), list("QUALITY", "have poor radio quality with resources to spare", "has poor radio quality with resources to spare"), list("INTERF", "have interference", "has interference"), list("MIXED", "are full and have poor radio quality", "is full and has poor radio quality"), list("OPEN", "have no clear factor", "has no clear factor")].filter(Boolean);
      return `<b>${n} of ${TK.fmt(r.cells.length)} cells</b> ${n === 1 ? "is" : "are"} under ${r.tgt} Mbps at the busy hour, and <b>${of("LOAD").length ? `only ${of("LOAD").length} need${of("LOAD").length === 1 ? "s" : ""}` : "none needs"} more capacity</b>. ${parts.join("; ")}. The slowest is cell ${s.cell} with ${f1(s.v.thp, "Mbps")}.`.replace(of("LOAD").length === n ? "only " : "\u0000", "");
    },
    deliver: [
      { name: "Throughput_Diagnosis", fmt: ["xlsx"], desc: "Each slow cell with its factor and the measures behind it, every other cell, and the formulas used.", make: async (res) => xlsxT([{ name: "Slow cells", headers: ["Cell", "Busy hour (local)", "User throughput (Mbps)", "PRB use (%)", "Average CQI", "256QAM share (%)", "Rank 2 share (%)", "UL interference (dBm)", "Days at load", "Limiting factor", "Fix", "Decided by", "Bandwidth (MHz)", "MIMO"], rows: res.slow.map((c) => [c.cell, `${String(c.bh).padStart(2, "0")}:00`, r2(c.v.thp), r2(c.v.prb), r2(c.v.cqi), r2(c.v.mod), r2(c.v.rank), r2(c.v.ni), c.days.n ? `${c.days.prb} of ${c.days.n}` : "", FACT[c.f].t, FACT[c.f].fix, c.why, c.bw || "", c.mimo || ""]) }, { name: "All cells", headers: ["Cell", "Busy hour", "Throughput", "PRB use", "CQI", "256QAM", "Rank 2", "UL interference", "Slow", "Factor"], rows: res.cells.map((c) => [c.cell, c.bh, r2(c.v.thp), r2(c.v.prb), r2(c.v.cqi), r2(c.v.mod), r2(c.v.rank), r2(c.v.ni), c.slow ? "yes" : "no", c.slow ? FACT[c.f].t : ""]) }, { name: "Measures used", headers: ["Measure", "Formula", "Unit", "Source"], rows: res.kpis.flatMap((k) => k.variants.map((v) => [k.name, v.formula, k.unit, v.auto ? "matched by column name: confirm" : "your formula sheet"])) }], { title: "Throughput diagnosis" }) },
      { name: "Capacity_Cases", fmt: ["csv"], desc: "Only the cells that are really full, with the number of days at the limit, for the upgrade request.", make: async (res) => csv(["cell", "busy_hour_local", "prb_use_pct", "days_at_or_over_threshold", "user_throughput_mbps", "average_cqi", "bandwidth_mhz", "proof"], res.slow.filter((c) => c.f === "LOAD").map((c) => [c.cell, c.bh, r2(c.v.prb), c.days.n ? `${c.days.prb} of ${c.days.n}` : "", r2(c.v.thp), r2(c.v.cqi), c.bw || "", c.why])) },
      { name: "Tuning_List", fmt: ["csv"], desc: "Cells with spare resources and poor radio quality, with what to check on each.", make: async (res) => csv(["cell", "average_cqi", "prb_use_pct", "qam256_share_pct", "rank2_share_pct", "what_to_check"], res.slow.filter((c) => c.f === "QUALITY" || c.f === "MIXED").map((c) => [c.cell, r2(c.v.cqi), r2(c.v.prb), r2(c.v.mod), r2(c.v.rank), "coverage footprint and tilt (OP-06); missing neighbours (OP-03); power and reference-signal settings against your planning rules (CF-02)"])) },
      { name: "Interference_Cases", fmt: ["csv"], desc: "Cells with a raised noise floor, ready for the interference work.", make: async (res) => csv(["cell", "ul_interference_dbm", "above_limit_db", "user_throughput_mbps", "next_step"], res.slow.filter((c) => c.f === "INTERF").map((c) => [c.cell, r2(c.v.ni), r2(c.v.ni - res.niF), r2(c.v.thp), "OP-05 Interference Hunter: hourly noise pattern and neighbour comparison"])) },
    ],
    money: { terms: [{ id: "a", label: "Upgrades avoided" }, { id: "b", label: "Cost per upgrade" }, { id: "c", label: "Data revenue regained" }], ops: ["×", "+"], expr: "a*b+c", result: "Value per year", note: "The upgrade price comes from your contract. The result shows how many slow cells do not need an upgrade." },
    tech: [
      "When a list of slow cells arrives and everyone asks for more spectrum: it shows which ones would really gain from it.",
      "Before a budget round, to keep cells with a radio problem off the upgrade list.",
      "After tuning, to see whether the factor on a cell has changed.",
    ],
  });
  const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : "");
})();
