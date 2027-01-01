import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api } from './api.js';
import { classifyStartupError, createStartController, shouldAutoRetryOnline } from './api-client.js';
import { Avatar, Icon, Rise } from './Art.jsx';
import Discover from './Discover.jsx';
import Chat from './Chat.jsx';
import Support from './Support.jsx';
import Dialog from './Dialog.jsx';
import { openEvents } from './events.js';
import { hasMouse, useQuery, useSeconds } from './hooks.js';
import { onView } from './media.js';
import { callName, localWallet, typingOf, walletAt, walletChangesAt, withMatch, withMatches } from './state.js';
import { isNative, SITE, PUSH_ENABLED, platform, hideSplash, onBackButton, onAppState, setupPush, clearBadge, clearToken, openPage, haptic } from './native.js';

/** The screen lives in the address (#/discover, #/chat/12, #/chat/12/profile) so reload, Back and Forward keep it. */
function readView() {
  const [, name, id, sub] = window.location.hash.split('/');
  if (name === 'chat' && Number(id)) return { name: 'chat', id: Number(id), sub: sub || null };
  return { name: name === 'discover' ? 'discover' : '' };
}
const hashFor = (v) => (v.name === 'chat' ? `#/chat/${v.id}${v.sub ? `/${v.sub}` : ''}` : '#/discover');

function useStored(key, initial) {
  const [value, setValue] = useState(() => {
    try { return JSON.parse(sessionStorage.getItem(key)) ?? initial; } catch { return initial; }
  });
  useEffect(() => { sessionStorage.setItem(key, JSON.stringify(value)); }, [key, value]);
  return [value, setValue];
}

const Legal = ({ children, path }) => (
  <a href={`${SITE}${path}`} target="_blank" rel="noreferrer" onClick={(e) => { e.preventDefault(); openPage(`${SITE}${path}`); }}>{children}</a>
);

function Onboarding({ me, interests, characters, onDone }) {
  const [name, setName] = useStored('wl-name', me.name || '');
  const [picked, setPicked] = useStored('wl-interests', me.interests || []);
  const [error, setError] = useState('');
  // The apps ask for an adult and for a clear yes before anything is shared with the AI model.
  const [adult, setAdult] = useState(false);
  const [aiOk, setAiOk] = useState(me.aiAvailable ? null : false);
  const [busy, setBusy] = useState(false);
  const ready = name.trim() && adult && aiOk !== null;
  const toggle = (i) => setPicked((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]));
  const submit = async (e) => {
    e.preventDefault();
    if (busy || !ready) return;
    setBusy(true);
    setError('');
    try {
      onDone((await api('/onboarding', { name, interests: picked, aiOk, adult, termsVersion: me.termsVersion, aiEpoch: me.aiEpoch, provider: me.provider })).me);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };
  return (
    <main className="onboard">
      <form className="onboard-card" onSubmit={submit}>
        <div className="brand brand-lg"><Icon.logo width="44" height="44" /> Wavelength</div>
        <h1><Rise>Make the first move. They always write back.</Rise></h1>
        <p className="muted">
          {characters ? `${characters} characters` : 'Characters'}, zero small talk you don't want. Like who you like, say what you mean, and see where it goes.
        </p>
        <label htmlFor="name">First things first: what's your name?</label>
        <input id="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={30} placeholder="Your name" autoComplete="given-name" enterKeyHint="done" autoFocus={hasMouse()} />
        <p className="field-label" id="into">What are you into? <span className="muted">We'll introduce your kind of people first.</span></p>
        <div className="chips" role="group" aria-labelledby="into">
          {interests.map((i) => (
            <button type="button" key={i} className={`chip ${picked.includes(i) ? 'on' : ''}`} onClick={() => toggle(i)} aria-pressed={picked.includes(i)}>
              {i}
            </button>
          ))}
        </div>
        <fieldset className="consent">
          <legend>Who writes the replies?</legend>
          <p className="muted small">
            Characters are fictional. {me.aiAvailable
              ? `For AI replies, we send your name and new messages, photos and recordings to ${me.provider}. You can choose scripted replies and change this in Settings.`
              : 'Only scripted replies are available right now.'}
          </p>
          <div className="row">
            <button type="button" disabled={!me.aiAvailable} className={`chip ${aiOk === true ? 'on' : ''}`} aria-pressed={aiOk === true} onClick={() => setAiOk(true)}>Allow AI replies</button>
            <button type="button" className={`chip ${aiOk === false ? 'on' : ''}`} aria-pressed={aiOk === false} onClick={() => setAiOk(false)}>Scripted replies only</button>
          </div>
        </fieldset>
        <label className="check">
          <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
          <span>I am 18 or older and agree to the <Legal path="/terms.html">terms</Legal> and <Legal path="/privacy.html">privacy policy</Legal>.</span>
        </label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn primary big" disabled={!ready || busy}>Let's go</button>
        <p className="muted small hint">{ready ? 'Interests are optional.' : name.trim() ? 'Choose how replies are written and confirm you are 18 or older.' : 'Enter a name to continue. Interests are optional.'}</p>
        <Support />
      </form>
    </main>
  );
}

