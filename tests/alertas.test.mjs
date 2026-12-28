// Partes de alertas.html e consulta.html que dependem do login: tira a função da página e roda com rede e acesso de mentira.
// Uso: node --test tests/alertas.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const ler = c => fs.readFileSync(new URL('../docs/' + c, import.meta.url), 'utf8');
const AL = ler('alertas.html'), CO = ler('consulta.js');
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

test('nenhuma cidade respondeu: a lista que já estava na tela continua, com aviso; sem lista, o recado de fora do ar', async () => {
  const roda = async (DADOS, erro) => {
    const feito = [], el = { classList: { toggle() {} }, toggleAttribute() {}, removeAttribute() {}, textContent: '' };
    await new Function('DADOS', 'AL', 'abrir', 'senha', 'VE', '$', 'tela', 'cab', 'semDados', 'render', 'TC', 'location', 'ULT_PLAN', 'PLAN_OK', 'TODAS', trecho(AL, 'async function carregar()', "$('go').onclick") + 'return carregar()')(
      DADOS, [], async () => { throw erro; }, () => ({}), true, () => el, () => {}, () => {}, () => feito.push('fora do ar'), () => feito.push('lista'), { revalidar: async () => 'ok' }, {}, 1, true, 'todas as cidades');
    return feito;
  };
  for (const erro of [new Error('sem arquivo'), Object.assign(new Error('chave'), { name: 'OperationError' })]) {   // com o login valendo, o arquivo que não abre é tratado como falta de dado
    const D = {}; assert.deepEqual(await roda(D, erro), ['lista']); assert.deepEqual(D._FALTA, ['todas as cidades']);
    assert.deepEqual(await roda(null, erro), ['fora do ar']);
  }
});

test('cidade que nunca abriu aparece como faltando; nenhuma aberta continua sendo erro', async () => {
  const d = await abrirDe({ adm: 1, sb: 1, c: {} }, { trindade: [1], anapolis: 'chave', _outras: 'rede' })();
  assert.deepEqual(ids(d), [1]); assert.deepEqual(d._FALTA, ['Anápolis', 'Outras operações']);
  await assert.rejects(abrirDe({ sb: 1, c: { trindade: 1 } }, { trindade: 'chave' })(), { name: 'OperationError' });
  await assert.rejects(abrirDe({ sb: 1, c: { trindade: 1 } }, { trindade: 'rede' })(), { name: 'Error' });
});

