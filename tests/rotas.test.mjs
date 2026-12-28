// Tela "Todas as rotas" (docs/rotas.js): fatos de cada rota, ordem, filtro e textos.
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

// Relógio parado em 24/12/2026, 14:33 de Brasília.
function tela(cidades, { acesso = true } = {}) {
  const fim = 'finally{D=D0;CX=C0;DIA=V0}}';
  const regras = html.slice(html.search(/<script>\r?\nlet D=null/) + 8, html.indexOf('// ------------------------------------------------ telas'));
  const src = [
    regras,
    corte('function minBRT()', 'const PARADO=20;'),
    corte('function turnosLista()', 'const SEMD=', false), corte('const st=v=>', 'const preDe=', false),
    corte('/*PURAS-INI*/', '/*PURAS-FIM*/'),
    corte('function resumoCid(c,d)', fim),
    'const HD=new Map(),HE=new Map();let HP=new Set(),HSEMD=false;',
    'const numS=(a,b)=>String(a.s).localeCompare(String(b.s),"pt-BR",{numeric:true});',
    'globalThis.__poe=(s,d)=>HD.set(s,d);globalThis.__falha=s=>HE.set(s,new Error("x"));globalThis.__baixando=s=>HP.add(s);globalThis.__globais=()=>[D,CX&&CX.s,DIA];',
  ].join('\n');
  const ctx = vm.createContext({
    TC: { cidades: l => l.filter(c => cidades.lista.includes(c.s)), acesso: () => (acesso ? {} : null), podeFuncao: () => true },
    location: { search: '' }, localStorage: { getItem: () => null }, console, Intl, URLSearchParams, URL,
    matchMedia: () => ({ matches: false, addEventListener() {} }), document: { getElementById: () => ({}) },
  });
  vm.runInContext('(()=>{const R=Date,b=R.parse("2026-12-24T14:33:00-03:00");globalThis.Date=class extends R{constructor(...a){a.length?super(...a):super(b)}static now(){return b}}})()', ctx);
  vm.runInContext('globalThis.window=globalThis', ctx);
  vm.runInContext(ler('docs/telas.js'), ctx);   // a base comum vem antes, como na página
  vm.runInContext(ler('docs/rotas.js'), ctx);
  vm.runInContext(src, ctx);
  for (const [s, d] of Object.entries(cidades.dados || {})) ctx.__poe(s, d);
  for (const s of cidades.falha || []) ctx.__falha(s);
  for (const s of cidades.baixando || []) ctx.__baixando(s);
  return ctx;
}
const dia = (S, mais = {}) => ({ dia: '2026-12-24', at: '14:30', jornada: 440, S, cm: {}, garagem: [-16, -49], ...mais });
const rota = (s, mais) => ({ s, turno: 'DIURNO', sit: 'ATIVO', pct: 50, vel: 12.34, dist: 40, saida: '07:00', veic: ['14'], gps: [], ...mais });
// Objetos criados dentro do vm têm outro protótipo: compara pelo conteúdo.
const igual = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);

test('lista vazia: só manda procurar na tela da cidade quem tem a tela Cidades', () => {
  const R = ler('docs/rotas.js'), i = R.indexOf('function semNada('), f = R.slice(i, R.indexOf('function contagem(', i));
  const roda = (busca, tem) => new Function('DD', 'est', 'temFiltro', 'e', 'SIT_PLURAL', 'TC', f + 'return semNada([])')({ cidades: [], rotas: [1] }, { busca }, () => !!busca, x => x, {}, { podeFuncao: () => tem });
  for (const b of ['', '3004']) { assert.match(roda(b, true), /tela d[ae]/); assert.doesNotMatch(roda(b, false), /tela d[ae]/); assert.match(roda(b, false), /<h2>Nenhuma rota/); }
});

test('a rota que passa do expediente pede ação e diz quanto passa', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([rota('3004', { eta: '15:20' })]) } });
  const [r] = t.TelaRotas.dados().rotas;          // saída 07:00 + 440 min = 14:20
  assert.equal(r.situacao, 'execucao');
  assert.equal(r.passaMin, 60);
  assert.equal(r.acao, true);
  assert.equal(r.previsao, '15:20');
  assert.equal(r.vel, 12.3);
  const x = tela({ lista: ['jatai'], dados: { jatai: dia([rota('1', { vel: 3290.9 }), rota('2', { vel: 10 })]) } });
  igual([x.TelaRotas.dados().rotas.map(y => y.vel), x.TelaRotas.puras.resumo(x.TelaRotas.dados().rotas).vel], [[null, 10], 10], 'velocidade impossível não aparece nem entra na média');
  igual(r.caminhoes, ['14']);
});

