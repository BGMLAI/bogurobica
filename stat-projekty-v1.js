(()=>{
'use strict';
const tag=document.currentScript;
if(!tag||window!==top||window.__agregaty||navigator.globalPrivacyControl||navigator.doNotTrack==='1'||navigator.webdriver&&!location.search.includes('pomiar_test=1'))return;
window.__agregaty=true;
const test=new URLSearchParams(location.search).get('pomiar_test')==='1';
let active=null,ms=0,sec=0,depth=0,begun=false,done=false;
function emit(e,v=1){
 const body=new URLSearchParams({p:tag.dataset.page,e,v,test:test?'1':'0'});
 fetch('https://aomt.pl/rodzina/projekty-v1.php',{method:'POST',credentials:'omit',referrerPolicy:'no-referrer',keepalive:true,body}).catch(()=>{});
}
function source(){
 if(!document.referrer)return 'direct';
 const h=new URL(document.referrer).hostname.replace(/^www\./,'');
 if(h===location.hostname.replace(/^www\./,''))return 'internal';
 if(['aomt.pl','offgrit.pl','parametric.re','bogurobica.pl'].includes(h))return 'projects';
 if(/(^|\.)(google|bing|duckduckgo)\./.test(h))return 'search';
 if(/(^|\.)(facebook|instagram|linkedin|tiktok|youtube)\./.test(h))return 'social';
 return 'other';
}
function tick(){
 if(active===null)return;
 const t=performance.now();
 ms+=Math.min(30000,t-active);active=t;
 const delta=Math.floor(ms/1000)-sec;
 if(delta>0){sec+=delta;emit('visible',delta)}
}
function visibility(){
 if(done)return;
 if(document.hidden){tick();active=null;return}
 if(!begun){emit(source());begun=true}
 if(active===null)active=performance.now();
}
document.addEventListener('visibilitychange',visibility);
addEventListener('pageshow',ev=>{if(ev.persisted){done=begun=false;depth=sec=ms=0;visibility()}});
addEventListener('pagehide',()=>{
 if(!begun||done)return;
 tick();done=true;active=null;
 emit(sec<10?'under10':sec<60?'under60':sec<180?'under180':'long');
});
addEventListener('scroll',()=>{
 const range=document.documentElement.scrollHeight-innerHeight;
 if(range<50||!begun||done)return;
 for(const n of [25,50,75,90])if(n>depth&&scrollY*100>=range*n){depth=n;emit('scroll'+n)}
},{passive:true});
document.addEventListener('click',ev=>{
 const a=ev.target.closest?.('a[href]');
 if(!a)return;
 const u=new URL(a.href,location.href);
 if(a.hasAttribute('download')||/\.(pdf|stl|zip|step|dxf|glb|obj|3mf|svg|dwg|7z|stp|usdz)$/i.test(u.pathname))emit('download');
 else if(['mailto:','tel:'].includes(u.protocol))emit('contact');
 else if(u.hostname!==location.hostname)emit('out');
},true);
document.addEventListener('submit',()=>emit('submit'),true);
const videos=new WeakSet();
document.addEventListener('playing',ev=>{if(ev.target.tagName==='VIDEO'&&!ev.target.srcObject&&!videos.has(ev.target)){videos.add(ev.target);emit('play')}},true);
document.addEventListener('ended',ev=>{if(videos.has(ev.target))emit('ended')},true);
visibility();setInterval(tick,15000);
})();