test('a falta de uma cidade aparece no aviso da fila e na planilha', () => {
  const avisos = (falta, atraso, op) => {
    const o = { trata: true, ligada: true, plan: true, doServidor: true, motivo: '', antes: '', ...op }, el = {};
    new Function('faltam', 'TODAS', 'esc', 'horaDados', 'DADOS', 'PARADO', 'TRATA', 'SEMT', 'ligada', 'PLAN_OK', 'PLAN_ERRO', 'ANTES', 'poe', '$', 'cfg', trecho(AL, 'function avisos()', 'function cab()') + 'avisos()')(
      () => falta, 'todas as cidades', String, () => '14:30', { t: Date.now() - atraso * 60000 }, 20 * 60000, o.trata, 'Este acesso não mostra quais alertas já foram tratados.', () => o.ligada, o.plan, o.motivo, o.antes, (e, h) => { e.h = h; }, id => (el[id] ||= {}), () => ({ doServidor: o.doServidor }));
    return el;
  };
  const texto = e => e.aviso.h.replace(/<br>/g, ' | ').replace(/<[^>]+>/g, '');
  assert.equal(avisos('', 3).aviso.hidden, true);
  assert.equal(texto(avisos('Anápolis', 3)), 'Não foi possível atualizar os alertas de Anápolis: a lista pode estar incompleta. Tentar de novo');
  assert.equal(texto(avisos('todas as cidades', 40)), 'Não foi possível atualizar. Mostrando os alertas das 14:30. Tentar de novo');
  assert.match(texto(avisos('Anápolis', 40)), /Anápolis.* \| Alertas atualizados pela última vez às 14:30\. A leitura da INLOG pode estar atrasada\.$/);
  assert.match(texto(avisos('', 3, { trata: false })), /^Este acesso não mostra/);
  assert.match(texto(avisos('', 3, { plan: false })), /não respondeu/);
  assert.match(texto(avisos('', 3, { plan: false, motivo: 'chave inválida' })), /^A planilha das tratativas recusou a consulta \(chave inválida\)\. Avise quem cuida da ligação\./);
  assert.equal(texto(avisos('', 3, { antes: 'Há mais 3 alertas.' })), 'Há mais 3 alertas. Ver últimas 30 horas');
  // o botão de ligar a planilha só existe quando a ligação não vem nos dados
  const liga = o => /data-cfg/.test(avisos('', 3, o).aviso.h + avisos('', 3, o).notas.h);
  assert.deepEqual([{}, { trata: false, ligada: false }, { ligada: false, doServidor: false }, { doServidor: false }].map(liga), [false, false, true, true]);
  assert.match(trecho(AL, "$('fPlan').onsubmit", 'function planilha('), /if\(faltam\(\)\)ruim\+=/);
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

const P = new Function(trecho(AL, 'function det(', 'function decodifica') + trecho(AL, '// >>> PURAS', '// <<< PURAS') + 'return {medido,veicNome,posto,horaCurta,filtra,ordena,seguinte,quemPosto,deAntes,motivoTxt}')();

test('medido e limite saem do texto da INLOG', () => {
  const M = (t, x) => { const d = P.medido(t, x); return [d.m, d.l, d.x]; };
  assert.deepEqual(M('Excesso de velocidade', 'Vel. Validar (km/h): 60 Tempo Validar (s): 5 Excesso cometido: 82'), ['82 km/h', 'limite 60', '']);
  assert.deepEqual(M('Excesso de velocidade', 'Velocidade parametrizada: 40,0 Velocidade executada: 52,5 Forma: Via local'), ['52,5 km/h', 'limite 40', 'Via local']);
  assert.deepEqual(M('Freada brusca', 'Desaceleração (km/h): 11 Desaceleração Max (km/h): 19'), ['19 km/h por s', 'limite 11', '']);
  assert.deepEqual(M('Excesso de rotação', 'Giro Validar (rpm): 2300 Tempo Validar (s): 5 Giro Máximo (rpm): 2571'), ['2.571 rpm', 'limite 2.300', '']);
  assert.deepEqual(M('Veículo ocioso', 'Tempo Validar (s): 600; 2465'), ['41 min', 'limite 10', '']);
  assert.deepEqual(M('Veículo ocioso', 'Tempo Validar (s): 600; 630'), ['10 min 30 s', 'limite 10 min', '']);   // menos de um minuto a mais: com os segundos, a conta fecha
  assert.deepEqual(M('Cerca', 'Forma: Grupo: Cercas - Forma: Saída da área Código da Forma: 12'), ['Saída da área', '', '']);
  assert.deepEqual(M('Outro', 'Texto que a INLOG mudou'), ['Texto que a INLOG mudou', '', '']); assert.deepEqual(M('Outro', null), ['', '', '']);
});

test('quem tratou é só o posto, conforme o turno da torre', () => {
  const as = (h, m) => P.posto(new Date(2026, 11, 24, h, m));
  assert.deepEqual([as(4, 0), as(15, 59), as(16, 0), as(23, 0), as(3, 59)], ['Torre, turno do dia', 'Torre, turno do dia', 'Torre, turno da noite', 'Torre, turno da noite', 'Torre, turno da noite']);
  assert.ok(!/setItem\('tc_operador'|ls\.[gs]et\('tc_operador'/.test(AL));
});

test('planilha: nome escrito à mão em tratativa antiga sai como o posto da hora em que foi feita', () => {
  const em = h => new Date(2026, 11, 24, h).getTime();
  assert.deepEqual([P.quemPosto('Torre, turno da noite', em(10)), P.quemPosto('FULANO', em(10)), P.quemPosto('Torre, turno do dia FULANO', em(20)), P.quemPosto('FULANO', null), P.quemPosto('', 'x')],
    ['Torre, turno da noite', 'Torre, turno do dia', 'Torre, turno da noite', 'Torre', 'Torre']);
});

test('virada do turno: o que ficou de antes continua sendo dito, com os críticos', () => {
  const O = [{ ini: 1, crit: true }, { ini: 2, crit: true }, { ini: 3 }];
  const t = (...a) => P.deAntes(...a).replace(/<[^>]+>/g, '');
  assert.equal(t(O, 'turno', false), 'Há mais 3 alertas de antes do turno, 2 críticos.');
  assert.equal(t(O.slice(0, 1), 'turno', false), 'Há mais 1 alerta de antes do turno, crítico.');
  assert.equal(t(O.slice(2), '12', true), 'Com esses filtros, há mais 1 alerta de antes das últimas 12 horas.');
  assert.equal(t([], 'turno', false), '');
  assert.match(trecho(AL, 'function render()', 'function vazio('), /ANTES=.*deAntes\(/);
});

test('hora do alerta, nome do veículo, ordem, filtro e foco', () => {
  const ag = new Date(2026, 11, 24, 2, 0).getTime();
  assert.deepEqual([[24, 1, 5], [23, 23, 59], [22, 20, 40]].map(([d, h, m]) => P.horaCurta(new Date(2026, 11, d, h, m).getTime(), ag)), ['01:05', 'ontem 23:59', '22/12 20:40']);
  assert.deepEqual(['14', 'PIPA-01', '', null].map(P.veicNome), ['Caminhão 14', 'PIPA-01', 'Caminhão sem número', 'Caminhão sem número']);
  const O = [{ k: 1, ini: 5, crit: false, ident: '114', placa: 'TST0A14', cid: 'jatai', tipo: 'A' }, { k: 2, ini: 9, crit: true, ident: '014', placa: '', cid: '', tipo: 'B' }, { k: 3, ini: 2, crit: true, ident: 'PIPA-01', placa: '', cid: '', tipo: 'A' }, { k: 4, ini: 1, crit: false, ident: '1', placa: '', cid: 'jatai', tipo: 'B' }];
  assert.deepEqual(P.ordena(O).map(o => o.k), [3, 2, 4, 1]); assert.equal(O[0].k, 1);
  const f = x => P.filtra(O, { busca: '', cid: '', crit: '', tipo: '', ...x }).map(o => o.k);
  assert.deepEqual([f({}), f({ busca: '14' }), f({ busca: ' 1' }), f({ busca: 'pipa' }), f({ busca: 'tst' }), f({ cid: '-' }), f({ cid: 'jatai', tipo: 'A' }), f({ crit: '1' }), f({ crit: '0' })], [[1, 2, 3, 4], [2], [1, 2, 4], [3], [1], [2, 3], [1], [2, 3], [1, 4]]);
  assert.deepEqual([P.seguinte([1, 2, 3], [2]), P.seguinte([1, 2, 3], [3]), P.seguinte([1, 2, 3, 4], [2, 3]), P.seguinte([7], [7]), P.seguinte([1, 2], [9])], [3, 2, 4, null, 1]);
});

test('repetidos do mesmo caminhão e tipo, com até 15 minutos entre um e outro, viram uma linha', () => {
  const m = x => x * 60000, a = (id, min, tipo, crit) => ({ id, ms: m(min), tipo, crit, ident: '7', placa: 'TST0A07', cid: 'jatai', bruto: 'b' + id });
  const O = new Function('AL', 'tratado', 'GAP', 'det', trecho(AL, 'function ocorrencias()', '// -----') + 'return ocorrencias()')([a(1, 0, 'A'), a(2, 15, 'A', true), a(3, 31, 'A'), a(4, 5, 'B'), a(5, 1, 'A')], id => id === 5, m(15), (t, b) => b);
  assert.deepEqual(O.map(o => [o.k, o.ids, o.n, !!o.crit, o.bruto]), [[1, [1, 2], 2, true, 'b2'], [4, [4], 1, false, 'b4'], [3, [3], 1, false, 'b3']]);
});

test('tratados hoje conta como a lista: três repetições tratadas juntas são uma', () => {
  const m = x => x * 60000, hoje = m(1000), a = (id, min, tipo) => ({ id, ms: m(min), tipo, ident: '7', placa: 'TST0A07' });
  const conta = (AL_, T) => new Function('AL', 'GAP', 'det', 'tratado', trecho(AL, 'function ocorrencias()', '// -----') + 'return contaTratados')(AL_, m(15), () => '', () => false)(T, hoje);
  const L = [a(1, 0, 'A'), a(2, 10, 'A'), a(3, 20, 'A'), a(4, 60, 'A'), a(5, 1, 'B')];
  assert.equal(conta(L, [[1, hoje], [2, hoje], [3, hoje]]), 1);
  assert.equal(conta(L, [[1, hoje], [2, hoje], [3, hoje], [4, hoje], [5, hoje]]), 3, 'marcados juntos: cada linha conta uma vez');
  assert.equal(conta(L, [[1, hoje], [2, hoje + 5]]), 2, 'a repetição que voltou à lista e foi tratada depois');
  assert.equal(conta(L, [[1, hoje - 1]]), 0, 'tratado ontem');
  assert.equal(conta(L, [[90, hoje], [91, hoje], [92, hoje + 5]]), 2, 'alerta que já saiu dos dados: pela hora da tratativa');
});

test('gravação recusada pela planilha mostra o motivo; falha de rede pede para tentar de novo', async () => {
  assert.equal(P.motivoTxt('chave inválida', false), 'A planilha recusou a gravação (chave inválida). O alerta continua na lista. Avise quem cuida da ligação com a planilha.');
  assert.equal(P.motivoTxt('', true), 'Não foi possível gravar. Os alertas continuam na lista. Tente de novo.');
  const gs = resp => new Function('cfg', 'fetch', trecho(AL, 'async function gs(', '\n') + '\nreturn gs({})')(() => ({ url: 'u', chave: 'c' }), async () => ({ json: async () => JSON.parse(resp) }));
  const motivo = async r => { try { await gs(r); } catch (e) { return e.recusa || ''; } };
  assert.deepEqual([await motivo('{"ok":false,"erro":"chave inválida"}'), await motivo('{"ok":false}'), await motivo('<html>')], ['chave inválida', '', '']);
  assert.match(trecho(AL, "$('fTrat').onsubmit", 'function guardaLocal'), /motivoTxt\(e\.recusa,n>1\)/);
});

test('tratativa: campos, ordem e textos que a planilha recebe', async () => {
  const cods = new Function(trecho(AL, 'const ACOES', 'const GAP') + 'return ACOES.map(a=>a[0])')();
  assert.deepEqual(cods, ['Motorista orientado (rádio/telefone)', 'Encarregado/supervisor acionado', 'Registrado para treinamento do motorista', 'Justificado pela operação', 'Falha de equipamento ou sinal', 'Outros (ver observação)']);
  const roda = async (marca, obs) => {
    const env = [], el = {}, $ = id => (el[id] ||= { value: '', textContent: '', focus() {}, setAttribute() {}, close() {}, open: true });
    $('tObs').value = obs;
    const o = { k: 5, ids: [5, 6], cid: '', ident: 'PIPA-01', placa: 'TST0A01', tipo: 'Freada brusca', crit: true, n: 2, ini: Date.now() - 600000, fim: Date.now() - 300000, det: 'd', bruto: 'b', local: '', lat: null, lon: null };
    new Function('$', 'TRATA', 'GRAV', 'ligada', 'alvo', 'escolhido', 'posto', 'CID', 'gs', 'janela', 'ALVO', 'LOCAL', 'SEL', 'guardaLocal', 'seguinte', 'naLista', 'render', 'foca', 'Telas', 'plural', 'document', 'OUTRO', 'VOLTA', 'ERRO', trecho(AL, "$('fTrat').onsubmit", '\nfunction guardaLocal'))(
      $, true, false, () => true, () => [o], n => marca[n], () => 'Torre, turno da noite', {}, async c => { env.push(JSON.stringify(c)); return {}; }, () => {}, [5], new Map(), new Set(), () => {}, () => null, () => [o], () => {}, () => {}, { avisar() {} }, n => n, { querySelector: () => ({ focus() {} }) }, cods[5], null, '');
    await $('fTrat').onsubmit({ preventDefault() {} }); return { env, el, o };
  };
  const { env, o } = await roda({ tAcao: cods[0], tProc: 'Não' }, '  =1+1  ');
  assert.equal(env[0], JSON.stringify({ acao: 'tratar', quem: 'Torre, turno da noite', acaoTomada: cods[0], procedente: 'Não', obs: '=1+1',
    itens: [{ ids: [5, 6], cid: 'Outras operações', veic: 'PIPA-01', placa: 'TST0A01', tipo: 'Freada brusca', crit: 'Crítico', qtd: 2, ini: o.ini, fim: o.fim, det: 'd', bruto: 'b', aguardou: 10, local: '', lat: null, lon: null }] }));
  let r = await roda({}, ''); assert.equal(r.env.length, 0); assert.deepEqual([r.el.eFeito.textContent, r.el.eProc.textContent], ['Escolha o que foi feito.', 'Marque se o alerta procede.']);
  r = await roda({ tAcao: cods[5], tProc: 'Sim' }, ' '); assert.equal(r.env.length, 0); assert.equal(r.el.eObs.textContent, 'Escreva o que foi feito.');
});

test('planilha do turno: vinte colunas, e texto com cara de fórmula entra como texto', async () => {
  const f = new Function('mapa', 'CID', 'TRATA', 'SEMT', 'dh', 'ocorrencias', 'quemPosto', trecho(AL, 'function planilha(', '// ------') + 'return planilha')((a, b) => a + ',' + b, CID, true, '', String, () => [], P.quemPosto);
  const x = await f(0, 9, [{ ids: '3', ini: 1, obs: '=1+1', em: new Date(2026, 11, 24, 10).getTime(), quem: 'NOME ANTIGO', acao: '+2', lat: 1, lon: 2 }], false).text();
  assert.ok(x.includes('<is><t xml:space="preserve">=1+1</t></is>') && x.includes('<is><t xml:space="preserve">+2</t></is>'));
  assert.ok(!x.includes('NOME ANTIGO')); assert.equal(x.split('Torre, turno do dia').length - 1, 2, 'na linha e no resumo');
  assert.deepEqual(x.match(/<f>.*?<\/f>/g), ['<f>HYPERLINK(&quot;1,2&quot;,&quot;ver no mapa&quot;)</f>']);
  assert.equal(/<row r="1">(.*?)<\/row>/.exec(x)[1].match(/<c /g).length, 20);
});

test('a página não se recarrega sozinha com janela aberta, texto digitado, alerta marcado ou gravação em curso', async () => {
  const bloco = trecho(AL, 'const aberto=', 'setInterval(()=>{if(!aberto()') + trecho(AL, 'setInterval(async()=>{', '// abertura:');
  const roda = async (o = {}, meio) => {
    let n = 0, f; const v = { fBusca: '', usr: '', pw: '', ...o }, S = new Set(o.sel || []);
    new Function('GRAV', 'aberta', 'SEL', '$', 'setInterval', 'fetch', 'location', 'VERSAO', bloco)(!!o.grav, () => o.janela, S, i => ({ value: v[i] }), g => { f = g; }, async () => { if (meio) meio(v, o); return { text: async () => "const VERSAO='2'" }; }, { pathname: '/', reload: () => { n++; } }, o.versao || '1');
    await f(); return n;
  };
  assert.equal(await roda(), 1); assert.equal(await roda({ versao: '2' }), 0);
  for (const o of [{ janela: {} }, { fBusca: '14' }, { usr: 'a' }, { pw: 'a' }, { sel: [1] }, { grav: true }]) assert.equal(await roda(o), 0, JSON.stringify(o));
  assert.equal(await roda({}, v => { v.fBusca = '1'; }), 0); assert.equal(await roda({}, (v, o) => { o.janela = {}; }), 0);   // começou a digitar enquanto a resposta vinha
});

test('consulta de endereço confirma o login antes de abrir a última coleta e vigia mudanças', async () => {
  const roda = async (antes, depois, r, trava) => {
    let g = antes; const feito = [];
    const TC = { acesso: () => g, pode: (a, c) => !!(a.adm || a.c[c]), revalidar: async () => { feito.push('confirma'); if (trava) return new Promise(() => {}); g = depois; return r; }, abrir: async () => { feito.push('abre'); return { ruas: [1], at: '10:00' }; } };
    const f = new Function('TC', 'CX', 'RAW', 'preDe', 'fetch', 'location', 'setTimeout', 'atualiza', 'let HVEZ=0,HQ=0,ULT=null,DD=null,ACESSO="",FALHOU=false;' + trecho(CO, 'let CONF=null', '/* ---------- mapa') + 'return carregaHoje().then(()=>({ULT,ACESSO}))');
    return { ...await f(TC, { s: 'jatai' }, 'x', () => '', async () => ({ ok: true, json: async () => ({}) }), { reload: () => feito.push('recarrega') }, (f, ms) => { assert.ok(ms <= 3000); setImmediate(() => setImmediate(f)); }, () => {}), feito };
  };
  const g = { sb: 1, c: { jatai: 1 } };
  assert.deepEqual((await roda(null, g, 'ok')).feito.slice(0, 2), ['confirma', 'recarrega']);          // 25 horas sem confirmar: recarrega antes de a pessoa digitar
  assert.deepEqual(await roda(g, g, 'ok'), { ULT: [1], ACESSO: 'ok', feito: ['confirma', 'abre'] });
  assert.deepEqual(await roda(g, g, '', true), { ULT: [1], ACESSO: 'ok', feito: ['confirma', 'abre'] });          // serviço mudo: espera no máximo 3 segundos
  assert.deepEqual(await roda(g, null, 'inativo'), { ULT: null, ACESSO: 'fora', feito: ['confirma'] });         // bloqueado
  assert.deepEqual(await roda(g, g, 'offline'), { ULT: [1], ACESSO: 'ok', feito: ['confirma', 'abre'] });          // serviço fora do ar
  assert.match(CO, /TC\.vigiar\(\(\)\s*=>\s*location\.reload\(\)\)/);
});
