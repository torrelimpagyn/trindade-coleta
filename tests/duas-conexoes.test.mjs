// Dois administradores se rebaixam ao mesmo tempo, em duas conexões de verdade. O PGlite de sql.test.mjs tem uma conexão só, por isso este teste
// é à parte: precisa do psql e de um Postgres de teste recém-criado e vazio (nunca o projeto real; num banco já usado, o preparo para no começo).
// Uso: PG_TESTE=postgres://usuario@localhost/teste node --test tests/duas-conexoes.test.mjs        (sem PG_TESTE, o teste é pulado)
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';

const BANCO = process.env.PG_TESTE;
const ler = c => readFileSync(new URL(c, import.meta.url), 'utf8');
const A = '00000000-0000-4000-8000-000000000001', B = '00000000-0000-4000-8000-000000000002';

function conexao() {
  const p = spawn('psql', [BANCO, '-X', '-q', '-A', '-t', '-v', 'ON_ERROR_STOP=1'], {env: {...process.env, PGCLIENTENCODING: 'UTF8'}});
  const c = {saida: '', erro: '', envia: s => p.stdin.write(s + '\n')};
  p.stdout.on('data', d => { c.saida += d; }); p.stderr.on('data', d => { c.erro += d; });
  const fechou = new Promise((ok, no) => { p.on('error', no); p.on('close', ok); });
  c.fim = () => { p.stdin.end(); return fechou; };
  return c;
}
async function roda(sql) { const c = conexao(); c.envia(sql); const cod = await c.fim(); assert.equal(cod, 0, c.erro); return c.saida.trim(); }
async function ate(f, q) { for (let i = 0; i < 50; i++) { if (await f()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('não aconteceu: ' + q); }

test('dois administradores rebaixando um ao outro: o segundo espera, é recusado, e sobra um administrador', {skip: BANCO ? false : 'defina PG_TESTE', timeout: 40000}, async () => {
  await roda(ler('supabase-minimo.sql')); await roda(ler('../supabase/001_esquema.sql'));
  await roda(`insert into auth.users values ('${A}', 'a@x.invalid'), ('${B}', 'b@x.invalid');
    insert into privado.perfil (id, usuario, nome, adm) values ('${A}', 'ana', 'Ana', true), ('${B}', 'bia', 'Bia', true);`);
  const um = conexao(), dois = conexao();
  um.envia(`begin; select 'mudou' from public.adm_salvar('${A}', '${B}', '{"adm": false}');`);
  await ate(() => um.saida.includes('mudou'), 'primeira mudança: ' + um.erro);
  dois.envia(`select 'mudou' from public.adm_salvar('${B}', '${A}', '{"adm": false}');`);
  await ate(async () => await roda(`select count(*) from pg_locks where not granted and relation = 'privado.perfil'::regclass;`) === '1', 'a segunda espera a primeira');
  um.envia('commit;'); assert.equal(await um.fim(), 0, um.erro);
  assert.notEqual(await dois.fim(), 0); assert.match(dois.erro, /Só um administrador ativo pode alterar usuários/); assert.ok(!dois.saida.includes('mudou'));
  assert.equal(await roda('select usuario from privado.perfil where adm and ativo;'), 'ana');
});
