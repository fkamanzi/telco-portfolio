/* DEC-02 USSD Text Fit */
(function () {
  const BASE = new Set("@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà"), EXT = new Set("^{}\\[~]|€\f");
  const LIKE = { "’": "'", "‘": "'", "“": '"', "”": '"', "–": "-", "—": "-", "…": "...", "\u00a0": " ", "•": "*", "«": '"', "»": '"', "`": "'", "´": "'", "œ": "oe", "Œ": "OE", "\t": " ", "×": "x", "\u200b": "" };
  /* sample: the menu of a made-up wallet, in the languages such menus come in */
  const S = [
    ["main", "Operator A Money\\n1. Send money\\n2. Pay a bill\\n3. Buy airtime\\n4. Withdraw cash\\n5. My account"],
    ["send_number", "Enter the phone number of the person you send to"],
    ["send_confirm", "Send RWF 25,000 to 250788***001?\\nFee RWF 250\\n1. Yes\\n2. No"],
    ["send_done", "You have sent RWF 25,000 to 250788***001 on 14/10/2026 at 10:42. The fee was RWF 250. Your new balance is RWF 118,400. Transaction ID 7710042318. Keep this message. To undo a wrong transfer call 100 at once, free of charge."],
    ["bills", "Pay a bill\\n1. Electricity\\n2. Water\\n3. TV\\n4. School fees\\n5. Taxes\\n6. Insurance\\n7. Hospital\\n8. Parking\\n9. Church and charity\\n10. Loans\\n11. Savings group\\n12. Internet\\n13. Traffic fines\\n14. Other\\n0. Back"],
    ["fr_main", "Operator A Money\\n1. Envoyer de l’argent\\n2. Payer une facture\\n3. Acheter du crédit\\n4. Retirer du cash\\n0. Retour"],
    ["fr_confirm", "Vous allez envoyer 25 000 RWF à 250788***001. Frais : 250 RWF. Êtes-vous sûr de vouloir continuer ?\\n1. Oui\\n2. Non"],
    ["fr_code", "Entrez votre code secret. Ne le donnez à personne, même à un agent."],
    ["rw_main", "Operator A Money\\n1. Kohereza amafaranga\\n2. Kwishyura fagitire\\n3. Kugura ama inite\\n4. Kubikuza\\n5. Konti yanjye"],
    ["rw_help", "Ukeneye ubufasha? Hamagara 100 ku buntu – amasaha 24 kuri 24, iminsi 7 kuri 7. Ntugahe umuntu umubare w'ibanga wawe, n'uwavuga ko akorera Operator A."],
    ["sw_main", "Operator A Money\\n1. Tuma pesa\\n2. Lipa bili\\n3. Nunua muda wa maongezi\\n4. Toa pesa\\n5. Akaunti yangu"],
    ["promo", "Win with [Operator A]! Send {3} times this week & enter the draw ~ prizes up to €500. Reply:\\n1. Join\\n2. Rules\\n3. Stop these offers\\nTerms apply. The draw closes on 31/10/2026 at 23:59. Winners get a call from 100 only."],
    ["loan", "You can borrow up to RWF 80,000 for 30 days. Fee 5 %.\\n1. Borrow all\\n2. Choose an amount\\n3. How it works"],
    ["pin", "Enter your PIN"],
    ["am_main", "ገንዘብ መላክ\\n1. ላክ\\n2. ክፈል\\n3. ሂሳብ"],
  ];
  const sample = () => ({ menus: [{ name: "wallet_menu_texts.csv", data: "screen,text\n" + S.map(([a, b]) => `${a},"${b.replace(/"/g, '""')}"`).join("\n") }] });
  const cost = (c) => (BASE.has(c) ? 1 : EXT.has(c) ? 2 : 0);
  function swap(c) { if (cost(c)) return c; if (c in LIKE) return LIKE[c]; const b = c.normalize("NFD").replace(/[\u0300-\u036f]/g, ""); return b && [...b].every(cost) ? b : null; }
  function measure(t) {
    let sep = 0, ext = 0; const odd = new Map();
    for (const c of t) { const k = cost(c); if (!k) odd.set(c, (odd.get(c) || 0) + 1); if (k === 2) ext++; sep += k; }
    const u = odd.size > 0, units = u ? t.length : sep, max = u ? 80 : 182; let cut = t.length;
    if (units > max) { let n = 0; cut = 0; for (const c of t) { const k = u ? c.length : cost(c); if (n + k > max) break; n += k; cut += c.length; } }
    return { u, units, max, ext, odd, over: units > max, cut, oct: u ? units * 2 : Math.ceil((units * 7) / 8) };
  }
  const size = (t, u) => { let n = 0; for (const c of t) n += u ? c.length : cost(c); return n; };
  /* whole lines stay together; a line longer than a page is parted between words, then between letters */
  function split(t, more) {
    const m = measure(t); if (!m.over) return [t]; const u = m.u || [...more].some((c) => !cost(c)), max = u ? 80 : 182, tail = more ? "\n" + more : "", room = max - size(tail, u); if (room < 10) return null;
    const parts = []; t.split("\n").forEach((l) => { if (size(l, u) <= room) { parts.push(["\n", l]); return; } let first = true; l.split(" ").forEach((w) => { while (size(w, u) > room) { let k = 0, n = 0; for (const c of w) { const z = u ? c.length : cost(c); if (n + z > room) break; n += z; k += c.length; } parts.push([first ? "\n" : " ", w.slice(0, k)]); w = w.slice(k); first = false; } parts.push([first ? "\n" : " ", w]); first = false; }); });
    const pages = []; let cur = null; parts.forEach(([g, x]) => { const j = cur === null ? x : cur + g + x; if (cur !== null && size(j, u) > room) { pages.push(cur); cur = x; } else cur = j; }); pages.push(cur);
    return pages.map((p, i) => (i < pages.length - 1 ? p + tail : p));
  }
  async function run(ctx) {
    ctx.step(0, "run"); const raw = [], more = ctx.opts.more;
    if (ctx.opts.one) raw.push(["typed here", ctx.opts.one.replace(/\s*\|\s*/g, "\n")]);
    for (const f of ctx.files.menus) {
      const txt = f.kind === "xlsx" || f.kind === "json" ? "" : f.text();
      if (txt && !/^[^\n]*[,;\t]/.test(txt)) { txt.split(/\r?\n\s*(?:-{3,}|={3,})\s*\r?\n/).forEach((x, i) => { if (x.trim()) raw.push([`${f.name.replace(/\.\w+$/, "")} ${i + 1}`, x.replace(/\r/g, "").trim()]); }); continue; }
      const t = await f.table(), it = t.idx([/^(text|message|menu.?text|content|body)$/i, /text|message|content/i]), is = t.idx([/^(screen|name|id|key|menu|step)$/i, /screen|name|key|id/i]);
      if (it < 0) ctx.fail(`${f.name} has no text column.`, [{ what: "Columns", how: "Name them screen and text. In a plain text file, part the screens with a line of three dashes." }]);
      t.rows.forEach((x, i) => { const s = String(x[it]).replace(/\\n/g, "\n").replace(/\r/g, ""); if (s.trim()) raw.push([is >= 0 && String(x[is]).trim() ? String(x[is]).trim() : `row ${i + 2}`, s]); });
    }
    if (!raw.length) ctx.fail("There is no menu text to measure.", [{ what: "Menu texts", how: "A CSV with the columns screen and text, or one screen typed in the box." }]);
    ctx.step(0, "ok", `${raw.length} screens read`);
    const rows = raw.map(([name, text]) => { const m = measure(text); let fixed = "", stuck = []; for (const c of text) { const s = swap(c); if (s === null) { stuck.push(c); fixed += c; } else fixed += s; } if (stuck.length) fixed = text; const mf = measure(fixed), pages = split(fixed, more); return { name, text, m, fixed, mf, stuck: TK.uniq(stuck), pages }; });
    const over = rows.filter((r) => r.m.over), ucs = rows.filter((r) => r.m.u), need = rows.filter((r) => r.mf.over);
    ctx.step(1, ucs.length ? "warn" : "ok", `${ucs.length} screens hold a character outside the 7 bit alphabet`); ctx.step(2, over.length ? "bad" : "ok", `${over.length} screens are longer than one message`);
    if (rows.some((r) => !r.pages)) ctx.fail("The line for the next page leaves no room for the menu.", [{ what: "Line for the next page", how: "Keep it under about 60 characters, for example 98. More." }]);
    ctx.step(3, "ok", `${TK.sum(rows.map((r) => r.pages.length))} messages after the fixes`);
    const odd = new Map(); rows.forEach((r) => r.m.odd.forEach((n, c) => { const o = odd.get(c) || { c, n: 0, s: 0, to: swap(c) }; o.n += n; o.s++; odd.set(c, o); }));
    return { rows, over, ucs, need, saved: over.filter((r) => !r.mf.over), pages: TK.sum(rows.map((r) => r.pages.length)), odd: TK.sortBy([...odd.values()], (o) => o.n, true), full: (x) => x.m.units / x.m.max, cols: Math.max(12, Math.min(40, Math.round(ctx.opts.cols) || 24)) };
  }
  const nameOf = (c) => ({ "\u00a0": "no-break space", "\t": "tab", "\u200b": "zero width space" })[c] || c, codeOf = (c) => "U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0");
  /* the message as a phone shows it: wrapped lines, the lost part in red */
  function wrap(t, cut, n) { const out = []; let off = 0; t.split("\n").forEach((l) => { let i = 0; do { let e = Math.min(l.length, i + n); if (e < l.length) { const b = l.lastIndexOf(" ", e); if (b > i) e = b; } out.push([l.slice(i, e), off + i]); i = e; while (l[i] === " ") i++; } while (i < l.length); off += l.length + 1; }); return out.map(([x, a]) => { const k = Math.max(0, Math.min(x.length, cut - a)); return [x.slice(0, k), x.slice(k)]; }); }
  function phones(r, cols) {
    const list = [{ h: "As written", t: r.text, cut: r.m.over ? r.m.cut : r.text.length, s: `${r.m.units} of ${r.m.max} ${r.m.u ? "characters, 16 bit" : "places, 7 bit"}`, bad: r.m.over }];
    if (r.fixed !== r.text || r.pages.length > 1) r.pages.slice(0, 3).forEach((p, i) => { const m = measure(p); list.push({ h: r.pages.length > 1 ? `Page ${i + 1} of ${r.pages.length}` : "With plain characters", t: p, cut: p.length, s: `${m.units} of ${m.max} places`, bad: false }); });
    const cw = 8.2, pw = Math.round(cols * cw) + 34, lh = 18, L = list.map((p) => wrap(p.t, p.cut, cols)), hh = Math.max(...L.map((l) => l.length)) * lh + 84, w = Math.max(760, list.length * (pw + 26) + 4); let s = "";
    list.forEach((p, i) => { const x = 2 + i * (pw + 26); s += `<text x="${x + 4}" y="16" class="vl">${p.h}</text><text x="${x + 4}" y="34" class="vs"${p.bad ? ' fill="var(--red)"' : ""}>${p.s}</text><rect x="${x}" y="44" width="${pw}" height="${hh - 30}" rx="16" fill="var(--soft)" stroke="${p.bad ? "var(--red)" : "var(--line)"}" stroke-width="2"/><rect x="${x + 8}" y="58" width="${pw - 16}" height="${hh - 58}" rx="6" fill="var(--surface)"/>`;
      L[i].forEach(([a, b], k) => { const y = 78 + k * lh, X = x + 17; if (a) s += `<text x="${X}" y="${y}" textLength="${(a.length * cw).toFixed(1)}" lengthAdjust="spacing" xml:space="preserve" font-family="var(--font-mono), monospace" font-size="13" style="fill:var(--ink)">${TK.esc(a)}</text>`; if (b) s += `<rect x="${X + a.length * cw - 1}" y="${y - 13}" width="${b.length * cw + 2}" height="17" fill="var(--red)" opacity=".14"/><text x="${X + a.length * cw}" y="${y}" textLength="${(b.length * cw).toFixed(1)}" lengthAdjust="spacing" xml:space="preserve" font-family="var(--font-mono), monospace" font-size="13" text-decoration="line-through" style="fill:var(--red)">${TK.esc(b)}</text>`; }); });
    return TK.viz.svg(w, hh + 22, s);
  }
  function rulers(res) {
    const rs = TK.sortBy(res.rows, (r) => res.full(r), true).slice(0, 24), w = 900, L = 150, bw = 520, rh = 24, mx = Math.max(1.15, Math.min(2, res.full(rs[0]))); let s = "";
    const X = L + bw / mx;
    rs.forEach((r, i) => { const y = 26 + i * rh, q = Math.min(mx, res.full(r)), len = (q * bw) / mx, ok = Math.min(len, X - L); s += `<text x="0" y="${y + 13}" class="vl">${TK.esc(TK.viz.fit(r.name, 13, true, L - 10))}</text><rect x="${L}" y="${y + 2}" width="${ok.toFixed(1)}" height="13" rx="3" fill="${r.m.u ? "var(--amber)" : "var(--teal)"}"/>${len > ok ? `<rect x="${X}" y="${y + 2}" width="${(len - ok).toFixed(1)}" height="13" rx="3" fill="var(--red)"/>` : ""}<text x="${L + bw + 14}" y="${y + 13}" class="vs">${r.m.units} of ${r.m.max}${r.m.u ? ", 16 bit" : ""}${r.m.over ? `, ${r.m.units - r.m.max} lost` : ""}</text>`; });
    s += `<line x1="${X}" x2="${X}" y1="20" y2="${26 + rs.length * rh}" stroke="var(--ink)" stroke-dasharray="4 4"/><text x="${X}" y="13" text-anchor="middle" class="vs">one message ends here</text>`; const y = 40 + rs.length * rh;
    [["var(--teal)", "7 bit text"], ["var(--amber)", "forced to 16 bit"], ["var(--red)", "never reaches the phone"]].forEach(([c, t], i) => { s += `<rect x="${L + i * 150}" y="${y}" width="12" height="12" rx="2" fill="${c}"/><text x="${L + 18 + i * 150}" y="${y + 11}" class="vs">${t}</text>`; });
    return TK.viz.svg(w, y + 18, s);
  }
  const wide = (n) => { n.querySelectorAll(".vizbox svg").forEach((v) => { v.style.minWidth = "740px"; }); return n; };
  const act = (r) => (!r.m.over && !r.m.u ? "fits" : r.stuck.length ? (r.m.over ? `split in ${r.pages.length} or shorten` : "fits as 16 bit") : !r.mf.over ? (r.m.over ? "swap the characters, then it fits" : "swap the characters to gain room") : `split in ${r.pages.length}`);
  TK.tool({
    code: "DEC-02", name: "USSD Text Fit", cat: "Quick checks",
    value: "Measures each USSD menu text against the one-message limit, shows where the phone cuts it, and writes the split or the character swap that makes it fit.",
    who: "For mobile money, value added service and menu content teams.",
    intro: "Load your menu texts, or type one screen in the box. Each is counted the way the network packs it: 7 bits per character when the alphabet allows, 16 bits when a single character does not.",
    inputs: [
      { id: "menus", name: "Menu texts", get: "export from the USSD gateway or the content sheet", fmt: "CSV or Excel with the columns screen and text (\\n marks a new line), or plain text with three dashes between screens", accept: ".csv,.xlsx,.txt" },
      { id: "one", name: "Or type one screen", get: "", fmt: "Use | for a new line.", field: { value: "", type: "text", placeholder: "1. Yes | 2. No" } },
      { id: "more", name: "Line for the next page", get: "", fmt: "Added at the foot of every page but the last.", field: { value: "98. More", type: "text", sample: true } },
      { id: "cols", name: "Characters across the phone", get: "", fmt: "Only changes the preview.", field: { value: 24, sample: true, min: 12, max: 40, step: 1 } },
    ],
    steps: ["Read the texts", "Check the alphabet", "Count and cut", "Split what is too long"],
    miss: "A file without a text column stops the run. A character with no close match in the 7 bit alphabet is named, not replaced.",
    limits: ["The limit used is 160 octets, which holds 182 characters of 7 bits or 80 of 16 bits. A gateway or handset can cut earlier.", "National language shift tables are not used: few USSD gateways offer them.", "Words filled in at run time, such as a name or an amount, must stand in the text at their longest."],
    sources: [["3GPP TS 23.038", "https://www.3gpp.org/dynareport/23038.htm", "the 7 bit default alphabet, the extension table and 16 bit coding"], ["3GPP TS 24.080", "https://www.3gpp.org/dynareport/24080.htm", "the USSD string carried in one message"], ["3GPP TS 24.090", "https://www.3gpp.org/dynareport/24090.htm", "USSD between phone and network"]],
    useTz: false, sample, run,
    facts: (r) => ({ screens: r.rows.length, too_long: r.over.length, sixteen_bit: r.ucs.length, over_names: r.over.map((x) => x.name).sort().join(" "), fit_after_swap: r.saved.length, messages_after: r.pages, longest: Math.max(...r.rows.map((x) => x.m.units)), odd_characters: TK.sum(r.odd.map((o) => o.n)) }),
    verdict: (r) => (r.over.length ? `<b>${r.over.length}</b> of ${r.rows.length} screens ${r.over.length === 1 ? "is" : "are"} cut before the end. ` : `All ${r.rows.length} screens fit in one message. `) + (r.ucs.length ? `<b>${r.ucs.length}</b> ${r.ucs.length === 1 ? "is" : "are"} sent as 16 bit text because of ${r.odd.length === 1 ? "one character" : `${r.odd.length} different characters`}, which drops the limit from 182 to 80. ` : "Every character is in the 7 bit alphabet. ") + (r.saved.length ? `Plain characters alone make ${r.saved.length} of the cut screens fit` + (r.need.length ? `; ${r.need.length} need a split.` : ".") : r.need.length ? `${r.need.length} ${r.need.length === 1 ? "needs" : "need"} a split.` : ""),
    render(res, el) {
      el.append(TK.ui.tiles([{ k: "Screens cut short", v: String(res.over.length), d: `of ${res.rows.length}`, state: res.over.length ? "bad" : "good" }, { k: "Sent as 16 bit", v: String(res.ucs.length), d: "limit 80 instead of 182", state: res.ucs.length ? "warn" : "good" }, { k: "Fixed by swapping", v: String(res.saved.length), d: "no text lost", state: "info" }, { k: "Messages after the fixes", v: String(res.pages), d: `for ${res.rows.length} screens`, state: "info" }]));
      const box = TK.h("div"), pick = TK.h("select", { "aria-label": "Screen", onchange: (e) => draw(Number(e.target.value)) }, res.rows.map((r, i) => TK.h("option", { value: i }, `${r.name}${r.m.over ? " (cut)" : r.m.u ? " (16 bit)" : ""}`)));
      const draw = (i) => { const r = res.rows[i], v = phones(r, res.cols); box.innerHTML = ""; const c = TK.ui.card("On the phone", v, { svg: v, png: "screen_preview", note: r.stuck.length ? `No plain match for ${r.stuck.map(nameOf).join(" ")}, so this screen stays 16 bit.` : r.pages.length > 3 ? `The first 3 of ${r.pages.length} pages are drawn. All are in the download.` : "" }); c.insertBefore(TK.h("p", { style: { margin: "0 0 10px" } }, pick), c.children[1]); box.append(c); wide(box); };
      const first = Math.max(0, res.rows.findIndex((r) => r.m.over && r.m.u)), start = res.rows[first].m.over ? first : Math.max(0, res.rows.findIndex((r) => r.m.over)); pick.value = String(start); draw(start); el.append(box);
      const v = rulers(res); el.append(wide(TK.ui.card("Every screen against the limit", v, { svg: v, png: "screen_lengths", src: "fullest first" })));
      if (res.odd.length) el.append(TK.ui.card("Characters that force 16 bit", TK.ui.table(["Character", "Code", "Times", "Screens", "Use instead"], res.odd.map((o) => [nameOf(o.c), codeOf(o.c), o.n, o.s, o.to === null ? TK.ui.pill("no plain match", "red") : o.to === "" ? "delete it" : o.to === " " ? "a normal space" : o.to]), { max: 20 })));
      el.append(TK.ui.card("Screen by screen", TK.ui.table(["Screen", "Length", "Limit", "Octets", "Two-place characters", "What to do"], res.rows.map((r) => [r.name, r.m.units, r.m.max, r.m.oct, r.m.ext, TK.ui.pill(act(r), r.m.over ? "red" : r.m.u ? "amber" : "green")]), { max: 40 })));
    },
    deliver: [
      { name: "Menu_texts_that_fit", fmt: ["csv", "xlsx"], desc: "Every screen with plain characters and split into pages, ready to load back in the gateway.", make: (res, fmt) => { const h = ["screen", "page", "of", "text", "length", "limit"], r = res.rows.flatMap((x) => x.pages.map((p, i) => { const m = measure(p); return [x.name, i + 1, x.pages.length, p.replace(/\n/g, "\\n"), m.units, m.max]; })); return fmt === "csv" ? "\ufeff" + TK.csv.stringify(h, r) : TK.xlsx.write([{ name: "Menu", headers: h, rows: r }]); } },
      { name: "Menu_length_report", fmt: ["pdf", "docx"], desc: "Which screens are cut, where, and what to change, for the content owner.", make: (res, fmt, ctx) => TK.makeDoc({ title: "USSD menu length report", subtitle: `${res.over.length} of ${res.rows.length} screens are cut short`, meta: TK.reportMeta(ctx), blocks: [{ svg: rulers(res), caption: "Every screen against the limit" }, { h: "Screen by screen" }, { table: { headers: ["Screen", "Length", "Limit", "What to do"], rows: res.rows.map((r) => [r.name, r.m.units, r.m.max, act(r)]) } }, ...(res.odd.length ? [{ h: "Characters to replace" }, { table: { headers: ["Code", "Times", "Use instead"], rows: res.odd.map((o) => [codeOf(o.c), o.n, o.to === null ? "no plain match" : o.to === "" ? "delete it" : o.to]) } }] : [])] }, fmt) },
    ],
    tech: ["A new menu or a translation goes live and must be read to the last line", "Users say the last options are missing on their phone", "A curly apostrophe pasted from a document cuts the room by more than half"],
  });
})();
