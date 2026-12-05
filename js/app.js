const MIN = 5, MAX = 15;
const tg = window.Telegram && window.Telegram.WebApp;
if (tg) { try { tg.ready(); tg.expand(); tg.setHeaderColor('#1F4051'); tg.setBackgroundColor('#1F4051'); } catch (e) {} }

const BASE_READY = [
  ['Sevimli rangim?', ['Ko‘k','Qizil','Qora','Oq']],
  ['Eng yoqtirgan taomim?', ['Osh','Manti','Lag‘mon','Somsa']],
  ['Orzuimdagi shahar?', ['Istanbul','Dubay','Tokio','Parij']],
  ['Qaysi faslni yoqtiraman?', ['Qish','Bahor','Yoz','Kuz']],
  ['Bo‘sh vaqtimda nima qilaman?', ['Uxlayman','Kitob o‘qiyman','Sport','Telefon']],
  ['Yangi yilda nima xohlayman?', ['Sayohat','Telefon','Sog‘liq','Mashina']]
];
let readyQuestionsPromise;
function loadReadyQuestions() {
  const questions = () => [
    ...BASE_READY,
    ...window.QUIZ_TEMPLATES.flatMap(template =>
      template.questions.map(({ text, options }) => [text, options])
    )
  ];
  if (Array.isArray(window.QUIZ_TEMPLATES)) return Promise.resolve(questions());
  if (!readyQuestionsPromise) {
    readyQuestionsPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'js/templates.js?v=20261205-1';
      script.onload = () => {
        if (!Array.isArray(window.QUIZ_TEMPLATES)) {
          readyQuestionsPromise = null;
          reject(new Error('Tayyor savollar yuklanmadi. Qayta urinib ko‘ring.'));
          return;
        }
        resolve(questions());
      };
      script.onerror = () => {
        readyQuestionsPromise = null;
        reject(new Error('Tayyor savollarni yuklab bo‘lmadi. Internetni tekshiring.'));
      };
      document.head.append(script);
    });
  }
  return readyQuestionsPromise;
}
const HEDWIGS_SONG_ID = 'hedwigs-song';
const MUSIC = [
  { id: 'jingle-bell-rock', title: 'Jingle Bell Rock', duration: '2:10', src: 'music/Bobby%20Helms%20Jingle%20Bell%20Rock.m4a' },
  { id: HEDWIGS_SONG_ID, title: "Hedwig's Song", duration: '5:15', src: 'music/Harry%20Potter%20Hedwig%20s%20Song%20HQ.m4a' }
];
const MUSIC_STORAGE_KEY = 'bilasanmi.music.preferences.v1';
function loadMusicPreferences() {
  try {
    const saved = JSON.parse(localStorage.getItem(MUSIC_STORAGE_KEY) || 'null');
    const volume = Number(saved?.volume);
    return {
      trackId: MUSIC.some(track => track.id === saved?.trackId) ? saved.trackId : null,
      volume: Number.isFinite(volume) ? Math.min(1, Math.max(0, volume)) : 0.65,
      muted: Boolean(saved?.muted)
    };
  } catch (error) {
    console.warn('Could not load music preferences:', error);
    return { trackId: null, volume: 0.65, muted: false };
  }
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const app = document.getElementById('app');
let me, bot, quiz, draft, editing, play, busy = false;
let activeGame = null, selectedGameSquare = null, gamePollTimer = null;
const launchParams = new URLSearchParams(location.search);
const startId = launchParams.get('quiz') || '';
const launchGame = launchParams.get('game') === 'checkers';
const launchRoomCode = launchParams.get('room') || '';
const ACTIVE_GAME_KEY = 'bilasanmi.checkers.room.v1';
const musicToggle = document.getElementById('music-toggle');
const musicOverlay = document.getElementById('music-overlay');
const musicTrackList = document.getElementById('music-track-list');
const musicVolume = document.getElementById('music-volume');
const musicMute = document.getElementById('music-mute');
const musicPreferences = loadMusicPreferences();
const musicAudio = new Audio();
let activeTrackId = musicPreferences.trackId, playingTrackId = null, audioFailureReported = false;
musicAudio.preload = 'none';
musicAudio.volume = musicPreferences.volume;
musicAudio.muted = musicPreferences.muted;
const savedTrack = MUSIC.find(track => track.id === activeTrackId);
if (savedTrack) musicAudio.src = savedTrack.src;
musicVolume.value = String(Math.round(musicPreferences.volume * 100));
musicMute.textContent = musicPreferences.muted ? 'Ovozni yoqish' : 'O‘chirish';

async function api(action, data = {}) {
  const res = await fetch('api/' + action, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Init-Data': (tg && tg.initData) || '' },
    body: JSON.stringify(data)
  });
  const json = await res.json();
  if (!res.ok) {
    const e = new Error(json.error);
    e.channels = json.channels;
    e.status = res.status;
    throw e;
  }
  if (json.bot) bot = json.bot;
  return json;
}

