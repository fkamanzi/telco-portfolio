/* CDR-01 Flow Map */
(function () {
  const MIN = 60000, H = 3600000;
  const ZN = [["Harbour", -2.02, 30.04, 7], ["Old Town", -1.985, 30.055, 8], ["Market", -1.955, 30.06, 9], ["Ridge", -1.93, 30.02, 7], ["Lakeside", -1.965, 30.115, 8], ["Airport", -1.99, 30.15, 5], ["Millfield", -1.905, 30.085, 7], ["Quarry", -2.03, 30.105, 5], ["College", -1.935, 30.135, 6], ["Northgate", -1.88, 30.045, 6]];
  /* sample: three working days of cell events from 760 made-up subscribers in a made-up town */
  function sample() {
    const r = TK.rng(5101), cells = [], by = {};
    ZN.forEach(([z, la, lo0, n], i) => { const lo = 30.08 + (lo0 - 30.08) * 1.5; by[z] = []; for (let c = 0; c < n; c++) { const id = `S${101 + i}-${c + 1}`; by[z].push(id); cells.push([id, z, (la + r.norm(0, 0.0055)).toFixed(5), (lo + r.norm(0, 0.006)).toFixed(5)].join(",")); } });
    const homeW = [["Northgate", 20], ["Millfield", 19], ["Ridge", 16], ["Lakeside", 15], ["Quarry", 12], ["Harbour", 9], ["Old Town", 6], ["College", 3]], workW = [["Market", 40], ["Old Town", 24], ["Airport", 13], ["College", 13], ["Harbour", 10]];
    const draw = (W) => { let q = r() * TK.sum(W.map((x) => x[1])); for (const [z, w] of W) { q -= w; if (q <= 0) return z; } return W[0][0]; };
    const rows = [], T0 = Date.UTC(2026, 9, 13), put = (s, t, z) => rows.push([s, TK.fmtTime(t, { noZone: true, sec: true }), r.pick(by[z])]);
    for (let i = 0; i < 760; i++) {
      const s = "h" + TK.hash32("flow" + i).toString(16).padStart(8, "0"), home = draw(homeW), moves = r() < 0.72, work = moves ? draw(workW) : home, via = "Market";
      for (let d = 0; d < 3; d++) {
        const D = T0 + d * 24 * H, go = 6.4 + r() * 2.6, back = 16.2 + r() * 2.9;
        put(s, D + (5 + r()) * H, home); put(s, D + (go - 0.15) * H, home);
        if (moves && r() < 0.93) {
          if (home !== via && work !== via && r() < 0.35) put(s, D + (go + 0.2) * H, via);          // seen on the way, no stay
          const a = go + 0.4 + r() * 0.4; put(s, D + a * H, work); put(s, D + (a + 2 + r() * 2) * H, work); put(s, D + (back - 0.2) * H, work);
          let e = back + 0.5 + r() * 0.4; if (r() < 0.16 && home !== "Lakeside") { put(s, D + e * H, "Lakeside"); put(s, D + (e + 1.1) * H, "Lakeside"); e += 1.7; }
          put(s, D + e * H, home); put(s, D + Math.min(23.7, e + 1 + r()) * H, home);
        } else { put(s, D + (11 + r() * 3) * H, home); put(s, D + (18 + r() * 4) * H, home); }
      }
    }
    rows.sort((a, b) => (a[1] < b[1] ? -1 : 1));
    return { events: [{ name: "cell_events_three_days.csv", data: "subscriber_hash,time,cell\n" + rows.map((x) => x.join(",")).join("\n") }], cells: [{ name: "cells_and_zones.csv", data: "cell,zone,lat,lon\n" + cells.join("\n") }] };
  }
  async function run(ctx) {
    const o = ctx.opts, need = (v, n) => { if (!Number.isFinite(v)) ctx.fail(`The setting "${n}" is empty.`, [{ what: n, how: "Put in a number." }]); };
    need(o.stay, "Shortest stay"); need(o.k, "Smallest group shown"); need(o.gap, "Longest unseen gap"); [["m0", "Morning starts"], ["m1", "Morning ends"], ["e0", "Evening starts"], ["e1", "Evening ends"]].forEach(([k, n]) => need(o[k], n));
    ctx.step(0, "run");
    if (!ctx.files.events.length || !ctx.files.cells.length) ctx.fail("Cell events and the cell list are both needed.", [{ what: "Cell events", how: "One row per call, message or data event: hashed subscriber, time, cell." }, { what: "Cell list", how: "One row per cell: cell, zone, latitude, longitude." }]);
    const cell = new Map(), zone = new Map();
    for (const f of ctx.files.cells) {
      const t = await f.table(), c = t.idx([/^cell/i, /sector|cgi|site/i]), z = t.idx([/^zone/i, /district|area|ward|region/i]), la = t.idx([/^lat/i]), lo = t.idx([/^(lon|lng)/i]);
      if (c < 0 || z < 0 || la < 0 || lo < 0) ctx.fail(`${f.name} needs the columns cell, zone, lat and lon.`, [{ what: "Columns found", how: t.headers.join(", ") }]);
      t.rows.forEach((x) => { const a = TK.num(x[la]), b = TK.num(x[lo]), zn = String(x[z]).trim(); if (!zn || !Number.isFinite(a) || !Number.isFinite(b)) return; cell.set(String(x[c]).trim(), { z: zn, a, b }); });
    }
    TK.groupBy([...cell.values()], (x) => x.z).forEach((v, z) => zone.set(z, { z, la: TK.mean(v.map((x) => x.a)), lo: TK.mean(v.map((x) => x.b)), cells: v.length }));
    if (zone.size < 2) ctx.fail("The cell list holds fewer than two zones, so no trip can be seen.", [{ what: "Zones", how: "Give each cell a district, ward or planning zone." }]);
    const subs = new Map(); let n = 0, noCell = 0, noTime = 0; const off = TK.time.defaultOffset * MIN;
    for (const f of ctx.files.events) {
      const t = await f.table(), s = t.idx([/subscriber|imsi|msisdn|hash|user/i, /^id$/i]), at = t.idx([/^(start_?)?time|date|stamp/i]), c = t.idx([/cell|sector|cgi/i]);
      if (s < 0 || at < 0 || c < 0) ctx.fail(`${f.name} needs a subscriber, a time and a cell column.`, [{ what: "Columns found", how: t.headers.join(", ") }]);
      t.rows.forEach((x) => { const q = cell.get(String(x[c]).trim()), w = TK.parseTime(x[at]) + off; if (!q) { noCell++; return; } if (!Number.isFinite(w)) { noTime++; return; } n++; const id = String(x[s]).trim(); let l = subs.get(id); if (!l) subs.set(id, (l = [])); l.push([w, q.z]); });
    }
    if (!n) ctx.fail("No event could be placed: none of the cells in the events is in the cell list.", [{ what: "Cell names", how: "Use the same cell names in both files." }]);
    ctx.step(0, noCell + noTime ? "warn" : "ok", `${TK.fmt(n)} events from ${TK.fmt(subs.size)} subscribers placed${noCell ? `, ${TK.fmt(noCell)} on unknown cells left out` : ""}${noTime ? `, ${noTime} without a readable time left out` : ""}`);
    /* stays: consecutive events in one zone lasting long enough; two stays in the same zone with a pass-through between them are one */
    const od = new Map(); let stays = 0, trips = 0, movers = 0, lost = 0; const part = (h) => (h >= o.m0 && h < o.m1 ? "m" : h >= o.e0 && h < o.e1 ? "e" : "r");
    subs.forEach((l, id) => {
      TK.mask.count++; l.sort((a, b) => a[0] - b[0]); let prev = null, i = 0, any = false;
      while (i < l.length) {
        let j = i; while (j + 1 < l.length && l[j + 1][1] === l[i][1]) j++;
        if (l[j][0] - l[i][0] >= o.stay * MIN) {
          stays++; const cur = { z: l[i][1], a: l[i][0], b: l[j][0] };
          if (prev && prev.z !== cur.z) {
            if (cur.a - prev.b > o.gap * H) lost++;
            else { trips++; any = true; const k = prev.z + "\u0001" + cur.z, h = ((prev.b / H) % 24 + 24) % 24, p = part(h); let e = od.get(k); if (!e) od.set(k, (e = { a: prev.z, b: cur.z, n: 0, m: 0, e: 0, r: 0, S: new Set(), P: { m: new Set(), e: new Set(), r: new Set() } })); e.n++; e[p]++; e.S.add(id); e.P[p].add(id); }
          }
          prev = cur;
        }
        i = j + 1;
      }
      if (any) movers++;
    });
    ctx.step(1, stays ? "ok" : "warn", `${TK.fmt(stays)} stays of ${o.stay} minutes or more`); ctx.step(2, trips ? "ok" : "warn", `${TK.fmt(trips)} trips by ${TK.fmt(movers)} people${lost ? `; ${TK.fmt(lost)} changes of zone with more than ${o.gap} hours unseen not counted` : ""}`);
    const all = [...od.values()].map((e) => { const q = ["m", "e", "r"].map((p) => e.P[p].size); return { a: e.a, b: e.b, n: e.n, people: e.S.size, split: q.every((x) => x === 0 || x >= o.k), m: e.m, e: e.e, r: e.r }; });
    const flows = all.filter((x) => x.people >= o.k).sort((x, y) => y.n - x.n || (x.a + x.b < y.a + y.b ? -1 : 1)); flows.forEach((x) => { if (!x.split) x.m = x.e = x.r = NaN; });
    const hid = all.length - flows.length, hidTrips = TK.sum(all.filter((x) => x.people < o.k).map((x) => x.n)), zs = [...zone.values()];
    zs.forEach((z) => { z.out = TK.sum(flows.filter((f) => f.a === z.z).map((f) => f.n)); z.in = TK.sum(flows.filter((f) => f.b === z.z).map((f) => f.n)); z.mi = TK.sum(flows.filter((f) => f.b === z.z).map((f) => f.m)) - TK.sum(flows.filter((f) => f.a === z.z).map((f) => f.m)); });
    ctx.step(3, hid ? "warn" : "ok", `${flows.length} zone pairs shown, ${hid} with fewer than ${o.k} people held back`);
    const top = (p) => flows.filter((f) => f[p] > 0).sort((x, y) => y[p] - x[p] || (x.a + x.b < y.a + y.b ? -1 : 1))[0] || null;
    return { flows, zones: zs, cells: [...cell.values()], stays, trips, movers, subs: subs.size, hid, hidTrips, noSplit: flows.filter((f) => !f.split).length, topM: top("m"), topE: top("e"), k: o.k, stay: o.stay, win: { m: [o.m0, o.m1], e: [o.e0, o.e1] }, pull: TK.sortBy(zs, (z) => z.mi, true)[0] };
  }
  const PART = { n: ["All day", "var(--teal)"], m: ["Morning", "var(--amber)"], e: ["Evening", "var(--purple)"] }, name = (f) => `${f.a} to ${f.b}`;
  /* own picture: curved arcs between zones, thick end where the trip ends */
  function arcs(res, p) {
    const w = 940, h = 600, Z = res.zones, la = Z.map((z) => z.la).concat(res.cells.map((c) => c.a)), lo = Z.map((z) => z.lo).concat(res.cells.map((c) => c.b)), kx = Math.cos((TK.mean(la) * Math.PI) / 180), a0 = Math.min(...la), a1 = Math.max(...la), b0 = Math.min(...lo), b1 = Math.max(...lo), sc = Math.min((w - 150) / Math.max(1e-6, (b1 - b0) * kx), (h - 110) / Math.max(1e-6, a1 - a0));
    const X = (b) => w / 2 + (b - (b0 + b1) / 2) * kx * sc, Y = (a) => (h - 40) / 2 + 10 - (a - (a0 + a1) / 2) * sc, zp = new Map(Z.map((z) => [z.z, [X(z.lo), Y(z.la)]])), c = PART[p][1];
    const F = res.flows.filter((f) => f[p] > 0).sort((x, y) => y[p] - x[p]).slice(0, 32), mx = F.length ? F[0][p] : 1; let s = `<rect width="${w}" height="${h}" rx="10" fill="var(--soft)" opacity=".55"/>`;
    res.cells.forEach((q) => { s += `<circle cx="${X(q.b).toFixed(1)}" cy="${Y(q.a).toFixed(1)}" r="2.6" fill="var(--muted)" opacity=".45"/>`; });
    F.slice().reverse().forEach((f) => {
      const [x1, y1] = zp.get(f.a), [x2, y2] = zp.get(f.b), dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L, b = Math.min(70, L * 0.24), cx = (x1 + x2) / 2 + nx * b, cy = (y1 + y2) / 2 + ny * b, t = 1.2 + 15 * (f[p] / mx), ux = (x2 - cx) / Math.hypot(x2 - cx, y2 - cy), uy = (y2 - cy) / Math.hypot(x2 - cx, y2 - cy), ex = x2 - ux * 15, ey = y2 - uy * 15;
      s += `<path d="M${x1.toFixed(1)},${y1.toFixed(1)} Q${(cx - (nx * t) / 2).toFixed(1)},${(cy - (ny * t) / 2).toFixed(1)} ${(ex - uy * t / 2).toFixed(1)},${(ey + ux * t / 2).toFixed(1)} L${(ex + ux * 9).toFixed(1)},${(ey + uy * 9).toFixed(1)} L${(ex + uy * t / 2).toFixed(1)},${(ey - ux * t / 2).toFixed(1)} Q${(cx + (nx * t) / 2).toFixed(1)},${(cy + (ny * t) / 2).toFixed(1)} ${x1.toFixed(1)},${y1.toFixed(1)}Z" fill="${c}" opacity="${(0.28 + 0.6 * (f[p] / mx)).toFixed(2)}"><title>${TK.esc(`${name(f)}: ${TK.fmt(f[p])} trips`)}</title></path>`;
    });
    Z.forEach((z) => { const [x, y] = zp.get(z.z), tw = TK.viz.tw(z.z, 13, true) + 12; s += `<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="7" fill="var(--ink)" stroke="var(--surface)" stroke-width="2"/><rect x="${(x - tw / 2).toFixed(1)}" y="${(y - 31).toFixed(1)}" width="${tw.toFixed(1)}" height="19" rx="9" fill="var(--surface)" opacity=".9"/><text x="${x.toFixed(1)}" y="${(y - 17).toFixed(1)}" text-anchor="middle" class="vl">${TK.esc(z.z)}</text>`; });
    const lab = `${PART[p][0]}: ${F.length} ${F.length === 1 ? "flow" : "flows"}${F.length ? `, the widest is ${TK.fmt(mx)} trips` : " to show"}`, km = [0.5, 1, 2, 5, 10, 20, 50, 100].find((k) => (k * sc) / 111.32 > 70) || 200;
    s += `<text x="14" y="${h - 14}" class="vl">${TK.esc(lab)}</text><path d="M${w - 20 - (km * sc) / 111.32},${h - 18}H${w - 20}" stroke="var(--ink)" stroke-width="2"/><text x="${w - 20}" y="${h - 25}" text-anchor="end" class="vs">${km} km</text>`;
    return TK.viz.svg(w, h, s);
  }
  function matrix(res) {
    const Z = TK.sortBy(res.zones.filter((z) => z.in + z.out), (z) => z.in + z.out, true).slice(0, 12), get = new Map(res.flows.map((f) => [f.a + "\u0001" + f.b, f])), n = Z.length, L = 130, cw = Math.min(66, (930 - L - 70) / Math.max(1, n)), T = 74, mx = Math.max(1, ...res.flows.map((f) => f.n)); let s = `<text x="0" y="${T - 10}" class="vs">from, down; to, across</text>`;
    Z.forEach((z, i) => { s += `<text transform="translate(${L + i * cw + cw / 2 - 4},${T - 8}) rotate(-28)" class="vs">${TK.esc(TK.viz.fit(z.z, 12, false, 92))}</text><text x="0" y="${T + i * 34 + 22}" class="vl">${TK.esc(TK.viz.fit(z.z, 13, true, L - 10))}</text>`; });
    Z.forEach((a, i) => { Z.forEach((b, j) => { const f = get.get(a.z + "\u0001" + b.z), x = L + j * cw, y = T + i * 34, q = f ? f.n / mx : 0; s += `<rect x="${x + 1}" y="${y + 1}" width="${cw - 2}" height="32" rx="4" fill="${i === j ? "none" : f ? `color-mix(in srgb, var(--teal) ${Math.round(q > 0.55 ? 90 + 22 * (q - 0.55) : 14 + 40 * q)}%, var(--surface))` : "var(--soft)"}"/>`; if (f) s += `<text x="${x + cw / 2}" y="${y + 22}" text-anchor="middle" class="${q > 0.55 ? "vh" : "vs"}"${q > 0.55 ? "" : ' fill="var(--ink)"'}>${TK.fmt(f.n)}</text>`; }); s += `<text x="${L + n * cw + 10}" y="${T + i * 34 + 22}" class="vv">${TK.fmt(a.out)}</text>`; });
    s += `<text x="${L + n * cw + 10}" y="${T - 10}" class="vs">leaving</text>`; return TK.viz.svg(L + n * cw + 70, T + n * 34 + 6, s);
  }
  const mark = (b, on) => { b.setAttribute("aria-pressed", String(on)); b.style.background = on ? "var(--teal)" : ""; b.style.color = on ? "var(--surface)" : ""; };
  const show = (v) => (Number.isFinite(v) ? v : "held back");
  TK.tool({
    code: "CDR-01", name: "Flow Map", cat: "Call record analysis",
    value: "Turns cell events into trips between zones: who moves is never shown, only how many people go from where to where, in the morning and in the evening.",
    who: "For planners of transport, sites and shops who work with an operator's anonymous records.",
    seo: "Origin-destination matrix from hashed cell events: stays, trips between zones, morning and evening flows, small groups suppressed. Runs in your browser.",
    intro: "Load cell events with hashed subscribers and a cell list with zones. A stay is a run of events in one zone; a change from one stay to another is a trip.",
    inputs: [
      { id: "events", name: "Cell events", get: "call records or probes, hashed before they leave the operator", fmt: "CSV or Excel, one row per event: hashed subscriber, time, cell", accept: ".csv,.xlsx,.txt" },
      { id: "cells", name: "Cell list with zones", get: "site database, joined to your districts or planning zones", fmt: "CSV or Excel: cell, zone, lat, lon", accept: ".csv,.xlsx,.txt" },
      { id: "stay", name: "Shortest stay", get: "your rule", fmt: "Shorter runs in a zone are read as passing through.", field: { value: 30, min: 1, unit: "minutes", sample: true } },
      { id: "k", name: "Smallest group shown", get: "your privacy rule", fmt: "A zone pair used by fewer people is held back everywhere.", field: { value: 10, min: 2, step: 1, unit: "people", sample: true } },
      { id: "gap", name: "Longest unseen gap", get: "your rule", fmt: "When a phone is unseen for longer between two stays, no trip is counted.", field: { value: 6, min: 0.5, unit: "hours", sample: true } },
      { id: "m0", name: "Morning starts", get: "your rule", fmt: "Hour of leaving, local time.", field: { value: 5, min: 0, max: 24, unit: "h", sample: true } }, { id: "m1", name: "Morning ends", get: "your rule", fmt: "Not included in the morning.", field: { value: 11, min: 0, max: 24, unit: "h", sample: true } },
      { id: "e0", name: "Evening starts", get: "your rule", fmt: "Hour of leaving, local time.", field: { value: 15, min: 0, max: 24, unit: "h", sample: true } }, { id: "e1", name: "Evening ends", get: "your rule", fmt: "Not included in the evening.", field: { value: 21, min: 0, max: 24, unit: "h", sample: true } },
    ],
    steps: ["Place the events", "Find the stays", "Count the trips", "Hold back small groups"],
    miss: "Events on cells that are not in the list are left out and counted. Without zones or coordinates the tool stops and names the missing column.",
    limits: ["It counts the phones in the file, not the whole population: people with two SIMs count twice and other networks' customers are absent.", "A phone that makes few events shows few stays, so real trips are higher than counted.", "The morning and evening split of a pair is held back when any part of the day has fewer people than your smallest group."],
    sources: [["United Nations, Handbook on the use of mobile phone data for official statistics", "https://unstats.un.org/bigdata/task-teams/mobile-phone/MPD%20Handbook%2020191004.pdf", "background on stays, trips and privacy in statistics from phone records"]],
    sample, run,
    facts: (r) => ({ stays: r.stays, trips: r.trips, movers: r.movers, pairs_shown: r.flows.length, pairs_hidden: r.hid, trips_hidden: r.hidTrips, top_flows: r.flows.slice(0, 3).map((f) => `${name(f)} ${f.n}`).join("; "), morning_top: r.topM ? `${name(r.topM)} ${r.topM.m}` : "none", evening_top: r.topE ? `${name(r.topE)} ${r.topE.e}` : "none" }),
    verdict: (r) => (r.flows.length ? `<b>${TK.fmt(r.trips)}</b> trips by ${TK.fmt(r.movers)} of ${TK.fmt(r.subs)} people. The largest flow is <b>${name(r.flows[0])}</b> with ${TK.fmt(r.flows[0].n)} trips${r.topM && r.topE ? `; mornings are led by ${name(r.topM)}, evenings by ${name(r.topE)}` : ""}. ${r.hid ? `${r.hid} zone ${r.hid === 1 ? "pair is" : "pairs are"} held back because fewer than ${r.k} people used ${r.hid === 1 ? "it" : "them"}.` : "No zone pair had to be held back."}` : r.trips ? `${TK.fmt(r.trips)} trips were found, but no zone pair was used by ${r.k} people or more, so none is shown.` : `No trips between zones were found in ${TK.fmt(r.subs)} people's events.`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Trips between zones", v: TK.fmt(res.trips), d: `from ${TK.fmt(res.stays)} stays of ${res.stay} min or more`, state: "info" }, { k: "People who moved", v: TK.fmt(res.movers), d: `${TK.pct(res.movers / res.subs, 0)} of ${TK.fmt(res.subs)} in the file`, state: "info" }, { k: "Pulls most in the morning", v: res.pull && res.pull.mi > 0 ? res.pull.z : "none", d: res.pull && res.pull.mi > 0 ? `${TK.fmt(res.pull.mi)} more trips in than out` : "no morning flow shown", state: "info" }, { k: "Pairs held back", v: String(res.hid), d: `${TK.fmt(res.hidTrips)} trips by groups under ${res.k}`, state: res.hid ? "warn" : "good" }]));
      const box = TK.h("div.vizbox", { html: arcs(res, "n") }), bar = TK.h("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", margin: "0 0 10px" } }), o = { png: "flow_map", src: "arcs widen towards where the trip ends", svg: arcs(res, "n") };
      const bs = Object.keys(PART).map((p) => TK.h("button.btn.small", { type: "button", "aria-pressed": String(p === "n"), onclick: () => { o.svg = arcs(res, p); box.innerHTML = o.svg; bs.forEach((b, i) => { const on = Object.keys(PART)[i] === p; mark(b, on); }); } }, PART[p][0] + (p === "n" ? "" : `, ${res.win[p][0]} to ${res.win[p][1]} h`)));
      mark(bs[0], true); bar.append(...bs); el.append(TK.ui.card("Where people go", TK.h("div", bar, box), o));
      if (res.flows.length) { const m = matrix(res); el.append(TK.ui.card("Origin-destination matrix", m, { svg: m, png: "od_matrix", src: `trips; an empty square is none or under ${res.k} people` })); }
      el.append(TK.ui.card("Flows, largest first", TK.ui.table(["From", "To", "Trips", "People", "Morning", "Evening", "Rest of day"], res.flows.map((f) => [f.a, f.b, f.n, f.people, show(f.m), show(f.e), show(f.r)]), { max: 20 }), { note: res.noSplit ? `For ${res.noSplit} pairs the split by time of day is held back: one part of the day had fewer than ${res.k} people, and showing the rest would give it away.` : null }));
    },
    deliver: [
      { name: "Flow_map_report", fmt: ["pdf", "docx"], desc: "The three maps, the matrix and the largest flows, with the privacy rule written on it.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Trips between zones", subtitle: `${TK.fmt(res.trips)} trips; groups under ${res.k} people held back`, meta: TK.reportMeta(ctx, [["Stay rule", `${res.stay} minutes or more in one zone`]]), blocks: [{ h: "All day" }, { svg: arcs(res, "n"), caption: "Arcs widen towards where the trip ends" }, { h: "Morning" }, { svg: arcs(res, "m"), caption: `Left between ${res.win.m[0]} and ${res.win.m[1]} h` }, { h: "Evening" }, { svg: arcs(res, "e"), caption: `Left between ${res.win.e[0]} and ${res.win.e[1]} h` }, { h: "Largest flows" }, { table: { headers: ["From", "To", "Trips", "People", "Morning", "Evening"], rows: res.flows.slice(0, 30).map((f) => [f.a, f.b, f.n, f.people, show(f.m), show(f.e)]) } }] }, fmt) },
      { name: "Origin_destination_table", fmt: ["csv", "xlsx"], desc: "Every shown zone pair with trips, people, time of day and both zone centres, for a mapping program.", make: (res, fmt) => { const z = new Map(res.zones.map((q) => [q.z, q])), h = ["from_zone", "to_zone", "trips", "people", "morning", "evening", "rest_of_day", "from_lat", "from_lon", "to_lat", "to_lon"], r = res.flows.map((f) => [f.a, f.b, f.n, f.people, show(f.m), show(f.e), show(f.r), z.get(f.a).la, z.get(f.a).lo, z.get(f.b).la, z.get(f.b).lo]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Flows", headers: h, rows: r }, { name: "Zones", headers: ["zone", "cells", "trips_out", "trips_in"], rows: res.zones.map((q) => [q.z, q.cells, q.out, q.in]) }]); } },
    ],
    tech: ["Placing new sites and capacity where people arrive, not only where they sleep", "Giving a transport or city planner a matrix without handing over records", "Checking that a new road, market or bus line changed the flows"],
  });
})();
