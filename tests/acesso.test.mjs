// Testes do docs/acesso.js, sem rede e sem navegador: fetch, armazenamento, trava, relógio e temporizadores são dublês.
// Uso: node --test tests/acesso.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';

const ler = c => fs.readFileSync(new URL(c, import.meta.url), 'utf8');
const FONTE = ler('../docs/acesso.js');
const SB = { url: 'https://exemplo.supabase.co', chave: 'sb_publishable_teste', dominio: 'exemplo.invalid' };
const MIN = 60e3, HORA = 60 * MIN, DIA = 24 * HORA;
// O mesmo arquivo com as constantes da troca ligadas, para testar o que ainda está desligado.
const CONST = { AVISO_SENHA_GERAL: "''", SENHA_GERAL_ENCERRADA: 'false', EMERGENCIA_DIAS: '0' };
const comConst = o => Object.entries(o).reduce((f, [k, v]) => { const a = `const ${k} = ${CONST[k]};`; assert.equal(f.split(a).length, 2, a); return f.replace(a, () => `const ${k} = ${JSON.stringify(v)};`); }, FONTE);
const sorteio = () => randomBytes(12).toString('hex');
const FORA = 'Serviço de login fora do ar. Tente de novo em alguns minutos.';
const ERRADA = 'Usuário ou senha incorretos.', BLOQ = 'Acesso bloqueado. Procure a Torre de Controle.';

function loja() {
  const m = new Map();
  return { m, getItem: k => m.has(k) ? m.get(k) : null, setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, foto: () => JSON.stringify([...m]) };
}
function trava() {   // fila única, como a do navegador entre abas da mesma origem
  let fim = Promise.resolve(); const nomes = [];
  return { nomes, request(nome, f) { nomes.push(nome); const r = fim.then(() => f({})); fim = r.catch(() => {}); return r; } };
}
const json = (status, corpo, tipo = 'application/json; charset=utf-8') =>
  new Response(status === 204 ? null : typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status, headers: status === 204 ? {} : { 'content-type': tipo } });
const recusa = (status, codigo) => json(status, { code: status, error_code: codigo, msg: 'x' });
const ANA = { ok: true, usuario: 'ana', nome: 'Ana', adm: false, cidades: ['anapolis'], funcoes: ['painel'], chaves: { anapolis: { painel: ['k1'] } }, tratativas: null };
const CHEFE = { ...ANA, usuario: 'chefe', nome: 'Chefe', adm: true, cidades: ['anapolis', '_outras'], funcoes: ['painel', 'hist', 'alertas', 'tratar'] };

function mundo(op = {}) {   // o que duas abas do mesmo navegador têm em comum: localStorage, trava, relógio e servidor
  const w = { agora: Date.UTC(2026, 11, 25, 12), local: loja(), locks: trava(), pedidos: [], perfil: { ...ANA }, n: 0, r: {}, abas: [] };
  const rotas = {
    login: () => { w.n++; return json(200, { access_token: 'a' + w.n, refresh_token: 'r' + w.n, expires_in: 3600, expires_at: 1, token_type: 'bearer' }); },
    renovar: () => rotas.login(), acesso: () => json(200, w.perfil), sair: () => json(204)
  };
  const nome = u => u.includes('grant_type=password') ? 'login' : u.includes('grant_type=refresh_token') ? 'renovar' : u.includes('/rpc/meu_acesso') ? 'acesso' : u.includes('/logout') ? 'sair' : 'outro';
  w.fetch = async (u, o = {}) => {
    const p = { u: String(u), rota: nome(String(u)), o, cab: Object.fromEntries(Object.entries(o.headers || {}).map(([k, v]) => [k.toLowerCase(), v])), corpo: o.body ? JSON.parse(o.body) : null };
    w.pedidos.push(p);
    const f = w.r[p.rota] || rotas[p.rota];
    if (!f) throw new Error('endereço inesperado: ' + u);
    await null;
    return typeof f === 'function' ? f(p) : f.clone();
  };
  w.vezes = r => w.pedidos.filter(p => p.rota === r).length;
  w.aba = (o = {}) => {
    const a = { sess: o.sess || loja(), timers: [], ouvintes: [], doc: null };
    a.doc = { visibilityState: 'visible', get hidden() { return this.visibilityState === 'hidden'; }, addEventListener: (t, f) => a.ouvintes.push([t, f]), querySelectorAll: () => w.itens || [] };
    class Relogio extends Date { constructor(...x) { x.length ? super(...x) : super(w.agora); } static now() { return w.agora; } }
    const amb = { fetch: w.fetch, localStorage: o.local || w.local, sessionStorage: a.sess, navigator: o.semTrava ? {} : { locks: w.locks }, document: a.doc, Date: Relogio,
      setInterval: (f, ms) => { a.timers.push({ f, ms, prox: w.agora + ms }); return a.timers.length; }, clearInterval() {} };
    if (!o.semSB) amb.SB = SB;
    a.TC = new Function(...Object.keys(amb), (o.fonte || FONTE) + '\nreturn TC;')(...Object.values(amb));
    a.volta = v => { a.doc.visibilityState = v; a.ouvintes.filter(x => x[0] === 'visibilitychange').forEach(x => x[1]()); };
    w.abas.push(a);
    return a;
  };
  w.passa = async ms => { const fim = w.agora + ms; while (w.agora < fim) { w.agora = Math.min(fim, w.agora + MIN); for (const a of w.abas) for (const t of a.timers) if (t.prox <= w.agora) { t.prox += t.ms; t.f(); } await calma(); } };
  return w;
}
const calma = async () => { for (let i = 0; i < 4; i++) await new Promise(r => setImmediate(r)); };
const lista = s => JSON.parse(s || 'null');
async function logado({ lembrar = false, perfil, ...o } = {}) {
  const w = mundo(); if (perfil) w.perfil = perfil;
  const a = w.aba(o);
  await a.TC.entrar('ana', sorteio(), lembrar);
  w.pedidos.length = 0;
  return { w, a, TC: a.TC, onde: lembrar && !w.perfil.adm ? w.local : a.sess };
}
const erroDe = async p => { try { await p; } catch (e) { return e; } return null; };

async function cifra(obj, senha, z) {
  const c = globalThis.crypto.subtle, sal = randomBytes(16), iv = randomBytes(12), it = 100000;
  const k0 = await c.importKey('raw', Buffer.from(senha), 'PBKDF2', false, ['deriveKey']);
  const k = await c.deriveKey({ name: 'PBKDF2', salt: sal, iterations: it, hash: 'SHA-256' }, k0, { name: 'AES-GCM', length: 256 }, false, ['encrypt']);
  let b = Buffer.from(JSON.stringify(obj));
  if (z) b = Buffer.from(await new Response(new Blob([b]).stream().pipeThrough(new CompressionStream('gzip'))).arrayBuffer());
  return { v: 1, sal: sal.toString('base64'), iv: iv.toString('base64'), it, ...(z ? { z: 1 } : {}), dados: Buffer.from(await c.encrypt({ name: 'AES-GCM', iv }, k, b)).toString('base64') };
}
const derivada = (senha, x) => createHmac('sha256', senha).update('tc-cidade|' + x).digest('base64url');

