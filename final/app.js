"use strict";
const $ = id => document.getElementById(id);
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
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode:node=>node.parentElement.closest("#unitToggle,.ramp")?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT});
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
  [0,2,4,6,8].forEach((v,k)=>{ticks[k].textContent=+temp(v).toFixed(1)+(k===4?"+ °"+tempUnit:"")});
  document.querySelector(".legend").dataset.unit=tempUnit;
}
$("unitToggle").onclick=()=>{ 
  tempUnit=tempUnit==="C"?"F":"C"; 
  $("unitToggle").setAttribute("aria-pressed",tempUnit==="F"); 
  $("unitToggle").setAttribute("aria-label",tempUnit==="C"?"Switch to Fahrenheit":"Switch to Celsius"); 
  convertStaticTemps(); drawLegend(); 
  $("actualMean").textContent=fmt(modelMean,2); $("globalMean").textContent=fmt(targetWarming,2); updateHeroLevel(); styleRing(); updateRegionStep(); drawWorld(); if(picked&&revealed)showPin(); 
  if(revealed){ showScore(Math.round(accuracy(paint)),Math.round(accuracy(uniform))); } 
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
document.querySelector(".mean-goal").style.left=targetWarming/meanScale*100+"%";
const startingWarming = 1.5;
const uniform = new Float64Array(size).fill(targetWarming);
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

const hero=$("earth"),heroCtx=hero.getContext("2d"),heroSection=$("start");
const heroColor=d3.interpolateRgbBasis(["#63a9ed","#766cb4","#cf535a","#ef624e"]);
const openingDuration=3500;
let angle=-22,level=0,scrollLevel=0,elapsed=0,heroInView=true,lastHero=null,heroRequest=0;
function updateHeroLevel(){
  level=2*Math.max(scrollLevel,elapsed/openingDuration);
  $("warming").textContent=fmt(level);
  $("era").textContent=level<.03?"1850–1900 reference":level>1.96?"A "+fmt(targetWarming)+" world · CMIP6 warming level":"Global warming level · relative to 1850–1900";
}
function drawHero(){
  const n=hero.width, c=heroCtx, r=n*.455, p=globeProjection(n,[angle,17],r);
  c.clearRect(0,0,n,n);
  const hue=heroColor(level/2);
  c.beginPath();c.arc(n/2,n/2,r,0,2*Math.PI);c.fillStyle=hue;c.fill();
  c.save();c.beginPath();d3.geoPath(p,c)(land);c.clip();c.fillStyle="rgba(22,44,52,.30)";
  for(let y=Math.floor(n/2-r);y<n/2+r;y+=5)for(let x=Math.floor(n/2-r)+(y%2)*2;x<n/2+r;x+=5)c.fillRect(x,y,1.4,1.4);
  c.restore();line(c,p,graticule,"#35546868",.8);line(c,p,land,"#253c48",1.5);
  const shade=c.createRadialGradient(n*.39,n*.34,n*.10,n*.52,n*.55,r*1.05);
  shade.addColorStop(0,"rgba(255,255,235,.15)");shade.addColorStop(.78,"rgba(18,37,49,.04)");shade.addColorStop(1,"rgba(18,37,49,.34)");
  c.beginPath();c.arc(n/2,n/2,r,0,2*Math.PI);c.fillStyle=shade;c.fill();
  c.strokeStyle="#aac1c369";c.lineWidth=1;c.beginPath();c.arc(n/2,n/2,r+10,0,2*Math.PI);c.stroke();
  for(let k=0;k<120;k++){const a=k*Math.PI/60,L=k%10?3:8;c.beginPath();c.moveTo(n/2+Math.cos(a)*(r+14),n/2+Math.sin(a)*(r+14));c.lineTo(n/2+Math.cos(a)*(r+14+L),n/2+Math.sin(a)*(r+14+L));c.stroke()}
}
function animateHero(now){
  heroRequest=0;
  if(!heroInView||document.hidden||reducedMotion.matches){lastHero=null;return}
  if(lastHero===null)lastHero=now;
  if(now-lastHero>=55){
    const step=Math.min(now-lastHero,100);
    elapsed=Math.min(elapsed+step,openingDuration);
    angle+=step*.0025;
    updateHeroLevel();drawHero();
    lastHero=now;
  }
  heroRequest=requestAnimationFrame(animateHero);
}
function scheduleHero(){
  if(!heroInView||document.hidden||reducedMotion.matches){
    cancelAnimationFrame(heroRequest);
    heroRequest=0;lastHero=null;
  }
  if(!heroInView||document.hidden||heroRequest)return;
  drawHero();
  if(!reducedMotion.matches)heroRequest=requestAnimationFrame(animateHero);
}
new IntersectionObserver(entries=>{heroInView=entries[0].isIntersecting;scheduleHero()}).observe(hero);
document.addEventListener("visibilitychange",scheduleHero);reducedMotion.addEventListener("change",scheduleHero);
function scrollOpening(){
  const box=heroSection.getBoundingClientRect();
  scrollLevel=clamp(-box.top/Math.max(1,box.height-innerHeight*.88),0,1);
  updateHeroLevel();
  if(reducedMotion.matches&&heroInView)drawHero();
}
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
    if(distance<brushRadius)paint[i]=clamp(paint[i]+brush*amount*(1-distance/brushRadius),0,12);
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
  for(let i=0;i<size;i++)if(region.weight[i])paint[i]=clamp(paint[i]+brush*regionStep*region.weight[i],0,12);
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
world.onpointerdown=e=>{
  const [x,y]=position(e,world),lon=x*360-180,lat=90-y*180;world.setPointerCapture(e.pointerId);
  if(!revealed){saveBrush();dab(lon,lat);drawGesture={kind:"paint",last:[lon,lat]}}
  else if(Math.abs(x-fraction)<.045){drawGesture={kind:"swipe"}}
  else{pin=[lon,lat];picked=true;drawWorld();showPin()}
};
world.onpointermove=e=>{
  moveRing(e);
  if(!drawGesture)return;const [x,y]=position(e,world),point=[x*360-180,90-y*180];
  if(drawGesture.kind==="swipe"){fraction=x;drawWorld()}
  else if(paintDistance(...drawGesture.last,...point)>1){drag(drawGesture.last,point);drawGesture.last=point}
};
world.onpointerup=world.onpointercancel=world.onlostpointercapture=()=>{drawGesture=null};
world.onpointerleave=()=>{if(!drawGesture)ring.hidden=true};
styleRing();
function accuracy(values){return 100*d3.sum(values,(v,i)=>Math.abs(v-fields.annual[i])<=.5?area[i]:0)/totalArea}

function showPin() {
  const i = cell(...pin);
  const userValue = paint[i];
  const modelValue = fields.annual[i];
  const diff = modelValue - userValue;
  $("pinPlace").textContent = coordinates(i);
  $("pinValues").textContent = "You " + fmt(userValue) + " · Model " + fmt(modelValue);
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
// Summarise the painting by 30° band: where it matched best, and where the model differed most.
function bandReport(){
  const match=new Float64Array(6),mine=new Float64Array(6),model=new Float64Array(6),total=new Float64Array(6);
  for(let i=0;i<size;i++){
    const b=Math.floor((latAt(i)+90)/30),w=area[i];total[b]+=w;mine[b]+=paint[i]*w;model[b]+=fields.annual[i]*w;
    if(Math.abs(paint[i]-fields.annual[i])<=.5)match[b]+=w;
  }
  const bands=d3.range(6).map(b=>({b,share:match[b]/total[b],mine:mine[b]/total[b],model:model[b]/total[b]}));
  return {best:d3.greatest(bands,d=>d.share),surprise:d3.greatest(bands,d=>Math.abs(d.model-d.mine))};
}
function showScore(you,flat){
  const lead=you-flat,{best,surprise}=bandReport();
  $("verdict").textContent=lead>=3?"You read the planet well.":lead>-3?"A fair start. Real warming is less even than it looks.":"Not quite! Compare your guess with the actual map.";
  $("numYou").textContent=you+"%";$("barYou").style.width=you+"%";
  $("flatMark").style.left=flat+"%";$("flatLabel").textContent="Same "+fmt(targetWarming)+" everywhere: "+flat+"%";
  $("bestBand").textContent=bandNames[best.b]+" · "+Math.round(best.share*100)+"% matched";
  $("surpriseBand").textContent=bandNames[surprise.b]+" · model "+fmt(surprise.model)+", you "+fmt(surprise.mine);
}
function setReveal(value){
  revealed=value;ring.hidden=true;setMenu(false);
  for(const id of ["brushTools","altPaint","regionMenu"])$(id).hidden=value;
  for(const id of ["compareTools","results","cut"])$(id).hidden=!value;
  if(value){
    // Score the painted pattern at the same +2°C mean as the uniform guess.
    const offset=targetWarming-avg(paint);
    $("shiftNote").hidden=Math.abs(offset)<.005;
    if(!$("shiftNote").hidden){
      saveBrush();paint=paint.map(v=>Math.max(0,v+offset));
      $("shiftNote").textContent="Your map averaged "+fmt(targetWarming-offset,2)+", so we shifted it "+fmt(offset,2)+" to compare at "+fmt(targetWarming)+". Same pattern.";
    }
    if($("calendar").hidden){
      $("calendar").hidden=false;
      document.querySelector('nav a[href="#calendar"]').hidden=false;
      exploreInit();
    }
    const wrong=d3.maxIndex(paint,(v,i)=>Math.abs(v-fields.annual[i]));
    pin=[lonAt(wrong),latAt(wrong)];picked=true;showPin();
    const paintedCell=d3.maxIndex(paint,v=>Math.abs(v-startingWarming));
    const paintedColumn=paintedCell%cols;
    fraction=clamp((paintedColumn+2)/cols,.5,.995);
    setLeft("mine");
    showScore(Math.round(accuracy(paint)),Math.round(accuracy(uniform)));
  }
  drawWorld();
}
$("reveal").onclick=()=>setReveal(true);$("edit").onclick=()=>setReveal(false);
let leftMode="mine";
function setLeft(mode){leftMode=mode;$("leftMine").setAttribute("aria-pressed",mode==="mine");$("leftUniform").setAttribute("aria-pressed",mode==="uniform");drawWorld()}
$("leftMine").onclick=()=>setLeft("mine");$("leftUniform").onclick=()=>setLeft("uniform");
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
barGroups.append("rect").attr("x",k=>chartX(k)).attr("width",chartX.bandwidth()).attr("y",chartY(0)).attr("height",0).attr("rx",4);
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
  barGroups.select("rect").transition(t).attr("y",v=>chartY(v)).attr("height",v=>chartY(0)-chartY(v)).attr("fill",v=>palette(v));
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
  pacific:r=>{const lo=d3.min(r.seasons),hi=d3.max(r.seasons);return [`Every season warms the same: ${fmt(lo)} to ${fmt(hi)}.`,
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
function onScroll(){scrollOpening();syncExplore()}
window.addEventListener("scroll",onScroll,{passive:true});window.addEventListener("resize",onScroll);
scrollOpening();scheduleHero();drawWorld();
