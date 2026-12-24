/* AU-02 Request List */
(function () {
  const DAY = 86400000, d0 = (t) => Math.floor(t / DAY) * DAY, dt = (t) => (Number.isFinite(t) ? TK.fmtTime(t, { dateOnly: true }) : "none");
  /* a date as a day: the clock and the zone do not matter here */
  const day = (v) => { const t = TK.parseTime(String(v === undefined ? "" : v).trim(), { offset: 0 }); return Number.isFinite(t) ? d0(t) : NaN; };
  /* smallest sample that would show at least one exception with the wanted confidence, if the share of exceptions were at the tolerable rate (hypergeometric, drawn without putting back) */
  function sampleSize(N, conf, rate) {
    if (!(N > 0)) return NaN; const K = Math.min(N, Math.max(1, Math.ceil(N * rate - 1e-9))); let p = 1, n = 0;
    while (n < N && p > 1 - conf + 1e-12) { p *= Math.max(0, N - K - n) / (N - n); n++; } return n;
  }
  function sample() {
    const scope = [["AC-01", "Accounts on core nodes and last login", 412, "high", "Core operations", 13], ["AC-02", "Leavers and the day their access ended", 63, "high", "Human resources", 13], ["AC-03", "Vendor remote sessions", 188, "high", "Core operations", 16],
      ["CH-01", "Approved change tickets", 640, "high", "Change office", 16], ["CH-02", "Emergency changes with later approval", 37, "high", "Change office", 16], ["CH-03", "Test results after a change", 640, "medium", "Change office", 20],
      ["BK-01", "Backup runs of charging nodes", 540, "medium", "Core operations", 16], ["BK-02", "Restore tests", 12, "high", "Core operations", 20], ["AS-01", "Site asset counts", 1480, "medium", "Field operations", 23], ["AS-02", "Fuel deliveries with signed notes", 2260, "high", "Field operations", 23],
      ["AS-03", "Generator service visits", 310, "low", "Field operations", 25], ["BL-01", "Tariff changes with test calls", 48, "high", "Billing", 20], ["BL-02", "Rejected records and their repair", 930, "medium", "Billing", 20], ["BL-03", "Credit notes above the limit", 126, "medium", "Billing", 25],
      ["QS-01", "Monthly quality figures sent to the regulator", 24, "medium", "Quality", 18], ["QS-02", "Customer complaints closed", 3900, "low", "Quality", 25], ["TR-01", "Shift handover sheets", 180, "low", "Core operations", 25], ["VN-01", "Vendor fault tickets and answer times", 275, "medium", "Vendor management", 23]];
    const D = (n) => `2026-11-${String(n).padStart(2, "0")}`, got = [["AC-01", 40, 10], ["AC-01", 20, 12], ["AC-02", 63, 18], ["AC-03", 30, 13], ["CH-01", 60, 14], ["CH-02", 9, 17], ["CH-03", 30, 19], ["BK-01", 12, 16], ["BK-02", 12, 19], ["AS-02", 25, 20], ["BL-01", 48, 24], ["BL-02", 29, 18], ["QS-01", 24, 17], ["QS-02", 12, 19], ["VN-01", 10, 20], ["VN-01", 8, 23], ["CH-07", 15, 14]];
    return { scope: [{ name: "audit_scope_november.csv", data: ["control,evidence,population,risk,owner,due_date"].concat(scope.map((s) => [s[0], s[1], s[2], s[3], s[4], D(s[5])].join(","))).join("\n") }],
      arrivals: [{ name: "evidence_received.csv", data: ["control,items,received_on"].concat(got.map((g) => [g[0], g[1], D(g[2])].join(","))).join("\n") }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, conf = o.conf / 100, RATE = { high: o.high / 100, medium: o.medium / 100, low: o.low / 100 }, now = day(o.now);
    if (!ctx.files.scope.length) ctx.fail("The audit scope is needed.", [{ what: "Audit scope", how: "One row per piece of evidence: control, evidence, population, risk, owner, due_date." }]);
    if (!Number.isFinite(now)) ctx.fail("The date of the check cannot be read.", [{ what: "Date of the check", how: "Write it like 2026-11-24." }]);
    if (!(conf > 0 && conf < 1) || Object.values(RATE).some((x) => !(x > 0 && x < 1))) ctx.fail("Confidence and tolerable rates must lie between 0 and 100 %.", [{ what: "Settings", how: "For example 95 % confidence, and 5, 10 and 20 % for high, medium and low risk." }]);
    const reqs = new Map(), bad = [];
    for (const f of ctx.files.scope) {
      const t = await f.table(), ix = { id: t.idx([/^(control|request|ref|id)/i, /control|request/i]), ev: t.idx([/evidence|what|descr|title/i]), N: t.idx([/popul|items|count|size/i]), risk: t.idx([/risk|priority|level/i]), own: t.idx([/owner|who|contact|dep/i]), due: t.idx([/due|deadline|needed/i]) };
      const miss = Object.entries({ control: ix.id, population: ix.N, risk: ix.risk, owner: ix.own, due_date: ix.due }).filter((x) => x[1] < 0).map((x) => x[0]);
      if (miss.length) ctx.fail(`${f.name} lacks: ${miss.join(", ")}.`, [{ what: "Audit scope columns", how: "control, evidence, population (how many items exist), risk (high, medium or low), owner, due_date." }]);
      t.rows.forEach((r) => { const id = String(r[ix.id]).trim(), N = TK.num(r[ix.N]), rk = String(r[ix.risk]).trim().toLowerCase(), risk = /^h/.test(rk) ? "high" : /^m/.test(rk) ? "medium" : /^l/.test(rk) ? "low" : "", due = day(r[ix.due]);
        if (!id || !(N > 0) || !risk || !Number.isFinite(due)) { bad.push(id || "(no control)"); return; } reqs.set(id.toUpperCase(), { id, ev: ix.ev < 0 ? "" : String(r[ix.ev]), N: Math.round(N), risk, own: String(r[ix.own]).trim() || "no owner", due, got: [] }); });
    }
    if (!reqs.size) ctx.fail("No row of the scope could be used.", [{ what: "Audit scope", how: "Each row needs a control, a population above 0, a risk of high, medium or low, and a due date." }]);
    ctx.step(0, bad.length ? "warn" : "ok", `${reqs.size} requests${bad.length ? `, ${bad.length} rows left out: ${bad.slice(0, 5).join(", ")}` : ""}`);
    const list = Array.from(reqs.values()); list.forEach((r) => { r.n = sampleSize(r.N, conf, RATE[r.risk]); });
    ctx.step(1, "ok", `${TK.fmt(TK.sum(list.map((r) => r.n)))} items to ask for, out of ${TK.fmt(TK.sum(list.map((r) => r.N)))}`);
    const stray = []; let later = 0;
    for (const f of ctx.files.arrivals) {
      const t = await f.table(), id = t.idx([/^(control|request|ref|id)/i, /control|request/i]), k = t.idx([/items|count|received.?n|qty|number/i]), at = t.idx([/date|received.?on|when|time/i, /received/i]);
      if (id < 0 || k < 0 || at < 0) ctx.fail(`${f.name} needs control, items and received_on.`, [{ what: "What has arrived", how: "One row per delivery: control, items, received_on." }]);
      t.rows.forEach((r) => { const q = reqs.get(String(r[id]).trim().toUpperCase()), a = { k: TK.num(r[k]), at: day(r[at]) }; if (!(a.k > 0) || !Number.isFinite(a.at)) return; if (a.at > now) { later++; return; } if (q) q.got.push(a); else stray.push([String(r[id]).trim(), a.k, a.at]); });
    }
    const lead = Math.max(0, Math.round(o.lead) || 0), gap = Math.max(1, Math.round(o.gap) || 1);
    list.forEach((r) => {
      r.got.sort((a, b) => a.at - b.at); r.have = 0; r.full = NaN; r.got.forEach((g) => { r.have += g.k; if (!Number.isFinite(r.full) && r.have >= r.n) r.full = g.at; });
      const done = Number.isFinite(r.full); r.open = Math.max(0, r.n - r.have);
      r.state = done ? (r.full > r.due ? "received late" : "received") : now > r.due ? "overdue" : r.have ? "partial" : "waiting";
      r.days = done ? Math.max(0, (r.full - r.due) / DAY) : Math.max(0, (now - r.due) / DAY);
      /* reminders: some days before the due date, on the due date, then at a fixed step after it */
      if (done) r.chase = NaN; else if (now <= r.due - lead * DAY) r.chase = r.due - lead * DAY; else if (now <= r.due) r.chase = r.due; else r.chase = r.due + Math.ceil((now - r.due) / (gap * DAY)) * gap * DAY;
    });
    const n = (s) => list.filter((r) => r.state === s).length, part = list.filter((r) => r.open && r.have).length;
    ctx.step(2, stray.length || later ? "warn" : "ok", `${n("received") + n("received late")} complete, ${part} in part${stray.length ? `, ${stray.length} deliveries for a control nobody asked for` : ""}${later ? `, ${later} dated after the check and left out` : ""}`);
    const owners = Array.from(TK.groupBy(list, (r) => r.own), ([own, rs]) => { const od = rs.filter((r) => r.state === "overdue"); return { own, asks: rs.length, done: rs.filter((r) => !r.open).length, over: od.length, items: TK.sum(od.map((r) => r.open)), worst: Math.max(0, ...od.map((r) => r.days)), days: TK.sum(od.map((r) => r.days)), next: Math.min(...rs.filter((r) => r.open).map((r) => r.chase)) }; }).sort((a, b) => b.over - a.over || b.items - a.items || (a.own < b.own ? -1 : 1));
    const chase = list.filter((r) => r.open).sort((a, b) => a.chase - b.chase || b.days - a.days || (a.id < b.id ? -1 : 1));
    ctx.step(3, n("overdue") ? "bad" : "ok", `${n("overdue")} overdue, next reminder ${chase.length ? dt(chase[0].chase) : "not needed"}`);
    return { list, owners, chase, stray, now, part, conf: o.conf, rates: RATE, n: { received: n("received"), late: n("received late"), overdue: n("overdue"), partial: n("partial"), waiting: n("waiting") }, need: TK.sum(list.map((r) => r.n)), have: TK.sum(list.map((r) => Math.min(r.n, r.have))), pop: TK.sum(list.map((r) => r.N)) };
  }
  const COL = { received: "var(--green)", "received late": "var(--purple)", partial: "var(--amber)", overdue: "var(--red)", waiting: "var(--muted)" }, TONE = { received: "green", "received late": "purple", partial: "amber", overdue: "red", waiting: "gray" };
  /* own picture: one lane per request, grouped by owner; the lane fills as items arrive, and turns red past the due date */
  function lanes(res) {
    const rows = []; res.owners.forEach((o) => { rows.push({ head: o }); TK.sortBy(res.list.filter((r) => r.own === o.own), (r) => r.due).forEach((r) => rows.push({ r })); }); const show = rows.slice(0, 60);
    const w = 960, L = 330, R = 96, all = res.list.flatMap((r) => [r.due].concat(r.got.map((g) => g.at))).concat(res.now), a = Math.min(...all) - 2 * DAY, b = Math.max(...all, ...res.chase.map((r) => r.chase)) + DAY, X = (t) => L + ((t - a) / (b - a)) * (w - L - R);
    const hOf = (x) => (x.head ? 30 : 25), H = 34 + TK.sum(show.map(hOf)); let y = 34, s = "", days = Math.max(1, Math.ceil((b - a) / DAY / 9));
    for (let t = a + DAY; t <= b; t += days * DAY) s += `<line x1="${X(t)}" x2="${X(t)}" y1="24" y2="${H}" stroke="var(--line)"/><text x="${X(t)}" y="16" text-anchor="middle" class="vs">${dt(t).slice(5)}</text>`;
    s += `<rect x="${X(res.now)}" y="24" width="2.5" height="${H - 24}" fill="var(--navy)"/>`;
    show.forEach((x) => {
      if (x.head) { s += `<text x="0" y="${y + 21}" class="vt">${TK.esc(TK.viz.fit(x.head.own, 15, true, 200))}</text><text x="${L - 12}" y="${y + 20}" text-anchor="end" class="vs">${x.head.done} of ${x.head.asks} complete</text>`; y += 30; return; }
      const r = x.r, m = y + 12, c = COL[r.state], x0 = X(a + DAY), xd = X(r.due), end = r.open ? X(Math.max(res.now, Math.min(r.due, res.now))) : X(r.full);
      s += `<g><title>${TK.esc(`${r.id}: ${r.have} of ${r.n} items, due ${dt(r.due)}, ${r.state}`)}</title><text x="0" y="${m + 4}" class="vl">${TK.esc(TK.viz.fit(r.id, 13, true, 60))}</text><text x="62" y="${m + 4}" class="vs">${TK.esc(TK.viz.fit(r.ev, 12, false, L - 76))}</text>`;
      s += `<rect x="${x0}" y="${m - 4}" width="${Math.max(1, xd - x0)}" height="8" rx="4" fill="var(--soft)"/>`; if (end > xd) s += `<rect x="${xd}" y="${m - 4}" width="${end - xd}" height="8" fill="${c}" opacity=".45"/>`;
      s += `<path d="M${xd} ${m - 9}v18" stroke="var(--ink)" stroke-width="2"/>`; let cum = 0;
      r.got.forEach((g) => { cum += g.k; const q = Math.min(1, cum / r.n), rr = 8, cx = X(g.at), an = q * 2 * Math.PI; s += `<circle cx="${cx}" cy="${m}" r="${rr}" fill="var(--surface)" stroke="${c}" stroke-width="2"/>` + (q >= 1 ? `<circle cx="${cx}" cy="${m}" r="${rr - 2}" fill="${c}"/>` : `<path d="M${cx} ${m}V${m - 6}A6 6 0 ${an > Math.PI ? 1 : 0} 1 ${(cx + 6 * Math.sin(an)).toFixed(1)} ${(m - 6 * Math.cos(an)).toFixed(1)}Z" fill="${c}"/>`); });
      s += `<text x="${w}" y="${m + 4}" text-anchor="end" class="vl" fill="${c}">${r.have} / ${r.n}</text></g>`; y += 25;
    });
    return TK.viz.svg(w, H + 6, s);
  }
  const ROW = (r) => [r.id, r.ev, r.own, r.risk, r.N, r.n, r.have, r.open, dt(r.due), r.state, r.open ? dt(r.chase) : ""], RH = ["control", "evidence", "owner", "risk", "population", "sample_size", "received", "still_open", "due_date", "state", "next_reminder"];
  const pl = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b}`;
  TK.tool({
    code: "AU-02", name: "Request List", cat: "Network audit",
    value: "Turns an audit scope into an evidence request with a sample size for each control, then follows what arrived: complete, in part, late or overdue, by owner, with the date of the next reminder.",
    who: "For lead auditors and the people who collect evidence for them.",
    intro: "Load the scope with the number of items that exist for each control. Add the log of deliveries as it grows and run it again: the list keeps itself up to date.",
    seo: "Turn an audit scope into an evidence request list with sample sizes, then track what arrived, what is overdue by owner and when to send the next reminder.",
    inputs: [
      { id: "scope", name: "Audit scope", get: "your audit plan", fmt: "CSV or Excel: control, evidence, population (items that exist), risk (high, medium, low), owner, due_date", accept: ".csv,.xlsx,.txt" },
      { id: "arrivals", name: "What has arrived", get: "your inbox or shared folder log", fmt: "CSV or Excel, one row per delivery: control, items, received_on", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "now", name: "Date of the check", get: "you", fmt: "Everything is judged as of this day.", field: { type: "text", value: "2026-11-24", sample: true } },
      { id: "conf", name: "Confidence", get: "audit method", fmt: "How sure the sample must be to show an exception.", field: { value: 95, unit: "%", min: 50, max: 99.9, step: "any", sample: true } },
      { id: "high", name: "Tolerable rate, high risk", get: "audit method", fmt: "Share of exceptions you could live with.", field: { value: 5, unit: "%", min: 0.1, max: 99, step: "any", sample: true } },
      { id: "medium", name: "Tolerable rate, medium risk", get: "audit method", fmt: "Higher rate, smaller sample.", field: { value: 10, unit: "%", min: 0.1, max: 99, step: "any", sample: true } },
      { id: "low", name: "Tolerable rate, low risk", get: "audit method", fmt: "The loosest of the three.", field: { value: 20, unit: "%", min: 0.1, max: 99, step: "any", sample: true } },
      { id: "lead", name: "First reminder before due", get: "you", fmt: "Days before the due date.", field: { value: 2, unit: "days", min: 0, step: 1, sample: true } },
      { id: "gap", name: "Days between reminders", get: "you", fmt: "Used once the due date has passed.", field: { value: 3, unit: "days", min: 1, step: 1, sample: true } },
    ],
    useTz: false, steps: ["Read the scope", "Size each sample", "Match the deliveries", "Plan the reminders"],
    miss: "A scope row without population, risk or due date is left out and named. With no delivery log every request counts as not received.",
    limits: ["The sample size is for tests with a yes or no answer and no exception expected. If you find one exception, the sample no longer supports the control and has to be widened.", "It counts items, not their quality: whether a delivered file answers the request is still the auditor's call.", "It writes the reminders; you send them."],
    sources: [["ISA 530, Audit sampling", "https://iaasa.ie/wp-content/uploads/2022/11/ISA-530_Oct_2022.pdf", "tolerable rate of deviation and what drives a sample size"], "Hypergeometric distribution: the chance that a sample drawn without putting items back shows no exception."],
    sample, run,
    facts: (r) => ({ requests: r.list.length, to_ask: r.need, sizes: r.list.map((x) => x.n).join(" "), received: r.n.received, late: r.n.late, overdue: r.n.overdue, in_part: r.part, open_items: r.need - r.have, worst_owner: r.owners[0].over ? r.owners[0].own : "none", next_reminder: r.chase.length ? dt(r.chase[0].chase) : "none", overdue_list: r.list.filter((x) => x.state === "overdue").map((x) => x.id).sort().join(" "), overdue_days: TK.sum(r.owners.map((x) => x.days)), not_asked: r.stray.length }),
    verdict: (r) => { const c = r.n.received + r.n.late, w = r.owners[0]; return `<b>${c} of ${r.list.length}</b> ${r.list.length === 1 ? "request is" : "requests are"} complete${r.n.late ? `, ${r.n.late} of them late` : ""}. ` + (r.n.overdue ? `<b>${r.n.overdue} ${r.n.overdue === 1 ? "is" : "are"} overdue</b>, and <b>${w.own}</b> holds ${w.over === r.n.overdue ? (w.over === 1 ? "it" : "all of them") : `${w.over} of them`}, ${pl(w.items, "item", "items")} short. The next reminder goes out on ${dt(r.chase[0].chase)}.` : r.chase.length ? `Nothing is overdue on ${dt(r.now)}; the next reminder is for ${r.chase[0].id} on ${dt(r.chase[0].chase)}.` : "Nothing more has to be asked for."); },
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Items to ask for", v: TK.fmt(res.need), d: `out of ${TK.fmt(res.pop)} that exist`, state: "info" }, { k: "Requests complete", v: `${res.n.received + res.n.late} / ${res.list.length}`, d: res.n.late ? `${res.n.late} came late` : "none late", state: res.n.received + res.n.late === res.list.length ? "good" : "warn" }, { k: "Arrived in part", v: String(res.part), d: "more items needed", state: res.part ? "warn" : "good" }, { k: "Overdue", v: String(res.n.overdue), d: res.n.overdue ? `longest ${Math.max(...res.owners.map((o) => o.worst))} days` : `on ${dt(res.now)}`, state: res.n.overdue ? "bad" : "good" }, { k: "Next reminder", v: res.chase.length ? dt(res.chase[0].chase).slice(5) : "none", d: res.chase.length ? `${res.chase.filter((r) => r.chase === res.chase[0].chase).length} to send that day` : "all complete", state: "info" }]));
      const c = lanes(res); el.append(TK.ui.card("Requests and deliveries, owner by owner", c, { svg: c, png: "evidence_requests", src: "black mark: due date · circle: a delivery, filled by share received · upright line: date of the check" }));
            el.append(TK.ui.card("By owner", TK.ui.table(["Owner", "Asked", "Complete", "Overdue", "Items short", "Longest wait, days"], res.owners.map((o) => [o.own, o.asks, o.done, o.over, o.items, o.worst]))));
      el.append(TK.ui.card("Reminders, next first", res.chase.length ? TK.ui.table(["Send on", "Control", "Owner", "Items short", "State"], res.chase.map((r) => [dt(r.chase), r.id, r.own, r.open, TK.ui.pill(r.state, TONE[r.state])]), { max: 12 }) : TK.h("p", "Everything asked for has arrived.")));
      el.append(TK.ui.card("The request list", TK.ui.table(["Control", "Evidence", "Owner", "Risk", "Exist", "Sample", "Received", "Due", "State"], res.list.map((r) => [r.id, r.ev, r.own, r.risk, r.N, r.n, r.have, dt(r.due), TK.ui.pill(r.state, TONE[r.state])]), { max: 40 }), { note: `Sample size: the smallest number of items that would show at least one exception with ${TK.fmt(res.conf, res.conf % 1 ? 1 : 0)} % confidence if exceptions were at the tolerable rate.` }));
      if (res.stray.length) el.append(TK.ui.card("Deliveries for a control that is not in the scope", TK.ui.table(["Control", "Items", "Received on"], res.stray.map((x) => [x[0], x[1], dt(x[2])]))));
    },
    deliver: [
      { name: "Evidence_request_list", fmt: ["xlsx", "csv"], desc: "Every request with sample size, what arrived, state and next reminder; the Excel file adds a sheet by owner.", make: (res, fmt) => (fmt === "csv" ? TK.csv.stringify(RH, res.list.map(ROW)) : TK.xlsx.write([{ name: "Requests", headers: RH, rows: res.list.map(ROW) }, { name: "By owner", headers: ["owner", "asked", "complete", "overdue", "items_short", "longest_wait_days"], rows: res.owners.map((o) => [o.own, o.asks, o.done, o.over, o.items, o.worst]) }])) },
      { name: "Reminder_letters", fmt: ["docx", "pdf"], desc: "One short reminder for each owner with items open, ready to copy into a mail.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Evidence reminders", subtitle: `State on ${dt(res.now)}`, meta: TK.reportMeta(ctx), blocks: res.chase.length ? res.owners.filter((o) => o.done < o.asks).flatMap((o) => { const rs = res.chase.filter((r) => r.own === o.own); return [{ h: o.own }, { p: `Dear colleagues, the audit still needs ${pl(TK.sum(rs.map((r) => r.open)), "item", "items")} from you. ${o.over ? `${pl(o.over, "request is", "requests are")} past the due date.` : "None is past the due date yet."} Please send the items below, or tell us the day we can expect them.` }, { table: { headers: ["Control", "Evidence", "Items short", "Due", "State"], rows: rs.map((r) => [r.id, r.ev, r.open, dt(r.due), r.state]) } }]; }) : [{ p: "Every request is complete. No reminder is needed." }] }, fmt) },
      { name: "Status_for_the_audit_meeting", fmt: ["pdf"], desc: "The lanes picture and the owner table on paper.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Evidence status", subtitle: `${res.n.received + res.n.late} of ${res.list.length} requests complete on ${dt(res.now)}`, meta: TK.reportMeta(ctx), blocks: [{ svg: lanes(res), caption: "Requests and deliveries, owner by owner" }, { h: "By owner" }, { table: { headers: ["Owner", "Asked", "Complete", "Overdue", "Items short"], rows: res.owners.map((o) => [o.own, o.asks, o.done, o.over, o.items]) } }] }, fmt) },
    ],
    tech: ["Send a first request whose sample sizes can be defended", "Open the weekly audit call with who still owes what", "Show management why an audit is late, by owner and by day"],
  });
})();