function show(html) { app.innerHTML = html; scrollTo(0, 0); }
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; clearTimeout(t.h); t.h = setTimeout(() => t.textContent = '', 3200); }
function confirmDeleteQuiz(title) {
  const message = `“${title}” testi va uning barcha natijalari butunlay o‘chiriladi. Davom etasizmi?`;
  if (tg && typeof tg.showConfirm === 'function') {
    return new Promise(resolve => tg.showConfirm(message, resolve));
  }
  return Promise.resolve(window.confirm(message));
}
function confirmFinishQuestions() {
  const message = 'Savol tuzishni yakunlaysizmi? To‘liq kiritilgan joriy savol saqlanadi.';
  if (tg && typeof tg.showConfirm === 'function') {
    return new Promise(resolve => tg.showConfirm(message, resolve));
  }
  return Promise.resolve(window.confirm(message));
}
function saveMusicPreferences() {
  try {
    localStorage.setItem(MUSIC_STORAGE_KEY, JSON.stringify({
      trackId: activeTrackId,
      volume: musicAudio.volume,
      muted: musicAudio.muted
    }));
  } catch (error) {
    console.warn('Could not save music preferences:', error);
  }
}
const link = () => `https://t.me/${bot}?start=${quiz.id}`;
const checkersInviteLink = code => `https://t.me/${bot}?start=shashka_${code}`;
const pct = (s, n) => Math.round(s * 100 / n);
const back = '<button class="link" data-a="home" style="align-self:flex-start">‹ Bosh sahifa</button>';
const hasCorrectAnswer = question => Number.isInteger(question.right) &&
  question.right >= 0 && question.right < question.options.length;

function rememberGameCode(code) {
  try { localStorage.setItem(ACTIVE_GAME_KEY, code); }
  catch (error) { console.warn('Could not save the active checkers room:', error); }
}

function forgetGameCode() {
  try { localStorage.removeItem(ACTIVE_GAME_KEY); }
  catch (error) { console.warn('Could not clear the active checkers room:', error); }
}

function savedGameCode() {
  try { return localStorage.getItem(ACTIVE_GAME_KEY) || ''; }
  catch (error) {
    console.warn('Could not read the active checkers room:', error);
    return '';
  }
}

function stopGamePolling() {
  if (gamePollTimer) clearTimeout(gamePollTimer);
  gamePollTimer = null;
}

function scheduleGamePolling() {
  stopGamePolling();
  if (!activeGame || !['waiting', 'playing'].includes(activeGame.status)) return;
  gamePollTimer = setTimeout(() => {
    gamePollTimer = null;
    void pollGameState();
  }, 1500);
}

async function pollGameState() {
  if (!activeGame || !['waiting', 'playing'].includes(activeGame.status)) return;
  const code = activeGame.code;
  try {
    const latest = await api('game-state', { code });
    if (!activeGame || activeGame.code !== code) return;
    if (latest.version !== activeGame.version || latest.status !== activeGame.status) {
      activeGame = latest;
      selectedGameSquare = null;
      screens.checkers();
    }
  } catch (error) {
    console.warn('Could not refresh the checkers room:', error.message);
    if ([403, 404, 410].includes(error.status)) {
      stopGamePolling();
      activeGame = null;
      forgetGameCode();
      screens.games();
      toast(error.message);
      return;
    }
  }
  scheduleGamePolling();
}

