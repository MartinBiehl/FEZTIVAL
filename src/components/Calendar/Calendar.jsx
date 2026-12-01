'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { addDaysIso } from '../../lib/bookingDisplay.js';
import {
  WEEKDAY_INITIALS, WEEKDAY_NAMES, addMonths, formatAccessibleDate, formatMonthLabel,
  monthOf, monthWeeks, monthsBetween,
} from '../../lib/calendarDates.js';
import './Calendar.css';

const SPRING = { type: 'spring', stiffness: 240, damping: 22, mass: 0.9 };
const SWIPE_DISTANCE = 60;

/*
 * Grade mensal compartilhada: perfil do artista, seletor de data da busca e
 * da proposta, e a agenda do artista. Nao sabe nada de disponibilidade: cada
 * tela informa o estado de cada dia por getDay(date), que devolve
 *
 *   { status, label, disabled, badge, marker }
 *
 * status vira classe (calendar__day--available, --partial, --booked, --off,
 * --late, --unknown, --past, --special); label entra no aria-label; badge e
 * um texto curto no canto ("+10%"); marker e um ponto embaixo ("demand", "show").
 *
 * Teclado (padrao de grade da WAI-ARIA): setas andam dia e semana, Home/End
 * vao ao inicio e fim da semana, PageUp/PageDown trocam de mes (com Shift, de
 * ano), Enter e Espaco escolhem. So um dia fica no Tab por vez.
 */
