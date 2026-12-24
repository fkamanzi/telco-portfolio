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
/* CF-06 Vendor Swap Mapper */
(function () {
  const isNum = (v) => v !== "" && v !== null && v !== undefined && Number.isFinite(TK.num(v));
  const fmtNum = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000));
  const eng = (v, u) => (Number.isFinite(v) ? `${fmtNum(v)}${u ? " " + u : ""}` : "–");
  const MATCH = { ok: "matched", near: "closest match", none: "no counterpart", range: "outside the new range" };

  /* ---------- sample: cluster 9, Vendor A out, Vendor B in; behaviour map from both references; KPIs before and after cutover; illustrative ---------- */
  function sample() {
    const rnd = TK.rng(606);
    const sites = TK.range(40).map((i) => 901 + i);
    const old = [], cells = [];
    sites.forEach((n) => { const ne = `NE=S${n}`; old.push([ne, "site", "enb_id", 10000 + n], [ne, "site", "sw_release", "A-23.4"], [ne, "site", "lb_inter_layer", n % 4 === 0 ? 1 : 0]);
      [1, 2, 3].forEach((k) => { const c = `L${n}${k}`; cells.push({ c, n, k }); const dn = `${ne},CELL=${c}`; const half = (n * 7 + k) % 10 === 3; old.push([dn, "cell", "cell_id", k], [dn, "cell", "band", 20], [dn, "cell", "earfcn_dl", 6300], [dn, "cell", "cellReselectionPriority", 3], [dn, "cell", "qRxLevMin", -62], [dn, "cell", "threshXHigh", 6], [dn, "cell", "t310", 1000]); const rp = `${dn},REPORT=A3`; old.push([rp, "report_config", "hysteresis", half ? 5 : 6], [rp, "report_config", "a3Offset", 3], [rp, "report_config", "timeToTrigger", (n + k) % 9 === 0 ? 480 : 320]); }); });
    const oldCsv = "# vendor: Sample vendor A; release: A-23.4; exported: 2026-09-14T02:00:00+02:00; export: cluster 9 before the swap (illustrative)\r\n" + csvT(["object", "class", "parameter", "value"], old);
    const map = cells.filter((x) => !(x.n === 917 && x.k === 3) && !(x.n === 933 && x.k === 3)).map((x) => [x.c, `E${x.n}${x.k}`]).concat([["", "E9414"]]);
    const B = (beh, oc, op, osc, ou, nc, np, nsc, nu, nmin, nmax, nlist, oSrc, nSrc) => [beh, oc, op, osc, ou, nc, np, nsc, nu, nmin, nmax, nlist, oSrc, nSrc];
    const nb = "Sample vendor B reference, release B-24.0";
    const beh = [
      B("Idle-mode reselection priority", "cell", "cellReselectionPriority", 1, "", "cell", "resel_priority", 1, "", 0, 7, "", "TS 36.331 CellReselectionPriority INTEGER (0..7)", `${nb}, p. 214 (illustrative)`),
      B("Handover margin", "report_config", "hysteresis", 0.5, "dB", "cell", "ho_hysteresis_db", 1, "dB", 0, 15, "", "TS 36.331 Hysteresis INTEGER (0..30), value x 0.5 dB", `${nb}, p. 342 (illustrative)`),
      B("A3 offset", "report_config", "a3Offset", 0.5, "dB", "cell", "a3_offset_half_db", 0.5, "dB", -30, 30, "", "TS 36.331 a3-Offset INTEGER (-30..30), value x 0.5 dB", `${nb}, p. 343 (illustrative)`),
      B("Time to trigger", "report_config", "timeToTrigger", 1, "ms", "cell", "ttt_ms", 1, "ms", "", "", "0;40;64;80;100;128;160;256;320;480;512;640;1024;1280;2560;5120", "TS 36.331 TimeToTrigger ENUMERATED {ms0 ... ms5120}", `${nb}, p. 344 (illustrative)`),
      B("Inter-frequency threshold, high", "cell", "threshXHigh", 2, "dB", "cell", "interfreq_thresh_high_db", 1, "dB", 0, 62, "", "TS 36.331 ReselectionThreshold INTEGER (0..31), value x 2 dB", `${nb}, p. 220 (illustrative)`),
      B("Minimum receive level", "cell", "qRxLevMin", 2, "dBm", "cell", "rx_lev_min_dbm", 1, "dBm", -140, -44, "", "TS 36.331 Q-RxLevMin INTEGER (-70..-22), value x 2 dBm", `${nb}, p. 211 (illustrative)`),
      B("Radio link failure timer", "cell", "t310", 1, "ms", "cell", "rlf_t310_ms", 1, "ms", "", "", "0;50;100;200;500;1000;2000", "TS 36.331 t310 ENUMERATED {ms0 ... ms2000}", `${nb}, p. 233 (illustrative)`),
      B("Load balancing between layers", "site", "lb_inter_layer", 1, "", "", "", "", "", "", "", "", "Sample vendor A feature description (illustrative)", `${nb}: no equivalent behaviour found (illustrative)`),
    ];
    const behCsv = csvT(["behaviour", "old_class", "old_parameter", "old_scale", "old_unit", "new_class", "new_parameter", "new_scale", "new_unit", "new_min", "new_max", "new_allowed_values", "old_source", "new_source"], beh);
    // KPIs: four weeks before cutover per old cell, one week after per new cell
    const kOld = [], kNew = [], drop0 = new Map();
    cells.forEach((x) => { const base = 0.45 + 0.35 * rnd(); drop0.set(x.c, base); for (let d = 0; d < 28; d++) { const day = new Date(Date.UTC(2026, 7, 17 + d)); kOld.push([day.toISOString().slice(0, 10), x.c, Math.round((0.8 + 0.4 * rnd()) * 900), Math.round(base * (1 + rnd.norm(0, 0.08)) * 1000) / 1000]); } });
    const worse = new Set(cells.filter((x) => (x.n * 7 + x.k) % 10 === 3).slice(0, 5).map((x) => x.c).concat(["L9282"]));
    cells.forEach((x) => { const m = map.find((r) => r[0] === x.c); if (!m) return; for (let d = 0; d < 7; d++) { const day = new Date(Date.UTC(2026, 8, 28 + d)); const f = worse.has(x.c) ? 1.35 : 1; kNew.push([day.toISOString().slice(0, 10), m[1], Math.round((0.8 + 0.4 * rnd()) * 900), Math.round(drop0.get(x.c) * f * (1 + rnd.norm(0, 0.08)) * 1000) / 1000]); } });
    return {
      old: [{ name: "vendorA_cluster9_before_swap.csv", data: oldCsv }],
      cmap: [{ name: "cell_mapping_cluster9.xlsx", data: xlsxT([{ name: "Mapping", headers: ["old_cell", "new_cell"], rows: map }], { title: "Cell mapping cluster 9 (illustrative)" }) }],
      beh: [{ name: "behaviour_map_A-23.4_to_B-24.0.csv", data: behCsv }],
      kold: [{ name: "kpi_daily_before_cutover.csv", data: csvT(["date", "cell", "dl_volume_mb", "drop_rate_pct"], kOld) }],
      knew: [{ name: "kpi_daily_after_cutover.csv", data: csvT(["date", "cell", "dl_volume_mb", "drop_rate_pct"], kNew) }],
    };
  }

  /* ---------- readers ---------- */
  async function tabs(f) { if (f.kind === "xlsx") return (await f.sheets()).filter((t) => t.rows.length); return [await TK.cfx.tableOf(f)]; }
  async function readBeh(ctx, files) {
    const out = [];
    for (const f of files || []) for (const tb of await tabs(f)) {
      const I = (re) => tb.idx(re);
      const ix = { b: I([/^(behaviou?r|function|description)$/i]), oc: I([/^old[ _]?(class|object)$/i]), op: I([/^old[ _]?(parameter|param|setting)$/i]), os: I([/^old[ _]?(scale|step|multiplier)$/i]), ou: I([/^old[ _]?unit$/i]), nc: I([/^new[ _]?(class|object)$/i]), np: I([/^new[ _]?(parameter|param|setting)$/i]), ns: I([/^new[ _]?(scale|step|multiplier)$/i]), nu: I([/^new[ _]?unit$/i]), nmin: I([/^new[ _]?min/i]), nmax: I([/^new[ _]?max/i]), nl: I([/^new[ _]?(allowed[ _]?values|values|list)$/i]), osrc: I([/^old[ _]?(source|page|reference)$/i]), nsrc: I([/^new[ _]?(source|page|reference)$/i]) };
      if (ix.op < 0) { ctx.log(`${tb.name}: the behaviour map needs an old_parameter column`, "w"); continue; }
      tb.rows.forEach((r) => { const g = (i) => (i >= 0 ? String(r[i] === undefined ? "" : r[i]).trim() : ""); if (!g(ix.op)) return; out.push({ beh: g(ix.b) || g(ix.op), oc: g(ix.oc), op: g(ix.op), os: isNum(g(ix.os)) ? TK.num(g(ix.os)) : NaN, ou: g(ix.ou), nc: g(ix.nc), np: g(ix.np), ns: isNum(g(ix.ns)) ? TK.num(g(ix.ns)) : NaN, nu: g(ix.nu), nmin: isNum(g(ix.nmin)) ? TK.num(g(ix.nmin)) : NaN, nmax: isNum(g(ix.nmax)) ? TK.num(g(ix.nmax)) : NaN, nl: g(ix.nl) ? g(ix.nl).split(/[;|]/).map((x) => x.trim()).filter(Boolean) : null, osrc: g(ix.osrc), nsrc: g(ix.nsrc), file: f.name }); });
    }
    return out;
  }
  async function readCellMap(ctx, files) {
    const out = [];
    for (const f of files || []) for (const tb of await tabs(f)) {
      const o = tb.idx([/^(old[ _]?cell|source[ _]?cell|from|old)$/i, /old/i]), n = tb.idx([/^(new[ _]?cell|target[ _]?cell|to|new)$/i, /new/i]);
      if (o < 0 || n < 0) { ctx.log(`${tb.name}: needs old cell and new cell columns`, "w"); continue; }
      tb.rows.forEach((r) => { const a = String(r[o] === undefined ? "" : r[o]).trim(), b = String(r[n] === undefined ? "" : r[n]).trim(); if (a || b) out.push({ old: a, neu: b }); });
    }
    return out;
  }
  async function readKpi(ctx, files) {
    const S = new Map(); let names = [];
    for (const f of files || []) {
      const tb = await f.table(); const ti = tb.idx([/^(date|time|day|timestamp|period[ _]?start)$/i, /date|time/i]), ci = tb.idx([/^(cell|cell[ _]?(name|id)|object)$/i, /cell/i]);
      if (ci < 0) { ctx.log(`${f.name}: needs a cell column`, "w"); continue; }
      const ks = tb.headers.map((h, i) => i).filter((i) => i !== ti && i !== ci && tb.rows.slice(0, 50).some((r) => isNum(r[i])));
      names = TK.uniq(names.concat(ks.map((i) => tb.headers[i])));
      tb.rows.forEach((r) => { const c = String(r[ci]).trim().toUpperCase(); if (!S.has(c)) S.set(c, {}); const m = S.get(c); ks.forEach((i) => { if (isNum(r[i])) { const k = tb.headers[i]; (m[k] = m[k] || []).push(TK.num(r[i])); } }); });
    }
    return { S, names };
  }

  /* ---------- analysis ---------- */
  async function run(ctx) {
    const F = ctx.files, o = ctx.opts, X = TK.cfx;
    if (!(F.old || []).length) ctx.fail("The outgoing vendor's configuration is needed.", [{ what: "Outgoing configuration", how: "The old vendor's OSS bulk CM export, all cells of the cluster (XML or CSV)." }]);
    if (!(F.beh || []).length) ctx.fail("The behaviour map from both vendors' documentation is needed: settings are never mapped by name alone.", [{ what: "Behaviour map", how: "From each vendor's documentation for its release: behaviour, old parameter with scale and unit, new parameter with scale, unit and range, and the pages each relies on." }]);
    // step 0
    ctx.step(0, "run");
    const exps = (await X.read(ctx, F.old, {})).filter((e) => e.loaded || e.held), beh = await readBeh(ctx, F.beh), cmap = await readCellMap(ctx, F.cmap);
    if (!exps.length) ctx.fail("The outgoing configuration could not be read.", [{ what: "Bulk CM export", how: "XML or CSV straight from the old vendor's OSS." }]);
    const V = X.view(exps); const byName = new Map(V.cells.map((c) => [c.name.toUpperCase(), c]));
    ctx.step(0, "ok", `${TK.fmt(V.cells.length)} old cells; ${beh.length} behaviour(s) in the map; ${cmap.length ? `${cmap.length} cell mapping row(s)` : "no cell mapping: new cells keep the old names"}`);
    // step 1: units decoded with the old scale
    ctx.step(1, "run");
    const kids = new Map(); exps.forEach((e) => e.objs.forEach((ob) => { let d = ob.obj, c = null; for (let k = 0; k < 6 && d && !c; k++) { const x = e.objs.get(d); if (x && x.cell) c = x.cell; d = X.parent(d); } if (c) { if (!kids.has(c)) kids.set(c, []); kids.get(c).push(ob); } }));
    const nodeObj = new Map(); exps.forEach((e) => e.objs.forEach((ob) => { if (ob.kind === "node" && ob.site) { if (!nodeObj.has(ob.site.toUpperCase())) nodeObj.set(ob.site.toUpperCase(), []); nodeObj.get(ob.site.toUpperCase()).push(ob); } }));
    const valOf = (c, b) => { const pool = (kids.get(c) || []).concat(nodeObj.get((c.site || "").toUpperCase()) || []); const ob = pool.find((x) => (!b.oc || String(x.cls).toLowerCase() === b.oc.toLowerCase()) && Object.keys(x.p).some((k) => k.toLowerCase() === b.op.toLowerCase())); if (!ob) return null; const k = Object.keys(ob.p).find((q) => q.toLowerCase() === b.op.toLowerCase()); return { ob, raw: ob.p[k] }; };
    const undecoded = beh.filter((b) => b.np && !Number.isFinite(b.os));
    ctx.step(1, undecoded.length ? "warn" : "ok", `${beh.filter((b) => Number.isFinite(b.os)).length} old setting(s) decoded with their documented scale${undecoded.length ? `; ${undecoded.map((b) => b.op).join(", ")} without a scale: flagged` : ""}`);
    // step 2: mapped by behaviour, cell by cell
    ctx.step(2, "run");
    const cm = cmap.length ? cmap : V.cells.map((c) => ({ old: c.name, neu: c.name }));
    const pairs = cm.filter((m) => m.old && m.neu).map((m) => ({ m, c: byName.get(m.old.toUpperCase()) || null }));
    const lost = V.cells.filter((c) => !cm.some((m) => m.old && m.old.toUpperCase() === c.name.toUpperCase() && m.neu));
    const fresh = cm.filter((m) => !m.old && m.neu), missingOld = pairs.filter((p) => !p.c);
    const tie = o.tie === "down" ? "down" : "up";
    const out = [];
    pairs.filter((p) => p.c).forEach(({ m, c }) => beh.forEach((b) => {
      const v = valOf(c, b); if (!v) return;
      const row = { old: c.name, neu: m.neu, site: c.site, b, raw: v.raw, oEng: NaN, nRaw: "", nEng: NaN, st: "ok", note: "" };
      if (!b.np) { row.st = "none"; row.note = "no documented equivalent: a decision for the swap team"; out.push(row); return; }
      if (!Number.isFinite(b.os) || !isNum(v.raw)) { if (!isNum(v.raw) && b.nl && b.nl.some((x) => x.toLowerCase() === String(v.raw).toLowerCase())) { row.nRaw = v.raw; out.push(row); return; } row.st = "none"; row.note = !Number.isFinite(b.os) ? "old scale not documented: not converted" : "value is not a number and has no documented counterpart"; out.push(row); return; }
      const e0 = TK.num(v.raw) * b.os; row.oEng = e0;
      const ns = Number.isFinite(b.ns) ? b.ns : 1; if (b.ou && b.nu && b.ou.toLowerCase() !== b.nu.toLowerCase()) { row.st = "none"; row.note = `units differ (${b.ou} to ${b.nu}): convert in the map`; out.push(row); return; }
      const q = e0 / ns; const near = Math.abs(q - Math.round(q)) > 1e-9; const lo = Math.floor(q), half = Math.abs(q - lo - 0.5) < 1e-9, r = near && half ? (tie === "up" ? lo + 1 : lo) : Math.round(q);
      row.nRaw = r; row.nEng = r * ns; if (near) { row.st = "near"; row.note = `${eng(e0, b.ou)} has no ${fmtNum(ns)} ${b.nu} step: ${eng(r * ns, b.nu)} ${half ? ` (halfway, rounded ${tie})` : " (nearest)"}`; }
      if (b.nl) { if (!b.nl.some((x) => isNum(x) && TK.num(x) === r)) { row.st = "range"; row.note = `${eng(r * ns, b.nu)} is not an allowed value in the new release`; } }
      else if ((Number.isFinite(b.nmin) && r < b.nmin) || (Number.isFinite(b.nmax) && r > b.nmax)) { row.st = "range"; row.note = `${eng(r * ns, b.nu)} is outside the new range ${fmtNum(b.nmin * ns)} to ${fmtNum(b.nmax * ns)} ${b.nu}`; }
      out.push(row);
    }));
    ctx.step(2, "ok", `${pairs.length - missingOld.length} new cell(s) mapped from their old cell; ${out.length} setting value(s) carried by behaviour${lost.length ? `; ${lost.length} old cell(s) with no new cell` : ""}${fresh.length ? `; ${fresh.length} new cell(s) with no old cell` : ""}`);
    // step 3: scales converted
    ctx.step(3, "run");
    const nNear = out.filter((r) => r.st === "near").length, nRange = out.filter((r) => r.st === "range").length;
    ctx.step(3, nNear || nRange ? "warn" : "ok", `${out.filter((r) => r.st === "ok").length} value(s) converted exactly, ${nNear} to the closest step, ${nRange} landing outside the new range`);
    // step 4: pages cited
    ctx.step(4, "run");
    const uncited = beh.filter((b) => !b.osrc || (b.np && !b.nsrc));
    ctx.step(4, uncited.length ? "warn" : "ok", uncited.length ? `${uncited.length} mapping(s) without a cited source: ${uncited.map((b) => b.beh).join(", ")}` : `every mapping cites the old and new references (${TK.uniq(beh.map((b) => b.file)).join(", ")})`);
    // step 5: gaps flagged, parity measured
    ctx.step(5, "run");
    const decisions = [];
    beh.filter((b) => !b.np).forEach((b) => { const rows = out.filter((r) => r.b === b); const on = rows.filter((r) => isNum(r.raw) && TK.num(r.raw) !== 0); decisions.push({ kind: "no counterpart", what: b.beh, detail: `${b.op}: ${on.length ? `${on.length} cell(s) on ${TK.uniq(on.map((r) => r.site)).length} node(s) have it switched on` : `${rows.length} cell(s) carry it`}; ${b.nsrc || "no documented equivalent"}.`, cells: on.length ? on : rows, src: b.osrc }); });
    TK.uniq(out.filter((r) => r.st === "range").map((r) => r.b)).forEach((b) => { const rows = out.filter((r) => r.b === b && r.st === "range"); decisions.push({ kind: "outside the new range", what: b.beh, detail: `${rows.length} cell(s): ${rows[0].note}.`, cells: rows, src: b.nsrc }); });
    TK.uniq(out.filter((r) => r.st === "near").map((r) => r.b)).forEach((b) => { const rows = out.filter((r) => r.b === b && r.st === "near"); decisions.push({ kind: "closest step, to confirm", what: b.beh, detail: `${rows.length} cell(s): ${rows[0].note}.`, cells: rows, src: b.nsrc, soft: true }); });
    if (lost.length) decisions.push({ kind: "old cell with no new cell", what: "Cell mapping", detail: `${lost.map((c) => c.name).join(", ")}: their behaviour is not carried; confirm they are retired.`, cells: [] });
    if (fresh.length) decisions.push({ kind: "new cell with no old cell", what: "Cell mapping", detail: `${fresh.map((m) => m.neu).join(", ")}: no old baseline; start from the cluster's mapped values.`, cells: [] });
    // parity: each new cell against its old self
    const ko = await readKpi(ctx, F.kold), kn = await readKpi(ctx, F.knew);
    const dirs = {}; String(o.kpis || "").split(/[;,]/).map((s) => s.trim()).filter(Boolean).forEach((s) => { const m = /^(.+?)\s*:\s*([+-])$/.exec(s); if (m) dirs[m[1].trim()] = m[2]; });
    const tol = Number.isFinite(TK.num(o.tol)) ? TK.num(o.tol) / 100 : NaN;
    const parity = [];
    if (ko.S.size && kn.S.size && Number.isFinite(tol)) pairs.filter((p) => p.c).forEach(({ m, c }) => { const a = ko.S.get(c.name.toUpperCase()), b = kn.S.get(m.neu.toUpperCase()); if (!a || !b) return; Object.keys(dirs).forEach((k) => { if (!a[k] || !b[k]) return; const va = TK.sum(a[k]) / a[k].length, vb = TK.sum(b[k]) / b[k].length; const ch = va ? vb / va - 1 : NaN; const bad = dirs[k] === "+" ? ch < -tol : ch > tol; parity.push({ old: c.name, neu: m.neu, kpi: k, va, vb, ch, bad, near: out.some((r) => r.old === c.name && r.st === "near") }); }); });
    const below = parity.filter((p) => p.bad);
    ctx.step(5, decisions.filter((d) => !d.soft).length ? "warn" : "ok", `${decisions.filter((d) => !d.soft).length} decision(s) for the swap team, ${decisions.filter((d) => d.soft).length} closest match(es) to confirm${parity.length ? `; parity: ${TK.uniq(below.map((p) => p.neu)).length} new cell(s) below their old baseline beyond ${TK.fmt(tol * 100, 0)} %` : ko.S.size && !kn.S.size ? "; no KPIs after cutover yet: parity runs when they are added" : ""}`);
    return { V, beh, out, pairs, lost, fresh, decisions, parity, below, tol, dirs, ko, kn, tie, exps, cmap: cm };
  }

  /* ---------- visuals ---------- */
  function linkSvg(res) {
    const bs = res.beh; const w = 760, rh = 54, T = 34, h = T + bs.length * rh + 40; const LW = 300, RX = 460;
    let s = `<text x="0" y="18" class="vs">${TK.esc(res.exps[0] ? res.exps[0].vendor + " · outgoing" : "Outgoing")}</text><text x="${RX}" y="18" class="vs">Incoming</text>`;
    bs.forEach((b, i) => { const rows = res.out.filter((r) => r.b === b); const st = !b.np ? "none" : rows.some((r) => r.st === "range") ? "range" : rows.some((r) => r.st === "near") ? "near" : "ok"; const col = st === "ok" ? "var(--green)" : st === "near" ? "var(--amber)" : "var(--red)"; const y = T + i * rh;
      s += `<rect x="0" y="${y}" width="${LW}" height="${rh - 10}" rx="10" fill="var(--soft)"/><text x="12" y="${y + 18}" class="vl">${TK.esc(TK.viz.clip(b.beh, 36))}</text><text x="12" y="${y + 35}" class="vs">${TK.esc(TK.viz.clip(`${b.op}${Number.isFinite(b.os) && b.os !== 1 ? ` · ${fmtNum(b.os)} ${b.ou} steps` : b.ou ? ` · ${b.ou}` : ""}`, 44))}</text>`;
      if (b.np) { s += `<path d="M${LW},${y + 22} C${LW + 70},${y + 22} ${RX - 70},${y + 22} ${RX},${y + 22}" fill="none" stroke="${col}" stroke-width="3" ${st === "near" ? 'stroke-dasharray="7 5"' : ""}/><rect x="${RX}" y="${y}" width="${w - RX}" height="${rh - 10}" rx="10" fill="var(--soft)"/><text x="${RX + 12}" y="${y + 18}" class="vl">${TK.esc(TK.viz.clip(b.np, 34))}</text><text x="${RX + 12}" y="${y + 35}" class="vs" fill="${col}">${TK.esc(st === "ok" ? `matched${Number.isFinite(b.ns) && b.ns !== b.os ? ` · ${fmtNum(b.ns)} ${b.nu} steps, converted` : ""}` : st === "near" ? `closest match · ${fmtNum(b.ns)} ${b.nu} steps` : "outside the new range")}</text>`; }
      else s += `<line x1="${LW}" x2="${LW + 60}" y1="${y + 22}" y2="${y + 22}" stroke="var(--red)" stroke-width="3"/><circle cx="${LW + 66}" cy="${y + 22}" r="6" fill="var(--red)"/><text x="${RX}" y="${y + 27}" class="vl" fill="var(--red)">no documented equivalent · decision</text>`; });
    const nd = res.decisions.filter((d) => !d.soft).length; s += `<text x="0" y="${h - 12}" class="vt" fill="${nd ? "var(--red)" : "var(--green)"}">${nd ? `${nd} decision${nd === 1 ? "" : "s"} for the swap team` : "every behaviour has a documented counterpart"}</text>`;
    return TK.viz.svg(w, h, s);
  }
  function nearSvg(res) {
    const b = res.beh.find((x) => res.out.some((r) => r.b === x && r.st === "near")); if (!b) return "";
    const rows = res.out.filter((r) => r.b === b); const by = new Map(); rows.forEach((r) => { const k = `${eng(r.oEng, b.ou)} → ${eng(r.nEng, b.nu)}`; if (!by.has(k)) by.set(k, { n: 0, near: r.st === "near" }); by.get(k).n++; });
    return { b, svg: TK.viz.bars(Array.from(by.entries()).sort((x, y) => y[1].n - x[1].n).map(([k, v]) => ({ label: k, sub: v.near ? "closest step: confirm" : "exact", value: v.n, text: `${v.n} cells`, color: v.near ? "var(--amber)" : "var(--green)" })), { lw: 260, vw: 80 }) };
  }
  function paritySvg(res) {
    const k = Object.keys(res.dirs).find((x) => res.parity.some((p) => p.kpi === x && p.bad)) || Object.keys(res.dirs).find((x) => res.parity.some((p) => p.kpi === x)); if (!k) return "";
    const ps = res.parity.filter((p) => p.kpi === k); const w = 760, h = 420, L = 70, R = 20, T = 20, B = 50;
    const all = ps.flatMap((p) => [p.va, p.vb]); const nk = TK.viz.nice(Math.min(...all), Math.max(...all), 5); const lo = nk.lo, hi = nk.hi;
    const X = (v) => L + ((w - L - R) * (v - lo)) / (hi - lo), Y = (v) => h - B - ((h - B - T) * (v - lo)) / (hi - lo);
    let s = ""; nk.ticks.forEach((t) => { s += `<line x1="${L}" x2="${w - R}" y1="${Y(t)}" y2="${Y(t)}" stroke="var(--line)"/><text x="${L - 8}" y="${Y(t) + 4}" text-anchor="end" class="vs">${TK.viz.tick(t, nk.step)}</text><text x="${X(t)}" y="${h - B + 18}" text-anchor="middle" class="vs">${TK.viz.tick(t, nk.step)}</text>`; });
    const up = res.dirs[k] === "+"; const band = (f) => (f > 1 ? `M${X(lo)},${Y(lo * f)} L${X(hi / f)},${Y(hi)}` : `M${X(Math.max(lo, lo / f))},${Y(Math.max(lo, lo * f) === lo * f ? lo * f : lo)} L${X(hi)},${Y(hi * f)}`);
    s += `<path d="${band(1)}" stroke="var(--ink)" stroke-width="1.5" fill="none" opacity="0.6"/><path d="${band(up ? 1 - res.tol : 1 + res.tol)}" stroke="var(--red)" stroke-width="1.5" stroke-dasharray="6 5" fill="none"/>`;
    ps.forEach((p) => { s += `<circle cx="${X(p.va).toFixed(1)}" cy="${Y(p.vb).toFixed(1)}" r="${p.bad ? 6 : 4.5}" fill="${p.bad ? "var(--red)" : "var(--teal)"}" opacity="${p.bad ? 0.95 : 0.6}" ${p.near && p.bad ? 'stroke="var(--amber)" stroke-width="3"' : ""}/>`; });
    const busy = ps.filter((p) => p.bad).map((p) => [X(p.va) - 8, Y(p.vb) - 8, X(p.va) + 8, Y(p.vb) + 8]);   // a label goes to the first free place beside its dot
    ps.filter((p) => p.bad).sort((a, b) => a.vb - b.vb).slice(0, 12).forEach((p) => { const x = X(p.va), y = Y(p.vb), tw = TK.viz.tw(p.neu, 12); for (const [side, dy] of [[1, 4], [-1, 4], [1, -9], [-1, -9], [1, 17], [-1, 17]]) { const bx = [side > 0 ? x + 10 : x - 10 - tw, y + dy - 11, side > 0 ? x + 10 + tw : x - 10, y + dy + 3]; if (busy.some((q) => bx[0] < q[2] && bx[2] > q[0] && bx[1] < q[3] && bx[3] > q[1])) continue; busy.push(bx); s += `<text x="${side > 0 ? x + 10 : x - 10}" y="${y + dy}" text-anchor="${side > 0 ? "start" : "end"}" class="vs" fill="var(--red)">${TK.esc(p.neu)}</text>`; break; } });
    s += `<text x="${(L + w - R) / 2}" y="${h - 8}" text-anchor="middle" class="vs">${TK.esc(k)} before cutover (old cell)</text><text x="14" y="${(T + h - B) / 2}" transform="rotate(-90 14 ${(T + h - B) / 2})" text-anchor="middle" class="vs">${TK.esc(k)} after cutover (new cell)</text>`;
    return { k, svg: TK.viz.svg(w, h, s) };
  }

  function render(res, el) {
    const nOk = res.out.filter((r) => r.st === "ok").length, nNear = res.out.filter((r) => r.st === "near").length, nD = res.decisions.filter((d) => !d.soft).length, nB = TK.uniq(res.below.map((p) => p.neu)).length;
    el.append(TK.ui.tiles([
      { k: "Behaviours mapped", v: `${res.beh.filter((b) => b.np).length} of ${res.beh.length}`, d: `${TK.fmt(nOk)} values exact · ${nNear} closest step`, state: "info" },
      { k: "New cells configured", v: String(res.pairs.filter((p) => p.c).length), d: `${res.lost.length} old cell(s) not carried · ${res.fresh.length} new without an old self`, state: res.lost.length || res.fresh.length ? "warn" : "good" },
      { k: "Decisions for the swap team", v: String(nD), d: res.decisions.filter((d) => !d.soft).map((d) => d.what).slice(0, 2).join(" · ") || "none", state: nD ? "bad" : "good" },
      { k: "Below their old baseline", v: res.parity.length ? String(nB) : "–", d: res.parity.length ? `${TK.uniq(res.parity.map((p) => p.neu)).length} cells compared · tolerance ${TK.fmt(res.tol * 100, 0)} %` : "add KPIs after cutover", state: !res.parity.length ? "none" : nB ? "warn" : "good" },
    ]));
    const ls = linkSvg(res); el.appendChild(cardT(`${res.exps[0] ? res.exps[0].vendor : "Outgoing"} to the incoming vendor, by behaviour`, ls, { svg: ls, png: "Behaviour_Mapping", src: "solid: matched · dashed: closest match · red: no counterpart" }));
    const ns = nearSvg(res); if (ns) el.appendChild(cardT(`${ns.b.beh}: how the values land`, ns.svg, { svg: ns.svg, png: "Closest_Match_Values", src: `${ns.b.op} (${fmtNum(ns.b.os)} ${ns.b.ou} steps) to ${ns.b.np} (${fmtNum(ns.b.ns)} ${ns.b.nu} steps)` }));
    const pa = paritySvg(res); if (pa) el.appendChild(cardT(`Parity · ${pa.k}, each new cell against its old self`, pa.svg, { svg: pa.svg, png: "Parity_Report", src: `diagonal: parity · dashed: ${TK.fmt(res.tol * 100, 0)} % tolerance · ring: the cell also has a setting on the closest step`, note: res.below.length ? `${res.below.filter((p) => p.kpi === pa.k).length} cell(s) beyond tolerance on ${pa.k}${TK.uniq(res.below.map((p) => p.kpi)).filter((k) => k !== pa.k).map((k) => `, ${res.below.filter((p) => p.kpi === k).length} on ${k}`).join("")}. ${res.below.filter((p) => p.kpi === pa.k && p.near).length} of those in the picture have a setting on the closest step: check them first.` : "Every compared cell is at parity." }));
    el.appendChild(cardT("Decisions and confirmations", TK.ui.findings(res.decisions.map((d) => ({ t: `${d.what}: ${d.kind}`, x: d.detail, ref: d.src ? `Source: ${d.src}` : "", tone: d.soft ? "amber" : "red" })))));
    el.appendChild(cardT("Mapped configuration, per new cell", TK.ui.table(["New cell", "Old cell", "Behaviour", "Old setting", "Old value", "New setting", "New value", "Match"], TK.sortBy(res.out, (r) => ["range", "near", "ok", "none"].indexOf(r.st)).map((r) => [r.neu, r.old, r.b.beh, r.b.op, Number.isFinite(r.oEng) ? `${eng(r.oEng, r.b.ou)} (raw ${r.raw})` : String(r.raw), r.b.np || "–", r.b.np ? (Number.isFinite(r.nEng) ? `${eng(r.nEng, r.b.nu)} (raw ${r.nRaw})` : String(r.nRaw)) : "–", TK.ui.pill(MATCH[r.st], r.st === "ok" ? "green" : r.st === "near" ? "amber" : "red")]), { max: 16 })));
  }

  /* ---------- deliverables ---------- */
  function mapped(res) { return res.out.filter((r) => r.b.np && r.st !== "none"); }
  function xlsxMapped(res) {
    return xlsxT([
      { name: "Mapped config", headers: ["New cell", "New class", "New parameter", "New value (raw)", "New value", "Old cell", "Old parameter", "Old value (raw)", "Old value", "Behaviour", "Match", "Note"], rows: res.out.map((r) => [r.neu, r.b.nc, r.b.np || "", r.nRaw === "" ? "" : r.nRaw, Number.isFinite(r.nEng) ? eng(r.nEng, r.b.nu) : "", r.old, r.b.op, r.raw, Number.isFinite(r.oEng) ? eng(r.oEng, r.b.ou) : "", r.b.beh, MATCH[r.st], r.note]), flagCol: 10 },
      { name: "Decisions", headers: ["Kind", "Behaviour", "Detail", "Source"], rows: res.decisions.map((d) => [d.kind, d.what, d.detail, d.src || ""]) },
    ], { title: "Mapped configuration" });
  }
  function equivalence(res) {
    return xlsxT([{ name: "Feature equivalence", headers: ["Behaviour", "Old setting", "Old scale", "Old unit", "New setting", "New scale", "New unit", "New range", "Match", "Cells", "Old source", "New source"], rows: res.beh.map((b) => { const rows = res.out.filter((r) => r.b === b); const st = !b.np ? "none" : rows.some((r) => r.st === "range") ? "range" : rows.some((r) => r.st === "near") ? "near" : "ok"; return [b.beh, b.op, Number.isFinite(b.os) ? b.os : "", b.ou, b.np || "no counterpart", Number.isFinite(b.ns) ? b.ns : "", b.nu, b.nl ? b.nl.join(", ") : Number.isFinite(b.nmin) ? `${b.nmin} to ${b.nmax}` : "", MATCH[st], rows.length, b.osrc, b.nsrc]; }), flagCol: 8 }], { title: "Feature equivalence" });
  }
  async function decisionPdf(res) {
    const blocks = [{ tiles: [{ k: "Decisions", v: String(res.decisions.filter((d) => !d.soft).length) }, { k: "Closest matches", v: String(res.decisions.filter((d) => d.soft).length) }, { k: "New cells", v: String(res.pairs.filter((p) => p.c).length) }, { k: "Behaviours", v: String(res.beh.length) }] }];
    blocks.push({ svg: linkSvg(res), caption: "Behaviours from the outgoing to the incoming vendor" });
    res.decisions.forEach((d) => blocks.push({ h: `${d.what}: ${d.kind}`, level: 2 }, { kv: [["Detail", d.detail], ["Source", d.src || "–"], ["Cells", d.cells.length ? `${d.cells.length}: ${TK.uniq(d.cells.map((r) => r.neu || r.old)).slice(0, 20).join(", ")}${d.cells.length > 20 ? "…" : ""}` : "–"], ["Decision", "Owner and date to be set by the swap team; nothing is defaulted"]] }));
    return docT({ title: "Decision list", subtitle: `${res.decisions.filter((d) => !d.soft).length} decisions · ${res.decisions.filter((d) => d.soft).length} closest matches to confirm`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }
  async function parity(res, f) {
    const pa = paritySvg(res); if (!pa) throw new Error("Parity needs KPIs before and after cutover, with the KPIs and their direction named under KPIs for parity.");
    if (f === "png") { const im = await pngT(pa.svg, "png", 2); return im.bytes; }
    const blocks = [{ svg: pa.svg, caption: `${pa.k}: each new cell against its old self` }, { h: "Cells beyond tolerance" }, { table: { headers: ["New cell", "Old cell", "KPI", "Before", "After", "Change", "Closest-match setting"], rows: res.below.map((p) => [p.neu, p.old, p.kpi, fmtNum(p.va), fmtNum(p.vb), `${TK.fmt(p.ch * 100, 1)} %`, p.near ? "yes" : ""]) } }];
    return docT({ title: "Parity report", subtitle: `${TK.uniq(res.below.map((p) => p.neu)).length} cells below their old baseline · tolerance ${TK.fmt(res.tol * 100, 0)} %`, meta: TK.reportMeta(TK.S.ctx), blocks }, "pdf");
  }

  /* "1 cell(s)" and "3 cell(s)" read as "1 cell" and "3 cells" on the page */
  const tidy = (t) => String(t).replace(/(\d[\d,]*) ((?:[^\d\s(;,.:]+ ){0,4}?[A-Za-z-]+)\((s|es)\)/g, (m, n, w, s) => `${n} ${w}${n === "1" ? "" : s}`).replace(/…\./g, "…");
  const runTidy = (c) => run(Object.assign({}, c, { step: (i, s, n) => c.step(i, s, n === undefined ? n : tidy(n)), log: (m, l) => c.log(tidy(m), l) }));
  const renderTidy = (res, el, c) => { render(res, el, c); const w = document.createTreeWalker(el, 4); while (w.nextNode()) if (/\((s|es)\)|…\./.test(w.currentNode.nodeValue)) w.currentNode.nodeValue = tidy(w.currentNode.nodeValue); };

  const tidyIn = (v) => (typeof v === "string" ? tidy(v) : Array.isArray(v) ? v.map(tidyIn) : v && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, tidyIn(x)])) : v);   // the same in charts, documents and workbooks
  const cardT = (t, b, o) => TK.ui.card(tidy(t), b, tidyIn(o)), docT = (d, f) => TK.makeDoc(tidyIn(d), f), pngT = (s, f, k) => TK.svgRaster(tidy(s), f, k), xlsxT = (sh, o) => TK.xlsx.write(tidyIn(sh), o), csvT = (h, r) => TK.csv.stringify(tidyIn(h), tidyIn(r));

  TK.tool({
    code: "CF-06", name: "Vendor Swap Mapper", cat: "Configuration & Parameters", kit: "RAN · RF · Core Toolkit", value: "Carries each cell's settings from the old vendor to the new one by what they do, not by their name, and converts the units and steps. It lists what has no counterpart, and after the cutover it shows which cells perform worse than before.",
    intro: "Load the old vendor's configuration and a behaviour map: a table that says which new setting does the work of each old one, with the scale and range of both. Add the cell mapping, and KPIs from before and after the swap for the comparison.",
    seeHint: "What carries across, what lands on the closest step, what needs a decision, and each new cell against its old self",
    inputs: [
      { id: "old", name: "Outgoing configuration", get: "Old vendor's OSS bulk CM export", fmt: "XML or CSV with all cells of the cluster", accept: ".xml,.csv,.txt,.zip,.xlsx" },
      { id: "cmap", name: "Cell mapping", get: "Swap project team", fmt: "Excel or CSV: old cell, new cell", accept: ".xlsx,.csv,.txt", optional: true },
      { id: "beh", name: "Behaviour map", get: "each vendor's documentation for its release", fmt: "CSV or Excel: behaviour, old and new parameter, the scale and unit of both, the new range, and the pages cited", accept: ".csv,.xlsx,.txt" },
      { id: "kold", name: "Old network KPIs", get: "OSS PM export", fmt: "CSV: date, old cell and one column per KPI, for the four weeks before cutover", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "knew", name: "KPIs after cutover", get: "OSS PM export of the new vendor", fmt: "CSV: date, new cell and the same KPI columns", accept: ".csv,.xlsx,.txt", optional: true },
      { id: "kpis", name: "KPIs for parity", get: "Your acceptance criteria", fmt: "Write name:+ when higher is better and name:- when lower is better. Put a semicolon between two KPIs.", field: { type: "text", value: "drop_rate_pct:-; dl_volume_mb:+", sample: true } },
      { id: "tol", name: "Parity tolerance", get: "Your acceptance criteria", fmt: "A cell beyond this change from its old self is listed", field: { type: "number", value: 10, unit: "%", step: 1, min: 0, sample: true } },
      { id: "tie", name: "Halfway values", get: "Your swap rule", fmt: "Used when an old value falls exactly between two new steps. Any other value goes to the nearest step.", choice: [["up", "Round up to the next step"], ["down", "Round down to the step below"]] },
    ],
    steps: ["Integrity check", "Units decoded", "Mapped by behaviour", "Scales converted", "Pages cited", "Gaps flagged"],
    miss: "A behaviour with no counterpart in the map is given to the swap team as a decision. The tool does not put a default value in its place.",
    sample, run: runTidy, render: renderTidy,
    who: "For swap project teams and the optimisation engineers who take over the new network.",
    limits: ["It relies on your behaviour map. A wrong line in the map gives the same wrong value on every cell, so have both vendors read it first.", "A matched setting does not promise the same result: the two vendors may filter measurements or schedule users in different ways.", "The comparison after cutover uses averages. It does not remove the effect of a change in traffic or season."],
    sources: [["3GPP TS 36.331", "https://www.3gpp.org/dynareport/36331.htm", "the ranges and steps of the old settings in the sample map"], "Every other scale, range and page number comes from the behaviour map you load. The sample map is made up."],
    facts: (r) => { const n = (k) => r.out.filter((x) => x.st === k).length, worse = TK.uniq(r.below.map((p) => p.neu)), dr = r.parity.filter((p) => p.kpi === "drop_rate_pct").sort((a, b) => b.ch - a.ch)[0], none = r.out.filter((x) => !x.b.np); return { behaviours_carried: r.beh.filter((b) => b.np).length, behaviours: r.beh.length, values_exact: n("ok"), values_nearest_step: n("near"), values_outside: n("range"), cells_with_feature_lost: none.filter((x) => isNum(x.raw) && TK.num(x.raw) !== 0).length, decisions: r.decisions.filter((d) => !d.soft).length, old_cells_not_carried: r.lost.map((c) => c.name).sort().join(", "), new_raw_total: TK.sum(r.out.map((x) => TK.num(x.nRaw)).filter(Number.isFinite)), cells_worse: worse.sort().join(", "), worst_drop_cell: dr ? dr.neu : "none", worst_drop_change_pct: dr ? 100 * dr.ch : 0, worse_with_nearest_step: worse.filter((c) => r.below.some((p) => p.neu === c && p.near)).length }; },
    verdict: (r) => {
      const c = r.beh.filter((b) => b.np).length, no = r.beh.filter((b) => !b.np), near = r.out.filter((x) => x.st === "near").length, rng = r.out.filter((x) => x.st === "range").length, worse = TK.uniq(r.below.map((p) => p.neu)), nd = r.decisions.filter((d) => !d.soft).length, w = r.below.slice().sort((a, b) => Math.abs(b.ch) - Math.abs(a.ch))[0];
      const a = `<b>${c} of ${r.beh.length} behaviours</b> carry over to ${r.pairs.filter((p) => p.c).length} new cells${near ? `, with ${TK.fmt(near)} value${near === 1 ? "" : "s"} on the closest step` : ""}${rng ? ` and ${TK.fmt(rng)} outside the new range` : ""}.`;
      const b = nd ? ` The swap team has ${nd === 1 ? "one decision" : `${nd} decisions`} to take${no.length ? `; ${no.map((x) => x.beh.toLowerCase()).slice(0, 2).join(" and ")} ${no.length === 1 ? "has" : "have"} no counterpart` : ""}.` : " Nothing is left to decide.";
      const p = !r.parity.length ? " Add KPIs from after the cutover to compare the cells." : worse.length ? ` After the cutover <b>${worse.length} cell${worse.length === 1 ? " is" : "s are"} worse</b> than before by more than ${TK.fmt(r.tol * 100, 0)} %; the largest change is ${w.neu}, with ${w.kpi} ${w.ch > 0 ? "up" : "down"} ${TK.fmt(Math.abs(w.ch) * 100, 0)} %.` : ` After the cutover every cell stays within ${TK.fmt(r.tol * 100, 0)} % of its old level.`;
      return a + b + p;
    },
    deliver: [
      { name: "Mapped_Config", fmt: ["xlsx", "csv"], desc: "The new vendor's values for each cell, with the old value and how exact the match is.", make: async (res, f) => (f === "csv" ? csvT(["new_cell", "new_class", "new_parameter", "new_value", "old_cell", "old_parameter", "old_value", "match"], mapped(res).map((r) => [r.neu, r.b.nc, r.b.np, r.nRaw, r.old, r.b.op, r.raw, MATCH[r.st]])) : xlsxMapped(res)) },
      { name: "Feature_Equivalence", fmt: ["xlsx"], desc: "One line for each behaviour: old and new setting, scales, range, match and the pages cited.", make: async (res) => equivalence(res) },
      { name: "Decision_List", fmt: ["pdf"], desc: "What the swap team has to decide before the cutover, with the cells it touches.", make: async (res) => decisionPdf(res) },
      { name: "Parity_Report", fmt: ["png", "pdf"], desc: "Each new cell against its old self on your KPIs, as a picture or a report.", make: async (res, f) => parity(res, f) },
    ],
    money: { terms: [{ id: "a", label: "Tuning weeks avoided" }, { id: "b", label: "Weekly team cost" }, { id: "c", label: "Traffic kept" }, { id: "d", label: "Revenue per unit" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per swapped cluster", note: "Team cost and tariffs are yours. The mapping replaces the weeks in which cells are tuned again by hand." },
    tech: [
      "Before a swap cluster goes live, to load settings that behave like the old network.",
      "In the first weeks after cutover, to tell a mapping problem from a hardware problem.",
      "In the vendor meeting, to show each behaviour that has no counterpart, with the pages both sides rely on.",
    ],
  });
})();
