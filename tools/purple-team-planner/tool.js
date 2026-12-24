/* CYB-07 Purple Team Planner */
(function () {
  const DAY = 864e5, WK = 7 * DAY;
  const day = (v) => { const s = String(v ?? "").trim(), m = /^(\d{4})-(\d\d?)-(\d\d?)/.exec(s); if (m) return Date.UTC(+m[1], m[2] - 1, +m[3]); const n = Number(s); if (n > 20000 && n < 80000) return Math.floor(n - 25569) * DAY; const t = TK.parseTime(s, { offset: 0 }); return Number.isFinite(t) ? Math.floor(t / DAY) * DAY : NaN; }, iso = (t) => TK.fmtTime(t, { dateOnly: true });
  /* sample: technique names and IDs as in MITRE ATT&CK v20.2; owners, hours and dates are made up */
  function sample() {
    const L = `technique,name,owner,weight,hours,readiness,ready_date,last_tested,last_result
T1078,Valid Accounts,Identity team,10,6,ready,,2026-05-12,missed
T1021,Remote Services,Core network,9,5,ready,,2025-09-30,passed
T1190,Exploit Public-Facing Application,Digital channels,9,8,partly,2027-01-18,,
T1133,External Remote Services,Identity team,8,4,ready,,2026-10-06,passed
T1003,OS Credential Dumping,Platform team,8,6,ready,,,
T1098,Account Manipulation,Identity team,8,4,ready,,2026-06-02,partly
T1486,Data Encrypted for Impact,Platform team,8,8,partly,2027-01-25,2025-08-14,passed
T1498,Network Denial of Service,Transport team,8,6,ready,,2026-09-17,passed
T1199,Trusted Relationship,Supplier desk,7,4,not ready,2027-02-08,,
T1110,Brute Force,Identity team,7,3,ready,,2026-08-20,passed
T1213,Data from Information Repositories,Data team,7,5,ready,,,
T1489,Service Stop,Core network,7,5,partly,2027-01-18,,
T1048,Exfiltration Over Alternative Protocol,Transport team,7,5,ready,,2026-03-03,missed
T1685,Disable or Modify Tools,Platform team,7,4,ready,,,
T1059,Command and Scripting Interpreter,Platform team,7,4,ready,,2026-07-22,passed
T1557,Adversary-in-the-Middle,Transport team,6,6,not ready,,,
T1040,Network Sniffing,Transport team,6,4,ready,,,
T1070,Indicator Removal,Platform team,6,4,ready,,2025-10-10,passed
T1572,Protocol Tunneling,Transport team,6,5,partly,2027-02-01,,
T1566,Phishing,Service desk,6,3,ready,,2026-10-28,passed
T1210,Exploitation of Remote Services,Core network,6,7,partly,2027-02-08,,
T1136,Create Account,Identity team,5,2,ready,,2026-04-15,partly
T1046,Network Service Discovery,Core network,4,2,ready,,2025-11-02,passed
T1005,Data from Local System,Data team,4,3,ready,,,`;
    return { work: [{ name: "exercise_candidates.csv", data: L }], away: [{ name: "owners_away.csv", data: "owner,from,to\nIdentity team,2027-01-18,2027-01-22\nPlatform team,2027-02-01,2027-02-05\nCore network,2027-01-11,2027-01-13" }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, F = ctx.files, t0 = day(o.start), weeks = Math.floor(o.weeks); if (!F.work.length) ctx.fail("A list of techniques to exercise is needed.", [{ what: "Exercise list", how: "technique, owner, weight, hours, readiness, ready_date, last_tested, last_result." }]);
    if (!Number.isFinite(t0) || !(weeks >= 1) || !(o.hours > 0) || !(o.each >= 1) || !(o.age > 0)) ctx.fail("A setting is missing.", [{ what: "Settings", how: "First day, number of weeks, hours in a week, exercises per owner in a week and the life of a test all need a value." }]);
    const start = t0 - ((new Date(t0).getUTCDay() + 6) % 7) * DAY, items = [], bad = [];
    for (const f of F.work) {
      const t = await f.table(), ix = { t: t.idx([/techn|^id/i]), n: t.idx([/^name|title/i]), o: t.idx([/owner|team/i]), w: t.idx([/weight|prior/i]), h: t.idx([/hour|effort/i]), r: t.idx([/^readi|state/i]), d: t.idx([/ready.*date|from/i]), l: t.idx([/last.*test|tested/i]), x: t.idx([/result|outcome/i]) }; if (ix.t < 0 || ix.w < 0 || ix.h < 0 || ix.o < 0) ctx.fail(`${f.name} lacks a technique, owner, weight or hours column.`, [{ what: "Columns", how: "technique, name, owner, weight, hours, readiness, ready_date, last_tested, last_result." }]);
      t.rows.forEach((x) => { const g = (k) => (ix[k] < 0 ? "" : String(x[ix[k]] ?? "").trim()), w = TK.num(g("w")), h = TK.num(g("h")); if (!g("t")) return; if (!(w > 0) || !(h > 0)) { bad.push(g("t")); return; } const last = day(g("l")), res = g("x"), fail = /miss|part|fail|no\b/i.test(res), recent = Number.isFinite(last) && start - last <= o.age * DAY; items.push({ t: g("t"), n: g("n"), o: g("o") || "No owner", w, h, ready: /^(ready|yes|ok|green)/i.test(g("r")) ? 2 : /^(part|amber)/i.test(g("r")) ? 1 : 0, from: day(g("d")), last, res, kind: !Number.isFinite(last) || !res ? "first" : fail ? "retest" : recent ? "proved" : "repeat" }); });
    }
    if (!items.length) ctx.fail("No row with a weight and hours was found.", [{ what: "Exercise list", how: "weight and hours above zero for each technique." }]);
    const away = []; for (const f of F.away) { const t = await f.table(), a = t.idx([/owner|team|name/i]), b = t.idx([/from|start/i]), c = t.idx([/^to$|until|end/i]); if (a < 0 || b < 0) ctx.fail(`${f.name} has no owner or from column.`, [{ what: "Columns", how: "owner, from, to." }]); t.rows.forEach((x) => { const p = day(x[b]); away.push({ o: String(x[a]).trim(), a: p, b: c < 0 ? p : day(x[c]) }); }); }
    ctx.step(0, bad.length ? "warn" : "ok", `${items.length} techniques read${bad.length ? `, ${bad.length} without weight or hours left out` : ""}`);
    const need = items.filter((i) => i.kind !== "proved"), W = TK.sum(items.map((i) => i.w)), base = TK.sum(items.filter((i) => i.kind === "proved").map((i) => i.w)); ctx.step(1, "ok", `${items.length - need.length} still proved; ${need.filter((i) => i.kind === "first").length} never tried, ${need.filter((i) => i.kind === "retest").length} to retest, ${need.filter((i) => i.kind === "repeat").length} to repeat`);
    need.sort((a, b) => b.w - a.w || (a.kind === "retest" ? 0 : 1) - (b.kind === "retest" ? 0 : 1) || a.h - b.h || (a.t < b.t ? -1 : 1));
    const plan = TK.range(weeks).map((k) => ({ k, a: start + k * WK, h: 0, xs: [], away: TK.uniq(away.filter((v) => v.a <= start + k * WK + 4 * DAY && v.b >= start + k * WK).map((v) => v.o)) }));
    plan.forEach((p) => { need.forEach((i) => { if (i.week !== undefined) return; if (i.ready < 2 && !Number.isFinite(i.from)) return; if (Number.isFinite(i.from) && i.from > p.a) return; if (p.away.includes(i.o) || p.h + i.h > o.hours + 1e-9 || p.xs.filter((x) => x.o === i.o).length >= o.each) return; i.week = p.k; p.h += i.h; p.xs.push(i); }); });
    let c = base; plan.forEach((p) => { p.gain = TK.sum(p.xs.map((x) => x.w)); c += p.gain; p.cov = c / W; });
    const end = start + weeks * WK, rest = need.filter((i) => i.week === undefined); rest.forEach((i) => { i.why = i.ready < 2 && !Number.isFinite(i.from) ? "not ready, and no date given" : i.h > o.hours ? "longer than one week's hours" : Number.isFinite(i.from) && i.from > plan[weeks - 1].a ? `ready only on ${iso(i.from)}` : "no free hours with its owner in these weeks"; });
    ctx.step(2, rest.length ? "warn" : "ok", `${need.length - rest.length} exercises in ${weeks} weeks, ${rest.length} left over`); ctx.step(3, "ok", `proved weight from ${TK.pct(base / W, 0)} to ${TK.pct(c / W, 0)}`);
    return { items, need, plan, rest, W, base: base / W, cov: c / W, start, end, weeks, cap: o.hours, each: o.each, age: o.age, used: TK.sum(plan.map((p) => p.h)), owners: TK.uniq(need.map((i) => i.o)).sort(), bad };
  }
  const KC = { first: "var(--blue)", retest: "var(--amber)", repeat: "var(--navy)" }, KN = { first: "first try", retest: "retest after a miss", repeat: "repeat, last pass too old", proved: "still proved" };
  /* own picture: a wall planner, one lane per owner and one column per week, with the proved weight climbing above it */
  function wall(res) {
    const w = 940, L = 118, n = res.weeks, cw = (w - L) / n, T = 122, bh = 24, own = res.owners, hs = own.map((o) => Math.max(1, ...res.plan.map((p) => p.xs.filter((x) => x.o === o).length)) * (bh + 4) + 12), H = TK.sum(hs), h = T + H + 58, Y = (v) => 82 - 62 * v; let s = `<text x="0" y="24" class="vl">Proved weight</text><text x="0" y="42" class="vs">now ${TK.pct(res.base, 0)}</text>`;
    let d = `M${L},${Y(res.base).toFixed(1)}`; res.plan.forEach((p, k) => { const x = L + k * cw; d += `H${x + cw / 2}V${Y(p.cov).toFixed(1)}`; if (cw > 44) s += `<text x="${x + cw * 0.75}" y="${Y(p.cov) - 7}" text-anchor="middle" class="vl">${TK.pct(p.cov, 0)}</text>`; }); d += `H${w}`; s = `<path d="${d}V84H${L}Z" fill="var(--green)" opacity=".16"/><path d="${d}" fill="none" stroke="var(--green)" stroke-width="3"/>` + s;
    res.plan.forEach((p, k) => { const x = L + k * cw; if (k % 2) s += `<rect x="${x}" y="90" width="${cw}" height="${h - 116}" fill="var(--soft)" opacity=".55"/>`; if (cw > 40 || k % 2 === 0) s += `<text x="${x + cw / 2}" y="108" text-anchor="middle" class="vs">${iso(p.a).slice(5)}</text>`; s += `<text x="${x + cw / 2}" y="${T + H + 18}" text-anchor="middle" class="vs">${p.h}${cw > 70 ? ` of ${res.cap}` : ""} h</text>`; });
    s += `<text x="0" y="108" class="vs">week starting</text><text x="0" y="${T + H + 18}" class="vs">hours planned</text>`; let y = T;
    own.forEach((o, i) => { s += `<line x1="0" x2="${w}" y1="${y}" y2="${y}" stroke="var(--line)"/>${TK.viz.lines(o, 12, true, L - 8, 2).map((t, k) => `<text x="0" y="${y + 20 + k * 14}" class="vl" style="font-size:12px">${TK.esc(t)}</text>`).join("")}`;
      res.plan.forEach((p, k) => { const x = L + k * cw; if (p.away.includes(o)) s += `<rect x="${x + 3}" y="${y + 6}" width="${cw - 6}" height="${hs[i] - 12}" rx="4" fill="none" stroke="var(--muted)" stroke-dasharray="4 4"/><text x="${x + cw / 2}" y="${y + hs[i] / 2 + 4}" text-anchor="middle" class="vs">away</text>`; p.xs.filter((q) => q.o === o).forEach((q, j) => { s += `<g><title>${TK.esc(`${q.t} ${q.n}: ${KN[q.kind]}, ${q.h} hours, weight ${q.w}`)}</title><rect x="${x + 3}" y="${y + 6 + j * (bh + 4)}" width="${cw - 6}" height="${bh}" rx="4" fill="${KC[q.kind]}"/><text x="${x + cw / 2}" y="${y + 22 + j * (bh + 4)}" text-anchor="middle" class="vb">${TK.esc(TK.viz.fit(cw > 88 ? `${q.t}, ${q.h} h` : q.t, 12, true, cw - 8))}</text></g>`; }); }); y += hs[i]; });
    s += `<line x1="0" x2="${w}" y1="${y}" y2="${y}" stroke="var(--line)"/>`; let lx = 0; ["first", "retest", "repeat"].forEach((k) => { s += `<rect x="${lx}" y="${h - 16}" width="13" height="13" rx="3" fill="${KC[k]}"/><text x="${lx + 19}" y="${h - 5}" class="vs">${KN[k]}</text>`; lx += 210; });
    return TK.viz.svg(w, h, s);
  }
  const S = (n, a, b) => (n === 1 ? a : b), HD = ["Week starting", "Technique", "Name", "Owner", "Kind", "Hours", "Weight", "Last tested", "Last result"], done = (r) => r.need.filter((i) => i.week !== undefined).sort((a, b) => a.week - b.week || b.w - a.w || (a.t < b.t ? -1 : 1)), row = (r) => (i) => [iso(r.start + i.week * WK), i.t, i.n, i.o, KN[i.kind], i.h, i.w, Number.isFinite(i.last) ? iso(i.last) : "never", i.res || ""];
  const ics = (r) => { const e = (s) => String(s).replace(/([\\;,])/g, "\\$1"), c = (t) => iso(t).replace(/-/g, ""); return ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//SAANO AI NETWORKS//Purple Team Planner//EN"].concat(done(r).flatMap((i) => { const a = r.start + i.week * WK; return ["BEGIN:VEVENT", `UID:${i.t}-${c(a)}@purple-team-planner`, `DTSTAMP:${c(r.start)}T000000Z`, `DTSTART;VALUE=DATE:${c(a)}`, `DTEND;VALUE=DATE:${c(a + 5 * DAY)}`, `SUMMARY:${e(`Exercise ${i.t}, ${i.o}`)}`, `DESCRIPTION:${e(`${i.n || i.t}: ${KN[i.kind]}, ${i.h} hours`)}`, "END:VEVENT"]; }), ["END:VCALENDAR", ""]).join("\r\n"); };
  TK.tool({
    code: "CYB-07", name: "Purple Team Planner", cat: "Network security", useTz: false,
    value: "Turns a list of techniques to exercise into a week by week plan that respects owners, hours and readiness, and shows how much proved detection each week adds.",
    who: "For the lead who brings the testers and the defenders to the same table.",
    intro: "Load the techniques by ID with the owner of each detection, your weight, the hours and the last result. The plan puts the heaviest work into the earliest week that has room for it.",
    inputs: [
      { id: "work", name: "Exercise list", get: "your detection backlog", fmt: "CSV or Excel: technique, name, owner, weight, hours, readiness (ready, partly, not ready), ready_date, last_tested, last_result", accept: ".csv,.xlsx,.txt" },
      { id: "away", name: "Owners away", get: "team calendar", fmt: "Optional: owner, from, to. No exercise is placed in a week that touches these days.", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "start", name: "First week", get: "you", fmt: "Any day; the plan starts on the Monday of that week.", field: { type: "text", value: "2027-01-11", sample: true } },
      { id: "weeks", name: "Number of weeks", get: "you", fmt: "Length of the plan.", field: { value: 6, sample: true, min: 1, max: 26, step: 1 } },
      { id: "hours", name: "Hours in a week", get: "team lead", fmt: "Hours that the whole group can spend on exercises.", field: { value: 14, sample: true, unit: "h", min: 1, step: "any" } },
      { id: "each", name: "Exercises per owner in a week", get: "team lead", fmt: "Keeps one team from carrying the whole week.", field: { value: 2, sample: true, min: 1, max: 10, step: 1 } },
      { id: "age", name: "A passed test counts for", get: "your test policy", fmt: "Older passes have to be repeated.", field: { value: 365, sample: true, unit: "days", min: 1, step: 1 } },
    ],
    steps: ["Read the list", "Decide what needs work", "Fill the weeks", "Add up the gain"],
    miss: "A technique without weight or hours is left out and counted. One that is not ready and has no date is listed as not planned, with the reason.",
    limits: ["It plans dates, people and hours. It holds no test procedures, and gives none.", "The gain assumes that each exercise ends with a detection that fires. Record the real result and run it again.", "Weeks are filled in order of weight. That is a good plan, not a proof that no other order fits more."],
    sources: [["MITRE ATT&CK Enterprise", "https://attack.mitre.org/techniques/enterprise/", "technique names and IDs in the sample, version 20.2"], ["RFC 5545", "https://www.rfc-editor.org/rfc/rfc5545", "the calendar file"]],
    sampleNote: "Owners, hours, results and dates are invented. Technique names and IDs are the public ones.",
    sample, run, facts: (r) => ({ techniques: r.items.length, to_do: r.need.length, planned: r.need.length - r.rest.length, left_over: r.rest.map((i) => i.t).sort().join(" "), week_1: r.plan[0].xs.map((x) => x.t).sort().join(" "), hours: r.used, before_pct: r.base * 100, after_pct: r.cov * 100, retests: r.need.filter((i) => i.kind === "retest").map((i) => i.t).sort().join(" "), schedule: r.plan.map((p) => p.xs.map((x) => x.t).sort().join("+") || "-").join(" ") }),
    verdict: (r) => (r.need.length ? `<b>${r.need.length - r.rest.length}</b> of ${r.need.length} exercises fit into ${r.weeks} ${S(r.weeks, "week", "weeks")}. If each ends with a detection that fires, the proved share of your threat weight goes from ${TK.pct(r.base, 0)} to <b>${TK.pct(r.cov, 0)}</b>. ${r.rest.length ? `${r.rest.length} ${S(r.rest.length, "does", "do")} not fit, first of all <b>${r.rest[0].t}</b>: ${r.rest[0].why}.` : "Nothing is left over."}` : `All ${r.items.length} techniques passed a test within the last ${TK.fmt(r.age)} days, so nothing needs an exercise.`),
    render(res, el) {
      const rt = res.need.filter((i) => i.kind === "retest"), big = res.plan.slice().sort((a, b) => b.gain - a.gain)[0];
      el.append(TK.ui.tiles([{ k: "Exercises planned", v: String(res.need.length - res.rest.length), d: `${TK.fmt(res.used)} of ${TK.fmt(res.cap * res.weeks)} hours`, state: "info" }, { k: "Proved weight at the end", v: TK.pct(res.cov, 0), d: `${TK.pct(res.base, 0)} at the start`, state: res.cov > 0.8 ? "good" : "warn" }, { k: "Best week", v: big.gain ? iso(big.a).slice(5) : "none", d: `adds ${TK.pct(big.gain / res.W, 0)}`, state: "info" }, { k: "To retest", v: String(rt.length), d: "missed or only partly seen", state: rt.length ? "warn" : "good" }, { k: "Not planned", v: String(res.rest.length), d: res.rest.length ? "reasons below" : "everything fits", state: res.rest.length ? "warn" : "good" }]));
      const c = wall(res); el.append(TK.ui.card("The plan on one wall", c, { svg: c, png: "purple_team_plan", src: "month and day of each Monday" }));
      el.append(TK.ui.card("Week by week", TK.ui.table(HD, done(res).map(row(res)), { max: 40, dec: 1 })));
      if (res.rest.length) el.append(TK.ui.card("Not planned", TK.ui.table(["Technique", "Name", "Owner", "Weight", "Hours", "Reason"], res.rest.map((i) => [i.t, i.n, i.o, i.w, i.h, i.why]), { max: 30, dec: 1 })));
      el.append(TK.ui.card("Load per owner", TK.ui.table(["Owner", "Exercises", "Hours", "Weight gained", "Not planned"], res.owners.map((o) => { const x = done(res).filter((i) => i.o === o); return [o, x.length, TK.sum(x.map((i) => i.h)), TK.sum(x.map((i) => i.w)), res.rest.filter((i) => i.o === o).length]; }), { dec: 1 })));
    },
    deliver: [
      { name: "Exercise_plan", fmt: ["xlsx", "csv"], desc: "One row per exercise with week, owner, hours and last result, and a sheet with what is not planned.", make: (res, fmt) => { const r = done(res).map(row(res)); return fmt === "csv" ? TK.csv.stringify(HD, r) : TK.xlsx.write([{ name: "Plan", headers: HD, rows: r }, { name: "Not planned", headers: ["Technique", "Name", "Owner", "Weight", "Hours", "Reason"], rows: res.rest.map((i) => [i.t, i.n, i.o, i.w, i.h, i.why]) }, { name: "Weeks", headers: ["Week starting", "Hours", "Weight gained", "Proved weight %"], rows: res.plan.map((p) => [iso(p.a), p.h, p.gain, Math.round(p.cov * 1000) / 10]) }]); } },
      { name: "Exercise_calendar", fmt: ["ics"], desc: "A calendar file with one Monday to Friday entry per exercise, for Outlook or any other calendar.", make: (res) => ics(res) },
      { name: "Planning_brief", fmt: ["pdf", "docx"], desc: "The wall planner and the lists, for the kick-off with the owners.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Purple team plan", subtitle: `${res.need.length - res.rest.length} exercises in ${res.weeks} weeks`, meta: TK.reportMeta(ctx, [["First week", iso(res.start)], ["Hours in a week", String(res.cap)]]), blocks: [{ svg: wall(res), caption: "Owners, weeks and the proved weight" }, { h: "Week by week" }, { table: { headers: HD.slice(0, 6), rows: done(res).map((i) => row(res)(i).slice(0, 6)) } }, { h: "Not planned" }, { table: { headers: ["Technique", "Owner", "Reason"], rows: res.rest.map((i) => [i.t, i.o, i.why]) } }] }, fmt) },
    ],
    tech: ["Setting up a quarter of detection exercises with several teams", "Showing which readiness gap holds back the most weight", "Replanning after a missed week by changing the first day"],
    seo: "Plan purple team exercises by technique ID, detection owner, readiness and weekly hours, with coverage gained per week, retests and a calendar file.",
  });
})();
