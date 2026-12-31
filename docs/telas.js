/* Base comum das telas. Vem ANTES de rotas.js e das outras telas; não depende de nenhum arquivo (alertas.html e consulta.html usam só este).
   Tudo fica em window.Telas. O desenho das peças está em rotas.css (cores, cabeçalho, lista de rotas) e telas.css (o resto).
   Quem devolve HTML já devolve o texto escapado; quem recebe texto recebe texto puro, nunca HTML.

   TEXTOS
   esc(t)                 texto seguro para pôr em HTML ou em atributo entre aspas duplas; null vira vazio
   plural(n,um,muitos)    a palavra certa para a quantidade; nRotas(11) = "11 rotas"
   dur(min)               44 = "44 min"; 95 = "1h35"
   vel(v)                 16.25 = "16,3"; sem dado, vazio
   velRota(s)             velocidade da rota; nulo se não há ou se é impossível
   dataLonga('2026-12-23')  "Quarta-feira, 23/12/2026"; data que não existe, vazio
   diaDosDados()          a data por extenso do dado mais novo que chegou (só no index.html)
   distancia(metros)      811 = "811 m"; 997 = "1,0 km"
   nomeRua(nome)          o nome da rua; vazio quando o trecho não tem nome no cadastro
   faixa(pct)             'meta' (95 ou mais), 'atencao' (80 a 94), 'ruim' (abaixo de 80) ou '' : para as classes n-... do calendário
   link.rotas(), cidades(), cidade(id,turno), rota(id,rota,dia), historico(id,dia)   endereços das telas (passe por esc dentro de um atributo)

   PEÇAS PRONTAS (devolvem HTML)
   corBarra(p)            posições do amarelo e do verde dentro da barra (uso interno de barra)
   barra(pct,{numero})    barra com o número ao lado; {numero:false} = só a barra; pct null = trilho vazio e número em branco
   celBarra(pct)          a mesma barra como célula da lista de rotas
   PULSO, TRI, SETA       o ponto que pulsa, o triângulo de atenção, a seta de ordenar
   SIT, SIT_PLURAL        nome de cada situação; sit(situacao,hora,nome) = a etiqueta em texto (nome troca a palavra)
   contagem(n)            miolo de <p class="contagem">; n={total,de,execucao,finalizada,incompleta,aguardando,acao}; "de" só com filtro
   conta(rotas)           monta esse n a partir de uma lista de rotas; as de repasse ({repasse:true}) ficam fora do total e das situações, só em n.repasse
   vazio(titulo,texto,botao)        bloco de estado vazio; texto pode ser uma lista de parágrafos; linhaVazio(..., colunas) = o mesmo dentro de tabela
   aviso(texto,botao)     faixa de "sem dados novos" ou de falha
                          botao={texto,acao:'limpar'} vira <button data-limpar>; botao={texto,href} vira link

   LISTA DE ROTAS (a mesma da tela Rotas; a tabela não leva classe própria)
   cabecaLista({ordena,vel,prev,prevCurta,obs})   colunas e cabeçalho; ordena:false = sem botões; vel, prev e obs = títulos das colunas de velocidade, de previsão e de observação
   nomeVel(d)             o nome da velocidade no dia d: de coleta (dentro do setor); nos dias gravados com a conta antiga, média
   rotasDoTurno(cidade,{t,tn},fatos,ordem)  as rotas do turno no formato que linhaRota usa, com os fatos de fatosTurno (só no index.html)
   linhaRota(r,op)        a linha; op={agrupada:true} tira o nome da cidade, {dia} leva ao dia fechado, {href} troca o endereço,
                          {termino:true} põe a hora do fim na coluna de previsão, {nomes} troca a palavra da situação, {obs:{tom,txt,curto}} troca o aviso (curto = o texto da coluna)
   observacao(r)          {tom,html,txt}: repasse, passa do expediente, ritmo baixo, ainda na garagem, sem macro aberta, INLOG na meta sem o rastreio confirmar
   linhaMedia(nome,complemento,rotas,deQuantas)   linha de média do grupo (com a faixa que gruda no celular)
   linhaResumo(classe,...)  a mesma com a classe 'grupo' ou 'total' (pé); deQuantas = total sem filtro: aí não há média
   avisoCidade(c), linhaAviso(html)   o aviso de dado parado de uma cidade e a linha âmbar que o mostra
   ordena(rotas,ordem)    ordem='acao', 'pct:asc', 'vel:desc', 'prev:asc', 'rota:asc'...; porAcao = o comparador de "ação primeiro"
   resumo(rotas)          {n,media,vel,meta}: média do coletado, da velocidade e quantas na meta, sem as de repasse

   TELA (não mexem no que não mudou)
   poe(el,html)           troca o conteúdo só se mudou; devolve se trocou. O foco e as seções <details id> abertas ficam como estavam
   corpos(tabela,[[chave,html],...])   um <tbody> por chave, na ordem; só refaz o que mudou, sem perder o foco nem repetir a animação das barras
                          o foco volta ao elemento com o mesmo data-foco, a mesma rota (data-c, data-r, data-d) ou o mesmo id
   entra(el)              as barras de el enchem uma vez, só na primeira chamada
   medeCab(tabela,raiz)   guarda em --cab a altura do cabeçalho, para a faixa da cidade grudar logo abaixo; mede de novo quando a janela ou a letra mudam
   avisar(texto)          recado passageiro no pé da tela (dentro da janela aberta, se houver uma) */
