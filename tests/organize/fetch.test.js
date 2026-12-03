#!/usr/bin/env node
/* Testes do coletor do Organize-se (local, data, filtro de pauta). Uso: node tests/organize/fetch.test.js */
const assert = require('assert');
const { findPlace, findWhen, toEvent, mergeEvents, parseFeed } = require('../../automation/organize/fetch.js');
const { validateOrganize } = require('../../automation/validators.js');

let passed = 0, failed = 0;
function check(name, fn) {
  try { fn(); passed++; console.log(`✓  ${name}`); }
  catch (err) { failed++; console.log(`✗  ${name}\n     ${err.message}`); }
}
const NOW = Date.parse('2026-11-17T12:00:00-03:00');
const item = (title, extra = {}) => ({ title, link: 'https://news.google.com/rss/articles/' + encodeURIComponent(title), sourceName: 'Jornal', sourceUrl: 'https://jornal.com.br', published: '2026-11-16T15:00:00Z', ...extra });

check('local: capital, sigla, lugar conhecido', () => {
  assert.deepStrictEqual(findPlace('Movimentos convocam manifestação em BH contra ajuste fiscal'), { uf: 'MG', cidade: 'Belo Horizonte' });
  assert.deepStrictEqual(findPlace('UNE marca ato na Faria Lima'), { uf: 'SP', cidade: 'São Paulo' });
  assert.deepStrictEqual(findPlace('No Recife (PE), estudantes protestam'), { uf: 'PE', cidade: 'Recife' });
  assert.deepStrictEqual(findPlace('Estudantes chamam ato no Rio nesta terça'), { uf: 'RJ', cidade: 'Rio de Janeiro' });
  assert.strictEqual(findPlace('Sindimetrô RS convoca ato').uf, 'RS');
});
check('local: palavra comum não vira estado', () => {
  assert.strictEqual(findPlace('UNE marca ato para terça (17)'), null);                       // "para" não é Pará
  assert.strictEqual(findPlace('PT prepara militância para transformar vitória em mobilização'), null); // "vitória" não é Vitória (ES)
  assert.strictEqual(findPlace('Protesto no Pará reúne indígenas').uf, 'PA');
  assert.strictEqual(findPlace('Ato em Natal contra a escala 6x1').uf, 'RN');
  assert.strictEqual(findPlace('Ato no rio Tietê denuncia poluição'), null);
});
check('local: sindicato na fonte e nacional', () => {
  assert.strictEqual(findPlace('SINDJUS convoca categoria para novo ato', 'Sindjus-DF').uf, 'DF');
  assert.strictEqual(findPlace('UNE realiza atos em 13 cidades contra ajuste fiscal').uf, 'BR');
  assert.strictEqual(findPlace('Atos em São Paulo e no Rio contra a 6x1').uf, 'BR');
});
check('data: formatos da manchete', () => {
  assert.deepStrictEqual(findWhen('novo ato nesta quarta-feira (18/11)', '2026-11-17'), { data: '2026-11-18' });
  assert.deepStrictEqual(findWhen('Marcha ocupa o centro nesta sexta (20)', '2026-11-17'), { data: '2026-11-20' });
  assert.deepStrictEqual(findWhen('manifestação em Toledo no dia 27 de novembro', '2026-11-11'), { data: '2026-11-27' });
  assert.deepStrictEqual(findWhen('ato neste sábado às 15h', '2026-11-17'), { data: '2026-11-21', hora: '15:00' });
  assert.deepStrictEqual(findWhen('ato amanhã às 9h30', '2026-11-17'), { data: '2026-11-18', hora: '09:30' });
  assert.deepStrictEqual(findWhen('ato marcado para 10 de janeiro', '2026-12-20'), { data: '2027-01-10' });
  assert.deepStrictEqual(findWhen('UNE convoca atos contra ajuste fiscal', '2026-11-17'), {});
});
check('filtro: ato de esquerda entra, direita e fora do Brasil saem', () => {
  const ok = toEvent(item('UNE convoca protesto na Faria Lima contra juros altos neste sábado'), NOW);
  assert.ok(ok);
  assert.strictEqual(ok.uf, 'SP');
  assert.strictEqual(ok.tipo, 'convocacao');
  assert.strictEqual(ok.data, '2026-11-21');
  assert.strictEqual(toEvent(item('Bolsonaristas convocam ato na Paulista pela anistia'), NOW), null);
  assert.strictEqual(toEvent(item('Movimento convoca manifestação pela habitação em Lisboa'), NOW), null);
  assert.strictEqual(toEvent(item('Sindicato convoca ato em Curitiba', { sourceUrl: 'https://sapo.pt' }), NOW), null);
  assert.strictEqual(toEvent(item('Dino pede manifestação de Congresso e PGR sobre escala 6x1'), NOW), null);
  assert.strictEqual(toEvent(item('Uso de centro cultural gera protesto e sindicância no Maranhão'), NOW), null);
  assert.strictEqual(toEvent(item('SEC prepara pontos de mobilização aos estudantes do Enem na Bahia'), NOW), null);
});
check('prazo: ato que já passou sai, convocação sem data dura 10 dias', () => {
  assert.strictEqual(toEvent(item('Professores fazem ato em Salvador nesta segunda (16)'), NOW), null);
  assert.ok(toEvent(item('MST convoca marcha em Goiânia', { published: '2026-11-10T12:00:00Z' }), NOW));
  assert.strictEqual(toEvent(item('MST convoca marcha em Goiânia', { published: '2026-11-01T12:00:00Z' }), NOW), null);
});
check('repetidos do mesmo ato viram um só, com as outras fontes', () => {
  const a = toEvent(item('UNE convoca protesto na Faria Lima contra juros altos neste sábado'), NOW);
  const b = toEvent(item('UNE marca protesto na Faria Lima contra juros altos neste sábado', { sourceName: 'Outro', published: '2026-11-16T18:00:00Z' }), NOW);
  const m = mergeEvents([a, b]);
  assert.strictEqual(m.length, 1);
  assert.strictEqual(m[0].outrasFontes.length, 1);
});
check('RSS do Google: tira o veículo do fim da manchete', () => {
  const xml = '<rss><channel><item><title>UNE convoca ato em BH - Brasil de Fato</title><link>https://news.google.com/rss/articles/abc</link>' +
    '<pubDate>Mon, 16 Nov 2026 12:00:00 GMT</pubDate><source url="https://www.brasildefato.com.br">Brasil de Fato</source></item></channel></rss>';
  const [it] = parseFeed(xml);
  assert.strictEqual(it.title, 'UNE convoca ato em BH');
  assert.strictEqual(it.sourceName, 'Brasil de Fato');
});
check('validador aceita o formato e recusa UF errada', () => {
  const ev = toEvent(item('UNE convoca protesto em Fortaleza amanhã'), NOW);
  assert.deepStrictEqual(validateOrganize({ updatedAt: new Date(NOW).toISOString(), eventos: [ev] }), []);
  assert.ok(validateOrganize({ updatedAt: new Date(NOW).toISOString(), eventos: [{ ...ev, uf: 'XX' }] }).length);
});

