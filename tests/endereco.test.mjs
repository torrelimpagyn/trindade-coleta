// Consulta de endereço (docs/consulta.html e docs/consulta.js), sem navegador: procurar a rua, montar a resposta e as regras da madrugada.
// Uso: node --test tests/endereco.test.mjs. A cidade é inventada; nada é dado real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ler = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
let AGORA = 0;
class Relogio extends Date { constructor(...a) { if (a.length) super(...a); else super(AGORA); } static now() { return AGORA; } }
const ctx = vm.createContext({ Date: Relogio, Intl, URLSearchParams, console }); ctx.window = ctx;
vm.runInContext(ler('docs/telas.js') + '\n' + ler('docs/consulta.js'), ctx);
const E = ctx.Endereco;
const igual = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a === undefined ? null : a)), b, m);
const em = (dia, h, m = 0) => { AGORA = new Date(2026, 11, dia, h, m).getTime(); };   // dezembro de 2026; o dia 24 é quinta-feira
const minuto = (dia, h, m = 0) => Math.round((new Date(2026, 11, dia, h, m) - new Date(2026, 0, 1)) / 60000);

// ---------- cidade inventada: dois setores lado a lado (1001 a oeste, 2002 a leste) e um terceiro, de domingo, por cima do 1001
const cod = l => { let la = 0, lo = 0; return l.map(([a, b]) => { const x = Math.round(a * 1e5), y = Math.round(b * 1e5), t = (x - la).toString(36) + ',' + (y - lo).toString(36); la = x; lo = y; return t; }).join(','); };
const quadro = (x0, x1) => [[[-10.02, x0], [-10.02, x1], [-10, x1], [-10, x0]]];
const RUAS = [
  ['Avenida Central', 'Vila Nova', [['1001', 60], ['2002', 40]], cod([[-10.01, -50.018], [-10.01, -50.012], [-10.01, -50.006], [-10.01, -50.003]])],
  ['Rua 01', 'Centro', [['2002', 100]], cod([[-10.005, -50.009], [-10.005, -50.007]])],
  ['Rua 01A', 'Centro', [['2002', 100]], cod([[-10.006, -50.009], [-10.006, -50.007]])],
  ['Rua das Acácias', '', [['2002', 100]], cod([[-10.015, -50.009], [-10.015, -50.007]])],
  ['Rua das Acácias', 'Setor Sul', [['2002', 100]], cod([[-10.017, -50.009], [-10.017, -50.007]])],
  ['Rua do Mato', 'Chácaras', [], cod([[-10.05, -50.05], [-10.05, -50.04]])],
  ['Rua E', 'Centro', [['2002', 100]], cod([[-10.008, -50.009], [-10.008, -50.007]])],
];
const dados = () => ({
  sectors: [{ code: '1001', turno: 'DIURNO', dow: [0, 2, 4], dias: 'Segunda, quarta e sexta', ini: 420, fim: 1020, rings: quadro(-50.02, -50.01) },
    { code: '2002', turno: 'NOTURNO', dow: [1, 3, 5], dias: 'Terça, quinta e sábado', ini: 1141, fim: 1556, rings: quadro(-50.01, -50) },
    { code: 'DESLOCAMENTO', turno: 'DIURNO', dow: [0], dias: 'Segunda', ini: 420, fim: 1020, rings: quadro(-50.02, -50) }],
  codes: ['1001', '2002', 'DESLOCAMENTO'],
  grid: { lat0: -10.03, lon0: -50.03, dla: 0.01, dlo: 0.01, col: { si: [0, 1], i: [1, 1], j: [1, 2], med: [600, 1270], d20: [30, 30], d80: [40, 40], n: [9, 9] } },
  streets: RUAS, bairros: [],
});
const CX = { s: 'jatai', n: 'Jataí', uf: 'GO' }, K = E.abreRuas(dados(), CX);
const alvo = m => ({ rua: null, casa: null, semNumero: '', ponto: null, titulo: '', lugar: null, ...m });
const rota = m => ({ s: '2002', sit: 'AGUARDANDO', pct: 0, ...m });
const doDia = (S, at = '20:55', dia = '2026-12-24') => ({ dia, at, S, cm: {} });
const nomes = L => L.map(r => E.nomeDe(r));

