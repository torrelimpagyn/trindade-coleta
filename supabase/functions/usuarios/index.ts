// Função "usuarios": ações da tela de Configurações, só para administradores.
// Pedido: POST {"acao": "...", ...} com o token do usuário em Authorization. A cada pedido o token é validado no Auth e o banco
// confere se quem pede é administrador ativo. Senha nunca vai para registro (log) nem para a auditoria.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { chaveDefault, emailInterno, exigeSenhaRecente, gerarSenha, senhaAceita, senhaRecente, validarUsuario } from './regras.js';

const DOMINIO = 'painel-coleta.invalid';   // o mesmo valor de "dominio" em docs/supabase-config.js
const CABECALHOS = {
  'Access-Control-Allow-Origin': 'https://torrelimpagyn.github.io',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
};
const responde = (status: number, corpo: unknown) => new Response(JSON.stringify(corpo), { status, headers: CABECALHOS });

// Recusa com mensagem para a tela. O campo é declarado à parte para o arquivo rodar também no Node, nos testes.
class Recusa extends Error {
  status: number;
  constructor(status: number, mensagem: string) { super(mensagem); this.status = status; }
}
const FORA = 'Serviço de login fora do ar. Tente de novo em alguns minutos.';
const NAO_ACHOU = 'Usuário não encontrado.';
const anota = (onde: string, e: any) => console.error(onde + ':', e?.code ?? e?.status ?? e?.name ?? 'erro');   // só o tipo

/** Confere o token no Auth, com a chave publicável, e devolve quem pede e o conteúdo do token. */
async function quemPede(req: Request, url: string, publicavel: string) {
  const token = /^Bearer (\S+)$/i.exec(req.headers.get('Authorization') ?? '')?.[1];
  if (!token) throw new Recusa(401, 'Entre de novo.');
  let status = 0, usuario: any = null;
  try {
    const r = await fetch(url + '/auth/v1/user', { headers: { apikey: publicavel, Authorization: 'Bearer ' + token }, signal: AbortSignal.timeout(10000) });
    status = r.status;
    if (status === 200) usuario = await r.json();
  } catch (e) {
    anota('auth user', e);
    throw new Recusa(503, FORA);
  }
  if (status >= 500 || status === 429 || status === 402) throw new Recusa(503, FORA);
  let claims: any = null;
  try {
    const meio = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    claims = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(meio), (c) => c.charCodeAt(0))));
  } catch { /* não é um token de usuário */ }
  if (status !== 200 || !usuario?.id || claims?.sub !== usuario.id) throw new Recusa(401, 'Entre de novo.');
  return { uid: usuario.id as string, claims };
}

