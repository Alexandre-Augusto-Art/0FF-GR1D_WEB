/* Idioma do site: PT (padrão, é o que está escrito nas páginas) ou EN.
 *
 *  - Fica no <head>, sem defer. A escolha vale para o site todo (localStorage) e ?lang=en / ?lang=pt força uma.
 *  - Em EN, os textos são trocados na tela a partir de data/i18n-en.json, inclusive os que os scripts criam depois:
 *      "textos":  { "texto em português": "text in English" }   → texto idêntico (sem contar espaços repetidos)
 *      "modelos": [ ["EM {0} DIAS", "IN {0} DAYS"] ]             → texto com partes que mudam
 *  - O que não estiver no arquivo continua em português. Texto novo no site → acrescente a tradução lá.
 *  - Não traduz: comentários das pessoas, a mensagem do pedido e nada dentro de [data-sem-traducao].
 *  - As respostas da 2B em inglês ficam em data/chatbot.en.json; posts do Mural podem ter "en": { titulo, texto }.
 */
(function () {
  'use strict';

  const KEY = '0ffgr1d-idioma';
  const VERSAO = '1'; // suba ao mudar data/i18n-en.json
  const raiz = document.documentElement;
  const ler = () => { try { return localStorage.getItem(KEY); } catch (e) { return null; } };
  const guardar = v => { try { localStorage.setItem(KEY, v); } catch (e) { /* modo privado */ } };

  const pedido = new URLSearchParams(location.search).get('lang');
  if (pedido === 'en' || pedido === 'pt') guardar(pedido);
  const lang = (pedido === 'en' || pedido === 'pt' ? pedido : ler()) === 'en' ? 'en' : 'pt';

  /** Botão PT | EN. js/app-chrome.js põe na barra das páginas; na home ele entra no topo (abaixo). */
  function botao() {
    const box = document.createElement('div');
    box.className = 'lang-switch';
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', 'Idioma / Language');
    [['pt', 'PT', 'Português'], ['en', 'EN', 'English']].forEach(([id, sigla, nome]) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = sigla;
      b.lang = id === 'pt' ? 'pt-BR' : 'en';
      b.setAttribute('aria-label', nome);
      b.setAttribute('aria-pressed', String(id === lang));
      b.addEventListener('click', () => {
        if (id === lang) return;
        guardar(id);
        const url = new URL(location.href);
        url.searchParams.delete('lang');
        // sem ?lang= na URL, recarregar mantém a página e a aba (#) em que a pessoa está
        if (url.href === location.href) location.reload();
        else { history.replaceState(null, '', url); location.reload(); }
      });
      box.append(b);
    });
    return box;
  }

  window.I18N = { lang, botao };

  const pronto = f => (document.readyState === 'loading' ? document.addEventListener('DOMContentLoaded', f) : f());
  pronto(() => {
    const topo = document.querySelector('.hub-hero');
    if (topo) topo.append(botao());
  });
  if (lang !== 'en') return;

  /* ---------- inglês ---------- */
  raiz.lang = 'en';
  raiz.classList.add('i18n-espera'); // css/style.css esconde a página até a tradução chegar
  const mostrar = () => raiz.classList.remove('i18n-espera');
  setTimeout(mostrar, 2500);

  // datas dia/mês também em inglês (en-GB mantém a ordem)
  ['toLocaleDateString', 'toLocaleTimeString', 'toLocaleString'].forEach(m => {
    const original = Date.prototype[m];
    Date.prototype[m] = function (loc, opt) { return original.call(this, loc === 'pt-BR' ? 'en-GB' : loc, opt); };
  });

  const ATRIBUTOS = ['placeholder', 'aria-label', 'title', 'alt'];
  const FORA = 'script,style,svg,textarea,.lang-switch,.comments-item,.dsa-user .dsa-text,.cart pre,dialog pre,[data-sem-traducao]';
  let textos = null;
  let modelos = [];
  const feitos = new Map();

  const plano = s => s.replace(/\s+/g, ' ').trim();
  const modelo = ([pt, en]) => {
    const ordem = [];
    const re = plano(pt).split(/\{(\d)\}/).map((p, i) => {
      if (i % 2) { ordem.push(p); return '([\\s\\S]+?)'; }
      return p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    }).join('');
    return { re: new RegExp('^' + re + '$'), ordem, en };
  };
  function traduzir(s) {
    if (!textos || !/[A-Za-zÀ-ú]/.test(s)) return s;
    const chave = plano(s);
    let r = feitos.get(chave);
    if (r === undefined) {
      r = Object.prototype.hasOwnProperty.call(textos, chave) ? textos[chave] : null;
      for (let i = 0; r === null && i < modelos.length; i++) {
        const m = modelos[i];
        const v = m.re.exec(chave);
        if (v) r = m.en.replace(/\{(\d)\}/g, (_, n) => traduzir(v[m.ordem.indexOf(n) + 1]));
      }
      if (feitos.size > 3000) feitos.clear();
      feitos.set(chave, r);
    }
    return r === null ? s : s.match(/^\s*/)[0] + r + s.match(/\s*$/)[0];
  }

  const fora = el => !el || !!el.closest(FORA);
  function texto(no) {
    if (fora(no.parentElement)) return;
    const novo = traduzir(no.data);
    if (novo !== no.data) no.data = novo;
  }
  function atributos(el) {
    for (const a of ATRIBUTOS) {
      const v = el.getAttribute(a);
      if (!v || (el.closest(FORA) && !el.matches('textarea'))) continue;
      const novo = traduzir(v);
      if (novo !== v) el.setAttribute(a, novo);
    }
  }
  function arvore(no) {
    if (no.nodeType === 3) return texto(no);
    if (no.nodeType !== 1) return;
    atributos(no);
    no.querySelectorAll('[placeholder],[aria-label],[title],[alt]').forEach(atributos);
    const w = document.createTreeWalker(no, NodeFilter.SHOW_TEXT);
    const nos = [];
    while (w.nextNode()) nos.push(w.currentNode);
    nos.forEach(texto);
  }

  // conteúdo publicado todo dia só em português: a página avisa
  function avisoPt() {
    document.querySelectorAll('#w4k3-feed, #motivacao-feed, #os-events').forEach(el => {
      const p = document.createElement('p');
      p.className = 'lang-note';
      p.textContent = 'This section is updated daily and published in Portuguese only.';
      el.before(p);
      el.lang = 'pt-BR';
    });
  }

  window.I18N.t = traduzir;
  const avisar = window.alert.bind(window);
  window.alert = s => avisar(traduzir(String(s)));

  const dic = fetch(new URL('../data/i18n-en.json?v=' + VERSAO, document.currentScript.src))
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  pronto(() => dic.then(d => {
    textos = d.textos;
    modelos = d.modelos.map(modelo);
    arvore(raiz);
    if (document.body.dataset.info) document.body.dataset.info = traduzir(document.body.dataset.info);
    avisoPt();
    new MutationObserver(lista => {
      for (const m of lista) {
        if (m.type === 'characterData') texto(m.target);
        else if (m.type === 'attributes') atributos(m.target);
        else m.addedNodes.forEach(arvore);
      }
    }).observe(raiz, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATRIBUTOS });
  }).catch(err => console.warn('[i18n] tradução indisponível, mantendo português.', err)).then(mostrar));
})();
