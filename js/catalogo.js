/* Catálogo: cards de produto a partir de data/catalogo.json.
 *
 * data/catalogo.json é GERADO da planilha "Vendas e Estoque" (aba Estoque):
 *   node automation/catalogo/from-sheet.js <Estoque.csv>
 * Não edite à mão: descrição, imagem, link de compra e post do mural ficam em
 * data/catalogo-extra.json (por ref) e entram na próxima geração.
 *
 * Cada produto: { ref, nome, linha, categorias: [...], status, descricao?, imagem?, link?, post?,
 *                 variantes: [{ tipo, preco, status: disponivel | ultimas | esgotado }] }
 *   - ref vira o id do card (produto-<ref>): é para onde o COMPRAR dos posts do mural aponta.
 *   - link: opcional, leva o COMPRAR para uma página externa em vez do pedido por mensagem.
 *
 * A mesma página serve o Kit Protesto (revolution-assets.html, data-loja="kit"), que lê data/kit.json.
 * Esse arquivo é editado à mão, no mesmo formato, e aceita ainda:
 *   - status "em-breve" no produto: aparece, mas não dá para pedir.
 *   - emoji: desenho do card enquanto não há imagem.
 *
 * Carrinho e pedido ficam em js/carrinho.js (carregado antes deste arquivo).
 */
