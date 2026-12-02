import 'server-only';
import { query } from './db.js';
import { findOwnArtist } from './account.js';
import { buildAgenda, bookedDaysFrom, AGENDA_HORIZON_DAYS } from './availability.js';
import { addDaysIso, todayIso } from './bookingDisplay.js';

/*
 * Agenda do proprio artista (/painel/agenda). Diferente da agenda publica
 * (artistQueries.js), aqui o dono ve os shows marcados com tipo de evento e
 * contratante, e as propostas pendentes por data. O filtro e sempre o artista
 * do usuario da sessao (findOwnArtist): o banco nao tem RLS.
 */
export async function fetchArtistAgenda(userId) {
  const artist = await findOwnArtist(userId, 'id, slug, stage_name, is_published, color');
  if (!artist) return null;

  const today = todayIso();
  const from = addDaysIso(today, -1);
  const until = addDaysIso(today, AGENDA_HORIZON_DAYS + 1);

  const [weeklyRows, exceptionRows, bookingRows] = await Promise.all([
    query(
      `select weekday, is_available, opens_at, closes_at
         from artist_weekly_hours where artist_id = $1 order by weekday`,
      [artist.id],
    ),
    query(
      `select date, is_available, opens_at, closes_at
         from availability where artist_id = $1 and date >= $2 order by date`,
      [artist.id, from],
    ),
    query(
      `select b.id, b.status, b.event_date, b.event_time, b.duration_minutes, b.event_type,
              p.full_name as client_name
         from bookings b
         join profiles p on p.id = b.client_id
        where b.artist_id = $1
          and b.status in ('pending', 'accepted', 'confirmed')
          and b.event_date between $2 and $3
        order by b.event_date, b.event_time nulls first`,
      [artist.id, from, until],
    ),
  ]);

  const agenda = buildAgenda(weeklyRows, exceptionRows);
  const active = bookingRows.filter((row) => row.status !== 'pending');
  agenda.bookedDays = bookedDaysFrom(agenda, active.map((row) => ({
    date: row.event_date, time: row.event_time, duration: row.duration_minutes,
  })));

  return {
    artist: {
      slug: artist.slug,
      name: artist.stage_name,
      isPublished: artist.is_published,
      color: artist.color,
    },
    agenda,
    /* Rotina como o editor guarda: 7 dias, com ou sem show. */
    weekly: weeklyRows.map((row) => ({
      weekday: row.weekday,
      available: row.is_available,
      open: row.opens_at?.slice(0, 5) ?? null,
      close: row.closes_at?.slice(0, 5) ?? null,
    })),
    /* Shows e propostas, so do proprio artista, com o minimo para o calendario. */
    bookings: bookingRows.map((row) => ({
      id: row.id,
      status: row.status,
      date: row.event_date,
      time: row.event_time?.slice(0, 5) ?? null,
      durationMinutes: row.duration_minutes,
      eventType: row.event_type,
      clientName: row.client_name ?? 'Contratante',
    })),
  };
}
