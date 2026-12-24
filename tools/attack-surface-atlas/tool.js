/* CYB-01 Attack Surface Atlas */
(function () {
  const DAY = 864e5, CLEAR = /^(telnet|ftp|tftp|http|snmpv?1|snmpv?2c?|rlogin|rsh)$/i;   // carry no encryption of their own
  const day = (v) => { const s = String(v ?? "").trim(), m = /^(\d{4})-(\d\d?)-(\d\d?)/.exec(s); if (m) return Date.UTC(+m[1], m[2] - 1, +m[3]); const n = Number(s); if (n > 20000 && n < 80000) return Math.floor(n - 25569) * DAY; const t = TK.parseTime(s, { offset: 0 }); return Number.isFinite(t) ? Math.floor(t / DAY) * DAY : NaN; };
  const iso = (t) => TK.fmtTime(t, { dateOnly: true });
  const LEVEL = ["Internet", "Partners", "Inside only", "Not stated"];
  const level = (s) => (/^(internet|public|external|outside|yes|world)/i.test(s) ? 0 : /partner|roam|ipx|interconnect|supplier|vendor/i.test(s) ? 1 : /^(internal|inside|private|no|none|local|isolated)/i.test(s) ? 2 : 3);
  /* sample: a made-up inventory of an operator's nodes, one row per open service */
  function sample() {
    const r = TK.rng(9101), T = Date.UTC(2026, 10, 30), H = "asset,exposure,zone,owner,protocol,last_patched", now = [H], old = [H];
    const Z = [["Public web", 13, [0, 0, 0, 2], ["HTTPS", "HTTPS", "SSH"], "Digital channels"], ["Roaming edge", 12, [1, 1, 1, 2], ["Diameter", "GTP-C", "SIP", "DNS"], "Roaming team"], ["Management", 20, [2], ["SSH", "HTTPS", "SNMPv3"], "O&M centre"], ["Core signalling", 18, [2, 2, 2, 1], ["Diameter", "SCTP", "SSH"], "Core network"], ["Packet core", 16, [2], ["GTP-C", "PFCP", "SSH"], "Core network"], ["Charging", 12, [2, 2, 2, 2, 1], ["HTTPS", "SFTP"], "Billing"], ["Cloud platform", 19, [2, 2, 2, 2, 2, 0], ["HTTPS", "SSH"], "Cloud team"], ["Offices", 14, [2, 2, 2, 2, 0], ["HTTPS", "RDP", "SMB"], "IT service desk"], ["Lab", 9, [2], ["SSH", "HTTPS"], "Test team"]];
    Z.forEach(([z, n, ex, pr, own], zi) => {
      for (let i = 1; i <= n; i++) {
        const a = z.split(" ").map((w) => w.slice(0, 3).toUpperCase()).join("-") + "-" + String(i).padStart(2, "0"); let e = ["internet", "partner", "internal"][r.pick(ex)], o = r() < 0.05 ? "" : own, p = T - r.int(6, 84) * DAY;
        if (r() < 0.09) p -= r.int(40, 260) * DAY;
        const k = 1 + (r() < 0.35 ? 1 : 0), ps = TK.uniq(TK.range(k).map(() => r.pick(pr)));
        if (z === "Lab" && i === 4) { e = "internet"; o = ""; p = T - 412 * DAY; ps[0] = "HTTP"; }              // a test machine opened to the internet and forgotten
        if (z === "Management" && i === 7) { e = "internet"; p = T - 203 * DAY; ps[0] = "SSH"; }                // a jump host reachable from anywhere
        if (z === "Roaming edge" && i === 3) { ps[0] = "Telnet"; e = "partner"; }
        if (z === "Offices" && i === 9) e = "";
        const oldE = (z === "Lab" && i === 4) || (z === "Management" && i === 7) ? "internal" : z === "Cloud platform" && i === 5 ? "internet" : e;
        ps.forEach((q) => { const w = (x, pt) => [a, x, z, o, q, iso(pt)].join(","); now.push(w(e, p)); if (!(zi === 6 && i > 16)) old.push(w(oldE, p - r.int(0, 60) * DAY)); });
      }
    });
    old.push("PUB-WEB-99,internet,Public web,Digital channels,HTTPS,2026-07-14");
    return { assets: [{ name: "asset_list_30_november.csv", data: now.join("\n") }], before: [{ name: "asset_list_31_august.csv", data: old.join("\n") }] };
  }
  async function load(ctx, id) {
    const m = new Map();
    for (const f of ctx.files[id] || []) {
      const t = await f.table(), ix = { a: t.idx([/^(asset|host|node|name|system)/i]), e: t.idx([/expos|reach|facing/i]), z: t.idx([/zone|segment|network/i]), o: t.idx([/owner|team/i]), p: t.idx([/protocol|service|port/i]), d: t.idx([/patch|updated/i]) };
      if (ix.a < 0 || ix.e < 0) ctx.fail(`${f.name} has no asset or exposure column.`, [{ what: "Columns", how: "asset, exposure (internet, partner or internal), zone, owner, protocol, last_patched. One row per open service." }]);
      t.rows.forEach((x) => {
        const g = (k) => (ix[k] < 0 ? "" : String(x[ix[k]] ?? "").trim()), a = g("a"); if (!a) return;
        let n = m.get(a); if (!n) m.set(a, (n = { a, lv: 3, zone: "", owner: "", protos: [], d: NaN, rows: 0 }));
        n.rows++; n.lv = Math.min(n.lv, level(g("e"))); n.zone = n.zone || g("z"); if (!/^(-|n\/?a|none|unknown|tbd)$/i.test(g("o"))) n.owner = n.owner || g("o"); if (g("p") && !n.protos.includes(g("p"))) n.protos.push(g("p"));
        const d = day(g("d")); if (Number.isFinite(d) && !(n.d <= d)) n.d = d;                 // the oldest patch date counts
      });
    }
    return m;
  }
  async function run(ctx) {
    ctx.step(0, "run");
    if (!ctx.files.assets.length) ctx.fail("An asset list is needed.", [{ what: "Asset list", how: "CSV or Excel with asset, exposure, zone, owner, protocol and last_patched, one row per open service." }]);
    const at = day(ctx.opts.at), lim = ctx.opts.limit;
    if (!Number.isFinite(at)) ctx.fail("The date of the check could not be read.", [{ what: "Date of the check", how: "Write it as 2026-11-30." }]);
    if (!(lim > 0)) ctx.fail("The patch age limit is missing.", [{ what: "Oldest patch you accept", how: "A number of days from your own patch policy." }]);
    const m = await load(ctx, "assets"), before = ctx.files.before.length ? await load(ctx, "before") : null, list = [...m.values()];
    if (!list.length) ctx.fail("The asset list has no rows.", [{ what: "Asset list", how: "At least one asset with its exposure." }]);
    list.forEach((n) => {
      n.zone = n.zone || "No zone"; n.age = Number.isFinite(n.d) ? Math.round((at - n.d) / DAY) : NaN; n.out = n.lv < 2; n.clear = n.protos.filter((p) => CLEAR.test(p)); n.why = [];
      if (n.age > lim) n.why.push(`last patched ${TK.fmt(n.age)} days ago`); if (!Number.isFinite(n.age)) n.why.push("no patch date"); if (!n.owner) n.why.push("no owner"); if (n.clear.length) n.why.push(`${n.clear.join(", ")} without encryption`);
      if (before) { const b = before.get(n.a); n.isNew = !b; n.opened = n.out && (!b || b.lv >= 2); if (n.opened) n.why.push(b ? "opened since the last list" : "not on the last list"); }
    });
    const none = list.filter((n) => n.lv === 3), out = list.filter((n) => n.out).sort((a, b) => b.why.length - a.why.length || (b.age || 0) - (a.age || 0) || (a.a < b.a ? -1 : 1));
    ctx.step(0, none.length ? "warn" : "ok", `${list.length} assets from ${TK.sum(list.map((n) => n.rows))} rows${none.length ? `, ${none.length} with no exposure stated` : ""}`);
    const gone = before ? [...before.values()].filter((b) => b.lv < 2 && (!m.has(b.a) || m.get(b.a).lv >= 2)) : [], opened = out.filter((n) => n.opened);
    ctx.step(1, out.some((n) => n.why.length) ? "warn" : "ok", `${out.length} assets reachable from outside, ${out.filter((n) => n.why.length).length} with something to put right`);
    ctx.step(2, before ? (opened.length ? "warn" : "ok") : "warn", before ? `${opened.length} opened and ${gone.length} closed since the last list` : "No earlier list, so change was not worked out");
    const by = (k) => [...TK.groupBy(list, (n) => n[k] || "No owner")].map(([key, xs]) => ({ key, n: xs.length, net: xs.filter((x) => x.lv === 0).length, par: xs.filter((x) => x.lv === 1).length, late: xs.filter((x) => x.out && x.age > lim).length, un: xs.filter((x) => !x.owner).length, xs })).sort((a, b) => b.net + b.par - a.net - a.par || b.n - a.n || (a.key < b.key ? -1 : 1));
    return { list, out, none, opened, gone, before: !!before, zones: by("zone"), owners: by("owner"), at, lim, net: out.filter((n) => n.lv === 0).length, late: out.filter((n) => n.age > lim).length, unOut: out.filter((n) => !n.owner), un: list.filter((n) => !n.owner).length };
  }
  const tone = (n, lim) => (n.age > lim || !Number.isFinite(n.age) ? "var(--red)" : n.clear.length ? "var(--amber)" : "var(--green)");
  /* own picture: a round atlas. Each slice is a zone, the outer ring faces the internet, the middle ring faces partners */
  function atlas(res) {
    const w = 940, h = 640, cx = 330, cy = 318, B = [[226, 258], [168, 218], [44, 160]], tot = TK.sum(res.zones.map((z) => Math.max(z.n, res.list.length * 0.045))); let a0 = -Math.PI / 2, s = "", over = 0;
    const P = (r, a) => `${(cx + r * Math.cos(a)).toFixed(1)},${(cy + r * Math.sin(a)).toFixed(1)}`;
    [[260, "var(--red)", 0.13], [220, "var(--amber)", 0.15], [162, "var(--soft)", 1]].forEach(([r, c, o]) => { s += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="var(--surface)"/><circle cx="${cx}" cy="${cy}" r="${r}" fill="${c}" opacity="${o}"/>`; });
    res.zones.forEach((z) => {
      const span = (2 * Math.PI * Math.max(z.n, res.list.length * 0.045)) / tot, a1 = a0 + span, mid = (a0 + a1) / 2;
      s += `<line x1="${P(40, a0).split(",")[0]}" y1="${P(40, a0).split(",")[1]}" x2="${P(260, a0).split(",")[0]}" y2="${P(260, a0).split(",")[1]}" stroke="var(--surface)" stroke-width="3"/>`;
      B.forEach(([r0, r1], lv) => {
        const xs = z.xs.filter((n) => (lv === 2 ? n.lv >= 2 : n.lv === lv)).sort((p, q) => q.why.length - p.why.length); if (!xs.length) return; let gap = 19, spots = [];
        for (; gap >= 5; gap--) { spots = []; for (let r = r1 - gap / 2; r >= r0 + gap / 2 - 0.5; r -= gap) { const k = Math.floor((span * r - 5) / gap); for (let i = 0; i < k; i++) spots.push([r, mid + ((i - (k - 1) / 2) * gap) / r]); } if (spots.length >= xs.length) break; }
        xs.slice(0, spots.length).forEach((n, i) => { const [x, y] = P(...spots[i]).split(","), c = tone(n, res.lim), rad = (gap * 0.36).toFixed(1); s += `<circle cx="${x}" cy="${y}" r="${rad}" fill="${n.owner ? c : "var(--surface)"}" stroke="${c}" stroke-width="${n.owner ? 0 : 2.5}"${lv === 2 ? ' opacity=".62"' : ""}><title>${TK.esc(`${n.a}, ${z.key}: ${LEVEL[n.lv]}. ${n.why.join(", ") || "nothing to put right"}`)}</title></circle>${n.opened ? `<circle cx="${x}" cy="${y}" r="${(gap * 0.36 + 3.5).toFixed(1)}" fill="none" stroke="var(--ink)" stroke-width="1.6"/>` : ""}`; });
        over += Math.max(0, xs.length - spots.length);
      });
      const [lx, ly] = P(274, mid).split(",").map(Number), c = Math.cos(mid), an = c > 0.25 ? "start" : c < -0.25 ? "end" : "middle", room = an === "start" ? 632 - lx : an === "end" ? lx - 2 : 200;
      TK.viz.lines(z.key, 13, true, Math.max(54, room), 2).forEach((t, i, all) => { s += `<text x="${lx}" y="${ly + 4 + (Math.sin(mid) < -0.6 ? (i - all.length + 1) * 15 : Math.sin(mid) > 0.6 ? i * 15 + 6 : (i - (all.length - 1) / 2) * 15)}" text-anchor="${an}" class="vl">${TK.esc(t)}</text>`; });
      a0 = a1;
    });
    s += `<circle cx="${cx}" cy="${cy}" r="42" fill="var(--navy)"/><text x="${cx}" y="${cy + 1}" text-anchor="middle" class="vbig">${res.list.length}</text><text x="${cx}" y="${cy + 17}" text-anchor="middle" class="vb">assets</text>`;
    let y = 60; const X = 690; s += `<text x="${X}" y="${y - 22}" class="vt">Rings</text>`;
    [["var(--red)", 0.3, "Faces the internet", res.net], ["var(--amber)", 0.35, "Faces partners", res.out.length - res.net], ["var(--muted)", 0.25, "Inside only or not stated", res.list.length - res.out.length]].forEach(([c, o, t, v]) => { s += `<rect x="${X}" y="${y - 12}" width="18" height="16" rx="3" fill="${c}" opacity="${o}"/><text x="${X + 27}" y="${y + 1}" class="vl">${t}</text><text x="${w}" y="${y + 1}" text-anchor="end" class="vv">${v}</text>`; y += 26; });
    y += 28; s += `<text x="${X}" y="${y - 20}" class="vt">Dots, one per asset</text>`;
    [["var(--green)", 1, `patched within ${TK.fmt(res.lim)} days`], ["var(--red)", 1, "patched too long ago, or no date"], ["var(--amber)", 1, "a protocol without encryption"], ["var(--muted)", 0, "hollow: nobody owns it"], ["var(--muted)", 2, "ringed: opened since the last list"]].forEach(([c, f, t]) => { s += `<circle cx="${X + 9}" cy="${y - 3}" r="6" fill="${f ? c : "var(--surface)"}" stroke="${c}" stroke-width="${f ? 0 : 2.5}"/>${f === 2 ? `<circle cx="${X + 9}" cy="${y - 3}" r="9.5" fill="none" stroke="var(--ink)" stroke-width="1.6"/>` : ""}<text x="${X + 27}" y="${y + 1}" class="vs">${t}</text>`; y += 24; });
    y += 32; s += `<text x="${X}" y="${y - 20}" class="vt">Look at these first</text>`;
    res.out.filter((n) => n.why.length).slice(0, 5).forEach((n) => { s += `<text x="${X}" y="${y + 2}" class="vl">${TK.esc(TK.viz.fit(n.a, 13, true, 240))}</text>`; TK.viz.lines(n.why.join(", "), 12, false, 246, 2).forEach((t) => { y += 16; s += `<text x="${X}" y="${y + 2}" class="vs">${TK.esc(t)}</text>`; }); y += 24; });
    if (over) s += `<text x="0" y="${h - 6}" class="vs">${over} more assets do not fit in the picture and are in the list.</text>`;
    return TK.viz.svg(w, h, s);
  }
  const HD = ["Asset", "Zone", "Faces", "Owner", "Open services", "Days since patch", "To put right"], row = (n) => [n.a, n.zone, LEVEL[n.lv], n.owner || "nobody", n.protos.join(", "), Number.isFinite(n.age) ? n.age : "", n.why.join("; ")];
  const S = (n, one, many) => (n === 1 ? one : many);
  TK.tool({
    code: "CYB-01", name: "Attack Surface Atlas", cat: "Network security", useTz: false,
    value: "Shows which of your nodes can be reached from the internet or from partners, zone by zone, and which of them nobody owns or nobody has patched.",
    who: "For security teams and the owners of core, cloud and office systems.",
    intro: "Load your asset list, one row per open service. Add the list from last quarter and the tool also names everything that was opened or closed in between.",
    inputs: [
      { id: "assets", name: "Asset list", get: "asset database, firewall review or cloud inventory", fmt: "CSV or Excel: asset, exposure (internet, partner, internal), zone, owner, protocol, last_patched", accept: ".csv,.xlsx,.txt" },
      { id: "before", name: "Earlier asset list", get: "the same export from an earlier date", fmt: "Same columns. Used only to find what changed.", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "at", name: "Date of the check", get: "you", fmt: "Patch age is counted up to this day.", field: { type: "text", value: "2026-11-30", sample: true, placeholder: "2026-11-30" } },
      { id: "limit", name: "Oldest patch you accept", get: "your patch policy", fmt: "Older than this counts as late.", field: { value: 90, sample: true, unit: "days", min: 1, step: 1 } },
    ],
    steps: ["Read the asset list", "Sort by who can reach it", "Compare with the earlier list"],
    miss: "Without an exposure column it stops. An asset whose exposure is blank is counted as not stated and never as safe.",
    limits: ["It trusts the list: it does not probe the network, so an asset missing from the list is missing here too.", "An asset with several services is shown at its widest exposure and its oldest patch date.", "The order puts assets with more things to put right first. It is not a risk score."],
    sources: [["CIS Control 1", "https://www.cisecurity.org/controls/inventory-and-control-of-enterprise-assets", "inventory and control of enterprise assets, the practice this list supports"], "Telnet, FTP, TFTP, HTTP, rlogin, rsh and SNMP versions 1 and 2c are marked because the protocols carry no encryption of their own."],
    sample, run, facts: (r) => ({ assets: r.list.length, outside: r.out.length, internet: r.net, late_outside: r.late, no_owner: r.un, no_owner_outside: r.unOut.map((n) => n.a).sort().join(" "), opened: r.opened.map((n) => n.a).sort().join(" "), closed: r.gone.map((n) => n.a).sort().join(" "), first: r.out[0] ? r.out[0].a : "none", top_zone: r.zones[0].key }),
    verdict: (r) => (r.out.length ? `<b>${TK.fmt(r.out.length)}</b> of ${TK.fmt(r.list.length)} assets can be reached from outside, ${TK.fmt(r.net)} of them from the internet. <b>${TK.fmt(r.late)}</b> of those ${S(r.late, "has", "have")} gone more than ${TK.fmt(r.lim)} days without a patch and <b>${TK.fmt(r.unOut.length)}</b> ${S(r.unOut.length, "has", "have")} no owner.${r.before ? ` ${r.opened.length ? `${TK.fmt(r.opened.length)} ${S(r.opened.length, "was", "were")} opened since the last list` : "Nothing was opened since the last list"}.` : ""}${r.out[0].why.length ? ` Start with <b>${r.out[0].a}</b>.` : ""}` : `None of the ${r.list.length} assets on the list is stated as reachable from outside.${r.none.length ? ` ${r.none.length} ${S(r.none.length, "has", "have")} no exposure stated: settle those first.` : ""}`),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Reachable from outside", v: String(res.out.length), d: `${res.net} internet, ${res.out.length - res.net} partners`, state: "info" }, { k: "Of these, patched too late", v: String(res.late), d: `more than ${TK.fmt(res.lim)} days ago`, state: res.late ? "bad" : "good" }, { k: "Of these, without an owner", v: String(res.unOut.length), d: `${res.un} without an owner on the whole list`, state: res.unOut.length ? "bad" : "good" }, { k: "Opened since last list", v: res.before ? String(res.opened.length) : "no list", d: res.before ? `${res.gone.length} closed or removed` : "add an earlier list", state: res.opened.length ? "warn" : res.before ? "good" : "info" }]));
      const c = atlas(res); el.append(TK.ui.card("The atlas", c, { svg: c, png: "attack_surface_atlas", src: "slice = zone, ring = who can reach it" }));
      const box = TK.h("div"), sel = TK.h("select", { "aria-label": "Zone", onchange: () => draw() }, [["", "All zones"], ...res.zones.map((z) => [z.key, `${z.key} (${z.net + z.par} outside)`])].map(([v, t]) => TK.h("option", { value: v }, t)));
      const draw = () => { const xs = res.out.filter((n) => !sel.value || n.zone === sel.value); box.innerHTML = ""; box.append(xs.length ? TK.ui.table(HD, xs.map(row), { max: 25 }) : TK.h("p.note", "Nothing in this zone faces outside.")); };
      el.append(TK.ui.card("Reachable from outside, most to put right first", TK.h("div", TK.h("div", { style: { margin: "0 0 10px" } }, sel), box))); draw();
      el.append(TK.h("div.grid2", TK.ui.card("By zone", TK.ui.table(["Zone", "Assets", "Internet", "Partners", "Late outside", "No owner"], res.zones.map((z) => [z.key, z.n, z.net, z.par, z.late, z.un]))), TK.ui.card("By owner", TK.ui.table(["Owner", "Assets", "Internet", "Partners", "Late outside"], res.owners.map((z) => [z.key, z.n, z.net, z.par, z.late])))));
      if (res.before) el.append(TK.ui.card("Closed or removed since the last list", res.gone.length ? TK.ui.table(["Asset", "Zone", "Faced before"], res.gone.map((b) => [b.a, b.zone, LEVEL[b.lv]]), { max: 20 }) : TK.h("p.note", "Nothing that faced outside has been closed.")));
      if (res.none.length) el.append(TK.ui.card("Exposure not stated", TK.ui.table(["Asset", "Zone", "Owner"], res.none.map((n) => [n.a, n.zone, n.owner || "nobody"]), { max: 20 })));
    },
    deliver: [
      { name: "Attack_surface_report", fmt: ["pdf", "docx"], desc: "The atlas, the assets facing outside with what to put right, and the change since the earlier list.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Attack surface report", subtitle: `${res.out.length} of ${res.list.length} assets reachable from outside`, meta: TK.reportMeta(ctx, [["Date of the check", iso(res.at)]]), blocks: [{ svg: atlas(res), caption: "Slice: zone. Ring: who can reach it." }, { h: "Reachable from outside" }, { table: { headers: HD, rows: res.out.slice(0, 60).map(row) } }, { h: "By zone" }, { table: { headers: ["Zone", "Assets", "Internet", "Partners", "Late outside", "No owner"], rows: res.zones.map((z) => [z.key, z.n, z.net, z.par, z.late, z.un]) } }].concat(res.before ? [{ h: "Closed or removed since the last list" }, { p: res.gone.map((b) => b.a).join(", ") || "None." }] : []) }, fmt) },
      { name: "Exposure_workbook", fmt: ["xlsx"], desc: "Every asset with its exposure, owner, patch age and reasons, plus sheets by zone and by owner.", make: (res) => TK.xlsx.write([{ name: "Assets", headers: HD, rows: res.list.slice().sort((a, b) => a.lv - b.lv || b.why.length - a.why.length).map(row) }, { name: "Zones", headers: ["Zone", "Assets", "Internet", "Partners", "Late outside", "No owner"], rows: res.zones.map((z) => [z.key, z.n, z.net, z.par, z.late, z.un]) }, { name: "Owners", headers: ["Owner", "Assets", "Internet", "Partners", "Late outside"], rows: res.owners.map((z) => [z.key, z.n, z.net, z.par, z.late]) }]) },
      { name: "Owner_action_list", fmt: ["csv"], desc: "Only the assets facing outside that need work, sorted by owner, ready to load as tickets.", make: (res) => TK.csv.stringify(["owner", "asset", "zone", "faces", "to_put_right"], TK.sortBy(res.out.filter((n) => n.why.length), (n) => n.owner || "").map((n) => [n.owner || "nobody", n.a, n.zone, LEVEL[n.lv], n.why.join("; ")])) },
    ],
    tech: ["Quarterly review of everything that faces the internet, a roaming hub or a supplier", "After a firewall change, to see which nodes became reachable", "Before an audit, to give every exposed node an owner"],
    seo: "Load an asset list and see which telecom nodes face the internet or partners, by zone and owner, with late patches, missing owners and changes.",
  });
})();
