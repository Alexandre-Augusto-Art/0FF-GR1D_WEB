#!/usr/bin/env node
/* Testes das regras dos comentários (Nostr) e do carteiro. Uso: node tests/comments/sync.test.js */
const assert = require('assert');
const path = require('path');
const { clean, buildEvent, fromEvent, merge, loadNoble } = require('../../js/comments.js');
const { allowedPages, sinceOf } = require('../../automation/comments/sync.js');
const { validateComments } = require('../../automation/validators.js');

let passed = 0, failed = 0;
async function check(name, fn) {
  try { await fn(); passed++; console.log(`✓  ${name}`); }
  catch (err) { failed++; console.log(`✗  ${name}\n     ${err.message}`); }
}
const TOPIC = 'topico-de-teste';
const URL_ = 'https://exemplo.test/tarot.html';
const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');

(async () => {
  const { schnorr } = await loadNoble();
  const sk = hex(schnorr.keygen().secretKey);
  const sk2 = hex(schnorr.keygen().secretKey);
  const ev = (t, opts = {}) => buildEvent(clean({ p: opts.p || 'tarot', n: opts.n || 'Bia', t }).value, URL_,
    opts.topic || TOPIC, opts.sk || sk, opts.at || 1798000000);

  await check('clean: normaliza apelido e texto', () => {
    const c = clean({ p: 'fact-check', n: '  Ana   Maria ', t: 'Ótima\r\n\r\n\r\n\r\nferramenta!  ' });
    assert.ok(c.ok);
    assert.deepStrictEqual(c.value, { p: 'fact-check', n: 'Ana Maria', t: 'Ótima\n\nferramenta!' });
    assert.strictEqual(clean({ p: 'tarot', n: '', t: 'oi oi' }).value.n, 'anônimo');
  });
  await check('clean: recusa links, vazio, longo e página inválida', () => {
    assert.strictEqual(clean({ p: 'tarot', t: 'veja https://golpe.example' }).ok, false);
    assert.strictEqual(clean({ p: 'tarot', t: 'acesse www.golpe' }).ok, false);
    assert.strictEqual(clean({ p: 'tarot', t: 'compre em promo.com agora' }).ok, false);
    assert.strictEqual(clean({ p: 'tarot', n: 'site.ru', t: 'oi oi' }).ok, false);
    assert.strictEqual(clean({ p: 'tarot', t: ' ' }).ok, false);
    assert.strictEqual(clean({ p: 'tarot', t: 'a'.repeat(801) }).ok, false);
    assert.strictEqual(clean({ p: '../x', t: 'oi oi' }).ok, false);
    assert.strictEqual(clean({ p: 'tarot', t: 'fact-check.html é útil' }).ok, true);
  });
  await check('clean: tira caracteres invisíveis', () => {
    assert.strictEqual(clean({ p: 'tarot', t: 'o\u202Ei\u200B oi\u0007\uD800' }).value.t, 'oi oi');
  });
  await check('evento: assinado, NIP-22 e lido de volta', async () => {
    const e = await ev('Amei a página');
    assert.strictEqual(e.kind, 1111);
    assert.deepStrictEqual(e.tags.slice(0, 2), [['I', URL_], ['K', 'web']]);
    const c = await fromEvent(e, TOPIC);
    assert.deepStrictEqual(c, { id: e.id, p: 'tarot', n: 'Bia', t: 'Amei a página', pk: e.pubkey, at: '2026-12-23T04:26:40.000Z' });
  });
  await check('evento: recusa adulterado, outro tópico, link e futuro', async () => {
    const e = await ev('Texto original');
    assert.strictEqual(await fromEvent(Object.assign({}, e, { content: 'Texto trocado' }), TOPIC), null);
    assert.strictEqual(await fromEvent(Object.assign({}, e, { pubkey: (await ev('x x', { sk: sk2 })).pubkey }), TOPIC), null);
    assert.strictEqual(await fromEvent(e, 'outro-topico'), null);
    const link = await buildEvent({ p: 'tarot', n: 'Bia', t: 'veja http://x.io' }, URL_, TOPIC, sk, 1798000000);
    assert.strictEqual(await fromEvent(link, TOPIC), null);
    assert.strictEqual(await fromEvent(await ev('do futuro', { at: Math.floor(Date.now() / 1000) + 86400 }), TOPIC), null);
  });
  await check('merge: ignora repetidos, escondidos e páginas sem comentários', async () => {
    const old = await fromEvent(await ev('Amei', { at: 1797000000 }), TOPIC);
    const data = { topic: TOPIC, relays: ['wss://relay.test'], hidden: [], pages: { tarot: [old] } };
    delete data.pages.tarot[0].p;
    const troll = await fromEvent(await ev('ofensa', { sk: sk2, n: 'Troll' }), TOPIC);
    data.hidden.push(troll.pk);
    const incoming = [
      old,
      await fromEvent(await ev('Amei', { at: 1797000500 }), TOPIC),          // mesmo texto, mesma pessoa
      troll,
      await fromEvent(await ev('oi oi', { p: 'nao-existe' }), TOPIC),
      await fromEvent(await ev('Muito bom', { n: 'Zé', at: 1798500000 }), TOPIC)
    ];
    const { data: next, added } = merge(data, incoming, new Set(['tarot']));
    assert.deepStrictEqual(added.map(c => c.t), ['Muito bom']);
    assert.deepStrictEqual(next.pages.tarot.map(c => c.t), ['Amei', 'Muito bom']);
    assert.deepStrictEqual(validateComments(next), []);
    assert.strictEqual(data.pages.tarot.length, 1, 'não altera o original');
    assert.strictEqual(sinceOf(next), 1798500000 - 3 * 86400);
  });
  await check('allowedPages: lê data-comments das páginas do site', () => {
    const pages = allowedPages(path.join(__dirname, '..', '..'));
    assert.ok(pages.has('fact-check'));
    assert.ok(!pages.has('index'));
    assert.ok(pages.has('post-kit-protesto-chegou'), 'posts do Mural');
  });
  await check('validateComments: aponta erros', () => {
    assert.ok(validateComments({ topic: 'x', relays: ['wss://a.b'], hidden: [], pages: {} }).length);
    assert.ok(validateComments({ topic: TOPIC, relays: ['https://a.b'], hidden: [], pages: {} }).length);
    const bad = { topic: TOPIC, relays: ['wss://a.b'], hidden: [], pages: { tarot: [{ id: 'a', n: '', t: 'x', at: 'ontem' }] } };
    assert.strictEqual(validateComments(bad).length, 5);
  });

  console.log(`\n${passed} ok, ${failed} falha(s)`);
  process.exit(failed ? 1 : 0);
})();
