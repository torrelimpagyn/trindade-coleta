// Base comum das telas (docs/telas.js e docs/telas.css): textos, linhas da lista, ordem, folha de estilo e blocos por tela.
// Uso: node --test tests/telas.test.mjs. Tudo aqui é inventado; nada é dado real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const ler = p => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
// Sozinho, sem rotas.js, sem index.html e sem página: é como alertas.html e consulta.html o recebem.
const carrega = (mais = {}) => { const ctx = vm.createContext({ ...mais }); ctx.window = ctx; vm.runInContext(ler('docs/telas.js'), ctx); return ctx.Telas; };
const T = carrega();
const igual = (a, b, m) => assert.deepEqual(JSON.parse(JSON.stringify(a)), b, m);
const rota = mais => ({ rota: '3004', cidade: 'jatai', cidadeNome: 'Jataí', ordemCid: 0, turno: 'Diurno', turnoK: 'DIURNO', situacao: 'execucao', caminhoes: ['14'], pct: 50, vel: 12.3,
  previsao: null, eta: null, passaMin: 0, semPrevisao: false, fechou: null, acao: false, ...mais });

test('formatos: escape, plural, duração, velocidade e data por extenso', () => {
  assert.equal(T.esc('<b a="1">&</b>'), '&lt;b a=&quot;1&quot;&gt;&amp;&lt;/b&gt;');
  assert.equal(T.esc(null) + T.esc(undefined), '');
  assert.equal(T.plural(1, 'dia', 'dias') + T.plural(0, 'dia', 'dias'), 'diadias');
  igual([T.nRotas(1), T.nRotas(11)], ['1 rota', '11 rotas']);
  igual([T.dur(44), T.dur(59.6), T.dur(95), T.dur(125)], ['44 min', '1h00', '1h35', '2h05']);
  igual([T.vel(16.25), T.vel(14), T.vel(null)], ['16,3', '14,0', '']);
  igual([T.velRota({ vel: 12.34 }), T.velRota({ vel: 3290.9 }), T.velRota({ vel: 80.4 }), T.velRota({ vel: 0 }), T.velRota({})], [12.3, null, null, null, null], 'dia já gravado com velocidade impossível: sem número');
  assert.equal(T.dataLonga('2026-12-23'), 'Quarta-feira, 23/12/2026');
  assert.equal(T.dataLonga('2026-12-27'), 'Domingo, 27/12/2026');
  igual([T.dataLonga('2026-02-30'), T.dataLonga('x'), T.dataLonga(null)], ['', '', '']);
});