// ------------------------------------------------------------------ senha geral
test('senha geral: usuário em branco dá acesso a tudo, sem rede', async () => {
  for (const lembrar of [true, false]) {
    const w = mundo(), { TC, sess } = w.aba(), s = sorteio();
    const g = await TC.entrar('  ', s, lembrar);
    assert.deepEqual(g, { n: 'Senha geral', adm: 1, m: s });
    assert.deepEqual(TC.acesso(), g);
    for (const c of ['trindade', 'jatai', '_outras']) assert.equal(TC.pode(g, c), true);
    for (const f of ['painel', 'rotas', 'cidades', 'hist', 'alertas', 'tratar', 'endereco', 'adm']) assert.equal(TC.podeFuncao(f), true);
    assert.deepEqual(TC.cidades([{ s: 'jatai' }, { s: 'jandira' }]).length, 2);
    assert.equal((lembrar ? w.local : sess).getItem('tc_acesso') !== null, true);
    assert.equal((lembrar ? sess : w.local).getItem('tc_acesso'), null);
    TC.sair();
    assert.equal(TC.acesso(), null);
    assert.equal(w.pedidos.length, 0);
  }
});

test('sem supabase-config.js: a senha geral entra, abre e sai; o login avisa que o serviço está fora', async () => {
  const w = mundo(), { TC } = w.aba({ semSB: true }), s = sorteio();
  await TC.entrar('', s, true);
  assert.deepEqual(await TC.abrir(await cifra({ x: 1 }, derivada(s, 'jatai'), true), 'jatai'), { x: 1 });
  TC.sair();
  assert.equal(TC.acesso(), null);
  assert.equal((await erroDe(TC.entrar('ana', s, true))).message, FORA);
  assert.equal(w.pedidos.length, 0);
});

test('senha geral: chaves de painel e de alertas iguais às do coletor; abre também arquivo gravado com a própria senha', async () => {
  const { TC } = mundo().aba(), s = sorteio();
  await TC.entrar('', s, false);
  assert.deepEqual(await TC.senhaCidade('jatai'), [derivada(s, 'jatai')]);
  assert.deepEqual(await TC.senhaCidade('jatai', 'alertas'), [derivada(s, 'alertas|jatai')]);
  assert.deepEqual(await TC.abrir(await cifra({ a: 2 }, derivada(s, 'alertas|jatai')), 'jatai', 'alertas'), { a: 2 });
  assert.deepEqual(await TC.abrir(await cifra({ a: 3 }, s), '_todas'), { a: 3 });
  assert.equal((await erroDe(TC.abrir(await cifra({}, sorteio()), 'jatai'))).name, 'OperationError');
});

test('senha geral guardada antes dos logins (tc_pw) continua valendo, e respeita o prazo', () => {
  const w = mundo(); w.local.setItem('tc_pw', 'antiga'); w.local.setItem('tc_pw_exp', w.agora + DIA);
  assert.equal(w.aba().TC.acesso().m, 'antiga');
  w.agora += 2 * DIA;
  assert.equal(w.aba().TC.acesso(), null);
  assert.equal(w.local.getItem('tc_pw'), null);
});

test('acesso guardado no formato antigo de usuário vale como sem acesso', async () => {
  const w = mundo(), sess = loja();
  sess.setItem('tc_acesso', JSON.stringify({ n: 'Velho', c: { jatai: 'x' } }));
  const { TC } = w.aba({ sess });
  assert.equal(TC.acesso(), null);
  assert.equal(await TC.revalidar(), 'inativo');
  assert.equal(w.pedidos.length, 0);
});

test('armazenamento recusado pelo navegador: o acesso vale enquanto a página está aberta', async () => {
  const ruim = () => { const l = loja(); l.setItem = () => { throw new Error('cota'); }; return l; };
  const w = mundo(), { TC } = w.aba({ sess: ruim(), local: ruim() });
  await TC.entrar('ana', sorteio(), true);
  assert.equal(TC.acesso().u, 'ana');
  assert.equal(await TC.revalidar(), 'ok');
  TC.sair();
  assert.equal(TC.acesso(), null);
});

// ------------------------------------------------------------------ login
test('login: e-mail interno, cabeçalhos e conteúdo guardado', async () => {
  const w = mundo(), { TC, sess } = w.aba(), s = ' ' + sorteio() + ' ';
  const g = await TC.entrar(' João  Silva ', s, false), [p, q] = w.pedidos;
  assert.equal(w.pedidos.length, 2);
  assert.equal(p.u, SB.url + '/auth/v1/token?grant_type=password');
  assert.equal(p.o.method, 'POST');
  assert.deepEqual(p.corpo, { email: 'joao.silva@' + SB.dominio, password: s });
  assert.equal(p.cab.apikey, SB.chave); assert.equal(p.cab['content-type'], 'application/json'); assert.equal('authorization' in p.cab, false);
  assert.equal(q.u, SB.url + '/rest/v1/rpc/meu_acesso');
  assert.deepEqual(q.corpo, {}); assert.equal(q.cab.apikey, SB.chave); assert.equal(q.cab.authorization, 'Bearer a1');
  assert.deepEqual(lista(sess.getItem('tc_sb')), { a: 'a1', r: 'r1', exp: w.agora + HORA });   // relógio local, não expires_at
  assert.deepEqual(g, TC.acesso());
  assert.deepEqual(g, { n: 'Ana', u: 'ana', adm: 0, sb: 1, c: { anapolis: 1 }, f: ['painel'], k: { anapolis: { painel: ['k1'] } }, trat: null, conf: w.agora, t: 1 });
  assert.equal(TC.pode(g, 'anapolis'), true); assert.equal(TC.pode(g, 'jatai'), false);
  assert.deepEqual(TC.cidades([{ s: 'jatai' }, { s: 'anapolis' }]), [{ s: 'anapolis' }]);
  assert.equal(TC.podeFuncao('painel'), true); assert.equal(TC.podeFuncao('hist'), false); assert.equal(TC.podeFuncao('adm'), false);
  assert.deepEqual(await TC.senhaCidade('anapolis'), ['k1']); assert.deepEqual(await TC.senhaCidade('anapolis', 'alertas'), []); assert.deepEqual(await TC.senhaCidade('jatai'), []);
});

