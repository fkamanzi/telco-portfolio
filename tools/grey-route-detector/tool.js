/* SMS-05 Grey Route Detector */
(function () {
  function sample() {
    const r = TK.rng(5505), T0 = Date.UTC(2026, 10, 18), rows = [], num = (i) => "250000" + String(i).padStart(6, "0"), add = (t, a, b, h, ok, rt) => rows.push([t, [TK.fmtTime(t, { noZone: true, sec: true }), a, b, rt || "P2P", h, ok ? "delivered" : "failed"].join(",")]);
    const day = () => T0 + Math.min(86399, Math.max(0, (13 + 4.2 * r.norm()) * 3600)) * 1000, txt = () => "t" + Math.floor(r() * 4294967296).toString(16).padStart(8, "0");
    for (let i = 0; i < 700; i++) { const a = num(1000 + i), n = r() < 0.22 ? 8 + Math.floor(r() * 26) : 1 + Math.floor(r() * 7), fr = Array.from({ length: 1 + Math.floor(r() * (n > 7 ? 14 : 4)) }, () => num(1000 + Math.floor(r() * 700))); for (let k = 0; k < n; k++) { const b = r.pick(fr), t = day(); if (b === a) continue; add(t, a, b, txt(), r() < 0.965); if (r() < 0.36) add(Math.min(t + 60000 + r() * 3600000, T0 + 86399000), b, a, txt(), r() < 0.965); } }
    const grey = [[900411, 910, 0.93, 24, 0.78, 0], [900412, 760, 0.88, 22, 0.8, 0.002], [900530, 540, 0.71, 18, 0.83, 0.01], [900777, 430, 0.97, 9, 0.74, 0], [900802, 310, 0.55, 20, 0.82, 0.015]];
    grey.forEach(([id, n, same, hrs, ok, rep]) => { const main = txt(), h0 = Math.floor(r() * (25 - hrs)); for (let k = 0; k < n; k++) { const b = num(20000 + Math.floor(r() * 60000)), t = T0 + (h0 + r() * hrs) * 3600000; add(Math.min(t, T0 + 86399000), num(id), b, r() < same ? main : txt(), r() < ok); if (r() < rep) add(Math.min(t + 600000, T0 + 86399000), b, num(id), txt(), true); } });
    const shop = num(5005), sm = txt(); for (let k = 0; k < 190; k++) { const b = num(1000 + Math.floor(r() * 700)), t = T0 + (8 + r() * 9) * 3600000; add(t, shop, b, k < 90 ? sm : txt(), r() < 0.97); if (r() < 0.45) add(t + 900000, b, shop, txt(), true); }
    const club = num(5006), cm = txt(); for (let k = 0; k < 120; k++) add(T0 + (17 + r() * 1.5) * 3600000, club, num(1000 + k * 3), cm, r() < 0.96);
    for (let k = 0; k < 600; k++) add(day(), "BANK-X", num(1000 + Math.floor(r() * 700)), txt(), r() < 0.97, "A2P");
    return { log: [{ name: "sms_records_one_day.csv", data: ["time,sender,recipient,route,text_hash,status"].concat(rows.sort((a, b) => a[0] - b[0]).map((x) => x[1])).join("\n") }] };
  }
  const SIGNS = [["fan", "Many recipients", (v, o) => v >= o.fan], ["reply", "Few replies", (v, o) => v <= o.reply / 100], ["same", "Same text", (v, o) => v >= o.same / 100], ["hours", "Long hours", (v, o) => v >= o.hours], ["deliv", "Low delivery", (v, o) => v <= o.deliv / 100]];
  async function run(ctx) {
    const o = ctx.opts; if (!ctx.files.log.length) ctx.fail("SMS records are needed.", [{ what: "SMS records", how: "One row per message on the person to person route: time, sender, recipient, text_hash, status." }]);
    const gap = ["min", "fan", "reply", "same", "hours", "deliv", "need"].filter((k) => !Number.isFinite(o[k])); if (gap.length) ctx.fail("One of your limits is empty.", [{ what: "Limits", how: "Every limit needs a number; the tool sets none for you." }]);
    ctx.step(0, "run"); const S = new Map(), pair = new Set(); let n = 0, a2p = 0, bad = 0, line = 1, hasStatus = true;
    for (const f of ctx.files.log) {
      const t = await f.table(), ix = { t: t.idx([/time|date/i]), a: t.idx([/^sender|^from|orig|^a[_ ]?num|calling|source/i]), b: t.idx([/recip|^to$|dest|^b[_ ]?num|called/i]), r: t.idx([/route|type|class|direction/i]), h: t.idx([/hash|text|content|body/i]), s: t.idx([/status|state|result|deliv/i]) };
      const no = [["t", "time"], ["a", "sender"], ["b", "recipient"], ["h", "text_hash"], ["s", "status"]].filter(([k]) => ix[k] < 0).map((x) => x[1]); if (no.length) ctx.fail(`${f.name} has no column for ${no.join(", ")}.`, [{ what: "Columns", how: "time, sender, recipient, text_hash (or text) and status. A route column separates P2P from A2P." }]);
      const isText = !/hash/i.test(t.headers[ix.h]); line = 1;
      for (const x of t.rows) {
        line++; const a = String(x[ix.a]).trim(), b = String(x[ix.b]).trim(), at = TK.parseTime(x[ix.t]); if (!a || !b || !Number.isFinite(at)) { bad++; continue; }
        pair.add(a + ">" + b); if (ix.r >= 0 && /a2p|bulk|app/i.test(x[ix.r])) { a2p++; continue; }
        n++; let g = S.get(a); if (!g) S.set(a, (g = { id: a, n: 0, ok: 0, to: new Set(), h: new Map(), hr: new Set(), row: line, file: f.name, by: new Array(24).fill(0) }));
        const raw = String(x[ix.h]).trim(), h = isText ? TK.hash32(raw.toLowerCase().replace(/\d+/g, "0").replace(/\s+/g, " ")) : raw, hr = TK.hourOf(at + TK.time.defaultOffset * 60000);
        g.n++; if (/^deliv|^ok|success|^ack/i.test(String(x[ix.s]).trim())) g.ok++; g.to.add(b); g.h.set(h, (g.h.get(h) || 0) + 1); g.hr.add(hr); g.by[hr]++;
      }
    }
    if (!n) ctx.fail("No person to person message is in the file.", [{ what: "Route column", how: "Rows marked A2P are left out. Load the records of the P2P route." }]);
    ctx.step(0, bad ? "warn" : "ok", `${TK.fmt(n)} P2P messages from ${TK.fmt(S.size)} senders${a2p ? `, ${TK.fmt(a2p)} A2P rows left out` : ""}${bad ? `, ${bad} rows unreadable` : ""}`);
    const list = []; S.forEach((g) => { if (g.n < o.min) return; let back = 0; g.to.forEach((b) => { if (pair.has(b + ">" + g.id)) back++; }); const e = { n: g.n, ok: g.ok, fan: g.to.size, reply: back / g.to.size, same: Math.max(...g.h.values()) / g.n, hours: g.hr.size, deliv: g.ok / g.n, row: g.row, file: g.file, end: g.id.slice(-3), who: `${TK.mask.value(g.id, "msisdn")}`, by: g.by }; e.signs = SIGNS.map(([k, , t]) => t(e[k], o)); e.score = e.signs.filter(Boolean).length; e.flag = e.score >= o.need; list.push(e); });
    ctx.step(1, "ok", `${list.length} senders have at least ${o.min} messages and were measured`);
    list.sort((a, b) => b.score - a.score || b.n - a.n); const hit = list.filter((x) => x.flag).sort((a, b) => b.n - a.n); hit.forEach((x, i) => { x.rank = i + 1; });
    ctx.step(2, hit.length ? "bad" : "ok", `${hit.length} senders show ${o.need} or more of the 5 signs`);
    const gN = TK.sum(hit.map((x) => x.n)), gOk = TK.sum(hit.map((x) => x.ok)); return { list, hit, n, senders: S.size, a2p, gN, gOk, lost: Number.isFinite(o.rate) ? gOk * o.rate : NaN, o: { ...o }, near: list.filter((x) => !x.flag && x.score === o.need - 1).length };
  }
  /* own picture: how many people a sender writes to against how many ever answer */
  function field(res) {
    const w = 940, h = 440, L = 62, R = 24, T = 26, B = 48, mx = Math.max(10, ...res.list.map((x) => x.fan)) * 1.25, X = (v) => L + ((w - L - R) * Math.log10(Math.max(1, v))) / Math.log10(mx), Y = (v) => T + (h - T - B) * (1 - v), rad = (n) => TK.clamp(Math.sqrt(n) * 0.95, 3.5, 34), o = res.o;
    let s = `<rect x="${X(o.fan)}" y="${Y(o.reply / 100)}" width="${Math.max(0, w - R - X(o.fan))}" height="${h - B - Y(o.reply / 100) + 14}" fill="var(--red)" opacity=".13"/>`;
    [0, 0.25, 0.5, 0.75, 1].forEach((v) => { s += `<line x1="${L}" x2="${w - R}" y1="${Y(v)}" y2="${Y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(v) + 4}" text-anchor="end" class="vs">${v * 100} %</text>`; });
    [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000].filter((v) => v <= mx).forEach((v) => { s += `<line x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${h - B + 14}" stroke="var(--line)"/><text x="${X(v)}" y="${h - B + 30}" text-anchor="middle" class="vs">${TK.fmt(v)}</text>`; });
    s += `<text x="${L}" y="14" class="vs">Recipients who ever wrote back</text><text x="${w - R}" y="${h - 4}" text-anchor="end" class="vs">Different people written to in the log</text>`;
    TK.sortBy(res.list, (x) => (x.flag ? 1 : 0)).slice(-900).forEach((x) => { s += `<circle cx="${X(x.fan).toFixed(1)}" cy="${Y(x.reply).toFixed(1)}" r="${rad(x.n).toFixed(1)}" fill="${x.flag ? "var(--red)" : "var(--navy)"}" opacity="${x.flag ? 0.62 : 0.34}"><title>${TK.esc(`${x.who}, ends ${x.end}: ${x.n} messages, ${x.fan} recipients, ${TK.pct(x.reply, 1)} replied, ${x.score} of 5 signs`)}</title></circle>`; });
    const used = []; res.hit.slice(0, 8).forEach((x) => { const cx = X(x.fan), cy = Y(x.reply), r = rad(x.n); let ly = cy - r - 8, lx = TK.clamp(cx, L + 30, w - R - 36); while (used.some((u) => Math.abs(u[0] - lx) < 72 && Math.abs(u[1] - ly) < 15)) ly -= 16; used.push([lx, ly]); s += `<text x="${lx}" y="${ly}" text-anchor="middle" class="vl" fill="var(--red)">${x.rank}: ends ${TK.esc(x.end)}</text>`; });
    s += `<text x="${w - R - 6}" y="${T + 16}" text-anchor="end" class="vs">circle size: messages sent</text>`; return TK.viz.svg(w, h, s);
  }
  /* the 24 hours of one sender */
  const hours = (x, c) => { const m = Math.max(...x.by, 1); return `<svg class="viz" viewBox="0 0 120 22" width="120" style="min-width:120px" role="img" aria-label="messages per hour of the day">${x.by.map((v, i) => `<rect x="${i * 5}" y="${(21 - (20 * v) / m).toFixed(1)}" width="4" height="${Math.max(1, (20 * v) / m).toFixed(1)}" fill="${v ? c : "var(--line)"}"/>`).join("")}</svg>`; };
  const val = (x, i) => [TK.fmt(x.fan), TK.pct(x.reply, 1), TK.pct(x.same, 0), `${x.hours} of 24`, TK.pct(x.deliv, 0)][i], cash = (v) => (Number.isFinite(v) ? "RWF " + TK.fmt(v) : "not set");
  const F = (id, name, value, unit, fmt, max) => ({ id, name, get: "your own traffic", fmt, field: { value, sample: true, unit, min: 0, max, step: "any" } });
  TK.tool({
    code: "SMS-05", name: "Grey Route Detector", cat: "SMS", css: "@media(max-width:640px){.vizbox svg.viz{min-width:760px}}",
    value: "Finds senders who push business SMS over the person to person route, by five habits people do not have, and prices the termination revenue that was missed.",
    who: "For messaging revenue, fraud and interconnect teams.",
    intro: "Load one day or more of SMS records from the person to person route. Both directions are needed, because the missing replies are the strongest sign.",
    inputs: [
      { id: "log", name: "SMS records", get: "SMSC or SMS firewall export", fmt: "CSV or Excel: time, sender, recipient, text_hash (a hash is enough; text is hashed here), status, route (P2P or A2P)", accept: ".csv,.xlsx,.txt" },
      F("min", "Smallest sender to judge", 12, "messages", "Senders below this count are not judged."), F("fan", "Many recipients, from", 80, "people", "Different numbers written to."), F("reply", "Few replies, up to", 5, "%", "Recipients who ever wrote back.", 100), F("same", "Same text, from", 40, "%", "Share of the sender's most used text.", 100), F("hours", "Long hours, from", 14, "hours", "Different hours of the day with traffic.", 24), F("deliv", "Low delivery, up to", 85, "%", "Dead numbers in bought lists pull it down.", 100), F("need", "Signs needed to list a sender", 4, "of 5", "Lower finds more senders and more false alarms.", 5),
      { id: "rate", name: "Revenue missed per message", get: "interconnect price list", fmt: "A2P termination price less what the person to person route pays you.", field: { value: 14, sample: true, unit: "RWF", min: 0, step: "any" } },
    ],
    steps: ["Read the records", "Measure each sender", "Compare with your limits"],
    miss: "Without the text or its hash, the time or the status the run stops, because a missing sign would quietly change the score.",
    limits: ["It lists suspects, not proof. Clubs, schools and shops can share some habits: look at a sender before you block it.", "Replies are searched only in the loaded records. A short log makes replies look rarer than they are.", "Traffic spread over many SIM cards with few messages each stays under the smallest size you set."],
    sources: ["The five signs are arithmetic on your records; the limits are yours and come from no standard."],
    sampleNote: "A made-up day with about 11,000 messages. The numbers start with 250000, which no subscriber has. Five senders were planted, together with a shop and a club that look similar but are not grey.",
    seo: "Detect grey route A2P SMS on person to person routes from fan-out, replies, repeated text, hours and delivery, and see the termination revenue missed.",
    sample, run,
    facts: (r) => ({ messages: r.n, senders: r.senders, judged: r.list.length, listed: r.hit.length, listed_ends: r.hit.map((x) => x.end).join(","), grey_messages: r.gN, grey_delivered: r.gOk, lost: r.lost, largest_fan: r.hit[0] ? r.hit[0].fan : 0, largest_same_pct: r.hit[0] ? 100 * r.hit[0].same : 0, one_sign_short: r.near }),
    verdict: (r) => (r.hit.length ? `<b>${r.hit.length} of ${r.list.length}</b> judged senders behave like business traffic on the person to person route. They sent ${TK.fmt(r.gN)} messages, <b>${TK.pct(r.gN / r.n, 1)}</b> of the route${Number.isFinite(r.lost) ? `, and the ${TK.fmt(r.gOk)} delivered ones are worth <b>${cash(r.lost)}</b> in termination revenue` : ""}. The largest reached ${TK.fmt(r.hit[0].fan)} people and ${r.hit[0].reply ? TK.pct(r.hit[0].reply, 1) + " answered" : "nobody answered"}.` : `None of the ${r.list.length} judged senders shows ${r.o.need} of the five signs.${r.near ? ` ${r.near} are one sign short.` : ""}`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Senders listed", v: String(res.hit.length), d: `of ${res.list.length} judged`, state: res.hit.length ? "bad" : "good" }, { k: "Their share of the route", v: TK.pct(res.gN / res.n, 1), d: `${TK.fmt(res.gN)} of ${TK.fmt(res.n)} messages`, state: res.gN ? "warn" : "good" }, { k: "Termination revenue missed", v: cash(res.lost), d: `${TK.fmt(res.gOk)} delivered`, state: res.lost ? "bad" : "info" }, { k: "One sign short", v: String(res.near), d: "worth a look", state: res.near ? "warn" : "good" }]));
      const g = field(res); el.append(TK.ui.card("People get answers, machines do not", g, { svg: g, png: "grey_route_field", src: "red corner: beyond both of your first limits" }));
      const show = res.hit.length ? res.hit : res.list.slice(0, 10), tb = TK.h("table", TK.h("thead", TK.h("tr", ["Sender", "Messages"].concat(SIGNS.map((x) => x[1]), ["Hours of the day"]).map((x) => TK.h("th", x)))), TK.h("tbody", show.slice(0, 30).map((x) => TK.h("tr", TK.h("td.id", `${x.who}, ends ${x.end}`), TK.h("td.n", TK.fmt(x.n)), SIGNS.map((q, i) => TK.h("td", x.signs[i] ? TK.h("span.pill.red", val(x, i)) : val(x, i))), TK.h("td", { html: hours(x, x.flag ? "var(--red)" : "var(--navy)") })))));
      el.append(TK.ui.card(res.hit.length ? "The listed senders and their signs" : "The closest senders", TK.h("div.tbl", tb), { note: "A red value is beyond your limit. Numbers are masked; the row where each sender first appears in your file is in the export, so you can find it on your own copy." }));
    },
    deliver: [
      { name: "Grey_route_report", fmt: ["pdf", "docx"], desc: "The picture, the listed senders with masked numbers and the revenue missed.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Business SMS on the person to person route", subtitle: `${res.hit.length} senders, ${cash(res.lost)} missed`, meta: TK.reportMeta(ctx), blocks: [{ h: "Recipients against replies" }, { svg: field(res), caption: "Circle size: messages sent" }, { h: "Listed senders" }, { table: { headers: ["Sender", "Ends", "Messages"].concat(SIGNS.map((x) => x[1]), "Signs"), rows: res.hit.slice(0, 40).map((x) => [x.who, x.end, x.n].concat(SIGNS.map((q, i) => val(x, i)), x.score)) } }] }, fmt) },
      { name: "Sender_scores", fmt: ["csv", "xlsx"], desc: "Every judged sender with its five figures, its score and the row in your file where it first appears.", make: (res, fmt) => { const h = ["sender_masked", "ends_with", "file", "first_row", "messages", "delivered", "recipients", "reply_share", "same_text_share", "hours_active", "delivery_share", "signs", "listed"], r = res.list.map((x) => [x.who, x.end, x.file, x.row, x.n, x.ok, x.fan, x.reply, x.same, x.hours, x.deliv, x.score, x.flag ? "yes" : "no"]); return fmt === "csv" ? TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Senders", headers: h, rows: r }]); } },
    ],
    money: { terms: [{ id: "v", label: "Missed in this log", auto: (r) => r.lost }, { id: "k", label: "Logs like this in a year", ph: "e.g. 365" }, { id: "s", label: "Share that would move to a paid route", ph: "e.g. 0.5" }], ops: ["×", "×"], expr: "v*k*s", result: "A2P revenue won back in a year", unit: "RWF" },
    tech: ["A weekly list of senders for the firewall team to review", "Evidence for a partner whose link carries business traffic at the lower price", "Tuning firewall limits on your own traffic before they block anybody"],
  });
})();
