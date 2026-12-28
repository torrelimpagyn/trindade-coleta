// Regras puras das funções do servidor. Uso: node --test tests/regras.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import * as R from '../supabase/functions/coletor/regras.js';

const ler = c => readFileSync(new URL('../' + c, import.meta.url));
const chaves = () => [
  ...R.CIDADES.filter(c => c !== '_outras').map(c => ({cidade: c, funcao: 'painel', senha: 'p-' + c})),
  ...R.CIDADES.map(c => ({cidade: c, funcao: 'alertas', senha: 'a-' + c}))];
const PLANILHA = {url: 'https://script.google.com/macros/s/exemplo/exec', chave: 'inventada'};
const comum = (mais = {}) => ({usuario: 'Maria Souza', nome: ' Maria  Souza ', adm: false, cidades: ['anapolis'], funcoes: ['painel', 'rotas'], telas: 1, ...mais});
const recusa = (r, trecho) => { assert.equal(r.ok, false); assert.equal(typeof r.erro, 'string'); assert.match(r.erro, trecho); };

test('listas: iguais às do coletor e às do SQL', () => {
  const doColetor = Object.keys(JSON.parse(ler('coletor/cidades.json')));
  assert.deepEqual([...R.CIDADES], [...doColetor.sort(), '_outras'].sort((a, b) => R.CIDADES.indexOf(a) - R.CIDADES.indexOf(b)));
  assert.equal(R.CIDADES.length, 13);
  const sql = ler('supabase/001_esquema.sql').toString('utf8'), sql3 = ler('supabase/003_telas.sql').toString('utf8');
  const listaSql = (f, t = sql) => t.match(new RegExp('function privado\\.' + f + '\\(\\)[\\s\\S]*?array\\[([\\s\\S]*?)\\]'))[1].match(/'([^']+)'/g).map(x => x.slice(1, -1));
  assert.deepEqual(listaSql('lista_cidades'), [...R.CIDADES]);
  assert.deepEqual(listaSql('lista_funcoes', sql3), [...R.FUNCOES]);
  assert.deepEqual(listaSql('lista_funcoes').filter(f => !R.FUNCOES.includes(f)), []);   // nada do que já está gravado deixou de valer
  const naSincronizar = ler('supabase/002_etapa2.sql').toString('utf8').match(/v_item ->> 'funcao', ''\) <> all \(array\[([^\]]*)\]/)[1].match(/'([^']+)'/g).map(x => x.slice(1, -1));
  assert.deepEqual([...R.FUNCOES_CHAVE], ['painel', 'hist', 'alertas']);
  assert.deepEqual(naSincronizar, [...R.FUNCOES_CHAVE]);
});

test('normUsuario e emailInterno', () => {
  assert.equal(R.normUsuario('  João  Silva '), 'joao.silva');
  assert.equal(R.normUsuario('joao silva'), 'joao.silva');
  assert.equal(R.normUsuario('ÇÃO_1-b'), 'cao_1-b');
  assert.equal(R.normUsuario(undefined), '');
  // ponto só separa: nunca nas pontas nem dobrado
  for (const [de, para] of [['J. Silva', 'j.silva'], ['.ana', 'ana'], ['ana.', 'ana'], ['a..b', 'a.b'], ['ana . lima', 'ana.lima'], ['...', '']]) assert.equal(R.normUsuario(de), para, de);
  assert.equal(R.emailInterno('João Silva', 'x.invalid'), 'joao.silva@x.invalid');
});

