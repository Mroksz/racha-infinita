// Sin zoom al jugar: bloquea pinza y doble toque (iOS Safari ignora user-scalable).
document.addEventListener("gesturestart", (e) => e.preventDefault());
document.addEventListener("dblclick", (e) => e.preventDefault());
let lastTouchEnd = 0;
document.addEventListener("touchend", (e) => {
  const now = Date.now();
  if (now - lastTouchEnd <= 350) e.preventDefault();
  lastTouchEnd = now;
}, { passive: false });
document.addEventListener("touchmove", (e) => {
  if (e.touches.length > 1) e.preventDefault();
}, { passive: false });

"use strict";
/* Racha Infinita — feed infinito de micro-retos. Sin dependencias. */
const $ = (id) => document.getElementById(id);
const rand = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rand(a.length)];
const shuffle = (a) => a.map(v => [Math.random(), v]).sort((x, y) => x[0] - y[0]).map(v => v[1]);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const store = {
  get(k, d) { try { const v = JSON.parse(localStorage.getItem("racha-" + k)); return v ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem("racha-" + k, JSON.stringify(v)); } catch {} },
  remove(k) { try { localStorage.removeItem("racha-" + k); } catch {} }
};

/* ---------- Cuenta: Google o invitado ----------
   El progreso se guarda separado por cuenta en este navegador.
   Invitado conserva el progreso que ya existía antes de las cuentas. */
const ADMIN_EMAIL = "okmr50422@gmail.com";
const ADMIN_EMAIL_HASH = "67ca96c0578f4e4654d19496b2f608168d727dcfe30e037b3d0aee5dce5fc5c2"; // SHA-256 del correo admin
const maskEmail = (e) => { const [u, d] = String(e || "").split("@");
  return d ? `${(u || "?")[0]}***@${d}` : ""; }; // perfil admin de Jaret
const isAdmin = () => access === "google" && !!profile &&
  String(profile.email || "").toLowerCase() === ADMIN_EMAIL;
const isTyping = (e) => !!(e.target && e.target.closest &&
  e.target.closest("input, textarea, select, [contenteditable]"));
/* El login con Google se hace con Google Identity Services usando el
   Client ID web del proyecto racha-infinita: su id_token tiene la audiencia
   correcta y Firebase Auth lo acepta con signInWithCredential. El popup/
   redirect de Firebase daba auth/internal-error en este proyecto. */
let profile = store.get("profile", null);           // {name,email,picture,sub} | null
if (!profile || !profile.email) { profile = null; store.remove("profile"); }
let access = profile ? "google" : (store.get("access", "choose") === "guest" ? "guest" : "choose");
let guestName = store.get("guestName", "") || "";
let googleNeedsReconnect = false; // perfil Google guardado pero sin sesión Firebase
let accountEpoch = 0;        // invalida cargas/sincronizaciones de la cuenta anterior
let cloudSyncTimer = 0;
let syncNotice = "";        // aviso discreto en el Top si no se pudo subir la marca
let syncRetryTimer = 0, syncRetryCount = 0;
let forceProfileOnChoose = true;
const accountId = () => (access === "google" && profile?.email)
  ? "user-" + profile.email.toLowerCase()
  : access === "guest" ? (guestName ? "guest-" + guestName.toLowerCase() : "guest")
  : "choose";
const pkey = (k) => "progress-" + accountId() + "-" + k;
function progressGet(k, d) {
  if (access === "choose") return d; // sin cuenta nunca se muestra progreso ajeno
  const v = store.get(pkey(k), undefined);
  if (v !== undefined) return v;
  // Migración solo para el invitado SIN nombre (progreso anterior a las cuentas).
  // Un invitado con nombre nuevo empieza en cero: no hereda marcas de otro.
  return access === "guest" && !guestName ? (store.get(k, d)) : d;
}
/* Personalización por cuenta: nombre visible y foto propios. La identidad
   interna NO cambia al renombrar: Google sigue siendo su correo y el
   invitado sigue siendo su nombre de usuario original (guestName), así el
   progreso, el uid en la nube y el historial quedan intactos. */
let customName = "", customPhoto = "", customPhotoMeta = null, customUpdatedAt = 0;
let customBanner = "", customBannerMeta = null;
const cleanDisplayName = (raw) => String(raw || "").replace(/[<>]/g, "")
  .replace(/\s+/g, " ").trim().slice(0, 24);
const validDisplayName = (name) => name === "" || (name.length >= 2 && name.length <= 24);
const cleanPhotoMeta = (meta) => {
  if (!meta || typeof meta !== "object") return null;
  const num = (v, d) => Number.isFinite(Number(v)) ? Number(v) : d;
  return { tx: clamp(num(meta.tx, 0), -1, 1), ty: clamp(num(meta.ty, 0), -1, 1),
           zoom: clamp(num(meta.zoom, 1), 1, 3) };
};
function loadCustomization() {
  if (access === "choose") {
    customName = ""; customPhoto = ""; customPhotoMeta = null; customUpdatedAt = 0;
    customBanner = ""; customBannerMeta = null;
    return;
  }
  customName = cleanDisplayName(store.get(pkey("displayName"), ""));
  customPhoto = store.get(pkey("customPhoto"), "") || "";
  customPhotoMeta = cleanPhotoMeta(store.get(pkey("photoMeta"), null));
  customBanner = store.get(pkey("banner"), "") || "";
  customBannerMeta = cleanPhotoMeta(store.get(pkey("bannerMeta"), null));
  customUpdatedAt = Number(store.get(pkey("customUpdatedAt"), 0)) || 0;
}
function persistCustomization() {
  if (access === "choose") return;
  progressSet("displayName", customName);
  progressSet("customPhoto", customPhoto);
  progressSet("photoMeta", customPhotoMeta);
  progressSet("banner", customBanner);
  progressSet("bannerMeta", customBannerMeta);
  progressSet("customUpdatedAt", customUpdatedAt);
}
// Adopta nombre/foto de la nube solo si son más recientes que los locales
// (incluye el caso de haberlos quitado en otro dispositivo).
function adoptCloudCustomization(data) {
  if (!data || access === "choose") return false;
  const cloudAt = Number(data.customUpdatedAt) || 0;
  if (cloudAt <= customUpdatedAt) return false;
  customName = cleanDisplayName(data.displayName || "");
  customPhoto = typeof data.customPhoto === "string" ? data.customPhoto : "";
  customPhotoMeta = cleanPhotoMeta(data.photoMeta);
  customBanner = typeof data.banner === "string" ? data.banner : "";
  customBannerMeta = cleanPhotoMeta(data.bannerMeta);
  customUpdatedAt = cloudAt;
  persistCustomization();
  return true;
}
const displayName = () => customName || (access === "google" && profile
  ? (profile.name || "Mi cuenta") : (guestName || "Invitado"));
const profilePhotoUrl = () => customPhoto ||
  (access === "google" && profile ? (profile.picture || "") : "");
const photoMetaStyle = (meta) => {
  const m = cleanPhotoMeta(meta);
  return m ? ` style="transform:translate(${(m.tx * 100).toFixed(2)}%,${(m.ty * 100).toFixed(2)}%) scale(${m.zoom})"` : "";
};
const avatarHtml = (photo, meta) => photo
  ? `<span class="avatar-wrap"><img src="${esc(photo)}" alt="" referrerpolicy="no-referrer"${photoMetaStyle(meta)}></span>`
  : `<span class="avatar-fallback">👤</span>`;
const safeImgSrc = (src) => /^(https:\/\/|data:image\/(png|jpe?g|webp|gif);)/i.test(String(src || ""))
  ? String(src) : "";
const bannerHtml = (banner, meta, cls = "player-banner") => safeImgSrc(banner)
  ? `<div class="${cls}"><img src="${esc(safeImgSrc(banner))}" alt="" referrerpolicy="no-referrer"${photoMetaStyle(meta)}></div>` : "";
const storedCloudUid = () => access === "choose" ? null : store.get("cloudUid-" + accountId(), null);
function knownGuestUids() {
  if (access !== "guest") return [];
  const map = store.get("guestCloudUids", {}) || {};
  return Array.isArray(map[guestName.toLowerCase()]) ? map[guestName.toLowerCase()] : [];
}
function rememberCloudUid(uid) {
  if (!uid || access === "choose") return;
  store.set("cloudUid-" + accountId(), uid);
  if (access === "guest") {
    const map = store.get("guestCloudUids", {}) || {};
    const key = guestName.toLowerCase();
    map[key] = [...new Set([...(Array.isArray(map[key]) ? map[key] : []), uid])];
    store.set("guestCloudUids", map);
  }
}
const progressSet = (k, v) => store.set(pkey(k), v);
const esc = (t = "") => String(t).replace(/[&<>"']/g, (c) =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const S = {
  playing: false, paused: false, score: 0, coins: progressGet("coins", 0),
  lives: 3, streak: 0, bestStreakRun: 0, level: 1, xp: 0, round: 0,
  likes: 0, sound: store.get("sound", true),
  best: progressGet("best", 0), bestStreak: progressGet("bestStreak", 0),
  bestLevel: progressGet("bestLevel", 1), games: progressGet("games", 0),
  mode: "normal", rushBest: progressGet("rushBest", 0), rushLeft: 60, rushTimer: 0,
  hardcoreBest: progressGet("hardcoreBest", 0), hardcoreBestStreak: progressGet("hardcoreBestStreak", 0),
  hardcoreGames: progressGet("hardcoreGames", 0),
  deadline: 0, duration: 0, raf: 0, cleanup: null, lastType: "", locked: true, bestAtStart: 0,
  // Máquina de fases para el watchdog: idle | round | transition | over.
  phase: "idle", phaseAt: Date.now(), transitionSeq: 0, advanceTimer: 0, advanceToOver: false
};
const setPhase = (p) => { S.phase = p; S.phaseAt = Date.now(); };
const safeCall = (fn) => { try { const r = fn(); if (r && r.catch) r.catch(() => {}); } catch (e) { console.error(e); } };
function saveProgress(touch = false) {
  if (access === "choose") return;
  progressSet("coins", S.coins); progressSet("best", S.best);
  progressSet("bestStreak", S.bestStreak); progressSet("bestLevel", S.bestLevel);
  progressSet("games", S.games); progressSet("rushBest", S.rushBest);
  progressSet("hardcoreBest", S.hardcoreBest); progressSet("hardcoreBestStreak", S.hardcoreBestStreak);
  progressSet("hardcoreGames", S.hardcoreGames);
  if (touch) progressSet("updatedAt", Date.now());
}
function touchProgress() {
  if (access === "choose") return;
  progressSet("updatedAt", Date.now());
  progressSet("lastPlayed", Date.now());
}
function progressSnapshot() {
  return { coins:S.coins, best:S.best, bestStreak:S.bestStreak, bestLevel:S.bestLevel, rushBest:S.rushBest,
    hardcoreBest:S.hardcoreBest, hardcoreBestStreak:S.hardcoreBestStreak, hardcoreGames:S.hardcoreGames,
    games:S.games, lastPlayed:store.get(pkey("lastPlayed"), null),
    updatedAt:store.get(pkey("updatedAt"), 0) || 0, history:loadHistory() };
}
function mergeCloudProgress(cloud) {
  if (!cloud || access === "choose") return false;
  const localUpdated = store.get(pkey("updatedAt"), 0) || 0;
  const cloudUpdated = Number(cloud.updatedAt) || 0;
  S.best = Math.max(S.best, Number(cloud.best) || 0);
  S.bestStreak = Math.max(S.bestStreak, Number(cloud.bestStreak) || 0);
  S.bestLevel = Math.max(S.bestLevel, Number(cloud.bestLevel) || 1);
  S.games = Math.max(S.games, Number(cloud.games) || 0);
  S.rushBest = Math.max(S.rushBest, Number(cloud.rushBest) || 0);
  S.hardcoreBest = Math.max(S.hardcoreBest, Number(cloud.hardcoreBest) || 0);
  S.hardcoreBestStreak = Math.max(S.hardcoreBestStreak, Number(cloud.hardcoreBestStreak) || 0);
  S.hardcoreGames = Math.max(S.hardcoreGames, Number(cloud.hardcoreGames) || 0);
  // Monedas: manda la copia más reciente (así gastar monedas no “revive” saldo viejo).
  if (cloudUpdated > localUpdated && cloud.coins != null) S.coins = Number(cloud.coins) || 0;
  const last = Math.max(store.get(pkey("lastPlayed"), 0) || 0, Number(cloud.lastPlayed) || 0);
  if (last) progressSet("lastPlayed", last);
  if (Array.isArray(cloud.history)) mergeHistory(cloud.history);
  saveProgress(false);
  progressSet("updatedAt", Math.max(localUpdated, cloudUpdated));
  return true;
}
/* Cola persistente de la fila pública del Top. Se guarda ANTES de intentar
   subir (al sumar, terminar, abrir el Top, volver online o recargar) y solo
   se borra cuando Firestore confirma leaderboard/{uid}. Así, cerrar la
   página durante el debounce o perder conexión no pierde la marca: al
   volver se reintenta sola. No guarda foto/banner (pueden ser grandes):
   al reintentar se usan los datos actuales de esta misma cuenta. */
const PENDING_LEADERBOARD_KEY = "pendingLeaderboardSync";
function pendingLeaderboardQueue() {
  const list = store.get(PENDING_LEADERBOARD_KEY, []);
  return Array.isArray(list) ? list.filter((x) => x && x.accountId) : [];
}
function savePendingLeaderboardQueue(list) {
  if (list.length) store.set(PENDING_LEADERBOARD_KEY, list.slice(-10));
  else store.remove(PENDING_LEADERBOARD_KEY);
}
function pendingLeaderboardForCurrent() {
  if (access === "choose") return null;
  return pendingLeaderboardQueue().find((x) => x.accountId === accountId()) || null;
}
function queueLeaderboardSync(reason = "sync") {
  if (access === "choose" || S.best <= 0) return null;
  const id = accountId();
  const list = pendingLeaderboardQueue();
  const idx = list.findIndex((x) => x.accountId === id);
  const prev = idx >= 0 ? list[idx] : {};
  const entry = {
    accountId: id,
    uid: storedCloudUid() || prev.uid || null,
    best: Math.max(Number(prev.best) || 0, Number(S.best) || 0),
    streak: Math.max(Number(prev.streak) || 0, Number(S.bestStreak) || 0),
    level: Math.max(Number(prev.level) || 1, Number(S.bestLevel) || 1),
    games: Math.max(Number(prev.games) || 0, Number(S.games) || 0),
    coins: Number(S.coins) || 0,
    attempts: Number(prev.attempts) || 0,
    reason,
    queuedAt: Number(prev.queuedAt) || Date.now(),
    updatedAt: Date.now(),
    lastAttemptAt: Number(prev.lastAttemptAt) || 0,
    lastError: prev.lastError || ""
  };
  if (idx >= 0) list[idx] = entry; else list.push(entry);
  savePendingLeaderboardQueue(list);
  return entry;
}
function clearPendingLeaderboard(id = accountId()) {
  savePendingLeaderboardQueue(
    pendingLeaderboardQueue().filter((x) => x.accountId !== id));
}
function markPendingLeaderboardAttempt(err) {
  const entry = pendingLeaderboardForCurrent();
  if (!entry) return;
  const list = pendingLeaderboardQueue().map((x) =>
    x.accountId === entry.accountId
      ? { ...x, attempts: (Number(x.attempts) || 0) + 1,
          lastAttemptAt: Date.now(),
          lastError: String(err?.code || err?.message || "sync-error").slice(0, 120) }
      : x);
  savePendingLeaderboardQueue(list);
}
/* Cola persistente del Top Hardcore (hardcore/{uid}), igual que la
   general: se guarda antes de subir y solo se borra cuando Firestore
   confirma. Si las reglas de hardcore aún no están, se reintenta sola. */
const PENDING_HARDCORE_KEY = "pendingHardcoreSync";
function pendingHardcoreQueue() {
  const list = store.get(PENDING_HARDCORE_KEY, []);
  return Array.isArray(list) ? list.filter((x) => x && x.accountId) : [];
}
function savePendingHardcoreQueue(list) {
  if (list.length) store.set(PENDING_HARDCORE_KEY, list.slice(-10));
  else store.remove(PENDING_HARDCORE_KEY);
}
function pendingHardcoreForCurrent() {
  if (access === "choose") return null;
  return pendingHardcoreQueue().find((x) => x.accountId === accountId()) || null;
}
function queueHardcoreSync(reason = "sync") {
  if (access === "choose" || S.hardcoreBest <= 0) return null;
  const id = accountId();
  const list = pendingHardcoreQueue();
  const idx = list.findIndex((x) => x.accountId === id);
  const prev = idx >= 0 ? list[idx] : {};
  const entry = {
    accountId: id, uid: storedCloudUid() || prev.uid || null,
    best: Math.max(Number(prev.best) || 0, Number(S.hardcoreBest) || 0),
    streak: Math.max(Number(prev.streak) || 0, Number(S.hardcoreBestStreak) || 0),
    games: Math.max(Number(prev.games) || 0, Number(S.hardcoreGames) || 0),
    attempts: Number(prev.attempts) || 0, reason,
    queuedAt: Number(prev.queuedAt) || Date.now(), updatedAt: Date.now(),
    lastAttemptAt: Number(prev.lastAttemptAt) || 0, lastError: prev.lastError || ""
  };
  if (idx >= 0) list[idx] = entry; else list.push(entry);
  savePendingHardcoreQueue(list);
  return entry;
}
function clearPendingHardcore(id = accountId()) {
  savePendingHardcoreQueue(pendingHardcoreQueue().filter((x) => x.accountId !== id));
}
function markPendingHardcoreAttempt(err) {
  const entry = pendingHardcoreForCurrent();
  if (!entry) return;
  savePendingHardcoreQueue(pendingHardcoreQueue().map((x) =>
    x.accountId === entry.accountId
      ? { ...x, attempts: (Number(x.attempts) || 0) + 1, lastAttemptAt: Date.now(),
          lastError: String(err?.code || err?.message || "sync-error").slice(0, 120) }
      : x));
}
function scheduleCloudSync() {
  if (access === "choose" || !window.RACHA_FIREBASE_CONFIG) return;
  queueLeaderboardSync("score"); // persistente desde el acierto, antes del debounce
  queueHardcoreSync("score");
  clearTimeout(cloudSyncTimer);
  const epoch = accountEpoch;
  // Debounce corto: al sumar puntos la marca sube casi en vivo (crea la
  // fila del Top si es la primera), sin escribir en cada reto.
  cloudSyncTimer = setTimeout(() => {
    if (epoch === accountEpoch) syncLeaderboard({ render:false });
  }, 900);
}
function loadProgress() {
  loadCustomization();
  S.coins = progressGet("coins", 0); S.best = progressGet("best", 0);
  S.bestStreak = progressGet("bestStreak", 0);
  S.bestLevel = progressGet("bestLevel", 1); S.games = progressGet("games", 0);
  S.rushBest = progressGet("rushBest", 0);
  S.hardcoreBest = progressGet("hardcoreBest", 0);
  S.hardcoreBestStreak = progressGet("hardcoreBestStreak", 0);
  S.hardcoreGames = progressGet("hardcoreGames", 0);
}

/* ---------- Sonido (WebAudio, sin archivos) ---------- */
let AC = null, masterGain = null;
function unlockAudio() {
  try {
    AC = AC || new (window.AudioContext || window.webkitAudioContext)();
    if (!masterGain) { masterGain = AC.createGain(); masterGain.gain.value = 0.9; masterGain.connect(AC.destination); }
    if (AC.state === "suspended" || AC.state === "interrupted") AC.resume();
  } catch {}
}
// iOS/Safari solo deja sonar tras un toque del usuario: desbloquea en cada gesto.
document.addEventListener("pointerdown", unlockAudio, { passive: true });
document.addEventListener("touchend", unlockAudio, { passive: true });
document.addEventListener("keydown", unlockAudio);
function beep(freq, dur = 0.12, type = "sine", vol = 0.3, when = 0) {
  if (!S.sound) return;
  try {
    unlockAudio();
    if (!AC) return;
    const play = () => {
      if (!S.sound || AC.state !== "running") return;
      const t = AC.currentTime + when, o = AC.createOscillator(), g = AC.createGain();
      o.type = type; o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g).connect(masterGain || AC.destination); o.start(t); o.stop(t + dur);
    };
    // En iOS el primer toque desbloquea pero resume() es asíncrono:
    // sin esto, los primeros sonidos se perdían.
    if (AC.state === "running") play();
    else AC.resume().then(play).catch(() => {});
  } catch {}
}
const sfx = {
  tap: () => beep(620 + S.streak * 18, 0.09, "triangle", 0.28),
  good: () => { beep(660, .12, "triangle", .32); beep(880, .14, "triangle", .32, .07); beep(1320, .2, "sine", .3, .14); },
  bad: () => { beep(220, .22, "sawtooth", .22); beep(150, .3, "sawtooth", .22, .08); },
  level: () => [523, 659, 784, 1046].forEach((f, i) => beep(f, .16, "triangle", .3, i * .09)),
  coin: () => beep(1560, .1, "square", .14),
  over: () => [392, 330, 262, 196].forEach((f, i) => beep(f, .26, "triangle", .28, i * .16))
};
const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch {} };

/* ---------- Modo PC / móvil ---------- */
const pcQuery = window.matchMedia("(min-width: 900px) and (pointer: fine)");
function applyMode() {
  const saved = store.get("mode", null); // "pc" | "mobile" | null = automático
  S.pc = saved ? saved === "pc" : pcQuery.matches;
  document.body.classList.toggle("pc", S.pc);
  $("modeBtn").textContent = S.pc ? "📱" : "🖥️";
  $("modeBtn").title = S.pc ? "Cambiar a modo móvil" : "Cambiar a modo PC";
}

/* ---------- HUD ---------- */
let shownScore = 0, scoreRaf = 0;
function animateScore() {
  cancelAnimationFrame(scoreRaf);
  const from = shownScore, to = S.score, t0 = performance.now();
  const step = (now) => {
    const k = Math.min(1, (now - t0) / 450);
    shownScore = Math.round(from + (to - from) * k);
    $("score").textContent = shownScore;
    if (k < 1) scoreRaf = requestAnimationFrame(step);
  };
  scoreRaf = requestAnimationFrame(step);
  const pill = $("score").parentElement;
  pill.classList.remove("score-pop"); void pill.offsetWidth; pill.classList.add("score-pop");
}
function hud() {
  if (!S.playing) { shownScore = S.score; $("score").textContent = S.score; }
  $("coins").textContent = S.coins;
  $("hearts").textContent = S.mode === "rush" && S.playing
    ? "⏱️ " + Math.max(0, Math.ceil(S.rushLeft)) + "s"
    : S.mode === "hardcore" && S.playing ? "💀 1 vida"
    : "❤️".repeat(Math.max(0, S.lives)) + "🖤".repeat(Math.max(0, 3 - S.lives));
  $("level").textContent = S.level;
  $("streak").textContent = S.streak;
  $("best").textContent = S.mode === "rush" ? Math.max(S.rushBest, S.score)
    : S.mode === "hardcore" ? Math.max(S.hardcoreBest, S.score) : Math.max(S.best, S.score);
  $("xpFill").style.width = (S.xp % 5) * 20 + "%";
  $("comboLabel").textContent = "Combo x" + combo();
  $("roundLabel").textContent = "Reto " + S.round;
  $("likes").textContent = (S.likes % 10) + "/10";
  $("soundBtn").textContent = S.sound ? "🔊" : "🔇";
  $("diffLabel").textContent = "⚡ " + baseTime().toFixed(1) + "s";
  const perks = S.level >= 5 && S.mode !== "hardcore"; // ventajas desde nivel 5, nunca en Hardcore
  const canUse = S.playing && !S.paused && !S.locked && perks;
  $("likeBtn").disabled = !(S.playing && !S.paused && perks);
  $("timeBtn").disabled = !canUse || S.coins < 20;
  $("skipBtn").disabled = !canUse || S.coins < 15;
  ["likeBtn","timeBtn","skipBtn"].forEach((id) => {
    $(id).classList.toggle("locked", !perks);
    $(id).title = perks ? "" : S.mode === "hardcore" ? "Sin ventajas en Hardcore 💀" : "Ventajas desde el nivel 5";
  });
}
const combo = () => 1 + Math.min(4, Math.floor(S.streak / 5));

