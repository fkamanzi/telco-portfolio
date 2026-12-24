/* AU-05 Drift Radar */
(function () {
  /* sample: settings of three kinds of node, nobody wrote a baseline; made up for this page, with plain setting names */
  function sample() {
    const r = TK.rng(9505), rows = [];
    const KIND = [["access router", "RT", 24, { "time.server.1": "10.9.0.11", "time.server.2": "10.9.0.12", "log.server": "10.9.1.20", "log.level": "warning", "login.max_tries": "3", "login.idle_minutes": "10", "routing.hello_seconds": "10", "routing.dead_seconds": "40", "interface.mtu": "9000", "qos.voice_queue": "priority", "qos.signalling_queue": "priority", "snmp.version": "3", "ssh.version": "2", "telnet.enabled": "false", "banner.enabled": "true" }],
      ["base station", "BS", 38, { "time.server.1": "10.9.0.11", "sync.source": "ptp", "sync.holdover_hours": "24", "cell.power_dbm": "43", "cell.tilt_deg": null, "handover.margin_db": "3", "handover.wait_ms": "320", "paging.cycle_ms": "1280", "access.barred": "false", "energy.sleep_night": "true", "inactivity.timer_s": "10", "ciphering.first": "aes", "integrity.first": "aes", "log.level": "warning" }],
      ["session gateway", "SG", 9, { "time.server.1": "10.9.0.11", "session.idle_minutes": "60", "charging.server.1": "10.7.0.21", "charging.server.2": "10.7.0.22", "charging.fail_action": "retry", "pool.address_lease_h": "12", "echo.interval_s": "60", "echo.tries": "5", "overload.start_pct": "80", "overload.stop_pct": "70", "log.level": "warning", "roaming.steering": "home" }]];
    KIND.forEach(([kind, pre, k, set]) => { for (let i = 1; i <= k; i++) { const id = pre + "-" + String(i).padStart(2, "0"); Object.entries(set).forEach(([s, v]) => {
      let x = v === null ? String(r.int(2, 8)) : v; if (v !== null && r() < 0.004) x = s.includes("level") ? "debug" : x;
      if (id === "RT-07" || id === "RT-08" || id === "RT-19") { if (s === "time.server.2") x = "10.4.0.12"; if (s === "log.server") x = "10.4.1.20"; if (s === "snmp.version") x = "2"; }        // built from an older template
      if (id === "RT-19") { if (s === "telnet.enabled") x = "true"; if (s === "login.max_tries") x = "10"; if (s === "banner.enabled") x = "false"; if (s === "login.idle_minutes") x = "0"; }
      if (id === "BS-14") { if (s === "ciphering.first") x = "null"; if (s === "handover.margin_db") x = "6"; if (s === "energy.sleep_night") x = "false"; } if (id === "BS-31" && s === "sync.holdover_hours") return; if (["BS-03", "BS-22"].includes(id) && s === "cell.power_dbm") x = "46"; if (id === "BS-09" && s === "inactivity.timer_s") x = "10.0";
      if (id === "SG-04") { if (s === "charging.fail_action") x = "continue"; if (s === "charging.server.2") x = "10.7.0.21"; } if (id === "SG-08" && s === "overload.stop_pct") x = "80";
      rows.push([id, kind, s, x]); }); } });
    return { settings: [{ name: "node_settings.csv", data: "node,type,setting,value\n" + rows.map((x) => x.join(",")).join("\n") }] };
  }
  /* 10, 10.0 and " 10 " are one value; words compare without capitals */
  const norm = (v) => { const s = String(v === null || v === undefined ? "" : v).trim(); return /^-?\d+(\.\d+)?$/.test(s) && s.replace(/\D/g, "").length < 15 ? String(Number(s)) : s.toLowerCase().replace(/\s+/g, " "); };
  async function run(ctx) {
    ctx.step(0, "run"); const minP = Math.max(3, Math.round(ctx.opts.peers) || 3), share = (ctx.opts.share || 0) / 100, nodes = new Map(); let n = 0;
    if (!(share > 0.5 && share <= 1)) ctx.fail("The share for a common value must lie above 50 % and up to 100 %.", [{ what: "Share for a common value", how: "For example 70." }]);
    if (!ctx.files.settings.length) ctx.fail("A settings export is needed.", [{ what: "Node settings", how: "One row per setting: node, type, setting, value. Or one row per node, with node, type and one column for each setting." }]);
    const put = (node, type, s, v) => { node = String(node).trim(); s = String(s).trim(); if (!node || !s) return; if (!nodes.has(node)) nodes.set(node, { node, type: String(type).trim() || "all nodes", set: new Map() }); nodes.get(node).set.set(s, String(v === null || v === undefined ? "" : v).trim()); n++; };
    for (const f of ctx.files.settings) for (const t of await f.sheets()) {
      const nd = t.idx([/^(node|ne|element|site|device|host|name)/i, /node|element/i]), ty = t.idx([/type|kind|role|model|class/i], { not: [nd] }), st = t.idx([/setting|parameter|attribute|key|^item/i], { not: [nd, ty] }), va = t.idx([/value|current/i], { not: [nd, ty, st] });
      if (nd < 0) { if (ctx.files.settings.length === 1 && (await f.sheets()).length === 1) ctx.fail(`${f.name} has no node column.`, [{ what: "Columns", how: "node, type, setting, value" }]); ctx.log(`${t.name}: no node column, left out`, "w"); continue; }
      if (st >= 0 && va >= 0) t.rows.forEach((x) => put(x[nd], ty < 0 ? "" : x[ty], x[st], x[va])); else t.rows.forEach((x) => t.headers.forEach((h, i) => { if (i !== nd && i !== ty && h) put(x[nd], ty < 0 ? "" : x[ty], h, x[i]); }));
    }
    if (!nodes.size) ctx.fail("No settings were found.", [{ what: "Node settings", how: "Check that the file has rows under node, type, setting, value." }]);
    const types = Array.from(TK.groupBy(nodes.values(), (x) => x.type), ([type, ns]) => ({ type, ns })).sort((a, b) => b.ns.length - a.ns.length || (a.type < b.type ? -1 : 1)), small = types.filter((t) => t.ns.length < minP), use = types.filter((t) => t.ns.length >= minP);
    ctx.step(0, small.length ? "warn" : "ok", `${nodes.size} nodes of ${types.length} kinds, ${TK.fmt(n)} settings${small.length ? `; ${small.map((t) => t.type).join(", ")}: too few peers to compare` : ""}`);
    if (!use.length) ctx.fail(`No kind of node has ${minP} or more peers.`, [{ what: "More nodes of one kind", how: "Load the export of all nodes of the same type, or lower the smallest group." }]);
    const setts = [], free = [], out = [], score = [];
    use.forEach(({ type, ns }) => {
      const keys = TK.uniq(ns.flatMap((x) => Array.from(x.set.keys()))).sort(), judged = [];
      keys.forEach((s) => { const c = new Map(); ns.forEach((x) => { const raw = x.set.has(s) ? x.set.get(s) : null, k = raw === null ? "\u0000" : norm(raw); if (!c.has(k)) c.set(k, { k, raw: raw === null ? "not set" : raw === "" ? "empty" : raw, ns: [] }); c.get(k).ns.push(x); });
        const vs = Array.from(c.values()).sort((a, b) => b.ns.length - a.ns.length || (a.k < b.k ? -1 : 1)), top = vs[0], p = top.ns.length / ns.length, q = { type, s, top: top.raw, share: p, vs, n: ns.length };
        if (p < share) { free.push(q); return; } judged.push(q); setts.push(q); vs.slice(1).forEach((v) => v.ns.forEach((x) => out.push({ node: x.node, type, s, now: v.raw, peers: top.raw, share: p, q })));
      });
      ns.forEach((x) => score.push({ node: x.node, type, judged: judged.length }));
    });
    const by = TK.groupBy(out, (o) => o.node); score.forEach((x) => { x.off = by.get(x.node) || []; x.pct = x.judged ? (x.off.length / x.judged) * 100 : 0; x.w = TK.sum(x.off.map((o) => o.share)); }); score.sort((a, b) => b.pct - a.pct || b.w - a.w || (a.node < b.node ? -1 : 1));
    ctx.step(1, "ok", `${setts.length} settings with a common value, ${free.length} that differ by design`);
    /* settings that drift together on exactly the same nodes point at one cause */
    const fam = Array.from(TK.groupBy(setts.filter((q) => q.vs.length > 1).flatMap((q) => q.vs.slice(1).map((v) => ({ q, v }))), (z) => z.q.type + "|" + z.v.ns.map((x) => x.node).sort().join(", ")), ([k, zs]) => ({ type: zs[0].q.type, nodes: zs[0].v.ns.map((x) => x.node).sort(), zs })).filter((f) => f.zs.length > 1 && f.nodes.length > 1).sort((a, b) => b.zs.length * b.nodes.length - a.zs.length * a.nodes.length);
    const drift = score.filter((x) => x.off.length); ctx.step(2, drift.length ? "warn" : "ok", `${out.length} settings off the common value on ${drift.length} nodes`); ctx.step(3, "ok", score.length ? `furthest out: ${score[0].node}, ${TK.fmt(score[0].pct, 1)} %` : "");
    setts.sort((a, b) => (b.n - b.vs[0].ns.length) - (a.n - a.vs[0].ns.length) || (a.s < b.s ? -1 : 1));
    return { types: use, small, setts, free, out, score, drift, fam, share, nodes: score.length };
  }
  /* own picture: a radar screen; the middle is "same as its peers", each kind of node has its slice, far out means far off */
  function radar(res, sel) {
    const w = 960, h = 540, cx = 300, cy = 268, R = 214, max = Math.max(10, ...res.score.map((x) => x.pct)), ring = TK.viz.nice(0, max, 4).ticks.filter((t) => t > 0 && t <= max * 1.001), rad = (p) => 26 + (R - 26) * Math.sqrt(p / max); let s = `<circle cx="${cx}" cy="${cy}" r="${R}" fill="var(--soft)"/>`;
    ring.forEach((t) => { s += `<circle cx="${cx}" cy="${cy}" r="${rad(t)}" fill="none" stroke="var(--line)" stroke-width="1.5"/>`; }); s += `<circle cx="${cx}" cy="${cy}" r="24" fill="var(--green)" opacity=".2"/>`;
    const tot = TK.sum(res.types.map((t) => t.ns.length + 4)); let a0 = -Math.PI / 2; const P = (a, r) => [cx + r * Math.cos(a), cy + r * Math.sin(a)], lab = [];
    const s0 = sel || (res.score[0] && res.score[0].node);
    res.types.forEach((t) => {
      const span = ((t.ns.length + 4) / tot) * 2 * Math.PI, e = P(a0, R), mid = a0 + span / 2, L = P(mid, R + 14); s += `<line x1="${cx}" y1="${cy}" x2="${e[0]}" y2="${e[1]}" stroke="var(--muted)" stroke-width="1"/>`;
      s += `<text x="${L[0]}" y="${L[1] + 4}" text-anchor="${Math.abs(Math.cos(mid)) < 0.35 ? "middle" : Math.cos(mid) > 0 ? "start" : "end"}" class="vl">${TK.viz.lines(t.type, 13, true, 78, 2).map((q, i, all) => `<tspan x="${L[0]}" dy="${i ? 16 : (1 - all.length) * 8 + (Math.sin(mid) < -0.8 ? -4 : 0)}">${TK.esc(q)}</tspan>`).join("")}</text>`;
      const ns = TK.sortBy(res.score.filter((x) => x.type === t.type), (x) => x.node), many = ns.length > 150;
      ns.forEach((x, i) => { const a = a0 + ((i + 2.5) / (t.ns.length + 4)) * span; if (x.node === s0) { const g = 0.07, p1 = P(a - g, R), p2 = P(a + g, R); s += `<path d="M${cx} ${cy}L${p1[0]} ${p1[1]}A${R} ${R} 0 0 1 ${p2[0]} ${p2[1]}Z" fill="var(--teal)" opacity=".22"/>`; } const inside = !x.off.length, p = inside ? P(a, 14 + (i % 2) * 6) : P(a, rad(x.pct)), c = inside ? "var(--green)" : x.pct >= max * 0.5 ? "var(--red)" : "var(--amber)"; s += `<circle cx="${p[0].toFixed(1)}" cy="${p[1].toFixed(1)}" r="${inside ? (many ? 1.6 : 2.6) : x.node === s0 ? 9 : 6}" fill="${c}"${x.node === s0 ? ' stroke="var(--ink)" stroke-width="2"' : ""} data-node="${TK.esc(x.node)}" style="cursor:pointer"><title>${TK.esc(`${x.node}: ${x.off.length} of ${x.judged} settings differ`)}</title></circle>`; if (!inside) lab.push({ x, p, a }); });
      a0 += span;
    });
    ring.forEach((t) => { s += `<text x="${cx + 4}" y="${cy - rad(t) + 13}" class="vs">${TK.fmt(t, t % 1 ? 1 : 0)} %</text>`; });
    const done = []; lab.sort((a, b) => b.x.pct - a.x.pct).slice(0, 12).forEach(({ x, p }) => { const tw = TK.viz.tw(x.node, 13, true), left = p[0] > cx + 60 && p[0] + 13 + tw > cx + R; const by = p[1] - 8, hit = (b) => done.some((d) => b < d[0] + d[2] && b + tw > d[0] && by < d[1] + 15 && by + 15 > d[1]); let bx = left ? p[0] - 13 - tw : p[0] + 12; if (hit(bx)) bx = left ? p[0] + 12 : p[0] - 13 - tw; if (hit(bx)) return; done.push([bx, by, tw]); s += `<text x="${bx}" y="${p[1] + 4}" class="vl">${TK.esc(x.node)}</text>`; });
    const n = res.score.find((x) => x.node === s0), X = 610; if (n) {
      s += `<text x="${X}" y="36" class="vt">${TK.esc(n.node)}</text><text x="${X}" y="55" class="vs">${TK.esc(n.type)} · ${n.off.length} of ${n.judged} settings differ from its peers</text>`;
      if (!n.off.length) s += `<text x="${X}" y="92" class="vl">Same as its peers in every judged setting.</text>`;
      TK.sortBy(n.off, (o) => -o.share).slice(0, 9).forEach((o, i) => { const y = 84 + i * 50, bw = 340; s += `<text x="${X}" y="${y}" class="vl">${TK.esc(TK.viz.fit(o.s, 13, true, 330))}</text><rect x="${X}" y="${y + 7}" width="${bw}" height="8" rx="4" fill="var(--red)" opacity=".55"/><rect x="${X}" y="${y + 7}" width="${bw * o.share}" height="8" rx="4" fill="var(--green)"/><text x="${X}" y="${y + 29}" class="vs">${TK.esc(TK.viz.fit(`here ${o.now} · ${TK.fmt(o.share * 100, 0)} % of peers have ${o.peers}`, 12, false, 340))}</text>`; });
      if (n.off.length > 9) s += `<text x="${X}" y="544" class="vs">and ${n.off.length - 9} more in the export</text>`;
    }
    return TK.viz.svg(w, h, s);
  }
  const pl = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b}`, OH = ["node", "type", "setting", "value_here", "common_value", "share_of_peers_pct"], OR = (res) => res.score.flatMap((x) => TK.sortBy(x.off, (o) => -o.share).map((o) => [o.node, o.type, o.s, o.now, o.peers, Math.round(o.share * 1000) / 10]));
  TK.tool({
    code: "AU-05", name: "Drift Radar", cat: "Network audit",
    value: "Compares each node with its peers of the same kind. The value most of them share becomes the reference, so nodes that drifted stand out even when nobody ever wrote a baseline.",
    who: "For configuration owners and auditors who inherit a network without a golden file.",
    intro: "Load one export with the settings of many nodes. Nodes are grouped by type, and each setting is judged only when a clear majority agrees on its value.",
    seo: "Find configuration drift without a baseline: each node is compared with its peers, outlier settings are listed and every node gets a drift score.",
    inputs: [
      { id: "settings", name: "Node settings", get: "configuration export or inventory of settings", fmt: "CSV or Excel: node, type, setting, value; or one row per node with a column for each setting", accept: ".csv,.xlsx,.txt" },
      { id: "share", name: "Share for a common value", get: "you", fmt: "A setting is judged only if at least this share of peers agrees.", field: { value: 75, unit: "%", min: 51, max: 100, step: 1, sample: true } },
      { id: "peers", name: "Smallest group of peers", get: "you", fmt: "Kinds with fewer nodes are not compared.", field: { value: 5, unit: "nodes", min: 3, step: 1, sample: true } },
    ],
    useTz: false, steps: ["Group the peers", "Find the common value", "List what differs", "Score each node"],
    miss: "Kinds of node with too few peers are named and left out. A setting that is absent on a node counts as a value of its own, shown as not set.",
    limits: ["The majority can be wrong. If all nodes share a bad value, nothing shows here: use a written baseline for that (Default Drift Scanner).", "Settings that differ by design, such as names, addresses or tilt, have no common value and are listed apart, not judged.", "Every setting weighs the same in the score. An unsafe value on one setting can matter more than five harmless ones."],
    sources: [["NIST SP 800-128", "https://csrc.nist.gov/pubs/sp/800/128/upd1/final", "security-focused configuration management: monitoring for unplanned differences"]],
    sample, run,
    facts: (r) => ({ nodes: r.nodes, judged: r.setts.length, by_design: r.free.map((q) => q.s).sort().join(" "), outliers: r.out.length, drifting_nodes: r.drift.length, furthest: r.score[0].node, furthest_pct: r.score[0].pct, ranking: r.score.slice(0, 5).map((x) => x.node).join(" "), top_setting_nodes: r.setts.length ? r.setts[0].n - r.setts[0].vs[0].ns.length : 0, templates: r.fam.length }),
    verdict: (r) => (r.drift.length ? `<b>${pl(r.drift.length, "node", "nodes")}</b> of ${r.nodes} ${r.drift.length === 1 ? "differs" : "differ"} from their peers, in ${pl(r.out.length, "setting", "settings")} altogether. The furthest out is <b>${r.score[0].node}</b>, off in ${r.score[0].off.length} of ${r.score[0].judged} settings.` + (r.fam.length ? ` ${r.fam[0].nodes.slice(0, 4).join(", ")}${r.fam[0].nodes.length > 4 ? " and others" : ""} share the same ${r.fam[0].zs.length} differences, which points to one cause.` : "") : `All ${r.nodes} nodes agree with their peers in the ${r.setts.length} settings that have a common value.`),
    render(res, el) {
      const f = res.score[0]; el.append(TK.ui.tiles([{ k: "Nodes that drifted", v: String(res.drift.length), d: `of ${res.nodes} compared`, state: res.drift.length ? "warn" : "good" }, { k: "Settings off the common value", v: TK.fmt(res.out.length), d: `${res.setts.length} settings judged`, state: res.out.length ? "warn" : "good" }, { k: "Furthest out", v: f.off.length ? f.node : "none", d: f.off.length ? `${TK.fmt(f.pct, 0)} % of its settings` : "all agree", state: f.off.length ? "bad" : "good" }, { k: "Differ by design", v: String(res.free.length), d: "no common value, not judged", state: "info" }]));
      const box = TK.h("div.vizbox", { html: radar(res) }), sel = TK.h("select", { id: "au05n", onchange: (e) => pick(e.target.value) }, (res.drift.length ? res.drift : res.score).slice(0, 300).map((x) => TK.h("option", { value: x.node }, `${x.node} · ${x.off.length} of ${x.judged} differ`))), pick = (n) => { res._sel = n; box.innerHTML = radar(res, n); };
      box.addEventListener("click", (e) => { const n = e.target.getAttribute && e.target.getAttribute("data-node"); if (n) { pick(n); if (res.drift.some((x) => x.node === n)) sel.value = n; } });
      const wrap = TK.h("div", box, TK.h("div.set", { style: { marginTop: "10px" } }, TK.h("label", { for: "au05n" }, "Point the beam at a node"), sel)); el.append(TK.ui.card("The radar", wrap, { svg: radar(res), png: "drift_radar", src: "middle: same as its peers · rings: share of settings that differ" }));
      if (res.fam.length) el.append(TK.ui.card("Differences that travel together", TK.ui.table(["Nodes", "Type", "Settings and value here"], res.fam.slice(0, 20).map((g) => [g.nodes.join(", "), g.type, g.zs.map((z) => `${z.q.s} = ${z.v.raw}`).join("; ")])), { note: "Exactly these nodes, and no others, hold these values. An old template or one forgotten change is the usual reason, so one correction can close the whole group." }));
      const off = res.setts.filter((q) => q.vs.length > 1); if (off.length) el.append(TK.ui.card("Settings where someone differs", TK.ui.table(["Setting", "Type", "Common value", "Share", "Other values (nodes)"], off.map((q) => [q.s, q.type, q.top, TK.pct(q.share, 0), q.vs.slice(1, 5).map((v) => `${v.raw} (${v.ns.slice(0, 4).map((x) => x.node).join(", ")}${v.ns.length > 4 ? ` and ${v.ns.length - 4} more` : ""})`).join("; ")]), { max: 25 })));
      if (res.free.length) el.append(TK.ui.card("Not judged: no common value", TK.ui.table(["Setting", "Type", "Different values", "Most frequent", "Its share"], res.free.map((q) => [q.s, q.type, q.vs.length, q.top, TK.pct(q.share, 0)]), { max: 15 })));
    },
    deliver: [
      { name: "Drift_list", fmt: ["csv", "xlsx"], desc: "Each setting off the common value, worst node first; the Excel file adds the scores and the common values.", make: (res, fmt) => (fmt === "csv" ? TK.csv.stringify(OH, OR(res)) : TK.xlsx.write([{ name: "Drift", headers: OH, rows: OR(res) }, { name: "Scores", headers: ["node", "type", "settings_off", "settings_judged", "drift_pct"], rows: res.score.map((x) => [x.node, x.type, x.off.length, x.judged, x.pct]) }, { name: "Common values", headers: ["type", "setting", "common_value", "share_pct"], rows: TK.sortBy(res.setts, (q) => q.type + q.s).map((q) => [q.type, q.s, q.top, q.share * 100]) }])) },
      { name: "Draft_baseline", fmt: ["csv"], desc: "The common value of each judged setting by type: a first draft for the baseline nobody wrote.", make: (res) => TK.csv.stringify(["type", "setting", "value", "share_of_nodes_pct"], TK.sortBy(res.setts, (q) => q.type + q.s).map((q) => [q.type, q.s, q.top, Math.round(q.share * 1000) / 10])) },
      { name: "Drift_report", fmt: ["pdf", "docx"], desc: "The radar, the groups that drifted together and the nodes to correct first.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Drift report", subtitle: `${res.drift.length} of ${res.nodes} nodes differ from their peers`, meta: TK.reportMeta(ctx), blocks: [{ svg: radar(res, res._sel), caption: "Middle: same as its peers. Rings: share of settings that differ" }].concat(res.fam.length ? [{ h: "Differences that travel together" }, { table: { headers: ["Nodes", "Settings and value here"], rows: res.fam.slice(0, 15).map((g) => [g.nodes.join(", "), g.zs.map((z) => `${z.q.s} = ${z.v.raw}`).join("; ")]) } }] : [], [{ h: "Settings to correct, worst node first" }, { table: { headers: ["Node", "Setting", "Here", "Peers", "Share"], rows: OR(res).slice(0, 60).map((x) => [x[0], x[2], x[3], x[4], x[5] + " %"]) } }]) }, fmt) },
    ],
    tech: ["Take over a network and see within one export which nodes were built differently", "Check a region after a mass change: every node should sit in the middle again", "Write the first baseline from what the majority already runs"],
  });
})();
