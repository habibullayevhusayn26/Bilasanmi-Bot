const NEW_YEAR = true; // bayramdan keyin false qiling
const tree = () => !NEW_YEAR ? '' : '<img class="tree wreath" src="images/new-year-2027.png" alt="Happy New Year 2027">';

/* ---- Yengil va cheklangan bayram bezagi ---- */
document.getElementById('lights').remove();
const cv = document.getElementById('snow'), cx = cv.getContext('2d');
let W, H;
const size = () => { const d = devicePixelRatio || 1; W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); };
size(); addEventListener('resize', size);
const flakes = Array.from({ length: 10 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 2 + Math.random() * 4, v: .18 + Math.random() * .35, a: Math.random() * 6 }));
(function fall(t) {
  cx.clearRect(0, 0, W, H); cx.strokeStyle = '#BFE6F7'; cx.lineCap = 'round';
  for (const f of flakes) {
    f.y += f.v; f.a += .006; if (f.y > H + 12) { f.y = -12; f.x = Math.random() * W; }
    cx.save(); cx.translate(f.x + Math.sin(f.a * 3) * 8, f.y); cx.rotate(f.a); cx.globalAlpha = .12 + f.r / 30; cx.lineWidth = 1;
    cx.beginPath();
    for (let i = 0; i < 6; i++) { cx.moveTo(0, 0); cx.lineTo(0, -f.r); cx.moveTo(0, -f.r * .6); cx.lineTo(-f.r * .3, -f.r * .9); cx.moveTo(0, -f.r * .6); cx.lineTo(f.r * .3, -f.r * .9); cx.rotate(Math.PI / 3); }
    cx.stroke(); cx.restore();
  }
  requestAnimationFrame(fall);
})();

/* ---- Burchak bezaklari (yuborilgan rasmdan) ---- */