let toastTimer = 0;
function toast(msg) {
  const t = $("toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), 1900);
}
function burst(emoji = "✨") {
  const box = $("burst");
  for (let i = 0; i < 16; i++) {
    const el = document.createElement("i");
    el.textContent = pick([emoji, "⭐", "🪙", "💥"]);
    el.style.left = 42 + rand(16) + "%"; el.style.top = 42 + rand(16) + "%";
    el.style.fontSize = 14 + rand(20) + "px";
    el.style.setProperty("--dx", (rand(260) - 130) + "px");
    el.style.setProperty("--dy", (rand(300) - 190) + "px");
    box.appendChild(el); setTimeout(() => el.remove(), 950);
  }
}

/* ---------- Temporizador del reto ---------- */
function startTimer(seconds, raw = false) {
  // Hardcore: tiempo súper corto contando. Cada temporizador se recorta
  // (sin bajar de ~1.6s para que siga siendo jugable); raw=true al
  // reanudar de pausa para no recortar dos veces lo que ya quedaba.
  if (S.mode === "hardcore" && !raw)
    seconds = clamp(Math.min(seconds, Math.max(baseTime(), seconds * 0.6)), 1.6, 6);
  S.duration = seconds * 1000;
  S.deadline = performance.now() + S.duration;
  cancelAnimationFrame(S.raf);
  const tick = (now) => {
    if (!S.playing || S.paused || S.locked) return;
    const left = S.deadline - now;
    const pct = clamp(left / S.duration * 100, 0, 100);
    const fill = $("timerFill");
    fill.style.width = pct + "%";
    fill.classList.toggle("low", pct < 30);
    if (left <= 0) { fail("⏰ ¡Se acabó el tiempo!"); return; }
    S.raf = requestAnimationFrame(tick);
  };
  S.raf = requestAnimationFrame(tick);
}
const timeLeftFrac = () => clamp((S.deadline - performance.now()) / S.duration, 0, 1);
const baseTime = () => S.mode === "hardcore"
  ? clamp(3.5 - Math.max(0, S.level - 6) * 0.3 - Math.floor(S.round / 10) * 0.1, 1.8, 3.5)
  : clamp(7.2 - (S.level - 1) * 0.55, 2.8, 7.2); // más lejos = menos tiempo

/* ---------- Flujo del juego ---------- */
function setCard(tag, title, hint) {
  $("cardTag").textContent = tag;
  $("cardTitle").textContent = title;
  $("cardHint").textContent = hint || "";
  $("feedback").textContent = ""; $("feedback").className = "feedback";
  const card = $("card");
  card.classList.remove("enter", "good", "bad"); void card.offsetWidth; card.classList.add("enter");
  $("playArea").innerHTML = "";
  return $("playArea");
}
/* Avance garantizado entre retos: se programa ANTES que cualquier efecto
   (sonido, sincronización, render) para que un error ahí nunca deje la
   partida trabada en la tarjeta de acierto/fallo. El token evita que el
   temporizador y el watchdog avancen dos veces. */
function scheduleAdvance(ms, toGameOver) {
  const seq = ++S.transitionSeq;
  S.advanceToOver = !!toGameOver;
  clearTimeout(S.advanceTimer);
  const tick = () => {
    if (seq !== S.transitionSeq || S.phase !== "transition") return;
    // Pausa real (overlay visible): el siguiente reto espera a reanudar.
    // El fin de partida NO espera: siempre debe aparecer.
    if (S.paused && !toGameOver) { S.advanceTimer = setTimeout(tick, 150); return; }
    advanceNow(seq);
  };
  S.advanceTimer = setTimeout(tick, ms);
}
function advanceNow(seq = S.transitionSeq) {
  if (seq !== S.transitionSeq || S.phase !== "transition") return;
  S.transitionSeq++; clearTimeout(S.advanceTimer);
  if (S.mode !== "rush" && S.lives <= 0) gameOver(); else nextRound();
}
function win(points = 100) {
  if (S.locked || S.paused || !S.playing) return; S.locked = true;
  setPhase("transition");
  cancelAnimationFrame(S.raf); cleanup();
  scheduleAdvance(S.mode === "rush" ? 380 : S.mode === "hardcore" ? 450 : 620, false);
  safeCall(() => {
    const gained = Math.round((points + timeLeftFrac() * 60) * combo() * (S.mode === "hardcore" ? 2 : 1)); // Hardcore paga doble
    S.score += gained; S.streak++; S.bestStreakRun = Math.max(S.bestStreakRun, S.streak);
    if (S.mode === "rush") { if (S.score > S.rushBest) { S.rushBest = S.score; progressSet("rushBest", S.rushBest); } }
    else if (S.mode === "hardcore") {
      if (S.score > S.hardcoreBest) { S.hardcoreBest = S.score; progressSet("hardcoreBest", S.hardcoreBest); }
      if (S.bestStreakRun > S.hardcoreBestStreak) { S.hardcoreBestStreak = S.bestStreakRun; progressSet("hardcoreBestStreak", S.hardcoreBestStreak); }
    }
    else if (S.score > S.best) { S.best = S.score; progressSet("best", S.best); }
    S.bestStreak = Math.max(S.bestStreak, S.bestStreakRun); progressSet("bestStreak", S.bestStreak);
    animateScore();
    S.xp++;
    const coinGain = 2 + rand(4) + (S.streak % 5 === 0 ? 8 : 0);
    S.coins += coinGain; progressSet("coins", S.coins);
    $("card").classList.add("good");
    const fb = $("feedback"); fb.className = "feedback ok";
    fb.textContent = pick(["¡Eso! 🔥", "¡Perfecto! ⚡", "¡Vas volando! 🚀", "¡Imparable! 💥"]) + ` +${gained} · +${coinGain}🪙`;
    sfx.good(); if (coinGain >= 8) sfx.coin(); buzz(25); burst();
    if (S.xp % 5 === 0) {
      S.level++; sfx.level();
      if (S.mode !== "hardcore") { S.bestLevel = Math.max(S.bestLevel, S.level); progressSet("bestLevel", S.bestLevel); }
      const unlock = {2:"🧠 ¡Retos cerebrales: espejos y cadenas!",3:"🧩 ¡Memoria de posiciones y anagramas!",
        4:"⚖️ ¡Comparar expresiones y lógica doble!",5: S.mode === "hardcore" ? "💀 Nivel 5… y sigue sin ventajas" : "🎁 ¡Ventajas desbloqueadas: Apoyo, +3s y Saltar!",
        6:"💀 Cuadrículas 4×4 y sumas más grandes",8:"☠️ Modo bestia: casi sin tiempo"}[S.level];
      delay(() => toast(unlock || `⬆️ ¡Nivel ${S.level}! ⚡${baseTime().toFixed(1)}s por reto`), 350);
      if (S.mode === "normal" && S.level % 3 === 0 && S.lives < 3) { S.lives++; delay(() => toast("❤️ ¡Vida extra!"), 900); }
    }
    touchProgress(); scheduleCloudSync();
  });
  safeCall(hud);
}
function fail(msg) {
  if (S.paused || S.locked || !S.playing) return; S.locked = true;
  setPhase("transition");
  cancelAnimationFrame(S.raf); cleanup();
  if (S.mode !== "rush") S.lives--;
  S.streak = 0;
  // Última vida o no: el avance queda programado antes que todo lo demás.
  // En Contrarreloj no hay vidas: el fallo solo corta el combo.
  scheduleAdvance(S.mode === "rush" ? 500 : S.mode === "hardcore" ? 900 : 850, S.mode !== "rush" && S.lives <= 0);
  safeCall(() => {
    $("card").classList.add("bad");
    const fb = $("feedback"); fb.className = "feedback no"; fb.textContent = msg;
    sfx.bad(); buzz([60, 40, 90]);
  });
  safeCall(hud);
}
const roundTimers = new Set();
function delay(fn, ms) {
  // Como setTimeout, pero la pausa congela la fase (memoria, ritmo, reacción…)
  // y cleanup() puede cancelarlo para que no se cruce con el siguiente reto.
  let id;
  const tick = () => {
    roundTimers.delete(id);
    if (!S.playing) return;
    if (S.paused) { id = setTimeout(tick, 120); roundTimers.add(id); return; }
    safeCall(fn); // un error en una fase nunca mata el flujo (watchdog respalda)
  };
  id = setTimeout(tick, ms); roundTimers.add(id);
  return id;
}
function cleanup() {
  roundTimers.forEach(clearTimeout); roundTimers.clear();
  if (S.cleanup) { try { S.cleanup(); } catch {} S.cleanup = null; }
}

/* Watchdog anti-trabón: si el estado queda sin reto activo ni overlay de
   fin de partida por más de ~3 s (transición) o una intro/temporizador
   muere, recupera solo al siguiente reto o al fin de partida. La pausa
   real (overlay visible) no cuenta como trabón. */
function watchdog() {
  try {
    const now = Date.now();
    const overlayHidden = $("overlay").classList.contains("hidden");
    if (S.playing && S.paused && $("pauseOverlay").classList.contains("hidden")) {
      // Pausa fantasma: paused=true sin overlay = nadie puede reanudar.
      S.paused = false; document.body.classList.remove("paused");
      $("pauseBtn").textContent = "⏸️"; S.phaseAt = now;
      if (!S.locked && S.phase === "round")
        startTimer(Math.max(0.3, (S.pauseLeft || S.duration) / 1000), true);
      safeCall(hud); return;
    }
    if (!S.playing) {
      if (S.phase === "over" && overlayHidden) showGameOverOverlay();
      else if (S.phase === "transition" && now - S.phaseAt > 3000) gameOver();
      return;
    }
    if (S.paused) { S.phaseAt = now; return; } // la pausa no suma tiempo de trabón
    if (!overlayHidden && S.phase !== "over") $("overlay").classList.add("hidden");
    if (S.phase === "transition" && now - S.phaseAt > 3000) advanceNow();
    else if (S.phase === "round" && S.locked && now - S.phaseAt > 7000) {
      // Intro trabada (memoria/ritmo/reacción nunca dio la señal).
      cleanup(); setPhase("transition"); scheduleAdvance(0, S.lives <= 0);
    } else if (S.phase === "round" && !S.locked && S.deadline &&
               performance.now() > S.deadline + 2000) {
      fail("⏰ ¡Se acabó el tiempo!"); // el rAF del temporizador murió
    } else if (S.phase === "round" && !S.locked && !S.deadline && now - S.phaseAt > 7000) {
      cleanup(); setPhase("transition"); scheduleAdvance(0, S.lives <= 0);
    }
  } catch (e) { console.error("watchdog", e); }
}
setInterval(watchdog, 500);

const TYPES = ["tap", "swipe", "color", "math", "odd", "timing", "memory", "hold",
  "reaction", "order", "truefalse", "pair", "rhythm", "safe", "word", "exactsum",
  "osu", "aim", "keys", "exactcolor", "bigcompare", "simon", "bullseye"];
const BRAIN = [ // [tipo, nivel que lo desbloquea]
  ["mirror", 2], ["chain", 2], ["count", 2], ["gridmemory", 3],
  ["anagram", 3], ["compare", 4], ["logic", 4]
];
function nextRound(retry = 0) {
  if (!S.playing) return;
  if (!retry) S.round++;
  S.locked = false; S.deadline = 0; setPhase("round");
  // Entre más nivel, más peso a los retos cerebrales y menos a los de puro botón.
  const pool = [];
  TYPES.forEach(t => pool.push(t));
  const brainWeight = S.mode === "hardcore" ? 8 // cerebrales frecuentes desde el inicio
    : clamp(1 + Math.floor((S.level - 2) / 2), 1, 5);
  BRAIN.forEach(([t, min]) => { if (S.level >= min) for (let i = 0; i < brainWeight; i++) pool.push(t); });
  let type = pick(pool), guard = 0;
  while (type === S.lastType && guard++ < 8) type = pick(pool);
  S.lastType = type;
  safeCall(hud);
  try {
    ({ tap: gameTap, swipe: gameSwipe, color: gameColor, math: gameMath,
       odd: gameOdd, timing: gameTiming, memory: gameMemory, hold: gameHold,
       reaction: gameReaction, order: gameOrder, truefalse: gameTrueFalse,
       pair: gamePair, rhythm: gameRhythm, safe: gameSafe, word: gameWord,
       exactsum: gameExactSum, osu: gameOsu, aim: gameAim, keys: gameKeys,
       exactcolor: gameExactColor, bigcompare: gameBigCompare,
       simon: gameSimon, bullseye: gameBullseye,
       mirror: gameMirror, chain: gameChain, count: gameCount,
       gridmemory: gameGridMemory, anagram: gameAnagram,
       compare: gameCompare, logic: gameLogic })[type]();
  } catch (e) {
    // Un reto que explota al construirse no traba la partida: otro reto,
    // y si todo falla, fin de partida con «Otra vez» en vez de congelarse.
    console.error("nextRound", type, e);
    cleanup(); cancelAnimationFrame(S.raf);
    if (retry < 3) {
      setPhase("transition");
      const seq = ++S.transitionSeq;
      S.advanceTimer = setTimeout(() => { if (seq === S.transitionSeq) nextRound(retry + 1); }, 200);
    } else gameOver();
    return;
  }
  safeCall(hud); // refresca botones laterales según el estado del reto
}

/* ---------- Mini-retos ---------- */
function gameTap() {
  const need = 6 + Math.min(14, S.level * 2 + rand(4));
  let done = 0;
  const area = setCard("👆 TOCA", `¡Toca el orbe ${need} veces!`, "Se mueve. ¡No lo dejes escapar!");
  area.innerHTML = `<div class="count-badge" id="tapCount">0 / ${need}</div><button class="orb" id="orb" aria-label="Orbe">🔥</button>`;
  const orb = $("orb");
  const range = 60 + Math.min(70, S.level * 10);
  orb.style.width = orb.style.height = clamp(118 - S.level * 6, 72, 118) + "px";
  const move = () => { orb.style.transform = `translate(${rand(range * 2 + 1) - range}px, ${rand(91) - 45}px)`; };
  orb.addEventListener("pointerdown", (e) => {
    e.preventDefault(); if (S.locked) return;
    done++; sfx.tap(); buzz(10);
    $("tapCount").textContent = `${done} / ${need}`;
    if (done >= need) win(110); else move();
  });
  startTimer(Math.max(baseTime(), need * 0.24 + 1)); // 20 toques no caben en 2.8s
}
function gameSwipe() {
  const dirs = [
    { k: "up", a: "⬆️", t: "¡Desliza hacia ARRIBA!" }, { k: "down", a: "⬇️", t: "¡Desliza hacia ABAJO!" },
    { k: "left", a: "⬅️", t: "¡Desliza a la IZQUIERDA!" }, { k: "right", a: "➡️", t: "¡Desliza a la DERECHA!" }
  ];
  const d = pick(dirs);
  const area = setCard("↔️ DESLIZA", d.t, "Desliza sobre la tarjeta o usa las flechas ⌨️");
  area.innerHTML = `<div class="big-emoji">${d.a}</div>`;
  let sx = 0, sy = 0;
  const card = $("card");
  const down = (e) => { sx = e.clientX; sy = e.clientY; };
  const up = (e) => {
    if (S.locked) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.max(Math.abs(dx), Math.abs(dy)) < 36) return;
    const got = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "right" : "left") : (dy > 0 ? "down" : "up");
    got === d.k ? win(100) : fail("↩️ ¡Dirección equivocada!");
  };
  const key = (e) => {
    if (isTyping(e)) return;
    const map = { ArrowUp: "up", ArrowDown: "down", ArrowLeft: "left", ArrowRight: "right", w: "up", s: "down", a: "left", d: "right", W: "up", S: "down", A: "left", D: "right" };
    if (map[e.key] && !S.locked) { e.preventDefault(); map[e.key] === d.k ? win(100) : fail("↩️ ¡Dirección equivocada!"); }
  };
  card.addEventListener("pointerdown", down);
  document.addEventListener("pointerup", up); // soltar fuera de la tarjeta también cuenta
  document.addEventListener("keydown", key);
  S.cleanup = () => { card.removeEventListener("pointerdown", down); document.removeEventListener("pointerup", up); document.removeEventListener("keydown", key); };
  startTimer(baseTime() - 1);
}
function gameColor() {
  const colors = [
    { n: "ROJO", c: "#ef4444" }, { n: "AZUL", c: "#3b82f6" }, { n: "VERDE", c: "#22c55e" },
    { n: "AMARILLO", c: "#eab308" }, { n: "MORADO", c: "#a855f7" }, { n: "ROSA", c: "#ec4899" }
  ];
  const word = pick(colors);
  let ink = pick(colors); while (ink.n === word.n) ink = pick(colors);
  const opts = shuffle([ink, ...shuffle(colors.filter(c => c.n !== ink.n)).slice(0, 3)]);
  const area = setCard("🎨 COLOR", "¿De qué COLOR está escrita?", "No leas la palabra… mira la tinta 👀");
  area.innerHTML = `<div class="word" style="color:${ink.c}">${word.n}</div>
    <div class="options">${opts.map((o, i) =>
      `<button class="opt" data-n="${o.n}">${o.n}<small>tecla ${i + 1}</small></button>`).join("")}</div>`;
  bindOptions(area, (el) => el.dataset.n === ink.n, "🎨 ¡Ese era el texto, no el color!");
  startTimer(baseTime());
}
function gameMath() {
  const max = 9 + S.level * 7;
  const a = 2 + rand(max), b = 2 + rand(max), op = pick(["+", "-", "×"]);
  const ans = op === "+" ? a + b : op === "-" ? a - b : a * (2 + rand(8));
  const shownB = op === "×" ? ans / a : b;
  const wrong = new Set();
  const nWrong = S.level >= 5 ? 3 : 2;
  while (wrong.size < nWrong) { const w = ans + pick(S.level >= 5 ? [-2,-1,1,2] : [-10,-5,-2,-1,1,2,5,10]); if (w !== ans) wrong.add(w); }
  const opts = shuffle([ans, ...wrong]);
  const area = setCard("🧮 CÁLCULO", `${a} ${op} ${shownB} = ?`, "¡Rápido, sin calculadora!");
  area.innerHTML = `<div class="big-emoji">🧠</div>
    <div class="options${opts.length === 3 ? " three" : ""}">${opts.map((o, i) =>
      `<button class="opt" data-v="${o}">${o}<small>tecla ${i + 1}</small></button>`).join("")}</div>`;
  bindOptions(area, (el) => Number(el.dataset.v) === ans, `🧮 Era ${ans}`);
  startTimer(baseTime());
}
function gameOdd() {
  const pairs = [["😀", "😃"], ["🍎", "🍏"], ["⭐", "🌟"], ["🐶", "🐺"], ["🔵", "🟣"], ["🍩", "🍪"], ["⚽", "🏀"], ["🌙", "⭐"]];
  const [base, odd] = pick(pairs);
  const total = S.level >= 7 ? 20 : S.level >= 4 ? 16 : 12, idx = rand(total);
  const area = setCard("🔍 ENCUENTRA", "¡Toca el diferente!", "Uno no encaja con los demás…");
  area.innerHTML = `<div class="grid-odd">${Array.from({ length: total }, (_, i) =>
    `<button data-odd="${i === idx}">${i === idx ? odd : base}</button>`).join("")}</div>`;
  area.querySelectorAll("button").forEach(btn =>
    btn.addEventListener("pointerdown", () =>
      btn.dataset.odd === "true" ? win(110) : fail("🔍 ¡Ese era igual a los demás!")));
  startTimer(baseTime() + 1 + (total >= 20 ? 1.2 : 0));
}
function gameTiming() {
  const zoneW = clamp(30 - S.level * 2.6, 10, 30), zoneL = rand(100 - zoneW);
  const area = setCard("🎯 PRECISIÓN", "¡Deténlo en la zona verde!", "Toca el botón o pulsa Espacio ⌨️");
  area.innerHTML = `<div class="big-emoji">🎯</div>
    <div class="track"><div class="zone" style="left:${zoneL}%;width:${zoneW}%"></div><div class="marker" id="marker"></div></div>
    <button class="action-btn" id="stopBtn">¡AHORA!</button>`;
  let pos = 0, dir = 1, raf = 0, last = performance.now();
  const speed = Math.min(170, 90 + S.level * 14); // %/s, igual a 60 o 120 Hz
  const move = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!S.paused) {
      pos += dir * speed * dt;
      if (pos >= 100 || pos <= 0) { dir *= -1; pos = clamp(pos, 0, 100); }
      const m = $("marker"); if (m) m.style.left = pos + "%";
    }
    raf = requestAnimationFrame(move);
  };
  raf = requestAnimationFrame(move);
  const stop = () => { if (!S.locked) (pos >= zoneL && pos <= zoneL + zoneW) ? win(130) : fail("🎯 ¡Fuera de la zona!"); };
  $("stopBtn").addEventListener("pointerdown", (e) => { e.preventDefault(); stop(); });
  const key = (e) => { if (e.code === "Space") { e.preventDefault(); stop(); } };
  document.addEventListener("keydown", key);
  S.cleanup = () => { cancelAnimationFrame(raf); document.removeEventListener("keydown", key); };
  startTimer(baseTime() + 2);
}
function gameMemory() {
  const symbols = ["🍓", "🚀", "🎸", "🐙"];
  const len = clamp(3 + Math.floor(S.level / 2), 3, 8);
  const seq = Array.from({ length: len }, () => rand(4));
  const area = setCard("🧠 MEMORIA", "Memoriza la secuencia…", "Mira bien, luego repítela en orden");
  area.innerHTML = `<div class="seq" id="seq">${seq.map(i => `<span>${symbols[i]}</span>`).join("")}</div>
    <div class="mem-btns">${symbols.map((s, i) => `<button data-i="${i}" disabled>${s}</button>`).join("")}</div>`;
  S.locked = true; // sin temporizador mientras se muestra
  const spans = area.querySelectorAll("#seq span");
  seq.forEach((_, i) => delay(() => {
    spans.forEach(s => s.classList.remove("on"));
    if (spans[i]) { spans[i].classList.add("on"); beep(500 + seq[i] * 140, .14, "triangle", .13); }
  }, 450 + i * clamp(560 - S.level * 35, 300, 560)));
  delay(() => {
    if (!S.playing) return;
    spans.forEach(s => { s.classList.remove("on"); s.textContent = "❔"; });
    $("cardTitle").textContent = "¡Ahora repítela!";
    let step = 0;
    area.querySelectorAll(".mem-btns button").forEach(btn => {
      btn.disabled = false;
      btn.addEventListener("pointerdown", () => {
        if (S.locked) return;
        const i = Number(btn.dataset.i);
        beep(500 + i * 140, .12, "triangle", .13);
        if (i !== seq[step]) { fail("🧠 ¡Secuencia incorrecta!"); return; }
        spans[step].textContent = symbols[i]; spans[step].classList.add("on");
        step++;
        if (step >= len) win(150);
      });
    });
    S.locked = false; hud();
    startTimer(baseTime() + 3 + len * 0.35);
  }, 450 + len * clamp(560 - S.level * 35, 300, 560) + 250);
}
function gameHold() {
  const zoneL = 50 + rand(25), zoneW = clamp(26 - S.level * 2.2, 10, 26);
  const area = setCard("✊ AGUANTA", "Mantén y suelta en la zona verde", "Mantén presionado el botón (o Espacio) y suelta a tiempo");
  area.innerHTML = `<div class="big-emoji">🔋</div>
    <div class="holdbar"><div class="holdzone" style="left:${zoneL}%;width:${zoneW}%"></div><div class="holdfill" id="holdFill"></div></div>
    <button class="action-btn" id="holdBtn">MANTÉN…</button>`;
  let val = 0, raf = 0, holding = false, started = false, last = performance.now();
  const loop = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (holding && !S.paused) {
      val += Math.min(68, 52 + S.level * 3) * dt; // %/s, igual a 60 o 120 Hz
      const f = $("holdFill"); if (f) f.style.width = clamp(val, 0, 100) + "%";
      if (val >= 100) { fail("💥 ¡Te pasaste de carga!"); return; }
    }
    raf = requestAnimationFrame(loop);
  };
  raf = requestAnimationFrame(loop);
  const start = (e) => { e.preventDefault(); if (!S.locked) { holding = true; started = true; } };
  const end = () => {
    if (!started || S.locked) return;
    holding = false;
    (val >= zoneL && val <= zoneL + zoneW) ? win(130) : fail(val < zoneL ? "✊ ¡Soltaste muy pronto!" : "💥 ¡Te pasaste!");
  };
  const btn = $("holdBtn");
  btn.addEventListener("pointerdown", start);
  // Soltar fuera del botón cuenta; antes pointerleave fallaba al deslizar el dedo.
  document.addEventListener("pointerup", end);
  document.addEventListener("pointercancel", end);
  const kd = (e) => { if (e.code === "Space" && !e.repeat && !isTyping(e)) start(e); };
  const ku = (e) => { if (e.code === "Space" && !isTyping(e)) end(); };
  document.addEventListener("keydown", kd); document.addEventListener("keyup", ku);
  S.cleanup = () => { cancelAnimationFrame(raf); document.removeEventListener("pointerup", end); document.removeEventListener("pointercancel", end); document.removeEventListener("keydown", kd); document.removeEventListener("keyup", ku); };
  startTimer(baseTime() + 2);
}

function gameReaction() {
  const area = setCard("⚡ REACCIÓN", "Espera la señal…", "¡No toques antes de que se ponga verde!");
  area.innerHTML = `<button class="react-pad wait" id="reactPad">🛑<span>Espera…</span></button>`;
  const pad = $("reactPad");
  S.locked = true; // sin temporizador hasta la señal
  let ready = false, shownAt = 0;
  const signal = delay(() => {
    if (!S.playing) return;
    ready = true; shownAt = performance.now(); S.locked = false; hud();
    pad.className = "react-pad go"; pad.innerHTML = "🟢<span>¡TOCA!</span>";
    $("cardTitle").textContent = "¡AHORA!";
    beep(980, .14, "triangle", .16); buzz(30);
    startTimer(clamp(2.6 - S.level * 0.18, 1.1, 2.6));
  }, 900 + rand(1900));
  const tap = (e) => {
    e.preventDefault();
    if (!ready) {
      S.locked = false;
      fail("⚡ ¡Te adelantaste! Espera la señal"); return;
    }
    if (S.locked) return;
    const ms = Math.round(performance.now() - shownAt);
    toast(`⚡ Reaccionaste en ${ms} ms`);
    win(ms < 350 ? 160 : ms < 600 ? 130 : 110);
  };
  const key = (e) => { if (e.code === "Space" && !e.repeat) tap(e); };
  pad.addEventListener("pointerdown", tap);
  document.addEventListener("keydown", key);
  S.cleanup = () => document.removeEventListener("keydown", key);
}
function gameOrder() {
  const count = clamp(5 + Math.floor(S.level / 2), 5, 8);
  const lo = S.level >= 6 ? -20 : 1;
  const nums = shuffle(Array.from({ length: 30 + S.level * 8 }, (_, i) => i + lo)).slice(0, count);
  const sorted = [...nums].sort((a, b) => a - b);
  let step = 0;
  const area = setCard("🔢 ORDENA", "Toca de menor a mayor", "En orden, sin equivocarte");
  area.innerHTML = `<div class="count-badge" id="orderCount">Van 0 / ${count}</div>
    <div class="grid-odd order-grid">${nums.map(n => `<button data-n="${n}">${n}</button>`).join("")}</div>`;
  area.querySelectorAll("button").forEach(btn => btn.addEventListener("pointerdown", () => {
    if (S.locked || btn.disabled) return;
    if (Number(btn.dataset.n) !== sorted[step]) { fail(`🔢 Seguía el ${sorted[step]}`); return; }
    btn.disabled = true; btn.classList.add("done"); sfx.tap(); buzz(10); step++;
    $("orderCount").textContent = `Van ${step} / ${count}`;
    if (step >= count) win(140);
  }));
  startTimer(baseTime() + 2 + count * 0.3);
}
function gameTrueFalse() {
  const kind = pick(["math", "compare", "fact"]);
  let statement, answer;
  if (kind === "math") {
    const a = 3 + rand(20 + S.level * 3), b = 3 + rand(20);
    const shown = Math.random() < 0.5 ? a + b : a + b + pick([-3, -1, 1, 2, 5]);
    statement = `${a} + ${b} = ${shown}`; answer = shown === a + b;
  } else if (kind === "compare") {
    const a = 10 + rand(90), b = 10 + rand(90);
    const gt = Math.random() < 0.5;
    statement = `${a} ${gt ? ">" : "<"} ${b}`; answer = gt ? a > b : a < b;
    if (a === b) { statement = `${a} = ${b}`; answer = true; }
  } else {
    const facts = [
      ["Un año tiene 12 meses", true], ["La semana tiene 8 días", false],
      ["El agua hierve a 100 °C", true], ["Un triángulo tiene 4 lados", false],
      ["México está en América", true], ["El Sol sale por el oeste", false],
      ["Una hora tiene 60 minutos", true], ["Los peces respiran oxígeno disuelto en el agua", true], ["Los peces tienen pulmones como nosotros", false],
      ["El hielo es agua congelada", true], ["La Luna es una estrella", false]
    ];
    [statement, answer] = pick(facts);
  }
  const area = setCard("✅ VERDAD O MENTIRA", statement, "¿Verdadero o falso? ¡Rápido!");
  area.innerHTML = `<div class="big-emoji">🤔</div>
    <div class="options">
      <button class="opt" data-v="true">✅ Verdadero<small>tecla 1</small></button>
      <button class="opt" data-v="false">❌ Falso<small>tecla 2</small></button>
    </div>`;
  bindOptions(area, (el) => (el.dataset.v === "true") === answer,
    answer ? "✅ ¡Era verdadero!" : "❌ ¡Era falso!");
  startTimer(baseTime() - 1);
}
function gamePair() {
  const pool = ["🍕", "🎮", "🚗", "🐱", "🌵", "🎧", "⚽", "🍩", "🚀", "🎸", "🦊", "🍓"];
  const chosen = shuffle(pool).slice(0, S.level >= 7 ? 11 : S.level >= 4 ? 9 : 7);
  const target = pick(chosen);
  const cards = shuffle([...chosen, target]);
  let found = 0;
  const area = setCard("🃏 PAREJA", "Encuentra la pareja idéntica", "Dos emojis son iguales: toca ambos");
  area.innerHTML = `<div class="grid-odd">${cards.map(e =>
    `<button data-e="${e}">${e}</button>`).join("")}</div>`;
  area.querySelectorAll("button").forEach(btn => btn.addEventListener("pointerdown", () => {
    if (S.locked || btn.disabled) return;
    if (btn.dataset.e !== target) { fail("🃏 Esa no tenía pareja"); return; }
    btn.disabled = true; btn.classList.add("done"); sfx.tap(); buzz(10); found++;
    if (found >= 2) win(130);
  }));
  startTimer(baseTime() + 2 + cards.length * 0.18);
}
function gameRhythm() {
  const beats = clamp(3 + Math.floor(S.level / 2), 3, 8);
  const area = setCard("🥁 RITMO", "Escucha el ritmo…", "Cuenta los golpes y repítelos tocando");
  area.innerHTML = `<div class="big-emoji" id="drum">🥁</div>
    <button class="action-btn" id="beatBtn" disabled>TOCA EL RITMO</button>`;
  S.locked = true; // sin temporizador mientras suena
  const drum = $("drum");
  for (let i = 0; i < beats; i++) delay(() => {
    if (!S.playing) return;
    drum.classList.remove("pulse"); void drum.offsetWidth; drum.classList.add("pulse");
    beep(420 + i * 60, .16, "sine", .2); buzz(35);
  }, 500 + i * 520);
  delay(() => {
    if (!S.playing) return;
    $("cardTitle").textContent = "¡Tu turno!";
    let taps = 0;
    const btn = $("beatBtn"); btn.disabled = false;
    const tap = (e) => {
      e.preventDefault(); if (S.locked) return;
      taps++; beep(520 + taps * 60, .13, "sine", .18); buzz(20);
      drum.classList.remove("pulse"); void drum.offsetWidth; drum.classList.add("pulse");
      if (taps >= beats) win(140);
    };
    const key = (e) => { if (e.code === "Space" && !e.repeat) tap(e); };
    btn.addEventListener("pointerdown", tap);
    document.addEventListener("keydown", key);
    S.cleanup = () => document.removeEventListener("keydown", key);
    S.locked = false; hud();
    startTimer(baseTime() + 1 + beats * 0.4);
  }, 500 + beats * 520 + 300);
}
function gameSafe() {
  const total = S.level >= 6 ? 16 : S.level >= 3 ? 12 : 9, safeIdx = rand(total);
  const area = setCard("💣 ESQUIVA", "¡Toca la única zona segura!", "Todo lo demás explota 💥");
  area.innerHTML = `<div class="grid-odd safe-grid" style="grid-template-columns:repeat(${total === 16 ? 4 : 3},1fr)">${Array.from({ length: total }, (_, i) =>
    `<button data-safe="${i === safeIdx}">${i === safeIdx ? "🟢" : "💣"}</button>`).join("")}</div>`;
  area.querySelectorAll("button").forEach(btn => btn.addEventListener("pointerdown", () =>
    btn.dataset.safe === "true" ? win(120) : fail("💥 ¡Boom! Esa era una bomba")));
  startTimer(clamp(baseTime() - 1.5, 3.4, 7.5));
}
function gameWord() {
  const words = [
    ["FUTBOL", "⚽"], ["MUSICA", "🎵"], ["PLAYA", "🏖️"], ["PERRO", "🐶"],
    ["LIBRO", "📚"], ["CIELO", "☁️"], ["FUEGO", "🔥"], ["RELOJ", "⏰"],
    ["FLOR", "🌸"], ["TREN", "🚆"], ["QUESO", "🧀"], ["LUNA", "🌙"]
  ];
  const [word, emoji] = pick(words);
  const idx = 1 + rand(word.length - 2);
  const letter = word[idx];
  const wrong = shuffle("ABCDEFGHIJKLMNOPQRSTUVWXYZ".split("").filter(c => !word.includes(c))).slice(0, 2);
  const opts = shuffle([letter, ...wrong]);
  const shown = word.split("").map((c, i) => i === idx ? "_" : c).join(" ");
  const area = setCard("🔤 PALABRA", `Completa: ${shown}`, `${emoji} ¿Qué letra falta?`);
  area.innerHTML = `<div class="big-emoji">${emoji}</div>
    <div class="options three">${opts.map((o, i) =>
      `<button class="opt" data-v="${o}">${o}<small>tecla ${i + 1}</small></button>`).join("")}</div>`;
  bindOptions(area, (el) => el.dataset.v === letter, `🔤 Era ${word}`);
  startTimer(baseTime());
}
function gameExactSum() {
  // Toca números que sumen EXACTO el objetivo. Siempre hay al menos una
  // combinación válida (se genera primero y luego se agregan distractores).
  const need = S.level >= 7 ? 4 : S.level >= 4 ? 3 : 2;       // números de la solución
  const total = clamp(6 + Math.floor(S.level / 2), 6, 9);      // fichas en pantalla
  const maxV = 9 + S.level * 3;
  const solution = Array.from({ length: need }, () => 2 + rand(maxV));
  const target = solution.reduce((a, b) => a + b, 0);
  const distractors = [];
  while (distractors.length < total - need) {
    const v = 2 + rand(maxV + 4);
    if (v < target) distractors.push(v); // nadie gana (ni pierde) con una sola ficha
  }
  const values = shuffle([...solution, ...distractors]);
  const chosen = new Set();
  let sum = 0;
  const area = setCard("🎯 SUMA EXACTA", `Suma exactamente ${target}`,
    `Toca ${need} o más números · toca otra vez para quitar uno`);
  area.innerHTML = `<div class="count-badge" id="sumBadge">0 / ${target}</div>` +
    `<div class="grid-odd sum-grid" style="grid-template-columns:repeat(${total > 6 ? 3 : 3},1fr)">` +
    values.map((v, i) => `<button type="button" class="sum-chip" data-i="${i}" data-v="${v}" aria-pressed="false">${v}<small>tecla ${i + 1}</small></button>`).join("") +
    `</div>`;
  const chips = [...area.querySelectorAll(".sum-chip")];
  const toggle = (chip) => {
    if (S.locked || S.paused || !chip) return;
    const i = Number(chip.dataset.i), v = Number(chip.dataset.v);
    if (chosen.has(i)) { chosen.delete(i); sum -= v; chip.classList.remove("done"); chip.setAttribute("aria-pressed", "false"); }
    else { chosen.add(i); sum += v; chip.classList.add("done"); chip.setAttribute("aria-pressed", "true"); }
    sfx.tap(); buzz(10);
    const badge = $("sumBadge");
    if (badge) badge.textContent = `${sum} / ${target}`;
    if (sum === target) win(140);
    else if (sum > target) fail(`🎯 Te pasaste: ${sum} > ${target}`);
  };
  chips.forEach(chip => chip.addEventListener("pointerdown", (e) => { e.preventDefault(); toggle(chip); }));
  const key = (e) => {
    if (isTyping(e)) return;
    const chip = chips[Number(e.key) - 1];
    if (chip && !S.locked && !S.paused) { e.preventDefault(); toggle(chip); }
  };
  document.addEventListener("keydown", key);
  S.cleanup = () => document.removeEventListener("keydown", key);
  startTimer(Math.max(baseTime() + 2 + need * 0.7, 5.5));
}

/* ---------- Retos PC (ratón y teclado; también con toque) ---------- */
function gameOsu() {
  const total = clamp(4 + Math.floor(S.level / 2), 4, 10);
  let step = 1;
  const area = setCard("🎵 OSU!", "¡Clic en los círculos en orden!", "1, 2, 3… antes de que se cierre el anillo");
  area.innerHTML = `<div class="count-badge" id="osuCount">Círculo 1 / ${total}</div><div class="arena" id="arena"></div>`;
  const arena = $("arena");
  // Posiciones en cuadrícula con jitter: antes un círculo podía tapar al siguiente
  // y el clic caía en el equivocado aunque apuntaras bien.
  const spots = shuffle(Array.from({ length: 12 }, (_, i) => i)).slice(0, total);
  for (let n = 1; n <= total; n++) {
    const b = document.createElement("button");
    b.className = "osu-circle" + (n === 1 ? " next" : "");
    b.dataset.n = n;
    const spot = spots[n - 1];
    b.style.left = (16 + (spot % 3) * 34 + rand(9) - 4) + "%";
    b.style.top = (15 + Math.floor(spot / 3) * 24 + rand(7) - 3) + "%";
    b.innerHTML = `${n}<span class="ring"></span>`;
    b.setAttribute("aria-label", "Círculo " + n);
    b.addEventListener("pointerdown", (e) => {
      e.preventDefault(); if (S.locked || S.paused) return;
      if (Number(b.dataset.n) !== step) { fail(`🎵 ¡Seguía el ${step}!`); return; }
      b.classList.add("done"); b.classList.remove("next"); b.disabled = true;
      sfx.tap(); buzz(10); step++;
      if (step > total) { win(160); return; }
      $("osuCount").textContent = `Círculo ${step} / ${total}`;
      arena.querySelector(`[data-n="${step}"]`)?.classList.add("next");
    });
    arena.appendChild(b);
  }
  startTimer(baseTime() + 3 + total * 0.25);
}
function gameAim() {
  const need = clamp(5 + Math.floor(S.level / 2), 5, 12);
  let hits = 0, misses = 0;
  const area = setCard("🎯 PUNTERÍA", `¡Acierta ${need} objetivos!`, "Con el ratón (o el dedo). 3 fallos y pierdes");
  area.innerHTML = `<div class="count-badge" id="aimCount">🎯 0 / ${need} · fallos 0/3</div><div class="arena" id="arena"></div>`;
  const arena = $("arena");
  const spawn = () => {
    arena.innerHTML = "";
    const size = clamp(84 - S.level * 6, 36, 84);
    const t = document.createElement("button");
    t.className = "aim-target";
    t.style.width = t.style.height = size + "px";
    t.style.left = (10 + rand(80)) + "%";
    t.style.top = (12 + rand(76)) + "%";
    t.setAttribute("aria-label", "Objetivo");
    t.addEventListener("pointerdown", (e) => {
      e.preventDefault(); e.stopPropagation();
      if (S.locked || S.paused) return;
      hits++; sfx.tap(); buzz(10);
      $("aimCount").textContent = `🎯 ${hits} / ${need} · fallos ${misses}/3`;
      if (hits >= need) win(160); else spawn();
    });
    arena.appendChild(t);
  };
  arena.addEventListener("pointerdown", () => {
    if (S.locked || S.paused) return;
    misses++; beep(200, .12, "sawtooth", .08); buzz(30);
    $("aimCount").textContent = `🎯 ${hits} / ${need} · fallos ${misses}/3`;
    if (misses >= 3) fail("🎯 ¡Demasiados fallos de puntería!");
  });
  spawn();
  startTimer(baseTime() + 3 + need * 0.3);
}
function gameKeys() {
  const pool = [
    { k: "w", label: "W" }, { k: "a", label: "A" }, { k: "s", label: "S" }, { k: "d", label: "D" },
    { k: "arrowup", label: "↑" }, { k: "arrowdown", label: "↓" },
    { k: "arrowleft", label: "←" }, { k: "arrowright", label: "→" },
    { k: "q", label: "Q" }, { k: "e", label: "E" }, { k: "r", label: "R" }, { k: "f", label: "F" }
  ];
  const len = clamp(4 + Math.floor(S.level / 2), 4, 9);
  const seq = Array.from({ length: len }, () => pick(pool));
  let step = 0;
  const area = setCard("⌨️ TECLAS", "¡Pulsa la secuencia en orden!", "WASD, flechas y letras… o toca las teclas");
  area.innerHTML = `<div class="key-seq" id="keySeq">${seq.map((s, i) =>
    `<button class="key-chip${i === 0 ? " current" : ""}" data-i="${i}">${s.label}</button>`).join("")}</div>
    <div class="count-badge" id="keyCount">Tecla 1 / ${len}</div>`;
  const chips = [...area.querySelectorAll(".key-chip")];
  const press = (k) => {
    if (S.locked || S.paused) return;
    if (k !== seq[step].k) { fail(`⌨️ Seguía la tecla ${seq[step].label}`); return; }
    chips[step].classList.remove("current"); chips[step].classList.add("done");
    sfx.tap(); buzz(10); step++;
    if (step >= len) { win(150); return; }
    chips[step].classList.add("current");
    $("keyCount").textContent = `Tecla ${step + 1} / ${len}`;
  };
  chips.forEach((chip, i) => chip.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    // En móvil se toca la tecla actual; tocar otra cuenta como error de secuencia.
    press(i === step ? seq[step].k : "__wrong__");
  }));
  const key = (e) => {
    if (isTyping(e)) return;
    const k = e.key.toLowerCase();
    if (pool.some(p => p.k === k)) { e.preventDefault(); press(k); }
  };
  document.addEventListener("keydown", key);
  S.cleanup = () => document.removeEventListener("keydown", key);
  startTimer(baseTime() + 2 + len * 0.35);
}

