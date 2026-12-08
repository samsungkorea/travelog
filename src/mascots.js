// travelog 캐릭터들 (인라인 SVG)
// pin=다녀옴, home=살아봄, balloon=가고 싶음, eraser=지우개

const eyes = (x1, x2, y, pupil) => `
  <g class="eyes">
    <circle cx="${x1}" cy="${y}" r="5.4" fill="#fff"/><circle cx="${x2}" cy="${y}" r="5.4" fill="#fff"/>
    <g class="pupils"><circle cx="${x1}" cy="${y}" r="3.3" fill="${pupil}"/><circle cx="${x2}" cy="${y}" r="3.3" fill="${pupil}"/></g>
  </g>`;

const BODY = {
  pin: `<path fill="url(#mg-pin)" d="M24 3.5C14.3 3.5 6.5 11 6.5 20.4c0 11.6 12 20.5 15.6 24.3a2.6 2.6 0 0 0 3.8 0c3.6-3.8 15.6-12.7 15.6-24.3C41.500 11 33.7 3.500 24 3.500z"/>
    ${eyes(18.2, 29.8, 20.5, '#0B3FA8')}
    <path d="M22.300 28.200q1.700 1.800 3.400 0" stroke="#0B3FA8" stroke-width="1.600" fill="none" stroke-linecap="round"/>`,
  home: `<path fill="url(#mg-home)" d="M20.900 5.300a4.500 4.500 0 0 1 6.200 0l14 13.600a7 7 0 0 1 2.100 5V37a7 7 0 0 1-7 7H11.800a7 7 0 0 1-7-7V23.900a7 7 0 0 1 2.100-5z"/>
    <rect x="32" y="6.500" width="6" height="10" rx="2.500" fill="url(#mg-home)"/>
    ${eyes(18.2, 29.8, 27.5, '#4B22C4')}
    <path d="M22 35.500h4" stroke="#4B22C4" stroke-width="1.600" stroke-linecap="round"/>`,
  balloon: `<path fill="url(#mg-balloon)" d="M24 3.500c9.700 0 16.800 7 16.800 15.900 0 7.400-5.300 12.700-10.300 16.300a3 3 0 0 1-1.700.6h-9.600a3 3 0 0 1-1.700-.6C12.500 32.100 7.200 26.800 7.200 19.400 7.200 10.500 14.300 3.500 24 3.500z"/>
    <rect x="18.500" y="38.500" width="11" height="6.500" rx="2.600" fill="#F5A800"/>
    ${eyes(18.2, 29.8, 18.5, '#C77700')}
    <path d="M21.800 26.200q2.200 2.400 4.400 0" stroke="#C77700" stroke-width="1.600" fill="none" stroke-linecap="round"/>`,
  eraser: `<g transform="rotate(-10 24 24)"><rect x="6" y="12" width="36" height="25" rx="9" fill="url(#mg-eraser)"/>
    <g class="eyes"><path d="M14.500 24.500q3.200 2.600 6.400 0M27.100 24.500q3.200 2.600 6.400 0" stroke="#fff" stroke-width="2.400" fill="none" stroke-linecap="round"/></g></g>`,
};

export const KIND_OF = { visited: 'pin', lived: 'home', want: 'balloon', erase: 'eraser' };

/** @param {'pin'|'home'|'balloon'|'eraser'} kind */
export function mascot(kind, size = 24, cls = '') {
  return `<svg class="mascot m-${kind} ${cls}" width="${size}" height="${size}" viewBox="0 0 48 48" aria-hidden="true">${BODY[kind]}</svg>`;
}

/** 4꼭지 반짝이 */
export function sparkle(size = 16, color = '#1570EF', cls = '') {
  return `<svg class="sparkle ${cls}" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path fill="${color}" d="M12 1.500c.9 5.600 3.400 8.200 9 9.100.7.100.7 1.100 0 1.200-5.600.900-8.100 3.500-9 9.100-.1.700-1.100.7-1.200 0-.9-5.600-3.400-8.200-9-9.100-.7-.1-.7-1.100 0-1.200 5.600-.9 8.100-3.500 9-9.100.1-.7 1.100-.7 1.200 0z"/></svg>`;
}

/** 캐릭터 눈동자가 포인터를 따라가게 */
export function trackEyes() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || matchMedia('(hover: none)').matches) return;
  let raf = 0;
  let pos = null;
  addEventListener(
    'pointermove',
    (e) => {
      pos = [e.clientX, e.clientY];
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        for (const g of document.querySelectorAll('.track .pupils')) {
          const r = g.ownerSVGElement.getBoundingClientRect();
          if (!r.width) continue;
          const dx = pos[0] - (r.left + r.width / 2);
          const dy = pos[1] - (r.top + r.height / 2);
          const d = Math.hypot(dx, dy) || 1;
          const k = Math.min(1.9, d / 60);
          g.style.transform = `translate(${(dx / d) * k}px, ${(dy / d) * k}px)`;
        }
      });
    },
    { passive: true },
  );
}
