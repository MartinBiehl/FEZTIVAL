'use client';

import { useActionState, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { Building2, CalendarDays, ChevronDown, CreditCard, MapPin, Zap } from 'lucide-react';
import Link from 'next/link';
import MediaLightbox from '../../components/MediaLightbox/MediaLightbox.jsx';
import NextFreeDates from '../../components/NextFreeDates/NextFreeDates.jsx';
import useSaoPauloNow from '../../hooks/useSaoPauloNow.js';
import { formatDayLabel, nextOpenDates } from '../../lib/availability.js';
import { capitalize } from '../../lib/calendarDates.js';
import ProfileAgenda, { isAgendaDate } from './ProfileAgenda.jsx';
import '../../components/Calendar/Calendar.css';
import useActionSubmit from '../../hooks/useActionSubmit.js';
import { recordArtistView } from '../../lib/artistActions.js';
import { askQuestion } from '../../lib/questionActions.js';
import {
  NO_RATING_LABEL, formatPrice, formatRating, formatReviewCount, formatSetLength,
  hasRating, priceLabel,
} from '../../lib/artistDisplay.js';
import './ArtistProfile.css';

/* "outubro de 2026", fixo em UTC para servidor e navegador renderizarem igual. */
const REVIEW_DATE = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric', timeZone: 'UTC' });

function ProfileInfoPanel({ category, children, icon: Icon, id, isOpen, onToggle, title, wide = false }) {
  const shouldReduceMotion = useReducedMotion();
  const triggerId = `profile-info-trigger-${id}`;
  const contentId = `profile-info-content-${id}`;
  const transition = shouldReduceMotion ? { duration: 0 } : { duration: 0.28, ease: [0.22, 1, 0.36, 1] };

  return (
    <article className={`profile-info-card${wide ? ' profile-info-card--wide' : ''}${isOpen ? ' is-open' : ''}`}>
      <button
        id={triggerId}
        className="profile-info-card__trigger"
        type="button"
        aria-controls={contentId}
        aria-expanded={isOpen}
        onClick={() => onToggle(id)}
      >
        <span className="profile-info-card__icon" aria-hidden="true"><Icon size={19} strokeWidth={2} /></span>
        <span className="profile-info-card__title">
          <small>{category}</small>
          <strong>{title}</strong>
        </span>
        <motion.span
          className="profile-info-card__chevron"
          aria-hidden="true"
          animate={{ rotate: isOpen ? 180 : 0 }}
          transition={transition}
        >
          <ChevronDown size={19} strokeWidth={2.2} />
        </motion.span>
      </button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            id={contentId}
            className="profile-info-card__content"
            role="region"
            aria-labelledby={triggerId}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={transition}
          >
            <div className="profile-info-card__content-inner">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </article>
  );
}

/*
 * A pagina e estatica e nao sabe se ha alguem logado: o envio responde
 * needsAuth e o formulario oferece o login, voltando para este perfil.
 */
function QuestionForm({ slug }) {
  const [state, formAction, isPending] = useActionState(askQuestion, null);
  const submit = useActionSubmit(formAction);
  const formRef = useRef(null);
  const loginPath = `/entrar?next=${encodeURIComponent(`/artista/${slug}`)}`;

  // Limpa o campo so quando a pergunta foi publicada; em erro o texto fica.
  useEffect(() => {
    if (state?.ok) formRef.current?.reset();
  }, [state]);

  return (
    <form ref={formRef} onSubmit={submit}>
      <input type="hidden" name="slug" value={slug} />
      <label htmlFor="question">Sua pergunta</label>
      <textarea
        id="question"
        name="body"
        placeholder="Ex.: Você leva equipamento de som?"
        rows="3"
        required
        minLength={10}
        maxLength={1000}
      />
      <button type="submit" disabled={isPending}>{isPending ? 'Enviando…' : 'Enviar pergunta'}</button>
      {state?.ok && <p className="profile-questions__feedback" role="status">Pergunta publicada. O artista será avisado no painel.</p>}
      {state?.needsAuth && (
        <p className="profile-questions__feedback" role="alert">
          Para perguntar, <Link href={loginPath}>entre na sua conta</Link>. Sua pergunta fica visível para todos.
        </p>
      )}
      {state?.error && <p className="profile-questions__feedback profile-questions__feedback--error" role="alert">{state.error}</p>}
    </form>
  );
}

function ArtistProfile({ artist }) {
  const [activeMediaIndex, setActiveMediaIndex] = useState(null);
  const [openInfoId, setOpenInfoId] = useState(null);
  const mediaTriggerRef = useRef(null);
  const heroCtaRef = useRef(null);
  const bookingRef = useRef(null);
  const [showStickyCta, setShowStickyCta] = useState(false);
  const now = useSaoPauloNow();
  const [selectedDate, setSelectedDate] = useState(null);
  // Horario marcado na agenda do dia ({ date, time, duration, startLabel }) ou null.
  const [selectedSlot, setSelectedSlot] = useState(null);

  /*
   * Vindo da busca por data (/artista/slug?data=AAAA-MM-DD), o dia ja chega
   * escolhido. Lido do endereco depois de montar: a pagina e estatica.
   */
  useEffect(() => {
    if (!now || selectedDate) return;
    const fromUrl = new URLSearchParams(window.location.search).get('data');
    if (isAgendaDate(fromUrl, now.today)) setSelectedDate(fromUrl);
    // So na primeira vez que "agora" fica conhecido.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [now]);

  // Mantem ?data= no endereco: recarregar ou compartilhar volta ao mesmo dia.
  function selectDate(date) {
    setSelectedDate(date);
    // O horario era do dia anterior; a grade do novo dia avisa o dela.
    setSelectedSlot(null);
    const url = new URL(window.location.href);
    url.searchParams.set('data', date);
    window.history.replaceState(window.history.state, '', url);
  }

  // A pagina e estatica: a visualizacao e contada pelo navegador, uma vez por visita.
  useEffect(() => {
    recordArtistView(artist.slug).catch(() => {});
  }, [artist.slug]);

  /*
   * Barra fixa de "Pedir proposta" no celular: aparece quando nem o botao do
   * topo nem a lateral de reserva estao na tela. No desktop o CSS a esconde,
   * porque a lateral ja acompanha a rolagem.
   */
  useEffect(() => {
    const targets = [heroCtaRef.current, bookingRef.current].filter(Boolean);
    if (targets.length === 0 || typeof IntersectionObserver === 'undefined') return undefined;
    const visible = new Set();
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) visible.add(entry.target);
        else visible.delete(entry.target);
      });
      setShowStickyCta(visible.size === 0);
    });
    targets.forEach((target) => observer.observe(target));
    return () => observer.disconnect();
  }, []);

  const closeMedia = useCallback(() => {
    setActiveMediaIndex(null);
  }, []);

  const showPreviousMedia = useCallback(() => {
    setActiveMediaIndex((current) => (
      current === null
        ? null
        : (current - 1 + artist.mediaGallery.length)
          % artist.mediaGallery.length
    ));
  }, [artist.mediaGallery.length]);

  const showNextMedia = useCallback(() => {
    setActiveMediaIndex((current) => (
      current === null
        ? null
        : (current + 1) % artist.mediaGallery.length
    ));
  }, [artist.mediaGallery.length]);

  function openMedia(index, triggerElement) {
    mediaTriggerRef.current = triggerElement;
    setActiveMediaIndex(index);
  }

  function toggleInfoPanel(id) {
    setOpenInfoId((current) => (current === id ? null : id));
  }

  // Secao sem dado declarado e ocultada, nao preenchida com texto (AGENTS.md).
  const about = artist.bioLong || artist.bioShort;
  const hasAbout = Boolean(about) || artist.genres.length > 0;
  const hasGallery = artist.mediaGallery.length > 0;
  const hasServices = artist.services.length > 0;
  const hasServiceAreas = Boolean(artist.serviceAreas.summary) || artist.serviceAreas.locations.length > 0;
  // A rotina semanal aparece aqui e na secao Agenda: redundante de proposito.
  const hasPlanning = artist.weeklyHours.length > 0 || artist.paymentMethods.length > 0
    || artist.venueTypes.length > 0 || hasServiceAreas || artist.infrastructure.length > 0;
  const hasAgenda = artist.agenda.declared;
  /*
   * Todos os botoes de proposta (topo, lateral e barra do celular) levam o que
   * foi escolhido na agenda: o horario marcado (com duracao) ou so o dia.
   */
  const bookingHref = selectedSlot
    ? `/reservar/${artist.slug}?data=${selectedSlot.date}&hora=${selectedSlot.time}&duracao=${selectedSlot.duration}`
    : `/reservar/${artist.slug}${selectedDate ? `?data=${selectedDate}` : ''}`;
  const bookingDay = selectedSlot?.date ?? selectedDate;
  const bookingDayLabel = bookingDay
    ? (bookingDay === now?.today ? 'hoje' : `${bookingDay.slice(8)}/${bookingDay.slice(5, 7)}`)
    : null;
  const nextDate = hasAgenda ? nextOpenDates(artist.agenda, now, 1)[0] : null;

  return (
    <div className="profile-page" style={{ '--artist-color': artist.color }}>
      <div className="profile-breadcrumb page-container">
        <Link href="/explorar">Explorar</Link><span>/</span><span>{artist.category}</span><span>/</span><b>{artist.name}</b>
      </div>

      <section className="profile-hero page-container">
        <div className="profile-hero__visual">
          {artist.coverUrl ? (
            <img className="profile-hero__cover" src={artist.coverUrl} alt={`Foto de ${artist.name}`} />
          ) : (
            <span>{artist.name.split(' ').map((part) => part[0]).join('').slice(0, 2)}</span>
          )}
        </div>
        <div className="profile-hero__copy">
          <p className="eyebrow">{artist.category} · {artist.location}</p>
          <h1>{artist.name}</h1>
          <p className="profile-hero__genres">{artist.genres.join(' · ')}</p>
          <div className="profile-hero__proof">
            {hasRating(artist) ? (
              <>
                <strong>★ {formatRating(artist)}</strong>
                <span>{formatReviewCount(artist)} verificadas</span>
              </>
            ) : (
              <span>{NO_RATING_LABEL}</span>
            )}
          </div>
          <div className="profile-hero__cta" ref={heroCtaRef}>
            <div>
              <span>{priceLabel(artist)}</span>
              <strong>{formatPrice(artist)}</strong>
            </div>
            <Link href={bookingHref}>Pedir proposta <span aria-hidden="true">→</span></Link>
          </div>
          {hasAgenda && (
            <a className="profile-hero__agenda-link" href="#agenda">
              {nextDate
                ? <>Próxima data livre: <b>{nextDate.date === now?.today ? 'hoje' : formatDayLabel(nextDate.date)}</b></>
                : 'Ver agenda'}
              <span aria-hidden="true"> ↓</span>
            </a>
          )}
        </div>
      </section>

      <div className="profile-layout page-container">
        <div className="profile-main">
          <nav className="profile-tabs" aria-label="Seções do perfil">
            {hasAbout && <a href="#sobre-artista">Sobre</a>}
            {hasAgenda && <a href="#agenda">Agenda</a>}
            {hasGallery && <a href="#fotos-videos">Fotos</a>}
            {hasServices && <a href="#servicos">Serviços</a>}
            {hasPlanning && <a href="#planejamento">Planeje</a>}
            <a href="#avaliacoes">Avaliações</a>
            <a href="#perguntas">Perguntas</a>
          </nav>

          {hasAbout && (
            <section className="profile-section" id="sobre-artista">
              <h2>Sobre</h2>
              {about && <p className="profile-about">{about}</p>}
              {artist.genres.length > 0 && (
                <div className="profile-tags">
                  {artist.genres.map((genre) => <span key={genre}>{genre}</span>)}
                </div>
              )}
            </section>
          )}

          {hasAgenda && (
            <ProfileAgenda
              artist={artist}
              now={now}
              selected={selectedDate}
              onSelect={selectDate}
              onSlotChange={setSelectedSlot}
            />
          )}

          {hasGallery && (
            <section className="profile-section profile-media" id="fotos-videos">
              <h2>Fotos</h2>

              <div className="profile-media__grid" aria-label="Galeria de fotos">
                {artist.mediaGallery.map((item, index) => (
                  <button
                    className={item.featured ? 'profile-media-item profile-media-item--featured' : 'profile-media-item'}
                    key={item.id}
                    type="button"
                    aria-label={`Abrir foto ${index + 1} de ${artist.mediaGallery.length}`}
                    aria-haspopup="dialog"
                    onClick={(event) => openMedia(index, event.currentTarget)}
                  >
                    <img src={item.src} alt={item.alt} loading="lazy" />
                  </button>
                ))}
              </div>
            </section>
          )}

          {hasServices && (
            <section className="profile-section" id="servicos">
              <h2>Serviços</h2>
              <ul className="profile-services">
                {artist.services.map((service) => (
                  <li key={service.id}>
                    <div>
                      <h3>{service.title}</h3>
                      {service.detail && <p>{service.detail}</p>}
                    </div>
                    <strong>
                      {service.price == null
                        ? 'Sob consulta'
                        : `R$ ${service.price.toLocaleString('pt-BR')}`}
                    </strong>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {hasPlanning && (
            <section className="profile-section profile-planning" id="planejamento">
              <h2>Mais informações</h2>
              <p>
                Consulte os horários, as formas de pagamento e a estrutura necessária
                antes de enviar sua proposta.
              </p>

              <div className="profile-planning__grid">
                {artist.weeklyHours.length > 0 && (
                  <ProfileInfoPanel
                    category="Disponibilidade"
                    icon={CalendarDays}
                    id="schedule"
                    isOpen={openInfoId === 'schedule'}
                    onToggle={toggleInfoPanel}
                    title="Dias e horários de show"
                  >
                    <dl className="profile-schedule">
                      {artist.weeklyHours.map((item) => (
                        <div key={item.day} className={item.available ? '' : 'is-unavailable'}>
                          <dt>{item.day}</dt>
                          <dd>{item.hours}</dd>
                        </div>
                      ))}
                    </dl>
                  </ProfileInfoPanel>
                )}

                {artist.paymentMethods.length > 0 && (
                  <ProfileInfoPanel
                    category="Facilidades"
                    icon={CreditCard}
                    id="payments"
                    isOpen={openInfoId === 'payments'}
                    onToggle={toggleInfoPanel}
                    title="Formas de pagamento"
                  >
                    <ul className="profile-payment-list">
                      {artist.paymentMethods.map((method) => (
                        <li key={method.name}>
                          <strong>{method.name}</strong>
                          {method.detail && <span>{method.detail}</span>}
                        </li>
                      ))}
                    </ul>
                  </ProfileInfoPanel>
                )}

                {artist.venueTypes.length > 0 && (
                  <ProfileInfoPanel
                    category="Tipos de ambiente"
                    icon={Building2}
                    id="venues"
                    isOpen={openInfoId === 'venues'}
                    onToggle={toggleInfoPanel}
                    title="Onde se apresenta"
                  >
                    <div className="profile-chip-list">
                      {artist.venueTypes.map((venue) => (
                        <span key={venue}>{venue}</span>
                      ))}
                    </div>
                  </ProfileInfoPanel>
                )}

                {hasServiceAreas && (
                  <ProfileInfoPanel
                    category="Deslocamento"
                    icon={MapPin}
                    id="service-areas"
                    isOpen={openInfoId === 'service-areas'}
                    onToggle={toggleInfoPanel}
                    title="Regiões atendidas"
                  >
                    {artist.serviceAreas.summary && (
                      <p className="profile-service-area">{artist.serviceAreas.summary}</p>
                    )}
                    <div className="profile-chip-list">
                      {artist.serviceAreas.locations.map((location) => (
                        <span key={location}>{location}</span>
                      ))}
                    </div>
                  </ProfileInfoPanel>
                )}

                {artist.infrastructure.length > 0 && (
                  <ProfileInfoPanel
                    category="Montagem"
                    icon={Zap}
                    id="infrastructure"
                    isOpen={openInfoId === 'infrastructure'}
                    onToggle={toggleInfoPanel}
                    title="Estrutura e equipamentos"
                    wide
                  >
                    <div className="profile-infrastructure">
                      {artist.infrastructure.map((item, index) => (
                        <div key={`${index}-${item.title}`}>
                          <span>{item.status}</span>
                          <div>
                            <strong>{item.title}</strong>
                            {item.detail && <p>{item.detail}</p>}
                          </div>
                        </div>
                      ))}
                    </div>
                  </ProfileInfoPanel>
                )}
              </div>
            </section>
          )}

          <section className="profile-section" id="avaliacoes">
            <div className="profile-reviews__heading">
              <div>
                <h2>Avaliações</h2>
              </div>
              {hasRating(artist) && (
                <strong aria-label={`Nota ${formatRating(artist)} de 5`}>
                  {formatRating(artist)}
                  <span aria-hidden="true">
                    {'★'.repeat(Math.round(artist.rating))}
                    <i>{'★'.repeat(5 - Math.round(artist.rating))}</i>
                  </span>
                </strong>
              )}
            </div>
            {!hasRating(artist) && (
              <p className="profile-reviews__empty">Ainda não há avaliações.</p>
            )}
            {/*
              Só quem contratou avalia, a partir de "Minhas reservas", depois do
              show concluído. Por isso aqui não há formulário.
            */}
            {artist.reviewList.length > 0 && (
              <ul className="profile-reviews__list">
                {artist.reviewList.map((review) => (
                  <li key={review.createdAt}>
                    <div>
                      <strong aria-label={`Nota ${review.rating} de 5`}>
                        {'★'.repeat(review.rating)}<span aria-hidden="true">{'★'.repeat(5 - review.rating)}</span>
                      </strong>
                      <small>
                        {[review.eventType, REVIEW_DATE.format(new Date(review.createdAt))].filter(Boolean).join(' · ')}
                      </small>
                    </div>
                    {review.comment && <p>{review.comment}</p>}
                    <small>Contratação verificada pela Feztival</small>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="profile-section profile-questions" id="perguntas">
            <h2>Pergunte antes de contratar</h2>
            <p>As respostas ficam visíveis no perfil e ajudam outros contratantes.</p>
            {artist.questions.length > 0 && (
              <ul className="profile-questions__list">
                {artist.questions.map((question) => (
                  <li key={question.id}>
                    <p className="profile-questions__question">{question.body}</p>
                    <small>{REVIEW_DATE.format(new Date(question.createdAt))}</small>
                    {question.answer ? (
                      <p className="profile-questions__answer">
                        <strong>Resposta de {artist.name}:</strong> {question.answer}
                      </p>
                    ) : (
                      <p className="profile-questions__pending">Aguardando resposta do artista.</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            <QuestionForm slug={artist.slug} />
          </section>
        </div>

        <aside className="profile-booking" ref={bookingRef}>
          <span>{priceLabel(artist)}</span>
          <strong>{formatPrice(artist)}</strong>
          <small>por apresentação</small>
          <dl>
            <div><dt>Local</dt><dd>{artist.location}</dd></div>
            {formatSetLength(artist) && (
              <div><dt>Duração</dt><dd>{formatSetLength(artist)}</dd></div>
            )}
            {hasRating(artist) && (
              <div><dt>Avaliação</dt><dd>★ {formatRating(artist)}</dd></div>
            )}
          </dl>
          {hasAgenda && <NextFreeDates slug={artist.slug} agenda={artist.agenda} now={now} />}
          <Link href={bookingHref}>
            <span className="profile-booking__cta-label">
              Pedir proposta
              {bookingDayLabel && (
                <small>{bookingDayLabel}{selectedSlot ? ` às ${selectedSlot.startLabel}` : ''}</small>
              )}
            </span>
            <span aria-hidden="true">→</span>
          </Link>
          <p>Você não paga nada para enviar uma proposta.</p>
        </aside>
      </div>

      <div className={`profile-sticky-cta${showStickyCta ? ' is-visible' : ''}`} aria-hidden={!showStickyCta}>
        <div>
          <span>
            {nextDate
              ? `Livre ${nextDate.date === now?.today ? 'hoje' : capitalize(formatDayLabel(nextDate.date, { month: 'short' }))}`
              : priceLabel(artist)}
          </span>
          <strong>{formatPrice(artist)}</strong>
        </div>
        <Link href={bookingHref} tabIndex={showStickyCta ? undefined : -1}>
          Pedir proposta <span aria-hidden="true">→</span>
        </Link>
      </div>

      <AnimatePresence>
        {activeMediaIndex !== null && (
          <MediaLightbox
            activeIndex={activeMediaIndex}
            items={artist.mediaGallery}
            key="artist-media-lightbox"
            onClose={closeMedia}
            onNext={showNextMedia}
            onPrevious={showPreviousMedia}
            returnFocusRef={mediaTriggerRef}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default ArtistProfile;
