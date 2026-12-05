const NEW_YEAR = true; // bayramdan keyin false qiling
const tree = () => !NEW_YEAR ? '' : '<img class="tree wreath" src="images/new-year-2027.png" alt="Happy New Year 2027">';

/* ---- Gulchambar va qor ---- */
if (NEW_YEAR) document.getElementById('lights').innerHTML = Array.from({ length: 13 }, (_, i) => `<i style="--c:${['#FF6B6B','#FFD27A','#6FE0A8','#BFE6F7'][i % 4]};--d:-${(i % 4) * .45}s"></i>`).join('');
else document.getElementById('lights').remove();
const cv = document.getElementById('snow'), cx = cv.getContext('2d');
let W, H;
const size = () => { const d = devicePixelRatio || 1; W = innerWidth; H = innerHeight; cv.width = W * d; cv.height = H * d; cx.setTransform(d, 0, 0, d, 0, 0); };
size(); addEventListener('resize', size);
const flakes = Array.from({ length: 36 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: 3 + Math.random() * 8, v: .25 + Math.random() * .7, a: Math.random() * 6 }));
(function fall(t) {
  cx.clearRect(0, 0, W, H); cx.strokeStyle = '#BFE6F7'; cx.lineCap = 'round';
  for (const f of flakes) {
    f.y += f.v; f.a += .006; if (f.y > H + 12) { f.y = -12; f.x = Math.random() * W; }
    cx.save(); cx.translate(f.x + Math.sin(f.a * 3) * 8, f.y); cx.rotate(f.a); cx.globalAlpha = .2 + f.r / 22; cx.lineWidth = Math.max(1, f.r / 7);
    cx.beginPath();
    for (let i = 0; i < 6; i++) { cx.moveTo(0, 0); cx.lineTo(0, -f.r); cx.moveTo(0, -f.r * .6); cx.lineTo(-f.r * .3, -f.r * .9); cx.moveTo(0, -f.r * .6); cx.lineTo(f.r * .3, -f.r * .9); cx.rotate(Math.PI / 3); }
    cx.stroke(); cx.restore();
  }
  requestAnimationFrame(fall);
})();

/* ---- Burchak bezaklari (yuborilgan rasmdan) ---- */
if (NEW_YEAR) {
  [['top:0;left:0', 74, 'images/corner-top-left.png'], ['bottom:0;right:0', 112, 'images/corner-bottom-right.png']].forEach(([pos, w, src]) =>
    document.body.insertAdjacentHTML('beforeend', `<img class="corner" alt="" src="${src}" style="${pos};width:${w}px">`));
}
