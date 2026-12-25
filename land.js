/* Smooth hills at the foot of each page, with one soft light that crosses them slowly. Each address has its own hills.
   Decoration only: hidden from screen readers, nothing stored or sent. */
(function () {
  "use strict";
  var D = document, R = D.documentElement, NS = "http://www.w3.org/2000/svg", h = 7, p = location.pathname.replace(/index\.html$/, "");
  for (var i = 0; i < p.length; i++) h = (h * 31 + p.charCodeAt(i)) % 1000003;
  function pick() { h = (h * 16807 + 11) % 2147483647; return h / 2147483647; } for (i = 0; i < 4; i++) pick();
  var day = [["#CFE6E6", "#B9D9D4"], ["#8FC0AC", "#74AC94"], ["#4B8D6A", "#38785A"], ["#20603D", "#184C30"]], night = [["#123A42", "#0F3239"], ["#11403A", "#0E3530"], ["#0F3A2C", "#0C2E24"], ["#0A2A20", "#06181B"]];
  var box = D.createElement("div"), svg = D.createElementNS(NS, "svg"), light = D.createElement("i"), W = 1440, H = 270, stops = [], paths = [];
  function el(n, a, to) { var e = D.createElementNS(NS, n); for (var k in a) e.setAttribute(k, a[k]); to.appendChild(e); return e; }
  box.id = "land"; box.setAttribute("aria-hidden", "true"); svg.setAttribute("viewBox", "0 0 " + W + " " + H); svg.setAttribute("preserveAspectRatio", "xMidYMax slice");
  var defs = el("defs", {}, svg);
  for (var k = 0; k < 4; k++) {
    var g = el("linearGradient", { id: "rwh" + k, x1: 0, y1: 0, x2: 0, y2: 1 }, defs); stops.push([el("stop", { offset: 0 }, g), el("stop", { offset: 1 }, g)]);
    var top = [44, 92, 146, 205][k], amp = [34, 36, 32, 20][k], f1 = 1 + pick() * .9, f2 = 2.1 + pick() * 1.3, a = pick() * 6.3, b = pick() * 6.3, d = "M0 " + H;
    for (var x = 0; x <= W; x += 24) { var u = x / W * 6.283; d += "L" + x + " " + (top + amp * (.68 * Math.sin(u * f1 + a) + .32 * Math.sin(u * f2 + b))).toFixed(1); }
    paths.push(el("path", { d: d + "L" + W + " " + H + "Z", fill: "url(#rwh" + k + ")" }, svg));
  }
  function paint() { var c = R.getAttribute("data-theme") === "dark" ? night : day; stops.forEach(function (s, i) { s[0].setAttribute("stop-color", c[i][0]); s[1].setAttribute("stop-color", c[i][1]); }); }
  box.appendChild(svg); box.appendChild(light); paint(); D.body.appendChild(box);
  if (/grid|flex/.test(getComputedStyle(D.body).display)) { box.style.cssText = "position:absolute;left:0;bottom:0;margin:0;z-index:-1"; }
  function wide() { if (box.style.position === "absolute") return; box.style.width = box.style.marginLeft = ""; var r = box.getBoundingClientRect(), w = R.clientWidth; if (r.width < w - 1 || r.left > 1) { box.style.marginLeft = (parseFloat(getComputedStyle(box).marginLeft) || 0) - r.left + "px"; box.style.width = w + "px"; box.style.maxWidth = "none"; } }
  wide(); addEventListener("resize", wide); addEventListener("load", wide);
  new MutationObserver(paint).observe(R, { attributes: true, attributeFilter: ["data-theme"] });
})();
