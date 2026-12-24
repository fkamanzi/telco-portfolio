/* CYB-06 Attack Chain Breaker */
(function () {
  const MAXP = 5000;
  /* sample: a made-up threat model at the level a risk workshop writes it down; stages and controls only */
  function sample() {
    const st = `step,from,to,stopped_by
S1,Stolen staff password,Office network,C01;C02
S2,Infected laptop,Office network,C03
S3,Supplier remote access,Management network,C04;C05
S4,Partner signalling link,Signalling gateway,C06
S5,Exposed web portal,Portal server,C07;C08
S6,Office network,Management network,C05;C09
S7,Portal server,Application network,C09;C10
S8,Application network,Charging system,C11
S9,Management network,Node administration,C04;C12
S10,Signalling gateway,Subscriber data read out,C06;C13
S11,Node administration,Subscriber data read out,C12;C14
S12,Node administration,Service switched off,C12;C15
S13,Charging system,Billing records changed,C11;C16
S14,Application network,Management network,C09
S15,Office network,Charging system,C10;C11
S16,Management network,Backup store,C17;C05
S17,Backup store,Service switched off,C17;C15`;
    const c = `control,name,cost,in_place
C01,Second factor for staff,18,no
C02,Password screening,4,yes
C03,Laptop protection,22,no
C04,Supplier access through one gateway,15,no
C05,Jump host for every administrator,24,no
C06,Signalling firewall rules,30,no
C07,Web filter before the portal,12,no
C08,Monthly portal patching,8,no
C09,Network zones with deny by default,35,no
C10,Service accounts limited to one use,9,no
C11,Two persons approve charging changes,6,no
C12,Recorded administrator sessions,20,no
C13,Home routing for roaming messages,28,no
C14,Limit on bulk subscriber queries,7,no
C15,Second approval for node shutdown,5,no
C16,Daily check of billing records,6,no
C17,Offline copy of backups,14,no`;
    return { steps: [{ name: "threat_model_steps.csv", data: st }], controls: [{ name: "controls_and_cost.csv", data: c }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const F = ctx.files; if (!F.steps.length || !F.controls.length) ctx.fail("The steps of your threat model and the list of controls are both needed.", [{ what: "Threat model steps", how: "step, from, to, stopped_by. One row per step between two stages, with the controls that would stop it, such as C01;C05." }, { what: "Controls", how: "control, name, cost, in_place." }]);
    const C = new Map(), E = [], strange = new Set(), noCost = [];
    for (const f of F.controls) { const t = await f.table(), a = t.idx([/^control$|^id|code/i]), n = t.idx([/name|descr|title/i]), k = t.idx([/cost|price|effort/i]), p = t.idx([/place|exist|active|done/i]); if (a < 0 || k < 0) ctx.fail(`${f.name} has no control or cost column.`, [{ what: "Columns", how: "control, name, cost, in_place. Cost can be money or days, in one unit for all." }]); t.rows.forEach((x) => { const id = String(x[a]).trim(), c = TK.num(x[k]), on = p >= 0 && /^(yes|y|1|true|done)/i.test(String(x[p]).trim()); if (!id) return; if (!(c >= 0) && !on) { noCost.push(id); return; } C.set(id, { id, n: n < 0 ? id : String(x[n]).trim() || id, c: c >= 0 ? c : 0, on }); }); }
    for (const f of F.steps) { const t = await f.table(), a = t.idx([/^from|source|before/i]), b = t.idx([/^to$|target|after|next/i]), s = t.idx([/stop|control|block|broken/i]), i = t.idx([/^step|^id/i]); if (a < 0 || b < 0 || s < 0) ctx.fail(`${f.name} lacks a from, to or stopped_by column.`, [{ what: "Columns", how: "step, from, to, stopped_by." }]); t.rows.forEach((x, k) => { const p = String(x[a]).trim(), q = String(x[b]).trim(); if (!p || !q || p === q) return; const cs = String(x[s]).split(/[;,|]/).map((v) => v.trim()).filter(Boolean); cs.forEach((c) => C.has(c) || strange.add(c)); E.push({ id: i < 0 ? `row ${k + 2}` : String(x[i]).trim(), a: p, b: q, cs: cs.filter((c) => C.has(c)) }); }); }
    if (!E.length) ctx.fail("The threat model has no usable step.", [{ what: "Steps", how: "At least one row with from and to." }]);
    const out = TK.groupBy(E, (e) => e.a), into = new Set(E.map((e) => e.b)), entry = TK.uniq(E.map((e) => e.a)).filter((n) => !into.has(n)), goal = TK.uniq(E.map((e) => e.b)).filter((n) => !out.has(n));
    if (!entry.length || !goal.length) ctx.fail("No chain has a clear beginning and end.", [{ what: "Beginning and end", how: "A beginning never stands in the to column, an end never stands in the from column. Remove the step that leads back." }]);
    ctx.step(0, strange.size || noCost.length ? "warn" : "ok", `${E.length} steps, ${entry.length} ways to begin, ${goal.length} ends, ${C.size} controls${strange.size || noCost.length ? `; left out: ${[...strange, ...noCost].join(", ")}` : ""}`);
    const paths = []; let more = false;
    entry.forEach((s) => { const seen = new Set([s]), cur = []; (function go(n) { if (paths.length >= MAXP) { more = true; return; } if (!out.has(n)) { paths.push(cur.slice()); return; } out.get(n).forEach((e) => { if (seen.has(e.b)) return; seen.add(e.b); cur.push(e); go(e.b); cur.pop(); seen.delete(e.b); }); })(s); });
    const P = paths.map((es) => ({ es, from: es[0].a, to: es[es.length - 1].b, cs: TK.uniq(es.flatMap((e) => e.cs)).sort() })); P.forEach((p) => { p.by = p.cs.filter((c) => C.get(c).on); });
    const open = P.filter((p) => !p.by.length), need = open.filter((p) => p.cs.length), naked = open.filter((p) => !p.cs.length);
    ctx.step(1, more ? "warn" : "ok", `${P.length} chains${more ? ` (stopped counting at ${MAXP})` : ""}, ${P.length - open.length} already broken by a control in place`);
    /* smallest set that touches every open chain: branch on the chain with fewest choices, drop a branch once it cannot win */
    const sets = []; TK.uniq(need.map((p) => p.cs.join("\u0001"))).map((k) => k.split("\u0001")).sort((a, b) => a.length - b.length).forEach((s) => { if (!sets.some((q) => q.every((c) => s.includes(c)))) sets.push(s); });
    const few = ctx.opts.aim === "few", val = (l) => { const c = Math.round(TK.sum(l.map((x) => C.get(x).c)) * 1e6) / 1e6, k = l.slice().sort().join(","); return few ? [l.length, c, k] : [c, l.length, k]; }, less = (a, b) => (a[0] !== b[0] ? a[0] < b[0] : a[1] !== b[1] ? a[1] < b[1] : a[2] < b[2]);
    let best = null, bv = null, tries = 0; const LIM = 400000, greedy = []; { let left = sets.slice(); while (left.length) { const cnt = {}; left.forEach((s) => s.forEach((c) => (cnt[c] = (cnt[c] || 0) + 1))); const c = Object.keys(cnt).sort((a, b) => cnt[b] / (few ? 1 : C.get(b).c || 1e-9) - cnt[a] / (few ? 1 : C.get(a).c || 1e-9) || (a < b ? -1 : 1))[0]; greedy.push(c); left = left.filter((s) => !s.includes(c)); } } best = greedy; bv = val(greedy);
    (function branch(pick, ban) { if (++tries > LIM) return; const v = val(pick); if (v[0] > bv[0] || (v[0] === bv[0] && v[1] > bv[1])) return; const left = sets.filter((s) => !s.some((c) => pick.includes(c))); if (!left.length) { if (less(v, bv)) { bv = v; best = pick.slice(); } return; } let s = null; for (const q of left) { const o = q.filter((c) => !ban.has(c)); if (!o.length) return; if (!s || o.length < s.length) s = o; } const nb = new Set(ban); for (const c of s) { branch(pick.concat(c), nb); nb.add(c); } })([], new Set());
    const exact = tries <= LIM && !more; best = best.slice().sort(); ctx.step(2, naked.length ? "bad" : exact ? "ok" : "warn", need.length ? `${best.length} controls at a cost of ${TK.fmt(TK.sum(best.map((c) => C.get(c).c)), 0)} break ${need.length} open chains${exact ? "" : " (a good set, not proved smallest)"}` : "no open chain needs a new control");
    const ctl = [...C.values()].map((c) => ({ ...c, hits: P.filter((p) => p.cs.includes(c.id)).length, open: need.filter((p) => p.cs.includes(c.id)).length, only: need.filter((p) => best.includes(c.id) && p.cs.filter((x) => best.includes(x)).length === 1 && p.cs.includes(c.id)).length, pick: best.includes(c.id) })).sort((a, b) => b.pick - a.pick || b.open - a.open || (a.id < b.id ? -1 : 1));
    ctx.step(3, "ok", `${ctl.filter((c) => c.pick && c.only).length} of the chosen controls stand alone on at least one chain`);
    return { E, C, P, open, need, naked, best, cost: TK.sum(best.map((c) => C.get(c).c)), all: TK.sum([...C.values()].filter((c) => !c.on).map((c) => c.c)), exact, few, ctl, entry, goal, more, unit: ctx.opts.unit || "" };
  }
  /* own picture: the stages as a chain, left to right; a chosen control is drawn as a gap in the link it breaks */
  function chain(res) {
    const w = 940, dep = new Map(), out = TK.groupBy(res.E, (e) => e.a); res.entry.forEach((n) => dep.set(n, 0)); for (let k = 0, ch = true; ch && k < 40; k++) { ch = false; res.E.forEach((e) => { if (dep.has(e.a) && (!dep.has(e.b) || dep.get(e.b) < dep.get(e.a) + 1) && dep.get(e.a) < 30) { dep.set(e.b, dep.get(e.a) + 1); ch = true; } }); }
    let D = Math.max(1, ...dep.values()); if (D > 12) D = 12; res.goal.forEach((g) => dep.set(g, D)); const L = (n) => Math.min(D, dep.get(n)), lay = TK.range(D + 1).map(() => []), link = [], via = new Map();
    dep.forEach((_, n) => lay[L(n)].push(n)); res.E.forEach((e, i) => { let q = e.a; const v = []; for (let k = L(e.a) + 1; k < L(e.b); k++) { const m = "\u0001" + i + ":" + k; lay[k].push(m); v.push([m, k]); link.push([q, m]); q = m; } if (L(e.b) > L(e.a)) link.push([q, e.b]); via.set(e, v); });   // a long link gets its own lane past the stages between
    const up = TK.groupBy(link, (l) => l[1]), dn = TK.groupBy(link, (l) => l[0]), Y = new Map(), rows = Math.max(...lay.map((l) => TK.sum(l.map((n) => (n[0] === "\u0001" ? 0.45 : 1))))), bw = Math.min(136, (w / (D + 1)) * 0.68), h = 26 + rows * 74 + 34, X = (n) => (L(n) * (w - bw)) / D; let s = "", tags = "";
    const place = (l) => { const tot = TK.sum(l.map((n) => (n[0] === "\u0001" ? 0.45 : 1))); let c = 0; l.forEach((n) => { const g = n[0] === "\u0001" ? 0.45 : 1; Y.set(n, 26 + ((h - 60) * (c + g / 2)) / tot); c += g; }); }; lay.forEach(place);
    for (let k = 0; k < 14; k++) (k % 2 ? lay.slice(0, -1).reverse() : lay.slice(1)).forEach((l) => { const mean = new Map(l.map((n) => { const q = (k % 2 ? dn : up).get(n); return [n, q ? TK.mean(q.map((x) => Y.get(x[k % 2 ? 1 : 0]))) : Y.get(n)]; })); l.sort((x, y) => mean.get(x) - mean.get(y)); place(l); });
    res.E.forEach((e, i) => {
      const on = e.cs.filter((c) => res.C.get(c).on), pk = e.cs.filter((c) => res.best.includes(c)), live = !on.length && !pk.length, col = live ? (e.cs.length ? "var(--amber)" : "var(--red)") : "var(--green)", x1 = X(e.a) + bw, y1 = Y.get(e.a), x2 = X(e.b), y2 = Y.get(e.b), pts = [[x1, y1]]; via.get(e).forEach(([m, k]) => { const x = (k * (w - bw)) / D; pts.push([x, Y.get(m)], [x + bw, Y.get(m)]); }); pts.push([x2, y2]);
      let d = `M${x1},${y1}`; if (x2 <= x1) d += `C${x1 + 60},${y1} ${x2 - 60},${y2} ${x2},${y2}`; else for (let k = 1; k < pts.length; k++) { const [p, q] = pts[k - 1], [u, v] = pts[k], m = (p + u) / 2; d += k % 2 ? `C${m},${q} ${m},${v} ${u},${v}` : `L${u},${v}`; }
      s += `<path d="${d}" fill="none" stroke="${col}" stroke-width="${live ? 3 : 2.4}"${live ? "" : ' stroke-dasharray="3 6"'}><title>${TK.esc(`${e.id}: ${e.a} to ${e.b}. Stopped by ${e.cs.map((c) => res.C.get(c).n).join(", ") || "nothing"}`)}</title></path>`;
      const t = on.concat(pk); if (t.length) { const same = res.E.filter((q) => q.a === e.a && q.cs.some((c) => t.includes(c) || res.best.includes(c) || res.C.get(c).on)), mid = pts.length > 2, tw = t.length * 30 + 6, f = same.length > 1 && !mid ? [0.62, 0.38][same.indexOf(e) % 2] : 0.5, u = 1 - f, px = mid ? (pts[1][0] + pts[2][0]) / 2 : pts[0][0] * (u * u * u + 1.5 * u * f) + pts[1][0] * (f * f * f + 1.5 * u * f), py = mid ? pts[1][1] : y1 * (u * u * u + 3 * u * u * f) + pts[1][1] * (f * f * f + 3 * u * f * f); tags += `<rect x="${px - tw / 2}" y="${py - 10}" width="${tw}" height="20" rx="4" fill="var(--surface)" stroke="${pk.length ? "var(--green)" : "var(--muted)"}" stroke-width="1.6"/><text x="${px}" y="${py + 4.5}" text-anchor="middle" class="vl" style="font-size:12px;fill:${pk.length ? "var(--green)" : "var(--muted)"}">${TK.esc(TK.viz.fit(t.join(" "), 12, true, tw + 4))}</text>`; }
    });
    dep.forEach((_, n) => { const y = Y.get(n), g = res.goal.includes(n), en = res.entry.includes(n), ls = TK.viz.lines(n, 12, true, bw - 12, 3), hh = 14 + ls.length * 15; s += `<rect x="${X(n)}" y="${y - hh / 2}" width="${bw}" height="${hh}" rx="${en ? 16 : 4}" fill="${g ? "var(--red)" : en ? "var(--navy)" : "var(--soft)"}"/>${ls.map((t, i) => `<text x="${X(n) + bw / 2}" y="${y + 4.5 + (i - (ls.length - 1) / 2) * 15}" text-anchor="middle" class="${g || en ? "vb" : "vl"}" style="font-size:12px">${TK.esc(t)}</text>`).join("")}`; }); s += tags;
    s += `<text x="0" y="14" class="vs">where a chain begins</text><text x="${w}" y="14" text-anchor="end" class="vs">what must not happen</text>`;
    let lx = 0; [["var(--green)", "3 5", "broken by a control"], ["var(--amber)", "", "still passable on its own"], ["var(--red)", "", "no control known"]].forEach(([c, d, t]) => { s += `<line x1="${lx}" x2="${lx + 28}" y1="${h - 9}" y2="${h - 9}" stroke="${c}" stroke-width="3" stroke-dasharray="${d}"/><text x="${lx + 35}" y="${h - 5}" class="vs">${t}</text>`; lx += 215; });
    return TK.viz.svg(w, h, s);
  }
  const S = (n, a, b) => (n === 1 ? a : b), mon = (r, v) => TK.fmt(v, v % 1 ? 1 : 0) + (r.unit ? ` ${r.unit}` : ""), stages = (p) => [p.es[0].a].concat(p.es.map((e) => e.b)).join(" / "), HD = ["Control", "Name", "Cost", "Chosen", "Open chains it breaks", "Chains only it breaks"], row = (c) => [c.id, c.n, c.c, c.on ? "in place" : c.pick ? "yes" : "no", c.open, c.only];
  TK.tool({
    code: "CYB-06", name: "Attack Chain Breaker", cat: "Network security", useTz: false,
    value: "Takes the threat model you drew, with the controls that stop each step, and finds the smallest or cheapest set of controls that breaks every chain.",
    who: "For security architects who have to defend a budget.",
    intro: "Load the steps from your risk workshop and your list of controls with cost. Every chain from a beginning to an end is followed, and the set of controls is searched until no better one can exist.",
    inputs: [
      { id: "steps", name: "Threat model steps", get: "your risk workshop", fmt: "CSV or Excel: step, from, to, stopped_by (C01;C05)", accept: ".csv,.xlsx,.txt" },
      { id: "controls", name: "Controls and cost", get: "your security plan", fmt: "CSV or Excel: control, name, cost, in_place (yes or no)", accept: ".csv,.xlsx,.txt" },
      { id: "aim", name: "Look for", get: "you", fmt: "Equal results are settled by the other measure.", choice: [["cheap", "The lowest total cost"], ["few", "The fewest controls"]] },
      { id: "unit", name: "Unit of cost", get: "you", fmt: "Shown behind every cost.", field: { type: "text", value: "million RWF", sample: true } },
    ],
    steps: ["Read the threat model", "Follow every chain", "Search the smallest set", "Test each control"],
    miss: "A control named in a step but absent from the list, or without a cost, is left out and named. A chain that no control stops is reported as unbreakable, never hidden.",
    limits: ["It works on stages and controls as you wrote them. It holds no knowledge of how an attack is carried out.", "A control is taken to stop its step completely. Give a weak control no place in stopped_by.", `It follows up to ${TK.fmt(MAXP)} chains. Above that, or on a very large search, it says that the set is good but not proved smallest.`],
    sources: [["R. M. Karp, Reducibility among combinatorial problems, 1972", "https://doi.org/10.1007/978-1-4684-2001-2_9", "the hitting set problem that this search solves exactly for models of workshop size"]],
    sampleNote: "The threat model, the controls and their costs are invented for this page.",
    sample, run, facts: (r) => ({ chains: r.P.length, open: r.open.length, unbreakable: r.naked.length, set: r.best.join(" "), set_size: r.best.length, cost: r.cost, all_cost: r.all }),
    verdict: (r) => `${r.P.length} ${S(r.P.length, "chain leads", "chains lead")} to something that must not happen, and ${r.open.length} ${S(r.open.length, "is", "are")} open today. ${r.best.length ? `<b>${r.best.length} ${S(r.best.length, "control", "controls")}</b> (${r.best.join(", ")}) at <b>${mon(r, r.cost)}</b> ${S(r.best.length, "breaks", "break")} ${r.naked.length ? "all but the unbreakable ones" : "them all"}, against ${mon(r, r.all)} for every control on the list.` : r.open.length ? "" : "No new control is needed."}${r.naked.length ? ` <b>${r.naked.length}</b> ${S(r.naked.length, "chain has", "chains have")} no control at all: add one first.` : ""}`,
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Open chains", v: String(res.open.length), d: `of ${res.P.length}, ${res.P.length - res.open.length} already broken`, state: res.open.length ? "bad" : "good" }, { k: "Controls to add", v: String(res.best.length), d: res.exact ? `${res.few ? "fewest" : "cheapest"} possible, proved` : "good set, not proved", state: res.exact ? "info" : "warn" }, { k: "Their cost", v: TK.fmt(res.cost, res.cost % 1 ? 1 : 0), d: `${res.unit || "in your unit"}; all controls ${TK.fmt(res.all, 0)}`, state: "info" }, { k: "Unbreakable chains", v: String(res.naked.length), d: res.naked.length ? "no control stops them" : "every chain has a control", state: res.naked.length ? "bad" : "good" }]));
      const c = chain(res); el.append(TK.ui.card("The chains and where they break", c, { svg: c, png: "attack_chains", src: "labels are the chosen controls and those in place" }));
      const pick = new Set(res.best), list = TK.h("div", { style: { display: "grid", gap: "2px 18px", gridTemplateColumns: "repeat(auto-fit,minmax(min(100%,300px),1fr))" } }), msg = TK.h("p", { style: { margin: "10px 0 0" }, role: "status" }), upd = () => { const left = res.open.filter((p) => !p.cs.some((x) => pick.has(x))), cost = TK.sum([...pick].map((x) => res.C.get(x).c)); msg.innerHTML = ""; msg.append(TK.h("b", `${left.length} of ${res.open.length} chains open, cost ${mon(res, cost)}. `), left.length ? `First one: ${stages(left[0])}.` : pick.size === res.best.length && res.best.every((x) => pick.has(x)) ? "This is the set found above." : `The set found above costs ${mon(res, res.cost)}.`); };
      res.ctl.filter((x) => !x.on).forEach((x) => { const b = TK.h("input", { type: "checkbox", id: "k_" + x.id, checked: x.pick, onchange: () => { b.checked ? pick.add(x.id) : pick.delete(x.id); upd(); }, style: { width: "22px", height: "44px", flex: "none", margin: "0" } }); list.append(TK.h("label", { for: "k_" + x.id, style: { display: "flex", gap: "10px", alignItems: "center", fontSize: "14.5px" } }, b, `${x.id} ${x.n} (${TK.fmt(x.c, x.c % 1 ? 1 : 0)})`)); });
      el.append(TK.ui.card("Try another set", TK.h("div", list, msg), { src: "tick the controls you would pay for" })); upd();
      el.append(TK.ui.card("Controls", TK.ui.table(HD, res.ctl.map((x) => { const r = row(x); r[3] = TK.ui.pill(r[3], x.on ? "navy" : x.pick ? "green" : "gray"); return r; }), { max: 40, dec: 1 }), { note: "Chains only it breaks: these open again if this one control of the set is dropped." }));
      el.append(TK.ui.card("Every chain", TK.ui.table(["Begins", "Ends", "Stages", "Broken by"], res.P.slice().sort((a, b) => !!a.by.length - !!b.by.length || a.cs.length - b.cs.length).map((p) => [p.from, p.to, stages(p), p.by.length ? `${p.by.join(", ")} (in place)` : p.cs.filter((x) => res.best.includes(x)).join(", ") || "nothing"]), { max: 20 })));
    },
    deliver: [
      { name: "Control_investment_case", fmt: ["pdf", "docx"], desc: "The chain picture, the chosen set with its cost, and what opens again if one control is dropped.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Control investment case", subtitle: `${res.best.length} controls break ${res.need.length} open chains`, meta: TK.reportMeta(ctx, [["Cost of the set", mon(res, res.cost)], ["Cost of every control", mon(res, res.all)]]), blocks: [{ svg: chain(res), caption: "Stages, chains and the controls that break them" }, { h: "Controls" }, { table: { headers: HD, rows: res.ctl.map(row) } }, { h: "Chains that no control stops" }, { p: res.naked.map(stages).join("; ") || "None." }] }, fmt) },
      { name: "Chain_and_control_table", fmt: ["xlsx"], desc: "All chains with the controls on them, and all controls with the chains they break.", make: (res) => TK.xlsx.write([{ name: "Chains", headers: ["begins", "ends", "stages", "controls_on_it", "broken_by"], rows: res.P.map((p) => [p.from, p.to, stages(p), p.cs.join(" "), p.by.concat(p.cs.filter((c) => res.best.includes(c))).join(" ")]) }, { name: "Controls", headers: HD, rows: res.ctl.map(row) }]) },
    ],
    tech: ["Turning a workshop drawing into a short list with a price", "Showing what reopens when one control is cut from the budget", "Checking whether controls already in place overlap"],
    seo: "Enter your threat model and control costs to find the smallest or cheapest set of security controls that breaks every chain, with proof and what-if ticks.",
  });
})();
