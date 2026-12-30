/* Mural (estilo Patreon): posts em data/posts.json.
 *
 *  mural.html            → feed com todos os posts e filtro por categoria
 *  mural.html?post=<id>  → o post inteiro + comentários (js/comments.js, chave "post-<id>")
 *
 * Para postar, acrescente no início de "posts" em data/posts.json:
 *   { "id": "meu-post", "data": "AAAA-MM-DD", "categoria": "bastidores",
 *     "titulo": "...", "texto": "Parágrafo 1\n\nParágrafo 2", "imagem": "assets/..." }
 *   - id: minúsculas, números e hífen, até 35 caracteres (vira o endereço e a chave dos comentários)
 *   - categoria: uma das chaves de "categorias"
 *   - imagem: opcional
 *   - "en": { "titulo": "...", "texto": "..." }: opcional, a versão em inglês
 * Post de produto: "categoria": "produto" e um bloco
 *   "produto": { "nome": "...", "preco": "R$ 00,00", "ref": "id-do-produto" }
 * O botão COMPRAR leva para o Catálogo (PRODUCTS_PAGE#produto-<ref>).
 * Item do Kit Protesto: acrescente "loja": "kit" no bloco produto (vai para a Revolution Assets).
 */
(function () {
  'use strict';

  const PRODUCTS_PAGE = 'catalogo.html';
  const STORES = { kit: 'revolution-assets.html' };
  const ID_RE = /^[a-z0-9-]{1,35}$/;
  const EXCERPT = 280;

  const root = document.getElementById('mural');
  if (!root) return;

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }
  function fmtDate(iso) {
    const d = new Date(iso + 'T12:00:00');
    return isNaN(d) ? iso : d.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', year: 'numeric' });
  }
  function productUrl(p) {
    const ref = p && ID_RE.test(String(p.ref || '')) ? '#produto-' + p.ref : '';
    return (STORES[p && p.loja] || PRODUCTS_PAGE) + ref;
  }
  function paragraphs(text) {
    return String(text || '').split(/\n{2,}/).map(s => s.trim()).filter(Boolean);
  }

  function badge(post, cats) {
    const b = el('span', 'mural-cat', cats[post.categoria] || post.categoria || 'Post');
    if (post.categoria === 'produto') b.classList.add('mural-cat--produto');
    return b;
  }

  function productBox(post) {
    const p = post.produto || {};
    const box = el('div', 'mural-product');
    const info = el('div', 'mural-product-info');
    info.append(el('span', 'mural-product-name', p.nome || post.titulo));
    if (p.preco) info.append(el('span', 'mural-product-price', p.preco));
    const buy = el('a', 'mural-buy', 'COMPRAR');
    buy.href = productUrl(p);
    box.append(info, buy);
    return box;
  }

  function card(post, cats, full) {
    const art = el('article', 'mural-post');
    if (post.categoria === 'produto') art.classList.add('mural-post--produto');
    const link = 'mural.html?post=' + encodeURIComponent(post.id);

    const meta = el('div', 'mural-meta');
    const time = el('time', 'mural-date', fmtDate(post.data));
    time.dateTime = post.data;
    meta.append(badge(post, cats), time);

    const title = el(full ? 'h2' : 'h3', 'mural-title');
    if (full) title.textContent = post.titulo;
    else { const a = el('a', '', post.titulo); a.href = link; title.append(a); }

    art.append(meta, title);

    if (post.imagem) {
      const img = el('img', 'mural-img');
      img.src = post.imagem;
      img.alt = '';
      img.loading = 'lazy';
      art.append(img);
    }

    const body = el('div', 'mural-body');
    const paras = paragraphs(post.texto);
    if (full) {
      paras.forEach(t => body.append(el('p', '', t)));
    } else {
      const all = paras.join(' ');
      body.append(el('p', '', all.length > EXCERPT ? all.slice(0, EXCERPT).replace(/\s+\S*$/, '') + '…' : all));
    }
    art.append(body);

    if (post.categoria === 'produto') art.append(productBox(post));

    if (!full) {
      const foot = el('div', 'mural-foot');
      const open = el('a', 'mural-open', '💬 Ler e comentar');
      open.href = link + '#comentarios';
      foot.append(open);
      art.append(foot);
    }
    return art;
  }

  function renderFeed(data) {
    const cats = data.categorias || {};
    const posts = data.posts;
    const used = Object.keys(cats).filter(k => posts.some(p => p.categoria === k));

    const head = el('section', 'mural-creator');
    if (data.criador && data.criador.avatar) {
      const av = el('img', 'mural-avatar');
      av.src = data.criador.avatar;
      av.alt = '';
      head.append(av);
    }
    const who = el('div', 'mural-creator-text');
    who.append(el('strong', 'mural-creator-name', (data.criador && data.criador.nome) || 'Mural'));
    if (data.criador && data.criador.sobre) who.append(el('p', '', data.criador.sobre));
    const n = posts.length;
    who.append(el('span', 'mural-creator-count', `${n} ${n === 1 ? 'post' : 'posts'}`));
    head.append(who);

    const filters = el('div', 'mural-filters');
    filters.setAttribute('role', 'group');
    filters.setAttribute('aria-label', 'Filtrar por categoria');
    const list = el('div', 'mural-list');

    function show(cat) {
      filters.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.cat === cat)));
      const shown = posts.filter(p => cat === '*' || p.categoria === cat);
      list.replaceChildren(...shown.map(p => card(p, cats, false)));
      if (!shown.length) list.append(el('p', 'mural-empty', 'Nenhum post nesta categoria.'));
    }
    [['*', 'Todos'], ...used.map(k => [k, cats[k]])].forEach(([k, label]) => {
      const b = el('button', 'mural-filter', label);
      b.type = 'button';
      b.dataset.cat = k;
      b.addEventListener('click', () => show(k));
      filters.append(b);
    });

    root.replaceChildren(head, filters, list);
    show('*');
  }

  function renderPost(data, post) {
    document.title = post.titulo + ' - MURAL - 0FF GR1D';
    const back = el('a', 'mural-back', '◀ Todos os posts');
    back.href = 'mural.html';
    const comments = el('section', 'comments');
    comments.id = 'comentarios';
    comments.dataset.comments = 'post-' + post.id;
    root.replaceChildren(back, card(post, data.categorias || {}, true), comments);
    // comments.js monta as caixas [data-comments] que existem quando ele carrega
    const s = document.createElement('script');
    s.src = 'js/comments.js?v=2';
    document.body.append(s);
    if (location.hash === '#comentarios') s.addEventListener('load', () => comments.scrollIntoView());
  }

  fetch('data/posts.json', { cache: 'no-cache' })
    .then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
    .then(data => {
      // tradução do post, quando houver: "en": { "titulo": "...", "texto": "..." }
      if (window.I18N && window.I18N.lang === 'en') (data.posts || []).forEach(p => p && p.en && Object.assign(p, p.en));
      data.posts = (data.posts || []).filter(p => p && ID_RE.test(String(p.id || '')) && p.titulo)
        .sort((a, b) => (a.data < b.data ? 1 : a.data > b.data ? -1 : 0));
      const id = new URLSearchParams(location.search).get('post');
      if (id) {
        const post = data.posts.find(p => p.id === id);
        if (post) return renderPost(data, post);
        const back = el('a', 'mural-back', '◀ Todos os posts');
        back.href = 'mural.html';
        return root.replaceChildren(back, el('p', 'mural-empty', 'Post não encontrado.'));
      }
      if (!data.posts.length) return root.replaceChildren(el('p', 'mural-empty', 'Ainda não há posts.'));
      renderFeed(data);
    })
    .catch(() => root.replaceChildren(el('p', 'mural-empty', 'Não foi possível carregar os posts agora.')));
})();
