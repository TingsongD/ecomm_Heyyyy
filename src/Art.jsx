import { photoUrl, viewPicture } from './media.js';
import React, { useState } from 'react';
import { callName } from './state.js';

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

const FACES = {
  round: (c) => <circle cx="50" cy="46" r="22" fill={c} />,
  oval: (c) => <ellipse cx="50" cy="46" rx="19" ry="23" fill={c} />,
  long: (c) => <path d="M31 40c0-14 8-18 19-18s19 4 19 18v6c0 14-9 24-19 24s-19-10-19-24z" fill={c} />,
  square: (c) => <path d="M29 40c0-13 9-17 21-17s21 4 21 17v10c0 11-8 19-21 19s-21-8-21-19z" fill={c} />,
  heart: (c) => <path d="M28 42c0-13 10-19 22-19s22 6 22 19c0 14-12 28-22 28S28 56 28 42z" fill={c} />,
};
const EYES = {
  dot: <g fill="#1f1b2d"><circle cx="42" cy="47" r="2.2" /><circle cx="58" cy="47" r="2.2" /></g>,
  wide: <g><circle cx="42" cy="47" r="3.6" fill="#fff" /><circle cx="58" cy="47" r="3.6" fill="#fff" /><circle cx="42.6" cy="47.4" r="2.1" fill="#1f1b2d" /><circle cx="58.6" cy="47.4" r="2.1" fill="#1f1b2d" /></g>,
  smile: <g stroke="#1f1b2d" strokeWidth="2" fill="none" strokeLinecap="round"><path d="M39 48q3-3.5 6 0" /><path d="M55 48q3-3.5 6 0" /></g>,
  narrow: <g fill="#1f1b2d"><rect x="38.5" y="46" width="7" height="2.6" rx="1.3" /><rect x="54.5" y="46" width="7" height="2.6" rx="1.3" /></g>,
  lash: <g><circle cx="42" cy="47" r="2.4" fill="#1f1b2d" /><circle cx="58" cy="47" r="2.4" fill="#1f1b2d" /><path d="M38 45l-2.5-1.5M62 45l2.5-1.5" stroke="#1f1b2d" strokeWidth="1.5" strokeLinecap="round" /></g>,
};
const BROWS = {
  arch: <><path d="M38 41q4-3 8-1" /><path d="M54 40q4-2 8 1" /></>,
  flat: <><path d="M37.5 41.5h8" /><path d="M54.5 41.5h8" /></>,
  tilt: <><path d="M38 40l8 2" /><path d="M54 41l8-3" /></>,
};
const MOUTHS = {
  soft: <path d="M44 57q6 4 12 0" stroke="#1f1b2d" strokeWidth="2" fill="none" strokeLinecap="round" />,
  grin: <path d="M42 55q8 9 16 0z" fill="#fff" stroke="#1f1b2d" strokeWidth="1.6" strokeLinejoin="round" />,
  open: <ellipse cx="50" cy="58" rx="4" ry="3" fill="#7a2e2e" />,
  smirk: <path d="M44 58q7 2 13-3" stroke="#1f1b2d" strokeWidth="2" fill="none" strokeLinecap="round" />,
};
// Backdrop shapes tie each portrait to that person's world.
const MOTIFS = {
  waves: <g stroke="#f26b4a" strokeWidth="1.5" fill="none" opacity=".5">{[14, 24, 34].map((y) => <path key={y} d={`M0 ${y}q8-8 16 0t16 0 16 0 16 0 16 0 16 0 16 0`} />)}</g>,
  rings: <g stroke="#fff" strokeWidth="1.5" fill="none" opacity=".45"><circle cx="16" cy="20" r="6" /><circle cx="16" cy="20" r="12" /><circle cx="84" cy="26" r="5" /><circle cx="84" cy="26" r="10" /></g>,
  leaves: <g fill="#386641" opacity=".45">{[[10, 18, -30], [22, 34, 20], [86, 16, 30], [78, 36, -20], [90, 56, 10], [8, 58, -10]].map(([x, y, r]) => <ellipse key={x} cx={x} cy={y} rx="7" ry="3.2" transform={`rotate(${r} ${x} ${y})`} />)}</g>,
  pixels: <g fill="#00b4d8" opacity=".4">{[[8, 10], [16, 18], [8, 26], [84, 12], [76, 20], [88, 30], [12, 46], [86, 50]].map(([x, y]) => <rect key={`${x}${y}`} x={x} y={y} width="6" height="6" />)}</g>,
  sun: <g stroke="#f26b4a" strokeWidth="2" opacity=".5" strokeLinecap="round"><circle cx="82" cy="18" r="8" fill="#f26b4a" stroke="none" />{[0, 45, 90, 135, 180, 225, 270, 315].map((a) => <path key={a} d="M82 5v-4" transform={`rotate(${a} 82 18)`} />)}</g>,
  sea: <g><circle cx="18" cy="18" r="7" fill="#fff" opacity=".6" /><path d="M0 62q10-6 20 0t20 0 20 0 20 0 20 0v40H0z" fill="#219ebc" opacity=".45" /></g>,
};