/* ---------- Retos nuevos: color, comparación, Simon y diana ---------- */
function gameExactColor() {
  // Elige el tono EXACTO al de arriba entre tonos vecinos. Al subir de
  // nivel los distractores se acercan en matiz y luz: ojo fino.
  const hue = rand(360);
  const sat = 62 + rand(28);
  const light = 42 + rand(18);
  const step = clamp(44 - S.level * 4, 10, 44);
  const offsets = shuffle([-2, -1, 1, 2]).slice(0, 3)
    .map((k) => k * step + (rand(7) - 3));
  const hsl = (h, l = light) => `hsl(${((h % 360) + 360) % 360} ${sat}% ${clamp(l, 24, 76)}%)`;
  const opts = shuffle([
    { color: hsl(hue), ok: true },
    ...offsets.map((off, i) => ({
      color: hsl(hue + off, light + (i === 0 ? (S.level >= 5 ? 5 : 9) : 0)),
      ok: false
    }))
  ]);
  const area = setCard("🎨 COLOR EXACTO", "Toca el tono idéntico",
    "Solo uno es exactamente igual al de arriba 👀");
  area.innerHTML =
    `<div class="exact-color-target" style="background:${hsl(hue)}" aria-label="Color objetivo"></div>` +
    `<div class="options exact-color-options">${opts.map((o, i) =>
      `<button type="button" class="opt exact-color-opt" data-ok="${o.ok}" aria-label="Tono ${i + 1}">` +
      `<span class="exact-color-swatch" style="background:${o.color}"></span><small>tecla ${i + 1}</small></button>`).join("")}</div>`;
  bindOptions(area, (el) => el.dataset.ok === "true",
    "🎨 Ese tono era parecido, no idéntico", 140);
  startTimer(Math.max(baseTime() + 1, 4.5));
}
function gameBigCompare() {
  // Mayor o menor rápido con números grandes: más cifras y más cercanía
  // entre ambos conforme sube el nivel.
  const digits = clamp(3 + Math.floor(S.level / 2), 3, 7);
  const min = 10 ** (digits - 1), span = 9 * min;
  const a = min + rand(span);
  const closeness = clamp(0.22 - S.level * 0.018, 0.035, 0.22);
  let b = a + Math.max(1, Math.round(a * closeness * (0.35 + Math.random() * 0.65))) *
    (Math.random() < 0.5 ? -1 : 1);
  if (b < min || b === a) b = a + Math.max(1, Math.round(a * closeness));
  const wantGreater = Math.random() < 0.5;
  const fmt = (n) => n.toLocaleString("es-MX");
  const area = setCard("🔢 MAYOR O MENOR",
    wantGreater ? "¡Toca el número MAYOR!" : "¡Toca el número MENOR!",
    "Grandes y parecidos: fíjate bien 👀");
  area.innerHTML = `<div class="options big-compare-options">
    <button type="button" class="opt big-number" data-v="${a}">${fmt(a)}<small>tecla 1 · ←</small></button>
    <button type="button" class="opt big-number" data-v="${b}">${fmt(b)}<small>tecla 2 · →</small></button>
  </div>`;
  const isRight = (el) => wantGreater
    ? Number(el.dataset.v) === Math.max(a, b)
    : Number(el.dataset.v) === Math.min(a, b);
  bindOptions(area, isRight,
    `🔢 Era ${fmt(wantGreater ? Math.max(a, b) : Math.min(a, b))}`, 130);
  // Flechas izquierda/derecha además de 1-2 (bindOptions) y toque/clic.
  const prevCleanup = S.cleanup;
  const key = (e) => {
    if (isTyping(e) || S.locked || S.paused) return;
    const btns = area.querySelectorAll(".opt");
    const btn = e.key === "ArrowLeft" ? btns[0] : e.key === "ArrowRight" ? btns[1] : null;
    if (btn) { e.preventDefault(); isRight(btn) ? win(130) : fail(`🔢 Era ${fmt(wantGreater ? Math.max(a, b) : Math.min(a, b))}`); }
  };
  document.addEventListener("keydown", key);
  S.cleanup = () => { document.removeEventListener("keydown", key); prevCleanup && prevCleanup(); };
  startTimer(Math.max(baseTime() - 0.5, 3.8));
}
function gameSimon() {
  // Simon corto: mira/escucha la secuencia de colores y repítela.
  const pads = [
    { name: "verde", cls: "simon-green", freq: 392 },
    { name: "rojo", cls: "simon-red", freq: 494 },
    { name: "amarillo", cls: "simon-yellow", freq: 587 },
    { name: "azul", cls: "simon-blue", freq: 659 }
  ];
  const len = clamp(3 + Math.floor(S.level / 2), 3, 7);
  const seq = Array.from({ length: len }, () => rand(4));
  const area = setCard("🧩 SECUENCIA DE COLORES", "Mira la secuencia…",
    "Después repítela tocando los colores en orden");
  area.innerHTML = `<div class="count-badge" id="simonCount">👀 Mira bien…</div>
    <div class="simon-grid">${pads.map((p, i) =>
      `<button type="button" class="simon-pad ${p.cls}" data-i="${i}" disabled aria-label="Color ${p.name}, tecla ${i + 1}"><small>${i + 1}</small></button>`).join("")}</div>`;
  const btns = [...area.querySelectorAll(".simon-pad")];
  S.locked = true; // sin temporizador mientras se muestra
  const flash = (i) => {
    btns.forEach((b) => b.classList.remove("lit"));
    btns[i].classList.add("lit");
    beep(pads[i].freq, .18, "triangle", .14); buzz(18);
    delay(() => btns[i].classList.remove("lit"), 260);
  };
  const stepMs = clamp(620 - S.level * 42, 330, 620);
  seq.forEach((pad, i) => delay(() => { if (S.playing) flash(pad); }, 500 + i * stepMs));
  delay(() => {
    if (!S.playing) return;
    btns.forEach((b) => { b.classList.remove("lit"); b.disabled = false; });
    $("cardTitle").textContent = "¡Ahora repítela!";
    let step = 0;
    $("simonCount").textContent = `Van 0 / ${len}`;
    const press = (i) => {
      if (S.locked || S.paused) return;
      flash(i);
      if (i !== seq[step]) { fail("🧩 ¡Color fuera de orden!"); return; }
      step++;
      $("simonCount").textContent = `Van ${step} / ${len}`;
      if (step >= len) win(160);
    };
    btns.forEach((btn) => btn.addEventListener("pointerdown", (e) => {
      e.preventDefault(); press(Number(btn.dataset.i));
    }));
    const key = (e) => {
      if (isTyping(e)) return;
      const i = Number(e.key) - 1;
      if (i >= 0 && i < 4) { e.preventDefault(); press(i); }
    };
    document.addEventListener("keydown", key);
    S.cleanup = () => document.removeEventListener("keydown", key);
    S.locked = false; hud();
    startTimer(baseTime() + 2.5 + len * 0.45);
  }, 500 + len * stepMs + 320);
}
function gameBullseye() {
  // Diana móvil: un solo tiro. Toca/clica directo sobre la diana o mueve
  // la mira con WASD/flechas y dispara con Espacio/Enter. Al subir de
  // nivel la diana se mueve más rápido y el centro válido se achica.
  const area = setCard("🎯 TOCA EL CENTRO", "¡Acierta en el centro de la diana!",
    "Un solo tiro · en PC mueve la mira con WASD/flechas y dispara con Espacio");
  area.innerHTML = `<div class="arena bullseye-arena" id="bullArena">
      <div class="bullseye" id="bullTarget" aria-hidden="true"><span></span></div>
      <div class="bull-crosshair" id="bullCross" aria-hidden="true">＋</div>
    </div>
    <button type="button" class="action-btn" id="bullShoot">🎯 ¡Disparar!</button>`;
  const arena = $("bullArena"), target = $("bullTarget"), cross = $("bullCross");
  let tx = 18 + rand(64), ty = 18 + rand(64);       // centro de la diana (%)
  let cx = 50, cy = 50;                              // mira (%)
  let vx = (Math.random() < 0.5 ? -1 : 1) * (13 + S.level * 2.4);
  let vy = (Math.random() < 0.5 ? -1 : 1) * (10 + S.level * 1.9);
  let raf = 0, last = performance.now();
  const paint = () => {
    target.style.left = tx + "%"; target.style.top = ty + "%";
    cross.style.left = cx + "%"; cross.style.top = cy + "%";
  };
  const move = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!S.paused && !S.locked) {
      tx += vx * dt; ty += vy * dt;
      if (tx < 12 || tx > 88) { vx *= -1; tx = clamp(tx, 12, 88); }
      if (ty < 14 || ty > 86) { vy *= -1; ty = clamp(ty, 14, 86); }
      paint();
    }
    raf = requestAnimationFrame(move);
  };
  paint();
  raf = requestAnimationFrame(move);
  const shoot = () => {
    if (S.locked || S.paused) return;
    const rect = arena.getBoundingClientRect();
    const dx = (cx - tx) / 100 * rect.width;
    const dy = (cy - ty) / 100 * rect.height;
    const dist = Math.hypot(dx, dy);
    const bullRadius = clamp(34 - S.level * 2.2, 16, 34); // px del centro válido
    cross.classList.add("shot");
    beep(dist <= bullRadius ? 920 : 210, .14, "triangle", .15); buzz(dist <= bullRadius ? 25 : [50, 30, 70]);
    dist <= bullRadius ? win(170)
      : fail(dist <= bullRadius * 2.4 ? "🎯 ¡Cerca! Faltó centro" : "🎯 ¡Muy lejos del centro!");
  };
  arena.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (S.locked || S.paused) return;
    const rect = arena.getBoundingClientRect();
    cx = clamp((e.clientX - rect.left) / rect.width * 100, 0, 100);
    cy = clamp((e.clientY - rect.top) / rect.height * 100, 0, 100);
    paint(); shoot();
  });
  $("bullShoot").addEventListener("pointerdown", (e) => { e.preventDefault(); shoot(); });
  const key = (e) => {
    if (isTyping(e) || S.locked || S.paused) return;
    const step = e.shiftKey ? 2 : 5;
    const k = e.key.toLowerCase();
    if (k === "arrowleft" || k === "a") cx = clamp(cx - step, 0, 100);
    else if (k === "arrowright" || k === "d") cx = clamp(cx + step, 0, 100);
    else if (k === "arrowup" || k === "w") cy = clamp(cy - step, 0, 100);
    else if (k === "arrowdown" || k === "s") cy = clamp(cy + step, 0, 100);
    else if (e.code === "Space" || e.key === "Enter") { e.preventDefault(); shoot(); return; }
    else return;
    e.preventDefault(); paint(); sfx.tap();
  };
  document.addEventListener("keydown", key);
  S.cleanup = () => { cancelAnimationFrame(raf); document.removeEventListener("keydown", key); };
  startTimer(Math.max(baseTime() + 2, 5));
}

/* ---------- Retos cerebrales (se desbloquean por nivel) ---------- */
function optGrid(opts, fmt = (o) => o) {
  return `<div class="options${opts.length === 3 ? " three" : ""}">${opts.map((o, i) =>
    `<button class="opt" data-v="${o}">${fmt(o)}<small>tecla ${i + 1}</small></button>`).join("")}</div>`;
}
function numOptions(ans, spread = 3) {
  const wrong = new Set();
  while (wrong.size < 3) { const w = ans + pick([-spread,-2,-1,1,2,spread]); if (w !== ans) wrong.add(w); }
  return shuffle([ans, ...wrong]);
}
function gameMirror() {
  // Elige la figura que es el ESPEJO horizontal (izquierda↔derecha) de la
  // original. Distractores: la original, el espejo vertical y el giro 180°.
  const size = S.level >= 6 ? 4 : 3;
  const filled = clamp(4 + Math.floor(S.level / 2), 4, size === 4 ? 8 : 6);
  const cells = size * size;
  const keyOf = (set) => [...set].sort((a, b) => a - b).join(",");
  const flipH = (set) => new Set([...set].map(i => Math.floor(i / size) * size + (size - 1 - (i % size))));
  const flipV = (set) => new Set([...set].map(i => (size - 1 - Math.floor(i / size)) * size + (i % size)));
  let original, answer, options;
  for (let tries = 0; tries < 60; tries++) {
    original = new Set(shuffle(Array.from({ length: cells }, (_, i) => i)).slice(0, filled));
    answer = flipH(original);
    const cands = [answer, original, flipV(original), flipV(answer)]; // espejo, igual, vertical, giro 180°
    const seen = new Set(); options = [];
    cands.forEach(c => { const k = keyOf(c); if (!seen.has(k)) { seen.add(k); options.push(c); } });
    // Figura asimétrica y 4 opciones distintas: sin ambigüedad posible.
    if (options.length === 4 && keyOf(answer) !== keyOf(original)) break;
    options = null;
  }
  if (!options) { // respaldo imposible de ambigüo (no debería pasar)
    original = new Set([0, 1, size]); answer = flipH(original);
    options = [answer, original, flipV(original), flipV(answer)];
  }
  const draw = (set, cls) =>
    `<span class="mirror-grid ${cls}" style="grid-template-columns:repeat(${size},1fr)">` +
    Array.from({ length: cells }, (_, i) =>
      `<span class="mirror-cell${set.has(i) ? " on" : ""}"></span>`).join("") + `</span>`;
  const opts = shuffle(options.map(set => ({ set, ok: keyOf(set) === keyOf(answer) })));
  const area = setCard("🪞 ESPEJO", "¿Cuál es su reflejo en el espejo?",
    "El espejo voltea izquierda ↔ derecha, no arriba/abajo");
  area.innerHTML = `<div class="mirror-stage">${draw(original, "mirror-main")}<span class="mirror-icon" aria-hidden="true">🪞</span></div>` +
    `<div class="options mirror-options">${opts.map((o, i) =>
      `<button type="button" class="opt mirror-opt" data-ok="${o.ok}" aria-label="Opción ${i + 1}">${draw(o.set, "")}<small>tecla ${i + 1}</small></button>`).join("")}</div>`;
  bindOptions(area, (el) => el.dataset.ok === "true", "🪞 Ese no era el reflejo", 150);
  startTimer(Math.max(baseTime() + 3, 6));
}

function gameChain() {
  const big = 4 + S.level * 3;
  const form = pick(["a+b-c", "a-b+c", "(a+b)×c", "a×b-c", "a×b+c"]);
  let a = 3 + rand(big), b = 3 + rand(big), c = 2 + rand(9), ans, expr;
  if (form === "a+b-c") { ans = a + b - c; expr = `${a} + ${b} − ${c}`; }
  else if (form === "a-b+c") { ans = a - b + c; expr = `${a} − ${b} + ${c}`; }
  else if (form === "(a+b)×c") { c = 2 + rand(6); ans = (a + b) * c; expr = `(${a} + ${b}) × ${c}`; }
  else if (form === "a×b-c") { b = 2 + rand(9); ans = a * b - c; expr = `${a} × ${b} − ${c}`; }
  else { b = 2 + rand(9); ans = a * b + c; expr = `${a} × ${b} + ${c}`; }
  const area = setCard("⛓️ CADENA", `${expr} = ?`, "Paso a paso, sin calculadora 🧠");
  area.innerHTML = `<div class="big-emoji">🧮</div>` + optGrid(numOptions(ans, 5));
  bindOptions(area, (el) => Number(el.dataset.v) === ans, `⛓️ Era ${ans}`, 150);
  startTimer(Math.max(baseTime() + 2.5, 5.5));
}
function gameCount() {
  const pairs = [["⭐","🌟"],["🍎","🍏"],["🔵","🟣"],["🐶","🐺"],["🍩","🍪"],["❤️","🧡"]];
  const [target, decoy] = pick(pairs);
  const total = S.level >= 6 ? 30 : S.level >= 4 ? 24 : 18;
  const nTarget = 4 + rand(Math.floor(total / 2));
  const cells = shuffle([...Array(nTarget).fill(target), ...Array(total - nTarget).fill(decoy)]);
  const area = setCard("👀 CUENTA", `¿Cuántos ${target} hay?`, `No cuentes los ${decoy}… ¡ojo con los parecidos!`);
  area.innerHTML = `<div class="count-grid">${cells.map(e => `<span>${e}</span>`).join("")}</div>` +
    optGrid(numOptions(nTarget, 2));
  bindOptions(area, (el) => Number(el.dataset.v) === nTarget, `👀 Habían ${nTarget} ${target}`, 150);
  startTimer(Math.max(baseTime() + 3, 6));
}
function gameGridMemory() {
  const side = S.level >= 6 ? 4 : 3, total = side * side;
  const count = clamp(3 + Math.floor(S.level / 2), 3, 7);
  const seq = shuffle(Array.from({ length: total }, (_, i) => i)).slice(0, count);
  const area = setCard("🗺️ POSICIONES", "Memoriza dónde se iluminan…", "Luego tócalas en el mismo orden");
  area.innerHTML = `<div class="count-badge" id="gridCount">👀 Mira bien…</div>
    <div class="pos-grid" style="grid-template-columns:repeat(${side},1fr)">
    ${Array.from({ length: total }, (_, i) => `<button data-i="${i}" disabled aria-label="Casilla ${i + 1}"></button>`).join("")}</div>`;
  const cells = [...area.querySelectorAll(".pos-grid button")];
  S.locked = true;
  const later = delay; // pausa congela la secuencia; cleanup cancela
  const stepMs = clamp(620 - S.level * 40, 340, 620);
  seq.forEach((cell, i) => later(() => {
    if (!S.playing) return;
    cells.forEach(c => c.classList.remove("lit"));
    cells[cell].classList.add("lit"); beep(480 + i * 90, .14, "triangle", .13); buzz(15);
  }, 500 + i * stepMs));
  later(() => {
    if (!S.playing) return;
    cells.forEach(c => { c.classList.remove("lit"); c.disabled = false; });
    $("cardTitle").textContent = "¡Ahora repite las posiciones!";
    let step = 0;
    $("gridCount").textContent = `Van 0 / ${count}`;
    cells.forEach(btn => btn.addEventListener("pointerdown", () => {
      if (S.locked || S.paused || btn.disabled) return;
      if (Number(btn.dataset.i) !== seq[step]) { fail("🗺️ ¡Esa posición no seguía!"); return; }
      btn.classList.add("lit"); btn.disabled = true; sfx.tap(); buzz(10); step++;
      $("gridCount").textContent = `Van ${step} / ${count}`;
      if (step >= count) win(170);
    }));
    S.locked = false; hud();
    startTimer(baseTime() + 3 + count * 0.45);
  }, 500 + count * stepMs + 300);
}
function gameAnagram() {
  const words = [["FUTBOL","⚽"],["MUSICA","🎵"],["PLAYA","🏖️"],["PERRO","🐶"],["LIBRO","📚"],
    ["CIELO","☁️"],["FUEGO","🔥"],["RELOJ","⏰"],["QUESO","🧀"],["TIGRE","🐯"],
    ["AVION","✈️"],["PIZZA","🍕"],["GUITARRA","🎸"],["ELEFANTE","🐘"],["MARIPOSA","🦋"]];
  const pool = S.level >= 6 ? words : words.filter(([w]) => w.length <= 6);
  const [word, emoji] = pick(pool);
  let letters = shuffle(word.split(""));
  if (letters.join("") === word) letters.reverse();
  const area = setCard("🔀 ANAGRAMA", `${emoji} Ordena las letras`, "Toca las letras en orden para formar la palabra");
  area.innerHTML = `<div class="word-slots" id="wordSlots">${word.split("").map(() => "<span>_</span>").join("")}</div>
    <div class="letter-tiles">${letters.map((l, i) => `<button data-l="${l}" data-i="${i}">${l}</button>`).join("")}</div>`;
  const slots = [...area.querySelectorAll("#wordSlots span")];
  let step = 0;
  const press = (btn) => {
    if (S.locked || S.paused || btn.disabled) return;
    if (btn.dataset.l !== word[step]) { fail(`🔀 Era ${word}`); return; }
    btn.disabled = true; btn.classList.add("done");
    slots[step].textContent = word[step]; slots[step].classList.add("filled");
    sfx.tap(); buzz(10); step++;
    if (step >= word.length) win(160);
  };
  const tiles = [...area.querySelectorAll(".letter-tiles button")];
  tiles.forEach(btn => btn.addEventListener("pointerdown", () => press(btn)));
  const key = (e) => {
    if (isTyping(e)) return;
    const btn = tiles.find(t => !t.disabled && t.dataset.l === e.key.toUpperCase());
    if (btn) press(btn);
  };
  document.addEventListener("keydown", key);
  S.cleanup = () => document.removeEventListener("keydown", key);
  startTimer(baseTime() + 3 + word.length * 0.35);
}
function gameCompare() {
  const mk = () => {
    const a = 4 + rand(10 + S.level * 3), b = 3 + rand(12);
    return Math.random() < 0.5
      ? { expr: `${a} + ${b}`, val: a + b }
      : { expr: `${a} × ${2 + rand(6)}`, val: 0, a };
  };
  let left = mk(), right = mk();
  [left, right].forEach(x => { if (!x.val) { const m = Number(x.expr.split("× ")[1]); x.val = x.a * m; } });
  if (left.val === right.val) right.val += 3, right.expr += " + 3";
  const answer = left.val > right.val ? "left" : "right";
  const area = setCard("⚖️ ¿CUÁL ES MAYOR?", "Calcula ambas… y elige la mayor", "No te dejes llevar por la primera impresión");
  area.innerHTML = `<div class="big-emoji">🤯</div><div class="options">
    <button class="opt" data-v="left">${left.expr}<small>tecla 1</small></button>
    <button class="opt" data-v="right">${right.expr}<small>tecla 2</small></button></div>`;
  bindOptions(area, (el) => el.dataset.v === answer,
    `⚖️ ${left.expr} = ${left.val} · ${right.expr} = ${right.val}`, 160);
  startTimer(Math.max(baseTime() + 2, 5));
}
function gameLogic() {
  const cond = () => {
    const n = 2 + rand(30 + S.level * 5);
    return pick([
      { t: `${n} es par`, v: n % 2 === 0 },
      { t: `${n} es impar`, v: n % 2 === 1 },
      { t: `${n} > ${n + pick([-5,-1,1,5])}`, v: null, n },
      { t: `${n} es múltiplo de 3`, v: n % 3 === 0 },
      { t: `${n} tiene 2 cifras`, v: n >= 10 && n <= 99 }
    ]);
  };
  let c1 = cond(), c2 = cond();
  [c1, c2].forEach(c => { if (c.v === null) c.v = c.n > Number(c.t.split("> ")[1]); });
  const and = Math.random() < 0.5;
  const answer = and ? (c1.v && c2.v) : (c1.v || c2.v);
  const area = setCard("🧠 LÓGICA", `${c1.t} ${and ? "Y" : "O"} ${c2.t}`,
    and ? "Con Y, ambas deben ser verdad" : "Con O, basta que una sea verdad");
  area.innerHTML = `<div class="big-emoji">🤔</div><div class="options">
    <button class="opt" data-v="true">✅ Verdadero<small>tecla 1</small></button>
    <button class="opt" data-v="false">❌ Falso<small>tecla 2</small></button></div>`;
  bindOptions(area, (el) => (el.dataset.v === "true") === answer,
    answer ? "🧠 ¡Era verdadero!" : "🧠 ¡Era falso!", 160);
  startTimer(Math.max(baseTime() + 2, 5));
}

function bindOptions(area, isRight, failMsg, points = 110) {
  const btns = [...area.querySelectorAll(".opt")];
  btns.forEach(btn => {
    btn.addEventListener("pointerdown", () => {
      if (S.locked || S.paused || btn.disabled) return;
      isRight(btn) ? win(points) : fail(failMsg);
    });
  });
  const key = (e) => {
    if (isTyping(e)) return;
    const i = Number(e.key) - 1;
    if (btns[i] && !S.locked && !S.paused && !btns[i].disabled)
      isRight(btns[i]) ? win(points) : fail(failMsg);
  };
  document.addEventListener("keydown", key);
  S.cleanup = () => document.removeEventListener("keydown", key);
}

/* ---------- Inicio / fin / poderes ---------- */
/* Pequeña base local: historial de partidas guardado en el navegador */
function loadHistory() {
  if (access === "choose") return [];
  const list = store.get(pkey("history"), undefined);
  if (Array.isArray(list)) return list;
  if (access === "guest" && !guestName) { // historial anterior a las cuentas
    try { return JSON.parse(localStorage.getItem("racha-history") || "[]"); } catch { return []; }
  }
  return [];
}
function mergeHistory(incoming) {
  const keyOf = (g) => g.ts ? "ts:" + g.ts : [g.score,g.streak,g.level,g.date].join("|");
  const byKey = new Map();
  [...loadHistory(), ...incoming].forEach(g => { if (g && !byKey.has(keyOf(g))) byKey.set(keyOf(g), g); });
  const list = [...byKey.values()]
    .sort((a,b) => (Number(b.ts)||0) - (Number(a.ts)||0)).slice(0, 10);
  progressSet("history", list);
  return list;
}
function saveHistory(entry) {
  const list = loadHistory(); list.unshift({ ...entry, ts: entry.ts || Date.now() });
  progressSet("history", list.slice(0, 10));
  return list;
}
function renderStart() {
  if (access === "choose") {
    $("bestScore").innerHTML = `🔐 Elige tu cuenta<b>—</b><span style="font-size:.9rem">Tu progreso se guarda separado por usuario.</span>`;
    $("history").innerHTML = ""; $("records").innerHTML = "";
    $("profileStats").innerHTML = "";
    $("rushBest").textContent = "⚡ 60 segundos, sin vidas: ¿cuántos puntos sacas?";
    $("hardcoreBest").textContent = "💀 Una vida, retos difíciles y casi sin tiempo. Si pierdes, perdiste.";
    renderAuth(); renderLeaderboard(); return;
  }
  $("bestScore").innerHTML = S.best > 0
    ? `🏆 Tu máximo de puntos<b>${S.best}</b>`
    : `🏆 Tu máximo de puntos<b>—</b><span style="font-size:.9rem">Aún no juegas. ¡A poner la primera marca!</span>`;
  const list = loadHistory();
  $("history").innerHTML = "<h3>Últimas partidas</h3>" + (list.length
    ? "<ol>" + list.slice(0, 5).map((g) => `<li><b>${g.score} pts</b> · 🔥${g.streak} · Nv. ${g.level} · ${g.date}</li>`).join("") + "</ol>"
    : '<p class="empty">Todavía no hay partidas guardadas.</p>');
  $("records").innerHTML = recordsHtml();
  $("rushBest").textContent = S.rushBest > 0
    ? `⚡ Tu mejor contrarreloj: ${S.rushBest} pts` : "⚡ 60 segundos, sin vidas: ¿cuántos puntos sacas?";
  $("hardcoreBest").textContent = S.hardcoreBest > 0
    ? `💀 Tu mejor hardcore: ${S.hardcoreBest} pts` : "💀 Una vida, retos difíciles y casi sin tiempo. Si pierdes, perdiste.";
  const lp = store.get(pkey("lastPlayed"), null);
  const lpTxt = lp ? new Date(lp).toLocaleString("es-MX", { day:"numeric", month:"short", hour:"numeric", minute:"2-digit" }) : "Todavía no juegas";
  $("profileStats").innerHTML =
    `<div><span>🏆 Récord</span><b>${S.best} pts</b></div>` +
    `<div><span>🔥 Mejor racha</span><b>${S.bestStreak}</b></div>` +
    `<div><span>⬆️ Nivel máximo</span><b>Nv. ${S.bestLevel}</b></div>` +
    `<div><span>🎮 Partidas</span><b>${S.games}</b></div>` +
    `<div><span>🪙 Monedas</span><b>${S.coins}</b></div>` +
    `<div><span>💀 Récord Hardcore</span><b>${S.hardcoreBest} pts</b></div>` +
    `<div><span>🕐 Última vez que jugaste</span><b>${lpTxt}</b></div>`;
  renderAuth();
  renderLeaderboard();
}
function recordsHtml() {
  return `<span>Récord<b>${S.best}</b></span><span>Mejor racha<b>🔥 ${S.bestStreak}</b></span>
          <span>Nivel máx.<b>${S.bestLevel}</b></span><span>Partidas<b>${S.games}</b></span>`;
}
function startGame(mode = "normal") {
  if (access === "choose") { toast("👆 Primero inicia sesión o entra como invitado"); return; }
  cleanup(); cancelAnimationFrame(S.raf);
  clearTimeout(S.advanceTimer); S.transitionSeq++;
  const m = mode === "rush" ? "rush" : mode === "hardcore" ? "hardcore" : "normal";
  Object.assign(S, { playing: true, paused: false, score: 0,
    lives: m === "hardcore" ? 1 : 3, streak: 0,
    bestStreakRun: 0, level: m === "hardcore" ? 6 : 1, xp: 0, round: 0, likes: 0,
    lastType: "", locked: true, mode: m, rushLeft: 60 });
  S.bestAtStart = S.mode === "rush" ? S.rushBest
    : S.mode === "hardcore" ? S.hardcoreBest : S.best;
  clearInterval(S.rushTimer);
  if (S.mode === "rush") {
    // Cuenta atrás global de 60s; la pausa la congela igual que el reto.
    let lastTick = performance.now();
    S.rushTimer = setInterval(() => {
      const now = performance.now();
      if (!S.playing || S.mode !== "rush") { clearInterval(S.rushTimer); return; }
      if (!S.paused) {
        S.rushLeft -= (now - lastTick) / 1000;
        if (S.rushLeft <= 0) { S.rushLeft = 0; clearInterval(S.rushTimer); gameOver(); return; }
        safeCall(hud);
      }
      lastTick = now;
    }, 200);
  }
  S.games++; progressSet("games", S.games);
  if (S.mode === "hardcore") { S.hardcoreGames++; progressSet("hardcoreGames", S.hardcoreGames); }
  touchProgress();
  safeCall(() => syncLeaderboard({ render:false }));
  shownScore = 0; unlockAudio(); sfx.good();
  updatePresenceNow(); // playing=true en cuanto empieza la partida
  $("overlay").classList.add("hidden");
  $("pauseBtn").textContent = "⏸️"; $("pauseOverlay").classList.add("hidden"); document.body.classList.remove("paused");
  safeCall(hud); toast(S.mode === "rush" ? "⚡ ¡60 segundos, sin vidas!"
    : S.mode === "hardcore" ? "💀 Hardcore: una vida. Si pierdes, perdiste." : "🔥 ¡Mantén la racha!");
  nextRound();
}
function showGameOverOverlay() {
  const isRecord = S.score > S.bestAtStart && S.score > 0; // la marca ya sube en vivo
  const rush = S.mode === "rush", hardcore = S.mode === "hardcore";
  $("overlayTitle").textContent = rush
    ? (isRecord ? "⚡ ¡Nuevo récord contrarreloj!" : "⚡ ¡Tiempo!")
    : hardcore
      ? (isRecord ? "💀 ¡Nuevo récord Hardcore!" : "💀 Perdiste. Así es Hardcore.")
      : (isRecord ? "🏆 ¡Nuevo récord!" : "💀 Fin de la racha");
  $("overlayText").innerHTML =
    `Hiciste <b>${S.score} puntos</b> · racha de 🔥${S.bestStreakRun} · nivel ${S.level} · ${S.round} retos.` +
    (isRecord ? "<br>¡Tu mejor marca hasta ahora!"
      : `<br>Tu récord${rush ? " contrarreloj" : hardcore ? " Hardcore" : ""} es ${Math.max(rush ? S.rushBest : hardcore ? S.hardcoreBest : S.best, S.score)}. ¿Otra vez?`);
  safeCall(() => showPanel("home")); // «Otra vez» siempre a la vista
  $("startBtn").textContent = "🔁 Otra vez";
  $("startBtn").disabled = access === "choose";
  $("rushBtn").disabled = access === "choose";
  $("hardcoreBtn").disabled = access === "choose";
  $("overlay").classList.remove("hidden");
}
function gameOver() {
  if (S.phase === "over" && !S.playing) { showGameOverOverlay(); return; }
  S.playing = false; S.paused = false; S.locked = true; setPhase("over");
  clearInterval(S.rushTimer);
  updatePresenceNow(); // playing=false: queda activo en menú
  S.transitionSeq++; clearTimeout(S.advanceTimer);
  $("pauseOverlay").classList.add("hidden"); document.body.classList.remove("paused");
  $("pauseBtn").textContent = "⏸️";
  cleanup(); cancelAnimationFrame(S.raf);
  if (S.mode === "rush") S.rushBest = Math.max(S.rushBest, S.score);
  else if (S.mode === "hardcore") {
    S.hardcoreBest = Math.max(S.hardcoreBest, S.score);
    S.hardcoreBestStreak = Math.max(S.hardcoreBestStreak, S.bestStreakRun);
    queueHardcoreSync("game-over"); // su top aparte, con reintentos
  }
  else S.best = Math.max(S.best, S.score);
  S.bestStreak = Math.max(S.bestStreak, S.bestStreakRun);
  if (S.mode !== "hardcore") S.bestLevel = Math.max(S.bestLevel, S.level);
  // Overlay PRIMERO: guardar/renderizar/sincronizar jamás debe impedir
  // que aparezca el fin de partida con su botón «Otra vez».
  showGameOverOverlay();
  safeCall(() => { saveProgress(true); progressSet("lastPlayed", Date.now()); });
  safeCall(() => saveHistory({ score: S.score, streak: S.bestStreakRun, level: S.level, mode: S.mode,
    date: new Date().toLocaleDateString("es-MX", { day: "numeric", month: "short" }) }));
  safeCall(() => { sfx.over(); buzz([120, 60, 200]); });
  safeCall(renderStart);
  safeCall(() => syncLeaderboard());
  safeCall(hud);
}
function spend(cost, fn, msg) {
  if (S.mode === "hardcore") { toast("💀 Sin ventajas en Hardcore"); return; }
  if (S.level < 5) { toast("🔒 Ventajas desde el nivel 5"); return; }
  if (!S.playing || S.locked || S.paused) return;
  if (S.coins < cost) { toast(`🪙 Te faltan monedas (${cost})`); sfx.bad(); return; }
  S.coins -= cost; progressSet("coins", S.coins); fn(); touchProgress(); scheduleCloudSync(); toast(msg); sfx.coin(); hud();
}
$("timeBtn").addEventListener("click", () =>
  spend(20, () => { S.deadline += 3000; S.duration += 3000; }, "⏳ +3 segundos"));
$("skipBtn").addEventListener("click", () => {
  if (!S.playing || S.locked || S.paused) return;
  spend(15, () => { S.locked = true; setPhase("transition"); cancelAnimationFrame(S.raf); cleanup(); scheduleAdvance(250, false); safeCall(hud); }, "⏭️ Saltado, sin perder vida");
});
$("likeBtn").addEventListener("click", () => {
  if (S.mode === "hardcore") { toast("💀 Sin ventajas en Hardcore"); return; }
  if (S.level < 5) { toast("🔒 Ventajas desde el nivel 5"); return; }
  if (!S.playing || S.paused) return;
  S.likes++; sfx.tap(); burst("❤️");
  if (S.likes % 10 === 0) {
    S.coins += 8; progressSet("coins", S.coins); touchProgress(); scheduleCloudSync();
    if (!S.locked && S.deadline > performance.now()) { S.deadline += 2000; S.duration += 2000; }
    toast("❤️ ¡Apoyo x10! +8🪙 y +2s"); sfx.coin();
  }
  hud();
});
$("modeBtn").addEventListener("click", () => {
  store.set("mode", S.pc ? "mobile" : "pc");
  applyMode();
  toast(S.pc ? "🖥️ Modo PC activado" : "📱 Modo móvil activado");
});
pcQuery.addEventListener?.("change", () => { if (!store.get("mode", null)) applyMode(); });
$("soundBtn").addEventListener("click", () => {
  S.sound = !S.sound; store.set("sound", S.sound); hud();
  if (S.sound) { unlockAudio(); setTimeout(() => sfx.good(), 60); toast("🔊 Sonido activado"); }
  else toast("🔇 Sonido apagado");
});
function setPaused(paused) {
  if (!S.playing || S.paused === paused) return;
  S.paused = paused;
  $("pauseBtn").textContent = S.paused ? "▶️" : "⏸️";
  $("pauseOverlay").classList.toggle("hidden", !S.paused);
  document.body.classList.toggle("paused", S.paused);
  if (S.paused) { S.pauseLeft = Math.max(0, S.deadline - performance.now()); cancelAnimationFrame(S.raf); }
  else if (!S.locked) startTimer(Math.max(0.3, (S.pauseLeft || S.duration) / 1000), true);
  hud();
}
$("pauseBtn").addEventListener("click", () => setPaused(!S.paused));
$("resumeBtn").addEventListener("click", () => setPaused(false));
$("startBtn").addEventListener("click", () => startGame(S.mode));
$("rushBtn").addEventListener("click", () => startGame("rush"));
$("hardcoreBtn").addEventListener("click", () => startGame("hardcore"));
document.addEventListener("keydown", (e) => {
  if (isTyping(e)) return; // escribir tu nombre no debe arrancar el juego ni pausar
  if (!S.playing && access !== "choose" && (e.code === "Space" || e.code === "Enter") &&
      !$("overlay").classList.contains("hidden")) { e.preventDefault(); startGame(S.mode); }
  if (e.key.toLowerCase() === "p") { setPaused(!S.paused); return; }
  if (S.paused) return;
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden && S.playing && !S.paused) $("pauseBtn").click();
});

