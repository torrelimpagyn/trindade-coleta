/* Consulta de endereço (consulta.html): a cidade, a rua e a resposta em texto, com um mapa pequeno embaixo.
   Dados: consulta_dados.json de cada cidade (ruas, setores, dias e a hora medida em cada ponto), que abre sem login; e o arquivo do dia
   do painel (rotas de hoje e última coleta de cada rua), que só abre com login. As peças da tela vêm de telas.js (window.Telas).
   As regras de cálculo estão em QR e em abreRuas; o que monta a resposta é resposta(), que não mexe na tela. */
window.Endereco=(()=>{
'use strict';
const{esc,plural}=Telas;
// ---------- cidade (a mesma escolhida no painel)
const CIDADES = [{s:'trindade',n:'Trindade',p:'',uf:'GO'},{s:'anapolis',n:'Anápolis',uf:'GO'},{s:'araguari',n:'Araguari',uf:'MG'},{s:'ariquemes',n:'Ariquemes',uf:'RO'},{s:'cidade-ocidental',n:'Cidade Ocidental',uf:'GO'},{s:'jandira',n:'Jandira',uf:'SP'},{s:'jatai',n:'Jataí',uf:'GO'},{s:'luziania',n:'Luziânia',uf:'GO'},{s:'pirenopolis',n:'Pirenópolis',uf:'GO'},{s:'santa-vitoria',n:'Santa Vitória',uf:'MG'},{s:'timoteo',n:'Timóteo',uf:'MG'},{s:'valparaiso',n:'Valparaíso',g:'Valparaíso de Goiás',uf:'GO'}];
const preDe = c => c.p != null ? c.p : 'c/' + c.s + '/';
const EPOCA = new Date(2026, 0, 1).getTime();
let DD = null, ULT = null;   // DD: o arquivo do painel da cidade aberta (rotas de hoje e hora de sempre de cada rota); ULT: a última passagem em cada rua
const NOMEDIA = ['domingo','segunda-feira','terça-feira','quarta-feira','quinta-feira','sexta-feira','sábado'];
const norm = s => (s||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
function decodeGrid(g){
  const col = g.col, out = []; let si = 0, i = 0, j = 0;
  for (let k = 0; k < col.si.length; k++){
    const nsi = k ? si + col.si[k] : col.si[0], ni = k ? i + col.i[k] : col.i[0];
    const nj = (k && ni === i && nsi === si) ? j + col.j[k] : col.j[k];
    si = nsi; i = ni; j = nj; const m = col.med[k];
    out.push([i, j, si, m, m - col.d20[k], m + col.d80[k], col.n[k]]);
  }
  g.c = out; return g;
}
/*QR:ini*/
// ---------- regras novas: funções puras, sem tela e sem relógio (quem chama passa a hora)
// Horas em minutos do dia. O dia da coleta vira às 04:00: a madrugada continua o dia anterior (01:00 = 1500).
const QR = (() => {
  const mm = t => { const m = /(\d{1,2}):(\d{2})\s*$/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; };
  const op = m => m == null ? null : m < 240 ? m + 1440 : m;
  const hc = m => { m = ((Math.round(m) % 1440) + 1440) % 1440; return String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  const durTxt = m => { m = Math.round(m); return m < 60 ? m + ' min' : Math.floor(m / 60) + 'h' + String(m % 60).padStart(2, '0'); };
  const difMin = (a, b) => ((a - b + 720) % 1440 + 1440) % 1440 - 720;   // quanto a hora a passa da hora b, atravessando a meia-noite
  // cor do setor: S = segunda, quarta e sexta; T = terça, quinta e sábado; D = seis ou sete dias; O = qualquer outra combinação
  const grupoDias = dow => { const d = [...new Set(dow || [])].sort((a, b) => a - b).join(''); return d.length >= 6 ? 'D' : d === '024' ? 'S' : d === '135' ? 'T' : 'O'; };
  // uma rota do arquivo do painel (D.S) resumida: ag = aguardando, ex = em execução, fi = finalizada (95% ou mais), in = incompleta
  // A situação é a mesma do painel: sitPainel repete, com os dados passados em D, as regras stK, rastro, idade, outraRota, naGar,
  // dentroAnel e pertoAnel do index.html (a consulta é sempre o dia de hoje). Há teste que compara as duas.
  const minsP = t => { const m = /(\d{1,2}):(\d{2})/.exec(t || ''); return m ? +m[1] * 60 + +m[2] : null; }, nvP = v => String(v || '').trim().replace(/\s+/g, ' ');
  const SEGS = new WeakMap();   // trechos de cada caminhão em cada rota, calculados uma vez por arquivo
  function sitPainel(s, D){
    D = D || {};
    const pct = Math.round(s.vp != null ? s.vp : Math.max(s.pgps != null ? s.pgps : 0, s.nc ? 0 : s.pct || 0));
    if (!(s.sit !== 'AGUARDANDO' || s.pct > 0 || (s.gps || []).length > 0)) return 'ag';
    if (D.at === 'final') return pct >= 95 ? 'fi' : 'in';
    const idade = t => { const a = minsP(D.at), b = minsP(t); if (a == null || b == null) return null;
      const m = /(\d{1,2})\/(\d{1,2})/.exec(t || ''); if (m){ const [y, mo, da] = String(D.dia).split('-').map(Number); if (![0, 1].some(k => { const x = new Date(y, mo - 1, da + k); return x.getDate() === +m[1] && x.getMonth() + 1 === +m[2]; })) return 9999; }
      let d = a - b; if (d < -120) d += 1440; return d; };
    const velho = (t, lim) => { const d = idade(t); return (d == null ? 99 : d) > lim; };
    const dentro = (p, r) => { let ok = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++){ const [y1, x1] = r[i], [y2, x2] = r[j]; if ((y1 > p[0]) !== (y2 > p[0]) && p[1] < (x2 - x1) * (p[0] - y1) / (y2 - y1) + x1) ok = !ok; } return ok; };
    const perto = (p, r, m) => { const C = Math.cos(p[0] * Math.PI / 180); for (let i = 0; i < r.length; i++){ const a = r[i], b = r[(i + 1) % r.length], bx = (b[1] - a[1]) * 111320 * C, by = (b[0] - a[0]) * 110574, px = (p[1] - a[1]) * 111320 * C, py = (p[0] - a[0]) * 110574, L2 = bx * bx + by * by, t = L2 ? Math.max(0, Math.min(1, (px * bx + py * by) / L2)) : 0; if (Math.hypot(px - t * bx, py - t * by) <= m) return true; } return false; };
    const naGar = p => { const g = D.garagem; if (!g || !p) return false; return Math.hypot((p[0] - g[0]) * 110574, (p[1] - g[1]) * 111320 * Math.cos(g[0] * Math.PI / 180)) <= 300; };
    const noSetor = () => (s.ring || []).some(r => dentro(s.pos, r) || perto(s.pos, r, 150));
    const segs = () => { let M = SEGS.get(D); if (M) return M; M = {}; SEGS.set(D, M);
      (D.S || []).forEach(x => (x.gps || []).forEach(g => { let a = minsP(g[1]), b = minsP(g[2]); if (a == null) return; if (a < 240) a += 1440; if (b == null) b = a; if (b < 240) b += 1440; while (b < a) b += 1440; const k = nvP(g[0]); (M[k] = M[k] || []).push({ s: x.s, a, b }); })); return M; };
    const outra = () => { const M = segs(); let algum = false;
      for (const g of s.gps || []){ const L = M[nvP(g[0])] || [], meu = L.filter(x => x.s === s.s); if (!meu.length) continue; const a0 = Math.max(...meu.map(x => x.a));
        if (!L.some(x => x.s !== s.s && x.a > a0 + 5 && !velho(hc(x.b), 30))) return false; algum = true; } return algum; };
    const rastro = () => {
      if (s.zf === undefined && s.uset === undefined){ if (!s.pos || !(s.ring || []).length) return null; const d = idade(s.ult); if (d != null && d > 30) return 'saiu'; return !naGar(s.pos) && noSetor() ? 'ex' : 'saiu'; }
      const du = s.uset != null ? idade(s.uset) : null;
      if (s.zf === 'setor' && du != null && du <= 15) return 'ex';
      if (s.zf === 'garagem' || s.volta) return s.uset == null ? 'nunca' : 'saiu';
      if (outra()) return s.uset == null ? 'nunca' : 'saiu';
      if (s.pos && !naGar(s.pos) && !velho(s.ult, 15) && noSetor()) return 'ex';
      if (du != null && du <= 30) return 'ex';
      if (du != null && s.atp && du <= 120) return 'ex';
      if (s.uset == null) return !velho(s.ugps, 30) ? 'ainda' : 'nunca';
      return 'saiu'; };
    let r;
    if (s.sit === 'GPS'){ const d = idade(s.fim_gps); r = d != null && d <= 30 ? 'ex' : 'saiu'; }
    else if (s.pe && s.sit === 'EXECUTADO') r = (s.pe.t === 'coleta' || s.pe.t === 'setor') && !velho(s.pe.u, 30) ? 'ex' : 'saiu';
    else { r = rastro(); if (r == null) r = s.sit === 'ATIVO' ? 'ex' : 'saiu'; }
    return r === 'ex' || r === 'ainda' ? 'ex' : r === 'nunca' && !(pct > 0) ? 'ag' : pct >= 95 ? 'fi' : 'in';
  }
  function rotaHoje(r, cm, D){
    if (!r) return null;
    const pct = Math.round(r.vp != null ? r.vp : Math.max(r.pgps != null ? r.pgps : 0, r.nc ? 0 : r.pct || 0)), k = sitPainel(r, D);
    return { k, pct, eta: k === 'ex' ? mm(r.eta) : null, fim: mm(r.uset) != null ? mm(r.uset) : mm(r.ult), cm: cm ? mm(cm[0]) : null };
  }
  // Rota fora da programação (repasse, caminhão sem macro): só vale para o ponto por onde o caminhão já passou; no resto do setor segue o dia de coleta de sempre
  const rotaDoPonto = (linha, rota, passou) => linha && linha.fp && !passou ? null : rota;
  const estadoTxt = r => r.k === 'ag' ? 'Aguardando' : r.k === 'ex' ? 'Em execução, ' + r.pct + '%' : (r.k === 'fi' ? 'Finalizada' : 'Incompleta') + (r.fim != null ? ' às ' + hc(r.fim) : '') + ', ' + r.pct + '%';
  const COMUM = ['um domingo comum', 'uma segunda comum', 'uma terça comum', 'uma quarta comum', 'uma quinta comum', 'uma sexta comum', 'um sábado comum'];
  // A resposta de hoje para um ponto (ponto: true) ou para o setor inteiro (ponto: false).
  // e = { agora, dsem (0 = domingo), setor: { code, ini, fim }, hp: { med, p20, p80 } ou null, ponto, diaTem, proxHoje, proxTxt,
  //       ontem: true quando a resposta é a da coleta que começou ontem (diaColeta com recuo 1),
  //       rota: saída de rotaHoje ou null, passou: saída de passagem ou null,
  //       semRegistro: true quando não há como saber se o caminhão passou no ponto (painel sem o registro das ruas, ponto longe de rua),
  //       parado: hora do último dado ("13:54") quando ele tem mais de 20 min, senão null }
  // Atraso de hoje = fim previsto da rota menos a hora em que ela costuma terminar neste dia da semana.
  // Lixo: até 30 min antes do começo da faixa de sempre; se esse horário já passou e o caminhão não, vale a previsão de hoje menos 30 min.
  function respostaHoje(e){
    const s = e.setor, hp = e.hp, r = e.rota, ag = op(e.agora), lim0 = hp ? hp.p20 - 30 : s.ini != null ? s.ini - 30 : null;
    // hora de sempre depois da meia-noite: "amanhã, perto das 00:07" seria lido como daqui a pouco, mas é a noite de amanhã
    const vira = hp && hp.med >= 1440 && hp.med < 1680;
    const prox = () => 'A próxima é ' + e.proxTxt.charAt(0).toLowerCase() + e.proxTxt.slice(1) + (vira ? ' à noite' : '') + (hp ? ', perto das ' + hc(hp.med) : '') + '.';
    const lixoProx = lim0 == null ? null : ['Na próxima coleta, pôr o lixo até', hc(lim0)], lixoAte = lim0 == null ? null : ['Pôr o lixo na rua até', hc(lim0)];
    const lixoJa = ['Pôr o lixo na rua', 'Agora, o caminhão ainda não passou'], aindaDa = lim0 != null && lim0 >= ag;
    const sabe = e.ponto && !e.semRegistro;   // dá para dizer se o caminhão passou neste ponto
    let o;
    if (e.passou) o = { placa: e.passou.ontem ? 'Já passou, ontem às ' + hc(e.passou.min) : 'Já passou hoje, às ' + hc(e.passou.min), cor: 'ok', lixo: lixoProx,
      sub: !r ? '' : r.k === 'fi' || r.k === 'in' ? 'O setor ' + s.code + ' terminou' + (r.fim != null ? ' às ' + hc(r.fim) : '') + ', com ' + r.pct + '%.' : r.k === 'ex' ? 'O setor ' + s.code + ' está com ' + r.pct + '%.' : '' };
    // sem a rota do dia, depois da faixa de sempre: não dá para saber se passou, mas não é mais hora de mandar pôr o lixo na rua
    // (na coleta que começou ontem a faixa se compara no eixo dela; nos outros casos, com o relógio: à 01:00 o caminhão de hoje ainda vem)
    // na coleta que começou ontem, "pôr o lixo até HH:MM" só vale se essa hora ainda não passou: senão seria lida como a noite de hoje
    else if (!r) o = e.proxHoje ? (hp && (e.ontem ? ag : e.agora) > hp.p80 ? { placa: 'Tem coleta aqui hoje', sub: 'Costuma passar perto das ' + hc(hp.med) + '. A esta hora o caminhão já costuma ter passado.', cor: 'ex', lixo: null }
      : { placa: 'Tem coleta aqui hoje', sub: hp ? 'Costuma passar ' + (vira && !e.ontem && e.agora < 240 ? 'à noite, ' : '') + 'perto das ' + hc(hp.med) + '.' : 'O período de coleta vai das ' + hc(s.ini) + ' às ' + hc(s.fim) + '.', cor: 'ex', lixo: e.ontem && !aindaDa ? null : lixoAte })
      : { placa: e.diaTem ? 'O período de coleta de hoje terminou' : 'Hoje não tem coleta aqui', sub: prox(), cor: 'ag', lixo: lixoProx };
    else if (r.k === 'fi' || r.k === 'in') { const fim = (r.fim != null ? ' às ' + hc(r.fim) : '') + ', com ' + r.pct + '%.';
      o = sabe ? { placa: 'Sem registro de passagem hoje', sub: 'O setor ' + s.code + ' foi encerrado' + fim, cor: 'ag', lixo: lixoProx }
        : { placa: r.k === 'fi' ? 'Já passou hoje' : 'Coleta encerrada hoje', sub: 'O setor terminou' + fim, cor: r.k === 'fi' ? 'ok' : 'ag', lixo: lixoProx }; }
    // dado velho: a rota pode ter andado desde então, a resposta conta o que se sabia e não afirma nem prevê
    else if (e.parado) o = { placa: 'Sem dados novos desde as ' + e.parado, cor: 'ag', lixo: aindaDa ? lixoAte : null,
      sub: r.k === 'ag' ? 'Naquela hora o caminhão ainda não tinha começado a rota.' : 'Naquela hora o setor ' + (e.ponto ? s.code + ' ' : '') + 'estava com ' + r.pct + '%' + (sabe ? ' e o caminhão ainda não tinha passado aqui.' : '.') };
    else if (r.k === 'ag') { const tarde = ag > (hp ? hp.p80 : s.fim);
      o = { placa: 'Ainda não passou hoje', sub: 'O caminhão ainda não começou a rota' + (tarde ? ' e o horário de sempre já passou.' : '.'), cor: tarde ? 'ba' : 'ag', lixo: aindaDa ? lixoAte : lixoJa }; }
    else { const fimTxt = 'O setor ' + (e.ponto ? s.code + ' ' : '') + 'está com ' + r.pct + '%' + (r.eta != null ? ' e deve terminar às ' + hc(r.eta) + '.' : '.');
      if (!sabe) o = { placa: 'Coleta em andamento', sub: fimTxt, cor: 'ex', lixo: aindaDa ? lixoAte : null };
      // a previsão de fim fica na volta de 12 h em torno de agora: 04:35 vista às 22:40 é a madrugada que vem, 16:30 vista às 16:40 já passou
      else { const atraso = r.eta != null && r.cm != null ? difMin(r.eta, r.cm) : null, eta = r.eta == null ? null : ag + difMin(r.eta, ag);
        let prev = hp && atraso != null ? hp.med + (atraso > 15 ? atraso : 0) : null, ate = false;
        if (prev != null && eta != null && prev > eta) { prev = eta; ate = true; }   // o ponto não pode ficar para depois do fim previsto da rota
        if (prev == null) o = { placa: 'Ainda não passou hoje', sub: fimTxt, cor: 'ex', lixo: aindaDa ? lixoAte : lixoJa, atraso };
        else if (prev <= ag) o = { placa: 'Ainda não passou hoje', sub: 'O horário de sempre já passou e o caminhão ainda não. ' + fimTxt, cor: 'ba', lixo: lixoJa, atraso };
        else { const lim = Math.min(lim0, prev - 30);
          o = { placa: 'Ainda não passou hoje', sub: 'Deve passar ' + (ate ? 'até as ' : 'perto das ') + hc(prev) + '. A rota está ' + (atraso > 15 ? durTxt(atraso) + ' atrás de ' : 'no ritmo de ') + COMUM[e.dsem] + '.', cor: atraso > 15 ? 'ba' : 'ex', atraso, prev,
            lixo: lim >= ag ? ['Pôr o lixo na rua até', hc(lim)] : prev - 30 - ag > 10 ? ['Pôr o lixo na rua', 'Ainda dá tempo, até ' + hc(prev - 30)] : ['Pôr o lixo na rua', 'Agora, o caminhão está perto'] }; } } }
    return { placa: o.placa, sub: o.sub, cor: o.cor, atraso: o.atraso != null ? o.atraso : null, prev: o.prev != null ? o.prev : null, lixo: e.ponto ? o.lixo : lim0 == null ? null : ['No dia da coleta, pôr o lixo até', hc(lim0)] };   // setor inteiro: sem falar de agora, como sempre foi
  }
  // régua das horas: começa e termina em múltiplos de 3 h, com pelo menos 6 h; x(m) = posição em % (0 a 100)
  // semVolta: a hora de agora não dá a volta da meia-noite (madrugada em que a coleta é só a de hoje à noite: 01:30 não está dentro da faixa)
  function regua(e){
    const ini = Math.min(e.ini, e.p20 != null ? e.p20 : e.ini), fim = Math.max(e.fim, e.p80 != null ? e.p80 : e.fim, e.prev != null ? e.prev : e.fim);
    const a = Math.floor(ini / 180) * 180; let b = Math.ceil(fim / 180) * 180; if (b - a < 360) b = a + 360;
    const horas = []; for (let t = a; t <= b; t += 180) horas.push((t / 60) % 24);
    let agora = e.agora; if (agora != null && agora < a && !e.semVolta) agora += 1440; if (agora == null || agora < a || agora > b) agora = null;
    return { a, b, horas, agora, x: m => Math.round(10000 * (Math.min(b, Math.max(a, m)) - a) / (b - a)) / 100 };
  }
  // Passagem do caminhão na rua: vale para hoje se foi no dia de coleta de agora, que começa às 04:00 (antes disso é da rota de ontem).
  // t e agora em minutos de relógio contados da mesma meia-noite (a página usa 01/01/2026). Devolve { min, ontem } ou null.
  function passagem(t, agora){
    if (!t || agora == null) return null;
    const base = Math.floor((agora - 240) / 1440) * 1440 + 240;
    return t >= base ? { min: ((t % 1440) + 1440) % 1440, ontem: Math.floor(t / 1440) !== Math.floor(agora / 1440) } : null;
  }
  // minutos sem dado novo, como o atraso() do painel: dia e hora do arquivo contra agora (minutos de Date.UTC no horário de Brasília)
  function atrasoDados(dia, at, agora){
    if (!dia || !at || !/^\d\d:\d\d$/.test(at) || agora == null) return 0;
    const [y, mo, da] = dia.split('-').map(Number), [h, m] = at.split(':').map(Number); let t = Date.UTC(y, mo - 1, da, h, m) / 60000; if (h < 4) t += 1440;
    return Math.max(0, Math.round(agora - t));
  }
  // Dia da coleta de um setor. Da 00:00 às 03:59 a resposta é a da coleta que começou ontem (recuo = 1) só quando as três coisas valem:
  // ontem foi dia de coleta do setor; o setor (fim do período) ou o ponto (p80, fim da faixa de sempre) costuma ser atendido depois das 24:00;
  // e essa hora ainda não passou. Fora disso vale o dia do calendário. Sem isso a consulta sem acesso dizia "Hoje não tem coleta aqui"
  // na madrugada em que o caminhão de ontem à noite está passando (em Trindade o período é fixo até 23:20: quem decide é a faixa do ponto).
  // dows = dias de coleta (0 = domingo); agora = minutos do relógio. Devolve o dia da semana da coleta e a hora no eixo dela.
  // É a única decisão do dia: a placa, a próxima coleta, a frase "já costuma ter passado", o lixo e a marca "hoje" da faixa dos dias saem dela.
  const fimDe = (fim, p80) => p80 != null && (fim == null || p80 > fim) ? p80 : fim;
  function diaColeta(dows, fim, agora, dsem, p80){
    const f = fimDe(fim, p80), ontem = (dsem + 6) % 7;
    return agora < 240 && f != null && f > 1440 && agora + 1440 <= f && dows.includes(ontem) ? { dsem: ontem, min: agora + 1440, recuo: 1 } : { dsem, min: agora, recuo: 0 };
  }
  const temHoje = (dows, fim, agora, dsem, p80) => dows.includes(diaColeta(dows, fim, agora, dsem, p80).dsem);
  // Próxima coleta (a regra de sempre, a partir do dia da coleta): { k, d, hoje }, com k = dias contados de hoje no calendário e d = dia da semana; null se o setor não tem dia.
  function proximaDe(dows, fim, agora, dsem, p80){
    const o = diaColeta(dows, fim, agora, dsem, p80);
    for (let k = 0; k < 8; k++){
      const d = (o.dsem + k) % 7;
      if (!dows.includes(d)) continue;
      if (k === 0 && !o.recuo && fim != null && o.min > fimDe(fim, p80)) continue;   // a de hoje só acaba depois do período e da faixa de sempre do ponto; na de ontem (recuo) a hora ainda está dentro dela
      const kc = Math.max(0, k - o.recuo);
      return { k: kc, d, hoje: kc === 0 };
    }
    return null;
  }
  // linha "Próxima coleta": com a rota de hoje aguardando ou rodando e sem passagem aqui, a próxima é hoje, mesmo depois do fim do período do setor
  const proxTxt = (txt, rota, passou) => rota && (rota.k === 'ag' || rota.k === 'ex') && !passou ? 'Hoje' : txt;
  // a lista de sugestões só abre com a resposta do pedido atual e com o campo de busca ainda em foco
  const podeAbrirSug = (pedido, atual, foco) => pedido === atual && !!foco;
  return { grupoDias, hc, durTxt, difMin, rotaHoje, rotaDoPonto, estadoTxt, respostaHoje, regua, passagem, atrasoDados, proxTxt, podeAbrirSug, diaColeta, temHoje, proximaDe };
})();
/*QR:fim*/
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const dataDe = t => new Date(+t.slice(0, 4), t.slice(5, 7) - 1, +t.slice(8, 10));
// agora, no relógio de Brasília (o dos dados), qualquer que seja o fuso do aparelho: em Rondônia é uma hora a mais que o relógio de lá
function agoraBR(){ const p = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date()), g = t => +p.find(x => x.type === t).value; return new Date(g('year'), g('month') - 1, g('day'), g('hour'), g('minute')); }
// a rota de hoje só vale se o arquivo do painel for do dia de agora (o dia da coleta vira às 04:00)
const diaRotas = () => DD && DD.dia && Array.isArray(DD.S) && DD.dia === iso(new Date(agoraBR() - 4 * 36e5)) ? DD.dia : null;
// dados parados: o mesmo limite do painel (20 min sem dado novo), com a hora de Brasília, como lá
const PARADO = 20;
const minBRT = () => { const d = agoraBR(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) / 60000; };
const parado = () => diaRotas() && DD.at !== 'final' && QR.atrasoDados(DD.dia, DD.at, minBRT()) > PARADO ? DD.at : null;
/* As regras de uma cidade, sobre o consulta_dados.json dela: C = o arquivo, CX = a cidade. Devolve o que a tela usa. */
function abreRuas(C, CX){
decodeGrid(C.grid);
const TRI = CX.s === 'trindade';
const JAN = { MATUTINO: [240, 740], MANHA: [240, 740], DIURNO: [420, 1020], INTEGRAL: [420, 1320], VESPERTINO: [900, 1400], TARDE: [780, 1140], NOTURNO: [1140, 1680] };
C.sectors.forEach(s => { if (TRI){ if (s.turno === 'MATUTINO'){ s.ini = 240; s.fim = 740; } else { s.ini = 900; s.fim = 1400; } } else if (s.ini == null || s.fim == null){ [s.ini, s.fim] = JAN[s.turno] || [420, 1020]; } });
const SEC = Object.fromEntries(C.sectors.map(s => [s.code, s]));
const turnoTxt = s => ({ MATUTINO: 'Manhã', MANHA: 'Manhã', DIURNO: 'Diurno', INTEGRAL: 'Integral', VESPERTINO: 'Tarde', TARDE: 'Tarde', NOTURNO: 'Noturno' })[s.turno] || (s.turno ? s.turno[0] + s.turno.slice(1).toLowerCase() : '');
const jsDows = s => s.dow.map(d => (d + 1) % 7);          // 0=domingo
function proxima(s, p80){
  // a conta é de QR.proximaDe (igual à de sempre, menos na madrugada da coleta que começou ontem); aqui só o texto. p80 = fim da faixa de sempre do ponto
  const now = agoraBR(), p = QR.proximaDe(jsDows(s), s.fim, now.getHours()*60 + now.getMinutes(), now.getDay(), p80);
  if (!p) return {txt:'—'};
  if (p.k === 0) return {txt:'Hoje', hoje:true};
  if (p.k === 1) return {txt:'Amanhã'};
  const d = p.d, dt = new Date(now); dt.setDate(now.getDate()+p.k);
  return {txt: NOMEDIA[d][0].toUpperCase()+NOMEDIA[d].slice(1) + ` (${String(dt.getDate()).padStart(2,'0')}/${String(dt.getMonth()+1).padStart(2,'0')})`};
}
// ---------- geometria
function inRing(y, x, r){ let ins=false; for(let i=0,j=r.length-1;i<r.length;j=i++){ const yi=r[i][0],xi=r[i][1],yj=r[j][0],xj=r[j][1]; if(((yi>y)!==(yj>y))&&(x<(xj-xi)*(y-yi)/(yj-yi)+xi)) ins=!ins; } return ins; }
const BB = {}; C.sectors.forEach(s => { const f = s.rings.flat(); BB[s.code] = [Math.min(...f.map(p=>p[0])),Math.max(...f.map(p=>p[0])),Math.min(...f.map(p=>p[1])),Math.max(...f.map(p=>p[1]))]; });
function setoresEm(la, lo){ return C.sectors.filter(s => { const b = BB[s.code]; return !(la<b[0]||la>b[1]||lo<b[2]||lo>b[3]) && s.rings.some(r => inRing(la, lo, r)); }); }
// ---------- horário no ponto (GPS dos caminhões)
const G = C.grid, GI = new Map();
G.c.forEach(e => GI.set(e[0]+','+e[1]+','+e[2], e));
function horaPonto(la, lo, s){
  const si = C.codes.indexOf(s.code); const i0 = Math.floor((la-G.lat0)/G.dla), j0 = Math.floor((lo-G.lon0)/G.dlo);
  let best = null;
  for (let r = 0; r <= 3 && !best; r++){
    const cand = [];
    for (let di=-r; di<=r; di++) for (let dj=-r; dj<=r; dj++){ const e = GI.get((i0+di)+','+(j0+dj)+','+si); if (e) cand.push(e); }
    if (cand.reduce((t,e)=>t+e[6],0) >= 6){ const n = cand.reduce((t,e)=>t+e[6],0); const w = e => e[6]/n;
      best = {med: cand.reduce((t,e)=>t+e[3]*w(e),0), p20: cand.reduce((t,e)=>t+e[4]*w(e),0), p80: cand.reduce((t,e)=>t+e[5]*w(e),0), n: Math.max(...cand.map(e=>e[6]))}; }
  }
  return best;
}
const relAbs = d => Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes()) - Date.UTC(2026, 0, 1)) / 60000);   // minutos de relógio desde 01/01/2026
function hojeDe(s, hp, ponto, ru){
  const n = agoraBR(), agora = n.getHours() * 60 + n.getMinutes(), dia = diaRotas(), linha = dia ? DD.S.find(x => String(x.s) === s.code) : null;
  // o dia da coleta é decidido uma vez (QR.diaColeta) e vale para a placa, a próxima coleta e a marca "hoje" da faixa dos dias (menos com a rota do dia, abaixo)
  const p80 = hp ? hp.p80 : null, dc = QR.diaColeta(jsDows(s), s.fim, agora, n.getDay(), p80), px = proxima(s, p80);
  const sabe = ru != null && !!ULT, passou = ponto && sabe && ULT[ru] ? QR.passagem(relAbs(new Date(EPOCA + ULT[ru] * 60000)), relAbs(n)) : null;
  const rota = QR.rotaDoPonto(linha, QR.rotaHoje(linha, linha ? (DD.cm || {})[s.code] : null, DD), passou);
  const tem = jsDows(s).includes(dc.dsem);
  // rota do dia ainda por passar aqui: a placa fala dela, e a marca "hoje" fica no dia dela (de madrugada é o dia anterior)
  const marca = rota && (rota.k === 'ag' || rota.k === 'ex') && !passou ? dataDe(dia).getDay() : dc.dsem;
  return { rota, px, tem, agora, passou, dc: marca, ontem: dc.recuo === 1, R: QR.respostaHoje({ agora, ontem: dc.recuo === 1, dsem: (dia ? dataDe(dia) : n).getDay(), setor: { code: s.code, ini: s.ini, fim: s.fim }, hp, ponto, diaTem: tem, proxHoje: !!px.hoje, proxTxt: px.txt, rota, passou, semRegistro: !sabe, parado: parado() }) };
}
// ---------- ruas do cadastro
const ST = C.streets.map((r, i) => ({ i, n: r[0], b: r[1], sec: r[2], g: r[3], r: palavras(r[0]), bp: palavras(r[1]) }));
{ const vezes = {}; ST.forEach(s => { vezes[s.n] = (vezes[s.n] || 0) + 1; }); ST.forEach(s => { s.dup = vezes[s.n] > 1; if (s.dup && !s.b) s.bp = palavras(SEM); }); }
function decG(str){ return str.split(';').map(part => { const a = part.split(',').map(x => parseInt(x, 36)); let la = 0, lo = 0; const o = []; for (let i = 0; i < a.length; i += 2){ la += a[i]; lo += a[i+1]; o.push([la/1e5, lo/1e5]); } return o; }); }
const linhas = s => s.l || (s.l = decG(s.g));
let RUAPTS = null;
function ruaPerto(la, lo){
  if (!RUAPTS){ RUAPTS = new Map(); ST.forEach(st => decG(st.g).forEach(l => l.forEach(p => { const k = Math.round(p[0]/0.0005)+','+Math.round(p[1]/0.0005); if (!RUAPTS.has(k)) RUAPTS.set(k, []); RUAPTS.get(k).push([p[0], p[1], st.i]); }))); }
  const k0 = [Math.round(la/0.0005), Math.round(lo/0.0005)]; let best = null, bd = 1e9; const cs = Math.cos(la*Math.PI/180);
  for (let di=-1; di<=1; di++) for (let dj=-1; dj<=1; dj++) for (const p of (RUAPTS.get((k0[0]+di)+','+(k0[1]+dj)) || [])){ const d = Math.hypot((p[0]-la)*110574, (p[1]-lo)*111320*cs); if (d < bd){ bd = d; best = p[2]; } }
  return bd <= 60 ? best : null;
}
function midPoint(lines, code){ const s = SEC[code]; const pts = lines.flat().filter(p => s.rings.some(r => inRing(p[0], p[1], r))); return pts.length ? pts[Math.floor(pts.length / 2)] : null; }
function metrosDaRua(s, la, lo){   // distância do ponto até a rua
  const cs = Math.cos(la * Math.PI / 180); let m = Infinity;
  linhas(s).forEach(l => l.forEach((p, i) => { const q = l[i + 1] || p, bx = (q[1] - p[1]) * 111320 * cs, by = (q[0] - p[0]) * 110574, px = (lo - p[1]) * 111320 * cs, py = (la - p[0]) * 110574, L2 = bx * bx + by * by, k = L2 ? Math.max(0, Math.min(1, (px * bx + py * by) / L2)) : 0; m = Math.min(m, Math.hypot(px - k * bx, py - k * by)); }));
  return m;
}
// ---------- limites da cidade para a busca no serviço de fora
const TODOS = C.sectors.flatMap(s => s.rings.flat()), LAS = TODOS.map(p => p[0]), LOS = TODOS.map(p => p[1]), lim = L => L.reduce((a, v) => [Math.min(a[0], v), Math.max(a[1], v)], [Infinity, -Infinity]), [Y0, Y1] = lim(LAS), [X0, X1] = lim(LOS);
const EXT = TRI ? '-49.67,-16.78,-49.35,-16.54' : [X0 - .05, Y0 - .05, X1 + .05, Y1 + .05].map(v => v.toFixed(3)).join(','),
      LOC = TRI ? '-49.49,-16.65' : ((X0 + X1) / 2).toFixed(4) + ',' + ((Y0 + Y1) / 2).toFixed(4);
