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
 *   - link: para onde o COMPRAR leva. Sem link o botão fica como EM BREVE.
 */
(function () {
  'use strict';

  const REF_RE = /^[a-z0-9-]{1,35}$/;
  const EMOJI = { prints: '🖼️', adesivos: '🏷️', bottons: '📛', chaveiros: '🔑' };
  const VARIANT = { ultimas: 'últimas unidades', esgotado: 'esgotado' };

  const root = document.getElementById('catalogo');
  if (!root) return;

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
  const price = s => Number(String(s).replace(/[^\d,]/g, '').replace(',', '.'));

  function card(p) {
    const variants = Array.isArray(p.variantes) ? p.variantes : [];
    const soldOut = p.status === 'esgotado';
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
      const ph = el('div', 'product-placeholder', EMOJI[(p.categorias || [])[0]] || '📦');
      ph.setAttribute('aria-hidden', 'true');
      media.append(ph);
    }
    if (soldOut) media.append(el('span', 'catalog-flag', 'ESGOTADO'));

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
      li.append(name, el('span', 'catalog-variant-price', v.preco));
      list.append(li);
    }
    info.append(list);

    if (p.post && REF_RE.test(p.post)) {
      const a = el('a', 'catalog-post', '📝 Ver no mural');
      a.href = 'mural.html?post=' + encodeURIComponent(p.post);
      info.append(a);
    }

    const foot = el('div', 'product-footer');
    const avail = variants.filter(v => v.status !== 'esgotado').map(v => price(v.preco)).filter(n => n > 0);
    const from = el('span', 'product-price');
    if (avail.length) {
      const min = Math.min(...avail);
      if (avail.length > 1) from.append(el('small', 'catalog-from', 'a partir de'));
      from.append('R$ ' + min.toFixed(2).replace('.', ','));
    }
    foot.append(from);
    const link = safeUrl(p.link);
    if (!soldOut && link) {
      const buy = el('a', 'product-buy-btn', 'COMPRAR');
      buy.href = link;
      if (/^https?:/i.test(link)) { buy.target = '_blank'; buy.rel = 'noopener noreferrer'; }
      foot.append(buy);
    } else {
      const off = el('button', 'product-buy-btn', soldOut ? 'ESGOTADO' : 'EM BREVE');
      off.type = 'button';
      off.disabled = true;
      foot.append(off);
    }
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

  fetch('data/catalogo.json', { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(render)
    .catch(() => root.replaceChildren(el('p', 'catalog-empty', 'Não foi possível carregar o catálogo agora.')));
})();
