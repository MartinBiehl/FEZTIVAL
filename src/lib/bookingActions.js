'use server';

import { revalidatePath } from 'next/cache';
import { getCurrentUser } from './auth.js';
import { query, queryOne, transaction } from './db.js';
import { addDaysIso, applySameDaySurcharge, joinEventLocation, todayIso } from './bookingDisplay.js';
import {
  buildAgenda, conflictsWithBookings, LEAD_MINUTES, minutesUntil, nowInSaoPaulo, toMinutes, windowFor,
} from './availability.js';
import { revalidateArtistPages } from './revalidateArtist.js';
import { normalizePhone } from './phone.js';
import { SERVICE_DURATIONS } from './profileOptions.js';
import { isTimeOfDay } from './timeOfDay.js';

/*
 * Erro inesperado (banco fora do ar, disco cheio...) dentro de uma Server
 * Action sobe ate o navegador e derruba a tela inteira, perdendo o que a
 * pessoa digitou. As actions abaixo passam por aqui: o erro fica no log do
 * servidor e a tela recebe uma mensagem comum, como nos erros esperados.
 */
async function guarded(name, run) {
  try {
    return await run();
  } catch (error) {
    console.error(`${name} falhou`, error?.code ?? error?.message);
    return { error: 'Não foi possível concluir agora. Tente novamente em instantes.' };
  }
}

/*
 * Server Actions de reservas e avaliacoes.
 *
 * QUEM pode escrever e decidido aqui, dentro de cada query (o WHERE ou o
 * SELECT do INSERT carrega o usuario da sessao), para a checagem e a escrita
 * serem uma coisa so. QUAIS transicoes e valores sao legais continua com os
 * triggers do banco: nao reimplemente essas regras no JavaScript.
 */

/* Comissao da plataforma, aplicada no aceite (ver AGENTS.md). */
const PLATFORM_FEE_RATE = 0.05;
const MAX_PRICE = 1_000_000;

const EVENT_TYPES = ['Casamento', 'Aniversário', 'Evento corporativo', 'Bar ou restaurante', 'Outro'];

/* Valor do <select> do formulario -> enum sound_structure do banco. */
const SOUND_STRUCTURE = { 'nao-sei': 'unknown', local: 'venue', artista: 'artist' };

function field(formData, name) {
  const value = formData.get(name);
  return typeof value === 'string' ? value.trim() : '';
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const roundCents = (value) => Math.round(value * 100) / 100;

/*
 * Data de calendario que existe ("2026-02-31" nao existe) e de hoje em diante.
 * Antes so o formato era conferido, e a data impossivel virava erro do banco.
 */
function isBookableDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== value) return false;
  return value >= todayIso();
}

/*
 * Agenda do artista em volta de `date`: rotina, excecoes da vespera e do dia
 * (a noite anterior pode cobrir um inicio de madrugada) e os shows aceitos ou
 * confirmados de `date - 1` a `date + 1`. `exceptBookingId` deixa de fora a
 * propria reserva no aceite. Recebe o executor (query ou tx.query).
 */
async function loadAgendaAround(run, artistId, date, exceptBookingId = null) {
  const from = addDaysIso(date, -1);
  const until = addDaysIso(date, 1);
  const [weeklyRows, exceptionRows, bookingRows] = await Promise.all([
    run('select weekday, is_available, opens_at, closes_at from artist_weekly_hours where artist_id = $1', [artistId]),
    run(
      `select date, is_available, opens_at, closes_at from availability
        where artist_id = $1 and date between $2 and $3`,
      [artistId, from, date],
    ),
    run(
      `select event_date as date, event_time as time, duration_minutes as duration from bookings
        where artist_id = $1 and status in ('accepted', 'confirmed')
          and event_date between $2 and $3 and ($4::uuid is null or id <> $4::uuid)`,
      [artistId, from, until, exceptBookingId],
    ),
  ]);
  return { agenda: buildAgenda(weeklyRows, exceptionRows), bookings: bookingRows };
}

/*
 * Dia que o artista marcou como folga. Um inicio de madrugada (sabado 1h) ainda
 * vale se a janela da noite anterior (sexta 21h as 3h) cobre esse horario.
 */
