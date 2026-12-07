// Gera a capa do motion/reels (marketing/instagram/stories/tendidesk-whatsapp-oficial-capa.jpg).
// Uso: node capa.js
const fs = require('fs');
const path = require('path');
const { launch, serve } = require('./cdp');

const DIR = __dirname;
const OUT_DIR = path.join(DIR, '..', '..', 'stories');

async function main() {
  fs.copyFileSync(path.join(DIR, '..', '..', '..', '..', 'apps', 'web', 'public', 'brand', 'tendidesk-logo-branca.png'), path.join(DIR, 'logo-branca.png'));
  fs.mkdirSync(OUT_DIR, { recursive: true });
  const server = await serve(DIR, 8771);
  const browser = await launch({ width: 1080, height: 1920, port: 9341 });
  try {
    await browser.goto('http://127.0.0.1:8771/capa-campanha.html');
    await browser.evaluate(`Promise.all([
      '900 italic 100px Montserrat', '800 italic 36px Montserrat',
      '400 28px Inter', '500 28px Inter', '600 28px Inter', '700 28px Inter', '800 28px Inter',
    ].map(font => document.fonts.load(font))).then(() => document.fonts.ready).then(() => new Promise(r => setTimeout(r, 300)))`);
    const { data } = await browser.page('Page.captureScreenshot', { format: 'jpeg', quality: 95, captureBeyondViewport: false });
    const file = path.join(OUT_DIR, 'tendidesk-whatsapp-oficial-capa.jpg');
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log('ok', file);
  } finally {
    browser.close();
    server.close();
  }
}

main().then(() => process.exit(0)).catch(error => { console.error(error); process.exit(1); });
