/* 0FF GR1D - Fact Check: leitura do texto de prints e memes (OCR).
 * Roda no próprio navegador com Tesseract.js (WebAssembly). A imagem não sai do aparelho:
 * o que se baixa da internet é só o programa e o dicionário de português (~5 MB, uma vez; depois fica guardado).
 * cleanText() é pura e testada no Node; read() só existe no navegador.
 */
(function (root) {
  'use strict';

  const CDN = 'https://cdn.jsdelivr.net/npm/';
  const LIB = {
    src: CDN + 'tesseract.js@5.1.1/dist/tesseract.min.js',
    integrity: 'sha384-GJqSu7vueQ9qN0E9yLPb3Wtpd7OrgK8KmYzC8T1IysG1bcvxvIO4qtYR/D3A991F',
    workerPath: CDN + 'tesseract.js@5.1.1/dist/worker.min.js',
    corePath: CDN + 'tesseract.js-core@5.1.1',
    langPath: CDN + '@tesseract.js-data/por@1.0.0/4.0.0_best_int'
  };

  /* ---------- limpeza do texto ---------- */

  // Pedaços da tela do app que não fazem parte da notícia (Instagram, WhatsApp, X, barra do celular).
  const JUNK = [
    /^ver mais( no instagram)?$/, /^ver (tradu[cç][aã]o|todos os \d+ coment[aá]rios|mais coment[aá]rios)$/,
    /^\d[\d.,]*\s*(mil|mi|k|m)?\s*(curtidas?|coment[aá]rios?|visualiza[cç](ões|oes|ão|ao)|seguidores|seguindo|reposts?|compartilhamentos?|views?|likes?)$/,
    /^(curtido por|seguido por) /, /^(seguir|seguindo|mensagem|enviar|responder|compartilhar|salvar|curtir|editado|patrocinado|sugest(ões|oes) para voc[eê])$/,
    /^adicione um coment[aá]rio/, /^h[aá] \d+ (s|min|h|d|sem|dias?|horas?|minutos?|semanas?)$/,
    /^\d+ ?(s|min|h|d|sem)$/, /^(hoje|ontem)( [àa]s \d{1,2}:\d{2})?$/,
    /^\d{1,2}:\d{2}( ?[ap]m)?$/, /^(4g|5g|lte|volte|wi-?fi)\b/, /^\d{1,3} ?%$/,
    /^(encaminhad[ao]( com frequ[eê]ncia)?|mensagem apagada)$/, /^digite uma mensagem/
  ];

  /** Linha da interface do app (botões, curtidas, horário): separa a manchete da legenda. */
  function isJunk(line) {
    const t = line.trim().toLowerCase().replace(/[•·|]+/g, ' ').replace(/\s+/g, ' ').trim();
    return JUNK.some(re => re.test(t));
  }

  /*
   * Fundo colorido, ícones e fotos viram "letras" soltas no OCR ("LL LJ", "MA NA o PRA").
   * Cada pedaço da linha é: palavra de verdade (tem minúsculas, 3+ letras), neutro (sigla, número,
   * palavra de 1-2 letras como "de", "em") ou lixo. Só fica a linha com palavras de verdade suficientes.
   */
  const EDGE = /^[\s.,:;!?()[\]{}"'“”‘’«»*=~_—–-]+|[\s.,:;!?()[\]{}"'“”‘’«»*=~_—–-]+$/g;
  const URL_RE = /^(https?:\/\/)?[\w-]+(\.[\w-]+)*\.[a-z]{2,}(\/\S*)?$/i;
  function kind(token) {
    const w = token.replace(EDGE, '');
    if (!w) return 'bad';
    if (w.length >= 3 && /^[A-ZÀ-Þ]?[a-zß-ÿ]{2,}(-[a-zß-ÿ]+)*$/.test(w)) return 'good';
    if (/^\p{L}{1,2}$/u.test(w) || /^[A-ZÀ-Þ]{3,}$/.test(w) || /^(R\$)?[\d.,:%/º°ª]+$/.test(w) || /^@[\w.]+$/.test(w)) return 'neutral';
    // endereços de site ("caixa-auxilio.top/saque") e termos com número ("COVID-19") ficam: são o que mais interessa num golpe
    if (URL_RE.test(w) || /^[\p{L}\d]+(-[\p{L}\d]+)+$/u.test(w)) return 'neutral';
    return 'bad';
  }

  /** @returns {string|null} a linha sem o lixo das pontas, ou null se ela toda é lixo */
  function keepLine(line) {
    const tokens = line.trim().split(/\s+/).filter(Boolean);
    const kinds = tokens.map(kind);
    const good = kinds.filter(k => k === 'good').length;
    const bad = kinds.filter(k => k === 'bad').length;
    const longWord = tokens.some((t, i) => kinds[i] === 'good' && t.replace(EDGE, '').length >= 5);
    const hasUrl = tokens.some(t => URL_RE.test(t.replace(EDGE, '')));
    if (!hasUrl && (!(good >= 2 || (good === 1 && bad === 0 && longWord)) || good / (good + bad) < 0.6)) return null;
    let a = 0, b = tokens.length;
    while (a < b && kinds[a] === 'bad') a++;
    while (b > a && kinds[b - 1] === 'bad') b--;
    return tokens.slice(a, b).join(' ');
  }

  /**
   * Tira o que é da interface do app e o lixo do fundo, e junta as linhas quebradas.
   * Linhas da interface ("Ver mais no Instagram", "5.109 curtidas") viram quebra de parágrafo:
   * assim a manchete da arte fica separada da legenda.
   * @param {string} raw  texto como sai do OCR
   * @returns {string}
   */
  function cleanText(raw) {
    const paras = [];
    let cur = '';
    const flush = () => { if (cur) paras.push(cur); cur = ''; };
    for (const line of String(raw || '').replace(/\r/g, '').split('\n')) {
      if (!line.trim()) continue;
      if (isJunk(line)) { flush(); continue; }
      const kept = keepLine(line);
      if (!kept) continue;
      if (!cur) cur = kept;
      else if (/\p{L}-$/u.test(cur) && /^\p{Ll}/u.test(kept)) cur = cur.slice(0, -1) + kept; // "proces-" + "sual"
      else cur += ' ' + kept;
    }
    flush();
    return paras.join('\n\n');
  }

  /* ---------- navegador ---------- */

  let libPromise = null, workerPromise = null, onProgress = null;

  function loadLib() {
    if (root.Tesseract) return Promise.resolve(root.Tesseract);
    if (!libPromise) {
      libPromise = new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = LIB.src;
        s.integrity = LIB.integrity;
        s.crossOrigin = 'anonymous';
        s.onload = () => (root.Tesseract ? resolve(root.Tesseract) : reject(new Error('Tesseract não carregou')));
        s.onerror = () => { libPromise = null; reject(new Error('Não consegui baixar o leitor de texto')); };
        document.head.appendChild(s);
      });
    }
    return libPromise;
  }

  function getWorker() {
    if (!workerPromise) {
      workerPromise = loadLib().then(T => T.createWorker('por', 1, {
        workerPath: LIB.workerPath,
        corePath: LIB.corePath,
        langPath: LIB.langPath,
        logger: m => { if (onProgress) onProgress(m); }
      })).catch(e => { workerPromise = null; throw e; });
    }
    return workerPromise;
  }

  /** Aumenta prints pequenos e passa para tons de cinza: o OCR erra bem menos assim. */
  function prepare(src) {
    const w = src.width || src.naturalWidth, h = src.height || src.naturalHeight;
    let s = w < 1200 ? Math.min(3, 1200 / w) : 1;
    if (Math.max(w, h) * s > 4000) s = 4000 / Math.max(w, h);
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(w * s));
    c.height = Math.max(1, Math.round(h * s));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    // modo escuro (WhatsApp, X, Instagram à noite): o OCR quer letra escura em fundo claro
    const probe = document.createElement('canvas');
    probe.width = 64; probe.height = Math.max(1, Math.round(64 * h / w));
    const pctx = probe.getContext('2d', { willReadFrequently: true });
    pctx.drawImage(src, 0, 0, probe.width, probe.height);
    const px = pctx.getImageData(0, 0, probe.width, probe.height).data;
    let lum = 0;
    for (let i = 0; i < px.length; i += 4) lum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    const dark = lum / (px.length / 4) < 110;
    ctx.imageSmoothingQuality = 'high';
    ctx.filter = dark ? 'grayscale(1) invert(1) contrast(1.3)' : 'grayscale(1) contrast(1.15)';
    ctx.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  /**
   * @param {ImageBitmap|HTMLCanvasElement|HTMLImageElement} image
   * @param {(info:{stage:string, progress:number}) => void} [progress]
   * @returns {Promise<{ text:string, raw:string, confidence:number }>}
   */
  async function read(image, progress) {
    onProgress = m => {
      if (!progress) return;
      const stage = /recognizing/.test(m.status) ? 'lendo' : /load|download|initializ/.test(m.status) ? 'baixando' : 'preparando';
      progress({ stage, progress: typeof m.progress === 'number' ? m.progress : 0 });
    };
    try {
      const worker = await getWorker();
      const { data } = await worker.recognize(prepare(image));
      return { text: cleanText(data.text), raw: data.text, confidence: Math.round(data.confidence || 0) };
    } finally {
      onProgress = null;
    }
  }

  const api = { cleanText, isJunk, keepLine, read, LIB };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.FactCheckOCR = api;
})(typeof window !== 'undefined' ? window : globalThis);
