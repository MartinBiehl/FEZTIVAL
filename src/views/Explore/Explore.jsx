'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AnimatePresence,
  motion,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
} from 'motion/react';
import { CalendarDays, Check, ChevronDown, X } from 'lucide-react';
import ArtistCard from '../../components/ArtistCard/ArtistCard.jsx';
import ArtistPreviewModal from '../../components/ArtistPreviewModal/ArtistPreviewModal.jsx';
import DatePicker from '../../components/DatePicker/DatePicker.jsx';
import useSaoPauloNow from '../../hooks/useSaoPauloNow.js';
import {
  dayInfo, fitsAt, formatDayLabel, formatMinute, isOpenStatus, toMinutes,
} from '../../lib/availability.js';
import { addDaysIso } from '../../lib/bookingDisplay.js';
import { capitalize, nextWeekday } from '../../lib/calendarDates.js';
import { OPEN_ENDED_DURATION } from '../../lib/profileOptions.js';
import { isTimeOfDay } from '../../lib/timeOfDay.js';
import ExploreSearchBar from './ExploreSearchBar.jsx';
import InkSquid from './InkSquid.jsx';
import '../../components/Calendar/Calendar.css';
import './Explore.css';

/*
 * O filtro de distancia saiu: dependia de distanceKm, que nao existe no banco
 * por ser calculo entre duas localizacoes, e nao atributo do artista. Volta
 * quando houver busca por proximidade.
 */
const initialFilters = { price: [], city: [], duration: [], genre: [] };

/*
 * Faixas, e nao duracoes exatas: o editor oferece 1h30 e 5h, que nenhuma
 * opcao exata encontrava. O artista entra se algum servico cair na faixa.
 */
const DURATION_OPTIONS = [
  { label: 'Até 1h', value: 'ate-1h', min: 0, max: 60 },
  { label: '1h a 2h', value: '1h-2h', min: 61, max: 120 },
  { label: '2h a 3h', value: '2h-3h', min: 121, max: 180 },
  { label: 'Mais de 3h', value: 'mais-3h', min: 181, max: Infinity },
  { label: '6h+', value: '6h-mais', min: OPEN_ENDED_DURATION, max: Infinity },
];

/*
 * Faixas do preco "a partir de" do artista. "Sob consulta" e opcao propria:
 * sem preco declarado, o artista nao cairia em faixa nenhuma.
 */
const PRICE_OPTIONS = [
  { label: 'Até R$ 1.000', value: 'ate-1000', min: 0, max: 1000 },
  { label: 'R$ 1.000 a R$ 2.000', value: '1000-2000', min: 1000.01, max: 2000 },
  { label: 'R$ 2.000 a R$ 3.000', value: '2000-3000', min: 2000.01, max: 3000 },
  { label: 'Acima de R$ 3.000', value: 'acima-3000', min: 3000.01, max: Infinity },
  { label: 'Sob consulta', value: 'sob-consulta', onRequest: true },
];

function priceMatches(artist, value) {
  const range = PRICE_OPTIONS.find((option) => option.value === value);
  if (!range) return false;
  if (range.onRequest) return artist.price == null;
  return artist.price != null && artist.price >= range.min && artist.price <= range.max;
}

const SORT_VALUES = ['recommended', 'price-low', 'price-high'];

/* ?data= aceita "hoje" (link compartilhado continua valendo amanha) ou AAAA-MM-DD. */
function readDateParam(value) {
  if (value === 'hoje') return 'hoje';
  return /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? value : '';
}

/*
 * Situacao de um artista na data da busca. Com horario, ele precisa caber:
 * o show mais curto que ele oferece (ou 1h) comecando naquela hora.
 *   open     livre (inclusive parcialmente)
 *   unknown  nao informou agenda -- vai para a secao separada
 *   closed   ocupado, de folga ou fora do horario -- sai da lista
 */
function availabilityAt(artist, date, hour, now) {
  const info = dayInfo(date, artist.agenda, now);
  if (info.status === 'unknown') return { group: 'unknown', info };
  if (!isOpenStatus(info.status)) return { group: 'closed', info };
  if (hour && !fitsAt(date, hour, artist.setMinutes[0] ?? 60, artist.agenda, now)) return { group: 'closed', info };
  return { group: 'open', info };
}

/* Busca sem acento e sem caixa: "musico" encontra "Músico". */
function normalize(value) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLocaleLowerCase('pt-BR');
}

/*
 * Estado do catalogo <-> URL (?q=&categoria=&preco=&cidade=&genero=&duracao=&ordem=), para
 * o voltar do navegador e links compartilhados manterem a busca. Lido no
 * navegador depois de montar: useSearchParams exigiria Suspense, e o HTML
 * estatico desta pagina (indexado) sairia vazio.
 */
