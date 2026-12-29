// Arte pontilhada do tema (css/app.css e css/hub.css), desenhada na hora:
// a caveira do banner (assets/Banners/Caveira.png) vira pontos no topo da home e das páginas,
// e cada app da home ganha manchas de tinta na cor dele (--c).
// É só enfeite: sem JavaScript, as páginas continuam com o fundo preto.
(function () {
  const BANNER = 'assets/Banners/Caveira.png';
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const limiar = (x, y) => (BAYER[(y % 4) * 4 + (x % 4)] + 1) / 17;

  // Desenha o recorte [x, y, largura, altura] do banner em pontos de `ponto` px.
  // bordas: 'esquerda' some só à esquerda (é onde o banner tem o logo antigo); 'lados' some dos dois lados.
  function caveira(canvas, img, o) {
    const cols = Math.ceil(o.largura / o.ponto);
    const rows = Math.ceil(o.altura / o.ponto);
    const mini = document.createElement('canvas');
    mini.width = cols;
    mini.height = rows;
    const m = mini.getContext('2d', { willReadFrequently: true });
    const [sx, sy, sw, sh] = o.recorte;
    const escala = Math.max(cols / sw, rows / sh);
    m.drawImage(img, sx, sy, sw, sh, (cols - sw * escala) / 2, 0, sw * escala, sh * escala);
    const px = m.getImageData(0, 0, cols, rows).data;

    canvas.width = cols * o.ponto;
    canvas.height = rows * o.ponto;
    const c = canvas.getContext('2d');
    c.fillStyle = o.cor;
    c.globalAlpha = o.alfa || 1;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const i = (y * cols + x) * 4;
        const lado = o.bordas === 'lados'
          ? (1 - Math.abs(x / cols - 0.5) * 2) * 2.2
          : (x / cols - 0.22) / 0.25;
        const luz = (px[i] * 0.3 + px[i + 1] * 0.59 + px[i + 2] * 0.11) / 255
          * o.brilho * Math.min(1, lado) * Math.min(1, (rows - y) / (rows * 0.35));
        if (luz > limiar(x, y)) c.fillRect(x * o.ponto, y * o.ponto, o.ponto - 1, o.ponto - 1);
      }
    }
  }

  // Ruído suave e repetível: a mesma capa sai sempre igual.
  const acaso = (x, y, s) => {
    const v = Math.sin(x * 127.1 + y * 311.7 + s * 74.7) * 43758.5;
    return v - Math.floor(v);
  };
  function ruido(x, y, s) {
    const X = Math.floor(x), Y = Math.floor(y);
    const suave = t => t * t * (3 - 2 * t);
    const u = suave(x - X), v = suave(y - Y);
    return (acaso(X, Y, s) * (1 - u) + acaso(X + 1, Y, s) * u) * (1 - v)
      + (acaso(X, Y + 1, s) * (1 - u) + acaso(X + 1, Y + 1, s) * u) * v;
  }

  function tinta(tile, n) {
    const arte = tile.querySelector('.tile-art');
    if (!arte) return;
    const canvas = document.createElement('canvas');
    canvas.width = 120;
    canvas.height = 60;
    canvas.setAttribute('aria-hidden', 'true');
    const c = canvas.getContext('2d');
    const cor = getComputedStyle(tile).getPropertyValue('--c').trim() || '#ffffff';
    for (let y = 0; y < 60; y++) {
      for (let x = 0; x < 120; x++) {
        const p = x + y * 0.6, q = y - x * 0.35, l = limiar(x, y);
        const a = ruido(p / 22, q / 9, n) * 0.7 + ruido(p / 7, q / 4, n + 50) * 0.3;
        const b = ruido(p / 16, q / 8, n + 99) * 0.75 + ruido(p / 4, q / 3, n + 20) * 0.25;
        c.fillStyle = (a - 0.42) * 5 > l ? cor : (b - 0.5) * 3.2 > l ? '#8c8c8c' : '#000';
        c.fillRect(x, y, 1, 1);
      }
    }
    arte.prepend(canvas);
  }

  function iniciar() {
    const body = document.body;
    const home = body.classList.contains('hub');
    if (home) document.querySelectorAll('.tile').forEach(tinta);
    else if (!body.classList.contains('app')) return;
    // no app 2B o topo é do próprio app
    if (document.documentElement.classList.contains('in-app')) return;

    let canvas = document.querySelector('.hub-hero-art');
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'app-art';
      canvas.setAttribute('aria-hidden', 'true');
      body.prepend(canvas);
    }

    const img = new Image();
    let ultima = 0;
    const desenhar = () => {
      const largura = document.documentElement.clientWidth;
      if (largura === ultima) return;
      ultima = largura;
      const cel = home ? window.innerWidth <= 700 : window.innerWidth <= 900;
      if (home) {
        caveira(canvas, img, cel
          ? { recorte: [595, 62, 330, 190], largura: Math.min(largura, 560), altura: 220, ponto: 3, cor: '#a8a8a8', brilho: 1.3, bordas: 'lados' }
          : { recorte: [570, 70, 380, 228], largura: 520, altura: 300, ponto: 3, cor: '#a8a8a8', brilho: 1.3, bordas: 'lados' });
        return;
      }
      const cor = getComputedStyle(body).getPropertyValue('--c').trim() || '#7cff3a';
      caveira(canvas, img, cel
        ? { recorte: [590, 75, 300, 177], largura: Math.min(largura, 560), altura: 230, ponto: 3, cor, alfa: 0.45, brilho: 1.1, bordas: 'esquerda' }
        : body.dataset.layout === 'largo'
          ? { recorte: [500, 60, 400, 250], largura: 720, altura: 440, ponto: 4, cor, alfa: 0.62, brilho: 1.15, bordas: 'esquerda' }
          : { recorte: [500, 50, 400, 365], largura: 900, altura: 820, ponto: 4, cor, alfa: 0.62, brilho: 1.15, bordas: 'esquerda' });
    };
    let espera;
    img.onload = () => {
      desenhar();
      window.addEventListener('resize', () => { clearTimeout(espera); espera = setTimeout(desenhar, 200); });
    };
    img.src = BANNER;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
