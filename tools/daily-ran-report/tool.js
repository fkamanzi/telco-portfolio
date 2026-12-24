/* Configuration workbench shared by the CF tools: every export read on its own with its vendor, release and export time;
   object kinds; one cell view across vendors; neighbour relations and external cell definitions resolved across exports. */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const X = (TK.cfx = {});
  const pick = (p, pats) => TK.cfg.pick(p || {}, pats);

  /* ---------- object names ---------- */
  X.rdns = (dn) => {
    const s = String(dn || "").trim(); if (!s) return [];
    if (s.includes("=")) return s.split(/[,/](?=\s*[\w:.\-]+\s*=)/).map((q) => { const i = q.indexOf("="); return [q.slice(0, i).trim().replace(/^\w+:/, ""), q.slice(i + 1).trim()]; });
    if (s.includes("/")) return s.split("/").filter(Boolean).map((q) => { const m = /^([A-Za-z_]+)-(.+)$/.exec(q.trim()); return m ? [m[1], m[2]] : ["", q.trim()]; });
    return [["", s]];
  };
  X.short = (dn) => { const r = X.rdns(dn); return r.length ? r[r.length - 1][1] : String(dn || ""); };
  X.lastKey = (dn) => { const r = X.rdns(dn); return r.length ? r[r.length - 1][0] : ""; };
  X.parent = (dn) => { const s = String(dn || ""); if (!s.includes("=")) { const j = s.lastIndexOf("/"); return j > 0 ? s.slice(0, j) : ""; } const m = /^(.*)[,/]\s*[\w:.\-]+\s*=[^,/]*$/.exec(s); return m ? m[1] : ""; };
  const NODE_K = /^(MeContext|ManagedElement|NE|NEName|NE_Name|Site|SiteId|Node|NodeB|eNodeB|gNodeB|MRBTS|LNBTS|WBTS|BTS|BCF)$/i;
  X.siteOfDn = (dn) => { for (const [k, v] of X.rdns(dn)) if (NODE_K.test(k) && v && !/^\d$/.test(v)) return v; return ""; };

  /* ---------- parameter families, matched by name across vendors; the name used is always reported ---------- */
  X.F = {
    code: {
      LTE: [/^(pci|physCellId|phyCellId|physicalCellId|physicalLayerCellId|physicalCellIdentity)$/i, /^pci$/i],
      NR: [/^(nRPCI|nrPci|nr_pci|pci|physCellId|phyCellId|physicalCellId)$/i, /pci$/i],
      UMTS: [/^(primaryScramblingCode|psc|scramblingCode|primaryScramCode|primary_scrambling_code)$/i, /scrambl|^psc$/i],
      GSM: [/^(bsic)$/i],
    },
    carrier: {
      LTE: [/^(earfcnDl|earfcndl|earfcn_dl|dlEarfcn|dl_earfcn|dlChannelNumber)$/i, /^earfcn$/i, /earfcn.?dl|dl.?earfcn/i],
      NR: [/^(arfcnDL|arfcnDl|nRARFCNDL|nrArfcnDl|arfcn_dl|dl_arfcn|nr_arfcn_dl|dlNrArfcn)$/i, /^(nrArfcn|nRARFCN|nr_arfcn|arfcn)$/i, /^(ssbFrequency|ssbArfcn)$/i, /arfcn.?dl|dl.?arfcn/i],
      UMTS: [/^(uarfcnDl|uarfcndl|uarfcn_dl|dl_uarfcn|uarfcnDownlink)$/i, /^uarfcn$/i, /uarfcn/i],
      GSM: [/^(bcch|bcchFrequency|bcch_arfcn|bcchNo)$/i],
    },
    band: [/^(band|freqBand|frequencyBand|bandIndicator|band_indicator|freq_band|nRFreqBand|operatingBand|bandNumber|band_number)$/i],
    tac: [/^(tac|nRTAC|nrTac|nr_tac|trackingAreaCode|tracking_area_code|lac|locationAreaCode)$/i],
    tilt: [/^(electricalAntennaTilt|eTilt|elec_tilt|elec_tilt_deg|electrical_tilt|retTilt|digitalTilt)$/i, /elec.?tilt|ret.?tilt|digital.?tilt/i, /tilt/i],
    power: [/^(configuredMaxTxPower|maxTxPower|max_tx_power|max_tx_power_dbm|maximumTransmissionPower|maxTransmitPower)$/i, /max.?tx.?power|max.?transmi/i],
    admin: [/^(administrativeState|adminState|admin_state|administrative_state)$/i],
    cid: [/^(cellLocalId|cellId|cell_id|localCellId|cell_local_id)$/i],
    nodeId: [/^(eNBId|eNodeBId|enb_id|enodeb_id|gNBId|gnb_id|gnodeb_id|nodeId|node_id|rncId|bscId)$/i],
    name: [/^(cellName|cell_name)$/i],
    site: [/^(site|site[ _]?id|site[ _]?name|node|nodeb|enodeb|gnodeb|ne|ne[ _]?name|bts|mrbts)$/i],
    source: [/^(source[ _]?cell|src[ _]?cell|local[ _]?cell|serving[ _]?cell|from[ _]?cell)$/i],
    target: [/^(adjacentCell|adjacentNRCellRef|adjacentCellRef|adjacentUtranCellRef|adjacentGeranCellRef|target[ _]?cell|targetCellName|targetCellId|neighbou?r[ _]?cell|nbr[ _]?cell|to[ _]?cell)$/i, /^adjacent.*(cell|ref)$|^target/i],
    release: [/^(swVersion|softwareVersion|sw[ _]?version|sw[ _]?release|swRelease|software[ _]?release)$/i],
  };

  X.tech = (cls, p) => {
    const c = String(cls || "");
    if (/eutran|lte|^lncel|^enb/i.test(c)) return "LTE";
    if (/^nr|nrcell|gnb|nrducell|^nr_/i.test(c)) return "NR";
    if (/utran|umts|wcdma|^ucell|^wcel/i.test(c)) return "UMTS";
    if (/geran|gsm|gcell/i.test(c)) return "GSM";
    const keys = " " + Object.keys(p || {}).join(" ") + " ";
    if (/ (nRPCI|arfcnDL|arfcnDl|nRARFCN\w*|nrArfcn\w*|nr_arfcn\w*|arfcn_dl|nRTAC|nr_pci) /i.test(keys)) return "NR";
    if (/uarfcn|scrambl| psc /i.test(keys)) return "UMTS";
    if (/earfcn| pci /i.test(keys)) return "LTE";
    if (/ bcch\w* | bsic /i.test(keys)) return "GSM";
    return "";
  };
  X.kind = (cls, p) => {
    const c = String(cls || "");
    if (c) {
      if (/freq/i.test(c) && /relation|rel$/i.test(c)) return "other";
      if (/relation|neighbo|^lnrel$|adjacen|^nrel$|^nbr$/i.test(c) || /(?<!utra|gera)ncell$/i.test(c)) return "relation";   // UTRANNCELL is a neighbour, EUtranCell is a cell
      if (/^ext|external/i.test(c)) return /cell|cel$/i.test(c) ? "external" : "extnode";
      if (/cell|cel$/i.test(c)) return "cell";
      if (/^(ManagedElement|MeContext|site|NE|node|MRBTS|LNBTS|WBTS|BTS|BCF|NodeB|eNodeB|gNodeB)$/i.test(c) || (/function$/i.test(c) && /^(ENB|GNB|RNC|BSC|NodeB)/i.test(c))) return "node";
      return "other";
    }
    if (pick(p, X.F.target)) return "relation";
    if (X.tech("", p)) return "cell";
    return "other";
  };
  X.bandNum = (v) => { const m = /(\d{1,3})/.exec(String(v === undefined ? "" : v)); return m ? Number(m[1]) : NaN; };
  X.bandLabel = (b, tech) => (!Number.isFinite(b) ? "" : tech === "NR" ? "n" + b : "B" + b);
  X.isDn = (s) => /[\w\-]+\s*=\s*[^,]+,|^[\w\-]+\s*=/.test(String(s || ""));

  /* ---------- export metadata (vendor, release, export time) from headers and footers ---------- */
  X.headMeta = (text, isXml) => {
    const head = text.slice(0, 6000), tail = text.slice(-3000), m = {};
    if (isXml) {
      let r = /vendorName\s*=\s*"([^"]*)"/i.exec(head); if (r && r[1].trim()) m.vendor = r[1].trim();
      r = /<(?:\w+:)?fileFooter\b[^>]*\bdateTime\s*=\s*"([^"]+)"/i.exec(tail) || /<(?:\w+:)?log\b[^>]*\bdateTime\s*=\s*"([^"]+)"/i.exec(head) || /<(?:\w+:)?fileHeader\b[^>]*\bdateTime\s*=\s*"([^"]+)"/i.exec(head);
      if (r) m.exported = r[1];
      return m;
    }
    const lines = head.split(/\r?\n/).slice(0, 8).filter((l) => /^\s*(#|\/\/|--|;)/.test(l));
    const t = lines.join(" ");
    let r = /vendor\s*[:=]\s*([^;\r\n]+)/i.exec(t); if (r) m.vendor = r[1].trim();
    r = /(?:release|sw[ _]?version|software version)\s*[:=]\s*([\w.\-]+)/i.exec(t); if (r) m.release = r[1].trim();
    r = /(?:exported|export time|generated)\s*[:=]\s*([0-9T:+\-Z. ]{10,30})/i.exec(t); if (r) m.exported = r[1].trim();
    return m;
  };
  /* "file = release" or "file = vendor / release", separated by ; or new lines; "*" applies to every export without one */
  X.parseRel = (t) => String(t || "").split(/[;\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => {
    const i = s.indexOf("="); if (i < 0) return null; const key = s.slice(0, i).trim().toLowerCase(), rhs = s.slice(i + 1).trim(); const j = rhs.indexOf("/");
    return j >= 0 ? { key, vendor: rhs.slice(0, j).trim(), release: rhs.slice(j + 1).trim() } : { key, release: rhs };
  }).filter((x) => x && x.key && x.release);
  const relFor = (e, rel) => { const n = e.name.toLowerCase(), b = n.replace(/\.[^.]+$/, ""), f = e.file.toLowerCase(); return (rel || []).find((r) => r.key === n || r.key === f || r.key.replace(/\.[^.]+$/, "") === b) || (rel || []).find((r) => r.key === "*") || null; };
  const mostCommon = (xs) => { const c = {}; xs.forEach((x) => (c[x] = (c[x] || 0) + 1)); return Object.keys(c).sort((a, b) => c[b] - c[a])[0] || ""; };

  /* ---------- read every export on its own ---------- */
  X.read = async (ctx, files, o) => {
    o = o || {}; const out = [];
    const add = async (file, entry, getText, isXml, sheets) => {
      const e = { id: out.length, file, entry: entry || "", name: entry ? entry.split("/").pop() : file, recs: [], meta: {}, errors: [], style: "" };
      try {
        if (sheets) {
          for (const tb of sheets) { const r = TK.cfg.fromTable(tb); const cls = /·\s*(.+)$/.exec(tb.name); r.recs.forEach((x) => { if (!x.cls && cls) x.cls = cls[1].trim(); }); e.recs.push(...r.recs); if (r.meta.error) e.errors.push(`${tb.name}: ${r.meta.error}`); }
          e.style = `spreadsheet, ${sheets.length} sheet${nS(sheets.length)}`;
        } else {
          const text = await getText(); e.bytes = text.length; Object.assign(e.meta, X.headMeta(text, isXml));
          if (isXml) { const r = TK.cfg.flattenXml(text); e.recs = r.recs; e.style = r.meta.style === "3GPP bulk CM" ? "3GPP bulk CM XML" : "XML, " + r.meta.style; if (r.meta.vendor && !e.meta.vendor) e.meta.vendor = r.meta.vendor; if (r.meta.release) e.meta.fileRelease = r.meta.release; }
          else { const tb = TK.tableFromText(e.name, text); const r = TK.cfg.fromTable(tb); e.recs = r.recs; e.style = r.meta.style === "long table" ? "CSV, one line per parameter" : r.meta.style === "wide table" ? "CSV, one line per object" : "CSV"; if (r.meta.error) e.errors.push(r.meta.error); }
        }
      } catch (err) { e.errors.push(err.message); }
      out.push(e);
    };
    for (const f of files || []) {
      if (f.kind === "zip") { const es = (await f.entries()).filter((x) => /\.(xml|csv|txt)$/i.test(x.name) && !/\/$/.test(x.name)); if (!es.length) out.push({ id: out.length, file: f.name, entry: "", name: f.name, recs: [], meta: {}, errors: ["no XML or CSV inside the zip"], style: "zip" }); for (const x of es) await add(f.name, x.name, () => x.text(), /\.xml$/i.test(x.name)); }
      else if (f.kind === "xlsx") await add(f.name, "", null, false, await f.sheets());
      else if (f.kind === "xml" || f.kind === "pmxml") await add(f.name, "", async () => f.text(), true);
      else if (["text", "json"].includes(f.kind)) await add(f.name, "", async () => f.text(), false);
      else out.push({ id: out.length, file: f.name, entry: "", name: f.name, recs: [], meta: {}, errors: [`not a configuration export (${f.kind})`], style: f.kind });
    }
    out.forEach((e) => X.organise(e, o.rel));
    return out;
  };
  /* objects, kinds, sites, node releases; vendor and release decided; exports without a release are held */
  X.organise = (e, rel) => {
    const objs = new Map();
    for (const x of e.recs) { let ob = objs.get(x.obj); if (!ob) { ob = { obj: x.obj, cls: x.cls, p: {}, e }; objs.set(x.obj, ob); } ob.p[x.param] = x.value; if (!ob.cls && x.cls) ob.cls = x.cls; }
    e.objs = objs; const nodeRel = {};
    for (const ob of objs.values()) {
      ob.kind = X.kind(ob.cls, ob.p); ob.site = X.siteOfDn(ob.obj) || ((pick(ob.p, X.F.site) || {}).value || "");
      const r = pick(ob.p, X.F.release); if (r && (ob.kind === "node" || ob.kind === "other")) nodeRel[ob.site || X.short(ob.obj)] = r.value;
    }
    e.nodeRel = nodeRel;
    const m = relFor(e, rel), rels = Object.values(nodeRel);
    e.release = e.meta.release || e.meta.fileRelease || mostCommon(rels) || "";
    e.relSrc = e.meta.release ? "export header" : e.meta.fileRelease ? "node software version" : rels.length ? "node software version" : "";
    if (!e.release && m) { e.release = m.release; e.relSrc = "stated by you"; }
    e.vendor = e.meta.vendor || (m && m.vendor) || "";
    e.exportedMs = e.meta.exported ? TK.parseTime(e.meta.exported) : NaN;
    e.failed = e.errors.length > 0 && !objs.size; e.empty = !objs.size;
    e.held = !e.failed && !e.empty && !e.release;
    e.loaded = !e.failed && !e.empty && !e.held;
    e.why = e.failed ? e.errors.join("; ") : e.empty ? "no objects found" : e.held ? "no release stated in the export" : "";
    if (!e.vendor) e.vendor = "Vendor not stated";
    return e;
  };

  /* ---------- one cell view across exports ---------- */
  X.view = (exps) => {
    const cells = [], rels = [], exts = [], maps = new Map();
    const note = (e, item, cls, name) => { const k = [e.vendor, e.release, item, cls, name].join("\u0001"); maps.set(k, (maps.get(k) || 0) + 1); };
    for (const e of exps) {
      e.cells = []; e.byName = new Map(); e.extByName = new Map(); const byKey = new Map();
      for (const ob of e.objs.values()) {
        if (ob.kind !== "cell") continue;
        let name = X.short(ob.obj); if (/^\d{1,3}$/.test(name)) { const nm = pick(ob.p, X.F.name); name = nm ? nm.value : `${ob.site || "?"}-${name}`; }
        const key = `${ob.site}|${name}`.toUpperCase(); let c = byKey.get(key);
        if (!c) { c = { key: e.id + "|" + key, name, site: ob.site, e, vendor: e.vendor, release: e.nodeRel[ob.site] || e.release, tech: "", objs: [], p: {}, classes: [], nbr: [], flags: [] }; byKey.set(key, c); e.cells.push(c); cells.push(c); if (!e.byName.has(name.toUpperCase())) e.byName.set(name.toUpperCase(), c); }
        c.objs.push(ob); if (!c.classes.includes(ob.cls)) c.classes.push(ob.cls); Object.assign(c.p, ob.p); ob.cell = c;
      }
      for (const c of e.cells) {
        c.tech = X.tech(c.classes.join(" "), c.p) || X.tech("", c.p) || "";
        const T = c.tech || "LTE", cls = c.classes.join("+");
        const g = (item, pats) => { const r = pick(c.p, pats); if (r) note(e, item, cls, r.name); return r; };
        let code = g("Code (PCI, PSC)", X.F.code[T] || X.F.code.LTE);
        if (!code && T === "LTE") { const gr = pick(c.p, [/cellIdGroup$/i]), sb = pick(c.p, [/subCellId$/i]); if (gr && sb && Number.isFinite(TK.num(gr.value)) && Number.isFinite(TK.num(sb.value))) { code = { name: `3 × ${gr.name} + ${sb.name}`, value: String(3 * TK.num(gr.value) + TK.num(sb.value)) }; note(e, "Code (PCI, PSC)", cls, code.name + " (TS 36.211 §6.11)"); } }
        c.code = code ? TK.num(code.value) : NaN; c.codeName = code ? code.name : "";
        const car = g("DL carrier", X.F.carrier[T] || []); c.carrier = car ? TK.num(car.value) : NaN; c.carrierName = car ? car.name : "";
        const bd = g("Band", X.F.band); c.bandStated = bd ? X.bandNum(bd.value) : NaN;
        c.bandsCalc = TK.cfg.bandsOfT(c.carrier, T);
        c.band = Number.isFinite(c.bandStated) ? c.bandStated : c.bandsCalc.length === 1 ? c.bandsCalc[0] : NaN; c.bandSrc = Number.isFinite(c.bandStated) ? "stated" : c.bandsCalc.length ? "from carrier" : "";
        const tac = g("TAC / LAC", X.F.tac); c.tac = tac ? String(tac.value) : "";
        const tl = g("Tilt", X.F.tilt); c.tilt = tl ? TK.num(tl.value) : NaN;
        const pw = g("Max power", X.F.power); c.power = pw ? TK.num(pw.value) : NaN;
        const ad = g("Admin state", X.F.admin); c.admin = ad ? ad.value : "";
        const ci = g("Cell id", X.F.cid); c.cid = ci ? String(ci.value) : "";
        c.nodeId = "";
        for (const ob of c.objs) { let dn = ob.obj; for (let k = 0; k < 8 && !c.nodeId; k++) { dn = X.parent(dn); if (!dn) break; const po = e.objs.get(dn); const ni = po && pick(po.p, X.F.nodeId); if (ni) { c.nodeId = String(ni.value); note(e, "Node id", po.cls, ni.name); } } if (c.nodeId) break; }
        if (!c.nodeId) { const ni = pick(c.p, X.F.nodeId); if (ni) c.nodeId = String(ni.value); }
      }
      for (const ob of e.objs.values()) {
        if (ob.kind === "external") {
          const T = X.tech(ob.cls, ob.p) || "LTE"; const po = e.objs.get(X.parent(ob.obj));
          const num = (pats) => { const r = pick(ob.p, pats); return r ? TK.num(r.value) : NaN; };
          const tac = pick(ob.p, X.F.tac), cid = pick(ob.p, X.F.cid), nid = pick(ob.p, X.F.nodeId) || (po && pick(po.p, X.F.nodeId));
          const x = { e, ob, name: X.short(ob.obj), tech: T, code: num(X.F.code[T] || X.F.code.LTE), carrier: num(X.F.carrier[T] || []), tac: tac ? String(tac.value) : "", cid: cid ? String(cid.value) : "", nodeId: nid ? String(nid.value) : "", holder: po ? X.short(po.obj) : "" };
          exts.push(x); if (!e.extByName.has(x.name.toUpperCase())) e.extByName.set(x.name.toUpperCase(), x); ob.ext = x;
        }
      }
      for (const ob of e.objs.values()) {
        if (ob.kind !== "relation") continue;
        let src = null, dn = ob.obj;
        for (let k = 0; k < 4 && !src; k++) { dn = X.parent(dn); if (!dn) break; const po = e.objs.get(dn); if (po && po.cell) src = po.cell; }
        if (!src) { const s = pick(ob.p, X.F.source); if (s) src = e.byName.get(String(s.value).toUpperCase()) || null; }
        const t = pick(ob.p, X.F.target); if (t) note(e, "Neighbour target", ob.cls, t.name);
        rels.push({ e, ob, src, raw: t ? String(t.value) : X.short(ob.obj), via: t ? t.name : "object name" });
      }
    }
    // resolve every relation inside its own export: a cell it defines, an external definition it holds, or nothing
    const allByName = new Map(); cells.forEach((c) => { const k = c.name.toUpperCase(); if (!allByName.has(k)) allByName.set(k, []); allByName.get(k).push(c); });
    for (const r of rels) {
      const e = r.e; const exact = X.isDn(r.raw) ? e.objs.get(r.raw) : null; const nm = X.short(r.raw).toUpperCase(); const extKey = X.isDn(r.raw) && /^ext|external/i.test(X.lastKey(r.raw));
      if (exact && exact.cell) { r.kind = "internal"; r.cell = exact.cell; }
      else if (exact && exact.ext) { r.kind = "external"; r.ext = exact.ext; }
      else if (!extKey && e.byName.get(nm) && (!X.isDn(r.raw) || !X.siteOfDn(r.raw) || X.siteOfDn(r.raw).toUpperCase() === (e.byName.get(nm).site || "").toUpperCase())) { r.kind = "internal"; r.cell = e.byName.get(nm); }
      else if (e.extByName.get(nm)) { r.kind = "external"; r.ext = e.extByName.get(nm); }
      else { r.kind = "missing"; r.elsewhere = (allByName.get(nm) || []).filter((c) => c.e !== e); }
      r.tname = r.cell ? r.cell.name : r.ext ? r.ext.name : X.short(r.raw);
      if (r.src) r.src.nbr.push(r);
    }
    // every external definition checked against the real cell, found by name, then by node id and cell id
    const byGid = new Map(); cells.forEach((c) => { if (c.nodeId && c.cid) { const k = `${c.tech}|${c.nodeId}|${c.cid}`; if (!byGid.has(k)) byGid.set(k, []); byGid.get(k).push(c); } });
    for (const x of exts) {
      let real = (allByName.get(x.name.toUpperCase()) || []).find((c) => c.e !== x.e) || null; let how = real ? "name" : "";
      if (!real && x.nodeId && x.cid) { const g = (byGid.get(`${x.tech}|${x.nodeId}|${x.cid}`) || []).find((c) => c.e !== x.e); if (g) { real = g; how = "node id and cell id"; } }
      x.real = real; x.how = how; x.diffs = [];
      if (real) {
        if (Number.isFinite(x.code) && Number.isFinite(real.code) && x.code !== real.code) x.diffs.push({ item: "code", def: x.code, real: real.code, name: real.codeName });
        if (Number.isFinite(x.carrier) && Number.isFinite(real.carrier) && x.carrier !== real.carrier) x.diffs.push({ item: "carrier", def: x.carrier, real: real.carrier, name: real.carrierName });
        if (x.tac && real.tac && TK.num(x.tac) !== TK.num(real.tac)) x.diffs.push({ item: "tac", def: x.tac, real: real.tac });
      }
      x.status = !real ? "unverified" : x.diffs.length ? "stale" : "ok";
    }
    const mapping = Array.from(maps.entries()).map(([k, n]) => { const [vendor, release, item, cls, name] = k.split("\u0001"); return { vendor, release, item, cls, name, n }; });
    return { cells, rels, exts, allByName, byGid, mapping };
  };

  /* ---------- plan and inventory files: CSV, spreadsheet, or flat XML (one element per row, values as attributes or leaf children) ---------- */
  X.tableOf = async (f) => {
    if (f.kind !== "xml") return f.table();
    const d = new DOMParser().parseFromString(f.text(), "application/xml"); if (d.getElementsByTagName("parsererror").length) throw new Error(`${f.name}: XML could not be parsed`);
    const rows = [], heads = [];
    Array.from(d.getElementsByTagName("*")).forEach((el) => { const v = {}; Array.from(el.attributes || []).forEach((a) => { if (!/^xmlns/.test(a.name)) v[a.name] = a.value; }); Array.from(el.children).forEach((c) => { if (!c.children.length) v[c.localName] = c.textContent.trim(); }); const ks = Object.keys(v); if (ks.length >= 3 && Array.from(el.children).every((c) => !c.children.length)) { ks.forEach((k) => { if (!heads.includes(k)) heads.push(k); }); rows.push(v); } });
    return new TK.Table(f.name, heads, rows.map((r) => heads.map((h) => (r[h] === undefined ? "" : r[h]))));
  };

  /* ---------- a CF workbook read back as a previous load ---------- */
  X.readWorkbook = async (f) => {
    if (f.kind !== "xlsx") return null;
    const sh = await TK.xlsx.read(f.bytes); const log = sh.find((s) => /^load log$/i.test(s.name));
    const cls = sh.filter((s) => s.rows.length > 1 && String(s.rows[0][0]) === "Object" && String(s.rows[0][5]) === "Class");
    if (!cls.length) return null;
    const meta = {}; if (log && log.rows.length > 1) { const h = log.rows[0].map(String); const iv = h.indexOf("Vendor"), ir = h.indexOf("Release"), ix = h.indexOf("Exported"), is = h.indexOf("Status"); log.rows.slice(1).forEach((r) => { if (is >= 0 && !/^loaded/i.test(String(r[is]))) return; const v = String(r[iv] || ""); if (!meta[v]) meta[v] = { release: String(r[ir] || ""), exported: String(r[ix] || "") }; }); }
    const by = new Map();
    for (const s of cls) {
      const h = s.rows[0].map(String);
      for (const r of s.rows.slice(1)) {
        const v = String(r[3] || "Vendor not stated"); let e = by.get(v);
        if (!e) { e = { id: 1000 + by.size, file: f.name, entry: "", name: `${f.name} · ${v}`, recs: [], meta: { vendor: v, release: String(r[4] || (meta[v] || {}).release || ""), exported: (meta[v] || {}).exported || "" }, errors: [], style: "earlier workbook" }; by.set(v, e); }
        for (let i = 6; i < h.length; i++) if (r[i] !== "" && r[i] !== undefined) e.recs.push({ obj: String(r[0]), cls: String(r[5]), param: h[i], value: String(r[i]) });
      }
    }
    return Array.from(by.values()).map((e) => X.organise(e, []));
  };

  /* ---------- change history between two loads, vendor by vendor ---------- */
  X.changes = (cur, prev) => {
    const V = (s) => String(s || "").trim().toLowerCase();
    const vend = TK.uniq(cur.filter((e) => e.loaded).map((e) => V(e.vendor))).filter((v) => prev.some((p) => p.loaded && V(p.vendor) === v));
    const rows = []; const span = {};
    for (const v of vend) {
      const A = new Map(), B = new Map();
      prev.filter((p) => p.loaded && V(p.vendor) === v).forEach((p) => p.objs.forEach((ob, k) => A.set(k, ob)));
      cur.filter((e) => e.loaded && V(e.vendor) === v).forEach((e) => e.objs.forEach((ob, k) => B.set(k, ob)));
      const vName = (cur.find((e) => V(e.vendor) === v) || {}).vendor || v;
      TK.cfg.diff(A, B).forEach((d) => { const ob = B.get(d.obj) || A.get(d.obj); rows.push(Object.assign({ vendor: vName, cls: d.cls || (ob ? ob.cls : ""), name: X.short(d.obj), site: ob ? ob.site : "" }, d)); });
      const t0 = Math.max(...prev.filter((p) => p.loaded && V(p.vendor) === v).map((p) => p.exportedMs).filter(Number.isFinite)), t1 = Math.max(...cur.filter((e) => e.loaded && V(e.vendor) === v).map((e) => e.exportedMs).filter(Number.isFinite));
      span[vName] = { from: t0, to: t1 };
    }
    const notCompared = TK.uniq(cur.filter((e) => e.loaded && !vend.includes(V(e.vendor))).map((e) => e.vendor));
    return { rows, span, vendors: vend, notCompared };
  };
})();

