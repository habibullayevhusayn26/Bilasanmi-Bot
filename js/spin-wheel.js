(() => {
  const TAU = Math.PI * 2;
  const COLORS = [
    '#427BB4', '#D92B56', '#F47A32', '#D43A4B', '#21A5A3',
    '#7B50B2', '#D83A63', '#6FAF43', '#4D79B8', '#A53B73',
    '#2BA7A0', '#D34D54'
  ];
  const canvas = document.getElementById('spin-wheel');
  const centerButton = document.getElementById('spin-center');
  const result = document.getElementById('spin-result');
  const ctx = canvas.getContext('2d');
  let rotation = 0;

  const list = document.getElementById('spin-list');
  let prizes = [];
  let spinning = false;
  let audioContext = null;
  let lastTickIndex = -1;

  function getAudioContext() {
    if (!audioContext) {
      const AudioContextClass = window.AudioContext || window.webkitAudioContext;
      if (!AudioContextClass) return null;
      audioContext = new AudioContextClass();
    }
    if (audioContext.state === 'suspended') void audioContext.resume();
    return audioContext;
  }

  function playTick(progress = 1) {
    const context = getAudioContext();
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

  function playFinishSound() {
    const context = getAudioContext();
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

  function readPrizes() {
    prizes = list.value
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line, id) => {
        const match = line.match(/^(.*?)\s*:\s*(\d+(?:\.\d+)?)\s*%?$/);
        return {
          id,
          name: match ? match[1].trim() : line,
          probabilityPercent: match ? Number(match[2]) : 10
        };
      })
      .filter((prize) => prize.name && prize.probabilityPercent > 0);
    centerButton.disabled = spinning || prizes.length < 2;
  }

  function wrapName(name, maxCharacters) {
    const words = String(name).trim().replace(/\s+/g, ' ').split(' ');
    const lines = [];
    let line = '';
    for (const word of words) {
      const next = line ? `${line} ${word}` : word;
      if (next.length <= maxCharacters) line = next;
      else {
        if (line) lines.push(line);
        line = word;
      }
    }
    if (line) lines.push(line);
    return lines;
  }

  function draw() {
    const size = canvas.width;
    const center = size / 2;
    const radius = size * 0.48;
    ctx.clearRect(0, 0, size, size);
    ctx.beginPath();
    ctx.arc(center, center, radius, 0, TAU);
    ctx.fillStyle = '#10162A';
    ctx.fill();

    if (!prizes.length) {
      ctx.beginPath();
      ctx.arc(center, center, radius * 0.19, 0, TAU);
      ctx.fillStyle = '#09182F';
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 12;
      ctx.stroke();
      return;
    }
    const equalSegmentAngle = TAU / prizes.length;
    let angle = rotation;
    prizes.forEach((prize, index) => {
      const segmentAngle = equalSegmentAngle;
      const end = angle + segmentAngle;
      ctx.beginPath();
      ctx.moveTo(center, center);
      ctx.arc(center, center, radius, angle, end);
      ctx.closePath();
      ctx.fillStyle = COLORS[index % COLORS.length];
      ctx.fill();
      ctx.strokeStyle = '#FFFFFF';
      ctx.lineWidth = 5;
      ctx.stroke();

      const middle = angle + segmentAngle / 2;
      const lines = wrapName(
        prize.name,
        prizes.length <= 6 ? 18 : 11
      );
      const fontSize = Math.max(
        14,
        Math.min(
          prizes.length <= 6 ? 32 : 25,
          32 - (lines.length - 1) * 3
        )
      );
      const labelRadius = radius * 0.66;
      ctx.save();
      ctx.translate(
        center + Math.cos(middle) * labelRadius,
        center + Math.sin(middle) * labelRadius
      );
      ctx.rotate(middle);
      if (middle > Math.PI / 2 && middle < Math.PI * 1.5) ctx.rotate(Math.PI);
      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = `900 ${fontSize}px system-ui, sans-serif`;
      ctx.shadowColor = '#00000033';
      ctx.shadowBlur = 2;
      const lineHeight = fontSize * 1.08;
      const firstY = -((lines.length - 1) * lineHeight) / 2;
      lines.forEach((line, lineIndex) => {
        ctx.fillText(line, 0, firstY + lineIndex * lineHeight, radius * 0.58);
      });
      ctx.restore();
      angle = end;
    });

    ctx.beginPath();
    ctx.arc(center, center, radius * 0.19, 0, TAU);
    ctx.fillStyle = '#09182F';
    ctx.fill();
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 12;
    ctx.stroke();
  }

  function choosePrize() {
    const total = prizes.reduce((sum, prize) => sum + prize.probabilityPercent, 0);
    let value = Math.floor(Math.random() * total);
    for (const prize of prizes) {
      if (value < prize.probabilityPercent) return prize;
      value -= prize.probabilityPercent;
    }
    return prizes[prizes.length - 1];
  }

  centerButton.addEventListener('click', () => {
    if (spinning) return;
    spinning = true;
    centerButton.disabled = true;
    list.disabled = true;
    result.textContent = 'Aylanmoqda...';
    const winner = choosePrize();
    let start = 0;
    let winnerMiddle = 0;
    const equalSegmentAngle = TAU / prizes.length;
    for (const prize of prizes) {
      const segment = equalSegmentAngle;
      if (prize.id === winner.id) {
        winnerMiddle = start + segment / 2;
        break;
      }
      start += segment;
    }
    const target = -Math.PI / 2 - winnerMiddle;
    const targetMod = ((target % TAU) + TAU) % TAU;
    const from = rotation;
    const delta = TAU * 6 + (((targetMod - from) % TAU) + TAU) % TAU;
    const duration = 6000;
    let startedAt = null;
    lastTickIndex = -1;

    function frame(now) {
      startedAt ??= now;
      const progress = Math.min((now - startedAt) / duration, 1);
      rotation = from + delta * (1 - Math.pow(1 - progress, 4));
      const tickIndex = Math.floor(
        ((((rotation % TAU) + TAU) % TAU) / equalSegmentAngle)
      );
      if (tickIndex !== lastTickIndex) {
        playTick(progress);
        lastTickIndex = tickIndex;
      }
      draw();
      if (progress < 1) {
        requestAnimationFrame(frame);
      } else {
        result.textContent = `🎉 ${winner.name}`;
        playFinishSound();
        if (typeof navigator.vibrate === 'function') navigator.vibrate([80, 40, 120]);
        spinning = false;
        centerButton.disabled = false;
        list.disabled = false;
      }
    }
    requestAnimationFrame(frame);
  });

  list.addEventListener('input', () => {
    if (spinning) return;
    readPrizes();
    draw();
  });
  readPrizes();
  draw();
})();
