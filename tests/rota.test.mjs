// Tela da rota (docs/rota.js): o que o painel escreve em cada situação da rota.
// Roda as regras do próprio index.html com cidades e rotas inventadas; nada aqui é dado real.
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

// Uma página de mentira: só as caixas em que o painel escreve.
function pagina() {
  const E = new Map();
  const caixa = id => {
    if (!E.has(id)) { let h = ''; E.set(id, { id, dataset: {}, firstChild: null, contains: () => false, querySelectorAll: () => [], get innerHTML() { return h }, set innerHTML(v) { h = v; this.firstChild = v ? {} : null; this.vezes = (this.vezes || 0) + 1 } }) }
    return E.get(id);
  };
  const src = html.slice(html.search(/<script>\r?\nlet D=null/) + 8, html.indexOf('const coresMapa='))
    + corte('const ICO_MP=', 'const pino=') + corte('const TTXT=', 'const lgi=') + corte('const lgi=', 'const camBt=') + corte('const LG_CAM=', '// o que está na folha')
    + corte('/*PURAS-INI*/', '/*PURAS-FIM*/') + corte('const HD=new Map()', 'let HP=');
  const ctx = vm.createContext({
    TC: { cidades: l => l, acesso: () => ({}), podeFuncao: () => true }, console, Intl, URLSearchParams, URL, setTimeout, clearTimeout,
    localStorage: { getItem: () => null }, document: { getElementById: caixa, activeElement: null, querySelector: () => null },
  });
  vm.runInContext('(()=>{const R=Date,b=R.parse("2026-12-24T14:33:00-03:00");globalThis.Date=class extends R{constructor(...a){a.length?super(...a):super(b)}static now(){return b}}})()', ctx);
  vm.runInContext('globalThis.window=globalThis', ctx);
  for (const f of ['telas.js', 'rota.js']) vm.runInContext(ler('docs/' + f), ctx);
  // O que openMap faz antes de chamar o painel, sem o mapa. A régua do percurso vai do primeiro ao último ponto do rastreio.
  vm.runInContext(src + `
  globalThis.desenha=(d,c,cod,dia,falhou)=>{D=d;DIA=dia||null;CX=CIDADES_TODAS.find(x=>x.s===c);HE.clear();if(falhou)HE.set(c,new Error('x'));const s=d.S.find(x=>x.s===cod),f=fatosTurno(tno(s)),r=f.rotas.find(x=>x.o===s),velho=f.vivo&&f.atr>PARADO,i=infoRota(r,f,garDe(f,PARADO),velho);
   const T=(s.gps||[]).map(g=>[nv(g[0]),g[1],g[2],d36(g[3]),null]),j=r.j||janela(s),ax=t=>{const m=mins(t);return m==null?null:j?noEixo(m,j[0]-120):m24(m)},t0=T.length?Math.min(...T.map(g=>ax(g[1]))):null,t1=T.length?Math.max(...T.map(g=>ax(g[2]))):null;
   const fr=fraseRota({k:r.k,p:i.p,vivo:f.vivo,velho:velho&&r.k==='ex',at:f.at,atr:f.atr,tarde:i.tarde,passaMin:i.tarde?r.eta-r.fim:0,semp:i.semp,etaTxt:r.etaTxt,fim:r.fim,apoio:r.apoio,presa:i.presa,cmH:i.cm,cmD:SEMP[f.dsem],saiu:r.termino?r.termino.h:'',faltaKm:0,ritmo:r.ritmo});
   const VV=aoVivo()?(s.vivo||[]).filter(x=>(idade(x[3])??99)<=20):[];
   TelaRota.painel({s,f,r,i,velho,barra:'<span class="q-mp-barra"></span>',frase:fr,percursos:T,caminhoes:[...new Set(T.map(g=>g[0]))],trechos:rotaGps(s),vivos:VV,pos:vivo(s)||null,naRegua:t=>{const m=ax(t);return m!=null&&t0!=null&&m>=t0&&m<=t1?m:null}})};`, ctx);
  return { ver: (d, c, cod, dia, falhou) => { ctx.desenha(d, c, cod, dia, falhou); return tudo() }, caixa };
  function tudo() { return { S: caixa('shS').innerHTML, R: caixa('shR').innerHTML, G: caixa('shG').innerHTML, F: caixa('shF').innerHTML } }
}
const texto = h => h.replace(/<style[\s\S]*?<\/style>/g, '').replace(/<(\/?(br|li|p|dt|dd|div|h2|section|ul|dl|span|button|a|details|summary|small))\b[^>]*>/g, ' ').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
const tem = (h, re, m) => assert.match(texto(h), re, m);
const nao = (h, re, m) => assert.doesNotMatch(texto(h), re, m);

