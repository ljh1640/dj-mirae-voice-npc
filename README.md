# DJ MIRAE — a voice-first NPC you can call at 2 a.m.

**Track 2: Voice-First NPC** · Twilio Voice AI Hackathon

## The problem this solves

Voice AI agents are usually assistants: they take orders, confirm, apologise, and
ask if there is anything else. That voice is fine for a hotline and fatal for a
character. Games and interactive fiction have wanted phone-number NPCs for years —
a number you can call in the middle of the night and a person who answers — but most
demos stop at a chatbot read aloud. A character needs the opposite habits from an
assistant: short lines, silence, memory, a world of their own, and an ending that
comes from the story instead of from the menu.

## What it is

**DJ 미래 (Mirae)** is the night-shift host of a small AM station in a seaside town
that closes at the end of winter. You call the number, and she answers as if your
call were the next one on the request line. She keeps the show going: the coffee
going cold, the harbour weather, the song queue, line 1 for requests. If you called
last week, she remembers what you told her and mentions it once. When the show is
over she signs off in character, and the call ends because the broadcast ended — not
because you finished a task.

## How it is built

- **Twilio Conversation Relay** handles speech recognition, synthesis and barge-in.
  The caller can interrupt her mid-sentence, and the in-flight model stream is
  aborted so she stops talking the way a person does.
- A Node server returns the Conversation Relay TwiML on `POST /twiml` and answers
  the relay's WebSocket on `/ws`.
- The LLM answer is **streamed token by token** into Conversation Relay `text`
  messages, so speech starts in a few hundred milliseconds instead of waiting for a
  full completion.
- **Character bible as code** (`persona.js`): voice, rhythm, what she knows about
  the town, what she must never say. The sign-off is a marker the server strips and
  turns into a real hang-up.
- **Memory** (`memory.js`): when a call ends, the transcript is summarised into two
  words-of-a-DJ sentences and stored against a salted hash of the caller's number —
  never the number itself. The next call from that number starts with her remembering.
- **In-world interaction**: DTMF 1 is the request line, answered inside the fiction.
- **Graceful degradation**: if the model is slow or fails, she says a line that
  belongs to the character, not an error message.

## Why it is a *voice-first* NPC

Nothing here would survive being moved to a chat window. The character is built out of
breath: two-line turns, deliberate pauses, dry asides, and a willingness to let the
caller sit in silence. The demo video is a real phone call with no screen at all.

## Run it

```
cp .env.example .env      # OPENAI_API_KEY, PUBLIC_HOST, MEMORY_SALT
npm install
npm start                 # exposes POST /twiml and WS /ws
# point a Twilio number's voice webhook at https://<PUBLIC_HOST>/twiml
```

## What was new for me

Writing an NPC is a writing problem with an engineering constraint attached: every
persona rule has to also be a runtime rule. Making her hang up in character, remember
a caller across weeks, and stop mid-sentence when interrupted took more care than the
model call itself.
