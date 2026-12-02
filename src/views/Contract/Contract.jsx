'use client';

import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { AnimatePresence } from 'motion/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Check, CircleAlert } from 'lucide-react';
import DatePicker from '../../components/DatePicker/DatePicker.jsx';
import ProposalReviewModal from '../../components/ProposalReviewModal/ProposalReviewModal.jsx';
import useSaoPauloNow from '../../hooks/useSaoPauloNow.js';
import {
  LEAD_MINUTES, fitsAt, formatSlots, minutesUntil, nowInSaoPaulo, publicDayState,
} from '../../lib/availability.js';
import '../../components/Calendar/Calendar.css';
import TimeInput from '../../components/TimeInput/TimeInput.jsx';
import { useAuth } from '../../context/AuthContext.jsx';
import {
  NO_RATING_LABEL, formatMinutes, formatMoney, formatRating, formatReviewCount, hasRating,
} from '../../lib/artistDisplay.js';
import { createBooking } from '../../lib/bookingActions.js';
import {
  estimatePrice, eventEnd, formatEventTime, formatEventTimeRange, joinEventLocation,
  parseFormDate, startsAfterMidnight, todayIso,
} from '../../lib/bookingDisplay.js';
import { formatPhone } from '../../lib/phone.js';
import { SERVICE_DURATIONS } from '../../lib/profileOptions.js';
import { TIME_LENGTH, isTimeOfDay } from '../../lib/timeOfDay.js';
import './Contract.css';

/*
 * Rascunho da proposta para quem ainda nao entrou: o envio leva ao login, e
 * sem isto a pessoa voltaria com o formulario em branco. sessionStorage
 * porque o rascunho so interessa a esta aba; pode falhar (modo privado,
 * armazenamento bloqueado), entao todo acesso e protegido.
 */
const draftKey = (slug) => `feztival:proposta:${slug}`;

function readDraft(slug) {
  try {
    return JSON.parse(window.sessionStorage.getItem(draftKey(slug)) ?? 'null');
  } catch {
    return null;
  }
}

function writeDraft(slug, data) {
  try {
    if (data) window.sessionStorage.setItem(draftKey(slug), JSON.stringify(data));
    else window.sessionStorage.removeItem(draftKey(slug));
  } catch {
    // Sem armazenamento a proposta so nao e recuperada; o envio segue normal.
  }
}

/* Os valores precisam bater com EVENT_TYPES de bookingActions.js. */
const EVENT_TYPES = ['Casamento', 'Aniversário', 'Evento corporativo', 'Bar ou restaurante', 'Outro'];

/* Os valores precisam bater com SOUND_STRUCTURE de bookingActions.js. */
const SOUND_OPTIONS = [
  { value: 'local', title: 'O local já tem som', detail: 'Caixas e mesa ficam por conta do espaço.' },
  { value: 'artista', title: 'O artista leva o som', detail: 'Pode alterar o valor final.' },
  { value: 'nao-sei', title: 'Ainda não sei', detail: 'Vocês combinam depois.' },
];

/*
 * Mensagem de cada campo obrigatorio, por motivo de falha (ValidityState).
 * O formulario usa noValidate: o erro aparece embaixo do proprio campo, e nao
 * no balao do navegador, que some sozinho e nao fala de data passada.
 */
