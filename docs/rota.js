/* O painel da tela da rota (index.html?c=<cidade>&r=<rota>&d=<dia>) e o do percurso de um caminhão: o que fica ao lado do mapa no computador e em "Ver detalhes" no celular.
   Quem abre a folha, desenha o mapa e cuida do percurso com a hora é o index.html (openMap e openTruck), que chama TelaRota com os fatos já tirados:
   painel(o)    s = a rota nos dados; f = fatosTurno do turno dela; r = a rota dentro de f.rotas; i = infoRota; velho = cidade sem dados novos; barra = a barra e a linha "agora" do alto da folha
                no celular; frase = {t,s,r} de fraseRota; percursos = [[caminhão,h1,h2,pontos,horas]]; caminhoes = quem aparece neles; trechos = rotaGps(s); vivos = caminhões com posição de agora;
                pos = [lat,lon] do caminhão ao vivo (ou null); naRegua(hora) = o minuto daquela hora na régua do percurso, ou null quando ela cai fora dele.
   caminhao(o)  t = o caminhão de caminhoes(); nome do turno; velho; barra; frase = texto; eventos = eventosRota; pos e hora da posição de agora; legenda = a lista "No mapa".
   Escrevem em #shS (subtítulo), #shR (resumo), #shG (vazio: os botões ficam em #shF) e #shF (detalhes). Em #shF há sempre <div id="shCc" class="q-mp-slot">, onde entram as camadas do mapa no celular.
   Cada hora que cai dentro do percurso é um button[data-h]: tocar leva o caminhão até lá no mapa, e #shE marca a mais recente enquanto a régua anda. button[data-t] abre o percurso daquele caminhão.
   As contas são as do index.html (stK, pg, fimExp, apoio, atS, entS, pesosAterro, rotaGps...): nada é recalculado aqui. */
