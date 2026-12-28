// Tela de Configurações: logins do painel, só para administradores que entraram com o próprio usuário.
// Quem decide é sempre a função "usuarios" do serviço de login; aqui a tela só mostra e pede.
// Tudo o que vem do servidor entra na página como texto (textContent), nunca como HTML.
try { const t = localStorage.getItem('tc_tema'); if (t === 'dark' || t === 'light') document.documentElement.dataset.theme = t; } catch (e) {}

/*PURAS-INI*/
// Funções puras: só contas e textos, sem tela e sem rede. Cada uma tem teste em tests/config.test.mjs. As listas são as mesmas do servidor.
const CIDADES = [['trindade', 'Trindade'], ['anapolis', 'Anápolis'], ['araguari', 'Araguari'], ['ariquemes', 'Ariquemes'], ['cidade-ocidental', 'Cidade Ocidental'], ['jandira', 'Jandira'],
  ['jatai', 'Jataí'], ['luziania', 'Luziânia'], ['pirenopolis', 'Pirenópolis'], ['santa-vitoria', 'Santa Vitória'], ['timoteo', 'Timóteo'], ['valparaiso', 'Valparaíso']];
// Cada tela é uma permissão. "painel" (os dados do dia) não tem caixa: vai junto com Rotas e Cidades.
const FUNCOES = [['rotas', 'Rotas'], ['cidades', 'Cidades'], ['hist', 'Histórico'], ['alertas', 'Alertas'], ['tratar', 'Tratar alertas'], ['endereco', 'Consulta de endereço']];
const DIA = ['rotas', 'cidades'], antiga = L => L.includes('painel') && !DIA.some(f => L.includes(f));   // antiga: gravada quando "painel" abria Rotas e Cidades, e a consulta aparecia para todos
const telasDe = (L = []) => FUNCOES.map(f => f[0]).filter(f => L.includes(f) || antiga(L) && [...DIA, 'endereco'].includes(f));
const FORA = 'Serviço de login fora do ar. Tente de novo em alguns minutos.';

