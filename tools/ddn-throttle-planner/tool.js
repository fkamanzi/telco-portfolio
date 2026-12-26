/* SEG-02 DDN Throttle Planner */
(function () {
  const DS = TK.range(11).map((i) => i * 50), FS = TK.range(21).map((i) => i * 5), JOIN = 60, UNITS = [[2, "2 seconds"], [60, "1 minute"], [600, "10 minutes"], [3600, "1 hour"], [36000, "10 hours"]];
  /* sample: eight minutes at one gateway with a push message burst; made up for this page */
  function sample() {
    const r = TK.rng(5202), T0 = Date.UTC(2026, 10, 17, 17, 30), rows = [];
    const add = (sec, arp, own, med) => { const t = T0 + Math.floor((sec + r()) * 1000); rows.push([t, arp, r() < own ? Math.max(12, Math.round(med * Math.exp(r.norm(0, 0.55)))) : ""]); };
    for (let s = 0; s < 480; s++) {
      const k = Math.max(0, Math.round(13 + 3 * Math.sin(s / 60) + r.norm(0, 2.4))); for (let i = 0; i < k; i++) { const a = r.pick([2, 5, 6, 8, 8, 9, 9, 9, 12]); add(s, a, a < 9 ? 0.5 : 0.34, 85); }
      if (s >= 214 && s < 262) { const b = Math.round(82 * Math.min(1, (s - 212) / 5) * (0.9 + r() * 0.2)); for (let i = 0; i < b; i++) add(s, r() < 0.86 ? r.pick([9, 9, 12]) : 8, 0.16, 110); }
    }
    rows.sort((a, b) => a[0] - b[0]); const z = (t) => new Date(t).toISOString();
    return { log: [{ name: "idle_downlink_arrivals.csv", data: ["time,arp_level,own_request_after_ms"].concat(rows.map((x) => `${z(x[0])},${x[1]},${x[2]}`)).join("\n") }] };
  }
  /* counts per second for one delay value */
  function series(ev, D, t0, n) { const hi = new Float64Array(n), lo = new Float64Array(n); let saved = 0; ev.forEach((e) => { if (e.own <= D) { saved++; return; } const i = Math.floor((e.t + D - t0) / 1000); (e.low ? lo : hi)[i]++; }); return { hi, lo, saved }; }
  function spans(s, lim) { const out = []; for (let i = 0; i < s.hi.length; i++) if (s.hi[i] + s.lo[i] > lim + 1e-9) { const p = out[out.length - 1]; if (p && i - p[1] <= JOIN) p[1] = i; else out.push([i, i]); } return out; }
  function apply(s, sp, F) { const n = s.hi.length, y = new Float64Array(n); let lost = 0, peak = 0; for (let i = 0; i < n; i++) y[i] = s.hi[i] + s.lo[i]; sp.forEach(([a, b]) => { for (let i = a; i <= b; i++) { y[i] = s.hi[i] + s.lo[i] * (1 - F / 100); lost += (s.lo[i] * F) / 100; } }); for (let i = 0; i < n; i++) if (y[i] > peak) peak = y[i]; return { y, lost, peak }; }
  const timer = (sec) => { for (const [u, t] of UNITS) { const v = Math.ceil(sec / u); if (v <= 31) return { sec: v * u, v, t }; } return { sec: 31 * 36000, v: 31, t: "10 hours" }; };
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, lim = ((o.ceil - o.base) / o.cost) * 100;
    if (!ctx.files.log.length) ctx.fail("A list of downlink arrivals for idle users is needed.", [{ what: "Arrival log", how: "One row per first downlink packet for an idle user at the serving gateway: time with milliseconds, priority level of the bearer, and the time until the device's own service request reached the gateway, if one did." }]);
    if (![o.base, o.cost, o.ceil, o.low, o.maxd].every(Number.isFinite) || o.cost <= 0) ctx.fail("One of the load settings is empty.", [{ what: "Load settings", how: "Read the MME load at two notification rates: the slope is the load per 100 notifications a second, the rest is the load without them." }]);
    if (!(lim > 0)) ctx.fail("The MME is already at or above the ceiling without any notification.", [{ what: "MME load ceiling", how: "It must be higher than the load without notifications." }]);
    const ev = []; let bad = 0, hasOwn = false;
    for (const f of ctx.files.log) {
      const t = await f.table(), it = t.idx([/time|date/i]), ia = t.idx([/arp|prio|level/i]), iw = t.idx([/own|request.*after|modify|service.*ms|after/i]);
      if (it < 0 || ia < 0) ctx.fail(`${f.name} has no time or priority column.`, [{ what: "Columns", how: "time, arp_level, own_request_after_ms (empty when the device did not come by itself)." }]);
      if (iw >= 0) hasOwn = true; t.rows.forEach((x) => { const at = TK.parseTime(x[it]), a = TK.num(x[ia]), w = iw < 0 ? NaN : TK.num(x[iw]); if (!Number.isFinite(at) || !(a >= 1 && a <= 15)) { bad++; return; } ev.push({ t: at, low: a >= o.low, own: Number.isFinite(w) ? w : Infinity }); });
    }
    if (!ev.length) ctx.fail("No row held a readable time and a priority level from 1 to 15.", [{ what: "Arrival log", how: "Times need milliseconds or at least seconds; the level is the ARP priority level." }]);
    ctx.step(0, bad ? "warn" : "ok", `${TK.fmt(ev.length)} arrivals read${bad ? `, ${bad} unreadable left out` : ""}, ${TK.pct(ev.filter((e) => e.low).length / ev.length, 0)} low priority`);
    let t0 = Infinity, t1 = 0; ev.forEach((e) => { if (e.t < t0) t0 = e.t; if (e.t > t1) t1 = e.t; }); t0 = Math.floor(t0 / 1000) * 1000; const n = Math.floor((t1 + 500 - t0) / 1000) + 1;
    if (n > 200000) ctx.fail("The log covers more than two days.", [{ what: "A shorter log", how: "Load the hours around one overload: the values are chosen for that event." }]);
    const grid = DS.map((D) => { const s = series(ev, D, t0, n), sp = spans(s, lim); return { D, s, sp, cells: FS.map((F) => { const a = apply(s, sp, F); return { D, F, peak: a.peak, lost: a.lost, load: o.base + (a.peak * o.cost) / 100, ok: a.peak <= lim + 1e-9 }; }) }; });
    ctx.step(1, "ok", `${DS.length * FS.length} pairs of delay and factor worked out over ${TK.fmt(n)} seconds`);
    const all = grid.flatMap((g) => g.cells).filter((c) => c.D <= o.maxd), good = all.filter((c) => c.ok), near = (a, b) => Math.abs(a - b) < 1e-6;
    const pick = (good.length ? good : all).slice().sort((a, b) => (good.length ? (near(a.lost, b.lost) ? 0 : a.lost - b.lost) : near(a.peak, b.peak) ? 0 : a.peak - b.peak) || a.D - b.D || a.F - b.F)[0];
    const g = grid.find((x) => x.D === pick.D), now = grid[0].cells[0], len = Math.max(0, ...g.sp.map(([a, b]) => b - a + 1)), tm = pick.F ? timer(len) : null;
    ctx.step(2, good.length ? "ok" : "bad", good.length ? `${good.length} pairs keep the MME under ${o.ceil} %; the one that loses least is ${pick.D} ms with ${pick.F} %` : `no pair within ${o.maxd} ms keeps the MME under ${o.ceil} %`);
    return { ev: ev.length, n, t0, lim, grid, pick, now, g, tm, len, met: good.length > 0, hasOwn, saved: g.s.saved, overNow: grid[0].s.hi.reduce((q, h, i) => q + (h + grid[0].s.lo[i] > lim + 1e-9 ? 1 : 0), 0), opts: { ...o }, sel: pick };
  }
  /* own picture: the grid of both settings; each square is the MME load in the worst second */
  function map(res, on) {
    const w = 940, L = 92, T = 58, cw = (w - L - 4) / FS.length, ch = 30; let s = `<text x="${L}" y="14" class="vl">Throttling factor: share of low priority notifications held back, %</text><text x="0" y="${T - 8}" class="vl">Delay</text>`;
    FS.forEach((F, j) => { s += `<text x="${(L + j * cw + cw / 2).toFixed(1)}" y="${T - 8}" text-anchor="middle" class="vs">${F}</text>`; });
    res.grid.forEach((g, i) => { const y = T + i * ch; s += `<text x="0" y="${y + 20}" class="vs"${g.D > res.opts.maxd ? ' opacity=".8"' : ""}>${g.D} ms</text>`;
      g.cells.forEach((c, j) => { const x = L + j * cw, tone = c.ok ? "var(--green)" : c.load > 100 ? "var(--red)" : "var(--amber)", dim = c.D > res.opts.maxd; s += `<g data-k="${i},${j}" style="cursor:pointer"><title>${`${c.D} ms, ${c.F} %: ${TK.fmt(c.peak, 0)} a second at worst, ${TK.fmt(c.lost, 0)} held back`}</title><rect x="${(x + 1).toFixed(1)}" y="${y + 1}" width="${(cw - 2).toFixed(1)}" height="${ch - 2}" rx="3" fill="${tone}"${dim ? ' opacity=".22"' : ""}/><text x="${(x + cw / 2).toFixed(1)}" y="${y + 20}" text-anchor="middle" class="${dim ? "vs" : "vh"}">${TK.fmt(c.load, !c.ok && Math.round(c.load) <= res.opts.ceil ? 1 : 0)}</text></g>`; }); });
    const i = DS.indexOf(res.sel.D), j = FS.indexOf(res.sel.F); s += `<rect x="${(L + j * cw - 1).toFixed(1)}" y="${T + i * ch - 1}" width="${(cw + 2).toFixed(1)}" height="${ch + 2}" rx="5" fill="none" stroke="var(--ink)" stroke-width="3.5"/>`;
    const y = T + DS.length * ch + 12; [["var(--green)", `at or under ${res.opts.ceil} %`], ["var(--amber)", "over your ceiling"], ["var(--red)", "over 100 %"]].forEach(([c, t], q) => { s += `<rect x="${L + q * 190}" y="${y}" width="13" height="13" rx="2" fill="${c}"/><text x="${L + 19 + q * 190}" y="${y + 11}" class="vs">${t}</text>`; }); if (res.opts.maxd < 500) s += `<text x="${w - 4}" y="${y + 11}" text-anchor="end" class="vs">faint rows: longer than your longest delay</text>`;
    const svg = TK.viz.svg(w, y + 20, s); if (!on) return svg; const box = TK.h("div.vizbox", { html: svg }); box.addEventListener("click", (e) => { const k = e.target.closest("[data-k]"); if (k) { const [a, b] = k.dataset.k.split(",").map(Number); on(res.grid[a].cells[b]); } }); return box;
  }
  function timeline(res) {
    const g = res.grid.find((x) => x.D === res.sel.D), a = apply(g.s, g.sp, res.sel.F).y, b = res.grid[0].s, k = Math.max(1, Math.ceil(res.n / 240)), m = Math.ceil(res.n / k), mx = (f) => TK.range(m).map((i) => { let v = 0; for (let j = i * k; j < Math.min(res.n, (i + 1) * k); j++) v = Math.max(v, f(j)); return v; });
    return TK.viz.line([{ name: "with no setting", values: mx((i) => b.hi[i] + b.lo[i]), color: "var(--red)", width: 1.6, noEnd: true }, { name: `${res.sel.D} ms and ${res.sel.F} %`, values: mx((i) => a[i]), color: "var(--teal)", width: 2.2, noEnd: true }], TK.range(m).map((i) => TK.fmtTime(res.t0 + i * k * 1000, { timeOnly: true, sec: true, noZone: true })), { w: 940, h: 270, ymin: 0, ylabel: `notifications a second${k > 1 ? `, highest in ${k} s` : ""}`, limit: { v: res.lim, label: `${TK.fmt(res.lim, 0)} a second: your MME ceiling` }, xstep: Math.ceil(m / 7) });
  }
  const set = (res) => [["Data notification delay", `${res.pick.D} ms`, `value ${res.pick.D / 50} in steps of 50 ms`], ["Throttling factor", `${res.pick.F} %`, "share of low priority notifications the gateway holds back"], ["Throttling delay", res.tm ? TK.fmtDur(res.tm.sec * 1000) : "not used", res.tm ? `value ${res.tm.v} in units of ${res.tm.t}; the longest overload lasts ${res.len} s` : "no throttling is asked for"], ["Low priority", `ARP level ${res.opts.low} to 15`, "your setting at the gateway"]];
  const curve = (res) => res.grid.map((g) => { const c = g.cells.find((x) => x.ok); return [g.D, g.s.saved, TK.fmt(g.cells[0].load, 0) + " %", c ? c.F : "none", c ? Math.round(c.lost) : ""]; });
  TK.tool({
    code: "SEG-02", name: "DDN Throttle Planner", cat: "Traffic segmentation",
    value: "Chooses the downlink data notification delay and throttling factor that keep your MME under its load ceiling, and says what each costs in waiting time and in notifications held back.",
    seo: "Pick the downlink data notification delay and throttling factor that keep an MME under its load ceiling, from your own log of idle user arrivals.",
    who: "For packet core engineers who tune the MME and the serving gateway against push message bursts.",
    intro: "Load the arrivals of downlink packets for idle users around a busy moment. Every pair of delay (0 to 500 ms) and factor (0 to 100 %) is played through the log, second by second.",
    inputs: [
      { id: "log", name: "Arrivals for idle users", get: "a capture between MME and serving gateway, or the gateway's event log", fmt: "CSV or Excel: time with milliseconds, arp_level (1 to 15), own_request_after_ms: how long after the packet the device's own service request completed, empty if none. Leave subscriber numbers out.", accept: ".csv,.xlsx,.txt" },
      { id: "base", name: "MME load without notifications", get: "node statistics", fmt: "Processor load at the same hour, notifications taken out.", field: { value: 58, min: 0, max: 100, step: "any", unit: "%", sample: true } },
      { id: "cost", name: "Load per 100 notifications/s", get: "node statistics", fmt: "How many points of load 100 notifications a second add, paging included.", field: { value: 34, min: 0.01, step: "any", unit: "points", sample: true } },
      { id: "ceil", name: "MME load ceiling", get: "your policy", fmt: "The busiest second must stay at or under it.", field: { value: 80, min: 1, max: 100, step: "any", unit: "%", sample: true } },
      { id: "low", name: "Low priority from ARP level", get: "gateway settings", fmt: "This level and higher numbers may be held back.", field: { value: 9, min: 1, max: 15, step: 1, sample: true } },
      { id: "maxd", name: "Longest delay you accept", get: "your policy", fmt: "Every remaining notification waits this long at most.", field: { value: 200, min: 0, max: 500, step: 50, unit: "ms", sample: true } },
    ],
    steps: ["Read the arrivals", "Play every pair of settings", "Choose the pair"],
    miss: "Without the column for the device's own request, no delay can be shown to save anything, so only the factor is planned and the result says so.",
    limits: ["Load is taken as a straight line in notifications a second. Check the slope near the ceiling on your node.", "Applications that send again after a lost packet add arrivals that a log of the past does not hold.", "Seconds over the ceiling less than 60 s apart are treated as one overload, and throttling is on for the whole of it."],
    sources: [["3GPP TS 23.401", "https://itecspec.com/spec/3gpp-23-401-4-3-7-network-management-functions", "throttling of low priority notifications by the serving gateway at the request of the MME"], ["3GPP TS 29.274, throttling", "https://itecspec.com/spec/3gpp-29-274-8-85-throttling", "factor from 0 to 100 % and the units of the throttling delay"], ["3GPP TS 29.274, delay value", "https://itecspec.com/spec/3gpp-29-274-8-27-delay-value", "notification delay in steps of 50 ms"]],
    sample, run, facts: (r) => ({ arrivals: r.ev, limit_per_s: r.lim, peak_now: r.now.peak, seconds_over: r.overNow, delay_ms: r.pick.D, factor: r.pick.F, peak_after: r.pick.peak, avoided: r.saved, held_back: r.pick.lost, timer_s: r.tm ? r.tm.sec : 0 }),
    verdict: (r) => (r.now.ok ? `The busiest second brings ${TK.fmt(r.now.peak)} notifications and a load of ${TK.fmt(r.now.load, 0)} %, under your ceiling. <b>No delay or throttling is needed</b> for this log.` : r.met ? `Set a delay of <b>${r.pick.D} ms</b> and a throttling factor of <b>${r.pick.F} %</b>. The worst second falls from ${TK.fmt(r.now.load, 0)} % to <b>${TK.fmt(r.pick.load, 0)} %</b> MME load. ${r.pick.D ? `The delay makes ${TK.fmt(r.saved)} notifications unnecessary` : "No delay is used"}; ${r.pick.F ? `the factor holds back ${TK.fmt(r.pick.lost)} low priority ones` : "nothing has to be held back"}.` : `No pair within ${r.opts.maxd} ms brings the MME under ${r.opts.ceil} %. The closest, ${r.pick.D} ms and ${r.pick.F} %, still peaks at <b>${TK.fmt(r.pick.load, 0)} %</b>, because normal and high priority traffic alone is too much.`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Delay to set", v: `${res.pick.D} ms`, d: `${TK.fmt(res.saved)} notifications avoided`, state: "info" }, { k: "Throttling factor", v: `${res.pick.F} %`, d: `${TK.fmt(res.pick.lost)} held back`, state: res.pick.F ? "warn" : "good" }, { k: "Worst second, now", v: `${TK.fmt(res.now.load, 0)} %`, d: `${TK.fmt(res.now.peak)} notifications`, state: res.now.ok ? "good" : "bad" }, { k: "Worst second, after", v: `${TK.fmt(res.pick.load, 0)} %`, d: res.met ? "under your ceiling" : "still over your ceiling", state: res.met ? "good" : "bad" }]));
      const box = TK.h("div"), draw = () => { box.innerHTML = ""; const c = res.sel, svg = map(res), t = timeline(res); const card = TK.ui.card("MME load in the worst second, %", map(res, (x) => { res.sel = x; draw(); }), { svg, png: "delay_and_factor", src: "press a square to see it over time" }); box.append(card, TK.ui.card(`Second by second with ${c.D} ms and ${c.F} %`, t, { svg: t, png: "notifications_per_second", note: `This pair avoids ${TK.fmt(res.grid.find((g) => g.D === c.D).s.saved)} notifications and holds back ${TK.fmt(c.lost)}. Every other downlink packet for an idle user waits ${c.D} ms longer.` })); }; draw(); el.append(box);
      el.append(TK.ui.card("Values to set", TK.ui.table(["Setting", "Value", "How it is coded"], set(res))));
      el.append(TK.ui.card("What each delay buys", TK.ui.table(["Delay, ms", "Notifications avoided", "Worst second, no throttling", "Smallest factor that is enough, %", "Held back"], curve(res)), { note: res.hasOwn ? "" : "The log has no column for the device's own request, so the delay shows no saving." }));
    },
    deliver: [
      { name: "Notification_settings_note", fmt: ["pdf", "docx"], desc: "The values to set, how they are coded, and the picture behind the choice.", make: (res, fmt, ctx) => { const keep = res.sel; res.sel = res.pick; const a = map(res), b = timeline(res); res.sel = keep; return TK.makeDoc({ title: "Downlink data notification settings", subtitle: `${res.pick.D} ms delay, ${res.pick.F} % throttling`, meta: TK.reportMeta(ctx), blocks: [{ h: "Values to set" }, { table: { headers: ["Setting", "Value", "How it is coded"], rows: set(res) } }, { h: "MME load in the worst second, %" }, { svg: a, caption: "Outlined: the chosen pair" }, { h: "Second by second" }, { svg: b, caption: "Notifications a second before and after" }, { h: "What each delay buys" }, { table: { headers: ["Delay, ms", "Avoided", "Worst second, no throttling", "Smallest factor, %", "Held back"], rows: curve(res) } }] }, fmt); } },
      { name: "All_pairs", fmt: ["csv", "xlsx"], desc: "All 231 pairs with the highest rate, the MME load and the notifications held back.", make: (res, fmt) => { const h = ["delay_ms", "factor_pct", "peak_per_s", "mme_load_pct", "held_back", "under_ceiling"], r = res.grid.flatMap((g) => g.cells.map((c) => [c.D, c.F, c.peak, c.load, c.lost, c.ok ? "yes" : "no"])); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Pairs", headers: h, rows: r }]); } },
    ],
    tech: ["Before a large push campaign or a holiday, with a log of the last one", "To replace a throttling value copied from another network", "To show an application owner what a mass push does to the core"],
  });
})();
