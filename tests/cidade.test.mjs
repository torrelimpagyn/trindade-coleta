// Tela de uma cidade (docs/cidade.js): turnos do dia, caminhões, aterro e textos.
// Roda as regras do próprio index.html com cidades e rotas inventadas; nada aqui é dado real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ler = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = ler('docs/index.html');
const corte = (a, b, dentro = true) => {
  const i = html.indexOf(a), j = html.indexOf(b, i);
  assert.ok(i >= 0 && j > i, 'trecho do index.html não achado: ' + a);
  return html.slice(i, dentro ? j + b.length : j);
};

// Elemento de mentira: guarda o que a tela escreve e o clique que ela escuta.
const no = () => ({ innerHTML: '', textContent: '', hidden: false, ouve: {}, addEventListener(t, f) { this.ouve[t] = f; } });
const D0 = '2026-12-24';
// Relógio parado em 24/12/2026, 14:33 de Brasília (ou na hora pedida).
function tela(cidade, d, { turno, hora = D0 + 'T14:33:00-03:00' } = {}) {
  const nos = {};
  const regras = html.slice(html.search(/<script>\r?\nlet D=null/) + 8, html.indexOf('// ------------------------------------------------ telas'));
  const src = [
    regras,
    corte('function minBRT()', 'const PARADO=20;'),
    corte('function turnosLista()', 'const SEMD=', false),
    corte('/*PURAS-INI*/', '/*PURAS-FIM*/'),
    corte('const LARGO=', "matchMedia('(min-width:1100px)');"),
    'const numS=(a,b)=>String(a.s).localeCompare(String(b.s),"pt-BR",{numeric:true});let FALHA=false,EST={pilha:[]};',
    'globalThis.__abre=(s,d,t)=>{CX=CIDADES_TODAS.find(c=>c.s===s);D=d;const L=turnosLista();TURNO=L.includes(t)?t:turnoAtual(L)||null;return TelaCidade.dados()};globalThis.__globais=()=>[D,CX&&CX.s,TURNO,DIA];',
  ].join('\n');
  const ctx = vm.createContext({
    TC: { cidades: l => l, acesso: () => ({}), podeFuncao: () => true }, relogio: hora,
    location: { search: '' }, localStorage: { getItem: () => null }, console, Intl, URLSearchParams, URL,
    matchMedia: () => ({ matches: false, addEventListener() {} }), document: { getElementById: i => nos[i] || (nos[i] = no()) },
  });
  vm.runInContext('(()=>{const R=Date,b=R.parse(relogio);globalThis.Date=class extends R{constructor(...a){a.length?super(...a):super(b)}static now(){return b}}})();globalThis.window=globalThis', ctx);
  vm.runInContext(ler('docs/telas.js'), ctx);   // a base comum vem antes, como na página
  vm.runInContext(ler('docs/cidade.js'), ctx);
  vm.runInContext(src, ctx);
  const x = ctx.__abre(cidade, d, turno);
  x.globais = ctx.__globais();
  x.puras = ctx.TelaCidade.puras;
  return x;
}
const dia = (S, mais = {}) => ({ dia: D0, at: '14:30', jornada: 440, S, cm: {}, garagem: [-16, -49], ...mais });
const gps = (v, a, b) => [v, a, b, '-1600000,-4900000,60,0'.split(',').map(n => (+n).toString(36)).join(',')];
const rua = (s, v, mais) => ({ s, turno: 'DIURNO', sit: 'ATIVO', pct: 50, vel: 12, saida: '07:00', veic: [v], gps: [gps(v, '07:30', '14:29')], zf: 'setor', uset: '14:29', ...mais });
const pronta = (s, v, mais) => rua(s, v, { sit: 'EXECUTADO', pct: 98, gps: [gps(v, '07:30', '12:55')], zf: 'garagem', uset: '12:55', volta: '13:10', ...mais });
const parada = (s, v, mais) => ({ s, turno: 'DIURNO', sit: 'AGUARDANDO', pct: 0, veic: v ? [v] : [], gps: [], ...mais });
const igual = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);   // o que nasce dentro do vm tem outro protótipo

