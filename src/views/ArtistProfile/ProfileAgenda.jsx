'use client';

import { useMemo } from 'react';
import Link from 'next/link';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ArrowRight, CalendarX2, Clock3, Sparkles } from 'lucide-react';
import Calendar from '../../components/Calendar/Calendar.jsx';
import {
  AGENDA_HORIZON_DAYS, DAY_STATUS_LABEL, formatDayLabel, formatSlot, isOpenStatus, nextOpenDates,
  publicDayState,
} from '../../lib/availability.js';
import { addDaysIso, applySameDaySurcharge, formatMoney } from '../../lib/bookingDisplay.js';
import { addMonths, capitalize, monthOf } from '../../lib/calendarDates.js';
import './ProfileAgenda.css';

const SPRING = { type: 'spring', stiffness: 260, damping: 26 };

/* "Pedir proposta para sáb, 12/12" */
function shortDate(iso) {
  return `${formatDayLabel(iso, { month: undefined }).split(',')[0]}, ${iso.slice(8)}/${iso.slice(5, 7)}`;
}

/*
 * Agenda do perfil publico: calendario com os dias livres e, para o dia
 * escolhido, as faixas de horario e o atalho para a proposta com a data.
 *
 * O perfil e estatico (ISR): o calendario so aparece depois de montar, quando
 * `now` existe. Antes disso fica um espaco reservado do mesmo tamanho, e o
 * HTML do servidor leva o titulo e a rotina semanal (bom para o buscador).
 */
