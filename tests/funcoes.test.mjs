// Funções do servidor (coletor e usuarios), sem rede: Deno, fetch e supabase-js trocados por dublês.
// Uso: node --test tests/funcoes.test.mjs
import {test, beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {randomBytes} from 'node:crypto';

// O pacote do supabase-js só existe no servidor: aqui o import cai num dublê.
registerHooks({resolve: (nome, ctx, segue) => nome.startsWith('npm:@supabase/supabase-js')
  ? {url: 'data:text/javascript,export const createClient=(...a)=>globalThis.dubleCliente(...a)', shortCircuit: true} : segue(nome, ctx)});

const URL_SB = 'https://projeto.invalid', DOMINIO = 'painel-coleta.invalid', ORIGEM = 'https://torrelimpagyn.github.io';
const SECRETA = randomBytes(12).toString('hex'), PUBLICAVEL = randomBytes(12).toString('hex'), TOKEN = randomBytes(32).toString('hex');
let env, atende, pedidos, rede, registros;
globalThis.Deno = {env: {get: n => env[n]}, serve: f => { atende = f; }};
await import('../supabase/functions/coletor/index.ts');
const coletor = atende;
await import('../supabase/functions/usuarios/index.ts');
const usuarios = atende;

const resp = (st, corpo) => new Response(corpo === undefined ? null : JSON.stringify(corpo), {status: st, headers: {'Content-Type': 'application/json'}});
console.error = (...a) => registros.push(a.join(' '));
console.log = console.error;
globalThis.fetch = async (url, op = {}) => { pedidos.push({url: String(url), metodo: op.method || 'GET', cab: new Headers(op.headers), corpo: op.body}); return rede(String(url), op); };

beforeEach(() => {
  env = {SUPABASE_URL: URL_SB, TOKEN_COLETOR: TOKEN, SUPABASE_SECRET_KEYS: JSON.stringify({default: SECRETA}), SUPABASE_PUBLISHABLE_KEYS: JSON.stringify({default: PUBLICAVEL})};
  pedidos = []; registros = [];
  rede = () => { throw new Error('rede não esperada'); };
});

/* ---------- coletor ---------- */
const CARGA = {chaves: [{cidade: 'anapolis', funcao: 'painel', senha: 'valor-de-teste'}]};
const enviar = (corpo = CARGA, cab = {'x-coletor-token': TOKEN}, method = 'POST') => coletor(new Request('https://f.invalid/coletor',
  {method, headers: {'User-Agent': 'python-requests', ...cab}, body: method === 'POST' ? (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) : undefined}));

test('coletor: grava pelo banco com a chave só em apikey', async () => {
  rede = () => resp(200, 1);
  const r = await enviar({...CARGA, extra: 1}, {'x-coletor-token': TOKEN, Authorization: 'Bearer recebido'});
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {ok: true, mudaram: 1});
  assert.equal(pedidos.length, 1);
  const p = pedidos[0];
  assert.equal(p.url, URL_SB + '/rest/v1/rpc/coletor_gravar');
  assert.equal(p.metodo, 'POST');
  assert.equal(p.cab.get('apikey'), SECRETA);
  assert.equal(p.cab.get('authorization'), null);
  assert.equal(p.cab.get('user-agent'), null);
  assert.equal(p.cab.get('content-type'), 'application/json');
  assert.deepEqual(JSON.parse(p.corpo), {p: CARGA});
});

const NOVA = {chaves: [...CARGA.chaves, {cidade: 'anapolis', funcao: 'hist', senha: 'valor-de-teste-2'}], prontas: []};
test('coletor: a carga com prontas, mesmo vazia, vai para coletor_sincronizar', async () => {
  const tratativas = {url: 'https://script.google.com/macros/s/exemplo/exec', chave: 'inventada'};
  for (const [carga, volta] of [[NOVA, {mudaram: 2, com_anterior: []}], [{...NOVA, prontas: ['anapolis', '_outras'], tratativas}, {mudaram: 0, com_anterior: ['jatai', '_outras']}]]) {
    pedidos = []; rede = () => resp(200, {...volta, extra: 'x'});
    const r = await enviar({...carga, extra: 1});
    assert.equal(r.status, 200); assert.deepEqual(await r.json(), {ok: true, ...volta});
    assert.equal(pedidos.length, 1); assert.equal(pedidos[0].url, URL_SB + '/rest/v1/rpc/coletor_sincronizar');
    assert.equal(pedidos[0].cab.get('apikey'), SECRETA); assert.equal(pedidos[0].cab.get('authorization'), null);
    assert.deepEqual(JSON.parse(pedidos[0].corpo), {p: carga});
  }
});

