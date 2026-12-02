'use client';

import { startTransition, useEffect, useId, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CalendarCheck2, CalendarOff, Clock3, RotateCcw, Sparkles, X } from 'lucide-react';
import AccountBar from '../../components/AccountBar/AccountBar.jsx';
import Calendar from '../../components/Calendar/Calendar.jsx';
import TimeInput from '../../components/TimeInput/TimeInput.jsx';
import useMediaQuery from '../../hooks/useMediaQuery.js';
import { setAgendaDays } from '../../lib/agendaActions.js';
import {
  dayInfo, formatDayLabel, formatSlot, formatSlots, lastDeclaredDate, toMinutes, windowFor,
} from '../../lib/availability.js';
import { STATUS_LABEL, addDaysIso, formatEventTimeRange } from '../../lib/bookingDisplay.js';
import { capitalize, datesBetween } from '../../lib/calendarDates.js';
import { isTimeOfDay } from '../../lib/timeOfDay.js';
import '../../components/Calendar/Calendar.css';
import './ArtistAgenda.css';

const WEEKDAY_SHORT = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const SPRING = { type: 'spring', stiffness: 260, damping: 26 };

const MODES = [
  { value: 'routine', label: 'Seguir rotina', icon: RotateCcw, hint: 'O dia volta a seguir seu horário semanal.' },
  { value: 'custom', label: 'Horário especial', icon: Clock3, hint: 'Vale só para os dias selecionados, inclusive dias fora da rotina.' },
  { value: 'off', label: 'Folga', icon: CalendarOff, hint: 'Ninguém consegue pedir proposta para esses dias.' },
];

const MODE_DONE = {
  routine: (count) => (count === 1 ? 'O dia voltou à rotina.' : `${count} dias voltaram à rotina.`),
  custom: (count) => (count === 1 ? 'Horário especial salvo.' : `Horário especial salvo em ${count} dias.`),
  off: (count) => (count === 1 ? 'Folga marcada.' : `${count} dias marcados como folga.`),
};

/* "21:00" a "03:00" -> "21h às 3h do dia seguinte". */
function formatTimes(open, close) {
  const start = toMinutes(open);
  const end = toMinutes(close);
  return formatSlot([start, end <= start ? end + 1440 : end]);
}

/* Excecao atual de um dia, no formato da action (para desfazer). */
function exceptionToMode(exception) {
  if (!exception) return { mode: 'routine' };
  if (exception.off) return { mode: 'off' };
  return { mode: 'custom', opens: exception.open, closes: exception.close };
}

function applyLocally(exceptions, dates, change) {
  const next = { ...exceptions };
  for (const date of dates) {
    if (change.mode === 'routine') delete next[date];
    else if (change.mode === 'off') next[date] = { off: true };
    else next[date] = { open: change.opens, close: change.closes };
  }
  return next;
}

function toFormData(dates, change) {
  const formData = new FormData();
  formData.set('mode', change.mode);
  dates.forEach((date) => formData.append('dates', date));
  if (change.mode === 'custom') {
    formData.set('opens', change.opens);
    formData.set('closes', change.closes);
  }
  return formData;
}

