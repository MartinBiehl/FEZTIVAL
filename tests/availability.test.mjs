/*
 * Motor de disponibilidade (src/lib/availability.js). Logica pura, sem banco:
 * roda com `npm test` ou sozinho com `node --test tests/availability.test.mjs`.
 *
 * Datas de referencia (dezembro de 2026):
 *   ter 01 · qua 02 · qui 03 · sex 04 · sab 05 · dom 06
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

const {
  buildAgenda, windowFor, bookedDaysFrom, dayInfo, fitsAt, minutesUntil,
  nextOpenDates, formatSlot, formatSlotShort, weekdayOf, LEAD_MINUTES,
} = await import('../src/lib/availability.js');
const { estimatePrice, applySameDaySurcharge } = await import('../src/lib/bookingDisplay.js');

/* Rotina do seed: qui 20h-23h, sex e sab 21h-3h, dom 15h-20h. */
const WEEKLY = [
  { weekday: 1, is_available: false, opens_at: null, closes_at: null },
  { weekday: 4, is_available: true, opens_at: '20:00:00', closes_at: '23:00:00' },
  { weekday: 5, is_available: true, opens_at: '21:00:00', closes_at: '03:00:00' },
  { weekday: 6, is_available: true, opens_at: '21:00:00', closes_at: '03:00:00' },
  { weekday: 0, is_available: true, opens_at: '15:00:00', closes_at: '20:00:00' },
];

function agendaWith(exceptions = [], bookings = []) {
  const agenda = buildAgenda(WEEKLY, exceptions);
  agenda.bookedDays = bookedDaysFrom(agenda, bookings);
  return agenda;
}

test('datas de referencia caem no dia da semana esperado', () => {
  assert.equal(weekdayOf('2026-12-03'), 4);
  assert.equal(weekdayOf('2026-12-04'), 5);
  assert.equal(weekdayOf('2026-12-06'), 0);
});

test('rotina simples: quinta 20h as 23h', () => {
  const info = dayInfo('2026-12-03', agendaWith());
  assert.equal(info.status, 'available');
  assert.deepEqual(info.free, [[1200, 1380]]);
  assert.equal(formatSlot(info.free[0]), '20h às 23h');
});

test('dia sem rotina e dia marcado como "sem shows" ficam fora', () => {
  assert.equal(dayInfo('2026-12-01', agendaWith()).status, 'off'); // terca: sem linha
  assert.equal(dayInfo('2026-12-07', agendaWith()).status, 'off'); // segunda: is_available false
});

test('janela que vira a noite termina depois de 1440', () => {
  assert.deepEqual(windowFor('2026-12-04', agendaWith()), { open: 1260, close: 1620 });
  assert.equal(formatSlot([1260, 1620]), '21h às 3h do dia seguinte');
  assert.equal(formatSlotShort([1260, 1620]), '21h–3h');
});

test('excecao vence a rotina: folga e horario especial', () => {
  const agenda = agendaWith([
    { date: '2026-12-04', is_available: false, opens_at: null, closes_at: null },
    { date: '2026-12-01', is_available: true, opens_at: '19:00:00', closes_at: '23:30:00' },
  ]);
  assert.equal(dayInfo('2026-12-04', agenda).status, 'off');
  const special = dayInfo('2026-12-01', agenda);
  assert.equal(special.status, 'available');
  assert.deepEqual(special.free, [[1140, 1410]]);
});

test('show aceito ocupa o intervalo com 1h de folga antes e depois', () => {
  // sex 22h, 2h de set: ocupa 21h-1h (com folga) e sobra 1h-3h.
  const agenda = agendaWith([], [{ date: '2026-12-04', time: '22:00:00', duration: 120 }]);
  const info = dayInfo('2026-12-04', agenda);
  assert.equal(info.status, 'partial');
  assert.deepEqual(info.free, [[1500, 1620]]);
});

test('sobra menor que 1h nao conta como livre', () => {
  // qui 20h30, 1h: ocupa 19h30-22h30 e sobra 22h30-23h (30 min).
  const agenda = agendaWith([], [{ date: '2026-12-03', time: '20:30', duration: 60 }]);
  assert.equal(dayInfo('2026-12-03', agenda).status, 'booked');
});

test('show de 6h+ ocupa o resto da janela', () => {
  const agenda = agendaWith([], [{ date: '2026-12-04', time: '22:00', duration: 360 }]);
  assert.equal(dayInfo('2026-12-04', agenda).status, 'booked');
});

test('reserva sem horario ocupa o dia inteiro', () => {
  const agenda = agendaWith([], [{ date: '2026-12-06', time: null, duration: null }]);
  assert.equal(dayInfo('2026-12-06', agenda).status, 'booked');
});

