function starPath(cx, cy, rOuter, rInner, points = 5, rot = -Math.PI / 2) {
  const pts = [];
  for (let i = 0; i < points * 2; i++) {
    const r = i % 2 === 0 ? rOuter : rInner;
    const a = rot + (i * Math.PI) / points;
    pts.push(`${(cx + Math.cos(a) * r).toFixed(1)},${(cy + Math.sin(a) * r).toFixed(1)}`);
  }
  return `M${pts.join(' L')} Z`;
}

function sunRays(cx, cy, rOuter, rInner, count = 12) {
  const paths = [];
  const halfAngle = Math.PI / (count * 1.9);
  for (let i = 0; i < count; i++) {
    const a = (i * 2 * Math.PI) / count - Math.PI / 2;
    const x1 = cx + Math.cos(a - halfAngle) * rInner;
    const y1 = cy + Math.sin(a - halfAngle) * rInner;
    const x2 = cx + Math.cos(a) * rOuter;
    const y2 = cy + Math.sin(a) * rOuter;
    const x3 = cx + Math.cos(a + halfAngle) * rInner;
    const y3 = cy + Math.sin(a + halfAngle) * rInner;
    paths.push(`M${x1.toFixed(1)},${y1.toFixed(1)} L${x2.toFixed(1)},${y2.toFixed(1)} L${x3.toFixed(1)},${y3.toFixed(1)} Z`);
  }
  return paths.join(' ');
}

