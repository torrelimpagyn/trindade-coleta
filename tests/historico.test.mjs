// Tela "Histórico" (docs/historico.js): o mês, o dia que abre sozinho, o fechamento das rotas e as respostas que chegam atrasadas.
// Roda as regras do próprio index.html com cidades, dias e rotas inventados; nada aqui é dado real.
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
const HOJE = '2026-12-24';

// Página de mentira: cada elemento guarda o que foi escrito nele. Relógio parado em 24/12/2026, 14:33 de Brasília.
function tela({ cidades = ['trindade', 'anapolis', 'luziania'], nega = [], agora = '2026-12-24T14:33:00-03:00', paginaAntiga = false } = {}) {
  const EL = new Map();
  const el = id => {
    if (!EL.has(id)) EL.set(id, { id, innerHTML: '', textContent: '', hidden: false, value: '', attrs: {}, ouve: {}, style: {}, offsetHeight: 0, classList: { add() {}, toggle() {} },
      setAttribute(k, v) { this.attrs[k] = v; }, getAttribute(k) { return this.attrs[k] ?? null; }, addEventListener(t, f) { this.ouve[t] = f; }, getBoundingClientRect: () => ({ top: 0, bottom: 0 }),
      focus() { ctx.focado = id; }, scrollIntoView() {}, querySelector: () => null });
    return EL.get(id);
  };
  const ctx = vm.createContext({
    TC: { cidades: l => l.filter(c => cidades.includes(c.s)), acesso: () => ({}), podeFuncao: f => !nega.includes(f) }, idos: [], pedidos: [], recados: [],
    location: { search: '' }, localStorage: { getItem: () => null }, console, Intl, URLSearchParams, URL, innerWidth: 390, innerHeight: 760, scrollBy() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }), document: { getElementById: el },
  });
  ctx.window = ctx;
  vm.runInContext(`(()=>{const R=Date,b=R.parse(${JSON.stringify(agora)});globalThis.Date=class extends R{constructor(...a){a.length?super(...a):super(b)}static now(){return b}}})()`, ctx);
  vm.runInContext(ler('docs/telas.js') + ';Telas.poe=(x,h)=>{x.innerHTML=h};Telas.entra=()=>{};Telas.avisar=t=>recados.push(t);', ctx);
  vm.runInContext(ler('docs/historico.js'), ctx);
  const regras = html.slice(html.search(/<script>\r?\nlet D=null/) + 8, html.indexOf('// ------------------------------------------------ telas'));
  vm.runInContext([paginaAntiga ? regras.replaceAll('TEMC', 'TEMC_') : regras, corte('function minBRT()', 'const PARADO=20;'), corte('function turnosLista()', 'const SEMD=', false), corte('/*PURAS-INI*/', '/*PURAS-FIM*/'),
    corte('function comDia(', '// Os dados não abriram', false), corte('const st=v=>', 'const preDe=', false),
    'const numS=(a,b)=>String(a.s).localeCompare(String(b.s),"pt-BR",{numeric:true});',
    // o que o index.html faz com a rede e com o endereço, aqui na mão do teste
    `let DEST={tela:'historico'},VOLTA=null,REL=true;const HIDX=new Map(),HIP=new Set(),MEM=new Map(),voltaInfo=()=>VOLTA,diaNaMemoria=(c,d)=>MEM.get(c.s+' '+d)||null;
     function carregaDia(c,d){const k=c.s+' '+d;if(MEM.has(k))return Promise.resolve(MEM.get(k));return new Promise((ok,er)=>pedidos.push({k,ok:x=>{MEM.set(k,x);ok(x)},er}))}
     const ir=d=>{idos.push(d);DEST=d;TelaHistorico.desenha()},carregar=()=>idos.push('carregar'),abreRelatorio=()=>Promise.resolve(REL);
     globalThis.poe=(o)=>{if('dest' in o)DEST={tela:'historico',...o.dest};if('volta' in o)VOLTA=o.volta;if('rel' in o)REL=o.rel;for(const[k,v]of Object.entries(o.idx||{}))HIDX.set(k,v);for(const[k,v]of Object.entries(o.mem||{}))MEM.set(k,v)};
     globalThis.CID=s=>CIDADES.find(c=>c.s===s);globalThis.globais=()=>[D,CX&&CX.s,DIA];`,
  ].join('\n'), ctx);
  ctx.el = el; ctx.P = ctx.TelaHistorico.puras;
  ctx.abre = o => { ctx.poe(o); ctx.TelaHistorico.desenha(); };
  ctx.clica = (alvo, mais = {}) => { const x = { target: { closest: s => alvo[s] || null }, preventDefault() { this.parou = true; }, ...mais }; el('hist').ouve.click(x); return x; };
  return ctx;
}
const espera = () => new Promise(r => setImmediate(r));
const igual = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);   // o que nasce dentro do vm tem outro protótipo
const v = (m, mais) => ({ s: 'final', m, n: 11, i: 0, p: 0, ...mais });
const IDX = { '2026-11-28': v(96), '2026-11-30': v(90), '2026-12-20': { s: 'vazio' }, '2026-12-21': v(94, { i: 1 }), '2026-12-22': { s: 'vazio', e: 'falha ao ler a INLOG' }, '2026-12-23': v(97), '2026-12-24': { s: 'parcial', m: 83, n: 9 } };
const dia = (S, mais) => ({ dia: '2026-12-23', at: 'final', jornada: 440, S, cm: {}, ...mais });
const rota = (s, mais) => ({ s, turno: 'DIURNO', sit: 'EXECUTADO', pct: 97, vel: 14.04, saida: '07:00', volta: '14:00', veic: ['14'], gps: [['14', '07:30', '13:20', '', '']], ...mais });