window.Telas=(()=>{
'use strict';
const SIT={execucao:'Em execução',finalizada:'Finalizada',incompleta:'Incompleta',aguardando:'Aguardando',encerrada:'Encerrada'};   // encerrada: só o repasse
const SIT_PLURAL={acao:'Precisam de ação',execucao:'Em execução',finalizada:'Finalizadas',incompleta:'Incompletas',aguardando:'Aguardando'};
const SITU={ex:'execucao',fi:'finalizada',in:'incompleta',ag:'aguardando'};

/* ---------- textos ---------- */
const esc=t=>String(t==null?'':t).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const plural=(n,um,muitos)=>n===1?um:muitos,nRotas=n=>n+plural(n,' rota',' rotas');
const dur=m=>{m=Math.round(m);return m<60?m+' min':Math.floor(m/60)+'h'+String(m%60).padStart(2,'0')};
const vel=v=>v==null?'':v.toFixed(1).replace('.',',');
const velRota=s=>s.vel>0&&s.vel<=80?Math.round(s.vel*10)/10:null;   // média impossível (GPS com posição errada, em dias já gravados): sem número. O mesmo limite está no coletor
const DIAS=['Domingo','Segunda-feira','Terça-feira','Quarta-feira','Quinta-feira','Sexta-feira','Sábado'];
function dataLonga(d){
  const p=/^(\d{4})-(\d\d)-(\d\d)$/.exec(d||'');if(!p)return'';
  const x=new Date(Date.UTC(+p[1],p[2]-1,+p[3]));   // em UTC: o fuso do aparelho não muda o dia
  return x.toISOString().slice(0,10)===d?DIAS[x.getUTCDay()]+', '+p[3]+'/'+p[2]+'/'+p[1]:'';
}
const faixa=p=>p==null?'':p>=95?'meta':p>=80?'atencao':'ruim';
const par=(k,v)=>v?'&'+k+'='+encodeURIComponent(v):'';
const link={rotas:()=>'index.html?v=rotas',cidades:()=>'index.html?c=todas',cidade:(c,t)=>'index.html?c='+encodeURIComponent(c)+par('t',t),
  rota:(c,r,d)=>'index.html?c='+encodeURIComponent(c)+par('r',r)+par('d',d),historico:(c,d)=>'index.html?v=hist'+par('c',c)+par('d',d)};

/* ---------- ordem e médias ---------- */
const numero=(a,b)=>String(a.rota).localeCompare(String(b.rota),'pt-BR',{numeric:true});
const desempate=(a,b)=>(a.ordemCid-b.ordemCid)||numero(a,b);
const peso=r=>r.acao?(r.passaMin>0?0:r.semPrevisao?1:2):{execucao:3,incompleta:4,finalizada:5,encerrada:5,aguardando:6}[r.situacao];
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
const programadas=lista=>lista.filter(r=>!r.repasse);   // repasse: rota fora da programação do dia, que termina o que faltou. Não entra em média nem em contagem
function resumo(lista){
  lista=programadas(lista);
  const P=lista.filter(r=>r.pct!=null),V=lista.filter(r=>r.vel!=null),soma=(L,k)=>L.reduce((t,r)=>t+r[k],0);
  return{n:lista.length,media:P.length?Math.round(soma(P,'pct')/P.length):null,vel:V.length?Math.round(soma(V,'vel')/V.length*10)/10:null,meta:P.filter(r=>r.pct>=95).length};
}
function conta(todas){
  const lista=programadas(todas),n={total:lista.length,execucao:0,finalizada:0,incompleta:0,aguardando:0,acao:0};
  lista.forEach(r=>{n[r.situacao]++;if(r.acao)n.acao++});
  if(todas.length>lista.length)n.repasse=todas.length-lista.length;
  return n;
}
const distancia=m=>m<995?Math.round(m)+' m':(m/1000).toFixed(1).replace('.',',')+' km';
const nomeRua=n=>n&&n[0]!=='('?n:'';   // o coletor escreve "(trecho sem nome)"
/* Só no index.html: enquanto não chega nenhum dado, vale o dia de operação. */
const diaDosDados=()=>dataLonga(CIDADES.map(c=>(HD.get(c.s)||{}).dia).filter(Boolean).sort().pop()||hojeOp());

/* ---------- peças ---------- */
/* Posição do amarelo e do verde dentro da barra. Até 85% a barra revela a escala vermelho, amarelo, verde; de 85% a 95% o verde ocupa cada vez mais; na meta de 95% ela fica toda verde. */
function corBarra(p){
  if(!(p>0)||p>=95)return'';
  const k=p<=85?1:(95-p)/10;
  return';--a:'+(5800*k/p).toFixed(1)+'%;--g:'+(9500*k/p).toFixed(1)+'%';
}
const soBarra=pct=>{const p=pct==null?0:Math.max(0,Math.min(100,pct));return`<span class="barra" aria-hidden="true"><i${p>=95?' data-n="meta"':''} style="width:${p}%${corBarra(p)}"></i></span>`};
const numBarra=pct=>`<span class="num">${pct==null?'':pct+'%'}</span>`;
const barra=(pct,op)=>op&&op.numero===false?soBarra(pct):`<span class="col">${soBarra(pct)}${numBarra(pct)}</span>`;
const celBarra=pct=>`<td class="c-col"><div class="col">${soBarra(pct)}${numBarra(pct)}</div></td>`;
const PULSO='<i class="pulso" aria-hidden="true"></i>';
const TRI='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4l9 16H3zM12 10v4M12 17h.01"/></svg>';
const SETA='<svg class="seta" viewBox="0 0 8 9" aria-hidden="true"><path d="M4 .5v7.5M1 5l3 3 3-3" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>';
const sit=(s,hora,nome)=>`<span class="sit s-${esc(s)}">${esc(nome||SIT[s]||s)}${hora?` <span class="hora">às ${esc(hora)}</span>`:''}</span>`;
function contagem(n){
  const item=(k,um,muitos)=>n[k]==null?'':`<span data-r="${k}"${n[k]?'':' class="zero"'}><b>${n[k]}</b> ${plural(n[k],um,muitos)}</span>`;
  return`<span class="total"><b>${n.total}</b> ${n.de!=null?'de '+nRotas(n.de):plural(n.total,'rota','rotas')}</span>`
    +(n.total?item('execucao','em execução','em execução')+item('finalizada','finalizada','finalizadas')+item('incompleta','incompleta','incompletas')+item('aguardando','aguardando','aguardando')
    +(n.acao==null?'':`<span class="com-acao${n.acao?'':' zero'}">${TRI}<span><b>${n.acao}</b> ${plural(n.acao,'precisa de ação','precisam de ação')}</span></span>`):'')
    +(n.repasse?`<span><b>${n.repasse}</b> ${plural(n.repasse,'repasse','repasses')}</span>`:'');
}
const botaoTxt=b=>!b?'':b.href!=null?`<a class="botao-texto" href="${esc(b.href)}">${esc(b.texto)}</a>`:`<button type="button" class="botao-texto"${b.acao?' data-'+esc(b.acao):''}>${esc(b.texto)}</button>`;
const mioloVazio=(titulo,texto,botao)=>(titulo?`<h2>${esc(titulo)}</h2>`:'')+[].concat(texto||[]).map(t=>`<p>${esc(t)}</p>`).join('')+botaoTxt(botao);
const vazio=(titulo,texto,botao)=>`<div class="vazio">${mioloVazio(titulo,texto,botao)}</div>`;
const linhaVazio=(titulo,texto,botao,colunas)=>`<tr class="vazio"><td colspan="${colunas||7}">${mioloVazio(titulo,texto,botao)}</td></tr>`;
const aviso=(texto,botao)=>`<p class="aviso">${esc(texto)}${botao?' '+botaoTxt(botao):''}</p>`;

/* ---------- lista de rotas ---------- */
const nomeVel=d=>d&&d.vc?'Velocidade de coleta':'Velocidade média';   // vc: o coletor já fez a conta só dentro do setor
function cabecaLista(op){
  const o={ordena:true,vel:'Velocidade de coleta',prev:'Previsão de término',prevCurta:'Previsão',obs:'Observação',...op},P=esc(o.prev),V=esc(o.vel);
  const th=(c,k,t)=>`<th scope="col" class="${c}"${o.ordena?` data-ordem="${k}"`:''}>${t}</th>`,bt=t=>o.ordena?`<button type="button">${t}${SETA}</button>`:t.startsWith('<')?t:`<span>${t}</span>`;
  return`<colgroup><col class="c-rota"><col class="c-sit"><col class="c-col"><col class="c-vel"><col class="c-prev"><col class="c-obs"><col class="c-cam"></colgroup>
<thead><tr>
${th('c-rota','rota',bt('<span>Rota<span class="so-plana"> e cidade</span></span>'))}
${th('c-sit','acao',bt('Situação'))}
${th('c-col','pct',`<div class="col"><span class="escala">${bt('Coletado')}<span class="meta">meta 95%</span></span><span></span></div>`)}
${th('c-vel','vel',bt('<span><span class="w-l">'+V+' (km/h)</span><span class="w-m">'+V+' (km/h)</span><span class="w-s">km/h</span></span>'))}
${th('c-prev','prev',bt(`<span><span class="w-l">${P}</span><span class="w-m">${P}</span><span class="w-s">${esc(o.prevCurta)}</span></span>`))}
<th scope="col" class="c-obs">${esc(o.obs)}</th><th scope="col" class="c-cam">Caminhão</th>
</tr></thead>`;
}
/* As regras são as do index.html (tardeDe, ritmoDe, garAgora, veicS, PARADO, META), com a cidade já aberta: nada é recalculado de outro jeito aqui. */
function rotasDoTurno(c,r,f,ordem){
  const T=tardeDe(f,PARADO),R=ritmoDe(f,PARADO),G=garAgora(f);
  return f.rotas.map(x=>{
    const s=x.o,ag=x.k==='ag',prev=f.vivo&&x.k==='ex'&&x.p<META,tarde=T.includes(x),semP=R.includes(x);
    return{cidade:c.s,cidadeNome:c.n,ordemCid:ordem||0,rota:x.s,turno:r.tn,turnoK:r.t,situacao:SITU[x.k],
      caminhoes:veicS(s),pct:ag?null:x.p,vel:ag?null:velRota(s),
      semMacro:s.sit==='GPS',semConfirma:s.nc&&x.p<META&&Math.round(s.pr??s.pct)>=META?Math.round(s.pr??s.pct):null,previsao:prev&&x.etaTxt?x.etaTxt:null,eta:prev?x.eta:null,passaMin:tarde?x.eta-x.fim:0,semPrevisao:semP,
      fechou:x.termino?x.termino.h:null,acao:tarde||semP||G.includes(x)};
  });
}
function observacao(r){
  if(r.repasse&&r.semMacro)return{tom:'atencao',html:'sem macro<span class="w-l">, fora da programação</span>',txt:'sem macro, fora da programação'};
  if(r.repasse)return{tom:'',html:'repasse<span class="w-l">, fora da média</span>',txt:'repasse, fora da média'};
  if(r.passaMin>0)return{tom:'ruim',html:PULSO+'passa '+dur(r.passaMin)+'<span class="w-l"> do expediente</span>',txt:'passa '+dur(r.passaMin)+' do expediente'};
  if(r.semPrevisao)return{tom:'ruim',html:PULSO+'ritmo baixo<span class="w-s">, sem previsão</span>',txt:'ritmo baixo, sem previsão'};
  if(r.acao)return{tom:'atencao',html:PULSO+'ainda na garagem',txt:'ainda na garagem'};
  if(r.semMacro)return{tom:'atencao',html:'sem macro<span class="w-l"> aberta na INLOG</span>',txt:'sem macro aberta na INLOG'};
  if(r.semConfirma)return{tom:'atencao',html:'INLOG '+r.semConfirma+'%<span class="w-l">, GPS não confirma</span>',txt:'INLOG marca '+r.semConfirma+'%, o rastreio não confirma'};
  return{tom:'',html:'',txt:''};
}
function linhaRota(r,op){
  const k=op&&typeof op==='object'?op:{agrupada:op===true};
  const todos=r.caminhoes.join(', '),varios=r.caminhoes.length>1&&todos.length>10;   // a coluna é estreita: a lista comprida vira o primeiro e quantos faltam
  const o=k.obs?{tom:k.obs.tom||'',txt:k.obs.txt||'',html:esc(k.obs.txt),curto:esc(k.obs.curto||k.obs.txt)}:observacao(r),rua=r.situacao==='execucao',nome=(k.nomes&&k.nomes[r.situacao])||SIT[r.situacao];
  const dita=esc(nome)+(r.fechou&&!k.termino?` <span class="hora"><span class="as">às </span>${esc(r.fechou)}</span>`:'');
  const prev=k.termino?esc(r.fechou||''):r.semPrevisao?'<span class="w-l">sem previsão</span><span class="w-m">sem previsão</span>':esc(r.previsao||'');
  const rotulo='Rota '+r.rota+', '+r.cidadeNome+', '+nome+(r.pct!=null?', '+r.pct+'% coletado':'')+(o.txt?', '+o.txt:'');
  const href=k.href||link.rota(r.cidade,r.rota,k.dia);
  return`<tr class="rota s-${r.situacao}"><th scope="row" class="c-rota"><a href="${esc(href)}" data-c="${esc(r.cidade)}" data-t="${esc(r.turnoK)}" data-r="${esc(r.rota)}"${k.dia?` data-d="${esc(k.dia)}"`:''} aria-label="${esc(rotulo)}"${varios?` title="Caminhões: ${esc(todos)}"`:''}>${esc(r.rota)}</a>${k.agrupada?'':`<span class="cid">${esc(r.cidadeNome)}</span>`}</th>`
    +`<td class="c-sit"><span class="sit" data-cid="${esc(r.cidadeNome)}">${dita}</span>${o.html?`<span class="obs-m ${o.tom}">${o.html}</span>`:''}</td>`
    +celBarra(r.pct)
    +`<td class="c-vel">${r.vel==null?(rua?'–':''):vel(r.vel)}</td><td class="c-prev${r.semPrevisao||r.passaMin>0?' ruim':''}">${prev}</td>`
    +`<td class="c-obs${o.tom?' '+o.tom:''}">${o.curto??o.html}</td><td class="c-cam">${esc(varios?r.caminhoes[0]+' +'+(r.caminhoes.length-1):todos)}</td></tr>`;
}
/* Só no celular: faixa de uma linha com o nome da cidade, que fica presa abaixo do cabeçalho enquanto as rotas dela passam. */
const faixaCidade=(nome,turno,nota)=>`<tr class="cidade-fixa" aria-hidden="true"><td colspan="7"><span class="nome">${esc(nome)}</span><span class="turno">${esc(turno)}</span><span class="obs-m">${nota}</span></td></tr>`;
function linhaResumo(classe,nome,turno,lista,deQuantas){   // deQuantas: o filtro cortou a cidade; média de um pedaço engana, fica só a contagem
  const s=resumo(lista),nota=deQuantas?s.n+' de '+nRotas(deQuantas):!s.n?'':s.media==null?'0 de '+s.n+plural(s.n,' saiu',' saíram'):s.meta+' de '+s.n+' na meta',seco=deQuantas||!s.n;
  return(classe==='grupo'?faixaCidade(nome,turno,nota):'')+`<tr class="${classe}${seco?' parcial':''}"><th scope="${classe==='grupo'?'rowgroup':'row'}" colspan="2" class="c-rota"><span class="linha"><span class="nome">${esc(nome)}</span><span class="turno">${esc(turno)}</span>${seco||turno==='Dia encerrado'?'':'<span class="media">média</span>'}<span class="obs-m">${nota}</span></span></th>`
    +(seco?'<td class="c-col"></td><td class="c-vel"></td>':celBarra(s.media)+`<td class="c-vel">${vel(s.vel)}</td>`)
    +`<td class="c-prev"></td><td class="c-obs">${nota}</td><td class="c-cam"></td></tr>`;
}
const linhaMedia=(nome,complemento,lista,deQuantas)=>linhaResumo('grupo',nome,complemento,lista,deQuantas);
function avisoCidade(c){
  if(c.indisponivel)return'Os dados de hoje desta cidade não estão disponíveis agora.';
  if(!c.nRotas)return'Nenhuma rota no turno de agora.';
  if(c.semDadosHaMin)return`Sem dados novos desde ${esc(c.at)}, há ${dur(c.semDadosHaMin)}. As previsões desta cidade são as desse horário.`;
  if(c.falhou&&c.at)return`Sem conexão: a última atualização não chegou. Dados das ${esc(c.at)}.`;
  return'';
}
const linhaAviso=t=>t?`<tr class="aviso"><td colspan="7">${t}</td></tr>`:'';

/* ---------- tela ---------- */
const chaveFoco=x=>{const d=x.dataset||{};return d.foco!=null?'f|'+d.foco:d.r!=null?['r',d.c,d.r,d.d||''].join('|'):x.id?'#|'+x.id:null};
function mantem(el,muda){   // faz a troca e devolve o foco e as seções abertas ao que eram
  const a=document.activeElement,k=a&&a!==el&&el.contains(a)?chaveFoco(a):null,det=[...el.querySelectorAll('details[id]')].map(x=>[x.id,x.open]);
  muda();
  det.forEach(([id,aberta])=>{const n=document.getElementById(id);if(n&&n.open!==aberta)n.open=aberta});
  if(k&&document.activeElement!==a){const n=[...el.querySelectorAll(a.tagName)].find(x=>chaveFoco(x)===k);if(n)n.focus({preventScroll:true})}
}
function poe(el,html){if(el.__h===html)return false;mantem(el,()=>{el.__h=html;el.innerHTML=html});return true}   // não mexe no que não mudou: a leitura, o foco e a rolagem ficam no lugar
const JA=new WeakSet();
function entra(el){if(JA.has(el))return;JA.add(el);el.classList.add('entra');setTimeout(()=>el.classList.remove('entra'),1400)}
const CORPOS=new WeakMap();   // para cada tabela, o corpo de cada chave: só é refeito quando o conteúdo muda
function corpos(tab,L){
  let M=CORPOS.get(tab);if(!M)CORPOS.set(tab,M=new Map());
  const fica=new Set(L.map(x=>x[0]));
  mantem(tab,()=>{
    for(const[k,x]of M)if(!fica.has(k)){x.t.remove();M.delete(k)}
    let ant=null;
    L.forEach(([k,h])=>{
      let x=M.get(k);
      if(!x){x={t:document.createElement('tbody'),h:null};M.set(k,x);entra(x.t)}   // as barras enchem só quando o corpo aparece
      if(x.h!==h){x.h=h;x.t.innerHTML=h}
      const lugar=ant?ant.nextSibling:tab.tBodies[0]||tab.tFoot;if(lugar!==x.t)tab.insertBefore(x.t,lugar);ant=x.t;
    });
  });
}
const MEDIDAS=new WeakSet();
function medeCab(tab,raiz){
  const mede=()=>{if(tab.isConnected&&tab.tHead&&!raiz.hidden)raiz.style.setProperty('--cab',tab.tHead.offsetHeight+'px')};
  mede();
  if(MEDIDAS.has(tab))return;MEDIDAS.add(tab);
  addEventListener('resize',mede);if(document.fonts&&document.fonts.ready)document.fonts.ready.then(mede);
}
let caixa=null,relogio=0;
function avisar(texto){
  const pai=document.querySelector('dialog[open]')||document.body;   // por cima de uma janela aberta só aparece o que está dentro dela
  if(!caixa){caixa=document.createElement('div');caixa.className='q-bo-cores recado';caixa.setAttribute('role','status')}
  const nova=caixa.parentNode!==pai;if(nova)pai.appendChild(caixa);
  clearTimeout(relogio);
  const mostra=()=>{caixa.textContent=texto;caixa.classList.add('visivel');relogio=setTimeout(()=>caixa.classList.remove('visivel'),Math.max(3200,String(texto).length*60))};
  if(nova){caixa.textContent='';relogio=setTimeout(mostra,60)}else mostra();   // a caixa já está na página quando o texto entra: o leitor de tela anuncia
}

return{SIT,SIT_PLURAL,SITU,esc,plural,nRotas,dur,vel,velRota,nomeVel,dataLonga,distancia,nomeRua,diaDosDados,faixa,link,
  corBarra,barra,celBarra,PULSO,TRI,SETA,sit,contagem,conta,vazio,linhaVazio,aviso,
  cabecaLista,rotasDoTurno,linhaRota,observacao,linhaMedia,linhaResumo,avisoCidade,linhaAviso,ordena,porAcao,resumo,
  poe,corpos,entra,medeCab,avisar};
})();
