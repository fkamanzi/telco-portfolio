
/* RF-04 User Coverage Map */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const TA_M = 78.07;   // one LTE timing advance step: 16 Ts there and back, 78.07 m one way (TS 36.213)

  /* ---------- sample: a week of MDT and measurement reports from 2,400 masked users; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(404), lat0 = -1.952, lon0 = 30.061, f = 806;
    const sites = TK.geo.sampleSites(lat0, lon0, 16, 21);
    const cells = []; sites.forEach((s) => [0, 120, 240].forEach((a, k) => cells.push({ cell: `L${s.id.slice(1)}${k + 1}`, site: s.id, lat: s.lat, lon: s.lon, az: (a + 25 + Math.round((rnd() - 0.5) * 20) + 360) % 360, h: s.h, tilt: 4, freq: f, env: "urban", power: 18.2, gain: 15.9 })));
    const P = TK.geo.proj(lat0, lon0);
    const OLD = P.ll(-900, 650), PLAZA = P.ll(1500, -800);   // an old quarter with thick walls, and a plaza several tall sites overshoot into
    const near = (la, lo, c, r) => TK.haversine(la, lo, c[0], c[1]) < r;
    const shadow = (la, lo) => 4 * Math.sin(la * 2100 + 1.3) * Math.cos(lo * 1900 + 0.4) + 3 * Math.sin(la * 5300 - lo * 4100 + 2.1) + 2 * Math.cos(la * 9100 + lo * 8700);
    const over = cells.slice().sort((a, b) => TK.haversine(a.lat, a.lon, PLAZA[0], PLAZA[1]) - TK.haversine(b.lat, b.lon, PLAZA[0], PLAZA[1])).slice(2, 6).map((c) => c.cell);
    const meas = (la, lo, indoor) => {
      let xs = cells.map((c) => { let v = TK.geo.rx(c, la, lo, { hm: 1.5 }) + shadow(la, lo) * 0.8 + (rnd() - 0.5) * 4; if (indoor) v -= near(la, lo, OLD, 0.38) ? 19 : 9; return { c, v }; });
      if (near(la, lo, PLAZA, 0.35)) { const top = Math.max(...xs.map((x) => x.v)); xs.forEach((x) => { if (over.includes(x.c.cell)) x.v = top - rnd() * 4; }); }   // four cells reach the plaza at the same level
      xs = xs.sort((a, b) => b.v - a.v);
      const s = xs[0], lin = (x) => Math.pow(10, x / 10), I = xs.slice(1, 8).reduce((a, x) => a + lin(x.v - s.v) * 0.5, 0), N = lin(-121 - s.v);
      return { xs, rsrq: Math.max(-19.5, Math.min(-3, -10.8 - 10 * Math.log10(1 + I + N))) };
    };
    const tok = (i) => `UE-${(TK.hash32("u" + i) >>> 0).toString(16).padStart(8, "0").slice(0, 6)}`;
    const mdt = ["time,ue,cell,rsrp_dbm,rsrq_db,lat,lon,n1_cell,n1_rsrp,n2_cell,n2_rsrp,n3_cell,n3_rsrp"], mr = ["time,ue,cell,rsrp_dbm,rsrq_db,ta,n1_cell,n1_rsrp,n2_cell,n2_rsrp,n3_cell,n3_rsrp"];
    const d0 = Date.UTC(2026, 9, 3) - 2 * 3600000, p2 = (n) => String(n).padStart(2, "0"), iso = (t) => { const d = new Date(t + 7200000); return `${d.getUTCFullYear()}-${p2(d.getUTCMonth() + 1)}-${p2(d.getUTCDate())}T${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}:${p2(d.getUTCSeconds())}+02:00`; };
    for (let u = 0; u < 2400; u++) {
      const r = rnd(); const home = r < 0.3 ? [OLD[0] + (rnd() - 0.5) * 0.006, OLD[1] + (rnd() - 0.5) * 0.006] : P.ll((rnd() - 0.5) * 5000, (rnd() - 0.5) * 5000);
      const work = rnd() < 0.15 ? [PLAZA[0] + (rnd() - 0.5) * 0.005, PLAZA[1] + (rnd() - 0.5) * 0.005] : P.ll((rnd() - 0.5) * 3500, (rnd() - 0.5) * 3500);
      const n = 12 + Math.floor(rnd() * 10);
      for (let k = 0; k < n; k++) {
        const day = Math.floor(rnd() * 7), hr = Math.floor(rnd() < 0.5 ? 17 + rnd() * 6 : 7 + rnd() * 10); const t = d0 + day * 86400000 + hr * 3600000 + Math.floor(rnd() * 3600000);
        const at = hr >= 9 && hr < 17 && rnd() < 0.7 ? work : rnd() < 0.75 ? home : P.ll((rnd() - 0.5) * 5000, (rnd() - 0.5) * 5000);
        const la = at[0] + (rnd() - 0.5) * 0.0012, lo = at[1] + (rnd() - 0.5) * 0.0012, indoor = at !== home && at !== work ? rnd() < 0.3 : rnd() < 0.85;
        const m = meas(la, lo, indoor); const s = m.xs[0]; if (s.v < -132) continue;
        const nb = m.xs.slice(1, 4).map((x) => `${x.c.cell},${x.v.toFixed(1)}`).join(",");
        if (rnd() < 0.6) mdt.push(`${iso(t)},${tok(u)},${s.c.cell},${s.v.toFixed(1)},${m.rsrq.toFixed(1)},${la.toFixed(6)},${lo.toFixed(6)},${nb}`);
        else { const d = TK.haversine(s.c.lat, s.c.lon, la, lo) * 1000; mr.push(`${iso(t)},${tok(u)},${s.c.cell},${s.v.toFixed(1)},${m.rsrq.toFixed(1)},${Math.max(0, Math.round(d / TA_M))},${nb}`); }
      }
    }
    const cdb = ["site,cell,lat,lon,azimuth,height,tilt,band"].concat(cells.map((c) => `${c.site},${c.cell},${c.lat},${c.lon},${c.az},${c.h},${c.tilt},B20`)).join("\n");
    return { mr: [{ name: "mr_export_b20_week41.csv", data: mr.join("\n") }], mdt: [{ name: "mdt_m1_b20_week41.csv", data: mdt.join("\n") }], cells: [{ name: "cells_b20.csv", data: cdb }] };
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const sz = o.sq >= 30 ? o.sq : 150, minN = o.min >= 1 ? Math.round(o.min) : 20, mg = o.mg > 0 ? o.mg : 6, oc = o.oc >= 2 ? Math.round(o.oc) : 4;
    const cls = String(o.cls || "-95, -105, -115").split(/[,;\s]+/).map(Number).filter(Number.isFinite).sort((a, b) => b - a); while (cls.length < 3) cls.push((cls[cls.length - 1] || -105) - 10);
    if (!(F.mr || []).length && !(F.mdt || []).length) ctx.fail("Measurement reports or MDT records are needed: the map is drawn from what phones measured.", [{ what: "MDT records", how: "OSS MDT collection where enabled: time, masked user, serving cell, RSRP, RSRQ, latitude, longitude, neighbour RSRP." }, { what: "Measurement reports", how: "OSS trace or MR export (ENM, U2020/MAE, NetAct, UME): time, masked user, cell, RSRP, RSRQ, timing advance." }]);
    if (!(F.cells || []).length) ctx.fail("Cell and site data are needed to place reports without a location.", [{ what: "Cell and site data", how: "OSS CM export or planning tool: cell, latitude, longitude, azimuth." }]);
    ctx.step(0, "run");
    const { cells } = await TK.geo.loadCells(ctx, F.cells); const C = new Map(cells.map((c) => [TK.ran ? String(c.cell).toUpperCase() : String(c.cell).toUpperCase(), c]));
    const tabs = []; for (const f of (F.mdt || []).concat(F.mr || [])) tabs.push({ f, tb: await f.table(), mdt: (F.mdt || []).includes(f) });
    ctx.step(0, "ok", `${cells.length} cells; ${tabs.map((x) => `${x.f.name}: ${TK.fmt(x.tb.rows.length)} records`).join(", ")}`);
    // step 1: masking verified before anything else is read
    ctx.step(1, "run");
    const clear = []; let checked = 0;
    for (const { f, tb } of tabs) tb.headers.forEach((h, k) => { const id = TK.mask.idColumn(h) || /imei|pei/i.test(h); let n = 0; const st = Math.max(1, Math.floor(tb.rows.length / 15000)); for (let i = 0; i < tb.rows.length; i += st) { const v = String(tb.rows[i][k] == null ? "" : tb.rows[i][k]).trim(); if (!v) continue; checked++; if ((id && /^\+?\d{9,17}$/.test(v)) || (!id && v.length >= 9 && /\d{9}/.test(v) && TK.mask.text(v) !== v)) n++; } if (n) clear.push(`${f.name} · "${h}": ${n}`); });
    TK.mask.reset();
    if (clear.length) ctx.fail("Identities in clear: the files are rejected before anything else is read.", [{ what: "Records masked at source", how: `Replace IMSI, MSISDN and IMEI with tokens at export; the map needs only signal, quality, cell, time and position. Found: ${clear.slice(0, 4).join("; ")}` }]);
    ctx.step(1, "ok", `${TK.fmt(checked)} values checked: no IMSI, MSISDN or IMEI in clear`);
    // step 2: time to UTC, samples read and located
    ctx.step(2, "run");
    const S = []; let noCell = 0, noLoc = 0, noLev = 0, viaTa = 0;
    for (const { f, tb, mdt } of tabs) {
      const ti = tb.idx([/^(time|timestamp|date[ _]?time|utc|event[ _]?time)$/i, /time/i]), ui = tb.idx([/^(ue|ue[ _]?(id|token)|user|subscriber|token|imsi[ _]?masked|sub)$/i, /^ue|user|token/i]), ci = tb.idx([/^(cell|serving[ _]?cell|cell[ _]?(id|name))$/i, /serving|cell/i]), ri = tb.idx([/^(rsrp|rsrp[ _]?dbm|serving[ _]?rsrp)$/i, /rsrp/i]), qi = tb.idx([/^(rsrq|rsrq[ _]?db|serving[ _]?rsrq)$/i, /rsrq/i]), la = tb.idx([/^(lat|latitude)$/i, /lat/i]), lo = tb.idx([/^(lon|lng|long|longitude)$/i, /lon/i]), ai = tb.idx([/^(ta|timing[ _]?advance|ta[ _]?index)$/i]), tm = tb.idx([/^(ta[ _]?m|distance[ _]?m)$/i]);
      const nb = []; tb.headers.forEach((h, k) => { const m = /^n(\d+)[ _]?(cell|pci|id)$/i.exec(h); if (m) { const r = tb.headers.findIndex((x) => new RegExp(`^n${m[1]}[ _]?rsrp`, "i").test(x)); if (r >= 0) nb.push([k, r]); } });
      if (ci < 0 || ri < 0) { ctx.log(`${f.name}: needs serving cell and RSRP columns`, "e"); continue; }
      for (const r of tb.rows) {
        const c = C.get(String(r[ci] || "").trim().toUpperCase()); if (!c) { noCell++; continue; } if (!Number.isFinite(TK.num(r[ri]))) { noLev++; continue; }
        let lat = la >= 0 ? TK.num(r[la]) : NaN, lon = lo >= 0 ? TK.num(r[lo]) : NaN, approx = false;
        if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
          const dm = tm >= 0 ? TK.num(r[tm]) : ai >= 0 ? (TK.num(r[ai]) + 0.5) * TA_M : NaN; if (!Number.isFinite(dm) || !Number.isFinite(c.az)) { noLoc++; continue; }
          const h = TK.hash32(String(r[ti]) + String(r[ui])) >>> 0, a = c.az + (((h % 1000) / 1000) - 0.5) * 60, d = (dm + ((((h >>> 10) % 1000) / 1000) - 0.5) * TA_M) / 1000;
          lat = c.lat + (d * Math.cos((a * Math.PI) / 180)) / 110.574; lon = c.lon + (d * Math.sin((a * Math.PI) / 180)) / (111.32 * Math.cos((c.lat * Math.PI) / 180)); approx = true; viaTa++;
        }
        const nbs = nb.map(([k, q]) => TK.num(r[q])).filter(Number.isFinite);
        S.push({ t: ti >= 0 ? TK.parseTime(r[ti]) : NaN, u: ui >= 0 ? String(r[ui]) : "", c, rsrp: TK.num(r[ri]), rsrq: qi >= 0 ? TK.num(r[qi]) : NaN, lat, lon, approx, nbs, mdt });
      }
    }
    if (!S.length) ctx.fail("No record could be placed on the map.", [{ what: "Positions", how: "MDT latitude and longitude, or a timing advance with the serving cell's azimuth in the cell data." }]);
    const ts = S.map((s) => s.t).filter(Number.isFinite); const zoneOff = (() => { const o2 = TK.time.stats.offsets; const k = Object.keys(o2).sort((a, b) => o2[b] - o2[a])[0]; return k !== undefined ? Number(k) : TK.time.defaultOffset; })();
    ctx.step(2, "ok", `${TK.fmt(S.length)} samples ${ts.length ? `from ${new Date(Math.min(...ts)).toISOString().slice(0, 16).replace("T", " ")} to ${new Date(Math.max(...ts)).toISOString().slice(0, 16).replace("T", " ")} UTC` : ""}: ${TK.fmt(S.length - viaTa)} with MDT positions, ${TK.fmt(viaTa)} placed by timing advance and azimuth (approximate)${noCell ? `; ${noCell} with an unknown cell skipped` : ""}${noLoc ? `; ${noLoc} without a position skipped` : ""}${noLev ? `; ${noLev} without a signal level skipped` : ""}`);
    // step 3: binned per square
    ctx.step(3, "run");
    const lat0 = TK.mean(S.map((s) => s.lat)), lon0 = TK.mean(S.map((s) => s.lon)), P = TK.geo.proj(lat0, lon0);
    const bins = new Map();
    for (const s of S) { const [x, y] = P.xy(s.lat, s.lon); const i = Math.floor(x / sz), j = Math.floor(y / sz); const k = i + "," + j; let b = bins.get(k); if (!b) { const [la, lo] = P.ll((i + 0.5) * sz, (j + 0.5) * sz); b = { i, j, la, lo, s: [] }; bins.set(k, b); } b.s.push(s); }
    const sqs = Array.from(bins.values()).map((b) => { const r = b.s.map((s) => s.rsrp).sort((a, c) => a - c), q = b.s.map((s) => s.rsrq).filter(Number.isFinite); const ov = b.s.filter((s) => s.nbs.length && s.nbs.filter((v) => v >= s.rsrp - mg).length + 1 >= oc).length; const cc = Array.from(TK.groupBy(b.s, (s) => s.c.cell)).map(([c, v]) => [c, v.length]).sort((a, c) => c[1] - a[1]); const nbCells = new Map(); return { i: b.i, j: b.j, la: b.la, lo: b.lo, n: b.s.length, med: TK.median(r), p10: r[Math.floor(r.length * 0.1)], weakShare: r.filter((v) => v < cls[1]).length / r.length, rsrq: q.length ? TK.median(q) : NaN, users: new Set(b.s.map((s) => s.u)), ovShare: ov / b.s.length, cells: cc, approx: b.s.filter((s) => s.approx).length / b.s.length }; });
    ctx.step(3, "ok", `${TK.fmt(sqs.length)} squares of ${sz} m with at least one sample`);
    // step 4: sample counts checked: thin squares are unknown, never good
    ctx.step(4, "run");
    const known = sqs.filter((q) => q.n >= minN), unknown = sqs.length - known.length;
    ctx.step(4, "ok", `${TK.fmt(known.length)} squares with ${minN} samples or more; ${TK.fmt(unknown)} with fewer are shown as unknown`);
    // step 5: weak and overlap areas, ranked by users
    ctx.step(5, "run");
    const key = (i, j) => i + "," + j; const K = new Map(known.map((q) => [key(q.i, q.j), q]));
    const comps = (test) => { const seen = new Set(), out = []; for (const q of known) { const k0 = key(q.i, q.j); if (seen.has(k0) || !test(q)) continue; const comp = [], st = [q]; seen.add(k0); while (st.length) { const u = st.pop(); comp.push(u); [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].forEach(([a, b]) => { const kk = key(u.i + a, u.j + b); const v = K.get(kk); if (v && !seen.has(kk) && test(v)) { seen.add(kk); st.push(v); } }); } out.push(comp); } return out; };
    const summarise = (comp, kind) => { const us = new Set(); comp.forEach((q) => q.users.forEach((x) => us.add(x))); const n = TK.sum(comp.map((q) => q.n)); const cellsN = new Map(); comp.forEach((q) => q.cells.forEach(([c, v]) => cellsN.set(c, (cellsN.get(c) || 0) + v))); return { kind, sq: comp, n, users: us.size, area: (comp.length * sz * sz) / 1e6, la: TK.mean(comp.map((q) => q.la)), lo: TK.mean(comp.map((q) => q.lo)), med: TK.median(comp.map((q) => q.med)), rsrq: TK.median(comp.map((q) => q.rsrq).filter(Number.isFinite)), approx: TK.mean(comp.map((q) => q.approx)), cells: Array.from(cellsN.entries()).sort((a, b) => b[1] - a[1]) }; };
    const weak = comps((q) => q.med < cls[1]).filter((c) => c.length >= 2).map((c) => summarise(c, "weak")).sort((a, b) => b.users - a.users);
    const ovl = comps((q) => q.ovShare >= 0.3 && q.med >= cls[1]).filter((c) => c.length >= 2).map((c) => summarise(c, "overlap")).sort((a, b) => b.users - a.users);
    // hours: weak share per hour of day, local time
    const hrs = Array.from({ length: 24 }, (_, h) => { const xs = S.filter((s) => Number.isFinite(s.t) && new Date(s.t + zoneOff * 60000).getUTCHours() === h); return xs.length >= 30 ? (100 * xs.filter((s) => s.rsrp < cls[1]).length) / xs.length : NaN; });
    ctx.step(5, "ok", `${weak.length} weak area${nS(weak.length)}${weak[0] ? `, the largest touching ${TK.fmt(weak[0].users)} users` : ""}; ${ovl.length} overlap area${nS(ovl.length)} with ${oc}+ cells within ${mg} dB${ovl[0] ? `, the largest touching ${TK.fmt(ovl[0].users)} users` : ""}`);
    return { cells, S: S.length, sqs, known: known.length, guessed: known.filter((q) => q.approx > 0.5).length, unknown, weak, ovl, cls, sz, minN, mg, oc, hrs, viaTa, P0: [lat0, lon0], users: new Set(S.map((s) => s.u)).size };
  }

  /* ---------- visuals ---------- */
  const COLS = ["var(--green)", "var(--blue)", "var(--amber)", "var(--red)"], HEX = ["#1A7F37", "#2E6FD8", "#C97A08", "#C8322C"];
  const clsOf = (v, th) => (v >= th[0] ? 0 : v >= th[1] ? 1 : v >= th[2] ? 2 : 3);
  const halo = (svg) => svg.replace(/<text (?=[^>]*class="v[ls]")/g, '<text paint-order="stroke" stroke="var(--mapbg)" stroke-width="4" stroke-linejoin="round" ');
  function mapSvg(res, h) {
    const half = res.sz / 2000;
    const cells = res.sqs.map((q) => (q.n >= res.minN ? { lat: q.la, lon: q.lo, km: half, color: COLS[clsOf(q.med, res.cls)], op: 0.7 } : { lat: q.la, lon: q.lo, km: half, color: "var(--muted)", op: 0.18 }));
    const ovSet = new Set(res.ovl.flatMap((a) => a.sq)); const points = Array.from(ovSet).map((q) => ({ lat: q.la, lon: q.lo, r: 2.6, color: "var(--purple)", op: 0.95 }));
    const sites = Array.from(TK.groupBy(res.cells, (c) => c.site || c.cell)).map(([, cs]) => ({ lat: cs[0].lat, lon: cs[0].lon, r: 3, color: "var(--navy)", sectors: cs.filter((c) => Number.isFinite(c.az)).map((c) => ({ az: c.az, bw: 50, r: 10, color: "var(--navy)", op: 0.75 })) }));
    const labels = res.weak.slice(0, 2).map((a, i) => ({ lat: a.la, lon: a.lo, text: `weak ${i + 1}: ${TK.fmt(a.users)} users`, color: "var(--red)", anchor: "start", dx: 12, dy: -8 })).concat(res.ovl.slice(0, 1).map((a) => ({ lat: a.la, lon: a.lo, text: `overlap 1: ${TK.fmt(a.users)} users`, color: "var(--purple)", anchor: "end", dx: -40, dy: -22 })));
    return halo(TK.viz.map({ cells, points, sites, labels, h: h || 520, legend: [{ label: `≥ ${res.cls[0]}`, color: COLS[0] }, { label: `≥ ${res.cls[1]}`, color: COLS[1] }, { label: `≥ ${res.cls[2]}`, color: COLS[2] }, { label: "below", color: COLS[3] }, { label: "overlap", color: "var(--purple)" }, { label: "unknown", color: "var(--muted)" }] }));
  }
  function weakSvg(res) { return TK.viz.bars(res.weak.slice(0, 8).map((a, i) => ({ label: `Weak area ${i + 1} · ${TK.fmt(a.area, 2)} km²`, sub: `median ${TK.fmt(a.med, 0)} dBm · cells ${a.cells.slice(0, 2).map((c) => c[0]).join(", ")}${a.approx > 0.5 ? ", position estimated" : ""}`, value: a.users, text: `${TK.fmt(a.users)} users`, color: "var(--red)" })), { lw: 300, vw: 110 }); }
  function ovlSvg(res) { return TK.viz.bars(res.ovl.slice(0, 6).map((a, i) => ({ label: `Overlap ${i + 1} · ${TK.fmt(a.area, 2)} km²`, sub: `${a.cells.slice(0, 4).map((c) => c[0]).join(", ")} · RSRQ ${TK.fmt(a.rsrq, 1)} dB`, value: a.users, text: `${TK.fmt(a.users)} users`, color: "var(--purple)" })), { lw: 300, vw: 110 }); }
  function hourSvg(res) { return TK.viz.line([{ name: `samples below ${res.cls[1]} dBm`, values: res.hrs, color: "var(--red)", dots: true }], Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`), { ylabel: "% of samples, by hour of day (local)", ymin: 0, h: 240 }); }

  function render(res, el) {
    el.append(TK.ui.tiles([
      { k: "Samples", v: TK.fmt(res.S), d: `${TK.fmt(res.users)} users, masked · ${TK.fmt(100 * (1 - res.viaTa / res.S), 0)} % with MDT positions`, state: "info" },
      { k: "Squares known", v: `${TK.fmt(res.known)}`, d: `${TK.fmt(res.unknown)} more have under ${res.minN} samples: unknown${res.guessed ? `. ${TK.fmt(res.guessed)} rest mostly on timing advance` : ""}`, state: "info" },
      { k: "Weak areas", v: String(res.weak.length), d: res.weak[0] ? `largest touches ${TK.fmt(res.weak[0].users)} users` : `none below ${res.cls[1]} dBm`, state: res.weak.length ? "bad" : "good" },
      { k: "Overlap areas", v: String(res.ovl.length), d: res.ovl[0] ? `${res.ovl[0].cells.length} cells, RSRQ ${TK.fmt(res.ovl[0].rsrq, 1)} dB` : `${res.oc}+ cells within ${res.mg} dB`, state: res.ovl.length ? "warn" : "good" },
    ]));
    const ms = mapSvg(res); el.appendChild(TK.ui.card("What users' phones measured, square by square", ms, { svg: ms, png: "User_Coverage_Map", src: `median RSRP per ${res.sz} m square · grey: under ${res.minN} samples, unknown`, note: res.weak[0] ? `Weak area 1: median ${TK.fmt(res.weak[0].med, 0)} dBm across ${TK.fmt(res.weak[0].area, 2)} km², ${TK.fmt(res.weak[0].users)} users${res.weak[0].approx > 0.5 ? ", mostly from timing advance (approximate)" : ""}.` : "" }));
    if (res.weak.length) { const ws = weakSvg(res); el.appendChild(TK.ui.card("Weak areas, ranked by users", ws, { svg: ws, png: "Weak_Areas", src: `median RSRP below ${res.cls[1]} dBm · users counted from masked tokens` })); }
    if (res.ovl.length) { const os = ovlSvg(res); el.appendChild(TK.ui.card("Overlap areas: tune with tilt and power", os, { svg: os, png: "Overlap_Areas", src: `30 % or more of samples hear ${res.oc}+ cells within ${res.mg} dB`, note: "The signal is strong enough here, but several cells answer at the same level and quality falls. Tilt and power settle that, a new site does not." })); }
    if (res.hrs.some(Number.isFinite)) { const hs = hourSvg(res); el.appendChild(TK.ui.card("Across the day", hs, { svg: hs, png: "Weak_Share_By_Hour", src: "share of all samples below the fair level, per hour" })); }
  }

  /* ---------- deliverables ---------- */
  function kml(res) {
    const half = res.sz / 2; const P = TK.geo.proj(res.P0[0], res.P0[1]);
    const polys = res.sqs.map((q) => { const [x, y] = P.xy(q.la, q.lo); const c = q.n >= res.minN ? clsOf(q.med, res.cls) : 4; return { name: q.n >= res.minN ? `${TK.fmt(q.med, 0)} dBm · ${q.n} samples · ${q.users.size} users` : `unknown · ${q.n} samples`, style: "c" + c, coords: [P.ll(x - half, y - half), P.ll(x + half, y - half), P.ll(x + half, y + half), P.ll(x - half, y + half)] }; });
    return TK.geo.kml("User coverage map", { styles: HEX.map((h, i) => ({ id: "c" + i, color: h })).concat([{ id: "c4", color: "#8A94A3" }, { id: "weak", color: "#C8322C" }, { id: "ovl", color: "#6941C6" }]), polys, points: res.weak.map((a, i) => ({ name: `Weak area ${i + 1}`, desc: `${TK.fmt(a.users)} users, median ${TK.fmt(a.med, 0)} dBm`, lat: a.la, lon: a.lo, style: "weak" })).concat(res.ovl.map((a, i) => ({ name: `Overlap ${i + 1}`, desc: `${a.cells.length} cells: ${a.cells.slice(0, 5).map((c) => c[0]).join(", ")}`, lat: a.la, lon: a.lo, style: "ovl" }))) });
  }

  TK.tool({
    code: "RF-04", name: "User Coverage Map", cat: "RF Planning & Coverage",
    value: "Maps the signal that customers' phones really measured, indoors and out, and ranks the weak and the overlapping areas by the number of users inside.",
    who: "For optimisation teams and for anyone answering coverage complaints.",
    intro: "Load measurement reports, MDT records or both, with identities already masked, and the cell list. Files that still hold a number in clear are refused before anything else is read.",
    inputs: [
      { id: "mr", name: "Measurement reports", get: "trace or measurement report export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "CSV or Excel: time, masked user, cell, RSRP, RSRQ, timing advance, neighbour cells with their RSRP", accept: ".csv,.xlsx,.txt,.zip,.gz", optional: true },
      { id: "mdt", name: "MDT records", get: "MDT collection, where it is switched on", fmt: "The same columns with latitude and longitude in place of the timing advance", accept: ".csv,.xlsx,.txt,.zip,.gz", optional: true },
      { id: "cells", name: "Cell and site data", get: "configuration export or planning tool", fmt: "CSV or Excel: cell, site, latitude, longitude, azimuth", accept: ".csv,.xlsx,.txt" },
      { id: "sq", name: "Map square", get: "your planning practice", fmt: "Side of one square.", field: { type: "number", value: 150, unit: "m", step: 25, min: 30, sample: true } },
      { id: "min", name: "Samples per square", get: "your quality rule", fmt: "A square with fewer is shown as unknown, never as good.", field: { type: "number", value: 20, unit: "samples", step: 5, min: 1, sample: true } },
      { id: "cls", name: "RSRP classes", get: "your coverage targets", fmt: "Good, fair and weak levels in dBm. Weak areas sit below the second one.", field: { type: "text", value: "-95, -105, -115", sample: true } },
      { id: "mg", name: "Overlap margin", get: "your optimisation rule", fmt: "Cells this close to the best one count as overlapping.", field: { type: "number", value: 6, unit: "dB", step: 1, min: 1, sample: true } },
      { id: "oc", name: "Overlap cells", get: "your optimisation rule", fmt: "This many cells or more at one level make an overlap.", field: { type: "number", value: 4, unit: "cells", step: 1, min: 2, sample: true } },
    ],
    steps: ["Integrity check", "Masking verified", "Time to UTC", "Binned per square", "Sample counts checked", "Map drawn"],
    miss: "A record without a position and without a timing advance is left out and counted. If a file holds an identity in clear, the run stops.",
    limits: ["A report without a position is placed at its timing advance distance and spread over 60 degrees around the azimuth of its cell. That is an estimate, and squares that rest mostly on it are counted in the result.", "Only phones that report are on the map. A place where nobody has service at all sends nothing and stays blank.", "Timing advance is read in LTE steps of 78 m. 5G steps depend on the subcarrier spacing: give those in metres."],
    sources: [["3GPP TS 37.320", "https://www.3gpp.org/dynareport/37320.htm", "minimisation of drive tests, where the MDT records come from"], ["3GPP TS 36.213", "https://www.3gpp.org/dynareport/36213.htm", "size of one LTE timing advance step"], ["3GPP TS 36.133", "https://www.3gpp.org/dynareport/36133.htm", "how phones report RSRP and RSRQ"]],
    sample, run, render,
    facts: (r) => ({ samples: r.S, users: r.users, placed_by_timing_advance: r.viaTa, squares: r.sqs.length, known_squares: r.known, mostly_estimated: r.guessed, weak_areas: r.weak.length, weak_users: r.weak.slice(0, 3).map((a) => a.users).join(" "), weak_km2: r.weak[0] ? r.weak[0].area : 0, weak_median_dbm: r.weak[0] ? r.weak[0].med : 0, weak_first_cell: r.weak[0] ? r.weak[0].cells[0][0] : "", overlap_areas: r.ovl.length, overlap_users: r.ovl[0] ? r.ovl[0].users : 0, share_weak_19h: r.hrs[19] }),
    verdict: (r) => { const w = r.weak[0], v = r.ovl[0]; return `${w ? `<b>${r.weak.length} weak area${nS(r.weak.length)}</b>${r.weak.length === 1 ? " touches" : ". The largest touches"} <b>${TK.fmt(w.users)} of ${TK.fmt(r.users)} users</b> on ${TK.fmt(w.area, 2)} km², at a median of ${TK.fmt(w.med, 0)} dBm` : `No area below ${TK.fmt(r.cls[1])} dBm among ${TK.fmt(r.known)} known squares`}.${v ? ` In ${r.ovl.length} other place${nS(r.ovl.length)} the signal is strong but ${r.oc} or more cells overlap${r.ovl.length > 1 ? `, the largest with ${TK.fmt(v.users)} users` : `, for ${TK.fmt(v.users)} users`}.` : ""}`; },
    deliver: [
      { name: "User_Coverage_Map", fmt: ["png", "kml"], desc: "The map as a picture, or as squares with level, samples and users for Google Earth.", make: async (res, f) => (f === "kml" ? { filename: TK.fileName("User_Coverage_Map", "kml"), data: kml(res) } : { filename: TK.fileName("User_Coverage_Map", "png"), data: (await TK.svgRaster(mapSvg(res), "png", 2)).bytes }) },
      { name: "Weak_Areas_By_Users", fmt: ["xlsx"], desc: "Each weak area with its users, size, levels, centre and serving cells.", make: async (res) => TK.xlsx.write([{ name: "Weak areas", headers: ["Rank", "Users", "Area (km²)", "Squares", "Samples", "Median RSRP (dBm)", "Median RSRQ (dB)", "Centre latitude", "Centre longitude", "Serving cells", "Positions from timing advance (%)"], rows: res.weak.map((a, i) => [i + 1, a.users, Math.round(a.area * 100) / 100, a.sq.length, a.n, Math.round(a.med * 10) / 10, Number.isFinite(a.rsrq) ? Math.round(a.rsrq * 10) / 10 : "", Math.round(a.la * 1e5) / 1e5, Math.round(a.lo * 1e5) / 1e5, a.cells.slice(0, 5).map((c) => `${c[0]} (${c[1]})`).join(", "), Math.round(100 * a.approx)]) }, { name: "Settings", headers: ["Setting", "Value"], rows: [["Square", `${res.sz} m`], ["Samples per square", res.minN], ["RSRP classes", res.cls.join(", ")], ["Weak", `median below ${res.cls[1]} dBm`]] }], { title: "Weak areas by users" }) },
      { name: "Overlap_Areas", fmt: ["csv"], desc: "Every overlapping square and the cells heard there, for tilt and power work.", make: async (res) => TK.csv.stringify(["area", "square_lat", "square_lon", "samples", "users", "share_overlapping_pct", "median_rsrp_dbm", "median_rsrq_db", "cells_heard"], res.ovl.flatMap((a, i) => a.sq.map((q) => [i + 1, Math.round(q.la * 1e5) / 1e5, Math.round(q.lo * 1e5) / 1e5, q.n, q.users.size, Math.round(100 * q.ovShare), Math.round(q.med * 10) / 10, Number.isFinite(q.rsrq) ? Math.round(q.rsrq * 10) / 10 : "", a.cells.slice(0, 6).map((c) => c[0]).join(" ")]))) },
    ],
    money: { terms: [{ id: "a", label: "Drive tests replaced" }, { id: "b", label: "Cost per drive test" }, { id: "c", label: "Users moved to good coverage" }, { id: "d", label: "Churn cost of weak coverage" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per year", note: "The weak area list gives the users. What a drive test or a lost customer costs is your own figure." },
    tech: ["When complaints come from inside houses that a drive test never enters", "To feed the new site list with areas that have users in them", "To pick the cells for tilt work where too many of them answer", "To compare the same squares before and after a change"],
  });
})();
