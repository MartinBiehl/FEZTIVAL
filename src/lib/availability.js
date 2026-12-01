import { addDaysIso, todayIso, nowTimeIso } from './bookingDisplay.js';
import { OPEN_ENDED_DURATION } from './profileOptions.js';

export { SAME_DAY_SURCHARGE_RATE, applySameDaySurcharge } from './bookingDisplay.js';

/*
 * Motor de disponibilidade da agenda. Sem banco: roda no servidor (criacao da
 * proposta, montagem do perfil) e no navegador (busca por data, calendarios).
 *
 * Modelo (ver AGENTS.md, "Agenda"):
 *   - a rotina semanal (artist_weekly_hours) e a base;
 *   - availability guarda excecoes por data, que vencem a rotina: folga
 *     ({ off: true }) ou horario especial ({ open, close });
 *   - so reservas accepted/confirmed ocupam horario, com folga de deslocamento.
 *
 * Horarios sao minutos contados da 00h da data. Janela que vira a noite
 * (21h as 3h) termina depois de 1440: { open: 1260, close: 1620 }.
 *
 * Privacidade: o publico nunca recebe as reservas. O servidor calcula as faixas
 * livres de cada dia com show (bookedDaysFrom) e manda so o resultado.
 */

/* Proposta precisa comecar pelo menos 3h depois de agora. */
export const LEAD_MINUTES = 180;
/* Deslocamento e montagem antes e depois de cada show. */
export const BOOKING_BUFFER_MINUTES = 60;
/* Faixa livre menor que isto nao comporta um show. */
export const MIN_FREE_SLOT_MINUTES = 60;
/* Ate onde vao o calendario e a busca. */
export const AGENDA_HORIZON_DAYS = 365;

const DAY = 24 * 60;

/* Rotulos dos estados de um dia, do ponto de vista de quem contrata. */
export const DAY_STATUS_LABEL = {
  available: 'Livre',
  partial: 'Parcialmente livre',
  booked: 'Agenda cheia',
  off: 'Sem shows',
  late: 'Encerrado para hoje',
  unknown: 'Agenda não informada',
  past: 'Data passada',
};

/* Estados em que da para pedir proposta. */
export function isOpenStatus(status) {
  return status === 'available' || status === 'partial';
}

/* "21:30" ou "21:30:00" -> 1290; invalido -> null */
export function toMinutes(time) {
  const match = /^(\d{2}):(\d{2})/.exec(time ?? '');
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/* 1290 -> "21h30"; 1620 -> "3h" (a hora do dia, sem o "do dia seguinte"). */
export function formatMinute(minutes) {
  const inDay = ((minutes % DAY) + DAY) % DAY;
  const hour = Math.floor(inDay / 60);
  const minute = inDay % 60;
  return minute === 0 ? `${hour}h` : `${hour}h${String(minute).padStart(2, '0')}`;
}

/* [1260, 1620] -> "21h às 3h do dia seguinte" */
export function formatSlot([start, end]) {
  const nextDay = end > DAY ? ' do dia seguinte' : '';
  return `${formatMinute(start)} às ${formatMinute(end)}${nextDay}`;
}

/* [1260, 1620] -> "21h–3h", para selos curtos. */
export function formatSlotShort([start, end]) {
  return `${formatMinute(start)}–${formatMinute(end)}`;
}

/* Dia da semana de uma data ISO, sem passar por fuso (0 = domingo). */
export function weekdayOf(iso) {
  return new Date(`${iso}T12:00:00Z`).getUTCDay();
}

/* Diferenca em dias entre duas datas ISO (b - a). */
export function daysBetween(a, b) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86_400_000);
}

/* Janela a partir de horarios "HH:MM": fim menor que inicio vira a noite. */
function toWindow(open, close) {
  const start = toMinutes(open);
  let end = toMinutes(close);
  if (start == null || end == null || start === end) return null;
  if (end < start) end += DAY;
  return { open: start, close: end };
}

/*
 * Converte as linhas do banco na agenda publica, menos as reservas:
 *   weekly:     { [weekday]: { open: 'HH:MM', close: 'HH:MM' } } (so dias com show)
 *   exceptions: { [date]: { off: true } | { open, close } }
 *   declared:   o artista informou rotina ou alguma data
 */
export function buildAgenda(weeklyRows = [], exceptionRows = []) {
  const weekly = {};
  for (const row of weeklyRows) {
    if (row.is_available && row.opens_at && row.closes_at) {
      weekly[row.weekday] = { open: row.opens_at.slice(0, 5), close: row.closes_at.slice(0, 5) };
    }
  }
  const exceptions = {};
  for (const row of exceptionRows) {
    exceptions[row.date] = row.is_available
      ? { open: row.opens_at.slice(0, 5), close: row.closes_at.slice(0, 5) }
      : { off: true };
  }
  return {
    declared: weeklyRows.length > 0 || exceptionRows.length > 0,
    weekly,
    exceptions,
    bookedDays: {},
  };
}

