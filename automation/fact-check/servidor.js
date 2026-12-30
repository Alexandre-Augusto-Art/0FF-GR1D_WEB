#!/usr/bin/env node
/* Fact Check: atende os pedidos de verificação que chegam da página pelos relays do Nostr.
 *
 *   node automation/fact-check/servidor.js           fica rodando (instalar: automation/fact-check/install.ps1)
 *   node automation/fact-check/servidor.js --chave   só mostra a chave pública (vai em data/fact-worker.json)
 *
 * O PC só faz conexões de saída: nenhuma porta é aberta. A chave privada fica em
 * %USERPROFILE%\.w4k3\fact\chave.json e nunca sai daqui. O registro (servidor.log) não guarda links.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const Canal = require('../../js/fact-check/canal.js');
const { validarUrl } = require('./conteudo.js');

const DIR = process.env.FACT_DIR || path.join(os.homedir(), '.w4k3', 'fact');
const RAIZ = path.join(__dirname, '..', '..');
const BASE_URL = 'https://alexandre-augusto-art.github.io/0FF-GR1D_WEB/data/factchecks.json';
const LIMITES = { fila: 8, porHora: 25, cacheMs: 6 * 3600e3, cacheMax: 200, assinantes: 40, pedidosPorMinuto: 60 };

/** Mesmo link com rastreadores diferentes é o mesmo link. */
function chaveDoLink(link) {
  if (link.length > 2000) throw new Error('link longo demais');
  const u = validarUrl(link);
  u.hash = '';
  for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid$|gclid$|igsh|igshid$|si$|ref$)/i.test(k)) u.searchParams.delete(k);
  return u.href;
}

/** Erro que a pessoa entende, sem detalhes internos do PC. */
function traduzirErro(e) {
  if (e.message === 'fetch failed') return 'a IA que faz a checagem está desligada agora';
  if (e.name === 'AbortError' || e.name === 'TimeoutError' || e.code) return 'o site não respondeu';
  return e.message;
}

/* Uma verificação por vez (a placa de vídeo é uma só). Quem pede um link que já está na fila
 * acompanha o mesmo trabalho; quem pede um link recente recebe a resposta guardada. */
function criarFila({ verificar, limites = LIMITES, agora = Date.now, aoFim = () => {} }) {
  const cache = new Map(), trabalhos = new Map(), ordem = [];
  let inicios = [], atual = null;

  const avisar = t => t.assinantes.forEach(f => f(estado(t)));
  const estado = t => (t === atual ? { tipo: 'estado', texto: t.passo } : { tipo: 'estado', texto: 'NA FILA', fila: ordem.indexOf(t) + 1 });

  async function rodar() {
    if (atual || !ordem.length) return;
    const t = atual = ordem.shift();
    ordem.forEach(avisar);
    const t0 = agora();
    let msg;
    try {
      const resultado = await verificar(t.link, p => { t.passo = p; avisar(t); });
      cache.set(t.link, { resultado, em: agora() });
      if (cache.size > limites.cacheMax) cache.delete(cache.keys().next().value);
      msg = { tipo: 'fim', resultado };
    } catch (e) { msg = { tipo: 'erro', texto: traduzirErro(e) }; }
    trabalhos.delete(t.link);
    atual = null;
    t.assinantes.forEach(f => f(msg));
    aoFim(msg, agora() - t0);
    rodar();
  }

  return {
    pedir(link, responder) {
      let k;
      try { k = chaveDoLink(link); } catch (e) { return responder({ tipo: 'erro', texto: traduzirErro(e) }); }
      const c = cache.get(k);
      if (c && agora() - c.em < limites.cacheMs) return responder({ tipo: 'fim', resultado: c.resultado });
      let t = trabalhos.get(k);
      if (!t) {
        inicios = inicios.filter(x => agora() - x < 3600e3);
        if (ordem.length >= limites.fila || inicios.length >= limites.porHora) {
          return responder({ tipo: 'erro', texto: 'muita gente checando agora, tente de novo mais tarde' });
        }
        inicios.push(agora());
        t = { link: k, passo: 'COMEÇANDO', assinantes: [] };
        trabalhos.set(k, t);
        ordem.push(t);
      }
      t.assinantes.push(responder);
      if (t.assinantes.length > limites.assinantes) t.assinantes.shift();
      rodar();
      responder(estado(t));
    },
    /** Sinal de vida para quem está esperando. */
    pulsar() { trabalhos.forEach(avisar); },
    get tamanho() { return trabalhos.size; }
  };
}

