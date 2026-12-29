#!/usr/bin/env node
/* Testes do gerador do catálogo a partir da planilha. Uso: node tests/catalogo/from-sheet.test.js */
const assert = require('assert');
const { parseCsv, buildCatalog, num, slug } = require('../../automation/catalogo/from-sheet.js');

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log(`✓  ${name}`); }
  catch (err) { failed++; console.log(`✗  ${name}\n     ${err.message}`); }
}

const CSV = [
  'ID,LInk do Arquivo,Nome do item,Autoral / Concept,Tipo,Quantidade no estoque,Valor,Custo de produção individual,Necessidade de reposição minima,Urgencia de reposição',
  'Punch_The_Fascist-Print A3,Punch_The_Fascist.pdf,Punch_The_Fascist,Autoral,Print A3,3,40,5,2,Média',
  'Punch_The_Fascist-Adesivo,,Punch_The_Fascist,Autoral,Adesivo,1,"2,5",1,0,Nenhuma',
  ',,,,,,,,0,',
  'Dopamine-Print A3,Dopamine.pdf,Dopamine,Autoral,Print A3,0,40,5,5,Alta',
  'Dopamine-Print A3,Dopamine.pdf,Dopamine,Autoral,Print A3,9,40,5,5,Alta',
  'Logo_Icon-Brinde,,Logo_Icon,Autoral,Brinde,80,0,,,',
  'Off-Grid_Credit_Card_050-Chaveiro especial,,Off-Grid_Credit_Card_050,Props,Chaveiro especial,3,30,,,',
].join('\r\n');

const cat = buildCatalog(parseCsv(CSV), { 'punch-the-fascist': { link: 'https://loja.exemplo/ptf', post: 'kit' } });
const byRef = Object.fromEntries(cat.produtos.map(p => [p.ref, p]));

check('números no formato da planilha', () => {
  assert.strictEqual(num('2,5'), 2.5);
  assert.strictEqual(num('2.5'), 2.5);
  assert.strictEqual(num('R$ 1.234,50'), 1234.5);
  assert.ok(Number.isNaN(num('')));
});
check('ref vira id de card válido', () => {
  assert.strictEqual(slug('Off-Grid Credit Card 050'), 'off-grid-credit-card-050');
  assert.ok(/^[a-z0-9-]{1,35}$/.test(slug('Until Every Cage Is Empty And Some More Words Here')));
});
check('um card por item, com as opções de tipo', () => {
  assert.deepStrictEqual(Object.keys(byRef).sort(), ['dopamine', 'off-grid-credit-card-050', 'punch-the-fascist']);
  const p = byRef['punch-the-fascist'];
  assert.strictEqual(p.nome, 'Punch The Fascist');
  assert.deepStrictEqual(p.variantes.map(v => [v.tipo, v.preco]), [['Print A3', 'R$ 40,00'], ['Adesivo', 'R$ 2,50']]);
  assert.deepStrictEqual(p.categorias.sort(), ['adesivos', 'prints']);
});
check('estoque vira só disponível / últimas / esgotado', () => {
  const p = byRef['punch-the-fascist'];
  assert.strictEqual(p.variantes[0].status, 'disponivel');
  assert.strictEqual(p.variantes[1].status, 'ultimas');
  assert.strictEqual(byRef.dopamine.status, 'esgotado'); // a linha repetida (9) é ignorada
  assert.strictEqual(cat.produtos[cat.produtos.length - 1].ref, 'dopamine'); // esgotados no fim
});
check('custo, quantidade e brindes não saem da planilha', () => {
  const json = JSON.stringify(cat);
  assert.ok(!/custo|quantidade|reposi|qtd|"valor"/i.test(json), json);
  assert.ok(!byRef['logo-icon']);
});
check('dados extras entram pelo ref', () => {
  assert.strictEqual(byRef['punch-the-fascist'].link, 'https://loja.exemplo/ptf');
  assert.strictEqual(byRef['punch-the-fascist'].post, 'kit');
  assert.ok(!('link' in byRef.dopamine));
});
check('aba errada dá erro claro', () => {
  assert.throws(() => buildCatalog(parseCsv('Tipo,Valor,Custo\nPrint A3,40,5')), /Nome do item/);
});

console.log(`\n${passed} ok, ${failed} falha(s)`);
process.exit(failed ? 1 : 0);
