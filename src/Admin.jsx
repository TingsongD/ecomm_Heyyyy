import React, { useCallback, useEffect, useState } from 'react';
import { Avatar } from './Art.jsx';
import './admin.css';

async function call(path, method = 'GET', body) {
  const res = await fetch(`/admin-api${path}`, {
    method, headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || 'Something went wrong.'), { status: res.status });
  return data;
}

const TABS = ['Overview', 'Reports', 'Offers', 'Users', 'Characters', 'Settings'];
const REASONS = { sexual: 'Sexual or explicit', hateful: 'Hateful or harassing', violent: 'Violent or threatening', self_harm: 'Encourages self-harm', minor: 'Involves a minor', scam: 'Spam or a scam', other: 'Something else' };
const TRIGGERS = { any: 'Any of these moments', level_up: 'When they reach a new level', date: 'After a date', ask: 'When they ask for one', chat: 'Unprompted, after a warm message' };
const KINDS = { coupon: 'Coupon code', gift_card: 'Gift card' };
const RULE_LABELS = {
  maxEnergy: 'Energy cap', regenMs: 'Energy refill time (ms per point)', startGems: 'Gems at sign-up', dailyGems: 'Daily gems',
  levelUpGems: 'Gems per new level', refillCost: 'Energy refill cost (gems)', unlockCost: 'Postcard unlock cost (gems)',
  rekindleCost: 'Rekindle cost (gems)', dateEnergy: 'Date cost (energy)', dateBonus: 'Date relationship bonus',
  secondDateGems: 'Second date cost (gems)', keepsakeCost: 'Keepsake photo cost (gems)',
  pictureGap: 'Messages between unprompted pictures', userPicturesPerDay: 'Generated pictures per user per day',
  picturesPerDay: 'Generated pictures per day, everyone',
  giftMinLevel: 'Lowest level for gifts (0 Strangers, 1 Acquainted, 2 Friends, 3 Close, 4 Inseparable)',
  giftsPerMonth: 'Gifts each character may send a person per month (0 = none)',
  aiPerUserPerDay: 'Model replies per user per day (then scripted)',
  aiPerDay: 'Model replies per day, everyone (then scripted)',
  newUsersPerHour: 'New players one network may start per hour',
};
const day = (ms) => (ms ? new Date(ms).toLocaleDateString() : '');

export default function Admin() {
  const [session, setSession] = useState(null);
  const [tab, setTab] = useState('Overview');
  const refresh = useCallback(() => call('/session').then(setSession).catch(() => setSession({ enabled: false })), []);
  useEffect(() => { document.title = 'Wavelength admin'; refresh(); }, [refresh]);

  if (!session) return null;
  if (!session.signedIn) return <Login enabled={session.enabled} onDone={refresh} />;
  const Tab = { Overview, Reports, Offers, Users, Characters, Settings }[tab];
  return (
    <div className="admin">
      <header className="admin-top">
        <h1>Wavelength admin</h1>
        <nav className="admin-tabs">
          {TABS.map((t) => <button key={t} className={t === tab ? 'on' : ''} onClick={() => setTab(t)}>{t}</button>)}
        </nav>
        <button className="btn small" onClick={() => call('/logout', 'POST').then(refresh)}>Sign out</button>
      </header>
      <main className="admin-main"><Tab onSignedOut={refresh} /></main>
    </div>
  );
}

function Login({ enabled, onDone }) {
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const submit = (e) => {
    e.preventDefault();
    call('/login', 'POST', { password }).then(onDone, (err) => setError(err.message));
  };
  return (
    <div className="admin admin-login">
      <form onSubmit={submit}>
        <h1>Admin sign-in</h1>
        {enabled ? (
          <>
            <label className="stack">Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoFocus autoComplete="current-password" />
            </label>
            {error && <p className="error" role="alert">{error}</p>}
            <button className="btn primary">Sign in</button>
          </>
        ) : <p>The dashboard is switched off: the server has no admin password set.</p>}
      </form>
    </div>
  );
}

/** Loads a path; a lost sign-in sends the admin back to the password screen. */
function useLoad(path, onSignedOut) {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const load = useCallback(() => call(path).then((d) => { setData(d); setError(''); }, (err) => {
    if (err.status === 401) onSignedOut(); else setError(err.message);
  }), [path, onSignedOut]);
  useEffect(() => { load(); }, [load]);
  return [data, load, error, setError];
}

