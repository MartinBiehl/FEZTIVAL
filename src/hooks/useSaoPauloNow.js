import { useEffect, useState } from 'react';
import { nowInSaoPaulo } from '../lib/availability.js';

/*
 * "Agora" em Sao Paulo ({ today, minutes }), so no navegador e so depois de
 * montar. As paginas publicas sao estaticas (ISR): calcular "hoje" no render
 * congelaria a data do build e quebraria a hidratacao. Antes de montar, null --
 * quem usa mostra um estado neutro ate la. Atualiza a cada minuto, para a
 * antecedencia de 3h e o "Hoje" virarem sozinhos.
 */
export default function useSaoPauloNow() {
  const [now, setNow] = useState(null);

  useEffect(() => {
    setNow(nowInSaoPaulo());
    const timer = window.setInterval(() => setNow(nowInSaoPaulo()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return now;
}