test('validarCarga', () => {
  assert.equal(chaves().length, 25);
  assert.equal(R.validarCarga({chaves: chaves(), tratativas: PLANILHA}).ok, true);
  assert.equal(R.validarCarga({chaves: chaves()}).ok, true);
  const com = item => ({chaves: [...chaves().slice(1), item]});
  recusa(R.validarCarga(com({cidade: 'x', funcao: 'painel', senha: 's'})), /cidade/i);
  recusa(R.validarCarga(com({cidade: 'trindade', funcao: 'hist', senha: 's'})), /função/i);
  recusa(R.validarCarga(com({cidade: '_outras', funcao: 'painel', senha: 's'})), /função/i);
  recusa(R.validarCarga(com({cidade: 'trindade', funcao: 'painel', senha: ''})), /senha/i);
  recusa(R.validarCarga(com({cidade: 'trindade', funcao: 'painel', senha: 5})), /senha/i);
  recusa(R.validarCarga(com(chaves()[1])), /repetida/i);
  recusa(R.validarCarga({chaves: Array(41).fill(chaves()[0])}), /40/);
  for (const ruim of [null, 'texto', [], {}, {chaves: []}, {chaves: {}}, {chaves: [null]}]) assert.equal(R.validarCarga(ruim).ok, false);
  recusa(R.validarCarga({chaves: chaves(), tratativas: {...PLANILHA, url: 'https://exemplo.invalid/macros/s/'}}), /planilha/i);
  recusa(R.validarCarga({chaves: chaves(), tratativas: {url: PLANILHA.url}}), /planilha/i);
  recusa(R.validarCarga({chaves: chaves(), tratativas: null}), /planilha/i);
});

test('validarCarga: a carga nova, com prontas, aceita a chave de hist das cidades', () => {
  const nova = (mais = {}) => ({chaves: [...chaves(), ...R.CIDADES.filter(c => c !== '_outras').map(c => ({cidade: c, funcao: 'hist', senha: 'h-' + c}))], prontas: [], ...mais});
  assert.equal(nova().chaves.length, 37);
  for (const prontas of [[], ['trindade'], [...R.CIDADES]]) assert.deepEqual(R.validarCarga(nova({prontas, tratativas: PLANILHA})), {ok: true});
  assert.equal(R.validarCarga({chaves: chaves(), prontas: []}).ok, true);   // sem hist também vale
  recusa(R.validarCarga({chaves: nova().chaves}), /função/i);
  recusa(R.validarCarga({chaves: [{cidade: '_outras', funcao: 'hist', senha: 's'}], prontas: []}), /função/i);
  recusa(R.validarCarga({chaves: [{cidade: 'trindade', funcao: 'tratar', senha: 's'}], prontas: []}), /função/i);
  recusa(R.validarCarga(nova({chaves: [...nova().chaves, {cidade: 'trindade', funcao: 'hist', senha: 's'}]})), /repetida/i);
  for (const prontas of [null, 'trindade', {}, ['x'], [null], [5], Array(14).fill('trindade')]) recusa(R.validarCarga(nova({prontas})), /prontas/i);
  assert.equal(R.validarCarga({chaves: [], prontas: ['trindade']}).ok, false);
});

test('o erro de validarCarga nunca repete o que foi recebido', () => {
  const boa = chaves()[0];
  for (const carga of [{chaves: [{cidade: 'valor-recebido', funcao: 'painel', senha: 'valor-recebido'}]}, {chaves: [{...boa, funcao: 'valor-recebido'}], prontas: []}, {chaves: [boa], prontas: ['valor-recebido']}])
    assert.doesNotMatch(R.validarCarga(carga).erro, /valor-recebido/);
});

test('iguais e tokenConfere', () => {
  assert.equal(R.iguais('abc', 'abc'), true);
  assert.equal(R.iguais('abc', 'abd'), false);
  assert.equal(R.iguais('abc', 'abcd'), false);
  assert.equal(R.iguais('abcd', 'abc'), false);
  const t = 'a1'.repeat(16);
  for (const [a, b] of [['', ''], [undefined, undefined], [null, null], ['', t], [null, t], [t, ''], [t, undefined]]) assert.equal(R.tokenConfere(a, b), false);
  assert.equal(R.tokenConfere('a'.repeat(31), 'a'.repeat(31)), false);
  assert.equal(R.tokenConfere(t, t), true);
  assert.equal(R.tokenConfere(t.slice(0, -1) + 'x', t), false);
  assert.equal(R.tokenConfere(t + 'a', t), false);
});

test('chaveDefault: só a entrada default, sem erro com texto ruim', () => {
  assert.equal(R.chaveDefault('{"default":"k","outra":"z"}'), 'k');
  for (const ruim of [undefined, '', 'x', 'null', '[]', '{}', '{"default":""}', '{"default":5}', '{"outra":"z"}']) assert.equal(R.chaveDefault(ruim), '');
});