// Um quarteirão inventado: duas ruas de uns 1.100 m, uma percorrida e a outra não.
const cod36 = P => { let a = 0, b = 0; return P.map(([x, y]) => { const u = Math.round(x * 1e5), v = Math.round(y * 1e5), r = [(u - a).toString(36), (v - b).toString(36)]; a = u; b = v; return r.join() }).join() };
const L1 = [[-16.6, -49.4], [-16.6, -49.39]], L2 = [[-16.61, -49.4], [-16.61, -49.39]];
const dia = (S, mais = {}) => ({ dia: '2026-12-24', at: '14:30', jornada: 440, S, cm: { 4003: ['16:10', 11, 'c'] }, garagem: [-16, -49], aterro: [], pesa: 1, ...mais });
const rota = (s, mais) => ({ s, turno: 'DIURNO', sit: 'ATIVO', pct: 52, pgps: 55, vel: 14, dist: 38, sg: '06:50', saida: '06:48', is: '07:24', entrada: '07:21', veic: ['14'], par: [], stop: 0, uat: [], pd: [], cpt: [[-16.6, -49.4, '08:00', 35, '14']],
  gps: [['14', '07:21', '14:29', cod36(L1)]], lin: [['A', L1], ['A', L2]], dsl: [], ring: [], zf: 'setor', uset: '14:29', ult: '24/12 14:29', ugps: '14:29', pos: [-16.6, -49.39], vivo: [['14', -16.6, -49.39, '14:29', 9, 9]], ini: [-16.6, -49.4, '07:21'], ritmo: 12, eta: '17:50', ...mais });
const parada = (s, mais) => rota(s, { sit: 'EXECUTADO', zf: 'garagem', uset: '13:10', volta: '13:40', ritmo: undefined, eta: undefined, vivo: [], ugps: '13:40', ult: '24/12 13:40', gps: [['14', '07:21', '13:10', cod36(L1)]], ...mais });
const aguarda = s => ({ s, turno: 'DIURNO', sit: 'AGUARDANDO', pct: 0, veic: ['19'], gps: [], lin: [['A', L1]], par: [], vivo: [], vel: null });

test('rota em execução que passa do expediente: situação, aviso, os três números e nada em %/h', () => {
  const { S, R, G, F } = pagina().ver(dia([rota('4003')], { vc: 1 }), 'trindade', '4003');
  tem(S, /^Trindade, caminhão 14, turno diurno Quinta-feira, 24\/12\/2026 Atualizado às 14:30$/);
  tem(R, /Em execução passa 3h42 do expediente/);   // saída 06:48 + 440 min = 14:08
  tem(R, /Coletado meta 95% 55%/);
  tem(F, /^Velocidade de coleta 14,0 km\/h Previsão de término 17:50 Fim do expediente 14:08/);
  tem(F, /Caminhão 14 Apoio Sem apoio até agora Abrir GPS até o caminhão Posição das 14:29\. Percurso do caminhão 14/);
  assert.equal(G, '');
  nao(R + F, /compacta|%\/h|por hora|ritmo/i);
  assert.match(F, /id="shCc" class="q-mp-slot"|class="q-mp-slot" id="shCc"/);
  assert.match(F, /button[^>]+data-t="14"/);
});

test('dia gravado com a conta antiga da velocidade: continua com o nome antigo', () => {
  tem(pagina().ver(dia([rota('4003')]), 'trindade', '4003').F, /^Velocidade média 14,0 km\/h/);
});

test('horários: GPS só no que veio do rastreio, e só a hora dentro do percurso é tocável', () => {
  const p = pagina();
  let { F } = p.ver(dia([rota('4003')]), 'trindade', '4003');
  tem(F, /Saída da garagem 06:50 Entrada no setor 07:24 Saída do setor ainda no setor Costuma terminar às quintas 16:10/);
  assert.match(F, /<div class="rt-l"><span class="rt-r">Saída da garagem/);
  assert.match(F, /<button[^>]+data-h="444"[^>]*><span class="rt-r">Entrada no setor/);
  ({ F } = p.ver(dia([rota('4003', { sg: undefined, is: undefined })]), 'trindade', '4003'));
  tem(F, /Saída da garagem GPS 06:48 Entrada no setor GPS 07:21/);
  ({ F } = p.ver(dia([rota('4003', { sg: undefined, saida: undefined, rast0: '06:35' })]), 'trindade', '4003'));
  tem(F, /Primeiro ponto do rastreio GPS 06:35/); nao(F, /Saída da garagem/);
});