function Wallet({ wallet, rules, onWallet, notify }) {
  useSeconds();
  const left = wallet.nextEnergyAt ? Math.max(0, wallet.nextEnergyAt - Date.now()) : 0;
  const act = (path) => api(path, path === '/energy/refill' ? { cost: rules.refillCost } : {}).then((d) => onWallet(d.wallet)).catch((e) => notify(e.message));
  const untilClaim = Math.max(0, (wallet.nextClaimAt || 0) - Date.now());
  const claimIn = untilClaim >= 3600000 ? `${Math.floor(untilClaim / 3600000)}h ${Math.floor(untilClaim / 60000) % 60}m` : `${Math.ceil(untilClaim / 60000)}m`;
  const mmss = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
  return (
    <section className="wallet" aria-label="Energy and gems">
      <div className="wallet-row">
        <span className="stat energy"><Icon.bolt /> <b>{wallet.energy}</b>/{wallet.maxEnergy}</span>
        <span className="stat gems"><Icon.gem /> <b>{wallet.gems}</b></span>
      </div>
      <div className="bar" aria-hidden="true"><i style={{ width: `${(wallet.energy / wallet.maxEnergy) * 100}%` }} /></div>
      <p className="wallet-note">
        {wallet.nextEnergyAt
          ? `+1 energy in ${mmss} · full in ${Math.ceil((left + (wallet.maxEnergy - wallet.energy - 1) * rules.regenMs) / 60000)} min`
          : 'Energy full. Each message uses 1.'}
      </p>
      <div className="wallet-actions">
        <button className="btn small" disabled={!wallet.canClaim} onClick={() => act('/gems/claim')}>
          {wallet.canClaim ? `Claim ${rules.dailyGems} daily gems` : `Daily gems again in ${claimIn}`}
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
  const [view, setViewState] = useState(readView);
  const [menu, setMenu] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [typing, setTyping] = useState({});
  const [toast, setToast] = useState('');
  const [settings, setSettings] = useState(false);
  const [viewing, setViewing] = useState(null);
  const [offline, setOffline] = useState(false);
  // The live stream pauses in the background. In the apps, new messages arrive as notifications instead.
  const [foreground, setForeground] = useState(true);
  const chatRef = useRef(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  // On a phone the wallet and account links sit in a menu, and are only built while it is open.
  const narrow = useQuery('(max-width: 820px)');

  // `replace` swaps the current history entry (closing a panel); otherwise Back returns to the previous screen.
  const setView = useCallback((v, replace = false) => {
    if (hashFor(v) !== window.location.hash) window.history[replace ? 'replaceState' : 'pushState']({ inApp: !replace || !!window.history.state?.inApp }, '', hashFor(v));
    setViewState(v);
    setMenu(false);
  }, []);
  useEffect(() => {
    const sync = () => { setViewState(readView()); setMenu(false); };
    window.addEventListener('popstate', sync);
    window.addEventListener('hashchange', sync);
    return () => { window.removeEventListener('popstate', sync); window.removeEventListener('hashchange', sync); };
  }, []);

  const toastTimer = useRef(null);
  const notify = useCallback((msg) => {
    // Each message gets its full time on screen, even right after another.
    clearTimeout(toastTimer.current);
    setToast(msg);
    toastTimer.current = setTimeout(() => setToast(''), 3500);
  }, []);
  const latestWallet = useRef(0);
  const player = useRef(null);
  const refreshSeq = useRef(0);
  const startCtrl = useRef(null);
  if (!startCtrl.current) startCtrl.current = createStartController();
  const setWallet = useCallback((wallet) => {
    if (wallet.now < latestWallet.current) return;
    latestWallet.current = wallet.now;
    setMe((m) => ({ ...m, wallet: localWallet(wallet, Date.now()) }));
  }, []);
  const takeMe = useCallback((next) => {
    if (player.current && player.current !== next.playerId) {
      window.location.reload();
      return;
    }
    player.current = next.playerId;
    const wallet = localWallet(next.wallet, Date.now());
    const keepWallet = next.wallet.now < latestWallet.current;
    latestWallet.current = Math.max(latestWallet.current, next.wallet.now);
    setMe((m) => ({ ...(m && next.aiEpoch < m.aiEpoch ? m : next), wallet: keepWallet && m ? m.wallet : wallet }));
  }, []);
  const refreshMe = useCallback(async () => {
    const seq = ++refreshSeq.current;
    try {
      const d = await api('/profile');
      if (seq === refreshSeq.current) { setBoot(d); takeMe(d.me); }
    } catch (e) {
      if (seq === refreshSeq.current && e.status === 401) setOffline('expired');
    }
  }, [takeMe]);
  useEffect(() => {
    window.addEventListener('wl-refresh', refreshMe);
    return () => window.removeEventListener('wl-refresh', refreshMe);
  }, [refreshMe]);
  useEffect(() => { if (settings) refreshMe(); }, [settings, refreshMe]);
  // Energy that has come back is added here when it is due, so the phone does not have to ask the server for it.
  const regenMs = boot?.rules.regenMs;
  const wallet = me?.wallet;
  useEffect(() => {
    const at = wallet ? walletChangesAt(wallet) : Infinity;
    if (at === Infinity) return undefined;
    const t = setTimeout(() => setMe((m) => ({ ...m, wallet: walletAt(m.wallet, regenMs, Date.now()) })), Math.min(2 ** 31 - 1, Math.max(0, at - Date.now()) + 50));
    return () => clearTimeout(t);
  }, [wallet, regenMs, foreground]);
  // Typing follows the server's list, so a reply that landed while the app was away or the stream was down does not stay stuck.
  const loadMatches = useCallback(() => api('/matches').then((d) => {
    setMatches((old) => withMatches(old, d.matches));
    setTyping(typingOf(d.matches));
  }), []);
  const upsertMatch = useCallback((match) => setMatches((list) => withMatch(list, match)), []);

  const start = useCallback(() => {
    startCtrl.current.run(async () => {
      setOffline(false);
      const d = await api('/me');
      setBoot(d);
      takeMe(d.me);
      const m = d.me.onboarded ? await api('/matches') : { matches: [] };
      setMatches(m.matches);
      // A reply that was on its way before a reload still shows as typing.
      setTyping(typingOf(m.matches));
      const at = readView();
      const known = at.name === 'discover' || (at.name === 'chat' && m.matches.some((x) => x.id === at.id));
      if (!known) setView(m.matches.length ? { name: 'chat', id: m.matches[0].id } : { name: 'discover' }, true);
    }, (e) => setOffline(classifyStartupError(e)));
  }, []);
  // The app's own start screen takes over from the phone's as soon as it is drawn. Waiting for the server here left
  // people on a frozen splash screen when the connection was bad.
  useEffect(() => { hideSplash(); start(); }, [start]);
  useEffect(() => {
    if (!shouldAutoRetryOnline(offline)) return undefined;
    window.addEventListener('online', start);
    return () => window.removeEventListener('online', start);
  }, [offline, start]);

  // Native: Android's Back button, the app going to the background, tapped notifications and the full-screen viewer.
  useEffect(() => {
    const undo = [onBackButton(), onAppState((on) => { setForeground(on); if (on) clearBadge(); }), Promise.resolve(onView(setViewing))];
    return () => undo.forEach((p) => p.then((f) => f?.()));
  }, []);
  // On the website, a tab left in the background for a minute closes its live stream and catches up when it is looked at
  // again. A browser allows only a few open streams per site, and a phone's battery pays for each one.
  useEffect(() => {
    if (isNative) return undefined;
    let t = null;
    const change = () => {
      clearTimeout(t);
      if (document.hidden) t = setTimeout(() => setForeground(false), 60000);
      else setForeground(true);
    };
    document.addEventListener('visibilitychange', change);
    return () => { clearTimeout(t); document.removeEventListener('visibilitychange', change); };
  }, []);
  const hasMatch = matches.length > 0;
  useEffect(() => {
    // Asked once they have someone who may write to them.
    if (!PUSH_ENABLED || !me?.onboarded || !hasMatch) return undefined;
    const off = setupPush((token) => api('/push', { token, platform }), (id) => setView({ name: 'chat', id }));
    return () => { off.then((f) => f()); };
  }, [me?.onboarded, hasMatch]);

  // Live events, with polling as a fallback when the stream is down.
  useEffect(() => {
    if (!me?.onboarded || !foreground) return undefined;
    const catchUp = () => { refreshMe(); loadMatches().catch(() => {}); chatRef.current?.reload(); };
    const es = openEvents();
    // Whatever arrived while there was no connection is fetched as soon as there is one again.
    es.addEventListener('open', catchUp);
    es.addEventListener('settings', refreshMe);
    es.addEventListener('ping', ({ data }) => {
      if (data && data !== '1') api('/events/ack', { token: data }).catch(() => {});
    });
    es.addEventListener('typing', (e) => {
      const { matchId } = JSON.parse(e.data);
      setTyping((t) => ({ ...t, [matchId]: true }));
    });
    es.addEventListener('new_message', (e) => {
      const d = JSON.parse(e.data);
      // More parts of the same reply may be on their way.
      setTyping((t) => ({ ...t, [d.matchId]: !!d.match.replying }));
      const open = viewRef.current.name === 'chat' && viewRef.current.id === d.matchId && !document.hidden;
      upsertMatch(open ? { ...d.match, unread: 0 } : d.match);
      chatRef.current?.onEvent(d);
    });
    es.addEventListener('read', (e) => chatRef.current?.onRead(JSON.parse(e.data).matchId));
    es.addEventListener('wallet', (e) => setWallet(JSON.parse(e.data)));
    const poll = setInterval(() => { if (!es.open && !document.hidden && navigator.onLine !== false) catchUp(); }, 6000);
    const shown = () => { if (!document.hidden) { refreshMe(); es.retry(); } };
    document.addEventListener('visibilitychange', shown);
    return () => { es.close(); clearInterval(poll); document.removeEventListener('visibilitychange', shown); };
  }, [me?.onboarded, foreground, refreshMe]);

  if (offline) {
    const title = offline === 'storage' ? 'Sign-in could not be saved'
      : offline === 'expired' ? 'Sign-in unavailable'
      : "Can't reach Wavelength";
    const body = offline === 'storage' ? 'Your device could not save sign-in credentials. Check device storage; reopening the app may create a separate profile.'
      : offline === 'expired' ? 'Try reconnecting before starting a separate profile. A new profile cannot recover earlier chats.'
      : 'Check your connection and try again.';
    return (
      <main className="onboard">
        <div className="onboard-card">
          <div className="brand brand-lg"><Icon.logo width="44" height="44" /> Wavelength</div>
          <h1>{title}</h1>
          <p className="muted">{body}</p>
          {offline !== 'storage' && <button className="btn primary big" onClick={start}>Try again</button>}
          {offline === 'expired' && <button className="btn" onClick={async () => {
            if (!window.confirm('Start a separate profile on this device?')) return;
            try {
              await api('/session/new', { confirm: true });
              sessionStorage.clear();
              window.location.reload();
            } catch (e) { window.alert(e.message); }
          }}>Start a separate profile</button>}
          <Support />
        </div>
      </main>
    );
  }
  if (!boot || !me) return <div className="splash"><Icon.logo width="56" height="56" /></div>;
  if (me.ageHold) return <main className="onboard">
    <section className="onboard-card">
      <h1>Play is paused</h1>
      <p>Wavelength is for people aged 18 and over. If we misunderstood your age, contact <a href="mailto:dave@insbyr.com">dave@insbyr.com</a> with your player ID. Please don’t email identity documents.</p>
      <p>Player ID <code style={{ overflowWrap: 'anywhere' }}>{me.playerId}</code></p>
      <Support />
      <button className="btn" onClick={refreshMe}>Check status</button>
      <button className="btn danger small" onClick={() => setSettings(true)}>Delete my data</button>
      {toast && <p role="alert">{toast}</p>}
      {settings && <Settings key="held" me={me} notify={notify} onClose={() => setSettings(false)} />}
    </section>
  </main>;
  if (!me.onboarded) return <Onboarding key={JSON.stringify([me.playerId, me.termsVersion, me.provider, me.aiAvailable])} me={me} interests={boot.interests} characters={boot.characters}
    onDone={(next) => { takeMe(next); start(); }} />;

  const active = view.name === 'chat' ? matches.find((m) => m.id === view.id) : null;
  const reset = async () => {
    try {
      await api('/reset', {});
      window.location.hash = '#/discover';
      window.location.reload();
    } catch (e) {
      setConfirming(false);
      notify(e.message);
    }
  };
  const w = me.wallet;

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
            <button
              key={m.id}
              className={`match ${active?.id === m.id ? 'on' : ''}`}
              aria-current={active?.id === m.id ? 'page' : undefined}
              aria-label={`Chat with ${callName(m.character)}${m.unread ? `, ${m.unread} unread` : ''}`}
              onClick={() => setView({ name: 'chat', id: m.id })}>
              <Avatar look={m.character.look} photo={m.character.photos[0]} size={44} />
              <span className="match-text">
                <b>{callName(m.character)}</b>
                <small>
                  {typing[m.id] ? 'typing…' : m.ended ? 'Gone quiet' : m.last
                    ? `${m.last.sender === 'user' ? 'You: ' : ''}${m.last.kind === 'postcard' ? 'Sent a photo' : m.last.kind === 'image' ? m.last.text || 'Sent a picture' : m.last.kind === 'voice' ? `Voice message: ${m.last.text}` : m.last.text}`
                    : 'New match'}
                </small>
              </span>
              {m.unread > 0 && <span className="unread">{m.unread}</span>}
            </button>
          ))}
        </nav>
        <button
          className="more-toggle"
          aria-expanded={menu}
          aria-label={`Energy ${w.energy} of ${w.maxEnergy}, ${w.gems} gems. ${menu ? 'Close' : 'Open'} menu`}
          onClick={() => setMenu((o) => !o)}
        >
          <span className="stat energy"><Icon.bolt /> {w.energy}</span>
          <span className="stat gems"><Icon.gem /> {w.gems}</span>
        </button>
        <div className={`side-more ${menu ? 'open' : ''}`}>
          {(!narrow || menu) && <Wallet wallet={w} rules={boot.rules} onWallet={setWallet} notify={notify} />}
          <footer className="side-foot">
            <span>Hi, {me.name}</span>
            <span className="foot-links">
              <Support />
              <button className="link" onClick={() => { setMenu(false); setSettings(true); }}>Settings</button>
              <button className="link" onClick={() => { setMenu(false); setConfirming(true); }}>Start over</button>
            </span>
          </footer>
        </div>
      </aside>

      {active ? (
        <Chat
          key={active.id}
          me={me}
          ref={chatRef}
          match={active}
          sub={view.sub}
          onSub={(sub, replace = false) => {
            // Closing a panel this app opened steps back over its entry, so Back does not land on the same chat twice.
            if (!sub && !replace && view.sub && window.history.state?.inApp) window.history.back();
            // A date takes the profile's place, so closing it returns to the conversation.
            else setView({ name: 'chat', id: active.id, sub }, !sub || !!view.sub);
          }}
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
            haptic();
            if (open) setView({ name: 'chat', id: match.id });
          }}
        />
      )}
      {confirming && (
        <Dialog label="Start over" className="match-modal" onClose={() => setConfirming(false)}>
          <h2>Start over?</h2>
          <p className="muted">This clears your matches and chats. Your name, energy, gems and saved gift codes stay. Find codes in Settings.</p>
          <div className="row">
            <button className="btn" data-autofocus onClick={() => setConfirming(false)}>Keep everything</button>
            <button className="btn primary" onClick={reset}>Start over</button>
          </div>
        </Dialog>
      )}
      {settings && <Settings me={me} onMe={takeMe} refresh={refreshMe} notify={notify} onClose={() => setSettings(false)} />}
      {viewing && (
        <div className="viewer" role="dialog" aria-modal="true" aria-label={viewing.alt} onClick={() => setViewing(null)}>
          <img src={viewing.src} alt={viewing.alt} />
          <button className="btn small viewer-close" aria-label="Close picture" onClick={() => setViewing(null)}><Icon.x width="18" height="18" /></button>
        </div>
      )}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

