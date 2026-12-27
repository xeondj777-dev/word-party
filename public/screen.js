const code = new URLSearchParams(location.search).get("code");
const socket = io();
const qr = document.getElementById("tvqr");
const qrError = document.getElementById("qrerror");
document.getElementById("sessioncode").textContent = code ? "КОД " + code : "";

async function loadQr() {
  if (!code) { qrError.hidden = false; qrError.textContent = "Немає коду події в адресі сторінки."; return; }
  try {
    const response = await fetch(`/api/sessions/${encodeURIComponent(code)}/qr?ts=${Date.now()}`, { cache: "no-store" });
    const data = await response.json();
    if (!response.ok || !data.dataUrl) throw new Error(data.error || "QR-код поки недоступний");
    qr.onload = () => { qrError.hidden = true; };
    qr.onerror = () => { qrError.hidden = false; qrError.textContent = "Не вдалося показати QR-код. Оновіть сторінку."; };
    qr.src = data.dataUrl;
  } catch (error) {
    qrError.hidden = false;
    qrError.textContent = "Не вдалося завантажити QR-код. Повторюємо…";
    setTimeout(loadQr, 2500);
  }
}
loadQr();
socket.emit("join-session", code);
socket.on("join-error", message => { document.getElementById("question").textContent = message; });

// 20 fixed, mirrored slots. The central QR zone is intentionally kept empty.
const placements = [
 [8,19],[22,19],[78,19],[92,19],
 [8,40],[22,40],[78,40],[92,40],
 [8,61],[22,61],[78,61],[92,61],
 [8,82],[22,82],[78,82],[92,82],
 [38,10],[62,10],[38,92],[62,92]
];
let latestState=null, rotationTimer=null, hideTimer=null, fillersVisible=true, settingsKey="";
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function shuffle(items){const a=items.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function currentSettings(){return Object.assign({fillersEnabled:true,fillerCount:3,fillerInterval:12,fillerDuration:10},latestState?.settings||{});}
function makeBatch(){
 if(!latestState||!latestState.live)return [];
 const settings=currentSettings();
 const fillers=settings.fillersEnabled&&fillersVisible?shuffle(window.WORD_PARTY_FILLERS||[]).slice(0,settings.fillerCount).map(text=>({text,kind:"filler"})):[];
 const guestLimit=Math.max(0,20-fillers.length);
 const guests=shuffle(latestState.answers.filter(a=>a.status==="approved")).slice(0,guestLimit).map(a=>({text:a.text,kind:"guest"}));
 return shuffle([...fillers,...guests]).slice(0,20);
}
function ornamentMetrics(text){
 const len=Array.from(text).length;
 // Responsive sizing: large on 4K, but constrained on 1080p to preserve spacing.
 const base=Math.min(300,Math.max(190,window.innerWidth*.095));
 const diameter=Math.min(320,base+Math.min(28,Math.max(0,len-18)*1.15));
 const font=Math.max(22,Math.min(38,base*.125+8-len*.12));
 return {diameter:Math.round(diameter),font:font.toFixed(1)};
}
function renderBatch(){
 const cloud=document.getElementById("cloud");
 if(!latestState||!latestState.live){cloud.innerHTML='<span class="tv-wait">ШОУ НА ПАУЗІ</span>';return;}
 const batch=makeBatch();
 if(!batch.length){cloud.innerHTML='<span class="tv-wait">Очікуємо на ваші відповіді…</span>';return;}
 cloud.innerHTML=batch.map((item,i)=>{
  const p=placements[i%placements.length],m=ornamentMetrics(item.text);
  const klass=item.kind==="guest"?"audience":"filler";
  return `<div class="tv-ornament ${klass} o${i%6}" style="left:${p[0]}%;top:${p[1]}%;--orn-diameter:${m.diameter}px;--orn-font:${m.font}px;--pulse-delay:${(i%20)*0.62}s"><span class="ornament-cap"></span><span class="ornament-text">${esc(item.text)}</span></div>`;
 }).join("");
}
function scheduleRotation(){
 if(rotationTimer)clearInterval(rotationTimer);if(hideTimer)clearTimeout(hideTimer);
 const settings=currentSettings();
 fillersVisible=Boolean(settings.fillersEnabled&&settings.fillerCount>0);
 renderBatch();
 if(!settings.fillersEnabled||settings.fillerCount===0)return;
 const interval=Math.max(5,Number(settings.fillerInterval)||12)*1000;
 const duration=Math.min(interval,Math.max(2,Number(settings.fillerDuration)||10)*1000);
 hideTimer=setTimeout(()=>{fillersVisible=false;renderBatch();},duration);
 rotationTimer=setInterval(()=>{
  fillersVisible=true;renderBatch();
  if(hideTimer)clearTimeout(hideTimer);
  hideTimer=setTimeout(()=>{fillersVisible=false;renderBatch();},duration);
 },interval);
}
socket.on("state",s=>{
 latestState=s;document.getElementById("question").textContent=s.question;
 const live=document.getElementById("live");live.textContent=s.live?"● НАЖИВО":"Ⅱ ПАУЗА";live.style.color=s.live?"#7df0bd":"#ffd477";
 const approved=s.answers.filter(a=>a.status==="approved");const countEl=document.getElementById("count");if(countEl)countEl.textContent=approved.length+" ВІДПОВІДЕЙ ГОСТЕЙ";
 const st=currentSettings(),key=JSON.stringify(st);
 if(key!==settingsKey){settingsKey=key;scheduleRotation();}else{renderBatch();}
});
