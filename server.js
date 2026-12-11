// server.js — DJ MIRAE, a voice-first NPC on Twilio Conversation Relay.
//
// Inbound call  ->  POST /twiml returns TwiML that connects the call to our WebSocket.
// Caller speaks ->  Conversation Relay streams the transcript to us.
// We answer     ->  LLM tokens stream back as Conversation Relay "text" messages,
//                   so the character starts talking before the sentence is finished.

require('dotenv').config();

const express = require('express');
const http = require('http');
const { WebSocketServer } = require('ws');
const { VoiceResponse } = require('twilio').twiml;
const OpenAI = require('openai');

const persona = require('./persona');
const { getMemory, saveMemory } = require('./memory');

const PORT = process.env.PORT || 3000;
const PUBLIC_HOST = process.env.PUBLIC_HOST; // e.g. dj-mirae.onrender.com (no scheme)
const VOICE = process.env.RELAY_VOICE || 'Google.ko-KR-Chirp3-HD-Aoede';
const MODEL = process.env.LLM_MODEL || 'gpt-4o-mini';
const MAX_TURNS = Number(process.env.MAX_TURNS || 24);

if (!process.env.OPENAI_API_KEY) {
  console.warn('[warn] OPENAI_API_KEY is not set — calls will use fallback lines only.');
}
const openai = process.env.OPENAI_API_KEY ? new OpenAI({ apiKey: process.env.OPENAI_API_KEY }) : null;

const app = express();
app.use(express.urlencoded({ extended: false }));

app.get('/', (req, res) => {
  res.type('text/plain').send('DJ MIRAE — voice-first NPC (Twilio Conversation Relay). Call the number.');
});

app.get('/health', (req, res) => res.json({ ok: true }));

// Twilio fetches this when the call connects.
app.post('/twiml', (req, res) => {
  const host = PUBLIC_HOST || req.headers.host;
  const response = new VoiceResponse();
  const connect = response.connect();

  // Welcome line plays immediately, before the model is involved: never silent.
  connect.conversationRelay({
    url: `wss://${host}/ws`,
    welcomeGreeting: persona.greetings.ko,
    welcomeGreetingInterruptible: 'speech',
    voice: VOICE,
    language: 'ko-KR',
    transcriptionProvider: 'Deepgram',
    ttsProvider: 'Google',
    dtmfDetection: true,
    interruptible: 'speech',
    reportInputDuringAgentSpeech: 'speech',
  });

  res.type('text/xml').send(response.toString());
});

const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

wss.on('connection', (ws) => {
  const call = {
    callSid: null,
    from: null,
    turns: 0,
    transcript: [], // { role: 'user' | 'assistant', content }
    stream: null, // AbortController for the in-flight LLM stream
    ended: false,
  };

  const send = (obj) => {
    if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(obj));
  };

  ws.on('message', async (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    switch (msg.type) {
      case 'setup':
        call.callSid = msg.callSid;
        call.from = msg.from;
        console.log(`[call] start ${msg.callSid} from ${mask(msg.from)}`);
        break;

      case 'prompt':
        if (!msg.voicePrompt) break;
        // A barge-in arrives as "interrupt" first; ignore the tail of a cut-off turn.
        call.transcript.push({ role: 'user', content: msg.voicePrompt });
        if (msg.last) await respond(ws, send, call);
        break;

      case 'interrupt':
        if (call.stream) {
          try {
            call.stream.abort();
          } catch {}
          call.stream = null;
        }
        break;

      case 'dtmf':
        // 1 = request line. In-world response, not a menu.
        send({ type: 'text', token: persona.songRequest.ko, last: true });
        break;

      case 'error':
        console.error('[relay error]', msg);
        break;

      default:
        break;
    }
  });

  ws.on('close', async () => {
    if (call.ended || call.transcript.length === 0) return;
    try {
      const summary = await summarise(call.transcript);
      if (summary && call.from) saveMemory(call.from, summary);
      console.log(`[call] end ${call.callSid} (${call.transcript.length} turns) remembered=${Boolean(summary)}`);
    } catch (err) {
      console.error('[memory] failed', err.message);
    }
  });
});

// Stream the character's answer back to the caller, token by token.
async function respond(ws, send, call) {
  if (call.ended) return;
  if (call.turns >= MAX_TURNS) {
    send({ type: 'text', token: signOff(), last: true });
    send({ type: 'end' });
    call.ended = true;
    return;
  }
  call.turns += 1;

  if (!openai) {
    send({ type: 'text', token: persona.fallbacks.ko, last: true });
    return;
  }

  const memory = call.from ? getMemory(call.from) : null;
  const messages = [
    { role: 'system', content: persona.buildSystemPrompt(memory) },
    ...call.transcript.slice(-12).map(({ role, content }) => ({ role, content })),
  ];

  const controller = new AbortController();
  call.stream = controller;

  let spoken = '';
  let hangup = false;

  try {
    const stream = await openai.chat.completions.create(
      {
        model: MODEL,
        messages,
        stream: true,
        temperature: 0.85,
        max_tokens: 160,
        presence_penalty: 0.3,
      },
      { signal: controller.signal }
    );

    for await (const chunk of stream) {
      const token = chunk.choices?.[0]?.delta?.content || '';
      if (!token) continue;
      spoken += token;

      // The marker is an instruction to the server, never spoken aloud.
      const clean = token.replace('[[HANGUP]]', '');
      if (clean) send({ type: 'text', token: clean, last: false });
      if (spoken.includes('[[HANGUP]]')) hangup = true;
    }

    spoken = spoken.replace('[[HANGUP]]', '').trim();
    call.transcript.push({ role: 'assistant', content: spoken });
    send({ type: 'text', token: '', last: true });

    if (hangup) {
      send({ type: 'end' });
      call.ended = true;
      console.log(`[call] ${call.callSid} closed in character`);
    }
  } catch (err) {
    if (err.name === 'AbortError') return; // caller interrupted; stay quiet
    console.error('[llm] failed', err.message);
    send({ type: 'text', token: persona.fallbacks.ko, last: true });
  } finally {
    call.stream = null;
  }
}

async function summarise(transcript) {
  if (!openai) return null;
  const text = transcript
    .map((t) => `${t.role === 'user' ? 'CALLER' : 'MIRAE'}: ${t.content}`)
    .join('\n')
    .slice(0, 6000);

  const res = await openai.chat.completions.create({
    model: MODEL,
    temperature: 0.2,
    max_tokens: 120,
    messages: [
      {
        role: 'system',
        content:
          'Summarise this late-night radio call in two sentences, in Korean, focused on what the caller ' +
          'revealed about themselves (name, town, what they are going through, any promise made). ' +
          'Write it as a note a DJ keeps for next time. No quotes, no preamble.',
      },
      { role: 'user', content: text },
    ],
  });
  return res.choices?.[0]?.message?.content?.trim() || null;
}

function signOff() {
  return '오늘 방송 여기까지. 들어줘서 고마워요. 조심히 들어가요.';
}

function mask(number) {
  if (!number) return 'unknown';
  return number.replace(/\d(?=\d{4})/g, '*');
}

server.listen(PORT, () => console.log(`DJ MIRAE listening on :${PORT} (host ${PUBLIC_HOST || 'auto'})`));
