import { addDaysIso } from './bookingDisplay.js';

/*
 * Aritmetica de calendario sobre datas ISO ("2026-12-05"), sem fuso: tudo
 * em UTC ao meio-dia, para o dia nunca escorregar. Usada pelo componente
 * Calendar, pelo DatePicker e pela agenda do artista.
 */

export const WEEKDAY_INITIALS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
export const WEEKDAY_NAMES = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

/* "2026-12" de uma data ISO. */
export function monthOf(iso) {
  return iso.slice(0, 7);
}

/* Soma meses a "AAAA-MM". */
export function addMonths(month, amount) {
  const [year, value] = month.split('-').map(Number);
  const date = new Date(Date.UTC(year, value - 1 + amount, 1, 12));
  return date.toISOString().slice(0, 7);
}

/* Quantos meses de `a` ate `b` ("AAAA-MM"). */
export function monthsBetween(a, b) {
  const [ya, ma] = a.split('-').map(Number);
  const [yb, mb] = b.split('-').map(Number);
  return (yb - ya) * 12 + (mb - ma);
}

/*
 * Semanas do mes, de domingo a sabado. Dias de fora do mes vem null, para a
 * grade ficar alinhada sem mostrar datas de outro mes.
 */
export function monthWeeks(month) {
  const [year, value] = month.split('-').map(Number);
  const first = new Date(Date.UTC(year, value - 1, 1, 12));
  const daysInMonth = new Date(Date.UTC(year, value, 0, 12)).getUTCDate();
  const cells = Array.from({ length: first.getUTCDay() }, () => null);
  for (let day = 1; day <= daysInMonth; day += 1) {
    cells.push(`${month}-${String(day).padStart(2, '0')}`);
  }
  while (cells.length % 7) cells.push(null);
  const weeks = [];
  for (let index = 0; index < cells.length; index += 7) weeks.push(cells.slice(index, index + 7));
  return weeks;
}

/* "Dezembro de 2026" */
export function formatMonthLabel(month) {
  const [year, value] = month.split('-').map(Number);
  return capitalize(new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, value - 1, 1, 12))));
}

/* So a primeira letra: text-transform: capitalize faria "Dezembro De 2026". */
export function capitalize(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/* "sábado, 5 de dezembro de 2026", para leitores de tela. */
export function formatAccessibleDate(iso) {
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  }).format(new Date(`${iso}T12:00:00Z`));
}

/* Proximo sabado depois de `from` (exclusive). */
export function nextWeekday(from, weekday) {
  let date = addDaysIso(from, 1);
  while (new Date(`${date}T12:00:00Z`).getUTCDay() !== weekday) date = addDaysIso(date, 1);
  return date;
}

/* Todas as datas de `a` a `b`, inclusive, em qualquer ordem de entrada. */
export function datesBetween(a, b) {
  const [start, end] = a <= b ? [a, b] : [b, a];
  const dates = [];
  for (let date = start; date <= end; date = addDaysIso(date, 1)) dates.push(date);
  return dates;
}
