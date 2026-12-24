/* Shared helpers for core tools CO-09 to CO-14: ZIP unpacking, tolerant XML and JSON tables,
   time-zone notes, findings that wrap on phones, select controls, evidence hashes and two small visuals. */
TK.cob = {};
(function () {
  const CB = TK.cob;
  const V = TK.viz;

  /* Work-around for a shell issue: drawChips() skips choice inputs but not field settings, which have no chips
     container. Once the stations are built (boot is synchronous up to the first await), field settings are
     marked so drawChips skips them too; nothing else reads that mark. */
  if (TK.boot && !TK.boot._cob) {
    const b0 = TK.boot;
    TK.boot = function () { const r = b0.apply(this, arguments); ((TK.def && TK.def.inputs) || []).forEach((i) => { if (i.field && !i.choice) i.choice = "field"; }); return r; };
    TK.boot._cob = true;
  }

  /* ZIP uploads are unpacked one level; each entry becomes a TK.File so the same parsing applies */
  CB.expand = async function (ctx, files) {
    const out = [];
    for (const f of files || []) {
      if (f.kind !== "zip") { out.push(f); continue; }
      let es;
      try { es = await f.entries(); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const keep = es.filter((e) => !e.dir && !/(^|\/)(__MACOSX|\.DS_Store)/.test(e.name));
      ctx.log(`${f.name}: ZIP archive, ${keep.length} file(s) unpacked`);
      for (const e of keep) {
        try { out.push(new TK.File(f.name + " > " + e.name.split("/").pop(), await e.bytes(), f.sample)); }
        catch (err) { ctx.log(`${f.name} > ${e.name}: ${err.message}`, "e"); }
      }
    }
    return out;
  };

  /* every table a file holds: CSV/XLSX sheets, XML records, JSON records (nested keys flattened with dots) */
  CB.tables = async function (f) {
    if (f.kind === "xml" || f.kind === "pmxml") { const t = CB.xmlTable(f.text(), f.name); return t ? [t] : []; }
    if (f.kind === "json") return [CB.jsonTable(f.text(), f.name)];
    if (f.kind === "binary" || f.kind === "pdf" || f.kind === "pcap" || f.kind === "pcapng" || f.kind === "docx") throw new Error(`${f.kind.toUpperCase()} file: not a table export`);
    return f.sheets();
  };

  CB.flatObj = function (o, pre, out) {
    out = out || {};
    for (const [k, v] of Object.entries(o || {})) {
      const key = pre ? pre + "." + k : k;
      if (v === null || v === undefined) out[key] = "";
      else if (Array.isArray(v)) {
        if (v.every((x) => x === null || typeof x !== "object")) out[key] = v.join(";");
        else v.forEach((x, i) => (x && typeof x === "object" ? CB.flatObj(x, key + "." + i, out) : (out[key + "." + i] = x)));
      } else if (typeof v === "object") CB.flatObj(v, key, out);
      else out[key] = v;
    }
    return out;
  };
  CB.jsonTable = function (text, name) {
    let j;
    try { j = JSON.parse(text); } catch (e) { throw new Error("JSON did not parse: " + e.message); }
    let arr = Array.isArray(j) ? j : null;
    if (!arr && j && typeof j === "object") arr = j.items || j.data || j.records || j.events || Object.values(j).find(Array.isArray) || [j];
    const recs = arr.filter((x) => x && typeof x === "object").map((x) => CB.flatObj(x));
    const hd = []; const seen = new Set();
    recs.forEach((r) => Object.keys(r).forEach((k) => { if (!seen.has(k)) { seen.add(k); hd.push(k); } }));
    return new TK.Table(name, hd, recs.map((r) => hd.map((h) => (r[h] === undefined ? "" : r[h]))), { format: "JSON" });
  };

  /* XML records: the element repeated most often under one parent is the record; attributes and leaf children become columns */
  CB.xmlDoc = function (text) {
    const doc = new DOMParser().parseFromString(text, "application/xml");
    const pe = doc.getElementsByTagName("parsererror")[0];
    if (pe) { const line = (pe.textContent || "").split("\n").find((l) => l.trim()); throw new Error("XML did not parse: " + (line ? line.trim().slice(0, 160) : "malformed")); }
    return doc;
  };
  CB.xmlTable = function (text, name) {
    const doc = CB.xmlDoc(text);
    const cnt = new Map();
    for (const el of Array.from(doc.getElementsByTagName("*"))) {
      if (!el.parentElement || (!el.children.length && !el.attributes.length)) continue;
      const k = el.parentElement.localName + ">" + el.localName;
      cnt.set(k, (cnt.get(k) || 0) + 1);
    }
    const best = Array.from(cnt.entries()).sort((a, b) => b[1] - a[1])[0];
    if (!best || best[1] < 1) return null;
    const [par, loc] = best[0].split(">");
    const recs = Array.from(doc.getElementsByTagName("*")).filter((e) => e.localName === loc && e.parentElement && e.parentElement.localName === par).map((e) => {
      const o = {};
      for (const a of Array.from(e.attributes)) if (!/^xmlns/.test(a.name)) o[a.localName] = a.value;
      const walk = (el, pre) => {
        for (const ch of Array.from(el.children)) {
          const k = pre ? pre + "." + ch.localName : ch.localName;
          for (const a of Array.from(ch.attributes)) if (!/^xmlns/.test(a.name)) o[k + "@" + a.localName] = a.value;
          if (ch.children.length) walk(ch, k);
          else { const v = ch.textContent.trim(); o[k] = o[k] !== undefined && o[k] !== "" ? o[k] + ";" + v : v; }
        }
      };
      walk(e, "");
      return o;
    });
    const hd = []; const seen = new Set();
    recs.forEach((r) => Object.keys(r).forEach((k) => { if (!seen.has(k)) { seen.add(k); hd.push(k); } }));
    return new TK.Table(name, hd, recs.map((r) => hd.map((h) => (r[h] === undefined ? "" : r[h]))), { format: "XML records <" + loc + ">" });
  };

  /* best table: the one where most of the wanted columns are found */
  CB.bestTable = (tables, pats) => {
    let best = null, score = -1;
    for (const tb of tables) { const s = pats.filter((p) => tb.idx(p) >= 0).length * 1e6 + tb.rows.length; if (s > score) { score = s; best = tb; } }
    return best;
  };

  /* time-zone bookkeeping per file: what was read with a zone and what took the page setting */
  CB.tzSnap = () => ({ w: TK.time.stats.withZone, n: TK.time.stats.noZone, o: Object.assign({}, TK.time.stats.offsets) });
  CB.tzNote = (s0) => {
    const st = TK.time.stats; const w = st.withZone - s0.w, n = st.noZone - s0.n;
    const offs = Object.keys(st.offsets).filter((k) => (st.offsets[k] || 0) > (s0.o[k] || 0)).map((k) => TK.fmtOffset(Number(k)));
    const parts = [];
    if (w) parts.push(`${TK.fmt(w)} timestamp(s) carry a zone${offs.length ? " (" + offs.join(", ") + ")" : ""}`);
    if (n) parts.push(`${TK.fmt(n)} without a zone, read as ${TK.fmtOffset(TK.time.defaultOffset)} (page setting)`);
    return parts.length ? parts.join("; ") + "; shown in UTC" : "no timestamps";
  };

  CB.findings = (items) => { const el = TK.ui.findings(items); el.querySelectorAll("li").forEach((li) => (li.style.overflowWrap = "anywhere")); return el; };
  CB.select = (id, label, options, value, onchange) => TK.h("div.actions", { style: { marginTop: "0", marginBottom: "12px" } }, TK.h("label.setting", { for: id }, label),
    TK.h("select", { id, style: { border: "1px solid var(--line)", borderRadius: "8px", padding: "6px 8px", background: "var(--surface)", maxWidth: "100%" }, onchange: (e) => onchange(e.target.value) },
      options.map(([v, t]) => TK.h("option", { value: v, selected: String(v) === String(value) }, t))));
  CB.norm = (s) => String(s === null || s === undefined ? "" : s).trim().toLowerCase().replace(/[\s_\-]+/g, " ");
  CB.list = (s) => String(s === null || s === undefined ? "" : s).split(/[;|,·\s]+/).map((x) => x.trim()).filter(Boolean);
  CB.sampleOf = (arr, n, seed) => { const r = TK.rng(seed || 7); const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a.slice(0, n); };
  CB.monthKey = (t) => TK.fmtTime(t, { dateOnly: true }).slice(0, 7);
  CB.months = (a, b) => { const out = []; const d = new Date(a); let y = d.getUTCFullYear(), m = d.getUTCMonth(); const e = new Date(b); while (y < e.getUTCFullYear() || (y === e.getUTCFullYear() && m <= e.getUTCMonth())) { out.push(`${y}-${String(m + 1).padStart(2, "0")}`); m++; if (m > 11) { m = 0; y++; } } return out; };

  CB.sha256 = async (u8) => {
    try { if (typeof crypto === "undefined" || !crypto.subtle) return ""; const h = await crypto.subtle.digest("SHA-256", u8); return Array.from(new Uint8Array(h)).map((b) => b.toString(16).padStart(2, "0")).join(""); }
    catch (e) { return ""; }
  };

  /* checklist visual: items [{t, s2, s:'pass'|'fail'|'warn'|'na', tag}] with an optional verdict band */
  CB.checklist = (items, o) => {
    o = o || {}; const w = o.w || 760, rh = 60, T = 4; const h = T + items.length * rh + (o.verdict ? 56 : 4);
    const C = { pass: ["PASS", "var(--green)"], fail: ["GAP", "var(--red)"], warn: ["PARTIAL", "var(--amber)"], na: ["NO DATA", "var(--muted)"] };
    let s = "";
    items.forEach((it, i) => {
      const y = T + i * rh; const [lab, col] = C[it.s] || C.na;
      s += `<rect x="0" y="${y + 3}" width="${w}" height="${rh - 6}" rx="10" fill="${it.s === "fail" ? "var(--focus)" : "var(--soft)"}"/>`;
      s += `<rect x="12" y="${y + 18}" width="76" height="24" rx="12" fill="${col}"/><text x="50" y="${y + 34}" text-anchor="middle" class="vb">${lab}</text>`;
      s += `<text x="104" y="${y + 26}" class="vl">${V.e(V.clip(it.t, it.tag ? 58 : 76))}</text>`;
      if (it.s2) s += `<text x="104" y="${y + 45}" class="vs">${V.e(V.clip(it.s2, 96))}</text>`;
      if (it.tag) s += `<text x="${w - 14}" y="${y + 26}" text-anchor="end" class="vtag" fill="${col}">${V.e(V.clip(it.tag, 24))}</text>`;
    });
    if (o.verdict) { const y = T + items.length * rh + 6; s += `<rect x="0" y="${y}" width="${w}" height="44" rx="10" fill="var(--ink)"/><text x="${w / 2}" y="${y + 28}" text-anchor="middle" class="vl" style="fill:var(--surface);font-size:15px">${V.e(V.clip(o.verdict, 90))}</text>`; }
    return V.svg(w, h, s);
  };

  /* side-by-side difference table: rows [{o, p, l, r, ch, tag}] */
  CB.diff = (rows, o) => {
    o = o || {}; const w = o.w || 760, rh = 40, T = 44; const h = T + rows.length * rh + (o.summary ? 50 : 6);
    const X = [0, 150, 372, 566], W = [146, 218, 190, 194];
    let s = "";
    [o.ho || "Area", o.hp || "Item", o.lt || "Node", o.rt || "Mate"].forEach((t, i) => { s += `<rect x="${X[i]}" y="4" width="${W[i]}" height="30" rx="8" fill="var(--navy)"/><text x="${X[i] + 10}" y="24" class="vb" style="fill:var(--surface)">${V.e(V.clip(t, Math.floor(W[i] / 7.4)))}</text>`; });
    rows.forEach((r, i) => {
      const y = T + i * rh;
      s += `<rect x="0" y="${y + 2}" width="${w}" height="${rh - 4}" rx="8" fill="${r.ch ? "var(--focus)" : i % 2 ? "var(--surface)" : "var(--soft)"}" ${r.ch ? 'stroke="var(--red)" stroke-width="1.2"' : ""}/>`;
      s += `<text x="${X[0] + 10}" y="${y + 25}" class="vs">${V.e(V.clip(r.o, 20))}</text>`;
      s += `<text x="${X[1] + 10}" y="${y + 25}" class="vl">${V.e(V.clip(r.p, 29))}</text>`;
      s += `<text x="${X[2] + 10}" y="${y + 25}" class="vl" ${r.ch ? 'style="fill:var(--red)"' : ""}>${V.e(V.clip(r.l, 25))}</text>`;
      s += `<text x="${X[3] + 10}" y="${y + 25}" class="vl" ${r.ch ? 'style="fill:var(--red)"' : ""}>${V.e(V.clip(r.r, 25))}</text>`;
      if (r.tag) s += `<text x="${w - 8}" y="${y + 25}" text-anchor="end" class="vtag" fill="var(--red)">${V.e(r.tag)}</text>`;
    });
    if (o.summary) { const y = T + rows.length * rh + 6; s += `<rect x="0" y="${y}" width="${w}" height="40" rx="10" fill="var(--ink)"/><text x="${w / 2}" y="${y + 26}" text-anchor="middle" class="vl" style="fill:var(--surface);font-size:15px">${V.e(V.clip(o.summary, 90))}</text>`; }
    return V.svg(w, h, s);
  };
})();

/* @engines: co_b */
/* CO-09 Subscriber Profile Audit */
(function () {
  const CB = TK.cob;
  const FIELDS = ["APN", "QoS", "Barring", "Roaming"];
  const DAY = 86400000;

  /* ---------- sample: a 1 % scale model of the overnight run (42,000 profiles), tokenised at source ---------- */
  function sample() {
    const R = TK.rng(909), N = 42000;
    const T0 = Date.UTC(2024, 0, 2), TEND = Date.UTC(2026, 9, 9, 22);
    const iso = (t) => new Date(t).toISOString().replace(/\.\d{3}Z$/, "Z");
    const seen = new Set();
    const tok = () => { let s; do { s = "tk"; for (let i = 0; i < 10; i++) s += "0123456789abcdef"[Math.floor(R() * 16)]; } while (seen.has(s)); seen.add(s); return s; };
    const PL = { Postpaid: { qos: "post_50m", dl: 51200, ul: 25600, extra: ["mms"] }, Prepaid: { qos: "pre_10m", dl: 10240, ul: 5120, extra: ["mms"] }, Business: { qos: "biz_100m", dl: 102400, ul: 51200, extra: ["mms", "corp"] }, Staff: { qos: "staff_100m", dl: 102400, ul: 51200, extra: ["mms", "corp"] } };
    const rows = [];
    for (let i = 0; i < N; i++) {
      const u = R(); const plan = u < 0.4 ? "Postpaid" : u < 0.85 ? "Prepaid" : u < 0.95 ? "Business" : "Staff";
      const p = PL[plan]; const prov = T0 + Math.floor(R() * (TEND - T0));
      const apns = ["internet", "ims"].concat(p.extra.filter(() => R() < 0.3));
      const susp = plan !== "Staff" && R() < 0.02;
      rows.push({ tok: tok(), plan, apns, qos: p.qos, dl: p.dl, ul: p.ul, bar: susp ? "outgoing" : "none", roam: "allowed", prov, status: susp ? "suspended" : "active", changed: susp ? TEND - (1 + Math.floor(R() * 40)) * DAY : prov, remark: "" });
    }
    const pick = (c, n, s) => CB.sampleOf(c, n, s);
    // 1. postpaid profiles provisioned through one flow from 14 Aug 2026 lack the IMS APN
    pick(rows.filter((r) => r.plan === "Postpaid" && r.status === "active" && r.prov >= Date.UTC(2026, 7, 14, 9, 30)), 234, 11).forEach((r) => { r.apns = r.apns.filter((a) => a !== "ims"); r.planted = 1; });
    // 2. prepaid profiles moved from the retired Prepaid Classic plan kept its QoS
    pick(rows.filter((r) => r.plan === "Prepaid" && r.status === "active" && r.prov < Date.UTC(2025, 5, 30)), 151, 12).forEach((r) => { r.qos = "pre_classic_2m"; r.dl = 2048; r.ul = 1024; r.planted = 1; });
    // 3. business lines still barred after billing reactivated them (payment cleared)
    pick(rows.filter((r) => r.plan === "Business" && r.status === "active" && !r.planted), 26, 13).forEach((r) => { r.bar = "outgoing"; r.changed = Date.UTC(2026, 8, 18) + Math.floor(R() * 20) * DAY + Math.floor(R() * DAY); r.planted = 1; });
    // free-text field with a raw number in three rows (masked on arrival)
    [rows[812], rows[20441], rows[39007]].forEach((r, k) => (r.remark = `porting ref +1555010${String(4410 + k * 37).padStart(4, "0")}`));
    const line = (r) => [r.tok, r.apns.join(";"), r.qos, r.dl, r.ul, r.bar, r.roam, iso(r.prov), r.remark].join(",");
    const P = ["subscriber_token,apn_list,qos_profile,ambr_dl_kbps,ambr_ul_kbps,barring,roaming,provisioned_utc,remarks"];
    rows.forEach((r) => P.push(line(r)));
    [rows[5], rows[17000], rows[33000]].forEach((r) => P.push(line(r))); // exact duplicates from a merged export
    const B = ["token,plan,account_status,status_changed_utc"];
    let gone = 0, lastBlk = -1; rows.forEach((r, i) => { const blk = Math.floor(i / 4600); if (gone < 9 && blk !== lastBlk && i % 4600 >= 77 && !r.planted && r.plan !== "Staff") { gone++; lastBlk = blk; return; } B.push([r.tok, r.plan, r.status, iso(r.changed)].join(",")); });
    for (let k = 0; k < 12; k++) B.push([tok(), k % 2 ? "Prepaid" : "Postpaid", "active", iso(TEND - k * DAY)].join(","));
    const rules = ["plan,status,apns_required,apns_allowed,qos_profile,ambr_dl_max_kbps,barring_active,barring_suspended,roaming",
      "Postpaid,active,internet;ims,internet;ims;mms,post_50m,51200,none,outgoing,allowed",
      "Prepaid,active,internet;ims,internet;ims;mms,pre_10m,10240,none,outgoing,allowed",
      "Business,active,internet;ims,internet;ims;mms;corp,biz_100m,102400,none,outgoing,allowed",
      "Prepaid Classic,retired 2025-06-30,internet,internet;mms,pre_classic_2m,2048,none,outgoing,home only"].join("\n");
    return { profiles: [{ name: "hss_profile_export_tokenised_2026-10-10.csv", data: P.join("\n") }], rules: [{ name: "provisioning_rules_per_plan.csv", data: rules }], mapping: [{ name: "billing_token_plan_2026-10-10.csv", data: B.join("\n") }] };
  }

  /* ---------- column patterns (several layouts) ---------- */
  const PCOL = {
    tok: [/^(subscriber[ _]?token|token|sub[ _]?token|tokeni[sz]ed[ _]?(id|imsi|identity|subscriber)|pseudonym|hashed[ _]?id|subscriber[ _]?id)$/i, /token|pseudonym/i, /^(imsi|supi|msisdn|gpsi|subscriber|uid|user[ _]?id|id)$/i],
    qos: [/^(qos[ _]?profile|qos[ _]?template|qos[ _]?class|qos[ _]?name|qos|default[ _]?qos|qos[ _]?id)$/i, /qos/i],
    dl: [/ambr.*(dl|down)|(dl|down).*ambr|max.*(dl|down).*(rate|bit)/i],
    ul: [/ambr.*(ul|up)|(ul|up).*ambr|max.*(ul|up).*(rate|bit)/i],
    roam: [/^(roaming|roaming[ _]?(right|allowed|status|restriction|profile))$/i, /roam/i],
    bar: [/^(barring|barring[ _]?status|odb|odb[ _]?barring|call[ _]?barring|barring[ _]?profile)$/i, /barr|odb/i],
    plan: [/^(plan|tariff|tariff[ _]?plan|price[ _]?plan|rate[ _]?plan|product|offer|package)$/i],
    prov: [/^(provisioned([ _]?(utc|time|date|at|on))?|created([ _]?(utc|time|date|at|on))?|creation[ _]?(time|date)|activation[ _]?(time|date)|last[ _]?modified|modified|updated)$/i, /provision|creat|activat|modif|updated/i],
  };
  const MCOL = { tok: PCOL.tok, plan: [/^(plan|tariff|tariff[ _]?plan|price[ _]?plan|rate[ _]?plan|product|offer|package)$/i, /plan|tariff|product|offer/i], status: [/^(account[ _]?status|status|state|account[ _]?state|lifecycle)$/i, /status|state/i], changed: [/changed|since|status[ _]?(date|time)/i, /updated|date|time/i] };
  const RCOL = {
    plan: [/^(plan|tariff|tariff[ _]?plan|price[ _]?plan|rate[ _]?plan|product|offer|package)$/i, /plan|tariff|product/i],
    status: [/^(status|state|lifecycle|plan[ _]?status)$/i, /status|retired/i],
    req: [/(required|mandatory|must|expected).*(apn|dnn)|(apn|dnn).*(required|mandatory|must|expected)/i, /^(apns?|dnns?|apn[ _]?list|dnn[ _]?list)$/i],
    allow: [/(allowed|permitted|optional|may).*(apn|dnn)|(apn|dnn).*(allowed|permitted|optional|may)/i],
    qos: [/qos/i], dl: [/ambr.*(dl|down)|(dl|down).*(ambr|cap|max)|max.*(dl|down)|^cap/i],
    barS: [/(barr|odb).*(suspend|unpaid|debt|overdue|block|dunning)|(suspend|unpaid|debt|overdue|dunning).*(barr|odb)/i],
    bar: [/barr|odb/i], roam: [/roam/i],
    item: [/^(field|check|item|attribute|parameter|rule)$/i], val: [/^(expected|value|setting|allowed|target)$/i],
  };
  const apnCols = (tb) => tb.headers.map((h, i) => i).filter((i) => /apn|dnn|pdn[ _]?context|data[ _]?network/i.test(tb.headers[i]) && !/ambr|qos|qci|5qi|arp|kbps|mbps|rate|bit|count|number|allowed|required/i.test(tb.headers[i]));
  const normApn = (a) => String(a).trim().toLowerCase().replace(/\.mnc\d{2,3}\.mcc\d{3}(\.gprs|\.3gppnetwork\.org)?$/, "");
  const normBar = (v) => { const s = CB.norm(v); return !s || /^(none|no|0|false|off|not barred|unbarred|n|-)$/.test(s) ? "none" : s; };
  const normRoam = (v) => { const s = CB.norm(v); if (/^(allowed|yes|y|true|1|on|full|all|international|enabled)$/.test(s)) return "allowed"; if (/^(not allowed|no|n|false|0|off|home|home only|national|barred|disabled|none)$/.test(s)) return "home only"; return s; };
  const rawId = (v) => /^\+?\d{10,15}$/.test(String(v).replace(/[\s-]/g, ""));
  const sepOf = (s) => (/;/.test(s) ? ";" : /\|/.test(s) ? "|" : /,/.test(s) ? "," : ";");
  const YMD = (t) => TK.fmtTime(t, { dateOnly: true });
  const minOf = (a) => a.reduce((m, x) => (x < m ? x : m), Infinity), maxOf = (a) => a.reduce((m, x) => (x > m ? x : m), -Infinity);

  async function run(ctx) {
    const F = ctx.files; const minpat = Math.max(1, Math.round(ctx.opts.minpat || 1)), vs = Math.max(1, Math.round(ctx.opts.vsample || 20));
    ctx.step(0, "run", "Reading files");
    const pf = await CB.expand(ctx, F.profiles), rf = await CB.expand(ctx, F.rules), mf = await CB.expand(ctx, F.mapping);
    if (!pf.length) ctx.fail("A subscriber profile export is needed: nothing can be audited without it.", [{ what: "Subscriber profile export", how: "From the HSS, UDM or provisioning system: one row or XML record per subscriber with the tokenised identity, APNs or DNNs, QoS profile, barring and roaming fields. CSV, XLSX, XML or JSON, identities tokenised before export." }]);
    if (!rf.length) ctx.fail("Provisioning rules per tariff plan are needed: without a rule nothing is checked, and nothing is passed by default.", [{ what: "Provisioning rules", how: "From product and provisioning teams: one row per plan with required and allowed APNs or DNNs, QoS profile or AMBR cap, expected barring (active and suspended) and roaming right. CSV or XLSX." }]);

    /* ---- profiles ---- */
    const prof = new Map(); let rows = 0, dup = 0, conflict = 0, empty = 0, rawMasked = 0, textMasked = 0, noDate = 0;
    const cols = { apn: null, qos: null, dl: null, bar: null, roam: null, plan: null, prov: null };
    const s0 = CB.tzSnap();
    for (const f of pf) {
      let tbs; try { tbs = await CB.tables(f); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const tb = CB.bestTable(tbs, [PCOL.tok, PCOL.qos, PCOL.bar, PCOL.roam]);
      if (!tb || !tb.rows.length) { ctx.log(`${f.name}: no rows found`, "w"); continue; }
      const c = { tok: tb.idx(PCOL.tok), qos: tb.idx(PCOL.qos), dl: tb.idx(PCOL.dl), ul: tb.idx(PCOL.ul), roam: tb.idx(PCOL.roam), plan: tb.idx(PCOL.plan), prov: tb.idx(PCOL.prov) };
      c.bar = tb.idx(PCOL.bar, { not: [c.roam] }); const ac = apnCols(tb);
      if (c.tok < 0) { ctx.log(`${f.name}: no subscriber token column (columns: ${tb.headers.slice(0, 12).join(", ")}); file not used`, "e"); continue; }
      const used = new Set([c.tok, c.qos, c.dl, c.ul, c.roam, c.plan, c.prov, c.bar].concat(ac).filter((i) => i >= 0));
      const free = tb.headers.map((h, i) => i).filter((i) => !used.has(i));
      const idType = /imsi|supi/i.test(tb.headers[c.tok]) ? "imsi" : /msisdn|gpsi/i.test(tb.headers[c.tok]) ? "msisdn" : null;
      cols.apn = cols.apn || (ac.length ? ac.map((i) => tb.headers[i]).join(" + ") : null);
      ["qos", "dl", "bar", "roam", "plan", "prov"].forEach((k) => { if (c[k] >= 0 && !cols[k]) cols[k] = tb.headers[c[k]]; });
      let n = 0;
      tb.rows.forEach((r, ri) => {
        rows++;
        let tk = String(r[c.tok] === undefined ? "" : r[c.tok]).trim(); if (!tk) { empty++; return; }
        if (rawId(tk)) { tk = TK.mask.value(tk, idType || (tk.replace(/\D/g, "").length >= 15 ? "imsi" : "msisdn")); rawMasked++; }
        for (const i of free) { const v = r[i]; if (v && /\d{6,}/.test(String(v))) { const m = TK.mask.text(String(v)); if (m !== String(v)) { r[i] = m; textMasked++; } } }
        const apnRaw = ac.map((i) => String(r[i] || "").trim()).filter(Boolean).join(";");
        const p = { tok: tk, apnRaw, apns: TK.uniq(ac.flatMap((i) => CB.list(r[i]).map(normApn))), qosRaw: c.qos >= 0 ? String(r[c.qos]).trim() : null, dl: c.dl >= 0 ? TK.num(r[c.dl]) : NaN, barRaw: c.bar >= 0 ? String(r[c.bar]).trim() : null, roamRaw: c.roam >= 0 ? String(r[c.roam]).trim() : null, plan: c.plan >= 0 ? String(r[c.plan]).trim() : "", prov: c.prov >= 0 ? TK.parseTime(r[c.prov]) : NaN, src: f.name, row: ri + 2 };
        if (c.prov >= 0 && !Number.isFinite(p.prov)) noDate++;
        const sig = [p.apnRaw, p.qosRaw, p.dl, p.barRaw, p.roamRaw, p.plan].join("|");
        const old = prof.get(tk);
        if (old) { if (old.sig === sig) { dup++; return; } old.conflict = true; conflict++; return; }
        p.sig = sig; prof.set(tk, p); n++;
      });
      ctx.log(`${f.name}: ${tb.meta && tb.meta.format ? tb.meta.format : tb.meta && tb.meta.delim ? "CSV (delimiter " + JSON.stringify(tb.meta.delim) + ")" : "spreadsheet"}, ${TK.fmt(tb.rows.length)} rows, ${TK.fmt(n)} profiles kept; token column "${tb.headers[c.tok]}"`);
    }
    if (!prof.size) ctx.fail("No subscriber profiles could be read: the export needs a token (or masked identity) column.", [{ what: "Subscriber profile export with a token column", how: "One row per subscriber; the identity column named token, subscriber_token, IMSI or MSISDN (identities are masked on arrival). Export from the HSS, UDM or provisioning system as CSV, XLSX, XML or JSON." }]);
    if (!cols.apn && !cols.qos && !cols.bar && !cols.roam) ctx.fail("The export has no APN or DNN, QoS, barring or roaming field to check.", [{ what: "Profile fields", how: "Include the APN or DNN list, QoS profile or AMBR, barring and roaming right in the HSS or UDM export (column names are read as they are)." }]);
    ctx.step(0, dup || conflict ? "warn" : "ok", `${TK.fmt(rows)} rows in ${pf.length} file(s) · ${TK.fmt(prof.size)} profiles${dup ? ` · ${dup} exact duplicate(s) removed` : ""}${conflict ? ` · ${conflict} conflicting` : ""}`);
    if (dup) ctx.log(`${dup} exact duplicate row(s) (same token, same content) removed: a merged export repeats lines`, "w");
    if (conflict) ctx.log(`${conflict} token(s) appear twice with different content: those profiles are left unchecked and listed`, "w");
    if (empty) ctx.log(`${empty} row(s) without a token ignored`, "w");

    /* ---- token to plan mapping ---- */
    const map = new Map(); let mapRows = 0;
    for (const f of mf) {
      let tbs; try { tbs = await CB.tables(f); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      const tb = CB.bestTable(tbs, [MCOL.tok, MCOL.plan]);
      const c = { tok: tb ? tb.idx(MCOL.tok) : -1, plan: tb ? tb.idx(MCOL.plan) : -1 };
      if (c.tok < 0 || c.plan < 0) { ctx.log(`${f.name}: needs a token and a plan column (columns: ${tb ? tb.headers.slice(0, 10).join(", ") : "none"}); file not used`, "e"); continue; }
      c.status = tb.idx(MCOL.status, { not: [c.plan, c.tok] }); c.changed = tb.idx(MCOL.changed, { not: [c.plan, c.tok, c.status] });
      for (const r of tb.rows) {
        let tk = String(r[c.tok] || "").trim(); if (!tk) continue; mapRows++;
        if (rawId(tk)) tk = TK.mask.value(tk, tk.replace(/\D/g, "").length >= 15 ? "imsi" : "msisdn");
        map.set(tk, { plan: String(r[c.plan]).trim(), status: c.status >= 0 ? String(r[c.status]).trim() : "", changed: c.changed >= 0 ? TK.parseTime(r[c.changed]) : NaN });
      }
      ctx.log(`${f.name}: ${TK.fmt(tb.rows.length)} token-to-plan rows${c.status >= 0 ? `, account status from "${tb.headers[c.status]}"` : ", no account status column"}`);
    }
    if (!map.size && !cols.plan) ctx.fail("Each token needs its tariff plan: no plan column in the export and no token-to-plan mapping uploaded.", [{ what: "Token to plan mapping", how: "From the billing system: CSV with token and plan (and account status if barring follows payment), for the same day as the profile export, tokenised the same way." }]);
    let matched = 0, noPlan = 0, planDiff = 0; for (const p of prof.values()) { const m = map.get(p.tok); if (m) { matched++; if (p.plan && CB.norm(p.plan) !== CB.norm(m.plan)) planDiff++; } else if (!p.plan) noPlan++; }
    const orphan = Array.from(map.keys()).filter((k) => !prof.has(k)).length;
    ctx.step(1, rawMasked || noPlan ? "warn" : "ok", `${TK.fmt(prof.size)} tokens · ${TK.fmt(matched)} matched to a plan${noPlan ? ` · ${noPlan} without plan` : ""}${rawMasked ? ` · ${TK.fmt(rawMasked)} raw identities masked` : " · all tokenised"}`);
    if (rawMasked) ctx.log(`${TK.fmt(rawMasked)} identity value(s) arrived untokenised and were masked on arrival; tokenise at source next time`, "w");
    if (textMasked) ctx.log(`${textMasked} free-text cell(s) held a phone number or identity: masked on arrival`, "w");
    if (noPlan) ctx.log(`${noPlan} profile token(s) have no plan in billing: listed as unchecked`, "w");
    if (orphan) ctx.log(`${orphan} billing token(s) have no profile in the export: listed in the summary`, "w");
    if (planDiff) ctx.log(`${planDiff} token(s) carry a different plan in the export and in billing: billing plan used`, "w");

    /* ---- rules ---- */
    const rules = new Map(); const ruleList = []; const notUnderstood = [];
    for (const f of rf) {
      let tbs; try { tbs = await CB.tables(f); } catch (e) { ctx.log(`${f.name}: ${e.message}`, "e"); continue; }
      for (const tb of tbs) {
        const c = {}; Object.keys(RCOL).forEach((k) => (c[k] = tb.idx(RCOL[k])));
        if (c.plan < 0) continue;
        c.bar = tb.idx(RCOL.bar, { not: [c.barS] }); c.allow = tb.idx(RCOL.allow, { not: [c.req] }); c.dl = tb.idx(RCOL.dl, { not: [c.req, c.allow, c.qos] });
        const long = c.item >= 0 && c.val >= 0;
        const get = (plan) => { const k = CB.norm(plan); if (!rules.has(k)) { const o = { plan: String(plan).trim(), key: k, status: "", req: [], allow: null, qos: "", dl: NaN, bar: "", barS: "", roam: "", src: f.name, row: 0 }; rules.set(k, o); ruleList.push(o); } return rules.get(k); };
        tb.rows.forEach((r, ri) => {
          const plan = String(r[c.plan] || "").trim(); if (!plan) return; const o = get(plan); o.row = o.row || ri + 2;
          if (c.status >= 0 && r[c.status]) o.status = String(r[c.status]).trim();
          if (long) {
            const it = CB.norm(r[c.item]), v = String(r[c.val] || "").trim();
            if (/apn|dnn/.test(it) && /allow|option|permit|may/.test(it)) o.allow = CB.list(v).map(normApn);
            else if (/apn|dnn/.test(it)) o.req = CB.list(v).map(normApn);
            else if (/qos/.test(it)) o.qos = v; else if (/ambr|cap|rate/.test(it)) o.dl = TK.num(v);
            else if (/barr|odb/.test(it) && /susp|unpaid|debt|overdue|dunning/.test(it)) o.barS = v; else if (/barr|odb/.test(it)) o.bar = v;
            else if (/roam/.test(it)) o.roam = v; else notUnderstood.push(`${f.name} row ${ri + 2}: "${r[c.item]}"`);
            return;
          }
          if (c.req >= 0) o.req = CB.list(r[c.req]).map(normApn);
          if (c.allow >= 0 && String(r[c.allow]).trim()) o.allow = CB.list(r[c.allow]).map(normApn);
          if (c.qos >= 0) o.qos = String(r[c.qos]).trim(); if (c.dl >= 0) o.dl = TK.num(r[c.dl]);
          if (c.bar >= 0) o.bar = String(r[c.bar]).trim(); if (c.barS >= 0) o.barS = String(r[c.barS]).trim(); if (c.roam >= 0) o.roam = String(r[c.roam]).trim();
        });
        ctx.log(`${f.name}: ${long ? "long" : "wide"} rule table, ${tb.rows.length} row(s)`);
      }
    }
    ruleList.forEach((o) => { o.retired = /retir|withdrawn|closed|legacy|inactive|end of sale|discontinued/i.test(o.status); const d = /(\d{4}-\d{2}-\d{2})/.exec(o.status); o.retiredOn = d ? TK.parseTime(d[1] + "T00:00:00Z") : NaN; });
    notUnderstood.forEach((x) => ctx.log(`Rule item not understood, not applied: ${x}`, "w"));
    if (!ruleList.length) ctx.fail("No plan rule could be read from the rules file.", [{ what: "Provisioning rules with a plan column", how: "One row per plan (plan, required APNs or DNNs, allowed APNs, QoS profile or AMBR cap, barring, roaming), or a long table plan · item · expected." }]);
    ctx.log(`Rules: ${ruleList.map((o) => o.plan + (o.retired ? " (retired)" : "")).join(", ")}`);
    ctx.log(`Profiles: ${CB.tzNote(s0)}${noDate ? `; ${noDate} provisioning date(s) unreadable` : ""}`);
    ctx.step(2, "ok", `Read: ${["APN " + (cols.apn ? "✓" : "–"), "QoS " + (cols.qos || cols.dl ? "✓" : "–"), "barring " + (cols.bar ? "✓" : "–"), "roaming " + (cols.roam ? "✓" : "–")].join(" · ")}`);

    /* ---- checks ---- */
    const pats = new Map(); const plans = new Map(); const unchecked = new Map(); const fieldGap = new Set(); const profs = [];
    const P = (plan) => { if (!plans.has(plan)) plans.set(plan, { plan, profiles: 0, checked: 0, mism: { APN: 0, QoS: 0, Barring: 0, Roaming: 0 }, mp: 0, rule: null, provTimes: [] }); return plans.get(plan); };
    const unc = (why, plan, tok) => { const k = why + "|" + plan; if (!unchecked.has(k)) unchecked.set(k, { why, plan, n: 0, toks: [] }); const u = unchecked.get(k); u.n++; if (u.toks.length < 5000) u.toks.push(tok); };
    const qosOwner = (q) => ruleList.find((o) => o.qos && CB.norm(o.qos) === q);
    let checked = 0, mism = 0, mp = 0;
    for (const p of prof.values()) {
      const m = map.get(p.tok); const planName = m ? m.plan : p.plan; p.planName = planName || "no plan";
      const ps = P(planName || "no plan"); ps.profiles++;
      if (!planName) { unc("No plan in billing for this token", "no plan", p.tok); p.check = "unchecked"; profs.push(p); continue; }
      if (p.conflict) { unc("Token appears twice with different content", planName, p.tok); p.check = "unchecked"; profs.push(p); continue; }
      const rule = rules.get(CB.norm(planName)); ps.rule = rule || null;
      if (!rule) { unc("Plan has no rule", planName, p.tok); p.check = "unchecked"; profs.push(p); continue; }
      checked++; ps.checked++; if (Number.isFinite(p.prov)) ps.provTimes.push(p.prov);
      const status = m ? CB.norm(m.status) : ""; const susp = /susp|barred|debt|unpaid|block|dunning|overdue|inactive/.test(status);
      const hits = [];
      const hit = (field, col, expected, found, impact, current, target, date) => hits.push({ field, col, expected, found, impact, current, target, date });
      if (cols.apn && rule.req.length) {
        const sep = sepOf(p.apnRaw);
        for (const a of rule.req) if (!p.apns.includes(a)) hit("APN", cols.apn, `${a} required`, `${a} missing`, /^ims$/.test(a) ? "IMS APN missing, no VoLTE" : `APN ${a} missing, no ${a} service`, p.apnRaw || "(empty)", (p.apnRaw ? p.apnRaw + sep : "") + a, p.prov);
        if (rule.allow) { const ok = new Set(rule.allow.concat(rule.req)); for (const a of p.apns) if (!ok.has(a)) hit("APN", cols.apn, "not in the plan", `${a} present`, `APN ${a} not in the plan`, p.apnRaw, p.apnRaw.split(/[;|,]/).filter((x) => normApn(x) !== a).join(sep), p.prov); }
      } else if (!cols.apn && rule.req.length) fieldGap.add("APN");
      if (rule.qos && cols.qos && p.qosRaw !== null) {
        const q = CB.norm(p.qosRaw);
        if (q !== CB.norm(rule.qos)) { const ow = qosOwner(q); hit("QoS", cols.qos, rule.qos, p.qosRaw || "(empty)", ow ? (ow.retired ? `QoS from retired plan ${ow.plan}` : `QoS of plan ${ow.plan}`) : "QoS profile not in any plan rule", p.qosRaw, rule.qos, p.prov); }
        else if (Number.isFinite(rule.dl) && Number.isFinite(p.dl) && p.dl !== rule.dl) hit("QoS", cols.dl, `AMBR ${TK.fmt(rule.dl)}`, `AMBR ${TK.fmt(p.dl)}`, p.dl > rule.dl ? "AMBR above the plan cap" : "AMBR below the plan", String(p.dl), String(rule.dl), p.prov);
      } else if (Number.isFinite(rule.dl) && cols.dl && Number.isFinite(p.dl)) {
        if (p.dl !== rule.dl) hit("QoS", cols.dl, `AMBR ${TK.fmt(rule.dl)}`, `AMBR ${TK.fmt(p.dl)}`, p.dl > rule.dl ? "AMBR above the plan cap" : "AMBR below the plan", String(p.dl), String(rule.dl), p.prov);
      } else if ((rule.qos && !cols.qos) || (Number.isFinite(rule.dl) && !cols.dl && !cols.qos)) fieldGap.add("QoS");
      const expBar = susp && rule.barS ? rule.barS : rule.bar;
      if (expBar && cols.bar && p.barRaw !== null) {
        if (normBar(p.barRaw) !== normBar(expBar)) {
          const imp = normBar(expBar) === "none" ? (m && m.status && !susp ? "Barring left after payment" : "Barring not in the plan rule") : normBar(p.barRaw) === "none" ? "Suspended line not barred" : "Barring differs from the plan rule";
          hit("Barring", cols.bar, `${expBar}${m && m.status ? ` (account ${m.status})` : ""}`, p.barRaw || "(empty)", imp, p.barRaw || "(empty)", expBar, m && Number.isFinite(m.changed) ? m.changed : p.prov);
        }
      } else if (expBar && !cols.bar) fieldGap.add("Barring");
      if (rule.roam && cols.roam && p.roamRaw !== null) { if (normRoam(p.roamRaw) !== normRoam(rule.roam)) hit("Roaming", cols.roam, rule.roam, p.roamRaw || "(empty)", "Roaming right differs from the plan", p.roamRaw, rule.roam, p.prov); }
      else if (rule.roam && !cols.roam) fieldGap.add("Roaming");
      p.check = hits.length ? "fix" : "ok"; p.hits = hits;
      if (hits.length) { mp++; ps.mp++; profs.push(p); } else if (profs.length < 400000 && (ps.okShown = (ps.okShown || 0) + 1) <= 40) profs.push(p);
      for (const h of hits) {
        mism++; ps.mism[h.field]++;
        const k = [planName, h.field, h.expected, h.found, susp ? "s" : "a"].join("|");
        if (!pats.has(k)) pats.set(k, { key: k, plan: planName, field: h.field, col: h.col, expected: h.expected, found: h.found, impact: h.impact, rule, n: 0, items: [], dates: [] });
        const g = pats.get(k); g.n++; g.items.push({ tok: p.tok, current: h.current, target: h.target, src: p.src, row: p.row }); if (Number.isFinite(h.date)) g.dates.push(h.date);
      }
    }
    const patterns = Array.from(pats.values()).sort((a, b) => b.n - a.n);
    patterns.forEach((g, i) => { g.batch = "FB-" + String(i + 1).padStart(2, "0"); g.planN = plans.get(g.plan).checked; g.from = g.dates.length ? minOf(g.dates) : NaN; g.to = g.dates.length ? maxOf(g.dates) : NaN; });
    const big = patterns.filter((g) => g.n >= minpat);
    ctx.step(3, mism ? "warn" : "ok", `${TK.fmt(checked)} profiles against ${ruleList.filter((o) => !o.retired).length} active plan rule(s) · ${TK.fmt(mism)} mismatches on ${TK.fmt(mp)} profiles`);
    ctx.step(4, big.length ? "warn" : "ok", `${TK.fmt(mism)} mismatches in ${patterns.length} pattern${patterns.length === 1 ? "" : "s"}${patterns.length > big.length ? `, ${big.length} of ${minpat}+ profiles reported as findings` : ""}`);
    const ulist = Array.from(unchecked.values()).sort((a, b) => b.n - a.n); const uN = TK.sum(ulist.map((u) => u.n));
    ctx.step(5, uN || fieldGap.size ? "warn" : "ok", uN ? `${TK.fmt(uN)} unchecked: ${ulist.map((u) => `${u.plan} · ${u.why.toLowerCase()} (${TK.fmt(u.n)})`).join("; ")}` : "Every profile had a plan rule");
    if (fieldGap.size) ctx.log(`Field(s) in the rules but not in the export, left unchecked: ${Array.from(fieldGap).join(", ")}`, "w");
    ruleList.filter((o) => !Array.from(plans.values()).some((p) => p.rule === o)).forEach((o) => ctx.log(`Rule for ${o.plan}${o.retired ? " (retired)" : ""}: no profile on this plan`));
    return { prof, profs, patterns, minpat, vs, plans: Array.from(plans.values()).sort((a, b) => b.profiles - a.profiles), ulist, uN, fieldGap: Array.from(fieldGap), rules: ruleList, cols, checked, mism, mp, rows, dup, conflict, orphan, rawMasked, textMasked, profiles: prof.size, sel: big[0] ? big[0].key : patterns[0] ? patterns[0].key : "" };
  }

  /* ---------- evidence wording ---------- */
  function story(g, res) {
    const n = g.n; let s = `Field ${g.col}: expected ${g.expected}, found ${g.found}.`;
    if (Number.isFinite(g.from)) {
      if (g.field === "Barring") s += ` Billing changed these accounts between ${YMD(g.from)} and ${YMD(g.to)}; the profiles still show ${g.found}.`;
      else {
        const pl = res.plans.find((p) => p.plan === g.plan); const since = pl ? pl.provTimes.filter((t) => t >= g.from).length : 0;
        s += ` Provisioned between ${YMD(g.from)} and ${YMD(g.to)}`;
        if (since && pl && g.from > minOf(pl.provTimes) + 30 * DAY) s += `: none before ${YMD(g.from)}, and ${TK.pct(n / since, 0)} of the ${TK.fmt(since)} ${g.plan} profiles provisioned since then. Look for a change in the provisioning flow around that date.`;
        else if (g.impact.startsWith("QoS from retired") && g.rule) { const ow = res.rules.find((o) => o.retired && g.impact.endsWith(o.plan)); if (ow && Number.isFinite(ow.retiredOn)) { const k = g.dates.filter((t) => t < ow.retiredOn).length; s += `: ${TK.fmt(k)} of ${TK.fmt(n)} before ${YMD(ow.retiredOn)}, when ${ow.plan} was retired. The migration changed the plan in billing but not the QoS.`; } else s += "."; }
        else s += ".";
      }
    }
    return s;
  }

  function render(res, el) {
    const big = res.patterns.filter((g) => g.n >= res.minpat);
    el.append(TK.ui.tiles([
      { k: "Profiles checked", v: TK.fmt(res.checked), d: `of ${TK.fmt(res.profiles)} in the export`, state: "info" },
      { k: "Mismatches", v: TK.fmt(res.mism), d: `${TK.fmt(res.mp)} profiles · ${TK.pct(res.mp / Math.max(1, res.checked), 2)} of checked`, state: res.mism ? "bad" : "good" },
      { k: "Patterns", v: TK.fmt(big.length), d: big.length ? `one finding per fault${res.patterns.length > big.length ? ` · ${res.patterns.length - big.length} small` : ""}` : "no repeated fault", state: big.length ? "bad" : "good" },
      { k: "Unchecked, not passed", v: TK.fmt(res.uN), d: res.uN ? res.ulist.slice(0, 3).map((u) => (u.why === "Plan has no rule" ? `${u.plan}: no rule` : u.why.startsWith("No plan") ? `${TK.fmt(u.n)} without plan` : `${TK.fmt(u.n)} conflicting`)).join(" · ") : "every plan has a rule", state: res.uN ? "warn" : "good" },
    ]));
    if (res.patterns.length) {
      const svg = TK.viz.bars(res.patterns.slice(0, 8).map((g, i) => ({ label: g.impact, sub: `${g.plan} · ${g.col}: ${g.found}`, value: g.n, text: TK.fmt(g.n), tag: `${TK.pct(g.n / Math.max(1, g.planN), 2)} of ${g.plan}`, tagColor: "var(--muted)", focus: i === 0, color: g.n >= res.minpat ? undefined : "var(--amber)" })), { lw: 300, tagw: 150 });
      el.appendChild(TK.ui.card("Mismatch patterns, one per fault", svg, { svg, png: "Mismatch_Patterns", src: `${TK.fmt(res.mism)} mismatches grouped by plan, field and value` }));
    }
    const f = big.slice(0, 6).map((g, i) => ({ t: `${g.impact}: ${TK.fmt(g.n)} ${g.plan} profile${g.n === 1 ? "" : "s"}`, x: `${story(g, res)} In fix batch ${g.batch}, ${g.col} changes for example from ${g.items[0].current || "empty"} to ${g.items[0].target || "empty"}.`, ref: `Rule: ${g.rule.src} row ${g.rule.row} (${g.rule.plan}) · export ${g.items[0].src}, e.g. row ${g.items[0].row}`, tone: i === 0 ? "red" : "amber" }));
    res.ulist.forEach((u) => f.push({ t: `${TK.fmt(u.n)} profile${u.n === 1 ? "" : "s"} not checked: ${u.plan}`, x: `${u.why}: listed as unchecked, not passed. ${u.why === "Plan has no rule" ? "Add a rule row for " + u.plan + " to the provisioning rules and run again." : u.why.startsWith("No plan") ? "Add these tokens to the billing extract for the same day." : "Resolve the duplicate in the export."}`, ref: u.why === "Plan has no rule" ? "Provisioning rules file: no row for this plan" : "Token to plan mapping", tone: "amber" }));
    if (res.fieldGap.length) f.push({ t: `${res.fieldGap.join(", ")}: in the rules but not in the export`, x: "These fields were not checked on any profile. Add the column to the HSS or UDM export to check them.", ref: "Profile export columns", tone: "amber" });
    if (!f.length) f.push({ t: "Every checked profile matches its plan rule", x: `${TK.fmt(res.checked)} profiles compared field by field.`, tone: "green" });
    el.appendChild(CB.findings(f));
    // plan x field heat map
    const pl = res.plans.filter((p) => p.plan !== "no plan");
    const maxR = Math.max(1e-9, ...pl.flatMap((p) => FIELDS.map((k) => (p.checked ? p.mism[k] / p.checked : 0))));
    const vals = pl.map((p) => FIELDS.map((k) => (!p.rule ? NaN : p.mism[k] ? 0.45 + 0.55 * (p.mism[k] / p.checked / maxR) : res.fieldGap.includes(k) ? NaN : 0)));
    const txt = pl.map((p) => FIELDS.map((k) => (!p.rule ? "no rule" : res.fieldGap.includes(k) ? "not in export" : p.mism[k] ? `${TK.fmt(p.mism[k])} · ${TK.pct(p.mism[k] / p.checked, 1)}` : "0")));
    const hs = TK.viz.heat(pl.map((p) => `${p.plan} · ${TK.fmt(p.profiles)}`), FIELDS, vals, txt, { lw: 210, cw: 132 });
    el.appendChild(TK.ui.card("Where the faults sit, by plan and field", hs, { svg: hs, png: "Plan_Field_Map", src: "mismatches per plan and field, share of the plan's checked profiles", note: "Grey rows have no rule: their profiles are unchecked, not passed." }));
    // when: per selected pattern
    const whenBox = TK.h("div");
    const drawWhen = () => {
      whenBox.innerHTML = ""; const g = res.patterns.find((x) => x.key === res.sel); if (!g || !g.dates.length) return;
      const allT = res.patterns.map((x) => x.from).concat(res.patterns.map((x) => x.to), pl.map((p) => minOf(p.provTimes))).filter(Number.isFinite);
      const ms = CB.months(minOf(allT), maxOf(allT)); const cnt = new Map(ms.map((k) => [k, 0])); g.dates.forEach((t) => cnt.set(CB.monthKey(t), (cnt.get(CB.monthKey(t)) || 0) + 1));
      const svg = TK.viz.columns(ms.map((k) => ({ label: k.slice(2), value: cnt.get(k), color: cnt.get(k) ? "var(--red)" : "var(--teal)" })), { h: 230 });
      whenBox.appendChild(TK.ui.card(`When it started: ${g.impact}`, svg, { svg, png: "Pattern_Timing", src: g.field === "Barring" ? "month billing changed the account (UTC)" : "month the profile was provisioned (UTC)", note: story(g, res) }));
    };
    const sel = CB.select("patsel", "Pattern", res.patterns.slice(0, 40).map((g) => [g.key, `${g.batch} · ${g.impact} · ${g.plan} · ${TK.fmt(g.n)}`]), res.sel, (v) => { res.sel = v; drawWhen(); });
    if (res.patterns.length) el.append(sel, whenBox); drawWhen();
    const ok = res.checked - res.mp;
    const tot = Math.max(1, res.profiles);
    const sp = TK.viz.bars([{ label: "Match their plan rule", value: ok, text: `${TK.fmt(ok)} · ${TK.pct(ok / tot, 1)}`, color: "var(--green)" }, { label: "Mismatch, in a fix batch", value: res.mp, text: `${TK.fmt(res.mp)} · ${TK.pct(res.mp / tot, 1)}`, color: "var(--red)" }, { label: "Unchecked, listed", sub: "no rule, no plan or conflicting", value: res.uN, text: `${TK.fmt(res.uN)} · ${TK.pct(res.uN / tot, 1)}`, color: "var(--amber)" }], { lw: 250, vw: 150, max: tot });
    el.appendChild(TK.ui.card("Every profile accounted for", sp, { svg: sp, png: "Profile_Outcome", src: `${TK.fmt(res.profiles)} profiles in the export` }));
    // sheet with tabs
    const tbox = TK.h("div"); let view = "prof";
    const drawT = () => {
      tbox.innerHTML = "";
      if (view === "prof") tbox.appendChild(TK.ui.card("Profiles against their plan rules", TK.ui.table(["Subscriber", "Plan", "APNs", "QoS", "Barring", "Roaming", "Check"], mix(res).map((p) => [p.tok, p.planName, p.apnRaw || "–", p.qosRaw || "–", p.barRaw || "–", p.roamRaw || "–", p.check === "fix" ? TK.ui.pill("fix · " + p.hits.map((h) => h.field).join(", "), "red") : p.check === "unchecked" ? TK.ui.pill("unchecked", "amber") : TK.ui.pill("ok", "green")]), { max: 60, rowClass: (r) => (r[6].tone === "red" ? "flag" : r[6].tone === "amber" ? "warnrow" : "") })));
      else if (view === "pat") tbox.appendChild(TK.ui.card("Patterns and fix batches", TK.ui.table(["Batch", "Pattern", "Plan", "Field", "Expected", "Found", "Profiles", "Share of plan"], res.patterns.map((g) => [g.batch, g.impact, g.plan, g.col, g.expected, g.found, g.n, TK.pct(g.n / Math.max(1, g.planN), 2)]), { rowClass: (r) => (r[6] >= res.minpat ? "flag" : "") })));
      else tbox.appendChild(TK.ui.card("Rules as read from your file", TK.ui.table(["Plan", "Status", "APNs required", "APNs allowed", "QoS", "AMBR cap", "Barring (active)", "Barring (suspended)", "Roaming"], res.rules.map((o) => [o.plan, o.status || "–", o.req.join(";") || "–", o.allow ? o.allow.join(";") : "–", o.qos || "–", Number.isFinite(o.dl) ? o.dl : "–", o.bar || "–", o.barS || "–", o.roam || "–"]), { rowClass: (r) => (/retir/i.test(r[1]) ? "warnrow" : "") })));
    };
    el.append(CB.select("tabsel", "Sheet", [["prof", "Profiles"], ["pat", "Patterns"], ["rules", "Rules"]], view, (v) => { view = v; drawT(); }), tbox); drawT();
  }

  /* a readable slice of the sheet: mismatches from every pattern, interleaved with matching and unchecked profiles */
  function mix(res) {
    const fixes = res.profs.filter((p) => p.check === "fix"), oks = res.profs.filter((p) => p.check === "ok"), un = res.profs.filter((p) => p.check === "unchecked");
    const byPat = res.patterns.map((g) => { const set = new Set(g.items.slice(0, 12).map((it) => it.tok)); return fixes.filter((p) => set.has(p.tok)); });
    const out = []; let k = 0, o = 0;
    while (out.length < 48 && byPat.some((a) => a.length)) { const a = byPat[k++ % byPat.length]; if (a.length) out.push(a.shift()); if (out.length % 3 === 0 && o < oks.length) out.push(oks[o++]); }
    return TK.uniq(out).concat(un.slice(0, 6), oks.slice(o, o + 6));
  }

  /* ---------- deliverables ---------- */
  const patRows = (res) => res.patterns.map((g) => [g.batch, g.impact, g.plan, g.col, g.expected, g.found, g.n, Math.round((10000 * g.n) / Math.max(1, g.planN)) / 100, Number.isFinite(g.from) ? YMD(g.from) : "", Number.isFinite(g.to) ? YMD(g.to) : "", `${g.rule.src} row ${g.rule.row}`]);
  const PH = ["Batch", "Pattern", "Plan", "Field", "Expected", "Found", "Profiles", "Share of plan %", "First date (UTC)", "Last date (UTC)", "Rule"];
  async function summary(res, fmt, ctx) {
    const big = res.patterns.filter((g) => g.n >= res.minpat);
    if (fmt === "xlsx") return TK.xlsx.write([
      { name: "Patterns", headers: PH, rows: patRows(res) },
      { name: "Plans x fields", headers: ["Plan", "Profiles", "Checked", "APN", "QoS", "Barring", "Roaming", "Profiles with a mismatch", "Rule"], rows: res.plans.map((p) => [p.plan, p.profiles, p.checked, p.mism.APN, p.mism.QoS, p.mism.Barring, p.mism.Roaming, p.mp, p.rule ? `${p.rule.src} row ${p.rule.row}` : "no rule: unchecked"]) },
      { name: "Unchecked", headers: ["Plan", "Reason", "Profiles", "Example tokens"], rows: res.ulist.map((u) => [u.plan, u.why, u.n, u.toks.slice(0, 5).join(" ")]) },
      { name: "Rules as read", headers: ["Plan", "Status", "APNs required", "APNs allowed", "QoS", "AMBR cap", "Barring active", "Barring suspended", "Roaming", "Source"], rows: res.rules.map((o) => [o.plan, o.status, o.req.join(";"), o.allow ? o.allow.join(";") : "", o.qos, Number.isFinite(o.dl) ? o.dl : "", o.bar, o.barS, o.roam, `${o.src} row ${o.row}`]) },
      { name: "Method", headers: ["Item", "Detail"], rows: method(res).map((x, i) => [String(i + 1), x]) }], { title: "Profile mismatch summary" });
    const svg = TK.viz.bars(res.patterns.slice(0, 8).map((g) => ({ label: g.impact, sub: `${g.plan} · ${g.col}: ${g.found}`, value: g.n, text: TK.fmt(g.n) })), { lw: 300, title: "Mismatch patterns" });
    const top = big[0];
    return TK.makeDoc({ title: "Subscriber profile audit", subtitle: `${TK.fmt(res.checked)} profiles checked · ${TK.fmt(res.mism)} mismatches · ${big.length} pattern(s)`, meta: TK.reportMeta(ctx, [["Profiles in export", TK.fmt(res.profiles)], ["Plan rules", res.rules.map((o) => o.plan).join(", ")], ["Unchecked", TK.fmt(res.uN)]]),
      blocks: [
        { callout: { tone: top ? "red" : "green", text: top ? `${top.impact}: ${TK.fmt(top.n)} ${top.plan} profiles (fix batch ${top.batch}). ${big.length} pattern(s) cover ${TK.fmt(TK.sum(big.map((g) => g.n)))} of ${TK.fmt(res.mism)} mismatches.` : "Every checked profile matches its plan rule." } },
        { h: "Patterns" }, { table: { headers: ["Batch", "Pattern", "Plan", "Field", "Expected", "Found", "Profiles"], rows: res.patterns.map((g) => [g.batch, g.impact, g.plan, g.col, g.expected, g.found, g.n]) } },
        ...big.slice(0, 5).map((g) => ({ p: `${g.batch} · ${g.impact}: ${story(g, res)}` })),
        { img: await TK.chartImg(svg, "Mismatch patterns, profiles per pattern", "pdf") },
        { h: "Plans and fields" }, { table: { headers: ["Plan", "Profiles", "Checked", "APN", "QoS", "Barring", "Roaming"], rows: res.plans.map((p) => [p.plan, p.profiles, p.checked, p.mism.APN, p.mism.QoS, p.mism.Barring, p.mism.Roaming]) } },
        { h: "Unchecked, not passed" }, { bullets: res.ulist.length ? res.ulist.map((u) => `${u.plan}: ${u.why.toLowerCase()} · ${TK.fmt(u.n)} profiles`) : ["None"] },
        { h: "Method and sources" }, { bullets: method(res) },
        { h: "Next steps" }, { bullets: ["Provisioning team: run the fix batches in your provisioning system by your change procedure, largest pattern first, after the verification sample passes.", "Product team: add a rule for every plan listed as unchecked.", "Run the audit again on the next export to confirm each pattern is gone."] },
      ] }, fmt);
  }
  const method = (res) => [
    `Profiles read field by field from the export (${[res.cols.apn, res.cols.qos, res.cols.dl, res.cols.bar, res.cols.roam].filter(Boolean).join(", ")}); identities stay tokenised and any raw value is masked on arrival.`,
    "Each profile is compared with the rule of its plan from billing; a plan with no rule leaves its profiles unchecked, never passed.",
    "Mismatches are grouped by plan, field, expected and found value, so one provisioning fault is one finding and one fix batch.",
    "APN names compared without the operator identifier; barring compared with the rule for the account status in billing.",
    `Patterns of ${res.minpat}+ profiles are reported as findings; smaller groups stay in the tables (sample value, set yours).`];

  TK.tool({
    code: "CO-09", name: "Subscriber Profile Audit", cat: "Core Network", kit: "RAN · RF · Core Toolkit", value: "Compares every subscriber profile with the rule of its tariff plan and groups the differences by fault, so that one wrong provisioning flow becomes one list to correct.",
    intro: "Load the HSS or UDM profile export with tokens in place of identities, your rule per plan, and the plan of each token from billing. APN or DNN, QoS, barring and roaming are compared, and equal differences are put in one batch.",
    /* page text */
    who: "For subscriber data, provisioning and revenue assurance teams.",
    seo: "Check HSS or UDM profiles against tariff plan rules for APN, QoS, barring and roaming, and get one correction list per provisioning fault.",
    css: "@media(max-width:700px){.vizbox svg{min-width:840px}}",
    limits: ["It is as right as your rules. A wrong rule gives a clean list of wrong corrections, so check the sample of each batch first.", "It changes nothing in your network. The batches are files for your provisioning system.", "The start of a fault is read from provisioning and billing dates. It points at a change, it does not prove it.", "Identities that arrive without tokens are masked before anything is shown or saved."],
    sources: [["3GPP TS 23.008", "https://www.3gpp.org/dynareport/23008.htm", "subscriber data held in the HSS and UDM"], ["3GPP TS 23.003", "https://www.3gpp.org/dynareport/23003.htm", "APN network and operator identifiers"]],
    verdict: (r) => { const g = r.patterns[0], n = r.patterns.length, un = r.uN ? ` ${TK.fmt(r.uN)} profile${r.uN === 1 ? " was" : "s were"} not checked, mostly because ${r.ulist[0].why === "Plan has no rule" ? `the plan ${r.ulist[0].plan} has no rule` : r.ulist[0].why.startsWith("No plan") ? "billing has no plan for the token" : "the token appears twice with different content"}.` : ""; if (!g) return `All <b>${TK.fmt(r.checked)}</b> profiles that could be checked match the rule of their plan.${un}`; return `<b>${TK.fmt(r.mp)}</b> of ${TK.fmt(r.checked)} profiles checked differ from their plan, and ${n === 1 ? "one fault explains" : `${n} faults explain`} them all. The largest: <b>${g.impact}</b> on ${TK.fmt(g.n)} ${g.plan} profile${g.n === 1 ? "" : "s"}${Number.isFinite(g.from) ? `, dated from ${YMD(g.from)}` : ""}.${un}`; },
    facts: (r) => { const g = r.patterns[0]; return { profiles: r.profiles, repeated: r.dup, checked: r.checked, not_checked: r.uN, differing: r.mp, patterns: r.patterns.map((x) => `${x.plan}/${x.field}/${x.n}`).sort().join(" "), largest: g ? g.impact + " / " + g.plan : "", largest_from: g && Number.isFinite(g.from) ? YMD(g.from) : "", without_profile: r.orphan, masked_text: r.textMasked }; },
    /* end page text */
    inputs: [
      { id: "profiles", name: "Subscriber profile export", get: "HSS, UDM or provisioning system", fmt: "CSV, XLSX, XML or JSON, one row per token: APN list, QoS profile, barring, roaming, date", accept: ".csv,.txt,.xlsx,.xml,.json,.zip" },
      { id: "rules", name: "Provisioning rules", get: "Product and provisioning teams", fmt: "CSV or XLSX, one row per plan: APNs required and allowed, QoS, barring, roaming", accept: ".csv,.xlsx,.txt" },
      { id: "mapping", name: "Token to plan mapping", get: "Billing system", fmt: "CSV: token, plan, account status", accept: ".csv,.xlsx,.txt,.zip" },
      { id: "minpat", name: "Pattern size for a finding", get: "Your audit practice", fmt: "Smaller groups stay in the tables and fix batches", field: { type: "number", value: 5, unit: "profiles", step: 1, min: 1, sample: true } },
      { id: "vsample", name: "Verification sample per batch", get: "Your change procedure", fmt: "Tokens drawn at random from each fix batch", field: { type: "number", value: 20, unit: "profiles", step: 1, min: 1, sample: true } },
    ],
    steps: ["Integrity check", "Tokens verified", "Fields parsed", "Plan rule applied", "Patterns grouped", "Unchecked listed"],
    miss: "A profile whose plan has no rule, or whose token is not in billing, is listed as not checked. It is never counted as correct. A field missing from the export is named and not judged.",
    sample, run, render,
    deliver: [
      { name: "Profile_Mismatch_Summary", fmt: ["pdf", "xlsx"], desc: "The faults by plan and field with counts, dates, the rules as read and the profiles not checked.", make: (res, f, ctx) => summary(res, f, ctx) },
      { name: "Fix_Batches", fmt: ["csv"], desc: "One row per profile: token, field, value now, value per rule and the value to go back to.",
        make: async (res) => TK.csv.stringify(["batch", "pattern", "token", "plan", "field", "current_value", "target_value", "rollback_value", "rule_source"], res.patterns.flatMap((g) => g.items.map((it) => [g.batch, g.impact, it.tok, g.plan, g.col, it.current, it.target, it.current, `${g.rule.src} row ${g.rule.row}`]))) },
      { name: "Verification_Sample", fmt: ["xlsx"], desc: "A random draw from each batch to look up on the node before the batch runs.",
        make: async (res) => TK.xlsx.write([
          { name: "Sample", headers: ["Batch", "Pattern", "Token", "Plan", "Field", "Value in export", "Value per rule", "Seen on HSS or UDM", "Checked by", "Result"], rows: res.patterns.flatMap((g, i) => CB.sampleOf(g.items, Math.min(res.vs, g.items.length), 100 + i).map((it) => [g.batch, g.impact, it.tok, g.plan, g.col, it.current, it.target, "", "", ""])) },
          { name: "Batches", headers: ["Batch", "Pattern", "Plan", "Field", "Profiles in batch", "Sample size", "How drawn"], rows: res.patterns.map((g) => [g.batch, g.impact, g.plan, g.col, g.n, Math.min(res.vs, g.items.length), "Seeded random draw from the batch"]) },
          { name: "How to use", headers: ["Step", "Instruction"], rows: [["1", "Look up each sampled token on the HSS or UDM (tokens map back to subscribers only on your side)."], ["2", "Confirm the value in the export is what the node holds, and that the value per rule is right for the plan."], ["3", "Mark Result ok or not ok; run the batch only when every sampled line is ok."], ["4", "Rollback for any line is its value in the export."]] }], { title: "Verification sample" }) },
    ],
    money: { terms: [{ id: "a", label: "Profiles fixed", auto: (r) => r.mp }, { id: "b", label: "Revenue lost per profile, per month" }, { id: "c", label: "Care calls avoided" }, { id: "d", label: "Cost per call" }], ops: ["×", "+", "×"], expr: "a*b+c*d", result: "Value per month", note: "Profiles to correct are counted in your files. The other three figures are yours." },
    tech: ["Find customers with no VoLTE because their profile has no IMS APN, before they call.", "Check a tariff migration: profiles that kept the QoS of the old plan show up as one group.", "Give provisioning one batch per fault with old value, new value and a sample to verify."],
  });
})();
