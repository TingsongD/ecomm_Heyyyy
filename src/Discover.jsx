import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Avatar, Icon, Photos, Rise } from './Art.jsx';
import Dialog from './Dialog.jsx';
import { photoUrl } from './media.js';
import { callName } from './state.js';

const STAMP = 80; // how far a card is dragged before letting go counts
const PAGE = 20; // cards fetched at a time
const LEAVE = 240; // how long a card takes to fly off, in ms

export default function Discover({ interests, onMatched, notify }) {
  const [deck, setDeck] = useState(null);
  const [total, setTotal] = useState(0);
  const [passed, setPassed] = useState(0);
  const [failed, setFailed] = useState('');
  const [leaving, setLeaving] = useState(0);
  const [side, setSide] = useState(0); // which stamp shows: 1 like, -1 pass
  const [matched, setMatched] = useState(null);
  const [lastPass, setLastPass] = useState(null);
  const card = useRef(null);
  const drag = useRef(null); // { from, x } while a finger is on the card
  const done = useRef(new Set()); // swiped here, so a page fetched meanwhile does not bring them back
  const loading = useRef(false);

  const load = useCallback((fresh = false) => {
    if (loading.current) return;
    loading.current = true;
    setFailed('');
    if (fresh) done.current.clear();
    api(`/deck?limit=${PAGE}`).then((d) => {
      setDeck((old) => {
        const have = new Set(fresh || !old ? [] : old.map((c) => c.id));
        return [...(fresh || !old ? [] : old), ...d.deck.filter((c) => !have.has(c.id) && !done.current.has(c.id))];
      });
      setTotal(d.total);
      setPassed(d.passed);
    }).catch((e) => setFailed(e.message)).finally(() => { loading.current = false; });
  }, []);
  useEffect(() => { load(true); }, [load]);

  const top = deck?.[0];
  // The next cards are fetched before they are needed, and so is the next picture.
  const low = !!deck && deck.length < 6 && total > deck.length;
  useEffect(() => { if (low && !failed) load(); }, [low, deck?.length, failed, load]);
  // Out of cards while more are left, because the last page crossed paths with a swipe: ask again.
  const dry = !!deck && !top && total > 0 && !failed;
  useEffect(() => {
    if (!dry) return undefined;
    const t = setInterval(() => load(), 1200);
    return () => clearInterval(t);
  }, [dry, load]);
  const upcoming = deck?.[2]?.photos[0];
  useEffect(() => { if (upcoming) new Image().src = photoUrl(upcoming); }, [upcoming]);

  // The card follows the finger directly, without redrawing the page for every movement.
  const place = (x) => { if (card.current) card.current.style.transform = x ? `translateX(${x}px) rotate(${x / 28}deg)` : ''; };

  const swipe = useCallback((like) => {
    if (!top || leaving) return;
    setLeaving(like ? 1 : -1);
    place(like ? 700 : -700);
    done.current.add(top.id);
    // The card leaves at once. The server hears about it meanwhile, and the card comes back if that fails.
    const gone = new Promise((r) => { setTimeout(r, LEAVE); }).then(() => {
      setDeck((dk) => dk.filter((c) => c.id !== top.id));
      setTotal((n) => Math.max(0, n - 1));
      setLastPass(like ? null : top);
      setSide(0);
      setLeaving(0);
    });
    api('/swipe', { characterId: top.id, like }).then(async (d) => {
      await gone;
      if (!like) setPassed((p) => p + 1);
      if (d.match) { setMatched(d.match); onMatched(d.match, false); }
    }).catch(async () => {
      await gone;
      done.current.delete(top.id);
      setDeck((dk) => [top, ...dk.filter((c) => c.id !== top.id)]);
      setTotal((n) => n + 1);
      setLastPass((c) => (c?.id === top.id ? null : c));
      notify('That did not go through. Check your connection and try again.');
    });
  }, [top, leaving, onMatched, notify]);

  const undo = () => {
    const c = lastPass;
    if (!c) return;
    api('/swipe/undo', { characterId: c.id }).then(() => {
      done.current.delete(c.id);
      setDeck((dk) => [c, ...dk.filter((x) => x.id !== c.id)]);
      setTotal((n) => n + 1);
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

  if (failed && !top) {
    return (
      <main className="discover">
        <div className="empty">
          <h2>Could not load anyone</h2>
          <p className="muted">{failed}</p>
          <button className="btn primary" onClick={() => load(!deck)}>Try again</button>
        </div>
      </main>
    );
  }
  if (!deck || (!top && total > 0)) return <main className="discover" aria-busy="true" />;

  const release = (x) => {
    drag.current = null;
    card.current?.classList.remove('dragging');
    if (Math.abs(x) > STAMP) swipe(x > 0);
    else { place(0); setSide(0); }
  };
  const pointer = {
    onPointerDown: (e) => {
      if (leaving || (e.pointerType === 'mouse' && e.button !== 0)) return;
      drag.current = { from: e.clientX, x: 0 };
      e.currentTarget.setPointerCapture(e.pointerId);
      e.currentTarget.classList.add('dragging');
    },
    onPointerMove: (e) => {
      if (!drag.current) return;
      const x = e.clientX - drag.current.from;
      drag.current.x = x;
      place(x);
      setSide(Math.abs(x) > STAMP ? Math.sign(x) : 0);
    },
    onPointerUp: () => { if (drag.current) release(drag.current.x); },
    onPointerCancel: () => { if (drag.current) release(0); },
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
            <article key={top.id} ref={card} className={`card ${leaving ? 'leaving' : ''}`} {...pointer}>
              <Avatar look={top.look} photo={top.photos[0]} square className="card-art" size="100%" />
              {(side > 0 || leaving > 0) && <span className="stamp like">Like</span>}
              {(side < 0 || leaving < 0) && <span className="stamp pass">Pass</span>}
              <div className="card-info">
                <h2>{callName(top)}, {top.age}</h2>
                <p>{top.role}</p>
              </div>
            </article>
            <div className="actions">
              <button className="round pass" onClick={() => swipe(false)} aria-label={`Pass on ${callName(top)}`}><Icon.x /></button>
              <button className="round like" onClick={() => swipe(true)} aria-label={`Like ${callName(top)}`}><Icon.heart /></button>
            </div>
            {lastPass && <button className="link undo" onClick={undo}>Undo pass on {callName(lastPass)}</button>}
          </div>
          <About key={`about-${top.id}`} c={top} left={total} interests={interests} />
        </div>
      ) : (
        <div className="empty">
          <h2><Rise>That's everyone, for now.</Rise></h2>
          <p className="muted">Your matches are waiting in Chats.</p>
          {lastPass && <button className="btn" onClick={undo}>Undo pass on {callName(lastPass)}</button>}
          {passed > 0 && (
            <button className="btn" onClick={() => api('/deck/reshuffle', {}).then(() => { setLastPass(null); load(true); }).catch((e) => notify(e.message))}>See the ones you passed again</button>
          )}
        </div>
      )}

      {matched && (
        <Dialog label="New match" className="match-modal" onClose={() => setMatched(null)}>
            <Avatar look={matched.character.look} photo={matched.character.photos[0]} size={120} />
            <p className="eyebrow">It's a match</p>
            <h2><Rise>{`You and ${callName(matched.character)} are on the same wavelength.`}</Rise></h2>
            <p className="muted">{callName(matched.character)} is already typing. Your move.</p>
            <div className="row">
              <button className="btn" onClick={() => setMatched(null)}>Keep swiping</button>
              <button className="btn primary" data-autofocus onClick={() => { onMatched(matched, true); setMatched(null); }}>Say hi</button>
            </div>
        </Dialog>
      )}
    </main>
  );
}

const About = React.memo(function About({ c, left, interests }) {
  return (
    <section className="about">
      <p className="eyebrow">{left} left to meet</p>
      <h2>{c.name}</h2>
      <p className="tagline">{c.tagline}</p>
      <p>{c.bio}</p>
      <Photos character={c} />
      <h3>Into</h3>
      <div className="chips">
        {c.interests.map((i) => (
          <span key={i} className={`chip static ${interests.includes(i) ? 'on' : ''}`}>{i}</span>
        ))}
      </div>
      {c.shared.length > 0 && (
        <p className="muted">You share {c.shared.length} interest{c.shared.length > 1 ? 's' : ''}.</p>
      )}
      <h3>First date, if it goes well</h3>
      <p>{c.dateTitle}</p>
    </section>
  );
});
