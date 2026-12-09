"use strict";
const $ = id => document.getElementById(id);
// Every load starts at the title: the browser doesn't restore the old scroll position, and in-page links
// ("Scroll to learn more", the logo, "Back to the globe") scroll without putting #rise etc. in the address,
// which would make a reload jump straight to that section.
if("scrollRestoration" in window.history)window.history.scrollRestoration="manual";
if(location.hash){
  // Opened at an old #section: drop it, and undo the browser's jump to it, which happens on load.
  window.history.replaceState(null,"",location.pathname+location.search);
  const top=()=>window.scrollTo(0,0);
  addEventListener("load",()=>{top();requestAnimationFrame(top)},{once:true});
}
window.scrollTo(0,0);
document.addEventListener("click",e=>{
  const link=e.target.closest('a[href^="#"]');
  if(!link||e.defaultPrevented||e.button||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
  const target=document.getElementById(link.getAttribute("href").slice(1));
  if(!target)return;
  e.preventDefault();
  if(window.lenis)window.lenis.scrollTo(target);
  else target.scrollIntoView();
});
let tempUnit = "C";
// Every temperature on the page is a change, so °F is ×9/5 with no +32 (1°C of warming is 1.8°F).
const temp = v => tempUnit === "C" ? v : v * 9 / 5;
// deg: a size with no sign ("0.50°C"); fmt: a signed change ("+1.5°C"). digits defaults to one decimal;
// the mean card and the global means use two, so the card cannot read "0.0 to go" before it is on target.
const deg = (v, digits = 1) => temp(v).toFixed(digits) + "°" + tempUnit;
const fmt = (v, digits = 1) => (v >= 0 ? "+" : "−") + deg(Math.abs(v), digits);
const cols = 72, rows = 36, size = rows * cols;
const seasons = ["DJF", "MAM", "JJA", "SON"];
const months = ["Dec–Feb", "Mar–May", "Jun–Aug", "Sep–Nov"];
const fields = CLIMATE.fields, land = WORLD.land;
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
const clamp = (x,a,b) => Math.min(b,Math.max(a,x));
const latAt = i => 87.5 - 5 * Math.floor(i / cols);
const lonAt = i => -177.5 + 5 * (i % cols);
function cell(lon,lat){
  const col = Math.floor(((lon + 180) % 360 + 360) % 360 / 5);
  return col + cols * clamp(Math.floor((90-lat)/5),0,rows-1);
}
const area = Float64Array.from({length:size},(_,i)=>Math.cos(latAt(i)*Math.PI/180));
const totalArea = d3.sum(area);
const avg = arr => d3.sum(arr,(v,i)=>v*area[i])/totalArea;
const staticTemps=new Map();
// Static page text: "2°C" becomes "3.6°F" and back. Any sign stays as written ("+2°C" → "+3.6°F", "2°C" → "3.6°F").
// The unit switch and the legend are skipped; the legend is redrawn by drawLegend.
function convertStaticTemps(){
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode:node=>node.parentElement.closest("#unitToggle,.ramp,#riseChart")?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
  let node;
  while(node=walker.nextNode()){
    if(!staticTemps.has(node))staticTemps.set(node,node.textContent);
    const text=staticTemps.get(node);
    node.textContent=tempUnit==="C"?text:text.replace(/(\d+(?:\.\d+)?)°C/g,(_,v)=>+(v*9/5).toFixed(1)+"°F");
  }
}
// The color scale is set in °C (ticks 0–8); in °F the same ticks are labelled with their converted values.
function drawLegend(){
  const ticks=document.querySelectorAll(".ramp span");
  // Ticks sit under the palette stops (−2 to 8°C, evenly spaced); the last one reads "8+ °C".
  [-2,0,2,4,6,8].forEach((v,k)=>{
    ticks[k].textContent=(v<0?"−":"")+Math.abs(+temp(v).toFixed(1))+(k===5?"+ °"+tempUnit:"");
    ticks[k].style.left=k/5*100+"%";
  });
  document.querySelector(".legend").dataset.unit=tempUnit;
}
drawLegend();
$("unitToggle").onclick=()=>{ 
  tempUnit=tempUnit==="C"?"F":"C"; 
  $("unitToggle").setAttribute("aria-pressed",tempUnit==="F"); 
  $("unitToggle").setAttribute("aria-label",tempUnit==="C"?"Switch to Fahrenheit":"Switch to Celsius"); 
  convertStaticTemps(); drawLegend(); 
  $("actualMean").textContent=fmt(modelMean,2); $("globalMean").textContent=fmt(targetWarming,2); drawRiseAxes(); drawRise(riseP); styleRing(); updateRegionStep(); drawWorld(); if(picked&&revealed)showPin(); 
  if(revealed)setLeft(leftMode);
  if(revealed&&!skipped){ showScore(Math.round(accuracy(paint)),Math.round(accuracy(uniform))); } 
  if(exploreReady){ showExplore(exploreRegion,exploreHome); writeExploreSteps(); } 
};
function coordinates(i){return Math.abs(latAt(i))+"°"+(latAt(i)>=0?"N":"S")+", "+Math.abs(lonAt(i))+"°"+(lonAt(i)>=0?"E":"W")}
const palette = d3.scaleLinear().domain([-2,0,2,4,6,8]).range(["#77aabc","#f6e9cb","#f8b490","#ed805e","#ab414e","#592944"]).clamp(true);
const rgb = Array.from({length:1001},(_,i)=>d3.rgb(palette(i/100-2)));
const color = v => rgb[clamp(Math.round((v+2)*100),0,1000)];
const modelMean=avg(fields.annual);
$("actualMean").textContent=fmt(modelMean,2);
const targetWarming = 2;
$("globalMean").textContent=fmt(targetWarming,2);
const meanScale=3;  // the mean bar runs from 0 to +3°C
// Painting limits. Below 0 is cooling (drawn in blue), so readers can predict that a place will cool;
// −2°C is where the color scale reaches full blue.
const paintMin=-2,paintMax=12;
document.querySelector(".mean-goal").style.left=targetWarming/meanScale*100+"%";
const startingWarming = 1.5;
const uniform = new Float64Array(size).fill(targetWarming);
// skipped: the reader revealed the models without painting a prediction.
let skipped=false;
let paint=new Float64Array(size).fill(startingWarming), brush=1, revealed=false, fraction=.5, drawGesture=null, history=[];
let pin=[-117.24,32.88], picked=false;
const graticule=d3.geoGraticule().step([30,30])();
function line(ctx,projection,geo,stroke,width=.8,fill=null){
  ctx.beginPath();d3.geoPath(projection,ctx)(geo);
  if(fill){ctx.fillStyle=fill;ctx.fill()}
  if(stroke){ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke()}
}
function globeProjection(n,position,radius){
  return d3.geoOrthographic().translate([n/2,n/2]).scale(radius).rotate([-position[0],-position[1]]).clipAngle(90);
}

// Earth is warming: as the reader scrolls through #rise, each model's global annual mean change
// (data/series.js, from scripts/global_series.py) draws itself from 1850, and the globe beside the
// chart takes the color of the 11-model average. The drawing stops in the year that average first
// reaches +2°C; then each model's own +2°C period (data/warming.js) is marked on the target line.
const hero=$("earth"),heroCtx=hero.getContext("2d"),rise=$("rise");
const heroColor=d3.interpolateRgbBasis(["#63a9ed","#766cb4","#cf535a","#ef624e"]);
let angle=-22,level=0,heroInView=true,lastHero=null,heroRequest=0;
// Draws the globe into any canvas: centre (cx,cy) and radius r in that canvas's pixels. Sizes are in
// units of u, so the globe looks the same at any resolution. o.ring and o.glow (0–1) fade the tick ring and
// the first page's horizon glow; o.tint (0–1) is how much of the chart's warming colour to show; o.line
// thins the lines when the globe is enlarged.
function paintGlobe(c,cx,cy,r,o){
  const u=r/263.9,w=u*o.line,W=c.canvas.width,H=c.canvas.height;
  const p=d3.geoOrthographic().translate([cx,cy]).scale(r).rotate([-angle,-17]).clipAngle(90);
  if(o.glow>0){
    const g=c.createRadialGradient(cx,cy,r*.98,cx,cy,r*1.1);
    g.addColorStop(0,`rgba(140,190,240,${.42*o.glow})`);g.addColorStop(1,"rgba(140,190,240,0)");
    c.fillStyle=g;c.beginPath();c.arc(cx,cy,r*1.1,0,2*Math.PI);c.fill();
  }
  c.beginPath();c.arc(cx,cy,r,0,2*Math.PI);c.fillStyle=heroColor(clamp(level*o.tint/targetWarming,0,1));c.fill();
  // Dotted land texture, only for the rows and columns on screen.
  c.save();c.beginPath();d3.geoPath(p,c)(land);c.clip();c.fillStyle="rgba(22,44,52,.30)";
  const step=5*u,dot=1.4*u,y0=cy-r,first=Math.max(0,Math.ceil(-y0/step)),x0=Math.max(cx-r,-step),x1=Math.min(cx+r,W);
  for(let row=first,y=y0+row*step;y<Math.min(cy+r,H);row++,y+=step){
    const off=cx-r+(row%2)*2*u;
    for(let x=off+Math.max(0,Math.ceil((x0-off)/step))*step;x<x1;x+=step)c.fillRect(x,y,dot,dot);
  }
  c.restore();line(c,p,graticule,"#35546868",.8*w);line(c,p,land,"#253c48",1.5*w);
  const shade=c.createRadialGradient(cx-.242*r,cy-.352*r,.22*r,cx+.044*r,cy+.11*r,1.05*r);
  shade.addColorStop(0,"rgba(255,255,235,.15)");shade.addColorStop(.78,"rgba(18,37,49,.04)");shade.addColorStop(1,"rgba(18,37,49,.34)");
  c.beginPath();c.arc(cx,cy,r,0,2*Math.PI);c.fillStyle=shade;c.fill();
  if(o.ring>0){
    c.globalAlpha=o.ring;c.strokeStyle="#aac1c369";c.lineWidth=u;c.beginPath();c.arc(cx,cy,r+10*u,0,2*Math.PI);c.stroke();
    c.beginPath();
    for(let k=0;k<120;k++){const a=k*Math.PI/60,L=(k%10?3:8)*u;c.moveTo(cx+Math.cos(a)*(r+14*u),cy+Math.sin(a)*(r+14*u));c.lineTo(cx+Math.cos(a)*(r+14*u+L),cy+Math.sin(a)*(r+14*u+L))}
    c.stroke();c.globalAlpha=1;
  }
}
// The globe beside the chart.
function drawHero(){
  const n=hero.width;
  heroCtx.clearRect(0,0,n,n);
  paintGlobe(heroCtx,n/2,n/2,n*.455,{ring:1,glow:0,tint:1,line:1});
}

// One globe for the first two screens. On the first page it is large and low, so only its top shows, like
// a horizon, with two people standing on it. Scrolling to #rise shrinks it into its place beside the chart.
// Until it arrives it is drawn on a screen-sized layer (.globe-layer) at screen resolution, so it stays sharp
// and only the visible part is painted; then the canvas beside the chart takes over.
const layer=document.createElement("canvas"),layerCtx=layer.getContext("2d");
layer.className="globe-layer";layer.setAttribute("aria-hidden","true");document.body.append(layer);
const walkers=[...document.querySelectorAll(".walker")];
let mapLanded=false,globeFrame=0,globeLayer=null,globeMorph=null,risePlayed=false;
const worldCanvas=$("worldmap"),worldFrame=worldCanvas.parentElement,studio=$("studio"),studioTitle=studio.querySelector("h2");
function pagePos(el){let left=0,top=0;for(let n=el;n;n=n.offsetParent){left+=n.offsetLeft;top+=n.offsetTop}return {left,top}}
// The unfold: between the chart and the painting map, the globe flattens into the map. Its projection blends
// the orthographic globe and the flat (equirectangular) map, as screen positions, while it moves and turns
// to face longitude 0. e=0 is the globe beside the chart, e=1 the painting map.
// Second unfold style, on trial: open the page with ?unfold=gores. The globe first moves to the map's place
// and grows to the map's height, then splits into 12 gores (30° slices, like a globe-maker's print) that peel
// open into lens shapes, and the lenses widen until they fill the flat map.
const goreMode=new URLSearchParams(location.search).get("unfold")==="gores";
const goreCentres=d3.range(12).map(k=>-165+30*k);
// Each gore's share of the coastlines, worked out once: runs of points within the gore's 30° band, stored as
// [longitude from the gore's centre, latitude] in radians, so a frame only maps points (no clipping).
let goreLand=null;
function buildGoreLand(){
  const rad=Math.PI/180,rings=land.type==="MultiPolygon"?land.coordinates.flat():land.coordinates;
  goreLand=goreCentres.map(lc=>{
    const runs=[];
    for(const ring of rings){
      let run=null,prev=null;
      for(const [lon,lat] of ring){
        const l=((lon-lc+540)%360)-180;
        if(Math.abs(l)<=15.6&&!(prev!==null&&Math.abs(l-prev)>90)){if(!run){run=[];runs.push(run)}run.push([l*rad,lat*rad])}
        else run=null;
        prev=l;
      }
    }
    return runs.filter(r=>r.length>1);
  });
}
function drawGores(){
  if(!goreLand)buildGoreLand();
  const m=globeMorph,d=layer.width/innerWidth,c=layerCtx,{g,f,view}=m,rad=Math.PI/180,h=15*rad;
  const from=d3.rgb(heroColor(clamp(level/targetWarming,0,1))),fill=d3.interpolateRgb(from,color(startingWarming))(m.e);
  const coast=d3.interpolateRgb("#253c48","#394b4c80")(m.e),grid=`rgba(53,84,104,${.35*(1-f)})`;
  c.clearRect(0,0,layer.width,layer.height);
  // No fade-out: flat gores match the map exactly, and the real map fades in on top of them, so the paper
  // background never shows through between the two.
  // Painter's order: gores on the far side of the globe first, so the near side covers them.
  const order=goreCentres.map((lc,k)=>k).sort((a,b)=>Math.cos((goreCentres[a]-view)*rad)-Math.cos((goreCentres[b]-view)*rad));
  for(const k of order){
    const lc=goreCentres[k],delta=(lc-view)*rad,front=Math.cos(delta)>-.2;
    const pt=(l,p)=>{  // gore-local longitude l, latitude p (radians) -> canvas px
      const cp=Math.cos(p),ox=m.r*cp*Math.sin(l+delta),oy=-m.r*Math.sin(p);
      const gx=m.s*(lc*rad+l*(cp*(1-f)+f)),gy=-m.s*p;
      return [(m.cx+(1-g)*ox+g*gx)*d,(m.cy+(1-g)*oy+g*gy)*d];
    };
    const line=pts=>{pts.forEach(([l,p],i)=>{const [x,y]=pt(l,p);i?c.lineTo(x,y):c.moveTo(x,y)})};
    c.save();c.beginPath();
    for(let i=0;i<=36;i++){const [x,y]=pt(h,(i/36-.5)*Math.PI);i?c.lineTo(x,y):c.moveTo(x,y)}
    for(let i=36;i>=0;i--){const [x,y]=pt(-h,(i/36-.5)*Math.PI);c.lineTo(x,y)}
    c.closePath();c.fillStyle=fill;c.fill();
    c.strokeStyle=`rgba(37,60,72,${.35*(1-f)})`;c.lineWidth=d;c.stroke();
    // While the globe is still mostly closed, the far side is hidden anyway; skip its detail.
    if(front||g>.15){
      c.clip();
      c.beginPath();
      for(const lat of [-60,-30,0,30,60]){const pts=[];for(let i=0;i<=6;i++)pts.push([(i/6*2-1)*h,lat*rad]);line(pts)}
      {const pts=[];for(let i=0;i<=36;i++)pts.push([0,(i/36-.5)*Math.PI]);line(pts)}
      c.strokeStyle=grid;c.lineWidth=.8*d;c.stroke();
      c.beginPath();for(const run of goreLand[k])line(run);
      c.strokeStyle=coast;c.lineWidth=(1.4-.5*m.e)*d;c.stroke();
    }
    c.restore();
  }
  // The dotted, shaded globe from beside the chart fades out over the first part of the move.
  if(m.overlay>0){c.globalAlpha=m.overlay;paintGlobe(c,m.cx*d,m.cy*d,m.r*d,{ring:1,glow:0,tint:1,line:1});c.globalAlpha=1}
}
function drawMorph(){
  if(globeMorph.gores)return drawGores();
  const m=globeMorph,d=layer.width/innerWidth,e=m.e,c=layerCtx;
  const lon=((angle%360)+540)%360-180,rot=[-lon*(1-e),-17*(1-e)];
  const raw=(l,p)=>[(1-e)*m.r*Math.cos(p)*Math.sin(l)+e*m.s*l,(1-e)*m.r*Math.sin(p)+e*m.s*p];
  const proj=d3.geoProjection((l,p)=>{const q=raw(l,p);return [q[0]*d,q[1]*d]}).scale(1)
    .translate([m.cx*d,m.cy*d]).rotate(rot).precision(.4);
  // The blend folds the back of the globe over the front until e*s outweighs (1-e)*r; clip the far side
  // until then, and after it the map no longer overlaps itself, so only the antimeridian cut is needed.
  const fold=m.r/(m.r+m.s);proj.clipAngle(e<fold?90+80*e/fold:null);
  const path=d3.geoPath(proj,c),u=d*Math.min(1,.6+e);
  c.clearRect(0,0,layer.width,layer.height);
  c.globalAlpha=1-clamp((e-.9)/.1,0,1);  // the real map fades in under it at the very end
  const from=d3.rgb(heroColor(clamp(level/targetWarming,0,1))),to=color(startingWarming);
  // The outline morphs from the globe's disk to the map's rectangle; d3's clipped Sphere outline breaks up
  // mid-morph, so draw the shape directly and clip the lines to it.
  const ow=((1-e)*2*m.r+e*2*Math.PI*m.s)*d,oh=((1-e)*2*m.r+e*Math.PI*m.s)*d;
  c.save();c.beginPath();c.roundRect(m.cx*d-ow/2,m.cy*d-oh/2,ow,oh,Math.min(ow,oh)/2*(1-e*e));
  c.fillStyle=d3.interpolateRgb(from,to)(e);c.fill();c.clip();
  c.beginPath();path(graticule);c.strokeStyle=`rgba(53,84,104,${.4*(1-e)**2})`;c.lineWidth=.8*u;c.stroke();
  c.beginPath();path(land);c.strokeStyle=d3.interpolateRgb("#253c48","#394b4c80")(e);c.lineWidth=(1.5-.6*e)*u;c.stroke();
  c.restore();
  // At the start, the full globe (dots, shading, ring) fades out on top, so the handoff from the globe
  // beside the chart doesn't jump.
  if(e<.25){c.globalAlpha=1-e/.25;paintGlobe(c,m.cx*d,m.cy*d,m.r*d,{ring:1,glow:0,tint:1,line:1})}
  c.globalAlpha=1;
}  // globeLayer: the layer's current geometry while it is showing
function globeRest(){  // where the globe sits beside the chart; offsets are not affected by scrolling effects
  let left=0,top=0;
  for(let el=hero;el;el=el.offsetParent){left+=el.offsetLeft;top+=el.offsetTop}
  return {left,top,size:hero.offsetWidth};
}
function sizeGlobes(){
  const d=clamp(devicePixelRatio||1,1,2);
  layer.width=Math.round(innerWidth*d);layer.height=Math.round(innerHeight*d);
  const n=Math.round(hero.offsetWidth*d);
  if(n&&hero.width!==n){hero.width=hero.height=n;drawHero()}
}
function drawLayer(){
  const g=globeLayer,d=layer.width/innerWidth;
  layerCtx.clearRect(0,0,layer.width,layer.height);
  paintGlobe(layerCtx,g.cx*d,g.cy*d,g.r*d,{ring:g.ring,glow:1-g.ring,tint:g.ring,line:Math.min(1,1.8/g.scale)});
}
function placeGlobe(){
  globeFrame=0;
  const vw=innerWidth,vh=innerHeight,phone=vw<=720,h=globeRest();
  // Start: a large globe whose top sits low on the first page. End: its place beside the chart.
  const d0=phone?vw*1.7:Math.max(vw*1.35,vh*1.6),x0=vw*(phone?.5:.62)-d0/2,y0=vh*(phone?.8:.66)-d0*.045;
  // It arrives as soon as its spot beside the chart is fully on screen (5% margin at the bottom), and from
  // then on simply scrolls with the page. The target moves with the page, so arriving is seamless.
  const arrive=Math.max(1,h.top+h.size-vh*.95),rest=h.top-scrollY;
  const t=clamp(scrollY/arrive,0,1),e=t*t*(2-t);  // gentle start, no slowdown at the end
  const size=d0+(h.size-d0)*e,left=x0+(h.left-x0)*e,top=y0+(rest-y0)*e;
  const R=size*.455,cx=left+size/2,cy=top+size/2;
  const showing=t<1;
  // The unfold starts when the reader scrolls on past the chart section, and ends when the painting map
  // is fully on screen; both ends move with the page, so the handoffs are seamless.
  const w=pagePos(worldCanvas),W=worldCanvas.offsetWidth,H=worldCanvas.offsetHeight;
  // Starts once the paint section comes up; the position settles on the map before the shape does.
  // It lands when the map's bottom is on screen or the section heading reaches the top, whichever comes
  // first, so on tall maps the reader doesn't have to scroll past the intro text to get the buttons.
  const u0=Math.max(arrive+1,rise.offsetTop+rise.offsetHeight-vh*(goreMode?.95:.6));  // gores need a longer run
  const u1=Math.max(u0+vh*.3,Math.min(w.top+H-vh*.92,pagePos(studioTitle).top-24));
  // Once the map has landed it stays flat while the reader scrolls up to the text above it; it folds back
  // only over the first 40% of the way, i.e. when the reader is heading back to the chart.
  const end=mapLanded?u0+(u1-u0)*.4:u1;
  const ut=clamp((scrollY-u0)/(end-u0),0,1),ue=ut*ut*(3-2*ut),uw=ut*(2-ut),unfolding=!showing&&ut>0&&ut<1;
  layer.hidden=!(showing||unfolding);hero.style.visibility=showing||ut>0?"hidden":"";
  worldFrame.style.opacity=ut>=1?"":goreMode?clamp((ut-.94)/.05,0,1):clamp((ue-.9)/.1,0,1);  // hidden until the unfolding globe lands on it
  // The painting controls appear once the map has landed and stay while the reader scrolls around it;
  // they hide again only when the reader goes all the way back to the globe beside the chart.
  if(ut>=1)mapLanded=true;else if(ut===0)mapLanded=false;
  studio.classList.toggle("folded",!mapLanded);
  if(showing){globeMorph=null;globeLayer={cx,cy,r:R,scale:size/h.size,ring:clamp((t-.55)/.4,0,1)};drawLayer()}
  else{
    if(globeLayer){globeLayer=null;drawHero()}
    const mx=w.left+W/2,my=w.top-scrollY+H/2,gx=h.left+h.size/2,gy=rest+h.size/2;
    if(unfolding&&goreMode){
      // Overlapping stages, so the motion never stops between them: move to the map's centre and grow to its
      // height (0-50%), peel into gores (30-80%), flatten the gores into the map (60-100%).
      const sm=x=>x*x*(3-2*x),a=sm(clamp(ut/.5,0,1)),lon=((angle%360)+540)%360-180;
      globeMorph={gores:true,e:ut,g:sm(clamp((ut-.3)/.5,0,1)),f:sm(clamp((ut-.6)/.4,0,1)),view:lon*(1-a),
        overlay:1-clamp(ut/.15,0,1),r:R*(1-a)+H/2*a,s:W/(2*Math.PI)};
      // Head for the map's centre, but stay fully on screen while the map is still below; the last stretch
      // (as the gores flatten) slides it into the map's exact place.
      const m=globeMorph,ty=Math.min(my,vh-m.r-12)*(1-m.f)+my*m.f;
      m.cx=gx*(1-a)+mx*a;m.cy=gy*(1-a)+ty*a;
    }else globeMorph=unfolding?{e:ue,r:R,s:W/(2*Math.PI),cx:gx*(1-uw)+mx*uw,cy:gy*(1-uw)+my*uw}:null;
    if(globeMorph)drawMorph();
  }
  // The chart plays once the globe has arrived beside it (after this script has run, hence the microtask).
  if(!showing&&!risePlayed){risePlayed=true;queueMicrotask(playRise)}
  scheduleHero();
  // Two people on the horizon at different latitudes: one low on the curve, one near the top.
  const fade=clamp(1-t*3,0,1),spots=walkerSpots(vw,vh,phone,x0+d0/2,y0+d0/2,d0*.455);
  walkers.forEach((el,k)=>{
    const a=spots[k];
    el.style.opacity=fade;el.toggleAttribute("hidden",fade===0||a===null);
    if(a===null)return;
    el.style.transform=`translate(${cx+R*Math.sin(a)}px,${cy-R*Math.cos(a)}px) rotate(${a}rad)`;
  });
}
// Angles (radians from the top of the globe) for the two people, as close as possible to the preferred
// ones while keeping each person clear of the first page's text and button. Worked out once per window size,
// from where everything sits before scrolling.
let spotsKey="",spotsCache=null;
function walkerSpots(vw,vh,phone,cx,cy,R){
  const key=vw+"x"+vh;
  if(key===spotsKey)return spotsCache;
  // The rectangles of the actual lines of text (not the full-width blocks) and of the button.
  const copy=[...document.querySelectorAll(".hero-copy h1,.hero-copy>p,.hero-copy .primary")].flatMap(el=>{
    const range=document.createRange();range.selectNodeContents(el);
    return [...(el.matches(".primary")?[el.getBoundingClientRect()]:range.getClientRects())];
  }).map(b=>({l:b.left-(phone?10:28),r:b.right+(phone?10:28),t:b.top+scrollY-(phone?8:16),b:b.bottom+scrollY+(phone?8:16)}));
  const w=phone?22:36,ht=phone?55:90;  // the .walker sizes in style.css
  const clear=a=>{
    // Feet on the globe; the head leans outward with the curve.
    const x=cx+R*Math.sin(a),y=cy-R*Math.cos(a),hx=x+ht*Math.sin(a),hy=y-ht*Math.cos(a);
    const l=Math.min(x,hx)-w/2,r=Math.max(x,hx)+w/2,top=Math.min(y,hy),bottom=Math.max(y,hy);
    return l>8&&r<document.documentElement.clientWidth-12&&bottom<vh-24&&copy.every(c=>r<c.l||l>c.r||bottom<c.t||top>c.b);
  };
  const pick=(want,ok=()=>true)=>{
    let best=want,gap=Infinity;
    for(let a=-1.1;a<=1.1;a+=.01)if(ok(a)&&clear(a)&&Math.abs(a-want)<gap){gap=Math.abs(a-want);best=a}
    return best;
  };
  // One near the top of the globe (far north), one further down its side (closer to the tropics),
  // on whichever side has room.
  // On mid-size windows the text pushes the first person far right and the room left is narrow, so the
  // spacing rules relax step by step; the second person is hidden only if there's no room at all.
  const a0=pick(phone?-.15:-.2);
  let a1=null;
  for(const [gap,lower] of [[.35,.15],[.25,0],[.18,0]]){
    const ok=a=>Math.abs(a-a0)>=gap&&Math.abs(a)>Math.abs(a0)+lower;
    const a=pick(a0+.6,ok);if(ok(a)&&clear(a)){a1=a;break}
  }
  spotsKey=key;spotsCache=[a0,a1];
  return spotsCache;
}
const queueGlobe=()=>{if(!globeFrame)globeFrame=requestAnimationFrame(placeGlobe)};
window.addEventListener("scroll",queueGlobe,{passive:true});
window.addEventListener("resize",()=>{sizeGlobes();queueGlobe()});
document.fonts.ready.then(()=>{spotsKey="";queueGlobe()});

// The globe turns slowly while it is on screen (not with reduced motion); its colour comes from the chart.
const redrawGlobe=()=>globeLayer?drawLayer():globeMorph?drawMorph():drawHero();
function animateHero(now){
  heroRequest=0;
  if(!(heroInView||globeLayer||globeMorph)||document.hidden||reducedMotion.matches){lastHero=null;return}
  if(lastHero===null)lastHero=now;
  if(now-lastHero>=40){angle+=Math.min(now-lastHero,100)*.0025;redrawGlobe();lastHero=now}
  heroRequest=requestAnimationFrame(animateHero);
}
function scheduleHero(){
  const on=(heroInView||globeLayer||globeMorph)&&!document.hidden&&!reducedMotion.matches;
  if(!on){cancelAnimationFrame(heroRequest);heroRequest=0;lastHero=null;return}
  if(!heroRequest)heroRequest=requestAnimationFrame(animateHero);
}
new IntersectionObserver(entries=>{heroInView=entries[0].isIntersecting;scheduleHero()}).observe(hero);
document.addEventListener("visibilitychange",scheduleHero);reducedMotion.addEventListener("change",()=>{scheduleHero();redrawGlobe()});
sizeGlobes();placeGlobe();

const series=SERIES, riseFirst=series.years[0], historicalEnd=series.meta.historical_end;
const riseLast=series.years[series.mean.findIndex(v=>v>=targetWarming)];  // the year the average reaches +2°C
const riseLines=[...series.models.map(m=>m.change),series.mean].map(values=>values.slice(0,riseLast-riseFirst+1).map((v,k)=>[riseFirst+k,v]));
const riseWindows=CLIMATE.meta.models.map(m=>m.window);
const riseW=520,riseH=320,riseM={top:16,right:14,bottom:26,left:38};
const riseX=d3.scaleLinear([riseFirst,2100],[riseM.left,riseW-riseM.right]);
const riseY=d3.scaleLinear([-.5,Math.ceil(d3.max(riseLines.flat(),d=>d[1]))],[riseH-riseM.bottom,riseM.top]);
const riseSvg=d3.select("#riseChart").attr("viewBox",`0 0 ${riseW} ${riseH}`);
const riseXAxis=riseSvg.append("g").attr("class","axis").attr("transform",`translate(0,${riseH-riseM.bottom})`);
const riseYAxis=riseSvg.append("g").attr("class","axis").attr("transform",`translate(${riseM.left},0)`);
// The baseline: 0° on the chart is the 1850–1900 average, shaded and labelled so the reader sees what "+2°C" is measured from.
const riseBase=riseSvg.append("g").attr("class","rise-base");
riseBase.append("rect").attr("x",riseX(1850)).attr("width",riseX(1900)-riseX(1850)).attr("y",riseM.top).attr("height",riseH-riseM.bottom-riseM.top);
riseBase.append("line").attr("x1",riseM.left).attr("x2",riseW-riseM.right).attr("y1",riseY(0)).attr("y2",riseY(0));
riseBase.append("text").attr("x",riseX(1875)).attr("y",riseY(1.45)).attr("text-anchor","middle").text("1850–1900");
riseBase.append("text").attr("x",riseX(1875)).attr("y",riseY(1.45)).attr("dy","1.3em").attr("text-anchor","middle").text("average = 0°");
const riseToday=riseSvg.append("g").attr("class","rise-today");
riseToday.append("line").attr("x1",riseX(historicalEnd)).attr("x2",riseX(historicalEnd)).attr("y1",riseM.top).attr("y2",riseH-riseM.bottom);
riseToday.append("text").attr("x",riseX(historicalEnd)-6).attr("y",riseM.top+10).attr("text-anchor","end").text("Historical");
riseToday.append("text").attr("x",riseX(historicalEnd)+6).attr("y",riseM.top+10).text("SSP2-4.5");
const riseTarget=riseSvg.append("g").attr("class","rise-target");
riseTarget.append("line").attr("x1",riseM.left).attr("x2",riseW-riseM.right).attr("y1",riseY(targetWarming)).attr("y2",riseY(targetWarming));
const riseTargetLabel=riseTarget.append("text").attr("x",riseW-riseM.right).attr("y",riseY(targetWarming)-6).attr("text-anchor","end");
// When each model reaches +2°C: one tick per model at the middle of its first 20 years at +2°C,
// on a strip just above the year axis, where no line runs after 2015.
const risePeriods=riseSvg.append("g").attr("class","rise-periods");
const risePeriodsY=riseH-riseM.bottom, risePeriodsFrom=d3.min(riseWindows,w=>w[0]), risePeriodsTo=d3.max(riseWindows,w=>w[1]);
risePeriods.append("rect").attr("x",riseX(risePeriodsFrom)).attr("width",riseX(risePeriodsTo)-riseX(risePeriodsFrom))
  .attr("y",risePeriodsY-12).attr("height",12).attr("rx",2);
risePeriods.selectAll("line").data(riseWindows).join("line").attr("x1",w=>riseX((w[0]+w[1])/2)).attr("x2",w=>riseX((w[0]+w[1])/2)).attr("y1",risePeriodsY-12).attr("y2",risePeriodsY);
const risePeriodsLabel=risePeriods.append("text").attr("x",riseX((risePeriodsFrom+risePeriodsTo)/2)).attr("y",risePeriodsY-17).attr("text-anchor","middle");
const risePath=d3.line().x(d=>riseX(d[0])).y(d=>riseY(d[1]));
const riseModelPaths=riseSvg.append("g").attr("class","rise-models").selectAll("path").data(riseLines.slice(0,-1)).join("path");
// The average line uses the globe's colors: blue at 0°, red at +2°C (by height, so each year has its own color).
const riseGradient=riseSvg.append("defs").append("linearGradient").attr("id","riseHeat").attr("gradientUnits","userSpaceOnUse")
  .attr("x1",0).attr("x2",0).attr("y1",riseY(0)).attr("y2",riseY(targetWarming));
riseGradient.selectAll("stop").data(d3.range(0,1.01,.1)).join("stop").attr("offset",t=>t).attr("stop-color",t=>heroColor(t));
const riseMeanPath=riseSvg.append("path").attr("class","rise-mean").attr("stroke","url(#riseHeat)");
const riseDot=riseSvg.append("circle").attr("class","rise-dot").attr("r",4.5);
// Axis labels follow the °C / °F switch.
function drawRiseAxes(){
  riseXAxis.call(d3.axisBottom(riseX).tickValues([1850,1900,1950,2000,2050,2100]).tickFormat(d3.format("d")).tickSize(4));
  riseYAxis.call(d3.axisLeft(riseY).tickValues(d3.range(0,riseY.domain()[1]+.1,1)).tickFormat(v=>(v>0?"+":"")+ +temp(v).toFixed(1)+"°").tickSize(4));
  riseTargetLabel.text(fmt(targetWarming));
  risePeriodsLabel.text(fmt(targetWarming)+" reached");
}
// The chart draws itself once #rise is on screen, over riseDuration. Progress p runs from 0 to 1:
// the first 4% holds at 1850, the lines draw until 70%, the models' +2°C periods appear at 72–82%,
// and the question at 84–92%. With reduced motion the finished chart is shown at once.
const riseDuration=4000;
let riseP=0,riseStart=null,riseTimer=0,riseAsked=0;
function drawRise(p){
  const k=clamp((p-.04)/.66,0,1),n=Math.max(1,Math.round(k*(riseLast-riseFirst))+1),year=riseFirst+n-1;
  riseModelPaths.attr("d",d=>risePath(d.slice(0,n)));
  const mean=riseLines[riseLines.length-1].slice(0,n);
  riseMeanPath.attr("d",risePath(mean));
  riseDot.attr("cx",riseX(year)).attr("cy",riseY(mean[n-1][1])).attr("fill",heroColor(clamp(mean[n-1][1]/targetWarming,0,1)));
  riseToday.style("opacity",year>=historicalEnd?1:0);
  risePeriods.style("opacity",clamp((p-.72)/.1,0,1));
  const question=clamp((p-.84)/.08,0,1);
  riseAsked=Math.max(riseAsked,question);  // once shown, the question stays (also during a replay)
  $("riseQuestion").style.opacity=riseAsked;
  level=mean[n-1][1];
  $("warming").textContent=fmt(Math.abs(level)<.05?0:level);
  $("era").textContent=year===riseLast?`The 11-model average reaches ${fmt(targetWarming)} in ${year}`:`${year} · ${year<=historicalEnd?"historical run":"SSP2-4.5 projection"}`;
  if(!heroRequest)redrawGlobe();
}
function animateRise(now){
  if(riseStart===null)riseStart=now;
  riseP=Math.min(1,(now-riseStart)/riseDuration);
  drawRise(riseP);
  riseTimer=riseP<1?requestAnimationFrame(animateRise):0;
  $("riseReplay").style.visibility=riseP<1?"hidden":"";  // its space is kept, so nothing shifts
}
function playRise(){
  cancelAnimationFrame(riseTimer);riseStart=null;
  if(reducedMotion.matches){riseP=1;drawRise(1);$("riseReplay").style.visibility="";return}
  $("riseReplay").style.visibility="hidden";
  riseTimer=requestAnimationFrame(animateRise);
}
$("riseReplay").onclick=playRise;
drawRiseAxes();drawRise(0);
const fieldImages=new WeakMap();
function flatProjection(w,h){
  return d3.geoEquirectangular().scale(w/(2*Math.PI)).translate([w/2,h/2]);
}
function drawFlatColors(canvas,values){
  let fieldImage=fieldImages.get(canvas);
  if(!fieldImage){
    fieldImage=document.createElement("canvas");
    fieldImage.width=cols;fieldImage.height=rows;
    fieldImages.set(canvas,fieldImage);
  }
  const c=canvas.getContext("2d"), w=canvas.width,h=canvas.height, mini=fieldImage.getContext("2d"),img=mini.createImageData(cols,rows);
  for(let i=0;i<size;i++){
    const shade=color(values[i]);
    img.data[4*i]=shade.r;img.data[4*i+1]=shade.g;img.data[4*i+2]=shade.b;img.data[4*i+3]=255;
  }
  mini.putImageData(img,0,0);
  c.imageSmoothingEnabled=false;
  c.drawImage(fieldImage,0,0,w,h);
}
function drawFlatOutlines(canvas,painting=false){
  const c=canvas.getContext("2d"),proj=flatProjection(canvas.width,canvas.height);
  if(!painting)line(c,proj,graticule,"#3d4d562d",.75);
  line(c,proj,land,painting?"#394b4c80":"#394b4c",.9);
}
function drawPin(canvas){
  const ctx=canvas.getContext("2d"),[x,y]=mapXY(pin,canvas.width,canvas.height);
  ctx.beginPath();ctx.arc(x,y,6,0,2*Math.PI);ctx.fillStyle="#203946";ctx.fill();ctx.strokeStyle="white";ctx.stroke();
}
function drawWorld(){
  const canvas=$("worldmap"),modelCanvas=$("modelmap");
  const atStart=paint.every(value=>value===startingWarming);
  drawFlatColors(canvas,revealed&&leftMode==="uniform"?uniform:paint);
  if(!revealed&&hoverRegion){
    const ctx=canvas.getContext("2d"),cw=canvas.width/cols,ch=canvas.height/rows;ctx.fillStyle="rgba(245,241,233,.72)";
    for(let i=0;i<size;i++)if(hoverRegion.weight[i]<.5)ctx.fillRect((i%cols)*cw,Math.floor(i/cols)*ch,cw+.5,ch+.5);
  }
  drawFlatOutlines(canvas,true);
  modelCanvas.hidden=!revealed;
  if(revealed){
    drawFlatColors(modelCanvas,fields.annual);
    drawFlatOutlines(modelCanvas,true);
    $("cut").style.left=fraction*100+"%";$("swipe").value=Math.round(fraction*100);
    if(picked){drawPin(canvas);drawPin(modelCanvas)}
    modelCanvas.getContext("2d").clearRect(0,0,modelCanvas.width*fraction,modelCanvas.height);
  }
  const mean=avg(paint),gap=targetWarming-mean;
  $("budget").textContent=fmt(mean,2);
  const state=Math.abs(gap)<.005?"done":gap>0?"under":"over";
  $("toGo").textContent=state=="done"?"✓ On target":deg(Math.abs(gap),2)+(gap>0?" to go":" over");
  $("meanCard").dataset.state=state;
  $("meanFill").style.width=clamp(mean/meanScale,0,1)*100+"%";
  $("undo").disabled=!history.length;
  $("reveal").disabled=atStart;
  placePinTip();
}
function mapXY(loc,w,h){return [(loc[0]+180)*w/360,(90-loc[1])*h/180]}
function position(event,el){const b=el.getBoundingClientRect();return [clamp((event.clientX-b.left)/b.width,0,1),clamp((event.clientY-b.top)/b.height,0,1)]}
function saveBrush(){history.push(paint.slice());if(history.length>30)history.shift()}
// The painting map uses equal spacing in longitude and latitude.
function paintDistance(lon,lat,otherLon,otherLat){
  const dx=Math.abs(lon-otherLon);
  return Math.hypot(Math.min(dx,360-dx),lat-otherLat);
}
// Paint is laid down along the path, so the result does not depend on pointer event rate.
// One full pass through a cell's centre changes it by passWarming; a tap gives half that.
const brushRadius = 20;
const passWarming = 1;
function deposit(lon,lat,amount){
  for(let i=0;i<size;i++){
    const distance=paintDistance(lon,lat,lonAt(i),latAt(i));
    if(distance<brushRadius)paint[i]=clamp(paint[i]+brush*amount*(1-distance/brushRadius),paintMin,paintMax);
  }
}
function dab(lon,lat,amount=passWarming/2){deposit(lon,lat,amount);drawWorld()}
function drag(from,to){
  let dx=to[0]-from[0];if(dx>180)dx-=360;if(dx<-180)dx+=360;
  const length=paintDistance(...from,...to),steps=Math.max(1,Math.ceil(length/2));
  for(let s=0;s<steps;s++){
    const t=(s+.5)/steps,lon=((from[0]+dx*t+540)%360)-180;
    deposit(lon,from[1]+(to[1]-from[1])*t,passWarming*length/steps/brushRadius);
  }
  drawWorld();
}
// Cursor ring: shows the brush's size and direction while the mouse is over the map.
// The ring spans the brush diameter (2 × brushRadius degrees of longitude); near the map edges it is clipped.
const ring=$("brushRing");
function moveRing(e){
  if(revealed||e.pointerType==="touch"){ring.hidden=true;return}
  const frame=ring.parentElement.getBoundingClientRect(),size=2*brushRadius/360*frame.width;
  ring.style.cssText=`left:${e.clientX-frame.left}px;top:${e.clientY-frame.top}px;width:${size}px;height:${size}px`;
  ring.hidden=false;
}
function styleRing(){ring.dataset.brush=brush>0?"warm":"cool";ring.firstChild.textContent=fmt(brush*passWarming)}
function chooseBrush(sign){brush=sign;updateRegionStep();styleRing();$("warmer").setAttribute("aria-pressed",sign===1);$("cooler").setAttribute("aria-pressed",sign===-1)}
$("warmer").onclick=()=>chooseBrush(1);$("cooler").onclick=()=>chooseBrush(-1);
$("undo").onclick=()=>{if(history.length){paint=history.pop();drawWorld()}};
$("reset").onclick=()=>{saveBrush();paint.fill(startingWarming);drawWorld()};
// Whole-region painting: each click moves every cell in the region by regionStep.
// Bands are 30° wide (matching the result card’s Closest / Biggest surprise); All land / All ocean split coastal cells by land fraction.
const regionStep=.5;
const paintRegions=[
  ["Arctic",i=>latAt(i)>60],["Northern mid-latitudes",i=>latAt(i)>30&&latAt(i)<60],["Tropics",i=>Math.abs(latAt(i))<30],
  ["Southern mid-latitudes",i=>latAt(i)<-30&&latAt(i)>-60],["Antarctic",i=>latAt(i)<-60],
  ["All land",i=>WORLD.fraction[i]],["All ocean",i=>1-WORLD.fraction[i]]
].map(([name,f])=>{const weight=Float64Array.from({length:size},(_,i)=>+f(i));return {name,weight,share:avg(weight)}});
let hoverRegion=null;
function paintRegion(region){
  saveBrush();
  for(let i=0;i<size;i++)if(region.weight[i])paint[i]=clamp(paint[i]+brush*regionStep*region.weight[i],paintMin,paintMax);
  drawWorld();
}
for(const region of paintRegions){
  const b=document.createElement("button");b.type="button";
  b.innerHTML="<span></span><small></small>";b.firstChild.textContent=region.name;b.lastChild.textContent=(region.share<.01?(region.share*100).toFixed(1):Math.round(region.share*100))+"% of Earth";
  b.onclick=()=>paintRegion(region);
  b.onpointerenter=b.onfocus=()=>{hoverRegion=region;drawWorld()};
  b.onpointerleave=b.onblur=()=>{if(hoverRegion===region){hoverRegion=null;drawWorld()}};
  $("regionChips").append(b);
}
function updateRegionStep(){$("regionStep").style.color=brush>0?"#a8452c":"#3f7891";$("regionStep").textContent="Paint a region "+fmt(brush*regionStep)}
updateRegionStep();
const menuToggle=$("menuToggle"),menuOpen=()=>menuToggle.getAttribute("aria-expanded")==="true";
function setMenu(open){
  menuToggle.setAttribute("aria-expanded",open);
  if(!open&&hoverRegion){hoverRegion=null;drawWorld()}
}
menuToggle.onclick=()=>setMenu(!menuOpen());
document.addEventListener("pointerdown",e=>{if(!$("regionMenu").contains(e.target))setMenu(false)});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&menuOpen()){setMenu(false);menuToggle.focus()}});
const chips=$("regionChips"),grip=$("regionGrip");
let gripDrag=null;
function chipsRange(){
  const had=chips.style.maxHeight;
  chips.style.maxHeight="";const min=chips.offsetHeight;
  chips.style.maxHeight=chips.scrollHeight+"px";const max=chips.offsetHeight;
  chips.style.maxHeight=had;
  return [min,max];
}
const sizeChips=(h,[min,max])=>{chips.style.maxHeight=clamp(h,min,max)+"px"};
grip.onpointerdown=e=>{
  if(!e.isPrimary||e.button)return;
  gripDrag={y:e.clientY,h:chips.offsetHeight,range:chipsRange()};
  grip.setPointerCapture(e.pointerId);
};
grip.onpointermove=e=>{if(gripDrag)sizeChips(gripDrag.h+e.clientY-gripDrag.y,gripDrag.range)};
grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=()=>{gripDrag=null};
grip.onkeydown=e=>{
  const dir={ArrowDown:1,ArrowUp:-1}[e.key];if(!dir)return;
  e.preventDefault();sizeChips(chips.offsetHeight+dir*50,chipsRange());
};
const world=$("worldmap");
function nearPin(x,y,rect){
  const pinX=(pin[0]+180)/360*rect.width;
  const pinY=(90-pin[1])/180*rect.height;
  return Math.hypot(x*rect.width-pinX,y*rect.height-pinY)<28;
}
worldFrame.onpointerdown=e=>{
  if(e.target.closest("#pinTip"))return;
  const [x,y]=position(e,world),lon=x*360-180,lat=90-y*180;
  if(!revealed){
    worldFrame.setPointerCapture(e.pointerId);
    saveBrush();dab(lon,lat);
    drawGesture={kind:"paint",last:[lon,lat]};
  }else if(Math.abs(x-fraction)<.045){
    worldFrame.setPointerCapture(e.pointerId);
    drawGesture={kind:"swipe"};
  }else{
    worldFrame.setPointerCapture(e.pointerId);
    pin=[lon,lat];picked=true;
    drawGesture={kind:"pin"};
    worldFrame.classList.add("is-dragging");
    drawWorld();showPin();
  }
};
worldFrame.onpointermove=e=>{
  moveRing(e);
  if(!drawGesture)return;
  if(drawGesture.kind==="pin")worldFrame.classList.add("is-dragging");
  const [x,y]=position(e,world),point=[x*360-180,90-y*180];
  if(drawGesture.kind==="pin"){
    pin=point;drawWorld();showPin();
  }else if(drawGesture.kind==="swipe"){
    fraction=x;drawWorld();
  }else if(paintDistance(...drawGesture.last,...point)>1){
    drag(drawGesture.last,point);drawGesture.last=point;
  }
};
worldFrame.onpointerup=worldFrame.onpointercancel=worldFrame.onlostpointercapture=()=>{drawGesture=null;worldFrame.classList.remove("is-dragging");};
worldFrame.onpointerleave=()=>{if(!drawGesture)ring.hidden=true};
styleRing();
function accuracy(values){return 100*d3.sum(values,(v,i)=>Math.abs(v-fields.annual[i])<=.5?area[i]:0)/totalArea}

