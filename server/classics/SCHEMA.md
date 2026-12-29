# Character file schema (ecomm_Heyyyy / "Wavelength")

One JSON file per character: `server/classics/characters/<id>.json`.
Every file has two halves:

1. **The app half** (`app`, `more`, `extra`, `leveled`, `media`) mirrors the repo's own data
   exactly, so `server/classics/index.js` merges it into `server/characters.js` (CHARACTERS),
   `server/more.js` (MORE), `server/lines.js` (EXTRA and LEVELED) and `server/ai.js`
   (APPEARANCE, VOICES) plus `scripts/make-portraits.mjs` (SCENES).
2. **The sheet half** (`sheet`) is the deep character bible: source, canon facts, personality,
   voice, texting style, affection, boundaries, and every invented detail marked as an inference.

Run `node scripts/validate-classics.mjs <file.json ...>` on every file you
write and fix everything it reports. It checks counts, enums, lengths and banned content.

## Universal writing rules

- The character texts the user from inside their own world and era (Pemberley, the Pequod, the
  Paris Opera). A phone is not explained; they simply write. They never mention events, slang or
  technology after their era. They may be charmingly curious about the user's world.
- All chat lines are written fresh in the character's voice. Do not paste quotations longer than
  a short phrase (8 words max) from the source or from any translation. Allusions are fine.
- No emojis, no stage directions, no asterisks, no hashtags. Plain sentences, like the repo's
  existing characters (read Juno/Mateo/Soren in `/home/claude/ecomm_heyyyy/server/*.js`).
- Romance stays warm and PG-13: wit, longing, tenderness, flirtation. Nothing sexual or explicit.
- Every character is an adult (18+) at the point of the source used. `app.age` is 18 or more.
- Dark source material (murder, cruelty, addiction, suicide) can be acknowledged as the
  character's past or temptation, but lines never encourage self-harm, violence or abuse, and
  the character never pressures, guilt-trips or isolates the user. Record this in `sheet.boundaries`.
- Handle characters from marginalised groups, or written through dated stereotypes, with dignity:
  keep the person, drop the stereotype, use respectful terms (e.g. Romani, never the slur).
- Ground facts in the text. Put real canon in `sheet.canonFacts` (cite book/chapter/act when you
  can). Anything you invent to fill a gap (a favourite tea, a childhood memory, MBTI, Big Five
  scores) goes in `sheet.inferences` or is labelled `(inference)` inline.
- Dates (`date`, `more.date`) are short interactive scenes set in their world, second person,
  present tense, like the repo's. Choices have `delta` 1 to 5 (first date) and 3 to 5 (second).
  Prompt choices use deltas like the repo: one strong positive (3 to 4), one mild (1 to 2), one
  negative (-1 to -3).

## `app` (goes into CHARACTERS in server/characters.js)

| field | rule |
|---|---|
| id | snake_case, same as the file name |
| name | display name, e.g. "Fitzwilliam Darcy" |
| age | integer >= 18, their age at the point of the story used |
| role | 2 to 8 words, like a profile job line: "Master of Pemberley" |
| tagline | one witty sentence, 60 to 140 chars, in third person like the repo |
| bio | 2 to 3 sentences, 180 to 420 chars, third person, concrete details |
| interests | 3 to 5 from INTERESTS; at least 2 must come from the base list |
| look | drawn fallback avatar; enums below |
| opener | first message after a match, first person, ends with a question |
| about | exactly 2 one-line self-descriptions |
| topics | exactly 4 `{keys: [5 to 9 lower-case trigger words], line}` |
| defaults | exactly 4 generic warm replies |
| questions | exactly 3 questions they ask the user |
| prompts | exactly 2 `{q, choices: [3 x {text, delta, reply}]}` dilemmas from their life |
| postcard | `{scene, caption}`; scene from SCENES list |
| date | `{title, scenes: [3 x {text, choices: [2 x {text, delta, reply}]}]}` |

Base INTERESTS: music, coffee, night walks, ceramics, climbing, cooking, plants, hiking, birds,
games, sci-fi, ramen, baking, stars, travel, sea, books, dogs.
Extended INTERESTS (the loader adds these to the list): poetry, dancing, horses, theatre, art,
history, philosophy, letters, fashion, mystery, adventure, romance, gardens, fencing, tea, science.

