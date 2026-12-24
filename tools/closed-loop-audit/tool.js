/* AIR-01 Closed Loop Audit */
(function () {
  const H = 3600000, HUE = ["var(--teal)", "var(--navy)", "var(--purple)", "var(--amber)", "var(--blue)"];
  /* sample: six days of changes written by three automatic loops on 36 cells; made up for this page */
  function sample() {
    const r = TK.rng(9101), T0 = Date.UTC(2026, 10, 9), cells = TK.range(36).map((i) => `S${101 + Math.floor(i / 3)}-${(i % 3) + 1}`), at = (t) => TK.fmtTime(t, { noZone: true, sec: true }) + "Z";
    const P = { "electrical tilt": [4, 1, 0, 10], "handover offset": [0, 1, -6, 6], "transmit power": [43, 1, 37, 46] }, loopOf = { "electrical tilt": "Coverage tuning", "handover offset": "Load balancing", "transmit power": "Energy saving" };
    const val = {}, acts = [], key = (c, p) => c + "|" + p; cells.forEach((c) => Object.keys(P).forEach((p) => (val[key(c, p)] = P[p][0])));
    const put = (t, loop, c, p, d, kpi, kv, result) => { const k = key(c, p), o = val[k], n = Math.round((o + d) * 10) / 10; acts.push([t, loop, c, p, o, n, kpi, kv, result]); if (result === "applied") val[k] = n; };
    const plan = [];
    cells.slice(0, 26).forEach((c, i) => Object.keys(P).forEach((p, j) => { if ((i + j) % 3 === 2) return; for (let k = 0; k < 2 + (i % 3); k++) plan.push([T0 + (14 + r() * 116) * H, "n", c, p]); }));
    for (let k = 0; k < 14; k++) plan.push([T0 + (30 + k * 2.6 + r() * 0.6) * H, "osc", "S104-2", "handover offset", k % 2 ? -2 : 2]);
    for (let k = 0; k < 9; k++) plan.push([T0 + (52 + k * 3.1) * H, "osc", "S107-1", "electrical tilt", k % 2 ? -1 : 1]);
    for (let k = 0; k < 8; k++) { const t = T0 + (40 + k * 9) * H; plan.push([t, "fa", "S102-3", "transmit power", 2], [t + (12 + r() * 25) * 60000, "fb", "S102-3", "transmit power", -2]); }
    plan.push([T0 + 71.2 * H, "far", "S105-1", "transmit power", 5], [T0 + 90.4 * H, "far", "S103-1", "handover offset", 7]);
    plan.sort((a, b) => a[0] - b[0]).forEach(([t, w, c, p, d]) => {
      const kpi = { "electrical tilt": "weak coverage share", "handover offset": "busy-hour load gap", "transmit power": "night traffic" }[p], kv = (5 + r() * 40).toFixed(1);
      if (w === "n") { const base = P[p], cur = val[key(c, p)], dd = cur >= base[0] + 1 ? -base[1] : cur <= base[0] - 1 ? base[1] : r() < 0.5 ? base[1] : -base[1], blank = r() < 0.05; put(t, loopOf[p], c, p, dd, blank ? "" : kpi, blank ? "" : kv, r() < 0.03 ? "rejected" : "applied"); }
      else put(t, w === "fb" ? "Coverage tuning" : loopOf[p], c, p, d, kpi, kv, "applied");
    });
    const touched = new Set(acts.map((a) => a[2])), k = ["time,cell,user throughput Mbps"];
    for (let h = 0; h < 144; h++) cells.forEach((c, i) => { const day = h / 24, up = (touched.has(c) ? (c === "S104-2" || c === "S102-3" ? -0.6 : [0.3, 0.16, -0.02][i % 3]) : 0.05) * day; k.push([at(T0 + h * H), c, Math.max(1, 14 + (i % 5) + up - 3.2 * Math.sin(((h % 24) - 8) / 24 * 2 * Math.PI) + r.norm(0, 0.7)).toFixed(2)].join(",")); });
    return { log: [{ name: "automatic_actions.csv", data: ["time,loop,object,parameter,old_value,new_value,trigger_kpi,trigger_value,result"].concat(acts.map((a) => [at(a[0])].concat(a.slice(1)).join(","))).join("\n") }],
      bounds: [{ name: "allowed_bounds.csv", data: ["parameter,min,max,max_step"].concat(Object.keys(P).map((p) => [p, P[p][2], P[p][3], { "electrical tilt": 2, "handover offset": 3, "transmit power": 3 }[p]].join(","))).join("\n") }],
      kpi: [{ name: "target_kpi_hourly.csv", data: k.join("\n") }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, F = ctx.files;
    if (!F.log.length) ctx.fail("The log of automatic actions is needed.", [{ what: "Action log", how: "One row per change: time, loop, object, parameter, old_value, new_value, trigger_kpi, trigger_value, result." }]);
    const acts = []; let bad = 0;
    for (const f of F.log) {
      const t = await f.table(), ix = { t: t.idx([/^time/i, /time|date/i]), loop: t.idx([/loop|automation|function|source|app/i]), obj: t.idx([/^object/i, /cell|object|node|site/i]), par: t.idx([/param|role/i]), a: t.idx([/old|before|from/i]), b: t.idx([/new|after|^to/i]), k: t.idx([/(trigger|evidence).*(kpi|name)/i, /^(trigger|evidence|reason)$/i]), v: t.idx([/(trigger|evidence).*(val|level)/i]), res: t.idx([/result|outcome|status/i]) };
      const miss = [["t", "time"], ["loop", "loop"], ["obj", "object"], ["par", "parameter"], ["a", "old_value"], ["b", "new_value"]].filter(([q]) => ix[q] < 0).map((x) => x[1]);
      if (miss.length) ctx.fail(`${f.name} has no column for ${miss.join(", ")}.`, [{ what: "Columns", how: "Name them time, loop, object, parameter, old_value, new_value; trigger_kpi, trigger_value and result are read when present." }]);
      if (ix.k < 0 && ix.v < 0) ctx.fail(`${f.name} holds no trigger column, so the evidence cannot be audited.`, [{ what: "Evidence", how: "Add trigger_kpi and trigger_value: what the loop saw before it acted." }]);
      t.rows.forEach((x) => { const s = (k) => (ix[k] < 0 ? "" : String(x[ix[k]] ?? "").trim()), T = TK.parseTime(x[ix.t]), a = TK.num(x[ix.a]), b = TK.num(x[ix.b]); if (![T, a, b].every(Number.isFinite)) { bad++; return; } acts.push({ t: T, loop: s("loop"), obj: s("obj"), par: s("par"), a, b, k: s("k"), v: s("v"), ok: ix.res < 0 || !/reject|fail|error|roll|not/i.test(s("res")), ev: (ix.k < 0 || s("k") !== "") && (ix.v < 0 || s("v") !== "") }); });
    }
    if (!acts.length) ctx.fail("No action in the log has a readable time, old value and new value.", [{ what: "Values", how: "Old and new values must be numbers and times complete dates." }]);
    acts.sort((x, y) => x.t - y.t); ctx.step(0, bad ? "warn" : "ok", `${TK.fmt(acts.length)} actions read${bad ? `, ${bad} unreadable rows left out` : ""}`);
    const bounds = new Map();
    for (const f of F.bounds) { const t = await f.table(), p = t.idx([/param|role/i]), lo = t.idx([/^min/i, /low/i]), hi = t.idx([/^max$/i, /high|max(?!.*step)/i]), st = t.idx([/step/i]); if (p < 0 || lo < 0 || hi < 0) ctx.fail(`${f.name} needs the columns parameter, min and max.`, [{ what: "Bounds", how: "One row per parameter, spelled as in the log; max_step is optional." }]); t.rows.forEach((x) => bounds.set(String(x[p]).trim().toLowerCase(), { lo: TK.num(x[lo]), hi: TK.num(x[hi]), st: st < 0 ? NaN : TK.num(x[st]) })); }
    acts.forEach((x) => { const b = bounds.get(x.par.toLowerCase()); x.out = b ? (x.b < b.lo || x.b > b.hi ? "outside the range" : Math.abs(x.b - x.a) > b.st + 1e-9 ? "step too large" : "") : ""; });
    const noEv = acts.filter((x) => !x.ev), out = acts.filter((x) => x.out), nob = TK.uniq(acts.map((x) => x.par)).filter((p) => !bounds.has(p.toLowerCase()));
    ctx.step(1, noEv.length || out.length ? "bad" : nob.length ? "warn" : "ok", `${noEv.length} without evidence, ${out.length} outside bounds${nob.length ? `; no bounds given for ${nob.join(", ")}` : ""}`);
    const knobs = [], fights = []; let breaks = 0;
    TK.groupBy(acts, (x) => x.obj + "\u0001" + x.par).forEach((xs) => {
      const ap = xs.filter((x) => x.ok && x.b !== x.a), rev = []; let fg = 0;
      ap.forEach((x, i) => { const p = ap[i - 1]; if (!p) return; if (Math.abs(p.b - x.a) > 1e-9) breaks++; if ((x.b - x.a) * (p.b - p.a) < 0) { rev.push(x.t); if (x.loop !== p.loop && x.t - p.t <= o.fight * 60000) { fg++; fights.push({ obj: x.obj, par: x.par, first: p.loop, then: x.loop, t: x.t, gap: x.t - p.t, a: p.b, b: x.b }); } } });
      let most = 0, j = 0; rev.forEach((t, i) => { while (t - rev[j] > o.hours * H) j++; most = Math.max(most, i - j + 1); });
      knobs.push({ obj: xs[0].obj, par: xs[0].par, xs, n: xs.length, rev: rev.length, most, osc: most >= o.turns, fg, out: xs.filter((x) => x.out).length, noEv: xs.filter((x) => !x.ev).length, loops: TK.uniq(xs.map((x) => x.loop)), b: bounds.get(xs[0].par.toLowerCase()) });
    });
    knobs.sort((x, y) => y.rev - x.rev || y.n - x.n || (x.obj + x.par < y.obj + y.par ? -1 : 1));
    const osc = knobs.filter((k) => k.osc); ctx.step(2, osc.length || fights.length ? "bad" : "ok", `${osc.length} settings swing back and forth, ${fights.length} times one loop undid another`);
    /* effect on the target: last hours against first hours, less the same change on objects nobody touched */
    const loops = TK.uniq(acts.map((x) => x.loop)).sort(); let eff = null;
    if (F.kpi.length) {
      const pts = []; let nm = "target KPI";
      for (const f of F.kpi) { const t = await f.table(), T = t.idx([/time|date/i]), c = t.idx([/^object/i, /cell|object|node|site/i]), v = t.headers.findIndex((h, i) => i !== T && i !== c); if (T < 0 || c < 0 || v < 0) ctx.fail(`${f.name} needs time, object and one value column.`, [{ what: "Target KPI", how: "One row per object and hour, objects spelled as in the action log." }]); nm = t.headers[v].replace(/_/g, " "); t.rows.forEach((x) => { const a = TK.parseTime(x[T]), b = TK.num(x[v]); if (Number.isFinite(a) && Number.isFinite(b)) pts.push([a, String(x[c]).trim(), b]); }); }
      if (!pts.length) ctx.fail("The target KPI file has no readable rows.", [{ what: "Target KPI", how: "time, object, value" }]);
      let t0 = Infinity, t1 = -Infinity; pts.forEach((p) => { t0 = Math.min(t0, p[0]); t1 = Math.max(t1, p[0]); }); const W = o.win * H, ch = new Map();
      if (t1 - t0 < 2 * W - H) ctx.fail(`The target KPI covers ${TK.fmtDur(t1 - t0)}, too short to compare ${o.win} hours at each end.`, [{ what: "Hours compared", how: "Lower the setting or load a longer KPI file." }]);
      TK.groupBy(pts, (p) => p[1]).forEach((ps, c) => { const a = TK.mean(ps.filter((p) => p[0] < t0 + W).map((p) => p[2])), b = TK.mean(ps.filter((p) => p[0] > t1 - W).map((p) => p[2])); if (Number.isFinite(b - a)) ch.set(c, { a, b, d: b - a }); });
      const touched = new Set(acts.filter((x) => x.ok).map((x) => x.obj)), T = [...ch].filter(([c]) => touched.has(c)), U = [...ch].filter(([c]) => !touched.has(c)), avg = (l) => TK.mean(l.map((x) => x[1].d)), base = U.length ? avg(U) : 0, s = o.better === "low" ? -1 : 1;
      if (!T.length) ctx.fail("No object in the KPI file matches an object in the action log.", [{ what: "Names", how: "Spell objects the same way in both files." }]);
      eff = { nm, s, touched: T.length, free: U.length, base, all: avg(T), net: avg(T) - base, ch, by: loops.map((l) => { const set = new Set(acts.filter((x) => x.ok && x.loop === l).map((x) => x.obj)), L = T.filter(([c]) => set.has(c)); return { l, n: L.length, net: L.length ? avg(L) - base : NaN }; }) };
      ctx.step(3, eff.net * s >= 0 ? "ok" : "warn", `${nm}: ${TK.fmt(eff.net, 2)} on touched objects after taking off the change on ${U.length} untouched ones`);
    } else ctx.step(3, "warn", "No target KPI loaded: the effect was not judged");
    return { acts, knobs, osc, fights, breaks, noEv, out, nob, loops, eff, failed: acts.filter((x) => !x.ok).length, hasB: bounds.size > 0, o };
  }
  const nm = (k) => `${k.obj} ${k.par}`, sgn = (v, d) => (v > 0 ? "+" : "") + TK.fmt(v, d);
  const colOf = (res, l) => HUE[res.loops.indexOf(l) % HUE.length];
  const days = (t0, t1, X, y, h) => { let s = ""; const st = Math.max(1, Math.ceil((t1 - t0) / 86400000 / 9)) * 86400000; for (let d = Math.ceil(t0 / 86400000) * 86400000; d <= t1; d += st) s += `<line x1="${X(d)}" x2="${X(d)}" y1="${y}" y2="${h}" stroke="var(--line)"/><text x="${X(d) + 4}" y="${h + 14}" class="vs">${TK.dayKey(d).slice(5)}</text>`; return s; };
  /* own picture: every change as an arrow head on the lane of its setting, coloured by the loop that made it */
  function lanes(res) {
    const ks = res.knobs.slice(0, 12), w = 760, L = 206, R = 44, T = 40, rh = 31, h = T + ks.length * rh, t0 = res.acts[0].t, t1 = res.acts[res.acts.length - 1].t, X = (t) => L + ((w - L - R) * (t - t0)) / (t1 - t0 || 1); let s = days(t0, t1, X, T - 6, h), lx = 0;
    res.loops.slice(0, 5).forEach((l) => { s += `<path d="M${lx + 6},4 l6,11 h-12 z" fill="${colOf(res, l)}"/><text x="${lx + 17}" y="14" class="vs">${TK.esc(l)}</text>`; lx += TK.viz.tw(l, 12) + 38; });
    s += `<rect x="${lx}" y="3" width="16" height="12" rx="3" fill="none" stroke="var(--red)" stroke-width="2"/><text x="${lx + 22}" y="14" class="vs">one loop undoes another</text><text x="${w}" y="${T - 12}" text-anchor="end" class="vs">turns</text>`;
    ks.forEach((k, i) => { const y = T + i * rh + rh / 2;
      s += `<text x="0" y="${y + 4}" class="vl">${TK.esc(TK.viz.fit(nm(k), 13, true, L - 12))}</text><line x1="${L}" x2="${w - R}" y1="${y}" y2="${y}" stroke="var(--line)"/><text x="${w}" y="${y + 5}" text-anchor="end" class="vv"${k.osc ? ' fill="var(--red)"' : ""}>${k.rev}</text>`;
      res.fights.filter((f) => f.obj === k.obj && f.par === k.par).forEach((f) => { const a = X(f.t - f.gap) - 8; s += `<rect x="${a.toFixed(1)}" y="${y - 13}" width="${(X(f.t) + 8 - a).toFixed(1)}" height="26" rx="5" fill="none" stroke="var(--red)" stroke-width="2"/>`; });
      k.xs.filter((x) => x.b !== x.a).forEach((x) => { const u = x.b > x.a ? -1 : 1, a = X(x.t).toFixed(1); s += `<path d="M${a},${y + u * 11} l5,${-u * 10} h-10 z" fill="${x.ok ? colOf(res, x.loop) : "none"}" stroke="${colOf(res, x.loop)}"><title>${TK.esc(`${TK.fmtTime(x.t)} ${x.loop}: ${x.a} to ${x.b}${x.ok ? "" : ", not applied"}`)}</title></path>`; }); });
    return TK.viz.svg(w, h + 20, s);
  }
  function trace(res, k) {
    const w = 760, h = 250, L = 50, R = 14, T = 34, B = 30, t0 = res.acts[0].t, t1 = res.acts[res.acts.length - 1].t, vs = k.xs.flatMap((x) => [x.a, x.b]).concat(k.b ? [k.b.lo, k.b.hi] : []), nk = TK.viz.nice(Math.min(...vs), Math.max(...vs), 5), X = (t) => L + ((w - L - R) * (t - t0)) / (t1 - t0 || 1), Y = (v) => T + (h - T - B) * (1 - (v - nk.lo) / (nk.hi - nk.lo));
    let s = days(t0, t1, X, T, h - B); if (k.b) s += `<rect x="${L}" y="${Y(k.b.hi)}" width="${w - L - R}" height="${Y(k.b.lo) - Y(k.b.hi)}" fill="var(--teal)" opacity=".09"/><text x="${w - R - 6}" y="${Y(k.b.hi) + 15}" text-anchor="end" class="vs">allowed range</text>`;
    nk.ticks.forEach((v) => (s += `<text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="vs">${TK.viz.tick(v, nk.step)}</text>`));
    const ap = k.xs.filter((x) => x.ok); if (ap.length) { let d = `M${L},${Y(ap[0].a)}`; ap.forEach((x) => { d += `H${X(x.t).toFixed(1)}V${Y(x.b).toFixed(1)}`; }); s += `<path d="${d}H${w - R}" fill="none" stroke="var(--muted)" stroke-width="2"/>`; }
    k.xs.forEach((x) => { s += `<circle cx="${X(x.t).toFixed(1)}" cy="${Y(x.b).toFixed(1)}" r="6" fill="${x.ev ? colOf(res, x.loop) : "var(--surface)"}" stroke="${x.out ? "var(--red)" : colOf(res, x.loop)}" stroke-width="${x.out ? 4 : 2}"><title>${TK.esc(`${TK.fmtTime(x.t)} ${x.loop}: ${x.a} to ${x.b}; ${x.ev ? `${x.k} ${x.v}` : "no evidence"}${x.out ? "; " + x.out : ""}`)}</title></circle>`; });
    s += `<text x="0" y="15" class="vs">Hollow: no evidence in the log. Thick red ring: outside the allowed range or step.</text>`; return TK.viz.svg(w, h, s);
  }
  const listH = ["time_utc", "loop", "object", "parameter", "old", "new", "finding"], listR = (r) => r.noEv.map((x) => [x, "no evidence"]).concat(r.out.map((x) => [x, x.out])).sort((p, q) => p[0].t - q[0].t).map(([x, f]) => [TK.fmtTime(x.t, { noZone: true }), x.loop, x.obj, x.par, x.a, x.b, f]);
  const knobH = ["Object and parameter", "Loops", "Actions", "Turns", "Most in window", "Undone", "Out of bounds", "No evidence"], knobR = (r, n) => r.knobs.filter((k) => k.osc || k.fg || k.out || k.noEv).slice(0, n || 1e9).map((k) => [nm(k), k.loops.join(", "), k.n, k.rev, k.most, k.fg, k.out, k.noEv]);
  const effTxt = (r) => (r.eff ? `${r.eff.nm} ${r.eff.net * r.eff.s > 0 ? "improved" : r.eff.net === 0 ? "did not move" : "got worse"} by ${TK.fmt(Math.abs(r.eff.net), 2)} on the touched objects` : "");
  TK.tool({
    code: "AIR-01", name: "Closed Loop Audit", cat: "Network automation",
    value: "Reads the log of what your automatic loops changed and shows which settings swing back and forth, which changes had no evidence or broke the allowed range, and whether the target KPI gained.",
    who: "For teams that let software change radio or core settings and must answer for it.",
    intro: "Load the action log. The allowed range and an hourly target KPI are optional, and each one adds a part of the audit.",
    inputs: [
      { id: "log", name: "Action log", get: "the automation platform or the change journal of the management system", fmt: "CSV or Excel: time, loop, object, parameter, old value, new value, trigger KPI, trigger value, result", accept: ".csv,.xlsx,.txt" },
      { id: "bounds", name: "Allowed bounds", optional: true, get: "your radio or core design rules", fmt: "CSV or Excel: parameter, min, max, max_step", accept: ".csv,.xlsx,.txt" },
      { id: "kpi", name: "Target KPI", optional: true, get: "performance management, hourly, touched and untouched objects", fmt: "CSV or Excel: time, object, value", accept: ".csv,.xlsx,.txt" },
      { id: "turns", name: "Turns that count as a swing", get: "your rule", fmt: "How many changes of direction inside the window make a setting unstable.", field: { value: 4, min: 1, step: 1, sample: true } },
      { id: "hours", name: "Window for turns", get: "your rule", fmt: "The turns are counted inside any stretch of this length.", field: { value: 24, min: 1, step: "any", unit: "hours", sample: true } },
      { id: "fight", name: "Undone within", get: "your rule", fmt: "Two loops fight when one reverses the other this soon.", field: { value: 60, min: 1, step: "any", unit: "minutes", sample: true } },
      { id: "win", name: "Hours compared at each end", get: "your rule", fmt: "The KPI is averaged over the first and the last hours of its file.", field: { value: 24, min: 1, step: 1, unit: "hours", sample: true } },
      { id: "better", name: "Good direction of the KPI", get: "your rule", fmt: "Used only to say better or worse.", choice: [["high", "Higher is better"], ["low", "Lower is better"]] },
    ],
    steps: ["Read the actions", "Check evidence and bounds", "Follow each setting", "Weigh the target KPI"],
    miss: "Without bounds or a KPI file that part is marked as not judged. Without old and new values the run stops.",
    limits: ["The gain compares touched with untouched objects. It is a fair first answer, not proof of cause: loops often act on the objects that are already in trouble.", "A loop that writes no log line cannot be seen, except where an old value does not match the last new one.", "It does not read the inner logic of a loop."],
    sources: [["3GPP TS 28.535", "https://www.3gpp.org/dynareport/28535.htm", "requirements for closed control loops in service assurance"], "The bounds and the counting rules are yours, set above."],
    seo: "Audit the action log of automatic network loops: settings that swing, changes without evidence or outside bounds, loops that fight, and the KPI effect.",
    sample, run,
    facts: (r) => ({ actions: r.acts.length, no_evidence: r.noEv.length, out_of_bounds: r.out.length, swinging: r.osc.map(nm).sort().join("; "), undone: r.fights.length, not_applied: r.failed, unexplained_values: r.breaks, net: r.eff ? r.eff.net : "none", most_turns: r.knobs[0].rev }),
    verdict: (r) => `${r.osc.length ? `<b>${r.osc.length} setting${r.osc.length === 1 ? " swings" : "s swing"}</b> back and forth, led by <b>${nm(r.osc[0])}</b> with ${r.osc[0].rev} turns` : "No setting swings back and forth"}; ${r.fights.length ? `one loop undid another <b>${r.fights.length}</b> time${r.fights.length === 1 ? "" : "s"}` : "no loop undid another"}. Of ${TK.fmt(r.acts.length)} actions, ${r.noEv.length} carried no evidence${r.hasB ? ` and ${r.out.length} broke a bound` : ""}.${r.eff ? ` ${effTxt(r).replace(/^./, (c) => c.toUpperCase())}.` : ""}`,
    render(res, el) {
      const e = res.eff; el.append(TK.ui.tiles([{ k: "Swinging settings", v: String(res.osc.length), d: `${res.o.turns} turns or more in ${res.o.hours} h`, state: res.osc.length ? "bad" : "good" }, { k: "Undone by another loop", v: String(res.fights.length), d: `within ${res.o.fight} min`, state: res.fights.length ? "bad" : "good" }, { k: "No evidence", v: String(res.noEv.length), d: `of ${TK.fmt(res.acts.length)} actions`, state: res.noEv.length ? "warn" : "good" }, { k: "Outside bounds", v: res.hasB ? String(res.out.length) : "not judged", d: res.hasB ? "range or step" : "load the bounds", state: res.hasB ? (res.out.length ? "bad" : "good") : "info" }, { k: "Net effect", v: e ? sgn(e.net, 2) : "not judged", d: e ? e.nm : "load a target KPI", state: e ? (e.net * e.s >= 0 ? "good" : "bad") : "info" }]));
      const c = lanes(res); el.append(TK.ui.card("Who turned what, and when", c, { svg: c, png: "loop_actions", src: "the settings with the most turns", note: "A triangle pointing up raises the value, pointing down lowers it. Hollow triangles were not applied." }));
      const box = TK.h("div.vizbox"), sel = TK.h("select", { "aria-label": "Setting to follow", style: { minHeight: "44px", maxWidth: "100%", marginBottom: "10px" }, onchange: () => show() }, res.knobs.slice(0, 60).map((k, i) => TK.h("option", { value: i }, `${nm(k)}: ${k.n} actions, ${k.rev} turns`))), show = () => { box.innerHTML = trace(res, res.knobs[Number(sel.value)]); }; show();
      el.append(TK.ui.card("Follow one setting", TK.h("div", sel, box), { src: "value after each change" }));
      if (e) { const m = Math.max(...e.by.map((b) => Math.abs(b.net) || 0), Math.abs(e.net), 1e-9), rs = e.by.map((b) => [b.l, b.n, b.net]).concat([["All loops", e.touched, e.net]]), w = 760; let s = `<line x1="480" x2="480" y1="0" y2="${rs.length * 38}" stroke="var(--ink)"/>`; rs.forEach(([l, n, v], i) => { const y = i * 38, bw = (Math.abs(v || 0) / m) * 180; s += `<text x="0" y="${y + 24}" class="vl">${TK.esc(TK.viz.fit(l, 13, true, 180))}</text><text x="190" y="${y + 24}" class="vs">${n} object${n === 1 ? "" : "s"}</text><rect x="${v < 0 ? 480 - bw : 480}" y="${y + 9}" width="${bw}" height="20" rx="3" fill="${v * e.s >= 0 ? "var(--green)" : "var(--red)"}"/><text x="${v < 0 ? 472 - bw : 488 + bw}" y="${y + 24}" text-anchor="${v < 0 ? "end" : "start"}" class="vv">${Number.isFinite(v) ? sgn(v, 2) : "no KPI"}</text>`; }); const g = TK.viz.svg(w, rs.length * 38 + 4, s); el.append(TK.ui.card(`Change in ${e.nm}, by loop`, g, { svg: g, png: "kpi_effect", note: `${e.free ? `The change on ${e.free} untouched objects (${sgn(e.base, 2)}) is taken off.` : "Every object was touched, so nothing could be taken off for the general trend."} An object changed by two loops counts for both.` })); }
      const kr = knobR(res, 60); if (kr.length) el.append(TK.ui.card("Settings with a finding", TK.ui.table(knobH, kr, { max: 20 })));
      const lr = listR(res); if (lr.length) el.append(TK.ui.card("Actions to explain", TK.ui.table(["Time (UTC)", "Loop", "Object", "Parameter", "Old", "New", "Finding"], lr, { max: 20 }), { note: `${res.breaks} time${res.breaks === 1 ? "" : "s"} the old value did not match the last new one: something outside this log changed the setting.` }));
    },
    deliver: [
      { name: "Loop_audit_report", fmt: ["pdf", "docx"], desc: "The verdict, the lanes of changes, the settings with a finding and the effect by loop.", make: (r, fmt, ctx) => TK.makeDoc({ title: "Closed loop audit", subtitle: `${r.acts.length} automatic actions by ${r.loops.length} loop${r.loops.length === 1 ? "" : "s"}`, meta: TK.reportMeta(ctx), blocks: [{ h: "Who turned what, and when" }, { svg: lanes(r), caption: "The settings with the most turns" }, { h: "Settings with a finding" }, { table: { headers: knobH, rows: knobR(r, 40) } }].concat(r.eff ? [{ h: "Effect on the target" }, { p: effTxt(r) + "." }, { table: { headers: ["Loop", "Objects", "Net change"], rows: r.eff.by.map((b) => [b.l, b.n, Number.isFinite(b.net) ? sgn(b.net, 2) : "no KPI"]) } }] : []) }, fmt) },
      { name: "Actions_to_explain", fmt: ["csv", "xlsx"], desc: "Every action without evidence or outside a bound; the workbook adds the reversals between loops.", make: (r, fmt) => (fmt === "csv" ? TK.csv.stringify(listH, listR(r)) : TK.xlsx.write([{ name: "Actions", headers: listH, rows: listR(r) }, { name: "Loop against loop", headers: ["time_utc", "object", "parameter", "first_loop", "reversed_by", "minutes_between"], rows: r.fights.map((f) => [TK.fmtTime(f.t, { noZone: true }), f.obj, f.par, f.first, f.then, Math.round(f.gap / 60000)]) }])) },
    ],
    tech: ["Weekly review of a loop in its first months on the live network", "Evidence for the change board when two automation functions share a parameter", "Setting a hold time or a dead band: the turn count says where one is missing"],
  });
})();
