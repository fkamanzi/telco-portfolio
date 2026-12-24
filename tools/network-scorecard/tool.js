
/* MG-01 Network Scorecard */
(function () {
  const H = 3600000, DAY = 86400000, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p2 = (n) => String(n).padStart(2, "0"), OFF = () => TK.time.defaultOffset * 60000, lday = (t) => Math.floor((t + OFF()) / DAY);
  const dstr = (d) => { const x = new Date(d * DAY); return `${p2(x.getUTCDate())} ${MON[x.getUTCMonth()]}`; };
  const isoWeek = (d) => { const x = new Date(d * DAY); const day = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - day + 3); const y = x.getUTCFullYear(); const j4 = new Date(Date.UTC(y, 0, 4)); return 1 + Math.round((x - j4) / DAY / 7 - 3 / 7 + ((j4.getUTCDay() + 6) % 7) / 7); };
  const periodOf = (d, kind) => { const x = new Date(d * DAY); if (kind === "week") { const a = d - ((x.getUTCDay() + 6) % 7); return { k: `w${a}`, a, b: a + 6, lab: `Week ${isoWeek(a)} · ${dstr(a)}`, short: `W${isoWeek(a)}` }; } const a = Date.UTC(x.getUTCFullYear(), x.getUTCMonth(), 1) / DAY, b = Date.UTC(x.getUTCFullYear(), x.getUTCMonth() + 1, 1) / DAY - 1; return { k: `m${a}`, a, b, lab: `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][x.getUTCMonth()]} ${x.getUTCFullYear()}`, short: MON[x.getUTCMonth()] }; };
  const PSEUDO = ["period_s", "days"];
  const SEV = { high: 3, medium: 2, low: 1 };

  /* ---------- sample: 60 sites in 5 regions and 3 vendors, daily PM from March to 10 October, two MMEs, alarms, targets, a risk tracker; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(701), tz = 2 * H;
    const REG = [["North", "Vendor A"], ["East", "Vendor A"], ["South", "Vendor B"], ["West", "Vendor B"], ["Central", "Vendor C"]];
    const sites = []; REG.forEach(([r, v]) => TK.range(12).forEach((k) => sites.push({ id: `${r[0]}${101 + k}`, r, v })));
    const cells = sites.flatMap((s) => [1, 2, 3].map((k) => ({ name: `${s.id}-${k}`, s, w: 0.55 + rnd() * 0.9, tf: 0.65 + rnd() * 0.7 })));
    const D0 = Date.UTC(2026, 2, 1), ND = 224;   // 1 March to 10 October, local days
    const MK = (d) => { const x = new Date(D0 + d * DAY); return x.getUTCMonth(); };   // 2 = March
    const AV = { 2: 99.86, 3: 99.85, 4: 99.84, 5: 99.84, 6: 99.765, 7: 99.745, 8: 99.71, 9: 99.72 }, GR = { 2: 1, 3: 1.02, 4: 1.035, 5: 1.05, 6: 1.07, 7: 1.09, 8: 1.135, 9: 1.14 }, TH = { 2: 26, 3: 26.6, 4: 27.4, 5: 28.1, 6: 28.6, 7: 29.2, 8: 31, 9: 31.2 };
    const dim = (m) => new Date(Date.UTC(2026, m + 1, 0)).getUTCDate();
    // South loses mains more and more often: site outages per month sized to the availability path
    const southOut = new Map(); const south = sites.filter((s) => s.r === "South");
    for (let m = 2; m <= 9; m++) { const days = m === 9 ? 10 : dim(m); const f = Math.max(0, (100 - AV[m]) / 100 - 0.0012); const E = Math.round((f * cells.length * 24 * days) / 9); for (let e = 0; e < E; e++) { const s = south[Math.floor(rnd() * south.length)], d = Math.round((Date.UTC(2026, m, 1) - D0) / DAY) + Math.floor(rnd() * days), hr = Math.floor(rnd() * 20), dur = 1 + rnd() * 4; const k = `${s.id}|${d}`; if (!southOut.has(k)) southOut.set(k, []); southOut.get(k).push([hr, dur]); } }
    const westGap = [Math.round((Date.UTC(2026, 8, 14) - D0) / DAY), Math.round((Date.UTC(2026, 8, 16) - D0) / DAY)];
    const ds = (d) => { const x = new Date(D0 + d * DAY); return `${x.getUTCFullYear()}-${p2(x.getUTCMonth() + 1)}-${p2(x.getUTCDate())}`; };
    const pm = ["date,cell,rrc_conn_att,rrc_conn_succ,erab_rel_total,erab_rel_abnormal,cell_unavail_s,dl_volume_mb,dl_active_time_s"];
    for (let d = 0; d < ND; d++) {
      const m = MK(d), wd = new Date(D0 + d * DAY).getUTCDay(), we = wd === 0 || wd === 6 ? 0.92 : 1;
      cells.forEach((c) => {
        if (c.s.r === "West" && d >= westGap[0] && d <= westGap[1]) return;
        let un = rnd() < 0.0128 ? Math.round((0.5 + rnd() * 3.5) * 3600) : 0; (southOut.get(`${c.s.id}|${d}`) || []).forEach(([, dur]) => (un += Math.round(dur * 3600))); un = Math.min(86400, un);
        const up = 1 - un / 86400, att = Math.round(30000 * c.w * we * up * (1 + 0.012 * (m - 2)) * (0.95 + 0.1 * rnd())), succ = Math.round(att * (0.992 + 0.0012 * rnd.norm(0, 1))), rel = Math.round(att * 0.9), ab = Math.round(rel * (0.0048 + 0.0006 * rnd.norm(0, 1)));
        const vol = 40000 * c.w * GR[m] * we * up * (0.93 + 0.14 * rnd()), thr = TH[m] * c.tf * (0.95 + 0.1 * rnd());
        pm.push(`${ds(d)},${c.name},${att},${succ},${rel},${Math.max(0, ab)},${un},${vol.toFixed(0)},${((vol * 8) / thr).toFixed(0)}`);
      });
    }
    const core = ["date,node,attach_att,attach_succ"]; for (let d = 0; d < ND; d++) ["mme01", "mme02"].forEach((n) => { const a = Math.round(410000 * (n === "mme01" ? 1.2 : 0.8) * (0.95 + 0.1 * rnd())); core.push(`${ds(d)},${n},${a},${Math.round(a * (0.9962 + 0.0004 * rnd.norm(0, 1)))}`); });
    // alarms, August to 10 October: the mains failures behind the South outages, transmission flaps in the West, the usual noise
    const al = ["raised_time,cleared_time,managed_object,severity,alarm_name"]; const iso = (t) => new Date(t).toISOString().slice(0, 19) + "Z";
    const A0 = Math.round((Date.UTC(2026, 7, 1) - D0) / DAY);
    southOut.forEach((list, k) => { const [sid, d] = k.split("|"); if (Number(d) < A0) return; list.forEach(([hr, dur]) => { const t = D0 + Number(d) * DAY - tz + hr * H; al.push(`${iso(t)},${iso(t + dur * H)},${sid}/Power system,critical,Mains power failure`); [1, 2, 3].forEach((k2) => al.push(`${iso(t + 20 * 60000)},${iso(t + dur * H)},${sid}/Cell ${k2},critical,Cell out of service`)); }); });
    ["W104", "W109"].forEach((sid) => { for (let i = 0; i < 4; i++) { const t = D0 + (Math.round((Date.UTC(2026, 8, 1) - D0) / DAY) + Math.floor(rnd() * 29)) * DAY - tz + Math.floor(rnd() * 24) * H; al.push(`${iso(t)},${iso(t + (5 + rnd() * 25) * 60000)},${sid}/Transmission,major,Link down`); } });
    for (let i = 0; i < 260; i++) { const s = sites[Math.floor(rnd() * sites.length)], t = D0 + (A0 + Math.floor(rnd() * (ND - A0))) * DAY - tz + Math.floor(rnd() * 24) * H, x = [["Cabinet", "High temperature", "minor"], ["Cabinet", "Door open", "warning"], ["Clock", "Clock synchronisation degraded", "minor"]][Math.floor(rnd() * 3)]; al.push(`${iso(t)},${iso(t + (2 + rnd() * 50) * 60000)},${s.id}/${x[0]},${x[2]},${x[1]}`); }
    const defs = [["Availability · all sites", "100*(1-cell_unavail_s/period_s)", "%", "higher", "RAN", "ratio", "3GPP TS 32.450 cell availability, on your counters"], ["Call setup success", "100*rrc_conn_succ/rrc_conn_att", "%", "higher", "RAN", "ratio", "3GPP TS 32.450 accessibility, on your counters"], ["Dropped calls", "100*erab_rel_abnormal/erab_rel_total", "%", "lower", "RAN", "ratio", "3GPP TS 32.450 retainability, on your counters"], ["Median download speed", "dl_volume_mb*8/dl_active_time_s", "Mbps", "higher", "RAN", "median", "your definition: per cell, then the median of the cells"], ["Data traffic per day", "dl_volume_mb/1000000/days", "TB", "higher", "RAN", "ratio", "your definition"], ["Core attach success", "100*attach_succ/attach_att", "%", "higher", "Core", "ratio", "your definition"]];
    const targets = [["Availability · all sites", "all", 99.8], ["Availability · all sites", "Central", 99.7], ["Call setup success", "all", 99], ["Dropped calls", "all", 0.6], ["Median download speed", "all", 25], ["Core attach success", "all", 99.5]];
    const tg = TK.xlsx.write([{ name: "Definitions", headers: ["kpi", "formula", "unit", "better", "domain", "aggregate", "standard"], rows: defs }, { name: "Targets", headers: ["kpi", "region", "target"], rows: targets }], { title: "KPI definitions and targets (illustrative)" });
    const risks = TK.xlsx.write([{ name: "Risks", headers: ["id", "risk", "domain", "region", "owner", "due", "severity", "status"], rows: [["R-31", "Repeated mains loss at South sites", "Power", "South", "Energy lead", "2026-10-31", "high", "open"], ["R-27", "Microwave ring South-2 has no second path", "Transmission", "South", "Transport lead", "2026-11-15", "high", "open"], ["R-29", "Vendor B licence renewal for Q4 capacity", "Commercial", "", "Procurement lead", "2026-10-20", "medium", "open"], ["R-22", "MME pool at 78 % busy-hour load", "Core", "", "Core lead", "2026-12-01", "medium", "open"], ["R-18", "Spare radios for Vendor C below one month", "Field", "Central", "Field operations lead", "2026-10-15", "low", "open"], ["R-12", "Battery backup under 2 h at 14 sites", "Power", "West", "Energy lead", "2026-09-30", "medium", "closed"]] }], { title: "Risk tracker (illustrative)" });
    const map = ["object,site,region,vendor"].concat(cells.map((c) => `${c.name},${c.s.id},${c.s.r},${c.s.v}`), ["mme01,,,Vendor D", "mme02,,,Vendor D"]);
    return {
      pm: [{ name: "ran_pm_daily_mar-oct.csv", data: pm.join("\r\n") }, { name: "core_pm_daily_mar-oct.csv", data: core.join("\r\n") }],
      alarms: [{ name: "fm_history_aug-oct.csv", data: al.join("\r\n") }],
      targets: [{ name: "kpi_definitions_and_targets.xlsx", data: tg }],
      risks: [{ name: "risk_tracker.xlsx", data: risks }],
      map: [{ name: "cells_regions_vendors.csv", data: map.join("\r\n") }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  async function readDefs(ctx, files) {
    const defs = [], targets = [];
    for (const f of files || []) for (const tb of await tablesOf(f)) {
      const I = (re) => tb.idx(re), g = (r, i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : "");
      const k = I([/^(kpi|name|indicator|kpi[ _]?name)$/i, /kpi/i]), fo = I([/^(formula|expression|definition)$/i, /formula/i]), rg = I([/^(region|area|cluster|market)$/i]), tg = I([/^(target|threshold|objective|goal)$/i, /target/i]);
      if (k < 0) continue;
      if (fo >= 0) { const u = I([/^unit$/i]), b = I([/^(better|direction|good)$/i]), dm = I([/^(domain|group|layer)$/i]), ag = I([/^(aggregate|aggregation|how|combine)$/i]), sd = I([/^(standard|source|reference)$/i]); tb.rows.forEach((r) => { const name = g(r, k), formula = g(r, fo); if (!name || !formula) return; let c; try { c = TK.expr.compile(formula); } catch (e) { ctx.log(`${name}: ${e.message}`, "e"); return; } defs.push({ name, formula, c, unit: g(r, u), better: /low|down|min|less/i.test(g(r, b)) ? "lower" : "higher", domain: g(r, dm) || "RAN", agg: /median/i.test(g(r, ag)) ? "median" : "ratio", std: g(r, sd) }); if (tg >= 0 && Number.isFinite(TK.num(r[tg]))) targets.push({ kpi: name, region: rg >= 0 && g(r, rg) ? g(r, rg) : "all", target: TK.num(r[tg]) }); }); }
      else if (tg >= 0) tb.rows.forEach((r) => { const v = TK.num(r[tg]); if (g(r, k) && Number.isFinite(v)) targets.push({ kpi: g(r, k), region: rg >= 0 && g(r, rg) ? g(r, rg) : "all", target: v }); });
    }
    return { defs, targets };
  }
  async function readMap(ctx, files) {
    const m = new Map();
    for (const f of files || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re); const o = I([/^(object|cell|cell[ _]?name|node|ne|name|mo)$/i, /cell|object|node/i]), s = I([/^(site|site[ _]?id)$/i]), r = I([/^(region|area|cluster|market)$/i]), v = I([/^(vendor|supplier|oem)$/i]); if (o < 0) continue; tb.rows.forEach((x) => { const k = String(x[o] || "").trim(); if (k) m.set(k.toUpperCase(), { site: s >= 0 ? String(x[s] || "").trim() : "", region: r >= 0 ? String(x[r] || "").trim() : "", vendor: v >= 0 ? String(x[v] || "").trim() : "" }); }); }
    return m;
  }
  async function readRisks(ctx, files) {
    const out = [];
    for (const f of files || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), g = (r, i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); const c = { id: I([/^(id|ref|key|number)$/i]), t: I([/^(risk|finding|title|summary|description|issue)$/i, /risk|finding|title/i]), dm: I([/^(domain|area|category|type)$/i]), rg: I([/^(region|market|cluster)$/i]), ow: I([/^(owner|assignee|responsible)$/i, /owner/i]), du: I([/^(due|due[ _]?date|target[ _]?date|date)$/i, /due/i]), sv: I([/^(severity|impact|priority|rating)$/i]), st: I([/^(status|state)$/i]) }; if (c.t < 0) continue; tb.rows.forEach((r) => { if (!g(r, c.t)) return; out.push({ id: g(r, c.id), what: g(r, c.t), domain: g(r, c.dm), region: g(r, c.rg), owner: g(r, c.ow), due: g(r, c.du), dueT: TK.parseTime(g(r, c.du)), sev: (g(r, c.sv) || "medium").toLowerCase(), status: g(r, c.st) || "open", src: "tracker" }); }); }
    return out;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, kind = o.period === "week" ? "week" : "month";
    ctx.step(0, "run");
    if (!(F.pm || []).length) ctx.fail("The PM exports are needed: every figure on the scorecard is computed from them.", [{ what: "RAN and core PM", how: "OSS PM exports (ENM, U2020/MAE, NetAct, UME): 3GPP XML or CSV, daily, several months." }]);
    const { defs, targets } = await readDefs(ctx, F.targets);
    if (!defs.length) ctx.fail("The KPI definitions are needed: one formula per KPI, in your counter names, documented on the back page.", [{ what: "KPI definitions and targets", how: "Spreadsheet: KPI, formula, unit, better (higher or lower), domain, aggregate (ratio or median); targets per KPI and region." }]);
    const map = await readMap(ctx, F.map), risksT = await readRisks(ctx, F.risks);
    const AL = (F.alarms || []).length ? await TK.alarm.load(ctx, F.alarms, {}) : null;
    // PM: object → day → counters
    const D = new Map(); let nRows = 0, dMin = Infinity, dMax = -Infinity; const counters = new Set(), files = [];
    for (const f of F.pm) { const ds = await TK.kpi.load(ctx, [f]); files.push(`${f.name} (${TK.fmt(ds.objs.length)} objects)`); ds.rows.forEach((r) => { if (!Number.isFinite(r.value) || !Number.isFinite(r.t)) return; const d = lday(r.t); let a = D.get(r.obj); if (!a) { a = new Map(); D.set(r.obj, a); } let x = a.get(d); if (!x) { x = { c: {}, dur: 0 }; a.set(d, x); } x.c[r.counter] = (x.c[r.counter] || 0) + r.value; x.dur = Math.max(x.dur, r.dur || 86400); counters.add(r.counter); nRows++; if (d < dMin) dMin = d; if (d > dMax) dMax = d; }); }
    const regionOf = (obj) => { const m = map.get(String(obj).toUpperCase()); return m && m.region ? m.region : ""; }, vendorOf = (obj) => { const m = map.get(String(obj).toUpperCase()); return m && m.vendor ? m.vendor : "vendor not listed"; };
    const missingC = defs.map((d) => ({ d, miss: d.c.ids.filter((id) => !PSEUDO.includes(id) && !counters.has(id)) })).filter((x) => x.miss.length);
    ctx.step(0, missingC.length ? "warn" : "ok", `${TK.fmt(nRows)} values, ${D.size} objects, ${TK.fmt(dMax - dMin + 1)} days in ${files.join(", ")}; ${defs.length} KPI definitions, ${targets.length} targets; ${map.size} objects mapped to regions and vendors; ${AL ? `${TK.fmt(AL.events.length)} alarms` : "no alarms"}; ${risksT.length} tracker items${missingC.length ? `; counters missing for ${missingC.map((x) => `${x.d.name} (${x.miss.join(", ")})`).join("; ")}` : ""}`);
    ctx.step(1, "ok", `${TK.fmt(TK.time.stats.withZone)} timestamps with a zone, ${TK.fmt(TK.time.stats.noZone)} read in ${TK.fmtOffset(TK.time.defaultOffset)}; days counted in local time`);
    // step 2: one formula per KPI, on the objects that carry its counters
    ctx.step(2, "run");
    const K = defs.filter((d) => !missingC.some((x) => x.d === d)).map((d) => { const ids = d.c.ids.filter((id) => !PSEUDO.includes(id)); const objs = Array.from(D.keys()).filter((ob) => { const a = D.get(ob); for (const x of a.values()) if (ids.every((id) => x.c[id] !== undefined)) return true; return false; }); return Object.assign({}, d, { ids, objs }); });
    ctx.step(2, "ok", K.map((k) => `${k.name}: ${k.formula} over ${k.objs.length} objects${k.agg === "median" ? ", median of the objects" : ""}`).join("; "));
    // step 3: periods, closed or open
    ctx.step(3, "run");
    const pers = []; for (let d = dMin; d <= dMax; d++) { const p = periodOf(d, kind); if (!pers.length || pers[pers.length - 1].k !== p.k) pers.push(p); }
    pers.forEach((p) => { p.closed = dMax >= p.b; p.partialStart = dMin > p.a; p.days = Math.min(p.b, dMax) - Math.max(p.a, dMin) + 1; });
    const closed = pers.filter((p) => p.closed && !p.partialStart); if (!closed.length) ctx.fail(`No complete ${kind} in the files: a period is scored only once it is closed.`, [{ what: "PM covering a whole period", how: `Export daily PM from the first to the last day of at least one ${kind}.` }]);
    const cur = closed[closed.length - 1], prev = closed[closed.length - 2] || null, open = pers.filter((p) => !p.closed);
    const trendP = closed.slice(-7);
    ctx.step(3, open.length ? "warn" : "ok", `${closed.length} closed ${kind}(s); scoring ${cur.lab}${prev ? ` against ${prev.lab}` : ""}${open.length ? `; ${open.map((p) => `${p.lab} still open (${p.days} days), not scored`).join("; ")}` : ""}`);
    // aggregation
    const agg = (k, p, filter, swap) => {   // swap: {region, from: period} replaces that region's data by another period's, scaled
      const sums = {}, per = []; let ps = 0, od = 0;
      const add = (ob, dfrom, dto, scale) => { const a = D.get(ob); if (!a) return; const o1 = {}; let any = false; for (let d = dfrom; d <= dto; d++) { const x = a.get(d); if (!x || !k.ids.every((id) => x.c[id] !== undefined)) continue; any = true; k.ids.forEach((id) => { sums[id] = (sums[id] || 0) + x.c[id] * scale; o1[id] = (o1[id] || 0) + x.c[id]; }); ps += x.dur * scale; od += scale; o1.period_s = (o1.period_s || 0) + x.dur; o1._d = (o1._d || 0) + 1; } if (any) per.push(o1); };
      k.objs.forEach((ob) => { if (filter && !filter(ob)) return; if (swap && regionOf(ob) === swap.region) add(ob, swap.from.a, swap.from.b, p.days / Math.max(1, swap.from.days)); else add(ob, p.a, p.b, 1); });
      sums.period_s = ps; sums.days = per.length ? od / per.length : p.days;   // days with data, averaged over the objects: a region missing days lowers neither the traffic per day nor anything else
      if (!per.length) return { v: NaN, n: 0 };
      if (k.agg === "median") return { v: TK.median(per.map((x) => TK.kpi.val(k, { c: Object.assign({ days: x._d }, x) }))), n: per.length };
      return { v: TK.kpi.val(k, { c: sums }), n: per.length, days: sums.days };
    };
    const regions = TK.uniq(Array.from(D.keys()).map(regionOf).filter(Boolean)).sort(), vendors = TK.uniq(Array.from(D.keys()).map(vendorOf)).sort();
    const tgt = (k, region) => { const t = targets.find((x) => x.kpi.toLowerCase() === k.name.toLowerCase() && x.region.toLowerCase() === String(region || "all").toLowerCase()) || targets.find((x) => x.kpi.toLowerCase() === k.name.toLowerCase() && /^(all|network|total|)$/i.test(x.region)); return t ? t.target : NaN; };
    const meets = (k, v, t) => (!Number.isFinite(t) || !Number.isFinite(v) ? null : k.better === "lower" ? v <= t : v >= t);
    // step 4: scored against target
    ctx.step(4, "run");
    const R = K.map((k) => {
      const series = trendP.map((p) => ({ p, v: agg(k, p).v }));
      const v = series[series.length - 1].v, pv = prev ? agg(k, prev).v : NaN, t = tgt(k, "all"), ok = meets(k, v, t);
      let run = 0; for (let i = series.length - 1; i >= 0; i--) { if (meets(k, series[i].v, t) === false) run++; else break; }
      const byRegion = regions.map((rg) => { const inR = (ob) => regionOf(ob) === rg; const x = agg(k, cur, inR), y = prev ? agg(k, prev, inR) : { v: NaN }; const tr = tgt(k, rg); return { region: rg, v: x.v, pv: y.v, t: tr, ok: meets(k, x.v, tr), n: x.n }; }).filter((x) => x.n > 0);
      const byVendor = vendors.map((vd) => { const inV = (ob) => vendorOf(ob) === vd; const x = agg(k, cur, inV), y = prev ? agg(k, prev, inV) : { v: NaN }; return { vendor: vd, v: x.v, pv: y.v, n: x.n }; }).filter((x) => x.n > 0);
      const moved = prev ? byRegion.map((r) => { const cf = agg(k, cur, null, { region: r.region, from: prev }).v; return { region: r.region, c: v - cf }; }).sort((a, b) => Math.abs(b.c) - Math.abs(a.c)) : [];
      return { k, v, pv, t, ok, run, series, byRegion, byVendor, moved, chg: Number.isFinite(pv) && pv !== 0 ? (100 * (v - pv)) / Math.abs(pv) : NaN };
    });
    ctx.step(4, R.some((r) => r.ok === false) ? "warn" : "ok", R.map((r) => `${r.k.name} ${fmtV(r.k, r.v)}${Number.isFinite(r.t) ? ` (target ${fmtV(r.k, r.t)}: ${r.ok ? "on" : "below"}${r.run > 1 ? `, ${r.run} ${kind}s running` : ""})` : ""}`).join("; "));
    // step 5: completeness per region
    ctx.step(5, "run");
    const ranObjs = (K[0] || { objs: [] }).objs;
    const comp = regions.map((rg) => { const obs = ranObjs.filter((ob) => regionOf(ob) === rg); const exp = obs.length * cur.days; let pres = 0; const dayHas = new Set(); obs.forEach((ob) => { const a = D.get(ob); for (let d = cur.a; d <= cur.b; d++) if (a.has(d)) { pres++; dayHas.add(d); } }); const missD = []; for (let d = cur.a; d <= cur.b; d++) if (!dayHas.has(d)) missD.push(d); return { region: rg, exp, pres, share: exp ? pres / exp : 1, missD }; });
    const inc = comp.filter((c) => c.share < 0.98 || c.missD.length);
    ctx.step(5, inc.length ? "warn" : "ok", inc.length ? inc.map((c) => `${c.region} incomplete: ${TK.fmt(100 * c.share, 1)} % of object-days${c.missD.length ? `, no data on ${c.missD.length === 1 ? dstr(c.missD[0]) : `${dstr(c.missD[0])} to ${dstr(c.missD[c.missD.length - 1])}`}` : ""}`).join("; ") + "; shown incomplete, never averaged away" : `every region complete for ${cur.lab}`);
    // risks: the tracker, plus what the alarms show in the period
    const risks = risksT.filter((r) => !/closed|done|resolved|cancel/i.test(r.status)).map((r) => Object.assign({}, r, { ev: "" }));
    if (AL) {
      const inP = AL.events.filter((e) => lday(e.raise) >= cur.a && lday(e.raise) <= cur.b);
      const fam = [["Power", /mains|power fail|ac fail|rectifier fail|power supply/i, 2, "lost mains more than once"], ["Transmission", /link down|transmission|los\b|loss of signal|microwave/i, 3, "lost transmission three times or more"]];
      fam.forEach(([dom, re, min, what]) => {
        const by = new Map(); inP.filter((e) => re.test(e.name)).forEach((e) => by.set(e.site, (by.get(e.site) || 0) + 1)); const hit = Array.from(by.entries()).filter(([, n]) => n >= min); if (!hit.length) return;
        const regs = TK.uniq(hit.map(([s]) => { for (const [ob, m] of map) if (m.site && m.site.toUpperCase() === String(s).toUpperCase()) return m.region; return ""; }).filter(Boolean));
        const ev = `${hit.length} site${hit.length > 1 ? "s" : ""} ${what} in ${cur.lab}${regs.length ? ` (${regs.join(", ")})` : ""}: ${hit.slice(0, 6).map(([s, n]) => `${s} ×${n}`).join(", ")}${hit.length > 6 ? "…" : ""}`;
        const tr = risks.find((r) => new RegExp(dom, "i").test(r.domain + " " + r.what) && (!r.region || regs.includes(r.region)));
        if (tr) { tr.ev = ev; tr.sites = hit.length; } else risks.push({ id: "from alarms", what: `${dom}: ${hit.length} sites ${what}`, domain: dom, region: regs.join(", "), owner: "", due: "", dueT: NaN, sev: hit.length >= 5 ? "high" : "medium", status: "open", src: "alarms", ev, sites: hit.length });
      });
    }
    const nowT = (cur.b + 1) * DAY - OFF();
    risks.forEach((r) => { r.score = (SEV[r.sev] || 2) * 10 + (r.sites || 0) + (r.ev ? 5 : 0); r.late = Number.isFinite(r.dueT) && r.dueT < nowT; r.noOwner = !r.owner; });
    risks.sort((a, b) => b.score - a.score);
    return { kind, cur, prev, open, closed, trendP, K, R, regions, vendors, comp, inc, risks, regionOf, AL: !!AL, files, nObj: D.size, dMin, dMax };
  }
  const fmtV = (k, v) => (!Number.isFinite(v) ? "–" : k.unit === "%" ? `${TK.fmt(v, Math.abs(v) >= 99 ? 2 : 2)} %` : `${TK.fmt(v, Math.abs(v) >= 100 ? 0 : 1)} ${k.unit}`.trim());

  /* ---------- visuals ---------- */
  function tilesData(res) {
    const T = res.R.slice(0, 5).map((r) => ({ n: r.k.name, v: r.k.unit === "TB" && Number.isFinite(r.chg) ? `${r.chg >= 0 ? "+" : ""}${TK.fmt(r.chg, 1)} %` : fmtV(r.k, r.v), d: Number.isFinite(r.t) ? (r.ok ? "on target" : `below target${r.run > 1 ? ` · ${r.run} ${res.kind}s` : ""}`) : Number.isFinite(r.chg) ? `${r.chg >= 0 ? "+" : ""}${TK.fmt(r.chg, 1)} % vs ${res.prev ? res.prev.short : "previous"}` : "", bad: r.ok === false, good: r.ok === true, sp: r.series.map((s) => s.v), r }));
    const top = res.risks[0]; if (top) T.push({ n: "Top risk", v: top.domain || "Risk", d: top.sites ? `${top.sites} sites · ${top.owner || "no owner"}` : top.owner || "no owner", bad: true, risk: top });
    return T;
  }
  function scoreSvg(res) {
    const T = tilesData(res), w = 760, cols = 3, tw = (w - 2 * 12) / cols, th = 150, rows = Math.ceil(T.length / cols), h = 34 + rows * (th + 12);
    let s = `<text x="0" y="20" class="vt">Network scorecard · ${TK.esc(res.cur.lab)} · vs target</text>`;
    T.forEach((t, i) => {
      const x = (i % cols) * (tw + 12), y = 34 + Math.floor(i / cols) * (th + 12), col = t.bad ? "var(--red)" : t.good ? "var(--green)" : "var(--teal)";
      s += `<rect x="${x}" y="${y}" width="${tw}" height="${th}" rx="12" fill="var(--soft)"/><rect x="${x}" y="${y}" width="${tw}" height="5" rx="2.5" fill="${col}"/><text x="${x + 14}" y="${y + 28}" class="vs">${TK.esc(TK.viz.clip(t.n, 30))}</text><text x="${x + 14}" y="${y + 64}" style="font-size:28px;font-weight:800" fill="var(--ink)">${TK.esc(t.v)}</text><text x="${x + 14}" y="${y + 86}" class="vl" fill="${col}">${TK.esc(TK.viz.clip(t.d, 34))}</text>`;
      if (t.sp && t.sp.filter(Number.isFinite).length > 1) { const v = t.sp, ok = v.filter(Number.isFinite), tt0 = t.r && t.r.t, lo = Math.min(...ok, Number.isFinite(tt0) ? tt0 : Infinity), hi = Math.max(...ok, Number.isFinite(tt0) ? tt0 : -Infinity), sw = tw - 28, sh = 34, X = (j) => x + 14 + (sw * j) / (v.length - 1), Y = (q) => y + th - 12 - (sh * (q - lo)) / (hi - lo || 1); s += `<polyline points="${v.map((q, j) => (Number.isFinite(q) ? `${X(j).toFixed(1)},${Y(q).toFixed(1)}` : "")).filter(Boolean).join(" ")}" fill="none" stroke="${col}" stroke-width="2.5"/>`; const tt = t.r && t.r.t; if (Number.isFinite(tt) && tt >= lo && tt <= hi) s += `<line x1="${x + 14}" x2="${x + 14 + sw}" y1="${Y(tt).toFixed(1)}" y2="${Y(tt).toFixed(1)}" stroke="var(--muted)" stroke-dasharray="4 3"/>`; }
      if (t.risk) s += `<text x="${x + 14}" y="${y + 112}" class="vs">${TK.esc(TK.viz.clip(t.risk.what, 36))}</text><text x="${x + 14}" y="${y + 130}" class="vs">${TK.esc(t.risk.due ? `due ${t.risk.due}` : "no date")}</text>`;
    });
    return TK.viz.svg(w, h, s);
  }
  function regionHeat(res) {
    const ks = res.R.filter((r) => r.byRegion.length); if (!ks.length) return "";
    const regs = res.regions, inc = new Set(res.inc.map((c) => c.region));
    const vals = regs.map((rg) => ks.map((r) => { const x = r.byRegion.find((b) => b.region === rg); if (!x || !Number.isFinite(x.v)) return NaN; if (x.ok === null) return 0.4; return x.ok ? 0.1 : 0.9; }));
    const txt = regs.map((rg) => ks.map((r) => { const x = r.byRegion.find((b) => b.region === rg); return x ? fmtV(r.k, r.k.unit === "TB" ? x.v : x.v) : "–"; }));
    const short = (n) => { const x = n.replace(/ · .*$/, "").replace(/^median /i, "").replace(/ per day$/i, "/day").replace(/ success$/i, ""); return x.charAt(0).toUpperCase() + x.slice(1); };
    return TK.viz.heat(regs.map((rg) => (inc.has(rg) ? `${rg} · incomplete` : rg)), ks.map((r) => short(r.k.name)), vals, txt, { lw: 150, cw: Math.min(130, Math.floor(600 / ks.length)), marks: regs.flatMap((rg, i) => (inc.has(rg) ? ks.map((x, j) => ({ r: i, c: j })) : [])) });
  }
  function trendSvg(res, r) {
    const xl = r.series.map((s) => s.p.short), vs = r.series.map((s) => s.v).filter(Number.isFinite), top = Math.max(...vs), low = Math.min(...vs);
    const room = Number.isFinite(r.t) && r.t >= top ? { ymax: r.t + (r.t - low || r.t || 1) * 0.3 } : {};   // keeps the target label clear of the title
    return TK.viz.line([{ name: r.k.name, values: r.series.map((s) => s.v), color: r.ok === false ? "var(--red)" : "var(--teal)", dots: true }], xl, { w: 440, h: 200, ylabel: `${r.k.name}${r.k.unit ? ` · ${r.k.unit}` : ""}`, xstep: 1, limit: Number.isFinite(r.t) ? { v: r.t, label: `target ${fmtV(r.k, r.t)}` } : undefined, ...room });
  }
  function movedSvg(res, r) {
    if (!r || !r.moved.length) return ""; const m = r.moved;
    const w = 760, lw = 150, rh = 30, T = 28, h = T + m.length * rh + 8, mid = lw + (w - lw - 120) / 2, span = (w - lw - 140) / 2, mx = Math.max(...m.map((x) => Math.abs(x.c)), 1e-9);
    const good = (c) => (r.k.better === "lower" ? c < 0 : c > 0);
    let s = `<text x="0" y="16" class="vs">${TK.esc(`${r.k.name}: ${fmtV(r.k, r.pv)} to ${fmtV(r.k, r.v)} · each region's share of the change`)}</text><line x1="${mid}" x2="${mid}" y1="${T - 4}" y2="${h - 4}" stroke="var(--line)"/>`;
    m.forEach((x, i) => { const y = T + i * rh, ww = (span * Math.abs(x.c)) / mx, c = good(x.c) ? "var(--green)" : "var(--red)"; s += `<text x="0" y="${y + 18}" class="vl">${TK.esc(x.region)}</text><rect x="${x.c < 0 ? mid - ww : mid}" y="${y + 5}" width="${Math.max(2, ww)}" height="18" rx="4" fill="${c}"/><text x="${x.c < 0 ? mid - ww - 6 : mid + ww + 6}" y="${y + 18}" text-anchor="${x.c < 0 ? "end" : "start"}" class="vv">${x.c >= 0 ? "+" : ""}${TK.fmt(x.c, r.k.unit === "%" ? 3 : 2)}${r.k.unit === "%" ? " pt" : ""}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function riskSvg(res) {
    const rs = res.risks.slice(0, 6); if (!rs.length) return "";
    const w = 760, rh = 54, h = rs.length * rh + 6; let s = "";
    rs.forEach((r, i) => { const y = i * rh, c = r.sev === "high" ? "var(--red)" : r.sev === "medium" ? "var(--amber)" : "var(--muted)"; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 8}" rx="9" fill="var(--soft)"/><rect x="0" y="${y}" width="6" height="${rh - 8}" rx="3" fill="${c}"/><text x="18" y="${y + 19}" class="vl">${TK.esc(TK.viz.clip(`${i + 1}. ${r.what}`, 62))}</text><text x="18" y="${y + 37}" class="vs">${TK.esc(TK.viz.clip(r.ev || `${r.domain}${r.region ? " · " + r.region : ""} · from the tracker`, 84))}</text><text x="${w - 12}" y="${y + 19}" text-anchor="end" class="vl" fill="${r.noOwner ? "var(--red)" : "var(--ink)"}">${TK.esc(r.owner || "owner needed")}</text><text x="${w - 12}" y="${y + 37}" text-anchor="end" class="vs" fill="${r.late ? "var(--red)" : "var(--muted)"}">${TK.esc(r.due ? `due ${r.due}${r.late ? " · late" : ""}` : "no date")}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function render(res, el) {
    if (res.inc.length) el.appendChild(TK.ui.card("Incomplete regions", TK.ui.findings(res.inc.map((c) => ({ t: `${c.region} · ${TK.fmt(100 * c.share, 1)} % of object-days`, x: c.missD.length ? `No data on ${c.missD.map(dstr).join(", ")}; its figures carry the days it has, flagged, never filled from other regions.` : "Some objects reported only part of the period.", tone: "amber" }))), { note: "Each incomplete region is marked on the page and in the slides." }));
    const sc = scoreSvg(res); el.appendChild(TK.ui.card(`Scorecard · ${res.cur.lab}`, sc, { svg: sc, png: "Network_Scorecard", src: `${res.K.length} KPIs, one formula each · the dashed line in each spark is the target`, note: res.open.length ? `${res.open.map((p) => p.lab).join(", ")} is still open and is not scored.` : "" }));
    const rk = riskSvg(res); if (rk) el.appendChild(TK.ui.card("Top risks", rk, { svg: rk, png: "Top_Risks", src: `open tracker items${res.AL ? " and what the alarms show this period" : ""} · owner and date` }));
    const hm = regionHeat(res); if (hm) el.appendChild(TK.ui.card(`Regions against target · ${res.cur.lab}`, hm, { svg: hm, png: "Regions_Vs_Target", src: "green on target · red below · amber no target · outlined: region incomplete" }));
    const worst = res.R.filter((r) => r.moved.length).sort((a, b) => (a.ok === false ? 0 : 1) - (b.ok === false ? 0 : 1) || Math.abs(b.chg) - Math.abs(a.chg))[0];
    const mv = movedSvg(res, worst); if (mv) el.appendChild(TK.ui.card(`What moved it · ${worst.k.name}`, mv, { svg: mv, png: "What_Moved_It", src: `each region's ${res.cur.short} data swapped for its ${res.prev.short} data, the network figure recomputed` }));
    const grid = TK.h("div", { style: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(330px, 1fr))", gap: "12px" } }); res.R.forEach((r) => { const sv = trendSvg(res, r); grid.appendChild(TK.h("div", { html: sv })); });
    el.appendChild(TK.ui.card(`Trends · last ${res.trendP.length} ${res.kind}s`, grid));
    el.appendChild(TK.ui.card("Drill-down by region and vendor", TK.ui.table(["KPI", "Region or vendor", res.cur.short, res.prev ? res.prev.short : "previous", "Target", "Status"], res.R.flatMap((r) => r.byRegion.map((b) => [r.k.name, b.region + (res.inc.some((c) => c.region === b.region) ? " (incomplete)" : ""), fmtV(r.k, b.v), fmtV(r.k, b.pv), fmtV(r.k, b.t), b.ok === null ? "" : TK.ui.pill(b.ok ? "on target" : "below", b.ok ? "green" : "red")]).concat(r.byVendor.map((b) => [r.k.name, b.vendor, fmtV(r.k, b.v), fmtV(r.k, b.pv), "", ""]))), { max: 30, num: [2, 3, 4] })));
    el.appendChild(TK.ui.card("Definitions", TK.ui.table(["KPI", "Formula", "Unit", "Better", "Domain", "Combined as", "Standard"], res.K.map((k) => [k.name, k.formula, k.unit, k.better, k.domain, k.agg === "median" ? "median of the objects" : "sums, then the formula", k.std])), { note: "period_s is the seconds each object reported; days the days with data, averaged over the objects. Both are added from the reporting period of each row." }));
  }

  /* ---------- deliverables ---------- */
  const defRows = (res) => res.K.map((k) => [k.name, k.formula, k.unit, k.better, k.domain, k.agg === "median" ? "median of the objects" : "sums over objects and days, then the formula", k.std || ""]);
  async function scoreDoc(res, fmt) {
    const blocks = [{ svg: scoreSvg(res), caption: `Scorecard · ${res.cur.lab}` }];
    if (res.inc.length) blocks.push({ callout: { tone: "amber", text: `Incomplete: ${res.inc.map((c) => `${c.region} (${TK.fmt(100 * c.share, 1)} % of object-days)`).join(", ")}. Shown as found, never averaged away.` } });
    const rk = riskSvg(res); if (rk) blocks.push({ h: "Top risks" }, { svg: rk, caption: "Owner and date for each" });
    const hm = regionHeat(res); if (hm) blocks.push({ h: "Regions against target" }, { svg: hm, caption: "Green on target, red below; outlined regions are incomplete" });
    blocks.push({ pagebreak: true }, { h: "Definitions" }, { table: { headers: ["KPI", "Formula", "Unit", "Better", "Domain", "Combined as", "Standard"], rows: defRows(res) } }, { p: "period_s is the seconds each object reported and days the days with data averaged over the objects, both added from the reporting period of each row. A period is scored once it is closed; a region missing data is shown incomplete." });
    return TK.makeDoc({ title: `Network scorecard · ${res.cur.lab}`, subtitle: `${res.K.length} KPIs · ${res.regions.length} regions · ${res.risks.length} open risks`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }
  async function slides(res) {
    const im = async (svg) => { const x = await TK.svgRaster(svg, "png", 2); return { png: x.bytes, w: x.w, h: x.h }; };
    const S = [{ title: `Network scorecard · ${res.cur.lab}`, img: await im(scoreSvg(res)), full: true, note: res.inc.length ? `Incomplete: ${res.inc.map((c) => c.region).join(", ")}` : "Every region complete" }];
    const dom = TK.groupBy(res.R, (r) => r.k.domain);
    for (const [d, rs] of dom) { const worst = rs.find((r) => r.ok === false) || rs[0]; S.push({ title: `${d} · ${res.cur.lab}`, kicker: rs.map((r) => `${r.k.name} ${fmtV(r.k, r.v)}`).join(" · "), bullets: rs.map((r) => `${r.k.name}: ${fmtV(r.k, r.v)}${Number.isFinite(r.t) ? ` against ${fmtV(r.k, r.t)}, ${r.ok ? "on target" : `below${r.run > 1 ? ` for ${r.run} ${res.kind}s` : ""}`}` : ""}${Number.isFinite(r.pv) ? `; ${r.v - r.pv >= 0 ? "+" : ""}${r.k.unit === "%" ? `${TK.fmt(r.v - r.pv, 2)} pt` : `${TK.fmt(r.chg, 1)} %`} vs ${res.prev ? res.prev.short : "previous"}` : ""}`).concat(worst.moved.length ? [`Moved most by ${worst.moved[0].region} (${worst.moved[0].c >= 0 ? "+" : ""}${TK.fmt(worst.moved[0].c, 3)})`] : []), img: await im(worst.moved.length ? movedSvg(res, worst) : trendSvg(res, worst)), small: true }); }
    const rk = riskSvg(res); if (rk) S.push({ title: "Top risks", img: await im(rk), full: true, note: "Owner and date per risk; risks without an owner are marked" });
    S.push({ title: "Definitions", bullets: defRows(res).map((r) => `${r[0]}: ${r[1]} (${r[2] || "no unit"}, ${r[3]} is better, ${r[5]})`), small: true });
    return TK.pptx.write({ title: `Network scorecard · ${res.cur.lab}`, slides: S });
  }
  const drillXlsx = (res) => TK.xlsx.write([
    { name: "KPI by period", headers: ["KPI", "Unit", "Target"].concat(res.trendP.map((p) => p.lab)), rows: res.R.map((r) => [r.k.name, r.k.unit, Number.isFinite(r.t) ? r.t : ""].concat(r.series.map((s) => (Number.isFinite(s.v) ? Math.round(s.v * 1000) / 1000 : "")))) },
    { name: "By region", headers: ["KPI", "Region", "Complete", res.cur.lab, res.prev ? res.prev.lab : "previous", "Target", "Status"], rows: res.R.flatMap((r) => r.byRegion.map((b) => [r.k.name, b.region, res.inc.some((c) => c.region === b.region) ? "incomplete" : "yes", Number.isFinite(b.v) ? Math.round(b.v * 1000) / 1000 : "", Number.isFinite(b.pv) ? Math.round(b.pv * 1000) / 1000 : "", Number.isFinite(b.t) ? b.t : "", b.ok === null ? "" : b.ok ? "on target" : "below target"])) },
    { name: "By vendor", headers: ["KPI", "Vendor", res.cur.lab, res.prev ? res.prev.lab : "previous"], rows: res.R.flatMap((r) => r.byVendor.map((b) => [r.k.name, b.vendor, Number.isFinite(b.v) ? Math.round(b.v * 1000) / 1000 : "", Number.isFinite(b.pv) ? Math.round(b.pv * 1000) / 1000 : ""])) },
    { name: "What moved", headers: ["KPI", "Region", "Share of the change"], rows: res.R.flatMap((r) => r.moved.map((m) => [r.k.name, m.region, Math.round(m.c * 10000) / 10000])) },
    { name: "Completeness", headers: ["Region", "Object-days expected", "Present", "Share (%)", "Days with no data"], rows: res.comp.map((c) => [c.region, c.exp, c.pres, Math.round(c.share * 1000) / 10, c.missD.map(dstr).join(", ")]) },
    { name: "Risks", headers: ["Rank", "Id", "Risk", "Domain", "Region", "Owner", "Due", "Severity", "Evidence", "Source"], rows: res.risks.map((r, i) => [i + 1, r.id, r.what, r.domain, r.region, r.owner || "owner needed", r.due, r.sev, r.ev, r.src]) },
    { name: "Definitions", headers: ["KPI", "Formula", "Unit", "Better", "Domain", "Combined as", "Standard"], rows: defRows(res) },
  ], { title: "Scorecard drill-down" });

  TK.tool({
    code: "MG-01", name: "Network Scorecard", cat: "Management & Decisions", kit: "RAN · RF · Core Toolkit", value: "Puts the health of the network on one page: each KPI against its target for the last closed month or week, the region that moved it, and the open risks with their owners.",
    intro: "Load the daily PM of the radio and core network with your KPI formulas and targets. The alarm history, the region list and the risk tracker are optional. They add the top risks and show which region moved each figure.",
    /*who*/ who: "For network directors and performance managers who report every month.", /*end*/
    /*limits*/ limits: [
      "It scores only the KPIs you define, in your own counter names. It does not know what a vendor counter means, so the formula has to come from your performance team.",
      "It names the region behind a change, not the fault. The alarms point to sites, and the cause still needs an engineer.",
      "A month or week that has not ended, or that starts before your files do, is not scored.",
    ], /*end*/
    /*sources*/ sources: [
      ["3GPP TS 32.450", "https://www.3gpp.org/dynareport/32450.htm", "definitions of accessibility, retainability and availability KPIs for E-UTRAN, which the sample formulas follow"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const w = r.R.filter((x) => Number.isFinite(x.t) && x.ok !== null), bad = TK.sortBy(w.filter((x) => x.ok === false), (x) => -x.run), P = r.cur.lab, one = bad[0], m = one && one.moved[0];
      const s = !w.length ? `No KPI in your files has a target, so ${P} is shown without a score.` : !one ? `All ${w.length} KPIs with a target met it in ${P}.` : `<b>${one.k.name}</b> missed its target in ${P}: <b>${fmtV(one.k, one.v)}</b> against ${fmtV(one.k, one.t)}${one.run > 1 ? `, for ${one.run} ${r.kind}s in a row` : ""}. ${bad.length > 1 ? `${bad.length} of ${w.length} KPIs missed theirs.` : `The other ${w.length - 1} KPIs with a target met theirs.`}${m && Math.abs(m.c) > 1e-9 ? ` <b>${m.region}</b> moved it most since ${r.prev.lab}.` : ""}`;
      return s + (r.inc.length ? ` ${r.inc.map((c) => c.region).join(", ")} ${r.inc.length > 1 ? "have" : "has"} days without data.` : "");
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { period: r.cur.lab, below: r.R.flatMap((x) => (x.ok === false ? [x.k.name] : []).concat(x.byRegion.filter((b) => b.ok === false).map((b) => `${x.k.name}/${b.region}`))).sort().join("; "), incomplete: r.inc.map((c) => c.region).sort().join(", "), risks: r.risks.length, top_risk: r.risks.length ? r.risks[0].what : "", repeat_mains_sites: (r.risks.find((x) => /power/i.test(x.domain) && x.sites) || { sites: 0 }).sites };
      r.R.forEach((x) => { f[`now ${x.k.name}`] = x.v; f[`before ${x.k.name}`] = x.pv; if (x.moved.length) { f[`moved ${x.k.name}`] = x.moved[0].region; f[`moved by ${x.k.name}`] = x.moved[0].c; } }); return f;
    }, /*end*/
    seeHint: "The one-page scorecard against target, the region or vendor that moved each number, and the top risks with owners",
    tz: 120,
    inputs: [
      { id: "pm", name: "RAN and core PM", get: "OSS PM exports · ENM · U2020/MAE · NetAct · UME", fmt: "3GPP XML or CSV · daily · several months", accept: ".xml,.csv,.xlsx,.zip,.txt,.gz" },
      { id: "alarms", name: "Alarm and outage history", get: "OSS fault export", fmt: "CSV · the scored period at least", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "targets", name: "KPI definitions and targets", get: "Your performance management", fmt: "XLSX or CSV · KPI, formula, unit, better, domain; target per KPI and region", accept: ".xlsx,.csv,.txt" },
      { id: "risks", name: "Open risks and findings", get: "Trackers or toolkit outputs", fmt: "XLSX · risk, domain, region, owner, due date, severity", accept: ".xlsx,.csv,.txt", optional: true },
      { id: "map", name: "Regions and vendors", get: "OSS inventory or planning", fmt: "Object (cell or node), site, region, vendor", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "period", name: "Scorecard period", get: "Your reporting cycle", fmt: "Monthly or weekly; only closed periods are scored", choice: [["month", "Monthly"], ["week", "Weekly"]] },
    ],
    steps: ["Integrity check", "Time to UTC", "One formula per KPI", "Period closed", "Scored vs target", "Incomplete regions shown"],
    miss: "If a region has days without data, it is marked incomplete and scored on the days it has. Without a region list, the page shows the whole network only.",
    sample, run, render,
    deliver: [
      { name: "Network_Scorecard", fmt: ["pdf"], desc: "The page above as a report: figures against target, regions, risks and every definition.", make: async (res, f) => scoreDoc(res, f) },
      { name: "Scorecard_Slides", fmt: ["pptx"], desc: "One slide for each domain, with its trends and targets.", make: async (res) => slides(res) },
      { name: "Drill_Down_Workbook", fmt: ["xlsx"], desc: "Every figure by region, domain and vendor, with the formula behind it.", make: async (res) => drillXlsx(res) },
    ],
    money: { terms: [{ id: "a", label: "Report hours saved" }, { id: "b", label: "Hourly cost" }, { id: "c", label: "Risks acted on earlier", auto: (res) => res.risks.length }, { id: "d", label: "Value per risk" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per month", note: "Report hours, costs and the value of a risk are your figures. Only the number of open risks is filled in from the result." },
    tech: [
      "The monthly review, when every vendor and region has to be measured with the same formula.",
      "Finding the region behind a change: each region's data is put back to the previous period and the network figure is worked out again.",
      "Checking that no region is hiding missing days before the figures go to the board.",
      "Bringing risks without an owner into the meeting, with the sites that failed again in the period.",
    ],
  });
})();
