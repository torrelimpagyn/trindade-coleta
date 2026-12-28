// Tela "Todas as cidades" (docs/cidades.js): os números de cada cidade, a ordem, os estados e o total.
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
function tela({ lista, dados = {}, falha = [], baixando = [] }) {
  const src = [
    html.slice(html.search(/<script>\r?\nlet D=null/) + 8, html.indexOf('// ------------------------------------------------ telas')),
    corte('function minBRT()', 'const PARADO=20;'),
    corte('function turnosLista()', 'const SEMD=', false), corte('const st=v=>', 'const preDe=', false),
    corte('/*PURAS-INI*/', '/*PURAS-FIM*/'),
    corte('function comDia(', 'finally{[D,CX,DIA]=G}}'),
    corte('function resumoCid(c,d)', 'finally{D=D0;CX=C0;DIA=V0}}'),
    'const HD=new Map(),HE=new Map();let HP=new Set(),HSEMD=false;',
    'const numS=(a,b)=>String(a.s).localeCompare(String(b.s),"pt-BR",{numeric:true});',
    'globalThis.__poe=(s,d)=>HD.set(s,d);globalThis.__falha=s=>HE.set(s,new Error("x"));globalThis.__baixando=s=>HP.add(s);globalThis.__globais=()=>[D,CX&&CX.s,DIA];',
  ].join('\n');
  const ctx = vm.createContext({
    TC: { cidades: l => l.filter(c => lista.includes(c.s)), acesso: () => ({}), podeFuncao: () => true },
    location: { search: '' }, localStorage: { getItem: () => null }, console, Intl, URLSearchParams, URL,
    matchMedia: () => ({ matches: false, addEventListener() {} }), document: { getElementById: () => ({}) },
  });
  vm.runInContext('(()=>{const R=Date,b=R.parse("2026-12-24T14:33:00-03:00");globalThis.Date=class extends R{constructor(...a){a.length?super(...a):super(b)}static now(){return b}}})()', ctx);
  vm.runInContext('globalThis.window=globalThis', ctx);
  for (const f of ['telas', 'rotas', 'cidades']) vm.runInContext(ler(`docs/${f}.js`), ctx);
  vm.runInContext(src, ctx);
  for (const [s, d] of Object.entries(dados)) ctx.__poe(s, d);
  falha.forEach(s => ctx.__falha(s));
  baixando.forEach(s => ctx.__baixando(s));
  return ctx;
}
const dia = (S, mais = {}) => ({ dia: '2026-12-24', at: '14:30', jornada: 440, S, cm: {}, garagem: [-16, -49], ...mais });
const rota = (s, mais) => ({ s, turno: 'DIURNO', sit: 'ATIVO', pct: 50, vel: 12.34, dist: 40, saida: '07:00', veic: ['14'], gps: [], ...mais });
const parada = (s, mais) => rota(s, { sit: 'AGUARDANDO', pct: 0, vel: null, saida: null, veic: [], ...mais });
const feita = (s, pct) => rota(s, { sit: 'EXECUTADO', pct, zf: 'garagem', uset: '11:00', volta: '12:00' });
const texto = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const cid = (t, id) => t.TelaCidades.puras.dados().find(c => c.id === id);
const lin = (t, id, todas) => t.TelaCidades.puras.linha(cid(t, id), todas);
const celula = (h, c) => texto(new RegExp(`<td class="${c}[^"]*">(.*?)</td>`).exec(h)[1]);
const rotulo = h => /aria-label="([^"]*)"/.exec(h)[1];

const VARIAS = {
  trindade: dia([rota('1', { eta: '15:20' }), rota('2', { ritmo: 0.5 }), rota('3', { pct: 70, eta: '14:10' }), feita('4', 94.6), feita('5', 82), parada('6')], { cm: { 6: ['10:00', 5] } }),
  anapolis: dia([rota('1', { pct: 60, eta: '14:00' }), feita('2', 99), rota('9', { turno: 'NOTURNO', sit: 'AGUARDANDO', pct: 0, saida: null }), rota('8', { fp: 1 })]),
  jatai: dia([parada('1'), parada('2')]),
  jandira: dia([feita('1', 97)], { at: 'final' }),
  araguari: dia([rota('1', { eta: '15:30' })], { at: '13:54' }),
  timoteo: dia([]),
};