/* ---------- Acceso con Google / invitado ---------- */
const MENU_PANELS = ["home","profile","top","manual","admin"];
function showPanel(tab) {
  document.querySelectorAll(".menu-tab").forEach((b) => b.classList.toggle("active", b.dataset.tab === tab));
  MENU_PANELS.forEach((t) => $("panel-" + t).classList.toggle("hidden", t !== tab));
  if (tab !== "top") stopTopFallback(); // el respaldo del Top solo corre abierto
}
function renderProfileBanner() {
  const wrap = $("profileBanner"), img = $("profileBannerImg");
  if (!wrap || !img) return;
  const src = access === "choose" ? "" : safeImgSrc(customBanner);
  wrap.classList.toggle("hidden", !src);
  $("authBox").classList.toggle("has-banner", !!src);
  if (src) {
    img.src = src;
    img.style.transform = customBannerMeta
      ? `translate(${customBannerMeta.tx * 100}%,${customBannerMeta.ty * 100}%) scale(${customBannerMeta.zoom})` : "";
  } else img.removeAttribute("src");
}
function renderAuth() {
  $("authChoose").classList.toggle("hidden", access !== "choose");
  $("authProfile").classList.toggle("hidden", access !== "google");
  $("authGuest").classList.toggle("hidden", access !== "guest");
  $("startBtn").disabled = access === "choose";
  $("rushBtn").disabled = access === "choose";
  $("hardcoreBtn").disabled = access === "choose";
  $("startBtn").textContent = access === "choose" ? "Elige cómo entrar 👆"
    : ($("startBtn").textContent.includes("Otra vez") ? "🔁 Otra vez" : "▶ Jugar");
  const photoUrl = access === "choose" ? "" : profilePhotoUrl();
  const photoImg = $("profilePhoto");
  if (photoUrl) { photoImg.src = photoUrl; photoImg.style.display = ""; }
  else { photoImg.removeAttribute("src"); photoImg.style.display = "none"; }
  photoImg.style.transform = customPhoto && customPhotoMeta
    ? `translate(${customPhotoMeta.tx * 100}%,${customPhotoMeta.ty * 100}%) scale(${customPhotoMeta.zoom})` : "";
  $("profilePhotoFallback").classList.toggle("hidden", !!photoUrl);
  if (access === "google" && profile) {
    $("profileName").textContent = displayName();
    $("profileAdminBadge").classList.toggle("hidden", !isAdmin());
  } else {
    // Nada del usuario anterior queda visible al cerrar sesión / cambiar de cuenta.
    $("profileName").textContent = "";
    $("profileAdminBadge").classList.add("hidden");
  }
  renderProfileBanner();
  renderCustomize();
  renderFeedbackComposer();
  if (commentsLoaded) renderComments();
  $("adminTab").classList.toggle("hidden", !isAdmin());
  if (!isAdmin()) {
    clearAdminData();
    if (!$("panel-admin").classList.contains("hidden")) showPanel(access === "choose" ? "profile" : "home");
  }
  $("guestNameLabel").textContent = access === "guest" ? displayName() : "Invitado";
  $("googleReconnectBtn").classList.toggle("hidden",
    !(access === "google" && googleNeedsReconnect));
  if (access === "choose") {
    $("guestNameInput").value = ""; // no precargar el nombre del usuario anterior
    if (forceProfileOnChoose) { showPanel("profile"); forceProfileOnChoose = false; }
  }
}
function setAccess(next, nextProfile = null, saveOutgoing = true) {
  // La cuenta saliente se marca offline antes de cambiar de identidad.
  if (access !== "choose") stopPresenceHeartbeat({ offline: true });
  // Guarda el progreso saliente bajo SU cuenta antes de cambiar.
  if (saveOutgoing && access !== "choose") saveProgress(false);
  clearTimeout(cloudSyncTimer); clearTimeout(syncRetryTimer);
  syncNotice = ""; syncRetryCount = 0;
  accountEpoch++; // cargas/sincronizaciones en curso de la cuenta anterior se descartan
  boardCaches.general = null; boardCaches.hardcore = null; leaderboardCache = null;
  closePlayerCard({ save: false });
  access = next; profile = nextProfile;
  if (next !== "google") googleNeedsReconnect = false;
  if (next === "choose") forceProfileOnChoose = true;
  store.set("access", access);
  if (profile) store.set("profile", profile); else store.remove("profile");
  loadProgress(); // choose = ceros; google/invitado = solo su propio progreso
  if (!isAdmin()) { topLiveUsRows = null; leaderboardCache = null; }
  closePlayerCard({ save:false }); closeAdminDetail();
  if (!isAdmin()) clearAdminData();
  renderStart(); hud();
}
function enterGuest(name) {
  const clean = (name || "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 24);
  if (!clean) {
    // Invitado siempre con nombre: así su cuenta aparece en Admin y en el
    // Top con su identidad, sin filas «Invitado» duplicadas sin dueño.
    $("authMsg").textContent = "👤 Escribe tu nombre de usuario para entrar como invitado.";
    $("guestNameInput").focus();
    return;
  }
  const outgoingAccess = access, outgoingGuestName = guestName;
  if (outgoingAccess !== "choose") stopPresenceHeartbeat({ offline: true });
  if (outgoingAccess !== "choose") saveProgress(false);
  const prev = { coins:S.coins, best:S.best, bestStreak:S.bestStreak, bestLevel:S.bestLevel, games:S.games };
  const prevLast = outgoingAccess === "guest" ? store.get(pkey("lastPlayed"), null) : null;
  const prevCustom = { customName, customPhoto, customPhotoMeta, customBanner, customBannerMeta, customUpdatedAt };
  // Solo hereda quien jugaba como invitado SIN nombre y ahora se pone uno.
  // Cambiar de un nombre a otro, o venir de Google, jamás copia progreso ajeno.
  const mayInherit = outgoingAccess === "guest" && !outgoingGuestName && !!clean;
  clearTimeout(cloudSyncTimer); clearTimeout(syncRetryTimer);
  syncNotice = ""; syncRetryCount = 0; accountEpoch++;
  boardCaches.general = null; boardCaches.hardcore = null; leaderboardCache = null;
  closePlayerCard({ save: false });
  guestName = clean; store.set("guestName", guestName);
  access = "guest"; profile = null; googleNeedsReconnect = false;
  store.set("access", "guest"); store.remove("profile");
  loadProgress();
  if (mayInherit && S.best === 0 && S.games === 0 && S.coins === 0 &&
      (prev.best > 0 || prev.games > 0 || prev.coins > 0)) {
    Object.assign(S, prev);
    if (prevLast) progressSet("lastPlayed", prevLast);
    saveProgress(true);
  }
  // Nombre/foto de invitado SIN nombre también se heredan al ponerse nombre.
  if (mayInherit && !customName && !customPhoto && !customBanner &&
      (prevCustom.customName || prevCustom.customPhoto || prevCustom.customBanner)) {
    ({ customName, customPhoto, customPhotoMeta, customBanner, customBannerMeta, customUpdatedAt } = prevCustom);
    persistCustomization();
  }
  closePlayerCard({ save:false }); closeAdminDetail(); clearAdminData();
  renderStart(); hud();
  toast("👤 Jugando como " + (guestName || "invitado"));
  registerCloudAccount(); // users/{uid} de inmediato, aunque no juegue
}
$("guestBtn").addEventListener("click", () => enterGuest($("guestNameInput").value));
$("guestNameInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); enterGuest($("guestNameInput").value); }
});
$("guestLoginBtn").addEventListener("click", () => { saveProgress(false); setAccess("choose", null, false); });
$("signOutBtn").addEventListener("click", async () => {
  const epoch = accountEpoch;
  stopPresenceHeartbeat({ offline: true }); // antes del signOut de Firebase
  saveProgress(false); // el progreso queda guardado bajo esta cuenta
  googleNeedsReconnect = false;
  try { const fb = await firebaseReady(); if (fb) await fb.authMod.signOut(fb.auth); } catch {}
  if (epoch !== accountEpoch) return; // ya entró otra cuenta mientras tanto
  setAccess("choose", null, false);
  toast("Sesión cerrada");
});
/* ---------- Personalización: nombre visible y foto/GIF ---------- */
const GIF_ANIMATED_MAX = 250 * 1024;   // GIF animado conservado tal cual
const PHOTO_FILE_MAX = 12 * 1024 * 1024;
function renderCustomize() {
  const box = $("customizeBox");
  if (!box) return;
  box.classList.toggle("hidden", access === "choose");
  if (access === "choose") { closePhotoEditor(); return; }
  const url = profilePhotoUrl();
  const img = $("customPhotoPreview");
  if (url) { img.src = url; img.style.display = ""; } else {
    img.removeAttribute("src"); img.style.display = "none";
  }
  img.style.transform = customPhoto && customPhotoMeta
    ? `translate(${customPhotoMeta.tx * 100}%,${customPhotoMeta.ty * 100}%) scale(${customPhotoMeta.zoom})` : "";
  $("customPhotoFallback").classList.toggle("hidden", !!url);
  $("photoRemoveBtn").classList.toggle("hidden", !customPhoto);
  const bannerSrc = safeImgSrc(customBanner);
  const bannerImg = $("bannerPreviewImg");
  if (bannerSrc) { bannerImg.src = bannerSrc; bannerImg.style.display = ""; }
  else { bannerImg.removeAttribute("src"); bannerImg.style.display = "none"; }
  bannerImg.style.transform = customBanner && customBannerMeta
    ? `translate(${customBannerMeta.tx * 100}%,${customBannerMeta.ty * 100}%) scale(${customBannerMeta.zoom})` : "";
  $("bannerPreviewFallback").style.display = bannerSrc ? "none" : "";
  $("bannerRemoveBtn").classList.toggle("hidden", !customBanner);
  const input = $("displayNameInput");
  if (document.activeElement !== input) input.value = customName;
}
function saveCustomization(message) {
  customUpdatedAt = Date.now();
  persistCustomization();
  renderStart(); hud();
  if (message) { $("customMsg").textContent = message; toast(message); }
  updatePresenceNow(); // presencia con nombre/foto nuevos
  syncLeaderboard(); // el Top/Admin se actualizan con nombre y foto nuevos
}
$("displayNameSave").addEventListener("click", () => {
  if (access === "choose") return;
  const name = cleanDisplayName($("displayNameInput").value);
  if (!validDisplayName(name)) {
    $("customMsg").textContent = "⚠️ El nombre debe tener entre 2 y 24 caracteres.";
    return;
  }
  customName = name;
  saveCustomization(name ? "✅ Nombre guardado: " + name : "✅ Nombre original restablecido");
});
$("displayNameInput").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); $("displayNameSave").click(); }
});
$("photoRemoveBtn").addEventListener("click", () => {
  if (access === "choose" || !customPhoto) return;
  customPhoto = ""; customPhotoMeta = null;
  saveCustomization(access === "google"
    ? "✅ Foto quitada: vuelves a tu foto de Google" : "✅ Foto quitada");
});

$("bannerRemoveBtn").addEventListener("click", () => {
  if (access === "choose" || !customBanner) return;
  customBanner = ""; customBannerMeta = null;
  saveCustomization("✅ Banner quitado");
});

/* Editor de ajuste (foto circular y banner rectangular 3:1): arrastra
   para mover, zoom con slider o pinza. Imagen fija -> canvas comprimido
   (foto 256x256 ~60 KB; banner 900x300 ~120 KB). GIF chico -> se conserva
   animado y el encuadre viaja como meta {tx, ty, zoom}. */
let crop = null; // {kind, src, natW, natH, zoom, ox, oy, isGif, keepAnimated}
const CROP_STAGE = 220;                 // foto: 220x220
const BANNER_STAGE_W = 330, BANNER_STAGE_H = 110; // banner: marco 3:1
const BANNER_GIF_MAX = 300 * 1024;      // GIF de banner animado conservado
const cropStageSize = () => crop && crop.kind === "banner"
  ? { w: BANNER_STAGE_W, h: BANNER_STAGE_H } : { w: CROP_STAGE, h: CROP_STAGE };
function cropOverflow() {
  if (!crop) return { x: 0, y: 0 };
  const { w, h } = cropStageSize();
  const scale0 = Math.max(w / crop.natW, h / crop.natH); // object-fit: cover
  return {
    x: Math.max(0, (crop.natW * scale0 * crop.zoom - w) / 2),
    y: Math.max(0, (crop.natH * scale0 * crop.zoom - h) / 2)
  };
}
function drawCrop() {
  if (!crop) return;
  const max = cropOverflow();
  crop.ox = clamp(crop.ox, -max.x, max.x);
  crop.oy = clamp(crop.oy, -max.y, max.y);
  const { w } = cropStageSize();
  const k = ($("cropStage").clientWidth || w) / w;
  $("cropImg").style.transform =
    `translate(${crop.ox * k}px,${crop.oy * k}px) scale(${crop.zoom})`;
  $("cropZoom").value = crop.zoom;
}
function closePhotoEditor() {
  crop = null;
  const editor = $("photoEditor");
  if (editor) editor.classList.add("hidden");
  const stage = $("cropStage");
  if (stage) stage.classList.remove("banner-mode");
  ["photoFile", "bannerFile"].forEach((id) => { const f = $(id); if (f) f.value = ""; });
}
function openCropEditor(file, kind) {
  if (!file) return;
  if (!/^image\//.test(file.type)) {
    $("customMsg").textContent = "⚠️ Elige una imagen o un GIF.";
    return;
  }
  if (file.size > PHOTO_FILE_MAX) {
    $("customMsg").textContent = "⚠️ La imagen pesa demasiado (máx. 12 MB).";
    return;
  }
  const reader = new FileReader();
  reader.onerror = () => { $("customMsg").textContent = "⚠️ No se pudo leer la imagen."; };
  reader.onload = () => {
    const src = String(reader.result || "");
    const img = new Image();
    img.onerror = () => { $("customMsg").textContent = "⚠️ Esa imagen no se pudo abrir."; };
    img.onload = () => {
      const isGif = file.type === "image/gif" || /\.gif$/i.test(file.name);
      const gifMax = kind === "banner" ? BANNER_GIF_MAX : GIF_ANIMATED_MAX;
      crop = { kind, src, natW: img.naturalWidth || 1, natH: img.naturalHeight || 1,
        zoom: 1, ox: 0, oy: 0, isGif,
        keepAnimated: isGif && file.size <= gifMax };
      $("cropImg").src = src;
      $("cropStage").classList.toggle("banner-mode", kind === "banner");
      $("cropStage").setAttribute("aria-label", kind === "banner"
        ? "Ajusta tu banner: arrastra para mover" : "Ajusta tu foto: arrastra para mover");
      $("cropSave").textContent = kind === "banner" ? "Guardar banner" : "Guardar foto";
      $("photoEditor").classList.remove("hidden");
      $("cropNote").textContent = crop.keepAnimated
        ? "🎞️ GIF animado: se conserva el movimiento y tu encuadre. Arrastra y usa el zoom o pinza."
        : isGif
          ? `⚠️ Ese GIF pesa más de ${Math.round(gifMax / 1024)} KB: al recortarlo quedará como imagen fija. Arrastra y usa el zoom o pinza.`
          : kind === "banner"
            ? "Arrastra el banner para encuadrarlo en el marco 3:1 y usa el zoom (o pinza con dos dedos)."
            : "Arrastra la foto para encuadrarla y usa el zoom (o pinza con dos dedos).";
      $("customMsg").textContent = "";
      drawCrop();
      $("photoEditor").scrollIntoView({ behavior: "smooth", block: "nearest" });
    };
    img.src = src;
  };
  reader.readAsDataURL(file);
}
$("photoUploadBtn").addEventListener("click", () => {
  if (access !== "choose") $("photoFile").click();
});
$("bannerUploadBtn").addEventListener("click", () => {
  if (access !== "choose") $("bannerFile").click();
});
$("photoFile").addEventListener("change", () =>
  openCropEditor($("photoFile").files && $("photoFile").files[0], "photo"));
$("bannerFile").addEventListener("change", () =>
  openCropEditor($("bannerFile").files && $("bannerFile").files[0], "banner"));
$("cropZoom").addEventListener("input", () => {
  if (!crop) return;
  crop.zoom = clamp(Number($("cropZoom").value) || 1, 1, 3);
  drawCrop();
});
$("cropCancel").addEventListener("click", closePhotoEditor);
(() => {
  const stage = $("cropStage");
  const pointers = new Map();
  let lastPinch = 0;
  stage.addEventListener("pointerdown", (e) => {
    if (!crop) return;
    stage.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    lastPinch = 0;
  });
  stage.addEventListener("pointermove", (e) => {
    if (!crop || !pointers.has(e.pointerId)) return;
    const prev = pointers.get(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      if (lastPinch > 0 && dist > 0)
        crop.zoom = clamp(crop.zoom * (dist / lastPinch), 1, 3);
      lastPinch = dist;
    } else if (pointers.size === 1) {
      const { w } = cropStageSize();
      const k = w / ($("cropStage").clientWidth || w);
      crop.ox += (e.clientX - prev.x) * k;
      crop.oy += (e.clientY - prev.y) * k;
    }
    drawCrop();
  });
  const end = (e) => { pointers.delete(e.pointerId); lastPinch = 0; };
  stage.addEventListener("pointerup", end);
  stage.addEventListener("pointercancel", end);
})();
function croppedDataUrl() {
  // Recorta lo visible en el marco y comprime (foto ~60 KB, banner ~120 KB).
  const { w, h } = cropStageSize();
  const scale0 = Math.max(w / crop.natW, h / crop.natH);
  const k = scale0 * crop.zoom;
  const sw = w / k, sh = h / k;
  const sx = (crop.natW - sw) / 2 - crop.ox / k;
  const sy = (crop.natH - sh) / 2 - crop.oy / k;
  const img = $("cropImg");
  const tries = crop.kind === "banner"
    ? [[900, 300, .82], [900, 300, .65], [720, 240, .7], [600, 200, .6], [480, 160, .55]]
    : [[256, 256, .82], [256, 256, .65], [192, 192, .7], [160, 160, .6], [128, 128, .55]];
  const maxLen = crop.kind === "banner" ? 164000 : 82000; // ~120 KB / ~60 KB
  for (const [dimW, dimH, quality] of tries) {
    const canvas = document.createElement("canvas");
    canvas.width = dimW; canvas.height = dimH;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#191927"; ctx.fillRect(0, 0, dimW, dimH);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dimW, dimH);
    let url = canvas.toDataURL("image/webp", quality);
    if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", quality);
    if (url.length <= maxLen || dimW === tries[tries.length - 1][0]) return url;
  }
}
$("cropSave").addEventListener("click", () => {
  if (!crop || access === "choose") return;
  const kind = crop.kind;
  const { w, h } = cropStageSize();
  try {
    if (crop.keepAnimated) {
      const meta = { tx: crop.ox / w, ty: crop.oy / h, zoom: crop.zoom };
      if (kind === "banner") { customBanner = crop.src; customBannerMeta = meta; }
      else { customPhoto = crop.src; customPhotoMeta = meta; }
    } else if (kind === "banner") {
      customBanner = croppedDataUrl(); customBannerMeta = null;
    } else {
      customPhoto = croppedDataUrl(); customPhotoMeta = null;
    }
  } catch (err) {
    console.warn("[Racha] guardar " + kind, err);
    $("customMsg").textContent = "⚠️ No se pudo procesar la imagen. Prueba con otra.";
    return;
  }
  closePhotoEditor();
  saveCustomization(kind === "banner" ? "✅ Banner guardado" : "✅ Foto de perfil guardada");
});

/* ---------- Login con Google vía Google Identity Services ----------
   GIS (accounts.google.com/gsi/client) con el Client ID del proyecto
   racha-infinita entrega un id_token; Firebase Auth lo canjea con
   signInWithCredential(GoogleAuthProvider.credential(id_token)).
   El botón propio dispara el prompt One Tap; si no se muestra (skipped /
   dismissed / no mostrado), se renderiza el botón oficial de GIS como
   respaldo visible. */
let googleLoginBusy = false;
let gisPromise = null;
let gisInitialized = false;
let gisFallbackShown = false;
function profileFromFirebaseUser(user) {
  return { name: user.displayName || "", email: String(user.email || "").toLowerCase(),
    picture: user.photoURL || "", sub: user.uid || "" };
}
function googleAuthErrorMessage(err) {
  switch (err && err.code) {
    case "auth/unauthorized-domain":
      return "⚠️ Este dominio no está autorizado para iniciar sesión con Google (auth/unauthorized-domain). Avísale a SoyMr; mientras puedes jugar como invitado.";
    case "auth/network-request-failed":
      return "⚠️ Sin conexión para iniciar sesión con Google (auth/network-request-failed). Revisa tu internet e inténtalo de nuevo.";
    case "auth/account-exists-with-different-credential":
      return "⚠️ Esa cuenta ya existe con otro método de acceso (auth/account-exists-with-different-credential). Prueba con otra cuenta de Google o entra como invitado.";
    case "auth/user-disabled":
      return "⚠️ Esa cuenta de Google está deshabilitada (auth/user-disabled). Prueba con otra o entra como invitado.";
    case "auth/too-many-requests":
      return "⚠️ Demasiados intentos seguidos (auth/too-many-requests). Espera un momento y vuelve a intentarlo.";
    case "auth/invalid-credential":
    case "auth/invalid-id-token":
      return `⚠️ Google no validó la credencial (${err.code}). Inténtalo de nuevo o entra como invitado.`;
    default: {
      const code = err && err.code ? String(err.code) : "sin-código";
      return `⚠️ No se pudo iniciar sesión con Google (${code}). Inténtalo de nuevo o entra como invitado.`;
    }
  }
}
function setGoogleLoginBusy(busy) {
  googleLoginBusy = busy;
  const btn = $("googleBtn");
  if (btn) btn.disabled = busy;
  const label = $("googleBtnLabel");
  if (label) label.textContent = busy ? "Abriendo Google…" : "Iniciar sesión con Google";
  const rec = $("googleReconnectBtn");
  if (rec) rec.disabled = busy;
}
function reportGoogleLoginError(err) {
  console.warn("[Racha] login con Google (GIS)", err);
  const text = googleAuthErrorMessage(err);
  $("authMsg").textContent = text;
  if (access === "google") { // era una reconexión: authMsg está oculto
    googleNeedsReconnect = true; renderAuth();
    toast(text);
  }
}
// Adopta el usuario Firebase como cuenta activa: perfil local, progreso
// separado por correo, carga de la nube y subida de la marca al top.
function adoptGoogleUser(user) {
  if (!user || !user.email) {
    $("authMsg").textContent = "⚠️ Google no devolvió un correo para esta cuenta. Prueba con otra o entra como invitado.";
    return false;
  }
  const nextProfile = profileFromFirebaseUser(user);
  googleNeedsReconnect = false;
  hideGisFallback();
  if (access === "google" && profile &&
      String(profile.email).toLowerCase() === nextProfile.email) {
    profile = nextProfile; store.set("profile", profile); renderStart(); hud(); renderAuth();
  } else {
    // Otra cuenta: se guarda la saliente y se carga SOLO la de esta.
    setAccess("google", nextProfile);
  }
  rememberCloudUid(user.uid);
  clearSyncError(); // ya hay sesión en el proyecto nuevo: aviso obsoleto fuera
  if (!$("panel-top").classList.contains("hidden")) renderLeaderboard();
  $("authMsg").textContent = "";
  toast("👋 ¡Hola, " + (nextProfile.name.split(" ")[0] || "jugador") + "!");
  registerCloudAccount({ notify:true }); // users/{uid} de inmediato
  return true;
}
async function handleGisCredential(response) {
  const credential = response && response.credential;
  if (!credential) {
    setGoogleLoginBusy(false);
    reportGoogleLoginError(Object.assign(new Error("GIS sin credencial"),
      { code: "gis/sin-credencial" }));
    showGisFallback();
    return;
  }
  setGoogleLoginBusy(true);
  try {
    const fb = await firebaseReady();
    if (!fb) throw Object.assign(new Error("sin Firebase"), { code: "auth/internal-error" });
    const cred = fb.authMod.GoogleAuthProvider.credential(credential);
    const { user } = await fb.authMod.signInWithCredential(fb.auth, cred);
    adoptGoogleUser(user);
  } catch (err) {
    reportGoogleLoginError(err);
    showGisFallback();
  } finally {
    setGoogleLoginBusy(false);
  }
}
function loadGis() {
  if (window.google?.accounts?.id) return Promise.resolve(window.google.accounts.id);
  gisPromise = gisPromise || new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => window.google?.accounts?.id
      ? resolve(window.google.accounts.id)
      : reject(Object.assign(new Error("GIS no inicializó"), { code: "gis/no-cargo" }));
    script.onerror = () => {
      gisPromise = null; // permite reintentar
      reject(Object.assign(new Error("GIS no cargó"), { code: "gis/no-cargo" }));
    };
    document.head.appendChild(script);
  });
  return gisPromise;
}
async function gisReady() {
  const clientId = window.RACHA_GOOGLE_CLIENT_ID;
  if (!clientId) throw Object.assign(new Error("sin Client ID"), { code: "gis/sin-client-id" });
  const id = await loadGis();
  if (!gisInitialized) {
    id.initialize({
      client_id: clientId,
      callback: handleGisCredential,
      auto_select: false,
      cancel_on_tap_outside: true,
      context: "signin",
      ux_mode: "popup",
      itp_support: true
    });
    gisInitialized = true;
  }
  return id;
}
function hideGisFallback() {
  gisFallbackShown = false;
  for (const wrapId of ["gisBtnWrap", "gisReconnectWrap"]) {
    const wrap = $(wrapId);
    if (wrap) { wrap.classList.add("hidden"); wrap.innerHTML = ""; }
  }
}
async function showGisFallback() {
  // Botón oficial GIS en el contenedor visible según el estado de cuenta.
  try {
    const id = await gisReady();
    const wrap = access === "google" ? $("gisReconnectWrap") : $("gisBtnWrap");
    if (!wrap) return;
    wrap.innerHTML = "";
    wrap.classList.remove("hidden");
    const width = Math.max(240, Math.min(360, wrap.clientWidth || 320));
    id.renderButton(wrap, {
      type: "standard", theme: "outline", size: "large",
      text: access === "google" ? "continue_with" : "signin_with",
      shape: "pill", logo_alignment: "left", width, locale: "es"
    });
    gisFallbackShown = true;
    const hint = access === "google"
      ? "Toca el botón oficial de Google para reconectar."
      : "Toca el botón oficial de Google para entrar.";
    $("authMsg").textContent = hint;
    if (access === "google") toast(hint);
  } catch (err) {
    reportGoogleLoginError(err);
  } finally {
    setGoogleLoginBusy(false);
  }
}
async function startGoogleLogin() {
  if (googleLoginBusy) return;
  const msg = $("authMsg");
  if (!window.RACHA_FIREBASE_CONFIG || !window.RACHA_GOOGLE_CLIENT_ID) {
    msg.textContent = "⚠️ El inicio con Google no está disponible aquí. Puedes jugar como invitado sin problema.";
    return;
  }
  setGoogleLoginBusy(true);
  msg.textContent = "";
  try {
    // Precarga Firebase en paralelo para canjear la credencial sin espera.
    firebaseReady();
    const id = await gisReady();
    let settled = false;
    id.prompt((notification) => {
      if (settled) return;
      const notShown = notification.isNotDisplayed?.() ||
        notification.isSkippedMoment?.();
      const dismissed = notification.isDismissedMoment?.() &&
        notification.getDismissedReason?.() !== "credential_returned";
      if (notShown || dismissed) {
        settled = true;
        console.warn("[Racha] prompt GIS no mostrado",
          notification.getNotDisplayedReason?.() ||
          notification.getSkippedReason?.() ||
          notification.getDismissedReason?.() || "");
        showGisFallback();
      }
      // Si se mostró, el callback de credencial (o el dismissed) resuelve.
    });
    // Red de seguridad: si el prompt nunca avisa ni llega credencial,
    // a los 12 s se ofrece el botón oficial sin dejar la UI bloqueada.
    setTimeout(() => {
      if (!settled && googleLoginBusy && access !== "google") showGisFallback();
      else if (!settled && googleLoginBusy) setGoogleLoginBusy(false);
    }, 12000);
  } catch (err) {
    setGoogleLoginBusy(false);
    reportGoogleLoginError(err);
    showGisFallback();
  }
}
$("googleBtn").addEventListener("click", startGoogleLogin);
$("googleReconnectBtn").addEventListener("click", startGoogleLogin);

/* ---------- Tabla global (Firebase Firestore, opcional) ----------
   Sin window.RACHA_FIREBASE_CONFIG en config.js no se inventa nada:
   se muestra tu marca local y el aviso de que falta conectar Firebase. */
let fbPromise = null;
let fbInstance = null; // ya cargado: el canje GIS no espera awaits
function firebaseReady() {
  const cfg = window.RACHA_FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey || !cfg.projectId) return null;
  fbPromise = fbPromise || (async () => {
    // RACHA_FIREBASE_MODULES solo lo inyectan las pruebas con Firebase simulado.
    const [{ initializeApp }, authMod, fsMod] = window.RACHA_FIREBASE_MODULES
      ? await window.RACHA_FIREBASE_MODULES
      : await Promise.all([
        import("https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js"),
        import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js"),
        import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js")
      ]);
    const app = initializeApp(cfg);
    const auth = authMod.getAuth(app);
    // Firebase restaura la sesión guardada de forma asíncrona: al recargar,
    // auth.currentUser es null durante un instante. Sin esperar el primer
    // onAuthStateChanged se creía que no había sesión y nunca se sincronizaba
    // (la colección leaderboard quedó vacía). authReady resuelve con ese
    // primer evento; después currentUser ya es confiable.
    let authRestored = false;
    const authReady = new Promise((resolve) => {
      let done = false;
      const finish = (user) => {
        if (done) return; done = true; authRestored = true; resolve(user || null);
      };
      if (typeof authMod.onAuthStateChanged === "function") {
        const unsub = authMod.onAuthStateChanged(auth, (user) => {
          try { unsub && unsub(); } catch {}
          finish(user);
        }, (err) => { console.warn("[Racha] onAuthStateChanged", err); finish(auth.currentUser); });
        setTimeout(() => finish(auth.currentUser), 6000); // no bloquear para siempre
      } else finish(auth.currentUser);
    });
    fbInstance = { auth, db: fsMod.getFirestore(app), authMod, fsMod, authReady,
      get authRestored() { return authRestored; } };
    return fbInstance;
  })();
  return fbPromise;
}
let firebaseQueue = Promise.resolve();
function firebaseUser() {
  if (access === "choose" || !window.RACHA_FIREBASE_CONFIG) return Promise.resolve(null);
  // Serializado: un cambio de cuenta nunca se cruza con el login anterior.
  const run = () => resolveFirebaseUser();
  const promise = firebaseQueue.then(run, run);
  firebaseQueue = promise.catch(() => {});
  return promise;
}
async function resolveFirebaseUser() {
  const fb = await firebaseReady(); if (!fb) return null;
  const epoch = accountEpoch, expectedAccess = access;
  const expectedEmail = access === "google" && profile ? String(profile.email).toLowerCase() : "";
  const stillCurrent = () => epoch === accountEpoch && access === expectedAccess &&
    (expectedAccess !== "google" || String(profile?.email || "").toLowerCase() === expectedEmail);
  // Espera a que Firebase restaure la sesión guardada antes de decidir:
  // si es de la cuenta Google activa, sirve para sincronizar aunque no haya
  // credencial fresca (recién recargada la página).
  let current = fb.authRestored ? fb.auth.currentUser : await fb.authReady;
  if (!stillCurrent()) return null;
  current = fb.auth.currentUser ?? current;
  if (expectedAccess === "google") {
    // La sesión Firebase debe ser DE ESTA cuenta Google. Antes bastaba con que
    // no fuera anónima: al entrar con otro usuario se seguía usando el uid del
    // anterior y su progreso aparecía arriba / se sobrescribía.
    if (current && !current.isAnonymous &&
        String(current.email || "").toLowerCase() === expectedEmail) {
      rememberCloudUid(current.uid);
      if (googleNeedsReconnect) { googleNeedsReconnect = false; renderAuth(); }
      return { fb, user: current };
    }
    if (current) { try { await fb.authMod.signOut(fb.auth); } catch {} }
    // Sin sesión Firebase de esta cuenta no se puede escribir en la nube:
    // hace falta (re)iniciar sesión con Google (GIS + signInWithCredential).
    return { fb, user: null };
  }
  // Invitado: cada nombre tiene su propio usuario anónimo en la nube.
  const desiredUid = storedCloudUid();
  if (current?.isAnonymous && (!desiredUid || current.uid === desiredUid)) {
    rememberCloudUid(current.uid);
    return { fb, user: current };
  }
  if (current) { try { await fb.authMod.signOut(fb.auth); } catch {} }
  if (!stillCurrent()) return null;
  const { user } = await fb.authMod.signInAnonymously(fb.auth);
  if (!stillCurrent()) return null;
  rememberCloudUid(user.uid);
  return { fb, user };
}
/* ---------- Presencia en vivo ----------
   Heartbeat presence/{uid} cada 20 s con {name, photo, playing,
   lastSeen}: playing=true durante la partida y false en el menú.
   Al ocultar/cerrar/cambiar de cuenta se marca offline (playing=false
   y lastSeen vencido) de forma best-effort; si el cierre no deja
   escribir, el lastSeen caduca solo a los 60 s. Si las reglas de
   presence aún no están publicadas, todo degrada en silencio y se
   reintenta en el siguiente heartbeat. */
const PRESENCE_HEARTBEAT_MS = 20000;
const PRESENCE_ACTIVE_MS = 60000;
let presenceTimer = 0, presenceUid = null, presenceEpoch = -1;
let presenceWriting = false, presenceWriteQueued = false;
let presenceWriteWarned = false, presenceReadWarned = false;
let presenceCache = new Map(); // uid -> {name, photo, playing, lastSeen}
let presenceUnsub = null, presenceLiveStarting = false, presenceUiTimer = 0;
const presencePayload = (offline = false) => {
  const rawPhoto = profilePhotoUrl() || "";
  return {
    name: displayName().slice(0, 24) || "Jugador",
    photo: rawPhoto.length <= 200000 ? safeImgSrc(rawPhoto) : "",
    playing: !offline && !!S.playing && !document.hidden,
    lastSeen: offline ? Date.now() - PRESENCE_ACTIVE_MS - 1000 : Date.now()
  };
};
async function writePresenceDoc(uid, payload) {
  const fb = fbInstance || await firebaseReady();
  if (!fb || !uid) return false;
  await fb.fsMod.setDoc(fb.fsMod.doc(fb.db, "presence", uid), payload, { merge: true });
  return true;
}
async function writePresenceNow() {
  if (!window.RACHA_FIREBASE_CONFIG || access === "choose" || document.hidden) return false;
  if (presenceWriting) { presenceWriteQueued = true; return false; }
  presenceWriting = true;
  const epoch = accountEpoch;
  try {
    const session = await firebaseUser();
    if (!session?.user || epoch !== accountEpoch || access === "choose" || document.hidden)
      return false;
    presenceUid = session.user.uid;
    presenceEpoch = epoch;
    await writePresenceDoc(presenceUid, presencePayload(false));
    presenceWriteWarned = false;
    return true;
  } catch (err) {
    if (!presenceWriteWarned) {
      presenceWriteWarned = true;
      console.warn("[Racha] presence heartbeat (¿reglas de presence publicadas?)", err);
    }
    return false;
  } finally {
    presenceWriting = false;
    if (presenceWriteQueued) {
      presenceWriteQueued = false;
      if (epoch === accountEpoch && access !== "choose" && !document.hidden)
        writePresenceNow();
    }
  }
}
function startPresenceHeartbeat() {
  if (!window.RACHA_FIREBASE_CONFIG || access === "choose" || document.hidden) return;
  clearInterval(presenceTimer);
  writePresenceNow();
  presenceTimer = setInterval(writePresenceNow, PRESENCE_HEARTBEAT_MS);
}
function updatePresenceNow() {
  if (!window.RACHA_FIREBASE_CONFIG || access === "choose" || document.hidden) return;
  if (!presenceTimer) startPresenceHeartbeat();
  else writePresenceNow();
}
function stopPresenceHeartbeat({ offline = false } = {}) {
  clearInterval(presenceTimer);
  presenceTimer = 0;
  presenceWriteQueued = false;
  const uid = presenceUid || storedCloudUid();
  presenceUid = null;
  presenceEpoch = -1;
  if (offline && uid && access !== "choose" && fbInstance) {
    // Best-effort con la sesión actual: al cerrar sesión esto va ANTES
    // del signOut; al ocultar/cerrar, lastSeen vencido lo marca offline
    // aunque la escritura no alcance a salir.
    writePresenceDoc(uid, presencePayload(true)).catch((err) => {
      if (!presenceWriteWarned) console.warn("[Racha] presence offline", err);
    });
  }
}
const presenceOf = (uid) => {
  const p = uid ? presenceCache.get(uid) : null;
  if (!p) return null;
  const lastSeen = topTs(p.lastSeen);
  return lastSeen && Date.now() - lastSeen < PRESENCE_ACTIVE_MS
    ? { ...p, lastSeen, playing: !!p.playing } : null;
};
// En el Top la actividad es solo un punto verde chico junto al nombre
// (pulsante si está jugando); el texto vive en el title y en Admin.
// Una fila fusionada puede traer varios uids (duplicado dedupeado): basta
// que cualquiera esté activo para encender el punto.
const presenceOfAny = (uids) => {
  let found = null;
  for (const uid of uids || []) {
    const p = presenceOf(uid);
    if (p?.playing) return p;
    if (p && !found) found = p;
  }
  return found;
};
const presenceBadgeInner = (p) => p
  ? `<span class="presence-dot" aria-hidden="true"></span>` : "";