test('procurar: sem acento, abreviado, sem zero à esquerda e com letra separada do número', () => {
  igual(E.palavras('R. das Acácias, nº 012-B'), ['rua', 'acacias', '12', 'b']);
  igual(E.palavras('Av. Pedro e Paulo'), ['avenida', 'pedro', 'paulo']);
  igual(E.palavras('Rua E'), ['rua', 'e']);
  igual(nomes(E.procurar(K.ST, 'rua 1').exatas), ['Rua 01, Centro']);
  igual(nomes(E.procurar(K.ST, 'rua 1a').exatas), ['Rua 01A, Centro']);
  igual(nomes(E.procurar(K.ST, 'rua e').exatas), ['Rua E, Centro']);
});

test('procurar: menos de 3 letras ou só o tipo da rua não procura nada', () => {
  for (const t of ['', 'ru', 'Rua', 'avenida']) assert.equal(E.procurar(K.ST, t), null, t);
});

test('procurar: ruas com o mesmo nome, com e sem bairro, viram escolha; o nome escolhido leva a uma só', () => {
  const a = E.procurar(K.ST, 'rua das acacias');
  igual(nomes(a.exatas), ['Rua das Acácias, sem bairro', 'Rua das Acácias, Setor Sul']);
  for (const n of nomes(a.exatas)) igual(nomes(E.procurar(K.ST, n).exatas), [n]);
});

test('procurar: a rua escolhida na lista leva a ela mesma, com e sem o número da casa', () => {
  const L = [['Avenida 05', 'Centro'], ['Avenida 5', 'Centro'], ['Rodovia GO-338', 'Alto'], ['Rodovia Go-338', 'Alto'], ['Rua Nova', 'Vila Nova 2'], ['Rua da Praça', 'Centro'], ['Rua R', 'Centro'], ['Rua 6', 'Centro'], ['Rua 6E', 'Centro'], ['Rua Nova', '']];
  const k = E.abreRuas({ ...dados(), streets: L.map(([n, b]) => [n, b, [['2002', 100]], cod([[-10.005, -50.009], [-10.005, -50.007]])]) }, CX);
  for (const r of k.ST) for (const casa of [null, '777']) {
    const a = E.procurar(k.ST, E.nomeDe(r, casa));
    igual([nomes(a.exatas), a.casa], [[E.nomeDe(r)], casa], E.nomeDe(r, casa));
  }
  assert.equal(E.procurar(k.ST, 'avenida 5').exatas.length, 2, 'sem escolher, as duas aparecem');
});

test('procurar: o número que não é do nome é o da casa', () => {
  let a = E.procurar(K.ST, 'avenida central, 120');
  igual([nomes(a.exatas), a.casa], [['Avenida Central, Vila Nova'], '120']);
  a = E.procurar(K.ST, 'Rua 1, nº 45b');
  igual([nomes(a.exatas), a.casa], [['Rua 01, Centro'], '45']);
  assert.equal(E.nomeDe(a.exatas[0], a.casa), 'Rua 01, 45, Centro');
  assert.equal(E.procurar(K.ST, 'rua que nao existe').ruas.length, 0);
});

// ruas: [nome, bairro]; devolve o que procurar() leu, como "rua, casa, bairro"
const lidas = (ruas, texto) => {
  const k = E.abreRuas({ ...dados(), streets: ruas.map(([n, b]) => [n, b, [['2002', 100]], cod([[-10.005, -50.009], [-10.005, -50.007]])]) }, CX), a = E.procurar(k.ST, texto);
  return a.exatas.map(r => E.nomeDe(r, a.casaDe(r)));
};

