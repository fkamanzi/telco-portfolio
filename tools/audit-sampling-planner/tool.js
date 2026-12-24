/* CMP-10 Audit Sampling Planner */
(function () {
  const STR = ["CDR correction", "Tariff change", "Access review", "Backup restore", "Configuration change"];
  /* log factorials, grown on demand */
  const LF = [0]; const lf = (n) => { for (let i = LF.length; i <= n; i++) LF.push(LF[i - 1] + Math.log(i)); return LF[n]; };
  const lc = (n, k) => (k < 0 || k > n ? -Infinity : lf(n) - lf(k) - lf(n - k));
  /* chance of c errors or fewer in n items: list of N items that holds K errors, or a constant rate p */
  const hyper = (c, n, N, K) => { let s = 0; const b = lc(N, n); for (let x = Math.max(0, n - (N - K)); x <= Math.min(c, n, K); x++) s += Math.exp(lc(K, x) + lc(N - K, n - x) - b); return Math.min(1, s); };
  const binom = (c, n, p) => { if (p <= 0) return 1; if (p >= 1) return c >= n ? 1 : 0; let s = 0; for (let x = 0; x <= Math.min(c, n); x++) s += Math.exp(lc(n, x) + x * Math.log(p) + (n - x) * Math.log(1 - p)); return Math.min(1, s); };
  const least = (lo, hi, ok) => { while (lo < hi) { const m = (lo + hi) >> 1; if (ok(m)) hi = m; else lo = m + 1; } return lo; };
  /* smallest sample: for each allowed number of errors c, the least n that keeps the risk within bounds; the first c that covers the expected errors wins */
  function plan(N, o) {
    const a = 1 - o.conf / 100, K = Math.min(N, Math.ceil((N * o.tol) / 100 - 1e-9)), risk = o.method === "hyper" ? (c, n) => hyper(c, n, N, K) : (c, n) => binom(c, n, o.tol / 100), top = o.method === "hyper" ? N : 200000;
    for (let c = 0; c <= 400; c++) { if (risk(c, top) > a + 1e-12) { if (o.method === "hyper") return { n: N, c: K - 1, K, risk: 0, full: true }; continue; } const n = least(c + 1, top, (m) => risk(c, m) <= a + 1e-12); if (n >= N) return { n: N, c: Math.max(0, K - 1), K, risk: 0, full: true }; if (Math.ceil((o.exp / 100) * n - 1e-9) <= c) return { n, c, K, risk: risk(c, n), full: false }; }
    return null;
  }
  /* highest error rate still believable after k errors in n */
  function upper(k, n, N, o) {
    const a = 1 - o.conf / 100; if (!n) return NaN; if (n >= N) return k / N;
    if (o.method === "hyper") { const first = least(k, N - (n - k) + 1, (K) => K > N - (n - k) || hyper(k, n, N, K) <= a); return (first - 1) / N; }
    if (k >= n) return 1; let lo = k / n, hi = 1; for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (binom(k, n, m) > a) lo = m; else hi = m; } return hi;
  }
  const hex = async (s) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", TK.utf8(s))), (b) => b.toString(16).padStart(2, "0")).join("");
  /* split of n over the strata: shares rounded by largest remainder, then a floor for small strata */
  function split(sizes, n, floor) {
    const N = TK.sum(sizes), raw = sizes.map((s) => (n * s) / N), out = raw.map(Math.floor); let left = n - TK.sum(out);
    raw.map((x, i) => [x - Math.floor(x + 1e-12), i]).sort((p, q) => (Math.abs(q[0] - p[0]) > 1e-9 ? q[0] - p[0] : p[1] - q[1])).forEach(([, i]) => { if (left > 0 && out[i] < sizes[i]) { out[i]++; left--; } });
    return out.map((x, i) => Math.min(sizes[i], Math.max(x, floor)));
  }
  async function pick(items, seed, strata, alloc) {
    const out = [], by = TK.groupBy(items, (i) => i.s);
    for (const [k, s] of strata.entries()) { const xs = await Promise.all((by.get(s) || []).map(async (it) => [await hex(seed + "|" + it.id), it])); xs.sort((a, b) => (a[0] < b[0] ? -1 : 1)); xs.slice(0, alloc[k]).forEach(([h, it], i) => out.push({ ...it, h, r: i + 1 })); }
    return out;
  }
  const strataOf = (items) => TK.uniq(items.map((i) => i.s)).sort((a, b) => (a < b ? -1 : 1));
  async function sample() {
    const r = TK.rng(1010), rows = ["item_id,record_type,date,amount_rwf"], items = [], w = [0.46, 0.2, 0.17, 0.05, 0.12];
    for (let i = 0; i < 3200; i++) { let u = r(), k = 0; while (u > w[k]) u -= w[k++]; const id = "R" + (20001 + i), s = STR[k]; items.push({ id, s }); rows.push([id, s, TK.fmtTime(Date.UTC(2026, 9, 1 + Math.floor(i / 52)), { dateOnly: true }), Math.round(Math.exp(9 + 1.4 * r.norm()))].join(",")); }
    const p = plan(items.length, { tol: 5, exp: 1.5, conf: 95, method: "hyper" }), st = strataOf(items), pk = await pick(items, "2026-Q4", st, split(st.map((s) => items.filter((i) => i.s === s).length), p.n, 5));
    const wrong = { "Access review": "approval missing", "Configuration change": "no rollback plan on file" }; let bad = 0; const res = ["item_id,result,note"];
    pk.forEach((x, i) => { const e = bad < 4 && wrong[x.s] && i % 7 === 3; if (e) bad++; res.push([x.id, e ? "error" : "ok", e ? wrong[x.s] : ""].join(",")); });
    return { list: [{ name: "records_october_november.csv", data: rows.join("\n") }], results: [{ name: "checked_items.csv", data: res.join("\n") }] };
  }
  async function run(ctx) {
    const o = ctx.opts; ctx.step(0, "run");
    if (!(o.tol > 0 && o.tol < 100)) ctx.fail("The tolerable error must lie between 0 and 100 %.", [{ what: "Tolerable error", how: "The highest share of wrong items you could accept in the whole list, for example 5." }]);
    if (!(o.exp >= 0) || o.exp >= o.tol) ctx.fail("The expected error must be lower than the tolerable error.", [{ what: "Expected error", how: "The share of wrong items you expect from last time. When it is as high as the limit, no sample can pass: check the whole list." }]);
    if (!(o.conf >= 50 && o.conf < 100)) ctx.fail("Confidence must be from 50 to 99.9 %.", [{ what: "Confidence", how: "95 is the usual figure; 90 when other checks also cover the risk." }]);
    if (!ctx.files.list.length) ctx.fail("The list to be sampled is needed.", [{ what: "Population list", how: "One row per item, with an item number. A column for the type or site gives the strata." }]);
    const items = [], seen = new Set(); let twice = 0, blank = 0, noS = false;
    for (const f of ctx.files.list) {
      const t = await f.table(), a = t.idx([/^(item|record|ticket|change|invoice).*(id|no|num)/i, /^id$/i, /(^|_| )id$/i, /item|reference|number/i]), s = t.idx([/strat/i, /type|class|categor|group/i, /site|region|branch|node/i], { not: [a] });
      if (a < 0) ctx.fail(`${f.name} has no item number column.`, [{ what: "Columns", how: "item_id is needed; record_type (or any column for the strata) is optional." }]);
      if (s < 0) noS = true; t.rows.forEach((x) => { const id = String(x[a]).trim(); if (!id) return blank++; if (seen.has(id)) return twice++; seen.add(id); items.push({ id, s: s < 0 ? "All items" : String(x[s]).trim() || "not stated" }); });
    }
    const N = items.length; if (N < 2) ctx.fail("The list holds fewer than two items.", [{ what: "Population list", how: "A sample only makes sense on a longer list." }]);
    ctx.step(0, twice || blank ? "warn" : "ok", `${TK.fmt(N)} items${twice ? `, ${twice} repeated numbers left out` : ""}${blank ? `, ${blank} rows without a number left out` : ""}${noS ? ", no type column so one stratum" : ""}`);
    const p = plan(N, o); if (!p) ctx.fail("Expected and tolerable error are too close for a workable sample.", [{ what: "Expected error", how: "Lower it, raise the tolerable error, or check the whole list." }]);
    const other = plan(N, Object.assign({}, o, { method: o.method === "hyper" ? "binom" : "hyper" }));
    const strata = strataOf(items), sizes = strata.map((s) => 0); const ix = new Map(strata.map((s, i) => [s, i])); items.forEach((i) => sizes[ix.get(i.s)]++);
    const alloc = split(sizes, p.n, Math.max(0, Math.round(o.floor || 0))), n = TK.sum(alloc);
    ctx.step(1, "ok", `${p.n} items allow ${p.c} error${p.c === 1 ? "" : "s"}${n > p.n ? `; ${n} after the floor per stratum` : ""}`);
    const seed = String(o.seed || ""); if (!seed) ctx.fail("A seed is needed so that the pick can be repeated.", [{ what: "Seed", how: "Any word or number, written in the working paper before the pick is made." }]);
    const pk = await pick(items, seed, strata, alloc), inPick = new Map(pk.map((x) => [x.id, x])); ctx.step(2, "ok", `${pk.length} items picked with seed ${seed}`);
    let got = null;
    if (ctx.files.results.length) {
      const by = new Map(); let outside = 0, unread = 0;
      for (const f of ctx.files.results) {
        const t = await f.table(), a = t.idx([/^(item|record|ticket|change|invoice).*(id|no|num)/i, /^id$/i, /(^|_| )id$/i, /item|reference|number/i]), e = t.idx([/result|outcome|error|exception|wrong|status/i], { not: [a] }), nt = t.idx([/note|remark|comment|reason/i]);
        if (a < 0 || e < 0) ctx.fail(`${f.name} needs an item number and a result column.`, [{ what: "Columns", how: "item_id and result, with ok or error in each row." }]);
        t.rows.forEach((x) => { const id = String(x[a]).trim(), v = String(x[e]).trim().toLowerCase(); if (!id) return; if (!inPick.has(id)) return outside++; const bad = /^(error|yes|y|1|true|fail|failed|wrong|exception|not ok|nok|bad)/.test(v), ok = /^(ok|no|n|0|false|pass|passed|right|correct|clean|good)/.test(v); if (!bad && !ok) return unread++; by.set(id, { bad, note: nt < 0 ? "" : String(x[nt]).trim() }); });
      }
      const done = pk.filter((x) => by.has(x.id)), errs = done.filter((x) => by.get(x.id).bad).map((x) => ({ ...x, note: by.get(x.id).note })), k = errs.length, m = done.length, up = upper(k, m, N, o), tolv = o.tol / 100;
      const worst = upper(k + pk.length - m, pk.length, N, o);
      got = { m, k, errs, outside, unread, open: pk.length - m, up, worst, rate: m ? k / m : NaN, pass: m > 0 && up < tolv - (o.method === "hyper" ? 1e-12 : -1e-12), st: strata.map((s) => ({ s, m: done.filter((x) => x.s === s).length, k: errs.filter((x) => x.s === s).length })) };
      if (!m) got = null; ctx.step(3, !got ? "warn" : got.pass ? "ok" : "bad", got ? `${k} errors in ${m} checked items: up to ${TK.pct(up, 2)} of the list may be wrong` : "no result matches an item of this pick");
    } else ctx.step(3, "warn", "no results loaded: the plan and the pick are ready");
    const cmax = Math.max(p.c + 4, got ? got.k + 2 : 0, 6), nn = got ? got.m : n, curve = TK.range(cmax + 1).filter((k) => k <= nn).map((k) => ({ k, u: upper(k, nn, N, o) }));
    return { N, twice, plan: p, other, n, strata: strata.map((s, i) => ({ s, size: sizes[i], n: alloc[i] })), pk, got, curve, curveN: nn, o: { ...o }, seed, items };
  }
  /* own picture: what each possible number of errors would let you say */
  function stair(res) {
    const w = 820, h = 330, L = 64, R = 14, T = 40, B = 56, c = res.curve, tol = res.o.tol / 100, hi = V(Math.max(tol * 1.6, c[c.length - 1].u) * 1.05), bw = (w - L - R) / c.length, Y = (v) => T + (h - T - B) * (1 - v / hi.hi); let s = "";
    function V(x) { return TK.viz.nice(0, x * 100, 5); }
    const y = (v) => Y(v * 100);
    hi.ticks.forEach((t) => { s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.fmt(t, t % 1 ? 1 : 0)} %</text>`; });
    c.forEach((q, i) => { const x = L + i * bw, ok = q.u < tol + (res.o.method === "hyper" ? -1e-12 : 1e-12), me = res.got && res.got.k === q.k; s += `<rect x="${x + 3}" y="${y(q.u)}" width="${bw - 6}" height="${Math.max(2, h - B - y(q.u))}" rx="4" fill="${ok ? "var(--green)" : "var(--red)"}" opacity="${me ? 1 : 0.38}"/><text x="${x + bw / 2}" y="${y(q.u) - 7}" text-anchor="middle" class="${me ? "vl" : "vs"}">${TK.fmt(q.u * 100, 1)}</text><text x="${x + bw / 2}" y="${h - B + 18}" text-anchor="middle" class="vl">${q.k}</text>`; if (me) s += `<rect x="${x + 1}" y="${h - B + 4}" width="${bw - 2}" height="20" rx="5" fill="none" stroke="var(--ink)" stroke-width="2"/><text x="${TK.clamp(x + bw / 2, L + 40, w - 44)}" y="${h - B + 40}" text-anchor="middle" class="vl">your result</text>`; });
    s += `<line x1="${L}" x2="${w - R}" y1="${y(tol)}" y2="${y(tol)}" stroke="var(--ink)" stroke-width="2" stroke-dasharray="7 5"/><text x="${L}" y="16" class="vs">Highest error rate still believable, for each number of errors found in ${TK.fmt(res.curveN)} items</text><text x="${w - R}" y="${T - 8}" text-anchor="end" class="vs">dashed line: tolerable ${Q(res.o.tol)} %</text><text x="${L}" y="${h - 4}" class="vs">errors found</text>`;
    return TK.viz.svg(w, h, s);
  }
  /* where the picks fall along the list, one strip per stratum */
  function strip(res) {
    const w = 820, L = 190, R = 84, rh = 34, pos = new Map(res.items.map((x, i) => [x.id, i])), bad = new Set(res.got ? res.got.errs.map((e) => e.id) : []), N = res.items.length; let s = "";
    const h = res.strata.length * rh + 26;
    res.strata.forEach((t, i) => { const y = 4 + i * rh; s += `<text x="0" y="${y + 18}" class="vl">${TK.esc(TK.viz.fit(t.s, 13, true, L - 10))}</text><rect x="${L}" y="${y + 4}" width="${w - L - R}" height="20" rx="4" fill="var(--soft)"/><text x="${w}" y="${y + 19}" text-anchor="end" class="vs">${t.n} of ${TK.fmt(t.size)}</text>`; res.pk.filter((p) => p.s === t.s).slice(0, 1500).sort((a, b) => bad.has(a.id) - bad.has(b.id)).forEach((p) => { const x = L + ((w - L - R - 3) * pos.get(p.id)) / N, e = bad.has(p.id); s += `<rect x="${x.toFixed(1)}" y="${y + (e ? 0 : 4)}" width="${e ? 4 : 2}" height="${e ? 28 : 20}" fill="${e ? "var(--red)" : "var(--teal)"}"><title>${TK.esc(p.id + (e ? ": error" : ""))}</title></rect>`; }); });
    s += `<text x="${L}" y="${h - 6}" class="vs">start of the list</text><text x="${w - R}" y="${h - 6}" text-anchor="end" class="vs">end of the list</text>`; return TK.viz.svg(w, h, s);
  }
  const Q = (x) => String(Math.round(x * 100) / 100), P = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b || a + "s"}`;
  const say = (r) => { const p = r.plan, a = p.full ? `Check all ${TK.fmt(r.N)} items: the list is too short for a sample at these settings.` : `Check <b>${TK.fmt(r.n)} of ${TK.fmt(r.N)}</b> items. The list passes with ${p.c ? `at most <b>${P(p.c, "error")}</b>` : "<b>no error</b> at all"}.`; if (!r.got) return a; const g = r.got; return `${a} ${P(g.k, "error")} in ${P(g.m, "checked item")} means that up to <b>${TK.pct(g.up, 2)}</b> of the list may be wrong at ${Q(r.o.conf)} % confidence, ${g.pass ? "which is inside" : "which does not stay inside"} the tolerable ${Q(r.o.tol)} %.${g.open ? ` ${P(g.open, "picked item")} still ${g.open === 1 ? "has" : "have"} no result.` : ""}`; };
  const rowsOf = (res) => { const e = new Map(res.got ? res.got.errs.map((x) => [x.id, x.note || "error"]) : []); return res.pk.map((x) => [x.r, x.id, x.s, e.has(x.id) ? "error: " + e.get(x.id) : "", x.h.slice(0, 16)]); };
  TK.tool({
    code: "CMP-10", name: "Audit Sampling Planner", cat: "Compliance and audit",
    value: "Works out how many records an audit has to check, picks them at random in a way anyone can repeat, and says what the errors found allow you to conclude about the whole list.",
    who: "For internal auditors, quality managers and regulators who check records by sample.",
    intro: "Load the full list of records. Set the error you can tolerate and the confidence you need. When the checks are done, load the results to get the conclusion.",
    inputs: [
      { id: "list", name: "Population list", get: "the system that holds the records: ticketing, billing, change log", fmt: "CSV or Excel, one row per item: item number, and a type or site column when you want strata", accept: ".csv,.xlsx,.txt" },
      { id: "results", name: "Results of the checks", optional: true, get: "your working paper, after the picked items were checked", fmt: "CSV or Excel: item number, result (ok or error), note", accept: ".csv,.xlsx,.txt" },
      { id: "tol", name: "Tolerable error", get: "audit manual", fmt: "The highest share of wrong items you could accept in the whole list.", field: { value: 5, sample: true, unit: "%", min: 0.01, max: 99, step: "any" } },
      { id: "exp", name: "Expected error", get: "last audit", fmt: "What you expect to find. A higher figure gives a larger sample that forgives a few errors.", field: { value: 1.5, sample: true, unit: "%", min: 0, max: 98, step: "any" } },
      { id: "conf", name: "Confidence", get: "audit manual", fmt: "How sure you want to be before you call the list acceptable.", field: { value: 95, sample: true, unit: "%", min: 50, max: 99.9, step: "any" } },
      { id: "method", name: "Way of counting", get: "", fmt: "The first is exact for a list of known length. The second suits a process that keeps running.", choice: [["hyper", "This list only (hypergeometric)"], ["binom", "A running process (binomial)"]] },
      { id: "floor", name: "At least per stratum", get: "", fmt: "Small strata get this many items even if their share is lower.", field: { value: 5, sample: true, unit: "items", min: 0, step: 1 } },
      { id: "seed", name: "Seed for the pick", get: "", fmt: "Any word or number. The same list and seed always give the same items.", field: { value: "2026-Q4", type: "text", sample: true } },
    ],
    steps: ["Read the list", "Work out the sample size", "Split and pick", "Judge the errors found"],
    miss: "Without results you get the sample size and the pick. A picked item without a result is left out of the conclusion and counted aloud, never treated as clean.",
    limits: ["It counts items, right or wrong. It does not estimate an amount of money; that needs value-weighted sampling.", "The conclusion treats the strata as one list. Items added to small strata by the floor lean the result a little towards those strata.", "The figures hold only for items picked by this method. Items chosen by hand are left out of the count."],
    sources: [["NIST, exact binomial confidence limits", "https://www.itl.nist.gov/div898/software/dataplot/refman2/auxillar/exacbici.htm", "exact limits for a proportion from the binomial distribution"], ["NIST FIPS 180-4", "https://csrc.nist.gov/pubs/fips/180-4/upd1/final", "SHA-256, used to order the items for the pick"]],
    seo: "Audit sample size from exact statistics, a stratified random pick that can be repeated from its seed, and the conclusion your errors support. Runs in the browser.",
    useTz: false, sample, run, verdict: say,
    facts: (r) => ({ population: r.N, sample_size: r.plan.n, errors_allowed: r.plan.c, other_method_size: r.other ? r.other.n : 0, picked: r.pk.length, split: r.strata.map((s) => s.s + ":" + s.n).join("; "), first_picks: r.pk.filter((x) => x.r === 1).map((x) => x.id).join(" "), all_picks: TK.hash32(r.pk.map((x) => x.id).sort().join(",")), checked: r.got ? r.got.m : 0, errors: r.got ? r.got.k : 0, upper_pct: r.got ? r.got.up * 100 : 0, passes: r.got ? String(r.got.pass) : "" }),
    render(res, el) {
      const p = res.plan, g = res.got;
      el.append(TK.ui.tiles([{ k: "Items to check", v: TK.fmt(res.n), d: `of ${TK.fmt(res.N)}, ${TK.pct(res.n / res.N, 1)}`, state: "info" }, { k: "Errors allowed", v: String(p.c), d: `chance of passing a bad list ${TK.pct(p.risk, 1)}`, state: "info" }, g ? { k: "Errors found", v: String(g.k), d: `in ${TK.fmt(g.m)} checked, ${TK.pct(g.rate, 1)}`, state: g.k > p.c ? "bad" : g.k ? "warn" : "good" } : { k: "Errors found", v: "–", d: "load your results", state: "info" }, g ? { k: "May be wrong, at most", v: TK.pct(g.up, 2), d: g.pass ? "inside the limit" : "limit not proven", state: g.pass ? "good" : "bad" } : { k: "Other way of counting", v: res.other ? TK.fmt(res.other.n) : "–", d: res.o.method === "hyper" ? "binomial" : "hypergeometric", state: "info" }]));
      const a = stair(res), b = strip(res);
      el.append(TK.ui.card("What each number of errors would mean", a, { svg: a, png: "errors_and_conclusion", src: `${Q(res.o.conf)} % confidence, ${res.o.method === "hyper" ? "hypergeometric" : "binomial"}`, note: "Green: you may say the list stays under the tolerable error. Red: the sample does not prove it. Red is not proof that the list is over the limit; it means more checks or a correction are due." }));
      el.append(TK.ui.card("Where the picked items sit in the list", b, { svg: b, png: "picked_items", src: "one mark per picked item, red marks are errors" }));
      el.append(TK.ui.card("Split over the strata", TK.ui.table(["Stratum", "Items in the list", "To check", "Share checked", "Checked", "Errors"], res.strata.map((s, i) => [s.s, s.size, s.n, TK.pct(s.n / s.size, 1), g ? g.st[i].m : "", g ? g.st[i].k : ""]))));
      if (g && g.k) el.append(TK.ui.card("Errors found", TK.ui.table(["Item", "Stratum", "Note"], g.errs.map((e) => [e.id, e.s, e.note]), { max: 30 })));
      el.append(TK.ui.card("The pick", TK.ui.table(["Order", "Item", "Stratum", "Result", "Ordering code"], rowsOf(res), { max: 12 }), { note: `How to repeat it: join the seed, a vertical bar and the item number (${res.seed}|${res.pk[0].id}), take the SHA-256 code, sort each stratum by that code and keep the first items.` }));
    },
    deliver: [
      { name: "Items_to_check", fmt: ["xlsx", "csv"], desc: "The picked items in order, with an empty result column to fill in and load back here.", make: (res, fmt) => { const h = ["item_id", "stratum", "order", "result", "note", "ordering_code"], r = res.pk.map((x) => [x.id, x.s, x.r, "", "", x.h]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Items", headers: h, rows: r }, { name: "Plan", headers: ["Setting", "Value"], rows: [["Population", res.N], ["Tolerable error %", res.o.tol], ["Expected error %", res.o.exp], ["Confidence %", res.o.conf], ["Method", res.o.method === "hyper" ? "hypergeometric" : "binomial"], ["Sample size", res.plan.n], ["Errors allowed", res.plan.c], ["Seed", res.seed]] }]); } },
      { name: "Sampling_working_paper", fmt: ["pdf", "docx"], desc: "Settings, sample size, split, the method of the pick and the conclusion, for the audit file.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Sampling working paper", subtitle: "How many to check, which ones, and what the errors allow", meta: TK.reportMeta(ctx), blocks: [{ callout: { text: TK.xmlDecode(say(res).replace(/<\/?b>/g, "")), tone: "navy" } }, { h: "Settings" }, { kv: [["Items in the list", TK.fmt(res.N)], ["Tolerable error", res.o.tol + " %"], ["Expected error", res.o.exp + " %"], ["Confidence", res.o.conf + " %"], ["Method", res.o.method === "hyper" ? "hypergeometric, list of known length" : "binomial, running process"], ["Seed", res.seed], ["Sample size and errors allowed", `${res.plan.n} and ${res.plan.c}`]] }, { h: "What each number of errors would mean" }, { svg: stair(res), caption: "Highest believable error rate by errors found" }, { h: "Split" }, { table: { headers: ["Stratum", "Items", "To check"], rows: res.strata.map((s) => [s.s, s.size, s.n]) } }, ...(res.got && res.got.k ? [{ h: "Errors found" }, { table: { headers: ["Item", "Stratum", "Note"], rows: res.got.errs.map((e) => [e.id, e.s, e.note]) } }] : []), { h: "How the pick can be repeated" }, { p: "Each item number is joined to the seed with a vertical bar and turned into its SHA-256 code. Within each stratum the items are sorted by that code and the first ones are taken." }] }, fmt) },
    ],
    tech: ["Plan the yearly check of change records, access reviews or billing corrections", "Show an outside auditor that nobody chose the easy items", "Decide on the day of the results whether a second round of checks is needed"],
  });
})();
