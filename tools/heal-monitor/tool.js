/* PT-03 Heal Monitor */
(function () {
  const MIN = 60000, H = 3600000, D = 24 * H;
  /* sample: three weeks of automatic recovery on made-up nodes; each fault returns at its own pace */
  function sample() {
    const r = TK.rng(5303), log = [], f = (t) => TK.fmtTime(t, { noZone: true }), t0 = Date.UTC(2026, 9, 12), end = t0 + 21 * D, al = [];
    const P = [["Cell without traffic", "Restart cell", 0.93, 260, 7, "S", 30], ["Clock out of sync", "Switch clock source", 0.96, 320, 4, "S", 22], ["Registration lost", "Register again", 0.9, 200, 3, "GW-", 6], ["Process memory high", "Restart process", 0.98, 340, 5, "APP-", 8]];
    const go = (obj, p, gap) => {
      let t = t0 + r() * Math.min(gap * 2, 240) * H;
      while (t < end) {
        let a = t + (1 + r() * 3) * MIN, done = NaN, tries = 0;
        while (!Number.isFinite(done) && tries < 3) { tries++; const ok = r() < p[2], fin = a + (p[4] * (0.6 + r() * 0.9)) * MIN; log.push([a, obj, p[0], p[1], ok ? "success" : "failed", t, ok ? fin : NaN]); if (ok) done = fin; else a = fin + 5 * MIN; }
        if (!Number.isFinite(done)) { done = a + (2 + r() * 4) * H; }                                     // people took over
        t = done + -Math.log(1 - r()) * gap * H + 20 * MIN;
      }
    };
    P.forEach((p) => TK.range(p[6]).forEach((i) => go(p[5] + (p[5] === "S" ? 301 + i + (p[1] === "Restart cell" ? 0 : 5) : String(i + 1).padStart(2, "0")), p, p[3])));
    [["APP-09", 9], ["APP-10", 11], ["APP-11", 14]].forEach(([o, g]) => go(o, P[3], g));                     // a memory leak: the restart only buys hours
    go("S318", ["Link errors", "Reset port", 0.95, 5, 3], 5); go("S327", ["Link errors", "Reset port", 0.95, 5, 3], 60);
    log.sort((a, b) => a[0] - b[0]);
    for (let k = 0; k < 9; k++) al.push([f(t0 + (2 + k * 2.1) * D + r() * 9 * H), "S3" + String(1 + r.int(0, 29)).padStart(2, "0"), "Link errors"].join(","));
    return { log: [{ name: "auto_recovery_log.csv", data: ["action_time,node,fault,action,result,fault_raised,healed_at"].concat(log.filter((x) => x[0] < end).map((x) => [f(x[0]), x[1], x[2], x[3], x[4], f(x[5]), Number.isFinite(x[6]) ? f(x[6]) : ""].join(","))).join("\n") }], alarms: [{ name: "alarms_without_action.csv", data: ["raised_time,node,fault"].concat(al).join("\n") }] };
  }
  const PATS = { obj: [/^(node|site|object|ne|cell|element)/i, /node|object|site/i], fault: [/fault|alarm|trigger|problem|symptom/i] };
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!ctx.files.log.length) ctx.fail("The log of automatic recovery actions is needed.", [{ what: "Recovery log", how: "One row per action: action time, node, fault, action, result, time the fault was raised, time it was healed." }]);
    const acts = [], raises = []; let bad = 0;
    for (const f of ctx.files.log) {
      const t = await f.table(), raised = t.idx([/rais|detect|fault.*time/i]), healed = t.idx([/heal|clear|recovered|end/i]), i = { t: t.idx([/^action.*time|^(time|timestamp|date|start)/i, /time/i]), o: t.idx(PATS.obj), f: t.idx([/^(fault|alarm|trigger|problem)(_?name)?$/i].concat(PATS.fault), { not: [raised, healed] }), a: t.idx([/^(action|recovery|step|command|script)(_?(name|type))?$/i]), r: t.idx([/result|status|outcome|success/i]) };
      const miss = [["action_time", i.t], ["node", i.o], ["fault", i.f], ["action", i.a], ["result", i.r], ["healed_at", healed]].filter((x) => x[1] < 0).map((x) => x[0]);
      if (miss.length) ctx.fail(`${f.name} lacks: ${miss.join(", ")}.`, [{ what: "Columns", how: "action_time, node, fault, action, result, fault_raised, healed_at. Found: " + t.headers.join(", ") }]);
      t.rows.forEach((x) => {
        const at = TK.parseTime(x[i.t]), ok = /^(ok|succ|yes|true|1|done|heal|pass|clear)/i.test(String(x[i.r]).trim()), h = TK.parseTime(x[healed]), rs = raised < 0 ? NaN : TK.parseTime(x[raised]);
        if (!Number.isFinite(at) || (ok && !Number.isFinite(h))) { bad++; return; }
        const e = { t: at, obj: String(x[i.o]).trim(), fault: String(x[i.f]).trim(), act: String(x[i.a]).trim(), ok, h, r: Number.isFinite(rs) ? rs : at }; e.k = e.obj + "\u0001" + e.fault; acts.push(e); raises.push([e.k, e.r]);
      });
    }
    if (!acts.length) ctx.fail("No action with a readable time was found.", [{ what: "Times", how: "Write them like 2026-10-12 04:15; a success needs its healed_at time." }]);
    const own = raises.length;
    for (const f of ctx.files.alarms) {
      const t = await f.table(), a = t.idx([/rais|time|date|start/i]), ob = t.idx(PATS.obj), fa = t.idx([/^(fault|alarm|problem)(_?name)?$/i].concat(PATS.fault), { not: [a] });
      if (a < 0 || ob < 0 || fa < 0) ctx.fail(`${f.name} lacks a time, node or fault column.`, [{ what: "Columns", how: "raised_time, node, fault" }]);
      t.rows.forEach((x) => { const tt = TK.parseTime(x[a]); if (Number.isFinite(tt)) raises.push([String(x[ob]).trim() + "\u0001" + String(x[fa]).trim(), tt]); });
    }
    ctx.step(0, bad ? "warn" : "ok", `${acts.length} actions read${bad ? `, ${bad} without usable times left out` : ""}; ${raises.length - own} further alarms`);
    const end = raises.reduce((m, x) => Math.max(m, x[1]), acts.reduce((m, e) => Math.max(m, e.t, e.h || 0), 0)), next = new Map();
    raises.forEach(([k, t]) => { if (!next.has(k)) next.set(k, []); next.get(k).push(t); }); next.forEach((v) => v.sort((a, b) => a - b));
    const win = o.win * H;
    acts.forEach((e) => {   // what became of each action
      if (!e.ok) { e.s = "failed"; return; }
      const v = next.get(e.k); let lo = 0, hi = v.length; while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] > e.h) hi = m; else lo = m + 1; }
      e.back = lo < v.length ? v[lo] : NaN; e.s = e.back - e.h <= win ? "relapsed" : e.h + win > end ? "recent" : "held";
    });
    const n = (xs, s) => xs.filter((e) => e.s === s).length;
    const stat = (xs) => { const q = { n: xs.length, failed: n(xs, "failed"), relapsed: n(xs, "relapsed"), held: n(xs, "held"), recent: n(xs, "recent") }; q.judged = q.held + q.relapsed; q.back = q.judged ? q.relapsed / q.judged : NaN; q.said = (q.n - q.failed) / q.n; q.real = q.n - q.recent ? q.held / (q.n - q.recent) : NaN; const heal = xs.filter((e) => e.ok).map((e) => (e.h - e.r) / MIN); q.med = TK.median(heal); q.p95 = TK.quantile(heal, 0.95); q.gap = TK.median(xs.filter((e) => e.s === "relapsed").map((e) => (e.back - e.h) / H)); return q; };
    const all = stat(acts); ctx.step(1, all.relapsed ? "warn" : "ok", `${all.relapsed} of ${all.judged} judged successes came back within ${TK.fmt(o.win)} hours`);
    const pairs = Array.from(TK.groupBy(acts, (e) => e.act + "\u0001" + e.fault).values()).map((xs) => Object.assign(stat(xs), { act: xs[0].act, fault: xs[0].fault })).sort((a, b) => b.relapsed - a.relapsed || b.n - a.n);
    pairs.forEach((p) => { p.hides = p.judged >= 5 && p.back * 100 >= o.hide; });
    const lines = Array.from(TK.groupBy(acts, (e) => e.k).values()).map((xs) => {
      xs = TK.sortBy(xs, (e) => e.t); let top = 0, j = 0; xs.forEach((e, i) => { while (e.t - xs[j].t > D) j++; top = Math.max(top, i - j + 1); });
      return Object.assign(stat(xs), { obj: xs[0].obj, fault: xs[0].fault, act: xs[0].act, xs, top, flap: top >= o.flap });
    }).sort((a, b) => b.relapsed - a.relapsed || b.n - a.n || (a.obj < b.obj ? -1 : 1));
    const flap = lines.filter((l) => l.flap), hides = pairs.filter((p) => p.hides), saveable = TK.sum(lines.filter((l) => l.relapsed >= 3).map((l) => l.relapsed));
    ctx.step(2, flap.length ? "bad" : "ok", `${flap.length} flapping: ${TK.fmt(o.flap)} or more actions in a day`); ctx.step(3, hides.length ? "bad" : "ok", `${hides.length} of ${pairs.length} actions look like they hide a fault`);
    return { all, pairs, lines, flap, hides, saveable, from: acts.reduce((m, e) => Math.min(m, e.t), Infinity), end, win: o.win, flapN: o.flap, hideP: o.hide, off: TK.time.defaultOffset * MIN };
  }
  const COL = { held: "var(--green)", relapsed: "var(--red)", failed: "var(--ink)", recent: "var(--muted)" };
  /* own picture: each returning fault on its own line, an arc from "healed" to the moment it came back */
  function arcs(res) {
    const ls = res.lines.filter((l) => l.relapsed).slice(0, 8), w = 960, L = 190, rh = 62, T = 40, h = T + ls.length * rh + 34, X = (t) => L + ((w - L - 14) * (t - res.from)) / (res.end - res.from || 1); let g = "";
    const days = (res.end - res.from) / D, st = Math.max(1, Math.ceil(days / 9)); for (let d = Math.ceil((res.from + res.off) / D) * D - res.off; d <= res.end; d += st * D) g += `<line x1="${X(d).toFixed(1)}" x2="${X(d).toFixed(1)}" y1="24" y2="${h - 34}" stroke="var(--line)"/><text x="${X(d).toFixed(1)}" y="16" text-anchor="middle" class="vs">${TK.fmtTime(d + res.off, { dateOnly: true }).slice(5)}</text>`;
    ls.forEach((l, j) => {
      const y = T + j * rh + 40; g += `<text x="0" y="${y - 12}" class="vl">${TK.esc(TK.viz.fit(l.obj, 13, true, L - 20))}</text><text x="0" y="${y + 4}" class="vs">${TK.esc(TK.viz.fit(l.fault, 12, false, L - 20))}</text><line x1="${L}" x2="${w - 14}" y1="${y}" y2="${y}" stroke="var(--line)" stroke-width="2"/>`;
      l.xs.forEach((e) => { if (e.s === "relapsed") { const a = X(e.h), b = X(e.back), r = Math.min(30, 9 + (b - a) * 0.35); g += `<path d="M${a.toFixed(1)},${y} C${a.toFixed(1)},${(y - r * 1.33).toFixed(1)} ${b.toFixed(1)},${(y - r * 1.33).toFixed(1)} ${b.toFixed(1)},${y}" fill="var(--red)" fill-opacity=".1" stroke="var(--red)" stroke-width="1.8"/>`; } });
      l.xs.forEach((e) => { const x = X(e.ok ? e.h : e.t).toFixed(1), tip = `<title>${TK.esc(`${l.obj}, ${e.act}, ${TK.fmtTime(e.t + res.off, { noZone: true })}: ${e.s === "recent" ? "too recent to judge" : e.s}`)}</title>`; g += e.s === "failed" ? `<path d="M${x - 4},${y - 4} l8,8 m0,-8 l-8,8" stroke="${COL.failed}" stroke-width="2.2">${tip}</path>` : `<circle cx="${x}" cy="${y}" r="4.6" fill="${e.s === "recent" ? "var(--surface)" : COL[e.s]}" stroke="${COL[e.s]}" stroke-width="2">${tip}</circle>`; });
    });
    [["relapsed", "came back in your window"], ["held", "held"], ["failed", "action failed (cross)"], ["recent", "too recent to judge"]].forEach(([k, t], i) => { const x = L + i * 190; g += k === "failed" ? `<path d="M${x - 4},${h - 14} l8,8 m0,-8 l-8,8" stroke="${COL.failed}" stroke-width="2.2"/>` : `<circle cx="${x}" cy="${h - 10}" r="4.6" fill="${k === "recent" ? "var(--surface)" : COL[k]}" stroke="${COL[k]}" stroke-width="2"/>`; g += `<text x="${x + 11}" y="${h - 6}" class="vs">${t}</text>`; });
    return TK.viz.svg(w, h, g);
  }
  /* what the log says against what held, per action */
  function strips(res) {
    const ps = res.pairs.slice(0, 10), w = 960, L = 300, bw = 430, rh = 46, mx = Math.max(...ps.map((p) => p.n)); let g = `<text x="${L + bw + 24}" y="14" class="vs">log says healed</text><text x="${w - 4}" y="14" text-anchor="end" class="vs">held</text>`;
    ps.forEach((p, j) => { const y = 24 + j * rh; let x = L; g += `<text x="0" y="${y + 14}" class="vl">${TK.esc(TK.viz.fit(p.act, 13, true, L - 16))}</text><text x="0" y="${y + 30}" class="vs">${TK.esc(TK.viz.fit("for " + p.fault.toLowerCase(), 12, false, L - 16))}</text>`; ["held", "relapsed", "failed", "recent"].forEach((k) => { const q = (bw * p[k]) / mx; if (!q) return; g += `<rect x="${x.toFixed(1)}" y="${y + 4}" width="${Math.max(1.5, q - 1.5).toFixed(1)}" height="24" rx="3" fill="${COL[k]}"${k === "recent" ? ' opacity=".45"' : ""}/>`; if (q > 30) g += `<text x="${(x + q / 2).toFixed(1)}" y="${y + 21}" text-anchor="middle" class="vb">${p[k]}</text>`; x += q; }); g += `<text x="${L + bw + 24}" y="${y + 22}" class="vv">${TK.pct(p.said, 0)}</text><text x="${w - 4}" y="${y + 22}" text-anchor="end" class="vv"${p.hides ? ' fill="var(--red)"' : ""}>${TK.pct(p.real, 0)}</text>`; });
    const y = 30 + ps.length * rh; [["held", "held"], ["relapsed", "came back"], ["failed", "failed"], ["recent", "too recent"]].forEach(([k, t], i) => { g += `<rect x="${L + i * 110}" y="${y}" width="12" height="12" rx="2" fill="${COL[k]}"${k === "recent" ? ' opacity=".45"' : ""}/><text x="${L + 18 + i * 110}" y="${y + 11}" class="vs">${t}</text>`; });
    return TK.viz.svg(w, y + 18, g);
  }
  const m1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : ""), hrs = (v) => (Number.isFinite(v) ? `${TK.fmt(v, v < 10 ? 1 : 0)} hours` : "");
  const row = (l) => [l.obj, l.fault, l.act, l.n, l.failed, l.relapsed, l.held, l.recent, l.top, m1(l.med), m1(l.gap)];
  TK.tool({
    code: "PT-03", name: "Heal Monitor", cat: "Daily patrol",
    value: "Reads the log of your automatic recovery actions and separates the ones that cured the fault from the ones that only pushed it away for a few hours.",
    who: "For NOC and automation teams who own restart scripts, self-healing rules and their success figures.",
    intro: "Load the recovery log. Every success is followed forward in time: if the same fault returns on the same node within your window, it no longer counts as healed.",
    inputs: [
      { id: "log", name: "Recovery log", get: "automation platform, script log or element manager", fmt: "CSV or Excel: action time, node, fault, action, result, time the fault was raised, time it was healed", accept: ".csv,.xlsx,.txt" },
      { id: "alarms", name: "Alarm list", get: "fault management export", fmt: "Raised time, node, fault. Catches returns that no automatic action answered.", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "win", name: "Relapse window", get: "", fmt: "A fault that returns within this time was not healed.", field: { value: 24, min: 0.5, step: "any", unit: "h", sample: true } },
      { id: "flap", name: "Flapping: actions in 24 hours", get: "", fmt: "On one node for one fault.", field: { value: 4, min: 2, step: 1, sample: true } },
      { id: "hide", name: "Hides a fault above", get: "", fmt: "Share of successes that came back, from five judged successes.", field: { value: 40, min: 1, max: 100, step: 1, unit: "%", sample: true } },
    ],
    steps: ["Read the log", "Follow each success", "Look for flapping", "Judge each action"],
    miss: "A success without a healed_at time is left out and counted. Successes whose window runs past the end of the log are marked too recent and never counted as held.",
    limits: ["It matches a return by node and fault name: a fault that comes back under another name is not seen.", "A high return rate says that the action does not cure the cause. It does not say what the cause is.", "Faults cleared by people are only seen if the alarm list is loaded."],
    seo: "Check whether automatic recovery really heals: success against relapse within your window, flapping nodes, time to heal, and actions that hide a fault.",
    sample, run,
    facts: (r) => ({ actions: r.all.n, said_pct: r.all.said * 100, held_pct: r.all.real * 100, relapsed: r.all.relapsed, too_recent: r.all.recent, median_heal_min: r.all.med, p95_heal_min: r.all.p95, flapping: r.flap.map((l) => l.obj + "/" + l.fault).sort().join("; "), hiding: r.hides.map((p) => p.act + "/" + p.fault).sort().join("; "), most_returns: r.lines[0].relapsed }),
    verdict: (r) => `The log reports <b>${TK.pct(r.all.said, 0)}</b> success; <b>${TK.pct(r.all.real, 0)}</b> held for ${TK.fmt(r.win)} hours. ${r.hides.length ? `<b>${r.hides[0].act}</b> hides more than it heals for "${r.hides[0].fault.toLowerCase()}": ${r.hides[0].relapsed} of ${r.hides[0].judged} successes came back${Number.isFinite(r.hides[0].gap) ? `, half of them within ${hrs(r.hides[0].gap)}` : ""}.` : "No action passes your bar for hiding a fault."} ${r.flap.length ? `${r.flap.length} node${r.flap.length === 1 ? " is" : "s are"} flapping.` : "Nothing is flapping."}`,
    render(res, el) {
      const a = res.all; el.append(TK.ui.tiles([{ k: "Success in the log", v: TK.pct(a.said, 0), d: `${a.n - a.failed} of ${a.n} actions`, state: "info" }, { k: `Held for ${TK.fmt(res.win)} hours`, v: TK.pct(a.real, 0), d: `${a.relapsed} came back, ${a.recent} too recent to judge`, state: a.real < a.said - 0.1 ? "bad" : "good" }, { k: "Time to heal", v: `${TK.fmt(a.med, 1)} min`, d: `median; 95 % within ${TK.fmt(a.p95, 0)} min`, state: "info" }, { k: "Flapping", v: String(res.flap.length), d: `${TK.fmt(res.flapN)} or more actions in 24 hours`, state: res.flap.length ? "bad" : "good" }]));
      if (res.lines[0].relapsed) { const s = arcs(res); el.append(TK.ui.card("Faults that keep coming back", s, { svg: s, png: "returning_faults", src: "each arc runs from healed to the next time the fault was raised" })); }
      const t = strips(res); el.append(TK.ui.card("What the log says and what held, by action", t, { svg: t, png: "said_and_held" }));
      if (res.hides.length || res.flap.length) el.append(TK.ui.card("Take to an engineer", TK.ui.findings(res.hides.map((p) => ({ tone: "red", t: `${p.act} for ${p.fault.toLowerCase()}`, x: `${p.relapsed} of ${p.judged} judged successes came back, typically after ${hrs(p.gap)}. Nodes with most returns: ${res.lines.filter((l) => l.act === p.act && l.fault === p.fault && l.relapsed).slice(0, 4).map((l) => `${l.obj} (${l.relapsed})`).join(", ")}.` })).concat(res.flap.length ? [{ tone: "amber", t: `${res.flap.length} node${res.flap.length === 1 ? " is" : "s are"} flapping`, x: `Most actions within any 24 hours: ${res.flap.slice(0, 8).map((l) => `${l.obj} ${l.top} (${l.fault.toLowerCase()})`).join(", ")}${res.flap.length > 8 ? " and more in the table" : ""}.` }] : [])), { note: "Open a fault for the cause and keep the action as first aid. A limit on attempts makes sure that a person sees a flapping node." }));
      el.append(TK.ui.card("By node and fault", TK.ui.table(["Node", "Fault", "Action", "Actions", "Failed", "Came back", "Held", "Too recent", "Most in 24 h", "Median heal, min", "Median hours to return"], res.lines.map(row), { max: 15, dec: 1 })));
    },
    deliver: [
      { name: "Heal_check", fmt: ["xlsx", "csv"], desc: "Every node and fault with actions, returns, flapping and heal times; the workbook adds one sheet per action.", make: (res, fmt) => { const h = ["node", "fault", "action", "actions", "failed", "came_back", "held", "too_recent", "most_in_24h", "median_heal_min", "median_hours_to_return"]; return fmt === "csv" ? TK.csv.stringify(h, res.lines.map(row)) : TK.xlsx.write([{ name: "Nodes", headers: h, rows: res.lines.map(row) }, { name: "Actions", headers: ["action", "fault", "actions", "failed", "came_back", "held", "too_recent", "log_success_pct", "held_pct", "hides_a_fault"], rows: res.pairs.map((p) => [p.act, p.fault, p.n, p.failed, p.relapsed, p.held, p.recent, m1(p.said * 100), m1(p.real * 100), p.hides ? "yes" : ""]) }]); } },
      { name: "Healing_review", fmt: ["pdf", "docx"], desc: "The review for the automation owner: both pictures, the actions to rethink and the flapping nodes.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Healing review", subtitle: `${TK.pct(res.all.said, 0)} reported, ${TK.pct(res.all.real, 0)} held for ${TK.fmt(res.win)} hours`, meta: TK.reportMeta(ctx), blocks: (res.lines[0].relapsed ? [{ h: "Faults that keep coming back" }, { svg: arcs(res), caption: "From healed to raised again" }] : []).concat([{ h: "By action" }, { svg: strips(res), caption: "Counts per action; percentages: log success and held" }, { h: "By node" }, { table: { headers: ["Node", "Fault", "Action", "Actions", "Came back", "Held", "Most in 24 h"], rows: res.lines.slice(0, 30).map((l) => [l.obj, l.fault, l.act, l.n, l.relapsed, l.held, l.top]) } }]) }, fmt) },
    ],
    money: { terms: [{ id: "a", label: "Returns on nodes with three or more", auto: (r) => r.saveable }, { id: "b", label: "Minutes of poor service per return", ph: "e.g. 10" }, { id: "c", label: "Value of one minute", unit: "your currency", ph: "your figure" }], ops: ["×", "×"], expr: "a*b*c", result: "Cost of faults that were only postponed" },
    tech: ["Before a self-healing rule is given to more nodes", "Finding a memory leak behind a tidy record of nightly restarts", "Correcting the success rate in an automation report"],
  });
})();
