// Gera o story da campanha "WhatsApp Marketing com conexão oficial da Meta".
//   node render-campanha.js previa 1,4.5,8    -> JPEGs de alguns instantes (para revisar)
//   node render-campanha.js video              -> marketing/instagram/stories/tendidesk-whatsapp-oficial.mp4
// Mesmo mecanismo do render.js (DevTools Protocol + WebCodecs), só que para story-campanha.html.
const fs = require('fs');
const path = require('path');
const { launch, serve } = require('./cdp');

const DIR = __dirname;
const OUT_DIR = path.join(DIR, '..', '..', 'stories');
const FPS = 30;

async function main() {
  const [mode = 'previa', times = '0.5,2.2,4.5,6.5,8.5'] = process.argv.slice(2);
  fs.copyFileSync(path.join(DIR, '..', '..', '..', '..', 'apps', 'web', 'public', 'brand', 'tendidesk-logo-branca.png'), path.join(DIR, 'logo-branca.png'));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = await serve(DIR, 8766);
  const browser = await launch({ width: 1080, height: 1920, port: 9336 });
  try {
    await browser.goto('http://127.0.0.1:8766/story-campanha.html');
    await browser.evaluate(`Promise.all([
      '900 italic 94px Montserrat', '800 italic 34px Montserrat',
      '400 28px Inter', '500 28px Inter', '600 28px Inter', '700 28px Inter', '800 28px Inter',
    ].map(font => document.fonts.load(font))).then(() => document.fonts.ready).then(() => new Promise(r => setTimeout(r, 400)))`);
    const shot = async t => {
      await browser.evaluate(`seek(${t}); new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))`);
      const { data } = await browser.page('Page.captureScreenshot', { format: 'jpeg', quality: 93, captureBeyondViewport: false });
      return data;
    };

    if (mode === 'previa') {
      for (const t of times.split(',').map(Number)) {
        const file = path.join(OUT_DIR, `previa-campanha-${String(t).replace('.', '_')}s.jpg`);
        fs.writeFileSync(file, Buffer.from(await shot(t), 'base64'));
        console.log('ok', path.basename(file));
      }
      return;
    }

    const framesDir = path.join(DIR, 'frames');
    fs.rmSync(framesDir, { recursive: true, force: true });
    fs.mkdirSync(framesDir);
    const duration = await browser.evaluate('window.DURATION');
    const total = Math.round(duration * FPS);
    for (let i = 0; i < total; i++) {
      fs.writeFileSync(path.join(framesDir, `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(await shot(i / FPS), 'base64'));
      if (i % 60 === 0) console.log(`quadro ${i}/${total}`);
    }

    await browser.goto(`http://127.0.0.1:8766/encoder.html?n=${total}&fps=${FPS}`);
    const base64 = await browser.evaluate('record()');
    const file = path.join(OUT_DIR, 'tendidesk-whatsapp-oficial.mp4');
    fs.writeFileSync(file, Buffer.from(base64, 'base64'));
    console.log('vídeo', file, Math.round(fs.statSync(file).size / 1024), 'KB');
    if (!process.env.KEEP_FRAMES) fs.rmSync(framesDir, { recursive: true, force: true });
  } finally {
    browser.close();
    server.close();
  }
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