/* Janela do dia (a excecao vence a rotina), ou null quando nao ha show. */
export function windowFor(date, agenda) {
  const exception = agenda.exceptions?.[date];
  if (exception) return exception.off ? null : toWindow(exception.open, exception.close);
  const routine = agenda.weekly?.[weekdayOf(date)];
  return routine ? toWindow(routine.open, routine.close) : null;
}

/* "6h+" nao tem fim definido: para a agenda, conta como 8h a partir do inicio. */
const OPEN_ENDED_BLOCK_MINUTES = 8 * 60;

/* Duracao que a reserva ocupa na agenda. */
function occupiedMinutes(duration) {
  const minutes = Number(duration) || 0;
  if (minutes >= OPEN_ENDED_DURATION) return OPEN_ENDED_BLOCK_MINUTES;
  return Math.max(minutes, MIN_FREE_SLOT_MINUTES);
}

/*
 * Intervalo ocupado por uma reserva, em minutos relativos a 00h de `date`,
 * ja com a folga. Sem horario, ocupa o dia da reserva inteiro (e a noite).
 */
function busyInterval(booking, date) {
  const offset = daysBetween(date, booking.date) * DAY;
  const start = toMinutes(booking.time);
  if (start == null) return [offset, offset + 2 * DAY];
  const end = offset + start + occupiedMinutes(booking.duration);
  return [offset + start - BOOKING_BUFFER_MINUTES, end + BOOKING_BUFFER_MINUTES];
}

/*
 * SERVIDOR. A reserva `candidate` ({ date, time, duration }) choca com algum
 * show ja aceito ou confirmado? A folga de deslocamento conta de um lado so
 * (a do show existente), para dois shows ficarem a 1h um do outro.
 */
export function conflictsWithBookings(candidate, bookings) {
  const start = toMinutes(candidate.time);
  if (start == null) return false;
  const end = start + occupiedMinutes(candidate.duration);
  return bookings.some((booking) => {
    const [busyStart, busyEnd] = busyInterval(booking, candidate.date);
    return start < busyEnd && end > busyStart;
  });
}

/* Janela menos os intervalos ocupados; so sobram faixas que comportam um show. */
function subtract(window, intervals) {
  let slots = [[window.open, window.close]];
  for (const [busyStart, busyEnd] of intervals) {
    slots = slots.flatMap(([start, end]) => {
      if (busyEnd <= start || busyStart >= end) return [[start, end]];
      const pieces = [];
      if (busyStart > start) pieces.push([start, busyStart]);
      if (busyEnd < end) pieces.push([busyEnd, end]);
      return pieces;
    });
  }
  return slots.filter(([start, end]) => end - start >= MIN_FREE_SLOT_MINUTES);
}

/*
 * SERVIDOR. Faixas livres de cada dia afetado por reserva, a partir das
 * reservas cruas ({ date, time, duration }). Inclui o dia anterior de cada
 * reserva: o show das 1h de sabado cai na janela da noite de sexta.
 * Devolve { [date]: [[ini, fim], ...] } -- lista vazia = agenda cheia.
 */
export function bookedDaysFrom(agenda, bookings) {
  const result = {};
  const dates = new Set();
  for (const booking of bookings) {
    dates.add(addDaysIso(booking.date, -1));
    dates.add(booking.date);
    dates.add(addDaysIso(booking.date, 1));
  }
  for (const date of dates) {
    const window = windowFor(date, agenda);
    if (!window) continue;
    const intervals = bookings
      .map((booking) => busyInterval(booking, date))
      .filter(([start, end]) => end > window.open && start < window.close);
    if (intervals.length) result[date] = subtract(window, intervals);
  }
  return result;
}

/* "Agora" no fuso de Sao Paulo: { today: 'AAAA-MM-DD', minutes }. */
export function nowInSaoPaulo(now = new Date()) {
  return { today: todayIso(now), minutes: toMinutes(nowTimeIso(now)) };
}

/*
 * Situacao de um dia para quem contrata:
 *   { status, free: [[ini, fim]], window }
 * status: available | partial | booked | off | late | unknown | past.
 * `now` vem de nowInSaoPaulo(); no navegador, so depois de montar (a pagina
 * e estatica e nao pode congelar o "hoje" do build).
 */
export function dayInfo(date, agenda, now) {
  if (now && date < now.today) return { status: 'past', free: [], window: null };
  return dayInfoUnchecked(date, agenda, now);
}