function readUrlState() {
  const params = new URLSearchParams(window.location.search);
  const list = (name) => (params.get(name) ?? '').split(',').filter(Boolean);
  return {
    search: params.get('q') ?? '',
    category: params.get('categoria') ?? '',
    filters: { price: list('preco'), city: list('cidade'), duration: list('duracao'), genre: list('genero') },
    sort: SORT_VALUES.includes(params.get('ordem')) ? params.get('ordem') : 'recommended',
    date: readDateParam(params.get('data')),
    hour: isTimeOfDay(params.get('hora')) ? params.get('hora') : '',
  };
}

function writeUrlState({ search, category, filters, sort, date, hour }) {
  const params = new URLSearchParams();
  if (search.trim()) params.set('q', search.trim());
  if (category) params.set('categoria', category);
  if (filters.price.length) params.set('preco', filters.price.join(','));
  if (filters.city.length) params.set('cidade', filters.city.join(','));
  if (filters.genre.length) params.set('genero', filters.genre.join(','));
  if (filters.duration.length) params.set('duracao', filters.duration.join(','));
  if (sort !== 'recommended') params.set('ordem', sort);
  if (date) params.set('data', date);
  if (date && hour) params.set('hora', hour);
  const query = params.toString();
  const url = `${window.location.pathname}${query ? `?${query}` : ''}`;
  if (url !== `${window.location.pathname}${window.location.search}`) {
    window.history.replaceState(window.history.state, '', url);
  }
}
const fastGlowSpring = { stiffness: 150, damping: 24, mass: 0.45 };
const slowGlowSpring = { stiffness: 65, damping: 20, mass: 0.95 };
const filterDisclosureSpring = { type: 'spring', stiffness: 240, damping: 22, mass: 0.9 };
const filterCheckSpring = { type: 'spring', stiffness: 520, damping: 30, mass: 0.7 };

function asPercentage(value) {
  return `${value * 100}%`;
}

function clamp(value, min = 0, max = 1) {
  return Math.min(max, Math.max(min, value));
}

/*
 * Grupo de filtro recolhivel. Por padrao, lista de checkboxes (group.options);
 * com children (funcao que recebe as variantes de animacao de cada opcao), o
 * grupo mostra conteudo proprio com a mesma caixa e a mesma animacao -- e o
 * caso do grupo de data.
 */