const FIELD_MESSAGES = {
  eventType: { valueMissing: 'Escolha o tipo de evento.' },
  date: {
    valueMissing: 'Escolha a data do evento.',
    badInput: 'Essa data não existe.',
    rangeUnderflow: 'Essa data já passou. Escolha hoje ou uma data futura.',
    dayOff: 'O artista não está disponível nesta data. Escolha outro dia.',
  },
  time: {
    valueMissing: 'Informe o horário de início.',
    patternMismatch: 'Use um horário entre 00:00 e 23:59.',
    tooSoon: 'O show precisa começar daqui a pelo menos 3 horas.',
    tooSoonToday: 'Para hoje, o show precisa começar daqui a pelo menos 3 horas.',
  },
  guestCount: {
    valueMissing: 'Informe quantos convidados.',
    badInput: 'Use só números.',
    rangeUnderflow: 'Precisa ter pelo menos 1 convidado.',
    rangeOverflow: 'O máximo é 100.000 convidados.',
    stepMismatch: 'Use um número inteiro.',
  },
  phone: {
    valueMissing: 'Informe seu WhatsApp com DDD.',
    tooShort: 'Informe o DDD e o número completo.',
  },
  address: {
    valueMissing: 'Informe a rua e o número.',
    tooShort: 'Informe a rua e o número.',
  },
  city: {
    valueMissing: 'Informe a cidade do evento.',
    tooShort: 'Informe o nome completo da cidade.',
  },
  duration: { valueMissing: 'Escolha a duração do show.' },
};

const VALIDITY_KEYS = ['valueMissing', 'badInput', 'patternMismatch', 'rangeUnderflow', 'rangeOverflow', 'stepMismatch', 'tooShort'];

/* Erro atual de um campo, ou null. Os campos ausentes (ex.: phone) passam. */
function validateField(form, name, agenda) {
  const messages = FIELD_MESSAGES[name];
  const field = form.elements.namedItem(name);
  if (!messages || !field) return null;
  // A data vem do seletor (input escondido, que o navegador nao valida).
  if (name === 'date' && !field.value) return messages.valueMissing;

  // Grupo de radios: vale o valor marcado.
  if (!('validity' in field)) return field.value ? null : messages.valueMissing;
  if (field.required && !field.value.trim() && !field.validity.badInput) return messages.valueMissing;

  /*
   * Data e horario no fuso do produto, nao do navegador. O min do campo de
   * data tambem barra, mas so depois de montar: aqui a regra nao depende dele.
   */
  const now = nowInSaoPaulo();
  const today = todayIso();
  if (name === 'date' && field.value && !parseFormDate(field.value)) return messages.badInput;
  if (name === 'date' && field.value && field.value < today) return messages.rangeUnderflow;
  // Folga declarada: o servidor recusaria (bookingActions.js, isDayOff).
  if (name === 'date' && agenda?.exceptions?.[field.value]?.off) return messages.dayOff;
  const date = form.elements.namedItem('date').value;
  // Antecedencia minima de 3h, a mesma regra de createBooking.
  if (name === 'time' && isTimeOfDay(field.value) && parseFormDate(date) && date >= today
    && minutesUntil(date, field.value, now) < LEAD_MINUTES) {
    return date === today ? messages.tooSoonToday : messages.tooSoon;
  }

  const failed = VALIDITY_KEYS.find((key) => field.validity[key]);
  return failed ? (messages[failed] ?? messages.valueMissing) : null;
}

/* Data e horario dependem um do outro: mexer em um revalida os dois. */
const LINKED_FIELDS = { date: ['date', 'time'], time: ['date', 'time'] };

function FieldError({ name, message }) {
  if (!message) return null;
  return (
    <small className="contract-field__error" id={`${name}-error`}>
      <CircleAlert size={15} strokeWidth={2.25} aria-hidden="true" />
      {message}
    </small>
  );
}

/*
 * Dica abaixo do horario para show que atravessa a meia-noite. Comecar de
 * madrugada costuma vir com a data errada (a noite de sabado, 0h30, e domingo).
 */
function TimeHint({ time, duration }) {
  if (startsAfterMidnight(time)) {
    return <small>Começa de madrugada: escolha a data do dia depois da meia-noite.</small>;
  }
  const end = eventEnd(time, duration);
  if (!end?.nextDay) return null;
  return <small>Termina às {formatEventTime(end.time)} do dia seguinte.</small>;
}

/*
 * Situacao do dia escolhido, abaixo da data: faixas livres, dia fora da rotina
 * (o artista ainda decide) ou o acrescimo de hoje.
 */
