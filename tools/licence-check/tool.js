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
/* CF-04 Feature and Licence Check */
(function () {
  const isNum = (v) => v !== "" && v !== null && v !== undefined && Number.isFinite(TK.num(v));
  const onVals = (s) => String(s === undefined || s === "" ? "1;on;true;enabled;activated;yes" : s).split(/[;|,]/).map((x) => x.trim().toLowerCase()).filter(Boolean);

  /* ---------- sample: 400 nodes, five licensed features, four weeks of usage; every name illustrative ---------- */
  function sample() {
    const rnd = TK.rng(404);
    const nodes = TK.range(400).map((i) => 401 + i);
    const cells = []; nodes.forEach((n) => [1, 2, 3].forEach((k) => cells.push({ name: `L${n}${k}`, node: n, k, traffic: Math.exp(rnd.norm(Math.log(9000), 0.55)) })));
    const byTraffic = (xs) => xs.slice().sort((a, b) => b.traffic - a.traffic);
    // carrier aggregation: 1,200 licensed, 940 activated, 610 used
    const order = cells.map((c) => ({ c, r: rnd() })).sort((a, b) => a.r - b.r).map((x) => x.c);
    const caAct = new Set(order.slice(0, 940)); const caUse = new Set(byTraffic(Array.from(caAct)).map((c) => ({ c, s: c.traffic * Math.exp(rnd.norm(0, 0.35)) })).sort((a, b) => b.s - a.s).slice(0, 610).map((x) => x.c));
    const stray = order[960];                                                       // usage reported on a cell where the export says off
    // 4x4 MIMO: licensed on 150 nodes, activated there and on 8 cells of 3 nodes with no key
    const mimoLic = new Set(nodes.slice(0, 150)); const mimoAct = new Set(cells.filter((c) => mimoLic.has(c.node) || (c.node >= 551 && c.node <= 553 && !(c.node === 553 && c.k === 3))));
    const mimoIdle = new Set(cells.filter((c) => mimoLic.has(c.node)).map((c) => ({ c, r: rnd() })).sort((a, b) => a.r - b.r).slice(0, 30).map((x) => x.c));
    // uplink coordinated reception, licensed per node: 120 licensed, 60 activated, 55 used
    const ulLic = new Set(nodes.slice(200, 320)), ulAct = new Set(nodes.slice(200, 260)), ulIdle = new Set([205, 219, 233, 241, 252].map((i) => nodes[i]));
    // dynamic spectrum sharing: 300 licensed, none activated; load balancing: no usage counter documented in the map
    const dssLic = new Set(nodes.slice(300, 400));
    const rows = [];
    nodes.forEach((n) => { const ne = `NE=S${n}`; rows.push([ne, "site", "enb_id", 10000 + n], [ne, "site", "sw_release", "A-23.4"], [ne, "site", "ul_coord_rx_enabled", ulAct.has(n) ? 1 : 0]); });
    cells.forEach((c) => { const dn = `NE=S${c.node},CELL=${c.name}`; rows.push([dn, "cell", "cell_id", c.k], [dn, "cell", "band", 3], [dn, "cell", "earfcn_dl", 1300], [dn, "cell", "ca_enabled", caAct.has(c) ? 1 : 0], [dn, "cell", "mimo4x4_enabled", mimoAct.has(c) ? 1 : 0], [dn, "cell", "dss_enabled", 0], [dn, "cell", "lb_enabled", 1]); });
    const cm = "# vendor: Sample vendor A; release: A-23.4; exported: 2026-10-11T02:00:00+02:00; export: feature activation state (illustrative)\r\n" + csvT(["object", "class", "parameter", "value"], rows);
    const lic = [];
    nodes.forEach((n) => { lic.push([`S${n}`, "SMP-LKEY-CA", "Carrier aggregation (sample)", 3, "cells", "2027-03-31"], [`S${n}`, "SMP-LKEY-LB", "Load balancing (sample)", 3, "cells", "2027-03-31"]); if (mimoLic.has(n)) lic.push([`S${n}`, "SMP-LKEY-MIMO4", "4x4 MIMO (sample)", 3, "cells", "2027-03-31"]); if (ulLic.has(n)) lic.push([`S${n}`, "SMP-LKEY-ULCR", "Uplink coordinated reception (sample)", 1, "node", "2027-03-31"]); if (dssLic.has(n)) lic.push([`S${n}`, "SMP-LKEY-DSS", "Dynamic spectrum sharing (sample)", 3, "cells", "2027-03-31"]); });
    const pm = []; const wk = ["2026-09-14", "2026-09-21", "2026-09-28", "2026-10-05"];
    cells.forEach((c) => wk.forEach((w) => { const f = 0.85 + 0.3 * rnd(); const vol = Math.round(c.traffic * f); const ca = caUse.has(c) || c === stray ? Math.round(vol * (0.4 + 0.5 * rnd())) : 0; const mi = mimoAct.has(c) && !mimoIdle.has(c) ? Math.round(vol * (0.2 + 0.3 * rnd())) : 0; const ul = ulAct.has(c.node) && !ulIdle.has(c.node) ? Math.round(30 + 200 * rnd()) : 0; pm.push([w + " 00:00", c.name, vol, ca, mi, ul, 0]); }));
    const map = [["Carrier aggregation (sample)", "SMP-LKEY-CA", "cell", "cell", "ca_enabled", "1", "ca_use_events", 0, "Sample vendor A feature description (illustrative)"], ["4x4 MIMO (sample)", "SMP-LKEY-MIMO4", "cell", "cell", "mimo4x4_enabled", "1", "mimo4x4_use_events", 0, "Sample vendor A feature description (illustrative)"], ["Uplink coordinated reception (sample)", "SMP-LKEY-ULCR", "node", "site", "ul_coord_rx_enabled", "1", "ul_coord_rx_use_events", 0, "Sample vendor A feature description (illustrative)"], ["Dynamic spectrum sharing (sample)", "SMP-LKEY-DSS", "cell", "cell", "dss_enabled", "1", "dss_use_events", 0, "Sample vendor A feature description (illustrative)"], ["Load balancing (sample)", "SMP-LKEY-LB", "cell", "cell", "lb_enabled", "1", "", "", "Usage counter not yet looked up"]];
    return {
      lic: [{ name: "licence_report_2026-10-11.csv", data: csvT(["node", "licence_key", "description", "licensed_count", "unit", "expiry"], lic) }],
      cm: [{ name: "feature_activation_2026-10-11.csv", data: cm }],
      pm: [{ name: "feature_usage_4_weeks.csv", data: csvT(["period_start", "cell", "dl_volume_mb", "ca_use_events", "mimo4x4_use_events", "ul_coord_rx_use_events", "dss_use_events"], pm) }],
      map: [{ name: "feature_map_sample.csv", data: csvT(["feature", "licence_key", "licensed_per", "activation_class", "activation_parameter", "activation_on_value", "usage_counter", "usage_above", "source"], map) }],
    };
  }

  /* ---------- readers ---------- */
  async function tabs(f) { if (f.kind === "xlsx") return (await f.sheets()).filter((t) => t.rows.length); return [await TK.cfx.tableOf(f)]; }
  async function readLic(ctx, files) {
    const out = [];
    for (const f of files || []) for (const tb of await tabs(f)) {
      const ix = { n: tb.idx([/^(node|ne|site|managed[ _]?element|nodeb|enodeb|gnodeb|ne[ _]?name|node[ _]?name)$/i, /node|site/i]), k: tb.idx([/^(licen[cs]e[ _]?key|key|feature[ _]?key|key[ _]?id|fak|licen[cs]e[ _]?id)$/i, /key/i]), c: tb.idx([/^(licen[cs]ed[ _]?(count|capacity|quantity)|count|quantity|capacity|amount|licen[cs]ed)$/i]), u: tb.idx([/^(unit|per|licen[cs]ed[ _]?per)$/i]), x: tb.idx([/expir|valid[ _]?until|end[ _]?date/i]), d: tb.idx([/^(desc|description|feature|feature[ _]?name|name)$/i]) };
      if (ix.n < 0 || ix.k < 0) { ctx.log(`${tb.name}: needs a node and a licence key column`, "w"); continue; }
      tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); if (!g(ix.k) || !g(ix.n)) return; out.push({ node: g(ix.n), key: g(ix.k), count: ix.c >= 0 && isNum(g(ix.c)) ? TK.num(g(ix.c)) : 1, unit: g(ix.u), expiry: g(ix.x), desc: g(ix.d), file: f.name }); });
    }
    return out;
  }
  async function readMap(ctx, files) {
    const out = [];
    for (const f of files || []) for (const tb of await tabs(f)) {
      const ix = { f: tb.idx([/^(feature|feature[ _]?name|name)$/i]), k: tb.idx([/^(licen[cs]e[ _]?key|key|feature[ _]?key|key[ _]?id)$/i, /key/i]), per: tb.idx([/^(licen[cs]ed[ _]?per|per|unit|level)$/i]), ac: tb.idx([/^(activation[ _]?(class|object)|class|mo[ _]?class)$/i]), ap: tb.idx([/^(activation[ _]?(parameter|param|switch)|switch|parameter)$/i]), av: tb.idx([/^(activation[ _]?on[ _]?values?|on[ _]?values?|active[ _]?when)$/i]), uc: tb.idx([/^(usage[ _]?counters?|counters?|usage[ _]?measurements?)$/i]), ua: tb.idx([/^(usage[ _]?above|min[ _]?use|used[ _]?when[ _]?above)$/i]), s: tb.idx([/^(source|reference|document|page)$/i]) };
      if (ix.k < 0) { ctx.log(`${tb.name}: the feature map needs a licence key column`, "w"); continue; }
      tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); if (!g(ix.k)) return; out.push({ feature: g(ix.f) || g(ix.k), key: g(ix.k), per: /node|site|ne\b/i.test(g(ix.per)) ? "node" : "cell", aCls: g(ix.ac), aParam: g(ix.ap), aOn: onVals(g(ix.av)), counters: g(ix.uc).split(/[;|,]/).map((x) => x.trim()).filter(Boolean), above: isNum(g(ix.ua)) ? TK.num(g(ix.ua)) : 0, src: g(ix.s) || f.name }); });
    }
    return out;
  }
  async function readPrice(ctx, files) {
    const out = new Map();
    for (const f of files || []) for (const tb of await tabs(f)) {
      const ix = { k: tb.idx([/^(licen[cs]e[ _]?key|key|feature[ _]?key)$/i, /key/i]), fee: tb.idx([/^(annual[ _]?fee|fee|price|annual[ _]?price|cost)$/i, /fee|price/i]), per: tb.idx([/^(per|unit)$/i]), rn: tb.idx([/renewal|renew/i]) };
      if (ix.k < 0 || ix.fee < 0) { ctx.log(`${tb.name}: needs a licence key and a fee column`, "w"); continue; }
      tb.rows.forEach((r) => { if (isNum(r[ix.fee])) out.set(String(r[ix.k]).trim().toUpperCase(), { fee: TK.num(r[ix.fee]), per: ix.per >= 0 ? String(r[ix.per]) : "", renewal: ix.rn >= 0 ? String(r[ix.rn]) : "" }); });
    }
    return out;
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, X = TK.cfx;
    if (!(F.lic || []).length) ctx.fail("The licence report is needed.", [{ what: "Licence report", how: "OSS licence management export: every feature and capacity key, with its count per node (CSV or XML)." }]);
    // step 0: integrity
    ctx.step(0, "run");
    const lic = await readLic(ctx, F.lic), map = await readMap(ctx, F.map), price = await readPrice(ctx, F.price);
    const exps = (await X.read(ctx, F.cm || [], {})).filter((e) => e.loaded || e.held);
    const pmIn = []; for (const f of F.pm || []) { if (f.kind !== "zip") pmIn.push(f); else for (const x of await f.entries()) if (/\.(xml|csv|txt)$/i.test(x.name)) pmIn.push(new TK.File(x.name, typeof x.data === "string" ? TK.utf8(x.data) : x.data, f.sample)); }
    let pmRows = []; for (const f of pmIn) { try { const p = await f.pm(); pmRows = pmRows.concat(p.rows); ctx.log(`${f.name}: ${TK.fmt(p.rows.length)} values, ${p.counters.length} counters`); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); } }
    if (!lic.length) ctx.fail("No licence rows could be read.", [{ what: "Licence report", how: "A table with node, licence key and licensed count per node." }]);
    ctx.step(0, "ok", `${TK.fmt(lic.length)} licence rows on ${TK.uniq(lic.map((l) => l.node)).length} nodes; ${exps.length} configuration export(s); ${TK.fmt(pmRows.length)} usage values; ${map.length} feature(s) in the map${price.size ? `; ${price.size} contract price(s)` : ""}`);
    // step 1: keys matched to features through the map
    ctx.step(1, "run");
    const keys = TK.uniq(lic.map((l) => l.key));
    const feats = keys.map((k) => { const m = map.find((x) => x.key.toUpperCase() === k.toUpperCase()); const d = lic.find((l) => l.key === k); return { key: k, m, name: m ? m.feature : d.desc || k, per: m ? m.per : /node/i.test(d.unit) ? "node" : "cell", lic: lic.filter((l) => l.key === k) }; });
    const unmapped = feats.filter((f) => !f.m);
    ctx.step(1, unmapped.length ? "warn" : "ok", `${keys.length} licence key(s): ${feats.length - unmapped.length} matched to a feature in the map${unmapped.length ? `; ${unmapped.length} with no map entry (${unmapped.map((f) => f.key).join(", ")}): activation and usage not checked` : ""}`);
    // step 2: activation read from the configuration
    ctx.step(2, "run");
    if (!exps.length) ctx.log("No configuration export: activation cannot be read", "w");
    const V = exps.length ? X.view(exps) : { cells: [] };
    const cellOf = new Map(); V.cells.forEach((c) => c.objs.forEach((ob) => cellOf.set(ob.obj, c)));
    const allObjs = exps.flatMap((e) => Array.from(e.objs.values()));
    const nodesCells = new Map(); V.cells.forEach((c) => { const k = (c.site || "").toUpperCase(); if (!nodesCells.has(k)) nodesCells.set(k, []); nodesCells.get(k).push(c); });
    feats.forEach((f) => {
      f.act = new Set(); f.actNodes = new Set(); f.aFound = 0; if (!f.m || !f.m.aParam) return;
      const P = f.m.aParam.toLowerCase();
      allObjs.forEach((ob) => { const k = Object.keys(ob.p).find((x) => x.toLowerCase() === P); if (k === undefined) return; if (f.m.aCls && String(ob.cls).toLowerCase() !== f.m.aCls.toLowerCase()) return; f.aFound++; const on = f.m.aOn.includes(String(ob.p[k]).trim().toLowerCase());
        if (f.per === "node") { if (on) f.actNodes.add((ob.site || X.short(ob.obj)).toUpperCase()); }
        else { let c = cellOf.get(ob.obj); if (!c) { let dn = ob.obj; for (let i = 0; i < 6 && !c; i++) { dn = X.parent(dn); if (!dn) break; c = cellOf.get(dn); } } if (c && on) f.act.add(c); } });
    });
    ctx.step(2, exps.length ? "ok" : "warn", exps.length ? feats.filter((f) => f.m).map((f) => `${f.name}: ${f.per === "node" ? `${f.actNodes.size} nodes` : `${TK.fmt(f.act.size)} cells`} on`).join("; ") : "no configuration export loaded");
    // step 3: usage per cell from the counters named in the map
    ctx.step(3, "run");
    const use = new Map(); pmRows.forEach((r) => { if (!Number.isFinite(r.value)) return; const c = X.short(r.obj).toUpperCase(); const k = r.counter; if (!use.has(k)) use.set(k, new Map()); const m = use.get(k); m.set(c, (m.get(c) || 0) + r.value); });
    const periods = TK.uniq(pmRows.map((r) => r.t).filter(Number.isFinite)).sort((a, b) => a - b);
    const trafficName = String(o.traffic || "").trim(); const traffic = use.get(trafficName) || null;
    feats.forEach((f) => {
      f.used = new Set(); f.usedNodes = new Set(); f.counterStatus = !f.m ? "no map entry" : !f.m.counters.length ? "no usage counter in the map" : f.m.counters.some((c) => use.has(c)) ? "read" : "counter not in the PM files";
      if (f.counterStatus !== "read") return;
      const sum = (cellName) => TK.sum(f.m.counters.map((c) => (use.get(c) ? use.get(c).get(cellName) || 0 : 0)));
      V.cells.forEach((c) => { const v = sum(c.name.toUpperCase()); c["u_" + f.key] = v; if (v > f.m.above) { if (f.per === "node") f.usedNodes.add((c.site || "").toUpperCase()); else f.used.add(c); } });
      f.strays = f.per === "cell" ? Array.from(f.used).filter((c) => !f.act.has(c)) : [];
    });
    ctx.step(3, feats.some((f) => f.m && f.counterStatus !== "read") ? "warn" : "ok", `${periods.length} period(s)${periods.length ? ` from ${TK.fmtTime(periods[0], { dateOnly: true })}` : ""}; ${feats.filter((f) => f.counterStatus === "read").length} feature(s) with usage read${feats.filter((f) => f.m && f.counterStatus !== "read").length ? `; ${feats.filter((f) => f.m && f.counterStatus !== "read").map((f) => f.name).join(", ")}: usage counter needed` : ""}`);
    // step 4: gaps listed per node and cell
    ctx.step(4, "run");
    feats.forEach((f) => {
      const byNode = new Map(); f.lic.forEach((l) => { const k = l.node.toUpperCase(); byNode.set(k, (byNode.get(k) || 0) + l.count); });
      const nodes = TK.uniq(Array.from(byNode.keys()).concat(f.per === "node" ? Array.from(f.actNodes) : Array.from(f.act).map((c) => (c.site || "").toUpperCase())));
      f.nodes = nodes.map((n) => {
        const licN = byNode.get(n) || 0, cs = nodesCells.get(n) || [];
        if (f.per === "node") { const act = f.actNodes.has(n) ? 1 : 0, used = f.usedNodes.has(n) ? 1 : 0; return { node: n, lic: licN > 0 ? 1 : 0, act, used, readable: f.counterStatus === "read", cells: cs }; }
        const act = cs.filter((c) => f.act.has(c)), used = act.filter((c) => f.used.has(c));
        return { node: n, lic: licN, act: act.length, used: used.length, actCells: act, idleCells: act.filter((c) => !f.used.has(c)), offCells: cs.filter((c) => !f.act.has(c)), readable: f.counterStatus === "read", cells: cs };
      });
      const S = (k) => TK.sum(f.nodes.map((x) => x[k]));
      f.L = S("lic"); f.A = S("act"); f.U = f.counterStatus === "read" ? S("used") : NaN;
      f.beyond = TK.sum(f.nodes.map((x) => Math.max(0, x.act - x.lic)));
      f.off = TK.sum(f.nodes.map((x) => Math.max(0, x.lic - x.act)));
      f.idle = f.counterStatus === "read" ? TK.sum(f.nodes.map((x) => Math.min(x.lic, x.act) - Math.min(x.lic, x.act, x.used))) : NaN;
      f.usedLic = f.counterStatus === "read" ? TK.sum(f.nodes.map((x) => Math.min(x.lic, x.act, x.used))) : NaN;
      f.status = !f.m ? "no map entry" : f.counterStatus !== "read" ? "usage unknown: counter needed" : f.beyond ? "activated beyond licence" : f.off || f.idle ? "paid capacity not working" : "licensed, active and used";
    });
    // activation opportunities: paid for, switched off, ranked by traffic
    const opp = [];
    feats.filter((f) => f.per === "cell" && f.off > 0).forEach((f) => f.nodes.forEach((n) => { const spare = Math.max(0, n.lic - n.act); if (!spare) return; n.offCells.map((c) => ({ c, t: traffic ? traffic.get(c.name.toUpperCase()) || 0 : NaN })).sort((a, b) => (b.t || 0) - (a.t || 0)).slice(0, spare).forEach((x) => opp.push({ f, c: x.c, node: n.node, t: x.t })); }));
    opp.sort((a, b) => (Number.isFinite(b.t) ? b.t : -1) - (Number.isFinite(a.t) ? a.t : -1));
    const nBeyond = TK.sum(feats.map((f) => f.beyond)), nOff = TK.sum(feats.map((f) => f.off)), nIdle = TK.sum(feats.map((f) => (Number.isFinite(f.idle) ? f.idle : 0)));
    ctx.step(4, nBeyond ? "bad" : nOff || nIdle ? "warn" : "ok", `${TK.fmt(nOff)} licence(s) paid for and never switched on, ${TK.fmt(nIdle)} active but idle, ${nBeyond} activated beyond licence; ${TK.fmt(opp.length)} activation opportunities${traffic ? ` ranked by ${trafficName}` : trafficName ? ` (no ${trafficName} in the PM files: unranked)` : ""}`);
    // step 5: priced at your rates
    ctx.step(5, "run");
    feats.forEach((f) => { const p = price.get(f.key.toUpperCase()); f.fee = p ? p.fee : NaN; f.saving = p ? p.fee * f.off : NaN; });
    ctx.step(5, price.size ? "ok" : "warn", price.size ? `${feats.filter((f) => Number.isFinite(f.fee)).length} key(s) priced from your contract file` : "not priced: add contract prices (licence key, annual fee) for the money view; the counts stand on their own");
    feats.sort((a, b) => (b.off + (b.idle || 0) + b.beyond * 2) - (a.off + (a.idle || 0) + a.beyond * 2));
    return { feats, opp, nBeyond, nOff, nIdle, V, periods, traffic, trafficName, price, lookup: feats.filter((f) => f.m && f.counterStatus !== "read"), unmapped };
  }

  /* ---------- visuals ---------- */
  function funnelSvg(f) {
    const w = 760, h = 250, L0 = 0, W = 470, max = Math.max(f.L, f.A, Number.isFinite(f.U) ? f.U : 0, 1);
    const st = [{ n: "Licensed", v: f.L, c: "var(--navy)" }, { n: "Activated", v: f.A, c: "color-mix(in srgb, var(--teal) 70%, var(--navy))" }, { n: "Actually used", v: f.U, c: "var(--teal)" }];
    let s = ""; const unit = f.per === "node" ? "nodes" : "cells";
    st.forEach((x, i) => { const y = 14 + i * 74, bw = Number.isFinite(x.v) ? Math.max(90, (W * x.v) / max) : W; s += `<rect x="${L0 + (W - bw) / 2}" y="${y}" width="${bw}" height="58" rx="12" fill="${Number.isFinite(x.v) ? x.c : "var(--soft)"}" ${Number.isFinite(x.v) ? "" : 'stroke="var(--amber)" stroke-dasharray="6 4"'}/><text x="${L0 + W / 2}" y="${y + 24}" text-anchor="middle" class="vb" ${Number.isFinite(x.v) ? "" : 'fill="var(--ink)"'}>${x.n}</text><text x="${L0 + W / 2}" y="${y + 47}" text-anchor="middle" class="vbig" ${Number.isFinite(x.v) ? "" : 'fill="var(--amber)"'}>${Number.isFinite(x.v) ? `${TK.fmt(x.v)} ${unit}` : "counter unknown"}</text>`; });
    const chips = [];
    if (f.off) chips.push({ t: `${TK.fmt(f.off)} paid for, never switched on`, c: "var(--red)" });
    if (Number.isFinite(f.idle) && f.idle) chips.push({ t: `${TK.fmt(f.idle)} active but idle`, c: "var(--amber)" });
    if (f.beyond) chips.push({ t: `${f.beyond} activated beyond licence`, c: "var(--purple)" });
    if (!Number.isFinite(f.U)) chips.push({ t: "usage counter not known", c: "var(--amber)" });
    chips.forEach((c, i) => { const y = 40 + i * 62; s += `<rect x="${W + 30}" y="${y - 22}" width="${w - W - 32}" height="40" rx="20" fill="var(--soft)" stroke="${c.c}" stroke-width="2"/><text x="${W + 46}" y="${y + 4}" class="vl" fill="${c.c}">${TK.esc(TK.viz.clip(c.t, 34))}</text>`; });
    return TK.viz.svg(w, h, s);
  }
  function positionSvg(res) {
    const fs = res.feats; const w = 760, rh = 50, T = 8, L0 = 250, W = w - L0 - 70, h = T + fs.length * rh + 30; let s = "";
    fs.forEach((f, i) => {
      const y = T + i * rh, tot = Math.max(f.L, f.A, 1); const X = (v) => (W * v) / tot;
      s += `<text x="0" y="${y + 18}" class="vl">${TK.esc(TK.viz.fit(f.name.replace(/ \(sample\)$/, ""), 13, true, L0 - 12))}</text><text x="0" y="${y + 36}" class="vs">${TK.esc(f.key)} · per ${f.per}</text>`;
      let x = L0; const seg = (v, c, lab) => { if (!(v > 0)) return; s += `<rect x="${x}" y="${y + 8}" width="${Math.max(2, X(v))}" height="24" fill="${c}"/>`; if (X(v) > 34) s += `<text x="${x + X(v) / 2}" y="${y + 25}" text-anchor="middle" class="vb">${TK.esc(lab)}</text>`; x += X(v); };
      if (Number.isFinite(f.U)) { seg(f.usedLic, "var(--green)", TK.fmt(f.usedLic)); seg(f.idle, "var(--amber)", TK.fmt(f.idle)); } else seg(Math.min(f.A, f.L), "var(--muted)", TK.fmt(Math.min(f.A, f.L)));
      seg(f.off, "var(--red)", TK.fmt(f.off)); seg(f.beyond, "var(--purple)", String(f.beyond));
      s += `<text x="${L0 + W + 8}" y="${y + 25}" class="vv">${TK.fmt(f.L)}</text>`;
    });
    const lg = [["used", "var(--green)"], ["active, idle", "var(--amber)"], ["never switched on", "var(--red)"], ["beyond licence", "var(--purple)"], ["usage unknown", "var(--muted)"]]; let lx = 0;
    lg.forEach(([t, c]) => { s += `<rect x="${lx}" y="${h - 16}" width="12" height="12" rx="3" fill="${c}"/><text x="${lx + 16}" y="${h - 6}" class="vs">${t}</text>`; lx += TK.viz.tw(t, 12) + 30; });   // spaced by measured width, from the left edge, so the last label stays inside
    return TK.viz.svg(w, h, s);
  }
  /* every node of one feature at a glance: one square per node, coloured by what its licences do */
  function nodesSvg(res) {
    const f = res.feats.find((x) => Number.isFinite(x.idle) && (x.off + x.idle + x.beyond) > 0 && x.nodes.length > 1); if (!f) return "";
    const ns = f.nodes.slice().sort((a, b) => (a.node < b.node ? -1 : 1));
    const cls = (n) => (n.act > n.lic ? 3 : n.lic > n.act ? 2 : n.used < Math.min(n.lic, n.act) ? 1 : 0);
    const COL = ["var(--green)", "var(--amber)", "var(--red)", "var(--purple)"], LAB = ["all licences used", "some active but idle", "licences left off", "activated beyond licence"];
    const w = 760, cols = Math.min(40, Math.max(10, Math.ceil(Math.sqrt(ns.length * 2.2)))), cs = Math.min(22, Math.floor((w - 10) / cols)), rows = Math.ceil(ns.length / cols), h = rows * cs + 48;
    let s = ""; const cnt = [0, 0, 0, 0];
    ns.forEach((n, i) => { const k = cls(n); cnt[k]++; const x = (i % cols) * cs, y = Math.floor(i / cols) * cs; s += `<rect x="${x + 1}" y="${y + 1}" width="${cs - 3}" height="${cs - 3}" rx="3" fill="${COL[k]}" opacity="${k === 0 ? 0.55 : 0.95}"><title>${TK.esc(`${n.node}: ${n.lic} licensed, ${n.act} on, ${n.used} used`)}</title></rect>`; });
    let lx = 0; LAB.forEach((t, k) => { if (!cnt[k]) return; const lab = `${t} · ${cnt[k]}`; s += `<rect x="${lx}" y="${h - 30}" width="12" height="12" rx="3" fill="${COL[k]}"/><text x="${lx + 17}" y="${h - 20}" class="vs">${TK.esc(lab)}</text>`; lx += lab.length * 6.4 + 34; });
    return { f, svg: TK.viz.svg(w, h, s), cnt };
  }
  function render(res, el) {
    el.append(TK.ui.tiles([
      { k: "Features checked", v: String(res.feats.length), d: res.lookup.length || res.unmapped.length ? `${res.lookup.length + res.unmapped.length} without a usage counter` : "every key mapped and measured", state: res.lookup.length + res.unmapped.length ? "warn" : "info" },
      { k: "Licences never switched on", v: TK.fmt(res.nOff), d: res.feats.filter((f) => f.off).map((f) => `${f.name.replace(/ \(sample\)$/, "")} ${TK.fmt(f.off)} ${f.per}s`).slice(0, 3).join(", ") || "none", state: res.nOff ? "bad" : "good" },
      { k: "Active but idle", v: TK.fmt(res.nIdle), d: "activated, no usage in the period", state: res.nIdle ? "warn" : "good" },
      { k: "Activated beyond licence", v: String(res.nBeyond), d: res.nBeyond ? res.feats.filter((f) => f.beyond).map((f) => `${f.beyond} on ${f.name.replace(/ \(sample\)$/, "")}`).join(" · ") : "every activation covered", state: res.nBeyond ? "bad" : "good" },
    ]));
    const head = res.feats.find((f) => Number.isFinite(f.U) && f.off && f.idle) || res.feats[0];
    const fs = funnelSvg(head); el.appendChild(cardT(`${head.name} · licensed, activated, used`, fs, { svg: fs, png: `Licence_Funnel_${head.key}`, src: `licence report · activation from the configuration · usage from ${head.m && head.m.counters.join(", ")} over ${res.periods.length} period(s)` }));
    const ps = positionSvg(res); el.appendChild(cardT("Licence position per feature", ps, { svg: ps, png: "Licence_Position", src: "bar length: licensed capacity, with activations beyond it added at the end" }));
    const ns = nodesSvg(res); if (ns) el.appendChild(cardT(`${ns.f.name} · every node at a glance`, ns.svg, { svg: ns.svg, png: `Licence_Nodes_${ns.f.key}`, src: `${ns.f.nodes.length} nodes · one square each`, note: "Point at a square to see its node. The By node tab of the workbook lists every one." }));
    const items = [];
    res.feats.filter((f) => f.beyond).forEach((f) => items.push({ t: `${f.name}: ${f.beyond} cell(s) activated beyond licence`, x: `Nodes ${f.nodes.filter((n) => n.act > n.lic).map((n) => `${n.node} (${n.act} on, ${n.lic} licensed)`).join(", ")}: activated with no licence capacity, a compliance risk at the next audit.`, ref: "Action: buy the keys or switch the feature off on these cells", tone: "red" }));
    res.feats.filter((f) => f.off).forEach((f) => items.push({ t: `${f.name}: ${TK.fmt(f.off)} ${f.per === "node" ? "node" : "cell"} licence(s) paid for, never switched on`, x: `${f.nodes.filter((n) => n.lic > n.act).length} node(s) carry licences with the feature off${Number.isFinite(f.saving) ? `; at your rate that is ${TK.fmt(f.saving)} a year` : ""}.${res.opp.some((p) => p.f === f) ? ` ${res.opp.filter((p) => p.f === f).length} of these cells are activation candidates, ranked by traffic.` : ""}`, ref: "Action: drop at renewal, or activate where traffic needs it", tone: "amber" }));
    res.feats.filter((f) => Number.isFinite(f.idle) && f.idle).forEach((f) => items.push({ t: `${f.name}: ${TK.fmt(f.idle)} active but idle`, x: `Activated, with no ${f.m.counters.join(", ")} above ${f.m.above} in ${res.periods.length} period(s). An activated feature that never triggers often points to a parameter or a dependency, not a missing licence.`, ref: "Action: check the feature's dependencies before dropping the keys", tone: "amber" }));
    res.feats.filter((f) => f.strays && f.strays.length).forEach((f) => items.push({ t: `${f.name}: usage on ${f.strays.length} cell(s) the export shows as off`, x: `${f.strays.slice(0, 6).map((c) => c.name).join(", ")}: the counter and the activation export disagree; check the export time or the counter mapping.`, tone: "teal" }));
    res.lookup.concat(res.unmapped).forEach((f) => items.push({ t: `${f.name}: usage not measured`, x: !f.m ? `Licence key ${f.key} has no entry in the feature map.` : f.counterStatus === "no usage counter in the map" ? "The feature map names no usage counter. Look it up in your vendor's documentation for that release and add it to the map." : `The counter ${f.m.counters.join(", ")} is not in the PM files.`, ref: "Its licences are left out of the idle count until the counter is known.", tone: "teal" }));
    el.appendChild(cardT("Findings", TK.ui.findings(items)));
    el.appendChild(cardT("Licence position", TK.ui.table(["Feature", "Key", "Per", "Licensed", "Activated", "Used", "Never switched on", "Active, idle", "Beyond licence", "Status"], res.feats.map((f) => [f.name, f.key, f.per, f.L, f.A, Number.isFinite(f.U) ? f.U : "unknown", f.off, Number.isFinite(f.idle) ? f.idle : "unknown", f.beyond, f.beyond ? TK.ui.pill(f.status, "red") : f.status.startsWith("usage") || f.status.startsWith("no map") ? TK.ui.pill(f.status, "teal") : f.off || f.idle ? TK.ui.pill(f.status, "amber") : TK.ui.pill(f.status, "green")]))));
    if (res.opp.length) el.appendChild(cardT("Activation opportunities: paid for, switched off", TK.ui.table(["Feature", "Cell", "Node", res.traffic ? `${res.trafficName} (period)` : "Traffic", "Rank"], res.opp.slice(0, 200).map((p, i) => [p.f.name, p.c.name, p.node, Number.isFinite(p.t) ? Math.round(p.t) : "–", i + 1]), { max: 15 }), { note: res.traffic ? "Ranked by traffic: the first rows are the cells where the feature would carry the most." : "Add a traffic measure from the PM files to rank them." }));
  }

  /* ---------- deliverables ---------- */
  function xlsx(res) {
    const cellRows = []; res.feats.filter((f) => f.per === "cell" && f.m).forEach((f) => f.nodes.forEach((n) => n.cells.forEach((c) => { const on = f.act.has(c), used = f.used.has(c); cellRows.push([f.name, f.key, c.name, n.node, on ? "on" : "off", Number.isFinite(c["u_" + f.key]) ? c["u_" + f.key] : "", f.counterStatus !== "read" ? "usage unknown" : on ? (used ? "used" : "active, idle") : n.lic > n.act ? "licensed, off" : "not licensed"]); })));
    return xlsxT([
      { name: "Features", headers: ["Feature", "Licence key", "Per", "Licensed", "Activated", "Used", "Never switched on", "Active, idle", "Beyond licence", "Usage counter", "Counter status", "Annual fee", "Saving if dropped", "Status", "Source"], rows: res.feats.map((f) => [f.name, f.key, f.per, f.L, f.A, Number.isFinite(f.U) ? f.U : "unknown", f.off, Number.isFinite(f.idle) ? f.idle : "unknown", f.beyond, f.m ? f.m.counters.join(", ") : "", f.counterStatus, Number.isFinite(f.fee) ? f.fee : "", Number.isFinite(f.saving) ? f.saving : "", f.status, f.m ? f.m.src : ""]) },
      { name: "By node", headers: ["Feature", "Node", "Licensed", "Activated", "Used", "Never switched on", "Beyond licence"], rows: res.feats.flatMap((f) => f.nodes.map((n) => [f.name, n.node, n.lic, n.act, n.readable ? n.used : "unknown", Math.max(0, n.lic - n.act), Math.max(0, n.act - n.lic)])), flagCol: 6 },
      { name: "By cell", headers: ["Feature", "Licence key", "Cell", "Node", "Activation", "Usage in the period", "Status"], rows: cellRows },
      { name: "Lookup needed", headers: ["Feature", "Licence key", "Why"], rows: res.lookup.concat(res.unmapped).map((f) => [f.name, f.key, !f.m ? "no feature map entry" : f.counterStatus]) },
    ], { title: "Licence position" });
  }
  async function pdf(res) {
    const blocks = [{ tiles: [{ k: "Never switched on", v: TK.fmt(res.nOff) }, { k: "Active but idle", v: TK.fmt(res.nIdle) }, { k: "Beyond licence", v: String(res.nBeyond) }, { k: "Features", v: String(res.feats.length) }] }];
    blocks.push({ p: `Licence report, activation state and ${res.periods.length} period(s) of usage. ${res.price.size ? "Savings at your contract rates." : "No contract prices loaded: savings are left as count × your annual fee per licence."}` });
    blocks.push({ svg: positionSvg(res), caption: "Licence position per feature" });
    blocks.push({ h: "Keys to drop or put to work" });
    res.feats.forEach((f) => {
      blocks.push({ h: `${f.name} (${f.key})`, level: 2 });
      blocks.push({ kv: [["Licensed", `${TK.fmt(f.L)} ${f.per}s`], ["Activated", `${TK.fmt(f.A)}`], ["Used", Number.isFinite(f.U) ? TK.fmt(f.U) : "unknown: usage counter needs a library lookup"], ["Never switched on", `${TK.fmt(f.off)}${Number.isFinite(f.saving) ? ` · ${TK.fmt(f.saving)} a year at your rate` : " · × your annual fee"}`], ["Active, idle", Number.isFinite(f.idle) ? `${TK.fmt(f.idle)}: check dependencies before dropping` : "unknown"], ["Beyond licence", f.beyond ? `${f.beyond}: buy keys or switch off (${f.nodes.filter((n) => n.act > n.lic).map((n) => n.node).join(", ")})` : "none"], ["Nodes to drop keys on", f.nodes.filter((n) => n.lic > n.act).slice(0, 30).map((n) => `${n.node} (${n.lic - n.act})`).join(", ") + (f.nodes.filter((n) => n.lic > n.act).length > 30 ? "…" : "") || "none"]] });
      if (f === res.feats.find((x) => Number.isFinite(x.U) && x.off && x.idle)) blocks.push({ svg: funnelSvg(f), caption: `${f.name}: licensed, activated, used` });
    });
    return docT({ title: "Renewal pack", subtitle: `${TK.fmt(res.nOff)} licences never switched on · ${TK.fmt(res.nIdle)} active but idle · ${res.nBeyond} beyond licence`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "CF-04", name: "Feature and Licence Check", cat: "Configuration & Parameters", kit: "RAN · RF · Core Toolkit", value: "Counts, for each licensed feature, how much you pay for, how much is switched on and how much is really used. It names the licences that were never activated and the cells that run a feature without a licence.",
    intro: "Load the licence report, the export that holds the feature switches, about four weeks of usage counters, and a small table that says which switch and which counter belong to each licence key.",
    seeHint: "Licensed against activated against used, per feature, with the cells and nodes behind every number",
    inputs: [
      { id: "lic", name: "Licence report", get: "OSS licence management export", fmt: "CSV or XML: node, licence key, description, licensed count, unit, expiry", accept: ".csv,.xlsx,.xml,.txt" },
      { id: "cm", name: "Activation state", get: "OSS bulk CM export · ENM · U2020/MAE · NetAct · UME", fmt: "XML or CSV with the feature switch of each cell or node", accept: ".xml,.csv,.txt,.zip,.xlsx" },
      { id: "pm", name: "Feature usage counters", get: "OSS PM export", fmt: "3GPP XML or CSV: period, cell and one column per usage counter, for about four weeks", accept: ".xml,.csv,.txt,.xlsx,.zip" },
      { id: "map", name: "Feature map", get: "your vendor's documentation for that release", fmt: "CSV or Excel: feature, licence key, licensed per cell or node, activation parameter, value when on, usage counter", accept: ".csv,.xlsx,.txt" },
      { id: "price", name: "Contract prices", get: "Procurement", fmt: "CSV or Excel: licence key, annual fee", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "traffic", name: "Traffic measure for ranking", get: "A counter or KPI in your PM files", fmt: "Ranks the cells worth activating", field: { type: "text", value: "dl_volume_mb", placeholder: "counter name", sample: true } },
    ],
    steps: ["Integrity check", "Keys matched to features", "Activation read", "Usage per cell", "Gaps listed", "Priced at your rates"],
    miss: "A feature with no usage counter in the map is shown as usage unknown. It is not counted as idle, and the page says which counter to look up.",
    sample, run: runTidy, render: renderTidy,
    who: "For network planning, optimisation and the people who renew vendor contracts.",
    limits: ["It counts what the licence report and the switches say. It does not read the contract itself, so check bundles and minimum quantities before you drop a key.", "A feature with no use in four weeks may still be needed for an event or a season.", "Usage is read from the counters named in your map. A wrong counter gives a wrong idle count."],
    facts: (r) => ({ never_on: r.nOff, active_idle: r.nIdle, beyond_licence: r.nBeyond, nodes_beyond: TK.uniq(r.feats.flatMap((f) => f.nodes.filter((n) => n.act > n.lic).map((n) => n.node))).sort().join(", "), usage_unknown: r.lookup.length, activation_candidates: r.opp.length, first_candidate: r.opp.length ? r.opp[0].c.name : "none", most_unused_feature: r.feats.slice().sort((a, b) => b.off - a.off)[0].name, carrier_aggregation_used: TK.sum(r.feats.filter((f) => /Carrier/.test(f.name)).map((f) => (Number.isFinite(f.U) ? f.U : 0))) }),
    verdict: (r) => {
      const short = (f) => f.name.replace(/ \(sample\)$/, ""), s = (n, a, b) => `${TK.fmt(n)} ${n === 1 ? a : b}`, top = r.feats.slice().sort((a, b) => b.off - a.off)[0], unk = r.lookup.length + r.unmapped.length ? ` Usage could not be measured for ${s(r.lookup.length + r.unmapped.length, "feature", "features")}.` : "";
      if (!r.nOff && !r.nIdle && !r.nBeyond) return `Every licensed feature that could be measured is switched on and in use.${unk}`;
      return [r.nOff ? `<b>${s(r.nOff, "licence is", "licences are")} paid for and never switched on</b>, ${TK.fmt(top.off)} of them for ${short(top)}.` : "Every licence is switched on.", r.nIdle ? `${s(r.nIdle, "more is", "more are")} on but showed no use in the period.` : "", r.nBeyond ? `<b>${s(r.nBeyond, "activation has", "activations have")} no licence</b>.` : ""].filter(Boolean).join(" ") + unk;
    },
    deliver: [
      { name: "Licence_Position", fmt: ["xlsx"], desc: "Licensed, activated and used for each feature, node and cell, in one workbook.", make: async (res) => xlsx(res) },
      { name: "Renewal_Pack", fmt: ["pdf"], desc: "The keys you could drop at renewal, with the saving when contract prices are loaded.", make: async (res) => pdf(res) },
      { name: "Activation_Opportunities", fmt: ["csv"], desc: "Cells where a paid feature is off, the busiest cells first, with the switch to set.", make: async (res) => { if (!res.opp.length) throw new Error("No licensed capacity is switched off: nothing to activate."); return csvT(["feature", "licence_key", "cell", "node", res.traffic ? res.trafficName : "traffic", "rank", "activation_parameter", "on_value"], res.opp.map((p, i) => [p.f.name, p.f.key, p.c.name, p.node, Number.isFinite(p.t) ? Math.round(p.t) : "", i + 1, p.f.m ? p.f.m.aParam : "", p.f.m ? p.f.m.aOn[0] : ""])); } },
    ],
    money: { terms: [{ id: "a", label: "Idle licences removed", auto: (res) => res.nOff }, { id: "b", label: "Annual fee per licence" }], ops: ["×"], expr: "a*b", result: "Saving per year", note: "The fee comes from your contract. The number of licences that were never switched on is filled in for you." },
    tech: [
      "Two or three months before a licence renewal, to decide which keys to keep.",
      "After a feature rollout, to find the cells where the feature is on but never triggers.",
      "Before a vendor's licence audit, to correct cells that run beyond the licensed count.",
    ],
  });
})();
