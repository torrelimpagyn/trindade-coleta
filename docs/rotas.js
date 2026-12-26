/* Tela "Todas as rotas" (index.html?v=rotas): as rotas do turno de agora de todas as cidades do acesso, numa lista só.
   Este arquivo só define a tela. Os dados e as regras são os do index.html (HD, HE, HP, resumoCid, fatosTurno, tardeDe, ritmoDe,
   garDe, fimExp, veicS): nada é recalculado de outro jeito aqui. Quem baixa e quem troca de tela é o index.html. */
window.TelaRotas=(()=>{
'use strict';
const SIT={execucao:'Em execução',finalizada:'Finalizada',incompleta:'Incompleta',aguardando:'Aguardando'};
const SIT_PLURAL={acao:'Precisam de ação',execucao:'Em execução',finalizada:'Finalizadas',incompleta:'Incompletas',aguardando:'Aguardando'};
const SITU={ex:'execucao',fi:'finalizada',in:'incompleta',ag:'aguardando'};
const e=t=>String(t==null?'':t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const plural=(n,um,muitos)=>n===1?um:muitos,nRotas=n=>n+plural(n,' rota',' rotas');
const dur=m=>{m=Math.round(m);return m<60?m+' min':Math.floor(m/60)+'h'+String(m%60).padStart(2,'0')};
const vel=v=>v==null?'':v.toFixed(1).replace('.',',');

/* ---------- dados: uma lista de cidades e uma de rotas ---------- */
function dados(){
  const cidades=[],rotas=[];
  CIDADES.forEach((c,i)=>{
    const d=HD.get(c.s);
    if(!d){cidades.push({id:c.s,nome:c.n,turno:'',nRotas:0,carregando:HP.has(c.s),indisponivel:!HP.has(c.s)});return}
    const D0=D,C0=CX,V0=DIA;   // as regras leem a cidade aberta: troca, calcula e devolve, como em resumoCid
    try{
      const r=resumoCid(c,d);D=d;CX=c;DIA=null;
      const f=fatosTurno(r.t),velho=f.vivo&&f.atr>PARADO,T=tardeDe(f,PARADO),R=ritmoDe(f,PARADO),G=garDe(f,PARADO);
      const doTurno=f.rotas.map(x=>{
        const s=x.o,ag=x.k==='ag',prev=f.vivo&&x.k==='ex'&&x.p<META,tarde=T.includes(x),semP=R.includes(x);
        return{cidade:c.s,cidadeNome:c.n,ordemCid:i,rota:x.s,turno:r.tn,turnoK:r.t,situacao:SITU[x.k],
          caminhoes:veicS(s),pct:ag?null:x.p,vel:ag||!s.vel?null:Math.round(s.vel*10)/10,
          previsao:prev&&x.etaTxt?x.etaTxt:null,eta:prev?x.eta:null,passaMin:tarde?x.eta-x.fim:0,semPrevisao:semP,
          fechou:x.k==='fi'||x.k==='in'?(s.uset||s.fim_gps||null):null,acao:tarde||semP||G.includes(x)};
      });
      cidades.push({id:c.s,nome:c.n,turno:r.tn,nRotas:doTurno.length,at:/^\d\d:\d\d$/.test(d.at)?d.at:null,atr:f.atr,
        semDadosHaMin:velho?f.atr:0,encerrado:!f.vivo,falhou:HE.has(c.s)});
      rotas.push(...doTurno);
    }catch(x){cidades.push({id:c.s,nome:c.n,turno:'',nRotas:0,indisponivel:true})}
    finally{D=D0;CX=C0;DIA=V0}
  });
  return{cidades,rotas};
}

/* ---------- ordem, filtro e médias ---------- */
const numero=(a,b)=>String(a.rota).localeCompare(String(b.rota),'pt-BR',{numeric:true});
const desempate=(a,b)=>(a.ordemCid-b.ordemCid)||numero(a,b);
const peso=r=>r.acao?(r.passaMin>0?0:r.semPrevisao?1:2):{execucao:3,incompleta:4,finalizada:5,aguardando:6}[r.situacao];
function porAcao(a,b){
  const pa=peso(a),d=pa-peso(b);if(d)return d;
  if(pa===0&&b.passaMin!==a.passaMin)return b.passaMin-a.passaMin;
  if(a.pct!=null&&b.pct!=null&&a.pct!==b.pct)return a.pct-b.pct;
  return desempate(a,b);
}
function ordena(lista,ordem){
  if(ordem==='acao')return lista.slice().sort(porAcao);
  const[k,s]=ordem.split(':'),dir=s==='desc'?-1:1;
  if(k==='rota')return lista.slice().sort((a,b)=>numero(a,b)||desempate(a,b));
  const val=r=>k==='pct'?r.pct:k==='vel'?r.vel:r.semPrevisao?(dir<0?1e6:null):r.eta;   // previsão em minutos do turno: 01:30 do dia seguinte vem depois de 23:00; sem previsão é o pior caso
  return lista.slice().sort((a,b)=>{const x=val(a),y=val(b);return x==null&&y==null?desempate(a,b):x==null?1:y==null?-1:dir*(x-y)||desempate(a,b)});
}
function filtra(rotas,f){
  const q=f.busca.replace(/\s+/g,'').toUpperCase();
  return rotas.filter(r=>(!q||String(r.rota).toUpperCase().includes(q))&&(!f.cidade||r.cidade===f.cidade)&&(!f.turno||r.turno===f.turno)
    &&(!f.sit||(f.sit==='acao'?r.acao:r.situacao===f.sit)));
}
function resumo(lista){
  const P=lista.filter(r=>r.pct!=null),V=lista.filter(r=>r.vel!=null),soma=(L,k)=>L.reduce((t,r)=>t+r[k],0);
  return{n:lista.length,media:P.length?Math.round(soma(P,'pct')/P.length):null,vel:V.length?Math.round(soma(V,'vel')/V.length*10)/10:null,meta:P.filter(r=>r.pct>=95).length};
}

/* ---------- linhas da tabela ---------- */
/* Posição do amarelo e do verde dentro da barra. Até 85% a barra revela a escala vermelho, amarelo, verde; de 85% a 95% o verde ocupa cada vez mais; na meta de 95% ela fica toda verde. */
function corBarra(p){
  if(!(p>0)||p>=95)return'';
  const k=p<=85?1:(95-p)/10;
  return';--a:'+(5800*k/p).toFixed(1)+'%;--g:'+(9500*k/p).toFixed(1)+'%';
}
function celBarra(pct){
  const p=pct==null?0:Math.max(0,Math.min(100,pct));
  return`<td class="c-col"><div class="col"><span class="barra" aria-hidden="true"><i${p>=95?' data-n="meta"':''} style="width:${p}%${corBarra(p)}"></i></span><span class="num">${pct==null?'':pct+'%'}</span></div></td>`;
}
const PULSO='<i class="pulso" aria-hidden="true"></i>';
function observacao(r){
  if(r.passaMin>0)return{tom:'ruim',html:PULSO+'passa '+dur(r.passaMin)+'<span class="w-l"> do expediente</span>',txt:'passa '+dur(r.passaMin)+' do expediente'};
  if(r.semPrevisao)return{tom:'ruim',html:PULSO+'ritmo baixo<span class="w-s">, sem previsão</span>',txt:'ritmo baixo, sem previsão'};
  if(r.acao)return{tom:'atencao',html:PULSO+'ainda na garagem',txt:'ainda na garagem'};
  return{tom:'',html:'',txt:''};
}
function linhaRota(r,agrupada){
  const todos=r.caminhoes.join(', '),varios=r.caminhoes.length>1&&todos.length>10;   // a coluna é estreita: a lista comprida vira o primeiro e quantos faltam
  const o=observacao(r),rua=r.situacao==='execucao';
  const sit=SIT[r.situacao]+(r.fechou?` <span class="hora"><span class="as">às </span>${e(r.fechou)}</span>`:'');
  const prev=r.semPrevisao?'<span class="w-l">sem previsão</span><span class="w-m">sem previsão</span>':e(r.previsao||'');
  const rotulo='Rota '+r.rota+', '+r.cidadeNome+', '+SIT[r.situacao]+(r.pct!=null?', '+r.pct+'% coletado':'')+(o.txt?', '+o.txt:'');
  return`<tr class="rota s-${r.situacao}"><th scope="row" class="c-rota"><a href="index.html?c=${e(r.cidade)}" data-c="${e(r.cidade)}" data-t="${e(r.turnoK)}" data-r="${e(r.rota)}" aria-label="${e(rotulo)}"${varios?` title="Caminhões: ${e(todos)}"`:''}>${e(r.rota)}</a>${agrupada?'':`<span class="cid">${e(r.cidadeNome)}</span>`}</th>`
    +`<td class="c-sit"><span class="sit" data-cid="${e(r.cidadeNome)}">${sit}</span>${o.html?`<span class="obs-m ${o.tom}">${o.html}</span>`:''}</td>`
    +celBarra(r.pct)
    +`<td class="c-vel">${r.vel==null?(rua?'–':''):vel(r.vel)}</td><td class="c-prev${r.semPrevisao||r.passaMin>0?' ruim':''}">${prev}</td>`
    +`<td class="c-obs${o.tom?' '+o.tom:''}">${o.html}</td><td class="c-cam">${e(varios?r.caminhoes[0]+' +'+(r.caminhoes.length-1):todos)}</td></tr>`;
}
/* Só no celular: faixa de uma linha com o nome da cidade, que fica presa abaixo do cabeçalho enquanto as rotas dela passam. */
const faixaCidade=(nome,turno,nota)=>`<tr class="cidade-fixa" aria-hidden="true"><td colspan="7"><span class="nome">${e(nome)}</span><span class="turno">${e(turno)}</span><span class="obs-m">${nota}</span></td></tr>`;
function linhaResumo(classe,nome,turno,lista,deQuantas){   // deQuantas: o filtro cortou a cidade; média de um pedaço engana, fica só a contagem
  const s=resumo(lista),nota=deQuantas?lista.length+' de '+nRotas(deQuantas):!s.n?'':s.media==null?'0 de '+s.n+plural(s.n,' saiu',' saíram'):s.meta+' de '+s.n+' na meta',seco=deQuantas||!s.n;
  return(classe==='grupo'?faixaCidade(nome,turno,nota):'')+`<tr class="${classe}${seco?' parcial':''}"><th scope="${classe==='grupo'?'rowgroup':'row'}" colspan="2" class="c-rota"><span class="linha"><span class="nome">${e(nome)}</span><span class="turno">${e(turno)}</span>${seco||turno==='Dia encerrado'?'':'<span class="media">média</span>'}<span class="obs-m">${nota}</span></span></th>`
    +(seco?'<td class="c-col"></td><td class="c-vel"></td>':celBarra(s.media)+`<td class="c-vel">${vel(s.vel)}</td>`)
    +`<td class="c-prev"></td><td class="c-obs">${nota}</td><td class="c-cam"></td></tr>`;
}
function avisoCidade(c){
  if(c.indisponivel)return'Os dados de hoje desta cidade não estão disponíveis agora.';
  if(!c.nRotas)return'Nenhuma rota no turno de agora.';
  if(c.semDadosHaMin)return`Sem dados novos desde ${e(c.at)}, há ${dur(c.semDadosHaMin)}. As previsões desta cidade são as desse horário.`;
  if(c.falhou&&c.at)return`Sem conexão: a última atualização não chegou. Dados das ${e(c.at)}.`;
  return'';
}
const linhaAviso=t=>t?`<tr class="aviso"><td colspan="7">${t}</td></tr>`:'';

/* ---------- a tela ---------- */
const SETA='<svg class="seta" viewBox="0 0 8 9" aria-hidden="true"><path d="M4 .5v7.5M1 5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const TRI='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3zM12 10v4M12 17h.01"/></svg>';
const MOLDE=`<header class="cab"><div><h1 id="boT">Todas as rotas</h1><p class="sub" id="boSub"></p></div><p class="data"><span id="boDia"></span><span id="boHora"></span></p></header>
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
<table id="boTab" aria-labelledby="boT"><colgroup><col class="c-rota"><col class="c-sit"><col class="c-col"><col class="c-vel"><col class="c-prev"><col class="c-obs"><col class="c-cam"></colgroup>
<thead><tr>
<th scope="col" class="c-rota" data-ordem="rota"><button type="button"><span>Rota<span class="so-plana"> e cidade</span></span>${SETA}</button></th>
<th scope="col" class="c-sit" data-ordem="acao"><button type="button">Situação${SETA}</button></th>
<th scope="col" class="c-col" data-ordem="pct"><div class="col"><span class="escala"><button type="button">Coletado${SETA}</button><span class="meta">meta 95%</span></span><span></span></div></th>
<th scope="col" class="c-vel" data-ordem="vel"><button type="button"><span><span class="w-l">Velocidade média (km/h)</span><span class="w-m">Velocidade média (km/h)</span><span class="w-s">km/h</span></span>${SETA}</button></th>
<th scope="col" class="c-prev" data-ordem="prev"><button type="button"><span><span class="w-l">Previsão de término</span><span class="w-m">Previsão de término</span><span class="w-s">Previsão</span></span>${SETA}</button></th>
<th scope="col" class="c-obs">Observação</th><th scope="col" class="c-cam">Caminhão</th>
</tr></thead><tfoot id="boPe"></tfoot></table>`;

const VAZIO={busca:'',cidade:'',sit:'',turno:''};
const est={...VAZIO,ordem:'acao',agrupar:true};
let raiz=null,DD={cidades:[],rotas:[]},relogio=0,rolagem=0;
const CORPOS=new Map();   // corpo da tabela de cada cidade ('*' na lista corrida): só é refeito quando o conteúdo muda
const $=i=>document.getElementById(i);
const temFiltro=()=>!!(est.busca.trim()||est.cidade||est.sit||est.turno);
function poe(el,html){if(el.__h!==html){el.__h=html;el.innerHTML=html}}   // não mexe no que não mudou: a leitura, o foco e a rolagem ficam no lugar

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
    const cid=ev.target.closest('[data-cidade]');if(cid){est.cidade=cid.dataset.cidade;reflete();pinta();return}
    const a=ev.target.closest('a[data-r]');if(!a||ev.ctrlKey||ev.metaKey||ev.shiftKey)return;
    ev.preventDefault();rolagem=scrollY;abrirDasRotas(a.dataset.c,a.dataset.t,a.dataset.r)});
  addEventListener('resize',medeCab);if(document.fonts&&document.fonts.ready)document.fonts.ready.then(medeCab);
}
function medeCab(){if(raiz&&!raiz.hidden)raiz.style.setProperty('--cab',$('boTab').tHead.offsetHeight+'px')}   // a faixa da cidade gruda logo abaixo do cabeçalho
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
  const T=[...new Set(DD.rotas.map(r=>r.turno))];
  if(est.turno&&!T.includes(est.turno)){if(DD.cidades.some(c=>c.carregando))T.push(est.turno);else est.turno=''}   // o turno escolhido acabou em todas as cidades
  poe($('boCidade'),op('Todas as cidades',DD.cidades.map(c=>[c.id,c.nome])));poe($('boTurno'),op('Todos os turnos',T.map(t=>[t,t])));
  document.title='Coleta · Todas as rotas';reflete();pinta();medeCab();
}
function corpos(L){   // L: [chave, html] na ordem da tela
  const tab=$('boTab'),pe=$('boPe'),fica=new Set(L.map(x=>x[0]));
  const a=document.activeElement,foco=a&&a.dataset&&a.dataset.r!=null&&tab.contains(a)?[a.dataset.c,a.dataset.r]:null;
  for(const[k,x]of CORPOS)if(!fica.has(k)){x.t.remove();CORPOS.delete(k)}
  let ant=null;
  L.forEach(([k,h])=>{
    let x=CORPOS.get(k);
    if(!x){x={t:document.createElement('tbody'),h:null};CORPOS.set(k,x);const t=x.t;t.classList.add('entra');setTimeout(()=>t.classList.remove('entra'),1400)}   // as barras enchem só quando a cidade aparece
    if(x.h!==h){x.h=h;x.t.innerHTML=h}
    const lugar=ant?ant.nextSibling:tab.tBodies[0]||pe;if(lugar!==x.t)tab.insertBefore(x.t,lugar);ant=x.t;
  });
  if(foco&&document.activeElement!==a){const n=[...tab.querySelectorAll('a[data-r]')].find(x=>x.dataset.c===foco[0]&&x.dataset.r===foco[1]);if(n)n.focus({preventScroll:true})}
}
function pinta(){
  const C=DD.cidades,total={};DD.rotas.forEach(r=>{total[r.cidade]=(total[r.cidade]||0)+1});
  const lista=filtra(DD.rotas,est),na={};lista.forEach(r=>{(na[r.cidade]=na[r.cidade]||[]).push(r)});
  const car=C.filter(c=>c.carregando),so=!est.busca.trim()&&!est.sit&&!est.turno,fora=!!C.length&&C.every(c=>c.indisponivel),semRota=c=>so&&!fora&&!c.carregando&&!c.nRotas&&(!est.cidade||est.cidade===c.id);
  const tab=$('boTab'),L=[];
  let pe='';
  tab.classList.toggle('plana',!est.agrupar);
  if(est.agrupar){
    let ord=C.filter(c=>na[c.id]||semRota(c));
    if(est.ordem==='acao'){const g=c=>!na[c.id]?2:na[c.id].some(r=>r.acao)?0:1;ord=ord.map((c,i)=>[c,i]).sort((a,b)=>g(a[0])-g(b[0])||a[1]-b[1]).map(x=>x[0])}
    ord.forEach(c=>{const R=na[c.id]||[];
      L.push([c.id,linhaResumo('grupo',c.nome,c.encerrado?'Dia encerrado':c.turno==='—'?'':c.turno,R,R.length<(total[c.id]||0)?total[c.id]:0)+linhaAviso(avisoCidade(c))+ordena(R,est.ordem).map(r=>linhaRota(r,true)).join('')])});
  }else if(lista.length)L.push(['*',ordena(lista,est.ordem).map(r=>linhaRota(r,false)).join('')]);
  if(!L.length)L.push(['vazio',`<tr class="vazio"><td colspan="7">${semNada(car)}</td></tr>`]);
  const ids=Object.keys(na),cortada=ids.some(id=>na[id].length<total[id]);
  if(lista.length&&!cortada&&!(est.agrupar&&ids.length===1))pe=linhaResumo('total',temFiltro()?'Total do filtro':'Total geral','',lista,0);   // o pé só soma cidades inteiras e não repete a linha de uma cidade só
  corpos(L);poe($('boPe'),pe);tab.classList.toggle('sem-pe',!!lista.length&&!pe);
  contagem(lista);cabecalho(car);
}
function semNada(car){
  const den='<button type="button" class="botao-texto" data-denovo>Tentar de novo</button>';
  if(car.length&&!DD.rotas.length)return'<p>Carregando as rotas…</p>';
  if(DD.cidades.length&&DD.cidades.every(c=>c.indisponivel))return'<h2>Dados indisponíveis no momento</h2><p>As rotas de hoje não puderam ser carregadas. Confira a internet do aparelho.</p>'+den;
  if(!temFiltro())return'<h2>Nenhuma rota no turno de agora</h2><p>As rotas dos outros turnos e dos outros dias ficam na tela de cada cidade.</p>';
  const q=est.busca.trim(),P=[],nome=(DD.cidades.find(c=>c.id===est.cidade)||{}).nome;
  if(q)P.push('busca por "'+e(q)+'"');if(est.cidade)P.push('cidade '+e(nome));if(est.sit)P.push('situação '+SIT_PLURAL[est.sit].toLowerCase());if(est.turno)P.push('turno '+e(est.turno));
  return`<h2>Nenhuma rota com esses filtros</h2><p>Você pediu: ${P.join(', ')}.</p><p>A lista traz só as rotas do turno de agora de cada cidade. As de outros turnos ficam na tela da cidade.</p><button type="button" class="botao-texto" data-limpar>Limpar filtros</button>`;
}
function contagem(lista){
  const n={execucao:0,finalizada:0,incompleta:0,aguardando:0};let acao=0;
  lista.forEach(r=>{n[r.situacao]++;if(r.acao)acao++});
  const item=(k,um,muitos)=>`<span data-r="${k}"${n[k]?'':' class="zero"'}><b>${n[k]}</b> ${plural(n[k],um,muitos)}</span>`;
  poe($('boCont'),(temFiltro()?`<span class="total"><b>${lista.length}</b> de ${nRotas(DD.rotas.length)}</span>`:`<span class="total"><b>${lista.length}</b> ${plural(lista.length,'rota','rotas')}</span>`)
    +(lista.length?item('execucao','em execução','em execução')+item('finalizada','finalizada','finalizadas')+item('incompleta','incompleta','incompletas')+item('aguardando','aguardando','aguardando')
    +`<span class="com-acao${acao?'':' zero'}">${TRI}<span><b>${acao}</b> ${plural(acao,'precisa de ação','precisam de ação')}</span></span>`:''));
  $('boLimpar').hidden=!temFiltro()||!lista.length;
  const nf=(est.cidade?1:0)+(est.sit?1:0)+(est.turno?1:0);
  $('boNF').textContent=nf||'';$('boAbre').setAttribute('aria-label',nf?'Filtros, '+nf+plural(nf,' ligado',' ligados'):'Filtros');
}
function cabecalho(car){
  const[k,dir]=est.ordem.split(':');
  $('boTab').tHead.querySelectorAll('th[data-ordem]').forEach(th=>{if(th.dataset.ordem===k)th.setAttribute('aria-sort',dir==='desc'?'descending':dir==='asc'?'ascending':'other');else th.removeAttribute('aria-sort')});
  const C=DD.cidades,n=C.length;
  $('boSub').textContent=car.length?`Carregando ${car.length} de ${n} ${plural(n,'cidade','cidades')}…`:'Turno de agora, '+n+plural(n,' cidade',' cidades');
  $('boDia').textContent=dataTxt(new Date());
  const novo=C.filter(c=>c.at&&!c.encerrado).sort((a,b)=>a.atr-b.atr)[0];
  poe($('boHora'),novo?`Atualizado às <b>${e(novo.at)}</b>`:'');
  const bt=c=>`<button type="button" class="botao-texto" data-cidade="${e(c.id)}">${e(c.nome)}</button>`,A=C.filter(c=>c.semDadosHaMin).map(c=>bt(c)+' sem dados novos desde '+e(c.at)),I=C.filter(c=>c.indisponivel);
  if(I.length&&I.length<n)A.push(I.map(bt).join(', ')+' sem dados de hoje');
  poe($('boAvisos'),A.join(' · '));
}
/* De volta da cidade: a lista reaparece no ponto em que a pessoa estava. */
function volta(){if(raiz&&!raiz.hidden)scrollTo({top:rolagem})}
return{desenha,volta,dados,puras:{corBarra,ordena,filtra,resumo,linhaRota}};
})();
