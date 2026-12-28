// Acesso ao site: login de cada usuário, conferido no Supabase, ou a senha geral (usuário em branco: acesso a tudo).
// Depois do login, a função meu_acesso devolve as cidades, as funções e as chaves de leitura liberadas para a pessoa.
// As chaves servem para abrir, no aparelho, os arquivos criptografados que a coleta publica.
// No aparelho ficam: tc_login (a última resposta, com a hora em conf), tc_sb (a sessão: token, renovação e vencimento) e tc_login_exp
// (30 dias contados do login, quando a pessoa marca "Lembrar"). A senha geral fica em tc_acesso e tc_acesso_exp, os nomes de sempre:
// uma página antiga ainda aberta só mexe neles e não derruba o login. O endereço do serviço vem de supabase-config.js.
const TC = (() => {
  // Troca da senha geral. Ao mudar um destes valores, suba o ?v= do acesso.js nas quatro páginas e a VERSAO de index.html e alertas.html.
  const AVISO_SENHA_GERAL = '';           // texto com a data, no alto do painel e de Alertas, só para quem entrou com a senha geral; vazio, não aparece
  const SENHA_GERAL_ENCERRADA = false;    // true: só entra quem tem usuário, e a senha geral guardada sai do aparelho
  const EMERGENCIA_DIAS = 0;              // serviço de login fora do ar por muito tempo: por quantos dias, em vez de 24 horas, vale o último acesso confirmado. Enquanto não for 0, os 30 dias não apagam o login
  const CHAVE = 'tc_acesso', VALE = 'tc_acesso_exp', LOGIN = 'tc_login', LOGIN_VALE = 'tc_login_exp', SESSAO = 'tc_sb', AVISO = 'tc_aviso';
  const DO_LOGIN = [LOGIN, LOGIN_VALE, SESSAO], DA_GERAL = [CHAVE, VALE, 'tc_pw', 'tc_pw_exp'], DO_ACESSO = [...DA_GERAL, ...DO_LOGIN], DA_PESSOA = ['tc_alertas_cfg', 'tc_operador'];
  const MIN = 60e3, DIA = 864e5, DUR = 30 * DIA, FOLGA = 5 * MIN, INTERVALO = 10 * MIN, ESPERA = 20e3;
  const FORA = 'Serviço de login fora do ar. Tente de novo em alguns minutos.', ERRADA = 'Usuário ou senha incorretos.';
  const ENCERRADA = 'A senha geral deixou de funcionar. Entre com o seu usuário.';
  const BLOQUEADO = 'Acesso bloqueado. Procure a Torre de Controle.';
  const MSG = { invalid_credentials: ERRADA, user_banned: BLOQUEADO, email_not_confirmed: 'Cadastro incompleto. Procure a Torre de Controle.',
    email_provider_disabled: FORA, captcha_failed: FORA };
  const TERMINOU = ['refresh_token_not_found', 'session_not_found', 'session_expired', 'refresh_token_already_used', 'user_banned', 'user_not_found'];
  const te = new TextEncoder(), b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  // Mesma regra de supabase/functions/*/regras.js: "João Silva" e "joao silva" são o mesmo login (joao.silva).
  const normUsuario = s => String(s == null ? '' : s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase().replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '');

  const SC = new Map(), KC = new Map();   // chaves já derivadas: SC da senha geral por cidade, KC de cada arquivo (o PBKDF2 é lento de propósito)

  // ---------------------------------------------------------------- o que fica guardado no aparelho
  const MEM = new Map();   // só é usada quando o navegador não deixa guardar: o acesso dura enquanto a página estiver aberta
  const memoria = { getItem: k => MEM.has(k) ? MEM.get(k) : null, setItem: (k, v) => { MEM.set(k, String(v)); }, removeItem: k => { MEM.delete(k); } };
  const sessao = () => { try { return sessionStorage; } catch (e) { return null; } };
  const local = () => { try { return localStorage; } catch (e) { return null; } };
  const lugares = () => [sessao(), local(), memoria].filter(Boolean);
  const ler = (s, k) => { try { return s.getItem(k); } catch (e) { return null; } };
  const lerObj = (s, k) => { try { const x = JSON.parse(s.getItem(k)); return x && typeof x === 'object' ? x : null; } catch (e) { return null; } };
  const tirar = (s, ks) => { for (const k of ks) try { s.removeItem(k); } catch (e) {} };
  const limpar = ks => { for (const s of lugares()) tirar(s, ks); };
  const geral = s => ({ n: 'Senha geral', adm: 1, m: s });
  const temGeral = s => !!((lerObj(s, CHAVE) || {}).m || ler(s, 'tc_pw'));
  // Devolve {s: onde está, g: acesso, sb: sessão} ou null. Cada aba usa primeiro o que é só dela.
  function guardado() {
    const agora = Date.now(), L = local();
    for (const s of lugares()) {
      const sb = lerObj(s, SESSAO); let g = SENHA_GERAL_ENCERRADA ? null : lerObj(s, CHAVE);
      if (!g || !g.m) { g = sb && lerObj(s, LOGIN); if (!g || !g.sb) g = null; }
      if (!g && !sb) continue;
      const daGeral = !!(g && g.m), venceu = s === L && !(agora < (+ler(s, daGeral ? VALE : LOGIN_VALE) || 0));
      if (venceu && (daGeral || !EMERGENCIA_DIAS)) { sair(); return null; }
      return { s, g, sb: g && g.m ? null : sb };
    }
    if (!SENHA_GERAL_ENCERRADA) for (const s of lugares()) {   // senha geral guardada antes dos logins (tc_pw)
      const p = ler(s, 'tc_pw'), x = s === L ? +ler(s, 'tc_pw_exp') || 0 : 0;
      if (p && x && agora >= x) { sair(); return null; }
      if (p) return { s, g: geral(p), sb: null };
    }
    return null;
  }
  function gravar(s, sb, g) {   // a sessão antes do acesso: um acesso por login sem sessão não vale
    try { if (sb) s.setItem(SESSAO, JSON.stringify(sb)); if (g) s.setItem(g.m ? CHAVE : LOGIN, JSON.stringify(g)); }
    catch (e) {
      const sb1 = sb || lerObj(s, SESSAO), g1 = g || lerObj(s, LOGIN);
      tirar(s, DO_ACESSO);
      if (sb1) memoria.setItem(SESSAO, JSON.stringify(sb1)); if (g1) memoria.setItem(g1.m ? CHAVE : LOGIN, JSON.stringify(g1));
    }
  }
  function novoAcesso(sb, g, lembrar) {   // troca tudo o que havia pelo acesso que acabou de entrar
    limpar([...DO_ACESSO, AVISO]); KC.clear(); SC.clear();
    let s = (lembrar ? local() : sessao()) || memoria;
    if (lembrar) try { s.setItem(g.m ? VALE : LOGIN_VALE, String(Date.now() + DUR)); } catch (e) { s = memoria; }
    gravar(s, sb, g);
    ANTES = marca();
    return g;
  }
  function sair() {
    const abertas = new Set(lugares().map(s => (lerObj(s, SESSAO) || {}).a).filter(Boolean));
    limpar([...DO_ACESSO, ...DA_PESSOA]); KC.clear(); SC.clear();
    abertas.forEach(encerrar);
  }
  function terminou(onde) {   // saída decidida pelo servidor: a tela de entrada mostra o aviso. A senha geral que outra aba guardou no aparelho continua
    for (const s of lugares()) if (s === onde || SENHA_GERAL_ENCERRADA || !temGeral(s)) tirar(s, [...DO_ACESSO, ...DA_PESSOA]);
    KC.clear(); SC.clear();
    try { sessionStorage.setItem(AVISO, '1'); } catch (e) { memoria.setItem(AVISO, '1'); }
    return 'inativo';
  }
  function aviso() {
    const v = lugares().map(s => ler(s, AVISO)).filter(Boolean);   // '1': a sessão terminou; '2': a senha geral guardada saiu do aparelho
    limpar([AVISO]);
    return v.some(x => x !== '2') ? 'Sua sessão terminou. Entre de novo.' : v.length && SENHA_GERAL_ENCERRADA && !acesso() ? ENCERRADA : null;
  }
  function tirarGeral() {   // sem login guardado, deixa o sinal onde a senha geral estava: a próxima tela de entrada diz por que ela não abre mais, mesmo que outra página tenha aberto antes
    const onde = lugares().filter(temGeral);
    limpar(DA_GERAL);
    if (!guardado()) for (const s of onde) try { s.setItem(AVISO, '2'); } catch (e) { memoria.setItem(AVISO, '2'); }
  }

  // ---------------------------------------------------------------- permissões
  function acesso() {
    const p = guardado(), g = p && p.g;
    if (!g) return null;
    return g.m || Math.abs(Date.now() - g.conf) <= (EMERGENCIA_DIAS || 1) * DIA ? g : null;   // sem confirmação do servidor, o login vale por 24 horas
  }
  const pode = (g, slug) => !!g && !!(g.adm || (g.c && g.c[slug]));
  const cidades = lista => { const g = acesso(); return g ? lista.filter(c => pode(g, c.s)) : lista; };
  const avisoGeral = () => (acesso() || {}).m ? AVISO_SENHA_GERAL : '';
  // Cada tela é uma permissão: rotas, cidades, hist, alertas e endereco. "painel" são os dados do dia, que vão com Rotas e Cidades; sem nenhuma das duas,
  // o acesso foi gravado antes de as telas serem separadas e continua com as que abria. Sem a marca "t", quem o guardou no aparelho foi a versão anterior.
  function podeFuncao(f) {
    const g = acesso(), L = g && g.f || [];
    return !!g && !!(g.m || g.adm || L.includes(f) || (f === 'endereco' && !g.t) || (['rotas', 'cidades', 'endereco'].includes(f) && L.includes('painel') && !L.includes('rotas') && !L.includes('cidades')));
  }
  function menu() {   // esconde da barra as telas que o login não tem; sem acesso, a barra mostra tudo
    const g = acesso();
    document.querySelectorAll('.q-nav-item[data-tela]').forEach(a => { a.hidden = !!g && !podeFuncao(a.dataset.tela); });
  }

  // ---------------------------------------------------------------- conversa com o Supabase
  const temSB = () => typeof SB !== 'undefined' && !!SB && !!SB.url;
  const cabecalhos = token => Object.assign({ apikey: SB.chave, 'Content-Type': 'application/json' }, token ? { Authorization: 'Bearer ' + token } : {});
  // Devolve {st, j, cod}: situação (0 = sem resposta), corpo quando é JSON e o código do erro.
  async function pedir(caminho, corpo, token) {
    let st = 0, j = null;
    try {
      const o = { method: 'POST', headers: cabecalhos(token), body: JSON.stringify(corpo), cache: 'no-store' };
      if (typeof AbortSignal !== 'undefined' && AbortSignal.timeout) o.signal = AbortSignal.timeout(ESPERA);
      const r = await fetch(SB.url + caminho, o);
      st = r.status;
      if (/json/i.test(r.headers.get('Content-Type') || '')) j = await r.json();
    } catch (e) { j = null; }
    if (!j || typeof j !== 'object') j = null;
    return { st, j, cod: j ? j.error_code || (typeof j.code === 'string' ? j.code : '') : '' };
  }
  function encerrar(token) {   // avisa que a sessão acabou, sem esperar resposta
    if (!temSB()) return;
    try { fetch(SB.url + '/auth/v1/logout?scope=local', { method: 'POST', headers: cabecalhos(token), keepalive: true }).catch(() => {}); } catch (e) {}
  }
  const sessaoDe = R => R.st === 200 && R.j && R.j.access_token && R.j.refresh_token
    ? { a: R.j.access_token, r: R.j.refresh_token, exp: Date.now() + (+R.j.expires_in || 3600) * 1000 } : null;
  async function meuAcesso(token) {   // {st, nao: true} = recusado; {st, g} = acesso; {st} = sem resposta que sirva
    const R = await pedir('/rest/v1/rpc/meu_acesso', {}, token), j = R.j;
    if (R.st !== 200 || !j) return { st: R.st };
    if (j.ok === false) return { st: 200, nao: true };
    if (j.ok !== true || !Array.isArray(j.cidades) || !Array.isArray(j.funcoes)) return { st: 200 };
    return { st: 200, g: { n: j.nome || j.usuario, u: j.usuario, adm: j.adm ? 1 : 0, sb: 1, c: Object.fromEntries(j.cidades.map(c => [c, 1])), f: j.funcoes,
      k: j.chaves || {}, trat: j.tratativas || null, conf: Date.now(), t: 1 } };   // t: guardado com uma permissão por tela
  }

  // Token com pelo menos 5 minutos de vida: {a: token} ou {r: 'geral' | 'inativo' | 'offline'}. velho: token que o servidor acabou de recusar.
  function vivo(velho) {
    const p = guardado();
    if (p && p.g && p.g.m) return { r: 'geral' };
    if (!p || !p.sb) return { r: 'inativo' };
    return p.sb.a !== velho && p.sb.exp - Date.now() >= FOLGA ? { a: p.sb.a } : null;
  }
  let RENOVANDO = null;
  async function tokenVivo(velho) {
    const t = vivo(velho);
    if (t) return t;
    if (!temSB()) return { r: 'offline' };
    if (!RENOVANDO) RENOVANDO = comTrava(() => renovar(velho)).finally(() => { RENOVANDO = null; });
    return RENOVANDO;
  }
  async function comTrava(f) {   // uma aba renova por vez
    let foi = false; const g = () => { foi = true; return f(); };
    try { if (navigator.locks) return await navigator.locks.request(SESSAO, g); } catch (e) { if (foi) return { r: 'offline' }; }
    return f();
  }
  async function renovar(velho) {
    const t = vivo(velho);   // relê: outra aba pode ter renovado enquanto esta esperava
    if (t) return t;
    const { r } = guardado().sb, R = await pedir('/auth/v1/token?grant_type=refresh_token', { refresh_token: r });
    const nova = sessaoDe(R), acabou = TERMINOU.includes(R.cod);
    if (!nova && !acabou) return { r: 'offline' };
    const p = guardado();
    if (!p || !p.sb || p.sb.r !== r) return vivo(velho) || { r: 'offline' };   // a pessoa saiu ou outra aba trocou a sessão durante o pedido
    if (!nova) return { r: terminou(p.s) };
    gravar(p.s, nova, null);
    return { a: nova.a };
  }

  let CONFIRMANDO = null;   // as chamadas simultâneas (o início abre todas as cidades de uma vez) dividem uma confirmação só
  function revalidar() {
    if (!CONFIRMANDO) CONFIRMANDO = confirmar().finally(() => { CONFIRMANDO = null; });
    return CONFIRMANDO;
  }
  async function confirmar() {
    for (let volta = 0; volta < 3; volta++) {
      let t = await tokenVivo();
      if (t.r) return t.r;
      if (!temSB()) return 'offline';
      let R = await meuAcesso(t.a);
      if (R.st === 401) { t = await tokenVivo(t.a); if (t.r) return t.r; R = await meuAcesso(t.a); }
      if (!R.g && !R.nao) return 'offline';
      const p = guardado();
      if (!p || !p.sb) return p ? 'geral' : 'inativo';   // a pessoa saiu durante o pedido: nada é gravado
      if (p.sb.a !== t.a) continue;                      // a sessão guardada mudou: confirma a nova
      if (R.nao) return terminou(p.s);
      if (R.g.adm && p.s === local()) {                  // administrador fica só na sessão do navegador
        tirar(p.s, DO_ACESSO);
        gravar(sessao() || memoria, p.sb, R.g);
      } else gravar(p.s, null, R.g);
      return 'ok';
    }
    return 'offline';
  }
  async function token() { return (await tokenVivo()).a || null; }

  // Chama aoMudar(resultado) quando o acesso termina ou quando a pessoa, as cidades ou as funções mudam em relação ao que esta página tinha.
  const marca = () => { const g = acesso(); return !g ? '' : g.m ? 'geral' : JSON.stringify([g.u, g.adm, Object.keys(g.c).sort(), [...g.f].sort(), podeFuncao('endereco')]); };
  let ANTES = marca();   // o que a página tinha ao abrir
  function vigiar(aoMudar) {
    let ult = null;
    const conferir = async () => {
      if (document.visibilityState === 'hidden' || (ult !== null && Math.abs(Date.now() - ult) < INTERVALO)) return;
      ult = Date.now();
      const r = await revalidar(), antes = ANTES;
      ANTES = marca();
      if (r === 'inativo' ? antes && antes !== 'geral' : antes !== ANTES) aoMudar(r);
    };
    conferir();
    setInterval(conferir, MIN);
    document.addEventListener('visibilitychange', conferir);
  }

  // ---------------------------------------------------------------- arquivos criptografados
  function derivar(m, nome) {   // senha geral: a mesma conta que a coleta faz para cada cidade
    const id = m + '|' + nome;
    if (!SC.has(id)) SC.set(id, (async () => {
      const k = await crypto.subtle.importKey('raw', te.encode(m), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      return b64url(await crypto.subtle.sign('HMAC', k, te.encode('tc-cidade|' + nome)));
    })());
    return SC.get(id);
  }
  // Chaves a tentar, a atual primeiro. Dia fechado (hist): as do histórico e depois as do painel, que abrem os dias ainda não regravados.
  async function senhaCidade(slug, funcao = 'painel') {
    const g = acesso();
    if (!g) return [];
    if (g.m) return [await derivar(g.m, funcao === 'alertas' ? 'alertas|' + slug : slug)];
    const k = g.k[slug] || {}, de = f => k[f] || [];
    return (funcao === 'hist' ? [...de('hist'), ...de('painel')] : de(funcao)).filter(Boolean);
  }
  function chave(pw, e) {
    const it = Math.min(Math.max(+e.it || 200000, 100000), 5000000), id = e.sal + '|' + it + '|' + pw;
    if (!KC.has(id)) {
      if (KC.size > 40) KC.clear();
      const k = crypto.subtle.importKey('raw', te.encode(pw), 'PBKDF2', false, ['deriveKey'])
        .then(k0 => crypto.subtle.deriveKey({ name: 'PBKDF2', salt: b64(e.sal), iterations: it, hash: 'SHA-256' }, k0, { name: 'AES-GCM', length: 256 }, false, ['decrypt']));
      KC.set(id, k); k.catch(() => KC.delete(id));
    }
    return KC.get(id);
  }
  async function abrirCom(pw, e) {
    let raw = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b64(e.iv) }, await chave(pw, e), b64(e.dados));
    if (e.z) raw = await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return JSON.parse(new TextDecoder().decode(raw));
  }
  // Abre um arquivo .enc.json da cidade com as chaves dela. Na senha geral, tenta também a própria senha (arquivo com todas as cidades).
  // No login, se havia chave e nenhuma abriu, confirma o acesso uma vez e tenta com as chaves que vierem.
  async function abrir(e, slug, funcao = 'painel') {
    const vistas = new Set(); let erro = null;
    const tentar = async () => {
      const g = acesso();
      for (const pw of [...await senhaCidade(slug, funcao), g && g.m]) {
        if (!pw || vistas.has(pw)) continue;
        vistas.add(pw);
        try { return { d: await abrirCom(pw, e) }; } catch (x) { erro = x; }
      }
      return null;
    };
    let r = await tentar();
    if (!r && vistas.size) {
      r = await tentar();   // outra abertura pode ter acabado de trazer a chave nova
      const g = acesso();
      if (!r && g && g.sb) { await revalidar(); r = await tentar(); }
    }
    if (r) return r.d;
    const x = new Error('sem acesso'); x.name = 'OperationError'; x.causa = erro; throw x;
  }

  // ---------------------------------------------------------------- entrada
  async function entrar(usuario, senha, lembrar) {   // devolve o acesso ou lança um erro com a mensagem para a tela
    if (!String(usuario || '').trim()) {
      if (SENHA_GERAL_ENCERRADA) throw Object.assign(new Error(ENCERRADA), { usuario: true });   // usuario: o que falta é o usuário, não a senha
      return novoAcesso(null, geral(senha), lembrar);
    }
    if (/@/.test(usuario)) throw new Error('Digite só o usuário, sem @ nem e-mail.');
    const u = normUsuario(usuario);
    if (!u) throw new Error(ERRADA);
    if (!temSB()) throw new Error(FORA);
    const L = await pedir('/auth/v1/token?grant_type=password', { email: u + '@' + SB.dominio, password: senha }), sb = sessaoDe(L);
    if (!sb) throw new Error(L.st === 429 ? 'Muitas tentativas. Aguarde alguns minutos.' : MSG[L.cod] || (L.j && (L.st === 400 || L.st === 422) ? ERRADA : FORA));
    const R = await meuAcesso(sb.a);
    if (R.nao) { encerrar(sb.a); throw new Error(BLOQUEADO); }
    if (!R.g) throw new Error(FORA);
    return novoAcesso(sb, R.g, lembrar && !R.g.adm);
  }
  if (SENHA_GERAL_ENCERRADA) tirarGeral();
  return { acesso, cidades, pode, podeFuncao, menu, senhaCidade, abrir, entrar, sair, revalidar, aviso, avisoGeral, geralEncerrada: SENHA_GERAL_ENCERRADA, token, vigiar, normUsuario };
})();
