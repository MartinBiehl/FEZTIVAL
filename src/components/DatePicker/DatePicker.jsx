'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { CalendarDays, X } from 'lucide-react';
import Calendar from '../Calendar/Calendar.jsx';
import useMediaQuery from '../../hooks/useMediaQuery.js';
import useModalDialog from '../../hooks/useModalDialog.js';
import { addDaysIso } from '../../lib/bookingDisplay.js';
import { formatRelativeDay } from '../../lib/availability.js';
import { addMonths, capitalize, monthOf, nextWeekday } from '../../lib/calendarDates.js';
import './DatePicker.css';

const POPOVER_WIDTH = 344;
const GUTTER = 16;

/*
 * Campo de data que abre o Calendar: popover no desktop, folha de baixo no
 * celular. Controlado: value e "AAAA-MM-DD" ou ''. Com `name`, entrega o valor
 * num input escondido, para formularios que leem o FormData.
 *
 * getDay(date) segue o contrato do Calendar; dia com disabled nao e escolhido.
 * Os atalhos (Hoje, Amanha, Sabado) so aparecem depois de montar, quando o
 * "hoje" do navegador ja e conhecido (`today`).
 */
export default function DatePicker({
  value,
  onChange,
  today,
  getDay,
  name,
  id,
  label = 'Data',
  placeholder = 'Escolha a data',
  hint,
  quickPicks = true,
  sameDayBadge = true,
  clearable = false,
  invalid = false,
  describedBy,
  variant = 'field',
  maxMonths = 12,
  footer,
  onOpenChange,
  accentColor,
}) {
  const fallbackId = useId();
  const triggerId = id ?? fallbackId;
  const panelId = `${triggerId}-panel`;
  const [open, setOpenState] = useState(false);
  const [position, setPosition] = useState(null);
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const isSheet = useMediaQuery('(max-width: 640px)');
  const reduceMotion = useReducedMotion();
  // O portal so existe no navegador; no primeiro render (hidratacao) ainda nao.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const setOpen = useCallback((next) => {
    setOpenState(next);
    onOpenChange?.(next);
  }, [onOpenChange]);
  const close = useCallback(() => setOpen(false), [setOpen]);

  // Folha no celular: trava o scroll, prende o foco e fecha no Esc.
  const { dialogRef } = useModalDialog({ isOpen: open && isSheet, onClose: close, returnFocusRef: triggerRef });

  const place = useCallback(() => {
    const rect = triggerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const width = Math.min(POPOVER_WIDTH, window.innerWidth - GUTTER * 2);
    const left = Math.min(Math.max(rect.left, GUTTER), window.innerWidth - width - GUTTER);
    const below = rect.bottom + 10;
    const fitsBelow = below + 470 < window.innerHeight || rect.top < 480;
    setPosition({
      width,
      left,
      top: fitsBelow ? below : undefined,
      bottom: fitsBelow ? undefined : window.innerHeight - rect.top + 10,
      origin: `${rect.left + rect.width / 2 - left}px ${fitsBelow ? 'top' : 'bottom'}`,
    });
  }, []);

  useLayoutEffect(() => {
    if (!open || isSheet) return undefined;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, isSheet, place]);

  // Popover: fecha no Esc e no clique fora (a folha usa useModalDialog).
  useEffect(() => {
    if (!open || isSheet) return undefined;
    function onPointerDown(event) {
      if (panelRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return;
      close();
    }
    function onKeyDown(event) {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      close();
      triggerRef.current?.focus();
    }
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, isSheet, close]);

  function choose(date) {
    onChange?.(date);
    setOpen(false);
    triggerRef.current?.focus();
  }

  const quick = today && quickPicks
    ? [
      { date: today, label: 'Hoje', badge: sameDayBadge ? '+10%' : null },
      { date: addDaysIso(today, 1), label: 'Amanhã' },
      { date: nextWeekday(addDaysIso(today, 1), 6), label: 'Sábado' },
    ].map((item) => ({ ...item, disabled: getDay?.(item.date)?.disabled }))
    : [];

  const display = value ? capitalize(formatRelativeDay(value, today, { weekday: 'short', month: 'short' })) : null;
  const minMonth = today ? monthOf(today) : undefined;
  const maxMonth = today ? addMonths(monthOf(today), maxMonths) : undefined;

  const panel = (
    <>
      <div className="date-picker__head">
        <strong>{label}</strong>
        {isSheet && (
          <button type="button" className="date-picker__close" onClick={close} aria-label="Fechar">
            <X size={18} aria-hidden="true" />
          </button>
        )}
      </div>
      {quick.length > 0 && (
        <div className="date-picker__quick" role="group" aria-label="Atalhos de data">
          {quick.map((item) => (
            <button
              key={item.label}
              type="button"
              className={`date-picker__chip${value === item.date ? ' date-picker__chip--active' : ''}`}
              onClick={() => choose(item.date)}
              disabled={item.disabled}
              aria-pressed={value === item.date}
            >
              {item.label}
              {item.badge && <span className="date-picker__chip-badge">{item.badge}</span>}
            </button>
          ))}
        </div>
      )}
      <Calendar
        today={today}
        selected={value || null}
        onSelect={choose}
        getDay={getDay}
        minMonth={minMonth}
        maxMonth={maxMonth}
        ariaLabel={label}
        autoFocus
      />
      {hint && <p className="date-picker__hint">{hint}</p>}
      {footer}
    </>
  );

  const motionProps = reduceMotion
    ? { initial: false, animate: { opacity: 1 }, exit: { opacity: 0 }, transition: { duration: 0 } }
    : null;

  return (
    <div className={`date-picker date-picker--${variant}${clearable && value ? ' date-picker--clearable' : ''}`}>
      {name && <input type="hidden" name={name} value={value ?? ''} />}
      <button
        ref={triggerRef}
        id={triggerId}
        type="button"
        className={`date-picker__trigger${invalid ? ' date-picker__trigger--invalid' : ''}${value ? ' date-picker__trigger--filled' : ''}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-invalid={invalid || undefined}
        aria-describedby={describedBy}
        onClick={() => setOpen(!open)}
      >
        <CalendarDays size={18} aria-hidden="true" />
        <span className={display ? 'date-picker__value' : 'date-picker__placeholder'}>
          {display ?? placeholder}
        </span>
        {value === today && today && sameDayBadge && <span className="date-picker__today">+10%</span>}
      </button>
      {clearable && value && (
        <button type="button" className="date-picker__clear" onClick={() => onChange?.('')} aria-label="Limpar data">
          <X size={14} aria-hidden="true" />
        </button>
      )}

      {mounted && createPortal(
        <AnimatePresence>
          {open && isSheet && (
            <motion.div
              key="backdrop"
              className="date-picker__backdrop"
              onClick={close}
              {...(motionProps ?? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } })}
            />
          )}
          {open && isSheet && (
            <motion.div
              key="sheet"
              ref={dialogRef}
              id={panelId}
              className="date-picker__sheet"
              style={accentColor ? { '--artist-color': accentColor } : undefined}
              role="dialog"
              aria-modal="true"
              aria-label={label}
              tabIndex={-1}
              {...(motionProps ?? {
                initial: { y: '100%' },
                animate: { y: 0 },
                exit: { y: '100%' },
                transition: { type: 'spring', stiffness: 320, damping: 34 },
              })}
            >
              <span className="date-picker__grabber" aria-hidden="true" />
              {panel}
            </motion.div>
          )}
          {open && !isSheet && position && (
            <motion.div
              key="popover"
              ref={panelRef}
              id={panelId}
              className="date-picker__popover"
              role="dialog"
              aria-label={label}
              style={{
                '--artist-color': accentColor || undefined,
                width: position.width,
                left: position.left,
                top: position.top,
                bottom: position.bottom,
                transformOrigin: position.origin,
              }}
              {...(motionProps ?? {
                initial: { opacity: 0, scale: 0.96, y: -6 },
                animate: { opacity: 1, scale: 1, y: 0 },
                exit: { opacity: 0, scale: 0.97, y: -4 },
                transition: { type: 'spring', stiffness: 420, damping: 32 },
              })}
            >
              {panel}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
