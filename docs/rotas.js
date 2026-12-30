/* Tela "Todas as rotas" (index.html?v=rotas): as rotas do turno de agora de todas as cidades do acesso, numa lista só.
   Este arquivo só define a tela. Os dados e as regras são os do index.html (HD, HE, HP, resumoCid, fatosTurno, tardeDe, ritmoDe,
   garDe, fimExp, veicS): nada é recalculado de outro jeito aqui. Quem baixa e quem troca de tela é o index.html.
   As linhas, a ordem, as médias e a troca do conteúdo sem perder o foco vêm de telas.js (window.Telas), que é carregado antes. */
window.TelaRotas=(()=>{
'use strict';
const{SIT_PLURAL,esc:e,plural,nRotas,ordena,resumo,corBarra,linhaRota,linhaResumo,avisoCidade,linhaAviso,poe}=Telas;

/* ---------- dados: uma lista de cidades e uma de rotas ---------- */
function dados(){
  const cidades=[],rotas=[];
  CIDADES.forEach((c,i)=>{
    const d=HD.get(c.s);
    if(!d){cidades.push({id:c.s,nome:c.n,turno:'',nRotas:0,carregando:HP.has(c.s),indisponivel:!HP.has(c.s)});return}
    const D0=D,C0=CX,V0=DIA;   // as regras leem a cidade aberta: troca, calcula e devolve, como em resumoCid
    try{
      const r=resumoCid(c,d);D=d;CX=c;DIA=null;
      const f=fatosTurno(r.t),velho=f.vivo&&f.atr>PARADO,doTurno=Telas.rotasDoTurno(c,r,f,i).concat(repasses(c,r,f.ini,i));
      cidades.push({id:c.s,nome:c.n,turno:r.tn,nRotas:doTurno.length,at:/^\d\d:\d\d$/.test(d.at)?d.at:null,atr:f.atr,
        semDadosHaMin:velho?f.atr:0,encerrado:!f.vivo,falhou:HE.has(c.s)});
      rotas.push(...doTurno);
    }catch(x){cidades.push({id:c.s,nome:c.n,turno:'',nRotas:0,indisponivel:true})}
    finally{D=D0;CX=C0;DIA=V0}
  });
  return{cidades,rotas};
}

/* Repasse: rota que a INLOG abriu sem estar na programação do dia (o grupo "Não programados" da tela da cidade). Entra a que está na rua e a que
   encerrou depois que o turno de agora começou (a, no relógio); em cidade sem rota programada, todas as que saíram. A meta de 95% não vale para ela, que só termina o que faltou: vai sem previsão, sem alerta e, no fim, só como encerrada. */
function repasses(c,r,a,i){
  const f=fatosTurno('FP');f.rotas=f.rotas.filter(x=>x.k==='ex'||x.k!=='ag'&&(!r.t||a!=null&&!!x.j&&x.j[1]>a));
  return Telas.rotasDoTurno(c,{t:'FP',tn:r.t?r.tn:''},f,i).map(x=>({...x,repasse:true,situacao:x.situacao==='execucao'?'execucao':'encerrada',acao:false,passaMin:0,semPrevisao:false,previsao:null,eta:null,semConfirma:null}));
}
const separa=L=>({prog:L.filter(r=>!r.repasse),rep:L.filter(r=>r.repasse)});
/* As linhas na ordem pedida, com os repasses sempre no fim. */
const linhas=(L,ordem,agrupada)=>{const s=separa(L);return ordena(s.prog,ordem).concat(ordena(s.rep,ordem)).map(r=>linha(r,agrupada)).join('')};

/* A linha de total soma só cidades inteiras e não repete a linha de uma cidade só. Cidade que está na lista só pelo repasse não conta. */
const temTotal=(na,total,agrupar)=>{const n=Object.keys(na).map(id=>[separa(na[id]).prog.length,total[id]]).filter(x=>x[0]);return n.length>(agrupar?1:0)&&n.every(x=>x[0]===x[1])};

/* ---------- filtro ---------- */
function filtra(rotas,f){
  const q=f.busca.replace(/\s+/g,'').toUpperCase();
  return rotas.filter(r=>(!q||String(r.rota).toUpperCase().includes(q))&&(!f.cidade||r.cidade===f.cidade)&&(!f.turno||r.turno===f.turno)
    &&(!f.sit||(f.sit==='acao'?r.acao:r.situacao===f.sit)));
}

/* ---------- a tela ---------- */
const MOLDE=`<header class="cab"><div><h1 id="boT" tabindex="-1">Todas as rotas</h1><p class="sub" id="boSub"></p></div><p class="data"><span id="boDia"></span><span id="boHora"></span></p></header>
<div class="filtros" id="boFil" role="search" aria-label="Filtrar rotas">
<input type="search" id="boBusca" inputmode="numeric" autocomplete="off" placeholder="Número da rota" aria-label="Buscar pelo número da rota">
<button type="button" class="abre-filtros" id="boAbre" aria-expanded="false" aria-controls="boMais">Filtros<span class="n-filtros" id="boNF"></span></button>
<div class="mais" id="boMais">
<select id="boCidade" aria-label="Cidade"></select>
<select id="boSit" aria-label="Situação"><option value="">Todas as situações</option>${Object.entries(SIT_PLURAL).map(([k,v])=>`<option value="${k}">${v}</option>`).join('')}</select>
<select id="boTurno" aria-label="Turno"></select>
<span class="mola"></span>
<div class="arranjo"><label class="marca-caixa"><input type="checkbox" id="boAgrupar" checked> Agrupar por cidade</label>
<label class="ordem"><span class="ordem-rotulo">Ordenar por</span><select id="boOrdem"><option value="acao">Ação primeiro</option><option value="pct:asc">Menor coletado</option><option value="pct:desc">Maior coletado</option><option value="prev:desc">Previsão mais tarde</option><option value="prev:asc">Previsão mais cedo</option><option value="vel:asc">Menor velocidade</option><option value="vel:desc">Maior velocidade</option><option value="rota:asc">Número da rota</option></select></label></div>
</div></div>
<div class="resumo"><p class="contagem" id="boCont" aria-live="polite"></p><button type="button" class="botao-texto" id="boLimpar" hidden>Limpar filtros</button><p class="avisos" id="boAvisos" role="status"></p></div>
<table id="boTab" aria-labelledby="boT">${Telas.cabecaLista()}<tfoot id="boPe"></tfoot></table>`;

const VAZIO={busca:'',cidade:'',sit:'',turno:''};
const est={...VAZIO,ordem:'acao',agrupar:true};
let raiz=null,DD={cidades:[],rotas:[]},relogio=0;
const $=i=>document.getElementById(i);
const linha=(r,agrupada)=>linhaRota(r,{agrupada,href:Telas.link.rota(r.cidade,r.rota)});   // cada linha leva à tela da rota
const temFiltro=()=>!!(est.busca.trim()||est.cidade||est.sit||est.turno);

function monta(){
  raiz=$('rotas');raiz.innerHTML=MOLDE;
  const muda=(id,ev,f)=>$(id).addEventListener(ev,x=>{f(x.target);pinta()});
  muda('boBusca','input',x=>{est.busca=x.value});
  [['boCidade','cidade'],['boSit','sit'],['boTurno','turno'],['boOrdem','ordem']].forEach(([id,k])=>muda(id,'change',x=>{est[k]=x.value}));
  muda('boAgrupar','change',x=>{est.agrupar=x.checked});
  $('boLimpar').onclick=()=>{limpa();$('boBusca').focus({preventScroll:true})};
  $('boAbre').onclick=()=>$('boAbre').setAttribute('aria-expanded',String($('boFil').classList.toggle('aberto')));
  const PADRAO={rota:'rota:asc',acao:'acao',pct:'pct:asc',vel:'vel:asc',prev:'prev:desc'},INV={'pct:asc':'pct:desc','pct:desc':'pct:asc','vel:asc':'vel:desc','vel:desc':'vel:asc','prev:desc':'prev:asc','prev:asc':'prev:desc'};
  $('boTab').tHead.addEventListener('click',ev=>{   // o título da coluna também ordena; clicar de novo inverte
    const b=ev.target.closest('button');if(!b)return;const k=b.closest('th').dataset.ordem;
    est.ordem=(est.ordem.split(':')[0]===k&&INV[est.ordem])||PADRAO[k];reflete();pinta()});
  raiz.addEventListener('click',ev=>{
    if(ev.target.closest('[data-limpar]')){limpa();$('boBusca').focus({preventScroll:true});return}
    if(ev.target.closest('[data-denovo]')){carregar();return}
    const cid=ev.target.closest('[data-cidade]');if(cid){est.cidade=cid.dataset.cidade;reflete();pinta()}});   // o clique numa rota é um link comum: quem troca de tela é o index.html
}
function reflete(){$('boBusca').value=est.busca;$('boCidade').value=est.cidade;$('boSit').value=est.sit;$('boTurno').value=est.turno;$('boOrdem').value=est.ordem;$('boAgrupar').checked=est.agrupar}
function limpa(){Object.assign(est,VAZIO);reflete();pinta()}

/* Chamada pelo index.html a cada cidade que chega. A primeira pinta na hora; as seguintes, juntas, no máximo a cada 0,3 s. */
function desenha(){
  if(!raiz)monta();
  if(relogio)return;
  atualiza();relogio=setTimeout(()=>{relogio=0;if(!raiz.hidden)atualiza()},300);
}
function atualiza(){
  DD=dados();
  const op=(primeira,itens)=>`<option value="">${primeira}</option>`+itens.map(([v,t])=>`<option value="${e(v)}">${e(t)}</option>`).join('');
  const T=[...new Set(separa(DD.rotas).prog.map(r=>r.turno))];
  if(est.turno&&!T.includes(est.turno)){if(DD.cidades.some(c=>c.carregando))T.push(est.turno);else est.turno=''}   // o turno escolhido acabou em todas as cidades
  poe($('boCidade'),op('Todas as cidades',DD.cidades.map(c=>[c.id,c.nome])));poe($('boTurno'),op('Todos os turnos',T.map(t=>[t,t])));
  reflete();pinta();Telas.medeCab($('boTab'),raiz);   // a faixa da cidade gruda logo abaixo do cabeçalho
}
function pinta(){
  const C=DD.cidades,total={};separa(DD.rotas).prog.forEach(r=>{total[r.cidade]=(total[r.cidade]||0)+1});
  const lista=filtra(DD.rotas,est),na={};lista.forEach(r=>{(na[r.cidade]=na[r.cidade]||[]).push(r)});
  const car=C.filter(c=>c.carregando),so=!est.busca.trim()&&!est.sit&&!est.turno,fora=!!C.length&&C.every(c=>c.indisponivel),semRota=c=>so&&!fora&&!c.carregando&&!c.nRotas&&(!est.cidade||est.cidade===c.id);
  const tab=$('boTab'),L=[];
  let pe='';
  tab.classList.toggle('plana',!est.agrupar);
  if(est.agrupar){
    let ord=C.filter(c=>na[c.id]||semRota(c));
    if(est.ordem==='acao'){const g=c=>!na[c.id]?2:na[c.id].some(r=>r.acao)?0:1;ord=ord.map((c,i)=>[c,i]).sort((a,b)=>g(a[0])-g(b[0])||a[1]-b[1]).map(x=>x[0])}
    ord.forEach(c=>{const R=na[c.id]||[],n=separa(R).prog.length;
      L.push([c.id,linhaResumo('grupo',c.nome,c.encerrado?'Dia encerrado':c.turno==='—'?'':c.turno,R,n<(total[c.id]||0)?total[c.id]:0)+linhaAviso(avisoCidade(c))+linhas(R,est.ordem,true)])});
  }else if(lista.length)L.push(['*',linhas(lista,est.ordem,false)]);
  if(!L.length)L.push(['vazio',`<tr class="vazio"><td colspan="7">${semNada(car)}</td></tr>`]);
  if(temTotal(na,total,est.agrupar))pe=linhaResumo('total',temFiltro()?'Total do filtro':'Total geral','',lista,0);
  Telas.corpos(tab,L);poe($('boPe'),pe);tab.classList.toggle('sem-pe',!!lista.length&&!pe);
  contagem(lista);cabecalho(car);
}
function semNada(car){
  const naCidade=TC.podeFuncao('cidades');   // só indica a tela da cidade a quem pode abrir
  const den='<button type="button" class="botao-texto" data-denovo>Tentar de novo</button>';
  if(car.length&&!DD.rotas.length)return'<p>Carregando as rotas…</p>';
  if(DD.cidades.length&&DD.cidades.every(c=>c.indisponivel))return'<h2>Dados indisponíveis no momento</h2><p>As rotas de hoje não puderam ser carregadas. Confira a internet do aparelho.</p>'+den;
  if(!temFiltro())return'<h2>Nenhuma rota no turno de agora</h2>'+(naCidade?'<p>As rotas dos outros turnos e dos outros dias ficam na tela de cada cidade.</p>':'<p>Esta tela mostra só o turno de agora de cada cidade.</p>');
  const q=est.busca.trim(),P=[],nome=(DD.cidades.find(c=>c.id===est.cidade)||{}).nome;
  if(q)P.push('busca por "'+e(q)+'"');if(est.cidade)P.push('cidade '+e(nome));if(est.sit)P.push('situação '+SIT_PLURAL[est.sit].toLowerCase());if(est.turno)P.push('turno '+e(est.turno));
  return`<h2>Nenhuma rota com esses filtros</h2><p>Você pediu: ${P.join(', ')}.</p><p>A lista traz só as rotas do turno de agora de cada cidade.${naCidade?' As de outros turnos ficam na tela da cidade.':''}</p><button type="button" class="botao-texto" data-limpar>Limpar filtros</button>`;
}
function contagem(lista){
  const n=Telas.conta(lista);if(temFiltro())n.de=separa(DD.rotas).prog.length;
  poe($('boCont'),Telas.contagem(n));
  $('boLimpar').hidden=!temFiltro()||!lista.length;
  const nf=(est.cidade?1:0)+(est.sit?1:0)+(est.turno?1:0);
  $('boNF').textContent=nf||'';$('boAbre').setAttribute('aria-label',nf?'Filtros, '+nf+plural(nf,' ligado',' ligados'):'Filtros');
}
function cabecalho(car){
  const[k,dir]=est.ordem.split(':');
  $('boTab').tHead.querySelectorAll('th[data-ordem]').forEach(th=>{if(th.dataset.ordem===k)th.setAttribute('aria-sort',dir==='desc'?'descending':dir==='asc'?'ascending':'other');else th.removeAttribute('aria-sort')});
  const C=DD.cidades,n=C.length;
  $('boSub').textContent=car.length?`Carregando ${car.length} de ${n} ${plural(n,'cidade','cidades')}…`:'Turno de agora, '+n+plural(n,' cidade',' cidades');
  $('boDia').textContent=Telas.diaDosDados();
  const novo=C.filter(c=>c.at&&!c.encerrado).sort((a,b)=>a.atr-b.atr)[0];
  poe($('boHora'),novo?`Atualizado às <b>${e(novo.at)}</b>`:'');
  const bt=c=>`<button type="button" class="botao-texto" data-cidade="${e(c.id)}">${e(c.nome)}</button>`,A=C.filter(c=>c.semDadosHaMin).map(c=>bt(c)+' sem dados novos desde '+e(c.at)),I=C.filter(c=>c.indisponivel);
  if(I.length&&I.length<n)A.push(I.map(bt).join(', ')+' sem dados de hoje');
  poe($('boAvisos'),A.join(' · '));
}
return{desenha,dados,puras:{corBarra,ordena,filtra,resumo,linhaRota,separa,linhas,temTotal}};
})();