test('turnos do dia: o que está rodando, o que não começou e os não programados', () => {
  const x = tela('jatai', dia([rua('3001', '4'), pronta('3002', '5'), parada('1001', '6', { turno: 'NOTURNO' }), rua('2003', '9', { fp: 1 })]));
  igual(x.turnos.map(t => [t.k, t.nome, t.titulo, t.andamento, t.rotas.length, t.atual]), [
    ['DIURNO', 'Diurno', 'Turno Diurno', 'em andamento', 2, true],
    ['NOTURNO', 'Noturno', 'Turno Noturno', 'não começou', 1, false],
    ['FP', 'Não programados', 'Não programados', 'em andamento', 1, false]]);
  assert.equal(x.turno.k, 'DIURNO');
  assert.equal(x.turno.horario, 'desde 07:00', 'cidade sem horário cadastrado: a primeira saída');
  igual(x.turnos.map(t => t.media), [74, null, null], 'não programados não têm média; turno que não saiu também não');
  assert.equal(x.turnos[1].horario, '', 'sem saída e sem expediente cadastrado não há horário');
});

test('Valparaíso e Cidade Ocidental: o setor integral da INLOG roda à noite; sem sair ainda, já aparece no turno dele', () => {
  const dias7 = ['2001', '2002'].map(s => pronta(s, s)), i = { turno: 'INTEGRAL' }, m = { hora: D0 + 'T18:33:00-03:00' }, at = { at: '18:30' };
  for (const c of ['valparaiso', 'cidade-ocidental']) {
    let x = tela(c, dia([...dias7, parada('1004', null, i), parada('1007', null, i)], at), m);
    igual([x.turno.k, x.turnos.map(t => [t.k, t.rotas.length])], ['T', [['M', 2], ['T', 2]]], c + ': ninguém saiu');
    assert.ok(x.turno.rotas.every(r => r.situacao === 'aguardando' && !r.acao), 'aguardando, sem alarme');
    x = tela(c, dia([...dias7, rua('1004', '7', { ...i, saida: '19:15', gps: [gps('7', '19:25', '19:59')], uset: '19:59' }), parada('1007', null, i)], { at: '20:00' }), { hora: D0 + 'T20:03:00-03:00' });
    igual([x.turno.k, x.turnos.map(t => [t.k, t.rotas.length])], ['T', [['M', 2], ['T', 2]]], c + ': uma saiu');
  }
  // de manhã, com o diurno na rua, a tela continua abrindo no diurno
  const x = tela('valparaiso', dia([rua('2001', '4'), parada('1004', null, i)]));
  igual([x.turno.k, x.turnos.map(t => t.k)], ['M', ['M', 'T']]);
});