function Overview({ onSignedOut }) {
  const [d, , error] = useLoad('/overview', onSignedOut);
  if (!d) return <p className="error">{error}</p>;
  const stats = [
    [d.users, 'People signed up'], [d.newUsers, 'New in the last day'], [d.matches, 'Matches'], [d.messages, 'Messages'],
    [d.messagesToday, 'Messages in the last day'], [d.voiceMessages, 'Voice messages'], [d.picturesToday, 'Generated pictures, last day'],
    [d.offersSent, 'Gift cards and codes sent'], [d.offersCopied, 'Codes copied'], [d.aiRepliesToday, 'Model calls, last day'], [d.openReports, 'Reports to look at'],
  ];
  return (
    <>
      <div className="stats">{stats.map(([n, label]) => <div className="stat" key={label}><b>{n}</b><span>{label}</span></div>)}</div>
      <section className="panel">
        <h2>AI model</h2>
        <p>{!d.ai.available ? 'No model key on the server: replies are scripted.' : d.ai.on ? 'On: a model writes replies, reads pictures and voice, and makes pictures.' : 'Switched off in Settings: replies are scripted.'}</p>
      </section>
      <section className="panel">
        <h2>By character</h2>
        <table>
          <thead><tr><th>Character</th><th>Matches</th><th>Messages</th></tr></thead>
          <tbody>{d.byCharacter.map((c) => <tr key={c.id}><td>{c.name}</td><td>{c.matches}</td><td>{c.messages}</td></tr>)}</tbody>
        </table>
      </section>
    </>
  );
}

