/* Configuration workbench shared by the CF tools: every export read on its own with its vendor, release and export time;
   object kinds; one cell view across vendors; neighbour relations and external cell definitions resolved across exports. */
(function () {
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
          e.style = `spreadsheet, ${sheets.length} sheet(s)`;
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
/* CF-05 Change Script Builder */
(function () {
  const UNIT = { us: ["t", 1e-6], ms: ["t", 1e-3], s: ["t", 1], sec: ["t", 1], min: ["t", 60], db: ["db", 1], dbm: ["dbm", 1], hz: ["f", 1], khz: ["f", 1e3], mhz: ["f", 1e6], "%": ["pct", 1], deg: ["deg", 1], "°": ["deg", 1] };
  const normU = (u) => String(u || "").trim().toLowerCase();
  const conv = (v, from, to) => { const a = normU(from), b = normU(to); if (a === b) return v; const A = UNIT[a], B = UNIT[b]; if (!A || !B || A[0] !== B[0]) return NaN; return (v * A[1]) / B[1]; };
  const isNum = (v) => v !== "" && v !== null && v !== undefined && Number.isFinite(TK.num(v));
  const fmtNum = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));

  /* ---------- sample: change list CR-3120 for 800 cells, a fresh export, the reference with ranges and import syntax; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(505);
    const sites = TK.range(201).map((i) => 101 + i).filter((n) => n !== 180);   // S180 was dismantled last month
    const high = new Set(); while (high.size < 38) high.add(`${sites[Math.floor(rnd() * 60) + 40]}${1 + Math.floor(rnd() * 4)}`);
    const rows = [];
    sites.forEach((n) => { const ne = `NE=S${n}`; rows.push([ne, "site", "enb_id", 10000 + n], [ne, "site", "sw_release", "A-23.4"]); [1, 2, 3, 4].forEach((k) => { const c = `${n}${k}`, dn = `${ne},CELL=${c}`; rows.push([dn, "cell", "cell_id", k], [dn, "cell", "band", 3], [dn, "cell", "earfcn_dl", 1300]); const rp = `${dn},REPORT=A3`; rows.push([rp, "report_config", "hysteresis", high.has(c) ? 12 : 6], [rp, "report_config", "a3Offset", 3], [rp, "report_config", "timeToTrigger", 320]); }); });
    const cm = "# vendor: Sample vendor A; release: A-23.4; exported: 2026-10-11T01:00:00+02:00; export: target cells for CR-3120 (illustrative)\r\n" + csvT(["object", "class", "parameter", "value"], rows);
    const list = [];
    sites.forEach((n) => [1, 2, 3, 4].forEach((k) => { const c = `${n}${k}`; if (c === "2014") return; list.push(["CR-3120", c, "hysteresis", c === "1734" ? 16 : 2.5, "dB"]); }));
    list.splice(318, 0, ["CR-3120", "1802", "hysteresis", 2.5, "dB"]);
    const chg = xlsxT([{ name: "CR-3120", headers: ["change_id", "cell", "setting", "new_value", "unit"], rows: list }], { title: "Change list CR-3120 (illustrative)" });
    const ref = csvT(["class", "parameter", "release", "min", "max", "allowed_values", "scale", "unit", "syntax", "source"], [
      ["report_config", "hysteresis", "A-23.4", 0, 30, "", 0.5, "dB", '"{object}",{parameter},{value}', "TS 36.331 Hysteresis ::= INTEGER (0..30), value x 0.5 dB; import line: Sample vendor A bulk import (illustrative)"],
      ["report_config", "a3Offset", "A-23.4", -30, 30, "", 0.5, "dB", '"{object}",{parameter},{value}', "TS 36.331 a3-Offset INTEGER (-30..30), value x 0.5 dB"],
      ["report_config", "timeToTrigger", "A-23.4", "", "", "0;40;64;80;100;128;160;256;320;480;512;640;1024;1280;2560;5120", 1, "ms", '"{object}",{parameter},{value}', "TS 36.331 TimeToTrigger ::= ENUMERATED {ms0 ... ms5120}"],
    ]);
    return { chg: [{ name: "change_list_CR-3120.xlsx", data: chg }], cm: [{ name: "bulk_cm_target_cells_2026-10-11.csv", data: cm }], ref: [{ name: "parameter_reference_A-23.4.csv", data: ref }] };
  }

  /* ---------- readers ---------- */
  async function tabs(f) { if (f.kind === "xlsx") return (await f.sheets()).filter((t) => t.rows.length); return [await TK.cfx.tableOf(f)]; }
  async function readRef(ctx, files) {
    const rows = []; let noRel = 0;
    for (const f of files || []) for (const tb of await tabs(f)) {
      const ix = { p: tb.idx([/^(parameter|param|attribute|setting|parameter[ _]?name|name)$/i]), c: tb.idx([/^(class|mo[ _]?class|object[ _]?(type|class)|mo)$/i]), r: tb.idx([/^(release|sw[ _]?release|version|software[ _]?version)$/i]), mn: tb.idx([/^(min|minimum|range[ _]?min|lower)$/i]), mx: tb.idx([/^(max|maximum|range[ _]?max|upper)$/i]), l: tb.idx([/^(allowed[ _]?values|values|enum(eration)?|value[ _]?list)$/i]), sc: tb.idx([/^(scale|step|multiplier|resolution|factor)$/i]), u: tb.idx([/^(unit|units)$/i]), sy: tb.idx([/^(syntax|command[ _]?syntax|line[ _]?template|template|import[ _]?line)$/i]), s: tb.idx([/^(source|reference|document|page|section)$/i]) };
      if (ix.p < 0) { ctx.log(`${tb.name}: no parameter column, not used as a reference`, "w"); continue; }
      tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); const p = g(ix.p); if (!p) return; if (!g(ix.r)) { noRel++; return; } const list = g(ix.l) ? g(ix.l).split(/[;|]/).map((x) => x.trim()).filter((x) => x !== "") : null; rows.push({ param: p, cls: g(ix.c), release: g(ix.r), min: isNum(g(ix.mn)) ? TK.num(g(ix.mn)) : NaN, max: isNum(g(ix.mx)) ? TK.num(g(ix.mx)) : NaN, list, scale: isNum(g(ix.sc)) ? TK.num(g(ix.sc)) : 1, unit: g(ix.u), syntax: g(ix.sy), src: g(ix.s) || f.name, file: f.name }); });
    }
    if (noRel) ctx.log(`${noRel} reference row(s) without a release were not used`, "w");
    return rows;
  }
  async function readList(ctx, files) {
    const out = [];
    for (const f of files || []) for (const tb of await tabs(f)) {
      const ix = { id: tb.idx([/^(change[ _]?(id|request)|cr|id|ticket)$/i]), c: tb.idx([/^(cell|cell[ _]?(name|id)|object|target|mo)$/i, /cell/i]), cl: tb.idx([/^(class|object[ _]?class|mo[ _]?class)$/i]), p: tb.idx([/^(setting|parameter|param|attribute)$/i]), v: tb.idx([/^(new[ _]?value|value|target[ _]?value|new)$/i]), u: tb.idx([/^(unit|units)$/i]) };
      if (ix.c < 0 || ix.p < 0 || ix.v < 0) { ctx.log(`${tb.name}: needs cell, setting and new value columns`, "w"); continue; }
      tb.rows.forEach((r, i) => { const g = (k) => (k >= 0 ? String(r[k] === undefined ? "" : r[k]).trim() : ""); if (!g(ix.c) && !g(ix.p)) return; out.push({ row: i + 2, sheet: tb.name, id: g(ix.id), cell: g(ix.c), cls: g(ix.cl), param: g(ix.p), value: g(ix.v), unit: g(ix.u) }); });
    }
    return out;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, X = TK.cfx, cr = String(o.cr || "").trim() || "change";
    if (!(F.chg || []).length) ctx.fail("The change list is needed.", [{ what: "Change list", how: "A spreadsheet from your optimisation team: one row per cell, with the setting and the new value (and its unit)." }]);
    if (!(F.cm || []).length) ctx.fail("A fresh configuration export of the target cells is needed: the rollback is built from the values they carry now.", [{ what: "Fresh configuration export", how: "OSS bulk CM export (ENM, U2020/MAE, NetAct, UME) of the target cells, taken just before the change." }]);
    if (!(F.ref || []).length) ctx.fail("The parameter reference for the release is needed: without it no value can be validated and no line written.", [{ what: "Parameter reference", how: "From your vendor's documentation for that release: parameter, release, range or allowed values, scale, unit, and the documented line syntax." }]);
    // step 0
    ctx.step(0, "run");
    const list = await readList(ctx, F.chg), ref = await readRef(ctx, F.ref), exps = (await X.read(ctx, F.cm, {})).filter((e) => e.loaded || e.held);
    if (!list.length) ctx.fail("No change rows could be read.", [{ what: "Change list", how: "Columns: cell, setting, new value (and unit)." }]);
    if (!exps.length) ctx.fail("The configuration export could not be read.", [{ what: "Bulk CM export", how: "XML or CSV straight from the OSS." }]);
    const V = X.view(exps); const byName = new Map(); V.cells.forEach((c) => { if (!byName.has(c.name.toUpperCase())) byName.set(c.name.toUpperCase(), c); });
    const exportedMs = Math.max(...exps.map((e) => e.exportedMs).filter(Number.isFinite), -Infinity);
    ctx.step(0, "ok", `${TK.fmt(list.length)} change row(s); export of ${TK.fmt(V.cells.length)} cells${Number.isFinite(exportedMs) ? `, taken ${TK.fmtTime(exportedMs)}` : ""}; ${ref.length} reference row(s) for ${TK.uniq(ref.map((r) => r.release)).join(", ")}`);
    // step 1: cells confirmed, objects found
    ctx.step(1, "run");
    const kids = new Map(); exps.forEach((e) => e.objs.forEach((ob) => { let d = ob.obj, c = null; for (let k = 0; k < 6 && d && !c; k++) { const x = e.objs.get(d); if (x && x.cell) c = x.cell; d = X.parent(d); } if (c) { if (!kids.has(c)) kids.set(c, []); kids.get(c).push(ob); } }));
    const L = list.map((r) => Object.assign({}, r, { st: "ok", why: "" }));
    const hold = (r, why) => { if (r.st === "ok") { r.st = "held"; r.why = why; } };
    L.forEach((r) => {
      const c = byName.get(r.cell.toUpperCase()); if (!c) return hold(r, "not in the network: the cell is not in the fresh export");
      r.c = c; const obs = (kids.get(c) || []).filter((ob) => Object.keys(ob.p).some((k) => k.toLowerCase() === r.param.toLowerCase()) && (!r.cls || String(ob.cls).toLowerCase() === r.cls.toLowerCase()));
      if (!obs.length) return hold(r, `setting ${r.param} not found on ${r.cell} or its objects`);
      if (obs.length > 1) return hold(r, `${r.param} sits on ${obs.length} objects of ${r.cell}: name the object class in the change list`);
      r.ob = obs[0]; r.pk = Object.keys(r.ob.p).find((k) => k.toLowerCase() === r.param.toLowerCase()); r.cur = r.ob.p[r.pk]; r.release = c.release;
    });
    const nCells = L.filter((r) => r.c).length;
    ctx.step(1, L.some((r) => r.st === "held") ? "warn" : "ok", `${nCells} of ${L.length} row(s) on cells in the export${L.length - nCells ? `; ${L.length - nCells} not in the network` : ""}`);
    // step 2: values validated against the reference for the node's release
    ctx.step(2, "run");
    L.forEach((r) => {
      if (r.st !== "ok") return;
      const rs = ref.filter((x) => x.param.toLowerCase() === r.param.toLowerCase() && x.release.toLowerCase() === String(r.release).toLowerCase()); r.ref = rs.find((x) => x.cls && x.cls.toLowerCase() === String(r.ob.cls).toLowerCase()) || rs.find((x) => !x.cls) || null;
      if (!r.ref) return hold(r, `no reference for ${r.param} in release ${r.release}`);
      const R = r.ref; let raw;
      if (/^raw$/i.test(r.unit)) raw = isNum(r.value) ? TK.num(r.value) : r.value;
      else if (isNum(r.value)) { if (!r.unit && R.unit) return hold(r, `new value has no unit; the reference unit is ${R.unit}`); const v = r.unit ? conv(TK.num(r.value), r.unit, R.unit || r.unit) : TK.num(r.value); if (!Number.isFinite(v)) return hold(r, `unit ${r.unit} does not convert to ${R.unit}`); raw = v / (R.scale || 1); if (Math.abs(raw - Math.round(raw)) > 1e-6) return hold(r, `${r.value} ${r.unit} is not a whole step of ${fmtNum(R.scale)} ${R.unit}`); raw = Math.round(raw); r.eng = v; }
      else raw = r.value;
      r.raw = raw;
      const rng = R.list ? `allowed ${R.list.map((x) => (isNum(x) ? fmtNum(TK.num(x) * R.scale) : x)).join(", ")}${R.unit ? " " + R.unit : ""}` : `${Number.isFinite(R.min) ? fmtNum(R.min * R.scale) : "…"} to ${Number.isFinite(R.max) ? fmtNum(R.max * R.scale) : "…"}${R.unit ? " " + R.unit : ""}`; r.rng = rng;
      if (R.list) { if (!R.list.some((x) => (isNum(x) && isNum(raw) ? TK.num(x) === TK.num(raw) : String(x).toLowerCase() === String(raw).toLowerCase()))) return hold(r, `value out of range: ${r.value}${r.unit ? " " + r.unit : ""} is not an allowed value (${rng})`); }
      else if (!isNum(raw) || (Number.isFinite(R.min) && raw < R.min) || (Number.isFinite(R.max) && raw > R.max)) return hold(r, `value out of range: ${r.value}${r.unit ? " " + r.unit : ""} is outside ${rng} for ${r.release}`);
    });
    // the same setting on the same object twice with different values: both held
    const seen = new Map(); L.filter((r) => r.ob).forEach((r) => { const k = r.ob.obj + "|" + r.pk; if (!seen.has(k)) seen.set(k, []); seen.get(k).push(r); });
    seen.forEach((rs) => { if (rs.length > 1 && TK.uniq(rs.map((r) => String(r.raw))).length > 1) rs.forEach((r) => { r.st = "ok"; hold(r, `conflicting rows for ${r.cell} ${r.param}: rows ${rs.map((x) => x.row).join(", ")}`); }); else if (rs.length > 1) rs.slice(1).forEach((r) => { if (r.st === "ok") { r.st = "dup"; r.why = `duplicate of row ${rs[0].row}`; } }); });
    const nVal = L.filter((r) => r.st === "ok").length;
    ctx.step(2, L.some((r) => r.st === "held") ? "warn" : "ok", `${nVal} value(s) inside the documented range; ${L.filter((r) => r.st === "held").length} held back`);
    // step 3: current values read
    ctx.step(3, "run");
    L.forEach((r) => { if (r.st === "ok" && String(r.cur) === String(r.raw)) { r.st = "same"; r.why = `already ${r.cur}: no change needed`; } });
    ctx.step(3, "ok", `current values captured for ${L.filter((r) => r.st === "ok").length} line(s)${L.filter((r) => r.st === "same").length ? `; ${L.filter((r) => r.st === "same").length} already at the new value, skipped` : ""}`);
    // step 4 and 5: lines written with the documented syntax only
    const fill = (tpl, r, val) => tpl.replace(/\{(\w+)\}/g, (m, k) => { const v = { object: r.ob.obj, parameter: r.pk, param: r.pk, value: val, cell: r.c.name, site: r.c.site, class: r.ob.cls, release: r.release, old: r.cur, new: r.raw }[k]; return v === undefined ? m : String(v); });
    L.forEach((r) => { if (r.st === "ok" && !r.ref.syntax) hold(r, `syntax not documented for ${r.param} in ${r.release}: no script line`); });
    ctx.step(4, "run");
    const ready = L.filter((r) => r.st === "ok");
    ready.forEach((r) => { r.line = fill(r.ref.syntax, r, r.raw); r.back = fill(r.ref.syntax, r, r.cur); });
    ctx.step(4, "ok", `${ready.length} rollback line(s), current values restored line for line, written in reverse order`);
    ctx.step(5, "run");
    const held = L.filter((r) => r.st === "held");
    ctx.step(5, held.length ? "warn" : "ok", `${ready.length} script line(s) in the documented syntax for ${TK.uniq(ready.map((r) => r.release)).join(", ")}${held.length ? `; ${held.length} held: nothing should run until they are fixed or dropped` : "; ready to run in an approved change window"}`);
    return { cr, L, ready, held, same: L.filter((r) => r.st === "same"), dups: L.filter((r) => r.st === "dup"), ref, exps, V, exportedMs, header: o.header !== "off" };
  }

  /* ---------- visuals ---------- */
  function checkSvg(res) {
    const items = [{ t: `${TK.fmt(res.ready.length)} line${res.ready.length === 1 ? "" : "s"} validated`, s2: "values inside the documented range for the release", ok: true }, { t: "Change script built", s2: "one line per object, in the syntax the reference documents", ok: res.ready.length > 0 }, { t: "Rollback script built", s2: "current values captured from the fresh export first", ok: res.ready.length > 0 }];
    res.held.slice(0, 5).forEach((r) => items.push({ t: `${r.cell || "row " + r.row} · ${/^not in the network/.test(r.why) ? "not in the network" : /^value out of range/.test(r.why) ? "value out of range" : TK.viz.clip(r.why, 40)}`, s2: "held back for review", ok: false }));
    if (res.held.length > 5) items.push({ t: `${res.held.length - 5} more held`, s2: "see the held-back list", ok: false });
    const w = 760, rh = 52, h = items.length * rh + 54; let s = "";
    items.forEach((it, i) => { const y = i * rh; s += `<rect x="0" y="${y}" width="${w}" height="${rh - 8}" rx="10" fill="var(--soft)"/><circle cx="24" cy="${y + 22}" r="13" fill="${it.ok ? "var(--green)" : "var(--red)"}"/><text x="24" y="${y + 27}" text-anchor="middle" class="vb">${it.ok ? "✓" : "!"}</text><text x="50" y="${y + 19}" class="vl">${TK.esc(it.t)}</text><text x="50" y="${y + 36}" class="vs">${TK.esc(it.s2)}</text>${it.ok ? "" : `<rect x="${w - 76}" y="${y + 11}" width="64" height="22" rx="11" fill="var(--red)"/><text x="${w - 44}" y="${y + 26}" text-anchor="middle" class="vb">HELD</text>`}`; });
    s += `<text x="0" y="${h - 14}" class="vt" fill="${res.held.length ? "var(--amber)" : "var(--green)"}">${res.held.length ? `Ready once ${res.held.length} line${res.held.length === 1 ? " is" : "s are"} fixed or dropped` : "Ready to run in an approved change window"}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function beforeAfterSvg(res) {
    const p = TK.uniq(res.ready.map((r) => r.pk))[0]; if (!p) return "";
    const rs = res.ready.filter((r) => r.pk === p); const R = rs[0].ref; const eng = (raw) => (isNum(raw) ? fmtNum(TK.num(raw) * (R.scale || 1)) + (R.unit ? " " + R.unit : "") : String(raw));
    const before = {}, after = {}; rs.forEach((r) => { const b = eng(r.cur), a = eng(r.raw); before[b] = (before[b] || 0) + 1; after[a] = (after[a] || 0) + 1; });
    const keys = TK.uniq(Object.keys(before).concat(Object.keys(after))).sort((a, b) => TK.num(a) - TK.num(b));
    const items = []; keys.forEach((k) => { if (before[k]) items.push({ label: `${k} now`, value: before[k], color: "var(--muted)", text: TK.fmt(before[k]) }); if (after[k]) items.push({ label: `${k} new`, value: after[k], color: "var(--teal)", text: TK.fmt(after[k]) }); });
    return { p, svg: TK.viz.columns(items, { h: 240 }) };
  }

  function render(res, el) {
    el.append(TK.ui.tiles([
      { k: "Lines ready", v: TK.fmt(res.ready.length), d: `${res.cr} · validated for ${TK.uniq(res.ready.map((r) => r.release)).join(", ") || "–"}`, state: res.ready.length ? "good" : "warn" },
      { k: "Held back", v: String(res.held.length), d: res.held.length ? TK.uniq(res.held.map((r) => r.why.split(":")[0])).slice(0, 2).join(" · ") : "nothing doubtful", state: res.held.length ? "bad" : "good" },
      { k: "Rollback lines", v: TK.fmt(res.ready.length), d: "current values from the fresh export", state: "info" },
      { k: "Already at the new value", v: String(res.same.length), d: res.same.length ? "skipped, no line written" : "every line changes something", state: "info" },
    ]));
    const cs = checkSvg(res); el.appendChild(cardT(`Change list ${res.cr} · ${TK.fmt(res.L.length)} row${res.L.length === 1 ? "" : "s"}`, cs, { svg: cs, png: `Validation_${res.cr}`, src: "every value against the documented range for its release" }));
    const ba = beforeAfterSvg(res); if (ba) el.appendChild(cardT(`${ba.p}: values now and after the change`, ba.svg, { svg: ba.svg, png: `Before_After_${ba.p}`, src: "now: what the cells carry, which the rollback restores · new: after the script" }));
    const pre = (title, lines) => TK.h("div", { style: { flex: "1 1 320px", minWidth: "0" } }, TK.h("div", { style: { font: "600 12px var(--font-ui)", color: "var(--muted)", margin: "0 0 6px" } }, title), TK.h("pre", { style: { margin: 0, padding: "10px", background: "var(--soft)", borderRadius: "8px", fontSize: "12px", overflowX: "auto", whiteSpace: "pre" } }, lines.join("\n")));
    const box = cardT("Script and rollback, side by side", null, { src: "first lines · every line is in the files" });
    box.appendChild(TK.h("div", { style: { display: "flex", gap: "12px", flexWrap: "wrap" } }, pre("Change script", res.ready.slice(0, 10).map((r) => r.line).concat(res.ready.length > 10 ? [`… ${TK.fmt(res.ready.length - 10)} more`] : [])), pre("Rollback script", res.ready.slice().reverse().slice(0, 10).map((r) => r.back).concat(res.ready.length > 10 ? [`… ${TK.fmt(res.ready.length - 10)} more`] : []))));
    el.appendChild(box);
    if (res.held.length) el.appendChild(cardT("Held back", TK.ui.table(["Row", "Cell", "Setting", "New value", "Current", "Why"], res.held.map((r) => [r.row, r.cell, r.param, `${r.value}${r.unit ? " " + r.unit : ""}`, r.cur === undefined ? "–" : String(r.cur), r.why])), { note: "These rows are in neither script. Correct them in the change list and run again, or drop them." }));
    el.appendChild(cardT("Reference used", TK.ui.table(["Parameter", "Class", "Release", "Range (raw)", "Range", "Syntax", "Source"], res.ref.map((r) => [r.param, r.cls, r.release, r.list ? r.list.join(", ") : `${Number.isFinite(r.min) ? r.min : "…"} to ${Number.isFinite(r.max) ? r.max : "…"}`, r.list ? `${r.list.map((x) => (isNum(x) ? fmtNum(TK.num(x) * r.scale) : x)).slice(0, 4).join(", ")}${r.list.length > 4 ? "…" : ""}${r.unit ? " " + r.unit : ""}` : `${Number.isFinite(r.min) ? fmtNum(r.min * r.scale) : "…"} to ${Number.isFinite(r.max) ? fmtNum(r.max * r.scale) : "…"}${r.unit ? " " + r.unit : ""} (×${fmtNum(r.scale)})`, r.syntax || "not documented", r.src]))));
  }

  /* ---------- deliverables ---------- */
  const head = (res, kind) => (res.header ? [`# ${kind} for ${res.cr}`, `# Made with SAANO Change Script · generated ${TK.fmtTime(Date.now())}`, `# Release: ${TK.uniq(res.ready.map((r) => r.release)).join(", ")} · reference: ${TK.uniq(res.ready.map((r) => r.ref.file)).join(", ")}`, `# Current values from: ${res.exps.map((e) => e.name).join(", ")}${Number.isFinite(res.exportedMs) ? ` (${TK.fmtTime(res.exportedMs)})` : ""}`, `# ${res.ready.length} line(s); ${res.held.length} held back${res.held.length ? ": do not run until they are fixed or dropped" : ""}`, "# Run only inside an approved change window; compare a fresh export afterwards (SAANO Config Compare does this)."] : []);
  const txt = (lines) => lines.map((l) => (l.startsWith("# ") ? tidy(l) : l)).join("\r\n") + "\r\n";
  function heldXlsx(res) {
    return xlsxT([
      { name: "Held back", headers: ["Row", "Sheet", "Change id", "Cell", "Setting", "New value", "Unit", "Current value", "Release", "Why"], rows: res.held.map((r) => [r.row, r.sheet, r.id, r.cell, r.param, r.value, r.unit, r.cur === undefined ? "" : r.cur, r.release || "", r.why]) },
      { name: "Validated", headers: ["Row", "Cell", "Object", "Setting", "New value", "Raw new", "Raw current", "Release", "Range", "Script line", "Rollback line"], rows: res.ready.map((r) => [r.row, r.cell, r.ob.obj, r.pk, `${r.value}${r.unit ? " " + r.unit : ""}`, r.raw, r.cur, r.release, r.rng, r.line, r.back]) },
      { name: "Skipped", headers: ["Row", "Cell", "Setting", "Why"], rows: res.same.concat(res.dups).map((r) => [r.row, r.cell, r.param, r.why]) },
    ], { title: `Held-back lines ${res.cr}` });
  }
  async function reportPdf(res) {
    const blocks = [{ tiles: [{ k: "Lines ready", v: TK.fmt(res.ready.length) }, { k: "Held back", v: String(res.held.length) }, { k: "Skipped", v: String(res.same.length + res.dups.length) }, { k: "Rows", v: TK.fmt(res.L.length) }] }];
    blocks.push({ svg: checkSvg(res), caption: `Change list ${res.cr}` });
    blocks.push({ p: `Every value was converted with the scale and unit its release documents, checked against the documented range or allowed values, and written with the documented line syntax. The rollback carries the values read from ${res.exps.map((e) => e.name).join(", ")}${Number.isFinite(res.exportedMs) ? `, exported ${TK.fmtTime(res.exportedMs)}` : ""}.` });
    blocks.push({ h: "Ranges checked" }, { table: { headers: ["Parameter", "Release", "Range", "Scale", "Unit", "Source"], rows: res.ref.map((r) => [r.param, r.release, r.list ? r.list.join(", ") : `${Number.isFinite(r.min) ? r.min : "…"} to ${Number.isFinite(r.max) ? r.max : "…"} (raw)`, String(r.scale), r.unit, r.src]) } });
    if (res.held.length) blocks.push({ h: "Held back" }, { table: { headers: ["Row", "Cell", "Setting", "New value", "Why"], rows: res.held.map((r) => [String(r.row), r.cell, r.param, `${r.value}${r.unit ? " " + r.unit : ""}`, r.why]) } });
    const ba = beforeAfterSvg(res); if (ba) blocks.push({ svg: ba.svg, caption: `${ba.p}: values now and after the change` });
    blocks.push({ h: "First script lines" }, { code: res.ready.slice(0, 12).map((r) => r.line).join("\n") }, { h: "First rollback lines" }, { code: res.ready.slice().reverse().slice(0, 12).map((r) => r.back).join("\n") });
    return docT({ title: `Validation report ${res.cr}`, subtitle: `${res.ready.length} lines ready · ${res.held.length} held back`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "CF-05", name: "Change Script Builder", cat: "Configuration & Parameters", kit: "RAN · RF · Core Toolkit", value: "Turns a change list into two scripts: one that makes the change and one that puts back every value the cells carry now. A row with a value outside the documented range, or with a cell that is not in the network, is held back with the reason.",
    intro: "Load the change list, an export of the target cells taken just before the change, and the documented range and line syntax of each parameter. The rollback is written from that export, so it restores what is really there and not what a plan says.",
    seeHint: "What is ready to run, what is held back and why, and the two scripts side by side",
    inputs: [
      { id: "chg", name: "Change list", get: "Your optimisation team, or the corrections file of CF-02", fmt: "Excel or CSV: cell, setting, new value, unit", accept: ".xlsx,.csv,.txt" },
      { id: "cm", name: "Fresh configuration export", get: "OSS bulk CM export · ENM · U2020/MAE · NetAct · UME", fmt: "XML or CSV of the target cells, taken just before the change", accept: ".xml,.csv,.txt,.zip,.xlsx" },
      { id: "ref", name: "Parameter reference", get: "your vendor's documentation for that release", fmt: "CSV or Excel: parameter, release, min, max or allowed values, scale, unit, line syntax", accept: ".csv,.xlsx,.txt" },
      { id: "cr", name: "Change request", get: "Your change ticket", fmt: "Names the scripts and their header", field: { type: "text", value: "CR-3120", placeholder: "CR number", sample: true } },
      { id: "header", name: "Script header", get: "Your import tool", fmt: "Comment lines at the top, or lines only", choice: [["on", "Header comment lines (#)"], ["off", "No header: lines only"]] },
    ],
    steps: ["Integrity check", "Cells confirmed", "Values validated", "Current values read", "Rollback written", "Script written"],
    miss: "When your reference gives no line syntax for a parameter and release, no line is written for it. The row goes to the held-back list with that reason.",
    sample, run: runTidy, render: renderTidy,
    css: 'body[data-layout="board"] .res{row-gap:0}body[data-layout="board"] .res>.card,body[data-layout="board"] .res>.tiles{margin-bottom:16px}',   // the tiles span 40 grid rows: without this the empty rows leave a tall gap under the last card
    who: "For the engineers who prepare and run parameter changes, and for change control.",
    limits: ["It writes files. It does not log in to a network element or send a command.", "The range check stops impossible values. A value inside the range can still be a bad choice for the cell.", "The rollback is right for the moment of the export. If someone changes a cell after it, take a new export and build the scripts again."],
    sources: [["3GPP TS 36.331", "https://www.3gpp.org/dynareport/36331.htm", "the ranges and steps in the sample reference"], "The line syntax and ranges for your own network come from the reference table you load."],
    facts: (r) => { const mark = (xs) => { let h = 0; for (const c of xs.join("\n")) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0; return h; }, why = (re) => r.held.filter((x) => re.test(x.why)).length; return { rows: r.L.length, lines_ready: r.ready.length, held_back: r.held.length, held_out_of_range: why(/^value out of range/), held_not_in_network: why(/^not in the network/), first_held: r.held.map((x) => x.cell).sort().slice(0, 5).join(", "), script_fingerprint: mark(r.ready.map((x) => x.line)), rollback_fingerprint: mark(r.ready.slice().reverse().map((x) => x.back)) }; },
    verdict: (r) => { const n = r.ready.length, h = r.held.length, one = (x) => `cell ${x.cell} (${x.why.split(":")[0]})`; return `${n ? `<b>${TK.fmt(n)} of ${TK.fmt(r.L.length)} rows</b> passed every check and ${n === 1 ? "has a script line and a rollback line" : "have a script line and a rollback line each"}.` : `None of the ${TK.fmt(r.L.length)} rows can be written.`} ${h ? `<b>${TK.fmt(h)} ${h === 1 ? "row is" : "rows are"} held back</b>: ${r.held.slice(0, 2).map(one).join(" and ")}${h > 2 ? `, and ${TK.fmt(h - 2)} more` : ""}.` : "No row was held back."}${r.same.length ? ` ${TK.fmt(r.same.length)} ${r.same.length === 1 ? "cell already has" : "cells already have"} the new value.` : ""}`; },
    deliver: [
      { name: "Change_Script", fmt: ["txt"], desc: "One line for each validated row, in the line syntax of your reference.", make: async (res) => { if (!res.ready.length) throw new Error("No line passed validation."); return { filename: TK.fileName(`Change_Script_${res.cr}`, "txt"), data: txt(head(res, "Change script").concat(res.ready.map((r) => r.line))) }; } },
      { name: "Rollback_Script", fmt: ["txt"], desc: "One line for each changed value with what the cell carries now, in reverse order.", make: async (res) => { if (!res.ready.length) throw new Error("No line passed validation."); return { filename: TK.fileName(`Rollback_Script_${res.cr}`, "txt"), data: txt(head(res, "Rollback script").concat(res.ready.slice().reverse().map((r) => r.back))) }; } },
      { name: "Held_Back_Lines", fmt: ["xlsx"], desc: "The rows that were refused and why, with the validated rows and their lines on a second tab.", make: async (res) => ({ filename: TK.fileName(`Held_Back_Lines_${res.cr}`, "xlsx"), data: heldXlsx(res) }) },
      { name: "Validation_Report", fmt: ["pdf"], desc: "The ranges, release and sources that were checked, for the change ticket.", make: async (res) => ({ filename: TK.fileName(`Validation_Report_${res.cr}`, "pdf"), data: await reportPdf(res) }) },
    ],
    money: { terms: [{ id: "a", label: "Typo outages avoided" }, { id: "b", label: "Cost per outage" }, { id: "c", label: "Hours saved" }, { id: "d", label: "Hourly cost" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per campaign", note: "The cost of an outage and of an hour of work are yours. The held-back list shows which wrong values were stopped." },
    tech: [
      "For a campaign on hundreds of cells, where one typing error would go out with the rest.",
      "When change control asks for the rollback before it approves the change.",
      "After a parameter audit: the corrections file of the Parameter Audit tool (CF-02) loads here directly.",
    ],
  });
})();