const CNOME = CX.g || CX.n, CN = norm(CNOME), CRE = new RegExp('\\b' + norm(CX.n) + '\\b');
return { C, CX, SEC, G, jsDows, turnoTxt, proxima, setoresEm, horaPonto, hojeDe, ST, linhas, ruaPerto, midPoint, metrosDaRua, EXT, LOC, CNOME, CN, CRE };
}

/* ---------- procurar a rua pelo nome ---------- */
const ABREV={r:'rua',av:'avenida',ave:'avenida',al:'alameda',tv:'travessa',trav:'travessa',estr:'estrada',jd:'jardim',res:'residencial',cj:'conjunto',conj:'conjunto',st:'setor',vl:'vila'};
const TIPOS=/^(rua|avenida|alameda|travessa|estrada|praca|rodovia)$/,LIGA=/^(de|da|do|das|dos)$/,ehNumero=p=>/^\d+$/.test(p);
// palavras('R. das Acácias, nº 012-B') = ['rua','acacias','12','b']: sem acento, sem pontuação, sem "das", letra e número separados
function palavras(s){
  return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase()
    .replace(/\bn(?:[º°.]|o\.?(?=\s*\d))?\s*(?=\d)/g,' ').replace(/[^a-z0-9]+/g,' ').replace(/(\d)(?=[a-z])/g,'$1 ').replace(/([a-z])(?=\d)/g,'$1 ').trim().split(' ')
    .map((p,i)=>(p==='r'&&i>0?'':ABREV[p])||p.replace(/^0+(?=\d)/,''))
    .filter((p,i,l)=>p&&!LIGA.test(p)&&!(p==='e'&&i>0&&i<l.length-1&&!TIPOS.test(l[i-1])&&l[i-1]!=='quadra'&&!ehNumero(l[i-1])));   // "Rua E", "Quadra E" e "Rua 6E" ficam; "Pedro e Paulo" perde o "e"
}
const doNome=(p,i,ps)=>!TIPOS.test(p)||(i===1&&TIPOS.test(ps[0]));   // em "Rua da Praça", "praça" é nome
const temNome=ps=>ps.some(doNome);
const SEM='sem bairro';   // a rua sem bairro no cadastro que tem outra com o mesmo nome
const nomeDe=(r,casa)=>r.n+(casa!=null?', '+casa:'')+(r.b?', '+r.b:r.dup?', '+SEM:'');
function combinam(L,ps,parcial){
  return L.filter(r=>{
    let naRua=false;
    return ps.every((p,i)=>{
      const bate=w=>ehNumero(p)&&!parcial?w===p:w.startsWith(p);
      if(r.r.some(bate)){if(doNome(p,i,ps))naRua=true;return true}
      return r.bp.some(bate);
    })&&naRua;
  });
}
/* O número escrito pode ser do nome ("Rua 8"), do bairro ("Setor 2") ou da casa ("Rua das Acácias, 120"). A posição decide:
   logo depois do nome completo de uma rua, é o da casa. Quando sobra dúvida, as duas leituras vão para a lista. */
