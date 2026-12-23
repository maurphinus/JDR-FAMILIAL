(() => {
"use strict";
const ids=["lou","gabin","yaya","ben"], names={lou:"Lou",gabin:"Gabin",yaya:"Yaya",ben:"Ben",mj:"MJ"};
const params=new URLSearchParams(location.search), who=params.has("mj")?"mj":params.get("perso");
if(![...ids,"mj"].includes(who))return;
const key="jdr-table-token-"+who;
let token="";try{token=sessionStorage.getItem(key)||""}catch{}
let state=null, currentRound=null, busy=false, polling=false, recognition=null, generation=0;
const panel=document.createElement("section");panel.className="section table-actions";
const mj=who==="mj";
panel.innerHTML='<h3>'+(mj?'🎲 Pupitre du maître du jeu':'🎲 Mon action')+'</h3>'+
'<div class="table-login"><label>Code d’accès privé <input type="password" data-token autocomplete="off"></label> <button data-login>Connexion</button> <button data-logout>Déconnexion</button></div>'+
'<p data-status role="status">Connecte-toi au serveur de jeu.</p><div data-live hidden>'+
'<p data-scene style="white-space:pre-wrap"></p><p data-count></p>'+
(mj?'<div data-mj-form><h4>Préparer le tour</h4><div data-players>'+ids.map(p=>'<label><input type="checkbox" value="'+p+'" checked> '+names[p]+'</label>').join(" ")+'</div><label>Scène<textarea data-new-scene rows="3"></textarea></label><div>'+ids.map(p=>'<label>Propositions pour '+names[p]+' (une par ligne)<textarea data-proposal="'+p+'" rows="2"></textarea></label>').join("")+'</div><button data-open>Ouvrir le tour</button></div><button data-collect disabled>Récupérer les actions validées</button><pre data-result hidden></pre><button data-copy hidden>Copier le lot pour le MJ</button>':
'<label for="table-action-text">Que fais-tu ?</label><textarea id="table-action-text" rows="4" maxlength="4000" placeholder="Je décris mon action…"></textarea><div class="table-buttons"><button data-mic>🎙️ Dicter</button><button data-submit>Valider mon action</button></div><p data-dictation class="muted"></p><section class="table-proposals"><h4>💡 Propositions d’action</h4><div data-proposals></div></section>')+'</div>';
const q=s=>panel.querySelector(s), qa=s=>[...panel.querySelectorAll(s)];
const status=s=>q("[data-status]").textContent=s;
q("[data-token]").value=token;
const style=document.createElement("style");
style.textContent=".table-actions{background:#1b2230;border:1px solid #6d6251;border-radius:14px;padding:15px;margin:12px 0}.table-actions h3,.table-actions h4{margin:0 0 10px}.table-actions label{display:block;margin:8px 0}.table-actions textarea,.table-actions input[type=password]{display:block;width:100%;padding:10px;border:1px solid #687488;border-radius:8px;background:#141923;color:#f5e9d2;font:inherit}.table-actions button{background:#715b39;color:white;border:1px solid #ad9161;border-radius:8px;padding:10px;margin:4px 4px 4px 0;cursor:pointer;font:inherit}.table-actions button:disabled{opacity:.45;cursor:default}.table-actions pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#141923;padding:12px}.table-proposals{border-top:1px solid #687488;margin-top:12px;padding-top:12px}.table-actions [hidden]{display:none!important}.table-actions [data-players] label{display:inline-block;margin-right:10px}.table-actions [data-proposals] button{display:block;width:100%;text-align:left;background:#394354}.table-actions [data-count]{color:#e5c993}";
document.head.append(style);
function mount(){
 if(panel.isConnected)return;
 if(mj){document.querySelector("main").prepend(panel);return}
 const equip=[...document.querySelectorAll("[data-equip-panel]")].find(e=>e.dataset.equipPanel===who);
 if(equip)equip.before(panel);
}
mount();new MutationObserver(mount).observe(document.querySelector("main"),{childList:true,subtree:true});
async function api(route,body){
 const r=await fetch("./api/"+route,{method:body===undefined?"GET":"POST",headers:{"Authorization":"Bearer "+token,...(body===undefined?{}:{"Content-Type":"application/json"})},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store"});
 if(!r.headers.get("content-type")?.includes("application/json"))throw Error("Serveur de jeu absent. GitHub Pages seul ne synchronise pas les joueurs.");
 const data=await r.json();if(!r.ok)throw Error(data.error||"Erreur serveur");
 if(data.identity!==who)throw Error("Ce code appartient à un autre participant.");
 return data;
}
function render(s){
 state=s;q("[data-live]").hidden=false;
 q("[data-scene]").textContent=s.scene||"Aucune scène ouverte.";
 q("[data-count]").textContent="Tour "+s.round+" · "+s.ready.length+"/"+s.players.length+" actions validées"+(s.phase==="collected"?" · clôturé":"");
 if(mj){
  q("[data-mj-form]").hidden=s.phase==="open";
  q("[data-collect]").disabled=s.phase!=="open"||!s.players.length||s.ready.length!==s.players.length||busy;
  q("[data-result]").hidden=!s.actions;q("[data-copy]").hidden=!s.actions;
  if(s.actions)q("[data-result]").textContent=JSON.stringify({tour:s.round,scene:s.scene,actions:s.actions},null,2);
  status(s.players.map(p=>names[p]+(s.ready.includes(p)?" ✓":" …")).join(" · ")||"Prépare un nouveau tour.");
 }else{
  const area=q("textarea"), active=s.phase==="open"&&s.players.includes(who);
  if(currentRound!==s.round){currentRound=s.round;area.value=s.action?.text||"";try{const draft=sessionStorage.getItem("jdr-draft-"+who+"-"+s.round);if(draft!==null)area.value=draft}catch{}}
  area.disabled=!active;q("[data-submit]").disabled=!active||busy;
  q("[data-mic]").disabled=!active||!(window.SpeechRecognition||window.webkitSpeechRecognition);
  q("[data-submit]").textContent=s.action?"Mettre à jour mon action":"Valider mon action";
  const list=q("[data-proposals]");list.replaceChildren();
  for(const p of s.proposals||[]){const b=document.createElement("button");b.type="button";b.textContent=p;b.disabled=!active;b.onclick=()=>{area.value=p;area.dispatchEvent(new Event("input"));area.focus()};list.append(b)}
  if(!list.children.length)list.textContent="Aucune proposition pour ce tour. Tu peux inventer ton action.";
  status(!active?"En attente du prochain tour.":s.action?"Action validée. Tu peux encore la modifier avant la collecte.":"À toi de jouer !");
 }
}
async function refresh(){
 if(!token||busy||polling)return;polling=true;const g=generation;
 try{const s=await api("state");if(g===generation)render(s)}catch(e){if(g===generation){status(e.message);q("[data-live]").hidden=true}}finally{polling=false}
}
async function send(route,body){
 if(busy)return;busy=true;const g=++generation;
 try{const s=await api(route,body);if(g===generation){busy=false;render(s)}}catch(e){if(g===generation){busy=false;status(e.message)}}
}
q("[data-login]").onclick=()=>{generation++;busy=false;token=q("[data-token]").value.trim();try{sessionStorage.setItem(key,token)}catch{}refresh()};
q("[data-logout]").onclick=()=>{generation++;busy=false;token="";state=null;currentRound=null;q("[data-token]").value="";q("[data-live]").hidden=true;try{sessionStorage.removeItem(key)}catch{}status("Déconnecté.")};
if(mj){
 q("[data-open]").onclick=()=>send("round",{players:qa("[data-players] input:checked").map(e=>e.value),scene:q("[data-new-scene]").value,proposals:Object.fromEntries(qa("[data-proposal]").map(e=>[e.dataset.proposal,e.value.split("\n").map(x=>x.trim()).filter(Boolean)]))});
 q("[data-collect]").onclick=()=>state&&send("collect",{round:state.round});
 q("[data-copy]").onclick=async()=>{try{await navigator.clipboard.writeText(q("[data-result]").textContent);status("Lot copié.")}catch{status("Copie automatique indisponible : sélectionne le texte du lot.")}};
}else{
 const area=q("textarea");
 area.oninput=()=>{if(currentRound!==null)try{sessionStorage.setItem("jdr-draft-"+who+"-"+currentRound,area.value)}catch{}};
 q("[data-submit]").onclick=()=>{if(!state||!area.value.trim()){status("Énonce ton action avant de valider.");return}const equip=[...document.querySelectorAll("[data-equip-panel]")].find(e=>e.dataset.equipPanel===who);send("action",{round:state.round,text:area.value,equipment:equip?[...equip.querySelectorAll("[data-equip-name]:checked")].map(e=>e.dataset.equipName):[]})};
 const Speech=window.SpeechRecognition||window.webkitSpeechRecognition;
 if(!Speech)q("[data-dictation]").textContent="Dictée intégrée indisponible. Utilise le micro de ton clavier si disponible.";
 q("[data-mic]").onclick=()=>{
  if(recognition){recognition.stop();return}
  if(!Speech)return;
  const r=new Speech();recognition=r;r.lang="fr-FR";r.interimResults=false;r.continuous=false;
  const round=currentRound;
  r.onresult=e=>{if(round!==currentRound||area.disabled)return;area.value=(area.value+" "+Array.from(e.results).map(x=>x[0].transcript).join(" ")).trim().slice(0,4000);area.dispatchEvent(new Event("input"))};
  r.onerror=()=>q("[data-dictation]").textContent="Micro indisponible ou refusé. Essaie la dictée du clavier.";
  r.onend=()=>{recognition=null;q("[data-mic]").textContent="🎙️ Dicter"};
  try{r.start();q("[data-mic]").textContent="⏹ Arrêter";q("[data-dictation]").textContent="Parle, puis vérifie le texte avant de valider."}catch{recognition=null;q("[data-dictation]").textContent="Impossible de démarrer la dictée."}
 };
}
refresh();setInterval(refresh,2000);
})();
