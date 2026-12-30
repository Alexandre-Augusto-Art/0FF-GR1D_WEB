// Arte pontilhada do tema (css/app.css e css/hub.css), toda gerada aqui, sem imagem nenhuma:
// manchas de tinta no topo da home e das páginas e nas capas dos apps, na cor de cada um (--c).
// É só enfeite: sem JavaScript, as páginas continuam com o fundo preto.
(function () {
  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  const limiar = (x, y) => (BAYER[(y % 4) * 4 + (x % 4)] + 1) / 17;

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

  // Manchas grandes para o topo da página. bordas: 'esquerda' some para a esquerda, onde fica o texto;
  // 'centro' abre um vão escuro no meio, onde fica o nome do site. Sempre some embaixo.
  function manchas(canvas, o) {
    const cols = Math.ceil(o.largura / o.ponto);
    const rows = Math.ceil(o.altura / o.ponto);
    canvas.width = cols * o.ponto;
    canvas.height = rows * o.ponto;
    const c = canvas.getContext('2d');
    c.fillStyle = o.cor;
    c.globalAlpha = o.alfa || 1;
    for (let y = 0; y < rows; y++) {
      for (let x = 0; x < cols; x++) {
        const p = x + y * 0.6, q = y - x * 0.35;
        const n = ruido(p / 34, q / 13, o.semente) * 0.7 + ruido(p / 9, q / 5, o.semente + 50) * 0.3;
        const lado = o.bordas === 'centro'
          ? 0.35 + Math.abs(x / cols - 0.5) * 1.6
          : (x / cols - 0.15) / 0.45;
        const luz = (n - 0.4) * 4 * Math.max(0, Math.min(1, lado)) * Math.min(1, (rows - y) / (rows * 0.55));
        if (luz > limiar(x, y)) c.fillRect(x * o.ponto, y * o.ponto, o.ponto - 1, o.ponto - 1);
      }
    }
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

    // cada página tem sempre a mesma mancha
    const semente = [...location.pathname.split('/').pop()].reduce((n, l) => (n * 31 + l.charCodeAt(0)) % 997, 7);
    let ultima = 0;
    const desenhar = () => {
      const largura = document.documentElement.clientWidth;
      if (largura === ultima) return;
      ultima = largura;
      if (home) {
        manchas(canvas, { largura, altura: window.innerWidth <= 700 ? 220 : 300, ponto: 3, cor: '#8a8a8a', bordas: 'centro', semente: 3 });
        return;
      }
      const cor = getComputedStyle(body).getPropertyValue('--c').trim() || '#7cff3a';
      const base = { cor, bordas: 'esquerda', semente };
      manchas(canvas, window.innerWidth <= 900
        ? { ...base, largura: Math.min(largura, 560), altura: 230, ponto: 3, alfa: 0.4 }
        : body.dataset.layout === 'largo'
          ? { ...base, largura: Math.min(largura, 860), altura: 420, ponto: 4, alfa: 0.55 }
          : { ...base, largura: Math.min(largura, 900), altura: 780, ponto: 4, alfa: 0.55 });
    };
    desenhar();
    let espera;
    window.addEventListener('resize', () => { clearTimeout(espera); espera = setTimeout(desenhar, 200); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', iniciar);
  else iniciar();
})();