window.TelaRota=(()=>{
'use strict';
const{esc:e,dur,vel,velRota,plural:pl,barra:barraT,sit,PULSO,SITU,dataLonga,distancia:metros,nomeRua,link}=Telas;
const RUAS=8;   // quantas ruas aparecem antes de "Ver as outras"

/* ---------- textos e linhas ---------- */
const hh=t=>(/\d\d:\d\d/.exec(t||'')||[''])[0];
const semp=n=>(n%6?'às ':'aos ')+(SEMD[n]||['',''])[1];   // 0 = domingo e 6 = sábado
const hora1=(t,gps)=>(gps?'<small class="rt-gps" title="Hora tirada do rastreio do caminhão">GPS</small> ':'')+`<span class="rt-h">${e(hh(t)||t)}</span>`;
// Uma linha tocável quando m (o minuto na régua) existe; se não, só leitura. foco: nome fixo, para o foco voltar à mesma linha quando o painel se refaz.
const linha=(miolo,m,foco,cl='',depois='')=>`<li>${m!=null?`<button type="button" class="rt-l${cl}" data-h="${m}" data-foco="${e(foco)}" title="Mostrar no mapa onde o caminhão estava">${miolo}</button>`:`<div class="rt-l${cl}">${miolo}</div>`}${depois}</li>`;
const par=(rot,val,tom)=>`<span class="rt-r">${rot}</span><span class="rt-v${tom?' '+tom:''}">${val}</span>`;
const lista=L=>L.length?`<ul class="rt-lin">${L.join('')}</ul>`:'';
const secao=(tit,lado,miolo)=>`<section class="secao"><div class="secao-cab"><h2>${tit}</h2>${lado?`<span class="rt-lado">${lado}</span>`:''}</div>${miolo}</section>`;
const nada=t=>`<p class="rt-nada">${t}</p>`;
const ficha=L=>L.length?`<dl class="ficha">${L.map(([a,b,tom])=>`<div><dt>${a}</dt><dd${tom?` class="${tom}"`:''}>${b}</dd></div>`).join('')}</dl>`:'';
const abre=(id,tit,miolo)=>`<details class="secao" id="${id}"><summary class="secao-cab"><h2>${tit}</h2></summary>${miolo}</details>`;
const coletado=(rot,p)=>`<p class="rt-col"><span>${rot}</span><span>meta ${META}%</span></p>${barraT(p)}`;
const gps=L=>L.map(([v,p])=>`<a class="botao claro" target="_blank" rel="noopener" href="${rotaAte(p)}">Abrir GPS até o caminhão${v?' '+e(v):''}</a>`).join('');
const diaTxt=()=>dataLonga(D.dia),fechado=()=>!aoVivo();
const sub=t=>`<span class="rt-cid">${e(CX.n)}, </span>${t}${fechado()?`<span class="rt-dia">, ${e(D.dia.split('-').reverse().join('/'))}</span>`:''}<span class="rt-data">${e(diaTxt())}<br>${fechado()?'Dia encerrado':'Atualizado às <b>'+e(D.at)+'</b>'}</span>`;
const pe=()=>fechado()?'':`<p class="rt-pe">${e(diaTxt())}. Atualizado às ${e(D.at)}.</p>`;

/* Troca só o que mudou. O index também escreve nestas caixas (recado de "Carregando", camadas que vão e voltam): se o conteúdo não é mais o que este arquivo pôs, escreve de novo. */
const POSTO=new WeakMap();
function poe(id,h){const el=gi(id);if(POSTO.get(el)!==el.firstChild)el.__h=null;Telas.poe(el,h);POSTO.set(el,el.firstChild)}
function escreve(S,R,F){gi('shT').dataset.cid=CX.n;poe('shS',S);poe('shR',R);poe('shG','');poe('shF',F)}

/* ---------- a rota ---------- */

function resumo({s,f,r,i,velho,barra,frase}){
  const k=i.k,fim=r.termino?r.termino.h:'';
  const obs=i.tarde?['ruim','passa '+dur(r.eta-r.fim)+' do expediente']:i.semp?['ruim','ritmo baixo, sem previsão']:i.presa?['atencao','ainda na garagem']:null,nc=s.nc&&i.p<META&&Math.round(s.pr??s.pct)>=META?`<span class="atencao">INLOG marca ${nf(s.pr??s.pct)}%, o rastreio não confirma</span>`:'';
  const avisos=(!DIA&&HE.has(CX.s)?`<p class="aviso rt-falha" role="status">Não foi possível atualizar. Mostrando os dados das ${e(D.at)}. <button type="button" class="botao-texto" data-denovo>Tentar de novo</button></p>`:'')
    +(velho?`<p class="aviso rt-pc">Sem dados novos desde ${e(f.at)}, há ${dur(f.atr)}.${k==='ex'&&r.etaTxt?' A previsão é a desse horário.':''}</p>`:'');
  return barra+`<p class="q-mp-fr${frase.r?' q-mp-fr--r':''}">${e(frase.t)}</p><div class="rt-topo"><p class="rt-sit">${sit(SITU[k],fim,naoSaiu(k)&&'Não saiu')}${obs?`<span class="${obs[0]}">${PULSO}${obs[1]}</span>`:''}${nc}</p>${k==='ag'&&!obs?nada(e(frase.t)):''}${coletado('Coletado',k==='ag'?null:i.p)}</div>`+avisos;
}
function andamento({s,f,r,i}){   // os três números que decidem se falta mandar apoio
  const k=i.k,L=[],fe=fimExp(s),V=k==='ag'?'':vel(velRota(s));
  if(V)L.push([Telas.nomeVel(D),V+' km/h']);
  if(f.vivo&&k==='ex'&&i.p<META){if(i.semp)L.push(['Previsão de término','sem previsão','ruim']);else if(r.etaTxt)L.push(['Previsão de término',e(r.etaTxt),i.tarde?'ruim':''])}
  else if(r.termino)L.push(['Término',r.termino.h]);
  if(fe!=null)L.push(['Fim do expediente',hora(fe)]);
  if(k==='ag'&&r.cm&&r.cm[0])L.push(['Costuma terminar '+semp(f.dsem),e(r.cm[0])]);
  return ficha(L);
}
function quem({s,f,i,caminhoes:VS,vivos:VV,pos,naRegua}){
  const k=i.k,ap=k==='ag'?[]:apoio(s),P=i.ve.filter(v=>!ap.some(x=>x.v===v)),L=[linha(par(P.length>1?'Caminhões':'Caminhão',P.length?e(listaE(P)):'a definir'))];
  ap.forEach(x=>L.push(linha(par('Apoio',`Caminhão ${e(x.v)}, ${x.ativo?`no setor desde <span class="rt-h">${hora(x.a)}</span>`:`das <span class="rt-h">${hora(x.a)}</span> às ${hora(x.b)}`}`),naRegua(hora(x.a)),'apoio '+x.v)));
  if(k!=='ag'&&!ap.length)L.push(linha(par('Apoio',f.vivo&&k==='ex'?'Sem apoio até agora':'Sem apoio')));
  const A=VV.length>1?VV.map(x=>[nv(x[0]),[x[1],x[2]],x[3]]):VV.length?[['',[VV[0][1],VV[0][2]],VV[0][3]]]:pos?[['',pos,s.ult]]:[];
  const pc=VS.map(v=>`<button type="button" class="botao-texto" data-t="${e(v)}" data-foco="cam ${e(v)}">Percurso do caminhão ${e(v)}</button>`).join('');
  return secao('Caminhão e apoio','',lista(L)+(A.length||pc?`<div class="rt-acoes">${gps(A)}${A.length?`<p class="rt-nada">${A.length>1?A.map(x=>'Caminhão '+e(x[0])+' às '+e(hh(x[2]))).join(', '):'Posição das '+e(hh(A[0][2]))}.</p>`:''}${pc}</div>`:''));
}
function horarios({s,f,r,i,velho,naRegua}){
  const k=i.k,en=entS(s)[0],u=hh(s.uset||s.fim_gps),L=[],add=(rot,t,g,foco)=>{if(hh(t))L.push(linha(par(rot,hora1(t,g)),naRegua(hh(t)),foco))};
  if(s.sg)add('Saída da garagem',s.sg,false,'sg');else if(s.saida)add('Saída da garagem',s.scedo||s.saida,true,'sg');else add('Primeiro ponto do rastreio',s.rast0,true,'sg');
  if(s.is)add('Entrada no setor',s.is,false,'is');else add('Entrada no setor',s.cedo||en,true,'is');   // cedo: manhã que começou antes das 04h (entrada fica em 04:00, o começo do dia do painel)
  if(k==='ex'){if(u&&!velho&&(idade(u)??99)<=15)L.push(linha(par('Saída do setor','ainda no setor')));else add('Último ponto no setor',u,true,'fs')}
  else if(r.termino)add('Saída do setor',r.termino.h,!r.termino.ap,'fs');else add('Último ponto no setor',u,true,'fs');   // dia que fechou com a rota ainda rodando
  add('Retorno à garagem',s.cg||s.volta,!s.cg,'cg');
  const toca=L.some(x=>x.includes('data-h'));
  if(r.cm&&r.cm[0])L.push(linha(par('Costuma terminar '+semp(f.dsem),e(r.cm[0]))));
  return L.length?secao('Horários',toca?'toque para ver no mapa':'',lista(L)):'';
}
function aterro({s,f,i,naRegua,caminhoes:VS}){
  const A=atS(s).slice().sort((a,b)=>String(a.ini).localeCompare(String(b.ini))),V=A.map(x=>({v:nv(x.v),a:minAbs(x.ini),b:minAbs(x.fim),pd:s.pd||[]})),W=pesosAterro(V);
  const soltas=(s.pd||[]).filter(p=>!pesosAterro(V.map(v=>({...v,pd:[p]}))).some(x=>x!=null));   // pesagem que não casa com nenhuma entrada pelo rastreio: aparece sozinha
  const varios=VS.length>1||new Set(A.map(x=>nv(x.v))).size>1,L=A.map((x,n)=>{const a=hh(x.ini&&x.ini.slice(11)),b=hh(x.fim&&x.fim.slice(11)),t=x.dur?dur(x.dur/60):V[n].b!=null?dur(V[n].b-V[n].a):'';
    return linha(par(`<b>${n+1}ª viagem</b>${varios?`, caminhão ${e(V[n].v)}`:''}`,W[n]!=null?kgf(W[n]):'')+par(`Entrou <span class="rt-h">${e(a)}</span>, ${b?'saiu '+e(b):'ainda no aterro'}`,b?t:''),naRegua(a),'aterro '+n,' rt-l2')});
  soltas.forEach(p=>L.push(linha(par('<b>Pesagem</b>'+(p[0]?' às '+e(hh(p[0])):''),kgf(p[1])))));
  const sem=D.aterro===null?'O aterro desta cidade ainda não está cadastrado na INLOG.':s.sit==='GPS'?'Sem macro aberta na INLOG, as viagens ao aterro desta rota não são medidas.':!D.aterro?'Sem registro das viagens deste dia.':f.vivo&&i.k==='ex'?'Nenhuma viagem ao aterro até agora.':'Nenhuma viagem ao aterro.';
  return secao('Viagens ao aterro',[viagensTxt(A.length),s.peso?tn(s.peso):i.pesoQ].filter(Boolean).join(', '),(A.length?'':nada(sem))+lista(L));
}
function paradas({s,f,i,naRegua}){
  const P=s.par||[];if(!P.length)return secao('Paradas longas','',nada(s.sit==='GPS'?'Sem macro aberta na INLOG, as paradas desta rota não são medidas.':'Nenhuma parada de 5 min ou mais'+(f.vivo&&i.k==='ex'?' até agora':'')+'.'));
  return secao('Paradas longas',P.length+' '+pl(P.length,'parada','paradas')+', '+dur((s.stop||P.reduce((a,p)=>a+(p[2]||0),0))/60),lista(P.map((p,n)=>linha(par(`<span class="rt-h">${e(p[0])}</span> às ${e(p[1])}`,dur((p[2]||0)/60)),naRegua(p[0]),'parada '+n,'',
    p[3]!=null?`<a class="rt-loc" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${+p[3]},${+p[4]}">Ver o local no Google Maps</a>`:''))));
}
function ruas({s,f,i,trechos:R}){
  if(!(s.lin||[]).length)return secao('Ruas que faltam','',nada('Esta rota não tem percurso cadastrado.'));
  const F=(s.nf||[]).slice().sort((a,b)=>b[2]-a[2]),falta=f.vivo&&(i.k==='ex'||i.k==='ag'),m=F.length&&s.nfm?s.nfm:R.falta.reduce((a,l)=>a+compr(l),0)*1000;   // com a lista de ruas, o total é o dela; sem a lista, o do rastreio (o trecho vermelho do mapa)
  if(m<1)return secao('Ruas que faltam','',nada('O caminhão passou por toda a rota.'));
  const N=F.filter(x=>nomeRua(x[0])).length,item=x=>`<li><div class="rt-l rt-l2">${par(`<b>${e(nomeRua(x[0])||'Trecho sem nome')}</b>`,metros(x[2]))}${x[1]?`<span class="rt-r">${e(x[1])}</span>`:''}</div></li>`;
  return secao((falta?'Falta coletar: ':'Ficou sem coleta: ')+metros(m)+(N?' em '+N+' '+pl(N,'rua','ruas'):''),'',(F.length?'':nada(i.k==='ag'?(naoSaiu(i.k)?'A rota inteira ficou sem coleta.':'A rota inteira ainda não foi coletada.'):falta?'Em vermelho no mapa: por onde o caminhão ainda não passou.':'Em vermelho no mapa: por onde o caminhão não passou.'))
    +lista(F.slice(0,RUAS+1===F.length?F.length:RUAS).map(item))+(F.length>RUAS+1?`<details class="rt-mais" id="rtRuas"><summary>Ver as outras ${F.length-RUAS} ruas</summary>${lista(F.slice(RUAS).map(item))}</details>`:''));
}
function calculo({s}){
  const L=[['Pelo rastreio do caminhão',s.pgps!=null?nf(s.pgps)+'%':(s.lin||[]).length?'nenhum caminhão no setor ainda':'rota sem percurso cadastrado'],...(s.pr!=null?[['Pela INLOG, só na rota do dia',nf(s.pr)+'%'],['Pela INLOG, com as rotas dos outros dias',nf(s.pct||0)+'%']]:[['Pela INLOG',s.sit==='GPS'?'não registrou':nf(s.pct||0)+'%']])];
  return abre('rtCalc','Como este número é calculado',ficha(L)+`<p class="rt-nada">${s.nc&&s.agd?`O número da INLOG inclui a coleta da agenda de ${agd(s)}: vale o do rastreio.`:s.nc?'O rastreio não confirma o número da INLOG: vale o do rastreio.':s.sit==='GPS'?'Nenhuma macro foi aberta para esta rota: vale o do rastreio.':s.vp!=null&&s.pgps==null&&s.pct?'Não há rastreio para comparar nesta rota: vale o da INLOG.':s.vp!=null&&s.pct&&(!s.agd||s.vp===s.pct)?(s.vp===(s.pr!=null?s.pr:s.pct)?'O rastreio confirma o número da INLOG: vale o da INLOG.':'O caminhão passou em mais ruas do que a INLOG registrou: vale o do rastreio.'):s.vp!=null?'Vale o do rastreio, que é conferido com o da INLOG.':D.cf?'Vale o maior dos dois, desde que o rastreio confirme o da INLOG (até 5 pontos de diferença).':'Vale o maior dos dois.'}</p>`+(s.agd?`<p class="rt-nada">A INLOG lançou esta coleta na agenda de ${agd(s)}${s.pdia?` e mostra ${nf(s.pdia)}%, de outro registro, neste dia`:''}. Para conferir lá, consulte ${agd(s)}.</p>`:''));
}
function vizinhas({s,f}){
  const L=f.rotas,n=L.findIndex(x=>x.o===s),a=x=>link.rota(CX.s,x.s,DIA);
  return L.length>1?`<nav class="rt-viz" aria-label="Outras rotas do turno">${n>0?`<a class="voltar" href="${e(a(L[n-1]))}" rel="prev">Rota ${e(L[n-1].s)}</a>`:''}${n>=0&&n<L.length-1?`<a class="rt-prox" href="${e(a(L[n+1]))}" rel="next">Rota ${e(L[n+1].s)}</a>`:''}</nav>`:'';
}
function legenda({s,percursos:T,caminhoes:VS,trechos:R,vivos:VV,pos}){
  const pinoL=(t,x)=>lgi(pinoHtml(t,' q-mp-pino--leg'),x);
  return VS.map((v,n)=>{const G=T.filter(g=>g[0]===v);return lgi(cs('q-mp-v'+n%6),`Percurso do caminhão ${e(v)}, ${G.map(g=>dasAs(e(g[1]),e(g[2]))).join(', ')}`,nf(G.reduce((a,g)=>a+compr(g[3]),0),1)+' km')}).join('')
    +lgi(cs('q-mp-cs--p'),'Rota programada, coletada',kmL(R.feito.concat(R.dok)))+lgi(cs('q-mp-cs--r'),'Rota programada, falta coletar',kmL(R.falta))
    +(R.dresto.length?lgi(cs('q-mp-cs--d'),'Rota programada fora da conta do percentual',kmL(R.dresto)):'')
    +(s.ini?pinoL('ini','Início da rota'):'')+((s.uat||[]).length?pinoL('uat','Último ponto de coleta antes do aterro'):'')+((s.par||[]).length?pinoL('par','Parada longa'):'')
    +(VV.length?LG_PLACA:pos?lgi('<span class="q-mp-cs q-mp-cs--pl"></span>',LG_CAM):'');
}
const noMapa=(L,dica)=>abre('rtMapa','No mapa',`<div class="q-mp-slot" id="shCc"></div><ul class="q-mp-lgd">${L}</ul>${dica?LG_DICA:''}`);
function painel(o){
  const{s,i,caminhoes:VS}=o,ve=i.veT.charAt(0).toLowerCase()+i.veT.slice(1),sai=i.k!=='ag';
  escreve(sub(e(ve)+', '+(TTXT[tno(s)]||'turno '+e(tno(s)))),resumo(o),
    andamento(o)+quem(o)+(sai?`<div id="shE">${horarios(o)}${aterro(o)}${paradas(o)}</div>`:'')+ruas(o)+(sai?calculo(o):'')+noMapa(legenda(o),VS.length)+vizinhas(o)+pe());
}

/* ---------- o percurso de um caminhão ---------- */
function caminhao({t,turno,velho,barra,frase,eventos,pos,horaPos,legenda:L}){
  const n=t.Ss.length,p=t.media==null?null:Math.round(t.media);
  const RT=t.Ss.map(s=>{const g=t.seg.filter(x=>x.s===s.s),k=stK(s);return`<li><div class="rt-l rt-l2">${par(`<b>Rota ${e(s.s)}</b>`,sit(SITU[k],'',naoSaiu(k)&&'Não saiu'))}<span class="rt-rb">${barraT(k==='ag'?null:pg(s))}</span><span class="rt-r">${g.length?g.map(x=>dasAs(e(x.h1),e(x.h2))).join(', '):'sem rastreio'}</span></div></li>`});
  const EV=eventos.map((x,j)=>linha(par(e(x.t),`<span class="rt-h">${x.h}</span>`),x.vai?x.m:null,'ev '+j));
  escreve(sub(e((n>1?'rotas ':'rota ')+listaE(t.Ss.map(s=>s.s)))+', '+turno),
    barra+`<p class="q-mp-fr">${e(frase)}</p><div class="rt-topo"><p class="rt-sit">${e(frase.replace(/\.$/,''))}</p>${coletado(n>1?'Coletado, média das rotas':'Coletado',p)}</div>`+(velho?`<p class="aviso rt-pc">Sem dados novos desde ${e(D.at)}.</p>`:''),
    ficha([['Rodados pelo rastreio',nf(t.km,1)+' km']])+(pos?`<div class="rt-acoes">${gps([['',pos]])}<p class="rt-nada">Posição das ${e(hh(horaPos)||'–')}.</p></div>`:'')
    +secao(n>1?'Rotas deste caminhão':'Rota deste caminhão','',lista(RT))+(EV.length?`<div id="shE">${secao('Horários',eventos.some(x=>x.vai)?'toque para ver no mapa':'',lista(EV))}</div>`:'')+noMapa(L,eventos.length)+pe());
}
return{painel,caminhao};
})();
