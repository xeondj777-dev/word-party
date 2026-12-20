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

const placements = [
 [7,23],[24,21],[43,22],[62,21],[80,23],
 [8,39],[8,58],[8,76],[92,39],[92,58],[92,76],
 [18,86],[36,87],[54,87],[72,86],
 [16,39],[84,39],[16,66],[84,66],[50,79]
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
 const width=Math.max(150,Math.min(260,142+len*2.05));
 const font=Math.max(16,Math.min(25,25-len*.105));
 return {width:Math.round(width),font:font.toFixed(1)};
}
function renderBatch(){
 const cloud=document.getElementById("cloud");
 if(!latestState||!latestState.live){cloud.innerHTML='<span class="tv-wait">ШОУ НА ПАУЗІ</span>';return;}
 const batch=makeBatch();
 if(!batch.length){cloud.innerHTML='<span class="tv-wait">Очікуємо на ваші відповіді…</span>';return;}
 cloud.innerHTML=batch.map((item,i)=>{
  const p=placements[i%placements.length],m=ornamentMetrics(item.text);
  const klass=item.kind==="guest"?"audience":"filler";
  return `<div class="tv-ornament ${klass} o${i%6}" style="left:${p[0]}%;top:${p[1]}%;--orn-width:${m.width}px;--orn-font:${m.font}px;--delay:${(i%20)*45}ms"><span class="ornament-cap"></span><span class="ornament-text">${esc(item.text)}</span></div>`;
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
 const approved=s.answers.filter(a=>a.status==="approved");document.getElementById("count").textContent=approved.length+" ВІДПОВІДЕЙ ГОСТЕЙ";
 const st=currentSettings(),key=JSON.stringify(st);
 if(key!==settingsKey){settingsKey=key;scheduleRotation();}else{renderBatch();}
});
