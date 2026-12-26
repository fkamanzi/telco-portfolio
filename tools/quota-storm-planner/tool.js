/* BIL-04 Quota Storm Planner */
(function () {
  const HZ = 3600, SIZES = [10, 25, 50, 100, 200, 400, 800, 1600], SPREADS = [0, 5, 10, 20, 30, 50];
  /* sample: active sessions by hour and use, made up for this page */
  function sample() {
    const r = TK.rng(4404), rows = ["hour,use,sessions,avg_kbps"], uses = [["background", 60000, 6], ["browsing and chat", 14000, 300], ["video", 3500, 2200], ["large downloads", 260, 12000]];
    for (let h = 0; h < 24; h++) uses.forEach(([u, n, k], i) => { const shape = 0.35 + 0.65 * Math.exp(-(((h - (i > 1 ? 20.5 : 19)) / 5.5) ** 2)) + (h < 2 ? 0.15 : 0); rows.push(`${h},${u},${Math.round((i ? n * shape : n * (0.82 + 0.18 * shape)) * (0.97 + r() * 0.06))},${Math.round(k * (0.95 + r() * 0.1))}`); });
    return { load: [{ name: "active_sessions_by_hour.csv", data: rows.join("\n") }] };
  }
  /* time between two requests of one session: the quota is used up or its validity runs out, whichever is first */
  const every = (kbps, mb, valid) => Math.min(valid, kbps > 0 ? (mb * 8000) / kbps : Infinity);
  const steady = (use, mb, valid, s) => TK.sum(use.map((u) => u.n / (every(u.kbps, mb, valid) * (1 - s / 2))));
  /* expected renewals in each second after all sessions came back within w seconds. The k-th renewal of a session falls at (its return) + k intervals, each drawn evenly between a and b */
  const FACT = [1]; for (let i = 1; i < 16; i++) FACT.push(FACT[i - 1] * i);
  const phi = (z) => { const x = Math.abs(z) / Math.SQRT2, t = 1 / (1 + 0.3275911 * x), e = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-x * x); return z >= 0 ? (1 + e) / 2 : (1 - e) / 2; };
  function area(k, d, x) {   // area under the chance curve of k even draws of width d, up to x: exact to twelve draws, a bell curve after that
    if (x <= 0) return 0; if (x >= k * d) return x - (k * d) / 2;
    if (k <= 12) { const u = x / d; let r = 0, c = 1; for (let j = 0; j <= k && j < u; j++) { r += (j % 2 ? -c : c) * Math.pow(u - j, k + 1); c = (c * (k - j)) / (j + 1); } return (d * r) / FACT[k + 1]; }
    const sd = d * Math.sqrt(k / 12), z = (x - (k * d) / 2) / sd; return sd * (z * phi(z) + Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI));
  }
  function waves(use, mb, valid, w, s) {
    const out = new Float64Array(HZ);
    use.forEach((u) => { const T = every(u.kbps, mb, valid), a = T * (1 - s), d = T * s; if (!u.n) return;
      for (let k = 1; k * a < HZ && k < 5000; k++) { const t0 = Math.floor(k * a), t1 = Math.min(HZ, Math.ceil(k * T + w)); let f = 0; for (let t = t0; t < t1; t++) { const x = t + 1 - k * a, g = (area(k, d, x) - area(k, d, x - w)) / w; out[t] += u.n * Math.max(0, g - f); f = g; } }
    }); return out;
  }
  const peakOf = (a) => { let m = 0, i = 0; a.forEach((v, k) => { if (v > m + 1e-9) { m = v; i = k; } }); return { v: m, t: i }; };
  /* traffic that runs on without a quota during an outage of D seconds, when the service is allowed to continue */
  const bare = (use, mb, valid, D) => TK.sum(use.map((u) => { const T = every(u.kbps, mb, valid), sec = D < T ? (D * D) / (2 * T) : D - T / 2; return (u.n * u.kbps * sec) / 8000; }));
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts;
    if (!ctx.files.load.length) ctx.fail("The load of the day is needed.", [{ what: "Active sessions by hour", how: "One row per hour and kind of use: hour, use, sessions, avg_kbps." }]);
    const bad = [["quota", "Quota size", o.quota > 0], ["valid", "Validity time", o.valid > 0], ["spread", "Random spread from 0 to 95 %", o.spread >= 0 && o.spread <= 95], ["cap", "Capacity", o.cap > 0], ["back", "Seconds the return is spread over", o.back >= 1], ["out", "Outage length", o.out > 0], ["groups", "Quotas per session", o.groups > 0], ["price", "Value of one MB", o.price >= 0]].filter((x) => !x[2]);
    if (bad.length) ctx.fail("Some settings are empty or out of range.", bad.map((x) => ({ what: x[1], how: "Put in your own figure." })));
    const by = new Map(); let skip = 0;
    for (const f of ctx.files.load) { const t = await f.table(), ix = { h: t.idx([/hour|time/i]), u: t.idx([/use|class|type|service/i]), n: t.idx([/session|users|subs/i]), k: t.idx([/kbps|kbit|rate|speed/i]) }; if (ix.h < 0 || ix.n < 0 || ix.k < 0) ctx.fail(`${f.name} has no column for the hour, the sessions or the speed.`, [{ what: "Columns", how: "Name them hour, use, sessions, avg_kbps." }]); t.rows.forEach((x) => { const h = String(x[ix.h]).trim(), n = TK.num(x[ix.n]), k = TK.num(x[ix.k]); if (!Number.isFinite(n) || !Number.isFinite(k) || n < 0 || k < 0) { skip++; return; } const u = ix.u < 0 ? "all" : String(x[ix.u]).trim(); if (!by.has(h)) by.set(h, new Map()); const g = by.get(h), q = g.get(u) || { days: 0, n: 0, nk: 0 }; q.days++; q.n += n; q.nk += n * k; g.set(u, q); }); }
    by.forEach((g, h) => by.set(h, [...g].map(([use, q]) => ({ use, n: (q.n / q.days) * o.groups, kbps: q.n ? q.nk / q.n / o.groups : 0 })))); if ([...by.values()].some((g) => g.length > 60)) ctx.fail("One hour holds more than 60 kinds of use.", [{ what: "Active sessions by hour", how: "Put similar uses together: four to ten rows an hour are enough." }]);
    if (!by.size) ctx.fail("No row holds sessions and a speed.", [{ what: "Active sessions by hour", how: "Check the number format of the two columns." }]);
    ctx.step(0, skip ? "warn" : "ok", `${by.size} hours read${skip ? `, ${skip} rows left out` : ""}`);
    const s = o.spread / 100, hours = [...by].map(([h, use]) => ({ h, use, n: TK.sum(use.map((u) => u.n)), rate: steady(use, o.quota, o.valid, s), volume: TK.sum(use.filter((u) => u.kbps > 0 && (o.quota * 8000) / u.kbps < o.valid).map((u) => u.n / (every(u.kbps, o.quota, o.valid) * (1 - s / 2)))) })), top = hours.reduce((a, b) => (b.rate > a.rate + 1e-9 ? b : a));
    ctx.step(1, top.rate > o.cap ? "bad" : "ok", `${TK.fmt(top.rate)} requests a second in hour ${top.h}`);
    const curve = waves(top.use, o.quota, o.valid, o.back, s), pk = peakOf(curve), ret = top.n / o.back; let over = 0, q = 0, qMax = 0, clear = 0;
    for (let t = 0; t < HZ; t++) { const c = curve[t] + (t < o.back ? Math.min(1, o.back - t) * ret : 0); if (c > o.cap) over++; q = Math.max(0, q + c - o.cap); if (q > qMax) qMax = q; if (q > 0) clear = t + 1; }
    ctx.step(2, Math.max(ret, pk.v) > o.cap ? "bad" : "ok", `return wave ${TK.fmt(ret)} a second, renewal wave ${TK.fmt(pk.v)} a second`);
    const sizes = TK.uniq(SIZES.concat(o.quota)).sort((a, b) => a - b), spreads = TK.uniq(SPREADS.concat(o.spread)).sort((a, b) => a - b), D = o.out * 60;
    const cost = (mb) => { const m = bare(top.use, mb, o.valid, D); return { mb, free: m, money: m * o.price, held: top.n * mb * o.price, rate: steady(top.use, mb, o.valid, s) }; };
    const grid = sizes.map((mb) => Object.assign(cost(mb), { cells: spreads.map((p) => (mb === o.quota && p === o.spread ? pk.v : peakOf(waves(top.use, mb, o.valid, o.back, p / 100)).v)) }));
    const okCells = []; grid.forEach((g) => g.cells.forEach((v, j) => { if (v <= o.cap && g.rate <= o.cap) okCells.push({ mb: g.mb, spread: spreads[j], v, money: g.money, held: g.held }); })); okCells.sort((a, b) => a.held - b.held || a.spread - b.spread); const now = grid.find((g) => g.mb === o.quota);
    ctx.step(3, okCells.length ? "ok" : "warn", `${okCells.length} of ${sizes.length * spreads.length} combinations stay under your capacity`);
    return { hours, top, curve, pk, ret, over, qMax, clear, stuck: q > 0, sizes, spreads, grid, now, ok: okCells[0] || null, okN: okCells.length, cap: o.cap, back: o.back, quota: o.quota, valid: o.valid, spread: o.spread, out: o.out, cur: "RWF", needSec: Math.ceil(top.n / o.cap) };
  }
  /* own picture: quota size across, spread down, peak of the renewal wave in each cell, with the cost of each size under it */
  function field(res) {
    const w = 940, L = 124, T = 62, cw = (w - L - 6) / res.sizes.length, rh = 40, H = res.spreads.length * rh; let s = `<text x="${L}" y="16" class="vt">Quota size, MB</text><text x="0" y="${T - 12}" class="vs">Random spread</text>`;
    const col = (v) => { const x = v / res.cap; return x <= 1 ? `color-mix(in srgb, var(--green) ${Math.round(45 + 45 * x)}%, var(--mix))` : `color-mix(in srgb, ${x < 1.5 ? "var(--amber)" : "var(--red)"} ${Math.round(Math.min(95, 62 + 10 * x))}%, var(--mix))`; };
    res.grid.forEach((g, i) => { const x = L + i * cw; s += `<text x="${x + cw / 2}" y="${T - 12}" text-anchor="middle" class="vl">${TK.fmt(g.mb)}</text>`; g.cells.forEach((v, j) => { const y = T + j * rh, me = g.mb === res.quota && res.spreads[j] === res.spread, best = res.ok && g.mb === res.ok.mb && res.spreads[j] === res.ok.spread; s += `<rect x="${x + 2}" y="${y + 2}" width="${cw - 4}" height="${rh - 4}" rx="6" fill="${col(v)}"/><text x="${x + cw / 2}" y="${y + 25}" text-anchor="middle" class="${v / res.cap > 0.45 ? "vh" : "vv"}"${v / res.cap > 0.45 ? "" : ' fill="var(--lo)"'}>${TK.fmt(v)}</text>`; if (me || best) s += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="${rh - 2}" rx="7" fill="none" stroke="var(--ink)" stroke-width="${me ? 3 : 2}" ${me ? "" : 'stroke-dasharray="5 4"'}/>`; }); });
    res.spreads.forEach((p, j) => (s += `<text x="${L - 14}" y="${T + j * rh + 25}" text-anchor="end" class="vl">${TK.fmt(p, Number.isInteger(p) ? 0 : 1)} %</text>`));
    let y = T + H + 16; const row = (name, sub, f, c) => { const m = Math.max(...res.grid.map(f), 1e-9); s += `<text x="0" y="${y + 24}" class="vl">${name}</text><text x="0" y="${y + 40}" class="vs">${sub}</text>`; res.grid.forEach((g, i) => { const h = (40 * f(g)) / m, x = L + i * cw; s += `<rect x="${x + 10}" y="${y + 42 - h}" width="${cw - 20}" height="${Math.max(1.5, h)}" rx="2" fill="${c}"/><text x="${x + cw / 2}" y="${y + 58}" text-anchor="middle" class="vs">${big(f(g))}</text>`; }); y += 74; };
    row("Money at risk", `${TK.fmt(res.out)} min outage`, (g) => g.money, "var(--red)"); row("Credit held", "in open quotas", (g) => g.held, "var(--navy)");
    s += `<rect x="${L}" y="${y + 2}" width="16" height="12" rx="3" fill="none" stroke="var(--ink)" stroke-width="3"/><text x="${L + 24}" y="${y + 13}" class="vs">your setting now</text><rect x="${L + 160}" y="${y + 2}" width="16" height="12" rx="3" fill="none" stroke="var(--ink)" stroke-width="2" stroke-dasharray="4 3"/><text x="${L + 184}" y="${y + 13}" class="vs">least credit held while under ${TK.fmt(res.cap)} a second</text>`; return TK.viz.svg(w, y + 22, s);
  }
  const big = (v) => (v >= 1e9 ? TK.fmt(v / 1e9, 1) + " bn" : v >= 1e6 ? TK.fmt(v / 1e6, 1) + " m" : v >= 1e4 ? TK.fmt(v / 1e3, 0) + " k" : TK.fmt(v));
  /* the hour after the charging system comes back */
  function hourAfter(res) {
    const w = 940, h = 320, L = 62, R = 14, T = 34, B = 40, step = 5, n = HZ / step, a = TK.range(n).map((i) => { let m = 0; for (let k = 0; k < step; k++) m += res.curve[i * step + k] / step; return m; }), ret = TK.range(n).map((i) => (i * step < res.back ? (res.ret * Math.min(step, res.back - i * step)) / step : 0)), mx = Math.max(res.cap, ...a.map((v, i) => v + ret[i])) * 1.05, nk = TK.viz.nice(0, mx, 5), X = (i) => L + ((w - L - R) * i) / n, Y = (v) => T + (h - T - B) * (1 - v / nk.hi); let s = `<text x="${L}" y="16" class="vs">Requests a second</text>`;
    nk.ticks.forEach((t) => (s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.fmt(t)}</text>`));
    a.forEach((v, i) => { const x = X(i), bw = X(1) - X(0) + 0.3; if (v > 0) s += `<rect x="${x.toFixed(1)}" y="${Y(v).toFixed(1)}" width="${bw.toFixed(2)}" height="${(Y(0) - Y(v)).toFixed(1)}" shape-rendering="crispEdges" fill="${v > res.cap ? "var(--red)" : "var(--teal)"}"/>`; if (ret[i]) s += `<rect x="${x.toFixed(1)}" y="${Y(v + ret[i]).toFixed(1)}" width="${bw.toFixed(2)}" height="${(Y(0) - Y(ret[i])).toFixed(1)}" shape-rendering="crispEdges" fill="var(--navy)"/>`; });
    s += `<line x1="${L}" x2="${w - R}" y1="${Y(res.cap)}" y2="${Y(res.cap)}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="7 5"/><text x="${w - R}" y="${Y(res.cap) - 7}" text-anchor="end" class="vl">capacity ${TK.fmt(res.cap)}</text>`; for (let m = 0; m <= 60; m += 10) s += `<text x="${X((m * 60) / step)}" y="${h - 20}" text-anchor="${m === 60 ? "end" : m ? "middle" : "start"}" class="vs">${m} min</text>`;
    [["var(--navy)", "sessions coming back"], ["var(--teal)", "quota renewals"], ["var(--red)", "renewals above capacity"]].forEach(([c, t], i) => (s += `<rect x="${L + 150 + i * 185}" y="6" width="12" height="12" rx="2" fill="${c}"/><text x="${L + 168 + i * 185}" y="16" class="vs">${t}</text>`)); return TK.viz.svg(w, h, s);
  }
  const H = (res) => ["Quota MB", "Steady requests/s", ...res.spreads.map((p) => `Peak/s at ${p} % spread`), "MB passed without quota", "Money at risk", "Credit held"], Rw = (g) => [g.mb, g.rate, ...g.cells, g.free, g.money, g.held];
  TK.tool({
    code: "BIL-04", name: "Quota Storm Planner", cat: "Charging and billing",
    value: "Works out how many credit requests a second your online charging system must answer for a given quota size, and how high the wave is when all sessions renew together after an outage.",
    seo: "Work out credit control requests per second for each quota size, and the wave of renewals after a charging outage, against your own capacity.",
    who: "For online charging, packet core and prepaid teams.",
    intro: "Small quotas keep little credit open but ask often. Large ones ask rarely and leave more traffic unpaid when charging is down. Put in your own load and see where both stay acceptable.",
    inputs: [
      { id: "load", name: "Active sessions by hour", get: "packet core statistics for one day", fmt: "CSV or Excel: hour, use (any name for a kind of traffic), sessions, avg_kbps per session. When an hour and use appear on several days, their average is taken", accept: ".csv,.xlsx,.txt" },
      { id: "quota", name: "Quota size", get: "charging system", fmt: "Volume granted each time.", field: { value: 50, sample: true, unit: "MB", min: 0.1, step: "any" } },
      { id: "valid", name: "Validity time", get: "charging system", fmt: "A session asks again after this time even if the quota is not used up.", field: { value: 1800, sample: true, unit: "s", min: 1, step: "any" } },
      { id: "spread", name: "Random spread", get: "your plan", fmt: "Each renewal comes up to this share earlier, by chance.", field: { value: 5, sample: true, unit: "%", min: 0, max: 95, step: "any" } },
      { id: "cap", name: "Capacity", get: "charging system licence or test", fmt: "Requests a second it can answer.", field: { value: 500, sample: true, unit: "per s", min: 1, step: "any" } },
      { id: "back", name: "Return spread over", get: "your restart plan", fmt: "Seconds in which all sessions ask again once charging is back.", field: { value: 120, sample: true, unit: "s", min: 1, step: 1 } },
      { id: "out", name: "Outage length", get: "your scenario", fmt: "Traffic is assumed to go on during the outage.", field: { value: 20, sample: true, unit: "min", min: 0.1, step: "any" } },
      { id: "groups", name: "Quotas per session", get: "policy rules", fmt: "Rating groups active in one session. Traffic is split evenly between them.", field: { value: 1, sample: true, min: 0.1, step: "any" } },
      { id: "price", name: "Value of one MB", get: "finance", fmt: "For the money at risk and the credit held.", field: { value: 1.5, sample: true, unit: "RWF", min: 0, step: "any" } },
    ],
    steps: ["Read the load", "Requests in a normal hour", "The wave after an outage", "Try other sizes and spreads"], useTz: false,
    miss: "A row without sessions or speed is left out and counted. An empty setting stops the run.",
    limits: ["Figures are expected values. Real traffic moves around them, so keep a margin under your capacity.", "Each kind of use runs at its average speed. Add more rows if your sessions differ widely.", "Requests at the start and end of sessions are not in the count. Add your session setup and release rate to it.", "Messages repeated after a time-out would add to the wave. The queue figure shows when that begins."],
    sources: [["IETF RFC 8506", "https://www.rfc-editor.org/rfc/rfc8506.html", "credit-control requests, granted units, validity time, and what a client does when the server does not answer"], ["3GPP TS 32.299", "https://www.3gpp.org/dynareport/32299.htm", "quota handling in 3GPP online charging"]],
    sample, run,
    facts: (r) => ({ busy_hour: r.top.h, steady: r.top.rate, sessions: r.top.n, return_peak: r.ret, renewal_peak: r.pk.v, over_seconds: Math.round(r.over / 20) * 20, queue: r.qMax, money: r.now.money, held: r.now.held, best_size: r.ok ? r.ok.mb : "none", best_spread: r.ok ? r.ok.spread : "none" }),
    verdict: (r) => `At ${TK.fmt(r.quota, r.quota % 1 ? 1 : 0)} MB the busy hour (${TK.esc(r.top.h)}) needs <b>${TK.fmt(r.top.rate)} requests a second</b> against a capacity of ${TK.fmt(r.cap)}. After an outage the first renewals peak at <b>${TK.fmt(r.pk.v)}</b> a second${r.pk.v > r.cap ? ", more than the system can answer" : ", which fits"}. ${r.ok ? (r.ok.mb === r.quota && r.ok.spread === r.spread ? "Your setting is already the one that holds the least credit." : `The setting that fits and holds the least credit is ${TK.fmt(r.ok.mb)} MB with a ${TK.fmt(r.ok.spread)} % spread.`) : "None of the sizes and spreads tried here fits, so the capacity has to grow."}`,
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Requests a second, busy hour", v: TK.fmt(res.top.rate), d: `${TK.pct(res.top.rate / res.cap, 0)} of capacity`, state: res.top.rate > res.cap ? "bad" : res.top.rate > 0.8 * res.cap ? "warn" : "good" }, { k: "Sessions back per second", v: TK.fmt(res.ret), d: res.ret > res.cap ? `spread it over ${TK.fmt(res.needSec)} s to fit` : "fits the capacity", state: res.ret > res.cap ? "bad" : "good" }, { k: "Renewal wave per second", v: TK.fmt(res.pk.v), d: `${TK.fmt((res.pk.t + 1) / 60, 1)} min after the return`, state: res.pk.v > res.cap ? "bad" : "good" }, { k: "Longest queue", v: TK.fmt(res.qMax), d: res.qMax > 0 ? (res.stuck ? "not empty after an hour" : `empty after ${TK.fmt(res.clear / 60, 0)} min`) : "no request waits", state: res.qMax > 0 ? "warn" : "good" }, { k: "Money at risk", v: big(res.now.money), d: `RWF in ${TK.fmt(res.out)} min without charging`, state: "info" }]));
      const f = field(res); el.append(TK.ui.card("Peak of the renewal wave, for each size and spread", f, { svg: f, png: "quota_field", src: "requests a second in the hour after the return" }));
      const c = hourAfter(res); el.append(TK.ui.card("The hour after charging comes back", c, { svg: c, png: "renewal_waves", src: `hour ${res.top.h}, your present setting` }));
      el.append(TK.ui.card("The day, hour by hour", TK.viz.columns(res.hours.map((x) => ({ label: x.h, value: x.rate, color: x.rate > res.cap ? "var(--red)" : undefined })), { w: 940, h: 230, limit: res.cap < 1.3 * res.top.rate ? { v: res.cap, label: "capacity" } : undefined }), { src: "requests a second by hour of day, no outage" }));
      el.append(TK.ui.card("Who asks, in the busy hour", TK.ui.table(["Use", "Sessions", "Average kbit/s", "Asks again after, s", "Reason", "Requests/s"], res.top.use.map((u) => { const T = every(u.kbps, res.quota, res.valid); return [u.use, u.n, u.kbps, T, T < res.valid ? "quota used up" : "validity time", u.n / (T * (1 - res.spread / 200))]; }), { dec: 0 })));
    },
    deliver: [
      { name: "Quota_size_comparison", fmt: ["xlsx", "csv"], desc: "Every size and spread tried, with steady load, wave peak, money at risk and credit held.", make: (res, fmt) => (fmt === "csv" ? TK.csv.stringify(H(res), res.grid.map(Rw)) : TK.xlsx.write([{ name: "Sizes", headers: H(res), rows: res.grid.map(Rw) }, { name: "Day", headers: ["Hour", "Sessions", "Requests/s", "From used-up quotas"], rows: res.hours.map((x) => [x.h, x.n, x.rate, x.volume]) }, { name: "Hour after outage", headers: ["Second", "Renewals/s"], rows: TK.range(HZ / 10).map((i) => [i * 10, res.curve[i * 10]]) }])) },
      { name: "Quota_plan", fmt: ["pdf", "docx"], desc: "The recommendation with both pictures, for the change request.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Quota plan", subtitle: res.ok ? `${TK.fmt(res.ok.mb)} MB with ${TK.fmt(res.ok.spread)} % spread stays under ${TK.fmt(res.cap)} requests a second` : "No tried setting stays under the capacity", meta: TK.reportMeta(ctx), blocks: [{ h: "Peak for each size and spread" }, { svg: field(res), caption: "Requests a second after the return" }, { h: "The hour after charging comes back" }, { svg: hourAfter(res), caption: "Present setting" }, { h: "Settings used" }, { kv: [["Quota size", `${res.quota} MB`], ["Validity time", `${res.valid} s`], ["Random spread", `${res.spread} %`], ["Capacity", `${res.cap} requests a second`], ["Return spread over", `${res.back} s`], ["Outage", `${res.out} min`]] }] }, fmt) },
    ],
    money: { terms: [{ id: "m", label: "Money at risk in one outage", auto: (r) => r.now.money }, { id: "k", label: "Outages in a year", ph: "e.g. 3" }], ops: ["×"], expr: "m*k", result: "Traffic given away in a year", unit: "RWF" },
    tech: ["Before you change a quota size or a validity time on a live system", "To set how slowly sessions are let back after a charging outage", "To show finance what a smaller quota costs in capacity"],
  });
})();
