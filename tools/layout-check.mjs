// Layoutcheck: meet een sectie op telefoon, tablet en desktop.
// Gebruik: node build.mjs && (cd dist && python3 -m http.server 4173 &) ; node tools/layout-check.mjs .visit [map-voor-screenshots]
// Meet per breedte: hoogte van de sectie t.o.v. het scherm, max. aantal tekstregels per blok,
// of blokken op één lijn beginnen, en of er iets buiten beeld valt (horizontaal scrollen).
import {createRequire} from 'module';
const require = createRequire(import.meta.url);
const {chromium} = require('playwright');
const sel = process.argv[2] || '.visit';
const out = process.argv[3];
const url = process.env.URL || 'http://localhost:4173/';
const sizes = [[360, 740, 'telefoon klein'], [390, 844, 'telefoon'], [768, 1024, 'tablet'], [1280, 800, 'laptop'], [1440, 900, 'desktop']];
const b = await chromium.launch();
const rows = [];
for (const [w, h, name] of sizes) {
  const p = await b.newPage({viewport: {width: w, height: h}});
  await p.goto(url, {waitUntil: 'networkidle'});
  const el = await p.$(sel);
  if (!el) { rows.push({name, w, fout: 'sectie niet gevonden'}); continue; }
  await el.scrollIntoViewIfNeeded(); await p.waitForTimeout(800);
  const m = await el.evaluate((s) => {
    const r = s.getBoundingClientRect();
    const lines = e => { const cs = getComputedStyle(e); const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5; return Math.round(e.getBoundingClientRect().height / lh); };
    const items = [...s.querySelectorAll('li')];
    const tops = items.map(i => Math.round(i.getBoundingClientRect().top));
    return {
      hoogte: Math.round(r.height),
      maxRegelsTekst: Math.max(0, ...items.map(i => i.querySelector('p')).filter(Boolean).map(lines)),
      maxRegelsTitel: Math.max(0, ...items.map(i => i.querySelector('strong')).filter(Boolean).map(lines)),
      opEenLijn: new Set(tops).size === 1,
      horizontaalScrollen: document.documentElement.scrollWidth > innerWidth,
    };
  });
  m.schermen = +(m.hoogte / h).toFixed(2);
  rows.push({name, w, ...m});
  if (out) await el.screenshot({path: `${out}/${w}.png`});
  await p.close();
}
await b.close();
console.table(rows);