test('coletor: carga nova fora da regra responde 400; resposta incompleta do banco responde 502', async () => {
  for (const ruim of [{...NOVA, prontas: null}, {...NOVA, prontas: 'anapolis'}, {...NOVA, prontas: ['x']}, {...NOVA, chaves: []}, {chaves: NOVA.chaves}]) assert.equal((await enviar(ruim)).status, 400);
  assert.equal((await enviar(NOVA, {})).status, 401);
  assert.equal(pedidos.length, 0);
  const falhas = [() => resp(200, 2), () => resp(200, null), () => resp(200, {mudaram: 2}), () => resp(200, {mudaram: 2, com_anterior: 'valor-de-teste'}), () => resp(200, {com_anterior: []}),
    () => resp(404, {code: 'PGRST202', message: 'valor-de-teste'}), () => { throw new TypeError('valor-de-teste'); }];
  for (const f of falhas) {
    rede = f; const r = await enviar(NOVA);
    assert.equal(r.status, 502); assert.deepEqual(await r.json(), {erro: 'banco'});
  }
  assert.equal(registros.length, falhas.length);
  assert.doesNotMatch(registros.join('\n'), new RegExp(['valor-de-teste', TOKEN, SECRETA].join('|')));
});

test('coletor: token errado ou ausente responde 401 sem tocar no banco', async () => {
  for (const cab of [{}, {'x-coletor-token': ''}, {'x-coletor-token': TOKEN.slice(1)}, {'x-coletor-token': TOKEN + 'a'}]) {
    const r = await enviar(CARGA, cab);
    assert.equal(r.status, 401);
    assert.equal(r.headers.get('sb-error-code'), null);
  }
  assert.equal(pedidos.length, 0);
});

test('coletor: configuração incompleta responde 500 antes de comparar', async () => {
  for (const falta of [{TOKEN_COLETOR: undefined}, {TOKEN_COLETOR: 'curto'}, {SUPABASE_SECRET_KEYS: undefined}, {SUPABASE_SECRET_KEYS: '{"outra":"x"}'}, {SUPABASE_SECRET_KEYS: 'x'}, {SUPABASE_URL: undefined}]) {
    const antes = env; env = {...env, ...falta};
    const r = await enviar(CARGA, {'x-coletor-token': env.TOKEN_COLETOR || ''});
    assert.equal(r.status, 500); assert.deepEqual(await r.json(), {erro: 'configuracao'});
    env = antes;
  }
  assert.equal(pedidos.length, 0);
});

test('coletor: outro método não devolve nada, carga inválida responde 400', async () => {
  assert.equal((await enviar(CARGA, {'x-coletor-token': TOKEN}, 'GET')).status, 405);
  for (const ruim of ['{', 'null', '[]', {chaves: []}, {chaves: [{cidade: 'x', funcao: 'painel', senha: 's'}]}]) assert.equal((await enviar(ruim)).status, 400);
  assert.equal(pedidos.length, 0);
});

test('coletor: falha do banco responde 502 e o registro não traz valores', async () => {
  for (const f of [() => resp(404, {code: 'PGRST202', message: 'valor-de-teste'}), () => { throw new TypeError('valor-de-teste'); }, () => new Response('<html>', {status: 200}), () => resp(200, null)]) {
    rede = f;
    const r = await enviar();
    assert.equal(r.status, 502);
    assert.doesNotMatch(await r.text(), /valor-de-teste/);
  }
  assert.equal(registros.length, 4);
  assert.doesNotMatch(registros.join('\n'), new RegExp(['valor-de-teste', TOKEN, SECRETA].join('|')));
});

