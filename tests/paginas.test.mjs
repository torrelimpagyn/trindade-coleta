// Confere as páginas de docs/ sem navegador: scripts do acesso, endereço do serviço de login e regra de segurança.
// Uso: node --test tests/paginas.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ler = c => fs.readFileSync(new URL('../' + c, import.meta.url), 'utf8');
const SB = new Function(ler('docs/supabase-config.js') + ';return SB')();
const PAGINAS = ['index.html', 'alertas.html', 'consulta.html', 'config.html'];
const regra = h => Object.fromEntries(/http-equiv="Content-Security-Policy" content="([^"]+)"/.exec(h)[1].split(';').map(x => x.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

for (const p of PAGINAS) test(p + ': scripts do acesso e endereço do serviço de login', () => {
  const h = ler('docs/' + p), a = h.indexOf('<script src="supabase-config.js?v=1"></script>'), b = h.indexOf('<script src="acesso.js?v=2"></script>');
  assert.ok(a > 0 && b > a, 'supabase-config.js antes de acesso.js');
  assert.ok(regra(h)['connect-src'].includes(SB.url), 'connect-src');
  assert.ok(!/acesso\.js\?v=1"/.test(h));
  for (const u of h.match(/https:\/\/[a-z0-9-]+\.supabase\.co/g)) assert.equal(u, SB.url);
});

test('config.html: nada escrito dentro da página e nada de fora', () => {
  const h = ler('docs/config.html'), r = regra(h);
  for (const k of ['default-src', 'script-src', 'style-src']) assert.deepEqual(r[k], ["'self'"]);
  assert.deepEqual(r['connect-src'], ["'self'", SB.url]);
  assert.ok(!/<style|\sstyle=|\son\w+=/i.test(h));
  for (const m of h.matchAll(/<script([^>]*)>([^<]*)</g)) { assert.match(m[1], / src="[\w-]+\.js\?v=\d+"/); assert.equal(m[2], ''); }
  for (const m of h.matchAll(/(?:src|href)="([^"#]+)"/g)) assert.ok(!/^(https?:)?\/\//.test(m[1]), m[1]);
});

test('config.js: o que vem do servidor nunca entra como HTML', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\b|new Function/.test(ler('docs/config.js')));
});

test('o domínio do e-mail interno é o mesmo no site e na função usuarios', () => {
  assert.equal(/const DOMINIO = '([^']+)'/.exec(ler('supabase/functions/usuarios/index.ts'))[1], SB.dominio);
});

test('a barra tem as mesmas cinco páginas em todas as telas, com Rotas na frente; Configurações não é item dela', () => {
  for (const p of PAGINAS) {
    const itens = [...ler('docs/' + p).matchAll(/<a class="q-nav-item"[^>]*href="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(itens, ['index.html?v=rotas', 'index.html?c=todas', 'index.html?v=hist', 'alertas.html', 'consulta.html'], p);
  }
});

test('todas as telas pedem a mesma versão do base.css', () => {
  assert.deepEqual([...new Set(PAGINAS.map(p => (ler('docs/' + p).match(/base\.css\?v=\d+/) || [])[0]))].length, 1);
});

test('o título de cada tela pode receber o foco quando ela abre', () => {
  const T = { 'rotas.js': 'boT', 'cidades.js': 'cdsT', 'cidade.js': 'cidT', 'historico.js': 'histT', 'index.html': 'shT' };
  for (const [p, id] of Object.entries(T)) assert.match(ler('docs/' + p), new RegExp(`<h1[^>]*id="${id}" tabindex="-1"`), p);
});

test('as telas abertas conseguem ler o número da versão publicada', () => {
  for (const nome of ['index.html', 'alertas.html']) {
    const t = ler('docs/' + nome);
    assert.equal((t.match(/const VERSAO='\d{4}-\d\d-\d\d\.\d+'/g) || []).length, 1, nome);
    assert.ok(t.includes(String.raw`/const VERSAO='([^']+)'/`), nome);
  }
});
