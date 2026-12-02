'use client';

import { Fragment, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowRight, Moon } from 'lucide-react';
import { formatMinutes } from '../../lib/artistDisplay.js';
import { dayInfo, formatMinute, weekdayOf } from '../../lib/availability.js';
import { addDaysIso, estimatePrice, formatMoney } from '../../lib/bookingDisplay.js';
import { WEEKDAY_NAMES } from '../../lib/calendarDates.js';
import { OPEN_ENDED_DURATION } from '../../lib/profileOptions.js';

const STEP = 30;
const DAY = 24 * 60;
const SPRING = { type: 'spring', stiffness: 380, damping: 32 };

/* Minutos do dia (pode passar de 1440) -> "21:30" do dia em que o show comeca. */
function toClock(minutes) {
  const inDay = minutes % DAY;
  return `${String(Math.floor(inDay / 60)).padStart(2, '0')}:${String(inDay % 60).padStart(2, '0')}`;
}

/* "sex, 11/12" */
function shortDate(iso) {
  const weekday = WEEKDAY_NAMES[weekdayOf(iso)].slice(0, 3);
  return `${weekday}, ${iso.slice(8)}/${iso.slice(5, 7)}`;
}

/*
 * Agenda do dia escolhido no perfil: a duracao do show e uma grade com os
 * horarios de inicio, de meia em meia hora, dentro da janela do artista.
 * Livre e clicavel; o resto aparece apagado (o motivo vai so no aria-label).
 * O inicio escolhido fica escuro e os horarios que o show ocupa, coloridos;
 * o botao leva a proposta com data, horario e duracao.
 *
 * So entra o que e publico: a janela do dia e as faixas livres. O que nao e
 * livre nao diz o que e.
 */