test('validarUsuario', () => {
  assert.deepEqual(R.validarUsuario(comum()), {ok: true, limpo: {usuario: 'maria.souza', nome: 'Maria Souza', adm: false, cidades: ['anapolis'], funcoes: ['painel', 'rotas']}});
  for (const usuario of ['ab', ' é ', '', undefined, 'maria@x', 'maria/souza', 'a'.repeat(61), '---', '_-_', '....']) recusa(R.validarUsuario(comum({usuario})), /usuário/i);
  recusa(R.validarUsuario(comum({nome: '  '})), /nome/i);
  recusa(R.validarUsuario(comum({nome: 'a'.repeat(81)})), /nome/i);
  assert.equal(R.validarUsuario(comum({usuario: 'J. Silva'})).limpo.usuario, 'j.silva');
  // só texto: número, lista e objeto não viram nome
  for (const v of [12345, {a: 1}, ['maria'], true, null]) { recusa(R.validarUsuario(comum({nome: v})), /nome/i); recusa(R.validarUsuario(comum({usuario: v})), /usuário/i); }
  // caracteres que não aparecem na tela saem do nome; só com eles, o nome está vazio
  for (const c of ['\u200b', '\u202e', '\u00ad', '\u0000', '\ufeff']) {
    assert.equal(R.validarUsuario(comum({nome: 'Ma' + c + 'ria' + c})).limpo.nome, 'Maria', c.codePointAt(0).toString(16));
    recusa(R.validarUsuario(comum({nome: c + ' ' + c})), /nome/i);
  }
  assert.equal(R.validarUsuario(comum({nome: 'Maria\tSouza \u200b Lima'})).limpo.nome, 'Maria Souza Lima');
  recusa(R.validarUsuario(comum({cidades: ['anapolis', 'goiania']})), /cidade/i);
  recusa(R.validarUsuario(comum({cidades: 'anapolis'})), /cidade/i);
  recusa(R.validarUsuario(comum({funcoes: ['painel', 'adm']})), /função/i);
  recusa(R.validarUsuario(comum({cidades: ['anapolis', '_outras']})), /Veículos sem cidade/);
  assert.equal(R.validarUsuario(comum({cidades: ['_outras'], funcoes: ['alertas']})).ok, true);
  assert.deepEqual(R.validarUsuario(comum({adm: true, cidades: ['goiania'], funcoes: 'x'})).limpo, {usuario: 'maria.souza', nome: 'Maria Souza', adm: true, cidades: [], funcoes: []});
  recusa(R.validarUsuario(comum({funcoes: ['painel', 'rotas', 'tratar']})), /Tratar/);
  recusa(R.validarUsuario(comum({funcoes: []})), /tela/i);
  recusa(R.validarUsuario(comum({cidades: []})), /cidade/i);
  for (const tela of [['painel', 'rotas'], ['hist']]) recusa(R.validarUsuario(comum({cidades: ['_outras'], funcoes: [...tela, 'alertas']})), /pelo menos uma cidade/i);
  // a Consulta não depende das cidades do login: quem só vê veículos sem cidade continua com ela
  assert.equal(R.validarUsuario(comum({cidades: ['_outras'], funcoes: ['alertas', 'endereco']})).ok, true);
  for (const adm of [undefined, 'true', 1]) recusa(R.validarUsuario(comum({adm})), /administrador/i);
  recusa(R.validarUsuario(null), /./);
  // repetidos somem e a ordem é sempre a da lista
  assert.deepEqual(R.validarUsuario(comum({cidades: ['jatai', 'anapolis', 'jatai'], funcoes: ['alertas', 'rotas', 'painel']})).limpo.cidades, ['anapolis', 'jatai']);
});

test('validarUsuario: cada tela é liberada sozinha', () => {
  for (const funcoes of [['painel', 'rotas'], ['painel', 'cidades'], ['painel', 'rotas', 'cidades'], ['hist'], ['alertas'], ['endereco'], [...R.FUNCOES]])
    assert.deepEqual(R.validarUsuario(comum({funcoes: [...funcoes].reverse()})).limpo.funcoes, funcoes);
  // "painel" são os dados do dia: só vai com Rotas ou Cidades, e elas não abrem sem ele. Vindo sozinho, o pedido é de uma tela aberta antes desta mudança.
  for (const funcoes of [['painel'], ['painel', 'hist', 'alertas'], ['rotas'], ['cidades', 'hist']]) recusa(R.validarUsuario(comum({funcoes})), /Atualize a página/);
  // a tela antiga não conhece as permissões novas e as tiraria sem avisar: sem a marca da tela nova, nada é gravado
  for (const funcoes of [['alertas'], ['alertas', 'tratar'], ['painel', 'rotas']]) recusa(R.validarUsuario(comum({funcoes, telas: undefined})), /Atualize a página/);
  assert.equal('telas' in R.validarUsuario(comum()).limpo, false);
});

