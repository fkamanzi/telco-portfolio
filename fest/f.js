/* SAANO season visuals. The page only loads this file until 6 January 2027, Kigali time. */
(function(){
"use strict";
var box=document.getElementById("fest"); if(!box) return;
var n=box.getAttribute("data-s"), D="/fest/", mm=window.matchMedia, still=mm&&mm("(prefers-reduced-motion: reduce)").matches, nc=navigator.connection, W=1680, H=400;
if(nc&&nc.saveData) still=true;
var css="position:absolute;inset:0;width:100%;height:100%;display:block;object-fit:cover";
var im=new Image(); im.alt=""; im.decoding="async"; im.style.cssText=css+";opacity:0;transition:opacity .5s"; im.onload=function(){ im.style.opacity=1; if(!still) go(); }; im.src=D+n+(still?"":"-b")+".webp"; box.appendChild(im);
var pi2=6.28318, fr=function(x){ return x-Math.floor(x); }, sm=function(a,b,x){ x=Math.max(0,Math.min(1,(x-a)/(b-a))); return x*x*(3-2*x); };
function along(q,x){ x*=q.length-1; var i=Math.min(q.length-2,Math.floor(x)),f=x-i,a=q[Math.max(0,i-1)],b=q[i],c=q[i+1],d=q[Math.min(q.length-1,i+2)]; return [0,1].map(function(k){ return .5*(2*b[k]+(-a[k]+c[k])*f+(2*a[k]-5*b[k]+4*c[k]-d[k])*f*f+(-a[k]+3*b[k]-3*c[k]+d[k])*f*f*f); }); }
function pose(s,t){ var o={x:0,y:0,r:0,sx:1,sy:1,a:1}, x, w=pi2*t/s.p+s.f, q;
  switch(s.k){
    case "swing": o.r=s.a*(Math.sin(w)+.25*Math.sin(w*2.3+1)); break;
    case "bob": o.y=s.a*Math.sin(w); break;
    case "slide": o.x=s.a*Math.sin(w); break;
    case "spin": o.r=(s.a<0?-1:1)*pi2*t/s.p; break;
    case "tick": x=t/s.p; o.r=s.a*(Math.floor(x)+sm(0,Math.min(1,.5/s.p),fr(x))); break;
    case "pulse": x=fr(t/s.p); q=s.a*(Math.exp(-Math.pow((x-.12)*14,2))+.6*Math.exp(-Math.pow((x-.34)*14,2))); o.sx=o.sy=1+q; break;
    case "hop": x=fr(t/s.p-s.f); if(x<.13){ q=x/.13; o.y=-s.a*4*q*(1-q); } else if(x<.2){ q=Math.sin((x-.13)/.07*3.14)*.05; o.sy=1-q; o.sx=1+q; } break;
    case "grow": x=fr(t/s.p); q=sm(s.f,s.f+.1,x)*(1-sm(.94,1,x)); o.sy=.04+.96*q+.05*Math.sin(sm(s.f,s.f+.16,x)*3.14); o.a=Math.min(1,q*6); break;
    case "press": x=fr((t+s.f)/s.p); q=x<.12?1-sm(0,.12,x):x>.88?sm(.88,1,x):0; o.sx=o.sy=1+s.a*q; o.a=1-.85*q; if(x>.12&&x<.2){ q=Math.sin((x-.12)/.08*3.14)*.06; o.sx=o.sy=1-q; } break;
    case "drive": x=fr(t/s.p+.1); if(x<.24){ q=1-x/.24; o.x=-s.a*q*q; } else if(x>.76){ q=(x-.76)/.24; o.x=s.a*q*q; } o.y=x<.24||x>.76?1.2*Math.sin(t*21):.5*Math.sin(t*28); break;
    case "path": case "belt": case "drip": x=fr(t/s.p+s.f); q=along(s.t,s.k==="path"?x*.25+.75*sm(0,1,x):s.k==="drip"?x*x:x); o.x=q[0]-s.px; o.y=q[1]-s.py; o.a=sm(0,.09,x)*(1-sm(.9,1,x)); break;
  } return o; }
function fail(){ im.onload=null; im.src=D+n+".webp"; }
function load(u,cb){ var i=new Image(); i.onload=function(){ cb(i); }; i.onerror=fail; i.src=u; }
function go(){
  im.onload=null;
  var cv=document.createElement("canvas"), g=null; try{ g=cv.getContext("webgl",{alpha:false,antialias:false,powerPreference:"low-power"}); }catch(e){} if(g&&g.isContextLost()) g=null; if(!g) cv=document.createElement("canvas");
  var X=new XMLHttpRequest(); X.open("GET",D+n+".json"); X.onerror=fail; X.onload=function(){ var J; try{ J=JSON.parse(X.responseText); }catch(e){ return fail(); }
    var need=J[2].length?3:2, got={}, c=0; function ok(k){ return function(i){ got[k]=i; if(++c===need) (g?run:flat)(J,got); }; }
    load(D+n+"-a.webp",ok("a")); load(D+n+"-m.webp",ok("m")); if(need===3) load(D+n+"-s.webp",ok("s")); }; X.send();
  function stage(size,draw,lo){
    cv.style.cssText=css; cv.setAttribute("aria-hidden","true"); box.appendChild(cv); size();
    var clock=0,last=0,vis=true,play=true,low=lo||(box.clientWidth<700?.03:.015);
    var bt=document.createElement("button"); bt.type="button"; bt.setAttribute("aria-label","Pause the animation"); bt.style.cssText="position:absolute;right:8px;bottom:8px;width:30px;height:30px;border:0;border-radius:50%;background:rgba(6,12,24,.55);color:#fff;padding:0;cursor:pointer;display:grid;place-items:center";
    var ic=["M4 2h3v10H4zM9 2h3v10H9z","M5 2l8 5-8 5z"]; function icon(i){ bt.innerHTML='<svg width="14" height="14" viewBox="0 0 16 14" aria-hidden="true"><path fill="currentColor" d="'+ic[i]+'"/></svg>'; } icon(0);
    bt.onclick=function(){ play=!play; icon(play?0:1); bt.setAttribute("aria-label",play?"Pause the animation":"Play the animation"); }; box.appendChild(bt);
    cv.addEventListener("webglcontextlost",function(){ play=false; cv.remove(); bt.remove(); fail(); });
    if(window.IntersectionObserver) new IntersectionObserver(function(e){ vis=e[e.length-1].isIntersecting; }).observe(box);
    if(window.ResizeObserver) new ResizeObserver(function(){ size(); draw(clock); }).observe(box); else addEventListener("resize",function(){ size(); draw(clock); });
    (function loop(ts){ requestAnimationFrame(loop); if(!ts||!vis||!play||document.hidden){ last=ts||0; return; } var d=(ts-last)/1000; if(d<low) return; last=ts; clock+=Math.min(d,.12); draw(clock); })();
    draw(0);
  }
  /* devices without WebGL: the same lights and moves on a plain canvas */
  function flat(J,I){
    var AW=J[0],AH=J[1],S=J[2],x=cv.getContext("2d"),mw=420,mh=100,mc=document.createElement("canvas"),lc=document.createElement("canvas"),q,md,mp,cw,ch,f; if(!x) return fail();
    mc.width=mw; mc.height=150; q=mc.getContext("2d"); q.drawImage(I.m,0,0); mp=q.getImageData(0,0,mw,mh).data; mc.height=mh; md=q.createImageData(mw,mh); lc.width=840; lc.height=200; var l=lc.getContext("2d");
    function size(){ var w=box.clientWidth,h=box.clientHeight,d=Math.min(window.devicePixelRatio||1,1.5); if(!w||!h) return; cw=cv.width=Math.round(w*d); ch=cv.height=Math.round(h*d); f=Math.max(cw/W,ch/H); }
    var h1=function(v){ return fr(Math.sin(v*12.9898)*43758.5453); };
    function kk(b,u,q,t){ var y=b>>4,c=(b&15)/15,k=.9,v; switch(y){ case 0: k=.93+.07*Math.sin(t*.9+q*30); break; case 1: v=fr(t*.2-u); k=.36+.86*Math.exp(-v*4.6)+.12*Math.sin(t*2+q*40); break; case 2: k=.34+.8*Math.pow(.5+.5*Math.sin(t*1.5+q*44),3); break; case 3: k=.86+.13*Math.sin(t*8+q*9)+.09*Math.sin(t*14.7+q*25); break; case 4: k=.6+.42*Math.sin(t*.55+q*31); break; case 5: k=.62+.46*Math.sin(t*.45+q*50); break; case 6: k=.12+.95*(h1(Math.floor(t*2.6+q*10)+q*97)>=.36?1:0); break; case 7: v=fr(t*.8+q); k=.06+1.1*sm(.42,.5,v)*(1-sm(.92,1,v)); break; case 8: v=fr(t/9); k=.08+.96*sm(u-.02,u+.05,v*1.5-.04)*(1-sm(.94,1,v)); break; case 9: v=t%9; k=.05+(.95+.12*Math.sin(t*13))*Math.exp(-v*.42)*sm(0,.25,v); break; case 10: v=(fr(t*.15)*1.5-.25-u)*6; k=.5+.65*Math.exp(-v*v); break; case 11: k=.12+Math.exp(-fr(t*.55-u)*2.6); break; default: v=fr(t/7); k=1-(.55+.4*(h1(Math.floor(t*17))>=.4?1:0))*sm(.5,.54,v)*(1-sm(.72,.76,v))+.05*Math.sin(t*5); } k=Math.max(0,Math.min(1,k)); c=sm(0,.45,c); return .78+(k-.78)*c; }
    function draw(t){ var i,n=mw*mh,d=md.data,k=0,p=-1; for(i=0;i<n;i++){ var j=i*4,z=mp[j]<<16|mp[j+1]<<8|mp[j+2]; if(z!==p){ k=255*(1-kk(mp[j+2],mp[j]/255,mp[j+1]/255,t)); p=z; } d[j+3]=k; } q.putImageData(md,0,0);
      l.globalCompositeOperation="copy"; l.drawImage(mc,0,0,840,200); l.globalCompositeOperation="source-in"; l.drawImage(I.a,0,0,840,200);
      x.setTransform(f,0,0,f,(cw-W*f)/2,(ch-H*f)/2); x.globalAlpha=1; x.drawImage(im,0,0,W,H); x.drawImage(lc,0,0,W,H);
      S.forEach(function(s){ var o=pose(s,t); if(o.a<.01) return; function put(flip){ x.save(); if(s.c!==undefined){ x.beginPath(); x.rect(0,-99,W,s.c+99); x.clip(); } if(flip){ x.translate(0,2*s.r); x.scale(1,-1); } x.globalAlpha=o.a*(flip?.13:1); x.translate(s.px+o.x,s.py+o.y); x.rotate(o.r); x.scale(o.sx,o.sy); x.drawImage(I.s,s.u[0],s.u[1],s.u[2],s.u[3],s.x-s.px,s.y-s.py,s.w,s.h); x.restore(); } if(s.r!==undefined) put(1); put(0); }); }
    stage(size,draw,.04);
  }
  function run(J,I){
    var AW=J[0],AH=J[1],S=J[2];
    var V="attribute vec2 p;varying vec2 v;uniform vec4 c;void main(){v=c.xy+(p*vec2(.5,-.5)+.5)*c.zw;gl_Position=vec4(p,0.,1.);}";
    var F="precision highp float;varying vec2 v;uniform sampler2D B,A,M;uniform float t;"+
    "float h(float x){return fract(sin(x*12.9898)*43758.5453);}"+
    "float kk(vec4 m){float b=floor(m.b*255.+.5),y=floor(b/16.),c=(b-y*16.)/15.,u=m.r,q=m.g,k=.9,x;"+
    "if(y<.5)k=.93+.07*sin(t*.9+q*30.);"+
    "else if(y<1.5){x=fract(t*.2-u);k=.36+.86*exp(-x*4.6)+.12*sin(t*2.+q*40.);}"+
    "else if(y<2.5)k=.34+.8*pow(.5+.5*sin(t*1.5+q*44.),3.);"+
    "else if(y<3.5)k=.86+.13*sin(t*8.+q*9.)+.09*sin(t*14.7+q*25.);"+
    "else if(y<4.5)k=.6+.42*sin(t*.55+q*31.);"+
    "else if(y<5.5)k=.62+.46*sin(t*.45+q*50.);"+
    "else if(y<6.5)k=.12+.95*step(.36,h(floor(t*2.6+q*10.)+q*97.));"+
    "else if(y<7.5)k=.06+1.1*smoothstep(.42,.5,fract(t*.8+q))*(1.-smoothstep(.92,1.,fract(t*.8+q)));"+
    "else if(y<8.5){x=fract(t/9.);k=.08+.96*smoothstep(u-.02,u+.05,x*1.5-.04)*(1.-smoothstep(.94,1.,x));}"+
    "else if(y<9.5){x=mod(t,9.);k=.05+(.95+.12*sin(t*13.))*exp(-x*.42)*smoothstep(0.,.25,x);}"+
    "else if(y<10.5){x=(fract(t*.15)*1.5-.25-u)*6.;k=.5+.65*exp(-x*x);}"+
    "else if(y<11.5)k=.12+1.*exp(-fract(t*.55-u)*2.6);"+
    "else {x=fract(t/7.);k=1.-(.55+.4*step(.4,h(floor(t*17.))))*smoothstep(.5,.54,x)*(1.-smoothstep(.72,.76,x))+.05*sin(t*5.);}"+
    "return mix(.78,clamp(k,0.,1.22),smoothstep(0.,.45,c));}"+
    "vec4 mp(vec2 i){return texture2D(M,(clamp(i,vec2(0.),vec2(419.,99.))+.5)/vec2(420.,150.));}"+
    "float K(vec2 u){vec2 p=u*vec2(420.,100.)-.5,i=floor(p),f=p-i;return mix(mix(kk(mp(i)),kk(mp(i+vec2(1.,0.))),f.x),mix(kk(mp(i+vec2(0.,1.))),kk(mp(i+1.)),f.x),f.y);}"+
    "float z0(vec2 i){return texture2D(M,(clamp(i,vec2(0.),vec2(209.,49.))+vec2(.5,100.5))/vec2(420.,150.)).r;}"+
    "float z(vec2 u){vec2 p=u*vec2(210.,50.)-.5,i=floor(p),f=p-i;return mix(mix(z0(i),z0(i+vec2(1.,0.)),f.x),mix(z0(i+vec2(0.,1.)),z0(i+1.),f.x),f.y);}"+
    "void main(){vec2 u=v+max(z(v)-.52,0.)*vec2(sin(t*.31)*.028,sin(t*.23)*.022);"+
    "vec3 a=texture2D(A,u).rgb,b=texture2D(B,u).rgb;gl_FragColor=vec4(clamp(a+(b-a)*K(u),0.,1.),1.);}";
    var V2="attribute vec2 p;uniform vec4 q,w,c;uniform vec3 r;uniform vec2 o;varying vec2 v;void main(){v=w.xy+p*w.zw;vec2 x=q.xy+p*q.zw-o;x=vec2(x.x*r.y,x.y*r.z);float a=cos(r.x),b=sin(r.x);x=vec2(x.x*a-x.y*b,x.x*b+x.y*a)+o;x=(x/vec2(1680.,400.)-c.xy)/c.zw;gl_Position=vec4(x.x*2.-1.,1.-x.y*2.,0.,1.);}";
    var F2="precision mediump float;varying vec2 v;uniform sampler2D T;uniform float a;void main(){gl_FragColor=texture2D(T,v)*a;}";
    function prog(v,f){ var p=g.createProgram(); [[g.VERTEX_SHADER,v],[g.FRAGMENT_SHADER,f]].forEach(function(q){ var s=g.createShader(q[0]); g.shaderSource(s,q[1]); g.compileShader(s); if(!g.getShaderParameter(s,g.COMPILE_STATUS)&&window.console) console.log(g.getShaderInfoLog(s)); g.attachShader(p,s); }); g.bindAttribLocation(p,0,"p"); g.linkProgram(p); return g.getProgramParameter(p,g.LINK_STATUS)?p:null; }
    function tex(i,near,pre){ var x=g.createTexture(); g.bindTexture(g.TEXTURE_2D,x); g.pixelStorei(g.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!!pre); g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL,0); g.texImage2D(g.TEXTURE_2D,0,g.RGBA,g.RGBA,g.UNSIGNED_BYTE,i); var f=near?g.NEAREST:g.LINEAR; g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MIN_FILTER,f); g.texParameteri(g.TEXTURE_2D,g.TEXTURE_MAG_FILTER,f); g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_S,g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D,g.TEXTURE_WRAP_T,g.CLAMP_TO_EDGE); return x; }
    var P1=prog(V,F), P2=prog(V2,F2); if(!P1||!P2) return fail();
    var U=function(p,k){ return g.getUniformLocation(p,k); }, u1={c:U(P1,"c"),t:U(P1,"t")}, u2={q:U(P2,"q"),w:U(P2,"w"),c:U(P2,"c"),r:U(P2,"r"),o:U(P2,"o"),a:U(P2,"a")};
    g.useProgram(P1); g.uniform1i(U(P1,"B"),0); g.uniform1i(U(P1,"A"),1); g.uniform1i(U(P1,"M"),2);
    var tB=tex(im),tA=tex(I.a),tM=tex(I.m,1),tS=I.s&&tex(I.s,0,1);
    var b1=g.createBuffer(), b2=g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER,b1); g.bufferData(g.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,1,1]),g.STATIC_DRAW); g.bindBuffer(g.ARRAY_BUFFER,b2); g.bufferData(g.ARRAY_BUFFER,new Float32Array([0,0,1,0,0,1,1,1]),g.STATIC_DRAW); g.enableVertexAttribArray(0);
    g.blendFunc(g.ONE,g.ONE_MINUS_SRC_ALPHA);
    var cf=[0,0,1,1], cw,ch;
    function size(){ var w=box.clientWidth,h=box.clientHeight,d=Math.min(window.devicePixelRatio||1,2); if(!w||!h) return; cw=Math.min(1680,Math.round(w*d)); ch=Math.round(cw*h/w); cv.width=cw; cv.height=ch; var r=w/h,R=W/H; cf=r<R?[(1-r/R)/2,0,r/R,1]:[0,(1-R/r)/2,1,R/r]; g.viewport(0,0,cw,ch); }
    function quad(s,o,flip,al){ var y=s.y+o.y, oy=s.py+o.y; g.uniform4f(u2.q,s.x+o.x,y,s.w,s.h); g.uniform2f(u2.o,s.px+o.x,oy); g.uniform4f(u2.w,s.u[0]/AW,s.u[1]/AH,s.u[2]/AW,s.u[3]/AH); 
      if(flip){ var ry=2*s.r-y; g.uniform4f(u2.q,s.x+o.x,ry,s.w,-s.h); g.uniform2f(u2.o,s.px+o.x,2*s.r-oy); }
      g.uniform3f(u2.r,flip?-o.r:o.r,o.sx,o.sy); g.uniform1f(u2.a,o.a*al); g.drawArrays(g.TRIANGLE_STRIP,0,4); }
    function draw(t){
      g.disable(g.BLEND); g.useProgram(P1); g.activeTexture(g.TEXTURE2); g.bindTexture(g.TEXTURE_2D,tM); g.activeTexture(g.TEXTURE1); g.bindTexture(g.TEXTURE_2D,tA); g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D,tB);
      g.uniform4fv(u1.c,cf); g.uniform1f(u1.t,t); g.bindBuffer(g.ARRAY_BUFFER,b1); g.vertexAttribPointer(0,2,g.FLOAT,false,0,0); g.drawArrays(g.TRIANGLE_STRIP,0,4);
      if(!tS) return; g.enable(g.BLEND); g.useProgram(P2); g.bindTexture(g.TEXTURE_2D,tS); g.uniform4fv(u2.c,cf); g.bindBuffer(g.ARRAY_BUFFER,b2); g.vertexAttribPointer(0,2,g.FLOAT,false,0,0);
      S.forEach(function(s){ var o=pose(s,t); if(o.a<.01) return; if(s.r!==undefined) quad(s,o,1,.13);
        if(s.c!==undefined){ g.enable(g.SCISSOR_TEST); var y=(s.c/H-cf[1])/cf[3]*ch; g.scissor(0,Math.max(0,Math.round(ch-y)),cw,ch); } quad(s,o,0,1); if(s.c!==undefined) g.disable(g.SCISSOR_TEST); }); }
    stage(size,draw);
  }
}
})();
