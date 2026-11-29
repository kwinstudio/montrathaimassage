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

  // Rustige motion: elementen komen zacht binnen als ze in beeld scrollen.
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const revealEls = qsa('main section:not(.hero) h2, .treatment-card, .time-blocks li, .package-card, .pass-card, .trust-media, .mat-photo, .gallery-item, .rest-strip img');
  if (!reduce && 'IntersectionObserver' in window) {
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

  const stickyCta = qs('.mobile-sticky');
  const updateStickyCta = () => {
    if (!stickyCta) return;
    stickyCta.classList.toggle('is-visible', window.scrollY > Math.max(420, window.innerHeight * .65));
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
  function openBooking(id, minutes){
    const inline = qs('[data-book-inline]');
    if (inline) {
      const f = qs('iframe', inline);
      if (f && id) f.src = twUrl(id, minutes, 'website_embed');
      inline.scrollIntoView({behavior: 'smooth', block: 'start'});
      return;
    }
    if (!bookModal) { window.location.href = TW.bookingUrl; return; }
    const frame = qs('#book-frame', bookModal);
    const src = twUrl(id, minutes);
    if (frame.dataset.src !== src) { frame.src = src; frame.dataset.src = src; }
    bookModal.showModal();
    document.body.classList.add('modal-open');
  }
  qsa('.js-book').forEach(el => el.addEventListener('click', e => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button === 1) return; // nieuw tabblad mag gewoon
    e.preventDefault();
    openBooking(el.dataset.treatment, el.dataset.minutes);
  }));

  // Contactpagina: de agenda staat in de pagina. Maakt het Treatwell-script geen iframe, dan zetten we hem er zelf in.
  const twInline = qs('#wahanda-online-booking-widget-iframe');
  if (twInline) {
    window.addEventListener('load', () => setTimeout(() => {
      if (twInline.querySelector('iframe')) return;
      twInline.innerHTML = `<iframe title="${qs('[data-book-inline] h2')?.textContent || 'Treatwell'}" src="${twSrc('website_embed')}" loading="lazy"></iframe>`;
    }, 2500));
  }

  qsa('[data-close]').forEach(btn => btn.addEventListener('click', () => { btn.closest('dialog')?.close(); document.body.classList.remove('modal-open'); }));
  [legalModal, treatmentModal, bookModal].filter(Boolean).forEach(d => d.addEventListener('click', e => { if(e.target === d){ d.close(); document.body.classList.remove('modal-open'); }}));
  [legalModal, treatmentModal, bookModal].filter(Boolean).forEach(d => d.addEventListener('close', () => document.body.classList.remove('modal-open')));

  function openTreatmentDetail(id){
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
    qs('#treatment-detail-prices').innerHTML = t.durations?.length
      ? t.durations.map(d => `<button type="button" class="detail-price js-detail-book" data-treatment="${t.id}" data-minutes="${d.minutes}"><b>${d.minutes} min</b>${euro(d.price)}</button>`).join('')
      : `<span><b>${T.durationPrice}</b>${T.onRequest}</span>`;
    qsa('.js-detail-book').forEach(btn => btn.addEventListener('click', () => { treatmentModal.close(); openBooking(btn.dataset.treatment, btn.dataset.minutes); }));
    const book = qs('#treatment-detail-book');
    book.dataset.treatment = t.id;
    treatmentModal.showModal();
    document.body.classList.add('modal-open');
  }

  qsa('.js-treatment-detail').forEach(btn => btn.addEventListener('click', () => openTreatmentDetail(btn.dataset.treatment)));
  qs('#treatment-detail-book')?.addEventListener('click', (e) => {
    const id = e.currentTarget.dataset.treatment;
    treatmentModal.close();
    openBooking(id);
  });

  qsa('[data-legal]').forEach(btn => btn.addEventListener('click', () => {
    const key = btn.dataset.legal;
    qs('#legal-title').textContent = btn.textContent.trim();
    qs('#legal-content').innerHTML = qs(`#${key}-template`).innerHTML;
    legalModal.showModal(); document.body.classList.add('modal-open');
  }));

  qs('[data-load-map]')?.addEventListener('click', () => {
    const wrap = qs('[data-map]');
    wrap.classList.add('is-loaded');
    wrap.innerHTML = `<iframe title="${T.mapTitle || 'Google Maps'}" loading="lazy" referrerpolicy="no-referrer-when-downgrade" src="https://www.google.com/maps?q=${encodeURIComponent(site.address)}&output=embed"></iframe>`;
  });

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

  function renderQuestion(){
    const q=questions[step];
    stepEl.textContent=String(step+1);
    progress.style.width=`${((step+1)/questions.length)*100}%`;
    helperContent.innerHTML=`<div class="choice-question"><h3>${q.title}</h3><div class="choice-options">${q.options.map(([v,l,s=''])=>`<button type="button" class="choice-option" data-value="${v}"><strong>${l}</strong>${s ? `<span>${s}</span>` : ''}</button>`).join('')}</div></div>`;
    qsa('.choice-option',helperContent).forEach(btn=>btn.addEventListener('click',()=>{
      answers[q.key]=btn.dataset.value;
      step++;
      step<questions.length?renderQuestion():renderResult();
    }));
  }

  function chooseResult(){
    const scores = Object.fromEntries(activeTreatments.map(t => [t.id,0]));
    const add=(id,n)=>{ if(id in scores) scores[id]+=n; };
    const goalMap={
      relax:[['aromatherapy',6],['relaxation',2]],
      muscles:[['deep-tissue',6],['thai-sport',4]],
      mobility:[['traditional-thai',7],['thai-sport',2]],
      upper:[['neck-back-shoulders',7],['deep-tissue',2]],
      head:[['relaxation',7],['neck-back-shoulders',2]]
    };
    const areaMap={
      full:[['aromatherapy',3],['traditional-thai',3],['deep-tissue',2]],
      upper:[['neck-back-shoulders',6],['deep-tissue',2],['relaxation',1]],
      legs:[['thai-sport',6],['deep-tissue',2]],
      head:[['relaxation',7],['neck-back-shoulders',2]],
    };
    const pressureMap={
      soft:[['aromatherapy',4],['relaxation',4]],
      medium:[['traditional-thai',4],['neck-back-shoulders',3],['aromatherapy',2]],
      firm:[['deep-tissue',5],['thai-sport',4],['traditional-thai',2]],
      either:[]
    };
    const oilMap={
      yes:[['aromatherapy',5],['deep-tissue',3]],
      no:[['traditional-thai',4],['neck-back-shoulders',3],['relaxation',2],['thai-sport',2]],
      either:[],
      unsure:[['aromatherapy',1],['traditional-thai',1]]
    };
    const contextMap={
      desk:[['neck-back-shoulders',6],['deep-tissue',2]],
      sport:[['thai-sport',7],['deep-tissue',3]],
      stress:[['aromatherapy',6],['relaxation',2]],
      traditional:[['traditional-thai',8]]
    };
    [goalMap[answers.goal],areaMap[answers.area],pressureMap[answers.pressure],oilMap[answers.oil],contextMap[answers.context]]
      .filter(Boolean).flat().forEach(([id,n])=>add(id,n));

    const priority=['aromatherapy','neck-back-shoulders','deep-tissue','traditional-thai','thai-sport','relaxation','rheumatism','pregnancy','oncology'];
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
    helperContent.innerHTML=`<div class="choice-result"><span class="eyebrow">${special?T.resultSpecial:T.resultMatch}</span><h3>${t.name}</h3><div class="result-type">${t.typeLabel || ''}</div><div class="result-card"><p>${t.description}</p><div class="result-facts"><span>${t.intensity || ''}</span><span>${t.oilLabel || ''}</span></div></div><p><small>${special?T.resultSpecialNote:T.resultNote}</small></p><div class="choice-result-actions"><button class="button button-book" id="choice-book">${special?T.contactUs:T.requestAppointment}</button><button class="button button-ghost" id="choice-detail">${T.viewTreatment}</button><button class="text-link" id="choice-restart">${T.restart}</button></div></div>`;
    qs('#choice-book').addEventListener('click',()=>{ if(special) window.open(`https://wa.me/${site.phoneInternational}`,'_blank','noopener'); else openBooking(t.id); });
    qs('#choice-detail').addEventListener('click',()=>openTreatmentDetail(t.id));
    qs('#choice-restart').addEventListener('click',resetChoice);
  }

  function startChoiceFromHero(value){
    Object.keys(answers).forEach(k=>delete answers[k]);
    if(value && value!=='help'){
      answers.goal=value;
      step=1;
    }else{
      step=0;
    }
    renderQuestion();
    qs('#keuzehulp')?.scrollIntoView({behavior:'smooth',block:'start'});
  }

  qsa('[data-hero-choice]').forEach(btn=>btn.addEventListener('click',()=>startChoiceFromHero(btn.dataset.heroChoice)));
  qsa('.js-start-choice').forEach(link=>link.addEventListener('click',()=>{ if(step>=questions.length) resetChoice(); }));
  renderQuestion();
  }
})();
