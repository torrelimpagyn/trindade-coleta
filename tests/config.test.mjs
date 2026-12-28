// Testes das funções puras de docs/config.js (trecho entre PURAS-INI e PURAS-FIM).
// Uso: node --test tests/config.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as R from '../supabase/functions/usuarios/regras.js';

const t = fs.readFileSync(new URL('../docs/config.js', import.meta.url), 'utf8');
const P = new Function(/\/\*PURAS-INI\*\/([\s\S]+)\/\*PURAS-FIM\*\//.exec(t)[1] + ';return {CIDADES,FUNCOES,telasDe,regraForm,corpoForm,cidadesTxt,funcoesTxt,descreve,leResposta,quandoTxt,semConfirmar,quemTxt}')();
const todas = P.CIDADES.map(c => c[0]), CAIXAS = ['rotas', 'cidades', 'hist', 'alertas', 'tratar', 'endereco', 'outras'];
const marcas = (tem = [], o = {}) => ({ adm: false, tem, lugares: [], ...o });

test('listas iguais às do servidor', () => {
  assert.deepEqual([...todas, '_outras'], R.CIDADES);
  assert.deepEqual(['painel', ...P.FUNCOES.map(f => f[0])], R.FUNCOES);   // "painel" não tem caixa: vai junto com Rotas e Cidades
});

test('regraForm: o que depende de outra caixa fica travado e desmarcado', () => {
  let r = P.regraForm(marcas(['hist', 'tratar', 'outras']));
  assert.deepEqual([r.tratar, r.outras], [{ v: false, trava: true }, { v: false, trava: true }]);
  assert.deepEqual(r.hist, { v: true, trava: false });   // cada tela é liberada sozinha
  r = P.regraForm(marcas([...CAIXAS]));
  for (const k of CAIXAS) assert.deepEqual(r[k], { v: true, trava: false }, k);
  for (const k of ['rotas', 'cidades', 'hist', 'alertas', 'endereco']) assert.equal(P.regraForm(marcas([]))[k].trava, false, k);
});

test('regraForm: administrador trava as outras caixas sem perder o que estava marcado', () => {
  const r = P.regraForm(marcas(['rotas', 'hist'], { adm: true }));
  for (const k of CAIXAS) assert.equal(r[k].trava, true, k);
  assert.equal(r.rotas.v, true); assert.equal(r.hist.v, true);
});

test('corpoForm: monta o pedido que o servidor aceita', () => {
  const c = P.corpoForm(' Ana  Lima ', marcas(['rotas', 'hist', 'alertas', 'outras'], { lugares: ['jatai'] }));
  assert.deepEqual(c, { nome: 'Ana Lima', adm: false, cidades: ['jatai', '_outras'], funcoes: ['painel', 'rotas', 'hist', 'alertas'], telas: 1 });
  // qualquer combinação de caixas com uma cidade e uma tela é aceita, e volta igual para o formulário
  for (let n = 1; n < 2 ** CAIXAS.length; n++) {
    const tem = CAIXAS.filter((_, i) => n >> i & 1), r = P.regraForm(marcas(tem)), c = P.corpoForm('Ana', marcas(tem, { lugares: ['jatai'] })), vale = CAIXAS.filter(k => k !== 'outras' && r[k].v);
    assert.equal(R.validarUsuario({ ...c, usuario: 'ana' }).ok, vale.length > 0, tem.join());
    assert.deepEqual(P.telasDe(c.funcoes), vale, tem.join());
  }
  assert.deepEqual(P.corpoForm('Bia', marcas(['rotas'], { adm: true, lugares: ['jatai'] })), { nome: 'Bia', adm: true, cidades: [], funcoes: [] });
  assert.deepEqual(P.corpoForm('Bia', marcas(['tratar', 'outras'])).funcoes, []);
});

test('mudança no próprio acesso: a página espera o formulário aberto; login encerrado sai na hora', () => {
  const linha = /  const refaz = [^\n]+/.exec(t)[0], roda = (r, { ocup = false, nova = false, form = false, adm = true }) => {
    const feito = [];
    new Function('OCUPADO', '$', 'TC', 'location', 'setTimeout', 'r', linha + '\nrefaz(r)')(ocup, i => ({ open: { dNova: nova, dForm: form }[i] }), { podeFuncao: () => adm }, { reload: () => feito.push('recarrega') }, () => feito.push('espera'), r);
    return feito.join();
  };
  assert.equal(roda('ok', {}), 'recarrega'); for (const o of [{ ocup: true }, { nova: true }, { form: true }]) assert.equal(roda('ok', o), 'espera');
  assert.equal(roda('ok', { form: true, adm: false }), 'recarrega'); assert.equal(roda('inativo', { form: true, adm: false }), 'recarrega'); assert.equal(roda('inativo', { nova: true }), 'espera');
});

test('com o config.html anterior ainda em cópia no navegador, a página pede para recarregar em vez de ficar em branco', () => {
  const linha = /  if \(!\$\('fTel'\)\)[^\n]+/.exec(t)[0], sub = { textContent: '' };
  new Function('$', linha)(i => i === 'sub' ? sub : null); assert.match(sub.textContent, /Recarregue/);
});

test('telasDe: o login gravado antes de as telas serem separadas mostra o que ele abria', () => {
  assert.deepEqual(P.telasDe(['painel']), ['rotas', 'cidades', 'endereco']);
  assert.deepEqual(P.telasDe(['painel', 'hist', 'alertas', 'tratar']), ['rotas', 'cidades', 'hist', 'alertas', 'tratar', 'endereco']);
  assert.deepEqual(P.telasDe(['painel', 'cidades']), ['cidades']);
  assert.deepEqual(P.telasDe(['hist']), ['hist']); assert.deepEqual(P.telasDe(undefined), []);
});

test('textos da lista', () => {
  assert.equal(P.cidadesTxt({ adm: true, cidades: [] }), 'Todas');
  assert.equal(P.cidadesTxt({ adm: false, cidades: todas }), 'Todas');
  assert.equal(P.cidadesTxt({ adm: false, cidades: [...todas, '_outras'] }), 'Todas e veículos sem cidade');
  assert.equal(P.cidadesTxt({ adm: false, cidades: ['anapolis', 'jatai', '_outras'] }), 'Anápolis, Jataí e veículos sem cidade');
  assert.equal(P.cidadesTxt({ adm: false, cidades: ['_outras'] }), 'Veículos sem cidade');
  assert.equal(P.cidadesTxt({ adm: false, cidades: [] }), 'Nenhuma');
  assert.equal(P.funcoesTxt({ adm: true, funcoes: [] }), 'Administrador');
  assert.equal(P.funcoesTxt({ adm: false, funcoes: ['alertas', 'painel', 'rotas', 'tratar'] }), 'Rotas, Alertas, Tratar alertas');
  assert.equal(P.funcoesTxt({ adm: false, funcoes: ['endereco'] }), 'Consulta de endereço');
  assert.equal(P.funcoesTxt({ adm: false, funcoes: [] }), 'Nenhuma');
});

test('descreve: diz só o que mudou', () => {
  const u = { nome: 'Ana', adm: false, ativo: true, cidades: ['jatai'], funcoes: ['painel', 'rotas'] };
  assert.equal(P.descreve({ acao: 'criar', depois: u }), 'Criou o login. Cidades: Jataí. Telas: Rotas.');
  assert.equal(P.descreve({ acao: 'alterar', antes: u, depois: { ...u, cidades: ['jatai', 'anapolis'] } }), 'Alterou. Cidades: de Jataí para Anápolis, Jataí.');
  assert.equal(P.descreve({ acao: 'alterar', antes: u, depois: { ...u, nome: 'Ana Lima', adm: true, cidades: [], funcoes: [] } }),
    'Alterou. Nome: de Ana para Ana Lima. Cidades: de Jataí para Todas. Telas: de Rotas para Administrador.');
  // registro de antes da separação: não aparece como mudança o que a pessoa já abria
  assert.equal(P.descreve({ acao: 'alterar', antes: { ...u, funcoes: ['painel'] }, depois: { ...u, funcoes: ['painel', 'rotas', 'cidades', 'endereco'] } }), 'Salvou sem mudar nada.');
  assert.equal(P.descreve({ acao: 'alterar', antes: u, depois: { ...u } }), 'Salvou sem mudar nada.');
  assert.equal(P.descreve({ acao: 'senha', antes: null, depois: null }), 'Gerou uma senha nova.');
  assert.equal(P.descreve({ acao: 'bloquear' }), 'Bloqueou o acesso.');
  assert.equal(P.descreve({ acao: 'desbloquear' }), 'Desbloqueou o acesso.');
  assert.equal(P.descreve({ acao: 'excluir', antes: u }), 'Excluiu o login.');
  assert.equal(P.descreve({ acao: 'resgate' }), 'Resgate feito direto no banco.');
  assert.equal(P.descreve({ acao: 'outra coisa' }), 'outra coisa');
});

test('leResposta: o que fazer com cada resposta do serviço', () => {
  const FORA = 'Serviço de login fora do ar. Tente de novo em alguns minutos.';
  assert.deepEqual(P.leResposta(200, { ok: true }), { ok: true });
  assert.deepEqual(P.leResposta(401, { erro: 'confirme_senha' }), { confirme: true });
  assert.deepEqual(P.leResposta(401, { erro: 'Entre de novo.' }), { confere: true, erro: 'Entre de novo.' });
  assert.deepEqual(P.leResposta(401, { code: 401, message: 'x' }), { confere: true, erro: FORA });
  assert.deepEqual(P.leResposta(403, { erro: 'Área restrita a administradores.' }), { confere: true, erro: 'Área restrita a administradores.' });
  assert.deepEqual(P.leResposta(400, { erro: 'Marque pelo menos uma cidade.' }), { erro: 'Marque pelo menos uma cidade.' });
  assert.deepEqual(P.leResposta(500, { erro: 'configuracao' }), { erro: FORA });
  for (const [st, j] of [[540, null], [402, { message: 'x' }], [429, null], [500, { erro: 7 }]]) assert.deepEqual(P.leResposta(st, j), { erro: FORA });
  // sem resposta que sirva, o pedido pode ter sido feito
  for (const [st, j] of [[0, null], [200, null], [502, null], [504, null], [546, { code: 'WORKER_LIMIT' }]]) assert.deepEqual(P.leResposta(st, j), { erro: FORA, duvida: true });
  assert.deepEqual(P.leResposta(502, { erro: 'O acesso foi cortado.' }), { erro: 'O acesso foi cortado.' });
});

test('semConfirmar: a mensagem diz o que conferir; ação que só lê não tem', () => {
  assert.match(P.semConfirmar('criar'), /Não deu para confirmar.*lista.*Nova senha/);
  assert.match(P.semConfirmar('senha'), /pode ter sido trocada.*Gere outra/);
  for (const a of ['alterar', 'bloquear', 'desbloquear', 'excluir']) assert.match(P.semConfirmar(a), /Não deu para confirmar.*lista/, a);
  for (const a of ['listar', 'auditoria', 'exportar']) assert.equal(P.semConfirmar(a), '');
});

test('quemTxt: o nome vem com o usuário, que é único', () => {
  assert.equal(P.quemTxt('Maria', 'maria.souza'), 'Maria (maria.souza)');
  assert.equal(P.quemTxt('joao', 'joao'), 'joao');
  assert.equal(P.quemTxt('SQL Editor', null), 'SQL Editor');
  assert.equal(P.quemTxt(null, 'joao'), 'joao'); assert.equal(P.quemTxt(null, undefined), '');
});

test('quandoTxt: dia e hora', () => {
  assert.match(P.quandoTxt('2026-12-25T12:05:00Z'), /^25\/12\/2026 \d\d:\d\d$/);
  assert.equal(P.quandoTxt('x'), '');
});
