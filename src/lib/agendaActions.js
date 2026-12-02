'use server';

import { getCurrentUser } from './auth.js';
import { query, transaction } from './db.js';
import { findOwnArtist } from './account.js';
import { AGENDA_HORIZON_DAYS } from './availability.js';
import { addDaysIso, todayIso } from './bookingDisplay.js';
import { revalidateArtistPages } from './revalidateArtist.js';
import { completeTime, isTimeOfDay } from './timeOfDay.js';

/*
 * Agenda por data do artista (/painel/agenda). Cada chamada aplica a mesma
 * acao a um conjunto de dias e vale na hora, como as fotos:
 *
 *   routine  apaga a excecao: o dia volta a seguir a rotina semanal
 *   off      folga -- ninguem consegue enviar proposta para o dia
 *   custom   horario especial so naquele dia (opens/closes)
 *
 * O artista e sempre o do usuario da sessao (findOwnArtist); o formulario
 * nunca envia id de artista. Ver AGENTS.md, "Agenda".
 */

const MODES = ['routine', 'off', 'custom'];
const MAX_DAYS_PER_CALL = 120;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function isRealDate(value) {
  if (!ISO_DATE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function text(formData, name) {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

async function setAgendaDaysUnguarded(_prevState, formData) {
  const mode = text(formData, 'mode');
  if (!MODES.includes(mode)) return { error: 'Escolha o que fazer com os dias selecionados.' };

  const today = todayIso();
  const lastDay = addDaysIso(today, AGENDA_HORIZON_DAYS);
  const dates = [...new Set(formData.getAll('dates').map(String))].sort();
  if (dates.length === 0) return { error: 'Selecione pelo menos um dia no calendário.' };
  if (dates.length > MAX_DAYS_PER_CALL) {
    return { error: `Selecione até ${MAX_DAYS_PER_CALL} dias de cada vez.` };
  }
  if (!dates.every(isRealDate)) return { error: 'Algum dos dias selecionados é inválido.' };
  if (dates[0] < today) return { error: 'Não dá para alterar dias que já passaram.' };
  if (dates.at(-1) > lastDay) return { error: 'A agenda vai até um ano a partir de hoje.' };

  let opens = null;
  let closes = null;
  if (mode === 'custom') {
    opens = completeTime(text(formData, 'opens'));
    closes = completeTime(text(formData, 'closes'));
    if (!isTimeOfDay(opens) || !isTimeOfDay(closes)) {
      return { error: 'Informe o horário de início e de fim, entre 00:00 e 23:59.' };
    }
    if (opens === closes) return { error: 'O início e o fim não podem ser o mesmo horário.' };
  }

  const user = await getCurrentUser();
  if (!user) return { error: 'Sua sessão expirou. Entre novamente.' };
  const artist = await findOwnArtist(user.id, 'id, slug');
  if (!artist) return { error: 'Cadastro artístico não encontrado.' };

  await transaction(async (tx) => {
    if (mode === 'routine') {
      await tx.query(
        'delete from availability where artist_id = $1 and date = any($2::date[])',
        [artist.id, dates],
      );
      return;
    }
    await tx.query(
      `insert into availability (artist_id, date, is_available, opens_at, closes_at)
       select $1, d, $3, $4::time, $5::time from unnest($2::date[]) as d
       on conflict (artist_id, date) do update
         set is_available = excluded.is_available,
             opens_at = excluded.opens_at,
             closes_at = excluded.closes_at`,
      [artist.id, dates, mode === 'custom', opens, closes],
    );
  });

  revalidateArtistPages(artist.slug);

  /*
   * Folga sobre um show ja aceito e permitida (o artista pode ter combinado
   * outra coisa), mas ele precisa saber: o show continua de pe ate ser cancelado.
   */
  if (mode === 'off') {
    const shows = await query(
      `select event_date from bookings
        where artist_id = $1 and status in ('accepted', 'confirmed') and event_date = any($2::date[])`,
      [artist.id, dates],
    );
    if (shows.length) {
      return {
        ok: true,
        warning: shows.length === 1
          ? 'Você tem um show aceito num desses dias. Ele continua marcado até ser cancelado no painel.'
          : `Você tem ${shows.length} shows aceitos nesses dias. Eles continuam marcados até serem cancelados no painel.`,
      };
    }
  }
  return { ok: true };
}

export async function setAgendaDays(_prevState, formData) {
  try {
    return await setAgendaDaysUnguarded(_prevState, formData);
  } catch (error) {
    if (error?.constraint === 'availability_times_consistent') {
      return { error: 'Confira o horário: início e fim precisam ser diferentes.' };
    }
    console.error('setAgendaDays falhou', error?.code ?? error?.message);
    return { error: 'Não foi possível salvar a agenda agora. Tente novamente em instantes.' };
  }
}