const comeca=(ps,nome)=>nome.length>0&&nome.length<=ps.length&&nome.every((p,i)=>p===ps[i]);
const semTipo=r=>TIPOS.test(r.r[0])?r.r.slice(1):[];
const nomeInteiro=(r,ps)=>comeca(ps,r.r)?r.r.length:comeca(ps,semTipo(r))?r.r.length-1:0;   // quantas palavras do começo são o nome completo da rua (com ou sem "rua"); 0 = não começa por ele
const noBairro=(r,ps)=>ps.every(p=>r.bp.some(w=>ehNumero(p)?w===p:w.startsWith(p)));
const doBairro=(r,ps,i)=>!!ps[i+1]&&r.bp.some((w,j)=>w===ps[i]&&(r.bp[j+1]||'').startsWith(ps[i+1]));   // em "Rua Nova, 2 Etapa", o 2 é do bairro
const tira=(ps,i)=>ps.slice(0,i).concat(ps.slice(i+1+(ps[i+1]&&/^[a-z]$/.test(ps[i+1])?1:0)));   // sem o número da casa e a letra dele
function comCasa(L,ps){   // nome completo + número + bairro; não havendo, nome completo + bairro + número. {ruas, i: lugar do número, colado} ou null
  for(const colado of [true,false])for(let i=ps.length-1;i>0;i--)if(ehNumero(ps[i])){
    const resto=tira(ps,i),ruas=L.filter(r=>{const n=nomeInteiro(r,ps);return n>0&&n<=i&&(n===i)===colado&&noBairro(r,resto.slice(n))&&!doBairro(r,ps,i)});
    if(ruas.length)return{ruas,i,colado};
  }
  return null;
}
function duvida(L,ps,nome){   // o número casou com outra rua, mas o que vem antes dele também é nome de rua, inteiro ou pela metade
  for(let i=ps.length-1;i>0;i--)if(ehNumero(ps[i])&&temNome(ps.slice(0,i))){
    const antes=ps.slice(0,i),depois=tira(ps,i).slice(i),outra=r=>!nome.includes(r);
    let ruas=L.filter(r=>outra(r)&&nomeInteiro(r,antes)===i);if(ruas.length)return{ruas,i,inteiro:true};
    ruas=combinam(L,antes).filter(r=>outra(r)&&antes.every(p=>r.r.some(w=>ehNumero(p)?w===p:w.startsWith(p)))&&noBairro(r,depois));if(ruas.length)return{ruas,i,inteiro:false};
  }
  return null;
}
// Devolve {ruas, exatas, casa, casaDe(rua)}: casaDe é null na rua em que o número faz parte do nome ou do bairro. null = ainda não dá para procurar.
function procurar(L,texto){
  let ps=palavras(texto),casa=null;const t=String(texto).trim();
  if(t.length<3||!temNome(ps))return null;
  const duas=(a,b,i,daCasa)=>({casa:ps[i],ruas:a.concat(b),exatas:a.concat(b),casaDe:r=>daCasa.includes(r)?ps[i]:null});
  let achadas=combinam(L,ps);
  const forte=r=>{const n=nomeInteiro(r,ps);return n>0&&noBairro(r,ps.slice(n))},fortes=achadas.filter(forte);
  let C=achadas.some(r=>nomeDe(r)===t)?null:comCasa(L,ps);
  if(C&&(C.colado?fortes.some(r=>doBairro(r,ps,C.i)):fortes.length))C=null;
  if(C&&C.colado){
    const n=ps[C.i],ate=ps.slice(0,C.i+1),longas=achadas.filter(r=>comeca(r.r,ate)||comeca(semTipo(r),ate)),outras=achadas.filter(r=>!C.ruas.includes(r));   // longas: o nome da rua continua com o número ("Rua A" e "Rua A12")
    const separado=new RegExp('(,|\\bn[º°o.]*)\\s*0*'+n+'(?!\\d)','i').test(t);
    if(longas.length&&!separado){
      if(new RegExp('[a-z]-?0*'+n+'(?!\\d)','i').test(t))C=null;   // "A12" escrito junto é nome
      else return duas(longas,C.ruas,C.i,C.ruas);
    }else if(outras.length&&!C.ruas.some(r=>comeca(ps,r.r)))return duas(C.ruas,outras,C.i,C.ruas);
  }
  if(C){casa=ps[C.i];ps=tira(ps,C.i);achadas=C.ruas}
  else if(achadas.length&&!fortes.length){const o=duvida(L,ps,achadas);if(o)return o.inteiro?duas(o.ruas,achadas,o.i,o.ruas):duas(achadas,o.ruas,o.i,o.ruas)}
  if(!achadas.length)for(let i=ps.length-1;i>=0;i--)if(ehNumero(ps[i])){
    const resto=tira(ps,i);
    if(temNome(resto)&&(achadas=combinam(L,resto)).length){casa=ps[i];ps=resto;break}   // sem achar, tenta o número anterior: o último pode ser do bairro
  }
  if(!achadas.length)achadas=combinam(L,ps,true);
  const pedido=ps.join(' '),igual=r=>pedido===r.r.concat(r.bp).join(' ')?2:pedido===r.r.join(' ')?1:0,melhor=Math.max(0,...achadas.map(igual));
  let exatas=melhor?achadas.filter(r=>igual(r)===melhor):achadas;
  if(exatas.length>1){const e=exatas.filter(r=>nomeDe(r,casa)===t);if(e.length===1)exatas=e}   // "Avenida 05" e "Avenida 5" no mesmo bairro: a escolhida na lista
  return{casa,ruas:achadas.map(r=>[igual(r),r]).sort((a,b)=>b[0]-a[0]).map(x=>x[1]),exatas,casaDe:()=>casa};
}