/* ---------- Esquerda nas Ruas ---------- */
const { fromEsquerdaNasRuas, credito } = require('../../automation/organize/esquerda-nas-ruas.js');
const { mergeNewsIntoAgenda } = require('../../automation/organize/fetch.js');
const ENR_JSON = {
  generatedAt: '2026-11-17T10:00:00Z', license: 'CC BY 4.0',
  source: [{ name: 'Equipe Esquerda nas Ruas' }, { name: 'Comitê Popular' }],
  events: [
    { id: 'a1', slug: '2026-11-21-sao-paulo-sp-faria-lima', date: '2026-11-21', time: '15:00', city: 'São Paulo', state: 'SP', tipo: 'ato',
      title: 'Ato contra os juros altos na Faria Lima', venue: 'Baleia da Faria Lima', address: 'Av. Brig. Faria Lima, 3477', notes: 'Convocado pela UNE.',
      sources: [{ id: 'manual', name: 'Equipe Esquerda nas Ruas' }], links: [{ url: 'https://www.instagram.com/p/x/', label: 'Post da UNE' }],
      officialUrl: 'https://www.instagram.com/p/x/', addedAt: '2026-11-15T12:00:00Z', url: 'https://esquerda-nas-ruas.com.br/atos/a1/' },
    { id: 'a2', date: '2026-11-18', time: null, city: 'Aracaju', state: 'SE', tipo: 'caminhada', venue: 'Online (Google Meet)', address: '',
      sources: [{ id: 'comitepopular', name: 'Comitê Popular', homepage: 'https://comitepopular.org.br/' }], links: [], url: 'https://esquerda-nas-ruas.com.br/atos/a2/' },
    { id: 'velho', date: '2026-11-10', city: 'Recife', state: 'PE', url: 'https://esquerda-nas-ruas.com.br/atos/velho/' },
    { id: 'sem-uf', date: '2026-11-20', city: 'Lisboa', state: 'XX', url: 'https://esquerda-nas-ruas.com.br/atos/x/' }
  ]
};

