-- Agenda por data: availability vira a "excecao do dia" sobre a rotina
-- semanal (artist_weekly_hours), e a reserva para o mesmo dia fica marcada.
--
-- Semantica de availability depois desta migration:
--   data sem linha                       segue a rotina semanal
--   is_available = false                 folga / dia bloqueado (sem horario)
--   is_available = true + opens/closes   horario especial so naquele dia,
--                                        inclusive num dia em que a rotina nao atende
-- closes_at menor que opens_at termina na madrugada seguinte, como em 0004.
--
-- Tudo aditivo: a versao anterior do app continua funcionando com o schema novo.

-- Ate aqui nada gravava em availability. Uma linha "disponivel" sem horario
-- nao tem significado na semantica nova; apaga antes de impor o CHECK.
delete from availability where is_available;

alter table availability
  add column opens_at time,
  add column closes_at time;

alter table availability alter column is_available drop default;

alter table availability add constraint availability_times_consistent check (
  (is_available and opens_at is not null and closes_at is not null and opens_at <> closes_at)
  or (not is_available and opens_at is null and closes_at is null)
);

-- Proposta criada para o proprio dia (fuso de Sao Paulo): o valor estimado
-- leva +10%, que fica com o artista. Informativo -- nao e regra de banco.
alter table bookings add column same_day boolean not null default false;

-- Agenda publica e checagem de conflito leem so as reservas que ocupam horario.
create index bookings_artist_active_date_idx on bookings (artist_id, event_date)
  where status in ('accepted', 'confirmed');
