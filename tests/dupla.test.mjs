// Checagem dupla: quando o rastreio não confirma o percentual da INLOG (o coletor marca nc), a rota não aparece como concluída em tela nenhuma.
// Roda as regras do próprio index.html com rotas inventadas; nada aqui é dado real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ler = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = ler('docs/index.html');
const corte = (a, b) => { const i = html.indexOf(a), j = html.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return html.slice(i, j); };
const AGORA = '(()=>{const R=Date,b=R.parse("2026-12-30T08:46:00-03:00");globalThis.Date=class extends R{constructor(...a){a.length?super(...a):super(b)}static now(){return b}}})();globalThis.window=globalThis';

function pagina() {
  const E = new Map(), caixa = id => { if (!E.has(id)) { let h = ''; E.set(id, { id, dataset: {}, firstChild: null, contains: () => false, querySelectorAll: () => [], get innerHTML() { return h; }, set innerHTML(v) { h = v; this.firstChild = v ? {} : null; } }); } return E.get(id); };
  const ctx = vm.createContext({ TC: { cidades: l => l, acesso: () => ({}), podeFuncao: () => true }, console, Intl, URLSearchParams, URL, setTimeout, clearTimeout,
    localStorage: { getItem: () => null }, document: { getElementById: caixa, activeElement: null, querySelector: () => null } });
  vm.runInContext(AGORA, ctx);
  for (const f of ['telas.js', 'rota.js']) vm.runInContext(ler('docs/' + f), ctx);
  vm.runInContext(html.slice(html.search(/<script>\r?\nlet D=null/) + 8, html.indexOf('const coresMapa='))
    + corte('const ICO_MP=', 'const pino=') + corte('const TTXT=', 'const lgi=') + corte('const lgi=', 'const camBt=') + corte('const LG_CAM=', '// o que está na folha')
    + corte('/*PURAS-INI*/', '/*PURAS-FIM*/') + corte('const HD=new Map()', 'let HP=') + `
    globalThis.ve=(d,cod)=>{D=d;DIA=null;CX=CIDADES_TODAS.find(x=>x.s==='trindade');const s=d.S.find(x=>x.s===cod),f=fatosTurno(tno(s)),r=f.rotas.find(x=>x.o===s),i=infoRota(r,f,[],false),l=Telas.rotasDoTurno(CX,{t:tno(s),tn:'Diurno'},f).find(x=>x.rota===cod);
     TelaRota.painel({s,f,r,i,velho:false,barra:'',frase:{t:'',s:'',r:false},percursos:[],caminhoes:[],trechos:rotaGps(s),vivos:[],pos:null,naRegua:()=>null});
     return{pct:pg(s),k:stK(s),prev:l.previsao,obs:Telas.observacao(l),linha:Telas.linhaRota(l),R:document.getElementById('shR').innerHTML,F:document.getElementById('shF').innerHTML}}`, ctx);
  return ctx;
}
const ctxC = vm.createContext({ Intl, URLSearchParams, console }); vm.runInContext(AGORA, ctxC); vm.runInContext(ler('docs/telas.js') + '\n' + ler('docs/consulta.js'), ctxC);
const consulta = (s, d) => vm.runInContext('(s,d)=>{const r=Endereco.QR.rotaHoje(s,null,d);return[r.k,r.pct]}', ctxC)(s, d);
const rel = ler('docs/relatorio.js'), pgRel = new Function('s', rel.match(/const pg0 = .*/)[0] + '\n' + rel.match(/const pg = .*/)[0] + '\nreturn Math.round(pg(s))');

const dia = (S, mais) => ({ dia: '2026-12-30', at: '08:45', jornada: 440, S, cm: {}, garagem: [-16, -49], aterro: [], cf: 1, ...mais });
const rota = mais => ({ s: '2000', turno: 'DIURNO', sit: 'ATIVO', pct: 100, pgps: 71.4, nc: 1, vel: 6.1, saida: '04:24', entrada: '04:30', veic: ['TD-04'], gps: [['TD-04', '04:30', '08:19', '', '']], lin: [], zf: 'fora', uset: '08:19', ugps: '08:44', ritmo: 18, eta: '10:02', ...mais });
const saiu = mais => rota({ zf: 'garagem', uset: '07:50', volta: '08:10', eta: undefined, ritmo: undefined, ...mais });
const texto = h => h.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

