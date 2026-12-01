import { useEffect, useState } from 'react';

/*
 * true enquanto a media query casa. No servidor e no primeiro render vale
 * `initial`, para o HTML estatico e a hidratacao baterem; o valor real chega
 * logo depois de montar.
 */
export default function useMediaQuery(query, initial = false) {
  const [matches, setMatches] = useState(initial);

  useEffect(() => {
    const media = window.matchMedia(query);
    const update = () => setMatches(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, [query]);

  return matches;
}
