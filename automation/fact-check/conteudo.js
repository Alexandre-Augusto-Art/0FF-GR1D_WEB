/* Fact Check: abre um link e devolve o conteúdo dele (texto da matéria ou fala/legenda/imagem do vídeo).
 *
 * O link vem de qualquer pessoa, então:
 *  - páginas: só http(s) nas portas 80/443, nunca endereços da rede de casa (conferido na hora de conectar,
 *    inclusive em cada redirecionamento), com limite de tamanho e de tempo;
 *  - vídeos: o yt-dlp só recebe links das redes da lista SOCIAL, sem login nem cookies.
 */
'use strict';
const fs = require('fs');
const os = require('os');
const net = require('net');
const dns = require('dns');
const path = require('path');
const http = require('http');
const https = require('https');
const zlib = require('zlib');
const { promisify } = require('util');
const execFile = promisify(require('child_process').execFile);

const PY = path.join(os.homedir(), '.w4k3', 'reels', 'venv', 'Scripts', 'python.exe');
const TRANSCREVER = path.join(__dirname, '..', 'reels', 'transcrever.py');
const WHISPER = process.env.W4K3_WHISPER || 'small';
const MAX_BYTES = 4 * 1024 * 1024;
const MAX_VIDEO_S = 600;
const LONGO = 'vídeo longo demais (máximo de 10 minutos)';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36';
const SOCIAL = ['instagram.com', 'instagr.am', 'tiktok.com', 'youtube.com', 'youtu.be', 'facebook.com', 'fb.watch', 'x.com', 'twitter.com', 'kwai.com', 'threads.com', 'threads.net'];

/* ---------- acesso seguro ---------- */
const BLOCKED = new net.BlockList();
for (const [a, p] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]]) BLOCKED.addSubnet(a, p, 'ipv4');

function ipPublico(ip) {
  const v = net.isIP(ip);
  if (v === 4) return !BLOCKED.check(ip, 'ipv4');
  // IPv6: só o espaço global (2000::/3), sem os túneis que embutem IPv4 (6to4, Teredo)
  return v === 6 && /^[23][0-9a-f]{3}:/i.test(ip) && !/^(2002|2001:0{0,4}):/i.test(ip);
}

function lookupPublico(host, opts, cb) {
  dns.lookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err);
    if (!list.length || list.some(x => !ipPublico(x.address))) return cb(new Error('endereço de rede interna não é permitido'));
    if (opts.all) return cb(null, list);
    cb(null, list[0].address, list[0].family);
  });
}

function validarUrl(s) {
  let u;
  try { u = new URL(s); } catch { throw new Error('link inválido'); }
  if (!/^https?:$/.test(u.protocol)) throw new Error('só aceito links http ou https');
  if (u.port && u.port !== '80' && u.port !== '443') throw new Error('porta não permitida');
  if (u.username || u.password) throw new Error('link com usuário e senha não é permitido');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (net.isIP(host) && !ipPublico(host)) throw new Error('endereço de rede interna não é permitido');
  return u;
}

