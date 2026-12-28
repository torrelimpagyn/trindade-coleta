// Banco dos logins num Postgres de teste, em memória (PGlite). Uso: npm --prefix tests install && node --test tests/sql.test.mjs
import {test, before, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
import {CIDADES, FUNCOES} from '../supabase/functions/coletor/regras.js';

const ler = c => readFileSync(new URL('../supabase/' + c, import.meta.url), 'utf8');
const id = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const A = id(1), B = id(2), C = id(3), D = id(4), S = n => id(100 + n);
let db;

const aplicar = (b, arq) => b.exec('set role dono;\n' + ler(arq) + '\nreset role;');
async function comEsquema1() {
  const b = new PGlite();
  await b.exec(readFileSync(new URL('supabase-minimo.sql', import.meta.url), 'utf8'));
  await aplicar(b, '001_esquema.sql');
  return b;
}
before(async () => { db = await comEsquema1(); await aplicar(db, '002_etapa2.sql'); await aplicar(db, '003_telas.sql'); });
beforeEach(async () => {
  await db.exec(`reset role; truncate privado.perfil, privado.chave, privado.config, privado.auditoria, auth.sessions, auth.users restart identity cascade;`);
  for (const [i, u] of [A, B, C, D].entries()) {
    await db.query('insert into auth.users values ($1, $2)', [u, 'pessoa' + i + '@painel-coleta.invalid']);
    await db.query('insert into auth.sessions values ($1, $2)', [S(i + 1), u]);
  }
});

const um = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
const perfil = (u, usuario, {ativo = true, adm = false, cidades = [], funcoes = []} = {}) =>
  db.query('insert into privado.perfil (id, usuario, nome, ativo, adm, cidades, funcoes) values ($1, $2, $3, $4, $5, $6, $7)', [u, usuario, 'Nome ' + usuario, ativo, adm, cidades, funcoes]);
const entra = async (u, sessao) => {
  await db.query(`select set_config('teste.uid', $1, false), set_config('teste.jwt', $2, false)`, [u, JSON.stringify({sub: u, session_id: sessao})]);
  return um('select public.meu_acesso()');
};
const carga = (muda = {}) => ({
  chaves: [...CIDADES.filter(c => c !== '_outras').map(c => ({cidade: c, funcao: 'painel', senha: muda[c] ?? 'p-' + c})), ...CIDADES.map(c => ({cidade: c, funcao: 'alertas', senha: 'a-' + c}))],
  tratativas: {url: 'https://script.google.com/macros/s/exemplo/exec', chave: 'inventada'}});
const gravar = c => um('select public.coletor_gravar($1::jsonb)', [JSON.stringify(c)]);
const salvar = (autor, alvo, p) => um('select public.adm_salvar($1, $2, $3::jsonb)', [autor, alvo, JSON.stringify(p)]);
const excluir = (autor, alvo) => db.query('select public.adm_excluir($1, $2)', [autor, alvo]);
const ler1 = u => um('select to_jsonb(x) from privado.perfil x where x.id = $1', [u]);
const auditoria = async () => (await db.query('select * from privado.auditoria order by id')).rows;
const recusa = (p, trecho) => assert.rejects(p, e => { assert.match(e.message, trecho); assert.equal(e.code, 'P0001'); return true; });
const MARIA = {usuario: 'maria', nome: 'Maria', adm: false, cidades: ['anapolis'], funcoes: ['painel']};

/* ---------- meu_acesso ---------- */
test('meu_acesso: sem perfil → ok false', async () => assert.deepEqual(await entra(A, S(1)), {ok: false}));
test('meu_acesso: sem ninguém no token → ok false', async () => {
  await db.query(`select set_config('teste.uid', '', false), set_config('teste.jwt', '', false)`);
  assert.deepEqual(await um('select public.meu_acesso()'), {ok: false});
});
test('meu_acesso: inativo → ok false', async () => { await perfil(A, 'ana', {ativo: false, adm: true}); assert.deepEqual(await entra(A, S(1)), {ok: false}); });
test('meu_acesso: sessão apagada → ok false', async () => {
  await perfil(A, 'ana', {adm: true});
  await db.query('delete from auth.sessions where id = $1', [S(1)]);
  assert.deepEqual(await entra(A, S(1)), {ok: false});
});
test('meu_acesso: sessão de outro usuário → ok false', async () => { await perfil(A, 'ana', {adm: true}); assert.deepEqual(await entra(A, S(2)), {ok: false}); });
test('meu_acesso: comum com uma cidade e painel recebe só a chave de painel dela', async () => {
  await gravar(carga()); await perfil(A, 'ana', {cidades: ['anapolis'], funcoes: ['painel']});
  assert.deepEqual(await entra(A, S(1)), {ok: true, usuario: 'ana', nome: 'Nome ana', adm: false, cidades: ['anapolis'], funcoes: ['painel'], chaves: {anapolis: {painel: ['p-anapolis']}}, tratativas: null});
});
test('meu_acesso: com alertas recebe só a chave de alertas; sem tratar, tratativas é null', async () => {
  await gravar(carga()); await perfil(A, 'ana', {cidades: ['anapolis'], funcoes: ['alertas']});
  const r = await entra(A, S(1));
  assert.deepEqual(r.chaves, {anapolis: {alertas: ['a-anapolis']}}); assert.equal(r.tratativas, null);
});
test('meu_acesso: administrador recebe as 12 cidades, _outras e todas as funções', async () => {
  await gravar(carga()); await perfil(A, 'ana', {adm: true});
  const r = await entra(A, S(1));
  assert.deepEqual(r.cidades, CIDADES); assert.deepEqual(r.funcoes, FUNCOES);
  assert.deepEqual(Object.keys(r.chaves).sort(), [...CIDADES].sort());
  assert.deepEqual(r.chaves.jatai, {painel: ['p-jatai'], alertas: ['a-jatai']}); assert.deepEqual(r.chaves._outras, {alertas: ['a-_outras']});
  assert.deepEqual(r.tratativas, carga().tratativas);
});
test('meu_acesso: a chave anterior aparece depois de uma troca', async () => {
  await gravar(carga()); await gravar(carga({anapolis: 'nova'})); await perfil(A, 'ana', {cidades: ['anapolis'], funcoes: ['painel']});
  assert.deepEqual((await entra(A, S(1))).chaves, {anapolis: {painel: ['nova', 'p-anapolis']}});
});
test('meu_acesso: comum com _outras e alertas recebe só _outras.alertas', async () => {
  await gravar(carga()); await perfil(A, 'ana', {cidades: ['_outras'], funcoes: ['alertas']});
  assert.deepEqual((await entra(A, S(1))).chaves, {_outras: {alertas: ['a-_outras']}});
});
test('meu_acesso: antes do primeiro envio da coleta, chaves vazio e tratativas null', async () => {
  await perfil(A, 'ana', {adm: true}); const r = await entra(A, S(1));
  assert.deepEqual([r.ok, r.chaves, r.tratativas], [true, {}, null]);
});
test('meu_acesso: só hist recebe a chave de painel; só tratar recebe a de alertas e as tratativas', async () => {
  await gravar(carga()); await perfil(A, 'ana', {cidades: ['anapolis'], funcoes: ['hist']}); await perfil(B, 'bia', {cidades: ['anapolis'], funcoes: ['tratar']});
  const h = await entra(A, S(1)), t = await entra(B, S(2));
  assert.deepEqual([h.chaves, h.tratativas], [{anapolis: {painel: ['p-anapolis']}}, null]);
  assert.deepEqual([t.chaves, t.tratativas], [{anapolis: {alertas: ['a-anapolis']}}, carga().tratativas]);
});

/* ---------- coletor_gravar ---------- */
test('coletor_gravar: primeira carga devolve 25; repetir devolve 0 e não mexe em anterior', async () => {
  assert.equal(await gravar(carga()), 25); assert.equal(await gravar(carga()), 0);
  assert.equal(await um('select count(*)::int from privado.chave where anterior is not null'), 0);
});
const jatai = async () => ({...(await db.query(`select atual, anterior, trocada_em > '2021-01-01' as andou from privado.chave where cidade = 'jatai' and funcao = 'painel'`)).rows[0]});
test('coletor_gravar: trocar uma chave devolve 1; anterior é sempre a penúltima e trocada_em acompanha a troca', async () => {
  await gravar(carga()); assert.equal(await gravar(carga({jatai: 'nova'})), 1);
  assert.deepEqual(await jatai(), {atual: 'nova', anterior: 'p-jatai', andou: true});
  await db.exec(`update privado.chave set trocada_em = '2020-01-01'`);
  await gravar(carga({jatai: 'nova'})); assert.equal((await jatai()).andou, false);
  await gravar(carga({jatai: 'outra'})); assert.deepEqual(await jatai(), {atual: 'outra', anterior: 'nova', andou: true});
});
test('coletor_gravar: cidade, função ou senha fora da regra → erro, e nada é gravado', async () => {
  for (const [ruim, trecho] of [[{cidade: 'goiania', funcao: 'painel', senha: 's'}, /Cidade/], [{funcao: 'painel', senha: 's'}, /Cidade/], [{cidade: 'jatai', funcao: 'hist', senha: 's'}, /Função/],
    [{cidade: '_outras', funcao: 'painel', senha: 's'}, /Função/], [{cidade: 'jatai', funcao: 'painel', senha: ''}, /Senha/], [{cidade: 'jatai', funcao: 'painel'}, /Senha/],
    [{cidade: 'jatai', senha: 's'}, /Função/], [{cidade: 'jatai', funcao: 'painel', senha: {a: 1}}, /Senha/], [{cidade: 'jatai', funcao: 'painel', senha: 5}, /Senha/],
    [{cidade: 'jatai', funcao: 'painel', senha: 's'.repeat(201)}, /Senha/], [{cidade: 'jatai', funcao: 'painel', senha: 's'}, /repetida/]])
    await recusa(gravar({chaves: [...carga().chaves, ruim]}), trecho);
  for (const ruim of [{}, [], {chaves: 'x'}]) await recusa(gravar(ruim), /Carga/);
  assert.equal(await um('select count(*)::int from privado.chave'), 0);
  assert.equal(await gravar({chaves: [{cidade: 'jatai', funcao: 'painel', senha: 's'.repeat(200)}]}), 1);
});
test('coletor_gravar: grava tratativas, e quem tem tratar as recebe', async () => {
  await gravar(carga()); await perfil(A, 'ana', {cidades: ['jatai'], funcoes: ['alertas', 'tratar']});
  assert.deepEqual((await entra(A, S(1))).tratativas, carga().tratativas);
});
test('coletor_gravar: carga sem tratativas não altera config', async () => {
  await gravar(carga()); const {chaves} = carga(); await gravar({chaves});
  assert.equal(await um(`select valor from privado.config where nome = 'tratativas_chave'`), 'inventada');
  await recusa(gravar({chaves, tratativas: {url: 'x'}}), /planilha/); await recusa(gravar({chaves, tratativas: {chave: 'x'}}), /planilha/);
});
test('coletor_gravar: planilha trocada atualiza os dois valores', async () => {
  await gravar(carga()); await gravar({chaves: [], tratativas: {url: 'https://script.google.com/macros/s/outra/exec', chave: 'outra'}});
  assert.deepEqual((await db.query('select valor from privado.config order by nome')).rows.map(r => r.valor), ['outra', 'https://script.google.com/macros/s/outra/exec']);
});

/* ---------- coletor_sincronizar ---------- */
const NORMAIS = CIDADES.filter(c => c !== '_outras');
// Carga nova: v muda todas as chaves de uma vez, como numa troca de senha.
const nova = (v = '', mais = {}) => ({chaves: [...NORMAIS.map(c => ({cidade: c, funcao: 'painel', senha: 'p-' + c + v})), ...NORMAIS.map(c => ({cidade: c, funcao: 'hist', senha: 'h-' + c + v})),
  ...CIDADES.map(c => ({cidade: c, funcao: 'alertas', senha: 'a-' + c + v}))], prontas: [], ...mais});
const semHist = (v, mais) => { const c = nova(v, mais); return {...c, chaves: c.chaves.filter(x => x.funcao !== 'hist')}; };
const sincronizar = c => um('select public.coletor_sincronizar($1::jsonb)', [JSON.stringify(c)]);
const lista = async (cidade, funcao) => { const r = (await db.query('select atual, anteriores from privado.chave where cidade = $1 and funcao = $2', [cidade, funcao])).rows[0]; return r && [r.atual, ...r.anteriores]; };

test('coletor_sincronizar: primeira carga devolve 37 e nenhuma cidade com chave anterior; repetir devolve 0; trocada_em só anda na chave trocada', async () => {
  assert.deepEqual(await sincronizar(nova()), {mudaram: 37, com_anterior: []});
  await db.exec(`update privado.chave set trocada_em = '2020-01-01'`);
  assert.deepEqual(await sincronizar(nova()), {mudaram: 0, com_anterior: []});
  assert.equal(await um(`select count(*)::int from privado.chave where trocada_em > '2021-01-01'`), 0);
  const c = nova(); c.chaves.find(x => x.cidade === 'jatai' && x.funcao === 'hist').senha = 'outra';
  assert.deepEqual(await sincronizar(c), {mudaram: 1, com_anterior: ['jatai']});
  assert.deepEqual((await db.query(`select cidade, funcao from privado.chave where trocada_em > '2021-01-01'`)).rows.map(r => ({...r})), [{cidade: 'jatai', funcao: 'hist'}]);
});
test('coletor_sincronizar: duas trocas seguidas mantêm as duas chaves anteriores, a mais nova primeiro', async () => {
  await gravar(carga());
  assert.deepEqual(await sincronizar(nova('-2')), {mudaram: 37, com_anterior: CIDADES});
  assert.equal((await sincronizar(nova('-3'))).mudaram, 37);
  assert.deepEqual(await lista('jatai', 'painel'), ['p-jatai-3', 'p-jatai-2', 'p-jatai']);
  assert.deepEqual(await lista('jatai', 'hist'), ['h-jatai-3', 'h-jatai-2']);
  assert.deepEqual(await lista('_outras', 'alertas'), ['a-_outras-3', 'a-_outras-2', 'a-_outras']);
});
test('coletor_sincronizar: voltar a uma chave anterior não repete nem perde nenhuma', async () => {
  for (const v of ['', '-2', '', '-2', '-3', '']) await sincronizar(nova(v));
  assert.deepEqual(await lista('jatai', 'painel'), ['p-jatai', 'p-jatai-3', 'p-jatai-2']);
});
test('coletor_sincronizar: só a cidade pronta fica sem chaves anteriores', async () => {
  await sincronizar(nova()); await sincronizar(nova('-2'));
  const r = await sincronizar(nova('-2', {prontas: ['_outras', 'jatai', 'jatai']}));
  assert.deepEqual(r, {mudaram: 0, com_anterior: CIDADES.filter(c => !['jatai', '_outras'].includes(c))});
  for (const f of ['painel', 'hist', 'alertas']) assert.equal((await lista('jatai', f)).length, 1, f);
  assert.equal(await um(`select count(*)::int from privado.chave where cidade in ('jatai', '_outras') and anterior is not null`), 0);
  assert.deepEqual(await lista('anapolis', 'painel'), ['p-anapolis-2', 'p-anapolis']);
  assert.deepEqual(await sincronizar(nova('-2', {prontas: CIDADES})), {mudaram: 0, com_anterior: []});
});
test('coletor_sincronizar: prontas com chave atual diferente da enviada não limpa a cidade', async () => {
  await sincronizar(nova()); await sincronizar(nova('-2'));
  for (const funcao of ['painel', 'hist', 'alertas']) {
    const antes = await db.query('select * from privado.chave order by cidade, funcao'), c = nova('-2', {prontas: ['jatai', 'anapolis']});
    c.chaves.find(x => x.cidade === 'jatai' && x.funcao === funcao).senha = 'outra-' + funcao;
    await db.exec('begin');
    try {
      const r = await sincronizar(c);
      assert.equal(r.mudaram, 1); assert.ok(r.com_anterior.includes('jatai')); assert.ok(!r.com_anterior.includes('anapolis'));
      for (const f of ['painel', 'hist', 'alertas']) assert.equal((await lista('jatai', f)).length, f === funcao ? 3 : 2, funcao + '/' + f);
    } finally { await db.exec('rollback'); }
    assert.deepEqual((await db.query('select * from privado.chave order by cidade, funcao')).rows, antes.rows);
  }
});
test('coletor_sincronizar: prontas sem as chaves de painel e de alertas na mesma carga não limpa a cidade', async () => {
  await sincronizar(nova()); await sincronizar(nova('-2'));
  for (const falta of ['painel', 'alertas']) {
    const c = nova('-2', {prontas: ['jatai']});
    c.chaves = c.chaves.filter(x => !(x.cidade === 'jatai' && x.funcao === falta));
    assert.deepEqual(await sincronizar(c), {mudaram: 0, com_anterior: CIDADES}, falta);
  }
  assert.deepEqual(await sincronizar({chaves: [], prontas: CIDADES}), {mudaram: 0, com_anterior: CIDADES});
});
test('coletor_sincronizar: ida e volta terminam sem chave anterior, mesmo sem a chave de hist na carga', async () => {
  await gravar(carga()); await sincronizar(nova('-2')); await sincronizar(nova('-3'));
  assert.deepEqual(await sincronizar(semHist('', {prontas: []})), {mudaram: 25, com_anterior: CIDADES});
  assert.deepEqual(await sincronizar(semHist('', {prontas: CIDADES})), {mudaram: 0, com_anterior: []});
  assert.deepEqual([await lista('jatai', 'painel'), await lista('jatai', 'hist')], [['p-jatai'], ['h-jatai-3']]);
});
test('coletor_sincronizar: carga fora da regra → erro, e nada é gravado', async () => {
  for (const [ruim, trecho] of [[{cidade: 'goiania', funcao: 'painel', senha: 's'}, /Cidade/], [{funcao: 'painel', senha: 's'}, /Cidade/], [null, /Cidade/], [{cidade: 'jatai', funcao: 'tratar', senha: 's'}, /Função/],
    [{cidade: 'jatai', senha: 's'}, /Função/], [{cidade: '_outras', funcao: 'painel', senha: 's'}, /Função/], [{cidade: '_outras', funcao: 'hist', senha: 's'}, /Função/],
    [{cidade: 'jatai', funcao: 'hist', senha: ''}, /Senha/], [{cidade: 'jatai', funcao: 'hist'}, /Senha/], [{cidade: 'jatai', funcao: 'hist', senha: 5}, /Senha/],
    [{cidade: 'jatai', funcao: 'hist', senha: 's'.repeat(201)}, /Senha/], [{cidade: 'jatai', funcao: 'hist', senha: 's'}, /repetida/]])
    await recusa(sincronizar(nova('', {chaves: [...nova().chaves, ruim]})), trecho);
  for (const ruim of [{prontas: []}, [], {chaves: 'x', prontas: []}]) await recusa(sincronizar(ruim), /Carga/);
  for (const prontas of [undefined, null, 'jatai', {}, ['goiania'], [null], [5]]) await recusa(sincronizar(nova('', {prontas})), /prontas/);
  await recusa(sincronizar(nova('', {tratativas: {url: 'x'}})), /planilha/); await recusa(sincronizar(nova('', {tratativas: {chave: 'x'}})), /planilha/);
  assert.equal(await um('select count(*)::int from privado.chave'), 0); assert.equal(await um('select count(*)::int from privado.config'), 0);
});
test('coletor_sincronizar: tratativas entra, troca e fica como está quando não vem', async () => {
  const valores = async () => (await db.query('select valor from privado.config order by nome')).rows.map(r => r.valor), t = {url: 'https://script.google.com/macros/s/outra/exec', chave: 'outra'};
  await sincronizar(nova('', {tratativas: carga().tratativas})); assert.deepEqual(await valores(), ['inventada', carga().tratativas.url]);
  await sincronizar(nova('', {tratativas: t})); await sincronizar(nova()); await sincronizar(nova('', {tratativas: null}));
  assert.deepEqual(await valores(), [t.chave, t.url]);
});
test('coletor_gravar continua valendo, e a troca feita por ele também guarda todas as anteriores', async () => {
  assert.equal(await gravar(carga()), 25); assert.equal(await gravar(carga({jatai: 'nova'})), 1); assert.equal(await gravar(carga({jatai: 'outra'})), 1);
  assert.deepEqual(await lista('jatai', 'painel'), ['outra', 'nova', 'p-jatai']); assert.deepEqual(await lista('anapolis', 'painel'), ['p-anapolis']);
  await sincronizar(nova()); assert.deepEqual(await lista('jatai', 'painel'), ['p-jatai', 'outra', 'nova']);
  await gravar(carga()); assert.deepEqual(await lista('jatai', 'hist'), ['h-jatai']);
});

/* ---------- meu_acesso com a chave do histórico ---------- */
test('meu_acesso: hist só chega a quem tem a função, e só nas cidades da pessoa', async () => {
  await sincronizar(nova()); const veio = {};
  for (const [f, funcoes] of Object.entries({painel: ['painel'], hist: ['painel', 'hist'], alertas: ['alertas'], tratar: ['alertas', 'tratar'], nada: []})) {
    await db.exec('truncate privado.perfil'); await perfil(A, 'ana', {cidades: ['jatai', '_outras'], funcoes});
    veio[f] = (await entra(A, S(1))).chaves;
  }
  const a = {alertas: ['a-jatai']}, _outras = {alertas: ['a-_outras']};
  assert.deepEqual(veio, {painel: {jatai: {painel: ['p-jatai']}}, hist: {jatai: {painel: ['p-jatai'], hist: ['h-jatai']}}, alertas: {jatai: a, _outras}, tratar: {jatai: a, _outras}, nada: {}});
});
test('meu_acesso: sem cidade ou bloqueado não recebe nada; administrador recebe tudo', async () => {
  await sincronizar(nova());
  await perfil(A, 'ana', {funcoes: FUNCOES}); await perfil(B, 'bia', {cidades: CIDADES, funcoes: FUNCOES, ativo: false}); await perfil(C, 'caio', {adm: true});
  assert.deepEqual((await entra(A, S(1))).chaves, {}); assert.deepEqual(await entra(B, S(2)), {ok: false});
  const r = await entra(C, S(3));
  assert.deepEqual(Object.keys(r.chaves).sort(), [...CIDADES].sort());
  assert.deepEqual([r.chaves.jatai, r.chaves._outras], [{painel: ['p-jatai'], hist: ['h-jatai'], alertas: ['a-jatai']}, {alertas: ['a-_outras']}]);
});
test('meu_acesso: entrega a chave atual e depois todas as anteriores, até a cidade ficar pronta', async () => {
  for (const v of ['', '-2', '-3']) await sincronizar(nova(v));
  await perfil(A, 'ana', {cidades: ['jatai'], funcoes: ['painel', 'hist', 'alertas']});
  const tres = l => [`${l}-jatai-3`, `${l}-jatai-2`, `${l}-jatai`];
  assert.deepEqual((await entra(A, S(1))).chaves, {jatai: {painel: tres('p'), hist: tres('h'), alertas: tres('a')}});
  await sincronizar(nova('-3', {prontas: ['jatai']}));
  assert.deepEqual((await entra(A, S(1))).chaves, {jatai: {painel: ['p-jatai-3'], hist: ['h-jatai-3'], alertas: ['a-jatai-3']}});
});

/* ---------- 003: uma permissão por tela ---------- */
test('003_telas.sql: quem já usa continua com as mesmas telas; o resto não muda; de novo, é recusado inteiro', async () => {
  const principal = db; db = await comEsquema1();
  try {
    await aplicar(db, '002_etapa2.sql');
    const casos = [['ana', {adm: true}, []], ['bia', {cidades: ['jatai'], funcoes: ['painel', 'hist', 'alertas', 'tratar']}, ['painel', 'rotas', 'cidades', 'hist', 'alertas', 'tratar', 'endereco']],
      ['caio', {cidades: ['jatai', '_outras'], funcoes: ['alertas'], ativo: false}, ['alertas', 'endereco']], ['davi', {cidades: ['jatai'], funcoes: ['painel']}, ['painel', 'rotas', 'cidades', 'endereco']]];
    for (const [i, u] of [A, B, C, D].entries()) {
      await db.query('insert into auth.users values ($1, $2)', [u, 'pessoa' + i + '@painel-coleta.invalid']); await db.query('insert into auth.sessions values ($1, $2)', [S(i + 1), u]);
      await perfil(u, casos[i][0], casos[i][1]);
    }
    await gravar(carga()); await sincronizar(nova());
    const foto = async () => { const r = {}; for (const t of ['perfil', 'chave', 'config', 'auditoria']) r[t] = (await db.query(`select to_jsonb(x) - 'funcoes' - 'alterado_em' as x from privado.${t} x order by x::text`)).rows; return r; };
    const semTelas = async () => { const L = []; for (const [i, u] of [A, B, C, D].entries()) { const {funcoes, ...r} = await entra(u, S(i + 1)); L.push(r); } return L; };
    const antes = await foto(), entrega = await semTelas();
    await aplicar(db, '003_telas.sql');
    assert.deepEqual(await foto(), antes); assert.deepEqual(await semTelas(), entrega);   // as mesmas cidades e as mesmas chaves
    for (const [i, u] of [A, B, C, D].entries()) assert.deepEqual((await ler1(u)).funcoes, casos[i][2], casos[i][0]);
    assert.deepEqual((await entra(A, S(1))).funcoes, FUNCOES);
    // depois de aplicado, uma tela tirada não volta: rodar outra vez é recusado e nada muda
    await salvar(A, B, {funcoes: ['hist']}); const depois = [await foto(), (await ler1(B)).funcoes];
    await assert.rejects(aplicar(db, '003_telas.sql'), /já foi aplicado/); await db.exec('rollback; reset role;');
    assert.deepEqual([await foto(), (await ler1(B)).funcoes], depois); assert.deepEqual(depois[1], ['hist']);
  } finally { await db.close(); db = principal; }
});
test('adm_salvar: aceita as telas novas, na ordem da lista', async () => {
  await perfil(A, 'ana', {adm: true});
  assert.deepEqual((await salvar(A, B, {...MARIA, funcoes: ['endereco', 'cidades', 'painel']})).funcoes, ['painel', 'cidades', 'endereco']);
});

/* ---------- 002 por cima do 001 com dados ---------- */
test('002_etapa2.sql: aplicado por cima do 001 em uso, mantém tudo e copia a chave anterior; de novo, é recusado inteiro', async () => {
  const principal = db; db = await comEsquema1();
  try {
    for (const [i, u] of [A, B, C].entries()) {
      await db.query('insert into auth.users values ($1, $2)', [u, 'pessoa' + i + '@painel-coleta.invalid']); await db.query('insert into auth.sessions values ($1, $2)', [S(i + 1), u]);
    }
    await perfil(A, 'ana', {adm: true}); await perfil(C, 'caio', {cidades: ['jatai'], funcoes: ['painel', 'hist']}); await salvar(A, B, {...MARIA, cidades: ['jatai', '_outras'], funcoes: ['alertas']});
    await gravar(carga()); await gravar(carga({jatai: 'nova'}));
    const foto = async () => { const r = {}; for (const t of ['perfil', 'chave', 'config', 'auditoria']) r[t] = (await db.query(`select to_jsonb(x) - 'anteriores' as x from privado.${t} x order by x::text`)).rows; return r; };
    const acessos = async () => [await entra(A, S(1)), await entra(B, S(2)), await entra(C, S(3))];
    const antes = await foto(), entrega = await acessos();
    await aplicar(db, '002_etapa2.sql');
    assert.deepEqual(await foto(), antes); assert.deepEqual(await acessos(), entrega);
    assert.deepEqual([await lista('jatai', 'painel'), await lista('anapolis', 'painel')], [['nova', 'p-jatai'], ['p-anapolis']]);
    assert.equal(await um('select count(*)::int from privado.chave where cardinality(anteriores) > 0'), 1);
    assert.deepEqual(await sincronizar(nova()), {mudaram: 13, com_anterior: ['jatai']});
    assert.deepEqual(await lista('jatai', 'painel'), ['p-jatai', 'nova']);
    const depois = await foto();
    await assert.rejects(aplicar(db, '002_etapa2.sql'), e => e.code === '42701'); await db.exec('rollback; reset role;');
    assert.deepEqual(await foto(), depois); assert.deepEqual(await lista('jatai', 'painel'), ['p-jatai', 'nova']);
  } finally { await db.close(); db = principal; }
});

/* ---------- adm_salvar ---------- */
test('adm_salvar: cria perfil, devolve o gravado e registra antes e depois', async () => {
  await perfil(A, 'ana', {adm: true});
  const r = await salvar(A, B, MARIA);
  assert.deepEqual([r.id, r.usuario, r.nome, r.ativo, r.adm, r.cidades, r.funcoes], [B, 'maria', 'Maria', true, false, ['anapolis'], ['painel']]);
  await salvar(A, B, {nome: 'Maria S'});
  const [x, y] = await auditoria();
  assert.deepEqual([x.acao, x.autor, x.autor_nome, x.autor_usuario, x.alvo, x.alvo_nome, x.alvo_usuario, x.antes, x.depois.nome], ['criar', A, 'Nome ana', 'ana', B, 'Maria', 'maria', null, 'Maria']);
  assert.deepEqual([y.acao, y.antes.nome, y.depois.nome], ['alterar', 'Maria', 'Maria S']);
});
test('adm_salvar: recusa usuário repetido e nome de usuário inválido', async () => {
  await perfil(A, 'ana', {adm: true}); await perfil(B, 'joao.silva');
  await recusa(salvar(A, C, {...MARIA, usuario: 'joao.silva'}), /Já existe/);
  for (const usuario of ['João Silva', 'ab', '', null, 'Maria', 'maria silva', 'a'.repeat(61), 12345, ['maria']]) await recusa(salvar(A, C, {...MARIA, usuario}), /usuário inválido/);
  assert.equal((await salvar(A, C, {...MARIA, usuario: 'a'.repeat(60)})).usuario, 'a'.repeat(60));
});
test('adm_salvar: nome é texto de 1 a 80 letras', async () => {
  await perfil(A, 'ana', {adm: true}); await perfil(B, 'bia');
  for (const nome of [' ', null, 5, {a: 1}, [], 'x'.repeat(81)]) { await recusa(salvar(A, C, {...MARIA, nome}), /nome/); await recusa(salvar(A, B, {nome}), /nome/); }
  await recusa(salvar(A, C, {usuario: 'maria'}), /nome/);
  assert.equal((await salvar(A, C, {...MARIA, nome: ' ' + 'x'.repeat(80) + ' '})).nome, 'x'.repeat(80));
});
test('adm_salvar: criado só com usuario e nome nasce ativo, comum e sem nenhum acesso', async () => {
  await perfil(A, 'ana', {adm: true}); const r = await salvar(A, B, {usuario: 'maria', nome: 'Maria'});
  assert.deepEqual([r.ativo, r.adm, r.cidades, r.funcoes], [true, false, [], []]);
});
test('adm_salvar: altera cidades e funções; lista vazia tira todas; alterado_em acompanha', async () => {
  await perfil(A, 'ana', {adm: true}); await salvar(A, B, MARIA); await db.exec(`update privado.perfil set alterado_em = '2020-01-01'`);
  const r = await salvar(A, B, {cidades: ['jatai'], funcoes: ['alertas']}); assert.deepEqual([r.cidades, r.funcoes], [['jatai'], ['alertas']]);
  assert.ok((await ler1(B)).alterado_em > '2021'); assert.ok((await ler1(A)).alterado_em < '2021');
  const v = await salvar(A, B, {cidades: [], funcoes: []}); assert.deepEqual([v.cidades, v.funcoes], [[], []]);
});
test('adm_salvar: recusa função, cidade, campo e tipo fora da regra', async () => {
  await perfil(A, 'ana', {adm: true});
  await recusa(salvar(A, B, {...MARIA, funcoes: ['painel', 'adm']}), /Função fora da lista/);
  await recusa(salvar(A, B, {...MARIA, cidades: ['goiania']}), /Cidade fora da lista/);
  await recusa(salvar(A, B, {...MARIA, cidades: [null]}), /Cidade fora da lista/);
  await recusa(salvar(A, B, {...MARIA, cidades: 'anapolis'}), /Cidade fora da lista/);
  await recusa(salvar(A, B, {...MARIA, adm: 'true'}), /adm/);
  await recusa(salvar(A, B, {...MARIA, ativo: null}), /ativo/);
  await recusa(salvar(A, B, {...MARIA, id: C}), /Campo/);
  await recusa(salvar(A, B, []), /inválidos/);
  assert.equal(await um('select count(*)::int from privado.perfil'), 1);
});
test('adm_salvar: autor comum, inativo ou sem perfil → erro', async () => {
  await perfil(A, 'ana', {adm: true}); await perfil(B, 'bia'); await perfil(C, 'caio', {adm: true, ativo: false});
  for (const autor of [B, C, D, null]) await recusa(salvar(autor, B, {adm: true}), /administrador/);
  assert.equal((await ler1(B)).adm, false);
});
test('adm_salvar: ninguém rebaixa nem bloqueia a si mesmo, com ou sem outro administrador', async () => {
  await perfil(A, 'ana', {adm: true});
  await recusa(salvar(A, A, {ativo: false}), /próprio acesso/);   // o último administrador
  await perfil(B, 'bia', {adm: true});
  await recusa(salvar(A, A, {ativo: false}), /próprio acesso/); await recusa(salvar(A, A, {adm: false}), /próprio acesso/);
  assert.equal((await salvar(A, A, {nome: 'Ana'})).nome, 'Ana');
});
test('adm_salvar: com dois administradores, rebaixar um é aceito e o segundo em seguida não', async () => {
  await perfil(A, 'ana', {adm: true}); await perfil(B, 'bia', {adm: true});
  await salvar(A, B, {adm: false});
  await recusa(salvar(B, A, {adm: false}), /administrador/); await recusa(salvar(A, A, {adm: false}), /próprio acesso/);
  assert.equal(await um('select count(*)::int from privado.perfil where adm and ativo'), 1);
});
test('adm_salvar: só {"ativo": false} mantém o resto; a ação registrada acompanha a mudança', async () => {
  await perfil(A, 'ana', {adm: true}); await salvar(A, B, MARIA);
  const antes = await ler1(B), b = await salvar(A, B, {ativo: false});
  assert.deepEqual([b.ativo, b.nome, b.cidades, b.funcoes], [false, antes.nome, antes.cidades, antes.funcoes]);
  await salvar(A, B, {ativo: true}); await salvar(A, B, {ativo: true, nome: 'M'});
  assert.deepEqual((await auditoria()).map(x => x.acao), ['criar', 'bloquear', 'desbloquear', 'alterar']);
});
test('adm_salvar: usuario enviado para perfil que já existe não muda o nome de usuário', async () => {
  await perfil(A, 'ana', {adm: true}); await perfil(B, 'bia');
  assert.equal((await salvar(A, B, {usuario: 'outra', nome: 'Bia'})).usuario, 'bia');
});
test('adm_salvar: alvo sem perfil e sem usuario → não encontrado', async () => {
  await perfil(A, 'ana', {adm: true}); await recusa(salvar(A, B, {ativo: false}), /não encontrado/);
});

/* ---------- demais funções de administração ---------- */
test('adm_excluir: recusa a si mesmo, alvo inexistente e autor comum, inativo ou sem perfil', async () => {
  await perfil(A, 'ana', {adm: true}); await recusa(excluir(A, A), /próprio acesso/);
  await perfil(B, 'bia'); await perfil(C, 'caio', {adm: true, ativo: false}); await recusa(excluir(A, D), /não encontrado/);
  for (const autor of [B, C, D, null]) await recusa(excluir(autor, A), /Só um administrador ativo/);
  assert.equal(await um('select count(*)::int from privado.perfil'), 3);
});
test('adm_excluir: apaga só o perfil do alvo e registra', async () => {
  await perfil(A, 'ana', {adm: true}); await perfil(B, 'bia'); await perfil(C, 'caio'); await excluir(A, B);
  assert.deepEqual((await db.query('select usuario from privado.perfil order by 1')).rows.map(r => r.usuario), ['ana', 'caio']);
  const [x] = await auditoria(); assert.deepEqual([x.acao, x.alvo, x.alvo_nome, x.alvo_usuario, x.antes.usuario, x.depois], ['excluir', B, 'Nome bia', 'bia', 'bia', null]);
});
test('adm_salvar e adm_excluir: a tabela fica travada até o fim da mudança', async () => {   // a espera entre duas conexões está em duas-conexoes.test.mjs
  await perfil(A, 'ana', {adm: true}); await perfil(B, 'bia');
  for (const muda of [() => salvar(A, B, {nome: 'Bia'}), () => excluir(A, B)]) {
    await db.exec('begin');
    try { await muda(); assert.equal(await um(`select count(*)::int from pg_locks where relation = 'privado.perfil'::regclass and mode = 'ShareRowExclusiveLock' and granted`), 1); }
    finally { await db.exec('rollback'); }
  }
});
test('adm_encerrar_sessoes: apaga só as sessões do alvo', async () => {
  await db.query('select public.adm_encerrar_sessoes($1)', [B]);
  assert.deepEqual((await db.query('select user_id from auth.sessions order by 1')).rows.map(r => r.user_id), [A, C, D]);
});
test('adm_checar', async () => {
  await perfil(A, 'ana', {adm: true}); await perfil(B, 'bia', {adm: true, ativo: false}); await perfil(C, 'caio');
  const r = []; for (const u of [A, B, C, D, null]) r.push(await um('select public.adm_checar($1)', [u]));
  assert.deepEqual(r, [true, false, false, false, false]);
});
test('adm_listar: todos os perfis, sem chaves', async () => {
  assert.deepEqual(await um('select public.adm_listar()'), []);
  await gravar(carga()); await perfil(A, 'ana', {adm: true}); await perfil(B, 'bia', {ativo: false});
  const r = await um('select public.adm_listar()');
  assert.deepEqual(r.map(x => x.id), [A, B]);
  assert.deepEqual(Object.keys(r[0]).sort(), ['adm', 'ativo', 'cidades', 'criado_em', 'funcoes', 'id', 'nome', 'usuario']);
});
test('adm_registrar e adm_auditoria: da mais nova para a mais antiga, até o limite', async () => {
  await perfil(A, 'ana', {adm: true}); await perfil(B, 'bia');
  for (const a of ['um', 'dois', 'tres']) await db.query('select public.adm_registrar($1, $2, $3)', [A, B, a]);
  const r = await um('select public.adm_auditoria(2)');
  assert.deepEqual(r.map(x => x.acao), ['tres', 'dois']);
  assert.deepEqual(Object.keys(r[0]).sort(), ['acao', 'alvo_nome', 'alvo_usuario', 'antes', 'autor_nome', 'autor_usuario', 'depois', 'quando']);
  assert.deepEqual([r[0].autor_nome, r[0].autor_usuario, r[0].alvo_nome, r[0].alvo_usuario, r[0].antes, r[0].depois], ['Nome ana', 'ana', 'Nome bia', 'bia', null, null]);
});
test('adm_auditoria: no máximo 1000 linhas', async () => {
  await db.exec(`insert into privado.auditoria (acao) select 'x' from generate_series(1, 1001)`);
  assert.equal((await um('select public.adm_auditoria(5000)')).length, 1000);
});

/* ---------- tabela perfil ---------- */
test('perfil: nasce ativo e comum, não repete usuario e sai junto com o cadastro do Auth', async () => {
  const novo = u => db.query(`insert into privado.perfil (id, usuario, nome) values ($1, 'x', 'X')`, [u]);
  await novo(A); const r = await ler1(A); assert.deepEqual([r.ativo, r.adm, r.cidades, r.funcoes], [true, false, [], []]);
  await assert.rejects(novo(B), e => e.code === '23505');
  await db.query('delete from auth.users where id = $1', [A]); assert.equal(await um('select count(*)::int from privado.perfil'), 0);
});

/* ---------- resgate.sql ---------- */
const BLOCOS = ler('resgate.sql').split(/^-- BLOCO \d.*$/m).slice(1);
const resgate = (n, usuario) => como('dono', BLOCOS[n - 1].replace('nome.do.usuario@', usuario + '@'));
test('resgate.sql: os dois blocos deixam o usuário como administrador ativo', async () => {
  await assert.rejects(resgate(1, 'ninguem'), /não encontrado/); await assert.rejects(resgate(2, 'pessoa0'), /BLOCO 1/);
  await resgate(1, 'pessoa0');
  assert.deepEqual([(await ler1(A)).usuario, await um('select public.adm_checar($1)', [A])], ['pessoa0', true]);
  await db.query('update privado.perfil set ativo = false where id = $1', [A]);
  await resgate(2, 'pessoa0'); assert.equal(await um('select public.adm_checar($1)', [A]), true);
  assert.deepEqual((await auditoria()).map(x => [x.acao, x.autor_nome, x.autor_usuario, x.alvo_usuario]), Array(2).fill(['resgate', 'SQL Editor', null, 'pessoa0']));
});
test('resgate.sql, bloco 1: perfil comum e bloqueado vira administrador ativo', async () => {
  await perfil(A, 'pessoa0', {ativo: false}); await resgate(1, 'pessoa0');
  const r = await ler1(A); assert.deepEqual([r.ativo, r.adm], [true, true]);
});
test('resgate.sql, bloco 1: administrador apagado no Auth e criado de novo com o mesmo e-mail', async () => {
  await perfil(A, 'pessoa0', {adm: true}); await db.query('delete from auth.users where id = $1', [A]);
  await db.query('insert into auth.users values ($1, $2)', [id(5), 'pessoa0@painel-coleta.invalid']); await resgate(1, 'pessoa0');
  assert.equal(await um('select public.adm_checar($1)', [id(5)]), true);
});
test('resgate.sql, bloco 2: recusa quem não é administrador e só mexe no e-mail pedido', async () => {
  await perfil(A, 'pessoa0', {adm: true, ativo: false}); await perfil(B, 'pessoa1', {adm: true, ativo: false}); await perfil(C, 'pessoa2', {ativo: false});
  await assert.rejects(resgate(2, 'pessoa2'), /BLOCO 1/); await resgate(2, 'pessoa0');
  assert.deepEqual((await db.query('select usuario from privado.perfil where ativo')).rows.map(r => r.usuario), ['pessoa0']);
});

/* ---------- permissões ---------- */
const como = async (papel, sql) => { await db.exec('set role ' + papel); try { return await db.query(sql); } finally { await db.exec('reset role'); } };
const negado = (papel, sql) => assert.rejects(como(papel, sql), e => e.code === '42501');
const DE_SERVICO = [`public.coletor_gravar('{}')`, `public.coletor_sincronizar('{}')`, 'public.adm_checar(null)', 'public.adm_listar()', `public.adm_salvar(null, null, '{}')`, 'public.adm_excluir(null, null)',
  `public.adm_registrar(null, null, 'x')`, 'public.adm_auditoria(1)', 'public.adm_encerrar_sessoes(null)'];
test('permissões: cada papel só executa o que é dele', async () => {
  await negado('anon', 'select public.meu_acesso()'); await como('authenticated', 'select public.meu_acesso()');
  for (const f of DE_SERVICO) for (const papel of ['anon', 'authenticated']) await negado(papel, 'select ' + f);
  for (const f of ['public.adm_checar(null)', 'public.adm_listar()', 'public.adm_auditoria(1)', 'public.adm_encerrar_sessoes(null)']) await como('service_role', 'select ' + f);
});
test('permissões: o mapa completo', async () => {
  const PAPEIS = ['anon', 'authenticated', 'service_role'];
  const f = (await db.query(`select p.pronamespace::regnamespace || '.' || p.proname || ' ' || r as f from pg_proc p, unnest($1::text[]) r
    where p.pronamespace in ('public'::regnamespace, 'privado'::regnamespace) and has_function_privilege(r, p.oid, 'execute')`, [PAPEIS])).rows.map(r => r.f);
  assert.deepEqual(f.sort(), ['public.meu_acesso authenticated', ...DE_SERVICO.map(x => x.split('(')[0] + ' service_role')].sort());
  for (const papel of PAPEIS) {
    assert.equal(await um(`select has_schema_privilege($1, 'privado', 'usage, create')`, [papel]), false, papel);
    assert.equal(await um(`select count(*)::int from pg_class c where c.relnamespace = 'privado'::regnamespace and c.relkind = 'r'
      and has_table_privilege($1, c.oid, 'select, insert, update, delete, truncate, references, trigger')`, [papel]), 0, papel);
  }
});
test('permissões: ninguém lê as tabelas nem as funções de apoio', async () => {
  for (const papel of ['anon', 'authenticated', 'service_role']) {
    for (const t of ['perfil', 'chave', 'config', 'auditoria']) await negado(papel, 'select * from privado.' + t);
    await negado(papel, 'select privado.lista_cidades()');
  }
});
test('toda função do plano é security definer com search_path fixo; toda tabela tem RLS', async () => {
  assert.equal(await um(`select count(*)::int from pg_proc p where p.pronamespace in ('public'::regnamespace, 'privado'::regnamespace)
    and (not p.prosecdef or p.proconfig is distinct from array['search_path=pg_catalog, pg_temp'])`), 0);
  assert.equal(await um(`select count(*)::int from pg_class where relnamespace = 'privado'::regnamespace and relkind = 'r' and not relrowsecurity`), 0);
  assert.equal(await um(`select count(*)::int from pg_class where relnamespace = 'privado'::regnamespace and relkind = 'r'`), 4);
});
