const MIN = 5, MAX = 15;
const tg = window.Telegram && window.Telegram.WebApp;
if (tg) { try { tg.ready(); tg.expand(); tg.setHeaderColor('#09182F'); tg.setBackgroundColor('#09182F'); } catch (e) {} }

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
let me, bot, quiz, draft, editing, play, busy = false, pendingLetterText = '';
let spinAudioContext = null;
let lastSpinTickIndex = -1;

function getSpinAudioContext() {
  if (!spinAudioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) return null;
    spinAudioContext = new AudioContextClass();
  }
  if (spinAudioContext.state === 'suspended') void spinAudioContext.resume();
  return spinAudioContext;
}

function playSpinTick(progress = 1) {
  const context = getSpinAudioContext();
  if (!context) return;
  const oscillator = context.createOscillator();
  const gain = context.createGain();
  oscillator.type = 'triangle';
  oscillator.frequency.setValueAtTime(420 + progress * 220, context.currentTime);
  gain.gain.setValueAtTime(0.0001, context.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.09, context.currentTime + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.055);
  oscillator.connect(gain);
  gain.connect(context.destination);
  oscillator.start(context.currentTime);
  oscillator.stop(context.currentTime + 0.06);
}

function playSpinFinishSound() {
  const context = getSpinAudioContext();
  if (!context) return;
  [523.25, 659.25, 783.99].forEach((frequency, index) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    const start = context.currentTime + index * 0.09;
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency, start);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(0.11, start + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.22);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(start);
    oscillator.stop(start + 0.23);
  });
}
const launchParams = new URLSearchParams(location.search);
const startId = launchParams.get('quiz') || '';
const launchLetterId = launchParams.get('letter') || '';
const launchSpin = launchParams.get('startapp') === 'spin' ||
  launchParams.get('tgWebAppStartParam') === 'spin' ||
  (tg && tg.initDataUnsafe && tg.initDataUnsafe.start_param === 'spin');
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
const pct = (s, n) => Math.round(s * 100 / n);
const back = '<button class="link" data-a="home" style="align-self:flex-start">‹ Bosh sahifa</button>';
const hasCorrectAnswer = question => Number.isInteger(question.right) &&
  question.right >= 0 && question.right < question.options.length;
const referralLink = () => `https://t.me/${bot}?start=ref_${me.id}`;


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

function updateMusicToggle() {
  const isPlaying = !musicAudio.paused;
  const label = isPlaying ? 'Musiqa yoqilgan — o‘chirish' : 'Musiqani yoqish';
  musicToggle.textContent = isPlaying ? '♫' : '♪';
  musicToggle.setAttribute('aria-label', label);
  musicToggle.title = label;
  musicToggle.dataset.state = isPlaying ? 'playing' : 'paused';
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
    updateMusicToggle();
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
  updateMusicToggle();
  saveMusicPreferences();
});
musicAudio.addEventListener('ended', () => {
  playingTrackId = null;
  renderMusicTracks();
  updateMusicToggle();
  saveMusicPreferences();
});
musicAudio.addEventListener('error', () => {
  const track = MUSIC.find(item => item.id === activeTrackId);
  if (!track) return;
  audioFailureReported = true;
  playingTrackId = null;
  renderMusicTracks();
  updateMusicToggle();
  toast(`${track.title} musiqasini yuklab yoki ijro etib bo‘lmadi.`);
});
updateMusicToggle();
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

function referralProgress() {
  const referrals = me?.referrals || [];
  const count = Math.min(referrals.length, 5);
  const goal = 5;
  const circles = Array.from({ length: goal }, (_, index) => {
    const referral = referrals[index];
    const initial = referral ? Array.from(referral.name.trim())[0] || 'D' : '';
    return `<span class="referral-avatar ${referral ? 'filled' : ''}" title="${esc(referral?.name || 'Do‘st taklif qilish uchun bosing')}" aria-label="${esc(referral?.name || 'Bo‘sh — do‘st taklif qiling')}">${esc(referral ? initial : '+')}</span>`;
  }).join('');
  return `<div class="referral-card" data-a="referrals">
    <div class="referral-card-head"><b>Do‘stlarni taklif qilish</b><span>${count}/${goal}</span></div>
    <div class="referral-avatars">${circles}</div>
  </div>`;
}