function showPin() {
  const i = cell(...pin);
  const userValue = skipped ? uniform[i] : paint[i];  // after a skip the left side is the flat +2°C map
  const modelValue = fields.annual[i];
  const diff = modelValue - userValue;
  $("pinPlace").textContent = coordinates(i);
  $("pinValues").textContent = (skipped ? "Flat " : "You ") + fmt(userValue) + " · Model " + fmt(modelValue);
  if (Math.abs(diff) < 0.05) {$("pinDiff").textContent = "Spot on"; $("pinDiff").dataset.dir = "even";
  } else {
    $("pinDiff").textContent = "Model is " + fmt(Math.abs(diff)) + (diff > 0 ? " warmer" : " cooler");
    $("pinDiff").dataset.dir = diff > 0 ? "warmer" : "cooler";}
  placePinTip();
}

// Keep the pin callout next to the pin, inside the map, flipping below the pin near the top edge.
function placePinTip(){
  const tip=$("pinTip");tip.hidden=!(revealed&&picked);if(tip.hidden)return;
  const frame=tip.parentElement,W=frame.clientWidth,H=frame.clientHeight;
  const x=(pin[0]+180)/360*W,y=(90-pin[1])/180*H,w=tip.offsetWidth,h=tip.offsetHeight;
  const left=clamp(x-w/2,6,Math.max(6,W-w-6)),below=y-h-14<4;
  tip.classList.toggle("below",below);
  tip.style.left=left+"px";tip.style.top=(below?y+14:y-h-14)+"px";
  tip.style.setProperty("--arrow",clamp(x-left,10,w-10)+"px");
}
window.addEventListener("resize",placePinTip);
const bandNames=["Antarctic & Southern Ocean","Southern mid-latitudes","Southern tropics","Northern tropics","Northern mid-latitudes","Arctic & far north"];
// Summarise the painting by 30° band: where the reader most underestimated and most overestimated warming.