function checkersBoard() {
  const canMove = activeGame.status === 'playing' && activeGame.color === activeGame.turn;
  const moves = activeGame.legalMoves || [];
  const sources = new Set(moves.map(move => move.from));
  const destinations = new Set(moves
    .filter(move => move.from === selectedGameSquare)
    .map(move => move.to));
  const indices = Array.from({ length: 64 }, (_, index) =>
    activeGame.color === 'b' ? 63 - index : index
  );
  return `<div class="checkers-board" aria-label="Shashka taxtasi">
    ${indices.map(index => {
      const row = Math.floor(index / 8), column = index % 8;
      const piece = activeGame.board[index];
      const classes = [
        'checkers-square',
        (row + column) % 2 ? 'dark' : 'light',
        canMove && sources.has(index) ? 'selectable' : '',
        selectedGameSquare === index ? 'selected' : '',
        destinations.has(index) ? 'target' : ''
      ].filter(Boolean).join(' ');
      const enabled = canMove && (sources.has(index) || destinations.has(index));
      const label = !piece ? 'bo‘sh' : piece.toLowerCase() === 'w'
        ? (piece === 'W' ? 'oq dama' : 'oq dona')
        : (piece === 'B' ? 'qora dama' : 'qora dona');
      return `<button class="${classes}" type="button" data-a="gameSquare" data-v="${index}"
        aria-label="${row + 1}-qator, ${column + 1}-ustun, ${label}" aria-pressed="${selectedGameSquare === index}" ${enabled ? '' : 'disabled'}>
        ${piece ? `<span class="checkers-piece ${piece.toLowerCase() === 'w' ? 'white-piece' : 'black-piece'} ${piece === piece.toUpperCase() ? 'king' : ''}">${piece === piece.toUpperCase() ? '♛' : ''}</span>` : ''}
      </button>`;
    }).join('')}
  </div>`;
}

function renderMusicTracks() {
  musicTrackList.innerHTML = MUSIC.map(track => {
    const isPlaying = playingTrackId === track.id;
    return `<button class="music-track" type="button" data-track="${track.id}" aria-pressed="${activeTrackId === track.id}">
      <span class="music-track-icon" aria-hidden="true">${isPlaying ? 'Ⅱ' : '▶'}</span>
      <span class="music-track-title">${esc(track.title)}</span>
      <span class="music-track-duration">${track.duration}</span>
    </button>`;
  }).join('');
}

function setMusicPanel(open) {
  musicOverlay.hidden = !open;
  document.body.classList.toggle('music-open', open);
  musicToggle.setAttribute('aria-expanded', String(open));
  if (open) document.getElementById('music-close').focus();
  else musicToggle.focus();
}

function openMusicShortcut() {
  setMusicPanel(true);
  if (musicAudio.paused) void selectMusic(activeTrackId || HEDWIGS_SONG_ID);
}

async function selectMusic(id) {
  const track = MUSIC.find(item => item.id === id);
  if (!track) return;
  if (activeTrackId === id && !musicAudio.paused) {
    musicAudio.pause();
    saveMusicPreferences();
    return;
  }
  if (activeTrackId !== id) {
    activeTrackId = id;
    audioFailureReported = false;
    musicAudio.src = track.src;
  }
  saveMusicPreferences();
  if (musicAudio.ended) musicAudio.currentTime = 0;
  try {
    await musicAudio.play();
    playingTrackId = id;
    renderMusicTracks();
  } catch (error) {
    if (error.name === 'NotAllowedError') toast('Brauzer avtomatik ijroni blokladi. Musiqani boshlash uchun trekni bosing.');
    else if (!audioFailureReported) toast(`${track.title} musiqasini ijro etib bo‘lmadi.`);
  }
}

renderMusicTracks();
musicToggle.addEventListener('click', () => setMusicPanel(true));
document.getElementById('music-close').addEventListener('click', () => setMusicPanel(false));
musicOverlay.addEventListener('click', event => {
  if (event.target === musicOverlay) setMusicPanel(false);
});
musicTrackList.addEventListener('click', event => {
  const button = event.target.closest('[data-track]');
  if (button) selectMusic(button.dataset.track);
});
musicVolume.addEventListener('input', event => {
  musicAudio.volume = Number(event.target.value) / 100;
  saveMusicPreferences();
});
musicMute.addEventListener('click', event => {
  musicAudio.muted = !musicAudio.muted;
  event.currentTarget.textContent = musicAudio.muted ? 'Ovozni yoqish' : 'O‘chirish';
  saveMusicPreferences();
});
musicAudio.addEventListener('pause', () => {
  playingTrackId = null;
  renderMusicTracks();
  saveMusicPreferences();
});
musicAudio.addEventListener('ended', () => {
  playingTrackId = null;
  renderMusicTracks();
  saveMusicPreferences();
});
musicAudio.addEventListener('error', () => {
  const track = MUSIC.find(item => item.id === activeTrackId);
  if (!track) return;
  audioFailureReported = true;
  playingTrackId = null;
  renderMusicTracks();
  toast(`${track.title} musiqasini yuklab yoki ijro etib bo‘lmadi.`);
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !musicOverlay.hidden) setMusicPanel(false);
});
window.addEventListener('hashchange', () => {
  if (location.hash === '#music') openMusicShortcut();
});