export default function ProfileAgenda({ artist, now, selected, onSelect }) {
  const reduceMotion = useReducedMotion();
  const { agenda } = artist;

  const getDay = useMemo(
    () => (date) => publicDayState(date, agenda, now),
    [agenda, now],
  );

  const info = selected && now ? publicDayState(selected, agenda, now) : null;
  const isToday = Boolean(now && selected === now.today);
  const open = info && isOpenStatus(info.status);
  const alternative = info && !open && now
    ? nextOpenDates(agenda, { today: selected > now.today ? selected : now.today, minutes: selected > now.today ? 0 : now.minutes }, 1)[0]
    : null;
  const routineDays = artist.weeklyHours.filter((day) => day.available);

  const panelMotion = reduceMotion
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -6 }, transition: SPRING };

  return (
    <section className="profile-section profile-agenda" id="agenda" aria-labelledby="profile-agenda-title">
      <div className="profile-agenda__heading">
        <div>
          <h2 id="profile-agenda-title">Agenda</h2>
          <p>Escolha um dia para ver os horários livres e pedir proposta já com a data.</p>
        </div>
        {routineDays.length > 0 && (
          <ul className="profile-agenda__routine" aria-label="Dias de show na semana">
            {routineDays.map((day) => (
              <li key={day.day}><b>{day.day.slice(0, 3)}</b> {day.hours.replace(' do dia seguinte', '')}</li>
            ))}
          </ul>
        )}
      </div>

      <div className="profile-agenda__body">
        <div className="profile-agenda__calendar">
          {now ? (
            <Calendar
              today={now.today}
              selected={selected}
              onSelect={onSelect}
              getDay={getDay}
              months={1}
              initialMonth={selected ? monthOf(selected) : undefined}
              minMonth={monthOf(now.today)}
              maxMonth={addMonths(monthOf(now.today), 12)}
              swipe
              ariaLabel={`Agenda de ${artist.name}`}
            />
          ) : (
            <div className="profile-agenda__placeholder" aria-hidden="true" />
          )}
          <ul className="calendar-legend">
            <li><span className="calendar-legend__swatch calendar-legend__swatch--available" />Livre</li>
            <li><span className="calendar-legend__swatch calendar-legend__swatch--partial" />Parcialmente livre</li>
            <li><span className="calendar-legend__swatch calendar-legend__swatch--booked" />Agenda cheia</li>
            <li><span className="calendar-legend__swatch calendar-legend__swatch--off" />Sem shows</li>
          </ul>
        </div>

        <div className="profile-agenda__detail" aria-live="polite">
          <AnimatePresence mode="wait" initial={false}>
            {!info ? (
              <motion.div key="empty" className="profile-agenda__card profile-agenda__card--empty" {...panelMotion}>
                <Sparkles size={22} aria-hidden="true" />
                <strong>Para quando é o seu evento?</strong>
                <p>
                  Dias marcados estão livres. Só os horários livres aparecem aqui — os
                  shows que o artista já fechou ficam em sigilo.
                </p>
                {now && nextOpenDates(agenda, now, 1)[0] && (
                  <button type="button" className="profile-agenda__suggest" onClick={() => onSelect(nextOpenDates(agenda, now, 1)[0].date)}>
                    Ver a próxima data livre <ArrowRight size={15} aria-hidden="true" />
                  </button>
                )}
              </motion.div>
            ) : (
              <motion.div key={selected} className={`profile-agenda__card profile-agenda__card--${info.status}`} {...panelMotion}>
                <span className={`profile-agenda__status profile-agenda__status--${info.status}`}>
                  {isToday && open ? 'Hoje · +10%' : (info.label?.split(':')[0] ?? DAY_STATUS_LABEL[info.status])}
                </span>
                <h3>{capitalize(formatDayLabel(selected, { weekday: 'long' }))}</h3>

                {open && (
                  <>
                    <ul className="profile-agenda__slots">
                      {info.free.map((slot) => (
                        <li key={slot.join('-')}><Clock3 size={15} aria-hidden="true" /> Livre das {formatSlot(slot)}</li>
                      ))}
                    </ul>
                    {info.status === 'partial' && (
                      <p className="profile-agenda__note">Parte do dia já está reservada; os horários acima continuam livres.</p>
                    )}
                    {isToday && (
                      <p className="profile-agenda__note profile-agenda__note--today">
                        Proposta para hoje tem acréscimo de 10%
                        {artist.price != null && <> — a partir de <b>{formatMoney(applySameDaySurcharge(artist.price))}</b></>}.
                        O show precisa começar daqui a pelo menos 3 horas.
                      </p>
                    )}
                    <Link className="profile-agenda__cta" href={`/reservar/${artist.slug}?data=${selected}`}>
                      Pedir proposta para {isToday ? 'hoje' : shortDate(selected)}
                      <ArrowRight size={17} aria-hidden="true" />
                    </Link>
                  </>
                )}

                {!open && (
                  <>
                    <p className="profile-agenda__note">
                      <CalendarX2 size={15} aria-hidden="true" />{' '}
                      {{
                        booked: 'O artista já tem compromisso neste dia.',
                        late: 'Para hoje, já não há horário livre com 3 horas de antecedência.',
                        off: artist.agenda.exceptions?.[selected]?.off
                          ? 'O artista não está disponível neste dia.'
                          : 'Este dia está fora dos dias de show do artista. Você ainda pode enviar uma proposta — ele decide.',
                        past: 'Esta data já passou.',
                        unknown: 'O artista não informou a agenda deste dia.',
                      }[info.status]}
                    </p>
                    {info.status === 'off' && !artist.agenda.exceptions?.[selected]?.off && (
                      <Link className="profile-agenda__cta profile-agenda__cta--ghost" href={`/reservar/${artist.slug}?data=${selected}`}>
                        Pedir proposta mesmo assim <ArrowRight size={17} aria-hidden="true" />
                      </Link>
                    )}
                    {alternative && alternative.date !== selected && (
                      <button type="button" className="profile-agenda__suggest" onClick={() => onSelect(alternative.date)}>
                        Próxima data livre: {formatDayLabel(alternative.date)} <ArrowRight size={15} aria-hidden="true" />
                      </button>
                    )}
                  </>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}

/* Dentro do horizonte da agenda (a URL pode trazer qualquer coisa). */
export function isAgendaDate(value, today) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? '')
    && value >= today
    && value <= addDaysIso(today, AGENDA_HORIZON_DAYS);
}