test('relatório: o setor integral que não saiu fica no mesmo turno da tela', () => {
  const R = ler('docs/relatorio.js'), a = R.indexOf('  const CO_VAL ='), b = R.indexOf('  const expTxt =', a);
  const min = t => { const m = /(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const grupos = new Function('min', 'ordem', 'tlab', R.slice(a, b) + 'return grupos')(min, (p, q) => p.s < q.s ? -1 : 1, t => t);
  for (const s of ['valparaiso', 'cidade-ocidental'])
    assert.deepEqual(grupos(dia([pronta('2001', '4'), parada('1004', null, { turno: 'INTEGRAL' })]), { s }).map(g => [g.k, g.S.map(o => o.s)]), [['M', ['2001']], ['T', ['1004']]]);
});

test('virada: o turno da tarde fecha e o da noite roda; o turno pedido no endereço continua na tela', () => {
  const S = [pronta('3001', '4'), pronta('3002', '5', { pct: 70 }), rua('1001', '6', { turno: 'NOTURNO', saida: '19:00', gps: [gps('6', '19:20', '22:29')], uset: '22:29' })];
  const m = { hora: D0 + 'T22:33:00-03:00' }, d = dia(S, { at: '22:30' });
  let x = tela('jatai', d, m);
  igual([x.turno.k, x.turnos.map(t => t.andamento)], ['NOTURNO', ['encerrado', 'em andamento']]);
  x = tela('jatai', dia(S, { at: '22:30' }), { ...m, turno: 'DIURNO' });
  igual([x.turno.k, x.turno.atual, x.turnos[1].atual], ['DIURNO', false, true]);
});

test('turno que passou sem nenhuma rota sair não diz "não começou"', () => {
  const S = [parada('3001', '4'), rua('1001', '6', { turno: 'NOTURNO', saida: '19:00', gps: [gps('6', '19:20', '22:29')], uset: '22:29' })];
  igual(tela('jatai', dia(S, { at: '22:30' }), { hora: D0 + 'T22:33:00-03:00' }).turnos.map(t => t.andamento), ['nenhuma rota saiu', 'em andamento']);
  igual(tela('jatai', dia([pronta('3001', '4'), S[1]], { at: '22:30' }), { hora: D0 + 'T22:33:00-03:00' }).turnos.map(t => t.horario), ['', 'desde 19:00'], 'turno encerrado sem horário cadastrado fica sem horário');
});

test('turno com rota na garagem dentro do expediente continua em andamento; depois dele, encerrado', () => {
  const S = [pronta('3001', '4'), parada('3002', '5')];
  assert.equal(tela('jatai', dia(S, { at: '13:30' })).turno.andamento, 'em andamento');   // expediente até 14:20
  assert.equal(tela('jatai', dia(S)).turno.andamento, 'encerrado');
});

test('dia encerrado: nada em andamento, sem previsão e sem pedir ação', () => {
  const x = tela('jatai', dia([rua('3001', '4', { eta: '18:00' }), parada('3002', '5'), parada('1001', '6', { turno: 'NOTURNO' })], { at: 'final' }));
  assert.equal(x.vivo, false);
  igual(x.turnos.map(t => t.andamento), ['encerrado', 'nenhuma rota saiu']);
  igual(x.turno.rotas.map(r => [r.situacao, r.acao, r.previsao]), [['incompleta', false, null], ['aguardando', false, null]]);
  igual(x.caminhoes.map(c => [c.v, c.agora]), [['4', 'encerrou'], ['5', 'nao-saiu']]);
  assert.equal(x.aviso, '');
});

test('dados parados e falha de rede: o aviso diz a hora do dado', () => {
  const x = tela('jatai', dia([rua('3001', '4', { eta: '15:20' })], { at: '13:54' }));
  assert.equal(x.aviso, 'Sem dados novos desde 13:54, há 39 min. As previsões são as desse horário.');
  assert.equal(x.turno.rotas[0].acao, false);
  const y = tela('jatai', dia([rua('3001', '4', { eta: null, pct: 97 })], { at: '13:54' }));
  assert.equal(y.aviso, 'Sem dados novos desde 13:54, há 39 min.');
  const A = x.puras.textoAviso;
  assert.equal(A({ falha: true, at: '14:30' }), 'Não foi possível atualizar. Mostrando os dados das 14:30.');
  assert.equal(A({ falha: true, at: null }), 'Não foi possível atualizar. Mostrando os últimos dados recebidos.');
  assert.equal(A({ falha: false, at: '14:30' }), '');
});

test('caminhões: em ordem de número, com a rota em que cada um está agora', () => {
  const x = tela('jatai', dia([
    rua('3001', '14', { veic: ['14', '9'], gps: [gps('14', '07:30', '14:29'), gps('9', '12:00', '14:28')] }),   // o 9 entrou depois: apoio
    pronta('3002', '4'), rua('3003', '4', { saida: '13:00', gps: [gps('4', '13:20', '14:29')] }), pronta('3004', '5'), parada('3005', '22'), parada('3006', null)]));
  igual(x.caminhoes.map(c => [c.v, c.rotas, c.agora, c.rota, c.apoio]), [
    ['4', ['3002', '3003'], 'em-rota', '3003', false], ['5', ['3004'], 'encerrou', '3004', false], ['9', ['3001'], 'em-rota', '3001', true],
    ['14', ['3001'], 'em-rota', '3001', false], ['22', ['3005'], 'aguardando', '3005', false]]);
  assert.equal(x.caminhoes[1].hora, '12:55');
  assert.ok(x.caminhoes[3].km > 0);
  assert.equal(x.caminhoes[4].km, null, 'quem não saiu não tem quilômetro');
  assert.equal(x.puras.resumoCaminhoes(x.caminhoes), '3 em rota, 1 encerrou, 1 aguardando saída');
  assert.equal(x.puras.nomeRotas(['1', '2', '3']), 'Rotas 1, 2 e 3');
  const t = x.puras.agoraTxt;
  igual(x.caminhoes.map(t), ['na rota 3003', 'encerrou às 12:55', 'em rota, como apoio', 'em rota', 'aguardando saída']);
});

test('caminhão que só consta na INLOG, sem ponto de GPS, não aparece como aguardando', () => {
  const x = tela('jatai', dia([pronta('3001', '8', { veic: ['8', '12'], gps: [gps('12', '07:30', '12:55')] })]));
  igual(x.caminhoes.map(c => [c.v, c.agora]), [['8', 'sem-rastreio'], ['12', 'encerrou']]);
});

const v = (c, s, a, b, dur, mais) => ({ v: c, s: [].concat(s), ini: a && D0 + ' ' + a, fim: b && D0 + ' ' + b, dur, vmax: 20, ...mais });
test('aterro: cada pesagem vai para uma viagem só, e a soma e a média são as das viagens', () => {
  const S = [pronta('3001', '4', { pd: [['10:20', 4100, '4'], ['12:05', 2900, '4']], peso: 7000 }), pronta('3002', '5'), pronta('3003', '6', { pd: [['11:05', 5000, '6']], peso: 5000 })];
  const x = tela('jatai', dia(S, { pesa: 1, aterro: [v('6', '3003', '11:00', '11:20', 1200), v('4', '3001', '10:10', '10:30', 1200), v('4', '3001', '12:00', '12:15', 900), v('5', '3002', '12:10', '12:40', 1800)] })).aterro;
  assert.equal(x.estado, 'lista');
  igual(x.viagens.map(y => [y.v, y.rotas, y.kg, y.pesagem, y.quando, y.dentro]), [
    ['4', ['3001'], 4100, '4.100 kg', 'Entrou 10:10, saiu 10:30', '20 min'], ['6', ['3003'], 5000, '5.000 kg', 'Entrou 11:00, saiu 11:20', '20 min'],
    ['4', ['3001'], 2900, '2.900 kg', 'Entrou 12:00, saiu 12:15', '15 min'], ['5', ['3002'], null, 'aguardando pesagem', 'Entrou 12:10, saiu 12:40', '30 min']]);
  assert.equal(x.resumo, '12,0 t, 21 min em média dentro do aterro');
});

test('aterro: cidade sem balança não fala de peso, e os vazios dizem o motivo', () => {
  const S = [pronta('3001', '4')], um = [v('4', '3001', '10:10', '10:30', 1200)];
  let x = tela('jatai', dia(S, { aterro: um })).aterro;
  igual([x.resumo, x.viagens[0].pesagem], ['20 min em média dentro do aterro', '']);
  x = tela('jatai', dia(S, { aterro: [v('4', '3001', '14:20', null, null), v('4', '3001', '23:50', null, 60, { ini: '2026-12-23 23:50', fim: '2026-12-24 00:10' })] })).aterro;
  igual(x.viagens.map(y => [y.quando, y.dentro]), [['Entrou 23/12 23:50, saiu 00:10', '1 min'], ['Entrou 14:20, ainda lá', '']]);
  igual([tela('jatai', dia(S, { aterro: [] })).aterro.estado, tela('jatai', dia(S, { aterro: null })).aterro.estado, tela('jatai', dia(S)).aterro.estado], ['nenhuma', 'sem-cadastro', 'preparando']);
});

test('dia sem rota nenhuma e cidade de horário fixo', () => {
  const x = tela('pirenopolis', dia([], { aterro: [] }));
  igual([x.turno, x.turnos, x.caminhoes], [null, [], []]);
  const y = tela('luziania', dia([rua('3001', '4'), parada('1001', '6', { turno: 'NOTURNO' })]));
  igual(y.turnos.map(t => [t.titulo, t.horario]), [['Turno da manhã', '07:00 às 15:20'], ['Turno da noite', '19:00 às 03:20']]);
});

test('ler os dados não muda a cidade, o dia nem o turno que estão abertos', () => {
  const d = dia([rua('3001', '4')]), x = tela('jatai', d);
  assert.equal(x.globais[0], d);
  igual(x.globais.slice(1), ['jatai', 'DIURNO', null]);
});

test('o que vem dos dados passa por escape', () => {
  const x = tela('jatai', dia([pronta('<img>', '<img>', { pd: [['10:20', 10, '<img>']], turno: '<IMG>' })], { pesa: 1, aterro: [v('<img>', '<img>', '10:10', '10:30', 1200)] }));
  const { htmlTurnos, htmlCaminhoes, htmlAterro, linhaTurno } = x.puras;
  for (const h of [htmlTurnos(x.turnos, 'jatai'), htmlCaminhoes(x.caminhoes, 'jatai'), htmlAterro(x.aterro), linhaTurno(x.turno, x.turno.rotas)]) assert.ok(!/<img/i.test(h), h);
});

test('cidade.js e o bloco da tela em telas.css: LF, sem BOM, sem endereço externo, presos a #app', () => {
  const js = ler('docs/cidade.js'), css = ler('docs/telas.css');
  assert.ok(!js.includes('\r') && !js.startsWith('\ufeff') && !/https?:/.test(js));
  const bloco = css.slice(css.indexOf('/* == TELA: cidade ('), css.indexOf('/* == FIM: cidade ==')).replace(/\/\*[\s\S]*?\*\//g, '');
  for (const m of bloco.matchAll(/([^{}]+)\{/g)) { const s = m[1].trim(); if (!s.startsWith('@')) for (const p of s.split(/,(?![^(]*\))/)) assert.ok(p.trim().startsWith('#app'), p); }
});
