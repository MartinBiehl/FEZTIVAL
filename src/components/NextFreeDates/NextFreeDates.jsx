'use client';

import Link from 'next/link';
import { motion, useReducedMotion } from 'motion/react';
import { formatDayLabel, formatSlotShort, nextOpenDates } from '../../lib/availability.js';
import { capitalize } from '../../lib/calendarDates.js';
import './NextFreeDates.css';

/*
 * As proximas datas em que da para pedir proposta, como atalhos para o
 * formulario com a data preenchida (/reservar/slug?data=...). Depende de
 * `now`, que so existe depois de montar: antes disso, e sem datas, nao
 * renderiza nada (campos vazios somem, ver AGENTS.md).
 */
export default function NextFreeDates({ slug, agenda, now, count = 4, title = 'Próximas datas livres' }) {
  const reduceMotion = useReducedMotion();
  const dates = nextOpenDates(agenda, now, count);
  if (!dates.length) return null;

  return (
    <div className="next-free-dates">
      <span className="next-free-dates__title">{title}</span>
      <ul>
        {dates.map((item, index) => {
          const isToday = item.date === now.today;
          return (
            <motion.li
              key={item.date}
              initial={reduceMotion ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={reduceMotion ? { duration: 0 } : { delay: index * 0.05, duration: 0.25 }}
            >
              <Link
                href={`/reservar/${slug}?data=${item.date}`}
                className={`next-free-dates__chip${isToday ? ' next-free-dates__chip--today' : ''}`}
                aria-label={`Pedir proposta para ${isToday ? 'hoje' : formatDayLabel(item.date, { weekday: 'long' })}`}
              >
                <strong>{isToday ? 'Hoje' : capitalize(formatDayLabel(item.date, { weekday: 'short', month: 'short' }))}</strong>
                <span>{isToday ? '+10% · ' : ''}{formatSlotShort(item.free[0])}</span>
              </Link>
            </motion.li>
          );
        })}
      </ul>
    </div>
  );
}
