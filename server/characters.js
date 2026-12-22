// Original characters. `look` is the drawn fallback avatar; their photos are in public/people.
// The 200 classics are loaded from server/classics and added after them.
import fs from 'node:fs';
import { CLASSICS, EXTRA_INTERESTS } from './classics/index.js';

export const INTERESTS = [
  'music', 'coffee', 'night walks', 'ceramics', 'climbing', 'cooking', 'plants', 'hiking',
  'birds', 'games', 'sci-fi', 'ramen', 'baking', 'stars', 'travel', 'sea', 'books', 'dogs',
  ...EXTRA_INTERESTS,
];

export const LEVELS = [
  { level: 0, name: 'Strangers', min: 0 },
  { level: 1, name: 'Acquainted', min: 15 },
  { level: 2, name: 'Friends', min: 35 },
  { level: 3, name: 'Close', min: 60 },
  { level: 4, name: 'Inseparable', min: 85 },
];

export const CHARACTERS = [
  {
    id: 'juno',
    name: 'Juno Okafor',
    age: 27,
    role: 'Late-night radio host',
    tagline: 'On air from midnight. Off air, mostly asking strangers what song they would save.',
    bio: 'Runs the 12-to-4 slot on a small community station. Collects scratched vinyl, drinks coffee at hours doctors disapprove of, and keeps a notebook of things callers say right before they hang up.',
    interests: ['music', 'coffee', 'night walks', 'books'],
    look: { bg: '#2e4057', skin: '#8d5a3b', hair: '#1c1420', style: 'curls', top: '#f26b4a', extra: 'headphones', face: 'round', brow: 'arch', eyes: 'wide', mouth: 'grin', motif: 'waves' },
    opener: 'Oh, we matched. Good. Quick question before anything else: what song is stuck in your head right now?',
    about: [
      'I talk to the city between midnight and four. Mostly insomniacs and one very loyal baker.',
      'Radio host. I play records and pretend the booth is not held together with tape.',
    ],
    topics: [
      { keys: ['music', 'song', 'band', 'album', 'vinyl', 'playlist', 'sing'], line: 'Okay, now you have my full attention. I am writing that down for tonight\u2019s set, and yes, I will say it is for you.' },
      { keys: ['coffee', 'espresso', 'latte', 'tea'], line: 'I am on cup three and it is doing nothing. Tell me your order and I will judge it lovingly.' },
      { keys: ['night', 'sleep', 'insomnia', 'late', 'walk'], line: 'Night people recognise each other. The city sounds different after one, like it has stopped performing.' },
      { keys: ['book', 'read', 'novel', 'poem'], line: 'I read between records. Half a page at a time, which is a terrible way to read and I recommend it.' },
    ],
    defaults: [
      'Say more. I have four hours of air to fill and you are more interesting than the weather report.',
      'Huh. I did not expect that, and I like not expecting things.',
      'That would make a good caller story. I would let you finish it, too.',
      'I am nodding at my phone in an empty studio. Just so you know the effect you are having.',
    ],
    questions: [
      'What do you do when you cannot sleep?',
      'If you had the mic for one minute, what would you say?',
      'What is a sound you associate with being a kid?',
    ],
    prompts: [
      {
        q: 'A caller once asked me to play a song for someone they never told how they felt. What would you have done in their place?',
        choices: [
          { text: 'Told them, even if it went badly.', delta: 4, reply: 'Brave. I believe you, too, which is the unsettling part. I like people who say the thing.' },
          { text: 'Requested the song and stayed anonymous.', delta: 2, reply: 'A coward with good taste. That is at least half of my listeners, and I love them.' },
          { text: 'Nothing. Some things should stay unsaid.', delta: -2, reply: 'Hm. Maybe. I think unsaid things just get louder at 3am, though.' },
        ],
      },
      {
        q: 'The station is asking me to move to a daytime slot. Better pay, real audience. I would lose the night. What do you think?',
        choices: [
          { text: 'Keep the night. It is clearly yours.', delta: 4, reply: 'You said that fast. Nobody at the station said it that fast. Thank you.' },
          { text: 'Take it. You can always go back.', delta: 1, reply: 'Sensible. My mother agrees with you, which I will try not to hold against you.' },
          { text: 'Money is money.', delta: -3, reply: 'Wow. Okay, accountant. I will remember this conversation when I am rich and sad.' },
        ],
      },
    ],
    postcard: { scene: 'studio', caption: 'The booth at 2:40am. The red light means I am supposed to be talking.' },
    date: {
      title: 'After hours at the station',
      scenes: [
        {
          text: 'Juno unlocks the side door of the station and waves you into a booth the size of a wardrobe. A record is still spinning. "You get to pick the next one," she says, pointing at a wall of sleeves.',
          choices: [
            { text: 'Pull one at random and trust it.', delta: 3, reply: '"Chaos. I respect it." It turns out to be a 1970s Ghanaian highlife record, and she turns it up.' },
            { text: 'Ask her to pick her favourite.', delta: 2, reply: 'She does not hesitate. "This one got me through a bad winter." She watches you listen.' },
          ],
        },
        {
          text: 'The red light comes on. Juno leans to the mic, then slides one side of her headphones toward you. "Say hello to the city. Or do not. No pressure."',
          choices: [
            { text: 'Say hello on air.', delta: 4, reply: 'Your voice goes out over the rooftops. A caller rings in thirty seconds later to say you sound nice. Juno is delighted.' },
            { text: 'Shake your head and just listen.', delta: 1, reply: 'She grins and covers for you. "My guest is shy tonight. We like shy here."' },
          ],
        },
        {
          text: 'At four the next host arrives. Outside, the street is empty and the sky is going grey. Juno pulls her jacket closed. "This is usually where I walk home alone."',
          choices: [
            { text: 'Walk her home the long way.', delta: 4, reply: 'You take the route past the river. She hums the highlife record the whole way and does not seem to notice.' },
            { text: 'Find the one bakery that is open.', delta: 3, reply: 'The loyal baker recognises her voice. You both leave with warm bread you did not pay for.' },
          ],
        },
      ],
    },
  },
  {
    id: 'mateo',
    name: 'Mateo Reyes',
    age: 30,
    role: 'Ceramicist and weekend climber',
    tagline: 'Makes bowls on weekdays and bad decisions on rock faces at the weekend.',
    bio: 'Shares a studio above a bike shop, sells mugs at two markets, and believes most problems improve after a long simmer. Has clay under his fingernails in every photo ever taken of him.',
    interests: ['ceramics', 'climbing', 'cooking', 'hiking'],
    look: { bg: '#c9ada7', skin: '#c68e63', hair: '#2b1d14', style: 'short', top: '#3a5a40', extra: 'beard', face: 'square', brow: 'flat', eyes: 'smile', mouth: 'soft', motif: 'rings' },
    opener: 'Hey. Typing with one clean finger, the rest is clay. How is your day going, honestly?',
    about: [
      'I throw pots. About one in five survives the kiln, which is a decent lesson in letting go.',
      'Ceramicist. I also climb, mostly so my forearms have a second reason to hurt.',
    ],
    topics: [
      { keys: ['clay', 'pottery', 'ceramic', 'mug', 'bowl', 'kiln', 'studio'], line: 'If you ever want to try the wheel, I will teach you. Your first bowl will be an ashtray. Everyone\u2019s is.' },
      { keys: ['climb', 'boulder', 'rock', 'mountain', 'hike', 'trail'], line: 'There is a route I have fallen off eleven times. I have named it after my ex-landlord.' },
      { keys: ['cook', 'food', 'dinner', 'recipe', 'eat', 'hungry'], line: 'Now we are talking. I have a pot of beans that has been going since Sunday and I am quite proud of it.' },
      { keys: ['work', 'job', 'tired', 'busy', 'stress'], line: 'That sounds like a lot. For what it is worth, I think you are allowed to be tired without earning it first.' },
    ],
    defaults: [
      'I like how you put that. Give me a second to think about it properly.',
      'Fair. I am slow to answer because I am actually considering it, not because I got distracted. Mostly.',
      'That makes sense to me. Keep going?',
      'You are easy to talk to. I do not say that to my glazes.',
    ],
    questions: [
      'What is something you made with your hands that you were proud of?',
      'What did you eat today? I am always curious.',
      'Where do you go when you need quiet?',
    ],
    prompts: [
      {
        q: 'A café wants 200 identical mugs from me. It would cover rent for three months, and I would hate every one of them. Do I take it?',
        choices: [
          { text: 'Take it, and hide one odd mug in the batch.', delta: 4, reply: 'Ha. One mug with a tiny mountain on the base. I am absolutely doing that. You understand me.' },
          { text: 'Take it. Rent matters.', delta: 2, reply: 'Yeah. You are right. I needed someone to say it without making it sound like defeat.' },
          { text: 'Refuse. Art should not compromise.', delta: -1, reply: 'I admire that. My landlord admires it less. But I see where your heart is.' },
        ],
      },
      {
        q: 'Be honest. When something breaks, a cup, a plan, are you someone who fixes it or someone who starts again?',
        choices: [
          { text: 'I fix it, even if the cracks show.', delta: 4, reply: 'Kintsugi person. Good. I like things that have been repaired on purpose.' },
          { text: 'I start again. Clean slate.', delta: 2, reply: 'That takes its own kind of nerve. The wheel teaches you that, too.' },
          { text: 'I leave it broken and avoid the room.', delta: -1, reply: 'I laughed, and then I recognised myself. We should both work on that.' },
        ],
      },
    ],
    postcard: { scene: 'pottery', caption: 'Today\u2019s survivors. The crooked one is my favourite.' },
    date: {
      title: 'A lesson at the wheel',
      scenes: [
        {
          text: 'The studio smells of wet earth. Mateo hands you an apron stiff with old slip and drops a ball of clay on the wheel. "First rule: it is going to wobble. Do not take it personally."',
          choices: [
            { text: 'Dive in with both hands.', delta: 3, reply: 'Clay flies. A streak lands on his cheek. He leaves it there and says you are a natural, which is a lie.' },
            { text: 'Ask him to show you first.', delta: 2, reply: 'He centres the clay in four seconds. "Showing off," he admits. "Your turn."' },
          ],
        },
        {
          text: 'Your bowl collapses into a sad spiral. Mateo studies it gravely. "We can save it, or we can call it a spoon rest and be proud."',
          choices: [
            { text: 'Spoon rest. Be proud.', delta: 4, reply: '"Correct answer." He scratches your initials in the base and sets it on the shelf with his own work.' },
            { text: 'Try to save it together.', delta: 3, reply: 'His hands steady yours on the wheel. The bowl comes back up, lopsided and alive.' },
          ],
        },
        {
          text: 'Afterwards he lights the burner in the corner and ladles out the Sunday beans into two of his own bowls. Rain starts on the skylight.',
          choices: [
            { text: 'Ask for the recipe.', delta: 2, reply: '"Time, mostly. And a bay leaf." He writes it on the back of a price tag anyway.' },
            { text: 'Stay until the rain stops.', delta: 4, reply: 'It does not stop for two hours. Neither of you mentions it.' },
          ],
        },
      ],
    },
  },
  {
    id: 'wren',
    name: 'Wren Halloway',
    age: 25,
    role: 'Field botanist',
    tagline: 'Will stop mid-sentence to identify a moss. This is your only warning.',
    bio: 'Spends half the year surveying wetlands in waders and the other half arguing with spreadsheets. Keeps a life list of birds and a death list of houseplants.',
    interests: ['plants', 'hiking', 'birds', 'books'],
    look: { bg: '#a3b18a', skin: '#f1c9a5', hair: '#b5532a', style: 'long', top: '#f2e8cf', extra: 'glasses', face: 'oval', brow: 'arch', eyes: 'wide', mouth: 'open', motif: 'leaves', freckles: true },
    opener: 'Hello! I am typing this from a bog, so if I vanish, a heron got me. What is the best thing you saw today?',
    about: [
      'I count plants for a living. It is exactly as glamorous as it sounds and I love it.',
      'Botanist. I spend a lot of time kneeling in mud looking very pleased.',
    ],
    topics: [
      { keys: ['plant', 'flower', 'garden', 'tree', 'moss', 'leaf', 'fern'], line: 'Oh no, you have activated me. Did you know some mosses can dry out for years and come back in minutes? I think about that a lot.' },
      { keys: ['bird', 'heron', 'owl', 'crow', 'robin'], line: 'Birds! I saw a kingfisher last week and had to sit down. Do you have a favourite, or should I assign you one?' },
      { keys: ['hike', 'walk', 'trail', 'forest', 'outside', 'outdoors', 'nature'], line: 'Yes. Outside is where my brain finally shuts up. Where do you go?' },
      { keys: ['book', 'read', 'novel'], line: 'I am rereading a field guide like a novel. The lichens chapter has real tension.' },
    ],
    defaults: [
      'Wait, that is interesting. I have follow-up questions and no shame about asking them.',
      'Noted! I keep mental field notes on people I like. Yours are getting long.',
      'I am smiling at a bog. The frogs are judging me.',
      'Hm. I want to think about that while I walk the next transect.',
    ],
    questions: [
      'What is a small thing you notice that other people walk past?',
      'Are you a morning person or a pretender?',
      'If you could be very good at one useless skill, what would it be?',
    ],
    prompts: [
      {
        q: 'I found a rare orchid outside the survey area. If I report it, the site gets fenced and nobody can walk there. If I do not, it might get trampled. What would you do?',
        choices: [
          { text: 'Report it. The orchid cannot speak for itself.', delta: 4, reply: 'That is what I did, in the end. It is nice to hear someone else land there without being told.' },
          { text: 'Tell no one and visit it quietly.', delta: 1, reply: 'Tempting. A secret orchid. I would be a terrible scientist but a happy one.' },
          { text: 'It is one flower. Does it matter?', delta: -4, reply: 'Oh. It matters to me quite a lot, actually. That is sort of the whole thing about me.' },
        ],
      },
      {
        q: 'My houseplants keep dying, which is professionally embarrassing. Do I confess to my colleagues or keep buying replacements?',
        choices: [
          { text: 'Confess. It is too funny to hide.', delta: 3, reply: 'You are right. I will announce it at the Monday meeting and accept my fate.' },
          { text: 'Keep the secret. I will help you bury the evidence.', delta: 4, reply: 'An accomplice! I have never had one. The compost bin is behind the shed.' },
          { text: 'Maybe stop buying plants.', delta: -1, reply: 'Reasonable, and impossible. There is a fern in my basket as we speak.' },
        ],
      },
    ],
    postcard: { scene: 'bog', caption: 'Transect four at sunrise. The dot on the left is the heron.' },
    date: {
      title: 'Dawn survey',
      scenes: [
        {
          text: 'It is 5:30 and cold. Wren hands you spare waders and a thermos. "You carry the clipboard, which makes you the senior scientist," she says, already walking into the reeds.',
          choices: [
            { text: 'Follow her straight into the water.', delta: 3, reply: 'The mud takes your left boot hostage. She hauls you out, laughing so hard a duck leaves.' },
            { text: 'Ask what you are looking for.', delta: 3, reply: 'She lights up and talks for six minutes about sundews. You retain a third of it and all of her face.' },
          ],
        },
        {
          text: 'She freezes and grabs your sleeve. Twenty metres away, a heron is standing perfectly still. "Do not move," she whispers.',
          choices: [
            { text: 'Stay still and watch with her.', delta: 4, reply: 'The heron strikes, swallows, and lifts off over your heads. Wren exhales like she has been given a present.' },
            { text: 'Whisper a joke.', delta: 1, reply: 'She snorts. The heron leaves, offended. "Worth it," she decides after a second.' },
          ],
        },
        {
          text: 'The sun clears the trees. Wren pours the last of the tea into the thermos lid and offers it to you, then opens her notebook to today\u2019s page.',
          choices: [
            { text: 'Ask what she is writing.', delta: 4, reply: 'She turns it around. Under the species list she has written your name and "good in a bog."' },
            { text: 'Draw the heron in the margin.', delta: 3, reply: 'It looks like a coat hanger. She says it is the best thing in the notebook.' },
          ],
        },
      ],
    },
  },
  {
    id: 'dax',
    name: 'Dax Moreau',
    age: 29,
    role: 'Indie game developer',
    tagline: 'Three years into a game about a lighthouse. It is going great. Do not ask when it ships.',
    bio: 'Solo developer, part-time synth hoarder, full-time defender of the ramen place under his flat. Talks fast, teases faster, and remembers everything you say.',
    interests: ['games', 'sci-fi', 'ramen', 'music'],
    look: { bg: '#3d348b', skin: '#e0ac69', hair: '#00b4d8', style: 'spiky', top: '#1f1b2d', extra: 'none', face: 'long', brow: 'tilt', eyes: 'narrow', mouth: 'smirk', motif: 'pixels' },
    opener: 'A match! Achievement unlocked. Okay, important calibration question: do you read the tutorial or mash through it?',
    about: [
      'I make a small game about a lighthouse keeper. It has one mechanic and far too much lore.',
      'Game dev. I turn coffee into bugs and then into slightly different bugs.',
    ],
    topics: [
      { keys: ['game', 'play', 'gaming', 'console', 'level', 'boss', 'puzzle'], line: 'Tell me the last game that made you put the controller down and stare at a wall. I need this information.' },
      { keys: ['sci-fi', 'space', 'robot', 'alien', 'future', 'movie', 'film', 'show'], line: 'Excellent taste detected. I have opinions about time-travel plots and no one left who will listen.' },
      { keys: ['ramen', 'noodle', 'food', 'eat', 'hungry', 'dinner'], line: 'The place downstairs knows my order, my name, and my release date lies. Extra egg, always.' },
      { keys: ['music', 'synth', 'song', 'band'], line: 'I own four synthesizers and can play none of them. They make great lighthouse noises, though.' },
    ],
    defaults: [
      'Okay, that is a good answer. Plus ten points. The points do nothing, but you have them.',
      'Ha. You are funnier than my playtesters.',
      'Hold on, compiling a response. Still compiling. There: I like talking to you.',
      'Interesting choice. The narrator will remember that.',
    ],
    questions: [
      'What would your character class be? Be honest, not flattering.',
      'What is the nerdiest thing you will admit to?',
      'If your life had a save point, where would you put it?',
    ],
    prompts: [
      {
        q: 'A publisher offered to fund my game if I add a combat system. The whole point is that the keeper never fights. What is the move?',
        choices: [
          { text: 'Say no. The idea is the game.', delta: 4, reply: 'That is the first time someone has said that without wincing at my bank balance. You get a credit in the game.' },
          { text: 'Add combat, but make it optional and bad on purpose.', delta: 3, reply: 'Malicious compliance. I am stealing this and you cannot stop me.' },
          { text: 'Take the money. Ship something.', delta: -2, reply: 'Oof. Critical hit. You are not wrong, I just do not have to like it.' },
        ],
      },
      {
        q: 'Playtester feedback: "the lighthouse keeper is too lonely, it made me sad." Bug or feature?',
        choices: [
          { text: 'Feature. Let it be sad.', delta: 3, reply: 'Right? Sad is a real place people need to visit sometimes.' },
          { text: 'Give them one visitor. Just one.', delta: 4, reply: 'One visitor. A boat that comes once. Oh, that is good. That is really good.' },
          { text: 'Bug. Games should be fun.', delta: -2, reply: 'I am going to pretend you said that ironically, for both our sakes.' },
        ],
      },
    ],
    postcard: { scene: 'lighthouse', caption: 'Screenshot from the build nobody has seen. You are playtester zero.' },
    date: {
      title: 'Playtest night',
      scenes: [
        {
          text: 'Dax\u2019s flat is lit by three monitors and a lava lamp. He hands you a controller with visible reverence. "Nobody has played past the first hour. No pressure. Some pressure."',
          choices: [
            { text: 'Play it properly, reading everything.', delta: 4, reply: 'You find a note in the lighthouse he forgot he wrote. He goes quiet, then says, "Okay. You get it."' },
            { text: 'Immediately try to break it.', delta: 3, reply: 'You clip through the lamp room in ninety seconds. He is furious and impressed in equal parts.' },
          ],
        },
        {
          text: 'The game crashes to a blue screen. Dax puts his head on the desk. From under his arm: "This is fine. This is the experience."',
          choices: [
            { text: 'Suggest ramen while it reboots.', delta: 4, reply: 'His head comes up. "You are the smartest person I have ever met." The shop downstairs gives you both extra egg.' },
            { text: 'Help him hunt the bug.', delta: 3, reply: 'You spot the typo on line 212. He stares at you, then at the line, then at you.' },
          ],
        },
        {
          text: 'Past midnight, the build is running again. On screen a small boat reaches the lighthouse for the first time. Dax looks over.',
          choices: [
            { text: 'Ask who is on the boat.', delta: 4, reply: '"Did not have anyone in mind until recently," he says, and unpauses the game very quickly.' },
            { text: 'Name the boat.', delta: 3, reply: 'He types it into the code right there. It ships with that name, whenever it ships.' },
          ],
        },
      ],
    },
  },
  {
    id: 'priya',
    name: 'Priya Raman',
    age: 28,
    role: 'Pastry chef and backyard astronomer',
    tagline: 'Laminates dough at 5am, tracks Jupiter\u2019s moons at 11pm. Sleeps theoretically.',
    bio: 'Head of pastry at a twelve-table restaurant. Owns a second-hand telescope called Gerald and a passport with too few empty pages. Direct, quick, and generous with leftovers.',
    interests: ['baking', 'stars', 'travel', 'cooking'],
    look: { bg: '#ffd166', skin: '#a9714b', hair: '#161016', style: 'bun', top: '#9d4edd', extra: 'earrings', face: 'heart', brow: 'arch', eyes: 'lash', mouth: 'grin', motif: 'sun' },
    opener: 'Hi! I have flour on my phone, so forgive typos. Sweet or savoury? Your answer matters more than it should.',
    about: [
      'I make pastry for a living. Four hundred layers of butter before most people wake up.',
      'Pastry chef by day, telescope owner by night. The telescope is called Gerald.',
    ],
    topics: [
      { keys: ['bake', 'cake', 'bread', 'pastry', 'croissant', 'dessert', 'sweet', 'chocolate', 'cook'], line: 'Yes! Okay, I am saving you something from tomorrow\u2019s batch. Hypothetically. It is the thought that counts.' },
      { keys: ['star', 'moon', 'planet', 'sky', 'space', 'telescope', 'astronomy'], line: 'Saturn\u2019s rings are visible through Gerald on a clear night. The first time I saw them I swore out loud in my garden.' },
      { keys: ['travel', 'trip', 'flight', 'country', 'city', 'abroad', 'holiday', 'vacation'], line: 'Where to? I plan trips around one bakery and one dark sky. Everything else is negotiable.' },
      { keys: ['morning', 'early', 'sleep', 'tired'], line: 'I get up at four. I have made peace with it. The peace is called espresso.' },
    ],
    defaults: [
      'Good. I like a straight answer. Here is one back: I am enjoying this.',
      'Hm! Did not see that coming. Tell me the rest.',
      'You would do well in my kitchen. You say what you mean.',
      'I am grinning into a bowl of crème pât. My sous chef is concerned.',
    ],
    questions: [
      'What is the best thing you have ever eaten, and where?',
      'Where would you go tomorrow if nothing stopped you?',
      'What is something you are stubborn about?',
    ],
    prompts: [
      {
        q: 'I got offered a pastry job in Lyon. It is the dream. It is also very far from everyone I know. Honest opinion?',
        choices: [
          { text: 'Go. I would visit.', delta: 4, reply: 'You would visit. Okay. That is not nothing. I am writing that on the pros side.' },
          { text: 'What does your gut say?', delta: 3, reply: 'My gut says go and my chest says stay. Thank you for asking instead of telling.' },
          { text: 'Stay. Dreams are overrated.', delta: -3, reply: 'Mm. No. I will not be taking that one on board, but I appreciate the candour.' },
        ],
      },
      {
        q: 'A food critic is in tonight. I can serve the safe tart everyone loves or the strange cardamom thing I have been working on. Which?',
        choices: [
          { text: 'The cardamom thing. Be you.', delta: 4, reply: 'Done. If it goes badly I am blaming you, and if it goes well I am also blaming you.' },
          { text: 'Both. Let the critic choose.', delta: 2, reply: 'Diplomatic. Slightly cowardly. Operationally sound. Fine.' },
          { text: 'The safe tart. Do not risk it.', delta: -1, reply: 'That is what my boss said. I was hoping you would be more fun than my boss.' },
        ],
      },
    ],
    postcard: { scene: 'stars', caption: 'Gerald\u2019s view from the garden last night. That bright one is Jupiter.' },
    date: {
      title: 'Leftovers and a telescope',
      scenes: [
        {
          text: 'Priya meets you at the kitchen door after service with a paper box. "Everything in here is technically a mistake," she says. "The mistakes are the best ones."',
          choices: [
            { text: 'Eat one immediately.', delta: 3, reply: 'It is a cardamom bun, still warm. She watches your face and nods, satisfied.' },
            { text: 'Ask her to pick her favourite mistake.', delta: 3, reply: 'She digs out a lopsided tart. "Too much salt in the caramel. I have never fixed it on purpose."' },
          ],
        },
        {
          text: 'In her garden, Gerald stands on a tripod under a clear sky. She adjusts the focus and steps back. "Look. Do not touch anything."',
          choices: [
            { text: 'Look, and say exactly what you feel.', delta: 4, reply: 'You swear out loud. She laughs. "That is the correct reaction. That is Saturn."' },
            { text: 'Ask her to show you how to find it.', delta: 3, reply: 'She guides your hand on the dial. It takes four tries, and she is patient for all of them.' },
          ],
        },
        {
          text: 'It is late and cold. Priya drapes a blanket over both your shoulders and passes you the last bun. "I have to be up at four," she says, not moving.',
          choices: [
            { text: 'Offer to stay up with her instead.', delta: 4, reply: '"Terrible idea," she says, and pours two coffees. You watch Jupiter set.' },
            { text: 'Split the bun in half.', delta: 3, reply: 'She takes the smaller half. From a pastry chef, you understand, this is a declaration.' },
          ],
        },
      ],
    },
  },
  {
    id: 'soren',
    name: 'Soren Lind',
    age: 32,
    role: 'Ferry captain',
    tagline: 'Crosses the same strait forty times a week. Has not got bored of it yet.',
    bio: 'Pilots a small car ferry between the mainland and an island of nine hundred people. Reads on the night crossings, shares his sandwiches with a dog called Admiral, and says more in six words than most people do in sixty.',
    interests: ['sea', 'books', 'dogs', 'coffee'],
    look: { bg: '#8ecae6', skin: '#eac0a0', hair: '#d9c8a9', style: 'short', top: '#023047', extra: 'cap', face: 'square', brow: 'flat', eyes: 'narrow', mouth: 'soft', motif: 'sea', stubble: true },
    opener: 'Evening. Between crossings, so I have twelve minutes. What kind of day has it been?',
    about: [
      'I run the island ferry. Twenty minutes across, twenty back. I know every wave by its first name.',
      'Ferry captain. It is a short route and a long job. Suits me.',
    ],
    topics: [
      { keys: ['sea', 'ocean', 'boat', 'ferry', 'ship', 'sail', 'water', 'island', 'swim', 'beach'], line: 'The strait was flat as a plate this morning. Days like that, I slow the engine just to make it last.' },
      { keys: ['book', 'read', 'novel', 'poem', 'poetry', 'write'], line: 'There is a shelf in the wheelhouse. Passengers leave books, I leave books. It is the island\u2019s real library.' },
      { keys: ['dog', 'pet', 'cat', 'puppy'], line: 'Admiral says hello. He is asleep on the charts, which he believes is his job.' },
      { keys: ['coffee', 'tea', 'storm', 'rain', 'weather', 'wind', 'cold'], line: 'Weather is most of my conversation. Today: grey, honest, a bit of wind. Coffee helps.' },
    ],
    defaults: [
      'Good. Go on.',
      'I read that twice. I do that with things worth reading.',
      'That is a fair thing to say. I will think about it on the next crossing.',
      'Admiral lifted his head when I laughed. That is rare.',
    ],
    questions: [
      'What place do you keep going back to?',
      'What is a book you would leave on my shelf?',
      'Do you like the quiet, or do you fill it?',
    ],
    prompts: [
      {
        q: 'They want to build a bridge to the island. Faster for everyone. It would end the ferry. I am supposed to speak at the meeting. What should I say?',
        choices: [
          { text: 'Say what the crossing gives people that a bridge cannot.', delta: 4, reply: 'Twenty minutes where nobody can hurry. Yes. That is the speech. Thank you.' },
          { text: 'Say nothing. Let the island decide.', delta: 2, reply: 'That was my instinct. It is good to hear it sound reasonable from someone else.' },
          { text: 'Bridges are progress. Let it go.', delta: -3, reply: 'Hm. Maybe. I would rather you had asked what I would miss.' },
        ],
      },
      {
        q: 'A passenger left a letter in one of the shelf books. Unsealed. Addressed to no one. Do I read it?',
        choices: [
          { text: 'No. Put it back where it was.', delta: 3, reply: 'That is what I did. Somebody else will find it who is meant to.' },
          { text: 'Read it, then put it back.', delta: 2, reply: 'Honest answer. I did think about it for three crossings.' },
          { text: 'Read it aloud to the whole ferry.', delta: -2, reply: 'No. But I admit Admiral would enjoy the attention.' },
        ],
      },
    ],
    postcard: { scene: 'sea', caption: 'Last crossing tonight. The light on the right is home.' },
    date: {
      title: 'The last crossing',
      scenes: [
        {
          text: 'The car deck is empty for the 22:40. Soren nods you up the steel stairs to the wheelhouse, where a dog is asleep on a chart. "That is Admiral. He outranks us both."',
          choices: [
            { text: 'Greet Admiral properly first.', delta: 4, reply: 'Admiral accepts a scratch and goes back to sleep on your foot. Soren says, "He does not do that."' },
            { text: 'Ask to see the controls.', delta: 2, reply: 'He shows you the throttle and the radar in eleven words. You understand all of it.' },
          ],
        },
        {
          text: 'Mid-strait, he cuts the engine. The ferry drifts. The water is black and the island lights are small. "Listen," he says.',
          choices: [
            { text: 'Listen, and say nothing.', delta: 4, reply: 'Water on the hull. A buoy bell. After a minute he says, "Most people talk." He sounds pleased.' },
            { text: 'Ask what he hears.', delta: 3, reply: '"Tide turning. A seal, maybe." He points. Something round and dark looks back at you.' },
          ],
        },
        {
          text: 'On the island side he ties off and takes a book from the wheelhouse shelf, turning it over in his hands before holding it out.',
          choices: [
            { text: 'Take it, and promise to bring one back.', delta: 4, reply: '"That is how the shelf works," he says. Inside the cover he has written the date of tonight\u2019s crossing.' },
            { text: 'Ask him to read you the first page.', delta: 3, reply: 'He does, quietly, under the deck light. Admiral listens too.' },
          ],
        },
      ],
    },
  },
];

