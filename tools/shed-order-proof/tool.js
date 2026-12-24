/* SEG-01 Shed Order Proof */
(function () {
  const M = 60000;
  /* sample: two mobility nodes, one evening, six traffic classes; made up for this page */
  const CL = [["Emergency calls", 1, 14], ["Voice call setup", 2, 210], ["Registrations", 3, 420], ["Data session setup", 4, 640], ["Periodic updates", 5, 380], ["Meter reports", 6, 520]];
  function sample() {
    const r = TK.rng(5101), rows = ["time,node,class,offered,served"], T0 = Date.UTC(2026, 10, 12, 16);
    [["MM-1", 2350, [6, 5, 4, 3, 2, 1]], ["MM-2", 2300, [3, 6, 5, 4, 2, 1]]].forEach(([node, cap, shed]) => {
      for (let m = 0; m < 180; m++) {
        const surge = m >= 62 && m < 84 ? 1.42 : m >= 128 && m < 151 ? 1.75 : 1, ramp = m === 62 || m === 128 ? 0.62 : 1;
        const off = CL.map(([, , b], i) => Math.round(b * (1 + (surge - 1) * ramp * (i === 0 ? 0.3 : i === 2 ? 1.6 : 1)) * (0.94 + r() * 0.12)));
        let over = Math.max(0, TK.sum(off) - cap); const srv = off.slice();
        shed.forEach((rk) => { const i = rk - 1, d = Math.min(node === "MM-1" ? off[i] : Math.round(off[i] * 0.92), over); srv[i] -= d; over -= d; });
        CL.forEach(([n], i) => { if (r() < 0.02 && off[i] > 100 && srv[i] > 3) srv[i] -= 1; rows.push([TK.fmtTime(T0 + m * M, { noZone: true }).replace(" ", "T") + ":00Z", node, n, off[i], srv[i]].join(",")); });
      }
    });
    return { log: [{ name: "overload_minutes.csv", data: rows.join("\n") }], order: [{ name: "agreed_order.csv", data: ["class,importance"].concat(CL.map(([n, k]) => `${n},${k}`)).join("\n") }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const F = ctx.files, thr = ctx.opts.thr / 100, gap = ctx.opts.gap;
    if (!F.log.length || !F.order.length) ctx.fail("The minute log and the agreed order are both needed.", [{ what: "Minute log", how: "One row per minute, node and class: time, node, class, offered, served (or dropped)." }, { what: "Agreed order", how: "One row per class: class, importance, where 1 is the last to be dropped." }]);
    if (!(thr > 0) || !(gap >= 1)) ctx.fail("The two settings must be above zero.", [{ what: "Settings", how: "Give the drop share that counts as shedding and the quiet minutes that end an event." }]);
    const ot = await F.order[0].table(), oc = ot.idx([/class|service|traffic|type/i]), op = ot.idx([/import|prio|rank|order|level/i]);
    if (oc < 0 || op < 0) ctx.fail(`${F.order[0].name} has no class or importance column.`, [{ what: "Columns", how: "Name them class and importance. 1 is the most important." }]);
    const key = (s) => String(s).trim().toLowerCase(), rank = new Map(); ot.rows.forEach((x) => { const v = TK.num(x[op]); if (Number.isFinite(v) && String(x[oc]).trim()) rank.set(key(x[oc]), { name: String(x[oc]).trim(), rank: v }); });
    const by = new Map(), unknown = new Set(); let n = 0, bad = 0;
    for (const f of F.log) {
      const t = await f.table(), ix = { t: t.idx([/time|minute|date/i]), node: t.idx([/node|host|instance|element/i]), c: t.idx([/class|service|traffic|type/i]), o: t.idx([/offer|request|arriv|attempt|received/i]), s: t.idx([/served|accept|admit|handled|passed/i]), d: t.idx([/drop|shed|reject|discard/i]) };
      if (ix.t < 0 || ix.c < 0 || ix.o < 0 || (ix.s < 0 && ix.d < 0)) ctx.fail(`${f.name} lacks a column this check needs.`, [{ what: "Columns", how: "time, class, offered, and either served or dropped. A node column is used when present." }]);
      t.rows.forEach((x) => {
        const at = TK.parseTime(x[ix.t]), off = TK.num(x[ix.o]), srv = ix.s >= 0 ? TK.num(x[ix.s]) : off - TK.num(x[ix.d]); if (![at, off, srv].every(Number.isFinite) || off < 0) { bad++; return; }
        const k = key(x[ix.c]); if (!rank.has(k)) { unknown.add(String(x[ix.c]).trim()); return; } n++;
        const node = ix.node < 0 ? "All" : String(x[ix.node]).trim(), mi = Math.floor(at / M) * M, nm = by.get(node) || by.set(node, new Map()).get(node), row = nm.get(mi) || nm.set(mi, new Map()).get(mi), e = row.get(k) || row.set(k, { off: 0, srv: 0 }).get(k);
        e.off += off; e.srv += Math.min(srv, off);
      });
    }
    if (!n) ctx.fail("No row of the log matches a class in the agreed order.", [{ what: "Class names", how: `Use the same names in both files. The log holds: ${[...unknown].slice(0, 8).join(", ") || "no readable rows"}.` }]);
    ctx.step(0, bad || unknown.size ? "warn" : "ok", `${TK.fmt(n)} rows read${bad ? `, ${bad} unreadable left out` : ""}${unknown.size ? `; classes without an agreed place left out: ${[...unknown].slice(0, 5).join(", ")}` : ""}`);
    const classes = TK.sortBy([...rank.entries()].map(([k, v]) => ({ k, ...v })), (c) => c.rank), tot = new Map(classes.map((c) => [c.k, { off: 0, drop: 0, wrong: 0, mins: 0 }])), eps = []; let minutes = 0, over = 0, inv = 0, drops = 0, wrong = 0;
    by.forEach((mm, node) => {
      let ep = null; [...mm.keys()].sort((a, b) => a - b).forEach((mi) => {
        const row = mm.get(mi); minutes++; const cs = classes.filter((c) => row.has(c.k)).map((c) => ({ c, off: row.get(c.k).off, srv: row.get(c.k).srv })); let left = TK.sum(cs.map((x) => x.srv));
        TK.groupBy(cs, (x) => x.c.rank).forEach((g) => { const o = TK.sum(g.map((x) => x.off)), take = Math.min(o, left); left -= take; g.forEach((x) => { x.ideal = o ? (x.off * take) / o : 0; }); });
        cs.forEach((x) => { x.drop = x.off - x.srv; x.share = x.off ? x.drop / x.off : 0; x.wrong = Math.max(0, x.ideal - x.srv); x.hit = x.share >= thr; });
        if (!cs.some((x) => x.hit)) return; over++;
        const bad = cs.filter((x) => x.off && x.wrong / x.off >= thr); if (bad.length) inv++;
        cs.forEach((x) => { const t = tot.get(x.c.k); t.off += x.off; t.drop += x.drop; drops += x.drop; if (bad.length) { t.wrong += x.wrong; wrong += x.wrong; if (x.wrong / x.off >= thr) t.mins++; } });
        if (!ep || mi - ep.end > gap * M) { ep = { node, start: mi, end: mi, mins: [], first: new Map() }; eps.push(ep); }
        ep.end = mi; ep.mins.push({ t: mi, cs, inv: bad.length > 0, wrong: bad.length ? TK.sum(cs.map((x) => x.wrong)) : 0 }); cs.filter((x) => x.hit).sort((a, b) => b.share - a.share).forEach((x) => { if (!ep.first.has(x.c.k)) ep.first.set(x.c.k, mi); });
      });
    });
    if (!over) { ctx.step(1, "ok", `no class lost ${TK.pct(thr, 1)} or more in any of ${TK.fmt(minutes)} node minutes`); ctx.step(2, "ok", "nothing was shed, so there is no order to test"); }
    eps.forEach((e) => { e.seen = [...e.first.keys()].map((k) => rank.get(k).name); const m0 = e.mins[0]; e.due = m0.cs.filter((x) => x.off > 0).slice(-1)[0].c.name; e.ok = !e.mins.some((m) => m.inv); e.wrong = TK.sum(e.mins.map((m) => m.wrong)); e.inv = e.mins.filter((m) => m.inv).length; e.drop = TK.sum(e.mins.flatMap((m) => m.cs.map((x) => x.drop))); });
    if (over) { ctx.step(1, "ok", `${over} minutes of shedding in ${eps.length} event${eps.length === 1 ? "" : "s"}`); ctx.step(2, inv ? "bad" : "ok", inv ? `${inv} minutes broke the agreed order` : "every minute followed the agreed order"); }
    const cls = classes.map((c) => ({ name: c.name, rank: c.rank, ...tot.get(c.k) })), worst = TK.sortBy(cls, (c) => c.wrong, true)[0];
    return { classes: cls, eps, minutes, over, inv, drops, wrong, worst: worst && worst.wrong > 0 ? worst : null, thr, nodes: [...by.keys()] };
  }
  /* own picture: each event as a strip, classes by importance; red = dropped although a less important class was served */
  function strips(res) {
    const w = 940, L = 158, eps = TK.sortBy(res.eps, (e) => e.wrong, true).slice(0, 5); let s = "", y = 4;
    [["var(--navy)", "dropped, and its turn"], ["var(--red)", "dropped before its turn"], ["var(--soft)", "served"]].forEach(([c, t], i) => { s += `<rect x="${L + i * 210}" y="${y}" width="13" height="13" rx="2" fill="${c}" stroke="var(--line)"/><text x="${L + 19 + i * 210}" y="${y + 11}" class="vs">${t}</text>`; }); y += 34;
    eps.forEach((e) => {
      const n = Math.round((e.end - e.start) / M) + 1, k = Math.max(1, Math.ceil(n / 120)), cols = Math.ceil(n / k), dx = Math.min(34, (w - L - 4) / cols), H = 21;
      s += `<text x="0" y="${y + 12}" class="vt">${TK.esc(TK.viz.fit(e.node, 15, true, 150))}</text><text x="${L}" y="${y + 12}" class="vl">${TK.esc(TK.viz.fit(`${TK.fmtTime(e.start, { noZone: true })} UTC, ${n} min. ${e.ok ? "Order kept." : `Order broken for ${e.inv} min, ${TK.fmt(e.wrong)} dropped too early.`}`, 13, true, w - L))}</text>`; y += 22;
      res.classes.forEach((c, i) => {
        s += `<text x="${L - 8}" y="${y + i * H + 15}" text-anchor="end" class="vs">${TK.esc(TK.viz.fit(c.name, 12, false, L - 14))}</text><rect x="${L}" y="${y + i * H + 1}" width="${(cols * dx).toFixed(1)}" height="${H - 3}" fill="var(--soft)"/>`;
        for (let q = 0; q < cols; q++) { const xs = e.mins.filter((m) => Math.floor((m.t - e.start) / M / k) === q).map((m) => m.cs.find((x) => x.c.name === c.name)).filter(Boolean); if (!xs.length) continue; const off = TK.sum(xs.map((x) => x.off)), sh = off ? TK.sum(xs.map((x) => x.drop)) / off : 0, wr = off ? TK.sum(xs.map((x) => x.wrong)) / off : 0; if (sh < res.thr) continue; const h = Math.max(3, (H - 3) * Math.min(1, sh)), hw = h * Math.min(1, wr / sh); s += `<g><title>${TK.esc(`${c.name}, minute ${q * k + 1}: ${TK.pct(sh, 0)} dropped, ${TK.pct(wr, 0)} before its turn`)}</title><rect x="${(L + q * dx).toFixed(1)}" y="${(y + i * H + H - 2 - h).toFixed(1)}" width="${(dx - 1).toFixed(1)}" height="${h.toFixed(1)}" fill="var(--navy)"/>${wr >= res.thr ? `<rect x="${(L + q * dx).toFixed(1)}" y="${(y + i * H + H - 2 - hw).toFixed(1)}" width="${(dx - 1).toFixed(1)}" height="${hw.toFixed(1)}" fill="var(--red)"/>` : ""}</g>`; }
      });
      y += res.classes.length * H + 20;
    });
    return TK.viz.svg(w, y, s);
  }
  const evRows = (res) => TK.sortBy(res.eps, (e) => e.wrong, true).map((e) => [e.node, TK.fmtTime(e.start, { noZone: true }), e.mins.length, e.seen.join(", "), e.due, e.inv, Math.round(e.wrong)]);
  const evH = ["Node", "Start (UTC)", "Minutes", "Dropped, in the order it began", "Should go first", "Minutes out of order", "Dropped too early"];
  TK.tool({
    code: "SEG-01", name: "Shed Order Proof", cat: "Traffic segmentation",
    value: "Checks, minute by minute, whether an overloaded node dropped the traffic you agreed to drop first, and counts the important requests it refused while less important ones were still served.",
    seo: "Check whether an overloaded core node dropped traffic in the order you agreed, minute by minute, and count important requests refused too early.",
    who: "For core engineers who set overload priorities and must show that the node obeys them.",
    intro: "Load the minute counts of what each class offered and what was served, with your agreed order. For every minute the served total is dealt out again in the agreed order; any gap to what really happened is an inversion.",
    inputs: [
      { id: "log", name: "Minute log", get: "node statistics or a signalling probe, one row per minute and class", fmt: "CSV or Excel: time, node, class, offered, served (dropped works in place of served)", accept: ".csv,.xlsx,.txt" },
      { id: "order", name: "Agreed order", get: "your overload policy", fmt: "CSV or Excel: class, importance. 1 is the last to be dropped; two classes may share a number.", accept: ".csv,.xlsx,.txt", multiple: false },
      { id: "thr", name: "Drop share that counts", get: "your policy", fmt: "Below this share of a class's offered traffic a loss is taken as noise.", field: { value: 2, min: 0.1, max: 100, step: "any", unit: "%", sample: true } },
      { id: "gap", name: "Quiet minutes that end an event", get: "your choice", fmt: "Shedding minutes closer than this belong to one event.", field: { value: 5, min: 1, step: 1, unit: "min", sample: true } },
    ],
    steps: ["Match the classes", "Find the shedding minutes", "Test the order"],
    miss: "The run stops if a class, an offered count or the agreed order is absent. Classes in the log without an agreed place are named and left out.",
    limits: ["Counts per minute hide order inside the minute. Load shorter periods if the node reports them.", "A class refused by another node upstream never reaches this log, so it cannot be judged here.", "It shows that the order was broken, not which setting broke it."],
    sources: [["3GPP TS 29.500", "https://www.3gpp.org/dynareport/29500.htm", "overload control and message priority on 5G core interfaces"], ["RFC 7944", "https://www.rfc-editor.org/rfc/rfc7944", "using priority to choose which Diameter requests to shed first"]],
    sample, run, facts: (r) => ({ overload_minutes: r.over, inverted_minutes: r.inv, events: r.eps.length, dropped: r.drops, dropped_too_early: r.wrong, most_harmed: r.worst ? r.worst.name : "none", first_dropped: TK.sortBy(r.eps, (e) => e.node + e.start).map((e) => `${e.node}:${e.seen[0]}`).join(";") }),
    verdict: (r) => (!r.over ? `No class lost traffic above your limit in ${TK.fmt(r.minutes)} node minutes, so the order was never put to the test.` : !r.inv ? `The agreed order held in all <b>${r.over}</b> minutes of shedding. ${TK.fmt(r.drops)} requests were dropped, none before its turn.` : `The agreed order was broken in <b>${r.inv} of ${r.over}</b> minutes of shedding. <b>${TK.fmt(r.wrong)}</b> requests were refused while less important traffic was served, and <b>${TK.esc(r.worst.name)}</b> lost most of them. ${(() => { const g = r.nodes.filter((n) => r.eps.some((e) => e.node === n) && !r.eps.some((e) => e.node === n && !e.ok)); return g.length ? `${g.slice(0, 4).join(", ")} kept the order.` : "No node that shed traffic kept the order."; })()}`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Minutes out of order", v: String(res.inv), d: `of ${res.over} with shedding`, state: res.inv ? "bad" : "good" }, { k: "Dropped before its turn", v: TK.fmt(res.wrong), d: res.drops ? `${TK.pct(res.wrong / res.drops, 0)} of ${TK.fmt(res.drops)} dropped` : "nothing dropped", state: res.wrong ? "bad" : "good" }, { k: "Most harmed class", v: res.worst ? `${res.worst.mins} min` : "none", d: res.worst ? `${res.worst.name}, importance ${res.worst.rank}` : "order kept", state: res.worst ? "warn" : "good" }, { k: "Events", v: String(res.eps.length), d: `${res.eps.filter((e) => e.ok).length} kept the order`, state: "info" }]));
      if (!res.eps.length) return;
      const c = strips(res); el.append(TK.ui.card("Who was dropped, minute by minute", c, { svg: c, png: "shed_order", src: "most important class on top; bar height is the share dropped", note: res.eps.length > 5 ? `The five events with most early drops are drawn; all ${res.eps.length} are in the table.` : "" }));
      el.append(TK.ui.card("Events", TK.ui.table(evH, evRows(res), { max: 30 })));
      el.append(TK.ui.card("By class, during shedding", TK.ui.table(["Class", "Importance", "Offered", "Dropped", "Share dropped", "Dropped too early", "Minutes harmed"], res.classes.map((c) => [c.name, c.rank, c.off, c.drop, TK.pct(c.off ? c.drop / c.off : 0, 1), Math.round(c.wrong), c.mins]))));
    },
    deliver: [
      { name: "Shed_order_report", fmt: ["pdf", "docx"], desc: "The verdict on the order, the event strips and the class table, for the vendor or the design authority.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Shed order report", subtitle: `${res.inv} of ${res.over} shedding minutes out of order`, meta: TK.reportMeta(ctx), blocks: [{ h: "Who was dropped, minute by minute" }].concat(res.eps.length ? [{ svg: strips(res), caption: "Red: dropped while a less important class was served" }] : [{ p: "No shedding above the limit was found." }], [{ h: "Events" }, { table: { headers: evH, rows: evRows(res).slice(0, 40) } }]) }, fmt) },
      { name: "Minutes_out_of_order", fmt: ["csv", "xlsx"], desc: "Every class and minute in the events: offered, served, due under the agreed order, dropped too early.", make: (res, fmt) => { const h = ["node", "minute_utc", "class", "importance", "offered", "served", "due_in_order", "dropped_too_early"], r = res.eps.flatMap((e) => e.mins.flatMap((m) => m.cs.map((x) => [e.node, TK.fmtTime(m.t, { noZone: true }), x.c.name, x.c.rank, x.off, x.srv, x.ideal, x.wrong]))); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Minutes", headers: h, rows: r }]); } },
    ],
    css: 'body[data-layout="board"] .res{row-gap:0}body[data-layout="board"] .res>.card{margin:0 0 16px}',
    tech: ["Acceptance test of an overload policy, on a lab load run or after a real event", "Evidence for a vendor when registrations are refused while meters get through", "A before and after check when priorities are changed"],
  });
})();