test('procurar: número logo depois do nome completo da rua é o da casa, mesmo que exista rua com esse número', () => {
  const L = [['Rua I', 'Parque Esplanada 1'], ['Rua 5', 'Jardim Ipanema'], ['Rua 10', 'Jardim Ipanema'], ['Rua 120', 'Jardim Ipanema'], ['Rua Brasília', ''], ['Rua 10', 'Jardim Brasília Sul'], ['Quadra 46', 'Parque Esplanada 2'], ['Rua 30', '']];
  for (const casa of [2, 5, 10, 12, 30, 120, 777]) {
    igual(lidas(L, 'Rua I, ' + casa), ['Rua I, ' + casa + ', Parque Esplanada 1']);
    igual(lidas(L, 'rua i ' + casa), ['Rua I, ' + casa + ', Parque Esplanada 1']);
    igual(lidas(L, 'Rua Brasília, ' + casa), ['Rua Brasília, ' + casa]);
    igual(lidas(L, 'Quadra 46, ' + casa), ['Quadra 46, ' + casa + ', Parque Esplanada 2'], 'o 2 do bairro não come o número da casa');
    igual(lidas(L, 'Rua 30, ' + casa), ['Rua 30, ' + casa]);
    igual(lidas(L, 'Rua I, Parque Esplanada, ' + casa), ['Rua I, ' + casa + ', Parque Esplanada 1']);
  }
});

test('procurar: o número do nome e o do bairro continuam sendo do nome e do bairro', () => {
  const L = [['Rua I', 'Parque Esplanada 1'], ['Rua 10', 'Jardim Ipanema'], ['Rua 10', 'Centro'], ['Rua Nova', 'Jardim Primavera 2 Etapa'], ['Rua Nova', 'Jardim Primavera 3 Etapa'], ['Rua Sete', 'Setor Sul']];
  igual(lidas(L, 'rua 10 ipanema'), ['Rua 10, Jardim Ipanema']);
  igual(lidas(L, 'Rua I, Parque Esplanada 1'), ['Rua I, Parque Esplanada 1']);
  igual(lidas(L, 'rua nova, 2 etapa'), ['Rua Nova, Jardim Primavera 2 Etapa']);
  igual(lidas(L, 'rua nova jardim primavera 3'), ['Rua Nova, Jardim Primavera 3 Etapa']);
  igual(lidas(L, 'rua nova, 2').length, 2);
  igual(lidas([['Quadra E', ''], ['Quadra 50', '']], 'Quadra E, 50'), ['Quadra E, 50']);
});

test('procurar: quando as duas leituras são possíveis, as duas aparecem para escolher', () => {
  const L = [['Rua I', 'Parque Esplanada 1'], ['Rua 10', 'Jardim Ipanema'], ['Rua A', 'Centro'], ['Rua A12', 'Jardim Imperial'], ['Rua Brasília', ''], ['Rua 10', 'Jardim Brasília Sul']];
  igual(lidas(L, 'Rua I, 10, Jardim Ipanema'), ['Rua I, 10, Parque Esplanada 1', 'Rua 10, Jardim Ipanema'], 'o bairro escrito é o da outra rua');
  igual(lidas(L, 'rua a 12'), ['Rua A12, Jardim Imperial', 'Rua A, 12, Centro']);
  igual(lidas([['Rua A', 'Centro'], ['Rua A 12', 'Sul']], 'rua a 12'), ['Rua A 12, Sul', 'Rua A, 12, Centro']);
  igual(lidas(L, 'rua a12'), ['Rua A12, Jardim Imperial']);
  igual(lidas(L, 'Rua A, 12'), ['Rua A, 12, Centro']);
  igual(lidas(L, 'rua brasil 10'), ['Rua 10, Jardim Brasília Sul', 'Rua Brasília, 10'], 'nome pela metade');
  igual(lidas(L, 'brasilia 10'), ['Rua Brasília, 10', 'Rua 10, Jardim Brasília Sul'], 'sem dizer que é rua');
});

test('resposta: uma rota, com dias, turno, hora medida e próxima coleta', () => {
  em(23, 10); E.poeDados(null, null);
  const o = E.resposta(K, alvo({ rua: 1 }), 'fora'), t = o.trechos[0];
  igual([o.titulo, o.lugar, o.explica, o.trechos.length], ['Rua 01', 'Centro, Jataí', '', 1]);
  igual([t.rota, t.dias, t.turno, t.proxima, t.costuma, t.hoje], ['2002', 'Terça, quinta e sábado', 'Noturno, das 19:01 às 01:56', 'Amanhã', 'Costuma passar entre 20:40 e 21:50', null]);
});

