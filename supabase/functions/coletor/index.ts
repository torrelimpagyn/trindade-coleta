// Função "coletor": recebe da coleta as chaves de leitura e grava no banco. Só grava, nunca devolve chaves.
// Pedido: POST com o cabeçalho x-coletor-token e {"chaves": [...], "tratativas"?: {...}}. Quem confere o token é este código.
// Nenhum registro (log) leva cabeçalho, corpo ou valor: só o tipo do erro.
import { chaveDefault, tokenConfere, validarCarga } from './regras.js';

const responde = (status: number, corpo: unknown) =>
  new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });

Deno.serve(async (req: Request) => {
  if (req.method !== 'POST') return responde(405, { erro: 'método' });
  const url = Deno.env.get('SUPABASE_URL'), secreta = chaveDefault(Deno.env.get('SUPABASE_SECRET_KEYS'));
  const esperado = (Deno.env.get('TOKEN_COLETOR') ?? '').trim();
  if (!url || !secreta || esperado.length < 32) return responde(500, { erro: 'configuracao' });
  if (!tokenConfere(req.headers.get('x-coletor-token'), esperado)) return responde(401, { erro: 'não autorizado' });

  const carga = await req.json().catch(() => null);
  const conferida = validarCarga(carga);
  if (!conferida.ok) return responde(400, { erro: conferida.erro });

  try {
    const { chaves, tratativas } = carga;
    const r = await fetch(url + '/rest/v1/rpc/coletor_gravar', {
      method: 'POST',
      headers: { apikey: secreta, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p: { chaves, tratativas } }),
      signal: AbortSignal.timeout(8000),   // a coleta espera 10 segundos
    });
    const mudaram = r.ok ? await r.json() : null;
    if (typeof mudaram === 'number') return responde(200, { ok: true, mudaram });
    console.error('coletor_gravar: resposta', r.status);
  } catch (e) {
    console.error('coletor_gravar:', (e as Error)?.name);
  }
  return responde(502, { erro: 'banco' });
});
