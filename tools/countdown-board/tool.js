/* PT-06 Countdown Board */
(function () {
  const D = 86400000, day = (t) => TK.fmtTime(t, { dateOnly: true });
  /* sample: dates and slowly filling counters of a made-up core and site estate, checked on 30 November 2026 */
  function sample() {
    const r = TK.rng(5606), t0 = Date.UTC(2026, 10, 30), a = ["item,type,owner,expires,days_to_renew"], c = ["counter,type,owner,date,value,limit"];
    [["TLS certificate, SBC-1", "certificate", "Voice core", 9, 5], ["TLS certificate, SBC-2", "certificate", "Voice core", 9, 5], ["TLS certificate, API gateway", "certificate", "IT security", -4, 5], ["TLS certificate, MME pair", "certificate", "Packet core", 148, 5], ["Element manager licence", "licence", "Radio", 41, 45], ["Traffic probe licence", "licence", "Service quality", 73, 30], ["Database support licence", "licence", "IT", 212, 30], ["Generator service contract", "contract", "Power", 58, 60], ["Tower lease, S518", "contract", "Property", 27, 90], ["Tower lease, S541", "contract", "Property", 326, 90], ["Spare parts agreement", "contract", "Field", 119, 45], ["Battery bank, S507", "battery", "Power", 84, 40], ["Battery bank, S533", "battery", "Power", 260, 40], ["Fire system inspection", "contract", "Property", 33, 14]].forEach(([n, t, o, d, l]) => a.push([`"${n}"`, t, o, day(t0 + d * D), l].join(",")));
    const K = [["Subscriber licences used", "licence", "Voice core", 790000, 1900, 1000000, 2500], ["Billing database disk, %", "capacity", "IT", 71, 0.31, 90, 0.5], ["Number range used, %", "capacity", "Numbering", 88.2, 0.075, 100, 0.12], ["Battery capacity S512, %", "battery", "Power", 91, -0.115, 80, 0.5], ["Log server disk, %", "capacity", "Operations", 58, 0.05, 90, 3.2], ["Session licences used", "licence", "Packet core", 412000, -160, 600000, 5000]];
    for (let w = 11; w >= 0; w--) K.forEach(([n, t, o, v, s, l, e]) => { const q = v + s * (77 - w * 7) + r.norm(0, e); c.push([`"${n}"`, t, o, day(t0 - w * 7 * D), l > 1000 ? Math.round(q) : q.toFixed(2), l].join(",")); });
    return { items: [{ name: "expiry_dates.csv", data: a.join("\n") }], counters: [{ name: "counters_weekly.csv", data: c.join("\n") }] };
  }
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!ctx.files.items.length && !ctx.files.counters.length) ctx.fail("A list of expiry dates or a table of counters is needed.", [{ what: "Expiry dates", how: "One row per item: item, type, owner, expiry date, days needed to renew." }, { what: "Counters", how: "One row per reading: counter, date, value, limit. Four readings or more per counter." }]);
    const now = TK.parseTime(o.now, { offset: 0 }); if (!Number.isFinite(now)) ctx.fail("The date of the check is missing or not a date.", [{ what: "Date of the check", how: "Write it like 2026-11-30. Days left are counted from this date, never from today's." }]);
    if (!(o.red >= 0) || !(o.amber > o.red)) ctx.fail("The amber limit must be larger than the red one.", [{ what: "Red and amber", how: "For example 30 and 90 days." }]);
    const rows = []; let bad = 0;
    for (const f of ctx.files.items) {
      const t = await f.table(), i = { n: t.idx([/^(item|name|asset|object|certificate|contract)/i, /name|item/i]), k: t.idx([/type|kind|category|class/i]), w: t.idx([/owner|team|responsible/i]), d: t.idx([/expir|valid.*(to|until)|end|due|until/i, /date/i]), l: t.idx([/renew|lead|notice/i]) };
      if (i.n < 0 || i.d < 0) ctx.fail(`${f.name} lacks an item or an expiry date column.`, [{ what: "Columns", how: "item, type, owner, expires, days_to_renew. Found: " + t.headers.join(", ") }]);
      t.rows.forEach((x) => { const d = TK.parseTime(x[i.d], { offset: 0 }); if (!Number.isFinite(d)) { bad++; return; } const l = i.l < 0 ? NaN : TK.num(x[i.l]); rows.push({ name: String(x[i.n]).trim(), type: i.k < 0 ? "date" : String(x[i.k]).trim(), owner: i.w < 0 ? "" : String(x[i.w]).trim(), date: d, left: Math.floor((d - now) / D), lead: Number.isFinite(l) ? l : NaN, sure: "fixed" }); });
    }
    ctx.step(0, bad ? "warn" : "ok", `${rows.length} dates read${bad ? `, ${bad} rows without a date left out` : ""}`);
    const pts = [];
    for (const f of ctx.files.counters) {
      const t = await f.table(), i = { n: t.idx([/^(counter|name|item|metric|object)/i, /name|counter/i]), k: t.idx([/type|kind|category/i]), w: t.idx([/owner|team|responsible/i]), d: t.idx([/date|time|day/i]), v: t.idx([/value|used|reading|level/i]), m: t.idx([/limit|max|threshold|capacity/i]), l: t.idx([/renew|lead|notice/i]) };
      const miss = [["counter", i.n], ["date", i.d], ["value", i.v], ["limit", i.m]].filter((x) => x[1] < 0).map((x) => x[0]); if (miss.length) ctx.fail(`${f.name} lacks: ${miss.join(", ")}.`, [{ what: "Columns", how: "counter, type, owner, date, value, limit. Found: " + t.headers.join(", ") }]);
      t.rows.forEach((x) => { const d = TK.parseTime(x[i.d], { offset: 0 }), v = TK.num(x[i.v]), m = TK.num(x[i.m]); if (Number.isFinite(d) && Number.isFinite(v) && Number.isFinite(m) && d <= now + D) pts.push({ n: String(x[i.n]).trim(), type: i.k < 0 ? "counter" : String(x[i.k]).trim(), owner: i.w < 0 ? "" : String(x[i.w]).trim(), x: (d - now) / D, v, m, lead: i.l < 0 ? NaN : TK.num(x[i.l]) }); });
    }
    const flat = [], trends = [];
    TK.groupBy(pts, (p) => p.n).forEach((ps, name) => {
      ps = TK.sortBy(ps, (p) => p.x); const n = ps.length, L = ps[n - 1].m, last = ps[n - 1].v, up = ps[0].v <= L, q = { name, type: ps[0].type, owner: ps[0].owner, lead: ps[n - 1].lead, ps, L, up, last, n };
      if (up ? last >= L : last <= L) { Object.assign(q, { left: Math.floor(ps[n - 1].x), date: now + ps[n - 1].x * D, sure: "reached" }); rows.push(q); trends.push(q); return; }
      if (n < 4) { q.why = `only ${n} reading${n === 1 ? "" : "s"}, four are needed`; flat.push(q); return; }
      const r = TK.linreg(ps.map((p) => p.x), ps.map((p) => p.v)), mx = TK.mean(ps.map((p) => p.x)), my = TK.mean(ps.map((p) => p.v)), sxx = TK.sum(ps.map((p) => (p.x - mx) ** 2)), sse = TK.sum(ps.map((p) => (p.v - r.a - r.b * p.x) ** 2)), se = Math.sqrt(sse / (n - 2) / sxx), sg = up ? 1 : -1, hit = (b) => mx + (L - my) / b;
      Object.assign(q, { a: r.a, b: r.b, se, r2: r.r2 }); trends.push(q);
      if (sg * r.b <= 0) { q.why = "moves away from its limit"; flat.push(q); return; }
      const hi = r.b + 2 * se * sg, lo = r.b - 2 * se * sg; q.raw = hit(r.b); q.left = Math.max(0, Math.floor(q.raw)); q.date = now + q.left * D; q.early = Math.max(0, hit(hi)); q.late = sg * lo > 0 ? Math.max(0, hit(lo)) : Infinity;
      if (q.raw > 3650) { q.why = "more than ten years away at this pace"; flat.push(q); return; }
      q.sure = q.late - q.early > Math.max(q.raw, 14) ? "uncertain" : "trend"; rows.push(q);
    });
    ctx.step(1, trends.some((q) => q.sure === "uncertain") ? "warn" : "ok", `${trends.length} counters fitted with a straight line, ${flat.length} without a date`);
    if (!rows.length) ctx.fail("Nothing on the lists has a date or a trend towards a limit.", [{ what: "Rows", how: "Bring at least one expiry date, or one counter with four readings that moves towards its limit." }]);
    rows.forEach((q) => { q.act = Number.isFinite(q.lead) ? q.left - q.lead : NaN; q.s = q.left < 0 || q.sure === "reached" ? "past" : q.left <= o.red ? "red" : q.left <= o.amber ? "amber" : "ok"; q.lateStart = q.act < 0 && q.s !== "past"; });
    const board = rows.sort((a, b) => a.left - b.left || (a.name < b.name ? -1 : 1)), n = (s) => board.filter((q) => q.s === s).length;
    ctx.step(2, n("past") ? "bad" : n("red") ? "warn" : "ok", `${n("past")} past, ${n("red")} within ${o.red} days, ${n("amber")} within ${o.amber}`);
    return { board, trends, flat, now, past: n("past"), red: n("red"), amber: n("amber"), late: board.filter((q) => q.lateStart), lim: [o.red, o.amber] };
  }
  const COL = { past: "var(--red)", red: "var(--red)", amber: "var(--amber)", ok: "var(--green)" };
  const says = (q) => (q.sure === "reached" ? "limit reached" : q.left < 0 ? `expired ${-q.left} day${q.left === -1 ? "" : "s"} ago` : q.lateStart ? `should have started ${-q.act} day${q.act === -1 ? "" : "s"} ago` : Number.isFinite(q.act) ? (q.act === 0 ? "start today" : `start by ${day(q.date - q.lead * D)}`) : q.sure === "uncertain" ? "uncertain date" : q.sure === "trend" ? "if the pace stays" : "");
  const range = (q) => (q.early === undefined ? "" : `${Math.floor(q.early)} to ${Number.isFinite(q.late) && q.late < 3650 ? Math.floor(q.late) : "open"}`);
  /* own picture: a departures board; three split-flap digits per row, then a runway with the range of the trend */
  function flaps(res, only) {
    const q = res.board.filter((x) => !only || x.type === only).slice(0, 20), w = 960, rh = 44, T = 40, R0 = 560, RW = w - R0 - 16, far = 365, X = (d) => R0 + RW * Math.sqrt(TK.clamp(d, 0, far) / far); let g = `<text x="0" y="16" class="vs">days left</text><text x="128" y="16" class="vs">item</text>`;
    [0, 7, 30, 90, 180, 365].forEach((d) => { g += `<line x1="${X(d).toFixed(1)}" x2="${X(d).toFixed(1)}" y1="22" y2="${T + q.length * rh - 6}" stroke="var(--line)"/><text x="${X(d).toFixed(1)}" y="16" text-anchor="middle" class="vs">${d}</text>`; });
    q.forEach((x, j) => {
      const y = T + j * rh, c = COL[x.s], txt = String(Math.min(999, Math.abs(x.left))).padStart(3, " "); if (x.left < 0) g += `<text x="0" y="${y + 23}" class="vt" fill="${c}">-</text>`;
      [...txt].forEach((ch, k) => { const fx = 10 + k * 33; g += `<rect x="${fx}" y="${y}" width="30" height="34" rx="4" fill="${x.s === "past" ? "var(--red)" : "var(--ink)"}"/><text x="${fx + 15}" y="${y + 25}" text-anchor="middle" class="vb" font-size="22" style="font-size:22px;fill:var(--bg)">${ch.trim()}</text><line x1="${fx}" x2="${fx + 30}" y1="${y + 17}" y2="${y + 17}" stroke="var(--bg)" stroke-width="1.4" opacity=".55"/>`; });
      g += `<text x="128" y="${y + 14}" class="vl">${TK.esc(TK.viz.fit(x.name, 13, true, 400))}</text><text x="128" y="${y + 31}" class="vs"${x.s === "past" || x.lateStart ? ' fill="var(--red)"' : ""}>${TK.esc(TK.viz.fit([x.type, x.owner, says(x)].filter(Boolean).join(" · "), 12, false, 400))}</text>`;
      if (x.early !== undefined) g += `<rect x="${X(x.early).toFixed(1)}" y="${y + 11}" width="${Math.max(4, X(Math.min(x.late, far)) - X(x.early)).toFixed(1)}" height="12" rx="6" fill="${c}" opacity=".25"/>`;
      g += `<line x1="${R0}" x2="${X(x.left).toFixed(1)}" y1="${y + 17}" y2="${y + 17}" stroke="${c}" stroke-width="3"${x.sure === "uncertain" ? ' stroke-dasharray="4 4"' : ""}/><circle cx="${X(x.left).toFixed(1)}" cy="${y + 17}" r="7" fill="${x.sure === "uncertain" ? "var(--surface)" : c}" stroke="${c}" stroke-width="2.5"/>`;
    });
    const y = T + q.length * rh + 12; g += `<circle cx="${R0 + 6}" cy="${y}" r="6" fill="var(--green)"/><text x="${R0 + 18}" y="${y + 4}" class="vs">date</text><rect x="${R0 + 66}" y="${y - 6}" width="34" height="12" rx="6" fill="var(--muted)" opacity=".35"/><text x="${R0 + 106}" y="${y + 4}" class="vs">range of the trend</text><circle cx="${R0 + 234}" cy="${y}" r="6" fill="var(--surface)" stroke="var(--muted)" stroke-width="2.5"/><text x="${R0 + 246}" y="${y + 4}" class="vs">uncertain</text>`;
    return TK.viz.svg(w, y + 14, g);
  }
  function trendSvg(res) {
    const ts = res.trends.filter((q) => q.a !== undefined).sort((a, b) => (a.left === undefined ? 1e9 : a.left) - (b.left === undefined ? 1e9 : b.left)).slice(0, 6), w = 960, cw = 306, ch = 190; let g = "";
    ts.forEach((q, k) => {
      const x0 = (k % 3) * (cw + 21), y0 = Math.floor(k / 3) * (ch + 14), x1 = q.ps[0].x, ahead = q.why ? 60 : TK.clamp(q.raw * 1.12, 30, 200), X = (v) => x0 + 4 + ((cw - 8) * (v - x1)) / (ahead - x1), vs = q.ps.map((p) => p.v).concat(q.L, q.a + q.b * ahead), lo = Math.min(...vs), hi = Math.max(...vs), Y = (v) => y0 + 150 - (96 * (v - lo)) / (hi - lo || 1), l = (b) => { const mx = TK.mean(q.ps.map((p) => p.x)), my = TK.mean(q.ps.map((p) => p.v)), v = my + b * (ahead - mx); return [mx, my, v]; };
      const inside = (v) => TK.clamp(Y(v), y0 + 40, y0 + 162), A = l(q.b + 2 * q.se), B = l(q.b - 2 * q.se);
      g += `<text x="${x0}" y="${y0 + 14}" class="vl">${TK.esc(TK.viz.fit(q.name, 13, true, cw))}</text><line x1="${x0}" x2="${x0 + cw}" y1="${Y(q.L).toFixed(1)}" y2="${Y(q.L).toFixed(1)}" stroke="var(--red)" stroke-width="1.6" stroke-dasharray="6 4"/><text x="${x0 + 2}" y="${(Y(q.L) + (q.up ? -5 : 15)).toFixed(1)}" class="vs" fill="var(--red)">limit ${TK.fmt(q.L)}</text><line x1="${X(0).toFixed(1)}" x2="${X(0).toFixed(1)}" y1="${y0 + 44}" y2="${y0 + 160}" stroke="var(--line)" stroke-width="1.5"/>`;
      g += `<path d="M${X(A[0]).toFixed(1)},${inside(A[1]).toFixed(1)}L${X(ahead).toFixed(1)},${inside(A[2]).toFixed(1)}L${X(ahead).toFixed(1)},${inside(B[2]).toFixed(1)}Z" fill="var(--teal)" opacity=".16"/><line x1="${X(x1).toFixed(1)}" x2="${X(ahead).toFixed(1)}" y1="${inside(q.a + q.b * x1).toFixed(1)}" y2="${inside(q.a + q.b * ahead).toFixed(1)}" stroke="var(--teal)" stroke-width="2"/>`;
      q.ps.forEach((p) => { g += `<circle cx="${X(p.x).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="3.2" fill="var(--ink)"/>`; });
      g += `<text x="${x0}" y="${y0 + 180}" class="vs">${TK.esc(q.why ? q.why : `${q.left} days, range ${range(q)}${q.sure === "uncertain" ? ", uncertain" : ""}`)}</text>`;
    });
    return ts.length ? TK.viz.svg(w, Math.ceil(ts.length / 3) * (ch + 14), g) : "";
  }
  const head = ["item", "type", "owner", "days_left", "date", "start_by", "basis", "range_days", "state"], rows = (res) => res.board.map((q) => [q.name, q.type, q.owner, q.left, day(q.date), Number.isFinite(q.lead) ? day(q.date - q.lead * D) : "", { fixed: "date on the list", reached: "last reading", trend: "straight line", uncertain: "straight line, uncertain" }[q.sure], range(q), q.s === "past" ? "past" : q.lateStart ? "late start" : q.s === "ok" ? "clear" : q.s]);
  const ics = (res) => { const e = (s) => String(s).replace(/([\\;,])/g, "\\$1").replace(/\s+/g, " "), d = (t) => day(t).replace(/-/g, ""); return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Countdown Board//EN"].concat(res.board.filter((q) => q.s !== "past").flatMap((q, i) => { const t = Math.max(res.now, Number.isFinite(q.lead) ? q.date - q.lead * D : q.date); return ["BEGIN:VEVENT", `UID:countdown-${d(res.now)}-${i + 1}`, `DTSTAMP:${d(res.now)}T000000Z`, `DTSTART;VALUE=DATE:${d(t)}`, `DTEND;VALUE=DATE:${d(t + D)}`, `SUMMARY:${e(TK.viz.clip((Number.isFinite(q.lead) ? "Start: " : "Due: ") + q.name, 58))}`, `DESCRIPTION:${e(`Ends ${day(q.date)}`)}`, "END:VEVENT"]; }), ["END:VCALENDAR", ""]).join("\r\n"); };
  TK.tool({
    code: "PT-06", name: "Countdown Board", cat: "Daily patrol",
    value: "Puts everything that will run out on one board, soonest first: certificates, licences, contracts and batteries by date, and filling counters by their trend.",
    who: "For operations managers who keep these dates in five different lists.",
    intro: "Load your expiry dates, your counters, or both. A counter gets a straight line through its readings, and the board says when that line meets the limit and how sure that date is.",
    inputs: [
      { id: "items", name: "Expiry dates", get: "certificate list, licence manager, contract register", fmt: "CSV or Excel: item, type, owner, expiry date, days needed to renew", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "counters", name: "Counters with a limit", get: "monitoring export", fmt: "One row per reading: counter, type, owner, date, value, limit. The limit may lie above or below.", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "now", name: "Date of the check", get: "", fmt: "Days left are counted from here.", field: { type: "text", value: "2026-11-30", sample: true, placeholder: "2026-11-30" } },
      { id: "red", name: "Red within", get: "", fmt: "Days left or fewer.", field: { value: 30, min: 0, step: 1, unit: "days", sample: true } },
      { id: "amber", name: "Amber within", get: "", fmt: "Days left or fewer.", field: { value: 90, min: 1, step: 1, unit: "days", sample: true } },
    ],
    steps: ["Read the dates", "Fit the counters", "Order the board"],
    miss: "One of the two lists is enough. A counter with fewer than four readings gets no date and is named under the board.",
    limits: ["The trend is a straight line. A jump next month, such as a campaign or a new batch of SIM cards, is not in it.", "The range covers the spread of the readings around the line, not a change of pace.", "It reads lists; it does not log in to servers to look at their certificates."],
    sources: ["The date of a counter is where its least-squares line meets the limit. The range repeats this with the slope moved by two standard errors each way; a date is called uncertain when that range is wider than the days left."],
    seo: "One ordered board for certificates, licences, contracts, batteries and filling counters: days left, start-by dates and trends that admit when they are unsure.",
    sample, run, useTz: false,
    facts: (r) => ({ on_board: r.board.length, first_six: r.board.slice(0, 6).map((q) => `${q.name}:${q.left}`).join("; "), past: r.past, red: r.red, amber: r.amber, start_is_late: r.late.map((q) => q.name).sort().join("; "), trends: r.board.filter((q) => q.early !== undefined).map((q) => `${q.name}:${range(q)}`).sort().join("; "), uncertain: r.board.filter((q) => q.sure === "uncertain").map((q) => q.name).sort().join("; "), no_date: r.flat.map((q) => q.name).sort().join("; ") }),
    verdict: (r) => { const n = r.board.find((q) => q.s !== "past"), u = r.board.filter((q) => q.sure === "uncertain").length; return `${r.past ? `<b>${r.past} ${r.past === 1 ? "item is" : "items are"} already past</b>, first of all ${r.board[0].name}. ` : ""}${n ? `Next: <b>${n.name}</b>, ${n.left} day${n.left === 1 ? "" : "s"} left. ` : ""}${r.late.length ? `For ${r.late.length} ${r.late.length === 1 ? "item" : "items"} the renewal should already have started. ` : "No renewal is starting late. "}${u ? `${u} trend ${u === 1 ? "date is" : "dates are"} uncertain.` : ""}`.trim(); },
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Already past", v: String(res.past), d: res.past ? res.board[0].name : "nothing", state: res.past ? "bad" : "good" }, { k: `Within ${res.lim[0]} days`, v: String(res.red), d: "red", state: res.red ? "bad" : "good" }, { k: `Within ${res.lim[1]} days`, v: String(res.amber), d: "amber", state: res.amber ? "warn" : "good" }, { k: "Renewal starts late", v: String(res.late.length), d: "less time left than it takes", state: res.late.length ? "bad" : "good" }]));
      const types = TK.uniq(res.board.map((q) => q.type)), pic = TK.h("div.vizbox"), sel = TK.h("select", { "aria-label": "Type", onchange: () => { pic.innerHTML = flaps(res, sel.value); } }, [["", "Everything"]].concat(types.map((t) => [t, t])).map(([v, t]) => TK.h("option", { value: v }, t))); pic.innerHTML = flaps(res);
      el.append(TK.ui.card(`The board on ${day(res.now)}`, TK.h("div", types.length > 1 ? sel : null, pic), { svg: flaps(res), png: "countdown_board", src: "distance grows with the square root of the days, so the near dates have room" }));
      const t = trendSvg(res); if (t) el.append(TK.ui.card("Counters on their way to a limit", t, { svg: t, png: "counter_trends", note: "Dots: readings. Line: the straight fit. Shade: the slope two standard errors either way. Upright line: the date of the check." }));
      if (res.flat.length) el.append(TK.ui.card("Counters without a date", TK.ui.findings(res.flat.map((q) => ({ tone: "navy", t: q.name, x: `It ${/^only/.test(q.why) ? "has " : q.why.startsWith("more") ? "is " : ""}${q.why}. Last reading ${TK.fmt(q.last, Math.abs(q.last) < 1000 ? 1 : 0)}, limit ${TK.fmt(q.L)}.` })))));
      el.append(TK.ui.card("All rows", TK.ui.table(["Item", "Type", "Owner", "Days left", "Date", "Start by", "Basis", "Range, days", "State"], rows(res).map((x, i) => x.slice(0, 8).concat(TK.ui.pill(x[8], { past: "red", red: "red", "late start": "red", amber: "amber", ok: "green" }[res.board[i].lateStart ? "red" : res.board[i].s]))), { max: 25 })));
    },
    deliver: [
      { name: "Countdown_list", fmt: ["xlsx", "csv"], desc: "The whole board with days left, start-by dates, ranges and owners.", make: (res, fmt) => (fmt === "csv" ? TK.csv.stringify(head, rows(res)) : TK.xlsx.write([{ name: "Board", headers: head, rows: rows(res) }, { name: "No date", headers: ["counter", "reason", "last_reading", "limit"], rows: res.flat.map((q) => [q.name, q.why, q.last, q.L]) }])) },
      { name: "Start_by_dates", fmt: ["ics"], desc: "A calendar file with one all-day entry per item on the day its renewal should start.", make: (res) => ics(res) },
      { name: "Countdown_report", fmt: ["pdf", "docx"], desc: "The board and the trends on paper, with the rows that need a decision.", make: (res, fmt, ctx) => { const t = trendSvg(res), x = rows(res).filter((q) => q[8] !== "clear"); return TK.makeDoc({ title: "Countdown report", subtitle: `Checked on ${day(res.now)}`, meta: TK.reportMeta(ctx), blocks: [{ h: "The board" }, { svg: flaps(res), caption: "Days left; pale bars show the range of a trend" }, { h: "Rows that need a decision" }, x.length ? { table: { headers: ["Item", "Owner", "Days left", "Date", "Start by", "State"], rows: x.map((q) => [q[0], q[2], q[3], q[4], q[5], q[8]]) } } : { p: "No row is past, red or amber." }].concat(t ? [{ h: "Counters" }, { svg: t, caption: "Readings, straight fit and limit" }] : []) }, fmt); } },
    ],
    money: { terms: [{ id: "a", label: "Items past or starting late", auto: (r) => r.past + r.late.length }, { id: "b", label: "Hours of outage or extra work per missed date", ph: "your figure" }, { id: "c", label: "Cost of one hour", unit: "your currency", ph: "your figure" }], ops: ["×", "×"], expr: "a*b*c", result: "Cost if these dates are missed" },
    tech: ["The monthly look at certificates before one takes a voice service down", "Asking for licence budget with a date instead of a feeling", "Replacing batteries in the order in which they fade"],
  });
})();