/* ---------- a resposta, sem tela ----------
   alvo = {rua: índice da rua ou null, casa, semNumero: 'nada' | 'rede', ponto: [lat, lon], titulo, lugar}
   acesso = 'fora' (sem login), 'outra' (login sem esta cidade), 'semDia' (login sem as telas Rotas e Cidades), 'carregando', 'falhou', 'semRuas' ou 'ok' */
const COLETA=s=>!/DESLOCAMENTO|DESCARTE/.test(s.code);   // cadastrados junto dos setores, mas não são rota de coleta
const maiuscula=t=>t.charAt(0).toUpperCase()+t.slice(1);
const doisD=n=>String(n).padStart(2,'0');
const diaMes=d=>doisD(d.getDate())+'/'+doisD(d.getMonth()+1);
function quando(m){
  const d=new Date(EPOCA+m*60000),hoje=agoraBR();hoje.setHours(0,0,0,0);
  const d0=new Date(d);d0.setHours(0,0,0,0);const dias=Math.round((hoje-d0)/864e5);
  return{txt:(dias===0?'Hoje':dias===1?'Ontem':maiuscula(NOMEDIA[d.getDay()])+', '+diaMes(d))+', às '+doisD(d.getHours())+':'+doisD(d.getMinutes()),dias};
}
const encerrou=H=>!!H.rota&&(H.rota.k==='fi'||H.rota.k==='in');
/* Próxima coleta. Vale a regra de sempre; quando a de hoje já acabou aqui (o caminhão passou, ou a rota encerrou), a próxima é a do dia seguinte de coleta. */
function proximaTxt(K,s,hp,H){
  const D=K.jsDows(s);if(!D.length)return'Sem dia de coleta no cadastro';
  if(!H.passou&&!encerrou(H))return QR.proxTxt(H.px.txt,H.rota,H.passou).replace(/ \((\d\d\/\d\d)\)$/,', $1');
  const n=agoraBR(),w=n.getDay(),madrugada=H.agora<240;   // antes das 04:00 a rota que acabou é a de ontem: a de hoje ainda vem
  const p=madrugada?QR.proximaDe(D,s.fim,240,w,hp?hp.p80:null):QR.proximaDe(D,-1,H.agora,w,null);
  if(!p)return'';
  const d=new Date(n);d.setDate(n.getDate()+p.k);
  return p.k===0?'Hoje':p.k===1?'Amanhã':maiuscula(NOMEDIA[p.d])+', '+diaMes(d);
}
function costuma(H,hp){
  if(!hp)return'Ainda não há medição do horário nesta rua';
  const faixa='entre '+QR.hc(hp.p20)+' e '+QR.hc(hp.p80),a=H.agora<240?H.agora+1440:H.agora;
  if(H.R.placa==='Ainda não passou hoje'&&a>hp.p80)return'Ainda não passou. Costuma ser '+faixa;
  return'Costuma passar '+(hp.p20>=1440?'depois da meia-noite, ':'')+faixa+(H.R.sub.includes('já costuma ter passado')?'. A esta hora já costuma ter passado':'');
}
function situacao(H,s,at){   // a rota hoje, em partes: a etiqueta, o que vem depois dela e a hora do dado, se ele está parado
  const r=H.rota;if(!r)return null;
  const sit=Telas.SITU[r.k],nome=Telas.SIT[sit].toLowerCase(),a=H.agora<240?H.agora+1440:H.agora;
  const mais=r.k==='fi'?(r.fim!=null?' às '+QR.hc(r.fim):''):r.k==='ag'?(a<s.ini?', o turno começa às '+QR.hc(s.ini):', o caminhão ainda não saiu'):', '+r.pct+'% coletado';
  return{sit,nome,mais,velho:at&&(r.k==='ex'||r.k==='ag')?' (dado das '+at+')':''};
}
function resposta(K,alvo,acesso){
  const st=alvo.rua!=null?K.ST[alvo.rua]:null,cid=K.CX.n,P=alvo.ponto,at=parado();
  const ru=st?st.i:P?K.ruaPerto(P[0],P[1]):null,perto=ru!=null?K.ST[ru]:null,naRua=perto&&perto.n+(perto.b?', '+perto.b:'');
  const o={titulo:st?st.n+(alvo.casa!=null?', '+alvo.casa:''):alvo.titulo,explica:'',trechos:[],ultima:null,
    lugar:st?(st.b?st.b+', ':'')+cid:alvo.lugar!=null?alvo.lugar:(naRua?'Perto de '+naRua+', ':'')+cid};
  const daRua=()=>st.sec.filter(([c])=>K.SEC[c]&&COLETA(K.SEC[c])).map(([c,parte])=>({s:K.SEC[c],pt:K.midPoint(K.linhas(st),c),parte}));
  let L=P?K.setoresEm(P[0],P[1]).filter(COLETA).map(s=>({s,pt:P,parte:null})):daRua(),vao=false;
  if(st&&P&&!L.length){const R=daRua();vao=R.reduce((n,x)=>n+x.parte,0)>=100;if(vao)L=R}   // a casa caiu entre os desenhos de dois setores, mas a rua é atendida inteira
  const um=L.length===1,este=st&&(!P||vao)?'Esta rua':st||alvo.lugar!=null?'Este endereço':'Este ponto',sem=alvo.semNumero;
  const nota=vao?'O número '+alvo.casa+' fica no limite do setor. ':!sem?'':sem==='rede'?'Não foi possível localizar o número '+alvo.casa+' agora. ':'O número '+alvo.casa+' não foi localizado. ';
  if(!L.length){o.explica=este+' fica fora da área de coleta domiciliar.';return o}
  if(!um){
    o.explica=nota+este+' é '+(este==='Esta rua'?'atendida':'atendido')+' por '+L.length+' rotas.'
      +(!P&&!sem&&L.some(x=>x.parte<100)?' Digite o número da casa para saber a sua.':'');
  }else if(nota)o.explica=nota+'A resposta vale para a rua toda.';
  o.trechos=L.map(({s,pt,parte})=>{
    const hp=pt?K.horaPonto(pt[0],pt[1],s):null,H=K.hojeDe(s,hp,um,ru);
    return{rota:s.code,s,H,ini:s.ini,fim:s.fim,trecho:um||parte==null?'':parte>=100?'Na rua toda':parte<1?'Em menos de 1% da rua':'Em '+parte+'% da rua',
      hoje:acesso==='ok'||acesso==='semRuas'?situacao(H,s,at):null,dias:s.dias,turno:K.turnoTxt(s)+', das '+QR.hc(s.ini)+' às '+QR.hc(s.fim),proxima:proximaTxt(K,s,hp,H),costuma:costuma(H,hp)};
  });
  if(ru!=null){
    const u=o.ultima={rotulo:st?'Última coleta nesta rua':'Última coleta na rua mais próxima',valor:'',detalhe:'',nada:true};
    if(acesso==='fora'){u.valor='Entre no painel para ver a última coleta';u.entrar=true}
    else if(acesso==='outra')u.valor='O seu acesso não inclui esta cidade';
    else if(acesso==='semDia')u.valor='O seu acesso não inclui as rotas do dia';
    else if(acesso==='carregando')u.valor='Carregando';
    else if(acesso==='falhou')u.valor='Não foi possível carregar agora';
    else if(!ULT)u.valor='O registro das ruas não está disponível agora';
    else if(!ULT[ru])u.valor='Sem registro nos últimos dias';
    else{const q=quando(ULT[ru]);u.valor=q.txt;u.nada=false;if(q.dias>=3)u.detalhe='há '+q.dias+' dias'}
    if(acesso==='ok'&&um&&o.trechos[0].H.R.placa==='Sem registro de passagem hoje')u.detalhe='A rota encerrou hoje sem registro nesta rua'+(u.detalhe?', '+u.detalhe:'');
  }
  return o;
}
/* Um fato por linha: o rótulo em cima, o valor embaixo, o detalhe por último. Tudo o que vem dos dados passa por esc aqui. */
function fato(rotulo,valor,detalhe,op){
  const k=op||{},h=`<span class="rotulo">${esc(rotulo)}</span><span class="valor${k.nada?' nada':''}">${esc(valor)}</span>`+(detalhe?`<span class="detalhe${k.tom?' '+k.tom:''}">${k.html?detalhe:esc(detalhe)}</span>`:'');
  return`<li>${k.href?`<a class="item fato" data-foco="${esc(k.foco||rotulo)}" href="${esc(k.href)}">${h}</a>`:`<div class="item fato">${h}</div>`}</li>`;
}
function hojeHtml(h){return h?`Hoje: <span class="sit s-${h.sit}">${esc(h.nome)}</span>${esc(h.mais+h.velho)}`:''}
const fatosTrecho=(t,cid,abre)=>fato('Rota',t.rota,hojeHtml(t.hoje),{html:true,href:abre&&t.hoje?Telas.link.rota(cid,t.rota):null})+fato('Dias de coleta',t.dias,t.turno)+fato('Próxima coleta',t.proxima,t.costuma);
const fatoUltima=(u,cid)=>u?fato(u.rotulo,u.valor,u.detalhe,{nada:u.nada,tom:'atencao',href:u.entrar?Telas.link.cidade(cid):null}):'';