function DateHint({ id, state, sameDay }) {
  if (!state) return null;
  const text = {
    available: `Livre: ${formatSlots(state.free)}.`,
    partial: `Parcialmente livre: ${formatSlots(state.free)}.`,
    booked: 'Agenda cheia neste dia.',
    late: 'Para hoje, já não há horário livre com 3 horas de antecedência.',
    off: 'Fora dos dias de show do artista. Ele pode aceitar mesmo assim.',
    unknown: null,
    past: null,
  }[state.status];
  if (!text) return null;
  const tone = ['available', 'partial'].includes(state.status) ? 'ok' : 'warn';
  return (
    <small id={id} className={`contract-field__availability contract-field__availability--${tone}`}>
      {text}{sameDay && tone === 'ok' ? ' Proposta para hoje: +10%.' : ''}
    </small>
  );
}

/* Props de acessibilidade de um campo com erro. */
function errorProps(name, message) {
  return message
    ? { 'aria-invalid': true, 'aria-describedby': `${name}-error` }
    : {};
}

function formatEventDate(value) {
  const date = parseFormDate(value);
  if (!date) return null;
  return new Intl.DateTimeFormat('pt-BR', {
    weekday: 'short', day: 'numeric', month: 'short',
  }).format(date);
}

function initials(name) {
  return name.split(' ').map((part) => part[0]).join('').slice(0, 2);
}

/* Ingresso que se preenche enquanto o formulario e digitado. */
function ProposalTicket({ artist, draft, sameDay }) {
  const estimate = estimatePrice(artist, draft.duration, { sameDay });
  const rows = [
    ['Evento', draft.eventType],
    ['Data', formatEventDate(draft.date)],
    ['Horário', isTimeOfDay(draft.time) ? formatEventTimeRange(draft.time, draft.duration) : null],
    ['Local', joinEventLocation(draft)],
    ['Duração', draft.duration ? formatMinutes(Number(draft.duration)) : null],
    ['Convidados', draft.guestCount],
  ];

  return (
    <aside className="proposal-ticket" style={{ '--artist-color': artist.color || 'var(--yellow)' }} aria-label="Resumo da proposta">
      <div className="proposal-ticket__head">
        <div className="proposal-ticket__media" aria-hidden="true">
          {artist.coverUrl ? <img src={artist.coverUrl} alt="" /> : <span>{initials(artist.name)}</span>}
        </div>
        <div>
          <p>{artist.category}{artist.location ? ` em ${artist.location}` : ''}</p>
          <h2>{artist.name}</h2>
          <small>
            {hasRating(artist) ? `★ ${formatRating(artist)} (${formatReviewCount(artist)})` : NO_RATING_LABEL}
          </small>
        </div>
      </div>

      <dl className="proposal-ticket__rows">
        {rows.map(([label, value]) => (
          <div key={label} className={value ? 'is-filled' : undefined}>
            <dt>{label}</dt>
            <dd>{value || 'A preencher'}</dd>
          </div>
        ))}
      </dl>

      <div className="proposal-ticket__price">
        <span>Valor estimado</span>
        <strong>{formatMoney(estimate)}</strong>
        {sameDay && estimate != null && (
          <span className="proposal-ticket__surcharge">Inclui +10% por ser para hoje</span>
        )}
        <small>O artista confirma o valor final ao aceitar.</small>
      </div>
    </aside>
  );
}