export default function DayTimeline({ artist, date, now, onChange }) {
  const reduceMotion = useReducedMotion();
  const durations = artist.setMinutes.length ? artist.setMinutes : [60, 120, 180];
  const [duration, setDuration] = useState(durations[0]);
  const [start, setStart] = useState(null);

  // Sem antecedencia (o que a agenda tem livre) e com ela (o que ainda da para pedir).
  const base = dayInfo(date, artist.agenda);
  const live = dayInfo(date, artist.agenda, now);
  const dayWindow = base.window;
  // "6h+" precisa de 3h livres, como em fitsAt.
  const need = duration >= OPEN_ENDED_DURATION ? 180 : duration;

  const slots = useMemo(() => {
    if (!dayWindow) return [];
    const list = [];
    for (let minute = dayWindow.open; minute < dayWindow.close; minute += STEP) {
      const inside = (ranges) => ranges.some(([from, to]) => from <= minute && minute < to);
      const fits = live.free.some(([from, to]) => from <= minute && minute + need <= to);
      let state = 'free';
      if (!fits) {
        if (!inside(base.free)) state = 'busy';
        else if (!inside(live.free)) state = 'soon';
        else state = 'short';
      }
      list.push({ minute, state, midnight: minute >= DAY && minute - STEP < DAY && minute > dayWindow.open });
    }
    return list;
  }, [dayWindow, base.free, live.free, need]);

  // Trocar a duracao pode fazer o inicio escolhido deixar de caber.
  useEffect(() => {
    if (start == null) return;
    if (slots.find((slot) => slot.minute === start)?.state !== 'free') setStart(null);
  }, [slots, start]);

  const showEnd = start == null ? null : start + (duration >= OPEN_ENDED_DURATION ? need : duration);
  const showRange = start == null ? null : duration >= OPEN_ENDED_DURATION
    ? `${formatMinute(start)}, 6h ou mais`
    : `${formatMinute(start)} às ${formatMinute(showEnd)}${start < DAY && showEnd > DAY ? ' do dia seguinte' : ''}`;
  const bookingDate = start != null && start >= DAY ? addDaysIso(date, 1) : date;
  const bookingTime = start != null ? toClock(start) : null;
  const sameDay = Boolean(now && bookingDate === now.today);
  const price = estimatePrice(artist, duration, { sameDay });
  const href = `/reservar/${artist.slug}?data=${bookingDate}${bookingTime ? `&hora=${bookingTime}` : ''}&duracao=${duration}`;

  /*
   * Avisa o perfil do horario marcado, para o botao da lateral e a barra fixa
   * do celular levarem o mesmo dia, horario e duracao. Sem horario, null.
   */
  useEffect(() => {
    onChange?.(bookingTime ? { date: bookingDate, time: bookingTime, duration, startLabel: formatMinute(start) } : null);
  }, [bookingDate, bookingTime, duration, start, onChange]);
  const nextWeekday = WEEKDAY_NAMES[weekdayOf(addDaysIso(date, 1))];

  const reasons = {
    busy: 'ocupado',
    short: `não cabe um show de ${formatMinutes(duration)}`,
    soon: 'menos de 3 horas de antecedência',
  };

  return (
    <div className="day-timeline">
      <div className="day-timeline__durations" role="radiogroup" aria-label="Duração do show">
        {durations.map((minutes) => {
          const active = minutes === duration;
          return (
            <button
              key={minutes}
              type="button"
              role="radio"
              aria-checked={active}
              className={active ? 'is-active' : ''}
              onClick={() => setDuration(minutes)}
            >
              {active && (
                <motion.span
                  layoutId={`day-timeline-duration-${date}`}
                  className="day-timeline__pill"
                  transition={reduceMotion ? { duration: 0 } : SPRING}
                  aria-hidden="true"
                />
              )}
              <span>{formatMinutes(minutes)}</span>
            </button>
          );
        })}
      </div>

      <div className="day-timeline__grid" role="radiogroup" aria-label="Horário de início do show">
        {slots.map((slot) => {
          const free = slot.state === 'free';
          const chosen = slot.minute === start;
          const covered = start != null && !chosen && slot.minute > start && slot.minute < showEnd;
          return (
            <Fragment key={slot.minute}>
              {slot.midnight && (
                <span className="day-timeline__midnight">
                  <Moon size={11} aria-hidden="true" /> Madrugada de {nextWeekday}
                </span>
              )}
              <button
                type="button"
                role="radio"
                aria-checked={chosen}
                aria-disabled={!free || undefined}
                aria-label={`${formatMinute(slot.minute)}${slot.minute >= DAY ? ` da madrugada de ${nextWeekday}` : ''}${free ? '' : `, ${reasons[slot.state]}`}`}
                className={[
                  'day-timeline__slot',
                  free ? '' : 'is-unavailable',
                  chosen ? 'is-chosen' : '',
                  covered ? 'is-covered' : '',
                ].join(' ')}
                onClick={() => free && setStart(chosen ? null : slot.minute)}
              >
                {chosen && (
                  <motion.span
                    layoutId={`day-timeline-start-${date}`}
                    className="day-timeline__pill"
                    transition={reduceMotion ? { duration: 0 } : SPRING}
                    aria-hidden="true"
                  />
                )}
                <span>{formatMinute(slot.minute)}</span>
              </button>
            </Fragment>
          );
        })}
      </div>

      <div className="day-timeline__footer">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p
            key={start ?? 'none'}
            className="day-timeline__summary"
            initial={reduceMotion ? false : { opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: reduceMotion ? 0 : 0.16 }}
          >
            {start != null ? (
              <>
                Show {showRange}
                {price != null && <> · <b>{formatMoney(price)}</b>{sameDay && ' (com +10%)'}</>}
              </>
            ) : (
              'Escolha o horário de início.'
            )}
          </motion.p>
        </AnimatePresence>
        <Link className={`profile-agenda__cta${start == null ? ' profile-agenda__cta--ghost' : ''}`} href={href}>
          {start != null
            ? <>Pedir proposta · {shortDate(bookingDate)} às {formatMinute(start)}</>
            : <>Pedir proposta para {shortDate(date)}</>}
          <ArrowRight size={17} aria-hidden="true" />
        </Link>
      </div>
    </div>
  );
}