test('show de madrugada gravado no sabado ocupa a janela da noite de sexta', () => {
  // sab 1h, 1h de set: ocupa 0h-3h de sabado = 1440-1620 na janela de sexta.
  const agenda = agendaWith([], [{ date: '2026-12-05', time: '01:00', duration: 60 }]);
  const friday = dayInfo('2026-12-04', agenda);
  assert.equal(friday.status, 'partial');
  assert.deepEqual(friday.free, [[1260, 1440]]);
  // A noite de sabado nao e afetada.
  assert.equal(dayInfo('2026-12-05', agenda).status, 'available');
});

test('privacidade: bookedDays so tem faixas livres, nunca a reserva', () => {
  const agenda = agendaWith([], [{ date: '2026-12-04', time: '22:00', duration: 120 }]);
  const text = JSON.stringify(agenda);
  assert.ok(!text.includes('22:00'));
  assert.ok(!text.includes('duration'));
});

test('hoje: antecedencia minima de 3h corta o inicio da janela', () => {
  const agenda = agendaWith();
  const at20h = dayInfo('2026-12-04', agenda, { today: '2026-12-04', minutes: 20 * 60 });
  assert.equal(at20h.status, 'available');
  assert.deepEqual(at20h.free, [[20 * 60 + LEAD_MINUTES, 1620]]);

  const at23h30 = dayInfo('2026-12-04', agenda, { today: '2026-12-04', minutes: 23 * 60 + 30 });
  assert.equal(at23h30.status, 'late');
});

test('data passada e artista sem agenda', () => {
  const now = { today: '2026-12-04', minutes: 600 };
  assert.equal(dayInfo('2026-12-03', agendaWith(), now).status, 'past');
  const empty = buildAgenda([], []);
  assert.equal(empty.declared, false);
  assert.equal(dayInfo('2026-12-05', empty, now).status, 'unknown');
  assert.equal(fitsAt('2026-12-05', '22:00', 120, empty, now), null);
});

test('fitsAt: dentro, fora e de madrugada', () => {
  const agenda = agendaWith();
  assert.equal(fitsAt('2026-12-04', '23:00', 120, agenda), true);
  assert.equal(fitsAt('2026-12-04', '18:00', 120, agenda), false);
  assert.equal(fitsAt('2026-12-04', '02:30', 60, agenda), false); // sex 2h30: quinta acaba as 23h
  assert.equal(fitsAt('2026-12-05', '01:00', 60, agenda), true); // sab 1h cabe na noite de sexta
  assert.equal(fitsAt('2026-12-04', '22:00', 360, agenda), true); // 6h+ precisa de 3h
});

test('fitsAt: madrugada de hoje dentro da janela de ontem', () => {
  // Sab 0h30: a janela de sexta (ate 3h) ainda corre, mas a antecedencia de 3h
  // empurra o inicio para 3h30 -- sab 2h nao cabe mais.
  const now = { today: '2026-12-05', minutes: 30 };
  assert.equal(fitsAt('2026-12-05', '02:00', 60, agendaWith(), now), false);
  const late = { today: '2026-12-04', minutes: 22 * 60 };
  // sex 22h: sab 1h esta a 3h de distancia e cabe na janela.
  assert.equal(fitsAt('2026-12-05', '01:00', 60, agendaWith(), late), true);
});

test('minutesUntil atravessa a meia-noite', () => {
  const now = { today: '2026-12-04', minutes: 23 * 60 };
  assert.equal(minutesUntil('2026-12-05', '01:00', now), 120);
  assert.equal(minutesUntil('2026-12-04', '22:00', now), -60);
});

test('proximas datas livres a partir de hoje', () => {
  const now = { today: '2026-12-01', minutes: 600 };
  const agenda = agendaWith([{ date: '2026-12-04', is_available: false, opens_at: null, closes_at: null }]);
  const dates = nextOpenDates(agenda, now, 3).map((item) => item.date);
  assert.deepEqual(dates, ['2026-12-03', '2026-12-05', '2026-12-06']);
});

test('preco do mesmo dia: +10%, arredondado, e "sob consulta" continua nulo', () => {
  const artist = { price: 2500, services: [{ durationMinutes: 90, price: 2000 }] };
  assert.equal(estimatePrice(artist, 120), 2500);
  assert.equal(estimatePrice(artist, 120, { sameDay: true }), 2750);
  assert.equal(estimatePrice(artist, 90, { sameDay: true }), 2200);
  assert.equal(applySameDaySurcharge(1234), 1357);
  assert.equal(estimatePrice({ price: null, services: [] }, 60, { sameDay: true }), null);
});