test('o que há em cada dia do índice', () => {
  const { P } = tela(), t = d => P.tipoDia(IDX[d], d, HOJE);
  igual(['2026-12-23', '2026-12-20', '2026-12-22', '2026-12-19', HOJE, '2026-12-25'].map(t), ['fechado', 'sem', 'falha', 'nada', 'hoje', 'futuro']);
  assert.equal(P.tipoDia({ s: 'parcial', m: 80 }, '2026-12-18', HOJE), 'parcial');
  assert.equal(P.tipoDia({ s: 'erro', t: 1 }, '2026-12-18', HOJE), 'falha');
  assert.equal(P.tipoDia('final', '2026-12-18', HOJE), 'fechado', 'índice antigo, só com a palavra');
});

test('o dia que abre: o do endereço, ontem, ou o último com dados', () => {
  const { P } = tela(), e = (d, I = IDX, h = HOJE) => { const x = P.escolhe(I, d, h); return [x.mes, x.dia]; };
  igual(e(), ['2026-12', '2026-12-23']);
  igual(e('2026-12-21'), ['2026-12', '2026-12-21']);
  igual(e('2026-12-22'), ['2026-12', '2026-12-22'], 'dia com falha de leitura abre e diz o que houve');
  igual(e('2026-12-20'), ['2026-12', '2026-12-23'], 'dia sem coleta: o último do mesmo mês');
  igual(e(HOJE), ['2026-12', '2026-12-23'], 'hoje fica na tela da cidade');
  igual(e('2026-11-01'), ['2026-11', '2026-11-30']);
  igual(e('2026-10-01'), ['2026-10', null], 'mês sem nada continua no endereço');
  igual(e(undefined, IDX, '2027-01-01'), ['2026-12', '2026-12-24'], 'no dia 1 abre o mês de ontem');
  igual(e(undefined, {}), ['2026-12', null]);
  igual(e('2026-12-21', null), ['2026-12', '2026-12-21'], 'sem o índice, vale o endereço');
  igual(e(undefined, null), ['2026-12', null]);
});