test('em execução: aparece o percentual do rastreio, a previsão volta e o aviso diz o que a INLOG marca', () => {
  const s = rota(), d = dia([s]), v = pagina().ve(d, '2000');
  assert.deepEqual([v.k, v.pct, v.prev], ['ex', 71, '10:02']);
  assert.equal(v.obs.tom, 'atencao'); assert.equal(v.obs.txt, 'INLOG marca 100%, o rastreio não confirma');
  assert.match(texto(v.R), /INLOG marca 100%, o rastreio não confirma.*71%/);
  assert.match(texto(v.F), /Pelo rastreio do caminhão 71%.*Pela INLOG 100%.*O rastreio não confirma o número da INLOG: vale o do rastreio\./);
  assert.deepEqual([...consulta(s, d)], ['ex', 71]); assert.equal(pgRel(s), 71);
});

test('coleta de hoje no registro de ontem da INLOG: o aviso sai com o número inteiro e a ficha diz de que agenda ele é', () => {
  const v = pagina().ve(dia([rota({ pct: 99.92, pgps: 54.9, agd: '2026-12-29', pdia: 0 })]), '2000');
  assert.equal(v.pct, 55); assert.equal(v.obs.txt, 'INLOG marca 100%, o rastreio não confirma');
  assert.match(texto(v.F), /O número da INLOG inclui a coleta da agenda de 29\/12: vale o do rastreio\./);
});

test('registro de ontem com o rastreio já na meta: finalizada pelo rastreio, sem aviso', () => {
  const v = pagina().ve(dia([saiu({ pct: 100, pgps: 96.2, agd: '2026-12-29' })]), '2000');
  assert.deepEqual([v.k, v.pct, v.obs.txt], ['fi', 96, '']); assert.doesNotMatch(texto(v.R), /INLOG marca/);
});

test('saiu do setor: fica incompleta, nunca finalizada, em toda tela', () => {
  const s = saiu(), d = dia([s]), v = pagina().ve(d, '2000');
  assert.deepEqual([v.k, v.pct], ['in', 71]);
  assert.match(texto(v.linha), /Incompleta.*INLOG 100% , GPS não confirma/);
  assert.deepEqual([...consulta(s, d)], ['in', 71]); assert.equal(pgRel(s), 71);
});

test('confirmada pelo rastreio: finalizada, sem aviso', () => {
  const s = saiu({ pgps: 96, nc: undefined }), d = dia([s]), v = pagina().ve(d, '2000');
  assert.deepEqual([v.k, v.pct, v.obs.txt], ['fi', 100, '']);
  assert.deepEqual([...consulta(s, d)], ['fi', 100]); assert.equal(pgRel(s), 100);
  assert.match(texto(v.F), /Vale o maior dos dois, desde que o rastreio confirme o da INLOG \(até 5 pontos de diferença\)\./);
});

test('INLOG abaixo da meta sem confirmação: vale o rastreio, sem aviso de conclusão', () => {
  const v = pagina().ve(dia([rota({ pct: 80, pgps: 60 })]), '2000');
  assert.deepEqual([v.pct, v.obs.txt], [60, '']);
});

test('dia guardado antes da regra: continua valendo o maior dos dois', () => {
  const s = saiu({ nc: undefined }), v = pagina().ve(dia([s], { cf: undefined }), '2000');
  assert.deepEqual([v.k, v.pct], ['fi', 100]);
  assert.match(texto(v.F), /Vale o maior dos dois\./);
});

test('passar do expediente continua sendo o aviso principal', () => {
  const v = pagina().ve(dia([rota({ eta: '13:30' })]), '2000');
  assert.match(v.obs.txt, /do expediente$/);
});

test('confirmada: aparece o número da INLOG, e não o do rastreio, em toda tela', () => {
  const s = saiu({ pct: 91.2, pgps: 94.8, vp: 91.2, nc: undefined }), d = dia([s]), v = pagina().ve(d, '2000');
  assert.deepEqual([v.k, v.pct, v.obs.txt], ['in', 91, '']);
  assert.deepEqual([...consulta(s, d)], ['in', 91]); assert.equal(pgRel(s), 91);
  assert.match(texto(v.F), /Pela INLOG 91%.*O rastreio confirma o número da INLOG: vale o da INLOG\./);
});

test('o caminhão passou e a INLOG não registrou: vale o rastreio e a ficha diz por quê', () => {
  const s = saiu({ pct: 73, pgps: 96.2, vp: 96.2, nc: undefined }), d = dia([s]), v = pagina().ve(d, '2000');
  assert.deepEqual([v.k, v.pct], ['fi', 96]); assert.deepEqual([...consulta(s, d)], ['fi', 96]); assert.equal(pgRel(s), 96);
  assert.match(texto(v.F), /O caminhão passou em mais ruas do que a INLOG registrou: vale o do rastreio\./);
});

