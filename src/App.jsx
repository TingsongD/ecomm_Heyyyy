import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { Avatar, Icon } from './Art.jsx';
import Discover from './Discover.jsx';
import Chat from './Chat.jsx';

const SESSION_URL = 'https://app.devin.ai/sessions/4f670b0603da46e4ac4b307fe1ed5c4e';

function Onboarding({ interests, onDone }) {
  const [name, setName] = useState('');
  const [picked, setPicked] = useState([]);
  const [error, setError] = useState('');
  const toggle = (i) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  const submit = async (e) => {
    e.preventDefault();
    try {
      onDone((await api('/onboarding', { name, interests: picked })).me);
    } catch (err) {
      setError(err.message);
    }
  };
  return (
    <main className="onboard">
      <form className="onboard-card" onSubmit={submit}>
        <div className="brand brand-lg"><Icon.logo width="44" height="44" /> Wavelength</div>
        <h1>Characters who write back.</h1>
        <p className="muted">
          Meet six people who do not exist, find the ones you click with, and see where the conversation goes.
        </p>
        <label htmlFor="name">What should they call you?</label>
        <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="Your name" autoFocus />
        <label>What are you into? <span className="muted">Shapes who you meet first.</span></label>
        <div className="chips">
          {interests.map((i) => (
            <button type="button" key={i} className={`chip ${picked.includes(i) ? 'on' : ''}`} onClick={() => toggle(i)} aria-pressed={picked.includes(i)}>
              {i}
            </button>
          ))}
        </div>
        {error && <p className="error">{error}</p>}
        <button className="btn primary big" disabled={!name.trim()}>Start meeting people</button>
        <p className="muted small hint">{name.trim() ? 'Interests are optional.' : 'Enter a name to continue. Interests are optional.'}</p>
      </form>
    </main>
  );
}