check('Esquerda nas Ruas: atos futuros com local, endereço, hora e crédito', () => {
  const evs = fromEsquerdaNasRuas(ENR_JSON, NOW);
  assert.deepStrictEqual(evs.map(e => e.id), ['enr-a1', 'enr-a2']); // passado e UF inválida ficam de fora
  const [a, b] = evs;
  assert.strictEqual(a.hora, '15:00');
  assert.strictEqual(a.local, 'Baleia da Faria Lima');
  assert.strictEqual(a.endereco, 'Av. Brig. Faria Lima, 3477');
  assert.strictEqual(a.fonte.nome, 'Esquerda nas Ruas');
  assert.strictEqual(a.fonte.url, 'https://esquerda-nas-ruas.com.br/atos/a1/');
  assert.strictEqual(a.outrasFontes.length, 1); // post e página oficial são o mesmo link
  assert.strictEqual(b.titulo, 'Caminhada em Aracaju · Online (Google Meet)');
  assert.strictEqual(b.online, true);
  assert.strictEqual(b.fonte.nome, 'Esquerda nas Ruas · Comitê Popular');
  assert.ok(!b.hora);
  assert.deepStrictEqual(credito(ENR_JSON).fontes, ['Comitê Popular']);
  const data = { updatedAt: new Date(NOW).toISOString(), creditos: [credito(ENR_JSON)], eventos: evs };
  assert.deepStrictEqual(validateOrganize(data), []);
  assert.ok(validateOrganize({ ...data, creditos: [] }).some(e => /CC BY/.test(e)), 'sem crédito tem que dar erro');
});
check('notícia do mesmo ato vira fonte extra do ato da agenda', () => {
  const agenda = fromEsquerdaNasRuas(ENR_JSON, NOW);
  const same = toEvent(item('UNE marca ato contra juros altos na Faria Lima neste sábado'), NOW);
  const other = toEvent(item('Professores convocam ato em Campinas neste sábado'), NOW);
  const rest = mergeNewsIntoAgenda(agenda, [same, other]);
  assert.deepStrictEqual(rest.map(e => e.id), [other.id]);
  assert.ok(agenda[0].outrasFontes.some(f => f.url === same.fonte.url));
});
check('notícia de cerimônia oficial e de Portugal não entram', () => {
  assert.strictEqual(toEvent(item('Lula entrega títulos de terra a comunidades quilombolas em ato oficial'), NOW), null);
  assert.strictEqual(toEvent(item('Sindicato denuncia violação do artigo 13.º da Constituição em protesto'), NOW), null);
});

console.log(`\n${passed} ok, ${failed} falhou`);
process.exit(failed ? 1 : 0);
