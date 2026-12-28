// Partes de alertas.html e consulta.html que dependem do login: tira a função da página e roda com rede e acesso de mentira.
// Uso: node --test tests/alertas.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createHash } from 'node:crypto';

const ler = c => fs.readFileSync(new URL('../docs/' + c, import.meta.url), 'utf8');
const AL = ler('alertas.html'), CO = ler('consulta.js');
const trecho = (t, ini, fim) => { const a = t.indexOf(ini), b = t.indexOf(fim, a); assert.ok(a >= 0 && b > a, 'trecho não encontrado: ' + ini); return t.slice(a, b); };
const CID = { trindade: 'Trindade', anapolis: 'Anápolis' };

const T0 = Date.now() - 1e6;
function abrirDe(acesso, estado, pedidos = []) {   // estado[cidade] = lista de ids, 'rede' ou 'chave'; estado.alertas = o arquivo com todas as cidades
  const TC = { acesso: () => acesso, pode: (g, c) => !!(g.adm || g.c[c]), abrir: async e => { if (e.falha) throw Object.assign(new Error('x'), { name: 'OperationError' }); return e.d; } };
  const baixa = async arq => { const c = arq.split('/')[1].split('.')[0], v = estado[c]; pedidos.push(c); if (v === 'rede') throw new Error('sem arquivo'); return v === 'chave' ? { falha: 1 } : { d: { t: v.t || 1, at: '10:00', ids: v } }; };
  const decodifica = d => d.ids.map(id => ({ id, ms: T0 + id }));
  return new Function('TC', 'baixa', 'decodifica', 'CID', 'ARQ', 'DADOS', trecho(AL, 'let ULT_IV', 'async function baixa') + trecho(AL, 'const BONS', 'function senha()') + 'return abrir')(TC, baixa, decodifica, CID, 'c/alertas.enc.json', null);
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
    await new Function('DADOS', 'AL', 'abrir', 'senha', 'VE', '$', 'tela', 'cab', 'semDados', 'render', 'TC', 'location', 'ULT_PLAN', 'PLAN_OK', 'TODAS', trecho(AL, 'const avisa=', "$('go').onclick") + 'return carregar()')(
      DADOS, [], async () => { throw erro; }, () => ({}), true, () => el, () => {}, () => {}, () => feito.push('fora do ar'), () => feito.push('lista'), { revalidar: async () => 'ok', avisoGeral: () => '' }, {}, 1, true, 'todas as cidades');
    return feito;
  };
  for (const erro of [new Error('sem arquivo'), Object.assign(new Error('chave'), { name: 'OperationError' })]) {   // com o login valendo, o arquivo que não abre é tratado como falta de dado
    const D = {}; assert.deepEqual(await roda(D, erro), ['lista']); assert.deepEqual(D._FALTA, ['todas as cidades']);
    assert.deepEqual(await roda(null, erro), ['fora do ar']);
  }
});

test('senha geral sem o arquivo de todas as cidades: se nenhum arquivo por cidade abre, o acesso terminou; senão, é só falta de dado', async () => {
  const roda = async (estado, nome) => { const P = []; await assert.rejects(abrirDe({ m: 'x', adm: 1 }, estado, P)(), { name: nome }, JSON.stringify(estado)); return P; };
  await roda({ alertas: 'rede', trindade: 'chave', anapolis: 'chave' }, 'OperationError');
  await roda({ alertas: 'rede', trindade: 'rede', anapolis: 'chave' }, 'OperationError');
  await roda({ alertas: 'rede', trindade: [1], anapolis: 'chave' }, 'Error');
  await roda({ alertas: 'rede', trindade: 'rede', anapolis: 'rede' }, 'Error');
  assert.deepEqual(await roda({ alertas: 'chave' }, 'OperationError'), ['alertas']);
  const P = []; await abrirDe({ m: 'x', adm: 1 }, { alertas: [1] }, P)(); assert.deepEqual(P, ['alertas'], 'com o arquivo no ar, nenhum pedido a mais');
});

