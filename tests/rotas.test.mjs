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

// Relógio parado em 24/12/2026, 14:33 de Brasília (ou em outra hora do mesmo dia).
function tela(cidades, { acesso = true, hora = '14:33' } = {}) {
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
  vm.runInContext('(()=>{const R=Date,b=R.parse("2026-12-24T' + hora + ':00-03:00");globalThis.Date=class extends R{constructor(...a){a.length?super(...a):super(b)}static now(){return b}}})()', ctx);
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

test('aguardando não mostra percentual nem velocidade; fora da programação e sem sair fica de fora', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([
    rota('10', { sit: 'AGUARDANDO', pct: 0, vel: null, saida: null, veic: [] }),
    rota('11', {}), rota('12', { fp: 1, sit: 'AGUARDANDO', pct: 0, vel: null, saida: null, veic: [] }),
  ]) } });
  const R = t.TelaRotas.dados().rotas;
  igual(R.map(r => r.rota), ['10', '11']);
  assert.equal(R[0].situacao, 'aguardando');
  assert.equal(R[0].pct, null);
  assert.equal(R[0].vel, null);
  igual(R[0].caminhoes, []);
});

test('repasse: a rota fora da programação que está na rua aparece marcada e sem alerta', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([
    rota('10', { pct: 80 }),
    rota('12', { fp: 1, turno: 'NOTURNO', pct: 24, ritmo: 0.5, eta: '15:20' }),               // na rua: aparece mesmo com outro turno no cadastro
    rota('13', { fp: 1, sit: 'EXECUTADO', pct: 96, nc: 1, volta: '11:00' }),                         // já encerrou, no turno de agora
    rota('14', { fp: 1, turno: 'NOTURNO', sit: 'EXECUTADO', pct: 30, saida: '04:30', volta: '06:20' }),   // encerrou antes de o turno de agora começar
  ]) } });
  const { rotas: R, cidades: [c] } = t.TelaRotas.dados();
  igual(R.map(r => [r.rota, !!r.repasse, r.turno]), [['10', false, 'Diurno'], ['12', true, 'Diurno'], ['13', true, 'Diurno']], 'vale a hora em que rodou, não o turno do cadastro');
  const x = R[1];
  igual([x.situacao, x.pct, x.acao, x.passaMin, x.semPrevisao, x.previsao, x.eta, x.semConfirma], ['execucao', 24, false, 0, false, null, null, null], 'a meta de 95% não vale para o repasse');
  igual([R[2].situacao, R[2].semConfirma], ['encerrada', null], 'nem finalizada nem incompleta');
  assert.match(t.TelaRotas.puras.linhaRota(R[2], true), /s-encerrada.*Encerrada/);
  igual(t.TelaRotas.puras.filtra(R, { busca: '', cidade: '', turno: '', sit: 'incompleta' }).map(r => r.rota), []);
  assert.equal(c.nRotas, 3);
  assert.match(t.TelaRotas.puras.linhaRota(x, true), /<td class="c-obs">repasse/);
  assert.match(t.TelaRotas.puras.linhaRota(x, true), /aria-label="Rota 12, [^"]*repasse, fora da média/);
  assert.doesNotMatch(t.TelaRotas.puras.linhaRota(R[0], true), /repasse/);
});

test('à noite só fica o repasse que rodou depois que o turno da noite começou', () => {
  for (const [c, noite] of [['valparaiso', 'INTEGRAL'], ['jatai', 'NOTURNO']]) {   // com e sem horário de turno cadastrado
    const t = tela({ lista: [c], dados: { [c]: dia([
      rota('2001', { sit: 'EXECUTADO', pct: 97, volta: '14:00' }),
      rota('1004', { turno: noite, saida: '19:00' }),
      rota('3001', { fp: 1, sit: 'EXECUTADO', pct: 16, saida: '07:25', volta: '13:51' }),
      rota('2013', { fp: 1, sit: 'EXECUTADO', pct: 30, saida: '19:10', volta: '20:10' }),
      rota('2007', { fp: 1, turno: noite, pct: 24, saida: '19:24' }),
    ], { at: '20:58' }) } }, { hora: '21:00' });
    igual(t.TelaRotas.dados().rotas.map(r => [r.rota, r.situacao]), [['1004', 'execucao'], ['2007', 'execucao'], ['2013', 'encerrada']], c);
  }
});

test('cidade só com repasse: a rota aparece, na rua ou encerrada, e a cidade não diz que está sem rota', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([rota('12', { fp: 1 }), rota('13', { fp: 1, sit: 'EXECUTADO', pct: 30, volta: '11:00' })]) } });
  const { rotas: R, cidades: [c] } = t.TelaRotas.dados();
  igual([R.map(r => r.rota), c.nRotas, R[0].turno], [['12', '13'], 2, '']);
  assert.equal(t.Telas.avisoCidade(c), '');
});

test('o total embaixo da lista não muda por causa de repasse', () => {
  const { temTotal } = tela({ lista: [] }).TelaRotas.puras, p = { }, r = { repasse: true };
  assert.equal(temTotal({ a: [p, p], b: [p] }, { a: 2, b: 1 }, true), true);
  assert.equal(temTotal({ a: [p, p], b: [p], c: [r] }, { a: 2, b: 1, c: 2 }, true), true, 'cidade que só entrou pelo repasse não corta a soma');
  assert.equal(temTotal({ a: [p, p], c: [r] }, { a: 2 }, true), false, 'uma cidade só com rota programada: não repete a linha dela');
  assert.equal(temTotal({ a: [p, p], c: [r] }, { a: 2 }, false), true, 'na lista corrida o total aparece');
  assert.equal(temTotal({ a: [p], b: [p] }, { a: 2, b: 1 }, true), false, 'cidade cortada pelo filtro');
  assert.equal(temTotal({ c: [r] }, {}, false), false);
});

test('repasse fica no fim, fora da média, da contagem e do total', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([rota('10', { pct: 80 }), rota('11', { pct: 60 }), rota('12', { fp: 1, pct: 20 })]) } });
  const { separa, linhas } = t.TelaRotas.puras, R = t.TelaRotas.dados().rotas, S = separa(R);
  igual([S.prog.map(r => r.rota), S.rep.map(r => r.rota)], [['10', '11'], ['12']]);
  const ordem = o => [...linhas(R, o, true).matchAll(/data-r="(\d+)"/g)].map(m => m[1]);
  igual([ordem('pct:asc'), ordem('acao'), ordem('rota:asc')], [['11', '10', '12'], ['11', '10', '12'], ['10', '11', '12']]);
  const h = t.Telas.contagem(t.Telas.conta(R));
  assert.match(h, /<b>2<\/b> rotas/);
  assert.match(h, /<b>2<\/b> em execução/);
  assert.match(h, /<b>1<\/b> repasse</);
  assert.equal(t.Telas.resumo(R).media, 70);
  assert.match(t.Telas.linhaResumo('grupo', 'Jataí', '', R, 0), /0 de 2 na meta/);
  assert.doesNotMatch(t.Telas.contagem(t.Telas.conta(S.prog)), /repasse/, 'sem repasse a contagem fica como era');
  assert.match(t.Telas.contagem({ ...t.Telas.conta(S.rep), de: 2 }), /<b>0<\/b> de 2 rotas.*<b>1<\/b> repasse</);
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
