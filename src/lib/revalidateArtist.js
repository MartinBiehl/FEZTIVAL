import 'server-only';
import { revalidatePath } from 'next/cache';

/*
 * Perfil, formulario de proposta, catalogo e areas do artista saem do cache.
 * Chamado quando o perfil muda e quando a agenda muda -- inclusive por uma
 * reserva que passa a ocupar (ou deixa de ocupar) um horario: o /explorar e o
 * perfil tem ISR de 1h e mostrariam disponibilidade velha.
 */
export function revalidateArtistPages(slug) {
  if (slug) {
    revalidatePath(`/artista/${slug}`);
    revalidatePath(`/reservar/${slug}`);
  }
  revalidatePath('/explorar');
  revalidatePath('/painel');
  revalidatePath('/painel/perfil');
  revalidatePath('/painel/agenda');
}
