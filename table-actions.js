(() => {
"use strict";
const ids = ["lou", "gabin", "yaya", "ben"];
const names = {lou:"Lou", gabin:"Gabin", yaya:"Yaya", ben:"Ben", mj:"MJ"};
const positions = {"":"Non précisée", avant:"En avant", arriere:"En arrière", couvert:"À couvert", contact:"Au contact", distance:"À distance"};
const params = new URLSearchParams(location.search);
const who = params.has("mj") ? "mj" : params.get("perso");
if (![...ids, "mj"].includes(who)) return;
const mj = who === "mj";
const key = "jdr-table-token-" + who;
let token = "";
try { token = sessionStorage.getItem(key) || ""; } catch {}
// Les liens privés du banc d'essai utilisent le fragment (jamais envoyé au
// serveur). Après lecture, le retirer de l'adresse et retenir le code par onglet.
const supplied = new URLSearchParams(location.hash.slice(1)).get("code");
if (supplied) {
  token = supplied;
  try { sessionStorage.setItem(key, token); } catch {}
  history.replaceState(null, "", location.pathname + location.search);
}
let state = null, currentRound = null, busy = false, polling = false, generation = 0;
let voiceJob = null;
const panel = document.createElement("section");
panel.className = "section table-actions";
panel.innerHTML = '<h3>' + (mj ? '🎲 Pupitre du maître du jeu' : '🎲 Mon action') + '</h3>' +
  '<p data-demo hidden class="table-demo">Banc d’essai • Partie fictive • Aucun appel IA</p>' +
  '<div class="table-login"><label>Code d’accès privé <input type="password" data-token autocomplete="off"></label> <button data-login>Connexion</button> <button data-logout>Déconnexion</button></div>' +
  '<p data-status role="status">Connecte-toi au serveur de jeu.</p><div data-live hidden>' +
  '<p data-scene class="table-scene"></p><p data-count></p>' +
  (mj ?
    '<button data-collect disabled>Récupérer les actions validées</button><pre data-result hidden></pre><button data-copy hidden>Copier le lot pour le MJ</button>' +
    '<div data-mj-form><h4>Préparer le tour</h4><div data-players>' +
    ids.map(p => '<label><input type="checkbox" value="' + p + '" checked> ' + names[p] + '</label>').join(" ") +
    '</div><label>Scène<textarea data-new-scene rows="3" maxlength="12000"></textarea></label>' +
    ids.map(p => '<label>Propositions pour ' + names[p] + ' (une par ligne)<textarea data-proposal="' + p + '" rows="2"></textarea></label>').join("") +
    '<button data-open>Ouvrir le tour</button></div>' :
    '<label for="table-action-text">Que fais-tu ?</label><textarea id="table-action-text" rows="4" maxlength="4000" placeholder="Je décris mon action…"></textarea>' +
    '<label>Position souhaitée<select data-position>' +
    Object.entries(positions).map(([v, n]) => '<option value="' + v + '">' + n + '</option>').join("") +
    '</select></label><div class="table-buttons"><button data-mic disabled>🎙️ Dicter</button><button data-submit>Valider mon action</button></div>' +
    '<p data-voice-status class="muted" role="status">Dictée locale non activée.</p>' +
    '<p class="muted">L’équipement coché et la position sont transmis avec l’action, comme intentions.</p>' +
    '<section class="table-proposals"><h4>💡 Propositions d’action</h4><div data-proposals></div></section>') + '</div>';
const q = s => panel.querySelector(s), qa = s => [...panel.querySelectorAll(s)];
const status = s => q("[data-status]").textContent = s;
q("[data-token]").value = token;
const style = document.createElement("style");
style.textContent = ".table-actions{background:#1b2230;border:1px solid #6d6251;border-radius:14px;padding:15px;margin:12px 0;min-width:0}.table-actions h3,.table-actions h4{margin:0 0 10px}.table-actions label{display:block;margin:8px 0}.table-actions textarea,.table-actions input[type=password],.table-actions select{display:block;width:100%;padding:10px;border:1px solid #687488;border-radius:8px;background:#141923;color:#f5e9d2;font:inherit}.table-actions button{background:#715b39;color:white;border:1px solid #ad9161;border-radius:8px;padding:10px;margin:4px 4px 4px 0;cursor:pointer;font:inherit}.table-actions button:disabled{opacity:.45;cursor:default}.table-actions pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#141923;padding:12px}.table-proposals{border-top:1px solid #687488;margin-top:12px;padding-top:12px}.table-actions [hidden]{display:none!important}.table-actions [data-players] label{display:inline-block;margin-right:10px}.table-actions [data-proposals] button{display:block;width:100%;text-align:left;background:#394354}.table-actions [data-count],.table-demo{color:#e5c993}.table-scene{white-space:pre-wrap}.table-actions [data-mj-form]{border-top:1px solid #687488;margin-top:12px;padding-top:12px}";
document.head.append(style);
function equipPanel() {
  return [...document.querySelectorAll("[data-equip-panel]")].find(e => e.dataset.equipPanel === who);
}
function mount() {
  if (panel.isConnected) return;
  if (mj) { document.querySelector("main").prepend(panel); return; }
  const equip = equipPanel();
  if (equip) equip.before(panel);
}
mount();
new MutationObserver(mount).observe(document.querySelector("main"), {childList:true, subtree:true});
async function api(route, body) {
  const r = await fetch("./api/" + route, {
    method:body === undefined ? "GET" : "POST",
    headers:{"Authorization":"Bearer " + token, ...(body === undefined ? {} : {"Content-Type":"application/json"})},
    body:body === undefined ? undefined : JSON.stringify(body), cache:"no-store"
  });
  if (!r.headers.get("content-type")?.includes("application/json")) throw Error("Serveur de jeu absent. GitHub Pages seul ne synchronise pas les joueurs.");
  const data = await r.json();
  if (!r.ok) throw Error(data.error || "Erreur serveur");
  if (data.identity !== who) throw Error("Ce code appartient à un autre participant.");
  return data;
}
function draftKey() { return "jdr-draft-" + who + "-" + currentRound; }
function restoreDraft(s) {
  currentRound = s.session + "-" + s.round;
  q("#table-action-text").value = s.action?.text || "";
  q("[data-position]").value = s.action?.position || "";
  try {
    const d = JSON.parse(sessionStorage.getItem(draftKey()));
    if (d && s.phase === "open") {
      q("#table-action-text").value = d.text;
      q("[data-position]").value = d.position || "";
    }
  } catch {}
}
function saveDraft() {
  if (!currentRound) return;
  try { sessionStorage.setItem(draftKey(), JSON.stringify({text:q("#table-action-text").value, position:q("[data-position]").value})); } catch {}
}
function voiceActive() {
  return state && state.phase === "open" && state.players.includes(who);
}
function voiceAvailable() {
  return voiceActive() && state.voice && window.isSecureContext &&
    typeof navigator.mediaDevices?.getUserMedia === "function" && typeof MediaRecorder !== "undefined";
}
function voiceMessage(message) { if (!mj) q("[data-voice-status]").textContent = message; }
function updateVoice() {
  if (mj) return;
  const b = q("[data-mic]");
  b.disabled = !voiceAvailable() || busy || (voiceJob && voiceJob.phase !== "recording");
  b.textContent = voiceJob?.phase === "recording" ? "⏹ Arrêter" :
    voiceJob?.phase === "sending" ? "Transcription…" :
    voiceJob ? "Autorisation…" : "🎙️ Dicter";
  q("[data-submit]").disabled = !voiceActive() || busy || !!voiceJob;
}
function releaseVoice(job) {
  clearTimeout(job.timer);
  if (job.stream) job.stream.getTracks().forEach(t => t.stop());
}
function cancelVoice() {
  const job = voiceJob;
  if (!job) return;
  voiceJob = null;
  job.controller?.abort();
  if (job.recorder?.state === "recording") job.recorder.stop();
  releaseVoice(job);
  updateVoice();
}
function sameVoiceTurn(job) {
  return job === voiceJob && voiceActive() && state.session === job.session &&
    state.round === job.round && token === job.token;
}
async function uploadVoice(job) {
  releaseVoice(job);
  if (!sameVoiceTurn(job)) return;
  job.phase = "sending";
  updateVoice();
  voiceMessage("Transcription locale en cours…");
  const type = job.recorder.mimeType || job.chunks[0]?.type || "application/octet-stream";
  const clip = new Blob(job.chunks, {type});
  job.chunks = [];
  try {
    if (!clip.size) throw Error("Aucun son enregistré.");
    if (clip.size > 3 * 1024 * 1024) throw Error("Enregistrement trop volumineux.");
    job.controller = new AbortController();
    const r = await fetch("./api/transcribe", {
      method:"POST", headers:{"Authorization":"Bearer " + job.token,
        "X-JDR-Session":job.session, "X-JDR-Round":String(job.round), "Content-Type":type},
      body:clip, signal:job.controller.signal, cache:"no-store"
    });
    const data = await r.json();
    if (!sameVoiceTurn(job)) return;
    if (!r.ok || data.identity !== who) throw Error(data.error || "Erreur de transcription.");
    if (data.text) {
      const area = q("#table-action-text");
      area.value = (area.value + (area.value.trim() ? " " : "") + data.text).trim().slice(0, 4000);
      saveDraft();
      voiceMessage("Relis le texte, puis valide ton action.");
    } else voiceMessage("Aucune parole reconnue. Réessaie.");
  } catch (e) {
    if (sameVoiceTurn(job)) voiceMessage(e.message || "Transcription impossible.");
  } finally {
    if (job === voiceJob) { voiceJob = null; updateVoice(); }
  }
}
async function startVoice() {
  if (!voiceAvailable() || busy || voiceJob) return;
  const job = {session:state.session, round:state.round, token, chunks:[], phase:"permission"};
  voiceJob = job;
  updateVoice();
  voiceMessage("Autorise le microphone.");
  try {
    job.stream = await navigator.mediaDevices.getUserMedia({audio:true, video:false});
    if (!sameVoiceTurn(job)) { releaseVoice(job); return; }
    const recorder = new MediaRecorder(job.stream);
    job.recorder = recorder;
    recorder.ondataavailable = e => { if (e.data.size && sameVoiceTurn(job)) job.chunks.push(e.data); };
    recorder.onstop = () => uploadVoice(job);
    recorder.onerror = () => {
      if (job === voiceJob) { cancelVoice(); voiceMessage("Erreur d’enregistrement."); }
    };
    recorder.start();
    job.phase = "recording";
    job.timer = setTimeout(() => { if (recorder.state === "recording") recorder.stop(); }, 30000);
    updateVoice();
    voiceMessage("Parle, puis appuie sur Arrêter. Maximum 30 secondes.");
  } catch (e) {
    releaseVoice(job);
    if (job === voiceJob) {
      voiceJob = null; updateVoice();
      voiceMessage("Micro indisponible ou autorisation refusée.");
    }
  }
}
let proposalSignature = "";
function render(s) {
  state = s;
  q("[data-live]").hidden = false;
  q("[data-demo]").hidden = !s.demo;
  q("[data-scene]").textContent = s.scene || "Aucune scène ouverte.";
  q("[data-count]").textContent = "Tour " + s.round + " · " + s.ready.length + "/" + s.players.length + " actions validées" + (s.phase === "collected" ? " · clôturé" : "");
  if (mj) {
    q("[data-mj-form]").hidden = s.phase === "open";
    q("[data-open]").disabled = busy;
    q("[data-collect]").disabled = s.phase !== "open" || !s.players.length || s.ready.length !== s.players.length || busy;
    q("[data-result]").hidden = !s.actions;
    q("[data-copy]").hidden = !s.actions;
    if (s.actions) q("[data-result]").textContent = JSON.stringify({tour:s.round, scene:s.scene, actions:s.actions}, null, 2);
    status(s.players.map(p => names[p] + (s.ready.includes(p) ? " ✓" : " …")).join(" · ") || "Prépare un nouveau tour.");
  } else {
    const area = q("#table-action-text");
    const active = s.phase === "open" && s.players.includes(who);
    if (currentRound !== s.session + "-" + s.round) {
      cancelVoice();
      restoreDraft(s);
      voiceMessage(s.voice ? (window.isSecureContext ? "Dictée locale : appuie sur le micro." :
        "Ouvre le lien HTTPS pour utiliser le micro.") : "Dictée locale non activée.");
    }
    if (!active && voiceJob) { cancelVoice(); voiceMessage("Tour terminé."); }
    // Après clôture, afficher le texte effectivement collecté, pas un brouillon.
    if (!active && s.action) { area.value = s.action.text; q("[data-position]").value = s.action.position || ""; }
    area.disabled = !active;
    q("[data-position]").disabled = !active;
    updateVoice();
    q("[data-submit]").textContent = s.action ? "Mettre à jour mon action" : "Valider mon action";
    const list = q("[data-proposals]");
    const signature = JSON.stringify([s.session, s.round, active, s.proposals]);
    if (signature !== proposalSignature) {
      proposalSignature = signature;
      list.replaceChildren();
      for (const p of s.proposals || []) {
        const b = document.createElement("button");
        b.type = "button"; b.textContent = p; b.disabled = !active;
        b.onclick = () => { area.value = p; saveDraft(); area.focus(); };
        list.append(b);
      }
      if (!list.children.length) list.textContent = "Aucune proposition pour ce tour. Tu peux inventer ton action.";
    }
    status(!active ? "En attente du prochain tour." : s.action ? "Action validée. Tu peux encore la modifier avant la collecte." : "À toi de jouer !");
  }
}
async function refresh() {
  if (!token || busy || polling) return;
  polling = true;
  const g = generation;
  try {
    const s = await api("state");
    if (g === generation) render(s);
  } catch (e) {
    if (g === generation) { state = null; cancelVoice(); status(e.message); q("[data-live]").hidden = true; }
  } finally { polling = false; }
}
async function send(route, body) {
  if (busy || !state) return;
  busy = true;
  const g = ++generation;
  if (mj) { q("[data-open]").disabled = true; q("[data-collect]").disabled = true; }
  else q("[data-submit]").disabled = true;
  if (!mj) updateVoice();
  try {
    const s = await api(route, body);
    if (g === generation) { busy = false; render(s); }
  } catch (e) {
    if (g === generation) { busy = false; if (state) render(state); status(e.message); }
  }
}
q("[data-login]").onclick = () => {
  cancelVoice();
  generation++; busy = false; state = null; currentRound = null;
  q("[data-live]").hidden = true;
  token = q("[data-token]").value.trim();
  try { sessionStorage.setItem(key, token); } catch {}
  if (token) { status("Connexion…"); refresh(); }
  else status("Saisis ton code privé.");
};
q("[data-logout]").onclick = () => {
  cancelVoice();
  generation++; busy = false; token = ""; state = null; currentRound = null;
  q("[data-token]").value = ""; q("[data-live]").hidden = true;
  q("[data-demo]").hidden = true;
  try { sessionStorage.removeItem(key); } catch {}
  status("Déconnecté.");
};
if (mj) {
  q("[data-open]").onclick = () => send("round", {
    players:qa("[data-players] input:checked").map(e => e.value),
    scene:q("[data-new-scene]").value,
    proposals:Object.fromEntries(qa("[data-proposal]").map(e => [e.dataset.proposal,e.value.split("\n").map(x => x.trim()).filter(Boolean)]))
  });
  q("[data-collect]").onclick = () => state && send("collect", {round:state.round});
  q("[data-copy]").onclick = async () => {
    try { await navigator.clipboard.writeText(q("[data-result]").textContent); status("Lot copié."); }
    catch { status("Copie automatique indisponible : sélectionne le texte du lot."); }
  };
} else {
  const area = q("#table-action-text");
  area.oninput = saveDraft;
  q("[data-position]").onchange = saveDraft;
  q("[data-mic]").onclick = () => {
    if (voiceJob?.phase === "recording" && voiceJob.recorder.state === "recording") {
      voiceJob.recorder.stop();
      return;
    }
    startVoice();
  };
  window.addEventListener("pagehide", cancelVoice);
  q("[data-submit]").onclick = () => {
    if (!state || voiceJob || !area.value.trim()) { status("Énonce ton action avant de valider."); return; }
    const equip = equipPanel();
    send("action", {round:state.round, text:area.value, position:q("[data-position]").value,
      equipment:equip ? [...equip.querySelectorAll("[data-equip-name]:checked")].map(e => e.dataset.equipName) : []});
  };
}
refresh();
setInterval(refresh, 2000);
})();
