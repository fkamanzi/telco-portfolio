/* PT-09 Field Route */
(function () {
  const TEAM = ["var(--navy)", "var(--amber)", "var(--blue)", "var(--red)", "var(--purple)", "var(--green)", "var(--teal)", "var(--muted)"], EPS = 1e-9;
  const hm = (m) => `${String(Math.floor(Math.round(m) / 60)).padStart(2, "0")}:${String(Math.round(m) % 60).padStart(2, "0")}`;
  const clock = (v) => { if (typeof v === "number" && v >= 0 && v < 1) return v * 1440; const m = /^(\d{1,2})[:.h](\d{2})/.exec(String(v === null || v === undefined ? "" : v).trim()); return m && Number(m[1]) < 25 ? Number(m[1]) * 60 + Number(m[2]) : NaN; };
  /* sample: 24 made-up jobs around a town, in the order in which the tickets came in */
  function sample() {
    const r = TK.rng(5909), rows = ["site,latitude,longitude,priority,visit_min,open_from,open_to,job"], la0 = -2.14, lo0 = 30.02;
    for (let i = 0; i < 24; i++) { const a = r() * 2 * Math.PI, q = 2 + 17 * Math.sqrt(r()), p = i % 7 === 2 ? 1 : i % 3 === 0 ? 2 : 3, w = { 3: ["08:00", "11:00"], 9: ["10:00", "12:30"], 14: ["13:00", "16:00"], 20: ["09:00", "11:30"] }[i] || ["", ""]; rows.push([`S${901 + i}`, (la0 + (q * Math.sin(a)) / 111.2).toFixed(5), (lo0 + (q * Math.cos(a)) / 111.1).toFixed(5), p, [30, 45, 60, 90, 40][r.int(0, 4)], w[0], w[1], r.pick(["Battery check", "Antenna repair", "Rectifier change", "Generator service", "Link alignment"])].join(",")); }
    return { sites: [{ name: "jobs_today.csv", data: rows.join("\n") }] };
  }
  /* walk one route: times, km, and whether every window and the end of the day are kept */
  function walk(ids, M) {
    let t = M.start, at = 0, km = 0, ok = true, wait = 0, late = 0; const st = [];
    ids.forEach((i) => { const s = M.s[i], d = M.d[at][i]; km += d; const arr = t + d * M.pace, go = Math.max(arr, s.open); if (go + s.vis > s.close + EPS) { ok = false; late++; } wait += go - arr; t = go + s.vis; st.push({ i, arr, go, out: t, d }); at = i; });
    if (ids.length) { km += M.d[at][0]; t += M.d[at][0] * M.pace; } if (t > M.end + EPS) ok = false; return { ok, km, back: t, wait, late, st };
  }
  function insert(routes, todo, M, even) {   // the unplaced job nearest to any place already on a route goes in at its cheapest allowed spot
    const left = []; todo = todo.slice();
    while (todo.length) {
      const on = [0].concat(...routes); let bi = 0, bd = Infinity; todo.forEach((i, k) => { let m = Infinity; for (const j of on) if (M.d[i][j] < m) m = M.d[i][j]; if (m < bd - EPS) { bd = m; bi = k; } });
      const i = todo.splice(bi, 1)[0]; let best = null; routes.forEach((r, k) => { const k0 = walk(r, M).km; for (let p = 0; p <= r.length; p++) { const c = r.slice(0, p).concat(i, r.slice(p)), w = walk(c, M); if (!w.ok) continue; const cost = even ? w.back : w.km - k0; if (!best || cost < best.cost - EPS) best = { cost, k, c }; } });
      if (best) routes[best.k] = best.c; else left.push(i);
    }
    return left;
  }
  function untangle(r, M) {   // 2-opt: turn round the stretch that saves the most, until none saves anything
    for (;;) { const now = walk(r, M).km; let best = null; for (let a = 0; a < r.length - 1; a++) for (let b = a + 1; b < r.length; b++) { const c = r.slice(0, a).concat(r.slice(a, b + 1).reverse(), r.slice(b + 1)), w = walk(c, M); if (w.ok && w.km < now - 1e-7 && (!best || w.km < best.km - EPS)) best = { km: w.km, c }; } if (!best) return r; r = best.c; }
  }
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!ctx.files.sites.length) ctx.fail("A list of sites to visit is needed.", [{ what: "Jobs", how: "One row per site: name, latitude, longitude, priority, minutes on site, and opening times where a site has them." }]);
    const start = clock(o.start), end = clock(o.end), K = Math.round(o.teams); if (!Number.isFinite(start) || !(end > start)) ctx.fail("The working day is not clear.", [{ what: "Start and end of the day", how: "Write them like 08:00 and 17:00." }]);
    if (!(K >= 1) || !(o.speed > 0) || !(o.factor >= 1)) ctx.fail("Teams, speed or road factor cannot be used.", [{ what: "Settings", how: "At least one team, a speed above zero and a road factor of 1 or more." }]);
    if (!(Math.abs(o.lat) <= 90) || !(Math.abs(o.lon) <= 180)) ctx.fail("The starting point has no coordinates.", [{ what: "Start latitude and longitude", how: "The depot or office, in degrees." }]);
    const s = [{ id: "start", la: o.lat, lo: o.lon }]; let bad = 0;
    for (const f of ctx.files.sites) {
      const t = await f.table(), i = { n: t.idx([/^(site|name|node|job[ _]?id)/i, /site|name/i]), la: t.idx([/^lat/i, /lat/i]), lo: t.idx([/^(lon|lng)/i, /lon/i]), p: t.idx([/prio|urgen|class/i]), v: t.idx([/visit|minutes|duration|time.*site|_min$/i]), a: t.idx([/open.*from|from|earliest/i]), b: t.idx([/open.*to|until|latest|^to$|clos/i]), j: t.idx([/^(job|work|task|desc)/i]) };
      const miss = [["site", i.n], ["latitude", i.la], ["longitude", i.lo], ["visit_min", i.v]].filter((x) => x[1] < 0).map((x) => x[0]); if (miss.length) ctx.fail(`${f.name} lacks: ${miss.join(", ")}.`, [{ what: "Columns", how: "site, latitude, longitude, priority, visit_min, open_from, open_to, job. Found: " + t.headers.join(", ") }]);
      t.rows.forEach((x) => { const la = TK.num(x[i.la]), lo = TK.num(x[i.lo]), v = TK.num(x[i.v]); if (!(Math.abs(la) <= 90) || !(Math.abs(lo) <= 180) || !(v >= 0)) { bad++; return; } const a = i.a < 0 ? NaN : clock(x[i.a]), b = i.b < 0 ? NaN : clock(x[i.b]), p = i.p < 0 ? NaN : TK.num(x[i.p]); s.push({ id: String(x[i.n]).trim(), la, lo, pr: Number.isFinite(p) ? p : 9, vis: v, open: Number.isFinite(a) ? a : 0, close: Number.isFinite(b) ? b : 1440, win: Number.isFinite(a) || Number.isFinite(b), job: i.j < 0 ? "" : String(x[i.j]).trim() }); });
    }
    if (s.length < 2) ctx.fail("No row has coordinates and minutes on site.", [{ what: "Rows", how: "Latitude and longitude in degrees, visit_min as a number." }]);
    if (s.length > 251) ctx.fail(`${s.length - 1} sites are too many for one day in a browser.`, [{ what: "Jobs", how: "Load 250 or fewer: one day, or one region at a time." }]);
    const M = { s, start, end, pace: 60 / o.speed, d: s.map((a) => s.map((b) => (a === b ? 0 : TK.haversine(a.la, a.lo, b.la, b.lo) * o.factor))) };
    ctx.step(0, bad ? "warn" : "ok", `${s.length - 1} sites read${bad ? `, ${bad} rows without a place or a visit time left out` : ""}`);
    let routes = TK.range(K).map(() => []), left = []; const even = o.aim === "even", pr = TK.uniq(s.slice(1).map((x) => x.pr)).sort((a, b) => a - b);
    pr.forEach((p) => { left = left.concat(insert(routes, s.map((x, i) => i).filter((i) => i && s[i].pr === p), M, even)); });
    ctx.step(1, "ok", `${s.length - 1 - left.length} sites placed by nearest insertion, most urgent first`);
    routes = routes.map((r) => untangle(r, M)); if (left.length) { left = insert(routes, left, M, even); routes = routes.map((r) => untangle(r, M)); }
    const plan = routes.map((r, k) => Object.assign(walk(r, M), { ids: r, k })), km = TK.sum(plan.map((r) => r.km)), served = [].concat(...routes).sort((a, b) => a - b);
    ctx.step(2, left.length ? "warn" : "ok", `${TK.fmt(km, 1)} km after untangling${left.length ? `; ${left.length} do not fit in the day` : ""}`);
    /* the same sites in the order of the list, dealt out in equal blocks */
    const size = Math.ceil(served.length / K) || 1, listed = TK.range(K).map((k) => walk(served.slice(k * size, (k + 1) * size), M)), lkm = TK.sum(listed.map((r) => r.km));
    ctx.step(3, "ok", `the listed order takes ${TK.fmt(lkm, 1)} km`);
    return { M, plan, used: plan.filter((r) => r.ids.length), left, km, served, lkm, llate: TK.sum(listed.map((r) => r.late)), lback: Math.max(...listed.map((r) => r.back)), back: Math.max(...plan.map((r) => r.back)), K, even, speed: o.speed, factor: o.factor, end };
  }
  const row = (res) => res.plan.flatMap((r) => r.st.map((q, j) => { const s = res.M.s[q.i]; return [r.k + 1, j + 1, s.id, s.pr === 9 ? "" : s.pr, s.job, hm(q.arr), hm(q.go), hm(q.out), Math.round(q.d * 10) / 10, s.win ? `${hm(s.open)} to ${hm(s.close)}` : ""]; })), head = ["team", "stop", "site", "priority", "job", "arrive", "start_work", "leave", "km_from_last", "opening"];
  /* own picture: the map with one coloured line per team */
  function mapSvg(res, only) {
    const w = 940, h = 540, pad = 38, S = res.M.s, la0 = Math.min(...S.map((x) => x.la)), la1 = Math.max(...S.map((x) => x.la)), lo0 = Math.min(...S.map((x) => x.lo)), lo1 = Math.max(...S.map((x) => x.lo)), kx = Math.cos(((la0 + la1) * Math.PI) / 360), sc = Math.min((w - 2 * pad) / ((lo1 - lo0) * kx || 0.01), (h - 2 * pad - 28) / (la1 - la0 || 0.01)), ox = (w - (lo1 - lo0) * kx * sc) / 2, oy = (h - 28 - (la1 - la0) * sc) / 2, X = (x) => ox + (x.lo - lo0) * kx * sc, Y = (x) => h - 28 - oy - (x.la - la0) * sc; let g = `<rect width="${w}" height="${h - 28}" rx="10" fill="var(--mapbg)"/>`;
    const dim = (k) => (only !== undefined && only !== k ? 0.14 : 1);
    res.used.forEach((r) => { const c = TEAM[r.k % TEAM.length], p = [0, ...r.ids, 0].map((i) => S[i]); g += `<g opacity="${dim(r.k)}"><path d="M${p.map((q) => `${X(q).toFixed(1)},${Y(q).toFixed(1)}`).join("L")}" fill="none" stroke="${c}" stroke-width="3" stroke-linejoin="round" opacity=".75"/>`; p.slice(1).forEach((q, i) => { const a = p[i], dx = X(q) - X(a), dy = Y(q) - Y(a), L = Math.hypot(dx, dy); if (L < 60) return; const mx = X(a) + dx * 0.55, my = Y(a) + dy * 0.55, ang = (Math.atan2(dy, dx) * 180) / Math.PI; g += `<path d="M-6,-5 L6,0 L-6,5 Z" fill="${c}" transform="translate(${mx.toFixed(1)},${my.toFixed(1)}) rotate(${ang.toFixed(1)})"/>`; }); g += "</g>"; });
    const boxes = [], lab = (q, t) => { const tw = TK.viz.tw(t, 12) + 2; for (const [dx, dy, an] of [[14, 4, "start"], [-14, 4, "end"], [0, 26, "middle"], [0, -17, "middle"]]) { const x = X(q) + dx, x0 = an === "start" ? x : an === "end" ? x - tw : x - tw / 2, y = Y(q) + dy; if (x0 < 2 || x0 + tw > w - 2 || boxes.some((b) => x0 < b[2] && x0 + tw > b[0] && y - 11 < b[3] && y + 3 > b[1])) continue; boxes.push([x0, y - 11, x0 + tw, y + 3]); return `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" text-anchor="${an}" class="vs" fill="var(--ink)">${TK.esc(t)}</text>`; } return ""; };
    S.forEach((q) => boxes.push([X(q) - 11, Y(q) - 11, X(q) + 11, Y(q) + 11]));
    res.used.forEach((r) => { g += `<g opacity="${dim(r.k)}">`; r.ids.forEach((i, j) => { const q = S[i]; g += `<circle cx="${X(q).toFixed(1)}" cy="${Y(q).toFixed(1)}" r="11" fill="${TEAM[r.k % TEAM.length]}" stroke="${q.pr === 1 ? "var(--ink)" : "var(--surface)"}" stroke-width="${q.pr === 1 ? 3 : 1.5}"><title>${TK.esc(`${q.id}, team ${r.k + 1}, arrive ${hm(r.st[j].arr)}`)}</title></circle><text x="${X(q).toFixed(1)}" y="${(Y(q) + 4.5).toFixed(1)}" text-anchor="middle" class="vb">${j + 1}</text>${lab(q, q.id)}`; }); g += "</g>"; });
    res.left.forEach((i) => { const q = S[i]; g += `<path d="M${(X(q) - 7).toFixed(1)},${(Y(q) - 7).toFixed(1)} l14,14 m0,-14 l-14,14" stroke="var(--red)" stroke-width="3.5"/>${lab(q, q.id)}`; });
    const d = S[0]; g += `<rect x="${(X(d) - 10).toFixed(1)}" y="${(Y(d) - 10).toFixed(1)}" width="20" height="20" rx="3" fill="var(--ink)" stroke="var(--surface)" stroke-width="2"/><text x="${X(d).toFixed(1)}" y="${(Y(d) + 28).toFixed(1)}" text-anchor="middle" class="vl">start</text>`;
    const px = sc / 111.2, kb = [0.5, 1, 2, 5, 10, 20, 50, 100, 200].find((k) => k * px > 70) || 500; g += `<line x1="${w - 16 - kb * px}" x2="${w - 16}" y1="${h - 42}" y2="${h - 42}" stroke="var(--ink)" stroke-width="2"/><text x="${w - 16}" y="${h - 48}" text-anchor="end" class="vs">${kb} km as the crow flies</text>`;
    let lx = 2; res.used.forEach((r) => { const t = `team ${r.k + 1}`; g += `<rect x="${lx}" y="${h - 16}" width="13" height="13" rx="3" fill="${TEAM[r.k % TEAM.length]}"/><text x="${lx + 18}" y="${h - 5}" class="vs">${t}</text>`; lx += 74; }); g += `<circle cx="${lx + 8}" cy="${h - 10}" r="6" fill="none" stroke="var(--ink)" stroke-width="3"/><text x="${lx + 20}" y="${h - 5}" class="vs">priority 1</text>`; if (res.left.length) g += `<path d="M${lx + 96},${h - 16} l11,11 m0,-11 l-11,11" stroke="var(--red)" stroke-width="3"/><text x="${lx + 113}" y="${h - 5}" class="vs">does not fit in the day</text>`;
    return TK.viz.svg(w, h, g);
  }
  function daySvg(res) {
    const w = 960, L = 84, rh = 62, T = 24, a = Math.floor(res.M.start / 60) * 60, b = Math.ceil(Math.max(res.end, res.back) / 60) * 60, X = (m) => L + ((w - L - 12) * (m - a)) / (b - a), h = T + res.used.length * rh + 20; let g = "";
    for (let m = a; m <= b; m += 60) g += `<line x1="${X(m)}" x2="${X(m)}" y1="${T - 6}" y2="${h - 18}" stroke="var(--line)"/><text x="${X(m)}" y="12" text-anchor="${m === b ? "end" : "middle"}" class="vs">${hm(m)}</text>`;
    res.used.forEach((r, j) => { const y = T + j * rh + 8, c = TEAM[r.k % TEAM.length]; g += `<text x="0" y="${y + 14}" class="vl">Team ${r.k + 1}</text><text x="0" y="${y + 30}" class="vs">${TK.fmt(r.km, 0)} km</text><line x1="${X(res.M.start)}" x2="${X(r.back)}" y1="${y + 15}" y2="${y + 15}" stroke="${c}" stroke-width="3" stroke-dasharray="3 4"/>`; r.st.forEach((q, k) => { const s = res.M.s[q.i], x = X(q.go), bw = Math.max(3, X(q.out) - x); if (q.go - q.arr > 1) g += `<rect x="${X(q.arr).toFixed(1)}" y="${y + 9}" width="${(x - X(q.arr)).toFixed(1)}" height="12" fill="var(--soft)" stroke="var(--muted)" stroke-dasharray="2 2"><title>waits ${Math.round(q.go - q.arr)} min for the site to open</title></rect>`; g += `<rect x="${x.toFixed(1)}" y="${y}" width="${bw.toFixed(1)}" height="30" rx="4" fill="${c}"><title>${TK.esc(`${s.id}: ${hm(q.go)} to ${hm(q.out)}`)}</title></rect>${bw > 16 ? `<text x="${(x + bw / 2).toFixed(1)}" y="${y + 20}" text-anchor="middle" class="vb">${k + 1}</text>` : ""}${bw > 30 ? `<text x="${(x + bw / 2).toFixed(1)}" y="${y + 44}" text-anchor="middle" class="vs">${TK.esc(TK.viz.fit(s.id, 12, false, bw + 12))}</text>` : ""}`; }); });
    g += `<line x1="${X(res.end)}" x2="${X(res.end)}" y1="${T - 6}" y2="${h - 18}" stroke="var(--red)" stroke-width="2.5"/>`; return TK.viz.svg(w, h, g);
  }
  const kml = (res) => { const f = (q) => `${q.lo},${q.la},0`, S = res.M.s, C = ["ff2b3a1b", "ff087ac9", "ffd86f2e", "ff2c32c8", "ffc64169", "ff377f1a", "ff8c8705", "ff73655b"]; return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>Field routes</name>` + res.used.map((r) => `<Folder><name>Team ${r.k + 1}</name><Placemark><name>Route of team ${r.k + 1}</name><Style><LineStyle><color>${C[r.k % 8]}</color><width>4</width></LineStyle></Style><LineString><coordinates>${[0, ...r.ids, 0].map((i) => f(S[i])).join(" ")}</coordinates></LineString></Placemark>` + r.st.map((q, j) => `<Placemark><name>${j + 1}. ${TK.xmlEsc(S[q.i].id)}</name><description>Arrive ${hm(q.arr)}, leave ${hm(q.out)}</description><Point><coordinates>${f(S[q.i])}</coordinates></Point></Placemark>`).join("") + "</Folder>").join("") + "</Document></kml>"; };
  const basis = (res) => `Distance is the straight line × ${TK.fmt(res.factor, 2)}, driven at ${TK.fmt(res.speed, 0)} km/h. It is not a road map.`;
  TK.tool({
    code: "PT-09", name: "Field Route", cat: "Daily patrol",
    value: "Turns a day's list of site visits into a route for each team, with arrival times that respect priority, opening hours and the end of the working day.",
    who: "For field coordinators who send several teams out every morning.",
    intro: "Load the visits and say where the teams start. The result is compared with driving the same sites in the order of your list, so you can see what the planning is worth.",
    inputs: [
      { id: "sites", name: "Visits of the day", get: "field service system or your own sheet", fmt: "CSV or Excel: site, latitude, longitude, priority (1 is most urgent), minutes on site, open from, open to, job", accept: ".csv,.xlsx,.txt" },
      { id: "lat", name: "Start latitude", get: "", fmt: "Depot or office. Every team starts and ends here.", field: { value: -2.14, min: -90, max: 90, step: "any", unit: "degrees", sample: true } },
      { id: "lon", name: "Start longitude", get: "", fmt: "East is positive.", field: { value: 30.02, min: -180, max: 180, step: "any", unit: "degrees", sample: true } },
      { id: "teams", name: "Teams", get: "", fmt: "Teams that are free today.", field: { value: 3, min: 1, max: 20, step: 1, sample: true } },
      { id: "start", name: "Day starts", get: "", fmt: "Leaving the depot.", field: { type: "text", value: "08:00", sample: true } },
      { id: "end", name: "Day ends", get: "", fmt: "Back at the depot.", field: { type: "text", value: "17:00", sample: true } },
      { id: "speed", name: "Average speed", get: "", fmt: "Door to door, traffic included.", field: { value: 32, min: 1, step: "any", unit: "km/h", sample: true } },
      { id: "factor", name: "Road factor", get: "", fmt: "Road distance ÷ straight line. Measure it on a few trips you know.", field: { value: 1.35, min: 1, step: "any", sample: true } },
      { id: "aim", name: "Aim", get: "", fmt: "What decides where a site goes.", choice: [["km", "fewest kilometres"], ["even", "teams back at similar times"]] },
    ],
    steps: ["Read the visits", "Place each site", "Untangle the routes", "Compare with the list"],
    miss: "Sites without coordinates or minutes on site are left out and counted. A site without opening hours can be visited at any time of the day.",
    limits: ["Distances are straight lines times your road factor. Rivers, hills and one-way streets are not known.", "The method finds good routes quickly, not the proven best ones.", "A site that does not fit in the day is listed and stays unplanned; urgent sites are placed first."],
    sources: ["Nearest insertion: the open site closest to a place already on a route is put in where it costs least. 2-opt: a stretch of a route is driven the other way round whenever that saves kilometres and keeps every opening time."],
    seo: "Plan site visits for several field teams: routes with arrival times, opening hours and priorities, compared with driving the list as it stands.",
    sample, run, useTz: false,
    facts: (r) => ({ served: r.served.length, left_out: r.left.map((i) => r.M.s[i].id).sort().join(" "), km: r.km, listed_km: r.lkm, listed_missed: r.llate, routes: r.plan.map((p) => p.ids.map((i) => r.M.s[i].id).join(">")).join(" | "), last_back: hm(r.back), waiting_min: TK.sum(r.plan.map((p) => p.wait)) }),
    verdict: (r) => { if (!r.served.length) return `None of the ${r.left.length} site${r.left.length === 1 ? "" : "s"} can be reached, finished and left before ${hm(r.end)}. Check the starting point, the speed and the length of the day.`; const n = r.used.length, cut = 1 - r.km / r.lkm; return `<b>${r.served.length} site${r.served.length === 1 ? "" : "s"}</b> in ${TK.fmt(r.km, 0)} km with ${n} team${n === 1 ? "" : "s"}, the last one back at ${hm(r.back)}. ${cut > 0.005 ? `Driven in the order of the list they would take ${TK.fmt(r.lkm, 0)} km, so the plan saves <b>${TK.pct(cut, 0)}</b>` : "The order of your list is as short"}${r.llate ? ` and keeps ${r.llate} opening time${r.llate === 1 ? "" : "s"} that the list would miss` : ""}. ${r.left.length ? `<b>${r.left.length} ${r.left.length === 1 ? "site does" : "sites do"} not fit</b>: ${r.left.slice(0, 6).map((i) => r.M.s[i].id).join(", ")}${r.left.length > 6 ? " and others" : ""}.` : "Every site fits in the day."}${n < r.K ? ` ${r.K - n} team${r.K - n === 1 ? " is" : "s are"} not needed.` : ""}`; },
    render(res, el) {
      const work = TK.sum(res.served.map((i) => res.M.s[i].vis)), drive = res.km * res.M.pace;
      el.append(TK.ui.tiles([{ k: "Sites planned", v: String(res.served.length), d: res.left.length ? `${res.left.length} do not fit` : "all of them", state: res.left.length ? "bad" : "good" }, { k: "Kilometres", v: TK.fmt(res.km, 0), d: `${TK.fmt(res.lkm, 0)} in the order of the list`, state: res.km < res.lkm ? "good" : "info" }, { k: "Last team back", v: hm(res.back), d: `day ends ${hm(res.end)}`, state: "info" }, { k: "Time on sites", v: TK.pct(work / (work + drive), 0), d: `${TK.fmt(drive / 60, 1)} hours of driving in all`, state: "info" }]));
      const pic = TK.h("div.vizbox"), bt = TK.h("div.pt9", [["All teams", undefined]].concat(res.used.map((r) => [`Team ${r.k + 1}`, r.k])).map(([t, k]) => TK.h("button.btn.small", { type: "button", "aria-pressed": k === undefined ? "true" : "false", onclick: (e) => { bt.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === e.currentTarget)); pic.innerHTML = mapSvg(res, k); } }, t))); pic.innerHTML = mapSvg(res);
      el.append(TK.ui.card("The routes", TK.h("div", bt, pic), { svg: mapSvg(res), png: "field_routes", note: basis(res) }));
      if (res.used.length) { const d = daySvg(res); el.append(TK.ui.card("The day of each team", d, { svg: d, png: "team_days", src: "blocks: on site; dashes: driving; pale: waiting for a site to open; red line: end of the day" })); }
      el.append(TK.ui.card("Stops and times", TK.ui.table(["Team", "Stop", "Site", "Priority", "Job", "Arrive", "Start work", "Leave", "Km", "Open"], row(res), { max: 30, dec: 1 })));
      if (res.left.length) el.append(TK.ui.card("Not planned today", TK.ui.table(["Site", "Priority", "Minutes on site", "Open", "Job"], res.left.map((i) => { const s = res.M.s[i]; return [s.id, s.pr === 9 ? "" : s.pr, s.vis, s.win ? `${hm(s.open)} to ${hm(s.close)}` : "all day", s.job]; })), { note: "No free place was left on any route that keeps the opening times and the end of the day. Another team, a longer day or tomorrow would take them." }));
    },
    css: `.pt9{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 10px}.pt9 [aria-pressed=true]{background:var(--ink);color:var(--bg);border-color:var(--ink)}`,
    deliver: [
      { name: "Team_sheets", fmt: ["pdf", "docx"], desc: "The map and one stop list per team with arrival times, ready to hand out.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Field routes", subtitle: `${res.served.length} sites, ${TK.fmt(res.km, 0)} km, ${res.used.length} teams`, meta: TK.reportMeta(ctx), blocks: [{ svg: mapSvg(res), caption: basis(res) }].concat(res.used.flatMap((r) => [{ h: `Team ${r.k + 1}: ${TK.fmt(r.km, 0)} km, back at ${hm(r.back)}` }, { table: { headers: ["Stop", "Site", "Job", "Arrive", "Start work", "Leave", "Open"], rows: row(res).filter((x) => x[0] === r.k + 1).map((x) => [x[1], x[2], x[4], x[5], x[6], x[7], x[9]]) } }]), res.left.length ? [{ h: "Not planned today" }, { bullets: res.left.map((i) => `${res.M.s[i].id} (${res.M.s[i].vis} min) ${res.M.s[i].job}`) }] : []) }, fmt) },
      { name: "Route_plan", fmt: ["xlsx", "csv"], desc: "Every stop with team, order, times and kilometres.", make: (res, fmt) => (fmt === "csv" ? TK.csv.stringify(head, row(res)) : TK.xlsx.write([{ name: "Stops", headers: head, rows: row(res) }, { name: "Teams", headers: ["team", "sites", "km", "back", "waiting_min"], rows: res.plan.map((r) => [r.k + 1, r.ids.length, Math.round(r.km * 10) / 10, r.ids.length ? hm(r.back) : "", Math.round(r.wait)]) }])) },
      { name: "Routes_for_a_map", fmt: ["kml"], desc: "Lines and stops to open in a map viewer on a phone.", make: (res) => kml(res) },
    ],
    money: { terms: [{ id: "a", label: "Kilometres saved in a day", auto: (r) => Math.max(0, r.lkm - r.km) }, { id: "b", label: "Cost of one kilometre", unit: "your currency", ph: "your figure" }, { id: "c", label: "Working days in a year", ph: "e.g. 250" }], ops: ["×", "×"], expr: "a*b*c", result: "Driving cost saved in a year" },
    tech: ["The morning dispatch of preventive and repair visits", "Checking whether two teams could do the work of three", "Fitting an urgent site into a day that is already planned"],
  });
})();
