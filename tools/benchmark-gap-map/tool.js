/* AIR-06 Benchmark Gap Map */
(function () {
  const K = { behind: ["behind", "red"], ahead: ["ahead", "green"], same: ["the same", "navy"], open: ["not settled", "gray"] };
  /* sample: seven teams and systems marked on eight fault desk tasks against a reference; made up for this page */
  function sample() {
    const r = TK.rng(9606), T = [["Alarm grouping", 0.86, 1200], ["Root cause choice", 0.71, 720], ["Counter reading", 0.9, 900], ["Trace reading", 0.64, 540], ["Ticket summary", 0.88, 1050], ["Field dispatch", 0.79, 660], ["Rule lookup", 0.83, 1500], ["Local call notes", 0.74, 360]], S = [["Reference desk", 0, {}], ["Team North", -0.01, { "Trace reading": -0.17 }], ["Team South", 0.01, { "Field dispatch": 0.1 }], ["Team East", -0.05, { "Counter reading": -0.1 }], ["Ticket model A", 0.015, { "Local call notes": -0.33, "Alarm grouping": 0.06 }], ["Ticket model B", -0.03, { "Rule lookup": 0.1, "Local call notes": -0.16 }], ["Night shift", -0.02, { "Root cause choice": -0.13 }]], rows = ["system,task,passed,items"];
    S.forEach(([s, d, x]) => T.forEach(([t, p, n]) => { const pp = TK.clamp(p + (x[t] !== undefined ? x[t] : d), 0.02, 0.98); let k = 0; for (let i = 0; i < n; i++) k += r() < pp ? 1 : 0; rows.push([s, t, k, n].join(",")); }));
    return { scores: [{ name: "scores_by_task.csv", data: rows.join("\n") }] };
  }
  /* normal quantile: bisection on a series for the error function, exact to 1e-10 */
  const Phi = (x) => { if (Math.abs(x) > 8) return x > 0 ? 1 : 0; let s = x, t = x; for (let i = 1; i < 300; i++) { t *= (x * x) / (2 * i + 1); s += t; if (Math.abs(t) < 1e-17) break; } return 0.5 + s * Math.exp((-x * x) / 2) / Math.sqrt(2 * Math.PI); };
  const zOf = (p) => { let a = -8, b = 8; for (let i = 0; i < 70; i++) { const m = (a + b) / 2; if (Phi(m) < p) a = m; else b = m; } return (a + b) / 2; };
  const wilson = (k, n, z) => { const p = k / n, d = 1 + (z * z) / n, c = p + (z * z) / (2 * n), h = z * Math.sqrt((p * (1 - p)) / n + (z * z) / (4 * n * n)); return [Math.max(0, (c - h) / d), Math.min(1, (c + h) / d)]; };
  const needN = (p1, p2, za, zb) => { const d = Math.abs(p1 - p2), m = (p1 + p2) / 2; return d < 1e-9 ? NaN : Math.ceil(Math.pow(za * Math.sqrt(2 * m * (1 - m)) + zb * Math.sqrt(p1 * (1 - p1) + p2 * (1 - p2)), 2) / (d * d) - 1e-9); };
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, R = new Map(); let bad = 0, twice = 0;
    if (!ctx.files.scores.length) ctx.fail("A table of scores is needed.", [{ what: "Scores", how: "One row per system and task: system, task, passed, items. The reference is one of the systems." }]);
    for (const f of ctx.files.scores) {
      const t = await f.table(), ix = [t.idx([/system|team|region|vendor|candidate|name/i]), t.idx([/task|test|category|subject|topic/i]), t.idx([/pass|correct|right|solved|success/i]), t.idx([/items|total|asked|questions|cases|^n$/i])];
      if (ix.some((i) => i < 0)) ctx.fail(`${f.name} has no column for ${["system", "task", "passed", "items"].filter((_, i) => ix[i] < 0).join(", ")}.`, [{ what: "Columns", how: "Bring counts, not only percentages: 41 of 50 and 820 of 1,000 are both 82 %, but they prove very different things." }]);
      t.rows.forEach((x) => { const s = String(x[ix[0]]).trim(), k = String(x[ix[1]]).trim(), a = TK.num(x[ix[2]]), n = TK.num(x[ix[3]]); if (!s || !k || !(n > 0) || !(a >= 0) || a > n) { bad++; return; } const id = s + "\u0001" + k, e = R.get(id); if (e) { e.a += a; e.n += n; twice++; } else R.set(id, { s, k, a, n }); });
    }
    const all = [...R.values()], names = TK.uniq(all.map((x) => x.s)), ref = names.find((n) => n.toLowerCase() === String(o.ref).toLowerCase());
    if (!ref) ctx.fail(`No system is called "${o.ref}".`, [{ what: "Reference name", how: `Type one of: ${names.slice(0, 12).join(", ")}.` }]);
    ctx.step(0, bad ? "warn" : "ok", `${all.length} scores read${bad ? `, ${bad} rows with impossible counts left out` : ""}${twice ? `, ${twice} repeated rows added together` : ""}`);
    const base = new Map(all.filter((x) => x.s === ref).map((x) => [x.k, x])), tasks = TK.uniq(all.map((x) => x.k)), noRef = tasks.filter((k) => !base.has(k)), cmp = all.filter((x) => x.s !== ref && base.has(x.k));
    if (!cmp.length) ctx.fail("No task was taken by both the reference and another system.", [{ what: "Shared tasks", how: "Spell the tasks the same way for every system." }]);
    const alpha = (1 - Number(o.conf) / 100) / (o.many === "yes" ? cmp.length : 1), za = zOf(1 - alpha / 2), zb = zOf(0.8), dl = o.delta / 100; ctx.step(1, noRef.length ? "warn" : "ok", `${cmp.length} comparisons with ${ref}${noRef.length ? `; no reference score for ${noRef.join(", ")}` : ""}`);
    cmp.forEach((c) => { const b = base.get(c.k), p = c.a / c.n, q = b.a / b.n, [l1, u1] = wilson(c.a, c.n, za), [l2, u2] = wilson(b.a, b.n, za); c.p = p; c.q = q; c.d = p - q; c.lo = c.d - Math.sqrt((p - l1) ** 2 + (u2 - q) ** 2); c.hi = c.d + Math.sqrt((u1 - p) ** 2 + (q - l2) ** 2); c.kind = c.lo > 0 ? "ahead" : c.hi < 0 ? "behind" : c.lo > -dl && c.hi < dl ? "same" : "open"; if (c.kind === "open") { const g = Math.max(Math.abs(c.d), dl), sg = c.d < 0 ? -1 : 1, p1 = q + sg * g > 1 || q + sg * g < 0 ? q - sg * g : q + sg * g; c.need = needN(p1, q, za, zb); c.more = Math.max(0, c.need - Math.min(c.n, b.n)); } });
    const of = (k) => cmp.filter((c) => c.kind === k), real = of("behind").sort((a, b) => a.d - b.d), up = of("ahead").sort((a, b) => b.d - a.d), open = of("open").sort((a, b) => a.need - b.need); ctx.step(2, "ok", `${real.length + up.length} gaps are real, ${open.length} not settled`);
    const sys = names.filter((n) => n !== ref).map((n) => { const l = cmp.filter((c) => c.s === n); return { n, l, avg: TK.mean(l.map((c) => c.d)), se: Math.sqrt(TK.sum(l.map((c) => (c.p * (1 - c.p)) / c.n + (c.q * (1 - c.q)) / base.get(c.k).n))) / l.length, behind: l.filter((c) => c.kind === "behind").length, ahead: l.filter((c) => c.kind === "ahead").length }; }).filter((s) => s.l.length).sort((a, b) => a.avg - b.avg);
    ctx.step(3, "ok", open.length ? `${TK.fmt(open[0].need)} items a side would settle the nearest one` : "nothing left to settle"); const naive = cmp.filter((c) => Math.abs(c.d) >= dl).length;
    return { cmp, ref, base, tasks: tasks.filter((k) => base.has(k)), sys, real, up, open, same: of("same").length, za, o, noRef, naive };
  }
  const pt = (v, d) => (v > 0 ? "+" : v < 0 ? "−" : "") + TK.fmt(Math.abs(v) * 100, d === undefined ? 1 : d);
  /* own picture: every cell holds its gap and its interval on one common scale; only gaps that are real are filled */
  function map(res) {
    const w = 760, L = 130, T = 58, rh = 58, n = res.tasks.length, cw = Math.max(70, (w - L) / n), W = L + cw * n, m = Math.max(0.05, ...res.cmp.flatMap((c) => [Math.abs(c.lo), Math.abs(c.hi)])); let s = "";
    res.tasks.forEach((k, j) => TK.viz.lines(k, 12, false, cw - 6, 3).forEach((l, i, a) => (s += `<text x="${L + j * cw + cw / 2}" y="${T - 10 - (a.length - 1 - i) * 15}" text-anchor="middle" class="vs">${TK.esc(l)}</text>`)));
    res.sys.forEach((y, i) => { const Y = T + i * rh; s += `<text x="0" y="${Y + 26}" class="vl">${TK.esc(TK.viz.fit(y.n, 13, true, L - 8))}</text><text x="0" y="${Y + 43}" class="vs">${pt(y.avg)} on average</text>`;
      res.tasks.forEach((k, j) => { const c = y.l.find((x) => x.k === k), X = L + j * cw, mid = X + cw / 2, sc = (cw / 2 - 7) / m; if (!c) { s += `<text x="${mid}" y="${Y + 32}" text-anchor="middle" class="vs">no score</text>`; return; }
        const full = c.kind === "ahead" || c.kind === "behind", col = `var(--${c.kind === "open" ? "muted" : K[c.kind][1]})`, ln = full ? "var(--surface)" : col;
        s += `<g><title>${TK.esc(`${c.s}, ${k}: ${c.a} of ${c.n} against ${res.base.get(k).a} of ${res.base.get(k).n}. Gap ${pt(c.d)} points, between ${pt(c.lo)} and ${pt(c.hi)}`)}</title><rect x="${X + 2}" y="${Y + 3}" width="${cw - 4}" height="${rh - 6}" rx="6" fill="${full ? col : "var(--surface)"}" stroke="${full ? "none" : "var(--line)"}"/><text x="${mid}" y="${Y + 23}" text-anchor="middle" class="${full ? "vh" : "vs"}">${pt(c.d)}</text><line x1="${mid}" x2="${mid}" y1="${Y + 31}" y2="${Y + 49}" stroke="${ln}" opacity=".6"/><line x1="${(mid + c.lo * sc).toFixed(1)}" x2="${(mid + c.hi * sc).toFixed(1)}" y1="${Y + 40}" y2="${Y + 40}" stroke="${ln}" stroke-width="2.5"/><circle cx="${(mid + c.d * sc).toFixed(1)}" cy="${Y + 40}" r="3" fill="${ln}"/></g>`; }); });
    return TK.viz.svg(W, T + res.sys.length * rh + 4, s);
  }
  const gh = ["System", "Task", "Reading", "Gap, points", "Between", "Score", "Reference", "Items a side to settle"], row = (r) => (c) => [c.s, c.k, K[c.kind][0], pt(c.d), `${pt(c.lo)} and ${pt(c.hi)}`, `${c.a} of ${c.n}`, `${r.base.get(c.k).a} of ${r.base.get(c.k).n}`, c.kind === "open" ? c.need : ""];
  TK.tool({
    code: "AIR-06", name: "Benchmark Gap Map", cat: "Network automation",
    value: "Compares several systems, teams or regions with a reference, task by task, and separates the gaps that are real from the ones that chance alone could produce.",
    who: "For anyone about to rank vendors, models or shifts on test scores.",
    intro: "Load how many items each one passed on each task. Name the reference and the smallest gap you would act on.",
    inputs: [
      { id: "scores", name: "Scores", get: "your test runs, exams or acceptance checks", fmt: "CSV or Excel: system, task, passed, items", accept: ".csv,.xlsx,.txt" },
      { id: "ref", name: "Reference name", get: "your choice", fmt: "The system all the others are held against, spelled as in the file.", field: { type: "text", value: "Reference desk", sample: true } },
      { id: "delta", name: "Smallest gap that matters", get: "your choice", fmt: "Closer than this counts as the same; it also sets the number of items to ask for.", field: { value: 5, min: 0.5, max: 50, step: "any", unit: "points", sample: true } },
      { id: "conf", name: "Confidence", get: "your choice", fmt: "How sure the interval must be.", choice: [["95", "95 %"], ["90", "90 %"], ["99", "99 %"]] },
      { id: "many", name: "Many comparisons", get: "your choice", fmt: "With dozens of cells a few look different by luck. The strict setting shares the risk between them.", choice: [["yes", "Strict: share the risk"], ["no", "Each cell on its own"]] },
    ],
    steps: ["Read the scores", "Match with the reference", "Judge every gap", "Size the next test"],
    miss: "Percentages without the number of items stop the run, since no interval can be worked out from them.",
    limits: ["It treats items as independent and as different draws for each system. If everyone answered the same items, a paired test is sharper and this one errs on the careful side.", "A real gap may still be too small to matter: read its size, not only its colour.", "It cannot tell whether the tasks represent the real work."],
    sources: ["Interval of one share: Wilson score interval, E. B. Wilson, 1927.", "Interval of the difference: hybrid score method, R. G. Newcombe, Statistics in Medicine, 1998.", "Items to settle a gap: the usual two-share formula with 80 % power. Sharing the risk follows Bonferroni."],
    seo: "Compare test scores of systems, teams or regions with a reference: see which gaps are real, which are chance, and how many items would settle the rest.",
    sample, run, useTz: false,
    facts: (r) => ({ comparisons: r.cmp.length, behind: r.real.map((c) => c.s + "/" + c.k).join("; "), ahead: r.up.map((c) => c.s + "/" + c.k).join("; "), same: r.same, open: r.open.length, z: r.za, largest_low: Math.min(...r.cmp.map((c) => c.lo)) * 100, weakest: r.sys[0].n, weakest_avg: r.sys[0].avg * 100, need_total: TK.sum(r.open.map((c) => c.need)), look_large: r.naive }),
    verdict: (r) => { const n = r.real.length + r.up.length, f = r.real[0] || r.up[0]; return `Of ${r.cmp.length} gaps with ${r.ref}, <b>${n === 0 ? "none is" : n + (n === 1 ? " is" : " are")} real</b>${n ? `: ${r.real.length} behind and ${r.up.length} ahead` : ""}. ${f ? `The clearest is <b>${f.s}</b> on ${f.k}, ${pt(f.d)} points. ` : ""}${r.naive > n ? `Reading the raw scores alone, ${r.naive} would have looked like a gap of ${r.o.delta} points or more. ` : ""}${r.open.length ? `${r.open.length} cell${r.open.length === 1 ? " needs" : "s need"} more items before anyone should be ranked on ${r.open.length === 1 ? "it" : "them"}.` : "Nothing is left open."}`; },
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Really behind", v: String(res.real.length), d: `of ${res.cmp.length} cells`, state: res.real.length ? "bad" : "good" }, { k: "Really ahead", v: String(res.up.length), d: `of ${res.cmp.length} cells`, state: res.up.length ? "good" : "info" }, { k: "Not settled", v: String(res.open.length), d: "chance can explain them", state: res.open.length ? "warn" : "good" }, { k: `Looks like ${res.o.delta} points or more`, v: String(res.naive), d: "on the raw scores", state: "info" }]));
      const c = map(res); el.append(TK.ui.card(`Every gap with ${res.ref}, in points`, c, { svg: c, png: "gap_map", note: "Filled: the gap is real, red behind and green ahead. White: chance can explain it. The small line is the interval, the dot the measured gap, the tick zero." }));
      /* how many items for which gap: a slider that recomputes */
      const out = TK.h("p", { style: { margin: "6px 0 0" } }), sl = TK.h("input", { type: "range", min: 1, max: 20, step: 0.5, value: res.o.delta, "aria-label": "Gap to detect in points", style: { width: "100%", minHeight: "44px", accentColor: "var(--teal)" } }), pq = TK.mean([...res.base.values()].map((b) => b.a / b.n)), tell = () => { const d = Number(sl.value) / 100; out.textContent = `To settle a gap of ${sl.value} points around a score of ${TK.pct(pq, 0)}, ask each side ${TK.fmt(needN(Math.max(0, pq - d), pq, res.za, zOf(0.8)))} items.`; }; sl.addEventListener("input", tell); tell();
      el.append(TK.ui.card("Plan the next test", TK.h("div", sl, out), { src: "move the slider" }));
      const g = res.real.concat(res.up); if (g.length) el.append(TK.ui.card("Gaps that are real", TK.ui.table(gh.slice(0, 7), g.map((x) => row(res)(x).slice(0, 7)), { max: 25 })));
      if (res.open.length) el.append(TK.ui.card("Not settled, easiest first", TK.ui.table(["System", "Task", "Items a side to settle", "Items now", "Gap, points", "Between"], res.open.map((x) => [x.s, x.k, x.need, Math.min(x.n, res.base.get(x.k).n), pt(x.d), `${pt(x.lo)} and ${pt(x.hi)}`]), { max: 15 })));
    },
    deliver: [
      { name: "Benchmark_gap_report", fmt: ["pdf", "docx"], desc: "The map, the real gaps with their intervals and the open cells with the items they need.", make: (r, fmt, ctx) => TK.makeDoc({ title: "Benchmark gap report", subtitle: `${r.cmp.length} comparisons with ${r.ref}`, meta: TK.reportMeta(ctx, [["Confidence", `${r.o.conf} %, ${r.o.many === "yes" ? "risk shared between cells" : "each cell on its own"}`]]), blocks: [{ svg: map(r), caption: "Filled cells are real gaps" }, { h: "Gaps that are real" }, { table: { headers: gh.slice(0, 7), rows: r.real.concat(r.up).map((x) => row(r)(x).slice(0, 7)) } }, { h: "Not settled" }, { table: { headers: gh, rows: r.open.map(row(r)) } }] }, fmt) },
      { name: "All_gaps", fmt: ["csv", "xlsx"], desc: "Each comparison with scores, gap, interval, reading and items to settle.", make: (r, fmt) => { const h = ["system", "task", "reading", "gap_points", "low_points", "high_points", "passed", "items", "items_a_side_to_settle"], x = r.cmp.map((c) => [c.s, c.k, K[c.kind][0], c.d * 100, c.lo * 100, c.hi * 100, c.a, c.n, c.kind === "open" ? c.need : ""]); return fmt === "csv" ? TK.csv.stringify(h, x) : TK.xlsx.write([{ name: "Gaps", headers: h, rows: x }]); } },
    ],
    tech: ["Judging bids where each vendor shows a score table with one decimal", "Comparing regional teams fairly when some closed far fewer cases", "Deciding how many test calls an acceptance test needs before it starts"],
  });
})();