test('resposta: sem login não há situação de hoje nem última coleta, mesmo que os dados estejam na memória', () => {
  em(24, 21); E.poeDados(doDia([rota({ sit: 'ATIVO', pct: 40, uset: '20:54', zf: 'setor' })]), [0, minuto(22, 21), 0, 0, 0, 0, 0]);
  for (const acesso of ['fora', 'outra', 'semDia', 'carregando', 'falhou']) {
    const o = E.resposta(K, alvo({ rua: 1 }), acesso);
    assert.equal(o.trechos[0].hoje, null, acesso);
    assert.ok(o.ultima.nada && !/\d/.test(o.ultima.valor), acesso);
  }
  assert.match(E.fatoUltima(E.resposta(K, alvo({ rua: 1 }), 'fora').ultima, 'jatai'), /href="index\.html\?c=jatai".*Entre no painel para ver a última coleta/);
});

test('resposta: rua em mais de uma rota pede o número e diz quanto da rua é de cada uma', () => {
  em(23, 10); E.poeDados(null, null);
  let o = E.resposta(K, alvo({ rua: 0 }), 'fora');
  assert.equal(o.explica, 'Esta rua é atendida por 2 rotas. Digite o número da casa para saber a sua.');
  igual(o.trechos.map(t => [t.rota, t.trecho]), [['1001', 'Em 60% da rua'], ['2002', 'Em 40% da rua']]);
  o = E.resposta(K, alvo({ rua: 0, casa: '120', ponto: [-10.01, -50.004] }), 'fora');
  igual([o.titulo, o.explica, o.trechos.map(t => t.rota)], ['Avenida Central, 120', '', ['2002']], 'com o número, só a rota da casa');
  o = E.resposta(K, alvo({ rua: 0, casa: '9999', semNumero: 'nada' }), 'fora');
  assert.equal(o.explica, 'O número 9999 não foi localizado. Esta rua é atendida por 2 rotas.');
  o = E.resposta(K, alvo({ rua: 1, casa: '7', semNumero: 'rede' }), 'fora');
  assert.equal(o.explica, 'Não foi possível localizar o número 7 agora. A resposta vale para a rua toda.');
});

test('resposta: casa num vão entre os desenhos dos setores usa os setores da rua, se o cadastro diz que ela é atendida inteira', () => {
  em(23, 10); E.poeDados(null, null);
  const vao = [-10.03, -50.008];   // fora de todos os setores
  let o = E.resposta(K, alvo({ rua: 1, casa: '120', ponto: vao }), 'fora');
  igual([o.titulo, o.explica, o.trechos.map(t => [t.rota, t.costuma])], ['Rua 01, 120', 'O número 120 fica no limite do setor. A resposta vale para a rua toda.', [['2002', 'Costuma passar entre 20:40 e 21:50']]]);
  o = E.resposta(K, alvo({ rua: 0, casa: '120', ponto: vao }), 'fora');
  igual([o.explica, o.trechos.map(t => [t.rota, t.trecho])], ['O número 120 fica no limite do setor. Esta rua é atendida por 2 rotas.', [['1001', 'Em 60% da rua'], ['2002', 'Em 40% da rua']]]);
  const meia = E.abreRuas({ ...dados(), streets: [['Rua Meia', '', [['2002', 40]], RUAS[1][3]]] }, CX);
  assert.equal(E.resposta(meia, alvo({ rua: 0, casa: '9', ponto: vao }), 'fora').explica, 'Este endereço fica fora da área de coleta domiciliar.', 'parte da rua não tem coleta: a casa pode estar fora mesmo');
});

test('os turnos têm os mesmos nomes do resto do site', () => {
  const nomes = new Function(/const TLAB=\{[^}]+\}/.exec(ler('docs/index.html'))[0] + ';return TLAB')();
  for (const t of ['MATUTINO', 'MANHA', 'DIURNO', 'INTEGRAL', 'VESPERTINO', 'TARDE', 'NOTURNO']) assert.equal(K.turnoTxt({ turno: t }), nomes[t], t);
});

