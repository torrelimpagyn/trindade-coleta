// A hora em que a rota terminou é uma só no site: a mesma na lista de rotas, no Histórico, no alto da rota, nos horários dela e no relatório do fechamento.
// Roda as regras do próprio index.html com rotas inventadas; nada aqui é dado real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ler = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const html = ler('docs/index.html');
const corte = (a, b) => {
  const i = html.indexOf(a), j = html.indexOf(b, i);
  assert.ok(i >= 0 && j > i, 'trecho do index.html não achado: ' + a);
  return html.slice(i, j);
};
const igual = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);

function pagina() {
  const E = new Map(), caixa = id => {
    if (!E.has(id)) { let h = ''; E.set(id, { id, dataset: {}, firstChild: null, contains: () => false, querySelectorAll: () => [], addEventListener() {}, get innerHTML() { return h; }, set innerHTML(v) { h = v; this.firstChild = v ? {} : null; } }); }
    return E.get(id);
  };
  const ctx = vm.createContext({
    TC: { cidades: l => l, acesso: () => ({}), podeFuncao: () => true }, console, Intl, URLSearchParams, URL, setTimeout, clearTimeout,
    localStorage: { getItem: () => null }, document: { getElementById: caixa, activeElement: null, querySelector: () => null },
  });
  vm.runInContext('(()=>{const R=Date,b=R.parse("2026-12-24T14:33:00-03:00");globalThis.Date=class extends R{constructor(...a){a.length?super(...a):super(b)}static now(){return b}}})();globalThis.window=globalThis', ctx);
  for (const f of ['telas.js', 'historico.js', 'rota.js']) vm.runInContext(ler('docs/' + f), ctx);
  vm.runInContext(html.slice(html.search(/<script>\r?\nlet D=null/) + 8, html.indexOf('const coresMapa='))
    + corte('const ICO_MP=', 'const pino=') + corte('const TTXT=', 'const lgi=') + corte('const lgi=', 'const camBt=') + corte('const LG_CAM=', '// o que está na folha')
    + corte('/*PURAS-INI*/', '/*PURAS-FIM*/') + corte('const HD=new Map()', 'let HP=') + corte('function comDia(', '// Os dados não abriram') + `
    globalThis.ondeAparece=(d,cod,dia)=>{const c=CIDADES.find(x=>x.s==='trindade'),hh=t=>(/\\d\\d:\\d\\d/.exec(t||'')||[''])[0];
     return comDia(c,d,dia||null,()=>{const s=d.S.find(x=>x.s===cod),f=fatosTurno(tno(s)),r=f.rotas.find(x=>x.o===s),i=infoRota(r,f,[],false),
       lista=Telas.rotasDoTurno(c,{t:tno(s),tn:'Diurno'},f).find(x=>x.rota===cod),hist=dia?TelaHistorico.puras.fatosDia(c,d,dia).turnos.flatMap(t=>t.rotas).find(x=>x.rota===cod):lista;
      TelaRota.painel({s,f,r,i,velho:false,barra:'',frase:{t:'',s:'',r:false},percursos:[],caminhoes:[],trechos:rotaGps(s),vivos:[],pos:null,naRegua:()=>null});
      const R=document.getElementById('shR').innerHTML,F=document.getElementById('shF').innerHTML;
      return{lista:lista.fechou||'',hist:hist.fechou||'',alto:hh((/class="sit .*?<\\/p>/.exec(R)||[''])[0]),ficha:hh((/<dt>Término<\\/dt>.*?<\\/dd>/.exec(F)||[''])[0]),
       horarios:hh((/Saída do setor<\\/span>.*?<\\/li>/.exec(F)||[''])[0]),gps:/Saída do setor<\\/span><span class="rt-v"><small/.test(F),saiu:fraseSaiu(r)}})};
    const fraseSaiu=r=>hh2(fraseRota({k:r.k,p:r.p,vivo:true,saiu:r.termino?r.termino.h:''}).t),hh2=t=>(/\\d\\d:\\d\\d/.exec(t)||[''])[0];
    globalThis.fim=(s,o)=>fimDaRota(s,o);`, ctx);
  return ctx;
}
const dia = (S, mais) => ({ dia: '2026-12-24', at: '14:30', jornada: 440, S, cm: {}, garagem: [-16, -49], aterro: [], ...mais });
const rota = (s, mais) => ({ s, turno: 'DIURNO', sit: 'EXECUTADO', pct: 97, vel: 14, saida: '07:00', volta: '14:00', zf: 'garagem', veic: ['14'], gps: [['14', '07:30', '13:20', '', '']], ...mais });
// O que o relatório do fechamento escreve na coluna "Fim do setor".
const doRelatorio = new Function('s', 'terminada', 'return ' + /<td class="n">\$\{(s\.fs \|\| [^}]+)\}<\/td>/.exec(ler('docs/relatorio.js'))[1]);
const todas = h => ({ lista: h, hist: h, alto: h, ficha: h, horarios: h, saiu: h });
const confere = (x, h, gps, m) => { const { gps: g, ...resto } = x; igual(resto, todas(h), m); if (h) assert.equal(g, gps, (m || '') + ': a marca de GPS só no que veio do rastreio'); };

