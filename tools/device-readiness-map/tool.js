
/* VOICE-03 Device Readiness Map */
(function () {
  const DAY = 86400000, MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const STEPS = [["lte", "LTE"], ["volte", "VoLTE"], ["sa", "5G SA"], ["vonr", "VoNR"]];
  const CL = { ready: { n: "VoNR in use", c: "var(--green)", p: "green" }, sa_novonr: { n: "SA-ready, no VoNR", c: "var(--red)", p: "red" }, volte: { n: "VoLTE, no 5G SA", c: "var(--navy)", p: "navy" }, volte_part: { n: "VoLTE on some software only", c: "var(--amber)", p: "amber" }, legacy: { n: "2G/3G voice only", c: "var(--red)", p: "red" }, unknown: { n: "Too few users", c: "var(--muted)", p: "gray" } };
  const plural = (n, w) => `${TK.fmt(n)} ${n === 1 ? w : /(ch|sh|s|x)$/.test(w) ? w + "es" : w + "s"}`;

  /* ---------- sample: four weeks of masked core and IMS records for 1,200 users on six handset models, device software versions and the type allocation code list; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(803), t0 = Date.UTC(2026, 8, 14), iso = (t) => new Date(Math.round(t / 1000) * 1000).toISOString().replace(/\.\d{3}Z$/, "Z");
    const M = [
      { m: "Model A", b: "Brand 1", tac: ["00100112", "00100113"], n: 260, p: [0.98, 0.97, 0.94, 0.91], sw: [["A-14.2", 1]], claim: ["yes", "yes", "yes"] },
      { m: "Model B", b: "Brand 2", tac: ["00100207"], n: 320, p: [0.99, 0.96, 0.93, 0], sw: [["B-12.1", 1]], claim: ["yes", "yes", "yes"] },
      { m: "Model C", b: "Brand 3", tac: ["00100305", "00100306"], n: 240, p: [0.97, 0.92, 0.05, 0], sw: [["C-8.3", 1]], claim: ["yes", "no", "no"] },
      { m: "Model D", b: "Brand 2", tac: ["00100409"], n: 150, p: [0.96, 0.38, 0, 0], sw: [["D-9.0", 0.62], ["D-9.4", 0.38]], claim: ["yes", "no", "no"] },
      { m: "Model E", b: "Brand 4", tac: ["00100522"], n: 180, p: [0.95, 0.94, 0.85, 0.79], sw: [["E-5.1", 1]], claim: ["yes", "yes", "yes"] },
      { m: "Model F", b: "Brand 5", tac: ["00100600"], n: 50, p: [0.95, 0, 0, 0], sw: [["F-2.0", 1]], claim: ["no", "no", "no"] },
    ];
    const core = ["event_time_utc,subscriber_hash,imei_tac,rat,procedure,result"], ims = ["event_time_utc,subscriber_hash,imei_tac,access,event,call_type,result"], sw = ["imei_tac,software_version,subscribers"];
    let u = 0;
    M.forEach((x) => {
      const swN = x.sw.map(([v, sh]) => [v, Math.round(sh * x.n)]); swN.forEach(([v, n]) => sw.push(`${x.tac[0]},${v},${n}`));
      for (let i = 0; i < x.n; i++) {
        const id = `SUB-${TK.hash32("u" + u++).toString(16).padStart(8, "0").slice(0, 6)}`, tac = x.tac[i % x.tac.length], ver = i < swN[0][1] ? swN[0][0] : (swN[1] || swN[0])[0];
        const t = () => t0 + rnd() * 28 * DAY;
        const lte = rnd() < x.p[0], sa = rnd() < x.p[2] / Math.max(x.p[0], 0.01) && lte, volte = x.m === "Model D" ? ver === "D-9.4" && rnd() < 0.98 : rnd() < x.p[1] / Math.max(x.p[0], 0.01) && lte, vonr = sa && rnd() < x.p[3] / Math.max(x.p[2], 0.01);
        if (lte) for (let k = 0; k < 2; k++) core.push(`${iso(t())},${id},${tac},LTE,attach,success`); else core.push(`${iso(t())},${id},${tac},UTRAN,attach,success`);
        if (sa) core.push(`${iso(t())},${id},${tac},NR,registration,success`);
        if (volte) { ims.push(`${iso(t())},${id},${tac},LTE,REGISTER,,success`); for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) ims.push(`${iso(t())},${id},${tac},LTE,call,VoLTE,success`); }
        if (sa && (volte || x.p[1] > 0.5)) ims.push(`${iso(t())},${id},${tac},NR,REGISTER,,success`);
        if (vonr) for (let k = 0, n = 1 + Math.floor(rnd() * 3); k < n; k++) ims.push(`${iso(t())},${id},${tac},NR,call,VoNR,success`);
        if (sa && !vonr && (volte || x.p[1] > 0.5)) ims.push(`${iso(t())},${id},${tac},LTE,call,VoLTE,success`);   // on SA, voice still goes to LTE (EPS fallback)
      }
    });
    const tacdb = ["tac,brand,model,volte,nr_sa,vonr"].concat(M.flatMap((x) => x.tac.map((t) => `${t},${x.b},${x.m},${x.claim[0]},${x.claim[1]},${x.claim[2]}`)));
    return {
      core: [{ name: "core_registrations_4w_masked.csv", data: core.join("\r\n") }],
      ims: [{ name: "ims_registrations_calls_4w_masked.csv", data: ims.join("\r\n") }],
      sw: [{ name: "device_software_versions.csv", data: sw.join("\r\n") }],
      tacdb: [{ name: "tac_database_extract.csv", data: tacdb.join("\r\n") }],
    };
  }

  /* ---------- readers ---------- */
  async function tablesOf(f) { return f.kind === "xlsx" ? await f.sheets() : [await f.table()]; }
  const g = (r, i) => (i >= 0 ? String(r[i] === undefined || r[i] === null ? "" : r[i]).trim() : "");
  const cols = (tb) => { const I = (re) => tb.idx(re); return { t: I([/^(event[ _]?time([ _]?utc)?|time|timestamp|start[ _]?time|date)$/i, /time|date/i]), id: I([/^(subscriber[ _]?hash|subscriber|sub[ _]?id|imsi|supi|msisdn|gpsi|user)$/i, /subscriber|imsi|supi|user/i]), tac: I([/^(imei[ _]?tac|tac|type[ _]?allocation[ _]?code)$/i, /tac/i]), imei: I([/^(imei|imeisv|pei)$/i]), rat: I([/^(rat|access|radio|technology|access[ _]?type)$/i, /rat|access/i]), pr: I([/^(procedure|event|message|method)$/i]), ct: I([/^(call[ _]?type|service|bearer)$/i]), res: I([/^(result|status|outcome)$/i]) }; };
  // an identity in clear rejects the file before anything is read: 14-16 digits in a subscriber or device column
  const clearIds = (tb, c) => { const bad = []; [c.id, c.imei].filter((i) => i >= 0).forEach((i) => { const n = tb.rows.slice(0, 500).filter((r) => /^\+?\d{14,16}$/.test(g(r, i))).length; if (n) bad.push(`${tb.headers[i]}: ${n} value(s) look like a full IMSI or IMEI`); }); return bad; };

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; ctx.step(0, "run");
    const repl = TK.num(o.repl); if (!Number.isFinite(repl) || repl < 0 || repl > 100) ctx.fail('Set "Handset replacement": the forecast moves users to new phones at your rate, never a default.', [{ what: "Handset replacement per year", how: "From your device or commercial team; the sample value is only an example." }]);
    const recs = [], rejected = []; let rows = 0;
    for (const [src, list] of [["core", F.core], ["ims", F.ims]]) for (const f of list || []) for (const tb of await tablesOf(f)) {
      const c = cols(tb); if (c.id < 0 || (c.tac < 0 && c.imei < 0)) { ctx.log(`${f.name}: needs a masked subscriber column and the type allocation code`, "w"); continue; }
      const bad = clearIds(tb, c); if (bad.length) { rejected.push({ f: f.name, why: bad.join("; ") }); ctx.log(`${f.name}: rejected before processing, ${bad.join("; ")}`, "e"); continue; }
      tb.rows.forEach((r) => { rows++; const tac = c.tac >= 0 ? g(r, c.tac).replace(/\D/g, "").slice(0, 8) : TK.mask.tacOf(g(r, c.imei)); const ct = g(r, c.ct), pr = g(r, c.pr); recs.push({ src, t: TK.parseTime(g(r, c.t)), id: g(r, c.id), tac, rat: g(r, c.rat).toUpperCase(), ev: /regist/i.test(pr) ? "reg" : /call|invite|session/i.test(pr) || ct ? "call" : /attach/i.test(pr) ? "attach" : pr.toLowerCase(), ct: /vonr|nr/i.test(ct) ? "VoNR" : /volte|lte/i.test(ct) ? "VoLTE" : ct, ok: !/fail|reject|error/i.test(g(r, c.res)) }); });
    }
    if (!recs.length) ctx.fail(rejected.length ? "Every record file was rejected: subscriber or device identities are in clear." : "Core and IMS records are needed: readiness is measured from what each model really does.", rejected.length ? rejected.map((x) => ({ what: x.f, how: `${x.why}. Mask at source: keep the 8-digit type allocation code, hash the subscriber, then export again.` })) : [{ what: "Core registration and session records", how: "Probe xDRs or the core's event records: CSV with time, masked subscriber, type allocation code, RAT, procedure, result." }, { what: "IMS registration and call records", how: "IMS CDRs or probe xDRs: VoLTE and VoNR, 4 weeks." }]);
    ctx.step(0, rejected.length ? "warn" : "ok", `${TK.fmt(rows)} records from ${(F.core || []).length + (F.ims || []).length - rejected.length} file(s)${rejected.length ? `; rejected: ${rejected.map((x) => x.f).join(", ")}` : ""}`);
    const ids = TK.uniq(recs.map((r) => r.id));
    ctx.step(1, rejected.length ? "warn" : "ok", `${TK.fmt(ids.length)} subscribers, every one already masked at source (no IMSI or full IMEI in clear); the 8-digit type allocation code is the only device identity kept${rejected.length ? `; ${rejected.length} file(s) with identities in clear rejected` : ""}`);
    const ts = recs.map((r) => r.t).filter(Number.isFinite), from = Math.min(...ts), to = Math.max(...ts);
    ctx.step(2, "ok", `${TK.fmtTime(from, { dateOnly: true })} to ${TK.fmtTime(to, { dateOnly: true })} UTC, ${TK.fmt((to - from) / DAY, 0)} days`);
    // type allocation codes to models
    const TAC = new Map(); for (const f of F.tacdb || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { t: I([/^(tac|type[ _]?allocation[ _]?code)$/i, /tac/i]), b: I([/^(brand|manufacturer|vendor|make)$/i]), m: I([/^(model|model[ _]?name|marketing[ _]?name|name)$/i, /model/i]), v: I([/volte/i]), s: I([/sa|standalone|5g/i]), n: I([/vonr/i]) }; if (c.t < 0) continue; tb.rows.forEach((r) => TAC.set(g(r, c.t).slice(0, 8), { brand: g(r, c.b), model: g(r, c.m) || `TAC ${g(r, c.t)}`, claim: { volte: g(r, c.v), sa: g(r, c.s), vonr: g(r, c.n) } })); }
    const SW = new Map(); for (const f of F.sw || []) for (const tb of await tablesOf(f)) { const I = (re) => tb.idx(re), c = { t: I([/tac/i]), v: I([/^(software[ _]?version|sw[ _]?version|version|firmware)$/i, /version|software/i]), n: I([/^(subscribers|users|count|devices)$/i]), id: I([/subscriber|user[ _]?id/i]) }; if (c.t < 0 || c.v < 0) continue; tb.rows.forEach((r) => { const k = g(r, c.t).slice(0, 8); if (!SW.has(k)) SW.set(k, []); SW.get(k).push({ v: g(r, c.v), n: c.n >= 0 ? TK.num(r[c.n]) : 1 }); }); }
    const tacs = TK.uniq(recs.map((r) => r.tac).filter(Boolean)), known = tacs.filter((t) => TAC.has(t));
    ctx.step(3, known.length < tacs.length ? "warn" : "ok", `${tacs.length} type allocation codes seen; ${known.length} named by your TAC database${known.length < tacs.length ? `, ${tacs.length - known.length} shown by code` : ""}`);
    // per model: share of its users that really do each step
    const byUser = TK.groupBy(recs, (r) => r.id), users = [];
    byUser.forEach((rs, id) => { const tac = TK.uniq(rs.map((r) => r.tac).filter(Boolean))[0] || ""; users.push({ id, tac, model: TAC.has(tac) ? TAC.get(tac).model : `TAC ${tac}`, lte: rs.some((r) => r.rat === "LTE" || r.rat === "E-UTRAN"), volte: rs.some((r) => r.src === "ims" && r.ct === "VoLTE" && r.ok) || rs.some((r) => r.src === "ims" && r.ev === "reg" && r.ok && /LTE/.test(r.rat)), sa: rs.some((r) => r.src === "core" && /^NR$|^5G|^NG-RAN/.test(r.rat) && r.ok), vonr: rs.some((r) => r.src === "ims" && r.ct === "VoNR" && r.ok), ims: rs.some((r) => r.src === "ims"), calls: rs.filter((r) => r.src === "ims" && r.ev === "call").length }); });
    const minN = 20, models = Array.from(TK.groupBy(users, (u) => u.model)).map(([m, us]) => {
      const sh = {}; STEPS.forEach(([k]) => (sh[k] = us.filter((u) => u[k]).length / us.length)); const tac = TK.uniq(us.map((u) => u.tac)), info = TAC.get(tac[0]) || { brand: "", claim: {} }, sw = SW.get(tac[0]) || [];
      const cls = us.length < minN ? "unknown" : sh.vonr >= 0.5 ? "ready" : sh.sa >= 0.5 ? "sa_novonr" : !us.some((u) => u.ims) ? "legacy" : sh.volte >= 0.8 ? "volte" : "volte_part";
      return { model: m, brand: info.brand, tacs: tac, n: us.length, sh, cls, claim: info.claim, sw, us };
    }).sort((a, b) => b.n - a.n);
    ctx.step(4, "ok", models.map((m) => `${m.model} ${m.n}`).join(", "));
    // fixes per model, from the evidence
    models.forEach((m) => {
      const said = (k) => /^y|true|1|yes/i.test(m.claim[k] || "");
      if (m.cls === "sa_novonr") m.fix = { kind: "Software or carrier settings", t: `${TK.fmt(100 * m.sh.sa, 0)} % of its users are on 5G SA, ${TK.fmt(100 * m.sh.vonr, 0)} % ever make a VoNR call${said("vonr") ? "; your TAC database lists it as VoNR capable" : ""}${m.sw.length ? `; software seen: ${m.sw.map((s) => `${s.v} (${TK.fmt(s.n)})`).join(", ")}` : ""}`, act: "Confirm with the handset vendor which software or carrier settings enable VoNR on your network, then push it to this model", users: Math.round(m.n * m.sh.sa) };
      else if (m.cls === "volte_part") { const by = m.sw.length > 1 ? m.sw.map((s) => s.v) : []; m.fix = { kind: "Software update", t: `VoLTE used by ${TK.fmt(100 * m.sh.volte, 0)} % of its users${m.sw.length > 1 ? `; software seen: ${m.sw.map((s) => `${s.v} (${TK.fmt(s.n)} users)`).join(", ")}` : ""}`, act: m.sw.length > 1 ? `Test VoLTE on ${m.sw.slice().sort((a, b) => b.v.localeCompare(a.v, undefined, { numeric: true }))[0].v}, the latest version seen, then move the other users to it if it works` : "Check the carrier settings for VoLTE on this model", users: Math.round(m.n * (1 - m.sh.volte)) }; void by; }
      else if (m.cls === "legacy") m.fix = { kind: "Handset upgrade", t: `No IMS registration in ${TK.fmt((to - from) / DAY, 0)} days: its users' calls stay on 2G or 3G${said("volte") ? "" : "; your TAC database lists no VoLTE"}`, act: "Sunset risk list: target these users with handset offers before 2G/3G switch-off", users: m.n };
      else if (m.cls === "volte") m.fix = { kind: "No fix on the network", t: `5G SA used by ${TK.fmt(100 * m.sh.sa, 0)} %${said("sa") ? "" : "; your TAC database lists no 5G SA"}`, act: "VoNR arrives with handset replacement", users: 0 };
      else m.fix = null;
    });
    // forecast: VoNR share of voice users, as today and with the fixes, users replacing handsets at your rate
    const voiceUsers = users.filter((u) => u.ims || u.lte).length, ready = models.filter((m) => m.cls === "ready"), readyRate = ready.length ? TK.sum(ready.map((m) => m.n * m.sh.vonr)) / TK.sum(ready.map((m) => m.n)) : 0;
    const now = TK.sum(models.map((m) => m.n * m.sh.vonr)), fixGain = TK.sum(models.filter((m) => m.cls === "sa_novonr").map((m) => m.n * m.sh.sa * readyRate));
    const qr = repl / 100 / 4, d = new Date(to), q0 = Math.floor(d.getUTCMonth() / 3) + 1, y0 = d.getUTCFullYear(), Q = [];
    for (let k = 0; k <= 6; k++) { const qi = (q0 - 1 + k) % 4 + 1, y = y0 + Math.floor((q0 - 1 + k) / 4), mv = (base) => base + (voiceUsers - base) * (1 - Math.pow(1 - qr, k)) * readyRate; Q.push({ k, lab: `Q${qi} ${y}`, asis: (100 * mv(now)) / voiceUsers, fixed: (100 * mv(now + (k >= 1 ? fixGain : 0))) / voiceUsers }); }
    ctx.step(5, models.some((m) => m.cls === "sa_novonr" || m.cls === "legacy") ? "warn" : "ok", `VoNR used by ${TK.fmt((100 * now) / voiceUsers, 1)} % of voice users today; ${models.filter((m) => m.cls === "sa_novonr").map((m) => `${m.model} SA-ready without VoNR`).concat(models.filter((m) => m.cls === "legacy").map((m) => `${m.model} 2G/3G voice only`)).join("; ") || "no model held back"}`);
    return { models, users, recs, rejected, from, to, Q, now, voiceUsers, readyRate, fixGain, repl };
  }

  /* ---------- visuals ---------- */
  function matrixSvg(res) {
    const M = res.models.filter((m) => m.cls !== "unknown");
    const vals = M.map((m) => STEPS.map(([k]) => 1 - m.sh[k])), txt = M.map((m) => STEPS.map(([k]) => `${TK.fmt(100 * m.sh[k], 0)}%`)), marks = [];
    M.forEach((m, i) => { if (m.cls === "sa_novonr") marks.push({ r: i, c: 3 }); if (m.cls === "legacy") marks.push({ r: i, c: 1 }); });
    return TK.viz.heat(M.map((m) => `${m.model} · ${TK.fmt(m.n)}`), STEPS.map((s) => s[1]), vals, txt, { lw: 170, cw: 130, marks });
  }
  function usersSvg(res) {
    return TK.viz.bars(res.models.map((m) => ({ label: m.model, sub: `${m.brand ? m.brand + " · " : ""}${CL[m.cls].n}`, value: m.n, text: TK.fmt(m.n), color: CL[m.cls].c, tag: m.fix && m.fix.users ? `${TK.fmt(m.fix.users)} to fix` : "", tagColor: CL[m.cls].c })), { lw: 300, vw: 60, tagw: 110 });
  }
  function forecastSvg(res) {
    return TK.viz.line([{ name: "As today, with handset replacement", values: res.Q.map((q) => q.asis), color: "var(--navy)", dots: true }, { name: "With the model fixes", values: res.Q.map((q) => q.fixed), color: "var(--teal)", dots: true }], res.Q.map((q) => q.lab), { h: 250, ylabel: "% of voice users on VoNR", ymin: 0, ymax: 100, xstep: 1 });
  }
  function render(res, el) {
    const sa = res.models.filter((m) => m.cls === "sa_novonr"), lg = res.models.filter((m) => m.cls === "legacy");
    el.append(TK.ui.tiles([
      { k: "Users measured", v: TK.fmt(res.users.length), d: `${res.models.length} models · ${TK.fmt((res.to - res.from) / DAY, 0)} days`, state: "info" },
      { k: "VoNR today", v: `${TK.fmt((100 * res.now) / res.voiceUsers, 0)} %`, d: "of voice users", state: "info" },
      { k: "SA-ready, no VoNR", v: TK.fmt(TK.sum(sa.map((m) => m.fix.users))), d: sa.map((m) => m.model).join(", ") || "none", state: sa.length ? "bad" : "good" },
      { k: "2G/3G voice only", v: TK.fmt(TK.sum(lg.map((m) => m.n))), d: lg.map((m) => m.model).join(", ") || "none", state: lg.length ? "bad" : "good" },
      { k: "With the fixes", v: `${TK.fmt(res.Q[1] ? res.Q[1].fixed : NaN, 0)} %`, d: `VoNR share in ${res.Q[1] ? res.Q[1].lab : ""}`, state: "good" },
    ]));
    const mx = matrixSvg(res); el.appendChild(TK.ui.card("VoNR readiness by handset model · share of users", mx, { svg: mx, png: "Device_Readiness_Matrix", src: "users who really did each step in the period · outlined: the gap to fix" }));
    const fx = res.models.filter((m) => m.fix && m.fix.users); if (fx.length) el.appendChild(TK.ui.card("What each model needs", TK.ui.findings(fx.map((m) => ({ t: `${m.model} · ${CL[m.cls].n} · ${TK.fmt(m.fix.users)} users`, x: `${m.fix.t}. ${m.fix.act}.`, tone: m.cls === "volte_part" ? "amber" : "red" })))));
    const us = usersSvg(res); el.appendChild(TK.ui.card("Users per model", us, { svg: us, png: "Users_Per_Model", src: "masked subscribers seen per model in the period" }));
    const fc = forecastSvg(res); el.appendChild(TK.ui.card("Realistic VoNR forecast", fc, { svg: fc, png: "VoNR_Forecast", src: `share of voice users on VoNR · handsets replaced at ${res.repl} % a year, new phones behaving like today's VoNR models (${TK.fmt(100 * res.readyRate, 0)} % use VoNR)` }));
    el.appendChild(TK.ui.card("Every model", TK.ui.table(["Model", "Brand", "Type codes", "Users"].concat(STEPS.map((s) => s[1]), ["Readiness", "Listed as VoNR capable"]), res.models.map((m) => [m.model, m.brand, m.tacs.join(" "), m.n].concat(STEPS.map(([k]) => `${TK.fmt(100 * m.sh[k], 0)} %`), [TK.ui.pill(CL[m.cls].n, CL[m.cls].p), m.claim.vonr || "–"])))));
    if (res.rejected.length) el.appendChild(TK.ui.card("Files rejected", TK.ui.findings(res.rejected.map((x) => ({ t: x.f, x: `${x.why}. Mask at source and export again.`, tone: "red" })))));
  }

  /* ---------- deliverables ---------- */
  async function fixDoc(res) {
    const blocks = [{ svg: matrixSvg(res), caption: "Share of each model's users doing each step" }];
    res.models.filter((m) => m.fix).forEach((m) => blocks.push({ h: `${m.model}${m.brand ? ` · ${m.brand}` : ""}`, level: 2 }, { kv: [["Users", TK.fmt(m.n)], ["Readiness", CL[m.cls].n], ["Evidence", m.fix.t], ["Fix", `${m.fix.kind}: ${m.fix.act}`], ["Users affected", TK.fmt(m.fix.users)]] }));
    blocks.push({ h: "How it is measured" }, { bullets: ["The model comes from the 8-digit type allocation code; subscribers are masked at source and never shown.", "Each share counts users who really did the step in the period: attached on LTE, registered or called on VoLTE, registered on 5G SA, called on VoNR.", "A file with a full IMSI or IMEI in clear is rejected before processing."] });
    return TK.makeDoc({ title: "Fix list per model", subtitle: `${res.models.filter((m) => m.fix && m.fix.users).length} models to act on · ${TK.fmt(res.users.length)} users measured`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }
  async function forecastPptx(res) {
    const im = async (svg) => { const x = await TK.svgRaster(svg, "png", 2); return { png: x.bytes, w: x.w, h: x.h }; };
    return TK.pptx.write({ title: "VoNR forecast", slides: [
      { title: "Realistic VoNR forecast", img: await im(forecastSvg(res)), full: true, note: `Handsets replaced at ${res.repl} % a year (your setting); new phones behave like today's VoNR models` },
      { title: "Readiness by handset model", img: await im(matrixSvg(res)), full: true, note: "Share of each model's users who really did each step" },
      { title: "What moves the forecast", bullets: res.models.filter((m) => m.fix && m.fix.users).map((m) => `${m.model}: ${m.fix.kind.toLowerCase()} · ${TK.fmt(m.fix.users)} users · ${m.fix.act}`), small: true },
    ] });
  }

  TK.tool({
    code: "VOICE-03", name: "Device Readiness Map", cat: "Voice toolkit", kit: "VoLTE · VoNR", value: "Counts, for each handset model, how many users really use LTE, VoLTE, 5G SA and VoNR, names the models that need a fix, and forecasts the share of voice users on VoNR.",
    intro: "Load about four weeks of core and IMS records with the subscriber already hashed and only the first eight digits of the IMEI kept. The list of type codes gives the models their names, and the software list shows which versions are in use.",
    /*who*/ who: "For device teams and for planners who prepare a VoNR launch or a 2G or 3G switch-off.", /*end*/
    /*limits*/ limits: [
      "It sees use, not ability. A phone that can do VoNR but stayed out of 5G coverage counts as not using it.",
      "The software list has totals only, so the tool cannot prove which version a given user runs. A suggested version has to be tested first.",
      "The forecast assumes that new phones behave like the models already using VoNR and that your replacement rate stays the same.",
      "VoLTE counts users who registered on the IMS over LTE or made a VoLTE call. It does not count calls.",
      "Models with fewer than 20 users are shown without a class.",
    ], /*end*/
    /*sources*/ sources: [
      ["3GPP TS 23.003", "https://www.3gpp.org/dynareport/23003.htm", "the IMEI and its first eight digits, the type allocation code"],
    ], /*end*/
    /*verdict*/ verdict: (r) => {
      const h = TK.sortBy(r.models.filter((m) => m.cls === "sa_novonr"), (m) => -m.fix.users)[0], old = r.models.filter((m) => m.cls === "legacy"), e = r.Q[r.Q.length - 1], u = (n) => plural(n, "user");
      return `<b>${TK.fmt((100 * r.now) / r.voiceUsers, 0)} %</b> of the ${TK.fmt(r.voiceUsers)} voice users make VoNR calls today. ${h ? `<b>${h.model}</b> is the first model to fix: ${u(h.fix.users)} are on 5G SA and ${h.sh.vonr ? `only ${TK.fmt(100 * h.sh.vonr, 0)} % of its users make` : "none makes"} a VoNR call. ` : "No model is on 5G SA without using VoNR. "}${old.length ? `${old.map((m) => m.model).join(" and ")} (${u(TK.sum(old.map((m) => m.n)))}) never registered on the IMS, so ${old.length > 1 ? "their" : "its"} calls depend on 2G or 3G. ` : ""}By ${e.lab} the share reaches ${TK.fmt(e.asis, 0)} %${e.fixed - e.asis >= 0.5 ? `, or <b>${TK.fmt(e.fixed, 0)} %</b> with the fix` : ""}.`;
    }, /*end*/
    /*facts*/ facts: (r) => {
      const f = { users: r.users.length, voice_users: r.voiceUsers, vonr_now_pct: (100 * r.now) / r.voiceUsers, on_new_phones_pct: 100 * r.readyRate, last_quarter: r.Q[r.Q.length - 1].lab, forecast_as_today: r.Q[r.Q.length - 1].asis, forecast_with_fix: r.Q[r.Q.length - 1].fixed, models: r.models.map((m) => `${m.model}=${m.cls}`).sort().join(", ") };
      r.models.forEach((m) => { f[`${m.model} users`] = m.n; STEPS.forEach(([k]) => { f[`${m.model} ${k}`] = m.sh[k]; }); if (m.fix) f[`${m.model} to fix`] = m.fix.users; }); return f;
    }, /*end*/
    seeHint: "Each model by LTE, VoLTE, 5G SA and VoNR use, the fix it needs, and a realistic VoNR forecast",
    inputs: [
      { id: "core", name: "Core registration and session records", get: "Probe xDRs or the core's event records", fmt: "CSV · type code kept, IMSI and full IMEI masked", accept: ".csv,.xlsx,.txt" },
      { id: "ims", name: "IMS registration and call records", get: "IMS CDRs or probe xDRs", fmt: "CSV · VoLTE and VoNR · 4 weeks", accept: ".csv,.xlsx,.txt" },
      { id: "sw", name: "Device software versions", get: "Device management system, if available", fmt: "CSV · type code, software version, users", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "tacdb", name: "Type allocation code database", get: "Licensed TAC database", fmt: "CSV · type code to brand and model", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "repl", name: "Handset replacement", get: "Your device or commercial team", fmt: "Share of users replacing their phone each year", field: { type: "number", value: 25, unit: "% a year", step: 1, min: 0, sample: true } },
    ],
    steps: ["Integrity check", "Identity masking verified", "Time to UTC", "Type code extracted", "Counted per model", "Readiness scored"],
    miss: "A file with a full IMSI or IMEI in clear is refused before it is read. Without the list of type codes, models are shown by their code.",
    sample, run, render,
    deliver: [
      { name: "Device_Readiness_Matrix", fmt: ["xlsx"], desc: "Every model with its shares of LTE, VoLTE, 5G SA and VoNR use, and its fix.", make: async (res) => TK.xlsx.write([{ name: "Readiness", headers: ["Model", "Brand", "Type codes", "Users", "LTE data %", "VoLTE %", "5G SA %", "VoNR %", "Readiness", "Listed VoLTE", "Listed 5G SA", "Listed VoNR", "Fix", "Users to fix"], rows: res.models.map((m) => [m.model, m.brand, m.tacs.join(" "), m.n].concat(STEPS.map(([k]) => Math.round(1000 * m.sh[k]) / 10), [CL[m.cls].n, m.claim.volte || "", m.claim.sa || "", m.claim.vonr || "", m.fix ? `${m.fix.kind}: ${m.fix.act}` : "", m.fix ? m.fix.users : 0])) }, { name: "Software", headers: ["Model", "Software version", "Users"], rows: res.models.flatMap((m) => m.sw.map((s) => [m.model, s.v, s.n])) }, { name: "Forecast", headers: ["Quarter", "VoNR share as today %", "VoNR share with fixes %"], rows: res.Q.map((q) => [q.lab, Math.round(10 * q.asis) / 10, Math.round(10 * q.fixed) / 10]) }], { title: "Device readiness matrix" }) },
      { name: "Fix_List_Per_Model", fmt: ["pdf"], desc: "The fix each model needs and the number of users it concerns.", make: async (res) => fixDoc(res) },
      { name: "VoNR_Forecast", fmt: ["png", "pptx"], desc: "The VoNR share over the next quarters, with and without the fixes.", make: async (res, f) => (f === "png" ? (await TK.svgRaster(forecastSvg(res), "png", 2)).bytes : forecastPptx(res)) },
    ],
    money: { terms: [{ id: "a", label: "Users made voice-ready", auto: (res) => TK.sum(res.models.filter((m) => m.fix).map((m) => m.fix.users)) }, { id: "b", label: "Legacy cost per user per year" }], ops: ["×"], expr: "a*b", result: "Annual sunset saving", note: "The number of users with a fix is filled in from the result. The yearly cost of keeping a user on 2G or 3G is yours." },
    tech: [
      "Deciding which handset vendor to call first about VoNR settings.",
      "Finding the users who will lose voice when 2G or 3G is switched off.",
      "Giving the business a VoNR forecast based on the phones really in the network.",
      "Checking a vendor's statement that a model supports VoNR against what its users do.",
    ],
  });
})();