function FilterGroupDisclosure({
  group, isOpen, onChange, onToggle, selectedValues, shouldReduceMotion, children,
}) {
  const triggerId = `filter-trigger-${group.id}`;
  const contentId = `filter-content-${group.id}`;
  const transition = shouldReduceMotion ? { duration: 0 } : filterDisclosureSpring;
  const optionsVariants = shouldReduceMotion
    ? {
        closed: { height: 0, opacity: 0, transition: { duration: 0 } },
        open: { height: 'auto', opacity: 1, transition: { duration: 0 } },
      }
    : {
        closed: {
          height: 0,
          opacity: 0,
          transition: {
            height: { ...filterDisclosureSpring, delay: 0.08 },
            opacity: { duration: 0.12 },
            staggerChildren: 0.025,
            staggerDirection: -1,
          },
        },
        open: {
          height: 'auto',
          opacity: 1,
          transition: {
            height: filterDisclosureSpring,
            opacity: { duration: 0.16 },
            delayChildren: 0.08,
            staggerChildren: 0.045,
          },
        },
      };
  const optionVariants = shouldReduceMotion
    ? { closed: { opacity: 0 }, open: { opacity: 1 } }
    : {
        closed: { opacity: 0, y: 14, scale: 0.97, filter: 'blur(4px)' },
        open: {
          opacity: 1,
          y: 0,
          scale: 1,
          filter: 'blur(0px)',
          transition: filterDisclosureSpring,
        },
      };

  return (
    <motion.fieldset
      className={`explore-filter-group${isOpen ? ' is-open' : ''}`}
      layout={!shouldReduceMotion}
      transition={transition}
    >
      <legend className="sr-only">{group.label}</legend>
      <motion.button
        id={triggerId}
        className="explore-filter-group__trigger"
        type="button"
        aria-controls={contentId}
        aria-expanded={isOpen}
        onClick={() => onToggle(group.id)}
        whileHover={shouldReduceMotion ? undefined : { scale: 1.015 }}
        whileTap={shouldReduceMotion ? undefined : { scale: 0.985 }}
        transition={transition}
      >
        <span>{group.label}</span>
        <AnimatePresence initial={false} mode="popLayout">
          {selectedValues.length > 0 && (
            <motion.b
              key={selectedValues.length}
              aria-label={`${selectedValues.length} selecionado${selectedValues.length > 1 ? 's' : ''}`}
              initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.55, y: 7 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.55, y: -7 }}
              transition={shouldReduceMotion ? { duration: 0 } : filterCheckSpring}
            >
              {selectedValues.length}
            </motion.b>
          )}
        </AnimatePresence>
        <motion.span
          className="explore-filter-group__chevron"
          aria-hidden="true"
          animate={{ rotate: isOpen ? 180 : 0 }}
          transition={transition}
        >
          <ChevronDown size={18} strokeWidth={2.2} />
        </motion.span>
      </motion.button>

      <AnimatePresence initial={false}>
        {isOpen && (
          <motion.div
            id={contentId}
            className="explore-filter-group__options"
            role="group"
            aria-labelledby={triggerId}
            initial="closed"
            animate="open"
            exit="closed"
            variants={optionsVariants}
          >
            <div>
              {children ? children(optionVariants) : group.options.map((option) => {
                const selected = selectedValues.includes(option.value);

                return (
                  <motion.label
                    className={selected ? 'is-selected' : ''}
                    key={option.value}
                    variants={optionVariants}
                    whileTap={shouldReduceMotion ? undefined : { scale: 0.98 }}
                  >
                    <input
                      type="checkbox"
                      checked={selected}
                      onChange={() => onChange(group.id, option.value)}
                    />
                    <motion.span
                      className="explore-filter-group__checkbox"
                      aria-hidden="true"
                      animate={{
                        backgroundColor: selected ? '#111111' : '#fffef9',
                        borderColor: selected ? '#111111' : 'rgba(17, 17, 17, 0.25)',
                      }}
                      transition={shouldReduceMotion ? { duration: 0 } : filterCheckSpring}
                    >
                      <AnimatePresence initial={false}>
                        {selected && (
                          <motion.span
                            className="explore-filter-group__check"
                            initial={shouldReduceMotion ? false : { opacity: 0, scale: 0, rotate: -45 }}
                            animate={{ opacity: 1, scale: 1, rotate: 0 }}
                            exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0, rotate: 35 }}
                            transition={shouldReduceMotion ? { duration: 0 } : filterCheckSpring}
                          >
                            <Check size={12} strokeWidth={3} />
                          </motion.span>
                        )}
                      </AnimatePresence>
                    </motion.span>
                    {option.label}
                    {option.count != null && <small>{option.count}</small>}
                  </motion.label>
                );
              })}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.fieldset>
  );
}