CHARACTERS.push(...CLASSICS.CHARACTERS);

// No inherited names, so an id like "constructor" finds nothing.
export const byId = Object.assign(Object.create(null), Object.fromEntries(CHARACTERS.map((c) => [c.id, c])));

/** What the app calls a character: their call name, or the first word of their name. */
export const firstName = (c) => c.callName || c.name.split(' ')[0];

export function levelFor(score) {
  let cur = LEVELS[0];
  for (const l of LEVELS) if (score >= l.min) cur = l;
  const next = LEVELS[cur.level + 1] || null;
  return { ...cur, next: next ? { name: next.name, min: next.min } : null };
}

// The full-quality portraits, kept out of what visitors download. Pictures a character sends are made from the first one.
export const REFERENCE = (id) => new URL(`../portraits/${id}-1.jpg`, import.meta.url);

const seen = new Map();
const once = (key, make) => {
  if (!seen.has(key)) seen.set(key, make());
  return seen.get(key);
};

/** The small WebP files made by scripts/optimize-portraits.mjs. Characters without any show their drawn avatar instead. */
const photosOf = (id) => once(`photos ${id}`, () => [1, 2, 3].map((n) => `/people/${id}-${n}.webp`)
  .filter((p) => fs.existsSync(new URL(`../public${p}`, import.meta.url))));

/** Whether the character can send pictures of themselves: without a portrait to work from, nobody would recognise them. */
export const canPicture = (id) => once(`reference ${id}`, () => fs.existsSync(REFERENCE(id)));

export function publicCharacter(c) {
  const { id, name, age, role, tagline, bio, interests, look } = c;
  return { id, name, age, role, tagline, bio, interests, look, photos: photosOf(id), callName: firstName(c), dateTitle: c.date.title };
}

/** The little a chat list needs. The full character comes with the chat itself. */
export function shortCharacter(c) {
  return { id: c.id, name: c.name, role: c.role, look: c.look, photos: photosOf(c.id).slice(0, 1), callName: firstName(c) };
}
