/* One line runs down the page beside the text, with a stop at each part.
   On a tool page it waits at your file, turns red if the file cannot be read, and reaches the result when there is one.
   Decoration only: hidden from screen readers, still for visitors who switch motion off, nothing stored or sent. */
(function () {
  "use strict";
  var me = document.currentScript, set = (me.getAttribute("data-l") || "straight dash flow").split(" "), shape = set[0], glyph = set[1], move = set[2];
  var D = document, R = D.documentElement, still = matchMedia("(prefers-reduced-motion: reduce)").matches, fest = Date.now() < 1799272800000;
  var q = function (s) { return D.querySelector(s); }, all = function (s) { return [].slice.call(D.querySelectorAll(s)); };
  var c = D.createElement("canvas"), g = c.getContext("2d"), W = 72, H = 0, dpr = 1, X = 0, A = 0, S = 1, stops = [], lit = -1, tick = 0, on = false, bend = { y: 0, d: 0, v: 0 }, last = 0;
  var report = q("#report"), err = q("#err"), intake = q(".intake"), tool = !!(report && intake);
  c.setAttribute("aria-hidden", "true"); c.id = "saano-line"; c.style.cssText = "position:fixed;top:0;pointer-events:none;z-index:0;display:block";

  function top(e) { return e.getBoundingClientRect().top + scrollY; }
  function seen(e) { return e && !e.hidden && e.getClientRects().length > 0; }
  function measure() {
    var main = q("main .answer") || intake || q(".head") || q("main h1") || q("#rail") || q("main"); if (!main) return;
    var left = main.getBoundingClientRect().left, wide = left > 46; H = innerHeight; dpr = Math.min(devicePixelRatio || 1, 2);
    X = wide ? left - 30 : Math.max(6, left / 2); A = wide ? 11 : 2.6; S = wide ? 1 : .62;
    c.width = W * dpr; c.height = H * dpr; c.style.width = W + "px"; c.style.height = H + "px"; c.style.left = (X - W / 2) + "px";
    var list = [], f = q("#fest");
    list.push(f ? top(f) + f.offsetHeight / 2 : top(q("h1") || main) + 14);
    if (tool) { list.push(top(intake) + 30); if (seen(report)) list.push(top(report) + 26); }
    else if (q("#rail")) all(".epw,#rail,#main").forEach(function (e) { if (seen(e)) list.push(top(e) + 22); });
    else all("main h2").forEach(function (e) { if (seen(e)) list.push(top(e) + e.offsetHeight / 2); });
    var end = q("main .cta") || q(".fol"); if (seen(end) && !(tool && !seen(report))) list.push(top(end) + 24);
    list.sort(function (a, b) { return a - b; }); stops = list.filter(function (y, i) { return !i || y - list[i - 1] > 40; });
  }
  function near(y) { for (var i = 0, m = 1e9; i < stops.length; i++) m = Math.min(m, Math.abs(y - stops[i])); return Math.min(1, m / 34); }
  function seg(y) { for (var i = 1; i < stops.length; i++) if (y < stops[i]) return (y - stops[i - 1]) / (stops[i] - stops[i - 1]); return 1; }
  function off(y) {
    var k = near(y), p, x = 0;
    if (shape === "wave") x = Math.sin(y / 38);
    else if (shape === "step") { p = Math.sin(y / 62); x = Math.max(-1, Math.min(1, p * 9)); }
    else if (shape === "zig") { p = (y / 74) % 2; x = p < 1 ? p * 2 - 1 : 3 - p * 2; }
    else if (shape === "arc") x = -Math.sin(Math.PI * Math.max(0, Math.min(1, seg(y))));
    else if (shape === "beat") { p = y % 170; x = p > 60 && p < 92 ? Math.sin((p - 60) / 32 * Math.PI * 4) * 1.15 : 0; }
    else if (shape === "saw") { p = (y / 88) % 1; x = p < .86 ? p / .86 * 2 - 1 : 1 - (p - .86) / .14 * 2; }
    else if (shape === "twin") x = Math.sin(y / 44) * .8;
    else if (shape === "swell") x = Math.sin(y / 30) * Math.sin(y / 190);
    var b = bend.d ? bend.d * Math.exp(-Math.pow((y - bend.y) / 46, 2)) : 0;
    return x * A * k + b;
  }
  function trace(a, b, sign) { g.beginPath(); for (var y = a; y <= b; y += 5) { var x = W / 2 + off(y) * (sign || 1); y === a ? g.moveTo(x, y - scrollY) : g.lineTo(x, y - scrollY); } }
  var DRAW = {
    dash: function () { g.lineWidth = 4.5; g.beginPath(); g.moveTo(0, -9); g.lineTo(0, 9); g.stroke(); },
    sms: function () { g.beginPath(); g.roundRect(-9, -7, 18, 12, 4); g.fill(); g.beginPath(); g.moveTo(-3, 4); g.lineTo(-6, 9); g.lineTo(2, 4); g.fill(); g.fillStyle = "#fff"; [-4, 0, 4].forEach(function (x) { g.fillRect(x - 1, -2, 2, 2); }); },
    coin: function (t) { g.save(); g.scale(Math.max(.18, Math.abs(Math.cos(t * 3))), 1); g.beginPath(); g.arc(0, 0, 8, 0, 7); g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.4; g.beginPath(); g.arc(0, 0, 5, 0, 7); g.stroke(); g.restore(); },
    drop: function () { g.beginPath(); g.moveTo(0, -10); g.bezierCurveTo(9, 1, 6, 8, 0, 8); g.bezierCurveTo(-6, 8, -9, 1, 0, -10); g.fill(); },
    bolt: function () { g.beginPath(); g.moveTo(3, -10); g.lineTo(-6, 2); g.lineTo(-1, 2); g.lineTo(-3, 10); g.lineTo(6, -3); g.lineTo(1, -3); g.closePath(); g.fill(); },
    bus: function () { g.beginPath(); g.roundRect(-6, -10, 12, 20, 3); g.fill(); g.fillStyle = "#fff"; g.fillRect(-4, 4, 8, 3); g.fillRect(-4, -7, 8, 2); },
    sim: function () { g.beginPath(); g.moveTo(-6, -8); g.lineTo(3, -8); g.lineTo(7, -4); g.lineTo(7, 8); g.lineTo(-6, 8); g.closePath(); g.fill(); g.fillStyle = "#fff"; g.fillRect(-3, -1, 7, 6); },
    bars: function (t) { [4, 8, 12].forEach(function (h, i) { g.globalAlpha = (t * 2.4 + i) % 3 < 2 ? 1 : .35; g.fillRect(-7 + i * 5, 6 - h, 4, h); }); g.globalAlpha = 1; },
    ring: function (t) { g.beginPath(); g.arc(0, 0, 4, 0, 7); g.fill(); g.lineWidth = 1.6; [0, .5].forEach(function (o) { var p = (t * .9 + o) % 1; g.globalAlpha = 1 - p; g.beginPath(); g.arc(0, 0, 4 + p * 11, 0, 7); g.stroke(); }); g.globalAlpha = 1; },
    clock: function (t) { g.beginPath(); g.arc(0, 0, 8, 0, 7); g.fill(); g.strokeStyle = "#fff"; g.lineWidth = 1.7; g.beginPath(); g.moveTo(Math.cos(t * 4) * 6, Math.sin(t * 4) * 6); g.lineTo(0, 0); g.lineTo(0, -4); g.stroke(); },
    page: function () { g.beginPath(); g.moveTo(-6, -8); g.lineTo(2, -8); g.lineTo(6, -4); g.lineTo(6, 8); g.lineTo(-6, 8); g.closePath(); g.fill(); g.fillStyle = "#fff"; [-2, 1, 4].forEach(function (y) { g.fillRect(-4, y, 8, 1.4); }); },
    key: function () { g.lineWidth = 2.6; g.beginPath(); g.arc(0, -5, 4, 0, 7); g.moveTo(0, -1); g.lineTo(0, 9); g.moveTo(0, 5); g.lineTo(4, 5); g.moveTo(0, 8.6); g.lineTo(4, 8.6); g.stroke(); },
    card: function () { g.beginPath(); g.roundRect(-9, -6, 18, 12, 2.5); g.fill(); g.fillStyle = "#fff"; g.fillRect(-9, -3, 18, 2.4); },
    grid: function (t) { for (var i = 0; i < 9; i++) { g.globalAlpha = (Math.floor(t * 3) * 5 + i * 7) % 9 < 5 ? 1 : .3; g.fillRect(-7 + i % 3 * 5, -7 + Math.floor(i / 3) * 5, 4, 4); } g.globalAlpha = 1; }
  };
  function where(i, n, t, a, b) {
    var L = b - a, u; if (L < 50) return null;
    if (move === "tick") { u = t * .55 + i * .5; var f = u % 1; return a + ((Math.floor(u) + Math.min(1, f * 5)) * 74 + i * L / n) % L; }
    if (move === "fall") { u = (t * .34 + i / n) % 1; return a + u * u * L; }
    if (move === "bunch") return a + (t * 58 + i * (26 + 60 * (1 + Math.sin(t * .5)) / 2)) % L;
    if (move === "burst") { u = (t * .4 + Math.floor(i / 3) * .5) % 1; return a + Math.max(0, Math.min(1, u * 1.5 - (i % 3) * .07)) * L; }
    if (move === "reply") { u = (t * .26 + i / n) % 2; return a + (u < 1 ? u : 2 - u) * L; }
    if (move === "drift") return a + (t * 26 + i * L / n + Math.sin(t * 1.3 + i) * 22 + L) % L;
    return a + (t * 72 + i * L / n) % L;
  }
  function draw(now) {
    var t = still ? 1.7 : now / 1000, dark = R.getAttribute("data-theme") === "dark", y0 = stops[0], yN = stops[stops.length - 1], blue = dark ? "#4CC8F5" : "#006C9B", bad = tool && seen(err) && !seen(report), i, y;
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H); if (stops.length < 2) return;
    var goal = Math.min(yN, Math.max(y0 + 1, scrollY + H * .62)); if (H + scrollY >= R.scrollHeight - 4) goal = yN; if (still || lit < 0) lit = goal; else lit += (goal - lit) * .14;
    var a = Math.max(y0, scrollY - 20), b = Math.min(yN, scrollY + H + 20); if (b <= a) return;
    var end = Math.min(b, lit); g.lineCap = "round"; g.lineJoin = "round";
    g.lineCap = "round"; g.lineWidth = X > 20 ? 13 : 6; g.strokeStyle = dark ? "#06181B" : "#FFFDF3"; trace(a, b); g.stroke();
    if (b > end) { g.setLineDash([1, 9]); g.lineWidth = 2.4; g.strokeStyle = bad ? "#C62828" : dark ? "#125776" : "#C6BA8C"; trace(Math.max(a, end), b); g.stroke(); g.setLineDash([]); }
    if (end > a) {
      var ink = bad ? "#C62828" : blue;
      if (shape === "twin") { g.lineWidth = 1.8; g.strokeStyle = dark ? "#BFA74B" : "#AA922E"; trace(a, end, -1); g.stroke(); }
      g.lineWidth = 2.6; g.strokeStyle = ink; trace(a, end); g.stroke();
      if (fest) for (y = Math.ceil(a / 64) * 64; y < end; y += 64) { i = y / 64; var gl = still ? 1 : .62 + .38 * Math.sin(t * 2 + i * 1.7); g.fillStyle = ["#D0B027", "#D2412E", "#1F9F61", "#1794C9"][i % 4]; g.globalAlpha = gl; g.beginPath(); g.arc(W / 2 + off(y) + 5 * S, y - scrollY + 4, 3.1 * S + .4, 0, 7); g.fill(); g.globalAlpha = gl * .22; g.beginPath(); g.arc(W / 2 + off(y) + 5 * S, y - scrollY + 4, 8 * S, 0, 7); g.fill(); g.globalAlpha = 1; }
      var n = move === "burst" ? 6 : move === "bunch" ? 5 : 3, from = Math.max(y0, scrollY - 120), to = Math.min(lit, scrollY + H + 120);
      if (!bad) for (i = 0; i < n; i++) { y = where(i, n, t, from, to); if (y == null || near(y) < .3) continue; g.save(); g.translate(W / 2 + off(y), y - scrollY); g.scale(S, S); g.fillStyle = g.strokeStyle = i % 2 ? (dark ? "#5BD08E" : "#20603D") : (dark ? "#B0E2FF" : "#035272"); DRAW[glyph](t + i * .7); g.restore(); }
    }
    for (i = 0; i < stops.length; i++) { y = stops[i]; if (y < a - 20 || y > b + 20) continue; var hit = y <= lit + 1, r = 5.4 * S + .6;
      g.beginPath(); g.arc(W / 2 + off(y), y - scrollY, r, 0, 7); g.fillStyle = hit ? (bad && i === 1 ? "#C62828" : i === stops.length - 1 && (!tool || seen(report)) ? (dark ? "#5BD08E" : "#20603D") : blue) : dark ? "#0E262A" : "#FFFDF3"; g.fill(); g.lineWidth = 2; g.strokeStyle = hit ? (dark ? "#0E262A" : "#fff") : dark ? "#125776" : "#C6BA8C"; g.stroke();
      if (hit && !still && y > lit - 70) { g.globalAlpha = .28; g.lineWidth = 2; g.strokeStyle = bad ? "#C62828" : blue; g.beginPath(); g.arc(W / 2 + off(y), y - scrollY, r + 4 + 4 * Math.sin(t * 3) * S, 0, 7); g.stroke(); g.globalAlpha = 1; } }
  }
  function frame(now) {
    if (!on) return; if (now - last > 30) { last = now; if (bend.d || bend.v) { bend.v += -bend.d * .32; bend.v *= .84; bend.d += bend.v; if (Math.abs(bend.d) < .2 && Math.abs(bend.v) < .2) bend.d = bend.v = 0; } if (++tick % 30 === 0) measure(); draw(now); }
    requestAnimationFrame(frame);
  }
  function go() { var o = !D.hidden && !still; if (o && !on) { on = true; requestAnimationFrame(frame); } else if (!o) on = false; }
  function redo() { measure(); if (still) draw(0); }
  function start() {
    D.body.appendChild(c); redo(); addEventListener("resize", redo); addEventListener("load", redo); D.addEventListener("visibilitychange", go); go();
    if (still) { addEventListener("scroll", function () { draw(0); }, { passive: true }); new MutationObserver(redo).observe(D.body, { subtree: true, attributes: true, attributeFilter: ["hidden"] }); new MutationObserver(function () { draw(0); }).observe(R, { attributes: true }); }
    else { var px = 0; addEventListener("pointermove", function (e) { var d = e.clientX - X; if (Math.abs(d) < 22 && Math.abs(px) < 60 && Math.sign(d) !== Math.sign(px)) { bend.y = e.clientY + scrollY; bend.v = (d > px ? 1 : -1) * 9 * S; } px = d; }, { passive: true }); }
  }
  start();
})();