test('arquivo de todas as cidades: com 404, a cópia do site só vale enquanto a senha geral abre os arquivos das cidades; com a rede fora, vale sempre', async () => {
  // ramo e copia: arquivo -> chave que o abre; um número é a resposta de erro e 'rede' é a falha de conexão. O que não está na lista responde 404
  const roda = async (g, ramo, copia) => {
    const P = [], fetch = async u => { const noRamo = u.startsWith('ramo/'), arq = u.replace('ramo/', '').split('?')[0], v = (noRamo ? ramo : copia)[arq] ?? 404; P.push((noRamo ? 'ramo ' : 'copia ') + arq); if (v === 'rede') throw new TypeError('rede'); return typeof v === 'number' ? { ok: false, status: v } : { ok: true, status: 200, json: async () => ({ iv: 'i', chave: v, d: { t: 1, de: noRamo ? 'ramo' : 'copia' } }) }; };
    const TC = { acesso: () => g, pode: (a, c) => !!(a.adm || a.c[c]), abrir: async e => { if (e.chave !== g.k) throw Object.assign(new Error('x'), { name: 'OperationError' }); return e.d; } };
    const abrir = new Function('TC', 'fetch', 'decodifica', 'CID', 'BASE', 'ARQ', 'DADOS', trecho(AL, 'let ULT_IV', 'function senha()') + 'return abrir')(TC, fetch, () => [], CID, 'ramo/', 'c/alertas.enc.json', null);
    return { r: await abrir().then(d => d.de, e => e.name), P };
  };
  const G = { m: 'x', adm: 1, k: 'antes' }, T = 'c/alertas.enc.json', cid = k => ({ 'c/trindade/alertas.enc.json': k, 'c/anapolis/alertas.enc.json': k }), copia = { [T]: 'antes', ...cid('antes') };
  assert.equal((await roda(G, cid('depois'), copia)).r, 'OperationError', '404 e cidades com outra chave');
  assert.equal((await roda(G, cid('antes'), copia)).r, 'copia', '404 e cidades com a mesma chave');
  assert.equal((await roda(G, {}, copia)).r, 'copia', '404 em tudo, logo depois de publicar');
  assert.equal((await roda(G, cid('antes'), {})).r, 'Error', 'sem o arquivo nos dois lugares');
  for (const v of ['rede', 503]) assert.deepEqual(await roda(G, { [T]: v, ...cid('depois') }, copia), { r: 'copia', P: ['ramo ' + T, 'copia ' + T] }, String(v));
  assert.deepEqual(await roda(G, { [T]: 'antes' }, copia), { r: 'ramo', P: ['ramo ' + T] });
  assert.equal((await roda({ sb: 1, c: { trindade: 1 }, k: 'antes' }, {}, copia)).r, 'copia', 'login: o arquivo da cidade continua com a cópia do site');
});

