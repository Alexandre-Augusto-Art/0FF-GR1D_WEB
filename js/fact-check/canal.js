/* DEDSEC - Fact Check: canal cifrado entre a página e o PC que verifica o conteúdo dos links.
 *
 * A página não consegue abrir outros sites nem baixar vídeos, então ela pede ao PC
 * (automation/fact-check/servidor.js). O pedido passa pelos relays do Nostr, os mesmos dos comentários:
 *  - vai cifrado (ECDH P-256 + AES-GCM) para a chave pública do PC, que está em data/fact-worker.json;
 *    o relay vê que houve um pedido, mas não vê o link nem a resposta;
 *  - as chaves do visitante são criadas na hora e jogadas fora: um pedido não se liga ao outro;
 *  - o tipo de evento é efêmero (20000 a 29999): os relays repassam e não guardam.
 *
 * Também usado no Node: require('../../js/fact-check/canal.js').
 */
(function () {
  'use strict';

  const KIND = 21111;
  const HEX64 = /^[a-f0-9]{64}$/;
  const MAX_PEDIDO = 4096;
  const NO_NODE = typeof document === 'undefined';
  const SCRIPT_URL = NO_NODE ? '' : document.currentScript.src;
  const CURVA = { name: 'ECDH', namedCurve: 'P-256' };
  const enc = new TextEncoder(), dec = new TextDecoder();

  const hex = b => Array.from(b, x => x.toString(16).padStart(2, '0')).join('');
  const bytes = h => Uint8Array.from(h.match(/../g), x => parseInt(x, 16));
  const b64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
  const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const tag = (ev, name) => { const t = ev.tags.find(x => Array.isArray(x) && x[0] === name); return t ? t[1] : undefined; };

  /* ---------- cifra ---------- */
  const gerarPar = extraivel => crypto.subtle.generateKey(CURVA, !!extraivel, ['deriveBits']);
  const exportarPublica = async par => b64(new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey)));
  const importarPublica = s => crypto.subtle.importKey('raw', unb64(s), CURVA, true, []);

  /** Segredo comum às duas pontas, com uma chave AES para cada direção. */
  async function derivar(privada, publica) {
    const bits = await crypto.subtle.deriveBits({ name: 'ECDH', public: publica }, privada, 256);
    const base = await crypto.subtle.importKey('raw', bits, 'HKDF', false, ['deriveKey']);
    const chave = info => crypto.subtle.deriveKey({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(32), info: enc.encode('0ffgr1d-fact:' + info) },
      base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    return { pedido: await chave('pedido'), resposta: await chave('resposta') };
  }
  async function cifrar(chave, objeto) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, chave, enc.encode(JSON.stringify(objeto))));
    return b64(iv) + '.' + b64(ct);
  }
  async function decifrar(chave, texto) {
    const [iv, ct] = texto.split('.').map(unb64);
    return JSON.parse(dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, chave, ct)));
  }

  /* ---------- eventos do Nostr ---------- */
  let noble = null;
  function loadNoble() {
    if (!noble) {
      noble = NO_NODE
        ? import(require('url').pathToFileURL(require('path').join(__dirname, '..', '..', 'vendor', 'noble-secp256k1', 'index.js')).href)
        : import(new URL('../../vendor/noble-secp256k1/index.js', SCRIPT_URL).href);
    }
    return noble;
  }
  async function idDoEvento(ev) {
    const data = enc.encode(JSON.stringify([0, ev.pubkey, ev.created_at, ev.kind, ev.tags, ev.content]));
    return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
  }
  async function novaChaveNostr() { return (await loadNoble()).schnorr.keygen().secretKey; }
  async function montarEvento(tags, content, sk) {
    const { schnorr } = await loadNoble();
    const ev = { pubkey: hex(schnorr.getPublicKey(sk)), created_at: Math.floor(Date.now() / 1000), kind: KIND, tags, content };
    ev.id = await idDoEvento(ev);
    ev.sig = hex(await schnorr.signAsync(bytes(ev.id), sk));
    return ev;
  }

  /** Visitante: monta o pedido. Devolve o evento e a chave que abre as respostas. */
  async function criarPedido(cfg, link) {
    const par = await gerarPar();
    const k = await derivar(par.privateKey, await importarPublica(cfg.chave));
    const content = await exportarPublica(par) + '.' + await cifrar(k.pedido, { link });
    return { evento: await montarEvento([['t', cfg.topico]], content, await novaChaveNostr()), chave: k.resposta };
  }

  /** PC: abre o pedido. Devolve { id, link, chave } ou null se não for um pedido válido e recente. */
  async function abrirPedido(cfg, privada, ev, agora = Date.now()) {
    try {
      if (!ev || ev.kind !== KIND || !HEX64.test(ev.id) || !Array.isArray(ev.tags) || typeof ev.content !== 'string') return null;
      if (ev.content.length > MAX_PEDIDO || tag(ev, 't') !== cfg.topico || Math.abs(agora / 1000 - ev.created_at) > 300) return null;
      if (await idDoEvento(ev) !== ev.id) return null;
      const i = ev.content.indexOf('.');
      const k = await derivar(privada, await importarPublica(ev.content.slice(0, i)));
      const { link } = await decifrar(k.pedido, ev.content.slice(i + 1));
      return typeof link === 'string' ? { id: ev.id, link, chave: k.resposta } : null;
    } catch { return null; }
  }

  const criarResposta = async (pedido, msg, sk) => montarEvento([['e', pedido.id]], await cifrar(pedido.chave, msg), sk);

  /* ---------- conexão com os relays, que se refaz sozinha ---------- */
  function conectar(relays, filtro, aoReceber) {
    const vistos = new Set();
    let fechado = false;
    const pontas = relays.map(url => {
      const p = { ws: null, ultimo: 0, falhas: 0, timer: 0, fila: [] }; // fila: o que sai assim que a conexão abrir
      const abrir = () => {
        if (fechado) return;
        let ws;
        try { ws = new WebSocket(url); } catch { return; }
        p.ws = ws; p.ultimo = Date.now();
        ws.onopen = () => { p.falhas = 0; ws.send(JSON.stringify(['REQ', 'fc', filtro()])); p.fila.forEach(m => ws.send(m)); };
        ws.onmessage = m => {
          p.ultimo = Date.now();
          let d; try { d = JSON.parse(m.data); } catch { return; }
          if (!Array.isArray(d)) return;
          if (d[0] === 'CLOSED') return ws.close(); // assinatura recusada: tenta de novo daqui a pouco
          if (d[0] !== 'EVENT' || !d[2] || vistos.has(d[2].id)) return;
          vistos.add(d[2].id);
          if (vistos.size > 2000) vistos.delete(vistos.values().next().value);
          aoReceber(d[2]);
        };
        ws.onclose = ws.onerror = () => {
          if (p.ws !== ws) return;
          p.ws = null;
          try { ws.close(); } catch { /* já fechada */ }
          if (!fechado) p.timer = setTimeout(abrir, Math.min(60000, 1000 * 2 ** p.falhas++));
        };
      };
      abrir();
      return p;
    });
    // conexão muda também cai: renova a assinatura e refaz a ponta que parou de responder
    const vigia = setInterval(() => {
      for (const p of pontas) {
        if (!p.ws || p.ws.readyState !== 1) continue;
        if (Date.now() - p.ultimo > 150000) { p.ws.onclose(); continue; }
        p.ws.send(JSON.stringify(['REQ', 'fc', filtro()]));
      }
    }, 60000);
    return {
      enviar(ev, guardar) {
        const m = JSON.stringify(['EVENT', ev]);
        for (const p of pontas) {
          if (guardar) p.fila = [m];
          if (p.ws && p.ws.readyState === 1) p.ws.send(m);
        }
      },
      abertas: () => pontas.filter(p => p.ws && p.ws.readyState === 1).length,
      fechar() {
        fechado = true;
        clearInterval(vigia);
        for (const p of pontas) { clearTimeout(p.timer); const ws = p.ws; p.ws = null; if (ws) ws.close(); }
      }
    };
  }

  /** Visitante: pede a verificação. `aoMudar` recebe os avisos de andamento.
   *  Rejeita com err.offline = true quando o PC não responde. */
  function verificar(cfg, link, aoMudar, sinal) {
    return new Promise((resolve, reject) => {
      let con = null, timer = 0, chave = null, pedidoId = '', ultimoN = 0, ouvi = 0, tentativas = 0, acabou = false;
      const fim = (fn, v) => {
        if (acabou) return;
        acabou = true;
        clearInterval(timer);
        if (con) con.fechar();
        fn(v);
      };
      const falha = (msg, offline) => fim(reject, Object.assign(new Error(msg), { offline }));
      if (sinal) sinal.addEventListener('abort', () => falha('cancelado'));

      async function receber(ev) {
        if (acabou || !Array.isArray(ev.tags) || tag(ev, 'e') !== pedidoId) return;
        let m;
        try { m = await decifrar(chave, ev.content); } catch { return; } // não veio do PC
        if (!(m.n > ultimoN)) return; // chegou fora de ordem por outro relay
        ultimoN = m.n; ouvi = Date.now(); tentativas = 0;
        if (m.tipo === 'fim') return fim(resolve, m.resultado);
        if (m.tipo === 'erro') return falha(m.texto);
        aoMudar(m);
      }
      async function pedir() {
        tentativas++;
        ouvi = Date.now();
        const p = await criarPedido(cfg, link);
        if (acabou) return;
        if (con) con.fechar();
        chave = p.chave; pedidoId = p.evento.id; ultimoN = 0;
        con = conectar(cfg.relays, () => ({ kinds: [KIND], '#e': [pedidoId] }), receber);
        con.enviar(p.evento, true);
      }
      const erro = e => falha('este navegador não conseguiu montar o pedido (' + e.message + ')');
      pedir().catch(erro);
      // o PC dá sinal a cada 20 s; se sumir (ou o celular dormir), pede de novo e ele retoma de onde estava
      timer = setInterval(() => {
        if (Date.now() - ouvi < (ultimoN ? 70000 : 12000)) return;
        if (tentativas >= 2) return falha('o verificador não respondeu', true);
        pedir().catch(erro);
      }, 1000);
    });
  }

  const API = { KIND, verificar, conectar, criarPedido, abrirPedido, criarResposta, decifrar, gerarPar, exportarPublica, novaChaveNostr };
  if (typeof module !== 'undefined' && module.exports) module.exports = API;
  else window.FactCheckCanal = API;
})();