function bandReport(){
  const mine=new Float64Array(6),model=new Float64Array(6),total=new Float64Array(6),match=new Float64Array(6);
  for(let i=0;i<size;i++){
    const b=Math.floor((latAt(i)+90)/30),w=area[i];
    total[b]+=w;
    mine[b]+=paint[i]*w;
    model[b]+=fields.annual[i]*w;
    if(Math.abs(paint[i]-fields.annual[i])<=0.5)match[b]+=w;
  }
  const bands=d3.range(6).map(b=>({b,mine:mine[b]/total[b],model:model[b]/total[b],share:match[b]/total[b]}));
  return {best:d3.greatest(bands,d=>d.share),under:d3.greatest(bands,d=>d.model-d.mine),over:d3.greatest(bands,d=>d.mine-d.model)};
}
function showScore(you,flat){
  const lead=you-flat,{best,under,over}=bandReport();
  $("verdict").textContent=lead>=3?"You read the planet well.":lead>-3?"A fair start. Real warming is less even than it looks.":"Not quite! Compare your guess with the actual map.";
  $("numYou").textContent=you+"%";$("barYou").style.width=you+"%";
  $("flatMark").style.left=flat+"%";$("flatLabel").textContent="Same "+fmt(targetWarming)+" everywhere: "+flat+"%";

  const say=(d,gap)=>gap>.05?bandNames[d.b]+" · model "+fmt(d.model)+", you "+fmt(d.mine):"Nowhere by much";
  $("bestBand").textContent=best?bandNames[best.b]+" · "+Math.round(best.share*100)+"% matched":"No match available";
  $("underestimatedBand").textContent=say(under,under.model-under.mine);
  $("overestimatedBand").textContent=say(over,over.mine-over.model);
}
function setReveal(value,skip=false){
  revealed=value;skipped=value&&skip;ring.hidden=true;setMenu(false);
  $("scoreCard").hidden=skipped;$("skipNote").hidden=!skipped;
  $("editLabel").textContent=skipped?"Make my own prediction":"Edit my prediction";
  // The Explore intro talks to the reader's own map, or to the models' map if they skipped.
  if(value)$("exploreLead").textContent=(skipped?"The map you just saw gives each place one number for the whole year. Does January really look like July?":"You gave each place one color for the whole year. Would you paint January like July?")+" Scroll to visit places that break the average.";
  for(const id of ["brushTools","altPaint","regionMenu","brushHint"])$(id).hidden=value;
  for(const id of ["compareTools","results","cut"])$(id).hidden=!value;
  if(value){
    // Score the painted pattern at the same +2°C mean as the uniform guess.
    const offset=skipped?0:targetWarming-avg(paint);
    $("shiftNote").hidden=Math.abs(offset)<.005;
    if(!$("shiftNote").hidden){
      // Shift the whole map so its mean is exactly +2°C, keeping every cell within the painting limit.
      // Raising never clips, so offset is exact. Lowering can push cells below paintMin; holding them
      // there raises the mean again, so search for the slightly larger drop that lands on +2°C.
      const shifted=c=>paint.map(v=>Math.max(paintMin,v+c));
      let shift=offset;
      if(offset<0&&d3.min(paint)+offset<paintMin){
        let lo=paintMin-d3.max(paint),hi=offset;  // mean(lo) = paintMin < +2°C <= mean(hi)
        for(let k=0;k<40;k++){const mid=(lo+hi)/2;if(avg(shifted(mid))<targetWarming)lo=mid;else hi=mid}
        shift=hi;
      }
      saveBrush();paint=shifted(shift);
      $("shiftNote").textContent="Your map averaged "+fmt(targetWarming-offset,2)+", so we shifted it "+fmt(shift,2)+" to compare at "+fmt(targetWarming)+". Same pattern"+(shift===offset?".":", with no place below "+fmt(paintMin)+".");
    }
    if($("calendar").hidden){
      $("calendar").hidden=false;
      exploreInit();
      syncChapterNav();
    }
    const guess=skipped?uniform:paint;
    const wrong=d3.maxIndex(guess,(v,i)=>Math.abs(v-fields.annual[i]));
    pin=[lonAt(wrong),latAt(wrong)];picked=true;showPin();
    if(skipped){fraction=.5;setLeft("uniform");return}
    const paintedCell=d3.maxIndex(paint,v=>Math.abs(v-startingWarming));
    const paintedColumn=paintedCell%cols;
    fraction=clamp((paintedColumn+2)/cols,.5,.995);
    setLeft("mine");
    showScore(Math.round(accuracy(paint)),Math.round(accuracy(uniform)));
  }
  drawWorld();
}
$("reveal").onclick=()=>setReveal(true);$("skip").onclick=()=>setReveal(true,true);$("edit").onclick=()=>setReveal(false);
let leftMode="mine";
// The left side shows the reader's painted map, or the flat +2°C map if they skipped.
function setLeft(mode){
  leftMode=mode;
  $("leftLabel").textContent=mode==="mine"?"My prediction":"Same "+fmt(targetWarming)+" everywhere";
  $("leftNote").textContent=mode==="mine"?"Your painted map at "+fmt(targetWarming):"No prediction painted";
  drawWorld();
}
$("swipe").oninput=()=>{fraction=Number($("swipe").value)/100;drawWorld()};
$("worldmap").addEventListener("mousemove",e=>{ if(!revealed)return; const rect=$("worldmap").getBoundingClientRect(); const x=(e.clientX-rect.left)/rect.width; $("worldmap").style.cursor=Math.abs(x-fraction)*rect.width<12?"ew-resize":"crosshair"; });
$("worldmap").addEventListener("mouseleave",()=>{$("worldmap").style.cursor="";});
// Explore the Earth: scroll steps turn a globe to five regions. Values come from our own CMIP6
// extraction (data/warming.js): change at +2°C global warming vs 1850–1900. The globe colors each
// region by its annual mean; the chart shows its four seasons against that annual line and Earth's.
const seasonNames=["Winter","Spring","Summer","Autumn"];
// box = [west, south, east, north]; east may exceed 180 to cross the date line. surface limits the
// region to land or ocean using the Natural Earth land fraction of each 5° cell.
const exploreRegions={
  arctic:{name:"Arctic Ocean",box:[-180,70,180,90],surface:"ocean",view:[-20,78]},
  atlantic:{name:"Subpolar North Atlantic",box:[-50,45,-20,62],surface:"ocean",view:[-35,50]},
  pacific:{name:"Equatorial Pacific",box:[185,-10,235,10],surface:"ocean",view:[-150,2]},  // around Niño 3.4, where El Niño is tracked
  sahara:{name:"Sahara",box:[-17,18,35,32],surface:"land",view:[9,24]},
  western_na:{name:"Western North America",box:[-130,31,-104,50],surface:"land",view:[-117,40]}
};
const inBox=(lon,lat,[w,s,e,n])=>lat>=s&&lat<=n&&((lon-w)%360+360)%360<=e-w;
for(const r of Object.values(exploreRegions)){
  r.weight=Float64Array.from({length:size},(_,i)=>inBox(lonAt(i),latAt(i),r.box)?area[i]*(r.surface==="land"?WORLD.fraction[i]:r.surface==="ocean"?1-WORLD.fraction[i]:1):0);
  const total=d3.sum(r.weight),mean=f=>d3.sum(f,(v,i)=>v*r.weight[i])/total;
  r.annual=mean(fields.annual);r.seasons=seasons.map(s=>mean(fields[s]));
}
const earthAnnual=avg(fields.annual);
const exploreGlobe=$("exploreGlobe"),eg=exploreGlobe.getContext("2d"),egSize=exploreGlobe.width,egRadius=egSize*.46;
let exploreRegion="pacific",exploreRotation=[150,-2],exploreHome=false,exploreTurn=null,exploreReady=false;
const times=x=>x>=1?x.toFixed(1)+"×":Math.round(x*100)+"%";
function regionRing([w,s,e,n]){
  const ring=[];
  if(e-w>=360){for(let x=w;x<e;x+=2)ring.push([x,s]);return ring}  // polar cap: just its edge
  for(let x=w;x<=e;x+=2)ring.push([x,s]);
  for(let y=s;y<=n;y+=1)ring.push([e,y]);
  for(let x=e;x>=w;x-=2)ring.push([x,n]);
  for(let y=n;y>=s;y-=1)ring.push([w,y]);
  return ring;
}
function drawExploreGlobe(){
  const c=eg,n=egSize,p=d3.geoOrthographic().translate([n/2,n/2]).scale(egRadius).rotate(exploreRotation).clipAngle(90),path=d3.geoPath(p,c);
  const view=[-exploreRotation[0],-exploreRotation[1]],r=exploreRegions[exploreRegion];
  c.clearRect(0,0,n,n);
  c.save();c.beginPath();c.arc(n/2,n/2,egRadius,0,2*Math.PI);c.clip();
  c.fillStyle="#dfe7e8";c.fillRect(0,0,n,n);
  // Active region: fill its box, then let the land (or ocean) mask decide what stays colored.
  const ring=regionRing(r.box),visible=ring.filter(pt=>d3.geoDistance(pt,view)<Math.PI/2).length>ring.length*.5;
  const ringPath=()=>{c.beginPath();ring.forEach((pt,k)=>{const [x,y]=p(pt);k?c.lineTo(x,y):c.moveTo(x,y)});c.closePath()};
  if(visible&&r.surface!=="land"){c.save();ringPath();c.clip();c.fillStyle=palette(r.annual);c.fillRect(0,0,n,n);c.restore()}
  c.beginPath();path(graticule);c.strokeStyle="#6f868e70";c.lineWidth=1;c.stroke();
  c.beginPath();path(land);c.fillStyle="#c7cec6";c.fill();
  if(visible&&r.surface==="land"){c.save();ringPath();c.clip();c.beginPath();path(land);c.fillStyle=palette(r.annual);c.fill();c.restore()}
  c.beginPath();path(land);c.strokeStyle="#5f6f72";c.lineWidth=.8;c.stroke();
  if(visible){ringPath();c.strokeStyle="#182b35";c.lineWidth=2;c.stroke()}
  if(exploreHome){
    const u=[-117.24,32.88],[x,y]=p(u);
    if(d3.geoDistance(u,view)<1.4){c.beginPath();c.arc(x,y,7,0,2*Math.PI);c.fillStyle="#182b35";c.fill();c.strokeStyle="#fff";c.lineWidth=2.5;c.stroke()}
  }
  c.restore();
  c.beginPath();c.arc(n/2,n/2,egRadius,0,2*Math.PI);c.strokeStyle="#9aa9ab";c.lineWidth=1.2;c.stroke();
}
function turnExploreGlobe(key){
  const v=exploreRegions[key].view,target=[-v[0],-v[1]];
  if(exploreTurn)exploreTurn.stop();
  // Take the short way round the date line.
  const from=exploreRotation.slice();from[0]=target[0]+((from[0]-target[0]+540)%360-180);
  if(reducedMotion.matches){exploreRotation=target;drawExploreGlobe();return}
  const lerp=d3.interpolate(from,target);
  exploreTurn=d3.timer(t=>{const k=Math.min(1,t/1000);exploreRotation=lerp(d3.easeCubicInOut(k));drawExploreGlobe();if(k===1)exploreTurn.stop()});
}
const chartW=380,chartH=360,chartM={top:16,right:84,bottom:44,left:4};
const chartY=d3.scaleLinear().domain([0,9]).range([chartH-chartM.bottom,chartM.top]);
const chartX=d3.scaleBand().domain(d3.range(4)).range([chartM.left,chartW-chartM.right]).padding(.24);
const chart=d3.select("#seasonChart").attr("viewBox",`0 0 ${chartW} ${chartH}`);
chart.append("line").attr("class","baseline").attr("x1",chartM.left).attr("x2",chartW-chartM.right).attr("y1",chartY(0)).attr("y2",chartY(0));
const barGroups=chart.selectAll("g.season").data(d3.range(4)).join("g").attr("class","season");
// An invisible full-height column, so hovering anywhere above a short bar still picks that season.
barGroups.append("rect").attr("class","hit").attr("x",k=>chartX(k)).attr("width",chartX.bandwidth()).attr("y",chartM.top).attr("height",chartH-chartM.top-chartM.bottom+36);
barGroups.append("rect").attr("class","bar").attr("x",k=>chartX(k)).attr("width",chartX.bandwidth()).attr("y",chartY(0)).attr("height",0).attr("rx",4);
barGroups.append("text").attr("class","value").attr("x",k=>chartX(k)+chartX.bandwidth()/2);
barGroups.append("text").attr("class","month").attr("x",k=>chartX(k)+chartX.bandwidth()/2).attr("y",chartH-chartM.bottom+18).text(k=>months[k]);
barGroups.append("text").attr("class","abbr").attr("x",k=>chartX(k)+chartX.bandwidth()/2).attr("y",chartH-chartM.bottom+22).text(k=>seasons[k]);
barGroups.append("text").attr("class","seasonName").attr("x",k=>chartX(k)+chartX.bandwidth()/2).attr("y",chartH-chartM.bottom+33).text(k=>seasonNames[k]);
function refLine(cls,label){
  const g=chart.append("g").attr("class","refLine "+cls);
  g.append("line").attr("x1",chartM.left).attr("x2",chartW-chartM.right+4);
  const t=g.append("text").attr("x",chartW-chartM.right+10);
  t.append("tspan").attr("class","k").attr("dy","-0.2em").text(label);
  t.append("tspan").attr("class","v").attr("x",chartW-chartM.right+10).attr("dy","1.2em");
  return g;
}
const earthLine=refLine("earth","Earth"),meanLine=refLine("annualLine","This region");
earthLine.select(".v").text(fmt(earthAnnual));
function drawSeasonChart(){
  const r=exploreRegions[exploreRegion],values=r.seasons,top=d3.maxIndex(values);
  const t=chart.transition().duration(reducedMotion.matches?0:600).ease(d3.easeCubicOut);
  barGroups.data(values).classed("top",(v,k)=>k===top);
  barGroups.select("rect.bar").transition(t).attr("y",v=>chartY(v)).attr("height",v=>chartY(0)-chartY(v)).attr("fill",v=>palette(v));
  barGroups.select(".value").text(v=>fmt(v).replace("°"+tempUnit,"")).attr("y",chartY(0)-12).transition(t).attr("fill",v=>v>4.2?"#fff4ee":"#2a1a14");
  // Keep the two line labels apart when the region's annual mean is close to Earth's.
  let yr=chartY(r.annual),ye=chartY(earthAnnual);
  const gap=34;if(Math.abs(yr-ye)<gap){const mid=(yr+ye)/2,s=yr<ye?-1:1;yr=mid+s*gap/2;ye=mid-s*gap/2}
  meanLine.select("line").transition(t).attr("y1",chartY(r.annual)).attr("y2",chartY(r.annual));
  meanLine.select("text").transition(t).attr("y",yr);meanLine.selectAll("tspan.v").text(fmt(r.annual));
  earthLine.select("line").attr("y1",chartY(earthAnnual)).attr("y2",chartY(earthAnnual));
  earthLine.select("text").transition(t).attr("y",ye);
}
// Headlines are computed from the data; the second sentence explains the physics.
const exploreStories={
  arctic:r=>[`${times(r.annual/earthAnnual)} Earth’s warming, and winter warms ${Math.round(r.seasons[0]/r.seasons[2])}× as much as summer.`,
    "In summer, extra heat goes into melting sea ice, which holds the surface near 0°C. In autumn and winter, the newly open water releases that stored heat into the air."],
  atlantic:r=>[`Far north, yet only ${times(r.annual/earthAnnual)} of Earth’s warming.`,
    "A weakening Atlantic overturning circulation carries less warm water north, leaving a “warming hole”. Models disagree here: 7 of our 11 barely warm this patch, while 4 warm it faster than average."],
  pacific:r=>{const lo=d3.min(r.seasons),hi=d3.max(r.seasons);return [`Every season warms by a similar amount: ${fmt(lo)} to ${fmt(hi)}.`,
    "This is the patch of ocean where scientists track El Niño. Near the equator, sunlight barely changes through the year and there is no snow or ice, so the extra heat arrives evenly in every season."]},
  sahara:r=>[`Already the hottest place, and it warms ${times(r.annual/earthAnnual)} as fast as Earth, most in summer.`,
    "Dry ground has no water to evaporate, so extra energy goes straight into heating the air. Summer, already the hottest season, warms the most."]
};
function writeExploreSteps(){
  document.querySelectorAll(".estep[data-region]").forEach(step=>{
    const key=step.dataset.region,r=exploreRegions[key];
    if(step.dataset.home!==undefined){
      const i=cell(-117.24,32.88),hi=d3.maxIndex(r.seasons);
      step.querySelector("h3").textContent=`UC San Diego region warms ${times(r.annual/earthAnnual)} as fast as Earth.`;
      step.querySelector("p.note").textContent=`UC San Diego sits in Western North America, which warms ${fmt(r.annual)} across the year and ${fmt(r.seasons[hi])} in ${seasonNames[hi].toLowerCase()}. The single model grid square around UCSD (5° of latitude and longitude, about 500 km across) warms ${fmt(fields.annual[i])}. You painted it ${fmt(paint[i])}.`;
      return;
    }
    const [h,note]=exploreStories[key](r);
    step.querySelector("h3").textContent=h;step.querySelector("p.note").textContent=note;
  });
}
function showExplore(key,home=false){
  const changed=key!==exploreRegion||!exploreReady;
  exploreRegion=key;exploreHome=home;exploreReady=true;
  const r=exploreRegions[key];
  document.querySelectorAll(".estep").forEach(s=>s.classList.toggle("is-active",s.dataset.region===key));
  $("exploreName").textContent=home?r.name+" · includes UC San Diego":r.name;
  $("annualValue").textContent=fmt(r.annual);
  $("annualRatio").textContent=times(r.annual/earthAnnual)+" Earth";
  $("annualSwatch").style.background=palette(r.annual);
  drawSeasonChart();
  if(changed)turnExploreGlobe(key);else drawExploreGlobe();
}
function exploreInit(){if(exploreReady)return;writeExploreSteps();showExplore("pacific")}
function syncExplore(){
  if(!exploreReady||$("calendar").hidden)return;
  const mid=innerHeight*.5;let best=null,dist=Infinity;
  document.querySelectorAll(".estep").forEach(s=>{const r=s.getBoundingClientRect();if(r.bottom<0||r.top>innerHeight)return;const d=Math.abs((r.top+r.bottom)/2-mid);if(d<dist){dist=d;best=s}});
  if(best&&!best.classList.contains("is-active")){if(best.dataset.home!==undefined)writeExploreSteps();showExplore(best.dataset.region,best.dataset.home!==undefined)}
}
const chapterDots=[...document.querySelectorAll(".chapter-dot")];
function syncChapterNav(){
  const marker=innerHeight*.5;
  let currentIndex=0;
  chapterDots.forEach((dot,i)=>{
    const section=$(dot.getAttribute("href").slice(1));
    if(section&&!section.hidden&&section.getBoundingClientRect().top<=marker)currentIndex=i;
  });
  chapterDots.forEach((dot,i)=>{
    const section=$(dot.getAttribute("href").slice(1));
    if(section&&!section.hidden&&i<=currentIndex+1)dot.classList.remove("is-upcoming");
    dot.classList.toggle("active",i===currentIndex);
  });
}
function onScroll(){syncExplore();syncChapterNav()}
window.addEventListener("scroll",onScroll,{passive:true});window.addEventListener("resize",onScroll);
// Brush size: Spot is the normal brush; Band paints the whole 30° latitude band you tap, Land / ocean paints all
// land or all ocean. Hovering previews the area (hoverRegion), and each tap is one undo step via paintRegion.
let brushMode="spot";
const scopeEl=$("scope"),brushHint=$("brushHint"),worldFrameEl=world.parentElement;
const brushHints={spot:"Drag to paint around the cursor.",band:"Tap the map to paint the whole latitude band you tap.",lo:"Tap land to paint all land, or the sea to paint all ocean."};
function sayBrush(region,done){
  if(!region){brushHint.textContent=brushHints[brushMode];return}
  brushHint.textContent=(done?"Painted ":"Tap to paint ")+region.name+" · "+Math.round(region.share*100)+"% of Earth · "+fmt(brush*regionStep,1);
}
function setBrushMode(m){
  brushMode=m;worldFrameEl.dataset.scope=m;
  scopeEl.querySelectorAll("button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.mode===m));
  hoverRegion=null;drawWorld();sayBrush();
}
scopeEl.querySelectorAll("button").forEach(b=>b.onclick=()=>setBrushMode(b.dataset.mode));
const regionBrush=()=>brushMode!=="spot"&&!revealed;
function regionAt(e){
  const [x,y]=position(e,world),i=cell(x*360-180,90-y*180);
  if(brushMode==="band")return paintRegions.slice(0,5).find(r=>r.weight[i]===1)||paintRegions[2];
  return WORLD.fraction[i]>=.5?paintRegions[5]:paintRegions[6];
}
// These wrap the map frame's own handlers (painting, swipe, pin), so each pointer event is handled once:
// by the region brush while Band or Land / ocean is chosen before the reveal, otherwise by the frame.
{
  const down=worldFrame.onpointerdown,move=worldFrame.onpointermove,leave=worldFrame.onpointerleave;
  worldFrame.onpointerdown=e=>{
    if(!regionBrush())return down(e);
    const region=regionAt(e);paintRegion(region);hoverRegion=region;drawWorld();sayBrush(region,true);
    if(e.pointerType==="touch")setTimeout(()=>{hoverRegion=null;drawWorld()},700);
  };
  worldFrame.onpointermove=e=>{
    if(!regionBrush())return move(e);
    ring.hidden=true;
    const region=regionAt(e);
    if(region!==hoverRegion){hoverRegion=region;drawWorld()}
    if(e.pointerType!=="touch")sayBrush(region);
  };
  worldFrame.onpointerleave=e=>{if(regionBrush()){hoverRegion=null;drawWorld();sayBrush()}if(leave)leave(e)};
}
// The thumbnails' painted area follows the warming/cooling choice.
for(const id of ["warmer","cooler"])$(id).addEventListener("click",()=>{studio.classList.toggle("cooling",brush<0);sayBrush()});
for(const id of ["undo","reset"])$(id).addEventListener("click",()=>sayBrush());
setBrushMode("spot");
scheduleHero();drawWorld();
