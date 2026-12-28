-- Etapa 2 dos logins: chave própria do histórico e lista de chaves anteriores.
-- Colar inteiro no SQL Editor do projeto "painel-coleta", depois de 001_esquema.sql. Roda uma vez só, com o site em uso:
-- se algo falhar, nada fica gravado. Usuários, chaves e permissões que já existem continuam como estão.
--   coletor_sincronizar ... função do servidor "coletor" (service_role): grava as chaves e recebe as cidades prontas
--   meu_acesso ............ passa a entregar todas as chaves anteriores e a chave do histórico
-- coletor_gravar e a coluna "anterior" continuam valendo até a limpeza.

begin;
set local lock_timeout = '5s';   -- se a tabela de chaves estiver ocupada, desiste sem gravar nada: é só rodar de novo

-- ---------- chaves anteriores ----------
-- Da mais nova para a mais antiga, sem repetição e sem a atual.
alter table privado.chave add column anteriores text[] not null default '{}';
update privado.chave set anteriores = array[anterior] where anterior <> atual;

-- Toda troca da chave atual passa por aqui, venha de coletor_gravar ou de coletor_sincronizar.
create function privado.guardar_anterior() returns trigger
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
begin
  new.anteriores := array_prepend(old.atual, array_remove(array_remove(old.anteriores, old.atual), new.atual));
  return new;
end
$$;
revoke execute on function privado.guardar_anterior() from public, anon, authenticated, service_role;
create trigger guardar_anterior before update of atual on privado.chave
  for each row when (old.atual <> new.atual) execute function privado.guardar_anterior();

-- ---------- leitura: o acesso de quem entrou ----------
-- Igual à do 001, menos as chaves: a atual primeiro, depois todas as anteriores, e "hist" para quem tem a função.
create or replace function public.meu_acesso() returns jsonb
language plpgsql stable security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_uid     uuid := auth.uid();
  v_perfil  privado.perfil;
  v_cidades text[];
  v_funcoes text[];
  v_chaves  jsonb;
  v_url     text;
  v_chave   text;
begin
  if v_uid is null or not exists (
    select 1 from auth.sessions s where s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = v_uid) then
    return jsonb_build_object('ok', false);
  end if;
  select x.* into v_perfil from privado.perfil x where x.id = v_uid and x.ativo;
  if not found then
    return jsonb_build_object('ok', false);
  end if;
  v_cidades := case when v_perfil.adm then privado.lista_cidades() else v_perfil.cidades end;
  v_funcoes := case when v_perfil.adm then privado.lista_funcoes() else v_perfil.funcoes end;

  select jsonb_object_agg(c.cidade, c.chaves) into v_chaves
  from (
    select k.cidade, jsonb_object_agg(k.funcao, to_jsonb(array_prepend(k.atual, k.anteriores))) as chaves
    from privado.chave k
    where k.cidade = any (v_cidades)
      and ((k.funcao = 'painel' and v_funcoes && array['painel', 'hist'])   -- a tela do Histórico também abre os dados de hoje
        or (k.funcao = 'hist' and 'hist' = any (v_funcoes))
        or (k.funcao = 'alertas' and v_funcoes && array['alertas', 'tratar']))
    group by k.cidade
  ) c;

  if 'tratar' = any (v_funcoes) then
    select g.valor into v_url   from privado.config g where g.nome = 'tratativas_url';
    select g.valor into v_chave from privado.config g where g.nome = 'tratativas_chave';
  end if;

  return jsonb_build_object('ok', true, 'usuario', v_perfil.usuario, 'nome', v_perfil.nome, 'adm', v_perfil.adm,
    'cidades', to_jsonb(v_cidades), 'funcoes', to_jsonb(v_funcoes), 'chaves', coalesce(v_chaves, '{}'::jsonb),
    'tratativas', case when v_url is not null and v_chave is not null then jsonb_build_object('url', v_url, 'chave', v_chave) end);
end
$$;
revoke execute on function public.meu_acesso() from public, anon, authenticated, service_role;
grant execute on function public.meu_acesso() to authenticated;

