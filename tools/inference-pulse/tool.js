/* AIR-03 Inference Pulse */
(function () {
  const H = 3600000, q = TK.quantile, EDGE = [0, 500, 2000, 8000, Infinity], SIZE = ["under 500", "500 to 2,000", "2,000 to 8,000", "8,000 and more"];
  /* sample: three days of requests to two model servers behind a fault desk assistant; made up for this page */
  function sample() {
    const r = TK.rng(9303), T0 = Date.UTC(2026, 10, 24), rows = [];
    for (let h = 0; h < 72; h++) {
      const hd = h % 24, load = 0.18 + 0.82 * Math.max(0, Math.sin(((hd - 5) / 15) * Math.PI)) * (hd >= 5 && hd < 20 ? 1 : 0), n = Math.round(110 * load + r() * 12) + (hd === 4 ? 34 : 0);
      for (let i = 0; i < n; i++) {
        const night = hd === 4 && r() < 0.8, srv = r() < 0.5 ? "MS-1" : "MS-2", svc = night ? "daily report" : r() < 0.62 ? "fault desk" : r() < 0.6 ? "ticket summary" : "document search", inp = Math.round(night ? 9000 + r() * 9000 : Math.exp(r.norm({ "fault desk": 5.7, "ticket summary": 7.1, "document search": 8.2 }[svc] || 6, 0.6))), out = Math.max(1, Math.round(Math.exp(r.norm(svc === "ticket summary" ? 5.2 : 6.1, 0.5))));
        const hot = load > 0.88 ? (load - 0.86) * 9000 : 0, qms = Math.round(Math.max(0, 8 + r() * 40 + hot * r() * (h > 48 ? 1.7 : 1))), pre = inp / (18 + r() * 3) + 70 + r() * 60, slow = srv === "MS-2" && h >= 57 ? 0.36 : 1, tps = (34 + r.norm(0, 3) - 9 * load) * slow, bad = h === 35 && srv === "MS-1" ? r() < 0.55 : r() < 0.003;
        const t = T0 + h * H + r() * (load > 0.8 ? 0.12 : 1) * H, ttft = Math.round(qms + pre); rows.push([t, [TK.fmtTime(t, { noZone: true, sec: true }).replace(" ", "T") + "Z", srv, svc, inp, bad ? 0 : out, qms, bad ? "" : ttft, bad ? qms + 30 : Math.round(ttft + ((out - 1) / tps) * 1000), bad ? 503 : 200].join(",")]);
      }
    }
    rows.sort((a, b) => a[0] - b[0]); return { log: [{ name: "model_server_requests.csv", data: ["time,server,service,input_tokens,output_tokens,queue_ms,ttft_ms,total_ms,status"].concat(rows.map((x) => x[1])).join("\n") }] };
  }
  const stats = (xs) => { const g = xs.filter((x) => x.ok), tp = g.map((x) => x.tps).filter(Number.isFinite); return { n: xs.length, err: xs.length ? 1 - g.length / xs.length : NaN, t50: q(g.map((x) => x.ttft), 0.5), t95: q(g.map((x) => x.ttft), 0.95), q95: q(g.map((x) => x.q), 0.95), s10: q(tp, 0.1), s50: q(tp, 0.5) }; };
  const broken = (s, o) => [s.t95 > o.ttft && "first token", s.q95 > o.queue && "queue", s.s10 < o.tps && "speed", s.err * 100 > o.err && "errors"].filter(Boolean);
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, R = []; let bad = 0;
    if (!ctx.files.log.length) ctx.fail("A request log of the model server is needed.", [{ what: "Request log", how: "One row per request: time, input_tokens, output_tokens, queue_ms, ttft_ms, total_ms, status; server and service when you have them." }]);
    for (const f of ctx.files.log) {
      const t = await f.table(), ix = { t: t.idx([/^time/i, /time|date|arriv/i]), inp: t.idx([/(input|prompt).*tok/i]), out: t.idx([/(output|completion|generated).*tok/i]), q: t.idx([/queue|wait/i]), ttft: t.idx([/ttft|first.*tok/i]), tot: t.idx([/total.*(ms|time|lat)|latency|duration|e2e/i]), st: t.idx([/status|code|result/i]), srv: t.idx([/server|host|replica|instance|pod/i]), svc: t.idx([/service|application|route|client/i]) };
      const miss = [["t", "time"], ["inp", "input_tokens"], ["out", "output_tokens"], ["q", "queue_ms"], ["ttft", "ttft_ms"], ["tot", "total_ms"], ["st", "status"]].filter(([k]) => ix[k] < 0).map((x) => x[1]);
      if (miss.length) ctx.fail(`${f.name} has no column for ${miss.join(", ")}.`, [{ what: "Columns", how: `Found: ${t.headers.join(", ") || "none"}. Times inside a request are in milliseconds and counted from its arrival.` }]);
      t.rows.forEach((x) => { const n = (k) => TK.num(x[ix[k]]), T = TK.parseTime(x[ix.t]), s = String(x[ix.st]).trim(), good = /^(2\d\d|ok|success|done|completed)$/i.test(s); if (!Number.isFinite(T) || (good && ![n("ttft"), n("tot"), n("q")].every(Number.isFinite))) { bad++; return; } const out = n("out"), dt = n("tot") - n("ttft"); R.push({ t: T, inp: n("inp"), out, q: n("q"), ttft: n("ttft"), tot: n("tot"), ok: good, st: s, srv: ix.srv < 0 ? "all" : String(x[ix.srv]).trim(), svc: ix.svc < 0 ? "all" : String(x[ix.svc]).trim(), tps: good && out >= 2 && dt > 0 ? ((out - 1) / dt) * 1000 : NaN }); });
    }
    if (!R.some((x) => x.ok)) ctx.fail("No successful request could be read.", [{ what: "Status", how: "Use HTTP codes (200) or the word ok." }]);
    R.sort((a, b) => a.t - b.t); ctx.step(0, bad ? "warn" : "ok", `${TK.fmt(R.length)} requests read${bad ? `, ${bad} incomplete rows left out` : ""}`);
    const all = stats(R), h0 = Math.floor(R[0].t / H), hours = [...TK.groupBy(R, (x) => Math.floor(x.t / H) - h0)].map(([i, xs]) => { const s = stats(xs); return Object.assign(s, { i, t: (h0 + i) * H, miss: broken(s, o) }); }).sort((a, b) => a.i - b.i), miss = hours.filter((x) => x.miss.length);
    ctx.step(1, miss.length ? "warn" : "ok", `${miss.length} of ${hours.length} hours miss a target`);
    const sizes = SIZE.map((n, k) => { const xs = R.filter((x) => x.inp >= EDGE[k] && x.inp < EDGE[k + 1]), s = stats(xs); return Object.assign(s, { name: n, by: TK.range(8).map((b) => { const g = xs.filter((x) => x.ok && Math.floor(TK.hourOf(x.t) / 3) === b).map((x) => x.ttft); return { n: g.length, v: g.length >= 5 ? q(g, 0.95) : NaN }; }) }); });
    const servers = [...TK.groupBy(R, (x) => x.srv)].map(([name, xs]) => Object.assign(stats(xs), { name })).map((s) => Object.assign(s, { miss: broken(s, o) })).sort((a, b) => a.s10 - b.s10), services = [...TK.groupBy(R, (x) => x.svc)].map(([name, xs]) => Object.assign(stats(xs), { name })).sort((a, b) => b.t95 - a.t95);
    const late = R.filter((x) => x.ok && x.ttft > o.ttft), wait = late.filter((x) => x.q >= x.ttft / 2).length;
    ctx.step(2, "ok", `${late.length} late first tokens: ${wait} spent most of it waiting, ${late.length - wait} reading the prompt`);
    const ev = R.flatMap((x) => (Number.isFinite(x.tot) ? [[x.t, 1], [x.t + x.tot, -1]] : [])).sort((a, b) => a[0] - b[0] || a[1] - b[1]); let c = 0, peak = 0, peakT = NaN; ev.forEach((e) => { c += e[1]; if (c > peak) { peak = c; peakT = e[0]; } });
    const good = R.filter((x) => x.ok && x.ttft <= o.ttft && x.q <= o.queue && !(x.tps < o.tps)).length; ctx.step(3, "ok", `at most ${peak} requests at once; ${TK.pct(good / R.length, 1)} met every target`);
    return { R, all, hours, miss, sizes, servers, services, late, wait, peak, peakT, good: good / R.length, o, worst: hours.slice().sort((a, b) => b.t95 - a.t95 || a.i - b.i)[0], miss4: broken(all, o) };
  }
  /* own picture: a pulse; above the line the spread of the first token, below it the queue */
  function pulse(res) {
    const w = 760, L = 52, R = 8, mid = 210, up = 170, dn = 90, n = res.hours[res.hours.length - 1].i + 1, dx = (w - L - R) / n, o = res.o, m1 = Math.max(o.ttft * 1.25, ...res.hours.map((x) => x.t95 || 0)), m2 = Math.max(o.queue * 1.25, ...res.hours.map((x) => x.q95 || 0)), U = (v) => mid - (up * v) / m1, B = (v) => mid + 18 + (dn * v) / m2; let s = "", last = "";
    res.hours.forEach((x) => { const a = L + x.i * dx, W = Math.max(1.5, dx - 1.8), tip = `<title>${TK.esc(`${TK.fmtTime(x.t)}: ${x.n} requests, first token ${TK.fmt(x.t50)} to ${TK.fmt(x.t95)} ms, queue ${TK.fmt(x.q95)} ms, errors ${TK.pct(x.err, 1)}`)}</title>`;
      if (Number.isFinite(x.t95)) s += `<rect x="${a.toFixed(1)}" y="${U(x.t95).toFixed(1)}" width="${W.toFixed(1)}" height="${Math.max(2, U(x.t50) - U(x.t95)).toFixed(1)}" rx="2" fill="${x.t95 > o.ttft ? "var(--red)" : "var(--teal)"}">${tip}</rect><rect x="${a.toFixed(1)}" y="${B(0)}" width="${W.toFixed(1)}" height="${Math.max(1, B(x.q95) - B(0)).toFixed(1)}" rx="2" fill="${x.q95 > o.queue ? "var(--amber)" : "var(--navy)"}">${tip}</rect>`;
      if (x.err * 100 > o.err) s += `<path d="M${(a + W / 2).toFixed(1)},${mid + 3} l6,12 h-12 z" fill="var(--red)">${tip}</path>`;
      const d = TK.dayKey(x.t); if (d !== last && n - x.i > n / 12) { s += `<line x1="${a}" x2="${a}" y1="20" y2="${mid + 18 + dn}" stroke="var(--line)"/><text x="${a + 3}" y="${mid + dn + 36}" class="vs">${d}</text>`; } last = d; });
    s += `<line x1="${L}" x2="${w - R}" y1="${U(o.ttft)}" y2="${U(o.ttft)}" stroke="var(--red)" stroke-dasharray="6 4"/><line x1="${L}" x2="${w - R}" y1="${B(o.queue)}" y2="${B(o.queue)}" stroke="var(--amber)" stroke-dasharray="6 4"/><text x="${L - 6}" y="${U(o.ttft) + 4}" text-anchor="end" class="vs">${o.ttft}</text><text x="${L - 6}" y="${B(o.queue) + 4}" text-anchor="end" class="vs">${o.queue}</text>`;
    return TK.viz.svg(w, mid + dn + 44, `<text x="0" y="14" class="vl">First token, ms</text><text x="0" y="${mid + dn + 36}" class="vl">Queue</text>` + s);
  }
  function sizeMap(res) { const v = res.sizes.map((s) => s.by.map((b) => (Number.isFinite(b.v) ? Math.min(1, b.v / res.o.ttft / 1.5) : NaN))), t = res.sizes.map((s) => s.by.map((b) => (Number.isFinite(b.v) ? TK.fmt(b.v) : b.n ? "few" : ""))); return TK.viz.heat(res.sizes.map((s) => s.name), TK.range(8).map((b) => `${String(b * 3).padStart(2, "0")} to ${String(b * 3 + 3).padStart(2, "0")}`), v, t, { lw: 140, cw: 76, rh: 40 }); }
  const hd = ["", "Requests", "First token, middle ms", "First token, 95 % ms", "Queue, 95 % ms", "Slowest tenth, tokens/s", "Errors"], line = (s) => [s.name, s.n, s.t50, s.t95, s.q95, s.s10, TK.pct(s.err, 2)], fin = (v) => (Number.isFinite(v) ? v : "");
  TK.tool({
    code: "AIR-03", name: "Inference Pulse", cat: "Network automation",
    value: "Turns the request log of a model server into the figures its users feel: wait for the first token, writing speed, queue and errors, by hour, by prompt size and by server.",
    who: "For the people who run a language model on their own servers.",
    intro: "Load the request log and set your four service targets. Every hour is held against them, and each late answer is put down to waiting or to a long prompt.",
    inputs: [
      { id: "log", name: "Request log", get: "the access log or trace export of the model server", fmt: "CSV or Excel: time, input tokens, output tokens, queue ms, time to first token ms, total ms, status; server and service if present", accept: ".csv,.xlsx,.txt" },
      { id: "ttft", name: "First token within", get: "your target", fmt: "Held against the 95 % value of each hour, counted from arrival.", field: { value: 900, min: 1, step: "any", unit: "ms", sample: true } },
      { id: "tps", name: "Writing speed at least", get: "your target", fmt: "Held against the slowest tenth of the answers.", field: { value: 18, min: 0, step: "any", unit: "tokens/s", sample: true } },
      { id: "queue", name: "Queue at most", get: "your target", fmt: "Held against the 95 % value of each hour.", field: { value: 400, min: 0, step: "any", unit: "ms", sample: true } },
      { id: "err", name: "Errors at most", get: "your target", fmt: "Share of requests that did not end well.", field: { value: 2, min: 0, max: 100, step: "any", unit: "%", sample: true } },
    ],
    steps: ["Read the requests", "Judge every hour", "Explain the late answers", "Count what ran at once"],
    miss: "The run stops when a time, a token count or the status is missing. Server and service only add tables.",
    limits: ["Speed and delay say nothing about whether the answers were right.", "Writing speed is output tokens after the first one, divided by the time after the first token. Answers of one token have none.", "A request that never reached the server is not in its log."],
    sources: ["The targets are yours. Percentiles are taken over the requests of each hour, with straight-line interpolation."],
    seo: "Read a model server request log: time to first token, tokens per second, queue time and error share by hour and prompt size, against your targets.",
    sample, run,
    facts: (r) => ({ requests: r.R.length, ttft95: r.all.t95, speed10: r.all.s10, queue95: r.all.q95, errors_pct: r.all.err * 100, hours_missed: r.miss.length, worst_hour: TK.fmtTime(r.worst.t, { noZone: true }), late: r.late.length, late_waiting: r.wait, at_once: r.peak, met_pct: r.good * 100, slowest_server: r.servers[0].name, slowest_service: r.services[0].name }),
    verdict: (r) => `${r.miss.length ? `<b>${r.miss.length} of ${r.hours.length} hours</b> missed a target; the worst began at <b>${TK.fmtTime(r.worst.t)}</b> with ${TK.fmt(r.worst.t95)} ms to the first token` : (r.hours.length === 1 ? "The one hour in the log met the targets" : `All ${r.hours.length} hours met the targets`)}. ${TK.pct(r.good, 1)} of requests met everything.${r.late.length ? ` Of ${TK.fmt(r.late.length)} late first tokens, <b>${TK.pct(r.wait / r.late.length, 0)}</b> were mostly waiting in the queue and the rest mostly reading the prompt.` : ""}`,
    render(res, el) {
      const o = res.o, a = res.all; el.append(TK.ui.tiles([{ k: "First token, 95 %", v: TK.fmt(a.t95) + " ms", d: `target ${o.ttft}`, state: a.t95 > o.ttft ? "bad" : "good" }, { k: "Slowest tenth", v: TK.fmt(a.s10, 1), d: `tokens/s, target ${o.tps}`, state: a.s10 < o.tps ? "bad" : "good" }, { k: "Queue, 95 %", v: TK.fmt(a.q95) + " ms", d: `target ${o.queue}`, state: a.q95 > o.queue ? "bad" : "good" }, { k: "Errors", v: TK.pct(a.err, 2), d: `target ${o.err} %`, state: a.err * 100 > o.err ? "bad" : "good" }, { k: "At once, most", v: String(res.peak), d: TK.fmtTime(res.peakT), state: "info" }]));
      const c = pulse(res); el.append(TK.ui.card("The pulse, hour by hour", c, { svg: c, png: "request_pulse", note: "Upper bars run from the middle request to the 95 % one, red past the target. Lower bars are the queue, amber past its target. A red triangle marks an hour with too many errors. Dashed lines are your targets." }));
      const m = sizeMap(res); el.append(TK.ui.card("First token by prompt size and time of day", m, { svg: m, png: "first_token_by_size", src: "95 % value in ms, UTC", note: "Rows are input tokens. A cell needs five answers to be shown." }));
      el.append(TK.ui.card("Hours that missed", TK.ui.table(["Hour (UTC)", "Missed", "Requests", "First token, 95 % ms", "Queue, 95 % ms", "Slowest tenth, tokens/s", "Errors"], res.miss.map((x) => [TK.fmtTime(x.t, { noZone: true }), x.miss.join(", "), x.n, x.t95, x.q95, x.s10, TK.pct(x.err, 1)]), { max: 15, dec: 0 })));
      el.append(TK.ui.card("By server", TK.ui.table(hd.map((x) => x || "Server"), res.servers.map(line), { dec: 0 }), { src: "slowest writer first" }), TK.ui.card("By service", TK.ui.table(hd.map((x) => x || "Service"), res.services.map(line), { dec: 0 }), { src: "longest first token first" }));
    },
    deliver: [
      { name: "Service_target_report", fmt: ["pdf", "docx"], desc: "The verdict, the pulse picture, the missed hours and the server table.", make: (r, fmt, ctx) => TK.makeDoc({ title: "Model server service report", subtitle: `${TK.fmt(r.R.length)} requests, ${r.miss.length} hours missed a target`, meta: TK.reportMeta(ctx), blocks: [{ kv: [["First token, 95 %", `${TK.fmt(r.all.t95)} ms, target ${r.o.ttft}`], ["Slowest tenth", `${TK.fmt(r.all.s10, 1)} tokens/s, target ${r.o.tps}`], ["Queue, 95 %", `${TK.fmt(r.all.q95)} ms, target ${r.o.queue}`], ["Errors", `${TK.pct(r.all.err, 2)}, target ${r.o.err} %`]] }, { h: "Hour by hour" }, { svg: pulse(r), caption: "Above: first token, middle to 95 %. Below: queue, 95 %." }, { h: "Hours that missed" }, { table: { headers: ["Hour (UTC)", "Missed", "Requests", "First token ms"], rows: r.miss.slice(0, 40).map((x) => [TK.fmtTime(x.t, { noZone: true }), x.miss.join(", "), x.n, Math.round(x.t95)]) } }, { h: "By server" }, { table: { headers: hd.map((x) => x || "Server"), rows: r.servers.map(line) } }] }, fmt) },
      { name: "Hourly_service_figures", fmt: ["csv", "xlsx"], desc: "Every hour with its percentiles, errors and the targets it missed.", make: (r, fmt) => { const h = ["hour_utc", "requests", "first_token_p50_ms", "first_token_p95_ms", "queue_p95_ms", "tokens_per_s_p10", "error_share", "missed"], x = r.hours.map((s) => [TK.fmtTime(s.t, { noZone: true }), s.n, fin(s.t50), fin(s.t95), fin(s.q95), fin(s.s10), s.err, s.miss.join(" ")]); return fmt === "csv" ? TK.csv.stringify(h, x) : TK.xlsx.write([{ name: "Hours", headers: h, rows: x }]); } },
    ],
    tech: ["Deciding between more servers and shorter prompts: the cause of the late answers points to one of them", "Acceptance test of a new model server against written targets", "Finding the one server that writes slowly after a restart or a heat alarm"],
  });
})();