function spinWheel(prizes) {
  return { prizes };
}

const SPIN_COLORS = [
  '#427BB4',
  '#D92B56',
  '#F47A32',
  '#D43A4B',
  '#21A5A3',
  '#7B50B2',
  '#D83A63',
  '#6FAF43',
  '#4D79B8',
  '#A53B73',
  '#2BA7A0',
  '#D34D54'
];
const SPIN_TAU = Math.PI * 2;

function wrapCanvasPrizeName(name, maxCharacters) {
  const text = String(name || 'Sovrin').replace(/\s+/g, ' ').trim();
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const next = line ? `${line} ${word}` : word;
    if (next.length <= maxCharacters) {
      line = next;
    } else {
      if (line) lines.push(line);
      line = word;
    }
  }
  if (line) lines.push(line);
  if (!lines.length) return [text];
  return lines;
}

function drawSpinWheel(canvas, prizes, rotation = 0) {
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const center = size / 2;
  const radius = size * 0.48;
  ctx.clearRect(0, 0, size, size);
  ctx.save();
  ctx.beginPath();
  ctx.arc(center, center, radius, 0, SPIN_TAU);
  ctx.fillStyle = '#10162A';
  ctx.fill();
  ctx.restore();

  const count = prizes.length;
  if (!count) return;
  const equalSegmentAngle = SPIN_TAU / count;
  let angle = rotation;
  prizes.forEach((prize, index) => {
    const segmentAngle = equalSegmentAngle;
    const end = angle + segmentAngle;
    ctx.beginPath();
    ctx.moveTo(center, center);
    ctx.arc(center, center, radius, angle, end);
    ctx.closePath();
    ctx.fillStyle = SPIN_COLORS[index % SPIN_COLORS.length];
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 5;
    ctx.stroke();

    const middle = angle + segmentAngle / 2;
    const maxCharacters = count <= 6 ? 18 : count <= 8 ? 14 : 11;
    const lines = wrapCanvasPrizeName(prize.name, maxCharacters);
    const fontSize = Math.max(
      14,
      Math.min(
        count <= 6 ? 32 : count <= 8 ? 28 : count <= 10 ? 24 : 20,
        32 - (lines.length - 1) * 3
      )
    );
    ctx.save();
    const labelRadius = radius * 0.66;
    ctx.translate(
      center + Math.cos(middle) * labelRadius,
      center + Math.sin(middle) * labelRadius
    );
    ctx.rotate(middle);
    if (middle > Math.PI / 2 && middle < Math.PI * 1.5) ctx.rotate(Math.PI);
    ctx.fillStyle = '#FFFFFF';
    ctx.shadowColor = '#00000033';
    ctx.shadowBlur = 2;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
    const lineHeight = fontSize * 1.08;
    const firstLineY = -((lines.length - 1) * lineHeight) / 2;
    lines.forEach((line, lineIndex) => {
      ctx.fillText(line, 0, firstLineY + lineIndex * lineHeight, radius * 0.58);
    });
    ctx.restore();
    angle = end;
  });

  ctx.beginPath();
  ctx.arc(center, center, radius * 0.19, 0, SPIN_TAU);
  ctx.fillStyle = '#10162A';
  ctx.fill();
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#FFFFFF';
  ctx.stroke();
}

function spinHomeCard() {
  const spin = me?.spin;
  if (!spin) return '';
  const count = Math.min(spin.friendSpinCount, spin.friendsRequired);
  const title = spin.hasSpun ? `🏆 ${esc(spin.prizeName)}` : '🎡 Bepul spin barabani';
  const description = spin.claimRequested
    ? 'Sovrin olish so‘rovingiz adminga yuborildi.'
    : spin.hasSpun
      ? `Sovrinni olish uchun do‘stlaringiz ${count}/${spin.friendsRequired} tasi spin qilishi kerak.`
      : 'Bir marta aylantiring va sovriningizni yutib oling!';
  const canOpenWheel = spin.probabilitiesConfigured && spin.prizes.length > 0;
  const button = spin.claimRequested
    ? 'So‘rov yuborildi'
    : spin.canClaim
      ? 'Sovrinni olish'
      : spin.hasSpun
        ? 'Barabanni ochish'
        : !spin.probabilitiesConfigured
          ? 'Baraban sozlanmoqda'
          : 'Sovrinlar hozircha yo‘q';
  const action = spin.canClaim && !spin.claimRequested ? 'claimSpin' : 'spin';
  return `<section class="spin-home">
    <div><b>${title}</b><p>${description}</p></div>
    ${spin.hasSpun && !spin.claimRequested ? `<div class="spin-progress"><i style="width:${count * 20}%"></i></div>` : ''}
    <button class="btn gold" data-a="${action}" ${!spin.hasSpun && !canOpenWheel ? 'disabled' : ''}>${button}</button>
  </section>`;
}