test('senhaAceita', () => {
  assert.equal(R.senhaAceita('Kf7wPz3mRt', 'joao.silva').ok, true);
  recusa(R.senhaAceita('Kf7wPz3mR', 'joao.silva'), /10/);
  recusa(R.senhaAceita(undefined, 'joao.silva'), /10/);
  recusa(R.senhaAceita('joao.silva#77', 'joao.silva'), /usuário/i);
  recusa(R.senhaAceita('x9JoãoSilva77', 'joao.silva'), /usuário/i);
  for (const s of ['quebec12345', '1234567890', 'Quebec@2026', 'aaaaaaaaaaaa', 'abababababab']) recusa(R.senhaAceita(s, 'joao.silva'), /fácil/i);
  // cidades da operação e sequências do teclado e do alfabeto, nos dois sentidos, sozinhas ou com números
  for (const s of ['trindade2026', 'Goiania2026', 'Goiânia@2026', 'Santa Vitória 26', 'cidade-ocidental1', 'abcdefghij', 'qwertyuiop', 'Qwerty123456', 'poiuytrewq', 'asdfgh2026', 'quebecqwerty1', 'zyxwvuts99'])
    recusa(R.senhaAceita(s, 'joao.silva'), /fácil/i);
  for (const s of ['Trindade-Kf7wPz', 'Caminhao-Azul-77', '7493#8502xy!']) assert.equal(R.senhaAceita(s, 'joao.silva').ok, true, s);
  recusa(R.senhaAceita('Kf7wPz3mRt'.repeat(8), 'joao.silva'), /72/);
});

test('gerarSenha', () => {
  const vistas = new Set();
  for (let i = 0; i < 2000; i++) {
    const s = R.gerarSenha();
    assert.match(s, /^(?=.*[a-zA-Z])(?=.*\d)[a-zA-Z0-9]{16}$/);
    assert.doesNotMatch(s, /[0Oo1lI]/);
    assert.equal(R.senhaAceita(s, 'joao.silva').ok, true);
    vistas.add(s);
  }
  assert.equal(vistas.size, 2000);
});

test('senhaRecente: senha digitada há até 30 minutos', () => {
  const agora = 1_800_000_000, com = (...amr) => ({amr});
  assert.equal(R.senhaRecente(com({method: 'password', timestamp: agora - 1800}), agora), true);
  assert.equal(R.senhaRecente(com({method: 'password', timestamp: agora - 1801}), agora), false);
  assert.equal(R.senhaRecente(com({method: 'token_refresh', timestamp: agora}, {method: 'password', timestamp: agora - 5}), agora), true);
  assert.equal(R.senhaRecente(com({method: 'otp', timestamp: agora}), agora), false);
  assert.equal(R.senhaRecente(com({method: 'password'}), agora), false);
  assert.equal(R.senhaRecente(com({method: 'password', timestamp: String(agora)}), agora), false);
  assert.equal(R.senhaRecente(com({method: 'password', timestamp: agora + 3600}), agora), false);
  assert.equal(R.senhaRecente(com('password', null), agora), false);
  for (const c of [{}, null, undefined, {amr: 'password'}]) assert.equal(R.senhaRecente(c, agora), false);
});

test('exigeSenhaRecente', () => {
  for (const a of ['listar', 'auditoria', 'exportar']) assert.equal(R.exigeSenhaRecente(a), false);
  for (const a of ['criar', 'alterar', 'senha', 'bloquear', 'desbloquear', 'excluir', 'qualquer', undefined, '']) assert.equal(R.exigeSenhaRecente(a), true);
});

test('as duas cópias de regras.js são idênticas', () => {
  const h = f => createHash('sha256').update(ler('supabase/functions/' + f + '/regras.js')).digest('hex');
  assert.equal(h('coletor'), h('usuarios'));
});