function Contract({ artist }) {
  const router = useRouter();
  const { user, refresh } = useAuth();
  const [sent, setSent] = useState(false);
  const [reviewData, setReviewData] = useState(null);
  const hasOwnDurations = artist.setMinutes.length > 0;
  const [draft, setDraft] = useState({ duration: artist.setMinutes[0] ?? '', soundStructure: 'nao-sei' });
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [phone, setPhone] = useState('');
  const [restored, setRestored] = useState(false);
  const formRef = useRef(null);
  const [isSending, startSending] = useTransition();
  // Definida apos montar: a pagina e prerenderizada, e a data do build divergiria da do visitante.
  const now = useSaoPauloNow();
  const [eventDate, setEventDate] = useState('');
  const reviewTriggerRef = useRef(null);
  const { agenda } = artist;
  const sameDay = Boolean(now && eventDate === now.today);

  /*
   * Vindo do perfil ou da busca (?data=AAAA-MM-DD&hora=HH:MM&duracao=90), a
   * proposta ja chega com o dia, o horario e a duracao escolhidos. Lido
   * depois de montar.
   */
  useEffect(() => {
    if (!now) return;
    const params = new URLSearchParams(window.location.search);
    const date = params.get('data');
    const time = params.get('hora');
    const duration = params.get('duracao');
    const form = formRef.current;
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(date) && date >= now.today && !readDraft(artist.slug)) {
      setEventDate(date);
      if (form && isTimeOfDay(time)) form.elements.namedItem('time').value = time;
      // So uma das duracoes oferecidas: o RadioNodeList marca a opcao de mesmo valor.
      const durationField = form?.elements.namedItem('duration');
      const offered = [...(durationField ?? [])].some((radio) => radio.value === duration);
      if (offered) durationField.value = duration;
      setDraft((current) => ({
        ...current,
        date,
        ...(isTimeOfDay(time) ? { time } : {}),
        ...(offered ? { duration } : {}),
      }));
    }
    // So quando "agora" fica conhecido pela primeira vez.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [Boolean(now)]);

  /* Escolha no calendario: o campo e controlado, entao o onChange do form nao dispara. */
  function chooseDate(date) {
    setEventDate(date);
    setDraft((current) => ({ ...current, date }));
    const form = formRef.current;
    if (!form) return;
    // O input escondido so recebe o valor no proximo render.
    requestAnimationFrame(() => {
      const partners = form.elements.namedItem('time').value || fieldErrors.time ? ['time'] : [];
      revalidate(form, ['date', ...partners]);
    });
  }

  const dayState = eventDate && now ? publicDayState(eventDate, agenda, now) : null;
  const fits = eventDate && isTimeOfDay(draft.time) && now
    ? fitsAt(eventDate, draft.time, draft.duration, agenda, now)
    : null;

  // Devolve ao formulario o que foi preenchido antes do login.
  useEffect(() => {
    const saved = readDraft(artist.slug);
    const form = formRef.current;
    if (!saved || !form) return;
    Object.entries(saved).forEach(([name, value]) => {
      if (name === 'phone') {
        setPhone(formatPhone(String(value)));
        return;
      }
      if (name === 'date') {
        setEventDate(String(value));
        return;
      }
      // Radios (tipo, duracao, som) chegam como RadioNodeList, que tambem aceita value.
      const field = form.elements.namedItem(name);
      if (field && 'value' in field) field.value = value;
    });
    setDraft(Object.fromEntries(new FormData(form).entries()));
    setRestored(true);
  }, [artist.slug]);
  const loginPath = `/entrar?next=${encodeURIComponent(`/reservar/${artist.slug}`)}`;

  const closeReview = useCallback(() => {
    setReviewData(null);
  }, []);

  const confirmProposal = useCallback(() => {
    startSending(async () => {
      const formData = new FormData();
      Object.entries(reviewData ?? {}).forEach(([key, value]) => formData.set(key, value));
      formData.set('slug', artist.slug);

      const result = await createBooking(formData);
      if (result.needsAuth) {
        writeDraft(artist.slug, reviewData);
        router.push(loginPath);
        return;
      }
      setReviewData(null);
      if (result.error && result.field) {
        // Agenda mudou entre a escolha e o envio: o erro vai para o campo certo.
        setFieldErrors((current) => ({ ...current, [result.field]: result.error }));
        document.getElementById(result.field === 'date' ? 'contract-date' : 'contract-time')?.focus();
        return;
      }
      if (result.error) {
        setError(result.error);
        return;
      }
      writeDraft(artist.slug, null);
      setSent(true);
      refresh();
    });
  }, [artist.slug, loginPath, refresh, reviewData, router]);

  function revalidate(form, names) {
    setFieldErrors((current) => {
      const next = { ...current };
      names.forEach((name) => {
        next[name] = validateField(form, name, agenda);
      });
      return next;
    });
  }

  /*
   * Enquanto digita, so limpa erro ja mostrado; a data avisa na hora, porque o
   * seletor entrega o valor pronto, e o horario assim que estiver completo.
   */
  function updateDraft(event) {
    const form = event.currentTarget;
    setDraft(Object.fromEntries(new FormData(form).entries()));
    const { name, value } = event.target;
    if (name === 'time' && value.length < TIME_LENGTH) {
      if (fieldErrors.time) setFieldErrors((current) => ({ ...current, time: null }));
    } else if (LINKED_FIELDS[name]) {
      // O vizinho (data <-> horario) so e revalidado se ja foi preenchido ou acusado.
      const partners = LINKED_FIELDS[name].filter((linked) => linked !== name
        && (form.elements.namedItem(linked).value || fieldErrors[linked]));
      revalidate(form, [name, ...partners]);
    } else if (fieldErrors[name]) {
      revalidate(form, [name]);
    }
  }

  // Ao sair de um campo preenchido, ele ja diz o que falta.
  function checkField(event) {
    const { name, value } = event.target;
    if (!FIELD_MESSAGES[name] || (!value && !fieldErrors[name])) return;
    revalidate(event.currentTarget, [name]);
  }

  function reviewProposal(event) {
    event.preventDefault();
    setError('');
    const form = event.currentTarget;
    const errors = Object.fromEntries(Object.keys(FIELD_MESSAGES).map((name) => [name, validateField(form, name, agenda)]));
    setFieldErrors(errors);

    const firstInvalid = Object.keys(FIELD_MESSAGES).find((name) => errors[name]);
    if (firstInvalid) {
      if (firstInvalid === 'date') {
        document.getElementById('contract-date')?.focus();
        return;
      }
      const field = form.elements.namedItem(firstInvalid);
      // Grupo de radios nao recebe foco: vai para a primeira opcao.
      (field.focus ? field : field[0])?.focus();
      return;
    }
    setReviewData(Object.fromEntries(new FormData(form).entries()));
  }

  if (sent) {
    return (
      <section className="contract-success page-container">
        <span aria-hidden="true"><Check size={28} strokeWidth={2.5} /></span>
        <h1>Proposta enviada para {artist.name}.</h1>
        <p>
          O artista vê os detalhes do evento e responde com o valor final. Você acompanha tudo
          em Minhas reservas.
        </p>
        <div>
          <Link href="/minhas-reservas">Acompanhar proposta</Link>
          <Link href="/explorar">Continuar explorando</Link>
        </div>
      </section>
    );
  }

  return (
    <div className="contract-page page-container">
      <Link className="contract-back" href={`/artista/${artist.slug}`}>
        <ArrowLeft size={16} aria-hidden="true" />
        Perfil de {artist.name}
      </Link>

      <header className="contract-heading">
        <h1>Pedir proposta</h1>
        <p>
          Conte como vai ser o evento. {artist.name} recebe o pedido e responde com o valor
          final. Enviar não gera cobrança.
        </p>
      </header>

      {restored ? (
        <div className="contract-notice" role="status">
          <p>Recuperamos o que você tinha preenchido. Confira e envie.</p>
        </div>
      ) : !user && (
        <div className="contract-notice">
          <p>Pode preencher sem conta: ao enviar, pedimos que você entre ou se cadastre e guardamos o que você digitou.</p>
          <Link href={loginPath}>Entrar ou criar conta</Link>
        </div>
      )}

      <div className="contract-layout">
        <form
          ref={formRef}
          className="contract-form"
          noValidate
          onSubmit={reviewProposal}
          onChange={updateDraft}
          onBlur={checkField}
        >
          <fieldset className="contract-step">
            <legend><span aria-hidden="true">1</span>Sobre o evento</legend>

            <fieldset
              className={`contract-field${fieldErrors.eventType ? ' has-error' : ''}`}
              aria-describedby={fieldErrors.eventType ? 'eventType-error' : undefined}
            >
              <legend>Tipo de evento</legend>
              <div className="contract-chips">
                {EVENT_TYPES.map((type, index) => (
                  <label key={type}>
                    <input type="radio" name="eventType" value={type} required={index === 0} />
                    <span>{type}</span>
                  </label>
                ))}
              </div>
              <FieldError name="eventType" message={fieldErrors.eventType} />
            </fieldset>

            <div className="contract-grid">
              <div className="contract-field contract-field--date">
                <label htmlFor="contract-date">Data</label>
                <input type="hidden" name="date" value={eventDate} />
                <DatePicker
                  id="contract-date"
                  value={eventDate}
                  onChange={chooseDate}
                  today={now?.today}
                  getDay={(date) => publicDayState(date, agenda, now, { strict: true })}
                  label={`Agenda de ${artist.name}`}
                  accentColor={artist.color}
                  placeholder="Escolha no calendário"
                  invalid={Boolean(fieldErrors.date)}
                  describedBy={fieldErrors.date ? 'date-error' : 'date-hint'}
                  hint={agenda.declared
                    ? 'Dias riscados ou hachurados não têm horário livre. Para hoje, +10%.'
                    : 'O artista ainda não informou a agenda: ele confirma a data ao responder.'}
                />
                {fieldErrors.date
                  ? <FieldError name="date" message={fieldErrors.date} />
                  : <DateHint id="date-hint" state={dayState} sameDay={sameDay} />}
              </div>
              <label className="contract-field">
                <span>Horário de início</span>
                <TimeInput id="contract-time" name="time" required placeholder="Ex.: 20:30" {...errorProps('time', fieldErrors.time)} />
                {fieldErrors.time
                  ? <FieldError name="time" message={fieldErrors.time} />
                  : isTimeOfDay(draft.time) && (
                    <>
                      <TimeHint time={draft.time} duration={draft.duration} />
                      {fits === false && dayState && (
                        <small className="contract-field__warning">
                          Fora dos horários livres do artista neste dia
                          {dayState.free.length ? ` (${formatSlots(dayState.free)})` : ''}. Ele pode aceitar mesmo assim.
                        </small>
                      )}
                    </>
                  )}
              </label>
              <label className="contract-field">
                <span>Convidados</span>
                <input
                  name="guestCount"
                  type="number"
                  min="1"
                  max="100000"
                  step="1"
                  inputMode="numeric"
                  placeholder="Ex.: 120"
                  required
                  {...errorProps('guestCount', fieldErrors.guestCount)}
                />
                <FieldError name="guestCount" message={fieldErrors.guestCount} />
              </label>
            </div>

            {/*
              Contas antigas de contratante nao tem WhatsApp: sem ele o artista
              nao consegue responder depois do aceite. Pedido uma vez so.
            */}
            {user && !user.hasPhone && (
              <label className="contract-field">
                <span>Seu WhatsApp</span>
                <input
                  name="phone"
                  type="tel"
                  autoComplete="tel"
                  inputMode="numeric"
                  required
                  minLength={14}
                  maxLength={15}
                  value={phone}
                  onChange={(event) => setPhone(formatPhone(event.target.value))}
                  placeholder="(51) 99999-9999"
                  {...errorProps('phone', fieldErrors.phone)}
                />
                {fieldErrors.phone
                  ? <FieldError name="phone" message={fieldErrors.phone} />
                  : <small>O artista recebe seu contato quando aceitar a proposta.</small>}
              </label>
            )}
          </fieldset>

          <fieldset className="contract-step">
            <legend><span aria-hidden="true">2</span>Local e apresentação</legend>

            <fieldset className="contract-field contract-address">
              {/* O titulo da etapa ja diz o assunto; a legenda fica para leitor de tela. */}
              <legend className="sr-only">Local do evento</legend>
              <div className="contract-address__grid">
                <label className="contract-field">
                  <span>Endereço</span>
                  <input
                    name="address"
                    type="text"
                    autoComplete="address-line1"
                    required
                    minLength={3}
                    maxLength={120}
                    placeholder="Rua, número e bairro"
                    {...errorProps('address', fieldErrors.address)}
                  />
                  <FieldError name="address" message={fieldErrors.address} />
                </label>
                <label className="contract-field">
                  <span>Cidade</span>
                  <input
                    name="city"
                    type="text"
                    autoComplete="address-level2"
                    required
                    minLength={2}
                    maxLength={60}
                    placeholder="Ex.: Ivoti"
                    {...errorProps('city', fieldErrors.city)}
                  />
                  <FieldError name="city" message={fieldErrors.city} />
                </label>
              </div>
              <label className="contract-field">
                <span>Nome do local <em>opcional</em></span>
                <input
                  name="venueName"
                  type="text"
                  autoComplete="organization"
                  maxLength={80}
                  placeholder="Ex.: Salão Aurora, Sítio da família"
                />
              </label>
            </fieldset>

            {/*
              Com servicos, as duracoes do artista, com o preco de cada uma e a
              primeira marcada. Sem eles, as duracoes padrao, e quem pede escolhe.
            */}
            <fieldset
              className={`contract-field${fieldErrors.duration ? ' has-error' : ''}`}
              aria-describedby={fieldErrors.duration ? 'duration-error' : undefined}
            >
              <legend>Duração da apresentação</legend>
              <div className="contract-chips">
                {hasOwnDurations
                  ? artist.setMinutes.map((minutes, index) => {
                    const price = estimatePrice(artist, minutes, { sameDay });
                    return (
                      <label key={minutes}>
                        <input type="radio" name="duration" value={minutes} defaultChecked={index === 0} />
                        <span>
                          {formatMinutes(minutes)}
                          {price != null && <small>{formatMoney(price)}</small>}
                        </span>
                      </label>
                    );
                  })
                  : SERVICE_DURATIONS.map((minutes, index) => (
                    <label key={minutes}>
                      <input type="radio" name="duration" value={minutes} required={index === 0} />
                      <span>{formatMinutes(minutes)}</span>
                    </label>
                  ))}
              </div>
              <FieldError name="duration" message={fieldErrors.duration} />
            </fieldset>

            <fieldset className="contract-field">
              <legend>Equipamento de som</legend>
              <div className="contract-options">
                {SOUND_OPTIONS.map((option) => (
                  <label key={option.value}>
                    <input type="radio" name="soundStructure" value={option.value} defaultChecked={option.value === 'nao-sei'} />
                    <span>
                      <strong>{option.title}</strong>
                      <small>{option.detail}</small>
                    </span>
                  </label>
                ))}
              </div>
            </fieldset>
          </fieldset>

          <fieldset className="contract-step">
            <legend><span aria-hidden="true">3</span>Recado para o artista</legend>
            <label className="contract-field">
              <span>Mensagem <em>opcional</em></span>
              <textarea
                name="message"
                rows="5"
                maxLength={2000}
                placeholder="Clima do evento, músicas que não podem faltar, horário de chegada…"
              />
            </label>
          </fieldset>

          <div className="contract-submit">
            {error && <p className="contract-submit__error" role="alert">{error}</p>}
            {Object.values(fieldErrors).some(Boolean) && (
              <p className="contract-submit__error" role="alert">Corrija os campos marcados em vermelho.</p>
            )}
            <button ref={reviewTriggerRef} type="submit">Revisar proposta</button>
            <small>Você confere tudo antes de enviar.</small>
          </div>
        </form>

        <ProposalTicket artist={artist} draft={draft} sameDay={sameDay} />
      </div>

      <AnimatePresence>
        {reviewData && (
          <ProposalReviewModal
            artist={artist}
            key="proposal-review"
            proposal={reviewData}
            sameDay={Boolean(now && reviewData.date === now.today)}
            onClose={closeReview}
            onConfirm={confirmProposal}
            isSending={isSending}
            returnFocusRef={reviewTriggerRef}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default Contract;
