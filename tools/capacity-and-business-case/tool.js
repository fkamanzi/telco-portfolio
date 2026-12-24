
/* VOICE-10 Capacity & Business Case */
(function () {
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], WEEK = 7 * 86400000;
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : /[^aeiou]y$/.test(w) ? w.slice(0, -1) + "ies" : w + "s"}`;
  const g = (r, i) => (i >= 0 && r[i] !== undefined && r[i] !== null ? String(r[i]).trim() : "");
  const mIdx = (t) => { const d = new Date(t); return d.getUTCFullYear() * 12 + d.getUTCMonth(); }, mLab = (i) => `${MON[i % 12]} ${Math.floor(i / 12)}`, mShort = (i) => `${MON[i % 12]} ${String(Math.floor(i / 12)).slice(2)}`, mStart = (i) => Date.UTC(Math.floor(i / 12), i % 12, 1);
  const parseMonth = (s) => { const v = String(s || "").trim(); const t = TK.parseTime(/^\d{4}-\d{2}$/.test(v) ? v + "-01" : v); return Number.isFinite(t) ? mIdx(t) : NaN; };
  const pctOf = (s) => { const m = /(-?\d+(?:\.\d+)?)\s*%?/.exec(String(s || "")); return m ? Number(m[1]) : NaN; };
  const SCN = ["low", "base", "high"];
  const payTxt = (c) => (Number.isFinite(c.payback) ? `${TK.fmt(c.payback, 1)} months` : !c.capex ? "nothing to order" : !Number.isFinite(c.benefit) ? "revenue per call to fill in" : "not paid back by the calls protected");
  const byTxt = (t, asOf) => (t === null || t === undefined ? "–" : t < asOf ? `${TK.fmtTime(t, { dateOnly: true })}, late` : TK.fmtTime(t, { dateOnly: true }));   // late against the end of the data

  /* ---------- sample: twelve months of busy-hour voice traffic and call attempts, licences and prices in illustrative cost units, and the planning team's scenarios ---------- */
  function sample() {
    const rnd = TK.rng(1010), M0 = 2025 * 12 + 9, SEAS = [0.98, 0.99, 1.0, 1.01, 1.0, 0.99, 0.97, 0.97, 1.0, 1.01, 1.02, 1.04];
    const ms = (i) => { const y = Math.floor(i / 12), m = i % 12; return `${y}-${String(m + 1).padStart(2, "0")}-01`; };
    const tr = ["month,element,measure,value"], bh = ["month,node,bhca"];
    for (let k = 0; k < 12; k++) {
      const i = M0 + k, s = SEAS[i % 12];
      if (k !== 7) tr.push(`${ms(i)},SBC-POOL,busy_hour_erlang,${Math.round(45200 * Math.pow(1.0221, k) * s * (0.995 + 0.01 * rnd()))}`);   // one month never exported
      bh.push(`${ms(i)},S-CSCF-POOL,${Math.round(1050000 * Math.pow(1.018, k) * s * (0.995 + 0.01 * rnd()))}`);
      for (let c = 0; c < 24; c++) { const base = 3 + (c * 7.3) % 11 + (c % 5 === 0 ? 2.3 : 0); tr.push(`${ms(i)},${["N", "E", "S", "W"][c % 4]}${String(Math.floor(c / 4) + 1).padStart(2, "0")}-${(c % 3) + 1},volte_bh_erlang,${(base * Math.pow(1.023, k) * s * (0.97 + 0.06 * rnd())).toFixed(1)}`); }
      for (let c = 0; c < 12; c++) tr.push(`${ms(i)},G-${["N", "E", "S", "W"][c % 4]}${String(Math.floor(c / 4) + 1).padStart(2, "0")},cs_bh_erlang,${((11.5 + (c % 4) * 0.6) * Math.pow(0.971, k) * s * (0.97 + 0.06 * rnd())).toFixed(1)}`);
    }
    const cells = []; for (let c = 0; c < 24; c++) cells.push([`${["N", "E", "S", "W"][c % 4]}${String(Math.floor(c / 4) + 1).padStart(2, "0")}-${(c % 3) + 1}`, c % 7 === 3 ? 48 : 32, ""]);
    for (let c = 0; c < 12; c++) cells.push([`G-${["N", "E", "S", "W"][c % 4]}${String(Math.floor(c / 4) + 1).padStart(2, "0")}`, "", 3]);
    const prices = TK.xlsx.write([
      { name: "Blocks", headers: ["block", "source_measure", "sizing", "grade_or_load", "licensed", "unit", "step", "unit_price", "opex_per_step_year", "lead_time_weeks", "note"], rows: [
        ["SBC sessions", "busy_hour_erlang", "erlang b", "0.1 %", 75000, "sessions", 5000, 600, 60, 10, "illustrative cost units: use your contract prices"],
        ["IMS call attempts", "bhca", "load", "80 %", 2400000, "BHCA", 200000, 400, 40, 12, "illustrative cost units"],
        ["Radio VoLTE bearers", "volte_bh_erlang", "erlang b per cell", "1 %", "per cell", "bearers", 16, 25, 3, 6, "licensed bearers per cell in the Cells sheet"],
        ["User plane voice", "busy_hour_erlang", "throughput", "70 %", 6, "Gbps", 1, 150, 20, 8, "Gbps from Erlangs at the bit rate below"],
        ["2G voice layer", "cs_bh_erlang", "trx per cell", "2 %", "per cell", "TRX", 1, 0, -12, 4, "7 traffic channels per TRX; negative opex: saving per TRX removed"]] },
      { name: "Cells", headers: ["cell", "licensed_bearers", "trx"], rows: cells },
      { name: "Business", headers: ["item", "value", "note"], rows: [["revenue_per_call", 0.00005, "illustrative cost units, the same scale as the prices"], ["mean_holding_time_s", 90, "from your CDR statistics"], ["voice_bit_rate_kbps", 45, "per call on the user plane, with overhead"], ["traffic_channels_per_trx", 7, "after signalling channels"]] },
    ], { title: "Licences and unit prices (illustrative cost units)" });
    const scen = ["block,low,base,high", "SBC sessions,18 %,30 %,42 %", "IMS call attempts,14 %,24 %,34 %", "Radio VoLTE bearers,20 %,32 %,45 %", "User plane voice,18 %,30 %,42 %", "2G voice layer,-40 %,-30 %,-20 %"];
    return {
      traffic: [{ name: "busy_hour_voice_traffic_12m.csv", data: tr.join("\r\n") }],
      bhca: [{ name: "ims_bhca_12m.csv", data: bh.join("\r\n") }],
      prices: [{ name: "licences_and_unit_prices.xlsx", data: prices }],
      scen: [{ name: "growth_scenarios_2027.csv", data: scen.join("\r\n") }],
    };
  }

  /* ---------- reading ---------- */
  async function series(files) {
    const out = new Map(); let files_ = [];   // measure -> element -> Map(month -> value)
    for (const f of files || []) {
      const tb = await f.table(), I = (re) => tb.idx(re), ti = I([/^(month|period|date|time|start[ _]?time)$/i, /month|date|period/i]), ei = I([/^(element|node|cell|object|site|pool|ne)$/i, /element|node|cell|object/i]), mi = I([/^(measure|counter|kpi|metric)$/i]), vi = I([/^(value|val)$/i]);
      if (ti < 0) continue; files_.push(f.name);
      const add = (m, e, t, v) => { if (!Number.isFinite(t) || !Number.isFinite(v)) return; if (!out.has(m)) out.set(m, new Map()); const em = out.get(m); if (!em.has(e)) em.set(e, new Map()); em.get(e).set(t, v); };
      if (mi >= 0 && vi >= 0) tb.rows.forEach((r) => add(g(r, mi).toLowerCase(), ei >= 0 ? g(r, ei) : "ALL", parseMonth(g(r, ti)), TK.num(r[vi])));
      else tb.headers.forEach((h, j) => { if (j === ti || j === ei) return; if (!tb.rows.slice(0, 20).some((r) => Number.isFinite(TK.num(r[j])))) return; tb.rows.forEach((r) => add(h.toLowerCase(), ei >= 0 ? g(r, ei) : "ALL", parseMonth(g(r, ti)), TK.num(r[j]))); });
    }
    return { out, files: files_ };
  }
  function trendGrowth(hist, months) {   // yearly growth from a straight line through the logarithms of the months present, with the range of two standard errors of its slope
    const pts = months.map((m, i) => [i, hist.get(m)]).filter((p) => Number.isFinite(p[1]) && p[1] > 0).map((p) => [p[0], Math.log(p[1])]); if (pts.length < 6) return null;
    const mx = TK.mean(pts.map((p) => p[0])), my = TK.mean(pts.map((p) => p[1])), sxx = TK.sum(pts.map((p) => (p[0] - mx) ** 2)), b = TK.sum(pts.map((p) => (p[0] - mx) * (p[1] - my))) / sxx;
    const se = Math.sqrt(TK.sum(pts.map((p) => (p[1] - my - b * (p[0] - mx)) ** 2)) / (pts.length - 2) / sxx), yr = (k) => (Math.exp(k * 12) - 1) * 100;
    return { low: yr(b - 2 * se), base: yr(b), high: yr(b + 2 * se) };
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files;
    if (!(F.traffic || []).length && !(F.bhca || []).length) ctx.fail("Busy-hour voice traffic is needed: every block is sized from it.", [{ what: "Busy-hour voice traffic", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME): Erlangs per cell and node, twelve months, CSV." }, { what: "Call attempts per node", how: "Core and IMS element managers: BHCA, twelve months, CSV." }]);
    if (!(F.prices || []).length) ctx.fail("Licences and unit prices are needed: no price is ever guessed.", [{ what: "Licences and unit prices", how: "From your contracts and licence reports: one row per block with licensed capacity, step, unit price, opex and lead time." }]);
    ctx.step(0, "run");
    const T = await series([].concat(F.traffic || [], F.bhca || []));
    // blocks, cells and business inputs
    const blocks = [], cellLic = new Map(), cellTrx = new Map(), biz = {};
    for (const f of F.prices || []) for (const tb of await f.sheets()) {
      const I = (re) => tb.idx(re);
      if (I([/^block$/i]) >= 0) { const c = { b: I([/^block$/i]), s: I([/source/i]), z: I([/^sizing$/i]), q: I([/grade|load|gos/i]), l: I([/^licensed$/i]), u: I([/^unit$/i]), st: I([/^step$/i]), p: I([/unit[ _]?price|price/i]), o: I([/opex/i]), lt: I([/lead/i]) };
        tb.rows.forEach((r) => { if (!g(r, c.b)) return; blocks.push({ name: g(r, c.b), src: g(r, c.s).toLowerCase(), sizing: g(r, c.z).toLowerCase(), q: pctOf(g(r, c.q)), lic: TK.num(r[c.l]), perCell: /per cell/i.test(g(r, c.l)), unit: g(r, c.u), step: TK.num(r[c.st]), price: TK.num(r[c.p]), opex: TK.num(r[c.o]), lead: TK.num(r[c.lt]) }); }); continue; }
      if (I([/^cell$/i]) >= 0) { const ci = I([/^cell$/i]), li = I([/licensed/i]), xi = I([/^trx$/i]); tb.rows.forEach((r) => { if (Number.isFinite(TK.num(r[li]))) cellLic.set(g(r, ci), TK.num(r[li])); if (Number.isFinite(TK.num(r[xi]))) cellTrx.set(g(r, ci), TK.num(r[xi])); }); continue; }
      if (I([/^item$/i]) >= 0) { const ii = I([/^item$/i]), vi = I([/^value$/i]); tb.rows.forEach((r) => (biz[g(r, ii).toLowerCase()] = TK.num(r[vi]))); }
    }
    // scenarios
    const scen = new Map(); let scenFile = "";
    for (const f of F.scen || []) { const tb = await f.table(); scenFile = f.name; const bi = tb.idx([/^block$/i]); if (bi < 0) continue; tb.rows.forEach((r) => scen.set(g(r, bi), Object.fromEntries(SCN.map((s) => [s, pctOf(g(r, tb.idx([new RegExp(`^${s}$`, "i")])))])))); }
    // the history window: the last twelve months present in the files
    const allMonths = TK.uniq(Array.from(T.out.values()).flatMap((em) => Array.from(em.values()).flatMap((mm) => Array.from(mm.keys())))).sort((a, b) => a - b);
    if (!allMonths.length) ctx.fail("No month could be read from the traffic files.", [{ what: "A month column", how: "Dates such as 2026-09-01 or 2026-09, one row per month." }]);
    const last = allMonths[allMonths.length - 1], months = []; for (let m = last - 11; m <= last; m++) months.push(m);
    const horizon = Math.max(last + 12, Math.floor(last / 12) * 12 + 23);   // through December of next year
    ctx.step(0, "ok", `${T.files.length} traffic file(s): ${Array.from(T.out.keys()).map((m) => `${m} (${T.out.get(m).size} element${T.out.get(m).size === 1 ? "" : "s"})`).join(", ")}; ${mLab(months[0])} to ${mLab(last)}; ${plural(blocks.length, "block")} priced; ${scen.size ? `scenarios for ${scen.size} block(s)` : "no scenarios: growth from the trend, flagged"}`);

    // gaps
    const gaps = [];
    T.out.forEach((em, meas) => em.forEach((mm, el) => { const miss = months.filter((m) => !mm.has(m)); if (miss.length && miss.length < 12) gaps.push({ meas, el, miss }); }));
    const gapTxt = TK.uniq(gaps.map((x) => `${x.el} ${x.meas}: ${x.miss.map(mLab).join(", ")}`));
    ctx.step(1, gaps.length ? "warn" : "ok", gaps.length ? `${plural(gaps.length, "series")} with missing months, filled from the neighbouring months and flagged: ${gapTxt.slice(0, 4).join("; ")}${gapTxt.length > 4 ? "; …" : ""}` : "every month present");

    // seasons: each month's ratio to the year's mean, kept; growth from the scenario
    const seasonOf = (mm) => { const v = months.map((m) => mm.get(m)); const f = v.map((x, i) => (Number.isFinite(x) ? x : (() => { const a = v.slice(0, i).reverse().find(Number.isFinite), b = v.slice(i + 1).find(Number.isFinite); return Number.isFinite(a) && Number.isFinite(b) ? (a + b) / 2 : a || b; })())); const ln = f.map(Math.log), mx = 5.5, my = TK.mean(ln), bb = TK.sum(ln.map((y, i) => (i - mx) * (y - my))) / TK.sum(ln.map((y, i) => (i - mx) ** 2)); return f.map((x, i) => x / Math.exp(my + bb * (i - mx))); };   // detrended: the month against the year's trend
    const sbcSeries = T.out.get("busy_hour_erlang") ? Array.from(T.out.get("busy_hour_erlang").values())[0] : null;
    const season = sbcSeries ? seasonOf(sbcSeries) : null, peakM = season ? months[season.indexOf(Math.max(...season))] : NaN;
    ctx.step(2, "ok", season ? `the last 12 months' shape is kept, growth comes from ${scen.size ? `your scenarios (${scenFile})` : "the trend"}; busiest month ${MON[peakM % 12]} (${TK.fmt((Math.max(...season) - 1) * 100, 1)} % above the year's trend), quietest ${MON[months[season.indexOf(Math.min(...season))] % 12]}` : "one shape per series, from its own twelve months");

    // forecast per element: month m = the same month last year × (1 + growth) ^ (years ahead)
    const fc = (mm, gr) => { const v = months.map((m) => mm.get(m)); const f = v.map((x, i) => (Number.isFinite(x) ? x : (() => { const a = v.slice(0, i).reverse().find(Number.isFinite), b = v.slice(i + 1).find(Number.isFinite); return Number.isFinite(a) && Number.isFinite(b) ? (a + b) / 2 : a || b; })())); const out = new Map(); for (let m = last + 1; m <= horizon; m++) { const k = (m - months[0]) % 12, yrs = (m - months[k]) / 12; out.set(m, f[k] * Math.pow(1 + gr / 100, yrs)); } return { hist: f, out }; };
    const gos = (b) => (Number.isFinite(b.q) ? b.q / 100 : NaN);
    const res = { blocks: [], asOf: mStart(last + 1), months, last, horizon, gaps, season, biz, scenFile, T };
    const bitrate = biz.voice_bit_rate_kbps, tchPerTrx = biz.traffic_channels_per_trx;
    for (const b of blocks) {
      const src = T.out.get(b.src); const g3 = scen.get(b.name) || null;
      const grow = g3 ? g3 : (() => { if (!src) return null; const tg = Array.from(src.values()).map((mm) => trendGrowth(mm, months)).filter(Boolean); return tg.length ? Object.assign({ trend: true }, Object.fromEntries(SCN.map((s) => [s, TK.mean(tg.map((x) => x[s]))]))) : null; })();
      const B = Object.assign({}, b, { grow, missing: [], perEl: [], need: {}, cross: {}, orders: {} });
      if (!src) { B.missing.push(`traffic for ${b.src}`); res.blocks.push(B); continue; }
      if (!Number.isFinite(b.price)) B.missing.push("unit price");
      if (!Number.isFinite(b.lead)) B.missing.push("lead time");
      if (/erlang b/.test(b.sizing) && !Number.isFinite(gos(b))) B.missing.push("grade of service");
      if (/throughput/.test(b.sizing) && !Number.isFinite(bitrate)) B.missing.push("voice bit rate per call");
      if (/trx/.test(b.sizing) && !Number.isFinite(tchPerTrx)) B.missing.push("traffic channels per TRX");
      if (b.perCell) { const nol = Array.from(src.keys()).filter((el) => !Number.isFinite(/trx/.test(b.sizing) ? cellTrx.get(el) : cellLic.get(el))); if (nol.length) B.missing.push(`${/trx/.test(b.sizing) ? "TRX" : "licensed bearers"} for ${plural(nol.length, "cell")}`); }
      // size one element at one month
      const size = (A) => (/erlang b/.test(b.sizing) || /trx/.test(b.sizing) ? TK.erlangN(A, gos(b)) : /throughput/.test(b.sizing) ? (A * bitrate) / 1e6 / (b.q / 100) : /load/.test(b.sizing) ? A / (b.q / 100) : A);
      const els = Array.from(src.entries());
      for (const s of SCN) {
        const gr = grow ? grow[s] : NaN; if (!Number.isFinite(gr)) continue;
        const per = els.map(([el, mm]) => { const p = fc(mm, gr); const lic = b.perCell ? (/trx/.test(b.sizing) ? cellTrx.get(el) : cellLic.get(el)) : b.lic; const req = new Map(); const histReq = months.map((m, i) => size(p.hist[i])); for (const [m, A] of p.out) req.set(m, /trx/.test(b.sizing) ? Math.ceil(size(A) / tchPerTrx) : size(A)); return { el, mm, p, lic, req, histReq, now: histReq[histReq.length - 1], peak: Math.max(...req.values()) }; });
        if (s === "base") B.perEl = per;
        const cross = (e) => { if (/trx/.test(b.sizing)) return null; for (const [m, r] of e.req) if (r > e.lic) return m; return null; };
        if (!b.perCell) { const e = per[0]; const cm = cross(e); B.cross[s] = cm; const steps = cm !== null ? Math.ceil((e.peak - e.lic) / b.step) : 0; B.orders[s] = { steps, qty: steps * b.step, capex: steps * b.price, opex: steps * b.opex, by: cm !== null ? mStart(cm) - b.lead * WEEK : null, cm }; B.need[s] = e.req; }
        else if (/trx/.test(b.sizing)) { const freed = per.map((e) => { const to = Math.min(e.lic, e.req.get(horizon)); let fm = null; if (to < e.lic) for (let m = horizon; m > last && e.req.get(m) <= to; m--) fm = m; return { el: e.el, from: e.lic, to, month: fm }; }); const n = TK.sum(freed.map((x) => x.from - x.to)); B.orders[s] = { steps: -n, qty: -n, capex: 0, opex: n * b.opex, freed, by: null }; B.cross[s] = freed.filter((x) => x.month !== null).map((x) => x.month).sort((a, c) => a - c)[0] || null; }
        else { const cr = per.map((e) => ({ e, cm: cross(e), steps: cross(e) !== null ? Math.ceil((e.peak - e.lic) / b.step) : 0 })).filter((x) => x.cm !== null); const steps = TK.sum(cr.map((x) => x.steps)); B.orders[s] = { steps, qty: steps * b.step, capex: steps * b.price, opex: steps * b.opex, cells: cr.map((x) => ({ el: x.e.el, cm: x.cm, steps: x.steps, by: mStart(x.cm) - b.lead * WEEK })), by: cr.length ? Math.min(...cr.map((x) => mStart(x.cm) - b.lead * WEEK)) : null }; B.cross[s] = cr.length ? Math.min(...cr.map((x) => x.cm)) : null; }
      }
      res.blocks.push(B);
    }
    const pool = res.blocks.filter((b) => !b.perCell && b.perEl.length), sbc = pool.find((b) => /erlang b/.test(b.sizing)) || pool[0] || null; res.sbc = sbc;
    ctx.step(3, res.blocks.some((b) => b.missing.length) ? "warn" : "ok", res.blocks.map((b) => { const o = b.orders.base; if (!o) return `${b.name}: ${b.missing.join(", ") || "not sized"}`; if (/trx/.test(b.sizing)) return `${b.name}: ${-o.qty} TRX can go by ${mLab(horizon)}`; return `${b.name}: ${b.cross.base !== null ? `crosses ${mLab(b.cross.base)}` : `headroom through ${mLab(horizon)}`}`; }).join("; "));

    // prices and the business case per scenario
    const rpc = biz.revenue_per_call, mht = biz.mean_holding_time_s;
    const caseOf = (s) => {
      const capex = TK.sum(res.blocks.map((b) => (b.orders[s] ? b.orders[s].capex || 0 : 0))), opex = TK.sum(res.blocks.map((b) => (b.orders[s] ? Math.max(0, b.orders[s].opex || 0) : 0))), saving = TK.sum(res.blocks.map((b) => (b.orders[s] && b.orders[s].opex < 0 ? -b.orders[s].opex : 0)));
      // calls protected: what the licensed sessions would block in the busy hour of each day after the crossing, without the order
      let blocked = 0; const crossed = new Set();
      if (Number.isFinite(mht)) res.blocks.filter((b) => /erlang b/.test(b.sizing) && b.grow && Number.isFinite(b.grow[s])).forEach((b) => { const src = T.out.get(b.src); if (!src) return; src.forEach((mm, el) => { const lic = b.perCell ? cellLic.get(el) : b.lic; if (!Number.isFinite(lic)) return; const p = fc(mm, b.grow[s]); const o = b.orders[s] || {}, st = b.perCell ? ((o.cells || []).find((x) => x.el === el) || {}).steps || 0 : o.steps || 0;
        for (const [m, A] of p.out) if (TK.erlangN(A, gos(b)) > lic) { blocked += (TK.erlangB(A, lic) - TK.erlangB(A, lic + st * b.step)) * (A * 3600 / mht) * 30; crossed.add(m); } }); });
      const months2 = crossed.size, benefit = Number.isFinite(rpc) ? blocked * rpc : NaN, monthly = months2 ? benefit / months2 - opex / 12 : NaN;
      return { s, capex, opex, saving, blocked, months: months2, benefit, monthly, payback: Number.isFinite(monthly) && monthly > 0 ? capex / monthly : NaN };
    };
    res.cases = SCN.map(caseOf);
    const missingAny = res.blocks.filter((b) => b.missing.length);
    ctx.step(4, missingAny.length || !Number.isFinite(rpc) ? "warn" : "ok", `${res.cases.map((c) => `${c.s}: capex ${TK.fmt(c.capex, 2)}, added opex ${TK.fmt(c.opex, 2)} and 2G saving ${TK.fmt(c.saving, 2)} per year`).join("; ")} (your cost units)${missingAny.length ? `; inputs to fill: ${missingAny.map((b) => `${b.name} ${b.missing.join(", ")}`).join("; ")}` : ""}${Number.isFinite(rpc) ? "" : "; revenue per call to fill"}`);
    const bc = res.cases.find((c) => c.s === "base");
    ctx.step(5, Number.isFinite(bc.payback) ? "ok" : "warn", Number.isFinite(bc.payback) ? `base: ${TK.fmt(bc.blocked / 1e6, 2)} million busy-hour calls protected by ${mLab(horizon)}; payback ${SCN.map((s, i) => `${s} ${payTxt(res.cases[i])}`).join(", ")}` : `no payback in the base scenario: ${payTxt(bc)}`);
    return res;
  }

  /* ---------- visuals ---------- */
  function sbcSvg(res) {
    const b = res.sbc; if (!b || !b.perEl.length) return "";
    const e = b.perEl[0], hist = res.months.map((m, i) => b.sizing.includes("erlang b") ? e.histReq[i] : e.p.hist[i]), fm = []; for (let m = res.last + 1; m <= res.horizon; m++) fm.push(m);
    const xs = res.months.concat(fm), sc = (s) => b.need[s] ? xs.map((m, i) => (i < res.months.length ? (i === res.months.length - 1 ? hist[i] / 1000 : NaN) : b.need[s].get(m) / 1000)) : [];
    const base = xs.map((m, i) => (i < res.months.length ? hist[i] / 1000 : b.need.base.get(m) / 1000));
    const marks = []; if (b.cross.base !== null) { const i = xs.indexOf(b.cross.base); marks.push({ i, v: base[i], label: "", color: "var(--red)" }); }
    if (b.orders.base && b.orders.base.by) { const om = mIdx(b.orders.base.by), i = xs.indexOf(om); if (i >= 0) marks.push({ i, v: base[i], label: "", color: "var(--green)", below: true }); }
    const xl = xs.map((m, i) => ((xs.length - 1 - i) % 3 === 0 ? mShort(m) : ""));   // every third month, ending on the last
    return TK.viz.line([{ name: "Base", values: base, color: "var(--teal)" }, { name: "Low", values: sc("low"), color: "var(--muted)", width: 1.5, noEnd: true, noFc: true, dash: true }, { name: "High", values: sc("high"), color: "var(--amber)", width: 1.5, noEnd: true, noFc: true, dash: true }], xl, { fc: res.months.length - 1, limit: { v: b.lic / 1000, label: `licensed ${TK.fmt(b.lic / 1000)} k ${b.unit}` }, marks, h: 300, xstep: 1 });
  }
  function headroomSvg(res) {
    const rows = res.blocks.filter((b) => b.perEl.length && !/trx/.test(b.sizing)).map((b) => {
      if (b.perCell) { const o = b.orders.base, n = b.perEl.length, over = o && o.cells ? o.cells.length : 0, w = Math.max(...b.perEl.map((e) => (e.peak / e.lic) * 100)); return { label: b.name, sub: over ? `${over} of ${n} cells run out, first ${mShort(b.cross.base)}` : `all ${n} cells fit`, value: w, text: `${TK.fmt(w, 0)} % worst cell`, color: over ? "var(--red)" : "var(--teal)" }; }
      const e = b.perEl[0], u = (e.peak / e.lic) * 100; return { label: b.name, sub: `now ${TK.fmt((e.now / e.lic) * 100, 0)} %, ${b.cross.base !== null ? `runs out ${mShort(b.cross.base)}` : "fits"}`, value: u, text: `${TK.fmt(u, 0)} %`, color: u > 100 ? "var(--red)" : u > 85 ? "var(--amber)" : "var(--teal)" };
    });
    return TK.viz.bars(rows, { lw: 330, vw: 150, max: Math.max(110, ...rows.map((r) => r.value)) });
  }
  function caseSvg(res) {
    const cap = (s) => s[0].toUpperCase() + s.slice(1);
    const items = res.cases.flatMap((c) => [{ label: `${cap(c.s)} · capex`, sub: c.s === "base" ? "the orders in the plan" : "", value: c.capex, color: "var(--navy)" }, { label: `${cap(c.s)} · added opex per year`, value: c.opex, color: "var(--muted)" }, { label: `${cap(c.s)} · revenue protected`, sub: Number.isFinite(c.payback) ? `payback ${payTxt(c)}` : payTxt(c), value: Number.isFinite(c.benefit) ? c.benefit : 0, color: "var(--green)" }]);
    return TK.viz.bars(items.map((x) => Object.assign(x, { text: TK.fmt(x.value, x.value < 10 ? 2 : 0) })), { lw: 330, vw: 110, rh: 40 });
  }
  function refarmSvg(res) {
    const b = res.blocks.find((x) => /trx/.test(x.sizing)); if (!b || !b.perEl.length) return "";
    const fm = []; for (let m = res.last; m <= res.horizon; m++) fm.push(m);
    const now = TK.sum(b.perEl.map((e) => e.lic)), vals = fm.map((m, i) => (i === 0 ? TK.sum(b.perEl.map((e) => Math.ceil(e.histReq[e.histReq.length - 1] / res.biz.traffic_channels_per_trx))) : TK.sum(b.perEl.map((e) => e.req.get(m)))));
    return TK.viz.line([{ name: "TRX needed", values: vals, color: "var(--purple)", dots: true }], fm.map(mShort), { limit: { v: now, label: `in service today: ${now} TRX` }, ymin: 0, h: 240, xstep: 2 });
  }
  function render(res, el) {
    const b = res.sbc, bc = res.cases.find((c) => c.s === "base"), f = TK.sortBy(res.blocks.filter((x) => x.orders.base && x.orders.base.by), (x) => x.orders.base.by)[0];
    el.append(TK.ui.tiles([
      { k: f ? f.name : "Every block", v: f ? mLab(f.cross.base) : "fits", d: f ? (f.perCell ? `${plural(f.orders.base.cells.length, "cell")} run out, this is the first` : `the licence of ${TK.fmt(f.lic)} ${f.unit} is reached`) : `up to ${mLab(res.horizon)} in the base scenario`, state: f ? "bad" : "good" },
      { k: "First order by", v: f ? TK.fmtTime(f.orders.base.by, { dateOnly: true }) : "–", d: f ? `${TK.fmt(f.orders.base.qty)} ${f.unit}, ${f.lead} weeks lead time${f.orders.base.by < res.asOf ? ", already late" : ""}` : "nothing to order", state: !f ? "good" : f.orders.base.by < res.asOf ? "bad" : "warn" },
      { k: "Capex · base", v: TK.fmt(bc.capex, 2), d: `low ${TK.fmt(res.cases[0].capex, 2)} · high ${TK.fmt(res.cases[2].capex, 2)} · your cost units`, state: "info" },
      { k: "Payback · base", v: Number.isFinite(bc.payback) ? `${TK.fmt(bc.payback, 1)} mo` : "–", d: Number.isFinite(bc.payback) ? `${TK.fmt(bc.blocked / 1e6, 2)} M busy-hour calls protected` : payTxt(bc), state: Number.isFinite(bc.payback) ? "good" : "warn" },
    ]));
    const sv = sbcSvg(res); if (sv) el.appendChild(TK.ui.card(`${b.name} needed in the busy hour, against the licence`, sv, { svg: sv, png: "SBC_Sessions_vs_Licence", src: `thousand ${b.unit} needed at ${b.q} % blocking (Erlang B) · actual ${mShort(res.months[0])} to ${mShort(res.last)}, then low, base and high${b.cross.base !== null ? ` · red ring: the licence is reached · green ring: last month to order` : ""}` }));
    const hs = headroomSvg(res); el.appendChild(TK.ui.card("Every block on its own", hs, { svg: hs, png: "Block_Headroom", src: `highest need up to ${mLab(res.horizon)} as a share of the licence, base scenario` }));
    const open = res.blocks.some((x) => x.missing.length);
    el.appendChild(TK.ui.card("Capacity plan per block", TK.ui.table(["Block", "Licensed", "Need today", "Need by " + mShort(res.horizon), "Runs out", "Order by", "Order", "Capex"].concat(open ? ["Inputs to fill"] : []), res.blocks.map((x) => { const oo = x.orders.base || {}; const e = x.perEl[0]; return [x.name, x.perCell ? "per cell" : TK.fmt(x.lic), x.perCell ? `${x.perEl.length} cells` : e ? TK.fmt(e.now, e.now < 100 ? 2 : 0) : "–", x.perCell ? (oo.cells ? `${oo.cells.length} cells over` : `${-oo.qty || 0} TRX fewer`) : e ? TK.fmt(e.peak, e.peak < 100 ? 2 : 0) : "–", x.cross.base !== null && x.cross.base !== undefined ? (/trx/.test(x.sizing) ? `fewer from ${mLab(x.cross.base)}` : mLab(x.cross.base)) : "–", oo.by ? (oo.by < res.asOf ? TK.ui.pill(byTxt(oo.by, res.asOf), "red") : byTxt(oo.by, res.asOf)) : "–", oo.qty ? (oo.qty < 0 ? `${TK.fmt(-oo.qty)} ${x.unit} freed` : `${TK.fmt(oo.qty)} ${x.unit}`) : "–", oo.capex ? TK.fmt(oo.capex) : "–"].concat(open ? [x.missing.length ? TK.ui.pill(x.missing.join(", "), "amber") : ""] : []); })), { note: `Sizing: ${res.blocks.map((x) => `${x.name} by ${x.sizing.replace("erlang b", "Erlang B").replace("trx", "TRX")}${Number.isFinite(x.q) ? ` at ${x.q} %` : ""}`).join(", ")}. Prices are in your cost units. An order date before ${TK.fmtTime(res.asOf, { dateOnly: true })}, the end of the traffic data, is marked late.` }));
    const cs = caseSvg(res); el.appendChild(TK.ui.card("Business case · low, base, high", cs, { svg: cs, png: "Business_Case", src: `your cost units · revenue protected up to ${mLab(res.horizon)} · the 2G saving (${res.cases.map((c) => `${c.s} ${TK.fmt(c.saving)}`).join(", ")} per year) is not in the bars` }));
    const rv = refarmSvg(res); if (rv) { const rb = res.blocks.find((x) => /trx/.test(x.sizing)), ob = rb.orders.base; el.appendChild(TK.ui.card("2G voice layer · the refarming case", rv, { svg: rv, png: "Refarming_TRX", src: `TRX needed for the remaining circuit-switched voice at ${rb.q} % blocking · ${-ob.qty} TRX can go by ${mLab(res.horizon)}, saving ${TK.fmt(-rb.opex * -ob.qty, 2)} per year` })); }
    if (res.gaps.length) el.appendChild(TK.ui.card("Months with gaps", TK.ui.table(["Element", "Measure", "Missing"], res.gaps.map((x) => [x.el, x.meas, x.miss.map(mLab).join(", ")]), { max: 12 }), { note: "Filled from the neighbouring months for the shape only; export them to replace the fill." }));
  }

  /* ---------- deliverables ---------- */
  function planBook(res) {
    const fm = []; for (let m = res.last + 1; m <= res.horizon; m++) fm.push(m);
    return TK.xlsx.write([
      { name: "Blocks", headers: ["Block", "Sizing", "Grade or load %", "Licensed", "Unit", "Need today", `Highest need to ${mLab(res.horizon)}`, "Runs out (base)", "Runs out (high)", "Order by (base)", "Order quantity", "Lead time weeks", "Inputs to fill"], rows: res.blocks.map((x) => { const oo = x.orders.base || {}, e = x.perEl[0]; return [x.name, x.sizing, x.q, x.perCell ? "per cell" : x.lic, x.unit, x.perCell || !e ? "" : Math.round(e.now * 100) / 100, x.perCell || !e ? "" : Math.round(e.peak * 100) / 100, x.cross.base !== null && x.cross.base !== undefined ? mLab(x.cross.base) : "", x.cross.high !== null && x.cross.high !== undefined ? mLab(x.cross.high) : "", oo.by ? byTxt(oo.by, res.asOf) : "", oo.qty || "", x.lead, x.missing.join(", ")]; }), flagCol: 12 },
      { name: "Forecast (base)", headers: ["Block", "Element"].concat(fm.map(mLab)), rows: res.blocks.flatMap((x) => x.perEl.map((e) => [x.name, e.el].concat(fm.map((m) => Math.round((e.req.get(m) || 0) * 100) / 100)))) },
      { name: "Radio cells", headers: ["Cell", "Licensed bearers", "Bearers needed today", `Highest need to ${mLab(res.horizon)}`, "Runs out", "Order by", "Steps"], rows: (() => { const rb = res.blocks.find((x) => x.perCell && !/trx/.test(x.sizing)); if (!rb) return []; const cells = (rb.orders.base || {}).cells || []; return rb.perEl.map((e) => { const c = cells.find((y) => y.el === e.el); return [e.el, e.lic, e.now, e.peak, c ? mLab(c.cm) : "", c ? byTxt(c.by, res.asOf) : "", c ? c.steps : 0]; }).sort((a, b) => (b[6] - a[6]) || String(a[4]).localeCompare(String(b[4]))); })() },
      { name: "2G refarming", headers: ["Cell", "TRX today", "TRX needed", "From"], rows: (() => { const rb = res.blocks.find((x) => /trx/.test(x.sizing)); return rb && rb.orders.base && rb.orders.base.freed ? rb.orders.base.freed.map((f) => [f.el, f.from, f.to, f.month !== null ? mLab(f.month) : "not in the horizon"]) : []; })() },
      { name: "History", headers: ["Measure", "Element"].concat(res.months.map(mLab)), rows: Array.from(res.T.out.entries()).flatMap(([meas, em]) => Array.from(em.entries()).map(([el, mm]) => [meas, el].concat(res.months.map((m) => (mm.has(m) ? mm.get(m) : ""))))) },
    ], { title: `Capacity plan ${Math.floor(res.horizon / 12)}` });
  }
  function caseBook(res) {
    const inputs = [["revenue_per_call", res.biz.revenue_per_call], ["mean_holding_time_s", res.biz.mean_holding_time_s]];
    const rows = []; let r = 2;
    res.blocks.forEach((b) => SCN.forEach((s) => { const o = b.orders[s]; if (!o) return; const st = Math.abs(o.steps); rows.push([b.name, s, st, b.price, { f: `C${r}*D${r}`, v: st * b.price }, b.opex, { f: `C${r}*F${r}`, v: st * b.opex }]); r++; }));   // freed TRX count as steps with a negative opex: a saving
    const n = rows.length + 1;
    const summary = res.cases.map((c, i) => { const rr = i + 2, ben = Number.isFinite(c.benefit) ? c.benefit : 0; return [c.s, { f: `SUMIF(Orders!$B$2:$B$${n},A${rr},Orders!$E$2:$E$${n})`, v: Math.round(c.capex * 1000) / 1000 }, { f: `SUMIFS(Orders!$G$2:$G$${n},Orders!$B$2:$B$${n},A${rr},Orders!$G$2:$G$${n},">0")`, v: Math.round(c.opex * 1000) / 1000 }, { f: `-SUMIFS(Orders!$G$2:$G$${n},Orders!$B$2:$B$${n},A${rr},Orders!$G$2:$G$${n},"<0")`, v: Math.round(c.saving * 1000) / 1000 }, Math.round(c.blocked), { f: `E${rr}*Inputs!$B$2`, v: Math.round(ben * 1000) / 1000 }, c.months, { f: `IF(G${rr}=0,"no payback",IF(F${rr}/G${rr}>C${rr}/12,B${rr}/(F${rr}/G${rr}-C${rr}/12),"no payback"))`, v: Number.isFinite(c.payback) ? Math.round(c.payback * 100) / 100 : "no payback" }]; });
    return TK.xlsx.write([
      { name: "Summary", headers: ["Scenario", "Capex", "Added opex per year", "2G saving per year", "Busy-hour calls protected", "Revenue protected", "Months with a block over its licence", "Payback months"], rows: summary },
      { name: "Orders", headers: ["Block", "Scenario", "Steps", "Unit price", "Capex", "Opex per step per year", "Opex per year"], rows },
      { name: "Inputs", headers: ["Item", "Value"], rows: inputs.map(([k, v]) => [k, Number.isFinite(v) ? v : ""]) },
      { name: "Growth", headers: ["Block", "Low %", "Base %", "High %", "Source"], rows: res.blocks.map((b) => [b.name, b.grow ? Math.round(b.grow.low * 10) / 10 : "", b.grow ? Math.round(b.grow.base * 10) / 10 : "", b.grow ? Math.round(b.grow.high * 10) / 10 : "", b.grow && b.grow.trend ? "trend of the last 12 months, low and high two standard errors away" : res.scenFile]) },
    ], { title: "Business case scenarios (your cost units)" });
  }
  async function deck(res, fmt) {
    const im = async (svg) => { const x = await TK.svgRaster(svg, "png", 2); return { png: x.bytes, w: x.w, h: x.h }; };
    const b = res.sbc, bc = res.cases.find((c) => c.s === "base"), act = TK.sortBy(res.blocks.filter((x) => x.orders.base && x.orders.base.by), (x) => x.orders.base.by), when = (x) => (x.orders.base.by < res.asOf ? "now" : `by ${TK.fmtTime(x.orders.base.by, { dateOnly: true })}`);
    const decision = act.length ? act.map((x, i) => `${i ? "" : "Order "}${TK.fmt(x.orders.base.qty)} ${x.unit} ${when(x)}`).join(", ") : `No order is needed up to ${mLab(res.horizon)}`;
    const S = [
      { title: decision, kicker: `Capex ${TK.fmt(bc.capex, 2)} in your cost units, payback: ${payTxt(bc)}`, bullets: act.map((x) => `${x.name}: ${x.perCell ? `${plural(x.orders.base.cells.length, "cell")} run out, the first in ${mLab(x.cross.base)}` : `the licence of ${TK.fmt(x.lic)} is reached in ${mLab(x.cross.base)}`}; lead time ${x.lead} weeks.`).concat([`In the high scenario: ${res.blocks.filter((x) => x.cross.high && !/trx/.test(x.sizing)).map((x) => `${x.name} in ${mLab(x.cross.high)}`).join(", ") || "nothing runs out"}.`, `In the low scenario: ${res.blocks.filter((x) => x.cross.low && !/trx/.test(x.sizing)).map((x) => `${x.name} in ${mLab(x.cross.low)}`).join(", ") || "nothing runs out"}.`]) },
      { title: b ? `${b.name} against the licence` : "No block with one licence for the network", img: b ? await im(sbcSvg(res)) : undefined, full: !!b, note: b ? `Sized by ${b.sizing.replace("erlang b", "Erlang B")} at ${b.q} %, with the season of the last 12 months` : "" },
      { title: "Every block on its own", img: await im(headroomSvg(res)), full: true, note: `Highest need up to ${mLab(res.horizon)} as a share of the licence, base scenario` },
      { title: "Business case · low, base, high", img: await im(caseSvg(res)), full: true, note: res.cases.map((c) => `${c.s}: capex ${TK.fmt(c.capex, 2)}, payback: ${payTxt(c)}`).join(" · ") },
    ];
    const rv = refarmSvg(res); const rb = res.blocks.find((x) => /trx/.test(x.sizing));
    S.push(rv ? { title: "2G refarming and the next step", img: await im(rv), full: true, note: `${-rb.orders.base.qty} TRX can go by ${mLab(res.horizon)} · next step: decide on the order and the refarming plan` } : { title: "Next step", bullets: ["Decide on the order.", "Run it again with next month's export."] });
    if (fmt === "pptx") return { filename: TK.fileName("Board_Deck", "pptx"), data: await TK.pptx.write({ title: `Voice capacity ${Math.floor(res.horizon / 12)}`, slides: S }) };
    const blocks = []; S.forEach((s, i) => { blocks.push({ h: `${i + 1}. ${s.title}` }); if (s.kicker) blocks.push({ p: s.kicker }); if (s.bullets) blocks.push({ bullets: s.bullets }); if (s.img) blocks.push({ svg: [sbcSvg, headroomSvg, caseSvg, refarmSvg][i - 1](res), caption: s.note || "" }); });
    return { filename: TK.fileName("Board_Deck", "pdf"), data: await TK.makeDoc({ title: `Voice capacity ${Math.floor(res.horizon / 12)}`, subtitle: decision, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf") };
  }

  TK.tool({
    code: "VOICE-10", name: "Capacity & Business Case", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Shows when each part of the voice network runs out of licensed capacity, by which date to order more, and what the order costs and protects.",
    intro: "Load twelve months of busy-hour voice traffic, the call attempts per node, your licences and prices, and the growth your planning team expects. Each block is sized by its own method, so one full block does not lead to orders everywhere.",
    /*who*/ who: "For core and radio planners, and for the manager who has to defend the budget.", /*end*/
    /*limits*/ limits: [
      "It plans on monthly busy-hour figures. A sports final or a new year's night needs its own calculation.",
      "The revenue protected counts blocked calls in one busy hour a day, on 30 days a month. Callers who try again are not counted, so read it as an estimate.",
      "Only blocks sized with Erlang B add protected revenue. The cost of the other orders is still in the payback.",
      "Without growth scenarios it uses the trend of your twelve months. Low and high are then the range of that trend, not a view of your market.",
    ], /*end*/
    /*sources*/ sources: [
      ["ITU-T E.520", "https://www.itu.int/rec/T-REC-E.520", "the Erlang loss formula for sizing without overflow"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const act = TK.sortBy(r.blocks.filter((b) => b.orders.base && b.orders.base.by), (b) => b.orders.base.by), bc = r.cases[1], rb = r.blocks.find((x) => /trx/.test(x.sizing) && x.orders.base && x.orders.base.qty < 0);
      const line = (b) => `<b>${b.name}</b> ${b.perCell ? `run out in ${plural(b.orders.base.cells.length, "cell")}, first in ${mLab(b.cross.base)}` : `reach the licence in ${mLab(b.cross.base)}`}, so order ${TK.fmt(b.orders.base.qty)} ${b.unit} ${b.orders.base.by < r.asOf ? "<b>now</b>" : `by <b>${TK.fmtTime(b.orders.base.by, { dateOnly: true })}</b>`}`;
      return `${act.length ? act.map(line).join(". ") + "." : `Nothing runs out by ${mLab(r.horizon)} in the base scenario.`}${bc.capex ? ` The orders cost ${TK.fmt(bc.capex)} in your cost units${Number.isFinite(bc.payback) ? ` and pay back in ${TK.fmt(bc.payback, 1)} months` : ""}.` : ""}${rb ? ` The 2G layer can give up ${-rb.orders.base.qty} TRX by ${mLab(r.horizon)}.` : ""}`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { last_month: mLab(r.last), gaps: r.gaps.length }, day = (t) => (t ? new Date(t).toISOString().slice(0, 10) : "none");
      r.blocks.forEach((b) => SCN.forEach((s) => { const o = b.orders[s]; if (!o) return; const k = `${b.name} ${s}`; f[`${k} quantity`] = o.qty; if (/trx/.test(b.sizing)) return; f[`${k} crosses`] = b.cross[s] === null ? "none" : mLab(b.cross[s]); f[`${k} order by`] = day(o.by); if (o.cells) f[`${k} cells`] = o.cells.length; }));
      r.blocks.forEach((b) => { if (b.orders.base && !b.perCell) { f[`${b.name} today`] = b.perEl[0].now; f[`${b.name} highest need`] = b.perEl[0].peak; } });
      r.cases.forEach((c) => { f[`${c.s} capex`] = c.capex; f[`${c.s} added opex`] = c.opex; f[`${c.s} saving`] = c.saving; f[`${c.s} calls protected`] = c.blocked; f[`${c.s} payback months`] = Number.isFinite(c.payback) ? c.payback : "none"; }); return f;
    }, /*end*/
    seeHint: "When each block crosses its licence, when to order, and what the board signs",
    inputs: [
      { id: "traffic", name: "Busy-hour voice traffic", get: "OSS PM export · ENM · U2020/MAE · NetAct · UME", fmt: "CSV · Erlangs per cell and node · 12 months", accept: ".csv,.xlsx,.txt" },
      { id: "bhca", name: "Call attempts per node", get: "Core and IMS element managers", fmt: "CSV · BHCA · 12 months", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "prices", name: "Licences and unit prices", get: "Contracts and licence reports", fmt: "Spreadsheet · per block · cells · business inputs", accept: ".xlsx,.csv" },
      { id: "scen", name: "Growth scenarios", get: "Your planning team", fmt: "Low, base, high per block", accept: ".csv,.xlsx,.txt", optional: true },
    ],
    steps: ["Integrity check", "Gaps flagged", "Seasons separated", "Erlang and BHCA sizing", "Priced per block", "Payback computed"],
    miss: "If a price, a lead time or a licence is missing, the block is listed with the input to fill in.",
    sample, run, render, tz: 0,
    deliver: [
      { name: "Capacity_Plan", fmt: ["xlsx"], desc: "Each block and cell: need today, forecast, limit and order date.", make: async (res) => ({ filename: TK.fileName(`Capacity_Plan_${Math.floor(res.horizon / 12)}`, "xlsx"), data: planBook(res) }) },
      { name: "Business_Case_Scenarios", fmt: ["xlsx"], desc: "Capex, opex and payback for low, base and high, with live formulas.", make: async (res) => caseBook(res) },
      { name: "Board_Deck", fmt: ["pptx", "pdf"], desc: "Five slides for the budget meeting.", make: (res, f) => deck(res, f) },
    ],
    money: { terms: [{ id: "a", label: "Idle months avoided" }, { id: "b", label: "Monthly cost of capacity" }, { id: "c", label: "Blocked calls avoided", auto: (res) => { const c = res.cases.find((x) => x.s === "base"); return c && c.blocked > 0 ? Math.round(c.blocked) : NaN; } }, { id: "d", label: "Revenue per call" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per year", note: "Blocked calls come from the base forecast. The other values are yours." },
    tech: [
      "The yearly budget round, when finance asks why the order cannot wait.",
      "Finding cells whose voice licence runs out months before the core does.",
      "Deciding how many 2G carriers can be switched off, and from which month.",
      "Checking a supplier's proposal against your own traffic before you sign.",
    ],
  });
})();
