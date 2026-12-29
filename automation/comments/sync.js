#!/usr/bin/env node
/* Carteiro dos comentários: busca nos relays do Nostr os comentários do site, confere a assinatura
 * e grava os novos em data/comments.json (mesmas regras do site: js/comments.js).
 *
 * Uso: node automation/comments/sync.js [--root <pasta do repo>] [--dry-run]
 * Precisa do Node 22 (WebSocket nativo). Roda no PC de casa (automation/run-comments.ps1, a cada
 * 15 min) e no GitHub (Action de reserva, a cada 6 h). Os dois podem rodar à vontade: cada
 * comentário tem um id e nunca é gravado duas vezes.
 * Saída: "NOVOS|<quantidade>". Não faz commit: quem chama decide.
 */
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const ROOT = path.resolve(opt('--root') || path.join(__dirname, '..', '..'));
const DRY = args.includes('--dry-run');
// as regras vêm do próprio repositório que está sendo atualizado
const { fetchComments, merge } = require(path.join(ROOT, 'js', 'comments.js'));
const FILE = path.join(ROOT, 'data', 'comments.json');
const OVERLAP_S = 3 * 24 * 60 * 60; // relê 3 dias antes do último gravado (relays atrasados)

/** Páginas que aceitam comentários: as que têm data-comments="..." no HTML
 *  e os posts do Mural (chave "post-<id>", de data/posts.json). */
function allowedPages(root) {
  const pages = new Set();
  for (const name of fs.readdirSync(root).filter(n => n.endsWith('.html'))) {
    const html = fs.readFileSync(path.join(root, name), 'utf8');
    for (const m of html.matchAll(/data-comments="([a-z0-9-]{1,40})"/g)) pages.add(m[1]);
  }
  const posts = path.join(root, 'data', 'posts.json');
  if (fs.existsSync(posts)) {
    const data = JSON.parse(fs.readFileSync(posts, 'utf8').replace(/^\uFEFF/, ''));
    for (const p of data.posts || []) if (p && /^[a-z0-9-]{1,35}$/.test(String(p.id || ''))) pages.add('post-' + p.id);
  }
  return pages;
}

/** A partir de quando buscar: um pouco antes do comentário mais recente já gravado. */
function sinceOf(data) {
  let last = 0;
  for (const list of Object.values(data.pages || {})) for (const c of list) last = Math.max(last, Date.parse(c.at) / 1000 || 0);
  return last ? Math.floor(last - OVERLAP_S) : 0;
}

async function main() {
  if (typeof WebSocket === 'undefined') throw new Error('precisa do Node 22 ou mais novo (WebSocket nativo)');
  const data = JSON.parse(fs.readFileSync(FILE, 'utf8').replace(/^\uFEFF/, ''));
  if (!/^[\w-]{8,64}$/.test(data.topic || '')) throw new Error('data/comments.json sem "topic" válido');
  if (!Array.isArray(data.relays) || !data.relays.length) throw new Error('data/comments.json sem "relays"');
  const { comments, reached } = await fetchComments(data.relays, data.topic, sinceOf(data));
  if (!reached) throw new Error('nenhum relay respondeu');
  const { data: next, added } = merge(data, comments, allowedPages(ROOT));
  if (added.length && !DRY) fs.writeFileSync(FILE, JSON.stringify(next, null, 2) + '\n');
  for (const c of added) console.log(`+ ${c.n}: ${c.t.slice(0, 60).replace(/\n/g, ' ')}`);
  console.log(`relays: ${reached}/${data.relays.length}`);
  console.log(`NOVOS|${added.length}`);
}

if (require.main === module) {
  // os relays às vezes não fecham a conexão a tempo: não espera por eles depois de terminar
  main().then(() => process.exit(0), err => { console.error('Falhou: ' + err.message); process.exit(1); });
}
module.exports = { allowedPages, sinceOf };
