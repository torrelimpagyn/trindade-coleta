-- Resgate: para colar no SQL Editor do projeto "painel-coleta", UM BLOCO POR VEZ, depois de 001_esquema.sql.
-- Troque o e-mail do bloco pelo e-mail interno da pessoa, o mesmo que aparece em Authentication > Users
-- (usuário, "@" e o domínio de docs/supabase-config.js). Cada uso fica no registro de alterações.
-- Para excluir um administrador, use a tela de Configurações, não Authentication > Users. Se o cadastro do único administrador
-- for apagado ali, crie o usuário de novo com o mesmo e-mail e use o BLOCO 1.

-- BLOCO 1: tornar administrador um usuário criado à mão em Authentication > Users (serve para o primeiro administrador)
do $$
declare
  v_email text := 'nome.do.usuario@painel-coleta.invalid';
  v_id    uuid;
begin
  select u.id into v_id from auth.users u where u.email = lower(v_email);
  if v_id is null then
    raise exception 'Usuário não encontrado em Authentication > Users. Confira o e-mail.';
  end if;
  -- O nome mostrado na tela começa igual ao usuário e pode ser trocado depois em Configurações.
  insert into privado.perfil (id, usuario, nome, ativo, adm)
  values (v_id, split_part(lower(v_email), '@', 1), split_part(lower(v_email), '@', 1), true, true)
  on conflict (id) do update set ativo = true, adm = true, alterado_em = now();
  insert into privado.auditoria (autor_nome, alvo, alvo_nome, alvo_usuario, acao)
  select 'SQL Editor', x.id, x.nome, x.usuario, 'resgate' from privado.perfil x where x.id = v_id;
end
$$;

-- BLOCO 2: reativar um administrador bloqueado
-- Só mexe no perfil. Se ele também estiver banido, tire o banimento em Authentication > Users.
do $$
declare
  v_email text := 'nome.do.usuario@painel-coleta.invalid';
  v_id    uuid;
begin
  update privado.perfil x set ativo = true, alterado_em = now()
  from auth.users u where u.id = x.id and u.email = lower(v_email) and x.adm
  returning x.id into v_id;
  if v_id is null then
    raise exception 'Nenhum administrador com esse e-mail. Confira o e-mail ou use o BLOCO 1.';
  end if;
  insert into privado.auditoria (autor_nome, alvo, alvo_nome, alvo_usuario, acao)
  select 'SQL Editor', x.id, x.nome, x.usuario, 'resgate' from privado.perfil x where x.id = v_id;
end
$$;
