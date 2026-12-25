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
/* OP-01 KPI Dashboard */
(function () {
  const H = 3600000, DAY = 86400000;
  const A_SITES = [441, 220, 312, 109, 130, 145, 160, 175], B_SITES = [501, 512, 523, 534, 545];
  const CELLS = { 441: [4416, 4417, 4418], 220: [2206, 2207, 2208], 312: [3120, 3121, 3122], 109: [1091, 1092, 1093], 501: [5011, 5012, 5013] };
  const cellsOf = (s) => CELLS[s] || [s * 10 + 1, s * 10 + 2, s * 10 + 3];
  const CLUSTER = { 441: "North", 130: "North", 145: "North", 220: "Centre", 312: "Centre", 160: "Centre", 175: "Centre", 109: "South", 501: "South", 512: "South", 523: "East", 534: "East", 545: "East" };

  /* ---------- sample: two vendors, 8 local days of hourly PM, illustrative ---------- */
  function sample() {
    const rnd = TK.ran.rnd(41), tz = 120;
    const day0 = Date.UTC(2026, 9, 3) - tz * 60000, days = 8, last = day0 + 7 * DAY;
    const drop = { 4417: [0.7, 1.9], 2208: [0.7, 1.4], 3120: [0.7, 1.0], 1093: [0.7, 0.9], 5011: [0.6, 0.8] };
    const w = {}; const allCells = A_SITES.concat(B_SITES).flatMap(cellsOf); allCells.forEach((c, i) => (w[c] = 0.65 + ((i * 37) % 70) / 100));
    const base = {}; allCells.forEach((c) => (base[c] = drop[c] ? drop[c][0] : 0.55 + rnd() * 0.2));
    const gen = (cell, t) => {
      const hl = new Date(t + tz * 60000).getUTCHours(), today = t >= last; const busy = cell === 1302 && today ? 1.9 : 1;
      const l = TK.ran.diurnal(hl) * w[cell] * busy * (0.95 + 0.1 * rnd());
      const rrcA = Math.round(900 * l), erA = Math.round(800 * l), rel = Math.round(780 * l);
      const dr = (today && drop[cell] ? drop[cell][1] : base[cell]) * (0.85 + 0.3 * rnd()) / 100;
      return { rrcA, rrcS: Math.round(rrcA * (0.9955 - 0.003 * rnd())), erA, erS: Math.round(erA * (0.9935 - 0.003 * rnd())), rel, drp: Math.round(rel * dr * 100) / 100, vol: Math.round(4200 * l * 10) / 10 };
    };
    // vendor A: one 3GPP XML file per hour
    const xmls = [];
    for (let i = 0; i < days * 24; i++) {
      const t = day0 + i * H;
      const els = A_SITES.map((s) => { const sw = s === 160 || s === 175 ? "A-23.2" : "A-22.1"; const succ = sw === "A-23.2" ? "rrc_conn_succ_all" : "rrc_conn_succ"; return { dn: `SubNetwork=RAN,ManagedElement=${s}`, sw, counters: ["rrc_conn_att", succ, "erab_estab_att", "erab_estab_succ", "erab_rel_total", "erab_rel_abnormal", "dl_vol_mbytes"], cells: cellsOf(s).map((c) => { const g = gen(c, t); return { ldn: `SubNetwork=RAN,ManagedElement=${s},ENodeBFunction=1,EUtranCellFDD=${c}`, vals: { rrc_conn_att: g.rrcA, [succ]: g.rrcS, erab_estab_att: g.erA, erab_estab_succ: g.erS, erab_rel_total: g.rel, erab_rel_abnormal: g.drp, dl_vol_mbytes: g.vol } }; }) }; });
      xmls.push({ name: TK.ran.xmlName(t, 3600, tz, "RAN_A"), data: TK.ran.xml({ t, gran: 3600, tz, vendor: "Vendor A", elements: els }) });
    }
    // vendor B: one wide CSV, local time without a zone; site 534 misses two hours, site 545 has no bearer success counter
    const csv = ["time,cell,rrc_setup_attempts,rrc_setup_success,bearer_setup_attempts,bearer_setup_success,releases_all,drops_abnormal,dl_volume_mb"];
    const p = (n) => String(n).padStart(2, "0"); const L = (t) => { const d = new Date(t + tz * 60000); return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:00`; };
    for (let i = 0; i < days * 24; i++) {
      const t = day0 + i * H, hl = new Date(t + tz * 60000);
      for (const s of B_SITES) for (const c of cellsOf(s)) {
        if (s === 534 && hl.getUTCDate() === 10 && (hl.getUTCHours() === 3 || hl.getUTCHours() === 4)) continue;
        const g = gen(c, t); csv.push(`${L(t)},${c},${g.rrcA},${g.rrcS},${g.erA},${s === 545 ? "" : g.erS},${g.rel},${g.drp},${g.vol}`);
      }
    }
    const tree = ["cell,site,sector,cluster,vendor,technology"].concat(A_SITES.concat(B_SITES).flatMap((s) => cellsOf(s).map((c, k) => `${c},${s},${k + 1},${CLUSTER[s]},${A_SITES.includes(s) ? "Vendor A" : "Vendor B"},LTE`))).join("\n");
    const sheet = ["KPI,Vendor,Release,Formula,Unit,Better,Rank", "Drop rate,Vendor A,,100*erab_rel_abnormal/erab_rel_total,%,lower,yes", "Drop rate,Vendor B,,100*drops_abnormal/releases_all,%,lower,yes", "RRC setup success,Vendor A,A-22.1,100*rrc_conn_succ/rrc_conn_att,%,higher,", "RRC setup success,Vendor A,A-23.2,100*rrc_conn_succ_all/rrc_conn_att,%,higher,", "RRC setup success,Vendor B,,100*rrc_setup_success/rrc_setup_attempts,%,higher,", "E-RAB setup success,Vendor A,,100*erab_estab_succ/erab_estab_att,%,higher,", "E-RAB setup success,Vendor B,,100*bearer_setup_success/bearer_setup_attempts,%,higher,", "DL volume,Vendor A,,dl_vol_mbytes/1024,GB,higher,", "DL volume,Vendor B,,dl_volume_mb/1024,GB,higher,"].join("\n");
    return { pm: [{ name: "vendorA_pm_hourly_2026-10-03_10.zip", data: TK.zip.write(xmls) }, { name: "vendorB_pm_hourly_2026-10-03_10.csv", data: csv.join("\n") }], kpi: [{ name: "kpi_formula_sheet.csv", data: sheet }], tree: [{ name: "cell_site_cluster.csv", data: tree }] };
  }

  /* ---------- analysis ---------- */
  const fmtV = (v, u) => (Number.isFinite(v) ? TK.fmt(v, u === "%" ? 2 : Math.abs(v) >= 100 ? 0 : 1) + (u ? (u === "%" ? " %" : " " + u) : "") : "incomplete");
  const fmtD = (d, u) => (Number.isFinite(d) ? `${d > 0 ? "+" : d < 0 ? "−" : "±"}${TK.fmt(Math.abs(d), u === "%" ? 2 : 1)}${u === "%" ? " pt" : u ? " " + u : ""}` : "–");

  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const minT = o.minT >= 0 ? o.minT : 500, top = o.top > 0 ? Math.round(o.top) : 20, thr = o.thr > 0 ? o.thr : 0.1;
    if (!(F.pm || []).length) ctx.fail("Daily PM files are needed: every KPI is computed from your counters.", [{ what: "Daily PM files", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME): 3GPP XML or CSV, 15-min or hourly, the last day plus the seven before." }]);
    if (!(F.kpi || []).length) ctx.fail("Your KPI formula sheet is needed: KPIs are computed only on your own formulas.", [{ what: "KPI formula sheet", how: "Spreadsheet or CSV with KPI, formula on your counter names, unit and better (higher or lower); a vendor or release column for per-release variants." }]);
    ctx.step(0, "run");
    const pmFiles = await TK.ran.expand(ctx, F.pm);
    const ds = await TK.ran.loadPm(ctx, pmFiles);
    if (!ds.rows.length) ctx.fail("No PM values could be read from the files.", [{ what: "PM in 3GPP XML or CSV", how: "A time column, a cell column and one column per counter; or 3GPP TS 32.435 XML." }]);
    ds.perFile.length > 12 ? ctx.log(`${ds.perFile.length} PM files: ${ds.perFile.filter((p) => /XML/.test(p.format)).length} XML, ${ds.perFile.filter((p) => !/XML/.test(p.format)).length} table`) : ds.perFile.forEach((p) => ctx.log(`${p.name}: ${p.format}, ${p.rows} values`));
    ctx.step(0, "ok", `${pmFiles.length} file(s), ${TK.fmt(ds.rows.length)} values, ${ds.cells.size} cells${ds.dup ? `, ${ds.dup} duplicates dropped` : ""}`);
    ctx.step(1, ds.gaps.total ? "warn" : "ok", ds.gaps.total ? `${ds.gaps.total} interval(s) missing on ${TK.uniq(ds.gaps.list.map((g) => g.obj)).length} cell(s): KPIs use complete intervals only` : "no missing interval");
    const off = TK.ran.zone(); ctx.step(2, "ok", `days counted in ${TK.fmtOffset(off)}, the zone in your files`);
    // formulas
    const sheet = []; for (const f of F.kpi) sheet.push(...TK.ran.sheet(await f.table()));
    const errs = sheet.filter((s) => s.error); errs.forEach((e) => ctx.log(`formula sheet row ${e.row} (${e.kpi}): ${e.error}`, "e"));
    const kpis = Array.from(TK.groupBy(sheet.filter((s) => !s.error), (s) => s.kpi)).map(([name, vs]) => ({ name, variants: vs, unit: vs[0].unit, better: vs[0].better, rank: vs.some((v) => v.rank), ratio: vs.every((v) => !!v.parts), target: vs[0].target }));
    if (!kpis.length) ctx.fail("No usable formula in the sheet.", [{ what: "KPI formula sheet", how: "One row per KPI (and per vendor or release where they differ), with the formula on your counter names." }]);
    const tree = await TK.ran.hierarchy(F.tree || []);
    const meta = (obj) => { const c = ds.cells.get(obj) || {}, h = tree.get(obj) || {}; return { vendor: c.vendor || h.vendor || "", release: c.release || h.release || "" }; };
    const dayOf = (t) => TK.ran.day(t, off);
    const R = TK.ran.compute(ds.rows, kpis, meta, dayOf);
    const days = TK.uniq(ds.rows.map((r) => dayOf(r.t))).sort((a, b) => a - b);
    const today = days[days.length - 1], prev = days.slice(-8, -1);
    // incomplete KPIs per cell (a counter missing in that cell's files), and variants used
    const incomplete = []; const used = new Map();
    for (const [obj, ks] of R) for (const k of kpis) { const e = ks[k.name]; if (!e) continue; used.set(`${k.name}|${e.var.vendor}|${e.var.release}`, (used.get(`${k.name}|${e.var.vendor}|${e.var.release}`) || 0) + 1); if (!e.complete) incomplete.push({ cell: obj, kpi: k.name, missing: e.missing.join(", "), variant: `${e.var.vendor || "any vendor"}${e.var.release ? " " + e.var.release : ""}` }); }
    ctx.step(3, incomplete.length ? "warn" : "ok", `${kpis.length} KPI(s), ${used.size} formula variant(s) in use${incomplete.length ? ` · ${TK.uniq(incomplete.map((x) => x.cell)).length} cell(s) with an incomplete KPI, shown as incomplete, never zero` : ""}`);
    // per cell: today and last week (ratio of sums over the 7 days before)
    const cells = Array.from(R.keys()).map((obj) => {
      const h = tree.get(obj) || {}; const m = meta(obj);
      const k = {}; for (const kp of kpis) { const e = R.get(obj)[kp.name]; if (!e) continue; const t0 = e.b.get(today) || { n: 0, d: 0, v: 0, iv: 0 }; const pw = TK.ran.agg(prev.map((d) => e.b.get(d))); const pwDays = prev.filter((d) => (e.b.get(d) || {}).iv).length; const tv = e.complete ? TK.ran.val(t0, e.var) : NaN, bv = e.complete ? (e.var.parts ? TK.ran.val(pw, e.var) : pwDays ? pw.v / pwDays : NaN) : NaN; const sign = kp.better === "lower" ? -1 : 1; k[kp.name] = { today: tv, base: bv, delta: tv - bv, worse: sign * (bv - tv), trafT: t0.d, trafB: pwDays ? pw.d / pwDays : NaN, numT: t0.n, numB: pwDays ? pw.n / pwDays : NaN, iv: t0.iv, skip: t0.skip, complete: e.complete, var: e.var, series: days.map((d) => ({ t: d, v: e.complete ? TK.ran.val(e.b.get(d) || { n: 0, d: 0, v: 0, iv: 0 }, e.var) : NaN })) }; }
      return { cell: obj, site: h.site || "", sector: h.sector || "", cluster: h.cluster || "unassigned", vendor: m.vendor || "–", release: m.release || "", k };
    });
    const rankK = kpis.find((x) => x.rank) || kpis.find((x) => x.ratio && x.better === "lower") || kpis.find((x) => x.ratio) || kpis[0];
    const elig = cells.filter((c) => c.k[rankK.name] && Number.isFinite(c.k[rankK.name].worse) && (c.k[rankK.name].trafT >= minT || !rankK.ratio));
    const ranked = elig.slice().sort((a, b) => b.k[rankK.name].worse - a.k[rankK.name].worse);
    const worst = ranked.filter((c) => c.k[rankK.name].worse >= thr).slice(0, top);
    const lowTraffic = cells.filter((c) => c.k[rankK.name] && rankK.ratio && c.k[rankK.name].trafT < minT).length;
    // why each worst cell moved: the numerator against the traffic
    worst.forEach((c) => { const x = c.k[rankK.name]; const tr = x.trafB > 0 ? x.trafT / x.trafB - 1 : NaN, nu = x.numB > 0 ? x.numT / x.numB - 1 : NaN; const pc = (x) => (Math.abs(x) < 0.005 ? "0 %" : `${x > 0 ? "+" : "−"}${TK.fmt(Math.abs(x * 100), 0)} %`); c.reason = Number.isFinite(tr) && Number.isFinite(nu) ? `${rankK.better === "lower" ? "events" : "successes"} ${pc(nu)} on traffic ${pc(tr)}` : "baseline incomplete"; });
    const busy = cells.filter((c) => { const x = c.k[rankK.name]; return x && x.trafB > 0 && x.trafT / x.trafB >= 1.5 && Math.abs(x.delta) < 0.1 * Math.max(Math.abs(x.base), 0.1); }).map((c) => ({ cell: c.cell, traffic: c.k[rankK.name].trafT / c.k[rankK.name].trafB - 1, today: c.k[rankK.name].today, base: c.k[rankK.name].base }));
    ctx.step(4, "ok", `${cells.length} cells × ${kpis.length} KPIs on your formulas`);
    // sites and clusters: ratio of sums of the cells' numerators and denominators
    const level = (key) => Array.from(TK.groupBy(cells, key)).map(([name, cs]) => {
      const k = {}; for (const kp of kpis) { const es = cs.map((c) => R.get(c.cell)[kp.name]).filter((e) => e && e.complete); if (!es.length) continue; const v0 = es[0].var; const tA = TK.ran.agg(es.map((e) => e.b.get(today))), pA = TK.ran.agg(prev.flatMap((d) => es.map((e) => e.b.get(d)))); const tv = TK.ran.val(tA, v0), bv = v0.parts ? TK.ran.val(pA, v0) : pA.v / Math.max(1, prev.length); const sign = kp.better === "lower" ? -1 : 1; k[kp.name] = { today: tv, base: bv, delta: tv - bv, worse: sign * (bv - tv), series: days.map((d) => TK.ran.val(TK.ran.agg(es.map((e) => e.b.get(d))), v0)), cells: es.length, of: cs.length }; }
      return { name, cells: cs.length, k };
    }).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    const clusters = level((c) => c.cluster), sites = level((c) => c.site || c.cell);
    ctx.step(5, "ok", worst.length ? `worst on ${rankK.name}: ${worst.slice(0, 2).map((c) => `${c.cell} ${fmtD(c.k[rankK.name].delta, rankK.unit)}`).join(", ")}` : `no cell worse than last week on ${rankK.name}`);
    // hourly detail for the top cell: today against the same hours of the 7 days before (median)
    let detail = null;
    if (worst[0]) {
      const e = R.get(worst[0].cell)[rankK.name]; const hr = TK.ran.compute(ds.rows.filter((r) => r.obj === worst[0].cell), [rankK], meta, (t) => t).get(worst[0].cell)[rankK.name];
      const hours = Array.from(hr.b.keys()).filter((t) => dayOf(t) === today).sort((a, b) => a - b);
      detail = { cell: worst[0].cell, hours: hours.map((t) => ({ t, v: TK.ran.val(hr.b.get(t), e.var), b: TK.median(TK.range(7).map((k) => hr.b.get(t - (k + 1) * DAY)).filter(Boolean).map((a) => TK.ran.val(a, e.var))) })) };
    }
    return { kpis, rankK, cells, worst, ranked, clusters, sites, today, days, prev, off, gaps: ds.gaps, incomplete, busy, lowTraffic, used: Array.from(used.entries()), minT, top, thr, detail, files: ds.perFile.length };
  }

  /* ---------- visuals ---------- */
  const dLabel = (t, off) => new Date(t + off * 60000).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  function rankSvg(res) {
    const k = res.rankK; const its = res.worst.slice(0, 10);
    return TK.viz.bars(its.map((c, i) => ({ label: `Cell ${c.cell}`, sub: `${c.site ? "Site " + c.site : ""}${c.sector ? " · sector " + c.sector : ""}${c.cluster ? " · " + c.cluster : ""}`, value: c.k[k.name].worse, text: fmtD(c.k[k.name].delta, k.unit), tag: fmtV(c.k[k.name].today, k.unit), tagColor: i < 2 ? "var(--red)" : "var(--navy)", color: i < 2 ? "var(--red)" : "var(--amber)", focus: i === 0 })), { lw: 230, vw: 80 });
  }
  function heatSvg(res) {
    const ks = res.kpis; const rows = res.clusters.map((c) => `${c.name} · ${c.cells} cells`);
    const vals = res.clusters.map((c) => ks.map((k) => { const x = c.k[k.name]; if (!x || !Number.isFinite(x.worse)) return NaN; const rel = Math.abs(x.base) > 0 ? x.worse / Math.abs(x.base) : 0; return TK.clamp(rel * 4, 0, 1); }));
    const txt = res.clusters.map((c) => ks.map((k) => { const x = c.k[k.name]; return x ? `${fmtV(x.today, k.unit)}` : "–"; }));
    return TK.viz.heat(rows, ks.map((k) => k.name), vals, txt, { lw: 170 });
  }
  function trendSvg(res) {
    const k = res.rankK; const xl = res.days.map((d) => dLabel(d, res.off));
    return TK.viz.line(res.clusters.filter((c) => c.k[k.name]).map((c, i) => ({ name: c.name, values: c.k[k.name].series, color: TK.viz.PAL[i % TK.viz.PAL.length] })), xl, { ylabel: `${k.name}${k.unit ? " · " + k.unit : ""}, per cluster per day`, h: 280 });
  }
  function detailSvg(res) {
    const d = res.detail; if (!d || !d.hours.length) return ""; const k = res.rankK;
    return TK.viz.line([{ name: `Cell ${d.cell} · ${dLabel(res.today, res.off)}`, values: d.hours.map((h) => h.v), color: "var(--red)" }, { name: "same hour, median of the 7 days before", values: d.hours.map((h) => h.b), color: "var(--teal)", dash: true }], d.hours.map((h) => TK.fmtTime(h.t + res.off * 60000, { timeOnly: true })), { ylabel: `${k.name} · cell ${d.cell}${k.unit ? " · " + k.unit : ""}`, h: 260 });
  }

  function render(res, el) {
    const k = res.rankK, w0 = res.worst[0];
    el.append(TK.ui.tiles([
      { k: "Start here", v: w0 ? `Cell ${w0.cell}` : "No cell", d: w0 ? `${k.name} ${fmtV(w0.k[k.name].today, k.unit)}, ${fmtD(w0.k[k.name].delta, k.unit)} vs last week` : "worse than last week", state: w0 ? "bad" : "good" },
      { k: "Worse than last week", v: String(res.worst.length), d: `by ${res.thr}${k.unit === "%" ? " pt" : k.unit ? " " + k.unit : ""} or more on ${k.name} · ${res.ranked.length} ranked`, state: res.worst.length ? "warn" : "good" },
      { k: "Network today", v: fmtV(netVal(res), k.unit), d: `${k.name} · last week ${fmtV(netVal(res, true), k.unit)}`, state: "info" },
      { k: "Data quality", v: `${res.gaps.total}`, d: `intervals missing · ${TK.uniq(res.incomplete.map((x) => x.cell)).length} cell(s) with an incomplete KPI`, state: res.gaps.total || res.incomplete.length ? "warn" : "good" },
    ]));
    const rs = rankSvg(res); if (res.worst.length) el.appendChild(cardT(`Worst cells · ${k.name} vs last week`, rs, { svg: rs, png: "Worst_Cells", src: `${dLabel(res.today, res.off)} against the 7 days before · ${res.minT}+ attempts`, note: res.worst.length >= 2 ? `Start with cell ${res.worst[0].cell} (${res.worst[0].reason}) and cell ${res.worst[1].cell} (${res.worst[1].reason}).` : "" }));
    const ds = detailSvg(res); if (ds) el.appendChild(cardT(`Cell ${res.detail.cell}, hour by hour`, ds, { svg: ds, png: "Worst_Cell_Hourly", src: `local time ${TK.fmtOffset(res.off)}` }));
    const hs = heatSvg(res); el.appendChild(cardT("Clusters today, on your formulas", hs, { svg: hs, png: "Cluster_KPIs", src: "colour: change against last week, red worse" }));
    const ts = trendSvg(res); el.appendChild(cardT(`Cluster trends · ${k.name}`, ts, { svg: ts, png: "Cluster_Trends", src: "ratio of sums over each cluster's cells" }));
    el.appendChild(cardT("Worst-cell list", TK.ui.table(["#", "Cell", "Site", "Cluster", "Vendor", "Today", "Last week", "Change", "Traffic today", "Why"], res.worst.map((c, i) => [i + 1, c.cell, c.site, c.cluster, `${c.vendor}${c.release ? " " + c.release : ""}`, fmtV(c.k[k.name].today, k.unit), fmtV(c.k[k.name].base, k.unit), fmtD(c.k[k.name].delta, k.unit), Math.round(c.k[k.name].trafT), c.reason])), { note: res.busy.length ? `Busy, not broken: ${res.busy.map((b) => `cell ${b.cell} carried ${TK.fmt(b.traffic * 100, 0)} % more traffic at an unchanged ${k.name.toLowerCase()} (${fmtV(b.today, k.unit)})`).join("; ")}. Not in the list.` : "" }));
    const fl = [];
    Array.from(TK.groupBy(res.gaps.list, (g) => `${g.from}|${g.to}|${g.missing}`)).slice(0, 6).forEach(([, gs]) => fl.push({ t: `${gs.length > 1 ? `Cells ${gs.map((g) => g.obj).join(", ")}` : `Cell ${gs[0].obj}`}: ${gs[0].missing} interval(s) missing`, x: `${TK.fmtTime(gs[0].from)} to ${TK.fmtTime(gs[0].to, { timeOnly: true })} · KPIs use complete intervals only, nothing is filled in`, tone: "amber" }));
    TK.uniq(res.incomplete.map((x) => x.kpi + "|" + x.missing)).forEach((key) => { const xs = res.incomplete.filter((x) => x.kpi + "|" + x.missing === key); fl.push({ t: `${xs[0].kpi} incomplete on ${xs.length} cell(s): ${xs.map((x) => x.cell).slice(0, 6).join(", ")}`, x: `counter ${xs[0].missing} is not in their files (${xs[0].variant} formula) · shown as incomplete, never as zero`, tone: "red" }); });
    if (fl.length) el.appendChild(TK.ui.findings(fl));
  }
  function netVal(res, base) { const k = res.rankK; const es = res.cells.map((c) => c.k[k.name]).filter((x) => x && x.complete); if (!k.ratio) return TK.sum(es.map((x) => (base ? x.base : x.today))); const n = TK.sum(es.map((x) => (base ? x.numB : x.numT))), d = TK.sum(es.map((x) => (base ? x.trafB : x.trafT))); const v0 = es.length ? es[0].var : null; return v0 && v0.parts && d > 0 ? (v0.parts.k * n) / d : NaN; }

  /* ---------- deliverables ---------- */
  function dashboardHtml(res) {
    const k = res.rankK, esc = TK.esc;
    const data = { kpis: res.kpis.map((x) => ({ name: x.name, unit: x.unit, better: x.better })), rank: k.name, day: dLabel(res.today, res.off), cells: res.cells.map((c) => ({ c: c.cell, s: c.site, cl: c.cluster, v: c.vendor, k: Object.fromEntries(res.kpis.map((x) => { const e = c.k[x.name]; return [x.name, e ? [e.today, e.base, Math.round(e.trafT)] : null]; })), sp: c.k[k.name] ? c.k[k.name].series.map((p) => p.v) : [] })) };
    const svgs = [heatSvg(res), trendSvg(res), rankSvg(res)].map((s) => TK.resolveSvg(s));
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>KPI Dashboard · ${esc(dLabel(res.today, res.off))}</title>
<style>:root{--ink:#1A1F26;--muted:#5B6573;--line:#D9DDE3;--bg:#F6F4EF;--surface:#fff;--teal:#078691;--red:#C8322C;--amber:#B0890A;--navy:#002D42}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:14px/1.45 "IBM Plex Sans",system-ui,Arial,sans-serif}header{background:var(--navy);color:#fff;padding:18px 20px}header h1{margin:0;font-size:22px}header p{margin:4px 0 0;color:#C9D5E3}
main{max-width:1180px;margin:0 auto;padding:16px}.card{background:var(--surface);border:1px solid var(--line);border-radius:14px;padding:14px;margin-bottom:14px}.card h2{margin:0 0 8px;font-size:16px}svg{max-width:100%;height:auto}
.ctl{display:flex;gap:8px;flex-wrap:wrap;margin:6px 0 10px}input,select{padding:7px 9px;border:1px solid var(--line);border-radius:8px;font:inherit}
.tbl{overflow:auto;max-height:560px;border:1px solid var(--line);border-radius:10px}table{border-collapse:collapse;width:100%;font-size:13px}th,td{padding:6px 8px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}th{position:sticky;top:0;background:#ECEEF1;cursor:pointer;text-align:right}td:nth-child(-n+4),th:nth-child(-n+4){text-align:left}.w{color:var(--red);font-weight:700}.b{color:#0B7F4B}.i{color:var(--muted)}footer{color:var(--muted);font-size:12px;padding:8px 16px 24px;text-align:center}</style></head>
<body><header><h1>KPI Dashboard · ${esc(dLabel(res.today, res.off))}</h1><p>${res.cells.length} cells · ${res.kpis.length} KPIs on your formulas · ranked on ${esc(k.name)} against the 7 days before · local time ${esc(TK.fmtOffset(res.off))}</p></header>
<main><div class="card"><h2>Worst cells · ${esc(k.name)}</h2>${svgs[2]}</div><div class="card"><h2>Clusters today</h2>${svgs[0]}</div><div class="card"><h2>Cluster trends · ${esc(k.name)}</h2>${svgs[1]}</div>
<div class="card"><h2>Every cell</h2><div class="ctl"><input id="q" placeholder="Find a cell, site or cluster" aria-label="Filter"><select id="kp" aria-label="KPI"></select><label><input type="checkbox" id="ww"> worse than last week only</label></div><div class="tbl"><table><thead><tr id="hd"></tr></thead><tbody id="bd"></tbody></table></div></div></main>
<footer>Made with SAANO KPI Dashboard · computed on your own counters and formulas · incomplete KPIs are shown as incomplete, never as zero</footer>
<script>const D=${JSON.stringify(data).replace(/</g, "\\u003c")};
const kp=document.getElementById('kp'),q=document.getElementById('q'),ww=document.getElementById('ww'),hd=document.getElementById('hd'),bd=document.getElementById('bd');let sortI=6,asc=false;
D.kpis.forEach(k=>{const o=document.createElement('option');o.value=k.name;o.textContent=k.name;if(k.name===D.rank)o.selected=true;kp.appendChild(o)});
const f=(v,u)=>v==null||!isFinite(v)?'incomplete':(u==='%'?v.toFixed(2)+' %':(Math.abs(v)>=100?Math.round(v):v.toFixed(1))+(u?' '+u:''));
function spark(a){const v=a.filter(isFinite);if(v.length<2)return'';const lo=Math.min(...v),hi=Math.max(...v),r=hi-lo||1;return'<svg width="90" height="22" viewBox="0 0 90 22"><polyline fill="none" stroke="#078691" stroke-width="2" points="'+a.map((x,i)=>isFinite(x)?(i*90/(a.length-1)).toFixed(1)+','+(20-18*(x-lo)/r).toFixed(1):'').filter(Boolean).join(' ')+'"/></svg>'}
function draw(){const k=D.kpis.find(x=>x.name===kp.value),u=k.unit,s=k.better==='lower'?-1:1,t=q.value.trim().toLowerCase();
hd.innerHTML=['Cell','Site','Cluster','Vendor','Today','Last week','Change','Traffic',kp.value===D.rank?'7 days':''].map((h,i)=>'<th data-i="'+i+'">'+h+(sortI===i?(asc?' ▲':' ▼'):'')+'</th>').join('');
let rows=D.cells.map(c=>{const e=c.k[k.name]||[NaN,NaN,0];return{c,e,d:e[0]-e[1],w:s*(e[1]-e[0])}}).filter(r=>!t||(r.c.c+' '+r.c.s+' '+r.c.cl).toLowerCase().includes(t)).filter(r=>!ww.checked||r.w>0);
const key=[r=>r.c.c,r=>r.c.s,r=>r.c.cl,r=>r.c.v,r=>r.e[0],r=>r.e[1],r=>r.w,r=>r.e[2]][sortI]||(r=>r.w);rows.sort((a,b)=>{const x=key(a),y=key(b);const c=typeof x==='number'&&typeof y==='number'?(isFinite(x)?x:-1e9)-(isFinite(y)?y:-1e9):String(x).localeCompare(String(y),undefined,{numeric:true});return asc?c:-c});
bd.innerHTML=rows.map(r=>'<tr><td>'+r.c.c+'</td><td>'+r.c.s+'</td><td>'+r.c.cl+'</td><td>'+r.c.v+'</td><td>'+f(r.e[0],u)+'</td><td>'+f(r.e[1],u)+'</td><td class="'+(r.w>0?'w':r.w<0?'b':'i')+'">'+(isFinite(r.d)?(r.d>0?'+':r.d<0?'−':'±')+Math.abs(r.d).toFixed(u==='%'?2:1)+(u==='%'?' pt':''):'–')+'</td><td>'+(r.e[2]||0)+'</td><td>'+(k.name===D.rank?spark(r.c.sp):'')+'</td></tr>').join('')}
hd.addEventListener('click',e=>{const th=e.target.closest('th');if(!th)return;const i=+th.dataset.i;asc=sortI===i?!asc:false;sortI=i;draw()});[kp,q,ww].forEach(x=>x.addEventListener('input',draw));draw();<\/script></body></html>`;
  }
  function summaryDoc(res) {
    const k = res.rankK;
    return { title: `Cluster summary · ${dLabel(res.today, res.off)}`, subtitle: `${res.cells.length} cells · ${res.kpis.length} KPIs on your formulas · against the 7 days before`, meta: TK.reportMeta(TK.S.ctx), blocks: [
      { table: { headers: ["Cluster", "Cells"].concat(res.kpis.map((x) => `${x.name}${x.unit ? " (" + x.unit + ")" : ""}`)), rows: res.clusters.map((c) => [c.name, c.cells].concat(res.kpis.map((x) => { const e = c.k[x.name]; return e ? `${Number.isFinite(e.today) ? TK.fmt(e.today, x.unit === "%" ? 2 : Math.abs(e.today) >= 100 ? 0 : 1) : "incomplete"} (${fmtD(e.delta, x.unit)})` : "–"; }))) } },
      { svg: trendSvg(res), caption: `${k.name} per cluster per day` },
      { h: `Start with these cells · ${k.name}`, level: 2 }, { table: { headers: ["Cell", "Site", "Cluster", "Today", "Last week", "Why"], rows: res.worst.slice(0, 5).map((c) => [c.cell, c.site, c.cluster, fmtV(c.k[k.name].today, k.unit), fmtV(c.k[k.name].base, k.unit), c.reason]) } },
      res.gaps.total || res.incomplete.length ? { p: `Data quality: ${res.gaps.total} missing interval(s); ${TK.uniq(res.incomplete.map((x) => x.cell)).length} cell(s) with an incomplete KPI (shown as incomplete, never zero).` } : { p: "Data quality: every interval and counter present." },
    ] };
  }


  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-01", name: "KPI Dashboard", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Works out your KPIs for every cell, site and cluster with your own formulas, then ranks today's cells against their own last seven days. The cell at the top of the list is the one that got worse the most.",
    intro: "Load the PM files for the last day and the week before it, your formula sheet, and the list that places each cell in a site and a cluster. Two vendors or two releases can sit side by side, each with its own formula.",
    inputs: [
      { id: "pm", name: "Daily PM files", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV, every 15 minutes or every hour. A zip is accepted.", accept: ".xml,.csv,.xlsx,.zip,.gz,.txt" },
      { id: "kpi", name: "KPI formula sheet", get: "Your performance team", fmt: "CSV or Excel: KPI, vendor, release, formula on your counter names, unit, better, rank", accept: ".csv,.xlsx,.txt" },
      { id: "tree", name: "Cell, site and cluster hierarchy", get: "Inventory or planning export", fmt: "CSV: cell, site, sector, cluster, vendor", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "minT", name: "Minimum traffic", get: "Your ranking policy", fmt: "A cell with fewer attempts today is not ranked.", field: { type: "number", value: 500, unit: "attempts", step: 50, min: 0, sample: true } },
      { id: "thr", name: "Change that counts", get: "Your ranking policy", fmt: "How much worse than last week a cell must be to enter the list.", field: { type: "number", value: 0.1, unit: "pt", step: 0.05, min: 0.01, sample: true } },
      { id: "top", name: "List length", get: "Your morning meeting", fmt: "The most cells to show in the list.", field: { type: "number", value: 20, unit: "cells", step: 5, min: 5, sample: true } },
    ],
    steps: ["Integrity check", "Missing intervals listed", "Time to UTC", "Counters matched per release", "KPIs computed", "Ranked vs last week"],
    miss: "When a counter is not in the file, the KPI is shown as incomplete for that cell. It is never shown as zero, and the cell is left out of the cluster figure.",
    sample, run: runTidy, render: renderTidy,
    css: 'body[data-layout="board"] .res{row-gap:0}body[data-layout="board"] .res>.card,body[data-layout="board"] .res>.tiles{margin-bottom:16px}',   // the tiles span 40 grid rows: without this the empty rows leave a tall gap under the last card
    who: "For performance engineers and for the person who leads the morning meeting.",
    limits: ["It compares today with the average of the seven days before. A public holiday or a big event can put a healthy cell on the list.", "The result is as good as the formula sheet. A wrong counter name is reported, but a wrong formula is not.", "If the last day in the files is not complete, the comparison is between part of a day and full days."],
    sources: [["3GPP TS 32.435", "https://www.3gpp.org/dynareport/32435.htm", "the XML format of the performance files"], "The KPI formulas are yours, read from the formula sheet."],
    facts: (r) => { const k = r.rankK.name, w = r.worst; return { cells: r.cells.length, ranked_on: k, worst_in_order: w.map((c) => c.cell).join(", "), first_today: w.length ? w[0].k[k].today : 0, first_last_week: w.length ? w[0].k[k].base : 0, worse_than_last_week: w.length, network_today: netVal(r), network_last_week: netVal(r, true), intervals_missing: r.gaps.total, cells_with_incomplete_kpi: TK.uniq(r.incomplete.map((x) => x.cell)).length }; },
    verdict: (r) => {
      const k = r.rankK, w = r.worst, u = k.unit, net = Number.isFinite(netVal(r)) ? ` The network stands at ${fmtV(netVal(r), u)}, against ${fmtV(netVal(r, true), u)} last week.` : "", inc = TK.uniq(r.incomplete.map((x) => x.cell)).length, tail = inc ? ` ${inc} cell${inc === 1 ? " has" : "s have"} a KPI that cannot be worked out because a counter is missing.` : "";
      if (!w.length) return `No cell is worse than its own last week on ${k.name.toLowerCase()}.${net}${tail}`;
      const x = w[0].k[k.name]; return `<b>Start with cell ${w[0].cell}</b>: its ${k.name.toLowerCase()} went from ${fmtV(x.base, u)} last week to <b>${fmtV(x.today, u)}</b> today. ${w.length === 1 ? "It is the only cell" : `${w.length} cells are`} worse than their own last week.${net}${tail}`.replace("only cell worse than their own", "only cell worse than its own");
    },
    deliver: [
      { name: "Worst_Cells_Today", fmt: ["xlsx"], desc: "The ranked list with today, last week, traffic and the reason, plus every cell, the data gaps and the formulas used.", make: async (res) => { const k = res.rankK; return xlsxT([{ name: "Worst cells", headers: ["#", "Cell", "Site", "Sector", "Cluster", "Vendor", "Release", `${k.name} today`, "Last week", "Change", "Traffic today", "Traffic per day, last week", "Why"], rows: res.worst.map((c, i) => { const x = c.k[k.name]; return [i + 1, c.cell, c.site, c.sector, c.cluster, c.vendor, c.release, Math.round(x.today * 1000) / 1000, Math.round(x.base * 1000) / 1000, Math.round(x.delta * 1000) / 1000, Math.round(x.trafT), Math.round(x.trafB), c.reason]; }) }, { name: "All cells", headers: ["Cell", "Site", "Cluster", "Vendor"].concat(res.kpis.flatMap((x) => [`${x.name} today`, `${x.name} last week`])), rows: res.cells.map((c) => [c.cell, c.site, c.cluster, c.vendor].concat(res.kpis.flatMap((x) => { const e = c.k[x.name]; return e && e.complete ? [Math.round(e.today * 1000) / 1000, Math.round(e.base * 1000) / 1000] : ["incomplete", "incomplete"]; }))) }, { name: "Data quality", headers: ["Cell", "Issue", "Detail"], rows: res.gaps.list.map((g) => [g.obj, `${g.missing} interval(s) missing`, `${TK.fmtTime(g.from)} to ${TK.fmtTime(g.to)}`]).concat(res.incomplete.map((x) => [x.cell, `${x.kpi} incomplete`, `missing counter ${x.missing}`])) }, { name: "Formulas used", headers: ["KPI", "Vendor", "Release", "Formula", "Cells"], rows: res.kpis.flatMap((x) => x.variants.map((v) => [x.name, v.vendor, v.release, v.formula, (res.used.find(([key]) => key === `${x.name}|${v.vendor}|${v.release}`) || [0, 0])[1]])) }], { title: "Worst cells today" }); } },
      { name: "KPI_Dashboard", fmt: ["html"], desc: "A page that opens without this site: every cell, with search, sorting and a seven-day line.", make: async (res) => ({ filename: TK.fileName(`KPI_Dashboard_${TK.fmtTime(res.today + res.off * 60000, { dateOnly: true })}`, "html"), data: dashboardHtml(res) }) },
      { name: "Cluster_Summary", fmt: ["pdf"], desc: "One page for the morning meeting: clusters today, the trend and the first cells to look at.", make: async (res, f) => ({ filename: TK.fileName(`Cluster_Summary_${TK.fmtTime(res.today + res.off * 60000, { dateOnly: true })}`, f), data: await docT(summaryDoc(res), f) }) },
    ],
    money: { terms: [{ id: "a", label: "Hours saved per day" }, { id: "b", label: "Working days" }, { id: "c", label: "Hourly cost" }], ops: ["×", "×"], expr: "a*b*c", result: "Annual saving", note: "Use the hours your team now spends to build the morning report by hand." },
    tech: [
      "Every morning, before the first call, to know which cells to open first.",
      "In a network with two vendors, to compare clusters on one definition of each KPI.",
      "To separate a cell that carries more traffic from a cell that really got worse: both the events and the traffic are shown.",
    ],
  });
})();