/* dayInfo sem o corte de "data passada": a janela de ontem pode entrar na madrugada de hoje. */
function dayInfoUnchecked(date, agenda, now) {
  if (!agenda?.declared) return { status: 'unknown', free: [], window: null };
  const window = windowFor(date, agenda);
  if (!window) return { status: 'off', free: [], window: null };

  const booked = Object.hasOwn(agenda.bookedDays ?? {}, date);
  let free = booked ? agenda.bookedDays[date] : [[window.open, window.close]];

  if (now) {
    const earliest = daysBetween(date, now.today) * DAY + now.minutes + LEAD_MINUTES;
    const before = free.length;
    free = free
      .map(([start, end]) => [Math.max(start, earliest), end])
      .filter(([start, end]) => end - start >= MIN_FREE_SLOT_MINUTES);
    if (!free.length && before) return { status: 'late', free, window };
  }

  if (!free.length) return { status: 'booked', free, window };
  return { status: booked ? 'partial' : 'available', free, window };
}

/*
 * Cabe um show comecando em `date` as `time`? Considera tambem a janela da
 * noite anterior (inicio de madrugada). Duracao "6h+" precisa de 3h livres.
 * Devolve null quando o artista nao informou agenda (nao da para saber).
 */
export function fitsAt(date, time, durationMinutes, agenda, now) {
  if (!agenda?.declared) return null;
  const start = toMinutes(time);
  if (start == null) return null;
  const duration = Number(durationMinutes) >= OPEN_ENDED_DURATION
    ? 180
    : Math.max(Number(durationMinutes) || MIN_FREE_SLOT_MINUTES, 1);
  const candidates = [
    { slots: dayInfo(date, agenda, now).free, offset: 0 },
    { slots: dayInfoUnchecked(addDaysIso(date, -1), agenda, now).free, offset: -DAY },
  ];
  return candidates.some(({ slots, offset }) => slots.some(
    ([slotStart, slotEnd]) => slotStart + offset <= start && start + duration <= slotEnd + offset,
  ));
}

/*
 * Minutos entre agora e o inicio do show (negativo = ja passou). Serve a regra
 * da antecedencia minima, que vale para qualquer data: as 23h, um show as 1h
 * de amanha tambem esta a menos de 3h.
 */
export function minutesUntil(date, time, now) {
  const start = toMinutes(time);
  if (start == null) return null;
  return daysBetween(now.today, date) * DAY + start - now.minutes;
}

/* Proximas datas em que da para pedir proposta, a partir de hoje. */
export function nextOpenDates(agenda, now, count = 4, horizon = 120) {
  if (!agenda?.declared || !now) return [];
  const dates = [];
  for (let offset = 0; offset < horizon && dates.length < count; offset += 1) {
    const date = addDaysIso(now.today, offset);
    const info = dayInfo(date, agenda, now);
    if (isOpenStatus(info.status)) dates.push({ date, ...info });
  }
  return dates;
}

/* Ultima data com excecao declarada (folga ou horario especial). */
export function lastDeclaredDate(agenda) {
  const dates = Object.keys(agenda?.exceptions ?? {}).sort();
  return dates.at(-1) ?? null;
}

/* "sáb., 12 de dez." -> "sáb, 12 de dezembro" etc. */
export function formatDayLabel(iso, { weekday = 'short', month = 'long' } = {}) {
  const text = new Intl.DateTimeFormat('pt-BR', {
    weekday, day: 'numeric', month, timeZone: 'UTC',
  }).format(new Date(`${iso}T12:00:00Z`));
  return text.replace(/\./g, '');
}

/* Rotulo relativo: "Hoje", "Amanhã" ou "sáb, 12 de dezembro". */
export function formatRelativeDay(iso, today, options) {
  if (today && iso === today) return 'Hoje';
  if (today && iso === addDaysIso(today, 1)) return 'Amanhã';
  return formatDayLabel(iso, options);
}

/* Faixas livres em texto: "21h às 3h do dia seguinte e 23h às 2h". */
export function formatSlots(slots) {
  return slots.map(formatSlot).join(' e ');
}

/*
 * Estado de um dia no contrato do componente Calendar, para quem contrata
 * (perfil, busca, proposta). `strict` desabilita os dias em que a proposta
 * seria recusada pelo servidor: folga declarada, agenda cheia, encerrado e
 * passado. Dia fora da rotina continua escolhivel (o artista decide), mas
 * aparece riscado.
 */
export function publicDayState(date, agenda, now, { strict = false } = {}) {
  const info = dayInfo(date, agenda, now);
  const dayOff = Boolean(agenda?.exceptions?.[date]?.off);
  const open = isOpenStatus(info.status);
  const labels = {
    available: `Livre: ${formatSlots(info.free)}`,
    partial: `Parcialmente livre: ${formatSlots(info.free)}`,
    booked: 'Agenda cheia',
    off: dayOff ? 'Folga do artista' : 'Fora dos dias de show',
    late: 'Encerrado para hoje',
    unknown: null,
    past: 'Data passada',
  };
  const blocked = info.status === 'past'
    || (strict && (dayOff || info.status === 'booked' || info.status === 'late'));
  return {
    ...info,
    label: labels[info.status],
    disabled: blocked,
    badge: open && now && date === now.today ? '+10%' : null,
  };
}
