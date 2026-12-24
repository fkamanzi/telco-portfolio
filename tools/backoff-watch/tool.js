/* DEC-03 Backoff Watch */
(function () {
  /* sample: one busy evening. Session rejects carry a timer 3 value, mobility rejects a timer 2 value */
  function sample() {
    const r = TK.rng(6303), L = [], T0 = Date.UTC(2026, 10, 27, 17), M = [["Phone model A", 0.02, 34], ["Phone model B", 0.05, 30], ["Tracker model C", 0.82, 16], ["Router model D", 0.3, 12], ["Meter model E", 0, 26]];
    const put = (t, d, m, ev, tm, hx, ca, ac) => L.push([t, [TK.fmtTime(t, { noZone: true, sec: true }) + "Z", d, m, ev, tm, hx, ca, ac].join(",")]); let k = 0;
    M.forEach(([m, bad, n]) => { for (let i = 0; i < n; i++) {
      const dev = "00101" + String(4400000000 + ++k * 7919), sm = r() < 0.6; let t = T0 + r() * 1500000;
      const meter = m === "Meter model E"; if (meter) t = T0 + 600000 + r() * 9000;                       // meters rejected together and given one value: they come back together
      for (let j = 0; j < (meter ? 1 : 1 + Math.floor(r() * 3)); j++) {
        const v = meter ? ["T3346", "2F", 900] : sm ? [["T3396", "BE", 1800], ["T3396", "AF", 900], ["T3396", "94", 600]][Math.floor(r() * 3)] : [["T3346", "2C", 720], ["T3346", "34", 1200]][Math.floor(r() * 2)];
        if (!meter && sm && r() < 0.04) { put(t, dev, m, "reject", "T3396", "E0", 26, ""); break; }
        put(t, dev, m, "reject", v[0], v[1], sm && !meter ? 26 : 22, "");
        const end = t + v[2] * 1000;
        if (r() < bad) { const c = 1 + Math.floor(r() * 5); for (let q = 0; q < c; q++) put(t + (0.05 + 0.85 * r()) * v[2] * 1000, dev, m, "request", "", "", "", ""); }
        if (r() < 0.05) put(t + 0.5 * v[2] * 1000, dev, m, "request", "", "", "", "emergency");
        t = end + 400 + r() * (meter ? 2500 : 90000); put(t, dev, m, "request", "", "", "", ""); t += 1500; if (r() < 0.45) break;
      } } });
    return { log: [{ name: "reject_and_retry_log.csv", data: "time,imsi,device_model,event,timer,value_hex,cause,access\n" + L.sort((a, b) => a[0] - b[0]).map((x) => x[1]).join("\n") }] };
  }
  const U = { 1: { 0: 2, 1: 60, 2: 360 }, 3: { 0: 600, 1: 3600, 2: 36000, 3: 2, 4: 30, 5: 60, 6: 1152000 } }, KIND = { T3346: 2, T3396: 3, T3584: 3, T3585: 3, T3402: 1 }, KN = { 1: "GPRS timer", 2: "GPRS timer 2", 3: "GPRS timer 3" };
  /* the last octet holds unit (3 bits) and value (5 bits) */
  function decode(hex, kind) {
    const h = String(hex).replace(/0x/gi, "").replace(/[^0-9a-f]/gi, ""); if (!h || h.length % 2) return null; const b = parseInt(h.slice(-2), 16), u = b >> 5, v = b & 31;
    if (u === 7) return { b, u, v, s: NaN, off: true, t: "deactivated" }; const mul = kind === 3 ? U[3][u] : U[1][u] || 60; return { b, u, v, s: mul * v, off: false, get t() { return dur(mul * v); }, mul };
  }
  const dur = (s) => (!Number.isFinite(s) ? "no end" : s < 120 ? `${s} s` : s < 7200 ? `${TK.fmt(s / 60, s % 60 ? 1 : 0)} min` : `${TK.fmt(s / 3600, s % 3600 ? 1 : 0)} h`);
  async function run(ctx) {
    ctx.step(0, "run"); const o = ctx.opts, quick = o.hex ? [1, 2, 3].map((k) => ({ k, d: decode(o.hex, k) })) : null;
    if (quick && !quick[0].d) ctx.fail(`${o.hex} is not a whole number of octets.`, [{ what: "Value to decode", how: "Two hex digits, for example 5E, or the whole element with its length in front." }]);
    if (!ctx.files.log.length) ctx.fail("A log of rejects and requests is needed.", [{ what: "Reject and retry log", how: "From the MME or AMF trace: time, device, event (reject or request), timer name, value in hex. Model and access cause are used when present." }]);
    if (!(o.bin > 0) || !(o.rate > 0)) ctx.fail("The time window and the request rate must be above zero.", [{ what: "Settings", how: "Seconds in one window, and requests per second the core takes." }]);
    const ev = []; let bad = 0; const unk = new Set();
    for (const f of ctx.files.log) {
      const t = await f.table(), ix = { t: t.idx([/^time|date/i, /time/i]), d: t.idx([/imsi|supi|device.?id|subscriber/i, /^device$|^ue/i]), m: t.idx([/model|type.?allocation|tac/i]), e: t.idx([/^event|message|direction/i]), n: t.idx([/^timer$|timer.?name/i]), v: t.idx([/hex|value/i]), a: t.idx([/access|establishment|priority/i]) };
      if (["t", "d", "e", "n", "v"].some((k) => ix[k] < 0)) ctx.fail(`${f.name} needs the columns time, device, event, timer and value_hex.`, [{ what: "Columns", how: `Found: ${t.headers.join(", ")}` }]);
      t.rows.forEach((x) => { const at = TK.parseTime(x[ix.t]), e = String(x[ix.e]).toLowerCase(), rej = /rej/.test(e); if (!Number.isFinite(at) || (!rej && !/req|retr|attach|register/.test(e))) { bad++; return; }
        const q = { at, d: String(x[ix.d]).trim(), m: ix.m < 0 ? "not stated" : String(x[ix.m]).trim() || "not stated", rej, free: ix.a >= 0 && /emerg|high|paging|mt/i.test(String(x[ix.a])) };
        if (rej) { const n = String(x[ix.n]).trim().toUpperCase(), k = KIND[n] || Number((/TIMER\s*([23])/.exec(n) || [])[1]) || 0, hx = String(x[ix.v]).trim(); if (hx) { if (!k) { unk.add(n || "empty"); bad++; return; } q.n = n; q.dec = decode(hx, k); q.hx = hx; if (!q.dec) { bad++; return; } } }
        ev.push(q); });
    }
    if (!ev.some((e) => e.dec)) ctx.fail(unk.size ? `The timer names ${[...unk].slice(0, 4).join(", ")} are not known.` : "No reject in the log carries a back-off value.", [{ what: "Timer column", how: "Use T3346, T3396, T3584 or T3585, or write GPRS timer 2 or GPRS timer 3." }]);
    ctx.step(0, bad ? "warn" : "ok", `${TK.fmt(ev.length)} events read${bad ? `, ${bad} rows left out` : ""}`);
    ev.sort((a, b) => a.at - b.at); const gives = []; let seq = 0, off = 0, freeN = 0, zero = 0;
    TK.groupBy(ev, (e) => e.d).forEach((xs, d) => { let cur = null; const id = TK.mask.value(d, "imsi"), no = ++seq; xs.forEach((e) => {
      if (e.rej) { if (!e.dec) return; if (cur && e.at < cur.end) cur.over = e.at; if (e.dec.off) { off++; cur = null; return; } if (!e.dec.s) { zero++; cur = null; return; } cur = { d: id, no, m: e.m, at: e.at, s: e.dec.s, end: e.at + e.dec.s * 1000, n: e.n, hx: e.hx, early: [], back: NaN, over: NaN }; gives.push(cur); return; }
      if (!cur) return; if (e.at < cur.end - o.grace * 1000) { if (e.free) freeN++; else cur.early.push(e.at); } else if (!Number.isFinite(cur.back)) cur.back = e.at; }); });
    const early = gives.filter((g) => g.early.length), nE = TK.sum(gives.map((g) => g.early.length));
    ctx.step(1, "ok", `${gives.length} back-off values decoded${off ? `, ${off} switched off` : ""}${zero ? `, ${zero} zero` : ""}`); ctx.step(2, nE ? "bad" : "ok", `${nE} requests came before the time was up`);
    const models = [...TK.groupBy(gives, (g) => g.m)].map(([m, gs]) => { const e = gs.filter((g) => g.early.length); return { m, n: gs.length, dev: new Set(gs.map((g) => g.no)).size, e: e.length, r: TK.sum(gs.map((g) => g.early.length)), share: e.length / gs.length, wait: TK.median(e.map((g) => (g.early[0] - g.at) / 1000 / g.s)) }; }).sort((a, b) => b.share - a.share || b.n - a.n);
    const ends = gives.filter((g) => !Number.isFinite(g.over)), W = o.bin * 1000, bins = new Map(); ends.forEach((g) => { const k = Math.floor(g.end / W); if (!bins.has(k)) bins.set(k, []); bins.get(k).push(g); });
    let peak = { k: 0, n: 0, gs: [] }; bins.forEach((gs, k) => { if (gs.length > peak.n || (gs.length === peak.n && k < peak.k)) peak = { k, n: gs.length, gs }; });
    const can = o.rate * o.bin, storm = peak.n > can; ctx.step(3, storm ? "bad" : "ok", `${peak.n} timers end in the fullest ${o.bin} s`);
    return { gives, early, nE, off, zero, freeN, models, bins, W, peak, can, storm, bin: o.bin, rate: o.rate, quick, hex: o.hex, need: peak.n / o.rate, nd: new Set(gives.map((g) => g.no)).size, ed: new Set(early.map((g) => g.no)).size };
  }
  /* own picture: one lane per device, the wait it was given, the moment it came back; under it, when all the waits end */
  function lanes(res) {
    const gs = TK.sortBy(res.early.slice().sort((a, b) => b.early.length - a.early.length).slice(0, 14).concat(res.peak.gs.filter((g) => !g.early.length).slice(0, 8)), (g) => g.at), w = 920, L = 190, R = 16, rh = 19, t0 = res.gives.reduce((a, g) => Math.min(a, g.at), Infinity), t1 = res.gives.reduce((a, g) => Math.max(a, g.end), 0), X = (t) => L + ((w - L - R) * (t - t0)) / (t1 - t0 || 1), H = 30 + gs.length * rh; let s = `<text x="0" y="14" class="vs">Device and model</text><text x="${L}" y="14" class="vs">bar: the wait it was given</text>`;
    gs.forEach((g, i) => { const y = 24 + i * rh; s += `<text x="0" y="${y + 12}" class="vs">${TK.esc(TK.viz.fit(`${g.d.slice(4)} ${g.m}`, 12, false, L - 8))}</text><rect x="${X(g.at).toFixed(1)}" y="${y + 3}" width="${Math.max(2, X(Math.min(g.end, t1)) - X(g.at)).toFixed(1)}" height="11" rx="3" fill="${g.early.length ? "color-mix(in srgb, var(--amber) 45%, var(--surface))" : "color-mix(in srgb, var(--navy) 45%, var(--surface))"}"/>`; g.early.forEach((t) => { s += `<path d="M${X(t).toFixed(1)} ${y}v17" stroke="var(--red)" stroke-width="2.4"/>`; }); if (Number.isFinite(g.back) && g.back <= t1) s += `<circle cx="${X(g.back).toFixed(1)}" cy="${y + 8.5}" r="4" fill="var(--green)"/>`; });
    const y0 = H + 118, hh = 84, mx = Math.max(res.peak.n, res.can), Y = (v) => y0 - (hh * v) / mx; s += `<text x="0" y="${H + 40}" class="vl">Waits that end</text><text x="0" y="${H + 57}" class="vs">in each ${res.bin} s</text>`;
    res.bins.forEach((v, k) => { const x = X(k * res.W); s += `<rect x="${x.toFixed(1)}" y="${Y(v.length).toFixed(1)}" width="${Math.max(2.2, ((w - L - R) * res.W) / (t1 - t0) - 0.6).toFixed(1)}" height="${(y0 - Y(v.length)).toFixed(1)}" fill="${v.length > res.can ? "var(--red)" : "var(--navy)"}"/>`; });
    s += `<line x1="${L}" x2="${w - R}" y1="${y0}" y2="${y0}" stroke="var(--line)"/><line x1="${L}" x2="${w - R}" y1="${Y(res.can).toFixed(1)}" y2="${Y(res.can).toFixed(1)}" stroke="var(--ink)" stroke-dasharray="5 4"/><text x="${L + 4}" y="${(Y(res.can) - 5).toFixed(1)}" class="vs">what your core takes: ${TK.fmt(res.can)}</text>`;
    const px = X(res.peak.k * res.W); s += `<text x="${px > w - 160 ? px - 8 : px + 10}" y="${Math.max(H + 34, Y(res.peak.n) + 12)}" text-anchor="${px > w - 160 ? "end" : "start"}" class="vv">${res.peak.n} at once</text>`;
    for (let i = 0; i <= 5; i++) { const t = t0 + ((t1 - t0) * i) / 5; s += `<text x="${X(t)}" y="${y0 + 17}" text-anchor="${i === 5 ? "end" : i ? "middle" : "start"}" class="vs">${TK.fmtTime(t, { noZone: true, timeOnly: true })}</text>`; }
    [["var(--red)", "came back too early"], ["var(--green)", "came back after the wait"]].forEach(([c, t], i) => { s += `<circle cx="${L + 6 + i * 180}" cy="${y0 + 38}" r="5" fill="${c}"/><text x="${L + 17 + i * 180}" y="${y0 + 42}" class="vs">${t}</text>`; });
    return TK.viz.svg(w, y0 + 50, s);
  }
  const wide = (n) => { n.querySelectorAll(".vizbox svg").forEach((v) => { v.style.minWidth = "780px"; }); return n; };
  const mr = (m) => [m.m, m.dev, m.n, m.e, TK.pct(m.share, 0), m.r, Number.isFinite(m.wait) ? TK.pct(m.wait, 0) : "waits"];
  const MH = ["Model", "Devices", "Waits given", "Not kept", "Share", "Early requests", "Comes back after"];
  TK.tool({
    code: "DEC-03", name: "Backoff Watch", cat: "Quick checks",
    value: "Reads the back-off timers the core sends in its rejects, finds the devices that come back before the time is up, and shows when too many waits end together.",
    who: "For core engineers who fight congestion and for device approval teams.",
    intro: "Load a log of rejects and requests. Timer values may stay in hex: unit and value are decoded here. To decode a single value, type it in the box.",
    inputs: [
      { id: "log", name: "Reject and retry log", get: "MME, AMF or SMF trace, or your probe", fmt: "CSV or Excel: time, device, event (reject or request), timer, value_hex; device_model and access when you have them", accept: ".csv,.xlsx,.txt" },
      { id: "hex", name: "One value to decode", get: "", fmt: "Two hex digits. It is read as all three timer types.", field: { value: "5E", type: "text", sample: true } },
      { id: "grace", name: "Grace before the end", get: "", fmt: "A request this close to the end is not counted as early.", field: { value: 5, unit: "s", sample: true, min: 0 } },
      { id: "bin", name: "Window for the storm test", get: "", fmt: "Waits that end inside one window arrive together.", field: { value: 30, unit: "s", sample: true, min: 1 } },
      { id: "rate", name: "Requests the core takes", get: "", fmt: "For this group of devices.", field: { value: 0.5, unit: "per second", sample: true, min: 0 } },
    ],
    steps: ["Read the log", "Decode the timers", "Compare with the retries", "Look for waits that end together"],
    miss: "A reject without a timer value gives no wait and is passed over. A timer name the tool does not know is left out and named.",
    limits: ["Requests marked as emergency, high priority or answer to a page may come during the wait and are not counted.", "A value that says deactivated has no end, so it is counted apart and not judged.", "A later reject replaces the wait before it. Waits kept by the phone per access point name are not told apart unless the device column does it."],
    sources: [["3GPP TS 24.008", "https://www.3gpp.org/dynareport/24008.htm", "coding of GPRS timer, timer 2 and timer 3 (10.5.7.3, 10.5.7.4, 10.5.7.4a)"], ["3GPP TS 24.301", "https://www.3gpp.org/dynareport/24301.htm", "back-off timers T3346 and T3396 on 4G"], ["3GPP TS 24.501", "https://www.3gpp.org/dynareport/24501.htm", "the same on 5G, with T3584 and T3585"]],
    sample, run,
    facts: (r) => ({ waits: r.gives.length, early_requests: r.nE, devices_early: r.ed, worst_model: r.models[0] ? r.models[0].m : "", worst_share: r.models[0] ? r.models[0].share : 0, together: r.peak.n, together_at: r.peak.k * r.bin, switched_off: r.off, decoded: r.quick ? r.quick.map((q) => (q.d.off ? "off" : q.d.s)).join(" ") : "" }),
    verdict: (r) => (r.nE ? `<b>${TK.fmt(r.ed)}</b> of ${TK.fmt(r.nd)} devices came back before their wait was over, with ${TK.fmt(r.nE)} early requests. Worst is <b>${r.models[0].m}</b>, which broke ${TK.pct(r.models[0].share, 0)} of its waits. ` : `All ${TK.fmt(r.nd)} devices kept the wait they were given. `) + (r.storm ? `<b>${TK.fmt(r.peak.n)}</b> waits end inside the same ${r.bin} s, more than the ${TK.fmt(r.can)} your core takes: spread the values over at least ${TK.fmt(Math.ceil(r.need))} s.` : `No window of ${r.bin} s holds more than ${TK.fmt(r.peak.n)} ends, which your core can take.`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Waits given", v: TK.fmt(res.gives.length), d: `to ${res.nd} devices`, state: "info" }, { k: "Early requests", v: TK.fmt(res.nE), d: `${res.ed} devices`, state: res.nE ? "bad" : "good" }, { k: "Ends in one window", v: TK.fmt(res.peak.n), d: `core takes ${TK.fmt(res.can)}`, state: res.storm ? "bad" : "good" }, { k: "Spread needed", v: res.storm ? `${Math.ceil(res.need)} s` : "none", d: res.storm ? "random part of the timer" : "ends are apart", state: res.storm ? "warn" : "good" }]));
      const v = lanes(res); el.append(wide(TK.ui.card("The wait given and the wait kept", v, { svg: v, png: "backoff_lanes", src: "worst devices, and those in the fullest window; times in UTC" })));
      el.append(TK.ui.card("By device model", TK.ui.table(MH, res.models.map(mr)), { note: "Comes back after: how much of the wait had passed at the first early request, in the middle case." }));
      if (res.quick) { const b = res.quick[0].d; el.append(TK.ui.card(`The value ${res.hex.toUpperCase()}`, TK.ui.table(["Read as", "Unit bits", "Value bits", "Means"], res.quick.map((q) => [KN[q.k], b.u.toString(2).padStart(3, "0"), `${b.v.toString(2).padStart(5, "0")} = ${b.v}`, q.d.t])), { note: "The 320 hour unit of timer 3 is defined for the long periodic update timer only." })); }
      if (res.off || res.freeN) el.append(TK.ui.findings([...(res.off ? [{ t: `${res.off} ${res.off === 1 ? "reject switches" : "rejects switch"} the timer off`, x: "The value has no end. For a session reject the phone may not ask again for that access point until it is restarted, the SIM is taken out or the network sends it a command for that session. Check that this was meant.", tone: "amber" }] : []), ...(res.freeN ? [{ t: `${res.freeN} ${res.freeN === 1 ? "request" : "requests"} during a wait were allowed`, x: "Marked as emergency, high priority or answer to a page.", tone: "navy" }] : [])]));
    },
    deliver: [
      { name: "Backoff_report", fmt: ["pdf", "docx"], desc: "The lanes, the models that do not wait and the spread to set, for the vendor or the core team.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Back-off report", subtitle: `${res.nE} early requests from ${res.ed} devices`, meta: TK.reportMeta(ctx), blocks: [{ svg: lanes(res), caption: "The wait given and the wait kept" }, { h: "By device model" }, { table: { headers: MH, rows: res.models.map(mr) } }, { h: "Waits that end together" }, { p: res.storm ? `${res.peak.n} waits end in the same ${res.bin} s from ${TK.fmtTime(res.peak.k * res.W, { sec: true })}. The core takes ${TK.fmt(res.can)}. A random part of at least ${Math.ceil(res.need)} s brings the arrivals under that rate.` : "The ends are spread well enough for the rate you gave." }] }, fmt) },
      { name: "Early_devices", fmt: ["csv", "xlsx"], desc: "Every wait that was not kept: masked device, model, timer, seconds given, first return.", make: (res, fmt) => { const h = ["device_masked", "model", "timer", "value_hex", "given_at_utc", "wait_s", "early_requests", "first_return_after_s"], r = res.early.map((g) => [g.d, g.m, g.n, g.hx, TK.fmtTime(g.at, { noZone: true, sec: true }), g.s, g.early.length, Math.round((g.early[0] - g.at) / 1000)]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Early", headers: h, rows: r }]); } },
    ],
    tech: ["Signalling stays high although the core rejects with a back-off timer", "A new tracker or router model is up for approval", "All meters come back in the same minute after a fault"],
  });
})();
