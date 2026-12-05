import React from 'react';

const HAIR = {
  short: (c) => <path d="M28 42c-2-20 12-30 22-30s25 9 22 30c-3-9-9-14-22-14s-19 5-22 14z" fill={c} />,
  curls: (c) => (
    <g fill={c}>
      {[[30, 34], [38, 24], [50, 20], [62, 24], [70, 34], [27, 46], [73, 46]].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r="11" />
      ))}
    </g>
  ),
  long: (c) => <path d="M26 44c-3-22 11-32 24-32s27 10 24 32l2 34H64V40H36v38H24z" fill={c} />,
  spiky: (c) => <path d="M27 42l-3-16 10 6 1-15 10 10 5-14 6 14 10-9v14l10-5-4 15c-4-8-10-12-22-12s-19 4-23 12z" fill={c} />,
  bun: (c) => (
    <g fill={c}>
      <circle cx="50" cy="13" r="9" />
      <path d="M28 44c-3-18 10-28 22-28s25 10 22 28c-4-9-10-13-22-13s-18 4-22 13z" />
    </g>
  ),
};

export function Avatar({ look, size = 48, square = false, className = '' }) {
  const { bg, skin, hair, style, top, extra } = look;
  return (
    <svg
      className={`avatar ${className}`}
      viewBox="0 0 100 100"
      width={size}
      height={size}
      style={{ borderRadius: square ? 0 : '50%' }}
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      <rect width="100" height="100" fill={bg} />
      {style === 'long' && <path d="M24 44h52l2 40H22z" fill={hair} />}
      <path d="M12 104c0-22 16-32 38-32s38 10 38 32z" fill={top} />
      <rect x="43" y="60" width="14" height="16" rx="6" fill={skin} />
      <circle cx="50" cy="46" r="22" fill={skin} />
      {HAIR[style]?.(hair)}
      <circle cx="42" cy="47" r="2.2" fill="#1f1b2d" />
      <circle cx="58" cy="47" r="2.2" fill="#1f1b2d" />
      <path d="M43 56q7 6 14 0" stroke="#1f1b2d" strokeWidth="2" fill="none" strokeLinecap="round" />
      {extra === 'beard' && <path d="M30 50c1 18 10 22 20 22s19-4 20-22c-4 8-9 10-20 10s-16-2-20-10z" fill={hair} opacity=".9" />}
      {extra === 'glasses' && (
        <g stroke="#1f1b2d" strokeWidth="2" fill="none">
          <circle cx="41" cy="47" r="7" />
          <circle cx="59" cy="47" r="7" />
          <path d="M48 47h4" />
        </g>
      )}
      {extra === 'headphones' && (
        <g>
          <path d="M26 46c0-34 48-34 48 0" stroke="#1f1b2d" strokeWidth="4" fill="none" />
          <rect x="21" y="40" width="9" height="16" rx="4" fill="#ffd166" />
          <rect x="70" y="40" width="9" height="16" rx="4" fill="#ffd166" />
        </g>
      )}
      {extra === 'earrings' && (
        <g fill="#f26b4a">
          <circle cx="28" cy="55" r="3" />
          <circle cx="72" cy="55" r="3" />
        </g>
      )}
      {extra === 'cap' && (
        <g>
          <path d="M28 36c0-16 44-16 44 0z" fill="#023047" />
          <rect x="26" y="34" width="52" height="5" rx="2.5" fill="#fb8500" />
        </g>
      )}
    </svg>
  );
}

