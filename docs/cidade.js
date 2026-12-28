/* Tela de uma cidade, sempre com os dados de hoje (index.html?c=<cidade>&t=<turno>): as rotas do turno, os outros turnos, os caminhões e o aterro.
   Este arquivo só define a tela. Os dados (D), a cidade (CX), o turno (TURNO) e as regras (fatosTurno, caminhoes, apoio, pesosAterro) são os do index.html, e
   as linhas de rota são as da tela Rotas (telas.js): nada é recalculado de outro jeito aqui. Quem baixa e quem troca de tela é o index.html, que chama
   desenha() com D carregado e recado(texto) quando ainda não há dados. */
window.TelaCidade=(()=>{
'use strict';
const{esc:e,plural,nRotas,SIT_PLURAL,poe}=Telas;
const SEM_PROG=['FP','X','OUTROS'];   // grupos que não são turno: sem horário e sem a palavra "Turno"

/* ---------- dados ---------- */
const tituloTurno=k=>{const n=TLAB[k]||k;return k==='OUTROS'?'Outros turnos':SEM_PROG.includes(k)?n:/^(Manhã|Tarde|Noite)$/.test(n)?'Turno da '+n.toLowerCase():'Turno '+n};
function andamento(f,passou){   // em palavra. O turno acaba no fim do expediente, como em garDe; sem expediente conhecido, quando o de agora já é um turno depois deste (passou)
  const R=f.rotas,saiu=R.some(r=>r.k!=='ag'),at=m24(mins(f.at)),fim=!f.vivo||(f.fimT!=null&&at!=null?at>f.fimT:passou);
  if(R.some(r=>r.k==='ex'))return'em andamento';
  if(!saiu)return fim?'nenhuma rota saiu':'não começou';
  return fim||R.every(r=>r.k!=='ag')?'encerrado':'em andamento';
}
/* Horário cadastrado do turno; nas cidades sem cadastro, a primeira saída, enquanto o turno roda (uma rota que sai tarde empurraria o fim para a madrugada). */
const horario=(f,anda)=>SEM_PROG.includes(f.turno)||f.ini==null?'':(EXP[f.s]||[]).some(T=>T.k===f.turno)?hora(f.ini)+' às '+hora(f.fimT):anda==='em andamento'?'desde '+hora(f.ini):'';
function leTurnos(){
  const L=turnosLista(),agora=turnoAtual(L);
  return L.map((k,i)=>{
    const f=fatosTurno(k),nome=TLAB[k]||k,rotas=Telas.rotasDoTurno(CX,{t:k,tn:nome},f,0),fora=k==='FP',anda=andamento(f,!SEM_PROG.includes(k)&&L.indexOf(agora)>i);
    return{k,nome,titulo:tituloTurno(k),fora,atual:k===agora,f,rotas,media:fora?null:Telas.resumo(rotas).media,
      horario:horario(f,anda),andamento:anda};
  });
}
/* Um caminhão por linha, na ordem do número. "rota" é onde ele está agora (o último trecho dele, se a rota ainda está aberta) ou a última em que esteve. */
function leCaminhoes(t){
  if(!t)return[];
  return caminhoes(t.f.S).map(c=>{
    const seg=c.seg.filter(x=>x.a!=null),ult=seg.length?c.Ss.find(s=>s.s===seg[seg.length-1].s):null,rua=t.f.vivo&&!!c.ex;
    const s=rua?(ult&&stK(ult)==='ex'?ult:c.ex):ult||c.Ss[c.Ss.length-1];
    const agora=rua?'em-rota':seg.length?'encerrou':c.Ss.some(x=>stK(x)!=='ag')?'sem-rastreio':t.f.vivo?'aguardando':'nao-saiu';
    return{v:c.v,rotas:c.Ss.map(x=>String(x.s)),rota:String(s.s),agora,hora:agora==='encerrou'?hora(c.fim):'',km:seg.length?c.km:null,
      apoio:(rua||c.Ss.length===1)&&apoio(s).some(x=>x.v===c.v&&(!rua||x.ativo))};
  }).sort((a,b)=>a.v.localeCompare(b.v,'pt-BR',{numeric:true}));
}
/* As viagens do dia inteiro. Cada pesagem vai para uma viagem só (pesosAterro); viagem sem hora de saída não tem peso. */
function leAterro(){
  const A=D.aterro;
  if(!A)return{estado:A===null&&CX.p==null?'sem-cadastro':'preparando'};
  if(!A.length)return{estado:'nenhuma'};
  const quando=t=>{const[d,h]=String(t||'').split(' '),p=(d||'').split('-');return(p.length===3&&d!==D.dia?p[2]+'/'+p[1]+' ':'')+(h||'')};
  const V=A.map((x,i)=>({i,v:nv(x.v),rotas:(x.s||[]).map(String),a:minAbs(x.ini),b:minAbs(x.fim),x,S:(x.s||[]).map(c=>D.S.find(q=>q.s===c)).filter(Boolean)}));
  V.forEach(y=>{y.pd=y.S.flatMap(s=>s.pd||[])});
  pesosAterro(V).forEach((kg,i)=>{V[i].kg=kg||null});
  const pesa=PESA(),kg=V.reduce((t,y)=>t+(y.kg||0),0),D1=A.filter(x=>x.dur!=null),min=D1.length?Math.round(D1.reduce((t,x)=>t+x.dur,0)/D1.length/60):null;
  return{estado:'lista',n:V.length,resumo:[pesa&&kg?tn(kg):'',min!=null?Telas.dur(min)+' em média dentro do aterro':''].filter(Boolean).join(', '),
    viagens:V.sort((p,q)=>(p.a??0)-(q.a??0)||p.i-q.i).map(y=>{
      const de=quando(y.x.ini),ate=quando(y.x.fim);
      return{v:y.v,rotas:y.rotas,kg:y.kg,pesagem:y.kg?kgf(y.kg):pesa&&aoVivo()&&y.b!=null&&!y.S.some(s=>s.peso)?'aguardando pesagem':'',
        quando:(de?'Entrou '+de:'Entrada sem hora')+(ate?', saiu '+ate:aoVivo()?', ainda lá':', sem hora de saída'),dentro:y.x.dur==null?'':Telas.dur(y.x.dur/60)}})};
}
function textoAviso(o){
  if(o.parado)return`Sem dados novos desde ${o.at}, há ${Telas.dur(o.parado)}.`+(o.prev?' As previsões são as desse horário.':'');
  return o.falha?(o.at?`Não foi possível atualizar. Mostrando os dados das ${o.at}.`:'Não foi possível atualizar. Mostrando os últimos dados recebidos.'):'';
}
function dados(){
  const turnos=leTurnos(),turno=turnos.find(t=>t.k===TURNO)||null,vivo=aoVivo(),at=/^\d\d:\d\d$/.test(D.at)?D.at:null,atr=vivo?atraso(D.dia,D.at):0;
  return{turnos,turno,vivo,at,caminhoes:leCaminhoes(turno),aterro:leAterro(),
    aviso:textoAviso({parado:atr>PARADO?atr:0,falha:FALHA,at,prev:!!turno&&turno.rotas.some(r=>r.previsao)})};
}

/* ---------- partes ---------- */
/* A linha da média é a da tela Rotas. Não programados não têm média: fica só a contagem. */
function linhaTurno(t,lista){
  const total=t.rotas.length,parte=lista.length<total;
  if(!t.fora||parte)return Telas.linhaMedia(t.nome,t.horario,lista,parte?total:0);
  const nome=`<span class="nome">${e(t.nome)}</span>`,nota=nRotas(total);
  return`<tr class="cidade-fixa" aria-hidden="true"><td colspan="7">${nome}<span class="obs-m">${nota}</span></td></tr>`
    +`<tr class="grupo parcial"><th scope="rowgroup" colspan="2" class="c-rota"><span class="linha">${nome}</span></th><td class="c-col"></td><td class="c-vel"></td><td class="c-prev"></td><td class="c-obs">${nota}</td><td class="c-cam"></td></tr>`;
}
const linkTurno=(t,c)=>Telas.link.cidade(c,t.atual?'':t.k);   // o turno de agora é o endereço da cidade, sem mais nada
const htmlTurnos=(L,c)=>L.map(t=>`<li><a class="item" href="${e(linkTurno(t,c))}" data-turno="${e(t.k)}" data-foco="t-${e(t.k)}"><span class="item-txt"><span class="item-nome">${e(t.nome)}</span> <span class="item-sub">${e([t.horario,nRotas(t.rotas.length),t.andamento].filter(Boolean).join(' · '))}</span></span>`
  +(t.media==null?'':`<span class="item-lado largo"><span class="so-leitor">média coletada </span>${Telas.barra(t.media)}</span>`)+'</a></li>').join('');
const nomeRotas=L=>plural(L.length,'Rota ','Rotas ')+listaE(L);
const agoraTxt=c=>({'em-rota':c.rotas.length>1?'na rota '+c.rota:'em rota',encerrou:'encerrou às '+c.hora,'sem-rastreio':'sem rastreio',aguardando:'aguardando saída','nao-saiu':'não saiu'})[c.agora]+(c.apoio?', como apoio':'');
const kmTxt=km=>km==null?'':nf(km,km<10?1:0)+' km';
function resumoCaminhoes(L,hora){   // hora: a do dado, quando ele está parado
  const n=k=>L.filter(c=>c.agora===k).length,P=(k,um,muitos)=>n(k)?n(k)+' '+plural(n(k),um,muitos):'';
  return[P('em-rota','em rota','em rota')+(hora&&n('em-rota')?' às '+hora:''),P('encerrou','encerrou','encerraram'),P('aguardando','aguardando saída','aguardando saída'),P('nao-saiu','não saiu','não saíram'),P('sem-rastreio','sem rastreio','sem rastreio')].filter(Boolean).join(', ');
}
const par=(a,b,c,d)=>`<span><b>${e(a)}</b><span>${e(b)}</span></span><span class="baixo"><span>${e(c)}</span><span>${e(d)}</span></span>`;
/* Linha que abre e fecha; sem o que mostrar dentro, vira só o texto. */
function dobra(id,nome,frase,linhas){
  const t=`<span class="item-txt"><span class="item-nome">${e(nome)}</span>${frase?` <span class="item-sub">${e(frase)}</span>`:''}</span>`;
  return linhas?`<details id="${id}"><summary class="item" id="${id}T">${t}</summary><ul class="linhas">${linhas}</ul></details>`:`<div class="item">${t}</div>`;
}
const htmlCaminhoes=(L,c,at='')=>dobra('cidCam',L.length?plural(L.length,'1 caminhão no turno',L.length+' caminhões no turno'):at==null?'Nenhum caminhão hoje':'Nenhum caminhão neste turno',resumoCaminhoes(L,at),
  L.map(x=>`<li><a class="par" href="${e(Telas.link.rota(c,x.rota))}" data-foco="cam-${e(x.v)}">${par('Caminhão '+x.v,nomeRotas(x.rotas),agoraTxt(x),kmTxt(x.km))}</a></li>`).join(''));
function htmlAterro(a){
  if(a.estado==='sem-cadastro')return dobra('','Aterro','O aterro desta cidade ainda não está cadastrado na INLOG.');
  if(a.estado==='preparando')return dobra('','Aterro','Os dados do aterro ainda estão sendo preparados.');
  if(a.estado==='nenhuma')return dobra('','Nenhuma viagem ao aterro registrada hoje');
  return dobra('cidAte',plural(a.n,'1 viagem ao aterro hoje',a.n+' viagens ao aterro hoje'),a.resumo,
    a.viagens.map(y=>`<li><span class="par">${par('Caminhão '+y.v+(y.rotas.length?' · '+nomeRotas(y.rotas):''),y.pesagem,y.quando,y.dentro)}</span></li>`).join(''));
}

/* ---------- a tela ---------- */
const MOLDE=`<nav id="cidVolta" aria-label="Caminho"></nav>
<header class="cab"><div><h1 id="cidT" tabindex="-1"></h1><p class="sub" id="cidSub"></p></div><p class="data" id="cidData"></p></header>
<div id="cidAviso" role="status"></div>
<div id="cidDados" hidden>
<div class="filtros simples" id="cidFil" role="search" aria-label="Filtrar rotas"><select id="cidTurno" aria-label="Turno"></select><select id="cidSit" aria-label="Situação"><option value="">Todas as situações</option>${Object.entries(SIT_PLURAL).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select></div>
<div class="resumo"><p class="contagem" id="cidCont" aria-live="polite"></p><button type="button" class="botao-texto" id="cidLimpar" data-limpar hidden>Limpar filtro</button></div>
<table id="cidTab" class="sem-pe" aria-labelledby="cidT cidSub">${Telas.cabecaLista()}</table>
<div class="colunas" id="cidCols">
<section class="secao" id="cidOutros" aria-labelledby="cidOutT"><h2 id="cidOutT">Outros turnos de hoje</h2><ul class="lista" id="cidTurnos"></ul></section>
<section class="secao" aria-labelledby="cidCamT"><h2 id="cidCamT">Caminhões e aterro</h2><ul class="lista"><li id="cidCams"></li><li id="cidAter"></li></ul></section>
</div>
<p class="ligacoes" id="cidLig"></p>
</div>`;
const PADRAO={rota:'rota:asc',acao:'acao',pct:'pct:asc',vel:'vel:asc',prev:'prev:desc'},INV={'pct:asc':'pct:desc','pct:desc':'pct:asc','vel:asc':'vel:desc','vel:desc':'vel:asc','prev:desc':'prev:asc','prev:asc':'prev:desc'};
const $=i=>document.getElementById(i);
const est={c:'',sit:'',ordem:'acao'};
let feita=false,X=null;

function monta(){
  if(feita)return;feita=true;
  const raiz=$('app');raiz.innerHTML=MOLDE;
  $('cidTurno').addEventListener('change',ev=>vaiTurno(ev.target.value));
  $('cidSit').addEventListener('change',ev=>filtra(ev.target.value));
  $('cidTab').tHead.addEventListener('click',ev=>{   // o título da coluna ordena; clicar de novo inverte
    const b=ev.target.closest('button');if(!b)return;const k=b.closest('th').dataset.ordem;
    est.ordem=(est.ordem.split(':')[0]===k&&INV[est.ordem])||PADRAO[k];lista()});
  raiz.addEventListener('click',ev=>{   // rota, caminhão e "Dias anteriores" são links comuns: quem troca de tela é o index.html
    const t=ev.target,a=t.closest('a[data-turno]');
    if(a){if(ev.button||ev.ctrlKey||ev.metaKey||ev.shiftKey||ev.altKey)return;ev.preventDefault();vaiTurno(a.dataset.turno);window.scrollTo({top:0,behavior:'instant'});$('cidT').focus({preventScroll:true});return}
    if(t.closest('[data-limpar]')){filtra('');$('cidSit').focus({preventScroll:true});return}
    if(t.closest('[data-denovo]')){carregar();if(!t.isConnected)$('cidT').focus({preventScroll:true});return}   // o botão sai da tela enquanto baixa: o foco fica no título
    if(t.closest('#cidRel')&&D)relatorio()});
}
const vaiTurno=k=>{const t=X&&X.turnos.find(x=>x.k===k);if(t)ir({tela:'cidade',c:CX.s,...(t.atual?{}:{t:k})})};
/* A situação escolhida fica na entrada do histórico do navegador: voltar de uma rota, ou recarregar, devolve a lista como estava; trocar de turno ou abrir a cidade de novo começa sem filtro. */
function filtra(s){est.sit=s;EST={...EST,sit:s};history.replaceState(EST,'');lista()}
async function relatorio(){if(!await abreRelatorio(D,CX)&&!$('rel'))Telas.avisar('O relatório não abriu. Confira a internet do aparelho e tente de novo.')}

function cabeca(){
  const v=voltaInfo();
  poe($('cidVolta'),v?`<ol class="trilha"><li><a href="${e(v.href)}" data-volta>${e(v.texto==='Todas as cidades'?'Cidades':v.texto)}</a></li><li aria-current="page">${e(CX.n)}</li></ol>`:'');
  poe($('cidT'),e(CX.n));
}
function recado(texto){
  monta();cabeca();X=null;
  $('cidDados').hidden=true;poe($('cidSub'),'');poe($('cidData'),'');
  poe($('cidAviso'),FALHA?'<div class="vazio"><h2>Os dados desta cidade não estão disponíveis agora.</h2><button type="button" class="botao" data-denovo>Tentar de novo</button></div>':`<div class="vazio"><p>${e(texto)}</p></div>`);
}
function desenha(){
  monta();
  if(est.c!==CX.s){est.c=CX.s;est.ordem='acao'}
  if(!EST.rel)est.sit=SIT_PLURAL[EST.sit]?EST.sit:'';   // com o relatório por cima, a entrada é a dele
  X=dados();cabeca();
  const t=X.turno,n=X.turnos.length,parado=X.vivo&&atraso(D.dia,D.at)>PARADO?X.at:'';
  $('cidDados').hidden=false;
  poe($('cidSub'),e(!t?'Nenhuma rota programada hoje':t.fora?'Rotas não programadas, '+t.andamento:t.titulo+', '+t.andamento));
  poe($('cidData'),`<span>${e(Telas.dataLonga(D.dia))}</span><span>${X.vivo?X.at?`Atualizado às <b>${e(X.at)}</b>`:'':'<b>Dia encerrado</b>'}</span>`);
  poe($('cidAviso'),X.aviso?Telas.aviso(X.aviso,FALHA?{texto:'Tentar de novo',acao:'denovo'}:null):'');
  $('cidFil').hidden=!n;$('cidTurno').hidden=n<2;$('cidFil').classList.toggle('dois',n>1);
  poe($('cidTurno'),X.turnos.map(x=>`<option value="${e(x.k)}">${e(x.titulo)}</option>`).join(''));
  if(t)$('cidTurno').value=t.k;
  $('cidSit').value=est.sit;
  lista();
  $('cidOutros').hidden=n<2;$('cidCols').classList.toggle('uma',n<2);
  poe($('cidTurnos'),htmlTurnos(X.turnos.filter(x=>x!==t),CX.s));
  poe($('cidCams'),htmlCaminhoes(X.caminhoes,CX.s,t?parado:null));poe($('cidAter'),htmlAterro(X.aterro));
  poe($('cidLig'),(TEMH?`<a class="botao-texto" href="${e(Telas.link.historico(CX.s))}">Dias anteriores</a>`:'')+`<button type="button" class="botao-texto" id="cidRel">Relatório do fechamento${X.vivo?' (parcial)':''}</button>`);
  Telas.medeCab($('cidTab'),$('app'));
}
function lista(){
  if(!X)return;
  const t=X.turno,todas=t?t.rotas:[],L=todas.filter(r=>!est.sit||(est.sit==='acao'?r.acao:r.situacao===est.sit)),c=Telas.conta(L),[k,dir]=est.ordem.split(':');
  if(est.sit)c.de=todas.length;
  poe($('cidCont'),todas.length?Telas.contagem(c):'');
  $('cidLimpar').hidden=!est.sit||!L.length;$('cidSit').value=est.sit;
  $('cidTab').tHead.querySelectorAll('th[data-ordem]').forEach(th=>{if(th.dataset.ordem===k)th.setAttribute('aria-sort',dir==='desc'?'descending':dir==='asc'?'ascending':'other');else th.removeAttribute('aria-sort')});
  Telas.corpos($('cidTab'),[L.length?[CX.s+' '+t.k,linhaTurno(t,L)+Telas.ordena(L,est.ordem).map(r=>Telas.linhaRota(r,{agrupada:true})).join('')]
    :['vazio',todas.length?Telas.linhaVazio('Nenhuma rota nessa situação neste turno.','',{texto:'Limpar filtro',acao:'limpar'}):Telas.linhaVazio(X.turnos.length?'Nenhuma rota programada neste turno.':'Nenhuma rota programada hoje.')]]);
}
return{desenha,recado,dados,puras:{textoAviso,resumoCaminhoes,agoraTxt,nomeRotas,htmlTurnos,htmlCaminhoes,htmlAterro,linhaTurno}};
})();