/* ---------- usuarios ---------- */
const ADM = '00000000-0000-4000-8000-000000000001', ALVO = '00000000-0000-4000-8000-000000000002', NOVO = '00000000-0000-4000-8000-000000000003';
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (haSeg = 60, mais = {}) => [b64({alg: 'ES256'}), b64({sub: ADM, nome: 'João', amr: [{method: 'password', timestamp: Math.floor(Date.now() / 1000) - haSeg}], ...mais}), 'assinatura'].join('.');
let ordem, clientes, respostas;
const PERFIL = {id: ALVO, usuario: 'maria.souza', nome: 'Maria', ativo: true, adm: false, cidades: ['anapolis'], funcoes: ['painel'], criado_em: '2026-12-25T00:00:00Z'};
globalThis.dubleCliente = (url, chave, op) => {
  clientes.push({url, chave, op});
  const faz = async (nome, args) => {
    ordem.push([nome, args]);
    const r = respostas[nome];
    return (typeof r === 'function' ? r(args) : r) ?? {data: null, error: null};
  };
  return {rpc: faz, auth: {admin: {createUser: a => faz('createUser', a), updateUserById: (id, a) => faz('updateUserById', {id, ...a}), deleteUser: id => faz('deleteUser', id)}}};
};
beforeEach(() => {
  ordem = []; clientes = [];
  respostas = {adm_checar: {data: true, error: null}, adm_listar: {data: [PERFIL], error: null}, createUser: {data: {user: {id: NOVO}}, error: null}, adm_auditoria: {data: [{acao: 'criar'}], error: null}};
});
const chamar = async (corpo, {t = token(), cab = {}, method = 'POST', auth = () => resp(200, {id: ADM})} = {}) => {
  rede = auth;
  const r = await usuarios(new Request('https://f.invalid/usuarios', {method, headers: {'User-Agent': 'Navegador', apikey: PUBLICAVEL, ...(t ? {Authorization: 'Bearer ' + t} : {}), ...cab},
    body: method === 'POST' ? (typeof corpo === 'string' ? corpo : JSON.stringify(corpo)) : undefined}));
  assert.equal(r.headers.get('access-control-allow-origin'), ORIGEM);
  assert.equal(r.headers.get('access-control-allow-headers'), 'authorization, apikey, content-type, x-client-info');
  assert.equal(r.headers.get('access-control-allow-methods'), 'POST, OPTIONS');
  const texto = await r.text();
  assert.doesNotMatch(texto + registros.join(), new RegExp(SECRETA));
  return {st: r.status, j: texto ? JSON.parse(texto) : null};
};
const nomes = () => ordem.map(o => o[0]).filter(n => n !== 'adm_checar');
const negado = {data: null, error: {code: 'P0001', message: 'Mensagem do banco.'}};
const quebrado = {data: null, error: {code: 'XX000', message: 'internal detail'}};

test('usuarios: OPTIONS responde sem token e sem configuração', async () => {
  env = {};
  assert.equal((await chamar(null, {t: null, method: 'OPTIONS'})).st, 204);
  assert.equal(pedidos.length + clientes.length, 0);
});

test('usuarios: configuração incompleta responde 500 sem tocar em nada', async () => {
  const cheio = env;
  for (const n of ['SUPABASE_SECRET_KEYS', 'SUPABASE_PUBLISHABLE_KEYS', 'SUPABASE_URL']) {
    env = {...cheio, [n]: undefined};
    assert.deepEqual(await chamar({acao: 'listar'}), {st: 500, j: {erro: 'configuracao'}});
  }
  assert.equal(pedidos.length + clientes.length, 0);
});

test('usuarios: valida o token à parte, com a chave publicável', async () => {
  const t = token();
  assert.deepEqual(await chamar({acao: 'listar'}, {t}), {st: 200, j: {usuarios: [PERFIL]}});
  assert.equal(pedidos.length, 1);
  assert.equal(pedidos[0].url, URL_SB + '/auth/v1/user');
  assert.equal(pedidos[0].cab.get('apikey'), PUBLICAVEL);
  assert.equal(pedidos[0].cab.get('authorization'), 'Bearer ' + t);
  assert.deepEqual(ordem[0], ['adm_checar', {p_uid: ADM}]);
  assert.equal(clientes[0].chave, SECRETA);
  assert.equal(clientes[0].op.auth.autoRefreshToken, false);
  assert.equal(clientes[0].op.auth.persistSession, false);
  assert.doesNotMatch(JSON.stringify(clientes[0].op), /Navegador|assinatura/);
});