test('podeFuncao: cada tela sozinha; acesso guardado antes da separação continua com as telas que abria', async () => {
  const tem = async funcoes => {
    const w = mundo(), { TC } = w.aba(); w.perfil = { ...ANA, funcoes }; await TC.entrar('ana', sorteio(), false);
    const itens = ['rotas', 'cidades', 'hist', 'alertas', 'endereco'].map(tela => ({ dataset: { tela }, hidden: false }));
    w.itens = itens; TC.menu(); assert.deepEqual(itens.filter(a => !a.hidden).map(a => a.dataset.tela), itens.map(a => a.dataset.tela).filter(TC.podeFuncao));
    TC.sair(); TC.menu(); assert.ok(itens.every(a => !a.hidden), 'sem acesso, a barra mostra tudo');
    await TC.entrar('ana', sorteio(), false);
    return ['painel', 'rotas', 'cidades', 'hist', 'alertas', 'tratar', 'endereco', 'adm'].filter(TC.podeFuncao);
  };
  assert.deepEqual(await tem(['painel', 'hist']), ['painel', 'rotas', 'cidades', 'hist', 'endereco']);
  for (const F of [['painel', 'rotas'], ['painel', 'cidades', 'endereco'], ['hist'], ['alertas'], ['endereco']]) assert.deepEqual(await tem(F), F);
  // guardado no aparelho pela versão anterior, sem a marca "t": a Consulta, que aparecia para todos, continua até o servidor confirmar
  const w = mundo(), a = w.aba(), T = a.TC; w.perfil = { ...ANA, funcoes: ['alertas'] }; await T.entrar('ana', sorteio(), false);
  assert.equal(T.podeFuncao('endereco'), false);
  const g = JSON.parse(a.sess.getItem('tc_login')); assert.equal(g.t, 1); delete g.t; a.sess.setItem('tc_login', JSON.stringify(g));
  assert.equal(T.podeFuncao('endereco'), true); assert.equal(T.podeFuncao('rotas'), false);
  const b = w.aba({ sess: a.sess }); let refez = 0; b.TC.vigiar(() => refez++); await calma();
  assert.equal(b.TC.podeFuncao('endereco'), false); assert.equal(refez, 1, 'a página aberta se refaz quando a tela sai');
});

test('login: lembrar guarda em localStorage; sem lembrar, só na sessão; administrador nunca é lembrado', async () => {
  for (const [lembrar, perfil, noLocal] of [[true, ANA, true], [false, ANA, false], [true, CHEFE, false]]) {
    const { w, a, TC } = await logado({ lembrar, perfil });
    for (const k of ['tc_sb', 'tc_login']) { assert.equal(w.local.getItem(k) !== null, noLocal); assert.equal(a.sess.getItem(k) !== null, !noLocal); }
    if (!noLocal) assert.equal(w.local.m.size, 0);
    assert.equal(TC.podeFuncao('adm'), !!perfil.adm);
  }
});

test('login: weak_password não é erro', async () => {
  const w = mundo(), { TC } = w.aba();
  w.r.login = () => json(200, { access_token: 'a', refresh_token: 'r', expires_in: 60, weak_password: { reasons: ['length'] } });
  assert.equal((await TC.entrar('ana', sorteio(), false)).u, 'ana');
});

test('login que dá certo não deixa nada do acesso anterior', async () => {
  for (const lembrar of [true, false]) for (const usuario of ['ana', '']) {
    const w = mundo(), a = w.aba();
    for (const l of [w.local, a.sess]) for (const k of ['tc_acesso', 'tc_acesso_exp', 'tc_login', 'tc_login_exp', 'tc_sb', 'tc_pw', 'tc_pw_exp']) l.setItem(k, '"velho"');
    await a.TC.entrar(usuario, sorteio(), lembrar);
    assert.equal((w.local.foto() + a.sess.foto()).includes('velho'), false);
    assert.equal(a.sess.m.size + w.local.m.size, 1 + (usuario ? 1 : 0) + (lembrar ? 1 : 0));
  }
});

test('nome de usuário só com símbolos não vira senha geral nem vai à rede', async () => {
  const w = mundo(), { TC } = w.aba();
  assert.equal((await erroDe(TC.entrar('*/', sorteio(), false))).message, ERRADA);
  assert.equal(TC.acesso(), null); assert.equal(w.pedidos.length, 0);
});

test('e-mail no lugar do usuário: explica o que digitar e não chama o servidor', async () => {
  const w = mundo(), { TC } = w.aba();
  for (const u of ['ana@gmail.com', ' ana@painel-coleta.invalid ', '@'])
    assert.equal((await erroDe(TC.entrar(u, sorteio(), false))).message, 'Digite só o usuário, sem @ nem e-mail.');
  assert.equal(w.pedidos.length, 0);
});

test('normUsuario segue a regra do servidor', async t => {
  const { TC } = mundo().aba();
  const casos = [['  João  Silva ', 'joao.silva'], ['joao silva', 'joao.silva'], ['JOÃO.SILVA', 'joao.silva'], ['ana_b-2', 'ana_b-2'], ['a@b/c', 'abc'], ['', ''], [null, ''], [undefined, ''], ['Ação\tÚnica', 'acao.unica'], ['J. Silva', 'j.silva'], ['.ana', 'ana'], ['ana.', 'ana'], ['a..b', 'a.b'], ['ana . lima', 'ana.lima'], ['...', ''], ['---', '---']];
  for (const [de, para] of casos) assert.equal(TC.normUsuario(de), para);
  const arq = new URL('../supabase/functions/coletor/regras.js', import.meta.url);
  await t.test('igual a regras.js', { skip: fs.existsSync(arq) ? false : 'regras.js ainda não existe' }, async () => {
    const R = await import(arq);
    for (const [de] of casos) assert.equal(TC.normUsuario(de), R.normUsuario(de), JSON.stringify(de));
  });
});

test('erros de entrar(): mensagem certa, nada novo guardado e sessão anterior intacta', async () => {
  const rede = () => { throw new TypeError('Failed to fetch'); }, html = json(200, '<html>', 'text/html');
  const casos = [
    ['login', recusa(400, 'invalid_credentials'), ERRADA], ['login', recusa(400, 'user_banned'), BLOQ],
    ['login', json(400, { code: 'user_banned', message: 'x' }), BLOQ],
    ['login', recusa(400, 'email_not_confirmed'), 'Cadastro incompleto. Procure a Torre de Controle.'],
    ['login', recusa(429, 'over_request_rate_limit'), 'Muitas tentativas. Aguarde alguns minutos.'], ['login', json(429, 'x', 'text/plain'), 'Muitas tentativas. Aguarde alguns minutos.'],
    ['login', recusa(422, 'email_provider_disabled'), FORA], ['login', recusa(400, 'captcha_failed'), FORA],
    ['login', recusa(400, 'codigo_novo'), ERRADA], ['login', recusa(422, 'codigo_novo'), ERRADA], ['login', json(400, {}), ERRADA], ['login', json(422, { code: 422 }), ERRADA],
    ['login', rede, FORA], ['login', html, FORA], ['login', json(400, '<html>', 'text/html'), FORA], ['login', json(200, {}), FORA], ['login', json(200, 'quebrado'), FORA],
    ...[401, 402, 403, 404, 500, 503, 540].map(s => ['login', json(s, { message: 'x' }), FORA]),
    ['acesso', json(200, { ok: false }), BLOQ], ['acesso', rede, FORA], ['acesso', html, FORA], ['acesso', json(200, null), FORA], ['acesso', json(200, { ok: true }), FORA],
    ...[401, 402, 429, 500, 540].map(s => ['acesso', json(s, { message: 'x' }), FORA])
  ];
  for (const [rota, resp, msg] of casos) for (const antes of [false, true]) {
    const w = mundo(), a = w.aba();
    if (antes) await a.TC.entrar('ana', sorteio(), true);
    const foto = w.local.foto() + a.sess.foto(), n = w.n; w.pedidos.length = 0;
    w.r[rota] = resp;
    const e = await erroDe(a.TC.entrar('beto', sorteio(), true));
    assert.equal(e && e.message, msg); assert.equal(e instanceof Error, true);
    assert.equal(w.local.foto() + a.sess.foto(), foto);
    const fim = w.pedidos.filter(p => p.rota === 'sair');
    assert.equal(fim.length, rota === 'acesso' && msg === BLOQ ? 1 : 0);
    if (fim.length) assert.equal(fim[0].cab.authorization, 'Bearer a' + (n + 1));   // encerra a sessão nova, não a anterior
  }
});