/* Explosao de quadrinho, desenhada aqui: o pacote de icones nao tem uma. */
function BurstIcon({ size = 18 }) {
  return (
    <svg className="explore-today__burst" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 1.5 13.9 6.6 18.7 3.6 17.6 9 23 9.6 18.6 12.9 22 17.1 16.6 16.9 16.9 22.4 12.6 19 9.4 23.3 8.4 18 3.1 19.6 5.6 14.8 1 12 5.9 9.7 3.7 4.8 8.9 6.5Z"
        fill="currentColor"
        stroke="var(--ink)"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/*
 * Atalho em destaque no topo dos filtros: quem esta livre hoje, com +10%.
 * Liga e desliga a data "hoje" (?data=hoje).
 */
function TodayToggle({ active, disabled, onToggle, shouldReduceMotion }) {
  return (
    <motion.button
      type="button"
      className={`explore-today${active ? ' is-active' : ''}`}
      aria-pressed={active}
      disabled={disabled}
      onClick={onToggle}
      whileHover={shouldReduceMotion || disabled ? undefined : 'hover'}
      whileTap={shouldReduceMotion || disabled ? undefined : { scale: 0.97 }}
      transition={filterCheckSpring}
    >
      <motion.span
        className="explore-today__icon"
        variants={{ hover: { rotate: [0, -14, 10, 0], scale: [1, 1.18, 1] } }}
        animate={active && !shouldReduceMotion ? { rotate: [0, -14, 10, 0], scale: [1, 1.2, 1] } : undefined}
        transition={{ duration: 0.45 }}
      >
        <BurstIcon />
      </motion.span>
      <span className="explore-today__label">Disponível hoje</span>
      <b>+10%</b>
    </motion.button>
  );
}

/* Uma opcao do grupo de data, no mesmo formato das opcoes de checkbox. */
function DateOption({ label, hint, selected, disabled, onSelect, variants, shouldReduceMotion }) {
  return (
    <motion.label
      className={`${selected ? 'is-selected' : ''}${disabled ? ' is-disabled' : ''}`}
      variants={variants}
      whileTap={shouldReduceMotion || disabled ? undefined : { scale: 0.98 }}
    >
      <input type="checkbox" checked={selected} disabled={disabled} onChange={onSelect} />
      <motion.span
        className="explore-filter-group__checkbox"
        aria-hidden="true"
        animate={{
          backgroundColor: selected ? '#111111' : '#fffef9',
          borderColor: selected ? '#111111' : 'rgba(17, 17, 17, 0.25)',
        }}
        transition={shouldReduceMotion ? { duration: 0 } : filterCheckSpring}
      >
        <AnimatePresence initial={false}>
          {selected && (
            <motion.span
              className="explore-filter-group__check"
              initial={shouldReduceMotion ? false : { opacity: 0, scale: 0, rotate: -45 }}
              animate={{ opacity: 1, scale: 1, rotate: 0 }}
              exit={shouldReduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0, rotate: 35 }}
              transition={shouldReduceMotion ? { duration: 0 } : filterCheckSpring}
            >
              <Check size={12} strokeWidth={3} />
            </motion.span>
          )}
        </AnimatePresence>
      </motion.span>
      {label}
      {hint && <small>{hint}</small>}
    </motion.label>
  );
}

function Explore({ artists = [], genres = [] }) {
  const [search, setSearch] = useState('');
  // Valor do banco (dj, band, solo); vazio = todas.
  const [activeCategory, setActiveCategory] = useState('');
  const [filters, setFilters] = useState(initialFilters);
  const [sort, setSort] = useState('recommended');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [openFilterGroups, setOpenFilterGroups] = useState([]);
  const [urlRead, setUrlRead] = useState(false);
  const [selectedArtist, setSelectedArtist] = useState(null);
  // Data da busca: '' (qualquer), 'hoje' ou AAAA-MM-DD; horario opcional.
  const [date, setDate] = useState('');
  const [hour, setHour] = useState('');
  const [hourKey, setHourKey] = useState(0);
  const now = useSaoPauloNow();
  const previewTriggerRef = useRef(null);
  const heroRef = useRef(null);
  const resultsRef = useRef(null);
  const shouldReduceMotion = useReducedMotion();
  const pinkTargetX = useMotionValue(0.78);
  const pinkTargetY = useMotionValue(0.3);
  const blueTargetX = useMotionValue(0.62);
  const blueTargetY = useMotionValue(0.85);
  const pinkX = useSpring(pinkTargetX, fastGlowSpring);
  const pinkY = useSpring(pinkTargetY, fastGlowSpring);
  const blueX = useSpring(blueTargetX, slowGlowSpring);
  const blueY = useSpring(blueTargetY, slowGlowSpring);
  const pinkTranslateX = useTransform(pinkX, asPercentage);
  const pinkTranslateY = useTransform(pinkY, asPercentage);
  const blueTranslateX = useTransform(blueX, asPercentage);
  const blueTranslateY = useTransform(blueY, asPercentage);

  const activeDate = date === 'hoje' ? now?.today ?? null : date || null;
  const isToday = Boolean(activeDate && now && activeDate === now.today);
  const activeFilterCount = Object.values(filters).flat().length + (date ? 1 : 0);

  /*
   * Situacao de cada artista na data escolhida. "Hoje" so existe depois de
   * montar (pagina estatica), entao antes disso a busca por data espera.
   */
  const availability = useMemo(() => {
    if (!activeDate || !now) return null;
    return new Map(artists.map((artist) => [artist.id, availabilityAt(artist, activeDate, hour, now)]));
  }, [activeDate, artists, hour, now]);

  /* Quem continua na lista com a data: livres e quem nao informou agenda. */
  const eligible = useMemo(
    () => (availability ? artists.filter((artist) => availability.get(artist.id).group !== 'closed') : artists),
    [artists, availability],
  );

  /* Calendario da busca: quantos artistas estao livres em cada dia. */
  const getSearchDay = useCallback((day) => {
    if (!now) return {};
    if (day < now.today) return { status: 'past', disabled: true };
    const free = artists.filter((artist) => isOpenStatus(dayInfo(day, artist.agenda, now).status)).length;
    return {
      status: free ? 'available' : 'off',
      label: free === 1 ? '1 artista livre' : `${free} artistas livres`,
      badge: day === now.today && free ? '+10%' : null,
    };
  }, [artists, now]);

  /*
   * Categorias e contagens vem dos artistas reais. O banco tem 3 categorias
   * (dj, band, solo), nao as 5 de antes: "Cantor" e "Musico Solo" eram ambos
   * solo e nao podiam ser separados por query, e "Pagode" e genero, nao
   * categoria -- continua disponivel no filtro de generos.
   */
  const categories = useMemo(() => {
    const counts = new Map();
    // Com data, as contagens sao de quem esta livre (ou sem agenda) no dia.
    for (const artist of eligible) {
      const current = counts.get(artist.categoryValue) ?? { name: artist.category, count: 0 };
      counts.set(artist.categoryValue, { ...current, count: current.count + 1 });
    }
    return [
      { value: '', name: 'Todos', count: eligible.length },
      ...[...counts.entries()]
        .sort((a, b) => b[1].count - a[1].count || a[1].name.localeCompare(b[1].name, 'pt-BR'))
        .map(([value, { name, count }]) => ({ value, name, count })),
    ];
  }, [eligible]);

  /*
   * Generos vem do catalogo do banco, nao de uma lista fixa. So entram os que
   * tem artista: escolher um genero vazio levaria direto a zero resultados.
   */
  const filterGroups = useMemo(() => {
    const genreCounts = new Map();
    const cityCounts = new Map();
    for (const artist of artists) {
      for (const genre of artist.genres) genreCounts.set(genre, (genreCounts.get(genre) ?? 0) + 1);
      for (const city of artist.cities ?? []) cityCounts.set(city, (cityCounts.get(city) ?? 0) + 1);
    }
    const priceOptions = PRICE_OPTIONS
      .map((option) => ({ ...option, count: artists.filter((artist) => priceMatches(artist, option.value)).length }))
      .filter((option) => option.count > 0);
    return [
      { id: 'price', label: 'Preço', options: priceOptions },
      {
        // Cidade base ou atendida: quem mora em Ivoti e toca em Novo Hamburgo aparece nas duas.
        id: 'city',
        label: 'Cidade do evento',
        options: [...cityCounts.entries()]
          .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
          .map(([city, count]) => ({ label: city, value: city, count })),
      },
      { id: 'duration', label: 'Tempo de set', options: DURATION_OPTIONS },
      {
        id: 'genre',
        label: 'Gênero musical',
        options: genres
          .filter((genre) => genreCounts.has(genre.name))
          .map((genre) => ({ label: genre.name, value: genre.name, count: genreCounts.get(genre.name) })),
      },
    ].filter((group) => group.options.length > 0);
  }, [artists, genres]);

  useEffect(() => {
    const state = readUrlState();
    setSearch(state.search);
    setActiveCategory(state.category);
    setFilters(state.filters);
    setSort(state.sort);
    setDate(state.date);
    setHour(state.date ? state.hour : '');
    setHourKey((key) => key + 1);
    setUrlRead(true);
  }, []);

  useEffect(() => {
    // Antes de ler a URL, o estado ainda e o padrao e apagaria os parametros.
    if (!urlRead) return;
    writeUrlState({ search, category: activeCategory, filters, sort, date, hour });
  }, [activeCategory, date, filters, hour, search, sort, urlRead]);

  /* Todos os filtros menos a data: base da lista e das datas sugeridas. */
  const baseResults = useMemo(() => {
    const query = normalize(search.trim());
    return artists.filter((artist) => {
      const searchMatches = !query || [
        artist.name,
        artist.category,
        artist.location,
        ...artist.genres,
      ].filter(Boolean).some((value) => normalize(value).includes(query));
      const categoryMatches = !activeCategory || artist.categoryValue === activeCategory;
      const durationMatches = !filters.duration.length || filters.duration.some((value) => {
        const range = DURATION_OPTIONS.find((option) => option.value === value);
        return range && artist.setMinutes.some((minutes) => minutes >= range.min && minutes <= range.max);
      });
      const genreMatches = !filters.genre.length || filters.genre.some(
        (genre) => artist.genres.includes(genre),
      );
      const priceFilterMatches = !filters.price.length || filters.price.some((value) => priceMatches(artist, value));
      const cityMatches = !filters.city.length || filters.city.some((city) => (artist.cities ?? []).includes(city));
      return searchMatches && categoryMatches && durationMatches && genreMatches && priceFilterMatches && cityMatches;
    });
  }, [activeCategory, artists, filters, search]);

  const results = useMemo(() => {
    const filtered = availability
      ? baseResults.filter((artist) => availability.get(artist.id).group !== 'closed')
      : baseResults;

    /*
     * "Recomendados" preserva a ordem que o servidor entregou -- embaralhada
     * com semente diaria. Ordenar aqui por nota nao funciona mais: nenhum
     * artista tem avaliacao, entao a comparacao daria sempre zero.
     *
     * Preco nulo ("sob consulta") vai para o fim das duas ordenacoes de preco,
     * em vez de ser tratado como zero.
     */
    const byPrice = (a, b, direction) => {
      if (a.price == null && b.price == null) return 0;
      if (a.price == null) return 1;
      if (b.price == null) return -1;
      return direction * (a.price - b.price);
    };

    if (sort === 'price-low') return [...filtered].sort((a, b) => byPrice(a, b, 1));
    if (sort === 'price-high') return [...filtered].sort((a, b) => byPrice(a, b, -1));
    return filtered;
  }, [availability, baseResults, sort]);

  /* Com data: livres primeiro; quem nao informou agenda numa secao propria, no fim. */
  const openResults = availability ? results.filter((artist) => availability.get(artist.id).group === 'open') : results;
  const unknownResults = availability ? results.filter((artist) => availability.get(artist.id).group === 'unknown') : [];

  /*
   * Sem ninguem livre: sugere os dias proximos com mais gente livre, com os
   * mesmos filtros (menos a data).
   */
  const nearbyDates = useMemo(() => {
    if (!activeDate || !now || openResults.length) return [];
    const options = [];
    for (let offset = -3; offset <= 7; offset += 1) {
      const day = addDaysIso(activeDate, offset);
      if (day < now.today || day === activeDate) continue;
      const count = baseResults.filter((artist) => availabilityAt(artist, day, hour, now).group === 'open').length;
      if (count) options.push({ date: day, count });
    }
    return options.sort((a, b) => b.count - a.count || a.date.localeCompare(b.date)).slice(0, 4)
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [activeDate, baseResults, hour, now, openResults.length]);

  /* Data escolhida no calendario: hoje vira "hoje" na URL. */
  function chooseDate(value) {
    setDate(value && now && value === now.today ? 'hoje' : value);
    if (!value) {
      setHour('');
      setHourKey((key) => key + 1);
    }
  }

  /*
   * A barra do hero e um rascunho: o que se escolhe nela so filtra a grade ao
   * clicar em "Buscar" (ou Enter). Os filtros da lateral continuam valendo na
   * hora. Quando a busca aplicada muda por fora (lateral, "Limpar tudo", URL),
   * o rascunho acompanha.
   */
  const heroCity = filters.city.length === 1 ? filters.city[0] : '';
  const [draft, setDraft] = useState({ search: '', date: '', hour: '', city: '' });
  useEffect(() => {
    setDraft({ search, date, hour, city: heroCity });
    setHourKey((key) => key + 1);
  }, [search, date, hour, heroCity]);

  const draftDate = draft.date === 'hoje' ? now?.today ?? '' : draft.date;
  const draftDirty = draft.search.trim() !== search.trim() || draft.date !== date
    || (draft.date && draft.hour !== hour) || draft.city !== heroCity;

  function applySearch(overrides = {}) {
    const next = { ...draft, ...overrides };
    setSearch(next.search);
    setDate(next.date);
    setHour(next.date ? next.hour : '');
    // So mexe na cidade se ela mudou na barra: varias cidades marcadas na lateral aparecem ali como "Qualquer".
    if (next.city !== heroCity) {
      setFilters((current) => ({ ...current, city: next.city ? [next.city] : [] }));
    }
    resultsRef.current?.scrollIntoView({ behavior: shouldReduceMotion ? 'auto' : 'smooth', block: 'start' });
  }

  const dateLabel = activeDate
    ? (isToday ? 'hoje' : formatDayLabel(activeDate))
    : null;

  function toggleFilter(group, value) {
    setFilters((current) => ({
      ...current,
      [group]: current[group].includes(value)
        ? current[group].filter((item) => item !== value)
        : [...current[group], value],
    }));
  }

  function toggleFilterGroup(groupId) {
    setOpenFilterGroups((current) => (
      current.includes(groupId)
        ? current.filter((id) => id !== groupId)
        : [...current, groupId]
    ));
  }

  /*
   * No celular os filtros ocupam a tela inteira: abrem com todos os grupos
   * expandidos, para nao custar um toque a mais por grupo.
   */
  function openMobileFilters() {
    setOpenFilterGroups(['date', ...filterGroups.map((group) => group.id)]);
    setFiltersOpen(true);
  }

  function clearAll() {
    setSearch('');
    setActiveCategory('');
    setFilters(initialFilters);
    setDate('');
    setHour('');
    setHourKey((key) => key + 1);
  }

  const openPreview = useCallback((artist, triggerElement) => {
    previewTriggerRef.current = triggerElement;
    setSelectedArtist(artist);
  }, []);

  const closePreview = useCallback(() => {
    setSelectedArtist(null);
  }, []);

  function followPointer(event) {
    const hasPreciseHover = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
    if (shouldReduceMotion || event.pointerType !== 'mouse' || !hasPreciseHover) return;

    const bounds = event.currentTarget.getBoundingClientRect();
    const x = clamp((event.clientX - bounds.left) / bounds.width);
    const y = clamp((event.clientY - bounds.top) / bounds.height);

    pinkTargetX.set(x);
    pinkTargetY.set(y);
    blueTargetX.set(clamp(x - 0.07));
    blueTargetY.set(clamp(y + 0.1));
  }

  return (
    <div className="explore-page">
      <section className="explore-hero" ref={heroRef} onPointerMove={followPointer}>
        <InkSquid areaRef={heroRef} />
        <motion.span
          className="explore-hero__glow explore-hero__glow--pink"
          aria-hidden="true"
          style={{ x: pinkTranslateX, y: pinkTranslateY }}
        />
        <motion.span
          className="explore-hero__glow explore-hero__glow--blue"
          aria-hidden="true"
          style={{ x: blueTranslateX, y: blueTranslateY }}
        />
        <div className="page-container">
          <h1>Encontre o som<br /><span>do seu momento.</span></h1>
          {/*
            Busca por data em destaque: quem organiza um evento comeca pela data.
            Os campos sao um rascunho; a grade so muda ao clicar em "Buscar".
          */}
          <ExploreSearchBar
            search={draft.search}
            onSearch={(value) => setDraft((current) => ({ ...current, search: value }))}
            date={draftDate}
            onDate={(value) => setDraft((current) => ({
              ...current,
              date: value && now && value === now.today ? 'hoje' : value,
            }))}
            hour={draft.hour}
            onHour={(value) => setDraft((current) => ({ ...current, hour: value }))}
            hourKey={hourKey}
            city={draft.city}
            cities={filterGroups.find((group) => group.id === 'city')?.options.map((option) => option.value) ?? []}
            onCity={(value) => setDraft((current) => ({ ...current, city: value }))}
            today={now?.today}
            getDay={getSearchDay}
            dirty={draftDirty}
            onSubmit={() => applySearch()}
          />
          <div className="explore-suggestions">
            <span>Experimente:</span>
            {['DJ', 'MPB', 'Pagode', 'Rock'].map((suggestion) => (
              <button
                key={suggestion}
                type="button"
                onClick={() => applySearch({ search: suggestion })}
              >
                {suggestion}
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="explore-content page-container" ref={resultsRef}>
        <div className="explore-categories" role="group" aria-label="Categorias de artistas">
          {categories.map((category) => (
            <button
              className={category.value === activeCategory ? 'active' : ''}
              key={category.value || 'todos'}
              type="button"
              aria-pressed={category.value === activeCategory}
              onClick={() => setActiveCategory(category.value)}
            >
              {category.name} <span>{category.count}</span>
            </button>
          ))}
        </div>

        <div className="explore-toolbar">
          <div>
            {activeDate && availability ? (
              <>
                <strong>
                  {openResults.length === 1 ? '1 artista livre' : `${openResults.length} artistas livres`}
                </strong>
                <span>
                  {dateLabel}{hour ? `, a partir das ${formatMinute(toMinutes(hour))}` : ''}
                  {isToday && ' · valores com +10%'}
                </span>
              </>
            ) : (
              <>
                <strong>
                  {results.length === 1 ? '1 artista encontrado' : `${results.length} artistas encontrados`}
                </strong>
                <span>em Ivoti e região</span>
              </>
            )}
          </div>
          <button
            className="explore-mobile-filter"
            type="button"
            aria-controls="explore-filters-panel"
            aria-expanded={filtersOpen}
            onClick={openMobileFilters}
          >
            Filtros {activeFilterCount > 0 && <b>{activeFilterCount}</b>}
          </button>
          <label>
            <span>Ordenar por</span>
            <select value={sort} onChange={(event) => setSort(event.target.value)}>
              <option value="recommended">Recomendados</option>
              {/*
                "Melhor avaliação" saiu: nenhum artista tem nota ainda, então a
                opção não reordenaria nada. Volta quando houver avaliações.
              */}
              <option value="price-low">Menor preço</option>
              <option value="price-high">Maior preço</option>
            </select>
          </label>
        </div>

        <div className="explore-layout">
          <aside
            id="explore-filters-panel"
            className={`explore-filters${filtersOpen ? ' explore-filters--open' : ''}`}
          >
            <div className="explore-filters__heading">
              <strong>Filtros</strong>
              <button type="button" onClick={clearAll}>Limpar tudo</button>
              <button
                className="explore-filters__close"
                type="button"
                aria-label="Fechar filtros"
                onClick={() => setFiltersOpen(false)}
              >
                <X size={20} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
            <TodayToggle
              active={date === 'hoje'}
              disabled={!now}
              onToggle={() => chooseDate(date === 'hoje' ? '' : now.today)}
              shouldReduceMotion={shouldReduceMotion}
            />
            <FilterGroupDisclosure
              group={{ id: 'date', label: 'Data do evento' }}
              isOpen={openFilterGroups.includes('date')}
              onToggle={toggleFilterGroup}
              selectedValues={date && date !== 'hoje' ? [date] : []}
              shouldReduceMotion={shouldReduceMotion}
            >
              {(variants) => {
                const tomorrow = now ? addDaysIso(now.today, 1) : null;
                const saturday = now ? nextWeekday(now.today, 6) : null;
                const quick = [
                  { key: 'amanha', label: 'Amanhã', value: tomorrow },
                  ...(saturday && saturday !== tomorrow
                    ? [{ key: 'sabado', label: 'Sábado', hint: `${saturday.slice(8)}/${saturday.slice(5, 7)}`, value: saturday }]
                    : []),
                ];
                const otherDate = activeDate && date !== 'hoje' && !quick.some((item) => item.value === activeDate);
                return (
                  <>
                    {quick.map((item) => (
                      <DateOption
                        key={item.key}
                        label={item.label}
                        hint={item.hint}
                        selected={Boolean(item.value && activeDate === item.value && date !== 'hoje')}
                        disabled={!item.value}
                        onSelect={() => chooseDate(activeDate === item.value ? '' : item.value)}
                        variants={variants}
                        shouldReduceMotion={shouldReduceMotion}
                      />
                    ))}
                    <motion.div className="explore-filter-group__date" variants={variants}>
                      <DatePicker
                        value={otherDate ? activeDate : ''}
                        onChange={chooseDate}
                        today={now?.today}
                        getDay={getSearchDay}
                        label="Data do evento"
                        placeholder="Outra data"
                        clearable
                        quickPicks={false}
                      />
                    </motion.div>
                  </>
                );
              }}
            </FilterGroupDisclosure>
            {filterGroups.map((group) => (
              <FilterGroupDisclosure
                group={group}
                isOpen={openFilterGroups.includes(group.id)}
                key={group.id}
                onChange={toggleFilter}
                onToggle={toggleFilterGroup}
                selectedValues={filters[group.id]}
                shouldReduceMotion={shouldReduceMotion}
              />
            ))}
            <button
              className="explore-filters__apply"
              type="button"
              onClick={() => setFiltersOpen(false)}
            >
              {openResults.length === 1 ? 'Ver 1 resultado' : `Ver ${openResults.length} resultados`}
            </button>
          </aside>

          <div>
            {openResults.length > 0 && (
              <div className="explore-grid">
                {openResults.map((artist) => (
                  <ArtistCard
                    artist={artist}
                    key={artist.id}
                    onPreview={openPreview}
                    availability={availability?.get(artist.id).info ?? null}
                    isToday={isToday}
                  />
                ))}
              </div>
            )}

            {openResults.length === 0 && (
              <div className="explore-empty">
                <span aria-hidden="true">{activeDate ? <CalendarDays size={30} /> : '♫'}</span>
                <h2>{activeDate ? `Ninguém livre ${dateLabel === 'hoje' ? 'hoje' : `em ${dateLabel}`} com esses filtros.` : 'Nenhum artista por aqui ainda.'}</h2>
                <p>
                  {activeDate
                    ? (nearbyDates.length ? 'Que tal um dia perto? Estes têm artistas livres:' : 'Tente outra data ou remova algum filtro.')
                    : 'Tente remover algum filtro ou buscar por outro estilo.'}
                </p>
                {nearbyDates.length > 0 && (
                  <div className="explore-empty__dates">
                    {nearbyDates.map((option) => (
                      <button key={option.date} type="button" onClick={() => chooseDate(option.date)}>
                        <strong>{capitalize(formatDayLabel(option.date, { month: 'short' }))}</strong>
                        <span>{option.count === 1 ? '1 livre' : `${option.count} livres`}</span>
                      </button>
                    ))}
                  </div>
                )}
                <button type="button" onClick={clearAll}>Ver todos os artistas</button>
              </div>
            )}

            {unknownResults.length > 0 && (
              <section className="explore-unknown" aria-labelledby="explore-unknown-title">
                <div className="explore-unknown__heading">
                  <h2 id="explore-unknown-title">Agenda não informada</h2>
                  <p>Estes artistas ainda não marcaram a agenda. Pergunte pela data na proposta.</p>
                </div>
                <div className="explore-grid">
                  {unknownResults.map((artist) => (
                    <ArtistCard artist={artist} key={artist.id} onPreview={openPreview} isToday={isToday} />
                  ))}
                </div>
              </section>
            )}
          </div>
        </div>
      </section>

      <AnimatePresence>
        {selectedArtist && (
          <ArtistPreviewModal
            artist={selectedArtist}
            date={activeDate}
            key={selectedArtist.id}
            onClose={closePreview}
            returnFocusRef={previewTriggerRef}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

export default Explore;