function pedir(u, timeout) {
  return new Promise((resolve, reject) => {
    const req = (u.protocol === 'https:' ? https : http).get(u, {
      lookup: lookupPublico, signal: AbortSignal.timeout(timeout),
      headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.5', 'accept-language': 'pt-BR,pt;q=0.9,en;q=0.5', 'accept-encoding': 'gzip, br' }
    }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) { res.destroy(); return resolve({ redirect: res.headers.location }); }
      const enc = res.headers['content-encoding'];
      const body = enc === 'gzip' ? res.pipe(zlib.createGunzip()) : enc === 'br' ? res.pipe(zlib.createBrotliDecompress()) : res;
      const parts = [];
      let n = 0;
      const fim = () => resolve({ status: res.statusCode, type: res.headers['content-type'] || '', bytes: Buffer.concat(parts) });
      body.on('data', d => { n += d.length; parts.push(d); if (n > MAX_BYTES) { res.destroy(); fim(); } });
      body.on('end', fim);
      body.on('error', reject);
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

async function baixar(link, timeout = 20000) {
  let u = validarUrl(link);
  for (let i = 0; i < 6; i++) {
    const r = await pedir(u, timeout);
    if (r.redirect) { u = validarUrl(new URL(r.redirect, u).href); continue; }
    const cs = (r.type.match(/charset=["']?([\w-]+)/i) || r.bytes.toString('latin1', 0, 2048).match(/charset=["']?([\w-]+)/i) || [])[1] || 'utf-8';
    let text;
    try { text = new TextDecoder(cs).decode(r.bytes); } catch { text = r.bytes.toString('utf8'); }
    return { url: u.href, status: r.status, type: r.type, text };
  }
  throw new Error('redirecionamentos demais');
}

/* ---------- matéria ---------- */
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', aacute: 'á', eacute: 'é', iacute: 'í', oacute: 'ó', uacute: 'ú', atilde: 'ã', otilde: 'õ', acirc: 'â', ecirc: 'ê', ocirc: 'ô', agrave: 'à', ccedil: 'ç', ldquo: '“', rdquo: '”', lsquo: '‘', rsquo: '’', ndash: '–', mdash: '—', hellip: '…', ordm: 'º', ordf: 'ª' };
const ponto = n => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');
const decode = s => String(s || '')
  .replace(/&#x([0-9a-f]+);/gi, (_, h) => ponto(parseInt(h, 16)))
  .replace(/&#(\d+);/g, (_, d) => ponto(+d))
  .replace(/&([a-z]+);/gi, (m, n) => NAMED[n] || (NAMED[n.toLowerCase()] ? NAMED[n.toLowerCase()].toUpperCase() : m));
const semTags = h => decode(String(h || '').replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();

function metas(html) {
  const out = {};
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const k = (tag.match(/(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i) || [])[1];
    const v = tag.match(/content\s*=\s*(?:"([^"]*)"|'([^']*)')/i);
    if (k && v && !out[k.toLowerCase()]) out[k.toLowerCase()] = decode(v[1] || v[2] || '').trim();
  }
  return out;
}

function jsonLd(html) {
  const found = [];
  const walk = x => {
    if (Array.isArray(x)) return x.forEach(walk);
    if (!x || typeof x !== 'object') return;
    if ([].concat(x['@type'] || []).some(t => /Article|BlogPosting|Report/i.test(t))) found.push(x);
    if (x['@graph']) walk(x['@graph']);
  };
  for (const m of html.matchAll(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try { walk(JSON.parse(m[1].trim())); } catch { /* JSON quebrado é comum: segue com o resto */ }
  }
  return found.sort((a, b) => String(b.articleBody || '').length - String(a.articleBody || '').length)[0] || {};
}

const RUIDO = /^(leia (também|mais)|veja (também|mais|os vídeos)|clique aqui|assine|inscreva-se|receba|publicidade|compartilhe|siga o|participe do|newsletter|copyright|todos os direitos|usamos cookies|este site usa)/i;

function extrairMateria(html, url) {
  const m = metas(html), ld = jsonLd(html);
  let corpo = html.replace(/<(script|style|noscript|svg|form|nav|footer|aside|header|iframe|template)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<!--[\s\S]*?-->/g, ' ');
  const art = (corpo.match(/<article\b[\s\S]*?<\/article>/gi) || []).sort((a, b) => b.length - a.length)[0];
  const paras = h => [...h.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)].map(x => semTags(x[1])).filter(t => t.length >= 40 && !RUIDO.test(t));
  let ps = art ? paras(art) : [];
  if (ps.join(' ').length < 400) ps = paras(corpo);
  const visivel = [...new Set(ps)].join('\n');
  const ldTexto = semTags(ld.articleBody);
  const autor = [].concat(ld.author || []).map(a => (typeof a === 'string' ? a : a && a.name)).filter(Boolean).join(', ') || m.author || '';
  return {
    titulo: semTags(ld.headline) || m['og:title'] || semTags((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1]),
    veiculo: m['og:site_name'] || (ld.publisher && ld.publisher.name) || new URL(url).hostname.replace(/^www\./, ''),
    autor: /^https?:/.test(autor) ? '' : semTags(autor),
    data: ld.datePublished || m['article:published_time'] || '',
    descricao: m['og:description'] || m.description || '',
    texto: (ldTexto.length > visivel.length ? ldTexto : visivel).slice(0, 20000)
  };
}

/* ---------- vídeo / post ---------- */
/** Em vídeo só com música o Whisper inventa frases curtas ou de encerramento: não é fala. */
function limparFala(s) {
  const t = String(s || '').replace(/(thank you for watching|thanks for watching|legendas? pela comunidade( amara\.org)?|obrigad[oa] por assistir)[.!]*/gi, ' ').replace(/\s+/g, ' ').trim();
  return t.split(' ').length < 4 ? '' : t;
}
const ehSocial = host => SOCIAL.some(d => host === d || host.endsWith('.' + d));

async function lerSocial(url, passo) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fact-check-'));
  const run = (args, timeout) => execFile(PY, args, { windowsHide: true, timeout, maxBuffer: 1 << 28 });
  // sem o extrator genérico, um redirecionamento da rede social não leva o yt-dlp a um endereço qualquer
  const yt = (args, timeout) => run(['-m', 'yt_dlp', '--ignore-config', '--ies', 'default,-generic', '--no-progress', '-q', ...args, '--', url], timeout);
  try {
    passo('ABRINDO O POST');
    let info;
    try { info = JSON.parse((await yt(['-J', '--ignore-no-formats-error', '--playlist-items', '1:4'], 120000)).stdout); }
    catch (e) { throw new Error('não consegui abrir o post (privado, apagado ou a rede bloqueou)'); }
    const itens = info.entries ? info.entries.filter(Boolean) : [info];
    const it = itens[0] || info;
    const out = {
      titulo: '', veiculo: info.extractor_key || it.extractor_key || '', autor: info.channel || info.uploader || it.channel || it.uploader || '',
      data: it.timestamp ? new Date(it.timestamp * 1000).toISOString() : '', descricao: '',
      legenda: String(info.description || it.description || '').trim().slice(0, 5000), fala: '', imagens: [], idioma: ''
    };
    if (/youtube/i.test(out.veiculo)) out.titulo = it.title || '';
    const video = itens.find(e => Array.isArray(e.formats) && e.formats.length);
    if (video) {
      if (video.duration > MAX_VIDEO_S) throw new Error(LONGO);
      passo('BAIXANDO O VÍDEO');
      await yt(['--playlist-items', '1', '-f', 'b[height<=720]/bv*[height<=720]+ba/b', '--max-filesize', '150M', '-o', path.join(tmp, 'v.%(ext)s')], 300000);
      const f = fs.readdirSync(tmp).find(n => /^v\.(mp4|webm|mkv|mov)$/i.test(n));
      if (f) {
        const v = path.join(tmp, f), tj = path.join(tmp, 't.json');
        // o Instagram não informa a duração: mede no arquivo
        const dur = +(await execFile('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', v], { windowsHide: true, timeout: 30000 })).stdout || 20;
        if (dur > MAX_VIDEO_S) throw new Error(LONGO);
        passo('OUVINDO O VÍDEO');
        try {
          await run([TRANSCREVER, v, tj, WHISPER], 900000);
          const t = JSON.parse(fs.readFileSync(tj, 'utf8'));
          out.fala = limparFala(t.texto); out.idioma = t.idioma || '';
        } catch { /* vídeo sem áudio */ }
        // quatro momentos do vídeo num quadro só: a manchete escrita na tela costuma ser a notícia
        const jpg = path.join(tmp, 'q.jpg');
        try {
          await execFile('ffmpeg', ['-y', '-v', 'error', '-i', v, '-vf', `fps=${(4 / dur).toFixed(5)},scale=480:-2,tile=2x2`, '-frames:v', '1', '-q:v', '4', jpg], { windowsHide: true, timeout: 120000 });
          out.imagens.push(fs.readFileSync(jpg).toString('base64'));
        } catch { /* segue só com fala e legenda */ }
      }
    } else {
      for (const e of itens.slice(0, 3)) {
        const th = (e.thumbnails || []).filter(t => t && t.url).sort((a, b) => (b.width || 0) - (a.width || 0))[0] || (e.thumbnail && { url: e.thumbnail });
        if (!th) continue;
        const f = path.join(tmp, `i${out.imagens.length}`);
        try {
          validarUrl(th.url);
          const r = await fetch(th.url, { signal: AbortSignal.timeout(30000) });
          if (!r.ok) continue;
          fs.writeFileSync(f, Buffer.from(await r.arrayBuffer()));
          await execFile('ffmpeg', ['-y', '-v', 'error', '-i', f, '-vf', "scale='min(900,iw)':-2", '-q:v', '4', f + '.jpg'], { windowsHide: true, timeout: 60000 });
          out.imagens.push(fs.readFileSync(f + '.jpg').toString('base64'));
        } catch { /* imagem a menos */ }
      }
    }
    return out;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}

/** @returns {Promise<{tipo:'materia'|'post', url, titulo, veiculo, autor, data, descricao, texto?, legenda?, fala?, imagens?}>} */
async function lerLink(link, passo = () => {}) {
  const u = validarUrl(link);
  if (ehSocial(u.hostname.toLowerCase())) return { tipo: 'post', url: u.href, ...(await lerSocial(u.href, passo)) };
  passo('LENDO A MATÉRIA');
  const r = await baixar(u.href);
  if (ehSocial(new URL(r.url).hostname)) return { tipo: 'post', url: r.url, ...(await lerSocial(r.url, passo)) };
  if (r.status >= 400) throw new Error(`o site não deixou abrir a página (erro ${r.status})`);
  if (!/html|xml/i.test(r.type)) throw new Error('o link não é uma página de texto');
  const m = extrairMateria(r.text, r.url);
  if ((m.texto + m.descricao).length < 150) throw new Error('não achei o texto da matéria (página vazia, só para assinantes ou montada por JavaScript)');
  return { tipo: 'materia', url: r.url, ...m };
}

module.exports = { lerLink, baixar, extrairMateria, validarUrl, limparFala, ipPublico, ehSocial, semTags, decode };