test('viagens ao aterro: peso na viagem certa, viagem aberta e pesagem sem viagem', () => {
  const v = (ini, fim, mais) => ({ v: '14', s: ['4003'], ini: '2026-12-24 ' + ini, fim: fim && '2026-12-24 ' + fim, dur: fim ? 1337 : null, ...mais }), p = pagina();
  let { F } = p.ver(dia([rota('4003', { peso: 4100, pd: [['10:33', 4100, '14']] })], { aterro: [v('10:27', '10:49')] }), 'trindade', '4003');
  tem(F, /Viagens ao aterro 1 viagem, 4,1 t 1ª viagem 4\.100 kg Entrou 10:27 , saiu 10:49 22 min/);
  assert.match(F, /data-h="627"/);
  ({ F } = p.ver(dia([rota('4003', { peso: 7000, pd: [['10:33', 4100, '14'], ['12:50', 2900, '14']] })], { aterro: [v('10:27', '10:49'), v('14:20', null)] }), 'trindade', '4003'));
  tem(F, /2 viagens, 7,0 t 1ª viagem 4\.100 kg .* 2ª viagem Entrou 14:20 , ainda no aterro Pesagem às 12:50 2\.900 kg/);
  ({ F } = p.ver(dia([rota('4003')]), 'trindade', '4003')); tem(F, /Nenhuma viagem ao aterro até agora\./);
  ({ F } = p.ver(dia([rota('4003')], { aterro: null }), 'trindade', '4003')); tem(F, /ainda não está cadastrado na INLOG/);
  ({ F } = p.ver(dia([parada('4003', { pd: [], pgps: 97 })]), 'trindade', '4003')); tem(F, /Viagens ao aterro aguardando pesagem/);
  ({ F } = p.ver(dia([parada('4003', { pd: [], pgps: 97 })], { pesa: undefined }), 'trindade', '4003')); nao(F, /pesagem|kg| t /, 'cidade sem balança não fala de peso');
});

