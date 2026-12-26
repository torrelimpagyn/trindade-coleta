-- Banco dos logins do Painel de Coleta: perfis, permissões, chaves de leitura e registro de alterações.
-- Colar inteiro no SQL Editor do projeto "painel-coleta". Roda uma vez só: se algo falhar, nada fica gravado.
-- As tabelas ficam no esquema "privado", fora da API. O acesso é sempre pelas funções do esquema "public":
--   meu_acesso ............ quem entrou no site (authenticated)
--   coletor_gravar, adm_* . funções do servidor "coletor" e "usuarios" (service_role)
-- As listas de cidades e funções são as mesmas de functions/*/regras.js (um teste confere).

begin;

create schema privado;
revoke all on schema privado from public, anon, authenticated, service_role;

-- ---------- tabelas ----------
create table privado.perfil (
  id          uuid primary key references auth.users (id) on delete cascade,
  usuario     text not null unique,
  nome        text not null,
  ativo       boolean not null default true,
  adm         boolean not null default false,
  cidades     text[] not null default '{}',
  funcoes     text[] not null default '{}',
  criado_em   timestamptz not null default now(),
  alterado_em timestamptz not null default now()
);
create table privado.chave (
  cidade      text not null,
  funcao      text not null,
  atual       text not null,
  anterior    text,
  trocada_em  timestamptz not null default now(),
  primary key (cidade, funcao)
);
create table privado.config (
  nome  text primary key,
  valor text not null
);
create table privado.auditoria (
  id            bigint generated always as identity primary key,
  quando        timestamptz not null default now(),
  autor         uuid,
  autor_nome    text,
  autor_usuario text,
  alvo          uuid,
  alvo_nome     text,
  alvo_usuario  text,
  acao          text not null,
  antes         jsonb,
  depois        jsonb
);
alter table privado.perfil    enable row level security;
alter table privado.chave     enable row level security;
alter table privado.config    enable row level security;
alter table privado.auditoria enable row level security;
revoke all on all tables in schema privado from public, anon, authenticated, service_role;

-- ---------- apoio (só as funções deste arquivo usam) ----------
create function privado.lista_cidades() returns text[]
language sql immutable security definer set search_path = pg_catalog, pg_temp as $$
  select array['trindade', 'anapolis', 'araguari', 'ariquemes', 'cidade-ocidental', 'jandira', 'jatai', 'luziania',
    'pirenopolis', 'santa-vitoria', 'timoteo', 'valparaiso', '_outras']
$$;
revoke execute on function privado.lista_cidades() from public, anon, authenticated, service_role;

create function privado.lista_funcoes() returns text[]
language sql immutable security definer set search_path = pg_catalog, pg_temp as $$
  select array['painel', 'hist', 'alertas', 'tratar']
$$;
revoke execute on function privado.lista_funcoes() from public, anon, authenticated, service_role;

-- Lista recebida em json → text[] sem repetição e na ordem de p_aceitos. Qualquer valor de fora é recusado.
create function privado.conferir_lista(p_lista jsonb, p_aceitos text[], p_erro text) returns text[]
language plpgsql immutable security definer set search_path = pg_catalog, pg_temp as $$
begin
  if jsonb_typeof(p_lista) is distinct from 'array' then
    raise exception '%', p_erro;
  end if;
  if exists (select 1 from jsonb_array_elements(p_lista) as e (valor)
             where jsonb_typeof(e.valor) <> 'string' or (e.valor #>> '{}') <> all (p_aceitos)) then
    raise exception '%', p_erro;
  end if;
  return coalesce((select array_agg(a.valor order by a.ordem)
                   from unnest(p_aceitos) with ordinality as a (valor, ordem) where p_lista ? a.valor), '{}');
end
$$;
revoke execute on function privado.conferir_lista(jsonb, text[], text) from public, anon, authenticated, service_role;

create function privado.perfil_json(p_perfil privado.perfil) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select jsonb_build_object('id', (p_perfil).id, 'usuario', (p_perfil).usuario, 'nome', (p_perfil).nome, 'ativo', (p_perfil).ativo,
    'adm', (p_perfil).adm, 'cidades', to_jsonb((p_perfil).cidades), 'funcoes', to_jsonb((p_perfil).funcoes), 'criado_em', (p_perfil).criado_em)
$$;
revoke execute on function privado.perfil_json(privado.perfil) from public, anon, authenticated, service_role;

-- Guarda o nome e o usuário de cada um como estavam na hora: o nome pode mudar ou se repetir; o usuário, não.
create function privado.anotar(p_autor uuid, p_alvo uuid, p_alvo_nome text, p_alvo_usuario text, p_acao text, p_antes jsonb, p_depois jsonb) returns void
language sql volatile security definer set search_path = pg_catalog, pg_temp as $$
  insert into privado.auditoria (autor, autor_nome, autor_usuario, alvo, alvo_nome, alvo_usuario, acao, antes, depois)
  values (p_autor, (select x.nome from privado.perfil x where x.id = p_autor), (select x.usuario from privado.perfil x where x.id = p_autor),
    p_alvo, p_alvo_nome, p_alvo_usuario, p_acao, p_antes, p_depois)
$$;
revoke execute on function privado.anotar(uuid, uuid, text, text, text, jsonb, jsonb) from public, anon, authenticated, service_role;

-- ---------- leitura: o acesso de quem entrou ----------
-- Tudo é conferido no banco a cada chamada: a sessão ainda existe, o perfil está ativo e o que ele pode usar.
create function public.meu_acesso() returns jsonb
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
    select k.cidade, jsonb_object_agg(k.funcao,
      case when k.anterior is null then jsonb_build_array(k.atual) else jsonb_build_array(k.atual, k.anterior) end) as chaves
    from privado.chave k
    where k.cidade = any (v_cidades)
      and ((k.funcao = 'painel' and v_funcoes && array['painel', 'hist'])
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
-- p = {"chaves": [{"cidade", "funcao", "senha"}], "tratativas"?: {"url", "chave"}}. Devolve quantas chaves mudaram.
create function public.coletor_gravar(p jsonb) returns integer
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_item    jsonb;
  v_uma     integer;
  v_mudaram integer := 0;
  v_vistas  text[] := '{}';
begin
  if jsonb_typeof(p -> 'chaves') is distinct from 'array' then
    raise exception 'Carga sem chaves.';
  end if;
  for v_item in select e.valor from jsonb_array_elements(p -> 'chaves') as e (valor) loop
    if coalesce(v_item ->> 'cidade', '') <> all (privado.lista_cidades()) then
      raise exception 'Cidade fora da lista.';
    end if;
    if coalesce(v_item ->> 'funcao', '') <> all (array['painel', 'alertas'])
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
  end loop;

  if jsonb_typeof(p -> 'tratativas') <> 'null' then
    if coalesce(p #>> '{tratativas,url}', '') = '' or coalesce(p #>> '{tratativas,chave}', '') = '' then
      raise exception 'Dados da planilha incompletos.';
    end if;
    insert into privado.config as g (nome, valor)
    values ('tratativas_url', p #>> '{tratativas,url}'), ('tratativas_chave', p #>> '{tratativas,chave}')
    on conflict (nome) do update set valor = excluded.valor where g.valor <> excluded.valor;
  end if;
  return v_mudaram;
end
$$;
revoke execute on function public.coletor_gravar(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.coletor_gravar(jsonb) to service_role;

-- ---------- administração (função "usuarios") ----------
create function public.adm_checar(p_uid uuid) returns boolean
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select exists (select 1 from privado.perfil x where x.id = p_uid and x.ativo and x.adm)
$$;
revoke execute on function public.adm_checar(uuid) from public, anon, authenticated, service_role;
grant execute on function public.adm_checar(uuid) to service_role;

create function public.adm_listar() returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(jsonb_agg(privado.perfil_json(x) order by lower(x.nome), x.usuario), '[]'::jsonb) from privado.perfil x
$$;
revoke execute on function public.adm_listar() from public, anon, authenticated, service_role;
grant execute on function public.adm_listar() to service_role;

-- Cria ou altera um perfil. p traz só os campos a gravar; "usuario" só vale na criação. Devolve o perfil gravado.
-- A trava faz duas mudanças ao mesmo tempo acontecerem uma depois da outra: sempre sobra um administrador ativo.
create function public.adm_salvar(p_autor uuid, p_alvo uuid, p jsonb) returns jsonb
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_antes privado.perfil;
  v       privado.perfil;
  v_novo  boolean;
begin
  lock table privado.perfil in share row exclusive mode;
  if public.adm_checar(p_autor) is not true then
    raise exception 'Só um administrador ativo pode alterar usuários.';
  end if;
  if jsonb_typeof(p) is distinct from 'object' then
    raise exception 'Dados do usuário inválidos.';
  end if;
  if exists (select 1 from jsonb_object_keys(p) as c (campo)
             where c.campo <> all (array['usuario', 'nome', 'ativo', 'adm', 'cidades', 'funcoes'])) then
    raise exception 'Campo desconhecido nos dados do usuário.';
  end if;

  select x.* into v_antes from privado.perfil x where x.id = p_alvo;
  v_novo := not found;
  if v_novo then
    if not (p ? 'usuario') then
      raise exception 'Usuário não encontrado.';
    end if;
    v.id := p_alvo;
    v.usuario := p ->> 'usuario';
    v.ativo := true;
    v.adm := false;
    v.cidades := '{}';
    v.funcoes := '{}';
    if jsonb_typeof(p -> 'usuario') <> 'string' or v.usuario !~ '^[a-z0-9._-]{3,60}$' then
      raise exception 'Nome de usuário inválido.';
    end if;
    if exists (select 1 from privado.perfil x where x.usuario = v.usuario) then
      raise exception 'Já existe um usuário com esse nome.';
    end if;
  else
    v := v_antes;
  end if;

  if v_novo or p ? 'nome' then
    v.nome := case when jsonb_typeof(p -> 'nome') = 'string' then btrim(p ->> 'nome') else '' end;
    if v.nome = '' or length(v.nome) > 80 then
      raise exception 'Preencha o nome, com até 80 letras.';
    end if;
  end if;
  if p ? 'ativo' then
    if jsonb_typeof(p -> 'ativo') <> 'boolean' then
      raise exception 'O campo "ativo" precisa ser verdadeiro ou falso.';
    end if;
    v.ativo := (p ->> 'ativo')::boolean;
  end if;
  if p ? 'adm' then
    if jsonb_typeof(p -> 'adm') <> 'boolean' then
      raise exception 'O campo "adm" precisa ser verdadeiro ou falso.';
    end if;
    v.adm := (p ->> 'adm')::boolean;
  end if;
  if p ? 'cidades' then
    v.cidades := privado.conferir_lista(p -> 'cidades', privado.lista_cidades(), 'Cidade fora da lista.');
  end if;
  if p ? 'funcoes' then
    v.funcoes := privado.conferir_lista(p -> 'funcoes', privado.lista_funcoes(), 'Função fora da lista.');
  end if;

  if not (v.ativo and v.adm) then
    if p_autor = p_alvo then
      raise exception 'Você não pode bloquear nem rebaixar o seu próprio acesso.';
    end if;
    if not exists (select 1 from privado.perfil x where x.ativo and x.adm and x.id <> p_alvo) then
      raise exception 'O sistema precisa de pelo menos um administrador ativo.';
    end if;
  end if;

  if v_novo then
    insert into privado.perfil (id, usuario, nome, ativo, adm, cidades, funcoes)
    values (v.id, v.usuario, v.nome, v.ativo, v.adm, v.cidades, v.funcoes);
  else
    update privado.perfil x set nome = v.nome, ativo = v.ativo, adm = v.adm, cidades = v.cidades, funcoes = v.funcoes, alterado_em = now()
    where x.id = p_alvo;
  end if;
  select x.* into v from privado.perfil x where x.id = p_alvo;

  perform privado.anotar(p_autor, p_alvo, v.nome, v.usuario,
    case when v_novo then 'criar'
         when p = '{"ativo": false}'::jsonb then 'bloquear'
         when p = '{"ativo": true}'::jsonb then 'desbloquear'
         else 'alterar' end,
    case when not v_novo then privado.perfil_json(v_antes) end, privado.perfil_json(v));
  return privado.perfil_json(v);
end
$$;
revoke execute on function public.adm_salvar(uuid, uuid, jsonb) from public, anon, authenticated, service_role;
grant execute on function public.adm_salvar(uuid, uuid, jsonb) to service_role;

create function public.adm_excluir(p_autor uuid, p_alvo uuid) returns void
language plpgsql volatile security definer set search_path = pg_catalog, pg_temp as $$
declare
  v_antes privado.perfil;
begin
  lock table privado.perfil in share row exclusive mode;
  if public.adm_checar(p_autor) is not true then
    raise exception 'Só um administrador ativo pode excluir usuários.';
  end if;
  if p_autor = p_alvo then
    raise exception 'Você não pode excluir o seu próprio acesso.';
  end if;
  select x.* into v_antes from privado.perfil x where x.id = p_alvo;
  if not found then
    raise exception 'Usuário não encontrado.';
  end if;
  if not exists (select 1 from privado.perfil x where x.ativo and x.adm and x.id <> p_alvo) then
    raise exception 'O sistema precisa de pelo menos um administrador ativo.';
  end if;
  delete from privado.perfil x where x.id = p_alvo;
  perform privado.anotar(p_autor, p_alvo, v_antes.nome, v_antes.usuario, 'excluir', privado.perfil_json(v_antes), null);
end
$$;
revoke execute on function public.adm_excluir(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.adm_excluir(uuid, uuid) to service_role;

-- Ação que não muda o perfil (troca de senha): guarda só quem, em quem e o nome da ação.
create function public.adm_registrar(p_autor uuid, p_alvo uuid, p_acao text) returns void
language sql volatile security definer set search_path = pg_catalog, pg_temp as $$
  select privado.anotar(p_autor, p_alvo, (select x.nome from privado.perfil x where x.id = p_alvo),
    (select x.usuario from privado.perfil x where x.id = p_alvo), p_acao, null, null)
$$;
revoke execute on function public.adm_registrar(uuid, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.adm_registrar(uuid, uuid, text) to service_role;

create function public.adm_auditoria(p_limite integer) returns jsonb
language sql stable security definer set search_path = pg_catalog, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object('quando', r.quando, 'autor_nome', r.autor_nome, 'autor_usuario', r.autor_usuario,
    'alvo_nome', r.alvo_nome, 'alvo_usuario', r.alvo_usuario, 'acao', r.acao, 'antes', r.antes, 'depois', r.depois) order by r.id desc), '[]'::jsonb)
  from (select x.* from privado.auditoria x order by x.id desc limit least(greatest(coalesce(p_limite, 200), 0), 1000)) r
$$;
revoke execute on function public.adm_auditoria(integer) from public, anon, authenticated, service_role;
grant execute on function public.adm_auditoria(integer) to service_role;

create function public.adm_encerrar_sessoes(p_alvo uuid) returns void
language sql volatile security definer set search_path = pg_catalog, pg_temp as $$
  delete from auth.sessions s where s.user_id = p_alvo
$$;
revoke execute on function public.adm_encerrar_sessoes(uuid) from public, anon, authenticated, service_role;
grant execute on function public.adm_encerrar_sessoes(uuid) to service_role;

commit;