// ------------------------------------------------------------------ revalidar
test('revalidar: ok atualiza a cópia e a hora da confirmação, sem esticar os 30 dias', async () => {
  const { w, TC } = await logado({ lembrar: true }), exp = w.local.getItem('tc_login_exp');
  w.agora += 20 * MIN; w.perfil = { ...ANA, funcoes: ['painel', 'hist'] };
  assert.equal(await TC.revalidar(), 'ok');
  assert.equal(TC.acesso().conf, w.agora); assert.equal(TC.podeFuncao('hist'), true);
  assert.equal(w.local.getItem('tc_login_exp'), exp); assert.equal(w.vezes('renovar'), 0);
});

test('revalidar: 30 dias depois do login não resta acesso nem sessão', async () => {
  const { w, TC } = await logado({ lembrar: true });
  w.agora += 30 * DIA + 1;
  assert.equal(await TC.revalidar(), 'inativo');
  assert.equal(TC.acesso(), null); assert.equal(w.local.m.size, 0); assert.equal(w.vezes('acesso') + w.vezes('renovar'), 0);
});

test('revalidar: ok false tira o acesso, avisa uma vez e não chama o logout', async () => {
  const { w, a, TC } = await logado({ lembrar: true });
  w.local.setItem('tc_alertas_cfg', 'x'); w.local.setItem('tc_operador', 'x'); w.perfil = { ok: false };
  assert.equal(await TC.revalidar(), 'inativo');
  assert.equal(TC.acesso(), null); assert.equal(w.local.m.size, 0); assert.deepEqual([...a.sess.m.keys()], ['tc_aviso']);
  const n = w.pedidos.length;
  assert.equal(await TC.revalidar(), 'inativo'); assert.equal(w.pedidos.length, n); assert.equal(w.vezes('sair'), 0);
  assert.equal(TC.aviso(), 'Sua sessão terminou. Entre de novo.'); assert.equal(TC.aviso(), null);
});

test('revalidar: o login de uma aba termina e a senha geral lembrada no aparelho continua', async () => {
  const { w, a, TC } = await logado(), geral = w.aba(), senha = sorteio();
  // a outra aba guarda a senha geral com "Lembrar"; a sessão desta aba não muda
  await geral.TC.entrar('', senha, true); w.local.setItem('tc_operador', 'x');
  w.perfil = { ok: false };
  assert.equal(await TC.revalidar(), 'inativo');
  assert.deepEqual([...a.sess.m.keys()], ['tc_aviso'], 'o login que terminou sai');
  assert.equal(geral.TC.acesso().m, senha); assert.equal(w.local.getItem('tc_operador'), 'x'); assert.ok(w.local.getItem('tc_acesso_exp'));
  // a guardada no formato de antes dos logins também fica
  const b = await logado(); b.w.local.setItem('tc_pw', senha); b.w.local.setItem('tc_pw_exp', String(b.w.agora + DIA)); b.w.perfil = { ok: false };
  assert.equal(await b.TC.revalidar(), 'inativo'); assert.equal(b.w.local.getItem('tc_pw'), senha);
  // outro login lembrado sai junto, como em sair()
  const c = await logado(); for (const k of ['tc_sb', 'tc_login']) c.w.local.setItem(k, c.a.sess.getItem(k)); c.w.local.setItem('tc_login_exp', String(c.w.agora + DIA)); c.w.perfil = { ok: false };
  assert.equal(await c.TC.revalidar(), 'inativo'); assert.equal(c.w.local.m.size, 0);
  // sair() continua apagando tudo
  geral.TC.sair(); assert.equal(w.local.m.size, 0);
});

test('revalidar: renovação recusada de vez → inativo', async () => {
  for (const c of ['refresh_token_already_used', 'refresh_token_not_found', 'session_not_found', 'session_expired', 'user_banned', 'user_not_found']) {
    const { w, TC } = await logado(); w.agora += 58 * MIN; w.r.renovar = recusa(400, c);
    assert.equal(await TC.revalidar(), 'inativo', c);
    assert.equal(TC.acesso(), null); assert.equal(w.vezes('sair'), 0); assert.equal(w.vezes('acesso'), 0); assert.ok(TC.aviso());
  }
});

test('revalidar: falha passageira → offline, sem apagar nada', async () => {
  const rede = () => { throw new TypeError('x'); }, html = json(200, '<html>', 'text/html');
  const casos = [...[409, 429, 402, 500, 540].flatMap(s => [['renovar', recusa(s, 'x')], ['acesso', json(s, {})]]), ['renovar', recusa(400, 'codigo_novo')], ['renovar', html], ['renovar', json(400, 'x', 'text/html')], ['renovar', rede], ['renovar', json(200, {})],
    ['acesso', html], ['acesso', rede], ['acesso', json(200, {})], ['acesso', json(200, { ok: true })], ['acesso', json(404, { code: 'PGRST202' })]];
  for (const [rota, resp] of casos) {
    const { w, a, TC } = await logado({ lembrar: true });
    if (rota === 'renovar') w.agora += 58 * MIN;
    const foto = w.local.foto() + a.sess.foto(); w.r[rota] = resp;
    assert.equal(await TC.revalidar(), 'offline');
    assert.equal(w.local.foto() + a.sess.foto(), foto); assert.ok(TC.acesso()); assert.equal(TC.aviso(), null);
  }
});