test('os números de cada cidade e do total são os da tela Rotas agrupada por cidade', () => {
  const t = tela({ lista: Object.keys(VARIAS), dados: VARIAS });
  const R = t.TelaRotas.dados(), C = t.TelaCidades.puras.dados();
  const conta = L => { const n = t.Telas.conta(L), r = t.Telas.resumo(L); return { n: n.total, execucao: n.execucao, acao: n.acao, media: r.media, meta: r.meta }; };
  const so = c => ({ n: c.n, execucao: c.execucao, acao: c.acao, media: c.media, meta: c.meta });
  assert.equal(C.length, 6);
  for (const c of C) {
    const L = R.rotas.filter(r => r.cidade === c.id);
    assert.deepEqual(so(c), conta(L), c.id);
    if (!L.length) continue;
    const grupo = texto(t.Telas.linhaResumo('grupo', c.nome, c.turno, L, 0)), h = t.TelaCidades.puras.linha(c);
    if (c.media == null) assert.match(grupo, /0 de \d+ saíram/);
    else for (const x of [c.media + '%', `${c.meta} de ${c.n} na meta`]) { assert.ok(grupo.includes(x), c.id + ': ' + grupo); assert.ok(texto(h).includes(x), c.id + ': ' + texto(h)); }
  }
  const total = texto(t.Telas.linhaResumo('total', 'Total geral', '', R.rotas, 0)), pe = texto(t.TelaCidades.puras.pe(C)), g = conta(R.rotas);
  for (const x of [g.media + '%', `${g.meta} de ${g.n} na meta`]) { assert.ok(total.includes(x), total); assert.ok(pe.includes(x), pe); }
  assert.ok(pe.startsWith('Total geral'), pe);
});

test('linha com ação: quantas rotas pedem ação, sem previsão e em vermelho', () => {
  const t = tela({ lista: ['trindade'], dados: VARIAS }), h = lin(t, 'trindade'), c = cid(t, 'trindade');
  assert.equal(c.acao, 3);                       // passa do expediente, ritmo baixo e ainda na garagem
  assert.match(celula(h, 'c-obs'), /^3 precisam de ação/);
  assert.match(h, /<td class="c-prev ruim">.*sem previsão/);
  assert.match(h, /class="ruim"><i class="pulso"/);
  assert.match(h, /href="index\.html\?c=trindade"/);
  assert.match(rotulo(h), /^Trindade, Diurno, 69% coletado, 1 de 6 na meta, 3 precisam de ação, sem previsão$/);
});

test('só a rota ainda na garagem: âmbar, e não vermelho', () => {
  const t = tela({ lista: ['jatai'], dados: { jatai: dia([rota('1', { eta: '14:00' }), parada('2')], { cm: { 2: ['10:00', 5] } }) } }), h = lin(t, 'jatai');
  assert.match(h, /class="atencao"><i class="pulso"/);
  assert.equal(celula(h, 'c-obs'), '1 precisa de ação');
});

test('última previsão: a mais tarde entre as rotas em execução, vermelha só se ela passa do expediente', () => {
  const p = L => lin(tela({ lista: ['jatai'], dados: { jatai: dia(L) } }), 'jatai');
  const a = p([rota('1', { eta: '13:10' }), rota('2', { eta: '14:05' }), feita('3', 99)]);
  assert.equal(celula(a, 'c-prev'), '14:05');
  assert.doesNotMatch(a, /c-prev ruim/);
  const b = p([rota('1', { eta: '13:10' }), rota('2', { eta: '15:20' })]);
  assert.match(b, /<td class="c-prev ruim">15:20/);
  const c = p([rota('1', { eta: '23:40', saida: '19:00', turno: 'NOTURNO' }), rota('2', { eta: '01:30', saida: '19:00', turno: 'NOTURNO' })]);
  assert.equal(celula(c, 'c-prev'), '01:30');     // depois da meia-noite é mais tarde que 23:40
});

test('turno que não começou: barra vazia, porcentagem em branco e a frase', () => {
  const h = lin(tela({ lista: ['jatai'], dados: VARIAS }), 'jatai');
  assert.equal(celula(h, 'c-col'), '');
  assert.equal(celula(h, 'c-meta'), '');
  assert.equal(celula(h, 'c-prev'), '');
  assert.equal(celula(h, 'c-obs'), 'turno não começou');
  assert.doesNotMatch(texto(h), /0%|0 de/);
});

test('dia encerrado: sem previsão e sem "em execução"', () => {
  const h = lin(tela({ lista: ['jandira'], dados: VARIAS }), 'jandira');
  assert.equal(celula(h, 'c-obs'), 'dia encerrado');
  assert.equal(celula(h, 'c-prev'), '');
  assert.doesNotMatch(h, /em execução/);
  assert.match(texto(h), /97%.*1 de 1/);
});

test('dado parado: a hora do último dado, sem previsão e sem pedir ação', () => {
  const t = tela({ lista: ['araguari'], dados: VARIAS }), h = lin(t, 'araguari');
  assert.equal(celula(h, 'c-obs'), 'sem dados novos desde 13:54');
  assert.equal(celula(h, 'c-prev'), '');
  assert.equal(cid(t, 'araguari').acao, 0);
  const nenhuma = tela({ lista: ['jatai'], dados: { jatai: dia([parada('1')], { at: '13:54' }) } });
  assert.doesNotMatch(lin(nenhuma, 'jatai'), /não começou/);   // com o dado velho não dá para afirmar isso
});