function presenceBadgeHtml(rowOrUid) {
  const uids = [...new Set((typeof rowOrUid === "object" && rowOrUid
    ? [rowOrUid.uid, ...(rowOrUid.mergedUids || [])] : [rowOrUid]).filter(Boolean))];
  if (!uids.length) return "";
  const p = presenceOfAny(uids);
  return `<span class="presence-badge${p ? " on" : ""}${p?.playing ? " playing" : ""}" ` +
    `data-presence-uids="${esc(uids.join(" "))}" role="img" ` +
    `aria-label="${p ? (p.playing ? "Jugando ahora" : "Activo ahora") : ""}" ` +
    `title="${p ? (p.playing ? "Está jugando ahora" : "Activo ahora") : ""}">` +
    `${presenceBadgeInner(p)}</span>`;
}
function refreshPresenceBadges() {
  document.querySelectorAll("[data-presence-uids]").forEach((el) => {
    const p = presenceOfAny((el.dataset.presenceUids || "").split(" ").filter(Boolean));
    el.className = "presence-badge" + (p ? " on" : "") + (p?.playing ? " playing" : "");
    el.title = p ? (p.playing ? "Está jugando ahora" : "Activo ahora") : "";
    el.setAttribute("aria-label", p ? (p.playing ? "Jugando ahora" : "Activo ahora") : "");
    el.innerHTML = presenceBadgeInner(p);
  });
}
const presenceAgo = (ts) => {
  const sec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (sec < 5) return "ahora";
  if (sec < 60) return `hace ${sec} s`;
  return relativeTime(ts);
};
function renderAdminActive() {
  const box = $("adminActive");
  if (!box) return;
  if (!isAdmin()) { box.innerHTML = ""; return; }
  const active = [...presenceCache.entries()]
    .map(([uid, p]) => ({ uid, ...presenceOf(uid) }))
    .filter((p) => p.lastSeen)
    .sort((a, b) => Number(b.playing) - Number(a.playing) || b.lastSeen - a.lastSeen);
  const playing = active.filter((p) => p.playing).length;
  box.innerHTML =
    `<div class="admin-active-head"><strong>🟢 Activos ahora</strong>` +
    `<span>${active.length} activo${active.length === 1 ? "" : "s"} · ${playing} jugando</span></div>` +
    (active.length
      ? `<div class="admin-active-list">` + active.map((p) =>
          `<div class="admin-active-row">` +
          avatarHtml(safeImgSrc(p.photo)) +
          `<span class="admin-active-meta"><strong>${esc(p.name || "Jugador")}</strong>` +
          `<small>${p.playing ? "🎮 Jugando" : "🏠 En menú"} · ${presenceAgo(p.lastSeen)}</small></span>` +
          `<span class="admin-active-status"><span class="presence-dot" aria-hidden="true"></span>${p.playing ? "jugando" : "activo"}</span>` +
          `</div>`).join("") + `</div>`
      : `<p class="admin-active-empty">Nadie activo en este momento.</p>`);
}
function refreshPresenceUi() {
  refreshPresenceBadges();
  if (isAdmin() && !$("panel-admin").classList.contains("hidden")) renderAdminActive();
}
async function startPresenceLive() {
  if (!window.RACHA_FIREBASE_CONFIG || presenceUnsub || presenceLiveStarting) return;
  presenceLiveStarting = true;
  try {
    const fb = await firebaseReady();
    if (!fb || typeof fb.fsMod.onSnapshot !== "function") return;
    presenceUnsub = fb.fsMod.onSnapshot(
      fb.fsMod.collection(fb.db, "presence"),
      (snap) => {
        presenceReadWarned = false;
        presenceCache = new Map(snap.docs.map((d) => {
          let data;
          try { data = d.data({ serverTimestamps: "estimate" }); }
          catch { data = d.data(); }
          return [d.id, data || {}];
        }));
        refreshPresenceUi();
      },
      (err) => {
        presenceUnsub = null;
        if (!presenceReadWarned) {
          presenceReadWarned = true;
          console.warn("[Racha] presence onSnapshot (¿reglas de presence publicadas?)", err);
        }
      });
    // Caducidad visual: sin heartbeat nuevo, el punto/activo desaparece
    // a los 60 s aunque no llegue otro snapshot.
    clearInterval(presenceUiTimer);
    presenceUiTimer = setInterval(() => {
      if (!$("panel-top").classList.contains("hidden") ||
          !$("panel-admin").classList.contains("hidden")) refreshPresenceUi();
    }, 15000);
  } catch (err) {
    if (!presenceReadWarned) {
      presenceReadWarned = true;
      console.warn("[Racha] startPresenceLive", err);
    }
  } finally {
    presenceLiveStarting = false;
  }
}

let leaderboardCache = null, leaderboardToken = 0;
// Dos tablas en el Top: 🌎 General (leaderboard) y 💀 Hardcore
// (hardcore). leaderboardCache siempre apunta a la visible; cada una
// guarda su última copia buena para cambiar de pestaña sin parpadeo.
let topBoard = "general"; // "general" | "hardcore"
const boardCaches = { general: null, hardcore: null };
let hardcoreLiveRows = null, hardcoreLiveUnsub = null;
let hardcoreLiveFailed = false, hardcoreLiveStarting = false;
// Últimas filas conocidas de cada fuente del Top: leaderboard (pública) y
// users con progress.best>0 (solo legible por el admin; para los demás
// jugadores las reglas lo niegan y el Top degrada a leaderboard).
let topLiveLbRows = null, topLiveUsRows = null;
let topLiveFailed = false, topFallbackTimer = null;
let selectedPlayerKey = null;
let openPlayerPaletteFor = null; // fila/tarjeta con la paleta de reacciones abierta
const PLAYER_REACTIONS = ["❤️","🔥","👏","😂","😮","😢","😡","👍","👎","🎉","💯","🤯","🫡","👀"];
const playerKeyOf = (r) => r?.uid ? "uid:" + r.uid : "local:" + (r?.name || "");
const isOwnRow = (r) => !!r && (r.isMe === true ||
  (r.uid && r.uid === storedCloudUid()) ||
  (access === "guest" && r.uid && knownGuestUids().includes(r.uid)));
function closePlayerCard({ save = true } = {}) {
  const card = $("playerCard");
  if (!card || card.classList.contains("hidden")) { selectedPlayerKey = null; return; }
  const wasOwn = card.dataset.own === "1";
  const sheet = document.querySelector(".sheet");
  const scrollTop = sheet ? sheet.scrollTop : 0; // cerrar no debe mover la lista
  card.classList.add("hidden"); card.innerHTML = ""; delete card.dataset.own;
  selectedPlayerKey = null;
  stopComments(); commentDraft = "";
  document.querySelectorAll(".top-row").forEach(row => {
    row.classList.remove("selected");
    row.setAttribute("aria-expanded", "false");
  });
  if (sheet) sheet.scrollTop = scrollTop;
  if (save && wasOwn && access !== "choose") {
    saveProgress(false); syncLeaderboard({ render:false }); // queda guardado al volver
  }
}
const syncNoticeHtml = () => {
  if (syncNotice)
    return `<p class="empty sync-note" role="status">⚠️ ${esc(syncNotice)}</p>`;
  // La cola pendiente solo se anuncia si de verdad sigue pendiente tras
  // varios reintentos: un fallo pasajero no alarma a nadie.
  const pending = topBoard === "hardcore"
    ? pendingHardcoreForCurrent() : pendingLeaderboardForCurrent();
  return pending && (Number(pending.attempts) || 0) >= 3
    ? `<p class="empty sync-note" role="status">⏳ Tu marca${topBoard === "hardcore" ? " Hardcore" : ""} quedó guardada en este dispositivo y se está subiendo al Top; si falla, se reintentará automáticamente.</p>`
    : "";
};
function scheduleSyncRetry(epoch) {
  // Reintentos con espera creciente y tope de 60 s, sin rendirse mientras
  // la página siga abierta. La cola en localStorage cubre recargas/cierres;
  // el evento online y abrir el Top también disparan otro intento.
  const delays = [3000, 8000, 15000, 30000, 60000];
  const delayMs = delays[Math.min(syncRetryCount++, delays.length - 1)];
  clearTimeout(syncRetryTimer);
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  syncRetryTimer = setTimeout(() => {
    if (epoch === accountEpoch && access !== "choose") syncLeaderboard();
  }, delayMs);
}
function setSyncError(message, epoch, retry = true, force = false) {
  if (epoch !== accountEpoch) return;
  // El reintento siempre se programa; el aviso visible solo aparece si la
  // marca sigue pendiente tras varios intentos (o si hace falta una acción
  // del usuario, p. ej. reconectar Google: force).
  const attempts = Math.max(Number(pendingLeaderboardForCurrent()?.attempts) || 0,
    Number(pendingHardcoreForCurrent()?.attempts) || 0);
  if (force || attempts >= 3) syncNotice = message;
  if (retry) scheduleSyncRetry(epoch);
  // Aviso discreto y visible en el Top, no fallo silencioso.
  if (!$("panel-top").classList.contains("hidden")) renderLeaderboard();
}
function clearSyncError() {
  const had = !!syncNotice;
  syncNotice = ""; syncRetryCount = 0; clearTimeout(syncRetryTimer);
  if (had && !$("panel-top").classList.contains("hidden")) renderLeaderboard();
}
// Timestamp de Firestore / número / Date -> ms (0 si no hay).
function topTs(v) {
  if (!v) return 0;
  if (typeof v === "number") return v;
  if (v instanceof Date) return v.getTime();
  if (typeof v.toDate === "function") { try { return v.toDate().getTime(); } catch { return 0; } }
  if (v.seconds) return v.seconds * 1000;
  const parsed = Date.parse(v);
  return Number.isFinite(parsed) ? parsed : 0;
}
// Fusiona dos filas del mismo jugador: manda la marca mayor, y
// nombre/foto/banner salen de la copia MÁS RECIENTE (updatedAt), para que
// una fila local vieja no tape lo que la nube ya actualizó en otro
// dispositivo. El uid preferido es el de leaderboard (ahí viven las
// reacciones); si no hay fila leaderboard, el de users.
function mergeRow(a, b) {
  const hi = (Number(b.best) || 0) > (Number(a.best) || 0) ? b : a;
  const lo = hi === a ? b : a;
  const fresh = topTs(b.updatedAt) > topTs(a.updatedAt) ? b : a;
  const stale = fresh === a ? b : a;
  return { ...lo, ...hi,
    uid: (hi.hasLeaderboard && hi.uid) || (lo.hasLeaderboard && lo.uid) ||
      hi.uid || lo.uid || null,
    hasLeaderboard: !!(a.hasLeaderboard || b.hasLeaderboard),
    name: fresh.name || stale.name || "",
    displayName: fresh.displayName || stale.displayName || "",
    guestName: fresh.guestName || stale.guestName || "",
    accountType: fresh.accountType || stale.accountType || "",
    emailHash: a.emailHash || b.emailHash || "",
    photo: fresh.photo || stale.photo || "",
    photoMeta: fresh.photoMeta || stale.photoMeta || null,
    banner: fresh.banner || stale.banner || "",
    bannerMeta: fresh.bannerMeta || stale.bannerMeta || null,
    best: Math.max(Number(a.best) || 0, Number(b.best) || 0),
    streak: Math.max(Number(a.streak) || 0, Number(b.streak) || 0),
    level: Math.max(Number(a.level) || 0, Number(b.level) || 0),
    games: Math.max(Number(a.games) || 0, Number(b.games) || 0),
    coins: Math.max(Number(a.coins) || 0, Number(b.coins) || 0),
    lastPlayed: Math.max(topTs(a.lastPlayed), topTs(b.lastPlayed)) || null,
    updatedAt: Math.max(topTs(a.updatedAt), topTs(b.updatedAt)) || null,
    reactions: { ...((lo.reactions && typeof lo.reactions === "object") ? lo.reactions : {}),
      ...((hi.reactions && typeof hi.reactions === "object") ? hi.reactions : {}) },
    mergedUids: [...new Set([a.uid, b.uid,
      ...(a.mergedUids || []), ...(b.mergedUids || [])].filter(Boolean))],
    isMe: !!(a.isMe || b.isMe) };
}

/* ---------- Filas del Top: compactas, una sola línea ----------
   Como la tabla anterior: medalla/número, avatar, nombre, reacciones
   puestas chicas, puntos y 😊 chico, con el banner de fondo bien
   recortado. Sin botón «Ver perfil»: el perfil se abre con clic
   derecho en PC y toque/clic normal. La info completa y sus
   comentarios viven en la tarjeta de perfil. Reacciones en
   leaderboard/{uid}.reactions, mapa uid -> {emoji, name, photo},
   una por usuario. */
const shortReactionName = (name) => {
  const first = String(name || "Jugador").trim().split(/\s+/)[0] || "Jugador";
  return first.length > 12 ? first.slice(0, 11) + "…" : first;
};
const reactionAvatarHtml = (person) => person.photo ? avatarHtml(person.photo)
  : `<span class="avatar-fallback">${esc((person.name || "?").trim().charAt(0).toUpperCase() || "?")}</span>`;