/** Privacy and data: the AI choice, the policies, and deleting everything. */
function Settings({ me, onMe, refresh, notify, onClose }) {
  const [deleting, setDeleting] = useState(!!me.ageHold);
  const [busy, setBusy] = useState(false);
  const changing = useRef(false);
  const [gifts, setGifts] = useState(null);
  const setAi = async (aiOk) => {
    if (busy || changing.current) return;
    changing.current = true;
    setBusy(true);
    try {
      const d = await api('/settings', { aiOk, provider: me.provider, aiEpoch: me.aiEpoch });
      onMe(d.me);
    } catch (e) { notify(e.message); }
    finally { await refresh(); changing.current = false; setBusy(false); }
  };
  const erase = async () => {
    setBusy(true);
    try {
      const receipt = await api('/me', { playerId: me.playerId }, 'DELETE');
      if (receipt.ok !== true) throw new Error('Deletion could not be confirmed.');
      await clearToken();
      sessionStorage.clear();
      window.location.hash = '';
      window.location.reload();
    } catch (e) {
      notify(e.message);
      setBusy(false);
    }
  };
  if (deleting) {
    return (
      <Dialog label="Delete my data" className="match-modal" onClose={onClose}>
        <h2>Delete all your data?</h2>
        <p className="muted">This deletes your name, matches, chats, pictures, voice messages, energy and gems for good. It cannot be undone.</p>
        <div className="row">
          <button className="btn" data-autofocus onClick={() => me.ageHold ? onClose() : setDeleting(false)}>Keep my data</button>
          <button className="btn danger" disabled={busy} onClick={erase}>Delete everything</button>
        </div>
      </Dialog>
    );
  }
  return (
    <Dialog label="Settings" className="settings-modal" onClose={onClose}>
      <h2>Settings</h2>
      <p className="small">Player ID <code style={{ overflowWrap: 'anywhere' }}>{me.playerId}</code></p>
      <section className="setting">
        <h3>AI replies</h3>
        <p className="muted small">
          {me.aiAvailable ? `AI replies send your name and new messages, photos and recordings to ${me.provider}. After you turn AI off and on again, earlier chat stays out of new requests.` : 'AI and recording are unavailable. Replies are scripted.'}
        </p>
        <div className="row">
          <button disabled={busy || !me.aiAvailable} className={`chip ${me.aiOk ? 'on' : ''}`} aria-pressed={!!me.aiOk} onClick={() => setAi(true)}>On</button>
          <button disabled={busy} className={`chip ${!me.aiOk ? 'on' : ''}`} aria-pressed={!me.aiOk} onClick={() => setAi(false)}>Off</button>
        </div>
      </section>
      {isNative && (
        <section className="setting">
          <h3>Notifications</h3>
          <p className="muted small">New messages arrive as notifications while the app is closed. Turn them on or off in your phone's settings for Wavelength.</p>
        </section>
      )}
      <section className="setting">
        <h3>Saved gifts</h3>
        {gifts === null ? <button className="link" onClick={() => api('/gifts').then((d) => setGifts(d.gifts)).catch((e) => notify(e.message))}>Show my codes</button>
          : gifts.length ? gifts.map((g) => <p key={g.offerId}>{g.title} {g.value} · <code>{g.code}</code>
              {g.redeemBy && <small> · Use by {g.redeemBy}</small>}</p>) : <p>No codes yet.</p>}
      </section>
      <section className="setting">
        <h3>Privacy</h3>
        <p className="small">
          <Legal path="/privacy.html">Privacy policy</Legal> · <Legal path="/terms.html">Terms</Legal>
        </p>
        <button className="btn danger small" onClick={() => setDeleting(true)}>Delete my data</button>
      </section>
      <div className="row"><button className="btn" data-autofocus onClick={onClose}>Done</button></div>
    </Dialog>
  );
}