/* ---------- a tela ---------- */
const $=i=>document.getElementById(i);
const VAGO={rua:null,casa:null,semNumero:'',ponto:null,titulo:'',lugar:null};
let CX=null,K=null,ALVO=null,ACESSO='carregando',FALHOU=false;   // cidade, ruas dela (null = ainda não chegaram), o que está respondido na tela, os dados do dia
let VEZ=0,CVEZ=0,HVEZ=0,HQ=0,espera=0,PENDE=null;                // cada pedido novo cancela a resposta do anterior; PENDE: o que fazer quando as ruas chegarem
const RUAS=new Map();                                            // cidades já abertas nesta visita
const LIMITE=6;                                                  // ruas na lista antes de "Mostrar todas"

function mostrar(html,anuncio){
  ALVO=null;soltaMapas();$('enSaida').innerHTML=html;$('enDiz').textContent=anuncio||'';mostraLocal();
}
function mostraLocal(){
  $('enLocal').hidden=!!$('enRua').value.trim()||$('enRua').disabled;   // é outro jeito de dizer onde: só com o campo vazio
}
const vazio=(titulo,texto,extra)=>`<div class="vazio"><h2>${esc(titulo)}</h2><p>${esc(texto)}</p>${extra||''}</div>`;
const esperando=t=>mostrar(`<p class="comeco">${esc(t)}</p>`,t);
function comeco(){
  if(!K){esperando('Carregando as ruas de '+CX.n+'.');return}
  if(COMECO===K){mostraLocal();return}   // já está na tela: o mapa continua como a pessoa deixou
  const ex=K.ST.find(r=>r.sec.length===1&&!r.dup&&/^Rua (das|dos|da|do) [A-Z]/.test(r.n))||K.ST.find(r=>r.sec.length)||K.ST[0];
  mostrar('<p class="comeco">Digite o nome da rua'+(ex?'. Exemplo: '+esc(ex.n):'')+'. Ou toque num ponto do mapa.</p>'
    +`<figure class="mapa mapa-cidade aberto"><div class="mapa-quadro"><div class="mapa-folha" id="enCidMapa" role="application" aria-label="Mapa das rotas de ${esc(CX.n)}"></div>`
    +'<div class="q-zoom"><button type="button" class="q-zoom-bt" data-zoom="1" aria-label="Aproximar">+</button><button type="button" class="q-zoom-bt" data-zoom="-1" aria-label="Afastar">&minus;</button></div></div>'
    +'<div class="toque" id="enCidToque" aria-live="polite"></div><button type="button" class="botao-texto" data-maior="">Abrir maior</button></figure>');
  COMECO=K;mapaCidade();
}
const nenhuma=()=>mostrar(vazio('Nenhuma rua com esse nome em '+CX.n,'Confira a grafia ou digite só uma parte do nome.'),'Nenhuma rua com esse nome em '+CX.n+'.');
function naoRespondeu(deNovo){
  mostrar(vazio('A busca não respondeu','Tente de novo.','<button type="button" class="botao claro" id="enDeNovo">Tentar de novo</button>'),'A busca não respondeu. Tente de novo.');
  $('enDeNovo').onclick=deNovo;
}
function linhasLista(L){   // L = [{nome, sub, dita, q, chave}]
  return'<ul class="lista lista-ruas">'+L.map(x=>`<li><a class="item" data-q="${esc(x.q)}"${x.chave?` data-chave="${esc(x.chave)}"`:''} href="${esc(url(x.q))}"><span class="item-txt">${x.dita?`<span class="so-leitor">${esc(x.dita)}, </span>`:''}<span class="item-nome">${esc(x.nome)}</span>${x.sub?`<span class="item-sub">${esc(x.sub)}</span>`:''}</span></a></li>`).join('')+'</ul>';
}
function listar(L,casaDe,todas){   // casaDe(rua) = o número da casa, ou null na rua em que ele é do nome
  const mesma=L.length>1&&L.every(r=>r.n===L[0].n),titulo=mesma?L[0].n+', em '+L.length+(L.every(r=>r.b)?' bairros':' lugares'):L.length+plural(L.length,' rua encontrada',' ruas encontradas');
  const vis=todas||L.length<=LIMITE+1?L:L.slice(0,LIMITE),sub=r=>r.b||(r.dup?'Sem bairro no cadastro':'');
  const mistas=L.some(r=>casaDe(r)!==casaDe(L[0])),nome=r=>r.n+(mistas&&casaDe(r)!=null?', '+casaDe(r):'');   // duas leituras do mesmo número: a lista mostra qual é qual
  mostrar(`<p class="quantas">${esc(titulo)}</p>`+linhasLista(vis.map(r=>({q:nomeDe(r,casaDe(r)),nome:mesma?sub(r):nome(r),sub:mesma?'':sub(r),dita:mesma?r.n:''})))
    +(vis.length<L.length?'<div class="outras"><button type="button" class="botao-texto" id="enTodas">Mostrar todas</button></div>':''),titulo);
  if($('enTodas'))$('enTodas').onclick=()=>{listar(L,casaDe,true);$('enSaida').querySelectorAll('a.item')[LIMITE].focus()};
}

