-- Teste do CHECK de availability (migration 0005).
--
-- Como rodar: npm run db:test. Roda dentro de uma transacao desfeita no fim
-- (scripts/db.js), portanto NADA persiste no banco.

create temporary table resultado_agenda (
  ordem int,
  caso text,
  veredito text
) on commit drop;

insert into users (id, email, password_hash)
values ('44444444-4444-4444-4444-444444444444', 'teste-agenda@example.com', '!');

insert into profiles (id, full_name)
values ('44444444-4444-4444-4444-444444444444', 'Teste Agenda');

insert into artists (id, profile_id, slug, stage_name, category, price_on_request)
values ('55555555-5555-5555-5555-555555555555',
        '44444444-4444-4444-4444-444444444444', 'teste-agenda', 'Teste', 'dj', true);

-- 1. Folga: indisponivel e sem horario.
do $$
begin
  insert into availability (artist_id, date, is_available)
  values ('55555555-5555-5555-5555-555555555555', '2099-01-01', false);
  insert into resultado_agenda values (1, 'folga sem horario aceita', 'PASSOU');
exception when others then
  insert into resultado_agenda values (1, 'folga sem horario aceita', 'FALHOU: ' || sqlerrm);
end $$;

-- 2. Horario especial que vira a madrugada.
do $$
begin
  insert into availability (artist_id, date, is_available, opens_at, closes_at)
  values ('55555555-5555-5555-5555-555555555555', '2099-01-02', true, '22:00', '04:00');
  insert into resultado_agenda values (2, 'horario especial noturno aceito', 'PASSOU');
exception when others then
  insert into resultado_agenda values (2, 'horario especial noturno aceito', 'FALHOU: ' || sqlerrm);
end $$;

-- 3. Disponivel sem horario e recusado.
do $$
begin
  insert into availability (artist_id, date, is_available)
  values ('55555555-5555-5555-5555-555555555555', '2099-01-03', true);
  insert into resultado_agenda values (3, 'disponivel sem horario recusado', 'FALHOU: aceitou');
exception when check_violation then
  insert into resultado_agenda values (3, 'disponivel sem horario recusado', 'PASSOU');
end $$;

-- 4. Folga com horario e recusada.
do $$
begin
  insert into availability (artist_id, date, is_available, opens_at, closes_at)
  values ('55555555-5555-5555-5555-555555555555', '2099-01-04', false, '20:00', '23:00');
  insert into resultado_agenda values (4, 'folga com horario recusada', 'FALHOU: aceitou');
exception when check_violation then
  insert into resultado_agenda values (4, 'folga com horario recusada', 'PASSOU');
end $$;

-- 5. Inicio igual ao fim e recusado.
do $$
begin
  insert into availability (artist_id, date, is_available, opens_at, closes_at)
  values ('55555555-5555-5555-5555-555555555555', '2099-01-05', true, '20:00', '20:00');
  insert into resultado_agenda values (5, 'inicio igual ao fim recusado', 'FALHOU: aceitou');
exception when check_violation then
  insert into resultado_agenda values (5, 'inicio igual ao fim recusado', 'PASSOU');
end $$;

-- 6. Uma linha por artista e data.
do $$
begin
  insert into availability (artist_id, date, is_available)
  values ('55555555-5555-5555-5555-555555555555', '2099-01-01', false);
  insert into resultado_agenda values (6, 'data duplicada recusada', 'FALHOU: aceitou');
exception when unique_violation then
  insert into resultado_agenda values (6, 'data duplicada recusada', 'PASSOU');
end $$;

do $$
declare
  falhas text;
begin
  select string_agg(ordem || '. ' || caso || ': ' || veredito, '; ' order by ordem)
    into falhas from resultado_agenda where veredito <> 'PASSOU';
  if (select count(*) from resultado_agenda) <> 6 then
    raise exception 'Esperados 6 casos, rodaram %.', (select count(*) from resultado_agenda);
  end if;
  if falhas is not null then
    raise exception '%', falhas;
  end if;
  raise notice '6 casos de agenda passaram.';
end $$;
