// Moldura "app de celular" das páginas internas (css/app.css, body.app).
// Monta a barra de status, o rótulo do banner e a barra "Voltar" de baixo.
// A página escolhe o rótulo e a arte no <body>: data-kicker e data-hero.
(function () {
  const body = document.body;
  if (!body || !body.classList.contains('app')) return;
  const pad = n => String(n).padStart(2, '0');

  // Barra de status
  const status = document.createElement('div');
  status.className = 'hub-status';
  status.setAttribute('aria-hidden', 'true');
  status.innerHTML =
    '<span>0FF GR1D</span>' +
    '<span class="hub-status-right"><span class="app-clock">--:--</span>' +
    '<span class="hub-signal"><i></i><i></i><i></i><i></i></span>' +
    '<span class="hub-battery"></span></span>';
  body.prepend(status);
  const clock = status.querySelector('.app-clock');
  const tick = () => { const d = new Date(); clock.textContent = pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  tick();
  setInterval(tick, 15000);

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

  // O "← VOLTAR" do topo vira a barra de baixo
  const topBack = document.querySelector('.page-content > .back-button[href="index.html"]');
  if (topBack) topBack.classList.add('app-moved');

  const bar = document.createElement('nav');
  bar.className = 'app-bar';
  bar.setAttribute('aria-label', 'Navegação');
  bar.innerHTML =
    '<a href="index.html"><span class="app-bar-key" aria-hidden="true">A</span>Hub</a>' +
    '<a href="index.html" class="app-bar-back">Voltar<span class="app-bar-key" aria-hidden="true">B</span></a>';
  body.append(bar);

  // Voltar: se veio de outra página do site, volta no histórico; senão, vai ao hub
  bar.querySelector('.app-bar-back').addEventListener('click', e => {
    let sameSite = false;
    try { sameSite = document.referrer && new URL(document.referrer).origin === location.origin; } catch (_) {}
    if (sameSite && history.length > 1) { e.preventDefault(); history.back(); }
  });
})();