test('resumo do mês, meses e dias vizinhos', () => {
  const { P } = tela();
  igual(P.doMes(IDX, '2026-12', HOJE), { n: 2, media: 96, meta: 1 });
  igual(P.doMes(IDX, '2026-10', HOJE), { n: 0, media: null, meta: 0 });
  igual(P.doMes({ '2026-12-10': { s: 'parcial', m: null, n: 0 } }, '2026-12', HOJE), { n: 0, media: null, meta: 0 });
  assert.equal(P.primeiroMes(IDX, HOJE), '2026-11');
  igual([P.mudaMes('2026-12', 1), P.mudaMes('2026-01', -1), P.mudaMes('2026-11', -1)], ['2027-01', '2025-12', '2026-10']);
  igual([P.vizinho(IDX, '2026-12-21', -1, HOJE), P.vizinho(IDX, '2026-12-21', 1, HOJE), P.vizinho(IDX, '2026-12-23', 1, HOJE)], ['2026-11-30', '2026-12-23', null], 'pula falha, dia sem coleta e hoje');
});

test('término e quanto passou do expediente', () => {
  const t = tela(), c = t.CID('trindade');
  const F = t.P.fatosDia(c, dia([
    rota('1'),                                                                       // expediente até 14:20 (saída mais jornada), terminou às 13:20
    rota('2', { gps: [['14', '07:30', '10:00', '', ''], ['14', '11:00', '15:05', '', '']], volta: '15:30' }),
    rota('3', { fs: '14:21' }),                                                       // o fim do setor apontado vale mais que o rastreio
    rota('4', { fs: '05:10' }),                                                       // apontamento fora da janela da rota: não vale
    rota('5', { sit: 'AGUARDANDO', pct: 0, saida: null, volta: null, gps: [], vel: null }),
    rota('6', { gps: [], volta: '16:00' }),                                           // sem rastreio nem apontamento: sem hora, e sem inventar
  ]), '2026-12-23');
  const m = Object.fromEntries(F.turnos[0].rotas.map(r => [r.rota, [r.fechou, r.passou]]));
  igual(m, { 1: ['13:20', 0], 2: ['15:05', 45], 3: ['14:21', 1], 4: ['13:20', 0], 5: [null, 0], 6: [null, 0] });
  igual([F.rotas, F.meta, F.incompletas, F.naoSairam, F.media], [6, 5, 0, 1, 97]);
});

test('término depois da meia-noite: no eixo do turno, não no relógio', () => {
  const t = tela();
  const N = (s, mais) => rota(s, { turno: 'NOTURNO', saida: '18:30', volta: '02:40', gps: [['9', '19:00', '23:50', '', ''], ['9', '00:20', '01:58', '', '']], ...mais });
  const F = t.P.fatosDia(t.CID('trindade'), dia([N('1'), N('2', { gps: [['9', '19:00', '01:10', '', '']], volta: '01:40' }), N('3', { gps: [['9', '20:00', '05:30', '', '']], volta: '06:00' }), N('4', { fs: '00:15' })]), '2026-12-23');
  igual(F.turnos[0].rotas.map(r => [r.rota, r.fechou, r.passou]), [['1', '01:58', 8], ['2', '01:10', 0], ['3', '05:30', 220], ['4', '00:15', 0]]);
  // Cidade de horário fixo: a noite vai até 03:20.
  const L = t.P.fatosDia(t.CID('luziania'), dia([N('8', { gps: [['9', '19:10', '03:35', '', '']], volta: '04:10' }), N('9', { gps: [['9', '19:10', '03:15', '', '']], volta: '03:50' })]), '2026-12-23');
  igual(L.turnos.map(x => [x.k, x.rotas.map(r => [r.fechou, r.passou])]), [['N', [['03:35', 15], ['03:15', 0]]]]);
});

