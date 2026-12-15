import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Avatar, Icon, Photos, Rise } from './Art.jsx';
import Dialog from './Dialog.jsx';

const STAMP = 80;

export default function Discover({ interests, onMatched, notify }) {
  const [deck, setDeck] = useState(null);
  const [passed, setPassed] = useState(0);
  const [drag, setDrag] = useState({ x: 0, active: false });
  const [leaving, setLeaving] = useState(0);
  const [matched, setMatched] = useState(null);
  const [lastPass, setLastPass] = useState(null);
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
        if (!like) setPassed((p) => p + 1);
        setLastPass(like ? null : top);
        setLeaving(0);
        setDrag({ x: 0, active: false });
        if (d.match) { setMatched(d.match); onMatched(d.match, false); }
      }, 260);
    }).catch(() => {
      setLeaving(0);
      setDrag({ x: 0, active: false });
      notify('That did not go through. Check your connection and try again.');
    });
  }, [top, leaving, onMatched, notify]);

  const undo = () => {
    const c = lastPass;
    if (!c) return;
    api('/swipe/undo', { characterId: c.id }).then(() => {
      setDeck((dk) => [c, ...dk]);
      setPassed((p) => Math.max(0, p - 1));
      setLastPass(null);
    }).catch((e) => notify(e.message));
  };

  useEffect(() => {
    const key = (e) => {
      // One swipe per key press, and only when no control has the focus.
      if (matched || e.repeat || e.target.closest?.('button, a, input, textarea, select')) return;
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
      if (Math.abs(drag.x) > STAMP) swipe(drag.x > 0);
      else setDrag({ x: 0, active: false });
    },
    onPointerCancel: () => setDrag({ x: 0, active: false }),
  };

  return (
    <main className="discover">
      <header className="page-head">
        <h1><Rise>Who's catching your eye?</Rise></h1>
        {top && <p className="muted">Swipe the card or tap a button<span className="keys-hint">, or press ← to pass and → to like</span>.</p>}
      </header>

      {top ? (
        <div className="discover-grid">
          <div className="stack">
            {deck[1] && (
              <div key={deck[1].id} className="card behind" aria-hidden="true">
                <Avatar look={deck[1].look} photo={deck[1].photos[0]} square className="card-art" size="100%" />
              </div>
            )}
            <article
              key={top.id}
              className={`card ${drag.active && !leaving ? 'dragging' : ''}`}
              style={{ transform: `translateX(${x}px) rotate(${x / 28}deg)`, opacity: leaving ? 0 : 1 }}
              {...pointer}
            >
              <Avatar look={top.look} photo={top.photos[0]} square className="card-art" size="100%" />
              {x > STAMP && <span className="stamp like">Like</span>}
              {x < -STAMP && <span className="stamp pass">Pass</span>}
              <div className="card-info">
                <h2>{(top.callName || top.name.split(' ')[0])}, {top.age}</h2>
                <p>{top.role}</p>
              </div>
            </article>
            <div className="actions">
              <button className="round pass" onClick={() => swipe(false)} aria-label="Pass"><Icon.x /></button>
              <button className="round like" onClick={() => swipe(true)} aria-label="Like"><Icon.heart /></button>
            </div>
            {lastPass && <button className="link undo" onClick={undo}>Undo pass on {(lastPass.callName || lastPass.name.split(' ')[0])}</button>}
          </div>

          <section className="about">
            <p className="eyebrow">{deck.length} left to meet</p>
            <h2>{top.name}</h2>
            <p className="tagline">{top.tagline}</p>
            <p>{top.bio}</p>
            <Photos character={top} />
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
          <h2><Rise>That's everyone, for now.</Rise></h2>
          <p className="muted">Your matches are waiting in Chats.</p>
          {lastPass && <button className="btn" onClick={undo}>Undo pass on {(lastPass.callName || lastPass.name.split(' ')[0])}</button>}
          {passed > 0 && (
            <button className="btn" onClick={() => api('/deck/reshuffle', {}).then(() => { setLastPass(null); load(); }).catch((e) => notify(e.message))}>See the ones you passed again</button>
          )}
        </div>
      )}

      {matched && (
        <Dialog label="New match" className="match-modal" onClose={() => setMatched(null)}>
            <Avatar look={matched.character.look} photo={matched.character.photos[0]} size={120} />
            <p className="eyebrow">It's a match</p>
            <h2><Rise>{`You and ${(matched.character.callName || matched.character.name.split(' ')[0])} are on the same wavelength.`}</Rise></h2>
            <p className="muted">{(matched.character.callName || matched.character.name.split(' ')[0])} is already typing. Your move.</p>
            <div className="row">
              <button className="btn" onClick={() => setMatched(null)}>Keep swiping</button>
              <button className="btn primary" data-autofocus onClick={() => { onMatched(matched, true); setMatched(null); }}>Say hi</button>
            </div>
        </Dialog>
      )}
    </main>
  );
}
