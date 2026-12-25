/* SAANO's wall: imigongo, Rwanda's art of raised ridges, in the colours of the country's flag, drawn live behind every page.
   The ridges sink flat under the words and rise beside them, the light moves over them, and calls run along them.
   The motif comes from the kind of page and its details from the page's own address, so no two pages share a wall.
   Decoration only: hidden from screen readers, still for visitors who switch motion off, nothing stored or sent. */
(function (root) {
  "use strict";
  var TAU = 6.2831853, F = Math.floor, abs = Math.abs;
  function hash(x, y) { var s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - F(s); }

  /* ---------- the motifs. Each fills o: ridge count, length along the ridge, direction x, y, colour step ---------- */
  var o = new Float64Array(5);
  var M = [
    function (x, y, P, N) { /* zigzag: the voice */
      var u = x / (N * P * 4), t; u -= F(u); t = u < .5 ? u * 4 - 1 : 3 - u * 4;
      o[0] = (y + t * N * P * 1.2) / P * .6402; o[1] = x; o[2] = u < .5 ? .7682 : -.7682; o[3] = .6402; o[4] = 0; },
    function (x, y, P, N) { /* lozenge in lozenge: the cells */
      var b = N * P * 1.302, a = b * 1.2, i = F(x / (2 * a)), j = F(y / (2 * b)), qx = x / a - 2 * i - 1, qy = y / b - 2 * j - 1, sx = qx < 0 ? -1 : 1, sy = qy < 0 ? -1 : 1, d = abs(qx) + abs(qy), c = hash(i, j);
      if (d > 1) { d = 2 - d; c = hash(i + (sx + 1) / 2 + 9, j + (sy + 1) / 2); qx -= sx; qy -= sy; sx = -sx; sy = -sy; }
      o[0] = d * N; o[1] = Math.atan2(qy, qx) * N * P * .7; o[2] = sx * .64; o[3] = sy * .768; o[4] = F(c * 3) * 2; },
    function (x, y, P, N) { /* triangle in triangle: the hills */
      var L = N * P / .2887, qx = x / L - y / (L * 1.73205), qy = y * 1.1547 / L, i = F(qx), j = F(qy), a = qx - i, b = qy - j, g = 1, c, m;
      if (a + b >= 1) { a = 1 - a; b = 1 - b; g = -1; } c = 1 - a - b; m = Math.min(a, b, c); o[0] = m * L * .866 / P; o[1] = x + y * .3;
      if (m === b) { o[2] = 0; o[3] = g; } else { o[2] = m === a ? .866 * g : -.866 * g; o[3] = -.5 * g; } o[4] = (g > 0 ? 0 : 1) + F(hash(i, j) * 2) * 2; },
    function (x, y, P, N) { /* double spiral: the search for one phone */
      var C = N * P * 2, i = F(x / C), j = F(y / C), X = x - (i + .5) * C, Y = y - (j + .5) * C, r = Math.sqrt(X * X + Y * Y) + .001, th = Math.atan2(Y, X) / TAU, e = (i + j) & 1 ? 1 : -1;
      if (r < (N - .5) * P) { o[0] = r / P - 2 * th * e + 2; o[1] = r * r / P * .5; o[2] = X / r; o[3] = Y / r; o[4] = 100 + (((i + j) & 1) + F(hash(i, j) * 2) * 2); }
      else { o[0] = (C - abs(X) - abs(Y)) * .7071 / P; o[1] = X; o[2] = X < 0 ? .7071 : -.7071; o[3] = Y < 0 ? .7071 : -.7071; o[4] = 1; } },
    function (x, y, P, N) { /* plait: the links */
      var u = (x + y) * .70711, v = (y - x) * .70711, C = N * P, i = F(u / C), j = F(v / C);
      if ((i + j) & 1) { o[0] = v / P - j * N; o[1] = u; o[2] = -.7071; o[3] = .7071; o[4] = 200 + (j & 1) * 2; } else { o[0] = u / P - i * N; o[1] = v; o[2] = .7071; o[3] = .7071; o[4] = 201 + (i & 1) * 2; } },
    function (x, y, P, N) { /* square whirl: the core */
      var C = N * P * 2, i = F(x / C), j = F(y / C), X = x - (i + .5) * C, Y = y - (j + .5) * C, q, h = F(hash(i, j) * 2) * 2 + ((i + j) & 1);
      if (abs(X) > abs(Y)) { q = X > 0 ? 0 : 2; o[0] = abs(X) / P; o[1] = Y; o[2] = X > 0 ? 1 : -1; o[3] = 0; } else { q = Y > 0 ? 1 : 3; o[0] = abs(Y) / P; o[1] = X; o[2] = 0; o[3] = Y > 0 ? 1 : -1; }
      o[4] = 300 + ((i + j) & 1 ? q : 3 - q) + h * 4; }
  ];
  function tall(m, P, N) { return [N * P * 2.4 / .6402, N * P * 2.604, N * P * 3, N * P * 2, N * P * 1.41421, N * P * 2][m]; }

  /* one page's wall: main motif, and for some pages a second one in a band between two bundles of straight ridges */
  function field(S, x, y) {
    var P = S.P, w = (Math.sin(x * .021 + y * .013) + Math.sin(x * .011 - y * .027 + 1.7)) * P * .05, a, b, v, R, e = P * 3, k, t; x += w; y -= w;
    if (S.turn) { a = x; b = y; } else { a = y; b = x; }
    if (!S.R2) M[S.m](b, a, P, S.N);
    else { R = S.R1 + S.R2; k = F(a / R); v = a - k * R;
      if (v < S.R1) { M[S.m](b, v, P, S.N); if (o[4] < 100) o[4] += k; }
      else if ((v -= S.R1) < e || v > S.R2 - e) { o[0] = v < e ? v / P : (S.R2 - v) / P; o[1] = b; o[2] = 0; o[3] = v < e ? 1 : -1; o[4] = 1; }
      else { M[S.m2](b, v - e, P, S.N2); if (o[4] < 100) o[4] += 2; } }
    if (S.turn) { t = o[2]; o[2] = o[3]; o[3] = t; }
  }
  /* which of the page's colours a ridge has */
  function tone(S, n, c) { var q = S.seq.length;
    if (c >= 300) { c -= 300; return S.seq[(((n + c) % 4) + F(c / 4)) % q]; }
    if (c >= 200) return S.seq[(c - 200) % q];
    if (c >= 100) { c -= 100; return S.seq[(((n & 1) + c) % q + q) % q]; }
    return S.seq[((F(n / S.bw) + c) % q + q) % q]; }

  /* ---------- a wall for each page ---------- */
  /* 0 soot 1 kaolin 2 flag blue 3 flag yellow 4 flag green 5 deep blue */
  var SEQ = [[2, 1, 4, 3], [3, 5, 2, 1], [4, 1, 2, 3], [1, 2, 3, 4], [2, 3, 1, 4, 0], [4, 3, 5, 1, 2], [1, 4, 2, 3], [3, 1, 4, 2], [0, 3, 4, 1, 2], [2, 4, 3, 1], [5, 2, 1, 3, 4], [3, 2, 5, 1, 4], [1, 3, 2, 4, 5], [4, 2, 1, 3, 1], [2, 1, 3, 5, 4], [3, 4, 1, 2]];
  function make(m, name, small) {
    var h = 7, i; for (i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) % 1000003;
    function pick(n) { h = (h * 16807 + 11) % 2147483647; return h % n; } for (i = 0; i < 5; i++) pick(7);
    var S = { m: m, seq: SEQ[pick(16)], P: 13 + pick(5) * .8, bw: 1 + pick(2), turn: pick(3) === 0 ? 1 : 0, ox: pick(4000), oy: pick(4000) }, lo = [4, 6, 5, 6, 3, 6][m], reg = pick(5);
    S.N = lo + pick(4); if (m === 0 || m === 2) S.bw = 1 + pick(3); if (small) { S.P *= .8; S.N = Math.max(3, S.N - 1); }
    S.m2 = [2, 0, 1, 4, 5, 2, 1, 0][pick(8)]; if (S.m2 === m) S.m2 = (m + 2) % 6; S.N2 = 3 + pick(2);
    S.R1 = 0; S.R2 = 0; if (reg > 1) { S.R1 = tall(m, S.P, S.N) * (1 + pick(2)); S.R2 = tall(S.m2, S.P, S.N2) + S.P * 6; }
    return S; }

  root.SAANOWALL = { field: field, tone: tone, make: make, o: o, hash: hash, SEQ: SEQ };
})(typeof window === "undefined" ? globalThis : window);
/* ---------- drawing it ---------- */
(function () {
  "use strict";
  if (typeof document === "undefined") return;
  var D = document, R = D.documentElement, me = D.currentScript, W0 = window.SAANOWALL, F = Math.floor, small = innerWidth < 700;
  var still = matchMedia("(prefers-reduced-motion: reduce)").matches || (navigator.connection && navigator.connection.saveData) || matchMedia("print").matches;
  var cv = D.createElement("canvas"); cv.id = "saano-wall"; cv.setAttribute("aria-hidden", "true");
  cv.style.cssText = "position:fixed;left:0;top:0;width:100vw;height:100vh;height:100lvh;z-index:-3;pointer-events:none;display:block";

  /* which motif belongs to which work */
  var FAM = { CO: 5, INT: 5, CLD: 5, ITO: 5, AU: 5, VOICE: 0, SMS: 0, USS: 0, VAS: 0, IN: 0, PRB: 0, RF: 1, OP: 1, CF: 1, PGS: 1, OM: 2, PT: 2, ALM: 2, FES: 2, SEG: 2, LC: 3, CDR: 3, EX: 3, MG: 3, DEC: 3, EXE: 3, BIL: 4, CMP: 4, CYB: 4, AIR: 4 };
  var path = location.pathname.replace(/index\.html$/, "").replace(/\/+$/, "/"), code = (D.body && D.body.getAttribute("data-code") || "").split("-")[0];
  var spec = (me && me.getAttribute("data-w") || "").split(" ").filter(Boolean);
  function motif() { if (spec.length) return +spec[0]; if (FAM[code] != null) return FAM[code]; for (var i = 0, h = 3; i < path.length; i++) h = (h * 33 + path.charCodeAt(i)) % 9973; return h % 6; }
  /* a page may hold several walls, one after another: data-w="3 1 4 5 0" with data-at=".leg" */
  var at = me && me.getAttribute("data-at"), walls = [];
  if (at) spec.forEach(function (m, i) { walls.push(W0.make(+m, path + "#" + i, small)); }); else walls.push(W0.make(motif(), path, small));
  var edges = [];

  /* ---------- where the words are: the ridges lie flat there ---------- */
  var GX = 48, GY = 36, goal = new Float32Array(GX * GY), now = new Float32Array(GX * GY), bytes = new Uint8Array(GX * GY), rects = [], vw = 1, vh = 1, docH = 0, dirty = 0;
  function solid(c) { var m = /rgba?\(([^)]+)\)/.exec(c); if (!m) return c !== "transparent" && c.indexOf("color") === 0 && !/\/ *0(\.\d+)?\)/.test(c); var p = m[1].split(/[ ,/]+/); return p.length < 4 || +p[3] > .7; }
  function scan() {
    vw = R.clientWidth; vh = innerHeight; docH = R.scrollHeight; rects = []; var sx = scrollX, sy = scrollY, left = 3200, rg = D.createRange();
    function put(r, tight) { if (r.width > 3 && r.height > 3) rects.push(r.left + sx - 4, r.top + sy - (tight ? 2 : 4), r.right + sx + 4, r.bottom + sy + (tight ? 2 : 4)); }
    function walk(e) {
      if (--left < 0 || e === cv) return; var t = e.tagName; if (t === "SCRIPT" || t === "STYLE" || t === "NOSCRIPT" || t === "TEMPLATE") return;
      var s = getComputedStyle(e); if (s.display === "none" || s.visibility === "hidden" || s.position === "fixed" || (s.position === "sticky" && e !== D.body && t === "HEADER")) return;
      if (e.hasAttribute("data-wall")) { if (e.getAttribute("data-wall") === "flat") put(e.getBoundingClientRect()); return; }
      if (e !== D.body && (solid(s.backgroundColor) || s.backgroundImage !== "none") && e.offsetHeight > 0) { if (e.offsetWidth < vw * .5 || e.offsetHeight < 90) put(e.getBoundingClientRect(), 1); return; }
      if (/^(IMG|CANVAS|SVG|VIDEO|IFRAME|INPUT|SELECT|TEXTAREA|TABLE)$/i.test(t)) { put(e.getBoundingClientRect()); return; }
      for (var c = e.firstChild; c; c = c.nextSibling) if (c.nodeType === 3 && c.nodeValue.trim()) { rg.selectNodeContents(e); put(rg.getBoundingClientRect()); return; }
      for (c = e.firstElementChild; c; c = c.nextElementSibling) walk(c);
    }
    walk(D.body); edges = [];
    if (at) { var a = D.querySelectorAll(at); for (var i = 1; i < walls.length && i <= a.length; i++) edges.push((a[i - 1].getBoundingClientRect().top + sy) * PAR + vh * (1 - PAR) / 2); }
  }
  var PAR = still ? 1 : .62, ramp, near;
  var keep = new Float32Array(GX * GY), one = new Float32Array(64);
  function pass(g, r, step, len, rows, low) { for (var j = 0, i, k, b; j < rows; j++) { var o = step === 1 ? j * len : j; for (i = 0; i < len; i++) { b = low ? 9 : -9; for (k = Math.max(0, i - r); k <= i + r && k < len; k++) { var v = g[o + k * step]; if (low ? v < b : v > b) b = v; } one[i] = b; } for (i = 0; i < len; i++) g[o + i * step] = one[i]; } }
  function aim(dy) { /* how high the ridges should stand in each cell of a coarse grid */
    ramp = vw < 700 ? 38 : 84; near = vw < 700 ? 8 : 18; var cx = vw / GX, cy = vh / GY, sy = scrollY, i, j, k, n = 0, live = [];
    for (k = 0; k < rects.length; k += 4) if (rects[k + 3] - sy > -140 && rects[k + 1] - sy < vh + 140) live.push(rects[k], rects[k + 1] - sy + Math.min(0, -dy * 3), rects[k + 2], rects[k + 3] - sy + Math.max(0, -dy * 3));
    for (j = 0; j < GY; j++) for (i = 0; i < GX; i++, n++) { var x = (i + .5) * cx, y = (j + .5) * cy, m = 1e6;
      for (k = 0; k < live.length; k += 4) { var a = Math.max(live[k] - x, x - live[k + 2], 0), b = Math.max(live[k + 1] - y, y - live[k + 3], 0), d = a * a + b * b; if (d < m) { m = d; if (!d) break; } }
      m = Math.max(0, Math.min(1, (Math.sqrt(m) - near) / ramp)); goal[n] = m * m * (3 - 2 * m); }
    var w = vw < 700 ? 24 : 36, rx = Math.ceil(w / cx), ry = Math.ceil(w / cy); /* scraps too small to read as wall go flat */
    keep.set(goal); pass(keep, rx, 1, GX, GY, 1); pass(keep, ry, GX, GY, GX, 1); pass(keep, rx, 1, GX, GY, 0); pass(keep, ry, GX, GY, GX, 0); for (n = 0; n < goal.length; n++) if (keep[n] < goal[n]) goal[n] = keep[n];
  }
  function ease(f, dt) { var sink = 1 - Math.exp(-(dt || 33) / 75), rise = 1 - Math.exp(-(dt || 33) / 460); for (var n = 0, d; n < goal.length; n++) { d = goal[n] - now[n]; now[n] += d * (f ? 1 : d < 0 ? sink : rise); bytes[n] = now[n] * 255; } }

  /* ---------- the light, the lamp under the pointer, the ripples ---------- */
  var ptr = { x: -999, y: -999, a: 0, on: 0 }, rip = [], clock = 0, seen = 0, lastY = scrollY, idle = 0, dark = 0, bg = [1, 1, 1];
  function theme() { dark = R.getAttribute("data-theme") === "dark" ? 1 : 0; var m = /(\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(getComputedStyle(R).backgroundColor); bg = m ? [m[1] / 255, m[2] / 255, m[3] / 255] : dark ? [.024, .09, .1] : [1, .992, .96]; }
  function sun() { var p = docH > vh ? scrollY / (docH - vh) : 0, a = -2.5 + p * 1.9 + (still ? 0 : Math.sin(clock * .11) * .45); return [Math.cos(a) * .8, Math.sin(a) * .8, .6]; }
  function ripple(x, y) { rip.push([x, y, clock]); if (rip.length > 2) rip.shift(); idle = 0; }
  window.SAANOWALL.ripple = ripple;

  var PAL = [[24, 32, 29], [255, 252, 240], [0, 161, 222], [250, 210, 1], [32, 96, 61], [0, 84, 130]];

  /* ---------- with the graphics chip ---------- */
  var VS = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  var FS = ["precision highp float;",
    "uniform vec2 res,off;uniform float px,t,dark,edge;uniform vec3 sun,bg,ptr;uniform sampler2D grid;uniform vec4 A0,A1,A2,B0,B1,B2,r0,r1;uniform float Aq[5],Bq[5];uniform vec3 pal[6];",
    "vec2 o,g;float c;",
    "float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}",
    "float md(float a,float b){return a-b*floor(a/b);}",
    "void motif(float m,vec2 p,float P,float N){",
    " if(m<.5){float u=fract(p.x/(N*P*4.)),t=u<.5?u*4.-1.:3.-u*4.;o=vec2((p.y+t*N*P*1.2)/P*.6402,p.x);g=vec2(u<.5?.7682:-.7682,.6402);c=0.;}",
    " else if(m<1.5){float b=N*P*1.302,a=b*1.2;vec2 i=floor(p/(2.*vec2(a,b))),q=p/vec2(a,b)-2.*i-1.,s=vec2(q.x<0.?-1.:1.,q.y<0.?-1.:1.);float d=abs(q.x)+abs(q.y);float h=hash(i);if(d>1.){d=2.-d;h=hash(i+(s+1.)*.5+vec2(9.,0.));q-=s;s=-s;}o=vec2(d*N,atan(q.y,q.x+1e-5)*N*P*.7);g=s*vec2(.64,.768);c=floor(h*3.)*2.;}",
    " else if(m<2.5){float L=N*P/.2887;vec2 q=vec2(p.x/L-p.y/(L*1.73205),p.y*1.1547/L),i=floor(q);q-=i;float s=1.;if(q.x+q.y>=1.){q=1.-q;s=-1.;}float e=1.-q.x-q.y,k=min(min(q.x,q.y),e);o=vec2(k*L*.866/P,p.x+p.y*.3);g=k==q.y?vec2(0.,s):vec2(k==q.x?.866*s:-.866*s,-.5*s);c=(s>0.?0.:1.)+floor(hash(i)*2.)*2.;}",
    " else if(m<3.5){float C=N*P*2.;vec2 i=floor(p/C),q=p-(i+.5)*C;float r=length(q)+.001,th=atan(q.y,q.x+1e-5)/6.2831853,od=md(i.x+i.y,2.);if(r<(N-.5)*P){o=vec2(r/P-2.*th*(od>.5?1.:-1.)+2.,r*r/P*.5);g=q/r;c=100.+od+floor(hash(i)*2.)*2.;}else{o=vec2((C-abs(q.x)-abs(q.y))*.7071/P,q.x);g=vec2(q.x<0.?.7071:-.7071,q.y<0.?.7071:-.7071);c=1.;}}",
    " else if(m<4.5){vec2 u=vec2(p.x+p.y,p.y-p.x)*.70711,i=floor(u/(N*P));if(md(i.x+i.y,2.)>.5){o=vec2(u.y/P-i.y*N,u.x);g=vec2(-.7071,.7071);c=200.+md(i.y,2.)*2.;}else{o=vec2(u.x/P-i.x*N,u.y);g=vec2(.7071);c=201.+md(i.x,2.)*2.;}}",
    " else{float C=N*P*2.;vec2 i=floor(p/C),q=p-(i+.5)*C;float od=md(i.x+i.y,2.),k;if(abs(q.x)>abs(q.y)){k=q.x>0.?0.:2.;o=vec2(abs(q.x)/P,q.y);g=vec2(q.x>0.?1.:-1.,0.);}else{k=q.y>0.?1.:3.;o=vec2(abs(q.y)/P,q.x);g=vec2(0.,q.y>0.?1.:-1.);}c=300.+(od>.5?k:3.-k)+(floor(hash(i)*2.)*2.+od)*4.;}}",
    /* S0: motif, P, N, bw · S1: turn, R1, R2, m2 · S2: N2, ox, oy, colours */
    "void field(vec4 S0,vec4 S1,vec4 S2,vec2 p){float P=S0.y,w=(sin(p.x*.021+p.y*.013)+sin(p.x*.011-p.y*.027+1.7))*P*.05;p+=vec2(w,-w);if(S1.x>.5)p=p.yx;",
    " if(S1.z<1.)motif(S0.x,p,P,S0.z);else{float R=S1.y+S1.z,k=floor(p.y/R),v=p.y-k*R,e=P*3.;if(v<S1.y){motif(S0.x,vec2(p.x,v),P,S0.z);if(c<100.)c+=k;}else{v-=S1.y;if(v<e||v>S1.z-e){o=vec2(v<e?v/P:(S1.z-v)/P,p.x);g=vec2(0.,v<e?1.:-1.);c=1.;}else{motif(S1.w,vec2(p.x,v-e),P,S2.x);if(c<100.)c+=2.;}}}if(S1.x>.5)g=g.yx;}",
    "float slot(float n,float c,float bw,float q){if(c>=300.){c-=300.;return md(md(n+c,4.)+floor(c/4.),q);}if(c>=200.)return md(c-200.,q);if(c>=100.)return md(md(n,2.)+c-100.,q);return md(floor(n/bw)+c,q);}",
    "float ring(vec4 r,vec2 p){float a=t-r.z;if(r.w<.5||a>2.2)return 0.;float d=(length(p-r.xy)-a*620.)/70.;return exp(-d*d)*(1.-a/2.2);}",
    "void main(){vec2 s=vec2(gl_FragCoord.x,res.y-gl_FragCoord.y)/px,p=s+off;float up=texture2D(grid,vec2(s.x/(res.x/px),s.y/(res.y/px))).r;",
    " bool two=p.y>edge+abs(md(p.x,72.)-36.)*.9;float P,bw,q;",
    " if(two){field(B0,B1,B2,p+B2.yz);P=B0.y;bw=B0.w;q=B2.w;}else{field(A0,A1,A2,p+A2.yz);P=A0.y;bw=A0.w;q=A2.w;}",
    " float n=floor(o.x),k=2.*(o.x-n)-1.,i=slot(n,c,bw,q),z=0.;for(int j=0;j<5;j++)if(float(j)<=i)z=two?Bq[j]:Aq[j];vec3 col=pal[0];for(int j=1;j<6;j++)if(float(j)<=z+.1)col=pal[j];",
    " float wv=ring(r0,s)+ring(r1,s),h=clamp(up*(1.+wv*.35)+wv*.55*step(.02,up),0.,1.4),sl=k*.9*min(h,1.05);",
    " vec3 N=vec3(sl*g,sqrt(max(.05,1.-sl*sl)));float d=max(0.,dot(N,sun));",
    " vec3 pl=vec3(ptr.xy-s,95.);float pd=length(pl),lamp=ptr.z*max(0.,dot(N,pl/pd))*exp(-pd*pd/52000.);",
    " float ed=1.-pow(abs(k),8.)*.5*min(h,1.),gr=.97+.06*hash(floor(s*1.7));",
    " float id=hash(vec2(n+c*3.,floor(c)+7.)),run=fract(o.y/(520.+id*260.)-t*(.1+.16*id)+id*5.),call=id>.72?pow(run,26.)*smoothstep(1.,.97,run)*(1.-k*k)*h:0.;",
    " vec3 lit=col*mix(.52+.62*d,.2+.42*d,dark)*ed*gr*vec3(1.02,1.,.97)+pow(d,18.)*mix(.14,.1,dark);",
    " lit+=(col*.55+vec3(.16,.13,.04))*lamp*mix(.5,1.5,dark)+wv*vec3(.16,.14,.04)*h;",
    " lit=mix(lit,mix(vec3(1.,.97,.72),vec3(1.,.9,.45),dark),clamp(call*1.5,0.,.95));",
    " float rag=up+(hash(vec2(n*1.7,floor(c)+3.))-.5)*.34*step(up,.98);gl_FragColor=vec4(mix(bg,lit,smoothstep(.34,.6,rag)),1.);}"].join("\n");

  function pack(S, u) { return { a: [S.m, S.P, S.N, S.bw], b: [S.turn, S.R1, S.R2, S.m2], c: [S.N2, S.ox, S.oy, S.seq.length], q: S.seq.concat([0, 0, 0, 0, 0]).slice(0, 5) }; }
  function which() { /* the one or two walls in view */
    var y = scrollY * PAR, i = 0; while (i < edges.length && edges[i] < y - 40) i++; return [i, Math.min(i + 1, walls.length - 1), i < edges.length ? edges[i] : 1e9]; }

  function chip() {
    var gl = cv.getContext("webgl", { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: "low-power", preserveDrawingBuffer: false }); if (!gl) return null;
    function sh(k, s) { var x = gl.createShader(k); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(x)); return x; }
    var pr = gl.createProgram(), U = {}; gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error("link");
    gl.useProgram(pr); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); var l = gl.getAttribLocation(pr, "p"); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    "res off px t dark edge sun bg ptr grid A0 A1 A2 B0 B1 B2 r0 r1 Aq Bq pal".split(" ").forEach(function (n) { U[n] = gl.getUniformLocation(pr, /q$|^pal/.test(n) ? n + "[0]" : n); });
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture()); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(function (a) { gl.texParameteri(gl.TEXTURE_2D, a[0], a[1]); });
    var flat = []; PAL.forEach(function (c) { flat.push(c[0] / 255, c[1] / 255, c[2] / 255); }); gl.uniform3fv(U.pal, flat);
    var scale = Math.min(devicePixelRatio || 1, small ? 1.6 : 1.5);
    return { gap: 30, slower: function () { if (scale > .75) { scale *= .8; this.size(); return true; } return false; },
      size: function () { var w = cv.clientWidth || innerWidth, h = cv.clientHeight || innerHeight, s = Math.min(scale, Math.sqrt(2.4e6 / (w * h))); cv.width = Math.round(w * s); cv.height = Math.round(h * s); this.px = s; gl.viewport(0, 0, cv.width, cv.height); },
      draw: function () {
        var w = which(), a = pack(walls[w[0]]), b = pack(walls[w[1]]);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, GX, GY, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, bytes);
        gl.uniform2f(U.res, cv.width, cv.height); gl.uniform1f(U.px, this.px); gl.uniform2f(U.off, 0, scrollY * PAR); gl.uniform1f(U.t, clock); gl.uniform1f(U.dark, dark); gl.uniform1f(U.edge, w[2]); gl.uniform3fv(U.sun, sun()); gl.uniform3fv(U.bg, bg); gl.uniform3f(U.ptr, ptr.x, ptr.y, ptr.a);
        gl.uniform4fv(U.A0, a.a); gl.uniform4fv(U.A1, a.b); gl.uniform4fv(U.A2, a.c); gl.uniform1fv(U.Aq, a.q); gl.uniform4fv(U.B0, b.a); gl.uniform4fv(U.B1, b.b); gl.uniform4fv(U.B2, b.c); gl.uniform1fv(U.Bq, b.q);
        [0, 1].forEach(function (i) { var r = rip[i]; gl.uniform4f(U["r" + i], r ? r[0] : 0, r ? r[1] : 0, r ? r[2] : 0, r ? 1 : 0); });
        gl.drawArrays(gl.TRIANGLES, 0, 3); } };
  }

  /* ---------- without it: the same wall worked out in script, coarser and slower ---------- */
  function hand() {
    var g = cv.getContext("2d"), s = .5, w, h, im, d, o = W0.o; if (!g) return null;
    return { gap: 110, slower: function () { if (s > .26) { s *= .75; this.size(); return true; } if (this.gap < 260) { this.gap += 70; return true; } return false; },
      size: function () { w = Math.max(2, Math.round(innerWidth * s)); h = Math.max(2, Math.round((cv.clientHeight || innerHeight) * s)); cv.width = w; cv.height = h; im = g.createImageData(w, h); d = im.data; for (var i = 3; i < d.length; i += 4) d[i] = 255; },
      draw: function () {
        var wh = which(), A = walls[wh[0]], B = walls[wh[1]], L = sun(), oy = scrollY * PAR, x, y, n, q = 0, bgr = bg[0] * 255, bgg = bg[1] * 255, bgb = bg[2] * 255, base = dark ? .2 : .52, gain = dark ? .42 : .62, spec = dark ? 26 : 36, ch = (cv.clientHeight || innerHeight);
        for (y = 0; y < h; y++) { var Y = (y + .5) / s, gy = Math.max(0, Math.min(GY - 1.001, Y / ch * GY - .5)), j = F(gy), fy = gy - j;
          for (x = 0; x < w; x++, q += 4) { var X = (x + .5) / s, gx = Math.max(0, Math.min(GX - 1.001, X / vw * GX - .5)), i = F(gx), fx = gx - i, c = j * GX + i, up = (now[c] * (1 - fx) + now[c + 1] * fx) * (1 - fy) + (now[c + GX] * (1 - fx) + now[c + GX + 1] * fx) * fy;
            if (up < .16) { d[q] = bgr; d[q + 1] = bgg; d[q + 2] = bgb; continue; }
            var py = Y + oy, S = py > wh[2] + Math.abs(X % 72 - 36) * .9 ? B : A; W0.field(S, X + S.ox, py + S.oy);
            var f = o[0]; n = F(f); var k = 2 * (f - n) - 1, col = PAL[W0.tone(S, n, o[4])], wv = 0;
            for (var r = 0; r < rip.length; r++) { var a = clock - rip[r][2]; if (a < 2.2) { var dd = (Math.sqrt((X - rip[r][0]) * (X - rip[r][0]) + (Y - rip[r][1]) * (Y - rip[r][1])) - a * 620) / 70; wv += Math.exp(-dd * dd) * (1 - a / 2.2); } }
            var hh = Math.min(1.4, up * (1 + wv * .35) + wv * .5), sl = k * .9 * Math.min(hh, 1.05), nx = sl * o[2], ny = sl * o[3], nz = Math.sqrt(Math.max(.05, 1 - sl * sl)), df = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]), k2 = k * k, k8 = k2 * k2 * k2 * k2;
            var lum = (base + gain * df) * (1 - k8 * .5 * Math.min(hh, 1)), sp = Math.pow(df, 18) * spec, lm = 0;
            if (ptr.a > .02) { var lx = ptr.x - X, ly = ptr.y - Y, pd = lx * lx + ly * ly + 9025; if (pd < 220000) { var pq = Math.sqrt(pd); lm = ptr.a * Math.max(0, (nx * lx + ny * ly + nz * 95) / pq) * Math.exp(-pd / 52000) * (dark ? 1.5 : .5); } }
            var id = W0.hash(n + o[4] * 3, F(o[4]) + 7), call = 0; if (id > .72 && !still) { var u = o[1] / (520 + id * 260) - clock * (.1 + .16 * id) + id * 5; u -= F(u); if (u > .8) call = Math.min(.95, 1.5 * Math.pow(u, 26) * Math.min(1, (1 - u) / .03) * (1 - k2) * hh); }
            var m = up + (up < .98 ? (W0.hash(n * 1.7, F(o[4]) + 3) - .5) * .34 : 0); m = Math.max(0, Math.min(1, (m - .34) / .26)); m = m * m * (3 - 2 * m);
            var cr = col[0] * lum * 1.02 + sp + (col[0] * .55 + 41) * lm + wv * 41 * hh, cg = col[1] * lum + sp + (col[1] * .55 + 33) * lm + wv * 36 * hh, cb = col[2] * lum * .97 + sp + (col[2] * .55 + 10) * lm + wv * 10 * hh;
            if (call) { cr += (255 - cr) * call; cg += ((dark ? 230 : 247) - cg) * call; cb += ((dark ? 115 : 184) - cb) * call; }
            d[q] = bgr + (cr - bgr) * m; d[q + 1] = bgg + (cg - bgg) * m; d[q + 2] = bgb + (cb - bgb) * m; } }
        g.putImageData(im, 0, 0); } };
  }

  var P = null, last = 0, on = false, slow = 0, cnt = 0;
  function paint() { aim(0); ease(true); P.draw(); }
  function frame(ts) {
    if (!on) return; requestAnimationFrame(frame); var gap = idle > 14 ? Math.max(P.gap, 66) : P.gap, dt = ts - last; if (dt < gap - 4) return; last = ts; if (dt > 400) dt = 33;
    if (P.soft ? 0 : dt > 62 && idle < 14) { if (++slow > 24) { slow = 0; if (!P.slower()) { still = true; on = false; paint(); return; } } } else if (slow) slow -= .5;
    clock += Math.min(dt, 120) / 1000; idle += dt / 1000; var dy = scrollY - lastY; lastY = scrollY; if (dy) idle = 0;
    ptr.a += ((ptr.on && idle < 9 ? 1 : 0) - ptr.a) * .08; if (++cnt % 20 === 0 && (R.scrollHeight !== docH || dirty)) { dirty = 0; scan(); }
    aim(Math.max(-60, Math.min(60, dy))); ease(false, dt); var t0 = performance.now(); P.draw();
    if (P.soft) { var cost = performance.now() - t0; if (cost > 45 || (dt > 170 && idle < 14)) { if (++slow > 6) { slow = 0; if (!P.slower()) { still = true; on = false; paint(); } } } else if (slow) slow -= .25; }
  }
  function go() { var w = !D.hidden && !still; if (w && !on) { on = true; last = performance.now(); requestAnimationFrame(frame); } else if (!w) on = false; }
  function redo() { small = innerWidth < 700; P.size(); scan(); if (still || !on) paint(); }
  function start() {
    D.body.insertBefore(cv, D.body.firstChild); theme();
    try { P = chip(); } catch (e) { P = null; var c2 = cv.cloneNode(); cv.replaceWith(c2); cv = c2; if (window.console) console.warn("wall: " + e.message); }
    if (!P) { P = hand(); if (P) P.soft = 1; } if (!P) return; R.setAttribute("data-wall-on", P.soft ? "script" : "chip");
    redo(); aim(0); for (var i = 0; i < now.length; i++) now[i] = still ? goal[i] : 0; if (still) paint();
    var rz; addEventListener("resize", function () { clearTimeout(rz); rz = setTimeout(redo, 140); }); addEventListener("load", function () { scan(); if (still) paint(); }); if (D.fonts && D.fonts.ready) D.fonts.ready.then(function () { dirty = 1; if (still) { scan(); paint(); } });
    D.addEventListener("visibilitychange", go); new MutationObserver(function () { theme(); if (still) paint(); }).observe(R, { attributes: true, attributeFilter: ["data-theme"] });
    new MutationObserver(function (l) { dirty = 1; if (still) { clearTimeout(rz); rz = setTimeout(function () { scan(); paint(); }, 160); } for (var i = 0; i < l.length; i++) if (l[i].target.id === "report" && l[i].addedNodes.length && !still) { var b = l[i].target.getBoundingClientRect(); ripple(b.left + b.width / 2, Math.max(0, Math.min(innerHeight, b.top))); break; } }).observe(D.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["hidden", "open"] });
    cv.addEventListener("webglcontextlost", function (e) { e.preventDefault(); on = false; }); cv.addEventListener("webglcontextrestored", function () { var c2 = cv.cloneNode(); cv.replaceWith(c2); cv = c2; try { P = chip(); } catch (e) { P = null; } if (!P) { P = hand(); if (P) P.soft = 1; } if (P) { redo(); go(); } });
    if (still) addEventListener("scroll", function () { requestAnimationFrame(paint); }, { passive: true });
    else { addEventListener("pointermove", function (e) { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = 1; idle = 0; }, { passive: true }); D.addEventListener("pointerleave", function () { ptr.on = 0; }); addEventListener("pointerdown", function (e) { ptr.x = e.clientX; ptr.y = e.clientY; ptr.on = 1; ripple(e.clientX, e.clientY); }, { passive: true }); go(); }
  }
  if (D.body) start(); else D.addEventListener("DOMContentLoaded", start);
})();
