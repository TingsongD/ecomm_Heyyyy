// The model calls, checked against small stand-in servers on this machine. Nothing here reaches OpenAI or costs money.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import { LIVE_VOICE, MODELS, envAi, replyRequest, saidShare, wav } from './ai.js';
import { CHARACTERS, byId, canPicture } from './characters.js';
import { CLASSICS } from './classics/index.js';
import { persona } from './persona.js';

const OPTIONS = { levelName: 'Friends', userName: 'Ada', mayPhoto: false, offer: null };

async function withEnv(vars, fn) {
  const before = Object.fromEntries(Object.keys(vars).map((k) => [k, process.env[k]]));
  const set = (all) => { for (const [k, v] of Object.entries(all)) if (v == null) delete process.env[k]; else process.env[k] = v; };
  set(vars);
  try { return await fn(); } finally { set(before); }
}

/** An OpenAI-compatible stand-in. `answer(req, body)` returns JSON or a Buffer; `live(event, send)` answers the live connection. */
async function stub({ answer, live }) {
  const seen = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (d) => parts.push(d)).on('end', () => {
      const body = Buffer.concat(parts);
      seen.push({ url: req.url, headers: req.headers, body });
      const out = answer(req, body);
      if (Buffer.isBuffer(out)) return res.end(out);
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify(out));
    });
  });
  server.on('upgrade', (req, socket) => {
    seen.push({ url: req.url, headers: req.headers });
    sockets.add(socket);
    socket.on('error', () => {});
    const accept = crypto.createHash('sha1').update(`${req.headers['sec-websocket-key']}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    const send = (event) => {
      const data = Buffer.from(JSON.stringify(event));
      const head = data.length < 126 ? Buffer.from([0x81, data.length]) : Buffer.from([0x81, 126, data.length >> 8, data.length & 255]);
      socket.write(Buffer.concat([head, data]));
    };
    let buf = Buffer.alloc(0);
    socket.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 6) {
        let len = buf[1] & 127;
        let at = 2;
        if (len === 126) { len = buf.readUInt16BE(2); at = 4; }
        if (buf.length < at + 4 + len) return;
        const mask = buf.subarray(at, at + 4);
        const data = Buffer.from(buf.subarray(at + 4, at + 4 + len)).map((b, i) => b ^ mask[i % 4]);
        const op = buf[0] & 15;
        buf = buf.subarray(at + 4 + len);
        if (op === 8) { socket.end(); return; }
        if (op === 1) live(JSON.parse(data.toString()), send);
      }
    });
  });
  await new Promise((r) => server.listen(0, r));
  return {
    seen,
    url: `http://localhost:${server.address().port}/v1`,
    close: () => { for (const s of sockets) s.destroy(); server.close(); server.closeAllConnections(); },
  };
}

test('no default model is one OpenAI has announced it will shut down', () => {
  // https://developers.openai.com/api/docs/deprecations, read December 2026.
  const retiring = ['gpt-4o-mini', 'gpt-4o-mini-tts', 'gpt-4o-mini-transcribe', 'gpt-image-2', 'tts-1', 'tts-1-hd'];
  for (const [use, name] of Object.entries(MODELS)) assert.ok(!retiring.includes(name), `${use} uses ${name}`);
});

test('the request to OpenAI is strict, does not pay for thinking, and starts with what never changes', () => withEnv({ OPENAI_BASE_URL: null, OPENAI_MODEL: null, OPENAI_REASONING: null }, () => {
  const a = replyRequest('juno', [{ sender: 'user', text: 'hi' }], OPTIONS);
  assert.equal(a.model, MODELS.chat);
  assert.equal(a.reasoning_effort, 'none');
  assert.equal(a.max_completion_tokens, 300);
  assert.equal(a.max_tokens, undefined);
  assert.equal(a.response_format.json_schema.strict, true);
  const b = replyRequest('juno', [{ sender: 'user', text: 'bye' }], { ...OPTIONS, userName: 'Zed', levelName: 'Close', mayPhoto: true });
  // Everything about this person comes after the shared part, which the provider can then bill at its cached price.
  assert.equal(a.messages[0].content, b.messages[0].content);
  assert.ok(!a.messages[0].content.includes('Ada'));
  assert.match(a.messages[1].content, /"Ada".*"Friends"/);
  assert.match(a.messages[1].content, /do not promise one/);
  assert.match(b.messages[1].content, /You can send a picture/);
  assert.equal(b.messages.at(-1).content, 'bye');
}));

test('another provider is only sent the options every provider knows', () => withEnv({ OPENAI_BASE_URL: 'http://localhost:9/v1', OPENAI_MODEL: 'some-model' }, () => {
  const r = replyRequest('juno', [{ sender: 'user', text: 'hi' }], OPTIONS);
  assert.equal(r.model, 'some-model');
  assert.equal(r.max_tokens, 300);
  assert.deepEqual(r.response_format, { type: 'json_object' });
  assert.equal(r.reasoning_effort, undefined);
  assert.equal(r.max_completion_tokens, undefined);
}));

test('the rules are honest about AI, keep it adult and safe, and pass a picture on', () => {
  const r = replyRequest('juno', [{ sender: 'user', text: '', image: 'data:image/png;base64,AAAA' }], OPTIONS);
  const rules = r.messages[0].content;
  assert.match(rules, /written by AI/);
  assert.doesNotMatch(rules, /never (say|admit|mention)[^.]*\bAI\b/i);
  assert.match(rules, /under 18/);
  assert.match(rules, /988/);
  assert.match(rules, /never sexually explicit/);
  assert.equal(r.messages.at(-1).content[1].image_url.url, 'data:image/png;base64,AAAA');
});

test('all 200 classics reach the model with their own voice and world', () => {
  const ids = Object.keys(CLASSICS.SHEETS);
  assert.equal(ids.length, 200);
  for (const id of ids) {
    const text = persona(byId[id]);
    assert.ok(text.includes(CLASSICS.SHEETS[id].source.work), id);
    assert.ok(text.includes(CLASSICS.SHEETS[id].speech.register), id);
    assert.doesNotMatch(text, /undefined|\[object|null/, id);
    assert.ok(text.length > 1500 && text.length < 7000, `${id}: ${text.length}`);
  }
  assert.equal(new Set(ids.map((id) => persona(byId[id]))).size, 200);
  assert.ok(persona(byId.juno).startsWith('You are Juno'));
});

test('only characters with a portrait to work from can send pictures', () => {
  assert.ok(canPicture('juno'));
  const with_ = CHARACTERS.filter((c) => canPicture(c.id));
  assert.ok(with_.length >= 6 && with_.length < CHARACTERS.length);
});

test('a written reply is read, trimmed and kept in range', async () => {
  let content = JSON.stringify({ reply: '  Hello you.  ', photo: 'the booth at night', mood: 9 });
  const s = await stub({ answer: () => ({ choices: [{ message: { content } }] }) });
  try {
    await withEnv({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: s.url }, async () => {
      const ai = envAi();
      assert.deepEqual(await ai.reply('juno', [{ sender: 'user', text: 'hi' }], { ...OPTIONS, mayPhoto: true }), { text: 'Hello you.', photo: 'the booth at night', mood: 3 });
      // A picture that was not allowed is not made, whatever the model says.
      assert.equal((await ai.reply('juno', [{ sender: 'user', text: 'hi' }], OPTIONS)).photo, null);
      assert.equal(s.seen[0].headers.authorization, 'Bearer k');
      content = 'not json';
      assert.equal(await quietly(() => ai.reply('juno', [{ sender: 'user', text: 'hi' }], OPTIONS)), null);
    });
  } finally { s.close(); }
});

/** Runs `fn` without printing the failures it is meant to cause. */
async function quietly(fn) {
  const { error } = console;
  console.error = () => {};
  try { return await fn(); } finally { console.error = error; }
}

test('a picture is labelled as what it is, and is made from the full-size portrait', async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  let data = jpeg;
  const s = await stub({ answer: () => ({ data: [{ b64_json: data.toString('base64') }] }) });
  try {
    await withEnv({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: s.url }, async () => {
      const ai = envAi();
      assert.deepEqual(await ai.picture('juno', 'Juno at the desk.'), { mime: 'image/jpeg', data: jpeg });
      assert.ok(s.seen[0].body.length > 50000, 'the portrait went along');
      data = Buffer.from('\x89PNG....', 'latin1');
      assert.equal((await ai.picture('juno', 'Juno at the desk.')).mime, 'image/png');
    });
  } finally { s.close(); }
});

test('a line is read aloud over the live connection and comes back as a playable file', async () => {
  const pcm = Buffer.alloc(4800, 7);
  let transcript = 'Come by the studio tonight.';
  let status = 'completed';
  const events = [];
  const s = await stub({
    live: (e, send) => {
      events.push(e);
      if (e.type !== 'response.create') return;
      send({ type: 'response.output_audio.delta', delta: pcm.subarray(0, 60).toString('base64') });
      send({ type: 'response.output_audio.delta', delta: pcm.subarray(60, 120).toString('base64') });
      send({ type: 'response.output_audio_transcript.done', transcript });
      send({ type: 'response.done', response: { status } });
    },
  });
  try {
    await withEnv({ OPENAI_API_KEY: 'secret', OPENAI_BASE_URL: s.url, OPENAI_TTS_MODEL: null }, async () => {
      const ai = envAi();
      const spoken = await ai.speak('soren', 'Come by the studio tonight.');
      assert.equal(spoken.mime, 'audio/wav');
      assert.equal(spoken.data.toString('latin1', 0, 4), 'RIFF');
      assert.deepEqual(spoken.data.subarray(44), pcm.subarray(0, 120));
      assert.equal(s.seen[0].headers.authorization, 'Bearer secret');
      assert.equal(s.seen[0].url, `/v1/realtime?model=${MODELS.speech}`);
      assert.equal(events[0].session.audio.output.voice, 'cedar', 'a voice the live models have');
      assert.match(events[1].item.content[0].text, /<script>Come by the studio tonight\.<\/script>/);
      // The model answered the line instead of reading it, or gave up halfway: the reply is sent as text instead.
      transcript = 'Sure, what time should I be there?';
      assert.equal(await quietly(() => ai.speak('soren', 'Come by the studio tonight.')), null);
      transcript = 'Come by the studio tonight.';
      status = 'failed';
      assert.equal(await quietly(() => ai.speak('soren', 'Come by the studio tonight.')), null);
    });
  } finally { s.close(); }
});

test('an ordinary speech model still works when one is named', async () => {
  const s = await stub({ answer: () => Buffer.from('mp3 sound') });
  try {
    await withEnv({ OPENAI_API_KEY: 'k', OPENAI_BASE_URL: s.url, OPENAI_TTS_MODEL: 'other-tts' }, async () => {
      assert.deepEqual(await envAi().speak('juno', 'Hi.'), { mime: 'audio/mpeg', data: Buffer.from('mp3 sound') });
      assert.equal(JSON.parse(s.seen[0].body).voice, 'coral');
    });
  } finally { s.close(); }
});

test('what was said is compared with the script by words, not punctuation', () => {
  assert.equal(saidShare('Well, hello there!', 'well hello there'), 1);
  assert.ok(saidShare('Meet me by the sea at nine', 'Meet me by the sea at 9') > 0.7);
  assert.ok(saidShare('What are you up to?', 'Not much, just tidying the shelves.') < 0.3);
  assert.equal(wav(Buffer.alloc(10)).length, 54);
});

test('every voice a character can have is one the live models have', () => {
  const live = new Set(['alloy', 'ash', 'ballad', 'coral', 'echo', 'sage', 'shimmer', 'verse', 'marin', 'cedar']);
  for (const [id, v] of Object.entries(CLASSICS.VOICES)) assert.ok(live.has(LIVE_VOICE[v] || v), `${id}: ${v}`);
});