test('digitando: serviço de localização fora do ar não vira "nenhuma rua com esse nome"', async () => {
  const js = ler('docs/consulta.js'), corpo = js.slice(js.indexOf('function digitar()'), js.indexOf('function localizar()'));
  const roda = async sugestoes => {
    const feito = []; let f;
    new Function('$', 'procurar', 'comeco', 'listar', 'esperando', 'setTimeout', 'clearTimeout', 'sugestoes', 'nenhuma', 'naoRespondeu', 'let VEZ=0,K={ST:[]},espera=0,PENDE=null;' + corpo + 'digitar()')(
      () => ({ value: 'Travessa X 44', focus() {} }), () => ({ ruas: [] }), () => {}, () => {}, () => {}, g => { f = g; }, () => {}, sugestoes, () => feito.push('nenhuma'), () => feito.push('não respondeu'));
    await f(); return feito;
  };
  igual(await roda(async () => { throw new Error('503'); }), ['não respondeu']);
  igual(await roda(async () => []), ['nenhuma']);
});

test('"Pular para o conteúdo" não muda o endereço: o texto digitado e a resposta ficam na tela', () => {
  const js = ler('docs/consulta.js'), l = js.split('\n').find(x => x.includes("'.q-pular'")); assert.ok(l, 'o link tem tratamento próprio');
  const feito = [], a = {};
  new Function('document', '$', l)({ querySelector: () => a }, id => ({ focus: () => feito.push('foco ' + id), scrollIntoView: () => feito.push('rola') }));
  a.onclick({ preventDefault: () => feito.push('segura') });
  igual(feito, ['segura', 'foco conteudo', 'rola']);
});

test('resposta: fora da área, por rua, por endereço e por ponto; deslocamento não é rota de coleta', () => {
  em(23, 10); E.poeDados(null, null);
  assert.equal(E.resposta(K, alvo({ rua: 5 }), 'ok').explica, 'Esta rua fica fora da área de coleta domiciliar.');
  assert.equal(E.resposta(K, alvo({ ponto: [-11, -51], titulo: 'Rua X', lugar: 'Jataí' }), 'ok').explica, 'Este endereço fica fora da área de coleta domiciliar.');
  assert.equal(E.resposta(K, alvo({ ponto: [-11, -51], titulo: 'Minha localização' }), 'ok').explica, 'Este ponto fica fora da área de coleta domiciliar.');
  const o = E.resposta(K, alvo({ ponto: [-10.005, -50.0089], titulo: 'Minha localização' }), 'ok');
  igual([o.lugar, o.trechos.map(t => t.rota), o.ultima.rotulo], ['Perto de Rua 01, Centro, Jataí', ['2002'], 'Última coleta na rua mais próxima']);
});

test('situação de hoje: aguardando, em execução, finalizada, incompleta e dado parado', () => {
  const ver = (r, at, h, m) => { em(24, h, m); E.poeDados(doDia([r], at), []); return E.fatosTrecho(E.resposta(K, alvo({ rua: 1 }), 'ok').trechos[0], 'jatai', true).match(/<span class="detalhe">(Hoje.*?)<\/span><\/a>/)[1].replace(/<[^>]+>/g, ''); };
  assert.equal(ver(rota(), '14:30', 14, 33), 'Hoje: aguardando, o turno começa às 19:01');
  assert.equal(ver(rota(), '20:55', 21), 'Hoje: aguardando, o caminhão ainda não saiu');
  assert.equal(ver(rota({ sit: 'ATIVO', pct: 40, uset: '20:54', zf: 'setor' }), '20:55', 21), 'Hoje: em execução, 40% coletado');
  assert.equal(ver(rota({ sit: 'ATIVO', pct: 40, uset: '20:54', zf: 'setor' }), '20:55', 21, 40), 'Hoje: em execução, 40% coletado (dado das 20:55)');
  assert.equal(ver(rota({ sit: 'EXECUTADO', pct: 97, uset: '21:10' }), 'final', 23), 'Hoje: finalizada às 21:10');
  assert.equal(ver(rota({ sit: 'EXECUTADO', pct: 76, uset: '21:10' }), 'final', 23), 'Hoje: incompleta, 76% coletado');
});