test('paradas longas: total, duração e o link do local', () => {
  const p = pagina();
  let { F } = p.ver(dia([rota('4003', { stop: 1920, par: [['13:02', '13:34', 1920, -16.62, -49.42]] })]), 'trindade', '4003');
  tem(F, /Paradas longas 1 parada, 32 min 13:02 às 13:34 32 min Ver o local no Google Maps/);
  assert.match(F, /maps\?q=-16\.62,-49\.42"/); assert.match(F, /data-h="782"/);
  ({ F } = p.ver(dia([rota('4003')]), 'trindade', '4003')); tem(F, /Nenhuma parada de 5 min ou mais até agora\./);
});

test('ruas que faltam: sem a lista do coletor, só o total do rastreio; com ela, rua, bairro e metros', () => {
  const p = pagina();
  let { F } = p.ver(dia([rota('4003')]), 'trindade', '4003');
  tem(F, /Falta coletar: 1,1 km Em vermelho no mapa/); nao(F, /ruas? /);
  ({ F } = p.ver(dia([parada('4003', { nf: [['Rua B', '', 60], ['Rua <A>', 'Centro', 1010], ['(trecho sem nome)', '', 50]], nfm: 1120 })]), 'trindade', '4003'));
  tem(F, /Ficou sem coleta: 1,1 km em 2 ruas Rua &lt;A&gt; 1,0 km Centro Rua B 60 m Trecho sem nome 50 m/);
  ({ F } = p.ver(dia([parada('4003', { nf: Array.from({ length: 20 }, (_, n) => ['Rua ' + n, 'Sul', 900 - n]), nfm: 17810 })]), 'trindade', '4003'));
  tem(F, /Ver as outras 12 ruas/); assert.match(F, /<details[^>]+id="rtRuas"/);
  ({ F } = p.ver(dia([rota('4003', { lin: [], dsl: [] })]), 'trindade', '4003')); tem(F, /não tem percurso cadastrado/);
  ({ F } = p.ver(dia([rota('4003', { lin: [['A', L1]] })]), 'trindade', '4003')); tem(F, /O caminhão passou por toda a rota/);
});

test('apoio: caminhão principal separado do apoio, com a hora em que entrou', () => {
  const g = (v, a, b) => [v, a, b, cod36(L1)];
  let { F } = pagina().ver(dia([rota('4003', { veic: ['7', '18'], gps: [g('7', '07:23', '14:29'), g('18', '13:38', '14:29')], vivo: [['7', -16.6, -49.39, '14:29', 9, 9], ['18', -16.6, -49.4, '14:28', 9, 9]] })]), 'trindade', '4003');
  tem(F, /Caminhão 7 Apoio Caminhão 18, no setor desde 13:38 Abrir GPS até o caminhão 7 Abrir GPS até o caminhão 18 Caminhão 7 às 14:29, Caminhão 18 às 14:28\./);
  assert.match(F, /data-h="818"/);
  ({ F } = pagina().ver(dia([parada('4003', { veic: ['8', '12'], gps: [g('8', '07:04', '13:10'), g('12', '11:40', '12:20')] })]), 'trindade', '4003'));
  tem(F, /Apoio Caminhão 12, das 11:40 às 12:20/);
});

test('aguardando: só o que existe, sem horários, aterro, paradas nem percentual inventado', () => {
  const p = pagina();
  let { R, F } = p.ver(dia([rota('4003'), aguarda('4001')], { cm: { 4001: ['10:40', 11, 'c'] } }), 'trindade', '4001');
  tem(R, /Aguardando ainda na garagem/); tem(R, /Coletado meta 95%$/); assert.match(R, /<span class="num"><\/span>/);
  tem(F, /Costuma terminar às quintas 10:40/); tem(F, /Falta coletar: 1,1 km A rota inteira/);
  nao(F, /Horários|Viagens|Paradas longas|Apoio|Velocidade|Previsão|Como este número/);
  ({ R } = p.ver(dia([aguarda('4001')], { cm: {} }), 'trindade', '4001')); tem(R, /Aguardando Aguardando a saída do caminhão\./);
});

test('dia fechado: a rota que não saiu diz isso', () => {
  const p = pagina();
  let { R, F } = p.ver(dia([parada('4003'), aguarda('4001')], { at: 'final' }), 'trindade', '4001', '2026-12-24');
  tem(R, /Não saiu/); nao(R, /Aguardando/); tem(F, /Ficou sem coleta: 1,1 km A rota inteira ficou sem coleta\./); nao(F, /ainda não foi/);
  ({ R, F } = p.ver(dia([parada('4003'), aguarda('4001')], { at: '15:58' }), 'trindade', '4001', '2026-12-24'));
  tem(R, /Aguardando/); tem(F, /ainda não foi coletada/);
});

test('finalizada, incompleta e ritmo baixo', () => {
  const p = pagina();
  let { R, F } = p.ver(dia([parada('4003', { pgps: 97 })]), 'trindade', '4003');
  tem(R, /Finalizada às 13:10/); tem(F, /Término 13:10/); tem(F, /Saída do setor GPS 13:10 Retorno à garagem GPS 13:40/); tem(F, /Apoio Sem apoio (?!até)/); nao(F, /Previsão/);
  ({ R } = p.ver(dia([parada('4003')]), 'trindade', '4003')); tem(R, /Incompleta às 13:10/);
  ({ R, F } = p.ver(dia([rota('4003', { eta: undefined, ritmo: 2 })]), 'trindade', '4003')); tem(R, /ritmo baixo, sem previsão/); tem(F, /Previsão de término sem previsão/);
});

test('dado parado e falha de rede: a hora do dado fica escrita', () => {
  const p = pagina(), s = rota('4003', { uset: '13:53', ugps: '13:53', ult: '24/12 13:53', vivo: [['14', -16.6, -49.39, '13:53', 9, 9]], gps: [['14', '07:21', '13:53', cod36(L1)]] });
  let { R, F } = p.ver(dia([s], { at: '13:54' }), 'trindade', '4003');
  tem(R, /Sem dados novos desde 13:54, há 39 min\. A previsão é a desse horário\./); nao(R, /passa/); nao(F, /ainda no setor/); tem(F, /Último ponto no setor GPS 13:53/);
  ({ R } = p.ver(dia([rota('4003')]), 'trindade', '4003', null, true)); tem(R, /Não foi possível atualizar\. Mostrando os dados das 14:30\. Tentar de novo/); assert.match(R, /data-denovo/);
});

test('dia fechado: dia encerrado, sem execução, sem previsão e sem GPS; o término sai do rastreio', () => {
  const s = parada('4003', { uset: undefined, ugps: undefined, zf: undefined, eta: '17:50', ritmo: 12, pgps: 97 });
  const { S, R, F } = pagina().ver(dia([s], { dia: '2026-12-23', at: 'final', cm: undefined }), 'trindade', '4003', '2026-12-23');
  tem(S, /23\/12\/2026 Quarta-feira, 23\/12\/2026 Dia encerrado/); nao(S + R + F, /Em execução|Previsão|até agora|Abrir GPS|Atualizado|final/); tem(R, /Finalizada às 13:10/); tem(F, /Término 13:10/);
});

// A atualização da rota de hoje, com a rede na mão do teste.
async function atualiza({ temD = true, dia = null, chega = null, erro = { name: 'TypeError' }, sai = false, sem = false }) {
  const feito = [], ctx = vm.createContext({ feito, chega, erro, sai, console });
  vm.runInContext(`let SEQ=0,D=${temD ? '{velho:1}' : 'null'},FALHA=false;const SH={tipo:'rota',id:'4003'},CX={s:'trindade'},DIA=${JSON.stringify(dia)},HE=new Map(),guardaHoje=()=>HE.delete('trindade'),senha=()=>'x',
   pede=async()=>{if(chega)return chega;throw erro},abrirCid=pede,carregaDia=pede,semAcesso=async()=>sai,gi=()=>({classList:{contains:()=>${sem}}}),
   recadoRota=t=>feito.push('recado: '+t),reabre=()=>feito.push('redesenha, falha guardada: '+HE.has('trindade')),poeRota=()=>feito.push('põe a rota');
   ${corte('async function baixaRota()', 'function irCaminhao(')};globalThis.vai=baixaRota`, ctx);
  await ctx.vai(); return [...feito];
}
test('atualização que falha com a rota de hoje na tela: redesenha com o aviso, sem tirar nada', async () => {
  assert.deepEqual(await atualiza({}), ['redesenha, falha guardada: true']);
  assert.deepEqual(await atualiza({ erro: { name: 'OperationError' } }), ['redesenha, falha guardada: true']);
  assert.deepEqual(await atualiza({ erro: { name: 'OperationError' }, sai: true }), [], 'o acesso terminou: quem cuida é a entrada');
  assert.deepEqual(await atualiza({ dia: '2026-12-23' }), [], 'dia fechado já aberto fica como está');
  assert.deepEqual(await atualiza({ temD: false }), ['recado: Carregando…', 'recado: Os dados desta cidade não estão disponíveis agora.']);
  assert.deepEqual(await atualiza({ chega: { S: [{ s: '4003' }] } }), ['redesenha, falha guardada: false']);
  assert.deepEqual(await atualiza({ chega: { S: [{ s: '1001' }] } }), ['põe a rota'], 'a rota que estava na tela não veio nos dados novos');
});

test('rota anterior e próxima: do mesmo turno, no mesmo dia', () => {
  const p = pagina(), S = [rota('4004'), rota('4002'), rota('4003'), rota('4005', { turno: 'NOTURNO' })];
  let { F } = p.ver(dia(S), 'trindade', '4003');
  assert.match(F, /href="index\.html\?c=trindade&amp;r=4002" rel="prev">Rota 4002</); assert.match(F, /href="index\.html\?c=trindade&amp;r=4004" rel="next">Rota 4004</);
  ({ F } = p.ver(dia(S), 'trindade', '4004')); assert.doesNotMatch(F, /rel="next"/);
  ({ F } = p.ver(dia(S, { at: 'final' }), 'trindade', '4003', '2026-12-24')); assert.match(F, /r=4002&amp;d=2026-12-24/);
});

test('o que vem dos dados é escapado', () => {
  const x = '<img src=x>', { S, R, F } = pagina().ver(dia([rota('4003', { veic: [x], gps: [[x, '07:21', '14:29', cod36(L1)]], vivo: [], sg: x, par: [[x, x, 300, x, x]], nf: [[x, x, 300]], nfm: 300, eta: x })], { aterro: [{ v: x, s: ['4003'], ini: x, fim: x }], cm: { 4003: [x] } }), 'trindade', '4003');
  assert.doesNotMatch(S + R + F, /<img/);
});

test('mesmo conteúdo não é escrito de novo; recado escrito por cima é trocado', () => {
  const p = pagina(), d = dia([rota('4003')]);
  p.ver(d, 'trindade', '4003'); const n = p.caixa('shF').vezes;
  p.ver(d, 'trindade', '4003'); assert.equal(p.caixa('shF').vezes, n);
  p.caixa('shF').innerHTML = ''; p.caixa('shR').innerHTML = '<p>Carregando…</p>';
  const { R, F } = p.ver(d, 'trindade', '4003'); tem(R, /Em execução/); assert.ok(F.length > 500);
});