test('ordem, fora da programação, peso só com balança, ruas só quando existem', () => {
  const t = tela(), c = t.CID('trindade');
  const S = [rota('10', { peso: 4210 }), rota('2', { nf: [['Rua A', 'Centro', 310], ['', '', 1240]] }), rota('7', { pct: 88 }), rota('8', { pct: 60 }), rota('9', { sit: 'AGUARDANDO', pct: 0, saida: null, volta: null, gps: [] }), rota('77', { fp: 1, pct: 30, nf: [] })];
  const F = t.P.fatosDia(c, dia(S, { pesa: 1 }), '2026-12-23');
  igual(F.turnos.map(x => [x.nome, x.rotas.map(r => r.rota)]), [['Diurno', ['9', '8', '7', '2', '10']], ['Não programados', ['77']]]);
  igual([F.rotas, F.meta, F.incompletas, F.naoSairam, F.media, F.peso], [5, 2, 2, 1, 86, 4210], 'a rota fora da programação não entra na conta do dia');
  igual(F.ruas, [{ rota: '2', ruas: [{ rua: 'Rua A', bairro: 'Centro', metros: 310 }, { rua: '', bairro: '', metros: 1240 }] }, { rota: '9', inteira: true, metros: 0, ruas: [] }]);
  igual(t.globais().slice(1), ['trindade', null], 'as regras voltam para o que estava aberto');
  const h = t.P.fechamento(F, '2026-12-23', 87);
  assert.match(h, /2 de 5 na meta.*<b>2<\/b> incompletas.*<b>1<\/b> não saiu.*<b>4,2 t<\/b>/s);
  assert.match(h, /1 rua e 1 rota inteira/);
  assert.match(h, /<span class="num">87%<\/span>/, 'a mesma média do calendário quando a diferença é só de arredondamento');
  assert.match(t.P.fechamento(F, '2026-12-23', 60), /<span class="num">86%<\/span>/);
  const sem = t.P.fechamento(t.P.fatosDia(c, dia([rota('1')]), '2026-12-23'), '2026-12-23', 97);
  assert.ok(!/ t<\/b>|Ruas que ficaram|class="grupo"/.test(sem), 'sem balança, sem ruas e com um turno só');
  assert.match(sem, /Turno Diurno/);
});

