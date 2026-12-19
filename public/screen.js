const code = new URLSearchParams(location.search).get("code");
const socket = io();
const qr = document.getElementById("tvqr");
const qrError = document.getElementById("qrerror");
document.getElementById("sessioncode").textContent = code ? "КОД " + code : "";

// Завантажуємо QR окремо від Socket.IO та повторюємо запит, якщо сервер ще відповідає.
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
// Компактне розташування: три жарти + до семи відповідей гостей.
// Центральну зону залишаємо вільною для великого QR-коду.
const placements = [[3,29],[74,29],[3,47],[74,47],[3,66],[74,66],[24,82],[52,82],[24,18],[52,18]];
let latestState=null, refreshTimer=null, lastBatchKey="";
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function shuffle(items){const a=items.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function makeBatch(){
 if(!latestState||!latestState.live)return [];
 const guest=shuffle(latestState.answers.filter(a=>a.status==="approved")).slice(0,7).map(a=>({text:a.text,kind:"guest"}));
 const fillers=shuffle(window.WORD_PARTY_FILLERS||[]).slice(0,3).map(text=>({text,kind:"filler"}));
 // Усі три заготовлені жарти гарантовано присутні; відповіді гостей додаються до них.
 return shuffle([...fillers,...guest]);
}
function renderBatch(){
 const cloud=document.getElementById("cloud");
 if(!latestState||!latestState.live){cloud.innerHTML='<span class="tv-wait">ШОУ НА ПАУЗІ</span>';return}
 const batch=makeBatch(), batchKey=batch.map(x=>x.kind+":"+x.text).join("|");
 if(batchKey===lastBatchKey&&batch.length)return;
 lastBatchKey=batchKey;
 if(!batch.length){cloud.innerHTML='<span class="tv-wait">Очікуємо на перші відповіді…</span>';return}
 cloud.innerHTML=batch.map((item,i)=>{
  const p=placements[i%placements.length];
  const font=item.kind==="guest"?Math.max(25,Math.min(39,30+Math.round(item.text.length*.16))):Math.max(22,Math.min(32,26+Math.round(item.text.length*.10)));
  const klass=item.kind==="guest"?"audience":"filler",width=22;
  return `<div class="tv-word w${i%5} ${klass}" style="left:${p[0]}%;top:${p[1]}%;font-size:clamp(20px,${Math.min(2.5,font/16)}vw,${font}px);width:${width}vw;--rot:0deg;animation-delay:${(i%10)*65}ms">${esc(item.text)}</div>`;
 }).join("");
}
function startRotation(){if(refreshTimer)clearInterval(refreshTimer);renderBatch();refreshTimer=setInterval(renderBatch,12000)}
socket.on("state",s=>{
 latestState=s;document.getElementById("question").textContent=s.question;
 const live=document.getElementById("live");live.textContent=s.live?"● НАЖИВО":"Ⅱ ПАУЗА";live.style.color=s.live?"#7df0bd":"#ffd477";
 const approved=s.answers.filter(a=>a.status==="approved");document.getElementById("count").textContent=approved.length+" ВІДПОВІДЕЙ ГОСТЕЙ";
 lastBatchKey="";startRotation();
});
