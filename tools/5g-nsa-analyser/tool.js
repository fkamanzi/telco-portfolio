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
/* OP-04 5G NSA Analyser */
(function () {
  const H = 3600000, DAY = 86400000;
  const AR = { endc: [/endc.*(ue|capable)|capable.*ue/i], b1cfg: [/b1.*(conf|cfg|setup)/i], b1rep: [/b1.*rep/i], att: [/(sgnb|endc|nr).*add.*att/i], succ: [/(sgnb|endc|nr).*add.*succ/i], rej: [/add.*fail.*(rej|admission)/i], ra: [/add.*fail.*(ra\b|ra_|random)/i], oth: [/add.*fail.*(other|timeout|unspec)/i], volLte: [/vol.*lte|lte.*vol/i], volNr: [/vol.*nr|nr.*leg.*vol|split.*vol/i] };
  const NR = { req: [/add.*req/i], rej: [/add.*rej|admission/i], raAtt: [/ra.*att/i], raSucc: [/ra.*succ/i], relAll: [/rel.*(total|all)/i], relAbn: [/rel.*abn|abnormal/i], vol: [/dl.*vol|vol.*dl/i] };
  const STEP = { noB1: { t: "No B1 report", side: "anchor", c: "var(--amber)", fix: "B1 measurement settings or NR neighbours missing on the anchor" }, rej: { t: "Rejected by gNB", side: "NR", c: "var(--red)", fix: "admission limits on the NR cell: licences, capacity or admission settings" }, ra: { t: "NR random access", side: "NR", c: "var(--purple)", fix: "random access on the NR cell: preamble resources and the NR uplink" }, noX2: { t: "No X2", side: "anchor", c: "var(--navy)", fix: "X2 link from the anchor's eNB to the gNB missing in configuration" }, oth: { t: "Other", side: "both", c: "var(--muted)", fix: "look up the cause in your vendor's documentation for that release" } };

  /* ---------- sample: 30 anchors, 18 NR cells, 14 days hourly, illustrative ---------- */
  function sample() {
    const rnd = TK.ran.rnd(57), tz = 120, d0 = Date.UTC(2026, 8, 27) - tz * 60000;
    const enbs = [101, 102, 103, 104, 105, 106, 107, 108, 109, 110], gnbs = [101, 102, 103, 104, 105, 106];
    const anchors = enbs.flatMap((e) => [1, 2, 3].map((k) => ({ cell: `${e}${k}`, enb: e, k })));
    const nrCells = gnbs.flatMap((g) => [1, 2, 3].map((k) => ({ cell: `N${g}${k}`, gnb: `G${g}`, k })));
    // anchor -> NR relations: co-sited sector, plus the nearest gNB for anchors without NR on site; site 109 has none
    const rel = []; anchors.forEach((a) => { if (a.enb <= 106) rel.push([a.cell, `N${a.enb}${a.k}`]); else if (a.enb !== 109) rel.push([a.cell, `N${a.enb === 107 ? 101 : a.enb === 108 ? 102 : 103}${a.k}`]); });
    const x2 = ["enb,gnb"].concat(enbs.filter((e) => e !== 107 && e !== 109).map((e) => `E${e},G${e <= 106 ? e : e === 108 ? 102 : 103}`));
    const poorB1 = new Set(["1021", "1041", "1043", "1083", "1052"]), rejNr = new Set(["N1031", "N1032"]), raNr = new Set(["N1051", "N1053", "N1022"]), dropNr = "N1062";
    const prof = (h) => 0.12 + 0.88 * Math.exp(-Math.pow((h - 20) / 4, 2)) + 0.35 * Math.exp(-Math.pow((h - 12.5) / 3, 2));
    const A = ["time,cell,endc_ue_contexts,b1_meas_configured,b1_reports,sgnb_add_att,sgnb_add_succ,sgnb_add_fail_rejected,sgnb_add_fail_ra,sgnb_add_fail_other,dl_vol_lte_mb,dl_vol_nr_leg_mb"];
    const N = ["time,cell,sgnb_add_req,sgnb_add_rej_admission,ra_cf_att,ra_cf_succ,sgnb_rel_total,sgnb_rel_abnormal,dl_vol_mb"];
    const p2 = (n) => String(n).padStart(2, "0");
    for (let i = 0; i < 14 * 24; i++) {
      const t = d0 + i * H, d = new Date(t + tz * 60000), h = d.getUTCHours(); const l = prof(h + 0.5) / 1.05;
      const stamp = `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(h)}:00`;
      const nrAgg = new Map(nrCells.map((n) => [n.cell, { req: 0, rej: 0, ra: 0, succ: 0 }]));
      for (const a of anchors) {
        const r = rel.find((x) => x[0] === a.cell); const nr = r ? r[1] : null; const hasX2 = a.enb !== 107 && !!nr;
        const endc = Math.round(130 * l * (a.enb === 109 ? 0.3 : a.enb === 107 ? 0.25 : 1) * (0.85 + 0.3 * rnd())); const cfg = nr ? endc : 0; const rep = Math.round(cfg * (poorB1.has(a.cell) ? 0.57 + 0.06 * rnd() : 0.95 + 0.02 * rnd()));
        const att = hasX2 ? rep : 0; const rej = Math.round(att * (nr && rejNr.has(nr) ? 0.43 + 0.04 * rnd() : 0.008 * rnd())); const ra = Math.round((att - rej) * (nr && raNr.has(nr) ? 0.38 + 0.04 * rnd() : 0.006 * rnd())); const oth = Math.round(att * 0.004 * rnd()); const succ = att - rej - ra - oth;
        const vol = 900 * l * (0.85 + 0.3 * rnd()), share = succ > 0 ? Math.min(0.75, (0.62 * succ) / Math.max(1, endc)) : 0;
        A.push(`${stamp},${a.cell},${endc},${cfg},${rep},${att},${succ},${rej},${ra},${oth},${Math.round(vol * (1 - share))},${Math.round(vol * share)}`);
        if (nr) { const e = nrAgg.get(nr); e.req += att; e.rej += rej; e.ra += ra; e.succ += succ; }
      }
      for (const n of nrCells) { const e = nrAgg.get(n.cell); const raAtt = e.req - e.rej; const drop = Math.round(e.succ * (n.cell === dropNr ? 0.11 + 0.03 * rnd() : 0.015 * rnd())); N.push(`${stamp},${n.cell},${e.req},${e.rej},${raAtt},${raAtt - e.ra},${e.succ},${drop},${Math.round(e.succ * 9.5 * (0.8 + 0.4 * rnd()))}`); }
    }
    return { anchor: [{ name: "lte_anchor_endc_pm_hourly_14d.csv", data: A.join("\n") }], nr: [{ name: "nr_cell_pm_hourly_14d.csv", data: N.join("\n") }], cfg: [{ name: "anchor_nr_relations.csv", data: ["anchor_cell,nr_cell"].concat(rel.map((r) => r.join(","))).join("\n") }, { name: "x2_links.csv", data: x2.join("\n") }] };
  }

  /* ---------- analysis ---------- */
  const pick = (counters, pats) => { for (const p of pats) { const c = counters.find((x) => p.test(x)); if (c) return c; } return null; };
  function sums(ds, roles, from, to) {
    const map = {}; for (const [k, pats] of Object.entries(roles)) map[k] = pick(ds.counters, pats);
    const per = new Map();
    for (const r of ds.rows) { if (!Number.isFinite(r.value) || r.t < from || r.t >= to) continue; let e = per.get(r.obj); if (!e) per.set(r.obj, (e = {})); for (const k in map) if (map[k] === r.counter) e[k] = (e[k] || 0) + r.value; }
    return { map, per };
  }
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const win = o.win > 0 ? Math.round(o.win) : 7, minShare = o.share > 0 ? o.share : 10;
    if (!(F.anchor || []).length) ctx.fail("Anchor PM is needed: the B1 and addition steps are counted on the LTE anchors.", [{ what: "Anchor PM", how: "LTE OSS PM export (ENM, U2020/MAE, NetAct, UME), 3GPP XML or CSV, two weeks, with the EN-DC counters: B1 reports, NR leg additions and their failures by cause." }]);
    ctx.step(0, "run");
    const dA = await TK.ran.loadPm(ctx, await TK.ran.expand(ctx, F.anchor)), dN = (F.nr || []).length ? await TK.ran.loadPm(ctx, await TK.ran.expand(ctx, F.nr)) : null;
    ctx.step(0, "ok", `${dA.cells.size} anchor cell(s)${dN ? `, ${dN.cells.size} NR cell(s)` : ", no NR cell PM"} · ${TK.fmt(dA.rows.length + (dN ? dN.rows.length : 0))} values`);
    // configuration: anchor -> NR relations and X2 links
    const rel = [], x2 = [], node = new Map(); for (const f of await TK.ran.expand(ctx, F.cfg || [])) { const tb = await f.table(); const ai = tb.idx([/anchor|lte|^cell$|source/i]), ni = tb.idx([/^nr|nr[ _]?cell|target|gnb[ _]?cell/i]), ei = tb.idx([/^enb|enodeb|^e[ _]?node/i]), gi = tb.idx([/^gnb|gnodeb|^g[ _]?node/i]); if (ai >= 0 && ni >= 0 && ai !== ni) tb.rows.forEach((r) => { const a = TK.ran.cid(r[ai]), n = TK.ran.cid(r[ni]); if (!a || !n) return; rel.push([a, n]); if (ei >= 0) node.set(a, String(r[ei]).trim()); if (gi >= 0) node.set(n, String(r[gi]).trim()); }); else if (ei >= 0 && gi >= 0) tb.rows.forEach((r) => x2.push([String(r[ei]).trim(), String(r[gi]).trim()])); }
    const off = TK.ran.zone(); const end = Math.max(dA.to, dN ? dN.to : -Infinity) + H, from = end - win * DAY;
    const A = sums(dA, AR, from, end), N = dN ? sums(dN, NR, from, end) : { map: {}, per: new Map() };
    const missA = Object.entries(A.map).filter(([, v]) => !v).map(([k]) => k), missN = dN ? Object.entries(N.map).filter(([, v]) => !v).map(([k]) => k) : Object.keys(NR);
    ctx.step(1, rel.length ? "ok" : "warn", `${rel.length} anchor-to-NR relation(s), ${x2.length} X2 link(s) joined on the relation${rel.length ? "" : ": add the relations to place each failure on an NR cell"}`);
    ctx.step(2, "ok", `last ${win} days to ${TK.fmtTime(end - 1)}; days counted in ${TK.fmtOffset(off)}`);
    const need = { b1rep: "B1 report counters", att: "addition attempt counters", rej: "addition failure counters by cause", ra: "addition failure counters by cause" };
    const gaps = TK.uniq(missA.filter((k) => need[k]).map((k) => need[k]));
    ctx.step(3, gaps.length ? "warn" : "ok", gaps.length ? `not exported: ${gaps.join(", ")} · add that counter group to the anchor export` : `causes decoded from ${Object.values(A.map).filter(Boolean).length} anchor counter(s) and ${Object.values(N.map).filter(Boolean).length} NR counter(s)`);
    // per anchor: each failure placed on its step
    const num = (s) => String(s).replace(/\D/g, ""), nodeOf = (c) => (node.has(c) ? num(node.get(c)) : num(c).slice(0, -1)), relOf = (a) => rel.filter((r) => r[0] === a).map((r) => r[1]);
    const x2Set = new Set(x2.map(([x, y]) => num(x) + "|" + num(y))), x2Has = (a, nr) => x2Set.has(nodeOf(a) + "|" + nodeOf(nr));
    const anchors = Array.from(A.per.entries()).map(([cell, e]) => {
      const nrs = relOf(cell); const endc = e.endc || 0, cfg = e.b1cfg !== undefined ? e.b1cfg : endc, rep = e.b1rep || 0, att = e.att || 0;
      const noX2 = (nrs.length && x2.length && !nrs.some((n) => x2Has(cell, n))) || att === 0 ? Math.max(0, rep - att) : 0;   // phones that reported 5G and were never tried
      const f = { noB1: Math.max(0, (e.endc !== undefined ? endc : cfg) - rep), noX2, rej: e.rej || 0, ra: e.ra || 0, oth: e.oth || 0 };
      const tot = TK.sum(Object.values(f)); return { cell, nrs, endc, cfg, rep, att, succ: e.succ || 0, f, tot, b1: cfg > 0 ? rep / cfg : NaN, addSr: att > 0 ? (e.succ || 0) / att : NaN, volL: e.volLte || 0, volN: e.volNr || 0 };
    }).sort((a, b) => b.tot - a.tot);
    const nrc = Array.from(N.per.entries()).map(([cell, e]) => ({ cell, req: e.req || 0, rej: e.rej || 0, raAtt: e.raAtt || 0, raSucc: e.raSucc || 0, relAll: e.relAll || 0, relAbn: e.relAbn || 0, vol: e.vol || 0, rejR: e.req ? (e.rej || 0) / e.req : NaN, raF: e.raAtt ? 1 - (e.raSucc || 0) / e.raAtt : NaN, drop: e.relAll ? (e.relAbn || 0) / e.relAll : NaN })).sort((a, b) => b.relAbn + b.rej - (a.relAbn + a.rej));
    const tot = { noB1: 0, noX2: 0, rej: 0, ra: 0, oth: 0 }; anchors.forEach((a) => Object.keys(tot).forEach((k) => (tot[k] += a.f[k])));
    const all = TK.sum(Object.values(tot));
    ctx.step(4, "ok", Object.keys(tot).filter((k) => tot[k]).map((k) => `${STEP[k].t} ${TK.fmt((100 * tot[k]) / all, 0)} %`).join(" · "));
    // fix lists: an anchor or NR cell enters when its step's share of its own attempts passes your threshold
    const aFix = [], nFix = [];
    for (const a of anchors) {
      if (!a.nrs.length && rel.length && a.endc > 0) aFix.push({ cell: a.cell, step: "noB1", n: a.f.noB1, share: 1, why: "no NR neighbour relation: the phone is never asked to measure NR" });
      else if (a.f.noB1 && a.endc && (100 * a.f.noB1) / a.endc >= minShare) aFix.push({ cell: a.cell, step: "noB1", n: a.f.noB1, share: a.f.noB1 / a.endc, why: `${TK.fmt(100 * (1 - a.b1), 0)} % of B1 measurements unreported (${TK.fmt(a.rep)} of ${TK.fmt(a.cfg)})` });
      if (a.f.noX2) aFix.push({ cell: a.cell, step: "noX2", n: a.f.noX2, share: 1, why: `${TK.fmt(a.rep)} B1 reports, ${TK.fmt(a.att)} additions: no X2 link to ${TK.uniq(a.nrs.map((n) => "G" + nodeOf(n))).join(", ") || "the gNB"}` });
    }
    for (const n of nrc) {
      if (Number.isFinite(n.rejR) && 100 * n.rejR >= minShare) nFix.push({ cell: n.cell, step: "rej", n: n.rej, share: n.rejR, why: `${TK.fmt(100 * n.rejR, 1)} % of addition requests rejected (${TK.fmt(n.rej)} of ${TK.fmt(n.req)})` });
      if (Number.isFinite(n.raF) && 100 * n.raF >= minShare) nFix.push({ cell: n.cell, step: "ra", n: n.raAtt - n.raSucc, share: n.raF, why: `${TK.fmt(100 * n.raF, 1)} % of NR random access attempts failed (${TK.fmt(n.raAtt - n.raSucc)} of ${TK.fmt(n.raAtt)})` });
      if (Number.isFinite(n.drop) && 100 * n.drop >= minShare / 2) nFix.push({ cell: n.cell, step: "drop", n: n.relAbn, share: n.drop, why: `${TK.fmt(100 * n.drop, 1)} % of NR legs released abnormally (${TK.fmt(n.relAbn)} of ${TK.fmt(n.relAll)})` });
    }
    ctx.step(5, "ok", `anchor side: ${TK.uniq(aFix.map((x) => x.cell)).length} anchor(s) · NR side: ${TK.uniq(nFix.map((x) => x.cell)).length} NR cell(s)`);
    // daily share of traffic on the NR leg, all anchors
    const vl = A.map.volLte, vn = A.map.volNr; const daily = new Map();
    if (vl && vn) for (const r of dA.rows) { if (!Number.isFinite(r.value) || (r.counter !== vl && r.counter !== vn)) continue; const d = TK.ran.day(r.t, off); const e = daily.get(d) || { l: 0, n: 0 }; if (r.counter === vl) e.l += r.value; else e.n += r.value; daily.set(d, e); }
    const share = Array.from(daily.entries()).sort((a, b) => a[0] - b[0]).map(([d, e]) => ({ d, v: e.l + e.n > 0 ? (100 * e.n) / (e.l + e.n) : NaN }));
    const funnel = { endc: TK.sum(anchors.map((a) => a.endc)), rep: TK.sum(anchors.map((a) => a.rep)), att: TK.sum(anchors.map((a) => a.att)), acc: TK.sum(anchors.map((a) => a.att - a.f.rej)), succ: TK.sum(anchors.map((a) => a.succ)), kept: TK.sum(anchors.map((a) => a.succ)) - TK.sum(nrc.map((n) => n.relAbn)) };
    return { anchors, nrc, tot, all, aFix, nFix, share, funnel, win, end, off, missA, missN, gaps, rel, x2, minShare };
  }

  /* ---------- visuals ---------- */
  const pc = (x) => `${TK.fmt(100 * x, 0)} %`;
  function splitSvg(res) { const ks = Object.keys(res.tot).filter((k) => res.tot[k] / Math.max(1, res.all) >= 0.005); return TK.viz.split(ks.map((k) => ({ label: STEP[k].t, value: res.tot[k], color: STEP[k].c }))); }
  function funnelSvg(res) { const f = res.funnel; return TK.viz.funnel([{ label: "EN-DC phones on the anchors", value: f.endc, text: TK.fmt(f.endc) }, { label: "Saw NR: B1 report", value: f.rep, text: `${TK.fmt(f.rep)} · ${pc(f.rep / f.endc)}` }, { label: "Addition attempted over X2", value: f.att, text: `${TK.fmt(f.att)} · ${pc(f.att / f.endc)}` }, { label: "Accepted by the gNB", value: f.acc, text: `${TK.fmt(f.acc)} · ${pc(f.acc / f.endc)}` }, { label: "NR leg up after random access", value: f.succ, text: `${TK.fmt(f.succ)} · ${pc(f.succ / f.endc)}` }, { label: "NR leg kept to normal release", value: Math.max(0, f.kept), text: `${TK.fmt(Math.max(0, f.kept))} · ${pc(Math.max(0, f.kept) / f.endc)}` }]); }
  function shareSvg(res) { if (!res.share.length) return ""; return TK.viz.line([{ name: "traffic on the NR leg", values: res.share.map((s) => s.v), color: "var(--teal)", area: true }], res.share.map((s) => new Date(s.d + res.off * 60000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" })), { ylabel: "Share of anchor DL traffic carried on NR · %", ymin: 0, h: 260 }); }
  function sideSvg(res) {
    const a = TK.uniq(res.aFix.map((x) => x.cell)).map((c) => ({ c, n: TK.sum(res.aFix.filter((x) => x.cell === c).map((x) => x.n)), st: res.aFix.find((x) => x.cell === c).step }));
    const n = TK.uniq(res.nFix.map((x) => x.cell)).map((c) => ({ c, n: TK.sum(res.nFix.filter((x) => x.cell === c).map((x) => x.n)), st: res.nFix.find((x) => x.cell === c).step }));
    const items = a.sort((x, y) => y.n - x.n).slice(0, 6).map((x) => ({ label: `Anchor ${x.c}`, sub: STEP[x.st] ? STEP[x.st].t : "", value: x.n, text: TK.fmt(x.n), tag: "ANCHOR SIDE", tagColor: "var(--amber)", color: STEP[x.st] ? STEP[x.st].c : "var(--amber)" })).concat(n.sort((x, y) => y.n - x.n).slice(0, 6).map((x) => ({ label: `NR cell ${x.c}`, sub: x.st === "drop" ? "NR leg drops" : STEP[x.st].t, value: x.n, text: TK.fmt(x.n), tag: "NR SIDE", tagColor: "var(--red)", color: x.st === "drop" ? "var(--blue)" : STEP[x.st].c })));
    return TK.viz.bars(items, { lw: 230, vw: 70, tagw: 120 });
  }
  function render(res, el) {
    const top = Object.keys(res.tot).sort((a, b) => res.tot[b] - res.tot[a])[0];
    el.append(TK.ui.tiles([
      { k: "Failed additions", v: TK.fmt(res.all), d: `last ${res.win} days · ${pc(res.all / Math.max(1, res.funnel.endc))} of EN-DC phones`, state: "warn" },
      { k: "First cause", v: top ? STEP[top].t : "–", d: top ? `${pc(res.tot[top] / res.all)} of failures · ${STEP[top].side} side` : "", state: "bad" },
      { k: "Fix lists", v: `${TK.uniq(res.aFix.map((x) => x.cell)).length} + ${TK.uniq(res.nFix.map((x) => x.cell)).length}`, d: "anchors for the LTE team + NR cells for the 5G team", state: "info" },
      { k: "Traffic on NR", v: res.share.length ? `${TK.fmt(res.share[res.share.length - 1].v, 0)} %` : "–", d: "of anchor DL traffic, last day", state: "info" },
    ]));
    const sp = splitSvg(res); el.appendChild(cardT(`Failed 5G additions · last ${res.win} days`, sp, { svg: sp, png: "Failed_Additions_by_Cause", src: "each failure counted at its step, on its own side", note: `Anchor side: ${STEP.noB1.t}, ${STEP.noX2.t}. NR side: ${STEP.rej.t}, ${STEP.ra.t}.${res.tot.oth && res.tot.oth / res.all < 0.005 ? ` Other causes: ${TK.fmt(res.tot.oth)} failure(s).` : ""}` }));
    const fs = funnelSvg(res); el.appendChild(cardT("From EN-DC phone to NR leg kept", fs, { svg: fs, png: "EN-DC_Funnel", src: "B1 report, addition over X2, admission, random access, leg kept" }));
    const ss = sideSvg(res); el.appendChild(cardT("Cells to fix, by side", ss, { svg: ss, png: "Cells_by_Side", src: `cells where a step loses ${res.minShare} % or more` }));
    const sh = shareSvg(res); if (sh) el.appendChild(cardT("Traffic that actually lands on NR", sh, { svg: sh, png: "NR_Traffic_Share", src: "NR leg volume over anchor DL volume, per day" }));
    const fl = res.gaps.map((g) => ({ t: `Not exported: ${g}`, x: "add this counter group to the anchor export; that step is shown as not measured", tone: "red" }));
    if (fl.length) el.appendChild(TK.ui.findings(fl));
    el.appendChild(cardT("Anchor side · for the LTE team", TK.ui.table(["Anchor", "Step", "Lost", "Why", "Fix"], res.aFix.map((x) => [x.cell, STEP[x.step].t, TK.fmt(x.n), x.why, STEP[x.step].fix]))));
    el.appendChild(cardT("NR side · for the 5G team", TK.ui.table(["NR cell", "Step", "Lost", "Why", "Fix"], res.nFix.map((x) => [x.cell, x.step === "drop" ? "NR leg drops" : STEP[x.step].t, TK.fmt(x.n), x.why, x.step === "drop" ? "NR coverage at the leg's edge and the release causes in your vendor's documentation for that release" : STEP[x.step].fix]))));
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-04", name: "5G NSA Analyser", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Follows each 5G phone on an LTE cell through the steps that should give it 5G, and counts where it is lost. The cells to fix come out as two lists, one for the LTE team and one for the 5G team.",
    intro: "Load the performance counters of the LTE cells that act as anchors, those of the 5G cells, and the lists of relations and X2 links. A phone must report the 5G cell, be accepted by the 5G node and get through random access before it carries traffic there.",
    inputs: [
      { id: "anchor", name: "Anchor PM", get: "LTE OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV, every hour: 5G-capable phones, B1 reports, 5G additions tried, done and failed by cause, traffic on LTE and on 5G", accept: ".xml,.csv,.xlsx,.zip,.gz,.txt" },
      { id: "nr", name: "NR cell PM", get: "NR OSS PM export", fmt: "The same hours: addition requests and rejections, random access, releases, traffic", accept: ".xml,.csv,.xlsx,.zip,.gz,.txt", optional: true },
      { id: "cfg", name: "Relations and X2 links", get: "OSS bulk CM export", fmt: "CSV or Excel, two tables: anchor cell with NR cell, and eNB with gNB for the X2 links. Add eNB and gNB columns to the first when cell names do not start with the node number.", accept: ".csv,.xlsx,.zip,.txt", optional: true },
      { id: "win", name: "Window", get: "Your reporting cycle", fmt: "The last days in the files that are counted.", field: { type: "number", value: 7, unit: "days", step: 1, min: 1, sample: true } },
      { id: "share", name: "Loss that lists a cell", get: "Your optimisation policy", fmt: "A cell is listed when one step loses this share of its attempts. For dropped 5G legs, half of it is enough.", field: { type: "number", value: 10, unit: "%", step: 1, min: 1, sample: true } },
    ],
    steps: ["Integrity check", "Anchor and NR joined", "Time to UTC", "Causes decoded", "Step per failure", "Side assigned"],
    miss: "When a counter group is not in the export, the page names the group to add and that step stays uncounted. Without the 5G cell file, the losses are counted on the LTE side only.",
    sample, run: runTidy, render: renderTidy,
    who: "For LTE and 5G optimisation teams in networks where 5G is added to an LTE anchor.",
    limits: ["It covers 5G that is anchored on LTE (option 3). Standalone 5G has other steps and other counters.", "Without eNB and gNB columns, a cell is matched to its node by number: cell 1011 belongs to node 101.", "Counters are recognised by their names. Read the steps under How it works to see how many were found.", "It counts events, not people: one phone that tries ten times is ten attempts."],
    sources: [["3GPP TS 37.340", "https://www.3gpp.org/dynareport/37340.htm", "how a 5G node is added to an LTE connection, step by step"], ["3GPP TS 36.331", "https://www.3gpp.org/dynareport/36331.htm", "the B1 measurement report"]],
    facts: (r) => { const t = r.tot, k = Object.keys(t).sort((a, b) => t[b] - t[a])[0], u = (xs) => TK.uniq(xs.map((x) => x.cell)).sort().join(", "); return { phones: r.funnel.endc, failed: r.all, first_cause: STEP[k].t, first_cause_count: t[k], no_x2: t.noX2, rejected: t.rej, random_access: t.ra, anchors_to_fix: u(r.aFix), nr_cells_to_fix: u(r.nFix), on_nr: r.funnel.succ, kept: r.funnel.kept, nr_traffic_share_pct: r.share.length ? r.share[r.share.length - 1].v : 0 }; },
    verdict: (r) => {
      const f = r.funnel; if (!(f.endc > 0)) return "No 5G-capable phone was counted on the anchors in this window."; const ks = Object.keys(r.tot).filter((k) => r.tot[k]).sort((a, b) => r.tot[b] - r.tot[a]), a = TK.uniq(r.aFix.map((x) => x.cell)).length, n = TK.uniq(r.nFix.map((x) => x.cell)).length, word = { noB1: "the phone never reports a 5G cell", noX2: "there is no X2 link to the 5G node", rej: "the 5G node refuses", ra: "random access on the 5G cell fails", oth: "another cause" };
      const head = `<b>${pc(f.succ / f.endc)}</b> of the attempts by 5G phones in the last ${r.win} days got a 5G leg.`; if (!ks.length) return `${head} No failure was counted.`;
      return `${head} The largest loss, ${pc(r.tot[ks[0]] / r.all)} of ${TK.fmt(r.all)}, is that <b>${word[ks[0]]}</b>${ks[1] ? `; next, ${word[ks[1]]} (${pc(r.tot[ks[1]] / r.all)})` : ""}. ${a || n ? `There ${a + n === 1 ? "is" : "are"} ${a || "no"} LTE cell${a === 1 ? "" : "s"} and ${n || "no"} 5G cell${n === 1 ? "" : "s"} to fix.` : `No cell loses ${r.minShare} % or more at one step.`}`;
    },
    deliver: [
      { name: "Anchor_Side_Fixes", fmt: ["xlsx"], desc: "LTE cells with the step that loses phones, how many, why and what to check.", make: async (res) => xlsxT([{ name: "Anchor side", headers: ["Anchor", "Step", "Lost", "Share of its attempts", "Why", "Fix"], rows: res.aFix.map((x) => [x.cell, STEP[x.step].t, x.n, Math.round(x.share * 1000) / 10, x.why, STEP[x.step].fix]) }, { name: "All anchors", headers: ["Anchor", "NR relations", "EN-DC phones", "B1 configured", "B1 reports", "Additions", "Successes", "No B1", "No X2", "Rejected", "NR random access", "Other"], rows: res.anchors.map((a) => [a.cell, a.nrs.join(" "), a.endc, a.cfg, a.rep, a.att, a.succ, a.f.noB1, a.f.noX2, a.f.rej, a.f.ra, a.f.oth]) }], { title: "Anchor side fixes" }) },
      { name: "NR_Side_Fixes", fmt: ["xlsx"], desc: "5G cells that refuse, fail random access or drop the 5G leg, with their counts.", make: async (res) => xlsxT([{ name: "NR side", headers: ["NR cell", "Step", "Lost", "Share", "Why", "Fix"], rows: res.nFix.map((x) => [x.cell, x.step === "drop" ? "NR leg drops" : STEP[x.step].t, x.n, Math.round(x.share * 1000) / 10, x.why, x.step === "drop" ? "NR coverage at the leg's edge and the release causes in your vendor's documentation for that release" : STEP[x.step].fix]) }, { name: "All NR cells", headers: ["NR cell", "Addition requests", "Rejected", "RA attempts", "RA successes", "Legs released", "Abnormal releases", "DL volume"], rows: res.nrc.map((n) => [n.cell, n.req, n.rej, n.raAtt, n.raSucc, n.relAll, n.relAbn, Math.round(n.vol)]) }], { title: "NR side fixes" }) },
      { name: "NR_Traffic_Share", fmt: ["png"], desc: "The share of anchor traffic carried on 5G, day by day, as a picture.", make: async (res) => ({ filename: TK.fileName("NR_Traffic_Share", "png"), data: (await pngT(shareSvg(res) || funnelSvg(res), "png", 2)).bytes }) },
    ],
    money: { terms: [{ id: "a", label: "Traffic moved onto NR (TB)" }, { id: "b", label: "LTE capacity cost freed per TB" }, { id: "c", label: "5G plan revenue" }], ops: ["×", "+"], expr: "a*b+c", result: "Value per quarter", note: "The cost of LTE capacity and the price of your plans are yours. The daily share of traffic on 5G shows how much really moved." },
    tech: [
      "When customers see the 5G icon but the traffic on the 5G layer stays low.",
      "To stop the discussion between the LTE and the 5G team: each lost phone is counted on one side only.",
      "After new 5G sites are launched, to find anchors that were never given a relation or an X2 link.",
    ],
  });
})();
