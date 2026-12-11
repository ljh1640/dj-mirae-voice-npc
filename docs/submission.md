# 제출용 영문 설명 (Devpost 입력란 초안)

## Project name
DJ MIRAE — a voice-first NPC you can call at 2 a.m.

## Elevator pitch (한 줄)
A phone number you can call at 2 a.m. where a night-shift radio DJ answers, remembers you, and ends the show in character.

## Inspiration
Every voice AI demo I hear is an assistant: it takes an order, apologises, and asks if there is anything else. I make short films, and the characters I care about do the opposite — they talk in fragments, they keep things from you, they end conversations by leaving the room. I wanted to know whether a phone number could hold a character rather than a service.

## What it does
You call a Twilio number and DJ 미래 (Mirae) answers as if your call is the next one on the request line of her 2 a.m. show at a small AM station in a seaside town that closes at the end of winter. She talks about the coffee going cold, the harbour weather, the song queue; pressing 1 puts a song on the request line. If you called before, she remembers one thing from last time and mentions it once. When the show ends she signs off — "오늘 방송 여기까지. 들어줘서 고마워요." — and the call ends because the broadcast ended. She never asks if there is anything else she can help with, because she is not an assistant.

## How we built it
- Twilio Conversation Relay for speech recognition, synthesis and barge-in; a Node server returns the TwiML at POST /twiml and serves the relay WebSocket at /ws.
- LLM tokens are streamed into Conversation Relay `text` messages so the character starts speaking in a few hundred milliseconds; an `interrupt` message aborts the in-flight stream so she stops mid-sentence like a person.
- The character bible lives in `persona.js` as runtime rules, including a `[[HANGUP]]` marker that the server strips and converts into a real hang-up, so the ending is authored rather than functional.
- `memory.js` summarises each finished call into two sentences of DJ notes and stores them against a salted hash of the caller's number — the number itself is never written to disk — and loads that note into the next call's system prompt.
- Korean by default, switching to English if the caller does, without announcing it.

## Challenges
Keeping a character consistent under interruption was harder than the model call. A cut-off turn leaves half a sentence in the transcript, and a model that sees it will try to answer it; the fix was to treat the interrupt as a turn boundary rather than as text. The ending was the other one: "how do I hang up in character" has no natural hook in a telephony API, so the sign-off had to become a protocol marker.

## Accomplishments
A call that ends because the story ends. A caller who calls back and is remembered. A character that never once says she is an AI and never lies about it either.

## What we learned
Persona rules have to be runtime rules. Anything that is only in the prompt eventually breaks on the phone.

## What's next
A small season of characters on the same number — the fish market owner at 5 a.m., the projectionist of the cinema that closed in 2009 — each with their own memory and their own way of hanging up.

## Built with
twilio, twilio-conversation-relay, node.js, express, websockets, openai, javascript

## Try it
Phone number: (Twilio 번호 — 발급 후 기입)
Code: https://github.com/ljh1640/dj-mirae-voice-npc
Video: (YouTube 링크)
