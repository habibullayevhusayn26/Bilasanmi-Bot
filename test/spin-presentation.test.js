import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';

test('spin opens first on Mini App launch unless already spun', async () => {
  const app = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /if \(launchSpin \|\| \(me\.spin && !me\.spin\.hasSpun\)\) return screens\.spin\(\);/);
});

test('spin deep link opens the wheel or prize result through the start parameter', async () => {
  const app = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /launchParams\.get\('startapp'\) === 'spin'/);
  assert.match(app, /tg\.initDataUnsafe && tg\.initDataUnsafe\.start_param === 'spin'/);
  assert.match(app, /if \(launchSpin \|\| \(me\.spin && !me\.spin\.hasSpun\)\) return screens\.spin\(\);/);
});

test('spin animation lasts four seconds and vibrates after stopping', async () => {
  const [app, css] = await Promise.all([
    readFile(new URL('../js/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../css/style.css', import.meta.url), 'utf8')
  ]);
  assert.match(app, /SPIN_TAU \* 6/);
  assert.match(app, /requestAnimationFrame\(frame\)/);
  assert.match(app, /4000/);
  assert.match(app, /navigator\.vibrate\(\[80, 40, 120\]\)/);
  assert.match(app, /playSpinTick/);
  assert.match(app, /playSpinFinishSound/);
  assert.match(app, /drawSpinWheel\(canvas, prizes, rotation\)/);
  assert.match(css, /width:min\(86vw,360px\)/);
});

test('many prizes use compact labels and long names are wrapped', async () => {
  const app = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /function wrapCanvasPrizeName/);
  assert.match(app, /drawSpinWheel/);
  assert.match(app, /ctx\.fillText/);
  assert.match(app, /SPIN_COLORS/);
  assert.doesNotMatch(app, /return lines\.slice\(0, 3\)/);
});

test('wheel segments have equal visual size regardless of prize percentages', async () => {
  const [app, standalone] = await Promise.all([
    readFile(new URL('../js/app.js', import.meta.url), 'utf8'),
    readFile(new URL('../js/spin-wheel.js', import.meta.url), 'utf8')
  ]);
  assert.match(app, /const equalSegmentAngle = SPIN_TAU \/ count/);
  assert.match(app, /const equalSegmentAngle = SPIN_TAU \/ prizes\.length/);
  assert.match(standalone, /const equalSegmentAngle = TAU \/ prizes\.length/);
  assert.doesNotMatch(app, /probabilityPercent \* SPIN_TAU \/ total/);
  assert.doesNotMatch(standalone, /probabilityPercent \* TAU \/ total/);
});

test('standalone spin wheel files are present and implement canvas rotation', async () => {
  const [html, js] = await Promise.all([
    readFile(new URL('../spin-wheel.html', import.meta.url), 'utf8'),
    readFile(new URL('../js/spin-wheel.js', import.meta.url), 'utf8')
  ]);
  assert.match(html, /<canvas id="spin-wheel"/);
  assert.match(html, /<button id="spin-center"/);
  assert.match(html, /<script src="\/js\/spin-wheel\.js"><\/script>/);
  assert.doesNotMatch(html, /<script>[\s\S]*const TAU/);
  assert.match(js, /list\.addEventListener\('input'/);
  assert.match(js, /list\.disabled = true/);
  assert.match(js, /requestAnimationFrame\(frame\)/);
  assert.match(js, /4000/);
  assert.match(js, /navigator\.vibrate/);
  assert.doesNotMatch(js, /lines\.slice\(0, 3\)/);
});