test('revalidar: meu_acesso com 401 renova uma vez e tenta de novo', async () => {
  const { w, TC } = await logado();
  w.r.acesso = p => p.cab.authorization === 'Bearer a1' ? json(401, {}) : json(200, w.perfil);
  assert.equal(await TC.revalidar(), 'ok'); assert.deepEqual(w.pedidos.map(p => p.rota), ['acesso', 'renovar', 'acesso']);
  const b = await logado(); b.w.r.acesso = json(401, {});
  assert.equal(await b.TC.revalidar(), 'offline'); assert.deepEqual(b.w.pedidos.map(p => p.rota), ['acesso', 'renovar', 'acesso']); assert.ok(b.TC.acesso());
});

test('revalidar: token perto do fim é renovado antes, com o relógio local', async () => {
  const { w, TC, onde } = await logado();
  w.agora += 58 * MIN;
  assert.equal(await TC.revalidar(), 'ok');
  assert.deepEqual(w.pedidos.map(p => p.rota), ['renovar', 'acesso']);
  const [p] = w.pedidos;
  assert.deepEqual(p.corpo, { refresh_token: 'r1' }); assert.equal(p.cab.apikey, SB.chave); assert.equal('authorization' in p.cab, false);
  assert.deepEqual(lista(onde.getItem('tc_sb')), { a: 'a2', r: 'r2', exp: w.agora + HORA }); assert.deepEqual(w.locks.nomes, ['tc_sb']);
});

test('revalidar: senha geral → geral; sem nada → inativo; nenhum dos dois usa a rede', async () => {
  const w = mundo(), a = w.aba();
  await a.TC.entrar('', sorteio(), false); assert.equal(await a.TC.revalidar(), 'geral');
  const b = w.aba(); b.sess.setItem('tc_aviso', '1');
  assert.equal(await b.TC.revalidar(), 'inativo'); assert.equal(b.sess.getItem('tc_aviso'), '1'); assert.equal(w.pedidos.length, 0);
});

test('revalidar: usuário comum que virou administrador sai do localStorage', async () => {
  const { w, a, TC } = await logado({ lembrar: true }); w.perfil = CHEFE;
  assert.equal(await TC.revalidar(), 'ok');
  assert.equal(w.local.m.size, 0); assert.ok(a.sess.getItem('tc_sb')); assert.ok(a.sess.getItem('tc_login')); assert.equal(TC.podeFuncao('adm'), true);
});

test('revalidar: chamadas ao mesmo tempo dividem uma confirmação só', async () => {
  const { w, TC } = await logado();
  assert.deepEqual(await Promise.all(Array.from({ length: 12 }, () => TC.revalidar())), Array(12).fill('ok'));
  assert.equal(w.vezes('acesso'), 1);
  await TC.revalidar(); assert.equal(w.vezes('acesso'), 2);
});

test('revalidar: quem saiu durante a confirmação não volta a ter acesso', async () => {
  for (const rota of ['acesso', 'renovar']) {
    const { w, a, TC } = await logado({ lembrar: true }), outra = w.aba();
    if (rota === 'renovar') w.agora += 58 * MIN;
    w.r[rota] = () => { outra.TC.sair(); return rota === 'acesso' ? json(200, w.perfil) : json(200, { access_token: 'n', refresh_token: 'n', expires_in: 3600 }); };
    assert.equal(await TC.revalidar(), 'inativo');
    assert.equal(TC.acesso(), null); assert.equal(w.local.m.size + a.sess.m.size, 0);
  }
});

test('revalidar: resposta velha não derruba quem acabou de entrar em outra aba', async () => {
  const { w, TC } = await logado({ lembrar: true }), outra = w.aba();
  let primeira = true;
  w.r.acesso = async p => { if (!primeira) return json(200, { ...ANA, usuario: 'beto' }); primeira = false; await outra.TC.entrar('beto', sorteio(), true); return json(200, { ok: false }); };
  assert.equal(await TC.revalidar(), 'ok'); assert.equal(TC.acesso().u, 'beto');
});

test('24 horas sem confirmação: 23h59 vale, 24h01 não, e a confirmação devolve o acesso', async () => {
  const { w, TC } = await logado({ lembrar: true }), t = w.agora;
  w.agora = t + DIA - MIN; assert.ok(TC.acesso());
  w.agora = t + DIA + MIN; assert.equal(TC.acesso(), null); assert.equal(TC.podeFuncao('painel'), false);
  assert.equal(await TC.revalidar(), 'ok'); assert.equal(TC.acesso().u, 'ana');
  w.agora = TC.acesso().conf - DIA - MIN; assert.equal(TC.acesso(), null);   // relógio do aparelho atrasado depois da confirmação
});

test('duas abas com o token vencendo fazem uma renovação só', async () => {
  const { w, TC } = await logado({ lembrar: true }), b = w.aba(); w.agora += 58 * MIN;
  assert.deepEqual(await Promise.all([TC.revalidar(), b.TC.revalidar()]), ['ok', 'ok']);
  assert.equal(w.vezes('renovar'), 1); assert.ok(TC.acesso());
});

test('sem navigator.locks: renova sem a trava, e aceita o token que outra aba já trocou', async () => {
  const { w, TC } = await logado({ lembrar: true, semTrava: true }); w.agora += 58 * MIN;
  assert.equal(await TC.revalidar(), 'ok'); assert.equal(w.vezes('renovar'), 1); assert.equal(w.locks.nomes.length, 0);
  w.agora += 58 * MIN;
  w.r.renovar = () => { w.local.setItem('tc_sb', JSON.stringify({ a: 'outra', r: 'outra', exp: w.agora + HORA })); return recusa(400, 'refresh_token_already_used'); };
  assert.equal(await TC.revalidar(), 'ok'); assert.equal(w.pedidos.at(-1).cab.authorization, 'Bearer outra');
});

// ------------------------------------------------------------------ abrir
test('abrir: chave atual, chave anterior, chave nova depois de confirmar', async () => {
  const [k1, k2, k3] = [sorteio(), sorteio(), sorteio()], com = (...c) => ({ ...ANA, chaves: { anapolis: { painel: c } } });
  const { w, TC } = await logado({ perfil: com(k2, k1) });
  assert.deepEqual(await TC.abrir(await cifra({ v: 2 }, k2), 'anapolis'), { v: 2 });
  assert.deepEqual(await TC.abrir(await cifra({ v: 1 }, k1, true), 'anapolis', 'painel'), { v: 1 });
  assert.equal(w.pedidos.length, 0);
  w.perfil = com(k3, k2);
  const e3 = await cifra({ v: 3 }, k3);
  const rs = await Promise.all(Array.from({ length: 12 }, () => TC.abrir(e3, 'anapolis')));
  assert.equal(rs.every(r => r.v === 3), true); assert.equal(w.vezes('acesso'), 1);
  const x = await erroDe(TC.abrir(await cifra({}, sorteio()), 'anapolis'));
  assert.equal(x.name, 'OperationError'); assert.equal(w.vezes('acesso'), 2);
});