function profile() {
  const photo = tg && tg.initDataUnsafe && tg.initDataUnsafe.user && tg.initDataUnsafe.user.photo_url;
  const initial = Array.from(me.name.trim())[0] || 'D';
  return `<div class="profile">
    <b>${esc(me.name)}</b>
    <div class="profile-avatar">${photo ? `<img src="${esc(photo)}" alt="" referrerpolicy="no-referrer">` : ''}
      <span class="profile-fallback" ${photo ? 'hidden' : ''}>${esc(initial)}</span></div>
    ${NEW_YEAR ? '<span class="muted">Yangi yil muborak 🎄</span>' : ''}
  </div>`;
}

const screens = {
  home() {
    stopGamePolling();
    show(`${profile()}
    <div class="hero"><h1>Do‘stlaring seni qanchalik biladi?</h1><p>O‘zing haqingda test tuz, linkni yubor va natijalarni ko‘r.</p>
    <button class="btn gold" data-a="new">+ Yangi test tuzish</button></div>
    <button class="btn line" data-a="games">🎮 O‘yinlar</button>
    <h2>Mening testlarim</h2>
    ${me.quizzes.map(q => `<button class="card row quiz-row" data-a="open" data-v="${esc(q.id)}"><span><b>${esc(q.title)}</b><br><span class="muted">${q.count} ta savol · ${q.published ? q.attempts + ' do‘st yechdi' : 'qoralama'}</span></span><b>›</b></button>`).join('') || '<p class="muted">Hali test yo‘q. Birinchisini tuz!</p>'}
    <div class="gap"></div>${tree()}`);
  },
  games() {
    stopGamePolling();
    show(`${back}<h1>🎮 O‘yinlar</h1>
    <div class="hero"><h2>♟ Shashka</h2>
      <p>Do‘sting bilan online 1v1 o‘yna. Xona ochib, maxsus havolani ulash.</p>
      <button class="btn gold" data-a="createGame">Yangi xona ochish</button>
    </div>
    ${activeGame ? '<button class="btn" data-a="resumeGame">♟ Joriy o‘yinga qaytish</button>' : ''}
    <label class="muted" for="checkers-code">Do‘sting yuborgan xona kodini kiriting</label>
    <input id="checkers-code" class="field" maxlength="16" autocomplete="off" placeholder="Xona kodi">
    <button class="btn line" data-a="joinGameByCode">Xonaga qo‘shilish</button>
    <div class="gap"></div>${tree()}`);
  },
  checkers() {
    if (!activeGame) return screens.games();
    const whiteName = activeGame.players.white.name;
    const blackName = activeGame.players.black?.name || 'Do‘st kutilmoqda';
    const turnText = activeGame.status === 'waiting'
      ? 'Do‘stingiz xonaga qo‘shilishini kutyapmiz…'
      : activeGame.status === 'finished'
        ? `${activeGame.winner === 'w' ? whiteName : blackName} g‘olib bo‘ldi! 🎉`
        : activeGame.turn === activeGame.color ? 'Sizning navbatingiz' : 'Raqibingiz yurmoqda…';
    const invite = activeGame.status === 'waiting'
      ? `<div class="card invite-card">
          <b>Do‘stingizni xonaga taklif qiling</b>
          <span class="muted">Bir martalik xona kodi</span>
          <code>${esc(activeGame.code)}</code>
          <input class="field" value="${esc(checkersInviteLink(activeGame.code))}" readonly aria-label="Taklif havolasi">
          <button class="btn gold" data-a="copyGameInvite">Havolani nusxalash</button>
          <button class="btn line" data-a="shareGameInvite">Do‘stga yuborish</button>
        </div>`
      : '';
    const winner = activeGame.winner === 'w' ? whiteName : blackName;
    show(`${back}<h1>♟ Shashka</h1>
      <div class="checkers-players">
        <span>${esc(whiteName)} · Oq</span><span>${esc(blackName)} · Qora</span>
      </div>
      <div class="card center checkers-status">${esc(turnText)}</div>
      ${checkersBoard()}
      ${activeGame.status === 'finished' ? `<div class="card center">${esc(winner)} g‘alaba qozondi!</div>` : ''}
      ${invite}
      <button class="btn line" data-a="games">O‘yinlar bo‘limi</button>`);
  },
  list() {
    const n = quiz.questions.length, locked = quiz.results.length > 0;
    const unanswered = quiz.questions.some(question => !hasCorrectAnswer(question));
    const canPublish = n >= MIN && n <= MAX && !unanswered;
    show(`${back}
    <label class="muted" for="title">Test nomi</label><input id="title" class="field" maxlength="50" value="${esc(quiz.title)}" ${locked ? 'disabled' : ''}>
    <div class="muted">${locked ? 'Test yechilgan, savollar o‘zgarmaydi' : `${n} ta savol · ${MIN}–${MAX} ta bo‘lishi kerak`}</div>
    ${unanswered ? '<div class="muted">E’lon qilishdan oldin har bir savol uchun to‘g‘ri javobni belgilang.</div>' : ''}
    ${quiz.questions.map((q, i) => `<div class="card row"><span><b>${i + 1}. ${esc(q.text)}</b><br><span class="muted">${hasCorrectAnswer(q) ? `✓ ${esc(q.options[q.right])}` : '⚠️ To‘g‘ri javob belgilanmagan'}</span></span>
      ${locked ? '' : `<span><button class="link" style="color:#1F4051" data-a="edit" data-v="${i}">Tahrir</button><button class="link" style="color:#B42318" data-a="del" data-v="${i}" aria-label="O‘chirish">✕</button></span>`}</div>`).join('')}
    <div class="gap"></div>${n < 3 ? tree() : ''}
    ${locked || n >= MAX ? '' : '<button class="btn line" data-a="add">+ Savol qo‘shish</button>'}
    ${quiz.published ? '<button class="btn" data-a="share">Linkni ulashish</button><button class="btn line" data-a="rating">Natijalar</button>'
      : `<button class="btn" data-a="publish" ${canPublish ? '' : 'disabled'}>Testni e’lon qilish</button>`}
    ${quiz.id ? `<button class="btn danger" data-a="deleteQuiz" data-v="${esc(quiz.id)}">🗑️ Testni o‘chirish</button>` : ''}`);
  },
  form() {
    show(`<button class="link" data-a="list" style="align-self:flex-start">‹ Orqaga</button>
    <h1>Savolingni yoz</h1>
    <textarea id="q" class="field" rows="3" maxlength="140" placeholder="Masalan: sevimli rangim?" aria-label="Savol">${esc(draft.text)}</textarea>
    <div class="muted">${draft.right === null ? 'To‘g‘ri javobni tanlang; javob variantlarini ham tahrirlashingiz mumkin.' : 'Javoblarni yoz va to‘g‘risini belgila (kamida 2 ta)'}</div>
    ${draft.options.map((o, i) => `<div class="opt"><input type="radio" name="r" value="${i}" ${i === draft.right ? 'checked' : ''} aria-label="${i + 1}-javob to‘g‘ri"><input class="field o" maxlength="60" value="${esc(o)}" placeholder="${i + 1}-javob" aria-label="${i + 1}-javob"></div>`).join('')}
    <button class="link" data-a="random">🎲 Tayyor savoldan olish</button>
    <div class="gap"></div>
    ${quiz.questions.length >= MIN
      ? '<div class="form-actions"><button class="btn" data-a="saveq">Saqlash</button><button class="btn gold" data-a="finishQuestions">Yakunlash</button></div>'
      : '<button class="btn" data-a="saveq">Saqlash</button>'}`);
  },
  share() {
    show(`${back}${tree()}<h1 class="center">Testing tayyor!</h1>
    <p class="center">Linkni do‘stlaringga yubor.</p>
    <div class="card center"><div class="muted">Sening maxsus linking</div><b style="word-break:break-all">${esc(link())}</b></div>
    <button class="btn gold" data-a="copy">Linkni nusxalash</button>
    <button class="btn" data-a="tgshare">Telegram’da ulashish</button>
    <div class="gap"></div><button class="link" data-a="rating">Natijalarni ko‘rish</button>`);
  },
  invite() {
    show(`<div class="gap"></div>${tree()}<h1 class="center">${esc(quiz.owner)} seni testga taklif qildi</h1>
    <p class="center muted">${quiz.questions.length} ta savol. Uni qanchalik bilasan?</p>
    <div class="card center muted">Faqat bir marta yechiladi. Ismingiz, javoblaringiz va natijangiz test egasiga ko‘rinadi.</div>
    <div class="gap"></div><button class="btn" data-a="start">Testni boshlash</button>`);
  },
  play() {
    const i = play.answers.length, q = quiz.questions[i], n = quiz.questions.length;
    play.pick = null;
    show(`<div class="row muted"><span>${esc(quiz.title)}</span><span>${i + 1} / ${n}</span></div>
    <div class="bar"><i style="width:${(i + 1) * 100 / n}%"></i></div>
    <div class="hero center"><h1>${esc(q.text)}</h1></div>
    ${q.options.map((o, k) => `<button class="choice" data-a="pick" data-v="${k}" aria-pressed="false">${'ABCD'[k]}. ${esc(o)}</button>`).join('')}
    <div class="gap"></div><button class="btn" id="next" data-a="next" disabled>${i + 1 === n ? 'Natijani ko‘rish' : 'Keyingi savol'}</button>`);
  },
  result(r) {
    const p = pct(r.score, r.total);
    show(`<h1 class="center">Natijang tayyor!</h1>
    <div class="ring" style="--p:${p}"><div>${p}%</div></div>
    <div class="card center"><h2>${p >= 80 ? 'Yaqin do‘st! 🎁' : p >= 50 ? 'Yomon emas!' : 'Ko‘proq suhbatlashish kerak 🙂'}</h2><div class="muted">${r.score} / ${r.total} to‘g‘ri</div></div>
    ${tree()}<div class="gap"></div><button class="btn" data-a="home">O‘z testimni tuzish</button>`);
  },
  rating() {
    const n = quiz.questions.length;
    show(`${back}<h1>Kim seni yaxshi biladi?</h1><div class="muted">${quiz.results.length} do‘st yechdi</div>
    ${quiz.results.map((r, i) => `<button class="card row" data-a="answers" data-v="${i}" ${i ? '' : 'style="background:#FFD27A"'}><b>${i + 1}. ${esc(r.name)}</b><b>${pct(r.score, n)}% ›</b></button>`).join('') || '<p class="muted">Hali hech kim yechmadi. Linkni yubor!</p>'}
    <div class="gap"></div>${tree()}<button class="btn" data-a="share">Do‘st taklif qilish</button><button class="btn line" data-a="list">Savollarni ko‘rish</button>
    ${quiz.id ? `<button class="btn danger" data-a="deleteQuiz" data-v="${esc(quiz.id)}">🗑️ Testni o‘chirish</button>` : ''}`);
  },
  answers(i) {
    const r = quiz.results[i];
    show(`<h1>${esc(r.name)} javoblari</h1><div class="muted">${r.score} / ${quiz.questions.length} to‘g‘ri</div>
    ${quiz.questions.map((q, k) => { const ok = r.answers[k] === q.right; return `<div class="card ${ok ? 'ok' : 'no'}"><b>${k + 1}. ${esc(q.text)}</b><div>${ok ? '✓' : '✗'} ${esc(q.options[r.answers[k]])}</div>${ok ? '' : `<div class="muted">To‘g‘ri javob: ${esc(q.options[q.right])}</div>`}</div>`; }).join('')}
    <div class="gap"></div><button class="btn" data-a="rating">Reytingga qaytish</button>`);
  },
  subscribe(channels) {
    show(`<div class="gap"></div>${tree()}<h1 class="center">Kanallarga a’zo bo‘ling</h1>
    ${channels.map(c => `<button class="btn line" data-a="channel" data-v="${esc(c.url)}">📢 ${esc(c.title)}</button>`).join('')}
    <div class="gap"></div><button class="btn gold" data-a="boot">✅ Tekshirish</button>`);
  }
};

