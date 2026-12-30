/* Testes do motor que verifica o conteúdo de links (automation/fact-check). Sem rede e sem IA.
 * Rodar: node tests/fact-check/conteudo.test.js
 */
'use strict';
const assert = require('assert');
const C = require('../../automation/fact-check/conteudo.js');
const V = require('../../automation/fact-check/verificar.js');

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log('✓  ' + name); } catch (e) { failed++; console.log('✗  ' + name + '\n   ' + e.message); }
}
const F = (relacao, agencia) => ({ relacao, ...(agencia ? { agencia } : {}) });

check('nunca abre endereço da rede de casa', () => {
  for (const u of ['http://127.0.0.1/', 'http://localhost:11434/', 'http://192.168.0.1/', 'http://10.1.1.1/', 'http://169.254.169.254/latest', 'http://2130706433/', 'http://0x7f.1/',
    'http://[::1]/', 'http://[::ffff:127.0.0.1]/', 'http://[fd00::1]/', 'file:///c:/x', 'ftp://a.com/', 'https://a.com:8080/', 'https://u:p@a.com/']) {
    assert.throws(() => C.validarUrl(u), undefined, u);
  }
  assert.ok(C.validarUrl('https://g1.globo.com/a'));
  for (const ip of ['100.64.0.1', '172.20.1.1', '::1', 'fe80::1', '2002:7f00:1::', '2001:0:1::']) assert.ok(!C.ipPublico(ip), ip);
  for (const ip of ['8.8.8.8', '2800:3f0:4001::1']) assert.ok(C.ipPublico(ip), ip);
});

check('só as redes conhecidas vão para o yt-dlp', () => {
  assert.ok(C.ehSocial('www.instagram.com') && C.ehSocial('youtu.be'));
  assert.ok(!C.ehSocial('instagram.com.golpe.top') && !C.ehSocial('fakeinstagram.com'));
});

check('tira o texto da matéria, sem menu nem "leia também"', () => {
  const p = 'O governo anunciou nesta terça-feira a nova regra para o transporte público da cidade. ';
  const m = C.extrairMateria(`<html><head><title>x</title><meta property="og:title" content="Governo muda regra &amp; tarifa"><meta property="og:site_name" content="Jornal X">
    <script type="application/ld+json">{"@graph":[{"@type":"NewsArticle","headline":"Governo muda regra","datePublished":"2026-12-01","author":{"name":"Ana"}}]}</script></head>
    <body><nav><p>${'Menu do site com muitos links para clicar agora. '}</p></nav><article>${[1, 2, 3, 4, 5, 6].map(i => `<p>${i} ${p}</p>`).join('')}<p>Leia também: outra notícia que não tem nada a ver com isso</p></article></body></html>`, 'https://x.com/a');
  assert.deepStrictEqual([m.titulo, m.veiculo, m.autor, m.data], ['Governo muda regra', 'Jornal X', 'Ana', '2026-12-01']);
  assert.ok(m.texto.includes('6 O governo') && !/Menu|Leia também/.test(m.texto), m.texto);
});

check('busca de notícias: link direto do Bing e nome do veículo do Google', () => {
  const b = V.lerRss('<item><title>T&#233;ste</title><link>http://www.bing.com/news/apiclick.aspx?a=1&amp;url=https%3a%2f%2fg1.globo.com%2fa&amp;c=2</link><description>d</description><pubDate>Wed, 02 Dec 2026 02:18:00 GMT</pubDate><News:Source>g1 on MSN</News:Source></item>', 'bing')[0];
  assert.deepStrictEqual(b, { titulo: 'Téste', link: 'https://g1.globo.com/a', veiculo: 'g1', resumo: 'd', data: '2026-12-02' });
  const g = V.lerRss('<item><title>Teste - Folha</title><link>https://news.google.com/x</link><source url="https://f.com">Folha</source></item>', 'google')[0];
  assert.deepStrictEqual([g.titulo, g.veiculo], ['Teste', 'Folha']);
});

check('uma fonte por veículo e nunca o próprio link analisado', () => {
  const n = (veiculo, link) => ({ titulo: 'China testou arma espacial em órbita', veiculo, link, resumo: '', data: '' });
  const f = V.escolherFontes('China testou uma arma espacial', 'China arma espacial', [n('G1', 'https://g1.globo.com/b'), n('UOL', 'https://uol.com.br/a'), n('UOL Notícias', 'https://noticias.uol.com.br/b'), n('CBN', 'https://cbn.com/a')], [],
    { url: 'https://g1.globo.com/a', veiculo: 'G1', autor: '' });
  assert.deepStrictEqual(f.map(x => x.veiculo), ['UOL', 'CBN']);
});