test('próxima coleta: hoje enquanto o caminhão não passou; depois que passou ou a rota encerrou, o próximo dia', () => {
  em(24, 21, 58); E.poeDados(doDia([rota({ sit: 'ATIVO', pct: 40, uset: '21:54', zf: 'setor' })], '21:55'), []);
  let t = E.resposta(K, alvo({ rua: 1 }), 'ok').trechos[0];
  igual([t.proxima, t.costuma], ['Hoje', 'Ainda não passou. Costuma ser entre 20:40 e 21:50']);
  E.poeDados(doDia([rota({ sit: 'ATIVO', pct: 40, uset: '21:54', zf: 'setor' })], '21:55'), [0, minuto(24, 21, 20), 0, 0, 0, 0, 0]);
  let o = E.resposta(K, alvo({ rua: 1 }), 'ok');
  igual([o.trechos[0].proxima, o.trechos[0].costuma, o.ultima.valor], ['Sábado, 26/12', 'Costuma passar entre 20:40 e 21:50', 'Hoje, às 21:20']);
  E.poeDados(doDia([rota({ sit: 'EXECUTADO', pct: 97, uset: '21:10' })], 'final'), [0, minuto(19, 21, 20), 0, 0, 0, 0, 0]);
  o = E.resposta(K, alvo({ rua: 1 }), 'ok');
  igual([o.trechos[0].proxima, o.ultima.valor, o.ultima.detalhe], ['Sábado, 26/12', 'Sábado, 19/12, às 21:20', 'A rota encerrou hoje sem registro nesta rua, há 5 dias']);
  em(25, 1); E.poeDados(doDia([rota({ sit: 'EXECUTADO', pct: 97, uset: '21:10' })], 'final'), []);
  assert.equal(E.resposta(K, alvo({ rua: 1 }), 'ok').trechos[0].proxima, 'Amanhã', 'de madrugada, a rota que acabou é a de quinta: a próxima é a de sábado');
});

test('madrugada: a coleta que começou ontem à noite ainda vale até a hora de sempre passar', () => {
  E.poeDados(null, null);
  const prox = (d, h, m) => { em(d, h, m); return E.resposta(K, alvo({ rua: 1 }), 'fora').trechos[0].proxima; };
  igual([prox(25, 1, 0), prox(25, 2, 30), prox(25, 4, 0), prox(24, 23, 0)], ['Hoje', 'Amanhã', 'Amanhã', 'Hoje']);
  igual(E.QR.diaColeta([2, 4, 6], 1556, 60, 5), { dsem: 4, min: 1500, recuo: 1 });
  igual(E.QR.diaColeta([2, 4, 6], 1556, 240, 5), { dsem: 5, min: 240, recuo: 0 });
});

test('serviço de fora: só vale o que é mesmo o endereço pedido', () => {
  const r = m => ({ la: -10.005, lo: -50.008, t: 'Rua Nova, 10, Centro, Jataí, Goiás', tipo: 'StreetAddress', ...m });
  assert.ok(E.serve(K, r(), 'rua nova 10'));
  assert.ok(!E.serve(K, null, 'rua nova'));
  assert.ok(!E.serve(K, r({ t: 'Jataí, Goiás', tipo: 'Locality' }), 'rua nova jataí'), 'devolveu a cidade');
  assert.ok(!E.serve(K, r({ t: 'Jataí, Goiás', tipo: '' }), 'rua nova jataí'), 'devolveu a cidade, sem dizer o tipo');
  assert.ok(!E.serve(K, r({ t: 'Rua Nova, Goiânia, Goiás', la: -16 }), 'rua nova'), 'outra cidade');
  assert.ok(E.comNumero(r()) && !E.comNumero(r({ tipo: 'StreetName' })), 'achou só a rua: o número não foi localizado');
  igual(E.alvoDeFora(K, r()), { ponto: [-10.005, -50.008], titulo: 'Rua Nova, 10', lugar: 'Centro, Jataí' });
  assert.ok(K.metrosDaRua(K.ST[1], -10.005, -50.008) < 1 && K.metrosDaRua(K.ST[1], -10.015, -50.008) > 1000);
});

