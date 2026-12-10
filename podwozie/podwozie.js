// Axonometric drawing derived from model-podstawy/render_podstawy.py.
// Machine coordinates are millimetres. X follows the wall, Y points into the room.
(() => {
  const section = document.getElementById("podwozie");
  if (!section) return;
  const svg = section.querySelector(".bc-svg");
  const play = section.querySelector("[data-bc-play]");
  const contact = section.querySelector("[data-bc-contact]");
  const buttons = [...section.querySelectorAll("[data-bc-mode]")];
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
  const narrow = window.matchMedia("(max-width: 680px)");
  const modes = {
    drive: ["Przejazd wzdłuż ściany", "Przy uniesionych stopkach cała rama przemieszcza się do kolejnego pola. Głowica pozostaje nisko.", "Cztery koła toczą się równolegle do ściany. Dwa z nich przenoszą napęd."],
    work: ["Cztery punkty podparcia", "Wysunięte belki rozszerzają podstawę w głąb pomieszczenia. Cztery stopy dociskają posadzkę i odciążają koła. Rama pozostaje w miejscu podczas ruchu głowicy.", "Nieruchoma rama na czterech wysuniętych stopach. Koła ponad podłogą, głowica przemieszcza się w obrębie pola."],
    tow: ["Jeden pakiet na dwóch kołach", "Po spięciu ramy i osprzętu dwa koła bierne trafiają do poprzecznych gniazd. Ciągniesz za wysuwany uchwyt na przeciwnym końcu. Napęd jezdny pozostaje na pakiecie.", "Dłoń obejmuje wysunięty uchwyt. Złożona rama porusza się w prawo na dwóch kołach biernych."],
  };
  const materials = {
    aluminium: ["#bbbcbd", "#e3e4e5", "#9c9d9e"],
    extrusion: ["#909192", "#c9cacb", "#6f7071"],
    dark: ["#323b39", "#58595a", "#202826"],
    steel: ["#6e6f70", "#a1a2a3", "#4e4f50"],
    red: ["#ad1922", "#db5353", "#791119"],
    cable: ["#292e2d", "#656667", "#222826"],
  };
  const defs = '<defs><linearGradient id="bc-wall" x1="0" y1="0" x2="0.82" y2="1"><stop stop-color="#f8f7f3"/><stop offset="1" stop-color="#e4e6df"/></linearGradient><linearGradient id="bc-floor" x1="0" y1="0" x2="0.2" y2="1"><stop stop-color="#e0e1da"/><stop offset="1" stop-color="#f4f3ef"/></linearGradient><linearGradient id="bc-rubber" x2=".8" y2="1"><stop stop-color="#565758"/><stop offset=".50" stop-color="#292a2b"/><stop offset="1" stop-color="#464748"/></linearGradient><marker id="bc-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M1 1L9 5L1 9" fill="none" stroke="#ad1922" stroke-width="1.6"/></marker></defs>';
  const wheel = {radius:101, width:51}; // Kenda K909 Grey, catalog envelope
  const wallProjection = {ux:.98, uy:.087, vx:-.48, vy:.265};
  // Look at the folded package from the wheel end so the transverse track is visible.
  const towingProjection = {ux:.80, uy:-.18, vx:.60, vy:.24};
  let projection = wallProjection;
  let mode="drive", paused=reduce.matches, elapsed=0, last=0, raf=0, visible=true;
  const towDuration = 5200;
  let finished = false;
  let origin, scale, frame, headNode, rotorNodes;
  const f=n=>Math.round(n*100)/100;
  const pts=arr=>arr.map(([x,y])=>f(x)+","+f(y)).join(" ");
  const poly=(ps,fill,stroke="none",width=.75)=>'<polygon points="'+pts(ps)+'" fill="'+fill+'" stroke="'+stroke+'" stroke-width="'+width+'" stroke-linejoin="round"/>';
  const line=(a,b,color,width=1,extra="")=>'<line x1="'+f(a[0])+'" y1="'+f(a[1])+'" x2="'+f(b[0])+'" y2="'+f(b[1])+'" stroke="'+color+'" stroke-width="'+width+'" '+extra+'/>';
  const path=(d,fill,color="none",width=1)=>'<path d="'+d+'" fill="'+fill+'" stroke="'+color+'" stroke-width="'+width+'" stroke-linecap="round" stroke-linejoin="round"/>';
  const circle=(c,r,fill)=>'<circle cx="'+f(c[0])+'" cy="'+f(c[1])+'" r="'+f(r)+'" fill="'+fill+'"/>';
  const txt=(x,y,t,anchor="start",size=13)=>'<text x="'+f(x)+'" y="'+f(y)+'" text-anchor="'+anchor+'" fill="#555657" font-family="inherit" font-size="'+size+'" font-weight="650">'+t+'</text>';
  const base=(x,y,z)=>[origin[0]+scale*(projection.ux*x+projection.vx*y), origin[1]+scale*(projection.uy*x+projection.vy*y-z)];
  let transform=(x,y,z)=>[x,y,z];
  const p=(x,y,z)=>base(...transform(x,y,z));
  const bline=(a,b,...rest)=>line(p(...a),p(...b),...rest);
  const local=(where,draw)=>{const prev=transform; transform=where; const result=draw(); transform=prev; return result;};
  function box(x,y,z,w,d,h,material) {
    const [main,top,side]=materials[material];
    const a=x-w/2,b=x+w/2,i=y-d/2,j=y+d/2,k=z-h/2,l=z+h/2;
    const end=projection===towingProjection?a:b;
    return poly([p(end,i,k),p(end,j,k),p(end,j,l),p(end,i,l)],side,"#4c4d4e",.45)
      +poly([p(a,j,k),p(b,j,k),p(b,j,l),p(a,j,l)],main,"#4c4d4e",.45)
      +poly([p(a,i,l),p(b,i,l),p(b,j,l),p(a,j,l)],top,"#6b6c6d",.4);
  }
  function extrusion(x,y,z,w,d,h,axis) {
    let out=box(x,y,z,w,d,h,"aluminium");
    if(axis==="z") for (const tx of [-w*.23,w*.23]) out+=bline([x+tx,y+d/2,z-h/2+5],[x+tx,y+d/2,z+h/2-5],"#6f7071",1.15);
    if(axis==="x") for (const tz of [-h*.23,h*.23]) out+=bline([x-w/2+3,y+d/2,z+tz],[x+w/2-3,y+d/2,z+tz],"#68696a",1);
    return out;
  }
  const circlePlane=(x,y,z,r,axis)=>{
    const points=[];
    for(let i=0;i<36;i++){const a=i*Math.PI/18;points.push(axis==="z"?p(x+r*Math.cos(a),y+r*Math.sin(a),z):p(x+r*Math.cos(a),y,z+r*Math.sin(a)));}
    return points;
  };
  function foot(x,y,down) {
    const bottom=down?0:48;
    let out=box(x,y,120,49,44,23,"steel")+bline([x,y,bottom+9],[x,y,149],"#636465",3);
    out+=poly(circlePlane(x,y,bottom+4,42,"z"),"#3b3c3d","#28292a",1);
    out+=poly(circlePlane(x,y,bottom+11,40,"z"),down?"#a82a2c":"#6d6e6f","#4a4b4c",.7);
    return out;
  }
  function tyre(x,y,z,driven,spinning) {
    const {radius:r,width:w}=wheel;
    const far=circlePlane(x,y-w/2,z,r,"y"), near=circlePlane(x,y+w/2,z,r,"y");
    let out=poly(far,"#7a7b7c","#555657",1.1);
    for(let i=0;i<36;i++)out+=poly([far[i],far[(i+1)%36],near[(i+1)%36],near[i]],i%2?"#8f9091":"#858687");
    out+=poly(near,"#78797a","#4a4b4c",.7);
    const fy=y+w/2+1;
    out+=poly(circlePlane(x,fy,z,r*.74,"y"),"#88898a","#767778",.6);
    out+=poly(circlePlane(x,fy,z,53,"y"),"#c9cacb","#5a5b5c",.9);
    const c=p(x,fy,z), u=p(x+1,fy,z), v=p(x,fy,z-1);
    out+='<g transform="matrix('+[u[0]-c[0],u[1]-c[1],v[0]-c[0],v[1]-c[1],c[0],c[1]].map(n=>Math.round(n*10000)/10000).join(" ")+')"><g '+(spinning?'data-bc-rotor="1"':'')+'>';
    for(let i=0;i<6;i++){
      const a=i*2*Math.PI/6; out+=circle([r*.36*Math.cos(a),r*.36*Math.sin(a)],r*.055,"#535455");
    }
    out+=line([0,-r*.74],[0,-r*.91],"#babbbc",5)+'</g></g>';
    out+=poly(circlePlane(x,fy+2,z,r*.18,"y"),driven?"#a52b31":"#646566","#4a4b4c",.8);
    return out;
  }
  function baseRail(x,down) {
    const axle=wheel.radius+(down?14:0), yEnds=down?600:430;
    let out="";
    for(const sign of [-1,1]){
      out+=box(x,-30+sign*yEnds*.65,125,24,yEnds*.69,70,"steel");
      out+=box(x,-30+sign*yEnds,122,45,38,77,"steel");
      out+=foot(x,-30+sign*yEnds,down);
    }
    out+=box(x,-30,125,30,700,80,"aluminium");
    for(const sign of [-1,1]){
      const y=-30+sign*304;
      out+=box(x,y+15,145,78,40,65,"steel");
      out+=box(x+50,y-10,axle,88,16,24,"dark");
      if(x>0)out+=box(x+44,y-54,axle+14,102,70,83,"dark");
      out+=tyre(x+77,y,axle,x>0,!down);
    }
    out+=box(x,70,179,73,125,20,"steel");
    return out+box(x,70,195,59,86,17,"red");
  }
  function head(x,y,z){
    let out=box(x,y,z,118,55,108,"red")+box(x+49,y+36,z,28,21,89,"steel");
    out+=box(x-77,y+24,z,12,52,79,"dark")+box(x+12,y,z+67,38,35,23,"dark");
    for(const dx of [-38,38])for(const dz of [-31,31])out+=circle(p(x+dx,y+29,z+dz),1.2,"#eee9df");
    return out;
  }
  function tablet(x,y,z){
    let out=box(x,y,z,160,20,112,"dark");
    const paper=[p(x-71,y+11,z+45),p(x+71,y+11,z+45),p(x+71,y+11,z-41),p(x-71,y+11,z-41)];
    out+=poly(paper,"#c3c4c5");
    for(let i=0;i<4;i++)out+=bline([x-52,y+13,z-19+i*12],[x+22,y+13,z-19+i*12],"#6c6d6e",.9);
    return out+circle(p(x+46,y+13,z+15),1.3,"#a71821");
  }
  function upright(down) {
    let out=baseRail(-467,down)+baseRail(467,down);
    out+=extrusion(0,70,207,935,42,38,"x");
    for(const x of [-467,467]){
      out+=extrusion(x,70,1040,38,43,1692,"z");
      for(const z of [680,1269])out+=box(x,70,z,46,49,27,"steel");
    }
    out+=extrusion(0,70,1870,972,43,38,"x");
    const z=down?1030:440;
    let carriage="";
    for(const x of [-467,467])carriage+=box(x,70,z,64,65,112,"dark");
    carriage+=extrusion(0,119,z,944,47,51,"x")+head(64,161,z+4);
    out+='<g data-bc-head="">'+carriage+'</g>';
    out+=box(524,70,1189,114,19,17,"dark")+tablet(620,72,1189);
    return out;
  }
  function guideBackground(){
    const wallY=-820, top=2600, left=-5700, right=5600;
    let out='<rect x="-200" y="-180" width="1300" height="940" fill="url(#bc-floor)"/>';
    out+=poly([base(left,wallY,-10),base(right,wallY,-10),base(right,wallY,top),base(left,wallY,top)],"url(#bc-wall)");
    out+=line(base(left,wallY,0),base(right,wallY,0),"#a9aaab",1.2);
    for(let x=-4000;x<4500;x+=1300){
      out+=line(base(x,wallY,0),base(x,wallY,top),"#d1d2d3",1);
      out+=line(base(x,wallY,0),base(x,3900,0),"#d7d8d9",.85);
    }
    for(const y of [420,1450,3000])out+=line(base(left,y,0),base(right,y,0),"#dedfd8",1);
    return out;
  }
  function field(x,title) {
    const y=-810, z1=240,z2=1620;
    const corners=[base(x-440,y,z1),base(x+440,y,z1),base(x+440,y,z2),base(x-440,y,z2)];
    let out=poly(corners,"#e1e2e3","#b8b9ba",.9);
    for(const side of [-1,1]) for(const z of [z1,z2]){
      const c=base(x+side*440,y,z);
      out+=line(c,[c[0]-side*9,c[1]-side*.8],"#797a7b",1.5);
      out+=line(c,[c[0],c[1]+(z===z1?-9:9)],"#797a7b",1.5);
    }
    const at=base(x-432,y,z2+65);
    return out+txt(at[0],at[1],title);
  }
  function groundShadow(x,y,r,d) {
    const ps=[];for(let i=0;i<48;i++){const a=i*Math.PI/24;ps.push(base(x+r*Math.cos(a),y+d*Math.sin(a),0));}
    return poly(ps,"#454647") ;
  }
  function routeArrow(x1,x2,y){
    return line(base(x1,y,4),base(x2,y,4),"#ab232c",2.5,'marker-end="url(#bc-arrow)"');
  }
  function folded(){
    // Geometry from Scene.packed() in model-podstawy/render_podstawy.py (mm).
    const r=wheel.radius, angle=35*Math.PI/180, pivot=-432;
    const tilt=(x,y,z)=>[pivot+(x-pivot)*Math.cos(angle)-(z-r)*Math.sin(angle), y, r+(x-pivot)*Math.sin(angle)+(z-r)*Math.cos(angle)];
    const railOffset=97, hubOffset=61;
    let handle;
    function wheelModules(side){
      const railY=side*railOffset, wheelY=railY+side*hubOffset;
      let layer="";
      for(const [x,z,powered] of [[245,138,true],[pivot,r,false]]){
        let bracket=box(x,railY,z,50,40,43,"steel");
        bracket+=box(x,railY+side*26,z,38,12,39,"dark");
        bracket+=bline([x,railY,z],[x,railY+side*62,z],"#727578",14*scale);
        if(powered){
          bracket+=box(x,railY-side*27,z,48,43,49,"red");
          bracket+=bline([x,railY-side*47,z],[x,railY-side*88,z],"#393b3c",40*scale);
        }
        const casing=tyre(x,wheelY,z,powered,!powered);
        layer+=side<0 ? casing+bracket : bracket+casing;
      }
      return layer;
    }
    const components=local(tilt,()=>{
      // Painter's order: far wheels, chassis, then the wheels facing the viewer.
      let out=wheelModules(-1);
      for(const y of [-railOffset,railOffset]){
        out+=box(0,y,91,700,30,80,"aluminium");
        out+=box(0,y,91,896,20,70,"steel");
        out+=extrusion(0,y,141,970,41,36,"x");
        for(let tier=0;tier<3;tier++)out+=extrusion(-77,y*.68,149+41*tier,590,41,38,"x");
        out+=bline([397,y,98],[805,y,98],"#6e6f70",18*scale);
        out+=bline([397,y-2,101],[805,y-2,101],"#d7d8d9",3*scale);
      }
      out+=head(-79,-18,186)+tablet(294,-25,176);
      for(const x of [-310,284]){
        out+=box(x,0,251,20,234,7,"dark");
        for(const y of [-109,109])out+=box(x,y,191,17,6,125,"dark")+box(x,y,221,19,13,24,"red");
      }
      out+=bline([-68,75,252],[-68,75,292],"#373839",12*scale);
      out+=bline([69,75,252],[69,75,292],"#373839",12*scale);
      out+=bline([-68,75,292],[69,75,292],"#373839",20*scale);
      out+=bline([805,-97,98],[805,97,98],"#323334",26*scale);
      handle=p(805,0,98);
      return out+wheelModules(1);
    });
    // A detail of the grip keeps the folded frame and the rolling pair in view.
    const glove = '<g transform="translate('+f(handle[0])+' '+f(handle[1])+')">'+
      path("M6 -8 L18 -19 L29 -12 L18 0 Z","#595a5b","#343536",1.3)+
      path("M-8 -3 Q-7 -8 -2 -12 Q3 -15 8 -12 L13 -14 L19 -7 L12 1 Q8 6 3 6 L-3 5 Q-8 4 -8 -3Z","#dddeda","#353637",1.4)+
      path("M-8 -3 L-5 1 Q-3 4 -1 1 M-4 -5 L-1 -1 Q1 2 3 0 M0 -7 L3 -3 Q5 0 7 -2 M9 -9 Q7 -11 4 -8 L1 -5","#d4d5d2","#626364",1)+
      '</g>';
    return components+glove;

  }
  function drawing(){
    projection=mode==="tow"?towingProjection:wallProjection;
    origin=mode==="tow"?[363,387]:[mode==="work"?441:327,408];
    scale=mode==="tow"?.34:.207;
    let scene=guideBackground();
    if(mode!=="tow"){
      scene+=field(mode==="drive"?-150:0,mode==="drive"?"Pole A":"Pole pracy");
      if(mode==="drive")scene+=field(1070,"Pole B")+routeArrow(530,1130,945);
    }else{
      scene+=routeArrow(-600,10,750);
    }
    let rig="";
    if(mode==="tow"){
      rig+='<g opacity=".08">'+groundShadow(-160,0,365,128)+'</g>';
      for(const y of [-158,158]){
        rig+='<g opacity=".22">'+groundShadow(-432,y,46,21)+'</g>';
        rig+='<g opacity=".4">'+groundShadow(-432,y,20,12)+'</g>';
      }
      rig+=folded();
    }else{
      rig+='<g opacity=".09">'+groundShadow(0,0,700,460)+'</g>'+upright(mode==="work");
    }
    const desc=modes[mode];
    svg.innerHTML='<title id="bc-title">'+desc[0]+'</title><desc id="bc-desc">'+desc[2]+'</desc>'+defs+scene+'<g data-bc-machine="">'+rig+'</g>';
    const box=mode==="tow"?(narrow.matches?"100 24 650 454":"0 10 880 478"):
      (narrow.matches?"142 -28 570 544":"-5 -28 890 544");
    svg.setAttribute("viewBox",box);
    frame=svg.querySelector("[data-bc-machine]");
    headNode=svg.querySelector("[data-bc-head]");
    rotorNodes=[...svg.querySelectorAll("[data-bc-rotor]")];
  }
  function showContact() {
    if(!contact)return;
    const working=mode==="work", towing=mode==="tow";
    const cx=51, cy=working?46:57, size=28;
    const shaftX=116, soleY=working?85:63;
    let drawing=line([12,87],[145,87],"#444546",2);
    for(let x=14;x<145;x+=10)drawing+=line([x,88],[x-4,92],"#a7a8a9",1);
    drawing+=circle([cx,cy],size,"#767778")+circle([cx,cy],15,"#d2d3d4")+circle([cx,cy],4,mode==="drive"?"#a61922":"#5e5f60");
    for(let j=0;j<6;j++)drawing+=circle([cx+10*Math.cos(j*Math.PI/3),cy+10*Math.sin(j*Math.PI/3)],1.5,"#606162");
    if(!towing){
      drawing+=path("M51 "+cy+" L51 25 L116 25","none","#4b4c4d",5);
      drawing+=path("M107 20 L125 20 L125 32 L107 32 Z","#8e8f90","#565758");
      drawing+=line([shaftX,30],[shaftX,soleY-6],"#6f7071",3);
      drawing+=path("M104 "+(soleY-6)+" L128 "+(soleY-6)+" L131 "+soleY+" L101 "+soleY+" Z",working?"#af1820":"#7c7d7e","#4f5051");
    }
    if(working)drawing+=line([116,47],[116,72],"#af1820",2.5,'marker-end="url(#bc-arrow)"');
    else if(towing)drawing+=path("M51 57 L100 25 L121 11","none","#616263",5);
    else drawing+=line([84,72],[120,72],"#af1820",2,'marker-end="url(#bc-arrow)"');
    contact.innerHTML='<svg viewBox="0 0 154 99" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">'+drawing+'</svg><span>'+
      (working?"Stopka na posadzce":towing?"Bierna para na posadzce":"Stopka uniesiona")+'</span>';
  }
  function paint(){
    const t=mode==="tow" ? Math.min(elapsed/towDuration, 1) : (elapsed%6800)/6800;
    // End positions are held briefly so the viewer can inspect both footprints.
    const s=Math.min(1,Math.max(0,(t-.10)/.75));
    const u=s*s*(3-2*s);
    const travel=mode==="drive"?1070*u:mode==="tow"?(-200+500*u):0;
    frame.setAttribute("transform","translate("+f(projection.ux*scale*travel)+" "+f(projection.uy*scale*travel)+")");
    if(headNode&&mode==="work")headNode.setAttribute("transform","translate(0 "+f(48*Math.cos(t*2*Math.PI))+")");
    // In the tilted package the rotation axis is unchanged; screen clockwise
    // rotation moves the tread towards the rear at the contact patch.
    const ang=travel/wheel.radius*180/Math.PI;
    for(const rotor of rotorNodes)rotor.setAttribute("transform","rotate("+f(ang)+")");

  }
  function tick(now){
    if(last)elapsed+=Math.min(80,now-last);
    last=now;
    if(mode==="tow" && elapsed>=towDuration){
      elapsed=towDuration;
      finished=true;
      paint();
      playback();
      return;
    }
    paint();raf=requestAnimationFrame(tick);
  }
  function playback(){
    cancelAnimationFrame(raf);raf=0;last=0;
    play.textContent=finished?"Powtórz":paused?"Odtwórz":"Pauza";
    play.setAttribute("aria-label",finished?"Powtórz transport":paused?"Odtwórz animację":"Wstrzymaj animację");
    play.dataset.paused=String(paused || finished);
    if(!finished&&!paused&&visible&&!document.hidden)raf=requestAnimationFrame(tick);
  }
  function setMode(value){
    mode=value; elapsed=0; finished=false;
    for(const btn of buttons)btn.setAttribute("aria-pressed",String(btn.dataset.bcMode===value));
    const info=modes[value];
    section.querySelector("[data-bc-caption]").textContent=info[0];
    section.querySelector("[data-bc-detail]").textContent=info[1];
    drawing();showContact();paint();playback();
  }
  for(const btn of buttons)btn.addEventListener("click",()=>setMode(btn.dataset.bcMode));
  play.addEventListener("click",()=>{
    if(finished){ finished=false; elapsed=0; paused=false; paint(); }
    else { paused=!paused; }
    playback();
  });
  reduce.addEventListener("change",()=>{paused=reduce.matches;playback();});
  narrow.addEventListener("change",()=>{drawing();paint();});
  document.addEventListener("visibilitychange",playback);
  if("IntersectionObserver" in window){
    const observer=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;playback();});
    observer.observe(svg);
  }
  setMode(new URLSearchParams(location.search).get("tryb")==="transport"?"tow":mode);
})();
