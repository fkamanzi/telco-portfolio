
/* MG-02 Vendor Scorecard */
(function () {
  const H = 3600000, DAY = 86400000, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], MONL = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  const p2 = (n) => String(n).padStart(2, "0"), OFF = () => TK.time.defaultOffset * 60000, lday = (t) => Math.floor((t + OFF()) / DAY);
  const VC = ["var(--teal)", "var(--navy)", "var(--purple)", "var(--amber)", "var(--blue)", "var(--green)"];
  const PSEUDO = ["period_s"];
  const fmtV = (k, v) => (!Number.isFinite(v) ? "–" : k.unit === "%" ? `${TK.fmt(v, 2)} %` : `${TK.fmt(v, v >= 100 ? 0 : 1)} ${k.unit}`.trim());

  /* ---------- sample: three vendors in six areas, a quarter of daily PM in each vendor's own counters, node and release list, shared definitions with the counter mapping, 36 SLA clauses, one vendor report; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(702);
    const VS = [
      { v: "Vendor A", key: "A", areas: [["North", "urban"], ["East", "suburban"]], rel: () => "A-22.4", acc: 0.9965, ab: 0.0045, ho: 0, thr: 34, un: { North: 0.0008, East: 0.0008 }, q1: 0.003 },
      { v: "Vendor B", key: "B", areas: [["South", "urban"], ["West", "rural"]], rel: () => "B-23.1", acc: 0.9955, ab: 0.0038, ho: 0.0014, thr: 29, un: { South: 0.0005, West: 0.0005 }, q1: 0.0034 },
      { v: "Vendor C", key: "C", areas: [["Central", "urban"], ["Lake", "rural"]], rel: (area, k) => (area === "Lake" && k < 3 ? "C-21.2" : "C-22.1"), acc: 0.992, ab: 0.0061, ho: 0, thr: 31, un: { Central: 0.0013, Lake: 0.0035 }, q1: NaN },
    ];
    const cells = [];
    VS.forEach((V) => V.areas.forEach(([area, terrain], ai) => TK.range(6).forEach((k) => { const site = `${V.key}${ai + 1}${p2(k + 1)}`; [1, 2, 3].forEach((s) => cells.push({ name: `${site}-${s}`, site, V, area, terrain, rel: V.rel(area, k), w: (terrain === "urban" ? 1.2 : terrain === "suburban" ? 0.9 : 0.6) * (0.75 + rnd() * 0.5), tf: 0.7 + rnd() * 0.6, bad: V.key === "C" && area === "Lake" && k === 4 && s < 3 ? 1 : 0 })); })));
    const D0 = Date.UTC(2026, 6, 1), ND = 92, ds = (d) => { const x = new Date(D0 + d * DAY); return `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}-${p2(x.getUTCDate())}`; };
    const files = { A: ["date,cell,va_rrc_att,va_rrc_succ,va_erab_att,va_erab_succ,va_rel_norm,va_rel_abn,va_unavail_s,va_dl_mb,va_dl_active_s,va_q1_rel,va_q1_abn"], B: ["date,cell,vb_setup_req,vb_setup_ok,vb_bearer_req,vb_bearer_ok,vb_rel_total,vb_rel_abn_radio,vb_rel_abn_ho,vb_down_s,vb_dl_kbyte,vb_dl_time_ms,vb_q1_rel,vb_q1_abn"], C: ["date,cell,vc_access_try,vc_access_ok,vc_erab_try,vc_erab_ok,vc_rel_all,vc_rel_lost,vc_outage_min,vc_dl_mb,vc_dl_active_s"] };
    const vrep = {};
    for (let d = 0; d < ND; d++) {
      const m = new Date(D0 + d * DAY).getUTCMonth(), we = [0, 6].includes(new Date(D0 + d * DAY).getUTCDay()) ? 0.9 : 1;
      cells.forEach((c) => {
        const V = c.V, f = V.un[c.area]; let un = rnd() < f / 0.085 ? Math.round((1 + rnd() * 3) * 3600) : 0; if (c.bad && (d === 20 || d === 61)) un += Math.round((10 + rnd() * 6) * 3600); un = Math.min(86400, un);
        const up = 1 - un / 86400, att = Math.round(26000 * c.w * we * up * (0.93 + 0.14 * rnd())), rs = Math.round(att * (V.acc + 0.0012 * rnd.norm(0, 1))), ea = Math.round(rs * 0.98), es = Math.round(ea * (V.acc + 0.0012 * rnd.norm(0, 1))), rel = Math.round(es * 0.95);
        const southAug = V.key === "B" && c.area === "South" && m === 7 ? 1.45 : 1;
        const abR = Math.max(0, Math.round(rel * (V.ab * southAug + 0.0007 * rnd.norm(0, 1)))), abH = Math.max(0, Math.round(rel * (V.ho * southAug + 0.0003 * rnd.norm(0, 1))));
        const mb = 38000 * c.w * we * up * (0.9 + 0.2 * rnd()), thr = V.thr * c.tf * (0.94 + 0.12 * rnd()), act = (mb * 8) / thr;
        const q1 = Math.round(1800 * c.w * we * up * (0.9 + 0.2 * rnd())), q1a = Number.isFinite(V.q1) ? Math.max(0, Math.round(q1 * (V.q1 + 0.0006 * rnd.norm(0, 1)))) : 0;
        if (V.key === "A") files.A.push(`${ds(d)},${c.name},${att},${rs},${ea},${es},${rel - abR},${abR},${un},${mb.toFixed(0)},${act.toFixed(0)},${q1},${q1a}`);
        if (V.key === "B") { files.B.push(`${ds(d)},${c.name},${att},${rs},${ea},${es},${rel},${abR},${abH},${un},${(mb * 1000).toFixed(0)},${(act * 1000).toFixed(0)},${q1},${q1a}`); const r = (vrep[m] = vrep[m] || { rad: 0, tot: 0 }); r.rad += abR; r.tot += rel; }
        if (V.key === "C") files.C.push(`${ds(d)},${c.name},${att},${rs},${ea},${es},${rel},${abR},${(un / 60).toFixed(1)},${mb.toFixed(0)},${c.rel === "C-22.1" ? act.toFixed(0) : ""}`);
      });
    }
    const nodes = ["cell,site,area,vendor,release,terrain"].concat(cells.map((c) => `${c.name},${c.site},${c.area},${c.V.v},${c.rel},${c.terrain}`));
    const defs = [["Accessibility", "100*(rrc_succ/rrc_att)*(erab_succ/erab_att)", "%", "higher", "ratio", "3GPP TS 32.450 accessibility family: RRC and E-RAB setup success"], ["Drop rate", "100*rel_abn/rel_total", "%", "lower", "ratio", "3GPP TS 32.450 retainability family: every abnormal release, handover included"], ["Median throughput", "dl_mbit/dl_active_s", "Mbps", "higher", "median", "your definition: user throughput per cell, then the median of the cells"], ["Availability", "100*(1-unavail_s/period_s)", "%", "higher", "ratio", "3GPP TS 32.450 cell availability"], ["VoLTE drop rate", "100*q1_abn/q1_rel", "%", "lower", "ratio", "your definition on the QCI 1 bearer"]];
    const M = (v, r, rows) => rows.map(([c, e, n]) => [c, v, r, e, n || ""]);
    const map = [].concat(
      M("Vendor A", "", [["rrc_att", "va_rrc_att"], ["rrc_succ", "va_rrc_succ"], ["erab_att", "va_erab_att"], ["erab_succ", "va_erab_succ"], ["rel_total", "va_rel_norm+va_rel_abn"], ["rel_abn", "va_rel_abn", "includes handover drops"], ["dl_mbit", "va_dl_mb*8"], ["dl_active_s", "va_dl_active_s"], ["unavail_s", "va_unavail_s"], ["q1_rel", "va_q1_rel"], ["q1_abn", "va_q1_abn"]]),
      M("Vendor B", "", [["rrc_att", "vb_setup_req"], ["rrc_succ", "vb_setup_ok"], ["erab_att", "vb_bearer_req"], ["erab_succ", "vb_bearer_ok"], ["rel_total", "vb_rel_total"], ["rel_abn", "vb_rel_abn_radio+vb_rel_abn_ho", "radio and handover drops are separate counters in this vendor's PM"], ["dl_mbit", "vb_dl_kbyte*0.008", "kbyte to Mbit"], ["dl_active_s", "vb_dl_time_ms/1000", "ms to s"], ["unavail_s", "vb_down_s"], ["q1_rel", "vb_q1_rel"], ["q1_abn", "vb_q1_abn"]]),
      M("Vendor C", "", [["rrc_att", "vc_access_try"], ["rrc_succ", "vc_access_ok"], ["erab_att", "vc_erab_try"], ["erab_succ", "vc_erab_ok"], ["rel_total", "vc_rel_all"], ["rel_abn", "vc_rel_lost"], ["dl_mbit", "vc_dl_mb*8"], ["unavail_s", "vc_outage_min*60", "minutes to seconds"]]),
      M("Vendor C", "C-22.1", [["dl_active_s", "vc_dl_active_s", "not in release C-21.2"]]));
    const book = TK.xlsx.write([{ name: "Definitions", headers: ["kpi", "formula", "unit", "better", "aggregate", "standard"], rows: defs }, { name: "Counter mapping", headers: ["component", "vendor", "release", "expression", "note"], rows: map }], { title: "Shared KPI definitions and counter mapping (illustrative)" });
    const cl = [["C01", "Network availability each month", "Availability", ">=", 99.85, "network", "", "each month"], ["C02", "Availability in every area each month", "Availability", ">=", 99.7, "each area", "", "each month"], ["C03", "Network accessibility each month", "Accessibility", ">=", 98, "network", "", "each month"], ["C04", "Accessibility in every area each month", "Accessibility", ">=", 97.5, "each area", "", "each month"], ["C05", "Network drop rate each month", "Drop rate", "<=", 0.8, "network", "", "each month"], ["C06", "Drop rate in every area each month", "Drop rate", "<=", 0.7, "each area", "", "each month"], ["C07", "VoLTE drop rate each month", "VoLTE drop rate", "<=", 0.5, "network", "", "each month"], ["C08", "Median throughput over the quarter", "Median throughput", ">=", 20, "network", "", "quarter"], ["C09", "Share of cells with availability of 99 % or more over the quarter", "Availability", ">=", 97, "cells share", 99, "quarter"], ["C10", "Share of cells with a drop rate of 1.5 % or less each month", "Drop rate", ">=", 95, "cells share", 1.5, "each month"], ["C11", "Accessibility of the 10th-percentile cell over the quarter", "Accessibility", ">=", 97, "percentile", 10, "quarter"], ["C12", "Availability of the worst area over the quarter", "Availability", ">=", 99.5, "worst area", "", "quarter"]];
    const sla = TK.xlsx.write([{ name: "SLA clauses", headers: ["contract", "vendor", "clause", "text", "kpi", "comparator", "threshold", "scope", "parameter", "period"], rows: VS.flatMap((V) => cl.map((c) => [`Managed services ${V.key}`, V.v, c[0], c[1], c[2], c[3], c[4], c[5], c[6], c[7]])) }], { title: "SLA clauses as written (illustrative)" });
    const rep = TK.xlsx.write([{ name: "Monthly KPIs", headers: ["vendor", "month", "kpi", "value", "formula"], rows: [6, 7, 8].map((m) => ["Vendor B", `2026-${p2(m + 1)}`, "Drop rate", Math.round((10000 * vrep[m].rad) / vrep[m].tot) / 100, "100*vb_rel_abn_radio/vb_rel_total"]) }], { title: "Vendor B monthly report (illustrative)" });
    return {
      pm: [{ name: "vendorA_oss_pm_q3.csv", data: files.A.join("\r\n") }, { name: "vendorB_oss_pm_q3.csv", data: files.B.join("\r\n") }, { name: "vendorC_oss_pm_q3.csv", data: files.C.join("\r\n") }],
      nodes: [{ name: "nodes_areas_releases.csv", data: nodes.join("\r\n") }],
      book: [{ name: "kpi_definition_book.xlsx", data: book }],
      sla: [{ name: "sla_clauses_q3.xlsx", data: sla }],
      vrep: [{ name: "vendorB_performance_report_q3.xlsx", data: rep }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const g = (r, i) => (i >= 0 ? String(r[i] === undefined || r[i] === null ? "" : r[i]).trim() : "");
  async function readNodes(ctx, files) {
    const m = new Map();
    for (const f of files || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re); const c = { o: I([/^(cell|cell[ _]?name|object|node|ne|name)$/i, /cell|object/i]), s: I([/^(site|site[ _]?id)$/i]), a: I([/^(area|region|cluster|market|zone)$/i]), v: I([/^(vendor|supplier|oem)$/i]), r: I([/^(release|software|sw|version|sw[ _]?release)$/i, /release|version/i]), t: I([/^(terrain|morphology|clutter|environment)$/i]) }; if (c.o < 0) continue; tb.rows.forEach((r) => { const k = g(r, c.o); if (k) m.set(k.toUpperCase(), { name: k, site: g(r, c.s), area: g(r, c.a) || "all", vendor: g(r, c.v), release: g(r, c.r), terrain: g(r, c.t) }); }); }
    return m;
  }
  async function readBook(ctx, files) {
    const defs = [], map = [];
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const I = (re) => tb.idx(re);
      const k = I([/^(kpi|name|indicator)$/i]), fo = I([/^(formula|definition|expression)$/i]), comp = I([/^(component|variable|term|element)$/i]), ex = I([/^(expression|counters?|counter[ _]?formula|mapping)$/i]), v = I([/^(vendor|supplier|oem)$/i]), rl = I([/^(release|software|sw|version)$/i]);
      if (comp >= 0 && ex >= 0 && v >= 0) { const n = I([/^(note|notes|comment|remark)$/i]); tb.rows.forEach((r) => { if (!g(r, comp) || !g(r, ex)) return; let c; try { c = TK.expr.compile(g(r, ex)); } catch (e) { ctx.log(`${g(r, comp)} (${g(r, v)}): ${e.message}`, "e"); return; } map.push({ comp: g(r, comp), vendor: g(r, v), release: g(r, rl), expr: g(r, ex), c, note: g(r, n) }); }); }
      else if (k >= 0 && fo >= 0) { const u = I([/^unit$/i]), b = I([/^(better|direction)$/i]), ag = I([/^(aggregate|aggregation|combine)$/i]), sd = I([/^(standard|source|reference)$/i]); tb.rows.forEach((r) => { if (!g(r, k) || !g(r, fo)) return; let c; try { c = TK.expr.compile(g(r, fo)); } catch (e) { ctx.log(`${g(r, k)}: ${e.message}`, "e"); return; } defs.push({ name: g(r, k), formula: g(r, fo), c, comps: c.ids.filter((x) => !PSEUDO.includes(x)), unit: g(r, u), better: /low|down|less/i.test(g(r, b)) ? "lower" : "higher", agg: /median/i.test(g(r, ag)) ? "median" : "ratio", std: g(r, sd) }); }); }
    }
    return { defs, map };
  }
  async function readSla(ctx, files) {
    const out = [];
    for (const f of files || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re); const c = { ct: I([/^(contract|agreement)$/i]), v: I([/^(vendor|supplier)$/i]), id: I([/^(clause|clause[ _]?id|id|ref)$/i]), t: I([/^(text|clause[ _]?text|wording|description)$/i]), k: I([/^(kpi|metric|indicator)$/i]), op: I([/^(comparator|operator|condition)$/i]), th: I([/^(threshold|target|limit|value)$/i]), sc: I([/^(scope|level|aggregation)$/i]), pa: I([/^(parameter|param|cell[ _]?threshold|percentile)$/i]), pe: I([/^(period|measured|window)$/i]), pn: I([/^(penalty|penalty[ _]?amount|credit)$/i]) }; if (c.k < 0 || c.th < 0 || c.v < 0) continue; tb.rows.forEach((r) => { if (!g(r, c.k)) return; out.push({ contract: g(r, c.ct), vendor: g(r, c.v), id: g(r, c.id), text: g(r, c.t), kpi: g(r, c.k), op: /<|max|below|at most|less/i.test(g(r, c.op)) ? "<=" : ">=", th: TK.num(r[c.th]), scope: (g(r, c.sc) || "network").toLowerCase(), param: TK.num(r[c.pa]), period: /month/i.test(g(r, c.pe)) ? "month" : "quarter", penalty: TK.num(r[c.pn]) }); }); }
    return out;
  }
  async function readVrep(ctx, files) {
    const out = [];
    for (const f of files || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re); const c = { v: I([/^(vendor|supplier)$/i]), m: I([/^(month|period|date)$/i]), k: I([/^(kpi|metric|indicator)$/i]), x: I([/^(value|reported|result)$/i]), fo: I([/^(formula|definition|expression)$/i]) }; if (c.k < 0 || c.x < 0) continue; tb.rows.forEach((r) => { const v = TK.num(r[c.x]); if (!g(r, c.k) || !Number.isFinite(v)) return; let fc = null; if (g(r, c.fo)) { try { fc = TK.expr.compile(g(r, c.fo)); } catch (e) { fc = null; } } out.push({ vendor: g(r, c.v), month: g(r, c.m), kpi: g(r, c.k), value: v, formula: g(r, c.fo), fc, src: f.name }); }); }
    return out;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files;
    ctx.step(0, "run");
    if (!(F.pm || []).length) ctx.fail("PM from each vendor's OSS is needed: every score is computed from it.", [{ what: "PM per vendor", how: "Each vendor's OSS (ENM, U2020/MAE, NetAct, UME): 3GPP XML or CSV, the same period and granularity." }]);
    const nodes = await readNodes(ctx, F.nodes), { defs, map } = await readBook(ctx, F.book), slas = await readSla(ctx, F.sla), vrep = await readVrep(ctx, F.vrep);
    if (!nodes.size) ctx.fail("The node and release list is needed: it tells which vendor and release each object runs.", [{ what: "Node and release list", how: "OSS inventory: object, site, area, vendor, release (terrain optional)." }]);
    if (!defs.length || !map.length) ctx.fail("The shared definitions and the counter mapping per vendor and release are needed: no vendor counter is ever guessed.", [{ what: "KPI definition book", how: "Sheet 1: KPI, formula in shared component names, unit, better, aggregate. Sheet 2: component, vendor, release, expression in that vendor's counters." }]);
    const D = new Map(); let rows = 0, dMin = Infinity, dMax = -Infinity; const fileInfo = [];
    for (const f of F.pm) { const ds = await TK.kpi.load(ctx, [f]); const vs = TK.uniq(ds.objs.map((o) => (nodes.get(String(o).toUpperCase()) || {}).vendor || "not in the node list")); fileInfo.push(`${f.name}: ${ds.objs.length} objects, ${vs.join(", ")}`); ds.rows.forEach((r) => { if (!Number.isFinite(r.value) || !Number.isFinite(r.t)) return; const d = lday(r.t); let a = D.get(r.obj); if (!a) { a = new Map(); D.set(r.obj, a); } let x = a.get(d); if (!x) { x = { c: {}, dur: 0 }; a.set(d, x); } x.c[r.counter] = (x.c[r.counter] || 0) + r.value; x.dur = Math.max(x.dur, r.dur || 86400); rows++; if (d < dMin) dMin = d; if (d > dMax) dMax = d; }); }
    const objs = Array.from(D.keys()), unknown = objs.filter((o) => !nodes.has(String(o).toUpperCase()));
    const vendors = TK.uniq(objs.map((o) => (nodes.get(String(o).toUpperCase()) || {}).vendor).filter(Boolean)).sort();
    ctx.step(0, unknown.length ? "warn" : "ok", `${TK.fmt(rows)} values over ${dMax - dMin + 1} days: ${fileInfo.join("; ")}; ${defs.length} shared KPIs, ${map.length} counter mappings, ${slas.length} SLA clauses, ${vrep.length} vendor-reported values${unknown.length ? `; ${unknown.length} object(s) not in the node list left out` : ""}`);
    ctx.step(1, "ok", `${TK.fmt(TK.time.stats.withZone)} timestamps with a zone, ${TK.fmt(TK.time.stats.noZone)} read in ${TK.fmtOffset(TK.time.defaultOffset)}; days and months counted in local time`);
    // step 2: map each shared component to the vendor's counters for the release each object runs
    ctx.step(2, "run");
    const comps = TK.uniq(defs.flatMap((d) => d.comps));
    const mapFor = (vendor, release, comp) => { const ok = map.filter((m) => m.comp === comp && m.vendor.toLowerCase() === String(vendor).toLowerCase()); return ok.find((m) => m.release && m.release.toLowerCase() === String(release).toLowerCase()) || ok.find((m) => !m.release || /^(all|any|\*)$/i.test(m.release)) || null; };
    const cellInfo = new Map(); objs.forEach((o) => { const n = nodes.get(String(o).toUpperCase()); if (!n || !n.vendor) return; const mp = {}; comps.forEach((c) => (mp[c] = mapFor(n.vendor, n.release, c))); cellInfo.set(o, Object.assign({}, n, { mp })); });
    const relGroups = TK.groupBy(Array.from(cellInfo.values()), (c) => `${c.vendor}|${c.release}`);
    const gaps = []; relGroups.forEach((cs, k) => { const [v, r] = k.split("|"); const miss = comps.filter((c) => !cs[0].mp[c]); if (miss.length) gaps.push({ vendor: v, release: r, miss, n: cs.length }); });
    ctx.step(2, gaps.length ? "warn" : "ok", `${relGroups.size} vendor and release group(s); ${comps.length} shared components mapped${gaps.length ? `; no counter for ${gaps.map((x) => `${x.miss.join(", ")} in ${x.vendor} ${x.release || "(any release)"}`).join("; ")}` : " for every group"}`);
    // components per object and day
    const CD = new Map(); let missCnt = 0;
    cellInfo.forEach((ci, o) => { const a = D.get(o), out = new Map(); a.forEach((x, d) => { const v = { period_s: x.dur }; comps.forEach((c) => { const m = ci.mp[c]; if (!m) return; if (!m.c.ids.every((id) => x.c[id] !== undefined)) { missCnt++; return; } const y = TK.expr.eval(m.c, x.c); if (Number.isFinite(y)) v[c] = y; }); out.set(d, v); }); CD.set(o, out); });
    // step 3: one definition applied
    ctx.step(3, "run");
    const months = []; for (let d = dMin; d <= dMax; d++) { const x = new Date(d * DAY), k = `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}`; if (!months.length || months[months.length - 1].k !== k) months.push({ k, a: d, b: d, lab: `${MONL[x.getUTCMonth()]} ${x.getUTCFullYear()}`, short: MON[x.getUTCMonth()] }); else months[months.length - 1].b = d; }
    months.forEach((m) => { const x = new Date(m.a * DAY); m.full = m.a === Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), 1) / DAY && m.b === Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 1) / DAY - 1; });
    const Q = { k: "q", a: dMin, b: dMax, lab: `${months[0].short} to ${months[months.length - 1].short} ${new Date(dMax * DAY).getUTCFullYear()}`, short: "quarter" };
    const fullM = months.filter((m) => m.full);
    const comparable = (k, o) => { const ci = cellInfo.get(o); return ci && k.comps.every((c) => ci.mp[c]); };
    const cellVal = (k, o, P) => { const a = CD.get(o); if (!a) return NaN; const s = {}; let n = 0; for (let d = P.a; d <= P.b; d++) { const v = a.get(d); if (!v || !k.comps.every((c) => v[c] !== undefined)) continue; n++; k.comps.concat(PSEUDO).forEach((c) => (s[c] = (s[c] || 0) + v[c])); } return n ? TK.kpi.val(k, { c: s }) : NaN; };
    const agg = (k, cells, P) => { const cs = cells.filter((o) => comparable(k, o)); if (!cs.length) return { v: NaN, n: 0, nc: cells.length }; if (k.agg === "median") { const vs = cs.map((o) => cellVal(k, o, P)).filter(Number.isFinite); return { v: TK.median(vs), n: vs.length, nc: cells.length - cs.length }; } const s = {}; let n = 0; cs.forEach((o) => { const a = CD.get(o); for (let d = P.a; d <= P.b; d++) { const v = a.get(d); if (!v || !k.comps.every((c) => v[c] !== undefined)) continue; n++; k.comps.concat(PSEUDO).forEach((c) => (s[c] = (s[c] || 0) + v[c])); } }); return { v: n ? TK.kpi.val(k, { c: s }) : NaN, n: cs.length, nc: cells.length - cs.length }; };
    const cellsOf = (vendor, area) => Array.from(cellInfo.entries()).filter(([, c]) => c.vendor === vendor && (!area || c.area === area)).map(([o]) => o);
    const areasOf = (vendor) => TK.uniq(Array.from(cellInfo.values()).filter((c) => c.vendor === vendor).map((c) => c.area)).sort();
    const S = defs.map((k) => { const by = vendors.map((v) => { const all = cellsOf(v); const x = agg(k, all, Q); return { vendor: v, v: x.v, n: x.n, nc: x.nc, months: fullM.map((m) => agg(k, all, m).v), areas: areasOf(v).map((a) => ({ area: a, v: agg(k, cellsOf(v, a), Q).v })) }; }); const ok = by.filter((b) => Number.isFinite(b.v)); const best = ok.length ? (k.better === "lower" ? Math.min(...ok.map((b) => b.v)) : Math.max(...ok.map((b) => b.v))) : NaN; by.forEach((b) => (b.best = Number.isFinite(b.v) && b.v === best)); return { k, by }; });
    ctx.step(3, "ok", S.map((s) => `${s.k.name}: ${s.by.map((b) => `${b.vendor.replace(/^vendor /i, "")} ${Number.isFinite(b.v) ? fmtV(s.k, b.v) : "not comparable"}${b.nc && Number.isFinite(b.v) ? ` (${b.nc} cells not comparable)` : ""}`).join(", ")}`).join("; "));
    // step 4: clauses measured as written
    ctx.step(4, "run");
    const kpiBy = (n) => defs.find((d) => d.name.toLowerCase() === String(n).toLowerCase());
    const cmp = (op, v, th) => (op === "<=" ? v <= th : v >= th);
    const clauses = slas.map((c) => {
      const k = kpiBy(c.kpi), x = Object.assign({}, c, { values: [], status: "", why: "" });
      if (!k) return Object.assign(x, { status: "not measurable", why: `no shared definition named ${c.kpi}` });
      const cells = cellsOf(c.vendor), cc = cells.filter((o) => comparable(k, o));
      if (!cells.length) return Object.assign(x, { status: "not measurable", why: `no PM for ${c.vendor}` });
      if (!cc.length) return Object.assign(x, { status: "not measurable", why: `${c.vendor}'s PM carries no counter for ${k.comps.filter((cp) => !cellInfo.get(cells[0]).mp[cp]).join(", ")}: the clause cannot be measured as written` });
      const per = c.period === "month" ? fullM : [Q], areas = areasOf(c.vendor);
      per.forEach((P) => {
        if (c.scope.startsWith("each")) areas.forEach((a) => { const v = agg(k, cellsOf(c.vendor, a), P).v; x.values.push({ p: P.short, where: a, v, ok: cmp(c.op, v, c.th) }); });
        else if (c.scope.startsWith("worst")) { const vs = areas.map((a) => ({ a, v: agg(k, cellsOf(c.vendor, a), P).v })).filter((y) => Number.isFinite(y.v)); const w = vs.sort((p, q) => (k.better === "lower" ? q.v - p.v : p.v - q.v))[0]; x.values.push({ p: P.short, where: w ? `worst: ${w.a}` : "", v: w ? w.v : NaN, ok: w ? cmp(c.op, w.v, c.th) : false }); }
        else if (c.scope.startsWith("cell")) { const vs = cc.map((o) => cellVal(k, o, P)).filter(Number.isFinite); const meet = vs.filter((v) => (k.better === "lower" ? v <= c.param : v >= c.param)).length; const sh = vs.length ? (100 * meet) / vs.length : NaN; x.values.push({ p: P.short, where: `${meet} of ${vs.length} cells at ${c.param}${k.unit === "%" ? " %" : ""}`, v: sh, ok: cmp(c.op, sh, c.th), share: true }); }
        else if (c.scope.startsWith("percentile")) { const vs = cc.map((o) => cellVal(k, o, P)).filter(Number.isFinite); const v = TK.quantile(vs, c.param / 100); x.values.push({ p: P.short, where: `${c.param}th percentile of ${vs.length} cells`, v, ok: cmp(c.op, v, c.th) }); }
        else { const v = agg(k, cells, P).v; x.values.push({ p: P.short, where: "network", v, ok: cmp(c.op, v, c.th) }); }
      });
      x.status = x.values.every((y) => y.ok) ? "met" : "missed"; x.k = k; x.partial = cells.length - cc.length;
      x.why = x.values.filter((y) => !y.ok).map((y) => `${y.p}${y.where && y.where !== "network" ? ` ${y.where}` : ""}: ${y.share ? `${TK.fmt(y.v, 1)} %` : fmtV(k, y.v)}`).join("; ");
      return x;
    });
    const slaBy = vendors.map((v) => { const cs = clauses.filter((c) => c.vendor === v); return { vendor: v, n: cs.length, met: cs.filter((c) => c.status === "met").length, missed: cs.filter((c) => c.status === "missed").length, nm: cs.filter((c) => c.status === "not measurable").length, pen: TK.sum(cs.filter((c) => c.status === "missed").map((c) => (Number.isFinite(c.penalty) ? c.penalty : 0))) }; });
    ctx.step(4, clauses.some((c) => c.status !== "met") ? "warn" : "ok", slaBy.map((s) => `${s.vendor}: ${s.met} of ${s.n} met${s.missed ? `, ${s.missed} missed` : ""}${s.nm ? `, ${s.nm} not measurable` : ""}`).join("; "));
    // step 5: not comparable marked; vendor reports reproduced
    ctx.step(5, "run");
    const nc = []; S.forEach((s) => s.by.forEach((b) => { if (!Number.isFinite(b.v)) nc.push({ kpi: s.k.name, vendor: b.vendor, why: "no counter mapped for this vendor", cells: b.nc }); else if (b.nc) nc.push({ kpi: s.k.name, vendor: b.vendor, why: `${b.nc} cells on a release without the counter`, cells: b.nc, partial: true }); }));
    const recon = vrep.map((r) => {
      const k = kpiBy(r.kpi), mo = fullM.find((m) => r.month.startsWith(m.k) || (TK.parseTime(r.month) && lday(TK.parseTime(r.month)) >= m.a && lday(TK.parseTime(r.month)) <= m.b)) || null, cells = cellsOf(r.vendor);
      const x = Object.assign({}, r, { k, mo, shared: k && mo ? agg(k, cells, mo).v : NaN });
      if (r.fc && mo) { const s = {}; let any = false; cells.forEach((o) => { const a = D.get(o); for (let d = mo.a; d <= mo.b; d++) { const y = a.get(d); if (!y || !r.fc.ids.every((id) => y.c[id] !== undefined)) continue; any = true; r.fc.ids.forEach((id) => (s[id] = (s[id] || 0) + y.c[id])); } }); x.repro = any ? TK.expr.eval(r.fc, s) : NaN; const ci = cells.length ? cellInfo.get(cells[0]) : null; const used = new Set(k && ci ? k.comps.flatMap((cp) => (ci.mp[cp] ? ci.mp[cp].c.ids : [])) : []); x.left = Array.from(used).filter((id) => !r.fc.ids.includes(id)); x.extra = r.fc.ids.filter((id) => !used.has(id)); }
      x.diff = x.value - x.shared; x.flag = Number.isFinite(x.shared) && Math.abs(x.diff) > Math.max(0.01, Math.abs(x.shared) * 0.02);
      return x;
    });
    ctx.step(5, nc.length || recon.some((r) => r.flag) ? "warn" : "ok", `${nc.length ? nc.map((n) => `${n.kpi} for ${n.vendor}: not comparable${n.partial ? ` on ${n.cells} cells` : ""}`).join("; ") : "every KPI comparable for every vendor"}${recon.length ? `; ${recon.filter((r) => r.flag).length} of ${recon.length} vendor-reported values differ from the shared definition${recon.filter((r) => r.left && r.left.length).length ? ` (formula leaves out ${TK.uniq(recon.flatMap((r) => r.left || [])).join(", ")})` : ""}` : ""}`);
    // cells that pull each vendor down, by leaving each one out
    const pull = []; S.forEach((s) => s.by.forEach((b) => { if (!Number.isFinite(b.v) || s.k.agg === "median") return; const cs = cellsOf(b.vendor).filter((o) => comparable(s.k, o)); cs.forEach((o) => { const w = agg(s.k, cs.filter((x) => x !== o), Q).v; const d = s.k.better === "lower" ? b.v - w : w - b.v; if (d > 0) pull.push({ kpi: s.k.name, vendor: b.vendor, cell: o, area: cellInfo.get(o).area, release: cellInfo.get(o).release, v: cellVal(s.k, o, Q), d, k: s.k }); }); }));
    pull.sort((a, b) => b.d - a.d);
    const pullTop = []; TK.groupBy(pull, (p) => `${p.vendor}|${p.kpi}`).forEach((ps) => pullTop.push(...ps.slice(0, 2))); pullTop.sort((a, b) => a.vendor.localeCompare(b.vendor) || a.kpi.localeCompare(b.kpi) || b.d - a.d);
    const areaCtx = vendors.flatMap((v) => areasOf(v).map((a) => { const cs = cellsOf(v, a); const tr = TK.mean(cs.map((o) => { let s = 0, n = 0; CD.get(o).forEach((y) => { if (y.rrc_att !== undefined) { s += y.rrc_att; n++; } }); return n ? s / n : NaN; })); const ci = cellInfo.get(cs[0]); return { vendor: v, area: a, cells: cs.length, terrain: ci ? ci.terrain : "", load: tr, rels: TK.uniq(cs.map((o) => cellInfo.get(o).release)).join(", ") }; }));
    return { vendors, S, clauses, slaBy, nc, recon, pull, pullTop, gaps, areaCtx, months: fullM, Q, defs, map, cellInfo, fileInfo, nCells: cellInfo.size };
  }

  /* ---------- visuals ---------- */
  function matrixSvg(res) {
    const V = res.vendors, rows = res.S.map((s) => s.k.name).concat(["SLA clauses met"]);
    const vals = res.S.map((s) => { const ok = s.by.filter((b) => Number.isFinite(b.v)); const best = Math.max(...ok.map((b) => (s.k.better === "lower" ? -b.v : b.v))), worst = Math.min(...ok.map((b) => (s.k.better === "lower" ? -b.v : b.v))); return s.by.map((b) => (!Number.isFinite(b.v) ? NaN : best === worst ? 0.08 : 0.06 + (0.78 * (best - (s.k.better === "lower" ? -b.v : b.v))) / (best - worst))); });
    vals.push(res.slaBy.map((x) => (!x.n ? NaN : !x.missed ? 0.06 : Math.min(0.95, 0.35 + (1.5 * x.missed) / Math.max(1, x.n - x.nm)))));
    const txt = res.S.map((s) => s.by.map((b) => (Number.isFinite(b.v) ? fmtV(s.k, b.v) + (b.nc ? " *" : "") : "not comparable"))).concat([res.slaBy.map((x) => `${x.met} of ${x.n}${x.nm ? ` · ${x.nm} n/m` : ""}`)]);
    const marks = []; res.slaBy.forEach((x, j) => { if (x.missed) marks.push({ r: rows.length - 1, c: j }); }); res.recon.filter((r) => r.flag).forEach((r) => { const i = res.S.findIndex((s) => s.k === r.k), j = V.indexOf(r.vendor); if (i >= 0 && j >= 0) marks.push({ r: i, c: j }); });
    return TK.viz.heat(rows, V, vals, txt, { lw: 190, cw: Math.min(180, Math.floor(560 / V.length)), marks });
  }
  function slaSvg(res) {
    const w = 760, lw = 120, rh = 44, T = 30, h = T + res.slaBy.length * rh + 4, bw = w - lw - 170; let s = "", lx = lw;
    [["met", "var(--green)"], ["missed", "var(--red)"], ["not measurable", "var(--muted)"]].forEach(([t, c]) => { s += `<rect x="${lx}" y="6" width="12" height="12" rx="3" fill="${c}"/><text x="${lx + 17}" y="16" class="vs">${t}</text>`; lx += t.length * 6.6 + 34; });
    res.slaBy.forEach((x, i) => { const y = T + i * rh; s += `<text x="0" y="${y + 21}" class="vl">${TK.esc(x.vendor)}</text>`; let px = lw; [[x.met, "var(--green)"], [x.missed, "var(--red)"], [x.nm, "var(--muted)"]].forEach(([n, c]) => { if (!n) return; const ww = (bw * n) / Math.max(1, x.n); s += `<rect x="${px}" y="${y + 6}" width="${ww - 2}" height="24" rx="4" fill="${c}"/>`; if (ww > 22) s += `<text x="${px + ww / 2}" y="${y + 23}" text-anchor="middle" class="vb">${n}</text>`; px += ww; }); s += `<text x="${w - 4}" y="${y + 23}" text-anchor="end" class="vv">${x.met} of ${x.n} met</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function areaSvg(res) {
    const ks = res.S.filter((s) => s.k.agg !== "median" || true), rows = res.areaCtx.map((a) => `${a.area} · ${a.vendor.replace(/^Vendor /i, "")}${a.terrain ? ` · ${a.terrain}` : ""}`);
    const vals = res.areaCtx.map((a) => ks.map((s) => { const all = res.areaCtx.map((b) => { const by = s.by.find((x) => x.vendor === b.vendor); const ar = by && by.areas.find((y) => y.area === b.area); return ar ? ar.v : NaN; }).filter(Number.isFinite); const by = s.by.find((x) => x.vendor === a.vendor); const ar = by && by.areas.find((y) => y.area === a.area); if (!ar || !Number.isFinite(ar.v) || all.length < 2) return NaN; const lo = Math.min(...all), hi = Math.max(...all); const pos = hi === lo ? 0 : (ar.v - lo) / (hi - lo); return 0.06 + 0.8 * (s.k.better === "lower" ? pos : 1 - pos); }));
    const txt = res.areaCtx.map((a) => ks.map((s) => { const by = s.by.find((x) => x.vendor === a.vendor); const ar = by && by.areas.find((y) => y.area === a.area); return ar && Number.isFinite(ar.v) ? fmtV(s.k, ar.v) : "n/c"; }));
    const short = (n) => { const x = n.replace(/^median /i, "").replace(/ rate$/i, ""); return x.charAt(0).toUpperCase() + x.slice(1); };
    return TK.viz.heat(rows, ks.map((s) => short(s.k.name)), vals, txt, { lw: 200, cw: Math.floor(540 / ks.length) });
  }
  function reconSvg(res) {
    const rs = res.recon.filter((r) => Number.isFinite(r.shared)); if (!rs.length) return "";
    const w = 760, lw = 230, rh = 46, T = 30, h = T + rs.length * rh + 6, all = rs.flatMap((r) => [r.value, r.shared]), nk = TK.viz.nice(Math.min(...all) * 0.9, Math.max(...all) * 1.05, 4), X = (v) => lw + ((w - lw - 30) * (v - nk.lo)) / (nk.hi - nk.lo);
    let s = `<circle cx="${lw}" cy="12" r="6" fill="var(--amber)"/><text x="${lw + 12}" y="16" class="vs">vendor's own report</text><circle cx="${lw + 170}" cy="12" r="6" fill="var(--navy)"/><text x="${lw + 182}" y="16" class="vs">shared definition</text>`;
    rs.forEach((r, i) => { const y = T + i * rh + 16; s += `<text x="0" y="${y - 2}" class="vl">${TK.esc(`${r.vendor} · ${r.kpi}`)}</text><text x="0" y="${y + 15}" class="vs">${TK.esc(r.mo ? r.mo.lab : r.month)}</text><line x1="${X(r.value)}" x2="${X(r.shared)}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="4"/><circle cx="${X(r.value)}" cy="${y}" r="7" fill="var(--amber)"/><circle cx="${X(r.shared)}" cy="${y}" r="7" fill="var(--navy)"/><text x="${X(Math.max(r.value, r.shared)) + 12}" y="${y + 5}" class="vv">${TK.esc(`${fmtV(r.k, r.value)} to ${fmtV(r.k, r.shared)}`)}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function tilesOf(res) {
    const T = [{ k: "Vendors compared", v: String(res.vendors.length), d: `${res.nCells} cells · one definition per KPI`, state: "info" }];
    res.slaBy.forEach((x) => T.push({ k: `${x.vendor} · SLA`, v: `${x.met} of ${x.n}`, d: x.missed ? `${x.missed} missed${x.nm ? ` · ${x.nm} not measurable` : ""}` : x.nm ? `${x.nm} not measurable` : "every clause met", state: x.missed ? "bad" : x.nm ? "warn" : "good" }));
    const f = res.recon.filter((r) => r.flag); T.push({ k: "Vendor reports checked", v: `${res.recon.length}`, d: f.length ? `${f.length} differ from the shared definition` : "all match", state: f.length ? "warn" : "good" });
    const full = res.nc.filter((n) => !n.partial), part = res.nc.filter((n) => n.partial);
    T.push({ k: "Not comparable", v: String(full.length), d: [full.map((n) => `${n.kpi}, ${n.vendor.replace(/^Vendor /i, "")}`).slice(0, 2).join(" · "), part.length ? `partial: ${part.map((n) => `${n.kpi.toLowerCase()}, ${n.vendor.replace(/^Vendor /i, "")}`).slice(0, 2).join(" · ")}` : ""].filter(Boolean).join(" · ") || "none", state: res.nc.length ? "warn" : "good" });
    return T;
  }
  function render(res, el) {
    el.append(TK.ui.tiles(tilesOf(res)));
    const mx = matrixSvg(res); el.appendChild(TK.ui.card(`Vendors side by side · same definitions · ${res.Q.lab}`, mx, { svg: mx, png: "Vendors_Side_By_Side", src: "green best · red worst on each row · outlined: SLA misses and reports that differ · * part of the cells not comparable", note: res.nc.length ? `Not comparable: ${res.nc.map((n) => `${n.kpi} for ${n.vendor} (${n.why})`).join("; ")}. Never estimated.` : "" }));
    const sl = slaSvg(res); el.appendChild(TK.ui.card("SLA clauses, measured as written", sl, { svg: sl, png: "SLA_Compliance", src: "each clause on its own scope and period, every month where it says each month" }));
    const missed = res.clauses.filter((c) => c.status !== "met"); if (missed.length) el.appendChild(TK.ui.card("Clauses missed or not measurable", TK.ui.table(["Vendor", "Clause", "As written", "Threshold", "Status", "Measured"], missed.map((c) => [c.vendor, c.id, c.text, `${c.op === "<=" ? "≤" : "≥"} ${c.th}`, TK.ui.pill(c.status, c.status === "missed" ? "red" : "gray"), c.why]))));
    const rc = reconSvg(res); if (rc) { el.appendChild(TK.ui.card("Vendor reports against the shared definition", rc, { svg: rc, png: "Vendor_Report_Check", src: "the vendor's own formula re-run on its own counters, then the shared definition" })); el.appendChild(TK.ui.card("Why the vendor figures differ", TK.ui.findings(res.recon.filter((r) => r.flag).map((r) => ({ t: `${r.vendor} · ${r.kpi} · ${r.mo ? r.mo.lab : r.month}: reported ${fmtV(r.k, r.value)}, shared definition ${fmtV(r.k, r.shared)}`, x: `${Number.isFinite(r.repro) ? `Their formula re-run on their counters gives ${fmtV(r.k, r.repro)}${Math.abs(r.repro - r.value) < 0.02 ? ", the figure they reported" : ""}. ` : ""}${r.left && r.left.length ? `It leaves out ${r.left.join(", ")}, which the shared definition counts.` : r.formula ? "" : "No formula came with the report."}`, tone: "amber" }))))); }
    const ar = areaSvg(res); el.appendChild(TK.ui.card("Per area, on equal terms", ar, { svg: ar, png: "Areas_Side_By_Side", src: "green best · red worst across the areas · terrain from your node list" }));
    el.appendChild(TK.ui.card("Area context", TK.ui.table(["Vendor", "Area", "Terrain", "Cells", "Releases", "Setup attempts per cell per day"], res.areaCtx.map((a) => [a.vendor, a.area, a.terrain, a.cells, a.rels, Number.isFinite(a.load) ? Math.round(a.load) : "–"]))));
    if (res.pull.length) el.appendChild(TK.ui.card("Cells that pull each vendor down", TK.ui.table(["Vendor", "KPI", "Cell", "Area", "Release", "Cell value", "Vendor figure without it, better by"], res.pullTop.map((p) => [p.vendor, p.kpi, p.cell, p.area, p.release, fmtV(p.k, p.v), p.k.unit === "%" ? `${TK.fmt(p.d, p.d < 0.001 ? 4 : 3)} pt` : TK.fmt(p.d, 2)])), { note: "Each cell left out in turn and the vendor's figure recomputed." }));
  }

  /* ---------- deliverables ---------- */
  const bookRows = (res) => res.map.map((m) => [m.comp, m.vendor, m.release || "all releases", m.expr, m.note]);
  async function scorecardDoc(res, fmt) {
    const blocks = [{ tiles: tilesOf(res).map((t) => ({ k: t.k, v: t.v, d: t.d })) }, { h: "Side by side" }, { svg: matrixSvg(res), caption: "Same definitions for every vendor" }, { h: "SLA clauses" }, { svg: slaSvg(res), caption: "Measured as written" }];
    const missed = res.clauses.filter((c) => c.status !== "met"); if (missed.length) blocks.push({ table: { headers: ["Vendor", "Clause", "As written", "Status", "Measured"], rows: missed.map((c) => [c.vendor, c.id, c.text, c.status, c.why]) } });
    const rc = reconSvg(res); if (rc) blocks.push({ h: "Vendor reports" }, { svg: rc, caption: "Reported against the shared definition" }, { bullets: res.recon.filter((r) => r.flag).map((r) => `${r.vendor} ${r.kpi} ${r.mo ? r.mo.lab : r.month}: reported ${fmtV(r.k, r.value)}, shared ${fmtV(r.k, r.shared)}${r.left && r.left.length ? `; their formula leaves out ${r.left.join(", ")}` : ""}`) });
    blocks.push({ h: "Per area" }, { svg: areaSvg(res), caption: "Areas compared on the same definitions" });
    res.vendors.forEach((v) => { const pl = res.pull.filter((p) => p.vendor === v).slice(0, 6); const cl = res.clauses.filter((c) => c.vendor === v && c.status !== "met"); blocks.push({ pagebreak: true }, { h: v }, { bullets: res.S.map((s) => { const b = s.by.find((x) => x.vendor === v); return `${s.k.name}: ${Number.isFinite(b.v) ? fmtV(s.k, b.v) : "not comparable"}${b.best ? " (best)" : ""}`; }).concat(cl.map((c) => `${c.id} ${c.status}: ${c.why}`)) }); if (pl.length) blocks.push({ table: { headers: ["KPI", "Cell", "Area", "Cell value", "Pull"], rows: pl.map((p) => [p.kpi, p.cell, p.area, fmtV(p.k, p.v), p.k.unit === "%" ? `${TK.fmt(p.d, p.d < 0.001 ? 4 : 3)} pt` : TK.fmt(p.d, 2)]) } }); });
    return TK.makeDoc({ title: `Vendor scorecards · ${res.Q.lab}`, subtitle: `${res.vendors.join(", ")} · one definition per KPI · SLA clauses measured as written`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }
  async function slides(res) {
    const im = async (svg) => { const x = await TK.svgRaster(svg, "png", 2); return { png: x.bytes, w: x.w, h: x.h }; };
    const S = [{ title: `Vendors side by side · ${res.Q.lab}`, img: await im(matrixSvg(res)), full: true, note: "Green best, red worst on each row; one definition for every vendor" }, { title: "SLA clauses measured as written", img: await im(slaSvg(res)), full: true, note: res.slaBy.map((x) => `${x.vendor} ${x.met} of ${x.n}`).join(" · ") }];
    const rc = reconSvg(res); if (rc) S.push({ title: "Vendor reports against the shared definition", img: await im(rc), bullets: res.recon.filter((r) => r.flag).map((r) => `${r.vendor} ${r.kpi}: ${fmtV(r.k, r.value)} reported, ${fmtV(r.k, r.shared)} shared${r.left && r.left.length ? `; leaves out ${r.left.join(", ")}` : ""}`).slice(0, 4), small: true });
    for (const v of res.vendors) { const pl = res.pull.filter((p) => p.vendor === v).slice(0, 4), cl = res.clauses.filter((c) => c.vendor === v && c.status !== "met"); S.push({ title: v, kicker: res.S.map((s) => { const b = s.by.find((x) => x.vendor === v); return `${s.k.name.replace(/^Median /, "")} ${Number.isFinite(b.v) ? fmtV(s.k, b.v) : "n/c"}`; }).join(" · "), bullets: cl.map((c) => `${c.id} ${c.status}: ${c.why || c.text}`).concat(pl.map((p) => `${p.cell} (${p.area}) pulls ${p.kpi.toLowerCase()} down by ${p.k.unit === "%" ? `${TK.fmt(p.d, p.d < 0.001 ? 4 : 3)} pt` : TK.fmt(p.d, 2)}`)).slice(0, 7), small: true }); }
    return TK.pptx.write({ title: `Vendor scorecards · ${res.Q.lab}`, slides: S });
  }
  const slaXlsx = (res) => TK.xlsx.write([
    { name: "SLA compliance", headers: ["Contract", "Vendor", "Clause", "As written", "KPI", "Threshold", "Scope", "Period", "Status", "Missed where", "Measured values", "Penalty if missed"], rows: res.clauses.map((c) => [c.contract, c.vendor, c.id, c.text, c.kpi, `${c.op} ${c.th}`, c.scope + (Number.isFinite(c.param) ? ` (${c.param})` : ""), c.period === "month" ? "each month" : "quarter", c.status, c.status === "missed" ? c.why : c.status === "not measurable" ? c.why : "", (c.values || []).map((y) => `${y.p}${y.where && y.where !== "network" ? ` ${y.where}` : ""} ${Number.isFinite(y.v) ? (y.share ? `${TK.fmt(y.v, 1)} %` : fmtV(c.k, y.v)) : "–"}${y.ok ? "" : " ✗"}`).join("; "), Number.isFinite(c.penalty) ? c.penalty : ""]), flagCol: 8 },
    { name: "Per vendor", headers: ["Vendor", "Clauses", "Met", "Missed", "Not measurable", "Penalties on missed clauses"], rows: res.slaBy.map((x) => [x.vendor, x.n, x.met, x.missed, x.nm, x.pen || ""]) },
    { name: "KPIs side by side", headers: ["KPI", "Vendor", res.Q.lab].concat(res.months.map((m) => m.lab)).concat(["Cells not comparable"]), rows: res.S.flatMap((s) => s.by.map((b) => [s.k.name, b.vendor, Number.isFinite(b.v) ? Math.round(b.v * 1000) / 1000 : "not comparable"].concat(b.months.map((v) => (Number.isFinite(v) ? Math.round(v * 1000) / 1000 : ""))).concat([b.nc || ""]))) },
    { name: "Cells pulling down", headers: ["Vendor", "KPI", "Cell", "Area", "Release", "Cell value", "Vendor better without it by"], rows: res.pull.map((p) => [p.vendor, p.kpi, p.cell, p.area, p.release, Math.round(p.v * 1000) / 1000, Math.round(p.d * 10000) / 10000]) },
    { name: "Vendor reports", headers: ["Vendor", "Month", "KPI", "Reported", "Their formula", "Their formula re-run", "Shared definition", "Difference", "Left out of their formula"], rows: res.recon.map((r) => [r.vendor, r.month, r.kpi, r.value, r.formula, Number.isFinite(r.repro) ? Math.round(r.repro * 1000) / 1000 : "", Number.isFinite(r.shared) ? Math.round(r.shared * 1000) / 1000 : "", Number.isFinite(r.diff) ? Math.round(r.diff * 1000) / 1000 : "", (r.left || []).join(", ")]) },
  ], { title: "SLA compliance" });
  async function bookDoc(res, fmt) {
    const blocks = [{ p: "Each KPI is defined once in shared component names and mapped to each vendor's own counters for the release it runs. A KPI a vendor's release cannot support is marked not comparable and never estimated." }, { h: "Definitions" }, { table: { headers: ["KPI", "Formula", "Unit", "Better", "Combined as", "Standard"], rows: res.defs.map((d) => [d.name, d.formula, d.unit, d.better, d.agg === "median" ? "median of the cells" : "sums, then the formula", d.std]) } }, { h: "Counter mapping per vendor and release" }, { table: { headers: ["Component", "Vendor", "Release", "Expression", "Note"], rows: bookRows(res) } }];
    if (res.gaps.length || res.nc.length) blocks.push({ h: "Not comparable" }, { bullets: res.gaps.map((x) => `${x.vendor} ${x.release || ""}: no counter for ${x.miss.join(", ")} (${x.n} cells)`).concat(res.nc.map((n) => `${n.kpi} for ${n.vendor}: ${n.why}`)) });
    blocks.push({ h: "Method" }, { bullets: ["period_s is the seconds each cell reported, added from the reporting period of each row.", "Ratio KPIs sum their components over cells and days, then apply the formula; median KPIs compute each cell first.", "SLA clauses are measured on their own scope and period: network, each area, worst area, share of cells, or a percentile of cells; monthly clauses must hold every month.", "Vendor reports are re-run with the vendor's own formula on its own counters before being compared with the shared definition."] });
    return TK.makeDoc({ title: "KPI definition book", subtitle: `${res.defs.length} shared KPIs · ${res.map.length} counter mappings · ${res.vendors.length} vendors`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }

  TK.tool({
    code: "MG-02", name: "Vendor Scorecard", cat: "Management & Decisions", kit: "RAN · RF · Core Toolkit", value: "Compares your radio vendors with the same KPI formulas on their own counters, and checks each service level clause in their contracts as it is written.",
    intro: "Load each vendor's PM for the same months, the list of nodes with their releases, and a book that maps your shared KPI terms to each vendor's counters. Add the contract clauses, and any report a vendor sent you, to have those checked too.",
    /*who*/ who: "For vendor managers, contract owners and radio performance teams.", /*end*/
    /*limits*/ limits: [
      "The comparison is only as good as the counter mapping you load. The tool uses that mapping as it is and does not know the vendors' counters itself.",
      "Vendors in different areas face different traffic and terrain. The area table shows both, but no figure is corrected for them.",
      "A clause that no loaded counter can answer is marked not measurable. That is neither a pass nor a miss.",
    ], /*end*/
    /*sources*/ sources: [
      ["3GPP TS 32.450", "https://www.3gpp.org/dynareport/32450.htm", "the accessibility, retainability and availability KPI families the shared formulas follow"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const miss = r.slaBy.filter((x) => x.missed), w = TK.sortBy(miss, (x) => -x.missed)[0], n = TK.sum(r.slaBy.map((x) => x.n)), fl = r.recon.filter((x) => x.flag), nm = TK.sum(r.slaBy.map((x) => x.nm)), one = TK.sortBy(fl, (x) => -Math.abs(x.diff))[0];
      const a = !n ? `${r.vendors.length} vendors are compared on ${r.S.length} shared KPIs. No contract clause was loaded.` : w ? `<b>${w.vendor}</b> missed <b>${w.missed} of ${w.n}</b> contract clauses${miss.length > 1 ? `, and ${miss.filter((x) => x !== w).map((x) => `${x.vendor} missed ${x.missed}`).join(", ")}` : ", and no other vendor missed any"}.` : `No vendor missed a clause that could be measured.`;
      return a + (nm ? ` ${nm} ${nm > 1 ? "clauses" : "clause"} could not be measured from the counters loaded.` : "") + (one ? ` ${one.vendor} reported ${one.kpi.toLowerCase()} of ${fmtV(one.k, one.value)} for ${one.mo.lab}; the shared formula gives <b>${fmtV(one.k, one.shared)}</b>.` : "");
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { missed: r.clauses.filter((c) => c.status === "missed").map((c) => `${c.vendor} ${c.id}`).join(", "), not_measurable: r.clauses.filter((c) => c.status === "not measurable").map((c) => `${c.vendor} ${c.id}`).join(", "), met: r.clauses.filter((c) => c.status === "met").length };
      r.S.forEach((s) => s.by.forEach((b) => { f[`${s.k.name} ${b.vendor}`] = Number.isFinite(b.v) ? b.v : "none"; })); r.recon.forEach((x) => { f[`shared ${x.month}`] = x.shared; f[`repro ${x.month}`] = x.repro; });
      r.vendors.forEach((v) => { const p = r.pull.find((x) => x.vendor === v && x.kpi === "Availability"); f[`pulls down ${v}`] = p ? p.cell : ""; }); return f;
    }, /*end*/
    seeHint: "Vendors side by side on one definition, SLA compliance clause by clause, and where vendor reports differ and why",
    tz: 120,
    inputs: [
      { id: "pm", name: "PM per vendor", get: "Each vendor's OSS · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV · same period and granularity", accept: ".xml,.csv,.xlsx,.zip,.txt,.gz" },
      { id: "nodes", name: "Node and release list", get: "OSS inventory", fmt: "CSV · object, site, area, vendor, release, terrain", accept: ".csv,.xlsx,.txt" },
      { id: "book", name: "KPI definitions and counter mapping", get: "Your performance team, from each vendor's PM documentation", fmt: "XLSX · shared formulas; component, vendor, release, expression", accept: ".xlsx,.csv,.txt" },
      { id: "sla", name: "SLA clauses", get: "Contracts", fmt: "Clause text with KPI, threshold, scope and period as written", accept: ".xlsx,.csv,.txt" },
      { id: "vrep", name: "Vendor-supplied reports", get: "Vendor performance reports", fmt: "XLSX · vendor, month, KPI, value, their formula · optional", accept: ".xlsx,.csv,.txt", optional: true },
    ],
    steps: ["Integrity check", "Time to UTC", "Counters mapped per release", "One definition applied", "Clauses measured as written", "Not comparable marked"],
    miss: "If a vendor's release has no counter for a KPI, that KPI is marked not comparable for the cells on that release. Nothing is filled in.",
    sample, run, render,
    deliver: [
      { name: "Vendor_Scorecards", fmt: ["pdf", "pptx"], desc: "The vendors side by side, area by area, for the service review.", make: async (res, f) => (f === "pptx" ? slides(res) : scorecardDoc(res, f)) },
      { name: "SLA_Compliance", fmt: ["xlsx"], desc: "Each clause with its measured value and whether it was met.", make: async (res) => slaXlsx(res) },
      { name: "KPI_Definition_Book", fmt: ["pdf"], desc: "Each formula once, with the counters used for every vendor and release.", make: async (res, f) => bookDoc(res, f) },
    ],
    money: { terms: [{ id: "a", label: "SLA penalties claimed", auto: (res) => { const p = TK.sum(res.slaBy.map((x) => x.pen || 0)); return p > 0 ? p : NaN; } }, { id: "b", label: "Renewal improvement" }, { id: "c", label: "Contract value" }, { id: "d", label: "Review hours saved" }], ops: ["+", "×", "+"], expr: "a+b*c+d", result: "Value per contract cycle", note: "The penalty is added up from the amounts in your clause file, when it has them. The other figures are yours." },
    tech: [
      "The quarterly service review, when each vendor brings a report built on its own formula.",
      "Finding why a vendor's figure differs from yours: its own formula is run on its own counters, and the counters it leaves out are named.",
      "Preparing a penalty claim or a renewal, with the month and area behind every missed clause.",
      "Finding the few cells that pull a vendor's figure down, by leaving out each cell in turn.",
    ],
  });
})();
