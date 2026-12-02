'use client';

import { useId, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Search } from 'lucide-react';
import DatePicker from '../../components/DatePicker/DatePicker.jsx';
import TimeInput from '../../components/TimeInput/TimeInput.jsx';
import { completeTime, isTimeOfDay } from '../../lib/timeOfDay.js';

const SPRING = { type: 'spring', stiffness: 380, damping: 32 };

/*
 * Busca em destaque do hero, no estilo de reserva de hospedagem:
 * O que · Quando · Horario · Onde. Os campos sao um rascunho: a grade so
 * muda ao clicar em "Buscar" (ou Enter), que tambem leva aos resultados.
 * Com mudanca pendente (dirty), o botao chama atencao.
 *
 * O segmento em foco ganha uma pilula clara que desliza entre eles (layoutId).
 * No celular os segmentos empilham num cartao (Explore.css).
 */
export default function ExploreSearchBar({
  search, onSearch, date, onDate, hour, onHour, city, cities, onCity, today, getDay, onSubmit, hourKey,
  dirty = false,
}) {
  const reduceMotion = useReducedMotion();
  const [active, setActive] = useState(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const ids = { what: useId(), when: useId(), hour: useId(), where: useId() };
  const current = pickerOpen ? 'when' : active;

  function segmentProps(name) {
    return {
      className: `explore-search__segment explore-search__segment--${name}${current === name ? ' is-active' : ''}`,
      onFocus: () => setActive(name),
      onBlur: (event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setActive((value) => (value === name ? null : value));
      },
    };
  }

  function highlight(name) {
    if (current !== name) return null;
    return (
      <motion.span
        layoutId="explore-search-active"
        className="explore-search__highlight"
        transition={reduceMotion ? { duration: 0 } : SPRING}
        aria-hidden="true"
      />
    );
  }

  return (
    <form
      className={`explore-search${current ? ' is-focused' : ''}`}
      role="search"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <div {...segmentProps('what')}>
        {highlight('what')}
        <label htmlFor={ids.what}>O quê</label>
        <input
          id={ids.what}
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          type="search"
          enterKeyHint="search"
          placeholder="Artista, gênero ou estilo"
        />
      </div>

      <div {...segmentProps('when')}>
        {highlight('when')}
        <label htmlFor={ids.when}>Quando</label>
        <DatePicker
          id={ids.when}
          variant="segment"
          value={date}
          onChange={onDate}
          today={today}
          getDay={getDay}
          label="Data do evento"
          placeholder="Escolha a data"
          clearable
          onOpenChange={setPickerOpen}
          hint="Mostramos só quem está livre no dia. Para hoje, o valor tem +10%."
        />
      </div>

      <div {...segmentProps('hour')}>
        {highlight('hour')}
        <label htmlFor={ids.hour}>Horário</label>
        <TimeInput
          key={hourKey}
          id={ids.hour}
          defaultValue={hour}
          placeholder="Qualquer"
          validate={false}
          onChange={(event) => {
            const value = event.target.value;
            if (!value) onHour('');
            else if (isTimeOfDay(completeTime(value)) && value.length >= 4) onHour(completeTime(value));
          }}
        />
      </div>

      <div {...segmentProps('where')}>
        {highlight('where')}
        <label htmlFor={ids.where}>Onde</label>
        <select id={ids.where} value={city} onChange={(event) => onCity(event.target.value)}>
          <option value="">Qualquer cidade</option>
          {cities.map((item) => <option key={item} value={item}>{item}</option>)}
        </select>
      </div>

      <motion.button
        type="submit"
        className={`explore-search__submit${dirty ? ' has-changes' : ''}`}
        animate={dirty && !reduceMotion ? { scale: [1, 1.06, 1] } : { scale: 1 }}
        whileHover={reduceMotion ? undefined : { scale: 1.04 }}
        whileTap={reduceMotion ? undefined : { scale: 0.95 }}
        transition={dirty && !reduceMotion ? { duration: 0.45, ease: 'easeOut' } : SPRING}
      >
        <Search size={20} strokeWidth={2.4} aria-hidden="true" />
        <span>Buscar</span>
        <AnimatePresence>
          {dirty && (
            <motion.span
              key="dot"
              className="explore-search__pending"
              initial={reduceMotion ? false : { scale: 0 }}
              animate={{ scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { scale: 0 }}
              transition={SPRING}
              aria-hidden="true"
            />
          )}
        </AnimatePresence>
        {dirty && <span className="sr-only"> (há mudanças para aplicar)</span>}
      </motion.button>
    </form>
  );
}
