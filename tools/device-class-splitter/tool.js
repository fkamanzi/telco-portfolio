/* SEG-05 Device Class Splitter */
(function () {
  const and = (l) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l[l.length - 1]}`);
  const SLOT = 300000, UNK = "Unknown";
  /* sample: one day of mobility and session events; type codes start with 00, which no device on sale uses; made up for this page */
  const MODELS = [["00100101", "Phone model A", "Phone", 330], ["00100102", "Phone model B", "Phone", 270], ["00100103", "Phone model C", "Phone", 180], ["00100201", "Home router R1", "Router", 60], ["00100202", "Pocket router R2", "Router", 45], ["00100301", "Power meter M1", "IoT", 190], ["00100302", "Vehicle tracker T1", "IoT", 40], ["00100303", "Payment terminal P1", "IoT", 55], ["00100901", "", "", 46], ["00100902", "", "", 14]];
  function sample() {
    const r = TK.rng(5505), T0 = Date.UTC(2026, 11, 2), ev = [], K = ["service request", "area update", "attach", "session setup"];
    const day = () => { let h; do { h = r() * 24; } while (r() > 0.12 + 0.88 * Math.exp(-((h - 15.5) ** 2) / 34)); return h * 3600000; };
    MODELS.forEach(([tac, model, , n], mi) => { for (let i = 0; i < n; i++) {
      const imei = tac + String(100000 + i * 7 + mi).slice(-6) + String((i * 3) % 10), add = (t, k, ok) => ev.push([T0 + Math.floor(t) % 86400000, imei, k, ok ? "ok" : "rejected"]);
      if (/Phone/.test(model)) { const k = 4 + r.int(0, 7); for (let j = 0; j < k; j++) add(day(), r.pick(K), r() > 0.012); }
      else if (/router/.test(model)) for (let j = 0; j < 3; j++) add(day(), r.pick(K), r() > 0.01);
      else if (/meter/.test(model)) [0, 6, 12, 18].forEach((h) => { add(h * 3600000 + 20000 + r() * 150000, "attach", r() > 0.02); add(h * 3600000 + 180000 + r() * 90000, "session setup", r() > 0.02); });
      else if (/tracker/.test(model)) for (let j = 0; j < 34; j++) add(r() * 86400000, r() < 0.7 ? "area update" : "service request", r() > 0.03);
      else if (/terminal/.test(model)) { const k = 6 + r.int(0, 8); for (let j = 0; j < k; j++) add((7.5 + r() * 12) * 3600000, "service request", r() > 0.01); }
      else { const k = tac === "00100901" ? 30 : 5; for (let j = 0; j < k; j++) add(r() * 86400000, "attach", tac !== "00100901" || r() > 0.7); }
    } });
    ev.sort((a, b) => a[0] - b[0]);
    return { log: [{ name: "signalling_events_day.csv", data: ["time,imei,event,result"].concat(ev.map((e) => `${new Date(e[0]).toISOString().slice(0, 19)}Z,${e[1]},${e[2]},${e[3]}`)).join("\n") }], tac: [{ name: "type_code_map.csv", data: ["tac,model,class"].concat(MODELS.filter((m) => m[1]).map((m) => m.slice(0, 3).join(","))).join("\n") }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const F = ctx.files, o = ctx.opts;
    if (!F.log.length || !F.tac.length) ctx.fail("The event records and the type code map are both needed.", [{ what: "Event records", how: "One row per signalling event: time, imei, event, result. A count column is used when rows are already added up." }, { what: "Type code map", how: "Your own list: tac (first 8 digits of the IMEI), model, class such as Phone, Router or IoT." }]);
    if (![o.ratio, o.sync, o.rej].every((x) => x > 0)) ctx.fail("The three limits must be above zero.", [{ what: "Limits", how: "They decide which class is marked for its own policy." }]);
    const mt = await F.tac[0].table(), mi = [mt.idx([/tac|type.*code/i]), mt.idx([/model|name|device/i]), mt.idx([/class|type|category|segment/i], { not: [mt.idx([/tac|type.*code/i])] })]; if (mi[0] < 0 || mi[2] < 0) ctx.fail(`${F.tac[0].name} has no type code or class column.`, [{ what: "Columns", how: "tac, model, class" }]);
    const map = new Map(mt.rows.map((x) => [String(x[mi[0]]).replace(/\D/g, "").padStart(8, "0").slice(0, 8), { model: mi[1] < 0 ? "" : String(x[mi[1]]).trim(), cls: String(x[mi[2]]).trim() || UNK }]));
    const C = new Map(), TT = new Map(); let n = 0, bad = 0, t0 = Infinity, t1 = 0; const res0 = [];
    for (const f of F.log) {
      const t = await f.table(), ix = { t: t.idx([/time|date/i]), i: t.idx([/imei|pei|device|tac/i]), e: t.idx([/event|proc|type|message/i]), r: t.idx([/result|status|outcome|cause/i]), c: t.idx([/count|events$|number/i]) }; if (ix.t < 0 || ix.i < 0) ctx.fail(`${f.name} has no time or IMEI column.`, [{ what: "Columns", how: "time, imei (or the 8-digit type code), event, result" }]); if (ix.r >= 0) res0.push(1);
      t.rows.forEach((x) => {
        const at = TK.parseTime(x[ix.t]), id = String(x[ix.i]).replace(/\D/g, ""), k = ix.c < 0 ? 1 : TK.num(x[ix.c]); if (!Number.isFinite(at) || id.length < 8 || !(k > 0)) { bad++; return; }
        const tac = id.slice(0, 8), m = map.get(tac), cn = m ? m.cls : UNK, c = C.get(cn) || C.set(cn, { cls: cn, dev: new Map(), n: 0, rej: 0, hours: new Float64Array(24), slots: new Map(), ev: new Map() }).get(cn), d = TT.get(tac) || TT.set(tac, { tac, model: m ? m.model : "", cls: cn, dev: new Set(), n: 0, rej: 0 }).get(tac), fail = ix.r >= 0 && !/^(ok|success|accept|complete|0|2001|200)/i.test(String(x[ix.r]).trim());
        n += k; c.n += k; d.n += k; c.dev.set(id, (c.dev.get(id) || 0) + k); d.dev.add(id); if (fail) { c.rej += k; d.rej += k; } c.hours[new Date(at).getUTCHours()] += k; const s = Math.floor(at / SLOT); c.slots.set(s, (c.slots.get(s) || 0) + k); if (ix.e >= 0) { const e = String(x[ix.e]).trim(); c.ev.set(e, (c.ev.get(e) || 0) + k); } if (at < t0) t0 = at; if (at > t1) t1 = at;
      });
    }
    if (!n) ctx.fail("No row held a readable time and a device identity.", [{ what: "Event records", how: "The identity needs at least the 8-digit type code." }]);
    const nd = TK.sum([...C.values()].map((c) => c.dev.size)), slots = Math.floor(t1 / SLOT) - Math.floor(t0 / SLOT) + 1; TK.mask.count += nd; TK.mask.byType.imei = nd;
    ctx.step(0, bad ? "warn" : "ok", `${TK.fmt(n)} events from ${TK.fmt(nd)} devices${bad ? `, ${bad} unreadable rows left out` : ""}`);
    const cls = [...C.values()].map((c) => {
      let pk = [0, 0]; c.slots.forEach((v, s) => { if (v > pk[1] || (v === pk[1] && s < pk[0])) pk = [s, v]; }); const per = [...c.dev.values()].sort((a, b) => b - a), top = Math.max(1, Math.ceil(per.length / 10)), ds = c.dev.size / nd, es = c.n / n, sync = pk[1] / (c.n / slots), why = [];
      const x = { cls: c.cls, dev: c.dev.size, n: c.n, ds, es, ratio: es / ds, per: c.n / c.dev.size, rej: c.rej / c.n, rejN: c.rej, hours: [...c.hours], sync, pkAt: pk[0] * SLOT, pk: pk[1], top: TK.sum(per.slice(0, top)) / c.n, ev: [...c.ev].sort((a, b) => b[1] - a[1])[0] };
      if (x.ratio >= o.ratio) why.push(["heavy", `makes ${TK.fmt(x.ratio, 1)} times its share of signalling: give it longer update timers or its own rate limit`]); if (x.sync >= o.sync && c.dev.size > 1) why.push(["in step", `${TK.fmt(x.pk)} events in the five minutes from ${TK.fmtTime(x.pkAt, { timeOnly: true, noZone: true })} UTC, ${TK.fmt(x.sync, 0)} times its usual five minutes: spread its reporting times`]); if (x.rej >= o.rej / 100) why.push(["refused", `${TK.pct(x.rej, 0)} of its events are refused: give it a back-off time and check its subscriptions`]); x.why = why; return x;
    }).sort((a, b) => b.ratio - a.ratio);
    const own = cls.filter((c) => c.why.length), tacs = [...TT.values()].map((d) => ({ ...d, dev: d.dev.size, per: d.n / d.dev.size, rej: d.rej / d.n })).sort((a, b) => b.n - a.n || (a.tac < b.tac ? -1 : 1)), unk = tacs.filter((d) => !map.has(d.tac)), u = C.get(UNK);
    ctx.step(1, unk.length ? "warn" : "ok", unk.length ? `${unk.length} type code${unk.length === 1 ? " is" : "s are"} not in your map: ${TK.pct(TK.sum(unk.map((d) => d.n)) / n, 1)} of signalling` : "every type code is in your map"); ctx.step(2, own.length ? "warn" : "ok", own.length ? `${own.length} of ${cls.length} classes pass one of your limits: ${own.map((c) => c.cls).join(", ")}` : "no class passes a limit");
    return { cls, n, nd, tacs, unk, unkShare: u ? TK.sum(unk.map((d) => d.n)) / n : 0, own, hasRes: res0.length > 0, slots };
  }
  /* own picture: a 24-hour dial per class; long spokes are busy hours */
  function dials(res) {
    const cs = res.cls.slice(0, 8), per = 4, D = 232, w = 940, rows = Math.ceil(cs.length / per), ox = cs.length < per ? (w - cs.length * D) / 2 : 6; let s = "";
    cs.forEach((c, i) => {
      const cx = ox + (i % per) * D + D / 2, cy = Math.floor(i / per) * 296 + 134, mx = Math.max(...c.hours, 1e-9), r0 = 34, r1 = 88, bad = c.why.length > 0; s += `<text x="${cx}" y="${cy - 116}" text-anchor="middle" class="vt">${TK.esc(TK.viz.fit(c.cls, 15, true, D - 16))}</text><circle cx="${cx}" cy="${cy}" r="${r1}" fill="var(--soft)"/><circle cx="${cx}" cy="${cy}" r="${r0}" fill="var(--surface)"/>`;
      c.hours.forEach((v, h) => { if (!v) return; const a0 = (h / 24) * 2 * Math.PI - Math.PI / 2 + 0.025, a1 = a0 + Math.PI / 12 - 0.05, r = r0 + ((r1 - r0) * v) / mx, q = (R, a) => `${(cx + R * Math.cos(a)).toFixed(1)},${(cy + R * Math.sin(a)).toFixed(1)}`; s += `<path d="M${q(r0, a0)} L${q(r, a0)} A${r.toFixed(1)},${r.toFixed(1)} 0 0 1 ${q(r, a1)} L${q(r0, a1)} A${r0},${r0} 0 0 0 ${q(r0, a0)} Z" fill="${bad ? "var(--red)" : "var(--teal)"}"><title>${TK.esc(`${c.cls}, ${String(h).padStart(2, "0")}:00 UTC: ${TK.fmt(v)} events`)}</title></path>`; });
      [[0, -r1 - 5, "0"], [r1 + 11, 4, "6"], [0, r1 + 15, "12"], [-r1 - 11, 4, "18"]].forEach(([x, y, t]) => { s += `<text x="${cx + x}" y="${cy + y}" text-anchor="middle" class="vs">${t}</text>`; });
      s += `<text x="${cx}" y="${cy + 5}" text-anchor="middle" class="vv">${TK.fmt(c.ratio, 1)}×</text><text x="${cx}" y="${cy + 124}" text-anchor="middle" class="vl">${TK.pct(c.ds, 0)} of devices, ${TK.pct(c.es, 0)} of events</text><text x="${cx}" y="${cy + 142}" text-anchor="middle" class="vs"${bad ? ' fill="var(--red)"' : ""}>${bad ? c.why.map((x) => x[0]).join(", ") : "ordinary"}</text>`;
    });
    return TK.viz.svg(w, rows * 296 - 8, s);
  }
  const cH = ["Class", "Devices", "Events", "Events per device", "Share against devices", "Refused", "Busiest 5 min against usual", "Most active tenth makes", "Commonest event"], cR = (res) => res.cls.map((c) => [c.cls, c.dev, c.n, c.per, TK.fmt(c.ratio, 2) + "×", res.hasRes ? TK.pct(c.rej, 1) : "no result column", TK.fmt(c.sync, 1) + "×", TK.pct(c.top, 0), c.ev ? c.ev[0] : ""]), tR = (l) => l.map((d) => [d.tac, d.model || "not in your map", d.cls, d.dev, d.n, d.per, TK.pct(d.rej, 1)]), tH = ["Type code", "Model", "Class", "Devices", "Events", "Events per device", "Refused"];
  const polR = (res) => res.own.flatMap((c) => c.why.map((x) => [c.cls, x[0], x[1]]));
  TK.tool({
    code: "SEG-05", name: "Device Class Splitter", cat: "Traffic segmentation",
    value: "Splits signalling by kind of device with your own type code map, and shows which class makes more than its share, reports in step or is refused so often that it deserves its own policy.",
    seo: "Split core signalling into phones, routers, IoT and unknown devices with your own type code map, and spot classes that need their own policy.",
    who: "For core engineers who plan timers, rate limits or a slice for machines.",
    intro: "Load event records that carry the IMEI, and your list of type codes. Only the first eight digits, which name the model, are ever shown; the rest is used to count devices and then dropped.",
    inputs: [
      { id: "log", name: "Event records", get: "probe, MME or AMF event log", fmt: "CSV or Excel: time, imei, event, result. Add a count column if rows are already totals.", accept: ".csv,.xlsx,.txt" },
      { id: "tac", name: "Type code map", get: "your device register or licensed type code list", fmt: "CSV or Excel: tac (8 digits), model, class (your own names, such as Phone, Router, IoT)", accept: ".csv,.xlsx,.txt", multiple: false },
      { id: "ratio", name: "Heavy: times its device share", get: "your choice", fmt: "Share of events divided by share of devices.", field: { value: 2, min: 0.1, step: "any", unit: "×", sample: true } },
      { id: "sync", name: "In step: busiest 5 min", get: "your choice", fmt: "Times the class's average five minutes.", field: { value: 12, min: 1, step: "any", unit: "×", sample: true } },
      { id: "rej", name: "Refused: share of events", get: "your choice", fmt: "At or above this share a class is marked.", field: { value: 15, min: 0.1, max: 100, step: "any", unit: "%", sample: true } },
    ],
    steps: ["Read events and map", "Name every device", "Weigh each class"],
    miss: "Type codes missing from the map are grouped as unknown and listed by weight, so you know which to look up first. Without a result column the refused share is not judged.",
    limits: ["The class comes from your map. SAANO ships no device list and does not guess a model from a code.", "Copied IMEIs count as one device.", "A log shorter than a day makes the busiest five minutes look less special than it is."],
    sources: [["3GPP TS 23.003", "https://www.3gpp.org/dynareport/23003.htm", "structure of the IMEI: the first eight digits are the type allocation code"]],
    sample, run, facts: (r) => ({ events: r.n, devices: r.nd, heaviest: r.cls[0].cls, heaviest_ratio: r.cls[0].ratio, own_policy: r.own.map((c) => `${c.cls}:${c.why.map((x) => x[0]).join("+")}`).sort().join("|"), unknown_codes: r.unk.length, unknown_first: r.unk.length ? r.unk[0].tac : "none", unknown_share: r.unkShare * 100, sync_iot: (r.cls.find((c) => c.cls === "IoT") || { sync: 0 }).sync }),
    verdict: (r) => { const c = r.cls[0]; return `${r.own.length ? `<b>${TK.esc(and(r.own.map((x) => x.cls)))}</b> deserve${r.own.length === 1 ? "s" : ""} a separate policy.` : "No class passes your limits."} ${TK.esc(c.cls)} devices are ${TK.pct(c.ds, 0)} of the total and make <b>${TK.pct(c.es, 0)}</b> of the signalling. ${r.unk.length ? `${r.unk.length} type code${r.unk.length === 1 ? " is" : "s are"} missing from your map; look up <b>${r.unk[0].tac}</b> first, it alone sends ${TK.pct(r.unk[0].n / r.n, 0)} of all events.` : "Every type code is in your map."}`; },
    render(res, el) {
      const c = res.cls[0], y = TK.sortBy(res.cls, (x) => x.sync, true)[0]; el.append(TK.ui.tiles([{ k: "Classes for their own policy", v: String(res.own.length), d: `of ${res.cls.length} seen`, state: res.own.length ? "warn" : "good" }, { k: "Heaviest for its size", v: `${TK.fmt(c.ratio, 1)}×`, d: c.cls, state: c.why.some((x) => x[0] === "heavy") ? "bad" : "info" }, { k: "Most in step", v: `${TK.fmt(y.sync, 0)}×`, d: `${y.cls}, from ${TK.fmtTime(y.pkAt, { timeOnly: true, noZone: true })} UTC`, state: y.why.some((x) => x[0] === "in step") ? "bad" : "info" }, { k: "Not in your map", v: String(res.unk.length), d: `${TK.pct(res.unkShare, 1)} of events`, state: res.unk.length ? "warn" : "good" }]));
      const s = dials(res); el.append(TK.ui.card("The day of each class", s, { svg: s, png: "class_dials", src: "24-hour dial, UTC; centre: share of events divided by share of devices" }));
      if (res.own.length) el.append(TK.ui.card("Classes worth a separate policy", TK.ui.findings(res.own.flatMap((x) => x.why.map((q) => ({ t: `${x.cls}: ${q[0]}`, x: q[1][0].toUpperCase() + q[1].slice(1) + ".", tone: q[0] === "refused" ? "red" : "amber" }))))));
      el.append(TK.ui.card("By class", TK.ui.table(cH, cR(res)))); if (res.unk.length) el.append(TK.ui.card("Type codes to look up", TK.ui.table(tH, tR(res.unk), { max: 15 }))); el.append(TK.ui.card("By model, most events first", TK.ui.table(tH, tR(res.tacs), { max: 15 })));
    },
    deliver: [
      { name: "Device_class_report", fmt: ["pdf", "docx"], desc: "The dials, the class table and the reasons for a separate policy.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Signalling by device class", subtitle: `${TK.fmt(res.nd)} devices, ${TK.fmt(res.n)} events`, meta: TK.reportMeta(ctx), blocks: [{ svg: dials(res), caption: "Events by hour, one dial per class" }].concat(res.own.length ? [{ h: "Classes worth a separate policy" }, { table: { headers: ["Class", "Mark", "Why"], rows: polR(res) } }] : [], [{ h: "By class" }, { table: { headers: cH, rows: cR(res) } }, { h: "Type codes to look up" }, res.unk.length ? { table: { headers: tH, rows: tR(res.unk).slice(0, 25) } } : { p: "None: every type code is in the map." }]) }, fmt) },
      { name: "Class_and_model_table", fmt: ["xlsx", "csv"], desc: "Every type code with devices, events and refusals; the workbook adds the class table.", make: (res, fmt) => (fmt === "csv" ? TK.csv.stringify(tH, tR(res.tacs)) : TK.xlsx.write([{ name: "Classes", headers: cH, rows: cR(res) }, { name: "Models", headers: tH, rows: tR(res.tacs) }, { name: "Policy", headers: ["Class", "Mark", "Why"], rows: polR(res) }])) },
    ],
    tech: ["Before moving machines to their own access point name, slice or timers", "To find a product whose firmware attaches again and again after a refusal", "To see which reporting job makes the core jump every few hours"],
  });
})();
