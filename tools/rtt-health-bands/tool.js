/* AIR-02 RTT Health Bands */
(function () {
  const H = 3600000, D = 86400000, q = TK.quantile, KIND = { sick: ["sick", "red"], far: ["far away", "navy"], slow: ["slow by design", "amber"], ok: ["healthy", "green"], few: ["too few samples", "gray"] };
  /* sample: two probes an hour on eleven paths for fourteen days; made up for this page */
  function sample() {
    const r = TK.rng(9202), T0 = Date.UTC(2026, 9, 12), P = [["KGL-S101", 12, 9, 3], ["KGL-S118", 46, 10, 4], ["KGL-S126", 88, 11, 3], ["KGL-S140 microwave", 71, 24, 5], ["KGL-S155 satellite", 60, 596, 14], ["KGL-core B", 130, 1.2, 0.4], ["KGL-coast gateway", 1650, 3, 1.5], ["KGL-peering north", 7900, 6, 3], ["KGL-peering south", 3900, 5, 2.5], ["KGL-cloud region", 5200, 7, 3], ["KGL-S172", 95, 12, 4]], rows = ["time,path,rtt_ms"];
    for (let i = 0; i < 14 * 48; i++) P.forEach(([n, km, extra, busy]) => {
      const t = T0 + i * H / 2, h = (i / 2) % 24, d = i / 48; let v = km * 0.01 * 1.12 + extra + busy * Math.max(0, Math.sin(((h - 9) / 13) * Math.PI)) * (h > 9 && h < 22 ? 1 : 0) + Math.abs(r.norm(0, 0.06 * extra + 0.25));
      if (r() < 0.012) v += 5 + r() * 60;                                                   // a stray slow answer
      if (n === "KGL-peering south" && d >= 9.5) v += 31;                                    // a longer route since day 10
      if (n === "KGL-S126" && d >= 8 && h >= 17 && h < 23) v += 18 + r() * 45;                // evening queue
      if (n === "KGL-S172" && d >= 7) v += r() < 0.3 ? 15 + r() * 80 : 0;                     // unstable all day
      rows.push(`${TK.fmtTime(t + Math.floor(r() * 600) * 1000, { noZone: true, sec: true })}Z,${n},${v.toFixed(2)}`);
    });
    return { rtt: [{ name: "round_trip_samples.csv", data: rows.join("\n") }], dist: [{ name: "path_lengths.csv", data: ["path,route_km"].concat(P.map((p) => p[0] + "," + p[1])).join("\n") }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, F = ctx.files, pts = new Map(); let n = 0, bad = 0, lost = 0;
    if (!F.rtt.length) ctx.fail("Round trip samples are needed.", [{ what: "Samples", how: "CSV with time, path (or cell) and rtt_ms, one row per probe, over at least the reference days plus two." }]);
    for (const f of F.rtt) {
      const t = await f.table(), a = t.idx([/time|date/i]), b = t.idx([/^path/i, /path|link|cell|site|target|dest/i]), c = t.idx([/rtt|round.?trip/i, /delay|latency/i]);
      if (a < 0 || b < 0 || c < 0) ctx.fail(`${f.name} needs the columns time, path and rtt_ms.`, [{ what: "Columns", how: `Found: ${t.headers.join(", ") || "none"}.` }]);
      t.rows.forEach((x) => { const T = TK.parseTime(x[a]), v = TK.num(x[c]), p = String(x[b]).trim(); if (!Number.isFinite(T) || !p) { bad++; return; } if (!Number.isFinite(v) || v <= 0) { lost++; return; } if (!pts.has(p)) pts.set(p, []); pts.get(p).push([T, v]); n++; });
    }
    if (!n) ctx.fail("No sample has a readable time and round trip time.", [{ what: "Values", how: "rtt_ms must be a number above zero." }]);
    const km = new Map(); for (const f of F.dist) { const t = await f.table(), a = t.idx([/path|link|cell|site|target/i]), b = t.idx([/km|length|dist/i]); if (a < 0 || b < 0) ctx.fail(`${f.name} needs the columns path and route_km.`, [{ what: "Path lengths", how: "Kilometres of cable along the route, not the straight line." }]); t.rows.forEach((x) => km.set(String(x[a]).trim(), TK.num(x[b]))); }
    let t0 = Infinity, t1 = -Infinity; pts.forEach((l) => l.forEach((p) => { if (p[0] < t0) t0 = p[0]; if (p[0] > t1) t1 = p[0]; })); t0 = Math.floor(t0 / D) * D; const cut = t0 + o.ref * D;
    if (t1 < cut + 2 * D) ctx.fail(`The file covers ${TK.fmt((t1 - t0) / D, 1)} days. The band needs ${o.ref} reference days and at least two days to judge.`, [{ what: "Reference days", how: "Lower the setting or load a longer file." }]);
    ctx.step(0, bad || lost ? "warn" : "ok", `${TK.fmt(n)} samples on ${pts.size} paths${bad + lost ? `; ${bad} unreadable and ${lost} without an answer left out` : ""}`);
    const paths = [];
    pts.forEach((l, name) => {
      l.sort((a, b) => a[0] - b[0]); const band = TK.range(24).map(() => []), judged = []; l.forEach((p) => (p[0] < cut ? band[TK.hourOf(p[0])].push(p[1]) : judged.push(p)));
      const B = band.map((v) => { if (v.length < o.minn) return null; const m = q(v, 0.5), s = 1.4826 * q(v.map((x) => Math.abs(x - m)), 0.5), half = Math.max(o.k * s, o.floor); return { m, lo: m - half, hi: m + half }; });
      let out = 0, seen = 0; const byH = TK.range(24).map(() => [0, 0]); judged.forEach((p) => { const h = TK.hourOf(p[0]), b = B[h]; if (!b) return; seen++; byH[h][1]++; if (p[1] > b.hi) { out++; byH[h][0]++; } });
      const days = [...TK.groupBy(l, (p) => Math.floor((p[0] - t0) / D))].map(([d, v]) => [d, q(v.map((p) => p[1]), 0.5)]).sort((a, b) => a[0] - b[0]); let step = { d: 0, day: -1 };
      for (let i = 2; i <= days.length - 2; i++) { const a = q(days.slice(0, i).map((x) => x[1]), 0.5), b = q(days.slice(i).map((x) => x[1]), 0.5); if (Math.abs(b - a) > Math.abs(step.d) + 1e-9) step = { d: b - a, day: days[i][0], a, b }; }
      const v = judged.map((p) => p[1]), med = q(v, 0.5), p95 = q(v, 0.95), L = km.get(name), base = Number.isFinite(L) ? 2 * L * o.us / 1000 : NaN, share = seen ? out / seen : NaN, jump = Math.abs(step.d) >= o.step;
      const kind = !seen ? "few" : share * 100 > o.lim || (jump && step.d > 0) ? "sick" : med < o.fine ? "ok" : base >= med / 2 ? "far" : "slow";
      paths.push({ name, n: l.length, l, B, share, out, seen, byH, step, jump, med, p95, spread: p95 - med, km: L, base, over: med - base, kind, worstH: byH.map((x, h) => [x[1] ? x[0] / x[1] : 0, h]).sort((a, b) => b[0] - a[0] || a[1] - b[1])[0][1] });
    });
    paths.sort((a, b) => (b.share || 0) - (a.share || 0) || (a.name < b.name ? -1 : 1)); const of = (k) => paths.filter((p) => p.kind === k), sick = of("sick");
    ctx.step(1, of("few").length ? "warn" : "ok", `a band per path and hour from the first ${o.ref} days${of("few").length ? `; ${of("few").length} path(s) with fewer than ${o.minn} samples an hour not judged` : ""}`);
    const js = paths.filter((p) => p.jump); ctx.step(2, sick.length ? "bad" : "ok", `${sick.length} sick, ${js.length} with a step of ${o.step} ms or more`); ctx.step(3, km.size ? "ok" : "warn", km.size ? `${of("far").length} explained mostly by distance` : "no lengths loaded: distance was not taken off");
    return { paths, n, t0, t1, cut, o, sick, far: of("far"), slow: of("slow"), steps: js, hasKm: km.size > 0, out: TK.sum(paths.map((p) => p.out)) / (TK.sum(paths.map((p) => p.seen)) || 1) };
  }
  const col = (p) => ({ red: "var(--red)", navy: "var(--navy)", amber: "var(--amber)", green: "var(--green)", gray: "var(--muted)" })[KIND[p.kind][1]];
  /* own picture 1: what distance explains, what is added, and how far the slow answers reach; the scale is logarithmic because paths differ a hundredfold */
  function reach(res) {
    const w = 760, L = 180, R = 120, rh = 38, T = 30, ps = res.paths.slice(0, 24), mx = Math.max(...ps.map((p) => p.p95)) * 1.1, mn = Math.min(0.5, ...ps.map((p) => p.med)) , X = (v) => L + ((w - L - R) * Math.log(Math.max(v, mn) / mn)) / Math.log(mx / mn); let s = "";
    [0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000].filter((v) => v >= mn && v <= mx && X(v) - L > -1).forEach((v, i, a) => { s += `<line x1="${X(v)}" x2="${X(v)}" y1="${T - 6}" y2="${T + ps.length * rh}" stroke="var(--line)"/>`; if (i % 2 === (a.length + 1) % 2 || a.length < 8) s += `<text x="${X(v)}" y="${T - 12}" text-anchor="middle" class="vs">${v} ms</text>`; });
    ps.forEach((p, i) => { const y = T + i * rh, c = col(p), b = Number.isFinite(p.base) ? Math.min(p.base, p.med) : 0;
      s += `<text x="0" y="${y + 24}" class="vl">${TK.esc(TK.viz.fit(p.name, 13, true, L - 10))}</text>`;
      if (Number.isFinite(p.med)) s += (b > mn ? `<rect x="${L}" y="${y + 12}" width="${X(b) - L}" height="15" fill="var(--navy)" opacity=".3"/>` : "") + `<rect x="${X(b)}" y="${y + 12}" width="${Math.max(2, X(p.med) - X(b))}" height="15" fill="${c}"/><line x1="${X(p.med)}" x2="${X(p.p95)}" y1="${y + 19.5}" y2="${y + 19.5}" stroke="${c}" stroke-width="2.5"/><line x1="${X(p.p95)}" x2="${X(p.p95)}" y1="${y + 12}" y2="${y + 27}" stroke="${c}" stroke-width="2.5"/>`;
      s += `<text x="${w}" y="${y + 24}" text-anchor="end" class="vl" fill="${c}">${KIND[p.kind][0]}</text>`; });
    return TK.viz.svg(w, T + ps.length * rh + 4, s);
  }
  /* own picture 2: the band of one path through the day, with every judged sample on top */
  function bandPic(res, p) {
    const w = 760, h = 300, L = 50, R = 10, T = 26, B = 32, J = p.l.filter((x) => x[0] >= res.cut), top = Math.max(q(J.map((x) => x[1]), 0.985), ...p.B.filter(Boolean).map((b) => b.hi)), lo0 = Math.min(...p.B.filter(Boolean).map((b) => b.lo), q(J.map((x) => x[1]), 0)), nk = TK.viz.nice(Math.max(0, lo0), top, 5), X = (x) => L + ((w - L - R) * x) / 24, Y = (v) => TK.clamp(T + (h - T - B) * (1 - (v - nk.lo) / (nk.hi - nk.lo)), T, h - B); let s = "";
    nk.ticks.forEach((v) => (s += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="vs">${TK.viz.tick(v, nk.step)}</text>`));
    p.B.forEach((b, i) => { if (b) s += `<rect x="${X(i)}" y="${Y(b.hi)}" width="${X(1) - X(0)}" height="${Math.max(2, Y(b.lo) - Y(b.hi))}" fill="var(--teal)" opacity=".2"/><line x1="${X(i)}" x2="${X(i + 1)}" y1="${Y(b.m)}" y2="${Y(b.m)}" stroke="var(--teal)" stroke-width="2.5"/>`; if (i % 3 === 0) s += `<text x="${X(i)}" y="${h - 10}" class="vs">${String(i).padStart(2, "0")}:00</text>`; });
    const st = Math.ceil(J.length / 3000); J.forEach((x, i) => { if (i % st) return; const b = p.B[TK.hourOf(x[0])], bad = b && x[1] > b.hi; s += `<circle cx="${X((x[0] % D) / H).toFixed(1)}" cy="${Y(x[1]).toFixed(1)}" r="${bad ? 3 : 1.8}" fill="${bad ? "var(--red)" : "var(--ink)"}" opacity="${bad ? 0.8 : 0.4}"/>`; });
    return TK.viz.svg(w, h, s + `<text x="0" y="14" class="vs">ms, by hour of the day (UTC)</text>`);
  }
  const why = (r, p) => p.kind === "few" ? "not judged" : [p.jump ? `median moved ${p.step.d > 0 ? "up" : "down"} ${TK.fmt(Math.abs(p.step.d), 1)} ms on ${TK.dayKey(r.t0 + p.step.day * D)}: ask for a route change that day` : "", p.share * 100 > r.o.lim && !(p.jump && p.step.d > 0) ? (p.byH[p.worstH][0] / p.byH[p.worstH][1] >= 2 * p.share ? `leaves its band most often at ${String(p.worstH).padStart(2, "0")}:00 UTC: look at the queue in that hour` : "leaves its band at all hours: look for errors or a flapping link, not for load") : "", p.kind === "far" ? "cable length explains most of it: only a shorter route helps" : p.kind === "slow" ? "steady, and distance does not explain it: access type or radio hops" : ""].filter(Boolean).join("; ") || "inside its band";
  const hd = ["Path", "Verdict", "Reading", "Median ms", "Distance part ms", "Outside the band", "95 % minus median ms", "Largest step ms"], rowsOf = (r, raw) => r.paths.map((p) => [p.name, KIND[p.kind][0], why(r, p), p.med, Number.isFinite(p.base) ? p.base : raw ? "" : "not loaded", raw ? p.share * 100 : TK.pct(p.share, 1), p.spread, p.step.d]);
  TK.tool({
    code: "AIR-02", name: "RTT Health Bands", cat: "Network automation",
    value: "Learns the normal round trip time of every path for each hour of the day, then separates the paths that became sick from the ones that are only far away.",
    who: "For transport, core and peering engineers.",
    intro: "Load the probe results. The first days teach the band and the rest is judged against it. Route lengths let the tool take off what the cable itself costs.",
    inputs: [
      { id: "rtt", name: "Round trip samples", get: "active probes, ping exports or a TCP monitor", fmt: "CSV or Excel: time, path or cell, rtt_ms", accept: ".csv,.xlsx,.txt" },
      { id: "dist", name: "Path lengths", optional: true, get: "the transport inventory", fmt: "CSV or Excel: path, route_km along the cable", accept: ".csv,.xlsx,.txt" },
      { id: "ref", name: "Reference days", get: "your choice", fmt: "Days at the start of the file taken as normal.", field: { value: 7, min: 1, step: 1, unit: "days", sample: true } },
      { id: "k", name: "Band width", get: "your choice", fmt: "Half the band, in standard deviations worked out from the median, so stray answers do not widen it.", field: { value: 4, min: 1, step: "any", sample: true } },
      { id: "floor", name: "Narrowest half band", get: "your choice", fmt: "Stops a very quiet path from alarming on tiny moves.", field: { value: 2, min: 0, step: "any", unit: "ms", sample: true } },
      { id: "lim", name: "Share outside that is sick", get: "your choice", fmt: "Above this share of judged samples the path is called sick.", field: { value: 10, min: 0, max: 100, step: "any", unit: "%", sample: true } },
      { id: "step", name: "Step worth reporting", get: "your choice", fmt: "Smallest lasting move of the daily median.", field: { value: 10, min: 0, step: "any", unit: "ms", sample: true } },
      { id: "fine", name: "Fine below", get: "your service target", fmt: "A steady path under this median is healthy whatever its length.", field: { value: 20, min: 0, step: "any", unit: "ms", sample: true } },
      { id: "minn", name: "Samples needed per hour", get: "your choice", fmt: "Fewer reference samples than this and the hour is not judged.", field: { value: 5, min: 3, step: 1, sample: true } },
      { id: "us", name: "Delay of one kilometre", get: "ITU-T G.114 planning value for optical fibre", fmt: "One way, for each kilometre of cable.", field: { value: 5, min: 3, step: "any", unit: "µs" } },
    ],
    steps: ["Read the samples", "Learn the band", "Judge the later days", "Take off the distance"],
    miss: "Without route lengths no path is called far away; a slow steady path is then listed as slow by design.",
    limits: ["A path that was already sick in the reference days looks normal. Pick quiet days.", "Round trip time does not say which direction or which hop is slow.", "Probes without an answer are counted and left out: this is a delay check, not a loss check."],
    sources: [["ITU-T G.114", "https://www.itu.int/rec/T-REC-G.114", "planning value of 5 µs per kilometre for optical fibre systems"], ["RFC 2681", "https://www.rfc-editor.org/rfc/rfc2681", "what a round trip delay sample is"]],
    seo: "Find the network paths whose round trip time left its normal band, spot step changes, and tell a sick path from one that is only far away.",
    sample, run,
    facts: (r) => ({ samples: r.n, sick: r.sick.map((p) => p.name).sort().join("; "), far: r.far.map((p) => p.name).sort().join("; "), slow: r.slow.map((p) => p.name).sort().join("; "), steps: r.steps.map((p) => p.name + "@" + p.step.day).sort().join("; "), outside_pct: r.out * 100, worst: r.paths[0].name, worst_pct: r.paths[0].share * 100, worst_median: r.paths[0].med, spread_total: TK.sum(r.paths.map((p) => p.spread)) }),
    verdict: (r) => `${r.sick.length ? `<b>${r.sick.length} of ${r.paths.length} paths ${r.sick.length === 1 ? "is" : "are"} sick</b>; the worst is <b>${r.paths[0].name}</b> with ${TK.pct(r.paths[0].share, 0)} of its samples above the band` : `None of the ${r.paths.length} paths is sick`}. ${r.far.length ? `${r.far.length} slow path${r.far.length === 1 ? " is" : "s are"} only far away.` : ""} ${r.steps.length ? `The largest step is ${TK.fmt(Math.max(...r.steps.map((p) => Math.abs(p.step.d))), 0)} ms, on ${TK.sortBy(r.steps, (p) => -Math.abs(p.step.d))[0].name}.` : "No lasting step was found."}`.replace(/ {2,}/g, " "),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Sick paths", v: String(res.sick.length), d: `of ${res.paths.length} judged`, state: res.sick.length ? "bad" : "good" }, { k: "Samples above the band", v: TK.pct(res.out, 1), d: `after the first ${res.o.ref} days`, state: res.out * 100 > res.o.lim ? "bad" : "info" }, { k: "Paths with a step", v: String(res.steps.length), d: `${res.o.step} ms or more, lasting`, state: res.steps.length ? "warn" : "good" }, { k: "Only far away", v: res.hasKm ? String(res.far.length) : "not judged", d: res.hasKm ? "half or more is cable" : "load path lengths", state: "info" }]));
      const c = reach(res); el.append(TK.ui.card("Distance, added delay and reach of the slow answers", c, { svg: c, png: "rtt_reach", note: "Pale part: what the cable costs. Solid part: everything else, up to the median. The whisker ends where 95 % of the samples lie. The scale is logarithmic." }));
      const box = TK.h("div.vizbox"), sel = TK.h("select", { "aria-label": "Path", style: { minHeight: "44px", maxWidth: "100%", marginBottom: "10px" }, onchange: () => show() }, res.paths.map((p, i) => TK.h("option", { value: i }, `${p.name}: ${TK.pct(p.share, 0)} above`))), show = () => { box.innerHTML = bandPic(res, res.paths[Number(sel.value)]); }; show();
      el.append(TK.ui.card("One path against its own day", TK.h("div", sel, box), { note: "Shaded: the band learnt from the reference days, with the hourly median as a line. Dots are the later samples, red above the band. The highest 1.5 % are drawn at the top edge." }));
      el.append(TK.ui.card("Every path", TK.ui.table(hd, rowsOf(res).map((x, i) => { x[1] = TK.ui.pill(...KIND[res.paths[i].kind]); return x; }), { max: 40, dec: 1 })));
    },
    deliver: [
      { name: "Path_delay_report", fmt: ["pdf", "docx"], desc: "The verdict per path, the reach picture and the band of the worst path.", make: (r, fmt, ctx) => TK.makeDoc({ title: "Path delay report", subtitle: `${r.sick.length} sick of ${r.paths.length} paths`, meta: TK.reportMeta(ctx), blocks: [{ svg: reach(r), caption: "Cable part, added delay and 95 % reach, logarithmic scale" }, { h: `Band of ${r.paths[0].name}` }, { svg: bandPic(r, r.paths[0]), caption: "Judged samples over the reference band" }, { h: "Every path" }, { table: { headers: hd, rows: rowsOf(r) } }] }, fmt) },
      { name: "Hourly_bands", fmt: ["csv", "xlsx"], desc: "Low, middle and high of every path and hour, ready to load as alarm limits.", make: (r, fmt) => { const h = ["path", "hour_utc", "low_ms", "median_ms", "high_ms"], x = r.paths.flatMap((p) => p.B.map((b, i) => (b ? [p.name, i, b.lo, b.m, b.hi] : [p.name, i, "", "", ""]))); return fmt === "csv" ? TK.csv.stringify(h, x) : TK.xlsx.write([{ name: "Bands", headers: h, rows: x }, { name: "Paths", headers: hd, rows: rowsOf(r, true) }]); } },
    ],
    tech: ["After a transport reroute, to see which paths paid for it", "Before opening a peering ticket: a far path gives the other side nothing to repair", "Setting delay alarms per hour, so that the busy evening stops raising false ones"],
  });
})();