// Caixas do formulário (m.tem: as marcadas; m.lugares: as cidades). "Tratar alertas" e "Veículos sem cidade" dependem da tela Alertas; administrador usa tudo e trava as outras.
const NOS_ALERTAS = ['tratar', 'outras'], CAIXAS = [...FUNCOES.map(f => f[0]), 'outras'];
function regraForm(m) {
  const livre = k => !NOS_ALERTAS.includes(k) || m.tem.includes('alertas');
  return Object.fromEntries(CAIXAS.map(k => [k, { v: m.tem.includes(k) && livre(k), trava: m.adm || !livre(k) }]));
}
function corpoForm(nome, m) {   // o que vai para o servidor; telas: 1 diz que esta página conhece todas as permissões
  const r = regraForm(m), n = String(nome || '').trim().replace(/\s+/g, ' ');
  if (m.adm) return { nome: n, adm: true, cidades: [], funcoes: [] };
  const F = FUNCOES.map(f => f[0]).filter(f => r[f].v);
  return { nome: n, adm: false, cidades: [...m.lugares, ...(r.outras.v ? ['_outras'] : [])], funcoes: [...(DIA.some(f => F.includes(f)) ? ['painel'] : []), ...F], telas: 1 };
}
const juntaE = L => L.length > 1 ? L.slice(0, -1).join(', ') + ' e ' + L[L.length - 1] : L[0] || '';
function cidadesTxt(u) {
  if (u.adm) return 'Todas';
  const L = u.cidades || [], n = CIDADES.filter(c => L.includes(c[0])).map(c => c[1]), sem = L.includes('_outras');
  const p = n.length === CIDADES.length ? ['Todas'] : n.sort((a, b) => a.localeCompare(b, 'pt-BR'));
  if (!sem) return p.join(', ') || 'Nenhuma';
  return p.length ? juntaE([...p, 'veículos sem cidade']) : 'Veículos sem cidade';
}
const funcoesTxt = u => { const T = telasDe(u.funcoes); return u.adm ? 'Administrador' : FUNCOES.filter(f => T.includes(f[0])).map(f => f[1]).join(', ') || 'Nenhuma'; };
function descreve(r) {   // registro de alterações: uma linha em português, só com o que mudou
  const a = r.antes, d = r.depois;
  if (r.acao === 'criar') return 'Criou o login.' + (d ? ` Cidades: ${cidadesTxt(d)}. Telas: ${funcoesTxt(d)}.` : '');
  if (r.acao === 'alterar') {
    if (!a || !d) return 'Alterou o login.';
    const M = [['Nome', a.nome, d.nome], ['Cidades', cidadesTxt(a), cidadesTxt(d)], ['Telas', funcoesTxt(a), funcoesTxt(d)]].filter(x => x[1] !== x[2]);
    return M.length ? 'Alterou. ' + M.map(x => `${x[0]}: de ${x[1]} para ${x[2]}.`).join(' ') : 'Salvou sem mudar nada.';
  }
  return { senha: 'Gerou uma senha nova.', bloquear: 'Bloqueou o acesso.', desbloquear: 'Desbloqueou o acesso.', excluir: 'Excluiu o login.', resgate: 'Resgate feito direto no banco.' }[r.acao] || String(r.acao || '');
}
const quemTxt = (nome, usuario) => nome && usuario && nome !== usuario ? `${nome} (${usuario})` : nome || usuario || '';
// O que fazer com a resposta: {ok}, {confirme} pede a senha de novo, {confere, erro} confere o acesso antes de mostrar o erro, {erro} mostra a mensagem.
// duvida: a resposta não chegou inteira, e o pedido pode ter sido feito.
function leResposta(st, j) {
  if (st === 200 && j) return { ok: true };
  const erro = j && typeof j.erro === 'string' && j.erro !== 'configuracao' ? j.erro : FORA;
  if (st === 401 && erro === 'confirme_senha') return { confirme: true };
  if (st === 401 || st === 403) return { confere: true, erro };
  return erro === FORA && [0, 200, 502, 504, 546].includes(st) ? { erro, duvida: true } : { erro };
}
const NAO_CONF = 'Não deu para confirmar. ';
const semConfirmar = acao => ({ criar: NAO_CONF + 'Confira na lista: se o login aparecer, use "Nova senha".', senha: NAO_CONF + 'A senha pode ter sido trocada. Gere outra.',
  alterar: NAO_CONF + 'Confira na lista se a mudança entrou.', bloquear: NAO_CONF + 'Confira a situação na lista.', desbloquear: NAO_CONF + 'Confira a situação na lista.', excluir: NAO_CONF + 'Confira se o login ainda está na lista.' })[acao] || '';