test('barra: número ao lado, só a barra, e trilho vazio (nunca zero) sem dado', () => {
  assert.match(T.barra(68), /^<span class="col"><span class="barra" aria-hidden="true"><i style="width:68%;--a:[\d.]+%;--g:[\d.]+%"><\/i><\/span><span class="num">68%<\/span><\/span>$/);
  assert.ok(!T.barra(68, { numero: false }).includes('num'));
  assert.match(T.barra(95), /<i data-n="meta" style="width:95%"><\/i>/);
  assert.match(T.barra(null), /width:0%"><\/i><\/span><span class="num"><\/span>/);
  assert.match(T.barra(130), /width:100%/);
  assert.match(T.celBarra(50), /^<td class="c-col"><div class="col"><span class="barra"/);
});

test('contagem: total, "de" quantas com filtro, situações e o que pede ação', () => {
  const n = T.conta([rota({ acao: true }), rota({ situacao: 'finalizada', pct: 97 }), rota({ situacao: 'aguardando', pct: null })]);
  igual(n, { total: 3, execucao: 1, finalizada: 1, incompleta: 0, aguardando: 1, acao: 1 });
  const h = T.contagem(n);
  assert.match(h, /<span class="total"><b>3<\/b> rotas<\/span>/);
  assert.match(h, /<span data-r="incompleta" class="zero"><b>0<\/b> incompletas<\/span>/);
  assert.match(h, /<span class="com-acao"><svg.*<b>1<\/b> precisa de ação/);
  assert.match(T.contagem({ ...n, de: 77 }), /<b>3<\/b> de 77 rotas/);
  assert.equal(T.contagem({ total: 0, de: 77, execucao: 0, acao: 0 }), '<span class="total"><b>0</b> de 77 rotas</span>');
  assert.ok(!T.contagem({ total: 4, finalizada: 4 }).includes('aguardando'), 'situação não passada não aparece');
});

test('linha da rota: agrupada, com a cidade ao lado, de um dia fechado e com palavras próprias', () => {
  const r = rota({ situacao: 'finalizada', pct: 97, fechou: '12:55' });
  assert.ok(!T.linhaRota(r, { agrupada: true }).includes('class="cid"'));
  assert.equal(T.linhaRota(r, true), T.linhaRota(r, { agrupada: true }));
  assert.match(T.linhaRota(r), /<span class="cid">Jataí<\/span>/);
  const h = T.linhaRota(r, { agrupada: true, dia: '2026-12-23', termino: true });
  assert.match(h, /href="index\.html\?c=jatai&amp;r=3004&amp;d=2026-12-23"/);
  assert.match(h, /data-d="2026-12-23"/);
  assert.match(h, /<td class="c-prev">12:55<\/td>/);
  assert.ok(!h.includes('class="hora"'), 'a hora sai uma vez só');
  const s = T.linhaRota(rota({ situacao: 'aguardando', pct: null, vel: null }), { agrupada: true, nomes: { aguardando: 'Não saiu' }, obs: { tom: 'ruim', txt: 'passou 12 min' } });
  assert.match(s, /<span class="sit" data-cid="Jataí">Não saiu<\/span>/);
  assert.match(s, /<td class="c-obs ruim">passou 12 min<\/td>/);
  assert.match(s, /aria-label="Rota 3004, Jataí, Não saiu, passou 12 min"/);
  const c = T.linhaRota(r, { agrupada: true, obs: { tom: 'ruim', txt: 'passou 12 min do <expediente>', curto: 'passou <12 min' } });
  assert.match(c, /<td class="c-obs ruim">passou &lt;12 min<\/td>/, 'a coluna leva o texto curto');
  assert.match(c, /<span class="obs-m ruim">passou 12 min do &lt;expediente&gt;<\/span>/, 'sem a coluna, a frase inteira');
  assert.match(c, /aria-label="[^"]*, passou 12 min do &lt;expediente&gt;"/);
});

test('observação e ponto que pulsa só no que pede ação', () => {
  igual(T.observacao(rota({})), { tom: '', html: '', txt: '' });
  assert.equal(T.observacao(rota({ acao: true, passaMin: 44 })).txt, 'passa 44 min do expediente');
  assert.ok(T.observacao(rota({ acao: true, semPrevisao: true })).html.startsWith(T.PULSO));
  assert.equal(T.observacao(rota({ acao: true, situacao: 'aguardando' })).tom, 'atencao');
});

test('linha da média: conta inteira tem barra; pedaço de cidade fica só com a contagem', () => {
  const L = [rota({ pct: 90 }), rota({ pct: 96 })];
  assert.equal(T.linhaMedia('Diurno', '06:00 às 16:53', L), T.linhaResumo('grupo', 'Diurno', '06:00 às 16:53', L));
  assert.match(T.linhaMedia('Diurno', '', L), /93%.*1 de 2 na meta/s);
  const p = T.linhaMedia('Diurno', '', L, 5);
  assert.match(p, /class="grupo parcial"/);
  assert.ok(p.includes('2 de 5 rotas') && !p.includes('%'));
});

test('cabeça da lista: sete colunas; com e sem botões de ordenar', () => {
  const h = T.cabecaLista(), s = T.cabecaLista({ ordena: false, prev: 'Término', prevCurta: 'Término' });
  assert.equal((h.match(/<th /g) || []).length, 7);
  assert.equal((h.match(/data-ordem=/g) || []).length, 5);
  assert.equal((s.match(/<th /g) || []).length, 7);
  assert.ok(!/<button|data-ordem|Previsão/.test(s) && s.includes('Término'));
  assert.match(h, /<th scope="col" class="c-obs">Observação<\/th>/);
  assert.ok(h.includes('Velocidade de coleta (km/h)') && !h.includes('Velocidade média'));
  assert.ok(T.cabecaLista({ vel: 'Velocidade média' }).includes('Velocidade média (km/h)'), 'dia gravado com a conta antiga: o nome antigo');
  assert.match(T.cabecaLista({ obs: 'Expediente <' }), /<th scope="col" class="c-obs">Expediente &lt;<\/th>/, 'a coluna de observação aceita outro título');
});

test('ordem e resumo servem a uma cidade só, sem a posição da cidade', () => {
  const L = [rota({ rota: '10', ordemCid: undefined }), rota({ rota: '9', ordemCid: undefined }), rota({ rota: '3', acao: true, passaMin: 5 })];
  igual(T.ordena(L, 'acao').map(r => r.rota), ['3', '9', '10']);
  igual(L.map(r => r.rota), ['10', '9', '3'], 'a lista de entrada não muda');
  igual(T.resumo([rota({ pct: 95 }), rota({ pct: null, vel: null })]), { n: 2, media: 95, vel: 12.3, meta: 1 });
});

test('vazio, aviso e botões: o texto dos dados nunca entra como HTML', () => {
  const v = T.vazio('Nenhuma <i>', ['Você pediu "x".', 'Outra frase.'], { texto: 'Limpar filtro', acao: 'limpar' });
  assert.equal(v, '<div class="vazio"><h2>Nenhuma &lt;i&gt;</h2><p>Você pediu &quot;x&quot;.</p><p>Outra frase.</p><button type="button" class="botao-texto" data-limpar>Limpar filtro</button></div>');
  assert.equal(T.vazio('Nada'), '<div class="vazio"><h2>Nada</h2></div>');
  assert.match(T.linhaVazio('Nada', '', null, 5), /^<tr class="vazio"><td colspan="5"><h2>Nada<\/h2><\/td><\/tr>$/);
  assert.equal(T.aviso('Sem <b>'), '<p class="aviso">Sem &lt;b&gt;</p>');
  assert.match(T.aviso('Falhou.', { texto: 'Tentar de novo', acao: 'denovo' }), /Falhou\. <button type="button" class="botao-texto" data-denovo>Tentar de novo<\/button>/);
  assert.match(T.vazio('Nada', '', { texto: 'Ver', href: 'a?b=1&c="' }), /<a class="botao-texto" href="a\?b=1&amp;c=&quot;">Ver<\/a>/);
  for (const h of [T.linhaRota(rota({ rota: '<img>', cidadeNome: '<img>', caminhoes: ['<img>'], previsao: '<img>', fechou: '<img>', situacao: 'finalizada' }), { nomes: { finalizada: '<img>' }, obs: { txt: '<img>' } }),
    T.linhaMedia('<img>', '<img>', [rota({})]), T.sit('<img>', '<img>'), T.cabecaLista({ prev: '<img>', prevCurta: '<img>' })]) assert.ok(!h.includes('<img'), h);
});

test('endereços das telas', () => {
  igual([T.link.rotas(), T.link.cidades(), T.link.cidade('jatai'), T.link.cidade('jatai', 'NOTURNO'), T.link.rota('jatai', '3004'), T.link.rota('jatai', '3004', '2026-12-23'), T.link.historico(), T.link.historico('jatai', '2026-12-23')],
    ['index.html?v=rotas', 'index.html?c=todas', 'index.html?c=jatai', 'index.html?c=jatai&t=NOTURNO', 'index.html?c=jatai&r=3004', 'index.html?c=jatai&r=3004&d=2026-12-23', 'index.html?v=hist', 'index.html?v=hist&c=jatai&d=2026-12-23']);
});

test('faixa do dia no calendário', () => igual([95, 94, 80, 79, 0, null].map(T.faixa), ['meta', 'atencao', 'atencao', 'ruim', 'ruim', '']));

/* ---------- folha de estilo ---------- */
const css = ler('docs/telas.css'), rcss = ler('docs/rotas.css');
const semComentario = s => s.replace(/\/\*[\s\S]*?\*\//g, '');

test('a borda dos campos e do botão claro se enxerga: 3 para 1 sobre a folha, nos dois temas', () => {
  const r = ler('docs/rotas.css'), t = ler('docs/telas.css'), lum = h => h.match(/\w\w/g).map(x => parseInt(x, 16) / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((a, v, i) => a + v * [.2126, .7152, .0722][i], 0);
  const temas = [...r.matchAll(/--folha:#(\w{6});.*?--fio-campo:#(\w{6});/g)];
  assert.equal(temas.length, 3);
  for (const [, a, b] of temas) { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); assert.ok((x + .05) / (y + .05) >= 3, a + ' ' + b); }
  for (const x of ['.filtros input[type="search"],:where(.q-bo) .filtros select{', '.abre-filtros{display:inline-flex']) assert.match(r.slice(r.indexOf(x)).split('}')[0], /var\(--fio-campo\)/, x);
  for (const x of ['.campo :is(input,select,textarea){', '.botao.claro{']) assert.match(t.slice(t.indexOf(x)).split('}')[0], /var\(--fio-campo\)/, x);
});

test('telas.css: as cores de .q-bo-cores são as mesmas de .q-bo em rotas.css', () => {
  const listas = (t, alvo) => [...semComentario(t).matchAll(/([^{}]*)\{((?:[^{}"]|"[^"]*")*--papel:(?:[^{}"]|"[^"]*")*)\}/g)].filter(m => m[1].split(',').some(s => s.trim().endsWith(alvo))).map(m => m[2]);
  const a = listas(rcss, '.q-bo'), b = listas(css, '.q-bo-cores');
  assert.equal(a.length, 3);
  assert.deepEqual(b, a);
  assert.match(semComentario(css), /\.q-bo-cores\{--grupo:#EFEDE8;--trilho:#D8D5CD\}/);
});

test('telas.css: toda regra fica presa às telas novas, e cor só por variável', () => {
  const s = semComentario(css).replace(/@keyframes[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '');
  for (const m of s.matchAll(/([^{}]+)\{/g)) {
    const sel = m[1].trim();
    if (!sel || sel.startsWith('@')) continue;
    // separa por vírgula só fora dos parênteses
    let n = 0, parte = '', partes = [];
    for (const c of sel) { if (c === '(') n++; if (c === ')') n--; if (c === ',' && !n) { partes.push(parte); parte = ''; } else parte += c; }
    for (const p of [...partes, parte]) assert.ok(/\.q-bo|#home|#app|#hist|#sheet/.test(p), 'seletor solto: ' + p.trim());
  }
  for (const m of s.matchAll(/([\w-]+):([^;{}]*#[0-9a-fA-F]{3,8}[^;{}]*)/g)) assert.ok(m[1].startsWith('--') || /var\(--[\w-]+,\s*#/.test(m[2]), 'cor direta: ' + m[0]);
});

test('telas.css: um bloco por tela, no fim e na ordem combinada', () => {
  const nomes = ['cidades', 'cidade', 'historico', 'rota', 'alertas', 'endereco'];
  assert.deepEqual([...css.matchAll(/\/\* == TELA: (\w+) \(/g)].map(m => m[1]), nomes);
  assert.deepEqual([...css.matchAll(/\/\* == FIM: (\w+) == \*\//g)].map(m => m[1]), nomes);
  let p = -1; for (const n of nomes) { const i = css.indexOf('/* == TELA: ' + n + ' ('), f = css.indexOf('/* == FIM: ' + n + ' == */'); assert.ok(i > p && f > i, n); p = f; }
});

test('telas.js e telas.css: fim de linha LF, sem BOM, sem endereço externo', () => {
  for (const p of ['docs/telas.js', 'docs/telas.css']) { const t = ler(p); assert.ok(!t.includes('\r') && !t.startsWith('\ufeff'), p); assert.ok(!/https?:\/\/(?!www\.w3\.org)/.test(t), p); }
});
