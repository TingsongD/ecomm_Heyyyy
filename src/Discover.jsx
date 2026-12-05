import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Avatar, Icon } from './Art.jsx';

export default function Discover({ interests, onMatched }) {
  const [deck, setDeck] = useState(null);
  const [passed, setPassed] = useState(0);
  const [drag, setDrag] = useState({ x: 0, active: false });
  const [leaving, setLeaving] = useState(0);
  const [matched, setMatched] = useState(null);
  const start = useRef(0);

  const load = useCallback(() => api('/deck').then((d) => { setDeck(d.deck); setPassed(d.passed); }), []);
  useEffect(() => { load(); }, [load]);

  const top = deck?.[0];
  const swipe = useCallback((like) => {
    if (!top || leaving) return;
    setLeaving(like ? 1 : -1);
    api('/swipe', { characterId: top.id, like }).then((d) => {
      setTimeout(() => {
        setDeck((dk) => dk.slice(1));
        setPassed((p) => p + 1);
        setLeaving(0);
        setDrag({ x: 0, active: false });
        if (d.match) { setMatched(d.match); onMatched(d.match, false); }
      }, 260);
    });
  }, [top, leaving, onMatched]);

  useEffect(() => {
    const key = (e) => {
      if (matched || e.target.closest('input, textarea')) return;
      if (e.key === 'ArrowRight') swipe(true);
      if (e.key === 'ArrowLeft') swipe(false);
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [swipe, matched]);

  if (!deck) return <main className="discover" />;

  const x = leaving ? leaving * 700 : drag.x;
  const pointer = {
    onPointerDown: (e) => { start.current = e.clientX; e.currentTarget.setPointerCapture(e.pointerId); setDrag({ x: 0, active: true }); },
    onPointerMove: (e) => drag.active && setDrag({ x: e.clientX - start.current, active: true }),
    onPointerUp: () => {
      if (Math.abs(drag.x) > 120) swipe(drag.x > 0);
      else setDrag({ x: 0, active: false });
    },
    onPointerCancel: () => setDrag({ x: 0, active: false }),
  };

  return (
    <main className="discover">
      <header className="page-head">
        <h1>Discover</h1>
        <p className="muted">Drag the card, use the buttons, or press ← to pass and → to like.</p>
      </header>

      {top ? (
        <div className="discover-grid">
          <div className="stack">
            {deck[1] && (
              <div className="card behind" aria-hidden="true">
                <Avatar look={deck[1].look} square className="card-art" size="100%" />
              </div>
            )}
            <article
              className={`card ${drag.active ? 'dragging' : ''}`}
              style={{ transform: `translateX(${x}px) rotate(${x / 28}deg)`, opacity: leaving ? 0 : 1 }}
              {...pointer}
            >
              <Avatar look={top.look} square className="card-art" size="100%" />
              {x > 40 && <span className="stamp like">Like</span>}
              {x < -40 && <span className="stamp pass">Pass</span>}
              <div className="card-info">
                <h2>{top.name.split(' ')[0]}, {top.age}</h2>
                <p>{top.role}</p>
              </div>
            </article>
            <div className="actions">
              <button className="round pass" onClick={() => swipe(false)} aria-label="Pass"><Icon.x /></button>
              <button className="round like" onClick={() => swipe(true)} aria-label="Like"><Icon.heart /></button>
            </div>
          </div>

          <section className="about">
            <p className="eyebrow">{deck.length} left to meet</p>
            <h2>{top.name}</h2>
            <p className="tagline">{top.tagline}</p>
            <p>{top.bio}</p>
            <h3>Into</h3>
            <div className="chips">
              {top.interests.map((i) => (
                <span key={i} className={`chip static ${interests.includes(i) ? 'on' : ''}`}>{i}</span>
              ))}
            </div>
            {top.shared.length > 0 && (
              <p className="muted">You share {top.shared.length} interest{top.shared.length > 1 ? 's' : ''}.</p>
            )}
            <h3>First date, if it goes well</h3>
            <p>{top.dateTitle}</p>
          </section>
        </div>
      ) : (
        <div className="empty">
          <h2>You have met everyone.</h2>
          <p className="muted">Your matches are waiting in Chats on the left.</p>
          {passed > 0 && (
            <button className="btn" onClick={() => api('/deck/reshuffle', {}).then(load)}>See the ones you passed again</button>
          )}
        </div>
      )}

      {matched && (
        <div className="overlay" role="dialog" aria-modal="true" aria-label="New match">
          <div className="modal match-modal">
            <Avatar look={matched.character.look} size={120} />
            <p className="eyebrow">It is a match</p>
            <h2>You and {matched.character.name.split(' ')[0]} are on the same wavelength.</h2>
            <p className="muted">{matched.character.name.split(' ')[0]} is already writing to you.</p>
            <div className="row">
              <button className="btn" onClick={() => setMatched(null)}>Keep looking</button>
              <button className="btn primary" autoFocus onClick={() => { onMatched(matched, true); setMatched(null); }}>Open chat</button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