function isDayOff(agenda, date, time) {
  if (!agenda.exceptions[date]?.off) return false;
  const previous = windowFor(addDaysIso(date, -1), agenda);
  const start = toMinutes(time) + 24 * 60;
  return !(previous && previous.open <= start && start < previous.close);
}

function refreshPrivateAreas() {
  revalidatePath('/painel');
  revalidatePath('/minhas-reservas');
}

/* Envio da proposta pelo formulario de /reservar/[slug]. */
async function createBookingUnguarded(formData) {
  const user = await getCurrentUser();
  if (!user) return { needsAuth: true };

  const slug = field(formData, 'slug');
  const eventType = field(formData, 'eventType');
  const guestCount = Number(field(formData, 'guestCount'));
  const date = field(formData, 'date');
  const time = field(formData, 'time');
  const venueName = field(formData, 'venueName');
  const address = field(formData, 'address');
  const city = field(formData, 'city');
  const duration = Number(field(formData, 'duration'));
  const phoneInput = field(formData, 'phone');
  const soundStructure = SOUND_STRUCTURE[field(formData, 'soundStructure')] ?? 'unknown';
  const message = field(formData, 'message');

  if (!EVENT_TYPES.includes(eventType)) return { error: 'Escolha o tipo de evento.' };
  if (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > 100000) {
    return { error: 'Informe o número de convidados.' };
  }
  if (!isBookableDate(date)) {
    return { error: 'Escolha uma data válida, a partir de hoje.' };
  }
  if (!isTimeOfDay(time)) return { error: 'Informe o horário do evento, entre 00:00 e 23:59.' };
  /*
   * Antecedencia minima de 3h, contada no fuso de Sao Paulo e atravessando a
   * meia-noite: as 23h, um show a 1h de amanha tambem esta perto demais.
   */
  const now = nowInSaoPaulo();
  const sameDay = date === now.today;
  if (minutesUntil(date, time, now) < LEAD_MINUTES) {
    return {
      field: 'time',
      error: sameDay
        ? 'Para hoje, o show precisa começar daqui a pelo menos 3 horas.'
        : 'O show precisa começar daqui a pelo menos 3 horas.',
    };
  }
  if (address.length < 3 || address.length > 120) return { error: 'Informe o endereço do evento.' };
  if (city.length < 2 || city.length > 60) return { error: 'Informe a cidade do evento.' };
  if (venueName.length > 80) return { error: 'O nome do local pode ter até 80 caracteres.' };
  const location = joinEventLocation({ venueName, address, city });
  if (message.length > 2000) return { error: 'A mensagem pode ter até 2.000 caracteres.' };

  const artist = await queryOne(
    `select a.id, a.profile_id, a.base_price, a.price_on_request,
            coalesce((select json_agg(json_build_object('id', s.id, 'price', s.price, 'duration_minutes', s.duration_minutes))
                        from artist_services s where s.artist_id = a.id), '[]') as services
       from artists a
      where a.slug = $1 and a.is_published`,
    [slug],
  );

  if (!artist) return { error: 'Este artista não está mais disponível.' };
  if (artist.profile_id === user.id) {
    return { error: 'Você não pode enviar proposta para o seu próprio perfil.' };
  }
  // Artista sem duracao cadastrada: quem pede escolhe uma das duracoes padrao.
  /*
   * Com duracoes proprias, so valem as do artista: antes qualquer numero
   * passava (ex.: 99999 minutos) e ia para a proposta com o preco base.
   */
  /*
   * Agenda: folga declarada e choque com show aceito barram a proposta. Fora
   * da janela da rotina, nao -- o artista pode aceitar mesmo assim, e o
   * formulario ja avisa. Artista sem agenda declarada nao e checado.
   */
  const around = await loadAgendaAround(query, artist.id, date);
  if (around.agenda.declared && isDayOff(around.agenda, date, time)) {
    return { field: 'date', error: 'O artista não está disponível nesta data. Escolha outro dia.' };
  }
  const ownDurations = artist.services.map((item) => item.duration_minutes).filter((value) => value != null);
  const allowedDurations = ownDurations.length > 0 ? ownDurations : SERVICE_DURATIONS;
  if (!allowedDurations.includes(duration)) {
    return { error: 'Escolha a duração do show.' };
  }

  /*
   * Sem WhatsApp o artista nao tem como responder depois do aceite. Contas
   * antigas de contratante nao informaram no cadastro: o formulario pede e
   * gravamos aqui, so se o perfil ainda estiver sem.
   */
  const profile = await queryOne('select phone from profiles where id = $1', [user.id]);
  const phone = profile?.phone ? null : normalizePhone(phoneInput);
  if (!profile?.phone && !phone) {
    return { error: 'Informe seu WhatsApp com DDD para o artista poder responder.' };
  }

  const service = artist.services.find((item) => item.duration_minutes === duration);
  /*
   * Mesma regra de estimatePrice (bookingDisplay.js), exibida no formulario.
   * "Sob consulta" esconde o preco inicial, como em artistQueries.js.
   */
  const basePrice = artist.price_on_request ? null : artist.base_price;
  const listPrice = service?.price ?? basePrice ?? null;
  // Proposta para hoje: +10%, que fica com o artista (ver AGENTS.md, "Agenda").
  const estimate = sameDay ? applySameDaySurcharge(listPrice) : listPrice;

  if (conflictsWithBookings({ date, time, duration }, around.bookings)) {
    return { field: 'time', error: 'Esse horário já está ocupado na agenda do artista. Escolha outro horário.' };
  }

  try {
    await transaction(async (tx) => {
      if (phone) {
        await tx.query('update profiles set phone = $1 where id = $2 and phone is null', [phone, user.id]);
      }
      // Sempre pending e sempre em nome de quem esta logado.
      await tx.query(
        `insert into bookings (
           client_id, artist_id, service_id, duration_minutes, event_date, event_time,
           event_location, event_type, guest_count, sound_structure, message, agreed_price, same_day, status
         ) values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'pending')`,
        [user.id, artist.id, service?.id ?? null, Number.isInteger(duration) && duration > 0 ? duration : null,
          date, time, location, eventType, guestCount, soundStructure, message || null, estimate, sameDay],
      );
    });
  } catch (error) {
    console.error('createBooking falhou', error.code);
    return { error: 'Não foi possível enviar a proposta. Tente novamente.' };
  }

  refreshPrivateAreas();
  return { ok: true };
}

