// Endereços das telas do index.html: do endereço para a tela, da tela para o endereço e o caminho de volta.
// Roda as funções puras do próprio index.html (entre PURAS-INI e PURAS-FIM); as cidades do acesso são escolhidas em cada teste.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const html = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
const P = vm.runInNewContext('const META=95,m24=m=>m,mins=()=>null,nv=v=>v,nf=String;' + /\/\*PURAS-INI\*\/([\s\S]+)\/\*PURAS-FIM\*\//.exec(html)[1]
  + ';({enderecoDe,destinoDe,telaPadrao,paiDe,nomeDestino,passosAte,deveAtualizar,limpaIdx})', { URLSearchParams });
const igual = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);

const HOJE = '2026-12-24';
const varias = { cidades: ['trindade', 'jatai', 'caldas'], hist: true, rotas: true, hoje: HOJE };
const uma = { ...varias, cidades: ['jatai'] };
const semHist = { ...varias, hist: false };
const semRotas = { ...varias, rotas: false };
const vai = (busca, ac = varias) => P.destinoDe(busca, ac);

test('cada tela tem um endereço e o endereço devolve a mesma tela', () => {
  const pares = [
    [{ tela: 'rotas' }, 'index.html?v=rotas'],
    [{ tela: 'cidades' }, 'index.html?c=todas'],
    [{ tela: 'cidade', c: 'jatai' }, 'index.html?c=jatai'],
    [{ tela: 'cidade', c: 'jatai', t: 'NOTURNO' }, 'index.html?c=jatai&t=NOTURNO'],
    [{ tela: 'rota', c: 'jatai', r: '3004' }, 'index.html?c=jatai&r=3004'],
    [{ tela: 'rota', c: 'jatai', r: '3004', d: '2026-12-23' }, 'index.html?c=jatai&r=3004&d=2026-12-23'],
    [{ tela: 'historico' }, 'index.html?v=hist'],
    [{ tela: 'historico', c: 'jatai' }, 'index.html?v=hist&c=jatai'],
    [{ tela: 'historico', c: 'jatai', d: '2026-12-23' }, 'index.html?v=hist&c=jatai&d=2026-12-23'],
    [{ tela: 'historico', d: '2026-12-23' }, 'index.html?v=hist&d=2026-12-23'],
  ];
  for (const [d, url] of pares) {
    assert.equal(P.enderecoDe(d), url);
    igual(vai(url.split('?')[1]), d, url);
  }
});