test('senha geral que não abre mais: vai para a entrada uma vez, e o relógio não recarrega por cima de quem digita', async () => {
  const feito = [], el = { classList: { toggle() {} }, toggleAttribute() {}, removeAttribute() {} }; let g = { m: 'x' };
  const f = new Function('DADOS', 'abrir', 'senha', 'esquecer', 'tela', 'cab', 'erroEnt', 'TC', '$', 'location', 'const VE=true;let AL=[];' + trecho(AL, 'const avisa=', "$('go').onclick") + 'return {carregar,dados:()=>DADOS}')(
    { t: 1 }, async () => { feito.push('pede'); throw Object.assign(new Error('x'), { name: 'OperationError' }); }, () => g, () => { g = null; }, t => feito.push(t), () => {}, () => {}, { revalidar: async () => 'geral', avisoGeral: () => '' }, () => el, { reload: () => feito.push('recarrega') });
  await f.carregar(); assert.deepEqual(feito, ['pede', 'lock']); assert.equal(f.dados(), null);
  await f.carregar(); assert.equal(feito.includes('recarrega'), false);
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

const P = new Function(trecho(AL, 'function det(', 'function decodifica') + trecho(AL, '// >>> PURAS', '// <<< PURAS') + 'return {medido,veicNome,posto,horaCurta,filtra,ordena,seguinte,quemPosto,deAntes,motivoTxt,chegou}')();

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
  const O = [{ k: 1, ini: 0, cheg: 5, crit: false, ident: '114', placa: 'TST0A14', cid: 'jatai', tipo: 'A' }, { k: 2, ini: 0, cheg: 9, crit: true, ident: '014', placa: '', cid: '', tipo: 'B' }, { k: 3, ini: 1, cheg: 2, crit: true, ident: 'PIPA-01', placa: '', cid: '', tipo: 'A' }, { k: 4, ini: 1, cheg: 1, crit: false, ident: '1', placa: '', cid: 'jatai', tipo: 'B' }];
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

test('hora da chegada: vem dos dados, e na linha vale a do primeiro alerta que chegou', () => {
  const dec = new Function(trecho(AL, 'function decodifica(', '\n') + '\nreturn decodifica')(), m = 60000;
  const d = { veic: [['7', 'TST0A07', 'jatai']], tipos: ['A'], A: [[1, 10 * m, 0, 0, 0, ''], [2, 20 * m, 0, 0, 0, '']] };
  assert.deepEqual(dec({ ...d, E: [2400, 60] }).map(a => a.cheg), [50 * m, 21 * m]);
  assert.deepEqual(dec(d).map(a => a.cheg), [10 * m, 20 * m], 'arquivo de antes, sem a chegada');
  const junta = L => new Function('GAP', trecho(AL, 'function agrupa(', '// tratados desde') + 'return agrupa')(15 * m)(L);
  const [o] = junta(dec({ ...d, E: [2400, 60] }));
  assert.deepEqual([o.n, o.ini, o.fim, o.cheg, o.chegFim], [2, 10 * m, 20 * m, 21 * m, 50 * m]);
});

test('a espera, a contagem de mais de 1 hora e o período contam a partir da chegada', () => {
  assert.match(AL, /const espera=o=>[^\n]*Date\.now\(\)-o\.cheg/);
  assert.match(trecho(AL, 'function render()', 'function vazio('), /agora-o\.cheg>=3600e3/);
  assert.match(trecho(AL, 'function render()', 'function vazio('), /o\.chegFim>=i0[\s\S]*o\.chegFim<i0/);
  assert.match(trecho(AL, 'function planilha(', '// ------'), /Math\.min\(Date\.now\(\),ate\)-o\.cheg/);
  assert.ok(!/data-ini|dataset\.ini/.test(AL));
  assert.match(AL, /aguardou:Math\.max\(0,Math\.round\(\(agora-o\.cheg\)/);
});

test('só mostra a chegada quando ela demorou', () => {
  const h = (a, b) => new Date(2026, 11, 28, a, b).getTime(), ag = h(15, 0);
  assert.equal(P.chegou({ ini: h(13, 49), cheg: h(14, 31) }, ag), '14:31');
  assert.equal(P.chegou({ ini: h(14, 27), cheg: h(14, 31) }, ag), '', 'menos de 5 minutos é o normal');
  assert.equal(P.chegou({ ini: new Date(2026, 11, 27, 23, 50).getTime(), cheg: h(0, 20) }, ag), '00:20');
  assert.equal(P.chegou({ ini: h(8, 47), cheg: h(9, 29) }, new Date(2026, 11, 29, 3).getTime()), '09:29', 'no mesmo dia do alerta, só a hora');
  assert.equal(P.chegou({ ini: h(23, 50), cheg: new Date(2026, 11, 29, 0, 20).getTime() }, new Date(2026, 11, 30, 3).getTime()), 'ontem 00:20');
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
    const o = { k: 5, ids: [5, 6], cid: '', ident: 'PIPA-01', placa: 'TST0A01', tipo: 'Freada brusca', crit: true, n: 2, ini: Date.now() - 2400000, fim: Date.now() - 2000000, cheg: Date.now() - 600000, det: 'd', bruto: 'b', local: '', lat: null, lon: null };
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

test('mudança de permissão: a tela de alertas espera a tratativa que está sendo preenchida; login encerrado sai na hora', () => {
  const roda = (r, { grav = false, janela = false, trata = true }) => {
    const feito = [];
    new Function('GRAV', '$', 'TC', 'location', 'setTimeout', 'r', trecho(AL, 'const refaz=', 'TC.vigiar(refaz)') + ';refaz(r)')(grav, i => ({ open: i === 'dTrat' && janela }), { podeFuncao: f => f === 'tratar' && trata }, { reload: () => feito.push('recarrega') }, () => feito.push('espera'), r);
    return feito.join();
  };
  assert.equal(roda('ok', {}), 'recarrega'); assert.equal(roda('ok', { grav: true }), 'espera'); assert.equal(roda('ok', { janela: true }), 'espera');
  assert.equal(roda('ok', { janela: true, trata: false }), 'recarrega');   // perdeu a permissão: não há o que esperar
  assert.equal(roda('inativo', { grav: true, janela: true }), 'recarrega');
  assert.doesNotMatch(AL, /Ir para as rotas/);   // quem não tem Alertas pode também não ter Rotas
});

test('consulta: com o acesso.js anterior ainda em cópia no navegador, a página abre sem erro e sem bloqueio', () => {
  const bloco = trecho(CO, '  if(TC.menu){', "  $('enCid').innerHTML"), roda = TC => { const h = { innerHTML: '' }; new Function('TC', '$', 'vazio', 'location', bloco)(TC, () => h, () => 'x', {}); return h.innerHTML; };
  const g = { acesso: () => ({}), podeFuncao: () => false, vigiar: () => {} };
  assert.equal(roda(g), ''); assert.match(roda({ ...g, menu: () => {} }), /Consulta de endereço/); assert.equal(roda({ ...g, menu: () => {}, acesso: () => null }), '');
});

test('consulta de endereço confirma o login antes de abrir a última coleta e vigia mudanças', async () => {
  const roda = async (antes, depois, r, trava, dados = { ruas: [1], at: '10:00' }, K = null) => {
    let g = antes; const feito = [];
    const TC = { acesso: () => g, pode: (a, c) => !!(a.adm || a.c[c]), podeFuncao: f => f === 'painel' && !g.semDia, revalidar: async () => { feito.push('confirma'); if (trava) return new Promise(() => {}); g = depois; return r; }, abrir: async () => { feito.push('abre'); return dados; } };
    const f = new Function('TC', 'CX', 'RAW', 'preDe', 'fetch', 'location', 'setTimeout', 'atualiza', 'K', 'let HVEZ=0,HQ=0,ULT=null,DD=null,ACESSO="",FALHOU=false;' + trecho(CO, 'function poeRuas', '/* ---------- dados') + trecho(CO, 'let CONF=null', '/* ---------- mapa') + 'return carregaHoje().then(()=>({ULT,ACESSO}))');
    return { ...await f(TC, { s: 'jatai' }, 'x', () => '', async () => ({ ok: true, json: async () => ({}) }), { reload: () => feito.push('recarrega') }, (f, ms) => { assert.ok(ms <= 3000); setImmediate(() => setImmediate(f)); }, () => {}, K), feito };
  };
  const g = { sb: 1, c: { jatai: 1 } };
  assert.deepEqual((await roda(null, g, 'ok')).feito.slice(0, 2), ['confirma', 'recarrega']);          // 25 horas sem confirmar: recarrega antes de a pessoa digitar
  assert.deepEqual(await roda(g, g, 'ok'), { ULT: [1], ACESSO: 'ok', feito: ['confirma', 'abre'] });
  assert.deepEqual(await roda(g, g, '', true), { ULT: [1], ACESSO: 'ok', feito: ['confirma', 'abre'] });          // serviço mudo: espera no máximo 3 segundos
  const so = { ...g, semDia: 1 }; assert.deepEqual(await roda(so, so, 'ok'), { ULT: null, ACESSO: 'semDia', feito: ['confirma'] });   // login sem Rotas e Cidades: nem tenta abrir
  assert.deepEqual(await roda(g, null, 'inativo'), { ULT: null, ACESSO: 'fora', feito: ['confirma'] });         // bloqueado
  assert.deepEqual(await roda(g, g, 'offline'), { ULT: [1], ACESSO: 'ok', feito: ['confirma', 'abre'] });          // serviço fora do ar
  const D = { ruas: [1], lista: 'aa' };   // os dados chegaram: a data de cada rua só entra com a mesma lista
  assert.deepEqual(await roda(g, g, 'ok', false, D, { lista: 'aa' }), { ULT: [1], ACESSO: 'ok', feito: ['confirma', 'abre'] });
  assert.deepEqual(await roda(g, g, 'ok', false, D, { lista: 'bb' }), { ULT: null, ACESSO: 'semRuas', feito: ['confirma', 'abre'] });
  assert.match(CO, /TC\.vigiar\(\(\)\s*=>\s*location\.reload\(\)\)/);
});

// ---------- a data de cada rua só vale com a lista de ruas desta página
const pyVersao = nomes => createHash('sha256').update(nomes.join('\n'), 'utf8').digest('hex').slice(0, 12);
const LISTA = [['Rua Três', 'Jardim São José'], ['Avenida A', ''], ['Avenida A', null], ['Rua 1ª', 'Centro']];

test('consulta: a versão da lista de ruas é a mesma conta da coleta', async () => {
  const versao = new Function(trecho(CO, 'async function versaoRuas', 'function poeRuas') + 'return versaoRuas')();
  assert.equal(await versao(LISTA), pyVersao(['Rua Três|Jardim São José', 'Avenida A|', 'Avenida A|', 'Rua 1ª|Centro']));
  assert.notEqual(await versao([...LISTA].reverse()), await versao(LISTA));
  const PY = fs.readFileSync(new URL('../coletor/coletor.py', import.meta.url), 'utf8');   // se a conta mudar lá, este teste avisa
  assert.ok(PY.includes('hashlib.sha256("\\n".join(nomes).encode()).hexdigest()[:12]')); assert.ok(PY.includes('nomes = ["%s|%s" % (r[0], r[1] or "") for r in c["streets"]]'));
});

test('consulta: com outra lista de ruas, a última coleta fica indisponível; sem a versão no arquivo, vale como antes', () => {
  const ve = (DD, K) => new Function('DD', 'K', 'let ULT="velho",ACESSO="carregando";' + trecho(CO, 'function poeRuas', '/* ---------- dados') + 'poeRuas();return [ULT,ACESSO]')(DD, K);
  assert.deepEqual(ve({ ruas: [9], lista: 'aa' }, { lista: 'aa' }), [[9], 'ok']);
  assert.deepEqual(ve({ ruas: [9], lista: 'aa' }, { lista: 'bb' }), [null, 'semRuas']);
  assert.deepEqual(ve({ ruas: [9], lista: 'aa' }, {}), [null, 'semRuas']);
  assert.deepEqual(ve({ ruas: [9], lista: 'aa' }, null), [null, 'semRuas']);   // as ruas da página ainda não chegaram
  assert.deepEqual(ve({ ruas: [9] }, { lista: 'bb' }), [[9], 'ok']);
  assert.deepEqual(ve({}, { lista: 'bb' }), [null, 'semRuas']);
  assert.deepEqual(ve(null, { lista: 'bb' }), ['velho', 'carregando']);   // sem dados do dia, nada muda
});

test('consulta: ao abrir a cidade, a última coleta aparece com os dados do dia chegando antes ou depois das ruas', async () => {
  const ate = async (f, oque) => { for (const fim = Date.now() + 10000; !f();) { assert.ok(Date.now() < fim, 'não chegou: ' + oque); await new Promise(r => setTimeout(r, 1)); } };   // a conta da versão termina quando puder
  const abre = async (ordem, lista) => {
    const solta = {}, el = {}, espera = nome => new Promise(ok => { solta[nome] = ok; });
    const f = new Function('TC', 'fetch', 'abreRuas', '$', 'document', 'preDe', 'location',
      'let K=null,CX=null,VEZ=0,CVEZ=0,HVEZ=0,HQ=0,ALVO=null,PENDE=null,DD=null,ULT=null,ACESSO="",FALHOU=false;const RUAS=new Map(),comeco=()=>{},cabecalho=()=>{},atualiza=()=>{},digitar=()=>{};'
      + trecho(CO, 'async function versaoRuas', '/* ---------- mapa') + 'return {abreCidade,ve:()=>({K,DD,ULT,ACESSO})}')(
      { acesso: () => ({ m: 'x' }), pode: () => true, podeFuncao: () => true, revalidar: async () => 'geral', abrir: async e => e },
      async u => { const nome = u.includes('consulta_dados.json') ? 'ruas' : 'dia'; await espera(nome); return { ok: true, status: 200, json: async () => nome === 'ruas' ? { streets: LISTA } : { ruas: [7], lista } }; },
      d => ({ ST: d.streets }), id => (el[id] ||= {}), {}, () => '', {});
    const chegou = { ruas: () => f.ve().K, dia: () => f.ve().DD };
    f.abreCidade({ s: 'jatai', n: 'Jataí' });
    for (const nome of ordem) { await ate(() => solta[nome], 'pedido de ' + nome); solta[nome](); await ate(chegou[nome], nome); }
    return f.ve();
  };
  const certa = pyVersao(LISTA.map(r => r[0] + '|' + (r[1] || '')));
  for (const ordem of [['dia', 'ruas'], ['ruas', 'dia']]) {
    let v = await abre(ordem, certa); assert.equal(v.K.lista, certa, ordem.join()); assert.match(v.K.lista, /^[0-9a-f]{12}$/); assert.deepEqual([v.ULT, v.ACESSO], [[7], 'ok'], ordem.join());
    v = await abre(ordem, '0'.repeat(12)); assert.deepEqual([v.ULT, v.ACESSO], [null, 'semRuas'], ordem.join());
  }
});