/** What people reported from the chat screen. Both app stores expect someone to read and act on these. */
function Reports({ onSignedOut }) {
  const [d, load, error, setError] = useLoad('/reports', onSignedOut);
  const fail = (err) => (err.status === 401 ? onSignedOut() : setError(err.message));
  if (!d) return <p className="error">{error}</p>;
  return (
    <section className="panel">
      <h2>Reported replies</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {d.reports.length === 0 ? <p>Nobody has reported a reply.</p> : (
        <table>
          <thead><tr><th>When</th><th>Character</th><th>Reason</th><th>What was said</th><th /></tr></thead>
          <tbody>
            {d.reports.map((r) => (
              <tr key={r.id}>
                <td>{new Date(r.created_at).toLocaleString()}</td>
                <td>{r.character}</td>
                <td>{REASONS[r.reason] || r.reason}</td>
                <td><div className="report-text">{r.text || (r.evidence ? 'Reported attachment' : 'Attachment unavailable')}
                  {r.evidence && <p><a href={`/admin-api/reports/${r.id}/media`} target="_blank" rel="noreferrer">Inspect reported {r.evidence}</a></p>}
                  {r.note && <p className="muted">Their note: {r.note}</p>}</div></td>
                <td className="acts">{r.resolved ? <span className="pill on">Done</span>
                  : <button className="btn small" onClick={() => call(`/reports/${r.id}/resolve`, 'POST').then(load, fail)}>Mark done</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

const BLANK = { kind: 'coupon', title: '', code: '', codes: '', value: '', description: '', trigger: 'any', minLevel: 0, maxGrants: 0, expiresAt: '', redeemBy: '', active: true };

function Offers({ onSignedOut }) {
  const [d, load, error, setError] = useLoad('/offers', onSignedOut);
  const [form, setForm] = useState(BLANK);
  const [grants, setGrants] = useState(null);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value });
  const fail = (err) => (err.status === 401 ? onSignedOut() : setError(err.message));
  const submit = (e) => {
    e.preventDefault();
    const body = { ...form, minLevel: Math.max(form.minLevel, d.levels[0].level), code: form.kind === 'gift_card' ? '' : form.code, expiresAt: form.expiresAt ? new Date(`${form.expiresAt}T23:59:59`).getTime() : null };
    call(form.id ? `/offers/${form.id}` : '/offers', form.id ? 'PUT' : 'POST', body).then(() => { setForm(BLANK); load(); }, fail);
  };
  const edit = (o) => {
    const p = (n) => String(n).padStart(2, '0');
    const x = o.expiresAt && new Date(o.expiresAt);
    setForm({ ...o, codes: '', redeemBy: o.redeemBy || '', expiresAt: x ? `${x.getFullYear()}-${p(x.getMonth() + 1)}-${p(x.getDate())}` : '' });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
  const remove = (o) => window.confirm(`Delete "${o.title}"? Codes already sent stay in those chats.`) && call(`/offers/${o.id}`, 'DELETE').then(load, fail);
  const toggle = (o) => call(`/offers/${o.id}`, 'PUT', { ...o, active: !o.active }).then(load, fail);
  if (!d) return <p className="error">{error}</p>;
  return (
    <>
      <section className="panel">
        <h2>{form.id ? 'Edit offer' : 'Add a gift card or coupon code'}</h2>
        <form onSubmit={submit}>
          <div className="form-grid">
            <label>Type<select value={form.kind} onChange={set('kind')}>{Object.entries(KINDS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Title<input value={form.title} onChange={set('title')} placeholder="Coffee on us" maxLength={80} required /></label>
            {form.kind === 'coupon' && <label>Shared code<input value={form.code} onChange={set('code')} placeholder="WAVE-COFFEE-10" maxLength={60} required={!form.codes?.trim() && !form.pool} /></label>}
            <label>Value shown<input value={form.value} onChange={set('value')} placeholder="$10 or 20% off" maxLength={40} /></label>
            <label>Characters send it<select value={form.trigger} onChange={set('trigger')}>{Object.entries(TRIGGERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>From relationship level<select value={Math.max(form.minLevel, d.levels[0].level)} onChange={set('minLevel')}>{d.levels.map((l) => <option key={l.level} value={l.level}>{l.name}</option>)}</select></label>
            <label>People who can get it (0 = no limit)<input type="number" min="0" value={form.maxGrants} onChange={set('maxGrants')} /></label>
            <label>Last day to send it<input type="date" value={form.expiresAt} onChange={set('expiresAt')} /></label>
            <label>Last day to redeem (issuer date, optional)<input type="date" value={form.redeemBy} onChange={set('redeemBy')} /></label>
            <label className="wide">Unique codes, one per line (each person gets their own; a gift card needs this)<textarea required={form.kind === 'gift_card' && !form.pool} value={form.codes} onChange={set('codes')} placeholder={form.pool ? `${form.poolLeft} of ${form.pool} left. Paste more to add them.` : 'CODE-0001\nCODE-0002'} /></label>
            <label className="wide">Description and terms<textarea value={form.description} onChange={set('description')} maxLength={300} placeholder="Where it works and any conditions" /></label>
          </div>
          <div className="row">
            <label className="check"><input type="checkbox" checked={form.active} onChange={set('active')} /> Active</label>
            <button className="btn primary">{form.id ? 'Save changes' : 'Add offer'}</button>
            {form.id && <button type="button" className="btn" onClick={() => setForm(BLANK)}>Cancel</button>}
            {error && <span className="error" role="alert">{error}</span>}
          </div>
        </form>
      </section>
      <section className="panel">
        <h2>Offers</h2>
        <p className="muted">Each person gets an offer once. Gift cards require a 24-hour-old account and are limited to one per network every 24 hours.</p>
        {d.offers.length === 0 ? <p>No offers yet. Add one above and characters start sending it.</p> : (
          <table>
            <thead><tr><th>Offer</th><th>Code</th><th>Sent when</th><th>Sent</th><th>Copied</th><th>Send by / Use by</th><th>Status</th><th /></tr></thead>
            <tbody>
              {d.offers.map((o) => (
                <tr key={o.id}>
                  <td><b>{o.title}</b><br /><span className="muted">{KINDS[o.kind]}{o.value ? `, ${o.value}` : ''}</span></td>
                  <td>{o.pool ? <span>{o.poolLeft} of {o.pool} unique left</span> : <code>{o.code}</code>}</td>
                  <td>{TRIGGERS[o.trigger]}<br /><span className="muted">from {d.levels.find((l) => l.level === o.minLevel)?.name}</span></td>
                  <td>{o.granted}{o.maxGrants ? ` of ${o.maxGrants}` : ''}</td>
                  <td>{o.copied}</td>
                  <td>{day(o.expiresAt) || 'No end'}<br />{o.redeemBy || 'Unspecified'}</td>
                  <td><span className={`pill ${o.active ? 'on' : 'off'}`}>{o.active ? 'Active' : 'Paused'}</span></td>
                  <td className="acts">
                    <button className="btn small" onClick={() => call(`/offers/${o.id}/grants`).then((g) => setGrants({ offer: o, rows: g.grants }), fail)}>Who got it</button>
                    <button className="btn small" onClick={() => toggle(o)}>{o.active ? 'Pause' : 'Resume'}</button>
                    <button className="btn small" onClick={() => edit(o)}>Edit</button>
                    <button className="btn small" onClick={() => remove(o)}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      {grants && (
        <section className="panel">
          <h2>Who got "{grants.offer.title}"</h2>
          {grants.rows.length === 0 ? <p>Nobody yet.</p> : (
            <table>
              <thead><tr><th>Person</th><th>From</th><th>Code</th><th>When</th><th>Copied</th></tr></thead>
              <tbody>{grants.rows.map((g, i) => <tr key={i}><td>{g.name || 'Deleted user'}</td><td>{g.characterId || ''}</td><td><code>{g.code || ''}</code></td><td>{new Date(g.at).toLocaleString()}</td><td>{g.copiedAt ? new Date(g.copiedAt).toLocaleString() : ''}</td></tr>)}</tbody>
            </table>
          )}
        </section>
      )}
    </>
  );
}

function Users({ onSignedOut }) {
  const [query, setQuery] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const path = `/users?q=${encodeURIComponent(search)}&page=${page}`;
  return <section className="panel">
    <h2>Users</h2>
    <form className="row" onSubmit={(e) => { e.preventDefault(); setSearch(query.trim()); setPage(1); }}>
      <label>Player ID or name<input type="search" value={query} maxLength={80} onChange={(e) => setQuery(e.target.value)} /></label>
      <button className="btn primary">Search</button>
      <button type="button" className="btn" onClick={() => { setQuery(''); setSearch(''); setPage(1); }}>Clear</button>
    </form>
    <UsersPage key={path} path={path} onSignedOut={onSignedOut} setPage={setPage} />
  </section>;
}

function UsersPage({ path, onSignedOut, setPage }) {
  const [d, load, error, setError] = useLoad(path, onSignedOut);
  const fail = (err) => (err.status === 401 ? onSignedOut() : setError(err.message));
  const gems = (u) => {
    const n = Number(window.prompt(`Gems to add to ${u.name} (negative to remove)`, '50'));
    if (n) call(`/users/${u.id}/grant`, 'POST', { gems: n }).then(load, fail);
  };
  const remove = (u) => window.confirm(`Delete ${u.name} (${u.id}) and all their chats? This cannot be undone.`) && call(`/users/${u.id}`, 'DELETE').then(load, fail);
  if (!d) return <p className="error">{error}</p>;
  return (
    <>
      <div className="row">
        <button className="btn small" disabled={d.page <= 1} onClick={() => setPage(d.page - 1)}>Previous</button>
        <span>{d.total} players · Page {d.page} of {d.pages}</span>
        <button className="btn small" disabled={d.page >= d.pages} onClick={() => setPage(d.page + 1)}>Next</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {d.users.length === 0 ? <p>No matching players.</p> : (
        <table>
          <thead><tr><th>Name</th><th>Joined</th><th>Matches</th><th>Messages sent</th><th>Offers</th><th>Gems</th><th>Energy</th><th /></tr></thead>
          <tbody>
            {d.users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}<br /><code>{u.id}</code></td><td>{day(u.createdAt)}</td><td>{u.matches}</td><td>{u.sent}</td><td>{u.offers}</td><td>{u.gems}</td><td>{u.energy}</td>
                <td className="acts">
                  {!!u.ageHold && <button className="btn small" onClick={() => {
                    if (window.confirm(`Have you independently confirmed that ${u.name} (${u.id}) is at least 18? Their player ID alone is insufficient.`))
                      call(`/users/${u.id}/confirm-adult`, 'POST', { verified: true }).then(load, fail);
                  }}>Release age hold</button>}
                  <button className="btn small" onClick={() => gems(u)}>Give gems</button>
                  <button className="btn small" onClick={() => call(`/users/${u.id}/grant`, 'POST', { refill: true }).then(load, fail)}>Refill energy</button>
                  <button className="btn small" onClick={() => remove(u)}>Delete</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </>
  );
}

function Characters({ onSignedOut }) {
  const [d, load, error] = useLoad('/characters', onSignedOut);
  const [find, setFind] = useState('');
  if (!d) return <p className="error">{error}</p>;
  const wanted = find.trim().toLowerCase();
  const shown = d.characters.filter((c) => !wanted || c.name.toLowerCase().includes(wanted) || c.id.includes(wanted));
  return (
    <section className="panel">
      <h2>Characters</h2>
      <p className="muted">The role, tagline and bio show on profiles and shape how the model writes each character.</p>
      <label className="stack">Find a character<input type="search" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name or id" /></label>
      {shown.slice(0, 40).map((c) => <CharacterRow key={c.id} c={c} onSaved={load} onSignedOut={onSignedOut} />)}
      {shown.length > 40 && <p className="muted">Showing 40 of {shown.length}. Search to find the rest.</p>}
    </section>
  );
}

function CharacterRow({ c, onSaved, onSignedOut }) {
  const [form, setForm] = useState(c);
  const [note, setNote] = useState('');
  const set = (k) => (e) => { setNote(''); setForm({ ...form, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }); };
  const save = () => call(`/characters/${c.id}`, 'PUT', form).then(() => { setNote('Saved'); onSaved(); },
    (err) => (err.status === 401 ? onSignedOut() : setNote(err.message)));
  return (
    <div className="char-row">
      {c.photo ? <img src={c.photo} alt="" loading="lazy" /> : <Avatar look={c.look} size={72} />}
      <div>
        <h3>{c.name}, {c.age}</h3>
        <div className="form-grid">
          <label>Role<input value={form.role} onChange={set('role')} maxLength={600} /></label>
          <label>Tagline<input value={form.tagline} onChange={set('tagline')} maxLength={600} /></label>
          <label className="wide">Bio<textarea value={form.bio} onChange={set('bio')} maxLength={600} /></label>
        </div>
        <div className="row">
          <label className="check"><input type="checkbox" checked={form.hidden} onChange={set('hidden')} /> Hide from Discover</label>
          <button className="btn small primary" onClick={save}>Save</button>
          {note && <span className="muted" role="status">{note}</span>}
        </div>
      </div>
    </div>
  );
}

function Settings({ onSignedOut }) {
  const [d, load, error, setError] = useLoad('/settings', onSignedOut);
  const [rules, setRules] = useState(null);
  const [note, setNote] = useState('');
  useEffect(() => { if (d) setRules(d.rules); }, [d]);
  const fail = (err) => (err.status === 401 ? onSignedOut() : setError(err.message));
  if (!d || !rules) return <p className="error">{error}</p>;
  const save = (e) => {
    e.preventDefault();
    call('/settings', 'PUT', { rules }).then(() => { setNote('Saved'); setError(''); load(); }, fail);
  };
  return (
    <>
      <section className="panel">
        <h2>AI model</h2>
        {d.ai.available ? (
          <label className="check">
            <input type="checkbox" checked={d.ai.on} onChange={(e) => call('/settings', 'PUT', { aiOn: e.target.checked }).then(load, fail)} />
            A model writes replies, reads pictures and voice, and makes pictures. Off means scripted replies.
          </label>
        ) : <p>No model key on the server, so replies are scripted.</p>}
      </section>
      <section className="panel">
        <h2>Energy, gems and limits</h2>
        <form onSubmit={save}>
          <div className="form-grid">
            {Object.keys(rules).map((k) => (
              <label key={k}>{RULE_LABELS[k] || k}
                <input type="number" value={rules[k]} onChange={(e) => { setNote(''); setRules({ ...rules, [k]: e.target.value }); }} />
                <span>Default {d.defaults[k]}</span>
              </label>
            ))}
          </div>
          <div className="row">
            <button className="btn primary">Save settings</button>
            <button type="button" className="btn" onClick={() => setRules(d.defaults)}>Fill in defaults</button>
            {note && <span className="muted" role="status">{note}</span>}
            {error && <span className="error" role="alert">{error}</span>}
          </div>
        </form>
      </section>
    </>
  );
}
