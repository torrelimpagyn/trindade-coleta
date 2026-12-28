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
  const h = ler('docs/' + p), a = h.indexOf('<script src="supabase-config.js?v=1"></script>'), b = h.indexOf('<script src="acesso.js?v=4"></script>');
  assert.ok(a > 0 && b > a, 'supabase-config.js antes de acesso.js');
  assert.ok(regra(h)['connect-src'].includes(SB.url), 'connect-src');
  assert.ok(!/acesso\.js\?v=[123]"/.test(h));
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

test('cada item da barra diz de qual tela é, com o nome da permissão, e a página esconde os que o login não tem', () => {
  for (const p of PAGINAS) {
    const itens = [...ler('docs/' + p).matchAll(/<a class="q-nav-item"[^>]*data-tela="([^"]+)"/g)].map(m => m[1]);
    assert.deepEqual(itens, ['rotas', 'cidades', 'hist', 'alertas', 'endereco'], p);
    assert.match(ler('docs/' + ({ 'consulta.html': 'consulta.js', 'config.html': 'config.js' }[p] || p)), /TC\.menu\(\)/, p);
  }
});

test('painel: login sem Rotas, Cidades e Histórico recebe só os botões das telas dele', () => {
  const abre = F => {
    const gi = elementos(); new Function('gi', 'TC', trecho(IX, 'function semPainel()', 'const INDISP=') + 'semPainel()')(gi, { podeFuncao: f => F.includes(f) });
    return [gi('sempT').textContent, gi('sempAl').hidden, gi('sempEn').hidden];
  };
  assert.deepEqual(abre(['alertas']), ['Seu acesso é ao painel de alertas.', false, true]);
  assert.deepEqual(abre(['endereco']), ['Seu acesso é à consulta de endereço.', true, false]);
  assert.deepEqual(abre(['alertas', 'endereco']), ['Seu acesso é aos alertas e à consulta de endereço.', false, false]);
  assert.deepEqual(abre([]), ['Seu login ainda não tem telas liberadas. Procure a Torre de Controle.', true, true]);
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

test('as constantes da troca estão desligadas nas páginas publicadas', () => {
  const a = ler('docs/acesso.js');
  for (const c of ["AVISO_SENHA_GERAL = ''", 'SENHA_GERAL_ENCERRADA = false', 'EMERGENCIA_DIAS = 0']) assert.ok(a.includes('const ' + c + ';'), c);
});

test('painel e Alertas: o aviso da senha geral é a primeira peça da página, no fluxo, e nasce escondido', () => {
  for (const p of ['index.html', 'alertas.html']) {
    const h = ler('docs/' + p), i = h.indexOf('<main class="q-main" id="conteudo" tabindex="-1">'), b = /^<main[^>]*>\s*<div class="q-aviso" id="avisoG" role="status" hidden>/.exec(h.slice(i));
    assert.ok(b, p); assert.match(h, /TC\.avisoGeral\(\)/, p);
    assert.ok(!/#avisoG[^{]*\{/.test(h), p + ': sem CSS próprio');
    assert.match(h, /<span class="q-ajuda" id="usrA">Quem usa a senha geral deixa em branco\.<\/span>/, p);
    assert.match(h, /if\(TC\.geralEncerrada\)/, p);
  }
});

// Trechos das páginas com elementos de mentira: a faixa do alto e o foco na entrada.
const trecho = (t, ini, fim) => { const a = t.indexOf(ini), b = t.indexOf(fim, a); assert.ok(a >= 0 && b > a, 'trecho não encontrado: ' + ini); return t.slice(a, b); };
const elementos = () => {
  const el = {};
  return id => (el[id] ||= { hidden: id === 'avisoG', value: '', textContent: '', marcado: false, classList: { add() {}, remove() {}, toggle() {} }, focus() { this.foco = true; }, setAttribute(k) { if (k === 'aria-invalid') this.marcado = true; }, removeAttribute() {}, querySelector: () => null });
};
const faixa = gi => [gi('avisoG').hidden, gi('avisoGT').textContent];
const IX = ler('docs/index.html'), AL = ler('docs/alertas.html');
const ENTRADA = trecho(IX, 'function avisa(t)', 'function tela(t)') + trecho(IX, 'function erroEnt(', 'LARGO.addEventListener');
const TEXTO = 'A senha geral deixa de funcionar em 01/02.';

test('painel: a faixa aparece com texto, some sem ele e não fica sobre a tela de entrada', () => {
  const gi = elementos(), telas = [];
  const f = new Function('gi', 'document', 'esquecer', 'fechaMapa', 'tela', 'D', ENTRADA + 'return {avisa,trancar}')(gi, { getElementById: gi }, () => {}, () => {}, t => telas.push(t), {});
  f.avisa(TEXTO); assert.deepEqual(faixa(gi), [false, TEXTO]);
  f.avisa(''); assert.deepEqual(faixa(gi), [true, '']);
  f.avisa(TEXTO); f.trancar('Usuário ou senha incorretos.'); assert.deepEqual(faixa(gi), [true, '']); assert.deepEqual(telas, ['lock']);
});

test('painel: ao abrir, a faixa traz o aviso da senha geral; no login sem o Histórico, o recado de quem pediu um dia fechado', async () => {
  const abre = async (busca, hist, geral) => {
    const gi = elementos();
    await new Function('gi', 'TC', 'senha', 'SOAL', 'inclui', 'history', 'location', 'enderecoDe', 'nomeDestino', 'fechaMapa', 'tela', 'desenhaTela', 'rola', 'emDiaCom', 'document',
      'let DEST={tela:"rotas"},EST={y:0},SEQ=0,CX=null,DIA=null,TURNO=null,D=null,FALHA=false;const SECAO={rotas:"rotas"};'
      + trecho(IX, 'const semHistorico=', '\n') + '\n' + trecho(IX, 'function mostra(', 'const emDiaCom=') + trecho(IX, 'function avisa(t)', 'function tela(t)') + trecho(IX, 'async function inicia()', 'inicia();TC.vigiar') + 'return inicia()')(
      gi, { avisoGeral: () => geral }, () => ({}), false, () => ({ hist }), { replaceState() {} }, { search: busca }, () => 'index.html?v=rotas', () => 'Rotas', () => null, () => {}, () => {}, () => {}, () => true, {});
    return faixa(gi);
  };
  assert.deepEqual(await abre('?v=rotas', true, TEXTO), [false, TEXTO]);
  assert.deepEqual(await abre('?v=rotas', true, ''), [true, '']);
  for (const u of ['?v=hist', '?c=jatai&r=3004&d=2026-12-23']) assert.deepEqual(await abre(u, false, ''), [false, 'Seu login não inclui o Histórico. Esta tela mostra os dados de hoje.'], u);
  assert.deepEqual(await abre('?v=rotas', false, ''), [true, '']);
  assert.deepEqual(await abre('?v=hist', true, ''), [true, '']);
});

test('Alertas: a carga mostra o aviso da senha geral, esconde sem ele e não o deixa sobre a tela de entrada', async () => {
  const roda = async (geral, recusa) => {
    const $ = elementos(); let g = { m: 'x' }; const durante = [];
    await new Function('$', 'TC', 'senha', 'esquecer', 'tela', 'cab', 'abrir', 'render', 'location', 'const VE=true,TODAS="",ULT_PLAN=1,PLAN_OK=true;let DADOS=null,AL=[];' + trecho(AL, 'const avisa=', "['pw','usr'].forEach") + 'return carregar()')(
      $, { avisoGeral: () => g ? geral : '', revalidar: async () => 'geral' }, () => g, () => { g = null; }, () => {}, () => {},
      async () => { durante.push(...faixa($)); if (recusa) throw Object.assign(new Error('x'), { name: 'OperationError' }); return { _AL: [] }; }, () => {}, {});
    return [durante, faixa($)];
  };
  assert.deepEqual(await roda(TEXTO), [[false, TEXTO], [false, TEXTO]]);
  assert.deepEqual(await roda(''), [[true, ''], [true, '']]);
  assert.deepEqual(await roda(TEXTO, true), [[false, TEXTO], [true, '']]);
});

test('painel e Alertas: quando falta o usuário, o foco vai para o campo dele; senha errada, para o da senha', async () => {
  for (const [p, codigo] of [['index.html', ENTRADA], ['alertas.html', trecho(AL, "$('go').onclick", "['pw','usr'].forEach")]]) for (const usuario of [true, undefined]) {
    const gi = elementos(); gi('pw').value = 'x';
    new Function('gi', '$', 'document', 'TC', 'location', codigo)(gi, gi, { getElementById: gi }, { entrar: async () => { throw Object.assign(new Error('recado'), { usuario }); } }, {});
    await gi('go').onclick();
    assert.equal(gi('err').textContent, 'recado', p);
    assert.deepEqual(['usr', 'pw'].map(i => !!gi(i).foco && gi(i).marcado), [!!usuario, !usuario], p);
  }
});

test('Configurações: o aviso de hoje continua como está', () => {
  assert.ok(ler('docs/config.html').includes('Nesta etapa, crie logins só para quem já usa a senha geral. “Tratar alertas” ainda vale para todas as cidades.'));
});