const SCENES = {
  studio: (
    <g>
      <rect width="320" height="200" fill="#2e4057" />
      <rect x="0" y="140" width="320" height="60" fill="#1f1b2d" />
      <rect x="40" y="110" width="150" height="40" rx="4" fill="#4a5f7a" />
      <circle cx="80" cy="130" r="14" fill="#1f1b2d" /><circle cx="80" cy="130" r="4" fill="#f26b4a" />
      <circle cx="150" cy="130" r="14" fill="#1f1b2d" /><circle cx="150" cy="130" r="4" fill="#ffd166" />
      <path d="M230 150V80" stroke="#c9ada7" strokeWidth="5" /><rect x="218" y="56" width="24" height="36" rx="12" fill="#c9ada7" />
      <rect x="262" y="24" width="40" height="18" rx="4" fill="#e63946" /><text x="282" y="37" fontSize="10" fill="#fff" textAnchor="middle" fontFamily="sans-serif">ON AIR</text>
    </g>
  ),
  pottery: (
    <g>
      <rect width="320" height="200" fill="#e9d8c4" />
      <rect x="0" y="130" width="320" height="10" fill="#8a6f55" /><rect x="0" y="140" width="320" height="60" fill="#c9ada7" />
      <path d="M40 130c-6-40 46-40 40 0z" fill="#3a5a40" />
      <path d="M110 130c-10-56 60-56 50 0z" fill="#b5532a" />
      <path d="M190 130l6-34h34l-10 34z" fill="#2e4057" />
      <path d="M250 130c-2-22 40-22 38 0z" fill="#f2e8cf" stroke="#8a6f55" strokeWidth="2" />
    </g>
  ),
  bog: (
    <g>
      <rect width="320" height="200" fill="#f6d7a8" />
      <circle cx="240" cy="78" r="30" fill="#f26b4a" />
      <rect x="0" y="100" width="320" height="100" fill="#588157" />
      <path d="M0 150h320v50H0z" fill="#3a5a40" />
      <path d="M30 150c40-12 80-12 120 0s100 12 170 0v50H30z" fill="#8ecae6" opacity=".7" />
      <path d="M70 118v-30m0 8l10-12" stroke="#f2e8cf" strokeWidth="3" fill="none" strokeLinecap="round" />
      {[20, 120, 160, 200, 290].map((x) => <path key={x} d={`M${x} 150v-34m6 34v-26m-12 26v-22`} stroke="#344e41" strokeWidth="3" />)}
    </g>
  ),
  lighthouse: (
    <g>
      <rect width="320" height="200" fill="#1f1b2d" />
      <path d="M170 60l150-30v60z" fill="#ffd166" opacity=".35" />
      <rect x="0" y="150" width="320" height="50" fill="#3d348b" />
      <path d="M130 150l10-80h30l10 80z" fill="#f2e8cf" /><rect x="136" y="96" width="38" height="12" fill="#e63946" />
      <rect x="140" y="52" width="30" height="18" fill="#ffd166" /><path d="M136 52l19-14 19 14z" fill="#e63946" />
      <path d="M80 150l30-18 40 18z" fill="#4a4e69" /><path d="M150 150l40-12 50 12z" fill="#4a4e69" />
      <path d="M230 164l8 8h30l8-8z" fill="#f26b4a" /><path d="M252 164v-16l12 12z" fill="#f2e8cf" />
    </g>
  ),
  stars: (
    <g>
      <rect width="320" height="200" fill="#14112a" />
      {[[30, 30], [70, 80], [110, 24], [150, 60], [200, 30], [250, 70], [290, 24], [280, 110], [50, 120], [180, 100]].map(([x, y], i) => (
        <circle key={i} cx={x} cy={y} r={i % 3 ? 1.6 : 2.6} fill="#f2e8cf" />
      ))}
      <circle cx="228" cy="56" r="8" fill="#ffd166" />
      <path d="M0 170q80-30 160-10t160-10v50H0z" fill="#2b2d42" />
      <path d="M90 168l40-44" stroke="#9d4edd" strokeWidth="10" strokeLinecap="round" />
      <path d="M104 152l-14 34m14-34l16 34m-16-34v36" stroke="#8d99ae" strokeWidth="3" />
    </g>
  ),
  sea: (
    <g>
      <rect width="320" height="200" fill="#023047" />
      <rect y="110" width="320" height="90" fill="#126782" />
      <path d="M0 110h220l20-16h30l10 16h40" stroke="#012a3d" strokeWidth="10" fill="none" />
      <circle cx="262" cy="92" r="5" fill="#ffd166" /><path d="M262 116v40" stroke="#ffd166" strokeWidth="3" opacity=".5" strokeDasharray="4 6" />
      {[130, 150, 172].map((y, i) => <path key={y} d={`M${20 + i * 30} ${y}q12-8 24 0t24 0 24 0`} stroke="#8ecae6" strokeWidth="2.5" fill="none" opacity=".6" />)}
      <circle cx="60" cy="40" r="16" fill="#f2e8cf" />
    </g>
  ),
  vinyl: (
    <g>
      <rect width="320" height="200" fill="#3a2a4d" />
      <rect x="40" y="30" width="140" height="140" rx="6" fill="#f26b4a" />
      <path d="M40 120l140-60v110H40z" fill="#ffd166" opacity=".85" />
      <circle cx="200" cy="100" r="68" fill="#1c1420" />
      {[56, 44, 32].map((r) => <circle key={r} cx="200" cy="100" r={r} fill="none" stroke="#3d3346" strokeWidth="2" />)}
      <circle cx="200" cy="100" r="20" fill="#f2e8cf" /><circle cx="200" cy="100" r="4" fill="#1c1420" />
      <path d="M52 156h60" stroke="#1c1420" strokeWidth="3" strokeLinecap="round" />
    </g>
  ),
  summit: (
    <g>
      <rect width="320" height="200" fill="#f4a261" />
      <circle cx="250" cy="60" r="26" fill="#ffe8a3" />
      <path d="M0 200L90 70l50 60 40-80 140 150z" fill="#6d597a" />
      <path d="M90 70l22 26-20 8-14-10zM180 50l24 36-22 6-16-14z" fill="#f2e8cf" />
      <path d="M0 200l60-50 70 30 80-40 110 60z" fill="#355070" />
      <path d="M176 52q-30 60-50 148" stroke="#e76f51" strokeWidth="3" fill="none" strokeDasharray="6 5" />
    </g>
  ),
  meadow: (
    <g>
      <rect width="320" height="200" fill="#bfe3c0" />
      <rect y="120" width="320" height="80" fill="#6a994e" />
      {[20, 60, 100, 220, 260, 300].map((x, i) => <path key={x} d={`M${x} 200q${i % 2 ? 6 : -6}-40 0-${60 + (i % 3) * 14}`} stroke="#386641" strokeWidth="4" fill="none" />)}
      <path d="M160 200V96" stroke="#386641" strokeWidth="6" />
      <path d="M160 170q-34-6-40-34 34 2 40 34zM160 160q34-6 40-34-34 2-40 34z" fill="#386641" />
      {[96, 80, 64, 48].map((y, i) => <g key={y}><ellipse cx={150 - i} cy={y} rx="10" ry="7" fill="#c77dff" /><ellipse cx={171 + i} cy={y + 6} rx="10" ry="7" fill="#9d4edd" /></g>)}
      <circle cx="160" cy="36" r="8" fill="#e0aaff" />
    </g>
  ),
  desk: (
    <g>
      <rect width="320" height="200" fill="#1b1b2f" />
      <rect y="150" width="320" height="50" fill="#3d2c2e" />
      <rect x="70" y="40" width="180" height="104" rx="6" fill="#0f3460" stroke="#53536b" strokeWidth="5" />
      <path d="M150 122l10-52 10 52zM154 70h12v-8h-12z" fill="#f2e8cf" /><path d="M166 64l60-14v28z" fill="#ffd166" opacity=".55" />
      <path d="M70 122q45-10 90 0t90 0v22H70z" fill="#16213e" />
      <rect x="150" y="144" width="20" height="10" fill="#53536b" />
      <rect x="254" y="110" width="34" height="34" fill="#ffd166" transform="rotate(6 271 127)" /><path d="M260 122h20M260 130h14" stroke="#3d2c2e" strokeWidth="2" />
      <path d="M30 150v-24h22v24z" fill="#e94560" /><path d="M52 132q10 0 10 8t-10 6" stroke="#e94560" strokeWidth="3" fill="none" />
    </g>
  ),
  oven: (
    <g>
      <rect width="320" height="200" fill="#fbe9d0" />
      <rect y="140" width="320" height="60" fill="#c9ada7" />
      <rect x="40" y="96" width="240" height="60" rx="6" fill="#4a4e69" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <g key={i}>
          <circle cx={76 + (i % 4) * 56} cy={112 + Math.floor(i / 4) * 28} r="11" fill={i === 7 ? '#5c3d2e' : '#e9b872'} />
          <circle cx={76 + (i % 4) * 56} cy={112 + Math.floor(i / 4) * 28} r="6" fill={i === 7 ? '#2f1f17' : '#c1121f'} />
        </g>
      ))}
      <rect x="210" y="14" width="76" height="60" fill="#14112a" stroke="#9a8c98" strokeWidth="5" /><circle cx="262" cy="34" r="4" fill="#ffd166" />
      <path d="M70 80q-8-14 0-26M130 80q-8-14 0-26" stroke="#c9ada7" strokeWidth="3" fill="none" strokeLinecap="round" />
    </g>
  ),
  harbor: (
    <g>
      <rect width="320" height="200" fill="#a8dadc" />
      <path d="M0 96q50-70 110-40t90-30 120 60v20H0z" fill="#457b9d" />
      <rect y="100" width="320" height="100" fill="#1d6a8a" />
      <path d="M96 150h128l-16 26H112z" fill="#3a86ff" /><path d="M96 150h128" stroke="#f2e8cf" strokeWidth="4" />
      <path d="M150 162l-70-30M176 162l66-28" stroke="#e9c46a" strokeWidth="4" strokeLinecap="round" />
      {[124, 190].map((y, i) => <path key={y} d={`M${30 + i * 190} ${y}q12-8 24 0t24 0`} stroke="#a8dadc" strokeWidth="2.5" fill="none" opacity=".7" />)}
      <circle cx="52" cy="34" r="14" fill="#fff3b0" />
    </g>
  ),
};

