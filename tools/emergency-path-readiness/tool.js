/* CMP-02 Emergency Path Readiness */
(function () {
  const DAY = 86400000, S = (v) => String(v === null || v === undefined ? "" : v).trim(), low = (v) => S(v).toLowerCase();
  const day = (v) => { const t = typeof v === "number" ? Math.round((v - 25569) * DAY) : TK.parseTime(v, { offset: 0 }); return Number.isFinite(t) ? Math.floor(t / DAY) * DAY : NaN; };
  const D = (t) => (Number.isFinite(t) ? TK.fmtTime(t, { dateOnly: true }) : "never");
  const COND = [["sim", "with SIM"], ["nosim", "without SIM"], ["other", "on another network"]], CN = Object.fromEntries(COND);
  const LEG = [["conn", "call answered", "The call was not answered by any centre"], ["ap", "right centre", "The call reached the wrong answer point"], ["loc", "location arrived", "No usable location reached the centre"], ["fast", "in time", "Setup took longer than your limit"]];
  const ST = { ready: ["Ready", "var(--green)", "green"], fail: ["Failing", "var(--red)", "red"], thin: ["Too few tests", "var(--amber)", "amber"], none: ["Not tested", "var(--muted)", "gray"], out: ["Not offered", "var(--line)", "navy"] };

  /* sample: a drive and lab campaign, four technologies, four zones; numbers, sites and centres are invented */
  function sample() {
    const r = TK.rng(5202), rows = ["test_id,date,technology,zone,site,sim,network,answered,setup_s,location,location_error_m,answer_point,expected_answer_point"], T0 = Date.UTC(2026, 9, 5);
    const Z = { "City centre": ["Centre A", 25], Suburb: ["Centre A", 60], Rural: ["Centre B", 420], "Border area": ["Centre C", 700] }; let n = 0;
    const scope = ["technology,zone,condition,needed"];
    ["2G CS", "3G CS", "VoLTE", "VoNR"].forEach((t, ti) => Object.keys(Z).forEach((z, zi) => COND.forEach(([k, cn]) => {
      const off = t === "VoNR" && zi > 1; scope.push([t, z, cn, off ? "no" : "yes"].join(",")); if (off) return;
      let k0 = 9 + Math.floor(r() * 5); if (t === "VoNR" && k !== "sim") k0 = zi ? 0 : 2; if (t === "3G CS" && z === "Border area" && k === "nosim") k0 = 0;
      for (let i = 0; i < k0; i++) {
        const old = t === "2G CS" && z === "Rural" && k === "other"; const d = T0 + Math.floor((old ? -170 : 0) * DAY + r() * 50 * DAY);
        let ok = r() > 0.012, ap = Z[z][0], su = (ti < 2 ? 5.2 : 2.6) + r() * 2.2 + (zi > 1 ? 1.1 : 0), loc = r() > 0.015, err = Z[z][1] * (0.25 + r() * 0.6);
        if (t === "VoLTE" && k === "nosim" && z !== "City centre") ok = r() > 0.75;                       // calls without a SIM refused on VoLTE outside the city
        if (t === "VoLTE" && z === "Border area" && r() < 0.8) ap = "Centre A";                            // default routing sends border calls to the city
        if (t === "3G CS" && z === "Rural") loc = r() > 0.55; if (t === "2G CS" && z === "Border area" && k === "other") su += 6;
        n++; rows.push([`T${String(n).padStart(4, "0")}`, D(d), t, z, `S${101 + zi * 20 + Math.floor(r() * 12)}`, k === "nosim" ? "no" : "yes", k === "other" ? "other" : "home", ok ? "yes" : "no", ok ? su.toFixed(1) : "", ok && loc ? "yes" : "no", ok && loc ? Math.round(err) : "", ok ? ap : "", Z[z][0]].join(","));
      }
    })));
    return { tests: [{ name: "emergency_test_calls.csv", data: rows.join("\n") }], scope: [{ name: "where_it_must_work.csv", data: scope.join("\n") }] };
  }
  const yes = (v) => /^(y|yes|true|1|ok|pass|passed|connected|answered|delivered)$/i.test(S(v));
  const condOf = (v) => (/other|another|limited|locked|foreign/i.test(v) ? "other" : /without|no[ _-]?sim|^no$/i.test(v) ? "nosim" : "sim");
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, asof = day(o.asof);
    if (!ctx.files.tests.length) ctx.fail("A list of test calls is needed.", [{ what: "Test calls", how: "One row per call: date, technology, zone, SIM yes or no, home or other network, answered, setup seconds, location delivered, answer point reached and expected." }]);
    if (!Number.isFinite(asof)) ctx.fail("The date of the check is not a date.", [{ what: "Date of the check", how: "Write it as 2026-12-01." }]);
    for (const [k, t] of [["setup", "Longest setup time"], ["min", "Fewest calls per box"], ["share", "Share that must succeed"], ["old", "Oldest test that counts"]]) if (!Number.isFinite(o[k])) ctx.fail(`${t} is empty.`, [{ what: t, how: "Put in the figure your rule or regulator asks for." }]);
    const all = []; let bad = 0; const HOW = { tech: ["technology", "2G CS, 3G CS, VoLTE, VoNR, WLAN and so on"], zone: ["zone", "city, rural, border or your own zone names"], sim: ["sim", "yes or no"], net: ["network", "home, or other when the phone was held on a network that is not its own"], ans: ["answered", "yes or no"], loc: ["location", "yes when the centre received it"], ap: ["answer_point", "the centre that picked up"], want: ["expected_answer_point", "the centre that should have"], at: ["date", "day of the call"], su: ["setup_s", "seconds from dialling to answer"] };
    for (const f of ctx.files.tests) {
      const t = await f.table(), ix = { id: t.idx([/test.*id|^id$|call.*id/i]), at: t.idx([/date|time|day/i]), tech: t.idx([/tech|rat|access/i]), zone: t.idx([/zone|area|district|region/i]), site: t.idx([/site/i]), sim: t.idx([/sim/i]), net: t.idx([/^network|camped|plmn/i]), ans: t.idx([/^answered|connect|^result/i]), su: t.idx([/setup|seconds/i]), loc: t.idx([/^location$|location.*(deliver|receiv|arriv)/i]), err: t.idx([/error|accuracy/i]), want: t.idx([/expect|should|planned/i]) }; ix.ap = t.idx([/answer.*point|psap|centre|center/i], { not: [ix.want] });
      const miss = Object.keys(HOW).filter((k) => ix[k] < 0); if (miss.length) ctx.fail(`${f.name} has no column for ${miss.map((k) => HOW[k][0]).join(", ")}.`, miss.map((k) => ({ what: `Column ${HOW[k][0]}`, how: HOW[k][1] })));
      t.rows.forEach((x) => { const at = day(x[ix.at]), tech = S(x[ix.tech]), zone = S(x[ix.zone]); if (!tech || !zone || !Number.isFinite(at)) { bad++; return; }
        const c = low(x[ix.net]) !== "home" && low(x[ix.net]) !== "" ? "other" : yes(x[ix.sim]) ? "sim" : "nosim", err = ix.err < 0 ? NaN : TK.num(x[ix.err]), conn = yes(x[ix.ans]), su = TK.num(x[ix.su]);
        const q = { id: ix.id < 0 ? "" : S(x[ix.id]), at, tech, zone, site: ix.site < 0 ? "" : S(x[ix.site]), c, su, err, got: S(x[ix.ap]), want: S(x[ix.want]), age: Math.round((asof - at) / DAY) }; q.conn = conn; q.ap = conn && low(q.got) === low(q.want); q.loc = conn && yes(x[ix.loc]) && !(Number.isFinite(o.err) && Number.isFinite(err) && err > o.err); q.fast = conn && Number.isFinite(su) && su <= o.setup; q.pass = q.conn && q.ap && q.loc && q.fast; q.first = q.pass ? "" : LEG.find((l) => !q[l[0]])[0]; q.live = q.age <= o.old && q.age >= 0; all.push(q); });
    }
    if (!all.length) ctx.fail("No usable test call was found.", [{ what: "Rows", how: "Each call needs a date, a technology and a zone." }]);
    ctx.step(0, bad ? "warn" : "ok", `${all.length} test calls read${bad ? `, ${bad} without date, technology or zone left out` : ""}`);
    ctx.step(1, "run"); const scope = new Map(); let asked = 0;
    for (const f of ctx.files.scope) { const t = await f.table(), ix = { t: t.idx([/tech|rat/i]), z: t.idx([/zone|area|district|region/i]), c: t.idx([/cond|sim|case/i]), n: t.idx([/need|requir|offer|must/i]) }; if (ix.t < 0 || ix.z < 0 || ix.c < 0 || ix.n < 0) ctx.fail(`${f.name} needs technology, zone, condition and needed columns.`, [{ what: "Where it must work", how: "One row per technology, zone and condition (with SIM, without SIM, on another network), needed yes or no." }]); t.rows.forEach((x) => { if (!S(x[ix.t])) return; asked++; scope.set([S(x[ix.t]), S(x[ix.z]), condOf(S(x[ix.c]))].join("|"), yes(x[ix.n])); }); }
    const sk = [...scope.keys()].map((k) => k.split("|")), techs = TK.uniq(sk.map((k) => k[0]).concat(all.map((x) => x.tech))), zones = TK.uniq(sk.map((k) => k[1]).concat(all.map((x) => x.zone))), by = TK.groupBy(all, (x) => [x.tech, x.zone, x.c].join("|")), cells = [];
    techs.forEach((t) => COND.forEach(([c]) => zones.forEach((z) => {
      const k = [t, z, c].join("|"), xs = by.get(k) || [], live = xs.filter((x) => x.live), n = live.length, pass = live.filter((x) => x.pass).length, needed = scope.size ? scope.get(k) === true : true, cell = { t, z, c, n, old: xs.length - n, pass, share: n ? pass / n : NaN, last: xs.length ? Math.max(...xs.map((x) => x.at)) : NaN, xs: live, leg: {} };
      LEG.forEach(([l]) => { cell.leg[l] = n ? live.filter((x) => x[l]).length / n : NaN; }); cell.st = !needed ? "out" : !n ? "none" : pass / n * 100 < o.share && (n >= o.min || pass < n) ? "fail" : n < o.min ? "thin" : "ready";
      cell.why = cell.st === "fail" ? LEG.map(([l]) => [l, live.filter((x) => x.first === l).length]).sort((a, b) => b[1] - a[1])[0][0] : ""; cells.push(cell);
    })));
    const need = cells.filter((c) => c.st !== "out"), cnt = (s) => need.filter((c) => c.st === s).length, live = all.filter((x) => x.live), first = {}; LEG.forEach(([l]) => { first[l] = live.filter((x) => x.first === l).length; });
    ctx.step(1, cnt("fail") ? "bad" : "ok", `${need.length} boxes must work: ${cnt("ready")} ready, ${cnt("fail")} failing, ${cnt("thin")} with too few tests, ${cnt("none")} not tested`);
    const rank = { fail: 0, none: 1, thin: 2 }, gaps = need.filter((c) => c.st !== "ready").sort((a, b) => rank[a.st] - rank[b.st] || (a.st === "fail" ? a.share - b.share || b.n - a.n : 0)), wrong = [...TK.groupBy(live.filter((x) => x.conn && !x.ap), (x) => `${x.zone}|${x.want}|${x.got || "not stated"}`)].map(([k, xs]) => k.split("|").concat(xs.length)).sort((a, b) => b[3] - a[3]);
    const tech = techs.map((t) => { const q = need.filter((c) => c.t === t); return { t, need: q.length, ready: q.filter((c) => c.st === "ready").length }; }).filter((x) => x.need).sort((a, b) => a.ready / a.need - b.ready / b.need); ctx.step(2, gaps.length ? "warn" : "ok", `${gaps.length} gaps ranked; ${live.length - live.filter((x) => x.pass).length} of ${live.length} calls in date failed at least one leg`);
    return { all, live, techs, zones, cells, need, gaps, first, wrong, tech, ready: cnt("ready"), failing: cnt("fail"), thin: cnt("thin"), none: cnt("none"), scoped: scope.size > 0, o: Object.assign({}, o), asof };
  }
  /* own picture: one box per technology, condition and zone, with the four legs of the call as four posts */
  function paths(res) {
    const w = 960, L = 196, cw = (w - L) / res.zones.length, rh = 44; let s = "", y = 30; res.zones.forEach((z, i) => { s += `<text x="${L + i * cw + cw / 2}" y="18" text-anchor="middle" class="vl">${TK.esc(TK.viz.fit(z, 13, true, cw - 8))}</text>`; });
    res.techs.forEach((t) => {
      s += `<text x="0" y="${y + 27}" class="vt">${TK.esc(TK.viz.fit(t, 15, true, 74))}</text><line x1="0" x2="${w}" y1="${y - 2}" y2="${y - 2}" stroke="var(--line)"/>`;
      COND.forEach(([c, cn]) => { s += `<text x="78" y="${y + 26}" class="vs">${cn}</text>`;
        res.zones.forEach((z, i) => { const k = res.cells.find((q) => q.t === t && q.z === z && q.c === c), X = L + i * cw + 5, W = cw - 10, col = ST[k.st][1];
          if (k.st === "out") { s += `<text x="${X + W / 2}" y="${y + 26}" text-anchor="middle" class="vs">not offered</text>`; return; }
          s += `<g><title>${TK.esc(`${t}, ${z}, ${cn}: ${ST[k.st][0].toLowerCase()}. ${k.n} calls in date, ${k.pass} good on all four legs${k.n ? `; ${LEG.map(([l, n]) => `${n} ${TK.pct(k.leg[l], 0)}`).join(", ")}` : ""}`)}</title><rect x="${X}" y="${y + 3}" width="${W}" height="${rh - 6}" rx="6" fill="color-mix(in srgb, ${col} 12%, var(--surface))" stroke="${col}" stroke-width="${k.st === "ready" ? 1 : 1.8}"${k.st === "none" ? ' stroke-dasharray="4 3"' : ""}/>`;
          if (k.n) LEG.forEach(([l], j) => { const h = 26 * k.leg[l], x = X + 9 + j * 13; s += `<rect x="${x}" y="${y + 9}" width="9" height="26" rx="2" fill="var(--soft)"/><rect x="${x}" y="${(y + 35 - h).toFixed(1)}" width="9" height="${h.toFixed(1)}" rx="2" fill="${k.leg[l] * 100 >= res.o.share ? "var(--green)" : "var(--red)"}"/>`; });
          s += k.n ? `<text x="${X + W - 8}" y="${y + 21}" text-anchor="end" class="vv">${TK.pct(k.share, 0)}</text><text x="${X + W - 8}" y="${y + 35}" text-anchor="end" class="vs">${k.n} call${k.n === 1 ? "" : "s"}</text>` : `<text x="${X + W / 2}" y="${y + 26}" text-anchor="middle" class="vs">${k.old ? "only old tests" : "not tested"}</text>`; s += "</g>"; });
        y += rh; }); y += 8; });
    s += `<text x="0" y="${y + 14}" class="vs">Four posts in each box, from the left: ${LEG.map((l) => l[1]).join(", ")}. A full post means every call. The figure is the share good on all four.</text>`; let lx = 0; y += 26;
    Object.entries(ST).forEach(([k, [t, c]]) => { if (k === "out") return; s += `<rect x="${lx}" y="${y}" width="13" height="13" rx="3" fill="color-mix(in srgb, ${c} 12%, var(--surface))" stroke="${c}" stroke-width="1.8"/><text x="${lx + 19}" y="${y + 11}" class="vs">${t.toLowerCase()}</text>`; lx += TK.viz.tw(t, 12) + 44; }); return TK.viz.svg(w, y + 18, s);
  }
  const why = (g) => (g.st === "fail" ? LEG.find((l) => l[0] === g.why)[2] : g.st === "none" ? (g.old ? `Tested ${g.old} time${g.old === 1 ? "" : "s"}, last on ${D(g.last)}, too long ago to count` : "No call was made here") : `Only ${g.n} call${g.n === 1 ? "" : "s"} in date`);
  const todo = (g, o) => (g.st !== "fail" ? `Make ${Math.max(1, o.min - g.n)} more test call${o.min - g.n > 1 ? "s" : ""}` : { conn: "Follow one refused call from the radio to the answer point", ap: "Compare the routing table for this zone with the list of centres", loc: "Check where the location is lost: phone, network or link to the centre", fast: "Time each step of the setup and look for a retry or a fallback" }[g.why]);
  const gh = ["technology", "zone", "condition", "state", "calls_in_date", "good_calls", "main_reason", "last_test", "next_step"], grow = (r) => (g) => [g.t, g.z, CN[g.c], ST[g.st][0], g.n, g.pass, g.st === "ready" || g.st === "out" ? "" : why(g), Number.isFinite(g.last) ? D(g.last) : "", g.st === "ready" || g.st === "out" ? "" : todo(g, r.o)];
  TK.tool({
    code: "CMP-02", name: "Emergency Path Readiness", cat: "Compliance and regulation", useTz: false, css: "@media(max-width:700px){.vizbox svg{min-width:880px}}",
    value: "Turns emergency test calls into a readiness matrix by technology, zone and SIM condition, and names each place where a caller would not reach the right centre with a location, in time.",
    who: "For regulatory affairs, voice core and radio teams, and the people who answer to the emergency centres.",
    intro: "Load the log of your emergency test calls, made with the agreement of the answer points. A second list says where emergency calling has to work, so that untested places show up too.",
    inputs: [
      { id: "tests", name: "Test calls", get: "your drive test, field or lab campaign, one row per call", fmt: "date, technology, zone, site, sim (yes or no), network (home or other), answered, setup_s, location (yes or no), location_error_m, answer_point, expected_answer_point", accept: ".csv,.xlsx,.txt" },
      { id: "scope", name: "Where it must work", get: "your licence terms and service plan", fmt: "technology, zone, condition (with SIM, without SIM, on another network), needed yes or no. Without it, every combination of the technologies and zones tested is expected.", accept: ".csv,.xlsx", optional: true },
      { id: "setup", name: "Longest setup time", get: "you", fmt: "From dialling to answer.", field: { value: 10, sample: true, unit: "s", min: 0, step: "any" } },
      { id: "err", name: "Largest location error", get: "you", fmt: "Leave it empty to accept any location that arrives.", field: { value: 1000, sample: true, unit: "m", min: 0, step: "any" } },
      { id: "share", name: "Share that must succeed", get: "you", fmt: "Calls good on all four legs.", field: { value: 90, sample: true, unit: "%", min: 0, max: 100, step: "any" } },
      { id: "min", name: "Fewest calls per box", get: "you", fmt: "Below this number nothing is called ready.", field: { value: 5, sample: true, min: 1, step: 1 } },
      { id: "old", name: "Oldest test that counts", get: "you", fmt: "Older calls are kept out of the shares.", field: { value: 120, sample: true, unit: "days", min: 1, step: 1 } },
      { id: "asof", name: "Date of the check", get: "you", fmt: "Test ages are counted back from this day.", field: { value: "2026-12-01", type: "text", sample: true, placeholder: "2026-12-01" } },
    ],
    steps: ["Read the test calls", "Judge each box of the matrix", "Rank the gaps"],
    miss: "A place without a call in date is shown as not tested, never as ready. A setup time that is missing counts as a failed leg, because nobody can show it was in time.",
    limits: ["It judges the calls in the log. It places no call and listens to none.", "Whether a call without a SIM has to be accepted, how exact a location must be and how fast a call must be answered are national rules: put yours in the settings.", "A handful of calls shows a fault well and proves reliability poorly. Raise the number of calls per box before you sign a statement."],
    sources: [["3GPP TS 22.101", "https://www.3gpp.org/dynareport/22101.htm", "emergency calls are to be supported by the phone without a SIM present and under service restrictions"], ["3GPP TS 23.167", "https://www.3gpp.org/dynareport/23167.htm", "emergency sessions over IMS: routing to the answer point, location of the caller, and calls without sufficient credentials where local regulation asks for them"]],
    sample, run,
    facts: (r) => ({ calls: r.all.length, in_date: r.live.length, needed: r.need.length, ready: r.ready, failing: r.failing, too_few: r.thin, not_tested: r.none, wrong_centre: r.live.filter((x) => x.conn && !x.ap).length, not_answered: r.first.conn, weakest_technology: r.tech[0].t, first_gap: r.gaps.length ? `${r.gaps[0].t}/${r.gaps[0].z}/${CN[r.gaps[0].c]}` : "none", worst_misroute: r.wrong.length ? r.wrong[0].slice(0, 3).join(">") : "none" }),
    verdict: (r) => { const g = r.gaps[0]; return `<b>${r.ready} of ${r.need.length}</b> combinations of technology, zone and SIM condition are proven ready. ${g ? `${r.failing} fail, ${r.none} have no test in date and ${r.thin} have too few. The first to repair is <b>${g.t}, ${g.z}, ${CN[g.c]}</b>${g.n ? `, where ${g.pass} of ${g.n} calls were good on all four legs` : ""}.` : "Every place where emergency calling must work has enough good calls behind it."}`; },
    render(res, el) {
      const bad = res.live.filter((x) => !x.pass).length, wc = res.live.filter((x) => x.conn && !x.ap).length;
      el.append(TK.ui.tiles([{ k: "Proven ready", v: `${res.ready} of ${res.need.length}`, d: TK.pct(res.ready / res.need.length, 0) + " of what must work", state: res.ready === res.need.length ? "good" : "warn" }, { k: "Failing", v: String(res.failing), d: `below ${res.o.share} % good calls`, state: res.failing ? "bad" : "good" }, { k: "Not tested in date", v: String(res.none), d: `plus ${res.thin} with too few calls`, state: res.none ? "warn" : "good" }, { k: "Sent to the wrong centre", v: String(wc), d: `of ${res.live.filter((x) => x.conn).length} answered calls`, state: wc ? "bad" : "good" }, { k: "Not answered", v: String(res.first.conn), d: `of ${res.live.length} calls in date`, state: res.first.conn ? "bad" : "good" }]));
      const v = paths(res); el.append(TK.ui.card("The path of a call, place by place", v, { svg: v, png: "emergency_readiness", src: res.scoped ? "places from your list of where it must work" : "every combination of the technologies and zones tested" }));
      el.append(TK.ui.card("Gaps, most urgent first", res.gaps.length ? TK.ui.table(["Technology", "Zone", "Condition", "State", "Good calls", "What is wrong", "Next step"], res.gaps.map((g) => [g.t, g.z, CN[g.c], TK.ui.pill(ST[g.st][0], ST[g.st][2]), `${g.pass} of ${g.n}`, why(g), todo(g, res.o)]), { max: 30 }) : TK.h("p", "No gap was found.")));
      const legs = TK.viz.split(LEG.map((l, i) => ({ label: { conn: "not answered", ap: "wrong centre", loc: "no usable location", fast: "too slow" }[l[0]], value: res.first[l[0]], color: ["var(--red)", "var(--purple)", "var(--amber)", "var(--blue)"][i] })).filter((x) => x.value), { w: 900 });
      if (bad) el.append(TK.ui.card(`Where ${bad} failed call${bad === 1 ? "" : "s"} broke first`, legs, { svg: legs, png: "first_broken_leg", src: "each failed call is counted once, at its first broken leg" }));
      if (res.wrong.length) el.append(TK.ui.card("Calls that reached another centre", TK.ui.table(["Zone", "Should reach", "Reached", "Calls"], res.wrong)));
      el.append(TK.ui.card("Failed calls", TK.ui.table(["Test", "Date", "Technology", "Zone", "Site", "Condition", "Broke at", "Setup (s)"], res.live.filter((x) => !x.pass).map((x) => [x.id, D(x.at), x.tech, x.zone, x.site, CN[x.c], { conn: "not answered", ap: "wrong centre", loc: "location", fast: "setup time" }[x.first], Number.isFinite(x.su) ? x.su : "none"]), { max: 15, dec: 1 })));
    },
    deliver: [
      { name: "Emergency_readiness_statement", fmt: ["pdf", "docx"], desc: "The matrix, the limits used, every gap with its next step and a place to sign.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Emergency calling readiness", subtitle: `${res.ready} of ${res.need.length} combinations proven on ${D(res.asof)}`, meta: TK.reportMeta(ctx, [["Limits used", `setup ${res.o.setup} s, location error ${Number.isFinite(res.o.err) ? res.o.err + " m" : "not limited"}, ${res.o.share} % good calls, at least ${res.o.min} calls, no older than ${res.o.old} days`]]), blocks: [{ svg: paths(res), caption: "Share of calls answered, by the right centre, with a location, in time" }, { h: "Gaps" }, { table: { headers: ["Technology", "Zone", "Condition", "State", "Good calls", "What is wrong", "Next step"], rows: res.gaps.map((g) => [g.t, g.z, CN[g.c], ST[g.st][0], `${g.pass} of ${g.n}`, why(g), todo(g, res.o)]) } }, { h: "Statement" }, { p: "Name, role, signature and date of the person who answers for emergency calling:" }, { p: "______________________________________________" }] }, fmt) },
      { name: "Emergency_test_matrix", fmt: ["xlsx", "csv"], desc: "Every combination with its state, plus the test calls and the leg at which each one broke.", make: (res, fmt) => { const rows = res.cells.map(grow(res)); return fmt === "csv" ? TK.csv.stringify(gh, rows) : TK.xlsx.write([{ name: "Matrix", headers: gh, rows }, { name: "Calls", headers: ["test", "date", "technology", "zone", "site", "condition", "counts", "good", "broke_at", "setup_s", "reached", "expected"], rows: res.all.map((x) => [x.id, D(x.at), x.tech, x.zone, x.site, CN[x.c], x.live ? "yes" : "too old", x.pass ? "yes" : "no", x.first ? LEG.find((l) => l[0] === x.first)[1] : "", x.su, x.got, x.want]) }]); } },
    ],
    tech: ["Before 2G or 3G is switched off, to prove that the remaining path carries the call", "After a routing change or a new answer point, to see that each zone still lands where it should", "For the yearly statement to the regulator, with the calls behind it"],
    seo: "Emergency test calls in, readiness matrix out: technology, zone, with or without SIM, location delivery and answer point, with every gap named.",
  });
})();