/* @engines: cf */
/* OM-04 Daily RAN Report */
(function () {
  const nS = (n, e) => (String(n) === "1" ? "" : e || "s");
  const locDay = (t) => TK.fmtTime(t + TK.time.defaultOffset * 60000, { dateOnly: true });   // the local calendar day of a moment
  const H = 3600000, DAY = 86400000, MIN = 60000;
  const RF_L = { power: "power", transmission: "transmission", rf: "RF path", board: "board", outage: "outage" };
  const openT = (t) => t.type === "incident" && !/closed|resolved/i.test(t.status), newT = (res) => res.tickets.filter((t) => t.type === "incident" && t.opened > res.repT - DAY && t.opened <= res.repT);
  const dlab = (t) => TK.fmtTime(t + 12 * H, { dateOnly: true });          // a local midnight in any zone within ±12 h lands on its own date
  const short = (t) => { const d = new Date(t + 12 * H); return `${String(d.getUTCDate()).padStart(2, "0")} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}`; };
  const CAUSE = [["power", /mains|power|battery|rectifier|generator/i], ["transmission", /transmission|link down|backhaul|microwave/i], ["rf", /vswr|pim|intermod|antenna|feeder/i], ["board", /board|reset|restart|unit fault/i], ["outage", /out of service|cell down|cell unavailable|site down/i]];
  const causeOf = (n) => { for (const [k, re] of CAUSE) if (re.test(n)) return k; return "other"; };

  /* ---------- sample: 50 sites in 5 clusters, 30 days of daily PM, 8 days of alarms, two nightly snapshots, tickets, yesterday's actions; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(1004), tz = 2 * H;
    const sites = TK.range(50).map((i) => ({ n: 101 + i, cl: "C" + (1 + Math.floor(i / 10)) }));
    const cells = sites.flatMap((s) => [1, 2, 3].map((k) => ({ name: `L${s.n}${k}`, site: `S${s.n}`, cl: s.cl, w: 0.6 + rnd() * 0.8, drop0: 0.45 + rnd() * 0.3 })));
    const C = (n) => cells.find((c) => c.name === n);
    const D = Date.UTC(2026, 9, 10) - tz;                                   // the report day, local midnight
    const days = TK.range(30).map((i) => D - (29 - i) * DAY);
    const bad = { L1052: "tilt", L1251: "a3", L1182: "vswr", L1183: "vswr", L1421: "x", L1312: "x", L1473: "x" };
    ["L1351", "L1352", "L1353"].forEach((n) => (bad[n] = "power")); bad.L1341 = "power";
    const cl = (x) => Math.round(x);
    const pm = [];
    days.forEach((t) => cells.forEach((c) => { const today = t === D; const traffic = c.w * (0.92 + 0.16 * rnd()); const att = cl(52000 * traffic), succ = cl(att * (0.9962 - 0.0015 * rnd())), rel = cl(48000 * traffic); let dr = c.drop0 * (0.85 + 0.3 * rnd()); let unav = rnd() < 0.02 ? cl(120 + rnd() * 600) : 0; let s2 = succ;
      if (today && bad[c.name]) { const b = bad[c.name]; if (b === "tilt" || b === "a3") dr *= 2.6; if (b === "vswr") dr *= 2.1; if (b === "x") dr *= 1.9; if (b === "power") { unav = cl(3600 + rnd() * 1800); s2 = cl(succ * 0.985); } }
      const d = new Date(t + tz); pm.push([`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`, c.name, att, s2, rel, Math.round(rel * dr) / 100, unav, Math.round(traffic * 9200)]); }));
    const kpi = [["Accessibility", "100*rrc_conn_succ/rrc_conn_att", "%", "higher", 99.0], ["Drop rate", "100*erab_rel_abnormal/erab_rel_total", "%", "lower", 1.0], ["Availability", "100*(1-cell_unavail_s/86400)", "%", "higher", 99.9]];
    // alarms: eight days, a busier night before the report
    const al = []; const A = (t, obj, name, sev, dur) => al.push([new Date(t).toISOString().slice(0, 19) + "Z", Number.isFinite(dur) ? new Date(t + dur * MIN).toISOString().slice(0, 19) + "Z" : "", obj, sev, name]);
    const rep = D + DAY + 7 * H;                                           // 07:00 the morning after
    for (let d = 7; d >= 0; d--) { const end = rep - d * DAY, n = d === 0 ? 37 : 21 + Math.floor(rnd() * 7); for (let i = 0; i < n; i++) { const s = sites[Math.floor(rnd() * 50)]; const x = [["Cabinet", "High temperature", "minor"], ["Cabinet", "Door open", "warning"], ["Clock", "Clock synchronisation degraded", "minor"], ["Node", "NE heartbeat lost", "major"]][Math.floor(rnd() * 4)]; if (d === 0 && i < 6) continue; A(end - rnd() * DAY, `S${s.n}/${x[0]}`, x[1], x[2], 2 + rnd() * 40); } }
    A(D + 20 * H, "S135/Power system", "Mains power failure", "critical", 340); A(D + 20.5 * H, "S135/Battery", "Battery low voltage", "major", 310); ["1", "2", "3"].forEach((k) => A(D + 20.9 * H, `S135/Cell ${k}`, "Cell out of service", "critical", 75 + rnd() * 20)); A(D + 21 * H, "S134/Cell 1", "Cell out of service", "critical", 64);
    A(D + 9 * H, "S118/Sector 2/RF unit", "VSWR threshold crossed", "major", 300); A(D + 13 * H, "S118/Sector 3/RF unit", "VSWR threshold crossed", "major", 240);
    // configuration: last night's and tonight's snapshots, a neighbour campaign under CR-7781 and three changes nobody recorded
    const snap = (iso, after) => { const rows = []; sites.forEach((s) => { rows.push([`NE=S${s.n}`, "site", "enb_id", 10000 + s.n]); cells.filter((c) => c.site === `S${s.n}`).forEach((c) => { const dn = `NE=S${s.n},CELL=${c.name}`; rows.push([dn, "cell", "elec_tilt_deg", after && c.name === "L1052" ? 7 : 4], [dn, "cell", "max_tx_power_dbm", after && c.name === "L1013" ? 40 : 43]); const rp = `${dn},REPORT=A3`; rows.push([rp, "report_config", "a3Offset", after && c.name === "L1251" ? 8 : 3], [rp, "report_config", "hysteresis", after && ["L1211", "L1212", "L1213", "L1221"].includes(c.name) ? 4 : 6]); const nb = cells.filter((t) => t.cl === c.cl && t.site !== c.site).slice(0, after && c.cl === "C2" ? 7 : 2); nb.forEach((t) => rows.push([`${dn},NBR=${t.name}`, "neighbour", "target_cell", t.name])); }); }); return `# vendor: Sample vendor A; release: A-23.4; exported: ${iso}; export: nightly snapshot (illustrative)\r\n` + TK.csv.stringify(["object", "class", "parameter", "value"], rows); };
    const tickets = [["CR-7781", "Change", "C2", "2026-10-10 21:00", "2026-10-10 23:30", "Implemented", "RNO North", "Neighbour optimisation, cluster C2"], ["CR-7784", "Change", "L1211;L1212;L1213;L1221", "2026-10-10 22:00", "2026-10-10 22:30", "Implemented", "RNO North", "Hysteresis to 2 dB on four cells"], ["INC-55102", "Incident", "S135", "2026-10-10 22:10", "", "Open", "NOC", "Mains failure, cells down"], ["INC-55097", "Incident", "S118", "2026-10-10 11:30", "", "Open", "NOC", "VSWR alarms sector 2"], ["INC-55090", "Incident", "S127", "2026-10-09 08:15", "", "Open", "NOC", "Transmission flaps"], ["INC-55104", "Incident", "S146", "2026-10-11 01:20", "", "Open", "NOC", "Door alarm repeated"], ["INC-55105", "Incident", "S109", "2026-10-11 03:05", "", "Open", "NOC", "Heartbeat lost"], ["INC-55106", "Incident", "S141", "2026-10-11 05:40", "", "Open", "NOC", "Temperature high"]];
    const owners = cells.map((c) => [c.name, c.site, c.cl, { C1: "RNO North", C2: "RNO North", C3: "RNO Central", C4: "RNO South", C5: "RNO South" }[c.cl], { C1: "Field team A", C2: "Field team A", C3: "Field team B", C4: "Field team C", C5: "Field team C" }[c.cl]]);
    const prev = TK.xlsx.write([{ name: "Actions", headers: ["#", "Cell or site", "Action", "Type", "Owner", "Due", "Status"], rows: [[1, "S127", "Transmission flaps: field visit to the microwave link", "field", "Field team B", "2026-10-10", "Open"], [2, "L1421", "Drop rate up two days: check neighbours and interference", "remote", "RNO South", "2026-10-10", "Open"], [3, "S102", "Door alarm: confirm site access log", "remote", "NOC", "2026-10-10", "Closed"]] }], { title: "Action list 10 Oct (illustrative)" });
    return {
      pm: [{ name: "ran_pm_daily_30d.csv", data: TK.csv.stringify(["date", "cell", "rrc_conn_att", "rrc_conn_succ", "erab_rel_total", "erab_rel_abnormal", "cell_unavail_s", "dl_volume_mb"], pm) }],
      kpi: [{ name: "kpi_formula_sheet.csv", data: TK.csv.stringify(["kpi", "formula", "unit", "better", "target"], kpi) }],
      alarms: [{ name: "fm_history_8d.csv", data: TK.csv.stringify(["raised_time", "cleared_time", "managed_object", "severity", "alarm_name"], al) }],
      cm: [{ name: "snapshot_2026-10-10.csv", data: snap("2026-10-10T02:00:00+02:00", false) }, { name: "snapshot_2026-10-11.csv", data: snap("2026-10-11T02:00:00+02:00", true) }],
      tickets: [{ name: "itsm_ran_open_and_changes.csv", data: TK.csv.stringify(["id", "type", "objects", "opened", "implemented_end", "status", "owner", "summary"], tickets) }],
      owners: [{ name: "cells_clusters_owners.csv", data: TK.csv.stringify(["cell", "site", "cluster", "owner", "field_team"], owners) }],
      prev: [{ name: "action_list_10Oct.xlsx", data: prev }],
    };
  }

  /* ---------- readers ---------- */
  async function readTickets(ctx, files) {
    const out = [];
    for (const f of files || []) { const tb = await f.table(); const I = (re) => tb.idx(re); const ix = { id: I([/^(id|number|ticket|change[ _]?id|incident[ _]?id)$/i]), ty: I([/^(type|category|class)$/i]), o: I([/^(objects?|ci|cells?|sites?|affected|location)$/i]), op: I([/^(opened|created|start|planned[ _]?start)$/i, /open|creat|start/i]), en: I([/end|implemented|closed|resolved/i]), st: I([/^(status|state)$/i]), ow: I([/owner|assignee|group/i]), su: I([/summary|title|description/i]) };
      tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); out.push({ id: g(ix.id), type: /change|cr|rfc/i.test(g(ix.ty) + g(ix.id)) ? "change" : "incident", objs: g(ix.o).split(/[;,| ]+/).filter(Boolean).map((x) => x.toUpperCase()), opened: TK.parseTime(g(ix.op)), end: TK.parseTime(g(ix.en)), status: g(ix.st), owner: g(ix.ow), what: g(ix.su) }); }); }
    return out;
  }
  async function readOwners(ctx, files) {
    const m = new Map();
    for (const f of files || []) { const tb = await f.table(); const I = (re) => tb.idx(re); const ix = { c: I([/^(cell|cell[ _]?name)$/i, /cell/i]), s: I([/^(site|site[ _]?id)$/i]), cl: I([/^(cluster|area|region)$/i]), o: I([/^(owner|team|remote[ _]?team)$/i]), ft: I([/field/i]) }; tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); if (g(ix.c)) m.set(g(ix.c).toUpperCase(), { cell: g(ix.c), site: g(ix.s), cl: g(ix.cl), owner: g(ix.o), field: g(ix.ft) }); }); }
    return m;
  }
  async function readPrev(ctx, files) {
    const out = [];
    for (const f of files || []) { const sh = f.kind === "xlsx" ? await f.sheets() : [await f.table()]; sh.forEach((tb) => { const I = (re) => tb.idx(re); const ix = { o: I([/^(cell or site|cell|site|object|where)$/i]), a: I([/^(action|what)$/i]), ty: I([/^(type)$/i]), ow: I([/^(owner)$/i]), du: I([/^(due)$/i]), st: I([/^(status|state)$/i]) }; if (ix.a < 0) return; tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); if (g(ix.a)) out.push({ where: g(ix.o), what: g(ix.a), type: g(ix.ty), owner: g(ix.ow), due: g(ix.du), status: g(ix.st) || "Open" }); }); }); }
    return out;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, X = TK.cfx;
    ctx.step(0, "run");
    const missing = [];
    const ds = (F.pm || []).length ? await TK.kpi.load(ctx, F.pm) : null;
    let defs = []; for (const f of F.kpi || []) defs = defs.concat(TK.kpi.defsFromTable(await f.table()));
    const AL = (F.alarms || []).length ? await TK.alarm.load(ctx, F.alarms, {}) : null;
    const snaps = (F.cm || []).length ? (await X.read(ctx, F.cm, {})).filter((e) => e.loaded || e.held).sort((a, b) => a.exportedMs - b.exportedMs) : [];
    const tickets = await readTickets(ctx, F.tickets), owners = await readOwners(ctx, F.owners), prev = await readPrev(ctx, F.prev);
    if (!ds && !AL && !snaps.length) ctx.fail("None of the four feeds is here.", [{ what: "Daily PM files", how: "OSS PM export (ENM, U2020/MAE, NetAct, UME): 3GPP XML or CSV, the previous day and the days before." }, { what: "Alarm history", how: "OSS fault export, the previous 24 h or more." }, { what: "Configuration snapshot", how: "Nightly OSS bulk CM export, tonight's and last night's." }]);
    if (ds && !defs.length) ctx.fail("The PM files need the KPI formula sheet: the report never guesses a formula.", [{ what: "KPI formula sheet", how: "Spreadsheet: KPI, formula in your counter names, unit, better (higher or lower), target." }]);
    ctx.step(0, "ok", `${ds ? `PM: ${TK.fmt(ds.rows.length)} values, ${ds.objs.length} cells` : "no PM"}; ${AL ? `alarms: ${TK.fmt(AL.events.length)}` : "no alarms"}; ${snaps.length} snapshot${nS(snaps.length)}; ${tickets.length} ticket${nS(tickets.length)}; ${owners.size ? `${owners.size} cells with owners` : "no owners"}`);
    // step 1: feeds complete?
    ctx.step(1, "run");
    const repT = Math.max(AL ? AL.end : -Infinity, snaps.length ? snaps[snaps.length - 1].exportedMs : -Infinity, ds ? ds.to + DAY : -Infinity);
    const D = ds ? ds.to : Math.floor((repT - 12 * H) / DAY) * DAY;
    if (!ds) missing.push({ feed: "Daily PM", why: "no PM file: worst cells and KPI tiles cannot be built" });
    else { if (ds.step < 80000) ctx.fail(`The PM files hold one value every ${TK.fmt(ds.step / 60)} minutes; this report compares whole days.`, [{ what: "Daily PM files", how: "Export the same counters with a daily granularity, or total them per day first." }]); const onD = TK.uniq(ds.rows.filter((r) => r.t === D).map((r) => r.obj)).length; if (onD < ds.objs.length) missing.push({ feed: "Daily PM", why: `${ds.objs.length - onD} cell${nS(ds.objs.length - onD)} ${ds.objs.length - onD === 1 ? "has" : "have"} no row for ${dlab(D)}` }); if (TK.uniq(ds.rows.map((r) => r.t)).length < 8) missing.push({ feed: "Daily PM", why: "fewer than 7 days before the report day, so the comparison with the last week rests on the days that are there" }); }
    if (!AL) missing.push({ feed: "Alarm history", why: "no alarm export: overnight alarms are not counted" }); else if (AL.end < repT - 12 * H) missing.push({ feed: "Alarm history", why: `the export ends ${TK.fmtTime(AL.end)}, more than 12 hours before the report` });
    if (snaps.length < 2) missing.push({ feed: "Configuration snapshot", why: snaps.length ? "only one snapshot: no difference since yesterday" : "no snapshot: changes are not listed" });
    if (!tickets.length) missing.push({ feed: "Open RAN tickets", why: "no ITSM export: changes cannot be matched to records, open tickets not linked" });
    if (!owners.size) missing.push({ feed: "Cells and owners", why: "no table: actions go to a general team name, and a cell is tied to its site through the snapshot only" });
    ctx.step(1, missing.length ? "warn" : "ok", missing.length ? `missing or short: ${missing.map((m) => m.feed).join(", ")}; flagged at the top of the report` : "every feed is present for the report day");
    // step 2: time to UTC
    ctx.step(2, "ok", `the KPIs are those of ${dlab(D)}; the latest record in the files is of ${TK.fmtTime(repT)}, and the last 24 hours are counted back from it`);
    // step 3: compared with yesterday and the week before
    ctx.step(3, "run");
    const siteOfCell = new Map(); snaps.forEach((sn) => sn.objs.forEach((ob, dn) => { if (ob.kind === "cell") siteOfCell.set(X.short(dn).toUpperCase(), X.siteOfDn(dn) || ob.site || ""); }));
    const siteNames = TK.uniq(Array.from(owners.values()).map((c) => c.site).concat(Array.from(siteOfCell.values())).filter(Boolean).map((s) => s.toUpperCase())), siteSet = new Set(siteNames);
    const cellInfo = (name) => owners.get(String(name).toUpperCase()) || { cell: name, site: siteOfCell.get(String(name).toUpperCase()) || "", cl: "", owner: "", field: "" };
    const minT = Number.isFinite(TK.num(o.minT)) ? TK.num(o.minT) : 0, thr = Number.isFinite(TK.num(o.thr)) ? TK.num(o.thr) : 0;
    let worst = [], netDays = [], tab = null, noBase = 0, lowT = 0;
    if (ds) {
      tab = TK.kpi.table(ds, defs, { period: "raw" });
      const trafC = ds.counters.find((c) => /att|attempt/i.test(c)) || ds.counters[0];
      const traffic = new Map(); ds.rows.filter((r) => r.counter === trafC && r.t === D).forEach((r) => traffic.set(r.obj, r.value));
      tab.objs.forEach((ob) => { const why = []; let cmp = 0; defs.forEach((d) => { const s = ob.series[d.name] || []; const today = s.find((p) => p.t === D); const base = s.filter((p) => p.t < D && p.t >= D - 7 * DAY && Number.isFinite(p.v)); if (!today || !Number.isFinite(today.v) || !base.length) return; cmp++; const b = TK.sum(base.map((p) => p.v)) / base.length; const worse = d.better === "lower" ? today.v - b : b - today.v; const out = Number.isFinite(d.target) ? (d.better === "lower" ? today.v > d.target : today.v < d.target) : true; if (out && worse >= thr) why.push({ kpi: d.name, v: today.v, b, d, worse }); }); if (!cmp) noBase++; if (why.length && minT > 0 && !((traffic.get(ob.obj) || 0) >= minT)) lowT++; else if (why.length) worst.push({ cell: ob.obj, why, info: cellInfo(ob.obj), score: TK.sum(why.map((w) => w.worse / Math.max(0.01, Math.abs(w.b)))) }); });
      worst.sort((a, b) => b.score - a.score);
      // network level per day, ratio of sums
      const days = TK.uniq(ds.rows.map((r) => r.t)).sort((a, b) => a - b);
      netDays = days.map((t) => { const c = {}; ds.rows.filter((r) => r.t === t && Number.isFinite(r.value)).forEach((r) => (c[r.counter] = (c[r.counter] || 0) + r.value)); const n = TK.uniq(ds.rows.filter((r) => r.t === t).map((r) => r.obj)).length; const v = {}; defs.forEach((d) => { const cc = Object.assign({}, c); if (/86400/.test(d.formula) && n) Object.keys(cc).forEach((k) => { cc[k] = cc[k] / n; }); v[d.name] = TK.kpi.val(d, { c: cc }); }); return { t, v }; });
      netDays.forEach((nd) => { nd.worst = 0; }); days.forEach((t, i) => { if (i < 7) return; let n = 0; tab.objs.forEach((ob) => { const bad = defs.some((d) => { const s = ob.series[d.name] || []; const today = s.find((p) => p.t === t); const base = s.filter((p) => p.t < t && p.t >= t - 7 * DAY && Number.isFinite(p.v)); if (!today || !base.length) return false; const b = TK.sum(base.map((p) => p.v)) / base.length; const worse = d.better === "lower" ? today.v - b : b - today.v; const out = Number.isFinite(d.target) ? (d.better === "lower" ? today.v > d.target : today.v < d.target) : true; return out && worse >= thr; }); if (bad) n++; }); netDays[i].worst = n; });
    }
    ctx.step(3, ds ? (worst.length ? "warn" : "ok") : "warn", ds ? `${worst.length} worst cell${nS(worst.length)} on ${dlab(D)}: past the target and at least ${thr} worse than their own last 7 days${minT ? `, with ${TK.fmt(minT)} or more in ${ds.counters.find((c) => /att|attempt/i.test(c)) || ds.counters[0]}` : ""}${lowT ? `; ${lowT} more left out for low traffic` : ""}${noBase ? `; ${noBase} without earlier days could not be compared` : ""}` : "no PM: skipped and flagged");
    // step 4: linked per cell: alarms, changes, tickets
    ctx.step(4, "run");
    const night = AL ? AL.events.filter((e) => e.raise > repT - DAY && e.raise <= repT) : [];
    const perDay = AL ? TK.range(8).map((k) => AL.events.filter((e) => e.raise > repT - (8 - k) * DAY && e.raise <= repT - (7 - k) * DAY).length) : [];
    const siteOfObj = (s) => { const u = String(s).toUpperCase(); for (const q of u.split(/[\/,;=\s]+/)) { if (siteSet.has(q)) return q; const c = owners.get(q); if (c && c.site) return c.site.toUpperCase(); if (siteOfCell.get(q)) return siteOfCell.get(q).toUpperCase(); } return siteNames.find((n) => u.includes(n)) || ""; };
    let changes = [];
    if (snaps.length >= 2) { const A = snaps[snaps.length - 2], B = snaps[snaps.length - 1]; changes = TK.cfg.diff(A.objs, B.objs).map((d) => { const cellName = (() => { let dn = d.obj; for (let k = 0; k < 5 && dn; k++) { const ob = B.objs.get(dn) || A.objs.get(dn); if (ob && ob.kind === "cell") return X.short(dn); dn = X.parent(dn); } return ""; })(); const info = cellName ? cellInfo(cellName) : { site: X.siteOfDn(d.obj), cl: "" }; return Object.assign({ made: (B.objs.get(d.obj) || A.objs.get(d.obj) || {}).cls || "", cell: cellName, site: (info.site || X.siteOfDn(d.obj) || "").toUpperCase(), cl: info.cl, from: A.exportedMs, to: B.exportedMs }, d); }); }
    changes.forEach((c) => { c.rec = tickets.filter((t) => t.type === "change" && Number.isFinite(t.opened) && t.opened <= c.to && (Number.isFinite(t.end) ? t.end : t.opened) >= c.from && t.objs.some((x) => x === (c.cell || "").toUpperCase() || x === c.site || (c.cl && x === c.cl.toUpperCase()))); });
    const unrec = changes.filter((c) => !c.rec.length);
    worst.forEach((w) => { const site = (w.info.site || "").toUpperCase(); w.alarms = night.concat(AL ? AL.events.filter((e) => e.raise > D && e.raise <= repT - DAY) : []).filter((e) => site && siteOfObj(e.obj) === site && causeOf(e.name) !== "other"); w.changes = changes.filter((c) => c.cell && c.cell.toUpperCase() === w.cell.toUpperCase()); w.tickets = tickets.filter((t) => t.type === "incident" && !/closed|resolved/i.test(t.status) && t.objs.some((x) => x === w.cell.toUpperCase() || x === site)); });
    ctx.step(4, "ok", `${night.length} new alarm${nS(night.length)} in the last 24 hours; ${changes.length} configuration change${nS(changes.length)}, ${unrec.length} with no change record${unrec.length ? ` (${unrec.filter((c) => worst.some((w) => c.cell && w.cell === c.cell)).length} on worst cells)` : ""}; ${newT({ tickets, repT }).length} incident ticket${nS(newT({ tickets, repT }).length)} opened in the same time`);
    // step 5: actions drafted, yesterday's open ones carried over
    ctx.step(5, "run");
    const actions = []; const due = (days) => locDay(repT + days * DAY); const res0 = { daily: ds && ds.step >= 86000 };
    const A = (where, what, type, owner, ev, src) => actions.push({ n: actions.length + 1, where, what, type, owner, due: due(type === "field" ? 1 : 0), status: "Open", ev, src });
    worst.forEach((w) => {
      const kp = w.why.map((x) => `${x.kpi} ${TK.fmt(x.v, 2)}${x.d.unit === "%" ? " %" : ""} (week before ${TK.fmt(x.b, 2)})`).join(", ");
      const ch = w.changes.filter((c) => !c.rec.length), al = w.alarms, tk = w.tickets, crs = TK.uniq(w.changes.flatMap((c) => c.rec.map((t) => t.id)));
      const seen = [AL && w.info.site ? "alarm" : "", snaps.length > 1 ? "change" : ""].filter(Boolean), none = seen.length ? ` with no ${seen.join(" or ")} beside it` : "", unk = !w.info.site ? "; its site is not known, so alarms could not be tied to it" : "";
      const cls = ["power", "transmission", "rf", "board", "outage"].find((k) => al.some((e) => causeOf(e.name) === k)) || "";
      if (ch.length) A(w.cell, `Unrecorded change on the cell: ${ch.map((c) => `${c.param} from ${c.a || "nothing"} to ${c.b || "nothing"}`).join(", ")}; confirm it or roll it back`, "remote", w.info.owner || "RNO", `${kp}; no change record`, "change");
      else if (cls === "outage") { if (!actions.some((x) => x.where === w.info.site && x.src === "outage")) A(w.info.site, `Cell outage at ${w.info.site} (${al.filter((e) => causeOf(e.name) === "outage").map((e) => `${e.obj.split("/").pop()} ${Number.isFinite(e.dur) ? "for " + Math.round(e.dur / MIN) + " min" : "still open"}`).join(", ")}) with no power or transmission alarm: check the cell logs and state history`, "remote", w.info.owner || "RNO", kp, "outage"); }
      else if (cls === "power" || cls === "transmission" || cls === "rf" || cls === "board") { if (!actions.some((a) => a.where === w.info.site && a.src === cls)) A(w.info.site, `${cls === "power" ? "Power system" : cls === "transmission" ? "Transmission link" : cls === "rf" ? "RF path" : "Board"} at ${w.info.site}: field visit${tk.length ? `, ticket ${tk.map((t) => t.id).join(", ")}` : ""}`, "field", w.info.field || "Field team", `${kp}; ${TK.uniq(al.map((e) => e.name)).slice(-2).join(", ")}`, cls); }
      else if (/avail/i.test(w.why[0].kpi)) A(w.cell, `Unavailable ${res0.daily ? `about ${Math.round(((100 - w.why[0].v) / 100) * 1440)} min ` : ""}${AL && w.info.site ? "with no alarm in the export" : "on the day"}: check the cell state history${AL ? " and that the alarm export covers it" : ""}${unk}`, "remote", w.info.owner || "RNO", kp, "kpi");
      else if (crs.length) A(w.cell, `${w.why[0].kpi} worse than its last 7 days after a recorded change (${crs.join(", ")}): check with its owner whether the change caused it`, "remote", w.info.owner || "RNO", kp, "kpi");
      else A(w.cell, `${w.why[0].kpi} worse than its last 7 days${none}: check traffic, neighbours and interference${unk}`, "remote", w.info.owner || "RNO", kp, "kpi");
    });
    const rest = new Map(); unrec.filter((c) => !worst.some((w) => c.cell && w.cell === c.cell)).forEach((c) => { const k = c.cell || c.site || c.obj; if (!rest.has(k)) rest.set(k, []); rest.get(k).push(c); });
    rest.forEach((cs, k) => { const c = cs[0]; A(k, `${cs.length === 1 ? "Unrecorded change" : `${cs.length} unrecorded changes`}: ${cs.slice(0, 3).map((q) => `${q.param} from ${q.a || "nothing"} to ${q.b || "nothing"}`).join(", ")}${cs.length > 3 ? " and more" : ""}; find who made ${cs.length === 1 ? "it" : "them"}`, "remote", cellInfo(c.cell).owner || "RNO", ds ? "no change record; the cell is not among the worst" : "no change record", "change"); });
    const carried = prev.filter((p) => !/closed|done|resolved/i.test(p.status)).map((p) => ({ n: 0, where: p.where, what: p.what, type: p.type || "remote", owner: p.owner, due: p.due, status: "Carried over", ev: "open in yesterday's list", src: "carry" }));
    carried.forEach((c) => { c.n = actions.length + 1; actions.push(c); });
    const nField = actions.filter((a) => a.type === "field").length;
    ctx.step(5, missing.length ? "warn" : "ok", `${actions.length} action${nS(actions.length)}: ${nField} field visit${nS(nField)}, ${actions.length - nField} remote${carried.length ? `; ${carried.length} carried over from yesterday` : ""}${missing.length ? `; the report opens with what is missing or short` : ""}`);
    return { lowT, noBase, D, repT, ds, defs, tab, worst, netDays, night, perDay, changes, unrec, tickets, actions, carried, missing, owners, snaps, minT, thr };
  }

  /* ---------- visuals ---------- */
  function tilesOf(res) {
    const av = res.defs.find((d) => /avail/i.test(d.name)); const nd = res.netDays; const last = nd[nd.length - 1], prev = nd[nd.length - 2];
    const t = [];
    if (av && last) t.push({ k: "Network availability", v: `${TK.fmt(last.v[av.name], 2)} %`, d: prev ? `${last.v[av.name] - prev.v[av.name] >= 0 ? "+" : ""}${TK.fmt(last.v[av.name] - prev.v[av.name], 2)} pt on the day before` : "", state: prev && last.v[av.name] < prev.v[av.name] ? "warn" : "good", spark: nd.slice(-7).map((x) => x.v[av.name]) });
    t.push({ k: "Worst cells", v: String(res.worst.length), d: nd.length > 1 ? `${res.worst.length - (nd[nd.length - 2].worst || 0) >= 0 ? "+" : ""}${res.worst.length - (nd[nd.length - 2].worst || 0)} on the day before` : "", state: res.worst.length ? "bad" : "good", spark: nd.slice(-7).map((x) => x.worst) });
    t.push({ k: "New alarms, last 24 hours", v: String(res.night.length), d: res.perDay.length > 1 ? `${res.night.length - res.perDay[res.perDay.length - 2] >= 0 ? "+" : ""}${res.night.length - res.perDay[res.perDay.length - 2]} on the 24 hours before` : "", state: res.night.length > TK.median(res.perDay.slice(0, -1).concat([0])) * 1.3 ? "bad" : "info", spark: res.perDay.slice(-7) });
    t.push({ k: "Configuration changes", v: String(res.changes.length), d: `${res.unrec.length} without a change record`, state: res.unrec.length ? "warn" : "good" });
    t.push({ k: "Actions proposed", v: String(res.actions.length), d: `${res.actions.filter((a) => a.type === "field").length} field, ${res.actions.filter((a) => a.type !== "field").length} remote`, state: "info" });
    t.push({ k: "Incident tickets opened", v: String(newT(res).length), d: `${res.tickets.filter(openT).length} open in all`, state: "info" });
    return t;
  }
  function worstSvg(res) {
    const ws = res.worst.slice(0, 14); if (!ws.length) return "";
    const w = 860, rh = 40, T = 26, h = T + ws.length * rh + 8; let s = `<text x="0" y="16" class="vs">Cell</text><text x="110" y="16" class="vs">What moved</text><text x="${w - 330}" y="16" class="vs">Linked</text>`;
    ws.forEach((x, i) => { const y = T + i * rh; const k = x.why[0]; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 6}" rx="7" fill="var(--soft)"/><text x="10" y="${y + 21}" class="vl">${TK.esc(x.cell)}</text><text x="110" y="${y + 21}" class="vl">${TK.esc(`${k.kpi} ${TK.fmt(k.v, 2)}${k.d.unit === "%" ? " %" : ""}`)}</text><text x="300" y="${y + 21}" class="vs">${TK.esc(`week before ${TK.fmt(k.b, 2)}${x.why.length > 1 ? `, and ${x.why.length - 1} more KPI${nS(x.why.length - 1)}` : ""}`)}</text>`;
      let lx = w - 330; const chip = (t, c) => { const cw = t.length * 7.4 + 16; s += `<rect x="${lx}" y="${y + 7}" width="${cw}" height="20" rx="10" fill="${c}"/><text x="${lx + 8}" y="${y + 21}" class="vb">${TK.esc(t)}</text>`; lx += cw + 6; };
      if (x.changes.some((c) => !c.rec.length)) chip("unrecorded change", "var(--red)"); else if (x.changes.length) chip("recorded change", "var(--blue)");
      if (x.alarms.length) { const k = ["power", "transmission", "rf", "board", "outage"].find((q) => x.alarms.some((e) => causeOf(e.name) === q)); if (k) chip(RF_L[k], "var(--amber)"); }
      if (x.tickets.length) chip(x.tickets[0].id, "var(--navy)"); });
    if (res.worst.length > ws.length) s += `<text x="0" y="${h + 12}" class="vs">${res.worst.length - ws.length} more cell${nS(res.worst.length - ws.length)} in the action list and the report</text>`;
    return TK.viz.svg(w, h + (res.worst.length > ws.length ? 20 : 0), s);
  }
  function trendsSvg(res) {
    const nd = res.netDays; if (nd.length < 2) return "";
    const xl = nd.map((x) => short(x.t));
    const av = res.defs.find((d) => /avail/i.test(d.name)) || res.defs[0];
    const a = TK.viz.line([{ name: av.name, values: nd.map((x) => x.v[av.name]), color: "var(--teal)" }], xl, { h: 190, ylabel: `${av.name}, whole network` });
    const b = TK.viz.line([{ name: "worst cells", values: nd.map((x, i) => (i < 7 ? NaN : x.worst)), color: "var(--red)" }], xl, { h: 170, ylabel: "Worst cells per day" });
    const c = res.perDay.length ? TK.viz.columns(res.perDay.map((n, i) => ({ label: short(res.repT + TK.time.defaultOffset * MIN - (7 - i) * DAY - 12 * H), value: n, color: i === res.perDay.length - 1 ? "var(--red)" : "var(--muted)" })), { h: 194, values: true, title: "New alarms per 24 hours" }) : "";
    return [a, b, c].filter(Boolean);
  }
  function stack(svgs) { const ps = svgs.map((s) => { const m = /viewBox="0 0 (\d+) (\d+)"/.exec(s); return { s, w: Number(m[1]), h: Number(m[2]) }; }); const W = 760, Ht = TK.sum(ps.map((p) => p.h)) + 16 * ps.length; let y = 0, body = ""; ps.forEach((p) => { body += `<g transform="translate(0 ${y})">${p.s.replace(/^<svg[^>]*>/, "").replace(/<\/svg>$/, "")}</g>`; y += p.h + 16; }); return TK.viz.svg(W, Ht, body); }

  function render(res, el) {
    if (res.missing.length) el.appendChild(TK.ui.card("Feeds missing or short", TK.ui.findings(res.missing.map((m) => ({ t: m.feed, x: m.why, tone: "red" }))), { note: "Read this first: the sections that depend on these feeds are empty or incomplete." }));
    el.append(TK.ui.tiles(tilesOf(res)));
    const ws = worstSvg(res); if (ws) el.appendChild(TK.ui.card(`Worst cells on ${dlab(res.D)}`, ws, { svg: ws, png: "Worst_Cells_Linked", src: "past the target and worse than their own last 7 days, with the alarms, changes and tickets around them" }));
    el.appendChild(TK.ui.card(`Action list for ${locDay(res.repT)}`, TK.ui.table(["#", "Where", "Action", "Type", "Owner", "Due", "Status", "Evidence"], res.actions.map((a) => [a.n, a.where, a.what, TK.ui.pill(a.type, a.type === "field" ? "amber" : "navy"), a.owner, a.due, a.status === "Carried over" ? TK.ui.pill("carried over", "red") : a.status, a.ev])), { note: res.owners.size ? "Owners come from your table of cells and owners." : "No owners table was loaded, so the owner is a general team name." }));
    const tr = trendsSvg(res); if (tr && tr.length) { const st = stack(tr); el.appendChild(TK.ui.card("Trends", st, { svg: st, png: "Trends", src: "top to bottom: network level, worst cells per day, new alarms per 24 hours (the last 24 hours in red)" })); }
    if (res.changes.length) { const by = {}; res.changes.forEach((c) => { const k = c.param === "(object)" ? `${c.kind === "added" ? "created" : "removed"}: ${c.made || "object"}` : c.param; by[k] = by[k] || { n: 0, un: 0 }; by[k].n++; if (!c.rec.length) by[k].un++; }); const bs = TK.viz.bars(Object.entries(by).sort((a, b) => b[1].n - a[1].n).slice(0, 8).map(([k, v]) => ({ label: k, sub: v.un ? `${v.un} with no change record` : "all recorded", value: v.n, text: String(v.n), color: v.un ? "var(--red)" : "var(--blue)" })), { lw: 260, vw: 60 }); el.appendChild(TK.ui.card("Configuration changes between the two snapshots", bs, { svg: bs, png: "Config_Changes", src: "the last snapshot against the one before; a record matches by cell, site or cluster and by time. Red: at least one without a record" })); }
    if (res.unrec.length) el.appendChild(TK.ui.card("Changes with no change record", TK.ui.table(["Cell or object", "Cluster", "Setting", "Before", "After", "On a worst cell"], res.unrec.map((c) => [c.cell || c.name || c.obj, c.cl, c.param, c.a, c.b, res.worst.some((w) => c.cell && w.cell === c.cell) ? TK.ui.pill("yes", "red") : ""]))));
  }

  /* ---------- deliverables ---------- */
  async function report(res, fmt) {
    const blocks = [];
    if (res.missing.length) blocks.push({ callout: { tone: "red", text: `Missing or short feeds: ${res.missing.map((m) => `${m.feed} (${m.why})`).join("; ")}.` } });
    blocks.push({ tiles: tilesOf(res).map((t) => ({ k: t.k, v: t.v, d: t.d })) });
    const ws = worstSvg(res); if (ws) blocks.push({ h: "Worst cells" }, { svg: ws, caption: "Past the target and worse than their own last 7 days, with what is linked to them" });
    blocks.push({ h: "Actions" }, { table: { headers: ["#", "Where", "Action", "Type", "Owner", "Due"], rows: res.actions.map((a) => [String(a.n), a.where, a.what, a.type, a.owner, a.due]) } });
    if (res.unrec.length) blocks.push({ h: "Changes with no change record" }, { table: { headers: ["Cell", "Setting", "Before", "After"], rows: res.unrec.map((c) => [c.cell || c.obj, c.param, String(c.a), String(c.b)]) } });
    const tr = trendsSvg(res); if (tr && tr.length) blocks.push({ h: "Trends" }, { svg: stack(tr), caption: "Network level, worst cells per day, new alarms per 24 hours" });
    return TK.makeDoc({ title: `RAN morning report, ${locDay(res.repT)}`, subtitle: `${res.worst.length} worst cell${nS(res.worst.length)}, ${res.night.length} new alarm${nS(res.night.length)}, ${res.changes.length} configuration change${nS(res.changes.length)}, ${res.actions.length} action${nS(res.actions.length)}`, meta: TK.reportMeta(TK.S.ctx), blocks }, fmt);
  }

  TK.tool({
    code: "OM-04", name: "Daily RAN Report", cat: "Operations & Maintenance",
    value: "Turns the daily KPIs, alarms, configuration snapshots and tickets into one morning report: the worst cells, what happened around each of them, and a list of actions with owners.",
    who: "For RAN performance teams and the engineer who runs the morning call.",
    intro: "Load yesterday's KPIs with the days before, the alarm history, the last two configuration snapshots and the ticket export. Each cell is compared with its own last seven days, then with the alarms, changes and tickets on it or on its site.",
    seeHint: "The cells that got worse, what is linked to each one, and who does what today",
    tz: 120,
    inputs: [
      { id: "pm", name: "Daily PM files", get: "performance export of your management system (ENM, U2020/MAE, NetAct, UME)", fmt: "3GPP XML, CSV or Excel with daily values per cell, for the report day and at least the seven days before", accept: ".xml,.csv,.xlsx,.zip,.txt" },
      { id: "kpi", name: "KPI formula sheet", get: "your performance team", fmt: "Table: KPI, formula in your own counter names, unit, better (higher or lower), target", accept: ".csv,.xlsx,.txt" },
      { id: "alarms", name: "Alarm history", get: "fault management export", fmt: "CSV or Excel for at least the last 24 hours, better eight days: raise time, clear time, object, severity, alarm name", accept: ".csv,.xlsx,.txt" },
      { id: "cm", name: "Configuration snapshots", get: "bulk configuration export of the management system", fmt: "XML or CSV, the last one and the one before", accept: ".xml,.csv,.txt,.zip,.xlsx" },
      { id: "tickets", name: "Open RAN tickets and changes", get: "ticket system (ServiceNow, Remedy or similar)", fmt: "CSV or Excel with incidents and changes: id, type, objects, opened, implemented end, status, owner, summary", accept: ".csv,.xlsx,.txt" },
      { id: "owners", name: "Cells, clusters and owners", get: "your radio network organisation", fmt: "CSV or Excel: cell, site, cluster, owner, field team", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "prev", name: "Yesterday's action list", get: "the action list saved from this page yesterday", fmt: "Excel; items that are not closed carry over", accept: ".xlsx,.csv", optional: true },
      { id: "thr", name: "Change that counts", get: "your worst-cell rule", fmt: "How much worse than its own last 7 days, in the unit of the KPI", field: { type: "number", value: 0.15, unit: "pt", step: 0.05, min: 0, sample: true } },
      { id: "minT", name: "Minimum traffic", get: "your worst-cell rule", fmt: "Connection attempts on the report day that a cell needs to be ranked; 0 ranks all", field: { type: "number", value: 20000, unit: "attempts", step: 1000, min: 0, sample: true } },
    ],
    steps: ["Integrity check", "Feeds complete?", "Time to UTC", "Compared with yesterday", "Linked per cell", "Actions drafted"],
    miss: "The report runs with the feeds you have and opens with a list of those that are missing or short.",
    limits: ["An alarm or change next to a bad cell is a lead, not a proven cause. The action says what to check, and the engineer decides.", "A change counts as recorded when a change record covers its cell, site or cluster in that time. The tool does not read whether the record describes that very setting.", "The two snapshots show the difference between two moments. A setting changed and put back in between stays invisible."],
    sources: [["3GPP TS 32.435", "https://www.3gpp.org/dynareport/32435.htm", "the XML layout of performance files"], ["3GPP TS 32.111-2", "https://www.3gpp.org/dynareport/32111-2.htm", "the fields of an alarm record"]],
    sample, run, render,
    facts: (r) => ({ day: dlab(r.D), worst: r.worst.map((w) => w.cell).join(" "), kpis_past: TK.sum(r.worst.map((w) => w.why.length)), availability: r.netDays.length ? (r.netDays[r.netDays.length - 1].v[(r.defs.find((d) => /avail/i.test(d.name)) || r.defs[0]).name]) : null, alarms_24h: r.night.length, alarms_per_day: r.perDay.join(" "), changes: r.changes.length, unrecorded: r.unrec.map((c) => `${c.cell}/${c.param}/${c.a}/${c.b}`).sort().join(" "), new_tickets: newT(r).map((t) => t.id).sort().join(" "), actions: r.actions.length, field: r.actions.filter((a) => a.type === "field").map((a) => a.where).sort().join(" "), carried: r.carried.map((c) => c.where).join(" ") }),
    verdict: (r) => {
      const f = r.actions.filter((a) => a.type === "field").length, on = r.unrec.filter((c) => r.worst.some((w) => c.cell && w.cell === c.cell)), n = r.actions.length, x = r.worst[0];
      const head = !r.ds ? "No KPI file was loaded, so no cell is ranked." : !r.worst.length ? `No cell was past its target and worse than its own last week on ${dlab(r.D)}.` : `<b>${r.worst.length} cell${nS(r.worst.length)} got worse on ${dlab(r.D)}</b>, first of all ${x.cell} (${x.why[0].kpi.toLowerCase()} ${TK.fmt(x.why[0].v, 2)}${x.why[0].d.unit === "%" ? " %" : ""} against ${TK.fmt(x.why[0].b, 2)}${x.why[0].d.unit === "%" ? " %" : ""} in the week before).`;
      const mid = r.unrec.length ? ` ${r.unrec.length} configuration change${r.unrec.length === 1 ? " has" : "s have"} <b>no change record</b>${on.length ? `, ${on.length === r.unrec.length ? (on.length === 1 ? "on one of these cells" : "all on these cells") : `${on.length} of them on these cells`}` : ""}.` : r.snaps.length > 1 ? ` ${r.changes.length ? "Every configuration change has a change record." : "The two snapshots are the same."}` : "";
      return `${head}${mid} ${n ? `Today's list holds ${n} action${nS(n)}${f ? (n === 1 ? ", a field visit" : `, ${f} of them ${f === 1 ? "a field visit" : "field visits"}`) : n === 1 ? ", a remote one" : ", all of them remote"}.` : "There is nothing to act on today."}`;
    },
    deliver: [
      { name: "RAN_Morning_Report", fmt: ["pdf", "html"], desc: "The report for the morning call: worst cells, actions, unrecorded changes and trends.", make: async (res, f) => ({ filename: TK.fileName(`RAN_Morning_Report_${locDay(res.repT)}`, f), data: await report(res, f) }) },
      { name: "Action_List", fmt: ["xlsx"], desc: "Every action with owner, due date and status. Load it tomorrow and the open items carry over.", make: async (res) => TK.xlsx.write([{ name: "Actions", headers: ["#", "Cell or site", "Action", "Type", "Owner", "Due", "Status", "Evidence"], rows: res.actions.map((a) => [a.n, a.where, a.what, a.type, a.owner, a.due, a.status, a.ev]) }], { title: "Action list" }) },
      { name: "Trends", fmt: ["png"], desc: "Network level, worst cells per day and alarms per day as one picture.", make: async (res) => { const tr = trendsSvg(res); if (!tr || !tr.length) throw new Error("Trends need several days of PM."); return (await TK.svgRaster(stack(tr), "png", 2)).bytes; } },
    ],
    money: { terms: [{ id: "a", label: "Hours saved per morning" }, { id: "b", label: "Working days" }, { id: "c", label: "Hourly cost" }, { id: "d", label: "Degradation avoided per year" }], ops: ["×", "×", "+"], expr: "a*b*c+d", result: "Value per year", note: "Take the hours your team spends today on collecting the same data, and leave the last term at zero if you cannot support it." },
    tech: ["Every morning before the operations call", "The day after a planned change, to see which cells reacted", "To find settings that somebody changed without a record", "To hand open items from one shift to the next"],
  });
})();
