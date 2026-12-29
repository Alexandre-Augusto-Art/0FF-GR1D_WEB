#!/usr/bin/env node
/* Testes do carrinho e da mensagem do pedido. Uso: node tests/loja/carrinho.test.js */
const assert = require('assert');
const L = require('../../js/carrinho.js');
const { validateLoja, validateKit } = require('../../automation/validators.js');

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log(`✓  ${name}`); }
  catch (err) { failed++; console.log(`✗  ${name}\n     ${err.message}`); }
}

const v = (tipo, preco, status = 'disponivel') => ({ tipo, preco, status });
const stores = {
  catalogo: { produtos: [{ ref: 'abc', nome: 'Arte & Luta', status: 'disponivel',
    variantes: [v('Print A4', 'R$ 20,00'), v('Adesivo', 'R$ 2,50', 'ultimas'), v('Botton', 'R$ 4,00', 'esgotado')] }] },
  kit: { produtos: [{ ref: 'mascara', nome: 'Máscara', status: 'em-breve', variantes: [v('Unidade', 'R$ 89,90')] }] }
};
const item = (tipo, qtd, ref = 'abc', loja = 'catalogo') => ({ loja, ref, tipo, qtd });

check('dinheiro', () => {
  assert.strictEqual(L.parsePrice('R$ 1.234,50'), 1234.5);
  assert.strictEqual(L.money(1234.5), 'R$ 1.234,50');
  assert.strictEqual(L.money(2.5), 'R$ 2,50');
});
check('carrinho salvo inválido é limpo', () => {
  assert.deepStrictEqual(L.cleanCart(null), []);
  assert.deepStrictEqual(L.cleanCart([null, item('A', 0), item('A', 'x'), item('A', 1, 'abc', 'constructor')]), []);
  assert.deepStrictEqual(L.cleanCart([item('A', 999), item('A', 1)]), [item('A', 20)]);
});
check('esgotado, em breve e removido ficam fora; últimas unidades limitam a 2', () => {
  const r = L.resolve([item('Print A4', 2), item('Adesivo', 5), item('Botton', 1), item('Unidade', 1, 'mascara', 'kit'), item('X', 1, 'sumiu')], stores);
  assert.deepStrictEqual(r.map(l => l.ok), [true, true, false, false, false]);
  assert.strictEqual(r[1].qtd, 2);
  assert.strictEqual(L.total(r), 45);
});
const lines = L.resolve([item('Print A4', 2), item('Botton', 1)], stores);
const msg = L.buildMessage(lines, 'K7F2');
check('mensagem do pedido', () => {
  assert.strictEqual(msg, 'Oi! Quero fazer um pedido.\n\nPedido #K7F2\n2x Arte & Luta, Print A4: R$ 40,00\nTotal estimado: R$ 40,00 (frete a combinar)');
});
check('canais: só os preenchidos, com a mensagem inteira', () => {
  assert.deepStrictEqual(L.channels({ whatsapp: '', telegram: '', email: '' }, msg, 'K7F2'), []);
  const c = L.channels({ whatsapp: '+55 (11) 99999-8888', telegram: '@loja_teste', email: 'loja@exemplo.com' }, msg, 'K7F2');
  assert.deepStrictEqual(c.map(x => x.id), ['whatsapp', 'telegram', 'email']);
  assert.ok(c[0].url.startsWith('https://wa.me/5511999998888?'));
  assert.ok(c[1].url.startsWith('https://t.me/loja_teste?'));
  for (const x of c.slice(0, 2)) assert.strictEqual(new URL(x.url).searchParams.get('text'), msg);
  const mail = new URL(c[2].url);
  assert.strictEqual(mail.searchParams.get('subject'), 'Pedido #K7F2');
  assert.strictEqual(mail.searchParams.get('body'), msg.replace(/\n/g, '\r\n'));
});
check('validadores da loja', () => {
  assert.deepStrictEqual(validateLoja({ whatsapp: '', telegram: 'loja_teste', email: '' }), []);
  assert.strictEqual(validateLoja({ whatsapp: '99', telegram: '@x', email: 'a' }).length, 3);
  assert.strictEqual(validateKit({ produtos: [{ ref: 'a', nome: 'A', status: 'disponivel', variantes: [v('Unidade', '10')] }] }).length, 1);
});

console.log(`\n${passed} ok, ${failed} falha(s)`);
process.exit(failed ? 1 : 0);