test('abrir: sem nenhuma chave para a função, recusa direto, sem confirmar', async () => {
  const { w, TC } = await logado(), e = await cifra({}, sorteio());
  for (const [c, f] of [['anapolis', 'alertas'], ['jatai', 'painel']]) assert.equal((await erroDe(TC.abrir(e, c, f))).name, 'OperationError');
  assert.equal(w.pedidos.length, 0);
  TC.sair(); assert.equal((await erroDe(TC.abrir(e, 'anapolis'))).name, 'OperationError');
});

// ------------------------------------------------------------------ dias fechados
const comHist = (hist, painel) => ({ ...ANA, funcoes: ['painel', 'hist'], chaves: { anapolis: { painel, ...(hist ? { hist } : {}) } } });

test('dia fechado: tenta as chaves do histórico e depois as do painel; a de hoje só pelas do painel', async () => {
  const [h2, h1, p2, p1] = Array.from({ length: 4 }, sorteio), { w, TC } = await logado({ perfil: comHist([h2, h1], [p2, p1]) });
  assert.deepEqual(await TC.senhaCidade('anapolis', 'hist'), [h2, h1, p2, p1]);
  for (const k of [h2, h1, p2, p1]) assert.deepEqual(await TC.abrir(await cifra({ k }, k, true), 'anapolis', 'hist'), { k });
  assert.deepEqual(await TC.senhaCidade('anapolis'), [p2, p1]);
  assert.equal(w.pedidos.length, 0);
  assert.equal((await erroDe(TC.abrir(await cifra({}, h2), 'anapolis'))).name, 'OperationError');
});

test('dia fechado com o banco de antes, sem a lista hist: abre pela lista do painel', async () => {
  const p = sorteio(), { w, TC } = await logado({ perfil: comHist(null, [p]) });
  assert.deepEqual(await TC.senhaCidade('anapolis', 'hist'), [p]);
  assert.deepEqual(await TC.abrir(await cifra({ d: 1 }, p, true), 'anapolis', 'hist'), { d: 1 });
  assert.equal(w.pedidos.length, 0);
  assert.deepEqual(await TC.senhaCidade('jatai', 'hist'), []);
});

test('dia fechado pela senha geral: abre com a chave do painel', async () => {
  const { TC } = mundo().aba(), s = sorteio();
  await TC.entrar('', s, false);
  assert.deepEqual(await TC.senhaCidade('jatai', 'hist'), [derivada(s, 'jatai')]);
  assert.deepEqual(await TC.abrir(await cifra({ a: 1 }, derivada(s, 'jatai')), 'jatai', 'hist'), { a: 1 });
  assert.deepEqual(await TC.abrir(await cifra({ a: 2 }, s), 'jatai', 'hist'), { a: 2 });   // dia gravado com a própria senha
});

test('login só com Painel não abre o dia gravado com a chave do histórico, e confirma o acesso uma vez só', async () => {
  const { w, TC } = await logado({ perfil: { ...ANA, chaves: { anapolis: { painel: [sorteio()] } } } });
  assert.equal((await erroDe(TC.abrir(await cifra({}, sorteio()), 'anapolis', 'hist'))).name, 'OperationError');
  assert.equal(w.vezes('acesso'), 1); assert.ok(TC.acesso());
});

test('página aberta durante a troca, com login: as chaves novas chegam numa confirmação só, sem sair', async () => {
  const [p1, p2, h2] = Array.from({ length: 3 }, sorteio), { w, TC } = await logado({ perfil: comHist(null, [p1]) });
  w.perfil = comHist([h2], [p2, p1]);
  const [hoje, dia, antigo] = [await cifra({ q: 'hoje' }, p2), await cifra({ q: 'dia' }, h2), await cifra({ q: 'antigo' }, p1)];
  const r = await Promise.all([TC.abrir(hoje, 'anapolis'), TC.abrir(dia, 'anapolis', 'hist'), TC.abrir(antigo, 'anapolis', 'hist')]);
  assert.deepEqual(r.map(x => x.q), ['hoje', 'dia', 'antigo']);
  assert.equal(w.vezes('acesso'), 1);
});

// ------------------------------------------------------------------ constantes da troca
test('constantes publicadas: aviso vazio, senha geral aberta e prazo de emergência desligado', async () => {
  for (const [k, v] of Object.entries(CONST)) assert.equal(FONTE.split(`const ${k} = ${v};`).length, 2, k);
  const { TC } = mundo().aba(); await TC.entrar('', sorteio(), false);
  assert.equal(TC.avisoGeral(), ''); assert.equal(TC.geralEncerrada, false);
});

test('aviso ligado: só para quem entrou com a senha geral', async () => {
  const texto = 'A senha geral deixa de funcionar em 01/02.', fonte = comConst({ AVISO_SENHA_GERAL: texto }), w = mundo(), { TC } = w.aba({ fonte });
  assert.equal(TC.avisoGeral(), '');
  await TC.entrar('', sorteio(), true); assert.equal(TC.avisoGeral(), texto);
  await TC.entrar('ana', sorteio(), true); assert.equal(TC.avisoGeral(), '');
  w.local.m.clear(); w.local.setItem('tc_pw', 'antiga'); w.local.setItem('tc_pw_exp', w.agora + DIA);   // guardada no formato de antes dos logins
  assert.equal(w.aba({ fonte }).TC.avisoGeral(), texto);
});

const FECHADA = () => comConst({ SENHA_GERAL_ENCERRADA: true });
test('senha geral encerrada: usuário em branco é recusado, sem rede, e o login continua entrando', async () => {
  const w = mundo(), { TC, sess } = w.aba({ fonte: FECHADA() });
  assert.equal(TC.geralEncerrada, true);
  for (const u of ['', '  ', null]) {
    const e = await erroDe(TC.entrar(u, sorteio(), true));
    assert.equal(e.message, 'A senha geral deixou de funcionar. Entre com o seu usuário.'); assert.equal(e.usuario, true);
  }
  assert.equal(TC.acesso(), null); assert.equal(w.pedidos.length + w.local.m.size + sess.m.size, 0);
  assert.equal((await TC.entrar('ana', sorteio(), true)).u, 'ana');
});

test('senha geral encerrada: ao abrir, a guardada sai do aparelho e a entrada diz por quê, uma vez', async () => {
  for (const [k, v] of [['tc_acesso', JSON.stringify({ n: 'Senha geral', adm: 1, m: 'x' })], ['tc_pw', 'x']]) for (const onde of ['local', 'sess']) {
    const w = mundo(), sess = loja(), l = onde === 'local' ? w.local : sess;
    l.setItem(k, v); if (l === w.local) l.setItem(k + '_exp', String(w.agora + DIA)); l.setItem('tc_tema', 'dark');
    const { TC } = w.aba({ sess, fonte: FECHADA() });
    assert.equal(TC.acesso(), null); assert.deepEqual([...l.m.keys()].filter(x => x !== 'tc_aviso'), ['tc_tema']);
    assert.equal(await TC.revalidar(), 'inativo'); assert.equal(w.pedidos.length, 0);
    assert.equal(TC.aviso(), 'A senha geral deixou de funcionar. Entre com o seu usuário.'); assert.equal(TC.aviso(), null);
    assert.deepEqual([...l.m.keys()], ['tc_tema']);
  }
});

