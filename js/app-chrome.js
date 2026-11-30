// Moldura "app de celular" das páginas internas (css/app.css, body.app).
// Monta o rótulo do banner e a barra do painel: Voltar + "i" com a explicação da página.
// A explicação vem de data/chatbot.json (a entrada cujo link é esta página);
// sem entrada, usa o subtítulo da página.
// A página escolhe o rótulo e a arte no <body>: data-kicker e data-hero.
(function () {
  const body = document.body;
  if (!body || !body.classList.contains('app')) return;

  // Banner: arte própria da página e rótulo "operação + título"
  const header = document.querySelector('.header');
  const titleEl = document.querySelector('.page-title');
  if (header) {
    const img = header.querySelector('.header-image');
    if (img && body.dataset.hero) img.src = body.dataset.hero;
    if (img) img.alt = '';
    const overlay = header.querySelector('.header-overlay');
    if (overlay) {
      const label = document.createElement('div');
      label.className = 'app-hero-label';
      label.setAttribute('aria-hidden', 'true');
      const kicker = document.createElement('span');
      kicker.className = 'app-hero-kicker';
      kicker.textContent = body.dataset.kicker || 'OPERAÇÃO';
      const title = document.createElement('span');
      title.className = 'app-hero-title';
      title.textContent = titleEl ? titleEl.textContent.trim() : document.title.split(' - ')[0];
      label.append(kicker, title);
      overlay.append(label);
    }
  }

  const content = document.querySelector('.page-content');
  if (!content) return;

  // O "← VOLTAR" do topo vai para a barra do painel
  const topBack = content.querySelector(':scope > .back-button[href="index.html"]');
  if (topBack) topBack.classList.add('app-moved');

  const bar = document.createElement('div');
  bar.className = 'app-panel-bar';
  const back = document.createElement('a');
  back.className = 'app-back';
  back.href = 'index.html';
  back.textContent = 'Voltar';
  const infoBtn = document.createElement('button');
  infoBtn.type = 'button';
  infoBtn.className = 'app-info-btn';
  infoBtn.setAttribute('aria-label', 'Sobre esta página');
  infoBtn.setAttribute('aria-expanded', 'false');
  infoBtn.setAttribute('aria-controls', 'app-info');
  infoBtn.innerHTML = '<span aria-hidden="true">i</span>';
  bar.append(back, infoBtn);

  const info = document.createElement('section');
  info.className = 'app-info';
  info.id = 'app-info';
  info.hidden = true;
  info.setAttribute('aria-label', 'Sobre esta página');
  const infoTitle = document.createElement('strong');
  infoTitle.className = 'app-info-title';
  infoTitle.textContent = '// SOBRE ESTA PÁGINA';
  const infoText = document.createElement('p');
  const sub = content.querySelector('.page-subtitle');
  infoText.textContent = sub ? sub.textContent.trim() : '';
  info.append(infoTitle, infoText);

  const spacer = document.createElement('div');
  spacer.className = 'app-panel-spacer';
  content.prepend(bar, info, spacer);

  infoBtn.addEventListener('click', () => {
    info.hidden = !info.hidden;
    infoBtn.setAttribute('aria-expanded', String(!info.hidden));
  });

  // Texto da explicação: a mesma base do chatbot 2B
  const page = location.pathname.split('/').pop() || 'index.html';
  fetch('data/chatbot.json')
    .then(r => (r.ok ? r.json() : null))
    .then(kb => {
      const entry = kb && kb.entries.find(e => e.link === page);
      if (entry && entry.answer) infoText.textContent = entry.answer;
    })
    .catch(() => {});

  // Voltar: se veio de outra página do site, volta no histórico; senão, vai ao hub
  back.addEventListener('click', e => {
    let sameSite = false;
    try { sameSite = document.referrer && new URL(document.referrer).origin === location.origin; } catch (_) {}
    if (sameSite && history.length > 1) { e.preventDefault(); history.back(); }
  });
})();
