(() => {
  const data = JSON.parse(document.getElementById('site-data').textContent);
  const {site, treatments, packages} = data;
  const T = data.t;

  const qs = (s, root=document) => root.querySelector(s);
  const qsa = (s, root=document) => [...root.querySelectorAll(s)];
  const euro = n => `€ ${Number(n).toFixed(0)}`;

  // Taalkeuze onthouden, zodat de automatische doorverwijzing iemand niet terugstuurt.
  qsa('.lang-switch a[data-lang]').forEach(a => a.addEventListener('click', () => {
    document.cookie = `montra_lang=${a.dataset.lang}; path=/; max-age=31536000; SameSite=Lax`;
  }));

  // Oude links naar de one-page site (bijv. /#prijzen) doorsturen naar de nieuwe pagina.
  const legacyId = location.hash.slice(1);
  if (legacyId && !document.getElementById(legacyId) && data.legacyAnchors?.[legacyId]) {
    location.replace(data.legacyAnchors[legacyId]);
    return;
  }

  // De route in de header loopt mee met het bezoek: op home vult hij zich tijdens het scrollen.
  const header = qs('.site-header');
  const routeItems = qsa('.route li');
  const steps = qsa('[data-route-step]');
  if (header && steps.length) {
    const total = routeItems.length || 6;
    const setStep = (n) => {
      header.style.setProperty('--route', String(n / total));
      routeItems.forEach(li => {
        const i = Number(li.dataset.route);
        li.classList.toggle('is-past', i < n);
        li.classList.toggle('is-current', i === n);
      });
    };
    const onScroll = () => {
      const mid = window.innerHeight * .45;
      let current = 0;
      steps.forEach(s => { if (s.getBoundingClientRect().top < mid) current = Number(s.dataset.routeStep); });
      setStep(current);
    };
    window.addEventListener('scroll', onScroll, {passive:true});
    onScroll();
  }

  // Echte, actuele informatie: is de salon vandaag open?
  const S = data.story || {};
  const openEls = qsa('[data-open-today]');
  if (openEls.length && S.openToday) {
    const now = new Date();
    const hours = site.openingHours;
    const today = hours.find(h => Number(h.dayIndex) === now.getDay());
    const mins = now.getHours() * 60 + now.getMinutes();
    const toMin = t => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
    let text;
    if (today?.open && mins < toMin(today.to)) {
      text = mins < toMin(today.from) ? S.openLater.replace('{t}', today.from) : S.openToday.replace('{t}', today.to);
    } else {
      for (let i = 1; i <= 7; i++) {
        const d = hours.find(h => Number(h.dayIndex) === (now.getDay() + i) % 7);
        if (d?.open) { text = S.closedToday.replace('{day}', (T.days?.[d.dayIndex] || d.day).toLowerCase()); break; }
      }
    }
    if (text) openEls.forEach(el => { el.textContent = text; el.classList.add('is-set'); });
  }

  // Hero-tekst: het woord komt wazig binnen en wordt scherp, zoals je ogen na een massage weer opengaan (keuze Kwin).
  const tw = qs('.hero-type .tw');
  if (tw) {
    let words = [];
    try { words = JSON.parse(tw.dataset.words || '[]'); } catch (e) {}
    if (words.length > 1) {
      let w = 0;
      const next = () => {
        tw.classList.add('is-blurred');
        setTimeout(() => {
          w = (w + 1) % words.length;
          tw.textContent = words[w];
          requestAnimationFrame(() => requestAnimationFrame(() => tw.classList.remove('is-blurred')));
          setTimeout(next, 3400 + 1400);
        }, 1200);
      };
      setTimeout(next, 3400);
    }
  }

  // Rustige motion: elementen komen zacht binnen als ze in beeld scrollen.
  const isPhone = window.matchMedia('(max-width: 700px)').matches;
  const revealEls = qsa('main section:not(.hero) h2, .treatment-card, .package-card, .pass-card, .trust-media, .mat-photo, .gallery-item, .rest-strip img');
  if (isPhone) revealEls.splice(0, revealEls.length, ...revealEls.filter(el => !el.closest('.treatment-grid-swipe')));
  if ('IntersectionObserver' in window) {
    const groups = new Map();
    revealEls.forEach(el => {
      const parent = el.parentElement;
      const i = groups.get(parent) || 0;
      groups.set(parent, i + 1);
      el.style.setProperty('--d', `${Math.min(i, 6) * 70}ms`);
      el.classList.add('reveal');
    });
    const io = new IntersectionObserver(entries => entries.forEach(e => {
      if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); }
    }), {rootMargin: '0px 0px -8% 0px', threshold: .08});
    revealEls.forEach(el => io.observe(el));
  }

  // Zodat :active (de afspraakknop die omkeert) ook op iPhone werkt.
  document.addEventListener('touchstart', () => {}, {passive:true});

  // Foto's komen zacht en wazig binnen en worden rustig scherp.
  qsa('main img').forEach(img => {
    if (img.complete || img.closest('.hero')) return;
    img.classList.add('is-loading');
    const done = () => { img.classList.add('is-loaded'); requestAnimationFrame(() => img.classList.remove('is-loading')); };
    img.addEventListener('load', done, {once:true});
    img.addEventListener('error', done, {once:true});
  });

  // Op de telefoon schuift de bovenbalk weg bij naar beneden lezen en komt terug bij omhoog scrollen.
  const siteHeader = qs('.site-header');
  if (siteHeader) {
    let lastY = window.scrollY;
    const phoneMq = window.matchMedia('(max-width: 700px)');
    window.addEventListener('scroll', () => {
      const y = window.scrollY;
      const menuOpen = qs('.menu-toggle')?.getAttribute('aria-expanded') === 'true';
      if (!phoneMq.matches || menuOpen || y < 80) siteHeader.classList.remove('is-hidden');
      else if (y > lastY + 6) siteHeader.classList.add('is-hidden');
      else if (y < lastY - 6) siteHeader.classList.remove('is-hidden');
      lastY = y;
    }, {passive:true});
  }

  // Behandelingen als veegstrook op de telefoon: streepjes laten zien waar je bent.
  qsa('.treatment-grid-swipe').forEach(grid => {
    const dots = grid.parentElement.querySelector('.swipe-dots');
    const cards = qsa('.treatment-card', grid);
    if (!dots || !cards.length) return;
    dots.innerHTML = cards.map((_, i) => `<i${i ? '' : ' class="on"'}></i>`).join('');
    grid.addEventListener('scroll', () => {
      const i = Math.min(cards.length - 1, Math.round(grid.scrollLeft / (cards[0].offsetWidth + 12)));
      qsa('i', dots).forEach((d, j) => d.classList.toggle('on', j === i));
    }, {passive:true});
  });

  // Veelgestelde vragen: het antwoord schuift zacht open en dicht.
  qsa('.faq-item').forEach(d => {
    const sum = qs('summary', d), body = qs('p', d);
    if (!sum || !body || !body.animate) return;
    sum.addEventListener('click', e => {
      e.preventDefault();
      if (d.open) {
        d.classList.add('is-closing');
        body.animate([{height: `${body.offsetHeight}px`, opacity: 1}, {height: '0px', opacity: 0}], {duration: 280, easing: 'cubic-bezier(.2,.7,.2,1)'})
          .onfinish = () => { d.open = false; d.classList.remove('is-closing'); };
      } else {
        d.open = true;
        body.animate([{height: '0px', opacity: 0}, {height: `${body.offsetHeight}px`, opacity: 1}], {duration: 340, easing: 'cubic-bezier(.2,.7,.2,1)'});
      }
    });
  });

  // Na een sprong naar een plek op de pagina licht die plek even zacht op.
  const flashTarget = (id) => {
    const el = id && document.getElementById(decodeURIComponent(id));
    if (!el || id === 'main') return;
    el.classList.remove('is-target'); void el.offsetWidth;
    setTimeout(() => el.classList.add('is-target'), 350);
  };
  document.addEventListener('click', e => {
    const a = e.target.closest('a[href*="#"]');
    if (!a) return;
    const url = new URL(a.href, location.href);
    if (url.pathname === location.pathname && url.hash.length > 1) flashTarget(url.hash.slice(1));
  });
  if (location.hash.length > 1) window.addEventListener('load', () => flashTarget(location.hash.slice(1)));
  document.addEventListener('animationend', e => { if (e.animationName === 'target-flash') e.target.classList.remove('is-target'); });

  const stickyCta = qs('.mobile-sticky');
  // Slim tonen: de vaste afspraakknop verdwijnt zodra er al een andere afspraakknop of de footer in beeld is.
  const inView = new Set();
  if (stickyCta && 'IntersectionObserver' in window) {
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => e.isIntersecting ? inView.add(e.target) : inView.delete(e.target));
      updateStickyCta();
    });
    qsa('.button-book, .site-footer').forEach(el => { if (!stickyCta.contains(el)) io.observe(el); });
  }
  const updateStickyCta = () => {
    if (!stickyCta) return;
    stickyCta.classList.toggle('is-visible', window.scrollY > Math.max(420, window.innerHeight * .65) && inView.size === 0);
  };
  window.addEventListener('scroll', updateStickyCta, {passive:true});
  window.addEventListener('resize', updateStickyCta);
  updateStickyCta();

  const menuButton = qs('.menu-toggle');
  const mobileMenu = qs('#mobile-menu');
  menuButton?.addEventListener('click', () => {
    const open = menuButton.getAttribute('aria-expanded') === 'true';
    menuButton.setAttribute('aria-expanded', String(!open));
    mobileMenu.hidden = open;
  });
  qsa('#mobile-menu a, #mobile-menu .js-book').forEach(el => el.addEventListener('click', () => { mobileMenu.hidden = true; menuButton?.setAttribute('aria-expanded','false'); }));

  const legalModal = qs('#legal-modal');
  const treatmentModal = qs('#treatment-modal');
  const activeTreatments = treatments.filter(t => t.active);

  /* ---------- Online boeken via Treatwell ----------
     Afspraakknoppen openen de Treatwell-agenda in een venster op de site (iframe, pas geladen bij de eerste klik).
     Op de contactpagina staat de agenda al in de pagina: daar scrolt de knop ernaartoe.
     Zonder JavaScript, of met ctrl/cmd-klik, is het een gewone link naar Treatwell. */
  const TW = site.treatwell || {};
  const bookModal = qs('#book-modal');
  const twSrc = (campaign) => `${TW.widgetUrl}?utm_source=widget&utm_medium=partners&utm_campaign=${campaign}`;
  // Met behandeling: Treatwell opent die behandeling. Met behandeling + duur: die staat direct in het winkelmandje.
  function twUrl(id, minutes, campaign = 'website_booknow'){
    const tr = activeTreatments.find(x => x.id === id);
    if (!tr?.treatwellId) return twSrc(campaign);
    const d = minutes && (tr.durations || []).find(x => x.minutes === Number(minutes));
    if (d?.treatwellOption) return `https://widget.treatwell.nl/availability?venueId=${TW.venueId}&proposedServices=${encodeURIComponent(JSON.stringify([{menuItemId: tr.treatwellId, optionIds: [d.treatwellOption]}]))}`;
    return `${twSrc(campaign)}#serviceDetails=${tr.treatwellId}`;
  }
  // Het boekvenster groeit uit de knop waarop je klikte, en krimpt er bij sluiten weer in.
  const EASE = 'cubic-bezier(.2,.7,.2,1)';
  let bookFrom = null;
  const growFrom = (dialog, rect) => {
    if (!rect || !dialog.animate) return;
    const b = dialog.getBoundingClientRect();
    if (!b.width) return;
    dialog.animate([{transformOrigin: '0 0', transform: `translate(${rect.left - b.left}px,${rect.top - b.top}px) scale(${rect.width / b.width},${rect.height / b.height})`, opacity: .3, borderRadius: '40px'}, {transformOrigin: '0 0', transform: 'none', opacity: 1}], {duration: 480, easing: EASE});
  };
  function closeDialog(d){
    if (!d?.open) return;
    if (d === bookModal && bookFrom?.isConnected && d.animate) {
      const r = bookFrom.getBoundingClientRect(), b = d.getBoundingClientRect();
      d.animate([{transformOrigin: '0 0', transform: 'none', opacity: 1}, {transformOrigin: '0 0', transform: `translate(${r.left - b.left}px,${r.top - b.top}px) scale(${r.width / b.width},${r.height / b.height})`, opacity: 0, borderRadius: '40px'}], {duration: 340, easing: EASE}).onfinish = () => d.close();
      return;
    }
    d.close();
  }
  // Laadplaats: weg zodra de agenda echt geladen is.
  const skelFor = el => el?.closest('.book-frame-wrap, .book-frame')?.querySelector('.agenda-skel');
  const watchFrame = frame => {
    const sk = skelFor(frame);
    if (!sk) return;
    sk.classList.remove('is-done');
    frame.addEventListener('load', () => sk.classList.add('is-done'), {once:true});
    setTimeout(() => sk.classList.add('is-done'), 12000);
  };
  // Kwin (29 nov): boeken gebeurt op Treatwell zelf, in een nieuw tabblad. Met behandeling + duur staat die al in het winkelmandje.
  function openBooking(id, minutes){
    // Let op: met 'noopener' geeft window.open altijd null terug; dan ging de eigen pagina óók naar Treatwell.
    const w = window.open(twUrl(id, minutes), '_blank');
    if (w) { try { w.opener = null; } catch (e) {} } else window.location.href = twUrl(id, minutes);
  }
  function openBookingInSite(id, minutes, srcEl){
    const inline = qs('[data-book-inline]');
    if (inline) {
      const f = qs('iframe', inline);
      if (f && id) { skelFor(f)?.classList.remove('is-done'); f.addEventListener('load', () => skelFor(f)?.classList.add('is-done'), {once:true}); f.src = twUrl(id, minutes, 'website_embed'); }
      inline.scrollIntoView({behavior: 'smooth', block: 'start'});
      return;
    }
    if (!bookModal) { window.location.href = TW.bookingUrl; return; }
    const frame = qs('#book-frame', bookModal);
    const src = twUrl(id, minutes);
    if (frame.dataset.src !== src) { watchFrame(frame); frame.src = src; frame.dataset.src = src; }
    bookModal.showModal();
    document.body.classList.add('modal-open');
    bookFrom = srcEl || null;
    growFrom(bookModal, srcEl?.getBoundingClientRect());
  }
  // Afspraakknoppen zijn gewone links naar Treatwell (target=_blank): de browser opent ze zelf in een nieuw tabblad.
  qsa('.js-book').forEach(el => el.addEventListener('click', e => {
    if (el.getAttribute('href')) return;
    e.preventDefault();
    openBooking(el.dataset.treatment, el.dataset.minutes);
  }));

  // Contactpagina: de agenda staat in de pagina. Maakt het Treatwell-script geen iframe, dan zetten we hem er zelf in.
  const twInline = qs('#wahanda-online-booking-widget-iframe');
  if (twInline) {
    const sk = skelFor(twInline);
    const hookFrames = () => qsa('iframe', twInline).forEach(f => { if (f.dataset.watched) return; f.dataset.watched = '1'; f.addEventListener('load', () => sk?.classList.add('is-done'), {once:true}); });
    hookFrames();
    new MutationObserver(hookFrames).observe(twInline, {childList: true, subtree: true});
    setTimeout(() => sk?.classList.add('is-done'), 12000);
    window.addEventListener('load', () => setTimeout(() => {
      if (twInline.querySelector('iframe')) return;
      twInline.innerHTML = `<iframe title="${qs('[data-book-inline] h2')?.textContent || 'Treatwell'}" src="${twSrc('website_embed')}" loading="lazy"></iframe>`;
    }, 2500));
  }

  qsa('[data-close]').forEach(btn => btn.addEventListener('click', () => closeDialog(btn.closest('dialog'))));
  [legalModal, treatmentModal, bookModal].filter(Boolean).forEach(d => d.addEventListener('click', e => { if(e.target === d) closeDialog(d); }));
  bookModal?.addEventListener('cancel', e => { e.preventDefault(); closeDialog(bookModal); });
  [legalModal, treatmentModal, bookModal].filter(Boolean).forEach(d => d.addEventListener('close', () => document.body.classList.remove('modal-open')));

  function openTreatmentDetail(id, srcImg){
    const t = activeTreatments.find(x => x.id === id);
    if (!t) return;
    const image = qs('#treatment-detail-image');
    const set = (data.imageSets || {})[t.image] || {};
    const avif = qs('#treatment-detail-avif'), webp = qs('#treatment-detail-webp');
    if (avif) avif.srcset = set.avif || '';
    if (webp) webp.srcset = set.webp || '';
    image.src = t.image;
    image.alt = t.imageAlt || t.name;
    qs('#treatment-detail-type').textContent = t.typeLabel || T.treatment;
    qs('#treatment-detail-title').textContent = t.name;
    qs('#treatment-detail-description').textContent = t.description;
    qs('#treatment-detail-best').textContent = t.bestFor || '';
    qs('#treatment-detail-facts').innerHTML = `<span><b>${T.intensity}</b>${t.intensity || T.tailored}</span><span><b>${T.oil}</b>${t.oilLabel || T.onRequest}</span>`;
    const book = qs('#treatment-detail-book');
    book.dataset.treatment = t.id;
    delete book.dataset.minutes;
    const pricesEl = qs('#treatment-detail-prices');
    const durs = t.durations || [];
    if (durs.length) {
      // Kies de duur: het blokje schuift mee en de prijs rolt naar het nieuwe bedrag.
      let sel = Math.max(0, durs.findIndex(d => d.minutes === 60));
      pricesEl.innerHTML = `<div class="dur-seg" role="radiogroup" aria-label="${T.durationPrice}" style="--n:${durs.length}"><span class="dur-ind" aria-hidden="true"></span>${durs.map((d, i) => `<button type="button" role="radio" aria-checked="${i === sel}" data-i="${i}">${d.minutes} min</button>`).join('')}</div><div class="dur-price"><span class="dur-amount" aria-live="polite"><span class="new">${euro(durs[sel].price)}</span></span><small>${durs[sel].minutes} min</small></div>`;
      const ind = qs('.dur-ind', pricesEl), amount = qs('.dur-amount', pricesEl), mins = qs('.dur-price small', pricesEl);
      const place = () => { ind.style.transform = `translateX(${sel * 100}%)`; book.dataset.minutes = durs[sel].minutes; };
      place();
      qsa('.dur-seg button', pricesEl).forEach(btn => btn.addEventListener('click', () => {
        const i = Number(btn.dataset.i);
        if (i === sel) return;
        sel = i;
        qsa('.dur-seg button', pricesEl).forEach(b => b.setAttribute('aria-checked', String(b === btn)));
        place();
        amount.innerHTML = `<span class="old">${qs('.new', amount).textContent}</span><span class="new">${euro(durs[sel].price)}</span>`;
        mins.textContent = `${durs[sel].minutes} min`;
      }));
    } else {
      pricesEl.innerHTML = `<span><b>${T.durationPrice}</b>${T.onRequest}</span>`;
    }
    treatmentModal.showModal();
    document.body.classList.add('modal-open');
    // De foto vliegt van de kaart naar zijn plek in het venster.
    const from = srcImg?.getBoundingClientRect();
    if (from?.width && treatmentModal.animate) {
      treatmentModal.animate([{opacity: 0}, {opacity: 1}], {duration: 260, easing: 'ease-out'});
      const go = () => {
        const to = image.getBoundingClientRect();
        if (!to.width) return;
        const fly = document.createElement('img');
        fly.className = 'fly-photo'; fly.src = image.currentSrc || image.src; fly.alt = '';
        Object.assign(fly.style, {left: `${to.left}px`, top: `${to.top}px`, width: `${to.width}px`, height: `${to.height}px`});
        treatmentModal.appendChild(fly);
        image.style.opacity = '0';
        fly.animate([{transformOrigin: '0 0', transform: `translate(${from.left - to.left}px,${from.top - to.top}px) scale(${from.width / to.width},${from.height / to.height})`}, {transformOrigin: '0 0', transform: 'none'}], {duration: 560, easing: 'cubic-bezier(.2,.7,.2,1)'})
          .onfinish = () => { image.style.opacity = ''; fly.remove(); };
        qs('.treatment-detail-copy', treatmentModal)?.animate([{opacity: 0, transform: 'translateY(12px)'}, {opacity: 1, transform: 'none'}], {duration: 420, delay: 200, fill: 'backwards', easing: 'ease-out'});
      };
      requestAnimationFrame(go);
    }
  }

  qsa('.js-treatment-detail').forEach(btn => btn.addEventListener('click', () => openTreatmentDetail(btn.dataset.treatment, btn.closest('.treatment-card')?.querySelector('.treatment-media img'))));
  qs('#treatment-detail-book')?.addEventListener('click', (e) => {
    const {treatment, minutes} = e.currentTarget.dataset;
    treatmentModal.close();
    openBooking(treatment, minutes, e.currentTarget);
  });

  // Google Maps: laadt pas na een klik op 'Kaart laden' (of eerder gegeven toestemming). Keuze 1 jaar in montra_consent.
  const loadMap = () => qsa('[data-map]:not(.is-loaded)').forEach(wrap => {
    wrap.classList.add('is-loaded');
    wrap.innerHTML = `<iframe title="${T.mapTitle || 'Google Maps'}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=${encodeURIComponent(site.businessName + ', ' + site.address)}&output=embed"></iframe>`;
  });
  const getConsent = () => (document.cookie.match(/(?:^|; )montra_consent=(yes|no)/) || [])[1];
  const setConsent = (v) => { document.cookie = `montra_consent=${v}; path=/; max-age=31536000; SameSite=Lax`; };
  const consentBox = qs('[data-consent]');
  const hideConsent = () => { if (consentBox) consentBox.hidden = true; };
  qsa('[data-load-map]').forEach(btn => btn.addEventListener('click', () => { setConsent('yes'); hideConsent(); loadMap(); }));
  qsa('[data-consent-choice]').forEach(btn => btn.addEventListener('click', () => {
    const v = btn.dataset.consentChoice;
    setConsent(v); hideConsent();
    if (v === 'yes') loadMap();
  }));
  qsa('[data-consent-open]').forEach(btn => btn.addEventListener('click', () => { if (consentBox) { consentBox.hidden = false; qs('button', consentBox)?.focus(); } }));
  const consent = getConsent();
  if (consent === 'yes') loadMap();
  // Melding alleen op desktop; op mobiel geen extra keuze in beeld (Hick's law), daar is 'Kaart laden' de toestemming.
  // Pas na wat scrollen, zodat de melding niet over de reviewregel en openingstijd in de hero valt.
  else if (!consent && consentBox && window.matchMedia('(min-width: 701px)').matches) {
    const showConsent = () => { if (window.scrollY > window.innerHeight * 0.6 && !getConsent()) { consentBox.hidden = false; window.removeEventListener('scroll', showConsent); } };
    window.addEventListener('scroll', showConsent, {passive: true});
    showConsent();
  }

  const helper = qs('[data-choice-helper]');
  if (helper) {
  const helperContent = qs('[data-choice-content]', helper);
  const stepEl = qs('[data-step]', helper);
  const progress = qs('[data-progress]', helper);
  const answers = {};
  const questions = T.questions;
  let step=0;

  function resetChoice(){
    step=0;
    Object.keys(answers).forEach(k=>delete answers[k]);
    renderQuestion();
  }

  // Als een rustig gesprek: beantwoorde vragen blijven klein staan (klik om terug te gaan),
  // de volgende vraag komt zacht in beeld.
  let animate=false;
  function logHtml(){
    return `<div class="choice-log">${questions.slice(0,step).map((q,i)=>{
      const o=q.options.find(([v])=>v===answers[q.key]);
      return o?`<button type="button" class="choice-done" data-back="${i}"><span>${q.title}</span><b>${o[1]}</b></button>`:'';
    }).join('')}</div>`;
  }
  function bindLog(){
    qsa('[data-back]',helperContent).forEach(b=>b.addEventListener('click',()=>{
      step=Number(b.dataset.back);
      questions.slice(step).forEach(q=>delete answers[q.key]);
      animate=true; renderQuestion();
    }));
  }
  function showNew(el){
    if(!animate||!el) return;
    el.classList.add('is-new');
    const r=el.getBoundingClientRect();
    if(r.bottom>window.innerHeight||r.top<0) el.scrollIntoView({behavior:'smooth',block:'nearest'});
  }
  function renderQuestion(){
    const q=questions[step];
    stepEl.textContent=String(step+1);
    progress.style.width=`${((step+1)/questions.length)*100}%`;
    helperContent.innerHTML=`${logHtml()}<div class="choice-question"><h3>${q.title}</h3><div class="choice-options">${q.options.map(([v,l,s=''])=>`<button type="button" class="choice-option" data-value="${v}"><strong>${l}</strong>${s ? `<span>${s}</span>` : ''}</button>`).join('')}</div></div>`;
    bindLog();
    showNew(qs('.choice-question',helperContent));
    let busy=false;
    qsa('.choice-option',helperContent).forEach(btn=>btn.addEventListener('click',()=>{
      if(busy) return; busy=true;
      btn.classList.add('is-picked');
      answers[q.key]=btn.dataset.value;
      setTimeout(()=>{
        step++; animate=true;
        step<questions.length?renderQuestion():renderResult();
      },320);
    }));
  }

  function chooseResult(){
    const scores = Object.fromEntries(activeTreatments.map(t => [t.id,0]));
    const add=(id,n)=>{ if(id in scores) scores[id]+=n; };
    const goalMap={
      relax:[['aromatherapy',6],['hot-stone',4],['thai-oil',2]],
      muscles:[['deep-tissue',6],['thai-sport',4],['hot-stone',1]],
      mobility:[['traditional-thai',7],['thai-sport',2]],
      upper:[['neck-back-shoulders',7],['deep-tissue',2]],
      head:[['migraine',7],['neck-back-shoulders',2]]
    };
    const areaMap={
      full:[['aromatherapy',3],['traditional-thai',3],['deep-tissue',2]],
      upper:[['neck-back-shoulders',6],['deep-tissue',2],['migraine',1]],
      legs:[['thai-sport',6],['deep-tissue',2]],
      head:[['migraine',7],['neck-back-shoulders',2]],
    };
    const pressureMap={
      soft:[['aromatherapy',4],['thai-oil',4],['migraine',2]],
      medium:[['traditional-thai',4],['neck-back-shoulders',3],['aromatherapy',2],['hot-stone',2]],
      firm:[['deep-tissue',5],['thai-sport',4],['traditional-thai',2]],
      either:[]
    };
    const oilMap={
      yes:[['aromatherapy',5],['deep-tissue',3],['thai-oil',3],['hot-stone',2]],
      no:[['traditional-thai',4],['neck-back-shoulders',3],['migraine',2],['thai-sport',2]],
      either:[],
      unsure:[['aromatherapy',1],['traditional-thai',1]]
    };
    const contextMap={
      desk:[['neck-back-shoulders',6],['deep-tissue',2]],
      sport:[['thai-sport',7],['deep-tissue',3]],
      stress:[['aromatherapy',6],['hot-stone',3],['thai-oil',2],['migraine',1]],
      traditional:[['traditional-thai',8]]
    };
    [goalMap[answers.goal],areaMap[answers.area],pressureMap[answers.pressure],oilMap[answers.oil],contextMap[answers.context]]
      .filter(Boolean).flat().forEach(([id,n])=>add(id,n));

    const priority=['aromatherapy','neck-back-shoulders','deep-tissue','traditional-thai','thai-sport','thai-oil','hot-stone','migraine','rheumatism','pregnancy','oncology'];
    return [...activeTreatments].sort((a,b)=>{
      const diff=(scores[b.id]||0)-(scores[a.id]||0);
      return diff || priority.indexOf(a.id)-priority.indexOf(b.id);
    })[0];
  }

  function renderResult(){
    stepEl.textContent='5';
    progress.style.width='100%';
    const t=chooseResult();
    const special=t.id==='oncology';
    const set=(data.imageSets||{})[t.image]||{};
    const photo=t.image?`<figure class="result-photo"><picture>${set.avif?`<source type="image/avif" srcset="${set.avif}" sizes="(min-width: 900px) 600px, 92vw">`:''}${set.webp?`<source type="image/webp" srcset="${set.webp}" sizes="(min-width: 900px) 600px, 92vw">`:''}<img src="${t.image}" alt="${t.imageAlt||t.name}"></picture></figure>`:'';
    helperContent.innerHTML=`${logHtml()}<div class="choice-result">${photo}<span class="eyebrow">${special?T.resultSpecial:T.resultMatch}</span><h3>${t.name}</h3><div class="result-type">${t.typeLabel || ''}</div><div class="result-card"><p>${t.description}</p><div class="result-facts"><span>${t.intensity || ''}</span><span>${t.oilLabel || ''}</span></div></div><p><small>${special?T.resultSpecialNote:T.resultNote}</small></p><div class="choice-result-actions"><button class="button button-book" id="choice-book">${special?T.contactUs:T.requestAppointment}</button><button class="button button-ghost" id="choice-detail">${T.viewTreatment}</button><button class="text-link" id="choice-restart">${T.restart}</button></div></div>`;
    qs('#choice-book').addEventListener('click',()=>{ if(special) window.open(`https://wa.me/${site.phoneInternational}`,'_blank','noopener'); else openBooking(t.id, null, qs('#choice-book')); });
    qs('#choice-detail').addEventListener('click',()=>openTreatmentDetail(t.id, qs('.result-photo img',helperContent)));
    qs('#choice-restart').addEventListener('click',()=>{animate=true;resetChoice();});
    bindLog();
    showNew(qs('.choice-result',helperContent));
  }

  function startChoiceFromHero(value){
    Object.keys(answers).forEach(k=>delete answers[k]);
    if(value && value!=='help'){
      answers.goal=value;
      step=1;
    }else{
      step=0;
    }
    animate=false;
    renderQuestion();
    qs('#keuzehulp')?.scrollIntoView({behavior:'smooth',block:'start'});
  }

  qsa('[data-hero-choice]').forEach(btn=>btn.addEventListener('click',()=>startChoiceFromHero(btn.dataset.heroChoice)));
  qsa('.js-start-choice').forEach(link=>link.addEventListener('click',()=>{ if(step>=questions.length) resetChoice(); }));
  renderQuestion();
  }
})();

// Openingstijden en extra vragen: op brede schermen open (zoals altijd), op mobiel ingeklapt.
(() => {
  const mq = window.matchMedia('(min-width: 701px)');
  const sync = () => document.querySelectorAll('details[data-open-wide]').forEach(d => { d.open = mq.matches; });
  sync(); mq.addEventListener?.('change', sync);
})();