test('a linha é a da tela Rotas: término, "Não saiu", trilho vazio e o endereço do dia', () => {
  const t = tela(), h = t.P.fechamento(t.P.fatosDia(t.CID('trindade'), dia([rota('1', { sit: 'AGUARDANDO', pct: 0, saida: null, volta: null, gps: [], vel: null }), rota('2', { pct: 88, fs: '15:00', volta: '15:20' })]), '2026-12-23'), '2026-12-23');
  assert.match(h, /href="index\.html\?c=trindade&amp;r=2&amp;d=2026-12-23"/);
  assert.match(h, /aria-label="Rota 1, Trindade, Não saiu"/);
  assert.match(h, /class="rota s-aguardando".*?width:0%"><\/i><\/span><span class="num"><\/span>/s);
  assert.match(h, /<td class="c-prev">15:00<\/td><td class="c-obs ruim">passou 40 min<\/td>/, 'no computador a coluna já diz Expediente');
  assert.match(h, /<span class="obs-m ruim">passou 40 min do expediente<\/span>/);
  assert.match(h, />Término<.*>Expediente</s);
  assert.ok(!h.includes('Observação') && !h.includes('pulso') && !h.includes('Aguardando'));
});

test('dia parcial: até que hora, e a rota que ainda rodava não "terminou" nem "não saiu"', () => {
  const t = tela(), F = t.P.fatosDia(t.CID('trindade'), dia([rota('1', { sit: 'ATIVO', pct: 60, volta: null, uset: '15:50', gps: [['14', '07:30', '15:50', '', '']] }), rota('2', { sit: 'AGUARDANDO', pct: 0, saida: null, volta: null, gps: [] })], { at: '15:58' }), '2026-12-23');
  igual([F.parcial, F.turnos[0].rotas.map(r => [r.rota, r.fechou, r.passou])], ['15:58', [['2', null, 0], ['1', null, 0]]]);
  const h = t.P.fechamento(F, '2026-12-23');
  assert.match(h, /parcial até 15:58/);
  assert.match(h, /<b>1<\/b> aguardando/);
  assert.ok(!/não saiu/i.test(h));
});

test('calendário: no login sem a tela Cidades, hoje não é link', () => {
  const t = tela({ nega: ['cidades'] }), h = t.P.calendario(t.CID('anapolis'), IDX, '2026-12', '2026-12-23', HOJE);
  assert.doesNotMatch(h, /href="index\.html\?c=/); assert.match(h, /<span class="dia-c"><span class="dia-n">24<\/span><span class="dia-p">hoje<\/span><\/span>/);
});
test('calendário: semanas certas, hoje leva à cidade, dia sem coleta não abre, falha abre', () => {
  const t = tela(), h = t.P.calendario(t.CID('anapolis'), IDX, '2026-12', '2026-12-23', HOJE), n = (h.match(/<li /g) || []).length;
  assert.equal(n, 35);
  assert.equal(h.indexOf('<span class="dia-n">1<'), h.indexOf('<span class="dia-n">'), '1/12/2026 é terça: duas casas vazias antes');
  assert.equal((h.slice(0, h.indexOf('dia-n')).match(/aria-hidden="true"><\/li>/g) || []).length, 2);
  assert.match(h, /href="index\.html\?c=anapolis" aria-label="Hoje, 24 de dezembro\. Abre a tela da cidade".*?>hoje</);
  assert.match(h, /data-dia="2026-12-23" data-foco="2026-12-23" aria-current="date" href="index\.html\?v=hist&amp;c=anapolis&amp;d=2026-12-23" aria-label="23 de dezembro, 97% coletado"/);
  assert.match(h, /aria-label="22 de dezembro, a leitura falhou".*?>falha</);
  assert.ok(!/data-dia="2026-12-(20|19|25)"/.test(h));
  assert.match(h, /<span class="dia-n">20<\/span><span class="so-leitor">, sem coleta registrada/);
  const casa = x => t.P.casa(t.CID('anapolis'), { '2026-12-10': x }, '2026-12-10', null, HOJE);
  assert.match(casa(v(71)), /dia-p ruim">71%/);
  assert.match(casa({ s: 'parcial', m: 80 }), />parcial<\/span><span class="barra"/);
  assert.ok(!/%|barra/.test(casa(v(null)).replace(/href="[^"]*"/, '')), 'sem média fica em branco, nunca zero');
});

test('a resposta que chega atrasada, de outro dia ou de outra cidade, não aparece', async () => {
  const t = tela(), F = () => t.el('hisFech').innerHTML;
  t.abre({ idx: { trindade: IDX, anapolis: IDX }, dest: { c: 'trindade', d: '2026-12-21' } });
  assert.match(F(), /Carregando 21\/12\./);
  t.abre({ dest: { c: 'anapolis', d: '2026-12-23' } });
  assert.match(F(), /Carregando 23\/12\./);
  const p = k => t.pedidos.find(x => x.k === k);
  p('trindade 2026-12-21').ok(dia([rota('1111')], { dia: '2026-12-21' })); await espera();
  assert.match(F(), /Carregando 23\/12\./);
  p('anapolis 2026-12-23').ok(dia([rota('2222')])); await espera();
  assert.ok(F().includes('2222') && !F().includes('1111'));
  assert.match(t.el('hisVoz').textContent, /^Quarta-feira, 23\/12\/2026, média de 97%, 1 de 1 na meta\.$/);
  assert.equal(t.pedidos.length, 2, 'desenhar de novo não baixa de novo');
  t.abre({ dest: { c: 'trindade', d: '2026-12-21' } });
  assert.ok(F().includes('1111'), 'o dia já baixado abre na hora');
});

test('a falha de um dia não aparece em outro, e o dia que não abriu tenta de novo quando a pessoa pede', async () => {
  const t = tela(), F = () => t.el('hisFech').innerHTML;
  t.abre({ idx: { trindade: IDX }, dest: { c: 'trindade', d: '2026-12-21' } });
  t.abre({ dest: { c: 'trindade', d: '2026-12-23' } });
  t.pedidos[0].er(new Error('x')); await espera();
  assert.match(F(), /Carregando 23\/12\./);
  t.pedidos[1].er(new Error('x')); await espera();
  assert.match(F(), /Não foi possível abrir este dia\./);
  t.TelaHistorico.desenha();
  assert.equal(t.pedidos.length, 2, 'não insiste sozinha');
  t.clica({ '[data-dedia]': {} });
  assert.equal(t.pedidos.length, 3);
  t.pedidos[2].ok(dia([rota('3333')])); await espera();
  assert.ok(F().includes('3333'));
});

test('índice: baixando, que não veio e cidade nova', async () => {
  const t = tela(), frase = () => t.el('hisFrase').innerHTML;
  t.abre({ dest: { c: 'trindade' } });
  assert.match(frase(), /Carregando os dias/);
  t.abre({ idx: { trindade: null }, dest: { c: 'trindade', d: '2026-12-21' } });
  assert.match(frase(), /não pôde ser carregado.*data-denovo/);
  assert.equal(t.pedidos.length, 1, 'o dia pedido no endereço abre mesmo sem o calendário');
  igual([t.el('hisAnt').attrs['aria-disabled'], t.el('hisSeg').attrs['aria-disabled']], ['true', 'true']);
  t.clica({ '[data-denovo]': {} }); igual(t.idos, ['carregar']);
  t.abre({ idx: { trindade: {} }, dest: { c: 'trindade' } });
  assert.match(frase(), /Ainda não há dias guardados nesta cidade/);
});

test('mês: setas travam nas pontas; mês sem dado avisa', () => {
  const t = tela();
  t.abre({ idx: { trindade: { '2026-10-15': v(90), ...IDX, '2026-11-28': undefined, '2026-11-30': undefined } }, dest: { c: 'trindade' } });
  igual([t.el('hisMes').textContent, t.el('hisSeg').attrs['aria-disabled'], t.el('hisAnt').attrs['aria-disabled']], ['Dezembro de 2026', 'true', 'false']);
  t.el('hisSeg').ouve.click(); igual(t.idos, []);
  t.el('hisAnt').ouve.click(); igual(t.idos, [{ tela: 'historico', c: 'trindade', d: '2026-11-01' }]);
  assert.match(t.el('hisFrase').innerHTML, /Não há dados guardados neste mês/);
  igual([t.el('hisMes').textContent, t.el('hisCal').hidden, t.el('hisFech').hidden], ['Novembro de 2026', true, true]);
  t.el('hisAnt').ouve.click(); igual([t.idos[1].d, t.el('hisAnt').attrs['aria-disabled']], ['2026-10-15', 'true']);
});

test('toques: o dia já aberto não recarrega, abrir em outra aba continua valendo, relatório que não abre avisa', async () => {
  const t = tela(), a = d => ({ 'a[data-dia]': { dataset: { dia: d } } });
  t.abre({ idx: { trindade: IDX }, mem: { 'trindade 2026-12-23': dia([rota('1')]) }, dest: { c: 'trindade' } });
  assert.equal(t.clica(a('2026-12-23')).parou, true);
  assert.equal(t.clica(a('2026-12-21')).parou, undefined);
  assert.equal(t.clica(a('2026-12-23'), { ctrlKey: true }).parou, undefined);
  t.poe({ rel: false }); t.el('rel'); t.document.getElementById = (f => id => id === 'rel' ? null : f(id))(t.document.getElementById);
  t.clica({ '#hisRel': {} }); await espera();
  igual(t.recados, ['Não foi possível abrir o relatório. Tente de novo.']);
});

test('uma cidade só no acesso: o nome no lugar da escolha; setinha só para quem veio de uma cidade', () => {
  const t = tela({ cidades: ['anapolis'] });
  t.abre({ idx: { anapolis: IDX }, dest: {} });
  igual([t.el('hisF').hidden, t.el('hisNome').hidden, t.el('hisNome').textContent], [true, false, 'Anápolis']);
  t.abre({ volta: { href: 'index.html?v=rotas', texto: 'Todas as rotas' } }); assert.equal(t.el('hisVolta').innerHTML, '');
  t.abre({ volta: { href: 'index.html?c=todas', texto: 'Todas as cidades' } }); assert.equal(t.el('hisVolta').innerHTML, '');
  t.abre({ volta: { href: 'index.html?c=anapolis&t=DIURNO', texto: 'Anápolis' } }); assert.match(t.el('hisVolta').innerHTML, /data-volta href="index\.html\?c=anapolis&amp;t=DIURNO">Anápolis</);
});

test('texto que vem dos dados sai escapado', () => {
  const t = tela(), h = t.P.fechamento(t.P.fatosDia(t.CID('trindade'), dia([rota('<i>1', { turno: '<b>', veic: ['<img>'], gps: [], nf: [['<script>', '"x"<u>', 5]] }), rota('2')]), '2026-12-23'), '2026-12-23');
  assert.ok(!/<i>1|<b>[^\d]|<img>|<script>|<u>/.test(h));
});

test('entre a meia-noite e as 04:00 o dia que ainda roda não é dia passado', () => {
  const t = tela({ agora: '2026-12-25T00:40:00-03:00' });
  t.abre({ idx: { trindade: IDX }, dest: { c: 'trindade' }, mem: { 'trindade 2026-12-23': dia([rota('1')]) } });
  assert.match(t.el('hisVoz').textContent, /^Quarta-feira, 23\/12\/2026/);
  assert.match(t.el('hisDias').innerHTML, /aria-label="Hoje, 24 de dezembro\. Abre a tela da cidade"/);
  assert.ok(!/data-dia="2026-12-24"/.test(t.el('hisDias').innerHTML));
  assert.match(t.el('hisFrase').innerHTML, /2 dias com coleta/);
  const u = tela({ agora: '2026-12-25T04:00:00-03:00' });
  u.abre({ idx: { trindade: IDX }, dest: { c: 'trindade' } });
  igual(u.pedidos.map(p => p.k), ['trindade 2026-12-24'], 'às 04:00 o dia vira');
});

test('na virada do mês, a madrugada do dia 1 ainda é o mês anterior', () => {
  const t = tela({ agora: '2027-01-01T01:00:00-03:00' });
  t.abre({ idx: { trindade: IDX }, dest: { c: 'trindade' } });
  igual([t.el('hisMes').textContent, t.el('hisSeg').attrs['aria-disabled']], ['Dezembro de 2026', 'true']);
});

const LINHA = [['A', [[-16.6, -49.4], [-16.6, -49.39]]]], naoSaiu = mais => rota('9', { sit: 'AGUARDANDO', pct: 0, saida: null, volta: null, gps: [], vel: null, lin: LINHA, ...mais });
test('ruas sem coleta: a rota que não saiu entra inteira, e a conta de ruas não se passa pelo total', () => {
  const t = tela(), F = (S, mais) => t.P.fatosDia(t.CID('trindade'), dia(S, mais), '2026-12-23'), h = (S, mais) => t.P.fechamento(F(S, mais), '2026-12-23');
  const nf = { nf: [['Rua A', 'Centro', 310], ['Rua B', '', 90]] };
  assert.match(h([rota('2', nf), naoSaiu()]), /<span class="item-lado">2 ruas e 1 rota inteira<\/span>/);
  assert.match(h([rota('2', nf), naoSaiu()]), /<h3>Rota 9<\/h3><p class="obs">Não saiu: a rota inteira ficou sem coleta, 1,1 km\.<\/p>/);
  assert.match(h([rota('2'), naoSaiu()]), /<span class="item-lado">1 rota inteira<\/span>/);
  assert.match(h([rota('2'), naoSaiu({ lin: [] })]), /Não saiu: a rota inteira ficou sem coleta\.</, 'sem o percurso cadastrado, sem inventar distância');
  assert.match(h([rota('2', nf)]), /<span class="item-lado">2 ruas<\/span>/);
  assert.ok(!/rota inteira/.test(h([rota('2', nf), naoSaiu()], { at: '15:58' })), 'no dia parcial ela ainda podia sair');
});

test('trecho sem nome: a mesma palavra, a mesma conta e a mesma distância da tela da rota', () => {
  const t = tela(), h = nf => t.P.fechamento(t.P.fatosDia(t.CID('trindade'), dia([rota('2', { nf })]), '2026-12-23'), '2026-12-23');
  const a = h([['(trecho sem nome)', '', 997], ['Rua A', 'Centro', 310]]);
  assert.ok(!a.includes('(trecho'));
  assert.match(a, /<span class="item-lado">1 rua<\/span>/);
  assert.match(a, /Trecho sem nome<\/span><span class="obs">1,0 km</);
  assert.match(h([['', '', 40], ['(trecho sem nome)', '', 50]]), /<span class="item-lado">2 trechos<\/span>/);
});

test('o texto falado diz a mesma média que está escrita', async () => {
  const t = tela();   // a soma das rotas dá 92,5; o calendário, com as frações de cada uma, 92
  t.abre({ idx: { trindade: { ...IDX, '2026-12-23': v(92) } }, mem: { 'trindade 2026-12-23': dia([rota('1', { pct: 90 }), rota('2', { pct: 95 })]) }, dest: { c: 'trindade', d: '2026-12-23' } });
  assert.match(t.el('hisFech').innerHTML, /<span class="num">92%<\/span><\/span><\/div><p class="contagem">/);
  assert.match(t.el('hisVoz').textContent, /média de 92%/);
});

test('índice estragado: média que não é número não chega à tela', () => {
  const t = tela(), mau = { s: 'final', m: '"><img src=x onerror=alert(1)>', n: 3 };
  assert.ok(!/<img/.test(t.P.casa(t.CID('anapolis'), { '2026-12-10': mau }, '2026-12-10', null, HOJE)));
});

test('arquivo: fim de linha LF, sem BOM, sem endereço de fora', () => {
  const s = ler('docs/historico.js');
  assert.ok(!s.includes('\r') && s.charCodeAt(0) !== 0xfeff && !/https?:\/\//.test(s));
});

test('com o index.html anterior ainda em cópia no navegador, o mês atual abre do mesmo jeito', () => {
  const t = tela({ paginaAntiga: true }); t.abre({ dest: { c: 'trindade' }, idx: { trindade: IDX } });
  assert.match(t.el('hisDias').innerHTML, /Hoje, 24 de/);
});

test('velocidade na tabela do dia: de coleta nos dias com a conta nova, média nos antigos', () => {
  const t = tela(), tabela = mais => { t.abre({ idx: { trindade: IDX }, mem: { 'trindade 2026-12-23': dia([rota('1')], mais) }, dest: { c: 'trindade', d: '2026-12-23' } }); return t.el('hisFech').innerHTML; };
  const novo = tabela({ vc: 1 }), velho = tabela({});
  assert.match(novo, /Velocidade de coleta \(km\/h\)/); assert.match(novo, /coletado, velocidade de coleta e hora/); assert.doesNotMatch(novo, /[Vv]elocidade média/);
  assert.match(velho, /Velocidade média \(km\/h\)/); assert.match(velho, /coletado, velocidade média e hora/); assert.doesNotMatch(velho, /[Vv]elocidade de coleta/);
});