export function Scene({ name }) {
  return (
    <svg viewBox="0 0 320 200" width="100%" role="img" aria-label="Photo">
      {SCENES[name] || SCENES.sea}
    </svg>
  );
}

export const Icon = {
  bolt: (p) => <svg viewBox="0 0 24 24" width="16" height="16" {...p}><path d="M13 2L4 14h6l-1 8 9-12h-6z" fill="currentColor" /></svg>,
  gem: (p) => <svg viewBox="0 0 24 24" width="16" height="16" {...p}><path d="M6 3h12l4 6-10 12L2 9z" fill="currentColor" /></svg>,
  heart: (p) => <svg viewBox="0 0 24 24" width="22" height="22" {...p}><path d="M12 21C5 15 2 12 2 8a5 5 0 0110-1 5 5 0 0110 1c0 4-3 7-10 13z" fill="currentColor" /></svg>,
  x: (p) => <svg viewBox="0 0 24 24" width="22" height="22" {...p}><path d="M5 5l14 14M19 5L5 19" stroke="currentColor" strokeWidth="3" strokeLinecap="round" /></svg>,
  send: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...p}><path d="M3 20l19-8L3 4l3 8zM6 12h8" fill="currentColor" /></svg>,
  lock: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...p}><path d="M6 10V8a6 6 0 0112 0v2h1v11H5V10zm3 0h6V8a3 3 0 00-6 0z" fill="currentColor" /></svg>,
  cards: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...p}><path d="M7 3h13v15H7zM4 6v15h13" fill="none" stroke="currentColor" strokeWidth="2" /></svg>,
  logo: (p) => (
    <svg viewBox="0 0 512 512" width="28" height="28" {...p}>
      <rect width="512" height="512" rx="112" fill="#1f1b2d" />
      <path d="M72 256c46-120 92-120 138 0s92 120 138 0 46-60 92-60" fill="none" stroke="#f26b4a" strokeWidth="44" strokeLinecap="round" />
      <circle cx="440" cy="196" r="30" fill="#ffd166" />
    </svg>
  ),
};
