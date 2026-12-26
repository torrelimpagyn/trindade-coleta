// Partes de alertas.html e consulta.html que dependem do login: tira a função da página e roda com rede e acesso de mentira.
// Uso: node --test tests/alertas.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ler = c => fs.readFileSync(new URL('../docs/' + c, import.meta.url), 'utf8');
const AL = ler('alertas.html'), CO = ler('consulta.html');
const trecho = (t, ini, fim) => { const a = t.indexOf(ini), b = t.indexOf(fim, a); assert.ok(a >= 0 && b > a, 'trecho não encontrado: ' + ini); return t.slice(a, b); };
const CID = { trindade: 'Trindade', anapolis: 'Anápolis' };

const T0 = Date.now() - 1e6;
function abrirDe(acesso, estado) {   // estado[cidade] = lista de ids, 'rede' ou 'chave'
  const TC = { acesso: () => acesso, pode: (g, c) => !!(g.adm || g.c[c]), abrir: async e => { if (e.falha) throw Object.assign(new Error('x'), { name: 'OperationError' }); return e.d; } };
  const baixa = async arq => { const c = arq.split('/')[1], v = estado[c]; if (v === 'rede') throw new Error('sem arquivo'); return v === 'chave' ? { falha: 1 } : { d: { t: v.t || 1, at: '10:00', ids: v } }; };
  const decodifica = d => d.ids.map(id => ({ id, ms: T0 + id }));
  return new Function('TC', 'baixa', 'decodifica', 'CID', 'ARQ', 'DADOS', trecho(AL, 'let ULT_IV', 'async function baixa') + trecho(AL, 'const BONS', 'function senha()') + 'return abrir')(TC, baixa, decodifica, CID, '', null);
}
const ids = d => d._AL.map(a => a.id);

test('cidade que não abre: a página sabe qual foi e mantém os últimos alertas dela', async () => {
  for (const falha of ['rede', 'chave']) {
    const E = { trindade: [1, 3], anapolis: [2] }, abrir = abrirDe({ sb: 1, c: { trindade: 1, anapolis: 1 } }, E);
    let d = await abrir(); assert.deepEqual(ids(d), [1, 2, 3]); assert.deepEqual(d._FALTA, []);
    E.anapolis = falha; E.trindade = [1, 3, 4];
    d = await abrir(); assert.deepEqual(ids(d), [1, 2, 3, 4], falha); assert.deepEqual(d._FALTA, ['Anápolis']);
    E.anapolis = [5];
    d = await abrir(); assert.deepEqual(ids(d), [1, 3, 4, 5]); assert.deepEqual(d._FALTA, []);
  }
});

test('cidade tirada no meio da carga e alerta com mais de 30 horas não voltam pelos dados guardados', async () => {
  const g = { sb: 1, c: { trindade: 1, anapolis: 1 } }, E = { trindade: [1], anapolis: [2, -40 * 3600e3] }, abrir = abrirDe(g, E);
  await abrir(); E.anapolis = 'rede'; assert.deepEqual(ids(await abrir()), [2, 1].sort());
  const p = abrir(); delete g.c.anapolis; const d = await p; assert.deepEqual(ids(d), [1]); assert.deepEqual(d._FALTA, []);
});

test('nenhuma cidade respondeu: a fila que já estava na tela continua, com aviso', async () => {
  const roda = async (DADOS, erro) => {
    const feito = [], el = { classList: { toggle() {} }, toggleAttribute() {}, removeAttribute() {}, set innerHTML(v) { feito.push('troca a lista'); }, textContent: '' };
    await new Function('DADOS', 'AL', 'abrir', 'senha', 'VE', '$', 'tela', 'cab', 'avisos', 'render', 'TC', 'location', 'ULT_PLAN', 'PLAN_OK', trecho(AL, 'async function carregar()', "$('go').onclick") + 'return carregar()')(
      DADOS, [], async () => { throw erro; }, () => ({}), true, () => el, () => {}, () => feito.push('cab'), () => feito.push('avisos'), () => {}, {}, {}, 1, true);
    return feito;
  };
  const D = {}; assert.deepEqual(await roda(D, new Error('sem arquivo')), ['cab', 'avisos']); assert.deepEqual(D._FALTA, ['todas as cidades']);
  assert.deepEqual(await roda(null, new Error('sem arquivo')), ['troca a lista']);
});

