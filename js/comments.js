/* Comentários sem cadastro, no fim de cada página.
 *
 * Como funciona (tudo open source, sem banco e sem conta para o visitante):
 *  1. O visitante escolhe um apelido (fica salvo neste navegador) e escreve. O navegador cria
 *     sozinho uma chave Nostr para ele, que assina os comentários (o "#a1b2" ao lado do apelido).
 *  2. O comentário vai para vários relays públicos do Nostr (protocolo aberto e descentralizado),
 *     como um comentário NIP-22 sobre o endereço da página.
 *  3. O carteiro (automation/comments/sync.js, no PC de casa ou na Action de reserva) busca nos relays,
 *     confere a assinatura, aplica as mesmas regras daqui e grava em data/comments.json, no repositório.
 *  4. A página mostra o que está em data/comments.json + o que já está nos relays e ainda não foi
 *     gravado: o comentário aparece na hora para todo mundo.
 *
 * Na página: <section class="comments" data-comments="nome-da-pagina"></section>
 *            <script src="js/comments.js?v=2" defer></script>
 * Moderação: apague o comentário de data/comments.json e ponha o id dele (ou a chave "pk" da pessoa,
 *            para esconder tudo dela) em "hidden"; senão ele volta, porque continua nos relays.
 * Relays: lista "relays" em data/comments.json (e no CSP de fact-check.html e f4c3-sc4n.html).
 *
 * As regras também são usadas pelo carteiro no Node: require('../../js/comments.js').
 */
