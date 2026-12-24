/* CYB-04 Component Exposure Ledger */
(function () {
  const EXP = ["Internet", "Partners", "Inside", "Not deployed"], lev = (s) => (/^(internet|public|external|outside)/i.test(s) ? 0 : /partner|roam|supplier|vendor/i.test(s) ? 1 : 2);
  /* versions: numbers compare as numbers, a letter after a number is later (1.1.1k), alpha, beta, rc, pre, dev and snapshot come before the release */
  const PRE = /^(alpha|beta|rc|pre|preview|dev|snapshot|a|b|m)$/;
  const parts = (v) => (String(v).trim().toLowerCase().replace(/^v(?=\d)/, "").split("+")[0].match(/\d+|[a-z]+/g) || []);
  const cmp = (a, b) => {
    const A = parts(a), B = parts(b); const rank = (x) => (x === undefined ? 1 : /^\d/.test(x) ? 3 : PRE.test(x) ? 0 : 2);
    for (let i = 0; i < Math.max(A.length, B.length); i++) { let x = A[i], y = B[i]; if (x === undefined && /^0+$/.test(y || "")) continue; if (y === undefined && /^0+$/.test(x || "")) continue; if (x === y) continue; const p = rank(x), q = rank(y); if (p !== q) return p < q ? -1 : 1; if (p === 3) { const d = Number(x) - Number(y); if (d) return d < 0 ? -1 : 1; continue; } return x < y ? -1 : 1; }
    return 0;
  };
  const range = (s) => { s = String(s).trim(); if (!s) return null; const out = []; for (const alt of s.split("||")) { const cs = [], rest = alt.replace(/(<=|>=|<|>|={1,2})\s*([\w.+\-]+)/g, (m, op, v) => { cs.push([op.replace("==", "="), v]); return " "; }).replace(/[,\s]+/g, " ").trim(); if (rest === "*") cs.push(["*", ""]); else if (rest) { if (!/^[vV]?\d[\w.+\-]*$/.test(rest)) return null; cs.push(["=", rest]); } if (!cs.length) return null; out.push(cs); } return out; };
  const OP = { "<": (c) => c < 0, "<=": (c) => c <= 0, ">": (c) => c > 0, ">=": (c) => c >= 0, "=": (c) => c === 0 }, inside = (v, rs) => rs.some((cs) => cs.every(([op, w]) => op === "*" || OP[op](cmp(v, w))));
  function sample() {
    const bom = (name, version, comps) => JSON.stringify({ bomFormat: "CycloneDX", specVersion: "1.6", version: 1, metadata: { timestamp: "2026-11-27T08:00:00Z", component: { type: "application", name, version } }, components: comps.map(([n, v, sub]) => Object.assign({ type: "library", name: n, purl: `pkg:generic/${n}${v ? "@" + v : ""}` }, v ? { version: v } : {}, sub ? { components: sub.map(([a, b]) => ({ type: "library", name: a, version: b, purl: `pkg:generic/${a}@${b}` })) } : {})) }, null, 1);
    const adv = `advisory,component,affected,fixed,severity,title
SAMPLE-0001,sample-tls-lib,">=3.0.0 <3.0.14",3.0.14,9.1,Certificate check can be skipped
SAMPLE-0002,sample-xml-parser,<2.9.8,2.9.8,7.5,Large document uses all memory
SAMPLE-0003,sample-log-writer,">=2.0.0 <2.17.1 || >=3.0.0 <3.1.2",3.1.2,9.8,Untrusted text is evaluated
SAMPLE-0004,sample-json-tool,<=1.4.2,1.4.3,5.3,Wrong number rounding
SAMPLE-0005,sample-web-frame,<5.3.18,5.3.18,8.6,Session is not closed after sign-out
SAMPLE-0006,sample-asn1-codec,"<1.12.0",,8.1,Length field is not checked
SAMPLE-0007,sample-queue-client,>=4.0.0-rc1 <4.0.2,4.0.2,6.5,Reconnect repeats a message
SAMPLE-0008,sample-pdf-maker,<0.9.0,0.9.0,7.0,Unused in these products
SAMPLE-0009,sample-tls-lib,<1.1.1w,1.1.1w,7.4,Old branch: weak session ticket
SAMPLE-0010,sample-web-frame,>=5.0.0 <5.3.20,5.3.20,6.1,Error page shows internal path`;
    const dep = `system,product,exposure,hosts,owner
Partner API front,API gateway,partner,4,Digital channels
Public API front,API gateway,internet,6,Digital channels
Mediation cluster,Charging mediation,internal,8,Billing
Provisioning east,Provisioning gateway,internal,2,Core network
Provisioning west,Provisioning gateway,internal,2,Core network
Roaming probe,Signalling probe,partner,3,Roaming team
NOC wall,NOC dashboard,internal,5,O&M centre
Self-care site,Self-care portal,internet,10,Digital channels`;
    return { sbom: [
      { name: "sbom_api_gateway.json", data: bom("API gateway", "4.2.0", [["sample-tls-lib", "3.0.11"], ["sample-web-frame", "5.3.18", [["sample-json-tool", "1.4.3"]]], ["sample-log-writer", "2.17.1"], ["sample-cache", "7.0.4"], ["sample-auth-kit", "2.2.0"]]) },
      { name: "sbom_charging_mediation.json", data: bom("Charging mediation", "9.1.3", [["sample-log-writer", "2.14.0"], ["sample-asn1-codec", "1.11.9"], ["sample-queue-client", "4.0.1"], ["sample-tls-lib", "1.1.1k"], ["sample-db-driver", "42.7.3"]]) },
      { name: "sbom_provisioning_gateway.json", data: bom("Provisioning gateway", "2.7.1", [["sample-xml-parser", "2.9.4"], ["sample-tls-lib", "3.0.14"], ["sample-rules", "6.1.0"], ["sample-json-tool", "1.4.2"]]) },
      { name: "sbom_signalling_probe.json", data: bom("Signalling probe", "5.0.0", [["sample-asn1-codec", "1.12.0"], ["sample-xml-parser", "2.9.7"], ["sample-tls-lib", ""], ["sample-capture", "1.10.4"]]) },
      { name: "sbom_noc_dashboard.json", data: bom("NOC dashboard", "1.9.2", [["sample-web-frame", "5.3.9", [["sample-log-writer", "3.1.2"]]], ["sample-charts", "4.4.1"], ["sample-queue-client", "3.9.9"]]) },
      { name: "sbom_self_care_portal.json", data: bom("Self-care portal", "6.0.2", [["sample-web-frame", "5.2.0", [["sample-log-writer", "3.0.4"], ["sample-json-tool", "1.3.0"]]], ["sample-tls-lib", "3.0.12"], ["sample-image-tool", "2.2.1"]]) },
      { name: "sbom_lab_simulator.json", data: bom("Lab simulator", "0.8.0", [["sample-asn1-codec", "1.10.2"], ["sample-xml-parser", "2.10.0"]]) },
    ], advisories: [{ name: "advisories.csv", data: adv }], deployed: [{ name: "where_deployed.csv", data: dep }] };
  }
  async function run(ctx) {
    ctx.step(0, "run"); const F = ctx.files, comps = [], seen = new Set();
    if (!F.sbom.length || !F.advisories.length) ctx.fail("Both a component list and an advisory list are needed.", [{ what: "Software bill of materials", how: "CycloneDX JSON from your supplier or build system, or a CSV with product, component and version." }, { what: "Advisories", how: "advisory, component, affected, fixed, severity. affected holds a range such as >=2.0.0 <2.17.1." }]);
    const add = (product, name, v, purl) => { const k = [product, name, v].join("\u0001"); if (!name || seen.has(k)) return; seen.add(k); comps.push({ product, name, v: String(v || "").trim(), purl: String(purl || "").split(/[@?]/)[0].toLowerCase() }); };
    for (const f of F.sbom) {
      if (f.kind === "json") {
        let j; try { j = JSON.parse(f.text()); } catch (e) { ctx.fail(`${f.name} is not readable JSON.`, [{ what: "CycloneDX JSON", how: "Export the file again; it ends in the middle or was edited." }]); }
        if (j.bomFormat !== "CycloneDX" || !Array.isArray(j.components)) ctx.fail(`${f.name} is not a CycloneDX list with components.`, [{ what: "Format", how: "CycloneDX JSON holds bomFormat, specVersion and components. SPDX files have to be converted first." }]);
        const m = (j.metadata && j.metadata.component) || {}, product = m.name || f.name.replace(/\.json$/i, ""), walk = (l) => (l || []).forEach((c) => { add(product, c.group ? `${c.group}/${c.name}` : c.name, c.version, c.purl); walk(c.components); }); walk(j.components);
      } else {
        const t = await f.table(), p = t.idx([/product|application|system/i]), n = t.idx([/component|package|library|^name/i]), v = t.idx([/version/i]), u = t.idx([/purl/i]); if (n < 0 || v < 0) ctx.fail(`${f.name} has no component or version column.`, [{ what: "Component list columns", how: "product, component, version, and purl if you have it." }]);
        t.rows.forEach((x) => add(p < 0 ? f.name.replace(/\.\w+$/, "") : String(x[p]).trim(), String(x[n]).trim(), x[v], u < 0 ? "" : x[u]));
      }
    }
    const adv = [], unread = [];
    for (const f of F.advisories) {
      const t = await f.table(), ix = { id: t.idx([/advis|^id|cve|number/i]), c: t.idx([/component|package|library|purl/i]), a: t.idx([/affect|range|vulnerable/i]), f: t.idx([/fix|patched|solved/i]), s: t.idx([/sever|score|cvss/i]), n: t.idx([/title|summary|descr/i]) };
      if (ix.id < 0 || ix.c < 0 || ix.a < 0) ctx.fail(`${f.name} lacks an advisory, component or affected column.`, [{ what: "Advisory columns", how: "advisory, component, affected, fixed, severity, title." }]);
      t.rows.forEach((x) => { const g = (k) => (ix[k] < 0 ? "" : String(x[ix[k]] ?? "").trim()), w = { critical: 9.5, high: 8, medium: 5.5, moderate: 5.5, low: 2 }[g("s").toLowerCase()], r = range(g("a")); if (!g("id")) return; const o = { id: g("id"), c: g("c"), a: g("a"), r, fix: g("f"), s: w || TK.num(g("s")), n: g("n") }; (r ? adv : unread).push(o); });
    }
    ctx.step(0, unread.length ? "warn" : "ok", `${comps.length} components in ${TK.uniq(comps.map((c) => c.product)).length} products, ${adv.length} advisories${unread.length ? `, ${unread.length} with a range that could not be read` : ""}`);
    const byName = TK.groupBy(comps, (c) => c.name.toLowerCase()), byP = TK.groupBy(comps.filter((c) => c.purl), (c) => c.purl), hits = [], nov = [];
    adv.forEach((a) => { const k = a.c.toLowerCase(); (k.startsWith("pkg:") ? byP.get(k.split(/[@?]/)[0]) : byName.get(k) || []) ?.forEach((c) => { if (!c.v) nov.push({ a, c }); else if (inside(c.v, a.r)) hits.push({ a, c }); }); });
    ctx.step(1, hits.length ? "bad" : "ok", `${hits.length} affected product versions, ${nov.length} pairs that cannot be judged because the version is missing`);
    const dep = []; for (const f of F.deployed) { const t = await f.table(), ix = { s: t.idx([/^system|asset|site/i]), p: t.idx([/product|application/i]), e: t.idx([/expos|facing/i]), h: t.idx([/host|instance|count/i]), o: t.idx([/owner|team/i]) }; if (ix.s < 0 || ix.p < 0) ctx.fail(`${f.name} has no system or product column.`, [{ what: "Where deployed", how: "system, product, exposure, hosts, owner. The product name must be the one in the component list." }]); t.rows.forEach((x) => dep.push({ s: String(x[ix.s]).trim(), p: String(x[ix.p]).trim(), e: ix.e < 0 ? 2 : lev(String(x[ix.e])), h: ix.h < 0 ? NaN : TK.num(x[ix.h]), o: ix.o < 0 ? "" : String(x[ix.o]) })); }
    const by = TK.groupBy(dep, (x) => x.p.toLowerCase()), rows = [];
    hits.forEach(({ a, c }) => { const ds = by.get(c.product.toLowerCase()) || []; (ds.length ? ds : [null]).forEach((x) => rows.push({ id: a.id, t: a.n, sev: a.s, comp: c.name, v: c.v, fix: a.fix, product: c.product, sys: x ? x.s : "", e: x ? x.e : 3, h: x ? x.h : NaN, o: x ? x.o : "", range: a.a })); });
    rows.sort((p, q) => p.e - q.e || (q.sev || 0) - (p.sev || 0) || (q.h || 0) - (p.h || 0) || (p.id + p.sys < q.id + q.sys ? -1 : 1));
    const sys = TK.uniq(rows.filter((r) => r.sys).map((r) => r.sys)); ctx.step(2, dep.length ? "ok" : "warn", dep.length ? `${sys.length} of ${dep.length} systems carry an affected component` : "No list of systems, so exposure is not known");
    const lift = [...TK.groupBy(hits, (h) => h.c.product + "\u0001" + h.c.name + "\u0001" + h.c.v)].map(([, xs]) => { const fx = xs.map((x) => x.a.fix).filter(Boolean), to = fx.length === xs.length ? fx.reduce((m, v) => (cmp(v, m) > 0 ? v : m)) : ""; return { product: xs[0].c.product, name: xs[0].c.name, v: xs[0].c.v, to, ids: xs.map((x) => x.a.id), e: Math.min(...rows.filter((r) => r.product === xs[0].c.product).map((r) => r.e)), sev: Math.max(...xs.map((x) => x.a.s || 0)) }; }).sort((a, b) => a.e - b.e || b.sev - a.sev || (a.product + a.name < b.product + b.name ? -1 : 1));
    ctx.step(3, lift.some((l) => !l.to) ? "warn" : "ok", `${lift.length} upgrades, ${lift.filter((l) => !l.to).length} without a fixed version`);
    return { comps, adv, unread, hits, nov, novC: TK.uniq(nov.map((x) => x.c)).length, rows, sys, dep, lift, net: TK.uniq(rows.filter((r) => r.e === 0).map((r) => r.sys)), products: TK.uniq(comps.map((c) => c.product)) };
  }
  /* own picture: advisories on the left, the component version in the middle, the systems on the right, tied by ribbons */
  function ribbons(res) {
    const EC = ["var(--red)", "var(--amber)", "var(--blue)", "var(--muted)"], rs = res.rows.slice(0, 40), w = 880, A = TK.uniq(rs.map((r) => r.id)), C = TK.uniq(rs.map((r) => `${r.comp} ${r.v}`)), Y = TK.uniq(rs.map((r) => r.sys || `${r.product} (not deployed)`)), n = Math.max(A.length, C.length, Y.length), h = 44 + n * 46 + 34, H = n * 46, pos = (l) => new Map(l.map((k, i) => [k, 44 + (H * (i + 0.5)) / l.length])), pa = pos(A), pc = pos(C), py = pos(Y), aw = 120, cx = 320, cw = 200, yx = 690; let s = "";
    [["Advisory", 0], ["Component and version", cx], ["System it runs on", yx]].forEach(([t, x]) => { s += `<text x="${x}" y="16" class="vt">${t}</text>`; });
    const rib = (x1, y1, x2, y2, c, t) => `<path d="M${x1},${y1.toFixed(1)}C${(x1 + x2) / 2},${y1.toFixed(1)} ${(x1 + x2) / 2},${y2.toFixed(1)} ${x2},${y2.toFixed(1)}" fill="none" stroke="${c}" stroke-width="5" opacity=".42"><title>${TK.esc(t)}</title></path>`, done = new Set();
    rs.slice().reverse().forEach((r) => { const c = `${r.comp} ${r.v}`, y = r.sys || `${r.product} (not deployed)`; [[r.id + c, aw, pa.get(r.id), cx, pc.get(c), Math.min(...rs.filter((q) => q.id === r.id && `${q.comp} ${q.v}` === c).map((q) => q.e)), `${r.id}: ${r.range}`], [c + y, cx + cw, pc.get(c), yx, py.get(y), r.e, `${c} in ${r.product}`]].forEach(([k, a, b, d, e, l, t]) => { if (!done.has(k)) { done.add(k); s += rib(a, b, d, e, EC[l], t); } }); });
    A.forEach((k) => { const r = rs.find((x) => x.id === k), y = pa.get(k); s += `<rect x="0" y="${y - 17}" width="${aw}" height="34" rx="4" fill="var(--soft)"/><text x="8" y="${y - 2}" class="vl">${TK.esc(TK.viz.fit(k, 13, true, aw - 12))}</text><text x="8" y="${y + 12}" class="vs">severity ${Number.isFinite(r.sev) ? r.sev : "not given"}</text>`; });
    C.forEach((k) => { const r = rs.find((x) => `${x.comp} ${x.v}` === k), y = pc.get(k); s += `<rect x="${cx}" y="${y - 17}" width="${cw}" height="34" rx="4" fill="var(--navy)"/><text x="${cx + 10}" y="${y - 2}" class="vb">${TK.esc(TK.viz.fit(r.comp, 12, true, cw - 18))}</text><text x="${cx + 10}" y="${y + 12}" class="vb" style="font-weight:500">${TK.esc(TK.viz.fit(r.v, 12, false, cw - 18))}</text>`; });
    Y.forEach((k) => { const r = rs.find((x) => (x.sys || `${x.product} (not deployed)`) === k), y = py.get(k); s += `<rect x="${yx}" y="${y - 17}" width="6" height="34" fill="${EC[r.e]}"/><text x="${yx + 14}" y="${y - 2}" class="vl">${TK.esc(TK.viz.fit(r.sys || r.product, 13, true, w - yx - 16))}</text><text x="${yx + 14}" y="${y + 13}" class="vs">${TK.esc(`${EXP[r.e]}${Number.isFinite(r.h) ? `, ${r.h} hosts` : ""}`)}</text>`; });
    EXP.forEach((t, i) => { s += `<rect x="${i * 130}" y="${h - 18}" width="13" height="13" rx="3" fill="${EC[i]}"/><text x="${i * 130 + 19}" y="${h - 7}" class="vs">${t}</text>`; });
    if (res.rows.length > rs.length) s += `<text x="${w}" y="${h - 7}" text-anchor="end" class="vs">first ${rs.length} of ${res.rows.length} lines</text>`;
    return TK.viz.svg(w, h, s);
  }
  const HD = ["Advisory", "Severity", "Component", "Version", "Fixed in", "Product", "System", "Faces", "Hosts", "Owner"], row = (r) => [r.id, Number.isFinite(r.sev) ? r.sev : "", r.comp, r.v, r.fix || "none given", r.product, r.sys || "not deployed", EXP[r.e], Number.isFinite(r.h) ? r.h : "", r.o], S = (n, a, b) => (n === 1 ? a : b), UP = ["Product", "Component", "Has", "Move to", "Clears", "Widest exposure"], up = (l) => [l.product, l.name, l.v, l.to || "no fixed version yet", l.ids.join(", "), EXP[l.e]];
  TK.tool({
    code: "CYB-04", name: "Component Exposure Ledger", cat: "Network security", useTz: false,
    value: "Matches the components inside your software against security advisories and lists every affected system, those facing the internet first, with the version that fixes each.",
    who: "For security teams and application owners who receive a software bill of materials from vendors.",
    intro: "Load the CycloneDX files of your products, your advisory list and the list of systems. Version ranges are worked out number by number, so 3.0.9 and 3.0.14 are never confused.",
    inputs: [
      { id: "sbom", name: "Component lists", get: "your vendors or your build system", fmt: "CycloneDX JSON, one per product, or CSV with product, component, version", accept: ".json,.csv,.xlsx" },
      { id: "advisories", name: "Advisories", get: "vendor bulletins or your vulnerability feed", fmt: "CSV or Excel: advisory, component, affected (>=2.0.0 <2.17.1), fixed, severity, title", accept: ".csv,.xlsx,.txt" },
      { id: "deployed", name: "Where deployed", get: "asset database", fmt: "Optional: system, product, exposure, hosts, owner", accept: ".csv,.xlsx,.txt", optional: true },
    ],
    steps: ["Read components and advisories", "Match the version ranges", "Find the systems", "Work out the upgrades"],
    miss: "Without the list of systems it still matches versions, and shows every hit as not deployed. A component without a version is listed as impossible to judge.",
    limits: ["A match says that an affected version is present. It does not say that the weak code is used.", "Components are matched on their exact name or package URL, so two spellings of one library do not meet.", "It knows only the advisories you load and looks nothing up."],
    sources: [["CycloneDX 1.6 (ECMA-424)", "https://cyclonedx.org/specification/overview/", "structure of the component list, nested components included"], ["Package URL", "https://github.com/package-url/purl-spec", "matching when the advisory names a package URL"]],
    sampleNote: "Products, components and advisories are invented. The advisory numbers are not real vulnerability identifiers.",
    sample, run, facts: (r) => ({ components: r.comps.length, matches: r.hits.length, lines: r.rows.length, systems: r.sys.slice().sort().join("; "), internet: r.net.slice().sort().join("; "), first: r.rows[0] ? `${r.rows[0].id} ${r.rows[0].sys}` : "none", no_version: r.nov.length, upgrades: r.lift.map((l) => `${l.product}/${l.name}>${l.to || "none"}`).sort().join("; ") }),
    verdict: (r) => (r.hits.length ? `<b>${r.hits.length}</b> affected component ${S(r.hits.length, "version sits", "versions sit")} in your products${r.dep.length ? ` and reach <b>${r.sys.length}</b> of ${r.dep.length} systems, ${r.net.length} of them facing the internet` : ""}. Begin with <b>${r.rows[0].comp} ${r.rows[0].v}</b>${r.rows[0].sys ? ` on ${r.rows[0].sys}` : ` in ${r.rows[0].product}`} (${r.rows[0].id})${r.rows[0].fix ? `, fixed in ${r.rows[0].fix}` : ", for which no fixed version is given"}.${r.nov.length ? ` ${r.novC} ${S(r.novC, "component has", "components have")} no version and cannot be judged.` : ""}` : `None of the ${r.comps.length} components matches one of the ${r.adv.length} advisories.${r.nov.length ? ` ${r.novC} could not be judged because the version is missing.` : ""}`),
    render(res, el) {
      const none = res.lift.filter((l) => !l.to).length;
      el.append(TK.ui.tiles([{ k: "Affected versions", v: String(res.hits.length), d: `among ${res.comps.length} components`, state: res.hits.length ? "bad" : "good" }, { k: "Systems reached", v: res.dep.length ? String(res.sys.length) : "no list", d: res.dep.length ? `of ${res.dep.length}` : "load where deployed", state: res.sys.length ? "bad" : "info" }, { k: "Facing the internet", v: String(res.net.length), d: res.net.length ? "do these first" : "none", state: res.net.length ? "bad" : "good" }, { k: "Upgrades to plan", v: String(res.lift.length), d: none ? `${none} without a fixed version` : "each has a fixed version", state: none ? "warn" : "info" }, { k: "Cannot be judged", v: String(res.novC), d: "version missing in the list", state: res.nov.length ? "warn" : "good" }]));
      if (res.rows.length) { const c = ribbons(res); el.append(TK.ui.card("From advisory to system", c, { svg: c, png: "component_exposure", src: "colour = who can reach the system" })); el.append(TK.ui.card("Ledger, widest exposure first", TK.ui.table(HD, res.rows.map(row), { max: 30, dec: 1 }))); el.append(TK.ui.card("Upgrades", TK.ui.table(UP, res.lift.map(up), { max: 30 }), { note: "Move to is the lowest version that clears every advisory found on that component." })); }
      if (res.nov.length || res.unread.length) el.append(TK.ui.card("To settle by hand", TK.ui.table(["Advisory", "Component", "Product", "Why"], res.nov.map((x) => [x.a.id, x.c.name, x.c.product, "the component list gives no version"]).concat(res.unread.map((a) => [a.id, a.c, "", `range "${a.a}" could not be read`])), { max: 20 })));
    },
    deliver: [
      { name: "Component_exposure_ledger", fmt: ["xlsx", "csv"], desc: "Every advisory, component, product and system on its own line, with a sheet of upgrades.", make: (res, fmt) => (fmt === "csv" ? TK.csv.stringify(HD, res.rows.map(row)) : TK.xlsx.write([{ name: "Ledger", headers: HD, rows: res.rows.map(row) }, { name: "Upgrades", headers: UP, rows: res.lift.map(up) }, { name: "Not judged", headers: ["Advisory", "Component", "Product"], rows: res.nov.map((x) => [x.a.id, x.c.name, x.c.product]) }])) },
      { name: "Upgrade_request", fmt: ["docx", "pdf"], desc: "What to ask of each product owner or vendor: from which version to which, and why.", make: (res, fmt, ctx) => TK.makeDoc({ title: "Component upgrade request", subtitle: `${res.lift.length} upgrades, ${res.net.length} systems facing the internet`, meta: TK.reportMeta(ctx), blocks: (res.rows.length ? [{ svg: ribbons(res), caption: "Advisory, component, system" }] : []).concat([{ h: "Upgrades" }, { table: { headers: UP, rows: res.lift.map(up) } }, { h: "Systems, widest exposure first" }, { table: { headers: ["Advisory", "Component", "Version", "System", "Faces", "Owner"], rows: res.rows.slice(0, 60).map((r) => [r.id, r.comp, r.v, r.sys || r.product, EXP[r.e], r.o]) } }]) }, fmt) },
    ],
    tech: ["The day an advisory arrives, to answer which systems carry the component", "Reviewing a vendor's component list before accepting a release", "Bundling several advisories into one upgrade per product"],
    seo: "Match CycloneDX component lists with security advisories by version range and see affected systems, internet-facing first, with the version that fixes each.",
  });
})();