function Wallet({ wallet, rules, onWallet, notify }) {
  const [, tick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const left = wallet.nextEnergyAt ? Math.max(0, wallet.nextEnergyAt - Date.now()) : 0;
  useEffect(() => {
    if (wallet.nextEnergyAt && left === 0) api('/me').then((d) => onWallet(d.me.wallet)).catch(() => {});
  }, [left === 0, wallet.nextEnergyAt]);
  const act = (path) => api(path, {}).then((d) => onWallet(d.wallet)).catch((e) => notify(e.message));
  const mmss = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
  return (
    <section className="wallet" aria-label="Energy and gems">
      <div className="wallet-row">
        <span className="stat energy"><Icon.bolt /> <b>{wallet.energy}</b>/{wallet.maxEnergy}</span>
        <span className="stat gems"><Icon.gem /> <b>{wallet.gems}</b></span>
      </div>
      <div className="bar" aria-hidden="true"><i style={{ width: `${(wallet.energy / wallet.maxEnergy) * 100}%` }} /></div>
      <p className="wallet-note">
        {wallet.nextEnergyAt ? `+1 energy in ${mmss}` : 'Energy full. Each message uses 1.'}
      </p>
      <div className="wallet-actions">
        <button className="btn small" disabled={!wallet.canClaim} onClick={() => act('/gems/claim')}>
          {wallet.canClaim ? `Claim ${rules.dailyGems} daily gems` : 'Daily gems claimed'}
        </button>
        {wallet.energy < wallet.maxEnergy && (
          <button className="btn small" disabled={wallet.gems < rules.refillCost} onClick={() => act('/energy/refill')}>
            Refill · {rules.refillCost} gems
          </button>
        )}
      </div>
    </section>
  );
}

export default function App() {
  const [boot, setBoot] = useState(null);
  const [me, setMe] = useState(null);
  const [matches, setMatches] = useState([]);
  const [view, setView] = useState({ name: 'discover' });
  const [typing, setTyping] = useState({});
  const [toast, setToast] = useState('');
  const chatRef = useRef(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  const notify = useCallback((msg) => {
    setToast(msg);
    setTimeout(() => setToast(''), 3500);
  }, []);
  const setWallet = useCallback((wallet) => setMe((m) => ({ ...m, wallet })), []);
  const loadMatches = useCallback(() => api('/matches').then((d) => setMatches(d.matches)), []);
  const upsertMatch = useCallback((match) => {
    setMatches((list) => {
      const rest = list.filter((m) => m.id !== match.id);
      return [match, ...rest].sort((a, b) => (b.last?.at || 0) - (a.last?.at || 0));
    });
  }, []);

  useEffect(() => {
    api('/me').then((d) => {
      setBoot(d);
      setMe(d.me);
      return api('/matches');
    }).then((d) => {
      setMatches(d.matches);
      // A reply that was on its way before a reload still shows as typing.
      setTyping(Object.fromEntries(d.matches.filter((m) => m.replying).map((m) => [m.id, true])));
      if (d.matches.length) setView({ name: 'chat', id: d.matches[0].id });
    });
  }, []);

  // Live events, with polling as a fallback when the stream is down.
  useEffect(() => {
    if (!me?.onboarded) return undefined;
    const es = new EventSource('/api/events');
    es.addEventListener('typing', (e) => {
      const { matchId } = JSON.parse(e.data);
      setTyping((t) => ({ ...t, [matchId]: true }));
    });
    es.addEventListener('new_message', (e) => {
      const d = JSON.parse(e.data);
      setTyping((t) => ({ ...t, [d.matchId]: false }));
      const open = viewRef.current.name === 'chat' && viewRef.current.id === d.matchId && !document.hidden;
      upsertMatch(open ? { ...d.match, unread: 0 } : d.match);
      chatRef.current?.onEvent(d);
    });
    es.addEventListener('read', (e) => chatRef.current?.onRead(JSON.parse(e.data).matchId));
    es.addEventListener('wallet', (e) => setWallet(JSON.parse(e.data)));
    const poll = setInterval(() => {
      if (es.readyState !== EventSource.OPEN) {
        loadMatches();
        chatRef.current?.reload();
      }
    }, 4000);
    return () => { es.close(); clearInterval(poll); };
  }, [me?.onboarded]);

  if (!boot || !me) return <div className="splash"><Icon.logo width="56" height="56" /></div>;
  if (!me.onboarded) return <Onboarding interests={boot.interests} onDone={setMe} />;

  const active = view.name === 'chat' ? matches.find((m) => m.id === view.id) : null;
  const reset = async () => {
    if (!window.confirm('Start over? This clears your matches and chats. Your name, energy and gems stay.')) return;
    await api('/reset', {});
    window.location.reload();
  };

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand"><Icon.logo /> Wavelength</div>
        <button className={`nav ${view.name === 'discover' ? 'on' : ''}`} onClick={() => setView({ name: 'discover' })}>
          <Icon.cards /> <span>Discover</span>
        </button>
        <h2 className="side-h">Chats</h2>
        <nav className="match-list" aria-label="Chats">
          {matches.length === 0 && <p className="side-empty">Like someone in Discover and they will write to you here.</p>}
          {matches.map((m) => (
            <button key={m.id} className={`match ${active?.id === m.id ? 'on' : ''}`} onClick={() => setView({ name: 'chat', id: m.id })}>
              <Avatar look={m.character.look} size={44} />
              <span className="match-text">
                <b>{m.character.name.split(' ')[0]}</b>
                <small>
                  {typing[m.id] ? 'typing…' : m.ended ? 'Gone quiet' : m.last
                    ? `${m.last.sender === 'user' ? 'You: ' : ''}${m.last.kind === 'postcard' ? 'Sent a photo' : m.last.text}`
                    : 'New match'}
                </small>
              </span>
              {m.unread > 0 && <span className="unread" aria-label={`${m.unread} unread`}>{m.unread}</span>}
            </button>
          ))}
        </nav>
        <Wallet wallet={me.wallet} rules={boot.rules} onWallet={setWallet} notify={notify} />
        <footer className="side-foot">
          <span>Hi, {me.name}</span>
          <button className="link" onClick={reset}>Start over</button>
          <a className="link" href={SESSION_URL} target="_blank" rel="noreferrer">Request changes</a>
        </footer>
      </aside>

      {active ? (
        <Chat
          key={active.id}
          ref={chatRef}
          match={active}
          typing={!!typing[active.id]}
          wallet={me.wallet}
          rules={boot.rules}
          levels={boot.levels}
          onWallet={setWallet}
          onMatch={upsertMatch}
          notify={notify}
        />
      ) : (
        <Discover
          notify={notify}
          interests={me.interests}
          onMatched={(match, open) => {
            upsertMatch(match);
            if (open) setView({ name: 'chat', id: match.id });
          }}
        />
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
