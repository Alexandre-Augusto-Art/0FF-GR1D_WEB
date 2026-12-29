/* Carrinho e pedido da loja (Catálogo e Kit Protesto).
 *
 * Não há pagamento nem servidor: o pedido vira uma mensagem pronta e a pessoa a envia por WhatsApp,
 * Telegram ou e-mail. O carrinho fica só no navegador (localStorage), sem nenhum dado pessoal.
 *
 * CONTATOS: data/loja.json. Canal em branco não aparece.
 *   { "whatsapp": "5511999998888",   só números, com 55 e DDD
 *     "telegram": "meu_usuario",     sem @
 *     "email": "loja@exemplo.com" }
 *
 * O carrinho guarda só { loja, ref, tipo, qtd }: nome, preço e disponibilidade vêm sempre dos dados atuais.
 */
(function () {
  'use strict';

  const STORES = { catalogo: 'data/catalogo.json', kit: 'data/kit.json' };
  const KEY = '0ffgr1d-carrinho';
  const MAX_QTY = 20;
  const MAX_LAST = 2;     // "últimas unidades" = restam até 2 (LAST_UNITS em automation/catalogo/from-sheet.js)

  /* ---------- lógica pura (testada em tests/loja/carrinho.test.js) ---------- */

  const parsePrice = s => Number(String(s).replace(/[^\d,]/g, '').replace(',', '.')) || 0;
  const money = n => 'R$ ' + n.toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?=,))/g, '.');
  const same = (a, b) => a.loja === b.loja && a.ref === b.ref && a.tipo === b.tipo;

  function cleanCart(raw) {
    const out = [];
    for (const i of Array.isArray(raw) ? raw : []) {
      if (!i || !Object.hasOwn(STORES, i.loja) || typeof i.ref !== 'string' || typeof i.tipo !== 'string') continue;
      const qtd = Math.min(MAX_QTY, Math.floor(Number(i.qtd)));
      if (qtd >= 1 && !out.some(o => same(o, i))) out.push({ loja: i.loja, ref: i.ref, tipo: i.tipo, qtd });
    }
    return out;
  }

  /** Junta os itens do carrinho com os dados atuais. ok = false: saiu do ar ou esgotou. */
  function resolve(items, stores) {
    return items.map(i => {
      const p = (stores[i.loja] && stores[i.loja].produtos || []).find(x => x.ref === i.ref);
      const v = p && (p.variantes || []).find(x => x.tipo === i.tipo);
      const ok = !!v && v.status !== 'esgotado' && p.status !== 'esgotado' && p.status !== 'em-breve';
      const max = v && v.status === 'ultimas' ? MAX_LAST : MAX_QTY;
      return { ...i, ok, max, qtd: Math.min(i.qtd, max), nome: p ? p.nome : i.ref, unit: v ? parsePrice(v.preco) : 0 };
    });
  }

  const total = lines => lines.filter(l => l.ok).reduce((s, l) => s + l.unit * l.qtd, 0);

  function buildMessage(lines, code) {
    const rows = lines.filter(l => l.ok).map(l => `${l.qtd}x ${l.nome}, ${l.tipo}: ${money(l.unit * l.qtd)}`);
    return [`Oi! Quero fazer um pedido.`, '', `Pedido #${code}`, ...rows,
      `Total estimado: ${money(total(lines))} (frete a combinar)`].join('\n');
  }

  /** Links dos canais preenchidos em data/loja.json. */
  function channels(contacts, message, code) {
    const c = contacts || {};
    const out = [];
    const phone = String(c.whatsapp || '').replace(/\D/g, '');
    const user = String(c.telegram || '').trim().replace(/^@/, '');
    const email = String(c.email || '').trim();
    const text = encodeURIComponent(message);
    if (/^\d{10,15}$/.test(phone)) out.push({ id: 'whatsapp', label: 'WhatsApp', url: `https://wa.me/${phone}?text=${text}` });
    if (/^[a-z]\w{3,31}$/i.test(user)) out.push({ id: 'telegram', label: 'Telegram', url: `https://t.me/${user}?text=${text}` });
    if (/^[^\s@?&]+@[^\s@?&]+\.[^\s@?&]+$/.test(email)) {
      const body = encodeURIComponent(message.replace(/\n/g, '\r\n'));
      out.push({ id: 'email', label: 'E-mail', url: `mailto:${email}?subject=${encodeURIComponent('Pedido #' + code)}&body=${body}` });
    }
    return out;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parsePrice, money, cleanCart, resolve, total, buildMessage, channels };
    return;
  }

  /* ---------- página ---------- */

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function button(cls, text, onClick) {
    const b = el('button', cls, text);
    b.type = 'button';
    b.addEventListener('click', onClick);
    return b;
  }
  function newCode() {
    const abc = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';   // sem 0/O, 1/I/L
    return Array.from(crypto.getRandomValues(new Uint32Array(4)), n => abc[n % abc.length]).join('');
  }
  const getJson = url => fetch(url, { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });

  let cart = [];
  function load() {
    try { cart = cleanCart(JSON.parse(localStorage.getItem(KEY))); } catch (_) { cart = []; }
  }
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(cart)); } catch (_) { /* sem armazenamento: vale só nesta página */ }
    updateFab();
  }
  load();

  // botão flutuante
  const fabCount = el('span', 'cart-fab-count');
  const fab = button('cart-fab', '🛒 ', () => open(null));
  fab.append(fabCount);
  function updateFab() {
    const n = cart.reduce((s, i) => s + i.qtd, 0);
    fab.hidden = !n;
    fabCount.textContent = n;
    fab.setAttribute('aria-label', `Abrir carrinho: ${n} ${n === 1 ? 'item' : 'itens'}`);
  }

  // painel do pedido
  const dialog = el('dialog', 'cart');
  dialog.setAttribute('aria-labelledby', 'cart-title');
  const live = el('p', 'cart-live');
  live.setAttribute('role', 'status');
  document.body.append(fab, dialog, live);
  updateFab();
  dialog.addEventListener('click', e => { if (e.target === dialog) dialog.close(); });

  let single = null;      // "Pedir agora": pedido de um item só, sem mexer no carrinho
  let code = '';
  let info = null;        // { stores, contacts }
  let sent = false;

  function open(item) {
    single = item ? [{ ...item, qtd: 1 }] : null;
    code = newCode();
    sent = false;
    info = null;
    render();
    if (!dialog.open) dialog.showModal();
    const names = Object.keys(STORES);
    Promise.all([getJson('data/loja.json'), ...names.map(n => getJson(STORES[n]))])
      .then(([contacts, ...data]) => {
        info = { contacts, stores: Object.fromEntries(names.map((n, i) => [n, data[i]])) };
        render();
      })
      .catch(() => { info = { error: true }; render(); });
  }

  function setQty(item, qtd) {
    let list = single || cart;
    list = qtd < 1 ? list.filter(i => !same(i, item)) : list.map(i => (same(i, item) ? { ...i, qtd } : i));
    if (single) single = list; else { cart = list; save(); }
    render();
  }

  function lineRow(l) {
    const li = el('li', 'cart-line');
    const name = el('div', 'cart-line-name');
    name.append(el('strong', '', l.nome), el('span', '', l.tipo));
    li.append(name);
    const id = [l.loja, l.ref, l.tipo].join('|');
    if (l.ok) {
      const qty = el('div', 'cart-qty');
      const less = button('cart-step', '−', () => setQty(l, l.qtd - 1));
      less.setAttribute('aria-label', `Diminuir ${l.nome}, ${l.tipo}`);
      less.dataset.focus = id + '|-';
      less.disabled = l.qtd <= 1;
      const more = button('cart-step', '+', () => setQty(l, l.qtd + 1));
      more.setAttribute('aria-label', `Aumentar ${l.nome}, ${l.tipo}`);
      more.dataset.focus = id + '|+';
      more.disabled = l.qtd >= l.max;
      qty.append(less, el('span', 'cart-qty-n', String(l.qtd)), more);
      li.append(qty, el('span', 'cart-line-price', money(l.unit * l.qtd)));
    } else {
      li.classList.add('cart-line--off');
      li.append(el('span', 'cart-line-note', 'indisponível, fora do pedido'));
    }
    if (!single) {
      const rm = button('cart-remove', '✕', () => setQty(l, 0));
      rm.setAttribute('aria-label', `Remover ${l.nome}, ${l.tipo}`);
      li.append(rm);
    }
    return li;
  }

  function render() {
    const focus = document.activeElement && document.activeElement.dataset.focus;
    const head = el('div', 'cart-head');
    const title = el('h2', '', single ? 'SEU PEDIDO' : 'CARRINHO');
    title.id = 'cart-title';
    const close = button('cart-close', '✕', () => dialog.close());
    close.setAttribute('aria-label', 'Fechar');
    close.dataset.focus = 'close';
    head.append(title, close);
    const parts = [head];

    const items = single || cart;
    if (!items.length) parts.push(el('p', 'cart-note', 'O carrinho está vazio.'));
    else if (!info) parts.push(el('p', 'cart-note', 'Carregando…'));
    else if (info.error) parts.push(el('p', 'cart-note', 'Não foi possível carregar os preços agora. Verifique a conexão e abra o carrinho de novo.'));
    else parts.push(...orderParts(resolve(items, info.stores)));

    dialog.replaceChildren(...parts);
    if (focus) {
      const f = [...dialog.querySelectorAll('[data-focus]')].find(b => b.dataset.focus === focus);
      (f && !f.disabled ? f : close).focus();
    } else if (dialog.open && !dialog.contains(document.activeElement)) close.focus();
  }

  function orderParts(lines) {
    const list = el('ul', 'cart-lines');
    list.append(...lines.map(lineRow));
    const parts = [list];
    if (!lines.some(l => l.ok)) return parts;

    const sum = el('p', 'cart-total', 'Total estimado ');
    sum.append(el('strong', '', money(total(lines))));
    parts.push(sum, el('p', 'cart-note',
      'O pagamento não é feito aqui. A mensagem abre pronta e você só precisa enviar. Preço, estoque e frete são confirmados na conversa.'));

    const message = buildMessage(lines, code);
    const links = channels(info.contacts, message, code);
    const send = el('div', 'cart-send');
    for (const c of links) {
      const a = el('a', 'cart-channel', c.label);
      a.href = c.url;
      if (c.id !== 'email') { a.target = '_blank'; a.rel = 'noopener noreferrer'; }
      a.dataset.focus = c.id;
      a.addEventListener('click', () => { sent = true; setTimeout(render); });
      send.append(a);
    }
    if (links.length) parts.push(el('p', 'cart-label', 'ENVIAR PEDIDO POR'), send);
    else parts.push(el('p', 'cart-note cart-note--warn', 'Os canais de pedido ainda não estão abertos.'));

    const preview = el('details', 'cart-preview');
    preview.append(el('summary', '', 'Ver a mensagem'), el('pre', '', message));
    const copy = button('cart-link', 'Copiar mensagem', () => {
      const done = ok => { copy.textContent = ok ? 'Copiado ✓' : 'Não deu para copiar: abra "Ver a mensagem"'; };
      if (!navigator.clipboard) return done(false);
      navigator.clipboard.writeText(message).then(() => done(true), () => done(false));
    });
    copy.dataset.focus = 'copy';
    parts.push(preview, copy);

    if (!single) {
      const clear = button('cart-link', 'Esvaziar carrinho', () => { cart = []; save(); render(); });
      if (sent) parts.push(el('p', 'cart-note', 'Já enviou a mensagem? Então pode esvaziar o carrinho.'));
      parts.push(clear);
    }
    return parts;
  }

  // carrinho alterado em outra aba
  window.addEventListener('storage', e => {
    if (e.key !== KEY && e.key !== null) return;
    load();
    updateFab();
    if (dialog.open && !single) render();
  });
  // página restaurada pelo "voltar" do navegador
  window.addEventListener('pageshow', e => { if (e.persisted) { load(); updateFab(); } });

  window.Loja = {
    STORES, MAX_LAST, MAX_QTY,
    /** Soma 1 ao carrinho. max: limite da opção. Devolve false se já estava no limite. */
    add(item, max) {
      const cur = cart.find(i => same(i, item));
      const ok = !cur || cur.qtd < max;
      if (!cur) cart.push({ loja: item.loja, ref: item.ref, tipo: item.tipo, qtd: 1 });
      else if (ok) cur.qtd++;
      save();
      live.textContent = ok ? `${item.nome}, ${item.tipo}: adicionado ao carrinho.` : `${item.nome}, ${item.tipo}: limite atingido.`;
      return ok;
    },
    order(item) { open({ loja: item.loja, ref: item.ref, tipo: item.tipo }); }
  };
})();
