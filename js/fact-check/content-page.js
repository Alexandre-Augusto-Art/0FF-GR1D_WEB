/* Fact Check: mostra na aba LINK se o CONTEÚDO do link é verdade.
 * Quem lê a matéria ou assiste ao vídeo é o PC do projeto; a página só pede e mostra (js/fact-check/canal.js).
 * Tudo entra com textContent e só links http(s) viram botão.
 */
(function () {
  'use strict';

  const UI = window.FactCheckUI, Canal = window.FactCheckCanal;
  const { el } = UI;
  const CONFIG_URL = 'data/fact-worker.json';

  const NIVEL = { falso: 'danger', enganoso: 'warn', confirmado: 'ok', parcial: 'unknown', sem_confirmacao: 'warn', humor: 'unknown', sem_fatos: 'unknown' };
  const AFIRMACAO = {
    desmentido: ['danger', '✖', 'DESMENTIDO'], divergente: ['warn', '!', 'AS FONTES DIVERGEM'], confirmado: ['ok', '✔', 'CONFIRMADO'],
    uma_fonte: ['info', 'i', 'SÓ UMA FONTE CONFIRMA'], sem_confirmacao: ['warn', '?', 'SEM CONFIRMAÇÃO']
  };
  const RELACAO = { confirma: 'confirma', desmente: 'desmente', diverge: 'conta diferente' };

  let atual = null; // pedido em andamento
  const box = () => document.getElementById('fc-content');

  function veredito(nivel, tag, texto) {
    const v = el('div', 'fc-verdict is-' + nivel);
    v.append(el('span', 'fc-verdict-tag', tag), el('p', 'fc-verdict-text', texto));
    return v;
  }
  const dataBr = iso => { const d = new Date(iso); return !iso || isNaN(d) ? '' : d.toLocaleDateString('pt-BR', { timeZone: 'UTC' }); };

  function listaDeFontes(lista) {
    const fontes = (lista || []).filter(f => /^https?:\/\//i.test(f.link));
    if (!fontes.length) return null;
    const ul = el('ul', 'fc-sources');
    for (const f of fontes) {
      const item = el('li'), link = el('a', '', f.titulo + ' ↗');
      link.href = f.link; link.target = '_blank'; link.rel = 'noopener noreferrer';
      item.append(el('span', 'fc-source-meta', [f.veiculo, dataBr(f.data), RELACAO[f.relacao]].filter(Boolean).join(' · ')), link);
      ul.append(item);
    }
    return ul;
  }

  function cartaoAfirmacao(a) {
    const [nivel, icone, rotulo] = AFIRMACAO[a.veredito] || AFIRMACAO.sem_confirmacao;
    const li = el('li', 'fc-signal is-' + nivel);
    const corpo = el('div', 'fc-signal-body');
    corpo.append(el('strong', 'fc-signal-title', rotulo), el('p', 'fc-claim', a.texto), el('p', 'fc-signal-detail', a.explicacao));
    const ul = listaDeFontes(a.fontes);
    if (ul) corpo.append(ul);
    li.append(el('span', 'fc-signal-icon', icone), corpo);
    return li;
  }

  function mostrar(r) {
    const partes = [veredito(NIVEL[r.veredito] || 'unknown', r.rotulo, r.frase)];
    partes.push(el('h3', 'fc-subheading', r.tipo === 'post' ? 'O QUE O POST DIZ' : 'O QUE A PÁGINA DIZ'));
    const origem = [r.titulo, r.autor && r.tipo === 'post' ? '@' + r.autor.replace(/^@/, '') : '', r.veiculo, dataBr(r.data)].filter(Boolean).join(' · ');
    if (origem) partes.push(el('p', 'fc-note', origem));
    partes.push(el('p', 'fc-content-summary', r.resumo));
    if (r.afirmacoes.length) {
      const ul = el('ul', 'fc-signals');
      ul.append(...r.afirmacoes.map(cartaoAfirmacao));
      partes.push(el('h3', 'fc-subheading', 'AFIRMAÇÕES CONFERIDAS'), ul);
    }
    const outras = listaDeFontes(r.relacionadas);
    if (outras) partes.push(el('h3', 'fc-subheading', 'BOATOS JÁ CHECADOS SOBRE O ASSUNTO'), el('p', 'fc-note', 'Podem não ser sobre este conteúdo: compare antes de repassar.'), outras);
    partes.push(el('p', 'fc-note', 'Feito por uma IA que compara o conteúdo com notícias e checagens publicadas. Ela pode errar: abra as fontes antes de decidir.' +
      (r.tipo === 'post' ? ' Ela confere o que é dito, não se a imagem ou a voz foi manipulada.' : '')));
    box().replaceChildren(...partes);
  }

  function semResposta(titulo, texto, repetir) {
    const partes = [veredito('unknown', titulo, texto)];
    if (repetir) {
      const b = el('button', 'fc-btn fc-btn-small fc-retry', 'TENTAR DE NOVO');
      b.type = 'button';
      b.addEventListener('click', repetir);
      partes.push(b);
    }
    box().replaceChildren(...partes);
  }

  function parar() {
    if (atual) atual.abort();
    atual = null;
    box().replaceChildren();
  }

  /** Verifica o conteúdo do link. Devolve true se deu certo. */
  async function verificar(link) {
    parar();
    const eu = atual = new AbortController();
    const passo = el('span', 'fc-verdict-tag', 'CHAMANDO O VERIFICADOR');
    const texto = el('p', 'fc-verdict-text', 'Vou abrir o link, ler ou assistir ao conteúdo e comparar com outros veículos. Costuma levar de 2 a 5 minutos: pode deixar esta página aberta.');
    const relogio = el('p', 'fc-note');
    const caixa = el('div', 'fc-verdict is-unknown fc-working');
    caixa.append(passo, texto, relogio);
    passo.setAttribute('role', 'status');
    box().replaceChildren(caixa);
    const t0 = Date.now();
    const tique = setInterval(() => { relogio.textContent = Math.round((Date.now() - t0) / 1000) + ' s'; }, 1000);
    try {
      const res = await fetch(CONFIG_URL, { cache: 'no-cache' });
      if (!res.ok) throw Object.assign(new Error('sem configuração'), { offline: true });
      const cfg = await res.json();
      const r = await Canal.verificar(cfg, link, m => { passo.textContent = m.fila ? `NA FILA: ${m.fila}º` : m.texto; }, eu.signal);
      if (atual !== eu) return false;
      mostrar(r);
      return true;
    } catch (e) {
      if (atual !== eu) return false;
      if (e.offline) document.getElementById('fc-address').open = true;
      if (e.offline) semResposta('VERIFICADOR FORA DO AR', 'O computador que lê o conteúdo está desligado agora. Por enquanto, veja o que o endereço mostra e cheque o assunto logo abaixo.', () => verificar(link));
      else semResposta('NÃO DEU PARA VERIFICAR', 'Motivo: ' + e.message + '. Isso não diz se o conteúdo é verdadeiro ou falso.', () => verificar(link));
      return false;
    } finally { clearInterval(tique); }
  }

  window.FactCheckContent = { verificar, parar, aviso: semResposta };
})();