async function lerChave() {
  const f = path.join(DIR, 'chave.json');
  if (!fs.existsSync(f)) {
    fs.mkdirSync(DIR, { recursive: true });
    const par = await Canal.gerarPar(true);
    fs.writeFileSync(f, JSON.stringify({ publica: await Canal.exportarPublica(par), privada: await crypto.subtle.exportKey('jwk', par.privateKey) }), { mode: 0o600, flag: 'wx' });
  }
  const { publica, privada } = JSON.parse(fs.readFileSync(f, 'utf8'));
  return { publica, privada: await crypto.subtle.importKey('jwk', privada, { name: 'ECDH', namedCurve: 'P-256' }, false, ['deriveBits']) };
}

/** A base das agências muda a cada 6 h no site; a cópia daqui acompanha. */
async function atualizarBase() {
  try {
    const r = await fetch(BASE_URL, { signal: AbortSignal.timeout(30000) });
    const t = await r.text();
    if (!r.ok || !Array.isArray(JSON.parse(t).items)) return;
    const f = path.join(DIR, 'factchecks.json');
    fs.writeFileSync(f + '.tmp', t);
    fs.renameSync(f + '.tmp', f);
    process.env.FACT_BASE = f;
  } catch { /* fica a cópia que já existe */ }
}

async function main() {
  const { publica, privada } = await lerChave();
  if (process.argv.includes('--chave')) return console.log(publica);
  const cfg = JSON.parse(fs.readFileSync(path.join(RAIZ, 'data', 'fact-worker.json'), 'utf8'));
  if (cfg.chave !== publica) throw new Error('data/fact-worker.json tem a chave de outro PC. A deste é: ' + publica);

  const LOG = path.join(DIR, 'servidor.log');
  try { if (fs.statSync(LOG).size > 1e6) fs.renameSync(LOG, LOG + '.1'); } catch { /* ainda não existe */ }
  const log = s => { const l = new Date().toISOString() + ' ' + s; console.log(l); fs.appendFileSync(LOG, l + '\n'); };

  await atualizarBase();
  setInterval(atualizarBase, 2 * 3600e3);

  const { verificar } = require('./verificar.js');
  const fila = criarFila({ verificar, aoFim: (m, ms) => log(`${m.tipo === 'fim' ? m.resultado.tipo + ': ' + m.resultado.veredito : 'erro: ' + m.texto} (${Math.round(ms / 1000)}s)`) });
  const sk = await Canal.novaChaveNostr();
  const feitos = new Set();
  let recentes = [];

  const con = Canal.conectar(cfg.relays, () => ({ kinds: [Canal.KIND], '#t': [cfg.topico], since: Math.floor(Date.now() / 1000) - 60 }), async ev => {
    recentes = recentes.filter(x => Date.now() - x < 60000);
    if (feitos.has(ev.id) || recentes.length >= LIMITES.pedidosPorMinuto) return;
    recentes.push(Date.now());
    const p = await Canal.abrirPedido(cfg, privada, ev);
    if (!p || feitos.has(p.id)) return;
    feitos.add(p.id);
    if (feitos.size > 2000) feitos.delete(feitos.values().next().value);
    let n = 0;
    fila.pedir(p.link, m => {
      const msg = { n: ++n, ...m };
      Canal.criarResposta(p, msg, sk).then(e => con.enviar(e)).catch(e => log('não respondi: ' + e.message));
    });
  });
  setInterval(() => fila.pulsar(), 20000);
  setTimeout(() => log(`no ar em ${con.abertas()} de ${cfg.relays.length} relays`), 5000);
}

module.exports = { criarFila, chaveDoLink, traduzirErro, LIMITES };
if (require.main === module) main().catch(e => { console.error('ERRO: ' + e.message); process.exit(1); });
