/* ALM-02 Clearance Walker */
(function () {
  const RANK = { critical: 0, major: 1, minor: 2, warning: 3 };
  /* sample: standing alarms after a power and transport event, with a dependency list that holds one loop; made up for this page */
  function sample() {
    const r = TK.rng(9202), T0 = Date.UTC(2026, 10, 3, 4, 10), dep = ["object,depends_on"], al = []; let id = 5000;
    const add = (o, a, s, m) => al.push([`T${++id}`, o, a, s, TK.fmtTime(T0 + m * 60000 + r() * 50000, { noZone: true, sec: true }) + "Z"]);
    const D = (a, b) => dep.push(`${a},${b}`);
    D("ROUTER-W", "RECTIFIER-W"); D("SWITCH-W1", "ROUTER-W"); D("SWITCH-W2", "ROUTER-W"); D("SWITCH-W2", "RECTIFIER-W"); D("ROUTER-E", "RECTIFIER-E"); D("SWITCH-E1", "ROUTER-E");
    D("CLOCK-A", "ROUTER-E"); D("CLOCK-B", "CLOCK-A"); D("CLOCK-A", "CLOCK-B"); D("VM-HOST-3", "SWITCH-E1"); D("MEDIA-GW-2", "VM-HOST-3"); D("MEDIA-GW-2", "CLOCK-A");
    ["SWITCH-W1", "SWITCH-W2", "SWITCH-E1"].forEach((sw, k) => { for (let i = 0; i < 9; i++) { const s = `S${201 + k * 9 + i}`; D(s, sw); if (k === 2 && i < 4) D(s, "CLOCK-B"); } });
    D("S230", "S205"); D("S231", "S205");
    add("RECTIFIER-W", "Rectifier module failed", "critical", 0); add("ROUTER-W", "Node restarted on battery", "major", 6); add("SWITCH-W1", "Uplink down", "critical", 7); add("SWITCH-W2", "Power input A lost", "major", 1);
    for (let i = 0; i < 18; i++) { const s = `S${201 + i}`; if (r() < 0.85) add(s, "Backhaul lost", "major", 8 + r() * 4); if (r() < 0.6) add(s, "Cell out of service", "critical", 9 + r() * 5); }
    add("S205", "Feeder cabinet water alarm", "minor", -300); add("S230", "Backhaul lost", "major", 12); add("S231", "Backhaul lost", "major", 12);
    add("CLOCK-A", "Reference lost", "major", 40); add("CLOCK-B", "Reference lost", "major", 41); add("MEDIA-GW-2", "Clock slip rate high", "minor", 44); for (let i = 0; i < 4; i++) add(`S${219 + i}`, "Phase error high", "minor", 45 + i);
    add("VM-HOST-3", "Disk nearly full", "minor", -2000); add("S224", "Antenna line fault", "major", -900); add("GENSET-9", "Service due", "warning", -4000);
    return { alarms: [{ name: "standing_alarms.csv", data: TK.csv.stringify(["ticket", "object", "alarm", "severity", "raised"], al) }], deps: [{ name: "dependencies.csv", data: dep.join("\n") }] };
  }
  const nodeOf = (obj, known) => { let s = String(obj).trim(); const o = s; while (s) { if (known.has(s)) return s; const i = Math.max(s.lastIndexOf("/"), s.lastIndexOf(","), s.lastIndexOf(":")); if (i <= 0) break; s = s.slice(0, i).trim(); } return o; };
  async function run(ctx) {
    ctx.step(0, "run"); const need = [{ what: "Standing alarms", how: "One row per open alarm: object and alarm name; severity, raise time and ticket number are used when present." }, { what: "Dependencies", how: "One row per pair: object, depends_on. An object may depend on several others." }];
    if (!ctx.files.alarms.length || !ctx.files.deps.length) ctx.fail("The open alarms and the dependency list are both needed.", need);
    const up = new Map(), known = new Set(), al = []; let self = 0;
    for (const f of ctx.files.deps) { const t = await f.table(), b = t.idx([/depends|needs|parent|upper/i]), a = t.idx([/^object/i, /child|node|name|object/i], { not: [b] }); if (a < 0 || b < 0) ctx.fail(`${f.name} needs the columns object and depends_on. It has: ${t.headers.join(", ")}.`, [need[1]]); t.rows.forEach((r) => { const x = String(r[a] ?? "").trim(), y = String(r[b] ?? "").trim(); if (!x || !y) return; if (x === y) { self++; return; } known.add(x); known.add(y); if (!up.has(x)) up.set(x, new Set()); up.get(x).add(y); }); }
    for (const f of ctx.files.alarms) { const t = await f.table(), c = TK.alarm.cols(t), ob = t.idx([/^(object|node|ne|source|managed.?object|resource|element)$/i, /object|node|source|element/i]), tk = t.idx([/ticket|^id$|alarm.?id/i]); if (ob < 0 || c.name < 0) ctx.fail(`${f.name} needs an object and an alarm name column. It has: ${t.headers.join(", ")}.`, [need[0]]); t.rows.forEach((r) => { const o = String(r[ob] ?? "").trim(); if (!o) return; al.push({ id: tk < 0 ? String(al.length + 1) : String(r[tk]), obj: o, node: nodeOf(o, known), name: String(r[c.name] ?? ""), sev: c.sev < 0 ? "" : String(r[c.sev]).toLowerCase().trim(), t: c.raise < 0 ? NaN : TK.parseTime(r[c.raise]) }); }); }
    if (!known.size) ctx.fail("The dependency file holds no pair of two different objects.", [need[1]]); if (!al.length) ctx.fail("The alarm file holds no row with an object name.", [need[0]]);
    ctx.step(0, "ok", `${al.length} standing alarms, ${TK.fmt(known.size)} objects with dependencies`);
    // loops: strongly connected groups (Tarjan, without recursion)
    const idx = new Map(), low = new Map(), on = new Set(), stk = [], grp = new Map(), loops = []; let n = 0;
    for (const s of known) { if (idx.has(s)) continue; const work = [[s, null]]; while (work.length) { const top = work[work.length - 1], v = top[0]; if (!top[1]) { idx.set(v, n); low.set(v, n++); stk.push(v); on.add(v); top[1] = Array.from(up.get(v) || []); } if (top[1].length) { const w = top[1].pop(); if (!idx.has(w)) work.push([w, null]); else if (on.has(w)) low.set(v, Math.min(low.get(v), idx.get(w))); } else { work.pop(); if (work.length) { const p = work[work.length - 1][0]; low.set(p, Math.min(low.get(p), low.get(v))); } if (low.get(v) === idx.get(v)) { const g = []; let w; do { w = stk.pop(); on.delete(w); g.push(w); } while (w !== v); g.sort(); g.forEach((x) => grp.set(x, g[0])); if (g.length > 1) loops.push(g); } } } }
    loops.sort((a, b) => (a[0] < b[0] ? -1 : 1)); ctx.step(1, loops.length || self ? "warn" : "ok", loops.length ? `${loops.length} loop: ${loops.map((g) => g.join(", ")).join("; ")}` : "no loop in the dependencies");
    const G = (o) => grp.get(o) || o, mem = new Map(); grp.forEach((g, o) => { if (!mem.has(g)) mem.set(g, []); mem.get(g).push(o); });
    const memo = new Map(), above = (g) => { if (memo.has(g)) return memo.get(g); const seen = new Set(), q = [g]; while (q.length) for (const o of mem.get(q.pop()) || []) for (const p of up.get(o) || []) { const h = G(p); if (h !== g && !seen.has(h)) { seen.add(h); q.push(h); } } memo.set(g, seen); return seen; };
    const units = new Map(); al.forEach((a) => { a.g = G(a.node); if (!units.has(a.g)) units.set(a.g, { g: a.g, xs: [] }); units.get(a.g).xs.push(a); });
    units.forEach((u) => { u.wait = new Set(Array.from(above(u.g)).filter((h) => units.has(h))); u.loop = (mem.get(u.g) || []).length > 1 ? mem.get(u.g).slice().sort() : null; u.sev = Math.min(...u.xs.map((a) => RANK[a.sev] ?? 4)); u.t = Math.min(...u.xs.map((a) => (Number.isFinite(a.t) ? a.t : Infinity))); });
    const res = { al, units, loops, self, deps: known.size, plan: plan(units, new Map()) };
    res.hands = TK.sum(res.plan.map((s) => s.u.xs.length)); res.alone = al.length - res.hands;
    ctx.step(2, "ok", `${res.plan.length} steps by hand; ${res.alone} alarms should clear with them`); return res;
  }
  /* next step = the free object that lets most alarms clear; still: objects the user found standing after their parents were cleared */
  function plan(units, still, done) {
    const open = new Map(units), out = [], lower = new Map(), cnt = new Map(); units.forEach((u) => { cnt.set(u.g, u.wait.size); u.wait.forEach((h) => { if (!lower.has(h)) lower.set(h, []); lower.get(h).push(u); }); });
    // take g away and let everything clear whose alarmed parents are all gone; what the user marked as still standing stays and holds back those under it
    const take = (g) => { const q = [g], gone = []; open.delete(g); while (q.length) for (const x of lower.get(q.pop()) || []) { const c = cnt.get(x.g) - 1; cnt.set(x.g, c); if (!c && open.has(x.g) && !still.has(x.g)) { open.delete(x.g); gone.push(x); q.push(x.g); } } return gone; };
    const gain = (g) => { const q = [g], d = new Map(); let k = 0; while (q.length) for (const x of lower.get(q.pop()) || []) { const c = (d.get(x.g) || 0) + 1; d.set(x.g, c); if (c === cnt.get(x.g) && open.has(x.g) && !still.has(x.g)) { k += x.xs.length; q.push(x.g); } } return k; };
    (done || []).forEach((g) => { const u = open.get(g); if (u) out.push({ u, clears: take(g), done: true }); });
    while (open.size) { let best = null; open.forEach((u) => { if (cnt.get(u.g)) return; const k = lower.has(u.g) ? gain(u.g) : 0; if (!best || k > best.k || (k === best.k && (u.sev < best.u.sev || (u.sev === best.u.sev && (u.t < best.u.t || (u.t === best.u.t && u.g < best.u.g)))))) best = { u, k }; }); out.push({ u: best.u, clears: take(best.u.g) }); }
    return out;
  }
  const label = (u) => (u.loop ? `Loop ${u.loop.join(" and ")}` : u.g), nA = (n) => `${n} alarm${n === 1 ? "" : "s"}`, left = (steps, tot) => { let r = tot; return steps.map((s) => (r -= s.u.xs.length + TK.sum(s.clears.map((c) => c.xs.length)))); };
  /* own picture: a staircase, each tread is what still stands before the step */
  function stairs(steps, tot, w, cur) {
    const n = steps.length, rest = left(steps, tot), phone = w < 700, rh = phone ? 40 : 34, L = phone ? 206 : 300, bw = w - L - 96, T = 26; let s = `<text x="0" y="13" class="vs">Step and object to work on</text><text x="${L}" y="13" class="vs">Alarms standing before the step</text>`, prev = tot;
    steps.slice(0, 24).forEach((x, i) => {
      const y = T + i * rh, a = x.u.xs.length, c = TK.sum(x.clears.map((u) => u.xs.length)), k = bw / tot, wr = rest[i] * k, wc = c * k, wa = Math.max(2, a * k);
      if (i === cur) s += `<rect x="0" y="${y}" width="${w}" height="${rh}" rx="6" fill="var(--soft)"/>`;
      s += `<circle cx="12" cy="${y + rh / 2}" r="11" fill="${x.done ? "var(--green)" : x.u.loop ? "var(--red)" : "var(--teal)"}"/><text x="12" y="${y + rh / 2 + 4}" text-anchor="middle" class="vb">${i + 1}</text><text x="30" y="${y + rh / 2 + 4}" class="vl">${TK.esc(TK.viz.fit(label(x.u), 13, true, L - 38))}</text>`;
      s += `<rect x="${L}" y="${y + 6}" width="${Math.max(0, wr).toFixed(1)}" height="${rh - 12}" fill="var(--line)"/><rect x="${(L + wr).toFixed(1)}" y="${y + 6}" width="${wc.toFixed(1)}" height="${rh - 12}" fill="var(--teal)" opacity=".45"/><rect x="${(L + wr + wc).toFixed(1)}" y="${y + 6}" width="${wa.toFixed(1)}" height="${rh - 12}" fill="var(--teal)"/>`;
      s += `<text x="${w}" y="${y + rh / 2 + 4}" text-anchor="end" class="vv">${prev} to ${rest[i]}</text>`; prev = rest[i];
    });
    const y = T + Math.min(n, 24) * rh + 8; let x = 0; [["var(--teal)", 1, "cleared by hand"], ["var(--teal)", 0.45, "expected to clear with it"], ["var(--line)", 1, "still standing"]].forEach(([c, o, t]) => { s += `<rect x="${x}" y="${y}" width="12" height="12" fill="${c}" opacity="${o}"/><text x="${x + 17}" y="${y + 11}" class="vs">${t}</text>`; x += TK.viz.tw(t, 12) + 40; });
    if (n > 24) s += `<text x="${w}" y="${y + 11}" text-anchor="end" class="vs">${n - 24} more steps in the export</text>`;
    return TK.viz.svg(w, y + 20, s);
  }
  const W = () => (typeof innerWidth !== "undefined" && innerWidth < 640 ? 600 : 940);
  const rowsOf = (res) => { let k = 0; return res.plan.flatMap((s, i) => s.u.xs.map((a) => [++k, i + 1, "clear by hand", a]).concat(s.clears.flatMap((u) => u.xs.map((a) => [++k, i + 1, a.t < s.u.t - 600000 ? "watch: older than the step" : "should clear with the step", a])))).map(([o, st, how, a]) => [o, st, how, a.obj, a.name, a.sev, a.id, TK.fmtTime(a.t, { noZone: true })]); };
  function walk(res) {
    const still = new Map(), done = []; const box = TK.h("div"), draw = () => {
      const p = plan(res.units, still, done), i = done.length, x = p[i]; box.innerHTML = ""; const tot = res.al.length;
      const B = (t, f, c) => TK.h("button.btn.small" + (c || ""), { type: "button", onclick: f }, t);
      box.append(TK.h("div.vizbox", { html: stairs(p, tot, W(), i) }));
      const last = done.length ? p[i - 1] : null;
      if (last && last.clears.length + Array.from(still.values()).filter((g) => g === last.u.g).length) {
        box.append(TK.h("p.note", `After ${label(last.u)}, check these. Press any that is still standing: it has its own fault and becomes a step.`));
        box.append(TK.h("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", margin: "8px 0" } }, last.clears.slice(0, 40).map((u) => B(`${u.g} (${u.xs.length})`, () => { still.set(u.g, last.u.g); draw(); })), Array.from(still).filter(([, g]) => g === last.u.g).map(([u]) => TK.h("button.btn.small", { type: "button", "aria-pressed": "true", style: { borderColor: "var(--red)", color: "var(--red)" }, onclick: () => { still.delete(u); draw(); } }, `${u}: still standing`))));
      }
      if (x) box.append(TK.ui.findings([{ t: `Step ${i + 1} of ${p.length}: ${label(x.u)}`, x: `${x.u.xs.map((a) => a.name).join("; ")}. ${x.u.loop ? "These objects wait for each other, so no order exists: agree where to break the loop. " : ""}${x.clears.length ? `Expect ${nA(TK.sum(x.clears.map((u) => u.xs.length)))} to clear with it, on ${x.clears.slice(0, 10).map((u) => u.g).join(", ")}${x.clears.length > 10 ? " and others" : ""}.` : "Nothing else clears with it."}`, tone: x.u.loop ? "red" : "teal" }]));
      else box.append(TK.ui.findings([{ t: "All steps are done", x: "Compare with the live alarm list before you close the work.", tone: "green" }]));
      box.append(TK.h("div", { style: { display: "flex", gap: "8px", flexWrap: "wrap", marginTop: "12px" } }, x ? B(`${x.u.loop ? "The loop" : x.u.g} is cleared, next step`, () => { done.push(x.u.g); draw(); }) : null, done.length ? B("Back one step", () => { const g = done.pop(); Array.from(still).forEach(([u, h]) => { if (h === g) still.delete(u); }); draw(); }) : null, done.length ? B("Start again", () => { done.length = 0; still.clear(); draw(); }) : null));
    }; draw(); return box;
  }
  TK.tool({
    code: "ALM-02", name: "Clearance Walker", cat: "Alarms and faults",
    value: "Puts standing alarms in the order to clear them, cause before effect, and walks you through one step at a time with the alarms that should disappear at each.",
    who: "For NOC engineers and field teams working down a long alarm list.",
    intro: "Load the open alarms and a list of what depends on what. An alarm that hangs under another alarmed object waits for it, so your hands go only to the objects with nothing alarmed above them.",
    inputs: [
      { id: "alarms", name: "Standing alarms", get: "active alarm list of the management system", fmt: "CSV or Excel: object, alarm name; severity, raise time and ticket number if you have them", accept: ".csv,.xlsx,.txt" },
      { id: "deps", name: "Dependencies", get: "inventory, or a list your team keeps", fmt: "CSV or Excel: object, depends_on. One row per pair", accept: ".csv,.xlsx,.txt" },
    ],
    steps: ["Read both files", "Look for loops", "Order the steps"],
    miss: "An alarm on an object without dependencies becomes its own step. A missing object column stops the run.",
    limits: ["It says what should clear, from your dependency list. Only the live alarm list says what did clear.", "An object with two parents waits until both are clear, even where one path would be enough.", "The walk lives in the open page. Reload it and you start from step 1."],
    sources: ["The order is a topological sort: no object comes before one it depends on. Among the free objects, the one that lets most alarms clear goes first, then the more severe, then the older.", ["ITU-T X.733", "https://www.itu.int/rec/T-REC-X.733", "the severity names critical, major, minor and warning"]],
    sample, run, useTz: true,
    facts: (r) => ({ alarms: r.al.length, steps: r.plan.length, order: r.plan.map((s) => s.u.g).join(" "), first_clears: r.plan[0].u.xs.length + TK.sum(r.plan[0].clears.map((u) => u.xs.length)), by_hand: r.hands, by_themselves: r.alone, loops: r.loops.map((g) => g.join("+")).join(" ") }),
    verdict: (r) => { const a = r.plan[0], k = a.u.xs.length + TK.sum(a.clears.map((u) => u.xs.length)); return `Start with <b>${label(a.u)}</b>: ${k} of the ${nA(r.al.length)} should go with that step. ${r.alone ? `The whole list takes <b>${r.plan.length} step${r.plan.length === 1 ? "" : "s"}</b>, and ${r.alone} alarm${r.alone === 1 ? " needs" : "s need"} no hands at all.` : "No alarm hangs under another, so each object is its own job."}${r.loops.length ? ` ${r.loops.length === 1 ? "One loop" : `${r.loops.length} loops`} in the dependency list must be broken by hand.` : ""}`; },
    render(res, el) {
      const a = res.plan[0]; el.append(TK.ui.tiles([{ k: "First object", v: a.u.g, d: a.u.xs[0].name, state: "bad" }, { k: "Steps by hand", v: String(res.plan.length), d: `for ${nA(res.al.length)}`, state: "info" }, { k: "Should clear alone", v: String(res.alone), d: TK.pct(res.alone / res.al.length, 0) + " of the list", state: "good" }, { k: "Loops found", v: String(res.loops.length), d: res.loops.length ? res.loops[0].join(", ") : "the list is clean", state: res.loops.length ? "warn" : "good" }]));
      el.append(TK.ui.card("Walk down the list", walk(res), { svg: stairs(res.plan, res.al.length, 940, -1), png: "clearance_steps", src: "press the button after each step" }));
      if (res.loops.length || res.self) el.append(TK.ui.card("Loops in the dependency list", TK.ui.findings(res.loops.map((g) => ({ t: g.join(", "), x: "Each of these depends on the other, directly or through the rest of the group. One of the rows is wrong, or the two really feed each other and need an agreed starting point.", tone: "red" })).concat(res.self ? [{ t: `${res.self} rows name an object as its own parent`, x: "They were left out.", tone: "amber" }] : []))));
      el.append(TK.ui.card("Every alarm in clearing order", TK.ui.table(["Order", "Step", "How", "Object", "Alarm", "Severity", "Ticket", "Raised (UTC)"], rowsOf(res), { max: 20 }), { note: "An alarm marked watch was raised more than ten minutes before the one it hangs under, so it may have a fault of its own." }));
    },
    deliver: [
      { name: "Clearance_order", fmt: ["xlsx", "csv"], desc: "Every alarm with its step and whether it needs hands or should clear by itself.", make: (res, fmt) => { const h = ["order", "step", "how", "object", "alarm", "severity", "ticket", "raised_utc"], r = rowsOf(res); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Order", headers: h, rows: r }, { name: "Steps", headers: ["step", "object", "alarms_by_hand", "alarms_that_follow", "standing_after"], rows: res.plan.map((s, i) => [i + 1, label(s.u), s.u.xs.length, TK.sum(s.clears.map((u) => u.xs.length)), left(res.plan, res.al.length)[i]]) }]); } },
      { name: "Field_step_sheet", fmt: ["pdf", "docx"], desc: "One page of steps for the team on site, with room to tick what cleared.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Clearance steps", subtitle: `${res.plan.length} steps for ${nA(res.al.length)}`, meta: TK.reportMeta(ctx), blocks: [{ svg: stairs(res.plan, res.al.length, 940, -1), caption: "What each step should remove" }, { table: { headers: ["Step", "Object", "Alarms to clear", "Should follow", "Done"], rows: res.plan.map((s, i) => [i + 1, label(s.u), s.u.xs.map((a) => a.name).join("; "), s.clears.map((u) => u.g).join(", ") || "none", ""]) } }] }, fmt) },
    ],
    money: { terms: [{ id: "n", label: "Alarms that need no hands", auto: (r) => r.alone }, { id: "m", label: "Minutes to open and check one", ph: "e.g. 6" }, { id: "k", label: "Lists like this in a year", ph: "e.g. 120" }, { id: "p", label: "Cost of one engineer hour", unit: "RWF", ph: "e.g. 9000" }], ops: ["×", "×", "×"], expr: "n*m*k*p/60", result: "Work not started in a year", unit: "RWF" },
    tech: ["After a storm: work down two hundred open alarms from the top of the tree", "Night shift handover: say which step you reached and what should be gone", "Dependency list upkeep: loops and self references are named so that somebody can correct them"],
    seo: "Order standing alarms by dependency, see which will clear by themselves, and walk the list step by step in your browser.",
  });
})();
