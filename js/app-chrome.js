// Moldura das páginas internas (css/app.css, body.app): "Voltar", idioma, "i" e o painel
// "Sobre esta página", que no computador fica sempre aberto ao lado do conteúdo.
// A explicação vem de data-info no <body> ou de data/chatbot.json (a entrada cujo link
// é esta página); sem nenhuma das duas, usa o subtítulo da página.
// data-layout="largo" no <body>: conteúdo na largura toda e explicação só pelo "i".
(function () {
  const body = document.body;
  if (!body || !body.classList.contains('app')) return;

  const content = document.querySelector('.page-content');
  if (!content) return;

  // O "← VOLTAR" do topo vai para a barra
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
  const end = document.createElement('div');
  end.className = 'app-panel-end';
  if (window.I18N) end.append(window.I18N.botao()); // PT | EN (js/i18n.js)
  end.append(infoBtn);
  bar.append(back, end);

  const info = document.createElement('aside');
  info.className = 'app-info';
  info.id = 'app-info';
  info.setAttribute('aria-label', 'Sobre esta página');
  const infoTitle = document.createElement('strong');
  infoTitle.className = 'app-info-title';
  infoTitle.textContent = 'Sobre esta página';
  const infoText = document.createElement('p');
  const sub = content.querySelector('.page-subtitle');
  infoText.textContent = body.dataset.info || (sub ? sub.textContent.trim() : '');
  const mark = document.createElement('div');
  mark.className = 'app-info-mark';
  mark.setAttribute('aria-hidden', 'true');
  const eyes = '<img src="assets/icons/assistente-2b.svg" alt="">';
  mark.innerHTML = eyes + '<span>0FF GR1D</span>' + eyes;
  info.append(infoTitle, infoText, mark);

  // A barra vem antes de tudo e a explicação logo depois do título
  content.prepend(bar);
  const head = content.querySelector(':scope > .page-header');
  (head || bar).after(info);

  // is-open só conta onde o painel não está sempre visível (celular e páginas largas)
  infoBtn.addEventListener('click', () => {
    const open = info.classList.toggle('is-open');
    infoBtn.setAttribute('aria-expanded', String(open));
  });

  // Texto da explicação: a mesma base do chatbot 2B
  if (!body.dataset.info) {
    const page = location.pathname.split('/').pop() || 'index.html';
    fetch(window.I18N && window.I18N.lang === 'en' ? 'data/chatbot.en.json' : 'data/chatbot.json')
      .then(r => (r.ok ? r.json() : null))
      .then(kb => {
        const entry = kb && kb.entries.find(e => e.link === page);
        if (entry && entry.answer) infoText.textContent = entry.answer;
      })
      .catch(() => {});
  }

  // Voltar: se veio de outra página do site, volta no histórico; senão, vai ao hub
  back.addEventListener('click', e => {
    let sameSite = false;
    try { sameSite = document.referrer && new URL(document.referrer).origin === location.origin; } catch (_) {}
    if (sameSite && history.length > 1) { e.preventDefault(); history.back(); }
  });
})();
