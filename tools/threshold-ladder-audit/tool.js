/* ALM-03 Threshold Ladder Audit */
(function () {
  const SEV = ["warning", "minor", "major", "critical"], SC = { warning: "var(--blue)", minor: "var(--green)", major: "var(--amber)", critical: "var(--red)" }, H = 3600000;
  /* sample: thresholds of twelve objects and ten days of quarter-hour readings; made up for this page */
  function sample() {
    const r = TK.rng(9303), T0 = Date.UTC(2026, 9, 19), th = ["object,counter,direction,severity,raise,clear"], hist = ["time,object,counter,value"];
    const L = (o, c, d, v) => v.forEach((x, i) => { if (x) th.push([o, c, d, SEV[i], x[0], x[1] ?? ""].join(",")); });
    const std = [[70, 65], [80, 75], [88, 83], [95, 90]];
    L("CORE-NODE-1", "Processor load %", "high", std); L("CORE-NODE-2", "Processor load %", "high", [[70, 65], [88, 83], [80, 75], [95, 90]]);
    L("CORE-NODE-3", "Processor load %", "high", [[70, 70], [80, 80], [88, 88], [95, 95]]); L("DB-NODE-1", "Processor load %", "high", [[70, 65], [71, 66], [72, 67], [95, 90]]);
    L("DB-NODE-2", "Processor load %", "high", [[70, 65], null, [88, 83], [95, 90]]); L("GW-1", "Bearer use %", "high", std); L("GW-2", "Bearer use %", "high", [[55, 54.8], [80, 75], [88, 83], [95, 90]]);
    L("GW-1", "Success rate %", "low", [[98, 98.6], [96, 96.6], [92, 93], [85, 87]]); L("GW-2", "Success rate %", "low", [[98, 98.4], [96, 95], [92, 93], [85, 87]]);
    L("RECT-01", "Battery voltage V", "low", [[50, 50.8], [48.5, 49.5], [47, 48], [45, 46.5]]); L("RECT-02", "Battery voltage V", "low", [[50], [48.5], [47], [45]]); L("STORE-1", "Disk use %", "high", [[80, 76], [85, 81], [90, 86], null]);
    const push = (o, c, f) => { for (let i = 0; i < 960; i++) { const h = (i / 4) % 24, day = 0.5 - 0.5 * Math.cos(((h - 3) / 24) * 2 * Math.PI); hist.push([TK.fmtTime(T0 + i * H / 4, { noZone: true }) + "Z", o, c, Math.round(f(day, i) * 100) / 100].join(",")); } };
    push("CORE-NODE-1", "Processor load %", (d) => 28 + 38 * d + r.norm(0, 2.4)); push("CORE-NODE-2", "Processor load %", (d) => 32 + 47 * d + r.norm(0, 2.6)); push("CORE-NODE-3", "Processor load %", (d) => 30 + 41 * d + r.norm(0, 2)); push("DB-NODE-1", "Processor load %", (d) => 35 + 36 * d + r.norm(0, 2.2)); push("DB-NODE-2", "Processor load %", (d) => 26 + 40 * d + r.norm(0, 2.8));
    push("GW-1", "Bearer use %", (d) => 30 + 35 * d + r.norm(0, 1.6)); push("GW-2", "Bearer use %", (d, i) => 33 + 26 * d + r.norm(0, 1.5) + i * 0.003); push("GW-1", "Success rate %", (d) => 99.4 - 0.7 * d + r.norm(0, 0.15)); push("GW-2", "Success rate %", (d, i) => 98.6 - 0.8 * d + r.norm(0, 0.3) - (i > 610 && i < 640 ? 4 : 0));
    push("RECT-01", "Battery voltage V", (d, i) => 53.6 + r.norm(0, 0.15) - (i > 300 && i < 322 ? (i - 300) * 0.24 : 0)); push("RECT-02", "Battery voltage V", (d, i) => 50.5 + r.norm(0, 0.4) - (i % 288 > 270 ? 1.5 : 0)); push("STORE-1", "Disk use %", (d, i) => 61 + i * 0.022 + r.norm(0, 0.3));
    return { ladders: [{ name: "thresholds.csv", data: th.join("\n") }], history: [{ name: "readings_10_days.csv", data: hist.join("\n") }] };
  }
  /* fires of one step over a sorted series: raised at or past the threshold, cleared at or past the clear value */
  function replay(xs, up, raise, clear) {
    let on = false, n = 0, since = 0, ms = 0, short = 0; const c = Number.isFinite(clear) ? clear : raise, at = [], strict = !Number.isFinite(clear) || clear === raise;
    for (const [t, v] of xs) { if (!on) { if (up ? v >= raise : v <= raise) { on = true; n++; since = t; at.push(t); } } else if (up ? (strict ? v < c : v <= c) : (strict ? v > c : v >= c)) { on = false; ms += t - since; if (t - since <= H) short++; } }
    if (on && xs.length) ms += xs[xs.length - 1][0] - since; return { n, ms, short, at, on };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const need = [{ what: "Thresholds", how: "One row per step: object, counter, direction (high or low), severity, raise, clear. One row per ladder with the columns warning, minor, major and critical is read as well." }, { what: "Readings", how: "One row per reading: time, object, counter, value." }];
    if (!ctx.files.ladders.length || !ctx.files.history.length) ctx.fail("The thresholds and a history of readings are both needed.", need);
    const gapMin = ctx.opts.gap / 100, hysMin = ctx.opts.hys / 100, steps = String(ctx.opts.steps).toLowerCase().split(/[,; ]+/).filter((s) => SEV.includes(s)); if (!(gapMin >= 0) || !(hysMin >= 0) || steps.length < 2) ctx.fail("The settings need two percentages and at least two severities.", [{ what: "Steps every ladder needs", how: "Names out of warning, minor, major, critical, with commas between them." }]);
    const lad = new Map(); let dup = 0;
    for (const f of ctx.files.ladders) {
      const t = await f.table(), o = t.idx([/object|node|element|scope/i]), c = t.idx([/counter|kpi|metric|measure/i]), d = t.idx([/direction|sense|side/i]), s = t.idx([/^sever/i]), rz = t.idx([/^raise|threshold|^set/i]), cl = t.idx([/^clear|^reset/i]); const wide = SEV.map((x) => [t.idx([new RegExp(`^${x}$`, "i"), new RegExp(`^${x}.*raise`, "i")]), t.idx([new RegExp(`^${x}.*clear`, "i")])]);
      if (o < 0 || c < 0 || (s < 0 ? wide.every((x) => x[0] < 0) : rz < 0)) ctx.fail(`${f.name} needs object, counter, severity and raise. It has: ${t.headers.join(", ")}.`, [need[0]]);
      t.rows.forEach((r) => { const obj = String(r[o]).trim(), cnt = String(r[c]).trim(), k = obj + "|" + cnt; if (!lad.has(k)) lad.set(k, { k, obj, cnt, dir: d < 0 ? "" : String(r[d]).toLowerCase().trim(), st: {} }); const L = lad.get(k), put = (sv, a, b) => { if (!Number.isFinite(a)) return; if (L.st[sv]) dup++; L.st[sv] = { raise: a, clear: b }; }; if (s >= 0) { const sv = String(r[s]).toLowerCase().trim(); if (SEV.includes(sv)) put(sv, TK.num(r[rz]), cl < 0 ? NaN : TK.num(r[cl])); } else SEV.forEach((sv, i) => { if (wide[i][0] >= 0) put(sv, TK.num(r[wide[i][0]]), wide[i][1] < 0 ? NaN : TK.num(r[wide[i][1]])); }); });
    }
    const ser = new Map(); let nr = 0;
    for (const f of ctx.files.history) { const t = await f.table(), a = t.idx([/time|date/i]), o = t.idx([/object|node|element/i]), c = t.idx([/counter|kpi|metric|measure/i]), v = t.idx([/^value$|reading|value/i]); if ([a, o, c, v].some((x) => x < 0)) ctx.fail(`${f.name} needs time, object, counter and value. It has: ${t.headers.join(", ")}.`, [need[1]]); t.rows.forEach((r) => { const T = TK.parseTime(r[a]), x = TK.num(r[v]); if (!Number.isFinite(T) || !Number.isFinite(x)) return; const k = String(r[o]).trim() + "|" + String(r[c]).trim(); if (!ser.has(k)) ser.set(k, []); ser.get(k).push([T, x]); nr++; }); }
    ser.forEach((x) => x.sort((p, q) => p[0] - q[0])); if (!nr) ctx.fail("The history holds no reading with a time and a number.", [need[1]]); if (!lad.size) ctx.fail("No threshold with a number was found.", [need[0]]);
    ctx.step(0, "ok", `${lad.size} ladders, ${TK.fmt(nr)} readings${dup ? `, ${dup} repeated steps (last one kept)` : ""}`);
    const L = Array.from(lad.values()); let days = 0; ser.forEach((x) => { days = Math.max(days, (x[x.length - 1][0] - x[0][0]) / 86400000); });
    L.forEach((l) => {
      const have = SEV.filter((s) => l.st[s]); l.faults = []; const add = (kind, s, x) => l.faults.push({ kind, s, x });
      if (/^(high|up|above|max|>)/.test(l.dir)) l.up = true; else if (/^(low|down|below|min|<)/.test(l.dir)) l.up = false; else { l.up = have.length > 1 ? l.st[have[have.length - 1]].raise >= l.st[have[0]].raise : true; l.guess = true; }
      const sg = l.up ? 1 : -1; steps.filter((s) => !l.st[s]).forEach((s) => add("step missing", s, `no ${s} step`));
      have.forEach((s, i) => {
        const a = l.st[s], b = i + 1 < have.length ? l.st[have[i + 1]] : null;
        if (b) { const gap = (b.raise - a.raise) * sg; if (gap <= 0) add("wrong order", s, `${s} at ${a.raise} fires ${gap === 0 ? "together with" : "after"} ${have[i + 1]} at ${b.raise}`); else if (gap < gapMin * Math.abs(a.raise) - 1e-9) add("gap too narrow", s, `${s} ${a.raise} and ${have[i + 1]} ${b.raise} are ${TK.fmt(gap, 2)} apart`); }
        const h = (a.raise - a.clear) * sg; if (!Number.isFinite(a.clear)) add("no clear value", s, `${s} has no clear value`); else if (h < 0) add("clear on the wrong side", s, `${s} is raised at ${a.raise} and cleared at ${a.clear}`); else if (h < hysMin * Math.abs(a.raise) - 1e-9) add("no hysteresis", s, `${s} clears at ${a.clear}, ${TK.fmt(h, 2)} from its raise value`);
      });
      l.objs = l.obj === "*" ? Array.from(ser.keys()).filter((k) => k.endsWith("|" + l.cnt) && !lad.has(k)) : ser.has(l.k) ? [l.k] : [];
      l.play = {}; have.forEach((s) => { const p = l.objs.map((k) => replay(ser.get(k), l.up, l.st[s].raise, l.st[s].clear)); l.play[s] = { n: TK.sum(p.map((x) => x.n)), ms: TK.sum(p.map((x) => x.ms)), short: TK.sum(p.map((x) => x.short)), at: p.flatMap((x) => x.at) }; });
      l.fires = TK.sum(have.map((s) => l.play[s].n)); l.have = have; l.xs = l.objs.length ? ser.get(l.objs[0]) : [];
    });
    L.sort((a, b) => b.faults.length - a.faults.length || b.fires - a.fires || (a.k < b.k ? -1 : 1));
    const all = L.flatMap((l) => l.faults.map((f) => Object.assign({ l }, f))), cnt = (k) => all.filter((f) => f.kind === k).length, busy = L.slice().sort((a, b) => b.fires - a.fires || (a.k < b.k ? -1 : 1))[0], unplayed = L.filter((l) => !l.objs.length).length;
    ctx.step(1, all.length ? "warn" : "ok", `${all.length} faults on ${L.filter((l) => l.faults.length).length} ladders`); ctx.step(2, unplayed ? "warn" : "ok", `${TK.fmt(TK.sum(L.map((l) => l.fires)))} alarms in ${TK.fmt(days, 1)} days of history${unplayed ? `; ${unplayed} ladders have no readings` : ""}`);
    return { L, all, cnt, busy, days, unplayed, fires: TK.sum(L.map((l) => l.fires)), short: TK.sum(L.flatMap((l) => l.have.map((s) => l.play[s].short))), bad: L.filter((l) => l.faults.length).length };
  }
  const nm = (l) => `${l.obj === "*" ? "All objects" : l.obj}, ${l.cnt}`;
  /* own picture: a rack of ladders; height is the threshold inside the range of the ladder and its readings */
  function rack(res, w) {
    const per = w < 700 ? 4 : 6, cw = w / per, h = 236, list = res.L.slice(0, w < 700 ? 12 : 18); let s = "";
    list.forEach((l, i) => {
      const x = (i % per) * cw + 10, y = Math.floor(i / per) * h, v = l.xs.map((p) => p[1]), rs = l.have.map((q) => l.st[q].raise), lo = Math.min(...rs, ...(v.length ? [TK.quantile(v, 0.02)] : [])), hi = Math.max(...rs, ...(v.length ? [TK.quantile(v, 0.98)] : [])), T = y + 52, B = y + 206, Y = (q) => B - ((B - T) * (q - lo)) / (hi - lo || 1), px = x + 18, rw = cw - 92;
      s += `<text x="${x}" y="${y + 15}" class="vl">${TK.esc(TK.viz.fit(l.obj === "*" ? "All objects" : l.obj, 13, true, cw - 16))}</text><text x="${x}" y="${y + 31}" class="vs">${TK.esc(TK.viz.fit(l.cnt, 12, false, cw - 16))}</text>`;
      if (v.length) { const a = Y(TK.quantile(v, 0.98)), b = Y(TK.quantile(v, 0.02)); s += `<rect x="${x}" y="${a.toFixed(1)}" width="9" height="${Math.max(2, b - a).toFixed(1)}" rx="3" fill="var(--teal)" opacity=".5"><title>where 96 % of the readings lie</title></rect>`; }
      s += `<path d="M${px},${T - 6}V${B + 6}M${px + rw},${T - 6}V${B + 6}" stroke="var(--muted)" stroke-width="3" stroke-linecap="round"/>`; const used = [];
      l.have.slice().sort((a, b) => l.st[b].raise - l.st[a].raise).forEach((q) => { const yy = Y(l.st[q].raise), bad = l.faults.some((f) => f.s === q && f.kind !== "step missing"); let ty = yy + 4; while (used.some((u) => Math.abs(u - ty) < 13)) ty += 13; used.push(ty); s += `<line x1="${px}" x2="${px + rw}" y1="${yy.toFixed(1)}" y2="${yy.toFixed(1)}" stroke="${SC[q]}" stroke-width="5"${bad ? ' stroke-dasharray="7 4"' : ""}/><text x="${px + rw + 7}" y="${ty.toFixed(1)}" class="vs" fill="${SC[q]}">${q[0].toUpperCase()}${q[1]} ${l.st[q].raise}</text>`; });
      s += `<text x="${x}" y="${y + 224}" class="vs" fill="${l.faults.length ? "var(--red)" : "var(--green)"}">${l.faults.length ? `${l.faults.length} fault${l.faults.length > 1 ? "s" : ""}` : "in order"}, ${TK.fmt(l.fires)} alarms</text>`;
    });
    const y = Math.ceil(list.length / per) * h + 4; let x = 10; SEV.forEach((q) => { s += `<rect x="${x}" y="${y}" width="16" height="5" fill="${SC[q]}"/><text x="${x + 21}" y="${y + 7}" class="vs">${q}</text>`; x += 86; }); s += `<text x="10" y="${y + 26}" class="vs">Broken rung: that step has a fault. Bar at the left: where 96 % of the readings lie.${res.L.length > list.length ? ` ${res.L.length - list.length} more ladders are in the export.` : ""}</text>`;
    return TK.viz.svg(w, y + 34, s);
  }
  /* one ladder over its readings, with its fires; pull moves every clear value further away */
  function trace(l, pull, w) {
    const xs = l.xs, h = 300, L = 46, R = 96; if (!xs.length) return TK.viz.svg(w, 40, `<text x="0" y="22" class="vs">No readings for this object and counter in the history file.</text>`);
    const t0 = xs[0][0], t1 = xs[xs.length - 1][0], rs = l.have.map((q) => l.st[q].raise), vals = xs.map((p) => p[1]), nk = TK.viz.nice(Math.min(...rs, ...vals), Math.max(...rs, ...vals), 5), X = (t) => L + ((w - L - R) * (t - t0)) / (t1 - t0 || 1), Y = (v) => 240 - (222 * (v - nk.lo)) / (nk.hi - nk.lo), k = Math.max(1, Math.floor(xs.length / 1500)); let s = "";
    nk.ticks.forEach((t) => { s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 6}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)}</text>`; });
    s += `<polyline points="${xs.filter((p, i) => i % k === 0).map((p) => X(p[0]).toFixed(1) + "," + Y(p[1]).toFixed(1)).join(" ")}" fill="none" stroke="var(--muted)" stroke-width="1.4"/>`; const used = [];
    l.have.slice().sort((a, b) => l.st[b].raise - l.st[a].raise).forEach((q) => { const a = l.st[q], c = Number.isFinite(a.clear) ? a.clear : a.raise, cl = c - (l.up ? 1 : -1) * (pull / 100) * Math.abs(a.raise), p = l.objs.length === 1 ? replay(xs, l.up, a.raise, pull ? cl : a.clear) : l.play[q]; let ty = Y(a.raise) + 4; while (used.some((u) => Math.abs(u - ty) < 14)) ty += 14; used.push(ty); s += `<line x1="${L}" x2="${w - R}" y1="${Y(a.raise)}" y2="${Y(a.raise)}" stroke="${SC[q]}" stroke-width="2"/><text x="${w - R + 6}" y="${ty}" class="vl" fill="${SC[q]}">${q} ${p.n}</text>`; p.at.slice(0, 600).forEach((t) => { s += `<rect x="${(X(t) - 1).toFixed(1)}" y="${252 + SEV.indexOf(q) * 7}" width="2" height="6" fill="${SC[q]}"/>`; }); });
    s += `<text x="${L}" y="${h - 4}" class="vs">${TK.fmtTime(t0, { dateOnly: true })}</text><text x="${w - R}" y="${h - 4}" text-anchor="end" class="vs">${TK.fmtTime(t1, { dateOnly: true })}</text>`; return TK.viz.svg(w, h, s);
  }
  const W = () => (typeof innerWidth !== "undefined" && innerWidth < 640 ? 600 : 940), TONE = { "wrong order": "red", "clear on the wrong side": "red", "step missing": "purple", "gap too narrow": "amber", "no hysteresis": "amber", "no clear value": "amber" };
  TK.tool({
    code: "ALM-03", name: "Threshold Ladder Audit", cat: "Alarms and faults",
    value: "Checks the warning, minor, major and critical thresholds of each counter for wrong order, missing steps and clear values too close to raise, then counts how often each would have fired.",
    who: "For performance and alarm engineers who own the threshold settings.",
    intro: "Load the threshold list and some days of readings. Every ladder is checked rung by rung, and the readings are played through it to show the alarms it would have made.",
    inputs: [
      { id: "ladders", name: "Thresholds", get: "threshold export of the performance or alarm system", fmt: "CSV or Excel: object, counter, direction (high or low), severity, raise, clear. Use * as the object for a default ladder", accept: ".csv,.xlsx,.txt" },
      { id: "history", name: "Readings", get: "performance system, a week or more", fmt: "CSV or Excel: time, object, counter, value", accept: ".csv,.xlsx,.txt" },
      { id: "steps", name: "Steps every ladder needs", get: "your alarm rules", fmt: "The severities you expect on each counter.", field: { value: "warning, minor, major, critical", type: "text", sample: true } },
      { id: "gap", name: "Least gap between two steps", get: "your alarm rules", fmt: "As a share of the lower step's value.", field: { value: 2, sample: true, unit: "%", min: 0, step: "any" } },
      { id: "hys", name: "Least gap from raise to clear", get: "your alarm rules", fmt: "As a share of the raise value.", field: { value: 0.5, sample: true, unit: "%", min: 0, step: "any" } },
    ],
    steps: ["Read thresholds and readings", "Check every rung", "Play the readings through"],
    miss: "A ladder without readings is still checked, and shown as not replayed. Without a direction column the direction is taken from the order of the steps, and the export says so.",
    limits: ["Readings are compared as they come. A rule in your system that waits for several bad periods in a row would make fewer alarms.", "It judges the shape of a ladder. Whether 80 is the right number for a counter stays an engineering decision.", "Gaps in percent mean little for counters that sit near zero. Set both percentages to 0 for those and read the replay."],
    sources: [["ITU-T X.733", "https://www.itu.int/rec/T-REC-X.733", "severity names, and threshold information with separate up and down levels"], "The least gaps are your own settings: no public standard fixes them for telecom counters."],
    sample, run,
    facts: (r) => ({ ladders: r.L.length, faulty: r.bad, wrong_order: r.cnt("wrong order"), narrow: r.cnt("gap too narrow"), missing: r.cnt("step missing"), no_hysteresis: r.cnt("no hysteresis") + r.cnt("no clear value"), wrong_side: r.cnt("clear on the wrong side"), fires: r.fires, short: r.short, busiest: r.busy.k, busiest_fires: r.busy.fires }),
    verdict: (r) => `${r.bad ? `<b>${r.bad} of ${r.L.length} ladders</b> ${r.bad === 1 ? "has" : "have"} a fault; ${r.cnt("wrong order") ? `${r.cnt("wrong order")} step${r.cnt("wrong order") === 1 ? " is" : "s are"} out of order` : "the order is right on all of them"}.` : `All ${r.L.length} ladders are in order.`} Over ${TK.fmt(r.days, 0)} days they would have made <b>${TK.fmt(r.fires)} alarms</b>${r.fires ? `, ${TK.fmt(r.busy.fires)} of them from ${nm(r.busy)}` : ""}.`,
    render(res, el) {
      const c = res.cnt; el.append(TK.ui.tiles([{ k: "Ladders with a fault", v: String(res.bad), d: `of ${res.L.length}`, state: res.bad ? "bad" : "good" }, { k: "Steps out of order", v: String(c("wrong order")), d: "a worse step fires first", state: c("wrong order") ? "bad" : "good" }, { k: "Raise and clear too close", v: String(c("no hysteresis") + c("no clear value")), d: "steps that can flap", state: c("no hysteresis") + c("no clear value") ? "warn" : "good" }, { k: "Alarms in the replay", v: TK.fmt(res.fires), d: `${TK.fmt(res.fires / Math.max(res.days, 1), 0)} a day, ${TK.pct(res.fires ? res.short / res.fires : 0, 0)} over within the hour`, state: "info" }]));
      const p = rack(res, W()); el.append(TK.ui.card("The ladder rack", p, { svg: p, png: "threshold_ladders", src: "most faults first" }));
      const box = TK.h("div.vizbox"), say = TK.h("p.note"), sel = TK.h("select", { "aria-label": "Ladder to look at", onchange: () => draw() }, res.L.map((l, i) => TK.h("option", { value: i }, nm(l)))), sl = TK.h("input", { type: "range", min: 0, max: 10, step: 0.5, value: 0, "aria-label": "Extra room before clear", style: { minHeight: "44px", flex: "1 1 200px" }, oninput: () => draw() });
      sel.value = String(res.L.indexOf(res.busy)); const draw = () => { const l = res.L[Number(sel.value)], k = Number(sl.value); box.innerHTML = trace(l, k, W()); const n = l.objs.length === 1 ? TK.sum(l.have.map((q) => replay(l.xs, l.up, l.st[q].raise, k ? (Number.isFinite(l.st[q].clear) ? l.st[q].clear : l.st[q].raise) - (l.up ? 1 : -1) * (k / 100) * Math.abs(l.st[q].raise) : l.st[q].clear).n)) : l.fires; say.textContent = `Clear values moved ${k} % further away: ${TK.fmt(n)} alarms instead of ${TK.fmt(l.fires)}. The number after each severity is how often it fired.`; }; draw();
      el.append(TK.ui.card("One ladder over its readings", TK.h("div", TK.h("div", { style: { display: "flex", gap: "12px", flexWrap: "wrap", alignItems: "center" } }, sel, TK.h("label", { style: { flex: "1 1 240px", display: "flex", gap: "8px", alignItems: "center" } }, TK.h("span.note", "Extra room before clear"), sl)), box, say)));
      el.append(TK.ui.card("Faults", res.all.length ? TK.ui.table(["Object", "Counter", "Fault", "What is set"], res.all.map((f) => [f.l.obj, f.l.cnt, TK.ui.pill(f.kind, TONE[f.kind]), f.x]), { max: 30 }) : TK.ui.findings([{ t: "No fault found", x: "Every ladder has its steps, in order, with room between raise and clear.", tone: "green" }])));
      el.append(TK.ui.card("How often each step would fire", TK.ui.table(["Ladder", "Warning", "Minor", "Major", "Critical", "Hours in alarm", "Over within the hour"], res.L.map((l) => [nm(l)].concat(SEV.map((s) => (l.play[s] ? l.play[s].n : "not set")), [Math.round(TK.sum(l.have.map((s) => l.play[s].ms)) / H), TK.sum(l.have.map((s) => l.play[s].short))])), { max: 30 })));
    },
    deliver: [
      { name: "Ladder_faults", fmt: ["xlsx", "csv"], desc: "Every fault with object, counter and step, and a second sheet with the replay counts.", make: (res, fmt) => { const h = ["object", "counter", "step", "fault", "detail"], r = res.all.map((f) => [f.l.obj, f.l.cnt, f.s, f.kind, f.x]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Faults", headers: h, rows: r }, { name: "Replay", headers: ["object", "counter", "direction", "direction_from", "step", "raise", "clear", "fires", "hours_in_alarm", "over_within_an_hour"], rows: res.L.flatMap((l) => l.have.map((s) => [l.obj, l.cnt, l.up ? "high" : "low", l.guess ? "order of steps" : "file", s, l.st[s].raise, Number.isFinite(l.st[s].clear) ? l.st[s].clear : "", l.play[s].n, l.play[s].ms / H, l.play[s].short])) }]); } },
      { name: "Threshold_review", fmt: ["pdf", "docx"], desc: "The rack picture, the faults and the busiest ladder, for the meeting where settings are agreed.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Threshold ladder review", subtitle: `${res.bad} of ${res.L.length} ladders need a change`, meta: TK.reportMeta(ctx), blocks: [{ h: "The ladders" }, { svg: rack(res, 940), caption: "Rungs are thresholds; a broken rung has a fault" }, { h: `Busiest: ${nm(res.busy)}` }, { svg: trace(res.busy, 0, 940), caption: "Readings, thresholds and fires" }, { h: "Faults" }, { table: { headers: ["Object", "Counter", "Fault", "What is set"], rows: res.all.slice(0, 60).map((f) => [f.l.obj, f.l.cnt, f.kind, f.x]) } }] }, fmt) },
    ],
    money: { terms: [{ id: "n", label: "Alarms over within the hour", auto: (r) => r.short }, { id: "m", label: "Minutes to look at one", ph: "e.g. 3" }, { id: "k", label: "Periods like this in a year", ph: "e.g. 36" }, { id: "p", label: "Cost of one engineer hour", unit: "RWF", ph: "e.g. 9000" }], ops: ["×", "×", "×"], expr: "n*m*k*p/60", result: "Time on short alarms in a year", unit: "RWF" },
    tech: ["Before a threshold change goes live: see the alarm count it would have made last week", "After a software upgrade that reset thresholds to defaults", "When one counter fills the alarm list: move the slider and read how much hysteresis calms it"],
    seo: "Audit warning, minor, major and critical thresholds for order, gaps and hysteresis, and replay your readings to count the alarms.",
  });
})();
