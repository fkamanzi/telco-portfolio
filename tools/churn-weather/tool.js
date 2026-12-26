/* CDR-03 Churn Weather */
(function () {
  const sig = (x) => 1 / (1 + Math.exp(-x)), RIDGE = 1;
  /* sample: five monthly snapshots of 860 made-up subscribers; the last month has no outcome yet and is the one to forecast */
  function sample() {
    const r = TK.rng(5303), rows = [], SEG = [["Prepaid youth", 30, 0.7], ["Prepaid family", 27, -1], ["Rural voice", 20, 0.4], ["Small business", 13, -1.6], ["Data heavy", 10, 1.5]], M = ["2026-07-31", "2026-08-31", "2026-09-30", "2026-10-31", "2026-11-30"];
    for (let i = 0; i < 860; i++) {
      let q = r() * 100, s = SEG[0]; for (const x of SEG) { q -= x[1]; if (q <= 0) { s = x; break; } }
      let id = 0, ten, base, quality, off; const fresh = () => { ten = Math.max(1, Math.round(-Math.log(1 - r()) * (s[0] === "Small business" ? 44 : 26))); base = Math.max(1, r.norm(s[0] === "Rural voice" ? 4 : 8, 2.4)); quality = Math.max(0.1, r.norm(1.5, 0.8)) + (s[0] === "Data heavy" && r() < 0.75 ? 2.8 : 0); off = TK.clamp(r.norm(s[0] === "Prepaid youth" ? 0.5 : 0.28, 0.14), 0, 0.95); id++; }; fresh();
      M.forEach((m, k) => {
        const rec = Math.max(0, Math.round(base * r.norm(1, 0.28))), last = Math.max(0, Math.round(-Math.log(1 - r()) * (18 / (rec + 1)))), gb = Math.max(0, r.norm(s[0] === "Data heavy" ? 21 : s[0] === "Rural voice" ? 0.8 : 5, 2)), care = r() < 0.12 + quality * 0.05 ? r.int(1, 4) : 0, drop = Math.max(0, quality + r.norm(0, 0.5));
        const p = sig(-2.75 + s[2] * 0.5 - 0.022 * Math.min(ten, 60) - 0.13 * (rec - 6) + 0.055 * last + 0.45 * (drop - 1.5) + 2.6 * (off - 0.33) + 0.42 * care), out = r() < p ? 1 : 0;
        rows.push([m, "h" + TK.hash32("churn" + i + "." + id).toString(16).padStart(8, "0"), s[0], ten, rec, last, gb.toFixed(1), (off * 100).toFixed(0), care, r() < 0.01 ? "" : drop.toFixed(2), k === 4 ? "" : out].join(","));
        if (out) fresh(); else ten++;
      });
    }
    return { snap: [{ name: "subscriber_snapshots_5_months.csv", data: "snapshot,subscriber_hash,segment,tenure_months,recharges_30d,days_since_last_use,data_gb_30d,offnet_share_pct,care_calls_90d,dropped_call_pct,left_next_30d\n" + rows.join("\n") }] };
  }
  /* ridge logistic regression by Newton steps; X has a leading 1 */
  function fit(X, y) {
    const n = X.length, p = X[0].length, b = new Array(p).fill(0);
    for (let it = 0; it < 60; it++) {
      const g = b.map((v, j) => (j ? -RIDGE * v : 0)), A = b.map((_, i) => b.map((__, j) => (i === j && i ? RIDGE : 0)));
      for (let i = 0; i < n; i++) { const x = X[i]; let e = 0; for (let j = 0; j < p; j++) e += b[j] * x[j]; const q = sig(e), w = q * (1 - q), d = y[i] - q; for (let j = 0; j < p; j++) { g[j] += d * x[j]; const wx = w * x[j]; for (let k = 0; k <= j; k++) A[j][k] += wx * x[k]; } }
      for (let j = 0; j < p; j++) for (let k = j + 1; k < p; k++) A[j][k] = A[k][j];
      const M = A.map((r, i) => r.concat(g[i])); for (let c = 0; c < p; c++) { let m = c; for (let r = c + 1; r < p; r++) if (Math.abs(M[r][c]) > Math.abs(M[m][c])) m = r; [M[c], M[m]] = [M[m], M[c]]; const v = M[c][c] || 1e-12; for (let r = 0; r < p; r++) if (r !== c) { const f = M[r][c] / v; for (let k = c; k <= p; k++) M[r][k] -= f * M[c][k]; } }
      let mv = 0; for (let j = 0; j < p; j++) { const s = M[j][p] / (M[j][j] || 1e-12); b[j] += s; mv = Math.max(mv, Math.abs(s)); } if (mv < 1e-11) break;
    }
    return b;
  }
  const midrank = (v) => { const ix = v.map((_, i) => i).sort((a, b) => v[a] - v[b]), r = new Array(v.length); for (let i = 0; i < ix.length;) { let j = i; while (j + 1 < ix.length && v[ix[j + 1]] === v[ix[i]]) j++; for (let k = i; k <= j; k++) r[ix[k]] = (i + j) / 2 + 1; i = j + 1; } return r; };
  /* area under the ROC curve with DeLong's placement values, so that two rankings of the same people can be compared */
  function auc(s, y) { const P = [], N = []; y.forEach((v, i) => (v ? P : N).push(i)); const all = midrank(s), rp = midrank(P.map((i) => s[i])), rn = midrank(N.map((i) => s[i])), v10 = P.map((i, k) => (all[i] - rp[k]) / N.length), v01 = N.map((i, k) => 1 - (all[i] - rn[k]) / P.length); return { a: TK.mean(v10), v10, v01 }; }
  const zOf = (A, B) => { const v = (p, q) => { const d = p.map((x, i) => x - q[i]); return TK.stdev(d) ** 2 / d.length; }, se = Math.sqrt(v(A.v10, B.v10) + v(A.v01, B.v01)); return se > 0 ? (A.a - B.a) / se : 0; };
  const lift = (s, y) => { const n = Math.ceil(s.length / 10), ix = s.map((_, i) => i).sort((a, b) => s[b] - s[a] || a - b).slice(0, n); return TK.mean(ix.map((i) => y[i])) / TK.mean(y); };
  const curve = (s, y) => { const ix = s.map((_, i) => i).sort((a, b) => s[b] - s[a]), P = TK.sum(y), N = y.length - P, out = [[0, 0]]; let t = 0, f = 0; ix.forEach((i, k) => { if (y[i]) t++; else f++; if (k === ix.length - 1 || s[ix[k + 1]] !== s[i]) out.push([f / N, t / P]); }); return out; };
  const words = (c) => String(c).replace(/_/g, " ").replace(/\s*\bpct\b/, ", %").replace(/ (\d+)d\b/, " in $1 days").replace(/\bgb\b/i, "GB").replace(/\bmb\b/i, "MB");
  async function run(ctx) {
    const o = ctx.opts; [["hi", "Storm from"], ["mid", "Showers from"], ["k", "Smallest group shown"]].forEach(([k, n]) => { if (!Number.isFinite(o[k])) ctx.fail(`The setting "${n}" is empty.`, [{ what: n, how: "Put in a number." }]); }); if (o.mid >= o.hi) ctx.fail("Showers must start at a lower risk than storm.", [{ what: "Risk bands", how: "For example 12 and 25." }]);
    ctx.step(0, "run"); if (!ctx.files.snap.length) ctx.fail("Monthly snapshots of subscribers are needed.", [{ what: "Snapshots", how: "One row per subscriber and month: snapshot date, hashed subscriber, segment, usage figures, and left_next_30d with 1, 0 or blank." }]);
    const rows = []; let cols = null;
    for (const f of ctx.files.snap) {
      const t = await f.table(), ix = { t: t.idx([/snapshot|month|period|date/i]), id: t.idx([/subscriber|imsi|msisdn|hash|customer/i, /^id$/i]), y: t.idx([/^(left|churn)/i, /churn|label|outcome/i]), s: t.idx([/segment|plan|tariff|class/i]) };
      if (ix.t < 0 || ix.y < 0) ctx.fail(`${f.name} needs a snapshot date and an outcome column.`, [{ what: "Outcome", how: "left_next_30d: 1 if the subscriber left in the 30 days after the snapshot, 0 if not, blank when not known yet." }, { what: "Columns found", how: t.headers.join(", ") }]);
      const num = t.headers.map((h, j) => j).filter((j) => !Object.values(ix).includes(j) && (() => { const v = t.rows.map((r) => r[j]).filter((x) => String(x).trim() !== ""); return v.length && v.filter((x) => Number.isFinite(TK.num(x))).length >= 0.8 * v.length; })()); if (!cols) cols = num.map((j) => t.headers[j]);
      const at = cols.map((c) => t.headers.indexOf(c)); t.rows.forEach((r, i) => { const y = TK.num(r[ix.y]); rows.push({ t: TK.parseTime(r[ix.t]), ts: String(r[ix.t]).trim(), id: ix.id < 0 ? "" : String(r[ix.id]), s: ix.s < 0 ? "All" : String(r[ix.s]).trim() || "not given", y: y === 1 ? 1 : y === 0 ? 0 : null, v: at.map((j) => (j < 0 ? NaN : TK.num(r[j]))), row: i + 2, file: f.name }); });
    }
    if (rows.some((r) => !Number.isFinite(r.t))) ctx.fail("Some snapshot dates cannot be read.", [{ what: "Date form", how: "Use 2026-10-31." }]);
    const T = TK.uniq(rows.map((r) => r.t)).sort((a, b) => a - b), lab = T.filter((t) => rows.some((r) => r.t === t && r.y !== null)); if (lab.length < 2) ctx.fail(`Only ${lab.length} snapshot has an outcome; two are the least, so that the model can be tested on a later month.`, [{ what: "More months", how: "Add earlier snapshots with their outcome." }]);
    const hT = lab[lab.length - 1], train = rows.filter((r) => r.t < hT && r.y !== null), hold = rows.filter((r) => r.t === hT && r.y !== null), late = T.filter((t) => t > hT), next = late.length ? rows.filter((r) => r.t === late[late.length - 1]) : hold;
    if (TK.sum(train.map((r) => r.y)) < 20 || TK.sum(hold.map((r) => r.y)) < 10 || hold.every((r) => r.y)) ctx.fail("Too few leavers to learn from: at least 20 before the test month and 10 in it are needed.", [{ what: "More rows", how: "Load more months or more subscribers." }]);
    ctx.step(0, "ok", `${TK.fmt(rows.length)} rows in ${T.length} snapshots, ${cols.length} usage columns`);
    const mean = cols.map((_, j) => TK.mean(train.map((r) => r.v[j]))), sd = cols.map((_, j) => { const v = train.map((r) => (Number.isFinite(r.v[j]) ? r.v[j] : mean[j])); return TK.stdev(v); }), use = cols.map((_, j) => j).filter((j) => sd[j] > 0); let filled = 0;
    const zv = (r) => use.map((j) => { if (!Number.isFinite(r.v[j])) { filled++; return 0; } return (r.v[j] - mean[j]) / sd[j]; }); rows.forEach((r) => { r.z = zv(r); });
    const b = fit(train.map((r) => [1].concat(r.z)), train.map((r) => r.y)), risk = (r) => sig(b[0] + TK.sum(r.z.map((x, j) => x * b[j + 1]))); rows.forEach((r) => { r.p = risk(r); });
    const feats = use.map((j, i) => ({ name: cols[j], b: b[i + 1], i })).sort((x, y) => Math.abs(y.b) - Math.abs(x.b)); ctx.step(1, "ok", `learnt from ${TK.fmt(train.length)} rows and ${TK.fmt(TK.sum(train.map((r) => r.y)))} leavers${filled ? `; ${filled} blank values read as the average` : ""}`);
    /* the simple rule: rank by one column; its direction is learnt from the training months only */
    const want = String(o.rule || "").trim().toLowerCase(); let rj = want ? cols.findIndex((c) => c.toLowerCase() === want) : -1; if (want && rj < 0) ctx.fail(`The rule column "${o.rule}" is not in the file.`, [{ what: "Columns you can use", how: cols.join(", ") }]);
    const one = (set, j) => set.map((r) => (Number.isFinite(r.v[j]) ? r.v[j] : mean[j])), ty = train.map((r) => r.y); if (rj < 0) rj = use.slice().sort((p, q) => Math.abs(auc(one(train, q), ty).a - 0.5) - Math.abs(auc(one(train, p), ty).a - 0.5))[0];
    const dir = auc(one(train, rj), ty).a >= 0.5 ? 1 : -1, hy = hold.map((r) => r.y), hs = hold.map((r) => r.p), hr = one(hold, rj).map((v) => v * dir), A = auc(hs, hy), B = auc(hr, hy), z = zOf(A, B);
    ctx.step(2, z >= 1.96 ? "ok" : "warn", `test month: model ${TK.fmt(A.a, 3)}, rule ${TK.fmt(B.a, 3)} on ${TK.fmt(hold.length)} people`);
    const band = (p) => (p * 100 >= o.hi ? "storm" : p * 100 >= o.mid ? "showers" : "clear"), av = use.map((_, i) => TK.mean(next.map((r) => r.z[i])));
    next.forEach((r) => { r.band = band(r.p); r.why = feats.map((f) => ({ f, c: f.b * (r.z[f.i] - av[f.i]) })).filter((x) => x.c > 0).sort((x, y) => y.c - x.c).slice(0, 2).map((x) => `${words(x.f.name)}: ${r.z[x.f.i] > av[x.f.i] ? "high" : "low"}`); });
    const segs = [...TK.groupBy(next, (r) => r.s)].map(([s, v]) => { const m = use.map((_, i) => TK.mean(v.map((r) => r.z[i]))), why = feats.map((f) => ({ name: f.name, c: f.b * (m[f.i] - av[f.i]), up: m[f.i] > av[f.i] })).filter((x) => x.c > 0.02).sort((x, y) => y.c - x.c).slice(0, 2); return { s, n: v.length, risk: TK.mean(v.map((r) => r.p)), exp: TK.sum(v.map((r) => r.p)), storm: v.filter((r) => r.band === "storm").length, showers: v.filter((r) => r.band === "showers").length, why }; }), shown = segs.filter((s) => s.n >= o.k).sort((x, y) => y.risk - x.risk || (x.s < y.s ? -1 : 1));
    ctx.step(3, "ok", `${TK.fmt(next.length)} people forecast, ${next.filter((r) => r.band === "storm").length} in storm`);
    const cnt = (q) => next.filter((r) => r.band === q).length; return { segs: shown, hidSeg: segs.length - shown.length, feats, next, day: next[0].ts, test: hold[0].ts, isNew: late.length > 0, nTrain: train.length, nHold: hold.length, auc: A.a, rauc: B.a, z, better: z >= 1.96, worse: z <= -1.96, lift: lift(hs, hy), rlift: lift(hr, hy), rule: cols[rj], dir, exp: TK.sum(next.map((r) => r.p)), real: TK.sum(hy), said: TK.sum(hs), storm: cnt("storm"), showers: cnt("showers"), clear: cnt("clear"), roc: curve(hs, hy), rroc: curve(hr, hy), hi: o.hi, mid: o.mid, k: o.k, base: TK.mean(hy) };
  }
  const few = (v, k) => (v === 0 ? "0" : v < k ? `under ${k}` : TK.fmt(v));
  /* own picture: a forecast strip, one sky per segment */
  function sky(res) {
    const S = res.segs.slice(0, 10), per = Math.min(5, Math.max(1, S.length)), cw = 940 / per, rh = 282, nR = Math.ceil(S.length / per); let s = "";
    const cloud = (x, y, k, c) => `<g transform="translate(${x},${y}) scale(${k})"><path d="M-34,14 a17,17 0 0 1 4,-33 a22,22 0 0 1 41,-7 a17,17 0 0 1 24,17 a13,13 0 0 1 -4,24z" fill="${c}"/></g>`;
    S.forEach((g, i) => {
      const x = (i % per) * cw, y = Math.floor(i / per) * rh, cx = x + cw / 2, p = g.risk * 100, st = p >= res.hi ? 2 : p >= res.mid ? 1 : 0, bg = ["var(--teal)", "var(--blue)", "var(--navy)"][st];
      s += `<rect x="${x + 5}" y="${y + 4}" width="${cw - 10}" height="${rh - 12}" rx="12" fill="color-mix(in srgb, ${bg} ${[9, 16, 26][st]}%, var(--surface))" stroke="var(--line)"/><text x="${cx}" y="${y + 28}" text-anchor="middle" class="vl">${TK.esc(TK.viz.fit(g.s, 13, true, cw - 24))}</text>`;
      if (st < 2) { s += `<circle cx="${cx - (st ? 20 : 0)}" cy="${y + 76}" r="21" fill="var(--amber)"/>`; for (let q = 0; q < 8; q++) { const a = (q * Math.PI) / 4, X = cx - (st ? 20 : 0); s += `<line x1="${X + 26 * Math.cos(a)}" y1="${y + 76 + 26 * Math.sin(a)}" x2="${X + 33 * Math.cos(a)}" y2="${y + 76 + 33 * Math.sin(a)}" stroke="var(--amber)" stroke-width="3" stroke-linecap="round"/>`; } }
      if (st) s += cloud(cx + 8, y + 84, 1.05, st === 2 ? "var(--ink)" : "var(--muted)");
      if (st) { const drops = Math.min(11, Math.max(2, Math.round(p / 3))); for (let q = 0; q < drops; q++) { const X = cx - 34 + (q % 6) * 15 + (q > 5 ? 7 : 0), Y = y + 106 + (q > 5 ? 11 : 0); s += `<line x1="${X}" y1="${Y}" x2="${X - 3}" y2="${Y + 8}" stroke="var(--blue)" stroke-width="3" stroke-linecap="round"/>`; } }
      if (st === 2) s += `<path d="M${cx + 12},${y + 92} l-11,17 h9 l-6,15 l17,-21 h-9 l7,-11z" fill="var(--amber)" stroke="var(--surface)" stroke-width="1"/>`;
      s += `<text x="${cx}" y="${y + 158}" text-anchor="middle" style="font:800 25px var(--font-ui);fill:var(--ink)">${TK.fmt(p, 1)} %</text><text x="${cx}" y="${y + 177}" text-anchor="middle" class="vs" fill="var(--ink)">${g.exp < res.k ? `under ${res.k}` : `about ${TK.fmt(g.exp)}`} of ${TK.fmt(g.n)} leaving</text>`;
      (g.why.length ? g.why : [{ name: "no reason stands out" }]).forEach((q, j) => { s += `<text x="${cx}" y="${y + 206 + j * 34}" text-anchor="middle" class="vs" fill="var(--ink)">${TK.esc(TK.viz.fit(words(q.name), 12, false, cw - 22))}</text>`; if (q.up !== undefined) s += `<text x="${cx}" y="${y + 220 + j * 34}" text-anchor="middle" class="vs" fill="var(--ink)">${q.up ? "higher" : "lower"} than others</text>`; });
    });
    return TK.viz.svg(940, nR * rh, s);
  }
  function test(res) {
    const S = 300, L = 60, T = 24, X = (v) => L + v * S, Y = (v) => T + (1 - v) * S, path = (c) => "M" + c.map((q) => `${X(q[0]).toFixed(1)},${Y(q[1]).toFixed(1)}`).join("L"); let s = `<rect x="${L}" y="${T}" width="${S}" height="${S}" fill="none" stroke="var(--line)"/><path d="M${X(0)},${Y(0)}L${X(1)},${Y(1)}" stroke="var(--line)" stroke-dasharray="4 4"/><path d="${path(res.roc)}L${X(1)},${Y(0)}Z" fill="var(--teal)" opacity=".12"/><path d="${path(res.rroc)}" fill="none" stroke="var(--muted)" stroke-width="2.5" stroke-dasharray="7 4"/><path d="${path(res.roc)}" fill="none" stroke="var(--teal)" stroke-width="3"/>`;
    [0, 0.5, 1].forEach((v) => { s += `<text x="${X(v)}" y="${T + S + 17}" text-anchor="middle" class="vs">${v * 100} %</text><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="vs">${v * 100} %</text>`; });
    s += `<text x="${L + S / 2}" y="${T + S + 36}" text-anchor="middle" class="vs">people who stay, wrongly flagged</text><text x="${L}" y="14" class="vs">leavers caught</text>`;
    const R0 = 470; [["Chance to rank a leaver above a stayer", res.auc, res.rauc, 1, (v) => TK.fmt(v, 3)], ["Leavers in the riskiest tenth, against the average", res.lift, res.rlift, Math.max(res.lift, res.rlift, 1), (v) => TK.fmt(v, 1) + " ×"]].forEach(([t, a, b, m, f], i) => { const y = 34 + i * 140; s += `<text x="${R0}" y="${y}" class="vl">${t}</text>`; [["Model", a, "var(--teal)"], ["Rule", b, "var(--muted)"]].forEach(([n, v, c], j) => { const Y0 = y + 14 + j * 36; s += `<text x="${R0}" y="${Y0 + 19}" class="vs">${n}</text><rect x="${R0 + 50}" y="${Y0 + 3}" width="${(330 * v) / m}" height="24" rx="4" fill="${c}"/><text x="${R0 + 58 + (330 * v) / m}" y="${Y0 + 20}" class="vv">${f(v)}</text>`; }); });
    s += `<text x="${R0}" y="312" class="vs">Rule: rank by ${TK.esc(words(res.rule))}, ${res.dir > 0 ? "highest" : "lowest"} first</text><text x="${R0}" y="332" class="vs">Test month ${TK.esc(res.test)}: ${TK.fmt(res.real)} left, the model expected ${TK.fmt(res.said)}</text>`; return TK.viz.svg(940, T + S + 44, s);
  }
  const say = (r) => (r.better ? "The model ranks leavers better than the rule, by more than chance explains." : r.worse ? "The rule ranks leavers better than the model. Use the rule." : "The model is no better than the rule on the test month. Use the rule: it is simpler."), SH = ["Segment", "People", "Average risk", "Storm", "Showers", "Main reasons"], sr = (res) => res.segs.map((g) => [g.s, g.n, TK.pct(g.risk, 1), few(g.storm, res.k), few(g.showers, res.k), g.why.map((q) => `${words(q.name)}: ${q.up ? "high" : "low"}`).join("; ") || "none stands out"]);
  TK.tool({
    code: "CDR-03", name: "Churn Weather", cat: "Call record analysis",
    value: "Learns from your past months who tends to leave, tests itself on a later month it has not seen, and forecasts the coming month for each customer segment with the main reasons.",
    who: "For customer retention, marketing and data teams.", seo: "Train a churn model in your browser on monthly subscriber snapshots, test it on a later month, compare it with a simple rule and list risk by segment.",
    intro: "Load one row per subscriber and month. Every numeric column you include becomes a signal. The latest month with a known outcome is kept aside as the test, and the month after it is forecast.",
    inputs: [
      { id: "snap", name: "Monthly snapshots", get: "customer data store, joined with call record totals", fmt: "CSV or Excel: snapshot date, hashed subscriber, segment, numeric usage columns, left_next_30d (1, 0 or blank)", accept: ".csv,.xlsx,.txt" },
      { id: "rule", name: "Column of the simple rule", get: "your present practice", fmt: "The model must beat ranking by this one column. Empty: the best single column is used.", field: { type: "text", value: "days_since_last_use", sample: true } },
      { id: "hi", name: "Storm from", get: "your rule", fmt: "Risk of leaving in the next 30 days.", field: { value: 15, min: 0, max: 100, unit: "%", sample: true } }, { id: "mid", name: "Showers from", get: "your rule", fmt: "Below this the sky is clear.", field: { value: 9, min: 0, max: 100, unit: "%", sample: true } },
      { id: "k", name: "Smallest group shown", get: "your privacy rule", fmt: "Smaller segments and counts are held back.", field: { value: 10, min: 2, step: 1, unit: "people", sample: true } },
    ],
    steps: ["Read the months", "Train", "Test on the later month", "Forecast by segment"],
    miss: "With fewer than two months that have an outcome, or too few leavers, the tool stops: a forecast without a test would be a guess. Blank values count as the average of the training months.",
    limits: ["Reasons show what goes together with leaving in your data. They do not prove that changing it will keep the customer.", "It is one straight-line model (logistic regression). A pattern that needs several columns at once, such as young and rural, is only seen if you give it as a column.", "Leave out columns that are filled in after the customer has left, or the test will look far too good."],
    sources: [["DeLong, DeLong and Clarke-Pearson, Biometrics 44, 1988", "https://doi.org/10.2307/2531595", "the test that compares two rankings of the same people"], "Logistic regression with a small ridge penalty of 1 on standardised columns, solved by Newton steps in the page."],
    sample, run,
    facts: (r) => ({ train_rows: r.nTrain, test_rows: r.nHold, auc_model: r.auc, auc_rule: r.rauc, z_difference: r.z, lift_model: r.lift, lift_rule: r.rlift, strongest: r.feats[0].name, strongest_weight: r.feats[0].b, expected_leavers: r.exp, storm: r.storm, showers: r.showers, segments: r.segs.map((s) => s.s).join("; "), worst_reason: r.segs.length && r.segs[0].why.length ? r.segs[0].why[0].name : "none" }),
    verdict: (r) => `${r.isNew ? "About" : "In the last known month, about"} <b>${TK.fmt(r.exp)}</b> of ${TK.fmt(r.next.length)} subscribers are likely to leave in the 30 days after ${r.day}. ${r.segs.length ? `<b>${r.segs[0].s}</b> has the worst weather, at ${TK.fmt(r.segs[0].risk * 100, 1)} % risk. ` : ""}${say(r)}`,
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Likely to leave", v: TK.fmt(res.exp), d: `${TK.pct(res.exp / res.next.length, 1)} of ${TK.fmt(res.next.length)} people`, state: "info" }, { k: "In storm", v: few(res.storm, res.k), d: `risk of ${res.hi} % or more`, state: res.storm ? "bad" : "good" }, { k: "Model on the test month", v: TK.fmt(res.auc, 2), d: "0.5 is a coin toss, 1 is perfect", state: res.better ? "good" : "warn" }, { k: "Against the simple rule", v: res.better ? "better" : res.worse ? "worse" : "no better", d: `the rule reaches ${TK.fmt(res.rauc, 2)}`, state: res.better ? "good" : "bad" }]));
      const f = sky(res); if (res.segs.length) el.append(TK.ui.card(`Forecast for the 30 days after ${res.day}`, f, { svg: f, png: "churn_forecast", src: "average risk per segment", note: res.hidSeg ? `${res.hidSeg} segments with fewer than ${res.k} people are not shown.` : null }));
      const t = test(res); el.append(TK.ui.card("How well it did on a month it had not seen", t, { svg: t, png: "churn_model_test", src: `trained on ${TK.fmt(res.nTrain)} earlier rows` }));
      el.append(TK.ui.card("Segments and reasons", TK.ui.table(SH, sr(res)))); el.append(TK.ui.card("What the model looks at", TK.ui.table(["Column", "Leaving goes with", "Weight"], res.feats.map((q) => [words(q.name), Math.abs(q.b) < 0.05 ? "hardly matters" : q.b > 0 ? "high values" : "low values", q.b])), { note: "Weights compare columns on one scale: the change in the log-odds of leaving for one standard deviation." }));
    },
    deliver: [
      { name: "Risk_list_by_band", fmt: ["csv", "xlsx"], desc: "One line per subscriber in storm or showers, with a masked name, the row in your file, the risk and two reasons.", make: (res, fmt) => { const h = ["band", "risk_pct", "segment", "masked_subscriber", "file", "row_in_file", "reason_1", "reason_2"], r = res.next.filter((q) => q.band !== "clear").sort((a, b) => b.p - a.p).map((q) => [q.band, Math.round(q.p * 1000) / 10, q.s, TK.mask.value(String(TK.hash32(q.id)), "msisdn"), q.file, q.row, q.why[0] || "", q.why[1] || ""]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Storm", headers: h, rows: r.filter((q) => q[0] === "storm") }, { name: "Showers", headers: h, rows: r.filter((q) => q[0] === "showers") }, { name: "Model", headers: ["column", "weight"], rows: res.feats.map((q) => [q.name, q.b]) }]); } },
      { name: "Churn_forecast_note", fmt: ["pdf", "docx"], desc: "The forecast strip, the test against the rule and the reasons per segment.", make: (res, fmt, ctx) => TK.makeDoc({ title: `Churn forecast after ${res.day}`, subtitle: say(res), meta: TK.reportMeta(ctx), blocks: (res.segs.length ? [{ svg: sky(res), caption: "Average risk of leaving within 30 days" }] : []).concat([{ h: "Test on a later month" }, { svg: test(res), caption: `Trained on earlier months, tested on ${res.test}` }, { h: "Segments" }, { table: { headers: SH, rows: sr(res) } }]) }, fmt) },
    ],
    money: { terms: [{ id: "n", label: "Subscribers in storm", auto: (r) => r.storm }, { id: "s", label: "Share your offer keeps, %", ph: "e.g. 15" }, { id: "v", label: "Yearly value of one", unit: "your currency", ph: "e.g. 40" }], ops: ["×", "×"], expr: "n*s/100*v", result: "Value kept in a year", unit: "" },
    tech: ["Deciding which segment gets the retention budget next month", "Showing a vendor's churn score whether it beats a one-column rule", "Finding out whether poor network quality or low use drives a segment away"],
  });
})();