async function openQuiz(id) {
  quiz = await api('open', { id });
  if (quiz.role === 'owner' && !me) me = await api('me');
  if (quiz.role === 'owner') quiz.published ? screens.rating() : screens.list();
  else quiz.result ? screens.result(quiz.result) : screens.invite();
}
async function home() { me = await api('me'); screens.home(); }
function showActiveCheckersGame(game) {
  activeGame = game;
  selectedGameSquare = null;
  rememberGameCode(game.code);
  screens.checkers();
  scheduleGamePolling();
}
async function joinCheckersRoom(code) {
  showActiveCheckersGame(await api('game-join', { code }));
}
async function boot() {
  if (!(tg && tg.initData)) { // brauzerda ochilsa: faqat ko'rinish
    me = { name: 'Aziz', quizzes: [] }; screens.home();
    return toast('Ko‘rish rejimi: saqlash faqat Telegram ichida ishlaydi');
  }
  if (launchGame && launchRoomCode) {
    try {
      await joinCheckersRoom(launchRoomCode);
    } catch (error) {
      me = await api('me');
      screens.games();
      toast(error.message);
    }
    return;
  }
  if (startId) return openQuiz(startId);
  const savedCode = savedGameCode();
  if (savedCode) {
    try {
      showActiveCheckersGame(await api('game-state', { code: savedCode }));
      return;
    } catch (error) {
      forgetGameCode();
      console.warn('Could not resume the saved checkers room:', error.message);
    }
  }
  me = await api('me'); screens.home();
}

