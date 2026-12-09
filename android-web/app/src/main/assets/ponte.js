// Ponte entre o site do Athenes e o app Android. Roda no início de cada página do site (só na origem do Athenes).
// O WebView não baixa arquivos gerados no navegador (blob:/data:) nem imprime; aqui esses pedidos vão para o app.
(function () {
  if (window.__athenesApp || typeof AthenesApp === 'undefined') return;
  window.__athenesApp = true;
  // marca a página como "dentro do app" assim que o <html> existir
  var marcar = function () { if (document.documentElement) document.documentElement.classList.add('ath-app-android'); };
  if (document.documentElement) marcar(); else document.addEventListener('DOMContentLoaded', marcar);

  var enviar = function (o) { try { AthenesApp.postMessage(JSON.stringify(o)); } catch (e) {} };

  // o site costuma revogar o endereço logo após o clique; espera o app terminar de ler o arquivo
  var revogar = URL.revokeObjectURL.bind(URL);
  URL.revokeObjectURL = function (u) { setTimeout(function () { revogar(u); }, 60000); };

  var salvar = function (href, nome) {
    fetch(href).then(function (r) { return r.blob(); }).then(function (blob) {
      var leitor = new FileReader();
      leitor.onload = function () {
        var dados = String(leitor.result);
        enviar({ tipo: 'salvar', nome: nome || 'arquivo', mime: blob.type || 'application/octet-stream', base64: dados.slice(dados.indexOf(',') + 1) });
      };
      leitor.onerror = function () { enviar({ tipo: 'aviso', texto: 'Não foi possível ler o arquivo para salvar.' }); };
      leitor.readAsDataURL(blob);
    }).catch(function () { enviar({ tipo: 'aviso', texto: 'Não foi possível salvar o arquivo.' }); });
  };
  var tratar = function (a) {
    var href = a.href || '';
    if (!/^(blob:|data:)/i.test(href)) return false;
    salvar(href, a.getAttribute('download') || '');
    return true;
  };
  var cliqueOriginal = HTMLAnchorElement.prototype.click;
  HTMLAnchorElement.prototype.click = function () {
    if (tratar(this)) return;
    return cliqueOriginal.call(this);
  };
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a[href]') : null;
    if (a && tratar(a)) { e.preventDefault(); e.stopPropagation(); }
  }, true);

  // imprimir = "Salvar como PDF" do Android
  window.print = function () { enviar({ tipo: 'imprimir' }); };
  var abrirOriginal = window.open;
  window.open = function () {
    var w = abrirOriginal.apply(window, arguments);
    try { if (w) w.print = function () { enviar({ tipo: 'imprimirJanela' }); }; } catch (e) {}
    return w;
  };
})();
