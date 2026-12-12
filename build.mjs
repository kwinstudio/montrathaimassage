import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const root = process.cwd();
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const esc = (v='') => String(v ?? '').replace(/[&<>\"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
const euro = (n) => `€ ${Number(n).toFixed(0)}`;
const fill = (s, vars) => String(s).replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? '');

// Nederlands is de bron: prijzen, duur, foto's, openingstijden en contact komen altijd hieruit.
const baseSite = read('data/site.json');
const baseTreatments = read('data/treatments.json').filter(t => t.active);
// Pakketten staan uit (Kwin, 29 nov). Zet "active": true in data/packages.json om ze terug te zetten.
const basePackages = read('data/packages.json').filter(p => p.active);
const baseLegal = read('data/legal.json');
const ui = read('data/ui.json');
const en = read('data/en.json');

const isObj = v => v && typeof v === 'object' && !Array.isArray(v);
const merge = (base, over) => {
  const out = {...base};
  for (const [k, v] of Object.entries(over || {})) out[k] = isObj(v) && isObj(base?.[k]) ? merge(base[k], v) : (v === '' || v == null ? base?.[k] : v);
  return out;
};

const LANGS = {
  nl: {prefix: '', t: ui.nl, site: baseSite, treatments: baseTreatments, packages: basePackages, legal: baseLegal},
  en: (() => {
    const {galleryAlts = [], ...siteOver} = en.site || {};
    const site = merge(baseSite, siteOver);
    site.gallery = baseSite.gallery.map((g, i) => ({...g, alt: galleryAlts[i] || g.alt}));
    const treatments = baseTreatments.map(t => merge(t, (en.treatments || {})[t.id]));
    const packages = basePackages.map(p => merge(p, (en.packages || {})[p.id]));
    const legal = {terms: en.legal?.terms || baseLegal.terms, privacy: en.legal?.privacy || baseLegal.privacy};
    return {prefix: '/en', t: ui.en, site, treatments, packages, legal};
  })()
};

const PAGE_KEYS = ['home', 'treatments', 'choice', 'prices', 'about', 'reviews', 'contact'];
// Pagina's die niet in het menu staan maar wel gebouwd worden (en in de sitemap komen).
const EXTRA_KEYS = ['legal'];
// De volgorde van een bezoek: ontmoeten → kiezen → behandelen → afrekenen → nagenieten → afspraak.
const ROUTE = ['about', 'choice', 'treatments', 'prices', 'reviews', 'contact'];
const pagePath = (lang, key) => {
  const slug = LANGS[lang].t.pages[key].slug;
  const p = `${LANGS[lang].prefix}${slug ? `/${slug}` : ''}`;
  return p || '/';
};
const canonicalBase = baseSite.seo.canonical;
const urlFor = (lang, key) => new URL(pagePath(lang, key), canonicalBase).href;
const absoluteUrl = (v) => /^https?:\/\//i.test(v) ? v : new URL(v, canonicalBase).href;

/* ---------- snelle foto's ----------
   Elke foto in assets/images krijgt kleinere AVIF- en WebP-versies in assets/images/opt/ (met een stukje hash in de naam,
   zodat browsers ze een jaar mogen bewaren). De browser kiest zelf het formaat dat bij het scherm past.
   Nieuwe foto (bijvoorbeeld via Pages CMS)? Die wordt bij de volgende build vanzelf omgezet.
   Is sharp niet beschikbaar, dan gebruikt de build opt/manifest.json; ontbreekt een foto daar, dan valt hij terug op het origineel. */
const IMG_DIR = path.join(root, 'assets', 'images');
const OPT_DIR = path.join(IMG_DIR, 'opt');
const MANIFEST = path.join(OPT_DIR, 'manifest.json');
const IMG_WIDTHS = [320, 480, 800, 1200, 1600, 2400];
const IMG_WIDTHS_FOR = {'logo-montra.png': [100, 160]};
const IMAGES = await (async () => {
  const prev = fs.existsSync(MANIFEST) ? JSON.parse(fs.readFileSync(MANIFEST, 'utf8')) : {};
  if (!fs.existsSync(IMG_DIR)) return {};
  let sharp = null;
  try { sharp = (await import('sharp')).default; } catch { /* geen sharp: manifest gebruiken */ }
  const files = fs.readdirSync(IMG_DIR).filter(f => /\.(jpe?g|png)$/i.test(f));
  const out = {};
  for (const f of files) {
    const src = `/assets/images/${f}`;
    const buf = fs.readFileSync(path.join(IMG_DIR, f));
    const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 8);
    const old = prev[src];
    const ok = old && old.hash === hash && [...old.avif, ...old.webp].every(([, u]) => fs.existsSync(path.join(root, u.replace(/^\//, ''))));
    if (ok) { out[src] = old; continue; }
    if (!sharp) { console.warn(`! ${f}: geen geoptimaliseerde versies (sharp ontbreekt), origineel wordt gebruikt`); continue; }
    fs.mkdirSync(OPT_DIR, {recursive: true});
    const meta = await sharp(buf).metadata();
    const turned = (meta.orientation || 1) >= 5;
    const w = turned ? meta.height : meta.width, h = turned ? meta.width : meta.height;
    const list = IMG_WIDTHS_FOR[f] || IMG_WIDTHS;
    let widths = list.filter(x => x < w * 0.9); // geen versie die bijna even groot is als het origineel
    if (!IMG_WIDTHS_FOR[f] && w <= 2400) widths.push(w);
    if (!widths.length) widths = [w];
    widths = [...new Set(widths)].sort((a, b) => a - b);
    const base = f.replace(/\.[^.]+$/, '');
    const entry = {hash, w, h, avif: [], webp: []};
    for (const width of widths) {
      const img = () => sharp(buf).rotate().resize({width, withoutEnlargement: true});
      const a = `/assets/images/opt/${base}-${hash}-${width}.avif`;
      const b = `/assets/images/opt/${base}-${hash}-${width}.webp`;
      await img().avif({quality: 58, effort: 6, chromaSubsampling: '4:2:0'}).toFile(path.join(root, a.slice(1)));
      await img().webp({quality: 80, effort: 6, smartSubsample: true}).toFile(path.join(root, b.slice(1)));
      entry.avif.push([width, a]); entry.webp.push([width, b]);
    }
    out[src] = entry;
    console.log(`  foto ${f}: ${widths.join(', ')} px`);
  }
  // Oude versies (van vervangen of verwijderde foto's) opruimen.
  if (fs.existsSync(OPT_DIR)) {
    const keep = new Set(Object.values(out).flatMap(e => [...e.avif, ...e.webp].map(([, u]) => path.basename(u))));
    for (const f of fs.readdirSync(OPT_DIR)) if (f !== 'manifest.json' && !keep.has(f)) fs.rmSync(path.join(OPT_DIR, f));
    fs.writeFileSync(MANIFEST, JSON.stringify(out, null, 1) + '\n');
  }
  return out;
})();
const srcset = (list) => list.map(([w, u]) => `${u} ${w}w`).join(', ');
// <picture> met AVIF en WebP; het originele bestand blijft de terugval voor oude browsers.
function pic(src, {alt = '', sizes = '100vw', cls = '', lazy = true, priority = false, id = ''} = {}){
  const im = IMAGES[src];
  const attrs = `${id ? ` id="${id}"` : ''}${cls ? ` class="${cls}"` : ''} src="${esc(src)}" alt="${esc(alt)}"${lazy ? ' loading="lazy"' : ''} decoding="async"${priority ? ' fetchpriority="high"' : ''}`;
  if (!im) return `<img${attrs}>`;
  return `<picture><source type="image/avif" srcset="${srcset(im.avif)}" sizes="${sizes}"><source type="image/webp" srcset="${srcset(im.webp)}" sizes="${sizes}"><img${attrs}></picture>`;
}
// Versienummer op css/js: verandert het bestand, dan verandert de link, dus browsers mogen het lang bewaren.
const fileVersion = (rel) => crypto.createHash('sha1').update(fs.readFileSync(path.join(root, rel))).digest('hex').slice(0, 10);
const CSS_V = fileVersion('assets/site.css');
const JS_V = fileVersion('assets/site.js');
// Lettertype staat op de eigen server (geen omweg via Google Fonts). font-display: swap = tekst meteen zichtbaar.
const FONT_CSS = `@font-face{font-family:'Instrument Sans';font-style:normal;font-weight:400 700;font-stretch:85% 100%;font-display:swap;src:url(/assets/fonts/instrument-sans-latin-ext.woff2) format('woff2');unicode-range:U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C4,U+2113,U+2C60-2C7F,U+A720-A7FF}@font-face{font-family:'Instrument Sans';font-style:normal;font-weight:400 700;font-stretch:85% 100%;font-display:swap;src:url(/assets/fonts/instrument-sans-latin.woff2) format('woff2');unicode-range:U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD}`;

function render(lang, key){
  const {t, site, treatments, packages, legal} = LANGS[lang];
  const P = (k) => pagePath(lang, k);
  const page = t.pages[key];
  // Treatwell-deeplinks: behandeling openen, of behandeling + duur direct in het winkelmandje
  const twMenu = (campaign = 'website_booknow') => `${site.treatwell.widgetUrl}?utm_source=widget&utm_medium=partners&utm_campaign=${campaign}`;
  const twTreatment = (tr) => tr?.treatwellId ? `${twMenu()}#serviceDetails=${tr.treatwellId}` : site.treatwell.bookingUrl;
  const twCart = (tr, d) => d?.treatwellOption ? `https://widget.treatwell.nl/availability?venueId=${site.treatwell.venueId}&proposedServices=${encodeURIComponent(JSON.stringify([{menuItemId: tr.treatwellId, optionIds: [d.treatwellOption]}]))}` : twTreatment(tr);
  const wa = (text) => `https://wa.me/${site.phoneInternational}?text=${encodeURIComponent(text)}`;
  // Hero: staand op de telefoon, breed (hero-montra-wide) vanaf 900px.
  const heroWide = site.hero.image.endsWith('hero-montra.jpg') ? IMAGES['/assets/images/hero-montra-wide.jpg'] : null;
  const heroIm = IMAGES[site.hero.image];
  const HERO_SIZES_M = '(min-width: 900px) 100vw, 160vw';
  const heroPicture = () => {
    const wide = site.hero.image.endsWith('hero-montra.jpg') ? (heroWide
      ? `<source media="(min-width: 900px)" type="image/avif" srcset="${srcset(heroWide.avif)}" sizes="100vw"><source media="(min-width: 900px)" type="image/webp" srcset="${srcset(heroWide.webp)}" sizes="100vw">`
      : '<source media="(min-width: 900px)" srcset="/assets/images/hero-montra-wide.jpg">') : '';
    const narrow = heroIm ? `<source type="image/avif" srcset="${srcset(heroIm.avif)}" sizes="${HERO_SIZES_M}"><source type="image/webp" srcset="${srcset(heroIm.webp)}" sizes="${HERO_SIZES_M}">` : '';
    return `<picture>${wide}${narrow}<img class="hero-bg" src="${esc(site.hero.image)}" alt="${esc(site.hero.imageAlt)}" fetchpriority="high" decoding="async"></picture>`;
  };
  // Hero-foto al ophalen terwijl de css nog laadt (alleen AVIF; browsers zonder AVIF slaan dit over).
  const heroPreload = [
    heroWide ? `\n  <link rel="preload" as="image" type="image/avif" media="(min-width: 900px)" imagesrcset="${srcset(heroWide.avif)}" imagesizes="100vw" fetchpriority="high">` : '',
    heroIm ? `\n  <link rel="preload" as="image" type="image/avif"${heroWide ? ' media="(max-width: 899.98px)"' : ''} imagesrcset="${srcset(heroIm.avif)}" imagesizes="${HERO_SIZES_M}" fetchpriority="high">` : ''
  ].join('');
  const logo = IMAGES['/assets/images/logo-montra.png'];
  const logoImg = logo
    ? `<picture><source type="image/avif" srcset="${srcset(logo.avif)}" sizes="60px"><source type="image/webp" srcset="${srcset(logo.webp)}" sizes="60px"><img class="brand-logo" src="/assets/images/logo-montra.png" alt="" width="200" height="216" decoding="async"></picture>`
    : `<img class="brand-logo" src="/assets/images/logo-montra.png" alt="" width="200" height="216">`;
  const seo = key === 'home' ? {title: site.seo.title, description: site.seo.description} : {title: page.title, description: page.description};

  /* ---------- verhaallijn: één bezoek, van ochtend tot avond ---------- */
  const S = t.story;
  const stepIndex = ROUTE.indexOf(key); // -1 op home
  const num = (i) => String(i).padStart(2, '0');
  // Geen nummers of labels boven koppen: de kop zelf vertelt waar je bent.
  const chapter = () => '';
  const stepChapter = () => '';
  const pageChapter = () => '';
  const ARROW = `<svg class="icon-arrow" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path d="M3 8h9.5M8.5 4l4 4-4 4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const PIN = `<svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" focusable="false"><path d="M12 21s-6.5-6.1-6.5-11.2A6.5 6.5 0 0 1 18.5 9.8C18.5 14.9 12 21 12 21z" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="9.8" r="2.3" fill="currentColor"/></svg>`;
  const ribbon = () => `<div class="ribbon" aria-hidden="true"></div>`;

  // Rustige laadplaats zolang de Treatwell-agenda laadt (site.js haalt hem weg)
  const agendaSkel = () => `<div class="agenda-skel" aria-hidden="true"><div class="agenda-skel-mark"><span class="agenda-skel-lotus"></span>${esc(t.agendaLoading)}</div><i class="bar"></i><div class="agenda-skel-grid">${'<i></i>'.repeat(10)}</div><i class="bar"></i><div class="agenda-skel-grid">${'<i></i>'.repeat(6)}</div></div>`;

  /* ---------- bouwstenen ---------- */
  const treatmentCard = tr => `
  <article class="treatment-card" data-treatment-id="${esc(tr.id)}">
    <button class="treatment-media js-treatment-detail" data-treatment="${esc(tr.id)}" aria-label="${esc(fill(t.viewAria, {name: tr.name}))}">
      ${pic(tr.image, {alt: tr.imageAlt, sizes: '(min-width: 900px) 400px, 270px'})}
      <span class="type-chip">${esc(tr.typeLabel || t.massage)}</span>
    </button>
    <div class="treatment-body">
      <div class="treatment-topline"><h3>${esc(tr.name)}</h3><span>${tr.durations?.length ? `${tr.durations.map(d => d.minutes).join(' · ')} min` : esc(t.onRequest)}</span></div>
      <p>${esc(tr.teaser || tr.description)}</p>
      <div class="treatment-meta"><span>${esc(tr.intensity || t.tailored)}</span><span>${esc(tr.oilLabel || '')}</span></div>
      <div class="treatment-actions"><button class="button button-ghost js-treatment-detail" data-treatment="${esc(tr.id)}">${esc(t.viewTreatment)}</button><a class="text-link js-book" href="${esc(twTreatment(tr))}" target="_blank" rel="noopener" data-treatment="${esc(tr.id)}">${esc(t.bookShort)} <span aria-hidden="true">↗</span></a></div>
    </div>
  </article>`;

  const pageHero = (pg) => `
    <section class="page-hero section-pad tone-${stepIndex + 1}">
      ${pageChapter()}
      <h1>${esc(pg.h1)}</h1>
      ${pg.lead ? `<p class="page-lead">${esc(pg.lead)}</p>` : ''}
    </section>`;

  const [heroStreet] = site.address.split(',');
  const proof = fill(S.proof, {r: site.reviews.rating.toFixed(1).replace('.', lang === 'nl' ? ',' : '.'), n: site.reviews.count});
  const homeHero = () => `
    <section class="hero" data-route-step="0">
      ${heroPicture()}
      <div class="hero-shade" aria-hidden="true"></div>
      <div class="hero-inner section-pad">
        <div class="hero-copy">
          ${chapter('00', S.arrive.label)}
          <h1>${esc(site.hero.title)}</h1>
          ${site.hero.typeWords?.length ? `<p class="lead hero-type"><span class="sr-only">${esc(site.hero.typeLead)} ${esc(site.hero.typeWords.join(', '))}.</span><span aria-hidden="true">${esc(site.hero.typeLead)} <span class="tw" data-words="${esc(JSON.stringify(site.hero.typeWords))}">${esc(site.hero.typeWords[0])}</span></span></p>
          <p class="lead lead-rest">${esc(site.hero.typeRest)}</p>` : `<p class="lead">${esc(site.hero.copy)}</p>`}
          <div class="hero-actions">
            <a class="button button-book button-lg js-book" href="${esc(site.treatwell.bookingUrl)}" target="_blank" rel="noopener">${esc(site.hero.primaryCta)} ${ARROW}</a>
            <a class="text-link" href="${P('choice')}">${esc(site.hero.secondaryCta)}</a>
          </div>
        </div>
        <ul class="hero-facts" aria-label="${esc(t.heroTrustAria)}">
          <li><a href="${esc(site.reviews.googleMapsUrl)}" target="_blank" rel="noopener"><span class="stars" aria-hidden="true">★★★★★</span> ${esc(proof)}</a></li>
          <li>${esc(heroStreet)}, Zoetermeer</li>
          <li data-open-today></li>
        </ul>
      </div>
    </section>`;

  const treatmentsSection = ({preview} = {}) => `
    <section class="section section-pad ${preview ? 'tone-3' : 'tight-mob'}" id="behandelingen"${preview ? ' data-route-step="3"' : ''}>
      ${preview ? `<div class="section-heading">${stepChapter('treatments')}<h2>${esc(t.treatmentsTitle)}</h2></div>` : ''}
      <div class="treatment-grid${preview ? ' treatment-grid-swipe' : ''}">${treatments.map(treatmentCard).join('')}</div>
      ${preview ? `<div class="swipe-dots" aria-hidden="true"></div>` : ''}
      ${preview ? `<div class="section-more"><a class="button button-ghost" href="${P('treatments')}">${esc(t.allTreatments)} ${ARROW}</a></div>` : ''}
    </section>`;

  const choiceSection = () => `
    <section class="choice-section section-pad tone-${stepIndex + 1}" id="keuzehulp">
      <div class="choice-copy">${pageChapter()}<h1>${esc(page.h1)}</h1><p class="page-lead">${esc(page.lead)}</p></div>
      <div class="choice-card" data-choice-helper>
        <div class="choice-progress"><span>${esc(t.question)} <b data-step>1</b> ${esc(t.of)} 5</span><div><i data-progress></i></div></div>
        <div data-choice-content></div>
      </div>
    </section>`;

  // Home, stap 02: kiezen
  const chooseSection = () => `
    <section class="choose section-pad tone-2" data-route-step="2">
      <div class="choose-copy">${stepChapter('choice')}<h2>${esc(t.choiceTeaserTitle)}</h2><p>${esc(t.choiceTeaserText)}</p></div>
      <a class="choose-link" href="${P('choice')}"><span>${esc(S.choose.finder)}</span><strong>${esc(t.choiceTeaserCta)} ${ARROW}</strong></a>
    </section>`;

  // Home, op de mat: de echte Thaise stof van de salon
  const matSection = () => `
    <section class="mat section-pad hide-mob" data-route-step="3">
      <figure class="mat-photo">${pic('/assets/images/salon-behandeltafel.jpg', {alt: S.mat.photoAlt, sizes: '(min-width: 900px) 800px, 92vw'})}</figure>
      <div class="mat-copy">
        ${chapter('03', S.mat.label)}
        <h2>${esc(S.mat.title)}</h2>
        <p>${esc(site.trust.secondaryText || '')}</p>
        <ol class="mat-points">${t.trustPoints.map(([title, text]) => `<li><strong>${esc(title)}</strong><span>${esc(text)}</span></li>`).join('')}</ol>
      </div>
    </section>`;

  const priceRows = treatments.map(tr => {
    if (!tr.durations?.length) return `<tr><th scope="row">${esc(tr.shortName || tr.name)}</th><td colspan="4">${esc(t.durationsOnRequest)}</td></tr>`;
    const by = Object.fromEntries(tr.durations.map(d => [d.minutes, d]));
    return `<tr><th scope="row">${esc(tr.shortName || tr.name)}</th>${[30,60,90,120].map(m => `<td data-label="${m} min"${by[m] ? '' : ' class="is-empty"'}>${by[m] ? `<a class="price-link js-book" href="${esc(twCart(tr, by[m]))}" target="_blank" rel="noopener" data-treatment="${esc(tr.id)}" data-minutes="${m}" aria-label="${esc(`${t.book}: ${tr.name}, ${m} ${t.minutes}`)}">${euro(by[m].price)}</a>` : '—'}</td>`).join('')}</tr>`;
  }).join('');
  const priceFor = (m) => Math.min(...treatments.flatMap(tr => (tr.durations || []).filter(d => d.minutes === m).map(d => d.price)));
  const saving = (minutes, times, price) => { const n = priceFor(minutes) * times - price; return Number.isFinite(n) && n > 0 ? `<em class="saving">${esc(fill(S.save, {n}))}</em>` : ''; };
  const packageCards = packages.map(p => `<article class="package-card"><div><span class="eyebrow">${esc(t.package)}</span><h3>${esc(p.name)}</h3>${p.lines.map(x=>`<p>${esc(x)}</p>`).join('')}</div><div class="package-price"><strong>${euro(p.price)}</strong><span>${p.duration} ${esc(t.minutes)}</span>${saving(p.duration, 1, p.price)}</div><button class="button button-book js-package-book" data-package="${esc(p.id)}">${esc(t.requestAppointment)}</button></article>`).join('');

  const duoBlock = () => t.duo ? `
    <section class="duo-feature" id="duo" aria-labelledby="duo-title">
      <div class="duo-copy">
        <span class="eyebrow">${esc(t.duo.kicker)}</span>
        <h2 id="duo-title">${esc(t.duo.title)}</h2>
        <p>${esc(t.duo.text)}</p>
        <p class="duo-how">${esc(t.duo.how)}</p>
      </div>
      <div class="duo-actions">
        <a class="button button-primary" href="${wa(t.duo.waText)}" target="_blank" rel="noopener">${esc(t.duo.wa)}</a>
        <a class="button button-ghost" href="tel:+${site.phoneInternational}">${esc(t.duo.call)} ${esc(site.phoneDisplay)}</a>
      </div>
    </section>` : '';

  const pricesSection = () => `
    <section class="section section-pad section-tight-top" id="prijzen">
      <p class="price-hint">${esc(t.priceHint)}</p>
      <div class="price-table-wrap"><table class="price-table"><thead><tr><th>${esc(t.treatment)}</th><th>30 min</th><th>60 min</th><th>90 min</th><th>120 min</th></tr></thead><tbody>${priceRows}</tbody></table></div>
      ${packages.length ? `<div class="packages-grid">${packageCards}</div>` : ''}
      ${duoBlock()}
      <section class="passes-feature" aria-label="${esc(t.passesAria)}">
        <div class="passes-feature-copy">
          <h3>${esc(t.passesTitle)}</h3>
        </div>
        <div class="passes-cards">
          ${[[5, 300, 'waPass5', 'pass5'], [10, 585, 'waPass10', 'pass10']].map(([n, price, waKey, label]) => `<a class="pass-card${n === 10 ? ' pass-card-featured' : ''}" href="${wa(t[waKey])}" target="_blank" rel="noopener">
            <span class="pass-kicker">${esc(t.passKicker)}</span><strong>${esc(t[label])}</strong><b>${euro(price)}</b>${saving(60, n, price)}<small>${esc(t.passNot)}</small><span class="pass-link">${esc(t.passLink)}</span>
          </a>`).join('')}
          <a class="pass-card pass-card-gift" href="${wa(t.waGift)}" target="_blank" rel="noopener">
            <span class="pass-kicker">${esc(t.giftKicker)}</span><strong>${esc(t.giftTitle)}</strong><b>${esc(t.giftPrice)}</b><small>${esc(t.giftNote)}</small><span class="pass-link">${esc(t.passLink)}</span>
          </a>
        </div>
      </section>
    </section>`;

  const aboutSection = ({teaser} = {}) => {
    const H = teaser ? 'h2' : 'h1';
    const A = site.trust.about;
    return `
    <section class="trust-section${teaser ? '' : ' trust-page'} section-pad tone-1" id="over"${teaser ? ' data-route-step="1"' : ''}>
      <div class="trust-media">${pic(site.trust.image, {alt: site.trust.imageAlt, sizes: '(min-width: 900px) 480px, 92vw', lazy: teaser})}</div>
      <div class="trust-copy">
        ${teaser ? stepChapter('about') : pageChapter()}
        ${teaser || !A ? `<${H}>${esc(site.trust.title)}</${H}>
        <p class="trust-intro">${esc(site.trust.text)}</p>` : `<h1>${esc(A.title)}</h1>
        <p class="trust-intro">${esc(A.intro)}</p>
        <blockquote class="maker-voice">${A.voice.map(v => `<p>${esc(v)}</p>`).join('')}<footer>${esc(A.signature)}</footer></blockquote>
        <p class="hide-mob">${esc(site.trust.text)}</p>`}
        ${teaser ? `<a class="text-link" href="${P('about')}">${esc(S.meet.more)} ${ARROW}</a>` : `<p>${esc(site.trust.secondaryText || '')}</p><p>${esc(site.trust.closingText || '')}</p>`}
      </div>
    </section>
    ${teaser ? '' : `<section class="section section-pad points-section"><ol class="mat-points">${(A?.points || t.trustPoints).map(([title, text]) => `<li><strong>${esc(title)}</strong><span>${esc(text)}</span></li>`).join('')}</ol></section>`}`;
  };

  const gallerySection = ({hideMob} = {}) => `<section class="gallery-section section-pad${hideMob ? ' hide-mob' : ''}"><div class="section-heading"><span class="eyebrow">${esc(t.galleryEyebrow)}</span><h2>${esc(t.galleryTitle)}</h2></div><div class="gallery-grid">${site.gallery.map((g,i) => `<figure class="gallery-item gallery-${i+1}">${pic(g.src, {alt: g.alt, sizes: i === 0 ? '(min-width: 900px) 600px, 110vw' : '(min-width: 900px) 600px, 92vw'})}</figure>`).join('')}</div></section>`;

  const reviewsSection = ({main} = {}) => {
    const H = main ? 'h1' : 'h2';
    return `
    <section class="reviews-section section-pad tone-5" id="reviews"${main ? '' : ' data-route-step="5"'}>
      <div class="review-copy">${main ? pageChapter() : stepChapter('reviews')}<${H}>${esc(main ? t.reviewsTitle : S.rest.title)}</${H}><div class="review-actions"><a class="button button-primary" href="${esc(site.reviews.googleMapsUrl)}" target="_blank" rel="noopener">${esc(t.reviewsView)}</a><a class="text-link${main ? '' : ' hide-mob'}" href="${esc(site.reviews.writeReviewUrl)}" target="_blank" rel="noopener">${esc(t.reviewsWrite)}</a></div></div>
      <div class="review-score"><div class="score-line"><strong>${site.reviews.rating.toFixed(1)}</strong><span class="stars" aria-hidden="true">★★★★★</span></div><p>${esc(fill(t.reviewsCount, {n: site.reviews.count}))}</p></div>
      ${(site.reviews.quotes || []).length ? `<div class="review-quotes">${site.reviews.quotes.map((q, i) => `<figure class="review-quote${i ? ' hide-mob' : ''}"><span class="stars" role="img" aria-label="${esc(fill(t.reviewStarsAria, {n: q.rating || 5}))}">${'★'.repeat(q.rating || 5)}</span><blockquote>${esc(q.text)}</blockquote><figcaption><strong>${esc(q.name)}</strong>${q.translated ? ` · ${esc(t.reviewTranslated)}` : ''}${q.url ? ` · <a class="text-link" href="${esc(q.url)}" target="_blank" rel="noopener">${esc(t.reviewReadFull)} <span aria-hidden="true">↗</span></a>` : ` · ${esc(t.reviewQuoteSource)}`}</figcaption></figure>`).join('')}</div>` : ''}
    </section>`;
  };

  // Eerste bezoek: een verticale lijn met vijf momenten, gelabeld met tijd in plaats van nummers.
  const visitSection = () => t.visit ? `
    <section class="visit section-pad" id="${lang === 'nl' ? 'eerste-bezoek' : 'first-visit'}">
      <div class="visit-head"><h2>${esc(t.visit.title)}</h2><p>${esc(t.visit.lead)}</p></div>
      <ol class="visit-line">${t.visit.steps.map(([when, title, text]) => `<li><span class="visit-when">${esc(when)}</span><strong>${esc(title)}</strong><p>${esc(text)}</p></li>`).join('')}</ol>
      ${t.visit.more ? `<a class="text-link visit-more" href="#${lang === 'nl' ? 'vragen' : 'faq'}">${esc(t.visit.more)} ${ARROW}</a>` : ''}
    </section>` : '';

  const restGallery = () => `<div class="rest-strip section-pad tone-5" aria-hidden="true">${[0, 2, 3].map(i => site.gallery[i]).filter(Boolean).map(g => pic(g.src, {sizes: '(min-width: 900px) 400px, 33vw'})).join('')}</div>`;

  const shortHours = site.openingHours.filter(h => h.open).map(h => `<li><span>${esc(t.days[h.dayIndex] || h.day)}</span><span>${esc(h.from)}–${esc(h.to)}</span></li>`).join('');
  const bookingBand = () => `
    <section class="booking-band section-pad tone-6"${key === 'home' ? ' data-route-step="6"' : ''}>
      <div class="booking-copy">${key === 'home' ? stepChapter('contact') : chapter(num(ROUTE.length), S.book.label)}<h2>${esc(site.booking.title)}</h2><p>${esc(site.booking.note)}</p>
        <div class="booking-actions"><a class="button button-book button-lg js-book" href="${esc(site.treatwell.bookingUrl)}" target="_blank" rel="noopener">${esc(t.book)} ${ARROW}</a><a class="text-link" href="https://wa.me/${site.phoneInternational}" target="_blank" rel="noopener">${esc(t.whatsappQuestion)}</a></div>
        <p class="microcopy"><span class="hide-mob"><span class="stars" aria-hidden="true">★★★★★</span> ${esc(proof)} · </span><span data-open-today></span></p>
      </div>
      <details class="booking-hours" data-open-wide><summary><span class="eyebrow">${esc(S.book.hours)}</span></summary><ul>${shortHours}</ul></details>
    </section>`;

  // Onderaan elke pagina: de volgende stap van het bezoek
  const nextStep = () => {
    const nk = ROUTE[stepIndex + 1];
    if (!nk || nk === 'contact') return ''; // de afspraakband hieronder is zelf de laatste stap
    const np = t.pages[nk];
    return `
    <section class="next-step section-pad tone-${stepIndex + 2}">
      <a href="${P(nk)}">
        <span class="next-kicker">${esc(S.next)}</span>
        <strong>${esc(np.nav)} ${ARROW}</strong>
        <span class="next-lead">${esc(np.lead || np.description)}</span>
      </a>
    </section>`;
  };

  const [streetAddress, postalCity='Zoetermeer'] = site.address.split(',').map(x => x.trim());

  /* ---------- veelgestelde vragen: korte, feitelijke antwoorden (ook voor AI-zoekmachines) ---------- */
  const listJoin = (arr) => arr.length < 2 ? arr.join('') : `${arr.slice(0, -1).join(', ')} ${lang === 'nl' ? 'en' : 'and'} ${arr.at(-1)}`;
  const lc = (d) => lang === 'nl' ? d.toLowerCase() : d;
  const weekOrder = [1, 2, 3, 4, 5, 6, 0].map(i => site.openingHours.find(h => h.dayIndex === i)).filter(Boolean);
  const hourGroups = [];
  for (const h of weekOrder) {
    const k = h.open ? `${h.from}–${h.to}` : t.closed.toLowerCase();
    const g = hourGroups.find(x => x.k === k);
    g ? g.days.push(t.days[h.dayIndex]) : hourGroups.push({k, days: [t.days[h.dayIndex]]});
  }
  const hoursText = hourGroups.map((g, i) => { const d = listJoin(g.days.map(lc)); return `${i === 0 ? d[0].toUpperCase() + d.slice(1) : d} ${g.k}`; }).join('; ');
  const priceRef = treatments.find(tr => tr.durations?.length >= 4) || treatments[0];
  const pricesText = (priceRef?.durations || []).map(d => `${d.minutes} ${lang === 'nl' ? 'minuten' : 'minutes'} €${d.price}`).join(', ');
  const faqItems = (t.faq?.items || []).map(([q, a]) => [q, fill(a, {prices: pricesText, min: Math.min(...treatments.flatMap(x => (x.durations || []).map(d => d.price))), max: Math.max(...treatments.flatMap(x => (x.durations || []).map(d => d.price))), hours: hoursText, address: site.address, phone: site.phoneDisplay})]);
  const FAQ_TOP = 4;
  const faqItem = ([q, a]) => `<details class="faq-item"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`;
  const faqSection = ({hideMob} = {}) => faqItems.length ? `
    <section class="faq-section section-pad${hideMob ? ' hide-mob' : ''}" id="${lang === 'nl' ? 'vragen' : 'faq'}">
      <div class="section-heading"><h2>${esc(t.faq.title)}</h2></div>
      <div class="faq-list">${faqItems.slice(0, FAQ_TOP).map(faqItem).join('')}</div>
      ${faqItems.length > FAQ_TOP ? `<details class="faq-more" data-open-wide><summary>${esc(fill(t.faq.more, {n: faqItems.length - FAQ_TOP}))}</summary><div class="faq-list">${faqItems.slice(FAQ_TOP).map(faqItem).join('')}</div></details>` : ''}
    </section>` : '';
  const openingRows = site.openingHours.map(h => `<div class="hours-row"><span>${esc(t.days[h.dayIndex] || h.day)}</span><strong>${h.open ? `${esc(h.from)}–${esc(h.to)}` : esc(t.closed)}</strong></div>`).join('');
  const SOCIAL_ICONS = {
    instagram: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><rect x="3" y="3" width="18" height="18" rx="5" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.8"/><circle cx="17.4" cy="6.6" r="1.2" fill="currentColor"/></svg>',
    google: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 21.5s-6.5-6.1-6.5-11.2a6.5 6.5 0 0 1 13 0c0 5.1-6.5 11.2-6.5 11.2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="10.2" r="2.4" fill="currentColor"/></svg>',
    facebook: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M13.6 21v-7.6h2.6l.4-3h-3V8.5c0-.9.3-1.5 1.5-1.5h1.6V4.3c-.3 0-1.2-.1-2.3-.1-2.3 0-3.9 1.4-3.9 4v2.2H7.9v3h2.6V21h3.1z" fill="currentColor"/></svg>'
  };
  // Alleen voor de contactkaart: eenvoudige tekens voor de andere kanalen (Kwin 29 nov: alleen logo's).
  const CARD_ICONS = {
    ...SOCIAL_ICONS,
    whatsapp: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 3.2a8.8 8.8 0 0 0-7.6 13.2L3.2 20.8l4.5-1.2A8.8 8.8 0 1 0 12 3.2z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.2 7.6c-.3 0-.7.1-.9.5-.3.4-.8 1-.8 2.2s.9 2.5 1 2.7c.1.2 1.8 2.9 4.5 3.9 2.2.9 2.7.7 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.1-1.2l-.5-.3-1.7-.8c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1-.3-.1-1.1-.4-2-1.3-.8-.7-1.3-1.5-1.4-1.8-.2-.3 0-.4.1-.5l.4-.5.3-.5c.1-.2 0-.3 0-.5l-.8-1.8c-.2-.5-.4-.5-.6-.5h-.5z" fill="currentColor"/></svg>',
    google: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M20.6 12.2c0-.7-.1-1.3-.2-1.9H12v3.6h4.8a4.2 4.2 0 0 1-1.8 2.7v2.2h2.9c1.7-1.6 2.7-3.9 2.7-6.6z" fill="currentColor"/><path d="M12 21c2.4 0 4.5-.8 5.9-2.2l-2.9-2.2c-.8.5-1.8.9-3 .9-2.3 0-4.3-1.6-5-3.7H4v2.3A9 9 0 0 0 12 21z" fill="currentColor"/><path d="M7 13.8a5.4 5.4 0 0 1 0-3.6V7.9H4a9 9 0 0 0 0 8.2l3-2.3z" fill="currentColor"/><path d="M12 6.6c1.3 0 2.5.5 3.4 1.3l2.6-2.6A9 9 0 0 0 4 7.9l3 2.3c.7-2.1 2.7-3.6 5-3.6z" fill="currentColor"/></svg>',
    treatwell: '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><rect x="3.5" y="5" width="17" height="15.5" rx="2.5" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M3.5 10h17M8 3v4M16 3v4" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="m9 14.8 2.1 2 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>'
  };
  const followLinks = (site.socials || []).filter(s => s.url && SOCIAL_ICONS[s.kind]);
  const footerProof = () => {
    const F = t.footerProof;
    const fmt = r => r.toFixed(1).replace('.', lang === 'nl' ? ',' : '.');
    const rows = [
      {name: 'Google', url: site.reviews.googleMapsUrl, r: site.reviews.rating, n: site.reviews.count},
      {name: 'Treatwell', url: site.treatwell.bookingUrl, r: site.treatwell.rating, n: site.treatwell.reviewCount},
    ].filter(x => x.r && x.n);
    if (!rows.length) return '';
    return `<div class="footer-proof"><p class="footer-head">${esc(F.head)}</p>${rows.map(x => `<a href="${esc(x.url)}" target="_blank" rel="noopener" aria-label="${esc(fill(F.aria, {r: fmt(x.r), name: x.name, n: x.n}))}"><span class="stars" aria-hidden="true">★★★★★</span><span>${esc(fill(F.line, {r: fmt(x.r), name: x.name, n: x.n}))}</span></a>`).join('')}</div>`;
  };
  const socialIcons = (cls, skip = []) => followLinks.length ? `<div class="${cls}" role="group" aria-label="${esc(t.followAria)}">${followLinks.filter(s => !skip.includes(s.kind)).map(s => `<a class="social-icon social-${esc(s.kind)}" href="${esc(s.url)}" target="_blank" rel="noopener" aria-label="${esc(fill(t.followOn, {name: s.label}))}">${SOCIAL_ICONS[s.kind]}</a>`).join('')}</div>` : '';
  const socialLinks = (site.socials || []).filter(s => s.url).map(s => `<a class="card-icon social-${esc(s.kind || 'link')}" href="${esc(s.url)}" target="_blank" rel="noopener" aria-label="${esc(s.label)}" title="${esc(s.label)}">${CARD_ICONS[s.kind] || esc(s.label)}</a>`).join('');
  const tw = site.treatwell;
  const bookSection = () => `
    <section class="book-section section-pad section-tight-top" id="${lang === 'nl' ? 'boeken' : 'book'}" data-book-inline>
      <div class="book-head"><span class="eyebrow">${esc(t.bookOnline)}</span><h2>${esc(site.booking.widgetTitle)}</h2><p>${esc(site.booking.note)}</p></div>
      <div class="book-frame">${agendaSkel()}<div id="wahanda-online-booking-widget-iframe" data-widget-url="${esc(tw.widgetUrl)}"><iframe title="${esc(site.booking.widgetTitle)}" src="${esc(twMenu('website_embed'))}" loading="lazy"></iframe></div></div>
      <p class="book-fallback"><a class="text-link" href="${esc(tw.bookingUrl)}" target="_blank" rel="noopener">${esc(site.booking.widgetFallback)} <span aria-hidden="true">↗</span></a></p>
    </section>`;
  // Contact: zo vind je de voordeur (echte foto van de ingang)
  const findUsSection = () => t.findUs ? `
    <section class="find-us section-pad section-tight-top">
      <figure class="find-us-photo">${pic('/assets/images/salon-voordeur.jpg', {alt: t.findUs.alt, sizes: '(min-width: 900px) 420px, 92vw'})}</figure>
      <div class="find-us-copy"><span class="eyebrow">${esc(t.findUs.eyebrow)}</span><h2>${esc(t.findUs.title)}</h2><p>${esc(t.findUs.text)}</p><p class="hide-mob">${esc(site.address)}</p><a class="button button-ghost" href="${esc(site.reviews.googleMapsUrl)}" target="_blank" rel="noopener">${esc(t.directions)}</a></div>
    </section>` : '';
  const contactSection = () => `
    <section class="contact-section section-pad section-tight-top" id="contact">
      <div class="contact-card"><span class="eyebrow">${esc(t.contactEyebrow)}</span><h2>Montra Thai Massage</h2><a href="https://wa.me/${site.phoneInternational}" target="_blank" rel="noopener">WhatsApp ${esc(site.phoneDisplay)}</a><a href="tel:+${site.phoneInternational}">${esc(t.phone)} ${esc(site.phoneDisplay)}</a><a href="mailto:${esc(site.email)}">${esc(site.email)}</a><p>${esc(site.address)}</p><p class="no-erotic">${esc(site.noEroticText)}</p><div class="contact-actions hide-mob"><a class="button button-ghost" href="https://wa.me/${site.phoneInternational}" target="_blank" rel="noopener">${esc(t.whatsappQuestion)}</a><a class="button button-ghost" href="${esc(site.reviews.googleMapsUrl)}" target="_blank" rel="noopener">${esc(t.directions)}</a></div><div class="social-links" aria-label="${esc(t.socialAria)}">${socialLinks}</div><small>${esc(t.kvk)} ${esc(site.kvk)}${site.vatId ? ` · ${esc(t.vat)} ${esc(site.vatId)}` : ''}</small></div>
      <div class="hours-card"><span class="eyebrow">${esc(t.hoursEyebrow)}</span>${openingRows}<p class="hours-note">${esc(t.hoursNote)}</p></div>
      <div class="map-card"><div class="map-placeholder" data-map><div><span class="map-icon">${PIN}</span><h3>${esc(streetAddress)}</h3><p>${esc(postalCity)}</p><button class="button button-primary" data-load-map>${esc(t.loadMap)}</button><small>${esc(t.mapNote)}</small></div></div></div>
    </section>`;

  /* ---------- privacy, voorwaarden en bedrijfsgegevens: één pagina met ankers ---------- */
  const legalHtml = (list) => list.map(s => `<section><h3>${esc(s.heading)}</h3>${s.text.map(p=>`<p>${esc(p)}</p>`).join('')}</section>`).join('');
  const legalIds = lang === 'nl' ? {privacy: 'privacy', terms: 'voorwaarden', cancellation: 'annuleren', business: 'bedrijfsgegevens'} : {privacy: 'privacy', terms: 'terms', cancellation: 'cancellations', business: 'company-details'};
  const legalHref = (k) => `${P('legal')}#${legalIds[k]}`;
  const businessHtml = `<section><p><strong>Montra Thai Massage</strong><br>${esc(site.address)}<br>WhatsApp / ${esc(t.phone).toLowerCase()}: ${esc(site.phoneDisplay)}<br>${esc(t.email)}: <a href="mailto:${esc(site.email)}">${esc(site.email)}</a><br>${esc(t.kvk)}: ${esc(site.kvk)}${site.vatId ? `<br>${esc(t.vat)}: ${esc(site.vatId)}` : ''}</p></section><section><h3>${esc(t.serviceHeading)}</h3><p>${esc(t.serviceText)}</p></section>`;
  const legalPage = () => `
    <section class="legal-page section-pad section-tight-top">
      <nav class="legal-toc" aria-label="${esc(page.nav)}">${Object.entries(t.legalTitles).map(([k, v]) => `<a href="#${legalIds[k]}">${esc(v)}</a>`).join('')}</nav>
      ${Object.keys(t.legalTitles).map(k => [k, {business: businessHtml, privacy: legalHtml(legal.privacy), terms: legalHtml(legal.terms), cancellation: t.cancellationHtml}[k]]).map(([k, html]) => `<article class="legal-block" id="${legalIds[k]}"><h2>${esc(t.legalTitles[k])}</h2><div class="legal-content">${html}</div></article>`).join('')}
    </section>`;
  const notFoundLinks = () => `
    <section class="legal-page section-pad section-tight-top"><nav class="legal-toc" aria-label="${esc(t.footerNavAria)}">${PAGE_KEYS.map(k => `<a href="${P(k)}">${esc(k === 'home' ? S.home : t.pages[k].nav)}</a>`).join('')}</nav></section>`;

  /* ---------- pagina-inhoud ---------- */
  const body = {
    home: () => homeHero() + aboutSection({teaser: true}) + chooseSection() + treatmentsSection({preview: true}) + ribbon() + matSection() + visitSection() + ribbon() + reviewsSection() + restGallery() + faqSection() + bookingBand(),
    treatments: () => pageHero(page) + treatmentsSection() + `<div class="section section-pad section-tight-top">${duoBlock()}</div>` + nextStep() + bookingBand(),
    choice: () => choiceSection() + nextStep() + bookingBand(),
    prices: () => pageHero(page) + pricesSection() + nextStep() + bookingBand(),
    about: () => aboutSection() + gallerySection() + nextStep() + bookingBand(),
    reviews: () => reviewsSection({main: true}) + gallerySection({hideMob: true}) + nextStep() + bookingBand(),
    contact: () => pageHero(page) + bookSection() + contactSection() + findUsSection() + faqSection({hideMob: true}),
    legal: () => pageHero(page) + legalPage(),
    notfound: () => pageHero(page) + notFoundLinks()
  }[key]();

  const routeProgress = key === 'home' ? 0 : (stepIndex + 1) / ROUTE.length;
  const routeLink = (k, i) => `<li class="${i < stepIndex ? 'is-past' : ''}${k === key ? ' is-current' : ''}" data-route="${i + 1}"><a href="${P(k)}"${k === key ? ' aria-current="page"' : ''}><span class="route-label">${esc(t.pages[k].nav)}</span></a></li>`;
  const navLink = (k, label) => `<a href="${P(k)}"${k === key ? ' aria-current="page"' : ''}>${esc(label ?? t.pages[k].nav)}</a>`;

  // Structured data als één @graph: bedrijf, website, pagina, kruimelpad, diensten en FAQ.
  const base = canonicalBase.replace(/\/$/, '');
  const bizId = `${base}/#business`;
  const pageUrl = urlFor(lang, key);
  const offers = treatments.map(tr => ({
    '@type': 'Offer',
    itemOffered: {'@type': 'Service', name: tr.name, description: tr.description, serviceType: tr.name, areaServed: 'Zoetermeer', provider: {'@id': bizId}},
    ...(tr.durations?.length ? {priceSpecification: tr.durations.map(d => ({'@type': 'UnitPriceSpecification', price: d.price, priceCurrency: 'EUR', valueAddedTaxIncluded: true, referenceQuantity: {'@type': 'QuantitativeValue', value: d.minutes, unitCode: 'MIN'}}))} : {})
  }));
  const allPrices = treatments.flatMap(tr => (tr.durations || []).map(d => d.price));
  const business = {
    '@type': ['HealthAndBeautyBusiness', 'LocalBusiness'],
    '@id': bizId,
    name: site.businessName,
    description: site.seo.description,
    slogan: site.tagline,
    url: urlFor(lang, 'home'),
    telephone: `+${site.phoneInternational}`,
    email: site.email,
    image: [absoluteUrl(site.hero.image), absoluteUrl(site.trust.image)],
    logo: absoluteUrl('/assets/images/logo-montra.png'),
    priceRange: allPrices.length ? `€${Math.min(...allPrices)}–€${Math.max(...allPrices)}` : undefined,
    currenciesAccepted: 'EUR',
    address: {'@type': 'PostalAddress', streetAddress, postalCode: (postalCity.match(/\d{4}\s?[A-Z]{2}/) || ['2723 RN'])[0], addressLocality: 'Zoetermeer', addressRegion: 'Zuid-Holland', addressCountry: 'NL'},
    areaServed: {'@type': 'City', name: 'Zoetermeer'},
    hasMap: site.reviews.googleMapsUrl,
    sameAs: [...new Set([site.reviews.googleMapsUrl, site.treatwell.bookingUrl, ...followLinks.map(s => s.url)])],
    knowsAbout: ['Thaise massage', 'Thai massage', ...treatments.map(tr => tr.name)],
    employee: {'@type': 'Person', jobTitle: lang === 'nl' ? 'Masseuse' : 'Massage therapist', worksFor: {'@id': bizId}, knowsAbout: 'Thaise massage', hasCredential: {'@type': 'EducationalOccupationalCredential', credentialCategory: 'certificate', name: lang === 'nl' ? 'Certificaat Thaise massage' : 'Certificate in Thai massage'}, ...(site.trust.about ? {description: site.trust.about.intro} : {})},
    identifier: {'@type': 'PropertyValue', propertyID: 'KvK', value: site.kvk},
    ...(site.vatId ? {vatID: site.vatId} : {}),
    openingHoursSpecification: site.openingHours.filter(h=>h.open).map(h => ({
      '@type': 'OpeningHoursSpecification',
      dayOfWeek: `https://schema.org/${['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][h.dayIndex]}`,
      opens: h.from,
      closes: h.to
    })),
    hasOfferCatalog: {'@type': 'OfferCatalog', name: t.pages.treatments.nav, itemListElement: offers},
    acceptsReservations: true,
    potentialAction: {'@type': 'ReserveAction', name: t.book, target: {'@type': 'EntryPoint', urlTemplate: site.treatwell.bookingUrl, inLanguage: t.htmlLang, actionPlatform: ['https://schema.org/DesktopWebPlatform', 'https://schema.org/MobileWebPlatform']}, result: {'@type': 'Reservation', name: t.book}}
  };
  const graph = [
    business,
    {'@type': 'WebSite', '@id': `${base}/#website`, url: urlFor(lang, 'home'), name: site.businessName, inLanguage: t.htmlLang, publisher: {'@id': bizId}},
    {'@type': 'WebPage', '@id': `${pageUrl}#webpage`, url: pageUrl, name: seo.title, description: seo.description, inLanguage: t.htmlLang, isPartOf: {'@id': `${base}/#website`}, about: {'@id': bizId}, primaryImageOfPage: absoluteUrl(site.hero.image)},
    ...(key === 'home' ? [] : [{'@type': 'BreadcrumbList', itemListElement: [
      {'@type': 'ListItem', position: 1, name: t.navHome || 'Home', item: urlFor(lang, 'home')},
      {'@type': 'ListItem', position: 2, name: page.nav, item: pageUrl}
    ]}]),
    ...((key === 'home' || key === 'contact') && faqItems.length ? [{'@type': 'FAQPage', '@id': `${pageUrl}#faq`, mainEntity: faqItems.map(([q, a]) => ({'@type': 'Question', name: q, acceptedAnswer: {'@type': 'Answer', text: a}}))}] : [])
  ];
  const schema = {'@context': 'https://schema.org', '@graph': graph};

  // Oude one-page links (/#prijzen) doorsturen naar de nieuwe pagina's.
  const legacyAnchors = {keuzehulp: P('choice'), prijzen: P('prices'), over: P('about'), contact: P('contact')};
  const imageSets = Object.fromEntries(treatments.map(tr => IMAGES[tr.image] ? [tr.image, {avif: srcset(IMAGES[tr.image].avif), webp: srcset(IMAGES[tr.image].webp)}] : null).filter(Boolean));
  const runtimeData = JSON.stringify({lang, page: key, site, treatments, packages, t: {...t.js, days: t.days}, story: S, legacyAnchors, imageSets}).replace(/</g,'\\u003c');
  const langSwitch = `<div class="lang-switch" role="group" aria-label="${esc(t.langAria)}">${Object.keys(LANGS).map(code => `<a href="${pagePath(code, key)}" hreflang="${code}" lang="${code}" data-lang="${code}"${code===lang?' aria-current="true"':''}>${code.toUpperCase()}</a>`).join('')}</div>`;

  return `<!doctype html>
<html lang="${t.htmlLang}" class="no-js">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
  <title>${esc(seo.title)}</title>
  <meta name="description" content="${esc(seo.description)}">
  <link rel="canonical" href="${esc(urlFor(lang, key))}">
  <link rel="alternate" hreflang="nl" href="${esc(urlFor('nl', key))}">
  <link rel="alternate" hreflang="en" href="${esc(urlFor('en', key))}">
  <link rel="alternate" hreflang="x-default" href="${esc(urlFor('nl', key))}">
  <meta name="robots" content="${key === 'notfound' ? 'noindex,follow' : 'index,follow,max-image-preview:large'}">
  <link rel="icon" href="/assets/icons/favicon-48.png" sizes="48x48" type="image/png">
  <link rel="icon" href="/assets/icons/icon-192.png" sizes="192x192" type="image/png">
  <link rel="apple-touch-icon" href="/assets/icons/apple-touch-icon.png">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="${esc(site.businessName)}">
  <meta name="twitter:card" content="summary_large_image">
  <meta property="og:locale" content="${t.ogLocale}">
  <meta property="og:locale:alternate" content="${lang === 'nl' ? ui.en.ogLocale : ui.nl.ogLocale}">
  <meta property="og:title" content="${esc(seo.title)}">
  <meta property="og:description" content="${esc(seo.description)}">
  <meta property="og:url" content="${esc(urlFor(lang, key))}">
  <meta property="og:image" content="${esc(absoluteUrl(site.hero.image))}">
  <meta property="og:image:alt" content="${esc(site.hero.imageAlt)}">
  <meta name="geo.region" content="NL-ZH">
  <meta name="geo.placename" content="Zoetermeer">
  <meta name="theme-color" content="#7a2468">
  <link rel="preload" href="/assets/fonts/instrument-sans-latin.woff2" as="font" type="font/woff2" crossorigin>${key === 'home' ? heroPreload : ''}
  <style>${FONT_CSS}</style>
  <link rel="stylesheet" href="/assets/site.css?v=${CSS_V}">${key === 'contact' ? `
  <link rel="preconnect" href="https://widget.treatwell.nl">` : ''}
  <script type="application/ld+json">${JSON.stringify(schema)}</script>
</head>
<body class="page-${key}" data-step="${stepIndex + 1}">
  <a class="skip-link" href="#main">${esc(t.skip)}</a>
  <header class="site-header" id="top" style="--route:${routeProgress}">
    <div class="header-inner">
      <a class="brand" href="${P('home')}" aria-label="${esc(t.brandAria)}">${logoImg}</a>
      <nav class="route" aria-label="${esc(S.routeAria)}">
        <ol>${ROUTE.map(routeLink).join('')}</ol>
      </nav>
      ${langSwitch}
      <a class="button button-book header-cta js-book" href="${esc(site.treatwell.bookingUrl)}" target="_blank" rel="noopener">${esc(t.book)}</a>
      <button class="menu-toggle" aria-label="${esc(t.menuOpen)}" aria-expanded="false" aria-controls="mobile-menu"><span></span><span></span></button>
    </div>
    <div class="mobile-menu" id="mobile-menu" hidden>
      <a href="${P('home')}"${key === 'home' ? ' aria-current="page"' : ''}>${esc(S.home)}</a>
      ${ROUTE.map((k, i) => `<a href="${P(k)}"${k === key ? ' aria-current="page"' : ''}>${esc(t.pages[k].nav)}</a>`).join('')}
      <a class="button button-book js-book" href="${esc(site.treatwell.bookingUrl)}" target="_blank" rel="noopener">${esc(t.book)}</a>
    </div>
  </header>

  <main id="main">${body}
  </main>

  <div class="ribbon ribbon-footer" aria-hidden="true"></div>
  <footer class="site-footer section-pad"><div class="footer-grid"><div class="footer-brand"><strong>Montra Thai Massage</strong><p>${esc(site.address)}<br><a href="tel:+${site.phoneInternational}">${esc(site.phoneDisplay)}</a><br><a href="mailto:${esc(site.email)}">${esc(site.email)}</a></p><p class="footer-ids hide-mob">${esc(t.kvk)} ${esc(site.kvk)}${site.vatId ? `<br>${esc(t.vat)} ${esc(site.vatId)}` : ''}</p>${socialIcons('footer-follow', ['google'])}${footerProof()}</div><nav class="footer-nav" aria-label="${esc(t.footerNavAria)}"><p class="footer-head">${esc(t.footerNavAria)}</p>${PAGE_KEYS.map(k => navLink(k)).join('')}</nav><div class="footer-links"><p class="footer-head">${esc(t.footerInfo)}</p>${Object.entries(t.legalTitles).map(([k, v]) => `<a href="${legalHref(k)}">${esc(v)}</a>`).join('')}<button type="button" data-consent-open>${esc(t.consent.settings)}</button></div>${key === 'contact' ? '' : `<div class="footer-map map-placeholder" data-map><div><p>${esc(site.address)}</p><button type="button" class="button button-ghost" data-load-map>${esc(t.loadMap)}</button><small>${esc(t.mapNote)}</small></div></div>`}</div><div class="footer-bottom"><span>© 2026 Montra Thai Massage<span class="only-mob"> · ${esc(t.kvk)} ${esc(site.kvk)}</span></span><span>${esc(site.noEroticText)}</span></div></footer>

  <section class="consent" data-consent role="region" aria-label="${esc(t.consent.aria)}" hidden>
    <strong>${esc(t.consent.title)}</strong>
    <p>${esc(t.consent.text)} <a href="${legalHref('privacy')}">${esc(t.consent.more)}</a></p>
    <div class="consent-actions"><button type="button" class="button button-primary" data-consent-choice="yes">${esc(t.consent.accept)}</button><button type="button" class="button button-ghost" data-consent-choice="no">${esc(t.consent.decline)}</button></div>
  </section>
  <div class="mobile-sticky"><a class="button button-book js-book" href="${esc(site.treatwell.bookingUrl)}" target="_blank" rel="noopener">${esc(t.book)} ${ARROW}</a></div>


  ${key === 'contact' ? '' : `<dialog class="modal book-modal" id="book-modal" aria-labelledby="book-modal-title">
    <div class="modal-shell book-shell"><button class="modal-close" data-close aria-label="${esc(t.close)}">×</button><div class="book-modal-head"><span class="eyebrow">${esc(t.bookOnline)}</span><h2 id="book-modal-title">${esc(site.booking.widgetTitle)}</h2></div><div class="book-frame-wrap">${agendaSkel()}<iframe id="book-frame" title="${esc(site.booking.widgetTitle)}"></iframe></div><p class="book-fallback"><a class="text-link" href="${esc(site.treatwell.bookingUrl)}" target="_blank" rel="noopener">${esc(site.booking.widgetFallback)} <span aria-hidden="true">↗</span></a></p></div>
  </dialog>`}

  <dialog class="modal treatment-modal" id="treatment-modal" aria-labelledby="treatment-detail-title">
    <div class="modal-shell treatment-detail-shell"><button class="modal-close" data-close aria-label="${esc(t.close)}">×</button>
      <div class="treatment-detail-grid">
        <div class="treatment-detail-image"><picture><source type="image/avif" id="treatment-detail-avif" sizes="(min-width: 900px) 560px, 100vw"><source type="image/webp" id="treatment-detail-webp" sizes="(min-width: 900px) 560px, 100vw"><img id="treatment-detail-image" alt="" decoding="async"></picture></div>
        <div class="treatment-detail-copy"><span class="eyebrow" id="treatment-detail-type"></span><h2 id="treatment-detail-title"></h2><p class="detail-lead" id="treatment-detail-description"></p><div class="detail-facts" id="treatment-detail-facts"></div><div class="detail-best"><strong>${esc(t.bestFor)}</strong><p id="treatment-detail-best"></p></div><div id="treatment-detail-prices" class="detail-prices"></div><button class="button button-book" id="treatment-detail-book">${esc(t.requestAppointment)}</button></div>
      </div>
    </div>
  </dialog>

  <script id="site-data" type="application/json">${runtimeData}</script>
  <script>document.documentElement.classList.replace('no-js','js')</script>
  <script src="/assets/site.js?v=${JS_V}" defer></script>
</body>
</html>`;
}

const minPrice = Math.min(...baseTreatments.flatMap(tr => (tr.durations || []).map(d => d.price)));

/* ---------- schrijven ---------- */
fs.rmSync(path.join(root,'dist'), {recursive:true, force:true});
fs.mkdirSync(path.join(root,'dist','assets'), {recursive:true});
const written = [];
for (const lang of Object.keys(LANGS)) {
  for (const key of [...PAGE_KEYS, ...EXTRA_KEYS]) {
    const rel = pagePath(lang, key).replace(/^\//, '');
    const file = path.join(root, 'dist', rel, 'index.html');
    fs.mkdirSync(path.dirname(file), {recursive:true});
    fs.writeFileSync(file, render(lang, key));
    written.push(pagePath(lang, key));
  }
}

// 404: Vercel toont dist/404.html bij een onbekende URL. Engelse variant op /en/404.
fs.writeFileSync(path.join(root,'dist','404.html'), render('nl', 'notfound'));
fs.writeFileSync(path.join(root,'dist','en','404.html'), render('en', 'notfound'));

const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${Object.keys(LANGS).flatMap(lang => [...PAGE_KEYS, ...EXTRA_KEYS].map(key => `  <url>
    <loc>${urlFor(lang, key)}</loc>
    <xhtml:link rel="alternate" hreflang="nl" href="${urlFor('nl', key)}"/>
    <xhtml:link rel="alternate" hreflang="en" href="${urlFor('en', key)}"/>
    <xhtml:link rel="alternate" hreflang="x-default" href="${urlFor('nl', key)}"/>
    <changefreq>weekly</changefreq>
    <priority>${key === 'home' ? (lang === 'nl' ? '1.0' : '0.8') : '0.7'}</priority>
  </url>`)).join('\n')}
</urlset>
`;
fs.writeFileSync(path.join(root,'dist','sitemap.xml'), sitemap);

// llms.txt: korte, feitelijke samenvatting voor AI-zoekmachines (ChatGPT, Perplexity, Claude, Gemini).
{
  const s = baseSite;
  const day = ['zondag','maandag','dinsdag','woensdag','donderdag','vrijdag','zaterdag'];
  const hours = [1,2,3,4,5,6,0].map(i => s.openingHours.find(h => h.dayIndex === i)).filter(Boolean)
    .map(h => `- ${day[h.dayIndex]}: ${h.open ? `${h.from}–${h.to}` : 'gesloten'}`).join('\n');
  const tl = baseTreatments.map(tr => `- [${tr.name}](${urlFor('nl','treatments')}): ${tr.description}${tr.durations?.length ? ` Prijzen: ${tr.durations.map(d => `${d.minutes} min €${d.price}`).join(', ')}.` : ' Duur en prijs in overleg.'}`).join('\n');
  const pages = PAGE_KEYS.map(k => `- [${ui.nl.pages[k].title}](${urlFor('nl', k)}): ${ui.nl.pages[k].description}`).join('\n');
  const enPages = PAGE_KEYS.map(k => `- [${ui.en.pages[k].title}](${urlFor('en', k)})`).join('\n');
  const llms = `# ${s.businessName}

> ${s.seo.description}

${s.businessName} is een massagesalon in Zoetermeer (Zuid-Holland). De masseuse (tevens eigenaar) is officieel gecertificeerd in Thaise massage en volgt regelmatig bijscholing. Afspraken boek je online via Treatwell (${s.treatwell.bookingUrl}); daar zie je welke tijden vrij zijn. Vragen of een cadeaubon: stuur een WhatsApp-bericht. ${s.noEroticText}

## Contact
- Adres: ${s.address}
- Online boeken: ${s.treatwell.bookingUrl} (Treatwell)
- Telefoon en WhatsApp: ${s.phoneDisplay} (https://wa.me/${s.phoneInternational})
- E-mail: ${s.email}
- KvK: ${s.kvk}
- Btw-id: ${s.vatId}
- Google-reviews: ${s.reviews.rating.toFixed(1)} uit ${s.reviews.count} (${s.reviews.googleMapsUrl})

## Openingstijden
${hours}

## Behandelingen en prijzen (inclusief btw)
${tl}

Strippenkaart: 5× 60 minuten €300 of 10× 60 minuten €585, aan te vragen via WhatsApp; niet geldig voor aromatherapie en hotstone. Cadeaubon op aanvraag. Duo massage (met z'n tweeën tegelijk): niet online te boeken, alleen via WhatsApp of telefoon; massage, duur en prijs in overleg. Geen erotische en/of seksuele diensten. Annuleren of verplaatsen is gratis tot 24 uur voor de afspraak; binnen 24 uur wordt 50% van het behandelbedrag gerekend, bij niet verschijnen zonder bericht 100%. Te laat komen kan de behandeling inkorten tegen het volledige tarief.

## Pagina's (Nederlands)
${pages}

## Pages (English)
${enPages}
`;
  fs.writeFileSync(path.join(root,'dist','llms.txt'), llms);
}

fs.copyFileSync(path.join(root,'assets','site.css'), path.join(root,'dist','assets','site.css'));
fs.copyFileSync(path.join(root,'assets','site.js'), path.join(root,'dist','assets','site.js'));
fs.cpSync(path.join(root,'assets','fonts'), path.join(root,'dist','assets','fonts'), {recursive:true});
fs.cpSync(path.join(root,'assets','icons'), path.join(root,'dist','assets','icons'), {recursive:true});
const imageDir = path.join(root,'assets','images');
if (fs.existsSync(imageDir)) fs.cpSync(imageDir, path.join(root,'dist','assets','images'), {recursive:true});
fs.copyFileSync(path.join(root,'robots.txt'), path.join(root,'dist','robots.txt'));
fs.mkdirSync(path.join(root,'dist','data'), {recursive:true});
for (const f of ['site.json','treatments.json','packages.json','legal.json']) fs.copyFileSync(path.join(root,'data',f), path.join(root,'dist','data',f));
console.log(`Built ${written.length} pages:\n  ${written.join('\n  ')}`);
