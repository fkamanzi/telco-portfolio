/* ALM-01 Storm Root Finder */
(function () {
  /* sample: 150 sites behind hubs and aggregation nodes, one evening's alarm log; made up for this page */
  function sample() {
    const r = TK.rng(9101), T0 = Date.UTC(2026, 9, 14, 17), topo = ["child,parent,resource"], log = [], sites = [], hubOf = {};
    ["AGG-1", "AGG-2", "AGG-3"].forEach((a, ai) => {
      topo.push(`${a},CORE-1,fibre ring`);
      for (let h = 1; h <= 5; h++) { const hub = `HUB-${ai + 1}${h}`; topo.push(`${hub},${a},${h % 2 ? "fibre" : "microwave"}`); const n = 8 + r.int(0, 4); for (let k = 0; k < n; k++) { const s = "S" + (101 + sites.length); sites.push(s); hubOf[s] = hub; topo.push(`${s},${hub},microwave`); } }
    });
    sites.forEach((s, i) => { if (i % 3 === 0) topo.push(`${s},FEED-${1 + (Math.floor(i / 21) % 7)},mains power`); });
    const feed = topo.filter((x) => /,FEED-7,/.test(x)).map((x) => x.split(",")[0]);
    const add = (t, o, a, s, d) => log.push([TK.fmtTime(t, { noZone: true, sec: true }) + "Z", d ? TK.fmtTime(t + d, { noZone: true, sec: true }) + "Z" : "", o, a, s]);
    const noise = ["Door open", "High temperature", "Fan failure", "Clock reference degraded", "Licence usage high"];
    for (let i = 0; i < 70; i++) add(T0 + r() * 4 * 3600000, r.pick(sites) + "/Cabinet", r.pick(noise), "minor", 600000 + r() * 3600000);
    const B = T0 + 2 * 3600000 + 13 * 60000;
    for (let h = 1; h <= 5; h++) { const hub = `HUB-2${h}`; if (h !== 4) add(B + 4000 + r() * 9000, `${hub}/Uplink port`, "Link down", "critical", 0); if (h % 2) add(B + 20000 + r() * 30000, hub, "Node unreachable", "critical", 0); }
    add(B + 47000, "AGG-2/Line card 3", "Card not responding", "major", 0);
    sites.filter((s) => hubOf[s].startsWith("HUB-2")).forEach((s) => { if (r() < 0.07) return; add(B + 15000 + r() * 160000, `${s}/Transmission`, "Backhaul lost", "major", 0); if (r() < 0.75) add(B + 40000 + r() * 170000, `${s}/Cells`, "Cell out of service", "critical", 0); if (r() < 0.3) add(B + 60000 + r() * 150000, `${s}/Clock`, "Clock reference lost", "minor", 0); });
    feed.forEach((s) => { add(B + 70000 + r() * 25000, `${s}/Power system`, "Mains failure", "major", 0); if (r() < 0.6) add(B + 100000 + r() * 60000, `${s}/Battery`, "Battery on discharge", "minor", 0); });
    add(B + 95000, "PUMP-ROOM-4", "Water level high", "warning", 0); add(B + 31000, "S104/Cabinet", "Door open", "minor", 300000);
    log.sort((a, b) => (a[0] < b[0] ? -1 : 1));
    return { alarms: [{ name: "alarm_log_evening.csv", data: TK.csv.stringify(["raised", "cleared", "object", "alarm", "severity"], log) }], topo: [{ name: "topology.csv", data: topo.join("\n") }] };
  }
  const nodeOf = (obj, known) => { let s = String(obj).trim(); while (s) { if (known.has(s)) return s; const i = Math.max(s.lastIndexOf("/"), s.lastIndexOf(","), s.lastIndexOf(":")); if (i <= 0) return null; s = s.slice(0, i).trim(); } return null; };
  async function run(ctx) {
    ctx.step(0, "run"); const need = [{ what: "Alarm log", how: "One row per alarm: raise time, object, alarm name. Severity is shown when present." }, { what: "Topology", how: "One row per dependency: child, parent, and the resource that ties them, such as fibre or mains power. A child may have several parents." }];
    if (!ctx.files.alarms.length || !ctx.files.topo.length) ctx.fail("An alarm log and a topology list are both needed.", need);
    const log = await TK.alarm.load(ctx, ctx.files.alarms), ev = log.events; if (!ev.length) ctx.fail("No alarm with a readable raise time was found.", need);
    const up = new Map(), kids = new Map(), known = new Set();
    for (const f of ctx.files.topo) {
      const t = await f.table(), c = t.idx([/^child/i, /child|dependent|lower/i]), p = t.idx([/^parent/i, /parent|depends|upper/i]), s = t.idx([/resource|via|type|link/i]); if (c < 0 || p < 0) ctx.fail(`${f.name} has no child and parent columns. It has: ${t.headers.join(", ")}.`, [need[1]]);
      t.rows.forEach((x) => { const a = String(x[c] ?? "").trim(), b = String(x[p] ?? "").trim(); if (!a || !b || a === b) return; known.add(a); known.add(b); if (!up.has(a)) up.set(a, new Map()); up.get(a).set(b, s < 0 ? "" : String(x[s] ?? "").trim()); if (!kids.has(b)) kids.set(b, new Set()); kids.get(b).add(a); });
    }
    if (!known.size) ctx.fail("The topology file holds no child and parent pair.", [need[1]]);
    const gap = ctx.opts.gap * 1000, least = Math.max(1, ctx.opts.least), hitMin = ctx.opts.hit / 100; if (!(gap > 0) || !Number.isFinite(least) || !(hitMin >= 0)) ctx.fail("The three settings need a number above zero.", [{ what: "Quiet gap", how: "Seconds without a new alarm that end a burst." }, { what: "Least alarms", how: "How many alarms a further root must explain." }, { what: "Least objects hit", how: "Share of the objects under it that must be in alarm, 0 to 100." }]);
    ctx.step(0, "ok", `${TK.fmt(ev.length)} alarms and ${TK.fmt(known.size)} objects in the topology`);
    const bursts = TK.alarm.storms(ev, gap, 1).sort((a, b) => b.events.length - a.events.length || a.first - b.first), st = bursts[0];
    ctx.step(1, "ok", `largest burst: ${st.events.length} alarms in ${TK.fmtDur(st.last - st.first)}`);
    // every ancestor of a node, itself included; a visited set keeps loops in the topology harmless
    const memo = new Map(), above = (n) => { if (memo.has(n)) return memo.get(n); const seen = new Set([n]), q = [n]; while (q.length) for (const p of (up.get(q.pop()) || new Map()).keys()) if (!seen.has(p)) { seen.add(p); q.push(p); } memo.set(n, seen); return seen; };
    const size = new Map(); known.forEach((n) => above(n).forEach((a) => size.set(a, (size.get(a) || 0) + 1)));
    const A = st.events.map((e) => ({ t: e.raise, obj: e.obj, name: e.name, sev: e.sev, node: nodeOf(e.obj, known), root: -1 }));
    const score = (list, total) => {
      const m = new Map(); list.forEach((a) => { if (!a.node) return; above(a.node).forEach((x) => { let e = m.get(x); if (!e) m.set(x, (e = { n: 0, o: new Set() })); e.n++; e.o.add(a.node); }); });
      return Array.from(m, ([node, e]) => { const share = e.n / total, hit = e.o.size / size.get(node); return { node, n: e.n, objs: e.o.size, below: size.get(node), share, hit, score: (2 * share * hit) / (share + hit) }; }).sort((x, y) => y.score - x.score || x.below - y.below || (x.node < y.node ? -1 : 1));
    };
    const all = score(A, A.length); if (!all.length) ctx.fail("No alarm of the burst sits on an object that the topology knows.", [{ what: "Matching names", how: "Use the same object names in both files. Text after a slash, such as S101/Cabinet, is allowed in the alarm log." }]);
    const roots = [all[0]]; const mark = (k) => A.forEach((a) => { if (a.root < 0 && a.node && above(a.node).has(roots[k].node)) a.root = k; }); mark(0);
    for (;;) { const rest = A.filter((a) => a.root < 0), s = score(rest, rest.length).filter((x) => x.n >= least && x.hit >= hitMin); if (!s.length || roots.length >= 100) break; roots.push(s[0]); mark(roots.length - 1); }
    roots.forEach((r, k) => { r.mine = A.filter((a) => a.root === k); r.own = r.mine.filter((a) => a.node === r.node); r.first = r.mine[0]; });
    const R = roots[0], left = A.filter((a) => a.root < 0), rel = (n) => (n === R.node ? "chosen" : above(R.node).has(n) ? "above the root" : above(n).has(R.node) ? "below the root" : "another branch");
    const hitSet = new Set(A.map((a) => a.node).filter(Boolean)), silent = Array.from(known).filter((n) => !hitSet.has(n) && above(n).has(R.node)).sort();
    const lane = (k) => { const g = new Map(); roots[k].mine.forEach((a) => { let b = a.node === roots[k].node ? a.node : null, via = "itself"; if (!b) for (const c of kids.get(roots[k].node) || []) if (above(a.node).has(c)) { b = c; via = up.get(c).get(roots[k].node); break; } if (!g.has(b)) g.set(b, { name: b, via, xs: [], o: new Set() }); g.get(b).xs.push(a); g.get(b).o.add(a.node); }); return Array.from(g.values()).sort((x, y) => (y.name === roots[k].node) - (x.name === roots[k].node) || y.xs.length - x.xs.length || (x.name < y.name ? -1 : 1)); };
    roots.forEach((r, k) => { r.lanes = lane(k); });
    ctx.step(2, "ok", `${R.node} explains ${R.n} of ${A.length} alarms; ${all.length} candidates compared`); ctx.step(3, left.length ? "warn" : "ok", left.length ? `${P(left.length, "alarm")} left over` : "nothing left over");
    return { A, st, bursts: bursts.filter((b) => b.events.length > 1).slice(0, 8), nb: bursts.length, all, roots, R, left, silent, rel, size, total: ev.length, objs: hitSet.size };
  }
  /* own picture: branches of the tree on the left, the second each alarm came in on the right */
  function picture(res, w) {
    const t0 = res.st.first, span = Math.max(1000, res.st.last - t0), L = w > 700 ? 300 : 176, X = (t) => L + 14 + ((w - L - 30) * (t - t0)) / span, COL = ["var(--teal)", "var(--amber)", "var(--blue)", "var(--green)", "var(--navy)"]; let y = 26, s = "";
    const row = (name, sub, xs, c, ind) => { s += `<text x="${ind}" y="${y + 12}" class="vl">${TK.esc(TK.viz.fit(name, 13, true, L - ind - 4))}</text><text x="${ind}" y="${y + 27}" class="vs">${TK.esc(TK.viz.fit(sub, 12, false, L - ind - 4))}</text><line x1="${L + 8}" x2="${w - 8}" y1="${y + 15}" y2="${y + 15}" stroke="var(--line)"/>`; const ev = Math.max(1, Math.ceil(xs.length / 400)); xs.filter((a, i) => i % ev === 0).forEach((a, i) => { s += `<circle cx="${X(a.t).toFixed(1)}" cy="${y + 15 + ((i % 3) - 1) * 6}" r="4" fill="${c}" opacity=".7"><title>${TK.esc(`${TK.fmtTime(a.t, { timeOnly: true, sec: true })} ${a.obj}: ${a.name}`)}</title></circle>`; }); y += 38; };
    res.roots.slice(0, 6).forEach((r, k) => {
      const c = COL[k % 5], y0 = y; s += `<rect x="0" y="${y}" width="${w}" height="26" rx="5" fill="${c}"/><text x="10" y="${y + 17}" class="vb">${TK.esc(TK.viz.fit(`${k ? "Further root" : "Root"}: ${r.node}, ${r.mine.length} alarms`, 12, true, w - 20))}</text>`; y += 34;
      r.lanes.slice(0, 9).forEach((l) => row(l.name === r.node ? `${l.name} itself` : l.name, l.name === r.node ? `${l.xs.length} alarm${l.xs.length > 1 ? "s" : ""} of its own` : res.size.get(l.name) === 1 ? `tied by ${l.via || "a link"}` : `${l.o.size} of ${res.size.get(l.name)} objects, ${l.via || "link"}`, l.xs, c, 16));
      if (r.lanes.length > 9) row(`${r.lanes.length - 9} more branches`, "together", r.lanes.slice(9).flatMap((l) => l.xs), c, 16);
      s += `<line x1="5" x2="5" y1="${y0 + 28}" y2="${y - 12}" stroke="${c}" stroke-width="2.5"/>`; y += 4;
    });
    if (res.roots.length > 6) { s += `<text x="0" y="${y + 12}" class="vs">${res.roots.length - 6} more small roots are in the export.</text>`; y += 24; }
    if (res.left.length) { s += `<rect x="0" y="${y}" width="${w}" height="26" rx="5" fill="var(--muted)"/><text x="10" y="${y + 17}" class="vb">Explained by no root</text>`; y += 34; row(`${res.left.length} alarm${res.left.length > 1 ? "s" : ""}`, "look at these apart", res.left, "var(--red)", 16); }
    const f = res.R.first; s += `<line x1="${X(f.t)}" x2="${X(f.t)}" y1="20" y2="${y}" stroke="var(--red)" stroke-dasharray="4 4"/><text x="${TK.clamp(X(f.t), L, w - 170)}" y="13" class="vs" fill="var(--red)">first alarm under the root</text>`;
    const nT = w > 700 ? 6 : 3; for (let i = 0; i <= nT; i++) { const t = t0 + (span * i) / nT; s += `<text x="${X(t)}" y="${y + 14}" text-anchor="${i === nT ? "end" : i ? "middle" : "start"}" class="vs">${TK.fmtTime(t, { timeOnly: true, sec: true })}</text>`; }
    return TK.viz.svg(w, y + 22, s);
  }
  const W = () => (typeof innerWidth !== "undefined" && innerWidth < 640 ? 600 : 940), P = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b || a + "s"}`;
  const early = (r) => { const d = r.own.length ? r.own[0].t - r.first.t : NaN; return !r.own.length ? `${r.node} sent no alarm of its own. Its silence fits a node that lost power or its management path, so check it by hand.` : d === 0 ? `${r.node} raised the first alarm of its group.` : `${r.node} spoke ${TK.fmtDur(d)} after the first alarm below it. The children noticed before the parent did.`; };
  TK.tool({
    code: "ALM-01", name: "Storm Root Finder", cat: "Alarms and faults",
    value: "Takes a burst of alarms and your topology, and names the one object above most of them, with the share it explains and the alarms it leaves over.",
    who: "For NOC shift leads and transport, power and core engineers.",
    intro: "Load the alarm log and a list of what depends on what. The largest burst is picked out, every object above an alarm is tried as the cause, and what the winner cannot explain is tried again.",
    inputs: [
      { id: "alarms", name: "Alarm log", get: "alarm export of the management system, a few hours around the event", fmt: "CSV or Excel: raise time, object, alarm name; severity and clear time if you have them", accept: ".csv,.xlsx,.txt" },
      { id: "topo", name: "Topology", get: "transport, power and core inventory", fmt: "CSV or Excel: child, parent, resource (fibre, microwave, mains power). One row per dependency", accept: ".csv,.xlsx,.txt" },
      { id: "gap", name: "Quiet gap that ends a burst", get: "your NOC", fmt: "Alarms closer together than this belong to one burst.", field: { value: 60, sample: true, unit: "seconds", min: 1, step: 1 } },
      { id: "least", name: "Least alarms for a further root", get: "your NOC", fmt: "A second cause must explain at least this many of the alarms left over.", field: { value: 4, sample: true, unit: "alarms", min: 1, step: 1 } },
      { id: "hit", name: "Least objects hit under it", get: "your NOC", fmt: "A second cause must also have this share of its objects in alarm. It stops the top of the network from collecting unrelated alarms.", field: { value: 30, sample: true, unit: "%", min: 0, max: 100, step: 1 } },
    ],
    steps: ["Read both files", "Pick the largest burst", "Try every object above", "Try again on the rest"],
    miss: "Alarms on objects that the topology does not know are listed as unexplained. Without a usable child and parent list the run stops.",
    limits: ["It reasons from topology and time only. It points at the object to check first and does not prove the cause.", "A wrong or old topology gives a wrong root. The list of quiet objects under the root is there to catch that.", "Only the largest burst is worked through. Cut the log to study another one."],
    sources: [["ITU-T X.733", "https://www.itu.int/rec/T-REC-X.733", "the alarm record: object, event time, severity and correlated notifications"], "The score is the balance (harmonic mean) of two shares: alarms of the burst that sit under the object, and objects under it that raised an alarm. It keeps the top of the network from winning only because everything is below it."],
    sample, run,
    facts: (r) => ({ burst_alarms: r.A.length, root: r.R.node, explained: r.R.n, share_pct: r.R.share * 100, hit_pct: r.R.hit * 100, further_roots: r.roots.slice(1).map((x) => x.node).join(" "), unexplained: r.left.length, silent: r.silent.join(" "), second_choice: r.all[1] ? r.all[1].node : "" }),
    verdict: (r) => `Check <b>${r.R.node}</b> first. It sits above ${r.R.n} of the ${P(r.A.length, "alarm")} in the burst (<b>${TK.pct(r.R.share, 0)}</b>), and ${r.R.objs} of the ${P(r.R.below, "object")} at or below it raised one. ${r.roots.length > 1 ? `${r.roots.length === 2 ? "A separate cause" : "Separate causes"} at <b>${r.roots.slice(1, 4).map((x) => x.node).join(", ")}${r.roots.length > 4 ? " and others" : ""}</b> explain${r.roots.length === 2 ? "s" : ""} ${TK.sum(r.roots.slice(1).map((x) => x.mine.length))} more. ` : ""}${r.left.length ? `${P(r.left.length, "alarm")} fit${r.left.length === 1 ? "s" : ""} no root.` : "Nothing is left unexplained."}`,
    render(res, el) {
      const R = res.R; el.append(TK.ui.tiles([{ k: "Most likely root", v: R.node, d: `${TK.pct(R.share, 0)} of the burst`, state: "bad" }, { k: "Alarms in the burst", v: TK.fmt(res.A.length), d: `in ${TK.fmtDur(res.st.last - res.st.first)}, on ${res.objs} objects`, state: "info" }, { k: "Further roots", v: String(res.roots.length - 1), d: res.roots.slice(1, 4).map((r) => r.node).join(", ") || "one cause is enough", state: res.roots.length > 1 ? "warn" : "good" }, { k: "Left unexplained", v: String(res.left.length), d: TK.pct(res.left.length / res.A.length, 0) + " of the burst", state: res.left.length ? "warn" : "good" }]));
      const p = picture(res, W()); el.append(TK.ui.card("Who alarmed, under which root, and when", p, { svg: p, png: "storm_root", src: "one dot per alarm, UTC" }));
      el.append(TK.ui.card("Evidence", TK.ui.findings(res.roots.slice(0, 6).map((r, k) => ({ t: `${r.node}: first alarm at ${TK.fmtTime(r.first.t, { timeOnly: true, sec: true })} UTC from ${r.first.obj} (${r.first.name})`, x: early(r), tone: k ? "amber" : "red" })).concat(res.silent.length ? [{ t: `${P(res.silent.length, "object")} under ${R.node} stayed quiet: ${res.silent.slice(0, 12).join(", ")}${res.silent.length > 12 ? " and more" : ""}`, x: "Either they have a second path, or the topology is out of date, or their alarms never arrived.", tone: "navy" }] : []))));
      const rows = res.all.slice(0, 12).map((x) => [x.node, TK.ui.pill(res.rel(x.node), x.node === R.node ? "red" : "gray"), x.n, TK.pct(x.share, 1), `${x.objs} of ${x.below}`, TK.pct(x.score, 0)]);
      el.append(TK.ui.card("Other objects that could be the root", TK.ui.table(["Object", "Place", "Alarms it explains", "Share of burst", "Objects hit", "Score"], rows, { max: 12 }), { note: "Each row is judged alone against the whole burst, so rows overlap." }));
      if (res.left.length) el.append(TK.ui.card("Alarms no root explains", TK.ui.table(["Raised (UTC)", "Object", "Alarm", "Severity", "Why"], res.left.map((a) => [TK.fmtTime(a.t, { noZone: true, sec: true }), a.obj, a.name, a.sev, a.node ? "no root with enough alarms above it" : "object not in the topology"]), { max: 25 })));
    },
    deliver: [
      { name: "Storm_root_report", fmt: ["pdf", "docx"], desc: "The root, its evidence, the dot picture and the other candidates, for the incident record.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Storm root report", subtitle: `${res.R.node} explains ${TK.pct(res.R.share, 0)} of ${res.A.length} alarms`, meta: TK.reportMeta(ctx, [["Burst", `${TK.fmtTime(res.st.first, { sec: true })} to ${TK.fmtTime(res.st.last, { sec: true })}`]]), blocks: [{ h: "Who alarmed, and when" }, { svg: picture(res, 940), caption: "One dot per alarm" }, { h: "Evidence" }, { bullets: res.roots.slice(0, 12).map((r) => `${r.node}: first alarm ${TK.fmtTime(r.first.t, { sec: true })}, ${r.first.obj}, ${r.first.name}. ${early(r)}`) }, { h: "Candidates" }, { table: { headers: ["Object", "Place", "Alarms", "Share", "Objects hit"], rows: res.all.slice(0, 12).map((x) => [x.node, res.rel(x.node), x.n, TK.pct(x.share, 1), `${x.objs} of ${x.below}`]) } }] }, fmt) },
      { name: "Burst_by_root", fmt: ["xlsx", "csv"], desc: "Every alarm of the burst with the root it was put under, to filter or attach to a ticket.", make: (res, fmt) => { const h = ["raised_utc", "object", "alarm", "severity", "topology_object", "root"], r = res.A.map((a) => [TK.fmtTime(a.t, { noZone: true, sec: true }), a.obj, a.name, a.sev, a.node || "", a.root < 0 ? "unexplained" : res.roots[a.root].node]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Alarms", headers: h, rows: r }, { name: "Candidates", headers: ["object", "alarms", "share", "objects_hit", "objects_below", "score"], rows: res.all.slice(0, 200).map((x) => [x.node, x.n, x.share, x.objs, x.below, x.score]) }]); } },
    ],
    money: { terms: [{ id: "n", label: "Objects alarmed", auto: (r) => r.objs }, { id: "m", label: "Minutes spent per object today", ph: "e.g. 4" }, { id: "k", label: "Storms in a year", ph: "e.g. 60" }, { id: "p", label: "Cost of one engineer hour", unit: "RWF", ph: "e.g. 9000" }], ops: ["×", "×", "×"], expr: "n*m*k*p/60", result: "Triage time in a year", unit: "RWF" },
    tech: ["During a storm: send the first team to one place instead of twenty", "After an event: show which alarms came from the main fault and which had their own cause", "Topology check: quiet children under a dead parent are often records that nobody updated"],
    seo: "Load an alarm burst and a topology list to find the common parent behind most alarms, further roots and the alarms nothing explains.",
  });
})();
