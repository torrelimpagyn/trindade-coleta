// Acesso ao site: login de cada usuário (só as cidades liberadas para ele) ou a senha geral (acesso a tudo).
// Cada cidade tem a própria senha de dados (a coleta deriva da senha geral: HMAC-SHA256(senha geral, "tc-cidade|<cidade>")).
// O arquivo c/usuarios.json traz, para cada usuário, as senhas das cidades dele criptografadas com a senha do usuário.
// Nada aqui sai do aparelho: as senhas só servem para abrir os arquivos criptografados.
const TC = (() => {
  const CHAVE = 'tc_acesso', VALE = 'tc_acesso_exp', DUR = 30 * 864e5;
  const RAW = 'https://raw.githubusercontent.com/torrelimpagyn/trindade-coleta/dados/';
  const te = new TextEncoder(), b64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();
  const hex = b => [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('');
  const b64url = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  let MEM = null;
  function guardar(g, lembrar) {
    MEM = g;
    try {
      if (lembrar) { localStorage.setItem(CHAVE, JSON.stringify(g)); localStorage.setItem(VALE, Date.now() + DUR); }
      else sessionStorage.setItem(CHAVE, JSON.stringify(g));
    } catch (e) {}
  }
  function sair() {
    MEM = null; KC.clear(); SC.clear();
    for (const k of [CHAVE, VALE, 'tc_pw', 'tc_pw_exp']) { try { localStorage.removeItem(k); } catch (e) {} try { sessionStorage.removeItem(k); } catch (e) {} }
  }
  function acesso() {
    try { const s = sessionStorage.getItem(CHAVE); if (s) return JSON.parse(s); } catch (e) {}
    try {
      const p = localStorage.getItem(CHAVE);
      if (p) { if (Date.now() < (+localStorage.getItem(VALE) || 0)) return JSON.parse(p); sair(); return null; }
    } catch (e) {}
    try {   // senha geral guardada antes dos logins (tc_pw): continua valendo como acesso a tudo
      const s = sessionStorage.getItem('tc_pw');
      if (s) return { n: 'Senha geral', adm: 1, m: s };
      const p = localStorage.getItem('tc_pw');
      if (p) { const x = +localStorage.getItem('tc_pw_exp') || 0; if (!x || Date.now() < x) return { n: 'Senha geral', adm: 1, m: p }; sair(); return null; }
    } catch (e) {}
    return MEM;
  }
  const pode = (g, slug) => !!g && (g.adm || !!(g.c && g.c[slug]));
  const cidades = lista => { const g = acesso(); return g ? lista.filter(c => pode(g, c.s)) : lista; };
  const SC = new Map();
  async function senhaCidade(slug) {   // senha dos dados da cidade
    const g = acesso();
    if (!g) return null;
    if (g.c && g.c[slug]) return g.c[slug];
    if (!g.m) return null;
    const id = g.m + '|' + slug;
    if (!SC.has(id)) SC.set(id, (async () => {
      const k = await crypto.subtle.importKey('raw', te.encode(g.m), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      return b64url(await crypto.subtle.sign('HMAC', k, te.encode('tc-cidade|' + slug)));
    })());
    return SC.get(id);
  }
  const KC = new Map();   // chave já derivada (o PBKDF2 é lento de propósito)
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
  // Abre um arquivo .enc.json da cidade: com a senha da cidade; com a senha geral, também os arquivos antigos
  // (gravados antes das senhas por cidade e ainda não regravados pela coleta).
  async function abrir(e, slug) {
    const g = acesso(), tentar = [await senhaCidade(slug), g && g.m].filter(Boolean);
    let erro = null;
    for (const pw of tentar) { try { return await abrirCom(pw, e); } catch (x) { erro = x; } }
    const x = new Error('sem acesso'); x.name = 'OperationError'; x.causa = erro; throw x;
  }
  async function entrar(usuario, senha, lembrar) {   // devolve o acesso ou lança um erro com a mensagem para a tela
    sair();
    if (!norm(usuario)) { const g = { n: 'Senha geral', adm: 1, m: senha }; guardar(g, lembrar); return g; }
    let U = null;
    for (const u of [RAW + 'c/usuarios.json?t=' + Date.now(), 'c/usuarios.json?t=' + Date.now()]) {
      try { const r = await fetch(u, { cache: 'no-store' }); if (r.ok) { U = await r.json(); break; } } catch (e) {}
    }
    if (!U || !U.u) throw new Error('Os logins ainda não foram publicados. Tente de novo em alguns minutos.');
    const id = hex(await crypto.subtle.digest('SHA-256', te.encode('tc-usuario|' + norm(usuario)))).slice(0, 24), e = U.u[id];
    if (!e) throw new Error('Usuário ou senha incorretos.');
    let g;
    try { g = await abrirCom(senha, e); } catch (x) { throw new Error('Usuário ou senha incorretos.'); }
    guardar(g, lembrar);
    return g;
  }
  return { acesso, cidades, pode, senhaCidade, abrir, entrar, sair };
})();