const BADGE_SPECS = {
  CSK: {
    outer: '#0B4EA2',
    inner: '#FFD100',
    text: '#0B4EA2',
    fontSize: 30,
    emblem: `
      <path d="${starPath(100, 74, 37, 26, 16)}" fill="#0B4EA2"/>
      <circle cx="85" cy="57" r="4.5" fill="#0B4EA2"/>
      <circle cx="115" cy="57" r="4.5" fill="#0B4EA2"/>
      <circle cx="100" cy="75" r="20" fill="#FFD100"/>
      <circle cx="86" cy="58" r="2.6" fill="#FFD100"/>
      <circle cx="114" cy="58" r="2.6" fill="#FFD100"/>
      <ellipse cx="92" cy="70" rx="3" ry="4.5" fill="#0B4EA2"/>
      <ellipse cx="108" cy="70" rx="3" ry="4.5" fill="#0B4EA2"/>
      <polygon points="95,78 105,78 100,83" fill="#0B4EA2"/>
      <path d="M100,83 L100,87 M92,88 Q96,92 100,87 Q104,92 108,88" stroke="#0B4EA2" stroke-width="2.6" stroke-linecap="round" fill="none"/>
    `,
  },
  MI: {
    outer: '#C7A030',
    inner: '#004B9B',
    text: '#FFFFFF',
    fontSize: 30,
    emblem: `
      <circle cx="100" cy="44" r="7.5" fill="none" stroke="#FFFFFF" stroke-width="5.5"/>
      <line x1="100" y1="51" x2="100" y2="106" stroke="#FFFFFF" stroke-width="6.5" stroke-linecap="round"/>
      <line x1="80" y1="64" x2="120" y2="64" stroke="#FFFFFF" stroke-width="6.5" stroke-linecap="round"/>
      <path d="M72,88 Q100,122 128,88" fill="none" stroke="#FFFFFF" stroke-width="6.5" stroke-linecap="round"/>
      <polygon points="65,91 74,77 81,92" fill="#FFFFFF"/>
      <polygon points="135,91 126,77 119,92" fill="#FFFFFF"/>
    `,
  },
  RCB: {
    outer: '#181818',
    inner: '#C8102E',
    text: '#F4C842',
    fontSize: 30,
    emblem: `
      <path d="M64,53 L83,75 L100,43 L117,75 L136,53 L130,97 L70,97 Z" fill="#F4C842"/>
      <circle cx="64" cy="52" r="5" fill="#F4C842"/>
      <circle cx="100" cy="42" r="5.5" fill="#F4C842"/>
      <circle cx="136" cy="52" r="5" fill="#F4C842"/>
      <circle cx="80" cy="84" r="3.6" fill="#C8102E"/>
      <circle cx="100" cy="80" r="4.5" fill="#C8102E"/>
      <circle cx="120" cy="84" r="3.6" fill="#C8102E"/>
      <rect x="68" y="101" width="64" height="8" rx="3" fill="#F4C842"/>
    `,
  },
  KKR: {
    outer: '#C7A030',
    inner: '#351C5B',
    text: '#C7A030',
    fontSize: 30,
    emblem: `
      <g stroke="#C7A030" stroke-width="6.5" stroke-linecap="round">
        <line x1="72" y1="44" x2="128" y2="106"/>
        <line x1="128" y1="44" x2="72" y2="106"/>
      </g>
      <circle cx="71" cy="107" r="4.5" fill="#C7A030"/>
      <circle cx="129" cy="107" r="4.5" fill="#C7A030"/>
      <path d="M77,50 L123,50 L123,78 Q123,98 100,108 Q77,98 77,78 Z" fill="#C7A030" stroke="#351C5B" stroke-width="2.5"/>
      <path d="M83,56 L117,56 L117,77 Q117,92 100,101 Q83,92 83,77 Z" fill="none" stroke="#351C5B" stroke-width="2.5"/>
      <path d="${starPath(100, 75, 11.5, 4.8, 5)}" fill="#351C5B"/>
    `,
  },
  SRH: {
    outer: '#181818',
    inner: '#FF7A1A',
    text: '#181818',
    fontSize: 30,
    emblem: `
      <path d="${sunRays(100, 75, 41, 24, 12)}" fill="#181818"/>
      <circle cx="100" cy="75" r="22" fill="#181818"/>
      <circle cx="100" cy="75" r="18" fill="#FF7A1A"/>
      <circle cx="100" cy="75" r="13.5" fill="#181818"/>
    `,
  },
  DC: {
    outer: '#E51B23',
    inner: '#10419B',
    text: '#FFFFFF',
    fontSize: 30,
    emblem: `
      <rect x="76" y="42" width="48" height="7" fill="#FFFFFF"/>
      <rect x="69" y="49" width="62" height="10" fill="#FFFFFF"/>
      <rect x="74" y="59" width="52" height="45" fill="#FFFFFF"/>
      <path d="M88,104 L88,79 A12,12 0 0,1 112,79 L112,104 Z" fill="#10419B"/>
      <rect x="67" y="104" width="66" height="6" fill="#FFFFFF"/>
    `,
  },
  PBKS: {
    outer: '#B8BCC0',
    inner: '#DD1D2B',
    text: '#FFFFFF',
    fontSize: 27,
    emblem: `
      <path d="${starPath(100, 44, 8.5, 3.6, 5)}" fill="#FFFFFF"/>
      <g fill="#FFFFFF" stroke="#FFFFFF" stroke-linecap="round">
        <path d="M74,47 L81,47 L123,97 L117,102 L74,53 Z"/>
        <path d="M126,47 L119,47 L77,97 L83,102 L126,53 Z"/>
        <line x1="112" y1="103" x2="127" y2="90" stroke-width="5"/>
        <line x1="88" y1="103" x2="73" y2="90" stroke-width="5"/>
        <line x1="119" y1="97" x2="127" y2="105" stroke-width="5.5"/>
        <line x1="81" y1="97" x2="73" y2="105" stroke-width="5.5"/>
      </g>
      <circle cx="128" cy="106" r="4" fill="#FFFFFF"/>
      <circle cx="72" cy="106" r="4" fill="#FFFFFF"/>
    `,
  },
  RR: {
    outer: '#22439E',
    inner: '#EC1382',
    text: '#FFFFFF',
    fontSize: 30,
    emblem: `
      <polygon points="87,51 100,38 113,51" fill="#FFFFFF"/>
      <rect x="87" y="51" width="26" height="22" fill="#FFFFFF"/>
      <rect x="97" y="55" width="6" height="10" rx="3" fill="#EC1382"/>
      <path d="M68,107 L68,66 L74,66 L74,71 L79,71 L79,66 L85,66 L85,71 L115,71 L115,66 L121,66 L121,71 L126,71 L126,66 L136,66 L136,75 L131,75 L131,107 Z" fill="#FFFFFF"/>
      <path d="M90,107 L90,87 A10,10 0 0,1 110,87 L110,107 Z" fill="#EC1382"/>
    `,
  },
  GT: {
    outer: '#C3A06A',
    inner: '#171E30',
    text: '#C3A06A',
    fontSize: 30,
    emblem: `
      <polygon points="55,108 84,50 113,108" fill="#C3A06A"/>
      <polygon points="94,108 116,69 138,108" fill="#C3A06A"/>
      <polygon points="84,50 74,70 79,67 84,72 89,67 94,70" fill="#FFFFFF"/>
      <polygon points="116,69 109,81 113,79 116,82 119,79 123,81" fill="#FFFFFF"/>
    `,
  },
  LSG: {
    outer: '#F58200',
    inner: '#0E3C7D',
    text: '#FFFFFF',
    fontSize: 29,
    emblem: `
      <circle cx="100" cy="74" r="34" fill="none" stroke="#FFFFFF" stroke-width="5"/>
      <polygon points="105,43 84,78 98,78 92,106 117,70 101,70" fill="#FFFFFF"/>
    `,
  },
};

export function badgeSvgMarkup(id) {
  const spec = BADGE_SPECS[id];
  if (!spec) return null;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200" width="200" height="200">
    <circle cx="100" cy="100" r="100" fill="${spec.outer}"/>
    <circle cx="100" cy="100" r="85" fill="${spec.inner}"/>
    <circle cx="100" cy="100" r="78.5" fill="none" stroke="${spec.outer}" stroke-width="2.5"/>
    ${spec.emblem}
    <text x="100" y="155" text-anchor="middle" font-family="Inter, Arial, Helvetica, sans-serif" font-weight="900" font-size="${spec.fontSize}" letter-spacing="2" fill="${spec.text}">${id}</text>
  </svg>`;
}

const dataUrlCache = {};
export function badgeDataUrl(id) {
  if (!BADGE_SPECS[id]) return null;
  if (!dataUrlCache[id]) {
    dataUrlCache[id] = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(badgeSvgMarkup(id))}`;
  }
  return dataUrlCache[id];
}

const pngCache = {};
export async function badgePngDataUrl(id, size = 140) {
  const key = `${id}:${size}`;
  if (pngCache[key]) return pngCache[key];
  const url = badgeDataUrl(id);
  if (!url || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, size, size);
        const png = canvas.toDataURL('image/png');
        pngCache[key] = png;
        resolve(png);
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });
}