-- ---------- escrita da coleta ----------
-- p = {"chaves": [{"cidade", "funcao", "senha"}], "prontas": ["cidade"], "tratativas"?: {"url", "chave"}}.
-- Devolve {"mudaram": quantas chaves mudaram, "com_anterior": [cidades que ainda têm chave anterior]}.
-- Uma cidade de "prontas" só perde as chaves anteriores se as atuais dela já eram as enviadas nesta carga. As de painel e
-- alertas precisam vir; a de hist só vem quando a coleta usa essa chave.
create function public.coletor_sincronizar(p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_item     jsonb;
  v_uma      integer;
  v_mudaram  integer := 0;
  v_vistas   text[] := '{}';
  v_trocadas text[] := '{}';
  v_prontas  text[];
begin
  if jsonb_typeof(p -> 'chaves') is distinct from 'array' then
    raise exception 'Carga sem chaves.';
  end if;
  v_prontas := privado.conferir_lista(p -> 'prontas', privado.lista_cidades(), 'Lista de cidades prontas inválida.');
  lock table privado.chave in share row exclusive mode;   -- uma carga por vez; a leitura continua livre

  for v_item in select e.valor from jsonb_array_elements(p -> 'chaves') as e (valor) loop
    if coalesce(v_item ->> 'cidade', '') <> all (privado.lista_cidades()) then
      raise exception 'Cidade fora da lista.';
    end if;
    if coalesce(v_item ->> 'funcao', '') <> all (array['painel', 'hist', 'alertas'])
       or (v_item ->> 'cidade' = '_outras' and v_item ->> 'funcao' <> 'alertas') then
      raise exception 'Função fora da lista.';
    end if;
    if jsonb_typeof(v_item -> 'senha') is distinct from 'string' or length(v_item ->> 'senha') not between 1 and 200 then
      raise exception 'Senha vazia ou inválida.';
    end if;
    if (v_item ->> 'cidade') || '|' || (v_item ->> 'funcao') = any (v_vistas) then
      raise exception 'Chave repetida.';
    end if;
    v_vistas := v_vistas || ((v_item ->> 'cidade') || '|' || (v_item ->> 'funcao'));
    insert into privado.chave as k (cidade, funcao, atual)
    values (v_item ->> 'cidade', v_item ->> 'funcao', v_item ->> 'senha')
    on conflict (cidade, funcao) do update set anterior = k.atual, atual = excluded.atual, trocada_em = now()
      where k.atual <> excluded.atual;
    get diagnostics v_uma = row_count;
    v_mudaram := v_mudaram + v_uma;
    if v_uma > 0 then
      v_trocadas := v_trocadas || (v_item ->> 'cidade');
    end if;
  end loop;

  update privado.chave k set anteriores = '{}', anterior = null
  where k.cidade = any (v_prontas) and k.cidade <> all (v_trocadas)
    and (cardinality(k.anteriores) > 0 or k.anterior is not null)
    and not exists (select 1 from privado.chave o where o.cidade = k.cidade and o.funcao <> 'hist'
                    and o.cidade || '|' || o.funcao <> all (v_vistas));

  if jsonb_typeof(p -> 'tratativas') <> 'null' then
    if coalesce(p #>> '{tratativas,url}', '') = '' or coalesce(p #>> '{tratativas,chave}', '') = '' then
      raise exception 'Dados da planilha incompletos.';
    end if;
    insert into privado.config as g (nome, valor)
    values ('tratativas_url', p #>> '{tratativas,url}'), ('tratativas_chave', p #>> '{tratativas,chave}')
    on conflict (nome) do update set valor = excluded.valor where g.valor <> excluded.valor;
  end if;

  return jsonb_build_object('mudaram', v_mudaram, 'com_anterior', (
    select coalesce(jsonb_agg(c.cidade order by c.ordem), '[]'::jsonb)
    from unnest(privado.lista_cidades()) with ordinality as c (cidade, ordem)
    where exists (select 1 from privado.chave k where k.cidade = c.cidade and cardinality(k.anteriores) > 0)));
end
$$;
revoke execute on function public.coletor_sincronizar(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.coletor_sincronizar(jsonb) to service_role;

commit;
