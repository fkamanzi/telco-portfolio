/* CDR-02 Home Anchor */
(function () {
  const MIN = 60000, H = 3600000, DAY = 24 * H, R = 6371008.8, rad = Math.PI / 180;
  const dist = (a, b) => { const x = (b.lo - a.lo) * rad * Math.cos(((a.la + b.la) / 2) * rad), y = (b.la - a.la) * rad; return R * Math.hypot(x, y); };
  const ZN = [["Kite Hill", -2.06, 29.95, 8, 61], ["Mill Road", -1.93, 29.90, 7, 48], ["Centre", -1.98, 30.09, 12, 32], ["East Gate", -1.96, 30.24, 8, 56], ["Riverside", -2.11, 30.14, 7, 39], ["Plateau", -1.84, 30.03, 8, 52], ["Tea Valley", -1.80, 30.20, 6, 44], ["Industrial Park", -2.09, 30.29, 6, 11], ["South Farms", -2.17, 30.01, 4, 27]];
  /* sample: 28 nights of cell events from 430 made-up subscribers; one zone is under-seen, some people have too few nights */
  function sample() {
    const r = TK.rng(5202), cells = [], by = {}, rows = [], T0 = Date.UTC(2026, 9, 5);
    ZN.forEach(([z, la, lo, n], i) => { by[z] = []; for (let c = 0; c < n; c++) { const q = [la + r.norm(0, 0.014), lo + r.norm(0, 0.016)], id = `S${201 + i}-${c + 1}`; by[z].push([id, ...q]); cells.push([id, z, q[0].toFixed(5), q[1].toFixed(5)].join(",")); } });
    const pick = (W) => { let q = r() * TK.sum(W.map((x) => x[1])); for (const [z, w] of W) { q -= w; if (q <= 0) return z; } return W[0][0]; }, near = (z, c) => by[z].slice().sort((a, b) => Math.hypot(a[1] - c[1], a[2] - c[2]) - Math.hypot(b[1] - c[1], b[2] - c[2]))[1];
    const HW = ZN.map(([z, , , , p]) => [z, z === "Tea Valley" ? p * 0.35 : p]), DW = [["Centre", 46], ["Industrial Park", 21], ["East Gate", 9], ["Plateau", 8], ["Riverside", 6], ["Mill Road", 5], ["Kite Hill", 5]];
    for (let i = 0; i < 430; i++) {
      const id = "h" + TK.hash32("anchor" + i).toString(16).padStart(8, "0"), hz = pick(HW), h1 = r.pick(by[hz]), h2 = near(hz, h1), works = r() < 0.7, wz = pick(DW), w1 = r.pick(by[wz]), moved = r() < 0.05 ? r.pick(by[pick(HW)]) : null, short = r() < 0.13, quiet = short ? 0.2 : 0.5 + r() * 0.45, shift = works && r() < 0.05;
      for (let d = 0; d < 28; d++) {
        const D = T0 + d * DAY, wd = new Date(D).getUTCDay(), home = moved && d >= 15 ? moved : r() < 0.22 ? h2 : h1, put = (h, c) => rows.push([id, TK.fmtTime(D + h * H, { noZone: true, sec: true }), c[0]]);
        if (r() < quiet) put(22 + r() * 7.8, shift && wd % 6 ? w1 : r() < 0.06 ? r.pick(by[pick(HW)]) : home);
        if (r() < quiet) put(9.2 + r() * 6.5, wd % 6 && works && !shift ? (r() < 0.1 ? r.pick(by.Centre) : w1) : home);
      }
    }
    rows.sort((a, b) => (a[1] < b[1] ? -1 : 1));
    return { events: [{ name: "cell_events_28_nights.csv", data: "subscriber_hash,time,cell\n" + rows.map((x) => x.join(",")).join("\n") }], cells: [{ name: "cells_and_zones.csv", data: "cell,zone,lat,lon\n" + cells.join("\n") }], pop: [{ name: "reference_population.csv", data: "zone,population\n" + ZN.map(([z, , , , p]) => `${z},${p * 1000}`).join("\n") }] };
  }
  /* density clustering of one person's points: w = Map(cell, number of nights). Returns the cluster seen on most nights and its main cell */
  function anchor(seen, cell, eps, minPts, minDays) {
    const c = [...seen.keys()], n = c.length, g = c.map((x) => cell.get(x)), w = c.map((x) => seen.get(x).size), near = c.map((_, i) => TK.range(n).filter((j) => dist(g[i], g[j]) <= eps)), core = c.map((_, i) => TK.sum(near[i].map((j) => w[j])) >= minPts), cl = new Array(n).fill(-1); let k = 0;
    for (let i = 0; i < n; i++) { if (!core[i] || cl[i] >= 0) continue; const q = [i]; cl[i] = k; while (q.length) { const a = q.pop(); near[a].forEach((b) => { if (core[b] && cl[b] < 0) { cl[b] = k; q.push(b); } }); } k++; }
    for (let i = 0; i < n; i++) if (cl[i] < 0) { let best = Infinity; near[i].forEach((j) => { const d = dist(g[i], g[j]); if (core[j] && d < best) { best = d; cl[i] = cl[j]; } }); }   // edge points join the nearest dense point
    let win = null; for (let q = 0; q < k; q++) { const ix = TK.range(n).filter((i) => cl[i] === q), days = new Set(); ix.forEach((i) => seen.get(c[i]).forEach((d) => days.add(d))); const main = ix.sort((a, b) => w[b] - w[a] || (c[a] < c[b] ? -1 : 1))[0]; if (!win || days.size > win.days || (days.size === win.days && c[main] < win.cell)) win = { days: days.size, cell: c[main] }; }
    return win && win.days >= minDays ? win : null;
  }
  async function run(ctx) {
    const o = ctx.opts; [["n0", "Night starts"], ["n1", "Night ends"], ["d0", "Day starts"], ["d1", "Day ends"], ["nights", "Fewest nights for a home"], ["days", "Fewest days for a day place"], ["eps", "Radius of one place"], ["pts", "Points that make a place"], ["k", "Smallest group shown"]].forEach(([k, n]) => { if (!Number.isFinite(o[k])) ctx.fail(`The setting "${n}" is empty.`, [{ what: n, how: "Put in a number." }]); });
    ctx.step(0, "run"); if (!ctx.files.events.length || !ctx.files.cells.length) ctx.fail("Cell events and the cell list are both needed.", [{ what: "Cell events", how: "Hashed subscriber, time and cell, for about four weeks." }, { what: "Cell list", how: "cell, zone, lat, lon" }]);
    const cell = new Map(), Z = new Map();
    for (const f of ctx.files.cells) { const t = await f.table(), c = t.idx([/^cell/i, /sector|cgi/i]), z = t.idx([/^zone/i, /district|area|ward|region/i]), la = t.idx([/^lat/i]), lo = t.idx([/^(lon|lng)/i]); if (Math.min(c, z, la, lo) < 0) ctx.fail(`${f.name} needs cell, zone, lat and lon.`, [{ what: "Columns found", how: t.headers.join(", ") }]); t.rows.forEach((x) => { const q = { z: String(x[z]).trim(), la: TK.num(x[la]), lo: TK.num(x[lo]) }; if (q.z && Number.isFinite(q.la) && Number.isFinite(q.lo)) cell.set(String(x[c]).trim(), q); }); }
    TK.groupBy([...cell.values()], (x) => x.z).forEach((v, z) => Z.set(z, { z, la: TK.mean(v.map((x) => x.la)), lo: TK.mean(v.map((x) => x.lo)), home: 0, day: 0, pop: NaN }));
    const inside = (h, a, b) => (a <= b ? h >= a && h < b : h >= a || h < b), subs = new Map(), off = TK.time.defaultOffset * MIN, nightsSeen = new Set(); let n = 0, skip = 0;
    for (const f of ctx.files.events) {
      const t = await f.table(), s = t.idx([/subscriber|imsi|msisdn|hash|user/i, /^id$/i]), at = t.idx([/time|date|stamp/i]), c = t.idx([/cell|sector|cgi/i]); if (Math.min(s, at, c) < 0) ctx.fail(`${f.name} needs a subscriber, a time and a cell column.`, [{ what: "Columns found", how: t.headers.join(", ") }]);
      t.rows.forEach((x) => {
        const cn = String(x[c]).trim(), w = TK.parseTime(x[at]) + off; if (!cell.has(cn) || !Number.isFinite(w)) { skip++; return; } n++; const id = String(x[s]).trim(), h = (w % DAY) / H; let e = subs.get(id); if (!e) subs.set(id, (e = { N: new Map(), D: new Map() })); const add = (m, d) => { let q = m.get(cn); if (!q) m.set(cn, (q = new Set())); q.add(d); };
        if (inside(h, o.n0, o.n1)) { const d = Math.floor((w - (o.n0 > o.n1 ? o.n1 * H : 0)) / DAY); nightsSeen.add(d); add(e.N, d); }
        const wd = new Date(w).getUTCDay(); if (wd % 6 && inside(h, o.d0, o.d1)) add(e.D, Math.floor(w / DAY));
      });
    }
    if (!n) ctx.fail("No event could be placed on the cell list.", [{ what: "Cell names", how: "Use the same names in both files." }]);
    ctx.step(0, skip ? "warn" : "ok", `${TK.fmt(n)} events, ${TK.fmt(subs.size)} subscribers, ${nightsSeen.size} nights${skip ? `; ${TK.fmt(skip)} rows left out (unknown cell or time)` : ""}`);
    if (nightsSeen.size < o.nights) ctx.fail(`The file covers ${nightsSeen.size} nights, and a home needs ${o.nights}.`, [{ what: "More nights", how: "Load about four weeks of events, or lower the number of nights a home needs." }]);
    const k = o.k; let homes = 0, days = 0, both = 0; const far = [], pair = new Map(), why = { none: 0, few: 0 };
    subs.forEach((e) => {
      TK.mask.count++; const h = anchor(e.N, cell, o.eps, o.pts, o.nights), d = anchor(e.D, cell, o.eps, o.pts, o.days);
      if (h) { homes++; Z.get(cell.get(h.cell).z).home++; } else { const all = new Set(); e.N.forEach((s) => s.forEach((x) => all.add(x))); why[all.size < o.nights ? "few" : "none"]++; }
      if (d) { days++; Z.get(cell.get(d.cell).z).day++; }
      if (h && d) { both++; far.push(dist(cell.get(h.cell), cell.get(d.cell)) / 1000); const k = cell.get(h.cell).z + "\u0001" + cell.get(d.cell).z; pair.set(k, (pair.get(k) || 0) + 1); }
    });
    ctx.step(1, homes ? "ok" : "bad", `${TK.fmt(homes)} homes; ${cnt(why.few, k)} people seen on fewer than ${o.nights} nights, ${cnt(why.none, k)} without one steady place`); ctx.step(2, "ok", `${TK.fmt(days)} day places`);
    const zones = [...Z.values()]; let hasPop = false;
    for (const f of ctx.files.pop || []) { const t = await f.table(), z = t.idx([/zone|district|area|ward|region/i]), p = t.idx([/pop|people|inhab|resid/i]); if (z < 0 || p < 0) ctx.fail(`${f.name} needs the columns zone and population.`, [{ what: "Columns found", how: t.headers.join(", ") }]); t.rows.forEach((x) => { const q = Z.get(String(x[z]).trim()); if (q) { q.pop = TK.num(x[p]); hasPop = true; } }); }
    const ok = zones.filter((z) => z.pop > 0), P = TK.sum(ok.map((z) => z.pop)), HP = TK.sum(ok.map((z) => z.home)); ok.forEach((z) => { z.ps = z.pop / P; z.hs = z.home / HP; z.ix = z.hs / z.ps; });
    zones.forEach((z) => { z.hShow = z.home >= k; z.dShow = z.day >= k; }); zones.sort((a, b) => b.home - a.home || (a.z < b.z ? -1 : 1));
    const seen = ok.filter((z) => z.hShow).sort((a, b) => a.ix - b.ix), lines = [...pair].filter(([q, v]) => v >= k && q.split("\u0001")[0] !== q.split("\u0001")[1]).map(([q, v]) => ({ a: q.split("\u0001")[0], b: q.split("\u0001")[1], v })).sort((a, b) => b.v - a.v);
    ctx.step(3, "ok", hasPop ? `${ok.length} zones compared with your population` : "no population file: counts only");
    return { zones, lines, subs: subs.size, homes, days, both, none: subs.size - homes, why, nights: nightsSeen.size, med: TK.median(far), hasPop, under: seen[0] || null, over: seen[seen.length - 1] || null, k, minN: o.nights, eps: o.eps, topDay: zones.filter((z) => z.dShow).sort((a, b) => b.day - a.day || (a.z < b.z ? -1 : 1))[0] || null, hid: zones.filter((z) => (z.home && !z.hShow) || (z.day && !z.dShow)).length };
  }
  /* own picture: every zone is a coin, night half and day half, sized by people */
  function coins(res) {
    const w = 940, Z = res.zones, la = Z.map((z) => z.la), lo = Z.map((z) => z.lo), kx = Math.cos(TK.mean(la) * rad), a0 = Math.min(...la), a1 = Math.max(...la), b0 = Math.min(...lo), b1 = Math.max(...lo), sc = Math.min(700 / Math.max(1e-6, (b1 - b0) * kx), 420 / Math.max(1e-6, a1 - a0)), h = Math.round((a1 - a0) * sc) + 190, X = (z) => w / 2 + (z.lo - (b0 + b1) / 2) * kx * sc, Y = (z) => h / 2 - 8 - (z.la - (a0 + a1) / 2) * sc, mx = Math.max(1, ...Z.map((z) => Math.max(z.hShow ? z.home : 0, z.dShow ? z.day : 0))), rr = (v) => 10 + 44 * Math.sqrt(v / mx), by = new Map(Z.map((z) => [z.z, z])); let s = `<rect width="${w}" height="${h}" rx="10" fill="var(--soft)" opacity=".55"/>`;
    const ml = res.lines.length ? res.lines[0].v : 1; res.lines.slice(0, 18).forEach((l) => { const a = by.get(l.a), b = by.get(l.b); s += `<line x1="${X(a).toFixed(1)}" y1="${Y(a).toFixed(1)}" x2="${X(b).toFixed(1)}" y2="${Y(b).toFixed(1)}" stroke="var(--muted)" stroke-width="${(1 + (6 * l.v) / ml).toFixed(1)}" stroke-dasharray="2 5" stroke-linecap="round" opacity=".6"><title>${TK.esc(`Home in ${l.a}, day in ${l.b}: ${l.v} people`)}</title></line>`; });
    Z.forEach((z) => {
      const x = X(z), y = Y(z), rh = z.hShow ? rr(z.home) : 8, rd = z.dShow ? rr(z.day) : 8, half = (r, side, c, on) => `<path d="M${x.toFixed(1)},${(y - r).toFixed(1)} A${r.toFixed(1)},${r.toFixed(1)} 0 0 ${side} ${x.toFixed(1)},${(y + r).toFixed(1)}Z" fill="${on ? c : "var(--surface)"}" stroke="${on ? "var(--surface)" : "var(--muted)"}" stroke-width="1.5"/>`;
      s += half(rh, 0, "var(--navy)", z.hShow) + half(rd, 1, "var(--amber)", z.dShow); if (rh > 24) s += `<text x="${x - rh / 2 - 1}" y="${y + 5}" text-anchor="middle" class="vb">${z.home}</text>`; if (rd > 24) s += `<text x="${x + rd / 2 + 1}" y="${y + 5}" text-anchor="middle" class="vb">${z.day}</text>`;
      const m = Math.max(rh, rd), tw = TK.viz.tw(z.z, 13, true) + 10; s += `<rect x="${x - tw / 2}" y="${y + m + 3}" width="${tw}" height="18" rx="9" fill="var(--surface)" opacity=".85"/><text x="${x}" y="${y + m + 17}" text-anchor="middle" class="vl">${TK.esc(z.z)}</text>`;
    });
    s += `<path d="M22,${h - 28} a8,8 0 0 0 0,16z" fill="var(--navy)"/><text x="28" y="${h - 15}" class="vs">people who sleep here</text><path d="M180,${h - 28} a8,8 0 0 1 0,16z" fill="var(--amber)"/><text x="194" y="${h - 15}" class="vs">people here on working days</text><line x1="380" x2="412" y1="${h - 20}" y2="${h - 20}" stroke="var(--muted)" stroke-width="4" stroke-dasharray="2 5" stroke-linecap="round"/><text x="420" y="${h - 15}" class="vs">home to day place, ${res.k} people or more</text>`;
    return TK.viz.svg(w, h, s);
  }
  function gaps(res) {
    const Z = res.zones.filter((z) => z.ix !== undefined && z.hShow).sort((a, b) => b.ix - a.ix), w = 940, L = 150, Rr = 170, mx = Math.max(...Z.map((z) => Math.max(z.ps, z.hs))) * 1.08, X = (v) => L + ((w - L - Rr) * v) / mx; let s = "", y = 30;
    TK.viz.nice(0, mx, 5).ticks.filter((t) => t <= mx).forEach((t) => { s += `<line x1="${X(t)}" x2="${X(t)}" y1="22" y2="${30 + Z.length * 34}" stroke="var(--line)"/><text x="${X(t)}" y="14" text-anchor="middle" class="vs">${TK.fmt(t * 100)} %</text>`; });
    Z.forEach((z) => { const c = z.ix < 0.8 ? "var(--red)" : z.ix > 1.25 ? "var(--amber)" : "var(--teal)"; s += `<text x="0" y="${y + 20}" class="vl">${TK.esc(TK.viz.fit(z.z, 13, true, L - 12))}</text><line x1="${X(z.ps)}" x2="${X(z.hs)}" y1="${y + 15}" y2="${y + 15}" stroke="${c}" stroke-width="4"/><rect x="${X(z.ps) - 6}" y="${y + 9}" width="12" height="12" fill="var(--surface)" stroke="var(--ink)" stroke-width="2"/><circle cx="${X(z.hs)}" cy="${y + 15}" r="7" fill="${c}"/><text x="${w - 4}" y="${y + 20}" text-anchor="end" class="vv">${TK.fmt(z.ix, 2)} × expected</text>`; y += 34; });
    s += `<rect x="${L}" y="${y + 8}" width="12" height="12" fill="var(--surface)" stroke="var(--ink)" stroke-width="2"/><text x="${L + 18}" y="${y + 19}" class="vs">share of your population</text><circle cx="${L + 196}" cy="${y + 14}" r="7" fill="var(--teal)"/><text x="${L + 208}" y="${y + 19}" class="vs">share of the homes found</text>`; return TK.viz.svg(w, y + 28, s);
  }
  const cnt = (v, k) => (v === 0 ? 0 : v < k ? `under ${k}` : v), HD = ["Zone", "Homes", "Day places", "Population", "Homes against population"], rowOf = (res, z) => [z.z, cnt(z.home, res.k), cnt(z.day, res.k), Number.isFinite(z.pop) ? z.pop : "not given", z.hShow && z.ix !== undefined ? `${TK.fmt(z.ix, 2)} × expected` : "not shown"];
  TK.tool({
    code: "CDR-02", name: "Home Anchor", cat: "Call record analysis",
    value: "Works out, for each hashed subscriber, the place where they sleep and the place where they spend the working day, and gives you the number of people per zone.",
    who: "For statistics offices, planners and analysts who need resident and daytime counts from phone records.",
    seo: "Estimate night-time and daytime population per zone from hashed cell events, using density clustering in metres and a k-anonymity rule. In your browser.",
    intro: "Load about four weeks of cell events and your cell list. Cells within walking distance of each other are read as one place, because a phone at rest often swaps between neighbours.",
    inputs: [
      { id: "events", name: "Cell events, about 28 nights", get: "call records, hashed with one key for the whole period", fmt: "CSV or Excel: hashed subscriber, time, cell", accept: ".csv,.xlsx,.txt" },
      { id: "cells", name: "Cell list with zones", get: "site database", fmt: "CSV or Excel: cell, zone, lat, lon", accept: ".csv,.xlsx,.txt" },
      { id: "pop", name: "Reference population", get: "census or your own estimate", fmt: "CSV or Excel: zone, population", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "nights", name: "Fewest nights for a home", get: "your rule", fmt: "Nights on which the place must be seen.", field: { value: 10, min: 1, step: 1, unit: "nights", sample: true } }, { id: "days", name: "Fewest days for a day place", get: "your rule", fmt: "Counted from Monday to Friday.", field: { value: 6, min: 1, step: 1, unit: "days", sample: true } },
      { id: "eps", name: "Radius of one place", get: "your rule", fmt: "Cells closer than this can belong to one place.", field: { value: 1200, min: 50, unit: "m", sample: true } }, { id: "pts", name: "Points that make a place", get: "your rule", fmt: "Night sightings within the radius that make it dense.", field: { value: 4, min: 1, step: 1, sample: true } },
      { id: "n0", name: "Night starts", get: "your rule", fmt: "Local hour.", field: { value: 22, min: 0, max: 24, unit: "h", sample: true } }, { id: "n1", name: "Night ends", get: "your rule", fmt: "Local hour, next morning.", field: { value: 6, min: 0, max: 24, unit: "h", sample: true } },
      { id: "d0", name: "Day starts", get: "your rule", fmt: "Local hour.", field: { value: 9, min: 0, max: 24, unit: "h", sample: true } }, { id: "d1", name: "Day ends", get: "your rule", fmt: "Local hour.", field: { value: 16, min: 0, max: 24, unit: "h", sample: true } },
      { id: "k", name: "Smallest group shown", get: "your privacy rule", fmt: "Smaller counts read \"under\" this number.", field: { value: 10, min: 2, step: 1, unit: "people", sample: true } },
    ],
    steps: ["Read the events", "Cluster the nights", "Cluster the working days", "Compare with the population"],
    miss: "Without a population file you still get counts per zone, and the comparison is left out. A file with fewer nights than a home needs stops the run.",
    limits: ["People who work at night are given the place where they work, since that is where the phone is after dark.", "Counts are phones of one operator. Turning them into residents needs your market share per zone, which this tool does not guess.", "A hash that changes every day or week breaks the clustering: use one key for the whole period and destroy it afterwards."],
    sources: [["Ester, Kriegel, Sander and Xu, 1996 (DBSCAN)", "https://aaai.org/papers/kdd96-037-a-density-based-algorithm-for-discovering-clusters-in-large-spatial-databases-with-noise/", "the density clustering used for each person's sightings"], ["United Nations, Handbook on the use of mobile phone data for official statistics", "https://unstats.un.org/bigdata/task-teams/mobile-phone/MPD%20Handbook%2020191004.pdf", "home and usual-place detection in statistics"]],
    sample, run,
    facts: (r) => ({ subscribers: r.subs, homes: r.homes, day_places: r.days, no_home_pct: (100 * r.none) / r.subs, seen_too_few_nights: r.why.few, median_km: r.med, homes_by_zone: r.zones.map((z) => `${z.z} ${z.home}`).join("; "), top_day_zone: r.topDay ? `${r.topDay.z} ${r.topDay.day}` : "none", least_seen: r.under ? r.under.z : "none", least_index: r.under ? r.under.ix : 0 }),
    verdict: (r) => `<b>${TK.fmt(r.homes)}</b> of ${TK.fmt(r.subs)} people have a home place; ${TK.pct(r.none / r.subs, 0)} have none that holds for ${r.minN} ${r.minN === 1 ? "night" : "nights"}. ${r.zones[0].hShow ? `Most sleep in <b>${r.zones[0].z}</b> (${r.zones[0].home})` : "No zone has enough homes to show"}${r.topDay ? `, and most spend the working day in <b>${r.topDay.z}</b> (${r.topDay.day})` : ""}. ${r.under && r.under.ix < 0.8 ? `${r.under.z} has only ${TK.fmt(r.under.ix, 2)} of the homes its population would give.` : r.hasPop ? "Homes follow your population figures closely in every zone shown." : ""}`,
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "People with a home place", v: TK.fmt(res.homes), d: `of ${TK.fmt(res.subs)}, over ${res.nights} nights`, state: "good" }, { k: "Without one", v: TK.pct(res.none / res.subs, 0), d: `${cnt(res.why.few, res.k)} seen too few nights, ${cnt(res.why.none, res.k)} not steady`, state: res.none / res.subs > 0.3 ? "warn" : "info" }, { k: "Home to day place", v: Number.isFinite(res.med) ? `${TK.fmt(res.med, 1)} km` : "not known", d: `middle value of ${TK.fmt(res.both)} people`, state: "info" }, { k: "Zones with a hidden count", v: String(res.hid), d: `groups under ${res.k}`, state: res.hid ? "warn" : "good" }]));
      const c = coins(res); el.append(TK.ui.card("Night and day in each zone", c, { svg: c, png: "night_and_day", src: "left half night, right half working day" }));
      if (res.hasPop && res.under) { const g = gaps(res); el.append(TK.ui.card("Do the homes match your population?", g, { svg: g, png: "homes_and_population", note: "A zone far below 1 is thinly seen in the records: fewer customers there, poor night coverage or few calls. Correct for it before you publish." })); }
      el.append(TK.ui.card("Zone by zone", TK.ui.table(HD, res.zones.map((z) => rowOf(res, z)))));
    },
    deliver: [
      { name: "Night_and_day_population", fmt: ["pdf", "docx"], desc: "The map, the comparison with your population and the rules used, for the method note.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Night and day population by zone", subtitle: `${TK.fmt(res.homes)} home places from ${TK.fmt(res.subs)} hashed subscribers`, meta: TK.reportMeta(ctx, [["Rule for a home", `one place within ${res.eps} m on at least ${res.minN} nights`], ["Smallest group shown", `${res.k} people`]]), blocks: [{ svg: coins(res), caption: "Left half: homes. Right half: working day." }].concat(res.hasPop && res.under ? [{ h: "Against the reference population" }, { svg: gaps(res), caption: "Share of homes found against share of population" }] : [], [{ h: "Zones" }, { table: { headers: HD, rows: res.zones.map((z) => rowOf(res, z)) } }]) }, fmt) },
      { name: "Zone_counts", fmt: ["csv", "xlsx"], desc: "Homes, day places and the home-to-day table by zone, small groups held back.", make: (res, fmt) => { const r = res.zones.map((z) => rowOf(res, z)); return fmt === "csv" ? TK.csv.stringify(HD, r) : TK.xlsx.write([{ name: "Zones", headers: HD, rows: r }, { name: "Home to day place", headers: ["Home zone", "Day zone", "People"], rows: res.lines.map((l) => [l.a, l.b, l.v]) }]); } },
    ],
    tech: ["Giving a planner the number of people in a zone at 02:00 and at 14:00", "Checking whether your customer base mirrors the census before you scale it up", "Choosing where home internet or a day-time site would serve most people"],
  });
})();
