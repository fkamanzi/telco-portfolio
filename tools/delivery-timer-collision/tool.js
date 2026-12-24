/* SMS-01 Delivery Timer Collision */
(function () {
  const PATHS = [
    ["2G and 3G by the MSC", [["SMSC", "delivery timer", 45, 0, "answer from the MSC"], ["MSC", "TR1N", 40, 6, "RP-ACK from the phone"], ["Phone", "TR2M", 15, 8, "its own message store"]], [5, 300, 1800], 3.1],
    ["4G by the MME", [["SMSC", "SGd answer timer", 30, 0, "answer from the MME"], ["MME", "TR1N", 42, 4, "RP-ACK from the phone"], ["Phone", "TR2M", 15, 5, "its own message store"]], [10, 300, 1800], 2.6],
    ["SMS over IMS", [["SMSC", "delivery timer", 60, 0, "answer from the IP-SM-GW"], ["IP-SM-GW", "RP answer timer", 38, 1, "RP-ACK in a SIP MESSAGE"], ["Phone", "TR2M", 15, 3, "its own message store"]], [30, 300, 1800], 1.4],
    ["5G by the SMSF", [["SMSC", "delivery timer", 60, 0, "answer from the SMSF"], ["SMSF", "TR1N", 40, 2, "RP-ACK from the phone"], ["Phone", "TR2M", 22, 3, "its own message store"]], [30, 300, 1800], 1.2],
    ["Visitor on a partner network", [["SMSC", "delivery timer", 35, 0, "answer over the interconnect"], ["Visited MSC", "TR1N", 40, 9, "RP-ACK from the phone"], ["Phone", "TR2M", 15, 11, "its own message store"]], [60, 600, 3600], 6.2],
  ];
  /* limits the standard gives for the timers it names; every other timer is the operator's own choice */
  const STD = { TR1M: [35, 45, "3GPP TS 24.011 clause 10"], TR2M: [12, 20, "3GPP TS 24.011 clause 10"], TRAM: [25, 35, "3GPP TS 24.011 clause 10"] };
  function sample() {
    const r = TK.rng(5101), t = ["path,level,node,timer,seconds,starts_after_s,waits_for"], w = ["path,retry,wait_s"], a = ["path,message_ref,attempt,answer_after_s,result"];
    PATHS.forEach(([p, ts, rs, med], pi) => {
      ts.forEach((x, i) => t.push([p, i + 1, x[0], x[1], x[2], x[3], x[4]].join(",")));
      rs.forEach((s, i) => w.push([p, i + 1, s].join(",")));
      for (let i = 0; i < 620 - pi * 60; i++) { const s = Math.exp(Math.log(med) + 0.85 * r.norm()) + 0.3, slow = r() < 0.03 ? 14 + r() * 30 : 0; a.push([p, `M${pi + 1}${String(i).padStart(4, "0")}`, 1, Math.min(ts[1][2] + ts[1][3], s + slow).toFixed(1), r() < 0.965 ? "delivered" : "failed"].join(",")); }
    });
    return { timers: [{ name: "timers_per_hop.csv", data: t.join("\n") }], retry: [{ name: "smsc_retry_schedule.csv", data: w.join("\n") }], log: [{ name: "delivery_answers_one_hour.csv", data: a.join("\n") }] };
  }
  const read = async (ctx, fs, want, must, what) => {
    const out = [];
    for (const f of fs) { const t = await f.table(), ix = {}; Object.entries(want).forEach(([k, p]) => (ix[k] = t.idx(p))); const no = must.filter((k) => ix[k] < 0); if (no.length) ctx.fail(`${f.name} has no column for ${no.join(", ")}.`, [{ what, how: `Name the columns ${Object.keys(want).join(", ")}.` }]); t.rows.forEach((x) => out.push(Object.fromEntries(Object.entries(ix).map(([k, i]) => [k, i < 0 ? "" : String(x[i] ?? "").trim()])))); }
    return out;
  };
  async function run(ctx) {
    const F = ctx.files, margin = ctx.opts.margin, q = ctx.opts.cover;
    if (!F.timers.length) ctx.fail("The timers of each hop are needed.", [{ what: "Timer list", how: "One row per timer: path, level (1 is the SMSC, 2 the next node, and so on), node, timer, seconds, starts_after_s." }]);
    if (!Number.isFinite(margin) || !(q > 0 && q <= 100)) ctx.fail("The return margin or the share of answers to cover is empty.", [{ what: "Settings", how: "Margin in seconds, share between 1 and 100 percent." }]);
    ctx.step(0, "run");
    const tm = await read(ctx, F.timers, { path: [/path|route|leg/i], level: [/level|order|^hop$/i], node: [/node|element/i], timer: [/^timer/i, /name/i], seconds: [/^sec|value|^s$/i], starts_after_s: [/start|offset/i], waits_for: [/wait|guard/i] }, ["path", "level", "node", "timer", "seconds", "starts_after_s"], "Timer list");
    const wt = await read(ctx, F.retry, { path: [/path|route|leg/i], retry: [/retry|attempt|no/i], wait_s: [/wait|sec|after/i] }, ["path", "retry", "wait_s"], "Retry schedule");
    const lg = await read(ctx, F.log, { path: [/path|route|leg/i], message_ref: [/mess|ref|id/i], attempt: [/attempt|try/i], answer_after_s: [/answer|after|sec|time/i], result: [/result|state|status/i] }, ["path", "answer_after_s", "result"], "Answer log");
    if (!tm.length) ctx.fail("The timer list has no row.", [{ what: "Timer list", how: "One row per timer, at least two levels for each path." }]);
    const bad = tm.filter((x) => !(TK.num(x.seconds) > 0) || !Number.isFinite(TK.num(x.starts_after_s)) || !Number.isFinite(TK.num(x.level)));
    if (bad.length) ctx.fail(`${bad.length} timer row(s) have no usable level, value or start: first ${bad[0].path}, ${bad[0].timer}.`, [{ what: "Every timer", how: "Give its value in seconds and how many seconds after the SMSC sends the message it starts." }]);
    ctx.step(0, "ok", `${tm.length} timers, ${wt.length} retry waits, ${TK.fmt(lg.length)} answers read`);
    const wb = TK.groupBy(wt, (x) => x.path), lb = TK.groupBy(lg, (x) => x.path), range = [], pairs = [];
    const paths = Array.from(TK.groupBy(tm, (x) => x.path)).map(([path, xs]) => {
      const T = TK.sortBy(xs.map((x) => { const s = TK.num(x.seconds), a = TK.num(x.starts_after_s); return { level: TK.num(x.level), node: x.node, timer: x.timer, s, a, end: a + s, waits: x.waits_for }; }), (x) => x.level);
      if (T.length < 2) ctx.fail(`Path "${path}" has one timer only.`, [{ what: "At least two levels", how: "A collision needs an outer timer and the timer it waits on." }]);
      T.forEach((x) => { const k = Object.keys(STD).find((n) => new RegExp("\\b" + n + "\\b", "i").test(x.timer)); if (k && (x.s <= STD[k][0] || x.s >= STD[k][1])) range.push({ path, node: x.node, timer: k, s: x.s, lo: STD[k][0], hi: STD[k][1], ref: STD[k][2] }); });
      for (let i = 1; i < T.length; i++) { const o = T[i - 1], n = T[i], gap = n.end + margin - o.end; pairs.push({ path, outer: o, inner: n, gap, bad: gap > 0 }); }
      const top = T[0], last = Math.max(...T.slice(1).map((x) => x.end)), rs = TK.sortBy((wb.get(path) || []).map((x) => ({ n: TK.num(x.retry), w: TK.num(x.wait_s) })).filter((x) => Number.isFinite(x.w)), (x) => x.n);
      const retries = rs.map((x) => { const at = top.end + x.w; return { n: x.n, w: x.w, at, over: Math.max(0, last - at) }; });
      const ans = (lb.get(path) || []).map((x) => ({ s: TK.num(x.answer_after_s), ok: /deliver|success|^ok|^ack/i.test(x.result) && !/un|not|fail/i.test(x.result) })).filter((x) => Number.isFinite(x.s));
      const late = ans.filter((x) => x.ok && x.s > top.end).length, twice = retries.length ? ans.filter((x) => x.ok && x.s > retries[0].at).length : 0, p = ans.length ? TK.quantile(ans.map((x) => x.s), q / 100) : NaN;
      const need = last + margin, short = Math.max(0, need - top.end);
      return { path, T, top, last, retries, ans: ans.length, late, twice, p, need, short, over: Math.max(0, ...retries.map((x) => x.over)), bad: pairs.filter((x) => x.path === path && x.bad).length };
    });
    const hit = pairs.filter((x) => x.bad), overl = paths.flatMap((p) => p.retries.filter((x) => x.over > 0).map((x) => ({ path: p.path, ...x })));
    ctx.step(1, hit.length ? "bad" : "ok", `${pairs.length} outer and inner pairs compared, ${hit.length} collide`);
    ctx.step(2, overl.length ? "bad" : "ok", `${overl.length} retries start while the earlier attempt can still be delivered`);
    const S = (k) => TK.sum(paths.map((p) => p[k]));
    ctx.step(3, lg.length ? (S("late") ? "warn" : "ok") : "warn", lg.length ? `${S("late")} of ${TK.fmt(S("ans"))} answers arrived after the SMSC had stopped waiting` : "no answer log: only the timers were checked");
    paths.sort((a, b) => b.short - a.short || b.over - a.over);
    return { paths, pairs, hit: hit.sort((a, b) => b.gap - a.gap), overl, range, margin, q, late: S("late"), twice: S("twice"), ans: S("ans"), worst: paths[0], hasLog: lg.length > 0, hasRetry: wt.length > 0 };
  }
  /* own picture: the waits of each path on one time line, red where nobody is waiting any more */
  function line(res) {
    const w = 940, L = 236, R = 22, max = Math.max(...res.paths.flatMap((p) => p.T.map((x) => x.end).concat([p.need]).concat(p.retries.slice(0, 1).map((x) => (x.at < 150 ? x.at + 6 : 0))))), nk = TK.viz.nice(0, max, 8), X = (v) => L + ((w - L - R) * v) / nk.hi; let y = 30, s = "";
    const H = res.paths.reduce((a, p) => a + 34 + p.T.length * 27 + 14, 0) + 58;
    nk.ticks.forEach((t) => { s += `<line x1="${X(t)}" x2="${X(t)}" y1="24" y2="${H - 34}" stroke="var(--line)"/><text x="${X(t)}" y="16" text-anchor="${t === nk.hi ? "end" : "middle"}" class="vs">${TK.fmt(t)} s</text>`; });
    res.paths.forEach((p) => {
      s += `<text x="0" y="${y + 18}" class="vt">${TK.esc(TK.viz.fit(p.path, 15, true, 420))}</text>`; const y0 = y + 28; y = y0;
      const gapTo = Math.max(p.last, p.top.end);
      if (p.last > p.top.end) { s += `<rect x="${X(p.top.end)}" y="${y0 - 2}" width="${X(gapTo) - X(p.top.end)}" height="${p.T.length * 27 + 2}" fill="var(--red)" opacity=".16"/>`; }
      p.T.forEach((x, i) => {
        const x0 = X(x.a), bw = X(x.end) - x0, c = i === 0 ? "var(--teal)" : i === 1 ? "var(--navy)" : "var(--blue)", t = `${TK.fmt(x.s, x.s % 1 ? 1 : 0)} s`;
        s += `<text x="0" y="${y + 17}" class="vl">${TK.esc(TK.viz.fit(x.node, 13, true, 92))}</text><text x="96" y="${y + 17}" class="vs">${TK.esc(TK.viz.fit(x.timer, 12, false, L - 106))}</text><rect x="${x0.toFixed(1)}" y="${y + 3}" width="${Math.max(3, bw).toFixed(1)}" height="19" rx="3" fill="${c}"><title>${TK.esc(`${x.node} ${x.timer}: from ${x.a} s to ${x.end} s, waits for ${x.waits || "the next hop"}`)}</title></rect>${bw > 40 ? `<text x="${x0 + 8}" y="${y + 17}" class="vh">${t}</text>` : `<text x="${x0 + bw + 6}" y="${y + 17}" class="vs">${t}</text>`}`;
        y += 27;
      });
      const r = p.retries[0]; if (r && r.at <= nk.hi) { const rx = X(r.at), c = r.over ? "var(--red)" : "var(--green)", end = rx > w - 150; s += `<line x1="${rx}" x2="${rx}" y1="${y0 - 6}" y2="${y + 2}" stroke="${c}" stroke-width="2.5" stroke-dasharray="4 3"/><text x="${rx + (end ? -5 : 5)}" y="${y0 - 8}" text-anchor="${end ? "end" : "start"}" class="vs" fill="${c}">second attempt at ${TK.fmt(r.at)} s</text>`; }
      y += 14;
    });
    [["var(--teal)", "SMSC waits", 1], ["var(--navy)", "serving node waits", 1], ["var(--blue)", "phone waits", 1], ["var(--red)", "message can still arrive, SMSC no longer listens", 0.3]].forEach(([c, t, o], i) => { s += `<rect x="${[0, 130, 300, 430][i]}" y="${H - 18}" width="13" height="13" rx="2" fill="${c}" opacity="${o}"/><text x="${[0, 130, 300, 430][i] + 19}" y="${H - 7}" class="vs">${t}</text>`; });
    return TK.viz.svg(w, H, s);
  }
  const sec = (v) => `${TK.fmt(v, v % 1 ? 1 : 0)} s`;
  const plan = (res) => res.paths.map((p) => { const top = Math.ceil(Math.max(p.need, p.top.end)), w1 = p.retries.length ? Math.max(p.retries[0].w, Math.ceil(p.need - top)) : NaN; return { path: p.path, now: p.top.end, top, changed: top > p.top.end, wNow: p.retries.length ? p.retries[0].w : NaN, wKeep: p.retries.length ? Math.max(p.retries[0].w, Math.ceil(p.last + res.margin - p.top.end)) : NaN, w1 }; });
  TK.tool({
    code: "SMS-01", name: "Delivery Timer Collision", cat: "SMS", css: "@media(max-width:640px){.vizbox svg.viz{min-width:800px}}", useTz: false,
    value: "Lays the waiting timers of every SMS hop on one time line and shows where the SMSC stops listening while the message can still reach the phone.",
    who: "For SMSC, core and interconnect engineers who chase duplicate or falsely failed messages.",
    intro: "Each node waits for the next one. If the outer wait ends first, a delivered message is written down as failed and sent again. Load your timers; the retry schedule and an answer log make the check complete.",
    inputs: [
      { id: "timers", name: "Timers per hop", get: "SMSC, MSC, MME, SMSF and IP-SM-GW settings", fmt: "CSV or Excel: path, level (1 is the SMSC), node, timer, seconds, starts_after_s (seconds after the SMSC sends), waits_for", accept: ".csv,.xlsx,.txt" },
      { id: "retry", name: "Retry schedule", get: "SMSC retry profile", fmt: "path, retry (1, 2, 3), wait_s counted from the moment the SMSC gives up", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "log", name: "Answer log", get: "probe or SMSC trace, first attempts of a busy hour", fmt: "path, message_ref, attempt, answer_after_s, result (delivered or failed)", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "margin", name: "Margin for the way back", get: "your signalling delay", fmt: "Seconds an outer timer must outlast the inner one, so that the answer can travel back.", field: { value: 3, sample: true, unit: "s", min: 0, step: "any" } },
      { id: "cover", name: "Share of answers to cover", get: "your target", fmt: "The measured answer time at this share is shown next to each timer.", field: { value: 99, sample: true, unit: "%", min: 1, max: 100, step: "any" } },
    ],
    steps: ["Read the timers", "Compare outer and inner waits", "Place the retries", "Count late answers"],
    miss: "Without a retry schedule the duplicate check is left out; without a log you get the timer check only, and the result says so.",
    limits: ["It compares settings and measured answer times. It does not read signalling traces.", "TC1* has no fixed value in the standard, so the tool takes yours and does not judge it.", "TR1N and TR2N are network settings: they are checked against their neighbours, not against a range.", "The longer waits that TS 24.011 allows for narrowband and extended coverage devices need their own path rows."],
    sources: [["3GPP TS 24.011", "https://www.3gpp.org/dynareport/24011.htm", "the timers TR1M (35 to 45 s), TR2M (12 to 20 s), TRAM (25 to 35 s), TR1N and TR2N, and where they start"], ["3GPP TS 29.002", "https://www.3gpp.org/dynareport/29002.htm", "the SM delivery timer value, 30 to 600, that an SMSC may send so that the serving node knows how long it waits"], ["3GPP TS 29.338", "https://www.3gpp.org/dynareport/29338.htm", "the same timer in seconds on the Diameter interfaces"]],
    sampleNote: "Five delivery paths with made-up settings and about 2,500 made-up answers. Message references are invented and no number appears in the files.",
    seo: "Compare SMSC, MSC, MME, SMSF, IMS and phone SMS timers on one time line. Find waits that end too early and retries that cause duplicate messages.",
    sample, run,
    facts: (r) => ({ pairs: r.pairs.length, collisions: r.hit.length, worst_path: r.worst.path, worst_short_s: r.worst.short, overlapping_retries: r.overl.length, longest_overlap_s: Math.max(0, ...r.overl.map((x) => x.over)), late_answers: r.late, after_retry: r.twice, answers: r.ans, out_of_range: r.range.map((x) => x.path).join("|"), p_worst: r.worst.p }),
    verdict: (r) => (r.hit.length ? `<b>${r.hit.length} of ${r.pairs.length}</b> waits end too early. The worst is <b>${r.worst.path}</b>: the SMSC stops after ${sec(r.worst.top.end)}, but the message can still be confirmed until ${sec(r.worst.last)}. ${r.overl.length ? `${r.overl.length} ${r.overl.length === 1 ? "retry starts" : "retries start"} while the earlier attempt is still open, which is how a customer gets the same message twice.` : r.hasRetry ? "No retry overlaps an open attempt." : ""}` : `All ${r.pairs.length} waits outlast the hop behind them by at least ${sec(r.margin)}.${r.overl.length ? ` ${r.overl.length} retries still overlap.` : ""}`) + (r.hasLog ? ` In the log, <b>${r.late}</b> of ${TK.fmt(r.ans)} answers came after the SMSC had stopped waiting.` : ""),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Waits that end too early", v: String(res.hit.length), d: `of ${res.pairs.length} compared`, state: res.hit.length ? "bad" : "good" }, { k: "Largest shortfall", v: sec(res.worst.short), d: res.worst.short ? res.worst.path : "none", state: res.worst.short ? "bad" : "good" }, { k: "Retries on an open attempt", v: res.hasRetry ? String(res.overl.length) : "not checked", d: res.hasRetry ? "duplicate risk" : "no schedule loaded", state: res.overl.length ? "bad" : res.hasRetry ? "good" : "info" }, { k: "Delivered, booked as failed", v: res.hasLog ? TK.fmt(res.late) : "not measured", d: res.hasLog ? `${TK.pct(res.late / res.ans, 2)} of answers in the log` : "no answer log loaded", state: res.late ? "warn" : res.hasLog ? "good" : "info" }]));
      const g = line(res); el.append(TK.ui.card("Who is waiting, second by second", g, { svg: g, png: "sms_timer_line", src: "0 s is the moment the SMSC sends the message" }));
      if (res.hit.length) el.append(TK.ui.card("Waits to correct", TK.ui.table(["Path", "Outer wait", "Ends at", "Inner wait", "Ends at", "Short by"], res.hit.map((x) => [x.path, `${x.outer.node} ${x.outer.timer}`, sec(x.outer.end), `${x.inner.node} ${x.inner.timer}`, sec(x.inner.end), TK.ui.pill(sec(x.gap), "red")])), { note: `Short by: the inner end plus your ${sec(res.margin)} margin, less the outer end.` }));
      if (res.range.length) el.append(TK.ui.findings(res.range.map((x) => ({ t: `${x.path}: ${x.node} ${x.timer} is ${sec(x.s)}`, x: `The standard asks for more than ${x.lo} s and less than ${x.hi} s.`, ref: x.ref, tone: "amber" }))));
      const pl = plan(res);
      el.append(TK.ui.card("Two ways to close each path", TK.ui.table(["Path", "SMSC waits now", "Either raise it to", "Or first retry wait", "to at least"], pl.map((x) => [x.path, sec(x.now), x.changed ? TK.ui.pill(sec(x.top), "amber") : "keep", Number.isFinite(x.wNow) ? sec(x.wNow) : "", Number.isFinite(x.wKeep) ? (x.wKeep > x.wNow ? TK.ui.pill(sec(x.wKeep), "amber") : "keep") : "no schedule"])), { note: "Raising the SMSC wait stops both the false failure and the duplicate. A longer retry wait stops only the duplicate." }));
      if (res.hasLog) el.append(TK.ui.card("What the log shows", TK.ui.table(["Path", "Answers", `Answer time at ${TK.fmt(res.q, res.q % 1 ? 1 : 0)} %`, "SMSC waits", "Delivered after that", "Delivered after the retry"], res.paths.map((p) => [p.path, p.ans, Number.isFinite(p.p) ? sec(Math.round(p.p * 10) / 10) : "", sec(p.top.end), p.late, p.twice]))));
    },
    deliver: [
      { name: "Timer_collision_report", fmt: ["pdf", "docx"], desc: "The time line, every early wait and the value to set, for the change meeting.", make: (res, fmt, ctx) => TK.makeDoc({ title: "SMS timer collision report", subtitle: `${res.hit.length} of ${res.pairs.length} waits end too early`, meta: TK.reportMeta(ctx), blocks: [{ h: "Who is waiting, second by second" }, { svg: line(res), caption: "Seconds after the SMSC sends the message" }, { h: "Waits to correct" }, { table: { headers: ["Path", "Outer wait", "Ends at s", "Inner wait", "Ends at s", "Short by s"], rows: res.hit.map((x) => [x.path, `${x.outer.node} ${x.outer.timer}`, x.outer.end, `${x.inner.node} ${x.inner.timer}`, x.inner.end, x.gap]) } }, { h: "SMSC setting per path" }, { table: { headers: ["Path", "Now s", "Raise to s"], rows: plan(res).map((x) => [x.path, x.now, x.changed ? x.top : "keep"]) } }] }, fmt) },
      { name: "Timer_change_sheet", fmt: ["xlsx", "csv"], desc: "One row per path: today's wait, the wait it needs, the first retry and the measured late answers.", make: (res, fmt) => { const h = ["path", "smsc_wait_now_s", "smsc_wait_needed_s", "first_retry_wait_now_s", "first_retry_wait_needed_s", "late_answers", "answers"], r = plan(res).map((x) => { const p = res.paths.find((y) => y.path === x.path); return [x.path, x.now, x.top, x.wNow, x.wKeep, p.late, p.ans]; }); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Per path", headers: h, rows: r }, { name: "All pairs", headers: ["path", "outer", "outer_end_s", "inner", "inner_end_s", "short_by_s"], rows: res.pairs.map((x) => [x.path, `${x.outer.node} ${x.outer.timer}`, x.outer.end, `${x.inner.node} ${x.inner.timer}`, x.inner.end, Math.max(0, x.gap)]) }]); } },
    ],
    money: { terms: [{ id: "n", label: "Late answers in the log", auto: (r) => (r.hasLog ? r.late : NaN) }, { id: "h", label: "Logs like this in a year", ph: "e.g. 8760" }, { id: "p", label: "Cost of one repeat delivery", unit: "RWF", ph: "e.g. 4" }], ops: ["×", "×"], expr: "n*h*p", result: "Cost of repeats in a year", unit: "RWF" },
    tech: ["A new serving node, such as an SMSF, joins the network and its timers must fit the SMSC", "Customers report the same bank message twice", "Delivery success falls although the phones did get the messages"],
  });
})();
