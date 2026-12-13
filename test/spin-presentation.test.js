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
  assert.match(app, /setTimeout\(resolve, 4000\)/);
  assert.match(app, /navigator\.vibrate\(\[80, 40, 120\]\)/);
  assert.match(css, /transition:transform 4s/);
  assert.match(css, /width:min\(86vw,360px\)/);
});

test('many prizes use compact labels and long names are wrapped', async () => {
  const app = await readFile(new URL('../js/app.js', import.meta.url), 'utf8');
  assert.match(app, /segmentAngle < 32/);
  assert.match(app, /function wrapSpinPrizeName/);
  assert.match(app, /spin-wheel-label-\$\{labelSize\}/);
  assert.match(app, /nameLines\.map/);
  assert.match(app, /function tangentSpinLabelAngle/);
});
