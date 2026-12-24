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
/* OP-07 Capacity Forecast */
(function () {
  const DAY = 86400000, WEEK = 7 * DAY;

  /* ---------- sample: 28 cells on two bands, 26 weeks of daily busy-hour PM, illustrative ---------- */
  function sample() {
    const rnd = TK.ran.rnd(91), end = Date.UTC(2026, 9, 10), days = 26 * 7, d0 = end - (days - 1) * DAY;
    const story = { "2207": [66, 1.0], "4410": [88, 0.8], "2208": [70, 0.4], "3120": [74, 0.9], "5011": [61, 0.7, "B20"], "1302": [58, 1.5], "2501": [45, 0, "B3", true], "6013": [55, 2.0, "B3", false, 63] };
    const sites = [220, 441, 312, 501, 130, 250, 601, 145, 160, 175];
    const cells = []; sites.forEach((s) => [1, 2, 3].forEach((k) => { const c = s === 220 ? `220${k + 5}` : s === 441 ? `441${k - 1}` : s === 312 ? `312${k - 1}` : s === 501 ? `501${k}` : `${s * 10 + k}`; cells.push({ cell: c, site: s, band: "B3" }); }));
    ["2201", "1451", "1601", "1751"].forEach((c, i) => cells.push({ cell: c, site: [220, 145, 160, 175][i], band: "B20" }));
    cells.forEach((c, i) => { const st = story[c.cell]; if (st && st[2]) c.band = st[2]; c.now = st ? st[0] : 32 + ((i * 37) % 28); c.slope = st ? st[1] : ((i * 13) % 4) / 10; c.event = st && st[3]; c.from = st && st[4] ? end - (st[4] - 1) * DAY : d0; });
    const events = [["2026-08-15", "", "site 250", "Football final at the stadium"], ["2026-09-19", "", "site 250", "Concert at the stadium"], ["2026-12-24", "2026-12-26", "site 220", "Christmas market (planned)"]];
    const evDay = new Set(events.slice(0, 2).map((e) => e[0]));
    const rows = ["date,cell,band,prb_util_bh_pct,active_users_bh,dl_volume_bh_gb"];
    for (let d = 0; d < days; d++) {
      const t = d0 + d * DAY, ds = new Date(t).toISOString().slice(0, 10), dow = new Date(t).getUTCDay(), wk = (t - end) / WEEK;
      for (const c of cells) {
        if (t < c.from) continue;
        let v = c.now + c.slope * wk + (dow === 0 ? -4 : dow === 6 ? -2 : 1) + (rnd() - 0.5) * 5 + 2.5 * Math.sin((2 * Math.PI * d) / 91);
        if (c.event && evDay.has(ds)) v = 95 + rnd() * 3;
        v = Math.max(5, Math.min(99.5, v));
        rows.push(`${ds},${c.cell},${c.band},${Math.round(v * 10) / 10},${Math.round(v * 2.1 + 10 * rnd())},${Math.round(v * 0.42 * 10) / 10}`);
      }
    }
    return { pm: [{ name: "daily_busy_hour_pm_26_weeks.csv", data: rows.join("\n") }], trig: [{ name: "congestion_triggers.csv", data: "band,trigger_prb_pct\nB3,80\nB20,75" }], ev: [{ name: "events_calendar.csv", data: ["date,end_date,place,event"].concat(events.map((e) => e.join(","))).join("\n") }] };
  }

  /* ---------- analysis ---------- */
  // ISO 8601 week: Monday start, week 1 holds the first Thursday
  const isoWk = (t) => { const d = new Date(t); const day = (d.getUTCDay() + 6) % 7; const th = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day + 3); const y = new Date(th).getUTCFullYear(); const w1 = Date.UTC(y, 0, 4), w1d = (new Date(w1).getUTCDay() + 6) % 7; return { y, w: 1 + Math.round((th - (w1 - w1d * DAY + 3 * DAY)) / WEEK) }; };
  const wkLabel = (t) => `W${isoWk(t + TK.ran.zone() * 60000).w}`;
  const wkY = (t, ref) => { const z = TK.ran.zone() * 60000, a = isoWk(t + z); return a.y !== isoWk(ref + z).y ? `W${a.w} ${a.y}` : `W${a.w}`; };
  const wkIso = (t) => { const a = isoWk(t + TK.ran.zone() * 60000); return `${a.y}-W${String(a.w).padStart(2, "0")}`; };
  const qOf = (t) => { const d = new Date(t + TK.ran.zone() * 60000); return `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}`; };
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const trigDef = o.trigDef > 0 ? o.trigDef : 80, horizon = o.hor > 0 ? o.hor : 52, lead = o.lead >= 0 ? o.lead : 8;
    if (!(F.pm || []).length) ctx.fail("Busy-hour PM is needed: every date is read from your own load.", [{ what: "Hourly PM, six months or more", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME): PRB use, active users and volume per cell and band; hourly, or a daily busy-hour report." }]);
    ctx.step(0, "run");
    // PM: hourly (busy hour picked per cell, time-consistent) or daily busy-hour rows
    const files = await TK.ran.expand(ctx, F.pm); const ds = await TK.ran.loadPm(ctx, files);
    const cPrb = ds.counters.find((c) => /prb|resource.?block|util/i.test(c)), cUsers = ds.counters.find((c) => /user/i.test(c)), cVol = ds.counters.find((c) => /vol|traffic|gb|mb/i.test(c));
    if (!cPrb) ctx.fail("No resource-block use counter was found.", [{ what: "PRB use per cell", how: "Add the busy-hour (or hourly) PRB utilisation per cell and band to the export." }]);
    const band = new Map(); for (const f of files) { try { const tb = await f.table(); const ci = tb.idx([/^(cell|cell[ _]?(id|name))$/i, /cell/i]), bi = tb.idx([/^(band|layer|carrier|freq[ _]?band)$/i]); if (ci >= 0 && bi >= 0) tb.rows.forEach((r) => band.set(TK.ran.cid(r[ci]), String(r[bi]).trim())); } catch (e) { /* XML: band from the trigger file or cell name */ } }
    const step = TK.median(ds.rows.slice(0, 2000).map((r) => r.dur)) || 3600; const daily = step >= 86400;
    ctx.step(0, "ok", `${ds.cells.size} cell(s), ${TK.fmt(ds.rows.length)} values, ${daily ? "daily busy-hour rows" : `${step / 60}-min intervals`}`);
    ctx.step(1, ds.gaps.total ? "warn" : "ok", ds.gaps.total ? `${ds.gaps.total} missing interval(s) on ${TK.uniq(ds.gaps.list.map((g) => g.obj)).length} cell(s): flagged, never filled` : "no gap");
    const trig = new Map(); for (const f of F.trig || []) { const tb = await f.table(); const bi = tb.idx([/band|layer/i]), ti = tb.idx([/trigger|threshold|limit|prb/i]); if (bi >= 0 && ti >= 0) tb.rows.forEach((r) => trig.set(String(r[bi]).trim(), TK.num(r[ti]))); }
    // events: days excluded from the fit, per place (cell, site or everywhere)
    const events = []; for (const f of F.ev || []) { const tb = await f.table(); const di = tb.idx([/^(date|start|from|start[ _]?date)$/i, /date|start/i]), ei = tb.idx([/end|to|until/i]), pi = tb.idx([/place|site|cell|area|location/i]), ni = tb.idx([/event|name|description/i]); tb.rows.forEach((r) => { const a = TK.parseTime(r[di]); if (!Number.isFinite(a)) return; const b = ei >= 0 && ei !== di && Number.isFinite(TK.parseTime(r[ei])) ? TK.parseTime(r[ei]) : a; events.push({ from: a, to: b + DAY - 1, place: pi >= 0 ? String(r[pi]).trim() : "", name: ni >= 0 ? String(r[ni]).trim() : "event" }); }); }
    const off = TK.ran.zone();
    const rx = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const hits = (cell, site, t) => events.filter((e) => t >= e.from - DAY / 2 && t <= e.to + DAY / 2 && (!e.place || new RegExp(`(^|\\D)(${rx(cell)}|${rx(site)})(\\D|$)`).test(e.place)));
    // per cell: one busy-hour value per day
    const per = new Map(); for (const r of ds.rows) { if (r.counter !== cPrb || !Number.isFinite(r.value)) continue; let e = per.get(r.obj); if (!e) per.set(r.obj, (e = [])); e.push(r); }
    const lastDay = TK.ran.day(ds.to, off);
    const cells = [];
    for (const [cell, rs] of per) {
      let dvals;
      if (daily) dvals = rs.map((r) => ({ t: TK.ran.day(r.t, off), v: r.value }));
      else { const byH = TK.groupBy(rs, (r) => new Date(r.t + off * 60000).getUTCHours()); const bh = Array.from(byH.entries()).sort((a, b) => TK.mean(b[1].map((x) => x.value)) - TK.mean(a[1].map((x) => x.value)))[0][0]; dvals = rs.filter((r) => new Date(r.t + off * 60000).getUTCHours() === bh).map((r) => ({ t: TK.ran.day(r.t, off), v: r.value })); }
      dvals.sort((a, b) => a.t - b.t);
      const site = String(cell).slice(0, -1); const ev = dvals.map((d) => hits(cell, site, d.t).length > 0);
      const b = band.get(TK.ran.cid(cell)) || ""; const T = trig.has(b) ? trig.get(b) : trigDef;
      // weekly busy-hour level without event days; trend over weeks; residual spread gives the band
      const wk = new Map(); dvals.forEach((d, i) => { if (ev[i]) return; const w = -Math.floor(Math.round((lastDay - d.t) / DAY) / 7); const e = wk.get(w) || []; e.push(d.v); wk.set(w, e); });
      const weeks = Array.from(wk.entries()).filter(([, vs]) => vs.length >= 3).map(([w, vs]) => ({ w: w - 3 / 7, v: TK.mean(vs) })).sort((a, b) => a.w - b.w);
      const lr = TK.linreg(weeks.map((x) => x.w), weeks.map((x) => x.v)); const n = weeks.length;
      const res = weeks.map((x) => x.v - (lr.intercept + lr.slope * x.w)); const s = Math.sqrt(TK.sum(res.map((r) => r * r)) / Math.max(1, n - 2));
      const mx = TK.mean(weeks.map((x) => x.w)), sxx = TK.sum(weeks.map((x) => (x.w - mx) ** 2));
      const z = n >= 26 ? 1.645 : 1.645 * Math.sqrt(26 / Math.max(n, 4));   // shorter history, wider band
      const fc = (w) => lr.intercept + lr.slope * w, half = (w) => z * s * Math.sqrt(1 + 1 / n + ((w - mx) ** 2) / (sxx || 1));
      const tooShort = n < 4, now = fc(0), crossW = (f) => { if (tooShort) return Infinity; for (let w = 0; w <= horizon; w += 0.25) if (f(w) >= T) return w; return Infinity; };
      const at = crossW(fc), early = crossW((w) => fc(w) + half(w)), late = crossW((w) => fc(w) - half(w));
      const spikes = dvals.filter((d, i) => ev[i] && d.v >= T);
      const overNow = weeks.length && weeks[weeks.length - 1].v >= T;
      cells.push({ cell, site, band: b, T, n, slope: lr.slope, now, s, at, early, late, overNow, short: n < 26, tooShort, spikes, dvals, ev, weeks, fc, half, planned: events.filter((e) => e.from > lastDay && (!e.place || new RegExp(`(^|\\D)(${rx(cell)}|${rx(site)})(\\D|$)`).test(e.place))) });
    }
    ctx.step(2, "ok", daily ? "values are busy-hour figures already (daily report)" : "busy hour per cell: its time-consistent busiest hour");
    ctx.step(3, "ok", `${events.length} event(s) in the calendar: ${TK.sum(cells.map((c) => c.ev.filter(Boolean).length))} cell-day(s) kept out of the trend`);
    const list = cells.filter((c) => c.overNow || Number.isFinite(c.at)).sort((a, b) => (a.overNow ? -1 : 0) - (b.overNow ? -1 : 0) || a.at - b.at);
    const eventOnly = cells.filter((c) => c.spikes.length && !c.overNow && !Number.isFinite(c.at));
    ctx.step(4, "ok", `trend fitted on ${TK.uniq(cells.map((c) => c.n)).length > 1 ? `${Math.min(...cells.map((c) => c.n))}–${Math.max(...cells.map((c) => c.n))}` : cells[0] ? cells[0].n : 0} weeks per cell${cells.some((c) => c.short) ? `; ${cells.filter((c) => c.short).length} cell(s) with under 26 weeks: band widened` : ""}`);
    ctx.step(5, "ok", `${list.length} cell(s) reach their trigger within ${horizon} weeks${eventOnly.length ? `; ${eventOnly.length} spike only for events, kept off the list` : ""}`);
    list.forEach((c) => { c.date = c.overNow ? lastDay : lastDay + c.at * WEEK; c.by = c.date - lead * WEEK; c.q = qOf(Math.max(c.by, lastDay)); });
    return { cells, list, eventOnly, tooShort: cells.filter((c) => c.tooShort).length, lastDay, horizon, lead, trigDef, trig: Array.from(trig.entries()), events, off, cPrb };
  }

  /* ---------- visuals ---------- */
  const loc = (t) => new Date(t + TK.ran.zone() * 60000), iso = (t) => loc(t).toISOString().slice(0, 10);
  const dstr = (t) => loc(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
  function fcSvg(res, c, w) {
    const past = c.weeks.slice(-26), fut = Math.min(res.horizon, Math.max(20, Number.isFinite(c.at) ? Math.ceil(c.at) + 6 : 20)); const xs = past.map((p) => p.w).concat(Array.from({ length: fut }, (_, i) => past[past.length - 1].w + i + 1));
    const xl = xs.map((x) => wkLabel(res.lastDay + x * WEEK));
    const hist = past.map((p) => p.v).concat(Array(fut).fill(NaN)), fline = xs.map((x) => (x >= 0 || x === past[past.length - 1].w ? c.fc(x) : NaN));
    const up = xs.map((x) => (x > 0 ? c.fc(x) + c.half(x) : NaN)), lo = xs.map((x) => (x > 0 ? c.fc(x) - c.half(x) : NaN));
    const ci = Number.isFinite(c.at) ? xs.reduce((a, x, i) => (Math.abs(x - c.at) < Math.abs(xs[a] - c.at) ? i : a), 0) : -1;
    return TK.viz.line([{ name: "busy-hour PRB use, weekly", values: hist, color: "var(--teal)" }, { name: "forecast", values: fline.map((v, i) => (i >= past.length - 1 ? v : NaN)), color: "var(--navy)", dash: true }, { name: "90 % range", values: up, color: "var(--muted)", dash: true, width: 1.5, noEnd: true }, { name: "90 % range, low", legend: false, values: lo, color: "var(--muted)", dash: true, width: 1.5, noEnd: true }], xl, { ylabel: `Cell ${c.cell}${c.band ? " · " + c.band : ""} · % PRB use`, limit: { v: c.T, label: `your congestion trigger ${c.T} %` }, ymin: Math.max(0, Math.floor(Math.min(...past.map((p) => p.v)) / 10) * 10 - 10), ymax: 100, marks: c.overNow ? [{ i: past.length - 1, v: past[past.length - 1].v, label: "over the trigger now", color: "var(--red)" }] : ci >= 0 ? [{ i: ci, v: c.T, label: `trigger crossed · ${wkLabel(res.lastDay + c.at * WEEK)}`, color: "var(--red)" }] : [], w: w || 760, h: 300 }).replace(/(text-anchor="middle" class="vl" style=")/g, "$1paint-order:stroke;stroke:var(--surface);stroke-width:5px;stroke-linejoin:round;");
  }
  function listSvg(res) {
    return TK.viz.bars(res.list.slice(0, 10).map((c) => ({ label: `Cell ${c.cell}${c.band ? " · " + c.band : ""}`, sub: c.overNow ? "over the trigger now" : `${wkLabel(c.date)} · ${dstr(c.date)}${c.short ? " · short history" : ""}`, value: c.overNow ? 0.3 : Math.max(0.3, c.at), text: c.overNow ? "now" : `${TK.fmt(c.at, 0)} weeks`, color: c.overNow || c.at <= res.lead ? "var(--red)" : c.at <= 26 ? "var(--amber)" : "var(--teal)", tag: c.overNow ? "UPGRADE NOW" : `order by ${iso(Math.max(c.by, res.lastDay))}`, tagColor: "var(--navy)" })), { max: res.horizon, lw: 240, vw: 92, tagw: 170 });
  }
  function spikeSvg(c) {
    const vals = c.dvals.map((d) => d.v), xl = c.dvals.map((d) => loc(d.t).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }));
    const marks = c.dvals.map((d, i) => (c.ev[i] && d.v >= c.T ? { i, v: d.v, label: "event", color: "var(--purple)" } : null)).filter(Boolean).slice(0, 3);
    return TK.viz.line([{ name: `cell ${c.cell} · daily busy hour`, values: vals, color: "var(--teal)" }], xl, { ylabel: "% PRB use", limit: { v: c.T, label: `trigger ${c.T} %` }, ymin: 0, ymax: 100, marks, h: 250 }).replace(/(text-anchor="middle" class="vl" style=")/g, "$1paint-order:stroke;stroke:var(--surface);stroke-width:5px;stroke-linejoin:round;");
  }
  function render(res, el) {
    const first = res.list.find((c) => !c.overNow) || res.list[0];
    el.append(TK.ui.tiles([
      { k: "Next to fill up", v: first ? `Cell ${first.cell}` : "None", d: first ? (first.overNow ? "over the trigger now" : `${wkLabel(first.date)} · in ${TK.fmt(first.at, 0)} weeks`) : `within ${res.horizon} weeks`, state: first ? "bad" : "good" },
      { k: "On the list", v: String(res.list.length), d: `reach the trigger within ${res.horizon} weeks`, state: res.list.length ? "warn" : "good" },
      { k: "Over now", v: String(res.list.filter((c) => c.overNow).length), d: "already past the trigger", state: res.list.some((c) => c.overNow) ? "bad" : "good" },
      { k: "Event spikes", v: String(res.eventOnly.length), d: "kept off the list", state: "info" },
    ]));
    const ls = listSvg(res); el.appendChild(cardT("Upgrade list, in date order", ls, { svg: ls, png: "Upgrade_List", src: `weeks to the trigger · order-by date set ${res.lead} weeks ahead` }));
    if (first) { const fs = fcSvg(res, first); el.appendChild(cardT(`Cell ${first.cell} · forecast`, fs, { svg: fs, png: `Forecast_${first.cell}`, src: `${first.n} weeks of history, events removed`, note: `Crosses ${first.T} % in ${wkLabel(first.date)} (${dstr(first.date)}), between ${Number.isFinite(first.early) ? wkY(res.lastDay + first.early * WEEK, res.lastDay) : "now"} and ${Number.isFinite(first.late) ? wkY(res.lastDay + first.late * WEEK, res.lastDay) : `beyond ${res.horizon} weeks`} at 90 % confidence.${first.planned.length ? ` Planned on this site: ${first.planned.map((e) => `${e.name} ${dstr(e.from)}`).join("; ")}.` : ""}` })); }
    const ev = res.eventOnly[0]; if (ev) { const ss = spikeSvg(ev); el.appendChild(cardT(`Cell ${ev.cell} · spikes only for events`, ss, { svg: ss, png: `Event_Spikes_${ev.cell}`, src: "event days from your calendar, kept out of the trend", note: `${ev.spikes.length} day(s) over the trigger, all on calendar events; the trend stays at ${TK.fmt(ev.now, 0)} %: no upgrade.` })); }
    el.appendChild(cardT("Every cell on the list", TK.ui.table(["Cell", "Band", "Trigger", "Busy hour now", "Growth", "Crosses", "90 % range", "Order by", "History"], res.list.map((c) => [c.cell, c.band || "–", `${c.T} %`, `${TK.fmt(c.now, 1)} %`, `${c.slope >= 0 ? "+" : "−"}${TK.fmt(Math.abs(c.slope), 2)} pt/week`, c.overNow ? "now" : `${wkLabel(c.date)} · ${dstr(c.date)}`, c.overNow ? "–" : `${Number.isFinite(c.early) ? wkY(res.lastDay + c.early * WEEK, res.lastDay) : "now"} to ${Number.isFinite(c.late) ? wkY(res.lastDay + c.late * WEEK, res.lastDay) : "later"}`, c.overNow ? "now" : iso(Math.max(c.by, res.lastDay)), `${c.n} wk${c.short ? " · band widened" : ""}`]))));
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-07", name: "Capacity Forecast", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Tells you when each cell will be full, from the way its busy hour has grown so far. The upgrade list comes in date order, with the last day on which each upgrade can be ordered.",
    intro: "Load six months of load figures for each cell, the level at which you call a cell congested, and a calendar of events. The tool draws a straight line through the weekly busy-hour values, leaves out the event days, and reads where the line reaches your level.",
    inputs: [
      { id: "pm", name: "Load counters, 6 months or more", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV: time, cell, band and resource block use in percent, every hour or one busy-hour value a day", accept: ".csv,.xlsx,.xml,.zip,.gz,.txt" },
      { id: "trig", name: "Congestion trigger", get: "Your capacity policy", fmt: "CSV: band, level in percent of resource blocks", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "ev", name: "Events calendar", get: "Marketing and operations", fmt: "CSV or Excel: date, end date, site or cell, event. An empty place means the whole network.", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "trigDef", name: "Default trigger", get: "Your capacity policy", fmt: "Used for a band that has no level of its own in the file.", field: { type: "number", value: 80, unit: "%", step: 1, min: 10, sample: true } },
      { id: "hor", name: "Horizon", get: "Your planning cycle", fmt: "How far ahead the line is followed.", field: { type: "number", value: 52, unit: "weeks", step: 4, min: 4, sample: true } },
      { id: "lead", name: "Upgrade lead time", get: "Your supply chain", fmt: "Time from the order until the upgrade carries traffic.", field: { type: "number", value: 8, unit: "weeks", step: 1, min: 0, sample: true } },
    ],
    steps: ["Integrity check", "Gaps flagged", "Busy hour per cell", "Event days left out", "Trend fitted", "Date with its range"],
    miss: "A cell with less than 26 weeks of data still gets a date, with a wider range. Under four usable weeks no date is given. Without an events calendar, a match or a concert counts like any other day.",
    sample, run: runTidy, render: renderTidy,
    who: "For capacity planners and the people who sign the upgrade budget.",
    limits: ["The forecast is a straight line. A new tariff, a new site nearby or a new housing area will bend it.", "The range covers the scatter of the past weeks around the line, with 90 % probability. It does not cover a change of trend.", "A week counts when it holds at least three days without an event.", "Site numbers are read from the cell name without its last character, to match the places in the events calendar."],
    sources: [["ISO 8601", "https://www.iso.org/iso-8601-date-and-time-format.html", "the numbering of weeks"], "The dates come from linear regression with a prediction interval."],
    facts: (r) => { const w = r.list.find((c) => !c.overNow), L = (f) => r.list.filter(f), at = (x) => (Number.isFinite(x) ? iso(r.lastDay + x * WEEK) : ""); return { cells: r.cells.length, over_now: L((c) => c.overNow).map((c) => c.cell).sort().join(", "), next_cell: w ? w.cell : "", next_date: w ? iso(w.date) : "", next_growth_pt_week: w ? w.slope : 0, next_earliest: w ? at(w.early) : "", next_latest: w ? at(w.late) : "", order_by: w ? iso(w.by) : "", on_list: r.list.length, dates: L((c) => !c.overNow).map((c) => `${c.cell} ${iso(c.date)}`).sort().join("; "), events_only: r.eventOnly.map((c) => c.cell).sort().join(", ") }; },
    verdict: (r) => {
      const o = r.list.filter((c) => c.overNow), w = r.list.find((c) => !c.overNow), n = r.list.length - o.length, names = o.slice(0, 4).map((c) => c.cell).join(", ") + (o.length > 4 ? ` and ${o.length - 4} more` : ""), sh = r.tooShort ? ` ${r.tooShort} cell${r.tooShort === 1 ? " has" : "s have"} too few weeks for a date.` : "";
      const a = o.length ? `${o.length === 1 ? "Cell" : "Cells"} <b>${names}</b> ${o.length === 1 ? "is" : "are"} over the congestion level already. ` : "";
      if (!w) return `${a}${o.length ? "No other" : "No"} cell reaches its congestion level in the next ${r.horizon} weeks.${sh}`;
      return `${a}${n} ${o.length ? "more " : ""}cell${n === 1 ? "" : "s"} will get there within ${r.horizon} weeks, first <b>cell ${w.cell} around ${dstr(w.date)}</b>. ${w.by <= r.lastDay ? "With your lead time, that upgrade should have been ordered already." : `To be in time, order that upgrade by ${dstr(w.by)}.`}${sh}`;
    },
    deliver: [
      { name: "Upgrade_List_By_Date", fmt: ["xlsx"], desc: "Each cell with its level today, growth, date, range and order-by date.", make: async (res) => xlsxT([{ name: "Upgrade list", headers: ["Order", "Cell", "Band", "Trigger (%)", "Busy hour now (%)", "Growth (pt/week)", "Crosses (week)", "Crosses (date)", "Earliest (90 %)", "Latest (90 %)", "Order by", "Weeks of history"], rows: res.list.map((c, i) => [i + 1, c.cell, c.band, c.T, r1(c.now), Math.round(c.slope * 100) / 100, c.overNow ? "now" : wkIso(c.date), iso(c.date), c.overNow ? "" : Number.isFinite(c.early) ? iso(res.lastDay + c.early * WEEK) : "now", c.overNow ? "" : Number.isFinite(c.late) ? iso(res.lastDay + c.late * WEEK) : `beyond ${res.horizon} weeks`, iso(Math.max(c.by, res.lastDay)), c.n]) }, { name: "Kept off the list", headers: ["Cell", "Reason", "Days over the trigger", "Trend now (%)"], rows: res.eventOnly.map((c) => [c.cell, "spikes only on calendar events", c.spikes.length, r1(c.now)]) }], { title: "Upgrade list" }) },
      { name: "Cell_Forecasts", fmt: ["png", "pdf"], desc: "The curve of each cell on the list with its forecast and range.", make: async (res, f) => { const cs = res.list.filter((c) => !c.overNow).concat(res.list.filter((c) => c.overNow)); if (!cs.length) return { filename: TK.fileName("Cell_Forecasts", f), data: f === "png" ? (await pngT(listSvg(res), "png", 2)).bytes : await docT({ title: "Cell forecasts", subtitle: "No cell reaches its trigger", meta: TK.reportMeta(TK.S.ctx), blocks: [{ p: "No cell crosses its trigger within the horizon." }] }, "pdf") }; if (f === "png") return { filename: TK.fileName(`Forecast_${cs[0].cell}`, "png"), data: (await pngT(fcSvg(res, cs[0]), "png", 2)).bytes }; return { filename: TK.fileName("Cell_Forecasts", "pdf"), data: await docT({ title: "Cell forecasts", subtitle: `${cs.length} cell(s) reaching their trigger within ${res.horizon} weeks`, meta: TK.reportMeta(TK.S.ctx), blocks: cs.flatMap((c) => [{ h: `Cell ${c.cell}${c.band ? " · " + c.band : ""}`, level: 2 }, { svg: fcSvg(res, c), caption: c.overNow ? "Over the trigger now" : `Crosses ${c.T} % in ${wkLabel(c.date)} (${dstr(c.date)}); 90 % range ${Number.isFinite(c.early) ? wkY(res.lastDay + c.early * WEEK, res.lastDay) : "now"} to ${Number.isFinite(c.late) ? wkY(res.lastDay + c.late * WEEK, res.lastDay) : "later"}` }]) }, "pdf") }; } },
      { name: "Quarterly_Budget_View", fmt: ["xlsx"], desc: "Upgrades for each quarter. Type your cost once and the spending fills in.", make: async (res) => { const qs = Array.from(TK.groupBy(res.list, (c) => c.q)).sort((a, b) => a[0].localeCompare(b[0])); const rows = qs.map(([q, cs], i) => [q, cs.length, cs.map((c) => c.cell).join(", "), { f: `B${i + 3}*$B$1` }]); return xlsxT([{ name: "Budget per quarter", headers: ["Cost per upgrade (your figure)", "", "enter your own cost in B1; spend fills in", ""], rows: [["Quarter (order by)", "Upgrades", "Cells", "Spend"]].concat(rows) }], { title: "Quarterly budget view" }); } },
    ],
    money: { terms: [{ id: "a", label: "Upgrades deferred or avoided" }, { id: "b", label: "Cost per upgrade" }, { id: "c", label: "Congested hours prevented" }, { id: "d", label: "Revenue per hour" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per budget cycle", note: "The price of an upgrade and the revenue of an hour are yours. An upgrade that moves to a later quarter counts as deferred." },
    tech: [
      "When the yearly budget is due and the capacity part needs dates that can be defended.",
      "Before ordering radio units with a long delivery time, to see which cells cannot wait.",
      "When a cell looks full after a concert, to see that its normal load is far from the limit.",
      "To compare two budget rounds: run it again with new data and see which dates moved.",
    ],
  });
  const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : "");
})();