test('dia fechado: o apontamento do motorista primeiro, igual em toda tela e no relatório', () => {
  const t = pagina(), F = { dia: '2026-12-23', at: 'final' };
  const s = rota('1', { fs: '13:41', uset: '13:40' });
  confere(t.ondeAparece(dia([s], F), '1', '2026-12-23'), '13:41', false);
  assert.equal(doRelatorio(s, () => true), '13:41');
  confere(t.ondeAparece(dia([rota('1', { uset: '13:40' })], F), '1', '2026-12-23'), '13:40', true, 'sem apontamento');
  confere(t.ondeAparece(dia([rota('1')], F), '1', '2026-12-23'), '13:20', true, 'só com o percurso');
  confere(t.ondeAparece(dia([rota('1', { fs: '05:10' })], F), '1', '2026-12-23'), '13:20', true, 'apontamento fora da janela da rota não vale');
  confere(t.ondeAparece(dia([rota('1', { gps: [] })], F), '1', '2026-12-23'), '', false, 'sem nada, em branco');
});

test('hoje com o dia já encerrado: vale a regra do dia fechado', () => {
  const t = pagina();
  confere(t.ondeAparece(dia([rota('1', { fs: '13:41' })], { at: 'final' }), '1'), '13:41', false);
  confere(t.ondeAparece(dia([rota('1')], { at: 'final' }), '1'), '13:20', true);
});

test('hoje: o último ponto no setor pelo rastreio, como na tela Rotas; o apontamento só na falta dele', () => {
  const t = pagina();
  confere(t.ondeAparece(dia([rota('1', { fs: '13:41', uset: '13:40' })]), '1'), '13:40', true);
  confere(t.ondeAparece(dia([rota('1', { sit: 'GPS', zf: undefined, fim_gps: '13:22' })]), '1'), '13:22', true);
  confere(t.ondeAparece(dia([rota('1', { zf: undefined, fs: '13:41', pos: [-16, -49], ult: '24/12 13:50' })]), '1'), '13:41', false);
});

test('dia parcial: a rota que ainda rodava não terminou em lugar nenhum', () => {
  const t = pagina(), s = rota('1', { sit: 'ATIVO', pct: 60, volta: null, uset: '15:50', gps: [['14', '07:30', '15:50', '', '']] });
  confere(t.ondeAparece(dia([s], { dia: '2026-12-23', at: '15:58' }), '1', '2026-12-23'), '', false);
  confere(t.ondeAparece(dia([{ ...s, sit: 'EXECUTADO' }], { dia: '2026-12-23', at: '15:58' }), '1', '2026-12-23'), '15:50', true);
});

test('a conta: rota que não terminou não tem hora, e a da madrugada vem depois das 23:00', () => {
  const { fim } = pagina(), noite = rota('1', { saida: '18:30', volta: '02:40', gps: [['9', '19:00', '23:50', '', ''], ['9', '00:20', '01:58', '', '']] }), o = { k: 'fi', vivo: false, at: 'final', j: [1110, 1600] };
  igual(['ex', 'ag'].map(k => fim(noite, { ...o, k })), [null, null]);
  igual(fim(noite, o), { h: '01:58', m: 1558, ap: false });
  igual(fim({ ...noite, fs: '00:15' }, o), { h: '00:15', m: 1455, ap: true });
  igual(fim({ ...noite, uset: '01:50', fs: '00:15' }, { ...o, vivo: true, at: '03:00' }), { h: '01:50', m: 1550, ap: false });
  igual(fim({ fs: '13:41' }, { ...o, j: null }), { h: '13:41', m: 821, ap: true }, 'sem a janela da rota, vale o que foi apontado');
});
