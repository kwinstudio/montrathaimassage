# Montra Thai Massage — website

Productieklare statische website voor Montra Thai Massage in Zoetermeer.

## Workflow

Pages CMS → GitHub `main` → Vercel.

De klant past alleen content aan in `data/*.json` via Pages CMS. De layout en interactie blijven in code beschermd.

## Belangrijkste bestanden

- `data/site.json` — hero, contact, openingstijden, reviews, SEO en galerij
- `data/treatments.json` — behandelingen, duur en prijzen
- `data/packages.json` — Montra Touch / Montra Bliss
- `data/legal.json` — voorwaarden en privacytekst
- `.pages.yml` — CMS-velden
- `assets/site.css` — ontwerp
- `assets/site.js` — menu, keuzehulp, reserveringsmodal, WhatsApp, kaart en juridische modals
- `build.mjs` — maakt de deploybare `dist/` map: 7 pagina's per taal plus `sitemap.xml`

## Lokaal testen

```bash
npm run build
npm run preview
```

Open daarna `http://localhost:4173`.

## Voor livegang controleren

1. Bevestig de zondagopeningstijd. De huidige website noemt 10:00–19:00; de Google-vermelding is afwijkend.
2. Kopieer de bestaande salonfoto's bij voorkeur naar `assets/images/` en vervang daarna de externe afbeeldings-URL's in de JSON via Pages CMS. Zo is de nieuwe site niet afhankelijk van de oude hosting.
3. Laat de juridische teksten door de ondernemer controleren, met name annulering, aansprakelijkheid en privacy.
4. Controleer alle WhatsApp-, telefoon-, Maps- en e-maillinks op mobiel.

## Tweetalig (NL / EN)

- `/` is Nederlands, `/en` is Engels. De knop NL/EN in de header wisselt handmatig.
- Automatisch: bezoekers waarvan de telefoon/browser niet op Nederlands staat, worden van `/` naar `/en` gestuurd (redirect in `vercel.json` op basis van `Accept-Language`). Kiest iemand zelf een taal, dan onthoudt het cookie `montra_lang` die keuze.
- `data/ui.json` — vaste teksten van de site in beide talen.
- `data/en.json` — Engelse vertaling van de content. Prijzen, duur, foto's, openingstijden en contactgegevens komen automatisch uit de Nederlandse bestanden. Ontbreekt een Engelse tekst, dan valt de site terug op de Nederlandse tekst.

## Pagina's

| Pagina | Nederlands | Engels |
|---|---|---|
| Home | `/` | `/en` |
| Behandelingen | `/behandelingen` | `/en/treatments` |
| Massagekeuze | `/massagekeuze` | `/en/massage-finder` |
| Prijzen | `/prijzen` | `/en/prices` |
| Over Montra | `/over-montra` | `/en/about` |
| Reviews | `/reviews` | `/en/reviews` |
| Contact | `/contact` | `/en/contact` |

Paginatitels, SEO-teksten en URL's staan in `data/ui.json` onder `pages`. Verander je een URL, pas dan ook de redirects in `vercel.json` aan. De sitemap wordt automatisch gemaakt. Oude links zoals `/#prijzen` sturen vanzelf door naar de nieuwe pagina.

## Verhaallijn van het ontwerp

De hele site volgt één bezoek aan de salon, van ochtend tot avond:

`Aankomen → Ontmoeten (Over Montra) → Kiezen (Massagekeuze) → Behandelen → Afrekenen (Prijzen) → Nagenieten (Reviews) → Afspraak (Contact)` — zonder zichtbare nummers; de koppen en de voortgangslijn in het menu vertellen de route.

- De navigatie is de route. Het magenta lijntje eronder laat zien hoe ver je in het bezoek bent; op de homepage loopt het mee tijdens het scrollen.
- Achtergronden zijn wit; alleen de afspraakband en footer zijn donker pruim.
- Onderaan elke pagina staat de volgende stap, zodat je van pagina naar pagina door het bezoek loopt.
- Huisstijl uit het logo (`assets/images/logo-montra.png`): pruim #7a2468 (lotus) en goud #d9a334 (hand), op een witte basis. Letter Instrument Sans. Goud is alleen voor de afspraakknop, zodat die overal opvalt.
- Hero: echte foto van de masseuse aan het werk (`hero-montra.jpg`, breed: `hero-montra-wide.jpg`).
- Bewezen principes: reviews naast elke afspraakknop (social proof), één opvallende knopkleur (Von Restorff), grote knoppen in duimbereik op mobiel (Fitts), weinig keuzes per scherm (Hick), voortgangslijn (goal gradient), "Vandaag open tot ..." uit de echte openingstijden, en echte besparing bij pakketten en strippenkaarten (anchoring). Geen nep-schaarste of aftelklokken.

## Snelheid

- Foto's: `build.mjs` maakt van elke foto in `assets/images/` kleinere AVIF- en WebP-versies in `assets/images/opt/` (met `sharp`, staat in `devDependencies`). De browser kiest zelf het formaat dat bij het scherm past; het origineel blijft de terugval. Een nieuwe foto via Pages CMS wordt bij de volgende build vanzelf omgezet. De eerste keer duurt dat even; daarna hergebruikt de build `assets/images/opt/manifest.json`.
- Lettertype (Instrument Sans) staat in `assets/fonts/`, niet meer bij Google Fonts.
- Treatwell-agenda op de contactpagina is een gewone iframe die pas laadt als je ernaartoe scrolt; geen Treatwell-script meer in de pagina.
- `site.css` en `site.js` krijgen een versienummer (`?v=…`) in de link; samen met de cache-headers in `vercel.json` hoeven terugkerende bezoekers ze niet opnieuw te downloaden.