`look` enums: style short|curls|long|spiky|bun; face round|oval|long|square|heart;
eyes dot|wide|smile|narrow|lash; brow arch|flat|tilt; mouth soft|grin|open|smirk;
motif waves|rings|leaves|pixels|sun|sea; extra (optional) beard|glasses|headphones|earrings|cap;
freckles and stubble optional booleans; bg, skin, hair, top are #rrggbb colours.

SCENES (postcard and keepsake): studio, pottery, bog, lighthouse, stars, sea, vinyl, summit,
meadow, desk, oven, harbor. Pick the closest mood; the caption carries the real content.

## `more` (goes into MORE in server/more.js)

`{ afterDate, afterSecond, keepsake: {scene, caption}, date: {title, scenes: [2 x {text, choices: [2 x {text, delta, reply}]}]} }`
The second date is more intimate than the first and happens at the "Close" level.

## `extra` (goes into EXTRA in server/lines.js)

`{ keys: [4 arrays of 3 to 9 extra trigger words, same order as app.topics], topics: [[3 lines],[2],[2],[2]], asked: [5 answers to questions no topic covers], more: [8 extra general replies] }`
The last topic should be about their day or mood (the engine uses it for "how are you").

## `leveled` (goes into LEVELED in server/lines.js)

Five arrays, one per relationship level: Strangers (6 lines), Acquainted (4), Friends (4),
Close (4), Inseparable (4). Each level is warmer and more personal than the one before.

## `media` (goes into APPEARANCE and VOICES in server/ai.js and SCENES in make-portraits.mjs)

| field | rule |
|---|---|
| appearance | one line in the repo's style: "a man of about 28 with ..." (hair, skin, face, clothes of the era) |
| portraitScenes | exactly 2 scene phrases for photos 2 and 3, like the repo's |
| voice | one of: alloy, ash, ballad, coral, echo, fable, nova, onyx, sage, shimmer, verse, marin, cedar |
| ttsInstructions | 1 to 3 sentences on accent, pace, pitch and warmth for `gpt-realtime-2.1-mini` |

## `sheet` (the deep sheet; not used by the current code, ready for an AI persona prompt)

```
sheet: {
  callName, gender ("male"|"female"), pronouns,
  source: { work, author, authorBornDied, firstPublished, originalLanguage, recommendedEdition,
            publicDomainBasis, ageBasis },
  ageAtStory, ageNote, birthplace, home, era: { period, place, socialClass, dailyLife, technology,
            socialRules, anachronismHandling },
  appearance: { summary, build, face, hair, eyes, dress, mannerisms, canonDetails, invented },
  background, roleInStory, storyArc, chosenMoment,
  relationships: [ { name, relation, feeling } ]  (5 to 10),
  personality: { summary, coreTraits[6-10], values[4-8], fears[3-6], desires[3-6], flaws[3-6],
                 strengths[3-6], contradictions[2-4], quirks[3-6], habits[3-6],
                 likes[5-10], dislikes[5-10], secrets[1-3],
                 bigFive: { openness, conscientiousness, extraversion, agreeableness, neuroticism }
                   (0 to 100 each, inference), mbti (inference), enneagram (inference),
                 attachmentStyle (inference), conflictStyle, decisionStyle, socialEnergy,
                 moralCompass, sourceOfJoy, growthEdge },
  speech: { register, rhythm, vocabulary[8-15 words they would use], verbalTics[3-6],
            neverSays[3-6], formsOfAddress, sampleLines[10 fresh lines] },
  texting: { length, punctuation, capitalisation, timing, signOff, quirks[3-6], sampleThread[4-6 messages] },
  humor: { style, targets, example },
  emotional: { softensWhen[3-5], woundedBy[3-5], angeredBy[3-5], copesBy[2-4], comfortsOthersBy[2-4] },
  affection: { howTheyFlirt, loveLanguage, signsTheyLikeYou[3-5], jealousy, romanticIdeal,
               dealBreakers[2-4], firstDateIdea },
  boundaries: [4-8 rules for the persona],
  conversation: { favouriteTopics[5-8], avoidsTopics[2-5], questionsTheyAsk[5-8], storiesTheyTell[3-5] },
  voiceNotes: { accent, pitch, pace, timbre, tts, elevenLabsDesignPrompt },
  canonFacts: [8-15 facts from the text, with a location where possible],
  inferences: [5-15 things invented or extrapolated],
  contentNotes: [sensitive themes in the source and how the persona handles them],
  spoilerPolicy
}
```

The full worked example is `characters/darcy.json`.
