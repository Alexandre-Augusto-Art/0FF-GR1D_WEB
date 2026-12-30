/* 2B - chatbot local
 * Busca semântica no navegador com Transformers.js. Nada é enviado a servidores:
 * o modelo é baixado uma vez (fica em cache) e as perguntas são processadas no aparelho.
 * Enquanto o modelo carrega (ou se falhar), usa busca por palavras-chave.
 * Uso: <script src="js/chatbot.js?v=N" defer></script> (suba o N quando mudar o chat)
 */
(function () {
  'use strict';

  const SCRIPT_URL = document.currentScript ? document.currentScript.src : location.href;
  // O CSS e a base herdam o ?v= do script: subir a versão na página atualiza os três.
  const VERSION = new URL(SCRIPT_URL).search;
  const EN = !!window.I18N && window.I18N.lang === 'en'; // js/i18n.js
  const KB_URL = new URL((EN ? '../data/chatbot.en.json' : '../data/chatbot.json') + VERSION, SCRIPT_URL).href;
  const CSS_URL = new URL('../css/chatbot.css' + VERSION, SCRIPT_URL).href;
  const TRANSFORMERS_URL = 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.0.2/dist/transformers.min.js';
  const MODEL_ID = 'Xenova/paraphrase-multilingual-MiniLM-L12-v2';
  const SEMANTIC_THRESHOLD = 0.5;
  const KEYWORD_BONUS = 0.08;

  const STOPWORDS = new Set(('a o as os um uma uns umas de do da dos das em no na nos nas por para pra com sem e ou que ' +
    'se me te eu voce voces ele ela isso isto esse essa este esta aqui ai la como qual quais quando onde ' +
    'quero queria tem ter tenho sobre mais muito pouco ja nao sim e eh ser sao estou esta meu minha seu sua ' +
    'algum alguma coisa favor oi ola fala explica explicar saber ' +
    (EN ? 'the an of to in on at for and or is are was be it this that these those what which how when where who do does can could would should my your you we they have has with from about tell me want' : '')).split(' '));

  let kb = null;
  let extractor = null;       // pipeline do Transformers.js
  let kbVectors = null;       // [{entry, vec}]
  let modelState = 'idle';    // idle | loading | ready | error
  let els = {};

  // ---------- util ----------
  function normalize(text) {
    return text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9\s-]/g, ' ').replace(/\s+/g, ' ').trim();
  }
  function tokens(text) {
    return normalize(text).split(' ').filter(t => t.length > 1 && !STOPWORDS.has(t));
  }
  function dot(a, b) {
    let s = 0;
    for (let i = 0; i < a.length; i++) s += a[i] * b[i];
    return s;
  }

  // ---------- busca por palavras-chave (fallback) ----------
  function keywordScore(entry, q) {
    if (!entry._kw) {
      entry._kw = new Set(entry.keywords.map(normalize));
      entry._ex = new Set(entry.examples.flatMap(tokens));
    }
    let score = 0;
    for (const t of q) {
      if (entry._kw.has(t)) score += 2;
      else if (entry._ex.has(t)) score += 1;
      else if (t.length > 4 && [...entry._kw].some(k => k.startsWith(t.slice(0, 5)))) score += 1;
    }
    return score;
  }

  function keywordMatch(query) {
    const q = tokens(query);
    if (!q.length) return null;
    let best = null;
    let bestScore = 0;
    for (const entry of kb.entries) {
      const score = keywordScore(entry, q);
      if (score > bestScore) { bestScore = score; best = entry; }
    }
    return bestScore >= 2 ? best : null;
  }

  // ---------- busca semântica ----------
  async function embed(texts) {
    const out = await extractor(texts, { pooling: 'mean', normalize: true });
    return out.tolist();
  }

  async function loadModel() {
    if (modelState !== 'idle') return;
    modelState = 'loading';
    setStatus('IA LOCAL: CARREGANDO...');
    try {
      const { pipeline, env } = await import(TRANSFORMERS_URL);
      env.allowLocalModels = false;
      const files = {};
      extractor = await pipeline('feature-extraction', MODEL_ID, {
        progress_callback: (p) => {
          if (p.status === 'progress' && p.total) {
            files[p.file] = { loaded: p.loaded, total: p.total };
            const all = Object.values(files);
            const pct = Math.round(100 * all.reduce((s, f) => s + f.loaded, 0) / all.reduce((s, f) => s + f.total, 0));
            setStatus('IA LOCAL: BAIXANDO ' + pct + '%');
          }
        }
      });
      setStatus('IA LOCAL: INDEXANDO...');
      const items = [];
      for (const entry of kb.entries) {
        for (const ex of [entry.title, ...entry.examples]) items.push({ entry, text: ex });
      }
      const vecs = await embed(items.map(i => i.text));
      kbVectors = items.map((it, i) => ({ entry: it.entry, vec: vecs[i] }));
      modelState = 'ready';
      setStatus('IA LOCAL: ATIVA', 'ok');
    } catch (err) {
      console.warn('[2B] IA local indisponível, usando modo básico.', err);
      modelState = 'error';
      setStatus('MODO BÁSICO', 'warn');
    }
  }

  // Nota final = similaridade semântica (melhor exemplo da entrada) + bônus por palavra-chave.
  async function semanticMatch(query) {
    const [qv] = await embed([query]);
    const q = tokens(query);
    const sem = new Map();
    for (const item of kbVectors) {
      const s = dot(qv, item.vec);
      if (s > (sem.get(item.entry) ?? -1)) sem.set(item.entry, s);
    }
    let best = null;
    let bestScore = -1;
    for (const [entry, s] of sem) {
      const score = s + KEYWORD_BONUS * Math.min(keywordScore(entry, q), 4);
      if (score > bestScore) { bestScore = score; best = entry; }
    }
    return { entry: best, score: bestScore };
  }

  async function findAnswer(query) {
    if (modelState === 'ready') {
      try {
        const { entry, score } = await semanticMatch(query);
        if (score >= SEMANTIC_THRESHOLD) return entry;
      } catch (err) {
        console.warn('[2B] erro na busca semântica', err);
      }
    }
    return keywordMatch(query);
  }

  // ---------- UI ----------
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text;
    return e;
  }

  function setStatus(text, kind) {
    if (!els.status) return;
    els.status.textContent = text;
    els.status.dataset.kind = kind || '';
  }

  function scrollDown() {
    els.log.scrollTop = els.log.scrollHeight;
  }

  function addMessage(who, text) {
    const msg = el('div', 'dsa-msg dsa-' + who);
    msg.appendChild(el('span', 'dsa-prefix', who === 'bot' ? '2B>' : 'VOCÊ>'));
    msg.appendChild(el('p', 'dsa-text', text));
    els.log.appendChild(msg);
    scrollDown();
    return msg;
  }

  function addAnswer(entry) {
    const msg = addMessage('bot', entry.answer);
    if (entry.soon) {
      msg.appendChild(el('span', 'dsa-soon', 'EM BREVE'));
    } else if (entry.link) {
      const target = new URL(entry.link, new URL('../', SCRIPT_URL));
      const clean = (p) => p.replace(/index\.html$/, '');
      const here = clean(target.pathname) === clean(location.pathname);
      if (!here) {
        const a = el('a', 'dsa-link', entry.linkLabel || ('ABRIR ' + entry.title.toUpperCase() + ' →'));
        a.href = target.href;
        if (/^https?:/.test(entry.link)) { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
        msg.appendChild(a);
      }
    }
    scrollDown();
  }

  async function handleQuestion(text) {
    const q = text.trim();
    if (!q) return;
    addMessage('user', q);
    els.input.disabled = true;
    const typing = addMessage('bot', '...');
    typing.classList.add('dsa-typing');
    const entry = await findAnswer(q);
    typing.remove();
    els.input.disabled = false;
    els.input.focus();
    if (entry) {
      addAnswer(entry);
    } else {
      addMessage('bot', kb.fallback);
    }
  }

  // Ícone do botão: a máscara da 2B (assets/icons/assistente-2b.svg), em currentColor para inverter no hover.
  const ICON_SVG = '<svg class="dsa-icon" viewBox="0 0 1163.755 826.14" fill="currentColor" aria-hidden="true"><path d="M121.843 234.254 L97.854 172.124 L203.693 215 L327.793 185.807 L492.172 350.186 L532.996 567.335 L165.125 638.963 L194.856 596.151 L0 262.915 Z M311.839 244.391 L165.125 281.234 L155.405 393.616 L232.707 567.335 L503.95 553.544 L454.584 360.948 Z"/><path d="M1041.912 234.254 L1065.901 172.124 L960.062 215 L835.962 185.807 L671.583 350.186 L630.759 567.335 L998.631 638.963 L968.899 596.151 L1163.755 262.915 Z M851.917 244.391 L998.631 281.234 L1008.35 393.616 L931.048 567.335 L659.805 553.544 L709.171 360.948 Z"/><polygon points="485.418,406.153 451.428,529.874 383.45,529.874 349.461,406.153 383.45,282.432 469.526,348.308"/><polygon points="678.337,406.153 712.327,529.874 780.305,529.874 814.295,406.153 780.305,282.432 694.229,348.308"/><polygon points="503.95,145.388 329.677,46.796 72.271,80.552 165.125,115.748 329.677,115.748 441.829,198.491"/><polygon points="659.805,145.388 834.078,46.796 1091.485,80.552 998.631,115.748 834.078,115.748 721.927,198.491"/><polygon points="492.172,790.343 581.878,725.325 581.878,764.265 492.172,826.14 411.039,725.325"/><polygon points="581.878,764.265 581.878,725.325 671.583,790.343 752.716,725.325 671.583,826.14"/><polygon points="210.817,135.328 232.215,156.726 210.817,178.124 189.419,156.726"/><polygon points="155.405,0 176.803,21.398 155.405,42.796 134.007,21.398"/></svg>';

  function build() {
    const css = el('link');
    css.rel = 'stylesheet';
    css.href = CSS_URL;
    document.head.appendChild(css);

    const toggle = el('button', 'dsa-toggle');
    toggle.innerHTML = ICON_SVG;
    toggle.type = 'button';
    toggle.setAttribute('aria-label', 'Abrir a 2B');
    toggle.setAttribute('aria-expanded', 'false');

    const panel = el('section', 'dsa-panel');
    panel.setAttribute('aria-label', '2B, assistente do site');
    panel.hidden = true;

    const head = el('header', 'dsa-head');
    const titles = el('div');
    titles.appendChild(el('strong', 'dsa-title', '2B'));
    els.status = el('span', 'dsa-status', 'IA LOCAL: EM ESPERA');
    titles.appendChild(els.status);
    const close = el('button', 'dsa-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Fechar assistente');
    head.append(titles, close);

    els.log = el('div', 'dsa-log');
    els.log.setAttribute('aria-live', 'polite');

    const form = el('form', 'dsa-form');
    els.input = el('input', 'dsa-input');
    els.input.type = 'text';
    els.input.placeholder = 'Pergunte sobre o site...';
    els.input.maxLength = 200;
    els.input.setAttribute('aria-label', 'Sua pergunta');
    const send = el('button', 'dsa-send', 'ENVIAR');
    send.type = 'submit';
    form.append(els.input, send);

    panel.append(head, els.log, form);
    document.body.append(panel, toggle);

    let started = false;
    function open(state) {
      panel.hidden = !state;
      toggle.setAttribute('aria-expanded', String(state));
      toggle.classList.toggle('dsa-active', state);
      if (state) {
        if (!started) {
          started = true;
          addMessage('bot', kb.greeting);
          loadModel();
        }
        els.input.focus();
      }
    }
    toggle.addEventListener('click', () => open(panel.hidden));
    close.addEventListener('click', () => open(false));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !panel.hidden) open(false); });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const v = els.input.value;
      els.input.value = '';
      handleQuestion(v);
    });
  }

  // Outras páginas (ex.: Fact Check) usam o mesmo modelo local para comparar textos, sem baixar outro.
  window.DedsecAssist = {
    get state() { return modelState; },
    /** Baixa/ativa o modelo (uma vez) e espera ficar pronto. Devolve true se deu certo. */
    async ready() {
      while (!kb && modelState === 'idle') await new Promise(r => setTimeout(r, 200));
      loadModel();
      while (modelState === 'loading') await new Promise(r => setTimeout(r, 200));
      return modelState === 'ready';
    },
    /** Vetores normalizados (produto escalar = similaridade). Só depois de ready(). */
    embed: texts => embed(texts),
    statusText: () => (els.status ? els.status.textContent : '')
  };

  async function init() {
    try {
      const res = await fetch(KB_URL);
      kb = await res.json();
    } catch (err) {
      console.warn('[2B] não foi possível carregar data/chatbot.json', err);
      modelState = 'error'; // destrava quem espera em DedsecAssist.ready()
      return;
    }
    build();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
