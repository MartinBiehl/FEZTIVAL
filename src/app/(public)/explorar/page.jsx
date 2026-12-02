import Explore from '../../../views/Explore/Explore.jsx';
import { fetchArtists, fetchGenres } from '../../../lib/artistQueries.js';
import { shuffleWithDailySeed } from '../../../lib/dailyShuffle.js';

const DESCRIPTION = 'Navegue pelo catálogo de artistas do Vale do Sinos: DJs, bandas e '
  + 'músicos solo. Filtre por estilo musical e duração do show.';

export const metadata = {
  title: 'Explorar artistas — músicos, DJs e bandas em Ivoti e região',
  description: DESCRIPTION,
  alternates: { canonical: '/explorar' },
  /*
   * Sobrescreve o Open Graph do layout raiz, que descreve a landing. Sem isso,
   * um link de /explorar compartilhado mostraria o título da home.
   */
  openGraph: {
    url: '/explorar',
    title: 'Explorar artistas — músicos, DJs e bandas em Ivoti e região',
    description: DESCRIPTION,
  },
};

/*
 * Renderizada a cada acesso, no servidor (o HTML continua completo para o
 * buscador). Assim o build nao le o banco -- a imagem Docker e montada sem
 * ele --, artista recem-publicado aparece na hora e a ordem "Recomendados",
 * embaralhada por dia, vira a meia-noite sem esperar revalidacao.
 */
export const dynamic = 'force-dynamic';

export default async function Page() {
  const [artists, genres] = await Promise.all([fetchArtists(), fetchGenres()]);

  /*
   * O embaralhamento acontece AQUI, no servidor: a view é Client Component e
   * embaralhar durante a renderização faria servidor e cliente produzirem
   * ordens diferentes, quebrando a hidratação.
   */
  const recommended = shuffleWithDailySeed(artists, (artist) => artist.slug);

  return <Explore artists={recommended} genres={genres} />;
}