export default function Calendar({
  today,
  selected,
  isSelected,
  onSelect,
  getDay,
  months = 1,
  initialMonth,
  minMonth,
  maxMonth,
  swipe = true,
  ariaLabel = 'Calendário',
  className = '',
  onDayPointerDown,
  onDayPointerEnter,
  autoFocus = false,
}) {
  const reduceMotion = useReducedMotion();
  const gridId = useId();
  const start = initialMonth ?? monthOf(selected || today || new Date().toISOString().slice(0, 10));
  const [viewMonth, setViewMonth] = useState(start);
  const [direction, setDirection] = useState(0);
  const [focusDate, setFocusDate] = useState(selected || today || `${start}-01`);
  const rootRef = useRef(null);
  const focusPending = useRef(autoFocus);

  // "Hoje" so chega depois de montar (pagina estatica): ajusta o mes inicial.
  const startedWithoutToday = useRef(!today && !selected && !initialMonth);
  useEffect(() => {
    if (today && startedWithoutToday.current) {
      startedWithoutToday.current = false;
      setViewMonth(monthOf(today));
      setFocusDate(today);
    }
  }, [today]);

  // Selecao vinda de fora (atalho "Amanha", parametro da URL) leva o mes junto.
  useEffect(() => {
    if (!selected) return;
    setFocusDate(selected);
    const offset = monthsBetween(viewMonth, monthOf(selected));
    if (offset >= 0 && offset < months) return;
    setDirection(offset > 0 ? 1 : -1);
    setViewMonth(monthOf(selected));
    // viewMonth fica de fora de proposito: navegar pelas setas nao pode voltar a selecao.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, months]);

  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    rootRef.current?.querySelector(`[data-date="${focusDate}"]`)?.focus();
  });

  const visibleMonths = Array.from({ length: months }, (_, index) => addMonths(viewMonth, index));
  const lastVisible = visibleMonths.at(-1);
  const canGoBack = !minMonth || viewMonth > minMonth;
  const canGoForward = !maxMonth || lastVisible < maxMonth;

  function goToMonth(month, dir) {
    if (minMonth && month < minMonth) return;
    if (maxMonth && addMonths(month, months - 1) > maxMonth) return;
    setDirection(dir);
    setViewMonth(month);
  }

  function moveFocus(date) {
    if (minMonth && monthOf(date) < minMonth) return;
    if (maxMonth && monthOf(date) > maxMonth) return;
    const month = monthOf(date);
    if (month < viewMonth) goToMonth(month, -1);
    else if (month > lastVisible) goToMonth(addMonths(month, -(months - 1)), 1);
    focusPending.current = true;
    setFocusDate(date);
  }

  function shiftMonth(date, amount) {
    const target = addMonths(monthOf(date), amount);
    const day = Math.min(Number(date.slice(8)), monthWeeks(target).flat().filter(Boolean).length);
    return `${target}-${String(day).padStart(2, '0')}`;
  }

  function handleKeyDown(event, date) {
    const weekday = new Date(`${date}T12:00:00Z`).getUTCDay();
    const moves = {
      ArrowLeft: () => addDaysIso(date, -1),
      ArrowRight: () => addDaysIso(date, 1),
      ArrowUp: () => addDaysIso(date, -7),
      ArrowDown: () => addDaysIso(date, 7),
      Home: () => addDaysIso(date, -weekday),
      End: () => addDaysIso(date, 6 - weekday),
      PageUp: () => shiftMonth(date, event.shiftKey ? -12 : -1),
      PageDown: () => shiftMonth(date, event.shiftKey ? 12 : 1),
    };
    if (moves[event.key]) {
      event.preventDefault();
      moveFocus(moves[event.key]());
    }
  }

  function handleDragEnd(_event, info) {
    if (info.offset.x <= -SWIPE_DISTANCE && canGoForward) goToMonth(addMonths(viewMonth, 1), 1);
    else if (info.offset.x >= SWIPE_DISTANCE && canGoBack) goToMonth(addMonths(viewMonth, -1), -1);
  }

  // O dia focavel precisa estar visivel; senao, o primeiro dia do primeiro mes.
  const tabbable = visibleMonths.includes(monthOf(focusDate)) ? focusDate : `${viewMonth}-01`;
  const checkSelected = isSelected ?? ((date) => date === selected);

  const slide = reduceMotion
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : {
      custom: direction,
      initial: 'enter',
      animate: 'center',
      exit: 'exit',
      variants: {
        enter: (dir) => ({ x: dir * 28, opacity: 0 }),
        center: { x: 0, opacity: 1 },
        exit: (dir) => ({ x: dir * -28, opacity: 0 }),
      },
      transition: { x: SPRING, opacity: { duration: 0.18 } },
    };

  return (
    <div className={`calendar ${className}`} ref={rootRef}>
      <div className="calendar__nav">
        <button
          type="button"
          className="calendar__arrow"
          onClick={() => goToMonth(addMonths(viewMonth, -1), -1)}
          disabled={!canGoBack}
          aria-label="Mês anterior"
        >
          <ChevronLeft size={18} aria-hidden="true" />
        </button>
        <div className="calendar__titles" aria-live="polite" style={{ '--calendar-months-titles': months }}>
          {visibleMonths.map((month) => (
            <span key={month} className="calendar__title">{formatMonthLabel(month)}</span>
          ))}
        </div>
        <button
          type="button"
          className="calendar__arrow"
          onClick={() => goToMonth(addMonths(viewMonth, 1), 1)}
          disabled={!canGoForward}
          aria-label="Próximo mês"
        >
          <ChevronRight size={18} aria-hidden="true" />
        </button>
      </div>

      <div className="calendar__viewport">
        <AnimatePresence mode="popLayout" initial={false} custom={direction}>
          <motion.div
            key={viewMonth}
            className="calendar__months"
            style={{ '--calendar-months': months }}
            drag={swipe && !reduceMotion ? 'x' : false}
            dragConstraints={{ left: 0, right: 0 }}
            dragElastic={0.18}
            onDragEnd={handleDragEnd}
            {...slide}
          >
            {visibleMonths.map((month) => (
              <table
                key={month}
                className="calendar__grid"
                role="grid"
                aria-label={`${ariaLabel}, ${formatMonthLabel(month)}`}
                id={`${gridId}-${month}`}
              >
                <thead>
                  <tr>
                    {WEEKDAY_INITIALS.map((initial, index) => (
                      <th key={WEEKDAY_NAMES[index]} scope="col" abbr={WEEKDAY_NAMES[index]}>
                        <span aria-hidden="true">{initial}</span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {monthWeeks(month).map((week) => (
                    <tr key={week.find(Boolean)}>
                      {week.map((date, index) => {
                        if (!date) return <td key={`empty-${month}-${index}`} aria-hidden="true" />;
                        const day = getDay?.(date) ?? {};
                        const chosen = checkSelected(date);
                        const isToday = date === today;
                        const label = [
                          formatAccessibleDate(date),
                          isToday ? 'hoje' : null,
                          day.label,
                        ].filter(Boolean).join(' — ');
                        return (
                          <td key={date} role="gridcell" aria-selected={chosen}>
                            <button
                              type="button"
                              data-date={date}
                              className={[
                                'calendar__day',
                                day.status ? `calendar__day--${day.status}` : '',
                                chosen ? 'calendar__day--selected' : '',
                                isToday ? 'calendar__day--today' : '',
                              ].join(' ')}
                              tabIndex={date === tabbable ? 0 : -1}
                              aria-label={label}
                              aria-disabled={day.disabled || undefined}
                              aria-pressed={isSelected ? chosen : undefined}
                              onClick={(event) => {
                                setFocusDate(date);
                                if (!day.disabled) onSelect?.(date, event);
                              }}
                              onKeyDown={(event) => handleKeyDown(event, date)}
                              onPointerDown={onDayPointerDown
                                ? (event) => { if (!day.disabled) onDayPointerDown(date, event); }
                                : undefined}
                              onPointerEnter={onDayPointerEnter
                                ? (event) => { if (!day.disabled) onDayPointerEnter(date, event); }
                                : undefined}
                            >
                              {chosen && !isSelected && (
                                <motion.span
                                  layoutId={`${gridId}-selected`}
                                  className="calendar__selection"
                                  transition={reduceMotion ? { duration: 0 } : SPRING}
                                  aria-hidden="true"
                                />
                              )}
                              <span className="calendar__number">{Number(date.slice(8))}</span>
                              {day.badge && <span className="calendar__badge" aria-hidden="true">{day.badge}</span>}
                              {day.marker && (
                                <span className={`calendar__marker calendar__marker--${day.marker}`} aria-hidden="true" />
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </motion.div>
        </AnimatePresence>
      </div>
    </div>
  );
}