test('em execução sem previsão só pede ação quando há ritmo e falta para 95%', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([
    rota('1', { ritmo: 0.5 }),                    // ritmo baixo demais: alerta
    rota('2', { ritmo: null }),                   // sem ritmo ainda: não é alerta
    rota('3', { pct: 97, ritmo: 0.5 }),           // já na meta: não é alerta
  ]) } });
  igual(t.TelaRotas.dados().rotas.map(r => [r.rota, r.semPrevisao, r.acao]), [['1', true, true], ['2', false, false], ['3', false, false]]);
});

test('com dados parados há mais de 20 minutos a cidade avisa e as rotas não viram alerta', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([rota('3004', { eta: '15:20' })], { at: '13:50' }) } });
  const { cidades: [c], rotas: [r] } = t.TelaRotas.dados();
  assert.equal(c.semDadosHaMin, 43);
  assert.equal(r.acao, false);
  assert.equal(r.passaMin, 0);
});

test('aguardando não mostra percentual nem velocidade; fora da programação fica de fora', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([
    rota('10', { sit: 'AGUARDANDO', pct: 0, vel: null, saida: null, veic: [] }),
    rota('11', {}), rota('12', { fp: 1 }),
  ]) } });
  const R = t.TelaRotas.dados().rotas;
  igual(R.map(r => r.rota), ['10', '11']);
  assert.equal(R[0].situacao, 'aguardando');
  assert.equal(R[0].pct, null);
  assert.equal(R[0].vel, null);
  igual(R[0].caminhoes, []);
});

test('velocidade ausente em rota na rua não quebra nem vira zero', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([rota('1', { vel: null })]) } });
  assert.equal(t.TelaRotas.dados().rotas[0].vel, null);
  assert.equal(t.TelaRotas.puras.resumo(t.TelaRotas.dados().rotas).vel, null);
});

test('cidade baixando, sem dados, com falha na última carga e sem rota no turno', () => {
  const t = tela({ lista: ['jatai', 'jandira', 'araguari', 'timoteo'], baixando: ['jandira'], falha: ['araguari', 'jatai'],
    dados: { jatai: dia([rota('1', {})]), timoteo: dia([]) } });
  const c = Object.fromEntries(t.TelaRotas.dados().cidades.map(x => [x.id, x]));
  assert.equal(c.jandira.carregando, true);
  assert.equal(c.araguari.indisponivel, true);
  assert.equal(c.jatai.falhou, true);
  assert.equal(c.timoteo.nRotas, 0);
});

test('só entram as cidades do acesso, e as variáveis da tela da cidade voltam ao que eram', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([rota('1', {})]), jandira: dia([rota('9', {})]) } });
  const antes = JSON.stringify(t.__globais());
  igual(t.TelaRotas.dados().cidades.map(c => c.id), ['jatai']);
  assert.equal(JSON.stringify(t.__globais()), antes);
});

test('barra: degradê até 95%, verde inteira a partir da meta, e o verde cresce depois de 85%', () => {
  const { corBarra } = tela({ lista: [] }).TelaRotas.puras;
  const verde = p => +/--g:([\d.]+)%/.exec(corBarra(p))[1];
  assert.equal(corBarra(95), '');
  assert.equal(corBarra(0), '');
  assert.ok(verde(50) > 100 && verde(90) < verde(85) && verde(94) < verde(90) && verde(94) < 12);
});

test('ordem: ação primeiro (maior atraso na frente); previsão do dia seguinte é a mais tarde', () => {
  const { ordena } = tela({ lista: [] }).TelaRotas.puras;
  const r = (rota, o) => ({ rota, cidade: 'a', ordemCid: 0, situacao: 'execucao', pct: 50, vel: 10, acao: false, passaMin: 0, semPrevisao: false, eta: 900, ...o });
  const L = [r('1', {}), r('2', { situacao: 'finalizada', pct: 99, eta: null }), r('3', { situacao: 'aguardando', pct: null, eta: null, acao: true }),
    r('4', { acao: true, passaMin: 10 }), r('5', { acao: true, passaMin: 90 }), r('6', { acao: true, semPrevisao: true, eta: null }), r('7', { eta: 1530 })];
  const ids = o => ordena(L, o).map(x => x.rota).join('');
  assert.ok(ids('acao').startsWith('5463'));
  assert.ok(ids('prev:asc').startsWith('1'));
  assert.ok(ids('prev:desc').startsWith('67'));   // sem previsão conta como o pior caso
});

