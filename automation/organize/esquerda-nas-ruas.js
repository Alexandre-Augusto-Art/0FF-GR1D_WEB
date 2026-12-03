/* Organize-se: atos da agenda do Esquerda nas Ruas (https://esquerda-nas-ruas.com.br/dados/).
 *
 * Eles publicam todos os atos em dados abertos, licença CC BY 4.0: pode usar e redistribuir citando o
 * Esquerda nas Ruas e as fontes de cada ato. Por isso todo ato daqui leva "Esquerda nas Ruas" (e a fonte
 * original, ex.: Comitê Popular) no crédito, com link para a página do ato lá.
 *
 * A agenda deles é montada pela equipe e por cadastros revisados por gente, com local, endereço e horário.
 * É a fonte principal do Organize-se; a busca de notícias (fetch.js) só completa com o que saiu na imprensa.
 */
const ENR_URL = 'https://esquerda-nas-ruas.com.br/dados/atos.json';
const ENR_HOME = 'https://esquerda-nas-ruas.com.br/';
const ENR_NAME = 'Esquerda nas Ruas';
const ORIGEM = 'esquerda-nas-ruas';

const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR',
  'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
const TIPO_LABEL = { ato: 'Ato', caminhada: 'Caminhada', 'aula-magna': 'Aula magna', marcha: 'Marcha', plenaria: 'Plenária', panfletagem: 'Panfletagem' };
const MAX_NOTAS = 400;
const MAX_FONTES = 5;

const clean = s => (typeof s === 'string' ? s.replace(/\s+/g, ' ').trim() : '');
const isHttp = u => typeof u === 'string' && /^https?:\/\/\S+$/.test(u);
const brDate = ms => new Date(ms - 3 * 3600000).toISOString().slice(0, 10);

/**
 * Converte o atos.json deles nos eventos do Organize-se. Só entram atos de hoje em diante.
 * now = ms, para os testes.
 */
function fromEsquerdaNasRuas(json, now = Date.now()) {
  const list = json && Array.isArray(json.events) ? json.events : [];
  const today = brDate(now);
  const out = [];
  const seen = new Set();
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.date || '') || e.date < today) continue;
    if (!UFS.includes(e.state) || !clean(e.city) || !isHttp(e.url)) continue;
    const id = 'enr-' + String(e.id || e.slug).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 60);
    if (seen.has(id)) continue;
    seen.add(id);

    const local = clean(e.venue);
    const tipoLabel = TIPO_LABEL[e.tipo] || 'Ato';
    const titulo = clean(e.title) || `${tipoLabel} em ${clean(e.city)}${local && !/a divulgar/i.test(local) ? ' · ' + local : ''}`;

    // crédito: o Esquerda nas Ruas e, quando houver, a fonte de onde eles tiraram o ato
    const origens = (Array.isArray(e.sources) ? e.sources : []).filter(s => s && s.id !== 'manual' && clean(s.name));
    const nome = [ENR_NAME, ...origens.map(s => clean(s.name))].filter((v, i, a) => a.indexOf(v) === i).join(' · ');

    const outras = [];
    const urls = new Set([e.url]);
    const addFonte = (n, u) => { if (isHttp(u) && !urls.has(u) && outras.length < MAX_FONTES) { urls.add(u); outras.push({ nome: n, url: u }); } };
    for (const l of Array.isArray(e.links) ? e.links : []) addFonte(clean(l && l.label) || 'Post da organização', l && l.url);
    addFonte('Página oficial do ato', e.officialUrl);
    for (const s of origens) addFonte(clean(s.name), s.homepage);

    const ev = {
      id,
      titulo: titulo.length > 220 ? titulo.slice(0, 217).replace(/\s+\S*$/, '') + '…' : titulo,
      tipo: 'convocacao',
      origem: ORIGEM,
      categoria: clean(e.tipo) || 'ato',
      uf: e.state,
      cidade: clean(e.city),
      data: e.date,
      publicadoEm: [e.addedAt, e.registeredAt, json.generatedAt].find(v => v && !isNaN(Date.parse(v))) || new Date(now).toISOString(),
      fonte: { nome, url: e.url }
    };
    if (/^([01]\d|2[0-3]):[0-5]\d$/.test(e.time || '')) ev.hora = e.time;
    if (local) ev.local = local;
    const endereco = clean(e.address);
    if (endereco) ev.endereco = endereco;
    if (/(^|\W)(online|on-line|google meet|zoom|youtube|live|virtual)(\W|$)/i.test(local + ' ' + endereco)) ev.online = true;
    let notas = clean(e.notes);
    if (notas.length > MAX_NOTAS) notas = notas.slice(0, MAX_NOTAS - 1).replace(/\s+\S*$/, '') + '…';
    if (notas) ev.notas = notas;
    if (outras.length) ev.outrasFontes = outras;
    out.push(ev);
  }
  return out;
}

/** Crédito exigido pela licença, gravado no topo do data/organize.json e mostrado na página. */
function credito(json) {
  const fontes = (json && Array.isArray(json.source) ? json.source : [])
    .map(s => s && clean(s.name)).filter(n => n && n !== 'Equipe Esquerda nas Ruas');
  return { nome: ENR_NAME, url: ENR_HOME, dados: 'https://esquerda-nas-ruas.com.br/dados/', licenca: clean(json && json.license) || 'CC BY 4.0', fontes };
}

async function getEsquerdaNasRuas() {
  const res = await fetch(ENR_URL, {
    headers: { 'user-agent': 'Mozilla/5.0 (compatible; DEDSEC-Organize/1.0; leitor de dados abertos)', accept: 'application/json' },
    redirect: 'follow',
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const json = await res.json();
  if (!json || !Array.isArray(json.events)) throw new Error('formato inesperado (sem "events")');
  return json;
}

module.exports = { fromEsquerdaNasRuas, credito, getEsquerdaNasRuas, ORIGEM, ENR_URL };
