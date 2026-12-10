(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const openerWindow = window.opener;
  const canvas = $('preview');
  const pi = Math.PI;
  let model, gpu, flat, session, xrAvailable = false, xrStarting = false;
  let cameraStream=null, markerRun=0, cameraActive=false, markerFrame=0, markerGPU=null;
  let scale = 1, heading = 0, shiftX = 0, shiftZ = 0;
  let yaw = .69, pitch = .39, zoom = 1, focusX = 0, focusZ = 0;
  let dirty = false, lastModel = 0, primaryPointer = null, lastPointer;
  const fmt = n => n !== 0 && (Math.abs(n) < .001 || Math.abs(n) > 100000)
    ? n.toExponential(2).replace('.', ',') : n.toLocaleString('pl-PL', {maximumFractionDigits:3});
  const validTriple = v => Array.isArray(v) && v.length === 9 && v.every(Number.isFinite);

  function readModel(input) {
    if (!input || input.unit !== 'm' || !['Y','Z'].includes(input.up) ||
        !Array.isArray(input.triangles) || !input.triangles.length) throw Error('Brak siatki w metrach lub informacji o osi pionowej.');
    const low = [Infinity,Infinity,Infinity], high = [-Infinity,-Infinity,-Infinity];
    const normals = new Float32Array(input.triangles.length*3);
    let triangles=0;
    for (let idx=0;idx<input.triangles.length;idx++) {
      const tri=input.triangles[idx];
      if (!validTriple(tri)) throw Error('Siatka zawiera nieprawidłowy trójkąt.');
      const a=[tri[3]-tri[0],tri[4]-tri[1],tri[5]-tri[2]], b=[tri[6]-tri[0],tri[7]-tri[1],tri[8]-tri[2]];
      const max=Math.max(Math.abs(a[0]),Math.abs(a[1]),Math.abs(a[2]),Math.abs(b[0]),Math.abs(b[1]),Math.abs(b[2]));
      if(!max)continue;
      if(!Number.isFinite(max))throw Error('Zakres współrzędnych przekracza zakres liczbowy.');
      for(let j=0;j<3;j++){a[j]/=max;b[j]/=max;}
      const normal=[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      const norm=Math.hypot(...normal);
      if(!norm)continue;
      normals.set(normal.map(v=>v/norm),idx*3);triangles++;
      for (let i=0;i<9;i+=3) for (let j=0;j<3;j++) {
        low[j] = Math.min(low[j],tri[i+j]); high[j] = Math.max(high[j],tri[i+j]);
      }
    }
    if(!triangles)throw Error('Siatka nie zawiera trójkątów o dodatnim polu.');
    const dimensions = high.map((v,i) => v-low[i]);
    const unit = Math.max(...dimensions);
    if (!(unit > 0 && Number.isFinite(unit))) throw Error('Zakres współrzędnych nie określa mierzalnej bryły.');
    const data = new Float32Array(triangles*18);
    const upZ = input.up === 'Z';
    let end = 0;
    for (let idx=0;idx<input.triangles.length;idx++) {
      const tri=input.triangles[idx], j=idx*3;
      const nx=normals[j], ny=normals[j+1], nz=normals[j+2];
      if(nx===0 && ny===0 && nz===0)continue;
      for (let i=0;i<9;i+=3) {
        const x = (tri[i]-low[0]-dimensions[0]/2)/unit;
        const y = (tri[i+1]-low[1]-(upZ ? dimensions[1]/2 : 0))/unit;
        const z = (tri[i+2]-low[2]-(upZ ? 0 : dimensions[2]/2))/unit;
        data[end++]=x;data[end++]=upZ?z:y;data[end++]=upZ?-y:z;
        data[end++]=nx;data[end++]=upZ?nz:ny;data[end++]=upZ?-ny:nz;
      }
    }
    return {name:String(input.name || 'Model z generatora'), data, unit, previewScale:input.scaleMode==='preview',
      widths:upZ ? [dimensions[0],dimensions[1],dimensions[2]] : [dimensions[0],dimensions[2],dimensions[1]],
      omitted:input.triangles.length-triangles};
  }

  const identity = () => new Float32Array([1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1]);
  function transform(x,y,z,angle,k) {
    const c=Math.cos(angle),s=Math.sin(angle);
    return new Float32Array([c*k,0,-s*k,0, 0,k,0,0, s*k,0,c*k,0, x,y,z,1]);
  }
  function mul(a,b) {
    const m=new Float32Array(16);
    for(let j=0;j<4;j++) for(let i=0;i<4;i++) for(let k=0;k<4;k++) m[j*4+i]+=a[k*4+i]*b[j*4+k];
    return m;
  }
  function createGPU(gl) {
    function shader(type,source) {
      const sh=gl.createShader(type); gl.shaderSource(sh,source); gl.compileShader(sh);
      if (!gl.getShaderParameter(sh,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(sh));
      return sh;
    }
    const vs=shader(gl.VERTEX_SHADER,'attribute vec3 p,n;uniform mat4 mvp;uniform float angle;varying float light;void main(){float c=cos(angle),s=sin(angle);vec3 v=vec3(c*n.x+s*n.z,n.y,-s*n.x+c*n.z);light=0.57+0.43*abs(dot(v,normalize(vec3(-.37,.89,.33))));gl_Position=mvp*vec4(p,1.);}');
    const fs=shader(gl.FRAGMENT_SHADER,'precision mediump float;uniform vec3 color;varying float light;void main(){gl_FragColor=vec4(color*light,1.);}');
    const prog=gl.createProgram();gl.attachShader(prog,vs);gl.attachShader(prog,fs);gl.linkProgram(prog);
    if(!gl.getProgramParameter(prog,gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(prog));
    gl.deleteShader(vs);gl.deleteShader(fs);gl.useProgram(prog);
    const pos=gl.getAttribLocation(prog,'p'), normal=gl.getAttribLocation(prog,'n');
    const mat=gl.getUniformLocation(prog,'mvp'),tone=gl.getUniformLocation(prog,'color'),angle=gl.getUniformLocation(prog,'angle');
    function buffer(data) { const b=gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER,b); gl.bufferData(gl.ARRAY_BUFFER,data,gl.STATIC_DRAW); return b; }
    const parts=buffer(new Float32Array(0));
    const grid=[], ring=[];
    const point=(a,x,y,z)=>a.push(x,y,z,0,1,0);
    for(let i=-10;i<=10;i++){point(grid,i/5,-.002,-2);point(grid,i/5,-.002,2);point(grid,-2,-.002,i/5);point(grid,2,-.002,i/5);}
    for(let i=0;i<64;i++) point(ring,Math.cos(i*pi/32)*.07,.005,Math.sin(i*pi/32)*.07);
    const gridBuf=buffer(new Float32Array(grid)), ringBuf=buffer(new Float32Array(ring));
    let loaded = -1;
    gl.enable(gl.DEPTH_TEST);gl.enableVertexAttribArray(pos);gl.enableVertexAttribArray(normal);
    function draw(b,m,c,kind,count) {
      gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.vertexAttribPointer(pos,3,gl.FLOAT,false,24,0);gl.vertexAttribPointer(normal,3,gl.FLOAT,false,24,12);
      gl.uniformMatrix4fv(mat,false,m);gl.uniform3fv(tone,c);gl.uniform1f(angle,heading);gl.drawArrays(kind,0,count);
    }
    return {gl,
      mesh(m){if(loaded!==lastModel){gl.bindBuffer(gl.ARRAY_BUFFER,parts);gl.bufferData(gl.ARRAY_BUFFER,model.data,gl.STATIC_DRAW);loaded=lastModel;}
        draw(parts,m,[.83,.68,.45],gl.TRIANGLES,model.data.length/6);},
      floor(m){draw(gridBuf,m,[.66,.72,.66],gl.LINES,grid.length/6);},
      marker(m){draw(ringBuf,m,[.10,.93,.42],gl.LINE_LOOP,64);},
      release(){ for(const b of [parts,gridBuf,ringBuf]) gl.deleteBuffer(b);gl.deleteProgram(prog); }
    };
  }

  function camera(matrixWidth,matrixHeight) {
    const aspect=matrixWidth/matrixHeight;
    const v=identity(),c=Math.cos(yaw),s=Math.sin(yaw),cp=Math.cos(pitch),sp=Math.sin(pitch);
    v.set([c,-s*sp,s*cp,0, 0,cp,sp,0, -s,-c*sp,c*cp,0, 0,0,0,1]);
    const frame=zoom*1.32*Math.min(1,aspect);
    const proj=identity();proj[0]=frame/aspect;proj[5]=frame;proj[10]=-.05*zoom;
    const focusHeight=model.widths[2]/model.unit*.5*scale;
    return mul(mul(proj,v),transform(-focusX,-focusHeight,-focusZ,0,1));
  }
  function renderFlat(ctx,w,h,vp,matrix) {
    ctx.clearRect(0,0,w,h);
    const m=mul(vp,matrix), data=model.data, faces=[];
    function project(x,y,z){
      const depth=m[3]*x+m[7]*y+m[11]*z+m[15];
      if(depth<=.001)return null;
      return [(1+(m[0]*x+m[4]*y+m[8]*z+m[12])/depth)*w/2,(1-(m[1]*x+m[5]*y+m[9]*z+m[13])/depth)*h/2,(m[2]*x+m[6]*y+m[10]*z+m[14])/depth];
    }
    for(let i=0;i<data.length;i+=18){
      const pts=[i,i+6,i+12].map(k=>project(data[k],data[k+1],data[k+2]));
      if(pts.some(p=>!p))continue;
      const lum=.55+.45*Math.abs(data[i+4]*.9+data[i+3]*.35);
      faces.push({pts,z:pts[0][2]+pts[1][2]+pts[2][2],color:'rgb('+[211,173,115].map(x=>Math.round(x*lum)).join(',')+')'});
    }
    faces.sort((a,b)=>b.z-a.z);
    for(const {pts,color} of faces){ctx.beginPath();ctx.moveTo(...pts[0].slice(0,2));ctx.lineTo(...pts[1].slice(0,2));ctx.lineTo(...pts[2].slice(0,2));ctx.closePath();ctx.fillStyle=color;ctx.fill();}
  }
  function repaint() {
    if(dirty) return;dirty=true;
    requestAnimationFrame(()=>{
      dirty=false;if(!model || session || cameraActive) return;
      const dpr=Math.min(window.devicePixelRatio||1,2),w=Math.max(1,Math.round(canvas.clientWidth*dpr)),h=Math.max(1,Math.round(canvas.clientHeight*dpr));
      if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h;}
      const vp=camera(w,h),m=transform(shiftX/model.unit,0,shiftZ/model.unit,heading,scale);
      if(gpu){const gl=gpu.gl;gl.viewport(0,0,w,h);gl.clearColor(.91,.92,.88,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gpu.floor(vp);gpu.mesh(mul(vp,m));}
      else if(flat) renderFlat(flat,w,h,vp,m);
    });
  }
  function updateLabels(){
    $('size').textContent=model.widths.map(d=>fmt(d*scale)).join(' × ')+' m';
    $('angle').textContent=Math.round(heading*180/pi)+'°';
    const n=model.data.length/18;
    const noun=n===1?'trójkąt':n%10>=2&&n%10<=4&&!(n%100>=12&&n%100<=14)?'trójkąty':'trójkątów';
    $('count').textContent='Szerokość × głębokość × wysokość · '+n.toLocaleString('pl-PL')+' '+noun+(model.omitted?' · pominięto zerowe: '+model.omitted:'');
    repaint();
  }
  function adjustScale(input,other){
    const value=input.valueAsNumber,physical=model?.unit*value;
    if(!Number.isFinite(value)||!(value>0)||!Number.isFinite(Math.fround(physical))||!(Math.fround(physical)>0)){
      input.setCustomValidity('Wpisz dodatnią, skończoną skalę w zakresie grafiki 3D.');$('apply').disabled=true;return;
    }
    input.setCustomValidity('');other.setCustomValidity('');scale=value;other.value=input.value;$('apply').disabled=model.previewScale||!openerWindow||openerWindow.closed;updateLabels();
  }
  $('factor').oninput=()=>adjustScale($('factor'),$('xrFactor'));$('xrFactor').oninput=()=>adjustScale($('xrFactor'),$('factor'));
  function rotate(input,other){heading=Number(input.value)*pi/180;other.value=input.value;updateLabels();}
  $('turn').oninput=()=>rotate($('turn'),$('xrTurn'));$('xrTurn').oninput=()=>rotate($('xrTurn'),$('turn'));
  function offset(){const x=$('shiftX').valueAsNumber,z=$('shiftZ').valueAsNumber;if(Number.isFinite(Math.fround(x/model.unit))&&Number.isFinite(Math.fround(z/model.unit))){shiftX=x;shiftZ=z;repaint();}}
  $('shiftX').oninput=offset;$('shiftZ').oninput=offset;
  $('fit').onclick=()=>{focusX=shiftX/model.unit;focusZ=shiftZ/model.unit;zoom=1/scale;repaint();};
  $('apply').onclick=()=>{
    if(!model||model.previewScale||!openerWindow||openerWindow.closed||!$('factor').reportValidity())return;
    openerWindow.postMessage({type:'offgritt-ar-scale',factor:scale},'*');$('apply').disabled=true;$('status').textContent='Wysłano skalę do generatora.';window.close();
  };
  canvas.onpointerdown=e=>{if(primaryPointer!==null)return;primaryPointer=e.pointerId;lastPointer=[e.clientX,e.clientY];canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{if(e.pointerId!==primaryPointer)return;yaw-=(e.clientX-lastPointer[0])*.008;pitch=Math.max(-1.1,Math.min(1.45,pitch+(e.clientY-lastPointer[1])*.008));lastPointer=[e.clientX,e.clientY];repaint();};
  canvas.onpointerup=canvas.onpointercancel=()=>{primaryPointer=null;};
  function zoomBy(k){zoom=Math.min(100/scale,Math.max(.02/scale,zoom*k));repaint();}
  canvas.addEventListener('wheel',e=>{e.preventDefault();zoomBy(Math.exp(-.002*Math.sign(e.deltaY)*Math.min(240,Math.abs(e.deltaY))));},{passive:false});
  canvas.addEventListener('keydown',e=>{switch(e.key){case 'ArrowLeft':yaw-=.12;break;case 'ArrowRight':yaw+=.12;break;case 'ArrowUp':pitch=Math.min(1.45,pitch+.12);break;case 'ArrowDown':pitch=Math.max(-1.1,pitch-.12);break;case '+':case '=':zoomBy(1.15);break;case '-':zoomBy(1/1.15);break;default:return;}e.preventDefault();repaint();});
  new ResizeObserver(repaint).observe(canvas);
  try{const gl=canvas.getContext('webgl',{alpha:false,antialias:true});if(gl)gpu=createGPU(gl);else flat=canvas.getContext('2d');}
  catch(e){$('status').textContent='Błąd podglądu 3D: '+e.message;}

  function refreshXR(){
    $('startXR').disabled=!model||!xrAvailable||xrStarting||!!session||cameraActive;
    $('startMarker').disabled=!model||!!session||xrStarting||cameraActive||!navigator.mediaDevices?.getUserMedia;
  }
  async function checkXR(){
    try { xrAvailable=!!navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'); } catch {}
    $('xrInfo').textContent=xrAvailable?'W AR wskaż kamerą poziomą powierzchnię.':navigator.mediaDevices?.getUserMedia?'Wykrywanie podłoża przez WebXR jest niedostępne. Kamera może śledzić wydrukowany znacznik.':'Podgląd 3D jest dostępny. Ta przeglądarka lub ten adres nie udostępnia WebXR ani kamery.';
    refreshXR();
  }
  function receive(event) {
    if(!openerWindow||event.source!==openerWindow||event.data?.type!=='offgritt-ar-model')return;
    try {
      const fresh=readModel(event.data.model);
      model=fresh;lastModel++;scale=zoom=1;shiftX=shiftZ=heading=focusX=focusZ=0;
      for(const id of ['turn','xrTurn','shiftX','shiftZ'])$(id).value=0;
      for(const id of ['factor','xrFactor']){$(id).value=1;$(id).setCustomValidity('');}
      $('title').textContent=model.name;
      $('status').textContent=model.previewScale?'Produkcja tego modelu zachowuje skalę 1:1. Dolna krawędź wyznacza poziom podłoża.':'Wczytano model. Jego dolna krawędź wyznacza poziom podłoża.';
      document.querySelector('label[for="factor"]').textContent=model.previewScale?'Skala podglądu (×)':'Skala produkcyjna (×)';
      $('apply').hidden=model.previewScale;$('controls').disabled=false;$('apply').disabled=model.previewScale||openerWindow.closed;refreshXR();updateLabels();
    }catch(e){
      model=null;lastModel++;$('controls').disabled=true;$('apply').disabled=true;refreshXR();
      if(session)session.end().catch(()=>{});
      if(cameraActive)stopCamera();
      if(gpu){gpu.gl.clear(gpu.gl.COLOR_BUFFER_BIT|gpu.gl.DEPTH_BUFFER_BIT);}
      if(flat)flat.clearRect(0,0,canvas.width,canvas.height);
      $('title').textContent='Model w przestrzeni';$('size').textContent='Brak wymiarów.';$('count').textContent='';
      $('status').textContent='Nie udało się wczytać nowej siatki. '+e.message;
    }
  }
  window.addEventListener('message',receive);
  if(openerWindow){openerWindow.postMessage({type:'offgritt-ar-ready'},'*');}
  else $('status').textContent='Otwórz ten widok przyciskiem podglądu przestrzennego w generatorze, aby załadować swój model.';
  $('back').onclick=e=>{if(openerWindow&&!openerWindow.closed){e.preventDefault();openerWindow.focus();window.close();}};
  checkXR();

  function stopCamera(message='Kamera wyłączona.'){
    markerRun++;cameraActive=false;cancelAnimationFrame(markerFrame);
    if(cameraStream){cameraStream.getTracks().forEach(track=>track.stop());cameraStream=null;}
    const video=$('live');video.pause();video.srcObject=null;
    if(markerGPU){markerGPU.release();markerGPU=null;}
    canvas.hidden=false;$('markerView').hidden=true;$('orbitHint').hidden=false;$('markerHint').hidden=true;
    $('startMarker').hidden=false;$('stopMarker').hidden=true;$('fit').hidden=false;
    $('xrInfo').textContent=message;refreshXR();repaint();
  }
  function markerViewMatrix(pose){
    const r=pose.bestRotation,t=pose.bestTranslation;
    // POSIT uses x right, y up and camera depth positive away from the viewer.
    // Marker's printed x/y form the floor; height is directed toward the camera.
    return new Float32Array([r[0][0],r[1][0],-r[2][0],0, -r[0][2],-r[1][2],r[2][2],0,
      -r[0][1],-r[1][1],r[2][1],0, t[0]/1000,t[1]/1000,-t[2]/1000,1]);
  }
  async function startCamera(){
    if(cameraActive||session||xrStarting||!model)return;
    const token=++markerRun;cameraActive=true;refreshXR();
    $('startMarker').hidden=true;$('stopMarker').hidden=false;
    $('xrInfo').textContent='Oczekiwanie na dostęp do kamery…';
    try{
      if(typeof AR==='undefined'||typeof POS==='undefined')throw Error('Brak lokalnego detektora znaczników.');
      const stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:960},height:{ideal:720}}});
      if(markerRun!==token){stream.getTracks().forEach(t=>t.stop());return;}
      cameraStream=stream;for(const track of stream.getVideoTracks())track.addEventListener('ended',()=>{if(token===markerRun)stopCamera('Strumień kamery zakończony.');},{once:true});
      const video=$('live');video.srcObject=stream;await video.play();if(token!==markerRun)return;
      const detector=new AR.Detector(),scan=document.createElement('canvas'),scan2D=scan.getContext('2d',{willReadFrequently:true});
      const overlay=$('markerCanvas'),gl=overlay.getContext('webgl',{alpha:true,antialias:true,premultipliedAlpha:true});
      const cpu=gl?null:overlay.getContext('2d');if(gl)markerGPU=createGPU(gl);
      if(!scan2D||(!cpu&&!markerGPU))throw Error('Brak kontekstu graficznego.');
      let poseSolver, focal=0, previous=0, seen=null, previousAngle=0;
      canvas.hidden=true;$('markerView').hidden=false;$('orbitHint').hidden=true;$('markerHint').hidden=false;$('fit').hidden=true;
      $('xrInfo').textContent='AR ze znacznikiem · pozycja względem czarnego kwadratu 90 mm.';
      function frame(now){
        if(token!==markerRun||!model)return;
        markerFrame=requestAnimationFrame(frame);
        if(now-previous<(gl?50:120)||!video.videoWidth||video.readyState<2)return;
        previous=now;
        try{
          const ratio=Math.min(1,720/Math.max(video.videoWidth,video.videoHeight));
          const w=Math.max(1,Math.round(video.videoWidth*ratio)), h=Math.max(1,Math.round(video.videoHeight*ratio));
          const deg=$('cameraFov').valueAsNumber;
          if(!Number.isFinite(deg)||deg<20||deg>150){
            if(gl){gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);}else cpu.clearRect(0,0,overlay.width,overlay.height);
            $('markerHint').textContent='Wpisz poziomy kąt widzenia między 20° a 150°.';seen=null;return;
          }
          if(w!==scan.width||h!==scan.height||deg!==previousAngle||!poseSolver){
            scan.width=overlay.width=w;scan.height=overlay.height=h;previousAngle=deg;
            focal=w/(2*Math.tan(deg*pi/360));poseSolver=new POS.Posit(90,focal);
          }
          scan2D.drawImage(video,0,0,w,h);
          const marker=detector.detect(scan2D.getImageData(0,0,w,h)).find(m=>m.id===213);
          if(gl){gl.viewport(0,0,w,h);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);}
          else cpu.clearRect(0,0,w,h);
          let matrix=null;
          if(marker){
            const corners=marker.corners.map(p=>({x:p.x-w/2,y:h/2-p.y}));
            const pose=poseSolver.pose(corners);
            if(pose.bestTranslation[2]>0){const m=markerViewMatrix(pose);if(m.every(Number.isFinite))matrix=m;}
          }
          if(!!matrix!==seen){seen=!!matrix;$('markerHint').textContent=seen?'Znacznik wykryty. Model stoi na płaszczyźnie znacznika.':'Pokaż cały czarny kwadrat i jego biały margines. Model pojawi się po wykryciu znacznika.';}
          if(!matrix)return;
          const near=.005,far=Math.max(100,model.unit*scale*4+Math.abs(matrix[14])+10);
          const projection=new Float32Array([2*focal/w,0,0,0, 0,2*focal/h,0,0, 0,0,-(far+near)/(far-near),-1, 0,0,-2*far*near/(far-near),0]);
          const view=mul(projection,matrix),object=transform(shiftX,0,shiftZ,heading,scale*model.unit);
          if(markerGPU)markerGPU.mesh(mul(view,object));else renderFlat(cpu,w,h,view,object);
        }catch(e){stopCamera('Błąd śledzenia znacznika. '+e.message);}
      }
      markerFrame=requestAnimationFrame(frame);
    }catch(e){if(markerRun===token)stopCamera('Nie uruchomiono kamery. '+e.message);}
  }
  $('startMarker').onclick=startCamera;$('stopMarker').onclick=()=>stopCamera();
  window.addEventListener('pagehide',()=>{if(cameraActive)stopCamera();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&cameraActive)stopCamera();});

  // WebXR places the mesh in metres. The desktop orbit uses a separate, normalized camera.
  async function startXR(){
    if(!model||!xrAvailable||session||xrStarting)return;
    xrStarting=true;refreshXR();
    let active,renderer,hitSource,failed=false,pinned=null,nativeAnchor=null,hit=null,placement=0,firstSurface=false,placeRequested=false;
    function resetPlacement(){placement++;pinned=null;placeRequested=false;nativeAnchor?.delete();nativeAnchor=null;$('xrStatus').textContent='Skieruj telefon na poziome podłoże. Dotknij zielonego okręgu.';}
    try {
      active=await navigator.xr.requestSession('immersive-ar',{requiredFeatures:['hit-test'],optionalFeatures:['anchors','dom-overlay'],domOverlay:{root:document.body}});
      session=active;
      active.addEventListener('end',()=>{
        placement++;nativeAnchor?.delete();hitSource?.cancel();renderer?.release();session=null;xrStarting=false;
        document.body.classList.remove('immersive');$('xr-panel').hidden=true;refreshXR();repaint();
        if(!failed)$('xrInfo').textContent='Sesja AR zakończona. W podglądzie możesz zastosować skalę.';
      },{once:true});
      const gl=document.createElement('canvas').getContext('webgl',{alpha:true,antialias:true,xrCompatible:true});
      if(!gl)throw Error('WebGL jest niedostępny.');
      await gl.makeXRCompatible();renderer=createGPU(gl);
      const layer=new XRWebGLLayer(active,gl);active.updateRenderState({baseLayer:layer,depthNear:.02,depthFar:5000});
      const space=await active.requestReferenceSpace('local'),viewer=await active.requestReferenceSpace('viewer');
      hitSource=await active.requestHitTestSource({space:viewer});
      if(session!==active)return;
      document.body.classList.add('immersive');$('xr-panel').hidden=!active.domOverlayState;resetPlacement();
      $('placeAgain').onclick=resetPlacement;
      active.addEventListener('select',()=>{
        if(!hit || (pinned&&active.domOverlayState))return;
        placeRequested=true;
      });
      function frame(t,xrFrame){
        if(session!==active)return;
        active.requestAnimationFrame(frame);
        const pose=xrFrame.getViewerPose(space);hit=null;
        gl.bindFramebuffer(gl.FRAMEBUFFER,layer.framebuffer);gl.clearColor(0,0,0,0);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
        if(!pose || !model){placeRequested=false;return;}
        for(const result of xrFrame.getHitTestResults(hitSource)){
          const transform=result.getPose(space)?.transform;
          if(transform && transform.matrix[5]>.92){hit={result,transform};break;}
        }
        if(!firstSurface && hit){firstSurface=true;$('xrStatus').textContent='Wykryto poziomą powierzchnię. Dotknij ekranu, aby postawić model.';}
        if(placeRequested && hit){
          pinned=Array.from(hit.transform.matrix);nativeAnchor?.delete();nativeAnchor=null;
          const token=++placement;
          $('xrStatus').textContent='Model ustawiony na wskazanej powierzchni.';
          if(hit.result.createAnchor){
            try{hit.result.createAnchor().then(a=>{if(session===active&&placement===token)nativeAnchor=a;else a.delete();}).catch(()=>{});}catch{}
          }
        }
        placeRequested=false;
        const origin=nativeAnchor?xrFrame.getPose(nativeAnchor.anchorSpace,space)?.transform.matrix:pinned;
        for(const eye of pose.views){
          const v=layer.getViewport(eye);gl.viewport(v.x,v.y,v.width,v.height);
          const vp=mul(eye.projectionMatrix,eye.transform.inverse.matrix);
          if(origin)renderer.mesh(mul(mul(vp,origin),transform(shiftX,0,shiftZ,heading,model.unit*scale)));
          else if(!pinned && hit)renderer.marker(mul(vp,hit.transform.matrix));
        }
      }
      active.requestAnimationFrame(frame);
    }catch(e){
      failed=true;$('xrInfo').textContent='Nie uruchomiono wykrywania podłoża. '+e.message+' Podgląd 3D jest dostępny.';
      if(active && session===active)await active.end().catch(()=>{});
    }finally{xrStarting=false;refreshXR();}
  }
  $('startXR').onclick=startXR;$('endXR').onclick=()=>session?.end();
  $('xr-panel').addEventListener('beforexrselect',e=>e.preventDefault());
})();