test('o que vem dos dados é escapado, e a rota só vira link com o painel no acesso', () => {
  em(24, 21); E.poeDados(doDia([rota({ sit: 'ATIVO', pct: 40, uset: '20:54', zf: 'setor' })]), []);
  const t = E.resposta(K, alvo({ rua: 1 }), 'ok').trechos[0];
  assert.match(E.fatosTrecho(t, 'jatai', true), /<a class="item fato" data-foco="Rota" href="index\.html\?c=jatai&amp;r=2002">/);
  assert.ok(!E.fatosTrecho(t, 'jatai', false).includes('<a '));
  const h = E.fatosTrecho({ ...t, rota: '<b>', dias: '<i>"', turno: '<u>', proxima: '<s>', costuma: '<p>' }, 'jatai', true);
  assert.ok(!/<(b|i|u|s|p)>/.test(h), h);
});

test('página: casca, ordem dos arquivos, regra de segurança como era e a biblioteca do mapa baixada só depois', () => {
  const h = ler('docs/consulta.html'), js = ler('docs/consulta.js');
  const css = [...h.matchAll(/<link rel="stylesheet" href="([\w.-]+)/g)].map(m => m[1]), scr = [...h.matchAll(/<script src="([\w.-]+)/g)].map(m => m[1]);
  igual(css, ['base.css', 'rotas.css', 'telas.css', 'fontes.css']);
  igual(scr, ['supabase-config.js', 'acesso.js', 'telas.js', 'consulta.js']);
  const csp = /Content-Security-Policy" content="([^"]+)"/.exec(h)[1];
  assert.match(csp, /connect-src 'self' https:\/\/raw\.githubusercontent\.com\/torrelimpagyn\/trindade-coleta\/ https:\/\/kisffiiazvoreosivpjx\.supabase\.co https:\/\/geocode\.arcgis\.com;/);
  assert.ok(!/leaflet[^"]*\.(js|css)"/.test(h), 'o mapa não é baixado com a página');
  assert.equal((js.match(/integrity:'sha384-/g) || []).length, 2);
  const de = u => new URL(u).origin, soltos = [...js.matchAll(/https:\/\/[^'`\s)]+/g)].map(m => de(m[0]));
  for (const o of soltos) assert.ok(csp.includes(o), o);
  for (const f of [h, js]) { assert.ok(!f.includes('\r') && !f.startsWith('\ufeff')); assert.ok(!f.includes('\u2014') || f === js); }
});

test('mapa da cidade: aparece ao abrir a página, com todas as rotas, e sai quando há resposta', () => {
  const js = ler('docs/consulta.js'), parte = (a, b) => { const i = js.indexOf(a), j = js.indexOf(b, i); assert.ok(i >= 0 && j > i, a); return js.slice(i, j); };
  const abre = (K, falha) => {
    const el = {}, $ = id => (el[id] ||= { value: '', disabled: false, innerHTML: '', textContent: '', isConnected: true }), feitos = [], soltos = [];
    const f = new Function('$', 'K', 'CX', 'esc', 'leaflet', 'criaMapa', 'tocou', 'soltos', 'let ALVO=1,OLHO=null,MAPAS=[],MCID=null,COMECO=null;' + parte('function mostrar(', 'const vazio=') + parte('const esperando=', 'const nenhuma=') + parte('function soltaMapas(', 'function olhaMapas(')
      + parte('function mapaCidade(', '\n}\n') + '\n}\nreturn{comeco,mostrar}')($, K, { n: 'Jataí' }, x => x, () => falha ? Promise.reject(new Error('mapa')) : Promise.resolve(), (e, cod, modo) => { const m = { on() {}, remove() { soltos.push(1); } }; feitos.push([cod, modo]); return m; }, () => {}, soltos);
    return { f, $, feitos, soltos };
  };
  const pronta = { ST: [{ n: 'Rua das Flores', sec: ['1'] }] }, passa = () => new Promise(r => setTimeout(r, 5));
  return (async () => {
    let t = abre(null); t.f.comeco(); await passa();
    assert.ok(!t.$('enSaida').innerHTML.includes('mapa'), 'sem as ruas da cidade não há o que desenhar');
    t = abre(pronta); t.f.comeco(); assert.match(t.$('enSaida').innerHTML, /id="enCidMapa"[^>]*aria-label="Mapa das rotas de Jataí"/); assert.match(t.$('enSaida').innerHTML, /data-maior=""/); await passa();
    igual(t.feitos, [[null, 'cidade']]); t.f.comeco(); await passa(); igual([t.feitos.length, t.soltos.length], [1, 0], 'digitar uma letra não refaz o mapa'); t.f.mostrar(''); igual(t.soltos, [1]);
    t = abre(pronta); t.f.comeco(); t.f.mostrar(''); await passa(); igual(t.feitos, [], 'a pessoa já buscou: o mapa que chega depois não é montado');
    t = abre(pronta, true); t.f.comeco(); await passa(); assert.match(t.$('enCidMapa').innerHTML, /O mapa não carregou/);
  })();
});

test('no celular o mapa da resposta aparece sozinho; só a rua com várias rotas pede o toque', () => {
  const js = ler('docs/consulta.js'), css = ler('docs/telas.css');
  assert.match(js, /varios\?`<button[^`]*abre-mapa/); assert.match(js, /class="mapa\$\{varios\?'':' aberto'\}"/);
  assert.match(js, /ver\.onclick=\(\)=>\{VEZ\+\+;/, 'a localização pedida antes não troca a resposta do ponto');
  assert.match(css, /\.q-bo--endereco \.mapa\.aberto\{display:block\}/);
});

test('os endereços antigos continuam valendo: ?c= de cada cidade e a cidade guardada no aparelho', () => {
  igual(E.CIDADES.map(c => c.s), ['trindade', 'anapolis', 'araguari', 'ariquemes', 'cidade-ocidental', 'jandira', 'jatai', 'luziania', 'pirenopolis', 'santa-vitoria', 'timoteo', 'valparaiso']);
  const js = ler('docs/consulta.js');
  assert.ok(js.includes("param('c')") && js.includes("'tc_cid'"));
});

test('relógio: a conta é na hora de Brasília, com o aparelho em qualquer fuso', () => {
  const tz = process.env.TZ, ver = (zona, utc) => {
    process.env.TZ = zona;
    const c = vm.createContext({ Date: Relogio, Intl, URLSearchParams, console }); c.window = c;
    vm.runInContext(ler('docs/telas.js') + '\n' + ler('docs/consulta.js'), c);
    AGORA = utc;
    const E2 = c.Endereco, K2 = E2.abreRuas(dados(), CX), r = [], m = (dia, h, mi) => (Date.UTC(2026, 11, dia, h, mi) - Date.UTC(2026, 0, 1)) / 60000;
    // rota da noite: costuma passar às 21h10. Primeiro sem os dados do dia, depois com a rota encerrada e a passagem às 21h05 de Brasília
    for (const [dd, ult] of [[null, null], [doDia([rota({ sit: 'EXECUTADO', pct: 98, pgps: 98 })], '21:50'), Object.assign([], { 1: m(24, 21, 5) })]]) {
      E2.poeDados(dd, ult);
      r.push(E2.resposta(K2, alvo({ rua: 1, ponto: [-10.005, -50.008], titulo: 'Rua 01' }), dd ? 'ok' : 'fora'));
    }
    return JSON.stringify(r);
  };
  try {
    for (const utc of [Date.UTC(2026, 11, 25, 0, 55), Date.UTC(2026, 11, 25, 3, 30), Date.UTC(2026, 11, 25, 7, 30)]) {   // 21h55, 00h30 e 04h30 de Brasília
      const certo = ver('America/Sao_Paulo', utc);
      for (const z of ['America/Porto_Velho', 'America/Rio_Branco', 'Europe/Lisbon']) assert.equal(ver(z, utc), certo, z);
    }
    assert.match(ver('America/Porto_Velho', Date.UTC(2026, 11, 25, 0, 55)), /Hoje, às 21:05/);
  } finally { if (tz == null) delete process.env.TZ; else process.env.TZ = tz; }
});

test('só Ariquemes avisa que a hora é a de Brasília', () => {
  igual(E.CIDADES.filter(c => E.dataDoTopo(c).includes('horário de Brasília')).map(c => c.s), ['ariquemes']);
  assert.ok(!E.dataDoTopo(null).includes('Brasília'));
});
