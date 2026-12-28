-- Uma permissão para cada tela: Rotas, Cidades, Histórico, Alertas e Consulta de endereço.
-- Colar inteiro no SQL Editor do projeto "painel-coleta", depois de 002_etapa2.sql. Roda uma vez só; se algo falhar, nada fica
-- gravado. As telas abertas com login se recarregam sozinhas uma vez, em até 10 minutos: antes, avisar quem trata alertas.
-- Antes dele, publicar a função "usuarios", que recusa a tela de Configurações antiga; logo depois, o site. Quem já usa continua com as mesmas telas; cidades, chaves e registro não mudam.
--   painel ............. os dados do dia: acompanha "rotas" e "cidades", que não abrem sem ele
--   rotas, cidades ..... as telas Rotas e Cidades
--   endereco ........... a tela Consulta de endereço

begin;
set local lock_timeout = '5s';   -- se a tabela de usuários estiver ocupada, desiste sem gravar nada: é só rodar de novo
lock table privado.perfil in share row exclusive mode;

-- Uma segunda vez devolveria telas que o administrador já tirou de alguém.
do $$
begin
  if 'rotas' = any (privado.lista_funcoes()) then
    raise exception 'Este arquivo já foi aplicado.';
  end if;
end
$$;

create or replace function privado.lista_funcoes() returns text[]
language sql immutable security definer set search_path = pg_catalog, pg_temp as $$
  select array['painel', 'rotas', 'cidades', 'hist', 'alertas', 'tratar', 'endereco']
$$;
revoke execute on function privado.lista_funcoes() from public, anon, authenticated, service_role;

-- "Painel" abria Rotas e Cidades, e a Consulta de endereço aparecia para todos.
update privado.perfil x set alterado_em = now(), funcoes = (
  select array_agg(a.valor order by a.ordem)
  from unnest(privado.lista_funcoes()) with ordinality as a (valor, ordem)
  where a.valor = any (x.funcoes) or a.valor = 'endereco' or (a.valor in ('rotas', 'cidades') and 'painel' = any (x.funcoes)))
where not x.adm and cardinality(x.funcoes) > 0;

commit;
