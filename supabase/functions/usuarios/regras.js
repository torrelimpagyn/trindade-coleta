// Regras puras das funções "coletor" e "usuarios": nada aqui usa rede nem banco.
// Existem duas cópias idênticas deste arquivo, uma em cada função: mudou uma, copie para a outra (um teste confere).
// As listas são as mesmas de supabase/001_esquema.sql, 002_etapa2.sql e 003_telas.sql (o teste também confere).

export const CIDADES = ['trindade', 'anapolis', 'araguari', 'ariquemes', 'cidade-ocidental', 'jandira', 'jatai', 'luziania',
  'pirenopolis', 'santa-vitoria', 'timoteo', 'valparaiso', '_outras'];   // "_outras": veículos sem cidade, só nos alertas
export const FUNCOES = ['painel', 'rotas', 'cidades', 'hist', 'alertas', 'tratar', 'endereco'];   // uma por tela, mais "painel" (os dados do dia, que vão com Rotas e Cidades) e "tratar"
export const FUNCOES_CHAVE = ['painel', 'hist', 'alertas'];   // "hist" só na carga nova e só nas cidades

const PLANILHA = 'https://script.google.com/macros/s/';
const texto = v => typeof v === 'string' && v !== '';
const objeto = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const nao = erro => ({ok: false, erro});
const semAcento = s => String(s ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/* ---------- usuário e e-mail interno ---------- */
export const normUsuario = s => semAcento(s).trim().replace(/\s+/g, '.').replace(/[^a-z0-9._-]/g, '').replace(/\.{2,}/g, '.').replace(/^\.|\.$/g, '');
export const emailInterno = (usuario, dominio) => normUsuario(usuario) + '@' + dominio;

/* ---------- carga enviada pela coleta ---------- */
// A carga nova traz "prontas", a lista (que pode ser vazia) das cidades sem nada gravado com chave anterior.
export const cargaNova = obj => objeto(obj) && 'prontas' in obj;
// O erro nunca repete o que foi recebido.
export function validarCarga(obj) {
  if (!objeto(obj) || !Array.isArray(obj.chaves) || !obj.chaves.length) return nao('Carga sem chaves.');
  if (obj.chaves.length > 40) return nao('Carga com mais de 40 chaves.');
  const vistas = new Set(), nova = cargaNova(obj);
  for (const c of obj.chaves) {
    if (!objeto(c) || !CIDADES.includes(c.cidade)) return nao('Cidade fora da lista.');
    if (!FUNCOES_CHAVE.includes(c.funcao) || (c.funcao === 'hist' && !nova) || (c.cidade === '_outras' && c.funcao !== 'alertas')) return nao('Função fora da lista.');
    if (!texto(c.senha) || c.senha.length > 200) return nao('Senha vazia ou inválida.');
    const id = c.cidade + '|' + c.funcao;
    if (vistas.has(id)) return nao('Chave repetida.');
    vistas.add(id);
  }
  if (nova && (!Array.isArray(obj.prontas) || obj.prontas.length > CIDADES.length || obj.prontas.some(c => !CIDADES.includes(c)))) return nao('Lista de cidades prontas inválida.');
  if (obj.tratativas !== undefined) {
    const t = obj.tratativas;
    if (!objeto(t) || !texto(t.url) || !t.url.startsWith(PLANILHA) || !texto(t.chave)) return nao('Dados da planilha inválidos.');
  }
  return {ok: true};
}

/* ---------- comparação do token e leitura das chaves do projeto ---------- */
// Percorre sempre o texto inteiro: o tempo não depende de onde está a diferença.
export function iguais(a, b) {
  const x = String(a), y = String(b), n = Math.max(x.length, y.length);
  let dif = x.length ^ y.length;
  for (let i = 0; i < n; i++) dif |= (x.charCodeAt(i) || 0) ^ (y.charCodeAt(i) || 0);
  return dif === 0;
}
export const tokenConfere = (recebido, esperado) => texto(recebido) && texto(esperado) && esperado.length >= 32 && iguais(recebido, esperado);

// SUPABASE_SECRET_KEYS e SUPABASE_PUBLISHABLE_KEYS são um JSON {"default": "..."}. Sem a entrada, devolve ''.
export function chaveDefault(json) {
  try {
    const v = JSON.parse(json).default;
    return texto(v) ? v : '';
  } catch { return ''; }
}

/* ---------- cadastro de usuário ---------- */
export function validarUsuario(obj) {
  if (!objeto(obj)) return nao('Dados do usuário ausentes.');
  const escrito = v => typeof v === 'string' ? v : '';
  const usuario = normUsuario(escrito(obj.usuario));
  const nome = escrito(obj.nome).replace(/\p{Cf}/gu, '').replace(/\s+/g, ' ').replace(/\p{Cc}/gu, '').replace(/ {2,}/g, ' ').trim();   // só o que aparece na tela
  if (/[@/]/.test(escrito(obj.usuario))) return nao('O usuário não pode ter "@" nem "/".');
  if (usuario.length < 3 || usuario.length > 60 || !/[a-z0-9]/.test(usuario)) return nao('O usuário precisa ter de 3 a 60 letras ou números.');
  if (!nome || nome.length > 80) return nao('Preencha o nome, com até 80 letras.');
  if (typeof obj.adm !== 'boolean') return nao('Informe se o usuário é administrador.');
  if (obj.adm) return {ok: true, limpo: {usuario, nome, adm: true, cidades: [], funcoes: []}};   // administrador usa tudo
  // A tela de Configurações manda "telas: 1". Sem isso, o pedido veio de uma página aberta antes de as telas serem separadas, que apagaria as que não conhece.
  if (obj.telas !== 1) return nao('As permissões mudaram. Atualize a página e tente de novo.');
  const {cidades, funcoes} = obj;
  if (!Array.isArray(cidades) || cidades.some(c => !CIDADES.includes(c))) return nao('Cidade fora da lista.');
  if (!Array.isArray(funcoes) || funcoes.some(f => !FUNCOES.includes(f))) return nao('Função fora da lista.');
  if (!funcoes.length) return nao('Marque pelo menos uma tela.');
  if (!cidades.length) return nao('Marque pelo menos uma cidade.');
  // "painel" (os dados do dia) vai junto com Rotas ou Cidades, e só com elas.
  if (funcoes.includes('painel') !== (funcoes.includes('rotas') || funcoes.includes('cidades'))) return nao('As permissões mudaram. Atualize a página e tente de novo.');
  if (funcoes.includes('tratar') && !funcoes.includes('alertas')) return nao('"Tratar alertas" precisa da tela Alertas.');
  if (cidades.includes('_outras') && !funcoes.includes('alertas')) return nao('"Veículos sem cidade" precisa da tela Alertas.');
  if (['painel', 'hist'].some(f => funcoes.includes(f)) && cidades.every(c => c === '_outras')) return nao('Rotas, Cidades e Histórico precisam de pelo menos uma cidade.');
  return {ok: true, limpo: {usuario, nome, adm: false, cidades: CIDADES.filter(c => cidades.includes(c)), funcoes: FUNCOES.filter(f => funcoes.includes(f))}};
}

/* ---------- senha ---------- */
const CONHECIDAS = new RegExp(['quebec', 'limpagyn', 'torre', 'coleta', 'painel', 'senha', 'admin', 'goiania', ...CIDADES.map(c => c.replace(/[^a-z]/g, ''))].join('|'), 'g');
const FILEIRAS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm', 'abcdefghijklmnopqrstuvwxyz'].flatMap(f => [f, [...f].reverse().join('')]);
// Tira os trechos de 4 letras ou mais que seguem o teclado ou o alfabeto, nos dois sentidos.
function semSequencias(s) {
  let r = '';
  for (let i = 0; i < s.length;) {
    let n = 0;
    for (const f of FILEIRAS) { let k = 1; while (i + k <= s.length && f.includes(s.slice(i, i + k))) k++; n = Math.max(n, k - 1); }
    if (n < 4) { r += s[i]; n = 1; }
    i += n;
  }
  return r;
}
export function senhaAceita(senha, usuario) {
  if (typeof senha !== 'string' || senha.length < 10) return nao('A senha precisa ter 10 caracteres ou mais.');
  if (new TextEncoder().encode(senha).length > 72) return nao('A senha pode ter até 72 caracteres.');
  const so = s => semAcento(s).replace(/[^a-z0-9]/g, ''), s = so(senha), u = so(usuario);
  if (u && s.includes(u)) return nao('A senha não pode conter o nome de usuário.');
  // só números, palavra conhecida ou sequência com números, ou poucos caracteres repetidos
  if (/^\d*$/.test(semSequencias(s.replace(CONHECIDAS, ''))) || new Set(senha).size < 4) return nao('Senha fácil de adivinhar. Escolha outra ou deixe o sistema gerar.');
  return {ok: true};
}

// 16 letras e números, sem os que se confundem na leitura (0 O o 1 l I).
const LETRAS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export function gerarSenha() {
  const teto = 256 - 256 % LETRAS.length;   // sorteio sem preferência por nenhuma letra
  for (;;) {
    let s = '';
    while (s.length < 16) for (const b of crypto.getRandomValues(new Uint8Array(32))) if (b < teto && s.length < 16) s += LETRAS[b % LETRAS.length];
    if (/[a-zA-Z]/.test(s) && /\d/.test(s)) return s;
  }
}

/* ---------- senha digitada há pouco ---------- */
// claims: conteúdo do token já validado. Um minuto de folga para relógios diferentes entre servidores.
export const senhaRecente = (claims, agoraSeg) => Array.isArray(claims?.amr) && claims.amr.some(a =>
  a?.method === 'password' && typeof a.timestamp === 'number' && agoraSeg - a.timestamp <= 1800 && a.timestamp - agoraSeg <= 60);
export const exigeSenhaRecente = acao => !['listar', 'auditoria', 'exportar'].includes(acao);