test('usuarios: sem token de usuário válido responde 401 e não chega ao banco', async () => {
  assert.equal((await chamar({acao: 'listar'}, {t: null})).st, 401);
  assert.equal((await chamar({acao: 'listar'}, {t: null, cab: {Authorization: 'Basic x'}})).st, 401);
  assert.equal(pedidos.length, 0);
  for (const st of [401, 403]) assert.equal((await chamar({acao: 'listar'}, {t: PUBLICAVEL, auth: () => resp(st, {})})).st, 401);
  assert.equal((await chamar({acao: 'listar'}, {auth: () => resp(200, {})})).st, 401);
  assert.equal((await chamar({acao: 'listar'}, {auth: () => resp(200, {id: ALVO})})).st, 401);   // token de um, resposta de outro
  assert.equal((await chamar({acao: 'listar'}, {t: 'a.b.c'})).st, 401);
  assert.equal(clientes.length, 0);
});

test('usuarios: serviço de login fora do ar não é 401', async () => {
  for (const auth of [() => resp(500, {}), () => resp(540, {}), () => resp(429, {}), () => { throw new TypeError('rede'); }, () => new Response('<html>', {status: 200})]) {
    const r = await chamar({acao: 'listar'}, {auth});
    assert.equal(r.st, 503); assert.match(r.j.erro, /Serviço de login fora do ar/);
  }
});

test('usuarios: quem não é administrador ativo recebe 403 em toda ação', async () => {
  for (const data of [false, null]) {
    respostas.adm_checar = {data, error: null};
    for (const acao of ['listar', 'criar', 'alterar', 'senha', 'bloquear', 'desbloquear', 'excluir', 'auditoria', 'exportar', 'x']) assert.equal((await chamar({acao, id: ALVO})).st, 403);
  }
  assert.deepEqual(nomes(), []);
  respostas.adm_checar = quebrado;
  assert.equal((await chamar({acao: 'listar'})).st, 500);
});

test('usuarios: alterar exige senha digitada há menos de 30 minutos, ler não', async () => {
  for (const acao of ['criar', 'alterar', 'senha', 'bloquear', 'desbloquear', 'excluir']) {
    assert.deepEqual(await chamar({acao, id: ALVO}, {t: token(1900)}), {st: 401, j: {erro: 'confirme_senha'}});
    assert.deepEqual(await chamar({acao, id: ALVO}, {t: token(0, {amr: undefined})}), {st: 401, j: {erro: 'confirme_senha'}});
  }
  assert.deepEqual(nomes(), []);
  for (const acao of ['listar', 'auditoria', 'exportar']) assert.equal((await chamar({acao}, {t: token(1900)})).st, 200);
});

test('usuarios: corpo, ação, método e id inválidos', async () => {
  assert.equal((await chamar('{')).st, 400);
  assert.equal((await chamar('null')).st, 400);
  assert.deepEqual(await chamar({acao: 'x'}), {st: 400, j: {erro: 'Ação desconhecida.'}});
  assert.equal((await chamar({acao: 'constructor'})).st, 400);
  assert.equal((await chamar(null, {method: 'GET'})).st, 405);
  for (const acao of ['alterar', 'senha', 'bloquear', 'desbloquear', 'excluir']) for (const id of [undefined, 'x', 5, NOVO + "'"])
    assert.deepEqual(await chamar({acao, id}), {st: 404, j: {erro: 'Usuário não encontrado.'}});
  assert.deepEqual(nomes(), []);
});

const NOVO_USUARIO = {acao: 'criar', usuario: 'João Silva', nome: 'João', adm: false, cidades: ['jatai'], funcoes: ['painel', 'rotas'], telas: 1};
test('criar: gera a senha, monta o e-mail e grava o perfil limpo', async () => {
  const r = await chamar({...NOVO_USUARIO, dominio: 'outro.invalid', email: 'x@outro.invalid', ativo: false});
  assert.equal(r.st, 200); assert.equal(r.j.id, NOVO); assert.match(r.j.senha, /^[A-Za-z0-9]{16}$/);
  assert.deepEqual(ordem.slice(1), [
    ['createUser', {email: 'joao.silva@' + DOMINIO, password: r.j.senha, email_confirm: true}],
    ['adm_salvar', {p_autor: ADM, p_alvo: NOVO, p: {usuario: 'joao.silva', nome: 'João', adm: false, cidades: ['jatai'], funcoes: ['painel', 'rotas']}}]]);
  assert.doesNotMatch(registros.join(), new RegExp(r.j.senha));
});