(function () {
  'use strict';

  const REF_RE = /^[a-z0-9-]{1,35}$/;
  const EMOJI = { prints: '🖼️', adesivos: '🏷️', bottons: '📛', chaveiros: '🔑' };
  const VARIANT = { ultimas: 'últimas unidades', esgotado: 'esgotado' };

  const root = document.getElementById('catalogo');
  if (!root) return;
  const store = root.dataset.loja || 'catalogo';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function safeUrl(u) {
    u = String(u || '').trim();
    return /^(https?:\/\/|mailto:|[a-z0-9-]+\.html)/i.test(u) ? u : '';
  }

  function card(p) {
    const variants = Array.isArray(p.variantes) ? p.variantes : [];
    const soldOut = p.status === 'esgotado';
    const soon = p.status === 'em-breve';
    const link = safeUrl(p.link);
    const avail = soldOut || soon ? [] : variants.filter(v => v.status !== 'esgotado');
    const canOrder = !link && avail.length > 0;
    let chosen = avail[0];
    const art = el('article', 'product-card catalog-card');
    art.id = 'produto-' + p.ref;
    if (soldOut) art.classList.add('catalog-card--esgotado');

    const media = el('div', 'product-image-container');
    if (p.imagem) {
      const img = el('img', 'catalog-img');
      img.src = p.imagem;
      img.alt = p.nome;
      img.loading = 'lazy';
      media.append(img);
    } else {
      const ph = el('div', 'product-placeholder', p.emoji || EMOJI[(p.categorias || [])[0]] || '📦');
      ph.setAttribute('aria-hidden', 'true');
      media.append(ph);
    }
    if (soldOut || soon) media.append(el('span', 'catalog-flag', soldOut ? 'ESGOTADO' : 'EM BREVE'));

    const info = el('div', 'product-info');
    if (p.linha) info.append(el('span', 'catalog-cat', p.linha));
    info.append(el('h3', 'product-name', p.nome));
    if (p.descricao) info.append(el('p', 'product-description', p.descricao));

    const list = el('ul', 'catalog-variants');
    list.setAttribute('aria-label', 'Opções e preços');
    for (const v of variants) {
      const li = el('li', 'catalog-variant');
      if (v.status === 'esgotado') li.classList.add('catalog-variant--esgotado');
      const name = el('span', 'catalog-variant-type', v.tipo);
      if (VARIANT[v.status]) name.append(el('small', 'catalog-variant-note', VARIANT[v.status]));
      const cost = el('span', 'catalog-variant-price', v.preco);
      if (canOrder && avail.length > 1 && v.status !== 'esgotado') {
        const pick = el('input');
        pick.type = 'radio';
        pick.name = 'opcao-' + p.ref;
        pick.checked = v === chosen;
        pick.addEventListener('change', () => { chosen = v; showPrice(); });
        const label = el('label');
        label.append(pick, name, cost);
        li.append(label);
      } else li.append(name, cost);
      list.append(li);
    }
    info.append(list);

    if (p.post && REF_RE.test(p.post)) {
      const a = el('a', 'catalog-post', '📝 Ver no mural');
      a.href = 'mural.html?post=' + encodeURIComponent(p.post);
      info.append(a);
    }

    const foot = el('div', 'product-footer');
    const from = el('span', 'product-price');
    function showPrice() { from.textContent = chosen ? chosen.preco : ''; }
    showPrice();
    foot.append(from);
    const actions = el('div', 'catalog-actions');
    if (canOrder) {
      const item = () => ({ loja: store, ref: p.ref, nome: p.nome, tipo: chosen.tipo });
      const add = el('button', 'product-buy-btn', '+ CARRINHO');
      add.type = 'button';
      let timer;
      add.addEventListener('click', () => {
        const ok = Loja.add(item(), chosen.status === 'ultimas' ? Loja.MAX_LAST : Loja.MAX_QTY);
        add.textContent = ok ? 'ADICIONADO ✓' : 'LIMITE ATINGIDO';
        clearTimeout(timer);
        timer = setTimeout(() => { add.textContent = '+ CARRINHO'; }, 1500);
      });
      const now = el('button', 'product-buy-btn product-buy-btn--main', 'PEDIR AGORA');
      now.type = 'button';
      now.addEventListener('click', () => Loja.order(item()));
      actions.append(add, now);
    } else if (avail.length) {
      const buy = el('a', 'product-buy-btn', 'COMPRAR');
      buy.href = link;
      if (/^https?:/i.test(link)) { buy.target = '_blank'; buy.rel = 'noopener noreferrer'; }
      actions.append(buy);
    } else {
      const off = el('button', 'product-buy-btn', soon ? 'EM BREVE' : 'ESGOTADO');
      off.type = 'button';
      off.disabled = true;
      actions.append(off);
    }
    foot.append(actions);
    info.append(foot);
    art.append(media, info);
    return art;
  }

  function render(data) {
    const cats = data.categorias || {};
    const items = (data.produtos || []).filter(p => p && REF_RE.test(String(p.ref || '')) && p.nome);
    if (!items.length) return root.replaceChildren(el('p', 'catalog-empty', 'Ainda não há itens no catálogo.'));

    const has = (p, k) => (p.categorias || []).includes(k);
    const used = Object.keys(cats).filter(k => items.some(p => has(p, k)));
    const filters = el('div', 'catalog-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Filtrar por categoria');
    const count = el('p', 'catalog-count');
    const grid = el('div', 'products-grid catalog-grid');

    function show(cat) {
      filters.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cat === cat)));
      const shown = items.filter(p => cat === '*' || has(p, cat));
      count.textContent = `${shown.length} ${shown.length === 1 ? 'item' : 'itens'}`;
      grid.replaceChildren(...shown.map(card));
    }
    if (used.length > 1) {
      [['*', 'Todos'], ...used.map(k => [k, cats[k]])].forEach(([k, label]) => {
        const b = el('button', 'catalog-filter', label);
        b.type = 'button';
        b.dataset.cat = k;
        b.addEventListener('click', () => show(k));
        filters.append(b);
      });
    }
    root.replaceChildren(filters, count, grid);
    show('*');

    // veio de um post do mural (#produto-<ref>): o card só existe agora, então rola até ele
    const target = location.hash.startsWith('#produto-') && document.getElementById(location.hash.slice(1));
    if (target) {
      target.classList.add('catalog-card--alvo');
      target.scrollIntoView({ block: 'center' });
    }
  }

  fetch(Loja.STORES[store], { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(render)
    .catch(() => root.replaceChildren(el('p', 'catalog-empty', 'Não foi possível carregar o catálogo agora.')));
})();