const STATUS_FOR_ACTION = {
  accept: 'accepted',
  decline: 'declined',
  confirm: 'confirmed',
  complete: 'completed',
  cancel: 'cancelled',
};

/*
 * Muda o status de uma reserva. No aceite o artista fixa o valor final, e a
 * comissao e o repasse sao gravados junto: depois de sair de pending, o
 * trigger congela os tres valores.
 *
 * Quem dispara cada status: o artista dono aceita, recusa, confirma, conclui
 * e cancela; o contratante so cancela. Sem essa separacao o contratante
 * marcaria a propria reserva como completed -- transicao valida, papel errado.
 */
async function updateBookingStatusUnguarded(_prevState, formData) {
  const bookingId = field(formData, 'bookingId');
  const status = STATUS_FOR_ACTION[field(formData, 'action')];
  if (!UUID.test(bookingId) || !status) return { error: 'Ação inválida.' };

  const user = await getCurrentUser();
  if (!user) return { error: 'Sua sessão expirou. Entre novamente.' };

  let amounts = [null, null, null];

  if (status === 'accepted') {
    const price = Number(field(formData, 'price').replace(',', '.'));
    if (!Number.isFinite(price) || price <= 0 || price > MAX_PRICE) {
      return { error: 'Informe o valor final do show.' };
    }
    const agreedPrice = roundCents(price);
    const platformFee = roundCents(agreedPrice * PLATFORM_FEE_RATE);
    amounts = [agreedPrice, platformFee, roundCents(agreedPrice - platformFee)];
  }

  let updated;
  try {
    updated = await transaction(async (tx) => {
      /*
       * Aceitar ou confirmar ocupa um horario da agenda. Trava o artista
       * (for update) para dois aceites simultaneos nao passarem juntos, e
       * recusa se outro show aceito ou confirmado ja ocupa o horario.
       */
      if (status === 'accepted' || status === 'confirmed') {
        const booking = await tx.queryOne(
          `select b.artist_id, b.event_date, b.event_time, b.duration_minutes
             from bookings b join artists a on a.id = b.artist_id
            where b.id = $1 and a.profile_id = $2
            for update of a`,
          [bookingId, user.id],
        );
        if (booking) {
          const around = await loadAgendaAround(tx.query, booking.artist_id, booking.event_date, bookingId);
          const candidate = {
            date: booking.event_date, time: booking.event_time, duration: booking.duration_minutes,
          };
          if (conflictsWithBookings(candidate, around.bookings)) return { conflict: true };
        }
      }
      // Valores nulos mantem o que ja esta gravado: so o aceite os define.
      return tx.queryOne(
      `update bookings b
          set status = $3::booking_status,
              agreed_price = coalesce($4::numeric, b.agreed_price),
              platform_fee = coalesce($5::numeric, b.platform_fee),
              artist_payout = coalesce($6::numeric, b.artist_payout)
        where b.id = $1
          and (
            (b.client_id = $2 and $3::booking_status = 'cancelled')
            or (
              exists (select 1 from artists a where a.id = b.artist_id and a.profile_id = $2)
              and $3::booking_status in ('accepted', 'declined', 'confirmed', 'completed', 'cancelled')
            )
          )
        returning b.id, (select a.slug from artists a where a.id = b.artist_id) as artist_slug`,
      [bookingId, user.id, status, ...amounts],
      );
    });
  } catch (error) {
    // check_violation: transicao ilegal ou valor congelado (triggers do banco).
    if (error.code === '23514') return { error: 'Esta mudança não é permitida no estado atual da reserva.' };
    console.error('updateBookingStatus falhou', error.code);
    return { error: 'Não foi possível atualizar a reserva. Tente novamente.' };
  }

  if (updated?.conflict) {
    return { error: 'Você já tem um show aceito nesse horário. Recuse esta proposta ou cancele o outro show.' };
  }
  // Sem linha afetada: reserva alheia ou papel errado.
  if (!updated) return { error: 'Você não pode alterar esta reserva.' };

  refreshPrivateAreas();
  // Aceite, confirmacao e cancelamento mudam a agenda publica do artista.
  revalidateArtistPages(updated.artist_slug);
  return { ok: true };
}