test('senha geral encerrada: se a primeira página aberta não mostra o motivo, a seguinte mostra, uma vez', async () => {
  const fonte = FECHADA(), motivo = 'A senha geral deixou de funcionar. Entre com o seu usuário.';
  const guardada = w => { w.local.setItem('tc_acesso', JSON.stringify({ n: 'Senha geral', adm: 1, m: 'x' })); w.local.setItem('tc_acesso_exp', String(w.agora + DIA)); };
  let w = mundo(); guardada(w);
  assert.equal(w.aba({ fonte }).TC.acesso(), null);   // Consulta ou Configurações: não chama aviso()
  assert.equal(w.aba({ fonte }).TC.aviso(), motivo, 'em outra aba'); assert.equal(w.aba({ fonte }).TC.aviso(), null); assert.equal(w.local.m.size, 0);
  w = mundo(); guardada(w); w.aba({ fonte });
  const { TC } = w.aba({ fonte }); await TC.entrar('ana', sorteio(), true); TC.sair();
  assert.equal(w.aba({ fonte }).TC.aviso(), null, 'quem já entrou com o usuário não recebe a frase ao sair');
  w = mundo(); guardada(w); w.aba({ fonte });
  assert.equal(w.aba().TC.aviso(), null, 'entrada pela senha geral reaberta'); assert.equal(w.local.m.size, 0);
});

test('senha geral encerrada: o login guardado no mesmo aparelho continua, sem recado', async () => {
  const { w } = await logado({ lembrar: true });
  w.local.setItem('tc_acesso', JSON.stringify({ n: 'Senha geral', adm: 1, m: 'x' })); w.local.setItem('tc_acesso_exp', String(w.agora + DIA));
  const { TC } = w.aba({ fonte: FECHADA() });
  assert.equal(w.local.getItem('tc_aviso'), null); assert.equal(TC.acesso().u, 'ana'); assert.equal(TC.aviso(), null); assert.equal(w.local.getItem('tc_acesso'), null); assert.ok(w.local.getItem('tc_login_exp'));
});

test('senha geral encerrada: o que uma aba antiga gravar depois não vale nem derruba o login', async () => {
  const w = mundo(), nova = w.aba({ fonte: FECHADA() }), g = JSON.stringify({ n: 'Senha geral', adm: 1, m: 'x' });
  await nova.TC.entrar('ana', sorteio(), true);
  w.local.setItem('tc_acesso', g); w.local.setItem('tc_acesso_exp', String(w.agora + DIA)); w.local.setItem('tc_pw', 'x'); w.local.setItem('tc_pw_exp', String(w.agora + DIA));
  assert.equal(nova.TC.acesso().u, 'ana'); assert.equal(await nova.TC.revalidar(), 'ok');
  w.perfil = { ok: false };
  assert.equal(await nova.TC.revalidar(), 'inativo'); assert.equal(nova.TC.acesso(), null); assert.equal(w.local.m.size, 0);
});

test('prazo de emergência: sem o serviço, o login lembrado vale os dias da constante, mesmo com o token vencido', async () => {
  const k = sorteio(), perfil = { ...ANA, chaves: { anapolis: { painel: [k] } } };
  const { w } = await logado({ lembrar: true, perfil }), t = w.agora;
  w.r.acesso = w.r.renovar = () => { throw new TypeError('sem rede'); };
  w.agora = t + 3 * DIA; assert.equal(w.aba().TC.acesso(), null, 'desligado, valem as 24 horas');
  const { TC } = w.aba({ fonte: comConst({ EMERGENCIA_DIAS: 7 }) }), foto = w.local.foto();
  assert.equal(TC.acesso().u, 'ana'); assert.equal(await TC.revalidar(), 'offline'); assert.equal(w.local.foto(), foto);
  assert.deepEqual(await TC.abrir(await cifra({ x: 1 }, k), 'anapolis'), { x: 1 });
  w.agora = t + 7 * DIA + MIN; assert.equal(TC.acesso(), null, 'passou do prazo');
});

test('prazo de emergência: os 30 dias vencidos não apagam o login; desligado de novo, apagam', async () => {
  const { w } = await logado({ lembrar: true }), t = w.agora;
  w.agora = t + 29 * DIA; assert.equal(await w.aba().TC.revalidar(), 'ok');   // confirmado na véspera da queda
  w.r.acesso = w.r.renovar = () => { throw new TypeError('sem rede'); };
  w.agora = t + 31 * DIA; const { TC } = w.aba({ fonte: comConst({ EMERGENCIA_DIAS: 7 }) });
  assert.equal(TC.acesso().u, 'ana'); assert.equal(await TC.revalidar(), 'offline'); assert.ok(w.local.getItem('tc_sb'));
  assert.equal(w.aba().TC.acesso(), null); assert.equal(w.local.m.size, 0);
});

test('prazo de emergência não estica a senha geral nem segura quem o servidor recusou', async () => {
  const fonte = comConst({ EMERGENCIA_DIAS: 7 }), w = mundo(), { TC } = w.aba({ fonte });
  await TC.entrar('', sorteio(), true); w.agora += 30 * DIA + 1; assert.equal(TC.acesso(), null); assert.equal(w.local.m.size, 0);
  await TC.entrar('ana', sorteio(), true); w.perfil = { ok: false }; assert.equal(await TC.revalidar(), 'inativo'); assert.equal(TC.acesso(), null);
});

// ------------------------------------------------------------------ sair, vigiar, token
test('sair: apaga tudo e, no login, avisa o Supabase sem esperar', async () => {
  const { w, a, TC } = await logado({ lembrar: true });
  for (const l of [w.local, a.sess]) { l.setItem('tc_pw', 'x'); l.setItem('tc_pw_exp', '1'); l.setItem('tc_alertas_cfg', 'x'); l.setItem('tc_operador', 'x'); l.setItem('tc_tema', 'dark'); }
  w.r.sair = () => new Promise(() => {});
  assert.equal(TC.sair(), undefined);
  assert.deepEqual([[...w.local.m.keys()], [...a.sess.m.keys()]], [['tc_tema'], ['tc_tema']]);
  const [p] = w.pedidos;
  assert.equal(p.u, SB.url + '/auth/v1/logout?scope=local'); assert.equal(p.o.method, 'POST'); assert.equal(p.o.keepalive, true);
  assert.equal(p.cab.apikey, SB.chave); assert.equal(p.cab.authorization, 'Bearer a1');
  const b = await logado(); b.w.r.sair = () => { throw new TypeError('sem rede'); }; b.TC.sair(); await calma(); assert.equal(b.TC.acesso(), null);
});

