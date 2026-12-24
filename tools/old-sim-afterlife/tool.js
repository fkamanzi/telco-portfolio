/* LC-02 Old SIM Afterlife */
(function () {
  const MIN = 60000, H = 3600000, pl = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b || a + "s"}`;
  const loc = (t) => TK.fmtTime(t + TK.time.defaultOffset * MIN, { noZone: true });
  const KIND = [["reg", "registered", /regist|attach|location update|tracking/i], ["smsin", "received an SMS", /sms.*(recei|deliver|\bin\b|mt)|mt.?sms/i], ["smsout", "sent an SMS", /sms/i], ["callin", "received a call", /call.*(recei|\bin\b|mt)|mt.?call/i], ["call", "made a call", /call|voice/i], ["data", "used data", /data|session|pdu|pdn|internet/i]];
  const PAT = { db: ["Still in the subscriber database", "A new registration was accepted, so the old SIM was never removed or barred in the database. Fix the order that closes the old identity."], ses: ["Data session left open", "Only data went on, with no new registration: the session was not ended when the SIM was replaced. End sessions as part of the swap."], one: ["Copy left in one node", "Calls or SMS went on at one node without a new registration: the node was not told to drop the subscriber."], many: ["Traffic at several nodes", "Calls or SMS at more than one node without a registration in the log. Check that the log holds registrations."] };
  /* sample: ten days of replacements and port-outs, two weeks of events */
  function sample() {
    const r = TK.rng(7202), T0 = Date.UTC(2026, 9, 12), ft = (t) => TK.fmtTime(t, { noZone: true, sec: true }), L = ["time,old_imsi,reason"], E = [], end = T0 + 14 * 24 * H;
    for (let i = 0; i < 300; i++) {
      const im = "00101" + String(4400000000 + i * 137), port = r() < 0.3, day = r.int(0, 9), t = T0 + day * 24 * H + r.int(7 * 60, 19 * 60) * MIN + r.int(0, 59) * 1000, mme = r.pick(["MME-1", "MME-2", "MME-2", "MME-3"]), msc = r.pick(["MSC-1", "MSC-2", "MSC-3"]);
      L.push([ft(t), im, port ? "port-out" : r() < 0.6 ? "SIM lost" : "SIM upgrade"].join(","));
      const add = (x, n, e, ok) => { if (x < end) E.push([x, im, n, e, ok === false ? "rejected" : "ok"]); };
      for (let k = r.int(1, 4); k > 0; k--) add(t - r.int(10, 1400) * MIN, r() < 0.5 ? mme : msc, r.pick(["registration", "call made", "SMS received", "data session"]));
      if (port && day === 5) { for (let q = t + r.int(20, 90) * MIN; q < end; q += r.int(120, 900) * MIN) add(q, r() < 0.5 ? mme : msc, r.pick(["registration", "registration", "call made", "SMS received", "data session"])); continue; }
      if (r() < 0.3) add(t + r.int(0, 9) * MIN, mme, "data session");
      if (mme === "MME-2" && r() < 0.33) { const life = r.int(1, 30) * H; for (let q = t + r.int(16, 50) * MIN; q < t + life; q += r.int(40, 200) * MIN) add(q, mme, "data session"); }
      if (msc === "MSC-3" && r() < 0.3) { const life = r.int(6, 80) * H; for (let q = t + r.int(20, 200) * MIN; q < t + life; q += r.int(200, 900) * MIN) add(q, msc, r() < 0.7 ? "SMS received" : "call made"); }
      if (r() < 0.55) for (let k = r.int(1, 5); k > 0; k--) add(t + r.int(16, 6000) * MIN, r() < 0.5 ? mme : msc, "registration", false);
    }
    E.sort((a, b) => a[0] - b[0]);
    return { swaps: [{ name: "replaced_and_ported.csv", data: L.join("\n") }], log: [{ name: "node_events_two_weeks.csv", data: ["time,imsi,node,event,result"].concat(E.map((x) => [ft(x[0])].concat(x.slice(1)).join(","))).join("\n") }] };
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
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!ctx.files.swaps.length || !ctx.files.log.length) ctx.fail("Two files are needed: the old SIMs and what the nodes saw.", [{ what: "Replaced or ported SIMs", how: "Time of the change and the old IMSI, one row each." }, { what: "Node events", how: "Time, IMSI, node, event and result from registration, call, SMS and session records, running on for some days after the last change." }]);
    if (!Number.isFinite(o.grace) || !Number.isFinite(o.tail)) ctx.fail("Both time settings are needed.", [{ what: "Settings", how: "Minutes allowed for the change, and hours before the end of the log that count as still alive." }]);
    const sw = await load(ctx, "swaps", { t: [/time|date/i], id: [/old.*imsi|imsi|old/i], why: [/reason|type|cause/i] }, ["t", "id"], "Name them time and old_imsi; reason is used when present.");
    const lg = await load(ctx, "log", { t: [/time|date/i], id: [/imsi|supi|subscriber/i], node: [/^node|element|server|mme|msc/i], e: [/event|service|procedure|type/i], res: [/result|status|outcome|cause/i] }, ["t", "id", "node", "e"], "Name them time, imsi, node and event; result (ok or rejected) is used when present.");
    let bad = 0, unk = 0, end = -Infinity; const by = new Map(); lg.forEach((x) => { x.t = TK.parseTime(x.t); if (!Number.isFinite(x.t)) { bad++; return; } end = Math.max(end, x.t); const k = KIND.find((q) => q[2].test(x.e)); if (!k) { unk++; return; } x.k = k[0]; x.ok = !/fail|reject|denied|error|not allowed|unknown|barred/i.test(x.res); x.id = String(x.id); if (!by.has(x.id)) by.set(x.id, []); by.get(x.id).push(x); });
    if (!by.size) ctx.fail("No event in the log could be recognised.", [{ what: "event", how: "Use words such as registration, call made, SMS received, data session." }]);
    ctx.step(0, bad || unk ? "warn" : "ok", `${TK.fmt(sw.length)} old SIMs, ${TK.fmt(lg.length)} events${bad + unk ? `, ${bad + unk} events not understood` : ""}`);
    const G = o.grace * MIN, list = [];
    sw.forEach((s) => {
      const t = TK.parseTime(s.t); if (!Number.isFinite(t) || t > end) return; const all = (by.get(String(s.id)) || []).filter((x) => x.t > t + G), ok = all.filter((x) => x.ok), last = {}; ok.forEach((x) => { last[x.k] = Math.max(last[x.k] || 0, x.t - t); last.any = Math.max(last.any || 0, x.t - t); });
      const nodes = TK.uniq(ok.map((x) => x.node)), other = ok.some((x) => x.k !== "data"), pat = !ok.length ? "" : last.reg ? "db" : !other ? "ses" : nodes.length === 1 ? "one" : "many";
      list.push({ id: TK.mask.value(String(s.id), "imsi"), row: s.row, t, why: String(s.why || "not stated"), ok, refused: all.length - ok.length, last, life: last.any || 0, nodes, pat, seen: end - t, alive: ok.length > 0 && end - (t + last.any) <= o.tail * H });
    });
    if (!list.length) ctx.fail("No change falls inside the time covered by the log.", [{ what: "Node events", how: "The log has to run on after the changes in the list." }]);
    const live = TK.sortBy(list.filter((s) => s.ok.length), (s) => s.life, true); ctx.step(1, live.length ? "bad" : "ok", `${live.length} old SIMs were served more than ${o.grace} min after the change`);
    const nodes = [], nm = new Map(), nd = (n) => { if (!nm.has(n)) { nm.set(n, { n, sims: new Set(), ev: 0, lives: [], k: {} }); nodes.push(nm.get(n)); } return nm.get(n); };
    live.forEach((s) => { const lf = {}; s.ok.forEach((x) => { const q = nd(x.node); q.sims.add(s.id); q.ev++; q.k[x.k] = (q.k[x.k] || 0) + 1; lf[x.node] = Math.max(lf[x.node] || 0, x.t - s.t); }); for (const n in lf) nd(n).lives.push(lf[n]); });
    nodes.sort((a, b) => b.sims.size - a.sims.size || b.ev - a.ev || (a.n < b.n ? -1 : 1)); ctx.step(2, "ok", nodes.length ? `${nodes[0].n} served the most: ${nodes[0].sims.size}` : "No node served an old SIM");
    const why = Array.from(TK.groupBy(list, (s) => s.why)).map(([k, l]) => ({ k, n: l.length, live: l.filter((s) => s.ok.length).length, med: TK.median(l.filter((s) => s.ok.length).map((s) => s.life)) / H })).sort((a, b) => b.live / b.n - a.live / a.n);
    const cnt = (k) => live.filter((s) => s.last[k]).length, pats = Object.keys(PAT).map((k) => ({ k, l: live.filter((s) => s.pat === k) })).filter((p) => p.l.length).sort((a, b) => b.l.length - a.l.length);
    return { span: list.reduce((a, s) => Math.max(a, s.seen), 24 * H), list, live, nodes, why, pats, end, sms: cnt("smsin"), calls: cnt("call"), data: cnt("data"), reg: cnt("reg"), med: TK.median(live.map((s) => s.life)) / H, long: live.length ? live[0].life / H : 0, alive: live.filter((s) => s.alive).length, clean: list.filter((s) => !s.ok.length && s.refused).length, opts: Object.assign({}, o) };
  }
  /* own picture: how many old SIMs still work, hour by hour after the change */
  const LN = [["any", "any service", "var(--teal)", 3.5], ["data", "data", "var(--blue)", 2], ["smsin", "receives SMS", "var(--red)", 2], ["call", "makes calls", "var(--amber)", 2]];
  const share = (res, k, t) => { const s = res.list.filter((x) => x.seen >= t); return s.length ? s.filter((x) => (x.last[k] || 0) >= t && x.last[k]).length / s.length : NaN; };
  function fade(res, mark) {
    const w = 940, h = 350, L = 52, R = 20, T = 44, B = 44, span = res.span, days = Math.ceil(span / 24 / H), N = 200, pts = (res.pts = res.pts || LN.map(([k]) => TK.range(N + 1).map((i) => share(res, k, (i / N) * span)))), nk = TK.viz.nice(0, Math.max(0.02, ...pts.flat().filter(Number.isFinite)) * 100, 4), X = (t) => L + ((w - L - R) * t) / span, Y = (p) => T + (h - T - B) * (1 - (p * 100) / nk.hi); let s = "";
    nk.ticks.forEach((t) => { s += `<line x1="${L}" x2="${w - R}" y1="${Y(t / 100)}" y2="${Y(t / 100)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t / 100) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)} %</text>`; });
    const st = Math.max(1, Math.ceil(days / 8)); for (let d = 0; d * 24 * H <= span; d += st) s += `<text x="${X(d * 24 * H)}" y="${h - 22}" text-anchor="${d ? "middle" : "start"}" class="vs">${d ? `day ${d}` : "change"}</text>`;
    LN.forEach(([k, , c, sw], i) => { const p = pts[i].map((v, j) => [X((j / N) * span), v]).filter((q) => Number.isFinite(q[1])).map((q) => `${q[0].toFixed(1)},${Y(q[1]).toFixed(1)}`); if (k === "any") s += `<path d="M${X(0)},${Y(0)}L${p.join("L")}L${p[p.length - 1].split(",")[0]},${Y(0)}Z" fill="${c}" opacity=".13"/>`; s += `<polyline points="${p.join(" ")}" fill="none" stroke="${c}" stroke-width="${sw}" stroke-linejoin="round"/>`; });
    let lx = L; LN.forEach(([, t, c]) => { s += `<rect x="${lx}" y="12" width="18" height="5" rx="2" fill="${c}"/><text x="${lx + 24}" y="19" class="vs">${t}</text>`; lx += 46 + TK.viz.tw(t, 12); });
    if (Number.isFinite(mark)) s += `<line x1="${X(mark)}" x2="${X(mark)}" y1="${T - 6}" y2="${h - B}" stroke="var(--ink)" stroke-width="1.5" stroke-dasharray="5 4"/>`;
    return TK.viz.svg(w, h, s + `<text x="${w - R}" y="${h - 4}" text-anchor="end" class="vs">share of old SIMs, among those the log follows that long</text>`);
  }
  const did = (s) => KIND.filter(([k]) => s.last[k]).map((x) => x[1]).join(", ");
  TK.tool({
    code: "LC-02", name: "Old SIM Afterlife", cat: "Lifecycle and subscriber data",
    value: "Shows how long an old SIM keeps working after it was replaced or the number was ported away: which ones still registered, called, received SMS or used data, and at which node.",
    who: "For core, provisioning and fraud teams.",
    intro: "Load the list of replaced and ported SIMs and an event log from your nodes that runs on past the changes. Every accepted event of an old identity after the grace time is counted against it.",
    inputs: [
      { id: "swaps", name: "Replaced or ported SIMs", get: "SIM administration or number portability system", fmt: "CSV or Excel: time, old_imsi, reason", accept: ".csv,.xlsx,.txt" },
      { id: "log", name: "Node events", get: "Registration, call, SMS and session records of MME, AMF, MSC, SGSN or gateway", fmt: "CSV or Excel: time, imsi, node, event, result", accept: ".csv,.xlsx,.txt" },
      { id: "grace", name: "Time allowed for the change", fmt: "Events in this time after the change are not held against anyone.", field: { value: 15, sample: true, unit: "min", min: 0 } },
      { id: "tail", name: "Still alive at the end if seen in", fmt: "Last hours of the log that count as alive now.", field: { value: 24, sample: true, unit: "h", min: 1 } },
    ],
    steps: ["Read both files", "Look for the old SIMs after the change", "Group by node and pattern"],
    miss: "Without a result column every event is taken as accepted, which can overstate the finding. Changes made after the log ends are left out.",
    limits: ["It sees only the nodes in your log. An old SIM that roams abroad appears only if roaming records are included.", "The end of life is the last accepted event, so a SIM that was simply switched off looks closed.", "The pattern points to the likely cause; the provisioning log has the proof."],
    sources: [["3GPP TS 23.012", "https://www.3gpp.org/dynareport/23012.htm", "how a location is cancelled and a subscriber is purged from a visited node"], ["3GPP TS 29.272", "https://www.3gpp.org/dynareport/29272.htm", "the cancel location request between HSS and MME"]],
    seo: "Check if replaced or ported SIMs still register, call, receive SMS or use data, for how long and at which node, from your own swap list and event log.",
    sample, run,
    facts: (r) => ({ old: r.list.length, served: r.live.length, sms: r.sms, calls: r.calls, data: r.data, registered: r.reg, median_h: r.med, longest_h: r.long, alive_end: r.alive, refused_only: r.clean, worst_node: r.nodes[0] ? r.nodes[0].n : "", node_order: r.nodes.map((n) => `${n.n}:${n.sims.size}`).join("|"), after_day1: 100 * share(r, "any", 24 * H), worst_reason: r.why[0].k }),
    verdict: (r) => (r.live.length ? `<b>${pl(r.live.length, "old SIM")}</b> of ${TK.fmt(r.list.length)} still worked after the change, half of them for longer than <b>${TK.fmtDur(r.med * H)}</b>. ${r.sms ? `${TK.fmt(r.sms)} received SMS, where one-time codes also arrive` : "None received an SMS"}; ${r.alive ? `${pl(r.alive, "was", "were")} still alive at the end of the log` : "none was alive at the end of the log"}. <b>${r.nodes[0].n}</b> served the most.` : `No old SIM was served later than ${r.opts.grace} minutes after its change, across ${pl(r.list.length, "change")}.`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Old SIMs still served", v: TK.fmt(res.live.length), d: `of ${TK.fmt(res.list.length)} changed; ${TK.fmt(res.clean)} tried and were refused`, state: res.live.length ? "bad" : "good" }, { k: "Received an SMS", v: TK.fmt(res.sms), d: "one-time codes come this way", state: res.sms ? "bad" : "good" }, { k: "Median life", v: res.live.length ? TK.fmtDur(res.med * H) : "none", d: res.live.length ? `longest ${TK.fmtDur(res.long * H)}` : "", state: "info" }, { k: "Alive at the end", v: TK.fmt(res.alive), d: `seen in the last ${TK.fmt(res.opts.tail)} h`, state: res.alive ? "bad" : "good" }]));
      const c = fade(res), card = TK.ui.card("How the old SIMs fade", c, { svg: c, png: "old_sim_fade", src: `after ${res.opts.grace} min of grace` });
      const span = res.span / H, out = TK.h("p.note"), say = (h) => { out.textContent = `${h} hours after the change: ${LN.map(([k, t]) => `${t} ${TK.pct(share(res, k, h * H), 1)}`).join(", ")}.`; card.querySelector(".vizbox").innerHTML = fade(res, h * H); }, sl = TK.h("input", { type: "range", min: 1, max: Math.floor(span), value: Math.min(24, Math.floor(span)), "aria-label": "Hours after the change", style: { width: "100%", minHeight: "44px", accentColor: "var(--accent)" }, oninput: (e) => say(Number(e.target.value)) }); card.append(sl, out); say(Number(sl.value)); el.append(card);
      if (res.pats.length) el.append(TK.ui.card("What kept them alive", TK.ui.findings(res.pats.map((p) => ({ t: `${PAT[p.k][0]}: ${pl(p.l.length, "SIM")}`, x: PAT[p.k][1], ref: `Median life ${TK.fmtDur(TK.median(p.l.map((s) => s.life)))}. Reasons for the change: ${Array.from(TK.groupBy(p.l, (s) => s.why)).map(([k, l]) => `${k} ${l.length}`).join(", ")}.`, tone: p.k === "db" ? "red" : "amber" })))));
      if (res.nodes.length) { const ks = KIND.filter(([k]) => res.nodes.some((n) => n.k[k])); el.append(TK.ui.card("Accepted events of old SIMs, by node", TK.ui.table(["Node", "Old SIMs"].concat(ks.map((k) => k[1]), ["Longest life"]), res.nodes.map((n) => [n.n, n.sims.size].concat(ks.map(([k]) => n.k[k] || 0), [TK.fmtDur(Math.max(...n.lives))]))))); }
      el.append(TK.ui.card("By reason for the change", TK.ui.table(["Reason", "Changes", "Still served", "Share", "Median life"], res.why.map((y) => [y.k, y.n, y.live, TK.pct(y.live / y.n), y.live ? TK.fmtDur(y.med * H) : "none"]))));
      if (res.live.length) el.append(TK.ui.card("Longest lives", TK.ui.table(["Old SIM", "Row", "Changed (local)", "Reason", "Lived", "What it did", "Nodes"], res.live.map((s) => [s.id, s.row, loc(s.t), s.why, TK.fmtDur(s.life).replace(" ", "\u00a0"), did(s), s.nodes.join(", ")]), { max: 15 }), { note: "Row is the line in your list of replaced SIMs, so you can find the identity behind the mask." }));
    },
    deliver: [
      { name: "Old_SIMs_to_close", fmt: ["csv", "xlsx"], desc: "Every old SIM still served, with its row in your list, how long it lived, what it did and the nodes to clear.", make: (res, fmt) => { const h = ["row_in_list", "masked_imsi", "changed_local_time", "reason", "hours_alive", "alive_at_end", "did", "nodes", "likely_cause"], r = res.live.map((s) => [s.row, s.id, loc(s.t), s.why, Math.round((s.life / H) * 10) / 10, s.alive ? "yes" : "no", did(s), s.nodes.join(" "), PAT[s.pat][0]]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Old SIMs", headers: h, rows: r }]); } },
      { name: "Old_SIM_report", fmt: ["pdf", "docx"], desc: "The fading curve, the likely causes and the node table, for the team that owns the swap process.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Old SIMs after replacement or port-out", subtitle: `${pl(res.live.length, "old SIM")} of ${TK.fmt(res.list.length)} still served`, meta: TK.reportMeta(ctx), blocks: [{ h: "How they fade" }, { svg: fade(res), caption: "Share of old SIMs that still work, by time after the change" }, { h: "Likely causes" }, { bullets: res.pats.map((p) => `${PAT[p.k][0]} (${p.l.length}): ${PAT[p.k][1]}`) }, { h: "By node" }, { table: { headers: ["Node", "Old SIMs", "Accepted events"], rows: res.nodes.map((n) => [n.n, n.sims.size, n.ev]) } }] }, fmt) },
    ],
    tech: ["Prove that the cancel message really reaches every node after a SIM swap", "Find the night on which a port-out batch failed", "Repeat after a fix and compare the two curves"],
  });
})();
