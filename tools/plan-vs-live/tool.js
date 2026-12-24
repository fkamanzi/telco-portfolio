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
/* RF-06 Plan vs Live */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const TA_M = 78.07;   // one LTE timing advance step: 16 Ts there and back, in metres one way (TS 36.213)
  const ITEMS = { pci: "PCI", earfcn: "Carrier (EARFCN)", etilt: "Electrical tilt", power: "Transmit power", state: "Admin state", azimuth: "Azimuth", height: "Antenna height", swap: "Sectors swapped", unplanned: "Not in the plan", notlive: "Not on air" };

  /* ---------- sample: cluster 6, 20 sites, plan, live configuration, three weeks of handovers and TA; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(606), sites = TK.geo.sampleSites(-1.946, 30.058, 20, 61);
    const truth = []; sites.forEach((s, i) => { const id = 61 + i; [0, 120, 240].forEach((a, k) => truth.push({ cell: `${id}0${k + 1}`, site: id, lat: s.lat, lon: s.lon, az: (a + 15 + Math.round((rnd() - 0.5) * 16) + 360) % 360, h: s.h, mt: 2, et: 4, pci: 3 * (60 + i) + k, earfcn: 6300, power: 46 })); });
    const T = (c) => truth.find((x) => x.cell === c);
    const plan = truth.map((c) => Object.assign({}, c));
    const P = (c) => plan.find((x) => x.cell === c);
    // what drifted: the plan is right about some, the network about others
    P("6101").az = T("6101").az; T("6101").az = (P("6101").az + 32) % 360;                 // antenna turned on site, plan never updated
    P("6102").pci = 214; T("6102").pci = 217;                                              // PCI changed in a clean-up, plan never updated
    const a2 = T("6502").az; T("6502").az = T("6503").az; T("6503").az = a2;              // feeders crossed on 6502 and 6503
    T("6803").et = 8;                                                                      // RET changed in a quick fix
    T("7101").earfcn = 6400;                                                               // carrier moved
    T("7402").h = 17;                                                                      // antenna lower than planned after a rebuild
    const live = truth.filter((c) => c.cell !== "8003").concat([{ cell: "6199", site: 61, pci: 501, earfcn: 6300, et: 2, power: 30 }]);
    const planCsv = ["cell,site,lat,lon,azimuth,mech_tilt,elec_tilt,height_m,pci,earfcn,max_power_dbm,antenna"].concat(plan.map((c) => `${c.cell},${c.site},${c.lat},${c.lon},${c.az},${c.mt},${c.et},${c.h},${c.pci},${c.earfcn},${c.power},XDB-6517`)).join("\n");
    const liveCsv = ["cell,admin_state,pci,earfcn,ret_tilt,max_power_dbm"].concat(live.map((c) => `${c.cell},UNLOCKED,${c.pci},${c.earfcn},${c.et},${c.power}`)).join("\n");
    // handovers: a cell hands over to neighbours that its real beam reaches
    const ho = ["source_cell,target_cell,ho_attempts,ho_success"];
    for (const s of truth) { if (s.cell === "8003") continue; for (const t of truth) { if (t.site === s.site || t.cell === "8003") continue; const d = TK.ran.dist(s.lat, s.lon, t.lat, t.lon); if (d > 3.2) continue; const toT = TK.ran.bearing(s.lat, s.lon, t.lat, t.lon), back = TK.ran.bearing(t.lat, t.lon, s.lat, s.lon); const fs = Math.exp(-((TK.ran.angle(s.az, toT) / 55) ** 2)), ft = Math.exp(-((TK.ran.angle(t.az, back) / 75) ** 2)); const n = Math.round(4200 * fs * (0.25 + ft) * Math.exp(-d / 1.1) * (0.85 + 0.3 * rnd())); if (n >= 20) ho.push(`${s.cell},${t.cell},${n},${Math.round(n * (0.985 + 0.01 * rnd()))}`); } }
    // timing advance: users gather where the beam meets the ground
    const ta = ["cell,ta_from,ta_to,samples"];
    for (const c of truth) { if (c.cell === "8003") continue; const d0 = Math.min(2.2, c.h / Math.tan(((c.mt + c.et) * Math.PI) / 180) / 1000); for (let b = 0; b < 40; b++) { const km = (b + 0.5) * TA_M / 1000; const n = Math.round(9000 * (km / (d0 * 1.1)) * Math.exp(-((km / (d0 * 1.1)) ** 2)) * (0.9 + 0.2 * rnd())); if (n > 0) ta.push(`${c.cell},${b},${b},${n}`); } }
    return { plan: [{ name: "planning_db_cluster6.csv", data: planCsv }], live: [{ name: "bulk_cm_cluster6_live.csv", data: liveCsv }], stats: [{ name: "ho_relations_3_weeks.csv", data: ho.join("\n") }, { name: "ta_distribution_3_weeks.csv", data: ta.join("\n") }] };
  }

  /* ---------- readers ---------- */
  async function tables(f) {
    if (f.kind === "xml" || f.kind === "pmxml") {   // flat XML: one element per cell, values as attributes or leaf children
      const d = new DOMParser().parseFromString(f.text(), "application/xml"); const rows = []; const heads = new Set();
      Array.from(d.getElementsByTagName("*")).forEach((e) => { const vals = {}; Array.from(e.attributes || []).forEach((a) => (vals[a.name] = a.value)); Array.from(e.children).forEach((c) => { if (!c.children.length) vals[c.tagName.replace(/^.*:/, "")] = c.textContent.trim(); }); const keys = Object.keys(vals); if (keys.some((k) => /cell|id$/i.test(k)) && keys.some((k) => /pci|earfcn|tilt|power|azimuth|height|arfcn/i.test(k))) { keys.forEach((k) => heads.add(k)); rows.push(vals); } });
      const H = Array.from(heads); return new TK.Table(f.name, H, rows.map((r) => H.map((h) => (r[h] === undefined ? "" : r[h]))));
    }
    return f.table();
  }
  const col = (tb) => ({
    cell: tb.idx([/^(cell|cell[ _]?(id|name)|cellname|eutrancell|eutrancellfdd|nrcell|cellid|localcellid|object)$/i, /cell/i]), site: tb.idx([/^(site|site[ _]?(id|name)|enodeb|gnodeb|node|nodeb)$/i]),
    lat: tb.idx([/^(lat|latitude)$/i]), lon: tb.idx([/^(lon|lng|long|longitude)$/i]), az: tb.idx([/^(azimuth|az|bearing|sector[ _]?bearing)$/i, /azim/i]),
    mt: tb.idx([/^(mech(anical)?[ _]?tilt|m[ _]?tilt|mtilt)$/i]), et: tb.idx([/^(elec(trical)?[ _]?tilt|e[ _]?tilt|etilt|ret|ret[ _]?tilt|digital[ _]?tilt|remote[ _]?tilt)$/i, /ret|e.?tilt|elec/i]),
    h: tb.idx([/^(height|height[ _]?m|antenna[ _]?height(_m)?|agl)$/i, /height/i]), pci: tb.idx([/^(pci|phy[ _]?cell[ _]?id|physical[ _]?cell[ _]?id|physicalcellid)$/i, /pci|physicalcell/i]),
    earfcn: tb.idx([/^(earfcn|earfcndl|dl[ _]?earfcn|arfcn|nrarfcn|carrier|frequency)$/i, /earfcn|arfcn/i]), power: tb.idx([/^(max[ _]?power(_dbm)?|power(_dbm)?|tx[ _]?power|maximum[ _]?transmission[ _]?power|pmax)$/i, /power/i]), state: tb.idx([/^(admin[ _]?state|administrative[ _]?state|state|status)$/i]),
  });

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const azTol = o.az > 0 ? o.az : 25;
    if (!(F.plan || []).length || !(F.live || []).length) ctx.fail("The planning database and the live configuration are both needed.", [{ what: "Planning database export", how: "Planning tool export (Atoll, Planet, Asset): cell, coordinates, azimuth, tilts, height, PCI, EARFCN." }, { what: "Live configuration", how: "OSS bulk CM export (ENM, U2020/MAE, NetAct, UME) of the same cells: PCI, EARFCN, electrical tilt, power, state." }]);
    ctx.step(0, "run");
    const read = async (files, tag) => { const m = new Map(); for (const f of files) { const tb = await tables(f); const c = col(tb); if (c.cell < 0) { ctx.log(`${f.name}: no cell column`, "e"); continue; } const n = (r, i) => (i >= 0 && String(r[i]).trim() !== "" ? TK.num(r[i]) : NaN); tb.rows.forEach((r) => { const id = String(r[c.cell] || "").trim(); if (!id) return; m.set(TK.ran.cid(id), { id, site: c.site >= 0 ? String(r[c.site]).trim() : "", lat: n(r, c.lat), lon: n(r, c.lon), az: n(r, c.az), mt: n(r, c.mt), et: n(r, c.et), h: n(r, c.h), pci: n(r, c.pci), earfcn: n(r, c.earfcn), power: n(r, c.power), state: c.state >= 0 ? String(r[c.state]).trim() : "", file: f.name }); }); } return m; };
    const plan = await read(F.plan, "plan"), live = await read(F.live, "live");
    ctx.step(0, plan.size && live.size ? "ok" : "bad", `${plan.size} cells in the plan, ${live.size} live`);
    // step 1: cells matched by identity
    ctx.step(1, "run");
    const both = Array.from(plan.keys()).filter((k) => live.has(k)), unplanned = Array.from(live.keys()).filter((k) => !plan.has(k)), notLive = Array.from(plan.keys()).filter((k) => !live.has(k));
    if (!both.length) ctx.fail("No cell name matches between the plan and the live export.", [{ what: "Matching cell identities", how: "Export both with the same cell naming, or add a mapping column (plan name, live name)." }]);
    ctx.step(1, unplanned.length || notLive.length ? "warn" : "ok", `${both.length} matched${unplanned.length ? `; ${unplanned.length} live but not in the plan` : ""}${notLive.length ? `; ${notLive.length} planned but not on air` : ""}`);
    // step 2: units aligned (power in W or dBm, tilt in tenths of a degree)
    ctx.step(2, "run");
    const notes = [];
    const tenth = (m) => { const xs = Array.from(m.values()).map((x) => x.et).filter(Number.isFinite); return xs.length && TK.median(xs) > 20; };
    if (tenth(live) && !tenth(plan)) { live.forEach((x) => (x.et = x.et / 10)); notes.push("live tilt read in tenths of a degree"); }
    const watts = (m) => { const xs = Array.from(m.values()).map((x) => x.power).filter(Number.isFinite); return xs.length && TK.median(xs) > 0 && TK.median(xs) < 15; };
    [plan, live].forEach((m, i) => { if (watts(m)) { m.forEach((x) => (x.power = Number.isFinite(x.power) && x.power > 0 ? 10 * Math.log10(x.power * 1000) : x.power)); notes.push(`${i ? "live" : "plan"} power read in watts`); } });
    ctx.step(2, "ok", notes.length ? notes.join("; ") : "degrees and dBm on both sides");
    // step 3: items compared, configuration side
    ctx.step(3, "run");
    const mm = [];
    for (const k of both) {
      const p = plan.get(k), l = live.get(k);
      [["pci", 0], ["earfcn", 0], ["etilt", 0.5], ["power", 0.6]].forEach(([it, tol]) => { const key = it === "etilt" ? "et" : it; const a = p[key], b = l[key]; if (Number.isFinite(a) && Number.isFinite(b) && Math.abs(a - b) > tol) mm.push({ cell: p.id, item: it, plan: a, live: b, favours: "live", action: "database", why: "the network runs the live value; the plan is out of date" }); });
      if (l.state && /lock|disable|shut/i.test(l.state) && !/unlock/i.test(l.state)) mm.push({ cell: p.id, item: "state", plan: "in service", live: l.state, favours: "live", action: "check", why: "locked on the network" });
    }
    unplanned.forEach((k) => { const l = live.get(k); mm.push({ cell: l.id, item: "unplanned", plan: "–", live: `PCI ${l.pci}, EARFCN ${l.earfcn}`, favours: "live", action: "database", why: "on air but missing from the plan: add it before the next study" }); });
    notLive.forEach((k) => { const p = plan.get(k); mm.push({ cell: p.id, item: "notlive", plan: `PCI ${p.pci}`, live: "–", favours: "live", action: "check", why: "planned but not in the live export: dismantled, renamed or never built" }); });
    // duplicate PCI on the same carrier among co-site cells after correction
    ctx.step(3, "ok", `${mm.filter((x) => ["pci", "earfcn", "etilt", "power"].includes(x.item)).length} configuration difference${nS(mm.filter((x) => ["pci", "earfcn", "etilt", "power"].includes(x.item)).length)} on ${both.length} matched cells`);

    // step 4: evidence weighed: azimuth from handover targets, height and tilt from timing advance
    ctx.step(4, "run");
    const ho = new Map(), ta = new Map();
    for (const f of F.stats || []) {
      const tb = await f.table(); const si = tb.idx([/^(source|source[ _]?cell|from|serving[ _]?cell|cell)$/i, /source/i]), ti = tb.idx([/^(target|target[ _]?cell|to|neighbou?r)$/i, /target|neigh/i]), ai = tb.idx([/^(ho[ _]?attempts?|attempts?|ho[ _]?att|handover[ _]?attempts?)$/i, /att/i]);
      const ci = tb.idx([/^(cell|cell[ _]?(id|name))$/i, /cell/i]), fi = tb.idx([/^(ta[ _]?from|from|bin[ _]?from|ta[ _]?index|ta)$/i, /from/i]), toi = tb.idx([/^(ta[ _]?to|to|bin[ _]?to)$/i]), ni = tb.idx([/^(samples|count|n|number)$/i, /sampl|count/i]);
      if (si >= 0 && ti >= 0 && ai >= 0 && si !== ti) { tb.rows.forEach((r) => { const s = TK.ran.cid(r[si]), t = TK.ran.cid(r[ti]), n = TK.num(r[ai]); if (!Number.isFinite(n)) return; if (!ho.has(s)) ho.set(s, []); ho.get(s).push({ t, n }); }); ctx.log(`${f.name}: handover relations`); continue; }
      if (ci >= 0 && fi >= 0 && ni >= 0) { const meters = /_m\b|metre|meter/i.test(tb.headers[fi]); tb.rows.forEach((r) => { const c = TK.ran.cid(r[ci]), a = TK.num(r[fi]), b = toi >= 0 ? TK.num(r[toi]) : a, n = TK.num(r[ni]); if (!Number.isFinite(n)) return; if (!ta.has(c)) ta.set(c, []); ta.get(c).push({ km: meters ? (a + b) / 2000 : ((a + b) / 2 + 0.5) * (TA_M / 1000), n }); }); ctx.log(`${f.name}: timing advance distribution`); }
    }
    const P = (k) => plan.get(k);
    // azimuth from handovers: a cell pointing at θ hands over mostly to neighbours in front of it, nearer ones more;
    // the model's width and reach are fitted on the whole cluster, then each cell's most likely θ is compared with its plan
    const srcs = [];
    for (const k of both) {
      const p = P(k), list = ho.get(k) || []; if (!Number.isFinite(p.lat) || !Number.isFinite(p.az)) continue;
      const tg = []; for (const x of list) { const t = P(x.t) || live.get(x.t); if (!t || !Number.isFinite(t.lat) || t.site === p.site) continue; tg.push({ n: x.n, b: TK.ran.bearing(p.lat, p.lon, t.lat, t.lon), d: TK.ran.dist(p.lat, p.lon, t.lat, t.lon), f: Number.isFinite(t.az) ? Math.exp(-((TK.ran.angle(t.az, TK.ran.bearing(t.lat, t.lon, p.lat, p.lon)) / 75) ** 2)) : 0.5, id: x.t }); }
      // candidates: every other cell within reach, so the geometry of the neighbourhood is part of the model
      const cand = []; for (const [kk, t] of plan) { if (kk === k || t.site === p.site || !Number.isFinite(t.lat)) continue; const d = TK.ran.dist(p.lat, p.lon, t.lat, t.lon); if (d > 3.5) continue; const seenN = tg.find((y) => y.id === kk); cand.push({ n: seenN ? seenN.n : 0, b: TK.ran.bearing(p.lat, p.lon, t.lat, t.lon), d, f: Number.isFinite(t.az) ? Math.exp(-((TK.ran.angle(t.az, TK.ran.bearing(t.lat, t.lon, p.lat, p.lon)) / 75) ** 2)) : 0.5 }); }
      const tot = TK.sum(cand.map((c) => c.n)); if (tot >= 100 && cand.length >= 4) srcs.push({ k, p, cand, tot });
    }
    const LL = (sr, th, sg, D) => { const w = sr.cand.map((c) => Math.exp(-((TK.ran.angle(th, c.b) / sg) ** 2)) * (0.25 + c.f) * Math.exp(-c.d / D) + 1e-6); const z = TK.sum(w); return sr.cand.reduce((a, c, i) => a + (c.n ? c.n * Math.log(w[i] / z) : 0), 0) / sr.tot; };
    let fit = { sg: 55, D: 1.1, ll: -Infinity }; for (const sg of [35, 45, 55, 70, 90]) for (const D of [0.6, 0.9, 1.2, 1.6, 2.2]) { const ll = TK.sum(srcs.map((sr) => LL(sr, sr.p.az, sg, D))); if (ll > fit.ll) fit = { sg, D, ll }; }
    const est = new Map();
    for (const sr of srcs) { let best = { th: sr.p.az, ll: -Infinity }; for (let th = 0; th < 360; th += 5) { const ll = LL(sr, th, fit.sg, fit.D); if (ll > best.ll) best = { th, ll }; } const llPlan = LL(sr, sr.p.az, fit.sg, fit.D); est.set(sr.k, { b: best.th, gain: (best.ll - llPlan) * sr.tot, per: best.ll - llPlan, n: sr.tot, list: (ho.get(sr.k) || []) }); }
    const bias = 0, spread = fit.sg;
    const siteCells = TK.groupBy(Array.from(est.keys()), (k) => P(k).site);
    const flagged = new Set(); const sure = (e) => e.per > 0.05 && e.gain > 30;   // the fitted angle explains the handovers clearly better than the plan
    for (const [site, ks] of siteCells) {
      // crossed feeders: each cell's evidence points at the other's planned azimuth
      for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) { const a = P(ks[i]), b = P(ks[j]), ea = est.get(ks[i]), eb = est.get(ks[j]); if (sure(ea) && sure(eb) && TK.ran.angle(ea.b, a.az) > azTol && TK.ran.angle(eb.b, b.az) > azTol && TK.ran.angle(ea.b, b.az) <= azTol && TK.ran.angle(eb.b, a.az) <= azTol) { mm.push({ cell: `${a.id} and ${b.id}`, cells: [a.id, b.id], item: "swap", plan: `${TK.fmt(a.az, 0)}° and ${TK.fmt(b.az, 0)}°`, live: `handovers fit ~${TK.fmt(ea.b, 0)}° and ~${TK.fmt(eb.b, 0)}°`, favours: "evidence", action: "field", why: "each sector hands over where the other is planned to point: feeders or jumpers crossed" }); flagged.add(ks[i]); flagged.add(ks[j]); } }
    }
    for (const [k, e] of est) {
      if (flagged.has(k)) continue; const p = P(k), dv = TK.ran.angle(e.b, p.az);
      const sib = dv > azTol ? Array.from(plan.values()).find((q) => q !== p && q.site === p.site && Number.isFinite(q.az) && TK.ran.angle(q.az, e.b) <= azTol) : null;
      if (dv > azTol && sure(e)) mm.push({ cell: p.id, item: "azimuth", plan: `${TK.fmt(p.az, 0)}°`, live: `~${TK.fmt(e.b, 0)}°`, favours: "evidence", action: "field", why: `${TK.fmt(e.n)} handover attempts fit an azimuth ${TK.fmt(dv, 0)}° off the plan far better than the plan does${sib ? `; that is where ${sib.id} is planned to point: check for feeders crossed between ${p.id} and ${sib.id}` : ""}`, est: e.b, dev: dv, sib: sib ? sib.id : "" });
    }
    // height and tilt: where the beam meets the ground against where the timing advance puts users
    const taRes = [];
    for (const k of both) {
      const p = P(k), h = ta.get(k); if (!h || !Number.isFinite(p.h)) continue; const tilt = (Number.isFinite(p.mt) ? p.mt : 0) + (Number.isFinite(live.get(k).et) ? live.get(k).et : Number.isFinite(p.et) ? p.et : 0); if (tilt <= 0.5) continue;
      const tot = TK.sum(h.map((x) => x.n)); if (tot < 500) continue; const srt = h.slice().sort((a, b) => a.km - b.km); let acc = 0, med = NaN; for (const x of srt) { acc += x.n; if (acc >= tot / 2) { med = x.km; break; } }
      const ground = p.h / Math.tan((tilt * Math.PI) / 180) / 1000; taRes.push({ k, p, med, ground, ratio: med / Math.min(ground, 2.2), h: srt, tilt });
    }
    const rr = taRes.map((x) => Math.log(x.ratio)); const rMed = TK.median(rr), rMad = TK.median(rr.map((v) => Math.abs(v - rMed))) || 0.1;
    taRes.forEach((x) => { const z = (Math.log(x.ratio) - rMed) / (1.4826 * rMad); x.z = z; if (Math.abs(z) > 3.5 && Math.abs(Math.log(x.ratio) - rMed) > 0.35) { const impliedH = x.p.h * Math.exp(Math.log(x.ratio) - rMed); mm.push({ cell: x.p.id, item: "height", plan: `${TK.fmt(x.p.h, 0)} m at ${TK.fmt(x.tilt, 1)}° total tilt`, live: `users at ${TK.fmt(x.med, 2)} km: like ~${TK.fmt(impliedH, 0)} m`, favours: "evidence", action: "field", why: `timing advance puts the median user ${x.ratio > Math.exp(rMed) ? "farther" : "closer"} than the plan's height and tilt allow, against the cluster's own pattern` }); } });
    ctx.step(4, "ok", `${est.size} cells with enough handovers to locate their beam (model fitted on the cluster: ±${fit.sg}° width, ${fit.D} km reach); ${taRes.length} with a timing advance distribution`);
    // step 5: corrections listed
    const db = mm.filter((x) => x.action === "database"), field = mm.filter((x) => x.action === "field"), chk = mm.filter((x) => x.action === "check");
    ctx.step(5, mm.length ? "warn" : "ok", `${mm.length} mismatch${nS(mm.length, "es")}: ${db.length} database correction${nS(db.length)}, ${field.length} field check${nS(field.length)}${chk.length ? `, ${chk.length} to confirm` : ""}`);
    return { mm, db, field, chk, plan: Array.from(plan.values()), live: Array.from(live.values()), both: both.length, est: Array.from(est.entries()).map(([k, v]) => Object.assign({ k }, v)), taRes, bias, fit, azTol, P: (id) => plan.get(TK.ran.cid(id)) };
  }

  /* ---------- visuals ---------- */
  const fmtV = (it, v) => (typeof v === "string" ? v : !Number.isFinite(v) ? "–" : it === "etilt" ? `${TK.fmt(v, 1)}°` : it === "power" ? `${TK.fmt(v, 1)} dBm` : String(v));
  function diffSvg(res) {
    const rows = res.mm.slice(0, 12), w = 760, rh = 34, T = 34, h = T + rows.length * rh + 8; let s = `<text x="0" y="18" class="vs">Cell</text><text x="170" y="18" class="vs">Item</text><text x="330" y="18" class="vs">Plan</text><text x="520" y="18" class="vs">Live or evidence</text>`;
    rows.forEach((x, i) => { const y = T + i * rh, col = x.action === "database" ? "var(--blue)" : x.action === "field" ? "var(--red)" : "var(--amber)"; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 4}" rx="6" fill="var(--soft)"/><rect x="0" y="${y}" width="5" height="${rh - 4}" rx="2" fill="${col}"/><text x="12" y="${y + 20}" class="vl">${TK.esc(TK.viz.clip(x.cell, 20))}</text><text x="170" y="${y + 20}" class="vs">${TK.esc(ITEMS[x.item])}</text><text x="330" y="${y + 20}" class="vl">${TK.esc(TK.viz.clip(fmtV(x.item, x.plan), 26))}</text><text x="520" y="${y + 20}" class="vl" fill="${col}">${TK.esc(TK.viz.clip(fmtV(x.item, x.live), 30))}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function compassSvg(res, x) {
    const p = res.P(x.cell); const e = res.est.find((y) => y.k === TK.ran.cid(p.id)); if (!e) return "";
    const w = 820, h = 360, cx = 235, cy = 180, R = 140; const pt = (b, r) => [cx + r * Math.sin((b * Math.PI) / 180), cy - r * Math.cos((b * Math.PI) / 180)];
    let s = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="var(--soft)" stroke="var(--line)"/><circle cx="${cx}" cy="${cy}" r="${R / 2}" fill="none" stroke="var(--line)" stroke-dasharray="3 4"/>`;
    ["N", "E", "S", "W"].forEach((t, i) => { const [a, b] = pt(i * 90, R + 14); s += `<text x="${a}" y="${b + 4}" text-anchor="middle" class="vs">${t}</text>`; });
    const max = Math.max(...e.list.map((y) => y.n));
    e.list.forEach((y) => { const t = res.P(y.t) || null; if (!t || !Number.isFinite(t.lat)) return; const b = TK.ran.bearing(p.lat, p.lon, t.lat, t.lon), d = Math.min(1, TK.ran.dist(p.lat, p.lon, t.lat, t.lon) / 3.2); const [a, c] = pt(b, 30 + d * (R - 34)); s += `<circle cx="${a.toFixed(1)}" cy="${c.toFixed(1)}" r="${(3 + 9 * Math.sqrt(y.n / max)).toFixed(1)}" fill="var(--teal)" opacity="0.5"/>`; });
    const arrow = (b, col, dash, lab) => { const [a, c] = pt(b, R - 6); const [la, lc] = pt(b, R + 34); return `<line x1="${cx}" y1="${cy}" x2="${a}" y2="${c}" stroke="${col}" stroke-width="4" ${dash ? 'stroke-dasharray="8 6"' : ""} stroke-linecap="round"/><text x="${la}" y="${lc + 4}" text-anchor="middle" class="vl" fill="${col}">${lab}</text>`; };
    s += arrow(p.az, "var(--navy)", true, `plan ${TK.fmt(p.az, 0)}°`) + arrow(x.est, "var(--red)", false, `handovers ${TK.fmt(x.est, 0)}°`);
    s += `<circle cx="${cx}" cy="${cy}" r="6" fill="var(--navy)"/>`;
    s += `<text x="475" y="60" class="vt">Cell ${TK.esc(p.id)}</text><text x="475" y="90" class="vs">Dots: the cells it hands over to, by bearing</text><text x="475" y="110" class="vs">from its own site; size: attempts.</text><text x="475" y="150" class="vl" fill="var(--navy)">Plan: ${TK.fmt(p.az, 0)}°</text><text x="475" y="175" class="vl" fill="var(--red)">Evidence: ~${TK.fmt(x.est, 0)}°, ${TK.fmt(x.dev, 0)}° off</text><text x="475" y="210" class="vs">Handover model fitted on the cluster:</text><text x="475" y="230" class="vs">±${res.fit.sg}° beam width, ${res.fit.D} km reach.</text><text x="475" y="270" class="vl">Action: field check of the antenna</text>`;
    return TK.viz.svg(w, h, s);
  }
  function taSvg(res, x) {
    const t = res.taRes.find((y) => y.p.id === x.cell); if (!t) return "";
    const items = t.h.slice(0, 30).map((b) => ({ label: `${TK.fmt(b.km, 2)}`, value: b.n, color: Math.abs(b.km - t.ground) < 0.06 ? "var(--navy)" : "var(--teal)" }));
    return TK.viz.columns(items, { h: 230, limit: undefined });
  }
  const halo = (svg) => svg.replace(/<text (?=[^>]*class="v[ls]")/g, '<text paint-order="stroke" stroke="var(--mapbg)" stroke-width="4" stroke-linejoin="round" ');
  /* where on the ground the mismatches are: each sector in the colour of its action */
  function whereSvg(res) {
    const COL = { database: "var(--blue)", field: "var(--red)", check: "var(--amber)" }, act = new Map(); res.mm.forEach((x) => (x.cells || [x.cell]).forEach((c) => { if (act.get(c) !== "field") act.set(c, x.action); }));
    const cs = res.plan.filter((c) => Number.isFinite(c.lat) && Number.isFinite(c.lon)); if (cs.length < 2) return "";
    const by = Array.from(TK.groupBy(cs, (c) => c.site || c.id)), hit = (xs) => xs.filter((c) => act.has(c.id));
    const la = cs.map((c) => c.lat), room = [[Math.min(...la) - (Math.max(...la) - Math.min(...la)) * 0.16, cs[0].lon]];
    return halo(TK.viz.map({ h: 460, extra: room, sites: by.map(([, xs]) => ({ lat: xs[0].lat, lon: xs[0].lon, r: 3, color: "var(--navy)", sectors: xs.filter((c) => Number.isFinite(c.az)).map((c) => ({ az: c.az, bw: 60, r: act.has(c.id) ? 24 : 14, color: COL[act.get(c.id)] || "var(--muted)", op: act.has(c.id) ? 0.9 : 0.4 })) })), labels: by.filter(([, xs]) => hit(xs).length).slice(0, 14).map(([, xs]) => ({ lat: xs[0].lat, lon: xs[0].lon, text: hit(xs).map((c) => c.id).join(", "), dy: 40, color: "var(--ink)" })), legend: [{ label: "fix the database", color: COL.database }, { label: "check on site", color: COL.field }, { label: "confirm", color: COL.check }, { label: "plan holds", color: "var(--muted)" }] }));
  }

  function render(res, el) {
    el.append(TK.ui.tiles([
      { k: "Cells compared", v: String(res.both), d: `${res.plan.length} in the plan, ${res.live.length} live`, state: "info" },
      { k: "Mismatches", v: String(res.mm.length), d: res.mm.length ? `${TK.uniq(res.mm.map((x) => ITEMS[x.item])).slice(0, 3).join(", ")}` : "plan matches the network", state: res.mm.length ? "warn" : "good" },
      { k: "Database corrections", v: String(res.db.length), d: "the network is right: update the plan", state: res.db.length ? "warn" : "good" },
      { k: "Field checks", v: String(res.field.length), d: "evidence points at the antenna", state: res.field.length ? "bad" : "good" },
    ]));
    const ds = diffSvg(res); el.appendChild(TK.ui.card("Planning database against the live network", ds, { svg: ds, png: "Plan_vs_Live", src: "blue: fix the database · red: check on site · amber: confirm" }));
    const cs = res.mm.length ? whereSvg(res) : ""; if (cs) el.appendChild(TK.ui.card("Where they are", cs, { svg: cs, png: "Mismatch_Map", src: "large sectors: cells with a mismatch, drawn at their planned azimuth" }));
    const az = res.mm.find((x) => x.item === "azimuth"); if (az) { const ps = compassSvg(res, az); if (ps) el.appendChild(TK.ui.card(`Cell ${az.cell} · where its handovers go`, ps, { svg: ps, png: `Azimuth_${az.cell}`, src: "handover attempts by the bearing of the target" })); }
    const hg = res.mm.find((x) => x.item === "height"); if (hg) { const ts = taSvg(res, hg); if (ts) el.appendChild(TK.ui.card(`Cell ${hg.cell} · where its users are`, ts, { svg: ts, png: `Timing_Advance_${hg.cell}`, src: "samples per timing advance distance (km) · dark bars: where the planned beam meets the ground", note: hg.why.charAt(0).toUpperCase() + hg.why.slice(1) + "." })); }
    el.appendChild(TK.ui.card("Every mismatch, with the side the evidence favours", TK.ui.table(["Cell", "Item", "Plan", "Live or evidence", "Favours", "Action", "Why"], res.mm.map((x) => [x.cell, ITEMS[x.item], fmtV(x.item, x.plan), fmtV(x.item, x.live), x.favours === "live" ? "live network" : "measurements", x.action === "database" ? TK.ui.pill("database", "blue") : x.action === "field" ? TK.ui.pill("field check", "red") : TK.ui.pill("confirm", "amber"), x.why]))));
  }

  /* ---------- deliverables ---------- */
  const FIELD = { pci: "pci", earfcn: "earfcn", etilt: "elec_tilt", power: "max_power_dbm" };
  async function fieldPdf(res) {
    const blocks = [{ h: "Antennas to check on site" }, { p: `${res.field.length} antenna${nS(res.field.length)} to look at on site; everything else is either right or a database correction. Each line gives the evidence that sent it here.` }];
    res.field.forEach((x) => { blocks.push({ h: `${x.cell} · ${ITEMS[x.item]}`, level: 2 }, { kv: [["Plan", fmtV(x.item, x.plan)], ["Evidence", fmtV(x.item, x.live)], ["Why", x.why], ["On site", x.item === "azimuth" ? "Measure the azimuth with a compass or alignment tool; correct the antenna or the plan" : x.item === "swap" ? "Trace the feeders or jumpers of both sectors from the radio to the antennas" : "Measure the antenna height and the mechanical tilt"]] }); const sv = x.item === "azimuth" ? compassSvg(res, x) : x.item === "height" ? taSvg(res, x) : ""; if (sv) blocks.push({ svg: sv, caption: x.item === "azimuth" ? "Handover targets by bearing, plan against evidence" : "Users by timing-advance distance" }); });
    if (res.db.length) blocks.push({ h: "Database corrections, for reference" }, { table: { headers: ["Cell", "Item", "Plan", "Live"], rows: res.db.map((x) => [x.cell, ITEMS[x.item], fmtV(x.item, x.plan), fmtV(x.item, x.live)]) } });
    return TK.makeDoc({ title: "Field check list", subtitle: `${res.field.length} antenna${nS(res.field.length)} · plan against live network`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  TK.tool({
    code: "RF-06", name: "Plan vs Live", cat: "RF Planning & Coverage",
    value: "Compares the planning database with the live network and with where each cell really hands over, and says for every difference whether to correct the plan or to visit the site.",
    who: "For planners and for field teams who inherit an old database.",
    intro: "Load the planning database and the live configuration. With handover and timing advance statistics the tool also tests what no configuration file shows: a turned antenna, crossed feeders or a wrong height.",
    inputs: [
      { id: "plan", name: "Planning database export", get: "planning tool export (Atoll, Planet, Asset)", fmt: "CSV, Excel or XML: cell, site, latitude, longitude, azimuth, mechanical and electrical tilt, height, PCI, EARFCN, power", accept: ".csv,.xlsx,.xml,.txt" },
      { id: "live", name: "Live configuration", get: "bulk configuration export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "CSV, Excel or XML for the same cells: state, PCI, EARFCN, electrical tilt, power", accept: ".csv,.xlsx,.xml,.txt" },
      { id: "stats", name: "Measurements and handovers", get: "performance export, two to four weeks", fmt: "One file with source cell, target cell, handover attempts; one with cell, TA from, TA to, samples", accept: ".csv,.xlsx,.txt,.zip,.gz", optional: true },
      { id: "az", name: "Azimuth tolerance", get: "your planning rules", fmt: "A smaller deviation is not reported.", field: { type: "number", value: 25, unit: "°", step: 5, min: 5, sample: true } },
    ],
    steps: ["Integrity check", "Cells matched", "Units aligned", "Items compared", "Evidence weighed", "Corrections listed"],
    miss: "A cell on air that the plan does not know is listed, not ignored. Without the statistics only the configuration is compared.",
    limits: ["The azimuth from handovers is an estimate in steps of 5 degrees. It is reliable enough to send someone with a compass, not to correct the plan by itself.", "A cell with few neighbours, or with fewer than 100 handover attempts, gets no azimuth estimate.", "A height finding can also come from a building in front of the antenna or from users gathered in one place."],
    sources: [["3GPP TS 36.213", "https://www.3gpp.org/dynareport/36213.htm", "size of one LTE timing advance step"], ["3GPP TS 32.425", "https://www.3gpp.org/dynareport/32425.htm", "handover and timing advance measurements of LTE cells"]],
    sample, run, render,
    facts: (r) => { const ls = (k) => r.mm.filter((x) => k.includes(x.item)).map((x) => x.cell).sort().join(" "), az = r.mm.filter((x) => x.item === "azimuth").sort((a, b) => (a.cell < b.cell ? -1 : 1)); return { matched: r.both, not_in_plan: ls(["unplanned"]), not_on_air: ls(["notlive"]), configuration: r.mm.filter((x) => ["pci", "earfcn", "etilt", "power"].includes(x.item)).map((x) => `${x.cell}:${x.item}:${x.plan}:${x.live}`).sort().join(" "), azimuth_cells: az.map((x) => x.cell).join(" "), azimuth_seen: az.map((x) => x.est).join(" "), crossed: ls(["swap"]), height_cells: ls(["height"]), beams_located: r.est.length, beam_width: r.fit.sg, reach_km: r.fit.D, field_checks: r.field.length, database_corrections: r.db.length }; },
    verdict: (r) => {
      const f = r.field.map((x) => `<b>${x.cell}</b> (${x.item === "swap" ? "feeders look crossed" : x.item === "height" ? `users sit ${/closer/.test(x.why) ? "closer" : "farther"} than its height allows` : `handovers point to about ${TK.fmt(x.est, 0)}° instead of ${x.plan}${x.sib ? `, as if crossed with ${x.sib}` : ""}`})`);
      if (!r.mm.length) return `The plan matches the network on all ${r.both} cells compared.`;
      return `<b>${r.mm.length} difference${nS(r.mm.length)}</b> on ${r.both} matched cells. ${r.db.length ? `${r.db.length} ${r.db.length === 1 ? "is a correction" : "are corrections"} to the database` : "None is a correction to the database"}${r.chk.length ? `, ${r.chk.length} need${r.chk.length === 1 ? "s" : ""} confirming` : ""}. ${f.length ? `${f.length === 1 ? "One needs" : `${f.length} need`} a site visit: ${f.slice(0, 3).join(", ")}${f.length > 3 ? ` and ${f.length - 3} more` : ""}` : "No antenna needs a visit"}.`;
    },
    deliver: [
      { name: "Plan_vs_Live_Mismatches", fmt: ["xlsx"], desc: "Every difference with both values, the side the evidence favours and the reason, plus the beam estimate of each cell.", make: async (res) => TK.xlsx.write([{ name: "Mismatches", headers: ["Cell", "Item", "Plan", "Live or evidence", "Favours", "Action", "Why"], rows: res.mm.map((x) => [x.cell, ITEMS[x.item], fmtV(x.item, x.plan), fmtV(x.item, x.live), x.favours === "live" ? "live network" : "measurements", x.action === "database" ? "database correction" : x.action === "field" ? "field check" : "confirm", x.why]) }, { name: "Beam evidence", headers: ["Cell", "Planned azimuth", "Azimuth that fits the handovers", "Handover attempts", "Fit gain over the plan (nats)"], rows: res.est.map((e) => { const p = res.P(e.k); return [p ? p.id : e.k, p ? p.az : "", e.b, e.n, Math.round(e.gain)]; }) }], { title: "Plan against live" }) },
      { name: "Database_Corrections", fmt: ["csv"], desc: "The values to load into the planning tool, cell by cell.", make: async (res) => TK.csv.stringify(["cell", "field", "current_plan_value", "new_value", "source"], res.db.filter((x) => FIELD[x.item]).map((x) => [x.cell, FIELD[x.item], x.plan, typeof x.live === "number" ? Math.round(x.live * 10) / 10 : x.live, "live configuration"]).concat(res.db.filter((x) => x.item === "unplanned").map((x) => [x.cell, "new_cell", "", x.live, "live configuration"]))) },
      { name: "Field_Check_List", fmt: ["pdf"], desc: "One entry per antenna to visit: plan, evidence, what to measure, and the picture behind it.", make: async (res) => fieldPdf(res) },
    ],
    money: { terms: [{ id: "a", label: "Site audits avoided" }, { id: "b", label: "Cost per audit" }, { id: "c", label: "Rework avoided" }], ops: ["×", "+"], expr: "a*b+c", result: "Value per year", note: "Set one full audit of the cluster against the few visits on this list; the costs are your own." },
    tech: ["Before a planning study, so that it does not start from wrong azimuths", "After a swap or a storm, to find the antennas that moved", "When a new optimisation team takes over a database it did not build", "To choose the handful of sites worth an audit"],
  });
})();