test('rota por dia da semana: a ficha mostra a conta da INLOG só na rota do dia', () => {
  const v = pagina().ve(dia([saiu({ pct: 77.17, pr: 93.1, pgps: 95, vp: 93.1, nc: undefined })]), '2000');
  assert.equal(v.pct, 93); assert.match(texto(v.F), /Pela INLOG, só na rota do dia 93%.*Pela INLOG, com as rotas dos outros dias 77%/);
});

test('setor feito sem macro aberta: aparece com o aviso, dentro ou fora da programação', () => {
  const sem = { sit: 'GPS', fonte: 'gps', pct: 0, pgps: 60, vp: 60, nc: undefined, fim_gps: '08:40' };
  const v = pagina().ve(dia([rota({ ...sem, ritmo: 18, eta: '10:02' })]), '2000');
  assert.deepEqual([v.k, v.pct, v.obs.tom, v.obs.txt], ['ex', 60, 'atencao', 'sem macro aberta na INLOG']);
  assert.match(texto(v.F), /Pela INLOG não registrou.*Nenhuma macro foi aberta para esta rota: vale o do rastreio\./);
  const T = vm.runInContext('Telas', ctxC), o = T.observacao({ repasse: true, semMacro: true });
  assert.equal(o.txt, 'sem macro, fora da programação'); assert.equal(T.observacao({ repasse: true }).txt, 'repasse, fora da média');
});

test('rota por dia da semana sem confirmação: o aviso traz o número da INLOG na rota do dia', () => {
  const v = pagina().ve(dia([rota({ pct: 45, pr: 98, pgps: 60, vp: 60 })]), '2000');
  assert.deepEqual([v.pct, v.obs.txt], [60, 'INLOG marca 98%, o rastreio não confirma']);
  assert.match(texto(v.R), /INLOG marca 98%, o rastreio não confirma/);
});

test('rota sem rastreio para comparar: a ficha diz que vale o número da INLOG', () => {
  const v = pagina().ve(dia([rota({ pct: 88, pgps: undefined, vp: 88, nc: undefined, lin: [] })]), '2000');
  assert.equal(v.pct, 88); assert.match(texto(v.F), /Não há rastreio para comparar nesta rota: vale o da INLOG\./);
});

test('sem macro: a tela não afirma que não houve parada nem viagem ao aterro', () => {
  const s = rota({ sit: 'GPS', fonte: 'gps', pct: 0, pgps: 60, vp: 60, nc: undefined, fim_gps: '08:40' }), F = texto(pagina().ve(dia([s]), '2000').F);
  assert.doesNotMatch(F, /Nenhuma viagem ao aterro|Nenhuma parada/);
  assert.match(F, /Sem macro aberta na INLOG, as viagens ao aterro desta rota não são medidas\..*Sem macro aberta na INLOG, as paradas desta rota não são medidas\./);
  const corpo = rel.match(/const npar = .*/)[0] + '\nconst saiu = () => true, hmin = String;\n' + rel.match(/const parTxt = .*/)[0];
  assert.equal(new Function('s', corpo + '\nreturn parTxt(s)')(s), '—');
});

test('consulta de endereço: caminhão fora da programação que ainda não passou ali não vira dia de coleta', () => {
  const f = vm.runInContext('Endereco.QR.rotaDoPonto', ctxC), r = { k: 'ex' };
  assert.equal(f({ fp: 1 }, r, null), null);
  assert.equal(f({ fp: 1 }, r, { min: 500 }), r); assert.equal(f({}, r, null), r); assert.equal(f(null, null, null), null);
});

test('manhã que começou de madrugada: número da INLOG e a hora verdadeira de entrada', () => {
  const v = pagina().ve(dia([saiu({ turno: 'MATUTINO', sit: 'EXECUTADO', pct: 98.86, pgps: 98.4, vp: 98.86, nc: undefined, agd: '2026-12-29', ag1: 1, cedo: '01:35', saida: undefined, entrada: '04:00', gps: [['TD-07', '04:00', '08:14', '', '']] })]), '2000');
  assert.deepEqual([v.k, v.pct, v.obs.txt], ['fi', 99, '']);
  assert.match(texto(v.F), /Entrada no setor GPS 01:35/);
  assert.match(texto(v.F), /O rastreio confirma o número da INLOG: vale o da INLOG\. A INLOG lançou esta coleta na agenda de 29\/12/);
});
