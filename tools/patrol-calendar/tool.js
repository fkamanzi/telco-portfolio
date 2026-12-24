/* PT-02 Patrol Calendar */
(function () {
  const D = 86400000, WEEKS = 26, MONTH = 52 / 12;
  /* sample: 64 made-up sites with a year of failures, users served and the last check */
  function sample() {
    const r = TK.rng(5202), rows = ["site,area,failures_12_months,users_served,check_hours,last_check"], areas = ["North", "East", "South", "West"], t0 = Date.UTC(2026, 10, 2);
    for (let i = 0; i < 64; i++) {
      const id = "S" + (201 + i), hub = i % 16 === 0, bad = [7, 23, 38, 51].includes(i);
      const f = bad ? 7 + r.int(0, 4) : hub ? 2 + r.int(0, 2) : Math.max(0, Math.round(r() * r() * 5)), u = hub ? 14000 + r.int(0, 9000) : bad ? 3500 + r.int(0, 4000) : 500 + r.int(0, 3600);
      rows.push([id, areas[Math.floor(i / 16)], f, Math.round(u / 50) * 50, hub ? 6 : [2, 2.5, 3, 4][r.int(0, 3)], TK.fmtTime(t0 - r.int(3, 45) * D, { dateOnly: true })].join(","));
    }
    return { sites: [{ name: "sites_failures_and_users.csv", data: rows.join("\n") }] };
  }
  /* whole-week intervals: everyone starts at the longest one, then each spare hour goes where it removes the most unseen risk */
  function plan(sites, hours, lo, hi) {
    let used = TK.sum(sites.map((s) => s.h / hi)); const base = used, T = sites.map(() => hi), steps = [];
    if (used > hours + 1e-9) return { T, used, base, ok: false };
    sites.forEach((s, i) => { for (let t = hi; t > lo; t--) steps.push({ i, t, dh: s.h / (t - 1) - s.h / t, gain: (s.risk * t * (t - 1)) / (2 * s.h) }); });
    steps.sort((a, b) => b.gain - a.gain || a.i - b.i || b.t - a.t);
    for (const p of steps) { if (T[p.i] !== p.t || p.gain <= 0) continue; if (used + p.dh <= hours + 1e-9) { used += p.dh; T[p.i] = p.t - 1; } }
    return { T, used, base, ok: true };
  }
  const unseen = (sites, T) => TK.sum(sites.map((s, i) => (s.risk * T[i]) / 2));   // a fault waits half an interval on average
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!ctx.files.sites.length) ctx.fail("A list of sites is needed.", [{ what: "Site list", how: "One row per site or node: name, failures in the last 12 months, users served, hours one check takes, date of the last check." }]);
    const start = TK.parseTime(o.start, { offset: 0 }); if (!Number.isFinite(start)) ctx.fail("The first Monday is not a date.", [{ what: "Calendar starts on", how: "Write it like 2026-11-02." }]);
    if (!(o.hours > 0) || !(o.lo >= 1) || !(o.hi > o.lo)) ctx.fail("The settings do not make a calendar.", [{ what: "Settings", how: "Weekly hours above zero, shortest interval of one week or more, longest interval above the shortest." }]);
    const sites = []; let out = 0;
    for (const f of ctx.files.sites) {
      const t = await f.table(), i = { s: t.idx([/^(site|node|ne|name)/i, /site|node/i]), a: t.idx([/area|region|cluster|district/i]), f: t.idx([/fail|fault|incident/i]), u: t.idx([/user|impact|subscriber|customer|traffic/i]), h: t.idx([/hour|duration|effort/i]), l: t.idx([/last/i]) };
      const miss = [["site", i.s], ["failures_12_months", i.f], ["users_served", i.u], ["check_hours", i.h]].filter((x) => x[1] < 0).map((x) => x[0]);
      if (miss.length) ctx.fail(`${f.name} lacks: ${miss.join(", ")}.`, [{ what: "Columns", how: "site, area, failures_12_months, users_served, check_hours, last_check. Found: " + t.headers.join(", ") }]);
      t.rows.forEach((x) => { const s = { id: String(x[i.s]).trim(), area: i.a < 0 ? "" : String(x[i.a]).trim(), f: TK.num(x[i.f]), u: TK.num(x[i.u]), h: TK.num(x[i.h]), last: i.l < 0 ? NaN : TK.parseTime(x[i.l], { offset: 0 }) }; if (!s.id || !(s.f >= 0) || !(s.u >= 0) || !(s.h > 0)) { out++; return; } s.risk = (s.f / 52) * s.u; sites.push(s); });
    }
    if (!sites.length) ctx.fail("No row holds a site with failures, users and check hours.", [{ what: "Values", how: "Numbers of zero or more; check hours above zero." }]);
    ctx.step(0, out ? "warn" : "ok", `${sites.length} sites read${out ? `, ${out} rows without usable numbers left out` : ""}`);
    const big = sites.filter((s) => s.h > o.hours); if (big.length) ctx.fail(`One check at ${big[0].id} takes ${big[0].h} hours, more than the team has in a week.`, [{ what: "Weekly hours", how: "Raise the team's hours or split that check into smaller ones." }]);
    const room = o.hours * (1 - (o.keep || 0) / 100), p = plan(sites, room, o.lo, o.hi);
    if (!p.ok) ctx.fail(`Even one check every ${o.hi} weeks needs ${TK.fmt(p.base, 1)} hours a week; the plan has ${TK.fmt(room, 1)}.`, [{ what: "Weekly hours", how: `Give the plan at least ${Math.ceil(p.base)} hours, or allow a longer interval.` }]);
    sites.forEach((s, i) => { s.T = p.T[i]; }); ctx.step(1, "ok", `intervals from ${Math.min(...p.T)} to ${Math.max(...p.T)} weeks, ${TK.fmt(p.used, 1)} of ${TK.fmt(o.hours, 1)} hours a week`);
    /* the calendar, week by week: the site furthest past its interval goes first, and a week never goes over the hours */
    const lastV = sites.map((s) => (Number.isFinite(s.last) ? (s.last - start) / (7 * D) : -s.T)), cal = [];
    for (let w = 0; w < WEEKS; w++) {
      let left = o.hours; const due = sites.map((s, i) => ({ i, q: (w - lastV[i]) / s.T })).filter((x) => x.q >= 1 - 1e-9).sort((a, b) => b.q - a.q || sites[b.i].risk - sites[a.i].risk || a.i - b.i), vis = [];
      due.forEach((x) => { const s = sites[x.i]; if (s.h <= left + 1e-9) { left -= s.h; vis.push({ i: x.i, late: Math.max(0, Math.floor(w - lastV[x.i] - s.T + 1e-9)) }); lastV[x.i] = w; } });
      cal.push({ w, t: start + w * 7 * D, vis, used: o.hours - left, wait: due.length - vis.length });
    }
    const visits = TK.sum(cal.map((c) => c.vis.length)), full = cal.filter((c) => c.wait).length;
    ctx.step(2, full ? "warn" : "ok", `${visits} checks placed in ${WEEKS} weeks${full ? `; in ${full} weeks some had to wait for the next one` : ""}`);
    const H1 = TK.sum(sites.map((s) => s.h)), same = H1 / p.used, r = { plan: unseen(sites, p.T), month: unseen(sites, sites.map(() => MONTH)), same: unseen(sites, sites.map(() => same)) };
    const curve = TK.uniq([0.6, 0.8, 1, 1.25, 1.5, 2].map((k) => Math.round(o.hours * k * 2) / 2)).map((h) => { const q = plan(sites, h * (1 - (o.keep || 0) / 100), o.lo, o.hi); return { h, ok: q.ok, risk: q.ok ? unseen(sites, q.T) : NaN }; });
    ctx.step(3, "ok", `a monthly round needs ${TK.fmt(H1 / MONTH, 1)} hours a week`);
    return { sites, rank: TK.sortBy(sites, (s) => s.risk, true), cal, visits, full, used: p.used, hours: o.hours, monthHours: H1 / MONTH, same, risk: r, less: 1 - r.plan / r.same, curve, lo: o.lo, hi: o.hi, start };
  }
  const wk = (n) => (n === 1 ? "every week" : `every ${n} weeks`);
  /* own picture: a patrol score, one line per site and one column per week, with the week's hours as the floor */
  function score(res, area) {
    const set = res.rank.filter((s) => !area || s.area === area).slice(0, 22), w = 960, L = 196, cw = (w - L - 8) / WEEKS, rh = 21, T = 34, base = T + set.length * rh + 14, fh = 64; let g = "";
    res.cal.forEach((c, k) => { const x = L + k * cw; if (k % 2 === 0) g += `<rect x="${x.toFixed(1)}" y="${T - 6}" width="${cw.toFixed(1)}" height="${set.length * rh + 6}" fill="var(--bandfill)" opacity=".55"/>`; if (k % 4 === 0) g += `<text x="${(x + 3).toFixed(1)}" y="20" class="vs">${TK.fmtTime(c.t, { dateOnly: true }).slice(5)}</text>`; });
    set.forEach((s, j) => {
      const y = T + j * rh + 7, ix = res.sites.indexOf(s), hot = s.T <= 3, c = hot ? "var(--red)" : s.T <= 8 ? "var(--amber)" : "var(--teal)";
      g += `<text x="0" y="${y + 5}" class="vl">${TK.esc(TK.viz.fit(s.id, 13, true, 78))}</text><text x="${L - 14}" y="${y + 5}" text-anchor="end" class="vs">${wk(s.T)}</text><line x1="${L}" x2="${w - 8}" y1="${y}" y2="${y}" stroke="var(--line)"/>`;
      res.cal.forEach((q, k) => { const v = q.vis.find((z) => z.i === ix); if (v) { const x = L + (k + 0.5) * cw; g += `<circle cx="${x.toFixed(1)}" cy="${y}" r="${(5 + Math.min(4, s.h / 2)).toFixed(1)}" fill="${c}"${v.late ? ' stroke="var(--ink)" stroke-width="2"' : ""}><title>${TK.esc(`${s.id}, week of ${TK.fmtTime(q.t, { dateOnly: true })}, ${s.h} hours${v.late ? `, ${v.late} weeks past its date` : ""}`)}</title></circle>`; } });
    });
    g += `<text x="0" y="${base + 20}" class="vl">Hours in the week</text><text x="0" y="${base + 37}" class="vs">all ${res.sites.length} sites; line: ${TK.fmt(res.hours, 0)} hours</text>`;
    res.cal.forEach((c, k) => { const hh = (fh * c.used) / res.hours, x = L + k * cw; g += `<rect x="${(x + 2).toFixed(1)}" y="${(base + 6 + fh - hh).toFixed(1)}" width="${(cw - 4).toFixed(1)}" height="${hh.toFixed(1)}" rx="2" fill="${c.wait ? "var(--amber)" : "var(--navy)"}"><title>${TK.esc(`${TK.fmt(c.used, 1)} hours, ${c.vis.length} checks${c.wait ? `, ${c.wait} due checks waited` : ""}`)}</title></rect>`; });
    g += `<line x1="${L}" x2="${w - 8}" y1="${base + 6}" y2="${base + 6}" stroke="var(--red)" stroke-width="2" stroke-dasharray="6 4"/>`;
    const y = base + fh + 26; [["var(--red)", "1 to 3 weeks"], ["var(--amber)", "4 to 8 weeks"], ["var(--teal)", "9 weeks or more"]].forEach(([c, t], i) => { g += `<circle cx="${L + 8 + i * 150}" cy="${y}" r="6" fill="${c}"/><text x="${L + 20 + i * 150}" y="${y + 4}" class="vs">${t}</text>`; }); g += `<circle cx="${L + 468}" cy="${y}" r="6" fill="none" stroke="var(--ink)" stroke-width="2"/><text x="${L + 480}" y="${y + 4}" class="vs">ringed: done a week or more after its date</text>`;
    return TK.viz.svg(w, y + 14, g);
  }
  const rows = (res) => res.cal.flatMap((c) => c.vis.map((v) => { const s = res.sites[v.i]; return [c.w + 1, TK.fmtTime(c.t, { dateOnly: true }), s.id, s.area, s.h, s.T, v.late]; }));
  const srow = (s) => [s.id, s.area, s.f, s.u, Math.round(s.risk * 10) / 10, s.h, s.T];
  TK.tool({
    code: "PT-02", name: "Patrol Calendar", cat: "Daily patrol",
    value: "Works out how often each site or node deserves a check, from how often it fails and how many users it serves, and fits the checks into the hours your team has.",
    who: "For field and maintenance planners who cannot check everything every month.",
    intro: "Load one row per site. The hours your team can spend go first where an extra check removes the most risk; quiet sites wait longer, but never longer than the limit you set.",
    inputs: [
      { id: "sites", name: "Site list", get: "trouble tickets and site inventory", fmt: "CSV or Excel: site, area, failures in the last 12 months, users served, hours per check, date of the last check", accept: ".csv,.xlsx,.txt" },
      { id: "hours", name: "Team hours per week", get: "", fmt: "Hours for checks only, travel included in the hours per check.", field: { value: 26, min: 0.5, step: "any", unit: "h", sample: true } },
      { id: "keep", name: "Hours kept free", get: "", fmt: "Room for late checks and surprises. With none, more checks slip.", field: { value: 12, min: 0, max: 60, step: 1, unit: "%", sample: true } },
      { id: "lo", name: "Shortest interval", get: "", fmt: "No site is checked more often than this.", field: { value: 1, min: 1, max: 25, step: 1, unit: "weeks", sample: true } },
      { id: "hi", name: "Longest interval", get: "", fmt: "Every site is checked at least this often.", field: { value: 20, min: 2, max: 104, step: 1, unit: "weeks", sample: true } },
      { id: "start", name: "Calendar starts on", get: "", fmt: "A Monday. The calendar runs for 26 weeks.", field: { type: "text", value: "2026-11-02", sample: true, placeholder: "2026-11-02" } },
    ],
    steps: ["Read the sites", "Share out the hours", "Fill the calendar", "Compare with fixed rounds"],
    miss: "A row without failures, users or hours is left out and counted. Without a last check date a site is taken as due in the first week.",
    limits: ["Risk is failures per week times users served. It does not know why a site fails or whether a check would have caught it.", "Travel between sites on the same day is not worked out here.", "Past failures are few on a small site: one unlucky year can push its interval down."],
    sources: ["A fault that starts at a random moment waits half a check interval on average, so the risk left unseen at a site is failures per week × users × interval ÷ 2. That is arithmetic, not a vendor rule."],
    seo: "Plan site and node checks by risk: failure rate times users gives each site its own interval, and the calendar fits your team's weekly hours.",
    sample, run, useTz: false,
    facts: (r) => ({ sites: r.sites.length, hours_used: r.used, monthly_hours: r.monthHours, risk_plan: r.risk.plan, risk_same_hours: r.risk.same, less_pct: r.less * 100, top5: r.rank.slice(0, 5).map((s) => `${s.id}:${s.T}`).join(" "), checks: r.visits, first_week: r.cal[0].vis.map((v) => r.sites[v.i].id).sort().join(" ") }),
    verdict: (r) => (!r.rank[0].risk ? `No site on the list has both failures and users, so there is no risk to order by: every site gets the longest interval, ${r.hi} weeks.` : `<b>${r.rank[0].id}</b> carries the most risk and is checked ${wk(r.rank[0].T)}. With ${TK.fmt(r.used, 1)} planned hours a week this calendar leaves <b>${TK.pct(Math.abs(r.less), 0)} ${r.less >= 0 ? "less" : "more"} risk unseen</b> than the same hours spread evenly over ${r.sites.length} site${r.sites.length === 1 ? "" : "s"}. A fixed monthly round would need ${TK.fmt(r.monthHours, 1)} hours a week${r.monthHours > r.hours ? `, ${TK.fmt(r.monthHours - r.hours, 1)} more than the team has` : ", which the team has"}.`),
    render(res, el) {
      const late = TK.sum(res.cal.map((c) => c.vis.filter((v) => v.late).length));
      el.append(TK.ui.tiles([{ k: "Less risk left unseen", v: res.risk.same ? TK.pct(res.less, 0) : "none", d: `against one check every ${TK.fmt(res.same, 1)} weeks for all`, state: res.less > 0 ? "good" : "warn" }, { k: "Hours used per week", v: TK.fmt(res.used, 1), d: `of ${TK.fmt(res.hours, 1)}; the rest stays free for surprises`, state: "info" }, { k: "Hours of a monthly round", v: TK.fmt(res.monthHours, 1), d: res.monthHours > res.hours ? "more than the team has" : "within the team's hours", state: res.monthHours > res.hours ? "bad" : "good" }, { k: "Checks in 26 weeks", v: String(res.visits), d: late ? `${late} a week or more after their date` : "all on their date", state: late ? "warn" : "good" }]));
      const areas = TK.uniq(res.sites.map((s) => s.area).filter(Boolean)), box = TK.h("div"), pic = TK.h("div.vizbox"), sel = TK.h("select", { "aria-label": "Area", onchange: () => { pic.innerHTML = score(res, sel.value); } }, [["", "All areas, highest risk first"]].concat(areas.map((a) => [a, a])).map(([v, t]) => TK.h("option", { value: v }, t)));
      pic.innerHTML = score(res, ""); if (areas.length > 1) box.append(sel); box.append(pic);
      el.append(TK.ui.card("The patrol calendar", box, { svg: score(res, ""), png: "patrol_calendar", note: "In the weeks with an amber bar at least one due check had to wait for the next week.", src: `the ${Math.min(22, res.sites.length)} sites with the most risk; larger dots take more hours` }));
      const n1 = res.cal[0]; el.append(TK.ui.card(`First week, ${TK.fmtTime(n1.t, { dateOnly: true })}`, n1.vis.length ? TK.ui.table(["Site", "Area", "Hours", "Then", "Weeks past its date"], n1.vis.map((v) => { const s = res.sites[v.i]; return [s.id, s.area, s.h, wk(s.T), v.late]; }), { dec: 1 }) : TK.h("p", "No check is due in the first week."), { note: `${TK.fmt(n1.used, 1)} of ${TK.fmt(res.hours, 1)} hours.${n1.wait ? ` ${n1.wait} more ${n1.wait === 1 ? "check is" : "checks are"} due and wait for the next weeks.` : ""}` }));
      const g = TK.h("div.grid2"), now = res.risk.plan;
      g.append(TK.ui.card("What other weekly hours would do", TK.ui.table(["Hours a week", "Risk left unseen", "Against this plan"], res.curve.map((c) => [c.h, c.ok ? Math.round(c.risk) : "too few hours", c.ok ? (now ? `${c.risk > now ? "+" : ""}${TK.fmt((100 * (c.risk - now)) / now, 0)} %` : "") : ""]), { dec: 1 }), { note: "Risk left unseen: users touched by faults that wait for the next check, summed over sites." }));
      g.append(TK.ui.card("Interval by site", TK.ui.table(["Site", "Area", "Failures a year", "Users", "Risk a week", "Hours", "Weeks"], res.rank.map(srow), { max: 9, dec: 1 }))); el.append(g);
    },
    deliver: [
      { name: "Patrol_calendar", fmt: ["xlsx", "csv"], desc: "Every check for 26 weeks with its date, site, area and hours, and the interval of each site.", make: (res, fmt) => { const h = ["week", "week_of", "site", "area", "hours", "interval_weeks", "weeks_past_date"]; return fmt === "csv" ? TK.csv.stringify(h, rows(res)) : TK.xlsx.write([{ name: "Calendar", headers: h, rows: rows(res) }, { name: "Intervals", headers: ["site", "area", "failures_12_months", "users", "risk_per_week", "check_hours", "interval_weeks"], rows: res.rank.map(srow) }]); } },
      { name: "Patrol_plan_note", fmt: ["pdf", "docx"], desc: "The case for risk-based checks on two pages: the comparison, the picture and the first four weeks.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Patrol calendar", subtitle: `${res.sites.length} sites, ${TK.fmt(res.hours, 1)} hours a week`, meta: TK.reportMeta(ctx), blocks: [{ kv: [["Risk left unseen, this calendar", TK.fmt(res.risk.plan, 0)], [`Same hours, every site each ${TK.fmt(res.same, 1)} weeks`, TK.fmt(res.risk.same, 0)], ["Hours a week, this calendar", TK.fmt(res.used, 1)], ["Hours a week, monthly round", TK.fmt(res.monthHours, 1)]] }, { h: "The calendar" }, { svg: score(res, ""), caption: "Sites with the most risk; dots are checks" }, { h: "First four weeks" }, { table: { headers: ["Week of", "Site", "Area", "Hours", "Interval, weeks"], rows: rows(res).filter((x) => x[0] <= 4).map((x) => [x[1], x[2], x[3], x[4], x[5]]) } }] }, fmt) },
    ],
    money: { terms: [{ id: "a", label: "Hours a week saved against a monthly round", auto: (r) => Math.max(0, r.monthHours - r.used) }, { id: "b", label: "Weeks in a year", ph: "e.g. 52" }, { id: "c", label: "Cost of one field hour", unit: "your currency", ph: "your figure" }], ops: ["×", "×"], expr: "a*b*c", result: "Field cost avoided in a year" },
    tech: ["Setting preventive maintenance intervals from your own failure history", "Showing what a cut or a rise in field hours does to the risk", "Giving each area team a dated list for the next half year"],
  });
})();
