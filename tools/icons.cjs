// Draws the Home Screen icons: a broom on a white disc, on each person's colour from chores.json,
// plus one for the house. Run `node tools/icons.cjs` after changing a colour, then deploy.
// Needs Playwright with Chromium on the machine that runs it; the board itself does not.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'chores.json'), 'utf8'));
const out = path.join(__dirname, '..', 'public', 'icons');
const icons = config.people.map((p) => ({ file: p.id, color: p.color })).concat([{ file: 'house', color: '#1d2128' }]);

function page(icon, size) {
  const disc = Math.round(size * 0.78);
  const center = 'display:flex;align-items:center;justify-content:center;';
  return '<body style="margin:0"><div style="width:' + size + 'px;height:' + size + 'px;' + center + 'background:' + icon.color + '">'
    + '<div style="width:' + disc + 'px;height:' + disc + 'px;border-radius:50%;background:#fff;' + center
    + 'font:' + Math.round(size * 0.5) + 'px/1 \'Apple Color Emoji\',\'Noto Color Emoji\',sans-serif">🧹</div></div></body>';
}

(async () => {
  const browser = await chromium.launch();
  for (const size of [180, 512]) {
    const tab = await browser.newPage({ viewport: { width: size, height: size } });
    for (const icon of icons) {
      await tab.setContent(page(icon, size));
      await tab.screenshot({ path: path.join(out, icon.file + '-' + size + '.png') });
    }
    await tab.close();
  }
  await browser.close();
  console.log('Drew ' + icons.length * 2 + ' icons into public/icons');
})();
