
/* RF-08 EMF Compliance */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  // reference levels, general public and occupational, whole body: ICNIRP 2020 guidelines, Table 5 and Table 6 (incident power density, W/m², f in MHz)
  const ICNIRP = { pub: (f) => (f < 400 ? 2 : f <= 2000 ? f / 200 : 10), occ: (f) => (f < 400 ? 10 : f <= 2000 ? f / 40 : 50) };
  const BANDF = { B1: 2140, B3: 1842.5, B7: 2655, B8: 942.5, B20: 806, B28: 780.5, n1: 2140, n3: 1842.5, n28: 780.5, n41: 2593, n77: 3750, n78: 3550 };

  /* ---------- sample: six sites, three sectors, LTE and NR carriers, a power change on site 104; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(808), sites = TK.geo.sampleSites(-1.95, 30.06, 6, 51).map((s, i) => Object.assign(s, { id: String(101 + i) }));
    const hp = Array.from({ length: 360 }, (_, a) => { const x = a > 180 ? 360 - a : a; return Math.round(Math.min(12 * (x / 65) ** 2, 25) * 100) / 100; });
    const vp = (vbw, et) => Array.from({ length: 360 }, (_, a) => { const x = a > 180 ? a - 360 : a; return Math.round(Math.min(12 * ((x - et) / vbw) ** 2, 20) * 100) / 100; });   // electrical tilt built into the pattern, as in vendor files
    const msi = (name, g, vbw, et) => [`NAME ${name}`, "MAKE Illustrative antenna", `GAIN ${g} dBi`, "H_WIDTH 65", `V_WIDTH ${vbw}`, `ELECTRICAL_TILT ${et}`, "HORIZONTAL 360"].concat(hp.map((x, a) => `${a} ${x.toFixed(2)}`)).concat(["VERTICAL 360"]).concat(vp(vbw, et).map((x, a) => `${a} ${x.toFixed(2)}`)).join("\n");
    const pw = ["site,sector,technology,band,frequency_mhz,max_power_per_port_w,tx_ports,power_factor,power_factor_source,last_change"];
    const an = ["site,sector,antenna,gain_dbi,height_m,azimuth,mech_tilt,elec_tilt,cable_loss_db"];
    const ac = ["site,area,bearing_deg,distance_m,height_m,note"];
    sites.forEach((s, i) => {
      [0, 120, 240].forEach((a0, k) => {
        const sec = `${s.id}-${k + 1}`, az = (a0 + 20 + Math.round((rnd() - 0.5) * 20) + 360) % 360, h = s.h;
        pw.push(`${s.id},${sec},LTE,B20,806,20,2,1,,2025-11-04`);
        const up = s.id === "104" && k === 2; pw.push(`${s.id},${sec},LTE,B3,1842.5,${up ? 80 : 40},2,1,,${up ? "2026-09-14" : "2025-11-04"}`);
        if (i % 2 === 1) pw.push(`${s.id},${sec},NR,n78,3550,25,8,0.25,IEC 62232 actual maximum approach with monitoring (illustrative),2026-03-02`);
        an.push(`${s.id},${sec},XDB-6517,${k === 9 ? 0 : 17.5},${h},${az},2,4,${i % 2 ? 0.8 : 1.6}`);
        if (i % 2 === 1) an.push(`${s.id},${sec},AAU-6478,24.5,${h - 1},${az},0,6,0`);
        if (s.id === "104" && k === 2) ac.push(`${s.id},Rooftop terrace (block C),${(az + 6) % 360},8,${h - 0.8},opened to residents in 2026`);
      });
      ac.push(`${s.id},Street in front,${(i * 40) % 360},15,0,pavement`, `${s.id},Neighbouring balcony,${(i * 40 + 130) % 360},18,${Math.max(3, s.h - 12)},third floor`);
    });
    const lim = ["from_mhz,to_mhz,limit_w_per_m2,source", "30,400,2,National regulation (illustrative): ICNIRP 2020 general public", "400,2000,f/200,National regulation (illustrative): ICNIRP 2020 general public", "2000,300000,10,National regulation (illustrative): ICNIRP 2020 general public"].join("\n");
    return { pw: [{ name: "cm_transmit_power_per_carrier.csv", data: pw.join("\n") }], ant: [{ name: "planning_antennas.csv", data: an.join("\n") }, { name: "XDB-6517.msi", data: msi("XDB-6517", 17.5, 7, 4) }, { name: "AAU-6478.msi", data: msi("AAU-6478", 24.5, 10, 6) }], lim: [{ name: "national_exposure_limits.csv", data: lim }], layout: [{ name: "public_access_points.csv", data: ac.join("\n") }] };
  }

  /* ---------- readers ---------- */
  function readMsi(text, name) { const o = { name: "", gain: NaN, h: Array(360).fill(0), v: Array(360).fill(0) }; let mode = ""; for (const l of text.split(/\r?\n/)) { const t = l.trim(); let m; if ((m = /^NAME\s+(.+)/i.exec(t))) o.name = m[1].trim(); else if ((m = /^GAIN\s+(-?[\d.]+)\s*(dBd|dBi)?/i.exec(t))) o.gain = Number(m[1]) + (/dbd/i.test(m[2] || "") ? 2.15 : 0); else if (/^HORIZONTAL\b/i.test(t)) mode = "h"; else if (/^VERTICAL\b/i.test(t)) mode = "v"; else if (mode && (m = /^(-?[\d.]+)\s+(-?[\d.]+)/.exec(t))) o[mode][((Math.round(Number(m[1])) % 360) + 360) % 360] = Number(m[2]); } if (!o.name) o.name = name.replace(/\.[^.]+$/, ""); return Number.isFinite(o.gain) ? o : null; }
  const evalLimit = (txt, f) => { const s = String(txt).trim().toLowerCase().replace(/\s/g, ""); let m; if ((m = /^f\/(\d+(?:\.\d+)?)$/.exec(s))) return f / Number(m[1]); if ((m = /^(\d+(?:\.\d+)?)\*?f$/.exec(s))) return Number(m[1]) * f; const v = Number(s); return Number.isFinite(v) ? v : NaN; };

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts; const basis = o.basis || "file", rf = o.refl > 0 ? o.refl : NaN, day = Date.parse(String(o.day || "") + "T00:00:00Z");
    if (!Number.isFinite(rf)) ctx.fail("The reflection factor is empty.", [{ what: "Reflection factor", how: "1 for none, or the factor your assessment method names." }]);
    if (!Number.isFinite(day)) ctx.fail("The date of the check is needed: it decides which power changes are recent and when to check again.", [{ what: "Date of the check", how: "Year, month and day, for example 2026-10-12." }]);
    if (!(F.pw || []).length || !(F.ant || []).length) ctx.fail("Transmit power per carrier and the antenna data are both needed: no power or gain is assumed.", [{ what: "Transmit power per carrier", how: "OSS bulk CM export (ENM, U2020/MAE, NetAct, UME): site, sector, frequency or band, maximum power per port, number of transmit ports." }, { what: "Antenna data and patterns", how: "Planning tool: site, sector, antenna model, gain, height, azimuth, tilts, cable loss; plus the antenna pattern files (MSI)." }]);
    ctx.step(0, "run");
    // limits
    const lims = []; for (const f of F.lim || []) { const tb = await f.table(); const a = tb.idx([/^(from|from[ _]?mhz|f[ _]?min|start)/i, /from/i]), b = tb.idx([/^(to|to[ _]?mhz|f[ _]?max|end)/i]), l = tb.idx([/limit|level|w[ _]?\/?[ _]?m/i]), s = tb.idx([/source|basis|reference/i]); if (a < 0 || b < 0 || l < 0) { ctx.log(`${f.name}: needs from, to and limit columns`, "e"); continue; } tb.rows.forEach((r) => lims.push({ a: TK.num(r[a]), b: TK.num(r[b]), txt: String(r[l]), src: s >= 0 ? String(r[s]) : f.name })); }
    const limitOf = (f) => { if (basis === "pub") return { v: ICNIRP.pub(f), src: "ICNIRP 2020, general public reference level" }; if (basis === "occ") return { v: ICNIRP.occ(f), src: "ICNIRP 2020, occupational reference level" }; const L = lims.find((x) => f >= x.a && f < x.b) || lims.find((x) => f >= x.a && f <= x.b); return L ? { v: evalLimit(L.txt, f), src: L.src } : { v: NaN, src: "" }; };
    if (basis === "file" && !lims.length) ctx.fail("Your national exposure limits are needed: no limit is assumed.", [{ what: "National exposure limits", how: "Your regulator's rules as a table: frequency from, frequency to (MHz), limit in W/m² (a number or f/200), source. Or choose a published basis in the setting." }]);
    // carriers
    const car = []; for (const f of F.pw) { const tb = await f.table(); const si = tb.idx([/^(site|site[ _]?(id|name))$/i]), ci = tb.idx([/^(sector|cell|sector[ _]?id|antenna[ _]?position)$/i, /sector|cell/i]), ti = tb.idx([/^(tech|technology|rat)$/i]), bi = tb.idx([/^(band)$/i]), fi = tb.idx([/^(frequency[ _]?mhz|freq(uency)?|mhz|dl[ _]?freq)/i, /freq|mhz/i]), pi = tb.idx([/power[ _]?per[ _]?port|max[ _]?power|power/i]), ni = tb.idx([/^(tx[ _]?ports|ports|tx|antenna[ _]?ports|branches)$/i, /port/i]), ki = tb.idx([/factor|reduction/i]), ks = tb.idx([/factor[ _]?source|method/i]), di = tb.idx([/change|modified|updated/i]); const hp = pi >= 0 ? tb.headers[pi] : "", dbm = /dbm/i.test(hp), watts = !dbm && /(_|\b)w(_|\b)|watt/i.test(hp), totalP = /total/i.test(hp), xi = tb.idx([/^antenna([ _]?(model|type|name))?$/i]); tb.rows.forEach((r) => { const band = bi >= 0 ? String(r[bi]).trim() : ""; let fr = fi >= 0 ? TK.num(r[fi]) : NaN; if (!Number.isFinite(fr) && BANDF[band]) fr = BANDF[band]; let p = TK.num(r[pi]); if (dbm) p = Math.pow(10, p / 10) / 1000; const noUnit = !dbm && !watts && Number.isFinite(p); if (noUnit) p = NaN;   /* 43 could be watts or dBm: never guessed */  car.push({ site: String(r[si] || "").trim(), sector: String(r[ci] || "").trim(), tech: ti >= 0 ? String(r[ti]).trim() : "", band, f: fr, pW: p, ports: ni >= 0 && TK.num(r[ni]) > 0 ? TK.num(r[ni]) : totalP ? 1 : NaN, noUnit, ant: xi >= 0 ? String(r[xi] || "").trim() : "", k: ki >= 0 && Number.isFinite(TK.num(r[ki])) && TK.num(r[ki]) > 0 ? TK.num(r[ki]) : 1, kSrc: ks >= 0 ? String(r[ks] || "") : "", changed: di >= 0 ? TK.parseTime(r[di]) : NaN }); }); }
    // antennas and patterns
    const pats = new Map(), ants = [];
    for (const f of F.ant) { if (/\.(msi|pln|pat)$/i.test(f.name) || /^NAME\s/m.test(f.text().slice(0, 300))) { const p = readMsi(f.text(), f.name); if (p) pats.set(p.name.toUpperCase(), p); continue; } const tb = await f.table(); const si = tb.idx([/^(site|site[ _]?(id|name))$/i]), ci = tb.idx([/^(sector|cell|sector[ _]?id)$/i, /sector|cell/i]), ai = tb.idx([/^(antenna|antenna[ _]?(model|type|name))$/i, /antenna/i]), gi = tb.idx([/gain/i]), hi = tb.idx([/height/i]), zi = tb.idx([/azim/i]), mi = tb.idx([/mech/i]), ei = tb.idx([/elec/i]), li = tb.idx([/loss/i]); tb.rows.forEach((r) => ants.push({ site: String(r[si] || "").trim(), sector: String(r[ci] || "").trim(), ant: ai >= 0 ? String(r[ai]).trim() : "", g: TK.num(r[gi]), h: TK.num(r[hi]), az: TK.num(r[zi]), mt: mi >= 0 ? TK.num(r[mi]) || 0 : 0, et: ei >= 0 ? TK.num(r[ei]) || 0 : 0, loss: li >= 0 ? TK.num(r[li]) || 0 : 0 })); }
    const access = []; const attach = [];
    for (const f of F.layout || []) { if (f.kind === "pdf" || /\.(png|jpe?g|pdf)$/i.test(f.name)) { attach.push(f); continue; } const tb = await f.table(); const si = tb.idx([/^(site|site[ _]?(id|name))$/i]), ni = tb.idx([/^(area|name|place|location)$/i]), bi = tb.idx([/bearing|azim|direction/i]), di = tb.idx([/distance/i]), hi = tb.idx([/height/i]), oi = tb.idx([/note|comment/i]); tb.rows.forEach((r) => access.push({ site: String(r[si] || "").trim(), area: ni >= 0 ? String(r[ni]) : "access point", b: TK.num(r[bi]), d: TK.num(r[di]), h: TK.num(r[hi]), note: oi >= 0 ? String(r[oi] || "") : "" })); }
    ctx.step(0, "ok", `${car.length} carrier${nS(car.length)} on ${TK.uniq(car.map((c) => c.site)).length} site${nS(TK.uniq(car.map((c) => c.site)).length)}; ${ants.length} antenna row${nS(ants.length)}, ${pats.size} pattern file${nS(pats.size)}; ${access.length} public access point${nS(access.length)}${attach.length ? `, ${attach.length} layout drawing${nS(attach.length)} attached to the pack` : ""}; limits: ${basis === "file" ? `${lims.length} band${nS(lims.length)} from your file` : basis === "pub" ? "ICNIRP 2020 general public" : "ICNIRP 2020 occupational"}`);

    // step 1: carriers summed per antenna (sector and antenna model)
    ctx.step(1, "run");
    const stops = [], sectors = [];
    for (const [key, cs] of TK.groupBy(car, (c) => c.site + "|" + c.sector)) {
      const [site, sector] = key.split("|"); const as = ants.filter((a) => a.site === site && a.sector === sector);
      if (!as.length) { stops.push({ site, sector, what: "antenna data for this sector", how: "Add gain, height, azimuth and tilts for the sector from the planning tool" }); continue; }
      for (const c of cs) {
        const a = as.length === 1 ? as[0] : (c.ant ? as.find((x) => x.ant.toUpperCase() === c.ant.toUpperCase()) : as.find((x) => (/nr|5g/i.test(c.tech) ? /aau|aas|active/i.test(x.ant) : !/aau|aas|active/i.test(x.ant))));
        if (!a) { stops.push({ site, sector, what: `which antenna carries ${c.band || c.tech || c.f + " MHz"}`, how: "Add an antenna column to the power file with the same names as in the antenna data" }); continue; }
        const miss = [!Number.isFinite(c.f) && "frequency", !Number.isFinite(c.pW) && (c.noUnit ? "unit of the transmit power (name the column max_power_per_port_w or max_power_per_port_dbm)" : "transmit power"), !Number.isFinite(c.ports) && "number of transmit ports", !Number.isFinite(a.g) && "antenna gain", !Number.isFinite(a.h) && "antenna height", !Number.isFinite(a.az) && "azimuth", !Number.isFinite(limitOf(c.f).v) && `limit at ${c.f} MHz`].filter(Boolean);
        if (miss.length) { stops.push({ site, sector, what: miss.join(", "), how: "Complete these inputs; the site is not assessed on a guess" }); continue; }
        let s = sectors.find((x) => x.site === site && x.sector === sector && x.ant === a); if (!s) sectors.push((s = { site, sector, ant: a, pat: pats.get(String(a.ant).toUpperCase()) || null, car: [] }));
        const eirp = c.pW * c.ports * c.k * Math.pow(10, (a.g - a.loss) / 10); const L = limitOf(c.f);
        s.car.push(Object.assign({}, c, { eirp, lim: L.v, limSrc: L.src, q: eirp / (4 * Math.PI * L.v) }));
      }
    }
    let stopSites = TK.uniq(stops.map((x) => x.site));
    ctx.step(1, stops.length ? "warn" : "ok", `${sectors.length} antenna${nS(sectors.length)} with ${TK.sum(sectors.map((s) => s.car.length))} carrier${nS(TK.sum(sectors.map((s) => s.car.length)))}${stopSites.length ? `; ${stopSites.length} site${nS(stopSites.length)} stopped for missing inputs: ${stopSites.join(", ")}` : ""}`);
    // step 2: pattern applied
    ctx.step(2, "run");
    const attn = (s, phi, th) => { const p = s.pat; const tilt = (s.ant.mt || 0) + (p ? 0 : s.ant.et || 0); if (!p) return 0; const ah = p.h[((Math.round(phi) % 360) + 360) % 360], av = p.v[((Math.round(th - (s.ant.mt || 0)) % 360) + 360) % 360]; return -Math.min(ah + av, 30); };
    const noPat = sectors.filter((s) => !s.pat);
    ctx.step(2, noPat.length ? "warn" : "ok", noPat.length ? `${noPat.length} antenna${nS(noPat.length)} without a pattern file: full gain in every direction, conservative` : "every antenna with its pattern file; mechanical tilt applied to the vertical pattern");
    // step 3: compliance distance: spherical far-field estimate, carriers summed as exposure ratios (IEC 62232, ITU-T K.52)
    ctx.step(3, "run");
    sectors.forEach((s) => { const Q = TK.sum(s.car.map((c) => c.q)) * rf; s.rb = Math.sqrt(Q); s.Q = Q; s.byBand = s.car.map((c) => ({ band: c.band || `${c.f} MHz`, r: Math.sqrt(c.q * rf), share: c.q / (Q / rf) })); });
    const bySite = TK.groupBy(sectors, (s) => s.site);
    ctx.step(3, "ok", `boresight compliance distance per antenna: ${TK.fmt(Math.min(...sectors.map((s) => s.rb)), 1)} to ${TK.fmt(Math.max(...sectors.map((s) => s.rb)), 1)} m${rf !== 1 ? `, with a ${rf} reflection factor on power density` : ""}`);
    // step 4: public access compared: every antenna of the site contributes at each point
    ctx.step(4, "run");
    const pts = [];
    for (const p of access) {
      const ss = bySite.get(p.site) || []; const lack = [!Number.isFinite(p.d) && "distance", !Number.isFinite(p.h) && "height"].filter(Boolean);
      if (!ss.length || lack.length) { if (lack.length || !stopSites.includes(p.site)) stops.push({ site: p.site, sector: p.area, what: lack.length ? `${lack.join(" and ")} of this access point` : "transmit power and antenna data for this site", how: "Complete the row; the point is not judged on a guess" }); continue; }
      let ratio = 0; const parts = [];
      for (const s of ss) { const dz = s.ant.h - p.h; const hor = Math.max(0.1, p.d); const r = Math.sqrt(hor * hor + dz * dz); const phi = Number.isFinite(p.b) ? ((p.b - s.ant.az) % 360 + 360) % 360 : 0; const th = (Math.atan2(dz, hor) * 180) / Math.PI; const g = Math.pow(10, attn(s, phi, th) / 10); const q = (TK.sum(s.car.map((c) => c.q)) * rf * g) / (r * r); ratio += q; parts.push({ s, q }); }
      const top = parts.sort((a, b) => b.q - a.q)[0];
      pts.push(Object.assign({}, p, { ratio, top: top ? top.s : null, ok: ratio <= 1 }));
    }
    const failP = pts.filter((p) => !p.ok);
    ctx.step(4, failP.length ? "bad" : "ok", `${pts.length} public access point${nS(pts.length)} checked; ${failP.length ? `${failP.length} above the limit: ${failP.map((p) => `site ${p.site} ${p.area} at ${TK.fmt(100 * p.ratio, 0)} % of the limit`).join("; ")}` : "every point below the limit"}`);
    // step 5: site status and recheck
    stopSites = TK.uniq(stops.map((x) => x.site)); const now = day, recent = 120 * 86400000;
    const sitesR = Array.from(bySite.entries()).map(([site, ss]) => { const ps = pts.filter((p) => p.site === site); const worst = ps.length ? Math.max(...ps.map((p) => p.ratio)) : NaN; const ch = ss.flatMap((s) => s.car).filter((c) => Number.isFinite(c.changed) && c.changed <= now && now - c.changed < recent); const stopped = stopSites.includes(site); return { site, ss, ps, worst, ok: ps.length > 0 && ps.every((p) => p.ok), open: !ps.length && !stopped, changed: ch, stopped }; }).concat(stopSites.filter((s) => !bySite.has(s)).map((site) => ({ site, ss: [], ps: [], worst: NaN, ok: false, open: false, changed: [], stopped: true }))).sort((a, b) => (a.ok ? 1 : 0) - (b.ok ? 1 : 0) || (b.worst || 0) - (a.worst || 0));
    ctx.step(5, sitesR.some((s) => !s.ok) ? "warn" : "ok", `${sitesR.filter((s) => s.ok && !s.stopped).length} site${nS(sitesR.filter((s) => s.ok && !s.stopped).length)} compliant at every access point; ${sitesR.filter((s) => !s.ok && !s.stopped && !s.open).length} to fix before filing${sitesR.some((s) => s.open) ? `; ${sitesR.filter((s) => s.open).length} without any access point to check` : ""}${stopSites.length ? `; ${stopSites.length} stopped for inputs` : ""}`);
    return { sectors, sitesR, pts, stops, basis, rf, day, lims, attach, carN: car.length, inputs: { pw: F.pw.map((f) => f.name), ant: F.ant.map((f) => f.name), lim: (F.lim || []).map((f) => f.name), layout: (F.layout || []).map((f) => f.name) } };
  }

  const dayOf = (t) => new Date(t + TK.time.defaultOffset * 60000).toISOString().slice(0, 10);   // the date as written in the file, not the UTC one
  /* ---------- visuals ---------- */
  function boardSvg(res) { const hot = (x) => res.pts.some((p) => !p.ok && p.top === x); const items = res.sectors.slice().sort((a, b) => (hot(b) ? 1 : 0) - (hot(a) ? 1 : 0) || b.rb - a.rb).slice(0, 14).map((s) => { const bad = res.pts.some((p) => !p.ok && p.top === s); return { label: `${s.sector} · ${s.ant.ant}`, sub: s.byBand.map((x) => `${x.band} ${TK.fmt(100 * x.share, 0)} %`).join(" · "), value: s.rb, text: `${TK.fmt(s.rb, 1)} m`, color: bad ? "var(--red)" : "var(--teal)", tag: bad ? "REACHES PUBLIC" : "", tagColor: "var(--red)" }; }); return TK.viz.bars(items, { lw: 250, vw: 70, tagw: 130, rh: 40 }); }
  // top view: each antenna's main-beam footprint (horizontal pattern at the peak of the vertical one), the widest the boundary gets at any height
  function topSvg(res, site) {
    const ss = res.sectors.filter((s) => s.site === site), ps = res.pts.filter((p) => p.site === site); const w = 760, h = 470, cx = 290, cy = 240;
    const maxR = Math.max(...ss.map((s) => s.rb), ...ps.map((p) => p.d), 10) * 1.12, k = 205 / maxR; let s = "";
    [5, 10, 15, 20, 30, 40, 60].filter((r) => r <= maxR).forEach((r) => (s += `<circle cx="${cx}" cy="${cy}" r="${r * k}" fill="none" stroke="var(--line)" stroke-dasharray="3 4"/><text x="${cx + 4}" y="${cy - r * k - 3}" class="vs">${r} m</text>`));
    const hot = (x) => res.pts.some((p) => !p.ok && p.top === x);
    ss.forEach((x) => { const path = []; for (let a = 0; a < 360; a += 3) { const g = x.pat ? Math.pow(10, -Math.min(x.pat.h[a], 30) / 10) : 1; const r = x.rb * Math.sqrt(g) * k; const br = ((x.ant.az + a) * Math.PI) / 180; path.push(`${(cx + r * Math.sin(br)).toFixed(1)},${(cy - r * Math.cos(br)).toFixed(1)}`); } s += `<polygon points="${path.join(" ")}" fill="${hot(x) ? "var(--red)" : "var(--teal)"}" opacity="${hot(x) ? 0.28 : 0.16}" stroke="${hot(x) ? "var(--red)" : "var(--teal)"}" stroke-width="1.6"/>`; });
    for (const [sec, xs] of TK.groupBy(ss, (x) => x.sector)) { const far = xs.slice().sort((a, b) => b.rb - a.rb)[0], br = (far.ant.az * Math.PI) / 180, r = far.rb * k + 18, tx = cx + r * Math.sin(br), ty = cy - r * Math.cos(br); const bad = xs.some(hot); s += `<text x="${tx.toFixed(1)}" y="${(ty + 4).toFixed(1)}" text-anchor="${Math.sin(br) > 0.3 ? "start" : Math.sin(br) < -0.3 ? "end" : "middle"}" class="vl" fill="${bad ? "var(--red)" : "var(--ink)"}">${TK.esc(sec)} · ${xs.map((x) => `${TK.fmt(x.rb, 1)} m`).join(" / ")}</text>`; }
    ps.forEach((p) => { const br = ((Number.isFinite(p.b) ? p.b : 0) * Math.PI) / 180, x = cx + Math.min(p.d, maxR) * k * Math.sin(br), y = cy - Math.min(p.d, maxR) * k * Math.cos(br); s += `<rect x="${x - 6}" y="${y - 6}" width="12" height="12" rx="2" fill="${p.ok ? "var(--navy)" : "var(--red)"}" stroke="var(--surface)" stroke-width="1.5"/>`; });
    s += `<circle cx="${cx}" cy="${cy}" r="5" fill="var(--ink)"/><text x="${cx}" y="16" text-anchor="middle" class="vs">Seen from above, north up: the boundary along each main beam, in metres</text>`;
    let ly = 60; ps.forEach((p) => { s += `<rect x="530" y="${ly - 10}" width="12" height="12" rx="2" fill="${p.ok ? "var(--navy)" : "var(--red)"}"/><text x="550" y="${ly}" class="vl">${TK.esc(TK.viz.fit(p.area, 13, true, 205))}</text><text x="550" y="${ly + 17}" class="vs">${TK.fmt(p.d, 0)} m out, ${TK.fmt(p.h, 1)} m up · ${TK.fmt(100 * p.ratio, p.ratio < 0.1 ? 1 : 0)} %</text>`; ly += 46; });
    if (ps.length) s += `<text x="530" y="${ly + 6}" class="vs">In percent: share of the limit there,</text><text x="530" y="${ly + 22}" class="vs">all antennas of the site summed</text>`;
    return TK.viz.svg(w, h, s);
  }
  function ratioSvg(res) { return TK.viz.bars(res.pts.slice().sort((a, b) => b.ratio - a.ratio).slice(0, 8).map((p) => ({ label: `Site ${p.site} · ${p.area}`, sub: `${TK.fmt(p.d, 0)} m away, ${TK.fmt(p.h, 1)} m high`, value: 100 * p.ratio, text: `${TK.fmt(100 * p.ratio, p.ratio < 0.1 ? 1 : 0)} %`, color: p.ok ? "var(--teal)" : "var(--red)" })), { lw: 280, vw: 70, max: Math.max(100, ...res.pts.map((p) => 100 * p.ratio)) }); }

  function render(res, el) {
    const bad = res.sitesR.filter((s) => !s.ok && !s.stopped && !s.open), s0 = bad[0] || res.sitesR[0];
    el.append(TK.ui.tiles([
      { k: "Sites assessed", v: String(res.sitesR.filter((s) => !s.stopped).length), d: `${res.sectors.length} antennas, ${res.carN} carriers`, state: "info" },
      { k: "To fix before filing", v: String(bad.length), d: bad.length ? bad.map((s) => `site ${s.site}`).join(", ") : "every access point below the limit", state: bad.length ? "bad" : "good" },
      { k: "Largest distance", v: `${TK.fmt(Math.max(...res.sectors.map((s) => s.rb)), 1)} m`, d: "boresight, all carriers summed", state: "info" },
      { k: "Stopped for inputs", v: String(TK.uniq(res.stops.map((x) => x.site)).length), d: res.stops.length ? "requests listed" : "no input missing", state: res.stops.length ? "warn" : "good" },
    ]));
    if (res.stops.length) el.appendChild(TK.ui.findings(res.stops.slice(0, 6).map((x) => ({ t: `Site ${x.site}, ${x.sector}: missing ${x.what}.`, x: x.how, tone: "amber" }))));
    const ts = topSvg(res, s0.site); el.appendChild(TK.ui.card(`Site ${s0.site} · compliance boundary and public access`, ts, { svg: ts, png: `EMF_Site_${s0.site}`, src: "boundary along each main beam, every carrier summed; points use the full 3D pattern", note: bad.length ? `${s0.ps.filter((p) => !p.ok).map((p) => `${p.area}: ${TK.fmt(100 * p.ratio, 0)} % of the limit, mostly from ${p.top.sector}`).join("; ")}${s0.changed.length ? `. Power changed on ${TK.uniq(s0.changed.map((c) => c.sector)).join(", ")} on ${dayOf(s0.changed[0].changed)}: recheck after every change.` : ""}` : "" }));
    const bs = boardSvg(res); el.appendChild(TK.ui.card("Compliance distance per antenna", bs, { svg: bs, png: "EMF_Distances", src: `boresight · ${res.basis === "file" ? "your national limits" : res.basis === "pub" ? "ICNIRP 2020 general public" : "ICNIRP 2020 occupational"}`, note: res.sectors.length > 14 ? `14 of ${res.sectors.length} antennas, those that reach the public first. Every antenna is in the portfolio workbook.` : "" }));
    if (res.pts.length) { const rs = ratioSvg(res); el.appendChild(TK.ui.card("Public access points, share of the limit", rs, { svg: rs, png: "EMF_Access_Points", src: "every antenna of the site summed at each point" })); }
    el.appendChild(TK.ui.card("Every site", TK.ui.table(["Site", "Antennas", "Largest distance", "Access points", "Worst point", "Status", "Recent power change"], res.sitesR.map((s) => [s.site, s.ss.length, s.ss.length ? `${TK.fmt(Math.max(...s.ss.map((x) => x.rb)), 1)} m` : "–", s.ps.length, Number.isFinite(s.worst) ? `${TK.fmt(100 * s.worst, s.worst < 0.1 ? 1 : 0)} %` : "–", s.stopped ? TK.ui.pill("stopped: inputs", "amber") : s.open ? TK.ui.pill("no access point given", "amber") : s.ok ? TK.ui.pill("compliant", "green") : TK.ui.pill("fix before filing", "red"), s.changed.length ? TK.uniq(s.changed.map((c) => `${c.sector} ${c.band}`)).join(", ") : "–"]))));
  }

  /* ---------- deliverables ---------- */
  const recheck = (s, res) => { const d = new Date(res.day); d.setUTCMonth(d.getUTCMonth() + (s.ok ? 12 : 1)); return d.toISOString().slice(0, 10); };
  async function siteDoc(res, s) {
    const blocks = [{ h: `Site ${s.site}` }, { callout: { tone: s.stopped || s.open ? "amber" : s.ok ? "green" : "red", text: s.stopped ? "Not assessed in full: inputs missing (listed below)." : s.open ? "Distances worked out, but no public access point was given to compare them with." : s.ok ? "Compliant at every public access point." : `Not compliant at ${s.ps.filter((p) => !p.ok).length} public access point${nS(s.ps.filter((p) => !p.ok).length)}: fix before filing.` } }];
    if (s.ss.length) {
      blocks.push({ svg: topSvg(res, s.site), caption: "Compliance boundary at antenna height and public access points" });
      blocks.push({ table: { headers: ["Antenna", "Carrier", "Frequency (MHz)", "Power (W × ports)", "Factor", "EIRP (W)", "Limit (W/m²)", "Distance alone (m)"], rows: s.ss.flatMap((x) => x.car.map((c) => [`${x.sector} · ${x.ant.ant}`, c.band || c.tech, TK.fmt(c.f, 1), `${TK.fmt(c.pW, 0)} × ${c.ports}`, c.k !== 1 ? `${c.k}` : "1", TK.fmt(c.eirp, 0), TK.fmt(c.lim, 2), TK.fmt(Math.sqrt(c.q * res.rf), 1)])) } });
      blocks.push({ table: { headers: ["Antenna", "Height (m)", "Azimuth (°)", "Gain (dBi)", "Loss (dB)", "Boresight distance, all carriers (m)"], rows: s.ss.map((x) => [`${x.sector} · ${x.ant.ant}`, TK.fmt(x.ant.h, 1), TK.fmt(x.ant.az, 0), TK.fmt(x.ant.g, 1), TK.fmt(x.ant.loss, 1), TK.fmt(x.rb, 1)]) } });
      if (s.ps.length) blocks.push({ table: { headers: ["Public access point", "Bearing (°)", "Distance (m)", "Height (m)", "Share of the limit", "Status"], rows: s.ps.map((p) => [p.area, TK.fmt(p.b, 0), TK.fmt(p.d, 0), TK.fmt(p.h, 1), `${TK.fmt(100 * p.ratio, p.ratio < 0.1 ? 1 : 0)} %`, p.ok ? "below the limit" : "ABOVE THE LIMIT"]) } });
    }
    const st = res.stops.filter((x) => x.site === s.site); if (st.length) blocks.push({ h: "Inputs missing", level: 2 }, { bullets: st.map((x) => `${x.sector}: ${x.what}. ${x.how}.`) });
    blocks.push({ h: "Method and assumptions", level: 2 }, { bullets: ["Spherical far-field estimate of power density, S = EIRP × relative gain ÷ (4 pi r²), as in IEC 62232 and ITU-T K.52; carriers are summed as shares of their own limits.", `Limits: ${res.basis === "file" ? `your national limits (${TK.uniq(res.lims.map((l) => l.src)).join("; ")})` : res.basis === "pub" ? "ICNIRP 2020 general public reference levels" : "ICNIRP 2020 occupational reference levels"}.`, `Power: maximum configured power per port × transmit ports${res.sectors.some((x) => x.car.some((c) => c.k !== 1)) ? "; a reduction factor is applied only where your file gives one, with its source" : ""}.`, `Reflection factor on power density: ${res.rf}.`, "Near-field effects within a few wavelengths of the antenna are not modelled: points that close need a measurement or a full-wave method.", `Recheck: ${recheck(s, res)} or after any change of power, antenna, tilt or carrier.`] });
    return blocks;
  }
  async function reportPdf(res, sites) { const blocks = []; for (const [i, s] of sites.entries()) { if (i) blocks.push({ pagebreak: true }); blocks.push(...(await siteDoc(res, s))); } return TK.makeDoc({ title: sites.length === 1 ? `EMF compliance · site ${sites[0].site}` : "EMF compliance · site reports", subtitle: `${sites.length} site${nS(sites.length)} · ${res.basis === "file" ? "national limits" : "ICNIRP 2020"}`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf"); }
  const portfolio = (res) => TK.xlsx.write([{ name: "Sites", headers: ["Site", "Status", "Antennas", "Largest boresight distance (m)", "Access points", "Worst point (% of limit)", "Recent power change", "Recheck by"], rows: res.sitesR.map((s) => [s.site, s.stopped ? "stopped: inputs missing" : s.open ? "no access point given" : s.ok ? "compliant" : "fix before filing", s.ss.length, s.ss.length ? Math.round(Math.max(...s.ss.map((x) => x.rb)) * 10) / 10 : "", s.ps.length, Number.isFinite(s.worst) ? Math.round(1000 * s.worst) / 10 : "", s.changed.length ? TK.uniq(s.changed.map((c) => `${c.sector} ${c.band} ${dayOf(c.changed)}`)).join("; ") : "", recheck(s, res)]) }, { name: "Antennas", headers: ["Site", "Sector", "Antenna", "Height (m)", "Azimuth", "Gain (dBi)", "Carriers", "Boresight distance (m)"], rows: res.sectors.map((x) => [x.site, x.sector, x.ant.ant, x.ant.h, x.ant.az, x.ant.g, x.car.map((c) => c.band || c.f).join(" + "), Math.round(x.rb * 10) / 10]) }, { name: "Access points", headers: ["Site", "Area", "Bearing", "Distance (m)", "Height (m)", "Share of limit (%)", "Status"], rows: res.pts.map((p) => [p.site, p.area, p.b, p.d, p.h, Math.round(1000 * p.ratio) / 10, p.ok ? "below" : "ABOVE"]) }, { name: "Inputs missing", headers: ["Site", "Sector", "Missing", "Request"], rows: res.stops.map((x) => [x.site, x.sector, x.what, x.how]) }], { title: "EMF portfolio" });

  TK.tool({
    code: "RF-08", name: "EMF Compliance", cat: "RF Planning & Coverage",
    value: "Works out how far from each antenna the exposure limit is met, all carriers added together, and checks every terrace, balcony and street against it.",
    who: "For the teams that file site exposure reports with the regulator.",
    intro: "Load the transmit power per carrier, the antenna data with pattern files, your national limits and the public places near each site. A site with a missing input is stopped and the missing item is named.",
    inputs: [
      { id: "pw", name: "Transmit power per carrier", get: "bulk configuration export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "CSV or Excel, one row per carrier: site, sector, technology, band or frequency, power per port in W or dBm (named in the header), transmit ports, last change. A power factor is used only if you give one", accept: ".csv,.xlsx,.txt" },
      { id: "ant", name: "Antenna data and patterns", get: "planning tool and the pattern files of the antenna maker", fmt: "CSV or Excel: site, sector, antenna, gain, height, azimuth, mechanical tilt, cable loss, plus the MSI files", accept: ".csv,.xlsx,.txt,.msi,.pln" },
      { id: "lim", name: "National exposure limits", get: "the rules of your regulator", fmt: "CSV or Excel: frequency from and to in MHz, limit in W/m² (a number or a formula such as f/200), source", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "layout", name: "Site layout", get: "site drawings or a survey", fmt: "CSV or Excel: site, area, bearing, distance, height above ground. Drawings are added to the filing pack", accept: ".csv,.xlsx,.txt,.pdf,.png,.jpg", optional: true },
      { id: "basis", name: "Limits used", get: "your regulator", fmt: "Your own file, or a published basis.", choice: [["file", "My national limits file"], ["pub", "ICNIRP 2020, general public"], ["occ", "ICNIRP 2020, occupational"]] },
      { id: "refl", name: "Reflection factor", get: "your assessment method", fmt: "Multiplies the power density. 1 means no reflection.", field: { type: "number", value: 1, step: 0.1, min: 1, sample: true } },
      { id: "day", name: "Date of the check", get: "today, or the date on the report", fmt: "Year-month-day. Changes in the 120 days before it are pointed out.", field: { type: "text", value: "2026-10-12", sample: true } },
    ],
    steps: ["Integrity check", "Carriers summed", "Pattern applied", "Distance computed", "Access compared", "Report written"],
    miss: "The site that lacks an input is not judged; the others are. An antenna without a pattern file counts with full gain in every direction.",
    limits: ["It is a calculation for the far field. Closer than a few wavelengths to an antenna, measure or use a full-wave method.", "Walls and other operators' antennas are not in the sum. On a shared roof, add their carriers to the file.", "It prepares the figures of a report. Whether a site may operate is decided by your regulator."],
    sources: [["ICNIRP 2020 guidelines, 100 kHz to 300 GHz", "https://www.icnirp.org/cms/upload/publications/ICNIRPrfgdl2020.pdf", "reference levels, when you choose them as the basis"], ["IEC 62232", "https://webstore.iec.ch/en/publication/64934", "how exposure near base stations is assessed"], ["ITU-T K.52", "https://www.itu.int/rec/T-REC-K.52", "far-field estimate and summing of carriers"]],
    sample, run, render,
    facts: (r) => ({ sites: r.sitesR.length, antennas: r.sectors.length, carriers: r.carN, to_fix: r.sitesR.filter((s) => !s.ok && !s.stopped && !s.open).map((s) => s.site).sort().join(" "), no_point: r.sitesR.filter((s) => s.open).map((s) => s.site).sort().join(" "), points: r.pts.length, points_above: r.pts.filter((p) => !p.ok).map((p) => `${p.site} ${p.area}`).sort().join("; "), highest_share_pct: r.pts.length ? 100 * Math.max(...r.pts.map((p) => p.ratio)) : 0, shares_sum_pct: 100 * TK.sum(r.pts.map((p) => p.ratio)), largest_distance_m: Math.max(...r.sectors.map((s) => s.rb)), smallest_distance_m: Math.min(...r.sectors.map((s) => s.rb)), recent_changes: TK.uniq(r.sitesR.flatMap((s) => s.changed.map((c) => c.sector))).sort().join(" ") }),
    verdict: (r) => {
      const hot = r.pts.filter((p) => !p.ok).sort((a, b) => b.ratio - a.ratio), n = r.sitesR.length, st = r.sitesR.filter((s) => s.stopped).length, op = r.sitesR.filter((s) => s.open).length, w = r.pts.slice().sort((a, b) => b.ratio - a.ratio)[0], pc = (x) => `${TK.fmt(100 * x, x < 0.1 ? 1 : 0)} %`;
      return `${hot.length ? `<b>${hot[0].area} at site ${hot[0].site} is at ${pc(hot[0].ratio)} of the limit</b>, mostly from antenna ${hot[0].top.sector}. ${hot.length > 1 ? `${hot.length - 1} more place${nS(hot.length - 1)} ${hot.length === 2 ? "is" : "are"} above it too. ` : ""}${r.pts.length > hot.length ? `The other ${r.pts.length - hot.length} checked place${nS(r.pts.length - hot.length)} stay${r.pts.length - hot.length === 1 ? "s" : ""} below` : "No other place was checked"}` : w ? `All ${r.pts.length} public places checked are below the limit; the closest to it is ${w.area} at site ${w.site} with ${pc(w.ratio)}` : "No public place was given, so only the distances are worked out"}. The limit is met ${TK.fmt(Math.max(...r.sectors.map((s) => s.rb)), 1)} m in front of the strongest antenna.${st ? ` ${st} of ${n} sites ${st === 1 ? "lacks" : "lack"} an input.` : ""}${op && r.pts.length ? ` ${op} site${nS(op)} ${op === 1 ? "has" : "have"} no place listed to check.` : ""}`;
    },
    deliver: [
      { name: "EMF_Site_Report", fmt: ["pdf"], desc: "For each site to fix: boundary drawing, carriers, distances, access points and method.", make: async (res) => { const bad = res.sitesR.filter((s) => !s.ok && !s.stopped && !s.open); const sites = bad.length ? bad : res.sitesR.slice(0, 1); return { filename: TK.fileName(sites.length === 1 ? `EMF_Report_Site${sites[0].site}` : "EMF_Reports_To_Fix", "pdf"), data: await reportPdf(res, sites) }; } },
      { name: "EMF_Portfolio", fmt: ["xlsx"], desc: "All sites with status, worst place, recent power changes and the date of the next check.", make: async (res) => portfolio(res) },
      { name: "Regulator_Filing_Pack", fmt: ["zip"], desc: "The reports of all sites, the portfolio, the list of inputs and your drawings in one ZIP.", make: async (res) => { const files = [{ name: "EMF_Site_Reports_All.pdf", data: await reportPdf(res, res.sitesR) }, { name: "EMF_Portfolio.xlsx", data: await portfolio(res) }, { name: "INPUTS.csv", data: TK.csv.stringify(["input", "files"], Object.entries(res.inputs).map(([k, v]) => [k, v.join("; ")])) }]; res.attach.forEach((f) => files.push({ name: `layout/${f.name}`, data: f.bytes })); return TK.zip.write(files); } },
    ],
    money: { terms: [{ id: "a", label: "Months of delay avoided" }, { id: "b", label: "Revenue per site-month" }, { id: "c", label: "Survey fees avoided" }], ops: ["×", "+"], expr: "a*b+c", result: "Value per rollout", note: "What a month of delay or a survey costs is your own figure; the date of the next check per site is in the portfolio." },
    tech: ["Before a new carrier or more power goes live on an existing roof", "When a tenant opens a terrace next to an antenna", "To prepare the yearly exposure file for the regulator", "To answer a neighbour with a figure for their own balcony"],
  });
})();