const screens = {
  home() {
    show(`${profile()}
    <div class="hero"><h1>Do‘stlaring seni qanchalik biladi?</h1><p>O‘zing haqingda test tuz, linkni yubor va natijalarni ko‘r.</p>
    <button class="btn gold" data-a="new">+ Yangi test tuzish</button></div>
    ${referralProgress()}
    ${spinHomeCard()}
    <button class="btn line" data-a="letters">💌 Yopiq maktublar${me.receivedLetters?.length ? ` · ${me.receivedLetters.length}` : ''}</button>
    <h2>Mening testlarim</h2>
    ${me.quizzes.map(q => `<button class="card row quiz-row" data-a="open" data-v="${esc(q.id)}"><span><b>${esc(q.title)}</b><br><span class="muted">${q.count} ta savol · ${q.published ? q.attempts + ' do‘st yechdi' : 'qoralama'}</span></span><b>›</b></button>`).join('') || '<p class="muted">Hali test yo‘q. Birinchisini tuz!</p>'}
    ${me.quizzes.length ? '<div class="scroll-cue" aria-hidden="true"><span>›</span> Pastga surish mumkin</div>' : ''}
    <div class="gap"></div>${tree()}`);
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
  referrals() {
    const referrals = me?.referrals || [];
    const goal = 5;
    const count = Math.min(referrals.length, goal);
    const circles = Array.from({ length: goal }, (_, index) => {
      const referral = referrals[index];
      const initial = referral ? Array.from(referral.name.trim())[0] || 'D' : '';
      return `<div class="referral-step ${referral ? 'active' : ''}">
        <span class="referral-avatar ${referral ? 'filled' : ''}">${esc(referral ? initial : '+')}</span>
        <span>${esc(referral?.name || 'Kutilyapti')}</span>
      </div>`;
    }).join('');
    show(`${back}
      <h1 class="center">Do‘stlarni taklif qilish</h1>
      <p class="center muted">5 ta do‘stni botga taklif qiling va Yangi yil bonusini oching.</p>
      <div class="referral-progress"><i style="width:${Math.min(100, count * 100 / goal)}%"></i></div>
      <div class="referral-list">${circles}</div>
      <div class="hero center referral-bonus ${count >= goal ? 'unlocked' : ''}">
        <h2>${count >= goal ? 'BONUS ochildi!' : 'Yangi yil bonusi'}</h2>
        <div class="bonus-gift">🎁</div>
        <p>${count >= goal ? 'Siz 5 ta do‘stni taklif qildingiz.' : `${goal - count} ta do‘st qoldi`}</p>
      </div>
      <div class="referral-actions">
        <button class="btn gold" data-a="shareReferralStory">Story qo‘yish</button>
        <button class="btn" data-a="shareReferralFriend">Do‘stlarga yozish</button>
        <button class="btn" data-a="shareReferralGroup">Guruhga ulashish</button>
        <button class="btn line" data-a="copyReferral">Havolani nusxalash</button>
      </div>`);
  },
  letters() {
    const received = me?.receivedLetters || [];
    const sent = me?.sentLetters || [];
    const now = Date.now();
    const cards = received.map(letter => {
      const unlocked = new Date(letter.unlockAt).getTime() <= now;
      const unlockText = new Date(letter.unlockAt).toLocaleString('uz-UZ', {
        timeZone: 'Asia/Tashkent', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
      });
      return `<button class="card letter-card ${unlocked ? 'unlocked' : 'sealed'}" data-a="${unlocked ? 'openLetter' : 'letterLocked'}" data-v="${esc(letter.id)}">
        <span class="letter-icon">${unlocked ? '💌' : '🔒'}</span>
        <span><b>${esc(letter.senderName)} maktubi</b><br><span class="muted">${unlocked ? 'Ochishga tayyor' : `${unlockText} da ochiladi`}</span></span>
      </button>`;
    }).join('');
    show(`${back}
      <h1 class="center">Yopiq maktublar</h1>
      <p class="center muted">Maktublar 31-dekabr soat 23:59 da birgalikda ochiladi.</p>
      ${cards || '<div class="card center muted">Hali maktub kelmadi.</div>'}
      ${sent.length ? `<h2>Yuborgan maktublarim</h2>${sent.map(letter => `<div class="card"><b>${letter.recipientCount} do‘stga yuborildi</b><div class="muted">31-dekabr 23:59 da ochiladi</div></div>`).join('')}` : ''}
      <button class="btn gold" data-a="newLetter">Do‘stga maktub yozish</button>`);
  },
  letterForm() {
    show(`${back}
      <h1>Maktub yozing</h1>
      <p class="muted">Avval maktubni yozing, keyin uni oladigan bitta do‘stni tanlaysiz. Maktub 31-dekabr soat 23:59 gacha yashirin qoladi.</p>
      <textarea id="letter-text" class="field letter-text" rows="8" maxlength="1000" placeholder="Do‘stingiz uchun Yangi yil maktubi…" aria-label="Maktub matni">${esc(pendingLetterText)}</textarea>
      <div class="muted"><span id="letter-count">${pendingLetterText.length}</span>/1000 belgi</div>
      <button class="btn gold" data-a="sendLetter">Maktubni yuborish</button>`);
  },
  letterRecipient() {
    const referrals = me?.referrals || [];
    show(`<button class="link" data-a="letterForm" style="align-self:flex-start">‹ Maktubni tahrirlash</button>
      <h1 class="center">Bitta do‘stni tanlang</h1>
      <p class="center muted">Maktub faqat tanlangan do‘stingizga yuboriladi.</p>
      ${referrals.length
        ? `<label class="muted" for="letter-recipient">Qabul qiluvchi</label>
          <select id="letter-recipient" class="field">
            <option value="">Do‘stni tanlang</option>
            ${referrals.map(referral => `<option value="${esc(referral.id)}">${esc(referral.name)}</option>`).join('')}
          </select>
          <button class="btn gold" data-a="sendLetterToFriend">Tanlangan do‘stga yuborish</button>`
        : '<div class="card center muted">Hozircha tanlaydigan do‘stingiz yo‘q. Avval do‘st taklif qiling.</div>'}`);
  },
  spin() {
    const spin = me?.spin;
    if (!spin) return toast('Spin ma’lumoti yuklanmadi.');
    if (spin.hasSpun) {
      const count = Math.min(spin.friendSpinCount, spin.friendsRequired);
      show(`${back}
        <h1 class="center">🎉 Sizning sovriningiz</h1>
        <div class="hero center spin-result"><div class="spin-prize-icon">🏆</div><h2>${esc(spin.prizeName)}</h2>
          <p>${spin.claimRequested ? 'Sovrin olish so‘rovingiz adminga yuborildi.' : 'Sovrinni olish uchun 5 ta yangi do‘stingiz ham spin qilishi kerak.'}</p>
        </div>
        <div class="card">
          <b>Do‘stlar vazifasi: ${count}/${spin.friendsRequired}</b>
          <div class="spin-progress"><i style="width:${count * 20}%"></i></div>
          <p class="muted">Faqat botga birinchi marta taklif havolasi orqali kirib, bepul spin qilgan do‘stlar hisoblanadi. Sovrinni olish uchun majburiy kanallarga ham obuna bo‘ling.</p>
        </div>
        ${spin.canClaim && !spin.claimRequested
          ? '<button class="btn gold" data-a="claimSpin">🎁 Sovrinni olish uchun so‘rov yuborish</button>'
          : count < spin.friendsRequired && !spin.claimRequested
            ? '<button class="btn gold" data-a="referrals">Do‘stlarni taklif qilish</button><button class="btn line" data-a="refreshSpin">Vazifani tekshirish</button>'
            : ''}
        <button class="btn line" data-a="home">Bosh sahifa</button>`);
      return;
    }
    show(`${back}
      <h1 class="center">🎡 Bepul spin barabani</h1>
      ${me.isAdmin ? '<p class="center muted">Admin sinov rejimi: barabanni cheksiz aylantirishingiz mumkin.</p>' : ''}
      <p class="center muted">Barabanni bir marta aylantiring — sovriningizni yutib oling!</p>
      ${spin.probabilitiesConfigured && spin.prizes.length
        ? `<div class="spin-wheel-wrap"><div class="spin-pointer"></div>
            <canvas id="spin-wheel" class="spin-wheel" width="1000" height="1000" aria-label="Sovrinlar barabani"></canvas>
            <button class="spin-wheel-hub" type="button" data-a="spinNow" aria-label="Barabanni aylantirish">SPIN</button>
          </div>
          <p class="center muted">Sovrinni olish uchun majburiy kanallarga obuna bo‘ling va sizni taklif havolasi orqali ilk bor topgan 5 ta do‘stingiz ham spin qilsin.</p>
          <button class="btn gold" data-a="spinNow">🎡 Aylantirish</button>`
        : `<div class="card center muted">${spin.probabilitiesConfigured ? 'Hozircha sovrinlar qolmagan. Keyinroq qayta urinib ko‘ring.' : 'Baraban sovrinlari sozlanmoqda. Keyinroq qayta urinib ko‘ring.'}</div>`}
      <button class="btn line" data-a="home">Bosh sahifa</button>`);
    const canvas = document.getElementById('spin-wheel');
    drawSpinWheel(canvas, spin.prizes, 0);
  },
  openLetter(id) {
    const letter = (me?.receivedLetters || []).find(item => item.id === id);
    if (!letter) return toast('Maktub topilmadi.');
    if (!letter.unlocked) return toast('Maktub hali ochilmagan.');
    show(`${back}<h1 class="center">${esc(letter.senderName)} maktubi</h1>
      <div class="card letter-content">${esc(letter.text).replace(/\n/g, '<br>')}</div>
      <button class="btn" data-a="letters">Maktublarga qaytish</button>`);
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
async function boot() {
  if (!(tg && tg.initData)) { // brauzerda ochilsa: faqat ko'rinish
    me = {
      id: 'demo',
      name: 'Aziz',
      referrals: [],
      receivedLetters: [],
      sentLetters: [],
      quizzes: [],
      spin: {
        hasSpun: false,
        friendSpinCount: 0,
        friendsRequired: 5,
        probabilitiesConfigured: true,
        claimRequested: false,
        canClaim: false,
        prizes: [
          { id: 'demo-1', name: 'Bonus', probabilityPercent: 60, remaining: 10 },
          { id: 'demo-2', name: 'Sovrin', probabilityPercent: 140, remaining: 5 }
        ]
      }
    };
    screens.spin();
    return toast('Ko‘rish rejimi: saqlash faqat Telegram ichida ishlaydi');
  }
  if (startId) return openQuiz(startId);
  me = await api('me');
  if (launchLetterId) {
    if (me.receivedLetters?.some(letter => letter.id === launchLetterId)) return screens.openLetter(launchLetterId);
  }
  if (launchSpin || (me.spin && !me.spin.hasSpun)) return screens.spin();
  screens.home();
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
  referrals: screens.referrals,
  letters: screens.letters,
  letterForm: screens.letterForm,
  spin: screens.spin,
  newLetter() {
    pendingLetterText = '';
    screens.letterForm();
  },
  openLetter(id) { screens.openLetter(String(id)); },
  letterLocked() { toast('Maktub 31-dekabr 23:59 da ochiladi.'); },
  sendLetter() {
    const text = document.getElementById('letter-text')?.value.trim();
    if (!text) return toast('Maktub matnini yozing.');
    pendingLetterText = text;
    screens.letterRecipient();
  },
  async sendLetterToFriend() {
    const recipientId = document.getElementById('letter-recipient')?.value;
    if (!recipientId) return toast('Maktub yuborish uchun bitta do‘stni tanlang.');
    const result = await api('letter-send', { text: pendingLetterText, recipientId });
    pendingLetterText = '';
    me = await api('me');
    screens.letters();
    toast(result.recipientCount === 1 ? 'Maktub bitta do‘stga yuborildi.' : 'Maktub yuborildi.');
  },
  async spinNow() {
    const wheelButton = document.querySelector('[data-a="spinNow"]');
    if (wheelButton) wheelButton.disabled = true;
    const result = await api('spin');
    const canvas = document.getElementById('spin-wheel');
    if (!canvas) return;
    const prizes = me.spin.prizes;
    const equalSegmentAngle = SPIN_TAU / prizes.length;
    let start = 0;
    let winnerMiddle = 0;
    for (const prize of prizes) {
      const angle = equalSegmentAngle;
      if (prize.id === result.prizeId) {
        winnerMiddle = start + angle / 2;
        break;
      }
      start += angle;
    }
    const target = -Math.PI / 2 - winnerMiddle;
    const targetMod = ((target % SPIN_TAU) + SPIN_TAU) % SPIN_TAU;
    const delta = SPIN_TAU * 6 + targetMod;
    let startedAt = null;
    lastSpinTickIndex = -1;
    await new Promise((resolve) => {
      function frame(now) {
        startedAt ??= now;
        const progress = Math.min((now - startedAt) / 6000, 1);
        const rotation = delta * (1 - Math.pow(1 - progress, 4));
        const tickIndex = Math.floor(
          ((((rotation % SPIN_TAU) + SPIN_TAU) % SPIN_TAU) / equalSegmentAngle)
        );
        if (tickIndex !== lastSpinTickIndex) {
          playSpinTick(progress);
          lastSpinTickIndex = tickIndex;
        }
        drawSpinWheel(canvas, prizes, rotation);
        if (progress < 1) requestAnimationFrame(frame);
        else resolve();
      }
      requestAnimationFrame(frame);
    });
    if (typeof navigator.vibrate === 'function') navigator.vibrate([80, 40, 120]);
    playSpinFinishSound();
    me = await api('me');
    screens.spin();
  },
  async claimSpin() {
    await api('spin-claim');
    me = await api('me');
    screens.spin();
    toast('Sovrin olish so‘rovingiz adminga yuborildi.');
  },
  async refreshSpin() {
    me = await api('me');
    screens.spin();
  },
  copyReferral() {
    (navigator.clipboard ? navigator.clipboard.writeText(referralLink()) : Promise.reject())
      .then(() => toast('Taklif havolasi nusxalandi'), () => toast('Havolani qo‘lda nusxalang'));
  },
  shareReferralStory() {
    const mediaUrl = new URL('assets/referral-story.png', location.href).toString();
    if (tg && typeof tg.shareToStory === 'function') {
      tg.shareToStory(mediaUrl, {
        text: 'Meni bilasanmi?',
        widget_link: {
          url: referralLink(),
          name: 'Botni ochish'
        }
      });
      return;
    }
    const url = 'https://t.me/share/url?url=' + encodeURIComponent(referralLink()) +
      '&text=' + encodeURIComponent('Meni bilasanmi? Botni och va 5 do‘stga taklif qil!');
    window.open(url, '_blank');
  },
  shareReferralFriend() {
    const text = `🎁 Yangi yil bonusi!\n\n“Meni bilasanmi?” botiga qo‘shil, mening do‘stlarim orasidagi o‘rnini bilib ko‘r:\n${referralLink()}`;
    const url = 'https://t.me/share/url?url=' + encodeURIComponent(referralLink()) +
      '&text=' + encodeURIComponent(text);
    tg ? tg.openTelegramLink(url) : window.open(url, '_blank');
  },
  shareReferralGroup() {
    const url = 'https://t.me/share/url?url=' + encodeURIComponent(referralLink()) +
      '&text=' + encodeURIComponent('Yangi yil archingni ochamiz! Ushbu botga qo‘shil!');
    tg ? tg.openTelegramLink(url) : window.open(url, '_blank');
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
app.addEventListener('input', e => {
  if (e.target.id === 'letter-text') {
    const counter = document.getElementById('letter-count');
    if (counter) counter.textContent = String(e.target.value.length);
  }
});

show('<div class="gap"></div><p class="center">Yuklanmoqda… ❄️</p><button class="btn line" data-a="boot">Qayta urinish</button><div class="gap"></div>');
run(boot);
if (location.hash === '#music') openMusicShortcut();
