// Página aberta dentro do app 2B: a tela do app marca o user agent com "0FFGR1D-2B/".
// Com a marca, a página esconde o que o app já mostra (cabeçalho, voltar, rodapé, chatbot).
// Fica no <head>, sem defer, para a página já desenhar no formato do app.
(function () {
  if (/\b0FFGR1D-2B\//.test(navigator.userAgent)) document.documentElement.classList.add('in-app');
})();
