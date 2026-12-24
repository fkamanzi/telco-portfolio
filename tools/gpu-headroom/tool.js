/* AIR-04 GPU Headroom */
(function () {
  const H = 3600000, D = 86400000, HUE = ["var(--teal)", "var(--purple)", "var(--amber)", "var(--blue)", "var(--green)", "var(--navy)", "var(--red)", "var(--muted)"];
  /* sample: twelve accelerators, one row an hour for four weeks; made up for this page */
  function sample() {
    const r = TK.rng(9404), T0 = Date.UTC(2026, 9, 26), rows = ["time,host,card,service,memory_used_gb,memory_total_gb,compute_pct,requests"];
    const C = [["GH-1", "GH-1/0", "ticket assistant", 31, 0.02, 46, 0.55, 13], ["GH-1", "GH-1/1", "ticket assistant", 31, 0.02, 44, 0.5, 13], ["GH-1", "GH-1/2", "speech to text", 11, 0, 24, 0, 10], ["GH-1", "GH-1/3", "alarm grouping", 9, 0.01, 17, 0.1, 14], ["GH-2", "GH-2/0", "document search", 18, 0.28, 30, 0.35, 11], ["GH-2", "GH-2/1", "night reports", 22, 0, 62, 0.1, 2], ["GH-2", "GH-2/2", "field photo check", 14, 0, 28, 0.1, 15], ["GH-2", "GH-2/3", "translation", 8, 0, 9, 0, 12], ["GH-3", "GH-3/0", "traffic forecast", 13, 0, 38, 0, 1], ["GH-3", "GH-3/1", "churn model", 6, 0, 4, 0, 9], ["GH-3", "GH-3/2", "log search", 24, 0.31, 33, 0.2, 13], ["GH-3", "GH-3/3", "test bench", 3, 0, 2, 0, 16]];
    for (let h = 0; h < 28 * 24; h++) C.forEach(([host, card, svc, m, gm, c, gc, at]) => { const d = h / 24, dist = Math.min(Math.abs((h % 24) - at), 24 - Math.abs((h % 24) - at)), act = Math.exp(-(dist * dist) / (at < 5 ? 5 : 26)), u = TK.clamp((c + gc * d) * act + 1 + r() * 3, 0, 100); rows.push([TK.fmtTime(T0 + h * H, { noZone: true }).replace(" ", "T") + "Z", host, card, svc, (m + gm * d + act * m * 0.08 + r() * 0.3).toFixed(1), 48, u.toFixed(1), Math.round(u * 14 * (0.9 + r() * 0.2))].join(",")); });
    return { log: [{ name: "accelerator_use_hourly.csv", data: rows.join("\n") }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, rows = []; let bad = 0;
    if (!ctx.files.log.length) ctx.fail("A use log of the accelerators is needed.", [{ what: "Use log", how: "Hourly rows: time, card, service, memory_used_gb, memory_total_gb, compute_pct, requests; host when you have it." }]);
    for (const f of ctx.files.log) {
      const t = await f.table(), ix = { t: t.idx([/time|date/i]), card: t.idx([/^card/i, /gpu.*(id|name|uuid)|accelerator|device|card/i]), svc: t.idx([/service|model|workload|process/i]), mu: t.idx([/mem.*used/i, /used.*mem/i]), mt: t.idx([/mem.*(total|size|cap)/i]), c: t.idx([/compute|util/i]), rq: t.idx([/request/i]), host: t.idx([/host|server|node/i]) };
      const miss = [["t", "time"], ["card", "card"], ["svc", "service"], ["mu", "memory_used_gb"], ["mt", "memory_total_gb"], ["c", "compute_pct"]].filter(([k]) => ix[k] < 0).map((x) => x[1]);
      if (miss.length) ctx.fail(`${f.name} has no column for ${miss.join(", ")}.`, [{ what: "Columns", how: `Found: ${t.headers.join(", ") || "none"}.` }]);
      const mb = [ix.mu, ix.mt].map((k) => (/mi?b\b|_mi?b/i.test(t.headers[k]) ? 1 / 1024 : 1));
      t.rows.forEach((x) => { const T = TK.parseTime(x[ix.t]), mu = TK.num(x[ix.mu]) * mb[0], mt = TK.num(x[ix.mt]) * mb[1], c = TK.num(x[ix.c]); if (![T, mu, mt, c].every(Number.isFinite) || mt <= 0) { bad++; return; } rows.push({ h: Math.floor(T / H), card: String(x[ix.card]).trim(), svc: String(x[ix.svc]).trim(), mu, mt, c, rq: ix.rq < 0 ? NaN : TK.num(x[ix.rq]), host: ix.host < 0 ? "" : String(x[ix.host]).trim() }); });
    }
    if (!rows.length) ctx.fail("No row has a readable time, memory and compute value.", [{ what: "Units", how: "Memory in GB or MB (say so in the column name), compute in per cent." }]);
    ctx.step(0, bad ? "warn" : "ok", `${TK.fmt(rows.length)} rows read${bad ? `, ${bad} unreadable left out` : ""}`);
    let day0 = Infinity, dayN = -Infinity; rows.forEach((x) => { const d = Math.floor(x.h / 24); if (d < day0) day0 = d; if (d > dayN) dayN = d; });
    if (dayN - day0 < 6) ctx.fail(`The log covers ${dayN - day0 + 1} day(s). Growth needs at least seven.`, [{ what: "Longer log", how: "Export a week or more." }]);
    /* one item is one service on one card; its load is the highest value of each hour */
    const items = [...TK.groupBy(rows, (x) => x.card + "\u0001" + x.svc).values()].map((xs) => { const by = new Map(), md = new Map(); let mem = 0; xs.forEach((x) => { const d = Math.floor(x.h / 24) - day0; md.set(d, Math.max(md.get(d) || 0, x.mu)); by.set(x.h, Math.max(by.get(x.h) || 0, x.c)); mem = Math.max(mem, x.mu); }); return { card: xs[0].card, svc: xs[0].svc, mem, by, md, mt: xs[0].mt, peak: Math.max(...by.values()) }; });
    const cards = [...TK.groupBy(rows, (x) => x.card)].map(([card, xs]) => {
      const its = items.filter((i) => i.card === card), mt = xs[0].mt, hm = new Map(), hc = new Map(); TK.groupBy(xs, (x) => x.h).forEach((g, h) => { hm.set(h, TK.sum(g.map((x) => x.mu))); hc.set(h, TK.sum(g.map((x) => x.c))); });
      const daily = (m, k) => { const d = new Map(); m.forEach((v, h) => { const q = Math.floor(h / 24) - day0; d.set(q, Math.max(d.get(q) || 0, v * k)); }); const l = [...d].sort((a, b) => a[0] - b[0]), f = TK.linreg(l.map((x) => x[0]), l.map((x) => x[1])); return { l, f }; };
      const M = daily(hm, 100 / mt), C = daily(hc, 1), left = (s, lim) => { const now = s.f.a + s.f.b * (dayN - day0); return now >= lim ? 0 : s.f.b > 1e-9 ? (lim - now) / s.f.b : Infinity; }, lm = left(M, o.mem), lc = left(C, o.comp), memPk = Math.max(...M.l.map((x) => x[1])), cPk = Math.max(...C.l.map((x) => x[1]));
      return { card, host: xs[0].host, mt, its, memPk, cPk, free: Math.max(0, (o.mem - memPk) * mt / 100), freeC: Math.max(0, o.comp - cPk), gm: M.f.b * 30, gc: C.f.b * 30, days: Math.min(lm, lc), first: lm <= lc ? "memory" : "compute", rq: TK.sum(xs.map((x) => x.rq)), idle: cPk < o.idle };
    }).sort((a, b) => (a.card < b.card ? -1 : 1));
    const soon = cards.filter((c) => c.days <= o.ahead).sort((a, b) => a.days - b.days), idle = cards.filter((c) => c.idle); ctx.step(1, "ok", `${cards.length} cards, ${idle.length} below ${o.idle} % compute at their peak`); ctx.step(2, soon.length ? "bad" : "ok", `${soon.length} full within ${o.ahead} days at the present growth`);
    items.forEach((i) => { const gd = new Map(); i.by.forEach((c, h) => { const d = Math.floor(h / 24) - day0; gd.set(d, Math.max(gd.get(d) || 0, c)); }); const f = TK.linreg([...gd.keys()], [...gd.values()]), m = TK.linreg([...i.md.keys()], [...i.md.values()]); i.mem2 = i.mem + Math.max(0, m.b || 0) * o.keep; const k = i.peak > 0 ? (i.peak + Math.max(0, f.b || 0) * o.keep) / i.peak : 1; i.by2 = new Map([...i.by].map(([h, c]) => [h, c * k])); });
    /* packing, each load first grown by the days to keep room for: largest memory first, into the first card where memory and the hour-by-hour compute sum both stay under the ceilings */
    const plan = []; let extra = 0;
    TK.groupBy(items, (i) => i.mt).forEach((g, mt) => {
      const bins = []; g.sort((a, b) => b.mem2 - a.mem2 || (a.card + a.svc < b.card + b.svc ? -1 : 1)).forEach((it) => {
        const fit = bins.find((b) => { if (b.its.some((x) => x.svc === it.svc) || b.mem + it.mem2 > (o.mem / 100) * mt + 1e-9) return false; for (const [h, c] of it.by2) if (c + (b.by.get(h) || 0) > o.comp + 1e-9) return false; return true; });
        const b = fit || { its: [], mem: 0, by: new Map(), mt }; if (!fit) bins.push(b); b.its.push(it); b.mem += it.mem2; it.by2.forEach((c, h) => b.by.set(h, (b.by.get(h) || 0) + c)); });
      const names = new Set(g.map((x) => x.card)); bins.forEach((b) => { const w = b.its.find((x) => names.has(x.card)); if (w) { b.card = w.card; names.delete(w.card); } }); bins.forEach((b) => { if (!b.card) { b.card = [...names][0] || `new card ${++extra}`; names.delete(b.card); } b.peak = Math.max(...b.by.values()); }); plan.push(...bins);
    });
    plan.sort((a, b) => (a.card < b.card ? -1 : 1)); const short = extra, kept = new Set(plan.map((b) => b.card)), freed = cards.filter((c) => !kept.has(c.card)).map((c) => c.card), moves = plan.flatMap((b) => b.its.filter((i) => i.card !== b.card).map((i) => [i.svc, i.card, b.card, i.mem, i.peak]));
    ctx.step(3, "ok", `${cards.length} cards can become ${plan.length}: ${moves.length} move(s)`);
    const over = items.filter((i) => i.mem2 > (o.mem / 100) * i.mt + 1e-9 || Math.max(...i.by2.values()) > o.comp + 1e-9);
    return { short, over, rows: rows.length, cards, items, plan, freed, moves, soon, idle, o, last: (dayN + 1) * D, svcs: TK.uniq(TK.sortBy(items, (i) => -i.mem).map((i) => i.svc)) };
  }
  /* own picture: every card as a tank, today above and packed below; the thin column beside it is compute */
  function tanks(res) {
    const w = 760, per = 12, col = (s) => { const i = res.svcs.indexOf(s), c = HUE[i % HUE.length]; return i < HUE.length ? c : `color-mix(in srgb, ${c} 50%, var(--surface))`; }, cw = w / per, th = 104; let s = "", y = 4;
    const draw = (title, list) => { s += `<text x="0" y="${y + 13}" class="vt">${TK.esc(title)}</text>`; y += 30;
      list.forEach((c, i) => { const x = (i % per) * cw, yy = y + Math.floor(i / per) * (th + 38), bw = cw - 24; let b = yy + th;
        s += `<rect x="${x}" y="${yy}" width="${bw}" height="${th}" rx="4" fill="${c.off ? "none" : "var(--soft)"}" stroke="var(--line)"${c.off ? ' stroke-dasharray="4 4"' : ""}/>`;
        if (c.off) s += `<text x="${x + bw / 2}" y="${yy + th / 2 + 4}" text-anchor="middle" class="vs">free</text>`;
        else { c.its.forEach((it) => { const h = Math.min((th * (c.grown ? it.mem2 : it.mem)) / c.mt, b - yy); b -= h; s += `<rect x="${x + 1}" y="${b.toFixed(1)}" width="${bw - 2}" height="${Math.max(1, h - 1).toFixed(1)}" fill="${col(it.svc)}"><title>${TK.esc(`${it.svc}: ${TK.fmt(it.mem, 1)} GB, ${TK.fmt(it.peak, 0)} % compute at its peak`)}</title></rect>`; }); const ch = (th * Math.min(100, c.peak)) / 100; s += `<rect x="${x + bw + 3}" y="${yy}" width="8" height="${th}" rx="3" fill="var(--soft)"/><rect x="${x + bw + 3}" y="${yy + th - ch}" width="8" height="${ch}" rx="3" fill="${c.peak > res.o.comp ? "var(--red)" : "var(--ink)"}"/><line x1="${x}" x2="${x + bw}" y1="${yy + th * (1 - res.o.mem / 100)}" y2="${yy + th * (1 - res.o.mem / 100)}" stroke="var(--red)" stroke-width="1.5" stroke-dasharray="4 3"/>`; }
        s += `<text x="${x}" y="${yy + th + 16}" class="vs">${TK.esc(TK.viz.fit(c.card, 12, false, cw - 4))}</text>`; });
      y += Math.ceil(list.length / per) * (th + 38) + 6; };
    draw(`Now: ${res.cards.length} cards`, res.cards.map((c) => ({ card: c.card, mt: c.mt, its: c.its, peak: c.cPk }))); draw(`Packed, with ${res.o.keep} days of growth: ${res.plan.length} card${res.plan.length === 1 ? "" : "s"}`, res.cards.map((c) => c.card).concat(res.plan.map((b) => b.card).filter((n) => /^new card /.test(n))).map((card) => ({ card })).map((c) => res.plan.filter((b) => b.card === c.card).map((b) => Object.assign({ grown: true }, b))[0] || { card: c.card, off: true }));
    let x = 0; res.svcs.slice(0, 16).forEach((v) => { const tw = TK.viz.tw(v, 12) + 32; if (x + tw > w) { x = 0; y += 20; } s += `<rect x="${x}" y="${y}" width="12" height="12" rx="3" fill="${col(v)}"/><text x="${x + 17}" y="${y + 11}" class="vs">${TK.esc(v)}</text>`; x += tw; });
    return TK.viz.svg(w, y + 18, s);
  }
  const when = (r, c) => (c.days === 0 ? "already" : c.days > 730 ? "not in two years" : TK.dayKey(r.last + c.days * D)), hd = ["Card", "Service", "Full at this growth", "First to fill", "Memory peak", "Compute peak", "Free memory GB", "Memory growth, points a month", "Compute growth, points a month"], cr = (r) => r.cards.map((c) => [c.card, c.its.map((i) => i.svc).join(", "), when(r, c), c.days > 730 ? "" : c.first, TK.pct(c.memPk / 100, 0), TK.pct(c.cPk / 100, 0), c.free, c.gm, c.gc]), mh = ["Service", "From card", "To card", "Memory GB", "Compute peak %"];
  TK.tool({
    code: "AIR-04", name: "GPU Headroom", cat: "Network automation",
    value: "Reads the use log of your accelerator cards and shows the room left on each, the date it fills up, and how the same work packs onto fewer cards.",
    who: "For platform owners who are asked to buy more cards.",
    intro: "Load an hourly use log of a week or more. Set the ceilings you are willing to run at; the packing respects them in every hour of the log.",
    inputs: [
      { id: "log", name: "Accelerator use log", get: "the card monitor or the metrics store, hourly", fmt: "CSV or Excel: time, card, service, memory used, memory total, compute %, requests; host if present", accept: ".csv,.xlsx,.txt" },
      { id: "mem", name: "Memory ceiling", get: "your rule", fmt: "No card is filled beyond this share of its memory.", field: { value: 90, min: 10, max: 100, step: "any", unit: "%", sample: true } },
      { id: "comp", name: "Compute ceiling", get: "your rule", fmt: "Highest compute use you accept in the busiest hour.", field: { value: 80, min: 10, max: 100, step: "any", unit: "%", sample: true } },
      { id: "idle", name: "Idle below", get: "your rule", fmt: "A card whose busiest hour stays under this is called idle.", field: { value: 10, min: 0, max: 100, step: "any", unit: "% compute", sample: true } },
      { id: "keep", name: "Growth to keep room for", get: "your rule", fmt: "Each load is grown by this many days before it is packed. Zero packs the past as it was.", field: { value: 60, min: 0, step: 1, unit: "days", sample: true } },
      { id: "ahead", name: "Warn this far ahead", get: "your buying time", fmt: "Order plus delivery time of a new card.", field: { value: 120, min: 1, step: 1, unit: "days", sample: true } },
    ],
    steps: ["Read the log", "Measure the peaks", "Carry the growth forward", "Pack the services"],
    miss: "Fewer than seven days, or a log without memory and compute columns, stops the run.",
    limits: ["The packing puts the largest service first and takes the first card that fits. It is a plan that works on the log, not a proof that no smaller plan exists.", "Compute shares are added hour by hour. Two services on one card can still slow each other inside an hour, so move one at a time and measure.", "Two copies of one service are never put on the same card, and cards of different memory size are packed apart."],
    sources: ["Growth is a straight line through the daily peaks. The ceilings are your settings."],
    seo: "See the room left on every accelerator card, the date each one fills at present growth, and a packing plan that frees cards. Runs on your use log.",
    sample, run,
    facts: (r) => ({ rows: r.rows, cards: r.cards.length, idle: r.idle.map((c) => c.card).join("; "), soon: r.soon.map((c) => c.card).join("; "), first_full_days: r.soon.length ? r.soon[0].days : "none", packed: r.plan.length, freed: r.freed.length, outgrow: r.over.map((i) => i.card).sort().join("; "), plan: r.plan.map((b) => b.its.map((i) => i.card + ":" + i.svc).sort().join("+")).sort().join(" | "), free_memory: TK.sum(r.cards.map((c) => c.free)) }),
    verdict: (r) => `The work on ${r.cards.length} cards ${r.short ? "needs" : "can be packed onto"} <b>${r.plan.length}</b>${r.short ? " under your ceilings" : r.freed.length ? `, which frees <b>${r.freed.length}</b>` : ", so none can be freed"} with ${r.o.keep} days of growth kept free.${r.over.length ? ` <b>${r.over.length} load${r.over.length === 1 ? " outgrows" : "s outgrow"} a whole card</b> in that time and must be split or moved to a larger one.` : ""} ${r.soon.length ? `<b>${r.soon[0].card}</b> fills first: its ${r.soon[0].first} ${r.soon[0].days === 0 ? "is already past the ceiling" : `reaches the ceiling around ${when(r, r.soon[0])}`}.` : `No card fills within ${r.o.ahead} days.`} ${r.idle.length} card${r.idle.length === 1 ? " is" : "s are"} idle.`,
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Cards that can be freed", v: String(res.freed.length), d: `${res.cards.length} in use, ${res.plan.length} needed`, state: res.freed.length ? "good" : "info" }, { k: "Full soon", v: String(res.soon.length), d: `within ${res.o.ahead} days`, state: res.soon.length ? "bad" : "good" }, { k: "Idle cards", v: String(res.idle.length), d: `never above ${res.o.idle} % compute`, state: res.idle.length ? "warn" : "good" }, { k: "Free memory", v: TK.fmt(TK.sum(res.cards.map((c) => c.free))) + " GB", d: "under the ceiling, all cards", state: "info" }]));
      const c = tanks(res); el.append(TK.ui.card("The cards today and after packing", c, { svg: c, png: "card_packing", note: "Each tank is the memory of one card at its peak, with the ceiling dashed. The narrow column beside it is compute in the busiest hour. The lower row is drawn with " + res.o.keep + " days of growth added." }));
      el.append(TK.ui.card("Moves", res.moves.length ? TK.ui.table(mh, res.moves, { dec: 1 }) : TK.h("p", "No service has to move."), { src: res.freed.length ? "then switch off or reuse " + res.freed.join(", ") : "" }), TK.ui.card("Room and growth by card", TK.ui.table(hd, cr(res), { dec: 1 })));
    },
    deliver: [
      { name: "Card_capacity_report", fmt: ["pdf", "docx"], desc: "Verdict, tanks before and after, the moves and the fill dates, for the buying decision.", make: (r, fmt, ctx) => TK.makeDoc({ title: "Accelerator capacity report", subtitle: `${r.cards.length} cards now, ${r.plan.length} needed`, meta: TK.reportMeta(ctx), blocks: [{ svg: tanks(r), caption: "Memory at its peak per card; the narrow column is compute" }, { h: "Moves" }, { table: { headers: mh, rows: r.moves } }, { h: "Room and growth" }, { table: { headers: hd.slice(0, 7), rows: cr(r).map((x) => x.slice(0, 7)) } }] }, fmt) },
      { name: "Packing_plan", fmt: ["xlsx", "csv"], desc: "The moves, with a sheet for room and growth in the workbook.", make: (r, fmt) => (fmt === "csv" ? TK.csv.stringify(mh, r.moves) : TK.xlsx.write([{ name: "Moves", headers: mh, rows: r.moves }, { name: "Cards", headers: hd, rows: cr(r) }])) },
    ],
    money: { terms: [{ id: "n", label: "Cards freed", auto: (r) => r.freed.length }, { id: "p", label: "Cost of one card a year", unit: "USD", ph: "lease or price ÷ years" }], ops: ["×"], expr: "n*p", result: "Not spent in a year", unit: "USD" },
    tech: ["Before a purchase order: check whether the present cards are full or only spread out", "Choosing which services may share a card because their busy hours differ", "Planning a host for maintenance: the packed view shows how few cards must stay up"],
  });
})();