test('criar: senha digitada, senha recusada e dados recusados', async () => {
  const boa = 'Kf7wPz3mRt';
  assert.equal((await chamar({...NOVO_USUARIO, senha: boa})).j.senha, boa);
  ordem = [];
  assert.match((await chamar({...NOVO_USUARIO, senha: 'curta'})).j.erro, /10/);
  assert.match((await chamar({...NOVO_USUARIO, senha: 'joao.silva99'})).j.erro, /usuário/);
  assert.equal((await chamar({...NOVO_USUARIO, senha: 1234567890})).st, 400);
  assert.equal((await chamar({...NOVO_USUARIO, cidades: []})).st, 400);
  assert.deepEqual(nomes(), []);
  for (const senha of ['', null]) assert.equal((await chamar({...NOVO_USUARIO, senha})).j.senha.length, 16);
});

test('criar: e-mail repetido, falha do Auth e recusa do banco', async () => {
  respostas.createUser = {data: {user: null}, error: {code: 'email_exists', status: 422, message: 'x'}};
  assert.deepEqual(await chamar(NOVO_USUARIO), {st: 400, j: {erro: 'Já existe um usuário com esse nome.'}});
  respostas.createUser = {data: {user: null}, error: {code: 'weak_password', status: 422, message: 'x'}};
  assert.match((await chamar(NOVO_USUARIO)).j.erro, /senha/i);
  respostas.createUser = {data: {user: null}, error: {code: 'unexpected_failure', status: 500, message: 'internal detail'}};
  const f = await chamar(NOVO_USUARIO);
  assert.equal(f.st, 502); assert.doesNotMatch(f.j.erro, /internal/);
  assert.ok(!nomes().includes('adm_salvar'));
  // o banco recusou: o usuário criado no Auth é apagado
  ordem = []; respostas.createUser = {data: {user: {id: NOVO}}, error: null}; respostas.adm_salvar = negado;
  assert.deepEqual(await chamar(NOVO_USUARIO), {st: 400, j: {erro: 'Mensagem do banco.'}});
  assert.deepEqual(ordem.at(-1), ['deleteUser', NOVO]);
  respostas.adm_salvar = () => { throw new TypeError('internal detail'); };
  ordem = [];
  const q = await chamar(NOVO_USUARIO);
  assert.equal(q.st, 500); assert.doesNotMatch(q.j.erro + registros.join(), /internal/);
  assert.deepEqual(ordem.at(-1), ['deleteUser', NOVO]);
});

test('alterar: usa o usuário guardado e grava só os quatro campos', async () => {
  assert.deepEqual(await chamar({acao: 'alterar', id: ALVO, usuario: 'outro', ativo: false, nome: 'Maria S', adm: false, cidades: ['jatai'], funcoes: ['alertas'], telas: 1}), {st: 200, j: {ok: true}});
  assert.deepEqual(ordem.at(-1), ['adm_salvar', {p_autor: ADM, p_alvo: ALVO, p: {nome: 'Maria S', adm: false, cidades: ['jatai'], funcoes: ['alertas']}}]);
  ordem = [];
  assert.equal((await chamar({acao: 'alterar', id: ALVO, nome: 'Maria', cidades: ['jatai'], funcoes: ['painel']})).st, 400);   // sem adm
  assert.equal((await chamar({acao: 'alterar', id: NOVO, nome: 'x', adm: true})).st, 404);
  assert.ok(!nomes().includes('adm_salvar'));
  respostas.adm_salvar = negado;
  assert.deepEqual(await chamar({acao: 'alterar', id: ALVO, nome: 'Maria', adm: true}), {st: 400, j: {erro: 'Mensagem do banco.'}});
});

test('senha: troca, encerra as sessões e registra só o nome da ação', async () => {
  const r = await chamar({acao: 'senha', id: ALVO});
  assert.equal(r.st, 200); assert.deepEqual(Object.keys(r.j), ['senha']);
  assert.deepEqual(ordem.slice(2), [
    ['updateUserById', {id: ALVO, password: r.j.senha}],
    ['adm_encerrar_sessoes', {p_alvo: ALVO}],
    ['adm_registrar', {p_autor: ADM, p_alvo: ALVO, p_acao: 'senha'}]]);
  ordem = [];
  assert.equal((await chamar({acao: 'senha', id: ALVO, senha: 'maria.souza1'})).st, 400);
  assert.equal((await chamar({acao: 'senha', id: NOVO})).st, 404);
  assert.ok(!nomes().includes('updateUserById'));
});