/* Avaliacao do contratante, so para reserva concluida e uma unica vez. */
async function createReviewUnguarded(_prevState, formData) {
  const bookingId = field(formData, 'bookingId');
  const rating = Number(field(formData, 'rating'));
  const comment = field(formData, 'comment');

  if (!UUID.test(bookingId)) return { error: 'Reserva inválida.' };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) return { error: 'Escolha uma nota de 1 a 5.' };
  if (comment.length > 1000) return { error: 'O comentário pode ter até 1.000 caracteres.' };

  const user = await getCurrentUser();
  if (!user) return { error: 'Sua sessão expirou. Entre novamente.' };

  /*
   * So o contratante da reserva, e so depois de concluida. A avaliacao e
   * imutavel: nao existe action de editar nem apagar -- como o status fica
   * completed para sempre, editar permitiria reescreve-la indefinidamente.
   */
  let created;
  try {
    created = await queryOne(
      `insert into reviews (booking_id, rating, comment)
       select b.id, $3, $4 from bookings b
        where b.id = $1 and b.client_id = $2 and b.status = 'completed'
       returning id`,
      [bookingId, user.id, rating, comment || null],
    );
  } catch (error) {
    if (error.code === '23505') return { error: 'Esta reserva já foi avaliada.' };
    console.error('createReview falhou', error.code);
    return { error: 'Não foi possível enviar a avaliação. Tente novamente.' };
  }
  if (!created) return { error: 'Só é possível avaliar reservas concluídas.' };

  refreshPrivateAreas();
  return { ok: true };
}

/* Pontos de entrada chamados pelas telas: cada um passa por guarded(). */

export async function createBooking(formData) {
  return guarded('createBooking', () => createBookingUnguarded(formData));
}

export async function updateBookingStatus(_prevState, formData) {
  return guarded('updateBookingStatus', () => updateBookingStatusUnguarded(_prevState, formData));
}

export async function createReview(_prevState, formData) {
  return guarded('createReview', () => createReviewUnguarded(_prevState, formData));
}