/* Responde: o esqueleto é feito uma vez por endereço; cada lista de fatos é refeita sozinha quando o dado muda, e o mapa fica no lugar. */
function responde(alvo,foco){
  mostrar('');ALVO={...VAGO,...alvo};
  const o=resposta(K,ALVO,ACESSO),varios=o.trechos.length>1;
  $('enSaida').innerHTML=`<div class="resposta"><h2 class="rua-nome" id="enRuaT" tabindex="-1">${esc(o.titulo)}</h2><p class="rua-lugar">${esc(o.lugar)}</p>${o.explica?`<p class="explica">${esc(o.explica)}</p>`:''}`
    +o.trechos.map((t,i)=>`<section class="trecho"${varios?` aria-label="${esc('Rota '+t.rota)}"`:''}>${t.trecho?`<h3>${esc(t.trecho)}</h3>`:''}<ul class="lista" id="enF${i}"></ul>`
      +`<div>${varios?`<button type="button" class="botao-texto abre-mapa" aria-expanded="false" aria-controls="enM${i}">Ver no mapa</button>`:''}<figure class="mapa${varios?'':' aberto'}" id="enM${i}"><div class="mapa-quadro"><div class="mapa-folha" data-i="${i}" role="img" aria-label="${esc(o.titulo+' no setor da rota '+t.rota)}"></div></div>`
      +`<figcaption><ul class="legenda">${legenda(o.titulo,t.rota)}</ul><button type="button" class="botao-texto" data-maior="${i}">Abrir maior</button></figcaption></figure></div></section>`).join('')
    +(varios?'<ul class="lista ultima-geral" id="enU"></ul>':'')+'</div>';
  atualiza();
  $('enDiz').textContent='';
  olhaMapas();
  if(foco){$('enRua').blur();$('enRuaT').focus({preventScroll:true});if($('enBusca').getBoundingClientRect().top<0)scrollTo(0,0)}
}
const legenda=(titulo,rota)=>`<li>${ALVO.ponto?'<span class="ponto"></span>':'<span class="traco esta"></span>'}${esc(titulo)}</li><li><span class="traco setor"></span>setor da rota ${esc(rota)}</li>`;
function atualiza(){
  cabecalho();if(!ALVO||!K)return;
  const o=resposta(K,ALVO,ACESSO),varios=o.trechos.length>1,abre=ACESSO==='ok'||ACESSO==='semRuas'?TC.podeFuncao('painel'):false;
  o.trechos.forEach((t,i)=>Telas.poe($('enF'+i),fatosTrecho(t,CX.s,abre)+(varios?'':fatoUltima(o.ultima,CX.s))));
  if(varios){Telas.poe($('enU'),fatoUltima(o.ultima,CX.s));$('enU').hidden=!o.ultima}
}
const dataDoTopo=c=>Telas.dataLonga(iso(agoraBR()))+(c&&c.uf==='RO'?', horário de Brasília':'');   // Rondônia fica uma hora atrás
function cabecalho(){
  $('enDia').textContent=dataDoTopo(CX);
  const el=$('enHora'),p=parado();let h='',tom='';
  if(ACESSO==='ok'||ACESSO==='semRuas'){
    if(!diaRotas()){h='Sem dados de hoje';tom='atencao'}
    else if(DD.at==='final')h='Dia encerrado';
    else if(p){h='Sem dados novos desde '+esc(p)+', há '+Telas.dur(QR.atrasoDados(DD.dia,DD.at,minBRT()));tom='atencao'}
    else if(FALHOU){h='Sem conexão. Dados das '+esc(DD.at);tom='atencao'}
    else h='Atualizado às <b>'+esc(DD.at)+'</b>';
  }else if(ACESSO==='falhou'){h='Os dados de hoje não chegaram';tom='atencao'}
  Telas.poe(el,h);el.className=tom;
}

/* ---------- endereço com número (serviço de fora) ---------- */
const GEO='https://geocode.arcgis.com/arcgis/rest/services/World/GeocodeServer/',ESPERA=9000;
const semUF=t=>t.replace(/, (Goiás|Minas Gerais|Rondônia|São Paulo)(,.*)?$/,'');
const pede=u=>fetch(GEO+u,typeof AbortSignal!=='undefined'&&AbortSignal.timeout?{signal:AbortSignal.timeout(ESPERA)}:{}).then(r=>{if(!r.ok)throw new Error(r.status);return r.json()});
async function geocode(text,magicKey){   // {la, lo, t: endereço, tipo} ou null; rejeita se o serviço não respondeu
  const j=await pede(`findAddressCandidates?f=json&countryCode=BRA&maxLocations=1&outFields=Match_addr,Addr_type&location=${K.LOC}&searchExtent=${encodeURIComponent(K.EXT)}&SingleLine=${encodeURIComponent(text)}`+(magicKey?`&magicKey=${encodeURIComponent(magicKey)}`:''));
  const c=(j.candidates||[])[0];return c?{la:c.location.y,lo:c.location.x,t:c.address||'',tipo:(c.attributes||{}).Addr_type||''}:null;
}
const comCidade=(K,t)=>t+(K.CRE.test(norm(t))?'':', '+K.CNOME+', '+K.CX.uf);
async function sugestoes(q){
  const j=await pede(`suggest?f=json&countryCode=BRA&maxSuggestions=6&location=${K.LOC}&searchExtent=${encodeURIComponent(K.EXT)}&text=${encodeURIComponent(q+(K.CRE.test(norm(q))?'':' '+K.CNOME+' '+K.CX.uf))}`);
  return(j.suggestions||[]).filter(s=>norm(s.text).includes(K.CN));
}
/* O que o serviço devolveu é mesmo o que foi pedido? Sem achar, ele responde com a cidade ou com uma rua parecida. */
function serve(K,r,pedido){
  if(!r||/^(Locality|Postal|PostalExt|PostalLoc|Country)$/.test(r.tipo))return false;
  const nome=palavras(r.t.split(',')[0]),cid=palavras(K.CNOME);
  if(!palavras(pedido).some(p=>!TIPOS.test(p)&&!cid.includes(p)&&nome.includes(p)))return false;
  return norm(r.t).includes(K.CN)||K.setoresEm(r.la,r.lo).some(COLETA);
}
const comNumero=r=>!r.tipo||!/^(StreetName|Locality|Postal|PostalExt|PostalLoc|Country)$/.test(r.tipo);   // achou só a rua: o ponto é o meio dela, não a casa
async function pontoDaCasa(K,st,casa){   // {ponto} ou {semNumero}
  let rede=0;
  for(const b of st.b?[', '+st.b,'']:['']){
    try{const r=await geocode(comCidade(K,st.n+', '+casa+b));if(r&&comNumero(r)&&K.metrosDaRua(st,r.la,r.lo)<=150)return{ponto:[r.la,r.lo]}}
    catch(e){rede++;break}
  }
  return{semNumero:rede?'rede':'nada'};
}
function alvoDeFora(K,r){   // "Rua X, 120, Bairro, Cidade" vira o título e o lugar
  const p=semUF(r.t).split(',').map(x=>x.trim()).filter(Boolean),n=/^\d+\w?$/.test(p[1]||'')?2:1;
  return{ponto:[r.la,r.lo],titulo:p.slice(0,n).join(', '),lugar:p.slice(n).join(', ')||K.CX.n};
}