// Reacciones minimalistas en general: siempre chips mini agrupados por
// emoji (emoji + foto(s) apiladas + contador si son varias), en una
// línea y sin nombres a la vista; los nombres se ven solo al tocar el
// chip (se expande chico). Así la fila no se choca aunque haya muchas.
function reactionGroupsHtml(reactions, allowed, comment = null) {
  const map = (reactions && typeof reactions === "object") ? reactions : {};
  const myUid = storedCloudUid();
  const groups = new Map();
  Object.entries(map).forEach(([uid, value]) => {
    const reaction = reactionOf(value);
    if (!allowed.includes(reaction.emoji)) return;
    if (!groups.has(reaction.emoji)) groups.set(reaction.emoji, []);
    groups.get(reaction.emoji).push(reactionPerson(uid, reaction, comment, myUid));
  });
  if (!groups.size) return "";
  const mine = myUid ? reactionOf(map[myUid]).emoji : "";
  return allowed.filter((e) => groups.has(e)).map((e) => {
    const people = groups.get(e);
    const names = people.map((x) => x.name).join(", ");
    const stack = people.slice(0, 3).map((person) =>
      `<span class="reaction-person" title="${esc(person.name)}">${reactionAvatarHtml(person)}</span>`).join("");
    const count = people.length > 1 ? `<span class="reaction-count">${people.length}</span>` : "";
    return `<button type="button" class="reaction-placed reaction-grouped${mine === e ? " mine" : ""}" ` +
      `data-reaction-expand aria-expanded="false" title="${esc(names)}" ` +
      `aria-label="${e} de ${esc(names)}. Toca para ver quiénes">` +
      `<span class="reaction-emoji">${e}</span><span class="reaction-stack">${stack}</span>${count}` +
      `<span class="reaction-names">${esc(people.map((x) => shortReactionName(x.name)).join(", "))}</span></button>`;
  }).join("");
}
function placedReactionsHtml(reactions) {
  return reactionGroupsHtml(reactions, PLAYER_REACTIONS);
}
// Tocar un grupo de reacciones muestra/oculta los nombres sin abrir
// el perfil ni repintar (delegado global, sirve en top y comentarios).
document.addEventListener("click", (e) => {
  const chip = e.target.closest("[data-reaction-expand]");
  if (!chip) return;
  e.stopPropagation();
  const open = chip.classList.toggle("expanded");
  chip.setAttribute("aria-expanded", String(open));
});
function playerPaletteHtml(r) {
  const key = playerKeyOf(r);
  const myUid = storedCloudUid();
  const mine = myUid ? reactionOf(r.reactions?.[myUid]).emoji : "";
  return `<div class="reaction-palette player-palette" role="group" aria-label="Elige tu reacción para ${esc(r.name || "este jugador")}">` +
    PLAYER_REACTIONS.map((e) =>
      `<button type="button" class="reaction-btn${mine === e ? " mine" : ""}" data-player-react="${esc(key)}" data-emoji="${e}" aria-pressed="${mine === e}" title="${mine === e ? "Quitar tu reacción" : "Reaccionar con " + e}">${e}</button>`).join("") +
    `</div>`;
}
function topRowHtml(r, i, rankLabel = null) {
  const key = playerKeyOf(r);
  const banner = safeImgSrc(r.banner);
  const paletteOpen = openPlayerPaletteFor === key;
  const placed = topBoard === "hardcore" ? "" : placedReactionsHtml(r.reactions);
  const name = esc(r.name || "Jugador") + (isOwnRow(r) ? " (tú)" : "");
  return `<li class="top-row${isOwnRow(r) ? " me" : ""}${key === selectedPlayerKey ? " selected" : ""}${banner ? " has-banner" : ""}" data-i="${i}" data-key="${esc(key)}" role="button" tabindex="0" aria-expanded="${key === selectedPlayerKey}" title="Ver perfil de ${name}">` +
    (banner ? `<span class="top-banner-bg" aria-hidden="true"><img src="${esc(banner)}" alt="" referrerpolicy="no-referrer"${photoMetaStyle(r.bannerMeta)}></span>` : "") +
    `<div class="top-row-main"><em>${rankLabel || ["🥇","🥈","🥉"][i] || (i + 1) + "."}</em>` +
    avatarHtml(safeImgSrc(r.photo), r.photoMeta) +
    `<span class="top-name"><span class="top-name-text">${name}</span>${presenceBadgeHtml(r)}</span>` +
    (placed ? `<span class="top-reactions">${placed}</span>` : "") +
    `<b>${Number(r.best) || 0} pts</b>` +
    (topBoard === "hardcore" ? "" :
      `<button type="button" class="top-react-btn" data-player-palette="${esc(key)}" aria-expanded="${paletteOpen}" aria-label="Reaccionar a ${name}" title="Reaccionar">${paletteOpen ? "✕" : "😊"}</button>`) +
    `</div>` +
    (paletteOpen && topBoard !== "hardcore" ? playerPaletteHtml(r) : "") +
    `</li>`;
}
// Pinta la tabla desde la caché (sin volver a pedirla): lo usa la carga
// normal y el pintado optimista al reaccionar a un jugador.
function paintLeaderboardRows() {
  const box = $("leaderboard");
  if (!box || !leaderboardCache) return;
  box.innerHTML = `${syncNoticeHtml()}` + (leaderboardCache.length
    ? `<ol class="top-list">` + leaderboardCache.map((r, i) => {
        const rank = r._rank || i + 1; // tu fila conserva su lugar real
        return topRowHtml(r, i, ["🥇","🥈","🥉"][rank - 1] || rank + ".");
      }).join("") + `</ol>`
    : `<p class="empty">${topBoard === "hardcore"
        ? "💀 Aún no hay marcas Hardcore. ¡Sé el primero en sobrevivir!"
        : "Aún no hay marcas en la tabla. ¡Sé el primero!"}</p>`);
  bindTopRows(box);
  if (selectedPlayerKey) {
    const current = leaderboardCache.find(r => playerKeyOf(r) === selectedPlayerKey);
    if (current) showPlayer(current, { toggle:false, keepScroll:true });
    else closePlayerCard({ save:false });
  }
}
async function togglePlayerReaction(key, emoji) {
  if (topBoard === "hardcore" || !PLAYER_REACTIONS.includes(emoji)) return;
  const row = (leaderboardCache || []).find(r => playerKeyOf(r) === key);
  if (!row) return;
  if (!row.uid || row.hasLeaderboard === false) {
    toast("⚠️ Ese jugador aún no tiene fila en la nube para reaccionar."); return;
  }
  if (!canComment()) {
    toast("⚠️ Entra con Google o como invitado con nombre para reaccionar.");
    showPanel("profile");
    return;
  }
  let prevReactions = null;
  try {
    const session = await firebaseUser();
    if (!session?.user) {
      toast(access === "google"
        ? "⚠️ En Perfil toca «Reconectar Google» para reaccionar."
        : "⚠️ No se pudo conectar. Revisa tu internet e inténtalo de nuevo.");
      return;
    }
    const { fb, user } = session;
    const current = reactionOf(row.reactions?.[user.uid]).emoji;
    prevReactions = { ...(row.reactions || {}) };
    const rawPhoto = profilePhotoUrl() || user.photoURL || "";
    const myReaction = { emoji, name: displayName().slice(0, 24),
      photo: rawPhoto.length <= 200000 ? safeImgSrc(rawPhoto) : "" };
    // Optimista: se marca al instante; si Firestore rechaza, se revierte.
    row.reactions = { ...(row.reactions || {}) };
    if (current === emoji) delete row.reactions[user.uid];
    else row.reactions[user.uid] = myReaction;
    openPlayerPaletteFor = null;
    paintLeaderboardRows();
    await fb.fsMod.updateDoc(fb.fsMod.doc(fb.db, "leaderboard", row.uid), {
      ["reactions." + user.uid]: current === emoji ? fb.fsMod.deleteField() : myReaction
    });
  } catch (err) {
    console.warn("[Racha] togglePlayerReaction", err);
    if (prevReactions) row.reactions = prevReactions;
    toast("⚠️ No se pudo guardar tu reacción.");
    paintLeaderboardRows();
  }
}
// Valor REST de Firestore -> valor JS (string/int/double/bool/timestamp/mapa).
function restValue(v) {
  if (!v || typeof v !== "object") return null;
  if ("stringValue" in v) return v.stringValue;
  if ("integerValue" in v) return Number(v.integerValue) || 0;
  if ("doubleValue" in v) return Number(v.doubleValue) || 0;
  if ("booleanValue" in v) return !!v.booleanValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue) || null;
  if ("mapValue" in v) {
    const out = {};
    for (const [k, val] of Object.entries(v.mapValue?.fields || {})) out[k] = restValue(val);
    return out;
  }
  if ("arrayValue" in v) return (v.arrayValue?.values || []).map(restValue);
  return null;
}
function leaderboardTopQuery(fb) {
  const col = fb.fsMod.collection(fb.db, "leaderboard");
  // La fuente del Top para TODOS es leaderboard público. Se piden las 100
  // marcas mayores ya ordenadas por Firestore (un limit sin orderBy podría
  // dejar fuera a un jugador alto si la colección crece); el cliente vuelve
  // a ordenar/deduplicar y siempre inserta tu fila en su posición real.
  return typeof fb.fsMod.orderBy === "function"
    ? fb.fsMod.query(col, fb.fsMod.orderBy("best", "desc"), fb.fsMod.limit(100))
    : fb.fsMod.query(col, fb.fsMod.limit(100));
}
async function fetchLeaderboardSdk(forceFresh = false) {
  const fb = await firebaseReady();
  if (!fb) throw new Error("Firebase no disponible");
  const q = leaderboardTopQuery(fb);
  // forceFresh («↻ Actualizar» / respaldo): lectura directo del servidor,
  // sin la caché local de Firestore.
  const snap = (forceFresh && typeof fb.fsMod.getDocsFromServer === "function")
    ? await fb.fsMod.getDocsFromServer(q)
    : await fb.fsMod.getDocs(q);
  return snap.docs.map((d) => ({ ...d.data(), uid:d.id, hasLeaderboard:true }));
}
// users/{uid} -> fila del Top, solo si ya sumó puntos (progress.best>0):
// hay jugadores registrados cuyo progreso subió a users pero que aún no
// tienen fila leaderboard (o la tienen con una marca menor); sin esto el
// admin los veía en su lista pero no en el Top.
function userDocToTopRow(uid, us) {
  const prog = (us && us.progress) || {};
  const best = Number(prog.best) || 0;
  if (!us || best <= 0) return null;
  return {
    uid, hasLeaderboard: false,
    name: us.displayName || us.name || us.guestName || "Jugador",
    displayName: us.displayName || "",
    guestName: us.guestName || "",
    accountType: us.accountType || (us.emailHash ? "google" : "guest"),
    emailHash: us.emailHash || "",
    photo: us.customPhoto || us.photo || "",
    photoMeta: us.photoMeta || null,
    banner: us.banner || "",
    bannerMeta: us.bannerMeta || null,
    best,
    streak: Number(prog.bestStreak) || 0,
    level: Math.max(1, Number(prog.bestLevel) || 1),
    games: Number(prog.games) || 0,
    coins: Number(prog.coins) || 0,
    lastPlayed: topTs(prog.lastPlayed) || null,
    updatedAt: topTs(us.updatedAt) || Number(prog.updatedAt) || null,
    reactions: {}
  };
}
// Solo el admin puede leer users completo (reglas Firestore); para
// cualquier otro jugador ni se intenta y el Top usa solo leaderboard.
async function fetchUsersTopRows(forceFresh = false) {
  const fb = await firebaseReady();
  if (!fb) throw new Error("Firebase no disponible");
  const q = fb.fsMod.query(fb.fsMod.collection(fb.db, "users"),
    fb.fsMod.limit(200));
  const snap = (forceFresh && typeof fb.fsMod.getDocsFromServer === "function")
    ? await fb.fsMod.getDocsFromServer(q)
    : await fb.fsMod.getDocs(q);
  return snap.docs.map((d) => userDocToTopRow(d.id, d.data())).filter(Boolean);
}
// Respaldo: leaderboard es lectura pública, se puede leer por REST sin sesión.
async function fetchLeaderboardRest() {
  const projectId = window.RACHA_FIREBASE_CONFIG?.projectId || "racha-infinita";
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/(default)/documents/leaderboard?pageSize=100&orderBy=best%20desc`;
  const res = await fetch(url, { cache: "no-store",
    headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`REST leaderboard ${res.status}`);
  const data = await res.json();
  return (data.documents || []).map((doc) => {
    const row = { uid: decodeURIComponent(String(doc.name || "").split("/").pop() || ""),
      hasLeaderboard: true };
    for (const [k, v] of Object.entries(doc.fields || {})) row[k] = restValue(v);
    return row;
  });
}
// Filas del Top = leaderboard + (solo admin) users con progress.best>0,
// fusionadas después por identidad en applyLeaderboardRows. SDK primero;
// si falla, REST público; si ambos fallan, un reintento completo. Que
// users falle (sin sesión admin restaurada) no tumba la tabla: se usa la
// última copia conocida de users, si la hay.
async function fetchTopRows(forceFresh = false) {
  const attempt = async () => {
    let lb;
    try { lb = await fetchLeaderboardSdk(forceFresh); }
    catch (err) {
      console.warn("[Racha] leaderboard SDK, probando REST", err);
      lb = await fetchLeaderboardRest();
    }
    topLiveLbRows = lb;
    let us = [];
    if (isAdmin()) {
      try { us = await fetchUsersTopRows(forceFresh); topLiveUsRows = us; }
      catch (err) {
        console.warn("[Racha] users para el Top (solo admin)", err);
        us = topLiveUsRows || [];
      }
    } else {
      topLiveUsRows = null; // sin admin no hay users ajenos que fusionar
    }
    return [...lb, ...us];
  };
  try { return await attempt(); }
  catch (err) {
    console.warn("[Racha] Top falló, reintentando una vez", err);
    await new Promise((r) => setTimeout(r, 1200));
    return attempt();
  }
}
// Tu fila siempre entra al Top (aunque aún tengas 0 puntos), en su
// posición real tras ordenar; nunca arriba por defecto.
const localTopRow = () => access !== "choose"
  ? { uid: storedCloudUid(), isMe:true, name: displayName(), photo: profilePhotoUrl(), photoMeta: customPhotoMeta,
      banner: customBanner, bannerMeta: customBannerMeta,
      guestName: access === "guest" ? guestName : "",
      accountType: access === "google" ? "google" : "guest",
      best:S.best, streak:S.bestStreak, level:S.bestLevel, games:S.games, coins:S.coins,
      lastPlayed:store.get(pkey("lastPlayed"), null),
      updatedAt:store.get(pkey("updatedAt"), 0) || null } : null;
const localHardcoreRow = () => access !== "choose"
  ? { uid: storedCloudUid(), isMe:true, hasLeaderboard:true, name: displayName(),
      photo: profilePhotoUrl(), photoMeta: customPhotoMeta,
      banner: customBanner, bannerMeta: customBannerMeta,
      guestName: access === "guest" ? guestName : "",
      accountType: access === "google" ? "google" : "guest",
      best:S.hardcoreBest, streak:S.hardcoreBestStreak, level:S.bestLevel,
      games:S.hardcoreGames, coins:S.coins,
      lastPlayed:store.get(pkey("lastPlayed"), null),
      updatedAt:store.get(pkey("updatedAt"), 0) || null } : null;
const normIdentity = (v) => String(v || "")
  .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
  .trim().toLowerCase().replace(/\s+/g, " ");
// Procesa filas de la nube (leaderboard + users con puntos, cuando el
// admin puede leerlos): sin duplicados, sin mezclar cuentas y orden
// estricto mayor→menor. Se colapsa la MISMA identidad: mismo uid, misma
// cuenta Google (emailHash), uids anónimos conocidos del mismo invitado,
// mismo guestName entre invitados (uids anónimos viejos), o mismo nombre
// normalizado CON la misma foto (la misma persona con dos filas/cuentas,
// p. ej. dmtavis 23805 y 14061: queda la marca mayor y reacciones
// unidas). Tocayos con foto distinta NO se fusionan: son personas
// distintas, y sin foto en alguna fila tampoco (no hay cómo saberlo).
function applyLeaderboardRows(fetched, { paint = true, board = "general" } = {}) {
  const localRow = board === "hardcore" ? localHardcoreRow() : localTopRow();
  let rows = (fetched || [])
    // En el Top aparecen todos los que ya sumaron puntos, tengan fila
    // leaderboard o solo progreso en users. Las filas en 0 (p. ej. marca
    // reiniciada por el admin) no ocupan lugar; la tuya entra aparte.
    .filter((r) => (Number(r.best) || 0) > 0)
    .map((r) => ({ ...r, name: String(r.name || "").trim() || r.guestName || "Jugador" }));
  const known = new Set(knownGuestUids());
  const sameGuest = (a, b) => {
    const ga = normIdentity(a.guestName), gb = normIdentity(b.guestName);
    return !!ga && ga === gb &&
      a.accountType !== "google" && b.accountType !== "google";
  };
  const photoIdentity = (v) => {
    const photo = String(v || "").trim();
    if (!photo) return "";
    if (photo.startsWith("data:")) return photo; // imagen subida: exacta
    // URL: sin query/hash ni sufijo de tamaño de Google (=s96-c etc.),
    // para que la misma foto en otro tamaño siga siendo la misma.
    return photo.split(/[?#]/)[0].replace(/=s\d+(-[a-z]+)?$/i, "").toLowerCase();
  };
  const namesOf = (r) => new Set([r.name, r.displayName, r.guestName]
    .map(normIdentity).filter(Boolean));
  const sameName = (a, b) => {
    const namesB = namesOf(b);
    return [...namesOf(a)].some((n) => namesB.has(n));
  };
  const sameNameAndPhoto = (a, b) => {
    const pa = photoIdentity(a.photo), pb = photoIdentity(b.photo);
    return !!pa && pa === pb && sameName(a, b);
  };
  // Misma persona que jugó como invitado y luego entró con Google (o al
  // revés): mismo nombre exacto, una fila guest y otra google. Es el
  // caso real de dmtavis (23805 google con banner + 14061 guest sin
  // banner, fotos distintas porque cambió su avatar): foto/banner no
  // sirven para unirlas. Dos cuentas Google tocayas o dos invitados
  // tocayos NO se fusionan por esta vía.
  const sameNameGuestGoogle = (a, b) => sameName(a, b) &&
    ((a.accountType === "guest" && b.accountType === "google") ||
     (a.accountType === "google" && b.accountType === "guest"));
  const sameNameAndBanner = (a, b) => {
    const ba = photoIdentity(a.banner), bb = photoIdentity(b.banner);
    return !!ba && ba === bb && sameName(a, b);
  };
  const sameIdentity = (a, b) =>
    (a.uid && b.uid && a.uid === b.uid) ||
    (a.emailHash && b.emailHash && a.emailHash === b.emailHash) ||
    (known.has(a.uid) && known.has(b.uid)) ||
    sameGuest(a, b) ||
    sameNameAndPhoto(a, b) || sameNameAndBanner(a, b) ||
    sameNameGuestGoogle(a, b);
  const deduped = [];
  for (const r of rows) {
    r.best = Number(r.best) || 0;
    const idx = deduped.findIndex(x => sameIdentity(x, r));
    if (idx >= 0) deduped[idx] = mergeRow(deduped[idx], r);
    else deduped.push(r);
  }
  rows = deduped;
  if (localRow) {
    // Tu fila: se fusiona solo con TU marca de la nube (tu uid, tus uids
    // de invitado o tu guestName), nunca con un tocayo. Entra en su
    // posición real tras ordenar, nunca arriba por defecto.
    const ownIdx = rows.findIndex(r => isOwnRow(r) || sameGuest(r, localRow));
    if (ownIdx >= 0) {
      const cloud = rows[ownIdx];
      // Si la nube es más reciente que tu copia local (otro dispositivo),
      // manda su nombre/foto/banner; tu copia vieja no los tapa. La marca
      // siempre es la mayor de las dos.
      const cloudFresher = topTs(cloud.updatedAt) > topTs(localRow.updatedAt);
      rows[ownIdx] = mergeRow(cloud, { ...localRow, uid: cloud.uid || localRow.uid,
        name: cloudFresher ? (cloud.name || displayName()) : displayName(),
        photo: cloudFresher ? (cloud.photo || localRow.photo || "")
          : (localRow.photo || cloud.photo || ""),
        banner: cloudFresher ? (cloud.banner || localRow.banner || "")
          : (localRow.banner || cloud.banner || ""),
        updatedAt: cloudFresher ? cloud.updatedAt : localRow.updatedAt,
        coins: S.coins });
      rows[ownIdx].isMe = true;
      if (board === "hardcore") {
        if (rows[ownIdx].best > S.hardcoreBest) {
          S.hardcoreBest = rows[ownIdx].best;
          S.hardcoreBestStreak = Math.max(S.hardcoreBestStreak, rows[ownIdx].streak || 0);
          S.hardcoreGames = Math.max(S.hardcoreGames, rows[ownIdx].games || 0);
          saveProgress(false);
        }
      } else if (rows[ownIdx].best > S.best) { // la nube traía una marca mayor: se adopta
        S.best = rows[ownIdx].best; S.bestStreak = rows[ownIdx].streak;
        S.bestLevel = rows[ownIdx].level; S.games = rows[ownIdx].games; saveProgress(false);
      }
    } else {
      rows.push(localRow);
    }
  }
  // Orden estricto de mayor a menor puntos siempre; empates por última
  // partida y nombre para que la tabla no baile entre cargas.
  rows.sort((a,b) => (Number(b.best)||0) - (Number(a.best)||0) ||
    topTs(b.lastPlayed) - topTs(a.lastPlayed) ||
    String(a.name||"").localeCompare(String(b.name||"")));
  rows.forEach((r, i) => { r._rank = i + 1; });
  const cache = rows.slice(0, 100);
  // Tu fila aparece siempre, aunque quede fuera de los primeros 100.
  const ownRow = rows.find((r) => r.isMe);
  if (ownRow && !cache.includes(ownRow)) cache.push(ownRow);
  boardCaches[board] = cache;
  if (board === topBoard) leaderboardCache = cache;
  if (paint && board === topBoard) {
    // Si estás escribiendo un comentario en una tarjeta abierta, no se
    // repinta encima: la caché ya quedó actualizada y se pinta al salir.
    const typing = document.activeElement &&
      document.activeElement.closest &&
      document.activeElement.closest("#playerCard input, #playerCard textarea");
    if (!typing) paintLeaderboardRows();
  }
  return cache;
}
// Top en vivo: en cuanto cualquier jugador suma puntos (fila leaderboard
// o progreso en users, visible para el admin), la tabla abierta se
// refresca sola. Si un snapshot falla, entra el respaldo: recarga fresca
// cada 15 s mientras el Top siga abierto, reintentando la escucha.
let topLiveLbUnsub = null, topLiveUsUnsub = null, leaderboardLiveStarting = false;
function applyTopLive() {
  applyLeaderboardRows([...(topLiveLbRows || []), ...(topLiveUsRows || [])], {
    board: "general",
    paint: topBoard === "general" && !$("panel-top").classList.contains("hidden") });
}
function applyHardcoreLive() {
  applyLeaderboardRows(hardcoreLiveRows || [], {
    board: "hardcore",
    paint: topBoard === "hardcore" && !$("panel-top").classList.contains("hidden") });
}
function stopTopFallback() {
  clearInterval(topFallbackTimer);
  topFallbackTimer = null;
}
function ensureTopFallback() {
  if (topFallbackTimer) return;
  topFallbackTimer = setInterval(() => {
    if ($("panel-top").classList.contains("hidden")) { stopTopFallback(); return; }
    if (topBoard === "hardcore") {
      if (!hardcoreLiveFailed && hardcoreLiveUnsub) return;
      startHardcoreLive();
      renderLeaderboard({ forceFresh: true });
      return;
    }
    if (!topLiveFailed && topLiveLbUnsub) return; // el snapshot manda
    startLeaderboardLive(); // reintenta la escucha en vivo
    renderLeaderboard({ forceFresh: true }); // y recarga sin caché
  }, 15000);
}
async function startLeaderboardLive() {
  if (leaderboardLiveStarting || !window.RACHA_FIREBASE_CONFIG) return;
  if (topLiveLbUnsub && (isAdmin() ? topLiveUsUnsub : !topLiveUsUnsub)) return;
  leaderboardLiveStarting = true;
  try {
    const fb = await firebaseReady();
    if (!fb || typeof fb.fsMod.onSnapshot !== "function") {
      topLiveFailed = true; ensureTopFallback(); return;
    }
    const snapData = (d) => {
      try { return d.data({ serverTimestamps: "estimate" }); }
      catch { return d.data(); }
    };
    if (!topLiveLbUnsub) {
      const q = leaderboardTopQuery(fb);
      topLiveLbUnsub = fb.fsMod.onSnapshot(q, (snap) => {
        leaderboardToken++; // invalida una carga fetch más vieja en curso
        topLiveLbRows = snap.docs.map((d) =>
          ({ ...snapData(d), uid: d.id, hasLeaderboard: true }));
        topLiveFailed = false;
        applyTopLive();
      }, (err) => {
        console.warn("[Racha] leaderboard onSnapshot", err);
        topLiveLbUnsub = null; topLiveFailed = true; ensureTopFallback();
      });
    }
    if (isAdmin() && !topLiveUsUnsub) {
      // Solo el admin puede escuchar users: así los jugadores que sumaron
      // en users (aún sin fila leaderboard) aparecen en su Top en vivo.
      const q = fb.fsMod.query(fb.fsMod.collection(fb.db, "users"),
        fb.fsMod.limit(200));
      topLiveUsUnsub = fb.fsMod.onSnapshot(q, (snap) => {
        leaderboardToken++;
        topLiveUsRows = snap.docs
          .map((d) => userDocToTopRow(d.id, snapData(d))).filter(Boolean);
        topLiveFailed = false;
        applyTopLive();
      }, (err) => {
        console.warn("[Racha] users onSnapshot (Top admin)", err);
        topLiveUsUnsub = null; topLiveFailed = true; ensureTopFallback();
      });
    }
    if (!isAdmin() && topLiveUsUnsub) {
      try { topLiveUsUnsub(); } catch {}
      topLiveUsUnsub = null; topLiveUsRows = null;
    }
  } catch (err) {
    console.warn("[Racha] startLeaderboardLive", err);
    topLiveFailed = true; ensureTopFallback();
  } finally {
    leaderboardLiveStarting = false;
  }
}
/* ---------- Top Hardcore: colección hardcore/{uid} ----------
   Tabla aparte, pública y en vivo como la general. Filas minimalistas
   (banner, punto activo, puntos; sin reacciones). Tu fila siempre
   aparece, aunque aún tengas 0. Si las reglas de hardcore aún no están
   publicadas, degrada a tu marca local y se reintenta. */
function hardcoreTopQuery(fb) {
  const col = fb.fsMod.collection(fb.db, "hardcore");
  return typeof fb.fsMod.orderBy === "function"
    ? fb.fsMod.query(col, fb.fsMod.orderBy("best", "desc"), fb.fsMod.limit(100))
    : fb.fsMod.query(col, fb.fsMod.limit(100));
}
async function fetchHardcoreSdk(forceFresh = false) {
  const fb = await firebaseReady();
  if (!fb) throw new Error("Firebase no disponible");
  const q = hardcoreTopQuery(fb);
  const snap = (forceFresh && typeof fb.fsMod.getDocsFromServer === "function")
    ? await fb.fsMod.getDocsFromServer(q)
    : await fb.fsMod.getDocs(q);
  return snap.docs.map((d) => ({ ...d.data(), uid:d.id, hasLeaderboard:true }));
}
async function fetchHardcoreRest() {
  const projectId = window.RACHA_FIREBASE_CONFIG?.projectId || "racha-infinita";
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
    `/databases/(default)/documents/hardcore?pageSize=100&orderBy=best%20desc`;
  const res = await fetch(url, { cache: "no-store", headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`REST hardcore ${res.status}`);
  const data = await res.json();
  return (data.documents || []).map((doc) => {
    const row = { uid: decodeURIComponent(String(doc.name || "").split("/").pop() || ""),
      hasLeaderboard: true };
    for (const [k, v] of Object.entries(doc.fields || {})) row[k] = restValue(v);
    return row;
  });
}
async function fetchHardcoreRows(forceFresh = false) {
  const attempt = async () => {
    let rows;
    try { rows = await fetchHardcoreSdk(forceFresh); }
    catch (err) {
      console.warn("[Racha] hardcore SDK, probando REST", err);
      rows = await fetchHardcoreRest();
    }
    hardcoreLiveRows = rows;
    return rows;
  };
  try { return await attempt(); }
  catch (err) {
    console.warn("[Racha] Top Hardcore falló, reintentando una vez", err);
    await new Promise((r) => setTimeout(r, 1200));
    return attempt();
  }
}
async function startHardcoreLive() {
  if (hardcoreLiveStarting || hardcoreLiveUnsub || !window.RACHA_FIREBASE_CONFIG) return;
  hardcoreLiveStarting = true;
  try {
    const fb = await firebaseReady();
    if (!fb || typeof fb.fsMod.onSnapshot !== "function") {
      hardcoreLiveFailed = true; ensureTopFallback(); return;
    }
    hardcoreLiveUnsub = fb.fsMod.onSnapshot(hardcoreTopQuery(fb), (snap) => {
      leaderboardToken++;
      hardcoreLiveRows = snap.docs.map((d) => {
        let data; try { data = d.data({ serverTimestamps: "estimate" }); }
        catch { data = d.data(); }
        return { ...data, uid: d.id, hasLeaderboard: true };
      });
      hardcoreLiveFailed = false;
      applyHardcoreLive();
    }, (err) => {
      console.warn("[Racha] hardcore onSnapshot (¿reglas de hardcore publicadas?)", err);
      hardcoreLiveUnsub = null; hardcoreLiveFailed = true; ensureTopFallback();
    });
  } catch (err) {
    console.warn("[Racha] startHardcoreLive", err);
    hardcoreLiveFailed = true; ensureTopFallback();
  } finally { hardcoreLiveStarting = false; }
}
async function renderHardcoreBoard({ forceFresh = false } = {}) {
  const token = ++leaderboardToken;
  const box = $("leaderboard");
  const localRow = localHardcoreRow();
  const localHtml = localRow
    ? `<ol class="top-list">${topRowHtml(localRow, 0, "💀")}</ol>` : "";
  if (!window.RACHA_FIREBASE_CONFIG) {
    boardCaches.hardcore = localRow ? [localRow] : [];
    leaderboardCache = boardCaches.hardcore;
    box.innerHTML = `${syncNoticeHtml()}${localHtml}
      <p class="empty">La tabla Hardcore se activa al conectar Firebase. Tu marca vive en este navegador.</p>`;
    bindTopRows(box);
    return true;
  }
  startHardcoreLive();
  startPresenceLive();
  ensureTopFallback();
  if (!boardCaches.hardcore) box.innerHTML = `${syncNoticeHtml()}<p class="empty">Cargando tabla Hardcore…</p>`;
  try {
    const fetched = await fetchHardcoreRows(forceFresh);
    if (token !== leaderboardToken) return true;
    applyLeaderboardRows(fetched, { board: "hardcore" });
    return true;
  } catch (err) {
    console.warn("[Racha] renderHardcoreBoard", err);
    if (token !== leaderboardToken) return false;
    if (boardCaches.hardcore && boardCaches.hardcore.length) {
      leaderboardCache = boardCaches.hardcore;
      paintLeaderboardRows();
      return false;
    }
    boardCaches.hardcore = localRow ? [localRow] : [];
    leaderboardCache = boardCaches.hardcore;
    box.innerHTML = `${syncNoticeHtml()}${localHtml}
      <p class="empty">💀 Aún no se pudo cargar la tabla Hardcore. Tu marca local sigue guardada y se reintentará.</p>`;
    bindTopRows(box);
    return false;
  }
}
function setTopBoard(board) {
  if (board !== "general" && board !== "hardcore") return;
  if (board === topBoard) { renderLeaderboard(); return; }
  topBoard = board;
  openPlayerPaletteFor = null;
  closePlayerCard({ save: false });
  leaderboardCache = boardCaches[board];
  document.querySelectorAll("[data-top-board]").forEach((b) => {
    const active = b.dataset.topBoard === board;
    b.classList.toggle("active", active);
    b.setAttribute("aria-selected", String(active));
  });
  if (access !== "choose") {
    flushPendingComments({ quiet: true });
    syncLeaderboard({ reason: "open-top" }).then(() => renderLeaderboard());
  } else renderLeaderboard();
}
async function renderLeaderboard({ forceFresh = false } = {}) {
  if (topBoard === "hardcore") return renderHardcoreBoard({ forceFresh });
  const token = ++leaderboardToken;
  const box = $("leaderboard");
  const localRow = localTopRow();
  const localHtml = localRow
    ? `<ol class="top-list">${topRowHtml(localRow, 0, "🏆")}</ol>` : "";
  if (!window.RACHA_FIREBASE_CONFIG) {
    boardCaches.general = localRow ? [localRow] : [];
    leaderboardCache = boardCaches.general;
    box.innerHTML = `${syncNoticeHtml()}${localHtml}
      <p class="empty">La tabla global se activa al conectar Firebase. Por ahora tu récord vive en este navegador.</p>`;
    bindTopRows(box);
    return true;
  }
  startLeaderboardLive();
  startPresenceLive(); // punto verde «activo/jugando» en cada fila
  ensureTopFallback(); // respaldo cada 15 s si el snapshot falla
  if (!boardCaches.general) box.innerHTML = `${syncNoticeHtml()}<p class="empty">Cargando tabla…</p>`;
  try {
    const fetched = await fetchTopRows(forceFresh);
    if (token !== leaderboardToken) return true; // una carga más nueva ya ganó
    applyLeaderboardRows(fetched);
    return true;
  } catch (err) {
    console.warn("[Racha] renderLeaderboard", err);
    if (token !== leaderboardToken) return false;
    if (boardCaches.general && boardCaches.general.length) {
      leaderboardCache = boardCaches.general;
      paintLeaderboardRows(); // se conserva la última tabla buena
      return false;
    }
    boardCaches.general = localRow ? [localRow] : [];
    leaderboardCache = boardCaches.general;
    box.innerHTML = `${syncNoticeHtml()}${localHtml}
      <p class="empty">No se pudo cargar la tabla global. Tu progreso local sigue guardado.</p>`;
    bindTopRows(box);
    return false;
  }
}
function bindTopRows(box) {
  const rowOf = (key) => (leaderboardCache || []).find(x => playerKeyOf(x) === key);
  box.querySelectorAll("[data-player-palette]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      const key = btn.dataset.playerPalette;
      openPlayerPaletteFor = openPlayerPaletteFor === key ? null : key;
      paintLeaderboardRows();
    }));
  box.querySelectorAll("[data-player-react]").forEach((btn) =>
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      togglePlayerReaction(btn.dataset.playerReact, btn.dataset.emoji);
    }));
  // Sin botón «Ver perfil»: clic derecho en PC (sin menú del navegador),
  // toque en móvil o clic izquierdo abren el perfil; Enter/Espacio también.
  box.querySelectorAll(".top-row").forEach((row) => {
    const open = (e, force = false) => {
      if (e.target.closest("button, .reaction-palette")) return;
      if (!force && e.target.closest(".reaction-placed")) return;
      const r = rowOf(row.dataset.key);
      if (r) showPlayer(r);
    };
    row.addEventListener("click", open);
    row.addEventListener("contextmenu", (e) => { e.preventDefault(); open(e, true); });
    row.addEventListener("keydown", (e) => {
      if (e.key !== "Enter" && e.key !== " ") return;
      if (e.target.closest("button")) return;
      e.preventDefault(); open(e);
    });
  });
}
function showPlayer(r, { toggle = true, keepScroll = false } = {}) {
  if (!r) return;
  const key = playerKeyOf(r);
  if (toggle && selectedPlayerKey === key &&
      !$("playerCard").classList.contains("hidden")) {
    closePlayerCard(); // volver a tocar la misma fila cierra y guarda
    return;
  }
  selectedPlayerKey = key;
  const own = isOwnRow(r);
  const hardcore = topBoard === "hardcore";
  const data = own ? { ...r, name: displayName(), photo: profilePhotoUrl(), photoMeta: customPhotoMeta,
    banner: customBanner, bannerMeta: customBannerMeta,
    best: hardcore ? S.hardcoreBest : S.best,
    streak: hardcore ? S.hardcoreBestStreak : S.bestStreak,
    level:S.bestLevel, games: hardcore ? S.hardcoreGames : S.games, coins:S.coins,
    lastPlayed:store.get(pkey("lastPlayed"), null) } : r;
  const card = $("playerCard");
  const sheet = document.querySelector(".sheet");
  const scrollTop = sheet ? sheet.scrollTop : 0;
  let last = "—";
  const ts = data.lastPlayed || (data.updatedAt && data.updatedAt.toDate ? data.updatedAt.toDate().getTime() : null);
  if (ts) last = new Date(ts).toLocaleString("es-MX", { day:"numeric", month:"short", hour:"numeric", minute:"2-digit" });
  card.dataset.own = own ? "1" : "0";
  card.innerHTML =
    `<button type="button" class="player-close" aria-label="Cerrar estadísticas">✕</button>` +
    bannerHtml(data.banner, data.bannerMeta) +
    `<div class="player-head">${avatarHtml(data.photo, data.photoMeta)}<strong>${esc(data.name || "Jugador")}${own ? " (tú)" : ""}</strong></div>` +
    `<div class="profile-stats">` +
    `<div><span>${hardcore ? "💀 Récord Hardcore" : "🏆 Récord"}</span><b>${Number(data.best) || 0} pts</b></div>` +
    `<div><span>🔥 Mejor racha</span><b>${Number(data.streak) || 0}</b></div>` +
    `<div><span>⬆️ Nivel máximo</span><b>Nv. ${Number(data.level) || 1}</b></div>` +
    (data.games != null ? `<div><span>🎮 Partidas</span><b>${Number(data.games) || 0}</b></div>` : "") +
    (data.coins != null ? `<div><span>🪙 Monedas</span><b>${Number(data.coins) || 0}</b></div>` : "") +
    `<div><span>🕐 Última vez que jugó</span><b>${last}</b></div></div>` +
    (hardcore ? "" : `<div class="player-reactions"><h4>Reacciones</h4>` +
    `<div class="reaction-row">` +
      (placedReactionsHtml(data.reactions) ||
        `<span class="player-reactions-empty">Aún sin reacciones. ¡Sé el primero!</span>`) +
      `<button type="button" class="reaction-add" data-card-palette="${esc(key)}" aria-expanded="${openPlayerPaletteFor === key}">${openPlayerPaletteFor === key ? "✕ Cerrar" : "😊 Reaccionar"}</button>` +
    `</div>` +
    (openPlayerPaletteFor === key ? playerPaletteHtml(data) : "") +
    `</div>`) +
    playerCommentsHtml(data);
  card.classList.remove("hidden");
  card.querySelector(".player-close").addEventListener("click", () => closePlayerCard());
  card.querySelector("[data-card-palette]")?.addEventListener("click", () => {
    openPlayerPaletteFor = openPlayerPaletteFor === key ? null : key;
    paintLeaderboardRows();
  });
  card.querySelectorAll("[data-player-react]").forEach((btn) =>
    btn.addEventListener("click", () =>
      togglePlayerReaction(btn.dataset.playerReact, btn.dataset.emoji)));
  bindPlayerComments(card, data);
  if (data.uid) startComments(data.uid); else renderComments();
  document.querySelectorAll(".top-row").forEach(row => {
    const active = row.dataset.key === key;
    row.classList.toggle("selected", active);
    row.setAttribute("aria-expanded", String(active));
  });
  if (keepScroll && sheet) sheet.scrollTop = scrollTop;
  if (own) saveProgress(false); // tus estadísticas quedan guardadas al abrirlas
}


/* Correo protegido: en Firestore solo emailHash (SHA-256); el correo
   no se guarda en forma recuperable. Admin por emailHash. */
async function sha256Hex(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
let loadCloudPromise = null, loadCloudKey = "";
function loadCloudProgress(options = {}) {
  if (!window.RACHA_FIREBASE_CONFIG || access === "choose") return Promise.resolve(false);
  const key = accountEpoch + ":" + accountId();
  if (loadCloudPromise && loadCloudKey === key) return loadCloudPromise;
  loadCloudKey = key;
  loadCloudPromise = loadCloudProgressNow(options).finally(() => {
    if (loadCloudKey === key) { loadCloudPromise = null; loadCloudKey = ""; }
  });
  return loadCloudPromise;
}
async function loadCloudProgressNow({ notify = false } = {}) {
  const epoch = accountEpoch;
  try {
    const session = await firebaseUser();
    if (!session?.user || epoch !== accountEpoch) return false;
    const { fb, user } = session;
    const snap = await fb.fsMod.getDoc(fb.fsMod.doc(fb.db, "users", user.uid));
    if (epoch !== accountEpoch || !snap.exists()) return false;
    const data = snap.data();
    // Nunca fusionar el documento de otra identidad.
    if (access === "google") {
      const myHash = await sha256Hex(String(profile.email || "").toLowerCase());
      if (data.emailHash && data.emailHash !== myHash) return false;
      if (!data.emailHash && data.email &&
          String(data.email).toLowerCase() !== String(profile.email).toLowerCase()) return false;
    }
    if (access === "guest" && data.guestName != null &&
        String(data.guestName).toLowerCase() !== guestName.toLowerCase()) return false;
    const adoptedCustom = adoptCloudCustomization(data);
    if (!data.progress) {
      if (adoptedCustom) { renderStart(); hud(); }
      return adoptedCustom;
    }
    mergeCloudProgress(data.progress);
    renderStart(); hud();
    if (notify) toast("☁️ Progreso de tu cuenta cargado");
    return true;
  } catch (err) {
    console.warn("[Racha] loadCloudProgress", err);
    return false; /* sin red: sigue el progreso local de esta cuenta */
  }
}
/* Registro inmediato de la cuenta en la nube: al crear/entrar (Google o
   invitado con nombre) se escribe users/{uid} de una vez, aunque aún no
   juegue, para que aparezca en la lista Admin. La carga del progreso en
   la nube va en paralelo; syncLeaderboard lee el documento previo y
   fusiona (marca mayor, historial, personalización) antes de escribir,
   así registrar de inmediato nunca pisa el progreso de otro dispositivo
   ni mezcla cuentas (época + identidad verificadas en cada paso). */
function registerCloudAccount(options = {}) {
  if (!window.RACHA_FIREBASE_CONFIG || access === "choose") return Promise.resolve(false);
  startPresenceHeartbeat(); // presence/{uid} cada 20 s desde que entra
  loadCloudProgress(options);
  // Al entrar/recargar/reconectar también salen los comentarios en cola de
  // esta cuenta; syncLeaderboard procesa la cola persistente del Top.
  flushPendingComments({ quiet: true });
  return syncLeaderboard();
}
let syncChain = Promise.resolve(), syncPromise = null, syncKey = "", syncPending = null;
function syncLeaderboard(options = {}) {
  if (!window.RACHA_FIREBASE_CONFIG || access === "choose") return Promise.resolve(false);
  queueLeaderboardSync(options.reason || "sync");
  queueHardcoreSync(options.reason || "sync");
  const key = accountEpoch + ":" + accountId();
  if (syncPromise && syncKey === key) { syncPending = options; return syncPromise; }
  const run = () => syncLeaderboardNow(options);
  syncKey = key;
  syncPromise = syncChain.then(run, run).finally(() => {
    if (syncKey === key) { syncPromise = null; syncKey = ""; }
    if (syncPending) { const next = syncPending; syncPending = null; syncLeaderboard(next); }
  });
  syncChain = syncPromise.catch(() => {});
  return syncPromise;
}

/* Subida robusta de la marca: la foto/banner en dataURL (foto ≤409600 y
   banner ≤614400 caracteres según reglas) más las reacciones conservadas
   pueden pasar el límite de 1 MiB por documento de Firestore y tumbar
   TODA la fila, dejando el aviso de «no se pudo subir» permanente. Por eso:
   presupuesto total con compresión, y escritura por etapas hasta una
   marca mínima. El récord (best) nunca queda bloqueado por la foto. */
async function shrinkImageDataUrl(src, maxChars, maxW, maxH) {
  if (!src || !src.startsWith("data:image/") || src.length <= maxChars) return src || "";
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image(); i.onload = () => resolve(i); i.onerror = reject; i.src = src;
    });
    for (const [scale, quality] of [[1,.8],[.75,.72],[.55,.65],[.4,.58],[.3,.5]]) {
      const k = Math.min(1, maxW / (img.naturalWidth || maxW), maxH / (img.naturalHeight || maxH)) * scale;
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round((img.naturalWidth || maxW) * k));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || maxH) * k));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#191927"; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let url = canvas.toDataURL("image/webp", quality);
      if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/jpeg", quality);
      if (url.length <= maxChars) return url;
    }
  } catch (err) { console.warn("[Racha] comprimir imagen para la nube", err); }
  return ""; // mejor sin imagen en la nube que sin marca en el Top
}
function sanitizeReactionsForCloud(reactions) {
  if (!reactions || typeof reactions !== "object" || Array.isArray(reactions)) return null;
  const entries = Object.entries(reactions);
  if (!entries.length) return null;
  const out = {};
  for (const [uid, value] of entries) {
    const r = reactionOf(value);
    if (!r.emoji) continue;
    out[String(uid).slice(0, 128)] = { emoji: r.emoji.slice(0, 16),
      name: String(r.name || "").slice(0, 24),
      photo: r.photo && r.photo.length <= 200000 ? r.photo : "" };
  }
  if (!Object.keys(out).length) return null;
  // Si entre todas pesan demasiado, se quedan emoji+nombre (sin fotos).
  if (JSON.stringify(out).length > 300000)
    for (const key of Object.keys(out)) out[key].photo = "";
  return out;
}
async function writeLeaderboardRow(fb, lbRef, payload, docExists) {
  const stages = [];
  stages.push(["completa", () => fb.fsMod.setDoc(lbRef, payload)]);
  if (payload.banner || payload.bannerMeta) {
    const noBanner = { ...payload, banner: "" }; delete noBanner.bannerMeta;
    stages.push(["sin banner", () => fb.fsMod.setDoc(lbRef, noBanner)]);
  }
  if (payload.photo || payload.banner || payload.photoMeta || payload.bannerMeta) {
    const noImages = { ...payload, photo: "", banner: "" };
    delete noImages.photoMeta; delete noImages.bannerMeta;
    stages.push(["sin foto/banner", () => fb.fsMod.setDoc(lbRef, noImages)]);
  }
  // Marca mínima: si la fila ya existe, updateDoc conserva en la nube la
  // foto/banner/reacciones que ya tenía; si no existe, se crea solo con
  // la marca. updatedAt numérico (ms), como el resto del progreso.
  const minimal = { name: payload.name || "Jugador",
    displayName: payload.displayName || "", guestName: payload.guestName || "",
    accountType: payload.accountType, best: payload.best, streak: payload.streak,
    level: payload.level, games: payload.games, coins: payload.coins,
    updatedAt: Date.now() };
  stages.push(["marca mínima", () => docExists
    ? fb.fsMod.updateDoc(lbRef, minimal)
    : fb.fsMod.setDoc(lbRef, { ...minimal, photo: "", banner: "" })]);
  let lastErr = null;
  for (const [stage, write] of stages) {
    try { await write(); return { ok: true, stage }; }
    catch (err) {
      lastErr = err;
      console.warn("[Racha] sync leaderboard etapa " + stage, err?.code || err);
    }
  }
  return { ok: false, error: lastErr };
}
async function syncLeaderboardNow(options = {}) {
  const epoch = accountEpoch;
  try {
    const session = await firebaseUser();
    if (epoch !== accountEpoch) return false; // cambió la cuenta
    if (!session?.user) {
      // Sin sesión Firebase utilizable (p. ej. Google sin sesión restaurada ni
      // credencial fresca): la marca queda en cola persistente y se avisa en
      // el Top; al reconectar/recargar/volver online se reintenta sola.
      console.warn("[Racha] syncLeaderboard: sin sesión Firebase para", access);
      markPendingLeaderboardAttempt({ code: "auth/no-session" });
      markPendingHardcoreAttempt({ code: "auth/no-session" });
      if (access === "google") { googleNeedsReconnect = true; renderAuth(); }
      setSyncError(access === "google"
        ? "Tu marca quedó guardada en este dispositivo: en Perfil toca «Reconectar Google» y se subirá al Top automáticamente."
        : "Tu marca quedó guardada en este dispositivo y se reintentará subir al Top automáticamente.", epoch, true, access === "google");
      return false;
    }
    const { fb, user } = session;
    const lbRef = fb.fsMod.doc(fb.db, "leaderboard", user.uid);
    const hcRef = fb.fsMod.doc(fb.db, "hardcore", user.uid);
    const userRef = fb.fsMod.doc(fb.db, "users", user.uid);
    const [prevLb, prevUser, prevHc] = await Promise.all([
      fb.fsMod.getDoc(lbRef), fb.fsMod.getDoc(userRef),
      // Si las reglas de hardcore aún no están, no tumba la sync general.
      fb.fsMod.getDoc(hcRef).catch((err) => {
        console.warn("[Racha] leer hardcore (¿reglas publicadas?)", err?.code || err);
        return null;
      })]);
    if (epoch !== accountEpoch) return false; // cambió la cuenta: no escribir con datos ajenos
    const lbData = prevLb.exists() ? prevLb.data() : null;
    const userData = prevUser.exists() ? prevUser.data() : null;
    const hcData = prevHc && prevHc.exists() ? prevHc.data() : null;
    const sameHc = !hcData || access === "google" ||
      String(hcData.guestName ?? "").toLowerCase() === guestName.toLowerCase();
    const sameLb = !lbData || access === "google" ||
      String(lbData.guestName ?? "").toLowerCase() === guestName.toLowerCase();
    const myEmailHash = access === "google"
      ? await sha256Hex(String(profile?.email || "").toLowerCase()) : "";
    const sameUser = !userData ||
      (access === "google"
        ? (userData.emailHash ? userData.emailHash === myEmailHash
           : !userData.email || String(userData.email).toLowerCase() === String(profile.email).toLowerCase())
        : String(userData.guestName ?? "").toLowerCase() === guestName.toLowerCase());
    // Si la nube trae algo más reciente de ESTA cuenta, se fusiona antes de subir.
    if (sameUser && userData?.progress &&
        (Number(userData.progress.updatedAt) || 0) > (store.get(pkey("updatedAt"), 0) || 0)) {
      mergeCloudProgress(userData.progress);
    }
    // El historial de la nube se fusiona siempre: el snapshot que se sube
    // nunca borra partidas guardadas desde otro dispositivo.
    if (sameUser && Array.isArray(userData?.progress?.history)) {
      mergeHistory(userData.progress.history);
    }
    if (epoch !== accountEpoch) return false;
    // Si otro dispositivo cambió nombre/foto hace poco, se adopta antes de
    // subir para no pisarlo con la copia local vieja.
    if (sameUser) adoptCloudCustomization(userData);
    const pending = pendingLeaderboardForCurrent();
    const best = Math.max(S.best, Number(pending?.best) || 0,
      sameLb ? Number(lbData?.best) || 0 : 0,
      sameUser ? Number(userData?.progress?.best) || 0 : 0);
    const streak = Math.max(S.bestStreak, Number(pending?.streak) || 0,
      sameLb ? Number(lbData?.streak) || 0 : 0);
    const level = Math.max(S.bestLevel, Number(pending?.level) || 1,
      sameLb ? Number(lbData?.level) || 1 : 1);
    const games = Math.max(S.games, Number(pending?.games) || 0,
      sameLb ? Number(lbData?.games) || 0 : 0);
    S.best = best; S.bestStreak = streak; S.bestLevel = level; S.games = games;
    const pendingHc = pendingHardcoreForCurrent();
    S.hardcoreBest = Math.max(S.hardcoreBest, Number(pendingHc?.best) || 0,
      sameHc ? Number(hcData?.best) || 0 : 0,
      sameUser ? Number(userData?.progress?.hardcoreBest) || 0 : 0);
    S.hardcoreBestStreak = Math.max(S.hardcoreBestStreak,
      Number(pendingHc?.streak) || 0, sameHc ? Number(hcData?.streak) || 0 : 0);
    S.hardcoreGames = Math.max(S.hardcoreGames, Number(pendingHc?.games) || 0,
      sameHc ? Number(hcData?.games) || 0 : 0);
    progressSet("updatedAt", Date.now());
    saveProgress(false);
    const snapshot = progressSnapshot();
    const accountType = access === "google" ? "google" : "guest";
    const clip = (v, max) => String(v || "").slice(0, max);
    const fitImg = (v, max, fallback = "") =>
      (typeof v === "string" && v.length <= max) ? v : fallback;
    const intIn = (v, lo, hi) => Math.min(hi, Math.max(lo, Math.floor(Number(v) || 0)));
    const metaOrNull = (m) => (m && typeof m === "object" && !Array.isArray(m)) ? m : null;
    const name = clip(displayName(), 24) || "Jugador";
    let photo = safeImgSrc(fitImg(profilePhotoUrl(), 409600,
      fitImg(user.photoURL, 409600)));
    let banner = safeImgSrc(fitImg(customBanner, 614400));
    const reactions = sanitizeReactionsForCloud(lbData?.reactions);
    // Presupuesto total del documento (~1 MiB en Firestore): si foto +
    // banner + reacciones se pasan, se comprime primero el banner y
    // luego la foto SOLO para la nube (lo local no se toca).
    const reactionsLen = reactions ? JSON.stringify(reactions).length : 0;
    if (photo.length + banner.length + reactionsLen > 850000) {
      banner = await shrinkImageDataUrl(banner, 260000, 900, 300);
      if (photo.length + banner.length + reactionsLen > 850000)
        photo = await shrinkImageDataUrl(photo, 160000, 256, 256);
      if (epoch !== accountEpoch) return false;
    }
    // Sesión válida en el proyecto nuevo: el aviso de reconectar ya no aplica.
    if (access === "google" && googleNeedsReconnect) {
      googleNeedsReconnect = false; renderAuth();
    }
    let lbError = null, userError = null;
    if (best > 0) {
      // Payload cerrado según reglas vigentes de leaderboard. No mandar
      // campos extra (p. ej. lastPlayed) ni metas nulas: una lista cerrada
      // o una validación `is map` rechazaría TODA la fila pública.
      const lbPayload = {
        name, displayName: clip(customName, 24),
        guestName: access === "guest" ? clip(guestName, 24) : "",
        accountType, photo, banner,
        best: intIn(best, 0, 1000000), streak: intIn(streak, 0, 100000),
        level: intIn(level, 1, 10000), games: intIn(games, 0, 1000000),
        coins: intIn(S.coins, 0, 10000000),
        updatedAt: Date.now() // numérico, como el resto del progreso
      };
      const photoMeta = photo ? cleanPhotoMeta(customPhotoMeta) : null;
      const bannerMeta = banner ? cleanPhotoMeta(customBannerMeta) : null;
      if (photoMeta) lbPayload.photoMeta = photoMeta;
      if (bannerMeta) lbPayload.bannerMeta = bannerMeta;
      // Las reacciones que te pusieron se conservan al sincronizar.
      if (reactions) lbPayload.reactions = reactions;
      const written = await writeLeaderboardRow(fb, lbRef, lbPayload, !!lbData);
      if (written.ok) {
        clearPendingLeaderboard(); // solo se borra la cola tras confirmación
      } else {
        lbError = written.error;
        markPendingLeaderboardAttempt(written.error);
        console.warn("[Racha] sync leaderboard", written.error);
      }
    } else {
      clearPendingLeaderboard(); // sin puntos aún no hay fila pública que subir
    }
    let hcError = null;
    if (S.hardcoreBest > 0) {
      // Fila del Top Hardcore, mismo payload cerrado que la general
      // (sin reactions: en Hardcore no se reacciona). Escritura por
      // etapas igual: la marca nunca queda bloqueada por la foto.
      const hcPayload = {
        name, displayName: clip(customName, 24),
        guestName: access === "guest" ? clip(guestName, 24) : "",
        accountType, photo, banner,
        best: intIn(S.hardcoreBest, 0, 1000000),
        streak: intIn(S.hardcoreBestStreak, 0, 100000),
        level: intIn(level, 1, 10000),
        games: intIn(S.hardcoreGames, 0, 1000000),
        coins: intIn(S.coins, 0, 10000000),
        updatedAt: Date.now()
      };
      const hcPhotoMeta = photo ? cleanPhotoMeta(customPhotoMeta) : null;
      const hcBannerMeta = banner ? cleanPhotoMeta(customBannerMeta) : null;
      if (hcPhotoMeta) hcPayload.photoMeta = hcPhotoMeta;
      if (hcBannerMeta) hcPayload.bannerMeta = hcBannerMeta;
      const hcWritten = await writeLeaderboardRow(fb, hcRef, hcPayload, !!hcData);
      if (hcWritten.ok) clearPendingHardcore();
      else {
        hcError = hcWritten.error;
        markPendingHardcoreAttempt(hcWritten.error);
        console.warn("[Racha] sync hardcore", hcWritten.error);
      }
    } else {
      clearPendingHardcore();
    }
    if (epoch !== accountEpoch) return false;
    // Progreso completo en la nube por usuario (Google o invitado con
    // nombre), desde que se crea la cuenta y aunque aún no juegue ni
    // tenga récord: así cada usuario nuevo aparece en la lista Admin.
    // La fila leaderboard se crea arriba en cuanto suma sus primeros
    // puntos (best > 0) y se actualiza en vivo al seguir sumando.
    const userPayload = {
      name: clip(displayName(), 80), displayName: clip(customName, 24),
      customPhoto: fitImg(customPhoto, 409600), photoMeta: metaOrNull(customPhotoMeta),
      banner, bannerMeta: metaOrNull(customBannerMeta),
      customUpdatedAt: Number(customUpdatedAt) || 0, accountType,
      email: fb.fsMod.deleteField(), // borra correo en claro de datos viejos
      emailEnc: fb.fsMod.deleteField(), // y cualquier cifrado anterior
      emailHash: access === "google" ? myEmailHash : "",
      guestName: access === "guest" ? clip(guestName, 24) : "",
      photo,
      progress: snapshot,
      updatedAt: Date.now()
    };
    try {
      await fb.fsMod.setDoc(userRef, userPayload, { merge: true });
    } catch (err) {
      // customPhoto + photo duplican la misma imagen y con el banner
      // pueden pasar 1 MiB: se reintenta sin imágenes, conservando el
      // progreso. Nunca bloquea la marca del Top.
      console.warn("[Racha] sync users, reintento sin imágenes", err?.code || err);
      try {
        const { customPhoto: _cp, photoMeta: _pm, banner: _b,
          bannerMeta: _bm, photo: _ph, ...rest } = userPayload;
        await fb.fsMod.setDoc(userRef, rest, { merge: true });
      } catch (err2) { userError = err2; console.warn("[Racha] sync users", err2); }
    }
    if (epoch !== accountEpoch) return false;
    rememberCloudUid(user.uid);
    if (lbError || hcError) {
      setSyncError(hcError && !lbError
        ? "No se pudo subir tu marca Hardcore todavía: quedó guardada en este dispositivo y se reintentará automáticamente."
        : "No se pudo subir tu marca todavía: quedó guardada en este dispositivo y se reintentará automáticamente.", epoch);
      return false;
    }
    clearSyncError(); // la subida funcionó: el aviso se quita
    if (userError) scheduleSyncRetry(epoch); // reintenta sin alarmar
    if (options.render !== false && epoch === accountEpoch) renderLeaderboard();
    return true;
  } catch (err) {
    console.warn("[Racha] syncLeaderboard", err);
    if (epoch === accountEpoch) {
      markPendingLeaderboardAttempt(err);
      markPendingHardcoreAttempt(err);
      setSyncError("No se pudo subir tu marca todavía: quedó guardada en este dispositivo y se reintentará automáticamente.", epoch);
    }
    return false; /* sin red o sin permisos: el juego sigue, pero se avisa y reintenta */
  }
}


/* ---------- Comentarios por jugador, dentro de su perfil ----------
   Ya no hay comentarios generales en el Top: cada jugador tiene los
   suyos en su tarjeta. Colección comments: {uid, targetUid, name,
   photo, text, createdAt, reactions: {uid: {emoji, name, photo}}} —
   targetUid es el jugador comentado; una reacción por usuario por
   comentario, con quién la puso (se lee también el formato viejo
   reactions: {uid: emoji}). Solo se muestran las reacciones ya
   puestas; la paleta se abre con «😊 Reaccionar». Se escuchan los de
   ese jugador en vivo y se muestran en orden cronológico. */
const COMMENT_REACTIONS = PLAYER_REACTIONS; // misma paleta que en jugadores
const COMMENT_MAX = 280;
let commentsCache = [], commentsLoaded = false, commentsUnsub = null;
let commentsError = "", commentSending = false, openReactionPaletteFor = null;
let commentsTargetUid = null, commentsToken = 0, commentDraft = "";
const canComment = () => access === "google" || (access === "guest" && !!guestName.trim());
/* Cola persistente de comentarios: se guarda en localStorage ANTES de
   intentar publicar, con ID determinista. Si falla la red, se cierra la
   página o falta reconectar Google, el texto no se pierde y se reintenta
   al recargar, volver online, entrar a la cuenta o abrir el perfil. El
   mismo ID evita duplicados si Firestore aceptó pero se perdió la respuesta. */
const PENDING_COMMENTS_KEY = "pendingComments";
function pendingCommentsQueue() {
  const list = store.get(PENDING_COMMENTS_KEY, []);
  const cutoff = Date.now() - 24 * 60 * 60 * 1000;
  return Array.isArray(list)
    ? list.filter((x) => x && x.id && x.accountId && x.targetUid && x.text &&
        !(x.status === "confirmed" && Number(x.confirmedAt) > 0 &&
          Number(x.confirmedAt) < cutoff))
    : [];
}
function savePendingCommentsQueue(list) {
  if (list.length) store.set(PENDING_COMMENTS_KEY, list.slice(-50));
  else store.remove(PENDING_COMMENTS_KEY);
}
function upsertPendingComment(entry) {
  const list = pendingCommentsQueue();
  const idx = list.findIndex((x) => x.id === entry.id);
  if (idx >= 0) list[idx] = { ...list[idx], ...entry };
  else list.push(entry);
  savePendingCommentsQueue(list);
  return list.find((x) => x.id === entry.id);
}
function updatePendingComment(id, patch) {
  const list = pendingCommentsQueue().map((x) =>
    x.id === id ? { ...x, ...patch } : x);
  savePendingCommentsQueue(list);
  return list.find((x) => x.id === id) || null;
}
function removePendingComments(ids) {
  const drop = new Set(ids);
  savePendingCommentsQueue(pendingCommentsQueue().filter((x) => !drop.has(x.id)));
}
function pendingCommentsForTarget(targetUid) {
  if (!targetUid || access === "choose") return [];
  return pendingCommentsQueue().filter((x) =>
    x.accountId === accountId() && x.targetUid === targetUid);
}
function makeCommentId() {
  try {
    if (crypto?.randomUUID) return "c-" + crypto.randomUUID();
  } catch {}
  return `c-${Date.now().toString(36)}-${rand(1e9).toString(36)}-${rand(1e9).toString(36)}`;
}
const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
function relativeTime(ts) {
  if (!ts) return "ahora";
  const diff = Date.now() - ts;
  if (diff < 45000) return "ahora";
  const min = Math.floor(diff / 60000);
  if (min < 60) return `hace ${min} min`;
  const hours = Math.floor(min / 60);
  if (hours < 24) return `hace ${hours} h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `hace ${days} d`;
  return new Date(ts).toLocaleDateString("es-MX", { day:"numeric", month:"short" });
}
function setCommentMsg(text) {
  const msg = $("commentMsg");
  if (msg) msg.textContent = text;
}
function playerCommentsHtml(data) {
  if (!data.uid)
    return `<section class="player-comments comments-box" aria-label="Comentarios">` +
      `<h3>💬 Comentarios</h3><p class="empty">Los comentarios se activan cuando la marca de este jugador esté en la nube.</p></section>`;
  const ok = canComment();
  const composer = ok
    ? `<div class="comment-composer" id="commentComposer">` +
        `<span id="commentAvatar">${avatarHtml(profilePhotoUrl(), customPhotoMeta)}</span>` +
        `<div class="comment-composer-main">` +
          `<textarea id="commentInput" maxlength="${COMMENT_MAX}" rows="2" placeholder="Comenta en el perfil de ${esc(data.name || "este jugador")}…">${esc(commentDraft)}</textarea>` +
          `<div class="comment-composer-foot"><span id="commentCount">${commentDraft.length}/${COMMENT_MAX}</span>` +
          `<button id="commentSend" class="mini-btn comment-send" type="button">Comentar</button></div>` +
        `</div></div>`
    : `<p class="comment-invite" id="commentInvite">Entra con Google o como invitado con nombre para comentar. ` +
      `<button id="commentGoProfile" class="mini-btn" type="button">👤 Ir a Perfil</button></p>`;
  return `<section class="player-comments comments-box" aria-label="Comentarios de ${esc(data.name || "este jugador")}">` +
    `<h3>💬 Comentarios</h3>` + composer +
    `<p class="comment-msg" id="commentMsg" role="status"></p>` +
    `<div class="comments-list" id="commentsList"><p class="empty">Cargando comentarios…</p></div></section>`;
}
function bindPlayerComments(card, data) {
  const input = card.querySelector("#commentInput");
  if (input) {
    input.addEventListener("input", () => {
      commentDraft = input.value; // no se pierde si la tarjeta se repinta
      const count = card.querySelector("#commentCount");
      if (count) count.textContent = `${input.value.length}/${COMMENT_MAX}`;
    });
    input.addEventListener("keydown", (e) => {
      // Enter envía el comentario; Shift+Enter deja salto de línea.
      if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
        e.preventDefault(); sendComment();
      }
    });
  }
  card.querySelector("#commentSend")?.addEventListener("click", sendComment);
  card.querySelector("#commentGoProfile")?.addEventListener("click", () => showPanel("profile"));
}
function stopComments() {
  commentsToken++;
  if (commentsUnsub) { try { commentsUnsub(); } catch {} commentsUnsub = null; }
  commentsTargetUid = null; commentsCache = []; commentsLoaded = false;
  commentsError = ""; openReactionPaletteFor = null;
}
// Normaliza una reacción: formato nuevo {emoji,name,photo} o viejo "emoji".
function reactionOf(value) {
  if (typeof value === "string") return { emoji: value, name: "", photo: "" };
  if (value && typeof value === "object")
    return { emoji: String(value.emoji || ""), name: String(value.name || ""),
      photo: safeImgSrc(value.photo) };
  return { emoji: "", name: "", photo: "" };
}
// Nombre/foto de quien reaccionó: lo guardado, o respaldo del top/autor/tú
// (reacciones viejas sin nombre/foto).
function reactionPerson(uid, reaction, comment, myUid) {
  let name = reaction.name, photo = reaction.photo;
  if (!name || !photo) {
    const row = (leaderboardCache || []).find((r) => r.uid === uid);
    if (row) { name = name || row.name || ""; photo = photo || safeImgSrc(row.photo); }
  }
  if ((!name || !photo) && comment && comment.uid === uid) {
    name = name || comment.name || ""; photo = photo || safeImgSrc(comment.photo);
  }
  if ((!name || !photo) && myUid && uid === myUid) {
    name = name || displayName(); photo = photo || safeImgSrc(profilePhotoUrl());
  }
  return { uid, name: name || "Jugador", photo: photo || "" };
}
function renderComments() {
  const list = $("commentsList");
  if (!list) return;
  const serverIds = new Set(commentsCache.map((c) => c.id));
  const pending = pendingCommentsForTarget(commentsTargetUid)
    .filter((x) => !serverIds.has(x.id))
    .map((x) => ({ id: x.id, uid: x.uid || storedCloudUid(), targetUid: x.targetUid,
      name: x.name, photo: x.photo, text: x.text, reactions: {},
      createdAtMs: Number(x.createdAtClient) || Date.now(),
      pendingStatus: x.status === "confirmed" ? "confirmed" : "pending" }));
  const combined = [...commentsCache, ...pending]
    .sort((a, b) => (Number(b.createdAtMs) || 0) - (Number(a.createdAtMs) || 0));
  if (!combined.length) {
    if (commentsError) {
      list.innerHTML = `<p class="empty">⚠️ ${esc(commentsError)}</p>`;
      return;
    }
    if (!commentsLoaded) {
      list.innerHTML = `<p class="empty">Cargando comentarios…</p>`;
      return;
    }
    list.innerHTML = `<p class="empty">Aún no hay comentarios en este perfil. ¡Sé el primero! 💬</p>`;
    return;
  }
  const myUid = storedCloudUid();
  const statusNote = commentsError
    ? `<p class="empty">⚠️ ${esc(commentsError)}</p>`
    : (!commentsLoaded ? `<p class="empty">Cargando comentarios…</p>` : "");
  // Cronológico: el más viejo arriba, el más nuevo abajo (como un chat).
  list.innerHTML = statusNote + [...combined].reverse().map((c) => {
    const placedHtml = reactionGroupsHtml(c.reactions, COMMENT_REACTIONS, c);
    const mine = myUid ? reactionOf((c.reactions || {})[myUid]).emoji : "";
    const paletteOpen = openReactionPaletteFor === c.id;
    const paletteHtml = paletteOpen
      ? `<div class="reaction-palette" role="group" aria-label="Elige tu reacción">` +
        COMMENT_REACTIONS.map((e) =>
          `<button type="button" class="reaction-btn${mine === e ? " mine" : ""}" data-react="${esc(c.id)}" data-emoji="${e}" aria-pressed="${mine === e}" title="${mine === e ? "Quitar tu reacción" : "Reaccionar con " + e}">${e}</button>`).join("") +
        `</div>` : "";
    const pendingNote = c.pendingStatus === "confirmed"
      ? `<span class="comment-time">✅ Publicado</span>`
      : c.pendingStatus === "pending"
        ? `<span class="comment-time">⏳ Guardado, subiendo…</span>` : "";
    return `<article class="comment" data-id="${esc(c.id)}">` +
      avatarHtml(safeImgSrc(c.photo), c.photoMeta) +
      `<div class="comment-main">` +
        `<div class="comment-head"><strong>${esc(c.name || "Jugador")}</strong>` +
        `<span class="comment-time">${esc(relativeTime(c.createdAtMs))}</span>` + pendingNote +
        ((!c.pendingStatus && (isMine || isAdmin())) ? `<button type="button" class="comment-delete" data-delete="${esc(c.id)}" aria-label="${isMine ? "Borrar mi comentario" : "Borrar comentario (admin)"}" title="${isMine ? "Borrar mi comentario" : "Borrar comentario (admin)"}">🗑️</button>` : "") +
        `</div>` +
        `<p class="comment-text">${esc(c.text || "")}</p>` +
        (c.pendingStatus ? "" :
          `<div class="reaction-row">` + placedHtml +
            `<button type="button" class="reaction-add" data-palette="${esc(c.id)}" aria-expanded="${paletteOpen}">${paletteOpen ? "✕ Cerrar" : "😊 Reaccionar"}</button>` +
          `</div>` + paletteHtml) +
      `</div></article>`;
  }).join("");
  list.querySelectorAll("[data-palette]").forEach((btn) =>
    btn.addEventListener("click", () => {
      openReactionPaletteFor = openReactionPaletteFor === btn.dataset.palette ? null : btn.dataset.palette;
      renderComments();
    }));
  list.querySelectorAll("[data-react]").forEach((btn) =>
    btn.addEventListener("click", () => toggleReaction(btn.dataset.react, btn.dataset.emoji)));
  list.querySelectorAll("[data-delete]").forEach((btn) =>
    btn.addEventListener("click", () => deleteComment(btn.dataset.delete)));
}
async function startComments(targetUid) {
  if (!targetUid) return;
  if (commentsTargetUid === targetUid && commentsUnsub) {
    renderComments();
    flushPendingComments({ quiet: true });
    return;
  }
  const token = ++commentsToken;
  if (commentsUnsub) { try { commentsUnsub(); } catch {} commentsUnsub = null; }
  commentsTargetUid = targetUid;
  commentsCache = []; commentsLoaded = false; commentsError = "";
  openReactionPaletteFor = null;
  renderComments();
  if (!window.RACHA_FIREBASE_CONFIG) {
    commentsError = "Los comentarios se activan al conectar Firebase.";
    renderComments();
    return;
  }
  try {
    const fb = await firebaseReady();
    if (!fb || token !== commentsToken) return;
    if (typeof fb.fsMod.onSnapshot !== "function" || typeof fb.fsMod.where !== "function") {
      commentsError = "No se pudieron cargar los comentarios.";
      renderComments();
      return;
    }
    // Solo where + limit (sin orderBy): no exige índice compuesto;
    // se ordena en el cliente por fecha. Límite amplio para que los
    // comentarios recientes de ese jugador no queden fuera por azar.
    const q = fb.fsMod.query(fb.fsMod.collection(fb.db, "comments"),
      fb.fsMod.where("targetUid", "==", targetUid), fb.fsMod.limit(500));
    commentsUnsub = fb.fsMod.onSnapshot(q, (snap) => {
      if (token !== commentsToken) return;
      // Si el snapshot ya trae un comentario en cola, la copia local sobra.
      removePendingComments(snap.docs.map((d) => d.id));
      commentsCache = snap.docs.map((d) => {
        let data;
        try { data = d.data({ serverTimestamps: "estimate" }); }
        catch { data = d.data(); }
        return { ...data, id: d.id,
          createdAtMs: data.createdAt?.toDate ? data.createdAt.toDate().getTime()
            : (Number(data.createdAt) || 0) };
      }).sort((a, b) => b.createdAtMs - a.createdAtMs).slice(0, 50);
      commentsLoaded = true; commentsError = "";
      renderComments();
    }, (err) => {
      console.warn("[Racha] comments onSnapshot", err);
      if (token !== commentsToken) return;
      commentsUnsub = null; // se reintenta al volver a abrir el perfil
      commentsError = "No se pudieron cargar los comentarios. Revisa tu conexión.";
      renderComments();
    });
    flushPendingComments({ quiet: true }); // abrir el perfil reintenta la cola
  } catch (err) {
    console.warn("[Racha] startComments", err);
    if (token !== commentsToken) return;
    commentsError = "No se pudieron cargar los comentarios.";
    renderComments();
  }
}
async function commentSession({ quiet = false } = {}) {
  if (!canComment()) {
    if (!quiet) {
      setCommentMsg("⚠️ Entra con Google o como invitado con nombre para participar.");
      showPanel("profile");
    }
    return null;
  }
  const session = await firebaseUser();
  if (!session?.user) {
    if (access === "google" && !googleNeedsReconnect) {
      googleNeedsReconnect = true; renderAuth();
    }
    if (!quiet) setCommentMsg(access === "google"
      ? "⚠️ Tu comentario quedó guardado: en Perfil toca «Reconectar Google» y se publicará automáticamente."
      : "⚠️ Tu comentario quedó guardado en este dispositivo y se publicará al recuperar conexión.");
    return null;
  }
  return session;
}
let commentFlushPromise = null;
function flushPendingComments(options = {}) {
  if (commentFlushPromise) {
    // Si se comentó mientras otro flush corría, encadena otro pase para que
    // la entrada nueva también se intente en esta misma acción.
    const again = () => flushPendingComments(options);
    return commentFlushPromise.then(again, again);
  }
  commentFlushPromise = flushPendingCommentsNow(options)
    .finally(() => { commentFlushPromise = null; });
  return commentFlushPromise;
}
async function flushPendingCommentsNow({ quiet = false, maxAttempts = 1 } = {}) {
  if (!window.RACHA_FIREBASE_CONFIG || !canComment()) return false;
  const mine = () => pendingCommentsQueue().filter((x) =>
    x.accountId === accountId() && x.status !== "confirmed");
  if (!mine().length) return true;
  const epoch = accountEpoch;
  const session = await commentSession({ quiet });
  if (!session || epoch !== accountEpoch) return false;
  const { fb, user } = session;
  let allOk = true;
  for (const queued of mine()) {
    if (epoch !== accountEpoch) return false;
    let entry = queued;
    let done = false;
    for (let attempt = 0; attempt < Math.max(1, maxAttempts) && !done; attempt++) {
      if (attempt > 0) await sleepMs([900, 2500, 5000][Math.min(attempt - 1, 2)]);
      try {
        const ref = fb.fsMod.doc(fb.db, "comments", entry.id);
        // Si un intento anterior sí creó el doc pero se perdió la respuesta,
        // no se reescribe (las reglas solo dejan actualizar reactions):
        // se comprueba y se marca confirmado con el mismo ID, sin duplicar.
        if ((Number(entry.attempts) || 0) > 0 && typeof fb.fsMod.getDoc === "function") {
          const prev = await fb.fsMod.getDoc(ref);
          if (prev.exists()) {
            const data = prev.data() || {};
            if (data.uid === user.uid && data.targetUid === entry.targetUid &&
                data.text === entry.text) {
              entry = updatePendingComment(entry.id, {
                uid: user.uid, status: "confirmed", confirmedAt: Date.now(),
                lastError: "" }) || entry;
              done = true;
              break;
            }
          }
        }
        entry = updatePendingComment(entry.id, {
          uid: user.uid, attempts: (Number(entry.attempts) || 0) + 1,
          lastAttemptAt: Date.now() }) || entry;
        const rawPhoto = entry.photo || profilePhotoUrl() || user.photoURL || "";
        // Payload cerrado según reglas de comments: solo estos campos.
        await fb.fsMod.setDoc(ref, {
          uid: user.uid,
          targetUid: String(entry.targetUid).slice(0, 128),
          name: String(entry.name || displayName()).slice(0, 24),
          photo: rawPhoto.length <= 409600 ? safeImgSrc(rawPhoto) : "",
          text: String(entry.text).slice(0, COMMENT_MAX),
          createdAt: fb.fsMod.serverTimestamp(),
          reactions: {}
        });
        entry = updatePendingComment(entry.id, {
          uid: user.uid, status: "confirmed", confirmedAt: Date.now(),
          lastError: "" }) || entry;
        done = true;
      } catch (err) {
        console.warn("[Racha] flushPendingComments", err);
        entry = updatePendingComment(entry.id, {
          lastError: String(err?.code || err?.message || "comment-error").slice(0, 120)
        }) || entry;
      }
    }
    if (!done) allOk = false;
    if (commentsTargetUid === entry.targetUid) renderComments();
  }
  return allOk;
}
async function sendComment() {
  if (commentSending || !commentsTargetUid) return;
  const input = $("commentInput");
  if (!input) return;
  const targetUid = commentsTargetUid;
  const text = input.value.trim().slice(0, COMMENT_MAX);
  if (!text) { setCommentMsg("⚠️ Escribe algo primero."); return; }
  if (!canComment()) {
    commentDraft = input.value; // el texto no se pierde al ir a Perfil
    setCommentMsg("⚠️ Entra con Google o como invitado con nombre para comentar.");
    showPanel("profile");
    return;
  }
  commentSending = true;
  const sendBtn = $("commentSend");
  if (sendBtn) { sendBtn.disabled = true; sendBtn.textContent = "Guardando…"; }
  try {
    const rawPhoto = profilePhotoUrl() || "";
    // Reusar la misma entrada si este texto ya estaba en cola para este
    // jugador: reintentar nunca crea un duplicado.
    const existing = pendingCommentsQueue().find((x) =>
      x.accountId === accountId() && x.targetUid === targetUid &&
      x.text === text && x.status !== "confirmed");
    const entry = upsertPendingComment(existing ? {
      ...existing, name: displayName().slice(0, 24),
      photo: rawPhoto.length <= 200000 ? safeImgSrc(rawPhoto) : existing.photo || ""
    } : {
      id: makeCommentId(), accountId: accountId(), uid: storedCloudUid(),
      targetUid, name: displayName().slice(0, 24),
      photo: rawPhoto.length <= 200000 ? safeImgSrc(rawPhoto) : "",
      text, createdAtClient: Date.now(), status: "pending",
      attempts: 0, lastAttemptAt: 0, lastError: ""
    });
    commentDraft = input.value;
    renderComments(); // se ve al instante como ⏳ Guardado, subiendo…
    setCommentMsg("⏳ Guardando tu comentario…");
    await flushPendingComments({ maxAttempts: 3 });
    const saved = pendingCommentsQueue().find((x) => x.id === entry.id);
    const inSnapshot = commentsCache.some((c) => c.id === entry.id);
    if (saved?.status === "confirmed" || inSnapshot) {
      if (commentsTargetUid === targetUid) {
        const currentInput = $("commentInput");
        if (currentInput && currentInput.value.trim() === text) currentInput.value = "";
        if (commentDraft.trim() === text) commentDraft = "";
        const count = $("commentCount");
        if (count) count.textContent = `0/${COMMENT_MAX}`;
        setCommentMsg("✅ Comentario publicado.");
        renderComments();
      }
    } else if (commentsTargetUid === targetUid) {
      // Falla clara y texto conservado en la caja y en la cola persistente.
      commentDraft = input.value;
      setCommentMsg(access === "google" && googleNeedsReconnect
        ? "⚠️ Comentario guardado en este dispositivo: toca «Reconectar Google» en Perfil y se publicará solo. Tu texto no se perdió."
        : "⚠️ No se pudo publicar todavía: quedó guardado en este dispositivo y se reintentará automáticamente. Tu texto no se perdió.");
      renderComments();
    }
  } catch (err) {
    console.warn("[Racha] sendComment", err);
    if (commentsTargetUid === targetUid) {
      commentDraft = input.value;
      setCommentMsg("⚠️ No se pudo publicar todavía: quedó guardado en este dispositivo y se reintentará automáticamente. Tu texto no se perdió.");
      renderComments();
    }
  } finally {
    commentSending = false;
    const btn = $("commentSend");
    if (btn) { btn.disabled = false; btn.textContent = "Comentar"; }
  }
}
async function toggleReaction(commentId, emoji) {
  if (!COMMENT_REACTIONS.includes(emoji)) return;
  let target = null, prevReactions = null;
  try {
    const session = await commentSession();
    if (!session) return;
    const { fb, user } = session;
    const comment = target = commentsCache.find((c) => c.id === commentId);
    const current = reactionOf(comment?.reactions?.[user.uid]).emoji;
    prevReactions = comment ? { ...(comment.reactions || {}) } : null;
    const rawPhoto = profilePhotoUrl() || user.photoURL || "";
    const myReaction = { emoji, name: displayName().slice(0, 24),
      photo: rawPhoto.length <= 200000 ? safeImgSrc(rawPhoto) : "" };
    // Optimista: se marca al instante; onSnapshot confirma el conteo real.
    if (comment) {
      comment.reactions = { ...(comment.reactions || {}) };
      if (current === emoji) delete comment.reactions[user.uid];
      else comment.reactions[user.uid] = myReaction;
      openReactionPaletteFor = null;
      renderComments();
    }
    await fb.fsMod.updateDoc(fb.fsMod.doc(fb.db, "comments", commentId), {
      ["reactions." + user.uid]: current === emoji ? fb.fsMod.deleteField() : myReaction
    });
    setCommentMsg("");
  } catch (err) {
    console.warn("[Racha] toggleReaction", err);
    if (target && prevReactions) target.reactions = prevReactions;
    setCommentMsg("⚠️ No se pudo guardar tu reacción.");
    renderComments();
  }
}
async function deleteComment(commentId) {
  try {
    const session = await commentSession();
    if (!session) return;
    const { fb, user } = session;
    const comment = commentsCache.find((c) => c.id === commentId);
    if (!comment || (comment.uid !== user.uid && !isAdmin())) return; // el tuyo, o cualquiera si eres admin
    if (!confirm(comment.uid === user.uid
      ? "¿Borrar tu comentario?"
      : `🛡️ Admin: ¿borrar el comentario de ${comment.name || "este jugador"}?`)) return;
    await fb.fsMod.deleteDoc(fb.fsMod.doc(fb.db, "comments", commentId));
    toast("🗑️ Comentario borrado");
  } catch (err) {
    console.warn("[Racha] deleteComment", err);
    setCommentMsg("⚠️ No se pudo borrar tu comentario.");
  }
}
/* ---------- Feedback para SoyMr (Firestore) ----------
   Colección feedback: {uid, name, text, createdAt}. Lo pueden enviar
   cuentas de Google e invitados con nombre; el aviso por correo a
   SoyMr lo procesa el motor de avisos aparte. */
