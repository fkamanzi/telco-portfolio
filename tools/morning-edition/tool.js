/* PT-01 Morning Edition */
(function () {
  const MIN = 60000, H = 3600000, D = 24 * H, CAP = 20;   // one KPI gives at most 20 points, so a KPI that never moves cannot drown the rest
  const nice = (k) => String(k).replace(/_pct$|_percent$/i, " (%)").replace(/_mbps$/i, " (Mbps)").replace(/_ms$/i, " (ms)").replace(/_/g, " ").replace(/^dl\b/i, "download").replace(/^./, (c) => c.toUpperCase());
  /* sample: five Tuesday nights of 36 made-up sites */
  function sample() {
    const r = TK.rng(5101), al = ["site,alarm_name,severity,raised_time,cleared_time"], kp = ["time,site,availability_pct,drop_rate_pct,dl_mbps"], ch = ["change_id,time,site,description"], f = (t) => TK.fmtTime(t, { noZone: true });
    const last = Date.UTC(2026, 10, 17, 20), S = TK.range(36).map((i) => ({ id: "S" + (101 + i), drop: 0.4 + r() * 0.5, dl: 14 + r() * 16 }));
    const A = (s, n, sev, a, m) => al.push([s, n, sev, f(a), m === null ? "" : f(a + m * MIN)].join(","));
    for (let w = 4; w >= 0; w--) {
      const t0 = last - w * 7 * D;
      S.forEach((s) => {
        const nd = r.norm(0, 0.05), nl = r.norm(0, 0.6);
        for (let h = 0; h < 10; h++) {
          let av = 100 - (r() < 0.03 ? r() * 0.8 : 0), dr = Math.max(0.05, s.drop + nd + r.norm(0, 0.08)), dl = s.dl * (1 + 0.04 * h) + nl + r.norm(0, 0.8);
          if (!w && s.id === "S114" && h >= 4 && h <= 6) { av = [83.3, 0, 91.7][h - 4]; dr += 0.7; }
          if (!w && s.id === "S122" && h >= 4) dr += 1.7 + r() * 0.3;
          if (!w && s.id === "S107" && h >= 5) dl *= 0.38;
          if (!w && s.id === "S110" && h >= 2) dl *= 0.72;
          if (!w && s.id === "S103" && h >= 6) dr += 0.7;
          kp.push([f(t0 + h * H), s.id, av.toFixed(2), dr.toFixed(3), dl.toFixed(2)].join(","));
        }
        if (r() < 0.22) A(s.id, r.pick(["Temperature high", "Fan speed low", "Clock reference changed"]), "minor", t0 + r() * 9 * H, 5 + r() * 50);
        if (r() < 0.05 && s.id !== "S118") A(s.id, "Link errors above limit", "major", t0 + r() * 8 * H, 5 + r() * 20);
      });
      A("S131", "Battery on discharge", "major", t0 + 2.5 * H + r() * 20 * MIN, 70 + r() * 15);           // every Tuesday: not news
      if (w) A("S118", "Radio unit temperature high", "major", t0 + 1 * H + r() * 3 * H, 60 + r() * 40);   // stopped after a repair
    }
    A("S114", "Mains failure", "major", last + 2 * H + 40 * MIN, 205); A("S114", "Site down", "critical", last + 4 * H + 50 * MIN, 75);
    A("S107", "Link errors above limit", "major", last + 5 * H + 4 * MIN, null); A("S126", "Door open", "minor", last + 7 * H, null);
    [["CHG-2201", 1.5, "S109", "Software update of the site router"], ["CHG-2204", 3.5, "S122", "Handover offsets loaded from the new template"], ["CHG-2207", 4, "S133", "Antenna tilt changed by remote control"]].forEach(([i, h, s, d]) => ch.push([i, f(last + h * H), s, d].join(",")));
    return { alarms: [{ name: "alarms_tuesday_nights.csv", data: al.join("\n") }], kpis: [{ name: "kpi_hourly_tuesday_nights.csv", data: kp.join("\n") }], changes: [{ name: "changes_last_night.csv", data: ch.join("\n") }] };
  }
  const siteIx = (t) => t.idx([/^(site|node|ne|object)([ _]?(id|name))?$/i, /site|node|object|element/i]);
  async function run(ctx) {
    const o = ctx.opts, off = TK.time.defaultOffset * MIN;
    ctx.step(0, "run");
    if (!ctx.files.alarms.length || !ctx.files.kpis.length) ctx.fail("The alarm history and the hourly KPIs are both needed.", [{ what: "Alarm history", how: "One row per alarm: site, alarm name, severity, raised time, cleared time. It must cover last night and the same night of earlier weeks." }, { what: "Hourly KPIs", how: "One row per site and hour: time, site, then one column per KPI, for the same nights." }]);
    const alarms = [], kr = [], kpis = [];
    for (const f of ctx.files.alarms) {
      const t = await f.table(), i = { s: siteIx(t), n: t.idx([/alarm.*(name|text)|problem|description|^alarm$/i]), v: t.idx([/sever|priority/i]), a: t.idx([/rais|occur|start|^time/i]), b: t.idx([/clear|ceas|end|recover/i]) };
      if (i.s < 0 || i.a < 0 || i.n < 0 || i.v < 0) ctx.fail(`${f.name} lacks a site, alarm name, severity or raised time column.`, [{ what: "Columns", how: "Name them site, alarm_name, severity, raised_time and cleared_time. Found: " + t.headers.join(", ") }]);
      t.rows.forEach((x) => { const a = TK.parseTime(x[i.a]); if (Number.isFinite(a)) alarms.push({ site: String(x[i.s]).trim(), name: String(x[i.n]).trim(), sev: String(x[i.v]).trim().toLowerCase(), a, b: i.b < 0 ? NaN : TK.parseTime(x[i.b]) }); });
    }
    for (const f of ctx.files.kpis) {
      const t = await f.table(), s = siteIx(t), a = t.idx([/^(time|date|hour|timestamp|period)/i, /time/i]);
      const ks = t.headers.map((h, i) => [h, i]).filter(([h, i]) => i !== s && i !== a && t.rows.slice(0, 50).some((r) => Number.isFinite(TK.num(r[i]))));
      if (s < 0 || a < 0 || !ks.length) ctx.fail(`${f.name} lacks a time, a site or a KPI column.`, [{ what: "Columns", how: "time, site, then KPI columns with numbers. Found: " + t.headers.join(", ") }]);
      ks.forEach(([h]) => { if (!kpis.includes(h)) kpis.push(h); });
      t.rows.forEach((x) => { const tt = TK.parseTime(x[a]); if (Number.isFinite(tt)) kr.push({ t: tt, site: String(x[s]).trim(), v: Object.fromEntries(ks.map(([h, i]) => [h, TK.num(x[i])])) }); });
    }
    if (!alarms.length || !kr.length) ctx.fail("No row with a readable time was found.", [{ what: "Times", how: "Write them like 2026-11-17 22:40." }]);
    /* last night, and the same night one to eight weeks earlier where the files hold it */
    const day = o.day ? TK.parseTime(o.day, { offset: 0 }) : Math.floor((kr.reduce((m, x) => Math.max(m, x.t), 0) + off) / D) * D;
    if (!Number.isFinite(day)) ctx.fail("The morning of the edition is not a date.", [{ what: "Morning of the edition", how: "Write it like 2026-11-18, or leave it empty for the last day in the KPI file." }]);
    const to = day - off + o.to * H, from = day - off + o.from * H - (o.from >= o.to ? D : 0), nights = [];
    const kIn = (a, b) => kr.filter((x) => x.t >= a && x.t < b);
    for (let w = 1; w <= 8; w++) { const s = w * 7 * D; if (kIn(from - s, to - s).length) nights.push(s); }
    const now = kIn(from, to);
    if (!now.length) ctx.fail(`The KPI file has no hour between ${TK.fmtTime(from + off, { noZone: true })} and ${TK.fmtTime(to + off, { noZone: true })}.`, [{ what: "Morning of the edition", how: "Set the date and the hours of the night that your files cover." }]);
    if (nights.length < 2) ctx.fail(`Only ${nights.length} earlier night of the same weekday found; two are needed to know what is usual.`, [{ what: "Baseline", how: "Export the same weekday for the last three or four weeks as well." }]);
    ctx.step(0, "ok", `${TK.fmt(alarms.length)} alarms, ${TK.fmt(kr.length)} site hours, ${nights.length} earlier nights of the same weekday`);
    const worseUp = o.up.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean), dir = Object.fromEntries(kpis.map((k) => [k, worseUp.some((u) => k.toLowerCase().includes(u)) ? 1 : -1]));
    const counts = o.sev.split(/[,;]/).map((x) => x.trim().toLowerCase()).filter(Boolean), sites = TK.uniq(kr.map((x) => x.site).concat(alarms.map((x) => x.site))).sort();
    /* minutes under a counted alarm: overlaps counted once */
    const minutes = (shift) => {
      const a0 = from - shift, b0 = to - shift, m = new Map();
      TK.groupBy(alarms.filter((e) => counts.includes(e.sev) && e.a < b0 && !(e.b <= a0)), (e) => e.site).forEach((es, s) => {
        let tot = 0, end = -Infinity; TK.sortBy(es, (e) => e.a).forEach((e) => { const a = Math.max(e.a, a0, end), b = Math.min(Number.isFinite(e.b) ? e.b : shift ? e.a : b0, b0); if (b > a) { tot += b - a; end = b; } });
        m.set(s, tot / MIN);
      });
      return m;
    };
    const mNow = minutes(0), mOld = nights.map(minutes), avg = (rows) => { const m = new Map(); TK.groupBy(rows, (x) => x.site).forEach((xs, s) => m.set(s, Object.fromEntries(kpis.map((k) => [k, TK.mean(xs.map((x) => x.v[k]))])))); return m; };
    const kNow = avg(now), kOld = nights.map((s) => avg(kIn(from - s, to - s))), base = {}, spread = {};
    kpis.forEach((k) => {   // the usual swing of a KPI: night-to-night spread around each site's own mean, all sites together
      let ss = 0, df = 0; sites.forEach((s) => { const v = kOld.map((m) => (m.get(s) || {})[k]).filter(Number.isFinite); if (v.length < 2) return; const mu = TK.mean(v); (base[s] = base[s] || {})[k] = mu; v.forEach((x) => { ss += (x - mu) ** 2; }); df += v.length - 1; });
      spread[k] = df ? Math.sqrt(ss / df) : NaN;
    });
    ctx.step(1, "ok", `usual level and usual swing worked out for ${kpis.length} KPIs on ${sites.length} sites`);
    const changes = [];
    for (const f of ctx.files.changes) {
      const t = await f.table(), s = siteIx(t), a = t.idx([/time|date|start/i]), d = t.idx([/desc|summary|title|what|type/i]), id = t.idx([/^(change[ _]?)?(id|no|number|ref)/i, /id$/i]);
      if (s < 0 || a < 0) ctx.fail(`${f.name} lacks a site or a time column.`, [{ what: "Columns", how: "change_id, time, site, description" }]);
      t.rows.forEach((x) => { const tt = TK.parseTime(x[a]); if (tt >= from && tt < to) changes.push({ id: id < 0 ? "" : String(x[id]), t: tt, site: String(x[s]).trim(), text: d < 0 ? "" : TK.mask.text(String(x[d])) }); });
    }
    const alBy = TK.groupBy(alarms, (e) => e.site), all = sites.map((s) => {
      const m = mNow.get(s) || 0, u = TK.mean(mOld.map((x) => x.get(s) || 0)), extra = Math.max(0, m - u);
      const ks = kpis.map((k) => { const x = (kNow.get(s) || {})[k], b = (base[s] || {})[k]; return { k, x, b, sw: spread[k] > 0 ? (dir[k] * (x - b)) / spread[k] : NaN }; }).filter((q) => Number.isFinite(q.sw)).sort((p, q) => q.sw - p.sw);
      const worst = ks[0] && ks[0].sw > 0 ? ks[0] : null, pts = (worst ? Math.min(CAP, worst.sw) : 0) + extra / o.per;
      return { site: s, m, u, extra, ks, worst, pts, al: (alBy.get(s) || []).filter((e) => e.a < to && !(e.b <= from) && (Number.isFinite(e.b) || e.a >= from)).sort((p, q) => counts.includes(q.sev) - counts.includes(p.sev) || (q.b || to) - q.a - (p.b || to) + p.a), ch: changes.filter((c) => c.site === s) };
    });
    const stories = TK.sortBy(all.filter((s) => s.pts >= o.min), (s) => s.pts, true);
    const nAl = alarms.filter((e) => e.a >= from && e.a < to), nU = TK.mean(nights.map((s) => alarms.filter((e) => e.a >= from - s && e.a < to - s).length));
    const old = new Set(alarms.filter((e) => e.a < from).map((e) => e.name)), fresh = TK.uniq(nAl.map((e) => e.name)).filter((n) => !old.has(n));
    const open = TK.sortBy(alarms.filter((e) => e.a < to && e.a >= from - 7 * D && !Number.isFinite(e.b)), (e) => e.a);
    const better = TK.sortBy(all.filter((s) => s.u >= 30 && s.m === 0), (s) => s.u, true);
    ctx.step(2, stories.length ? "warn" : "ok", `${stories.length} of ${sites.length} sites are worth a story`); ctx.step(3, "ok", `${changes.length} changes and ${open.length} open alarms added to the page`);
    const hourly = (s, k) => TK.range(Math.round((to - from) / H)).map((h) => { const at = (sh) => TK.mean(kr.filter((x) => x.site === s && x.t >= from - sh + h * H && x.t < from - sh + (h + 1) * H).map((x) => x.v[k])); return { h: from + h * H, x: at(0), b: TK.mean(nights.map(at)) }; });
    stories.slice(0, 12).forEach((s) => { s.hr = hourly(s.site, (s.worst || s.ks[0] || { k: kpis[0] }).k); s.hk = (s.worst || s.ks[0] || { k: kpis[0] }).k; });
    return { stories, all, sites: sites.length, nights: nights.length, from, to, off, day, counts, nAl: nAl.length, nU, fresh, open, better, changes, dir, min: o.min, per: o.per };
  }
  const tm = (res, t) => TK.fmtTime(t + res.off, { timeOnly: true });
  const dur = (m) => (m < 60 ? `${Math.round(m)}\u00a0min` : `${Math.floor(Math.round(m) / 60)}\u00a0h\u00a0${String(Math.round(m) % 60).padStart(2, "0")}\u00a0min`);
  const num = (v) => TK.fmt(v, Math.abs(v) >= 100 ? 0 : Math.abs(v) >= 10 ? 1 : 2);
  const longest = (res, s) => TK.sortBy(s.al.filter((e) => res.counts.includes(e.sev)), (e) => (res.counts.length - res.counts.indexOf(e.sev)) * 1e9 + Math.min(e.b || res.to, res.to) - Math.max(e.a, res.from), true)[0];   // gravest first, then longest
  function head(res, s) {
    const a = longest(res, s), byAlarm = !s.worst || s.extra / res.per >= res.min;
    if (a && byAlarm) return `${a.name} at ${s.site}, ${dur(s.m)} under alarm`;
    const w = s.worst; return `${s.site}: ${nice(w.k).replace(/^./, (c) => c.toLowerCase())} ${res.dir[w.k] > 0 ? "up" : "down"} to ${num(w.x)} from ${num(w.b)}`;
  }
  const evidence = (res, s) => s.al.slice(0, 3).map((e) => `${e.name} (${e.sev || "no severity"}), ${tm(res, Math.max(e.a, res.from))} ${Number.isFinite(e.b) && e.b < res.to ? `to ${tm(res, e.b)}` : "and still open"}`)
    .concat(s.ks.filter((q) => q.sw >= res.min).slice(0, 3).map((q) => `${nice(q.k)} averaged ${num(q.x)}; usual ${num(q.b)}, so ${num(q.sw)} usual swings worse`), s.ch.map((c) => `Change ${c.id} at ${tm(res, c.t)}: ${c.text}`));
  /* the lead picture: the night hour by hour against the usual night, alarms as bars under it */
  function nightSvg(res, s) {
    const w = 920, h = 250, L = 52, R = 14, T = 30, B = 178, X = (t) => L + ((w - L - R) * (t - res.from)) / (res.to - res.from), v = s.hr.flatMap((q) => [q.x, q.b]).filter(Number.isFinite), nk = TK.viz.nice(Math.min(...v), Math.max(...v), 3), Y = (q) => B - ((B - T) * (q - nk.lo)) / (nk.hi - nk.lo);
    let g = `<text x="${L}" y="14" class="vl">${TK.esc(nice(s.hk))} at ${TK.esc(s.site)}</text><line x1="${w - 330}" x2="${w - 306}" y1="10" y2="10" stroke="var(--red)" stroke-width="3"/><text x="${w - 300}" y="14" class="vs">last night</text><line x1="${w - 220}" x2="${w - 196}" y1="10" y2="10" stroke="var(--muted)" stroke-width="2" stroke-dasharray="5 4"/><text x="${w - 190}" y="14" class="vs">usual, ${res.nights} earlier weeks</text>`;
    nk.ticks.forEach((t) => { g += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 7}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)}</text>`; });
    const path = (k) => { let d = ""; s.hr.forEach((q) => { if (Number.isFinite(q[k])) d += `${d ? "L" : "M"}${X(q.h + H / 2).toFixed(1)},${Y(q[k]).toFixed(1)}`; }); return d; };
    g += `<path d="${path("b")}" fill="none" stroke="var(--muted)" stroke-width="2" stroke-dasharray="5 4"/><path d="${path("x")}" fill="none" stroke="var(--red)" stroke-width="3.2" stroke-linejoin="round"/>`;
    s.hr.forEach((q) => { if (Number.isFinite(q.x)) g += `<circle cx="${X(q.h + H / 2).toFixed(1)}" cy="${Y(q.x).toFixed(1)}" r="3.5" fill="var(--red)"/>`; });
    s.ch.slice(0, 2).forEach((c) => { const x = X(c.t); g += `<line x1="${x}" x2="${x}" y1="${T - 6}" y2="${B}" stroke="var(--purple)" stroke-width="2" stroke-dasharray="3 3"/><text x="${x + (x > w - 180 ? -6 : 6)}" y="${T + 6}" class="vs" text-anchor="${x > w - 180 ? "end" : "start"}" fill="var(--purple)">change ${TK.esc(c.id)}</text>`; });
    s.al.slice(0, 2).forEach((e, i) => { const a = X(Math.max(e.a, res.from)), b = X(Math.min(e.b || res.to, res.to)), y = B + 8 + i * 22, lt = TK.viz.fit(e.name, 12, false, 230), right = b + 10 + TK.viz.tw(lt, 12) > w; g += `<rect x="${a.toFixed(1)}" y="${y}" width="${Math.max(4, b - a).toFixed(1)}" height="14" rx="3" fill="${res.counts.includes(e.sev) ? "var(--amber)" : "var(--line)"}"/><text x="${right ? a - 6 : b + 6}" y="${y + 12}" text-anchor="${right ? "end" : "start"}" class="vs">${TK.esc(lt)}</text>`; });
    s.hr.forEach((q) => { g += `<text x="${X(q.h)}" y="${h - 8}" text-anchor="middle" class="vs">${tm(res, q.h)}</text>`; });
    return TK.viz.svg(w, h, g);
  }
  function page(res) {
    const h = TK.h, [lead, ...rest] = res.stories, box = h("div.pt1");
    box.append(h("div.pt1-mast", h("span", `${res.nights} earlier nights compared`), h("strong", "The Morning Edition"), h("span", `${new Date(res.day).toUTCString().slice(0, 16)}`)));
    const leadEl = h("div.pt1-lead"), draw = (s) => { leadEl.innerHTML = ""; leadEl.append(h("h4", head(res, s)), h("div.vizbox", { html: nightSvg(res, s) }), h("ul", evidence(res, s).map((x) => h("li", x)))); };
    if (lead) draw(lead); else leadEl.append(h("h4", "A quiet night"), h("p", `No site moved more than ${num(res.min)} points away from its usual ${TK.fmtTime(res.from + res.off, { noZone: true }).slice(0, 10) ? "night" : ""}.`));
    const col = (t, items, none) => h("div", h("h5", t), items.length ? items : h("p.none", none));
    box.append(leadEl, h("div.pt1-cols",
      col("Also in the news", rest.slice(0, 5).map((s) => h("button.pt1-st", { type: "button", onclick: () => draw(s) }, h("b", head(res, s)), h("span", evidence(res, s).find((x) => (head(res, s).startsWith(s.site) ? /swings/.test(x) : true)) || ""))), "Nothing else passed your bar."),
      col("What changed", res.changes.slice(0, 7).map((c) => { const st = res.stories.find((s) => s.site === c.site); return h("p", h("b", `${tm(res, c.t)} ${c.site}`), ` ${c.text}. `, h("i", st ? "This site is in the news: check the change first." : "No story at this site.")); }), "No change was recorded in the night."),
      col("Still open", res.open.slice(0, 7).map((e) => h("p", h("b", e.site), ` ${e.name}, open ${dur((res.to - e.a) / MIN)} at the close of the page.`)), "Every alarm of the night has cleared.")));
    const s = res.stories.length && rest.length ? h("p.pt1-back", h("button.pt1-link", { type: "button", onclick: () => draw(lead) }, "Back to the lead story")) : null; if (s) box.append(s);
    return box;
  }
  const rows = (res) => res.stories.map((s, i) => [i + 1, s.site, head(res, s), Math.round(s.pts * 10) / 10, Math.round(s.m), Math.round(s.u), s.worst ? nice(s.worst.k) : "", s.worst ? Math.round(s.worst.sw * 10) / 10 : ""]);
  TK.tool({
    code: "PT-01", name: "Morning Edition", cat: "Daily patrol",
    css: `.pt1{border:1.5px solid var(--ink);background:var(--panel);padding:16px clamp(12px,2.4vw,26px) 18px;margin:0 0 16px;min-width:0}.pt1-mast{display:flex;flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 14px;border-bottom:4px double var(--ink);padding-bottom:8px;font-size:13px;color:var(--muted)}.pt1-mast strong{font:800 clamp(25px,4.4vw,42px)/1.05 Georgia,"Times New Roman",serif;color:var(--ink)}.pt1-lead{padding:14px 0;border-bottom:1.5px solid var(--ink)}.pt1-lead h4{font:800 clamp(22px,3.4vw,34px)/1.12 Georgia,"Times New Roman",serif;margin:0 0 12px;text-wrap:balance}.pt1-lead ul{margin:10px 0 0;padding-left:18px;font-size:15px;columns:2 300px;column-gap:28px}.pt1-lead li{break-inside:avoid;margin:0 0 4px}.pt1-cols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,240px),1fr));gap:0 26px;padding-top:12px}.pt1-cols>div{min-width:0}.pt1-cols h5{font:700 17px Georgia,"Times New Roman",serif;margin:0 0 6px;border-bottom:1px solid var(--line);padding-bottom:5px}.pt1-cols p{font-size:14.5px;margin:0 0 9px}.pt1-cols i{color:var(--muted)}.pt1-st{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--line);background:none;padding:8px 0;min-height:44px;cursor:pointer}.pt1-st:hover b{color:var(--accent)}.pt1-st span{display:block;font-size:13.5px;color:var(--muted)}.pt1-back{margin:8px 0 0}.pt1-link{border:0;background:none;color:var(--accent);text-decoration:underline;cursor:pointer;min-height:44px;padding:0}`,
    value: "Compares last night's alarms, KPIs and changes with the same weekday of earlier weeks and lays the result out as a front page, worst site first.",
    who: "For the shift lead who has to say at 08:00 what happened and what matters.",
    intro: "Load the alarm history and the hourly KPIs for last night and for the same night of two or more earlier weeks. Changes are optional, but they often explain the lead story.",
    inputs: [
      { id: "alarms", name: "Alarm history", get: "fault management export", fmt: "CSV or Excel: site, alarm name, severity, raised time, cleared time", accept: ".csv,.xlsx,.txt" },
      { id: "kpis", name: "Hourly KPIs", get: "performance management export", fmt: "CSV or Excel: time, site, then one column per KPI", accept: ".csv,.xlsx,.txt" },
      { id: "changes", name: "Changes", get: "change calendar", fmt: "CSV or Excel: change id, time, site, description", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "day", name: "Morning of the edition", get: "", fmt: "Leave it empty to use the last day in the KPI file.", field: { type: "text", value: "2026-11-18", sample: true, placeholder: "2026-11-18" } },
      { id: "from", name: "Night starts at", get: "", fmt: "Full hour, evening before.", field: { value: 20, min: 0, max: 23, step: 1, unit: "h", sample: true } },
      { id: "to", name: "Night ends at", get: "", fmt: "Full hour, morning of the edition.", field: { value: 6, min: 1, max: 24, step: 1, unit: "h", sample: true } },
      { id: "up", name: "KPIs where higher is worse", get: "", fmt: "Words found in the column name. For every other KPI, lower is worse.", field: { type: "text", value: "drop, fail, loss, latency, block", sample: true } },
      { id: "sev", name: "Severities that count", get: "", fmt: "Their minutes add points; other alarms are only shown.", field: { type: "text", value: "critical, major", sample: true } },
      { id: "per", name: "Alarm minutes for one point", get: "", fmt: "Minutes above the usual night that weigh as much as one usual KPI swing.", field: { value: 20, min: 1, step: "any", unit: "min", sample: true } },
      { id: "min", name: "Points needed for a story", get: "", fmt: "Raise it for a shorter page.", field: { value: 4, min: 0.5, step: "any", sample: true } },
    ],
    steps: ["Read the nights", "Work out what is usual", "Rank the sites", "Lay out the page"],
    miss: "With fewer than two earlier nights of the same weekday the page is not printed, because nothing could be called unusual.",
    limits: ["Night averages give each hour the same weight, whatever the traffic.", "A change at the same site is shown next to the story; it is a place to look, not a proven cause.", "Public holidays and big events are not known to the tool: compare those nights by hand."],
    sources: ["The usual swing is the pooled standard deviation of the earlier nights around each site's own average; points are swings of the worst KPI (20 at most) plus extra alarm minutes divided by your setting."],
    seo: "Turn last night's alarms, hourly KPIs and changes into one ranked front page, compared with the same weekday of earlier weeks.",
    sample, run,
    facts: (r) => ({ stories: r.stories.length, order: r.stories.map((s) => s.site).join(" "), lead_points: r.stories.length ? r.stories[0].pts : 0, lead_minutes: r.stories.length ? r.stories[0].m : 0, alarms_night: r.nAl, alarms_usual: r.nU, open: r.open.map((e) => e.site).sort().join(" "), better: r.better.map((s) => s.site).sort().join(" "), changes: r.changes.length }),
    verdict: (r) => (r.stories.length ? `<b>${r.stories.length} of ${r.sites} sites</b> had an unusual night. The lead: <b>${head(r, r.stories[0])}</b>.${r.stories[0].ch.length ? ` A change was made there at ${tm(r, r.stories[0].ch[0].t)}.` : ""} ${r.open.length ? `${r.open.length} alarm${r.open.length === 1 ? " is" : "s are"} still open.` : "Nothing is left open."}` : `A usual night on all ${r.sites} sites: ${r.nAl} alarms against ${TK.fmt(r.nU, 1)} on the same weekday before.`),
    render(res, el) {
      const ch = res.changes.filter((c) => res.stories.some((s) => s.site === c.site)).length;
      el.append(TK.ui.tiles([{ k: "Sites in the news", v: String(res.stories.length), d: `of ${res.sites} sites`, state: res.stories.length ? "bad" : "good" }, { k: "Alarms last night", v: TK.fmt(res.nAl), d: `${TK.fmt(res.nU, 1)} on a usual night`, state: res.nAl > res.nU * 1.25 ? "warn" : "good" }, { k: "Still open", v: String(res.open.length), d: res.open.length ? `oldest at ${res.open[0].site}` : "all cleared", state: res.open.length ? "warn" : "good" }, { k: "Changes at a site in the news", v: String(ch), d: `of ${res.changes.length} in the night`, state: ch ? "warn" : "good" }]));
      el.append(page(res));
      if (res.stories.length) el.append(TK.ui.card("How the stories were ranked", TK.ui.table(["Rank", "Site", "Headline", "Points", "Alarm minutes", "Usual minutes", "Worst KPI", "Usual swings"], rows(res), { max: 20, dec: 1 }), { note: `Points = usual swings of the worst KPI, ${CAP} at most, + extra alarm minutes ÷ ${num(res.per)}. ${res.fresh.length ? `Alarm names not seen on any earlier night: ${res.fresh.join(", ")}.` : "Every alarm name of the night was seen before."}` }));
      if (res.better.length) el.append(TK.ui.card("Good news", TK.ui.findings(res.better.slice(0, 6).map((s) => ({ tone: "green", t: `${s.site} had no counted alarm last night`, x: `It usually spends ${dur(s.u)} of this night under alarm.` })))));
    },
    deliver: [
      { name: "Morning_page", fmt: ["pdf", "docx"], desc: "The front page as a document: lead story with its picture, other stories, changes and open alarms.", make: (res, fmt, ctx) => TK.makeDoc({ title: "The Morning Edition", subtitle: res.stories.length ? head(res, res.stories[0]) : "A usual night", meta: TK.reportMeta(ctx), blocks: (res.stories.length ? [{ h: head(res, res.stories[0]) }, { svg: nightSvg(res, res.stories[0]), caption: "Last night against the usual night" }, { bullets: evidence(res, res.stories[0]) }] : [{ p: "No site passed the bar for a story." }]).concat(res.stories.slice(1, 9).flatMap((s) => [{ h: head(res, s), level: 2 }, { bullets: evidence(res, s) }]), [{ h: "What changed" }, res.changes.length ? { bullets: res.changes.map((c) => `${tm(res, c.t)} ${c.site} ${c.id}: ${c.text}`) } : { p: "No change was recorded in the night." }, { h: "Still open" }, res.open.length ? { bullets: res.open.slice(0, 30).map((e) => `${e.site}: ${e.name}, open ${dur((res.to - e.a) / MIN)}`) } : { p: "Every alarm of the night has cleared." }]) }, fmt) },
      { name: "Story_list", fmt: ["csv", "xlsx"], desc: "Every ranked site with its points, alarm minutes and worst KPI.", make: (res, fmt) => { const h = ["rank", "site", "headline", "points", "alarm_minutes", "usual_alarm_minutes", "worst_kpi", "usual_swings"]; return fmt === "csv" ? TK.csv.stringify(h, rows(res)) : TK.xlsx.write([{ name: "Stories", headers: h, rows: rows(res) }]); } },
    ],
    money: { terms: [{ id: "a", label: "Minutes to write the morning report by hand", ph: "e.g. 45" }, { id: "b", label: "Mornings in a year", ph: "e.g. 365" }, { id: "c", label: "Cost of one engineer minute", unit: "your currency", ph: "your figure" }], ops: ["×", "×"], expr: "a*b*c", result: "Reporting cost in a year" },
    tech: ["The 08:00 handover: the same page every day, in the same order", "Spotting a site that got worse without raising a critical alarm", "Keeping weekly repeats, such as a planned battery test, out of the headlines"],
  });
})();
