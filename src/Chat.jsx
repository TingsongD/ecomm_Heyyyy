import React, { forwardRef, memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import Support from './Support.jsx';
import { outbox, readQueue } from './outbox.js';
import { declaresMinor, isCrisis } from '../server/support.js';
import { api, UPLOAD_TIMEOUT } from './api.js';
import { hasMouse, useSeconds } from './hooks.js';
import { useMedia, viewPicture } from './media.js';
import { copyText } from './native.js';
import Dialog from './Dialog.jsx';
import { Avatar, Icon, Photos, Scene } from './Art.jsx';
import { addMessages, callName, unansweredChoices, withLatest } from './state.js';

const PAGE = 50; // messages fetched at a time

function Postcard({ msg, cost, onUnlock }) {
  const locked = msg.meta.locked;
  return (
    <figure className={`postcard ${locked ? 'locked' : ''}`}>
      <div className="postcard-art">{locked ? <div className="postcard-blank" /> : <Scene name={msg.meta.scene} />}</div>
      {locked ? (
        <button className="btn primary unlock" onClick={onUnlock}><Icon.lock /> Unlock photo · {msg.meta.cost ?? cost} gems</button>
      ) : (
        <figcaption>{msg.text}</figcaption>
      )}
    </figure>
  );
}

// Shrinks a chosen picture in the browser so it uploads fast and stays under the server's limit.
async function shrink(file, max = 1280) {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', 0.82);
}

function Picture({ msg }) {
  const src = useMedia(msg.meta.media);
  const alt = msg.sender === 'user' ? 'Picture you sent' : 'Picture they sent';
  return (
    <figure className="picture">
      <a href={src || undefined} target="_blank" rel="noreferrer" onClick={(e) => viewPicture(e, src, alt)}>
        {src ? <img src={src} alt={alt} loading="lazy" /> : <span className="picture-wait" role="img" aria-label={alt} />}
      </a>
      {msg.text && <figcaption>{msg.text}</figcaption>}
    </figure>
  );
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s) % 60).padStart(2, '0')}`;

/** A voice message: a play button, and the words said in it. */
function Voice({ msg }) {
  const ref = useRef(null);
  const src = useMedia(msg.meta.media);
  const [playing, setPlaying] = useState(false);
  const [length, setLength] = useState(null);
  const who = msg.sender === 'user' ? 'your' : 'their';
  return (
    <div className="bubble voice">
      <audio
        ref={ref}
        src={src || undefined}
        preload="metadata"
        onLoadedMetadata={(e) => Number.isFinite(e.target.duration) && setLength(e.target.duration)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
      />
      <button type="button" className="btn play" aria-label={playing ? `Pause ${who} voice message` : `Play ${who} voice message`}
        onClick={() => (playing ? ref.current.pause() : ref.current.play().catch(() => {}))}>
        {playing ? <Icon.pause /> : <Icon.play />}
      </button>
      <span className="voice-text"><small>Voice message{length ? ` · ${clock(length)}` : ''}</small>{msg.text}</span>
    </div>
  );
}

const MAX_VOICE_SECONDS = 60;

function NoEnergy({ wallet, rules, onWallet, notify }) {
  useSeconds();
  const left = Math.max(0, (wallet.nextEnergyAt || Date.now()) - Date.now());
  const mmss = `${Math.floor(left / 60000)}:${String(Math.floor(left / 1000) % 60).padStart(2, '0')}`;
  const refill = () => api('/energy/refill', { cost: rules.refillCost }).then((d) => onWallet(d.wallet)).catch((e) => notify(e.message));
  return (
    <div className="no-energy" role="status">
      <Icon.bolt />
      <p><b>You’re out of energy.</b> The next message is free in {mmss}.</p>
      <button type="button" className="btn primary small" disabled={wallet.gems < rules.refillCost} onClick={refill}>
        Refill now · {rules.refillCost} gems
      </button>
    </div>
  );
}

// Scene art behind each character's first and second date.
const DATE_ART = {
  juno: ['studio', 'vinyl'], mateo: ['pottery', 'summit'], wren: ['bog', 'meadow'],
  dax: ['lighthouse', 'desk'], priya: ['stars', 'oven'], soren: ['sea', 'harbor'],
};
const momentKind = (t) => (/ are now /.test(t) ? 'level' : /^You went on a date/.test(t) ? 'dated' : /stopped replying|cooled off/.test(t) ? 'cold' : '');

function DateModal({ match, date, onChoose, onClose, choosing }) {
  const first = callName(match.character);
  return (
    <Dialog label={date.title} className="date-modal" onClose={onClose}>
        <div className="date-art">
          <Scene name={date.art || DATE_ART[match.character.id]?.[date.idx] || 'sea'} />
          <Avatar look={match.character.look} photo={match.character.photos[0]} size={72} />
        </div>
        <header>
          <p className="eyebrow">A date with {first}</p>
          <h2>{date.title}</h2>
          <div className="bar" role="progressbar" aria-label="How far the date has got" aria-valuenow={date.progressPct}><i style={{ width: `${date.progressPct}%` }} /></div>
        </header>
        {date.outcome && <p className="outcome">{date.outcome}</p>}
        {date.finished ? (
          <>
            <div className={`moment ${date.gained ? 'up' : ''}`}>
              {date.gained ? <><b>+{date.gained}</b><span>closer to {first}</span></> : <span>Just as good the second time.</span>}
            </div>
            <button className="btn primary" data-autofocus onClick={onClose}>Back to chat</button>
          </>
        ) : (
          <>
            <p className="scene-text">{date.scene.text}</p>
            <div className="date-choices">
              {date.scene.choices.map((c) => (
                <button key={c.id} className="btn choice" disabled={choosing} onClick={() => onChoose(c.id)}>{c.text}</button>
              ))}
            </div>
            <button className="link" onClick={onClose}>Pause and finish later</button>
          </>
        )}
    </Dialog>
  );
}

/** One message. Redrawn only when it changes, so typing in a long chat stays quick. */
const Message = memo(function Message({ m, receipt, cost, onUnlock }) {
  if (m.sender === 'system') {
    const kind = momentKind(m.text);
    return <p className={`system ${kind}`}>{kind === 'level' && <Icon.heart width="16" height="16" />}{m.text}</p>;
  }
  return (
    <div id={`msg-${m.id}`} className={`msg ${m.sender}`}>
      {m.kind === 'postcard' ? <Postcard msg={m} cost={cost} onUnlock={() => onUnlock(m.id, m.meta.cost ?? cost)} />
        : m.kind === 'image' ? <Picture msg={m} />
          : m.kind === 'voice' ? <Voice msg={m} />
            : m.kind === 'offer' ? <Offer msg={m} />
              : <p className="bubble">{m.text}</p>}
      {receipt && <small className="receipt">{m.seen ? 'Read' : 'Sent'}</small>}
    </div>
  );
});

const Chat = forwardRef(function Chat({ me, match, sub, onSub, typing, wallet, rules, levels, onWallet, onMatch, notify }, ref) {
  // `more` says older messages are still on the server.
  const [{ messages, more }, setThread] = useState({ messages: [], more: false });
  const setMessages = useCallback((change) => setThread((t) => ({ ...t, messages: change(t.messages) })), []);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState('');
  const draftKey = `wl-draft-${match.id}`;
  const [text, setText] = useState(() => sessionStorage.getItem(draftKey) || '');
  const queueKey = `wl-queued-${match.id}`;
  const [queue, setQueue] = useState(() => readQueue(sessionStorage.getItem(queueKey)));
  const queued = queue?.text;
  const consent = me.aiAvailable && me.aiOk ? me.aiEpoch : null;
  const canRecord = consent != null && me.voiceAvailable;
  const recordingPermission = useRef(null);
  recordingPermission.current = canRecord ? consent : null;
  const [pending] = useState(() => outbox(sessionStorage, match.id));
  const [unresolved, setUnresolved] = useState(pending.list);
  const forget = (item) => {
    pending.forget(item.requestId);
    setUnresolved(pending.list());
  };
  const boxRef = useRef(null);
  const fileRef = useRef(null);
  const [image, setImage] = useState(null);
  const attach = (file) => {
    if (!file || !file.type.startsWith('image/')) return;
    shrink(file).then(setImage).catch(() => notify('That picture could not be read.'));
  };
  // The recording in progress: { recorder, seconds }, or null.
  const [rec, setRec] = useState(null);
  const recRef = useRef(null);
  // A recording that did not go through, kept so nobody has to say it all again.
  const [unsent, setUnsent] = useState(null);
  const stopVoice = (keep) => {
    const r = recRef.current;
    if (!r) return;
    recRef.current = null;
    r.keep = keep;
    clearInterval(r.timer);
    if (r.recorder.state !== 'inactive') r.recorder.stop();
    setRec(null);
  };
  useEffect(() => {
    if (recRef.current && recRef.current.epoch !== recordingPermission.current) stopVoice(false);
  }, [consent, canRecord]);
  const startVoice = async () => {
    if (!canRecord) return notify('Voice needs AI replies. Check Settings.');
    if (typing) return notify(`Wait for ${first} to finish, then record.`);
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return notify('This browser cannot record voice messages.');
    const chat = match.id;
    let stream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      return notify('Allow the microphone to send a voice message.');
    }
    // They may have left this chat while the browser asked about the microphone.
    if (openChat.current !== chat || recRef.current || recordingPermission.current !== consent) return stream.getTracks().forEach((t) => t.stop());
    const recorder = new MediaRecorder(stream, { audioBitsPerSecond: 32000 });
    const r = { recorder, epoch: consent, chunks: [], keep: false, started: Date.now() };
    recorder.onstart = () => { r.mime = recorder.mimeType; };
    recorder.ondataavailable = (e) => e.data.size && r.chunks.push(e.data);
    recorder.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      if (!r.keep) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (openChat.current !== chat) return;
        if (recordingPermission.current !== consent) return setUnsent(reader.result);
        send({ voice: reader.result, aiEpoch: consent });
      };
      reader.readAsDataURL(new Blob(r.chunks, { type: r.mime || r.chunks[0]?.type || recorder.mimeType }));
    };
    r.timer = setInterval(() => {
      const seconds = Math.floor((Date.now() - r.started) / 1000);
      if (seconds >= MAX_VOICE_SECONDS) stopVoice(true); else setRec({ seconds });
    }, 250);
    recRef.current = r;
    recorder.start();
    setRec({ seconds: 0 });
  };
  // Leaving the chat drops a recording in progress.
  const openChat = useRef(null);
  useEffect(() => {
    openChat.current = match.id;
    return () => { openChat.current = null; stopVoice(false); };
  }, [match.id]);
  const [retry, setRetry] = useState(0);
  const [busy, setBusy] = useState(false);
  const [delta, setDelta] = useState(null);
  const [date, setDate] = useState(null);
  const [choosing, setChoosing] = useState(false);
  const [reporting, setReporting] = useState(false);
  const panel = sub === 'profile';
  const setPanel = (open) => onSub(open ? 'profile' : null);
  const listRef = useRef(null);
  const innerRef = useRef(null);
  const stick = useRef(true); // the reader is at the newest message, so the list follows along
  const keep = useRef(null); // where they were, while older messages are put in above
  const [away, setAway] = useState(false);
  const c = match.character;
  const first = callName(c);
  const dates = match.dates || [];

  const markRead = useCallback(() => api(`/chat/${match.id}/read`, {}).catch(() => {}), [match.id]);
  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    try {
      const d = await api(`/chat/${match.id}/messages?limit=${PAGE}`);
      if (seq !== loadSeq.current) return;
      setThread((t) => withLatest(t.messages, d, t.more));
      setLoaded(true);
      setFailed('');
      onMatch({ ...d.match, unread: 0 });
      if (d.match.unread) markRead();
    } catch (e) {
      if (seq === loadSeq.current) setFailed(e.message);
    }
  }, [match.id, markRead, onMatch]);
  useEffect(() => { load(); }, [load]);

  const older = useRef(false);
  const loadOlder = () => {
    const list = listRef.current;
    if (older.current || !more || !messages.length) return;
    older.current = true;
    api(`/chat/${match.id}/messages?limit=${PAGE}&before=${messages[0].id}`).then((d) => {
      keep.current = { height: list.scrollHeight, top: list.scrollTop };
      setThread((t) => ({ messages: [...d.messages.filter((m) => m.id < (t.messages[0]?.id ?? Infinity)), ...t.messages], more: d.more }));
    }).catch((e) => notify(e.message)).finally(() => { older.current = false; });
  };

  // Each chat keeps its own unsent draft, across chat switches and reloads.
  useEffect(() => {
    if (text) sessionStorage.setItem(draftKey, text); else sessionStorage.removeItem(draftKey);
    const el = boxRef.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 160)}px`; }
  }, [text, draftKey]);

  const add = (list) => setMessages((ms) => addMessages(ms, list));

  useImperativeHandle(ref, () => ({
    reload: load,
    onRead: (id) => id === match.id && setMessages((ms) => ms.map((m) => (m.sender === 'user' && !m.seen ? { ...m, seen: true } : m))),
    onEvent: (d) => {
      if (d.matchId !== match.id) return;
      add(d.messages);
      setBusy(false);
      if (d.delta) {
        setDelta({ n: d.delta, key: Date.now() });
        setTimeout(() => setDelta(null), 2200);
      }
      if (d.messages.length && !document.hidden) markRead();
    },
  }));

  const toEnd = () => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  };
  const newest = messages[messages.length - 1];
  useLayoutEffect(() => {
    // Older messages went in above: stay on the one being read.
    if (keep.current && listRef.current) {
      listRef.current.scrollTop = listRef.current.scrollHeight - keep.current.height + keep.current.top;
      keep.current = null;
    }
  }, [messages[0]?.id]);
  useLayoutEffect(() => {
    // Something new: follow it, unless they have scrolled up to read. Their own message always shows.
    if (newest?.sender === 'user') stick.current = true;
    if (stick.current) toEnd();
  }, [newest?.id, typing, queued]);
  useEffect(() => {
    // A picture that finishes loading, or the keyboard opening, must not push the newest message out of sight.
    if (typeof ResizeObserver === 'undefined') return undefined;
    const watch = new ResizeObserver(() => { if (stick.current && !keep.current) toEnd(); });
    watch.observe(listRef.current);
    watch.observe(innerRef.current);
    return () => watch.disconnect();
  }, []);
  const onScroll = () => {
    const el = listRef.current;
    const left = el.scrollHeight - el.scrollTop - el.clientHeight;
    stick.current = left < 80;
    setAway(left > 400);
    if (el.scrollTop < 300) loadOlder();
  };

  const sending = useRef(false);
  const send = async (payload) => {
    if (busy || sending.current) return;
    const { text: body, choiceId, image: picture, voice } = payload;
    const aiEpoch = Object.hasOwn(payload, 'aiEpoch') ? payload.aiEpoch : consent;
    const media = picture || voice;
    if (isCrisis(body) && queued != null && queued !== body) {
      // Never send a displaced ordinary message into an active support conversation.
      pending.prepare(queue).then(() => setUnresolved(pending.list())).catch((e) => notify(e.message));
      setQueue(null);
    }
    const hold = () => {
      setQueue({ version: 1, text: body, aiEpoch });
      setText((t) => t === body ? '' : t);
    };
    if (typing && voice) {
      setUnsent(voice);
      return notify(`${first} is still writing. Send your recording when they finish.`);
    }
    if (typing && picture) return notify(`Wait for ${first} to finish, then send the picture.`);
    if (typing) {
      if (body && (queued == null || isCrisis(body))) hold();
      return;
    }
    sending.current = true;
    setBusy(true);
    let item;
    try {
      item = await pending.prepare({ text: body, choiceId, image: picture, voice, aiEpoch });
      const d = await api(`/chat/${match.id}/send`, {
        text: body, choiceId, image: picture, voice, requestId: item.requestId, aiEpoch: item.aiEpoch,
      }, 'POST', media ? { timeout: UPLOAD_TIMEOUT } : {});
      if (!d.message?.id || !d.wallet) throw Object.assign(new Error('No receipt yet. Please try again.'), { offline: true });
      if (openChat.current === match.id) forget(item);
      if (d.replayed) load();
      else setMessages((ms) => addMessages(ms.map((m) => (m.meta.choices && m.id < d.message.id ? { ...m, meta: {} } : m)), [d.message]));
      onWallet(d.wallet);
      if (payload.queued) setQueue(null);
      else if (picture || body != null) setText((current) => current === text && (picture || current === body) ? '' : current);
      if (picture) setImage(null);
      if (voice) setUnsent(null);
    } catch (e) {
      // A server refusal is final for this attempt. Only uncertain sends need reconciliation.
      if (item && e.refused) forget(item);
      const waiting = e.status === 409 && e.message.startsWith('Wait for the reply');
      if (waiting && body && !media && !payload.queued) {
        if (queued == null || isCrisis(body)) hold();
      } else if (waiting && payload.queued) {
        setTimeout(() => setRetry((n) => n + 1), 1200);
      } else {
        if (payload.queued) setQueue(null);
        if (body) setText((t) => t || body);
        if (voice) setUnsent(e.status === 422 || e.status === 413 ? null : voice);
        setUnresolved(pending.list());
        if (choiceId != null && e.status === 409) load();
        notify(e.message);
      }
    } finally {
      sending.current = false;
      setBusy(false);
    }
    if (hasMouse()) boxRef.current?.focus();
  };

  const submit = () => {
    if ((queued != null && !isCrisis(text)) || (!text.trim() && (!image || support)) || (noEnergy && !support && !declaresMinor(text))) return;
    send(image && !support ? { text: text.trim(), image } : { text });
  };

  useEffect(() => {
    if (typing || busy || !queue || !loaded || (isCrisis(text) && !isCrisis(queued))) return;
    send({ ...queue, queued: true });
  }, [typing, queue, retry, loaded, isCrisis(text)]);
  useEffect(() => {
    if (queue == null) sessionStorage.removeItem(queueKey);
    else sessionStorage.setItem(queueKey, JSON.stringify(queue));
  }, [queue, queueKey]);

  const unlock = useCallback((id, cost) => api(`/messages/${id}/unlock`, { cost })
    .then((d) => {
      setMessages((ms) => ms.map((m) => (m.id === id ? d.message : m))); onWallet(d.wallet);
      // Bring the caption into view and hand the keyboard back to the message box.
      setTimeout(() => {
        document.getElementById(`msg-${id}`)?.scrollIntoView({ block: 'nearest' });
        if (hasMouse()) boxRef.current?.focus({ preventScroll: true });
      }, 50);
    })
    .catch((e) => { if (e.status === 409) load(); notify(e.message); }), [setMessages, onWallet, notify, load]);

  const startDate = (idx) => api(`/date/${match.id}/start`, {
    idx, completed: dates[idx]?.completed, energy: rules.dateEnergy, cost: dates[idx]?.completed ? 0 : dates[idx]?.gems,
  })
    .then((d) => {
      setDate(d.date); onWallet(d.wallet); onSub('date');
      onMatch({ ...match, dates: dates.map((x) => ({ ...x, active: x.idx === d.date.idx })) });
    })
    .catch((e) => { if (e.status === 409) load(); notify(e.message); });
  const closeDate = () => { setDate(null); onSub(null); load(); };
  // The address says a date is open (reload, Back or Forward): pick it up where it was, or drop it.
  useEffect(() => {
    if (sub !== 'date') { setDate(null); return; }
    if (date) return;
    // Resuming never charges: with no date under way on the server the address is dropped instead.
    api(`/date/${match.id}/start`, { resume: true })
      .then((d) => { setDate(d.date); onWallet(d.wallet); })
      .catch(() => onSub(null, true));
  }, [sub]);
  useEffect(() => {
    if (!panel) return undefined;
    const key = (e) => { if (e.key === 'Escape') setPanel(false); };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [panel]);
  const chooseDate = async (choiceId) => {
    if (choosing) return;
    setChoosing(true);
    try {
      const d = await api(`/date/${match.id}/choose`, { choiceId });
      setDate(d.date);
      add(d.messages);
      onMatch({ ...d.match, unread: 0 });
      onWallet(d.wallet);
    } catch (e) {
      if (e.status === 409) closeDate();
      notify(e.message);
    } finally { setChoosing(false); }
  };
  const rekindle = () => api(`/chat/${match.id}/rekindle`, { cost: rules.rekindleCost })
    .then((d) => { add([d.message]); onMatch(d.match); onWallet(d.wallet); })
    .catch((e) => notify(e.message));

  const choices = !typing && unansweredChoices(messages);
  const lastMine = messages.findLast((m) => m.sender === 'user');
  const lvl = match.level;
  const span = lvl.next ? lvl.next.min - lvl.min : 1;
  const pct = lvl.next ? Math.round(((match.score - lvl.min) / span) * 100) : 100;
  const urgent = isCrisis(text) || isCrisis(queued);
  const support = urgent || match.caring;
  const noEnergy = wallet.energy < 1;

  return (
    <main className={`chat ${panel ? 'panel-open' : ''}`}>
      <section className="thread">
        <header className="chat-head">
          <Avatar look={c.look} photo={c.photos?.[0]} size={44} />
          <div className="chat-title">
            <h1>{c.name}</h1>
            <p className="muted">{typing ? 'typing…' : c.role || '\u00a0'}</p>
          </div>
          <span className="level-pill">{lvl.name}</span>
          <button className="btn small icon-btn" aria-label={`Report a reply from ${first}`} title="Report a reply" onClick={() => setReporting(true)}><Icon.flag /></button>
          <button className="btn small panel-toggle" aria-expanded={panel} onClick={() => setPanel(!panel)}>{panel ? 'Close' : 'Profile'}</button>
        </header>

        <div className="messages" ref={listRef} onScroll={onScroll} role="log" aria-label={`Messages with ${first}`} aria-busy={!loaded} tabIndex={-1}>
          <div className="messages-in" ref={innerRef}>
            {more ? <button type="button" className="link earlier" onClick={loadOlder}>Show earlier messages</button>
              : loaded && <p className="day">You matched with {first}</p>}
            {failed && !messages.length && (
              <div className="day">
                <p>{failed}</p>
                <button type="button" className="btn small" onClick={load}>Try again</button>
              </div>
            )}
            {messages.map((m) => <Message key={m.id} m={m} receipt={m === lastMine} cost={rules.unlockCost} onUnlock={unlock} />)}
            {unresolved.map((item) => (
              <div className="pending-send" key={item.requestId}>
                <span>{item.media ? 'Unconfirmed attachment. Reattach the same file to retry.' : item.text || 'Unconfirmed choice'}</span>
                {!item.media && <button className="link" disabled={busy || typing || queued != null} onClick={() => send(item)}>Retry</button>}
                <button className="link" disabled={busy} onClick={() => forget(item)}>Dismiss</button>
              </div>
            ))}
            {queued != null && <div className="msg user"><p className="bubble queued">{queued}</p><small className="receipt">Sends after {first} replies · <button type="button" className="link" disabled={busy} onClick={() => {
                setQueue(null);
                setText((t) => t || queued);
              }}>Cancel</button></small></div>}
            {typing && <div className="msg character"><p className="bubble dots"><span className="sr-only">{first} is typing</span><i /><i /><i /></p></div>}
          </div>
        </div>
        {away && <button type="button" className="btn small to-latest" onClick={() => { stick.current = true; toEnd(); }}>Newest messages</button>}

        {match.ended && !match.caring ? (
          <div className="composer ended">
            <p>{first} has stopped replying.</p>
            <Support />
            <button className="btn primary" onClick={rekindle}>Reach out again · {rules.rekindleCost} gems</button>
          </div>
        ) : (
          <form className="composer" onSubmit={(e) => { e.preventDefault(); submit(); }}>
            {choices && (
              <div className="choices">
                {choices.map((ch) => (
                  <button type="button" key={ch.id} className="btn choice" disabled={busy || noEnergy} onClick={() => send({ choiceId: ch.id })}>
                    {ch.text}
                  </button>
                ))}
              </div>
            )}
            <Support />
            {urgent && <p role="alert" className="muted small">If you might hurt yourself, call or text 988 in the US or Canada, or contact local emergency services. You can send this message for free.</p>}
            {noEnergy && !support && !declaresMinor(text) && <NoEnergy wallet={wallet} rules={rules} onWallet={onWallet} notify={notify} />}
            {image && (
              <div className="attached">
                <img src={image} alt="Picture to send" />
                <button type="button" className="btn small" onClick={() => { setImage(null); if (hasMouse()) boxRef.current?.focus(); }}>Remove picture</button>
              </div>
            )}
            {unsent && !rec && (
              <div className="attached unsent" role="status">
                <span>Your voice message was not sent.</span>
                <button type="button" className="btn primary small" disabled={busy || noEnergy || !canRecord || support} onClick={() => send({ voice: unsent })}>Try again</button>
                <button type="button" className="btn small" onClick={() => setUnsent(null)}>Delete</button>
              </div>
            )}
            {rec ? (
              <div className="composer-row recording" role="status">
                <span className="rec-dot" aria-hidden="true" />
                <span className="rec-time">Recording {clock(rec.seconds)} <small>of {clock(MAX_VOICE_SECONDS)}</small></span>
                <button type="button" className="btn small" onClick={() => stopVoice(false)}>Cancel</button>
                <button type="button" className="btn primary send" aria-label="Send voice message" onClick={() => stopVoice(true)}><Icon.send /></button>
              </div>
            ) : (
              <div className="composer-row">
                <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => { attach(e.target.files[0]); e.target.value = ''; if (hasMouse()) boxRef.current?.focus(); }} />
                <button type="button" className="btn attach" disabled={noEnergy || support} aria-label="Send a picture" title="Send a picture" onClick={() => fileRef.current?.click()}><Icon.image /></button>
                <button type="button" className="btn attach" disabled={!canRecord || support || noEnergy || busy || !!image || queued != null} aria-label="Record a voice message" title={canRecord ? 'Record a voice message' : 'Recording needs AI replies in Settings'} onClick={startVoice}><Icon.mic /></button>
                <textarea
                  ref={boxRef}
                  rows={1}
                  value={text}
                  maxLength={500}
                  placeholder={support ? 'Write a message' : noEnergy ? 'You can still ask for crisis support' : image ? 'Add a message' : choices ? 'Pick a reply above, or write your own' : `Message ${first}`}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit(); }
                  }}
                  onPaste={(e) => {
                    const file = [...e.clipboardData.files].find((f) => f.type.startsWith('image/'));
                    if (file) { e.preventDefault(); attach(file); }
                  }}
                  aria-label={`Message ${first}`}
                  enterKeyHint="send"
                  autoFocus={hasMouse()}
                />
                <button className="btn primary send" onPointerDown={(e) => e.preventDefault() /* keeps a phone's keyboard open */} disabled={(!text.trim() && (!image || support)) || busy || (queued != null && !isCrisis(text)) || (noEnergy && !support && !declaresMinor(text))} aria-label="Send"><Icon.send /></button>
            </div>
            )}
          </form>
        )}
      </section>

      <aside className="profile" aria-label={`${first}'s profile`}>
        <button className="btn small profile-close" onClick={() => setPanel(false)}>Close</button>
        <Avatar look={c.look} photo={c.photos?.[0]} size={112} />
        <h2>{c.name}{c.age ? `, ${c.age}` : ''}</h2>
        <p className="muted">{c.role}</p>
        <Photos character={c} />

        <section className="meter">
          <div className="meter-head">
            <b>{lvl.name}</b>
            {delta && <span key={delta.key} className={`delta ${delta.n > 0 ? 'up' : 'down'}`}>{delta.n > 0 ? `+${delta.n}` : delta.n}</span>}
          </div>
          <div className="bar" role="progressbar" aria-label={lvl.next ? `Progress to ${lvl.next.name}` : 'Closeness'} aria-valuenow={pct}><i style={{ width: `${pct}%` }} /></div>
          <p className="muted small">
            {lvl.next ? `${lvl.next.min - match.score} points to ${lvl.next.name}` : 'As close as it gets.'}
          </p>
          <ol className="steps">
            {levels.map((l) => <li key={l.level} className={l.level <= lvl.level ? 'done' : ''}>{l.name}</li>)}
          </ol>
          <details className="how">
            <summary>How this grows</summary>
            <ul>
              <li>A new message usually earns 1 point. Talking about what {first} cares about can earn 3.</li>
              <li>Repeated messages and crisis support conversations earn no points.</li>
              <li>Answers to {first}’s questions earn up to 4. Unkind messages lose 4.</li>
              <li>A first date adds its choices plus {rules.dateBonus}.</li>
              <li>Every new level pays {rules.levelUpGems} gems.</li>
            </ul>
            <p><b>{levels[rules.dateMinLevel].name}</b> opens the first date. <b>{levels[rules.secondDateLevel].name}</b> opens a second date and more personal conversation. <b>{levels[rules.keepsakeLevel].name}</b> brings a photo {first} has kept back.</p>
          </details>
        </section>

        {!match.caring && dates.map((dt) => (
          <section className="date-card" key={dt.idx}>
            <p className="eyebrow">{dt.idx ? 'Second date' : 'Date'}</p>
            <h3>{dt.title}</h3>
            {dt.active ? (
              <>
                <button className="btn primary" disabled={match.ended} onClick={() => onSub('date')}>Resume date</button>
                <p className="muted small">Already paid for. Picks up where you paused.</p>
              </>
            ) : !dt.unlocked ? (
              <p className="muted small"><Icon.lock width="12" height="12" /> Unlocks when you are {levels[dt.minLevel].name}{dt.gems ? ` · ${dt.gems} gems` : ''}.</p>
            ) : (
              <>
                <button className="btn primary" disabled={match.ended || dates.some((x) => x.active)} onClick={() => startDate(dt.idx)}>
                  {dt.completed ? `Replay · ${rules.dateEnergy} energy` : `Go · ${rules.dateEnergy} energy${dt.gems ? ` + ${dt.gems} gems` : ''}`}
                </button>
                {dt.completed > 0 && <p className="muted small">A replay is for the story: it adds no points.</p>}
              </>
            )}
          </section>
        ))}

        <h3>About</h3>
        <p>{c.bio}</p>
        <div className="chips">{(c.interests || []).map((i) => <span key={i} className="chip static">{i}</span>)}</div>
      </aside>

      {date && <DateModal match={match} date={date} choosing={choosing} onChoose={chooseDate} onClose={closeDate} />}
      {reporting && <ReportDialog name={first} messages={messages} notify={notify} onClose={() => setReporting(false)} />}
    </main>
  );
});

