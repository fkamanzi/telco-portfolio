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
/* OP-08 Acceptance Check */
(function () {
  const H = 3600000, DAY = 86400000;
  const SITES = Array.from({ length: 16 }, (_, i) => 7101 + i);
  const OLD = (s, k) => `${s}${"ABCL"[k]}`, NEW = (s, k) => `N${s}${k + 1}`;

  /* ---------- sample: a vendor swap on cluster 7, 64 cells, two weeks before and after, illustrative ---------- */
  function sample() {
    const rnd = TK.rng(808), tz = 120, L = (y, m, d, h) => Date.UTC(y, m, d, h || 0) - tz * 60000;
    const b0 = L(2026, 8, 11), b1 = L(2026, 8, 25), a0 = L(2026, 8, 25, 6), a1 = L(2026, 9, 11);
    const HO_LOSS = { N71034: 0.034, N71082: 0.029, N71123: 0.025 };   // handover success lost after cutover, worse at busy hours
    const QUIET = "N71163", NEAR = "N71142", OUT = { cell: "N71061", t: L(2026, 9, 2, 14) }, GAP = { site: 7105, from: L(2026, 8, 17, 3), to: L(2026, 8, 17, 6) };
    const cells = [];
    SITES.forEach((s, si) => [0, 1, 2, 3].forEach((k) => cells.push({ site: s, old: s === 7116 && k === 3 ? "" : OLD(s, k), nw: NEW(s, k), w: k === 3 ? 0.5 + ((si * 7) % 30) / 100 : 0.6 + ((si * 37 + k * 23) % 60) / 100 })));
    const st = (x) => { const f = Math.floor(x); return f + (rnd() < x - f ? 1 : 0); };
    const gen = (c, t, after) => {
      const hl = new Date(t + tz * 60000), wd = hl.getUTCDay(), wk = wd === 0 || wd === 6 ? 0.85 : 1;
      const l = Math.min(1.25, TK.ran.diurnal(hl.getUTCHours()) * c.w * wk * (0.93 + 0.14 * rnd()));
      if (after && c.nw === OUT.cell && t === OUT.t) return { rrcA: 0, rrcS: 0, eA: 0, eS: 0, rel: 0, drp: 0, hoA: 0, hoS: 0, vol: 0, act: 0, av: 0, un: 3600 };
      const rrcA = st(680 * l + 3), rrcS = rrcA - st(rrcA * (after ? 0.0032 : 0.004) * (0.8 + 0.4 * rnd()));
      const eA = st(620 * l + 3), eS = eA - st(eA * (after ? 0.0036 : 0.0045) * (0.8 + 0.4 * rnd()));
      const rel = st(600 * l + 3), drp = st(rel * (after ? (c.nw === NEAR ? 0.0053 : 0.004) : 0.0045) * (0.8 + 0.4 * rnd()));
      const hoA = st((c.nw === QUIET ? 0.005 : 1) * (240 * l + 2));
      const pH = after ? (HO_LOSS[c.nw] ? 0.9905 - HO_LOSS[c.nw] * (0.55 + 0.9 * Math.min(1, l)) : 0.9905) : 0.9895;
      const hoS = hoA - Math.min(hoA, st(hoA * (1 - pH) * (0.8 + 0.4 * rnd())));
      const vol = Math.round(2900 * l * 10) / 10, thp = 26 * (after ? 1.08 : 1) * (1 - 0.42 * Math.min(1, l)) * (0.9 + 0.2 * rnd());
      return { rrcA, rrcS, eA, eS, rel, drp, hoA, hoS, vol, act: Math.max(1, Math.round((vol * 8) / thp)), av: 3600, un: 0 };
    };
    // before: the outgoing vendor's OSS, one 3GPP XML file per hour for the cluster
    const CA = ["rrc_conn_att", "rrc_conn_succ", "erab_estab_att", "erab_estab_succ", "erab_rel_total", "erab_rel_abnormal", "ho_exec_att", "ho_exec_succ", "dl_vol_mbytes", "dl_active_time_s", "cell_avail_s", "cell_unavail_s"];
    const xmls = [];
    for (let t = b0; t < b1; t += H) {
      const els = SITES.filter((s) => !(s === GAP.site && t >= GAP.from && t < GAP.to)).map((s) => ({ dn: `SubNetwork=RAN,ManagedElement=${s}`, sw: "A-21.4", cells: cells.filter((c) => c.site === s && c.old).map((c) => { const g = gen(c, t, false); return { ldn: `SubNetwork=RAN,ManagedElement=${s},EUtranCell=${c.old}`, vals: { rrc_conn_att: g.rrcA, rrc_conn_succ: g.rrcS, erab_estab_att: g.eA, erab_estab_succ: g.eS, erab_rel_total: g.rel, erab_rel_abnormal: g.drp, ho_exec_att: g.hoA, ho_exec_succ: g.hoS, dl_vol_mbytes: g.vol, dl_active_time_s: g.act, cell_avail_s: g.av, cell_unavail_s: g.un } }; }) }));
      xmls.push({ name: TK.ran.xmlName(t, 3600, tz, "C7_before"), data: TK.ran.xml({ t, gran: 3600, tz, vendor: "Vendor A", elements: els, counters: CA }) });
    }
    // after: the incoming vendor's OSS, one wide CSV in local time without a zone, new cell names
    const p2 = (n) => String(n).padStart(2, "0"), lt = (t) => { const d = new Date(t + tz * 60000); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())} ${p2(d.getUTCHours())}:00`; };
    const csv = ["time,cell,rrc_setup_attempts,rrc_setup_success,bearer_setup_attempts,bearer_setup_success,releases_all,drops_abnormal,ho_attempts,ho_success,dl_volume_mb,dl_active_s,avail_s,unavail_s"];
    for (let t = a0; t < a1; t += H) for (const c of cells) { const g = gen(c, t, true); csv.push(`${lt(t)},${c.nw},${g.rrcA},${g.rrcS},${g.eA},${g.eS},${g.rel},${g.drp},${g.hoA},${g.hoS},${g.vol},${g.act},${g.av},${g.un}`); }
    const crit = ["KPI,Vendor,Formula,Unit,Better,Rule",
      "Accessibility · bearer setup success,Vendor A,100*erab_estab_succ/erab_estab_att,%,higher,>= 99.0 and before - 0.2",
      "Accessibility · bearer setup success,Vendor B,100*bearer_setup_success/bearer_setup_attempts,%,higher,>= 99.0 and before - 0.2",
      "Retainability · drop rate,Vendor A,100*erab_rel_abnormal/erab_rel_total,%,lower,<= 0.8 and before + 0.1",
      "Retainability · drop rate,Vendor B,100*drops_abnormal/releases_all,%,lower,<= 0.8 and before + 0.1",
      "Throughput · user downlink,Vendor A,8*dl_vol_mbytes/dl_active_time_s,Mbit/s,higher,before - 5 %",
      "Throughput · user downlink,Vendor B,8*dl_volume_mb/dl_active_s,Mbit/s,higher,before - 5 %",
      "Mobility · handover success,Vendor A,100*ho_exec_succ/ho_exec_att,%,higher,>= 98.0 and before - 0.5",
      "Mobility · handover success,Vendor B,100*ho_success/ho_attempts,%,higher,>= 98.0 and before - 0.5",
      "Availability,Vendor A,100*cell_avail_s/(cell_avail_s+cell_unavail_s),%,higher,>= 99.5",
      "Availability,Vendor B,100*avail_s/(avail_s+unavail_s),%,higher,>= 99.5"].join("\n");
    const map = ["old_cell,new_cell,cluster,site"].concat(cells.map((c) => `${c.old},${c.nw},Cluster 7,${c.site}`)).join("\n");
    return { pmB: [{ name: "cluster7_before_swap_pm_hourly.zip", data: TK.zip.write(xmls) }], pmA: [{ name: "cluster7_after_swap_pm_hourly.csv", data: csv.join("\n") }], crit: [{ name: "acceptance_criteria.csv", data: crit }], map: [{ name: "cluster7_cell_map_old_to_new.csv", data: map }] };
  }

  /* ---------- criteria ---------- */
  // rule text: "≥ 99", "<= 0.8", "before − 0.5" (points), "before − 5 %" (relative), "within 0.3", joined with "and"
  const parseRule = (s) => {
    const out = { abs: NaN, rel: null, ok: false, op: "", bad: [] };
    String(s || "").replace(/≥/g, ">=").replace(/≤/g, "<=").replace(/[−–]/g, "-").split(/\band\b|;|&/i).forEach((p) => {
      p = p.trim(); let m; if (!p) return;
      if ((m = /^(>=|=>|>|<=|=<|<)\s*(-?[\d.]+)/.exec(p))) { out.abs = Number(m[2]); out.op = m[1][0] === "<" || m[1] === "=<" ? "lower" : "higher"; out.ok = true; }
      else if ((m = /before\s*([+-])\s*([\d.]+)\s*(%|pts?|points?)?/i.exec(p))) { out.rel = { sign: m[1] === "+" ? 1 : -1, x: Number(m[2]), pct: m[3] === "%" }; out.ok = true; }
      else if ((m = /(within|no worse than|tolerance|degradation)\D*([\d.]+)\s*(%|pts?|points?)?/i.exec(p))) { out.rel = { sign: 0, x: Number(m[2]), pct: m[3] === "%" }; out.ok = true; }
      else if ((m = /^(-?[\d.]+)\s*(%)?$/.exec(p))) { out.abs = Number(m[1]); out.ok = true; }
      else out.bad.push(p);
    });
    return out;
  };
  const relText = (K) => (K.rel ? `before ${K.rel.sign > 0 || (!K.rel.sign && K.better === "lower") ? "+" : "−"} ${K.rel.x}${K.rel.pct ? " %" : K.unit === "%" ? " pt" : K.unit ? " " + K.unit : ""}` : "");
  const ruleText = (K) => [Number.isFinite(K.abs) ? `${K.better === "lower" ? "≤" : "≥"} ${K.abs}${K.unit ? (K.unit === "%" ? " %" : " " + K.unit) : ""}` : "", relText(K)].filter(Boolean).join(" and ").concat((K.bad || []).length ? ` (not applied: ${K.bad.join(", ")})` : "") || "no rule";
  const bound = (K, vb) => {
    const hi = K.better !== "lower", bs = [];
    if (Number.isFinite(K.abs)) bs.push(K.abs);
    if (K.rel && Number.isFinite(vb)) { const d = K.rel.pct ? (Math.abs(vb) * K.rel.x) / 100 : K.rel.x; const sg = K.rel.sign || (hi ? -1 : 1); bs.push(vb + sg * d); }
    return bs.length ? (hi ? Math.max(...bs) : Math.min(...bs)) : NaN;
  };
  async function readCriteria(ctx, files) {
    const K = [];
    for (const f of files) {
      const tb = await f.table(); const sh = TK.ran.sheet(tb);
      const ri = tb.idx([/^(rule|criterion|criteria|acceptance|acceptance[ _]?rule|pass[ _]?rule|condition)$/i, /rule|criteri/i]);
      const mi = tb.idx([/^(min|minimum)[ _]?(samples?|attempts?|count)?$/i, /min.*(sampl|attempt)/i]), toi = tb.idx([/^(tolerance|max[ _]?degradation|delta)$/i]);
      sh.filter((v) => v.error).forEach((v) => ctx.log(`${f.name} row ${v.row}: formula not read (${v.error})`, "w"));
      for (const v of sh.filter((x) => !x.error)) {
        const r = tb.rows[v.row - 2] || []; let k = K.find((x) => x.name.toLowerCase() === v.kpi.toLowerCase());
        if (!k) K.push((k = { name: v.kpi, variants: [], rule: "", unit: v.unit, better: v.better, target: NaN, tol: NaN, minS: NaN }));
        k.variants.push(v);
        if (!k.rule && ri >= 0 && String(r[ri] || "").trim()) k.rule = String(r[ri]).trim();
        if (!Number.isFinite(k.target) && Number.isFinite(v.target)) k.target = v.target;
        if (!Number.isFinite(k.tol) && toi >= 0 && Number.isFinite(TK.num(r[toi]))) k.tol = TK.num(r[toi]);
        if (!Number.isFinite(k.minS) && mi >= 0 && Number.isFinite(TK.num(r[mi]))) k.minS = TK.num(r[mi]);
        if (!k.unit && v.unit) k.unit = v.unit;
      }
    }
    for (const k of K) {
      const p = parseRule(k.rule); k.abs = p.abs; k.rel = p.rel; k.bad = p.bad;
      if (p.op && p.op !== k.better) { ctx.log(`${k.name}: the rule "${k.rule}" decides that ${p.op} is better`, "w"); k.better = p.op; }
      p.bad.forEach((b) => ctx.log(`${k.name}: this part of the rule could not be read and is not applied: "${b}"`, "w"));
      if (!Number.isFinite(k.abs) && Number.isFinite(k.target)) k.abs = k.target;
      if (!k.rel && Number.isFinite(k.tol)) k.rel = { sign: 0, x: k.tol, pct: false };
      k.db = /^db/i.test(k.unit || ""); k.ruleText = ruleText(k);
    }
    return K;
  }
  const idsOf = (n, out) => { out = out || []; if (!n) return out; if (n.id && !out.includes(n.id)) out.push(n.id); idsOf(n.a, out); idsOf(n.b, out); return out; };
  const valOf = (a, v, K) => (!a ? NaN : v && v.parts ? TK.ran.val(a, v, K) : !a.iv ? NaN : K.db ? 10 * Math.log10(a.v / a.iv) : a.v / a.iv);
  const tcrit = (df) => 1.96 + 2.5 / df + 2 / (df * df);
  const welch = (x, y) => {
    const n1 = x.length, n2 = y.length; if (n1 < 3 || n2 < 3) return null;
    const m1 = TK.mean(x), m2 = TK.mean(y), v1 = TK.sum(x.map((v) => (v - m1) ** 2)) / (n1 - 1), v2 = TK.sum(y.map((v) => (v - m2) ** 2)) / (n2 - 1);
    const se2 = v1 / n1 + v2 / n2; if (!(se2 > 0)) return { t: m2 === m1 ? 0 : Infinity * Math.sign(m2 - m1), df: n1 + n2 - 2, sig: m2 !== m1 };
    const df = se2 ** 2 / ((v1 / n1) ** 2 / (n1 - 1) + (v2 / n2) ** 2 / (n2 - 1)); const t = (m2 - m1) / Math.sqrt(se2);
    return { t, df, sig: Math.abs(t) > tcrit(df) };
  };
  const fmtK = (v, K) => (Number.isFinite(v) ? TK.fmt(v, K.unit === "%" ? 2 : Math.abs(v) >= 100 ? 0 : 1) + (K.unit ? (K.unit === "%" ? " %" : " " + K.unit) : "") : "–");
  const fmtM = (v, K) => (Number.isFinite(v) ? TK.fmt(v, K.unit === "%" ? 2 : 1) + (K.unit === "%" ? " pt" : K.unit ? " " + K.unit : "") : "–");
  const firstCheck = (K) => (/hand|ho\b|mobil/i.test(K.name) ? "Compare neighbour relations and handover settings before and after the change for this cell" : /drop|retain|release/i.test(K.name) ? "Compare abnormal release causes before and after the change for this cell" : /access|setup|estab/i.test(K.name) ? "Compare setup failure causes before and after the change for this cell" : /thr|speed|rate/i.test(K.name) ? "Compare carrier configuration and load before and after the change for this cell" : /avail|outage/i.test(K.name) ? "Check alarms and outages on this cell in the after window" : "Compare this cell's configuration before and after the change");

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts;
    const minS = o.minS > 0 ? o.minS : 200, minDays = o.minDays > 0 ? Math.round(o.minDays) : 14, settle = o.settle >= 0 ? Math.round(o.settle) : 1;
    if (!(F.pmB || []).length || !(F.pmA || []).length) ctx.fail("PM from before and after the change is needed: every verdict compares the two.", [{ what: "PM before the change", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME): 3GPP XML or CSV, hourly or 15-min, two full weeks before the change." }, { what: "PM after the change", how: "Same KPIs from the same OSS or the new vendor's: two full weeks after the change." }]);
    if (!(F.crit || []).length) ctx.fail("Your acceptance criteria are needed: every pass and fail uses your own rules.", [{ what: "Acceptance criteria", how: "Table with KPI, vendor, formula on your counter names, unit, better (higher or lower) and rule, e.g. \">= 99 and before - 0.5\"." }]);
    ctx.step(0, "run");
    const filesB = await TK.ran.expand(ctx, F.pmB), filesA = await TK.ran.expand(ctx, F.pmA);
    const dB = await TK.ran.loadPm(ctx, filesB), dA = await TK.ran.loadPm(ctx, filesA);
    if (!dB.rows.length || !dA.rows.length) ctx.fail(`No PM values could be read from the ${!dB.rows.length ? "before" : "after"} files.`, [{ what: "PM in 3GPP XML or CSV", how: "A time column, a cell column and one column per counter; or 3GPP TS 32.435 XML." }]);
    const K = await readCriteria(ctx, F.crit);
    if (!K.length) ctx.fail("No KPI with a formula was found in the criteria.", [{ what: "Acceptance criteria with formulas", how: "Columns KPI and Formula (or Numerator and Denominator), plus Better and Rule." }]);
    const noRule = K.filter((k) => !Number.isFinite(k.abs) && !k.rel); noRule.forEach((k) => ctx.log(`${k.name}: no rule read from "${k.rule}"; shown, never passed or failed`, "w"));
    const off = TK.ran.zone();
    [["before", dB], ["after", dA]].forEach(([w, d]) => ctx.log(`${w}: ${d.perFile.length} file(s), ${TK.fmt(d.rows.length)} values, ${d.cells.size} cells, ${TK.uniq(Array.from(d.cells.values()).map((c) => c.vendor).filter(Boolean)).join(", ") || "vendor from counters"}`));
    ctx.step(0, "ok", `before ${TK.fmt(dB.rows.length)} values on ${dB.cells.size} cells · after ${TK.fmt(dA.rows.length)} on ${dA.cells.size}${dB.gaps.total + dA.gaps.total ? ` · ${dB.gaps.total + dA.gaps.total} missing interval(s)` : ""}`);

    // vendor per cell: from the file, or the vendor whose formulas all find their counters
    const vendors = TK.uniq(K.flatMap((k) => k.variants.map((v) => v.vendor)).filter(Boolean));
    const haveOf = (rows) => { const m = new Map(); for (const r of rows) { let s = m.get(r.obj); if (!s) m.set(r.obj, (s = new Set())); s.add(r.counter); } return m; };
    const hB = haveOf(dB.rows), hA = haveOf(dA.rows);
    const infer = (have) => { let best = "", bs = 0; for (const vn of vendors) { const n = K.filter((k) => k.variants.some((v) => v.vendor === vn && v.ids.every((id) => have.has(id)))).length; if (n > bs) { bs = n; best = vn; } } return best; };
    const metaFor = (d, h) => { const cache = new Map(); return (obj) => { if (!cache.has(obj)) { const c = d.cells.get(obj) || {}; cache.set(obj, { vendor: c.vendor || infer(h.get(obj) || new Set()), release: c.release || "" }); } return cache.get(obj); }; };
    const mB = metaFor(dB, hB), mA = metaFor(dA, hA);

    // step 1: cells mapped
    ctx.step(1, "run");
    const nB = new Map(Array.from(dB.cells.keys()).map((x) => [TK.ran.cid(x), x])), nA = new Map(Array.from(dA.cells.keys()).map((x) => [TK.ran.cid(x), x]));
    const scope = []; let mapped = false;
    for (const f of F.map || []) {
      const tb = await f.table(); const oi = tb.idx([/^(old|before|old[ _]?cell|old[ _]?name|source|from)$/i, /old|before|source/i]), ni = tb.idx([/^(new|after|new[ _]?cell|new[ _]?name|target|to)$/i, /new|after|target/i]);
      const ci = tb.idx([/^(cluster|area|region|project|zone)$/i, /cluster/i]), si = tb.idx([/^(site|site[ _]?(id|name)|node|enodeb|gnodeb)$/i]), c0 = tb.idx([/^(cell|cell[ _]?(id|name))$/i, /cell/i]);
      tb.rows.forEach((r) => {
        let ol = oi >= 0 ? String(r[oi] || "").trim() : "", nw = ni >= 0 ? String(r[ni] || "").trim() : "";
        if (oi < 0 && ni < 0 && c0 >= 0) ol = nw = String(r[c0] || "").trim();
        if (!ol && !nw) return; mapped = true;
        scope.push({ cell: nw || ol, old: ol, cluster: ci >= 0 ? String(r[ci] || "").trim() : "", site: si >= 0 ? String(r[si] || "").trim() : "", objB: ol ? nB.get(TK.ran.cid(ol)) : undefined, objA: nw ? nA.get(TK.ran.cid(nw)) : undefined, isNew: !ol });
      });
    }
    if (!mapped) {
      const keys = TK.uniq(Array.from(nB.keys()).concat(Array.from(nA.keys())));
      const both = keys.filter((k) => nB.has(k) && nA.has(k));
      if (!both.length) ctx.fail("Cell names before and after don't match, and no old-to-new map was given.", [{ what: "Cell list and old-to-new map", how: "Spreadsheet from the swap team: old cell, new cell, and cluster if you have it." }]);
      keys.forEach((k) => scope.push({ cell: nA.get(k) || nB.get(k), old: nB.has(k) ? nB.get(k) : "", cluster: "", site: "", objB: nB.get(k), objA: nA.get(k), isNew: !nB.has(k) }));
    }
    const missA = scope.filter((s) => !s.objA), noB = scope.filter((s) => !s.isNew && !s.objB);
    const outScope = Array.from(nA.keys()).filter((k) => !scope.some((s) => s.objA === nA.get(k)));
    ctx.step(1, scope.length ? "ok" : "bad", `${scope.length} cell(s) in scope${mapped ? " from your map" : " matched by name"}${scope.filter((s) => s.isNew).length ? ` · ${scope.filter((s) => s.isNew).length} new (absolute rules only)` : ""}${missA.length ? ` · ${missA.length} without PM after` : ""}${noB.length ? ` · ${noB.length} without PM before` : ""}${outScope.length ? ` · ${outScope.length} after-cell(s) outside the map left out` : ""}`);

    // step 2: weekdays and hours matched
    ctx.step(2, "run");
    const day = (t) => TK.ran.day(t, off), slot = (t) => { const d = new Date(t + off * 60000); return d.getUTCDay() * 24 + d.getUTCHours(); };
    const firstA = dA.from, settleEnd = settle > 0 ? day(firstA) + settle * DAY : firstA;
    const daysB = TK.uniq(dB.rows.map((r) => day(r.t))).sort((a, b) => a - b), daysA = TK.uniq(dA.rows.filter((r) => r.t >= settleEnd).map((r) => day(r.t))).sort((a, b) => a - b);
    const slotsB = new Set(dB.rows.map((r) => slot(r.t))), slotsA = new Set(dA.rows.filter((r) => r.t >= settleEnd).map((r) => slot(r.t)));
    const matched = Array.from(slotsB).filter((s) => slotsA.has(s)).length;
    const waiting = daysB.length < minDays || daysA.length < minDays;
    const dlab = (t) => new Date(t + off * 60000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
    const win = { b0: daysB[0], b1: daysB[daysB.length - 1], a0: daysA[0], a1: daysA[daysA.length - 1], nB: daysB.length, nA: daysA.length, settleEnd, firstA, matched, waiting, minDays, settle };
    ctx.step(2, waiting ? "warn" : "ok", `${matched} of 168 weekday-hour slots in both windows · before ${daysB.length} day(s) ${dlab(win.b0)}–${dlab(win.b1)} · after ${daysA.length} day(s) ${dlab(win.a0)}–${dlab(win.a1)}${settle ? `, ${settle} settling day(s) left out` : ""}${waiting ? ` · under ${minDays} days: verdict waits` : ""}`);

    // step 3: criteria applied, per cell, on matched slots only
    ctx.step(3, "run");
    const bucket = (t) => t;
    const cB = TK.ran.compute(dB.rows, K, mB, bucket), cA = TK.ran.compute(dA.rows.filter((r) => r.t >= settleEnd), K, mA, bucket);
    const cells = [];
    for (const s of scope) {
      const c = Object.assign({}, s, { r: {}, vB: s.objB ? mB(s.objB).vendor : "", vA: s.objA ? mA(s.objA).vendor : "" });
      for (const k of K) {
        const eb = s.objB && cB.get(s.objB) ? cB.get(s.objB)[k.name] : null, ea = s.objA && cA.get(s.objA) ? cA.get(s.objA)[k.name] : null;
        const r = { varB: eb ? eb.var : null, varA: ea ? ea.var : null, missB: eb ? eb.missing : [], missA: ea ? ea.missing : [] };
        const ok = (e) => e && Array.from(e.b.entries()).filter(([t, a]) => a.iv > 0);
        const ib = ok(eb) || [], ia = ok(ea) || [];
        const sB = new Set(ib.map(([t]) => slot(t))), sA = new Set(ia.map(([t]) => slot(t)));
        const both = s.isNew || !ib.length ? null : new Set(Array.from(sB).filter((x) => sA.has(x)));
        const keepB = ib.filter(([t]) => both && both.has(slot(t))), keepA = both ? ia.filter(([t]) => both.has(slot(t))) : ia;
        const aB = TK.ran.agg(keepB.map((x) => x[1])), aA = TK.ran.agg(keepA.map((x) => x[1]));
        r.vb = keepB.length ? valOf(aB, r.varB, k) : NaN; r.va = keepA.length ? valOf(aA, r.varA, k) : NaN;
        r.sb = r.varB && r.varB.parts ? aB.d : aB.iv; r.sa = r.varA && r.varA.parts ? aA.d : aA.iv; r.slots = both ? both.size : sA.size; r.keepA = keepA;
        const perDay = (arr, v) => Array.from(TK.groupBy(arr, ([t]) => day(t))).map(([d, xs]) => ({ d, v: valOf(TK.ran.agg(xs.map((x) => x[1])), v, k) })).filter((x) => Number.isFinite(x.v)).sort((a, b) => a.d - b.d);
        r.daysB = perDay(keepB, r.varB); r.daysA = perDay(keepA, r.varA);
        r.bound = bound(k, r.vb); const hi = k.better !== "lower";
        r.margin = Number.isFinite(r.va) && Number.isFinite(r.bound) ? (hi ? r.va - r.bound : r.bound - r.va) : NaN;
        const minK = Number.isFinite(k.minS) ? k.minS : minS, ratio = !!((r.varA && r.varA.parts) || (r.varB && r.varB.parts));
        const w = welch(r.daysB.map((x) => x.v), r.daysA.map((x) => x.v)); r.t = w; r.sig = !!(w && w.sig && (hi ? w.t < 0 : w.t > 0));
        if (!s.objA) { r.res = "fail"; r.why = "no PM after the change"; }
        else if (!Number.isFinite(k.abs) && !k.rel) { r.res = "na"; r.why = "no rule"; }
        else if (!Number.isFinite(r.va)) { r.res = "na"; r.why = r.missA.length ? `counters missing after: ${r.missA.join(", ")}` : "no value after the change"; }
        else if (ratio && r.sa < minK) { r.res = "na"; r.why = `${TK.fmt(r.sa)} samples after, under your minimum of ${TK.fmt(minK)}`; }
        else if (!Number.isFinite(k.abs) && !Number.isFinite(r.vb)) { r.res = "na"; r.why = s.isNew ? "new cell: rule is relative to before" : r.missB.length ? `counters missing before: ${r.missB.join(", ")}` : "no value before the change"; }
        else if (k.rel && ratio && Number.isFinite(r.vb) && r.sb < minK && !Number.isFinite(k.abs)) { r.res = "na"; r.why = `${TK.fmt(r.sb)} samples before, under your minimum of ${TK.fmt(minK)}`; }
        else { r.res = r.margin >= -1e-9 ? "pass" : "fail"; r.why = r.res === "pass" ? "" : `${fmtK(r.va, k)} against a bound of ${fmtK(r.bound, k)}`; }
        if (waiting && r.res !== "na") { r.final = r.res; r.res = "wait"; }
        c.r[k.name] = r;
      }
      const rs = K.map((k) => c.r[k.name]);
      c.verdict = rs.some((r) => r.res === "fail") ? "fail" : rs.some((r) => r.res === "wait") ? "wait" : rs.every((r) => r.res === "na") ? "na" : "pass";
      c.fails = K.filter((k) => c.r[k.name].res === "fail").map((k) => k.name); c.nas = K.filter((k) => c.r[k.name].res === "na").map((k) => k.name);
      cells.push(c);
    }
    const cnt = (x) => cells.flatMap((c) => K.map((k) => c.r[k.name].res)).filter((r) => r === x).length;
    ctx.step(3, cnt("fail") ? "bad" : waiting ? "warn" : "ok", `${K.length} criteria × ${cells.length} cells: ${cnt("pass")} pass, ${cnt("fail")} fail${cnt("na") ? `, ${cnt("na")} not assessed` : ""}${cnt("wait") ? `, ${cnt("wait")} waiting for the full window` : ""}`);

    // step 4: every fail explained with its counters and hours
    ctx.step(4, "run");
    const fails = [];
    for (const c of cells) for (const k of K) {
      const r = c.r[k.name]; if (!(r.res === "fail" || (r.res === "wait" && r.final === "fail")) || !c.objA) continue;
      const hi = k.better !== "lower", v = r.varA, pct = k.unit === "%";
      const hrs = r.keepA.map(([t, a]) => { const val = valOf(a, v, k); const w = v && v.parts ? a.d : 1; const sh = Number.isFinite(val) ? (hi ? r.bound - val : val - r.bound) * w / (pct ? 100 : 1) : 0; return { t, val, d: w, ex: sh }; });
      const worst = hrs.filter((x) => x.ex > 0).sort((a, b) => b.ex - a.ex).slice(0, 5);
      const byHour = Array(24).fill(0); hrs.forEach((x) => { if (x.ex > 0) byHour[new Date(x.t + off * 60000).getUTCHours()] += x.ex; });
      const sums = (rows, obj, ids, keep) => { const m = {}; ids.forEach((id) => (m[id] = 0)); for (const q of rows) if (q.obj === obj && m[q.counter] !== undefined && keep(q.t) && Number.isFinite(q.value)) m[q.counter] += q.value; return m; };
      const bset = new Set(r.daysB.length ? Array.from(new Set(r.keepA.map(([t]) => slot(t)))) : []);
      const idB = r.varB ? (r.varB.parts ? { n: idsOf(r.varB.parts.n), d: idsOf(r.varB.parts.d) } : { n: r.varB.ids, d: [] }) : { n: [], d: [] };
      const idA = v ? (v.parts ? { n: idsOf(v.parts.n), d: idsOf(v.parts.d) } : { n: v.ids, d: [] }) : { n: [], d: [] };
      const sB = c.objB ? sums(dB.rows, c.objB, idB.n.concat(idB.d), (t) => bset.has(slot(t))) : {}, sA = sums(dA.rows, c.objA, idA.n.concat(idA.d), (t) => t >= settleEnd && (!bset.size || bset.has(slot(t))));
      fails.push({ c, k, r, worst, byHour, extra: TK.sum(hrs.map((x) => Math.max(0, x.ex))), idB, idA, sB, sA, check: firstCheck(k) });
    }
    fails.sort((a, b) => a.r.margin / (Math.abs(a.r.bound) || 1) - b.r.margin / (Math.abs(b.r.bound) || 1));
    ctx.step(4, fails.length ? "ok" : "ok", fails.length ? `${fails.length} fail(s) explained: counters before and after, and the ${Math.min(5, Math.max(...fails.map((f) => f.worst.length)))} worst hours of each` : "no fail to explain");

    // step 5: the verdict
    const toFix = cells.filter((c) => c.verdict === "fail");
    const verdict = waiting ? { t: "Waiting for the full window", tone: "amber", d: `${Math.min(win.nB, win.nA)} of ${minDays} days` } : toFix.length ? { t: "Sign-off held", tone: "red", d: `${toFix.length} cell(s) to fix` } : { t: "Ready for sign-off", tone: "green", d: `every cell meets every criterion${cnt("na") ? ", apart from those not assessed" : ""}` };
    const clusters = TK.uniq(cells.map((c) => c.cluster).filter(Boolean));
    ctx.step(5, waiting ? "warn" : toFix.length ? "bad" : "ok", `${verdict.t}: ${verdict.d}`);
    return { K, cells, fails, verdict, win, off, minS, clusters, mapped, outScope: outScope.length, vendors: { B: TK.uniq(cells.map((c) => c.vB).filter(Boolean)), A: TK.uniq(cells.map((c) => c.vA).filter(Boolean)) }, gaps: { B: dB.gaps.total, A: dA.gaps.total } };
  }

  /* ---------- visuals ---------- */
  function boardSvg(res) {
    const cells = res.cells, n = cells.length, lw = 280; const sites = TK.uniq(cells.map((c) => c.site || c.cell.slice(0, -1)));
    const sq = Math.max(4, Math.min(14, Math.floor((800 - lw - sites.length * 3) / n) - 2)), gap = 2, rh = 60, T = 30;
    const xs = []; let x = lw, prev = null; cells.forEach((c) => { const st = c.site || c.cell.slice(0, -1); if (prev !== null && st !== prev) x += 3; prev = st; xs.push(x); x += sq + gap; });
    const w = Math.max(x + 10, 640), h = T + res.K.length * rh + 34;
    let s = `<text x="${lw}" y="14" class="vs">${n} cells${res.mapped ? " in your map" : ""}, grouped by site · one square per cell</text>`;
    res.K.forEach((K, i) => {
      const y = T + i * rh, cnt = { pass: 0, fail: 0, na: 0, wait: 0 }, fl = [];
      cells.forEach((c, j) => { const r = c.r[K.name]; cnt[r.res]++; if (r.res === "fail") fl.push(c.cell); const col = r.res === "pass" ? "var(--teal)" : r.res === "fail" ? "var(--red)" : r.res === "wait" ? "var(--amber)" : "var(--line)"; s += `<rect x="${xs[j]}" y="${y + 4}" width="${sq}" height="24" rx="2" fill="${col}"><title>${TK.esc(c.cell)}: ${r.res}</title></rect>`; });
      s += `<text x="0" y="${y + 15}" class="vl">${TK.esc(TK.viz.clip(K.name, 36))}</text><text x="0" y="${y + 32}" class="vs">${TK.esc(TK.viz.clip(K.ruleText, 42))}</text>`;
      s += `<text x="${lw}" y="${y + 46}" class="vs"${fl.length ? ' fill="var(--red)"' : ""}>${cnt.pass} pass${cnt.fail ? ` · ${cnt.fail} fail: ${fl.slice(0, 5).join(", ")}${fl.length > 5 ? "…" : ""}` : ""}${cnt.na ? ` · ${cnt.na} not assessed` : ""}${cnt.wait ? ` · ${cnt.wait} waiting` : ""}</text>`;
    });
    let lx = lw; const ly = T + res.K.length * rh + 14;
    [["pass", "var(--teal)"], ["fail", "var(--red)"], ["not assessed", "var(--line)"], ["waiting for the window", "var(--amber)"]].forEach(([t, col]) => { s += `<rect x="${lx}" y="${ly - 9}" width="11" height="11" rx="2" fill="${col}"/><text x="${lx + 16}" y="${ly}" class="vs">${t}</text>`; lx += t.length * 6.6 + 34; });
    return TK.viz.svg(w, h, s);
  }
  function scatterSvg(res, K) {
    const w = 760, h = 400, Lm = 62, R = 24, T = 34, B = 46, hi = K.better !== "lower";
    const pts = res.cells.map((c) => ({ c, r: c.r[K.name] })).filter((p) => Number.isFinite(p.r.vb) && Number.isFinite(p.r.va));
    if (!pts.length) return "";
    const vals = pts.flatMap((p) => [p.r.vb, p.r.va]).concat(Number.isFinite(K.abs) ? [K.abs] : []);
    let lo = Math.min(...vals), hv = Math.max(...vals); const pad = (hv - lo) * 0.08 || Math.abs(hv) * 0.02 || 1; lo -= pad; hv += pad; if (K.unit === "%") hv = Math.min(hv, 100);
    const nk = TK.viz.nice(lo, hv, 5); lo = nk.lo; hv = nk.hi;
    const X = (v) => Lm + ((w - Lm - R) * (v - lo)) / (hv - lo), Y = (v) => T + (h - T - B) * (1 - (v - lo) / (hv - lo)), cl = (v) => Math.max(lo, Math.min(hv, v));
    let s = "";
    for (const t of nk.ticks) s += `<line x1="${Lm}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)" opacity="0.7"/><text x="${Lm - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)}</text><text x="${X(t)}" y="${h - B + 18}" text-anchor="middle" class="vs">${TK.viz.tick(t, nk.step)}</text>`;
    // the fail zone: below the bound for higher-is-better, above it for lower-is-better
    const xsB = Array.from({ length: 41 }, (_, i) => lo + ((hv - lo) * i) / 40), yb = xsB.map((x) => cl(bound(K, x)));
    if (yb.every(Number.isFinite)) {
      const edge = xsB.map((x, i) => `${X(x).toFixed(1)},${Y(yb[i]).toFixed(1)}`).join(" ");
      s += `<polygon points="${edge} ${X(hv).toFixed(1)},${Y(hi ? lo : hv).toFixed(1)} ${X(lo).toFixed(1)},${Y(hi ? lo : hv).toFixed(1)}" fill="var(--red)" opacity="0.08"/><polyline points="${edge}" fill="none" stroke="var(--red)" stroke-width="2" stroke-dasharray="7 5"/>`;
    }
    s += `<line x1="${X(lo)}" y1="${Y(lo)}" x2="${X(hv)}" y2="${Y(hv)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="3 4"/>`;
    // legend above the plot, never on the points
    const lg1 = `your rule: ${K.ruleText}`, lg2 = "same as before"; let lx = w - R - (lg1.length + lg2.length) * 6.6 - 80;
    s += `<line x1="${lx}" x2="${lx + 22}" y1="${T - 18}" y2="${T - 18}" stroke="var(--red)" stroke-width="2" stroke-dasharray="7 5"/><text x="${lx + 28}" y="${T - 14}" class="vs" fill="var(--red)">${TK.esc(lg1)}</text>`; lx += lg1.length * 6.6 + 44;
    s += `<line x1="${lx}" x2="${lx + 22}" y1="${T - 18}" y2="${T - 18}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="3 4"/><text x="${lx + 28}" y="${T - 14}" class="vs">${lg2}</text>`;
    s += `<text x="${(Lm + w - R) / 2}" y="${h - 8}" text-anchor="middle" class="vs">Before the change · same weekdays and hours</text><text x="${Lm}" y="${T - 14}" class="vs">After the change${K.unit ? ` (${K.unit})` : ""}</text>`;
    const boxes = [];
    pts.sort((a, b) => (a.r.res === "fail" ? 1 : 0) - (b.r.res === "fail" ? 1 : 0)).forEach((p) => {
      const f = p.r.res === "fail" || p.r.final === "fail", na = p.r.res === "na", cx = X(p.r.vb), cy = Y(p.r.va);
      s += na ? `<circle cx="${cx}" cy="${cy}" r="5" fill="none" stroke="var(--muted)" stroke-width="1.5"/>` : `<circle cx="${cx}" cy="${cy}" r="${f ? 7 : 3.8}" fill="${f ? "var(--red)" : "var(--teal)"}" opacity="${f ? 0.95 : 0.5}" stroke="var(--surface)" stroke-width="1.2"/>`;
      if (!f) return;
      const txt = `${p.c.cell} · ${fmtK(p.r.vb, K)} to ${fmtK(p.r.va, K)}`, tw = txt.length * 7.2, left = cx > (Lm + w - R) / 2;
      const x0 = left ? cx - 12 - tw : cx + 12; let y = cy + 4;
      while (boxes.some((b) => x0 < b.x + b.w && x0 + tw > b.x && Math.abs(y - b.y) < 16)) y += 16;
      boxes.push({ x: x0, y, w: tw }); if (Math.abs(y - cy - 4) > 1) s += `<line x1="${cx}" y1="${cy}" x2="${left ? x0 + tw + 2 : x0 - 2}" y2="${y - 4}" stroke="var(--red)" stroke-width="1"/>`;
      s += `<text x="${x0}" y="${y}" class="vl">${TK.esc(txt)}</text>`;
    });
    return TK.viz.svg(w, h, s);
  }
  function dailySvg(res, c, K, w) {
    const r = c.r[K.name], days = []; const d0 = r.daysB.length ? r.daysB[0].d : res.win.a0, d1 = r.daysA.length ? r.daysA[r.daysA.length - 1].d : res.win.a1;
    for (let d = d0; d <= d1 + 1000; d += DAY) days.push(TK.ran.day(d + 3 * H, res.off));
    const mB = new Map(r.daysB.map((x) => [x.d, x.v])), mA = new Map(r.daysA.map((x) => [x.d, x.v]));
    const vb = days.map((d) => (mB.has(d) ? mB.get(d) : NaN)), va = days.map((d) => (mA.has(d) ? mA.get(d) : NaN));
    const xl = days.map((d) => new Date(d + res.off * 60000).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }));
    const lastB = vb.map(Number.isFinite).lastIndexOf(true), firstA = va.findIndex(Number.isFinite);
    const fail = r.res === "fail" || r.final === "fail";
    return TK.viz.line([{ name: "before", values: vb, color: "var(--navy)", dots: true }, { name: "after", values: va, color: fail ? "var(--red)" : "var(--teal)", dots: true }], xl, { ylabel: `Cell ${c.cell} · ${K.name} · per day`, limit: Number.isFinite(r.bound) ? { v: r.bound, label: `bound ${fmtK(r.bound, K)}` } : null, band: lastB >= 0 && firstA > lastB ? { from: lastB + 0.5, to: firstA - 0.5, label: "change" } : undefined, w: w || 760, h: 290 });
  }
  function hourSvg(f) {
    const tot = TK.sum(f.byHour) || 1;
    return TK.viz.columns(f.byHour.map((v, i) => ({ label: `${String(i).padStart(2, "0")}h`, value: v, text: TK.fmt(v, 0), color: "var(--red)" })), { h: 230 });
  }
  const peak = (byHour) => { const tot = TK.sum(byHour) || 1; let best = 0, at = 0; for (let i = 0; i < 24; i++) { const s = byHour[i] + byHour[(i + 1) % 24] + byHour[(i + 2) % 24] + byHour[(i + 3) % 24]; if (s > best) { best = s; at = i; } } return { share: best / tot, from: at, to: (at + 4) % 24 }; };
  const hh = (i) => `${String(i).padStart(2, "0")}:00`;
  const loc = (res, t) => { const d = new Date(t + res.off * 60000); return `${d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" })} ${hh(d.getUTCHours())}`; };

  function render(res, el) {
    const nPass = res.cells.filter((c) => c.verdict === "pass").length, toFix = res.cells.filter((c) => c.verdict === "fail"), nNa = res.cells.reduce((a, c) => a + c.nas.length, 0);
    const worstK = res.K.slice().sort((a, b) => res.cells.filter((c) => c.r[b.name].res === "fail").length - res.cells.filter((c) => c.r[a.name].res === "fail").length)[0];
    el.append(TK.ui.tiles([
      { k: "Verdict", v: res.verdict.t, d: res.verdict.d, state: res.verdict.tone === "red" ? "bad" : res.verdict.tone === "amber" ? "warn" : "good" },
      { k: "Cells passing", v: `${nPass} of ${res.cells.length}`, d: (() => { const part = res.cells.filter((c) => c.verdict === "pass" && c.nas.length).length; return part ? `every assessed criterion met · ${part} with one not assessed` : "every criterion met"; })(), state: nPass === res.cells.length ? "good" : "info" },
      { k: "Cells to fix", v: String(toFix.length), d: toFix.length ? TK.uniq(toFix.flatMap((c) => c.fails)).join(" · ") : "none", state: toFix.length ? "bad" : "good" },
      { k: "Like for like", v: `${res.win.matched} of 168`, d: `weekday-hour slots · ${res.win.nB} + ${res.win.nA} days`, state: res.win.waiting ? "warn" : "info" },
    ]));
    if (res.win.waiting) el.appendChild(TK.ui.findings([{ t: `The windows are shorter than your ${res.win.minDays} days: nothing is passed early.`, x: `Before ${res.win.nB} day(s), after ${res.win.nA} day(s). Values are shown; verdicts wait for the full window.`, tone: "amber" }]));
    const bs = boardSvg(res); el.appendChild(cardT("Every cell against every criterion", bs, { svg: bs, png: "Verdict_Board", src: `same weekdays and hours before and after · minimum ${TK.fmt(res.minS)} samples` }));
    const f0 = res.fails[0], K0 = f0 ? f0.k : worstK;
    const sc = scatterSvg(res, K0); if (sc) el.appendChild(cardT(`${K0.name}: every cell, before against after`, sc, { svg: sc, png: "Before_After_" + K0.name.replace(/\W+/g, "_"), src: "each dot one cell · red: fails your rule", note: f0 ? `${res.cells.filter((c) => c.r[K0.name].res === "fail").length} cell(s) fall in the fail zone; the dashed red line is your rule applied to each cell's own before value.` : "Every cell sits on the passing side of your rule." }));
    if (f0) {
      const ds = dailySvg(res, f0.c, f0.k); el.appendChild(cardT(`Cell ${f0.c.cell} · ${f0.k.name}, day by day`, ds, { svg: ds, png: `Daily_${f0.c.cell}`, src: `${f0.c.old ? `was ${f0.c.old} · ` : ""}matched hours only`, note: `Before ${fmtK(f0.r.vb, f0.k)}, after ${fmtK(f0.r.va, f0.k)}, bound ${fmtK(f0.r.bound, f0.k)}${f0.r.sig ? "; the change is larger than the usual scatter from day to day (95 % test)" : ""}.` }));
      const fsK = res.fails.filter((f) => f.k === f0.k); const byHour = Array(24).fill(0); fsK.forEach((f) => f.byHour.forEach((v, i) => (byHour[i] += v))); const pk = peak(byHour);
      if (f0.k.unit === "%") { const hs = hourSvg({ byHour }); el.appendChild(cardT(`Where the extra failures sit · ${fsK.length} failing cell(s)`, hs, { svg: hs, png: "Extra_Failures_By_Hour", src: "failures above your bound, after the change, local hour", note: `${TK.fmt(100 * pk.share, 0)} % of them fall between ${hh(pk.from)} and ${hh(pk.to)}.` })); }
      el.appendChild(cardT("Cells to fix · for the vendor", TK.ui.table(["Cell", "Was", "Criterion", "Before", "After", "Bound", "Change beyond scatter", "Worst hour", "First check"], res.fails.map((f) => [f.c.cell, f.c.old || "new", f.k.name, fmtK(f.r.vb, f.k), fmtK(f.r.va, f.k), fmtK(f.r.bound, f.k), f.r.sig ? TK.ui.pill("yes, 95 %", "red") : TK.ui.pill("within scatter", "gray"), f.worst[0] ? loc(res, f.worst[0].t) : "–", f.check]))));
    }
    const brk = (f) => String(f).replace(/([*/+(-])/g, "$1\u200b");
    el.appendChild(cardT("Criteria, as applied", TK.ui.table(["Criterion", "Rule", "Pass", "Fail", "Not assessed", "Formula before", "Formula after"], res.K.map((k) => { const vb = TK.uniq(res.cells.map((c) => c.r[k.name].varB).filter(Boolean)), va = TK.uniq(res.cells.map((c) => c.r[k.name].varA).filter(Boolean)); const n = (x) => res.cells.filter((c) => c.r[k.name].res === x).length; return [k.name, k.ruleText, n("pass") + n("wait"), n("fail"), n("na"), vb.map((v) => `${v.vendor ? v.vendor + ": " : ""}${brk(v.formula)}`).join(" · ") || "–", va.map((v) => `${v.vendor ? v.vendor + ": " : ""}${brk(v.formula)}`).join(" · ") || "–"]; }))));
    const nas = res.cells.flatMap((c) => res.K.filter((k) => c.r[k.name].res === "na").map((k) => [c.cell, c.old || "new", k.name, c.r[k.name].why]));
    if (nas.length) el.appendChild(cardT("Not assessed, and why", TK.ui.table(["Cell", "Was", "Criterion", "Reason"], nas)));
  }

  /* ---------- deliverables ---------- */
  const clusterName = (res) => (res.clusters.length === 1 ? res.clusters[0].replace(/\W+/g, "_") : "");
  const winText = (res) => { const f = (t) => new Date(t + res.off * 60000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }); return { B: `${f(res.win.b0)} to ${f(res.win.b1)} (${res.win.nB} days)`, A: `${f(res.win.a0)} to ${f(res.win.a1)} (${res.win.nA} days${res.win.settle ? `, after ${res.win.settle} settling day(s)` : ""})` }; };
  async function report(res, f) {
    const W = winText(res), toFix = res.cells.filter((c) => c.verdict === "fail");
    const blocks = [
      { h: "Verdict" }, { callout: { tone: res.verdict.tone, text: `${res.verdict.t}: ${res.verdict.d}.` } },
      { kv: [["Cluster", res.clusters.join(", ") || "as uploaded"], ["Cells in scope", `${res.cells.length}${res.cells.some((c) => c.isNew) ? ` (${res.cells.filter((c) => c.isNew).length} new)` : ""}`], ["Before", W.B], ["After", W.A], ["Matched slots", `${res.win.matched} of 168 weekday-hour slots`], ["Vendor before", res.vendors.B.join(", ") || "–"], ["Vendor after", res.vendors.A.join(", ") || "–"], ["Minimum samples", `${TK.fmt(res.minS)} per cell and window`]] },
      { h: "Criteria and results" },
      { table: { headers: ["Criterion", "Rule", "Pass", "Fail", "Not assessed"], rows: res.K.map((k) => { const n = (x) => res.cells.filter((c) => c.r[k.name].res === x).length; return [k.name, k.ruleText, String(n("pass") + n("wait")), String(n("fail")), String(n("na"))]; }) } },
      { svg: boardSvg(res), caption: "Every cell against every criterion · red fails, grey not assessed" },
    ];
    if (res.fails.length) {
      blocks.push({ h: "Cells to fix" }, { p: `${toFix.length} cell(s) hold the sign-off. Each fail below lists the counters behind it, before and after, and the hours where the shortfall sits.` });
      const sc = scatterSvg(res, res.fails[0].k); if (sc) blocks.push({ svg: sc, caption: `${res.fails[0].k.name}: every cell, before against after` });
      for (const x of res.fails) {
        blocks.push({ h: `Cell ${x.c.cell}${x.c.old ? ` (was ${x.c.old})` : ""} · ${x.k.name}`, level: 2 });
        blocks.push({ kv: [["Before", fmtK(x.r.vb, x.k)], ["After", fmtK(x.r.va, x.k)], ["Bound", `${fmtK(x.r.bound, x.k)} (${x.k.ruleText})`], ["Beyond day-to-day scatter", x.r.sig ? "yes, at 95 %" : "no"], ["Samples", `${TK.fmt(x.r.sb)} before · ${TK.fmt(x.r.sa)} after`], ["First check", x.check]] });
        blocks.push({ svg: dailySvg(res, x.c, x.k), caption: "Day by day, matched hours only" });
        const rows = []; x.idB.n.concat(x.idB.d).forEach((id) => rows.push([`${id}`, "before", TK.fmt(x.sB[id], 0)])); x.idA.n.concat(x.idA.d).forEach((id) => rows.push([`${id}`, "after", TK.fmt(x.sA[id], 0)]));
        blocks.push({ table: { headers: ["Counter (from your criteria)", "Window", "Sum over matched hours"], rows } });
        if (x.worst.length) blocks.push({ table: { headers: ["Worst hours (local)", "Value", "Samples", x.k.unit === "%" ? "Failures above the bound" : "Shortfall × samples"], rows: x.worst.map((w) => [loc(res, w.t), fmtK(w.val, x.k), TK.fmt(w.d, 0), TK.fmt(w.ex, 1)]) } });
      }
    }
    const nas = res.cells.flatMap((c) => res.K.filter((k) => c.r[k.name].res === "na").map((k) => `${c.cell}${c.old ? ` (was ${c.old})` : " (new)"} · ${k.name}: ${c.r[k.name].why}`));
    if (nas.length) blocks.push({ h: "Not assessed" }, { bullets: nas });
    const close = res.cells.flatMap((c) => res.K.filter((k) => c.r[k.name].res === "pass" && Number.isFinite(c.r[k.name].margin)).map((k) => ({ c, k, r: c.r[k.name], m: c.r[k.name].margin / (k.rel ? (k.rel.pct ? Math.abs(c.r[k.name].vb) * k.rel.x / 100 : k.rel.x) || 1 : Math.abs(k.abs) * 0.01 || 1) }))).filter((x) => x.m < 0.5).sort((a, b) => a.m - b.m).slice(0, 8);
    if (close.length) blocks.push({ h: "Closest passes" }, { table: { headers: ["Cell", "Criterion", "Before", "After", "Bound", "Headroom"], rows: close.map((x) => [x.c.cell, x.k.name, fmtK(x.r.vb, x.k), fmtK(x.r.va, x.k), fmtK(x.r.bound, x.k), fmtM(x.r.margin, x.k)]) } }, { p: "Passing cells within half of their tolerance: worth watching after sign-off." });
    blocks.push({ h: "Method" }, { bullets: [
      "Before and after are compared on the same weekdays and hours only: a slot counts when both windows have it, so a quiet weekend is never compared with a busy Monday.",
      "Each vendor's KPI is computed on its own formula from your criteria sheet; ratio KPIs are summed as numerators and denominators per cell, never averaged.",
      `A cell with fewer than ${TK.fmt(res.minS)} samples in a window gets no verdict on that criterion rather than a pass.`,
      `${res.win.settle ? `The first ${res.win.settle} day(s) after the change are left out as settling. ` : ""}Windows shorter than ${res.win.minDays} days keep every verdict waiting.`,
      "\"Beyond day-to-day scatter\" is a Welch test on daily values, before against after, at 95 %.",
      "Counter definitions differ by vendor and release: the formulas are yours, and each counter is defined in your vendor's documentation for that release.",
    ] });
    const cn = clusterName(res);
    return { filename: TK.fileName(`Acceptance_Report${cn ? "_" + cn : ""}`, f), data: await docT({ title: `Acceptance check${res.clusters.length === 1 ? ` · ${res.clusters[0]}` : ""}`, subtitle: `${res.verdict.t} · ${res.cells.length} cells · ${res.K.length} criteria`, meta: TK.reportMeta(TK.S.ctx), blocks }, f) };
  }
  const r2 = (v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : "");
  const fixRows = (res) => res.fails.map((x) => [x.c.cell, x.c.old || "new", x.c.cluster || "", x.k.name, x.k.ruleText, r2(x.r.vb), r2(x.r.va), r2(x.r.bound), r2(-x.r.margin), x.r.sig ? "yes" : "no", x.idA.n.join(" + "), x.idA.d.join(" + "), x.idB.n.concat(x.idB.d).map((id) => `${id}=${Math.round(x.sB[id] || 0)}`).join("; "), x.idA.n.concat(x.idA.d).map((id) => `${id}=${Math.round(x.sA[id] || 0)}`).join("; "), x.worst.map((w) => loc(res, w.t)).join("; "), Math.round(x.extra * 10) / 10, x.check]);
  const FIXH = ["Cell", "Was", "Cluster", "Criterion", "Rule", "Before", "After", "Bound", "Shortfall", "Beyond scatter (95 %)", "Numerator counters (after)", "Denominator counters (after)", "Counter sums before", "Counter sums after", "Worst hours (local)", "Total shortfall", "First check"];

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "OP-08", name: "Acceptance Check", cat: "Performance & Optimisation", kit: "RAN · RF · Core Toolkit", value: "Checks every cell against your own acceptance rules after a swap, an upgrade or a new release. You see which cells pass, which ones hold the sign-off, and the counters behind each failure.",
    intro: "Load the counters from two weeks before the work and two weeks after it, the acceptance rules, and the list that links old cell names to new ones. Only weekdays and hours that exist on both sides are compared, and each vendor's figures are worked out with the formula you give for that vendor.",
    inputs: [
      { id: "pmB", name: "PM before the change", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV, hourly or every 15 minutes, two full weeks", accept: ".csv,.xlsx,.xml,.zip,.gz,.txt" },
      { id: "pmA", name: "PM after the change", get: "Same OSS, or the new vendor's", fmt: "3GPP XML or CSV with the counters your formulas use, two full weeks", accept: ".csv,.xlsx,.xml,.zip,.gz,.txt" },
      { id: "crit", name: "Acceptance criteria", get: "Contract or your acceptance policy", fmt: "CSV or Excel: KPI, vendor, formula, unit, better (higher or lower), rule. A rule reads like >= 99 and before - 0.5, or before - 5 %.", accept: ".csv,.xlsx,.txt" },
      { id: "map", name: "Cell list and old-to-new map", get: "Swap project team", fmt: "CSV or Excel: old cell, new cell, cluster, site. Leave the old cell empty for a new one.", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "minS", name: "Minimum samples", get: "Your acceptance policy", fmt: "The lower part of a formula must add up to this in each period, or the cell is not assessed.", field: { type: "number", value: 200, unit: "samples", step: 50, min: 1, sample: true } },
      { id: "minDays", name: "Days per window", get: "Your acceptance policy", fmt: "With fewer days on either side, the result waits.", field: { type: "number", value: 14, unit: "days", step: 1, min: 1, sample: true } },
      { id: "settle", name: "Settling days", get: "Your acceptance policy", fmt: "Days after the work that are not counted.", field: { type: "number", value: 1, unit: "days", step: 1, min: 0, sample: true } },
    ],
    steps: ["Integrity check", "Cells mapped", "Weekdays matched", "Criteria applied", "Fails explained", "Report built"],
    miss: "When a period is shorter than the days you ask for, the values are shown and the result waits. A cell with too few samples is marked as not assessed, never as passed.",
    sample, run: runTidy, render: renderTidy,
    who: "For the people who sign, or refuse to sign, an acceptance certificate.",
    limits: ["It applies your rules and your formulas. A wrong formula gives a wrong result, so read the table Criteria, as applied.", "A cell that carries more traffic than before can lose throughput without any fault. Compare the load before you blame the equipment.", "Not assessed means that nobody has shown that the cell is good. Test those cells by hand.", "The 95 % test tells a real change from daily scatter. It is information only and never changes a pass or a fail."],
    sources: [["3GPP TS 32.435", "https://www.3gpp.org/dynareport/32435.htm", "the XML format of the counter files"], "The acceptance rules are yours; none is built in."],
    facts: (r) => { const all = r.cells.flatMap((c) => r.K.map((k) => c.r[k.name])), of = (x) => all.filter((q) => (q.final || q.res) === x).length, w = r.fails[0], bad = (c) => r.K.some((k) => (c.r[k.name].final || c.r[k.name].res) === "fail"); return { cells: r.cells.length, criteria: r.K.length, met: of("pass"), not_met: of("fail"), not_assessed: of("na"), cells_ok: r.cells.filter((c) => !bad(c)).length, cells_to_fix: r.cells.filter(bad).map((c) => c.cell).sort().join(", "), worst: w ? `${w.c.cell} ${w.k.name}` : "", worst_before: w && Number.isFinite(w.r.vb) ? w.r.vb : 0, worst_after: w ? w.r.va : 0, worst_bound: w ? w.r.bound : 0, days_before: r.win.nB, days_after: r.win.nA, waiting: r.win.waiting }; },
    verdict: (r) => {
      const bad = r.cells.filter((c) => c.verdict === "fail"), w = r.fails[0], s = (n) => `${n} cell${n === 1 ? "" : "s"}`, na = r.cells.filter((c) => c.nas.length).length, part = na ? ` ${s(na)} could not be assessed on every rule.` : "", low = (t) => t.toLowerCase();
      if (r.win.waiting) return `<b>Not ready to sign.</b> You ask for ${r.win.minDays} days on each side, and the files hold ${r.win.nB} before and ${r.win.nA} after. The values so far are below.`;
      if (!bad.length) return `<b>Ready to sign.</b> All ${r.cells.length} cells meet every rule that could be checked.${part}`;
      return `<b>Do not sign yet: ${bad.length} of ${r.cells.length} cells fail${bad.length === 1 ? "s" : ""}.</b>${w ? ` The worst is ${w.c.cell}, where ${low(w.k.name.split(" · ").pop())} went ${Number.isFinite(w.r.vb) ? `from ${fmtK(w.r.vb, w.k)} ` : ""}to ${fmtK(w.r.va, w.k)}, against a limit of ${fmtK(w.r.bound, w.k)}.` : " They have no counters after the work."}${part}`;
    },
    deliver: [
      { name: "Acceptance_Report", fmt: ["pdf", "docx"], desc: "The result, the rules, the comparison and one section for each failure, ready to attach to the acceptance certificate.", make: report },
      { name: "Pass_Fail_Per_Cell", fmt: ["xlsx"], desc: "All cells and all rules with values before and after, the limit and the headroom.", make: async (res) => xlsxT([
        { name: "Verdict per cell", headers: ["Cell", "Was", "Cluster", "Site", "Verdict", "Failing criteria", "Not assessed"], rows: res.cells.map((c) => [c.cell, c.old || "new", c.cluster, c.site, c.verdict === "na" ? "not assessed" : c.verdict === "wait" ? "waiting" : c.verdict, c.fails.join("; "), c.nas.join("; ")]) },
        { name: "Cell x criterion", headers: ["Cell", "Was", "Criterion", "Rule", "Before", "After", "Bound", "Headroom", "Samples before", "Samples after", "Matched slots", "Beyond scatter (95 %)", "Result", "Reason"], rows: res.cells.flatMap((c) => res.K.map((k) => { const r = c.r[k.name]; return [c.cell, c.old || "new", k.name, k.ruleText, r2(r.vb), r2(r.va), r2(r.bound), r2(r.margin), Math.round(r.sb || 0), Math.round(r.sa || 0), r.slots, r.sig ? "yes" : "no", r.res === "na" ? "not assessed" : r.res === "wait" ? "waiting" : r.res, r.why || ""]; })) },
        { name: "Criteria", headers: ["Criterion", "Rule", "Better", "Unit", "Vendor", "Release", "Formula"], rows: res.K.flatMap((k) => k.variants.map((v) => [k.name, k.ruleText, k.better, k.unit, v.vendor, v.release, v.formula])) },
        { name: "Windows", headers: ["Window", "From", "To", "Days", "Note"], rows: [["Before", new Date(res.win.b0 + res.off * 60000).toISOString().slice(0, 10), new Date(res.win.b1 + res.off * 60000).toISOString().slice(0, 10), res.win.nB, `${res.gaps.B} missing interval(s)`], ["After", new Date(res.win.a0 + res.off * 60000).toISOString().slice(0, 10), new Date(res.win.a1 + res.off * 60000).toISOString().slice(0, 10), res.win.nA, `${res.win.settle} settling day(s) left out; ${res.gaps.A} missing interval(s)`], ["Matched", "", "", "", `${res.win.matched} of 168 weekday-hour slots`]] },
      ], { title: "Pass and fail per cell" }) },
      { name: "Vendor_Fix_List", fmt: ["xlsx", "csv"], desc: "Only the failures, with counters, worst hours and the first thing to check.", make: async (res, f) => (f === "csv" ? csvT(FIXH, fixRows(res)) : xlsxT([{ name: "Fix list", headers: FIXH, rows: fixRows(res) }, { name: "Worst hours", headers: ["Cell", "Criterion", "Hour (local)", "Value", "Samples", "Shortfall"], rows: res.fails.flatMap((x) => x.worst.map((w) => [x.c.cell, x.k.name, loc(res, w.t), r2(w.val), Math.round(w.d), Math.round(w.ex * 10) / 10])) }], { title: "Vendor fix list" })) },
    ],
    money: { terms: [{ id: "a", label: "Faults caught before sign-off" }, { id: "b", label: "Cost to fix after warranty" }, { id: "c", label: "Evidence days saved" }, { id: "d", label: "Cost per engineering day" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per project", note: "Repair cost and the price of an engineering day are yours. Take the number of faults from the fix list." },
    tech: [
      "When the swap team asks for a signature and the contract sets levels for each cell.",
      "After a software upgrade, to see if any cell became worse than its own past.",
      "When old and new equipment name their counters differently and the figures must still be comparable.",
      "In a dispute with a supplier: both sides can repeat the same calculation from the same files.",
    ],
  });
})();
