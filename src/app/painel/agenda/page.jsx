import { redirect } from 'next/navigation';
import ArtistAgenda from '../../../views/ArtistAgenda/ArtistAgenda.jsx';
import { getCurrentUser } from '../../../lib/auth.js';
import { fetchArtistAgenda } from '../../../lib/agendaQueries.js';
import { todayIso } from '../../../lib/bookingDisplay.js';

export const metadata = {
  title: 'Agenda',
  description: 'Marque folgas e horários especiais e veja seus shows no calendário.',
  robots: { index: false, follow: false },
};

/*
 * Rota dinamica (le a sessao): "hoje" pode vir do servidor sem risco de
 * congelar no build. Mesmas regras de acesso do /painel.
 */
export default async function Page() {
  const user = await getCurrentUser();
  if (!user) redirect('/entrar?next=/painel/agenda');

  const agenda = await fetchArtistAgenda(user.id);
  if (!agenda) redirect('/minhas-reservas');

  return <ArtistAgenda {...agenda} today={todayIso()} />;
}
