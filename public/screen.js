const code = new URLSearchParams(location.search).get("code");
const socket = io();
const qr = document.getElementById("tvqr");
document.getElementById("sessioncode").textContent = code ? "КОД " + code : "";
if (code) fetch(`/api/sessions/${encodeURIComponent(code)}/qr`).then(r=>r.json()).then(d=>{if(d.dataUrl)qr.src=d.dataUrl}).catch(()=>{});
socket.emit("join-session", code);
socket.on("join-error", message => { document.getElementById("question").textContent = message; });
const placements = [[4,24],[38,22],[75,24],[3,43],[77,43],[4,70],[76,70],[23,83],[55,83],[1,55],[83,55],[29,14],[64,14],[17,76],[68,77],[43,89]];
let latestState=null, refreshTimer=null, lastBatchKey="";
function esc(s){return String(s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]))}
function shuffle(items){const a=items.slice();for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]]}return a}
function makeBatch(){
 if(!latestState||!latestState.live)return [];
 const guest=latestState.answers.filter(a=>a.status==="approved").map(a=>({text:a.text,kind:"guest"}));
 const filler=(window.WORD_PARTY_FILLERS||[]).map(text=>({text,kind:"filler"}));
 return shuffle([...guest,...filler]).slice(0,10);
}
function renderBatch(){
 const cloud=document.getElementById("cloud");
 if(!latestState||!latestState.live){cloud.innerHTML='<span class="tv-wait">ШОУ НА ПАУЗЕ</span>';return}
 const batch=makeBatch(), batchKey=batch.map(x=>x.kind+":"+x.text).join("|");
 if(batchKey===lastBatchKey&&batch.length)return;
 lastBatchKey=batchKey;
 if(!batch.length){cloud.innerHTML='<span class="tv-wait">Ждём первые ответы…</span>';return}
 cloud.innerHTML=batch.map((item,i)=>{
  const p=placements[i%placements.length],font=item.kind==="guest"?Math.max(27,Math.min(58,29+Math.round(item.text.length*.42))):Math.max(23,Math.min(48,25+Math.round(item.text.length*.32));
  const rotation=((i%5)-2)*2,width=item.text.length>48?23:27,klass=item.kind==="guest"?"audience":"filler";
  return `<div class="tv-word w${i%5} ${klass}" style="left:${p[0]}%;top:${p[1]}%;font-size:clamp(23px,${Math.min(3.6,font/16)}vw,${font}px);width:${width}vw;--rot:${rotation}deg;animation-delay:${(i%10)*65}ms">${esc(item.text)}</div>`;
 }).join("");
}
function startRotation(){if(refreshTimer)clearInterval(refreshTimer);renderBatch();refreshTimer=setInterval(renderBatch,12000)}
socket.on("state",s=>{
 latestState=s;document.getElementById("question").textContent=s.question;
 const live=document.getElementById("live");live.textContent=s.live?"● LIVE":"Ⅱ ПАУЗА";live.style.color=s.live?"#7df0bd":"#ffd477";
 const approved=s.answers.filter(a=>a.status==="approved");document.getElementById("count").textContent=approved.length+" ОТВЕТОВ ГОСТЕЙ";
 lastBatchKey="";startRotation();
});
