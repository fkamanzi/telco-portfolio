/* LC-01 Swap Signal Finder */
(function () {
  const MIN = 60000, H = 3600000, pl = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b || a + "s"}`;
  const loc = (t) => TK.fmtTime(t + TK.time.defaultOffset * MIN, { noZone: true });
  const SIG = [["device", "Other phone", "var(--navy)"], ["jump", "Far from last place", "var(--purple)"], ["pin", "PIN reset", "var(--amber)"], ["money", "Large money out", "var(--red)"], ["channel", "Remote channel", "var(--blue)"]];
  /* sample: six weeks of swaps at eight shops, two of the sixteen agents behave differently */
  function sample() {
    const r = TK.rng(7101), T0 = Date.UTC(2026, 9, 5), sw = ["time,line,shop,agent,channel"], ev = ["time,line,event,device,lat,lon,amount"], ft = (t) => TK.fmtTime(t, { noZone: true, sec: true });
    const rows = [];
    for (let i = 0; i < 430; i++) {
      const line = "25078800" + String(1000 + i * 7), bad = i % 14 === 5 || i % 53 === 9, ag = bad && r() < 0.85 ? r.pick([6, 6, 11]) : r.int(0, 15), shop = "Shop " + "ABCDEFGH"[ag >> 1];
      const t = T0 + r.int(0, 41) * 24 * H + r.int(8 * 60, 18 * 60) * MIN + r.int(0, 59) * 1000, la = -1.95 + r.norm(0, 0.25), lo = 30.06 + r.norm(0, 0.3), dev = "35" + r.int(100000, 999999) + "-" + r.int(100, 999);
      sw.push([ft(t), line, shop, "Agent " + (101 + ag), bad ? r.pick(["call centre", "shop", "shop"]) : r.pick(["shop", "shop", "shop", "shop", "self-care", "call centre"])].join(","));
      const add = (dt, e, d, a, b, amt) => rows.push([t + dt, line, e, d || "", a === undefined ? "" : a.toFixed(4), b === undefined ? "" : b.toFixed(4), amt || ""]);
      if (r() < 0.96) add(-r.int(20, 4000) * MIN, "register", dev, la, lo);
      const nd = bad ? r() < 0.93 : r() < 0.42, far = bad ? r() < 0.8 : r() < 0.05, d2 = nd ? "86" + r.int(100000, 999999) + "-" + r.int(100, 999) : dev, a2 = la + (far ? r.pick([-1, 1]) * (0.7 + r()) : r.norm(0, 0.03)), b2 = lo + (far ? r() * 0.6 : r.norm(0, 0.03));
      add(r.int(1, 25) * MIN, "register", d2, a2, b2);
      if (bad ? r() < 0.9 : r() < 0.07) add(r.int(4, bad ? 40 : 2500) * MIN, "PIN reset");
      if (bad ? r() < 0.88 : r() < 0.35) add(Math.round(bad ? 9 + 60 * r() * r() : r.int(90, 4200)) * MIN, r() < 0.7 ? "cash-out" : "transfer out", "", undefined, undefined, bad ? r.int(9, 60) * 10000 : r.int(1, 26) * 5000);
      if (r() < 0.5) add(r.int(100, 4200) * MIN, "register", d2, a2 + r.norm(0, 0.02), b2);
    }
    rows.sort((x, y) => x[0] - y[0]); rows.forEach((x) => ev.push([ft(x[0])].concat(x.slice(1)).join(",")));
    return { swaps: [{ name: "sim_swaps_oct_nov.csv", data: sw.join("\n") }], events: [{ name: "line_events_oct_nov.csv", data: ev.join("\n") }] };
  }
  async function load(ctx, id, cols, need, how) {
    const out = [];
    for (const f of ctx.files[id] || []) {
      const t = await f.table(), ix = {}; for (const k in cols) ix[k] = t.idx(cols[k]);
      const lab = { t: "time", line: "line", e: "event", id: "IMSI", node: "node", st: "status", since: "barred_since", s: "service" }, miss = need.filter((k) => ix[k] < 0); if (miss.length) ctx.fail(`${f.name} has no column for ${miss.map((k) => lab[k]).join(" and ")}.`, [{ what: "Columns", how }]);
      t.rows.forEach((x, i) => { const o = { row: i + 2 }; for (const k in cols) { const v = ix[k] < 0 ? "" : x[ix[k]]; o[k] = typeof v === "string" ? v.trim() : v; } out.push(o); });
    }
    return out;
  }
  /* chance of k or more out of n when each has probability p */
  function tail(n, k, p) { if (k <= 0) return 1; if (p <= 0) return 0; if (p >= 1) return 1; let lg = 0, s = 0; for (let i = 0; i <= n; i++) { if (i) lg += Math.log((n - i + 1) / i); if (i >= k) s += Math.exp(lg + i * Math.log(p) + (n - i) * Math.log(1 - p)); } return Math.min(1, s); }
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!ctx.files.swaps.length || !ctx.files.events.length) ctx.fail("Both the swap list and the line events are needed.", [{ what: "SIM swap list", how: "Time, line, shop, agent and channel of every SIM swap." }, { what: "Line events", how: "Registrations with device and place, PIN resets and money out, for the same lines and days." }]);
    const sw = await load(ctx, "swaps", { t: [/time|date/i], line: [/^line|msisdn|number|account/i], shop: [/shop|store|outlet|branch/i], agent: [/agent|user|staff|operator/i], ch: [/channel|via/i] }, ["t", "line"], "Name them time and line; shop, agent and channel are used when present.");
    const ev = await load(ctx, "events", { t: [/time|date/i], line: [/^line|msisdn|number|account/i], e: [/^event|type|action/i], dev: [/device|imei|handset/i], lat: [/^lat/i], lon: [/^lon|^lng/i], amt: [/amount|value/i] }, ["t", "line", "e"], "Name them time, line and event; device, lat, lon and amount are used when present.");
    const W = o.window * H, W5 = { device: o.w_device, jump: o.w_jump, pin: o.w_pin, money: o.w_money, channel: o.w_channel }; if (!Object.values(W5).concat(W, o.review, o.large, o.km).every(Number.isFinite)) ctx.fail("One of the settings is empty.", [{ what: "Settings", how: "Give a number for the window, the limits and all five weights. A weight of 0 switches a signal off." }]);
    let bad = 0; const by = new Map(); ev.forEach((x) => { x.t = TK.parseTime(x.t); if (!Number.isFinite(x.t)) { bad++; return; } x.line = String(x.line); if (!by.has(x.line)) by.set(x.line, []); by.get(x.line).push(x); }); by.forEach((l) => l.sort((a, b) => a.t - b.t));
    const list = sw.map((x) => Object.assign(x, { t: TK.parseTime(x.t), line: String(x.line) })).filter((x) => Number.isFinite(x.t) || (bad++, false)); if (!list.length) ctx.fail("No swap has a time that can be read.", [{ what: "time", how: "For example 2026-10-05 14:30:00." }]);
    ctx.step(0, bad ? "warn" : "ok", `${pl(list.length, "swap")} and ${TK.fmt(ev.length)} events read${bad ? `, ${bad} rows without a readable time left out` : ""}`);
    const remote = String(o.remote).toLowerCase().split(/[,;]/).map((x) => x.trim()).filter(Boolean); let noBefore = 0;
    list.forEach((s) => {
      const l = by.get(s.line) || [], reg = (x) => /regist|attach|locat/i.test(x.e), before = l.filter((x) => reg(x) && x.t < s.t), aft = l.filter((x) => x.t >= s.t && x.t <= s.t + W), at = {};
      const b0 = before[before.length - 1], devB = [...before].reverse().find((x) => x.dev), posB = [...before].reverse().find((x) => Number.isFinite(TK.num(x.lat)) && Number.isFinite(TK.num(x.lon))); if (!b0) noBefore++;
      const d = devB && aft.find((x) => reg(x) && x.dev && x.dev !== devB.dev); if (d) at.device = d.t;
      if (posB) { const p = aft.find((x) => { if (!reg(x) || !Number.isFinite(TK.num(x.lat)) || !Number.isFinite(TK.num(x.lon))) return false; x.km = TK.haversine(TK.num(posB.lat), TK.num(posB.lon), TK.num(x.lat), TK.num(x.lon)); return x.km >= o.km; }); if (p) { at.jump = p.t; s.km = p.km; } }
      const pin = aft.find((x) => /pin/i.test(x.e)); if (pin) at.pin = pin.t;
      const outs = aft.filter((x) => /cash.?out|transfer|withdraw|payment/i.test(x.e) && !/\bin\b/i.test(x.e) && TK.num(x.amt) > 0), big = outs.find((x) => TK.num(x.amt) >= o.large); if (big) at.money = big.t;
      if (remote.includes(String(s.ch).toLowerCase())) at.channel = s.t;
      s.at = at; s.first = outs.length ? outs[0].t - s.t : NaN; s.out = TK.sum(outs.map((x) => TK.num(x.amt))); s.score = TK.sum(Object.keys(at).map((k) => W5[k])); s.review = s.score >= o.review; s.id = TK.mask.value(s.line, "msisdn"); s.ev = l.filter((x) => x.t >= s.t - W && x.t <= s.t + W);
    });
    ctx.step(1, noBefore ? "warn" : "ok", noBefore ? `${pl(noBefore, "swap has", "swaps have")} no registration before it, so phone and place could not be compared` : "Every swap has a registration before it");
    const rev = TK.sortBy(list.filter((s) => s.review), (s) => -s.score * 1e9 + (Number.isFinite(s.first) ? s.first / 1000 : 1e8)), rate = rev.length / list.length; ctx.step(2, rev.length ? "warn" : "ok", `${pl(rev.length, "swap")} at or above ${o.review} points`);
    const key = o.by === "shop" ? "shop" : "agent", who = []; TK.groupBy(list.filter((s) => s[key]), (s) => s[key]).forEach((l, k) => who.push({ k: String(k), shop: l[0].shop, n: l.length, hit: l.filter((s) => s.review).length, out: TK.sum(l.filter((s) => s.review).map((s) => s.out)) }));
    who.forEach((g) => { g.p = tail(g.n, g.hit, rate); g.flag = g.hit > 0 && g.p * who.length < 0.05; }); who.sort((a, b) => a.p - b.p || b.hit - a.hit || (a.k < b.k ? -1 : 1)); const odd = who.filter((g) => g.flag);
    ctx.step(3, odd.length ? "bad" : "ok", odd.length ? `${odd.map((g) => g.k).join(", ")} stand out` : `No ${key} stands out`);
    const med = (l) => TK.median(l.map((s) => s.first)) / MIN;
    return { list, rev, who, odd, key, rate, W, opts: Object.assign({}, o), W5, noBefore, medRev: med(rev), medAll: med(list), out: TK.sum(rev.map((s) => s.out)), counts: Object.fromEntries(SIG.map(([k]) => [k, list.filter((s) => s.at[k] !== undefined).length])), countsRev: Object.fromEntries(SIG.map(([k]) => [k, rev.filter((s) => s.at[k] !== undefined).length])) };
  }
  /* own picture: what happened after each swap, on a clock that stretches the first minutes */
  function shape(k, x, y, c) { return k === "device" ? `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" fill="${c}"/>` : k === "jump" ? `<path d="M${x},${y - 8}l8,8l-8,8l-8,-8z" fill="${c}"/>` : k === "pin" ? `<path d="M${x},${y - 8}l8,14h-16z" fill="${c}"/>` : `<circle cx="${x}" cy="${y}" r="${k === "money" ? 8 : 5}" fill="${c}"/>`; }
  function clock(res, max) {
    const l = res.rev.slice(0, max || 14), w = 940, L = 150, R = 110, rh = 30, T = 62, h = T + l.length * rh + 34, top = Math.log10(res.W / MIN), X = (ms) => L + (w - L - R) * Math.max(0, Math.log10(Math.max(1, ms / MIN))) / top; let s = "", lx = L;
    SIG.slice(0, 4).forEach(([k, t, c]) => { s += shape(k, lx + 8, 14, c) + `<text x="${lx + 22}" y="18" class="vs">${t}</text>`; lx += 40 + TK.viz.tw(t, 12); });
    [[1, "1 min"], [10, "10 min"], [60, "1 h"], [360, "6 h"], [1440, "1 day"], [res.W / MIN, `${TK.fmt(res.W / H)} h`]].filter((a, i, z) => a[0] <= res.W / MIN && (i === z.length - 1 || a[0] < res.W / MIN / 1.6)).forEach(([m, t]) => { const x = X(m * MIN); s += `<line x1="${x}" x2="${x}" y1="${T - 14}" y2="${h - 28}" stroke="var(--line)"/><text x="${x}" y="${T - 20}" text-anchor="middle" class="vs">${t}</text>`; });
    s += `<text x="0" y="${T - 20}" class="vs">After the swap</text><text x="${w}" y="${T - 20}" text-anchor="end" class="vs">Out, RWF</text>`;
    l.forEach((q, i) => { const y = T + i * rh + 6, ks = ["device", "jump", "pin", "money"].filter((k) => q.at[k] !== undefined), last = Math.max(0, ...ks.map((k) => q.at[k] - q.t)), used = [];
      s += `<g data-i="${i}" style="cursor:pointer"><rect x="0" y="${y - 14}" width="${w}" height="28" fill="${i % 2 ? "transparent" : "var(--soft)"}" opacity=".55"/><text x="6" y="${y + 4}" class="vl">${TK.esc(q.id)}</text><text x="${L - 14}" y="${y + 4}" text-anchor="end" class="vv">${q.score}</text><line x1="${L}" x2="${X(last)}" y1="${y}" y2="${y}" stroke="var(--muted)" stroke-width="2"/>`;
      ks.sort((a, b) => q.at[a] - q.at[b]).forEach((k) => { let x = X(q.at[k] - q.t); while (used.some((u) => Math.abs(u - x) < 15)) x += 15; used.push(x); s += shape(k, x, y, SIG.find((g) => g[0] === k)[2]); });
      s += `<text x="${w - 6}" y="${y + 4}" text-anchor="end" class="vv">${q.out ? TK.fmt(q.out) : "none"}</text></g>`; });
    return TK.viz.svg(w, h - 8, s + `<text x="0" y="${h - 14}" class="vs">Each row is one swap: masked line, score, and what followed. Signals in the same minute are drawn side by side.</text>`);
  }
  const mins = (m) => (Number.isFinite(m) ? TK.fmtDur(m * MIN) : "none");
  const names = (s) => SIG.filter(([k]) => s.at[k] !== undefined).map((x) => x[1][0].toLowerCase() + x[1].slice(1)).join(", ").replace("pIN", "PIN");
  TK.tool({
    code: "LC-01", name: "Swap Signal Finder", cat: "Lifecycle and subscriber data",
    value: "Scores every SIM swap by what came with it: another phone, a sudden change of place, a PIN reset, a large sum leaving, a remote channel. It then names the agents or shops with more high scores than chance allows.",
    who: "For fraud, mobile money and shop control teams.",
    intro: "Load the swap list and the events of the same lines. You decide how much each signal counts, and the ranking follows your weights.",
    inputs: [
      { id: "swaps", name: "SIM swap list", get: "CRM or SIM administration system", fmt: "CSV or Excel: time, line, shop, agent, channel", accept: ".csv,.xlsx,.txt" },
      { id: "events", name: "Line events", get: "Registrations from the core, PIN resets and money out from the wallet", fmt: "CSV or Excel: time, line, event, device, lat, lon, amount. Include some days before each swap.", accept: ".csv,.xlsx,.txt" },
      { id: "by", name: "Compare by", fmt: "Who is measured against the network average", choice: [["agent", "Agent"], ["shop", "Shop"]] },
      { id: "window", name: "Hours watched after a swap", fmt: "Signals later than this do not count.", field: { value: 72, sample: true, unit: "h", min: 1 } },
      { id: "km", name: "Change of place from", fmt: "Straight-line distance from the last place before the swap.", field: { value: 60, sample: true, unit: "km", min: 1 } },
      { id: "large", name: "Large money out from", fmt: "First single amount at or above this.", field: { value: 90000, sample: true, unit: "RWF", min: 0 } },
      { id: "remote", name: "Remote channels", fmt: "Channel names that count as remote, with commas between.", field: { value: "call centre, self-care", type: "text", sample: true } },
      { id: "w_device", name: "Weight: other phone", fmt: "Common in honest swaps too, so keep it low.", field: { value: 1, sample: true, min: 0 } },
      { id: "w_jump", name: "Weight: change of place", fmt: "Points when the line shows up far away.", field: { value: 2, sample: true, min: 0 } },
      { id: "w_pin", name: "Weight: PIN reset", fmt: "Points when the wallet PIN is reset in the window.", field: { value: 3, sample: true, min: 0 } },
      { id: "w_money", name: "Weight: large money out", fmt: "Points when a large sum leaves.", field: { value: 3, sample: true, min: 0 } },
      { id: "w_channel", name: "Weight: remote channel", fmt: "Points when nobody stood at a counter.", field: { value: 1, sample: true, min: 0 } },
      { id: "review", name: "Review from", fmt: "Swaps with this score or more go on the list.", field: { value: 6, sample: true, unit: "points", min: 1 } },
    ],
    steps: ["Read swaps and events", "Find the state before each swap", "Score the signals", "Compare agents or shops"],
    miss: "A signal whose column is absent is not scored, and swaps with no registration before them are counted openly, because phone and place cannot be compared for those.",
    limits: ["A score is a reason to call the customer back, not proof of fraud. Many honest swaps come with a new phone.", "An agent is named when the count of high scores would come up by chance less than once in twenty across all agents compared. A small agent can still hide.", "Places are compared by straight-line distance between the coordinates in the file, which are often cell sites and not the phone itself."],
    sources: ["Agent comparison: exact binomial tail against the network-wide rate, with the 5 % limit divided by the number of agents compared (Bonferroni correction)."],
    seo: "Score SIM swaps by phone change, distance, PIN reset and money out, and see which agents or shops have too many high scores. Runs in your browser.",
    sample, run,
    facts: (r) => ({ swaps: r.list.length, review: r.rev.length, odd_agents: r.odd.map((g) => g.k).sort().join("|"), first_agent: r.who[0] ? r.who[0].k : "", median_min: r.medRev, median_all_min: r.medAll, amount_out: r.out, device: r.counts.device, jump: r.counts.jump, pin: r.counts.pin, money: r.counts.money, channel: r.counts.channel, no_before: r.noBefore }),
    verdict: (r) => (r.rev.length ? `<b>${pl(r.rev.length, "swap")}</b> of ${TK.fmt(r.list.length)} scored ${r.opts.review} or more.${Number.isFinite(r.medRev) ? ` Half of those that lost money saw the first of it leave within <b>${mins(r.medRev)}</b>.` : " No money left in the window."} ${r.odd.length ? `<b>${r.odd.map((g) => g.k).join(" and ")}</b> ${r.odd.length === 1 ? "has" : "have"} more high scores than chance explains: ${r.odd.map((g) => `${g.hit} of ${g.n}`).join(" and ")}, against ${TK.pct(r.rate, 0)} across the network.` : `No ${r.key} has more of them than chance explains.`}` : `None of the ${TK.fmt(r.list.length)} swaps reached ${r.opts.review} points with your weights.`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Swaps to review", v: TK.fmt(res.rev.length), d: `${TK.pct(res.rate)} of ${TK.fmt(res.list.length)}`, state: res.rev.length ? "bad" : "good" }, { k: "Swap to first money out", v: mins(res.medRev), d: `median of reviewed; ${mins(res.medAll)} for all`, state: "warn" }, { k: "Money out on them", v: "RWF " + TK.fmt(res.out), d: `within ${TK.fmt(res.W / H)} h of the swap`, state: "info" }, { k: res.key === "shop" ? "Shops that stand out" : "Agents that stand out", v: String(res.odd.length), d: res.odd.map((g) => g.k).join(", ") || "none", state: res.odd.length ? "bad" : "good" }]));
      if (res.rev.length) {
        const c = clock(res), card = TK.ui.card("The clock after the swap", c, { svg: c, png: "swap_clock", src: "highest scores first; press a row for its events" }), box = TK.h("div"); card.append(box);
        const show = (i) => { const s = res.rev[i]; box.innerHTML = ""; box.append(TK.h("p.note", TK.h("b", s.id), `, swapped ${loc(s.t)} by ${s.agent || "an unnamed agent"}${s.shop ? ` at ${s.shop}` : ""}, row ${s.row} of the swap list. Signals: ${names(s)}.`), TK.ui.table(["Local time", "From the swap", "Event", "Amount, RWF"], s.ev.map((x) => [loc(x.t), (x.t < s.t ? "before, " : "after ") + TK.fmtDur(x.t - s.t), x.e, Number.isFinite(TK.num(x.amt)) ? TK.num(x.amt) : ""]))); };
        card.querySelectorAll("[data-i]").forEach((g) => g.addEventListener("click", () => show(Number(g.dataset.i)))); show(0); el.append(card);
      }
      el.append(TK.ui.card(res.key === "shop" ? "Shops against the network" : "Agents against the network", TK.ui.table([res.key === "shop" ? "Shop" : "Agent", "Swaps", "To review", "Share", "Expected", "Chance of this", ""], res.who.map((g) => [g.k, g.n, g.hit, TK.pct(g.hit / g.n, 0), TK.fmt(g.n * res.rate, 1), g.p < 0.0001 ? "under 0.01 %" : TK.pct(g.p, 2), g.flag ? TK.ui.pill("look closer", "red") : ""]), { max: 20 }), { note: "Expected is what this many swaps would give at the network-wide rate." }));
      el.append(TK.ui.card("How often each signal came up", TK.ui.table(["Signal", "Your weight", "In all swaps", "Among those to review"], SIG.map(([k, t]) => [t, res.W5[k], TK.pct(res.counts[k] / res.list.length, 0), res.rev.length ? TK.pct(res.countsRev[k] / res.rev.length, 0) : "none"])), { note: "A signal that is nearly as common in all swaps as in the reviewed ones tells you little: lower its weight." }));
    },
    deliver: [
      { name: "Swap_review_list", fmt: ["xlsx", "csv"], desc: "Every swap at or above your limit with score, signals, time to first money out and its row in your file. Lines are masked.", make: (res, fmt) => { const h = ["row_in_swap_list", "masked_line", "swap_local_time", "shop", "agent", "channel", "score", "signals", "minutes_to_first_money_out", "money_out"], r = res.rev.map((s) => [s.row, s.id, loc(s.t), s.shop, s.agent, s.ch, s.score, names(s), Number.isFinite(s.first) ? Math.round(s.first / MIN) : "", s.out]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Review", headers: h, rows: r }, { name: "Agents", headers: ["name", "swaps", "to_review", "chance", "stands_out"], rows: res.who.map((g) => [g.k, g.n, g.hit, g.p, g.flag ? "yes" : ""]) }]); } },
      { name: "Swap_signal_report", fmt: ["pdf", "docx"], desc: "The clock picture, the agent comparison and the weights used, for the fraud meeting.", make: (res, fmt, ctx) => TK.makeDoc({ title: "SIM swap signals", subtitle: `${pl(res.rev.length, "swap")} to review out of ${TK.fmt(res.list.length)}`, meta: TK.reportMeta(ctx), blocks: [{ h: "After the swap" }].concat(res.rev.length ? [{ svg: clock(res), caption: "Time after the swap, highest scores first" }] : [{ p: "No swap reached the limit." }], [{ h: "Who made them" }, { table: { headers: ["Name", "Swaps", "To review", "Expected", "Stands out"], rows: res.who.slice(0, 30).map((g) => [g.k, g.n, g.hit, TK.fmt(g.n * res.rate, 1), g.flag ? "yes" : ""]) } }, { h: "Weights used" }, { table: { headers: ["Signal", "Points"], rows: SIG.map(([k, t]) => [t, res.W5[k]]) } }]) }, fmt) },
    ],
    money: { terms: [{ id: "n", label: "Swaps to review", auto: (r) => r.rev.length }, { id: "a", label: "Average money out on them", unit: "RWF", auto: (r) => (r.rev.length ? r.out / r.rev.length : NaN) }, { id: "p", label: "Share that prove to be fraud, %", ph: "e.g. 40" }], ops: ["×", "×"], expr: "n*a*p/100", result: "Customer money at stake in this period", unit: "RWF" },
    tech: ["Set a hold on large transfers that covers the time in which money really leaves", "Pick the agents whose swaps an auditor should listen to first", "Test new weights on past swaps before they go into a live rule"],
  });
})();