/** A character's profile photo, or the drawn avatar when they have none. */
export function Avatar({ look, photo, size = 48, square = false, className = '' }) {
  const { bg, skin, hair, style, top, extra, face, brow, eyes, mouth, motif } = look;
  const [broken, setBroken] = useState(null);
  if (photo && broken !== photo) {
    const small = typeof size === 'number' && size <= 160;
    return (
      <img
        className={`avatar ${className}`}
        src={photoUrl(photo, small)}
        width={size}
        height={size}
        alt=""
        decoding="async"
        draggable="false"
        onError={() => setBroken(photo)}
        style={{ borderRadius: square ? 0 : '50%', objectFit: 'cover', background: bg }}
      />
    );
  }
  const ink = '#1f1b2d';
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
      {MOTIFS[motif]}
      {style === 'long' && <path d="M24 44h52l2 40H22z" fill={hair} />}
      <path d="M12 104c0-22 16-32 38-32s38 10 38 32z" fill={top} />
      <rect x="43" y="60" width="14" height="16" rx="6" fill={skin} />
      {FACES[face]?.(skin) || <circle cx="50" cy="46" r="22" fill={skin} />}
      <circle cx="37" cy="54" r="4" fill="#f26b4a" opacity=".18" /><circle cx="63" cy="54" r="4" fill="#f26b4a" opacity=".18" />
      {look.freckles && <g fill="#b5532a" opacity=".55">{[[36, 52], [39, 54], [42, 52], [58, 52], [61, 54], [64, 52]].map(([x, y]) => <circle key={x} cx={x} cy={y} r=".8" />)}</g>}
      {look.stubble && <path d="M31 54c2 14 10 18 19 18s17-4 19-18c-3 6-9 9-19 9s-16-3-19-9z" fill={ink} opacity=".12" />}
      {HAIR[style]?.(hair)}
      {EYES[eyes] || EYES.dot}
      <g stroke={style === 'spiky' || hair === '#d9c8a9' ? ink : hair} strokeWidth="1.8" fill="none" strokeLinecap="round">{BROWS[brow]}</g>
      <path d="M50 48l-2 5h3" stroke={ink} strokeWidth="1.2" fill="none" opacity=".35" strokeLinecap="round" />
      {MOUTHS[mouth] || MOUTHS.soft}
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

/** The character's other profile photos; each opens full size. */
export function Photos({ character }) {
  const first = callName(character);
  if (!character.photos?.length) return null;
  return (
    <div className="photos">
      {character.photos.map((p, i) => (
        <a key={p} href={photoUrl(p)} target="_blank" rel="noreferrer" aria-label={`Open photo ${i + 1} of ${first}`} onClick={(e) => viewPicture(e, photoUrl(p), `${first}, photo ${i + 1}`)}>
          <img src={photoUrl(p, true)} alt={`${first}, photo ${i + 1}`} width="320" height="320" loading="lazy" decoding="async" />
        </a>
      ))}
    </div>
  );
}

export const Scene = React.memo(function Scene({ name }) {
  return (
    <svg viewBox="0 0 320 200" width="100%" role="img" aria-label="Photo">
      {SCENES[name] || SCENES.sea}
    </svg>
  );
});

export const Icon = {
  flag: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...p}><path d="M5 21V4h11l-1.500 4L16 12H7v9z" fill="currentColor" /></svg>,
  bolt: (p) => <svg viewBox="0 0 24 24" width="16" height="16" {...p}><path d="M13 2L4 14h6l-1 8 9-12h-6z" fill="currentColor" /></svg>,
  gem: (p) => <svg viewBox="0 0 24 24" width="16" height="16" {...p}><path d="M6 3h12l4 6-10 12L2 9z" fill="currentColor" /></svg>,
  heart: (p) => <svg viewBox="0 0 24 24" width="24" height="24" {...p}><path d="M12 20.5c-.4 0-.8-.1-1.100-.4C6.300 16.300 3 13.300 3 9.300 3 6.300 5.300 4 8.200 4c1.500 0 2.900.700 3.800 1.800C12.900 4.700 14.300 4 15.800 4 18.700 4 21 6.300 21 9.300c0 4-3.300 7-7.900 10.800-.3.300-.7.400-1.100.4z" fill="currentColor" /></svg>,
  x: (p) => <svg viewBox="0 0 24 24" width="24" height="24" {...p}><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="3.200" strokeLinecap="round" fill="none" /></svg>,
  send: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...p}><path d="M3 20l19-8L3 4l3 8zM6 12h8" fill="currentColor" /></svg>,
  mic: (p) => <svg viewBox="0 0 24 24" width="20" height="20" {...p}><path d="M12 15a3 3 0 003-3V6a3 3 0 00-6 0v6a3 3 0 003 3zm5-3a5 5 0 01-10 0H5a7 7 0 006 6.9V22h2v-3.1A7 7 0 0019 12z" fill="currentColor" /></svg>,
  play: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...p}><path d="M7 4l13 8-13 8z" fill="currentColor" /></svg>,
  pause: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...p}><path d="M6 4h4v16H6zm8 0h4v16h-4z" fill="currentColor" /></svg>,
  image: (p) => <svg viewBox="0 0 24 24" width="20" height="20" {...p}><path d="M4 5h16v14H4zm2 2v8l4-4 3 3 3-4 2 2.5V7zm3.5 3.5a1.5 1.5 0 100-3 1.5 1.5 0 000 3z" fill="currentColor" fillRule="evenodd" /></svg>,
  lock: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...p}><path d="M6 10V8a6 6 0 0112 0v2h1v11H5V10zm3 0h6V8a3 3 0 00-6 0z" fill="currentColor" /></svg>,
  cards: (p) => <svg viewBox="0 0 24 24" width="18" height="18" {...p}><path d="M7 3h13v15H7zM4 6v15h13" fill="none" stroke="currentColor" strokeWidth="2" /></svg>,
  logo: (p) => (
    <svg viewBox="0 0 512 512" width="28" height="28" {...p}>
      <rect width="512" height="512" rx="112" fill="#202020" />
      <path d="M72 256c46-120 92-120 138 0s92 120 138 0 46-60 92-60" fill="none" stroke="#ffc629" strokeWidth="44" strokeLinecap="round" />
      <circle cx="440" cy="196" r="30" fill="#ffffff" />
    </svg>
  ),
};

/** A headline whose words rise in one after another. */
export function Rise({ children }) {
  const words = String(children).split(' ');
  return (
    <span className="rise">
      <span className="sr-only">{String(children)}</span>
      {words.map((w, i) => <span key={i} className="word" aria-hidden="true" style={{ '--i': i }}>{w}{i < words.length - 1 ? '\u00a0' : ''}</span>)}
    </span>
  );
}
