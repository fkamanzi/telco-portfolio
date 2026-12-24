/* DEC-01 PCI Clash */
(function () {
  const SITES = [["S101", -1.9441, 30.0619], ["S102", -1.9502, 30.0588], ["S103", -1.9398, 30.0702], ["S104", -1.9555, 30.0721], ["S105", -1.9330, 30.0561], ["S106", -1.9611, 30.0605], ["S107", -1.9476, 30.0834], ["S108", -1.9289, 30.0689], ["S109", -1.9688, 30.0752], ["S110", -1.9420, 30.0441], ["S111", -1.9215, 30.0800], ["S112", -1.9760, 30.0580], ["S113", -1.9600, 30.0930], ["S114", -1.9160, 30.0480], ["S115", -1.9350, 30.0980]];
  /* sample: 15 made-up sites round the new one, three sectors on two carriers */
  function sample() {
    const r = TK.rng(6101), rows = ["cell,lat,lon,azimuth,arfcn,pci"];
    SITES.forEach(([s, la, lo], i) => { const g = 11 + Math.floor(r() * 300); [0, 120, 240].forEach((az, k) => {
      let p = i % 4 === 3 ? Math.floor(r() * 900) : (g * 3 + k) % 1008; if (s === "S108" && k === 1) p = 412; if (s === "S106" && k === 0) p = 412;   // the same identity on two sites near each other
      rows.push([`${s}-${k + 1}`, la, lo, az, 630000, p].join(",")); if (i % 2 === 0) rows.push([`${s}-${k + 4}`, la, lo, az, 520110, (p + 300) % 1008].join(",")); }); });
    return { cells: [{ name: "cells_round_the_new_site.csv", data: rows.join("\n") }] };
  }
  const wt = (s) => { const a = String(s).split(/[,;/ ]+/).map(TK.num); return a.length === 3 && a.every((x) => x >= 0) ? a : null; };
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, nr = o.tech === "nr", max = nr ? 1008 : 504;
    if (!ctx.files.cells.length) ctx.fail("A list of the cells round the new one is needed.", [{ what: "Cell list", how: "One row per cell: cell, lat, lon, pci. A carrier column (ARFCN) is used when present." }]);
    if (![o.lat, o.lon].every(Number.isFinite) || Math.abs(o.lat) > 90 || Math.abs(o.lon) > 180) ctx.fail("The position of the new cell is missing.", [{ what: "Latitude and longitude", how: "Decimal degrees, for example -1.9460 and 30.0660." }]);
    if (!(o.near > 0) || !(o.reuse > 0)) ctx.fail("Both distances must be above zero.", [{ what: "Neighbour distance and reuse distance", how: "In kilometres, from your own planning rule." }]);
    const W = wt(o.w); if (!W) ctx.fail("The three weights could not be read.", [{ what: "Weights", how: "Three numbers for mod 3, mod 4 and mod 30, for example 3,1,2." }]);
    const all = []; let bad = 0, other = 0;
    for (const f of ctx.files.cells) {
      const t = await f.table(), ix = { c: t.idx([/^cell/i, /name|sector/i]), la: t.idx([/^lat/i]), lo: t.idx([/^lon|^lng/i]), p: t.idx([/pci|physical.*id/i]), f: t.idx([/arfcn|carrier|freq|band/i]) };
      if (ix.c < 0 || ix.la < 0 || ix.lo < 0 || ix.p < 0) ctx.fail(`${f.name} has no cell, lat, lon or pci column.`, [{ what: "Columns", how: "Name them cell, lat, lon, pci and, if you have several carriers, arfcn." }]);
      t.rows.forEach((x) => { const p = TK.num(x[ix.p]), la = TK.num(x[ix.la]), lo = TK.num(x[ix.lo]); if (!Number.isInteger(p) || p < 0 || p >= max || !Number.isFinite(la) || !Number.isFinite(lo)) { bad++; return; } if (o.arfcn && ix.f >= 0 && String(x[ix.f]).trim() !== o.arfcn) { other++; return; } all.push({ c: String(x[ix.c]).trim(), la, lo, p, d: TK.haversine(o.lat, o.lon, la, lo) }); });
    }
    if (!all.length) ctx.fail("No cell is left after reading the list.", [{ what: "Cells on the same carrier", how: o.arfcn ? `No row carries ${o.arfcn}. Clear the carrier box or put the value used in your file.` : `Identities must be whole numbers from 0 to ${max - 1}.` }]);
    ctx.step(0, bad ? "warn" : "ok", `${all.length} cells on this carrier${other ? `, ${other} on others left out` : ""}${bad ? `, ${bad} rows without a valid identity left out` : ""}`);
    all.sort((a, b) => a.d - b.d);
    const near = all.filter((c) => c.d <= o.near), reuse = new Map(), second = new Map();
    all.forEach((c) => { if (c.d <= o.reuse && !reuse.has(c.p)) reuse.set(c.p, c); });
    near.forEach((n) => all.forEach((c) => { if (c !== n && !second.has(c.p) && TK.haversine(n.la, n.lo, c.la, c.lo) <= o.near) second.set(c.p, { via: n, c }); }));
    ctx.step(1, near.length ? "ok" : "warn", `${near.length} cells within ${o.near} km count as neighbours`);
    const first = new Map(); all.forEach((c) => { if (!first.has(c.p)) first.set(c.p, c); });
    const lo = Number.isFinite(o.lo) ? o.lo : 0, hi = Math.min(max - 1, Number.isFinite(o.hi) ? o.hi : max - 1), list = [];
    for (let p = 0; p < max; p++) {
      const x = { p, out: p < lo || p > hi, col: reuse.get(p) || null, con: second.get(p) || null, m3: 0, m4: 0, m30: 0, cost: 0, dist: first.has(p) ? first.get(p).d : NaN };
      near.forEach((n) => { const w = 1 / Math.max(n.d, 0.1); if (n.p % 3 === p % 3) { x.m3++; x.cost += W[0] * w; } if (nr && n.p % 4 === p % 4) { x.m4++; x.cost += W[1] * w; } if (n.p % 30 === p % 30) { x.m30++; x.cost += W[2] * w; } });
      x.free = !x.out && !x.col && !x.con; list.push(x);
    }
    const inR = list.filter((x) => !x.out), free = inR.filter((x) => x.free).sort((a, b) => (Math.abs(a.cost - b.cost) > 1e-9 ? a.cost - b.cost : (b.dist || 1e9) - (a.dist || 1e9) || a.p - b.p));
    const twin = []; for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) if (near[i].p === near[j].p) twin.push([near[i], near[j]]);
    ctx.step(2, free.length ? "ok" : "bad", `${free.length} of ${inR.length} identities are free of collision and confusion`); ctx.step(3, free.length ? "ok" : "bad", free.length ? `best: ${free[0].p}` : "nothing to rank");
    return { list, free, near, all, twin, nr, max, inR: inR.length, col: inR.filter((x) => x.col).length, con: inR.filter((x) => !x.col && x.con).length, o: { ...o }, W, best: free[0] || null };
  }
  /* own picture: every identity as one square, by remainder */
  function board(res, sel) {
    const cols = res.nr ? 42 : 36, rows = res.max / cols, cw = 21, ch = 17, L = 46, T = 26, w = L + cols * cw + 8, h = T + rows * ch + 40; let s = `<text x="0" y="15" class="vs">Row starts at</text>`;
    const cs = res.free.map((x) => x.cost), lo = Math.min(...cs), hi = Math.max(...cs), top = new Set(res.free.slice(0, 5).map((x) => x.p));
    res.list.forEach((x) => { const X = L + (x.p % cols) * cw, Y = T + Math.floor(x.p / cols) * ch, q = hi > lo ? (x.cost - lo) / (hi - lo) : 0, c = x.out ? "var(--soft)" : x.col ? "var(--red)" : x.con ? "var(--purple)" : `color-mix(in srgb, var(--teal) ${Math.round(90 - 78 * Math.sqrt(q))}%, var(--surface))`;
      s += `<rect data-p="${x.p}" x="${X}" y="${Y}" width="${cw - 2}" height="${ch - 2}" rx="2" fill="${c}"${x.p === sel ? ' stroke="var(--ink)" stroke-width="3"' : top.has(x.p) ? ' stroke="var(--ink)" stroke-width="1.6"' : ""} style="cursor:pointer"><title>${x.p}: ${x.out ? "outside your range" : x.col ? "collision with " + TK.esc(x.col.c) : x.con ? "confusion at " + TK.esc(x.con.via.c) : "free, clash score " + x.cost.toFixed(1)}</title></rect>`; });
    for (let r = 0; r < rows; r++) if (r % 2 === 0) s += `<text x="${L - 8}" y="${T + r * ch + 12}" text-anchor="end" class="vs">${r * cols}</text>`;
    [["var(--red)", "collision"], ["var(--purple)", "confusion"], ["var(--teal)", "free, low clash score"], ["color-mix(in srgb, var(--teal) 15%, var(--surface))", "free, high clash score"], ["var(--soft)", "outside your range"]].forEach(([c, t], i) => { const x = L + [0, 100, 206, 372, 546][i]; s += `<rect x="${x}" y="${h - 22}" width="13" height="13" rx="2" fill="${c}" stroke="var(--line)"/><text x="${x + 19}" y="${h - 11}" class="vs">${t}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function map(res, p) {
    const w = 760, h = 520, o = res.o, R = Math.max(o.near * 1.25, Math.min(o.reuse, (res.near.length ? res.near[res.near.length - 1].d : o.near) * 1.35)), k = (h / 2 - 26) / R, kx = Math.cos((o.lat * Math.PI) / 180) * 111.195, cx = 280, cy = h / 2, C = ["var(--teal)", "var(--amber)", "var(--navy)"];
    const P = (c) => [cx + (c.lo - o.lon) * kx * k, cy - (c.la - o.lat) * 111.195 * k]; let s = `<circle cx="${cx}" cy="${cy}" r="${(o.near * k).toFixed(1)}" fill="var(--soft)" opacity=".55"/><circle cx="${cx}" cy="${cy}" r="${(o.near * k).toFixed(1)}" fill="none" stroke="var(--muted)" stroke-dasharray="5 5"/><text x="${cx}" y="${cy + o.near * k + 18}" text-anchor="middle" class="vs">neighbour distance ${o.near} km</text>`;
    const site = TK.groupBy(res.all.filter((c) => { const [x, y] = P(c); return x > 20 && x < w - 200 && y > 14 && y < h - 14; }), (c) => c.la.toFixed(4) + "," + c.lo.toFixed(4));
    site.forEach((cs) => { const [x, y] = P(cs[0]), clash = cs.some((c) => c.d <= o.near && c.p % 3 === p % 3 || c.p % 30 === p % 30); if (clash && cs[0].d <= o.near) s += `<line x1="${cx}" y1="${cy}" x2="${x.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${cs.some((c) => c.p % 30 === p % 30) ? "var(--red)" : "var(--line)"}" stroke-width="1.6"/>`; });
    site.forEach((cs) => { const [x, y] = P(cs[0]); cs.slice(0, 3).forEach((c, i) => { const a = ((i * 120 - 90) * Math.PI) / 180, X = x + 13 * Math.cos(a), Y = y + 13 * Math.sin(a), hit = c.d <= o.near && c.p % 30 === p % 30; s += `<circle cx="${X.toFixed(1)}" cy="${Y.toFixed(1)}" r="9" fill="${C[c.p % 3]}"${hit ? ' stroke="var(--red)" stroke-width="3"' : ""} opacity="${c.d <= o.near ? 1 : 0.45}"><title>${TK.esc(c.c)}: ${c.p}, ${c.d.toFixed(2)} km</title></circle>`; }); s += `<text x="${x.toFixed(1)}" y="${(y + 35).toFixed(1)}" text-anchor="middle" class="vs">${TK.esc(TK.viz.fit(cs.length > 1 ? cs[0].c.replace(/[-_]?\w$/, "") : cs[0].c, 12, false, 90))}</text>`; });
    s += `<circle cx="${cx}" cy="${cy}" r="19" fill="${C[p % 3]}" stroke="var(--ink)" stroke-width="3"/><text x="${cx}" y="${cy + 4}" text-anchor="middle" class="vb">${p}</text>`;
    ["remainder 0", "remainder 1", "remainder 2"].forEach((t, i) => { s += `<circle cx="${w - 170}" cy="${40 + i * 26}" r="8" fill="${C[i]}"/><text x="${w - 154}" y="${44 + i * 26}" class="vs">${t} after ÷ 3</text>`; });
    s += `<circle cx="${w - 170}" cy="118" r="8" fill="none" stroke="var(--red)" stroke-width="3"/><text x="${w - 154}" y="122" class="vs">same mod 30</text><text x="${w - 178}" y="152" class="vs">Faded: beyond the</text><text x="${w - 178}" y="168" class="vs">neighbour distance</text>`;
    return TK.viz.svg(w, h, s);
  }
  const why = (x, nr) => `mod 3 shared with ${x.m3}, ${nr ? `mod 4 with ${x.m4}, ` : ""}mod 30 with ${x.m30}`;
  const head = (nr) => ["Identity", "Clash score", "Same mod 3", ...(nr ? ["Same mod 4"] : []), "Same mod 30", "Nearest cell using it (km)"], row = (x, nr) => [x.p, Math.round(x.cost * 100) / 100, x.m3, ...(nr ? [x.m4] : []), x.m30, Number.isFinite(x.dist) ? Math.round(x.dist * 100) / 100 : "not in the list"];
  const wide = (n) => { n.querySelectorAll(".vizbox svg").forEach((v) => { v.style.minWidth = "780px"; }); return n; };
  TK.tool({
    code: "DEC-01", name: "PCI Clash", cat: "Quick checks",
    value: "Finds the physical cell identities that are free for one new cell, and ranks them by how little they clash with the cells round it.",
    who: "For radio engineers who add or renumber one cell and need an answer on site.",
    intro: "Load the cells round the new one and type its position. Every identity is tried: first against collision and confusion, then against the mod 3, mod 4 and mod 30 rules.",
    inputs: [
      { id: "cells", name: "Cells in the area", get: "your cell database or planning tool", fmt: "CSV or Excel: cell, lat, lon, pci, and arfcn if there is more than one carrier", accept: ".csv,.xlsx,.txt" },
      { id: "tech", name: "Technology", get: "", fmt: "5G has 1008 identities, 4G has 504.", choice: [["nr", "5G NR"], ["lte", "4G LTE"]] },
      { id: "lat", name: "New cell latitude", get: "", fmt: "Decimal degrees.", field: { value: -1.946, sample: true, min: -90, max: 90 } },
      { id: "lon", name: "New cell longitude", get: "", fmt: "Decimal degrees.", field: { value: 30.066, sample: true, min: -180, max: 180 } },
      { id: "arfcn", name: "Carrier of the new cell", get: "", fmt: "As written in your file. Leave it empty to count every row.", field: { value: "630000", type: "text", sample: true } },
      { id: "near", name: "Neighbour distance", get: "", fmt: "Cells this close count as neighbours.", field: { value: 2.5, unit: "km", sample: true, min: 0 } },
      { id: "reuse", name: "Reuse distance", get: "", fmt: "The same identity must not appear inside it.", field: { value: 2.8, unit: "km", sample: true, min: 0 } },
      { id: "w", name: "Weights mod 3, mod 4, mod 30", get: "", fmt: "How much each shared remainder counts.", field: { value: "3,1,2", type: "text", sample: true } },
      { id: "lo", name: "Lowest identity allowed", get: "", fmt: "Keeps ranges set aside for indoor or test cells.", field: { value: 0, min: 0, max: 1007 } },
      { id: "hi", name: "Highest identity allowed", get: "", fmt: "Up to 1007 on 5G, 503 on 4G.", field: { value: 899, sample: true, min: 0, max: 1007 } },
    ],
    steps: ["Read the cells", "Pick the neighbours", "Test every identity", "Rank the free ones"],
    miss: "Without a position or an identity column the tool stops. Rows with an identity outside the valid range are left out and counted.",
    limits: ["Distance stands in for radio coverage. A hill or a tall site can make a far cell a real neighbour: raise the distance there.", "Antenna direction is not used, so sectors that face away count like the others.", "One cell at a time. To renumber a whole area use SAANO Code Planner, where all cells move together."],
    sources: [["3GPP TS 36.211", "https://www.3gpp.org/dynareport/36211.htm", "504 identities on 4G, the three synchronisation sequences and the 30 sequence groups"], ["3GPP TS 38.211", "https://www.3gpp.org/dynareport/38211.htm", "1008 identities on 5G and the broadcast channel reference signal placed by identity mod 4"]],
    useTz: false, sample, run,
    facts: (r) => ({ free: r.free.length, collision: r.col, confusion: r.con, neighbours: r.near.length, best_cost: r.best ? r.best.cost : -1, top5: r.free.slice(0, 5).map((x) => x.p).join(" "), twins: r.twin.length }),
    verdict: (r) => (r.near.length ? "" : `No cell in your list is within ${r.o.near} km of the new one, so check the position first. `) + (r.best ? `Use identity <b>${r.best.p}</b>: ${why(r.best, r.nr)} of ${r.near.length} neighbour ${r.near.length === 1 ? "cell" : "cells"}. <b>${TK.fmt(r.free.length)}</b> of ${TK.fmt(r.inR)} allowed identities are free of collision and confusion.` : `No allowed identity is free at these distances: ${r.col} collide and ${r.con} would confuse a neighbour. Widen the range or shorten the reuse distance.`) + (r.twin.length ? ` Note that ${r.twin[0][0].c} and ${r.twin[0][1].c} already share identity ${r.twin[0][0].p}, both near the new cell.` : ""),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Best identity", v: res.best ? String(res.best.p) : "none", d: res.best ? `clash score ${res.best.cost.toFixed(1)}` : "nothing free", state: res.best ? "good" : "bad" }, { k: "Free identities", v: TK.fmt(res.free.length), d: `of ${TK.fmt(res.inR)} allowed`, state: res.free.length ? "good" : "bad" }, { k: "Ruled out: collision", v: String(res.col), d: `used within ${res.o.reuse} km`, state: "info" }, { k: "Ruled out: confusion", v: String(res.con), d: "a neighbour already knows one", state: "info" }]));
      const box = TK.h("div"), draw = (p) => { box.innerHTML = ""; const x = res.list[p], b = board(res, p), m = map(res, p); 
        const c1 = TK.ui.card("Every identity, tried once", b, { svg: b, png: "identity_board", src: "press a square to test it", note: "Heavy outline: the five best. Each square is one identity." });
        c1.querySelectorAll("rect[data-p]").forEach((r) => r.addEventListener("click", () => draw(Number(r.dataset.p))));
        const state = x.out ? "outside your range" : x.col ? `collides with ${x.col.c}, ${x.col.d.toFixed(2)} km away` : x.con ? `confuses ${x.con.via.c}, which also hears ${x.con.c.c} on the same identity` : "free";
        box.append(c1, TK.ui.card(`Identity ${p} on the ground`, m, { svg: m, png: `identity_${p}_map`, src: `${state} · ${why(x, res.nr)}` })); wide(box); };
      draw(res.best ? res.best.p : 0); el.append(box);
      if (res.free.length) el.append(TK.ui.card("Best free identities", TK.ui.table(head(res.nr), res.free.slice(0, 200).map((x) => row(x, res.nr)), { max: 12 })));
      if (res.twin.length) el.append(TK.ui.findings(res.twin.slice(0, 5).map(([a, b]) => ({ t: `${a.c} and ${b.c} both use ${a.p}`, x: "Both are inside the neighbour distance, so phones and handovers cannot tell them apart. Renumber one of them whatever you choose here.", tone: "red" }))));
    },
    deliver: [
      { name: "Identity_choice_note", fmt: ["pdf", "docx"], desc: "The chosen identity, the board, the map and the ten best, for the change request.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Physical cell identity for one new cell", subtitle: res.best ? `Identity ${res.best.p}` : "No free identity", meta: TK.reportMeta(ctx, [["Position", `${res.o.lat}, ${res.o.lon}`]]), blocks: [{ svg: board(res, res.best ? res.best.p : -1), caption: "Every identity, tried once" }, ...(res.best ? [{ svg: map(res, res.best.p), caption: "Cells round the new one" }, { h: "Best free identities" }, { table: { headers: head(res.nr), rows: res.free.slice(0, 10).map((x) => row(x, res.nr)) } }] : [])] }, fmt) },
      { name: "All_identities_ranked", fmt: ["csv", "xlsx"], desc: "Every identity with its state, clash counts and score.", make: (res, fmt) => { const h = ["pci", "state", "clash_with", "same_mod3", "same_mod4", "same_mod30", "score"], r = res.free.concat(res.list.filter((x) => !x.free)).map((x) => [x.p, x.out ? "outside range" : x.col ? "collision" : x.con ? "confusion" : "free", x.col ? x.col.c : x.con ? x.con.c.c : "", x.m3, res.nr ? x.m4 : "", x.m30, x.cost]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Identities", headers: h, rows: r }]); } },
    ],
    tech: ["A new site goes on air tomorrow and needs three identities that do not hurt the cells round it", "Handover failures point at two cells with the same identity", "A vendor proposes an identity and you want to test that one number"],
  });
})();