test('senha: falha do Auth não registra; falha depois da troca ainda entrega a senha', async () => {
  respostas.updateUserById = {data: null, error: {code: 'unexpected_failure', status: 500}};
  assert.equal((await chamar({acao: 'senha', id: ALVO})).st, 502);
  assert.ok(!nomes().includes('adm_registrar'));
  respostas.updateUserById = undefined; respostas.adm_encerrar_sessoes = quebrado; respostas.adm_registrar = quebrado;
  const r = await chamar({acao: 'senha', id: ALVO});
  assert.equal(r.st, 200); assert.equal(r.j.senha.length, 16); assert.match(r.j.aviso, /registro/i);
  assert.doesNotMatch(registros.join(), new RegExp(r.j.senha));
});

test('bloquear: banco, banimento e sessões, nesta ordem', async () => {
  assert.deepEqual(await chamar({acao: 'bloquear', id: ALVO}), {st: 200, j: {ok: true}});
  assert.deepEqual(ordem.slice(1), [
    ['adm_salvar', {p_autor: ADM, p_alvo: ALVO, p: {ativo: false}}],
    ['updateUserById', {id: ALVO, ban_duration: '876000h'}],
    ['adm_encerrar_sessoes', {p_alvo: ALVO}]]);
  respostas.adm_encerrar_sessoes = quebrado;
  assert.equal((await chamar({acao: 'bloquear', id: ALVO})).st, 200);
  // banimento falhou: as sessões são encerradas do mesmo jeito, e a tela fica sabendo
  ordem = []; respostas.updateUserById = {data: null, error: {status: 500}};
  assert.equal((await chamar({acao: 'bloquear', id: ALVO})).st, 502);
  assert.ok(nomes().includes('adm_encerrar_sessoes'));
  ordem = []; respostas.adm_salvar = negado;
  assert.deepEqual(await chamar({acao: 'bloquear', id: ALVO}), {st: 400, j: {erro: 'Mensagem do banco.'}});
  assert.deepEqual(nomes(), ['adm_salvar']);
});

test('desbloquear', async () => {
  assert.deepEqual(await chamar({acao: 'desbloquear', id: ALVO}), {st: 200, j: {ok: true}});
  assert.deepEqual(ordem.slice(1), [
    ['adm_salvar', {p_autor: ADM, p_alvo: ALVO, p: {ativo: true}}],
    ['updateUserById', {id: ALVO, ban_duration: 'none'}]]);
  // o banco já liberou: na lista o login aparece ativo, e o botão que aparece é o de bloquear
  respostas.updateUserById = {data: null, error: {status: 500}};
  assert.deepEqual(await chamar({acao: 'desbloquear', id: ALVO}), {st: 502, j: {erro: 'O acesso foi liberado, mas o serviço de login não confirmou. Se a pessoa não conseguir entrar, bloqueie e desbloqueie de novo em alguns minutos.'}});
});

test('excluir: primeiro o banco, depois o Auth', async () => {
  assert.deepEqual(await chamar({acao: 'excluir', id: ALVO}), {st: 200, j: {ok: true}});
  assert.deepEqual(ordem.slice(1), [['adm_excluir', {p_autor: ADM, p_alvo: ALVO}], ['deleteUser', ALVO]]);
  respostas.deleteUser = {data: null, error: {status: 500}};
  const r = await chamar({acao: 'excluir', id: ALVO});
  assert.equal(r.st, 502); assert.match(r.j.erro, /Authentication > Users/);
  ordem = []; respostas.adm_excluir = negado;
  assert.equal((await chamar({acao: 'excluir', id: ALVO})).st, 400);
  assert.deepEqual(nomes(), ['adm_excluir']);
});

test('auditoria e exportar', async () => {
  assert.deepEqual((await chamar({acao: 'auditoria'})).j, {registros: [{acao: 'criar'}]});
  assert.deepEqual(ordem.at(-1), ['adm_auditoria', {p_limite: 200}]);
  await chamar({acao: 'auditoria', limite: 20});
  assert.deepEqual(ordem.at(-1), ['adm_auditoria', {p_limite: 20}]);
  for (const limite of ['x', -1, 0, 1.5, 9999]) { await chamar({acao: 'auditoria', limite}); assert.deepEqual(ordem.at(-1)[1], {p_limite: 200}); }
  const e = (await chamar({acao: 'exportar'})).j;
  assert.deepEqual(e.usuarios, [PERFIL]); assert.ok(Date.parse(e.exportado_em));
});