test('número de rota com espaço, barra ou sinal vai e volta inteiro, e nunca sai cru no endereço', () => {
  for (const r of ['RD 12/3', 'A&B=1', '12+4', '"<b>', 'São João']) {
    const url = P.enderecoDe({ tela: 'rota', c: 'jatai', r });
    assert.doesNotMatch(url, /[<>" ]/);
    igual(vai(url.split('?')[1]), { tela: 'rota', c: 'jatai', r });
  }
});

test('sem tela no endereço abre a tela padrão do acesso', () => {
  igual(vai(''), { tela: 'rotas' });
  igual(vai('', semRotas), { tela: 'cidades' });   // a lista de rotas não carregou: o site abre como antes
  igual(vai('', { ...uma, rotas: false }), { tela: 'cidade', c: 'jatai' });
});

test('login de uma cidade só: Cidades é a cidade dele', () => {
  igual(vai('c=todas', uma), { tela: 'cidade', c: 'jatai' });
  igual(vai('', uma), { tela: 'rotas' });
  igual(vai('v=rotas', uma), { tela: 'rotas' });
});

test('cidade fora do acesso, ou que não existe, cai na tela padrão sem erro, em qualquer tela', () => {
  for (const c of ['caldas', 'cidade-que-nao-existe', '..%2F', 'Jatai', '%3Cb%3E']) {
    for (const u of [`c=${c}`, `c=${c}&t=NOTURNO`, `c=${c}&r=3004`, `c=${c}&r=3004&d=2026-12-23`, `v=hist&c=${c}`, `v=hist&c=${c}&d=2026-12-23`]) igual(vai(u, uma), { tela: 'rotas' }, u);
  }
  igual(vai('c=caldas', { ...uma, rotas: false }), { tela: 'cidade', c: 'jatai' });
});

test('acesso sem o Histórico: o endereço dele cai na tela padrão, e a rota de um dia fechado fica na cidade', () => {
  igual(vai('v=hist', semHist), { tela: 'rotas' });
  igual(vai('v=hist&c=jatai&d=2026-12-23', semHist), { tela: 'rotas' });
  igual(vai('c=jatai&r=3004&d=2026-12-23', semHist), { tela: 'cidade', c: 'jatai' });
  igual(vai('c=jatai&r=3004', semHist), { tela: 'rota', c: 'jatai', r: '3004' });
});

test('dia que não existe, do futuro ou mal escrito é ignorado no Histórico e leva a rota para lá, nunca para a de hoje; turno só aceita letras maiúsculas', () => {
  for (const d of ['2026-02-30', '2026-13-01', '2026-12-25', '24/12/2026', '../x', '2026-12-3']) {
    igual(vai('v=hist&c=jatai&d=' + encodeURIComponent(d)), { tela: 'historico', c: 'jatai' }, d);
    igual(vai('c=jatai&r=3004&d=' + encodeURIComponent(d)), { tela: 'historico', c: 'jatai' }, d);
  }
  igual(vai('v=hist&d=' + HOJE), { tela: 'historico', d: HOJE });
  igual(vai('c=jatai&r=3004&d=' + HOJE), { tela: 'rota', c: 'jatai', r: '3004' });   // a rota de hoje é a que está ao vivo
  for (const t of ['noturno', 'N O', '<b>', '1', 'ABCDEFGHIJKLMNOP']) igual(vai('c=jatai&t=' + encodeURIComponent(t)), { tela: 'cidade', c: 'jatai' }, t);
  igual(vai('c=jatai&d=2026-12-23'), { tela: 'cidade', c: 'jatai' });   // a cidade é sempre a de hoje
});

test('a setinha de quem abriu direto pelo endereço: rota leva para a cidade dela, ou para o Histórico naquele dia', () => {
  igual(P.paiDe({ tela: 'rota', c: 'jatai', r: '3004' }, varias), { tela: 'cidade', c: 'jatai' });
  igual(P.paiDe({ tela: 'rota', c: 'jatai', r: '3004' }, varias, 'NOTURNO'), { tela: 'cidade', c: 'jatai', t: 'NOTURNO' });
  igual(P.paiDe({ tela: 'rota', c: 'jatai', r: '3004', d: '2026-12-23' }, varias), { tela: 'historico', c: 'jatai', d: '2026-12-23' });
  igual(P.paiDe({ tela: 'cidade', c: 'jatai' }, varias), { tela: 'cidades' });
  igual(P.paiDe({ tela: 'cidade', c: 'jatai' }, uma), null);
  for (const tela of ['rotas', 'cidades', 'historico']) assert.equal(P.paiDe({ tela }, varias), null);
});

test('o texto da setinha diz para onde ela vai', () => {
  assert.equal(P.nomeDestino({ tela: 'rotas' }), 'Todas as rotas');
  assert.equal(P.nomeDestino({ tela: 'cidades' }), 'Todas as cidades');
  assert.equal(P.nomeDestino({ tela: 'cidade', c: 'jatai' }, 'Jataí'), 'Jataí');
  assert.equal(P.nomeDestino({ tela: 'historico', c: 'jatai' }, 'Jataí'), 'Histórico');
  assert.equal(P.nomeDestino({ tela: 'rota', c: 'jatai', r: '3004' }, 'Jataí'), 'Rota 3004');
});

test('menu: volta até a tela que já está no caminho em vez de repetir a entrada', () => {
  const pilha = ['index.html?v=rotas', 'index.html?c=jatai&t=NOTURNO', 'index.html?v=hist&c=jatai'];
  assert.equal(P.passosAte(pilha, { tela: 'rotas' }, varias), 3);
  assert.equal(P.passosAte(pilha, { tela: 'historico' }, varias), 1);
  assert.equal(P.passosAte(pilha, { tela: 'cidade', c: 'jatai' }, varias), 2);
  assert.equal(P.passosAte(pilha, { tela: 'cidade', c: 'caldas' }, varias), 0);
  assert.equal(P.passosAte(pilha, { tela: 'cidades' }, varias), 0);
  assert.equal(P.passosAte([], { tela: 'rotas' }, varias), 0);
});

test('o relógio de 2 minutos roda com a rota de hoje aberta; não roda com o relatório, em dia fechado nem no Histórico', () => {
  const ok = { acesso: true, dia: null, hist: false, rel: false };
  assert.equal(P.deveAtualizar(ok), true);
  assert.equal(P.deveAtualizar({ ...ok, mapa: true }), true);
  for (const k of ['rel', 'hist']) assert.equal(P.deveAtualizar({ ...ok, [k]: true }), false, k);
  assert.equal(P.deveAtualizar({ ...ok, dia: '2026-12-23' }), false);
  assert.equal(P.deveAtualizar({ ...ok, acesso: false }), false);
});

test('índice do histórico: só dias e números; o resto não entra', () => {
  const x = '"><img src=x onerror=alert(1)>';
  igual(P.limpaIdx({ '2026-12-22': { s: 'final', m: x, n: '9', i: 1, nf: 3 }, '2026-12-21': { s: 'final', m: 97, n: 11 }, '2026-12-20': { s: 'parcial', m: null }, '2026-12-19': 'final', [x]: { s: 'final', m: 90 }, '2026-12-18': null }),
    { '2026-12-22': { s: 'final', m: null, n: null, i: 1, nf: 3 }, '2026-12-21': { s: 'final', m: 97, n: 11 }, '2026-12-20': { s: 'parcial', m: null }, '2026-12-19': 'final', '2026-12-18': null });
  igual([P.limpaIdx(undefined), P.limpaIdx([]), P.limpaIdx('x')], [{}, {}, {}]);
});
