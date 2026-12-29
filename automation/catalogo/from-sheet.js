#!/usr/bin/env node
/* Gera data/catalogo.json a partir da aba "Estoque" da planilha "Vendas e Estoque".
 *
 * Uso:
 *   1. Na planilha, abra a aba Estoque e baixe como CSV (Arquivo › Fazer download › .csv:
 *      baixa só a aba aberta).
 *   2. node automation/catalogo/from-sheet.js <Estoque.csv>
 *
 * O que vai para o site (público): nome, linha (Autoral / Concept / Props), tipo, preço e se tem
 * ou não no estoque ("últimas unidades" quando restam até 2). Custo, quantidade exata, vendas e
 * reposição NÃO saem da planilha.
 *
 * Cada nome de item vira um card; cada tipo (Print A3, Adesivo…) é uma opção do card.
 * Brindes (valor 0) ficam de fora.
 *
 * O que não está na planilha fica em data/catalogo-extra.json, por ref do card, e sobrevive a
 * cada nova geração:  { "punch-the-fascist": { "descricao": "...", "imagem": "assets/...",
 *                                              "link": "https://...", "post": "id-no-mural" } }
 * Imagem também é achada sozinha em assets/catalogo/<ref>.jpg|.png|.webp.
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const LAST_UNITS = 2;

// tipo da planilha → categoria do filtro
const CATEGORIES = { prints: 'Prints', adesivos: 'Adesivos', bottons: 'Bottons', chaveiros: 'Chaveiros' };
function categoryOf(tipo) {
  const t = tipo.toLowerCase();
  if (t.startsWith('print') || t.startsWith('gravura')) return 'prints';
  if (t.includes('adesivo')) return 'adesivos';
  if (t.startsWith('botton')) return 'bottons';
  if (t.includes('chaveiro')) return 'chaveiros';
  return 'outros';
}

/** CSV simples (aspas, vírgulas e quebras dentro de aspas). */
function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  text = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

function num(v) {
  const s = String(v == null ? '' : v).replace(/[R$\s]/g, '');
  if (!s) return NaN;
  // "2,5" ou "1.234,50" (Brasil) e "2.5" (export)
  return Number(s.includes(',') ? s.replace(/\./g, '').replace(',', '.') : s);
}
const slug = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 35).replace(/-+$/, '');
const pretty = s => s.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
const brl = n => 'R$ ' + n.toFixed(2).replace('.', ',');

/** Linhas da aba Estoque → { categorias, produtos } (sem custo nem quantidade). */
function buildCatalog(rows, extra = {}, findImage = () => '') {
  const head = rows.findIndex(r => r.some(c => c.trim() === 'Nome do item'));
  if (head < 0) throw new Error('cabeçalho "Nome do item" não encontrado: é a aba Estoque?');
  const h = rows[head].map(c => c.trim());
  const col = name => {
    const i = h.findIndex(c => c.toLowerCase().startsWith(name.toLowerCase()));
    if (i < 0) throw new Error(`coluna "${name}" não encontrada`);
    return i;
  };
  const C = { id: col('ID'), nome: col('Nome do item'), linha: col('Autoral'), tipo: col('Tipo'),
    qtd: col('Quantidade no estoque'), valor: col('Valor') };

  const byRef = new Map();
  const seen = new Set();
  for (const r of rows.slice(head + 1)) {
    const nome = (r[C.nome] || '').trim();
    const tipo = (r[C.tipo] || '').trim();
    const valor = num(r[C.valor]);
    if (!nome || !tipo || !(valor > 0)) continue; // linha vazia ou brinde
    const id = (r[C.id] || nome + '-' + tipo).trim();
    if (seen.has(id)) continue; // linha repetida na planilha
    seen.add(id);
    const qtd = num(r[C.qtd]);
    const ref = slug(pretty(nome));
    if (!ref) continue;
    if (!byRef.has(ref)) byRef.set(ref, { ref, nome: pretty(nome), linha: (r[C.linha] || '').trim(), variantes: [] });
    const status = !(qtd > 0) ? 'esgotado' : qtd <= LAST_UNITS ? 'ultimas' : 'disponivel';
    byRef.get(ref).variantes.push({ tipo, categoria: categoryOf(tipo), valor, preco: brl(valor), status });
  }

  const produtos = [...byRef.values()].map(p => {
    p.variantes.sort((a, b) => b.valor - a.valor);
    const categorias = [...new Set(p.variantes.map(v => v.categoria))];
    const disponivel = p.variantes.some(v => v.status !== 'esgotado');
    const out = { ref: p.ref, nome: p.nome, linha: p.linha, categorias,
      status: disponivel ? 'disponivel' : 'esgotado',
      variantes: p.variantes.map(({ tipo, preco, status }) => ({ tipo, preco, status })) };
    const x = extra[p.ref] || {};
    const imagem = x.imagem || findImage(p.ref);
    if (x.descricao) out.descricao = x.descricao;
    if (imagem) out.imagem = imagem;
    if (x.link) out.link = x.link;
    if (x.post) out.post = x.post;
    return out;
  });
  // disponíveis primeiro, depois por nome
  produtos.sort((a, b) => (a.status === b.status ? a.nome.localeCompare(b.nome, 'pt-BR') : a.status === 'esgotado' ? 1 : -1));
  const used = Object.fromEntries(Object.entries(CATEGORIES).filter(([k]) => produtos.some(p => p.categorias.includes(k))));
  return { categorias: used, produtos };
}

function findImageOnDisk(ref) {
  for (const ext of ['webp', 'jpg', 'png']) {
    const rel = `assets/catalogo/${ref}.${ext}`;
    if (fs.existsSync(path.join(ROOT, rel))) return rel;
  }
  return '';
}

if (require.main === module) {
  const csvFile = process.argv[2];
  if (!csvFile) { console.error('uso: node automation/catalogo/from-sheet.js <Estoque.csv>'); process.exit(2); }
  const extraFile = path.join(ROOT, 'data', 'catalogo-extra.json');
  const extra = fs.existsSync(extraFile) ? JSON.parse(fs.readFileSync(extraFile, 'utf8')) : {};
  const catalog = buildCatalog(parseCsv(fs.readFileSync(csvFile, 'utf8')), extra, findImageOnDisk);
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Sao_Paulo' });
  const out = { atualizadoEm: today, fonte: 'Vendas e Estoque (aba Estoque)', ...catalog };
  fs.writeFileSync(path.join(ROOT, 'data', 'catalogo.json'), JSON.stringify(out, null, 2) + '\n');
  const n = catalog.produtos.length, v = catalog.produtos.reduce((s, p) => s + p.variantes.length, 0);
  console.log(`catálogo: ${n} itens, ${v} opções → data/catalogo.json`);
}

module.exports = { parseCsv, buildCatalog, num, slug };