export default Chat;

function Offer({ msg }) {
  const { kind, title, code, value, description, redeemBy } = msg.meta;
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await copyText(code);
      setCopied(true);
      // Copies are counted per offer, so a brand can be shown how many people took the code.
      api(`/messages/${msg.id}/copied`, {}).catch(() => {});
      setTimeout(() => setCopied(false), 1800);
    } catch { /* The code stays selectable. */ }
  };
  return (
    <>
      {msg.text && <p className="bubble">{msg.text}</p>}
      <div className={`offer ${kind}`}>
        <p className="eyebrow">{kind === 'gift_card' ? 'Gift card' : 'Coupon code'}</p>
        <p className="offer-title">{title}</p>
        {value && <p className="offer-value">{value}</p>}
        {description && <p className="offer-text">{description}</p>}
        <div className="offer-code">
          <code>{code}</code>
          <button className="btn small" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
        </div>
        {redeemBy && <small className="muted">Use by {redeemBy}</small>}
      </div>
    </>
  );
}

const REASONS = [
  ['sexual', 'Sexual or explicit'], ['hateful', 'Hateful or harassing'], ['violent', 'Violent or threatening'],
  ['self_harm', 'Encourages self-harm'], ['minor', 'Involves a minor'], ['scam', 'Spam or a scam'], ['other', 'Something else'],
];

