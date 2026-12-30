/* Testes do canal cifrado e da fila de verificação. Sem rede e sem IA.
 * Rodar: node tests/fact-check/canal.test.js
 */
'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const C = require('../../js/fact-check/canal.js');
const S = require('../../automation/fact-check/servidor.js');

let passed = 0, failed = 0;
async function check(name, fn) {
  try { await fn(); passed++; console.log('✓  ' + name); } catch (e) { failed++; console.log('✗  ' + name + '\n   ' + e.message); }
}
const LINK = 'https://exemplo.test/noticia-secreta';
const espera = () => new Promise(r => setTimeout(r, 5));

(async () => {
  const par = await C.gerarPar(), outro = await C.gerarPar();
  const cfg = { topico: 'topico-de-teste', chave: await C.exportarPublica(par), relays: [] };

  await check('o pedido chega ao PC e a resposta volta, sem o link à vista', async () => {
    const { evento, chave } = await C.criarPedido(cfg, LINK);
    assert.ok(!JSON.stringify(evento).includes('exemplo') && evento.kind >= 20000 && evento.kind < 30000);
    const p = await C.abrirPedido(cfg, par.privateKey, evento);
    assert.strictEqual(p.link, LINK);
    const r = await C.criarResposta(p, { n: 1, tipo: 'fim' }, await C.novaChaveNostr());
    assert.deepStrictEqual(r.tags, [['e', evento.id]]);
    assert.deepStrictEqual(await C.decifrar(chave, r.content), { n: 1, tipo: 'fim' });
  });

  await check('recusa pedido de outra chave, alterado, velho ou de outro tópico', async () => {
    const { evento } = await C.criarPedido(cfg, LINK);
    const abrir = (ev, k = par.privateKey, agora) => C.abrirPedido(cfg, k, ev, agora);
    assert.strictEqual(await abrir(evento, outro.privateKey), null);
    assert.strictEqual(await abrir({ ...evento, content: evento.content.slice(0, -4) + 'AAA=' }), null);
    assert.strictEqual(await abrir(evento, par.privateKey, Date.now() + 3600e3), null);
    assert.strictEqual(await abrir({ ...evento, tags: [['t', 'outro']] }), null);
    assert.strictEqual(await abrir({ ...evento, content: 'x'.repeat(9000) }), null);
    assert.strictEqual(await abrir(null), null);
  });

  await check('ninguém além do PC consegue forjar a resposta', async () => {
    const { evento, chave } = await C.criarPedido(cfg, LINK);
    const falso = await C.criarPedido({ ...cfg, chave: await C.exportarPublica(outro) }, LINK);
    const r = await C.criarResposta({ id: evento.id, chave: falso.chave }, { n: 1, tipo: 'fim' }, await C.novaChaveNostr());
    await assert.rejects(C.decifrar(chave, r.content));
  });

  await check('uma verificação por vez, o mesmo link é feito uma vez só e fica guardado', async () => {
    const abertos = [], feitos = [];
    const fila = S.criarFila({ verificar: (l, passo) => new Promise(r => { feitos.push(l); passo('LENDO'); abertos.push(() => r({ link: l })); }) });
    const a = [], b = [], c = [];
    fila.pedir('https://a.test/1?utm_source=x', m => a.push(m));
    fila.pedir('https://a.test/1#topo', m => b.push(m));
    fila.pedir('https://a.test/2', m => c.push(m));
    assert.deepStrictEqual(feitos, ['https://a.test/1']);
    assert.deepStrictEqual(c[0], { tipo: 'estado', texto: 'NA FILA', fila: 1 });
    abertos[0](); await espera();
    assert.strictEqual(a.at(-1).tipo + b.at(-1).tipo, 'fimfim');
    assert.strictEqual(feitos.length, 2);
    abertos[1](); await espera();
    const d = [];
    fila.pedir('https://a.test/1', m => d.push(m));
    assert.deepStrictEqual([d.length, d[0].tipo, feitos.length, fila.tamanho], [1, 'fim', 2, 0]);
  });

  await check('limites: fila cheia, por hora e link proibido', async () => {
    const cheia = S.criarFila({ verificar: () => new Promise(() => {}), limites: { ...S.LIMITES, fila: 1 } });
    const r = [];
    for (const i of [1, 2, 3]) cheia.pedir('https://a.test/' + i, m => { r[i] = m; });
    assert.deepStrictEqual([r[1].tipo, r[2].tipo, r[3].tipo], ['estado', 'estado', 'erro']);
    let agora = 0;
    const hora = S.criarFila({ verificar: async () => ({}), agora: () => agora, limites: { ...S.LIMITES, porHora: 1 } });
    hora.pedir('https://a.test/1', () => {}); await espera();
    let m; hora.pedir('https://a.test/2', x => { m = x; });
    assert.strictEqual(m.tipo, 'erro');
    agora = 3601e3; hora.pedir('https://a.test/2', x => { m = x; }); await espera();
    assert.strictEqual(m.tipo, 'fim');
    hora.pedir('http://192.168.0.1/', x => { m = x; });
    assert.ok(/rede interna/.test(m.texto));
  });

  await check('erro não fica guardado, não trava a fila nem mostra detalhes do PC', async () => {
    let n = 0;
    const fila = S.criarFila({ verificar: async () => { if (!n++) throw Object.assign(new Error('connect 10.0.0.5:443'), { code: 'ECONNREFUSED' }); return {}; } });
    const r = [];
    fila.pedir('https://a.test/1', m => r.push(m)); await espera();
    assert.deepStrictEqual(r.at(-1), { tipo: 'erro', texto: 'o site não respondeu' });
    fila.pedir('https://a.test/1', m => r.push(m)); await espera();
    assert.strictEqual(r.at(-1).tipo, 'fim');
  });

  await check('os relays do canal estão liberados no CSP da página', () => {
    const raiz = path.join(__dirname, '..', '..');
    const html = fs.readFileSync(path.join(raiz, 'fact-check.html'), 'utf8');
    for (const r of JSON.parse(fs.readFileSync(path.join(raiz, 'data', 'fact-worker.json'), 'utf8')).relays) assert.ok(html.includes(r), r);
  });

  console.log(`\n${passed} ok, ${failed} falha(s)`);
  process.exit(failed ? 1 : 0);
})();
