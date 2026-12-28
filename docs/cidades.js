/* Tela "Todas as cidades" (index.html?c=todas): uma linha por cidade do acesso, com o turno de agora.
   Este arquivo só define a tela. Os dados e as regras são os do index.html (HD, HE, HP, resumoCid, fatosTurno, PARADO), e as contas de cada
   cidade são as mesmas da linha de grupo da tela Rotas (rotasDoTurno, conta e resumo, de telas.js): os números das duas telas são iguais.
   A linha inteira é um link comum; quem baixa os dados e troca de tela é o index.html. */
window.TelaCidades=(()=>{
'use strict';
const{esc:e,plural,PULSO,barra,poe}=Telas;

/* ---------- dados: uma cidade por linha ---------- */
function le(c,i){
  const x={id:c.s,nome:c.n,ordem:i,rotas:[]},d=HD.get(c.s);
  if(!d)return Object.assign(x,HP.has(c.s)?{carregando:true}:{indisponivel:true});
  try{
    const r=resumoCid(c,d);
    comDia(c,d,null,()=>{
      const f=fatosTurno(r.t);
      Object.assign(x,{turno:r.t?r.tn:'',rotas:Telas.rotasDoTurno(c,r,f,i),at:/^\d\d:\d\d$/.test(d.at)?d.at:null,atr:f.atr,
        encerrado:!f.vivo,parado:f.vivo&&f.atr>PARADO,falhou:HE.has(c.s)});
    });
    return Object.assign(x,soma(x.rotas));
  }catch(erro){return{id:c.s,nome:c.n,ordem:i,rotas:[],indisponivel:true}}
}
function soma(rotas){   // n, em execução, média, na meta e ações; ultima = a rota em execução que termina mais tarde
  const n=Telas.conta(rotas),r=Telas.resumo(rotas),P=rotas.filter(x=>x.situacao==='execucao'&&x.previsao&&x.eta!=null);
  return{n:n.total,execucao:n.execucao,acao:n.acao,media:r.media,meta:r.meta,semPrevisao:rotas.some(x=>x.semPrevisao),
    grave:rotas.some(x=>x.passaMin>0||x.semPrevisao),ultima:P.reduce((a,x)=>!a||x.eta>a.eta?x:a,null)};
}
const dados=()=>CIDADES.map(le);

/* ---------- ordem ---------- */
function ordena(lista,ordem){
  const sempre=(a,b)=>a.ordem-b.ordem,media=c=>c.media==null?null:c.media;
  return lista.slice().sort(ordem==='nome'?(a,b)=>a.nome.localeCompare(b.nome,'pt-BR'):ordem==='pct'?(a,b)=>{
    const x=media(a),y=media(b);return x==null||y==null?(x==null)-(y==null)||sempre(a,b):x-y||sempre(a,b)}
    :(a,b)=>(b.acao||0)-(a.acao||0)||(a.acao?(media(a)??-1)-(media(b)??-1):0)||sempre(a,b));   // ação primeiro: mais rotas pedindo ação e, no empate, menor coletado
}

/* ---------- linhas ---------- */
const acoes=n=>n+plural(n,' precisa de ação',' precisam de ação');
function linha(c,todasFalharam){
  const abre=fala=>`<th scope="row" class="c-cid"><span class="linha"><a class="nome" href="${e(Telas.link.cidade(c.id))}" data-foco="cid-${e(c.id)}" aria-label="${e(fala)}">${e(c.nome)}</a>`;
  const seca=(txt,tom)=>`<tr class="rota seca">${abre(c.nome+', '+txt)}</span></th><td class="c-rot"></td><td class="c-col"></td><td class="c-meta"></td><td class="c-prev"></td><td class="c-obs${tom}">${txt}</td></tr>`;
  if(c.carregando)return seca('carregando','');
  if(c.indisponivel)return seca('dados de hoje indisponíveis',' atencao');
  if(!c.n)return seca('nenhuma rota no turno de agora','');
  const parada=c.parado?'sem dados novos desde '+c.at:c.falhou&&!todasFalharam?'não atualizou'+(c.at?', dados das '+c.at:''):'';
  const comecou=c.media!=null,espera=!comecou&&!c.acao&&!c.encerrado&&!c.parado;   // com o dado parado não dá para dizer que o turno não começou
  const nota=comecou?c.meta+' de '+c.n+' na meta':espera?'turno não começou':'0 de '+c.n+plural(c.n,' saiu',' saíram');
  const obs=[c.acao?`<span class="${c.grave?'ruim':'atencao'}">${PULSO}${acoes(c.acao)}${c.semPrevisao?'<span class="w-s">, sem previsão</span>':''}</span>`:'',parada?`<span class="atencao">${e(parada)}</span>`:''].join('');
  const calma=obs?'':c.encerrado?'dia encerrado':espera?nota:'';   // no celular isto já está na primeira linha
  let prev='',ruim=false;
  if(!c.parado&&!c.encerrado){
    if(c.semPrevisao){prev='<span class="w-l">sem previsão</span><span class="w-m">sem previsão</span>';ruim=true}
    else if(c.ultima){prev=e(c.ultima.previsao);ruim=c.ultima.passaMin>0}
  }
  const fala=[c.nome,c.turno,c.encerrado&&'dia encerrado',c.media!=null&&c.media+'% coletado',nota,c.acao&&acoes(c.acao),
    c.semPrevisao?'sem previsão':prev&&'última previsão '+c.ultima.previsao,parada].filter(Boolean).join(', ');
  return`<tr class="rota">${abre(fala)}<span class="turno">${c.encerrado?`<span class="so-pc">${e(c.turno)}</span><span class="w-s">dia encerrado</span>`:e(c.turno)}</span><span class="obs-m">${nota}</span></span></th>`
    +`<td class="c-rot"><span class="n">${c.n}</span>${c.execucao?`<span class="exec">${c.execucao} em execução</span>`:''}</td>`
    +`<td class="c-col">${barra(c.media)}</td><td class="c-meta">${comecou?c.meta+' de '+c.n:''}</td>`
    +`<td class="c-prev${ruim?' ruim':''}">${prev}</td><td class="c-obs${obs?' forte':calma?' so-pc':''}">${obs||calma}</td></tr>`;
}
function pe(lista){   // a soma de todas as rotas, como no pé da tela Rotas; com uma cidade só, repetiria a linha dela
  const L=lista.filter(c=>c.n),falta=lista.some(c=>c.carregando||c.indisponivel);if(L.length<2)return'';
  const r=soma(L.flatMap(c=>c.rotas)),dentro=lista.filter(c=>!c.carregando&&!c.indisponivel).length;
  return`<tr><th scope="row" class="c-cid"><span class="linha"><span class="nome">${falta?'Total de '+dentro+' cidades':'Total geral'}</span><span class="obs-m">${r.media==null?'0 de '+r.n+' saíram':r.meta+' de '+r.n+' na meta'}</span></span></th>`
    +`<td class="c-rot"><span class="n">${r.n}</span>${r.execucao?`<span class="exec">${r.execucao} em execução</span>`:''}</td><td class="c-col">${barra(r.media)}</td>`
    +`<td class="c-meta">${r.media==null?'':r.meta+' de '+r.n}</td><td class="c-prev"></td><td class="c-obs"></td></tr>`;
}

/* ---------- a tela ---------- */
const MOLDE=`<header class="cab"><div><h1 id="cdsT" tabindex="-1">Todas as cidades</h1><p class="sub" id="cdsSub"></p></div><p class="data"><span id="cdsDia"></span><span id="cdsHora"></span></p></header>
<div id="cdsErro" role="status"></div>
<div class="filtros"><label class="ordem"><span class="ordem-rotulo">Ordenar por</span><select id="cdsOrdem"><option value="acao">Ação primeiro</option><option value="nome">Nome da cidade</option><option value="pct">Menor coletado</option></select></label></div>
<table id="cdsTab" aria-labelledby="cdsT"><colgroup><col class="c-cid"><col class="c-rot"><col class="c-col"><col class="c-meta"><col class="c-prev"><col class="c-obs"></colgroup>
<thead><tr><th scope="col" class="c-cid">Cidade</th><th scope="col" class="c-rot">Rotas</th>
<th scope="col" class="c-col"><span class="col"><span class="escala"><span>Coletado</span><span class="meta">meta 95%</span></span><span></span></span></th>
<th scope="col" class="c-meta">Na meta</th><th scope="col" class="c-prev"><span class="so-pc">Última previsão</span><span class="w-s">Previsão</span></th><th scope="col" class="c-obs">Observação</th></tr></thead><tfoot id="cdsPe"></tfoot></table>`;
let raiz=null,relogio=0,todasFalharam=false,pediu=false;
const $=i=>document.getElementById(i);
function monta(){
  raiz=$('home');raiz.innerHTML=MOLDE;
  $('cdsOrdem').addEventListener('change',pinta);
  raiz.addEventListener('click',ev=>{if(ev.target.closest('[data-denovo]')){pediu=true;carregar()}});
}
/* Chamada pelo index.html a cada cidade que chega. A primeira pinta na hora; as seguintes, juntas, no máximo a cada 0,3 s. */
function desenha(){
  if(!raiz)monta();
  if(relogio)return;
  pinta();relogio=setTimeout(()=>{relogio=0;if(!raiz.hidden)pinta()},300);
}
function pinta(){
  const C=dados(),n=C.length,car=C.filter(c=>c.carregando).length,tem=C.filter(c=>!c.carregando&&!c.indisponivel);
  todasFalharam=!!tem.length&&(tem.every(c=>c.falhou)||todasFalharam&&HP.size>0&&tem.some(c=>c.falhou));   // enquanto a nova tentativa chega aos poucos, o aviso continua sendo um só
  const novo=tem.filter(c=>c.at&&!c.encerrado).sort((a,b)=>a.atr-b.atr)[0],nada=!!n&&!car&&!tem.length;
  $('cdsSub').textContent=car?`Carregando ${car} de ${n} ${plural(n,'cidade','cidades')}…`:'Turno de agora, '+n+plural(n,' cidade',' cidades');
  $('cdsDia').textContent=Telas.diaDosDados();
  poe($('cdsHora'),novo?`Atualizado às <b>${e(novo.at)}</b>`:'');
  const erro=todasFalharam?'Não foi possível atualizar. '+(novo?'Mostrando os dados das '+novo.at+'.':'Mostrando os últimos dados que chegaram.'):nada?'Não foi possível carregar os dados de hoje. Confira a internet do aparelho.':'';
  const focado=$('cdsErro').contains(document.activeElement);
  poe($('cdsErro'),erro?Telas.aviso(erro,{texto:'Tentar de novo',acao:'denovo'}):'');
  if(focado&&!erro)$('cdsOrdem').focus({preventScroll:true});   // o botão sumiu: o foco não se perde
  /* a linha que espera e a que chegou têm chaves diferentes: a barra enche quando a cidade aparece, e não de novo a cada atualização */
  Telas.corpos($('cdsTab'),ordena(C,$('cdsOrdem').value).map(c=>[c.id+(c.carregando?'|espera':''),linha(c,todasFalharam)]));
  poe($('cdsPe'),pe(C));$('cdsTab').classList.toggle('sem-pe',!$('cdsPe').innerHTML);
  if(pediu&&!HP.size){pediu=false;Telas.avisar(erro?'Ainda sem conexão.':C.some(c=>c.falhou||c.indisponivel)?'Nem todas as cidades atualizaram.':'Dados atualizados.')}
}
return{desenha,puras:{dados,ordena,linha,pe,soma}};
})();
