// SPDX-License-Identifier: GPL-3.0-or-later
import test from 'node:test';
import assert from 'node:assert/strict';
import net from 'node:net';
import { server } from '../server.js';

// Envia o caminho cru, sem a normalização do fetch (que removeria "..").
function pedirCru(porta, caminho) {
  return new Promise((resolve, reject) => {
    const s = net.connect(porta, '127.0.0.1', () => s.write(`GET ${caminho} HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n`));
    let dados = '';
    s.on('data', parte => { dados += parte; });
    s.on('end', () => resolve(Number(dados.split(' ')[1])));
    s.on('error', reject);
  });
}

test('servidor local: publica o app e esconde arquivos privados, sem cair com endereço inválido', async t => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => { server.close(resolve); server.closeAllConnections(); }));
  const porta = server.address().port;

  for (const caminho of ['/', '/index.html', '/sobre.html', '/privacidade.html', '/manifest.json', '/sw.js']) {
    assert.equal(await pedirCru(porta, caminho), 200, caminho);
  }
  for (const caminho of ['/.git/config', '/.gitignore', '/.claude/settings.json', '/src/../.git/config',
    '/../Athenes-copia/index.html', '/..%2f..%2fwindows/win.ini', '/%2e%2e/Cronos/package.json', '/%2e%2e%5cCronos%5cpackage.json']) {
    assert.equal(await pedirCru(porta, caminho), 404, caminho);
  }
  assert.equal(await pedirCru(porta, '/%E0%A4%A'), 400);
  assert.equal(await pedirCru(porta, '/index.html'), 200, 'o servidor continua de pé depois do endereço inválido');
});
