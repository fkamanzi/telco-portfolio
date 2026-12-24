/* SEG-04 Slice Isolation Lens */
(function () {
  const and = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);
  const M = 60000;
  /* sample: four slices on one radio and gateway pool, one working day in 5-minute steps; made up for this page */
  function sample() {
    const r = TK.rng(5404), S = [["Broadband", 45], ["Payments", 10], ["Video events", 20], ["Industry", 15]], T0 = Date.UTC(2026, 10, 24, 5), rows = ["time,slice,demand_pct,used_pct,delay_ms"], n = 168; let past = [0, 0, 0];
    for (let i = 0; i < n; i++) {
      const h = 5 + i / 12, day = Math.exp(-((h - 12) ** 2) / 26), ev = i >= 74 && i < 92 ? 34 : i >= 126 && i < 150 ? 40 : 0;
      const dem = [18 + 30 * day + r.norm(0, 2.4), 5 + 5 * Math.exp(-((h - 10) ** 2) / 8) + r.norm(0, 0.7), 5 + ev + r.norm(0, 1.6), 11 + 3 * Math.sin(i / 9) + r.norm(0, 0.9)].map((x) => Math.max(0.5, x));
      let used = dem.slice(); const over = TK.sum(dem) - 88; if (ev && over > -8) { used[1] = Math.min(dem[1], 5.2 + r() * 1.2); used[0] = Math.max(8, dem[0] - Math.max(0, over)); }
      past = [dem[2]].concat(past.slice(0, 2));
      const delay = [38 + used[0] * 0.35 + r.norm(0, 3), 12 + dem[1] * 0.6 + past[2] * 0.95 + r.norm(0, 6), 26 + dem[2] * 0.5 + r.norm(0, 3), 9 + dem[3] * 0.25 + r.norm(0, 1.1)];
      S.forEach(([s], k) => rows.push([new Date(T0 + i * 5 * M).toISOString().slice(0, 19) + "Z", s, dem[k].toFixed(2), used[k].toFixed(2), Math.max(1, delay[k]).toFixed(1)].join(",")));
    }
    return { log: [{ name: "slice_counters_day.csv", data: rows.join("\n") }], g: [{ name: "slice_guarantees.csv", data: ["slice,guaranteed_pct,delay_target_ms"].concat([["Broadband", 30, 70], ["Payments", 10, 30], ["Video events", 15, 60], ["Industry", 15, 20]].map((x) => x.join(","))).join("\n") }] };
  }
  const pear = (x, y) => { const n = x.length, mx = TK.sum(x) / n, my = TK.sum(y) / n; let a = 0, b = 0, c = 0; for (let i = 0; i < n; i++) { const u = x[i] - mx, v = y[i] - my; a += u * v; b += u * u; c += v * v; } return b && c ? a / Math.sqrt(b * c) : 0; };
  async function run(ctx) {
    ctx.step(0, "run"); const F = ctx.files, o = ctx.opts;
    if (!F.log.length || !F.g.length) ctx.fail("The slice counters and the guarantees are both needed.", [{ what: "Slice counters", how: "One row per period and slice: time, slice, demand_pct, used_pct, delay_ms (percent of the shared resource)." }, { what: "Guarantees", how: "One row per slice: slice, guaranteed_pct, delay_target_ms." }]);
    if (!(o.maxlag >= 0) || !(o.minr > 0)) ctx.fail("The longest lag and the lowest correlation must be set.", [{ what: "Settings", how: "Lag in periods, 0 or more; correlation between 0 and 1." }]);
    const gt = await F.g[0].table(), gi = [gt.idx([/slice|s-?nssai|name/i]), gt.idx([/guarant|min|share/i]), gt.idx([/target|delay|quality/i])]; if (gi[0] < 0 || gi[1] < 0) ctx.fail(`${F.g[0].name} has no slice or guarantee column.`, [{ what: "Columns", how: "slice, guaranteed_pct, delay_target_ms" }]);
    const G = new Map(gt.rows.map((x) => [String(x[gi[0]]).trim(), { g: TK.num(x[gi[1]]), q: gi[2] < 0 ? NaN : TK.num(x[gi[2]]) }])), by = new Map(), times = new Set(); let bad = 0;
    for (const f of F.log) {
      const t = await f.table(), ix = [t.idx([/time|date/i]), t.idx([/slice|s-?nssai/i]), t.idx([/demand|offer|request/i]), t.idx([/used|load|usage|served/i]), t.idx([/delay|laten|loss|quality/i])]; if (ix.some((i) => i < 0)) ctx.fail(`${f.name} lacks a column this check needs.`, [{ what: "Columns", how: "time, slice, demand_pct, used_pct, delay_ms" }]);
      t.rows.forEach((x) => { const at = TK.parseTime(x[ix[0]]), v = ix.slice(2).map((i) => TK.num(x[i])); if (!Number.isFinite(at) || !v.every(Number.isFinite)) { bad++; return; } const s = String(x[ix[1]]).trim(); (by.get(s) || by.set(s, new Map()).get(s)).set(at, v); times.add(at); });
    }
    const T = [...times].sort((a, b) => a - b), names = [...by.keys()]; if (names.length < 2 || T.length < 20) ctx.fail("At least two slices and 20 periods are needed to compare them.", [{ what: "Slice counters", how: "Load a day or more in 5 or 15 minute periods, all slices that share the resource." }]);
    const step = TK.median(T.slice(1).map((t, i) => t - T[i])), noG = names.filter((s) => !G.has(s)); ctx.step(0, bad || noG.length ? "warn" : "ok", `${names.length} slices, ${T.length} periods of ${TK.fmtDur(step)}${bad ? `, ${bad} unreadable rows left out` : ""}${noG.length ? `; no guarantee for ${noG.join(", ")}` : ""}`);
    const pairs = [];
    names.forEach((a) => names.forEach((b) => {
      if (a === b) return; let best = null; const A = by.get(a), B = by.get(b), lags = [];
      for (let L = 0; L <= o.maxlag; L++) {
        const x = [], y = [], z = []; B.forEach((v, t) => { const u = A.get(t - L * step); if (u) { x.push(u[0]); y.push(v[2]); z.push(v[0]); } }); if (x.length < 15) { lags.push(NaN); continue; }
        const xy = pear(x, y), xz = pear(x, z), yz = pear(y, z), den = Math.sqrt((1 - xz * xz) * (1 - yz * yz)), r = den > 1e-9 ? (xy - xz * yz) / den : 0; lags.push(r); if (!best || r > best.r + 1e-9) best = { r, L, x, y };
      }
      if (!best) return; const hi = TK.quantile(best.x, 0.8), lo = TK.quantile(best.x, 0.5), up = best.y.filter((_, i) => best.x[i] >= hi), dn = best.y.filter((_, i) => best.x[i] <= lo); pairs.push({ a, b, r: best.r, L: best.L, n: best.x.length, lags, busy: TK.median(up), quiet: TK.median(dn), hurt: best.r >= o.minr });
    })); pairs.sort((p, q) => q.r - p.r);
    const hurt = pairs.filter((p) => p.hurt); ctx.step(1, hurt.length ? "bad" : "ok", `${pairs.length} pairs compared at ${o.maxlag + 1} lags, own load taken out: ${hurt.length} above ${o.minr}`);
    const slices = names.map((s) => { const g = G.get(s) || { g: NaN, q: NaN }, brk = []; let slow = 0; by.get(s).forEach(([d, u, q], t) => { if (Number.isFinite(g.g)) { const due = Math.min(d, g.g); if (u < due - o.tol) brk.push({ t, d, u, due }); } if (q > g.q) slow++; }); brk.sort((x, y) => x.t - y.t); const runs = []; brk.forEach((x) => { const p = runs[runs.length - 1]; if (p && x.t - p.end <= step * 1.5) { p.end = x.t; p.xs.push(x); } else runs.push({ s, start: x.t, end: x.t, xs: [x] }); }); return { s, ...g, n: by.get(s).size, brk, runs, slow, short: TK.sum(brk.map((x) => x.due - x.u)), peak: Math.max(...[...by.get(s).values()].map((v) => v[0])) }; });
    const breaks = TK.sum(slices.map((s) => s.brk.length)); ctx.step(2, breaks ? "bad" : "ok", breaks ? `${breaks} periods in which a slice got less than it was guaranteed and asked for` : "every slice got its guaranteed share whenever it asked for it");
    const runs = slices.flatMap((s) => s.runs).map((q) => { const oth = names.filter((n) => n !== q.s).map((n) => { const g = G.get(n), v = q.xs.map((x) => by.get(n).get(x.t)).filter(Boolean); return { n, over: g && v.length ? TK.mean(v.map((z) => z[1])) - g.g : NaN }; }).filter((z) => Number.isFinite(z.over)).sort((x, y) => y.over - x.over)[0]; return { ...q, by: oth && oth.over > 0 ? oth.n : "no slice over its share", over: oth ? oth.over : NaN, short: TK.mean(q.xs.map((x) => x.due - x.u)) }; }).sort((x, y) => y.xs.length - x.xs.length || x.start - y.start);
    return { names, T, step, by, pairs, hurt, slices, breaks, runs, G, minr: o.minr, sel: pairs[0] };
  }
  /* own picture: aggressor above, victim below, on one time axis, lag drawn as the slant between them */
  function lens(res) {
    const p = res.sel, w = 760, L = 44, W = w - L - 10, t0 = res.T[0], t1 = res.T[res.T.length - 1], X = (t) => L + (W * (t - t0)) / (t1 - t0 || 1), A = [...res.by.get(p.a)].sort((x, y) => x[0] - y[0]), B = [...res.by.get(p.b)].sort((x, y) => x[0] - y[0]), ka = TK.viz.nice(0, Math.max(...A.map((x) => x[1][0])), 3), kb = TK.viz.nice(0, Math.max(...B.map((x) => x[1][2])), 3), YA = (v) => 172 - (130 * v) / ka.hi, YB = (v) => 222 + (130 * v) / kb.hi, hi = TK.quantile(A.map((x) => x[1][0]), 0.8), q = res.G.get(p.b), dx = Math.max(1.5, (W * res.step) / (t1 - t0 || 1)); let s = "";
    const br = res.slices.find((x) => x.s === p.b).runs; br.forEach((r) => { s += `<rect x="${(X(r.start) - dx / 2).toFixed(1)}" y="38" width="${(X(r.end) - X(r.start) + dx).toFixed(1)}" height="320" fill="var(--red)" opacity=".13"/>`; });
    ka.ticks.forEach((v) => { s += `<line x1="${L}" x2="${w - 10}" y1="${YA(v)}" y2="${YA(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${YA(v) + 4}" text-anchor="end" class="vs">${v}</text>`; }); kb.ticks.forEach((v) => { s += `<line x1="${L}" x2="${w - 10}" y1="${YB(v)}" y2="${YB(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${YB(v) + 4}" text-anchor="end" class="vs">${v}</text>`; });
    A.forEach(([t, v]) => { s += `<rect x="${(X(t) - dx / 2 + 0.3).toFixed(1)}" y="${YA(v[0]).toFixed(1)}" width="${(dx - 0.6).toFixed(1)}" height="${(172 - YA(v[0])).toFixed(1)}" fill="${v[0] >= hi ? "var(--navy)" : "var(--teal)"}"${v[0] >= hi ? "" : ' opacity=".55"'}/>`; });
    B.forEach(([t, v]) => { s += `<rect x="${(X(t) - dx / 2 + 0.3).toFixed(1)}" y="222" width="${(dx - 0.6).toFixed(1)}" height="${(YB(v[2]) - 222).toFixed(1)}" fill="${v[2] > q?.q ? "var(--red)" : "var(--amber)"}"${v[2] > q?.q ? "" : ' opacity=".55"'}/>`; });
    if (q && Number.isFinite(q.q) && q.q <= kb.hi) s += `<line x1="${L}" x2="${w - 10}" y1="${YB(q.q)}" y2="${YB(q.q)}" stroke="var(--red)" stroke-width="1.8" stroke-dasharray="6 4"/><text x="${w - 10}" y="202" text-anchor="end" class="vs">dashed: target ${q.q} ms</text>`;
    let last = -1e9; A.forEach(([t, v], i) => { if (i && v[0] >= hi && A[i - 1][1][0] < hi && X(t) - last > 40 && X(t + p.L * res.step) < w - 10) { last = X(t); s += `<path d="M${X(t).toFixed(1)},174 L${X(t + p.L * res.step).toFixed(1)},220" stroke="var(--ink)" stroke-width="1.6"/><circle cx="${X(t + p.L * res.step).toFixed(1)}" cy="220" r="3" fill="var(--ink)"/>`; } });
    s += `<text x="${L}" y="16" class="vl">${TK.esc(p.a)}: demand, % of the shared resource</text><text x="${w - 10}" y="16" text-anchor="end" class="vs">dark: its busiest fifth</text><text x="${L}" y="202" class="vl">${p.L ? `${TK.esc(TK.fmtDur(p.L * res.step))} later` : "at the same moment"}</text><text x="${L}" y="378" class="vl">${TK.esc(p.b)}: delay, ms (deeper is worse)</text>${br.length ? `<text x="${w - 10}" y="378" text-anchor="end" class="vs">pink bands: ${TK.esc(p.b)} got less than its guarantee</text>` : ""}`;
    for (let i = 0; i <= 6; i++) { const t = t0 + ((t1 - t0) * i) / 6; s += `<text x="${X(t).toFixed(1)}" y="400" text-anchor="${i === 0 ? "start" : i === 6 ? "end" : "middle"}" class="vs">${TK.fmtTime(t, { noZone: true, timeOnly: t1 - t0 < 36 * 3600000 })}</text>`; }
    return TK.viz.svg(w, 408, s);
  }
  function matrix(res, on) {
    const n = res.names, cw = Math.min(150, 610 / n.length), L = 146, w = L + cw * n.length + 4; let s = `<text x="0" y="16" class="vs">busy slice below, hurt slice across</text>`;
    n.forEach((b, j) => { s += `<text x="${L + j * cw + cw / 2}" y="40" text-anchor="middle" class="vl">${TK.esc(TK.viz.fit(b, 13, true, cw - 8))}</text>`; });
    n.forEach((a, i) => { const y = 52 + i * 44; s += `<text x="0" y="${y + 26}" class="vl">${TK.esc(TK.viz.fit(a, 13, true, L - 10))}</text>`; n.forEach((b, j) => { const p = res.pairs.find((x) => x.a === a && x.b === b), x = L + j * cw; if (!p) { s += `<rect x="${x + 2}" y="${y + 2}" width="${cw - 4}" height="40" rx="6" fill="none" stroke="var(--line)"/>`; return; } s += `<g data-k="${res.pairs.indexOf(p)}" style="cursor:pointer"><rect x="${x + 2}" y="${y + 2}" width="${cw - 4}" height="40" rx="6" fill="${p.hurt ? "var(--red)" : "var(--soft)"}"${res.sel === p ? ' stroke="var(--ink)" stroke-width="3"' : ""}/><text x="${x + cw / 2}" y="${y + 27}" text-anchor="middle" class="${p.hurt ? "vh" : "vs"}">${TK.fmt(p.r, 2)}${p.hurt && p.L ? ` · ${TK.fmtDur(p.L * res.step)}` : ""}</text></g>`; }); });
    const svg = TK.viz.svg(w, 60 + n.length * 44, s); if (!on) return svg; const box = TK.h("div.vizbox", { html: svg }); box.addEventListener("click", (e) => { const k = e.target.closest("[data-k]"); if (k) on(res.pairs[Number(k.dataset.k)]); }); return box;
  }
  const pRows = (res) => res.pairs.map((p) => [p.a, p.b, Math.round(p.r * 100) / 100, p.L * res.step / M, p.quiet, p.busy, p.hurt ? "hurts" : "no clear link"]), rRows = (res) => res.runs.map((q) => [q.s, TK.fmtTime(q.start, { noZone: true }), q.xs.length, q.short, q.by, Number.isFinite(q.over) && q.over > 0 ? q.over : 0]);
  const pH = ["Busy slice", "Other slice", "Link", "Lag, min", "Delay when quiet, ms", "Delay when busy, ms", "Reading"], rH = ["Slice", "From (UTC)", "Periods", "Mean shortfall, points", "Slice furthest above its share", "Points above"];
  TK.tool({
    code: "SEG-04", name: "Slice Isolation Lens", cat: "Traffic segmentation",
    value: "Tests whether a busy slice slows another one down: for every pair it measures how the first one's demand moves the second one's delay, at which lag, and when a slice got less than its guaranteed share.",
    seo: "See whether one busy network slice slows another: linked pairs, the time lag between them, and periods under the guaranteed resource share.",
    who: "For slice owners and core or radio engineers who must prove that slices do not disturb each other.",
    intro: "Load the counters of all slices that share a resource. The effect of a slice's own demand on its own delay is taken out first, so two slices that are simply busy at the same hour do not look linked.",
    inputs: [
      { id: "log", name: "Slice counters", get: "performance management of the shared cell group, gateway or link", fmt: "CSV or Excel, one row per period and slice: time, slice, demand_pct, used_pct (share of the shared resource), delay_ms (or loss)", accept: ".csv,.xlsx,.txt" },
      { id: "g", name: "Guarantees", get: "the slice order or service agreement", fmt: "CSV or Excel: slice, guaranteed_pct, delay_target_ms", accept: ".csv,.xlsx,.txt", multiple: false },
      { id: "maxlag", name: "Longest lag to try", get: "your choice", fmt: "How many periods later an effect may still show.", field: { value: 6, min: 0, max: 48, step: 1, unit: "periods", sample: true } },
      { id: "minr", name: "Link that counts", get: "your choice", fmt: "Partial correlation from 0 to 1. Lower values find weaker links and more chance ones.", field: { value: 0.5, min: 0.05, max: 1, step: "any", sample: true } },
      { id: "tol", name: "Shortfall to ignore", get: "your choice", fmt: "Points of the resource below the guarantee that you accept.", field: { value: 0.5, min: 0, step: "any", unit: "points", sample: true } },
    ],
    steps: ["Line up the slices", "Compare every pair", "Check the guarantees"],
    miss: "A slice without a guarantee is still compared with the others, but no breach can be found for it. The run stops when demand, use or delay is missing.",
    limits: ["A link between two curves is a lead, not a proof. Repeat it on another day or with a load test on one slice.", "Slices that fight over a resource outside this file, such as a shared database, show a link without the reason.", "Periods of 15 minutes or more hide short bursts."],
    sources: [["3GPP TS 28.541", "https://www.3gpp.org/dynareport/28541.htm", "minimum, maximum and dedicated resource shares per slice"], ["3GPP TS 28.552", "https://www.3gpp.org/dynareport/28552.htm", "performance measurements split by slice"]],
    sample, run, facts: (r) => ({ pairs: r.pairs.length, links: r.hurt.length, strongest: `${r.pairs[0].a} on ${r.pairs[0].b}`, strongest_r: r.pairs[0].r, lag_periods: r.pairs[0].L, busy_delay: r.pairs[0].busy, quiet_delay: r.pairs[0].quiet, breach_periods: r.breaks, breached: r.slices.filter((s) => s.brk.length).map((s) => s.s).sort().join("|") }),
    verdict: (r) => { const p = r.pairs[0]; return `${p.hurt ? `<b>${TK.esc(p.a)}</b> disturbs <b>${TK.esc(p.b)}</b>: when it is busy, the delay of ${TK.esc(p.b)} goes from ${TK.fmt(p.quiet, 0)} to <b>${TK.fmt(p.busy, 0)} ms</b>${p.L ? `, ${TK.fmtDur(p.L * r.step)} later` : ""}.${r.hurt.length > 1 ? ` ${r.hurt.length - 1} more pair${r.hurt.length > 2 ? "s are" : " is"} linked.` : " No other pair is linked."}` : `No slice shows a clear effect on another; the strongest link is ${TK.fmt(p.r, 2)}, under your limit of ${r.minr}.`} ${r.breaks ? `${TK.esc(and(r.slices.filter((s) => s.brk.length).map((s) => s.s)))} got less than the guaranteed share in <b>${r.breaks} period${r.breaks === 1 ? "" : "s"}</b>.` : "Every slice got its guaranteed share when it asked for it."}`; },
    render(res, el) {
      const p = res.pairs[0], f = TK.sortBy(res.slices, (s) => s.brk.length, true)[0];
      el.append(TK.ui.tiles([{ k: "Linked pairs", v: String(res.hurt.length), d: `of ${res.pairs.length} compared`, state: res.hurt.length ? "bad" : "good" }, { k: "Strongest link", v: TK.fmt(p.r, 2), d: `${p.a} on ${p.b}`, state: p.hurt ? "bad" : "good" }, { k: "Delay when the other is busy", v: `${TK.fmt(p.busy, 0)} ms`, d: `${TK.fmt(p.quiet, 0)} ms when it is quiet`, state: p.hurt ? "warn" : "info" }, { k: "Periods under the guarantee", v: String(res.breaks), d: res.breaks ? `most on ${f.s}` : "none", state: res.breaks ? "bad" : "good" }]));
      const box = TK.h("div"), draw = () => { box.innerHTML = ""; const a = lens(res), m = matrix(res); box.append(TK.ui.card(`${res.sel.a} against ${res.sel.b}`, a, { svg: a, png: "slice_pair", src: "demand on top, the other slice's delay hangs below" }), TK.ui.card("Every pair", matrix(res, (x) => { res.sel = x; draw(); }), { svg: m, png: "slice_pairs", src: "press a pair to see it above; red is over your limit" })); }; draw(); el.append(box);
      if (res.runs.length) el.append(TK.ui.card("When a guarantee was not met", TK.ui.table(rH, rRows(res), { max: 25 })));
      el.append(TK.ui.card("By slice", TK.ui.table(["Slice", "Guaranteed, %", "Highest demand, %", "Periods short", "Over delay target", "Periods"], res.slices.map((s) => [s.s, s.g, s.peak, s.brk.length, s.slow, s.n]))));
    },
    deliver: [
      { name: "Slice_isolation_report", fmt: ["pdf", "docx"], desc: "The strongest pair on one time axis, all pairs, and every breach of a guarantee.", make: (res, fmt, ctx) => { const k = res.sel; res.sel = res.pairs[0]; const a = lens(res), m = matrix(res); res.sel = k; return TK.makeDoc({ title: "Slice isolation report", subtitle: `${res.hurt.length} linked pairs, ${res.breaks} periods under a guarantee`, meta: TK.reportMeta(ctx), blocks: [{ svg: a, caption: `${res.pairs[0].a} and ${res.pairs[0].b}` }, { svg: m, caption: "Strength of the link for every pair" }, { h: "Pairs" }, { table: { headers: pH, rows: pRows(res).slice(0, 30) } }].concat(res.runs.length ? [{ h: "When a guarantee was not met" }, { table: { headers: rH, rows: rRows(res).slice(0, 30) } }] : []) }, fmt); } },
      { name: "Pairs_and_breaches", fmt: ["xlsx", "csv"], desc: "Workbook with all pairs at their best lag and every breach; the CSV holds the pairs.", make: (res, fmt) => (fmt === "csv" ? TK.csv.stringify(pH, pRows(res)) : TK.xlsx.write([{ name: "Pairs", headers: pH, rows: pRows(res) }, { name: "Breaches", headers: rH, rows: rRows(res) }])) },
    ],
    tech: ["Acceptance of a new slice next to slices that are already live", "A complaint from a business customer that starts whenever an event is on", "Checking whether a changed quota stopped one slice from taking another's room"],
  });
})();
