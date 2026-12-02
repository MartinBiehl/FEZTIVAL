import { formatSlotShort, isOpenStatus } from '../../lib/availability.js';
import './AvailabilityBadge.css';

/*
 * Selo de disponibilidade do cartao e da previa: "Livre · 21h–3h" ou
 * "Hoje · +10% · 21h–3h". Recebe o resultado de dayInfo/publicDayState; fora
 * dos estados livres nao mostra nada. O ponto pulsa so em "hoje" (e para com
 * prefers-reduced-motion, pelo reset global).
 */
export default function AvailabilityBadge({ info, isToday = false, className = '' }) {
  if (!info || !isOpenStatus(info.status)) return null;
  const first = info.free[0];
  const more = info.free.length > 1 ? ` +${info.free.length - 1}` : '';
  return (
    <span className={`availability-badge${isToday ? ' availability-badge--today' : ''} ${className}`}>
      <span className="availability-badge__dot" aria-hidden="true" />
      {isToday ? 'Hoje · +10%' : 'Livre'}
      {first && <span className="availability-badge__time">· {formatSlotShort(first)}{more}</span>}
    </span>
  );
}
