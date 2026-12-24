/* PT-05 Storm Reader */
(function () {
  const MIN = 60000, H = 3600000, W5 = 5;
  /* sample: three days of alarms from 130 made-up nodes, with two storms and one small burst */
  function sample() {
    const r = TK.rng(5505), ev = [], t0 = Date.UTC(2026, 9, 26), node = () => "N" + (601 + r.int(0, 129)), put = (t, n, a, s) => ev.push([t, n, a, s]);
    for (let t = t0; t < t0 + 72 * H; t += -Math.log(1 - r()) * 2.6 * MIN) put(t, node(), r.pick(["Temperature high", "Door open", "Fan speed low", "Packet loss above limit", "Licence near limit", "Packet loss above limit"]), r.pick(["minor", "warning", "major"]));
    const power = (t, n) => { put(t, n, "Mains failure", "major"); put(t + (4 + r() * 25) * 1000, n, "Battery on discharge", "major"); if (r() < 0.3) put(t + (30 + r() * 25) * MIN, n, "Battery voltage low", "critical"); };
    for (let i = 0; i < 26; i++) power(t0 + r() * 72 * H, node());
    const s1 = t0 + 19 * H + 12 * MIN; put(s1, "N640", "Router port down", "critical");                   // sudden: one transport hub, everything within minutes
    TK.range(118).forEach((i) => { const t = s1 + (0.4 + Math.pow(r(), 2.2) * 9) * MIN, n = "N" + (601 + i); put(t, n, "Link down", "critical"); put(t + (3 + r() * 30) * 1000, n, "Cell out of service", "critical"); if (r() < 0.55) put(t + (1 + r() * 4) * MIN, n, "Clock reference lost", "major"); if (r() < 0.4) put(t + r() * 14 * MIN, n, "Packet loss above limit", "minor"); });
    const s2 = t0 + 50 * H + 35 * MIN; TK.range(170).forEach(() => { power(s2 + 34 * MIN * (r() + r()), node()); });    // building: a power cut that spreads
    const s3 = t0 + 63 * H; TK.range(36).forEach((i) => put(s3 + r() * 6 * MIN, "N" + (690 + (i % 18)), i % 2 ? "Clock reference lost" : "Temperature high", "major"));
    ev.sort((a, b) => a[0] - b[0]);
    return { alarms: [{ name: "alarms_three_days.csv", data: ["raised_time,node,alarm_name,severity"].concat(ev.map((e) => [TK.fmtTime(e[0], { noZone: true, sec: true }), e[1], e[2], e[3]].join(","))).join("\n") }] };
  }
  const near = (v, t) => { let lo = 0, hi = v.length; while (lo < hi) { const m = (lo + hi) >> 1; if (v[m] < t) lo = m + 1; else hi = m; } const a = lo < v.length ? v[lo] - t : Infinity, b = lo ? v[lo - 1] - t : -Infinity; return Math.abs(a) <= Math.abs(b) ? a : b; };
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!ctx.files.alarms.length) ctx.fail("An alarm history is needed.", [{ what: "Alarm history", how: "One row per alarm: raised time, node and alarm name. A few days that include a storm are enough." }]);
    if (!(o.on > o.offAt) || !(o.offAt >= 0)) ctx.fail("The storm must start at a higher count than it ends.", [{ what: "Storm starts at, storm ends below", how: "For example 25 and 10 alarms in five minutes." }]);
    const ev = []; let bad = 0;
    for (const f of ctx.files.alarms) {
      const t = await f.table(), i = { t: t.idx([/rais|occur|first|^(time|date|timestamp|start)/i, /time/i]), n: t.idx([/^(node|site|object|ne|source|element)/i, /node|object|site|source/i]), a: t.idx([/alarm.*(name|text)|problem|description|^(alarm|name|text|event)$/i]) };
      const miss = [["raised_time", i.t], ["node", i.n], ["alarm_name", i.a]].filter((x) => x[1] < 0).map((x) => x[0]); if (miss.length) ctx.fail(`${f.name} lacks: ${miss.join(", ")}.`, [{ what: "Columns", how: "raised_time, node, alarm_name. Found: " + t.headers.join(", ") }]);
      t.rows.forEach((x) => { const tt = TK.parseTime(x[i.t]); if (Number.isFinite(tt)) ev.push({ t: tt, n: String(x[i.n]).trim(), a: String(x[i.a]).trim() }); else bad++; });
    }
    if (ev.length < 2) ctx.fail("Fewer than two alarms with a readable time.", [{ what: "Times", how: "Write them like 2026-10-26 04:15:30." }]);
    ev.sort((a, b) => a.t - b.t); const m0 = Math.floor(ev[0].t / MIN), nMin = Math.floor(ev[ev.length - 1].t / MIN) - m0 + 1;
    if (nMin > 600000) ctx.fail("The alarms span more than a year.", [{ what: "Period", how: "Load a few days or weeks at a time, or look for a row with a wrong date." }]);
    ctx.step(0, bad ? "warn" : "ok", `${TK.fmt(ev.length)} alarms over ${TK.fmt(nMin / 60, 1)} hours${bad ? `, ${bad} rows without a time left out` : ""}`);
    const cnt = new Array(nMin).fill(0); ev.forEach((e) => { cnt[Math.floor(e.t / MIN) - m0]++; });
    /* a storm starts when five minutes hold enough alarms and ends when they fall under the lower bar; stray minutes at either end are trimmed */
    const storms = []; let sum = 0, cur = null;
    const close = (last) => { while (last > cur.a && (!cnt[last] || cnt[last] < o.offAt / W5)) last--; cur.b = last; storms.push(cur); cur = null; };
    for (let m = 0; m < nMin; m++) {
      sum += cnt[m] - (m >= W5 ? cnt[m - W5] : 0);
      if (!cur && sum >= o.on) { let a = Math.max(0, m - W5 + 1); while (cnt[a] < o.on / W5) a++; const p = storms[storms.length - 1]; cur = { a: p ? Math.max(a, p.b + 1) : a }; } else if (cur && sum < o.offAt) close(m);
    }
    if (cur) close(nMin - 1);
    storms.forEach((s, k) => {
      s.id = k + 1; s.c = cnt.slice(s.a, s.b + 1); s.t0 = (m0 + s.a) * MIN; s.t1 = (m0 + s.b + 1) * MIN; s.ev = ev.filter((e) => e.t >= s.t0 && e.t < s.t1); s.n = s.ev.length;
      s.top = Math.max(...s.c); s.peak = s.c.indexOf(s.top); let run2 = 0; s.half = s.c.findIndex((x) => (run2 += x) * 2 >= s.n); run2 = 0; s.nine = s.c.findIndex((x) => (run2 += x) >= 0.9 * s.n);
      s.len = s.c.length; s.tail = s.len - 1 - s.peak; s.nodes = new Set(s.ev.map((e) => e.n)).size; s.names = Array.from(TK.groupBy(s.ev, (e) => e.a)).map(([a, x]) => ({ a, n: x.length, first: x[0].t })).sort((p, q) => q.n - p.n || (p.a < q.a ? -1 : 1));
      s.kind = s.half <= 5 ? "sudden" : "building";
    });
    const inS = TK.sum(storms.map((s) => s.n)), calmMin = nMin - TK.sum(storms.map((s) => s.len)), calm = calmMin > 0 ? ((ev.length - inS) / calmMin) * 60 : NaN;
    ctx.step(1, storms.length ? "warn" : "ok", `${storms.length} storm${storms.length === 1 ? "" : "s"}, ${TK.fmt(inS)} alarms inside`);
    /* pairs: for each alarm name, how often another one stands beside it within the window */
    const w = o.pair * 1000, scope = o.scope === "node", by = new Map(); ev.forEach((e) => { if (!by.has(e.a)) by.set(e.a, []); by.get(e.a).push(e); });
    const names = Array.from(by.keys()).filter((a) => by.get(a).length >= 5).sort((a, b) => by.get(b).length - by.get(a).length).slice(0, 250), ix = new Map(names.map((a) => { const m = new Map(); by.get(a).forEach((e) => { const k = scope ? e.n : ""; if (!m.has(k)) m.set(k, []); m.get(k).push(e.t); }); return [a, m]; })), pairs = [], T = nMin * MIN;
    const share = (a, b) => { let hit = 0; const lag = []; by.get(a).forEach((e) => { const v = ix.get(b).get(scope ? e.n : ""); if (!v) return; const d = near(v, e.t); if (Math.abs(d) <= w) { hit++; lag.push(d); } }); return { p: hit / by.get(a).length, lag }; };
    names.forEach((a, i) => names.slice(i + 1).forEach((b) => { const x = share(a, b); if (x.p * 100 < o.bar) return; const y = share(b, a), s = Math.min(x.p, y.p); if (s * 100 < o.bar) return; const lag = TK.median(x.lag), f = lag >= 0, rate = Math.min(by.get(a).length, by.get(b).length) / (scope ? Math.max(ix.get(a).size, ix.get(b).size) : 1); pairs.push({ a: f ? a : b, b: f ? b : a, s, na: by.get(f ? a : b).length, nb: by.get(f ? b : a).length, lag: Math.abs(lag) / 1000, chance: 1 - Math.exp((-2 * w * rate) / T) }); }));
    pairs.sort((p, q) => q.s - p.s || q.na + q.nb - p.na - p.nb); ctx.step(2, "ok", `${pairs.length} alarm pairs stand together`);
    return { n: ev.length, storms, big: TK.sortBy(storms, (s) => s.n, true), cnt, m0, nMin, inS, calm, pairs, scope, pair: o.pair, bar: o.bar, on: o.on, offAt: o.offAt, off: TK.time.defaultOffset * MIN };
  }
  const at = (res, t, sec) => TK.fmtTime(t + res.off, { timeOnly: true, sec: !!sec }), date = (res, t) => TK.fmtTime(t + res.off, { noZone: true });
  /* own picture: the alarm rate as a seismogram */
  function seismo(res) {
    const w = 960, h = 230, L = 8, mid = 112, bin = Math.max(1, Math.ceil(res.nMin / 940)), n = Math.ceil(res.nMin / bin), v = TK.range(n).map((i) => { let m = 0; for (let k = i * bin; k < Math.min(res.nMin, (i + 1) * bin); k++) m = Math.max(m, res.cnt[k]); return m; }), mx = Math.max(...v), X = (m) => L + ((w - 2 * L) * m) / res.nMin, Y = (q) => 82 * Math.sqrt(q / mx); let g = `<rect x="0" y="20" width="${w}" height="184" fill="var(--soft)" opacity=".5"/>`;
    const st = [1, 2, 3, 6, 12, 24, 48, 96, 168, 336, 720].find((x) => (res.nMin / 60 / x) <= 12) || 1440; for (let t = Math.ceil((res.m0 * MIN + res.off) / (st * H)) * st * H - res.off; t < (res.m0 + res.nMin) * MIN; t += st * H) { const x = X(t / MIN - res.m0); g += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="20" y2="204" stroke="var(--line)"/>${x > 24 && x < w - 40 ? `<text x="${x.toFixed(1)}" y="222" text-anchor="middle" class="vs">${st < 24 ? (at(res, t) === "00:00" ? TK.fmtTime(t + res.off, { dateOnly: true }).slice(5) : at(res, t)) : TK.fmtTime(t + res.off, { dateOnly: true }).slice(5)}</text>` : ""}`; }
    res.storms.forEach((s) => { const x = X(s.a), q = Math.max(4, X(s.b + 1) - x); g += `<rect x="${(x - 3).toFixed(1)}" y="20" width="${(q + 6).toFixed(1)}" height="184" fill="var(--red)" opacity=".13"/><text x="${TK.clamp(x + q / 2, 60, w - 60).toFixed(1)}" y="13" text-anchor="middle" class="vl" fill="var(--red)">${res.storms.length <= 8 ? `storm ${s.id}: ${TK.fmt(s.n)}` : s.id}</text>`; });
    g += `<path d="M${v.map((q, i) => { const x = X((i + 0.5) * bin).toFixed(1), y = Y(q); return `${x},${(mid + y).toFixed(1)}L${x},${(mid - y).toFixed(1)}`; }).join("L")}" fill="none" stroke="var(--ink)" stroke-width="1"/>`;
    return TK.viz.svg(w, h, g);
  }
  function anatomy(res, s) {
    const w = 960, h = 300, L = 46, R = 46, T = 66, B = 256, n = s.len, dx = (w - L - R) / n, nk = TK.viz.nice(0, s.top, 4), Y = (v) => B - ((B - T) * v) / nk.hi; let g = `<text x="${L}" y="56" class="vs">alarms a minute</text><text x="${w - R}" y="56" text-anchor="end" class="vs">share arrived</text>`, run = 0, d = `M${L},${B}`;
    nk.ticks.forEach((t) => { g += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 7}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.fmt(t)}</text>`; });
    s.c.forEach((v, i) => { const x = L + i * dx, c = i < s.peak ? "var(--amber)" : i === s.peak ? "var(--red)" : "var(--teal)"; g += `<rect x="${(x + 0.5).toFixed(1)}" y="${Y(v).toFixed(1)}" width="${Math.max(0.8, dx - 1.5).toFixed(1)}" height="${(B - Y(v)).toFixed(1)}" fill="${c}"><title>${at(res, s.t0 + i * MIN)}: ${v} alarms</title></rect>`; run += v; d += `L${(x + dx).toFixed(1)},${(B - ((B - T) * run) / s.n).toFixed(1)}`; });
    g += `<path d="${d}" fill="none" stroke="var(--ink)" stroke-width="2"/>`; [0, 0.5, 1].forEach((p) => { g += `<text x="${w - R + 7}" y="${B - (B - T) * p + 4}" class="vs">${p * 100} %</text>`; });
    const px = L + s.peak * dx, py = px + dx, seg = (a, b, t, c) => { const mw = TK.viz.tw(t, 13, true) + 8, mid = TK.clamp((a + b) / 2, L + mw / 2, w - R - mw / 2); return `<line x1="${a.toFixed(1)}" x2="${b.toFixed(1)}" y1="22" y2="22" stroke="${c}" stroke-width="4"/><text x="${mid.toFixed(1)}" y="13" text-anchor="middle" class="vl" fill="${c}">${t}</text>`; };
    if (px - L > 60) g += seg(L, px - 2, `rise ${s.peak} min`, "var(--amber)"); if (w - R - py > 130) g += seg(py + 2, w - R, `tail ${s.tail} min`, "var(--teal)"); g += `<text x="${TK.clamp(px + dx / 2, L + 60, w - R - 60).toFixed(1)}" y="38" text-anchor="middle" class="vl" fill="var(--red)">peak ${s.top} at ${at(res, s.t0 + s.peak * MIN)}</text>`;
    const st = [1, 2, 5, 10, 15, 30, 60, 120, 240, 480].find((x) => n / x <= 12) || 1440; for (let i = 0; i < n; i += st) g += `<text x="${(L + i * dx).toFixed(1)}" y="${B + 18}" text-anchor="${i ? "middle" : "start"}" class="vs">${at(res, s.t0 + i * MIN)}</text>`;
    return TK.viz.svg(w, h - 18, g);
  }
  const srow = (res, s) => [s.id, date(res, s.t0), s.len, s.n, s.nodes, s.peak, s.top, s.tail, s.half + 1, s.kind], sh = ["storm", "start", "minutes", "alarms", "nodes", "minutes_to_peak", "peak_per_minute", "tail_minutes", "minutes_to_half", "shape"];
  const prow = (p) => [p.a, p.b, Math.round(p.s * 1000) / 10, Math.round(p.chance * 1000) / 10, Math.round(p.lag * 10) / 10, p.na, p.nb];
  TK.tool({
    code: "PT-05", name: "Storm Reader", cat: "Daily patrol",
    value: "Finds the alarm storms in a history and takes each one apart: how fast it rose, when it peaked, how long the tail was, and which alarms always arrive together.",
    who: "For NOC leads who review a storm the day after, without a network map at hand.",
    intro: "Load an alarm history with raised times. Only times, nodes and alarm names are used, so it works on a history from any system, even when the topology is unknown.",
    inputs: [
      { id: "alarms", name: "Alarm history", get: "fault management export", fmt: "CSV or Excel: raised time (with seconds if you have them), node, alarm name", accept: ".csv,.xlsx,.txt" },
      { id: "on", name: "Storm starts at", get: "", fmt: "Alarms within five minutes. The first of them that holds a fifth of this count opens the storm.", field: { value: 25, min: 2, step: 1, unit: "alarms", sample: true } },
      { id: "offAt", name: "Storm ends below", get: "", fmt: "Alarms within five minutes.", field: { value: 10, min: 1, step: 1, unit: "alarms", sample: true } },
      { id: "pair", name: "Together means within", get: "", fmt: "Two alarms closer than this count as a pair.", field: { value: 60, min: 1, step: 1, unit: "s", sample: true } },
      { id: "bar", name: "Pair shown from", get: "", fmt: "Both alarms must have the other beside them at least this often.", field: { value: 50, min: 5, max: 100, step: 1, unit: "%", sample: true } },
      { id: "scope", name: "Pairs are looked for", get: "", fmt: "The same node gives fewer pairs, and surer ones.", choice: [["node", "on the same node"], ["net", "anywhere in the network"]] },
    ],
    steps: ["Count the arrivals", "Cut out the storms", "Look for pairs"],
    miss: "Without node names the tool stops: it could not say how wide a storm was. Clear times are not needed and not used.",
    limits: ["It describes a storm; it does not name the root. The first alarms are a place to start, not a proof.", "Alarms stamped by nodes with a wrong clock blur the rise and the pairs.", "Alarm names with fewer than five events are left out of the pairs."],
    sources: [["ITU-T X.733", "https://www.itu.int/rec/T-REC-X.733", "the common fields of an alarm report, such as object, probable cause, severity and time"], "The share expected by chance assumes that alarms arrive independently at a steady rate; a real pair stands far above it."],
    seo: "Take an alarm storm apart from raised times alone: rise, peak, tail, nodes reached and the alarm pairs that arrive together. No topology needed.",
    sample, run,
    facts: (r) => { const b = r.big[0]; return { alarms: r.n, storms: r.storms.length, in_storms: r.inS, calm_per_hour: r.calm, biggest: b ? b.n : 0, biggest_start: b ? date(r, b.t0) : "", shape: b ? `rise ${b.peak} peak ${b.top} tail ${b.tail} half ${b.half + 1}` : "", nodes: b ? b.nodes : 0, pairs: r.pairs.map((p) => [p.a, p.b].sort().join(" + ")).sort().join("; "), best_pair_pct: r.pairs.length ? r.pairs[0].s * 100 : 0 }; },
    verdict: (r) => { const b = r.big[0], p = r.pairs[0]; return `${b ? `<b>${r.storms.length} storm${r.storms.length === 1 ? "" : "s"}</b> ${r.storms.length === 1 ? "holds" : "hold"} ${TK.pct(r.inS / r.n, 0)} of ${TK.fmt(r.n)} alarms. The largest began at ${date(r, b.t0)}: <b>${TK.fmt(b.n)} alarms from ${TK.fmt(b.nodes)} nodes in ${b.len} minutes</b>, half of them within the first ${b.half + 1 === 1 ? "minute" : `${b.half + 1} minutes`}.` : `No storm in ${TK.fmt(r.n)} alarms: five minutes never held ${TK.fmt(r.on)}.`} ${p ? `"${p.a}" and "${p.b}" stand together ${TK.pct(p.s, 0)} of the time: one ticket is enough for both.` : "No two alarm names stand together often enough to merge."}`; },
    render(res, el) {
      const b = res.big[0]; el.append(TK.ui.tiles([{ k: "Storms", v: String(res.storms.length), d: `${TK.pct(res.inS / res.n, 0)} of all alarms`, state: res.storms.length ? "bad" : "good" }, { k: "Highest minute", v: TK.fmt(Math.max(...res.cnt)), d: "alarms in 60 seconds", state: "info" }, { k: "Outside storms", v: `${TK.fmt(res.calm, 1)} an hour`, d: "the usual load", state: "info" }, { k: "Pairs that arrive together", v: String(res.pairs.length), d: res.pairs.length ? "candidates for one ticket" : "none above your bar", state: res.pairs.length ? "warn" : "good" }]));
      const s0 = seismo(res); el.append(TK.ui.card("The whole period", s0, { svg: s0, png: "alarm_seismogram", src: "alarms in each minute, on a square-root scale; storms shaded" }));
      if (b) {
        const box = TK.h("div"), btn = TK.h("div.pt5", res.storms.slice(0, 12).map((s) => TK.h("button.btn.small", { type: "button", "aria-pressed": s === b ? "true" : "false", onclick: (e) => { btn.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === e.currentTarget)); draw(s); } }, `Storm ${s.id}`)));
        const draw = (s) => { box.innerHTML = ""; box.append(TK.h("p", `${date(res, s.t0)}, ${s.len} minute${s.len === 1 ? "" : "s"}, a ${s.kind} storm: ${TK.fmt(s.n)} alarms from ${TK.fmt(s.nodes)} nodes. Nine in ten had arrived after ${s.nine + 1} minutes.`), TK.h("div.vizbox", { html: anatomy(res, s) }), TK.h("div.grid2", TK.h("div", TK.h("h4", "First to speak"), TK.ui.table(["Time", "Node", "Alarm"], s.ev.slice(0, 6).map((e) => [at(res, e.t, true), e.n, e.a]))), TK.h("div", TK.h("h4", "Loudest"), TK.ui.table(["Alarm", "Count", "First at"], s.names.slice(0, 6).map((q) => [q.a, q.n, at(res, q.first, true)]))))); };
        draw(b); el.append(TK.ui.card("Anatomy of a storm", TK.h("div", btn, box), { svg: anatomy(res, b), png: "storm_anatomy", note: "Amber: rise. Red: the peak minute. Accent colour: tail. The black line is the share of the storm that had arrived. A storm is called sudden when half of it arrives within six minutes." }));
      }
      el.append(TK.ui.card("Alarms that arrive together", res.pairs.length ? TK.ui.table(["Usually first", "Then", "Together %", "By chance %", "Seconds apart", "First, count", "Then, count"], res.pairs.map(prow), { max: 15, dec: 1 }) : TK.h("p", "No pair reaches your bar."), { note: `Together: at least this share of each alarm has the other within ${TK.fmt(res.pair)} seconds ${res.scope ? "on the same node" : "anywhere"}. By chance: what independent alarms at the same rate would give.` }));
      if (res.storms.length > 1) el.append(TK.ui.card("All storms", TK.ui.table(["Storm", "Start", "Minutes", "Alarms", "Nodes", "Minutes to peak", "Peak a minute", "Tail, minutes", "Minutes to half", "Shape"], res.storms.map((s) => srow(res, s)), { max: 20 })));
    },
    css: `.pt5{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}.pt5 [aria-pressed=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}.report h4{font-size:15px;margin:12px 0 4px}`,
    deliver: [
      { name: "Storm_review", fmt: ["pdf", "docx"], desc: "The seismogram, the anatomy of the largest storm, its first and loudest alarms and the pairs.", make: (res, fmt, ctx) => { const b = res.big[0]; return TK.makeDoc({ title: "Alarm storm review", subtitle: b ? `${res.storms.length} storms; largest ${TK.fmt(b.n)} alarms in ${b.len} minutes` : "No storm in this period", meta: TK.reportMeta(ctx), blocks: [{ h: "The whole period" }, { svg: seismo(res), caption: "Alarms a minute, square-root scale; storms shaded" }].concat(b ? [{ h: `Storm ${b.id}, ${date(res, b.t0)}` }, { svg: anatomy(res, b), caption: "Rise, peak and tail; line: share arrived" }, { table: { headers: ["Time", "Node", "First alarms"], rows: b.ev.slice(0, 10).map((e) => [at(res, e.t, true), e.n, e.a]) } }, { table: { headers: ["Alarm", "Count", "First at"], rows: b.names.slice(0, 10).map((q) => [q.a, q.n, at(res, q.first, true)]) } }, { h: "All storms" }, { table: { headers: ["Storm", "Start", "Minutes", "Alarms", "Nodes", "Peak a minute"], rows: res.storms.map((s) => [s.id, date(res, s.t0), s.len, s.n, s.nodes, s.top]) } }] : [], [{ h: "Alarms that arrive together" }, res.pairs.length ? { table: { headers: ["Usually first", "Then", "Together %", "By chance %", "Seconds apart"], rows: res.pairs.slice(0, 20).map((p) => prow(p).slice(0, 5)) } } : { p: "No pair reaches the bar." }]) }, fmt); } },
      { name: "Storms_and_pairs", fmt: ["xlsx", "csv"], desc: "All storms and all pairs as tables; the CSV holds the pairs, ready for a correlation rule.", make: (res, fmt) => { const h = ["first_alarm", "second_alarm", "together_pct", "by_chance_pct", "seconds_apart", "first_count", "second_count"]; return fmt === "csv" ? TK.csv.stringify(h, res.pairs.map(prow)) : TK.xlsx.write([{ name: "Storms", headers: sh, rows: res.storms.map((s) => srow(res, s)) }, { name: "Pairs", headers: h, rows: res.pairs.map(prow) }]); } },
    ],
    money: { terms: [{ id: "a", label: "Second alarms of a pair", auto: (r) => TK.sum(r.pairs.map((p) => p.nb * p.s)) }, { id: "b", label: "Minutes an operator spends on one alarm", ph: "e.g. 2" }, { id: "c", label: "Cost of one minute", unit: "your currency", ph: "your figure" }], ops: ["×", "×"], expr: "a*b*c", result: "Handling cost if each pair were one alarm" },
    tech: ["The review the morning after a transport or power failure", "Writing correlation rules from evidence instead of memory", "Comparing two storms: one that broke at once and one that crept"],
  });
})();