// Serverga saqlaydi; xato bo'lsa eski holat qoladi
async function store(questions, title = quiz.title) {
  quiz = await api('save', { id: quiz.id, title, questions });
}

function openForm(i) {
  editing = i;
  const q = i === null ? { text: '', options: [], right: 0 } : quiz.questions[i];
  draft = { text: q.text, options: [...q.options, '', '', '', ''].slice(0, 4), right: q.right };
  screens.form();
}

async function saveQuestion(finish = false) {
  const text = document.getElementById('q').value.trim();
  const all = [...document.querySelectorAll('.o')].map(e => e.value.trim());
  const selected = document.querySelector('[name=r]:checked');
  if (!selected) return toast('To‘g‘ri javobni belgilang');
  const r = +selected.value;
  const options = all.filter(Boolean);
  if (!text) return toast('Savolni yozing');
  if (options.length < 2) return toast('Kamida 2 ta javob yozing');
  if (!all[r]) return toast('To‘g‘ri deb belgilangan javob bo‘sh');
  const q = { text, options, right: all.slice(0, r).filter(Boolean).length };
  const next = [...quiz.questions];
  const wasEditing = editing !== null;
  wasEditing ? next[editing] = q : next.push(q);
  await store(next);
  if (finish || wasEditing || quiz.questions.length >= MAX) screens.list();
  else openForm(null);
}