(function () {
  'use strict';

  const KIND = 1111; // NIP-22: comentário
  const LIMITS = { name: 32, text: 800 };
  const PAGE_RE = /^[a-z0-9-]{1,40}$/;
  const HEX64 = /^[a-f0-9]{64}$/;
  // links ficam de fora: é a principal porta de spam
  const LINK_RE = /(https?:\/\/|www\.|\b[a-z0-9-]+\.(com|net|org|br|io|xyz|ru|info|link|me|co|app|site|online|top|shop|ly|gg|tk)\b)/i;
  // caracteres de controle, invisíveis e de direção de texto (usados para disfarçar conteúdo)
  const CTRL_RE = /[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2066-\u2069]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;

  /** Normaliza e valida um comentário { p, n, t }. Devolve { ok, value } ou { ok: false, reason }. */
  function clean(input) {
    if (!input || typeof input !== 'object') return { ok: false, reason: 'formato inválido' };
    const p = String(input.p || '');
    if (!PAGE_RE.test(p)) return { ok: false, reason: 'página inválida' };
    let n = String(input.n || '').replace(CTRL_RE, '').replace(/\s+/g, ' ').trim();
    if (!n) n = 'anônimo';
    if (n.length > LIMITS.name) return { ok: false, reason: `apelido com mais de ${LIMITS.name} caracteres` };
    const t = String(input.t || '').replace(/\r\n?/g, '\n').replace(CTRL_RE, '')
      .replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
    if (t.length < 2) return { ok: false, reason: 'comentário vazio' };
    if (t.length > LIMITS.text) return { ok: false, reason: `comentário com mais de ${LIMITS.text} caracteres` };
    if (LINK_RE.test(n) || LINK_RE.test(t)) return { ok: false, reason: 'links não são aceitos' };
    return { ok: true, value: { p, n, t } };
  }

  // ---------------------------------------------------------------- Nostr

  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  const bytes = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16));
  const tag = (ev, name) => { const t = (ev.tags || []).find(x => Array.isArray(x) && x[0] === name); return t ? t[1] : undefined; };

  let noble = null;
  /** Carrega a assinatura (vendor/noble-secp256k1, MIT) só quando precisa. */
  function loadNoble() {
    if (!noble) {
      if (typeof document === 'undefined') {
        const path = require('path');
        const { pathToFileURL } = require('url');
        noble = import(pathToFileURL(path.join(__dirname, '..', 'vendor', 'noble-secp256k1', 'index.js')).href);
      } else {
        noble = import(new URL('../vendor/noble-secp256k1/index.js', SCRIPT_URL).href);
      }
    }
    return noble;
  }

  async function eventId(ev) {
    const data = new TextEncoder().encode(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]));
    return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
  }

  /** Monta e assina o evento de um comentário já limpo. */
  async function buildEvent(c, url, topic, secretHex, now = Math.floor(Date.now() / 1000)) {
    const { schnorr } = await loadNoble();
    const sk = bytes(secretHex);
    const ev = {
      pubkey: hex(schnorr.getPublicKey(sk)), created_at: now, kind: KIND,
      tags: [['I', url], ['K', 'web'], ['i', url], ['k', 'web'], ['t', topic], ['page', c.p], ['nick', c.n]],
      content: c.t
    };
    ev.id = await eventId(ev);
    ev.sig = hex(await schnorr.signAsync(bytes(ev.id), sk));
    return ev;
  }

  /** Confere o evento (formato, id, assinatura, regras) e devolve o comentário, ou null. */
  async function fromEvent(ev, topic) {
    try {
      if (!ev || ev.kind !== KIND || !HEX64.test(ev.id || '') || !HEX64.test(ev.pubkey || '') ||
          !/^[a-f0-9]{128}$/.test(ev.sig || '') || !Number.isInteger(ev.created_at) ||
          typeof ev.content !== 'string' || !Array.isArray(ev.tags)) return null;
      if (tag(ev, 't') !== topic) return null;
      if (ev.created_at > Date.now() / 1000 + 600) return null; // data no futuro
      const c = clean({ p: tag(ev, 'page'), n: tag(ev, 'nick'), t: ev.content });
      if (!c.ok || c.value.t !== ev.content.trim()) return null;
      if (await eventId(ev) !== ev.id) return null;
      const { schnorr } = await loadNoble();
      if (!(await schnorr.verifyAsync(bytes(ev.sig), bytes(ev.id), bytes(ev.pubkey)))) return null;
      return { id: ev.id, p: c.value.p, n: c.value.n, t: c.value.t, pk: ev.pubkey,
        at: new Date(ev.created_at * 1000).toISOString() };
    } catch { return null; }
  }

  /** Abre o relay, manda uma mensagem e junta as respostas até `done` ou o tempo acabar. */
  function talk(relay, msg, done, timeout = 8000) {
    return new Promise(resolve => {
      const got = [];
      let ws, end, settled = false;
      // fechar uma conexão ainda abrindo dispara "error" de novo: a trava evita voltar aqui
      const finish = ok => {
        if (settled) return;
        settled = true;
        clearTimeout(end);
        if (ws) { ws.onopen = ws.onerror = ws.onmessage = null; try { ws.close(); } catch {} }
        resolve({ relay, ok, got });
      };
      end = setTimeout(() => finish(false), timeout);
      try { ws = new WebSocket(relay); } catch { return finish(false); }
      ws.onopen = () => ws.send(JSON.stringify(msg));
      ws.onerror = () => finish(false);
      ws.onmessage = m => {
        let d; try { d = JSON.parse(m.data); } catch { return; }
        if (!Array.isArray(d)) return;
        got.push(d);
        if (done(d)) finish(true);
      };
    });
  }

  /** Busca em todos os relays os eventos do tópico (desde `since`) e devolve os comentários válidos. */
  async function fetchComments(relays, topic, since = 0) {
    const sub = 'c' + Math.random().toString(36).slice(2, 10);
    const filter = { kinds: [KIND], '#t': [topic], since, limit: 500 };
    const answers = await Promise.all(relays.map(r => talk(r, ['REQ', sub, filter], d => d[0] === 'EOSE' || d[0] === 'CLOSED')));
    const events = new Map();
    for (const a of answers) for (const d of a.got) if (d[0] === 'EVENT' && d[2] && d[2].id) events.set(d[2].id, d[2]);
    const out = [];
    for (const ev of events.values()) { const c = await fromEvent(ev, topic); if (c) out.push(c); }
    return { comments: out, reached: answers.filter(a => a.ok).length };
  }

  /** Publica o evento; devolve quantos relays aceitaram. */
  async function publish(relays, ev) {
    const answers = await Promise.all(relays.map(r => talk(r, ['EVENT', ev], d => d[0] === 'OK' && d[1] === ev.id)));
    return answers.filter(a => a.ok && a.got.some(d => d[0] === 'OK' && d[2] === true)).length;
  }

  /** Junta os comentários novos aos gravados: ignora ids já gravados, escondidos e textos repetidos. */
  function merge(data, incoming, allowedPages) {
    const pages = Object.assign({}, data.pages || {});
    const hidden = new Set(data.hidden || []);
    const added = [];
    for (const c of incoming.slice().sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))) {
      if (hidden.has(c.id) || hidden.has(c.pk)) continue;
      if (allowedPages && !allowedPages.has(c.p)) continue;
      const list = pages[c.p] ? pages[c.p].slice() : [];
      if (list.some(x => x.id === c.id || (x.t === c.t && x.pk === c.pk))) continue;
      const entry = { id: c.id, n: c.n, t: c.t, at: c.at, pk: c.pk };
      list.push(entry);
      list.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
      pages[c.p] = list;
      added.push(entry);
    }
    return { data: Object.assign({}, data, { pages }), added };
  }

  const API = { clean, buildEvent, fromEvent, fetchComments, publish, merge, loadNoble, LIMITS, KIND };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  if (typeof document === 'undefined') return;

  // ------------------------------------------------------------------ interface

  const SCRIPT_URL = document.currentScript ? document.currentScript.src : location.href;
  const STORE = { name: 'comments.name', key: 'comments.key', mine: 'comments.mine', last: 'comments.last' };
  const COOLDOWN_MS = 30 * 1000;
  const PENDING_MS = 3 * 24 * 60 * 60 * 1000;
  const LOOKBACK_S = 30 * 24 * 60 * 60; // a página busca nos relays os últimos 30 dias

  function store(key, value) {
    try {
      if (value === undefined) return JSON.parse(localStorage.getItem(key));
      localStorage.setItem(key, JSON.stringify(value));
    } catch { return null; }
  }
  /** Chave secreta Nostr deste navegador (criada na primeira vez). */
  async function secretKey() {
    let sk = store(STORE.key);
    if (!HEX64.test(sk || '')) {
      const { schnorr } = await loadNoble();
      sk = hex(schnorr.keygen().secretKey);
      store(STORE.key, sk);
    }
    return sk;
  }
  function el(tagName, cls, text) {
    const e = document.createElement(tagName);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function fmt(iso) {
    const d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleDateString('pt-BR') + ' ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  async function loadSaved() {
    const res = await fetch('data/comments.json', { cache: 'no-cache' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }

  function mount(box) {
    const page = box.dataset.comments;
    if (!PAGE_RE.test(page || '')) return;
    const url = location.origin + location.pathname + location.search; // endereço da página (NIP-22), sem #
    box.classList.add('comments');
    box.setAttribute('aria-labelledby', 'comments-title-' + page);

    const title = el('h2', 'comments-title', '// COMENTÁRIOS');
    title.id = 'comments-title-' + page;
    const intro = el('p', 'comments-intro', 'Deixe sua opinião ou sugestão sobre esta página. Sem cadastro: só um apelido, salvo neste navegador. Os comentários são públicos e vão para a rede aberta Nostr. Links não são aceitos.');

    const form = el('form', 'comments-form');
    form.noValidate = true;
    const nameLabel = el('label', 'comments-label', 'Apelido');
    const name = el('input', 'comments-input');
    Object.assign(name, { type: 'text', maxLength: LIMITS.name, autocomplete: 'nickname', placeholder: 'anônimo' });
    name.value = store(STORE.name) || '';
    nameLabel.append(name);
    const textLabel = el('label', 'comments-label', 'Comentário');
    const text = el('textarea', 'comments-input comments-text');
    Object.assign(text, { maxLength: LIMITS.text, rows: 4, required: true });
    textLabel.append(text);
    // campo-isca: invisível para pessoas, robôs costumam preencher
    const trap = el('input', 'comments-trap');
    Object.assign(trap, { type: 'text', name: 'website', tabIndex: -1, autocomplete: 'off' });
    trap.setAttribute('aria-hidden', 'true');
    const row = el('div', 'comments-row');
    const count = el('span', 'comments-count', `0/${LIMITS.text}`);
    const send = el('button', 'comments-send', 'ENVIAR');
    send.type = 'submit';
    row.append(count, send);
    const status = el('p', 'comments-status');
    status.setAttribute('role', 'status');
    form.append(nameLabel, textLabel, trap, row, status);

    const list = el('ol', 'comments-list');
    const empty = el('p', 'comments-empty', 'Carregando comentários…');
    box.replaceChildren(title, intro, form, empty, list);

    let cfg = null, hidden = new Set(), saved = [], pending = [];

    function render() {
      const mine = (store(STORE.mine) || []).filter(c => c.p === page && Date.now() - Date.parse(c.at) < PENDING_MS);
      const seen = new Set();
      const all = [];
      for (const c of [...saved, ...pending, ...mine]) {
        if (!c || seen.has(c.id) || hidden.has(c.id) || hidden.has(c.pk) || c.p !== page) continue;
        seen.add(c.id);
        all.push(c);
      }
      all.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)); // mais recentes primeiro
      const savedIds = new Set(saved.map(c => c.id));
      list.replaceChildren(...all.map(c => {
        const li = el('li', 'comments-item');
        const head = el('div', 'comments-meta');
        const when = el('time', 'comments-date', fmt(c.at));
        when.dateTime = c.at;
        head.append(el('strong', 'comments-name', c.n), el('span', 'comments-tag', '#' + String(c.pk || '').slice(0, 4)), when);
        if (!savedIds.has(c.id)) head.append(el('span', 'comments-new', 'novo'));
        li.append(head, el('p', 'comments-body', c.t));
        return li;
      }));
      empty.textContent = all.length ? '' : 'Ainda não há comentários. Seja a primeira pessoa a comentar.';
      empty.hidden = !!all.length;
    }

    text.addEventListener('input', () => { count.textContent = `${text.value.length}/${LIMITS.text}`; });

    form.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      status.textContent = '';
      if (trap.value) return;
      if (!cfg) { status.textContent = 'Os comentários ainda não carregaram. Tente de novo em instantes.'; return; }
      const wait = COOLDOWN_MS - (Date.now() - (store(STORE.last) || 0));
      if (wait > 0) { status.textContent = `Aguarde ${Math.ceil(wait / 1000)} s para comentar de novo.`; return; }
      const c = clean({ p: page, n: name.value, t: text.value });
      if (!c.ok) { status.textContent = 'Não enviado: ' + c.reason + '.'; return; }
      send.disabled = true;
      status.textContent = 'Enviando…';
      try {
        const event = await buildEvent(c.value, url, cfg.topic, await secretKey());
        const accepted = await publish(cfg.relays, event);
        if (!accepted) throw new Error('nenhum relay respondeu, tente mais tarde');
        const entry = await fromEvent(event, cfg.topic);
        const mine = (store(STORE.mine) || []).filter(x => Date.now() - Date.parse(x.at) < PENDING_MS);
        mine.push(entry);
        store(STORE.mine, mine);
        store(STORE.last, Date.now());
        if (name.value.trim()) store(STORE.name, c.value.n);
        text.value = '';
        count.textContent = `0/${LIMITS.text}`;
        status.textContent = 'Comentário publicado.';
        render();
      } catch (err) {
        status.textContent = 'Não foi possível enviar (' + err.message + ').';
      } finally {
        send.disabled = false;
      }
    });

    loadSaved().then(async data => {
      cfg = { topic: data.topic, relays: data.relays || [] };
      hidden = new Set(data.hidden || []);
      saved = (data.pages && data.pages[page] || []).map(c => Object.assign({ p: page }, c));
      render();
      try {
        const since = Math.floor(Date.now() / 1000) - LOOKBACK_S;
        pending = (await fetchComments(cfg.relays, cfg.topic, since)).comments;
        render();
      } catch { /* sem relays: fica só o que está gravado */ }
    }).catch(() => {
      empty.textContent = 'Não foi possível carregar os comentários agora.';
    });
  }

  function start() {
    if (!document.querySelector('link[href^="css/comments.css"]')) {
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'css/comments.css?v=1';
      document.head.append(css);
    }
    document.querySelectorAll('[data-comments]').forEach(mount);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