const FEEDBACK_MAX = 500;
let feedbackSending = false;
function renderFeedbackComposer() {
  const composer = $("feedbackComposer"), invite = $("feedbackInvite");
  if (!composer || !invite) return;
  const ok = canComment(); // Google, o invitado con nombre
  composer.classList.toggle("hidden", !ok);
  invite.classList.toggle("hidden", ok);
}
async function sendFeedback() {
  if (feedbackSending) return;
  const input = $("feedbackInput"), msg = $("feedbackMsg");
  const text = input.value.trim().slice(0, FEEDBACK_MAX);
  if (!canComment()) {
    msg.textContent = "⚠️ Entra con Google o como invitado con nombre para enviar feedback.";
    return;
  }
  if (!text) { msg.textContent = "⚠️ Escribe algo primero."; return; }
  feedbackSending = true;
  $("feedbackSend").disabled = true;
  try {
    const session = await firebaseUser();
    if (!session?.user) {
      msg.textContent = access === "google"
        ? "⚠️ Toca «Reconectar Google» para enviar tu feedback."
        : "⚠️ No se pudo conectar. Revisa tu internet e inténtalo de nuevo.";
      return;
    }
    const { fb, user } = session;
    await fb.fsMod.addDoc(fb.fsMod.collection(fb.db, "feedback"), {
      uid: user.uid, name: String(displayName() || "").slice(0, 24), text,
      createdAt: fb.fsMod.serverTimestamp()
    });
    input.value = "";
    $("feedbackCount").textContent = `0/${FEEDBACK_MAX}`;
    msg.textContent = "¡Gracias! Tu feedback le llega a SoyMr 📬";
  } catch (err) {
    console.warn("[Racha] sendFeedback", err);
    msg.textContent = "⚠️ No se pudo enviar tu feedback. Inténtalo de nuevo.";
  } finally {
    feedbackSending = false;
    $("feedbackSend").disabled = false;
  }
}
$("feedbackSend").addEventListener("click", sendFeedback);
$("feedbackInput").addEventListener("input", () => {
  $("feedbackCount").textContent = `${$("feedbackInput").value.length}/${FEEDBACK_MAX}`;
});
$("feedbackInput").addEventListener("keydown", (e) => {
  // Enter envía el feedback; Shift+Enter deja salto de línea.
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); sendFeedback(); }
});

/* ---------- Panel Admin (solo la cuenta de Jaret) ----------
   Lee leaderboard (pública) y users (progreso completo). Si las reglas de
   Firestore aún no dejan al admin leer users, degrada a leaderboard con aviso. */
let adminPlayers = [], adminLoaded = false, adminNote = "", selectedAdminUid = null;
let adminLiveUnsubs = [], adminLiveStarting = false;
let adminLiveLb = null, adminLiveUs = null; // Map uid -> data, en vivo
function stopAdminLive() {
  adminLiveUnsubs.forEach((u) => { try { u && u(); } catch {} });
  adminLiveUnsubs = []; adminLiveLb = null; adminLiveUs = null;
}
function clearAdminData() {
  stopAdminLive();
  adminPlayers = []; adminLoaded = false; adminNote = ""; selectedAdminUid = null;
  const list = $("adminList"), detail = $("adminDetail"), note = $("adminNote");
  const active = $("adminActive");
  if (active) active.innerHTML = "";
  if (list) list.innerHTML = "";
  if (detail) { detail.classList.add("hidden"); detail.innerHTML = ""; }
  if (note) note.textContent = "";
  const summary = $("adminSummary");
  if (summary) summary.textContent = "Jugadores que ya jugaron";
}
function closeAdminDetail() {
  const card = $("adminDetail");
  if (!card) return;
  const sheet = document.querySelector(".sheet");
  const scrollTop = sheet ? sheet.scrollTop : 0;
  card.classList.add("hidden"); card.innerHTML = "";
  selectedAdminUid = null;
  document.querySelectorAll(".admin-row").forEach(row => {
    row.classList.remove("selected"); row.setAttribute("aria-expanded", "false");
  });
  if (sheet) sheet.scrollTop = scrollTop;
}
const tsOf = (v) => !v ? 0 : (typeof v === "number" ? v :
  (v.toDate ? v.toDate().getTime() : (v.seconds ? v.seconds * 1000 : 0)));
const fmtDate = (ts) => ts ? new Date(ts).toLocaleString("es-MX",
  { day:"numeric", month:"short", year:"numeric", hour:"numeric", minute:"2-digit" }) : "—";
