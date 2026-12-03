/* Testes da limpeza do texto lido por OCR (js/fact-check/ocr.js).
 * As entradas em fixtures/ocr-instagram.json são saídas reais do Tesseract para prints de posts do Instagram.
 * Rodar: node tests/fact-check/ocr.test.js
 */
'use strict';
const assert = require('assert');
const O = require('../../js/fact-check/ocr.js');
const RAW = require('./fixtures/ocr-instagram.json');

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('✓  ' + name); } catch (e) { failed++; console.log('✗  ' + name + '\n   ' + e.message); }
}

check('print de post: manchete e legenda, sem o lixo do fundo', () => {
  const t = O.cleanText(RAW.wa4);
  const [headline, caption] = t.split('\n\n');
  assert.ok(headline.startsWith('Caso Isabelle Caracristi: namorado vira'), headline);
  assert.ok(/fraude processual$/.test(headline), headline);
  assert.ok(caption.startsWith('Investigação - O bacharel em Direito'), caption);
  assert.ok(!/\bLL\b|\bLJ\b|portalg1|curtidas|Ver mais/.test(t), t);
});

check('linhas da interface separam a manchete da legenda', () => {
  assert.strictEqual(O.cleanText(RAW.chuva).split('\n\n')[0], 'Rio de Janeiro entra em Estágio 2 de mobilização por causa da chuva');
  assert.strictEqual(O.cleanText(RAW.china).split('\n\n')[0], 'EUA confirmam que China testou');
});

check('lixo de ícones e fotos some', () => {
  for (const l of ['(91) portalg1 & É', 'LJ ”', 'e A L) L) ” L)', 'MA NA o PRA a O', 'INGL ma No espaço ——', 'Era. rr ;', 'news ” —']) {
    assert.strictEqual(O.keepLine(l), null, l);
  }
});

check('fica o texto de verdade, sem as pontas sujas', () => {
  assert.strictEqual(O.keepLine('= Justiça do Ceara'), 'Justiça do Ceara');
  assert.strictEqual(O.keepLine('; fraude processual'), 'fraude processual');
  assert.strictEqual(O.keepLine('Caracristi.'), 'Caracristi.');
  assert.strictEqual(O.keepLine('EUA confirmam que China testou'), 'EUA confirmam que China testou');
});

check('endereço de site no print nunca é descartado', () => {
  assert.strictEqual(O.keepLine('caixa-auxilio-2026.top/saque'), 'caixa-auxilio-2026.top/saque');
  assert.strictEqual(O.keepLine('Cadastre em caixa-auxilio-2026.top'), 'Cadastre em caixa-auxilio-2026.top');
});

check('junta palavra quebrada no fim da linha', () => {
  assert.strictEqual(O.cleanText('fraude proces-\nsual após a denúncia'), 'fraude processual após a denúncia');
});

check('interface de WhatsApp e celular', () => {
  for (const l of ['21:35', '5.109 curtidas', '13,2 mi seguidores', 'Encaminhada com frequência', 'há 3 h', 'Ver tradução', '87%']) {
    assert.ok(O.isJunk(l), l);
  }
  assert.ok(!O.isJunk('Governo libera saque do FGTS'));
});

console.log(`\n${passed} ok, ${failed} falha(s)`);
process.exit(failed ? 1 : 0);