function quandoTxt(s) {
  const d = new Date(s), p = n => String(n).padStart(2, '0');
  return isNaN(d) ? '' : `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
/*PURAS-FIM*/

document.addEventListener('DOMContentLoaded', () => {
  const $ = i => document.getElementById(i), eu = () => (TC.acesso() || {}).u;
  if (!$('fTel')) { $('sub').textContent = 'Esta página foi atualizada. Recarregue para continuar.'; return; }   // logo depois de uma publicação, o navegador pode ainda estar com o config.html anterior
  const el = (tag, o = {}, ...filhos) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(o)) if (v != null) e.setAttribute(k, v); e.append(...filhos); return e; };
  const NUNCA = new Promise(() => {});   // a página está recarregando: ninguém continua daqui
  let USU = [], ATUAL = null, OCUPADO = 0;

  // ---------------------------------------------------------------- casca: tema e saída
  const escuro = () => { const r = document.documentElement; return r.dataset.theme ? r.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
  const temaRot = () => { document.querySelector('#tema .q-topo-rot').textContent = escuro() ? 'Tema claro' : 'Tema escuro'; };
  $('tema').onclick = () => { const t = escuro() ? 'light' : 'dark'; document.documentElement.dataset.theme = t; try { localStorage.setItem('tc_tema', t); } catch (e) {} temaRot(); };
  temaRot();
  $('sair').onclick = () => { TC.sair(); location.href = 'index.html'; };

  // ---------------------------------------------------------------- pedidos ao serviço de login
  const cabecalhos = token => ({ apikey: SB.chave, Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' });
  async function pede(corpo) {
    const t = await TC.token();
    if (!t) { if (!TC.acesso()) { location.reload(); return NUNCA; } throw new Error(FORA); }
    let st = 0, j = null;
    try {
      const r = await fetch(SB.url + '/functions/v1/usuarios', { method: 'POST', headers: cabecalhos(t), body: JSON.stringify(corpo), cache: 'no-store', signal: AbortSignal.timeout(40e3) });
      st = r.status;
      if (/json/i.test(r.headers.get('Content-Type') || '')) j = await r.json();
    } catch (e) { j = null; }
    const R = leResposta(st, j);
    if (R.ok) return j;
    if (R.confirme) throw Object.assign(new Error('Confirme sua senha e tente de novo.'), { confirme: true });
    if (R.confere) { const v = await TC.revalidar(); if (v === 'inativo' || !TC.podeFuncao('adm')) { location.reload(); return NUNCA; } }
    throw new Error(R.duvida && semConfirmar(corpo.acao) || R.erro);
  }
  // Para o que muda usuários. Se não der certo, a lista é relida: a mudança pode ter sido feita mesmo assim.
  async function muda(corpo) {
    try { return await pedeComSenha(corpo); } catch (e) { if (!e.desistiu) carregaLista(); throw e; }
  }
  // Igual a pede(); se o servidor quiser a senha digitada há pouco, abre a caixa e repete o pedido uma vez. Desistir da caixa não é erro: a mensagem vem vazia.
  async function pedeComSenha(corpo) {
    try { return await pede(corpo); } catch (e) { if (!e.confirme) throw e; }
    if (!await confirmaSenha()) throw Object.assign(new Error(''), { desistiu: true });
    return pede(corpo);
  }
  function confirmaSenha() {
    return new Promise(ok => {
      const d = $('dSenha'); let certo = false;
      $('sUsu').value = eu() || ''; $('sSen').value = ''; $('sErr').textContent = ''; $('sSen').removeAttribute('aria-invalid');
      d.onclose = () => { $('sSen').value = ''; ok(certo); };
      $('fSenha').onsubmit = e => {
        e.preventDefault();
        if (!$('sSen').value) return;
        ocupa(d, $('sErr'), async () => {
          const u = eu(), antigo = await TC.token();
          if (!u) { location.reload(); return NUNCA; }
          if (!antigo) throw new Error(FORA);
          try { await TC.entrar(u, $('sSen').value, false); }
          catch (x) { $('sSen').setAttribute('aria-invalid', 'true'); throw x; }
          fetch(SB.url + '/auth/v1/logout?scope=local', { method: 'POST', headers: cabecalhos(antigo), keepalive: true }).catch(() => {});   // encerra a sessão anterior, sem esperar
          certo = true; d.close();
        }).then(() => { if (!certo) $('sSen').focus(); });
      };
      d.showModal(); $('sSen').focus();
    });
  }
  // Roda uma ação da janela: trava os botões dela enquanto espera e mostra o erro no lugar certo.
  async function ocupa(jan, err, faz) {
    if (jan.dataset.ocupada) return;
    const B = [...jan.querySelectorAll('button')].filter(b => !b.disabled), env = jan.querySelector('[type=submit]');
    jan.dataset.ocupada = '1'; OCUPADO++; err.textContent = ''; B.forEach(b => { b.disabled = true; }); if (env) env.setAttribute('aria-busy', 'true');
    try { await faz(); } catch (e) { err.textContent = e.desistiu ? '' : e.message || FORA; }
    finally { delete jan.dataset.ocupada; OCUPADO--; B.forEach(b => { b.disabled = false; }); if (env) env.removeAttribute('aria-busy'); conta(); }
  }
  document.querySelectorAll('dialog').forEach(d => {
    d.addEventListener('cancel', e => { if (d.dataset.ocupada) e.preventDefault(); });
    d.querySelectorAll('[data-fecha]').forEach(b => { b.onclick = () => d.close(); });
  });

  function mensagem(tipo, txt) {   // faixa acima das abas: 'ok' ou 'erro'
    const m = $('msg'); m.hidden = !txt; m.className = 'q-aviso q-aviso--' + tipo; m.replaceChildren(el('div', {}, txt || ''));
    if (txt) m.scrollIntoView({ block: 'nearest' });
  }

  // ---------------------------------------------------------------- listas
  function tabela(colunas, linhas, rotulo) {
    return el('table', { class: 'q-tab q-cf-tab', role: 'table', 'aria-label': rotulo }, el('thead', { role: 'rowgroup' }, el('tr', { role: 'row' }, ...colunas.map(c => c ? el('th', { role: 'columnheader', scope: 'col' }, c) : el('th', { role: 'columnheader', scope: 'col' }, el('span', { class: 'q-so' }, 'Editar'))))),
      el('tbody', { role: 'rowgroup' }, ...linhas));
  }
  const td = (o, ...f) => el('td', { role: 'cell', ...o }, ...f);
  const vazio = (alvo, txt, deNovo) => { const v = el('div', { class: 'q-vazio' }, txt); if (deNovo) { const b = el('button', { type: 'button', class: 'q-bt q-bt--m' }, 'Tentar de novo'); b.onclick = deNovo; v.append(el('p', {}, b)); } alvo.replaceChildren(v); };
  async function carregaLista() {
    if (!USU.length) vazio($('lista'), 'Carregando…');
    let j; try { j = await pede({ acao: 'listar' }); } catch (e) { if (USU.length) mensagem('erro', 'A lista não foi atualizada. ' + e.message); else vazio($('lista'), e.message, carregaLista); return; }
    const foco = $('lista').contains(document.activeElement) && document.activeElement.closest('[data-id]');
    USU = [...(j.usuarios || [])].sort((a, b) => String(a.nome).localeCompare(String(b.nome), 'pt-BR'));
    if (!USU.length) return vazio($('lista'), 'Nenhum usuário cadastrado.');
    $('lista').replaceChildren(tabela(['Nome', 'Usuário', 'Cidades', 'Telas', 'Situação', ''], USU.map(u => {
      const b = el('button', { type: 'button', class: 'q-bt', 'aria-label': 'Editar ' + u.nome }, 'Editar'); b.onclick = () => abreForm(u);
      return el('tr', { role: 'row', 'data-id': u.id }, td({ class: 'q-cf-c1' }, u.nome), td({ class: 'q-cf-n', 'data-r': 'Usuário' }, u.usuario), td({ 'data-r': 'Cidades' }, cidadesTxt(u)), td({ 'data-r': 'Telas' }, funcoesTxt(u)),
        td({}, el('span', { class: 'q-st ' + (u.ativo ? 'q-st--fi' : 'q-st--r') }, u.ativo ? 'Ativo' : 'Bloqueado')), td({ class: 'q-cf-ed' }, b));
    }), 'Usuários do painel'));
    if (foco) focaLinha(foco.dataset.id);
  }
  // Refazer a lista tira o botão que tinha o foco: ele volta para a mesma pessoa ou, se ela saiu da lista, para "Novo usuário".
  function focaLinha(id) { const r = [...$('lista').querySelectorAll('[data-id]')].find(x => x.dataset.id === id); (r ? r.querySelector('button') : $('bNovo')).focus({ preventScroll: true }); }
  for (const i of ['dForm', 'dNova']) $(i).addEventListener('close', () => { const a = document.activeElement; if (a === document.body || !a.getClientRects().length) focaLinha(ATUAL && ATUAL.id); });
  async function carregaReg() {
    vazio($('reg'), 'Carregando…');
    let j; try { j = await pede({ acao: 'auditoria', limite: 200 }); } catch (e) { return vazio($('reg'), e.message, carregaReg); }
    const L = j.registros || [];
    if (!L.length) return vazio($('reg'), 'Nenhuma alteração registrada ainda.');
    $('reg').replaceChildren(tabela(['Data', 'Quem', 'Em quem', 'O que mudou'], L.map(r => el('tr', { role: 'row' }, td({ class: 'q-cf-fix', 'data-r': 'Data' }, quandoTxt(r.quando)), td({ class: 'q-cf-n', 'data-r': 'Quem' }, quemTxt(r.autor_nome, r.autor_usuario) || 'SQL Editor'),
      td({ class: 'q-cf-n', 'data-r': 'Em quem' }, quemTxt(r.alvo_nome, r.alvo_usuario) || '–'), td({ class: 'q-cf-n', 'data-r': 'O que mudou' }, descreve(r)))), 'Registro de alterações'));
  }
  function aba(reg) {
    $('aUsu').setAttribute('aria-selected', String(!reg)); $('aReg').setAttribute('aria-selected', String(reg)); $('aUsu').tabIndex = reg ? -1 : 0; $('aReg').tabIndex = reg ? 0 : -1;
    $('vUsu').hidden = reg; $('vReg').hidden = !reg; if (reg) carregaReg();
  }
  $('aUsu').onclick = () => aba(false); $('aReg').onclick = () => aba(true);
  document.querySelector('.q-cf-abas').onkeydown = e => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); const reg = $('aReg').getAttribute('aria-selected') !== 'true'; aba(reg); $(reg ? 'aReg' : 'aUsu').focus(); };
  async function depois(txt) { mensagem('ok', txt); await carregaLista(); if (!$('vReg').hidden) carregaReg(); }

  // ---------------------------------------------------------------- formulário: novo e editar
  const caixa = (id, txt) => el('label', { class: 'q-marcar' }, el('input', { class: 'q-caixa', type: 'checkbox', id }), txt);
  $('fTel').append(...FUNCOES.filter(f => f[0] !== 'tratar').map(f => caixa('f_' + f[0], f[1])));
  $('fAle').append(caixa('f_tratar', 'Tratar alertas'), caixa('f_outras', 'Veículos sem cidade'));
  $('fCid').append(...CIDADES.map(c => caixa('c_' + c[0], c[1])));
  const marcas = () => ({ adm: $('fAdm').checked, tem: CAIXAS.filter(k => $('f_' + k).checked), lugares: CIDADES.map(c => c[0]).filter(c => $('c_' + c).checked) });
  function arruma() {
    const m = marcas(), r = regraForm(m);
    CAIXAS.forEach(k => { $('f_' + k).checked = r[k].v; $('f_' + k).disabled = r[k].trava; });
    CIDADES.forEach(c => { $('c_' + c[0]).disabled = m.adm; });
    $('fTodas').disabled = m.adm; $('fTodas').textContent = m.lugares.length === CIDADES.length ? 'Desmarcar todas' : 'Marcar todas';
    $('fAdmF').hidden = !m.adm; $('fTelA').hidden = m.adm;
    $('fAdmA').textContent = m.adm ? 'Vê todas as cidades, abre todas as telas e cuida dos logins. As outras caixas não se aplicam.' : 'Marque só para quem também vai cuidar dos logins.';
  }
  // "Nova senha", "Bloquear" e "Excluir" fecham o formulário: com mudança não salva, esperam.
  let ABRIU = ''; const estado = () => JSON.stringify(corpoForm($('fNome').value, marcas()));
  function conta() {
    const mudou = !!ATUAL && estado() !== ABRIU;
    if (!$('dForm').dataset.ocupada) ['bSenha', 'bBloq', 'bExc'].forEach(i => { $(i).disabled = mudou; });
    $('fMud').textContent = mudou ? 'Salve ou cancele as mudanças antes de usar estes botões.' : '';
  }
  $('fForm').addEventListener('change', e => { if (e.target.type === 'checkbox') { arruma(); conta(); } });
  $('fNome').addEventListener('input', conta);
  $('fTodas').onclick = () => { const v = marcas().lugares.length < CIDADES.length; CIDADES.forEach(c => { $('c_' + c[0]).checked = v; }); arruma(); conta(); };
  const loginTxt = () => { const n = TC.normUsuario($('fUsu').value); $('fUsuA').textContent = ATUAL ? 'Não muda depois de criado.' : n ? 'Vai entrar como: ' + n : 'Letras, números, ponto e traço. Não muda depois de criado.'; };
  $('fUsu').oninput = loginTxt;
  function abreForm(u) {   // sem u: novo usuário
    ATUAL = u || null; const meu = !!u && u.usuario === eu();
    $('fTit').textContent = u ? 'Editar ' + u.nome : 'Novo usuário'; $('fNome').value = u ? u.nome : ''; $('fUsu').value = u ? u.usuario : ''; $('fUsu').readOnly = !!u; $('fSen').value = ''; $('fErr').textContent = '';
    $('fSenL').hidden = !!u; $('fConta').hidden = !u; $('fEu').hidden = !meu; $('bBloq').hidden = $('bExc').hidden = meu; $('bBloq').textContent = u && !u.ativo ? 'Desbloquear' : 'Bloquear';
    $('fAdm').checked = !!u && u.adm; $('fAdm').disabled = meu;
    CIDADES.forEach(c => { $('c_' + c[0]).checked = !!u && (u.cidades || []).includes(c[0]); });
    // sem as dependências, a caixa perderia a marca: por isso todas entram antes de arruma()
    const T = telasDe(u ? u.funcoes : []); FUNCOES.forEach(f => { $('f_' + f[0]).checked = T.includes(f[0]); }); $('f_outras').checked = !!u && (u.cidades || []).includes('_outras');
    arruma(); loginTxt(); ABRIU = estado(); conta(); $('dForm').showModal(); $('dForm').scrollTop = 0; $('fNome').focus();
  }
  $('bNovo').onclick = () => abreForm();
  $('fForm').onsubmit = e => {
    e.preventDefault(); const u = ATUAL, c = corpoForm($('fNome').value, marcas());
    ocupa($('dForm'), $('fErr'), async () => {
      if (u) { await muda({ acao: 'alterar', id: u.id, ...c }); $('dForm').close(); await depois(`Login de ${c.nome} salvo. A mudança chega às telas abertas em até 10 minutos.`); return; }
      const usuario = $('fUsu').value, j = await muda({ acao: 'criar', usuario, ...c, ...($('fSen').value ? { senha: $('fSen').value } : {}) });
      $('dForm').close(); $('fSen').value = '';
      mostraSenha('Login de ' + c.nome + ' criado', TC.normUsuario(usuario), j); await depois(`Login de ${c.nome} criado.`);
    });
  };

  // ---------------------------------------------------------------- senha nova, bloquear, excluir
  function mostraSenha(tit, usuario, j, aoFechar) {   // a senha aparece uma vez e sai da página quando a janela fecha
    $('nTit').textContent = tit; $('nUsu').textContent = usuario; $('nSen').textContent = j.senha; $('nCop').textContent = 'Copiar';
    $('nMais').textContent = (j.aviso ? ' ' + j.aviso : '') + (aoFechar ? ' Ao fechar, você entra de novo com ela.' : '');
    $('dNova').onclose = () => { $('nSen').textContent = ''; if (aoFechar) aoFechar(); };
    $('dNova').showModal(); $('nCop').focus();
  }
  $('dNova').addEventListener('cancel', e => e.preventDefault());   // Esc não fecha: a senha não volta a aparecer
  $('dNova').addEventListener('keydown', e => { if (e.key === 'Escape') e.preventDefault(); });
  $('nOk').onclick = () => $('dNova').close();
  $('nCop').onclick = async () => {
    let ok = false;
    try { await navigator.clipboard.writeText($('nSen').textContent); ok = true; }
    catch (e) { const s = getSelection(), r = document.createRange(); r.selectNodeContents($('nSen')); s.removeAllRanges(); s.addRange(r); try { ok = document.execCommand('copy'); } catch (x) {} }
    $('nCop').textContent = ok ? 'Copiada' : 'Copie à mão';
  };
  $('bSenha').onclick = () => {
    const u = ATUAL; $('tSen').value = ''; $('tErr').textContent = '';
    $('tTit').textContent = 'Nova senha para ' + u.nome; $('tTxt').textContent = 'A senha atual deixa de valer e as telas abertas com ela saem.';
    $('fTroca').onsubmit = e => {
      e.preventDefault();
      ocupa($('dTroca'), $('tErr'), async () => {
        const meu = u.usuario === eu(), j = await muda({ acao: 'senha', id: u.id, ...($('tSen').value ? { senha: $('tSen').value } : {}) });
        $('tSen').value = ''; $('dTroca').close(); $('dForm').close();
        mostraSenha('Senha nova de ' + u.nome, u.usuario, j, meu ? () => { TC.sair(); location.href = 'index.html'; } : null);
        if (!meu) await depois(`Senha de ${u.nome} trocada.`);
      });
    };
    $('dTroca').showModal(); $('tSen').focus();
  };
  // Confirmação com o nome da pessoa.
  function confirma(tit, txt, bt, faz) {
    $('cTit').textContent = tit; $('cTxt').textContent = txt; $('cOk').textContent = bt; $('cErr').textContent = '';
    $('fConf').onsubmit = e => { e.preventDefault(); ocupa($('dConf'), $('cErr'), async () => { await faz(); $('dConf').close(); $('dForm').close(); }); };
    $('dConf').showModal();
  }
  $('bBloq').onclick = () => {
    const u = ATUAL;
    if (!u.ativo) { ocupa($('dForm'), $('fErr'), async () => { await muda({ acao: 'desbloquear', id: u.id }); $('dForm').close(); await depois(`Login de ${u.nome} desbloqueado. A senha continua a mesma.`); }); return; }
    confirma(`Bloquear ${u.nome}?`, `O login "${u.usuario}" deixa de entrar e as telas abertas saem em até 10 minutos. Dá para desbloquear depois.`, 'Bloquear', async () => { await muda({ acao: 'bloquear', id: u.id }); await depois(`Login de ${u.nome} bloqueado.`); });
  };
  $('bExc').onclick = () => { const u = ATUAL; confirma(`Excluir ${u.nome}?`, `O login "${u.usuario}" é apagado, com as cidades e as telas dele. Não dá para desfazer.`, 'Excluir', async () => { await muda({ acao: 'excluir', id: u.id }); await depois(`Login de ${u.nome} excluído.`); }); };

  // ---------------------------------------------------------------- exportar
  $('bExp').onclick = async () => {
    const b = $('bExp'); b.disabled = true;
    try {
      const j = await pede({ acao: 'exportar' }), a = el('a', { href: URL.createObjectURL(new Blob([JSON.stringify(j, null, 2)], { type: 'application/json' })), download: 'usuarios-painel-' + quandoTxt(Date.now()).slice(0, 10).split('/').reverse().join('-') + '.json' });
      document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      mensagem('ok', 'Arquivo de usuários baixado. Ele não traz senhas.');
    } catch (e) { mensagem('erro', e.message); }
    b.disabled = false;
  };

  // ---------------------------------------------------------------- abertura
  const refaz = () => { if (OCUPADO || $('dNova').open || ($('dForm').open && TC.podeFuncao('adm'))) setTimeout(refaz, 1000); else location.reload(); };   // o acesso terminou ou mudou: espera a senha nova ser anotada (e, se ainda é administrador, o formulário aberto) e recarrega
  (async () => {
    let r = '';
    if (!TC.acesso()) { r = await TC.revalidar(); if (r === 'ok') { location.reload(); return; } }
    const g = TC.acesso(), adm = !!g && !!g.sb && TC.podeFuncao('adm');
    $('sair').hidden = !g; $('sub').textContent = g && g.sb ? 'Você entrou como ' + g.n : '';
    $('restrita').hidden = adm; TC.menu(); $('cf').hidden = !adm; TC.vigiar(refaz);
    if (adm) { aba(false); carregaLista(); return; }
    if (r === 'offline') { $('restT').hidden = false; $('restT').textContent = FORA; }
  })();
});