test('baixando, fora do ar e sem rota no turno: só o nome e a frase, e a linha continua sendo um link', () => {
  const t = tela({ lista: ['jandira', 'jatai', 'timoteo', 'anapolis', 'trindade'], baixando: ['jandira'], falha: ['jatai'], dados: { timoteo: dia([]), anapolis: VARIAS.anapolis, trindade: VARIAS.trindade } });
  for (const [id, frase] of [['jandira', 'carregando'], ['jatai', 'dados de hoje indisponíveis'], ['timoteo', 'nenhuma rota no turno de agora']]) {
    const h = lin(t, id);
    assert.equal(celula(h, 'c-obs'), frase);
    assert.match(h, new RegExp(`href="index\\.html\\?c=${id}"`));
    assert.doesNotMatch(texto(h), /\d/);
  }
  assert.match(texto(t.TelaCidades.puras.pe(t.TelaCidades.puras.dados())), /^Total de 3 cidades/);   // o total diz de quantas é
});

test('a atualização que não chegou aparece na linha da cidade, menos quando faltou em todas (aí o aviso é um só)', () => {
  const t = tela({ lista: ['anapolis'], falha: ['anapolis'], dados: VARIAS });
  assert.equal(celula(lin(t, 'anapolis', false), 'c-obs'), 'não atualizou, dados das 14:30');
  assert.equal(celula(lin(t, 'anapolis', true), 'c-obs'), '');
});

test('com uma cidade só o pé não repete a linha dela', () => {
  const t = tela({ lista: ['trindade', 'timoteo'], dados: { trindade: VARIAS.trindade, timoteo: dia([]) } });
  assert.equal(t.TelaCidades.puras.pe(t.TelaCidades.puras.dados()), '');
});

test('ordem: ação primeiro, nome e menor coletado', () => {
  const { ordena } = tela({ lista: [] }).TelaCidades.puras;
  const L = [{ id: 'a', nome: 'Zulu', acao: 0, media: 90 }, { id: 'b', nome: 'Ágata', acao: 1, media: 80 }, { id: 'c', nome: 'Beta', acao: 3, media: 85 }, { id: 'd', nome: 'Alfa', acao: 1, media: 70 }, { id: 'e', nome: 'Casa', indisponivel: true }, { id: 'f', nome: 'Dado', acao: 0, media: null }, { id: 'g', nome: 'Eco', acao: 0, media: 60 }]
    .map((c, i) => ({ ...c, ordem: i }));
  const ids = o => ordena(L, o).map(c => c.id).join('');
  assert.equal(ids('acao'), 'cdbaefg');   // mais ações; no empate, menor coletado; depois a ordem de sempre
  assert.equal(ids('nome'), 'bdcefga');
  assert.equal(ids('pct'), 'gdbcaef');    // sem porcentagem vai para o fim
});

test('só as cidades do acesso, o que estava aberto volta ao lugar e texto dos dados nunca vira HTML', () => {
  const t = tela({ lista: ['anapolis'], dados: { ...VARIAS, anapolis: dia([rota('1', { eta: '<img src=x>15:20', turno: '<b>X' })]) } }), antes = JSON.stringify(t.__globais());
  assert.deepEqual(Array.from(t.TelaCidades.puras.dados(), c => c.id), ['anapolis']);
  assert.equal(JSON.stringify(t.__globais()), antes);
  assert.doesNotMatch(lin(t, 'anapolis'), /<img|<b>X/);
});

test('uma cidade com dado quebrado não derruba as outras', () => {
  const t = tela({ lista: ['anapolis', 'jatai'], dados: { anapolis: { dia: '2026-12-24', at: '14:30' }, jatai: VARIAS.jatai } });
  assert.equal(cid(t, 'anapolis').indisponivel, true);
  assert.equal(cid(t, 'jatai').n, 2);
});

test('no celular o caminho para Configurações fica no fim desta tela, só para administrador', () => {
  assert.match(html, /<p class="q-cfg-l" id="cfgL" hidden><a [^>]*href="config\.html">Configurações<\/a><\/p>/);   // nasce escondido
  assert.match(html, /gi\('cfgL'\)\.hidden=!ADM\|\|t!=='home'/);
  assert.match(html, /const ADM=!!\(TC\.acesso\(\)\|\|\{\}\)\.sb&&TC\.podeFuncao\('adm'\)/);
  assert.ok(html.indexOf('id="cfgL"') > html.indexOf('id="home"'));
});