export default function ArtistAgenda({ artist, agenda: serverAgenda, weekly, bookings, today }) {
  const router = useRouter();
  const reduceMotion = useReducedMotion();
  const wide = useMediaQuery('(min-width: 1100px)');
  const stacked = useMediaQuery('(max-width: 1000px)');
  const sideRef = useRef(null);
  const opensId = useId();
  const closesId = useId();

  // Excecoes locais: a tela atualiza na hora e o servidor confirma depois.
  const [exceptions, setExceptions] = useState(serverAgenda.exceptions);
  useEffect(() => setExceptions(serverAgenda.exceptions), [serverAgenda.exceptions]);
  const agenda = useMemo(() => ({ ...serverAgenda, exceptions, declared: serverAgenda.declared || Object.keys(exceptions).length > 0 }), [serverAgenda, exceptions]);

  const [selection, setSelection] = useState([]);
  const [mode, setMode] = useState('off');
  const [opens, setOpens] = useState('20:00');
  const [closes, setCloses] = useState('02:00');
  const [formError, setFormError] = useState(null);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  const anchor = useRef(null);
  const drag = useRef(null);
  const suppressClick = useRef(false);

  const byDate = useMemo(() => {
    const map = {};
    for (const booking of bookings) (map[booking.date] ??= []).push(booking);
    return map;
  }, [bookings]);

  const shows = bookings.filter((booking) => booking.status !== 'pending' && booking.date >= today);
  const pending = bookings.filter((booking) => booking.status === 'pending' && booking.date >= today);
  const lastDeclared = lastDeclaredDate(agenda);
  const routineDays = weekly.filter((day) => day.available);

  useEffect(() => {
    function endDrag() {
      if (drag.current?.moved) suppressClick.current = true;
      drag.current = null;
    }
    window.addEventListener('pointerup', endDrag);
    return () => window.removeEventListener('pointerup', endDrag);
  }, []);

  // Empilhado (celular), o editor fica abaixo do calendario: leva a pessoa ate ele.
  const hasSelection = selection.length > 0;
  useEffect(() => {
    if (!hasSelection || !stacked) return;
    sideRef.current?.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }, [hasSelection, stacked, reduceMotion]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(null), toast.warning ? 9000 : 6000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  function getDay(date) {
    if (date < today) return { status: 'past', disabled: true, label: 'Data passada' };
    const exception = exceptions[date];
    const dayBookings = byDate[date] ?? [];
    const hasShow = dayBookings.some((booking) => booking.status !== 'pending');
    const marker = hasShow ? 'show' : dayBookings.length ? 'demand' : null;
    const showLabel = hasShow ? 'show marcado' : dayBookings.length ? `${dayBookings.length} proposta(s) aguardando` : null;
    const extra = showLabel ? `, ${showLabel}` : '';
    if (exception?.off) return { status: 'dayoff', marker, label: `Folga${extra}` };
    const info = dayInfo(date, agenda);
    if (exception) {
      return { status: 'special', marker, label: `Horário especial: ${formatTimes(exception.open, exception.close)}${extra}` };
    }
    if (info.status === 'off') return { status: 'off', marker, label: `Fora da rotina${extra}` };
    return {
      status: info.status,
      marker,
      label: `${info.status === 'booked' ? 'Agenda cheia' : `Livre: ${formatSlots(info.free)}`}${extra}`,
    };
  }

  function select(date, event) {
    if (suppressClick.current) {
      suppressClick.current = false;
      return;
    }
    setFormError(null);
    if (event?.shiftKey && anchor.current) {
      setSelection(datesBetween(anchor.current, date).filter((item) => item >= today));
      return;
    }
    if (event?.metaKey || event?.ctrlKey) {
      setSelection((current) => (current.includes(date)
        ? current.filter((item) => item !== date)
        : [...current, date].sort()));
      anchor.current = date;
      return;
    }
    anchor.current = date;
    setSelection((current) => (current.length === 1 && current[0] === date ? [] : [date]));
    // Um dia so: o painel ja sugere a acao que faz sentido para ele.
    const exception = exceptions[date];
    if (exception && !exception.off) {
      setMode('custom');
      setOpens(exception.open);
      setCloses(exception.close);
    } else if (exception?.off) setMode('routine');
    else setMode(windowFor(date, agenda) ? 'off' : 'custom');
  }

  function dragStart(date, event) {
    if (event.pointerType !== 'mouse' || event.button !== 0 || event.shiftKey || event.metaKey || event.ctrlKey) return;
    drag.current = { anchor: date, moved: false };
  }

  function dragOver(date) {
    if (!drag.current || date === drag.current.anchor) return;
    drag.current.moved = true;
    anchor.current = drag.current.anchor;
    setSelection(datesBetween(drag.current.anchor, date).filter((item) => item >= today));
  }

  async function save(dates, change, { undoable = true } = {}) {
    const previous = exceptions;
    setExceptions(applyLocally(previous, dates, change));
    setSaving(true);
    const result = await setAgendaDays(null, toFormData(dates, change));
    setSaving(false);
    if (!result?.ok) {
      setExceptions(previous);
      setFormError(result?.error ?? 'Não foi possível salvar a agenda.');
      return false;
    }
    setToast({
      id: Date.now(),
      message: MODE_DONE[change.mode](dates.length),
      warning: result.warning ?? null,
      undo: undoable ? { dates, previous } : null,
    });
    startTransition(() => router.refresh());
    return true;
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (!selection.length) return;
    if (mode === 'custom') {
      if (!isTimeOfDay(opens) || !isTimeOfDay(closes)) {
        setFormError('Informe o horário de início e de fim, entre 00:00 e 23:59.');
        return;
      }
      if (opens === closes) {
        setFormError('O início e o fim não podem ser o mesmo horário.');
        return;
      }
    }
    const ok = await save(selection, { mode, opens, closes });
    if (ok) setSelection([]);
  }

  /* Desfazer: devolve cada dia ao estado anterior, agrupando por estado. */
  async function undo() {
    const { dates, previous } = toast.undo;
    setToast(null);
    const groups = new Map();
    for (const date of dates) {
      const change = exceptionToMode(previous[date]);
      const key = JSON.stringify(change);
      if (!groups.has(key)) groups.set(key, { change, dates: [] });
      groups.get(key).dates.push(date);
    }
    for (const group of groups.values()) {
      // eslint-disable-next-line no-await-in-loop
      if (!(await save(group.dates, group.change, { undoable: false }))) return;
    }
    setToast({ id: Date.now(), message: 'Alteração desfeita.' });
  }

  const single = selection.length === 1 ? selection[0] : null;
  const singleBookings = single ? byDate[single] ?? [] : [];
  const singleRoutine = single ? weekly.find((day) => day.weekday === new Date(`${single}T12:00:00Z`).getUTCDay()) : null;
  const activeMode = MODES.find((item) => item.value === mode);
  const nightEnd = mode === 'custom' && isTimeOfDay(opens) && isTimeOfDay(closes) && closes < opens;

  const panelMotion = reduceMotion
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : { initial: { opacity: 0, y: 12 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: -8 }, transition: SPRING };

  return (
    <div className="agenda-page">
      <AccountBar isArtist publicProfileSlug={artist.isPublished ? artist.slug : null} />

      <main className="agenda-main page-container" style={artist.color ? { '--artist-color': artist.color } : undefined}>
        <header className="agenda-header">
          <div>
            <p className="eyebrow">Agenda</p>
            <h1>Sua agenda</h1>
            <p className="agenda-header__lead">
              Marque folgas e horários especiais. Quem procura artista por data vê só os seus horários
              livres — nunca os shows que você já marcou.
            </p>
          </div>
          <ul className="agenda-stats" aria-label="Resumo da agenda">
            <li><strong>{shows.length}</strong><span>{shows.length === 1 ? 'show marcado' : 'shows marcados'}</span></li>
            <li><strong>{pending.length}</strong><span>{pending.length === 1 ? 'proposta aguardando' : 'propostas aguardando'}</span></li>
            <li>
              <strong>{lastDeclared ? capitalize(formatDayLabel(lastDeclared, { month: 'short' })) : '—'}</strong>
              <span>última data marcada</span>
            </li>
          </ul>
        </header>

        {!agenda.declared && (
          <section className="agenda-empty" aria-labelledby="agenda-empty-title">
            <Sparkles size={22} aria-hidden="true" />
            <div>
              <strong id="agenda-empty-title">Sua agenda ainda está vazia</strong>
              <p>
                Na busca por data, quem tem agenda aparece primeiro. Comece pela rotina semanal
                (os dias e horários em que costuma tocar) e ajuste as exceções aqui.
              </p>
            </div>
            <Link href="/painel/perfil#atendimento" className="agenda-empty__action">Definir rotina</Link>
          </section>
        )}

        <div className="agenda-layout">
          <section className="agenda-calendar" aria-label="Calendário da agenda">
            <div className="agenda-calendar__toolbar">
              <p>
                <strong>Clique</strong> num dia para editar. <strong>Arraste</strong> ou use{' '}
                <kbd>Shift</kbd> para um intervalo, <kbd>Ctrl</kbd> para vários.
              </p>
              {selection.length > 0 && (
                <button type="button" className="agenda-link-button" onClick={() => setSelection([])}>
                  Limpar seleção
                </button>
              )}
            </div>
            <Calendar
              today={today}
              months={wide ? 2 : 1}
              isSelected={(date) => selection.includes(date)}
              onSelect={select}
              getDay={getDay}
              minMonth={today.slice(0, 7)}
              maxMonth={addDaysIso(today, 365).slice(0, 7)}
              swipe={!wide}
              ariaLabel="Agenda"
              onDayPointerDown={dragStart}
              onDayPointerEnter={dragOver}
            />
            <ul className="calendar-legend agenda-legend">
              <li><span className="calendar-legend__swatch calendar-legend__swatch--available" />Livre pela rotina</li>
              <li><span className="calendar-legend__swatch calendar-legend__swatch--special" />Horário especial</li>
              <li><span className="calendar-legend__swatch calendar-legend__swatch--partial" />Show + horário livre</li>
              <li><span className="calendar-legend__swatch calendar-legend__swatch--booked" />Agenda cheia</li>
              <li><span className="calendar-legend__swatch calendar-legend__swatch--dayoff" />Folga</li>
              <li><span className="calendar-legend__swatch calendar-legend__swatch--show" />Show marcado</li>
              <li><span className="calendar-legend__swatch calendar-legend__swatch--demand" />Proposta aguardando</li>
            </ul>
          </section>

          <aside className="agenda-side" ref={sideRef}>
            <AnimatePresence mode="wait" initial={false}>
              {selection.length === 0 ? (
                <motion.div key="overview" className="agenda-card" {...panelMotion}>
                  <h2><CalendarCheck2 size={18} aria-hidden="true" /> Rotina semanal</h2>
                  {routineDays.length ? (
                    <ul className="agenda-routine">
                      {weekly.map((day) => (
                        <li key={day.weekday} className={day.available ? '' : 'agenda-routine__off'}>
                          <span>{WEEKDAY_SHORT[day.weekday]}</span>
                          <b>{day.available ? formatTimes(day.open, day.close) : 'Sem shows'}</b>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="agenda-muted">Você ainda não definiu os dias e horários em que se apresenta.</p>
                  )}
                  <Link href="/painel/perfil#atendimento" className="agenda-link">Editar rotina em Meu perfil →</Link>

                  <h2 className="agenda-card__spaced">Próximos compromissos</h2>
                  {shows.length + pending.length === 0 && <p className="agenda-muted">Nenhum show nem proposta por enquanto.</p>}
                  <ul className="agenda-upcoming">
                    {[...shows, ...pending].sort((a, b) => a.date.localeCompare(b.date)).slice(0, 6).map((booking) => (
                      <li key={booking.id}>
                        <button type="button" onClick={(event) => select(booking.date, event)}>
                          <span className={`agenda-upcoming__dot agenda-upcoming__dot--${booking.status === 'pending' ? 'demand' : 'show'}`} aria-hidden="true" />
                          <span>
                            <strong>{capitalize(formatDayLabel(booking.date))}</strong>
                            <small>
                              {[booking.eventType, formatEventTimeRange(booking.time, booking.durationMinutes), STATUS_LABEL.artist[booking.status]]
                                .filter(Boolean).join(' · ')}
                            </small>
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                  {pending.length > 0 && <Link href="/painel#propostas" className="agenda-link">Responder propostas →</Link>}
                </motion.div>
              ) : (
                <motion.form key="editor" className="agenda-card" onSubmit={handleSubmit} {...panelMotion}>
                  <div className="agenda-card__head">
                    <h2>
                      {single
                        ? capitalize(formatDayLabel(single, { weekday: 'long' }))
                        : `${selection.length} dias selecionados`}
                    </h2>
                    <button type="button" className="agenda-icon-button" onClick={() => setSelection([])} aria-label="Fechar edição">
                      <X size={16} aria-hidden="true" />
                    </button>
                  </div>

                  {single && (
                    <div className="agenda-day-facts">
                      <p>
                        <span>Rotina</span>
                        <b>
                          {singleRoutine?.available
                            ? formatTimes(singleRoutine.open, singleRoutine.close)
                            : 'Sem shows neste dia da semana'}
                        </b>
                      </p>
                      {exceptions[single] && (
                        <p>
                          <span>Neste dia</span>
                          <b>{exceptions[single].off ? 'Folga' : `Horário especial, ${formatTimes(exceptions[single].open, exceptions[single].close)}`}</b>
                        </p>
                      )}
                      {singleBookings.map((booking) => (
                        <p key={booking.id} className="agenda-day-facts__booking">
                          <span>{booking.status === 'pending' ? 'Proposta' : 'Show'}</span>
                          <b>
                            {[booking.eventType, formatEventTimeRange(booking.time, booking.durationMinutes), booking.clientName]
                              .filter(Boolean).join(' · ')}
                          </b>
                        </p>
                      ))}
                    </div>
                  )}

                  <fieldset className="agenda-modes">
                    <legend>O que fazer {single ? 'neste dia' : 'nesses dias'}</legend>
                    {MODES.map((item) => {
                      const Icon = item.icon;
                      const checked = mode === item.value;
                      return (
                        <label key={item.value} className={`agenda-mode${checked ? ' agenda-mode--active' : ''}`}>
                          <input type="radio" name="mode" value={item.value} checked={checked} onChange={() => { setMode(item.value); setFormError(null); }} />
                          {checked && (
                            <motion.span
                              layoutId="agenda-mode-pill"
                              className="agenda-mode__pill"
                              transition={reduceMotion ? { duration: 0 } : SPRING}
                              aria-hidden="true"
                            />
                          )}
                          <Icon size={16} aria-hidden="true" />
                          <span>{item.label}</span>
                        </label>
                      );
                    })}
                  </fieldset>
                  <p className="agenda-muted">{activeMode.hint}</p>

                  <AnimatePresence initial={false}>
                    {mode === 'custom' && (
                      <motion.div
                        key="times"
                        className="agenda-times"
                        initial={reduceMotion ? false : { height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={reduceMotion ? { opacity: 0 } : { height: 0, opacity: 0 }}
                        transition={reduceMotion ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      >
                        <div className="agenda-times__grid">
                          <label htmlFor={opensId}>
                            <span>Começa</span>
                            <TimeInput id={opensId} value={opens} onChange={(event) => setOpens(event.target.value)} />
                          </label>
                          <label htmlFor={closesId}>
                            <span>Termina</span>
                            <TimeInput id={closesId} value={closes} onChange={(event) => setCloses(event.target.value)} />
                          </label>
                        </div>
                        {nightEnd && <p className="agenda-muted">Termina na madrugada do dia seguinte.</p>}
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {formError && <p className="agenda-error" role="alert">{formError}</p>}

                  <button type="submit" className="agenda-save" disabled={saving}>
                    {saving ? 'Salvando…' : single ? 'Salvar dia' : `Aplicar em ${selection.length} dias`}
                  </button>
                </motion.form>
              )}
            </AnimatePresence>
          </aside>
        </div>
      </main>

      <div className="agenda-toast-region" aria-live="polite">
        <AnimatePresence>
          {toast && (
            <motion.div
              key={toast.id}
              className="agenda-toast"
              initial={reduceMotion ? false : { opacity: 0, y: 24, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16, scale: 0.98 }}
              transition={reduceMotion ? { duration: 0 } : SPRING}
            >
              <div>
                <strong>{toast.message}</strong>
                {toast.warning && <p>{toast.warning}</p>}
              </div>
              {toast.undo && <button type="button" onClick={undo}>Desfazer</button>}
              <button type="button" className="agenda-toast__close" onClick={() => setToast(null)} aria-label="Fechar aviso">
                <X size={14} aria-hidden="true" />
              </button>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
