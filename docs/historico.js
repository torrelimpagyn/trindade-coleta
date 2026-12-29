/* Tela Histórico (index.html?v=hist&c=<cidade>&d=AAAA-MM-DD): o mês de uma cidade e, do dia escolhido, como cada rota fechou.
   Este arquivo só define a tela. O índice dos dias (HIDX, HIP), os dados de cada dia (carregaDia, diaNaMemoria) e as regras (stK, pg, janela,
   fimExp, fatosTurno, mediaMes, celulaDia) são os do index.html; a linha da rota, as médias e a troca do conteúdo são as de telas.js.
   A cidade e o dia ficam no endereço (DEST.c e DEST.d), e o mês é o do dia. A tela é sempre desenhada a partir deles: resposta que chega
   atrasada, de outra cidade ou de outro dia, só vai para a memória. */
window.TelaHistorico=(()=>{
'use strict';
const{esc:e,plural,barra,resumo,faixa,dur,vel,dataLonga,distancia,nomeRua,poe}=Telas;
const MES=['janeiro','fevereiro','março','abril','maio','junho','julho','agosto','setembro','outubro','novembro','dezembro'],SEM=['Domingo','Segunda','Terça','Quarta','Quinta','Sexta','Sábado'];
const dois=n=>String(n).padStart(2,'0'),curta=d=>d.slice(8,10)+'/'+d.slice(5,7),comSemana=d=>SEM[new Date(d+'T12:00Z').getUTCDay()]+', '+curta(d);
const dias=(n,resto)=>n+plural(n,' dia ',' dias ')+resto;
function mudaMes(ym,n){const k=ym.slice(0,4)*12+ +ym.slice(5)-1+n;return Math.floor(k/12)+'-'+dois(k%12+1)}

/* ---------- o índice: o que há em cada dia ---------- */
/* 'fechado' e 'parcial' têm dados; 'falha' é a leitura que não deu certo e será refeita; 'sem' é o dia sem coleta; 'nada', o que não está no índice. */
function tipoDia(v,dia,hoje){
  const o=v&&typeof v==='object'?v:{s:v},t=celulaDia(v,dia,hoje).tipo;
  return t==='dia'?(o.s==='parcial'?'parcial':'fechado'):dia<hoje&&(o.e||o.s==='erro')?'falha':t==='vazio'?'sem':t;
}
const temDado=(I,d,hoje)=>['fechado','parcial'].includes(tipoDia(I[d],d,hoje)),abre=(I,d,hoje)=>temDado(I,d,hoje)||tipoDia(I[d],d,hoje)==='falha';
const comDados=(I,hoje)=>Object.keys(I||{}).sort().filter(d=>temDado(I,d,hoje));
/* O dia e o mês da tela. Sem dia no endereço: ontem ou o último com dados. Dia que não abre: o último com dados daquele mês. Sem índice, vale o endereço. */
function escolhe(I,pedido,hoje){
  if(!I)return{mes:(pedido||hoje).slice(0,7),dia:pedido&&pedido<hoje?pedido:null};
  if(pedido&&abre(I,pedido,hoje))return{mes:pedido.slice(0,7),dia:pedido};
  const L=comDados(I,hoje),dia=(pedido?L.filter(d=>d.slice(0,7)===pedido.slice(0,7)):L).pop()||null;
  return{mes:(dia||pedido||hoje).slice(0,7),dia};
}
function doMes(I,mes,hoje){
  const L=comDados(I,hoje).filter(d=>d.slice(0,7)===mes&&(I[d].m!=null||I[d].nf)),m=mediaMes(I,mes,hoje);   // dia em que nenhuma rota saiu não conta como dia com coleta
  return{n:L.length,media:m==null?null:Math.round(m),meta:L.filter(d=>I[d].m>=95).length};
}
const primeiroMes=(I,hoje)=>(Object.keys(I||{}).sort().find(d=>abre(I,d,hoje))||hoje).slice(0,7);
const vizinho=(I,dia,passo,hoje)=>{const L=comDados(I,hoje);return(passo<0?L.filter(d=>d<dia).pop():L.find(d=>d>dia))||null};

/* ---------- o dia: as rotas, pelas regras do index.html ---------- */
const PESO={aguardando:0,incompleta:1,finalizada:2};
const ordem=(a,b)=>PESO[a.situacao]-PESO[b.situacao]||(a.situacao==='incompleta'?a.pct-b.pct:0)||String(a.rota).localeCompare(String(b.rota),'pt-BR',{numeric:true});
function fatosDia(c,d,dia){return comDia(c,d,dia,()=>{
  const parcial=/^\d\d:\d\d$/.test(d.at)?d.at:null,ruas=[];
  const turnos=turnosLista().map(t=>{
    const f=fatosTurno(t),nome=TLAB[t]||t,rotas=Telas.rotasDoTurno(c,{t,tn:nome},f).map((r,i)=>{
      const x=f.rotas[i],s=x.o,fim=x.termino&&x.termino.m,lim=fim==null?null:fimExp(s);
      if((s.nf||[]).length)ruas.push({rota:r.rota,ruas:s.nf.map(n=>({rua:nomeRua(n[0]),bairro:n[1]||'',metros:n[2]}))});
      else if(x.k==='ag'&&!parcial&&t!=='FP')ruas.push({rota:r.rota,inteira:true,metros:(s.lin||[]).reduce((a,l)=>a+compr(l[1]),0)*1000,ruas:[]});   // não saiu: a lista de ruas não vem, mas ela é a que mais falta
      return{...r,passou:lim!=null&&fim>lim?fim-lim:0};
    });
    return{k:t,nome,rotas:rotas.sort(ordem)};
  });
  const prog=turnos.filter(t=>t.k!=='FP').flatMap(t=>t.rotas),n=s=>prog.filter(r=>r.situacao===s).length;   // fora da programação não entra na média nem na contagem do dia
  return{parcial,nomeVel:Telas.nomeVel(d),turnos,ruas,rotas:prog.length,...(({media,meta})=>({media,meta}))(resumo(prog)),incompletas:n('incompleta'),naoSairam:n('aguardando'),
    peso:PESA()?d.S.reduce((a,s)=>a+(s.peso||0),0):0};
})}

/* ---------- desenho ---------- */
const SETA_MES=p=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${p}"/></svg>`;
const MOLDE=`<div id="hisVolta"></div><header class="cab"><div><h1 id="histT" tabindex="-1">Histórico</h1><p class="sub" id="hisNome" hidden></p></div></header>
<div class="duas"><section class="lado" aria-label="Calendário">
<div class="filtros simples" id="hisF"><select id="hisCid" aria-label="Cidade"></select></div>
<div class="mes"><button type="button" id="hisAnt" aria-label="Mês anterior">${SETA_MES('M15 5l-7 7 7 7')}</button><h2 id="hisMes" aria-live="polite"></h2><button type="button" id="hisSeg" aria-label="Mês seguinte">${SETA_MES('M9 5l7 7-7 7')}</button></div>
<div class="mes-frase" id="hisFrase"></div>
<div class="calendario" id="hisCal"><div class="cal-sem" aria-hidden="true"><span>dom</span><span>seg</span><span>ter</span><span>qua</span><span>qui</span><span>sex</span><span>sáb</span></div><ol class="cal-grade" id="hisDias"></ol></div>
</section><section class="fech" id="hisFech" aria-label="Dia escolhido"></section></div><p class="so-leitor" id="hisVoz" role="status"></p>`;
const linkDia=(c,d)=>e(enderecoDe({tela:'historico',c:c.s,d}));
function casa(c,I,dia,atual,hoje){
  const n=+dia.slice(8),nome=n+' de '+MES[dia.slice(5,7)-1],v=I&&I[dia],t=I?tipoDia(v,dia,hoje):'espera';
  const solto=x=>`<li class="dia"><span class="dia-c"><span class="dia-n">${n}</span>${x?`<span class="so-leitor">, ${x}</span>`:''}</span></li>`;
  if(t==='espera')return solto('');
  if(t==='hoje'&&typeof TEMC!=='undefined'&&!TEMC)return`<li class="dia"><span class="dia-c"><span class="dia-n">${n}</span><span class="dia-p">hoje</span></span></li>`;   // o login não tem a tela Cidades
  if(t==='hoje')return`<li class="dia"><a class="dia-c" data-foco="${dia}" href="${e(enderecoDe({tela:'cidade',c:c.s}))}" aria-label="Hoje, ${nome}. Abre a tela da cidade"><span class="dia-n">${n}</span><span class="dia-p">hoje</span></a></li>`;
  if(t==='futuro')return solto('ainda não chegou');
  if(t==='sem'||t==='nada')return solto('sem coleta registrada');
  const m=typeof v.m==='number'?v.m:null,falha=t==='falha',parcial=t==='parcial';   // no dia parcial vai a palavra: a média ainda não é a do dia fechado
  return`<li class="dia"><a class="dia-c" data-dia="${dia}" data-foco="${dia}"${dia===atual?' aria-current="date"':''} href="${linkDia(c,dia)}" aria-label="${nome}${falha?', a leitura falhou':(m==null?', sem média':', '+m+'% coletado')+(parcial?', dia parcial':'')}"><span class="dia-n">${n}</span>`
    +(falha?'<span class="dia-p atencao">falha</span>':(parcial?'<span class="dia-p parcial">parcial</span>':m==null?'':`<span class="dia-p${faixa(m)==='ruim'?' ruim':''}">${m}%</span>`)+(m==null?'':barra(m,{numero:false})))+'</a></li>';
}
function calendario(c,I,mes,atual,hoje){
  const[a,m]=mes.split('-').map(Number),um=new Date(Date.UTC(a,m-1,1)).getUTCDay(),total=new Date(Date.UTC(a,m,0)).getUTCDate(),fora='<li class="dia" aria-hidden="true"></li>';
  return fora.repeat(um)+Array.from({length:total},(_,i)=>casa(c,I,mes+'-'+dois(i+1),atual,hoje)).join('')+fora.repeat((7-(um+total)%7)%7);
}
const CABECA=vel=>`<caption class="so-leitor">Rotas do dia, com situação, coletado, ${vel.toLowerCase()} e hora em que terminou</caption>`+Telas.cabecaLista({ordena:false,vel,prev:'Término',prevCurta:'Término',obs:'Expediente'});
function linha(r,dia,parcial){
  return Telas.linhaRota(r,{agrupada:true,dia,termino:true,...(parcial?{}:{nomes:{aguardando:'Não saiu'}}),obs:r.passou?{tom:'ruim',txt:'passou '+dur(r.passou)+' do expediente',curto:'passou '+dur(r.passou)}:{}});   // a coluna já se chama Expediente
}
function grupo(t){
  const s=resumo(t.rotas),m=s.media;   // nome comprido ("Não programados") já ocupa a coluna: a palavra "média" sai do computador
  return`<tr class="grupo"><th scope="rowgroup" colspan="2" class="c-rota"><span class="linha"><span class="nome">${e(t.nome)}</span>${m==null?'':`${t.nome.length>10?'':'<span class="media">média</span>'}<span class="obs-m">média ${m}%</span>`}</span></th>`
    +(m==null?'<td class="c-col"></td>':Telas.celBarra(m))+`<td class="c-vel">${vel(s.vel)}</td><td class="c-prev"></td><td class="c-obs"></td><td class="c-cam"></td></tr>`;
}
function listaRuas(F,dia){
  const T=F.ruas.flatMap(r=>r.ruas),n=T.filter(r=>r.rua).length,i=F.ruas.filter(r=>r.inteira).length;   // trecho sem nome não é rua, e rota inteira não cabe na conta de ruas
  const quantas=[n?n+plural(n,' rua',' ruas'):T.length?T.length+plural(T.length,' trecho',' trechos'):'',i?i+plural(i,' rota inteira',' rotas inteiras'):''].filter(Boolean).join(' e ');
  return!quantas?'':`<li><details id="hisRuas-${dia}"><summary class="item"><span class="item-txt"><span class="item-nome">Ruas que ficaram sem coleta</span></span><span class="item-lado">${quantas}</span></summary><div class="ruas">`
    +F.ruas.map(g=>`<h3>Rota ${e(g.rota)}</h3>${g.inteira?`<p class="obs">Não saiu: a rota inteira ficou sem coleta${g.metros?', '+distancia(g.metros):''}.</p>`:`<ul>${g.ruas.map(r=>`<li><span>${e(r.rua||'Trecho sem nome')}${r.bairro?`<span class="bairro">${e(r.bairro)}</span>`:''}</span><span class="obs">${r.metros==null?'':distancia(r.metros)}</span></li>`).join('')}</ul>`}`).join('')+'</div></details></li>';
}
function vizinhos(c,I,dia,hoje){
  const v=(d,classe,qual)=>d?`<a class="${classe}" data-dia="${d}" data-viz data-foco="${classe}" href="${linkDia(c,d)}"><span class="so-leitor">Dia ${qual}: </span>${comSemana(d)}</a>`:'',h=I?v(vizinho(I,dia,-1,hoje),'ant','anterior')+v(vizinho(I,dia,1,hoje),'seg','seguinte'):'';
  return h&&`<nav class="vizinhos" aria-label="Dias vizinhos">${h}</nav>`;
}
const cabeca=(texto,lado)=>`<div class="secao-cab"><h2 id="hisDiaT" tabindex="-1">${e(texto)}</h2>${lado||''}</div>`;
const doTurno=t=>({M:'Turno da manhã',T:'Turno da tarde',N:'Turno da noite',X:'',OUTROS:''})[t.k]??(['Manhã','Tarde'].includes(t.nome)?'Turno da '+t.nome.toLowerCase():t.nome==='Não programados'?t.nome:'Turno '+t.nome);
const mediaDia=(F,mediaIdx)=>mediaIdx!=null&&F.media!=null&&Math.abs(mediaIdx-F.media)<=1?mediaIdx:F.media;   // a do calendário soma as frações de cada rota: aqui não pode sair um ponto diferente
function fechamento(F,dia,mediaIdx){
  const media=mediaDia(F,mediaIdx);
  const T=F.turnos.filter(t=>t.rotas.length),lado=[];
  if(T.length===1&&doTurno(T[0]))lado.push(e(doTurno(T[0])));
  if(F.parcial)lado.push(`<span class="atencao">parcial até ${e(F.parcial)}</span>`);
  const conta=(n,um,muitos)=>n?`<span data-r="incompleta"><b>${n}</b> ${plural(n,um,muitos)}</span>`:'';
  return cabeca(dataLonga(dia),lado.length?`<p class="sub">${lado.join(', ')}</p>`:'')
    +(!T.length?'<div class="vazio"><p id="hisRes">Nenhuma rota neste dia.</p></div>'
      :'<div id="hisRes">'+(media==null?'':`<div class="media-dia"><span class="rot">média</span>${barra(media)}</div>`)
      +'<p class="contagem">'+(F.rotas?`<span class="total">${F.meta} de ${F.rotas} na meta</span>`:'')+conta(F.incompletas,'incompleta','incompletas')
      +(F.parcial?(F.naoSairam?`<span data-r="aguardando"><b>${F.naoSairam}</b> aguardando</span>`:''):conta(F.naoSairam,'não saiu','não saíram'))+(F.peso?`<span class="peso"><b>${tn(F.peso)}</b></span>`:'')+'</p></div>'
      +`<table class="sem-pe" id="hisTab"${F.parcial?' data-parcial':''}>${CABECA(F.nomeVel)}${T.map(t=>'<tbody>'+(T.length>1?grupo(t):'')+t.rotas.map(r=>linha(r,dia,F.parcial)).join('')+'</tbody>').join('')}</table>`   // com um turno só, a média dele já é a do dia, logo acima
      +`<ul class="lista depois">${listaRuas(F,dia)}<li><button type="button" class="item" id="hisRel"><span class="item-txt"><span class="item-nome">Relatório do fechamento</span></span></button></li></ul>`);
}

/* ---------- a tela ---------- */
let raiz=null,aqui={c:null,dia:null,mes:''},falhou='',aberto='',pulo=null;   // aqui: o que está desenhado; falhou: o dia que não abriu (só tenta de novo quando a pessoa pede ou volta a ele); pulo: o toque que trocou o dia
const $=i=>document.getElementById(i);
const vale=(c,dia)=>DEST.tela==='historico'&&aqui.c===c&&aqui.dia===dia;
function monta(){
  raiz=$('hist');raiz.innerHTML=MOLDE;raiz.classList.add('q-bo--cheia');   // mês sem dado: a folha continua até a barra de baixo
  $('hisCid').innerHTML=CIDADES.map(c=>`<option value="${e(c.s)}">${e(c.n)}</option>`).join('');
  if(CIDADES.length<2){$('hisF').hidden=true;$('hisNome').hidden=false;$('hisNome').textContent=CIDADES.map(c=>c.n).join('')}
  $('hisCid').addEventListener('change',x=>ir({tela:'historico',c:x.target.value,d:DEST.d}));   // a cidade nova fica no mesmo dia, se tiver, ou no mesmo mês
  $('hisAnt').addEventListener('click',()=>trocaMes(-1));$('hisSeg').addEventListener('click',()=>trocaMes(1));
}
function trocaMes(n){
  if($(n<0?'hisAnt':'hisSeg').getAttribute('aria-disabled')==='true')return;
  const mes=mudaMes(aqui.mes,n),hoje=hojeOp();
  ir({tela:'historico',c:aqui.c.s,d:comDados(HIDX.get(aqui.c.s),hoje).filter(d=>d.slice(0,7)===mes).pop()||mes+'-01'});   // mês sem nenhum dia com dados: o dia 1 só guarda o mês no endereço
}
function doDia(c,I,dia,hoje){   // [o que mostrar, o que o leitor de tela anuncia, 1 = o dia aberto ou 2 = o recado; sem número, ainda baixando]
  const k=c.s+' '+dia,titulo=dataLonga(dia),viz=vizinhos(c,I,dia,hoje),recado=(t,mais)=>cabeca(titulo)+`<div class="vazio"><p id="hisRes">${t}</p>${mais||''}</div>`+viz;
  if(aberto!==k){aberto=k;falhou=''}
  if(I&&tipoDia(I[dia],dia,hoje)==='falha'){const t='A leitura da INLOG falhou neste dia. Será refeita.';return[recado(t),titulo+'. '+t,2]}
  const erro=()=>[recado('Não foi possível abrir este dia.','<button type="button" class="botao claro" data-dedia>Tentar de novo</button>'),titulo+'. Não foi possível abrir este dia.',2];
  if(falhou===k)return erro();
  const d=diaNaMemoria(c,dia);
  carregaDia(c,dia).then(x=>{if(x!==d&&vale(c,dia))desenha()},()=>{if(!d&&vale(c,dia)){falhou=k;desenha()}});   // da memória, se chegou há pouco; senão baixa, sem tirar da tela o que já está aberto
  if(!d)return[cabeca('Carregando '+curta(dia)+'.'),'Carregando '+curta(dia)+'.'];
  let F;try{F=fatosDia(c,d,dia)}catch(x){return erro()}
  const idx=I&&I[dia]&&tipoDia(I[dia],dia,hoje)==='fechado'?I[dia].m:null,media=mediaDia(F,idx);
  return[fechamento(F,dia,idx)+viz,titulo+(media==null?'':', média de '+media+'%')+', '+F.meta+' de '+F.rotas+' na meta.',1];
}
function desenha(){
  if(!raiz)monta();
  const c=CIDADES.find(x=>x.s===DEST.c)||CX,hoje=hojeOp(),J=HIDX.get(c.s),I=J||null,espera=!I&&(J===undefined||HIP.has(c.s)),{mes,dia}=escolhe(I,DEST.d,hoje);
  aqui={c,dia,mes};
  const v=voltaInfo(),cid=v&&/[?&]c=(?!todas(&|$))/.test(v.href)&&!/[?&]r=/.test(v.href);   // aberta a partir de uma cidade: a setinha volta para ela
  poe($('hisVolta'),cid?`<a class="voltar" data-volta href="${e(v.href)}">${e(v.texto)}</a>`:'');
  $('hisCid').value=c.s;
  const nome=MES[mes.slice(5)-1],titulo=nome[0].toUpperCase()+nome.slice(1)+' de '+mes.slice(0,4);if($('hisMes').textContent!==titulo)$('hisMes').textContent=titulo;
  $('hisAnt').setAttribute('aria-disabled',String(!I||mes<=primeiroMes(I,hoje)));$('hisSeg').setAttribute('aria-disabled',String(!I||mes>=hoje.slice(0,7)));
  const M=I&&doMes(I,mes,hoje),atual=mes===hoje.slice(0,7),frase=espera?'Carregando os dias…':!I?'O calendário desta cidade não pôde ser carregado.':M.n?dias(M.n,'com coleta')+(M.media==null?'':', média de '+M.media+'%, '+dias(M.meta,'na meta'))+'.'
    :!comDados(I,hoje).length?'Ainda não há dias guardados nesta cidade.':atual?'Ainda não há dia fechado neste mês.':'Não há dados guardados neste mês.';
  poe($('hisFrase'),`<p>${frase}</p>`+(I||espera?'':'<button type="button" class="botao claro" data-denovo>Tentar de novo</button>'));
  const cal=espera||I&&(M.n||atual||Object.keys(I).some(d=>d.slice(0,7)===mes&&abre(I,d,hoje)));
  $('hisCal').hidden=!cal;$('hisCal').classList.toggle('espera',espera);poe($('hisDias'),cal?calendario(c,I,mes,dia,hoje):'');
  if(I&&cal)Telas.entra($('hisCal'));
  const fe=$('hisFech'),[h,voz,pronto]=dia?doDia(c,I,dia,hoje):espera?[cabeca('Carregando…'),'']:['',''];
  fe.hidden=!h;if(h&&!pronto&&fe.offsetHeight)fe.style.minHeight=fe.offsetHeight+'px';   // enquanto o dia novo não chega, a página não encolhe
  poe(fe,h);if(pronto===1)Telas.entra(fe);if(pronto||!h)fe.style.minHeight='';
  if($('hisVoz').textContent!==voz)$('hisVoz').textContent=voz;
  if(pulo){if(pulo.dia===dia)leva(pulo);if(pronto||pulo.dia!==dia)pulo=null}
}
/* Depois do toque num dia. Nos dias vizinhos, no pé, a tela volta ao título; no calendário do celular, sobe só o que falta para o resumo do dia aparecer. */
function leva(p){
  const t=$('hisDiaT');if(!t)return;
  if(p.titulo){t.focus({preventScroll:true});if(t.getBoundingClientRect().top<0)t.scrollIntoView();return}
  const dia=raiz.querySelector('#hisDias a[aria-current]'),r=$('hisRes')||t,falta=r.getBoundingClientRect().bottom-(innerHeight-78);
  if(innerWidth<1000&&falta>0)scrollBy(0,Math.min(falta,dia?Math.max(0,dia.getBoundingClientRect().top-8):falta));
}
const area=document.getElementById('hist');
area.addEventListener('click',x=>{
  if(x.target.closest('[data-denovo]')){carregar();return}
  if(x.target.closest('[data-dedia]')){falhou='';pulo={dia:aqui.dia,titulo:true};desenha();return}
  const rel=x.target.closest('#hisRel');
  if(rel){const{c,dia}=aqui,d=diaNaMemoria(c,dia);(d?abreRelatorio(d,c):Promise.resolve(false)).then(ok=>{if(!ok&&vale(c,dia)&&!$('rel'))Telas.avisar('Não foi possível abrir o relatório. Tente de novo.')});return}
  const a=x.target.closest('a[data-dia]');if(!a||x.button||x.ctrlKey||x.metaKey||x.shiftKey||x.altKey)return;
  if(a.dataset.dia===aqui.dia){x.preventDefault();pulo=null;leva({dia:aqui.dia});return}   // o dia que já está aberto: não baixa de novo nem volta ao alto
  pulo={dia:a.dataset.dia,titulo:a.dataset.viz!=null};   // quem troca o endereço é o index.html
});
['wheel','touchmove'].forEach(t=>area.addEventListener(t,()=>{if(pulo&&!pulo.titulo)pulo=null},{passive:true}));   // a pessoa rolou enquanto o dia baixava: a rolagem é dela
return{desenha,puras:{tipoDia,escolhe,doMes,primeiroMes,vizinho,mudaMes,fatosDia,casa,calendario,fechamento,doTurno}};
})();