test('vigiar: confere na abertura e a cada 10 minutos, só com a aba visível', async () => {
  const { w, a, TC } = await logado(), avisos = [];
  TC.vigiar(r => avisos.push(r)); await calma(); assert.equal(w.vezes('acesso'), 1);
  await w.passa(9 * MIN); assert.equal(w.vezes('acesso'), 1);
  await w.passa(MIN); assert.equal(w.vezes('acesso'), 2);
  a.volta('hidden'); await w.passa(30 * MIN); assert.equal(w.vezes('acesso'), 2);
  a.volta('visible'); await calma(); assert.equal(w.vezes('acesso'), 3);   // voltou depois de mais de 10 minutos: confere na hora
  a.volta('hidden'); a.volta('visible'); await calma(); assert.equal(w.vezes('acesso'), 3);
  assert.deepEqual(avisos, []);
});

test('vigiar: avisa bloqueio uma vez e mudança de permissão', async () => {
  const { w, TC } = await logado(), avisos = [];
  TC.vigiar(r => avisos.push(r)); await calma();
  w.perfil = { ...ANA, chaves: { anapolis: { painel: ['outra'] } } }; await w.passa(10 * MIN); assert.deepEqual(avisos, []);   // chave nova não é mudança de permissão
  for (const m of [{ funcoes: ['painel', 'hist'] }, { cidades: ['anapolis', 'jatai'] }, { adm: true }]) { w.perfil = { ...w.perfil, ...m }; await w.passa(10 * MIN); }
  assert.deepEqual(avisos, ['ok', 'ok', 'ok']);
  w.perfil = { ...w.perfil, cidades: ['jatai', 'anapolis'], funcoes: ['hist', 'painel'] }; await w.passa(10 * MIN); assert.equal(avisos.length, 3);   // só a ordem
  w.perfil = { ok: false }; await w.passa(30 * MIN); assert.deepEqual(avisos.slice(3), ['inativo']);
});

test('vigiar: percebe a mudança que outra aba ou a própria página já gravou', async () => {
  const { w, a, TC } = await logado({ lembrar: true }), avisos = [], b = w.aba();
  TC.vigiar(r => avisos.push(r)); await calma();
  w.perfil = { ...ANA, funcoes: ['painel', 'hist'] }; assert.equal(await b.TC.revalidar(), 'ok');
  await w.passa(10 * MIN); assert.deepEqual(avisos, ['ok']);
  const c = w.aba(), av2 = []; w.perfil = { ...ANA }; await c.TC.revalidar(); c.TC.vigiar(r => av2.push(r)); await calma(); assert.deepEqual(av2, ['ok']);   // mudou entre a abertura e o vigiar()
});

test('vigiar: sem ninguém logado não avisa; passar a ter acesso avisa; perder por 24 horas sem confirmação avisa', async () => {
  const w = mundo(), a = w.aba(), avisos = [];
  a.TC.vigiar(r => avisos.push(r)); await w.passa(20 * MIN); assert.deepEqual(avisos, []); assert.equal(w.pedidos.length, 0);
  await w.aba().TC.entrar('ana', sorteio(), true); await w.passa(10 * MIN); assert.deepEqual(avisos, ['ok']);
  w.r.acesso = w.r.renovar = json(500, {}); await w.passa(DIA + 20 * MIN); assert.deepEqual(avisos, ['ok', 'offline']);
});

test('token: guardado, renovado, nulo', async () => {
  const { w, TC } = await logado();
  assert.equal(await TC.token(), 'a1'); assert.equal(w.pedidos.length, 0);
  w.agora += 56 * MIN; assert.equal(await TC.token(), 'a2'); assert.deepEqual(w.pedidos.map(p => p.rota), ['renovar']);
  w.agora += 56 * MIN; w.r.renovar = json(503, {}); const foto = w.abas[0].sess.foto();
  assert.equal(await TC.token(), null); assert.equal(w.abas[0].sess.foto(), foto);
  w.r.renovar = recusa(400, 'session_not_found'); assert.equal(await TC.token(), null); assert.equal(TC.acesso(), null); assert.ok(TC.aviso());
  assert.equal(await TC.token(), null);
  await TC.entrar('', sorteio(), false); assert.equal(await TC.token(), null);
});

test('token e revalidar ao mesmo tempo, sem navigator.locks, renovam uma vez', async () => {
  const { w, TC } = await logado({ semTrava: true }); w.agora += 58 * MIN;
  const [t, r] = await Promise.all([TC.token(), TC.revalidar()]); assert.deepEqual([t, r], ['a2', 'ok']); assert.equal(w.vezes('renovar'), 1);
});

// ------------------------------------------------------------------ arquivos
test('a lista antiga de usuários não é mais pedida', () => assert.equal(FONTE.includes('usuarios.json'), false));

test('supabase-config.js: só endereço, chave publicável e domínio, nos formatos esperados', () => {
  const texto = ler('../docs/supabase-config.js'), C = new Function(texto + '\nreturn SB;')();
  assert.deepEqual(Object.keys(C), ['url', 'chave', 'dominio']);
  assert.match(C.url, /^https:\/\/[a-z0-9-]+\.supabase\.co$/); assert.match(C.chave, /^sb_publishable_\w+$/); assert.match(C.dominio, /^[a-z0-9-]+(\.[a-z0-9-]+)+$/);
});

test('página antiga ainda aberta não derruba o login novo: ela só conhece tc_acesso', async () => {
  for (const perfil of [ANA, CHEFE]) for (const lembrar of [true, false]) {
    const { w, a, TC } = await logado({ lembrar, perfil });
    for (const l of [w.local, a.sess]) for (const k of ['tc_acesso', 'tc_acesso_exp', 'tc_pw', 'tc_pw_exp']) { assert.equal(l.getItem(k), null, k); l.removeItem(k); }   // é isto que o "sair" antigo apaga
    assert.equal(TC.acesso().u, perfil.usuario); assert.equal(w.vezes('sair'), 0);
  }
});

test('senha geral digitada na página antiga vale no lugar do login guardado, e o login novo tira a senha geral', async () => {
  const { w, TC } = await logado({ lembrar: true }), s = sorteio();
  w.local.setItem('tc_acesso', JSON.stringify({ n: 'Senha geral', adm: 1, m: s })); w.local.setItem('tc_acesso_exp', String(w.agora + DIA));
  assert.equal(TC.acesso().m, s);
  await TC.entrar('ana', sorteio(), true);
  assert.equal(TC.acesso().u, 'ana'); assert.equal(w.local.getItem('tc_acesso'), null);
});

test('sair com a senha geral na frente de um login também encerra a sessão do login', async () => {
  const { w, TC } = await logado({ lembrar: true });
  w.local.setItem('tc_acesso', JSON.stringify({ n: 'Senha geral', adm: 1, m: sorteio() })); w.local.setItem('tc_acesso_exp', String(w.agora + DIA));
  TC.sair(); await calma();
  assert.equal(w.vezes('sair'), 1); assert.equal(w.local.m.size, 0);
});