test('cidade que nunca abriu aparece como faltando; nenhuma aberta continua sendo erro', async () => {
  const d = await abrirDe({ adm: 1, sb: 1, c: {} }, { trindade: [1], anapolis: 'chave', _outras: 'rede' })();
  assert.deepEqual(ids(d), [1]); assert.deepEqual(d._FALTA, ['Anápolis', 'Outras operações']);
  await assert.rejects(abrirDe({ sb: 1, c: { trindade: 1 } }, { trindade: 'chave' })(), { name: 'OperationError' });
  await assert.rejects(abrirDe({ sb: 1, c: { trindade: 1 } }, { trindade: 'rede' })(), { name: 'Error' });
});

test('a falta de uma cidade aparece no aviso da fila e na planilha', () => {
  assert.match(trecho(AL, 'function avisos()', 'function cab()'), /if\(faltam\(\)\)a\.push/);
  assert.match(trecho(AL, "$('pOk').onclick", 'function planilha('), /if\(faltam\(\)\)poe/);
});

test('planilha do turno: o login limitado só recebe linhas das cidades dele', () => {
  const minhas = acesso => new Function('TC', 'CID', trecho(AL, 'const minhasLinhas', '\n') + '\nreturn minhasLinhas')({ acesso: () => acesso, pode: (g, c) => !!(g.adm || g.c[c]) }, CID);
  const L = ['Trindade', 'Anápolis', 'Outras operações', ''].map(cid => ({ cid }));
  assert.deepEqual(minhas({ sb: 1, c: { trindade: 1 } })(L).map(l => l.cid), ['Trindade']);
  assert.deepEqual(minhas({ sb: 1, c: { anapolis: 1, _outras: 1 } })(L).map(l => l.cid), ['Anápolis', 'Outras operações', '']);
  assert.deepEqual(minhas(null)(L), []);   // o acesso acabou com a janela aberta
  for (const g of [{ m: 'x', adm: 1 }, { sb: 1, adm: 1, c: {} }]) assert.equal(minhas(g)(L).length, 4);
});

test('a tela de alertas tenta de novo mesmo quando a primeira carga falhou', () => {
  const l = AL.split('\n').find(x => x.includes('carregar()},60000)')); assert.ok(l);
  const roda = (DADOS, senha, VE) => { let n = 0; new Function('setInterval', 'aberto', 'document', 'DADOS', 'senha', 'VE', 'carregar', l)((f) => f(), () => false, { hidden: false }, DADOS, () => senha, VE, () => { n++; }); return n; };
  assert.equal(roda({}, {}, true), 1); assert.equal(roda(null, {}, true), 1); assert.equal(roda({}, null, true), 1);
  assert.equal(roda(null, null, true), 0); assert.equal(roda(null, {}, false), 0);
});

test('consulta de endereço confirma o login antes de abrir a última coleta e vigia mudanças', async () => {
  const roda = async (antes, depois, r, trava) => {
    let g = antes; const feito = [];
    const TC = { acesso: () => g, pode: (a, c) => !!(a.adm || a.c[c]), revalidar: async () => { feito.push('confirma'); if (trava) return new Promise(() => {}); g = depois; return r; }, abrir: async () => { feito.push('abre'); return { ruas: [1], at: '10:00' }; } };
    const f = new Function('TC', 'CX', 'RAW', 'PRE', 'fetch', 'location', 'setTimeout', 'let ULT=null,ULT_AT="",ULT_ERR="",DD=null;' + trecho(CO, 'async function carregarUlt()', 'function decodeGrid') + 'return carregarUlt().then(()=>({ULT,ULT_ERR}))');
    return { ...await f(TC, { s: 'jatai' }, 'x', '', async () => ({ ok: true, json: async () => ({}) }), { reload: () => feito.push('recarrega') }, (f, ms) => { assert.ok(ms <= 3000); setImmediate(() => setImmediate(f)); }), feito };
  };
  const g = { sb: 1, c: { jatai: 1 } };
  assert.deepEqual((await roda(null, g, 'ok')).feito, ['confirma', 'recarrega']);          // 25 horas sem confirmar: recarrega antes de a pessoa digitar
  assert.deepEqual(await roda(g, g, 'ok'), { ULT: [1], ULT_ERR: '', feito: ['confirma', 'abre'] });
  assert.deepEqual(await roda(g, g, '', true), { ULT: [1], ULT_ERR: '', feito: ['confirma', 'abre'] });          // serviço mudo: espera no máximo 3 segundos
  assert.deepEqual(await roda(g, null, 'inativo'), { ULT: null, ULT_ERR: 'senha', feito: ['confirma'] });         // bloqueado
  assert.deepEqual(await roda(g, g, 'offline'), { ULT: [1], ULT_ERR: '', feito: ['confirma', 'abre'] });          // serviço fora do ar
  assert.match(CO, /TC\.vigiar\(\(\) => location\.reload\(\)\)/);
});
