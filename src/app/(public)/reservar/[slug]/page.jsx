import { notFound } from 'next/navigation';
import Contract from '../../../../views/Contract/Contract.jsx';
import { fetchArtistBySlug } from '../../../../lib/artistQueries.js';

/*
 * Formulário de proposta, não conteúdo de descoberta: fica fora do índice.
 * O título ainda é útil para a aba do navegador e o histórico.
 */
export async function generateMetadata({ params }) {
  const { slug } = await params;
  const artist = await fetchArtistBySlug(slug);

  if (!artist) return {};

  return {
    title: `Pedir proposta para ${artist.name}`,
    description: `Envie os detalhes do seu evento para ${artist.name}.`,
    robots: { index: false, follow: false },
  };
}

export default async function Page({ params }) {
  const { slug } = await params;
  const artist = await fetchArtistBySlug(slug);

  if (!artist) notFound();

  return <Contract artist={artist} />;
}

/*
 * ISR sem prerender no build: o build não lê o banco (a imagem Docker é
 * montada sem ele). Cada perfil é renderizado no primeiro acesso e fica em
 * cache como HTML estático — o buscador recebe a mesma página completa — e
 * revalidate atualiza os já gerados. A lista vazia é de propósito: sem
 * generateStaticParams a rota seria renderizada a cada acesso.
 */
export const revalidate = 3600;

export function generateStaticParams() {
  return [];
}