function normalizePlayer(uid, lb, us) {
  const prog = (us && us.progress) || {};
  const num = (...vals) => Math.max(0, ...vals.map(v => Number(v) || 0));
  return {
    uid,
    name: (us && (us.displayName || us.name)) || (lb && (lb.displayName || lb.name)) || "Jugador",
    photo: (us && (us.customPhoto || us.photo)) || (lb && lb.photo) || "",
    photoMeta: (us && us.photoMeta) || (lb && lb.photoMeta) || null,
    banner: (us && us.banner) || (lb && lb.banner) || "",
    bannerMeta: (us && us.bannerMeta) || (lb && lb.bannerMeta) || null,
    emailHash: (us && us.emailHash) || "",
    guestName: (us && us.guestName) || "",
    accountType: (us && us.accountType) || (lb && lb.accountType) ||
      ((us && us.emailHash) ? "google" : ((lb && lb.photo) ? "google" : "guest")),
    best: num(prog.best, lb && lb.best),
    streak: num(prog.bestStreak, lb && lb.streak),
    level: Math.max(1, num(prog.bestLevel, lb && lb.level)),
    games: num(prog.games, lb && lb.games),
    coins: (us && prog.coins != null) ? Number(prog.coins) || 0 : null,
    lastPlayed: Math.max(tsOf(prog.lastPlayed), tsOf(lb && lb.lastPlayed)),
    updatedAt: Math.max(tsOf(us && us.updatedAt), tsOf(lb && lb.updatedAt)),
    hasCloud: !!us,
    hasLeaderboard: !!lb
  };
}
// Fusiona users + leaderboard por identidad, sin duplicados ni mezclas:
// misma cuenta Google (emailHash) o mismo invitado (guestName) con uids
// anónimos viejos cuentan una sola vez, con sus mejores marcas. Dos
// cuentas distintas con el mismo nombre visible quedan separadas.
function buildAdminPlayers(byUid) {
  const groups = new Map();
  for (const [uid, v] of byUid.entries()) {
    const isPlayer = v.lb || (v.us && (v.us.progress || v.us.accountType ||
      v.us.emailHash || v.us.guestName));
    if (!isPlayer) continue;
    const guestKey = normIdentity((v.us && v.us.guestName) || (v.lb && v.lb.guestName));
    const key = (v.us && v.us.emailHash) ? "google:" + v.us.emailHash
      : (guestKey && (!v.us || v.us.accountType !== "google") &&
         (!v.lb || v.lb.accountType !== "google")) ? "guest:" + guestKey
      : "uid:" + uid;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(normalizePlayer(uid, v.lb, v.us));
  }
  return [...groups.values()].map((list) => {
    const primary = [...list].sort((a, b) =>
      b.best - a.best || b.updatedAt - a.updatedAt)[0];
    const maxOf = (field) => Math.max(...list.map((x) => Number(x[field]) || 0));
    const firstOf = (field) => (list.find((x) => x[field]) || {})[field] || primary[field];
    return { ...primary,
      photo: primary.photo || firstOf("photo"),
      banner: primary.banner || firstOf("banner"),
      best: maxOf("best"), streak: maxOf("streak"),
      level: Math.max(1, maxOf("level")), games: maxOf("games"),
      coins: primary.coins != null ? primary.coins
        : (list.find((x) => x.coins != null) || {}).coins ?? null,
      lastPlayed: maxOf("lastPlayed"), updatedAt: maxOf("updatedAt"),
      hasCloud: list.some((x) => x.hasCloud),
      hasLeaderboard: list.some((x) => x.hasLeaderboard) };
  });
}
function applyAdminLive() {
  if (!isAdmin() || (!adminLiveLb && !adminLiveUs)) return;
  const byUid = new Map();
  (adminLiveLb || new Map()).forEach((lb, uid) => byUid.set(uid, { lb, us: null }));
  (adminLiveUs || new Map()).forEach((us, uid) => {
    const cur = byUid.get(uid) || { lb: null, us: null };
    cur.us = us; byUid.set(uid, cur);
  });
  adminPlayers = buildAdminPlayers(byUid);
  adminLoaded = true;
  // Cada usuario nuevo que se crea (users) o suma puntos (leaderboard)
  // aparece solo en la lista, sin recargar ni tocar «Actualizar».
  if (!$("panel-admin").classList.contains("hidden")) drawAdminList();
}
async function startAdminLive() {
  if (!isAdmin() || adminLiveUnsubs.length || adminLiveStarting ||
      !window.RACHA_FIREBASE_CONFIG) return;
  adminLiveStarting = true;
  try {
    const fb = await firebaseReady();
    if (!fb || typeof fb.fsMod.onSnapshot !== "function" || !isAdmin()) return;
    const snapMap = (snap) => new Map(snap.docs.map((d) => {
      let data;
      try { data = d.data({ serverTimestamps: "estimate" }); }
      catch { data = d.data(); }
      return [d.id, data];
    }));
    adminLiveUnsubs.push(fb.fsMod.onSnapshot(
      fb.fsMod.collection(fb.db, "leaderboard"),
      (snap) => { adminLiveLb = snapMap(snap); applyAdminLive(); },
      (err) => { console.warn("[Racha] admin leaderboard onSnapshot", err); }));
    adminLiveUnsubs.push(fb.fsMod.onSnapshot(
      fb.fsMod.collection(fb.db, "users"),
      (snap) => { adminLiveUs = snapMap(snap); adminNote = ""; applyAdminLive(); },
      (err) => {
        console.warn("[Racha] admin users onSnapshot", err);
        adminNote = "ℹ️ Aún no puedo leer la colección users (permisos de Firestore): " +
          "muestro los datos del top global.";
        applyAdminLive();
      }));
  } catch (err) {
    console.warn("[Racha] startAdminLive", err);
  } finally {
    adminLiveStarting = false;
  }
}
async function renderAdmin(force = false) {
  if (!isAdmin()) return;
  const list = $("adminList"), note = $("adminNote");
  if (!window.RACHA_FIREBASE_CONFIG) {
    note.textContent = "⚠️ Firebase no está conectado en config.js.";
    list.innerHTML = ""; return;
  }
  // Sin caché vieja: cada vez que se abre Admin se lee fresco (y la
  // escucha en vivo lo mantiene al día con usuarios nuevos).
  if (!adminLoaded) note.textContent = "Cargando jugadores…";
  startPresenceLive(); // 🟢 Activos ahora, en vivo
  renderAdminActive();
  startAdminLive();
  try {
    const fb = await firebaseReady();
    const byUid = new Map();
    const lbSnap = await fb.fsMod.getDocs(fb.fsMod.collection(fb.db, "leaderboard"));
    lbSnap.docs.forEach(d => byUid.set(d.id, { lb: d.data(), us: null }));
    adminNote = "";
    try {
      const usSnap = await fb.fsMod.getDocs(fb.fsMod.collection(fb.db, "users"));
      usSnap.docs.forEach(d => {
        const cur = byUid.get(d.id) || { lb: null, us: null };
        cur.us = d.data(); byUid.set(d.id, cur);
      });
    } catch (err) {
      console.warn("[Racha] renderAdmin users", err);
      // Sin permiso para leer users todavía: se muestra leaderboard y se avisa.
      adminNote = "ℹ️ Aún no puedo leer la colección users (permisos de Firestore): " +
        "muestro los datos del top global. Al dar permiso de lectura al admin, " +
        "aquí aparecerán también monedas y progreso completo.";
    }
    // Todos los usuarios creados (users, aunque no jueguen) + todos los
    // que ya sumaron puntos (leaderboard), fusionados sin duplicados.
    adminPlayers = buildAdminPlayers(byUid);
    adminLoaded = true;
    drawAdminList();
  } catch (err) {
    console.warn("[Racha] renderAdmin", err);
    note.textContent = "⚠️ No se pudieron cargar los jugadores. Revisa tu conexión e inicia sesión de nuevo con Google si hace falta.";
    list.innerHTML = "";
  }
}
function drawAdminList() {
  if (!isAdmin()) return;
  renderAdminActive();
  const q = ($("adminSearch").value || "").trim().toLowerCase();
  const sort = $("adminSort").value;
  const key = { best: p => p.best, games: p => p.games, recent: p => Math.max(p.lastPlayed, p.updatedAt),
                level: p => p.level, coins: p => p.coins || 0 }[sort] || (p => p.best);
  const rows = adminPlayers
    .filter(p => !q || p.name.toLowerCase().includes(q) || 
                 p.guestName.toLowerCase().includes(q))
    .sort((a, b) => key(b) - key(a) ||
      String(a.name).localeCompare(String(b.name)));
  const google = adminPlayers.filter(p => p.accountType === "google").length;
  $("adminSummary").textContent =
    `${adminPlayers.length} jugadores · ${google} con Google · ${adminPlayers.length - google} invitados`;
  $("adminNote").textContent = adminNote;
  $("adminList").innerHTML = rows.length ? rows.map(p =>
    `<button type="button" class="admin-row${p.uid === selectedAdminUid ? " selected" : ""}" data-uid="${esc(p.uid)}" aria-expanded="${p.uid === selectedAdminUid}">` +
    avatarHtml(p.photo, p.photoMeta) +
    `<span class="admin-meta"><strong>${esc(p.name)}${p.emailHash === ADMIN_EMAIL_HASH ? " 🛡️" : ""}</strong>` +
    `<small>${p.accountType === "google" ? "🔵 Google" : "👤 Invitado"} · 🎮 ${p.games} · Nv. máx. ${p.level}` +
    `${p.coins != null ? ` · 🪙 ${p.coins}` : ""} · 🕐 ${fmtDate(p.lastPlayed || p.updatedAt)}</small></span>` +
    `<b>${p.best} pts</b></button>`).join("")
    : `<p class="empty">Ningún jugador coincide con la búsqueda.</p>`;
  $("adminList").querySelectorAll(".admin-row").forEach(row =>
    row.addEventListener("click", () =>
      showAdminDetail(adminPlayers.find(p => p.uid === row.dataset.uid))));
}
function showAdminDetail(p) {
  if (!p) return;
  if (selectedAdminUid === p.uid && !$("adminDetail").classList.contains("hidden")) {
    closeAdminDetail(); // volver a tocar al mismo jugador cierra el detalle
    return;
  }
  selectedAdminUid = p.uid;
  const card = $("adminDetail");
  card.innerHTML =
    `<button type="button" class="player-close" aria-label="Cerrar detalle">✕</button>` +
    bannerHtml(p.banner, p.bannerMeta) +
    `<div class="player-head">${avatarHtml(p.photo, p.photoMeta)}` +
    `<div class="player-meta"><div class="player-name-row"><strong>${esc(p.name)}</strong>${p.emailHash === ADMIN_EMAIL_HASH ? `<span class="admin-badge">🛡️ Admin</span>` : ""}</div>` +
    `<div class="admin-sub">${p.accountType === "google" ? "🔵 Cuenta Google" : "👤 Invitado"}` +
    `${p.accountType === "google" ? " · correo protegido 🔒" : ""}${p.guestName ? ` · usuario: ${esc(p.guestName)}` : ""}</div></div></div>` +
    `<div class="profile-stats">` +
    `<div><span>🏆 Récord</span><b>${p.best} pts</b></div>` +
    `<div><span>🔥 Mejor racha</span><b>${p.streak}</b></div>` +
    `<div><span>⬆️ Nivel máximo</span><b>Nv. ${p.level}</b></div>` +
    `<div><span>🎮 Partidas</span><b>${p.games}</b></div>` +
    `<div><span>🪙 Monedas</span><b>${p.coins != null ? p.coins : "—"}</b></div>` +
    `<div><span>☁️ Progreso en nube</span><b>${p.hasCloud ? "Sí" : "Solo top"}</b></div>` +
    `<div><span>🕐 Última vez que jugó</span><b>${fmtDate(p.lastPlayed)}</b></div>` +
    `<div><span>🔄 Última sincronización</span><b>${fmtDate(p.updatedAt)}</b></div>` +
    `</div><div class="admin-uid">ID: ${esc(p.uid)}</div>` +
    `<div class="admin-actions">` +
    `<button type="button" class="admin-action" data-admin-action="reset">♻️ Reiniciar marca</button>` +
    (p.hasLeaderboard
      ? `<button type="button" class="admin-action danger" data-admin-action="remove-top">🚫 Quitar del top</button>`
      : `<button type="button" class="admin-action danger" disabled title="Este jugador no está en el top">🚫 Quitar del top</button>`) +
    `</div><p class="admin-action-note" role="status"></p>`;
  card.classList.remove("hidden");
  card.querySelector(".player-close").addEventListener("click", closeAdminDetail);
  card.querySelectorAll("[data-admin-action]").forEach(btn =>
    btn.addEventListener("click", () => adminPlayerAction(p, btn.dataset.adminAction, btn)));
  document.querySelectorAll(".admin-row").forEach(row => {
    const active = row.dataset.uid === p.uid;
    row.classList.toggle("selected", active);
    row.setAttribute("aria-expanded", String(active));
  });
}
async function adminPlayerAction(p, action, btn) {
  if (!isAdmin() || !p) return;
  const isSelf = p.uid === storedCloudUid();
  const selfNote = isSelf ? "\n\n⚠️ Es tu propia cuenta: tu progreso local puede volver a subir tu marca al sincronizar." : "";
  const msg = action === "reset"
    ? `🛡️ ¿Reiniciar la marca de ${p.name}?\n\nSu récord, mejor racha, nivel máximo y partidas quedarán en 0 en el top y en su progreso en la nube. Su cuenta, nombre, foto y banner se conservan.` + selfNote
    : `🛡️ ¿Quitar a ${p.name} del top global?\n\nSe borra su marca de la tabla. Su cuenta y su progreso en la nube se conservan, y puede volver al top si juega y sincroniza de nuevo.` + selfNote;
  if (!confirm(msg)) return;
  const card = $("adminDetail");
  const note = card.querySelector(".admin-action-note");
  const buttons = [...card.querySelectorAll("[data-admin-action]")];
  buttons.forEach(b => { b.disabled = true; });
  if (note) note.textContent = "Aplicando…";
  try {
    const session = await firebaseUser();
    if (!session?.user) throw new Error("sin sesión");
    const { fb } = session;
    if (action === "reset") {
      if (p.hasLeaderboard) {
        await fb.fsMod.updateDoc(fb.fsMod.doc(fb.db, "leaderboard", p.uid), {
          best: 0, streak: 0, level: 1, games: 0,
          updatedAt: fb.fsMod.serverTimestamp()
        });
      }
      if (p.hasCloud) {
        await fb.fsMod.updateDoc(fb.fsMod.doc(fb.db, "users", p.uid), {
          "progress.best": 0, "progress.bestStreak": 0,
          "progress.bestLevel": 0, "progress.games": 0,
          "progress.updatedAt": Date.now(),
          updatedAt: fb.fsMod.serverTimestamp()
        });
      }
      toast(`♻️ Marca de ${p.name} reiniciada`);
    } else {
      await fb.fsMod.deleteDoc(fb.fsMod.doc(fb.db, "leaderboard", p.uid));
      toast(`🚫 ${p.name} ya no está en el top`);
    }
    selectedAdminUid = null;
    await renderAdmin(true); // recarga la lista con los datos nuevos
    renderLeaderboard();
  } catch (err) {
    console.warn("[Racha] adminPlayerAction", err);
    if (note) note.textContent = "⚠️ No se pudo aplicar. Revisa tu conexión y los permisos de Firestore del admin.";
    buttons.forEach(b => { b.disabled = false; });
  }
}
$("adminSearch").addEventListener("input", drawAdminList);
$("adminSort").addEventListener("change", drawAdminList);
$("adminRefresh").addEventListener("click", () => renderAdmin(true));

/* ---------- Manual de juegos ---------- */
const MANUAL_GENERAL = [
  { icon:"💀", name:"Hardcore", how:"Modo en Inicio: UNA sola vida. Si pierdes, perdiste: fin de partida al primer error o tiempo agotado. Empiezas directo en nivel 6, con retos difíciles y cerebrales frecuentes desde el inicio, tiempo base súper corto (3.5s bajando hasta 1.8s) y SIN ventajas (nada de Apoyo, +3s ni Saltar).",
    win:"Cada acierto paga el doble de puntos, con combo x1 a x5. Tu mejor marca va a su propio 💀 Top Hardcore: en 🌎 Top global cambia con el selector «🌎 General | 💀 Hardcore». Tu fila aparece siempre y la marca se sube con reintentos si falla la conexión, igual que la general.",
    controls:"Botón «💀 Hardcore» en Inicio. Móvil y PC igual que el modo normal; la pausa congela el reto. Al terminar, «🔁 Otra vez» repite Hardcore." },
  { icon:"⚡", name:"Contrarreloj 60s", how:"Modo nuevo en Inicio: 60 segundos de retos seguidos, sin vidas. Fallar solo corta tu combo; el reloj global manda y se ve arriba ⏱️.",
    win:"Sumas puntos por acierto con combo (x1 a x5). Al acabarse el tiempo ves tu resultado y tu mejor marca contrarreloj queda guardada en tu cuenta, separada del récord normal.",
    controls:"Botón «⚡ Contrarreloj 60s» en Inicio. Móvil y PC igual que el modo normal; la pausa congela también la cuenta atrás." },
  { icon:"🎯", name:"Objetivo y vidas", how:"Sobrevive al feed infinito de retos cortos. Empiezas con 3 vidas: cada error o tiempo agotado te quita una. Cada 3 niveles recuperas una vida si te falta.",
    win:"Ganas puntos por reto + bonus por rapidez, multiplicados por tu combo. Al perder las 3 vidas termina la partida y tu récord queda guardado en tu cuenta.",
    controls:"Móvil: toca y desliza. PC: ratón, Espacio/Enter para empezar, P para pausa, 1–4 para opciones, WASD y flechas." },
  { icon:"🔥", name:"Racha, combo y niveles", how:"Cada acierto suma racha. El combo sube cada 5 aciertos seguidos (x1 hasta x5) y multiplica los puntos. Cada 5 aciertos subes de nivel.",
    win:"Al subir de nivel el tiempo base baja (de 7.2s hasta 2.8s), los retos se hacen más difíciles y se desbloquean retos cerebrales en los niveles 2, 3 y 4.",
    controls:"La barra superior muestra nivel, XP, racha, récord y el tiempo base ⚡ de cada reto." },
  { icon:"🪙", name:"Monedas y botones laterales", how:"Ganas monedas al acertar (más cada 5 de racha). Los botones de la derecha te ayudan durante el reto.",
    win:"❤️ Apoyo: gratis, cada 10 corazones +8🪙 y +2s. ⏳ +3s por 20🪙. ⏭️ Saltar 15🪙: pasa el reto sin perder vida.",
    controls:"🔒 Las ventajas se desbloquean al llegar al nivel 5 de la partida. Se tocan con el dedo o clic, durante un reto activo y si tienes monedas suficientes." },
  { icon:"👤", name:"Tu cuenta y el top global", how:"Con Google o como invitado con nombre, tu cuenta se registra en la nube en cuanto entras (aunque aún no juegues) y tu progreso (récord, racha, nivel, partidas, monedas e historial) se guarda separado por usuario, en este navegador y en la nube.",
    win:"En cuanto sumas tus primeros puntos apareces en el 🌎 Top global (selector «🌎 General | 💀 Hardcore» para ver cada tabla) y tu marca se actualiza en vivo al seguir sumando; manda quien tenga más puntos: cada fila muestra el banner del jugador, su foto y nombre, las reacciones que le han puesto y sus puntos; si ese jugador está activo ahora verás solo un punto verde chico junto a su nombre (pulsante si está jugando) y las reacciones van en chips mini de emoji y foto, con los nombres al tocarlos. Si se va la conexión, tu marca queda guardada en este dispositivo y se reintenta subir sola al volver internet, recargar o abrir el Top. Toca un jugador (en PC también con clic derecho) para ver su perfil completo (récord, racha, nivel, partidas, monedas, última vez y reacciones) y ciérralo con la ✕ o tocando su fila otra vez.",
    controls:"Si cambias de cuenta, cada quien ve solo su propio progreso. En 👤 Perfil puedes cambiar tu nombre visible, subir foto o GIF (animado hasta 250 KB) y tu 🖼️ banner (imagen o GIF animado hasta 300 KB, ajustable arrastrando y con zoom); el banner se ve de fondo en tu fila del top, en tu perfil y en tu tarjeta, sin afectar tu progreso. Con 😊 reaccionas a cualquier jugador del top (una reacción por usuario, la tuya en dorado; toca la misma otra vez para quitarla)." },
  { icon:"💬", name:"Comentarios y reacciones", how:"Cada jugador tiene sus comentarios dentro de su perfil en el 🌎 Top global (toca su fila; en PC también con clic derecho): se actualizan en vivo y cada comentario muestra la foto y el nombre de quien lo escribió.",
    win:"Comenta en el perfil de ese jugador con Google o como invitado con nombre (máx. 280 caracteres): Enter envía y Shift+Enter hace salto de línea. Verás «⏳ Guardado, subiendo…» y luego «✅ Publicado»; si falla la conexión, el texto queda guardado en este dispositivo y se reintenta solo sin duplicarse. Borra tu propio comentario con 🗑️ cuando quieras.",
    controls:"En cada comentario y en cada jugador solo se ven las reacciones ya puestas, con la foto y el nombre de quien las puso. Toca 😊 para abrir la paleta (❤️ 🔥 👏 😂 😮 😢 😡 👍 👎 🎉 💯 🤯 🫡 👀), elige una y toca la misma otra vez para quitarla. Solo una reacción por usuario; la tuya queda marcada en dorado." },
  { icon:"📬", name:"Feedback para SoyMr", how:"En 👤 Perfil, debajo de tu banner, está la sección 💬 Feedback: cuéntale a SoyMr qué te gustó, qué falló o qué juego quieres ver.",
    win:"Envía con Google o como invitado con nombre (máx. 500 caracteres): Enter envía y Shift+Enter hace salto de línea. Tu mensaje le llega a SoyMr para tomarlo en cuenta.",
    controls:"Escribe en la caja y toca «Enviar feedback». Sin sesión o sin nombre de invitado, primero entra a tu cuenta." },
  { icon:"🛡️", name:"Admin (solo Jaret)", how:"La pestaña 🛡️ Admin solo aparece en la cuenta del admin. Ahí aparecen todos los usuarios que se crean (Google e invitados con nombre), desde que entran aunque aún no jueguen, con su progreso completo y sin correos; la lista se actualiza sola cuando alguien nuevo se registra o suma puntos. Arriba, «🟢 Activos ahora» muestra en vivo quién está jugando y quién está en el menú, con su foto, nombre y hace cuánto se le vio.",
    win:"Al tocar un jugador, el admin puede ♻️ Reiniciar su marca (récord, racha, nivel y partidas en 0) o 🚫 Quitarlo del top, siempre con confirmación antes. También puede borrar cualquier comentario de un perfil con 🗑️.",
    controls:"Solo la cuenta admin ve estas opciones; para los demás jugadores no existen." }
];
const MANUAL_GAMES = [
  { id:"tap", icon:"👆", name:"Toca el orbe", how:"Toca el orbe de fuego las veces que indica el contador. Cada toque lo mueve a otro lugar.", win:"Ganas al completar los toques. Pierdes si se acaba el tiempo.", controls:"Dedo o clic sobre el orbe." },
  { id:"swipe", icon:"↔️", name:"Desliza", how:"Desliza en la dirección que pide la flecha: arriba, abajo, izquierda o derecha.", win:"Ganas con la dirección correcta. Pierdes si deslizas hacia otro lado o se acaba el tiempo.", controls:"Móvil: desliza sobre la tarjeta. PC: flechas o WASD." },
  { id:"color", icon:"🎨", name:"Color (Stroop)", how:"La palabra dice un color pero está escrita con otra tinta. Elige el COLOR de la tinta, no lo que dice la palabra.", win:"Ganas si eliges el color de la tinta. Pierdes si eliges el texto.", controls:"Toca la opción o pulsa 1–4." },
  { id:"math", icon:"🧮", name:"Cálculo", how:"Resuelve la operación (suma, resta o multiplicación) y elige el resultado correcto.", win:"Ganas con el resultado exacto. Pierdes con otro número o sin tiempo.", controls:"Toca la opción o pulsa 1–4." },
  { id:"odd", icon:"🔍", name:"Encuentra el diferente", how:"Entre muchos emojis iguales hay uno distinto. Encuéntralo y tócalo.", win:"Ganas al tocar el diferente. Pierdes si tocas uno de los iguales.", controls:"Dedo o clic." },
  { id:"timing", icon:"🎯", name:"Precisión", how:"Un marcador se mueve de un lado a otro. Detenlo justo dentro de la zona verde.", win:"Ganas si queda en la zona verde. Pierdes si queda fuera.", controls:"Botón ¡AHORA! o Espacio. A más nivel, zona más chica y marcador más rápido." },
  { id:"memory", icon:"🧠", name:"Memoria", how:"Mira la secuencia de emojis que se ilumina y luego repítela en el mismo orden tocando los botones.", win:"Ganas al repetirla completa. Pierdes si tocas uno fuera de orden.", controls:"Dedo o clic en los 4 botones." },
  { id:"hold", icon:"✊", name:"Aguanta", how:"Mantén presionado para cargar la barra y suelta justo cuando la carga esté en la zona verde.", win:"Ganas si sueltas dentro de la zona. Pierdes si sueltas antes, te pasas o llega al 100%.", controls:"Mantén dedo/clic o Espacio, y suelta a tiempo." },
  { id:"reaction", icon:"⚡", name:"Reacción", how:"Espera sin tocar. Cuando la señal se ponga verde y diga ¡TOCA!, toca lo más rápido que puedas.", win:"Ganas al tocar tras la señal (más puntos si reaccionas en menos de 350 ms). Pierdes si te adelantas.", controls:"Dedo, clic o Espacio." },
  { id:"order", icon:"🔢", name:"Ordena", how:"Toca los números de menor a mayor, en orden. Ojo: en niveles altos hay números negativos.", win:"Ganas al tocarlos todos en orden. Pierdes si tocas uno que no sigue.", controls:"Dedo o clic." },
  { id:"truefalse", icon:"✅", name:"Verdad o mentira", how:"Lee la afirmación (una cuenta, una comparación o un dato) y decide si es verdadera o falsa.", win:"Ganas si aciertas. Pierdes si eliges lo contrario.", controls:"Toca Verdadero/Falso o pulsa 1–2." },
  { id:"pair", icon:"🃏", name:"Pareja", how:"Entre los emojis hay exactamente dos iguales. Encuentra la pareja y toca ambas.", win:"Ganas al tocar las dos idénticas. Pierdes si tocas una sin pareja.", controls:"Dedo o clic." },
  { id:"rhythm", icon:"🥁", name:"Ritmo", how:"Escucha y cuenta los golpes del tambor. Después repite el mismo número de golpes tocando el botón.", win:"Ganas al completar los golpes. Pierdes si se acaba el tiempo (no puedes pasarte: al llegar al número, ganas).", controls:"Botón TOCA EL RITMO o Espacio. Sube el volumen 🔊." },
  { id:"safe", icon:"💣", name:"Esquiva", how:"La cuadrícula está llena de bombas y solo hay una zona segura verde. Tócala.", win:"Ganas al tocar la zona segura. Pierdes si tocas una bomba.", controls:"Dedo o clic. Es rápido: busca el verde." },
  { id:"word", icon:"🔤", name:"Palabra", how:"A la palabra le falta una letra (el emoji te ayuda). Elige la letra que la completa.", win:"Ganas con la letra correcta. Pierdes con otra.", controls:"Toca la opción o pulsa 1–3." },
  { id:"exactsum", icon:"🎯", name:"Suma exacta", how:"Toca números que sumen exactamente el objetivo. Puedes tocar un número elegido otra vez para quitarlo y corregir.", win:"Ganas al llegar exacto al objetivo. Pierdes si te pasas o se acaba el tiempo.", controls:"Dedo/clic en los números, o teclas 1–9 en PC. A más nivel, más números y sumas más grandes." },
  { id:"osu", icon:"🎵", name:"Osu!", how:"Haz clic en los círculos numerados en orden: 1, 2, 3… El círculo que sigue está marcado en dorado.", win:"Ganas al completar la secuencia. Pierdes si tocas un círculo fuera de orden.", controls:"Ratón o dedo. Ideal en modo PC 🖥️." },
  { id:"aim", icon:"🎯", name:"Puntería", how:"Aparece un objetivo cada vez: acierta la cantidad que pide el contador. Cada clic fuera del objetivo cuenta como fallo.", win:"Ganas al llegar a los aciertos. Pierdes con 3 fallos o sin tiempo.", controls:"Ratón o dedo, rápido y preciso." },
  { id:"keys", icon:"⌨️", name:"Teclas", how:"Pulsa la secuencia de teclas en orden: WASD, flechas y letras Q, E, R, F. La tecla actual está marcada en dorado.", win:"Ganas al completar la secuencia. Pierdes si pulsas otra tecla.", controls:"PC: teclado. Móvil: toca la tecla marcada." },
  { id:"exactcolor", icon:"🎨", name:"Color exacto", how:"Arriba hay un color objetivo y abajo 4 tonos parecidos. Solo uno es exactamente idéntico: encuéntralo.", win:"Ganas al tocar el tono idéntico. Pierdes con un tono parecido o sin tiempo. A más nivel, los tonos se parecen más.", controls:"Dedo/clic en el tono, o teclas 1–4 en PC." },
  { id:"bigcompare", icon:"🔢", name:"Mayor o menor rápido", how:"Dos números grandes y parecidos: toca el MAYOR o el MENOR según lo que pida la tarjeta.", win:"Ganas eligiendo el correcto. Pierdes con el otro o sin tiempo. A más nivel, más cifras y más cercanía entre ambos.", controls:"Dedo/clic, teclas 1–2 o flechas ← → en PC." },
  { id:"simon", icon:"🧩", name:"Secuencia de colores", how:"Mira y escucha la secuencia de colores que se ilumina (tipo Simon) y después repítela en el mismo orden.", win:"Ganas al repetirla completa. Pierdes si tocas un color fuera de orden. A más nivel, secuencia más larga y rápida.", controls:"Dedo/clic en los colores, o teclas 1–4 en PC." },
  { id:"bullseye", icon:"🎯", name:"Toca el centro", how:"La diana se mueve por la arena y tienes un solo tiro: acierta en su centro dorado.", win:"Ganas si el tiro cae en el centro. Pierdes si cae fuera, aunque sea cerca. A más nivel, la diana va más rápido y el centro válido se achica.", controls:"Móvil: toca directo sobre la diana. PC: clic, o mueve la mira con WASD/flechas y dispara con Espacio/Enter o el botón." },
  { id:"mirror", icon:"🪞", name:"Espejo", how:"Mira la figura de puntos y elige cuál de las 4 opciones es su reflejo en un espejo: izquierda y derecha se voltean, arriba y abajo quedan igual.", win:"Ganas con el reflejo correcto. Pierdes si eliges la figura igual, volteada de arriba/abajo o girada.", controls:"Toca la opción o pulsa 1–4.", level:"Nivel 2+" },
  { id:"chain", icon:"⛓️", name:"Cadena", how:"Resuelve la operación completa paso a paso, respetando paréntesis y multiplicaciones antes que sumas/restas.", win:"Ganas con el resultado exacto. Pierdes con otro.", controls:"Toca la opción o pulsa 1–4.", level:"Nivel 2+" },
  { id:"count", icon:"👀", name:"Cuenta", how:"Cuenta cuántos emojis del tipo pedido hay entre distractores muy parecidos. No cuentes los otros.", win:"Ganas con la cantidad exacta. Pierdes si te equivocas por uno.", controls:"Toca la opción o pulsa 1–4.", level:"Nivel 2+" },
  { id:"gridmemory", icon:"🗺️", name:"Posiciones", how:"Memoriza qué casillas se iluminan y en qué orden. Después tócalas en el mismo orden.", win:"Ganas al repetir todas las posiciones. Pierdes si tocas una que no sigue.", controls:"Dedo o clic en la cuadrícula.", level:"Nivel 3+" },
  { id:"anagram", icon:"🔀", name:"Anagrama", how:"Ordena las letras revueltas para formar la palabra (el emoji te ayuda), tocándolas en orden.", win:"Ganas al formar la palabra. Pierdes si tocas una letra que no sigue.", controls:"Dedo/clic en las letras, o teclea la letra en PC.", level:"Nivel 3+" },
  { id:"compare", icon:"⚖️", name:"¿Cuál es mayor?", how:"Calcula las dos expresiones y elige la que dé el resultado mayor. No te fíes de la primera impresión.", win:"Ganas eligiendo la mayor. Pierdes con la menor.", controls:"Toca la opción o pulsa 1–2.", level:"Nivel 4+" },
  { id:"logic", icon:"🧠", name:"Lógica", how:"Dos afirmaciones unidas por Y u O. Con Y ambas deben ser verdad; con O basta que una lo sea. Decide si el conjunto es verdadero o falso.", win:"Ganas si aciertas. Pierdes si eliges lo contrario.", controls:"Toca Verdadero/Falso o pulsa 1–2.", level:"Nivel 4+" }
];
const normalizeText = (t) => String(t).toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
function manualCard(item) {
  return `<article class="manual-card">
    <div class="manual-card-head"><span class="manual-icon">${item.icon}</span>
      <strong>${esc(item.name)}</strong>${item.level ? `<span class="manual-level">${esc(item.level)}</span>` : ""}</div>
    <p><b>Qué hacer:</b> ${esc(item.how)}</p>
    <p><b>Ganar / perder:</b> ${esc(item.win)}</p>
    <p class="manual-controls">🎮 ${esc(item.controls)}</p>
  </article>`;
}
function renderManual() {
  const q = normalizeText($("manualSearch").value || "").trim();
  const match = (item) => !q || normalizeText(
    item.name + " " + item.how + " " + item.win + " " + item.controls).includes(q);
  const general = MANUAL_GENERAL.filter(match);
  const games = MANUAL_GAMES.filter(match);
  $("manualList").innerHTML =
    (general.length ? `<h3 class="manual-group">Cómo se juega</h3>` + general.map(manualCard).join("") : "") +
    (games.length ? `<h3 class="manual-group">Los ${MANUAL_GAMES.length} retos</h3>` + games.map(manualCard).join("") : "") +
    (!general.length && !games.length
      ? `<p class="empty">Ningún juego coincide con «${esc($("manualSearch").value)}».</p>` : "");
}
$("manualSearch").addEventListener("input", renderManual);

document.querySelectorAll(".menu-tab").forEach((btn) => btn.addEventListener("click", () => {
  if (btn.dataset.tab === "admin" && !isAdmin()) return;
  showPanel(btn.dataset.tab);
  if (btn.dataset.tab === "top") {
    // Al abrir el Top se procesa tu cola persistente (Google o invitado) y
    // luego se lee leaderboard público completo, también sin sesión.
    if (access !== "choose") {
      flushPendingComments({ quiet: true });
      syncLeaderboard({ reason: "open-top" }).then(() => renderLeaderboard());
    } else renderLeaderboard();
  }
  if (btn.dataset.tab === "manual") renderManual();
  if (btn.dataset.tab === "admin") renderAdmin();
}));
document.querySelectorAll("[data-top-board]").forEach((btn) =>
  btn.addEventListener("click", () => setTopBoard(btn.dataset.topBoard)));
$("refreshTop").addEventListener("click", async () => {
  const btn = $("refreshTop");
  if (!btn || btn.disabled) return; // sin duplicar mientras carga
  const label = btn.querySelector(".refresh-label");
  btn.disabled = true;
  btn.classList.remove("just-refreshed");
  btn.classList.add("is-loading");
  btn.setAttribute("aria-busy", "true");
  if (label) label.textContent = "Actualizando…";
  const started = Date.now();
  let ok = false;
  try {
    if (access !== "choose") {
      flushPendingComments({ quiet: true });
      // Subir tu marca no debe bloquear la lectura fresca si falla.
      try { await syncLeaderboard({ render:false, reason: "refresh-top" }); }
      catch (err) { console.warn("[Racha] sync antes de actualizar", err); }
    }
    ok = await renderLeaderboard({ forceFresh: true }); // servidor, sin caché
  } catch (err) {
    console.warn("[Racha] Actualizar top", err);
  } finally {
    // Giro visible mínimo para que se note la animación completa.
    const wait = Math.max(0, 550 - (Date.now() - started));
    if (wait) await new Promise((r) => setTimeout(r, wait));
    btn.classList.remove("is-loading");
    btn.removeAttribute("aria-busy");
    if (label) label.textContent = "Actualizar";
    btn.disabled = false;
    if (ok) {
      btn.classList.add("just-refreshed"); // pulso al terminar
      setTimeout(() => btn.classList.remove("just-refreshed"), 700);
      toast(topBoard === "hardcore" ? "💀 Top Hardcore actualizado" : "🌎 Top actualizado");
    } else {
      toast("⚠️ No se pudo actualizar el top. Revisa tu conexión.");
    }
  }
});
// Tocar fuera de la tarjeta de estadísticas la cierra (y guarda si es la tuya).
$("panel-top").addEventListener("click", (e) => {
  if (!e.target.closest(".top-row, .player-card, .top-board-tabs")) closePlayerCard();
});
$("panel-admin").addEventListener("click", (e) => {
  if (!e.target.closest(".admin-row, .player-card, .admin-tools, .admin-active")) closeAdminDetail();
});
window.addEventListener("pagehide", () => {
  if (access === "choose") return;
  stopPresenceHeartbeat({ offline: true }); // offline al cerrar
  saveProgress(false);
  clearTimeout(cloudSyncTimer);
  syncLeaderboard({ render:false }); // intento de subir lo sumado al salir
});
document.addEventListener("visibilitychange", () => {
  if (access === "choose") return;
  if (document.visibilityState === "visible") {
    startPresenceHeartbeat(); // vuelve activo al regresar a la pestaña
    return;
  }
  stopPresenceHeartbeat({ offline: true }); // offline al ocultar
  saveProgress(false);
  clearTimeout(cloudSyncTimer);
  syncLeaderboard({ render:false });
});
// Al recuperar conexión se procesan ambas colas persistentes y se
// refresca el Top público (también para un visitante sin sesión).
window.addEventListener("online", () => {
  syncRetryCount = 0;
  if (access === "choose") {
    if (!$("panel-top").classList.contains("hidden")) renderLeaderboard({ forceFresh: true });
    return;
  }
  startPresenceHeartbeat(); // presencia de vuelta al recuperar conexión
  flushPendingComments({ quiet: true });
  syncLeaderboard({ reason: "online" }).then(() => {
    if (!$("panel-top").classList.contains("hidden")) renderLeaderboard();
  });
});
applyMode();
loadCustomization();
renderManual();
renderStart();
hud();
// Precarga Firebase y GIS para que el prompt de Google salga al instante,
// y si ya había cuenta activa con sesión restaurada, carga su progreso y
// sube su marca al top.
if (window.RACHA_FIREBASE_CONFIG) {
  gisReady().catch((err) => console.warn("[Racha] precarga GIS", err));
  const epochAtBoot = accountEpoch;
  firebaseReady();
  if (access !== "choose" && accountEpoch === epochAtBoot) {
    registerCloudAccount(); // asegura users/{uid} y la fila del Top
  }
}