const actions = {
  boot, home, list: screens.list, share: screens.share, rating: screens.rating,
  games: screens.games,
  async createGame() {
    showActiveCheckersGame(await api('game-create'));
  },
  async resumeGame() {
    const code = activeGame?.code || savedGameCode();
    if (!code) return screens.games();
    showActiveCheckersGame(await api('game-state', { code }));
  },
  async joinGameByCode() {
    const code = document.getElementById('checkers-code').value.trim();
    if (!code) return toast('Xona kodini kiriting.');
    await joinCheckersRoom(code);
  },
  async gameSquare(value) {
    const index = Number(value);
    const move = activeGame.legalMoves.find(
      candidate => candidate.from === selectedGameSquare && candidate.to === index
    );
    if (move) {
      activeGame = await api('game-move', {
        code: activeGame.code,
        from: move.from,
        to: move.to
      });
      selectedGameSquare = null;
      screens.checkers();
      scheduleGamePolling();
      return;
    }
    selectedGameSquare = activeGame.legalMoves.some(candidate => candidate.from === index)
      ? index
      : null;
    screens.checkers();
  },
  async copyGameInvite() {
    const url = checkersInviteLink(activeGame.code);
    try {
      await navigator.clipboard.writeText(url);
      toast('Taklif havolasi nusxalandi.');
    } catch {
      toast('Havolani yuqoridagi maydondan nusxalang.');
    }
  },
  shareGameInvite() {
    const url = checkersInviteLink(activeGame.code);
    const shareUrl = 'https://t.me/share/url?url=' + encodeURIComponent(url) +
      '&text=' + encodeURIComponent('Shashka o‘ynaymizmi? Xonamga qo‘shil!');
    if (tg) tg.openTelegramLink(shareUrl);
    else window.open(shareUrl, '_blank');
  },
  new() { quiz = { id: null, title: 'Meni bilasanmi?', questions: [], results: [], published: false }; screens.list(); },
  open: openQuiz,
  async deleteQuiz(id) {
    const target = me.quizzes.find(item => item.id === id) || (quiz && quiz.id === id ? quiz : null);
    if (!target) return toast('Test topilmadi');
    if (!await confirmDeleteQuiz(target.title)) return;
    await api('delete', { id });
    me.quizzes = me.quizzes.filter(item => item.id !== id);
    quiz = null;
    screens.home();
    toast('Test va uning natijalari o‘chirildi');
  },
  add() {
    if (quiz.questions.length >= MAX) return toast(`Testda ${MAX} tadan ko‘p savol bo‘lishi mumkin emas.`);
    openForm(null);
  },
  edit(i) { openForm(+i); },
  async del(i) { await store(quiz.questions.filter((_, k) => k !== +i)); screens.list(); },
  async random() {
    const used = [...quiz.questions.map(q => q.text), document.getElementById('q').value];
    const ready = await loadReadyQuestions();
    const pool = ready.filter(r => !used.includes(r[0]));
    if (!pool.length) return toast('Tayyor savollar tugadi');
    const [text, options] = pool[Math.floor(Math.random() * pool.length)];
    draft = { text, options: [...options], right: null }; screens.form();
  },
  saveq() { return saveQuestion(); },
  async finishQuestions() {
    if (!await confirmFinishQuestions()) return;
    const text = document.getElementById('q').value.trim();
    const options = [...document.querySelectorAll('.o')].map(e => e.value.trim());
    if (editing !== null || text || options.some(Boolean)) return saveQuestion(true);
    screens.list();
  },
  async publish() { quiz = await api('publish', { id: quiz.id }); screens.share(); },
  copy() {
    (navigator.clipboard ? navigator.clipboard.writeText(link()) : Promise.reject()).then(() => toast('Link nusxalandi'), () => toast('Linkni qo‘lda belgilab nusxalang'));
  },
  tgshare() {
    const url = 'https://t.me/share/url?url=' + encodeURIComponent(link()) + '&text=' + encodeURIComponent('Meni qanchalik bilasan? Testni yech!');
    tg ? tg.openTelegramLink(url) : window.open(url, '_blank');
  },
  channel(url) { tg ? tg.openTelegramLink(url) : window.open(url, '_blank'); },
  start() { play = { answers: [] }; screens.play(); },
  pick(k) {
    play.pick = +k;
    document.querySelectorAll('.choice').forEach((b, i) => { b.classList.toggle('on', i === +k); b.setAttribute('aria-pressed', i === +k); });
    document.getElementById('next').disabled = false;
  },
  async next() {
    const answers = [...play.answers, play.pick];
    if (answers.length < quiz.questions.length) { play.answers = answers; return screens.play(); }
    screens.result(await api('submit', { id: quiz.id, answers }));
  },
  answers(i) { screens.answers(+i); }
};

async function run(fn, value) {
  if (busy) return;
  busy = true;
  try { await fn(value); }
  catch (e) { e.channels ? screens.subscribe(e.channels) : toast(e instanceof TypeError || e instanceof SyntaxError ? 'Internet yoki serverda muammo' : e.message); }
  finally { busy = false; }
}

app.addEventListener('click', e => { const b = e.target.closest('[data-a]'); if (b) run(actions[b.dataset.a], b.dataset.v); });
app.addEventListener('error', e => {
  if (!e.target.matches('.profile-avatar img')) return;
  e.target.hidden = true;
  e.target.nextElementSibling.hidden = false;
}, true);
app.addEventListener('change', e => {
  if (e.target.id !== 'title') return;
  quiz.title = e.target.value.trim() || 'Meni bilasanmi?';
  if (quiz.id) store(quiz.questions).catch(err => toast(err.message));
});

show('<div class="gap"></div><p class="center">Yuklanmoqda… ❄️</p><button class="btn line" data-a="boot">Qayta urinish</button><div class="gap"></div>');
run(boot);
if (location.hash === '#music') openMusicShortcut();
