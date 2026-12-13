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
  assert.match(app, /drawSpinWheel\(canvas, prizes, rotation\)/);
  assert.match(css, /width:min\(86vw,360px\)/);
});

test('many prizes use compact labels and long names are wrapped', async () => {
  const app = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /function wrapCanvasPrizeName/);
  assert.match(app, /drawSpinWheel/);
  assert.match(app, /ctx\.fillText/);
  assert.match(app, /SPIN_COLORS/);
});