async function atende(req: Request, url: string, secreta: string, publicavel: string) {
  const { uid, claims } = await quemPede(req, url, publicavel);
  const cliente = createClient(url, secreta, { auth: { autoRefreshToken: false, persistSession: false } });
  const auth = cliente.auth.admin;

  // Chama uma função do banco. As recusas dela (P0001) já vêm escritas para a tela; o resto vira mensagem geral.
  const banco = async (nome: string, args: Record<string, unknown> = {}) => {
    const { data, error } = await cliente.rpc(nome, args);
    if (error?.code === 'P0001') throw new Recusa(400, error.message);
    if (error) throw error;
    return data as any;
  };
  // Para o que vem depois da mudança principal: anota a falha e segue. Devolve se deu certo.
  const tenta = async (onde: string, faz: () => Promise<any>) => {
    try {
      const r = await faz();
      if (r?.error) throw r.error;
      return true;
    } catch (e) { anota(onde, e); return false; }
  };

  if (await banco('adm_checar', { p_uid: uid }) !== true) throw new Recusa(403, 'Área restrita a administradores.');
  const corpo = await req.json().catch(() => null);
  if (corpo === null || typeof corpo !== 'object') throw new Recusa(400, 'Pedido inválido.');
  const { acao, id } = corpo;
  if (exigeSenhaRecente(acao) && !senhaRecente(claims, Date.now() / 1000)) throw new Recusa(401, 'confirme_senha');

  const alvo = () => {
    if (typeof id !== 'string' || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)) throw new Recusa(404, NAO_ACHOU);
    return id.toLowerCase();
  };
  const perfil = async () => {
    const p_alvo = alvo(), p = (await banco('adm_listar')).find((x: any) => x.id === p_alvo);
    if (!p) throw new Recusa(404, NAO_ACHOU);
    return p;
  };
  const salvar = (p_alvo: string, p: unknown) => banco('adm_salvar', { p_autor: uid, p_alvo, p });
  const encerrar = (p_alvo: string) => tenta('adm_encerrar_sessoes', () => banco('adm_encerrar_sessoes', { p_alvo }));
  // Em branco, o sistema gera; digitada, passa pelas regras.
  const senhaNova = (usuario: string): string => {
    if (corpo.senha === undefined || corpo.senha === null || corpo.senha === '') return gerarSenha();
    const r = senhaAceita(corpo.senha, usuario);
    if (!r.ok) throw new Recusa(400, r.erro!);
    return corpo.senha;
  };
  const conferido = (dados: unknown) => {
    const r = validarUsuario(dados);
    if (!r.ok) throw new Recusa(400, r.erro!);
    return r.limpo!;
  };
  const recusaDoAuth = (e: any) => {
    if (e.code === 'email_exists') return new Recusa(400, 'Já existe um usuário com esse nome.');
    if (e.code === 'weak_password') return new Recusa(400, 'O serviço de login recusou esta senha. Escolha outra.');
    if (e.code === 'user_not_found') return new Recusa(404, NAO_ACHOU);
    anota('auth', e);
    return new Recusa(502, 'O serviço de login não aceitou a mudança. Tente de novo em alguns minutos.');
  };

  switch (acao) {
    case 'listar':
      return { usuarios: await banco('adm_listar') };
    case 'exportar':
      return { usuarios: await banco('adm_listar'), exportado_em: new Date().toISOString() };
    case 'auditoria': {
      const n = corpo.limite;
      return { registros: await banco('adm_auditoria', { p_limite: Number.isInteger(n) && n > 0 && n <= 1000 ? n : 200 }) };
    }
    case 'criar': {
      const limpo = conferido(corpo), senha = senhaNova(limpo.usuario);
      const { data, error } = await auth.createUser({ email: emailInterno(limpo.usuario, DOMINIO), password: senha, email_confirm: true });
      if (error) throw recusaDoAuth(error);
      const novo = data.user!.id;
      try {
        await salvar(novo, limpo);
      } catch (e) {
        await tenta('desfazer criar', () => auth.deleteUser(novo));
        throw e;
      }
      return { id: novo, senha };
    }
    case 'alterar': {
      const p = await perfil();
      const { nome, adm, cidades, funcoes } = conferido({ ...corpo, usuario: p.usuario });
      await salvar(p.id, { nome, adm, cidades, funcoes });
      return { ok: true };
    }
    case 'senha': {
      const p = await perfil(), senha = senhaNova(p.usuario);
      const { error } = await auth.updateUserById(p.id, { password: senha });
      if (error) throw recusaDoAuth(error);
      await encerrar(p.id);
      const anotou = await tenta('adm_registrar', () => banco('adm_registrar', { p_autor: uid, p_alvo: p.id, p_acao: 'senha' }));
      return anotou ? { senha } : { senha, aviso: 'A senha foi trocada, mas a troca não entrou no registro de alterações.' };
    }
    case 'bloquear': {
      const p_alvo = alvo();
      await salvar(p_alvo, { ativo: false });
      const baniu = await tenta('bloquear', () => auth.updateUserById(p_alvo, { ban_duration: '876000h' }));
      await encerrar(p_alvo);
      if (!baniu) throw new Recusa(502, 'O acesso foi cortado, mas o serviço de login não confirmou. Bloqueie de novo em alguns minutos.');
      return { ok: true };
    }
    case 'desbloquear': {
      const p_alvo = alvo();
      await salvar(p_alvo, { ativo: true });
      if (!await tenta('desbloquear', () => auth.updateUserById(p_alvo, { ban_duration: 'none' }))) {
        throw new Recusa(502, 'O acesso foi liberado, mas o serviço de login não confirmou. Se a pessoa não conseguir entrar, bloqueie e desbloqueie de novo em alguns minutos.');
      }
      return { ok: true };
    }
    case 'excluir': {
      const p_alvo = alvo();
      await banco('adm_excluir', { p_autor: uid, p_alvo });
      if (!await tenta('excluir', () => auth.deleteUser(p_alvo))) {
        throw new Recusa(502, 'O usuário já não entra, mas o cadastro ficou no serviço de login. Apague em Authentication > Users, no Supabase.');
      }
      return { ok: true };
    }
  }
  throw new Recusa(400, 'Ação desconhecida.');
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CABECALHOS });
  const url = Deno.env.get('SUPABASE_URL');
  const secreta = chaveDefault(Deno.env.get('SUPABASE_SECRET_KEYS')), publicavel = chaveDefault(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS'));
  if (!url || !secreta || !publicavel) return responde(500, { erro: 'configuracao' });
  if (req.method !== 'POST') return responde(405, { erro: 'Pedido inválido.' });
  try {
    return responde(200, await atende(req, url, secreta, publicavel));
  } catch (e) {
    if (e instanceof Recusa) return responde(e.status, { erro: e.message });
    anota('usuarios', e);
    return responde(500, { erro: 'Não foi possível concluir. Tente de novo em alguns minutos.' });
  }
});