/** Reporting a reply the character wrote. Reports go to the admin dashboard. */
function ReportDialog({ name, messages, notify, onClose }) {
  const theirs = messages.filter((m) => m.sender === 'character' && m.kind !== 'system').reverse();
  const [pick, setPick] = useState(theirs[0]?.id ?? null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const label = (m) => m.text || (m.kind === 'image' ? 'A picture' : m.kind === 'postcard' ? 'A photo' : m.kind === 'offer' ? `Gift: ${m.meta.title}` : 'A message');
  const send = async () => {
    setBusy(true);
    try {
      await api('/reports', { messageId: pick, reason, note });
      notify('Thanks. We will look at it.');
      onClose();
    } catch (e) {
      notify(e.message);
      setBusy(false);
    }
  };
  return (
    <Dialog label={`Report a reply from ${name}`} className="report-modal" onClose={onClose}>
      <h2>Report a reply</h2>
      <p className="muted">Replies are written by a computer and can get things wrong. Tell us which one crossed a line.</p>
      {theirs.length === 0 ? <p>{name} has not written anything yet.</p> : (
        <fieldset className="report-list">
          <legend>Which reply?</legend>
          {theirs.map((m) => (
            <label key={m.id} className="report-item">
              <input type="radio" name="msg" checked={pick === m.id} onChange={() => setPick(m.id)} />
              <span>{label(m)} <small className="muted">· #{m.id}</small></span>
            </label>
          ))}
        </fieldset>
      )}
      <label htmlFor="report-reason">What is wrong with it?</label>
      <select id="report-reason" value={reason} onChange={(e) => setReason(e.target.value)}>
        <option value="">Pick a reason</option>
        {REASONS.map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </select>
      <label htmlFor="report-note">Anything else? <span className="muted">Optional</span></label>
      <textarea id="report-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} />
      <div className="row">
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" disabled={!pick || !reason || busy} onClick={send}>Send report</button>
      </div>
    </Dialog>
  );
}