/* ---------- buscar ---------- */
async function buscar(q,op){   // op = {foco: leva a leitura até a resposta, chave: sugestão escolhida do serviço de fora}
  const v=++VEZ,k=op||{},deNovo=()=>buscar(q,{...k,foco:true});clearTimeout(espera);
  if(!K){PENDE={q,...k};return}
  const a=k.chave?{exatas:[],ruas:[]}:procurar(K.ST,q);
  if(!a){comeco();return}
  if(a.exatas.length>1){
    if(k.foco&&matchMedia('(pointer:coarse)').matches)$('enRua').blur();   // fecha o teclado do celular, que cobriria a lista
    listar(a.exatas,a.casaDe);return;
  }
  if(a.exatas.length===1){
    const st=a.exatas[0],alvo={rua:st.i,casa:a.casa};$('enRua').value=nomeDe(st,a.casa);
    if(a.casa==null){responde(alvo,k.foco);return}
    esperando('Buscando.');const Kq=K,r=await pontoDaCasa(K,st,a.casa);
    if(v===VEZ&&Kq===K)responde({...alvo,...r},k.foco);
    return;
  }
  esperando('Buscando.');const Kq=K;let r;
  try{r=await geocode(k.chave?k.texto:comCidade(K,q),k.chave)}catch(e){if(v===VEZ)naoRespondeu(deNovo);return}
  if(v!==VEZ||Kq!==K)return;
  if(!serve(K,r,q)){nenhuma();return}
  responde(alvoDeFora(K,r),k.foco);
}
function digitar(){   // a lista acompanha o que está escrito; o serviço de fora só entra quando a rua não está no cadastro da cidade
  const v=++VEZ,q=$('enRua').value.trim();clearTimeout(espera);
  if(!K){PENDE=null;comeco();return}
  const a=$('enRua').disabled?null:procurar(K.ST,q);
  if(!a){comeco();return}
  if(a.ruas.length){listar(a.ruas,a.casaDe);return}
  esperando('Buscando.');
  espera=setTimeout(async()=>{
    let L=null;const Kq=K;try{L=await sugestoes(q)}catch(e){}
    if(v!==VEZ||Kq!==K)return;
    if(!L){naoRespondeu(()=>{$('enRua').focus();digitar()});return}
    if(!L.length){nenhuma();return}
    mostrar(`<p class="quantas">${L.length} ${plural(L.length,'endereço encontrado','endereços encontrados')}</p>`+linhasLista(L.map(s=>{
      const p=semUF(s.text).split(',').map(x=>x.trim());return{q:semUF(s.text),chave:s.magicKey+'|'+s.text,nome:p[0],sub:p.slice(1).join(', ')}})),L.length+plural(L.length,' endereço encontrado',' endereços encontrados'));
  },280);
}
function localizar(){
  const b=$('enGps'),nao=()=>Telas.avisar('Não foi possível usar a localização. Digite o nome da rua.');
  if(b.getAttribute('aria-disabled')==='true')return;
  if(!navigator.geolocation||!K){nao();return}
  const v=++VEZ,fim=()=>{b.removeAttribute('aria-disabled');b.textContent='Usar minha localização'};
  b.setAttribute('aria-disabled','true');b.textContent='Buscando a localização';
  navigator.geolocation.getCurrentPosition(p=>{fim();if(v!==VEZ||!K)return;const alvo={ponto:[p.coords.latitude,p.coords.longitude],titulo:'Minha localização'};guarda('',alvo);responde(alvo,true)},
    ()=>{fim();if(v===VEZ)nao()},{enableHighAccuracy:true,timeout:10000});
}

/* ---------- endereço da página: ?c=<cidade>&q=<texto>. Um ponto (localização ou toque no mapa) fica só no histórico do aparelho, nunca no endereço ---------- */
const param=k=>new URLSearchParams(location.search).get(k);
const url=q=>'consulta.html?c='+CX.s+(q?'&q='+encodeURIComponent(q):'');
function guarda(q,alvo,troca){
  const est=alvo?{alvo}:null;
  if(!troca&&!alvo&&!(history.state&&history.state.alvo)&&(param('q')||'')===q&&param('c')===CX.s)return;   // a mesma busca de novo não vira outro passo no Voltar
  try{history[troca?'replaceState':'pushState'](est,'',url(q))}catch(e){}
}
function doEndereco(){   // mostra o que o endereço diz: ao abrir a página, ao recarregar e no Voltar
  let m=null;try{m=localStorage.getItem('tc_cid')}catch(e){}
  const c=CIDADES.find(x=>x.s===param('c'))||CIDADES.find(x=>x.s===m)||TC.cidades(CIDADES)[0]||CIDADES[0],alvo=history.state&&history.state.alvo,q=param('q')||'';
  if(history.state&&history.state.mapa)try{history.replaceState({...history.state,mapa:0},'')}catch(e){}
  $('enRua').value=alvo?'':q;PENDE=null;
  abreCidade(c);
  if(!K)PENDE=alvo?{alvo}:q?{q}:null;
  else if(alvo)responde(alvo);else if(q)buscar(q);else comeco();
}

// A data de cada rua vem na ordem da lista com que a coleta foi feita. A versão diz se é a mesma lista desta página: a conta é a de versao_ruas, na coleta.
async function versaoRuas(ruas){
  const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(ruas.map(r=>r[0]+'|'+(r[1]||'')).join('\n')));
  return[...new Uint8Array(b)].slice(0,6).map(x=>x.toString(16).padStart(2,'0')).join('');
}
function poeRuas(){   // chamada quando chegam os dados do dia e quando chegam as ruas, em qualquer ordem. Arquivo sem a versão vale como está
  if(!DD)return;
  ULT=DD.ruas&&(DD.lista==null||K&&K.lista===DD.lista)?DD.ruas:null;ACESSO=ULT?'ok':'semRuas';
}

/* ---------- dados ---------- */
function abreCidade(c){
  if(c===CX&&K)return;
  VEZ++;const n=++CVEZ;CX=c;K=RUAS.get(c.s)||null;ALVO=null;
  document.title='Consulta de endereço · '+c.n;$('enCid').value=c.s;$('navCons').href='consulta.html?c='+c.s;
  $('enRua').disabled=$('enBuscar').disabled=false;
  DD=ULT=null;ACESSO='carregando';FALHOU=false;cabecalho();carregaHoje();
  if(K)return;
  comeco();
  fetch(preDe(c)+'consulta_dados.json').then(r=>r.ok?r.json():r.status===404?0:Promise.reject(new Error(r.status))).then(async d=>{
    if(!d){if(n===CVEZ)emPreparacao();return}
    const nova=abreRuas(d,c);nova.lista=await versaoRuas(d.streets).catch(()=>null);RUAS.set(c.s,nova);if(n!==CVEZ)return;
    K=nova;poeRuas();const p=PENDE;PENDE=null;
    if(p&&p.alvo)responde(p.alvo);else if(p)buscar(p.q,p);else digitar();
  }).catch(()=>{
    if(n!==CVEZ)return;
    mostrar(vazio('As ruas de '+c.n+' não chegaram','Confira a internet e tente de novo.','<button type="button" class="botao claro" id="enDeNovo">Tentar de novo</button>'),'As ruas de '+c.n+' não chegaram.');
    $('enDeNovo').onclick=()=>{const q=$('enRua').value;CX=null;abreCidade(c);if(!K&&q)PENDE={q}};
  });
}
function emPreparacao(){
  $('enRua').value='';$('enRua').disabled=$('enBuscar').disabled=true;
  mostrar(vazio('Consulta em preparação','A consulta de endereços de '+CX.n+' ainda está sendo preparada.',`<a class="botao claro" href="${esc(Telas.link.cidade(CX.s))}">Ver as rotas da cidade</a>`),'A consulta de '+CX.n+' ainda está sendo preparada.');
}
// última coleta e rotas de hoje: os dados do painel, que só abrem com login
const RAW='https://raw.githubusercontent.com/torrelimpagyn/trindade-coleta/dados/';
let CONF=null;   // login: confirma com o serviço (bloqueio, cidades e chaves novas) uma vez, sem segurar a página por mais de 3 segundos; senha geral: responde na hora
const confere=()=>CONF||(CONF=(async()=>{const tinha=TC.acesso(),r=await(tinha?Promise.race([TC.revalidar(),new Promise(f=>setTimeout(f,3000))]):TC.revalidar());if(!tinha&&r==='ok')location.reload()})().catch(()=>{}));
async function carregaHoje(){
  const n=++HVEZ,c=CX,pre=preDe(c);HQ=Date.now();await confere();
  if(n!==HVEZ)return;
  const g=TC.acesso();
  if(!g||!TC.pode(g,c.s)||!TC.podeFuncao('painel')){DD=ULT=null;ACESSO=!g?'fora':TC.pode(g,c.s)?'semDia':'outra';atualiza();return}
  let D=null;
  try{
    let e;try{const r=await fetch(RAW+pre+'dados.enc.json?t='+Date.now(),{cache:'no-store'});if(r.ok)e=await r.json()}catch(x){}
    if(!e)e=await(await fetch(pre+'dados.enc.json?t='+Date.now(),{cache:'no-store'})).json();
    D=await TC.abrir(e,c.s);
  }catch(e){}
  if(n!==HVEZ)return;
  FALHOU=!D;
  if(D){DD=D;poeRuas()}else if(!DD)ACESSO='falhou';   // sem resposta, fica o que já estava na tela
  atualiza();
}

/* ---------- mapa: o da cidade, na abertura, e o de cada resposta. A biblioteca só é baixada quando um deles vai aparecer ---------- */
const LEAFLET='https://unpkg.com/leaflet@1.9.4/dist/leaflet';
let LF=null,MAPAS=[],OLHO=null,GRANDE=null,MCID=null,COMECO=null;   // MCID: o mapa da cidade. COMECO: a cidade cuja tela de início está aberta
function leaflet(){
  if(window.L)return Promise.resolve();
  const poe=(tag,at)=>new Promise((ok,no)=>{const x=Object.assign(document.createElement(tag),at,{crossOrigin:'anonymous',onload:ok,onerror:()=>{x.remove();no(new Error('mapa'))}});document.head.appendChild(x)});
  return LF||(LF=Promise.all([poe('link',{rel:'stylesheet',href:LEAFLET+'.css',integrity:'sha384-sHL9NAb7lN7rfvG5lfHpm643Xkcjzp4jFvuavGOndn6pjVqS6ny56CAt3nsEVT4H'}),
    poe('script',{src:LEAFLET+'.js',integrity:'sha384-cxOPjt7s7Iz04uaHJceBmS+qpjv2JkIHNVcuOrM+YHwZOmJGBXI00mdUXEq65HTH'})]).catch(e=>{LF=null;throw e}));
}
/* modo 'grande' (na janela): mexe com um dedo, tem zoom e responde ao toque. 'cidade' (na abertura): o mesmo, mas no celular um dedo rola a página e dois aproximam.
   Sem modo (na resposta): parado. cod: a rota em destaque, ou null. */