test('filtro: número, cidade, situação e turno; "ação" não é uma situação', () => {
  const { filtra } = tela({ lista: [] }).TelaRotas.puras;
  const L = [{ rota: '3004', cidade: 'a', turno: 'Diurno', situacao: 'execucao', acao: true }, { rota: '1002', cidade: 'b', turno: 'Noturno', situacao: 'finalizada', acao: false }];
  const n = e => filtra(L, { busca: '', cidade: '', sit: '', turno: '', ...e }).map(x => x.rota).join();
  assert.equal(n({}), '3004,1002');
  assert.equal(n({ busca: ' 30 ' }), '3004');
  assert.equal(n({ cidade: 'b' }), '1002');
  assert.equal(n({ sit: 'acao' }), '3004');
  assert.equal(n({ turno: 'Noturno', sit: 'execucao' }), '');
});

test('texto vindo dos dados nunca entra como HTML', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([rota('<img src=x>', { veic: ['<b>7</b>'], eta: '<i>' })]) } });
  const h = t.TelaRotas.puras.linhaRota(t.TelaRotas.dados().rotas[0], true);
  assert.ok(!/<img|<b>7|<i>/.test(h), h);
});

test('coluna Caminhão: poucos aparecem por extenso; quando não cabem, o primeiro e quantos faltam, com a lista completa na dica', () => {
  const linha = veic => { const t = tela({ lista: ['jatai'], dados: { jatai: dia([rota('4003', { veic })]) } }); return t.TelaRotas.puras.linhaRota(t.TelaRotas.dados().rotas[0], true); };
  assert.match(linha(['7', '18']), /<td class="c-cam">7, 18<\/td>/);
  const h = linha(['AA-01', 'AA-02', 'AA-03']), nomes = /title="Caminhões: ([^"]*)"/.exec(h);
  assert.match(h, /<td class="c-cam">[^<,]+ \+2<\/td>/);
  assert.equal(nomes && nomes[1].split(', ').length, 3);
});

test('a data do cabeçalho é a do dado mais novo, não a do relógio', () => {
  const t = tela({ lista: ['jatai', 'araguari', 'trindade'], dados: { jatai: dia([rota('1')], { dia: '2026-12-22', at: 'final' }), trindade: dia([rota('2')], { dia: '2026-12-23' }) } });
  assert.equal(t.Telas.diaDosDados(), 'Quarta-feira, 23/12/2026');
  assert.equal(tela({ lista: ['jatai'] }).Telas.diaDosDados(), 'Quinta-feira, 24/12/2026', 'sem nenhum dado ainda: o dia de operação');
  assert.ok(!/dataTxt\(new Date/.test(ler('docs/rotas.js') + ler('docs/cidades.js')));
});

test('turno que não é o de agora: a rota que não saiu não pede ação', () => {
  // Diurno sem ninguém na rua e com expediente ainda aberto; o noturno está rodando.
  const S = [rota('4001', { sit: 'AGUARDANDO', pct: 0, saida: null, veic: [], vel: null }), rota('4002', { sit: 'EXECUTADO', pct: 98, zf: 'garagem', saida: '07:30', uset: '13:10', volta: '13:40' }), rota('3001', { turno: 'NOTURNO', saida: '13:50' })];
  const t = tela({ lista: ['trindade'] }), d = dia(S, { cm: { 4001: ['10:40', 9, 'c'] } });
  const ver = (S1, k) => vm.runInContext('(d,k)=>{D=d;CX=CIDADES.find(c=>c.s==="trindade");return Telas.rotasDoTurno(CX,{t:k,tn:k},fatosTurno(k)).map(r=>[r.rota,r.acao])}', t)({ ...d, S: S1 }, k);
  igual(ver(S, 'DIURNO'), [['4001', false], ['4002', false]]);
  igual(ver(S.slice(0, 2), 'DIURNO'), [['4001', true], ['4002', false]], 'no turno de agora continua pedindo');
});
