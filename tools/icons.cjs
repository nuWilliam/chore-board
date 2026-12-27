// Draws the Home Screen icons from the people in chores.json: one per person and one for the
// house. Run `node tools/icons.cjs` after changing a badge or a colour, then deploy.
// Needs Playwright with Chromium on the machine that runs it; the board itself does not.
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'chores.json'), 'utf8'));
const out = path.join(__dirname, '..', 'public', 'icons');
const icons = config.people.map((p) => ({ file: p.id, text: p.badge, color: p.color })).concat([{ file: 'house', text: '✓', color: '#1d2128' }]);

function page(icon, size) {
  const scale = icon.text.length > 2 ? 0.34 : 0.56;
  return '<body style="margin:0"><div style="width:' + size + 'px;height:' + size + 'px;display:flex;align-items:center;justify-content:center;'
    + 'background:' + icon.color + ';color:#fff;font:700 ' + Math.round(size * scale) + 'px/1 Fredoka,\'Arial Rounded MT Bold\',Arial,sans-serif;letter-spacing:-.02em">'
    + icon.text + '</div></body>';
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