function criaMapa(el,cod,modo){
  const grande=!!modo,naPagina=modo==='cidade',dedo=matchMedia('(pointer:coarse)').matches;
  const m=L.map(el,{zoomControl:false,zoomSnap:.25,dragging:grande&&!(naPagina&&dedo),touchZoom:grande,scrollWheelZoom:grande&&!naPagina,doubleClickZoom:grande,boxZoom:grande,keyboard:grande,zoomAnimation:grande,fadeAnimation:grande});
  m.attributionControl.setPrefix(false);
  L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',{maxZoom:19,className:'m-chao',attribution:'Mapa © Esri · Ruas © OpenStreetMap'}).addTo(m);
  const forma=(P,c)=>L.polygon(P,{className:c,interactive:false}),S=K.C.sectors.filter(COLETA),nomes=[];
  S.filter(s=>s.code!==cod).forEach(s=>forma(s.rings,cod?'m-outro':'m-rota').addTo(m));
  const meu=cod&&forma(K.SEC[cod].rings,'m-setor').addTo(m);
  if(grande)S.forEach(s=>{const b=L.latLngBounds(s.rings.flat());nomes.push([b,L.tooltip({permanent:true,direction:'center',className:'m-nome'+(s.code===cod?' meu':'')}).setLatLng(b.getCenter()).setContent(esc(s.code))])});
  if(ALVO&&ALVO.rua!=null){const l=K.linhas(K.ST[ALVO.rua]);L.polyline(l,{className:'m-fundo',interactive:false}).addTo(m);L.polyline(l,{className:'m-esta',interactive:false}).addTo(m)}
  if(ALVO&&ALVO.ponto)pino(ALVO.ponto).addTo(m);
  m.fitBounds(meu?meu.getBounds():L.latLngBounds(S.flatMap(s=>s.rings.flat())),{padding:grande?[24,24]:[10,10]});
  const letreiros=()=>nomes.forEach(([b,t])=>{const p=m.latLngToLayerPoint(b.getNorthWest()),q=m.latLngToLayerPoint(b.getSouthEast()),cabe=q.x-p.x>56&&q.y-p.y>34;if(cabe!==m.hasLayer(t))cabe?t.addTo(m):t.remove()});   // o número só entra onde cabe no setor
  if(grande){letreiros();m.on('zoomend',letreiros)}
  return m;
}
const pino=p=>L.marker(p,{interactive:false,keyboard:false,icon:L.divIcon({className:'',html:'<svg class="m-pino" viewBox="-18 -52 36 54" aria-hidden="true"><path d="M0 0C-5 -13 -17 -20 -17 -34a17 17 0 1 1 34 0C17 -20 5 -13 0 0Z"/><circle cx="0" cy="-34" r="6.5"/></svg>',iconSize:[28,42],iconAnchor:[14,41]})});
function soltaMapas(){if(OLHO)OLHO.disconnect();OLHO=null;MAPAS.forEach(m=>m.remove());MAPAS=[];MCID=COMECO=null}
function mapaCidade(){
  const el=$('enCidMapa'),vez=MAPAS,vale=()=>MAPAS===vez;let aqui=null;   // soltaMapas troca a lista: se mudou, a tela já é outra
  leaflet().then(()=>{if(!vale())return;MAPAS.push(MCID=criaMapa(el,null,'cidade'));const m=MCID;
    m.on('click',e=>{const p=[e.latlng.lat,e.latlng.lng];if(aqui)aqui.remove();aqui=pino(p).addTo(m);tocou(p,'enCidToque')})
  }).catch(()=>{if(vale()){COMECO=null;el.innerHTML='<p class="mapa-falha">O mapa não carregou.</p>'}});
}
function olhaMapas(){   // cada mapa nasce quando chega perto da tela: uma rua pode ter dez rotas
  const vez=ALVO,L0=[...$('enSaida').querySelectorAll('.mapa-folha')];if(!L0.length)return;
  const faz=el=>leaflet().then(()=>{if(ALVO===vez&&!el.dataset.pronto){el.dataset.pronto=1;MAPAS.push(criaMapa(el,rotaDoMapa(el.dataset.i),false))}}).catch(()=>{if(ALVO===vez)el.innerHTML='<p class="mapa-falha">O mapa não carregou.</p>'});
  if(typeof IntersectionObserver==='undefined'){L0.forEach(faz);return}
  OLHO=new IntersectionObserver(E=>E.forEach(x=>{if(x.isIntersecting){if(OLHO)OLHO.unobserve(x.target);faz(x.target)}}),{rootMargin:'200px'});
  L0.forEach(el=>OLHO.observe(el));
}
const rotaDoMapa=i=>resposta(K,ALVO,ACESSO).trechos[i].rota;
function abreGrande(i){   // i: qual trecho da resposta; '' = a cidade inteira
  const cod=i===''?null:rotaDoMapa(+i),jan=$('enJan');
  $('enJanT').textContent=cod?$('enRuaT').textContent:'Rotas de '+CX.n;$('enToque').innerHTML='<p>Toque num ponto do mapa para ver a rota dele.</p>';
  jan.showModal();$('enJanT').focus();
  try{history.pushState({...history.state,mapa:1},'')}catch(e){}
  leaflet().then(()=>{if(!jan.open||GRANDE||cod&&!ALVO)return;GRANDE=criaMapa($('enJanMapa'),cod,'grande');let aqui=null;
    GRANDE.on('click',e=>{const p=[e.latlng.lat,e.latlng.lng];if(aqui)aqui.remove();aqui=pino(p).addTo(GRANDE);tocou(p,'enToque')})}).catch(()=>{$('enToque').innerHTML='<p>O mapa não carregou.</p>'});
}
function tocou(p,onde){
  const S=K.setoresEm(p[0],p[1]).filter(COLETA);
  const caixa=$(onde);caixa.innerHTML=S.length?`<ul>${S.map(s=>`<li><b>Rota ${esc(s.code)}</b><span>${esc(s.dias)}. ${esc(K.turnoTxt(s))}, das ${QR.hc(s.ini)} às ${QR.hc(s.fim)}</span></li>`).join('')}</ul><button type="button" class="botao claro">Ver a resposta deste ponto</button>`
    :'<p>Este ponto fica fora da área de coleta domiciliar.</p>';
  const ver=caixa.querySelector('button');if(ver)ver.onclick=()=>{VEZ++;const alvo={ponto:p,titulo:'Ponto no mapa'};fechaGrande();$('enRua').value='';guarda('',alvo,onde==='enToque');responde(alvo,true)};   // a janela já era um passo no Voltar
}
function fechaGrande(){if(GRANDE)GRANDE.remove();GRANDE=null;if($('enJan').open)$('enJan').close()}
const pedeFechar=()=>{if(history.state&&history.state.mapa)history.back();else fechaGrande()};   // o mapa aberto é um passo no histórico: o Voltar do aparelho fecha só ele

/* ---------- ligação com a página ---------- */
function inicia(){
  const campo=$('enRua'),saida=$('enSaida');
  const temaEscuro=()=>{const r=document.documentElement;return r.dataset.theme?r.dataset.theme==='dark':matchMedia('(prefers-color-scheme: dark)').matches};
  const temaRotulo=()=>{document.querySelector('#bTema .q-topo-rot').textContent=temaEscuro()?'Tema claro':'Tema escuro'};
  $('bTema').onclick=()=>{const t=temaEscuro()?'light':'dark';document.documentElement.dataset.theme=t;try{localStorage.setItem('tc_tema',t)}catch(e){}temaRotulo()};
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change',temaRotulo);temaRotulo();
  document.querySelector('.q-pular').onclick=e=>{e.preventDefault();const m=$('conteudo');m.focus();m.scrollIntoView()};   // sem mudar o endereço, que refaria a tela
  if(TC.menu){   // logo depois de uma publicação, o navegador ainda pode estar com o acesso.js anterior, sem o menu e sem esta permissão
   TC.menu();
   if(TC.acesso()&&!TC.podeFuncao('endereco')){   // o administrador não liberou esta tela para o login
    $('endereco').innerHTML='<header class="cab"><h1 id="enT">Consulta de endereço</h1></header>'+vazio('Seu login não inclui esta tela','Quem libera as telas é a Torre de Controle.','<a class="botao claro" href="index.html">Voltar para o painel</a>');
    TC.vigiar(()=>location.reload());return;
   }
  }
  $('enCid').innerHTML=CIDADES.map(c=>`<option value="${c.s}">${esc(c.n)}</option>`).join('');
  $('enCid').onchange=e=>{
    const texto=ALVO?'':campo.value;try{localStorage.setItem('tc_cid',e.target.value)}catch(x){}   // com resposta na tela, começa de novo; só digitando, o texto fica
    campo.value=texto;abreCidade(CIDADES.find(c=>c.s===e.target.value));guarda('',null,true);PENDE=null;if(K)digitar();
  };
  campo.addEventListener('input',digitar);
  campo.addEventListener('keydown',e=>{if(e.key==='ArrowDown'){const p=saida.querySelector('a.item[data-q]');if(p){e.preventDefault();p.focus()}}});
  $('enBusca').addEventListener('submit',e=>{
    e.preventDefault();if(campo.disabled)return;
    if(K&&!procurar(K.ST,campo.value)){comeco();campo.focus();return}
    const q=campo.value.trim();if(!q)return;
    buscar(q,{foco:true});guarda(campo.value.trim());
  });
  saida.addEventListener('click',e=>{
    const a=e.target.closest('a[data-q]'),m=e.target.closest('.abre-mapa'),g=e.target.closest('[data-maior]'),z=e.target.closest('[data-zoom]');
    if(g){abreGrande(g.dataset.maior);return}
    if(z){if(MCID)MCID.setZoom(MCID.getZoom()+ +z.dataset.zoom);return}
    if(m){const aberto=$(m.getAttribute('aria-controls')).classList.toggle('aberto');m.setAttribute('aria-expanded',aberto);m.textContent=aberto?'Fechar o mapa':'Ver no mapa';return}
    if(!a||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;
    e.preventDefault();campo.value=a.dataset.q;
    const c=a.dataset.chave,i=c?c.indexOf('|'):-1;
    buscar(campo.value,{foco:true,chave:c&&c.slice(0,i),texto:c&&c.slice(i+1)});guarda(campo.value);
  });
  saida.addEventListener('keydown',e=>{
    if(e.key!=='ArrowDown'&&e.key!=='ArrowUp')return;
    const l=[...saida.querySelectorAll('a.item[data-q]')],i=l.indexOf(document.activeElement);if(i<0)return;
    e.preventDefault();(l[i+(e.key==='ArrowDown'?1:-1)]||(e.key==='ArrowUp'?campo:l[i])).focus();
  });
  $('enGps').onclick=localizar;
  $('enJanX').onclick=pedeFechar;$('enJan').addEventListener('cancel',e=>{e.preventDefault();pedeFechar()});
  $('enMais').onclick=()=>GRANDE&&GRANDE.zoomIn();$('enMenos').onclick=()=>GRANDE&&GRANDE.zoomOut();
  addEventListener('popstate',()=>{if($('enJan').open){fechaGrande();return}doEndereco()});
  doEndereco();
  const veio=()=>document.visibilityState==='visible'&&(ACESSO==='ok'||ACESSO==='semRuas'||ACESSO==='falhou');
  setInterval(()=>{if(veio())carregaHoje()},120000);
  setInterval(atualiza,60000);   // a hora anda: o aviso de dados parados e "hoje" mudam mesmo sem dado novo
  document.addEventListener('visibilitychange',()=>{if(veio()&&Date.now()-HQ>120000)carregaHoje();else if(document.visibilityState==='visible')atualiza()});
  TC.vigiar(()=>location.reload());
}
if(typeof document!=='undefined'&&document.getElementById('endereco'))inicia();
return{QR,CIDADES,dataDoTopo,abreRuas,procurar,palavras,nomeDe,resposta,fatosTrecho,fatoUltima,serve,comNumero,alvoDeFora,poeDados:(d,u)=>{DD=d;ULT=u}};
})();