check('checagem publicada em jornal conta como agência', () => {
  const n = (veiculo, titulo) => ({ titulo, veiculo, link: 'https://' + veiculo.length + '.test/a', resumo: '', data: '' });
  const f = V.escolherFontes('Geladeira cancela Bolsa Família', 'geladeira Bolsa Família', [n('Estadão', 'Compra de geladeira não cancela Bolsa Família'), n('Jornal X', 'Geladeira e Bolsa Família: entenda'), n('Aos Fatos', 'Bolsa Família e a geladeira')],
    [{ title: 'Compra de geladeira não cancela Bolsa Família', link: 'https://e.test', source: 'Estadão Verifica', date: '2020-01-01T00:00:00Z' }].map(c => ({ ...c, rating: 'CHECAGEM' })), { url: 'https://x.test/a', veiculo: 'X', autor: '' });
  const de = v => f.find(x => x.veiculo === v);
  assert.ok(de('Aos Fatos').agencia && !de('Jornal X').agencia, JSON.stringify(f));
  assert.ok(f.filter(x => /não cancela/.test(x.titulo)).every(x => x.agencia));
});

check('áudio sem fala não vira afirmação', () => {
  for (const t of ['you', 'Thank you for watching!', 'JEEE CREAK', '', null]) assert.strictEqual(C.limparFala(t), '');
  assert.strictEqual(C.limparFala('O governo anunciou  a obra. Obrigado por assistir!'), 'O governo anunciou a obra.');
});

check('relação só vale se as duas leituras concordarem', () => {
  const c = V.conciliar;
  assert.deepStrictEqual([c('desmente', 'desmente'), c('confirma', 'confirma'), c('diverge', 'desmente')], ['desmente', 'confirma', 'diverge']);
  for (const [a, b] of [['desmente', 'nada'], ['confirma', 'nada'], ['confirma', 'desmente'], ['diverge', 'nada'], ['desmente', undefined]]) assert.strictEqual(c(a, b), 'nao_trata');
});

check('post antigo verdadeiro não é acusado, mas ganha aviso', () => {
  const f = titulo => ({ titulo, data: '2026-12-21' });
  assert.ok(V.soDizQueEAntigo(f('Vídeo que mostra Fulano chegando em São Paulo é de 2025'), '2025-12-15'));
  assert.ok(V.soDizQueEAntigo(f('Não é recente vídeo que mostra Fulano em SP'), '2025-12-15'));
  assert.ok(!V.soDizQueEAntigo(f('Não é recente vídeo que mostra Fulano em SP'), '2026-12-19')); // quem repassa agora continua desmentido
  assert.ok(!V.soDizQueEAntigo(f('É falso que Fulano morreu'), '2025-12-15'));
  const agora = Date.parse('2026-12-30T12:00:00Z');
  assert.ok(/15\/12\/2025/.test(V.avisoDeIdade('2025-12-15T15:00:00Z', agora)));
  assert.strictEqual(V.avisoDeIdade('2026-12-20T15:00:00Z', agora) + V.avisoDeIdade('', agora), '');
});

check('explicação só cita as relações que ficaram', () => {
  assert.strictEqual(V.explicar([{ relacao: 'confirma', veiculo: 'UOL' }, { relacao: 'confirma', veiculo: 'CBN' }, { relacao: 'desmente', veiculo: 'Lupa' }]), 'Confirma: UOL, CBN. Desmente: Lupa.');
});

check('"confirmado" exige dois veículos; "desmentido", quem desminta', () => {
  const v = V.vereditoDaAfirmacao;
  assert.strictEqual(v([]), 'sem_confirmacao');
  assert.strictEqual(v([F('confirma')]), 'uma_fonte');
  assert.strictEqual(v([F('confirma'), F('confirma')]), 'confirmado');
  assert.strictEqual(v([F('desmente', true)]), 'desmentido');
  assert.strictEqual(v([{ relacao: 'desmente', titulo: 'É FALSO que água com limão cura doenças' }]), 'desmentido');
  assert.strictEqual(v([F('desmente'), F('desmente')]), 'desmentido');
  assert.strictEqual(v([F('desmente')]), 'divergente');
  assert.strictEqual(v([F('desmente'), F('confirma'), F('confirma')]), 'divergente');
  assert.strictEqual(v([F('diverge'), F('diverge')]), 'sem_confirmacao');
});

check('matéria que desmente um boato não é tratada como boato', () => {
  const r = V.relacaoComConteudo;
  assert.deepStrictEqual([r('desmente', 'nega'), r('confirma', 'nega'), r('diverge', 'nega'), r('desmente', 'afirma')], ['confirma', 'desmente', 'diverge', 'desmente']);
});

check('veredito do conteúdo inteiro', () => {
  const g = (nat, ...v) => V.vereditoGeral(nat, v.map(veredito => ({ veredito })));
  assert.strictEqual(g('noticia', 'desmentido', 'confirmado'), 'falso');
  assert.strictEqual(g('humor', 'desmentido'), 'falso');
  assert.strictEqual(g('humor', 'sem_confirmacao'), 'humor');
  assert.strictEqual(g('noticia', 'confirmado', 'divergente'), 'parcial');
  assert.strictEqual(g('noticia', 'confirmado', 'desmentido'), 'enganoso');
  assert.strictEqual(g('noticia', 'confirmado', 'confirmado'), 'confirmado');
  assert.strictEqual(g('noticia', 'sem_confirmacao'), 'sem_confirmacao');
  assert.strictEqual(g('opiniao'), 'sem_fatos');
});

console.log(`\n${passed} ok, ${failed} falha(s)`);
process.exit(failed ? 1 : 0);
