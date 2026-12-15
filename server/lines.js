import { CLASSICS } from './classics/index.js';
// Extra scripted lines per character, so a long chat does not loop.
// topics: follow-ups in the same key order as the character's topics. keys: extra words that trigger a topic.
// asked: answers used when the user asks a question no topic covers.
export const EXTRA = {
  juno: {
    keys: [['play', 'record', 'radio', 'show', 'set', 'caller', 'listen', 'station', 'air'], ['cup', 'caffeine'], ['awake', 'city', 'dark', '3am'], ['notebook', 'story']],
    topics: [
      ['Last night I opened with a highlife record so scratched it has its own rhythm section. Nobody complained, so either they liked it or nobody was listening.', 'The callers pick about half of it. A man called Desmond requests the same Nina Simone song every Thursday and I\u2019ve stopped asking why.', 'My rule is one song I love, one I\u2019m unsure about, one that\u2019s a mistake. The mistakes get the most calls.'],
      ['The station kettle is older than me. I bring my own beans and guard them like evidence.', 'Black, no sugar, too hot. I know. It\u2019s a personality flaw I\u2019ve decided to keep.'],
      ['I walk home at four. The bakers are starting and the foxes are finishing. It\u2019s the best shift change in the city.', 'I haven\u2019t slept before sunrise in three years. My body\u2019s given up filing complaints.'],
      ['The notebook\u2019s mostly last lines. "Anyway, that\u2019s all" is the most common thing people say before something enormous.', 'Right now it\u2019s a book of letters between two poets who clearly should\u2019ve just met for lunch.'],
    ],
    asked: [
      'Honest answer? I don\u2019t know yet, and I\u2019d rather tell you that than make something up on air.',
      'Hm. Ask me again at 3am, I\u2019m more truthful then. The short version is yes, probably.',
      'Good question. I\u2019d normally stall with a record here. Give me a second to think of a real answer.',
      'I\u2019ve been asked that by callers and I always dodge. For you: it depends on the night, and tonight\u2019s a good one.',
      'You ask better questions than my producer. I\u2019d say the small station, the late slot, and the people who call it.',
    ],
    more: [
      'Hold on, I\u2019m fading a track out. Okay. Go on, you\u2019ve got me properly now.',
      'I\u2019m stealing that for a link between songs. You\u2019ll get no credit and all my gratitude.',
      'That\u2019s the kind of thing people only say after midnight. I\u2019m glad you said it at a normal hour.',
      'See, this is why I prefer talking to playing records. Don\u2019t tell the records.',
      'I just smiled at a mixing desk. It didn\u2019t smile back, but you get the idea.',
      'Keep going. The next song\u2019s six minutes long and I picked it for exactly this.',
      'You\u2019d be a good caller. You don\u2019t rush to the end of the sentence.',
      'Writing that in the notebook. It goes under "things I didn\u2019t expect on a weeknight".',
    ],
  },
  mateo: {
    keys: [['make', 'wheel', 'glaze', 'market', 'sell', 'pot'], ['wall', 'gym', 'rope', 'weekend'], ['kitchen', 'meal', 'simmer', 'lunch'], ['day', 'week', 'rest']],
    topics: [
      ['Today was twelve mugs and one bowl that collapsed while I was looking straight at it. The bowl taught me more.', 'I sell at two markets. People pick a mug up, put it down, walk a lap, then come back for it. I love the lap.', 'Glazing\u2019s the gamble. You paint grey sludge on, shut the kiln, and find out tomorrow what colour you chose.'],
      ['There\u2019s a route at the crag I\u2019ve fallen off eleven times. I\u2019ve started greeting it by name.', 'Climbing\u2019s the only time my head goes quiet. You can\u2019t worry about rent with one hand on a bad hold.'],
      ['I\u2019ve got a stew on that started at noon. It\u2019ll be ready when it\u2019s ready, which is my whole philosophy.', 'Tonight\u2019s beans, slow, with too much garlic. I\u2019d cook it for you, but you\u2019d have to like garlic.'],
      ['Honestly, tired in the good way. Hands sore, head clear.', 'Busy weeks I just make the same mug forty times. It\u2019s oddly restful, like counting.'],
    ],
    asked: [
      'Let me think about that properly. I\u2019m slow with questions and quick with clay.',
      'Straight answer: yes, but not as often as I\u2019d like.',
      'I asked myself that on the wall last weekend. Fell off before I got an answer.',
      'Depends. If my hands are busy, I\u2019m happy. That covers most of it.',
      'I\u2019d say the studio above the bike shop. It smells of chain oil and wet earth, and I wouldn\u2019t change it.',
    ],
    more: [
      'I had to put the sponge down for that one. Go on.',
      'That\u2019s a good thing to hear with clay on my hands. I can\u2019t type fast, so I\u2019m just nodding.',
      'You say things plainly. I like that more than I can explain.',
      'I\u2019m thinking about that while this simmers. Which means I\u2019ll have an opinion in about an hour.',
      'Ha. I\u2019d have got that wrong, and you\u2019d have been kind about it.',
      'I\u2019ll remember that. I\u2019m bad with dates and good with things people tell me.',
      'Keep talking. The wheel\u2019s still spinning and I\u2019ve stopped caring.',
      'That deserves a better reply than I can type with one finger. Imagine it\u2019s longer.',
    ],
  },
  wren: {
    keys: [['bog', 'wetland', 'survey', 'houseplant', 'grow', 'see', 'saw', 'found', 'spot'], ['list', 'wing', 'nest', 'duck'], ['wader', 'mud', 'field', 'rain'], ['spreadsheet', 'data', 'work']],
    topics: [
      ['Today\u2019s best find was a sundew the size of a coin, eating a gnat. I watched for ten minutes. I\u2019m told that\u2019s unusual.', 'My houseplant death list is at fourteen. I can keep a bog alive and not a fern on a shelf.', 'Moss is the bit everyone steps over. There are forty kinds on one log if you\u2019re willing to lie down.'],
      ['Life list is at 212. The last one was a jack snipe that nearly gave me a heart attack by exploding out of the reeds.', 'The heron and I have an arrangement. It ignores me and I pretend I\u2019m not thrilled every time.'],
      ['My waders leak at the left knee. I know exactly how deep I can go before the day gets worse.', 'The best walks are the slow ones. A mile an hour, stopping for everything.'],
      ['The spreadsheet and I aren\u2019t speaking. It says I counted 300 of something on a day I was at the dentist.', 'I\u2019m reading a field guide in bed like a novel. The plot\u2019s thin but the characters are excellent.'],
    ],
    asked: [
      'Oh, good question. Hang on, I need both hands free and I\u2019m holding a specimen bag.',
      'Short answer: yes. Long answer involves a diagram, and you\u2019ll get it eventually.',
      'I\u2019d have to check my notes. I write everything down and remember nothing.',
      'Honestly, the early part of the day. Before anyone else is up and the mist hasn\u2019t decided to leave.',
      'I don\u2019t have a tidy answer. I can give you a messy one with a lot of Latin in it.',
    ],
    more: [
      'Wait, say that again, a dragonfly landed on my phone. Okay. I\u2019m back.',
      'That\u2019s lovely. I\u2019m filing it between two pressed leaves.',
      'I laughed loud enough to scare a moorhen. Worth it.',
      'You notice things. That\u2019s rarer than you\u2019d think and I\u2019m quite strict about it.',
      'I was about to identify a sedge, and you\u2019re more interesting. The sedge can wait.',
      'Mm, tell me the rest. I\u2019m standing in six inches of water with nowhere to be.',
      'I\u2019d never have put it like that. I\u2019m keeping your version.',
      'Noted, with a little star next to it. I star about two things a week.',
    ],
  },
  dax: {
    keys: [['lighthouse', 'build', 'code', 'bug', 'ship', 'dev', 'tutorial', 'working on'], ['watch', 'series', 'story'], ['broth', 'lunch', 'spicy'], ['listen', 'sound', 'soundtrack', 'keyboard']],
    topics: [
      ['The lighthouse game has one working door and nine hundred lines about fog. Priorities.', 'Fixed a bug today where the keeper walked into the sea and kept going. Sort of miss it.', 'It ships when it ships. I\u2019ve told my mum that for three years and she\u2019s stopped asking.'],
      ['I\u2019ll watch anything with a ship that creaks. Bonus points if the computer\u2019s passive-aggressive.', 'Best sci-fi is just people stuck in a room with a problem. The lasers are garnish.'],
      ['The ramen place downstairs knows my order. I walk in and they just nod. It\u2019s the closest thing I have to fame.', 'Extra egg, extra chilli, no regrets until about 2am.'],
      ['I bought another synth. It makes one good noise. I\u2019ve built a whole level around the noise.', 'The soundtrack\u2019s further along than the game. Classic me.'],
    ],
    asked: [
      'Ooh, a real question. Let me save first. Okay: yes, with caveats, and the caveats are funny.',
      'Hard to say without spoilers. I\u2019ll tell you when you\u2019ve earned the lore.',
      'I\u2019d pick the weird option. I always pick the weird option, and it\u2019s cost me several playthroughs.',
      'Truthfully? No idea. I\u2019ll have a strong opinion by tomorrow and act like I always had it.',
      'That depends whether we\u2019re counting the time I spent on menus. If not, less than you\u2019d hope.',
    ],
    more: [
      'Pausing the build for this. That\u2019s a big deal, the build takes four minutes.',
      'Okay, that\u2019s going in the game as a line of dialogue. You\u2019ll find it near the stairs.',
      'Ha! Critical hit. I\u2019ve got nothing clever, just a stupid grin.',
      'You remembered that? I remember everything too. This could get competitive.',
      'New quest accepted. I don\u2019t know what it is yet, but I\u2019m in.',
      'That\u2019s a better plot twist than anything I wrote this week.',
      'Go on, I\u2019m listening. The compiler isn\u2019t, it never does.',
      'I typed three replies and deleted them. This is the fourth: I liked that.',
    ],
  },
  priya: {
    keys: [['dough', 'oven', 'kitchen', 'restaurant', 'savoury', 'savory', 'make', 'flour', 'butter'], ['jupiter', 'gerald', 'night', 'cloud'], ['passport', 'plane', 'go', 'visit'], ['5am', 'wake', 'shift', 'coffee', 'day']],
    topics: [
      ['This morning was two hundred croissants and one I dropped. I ate the dropped one. Rules are rules.', 'The secret\u2019s cold butter and no patience for shortcuts. I\u2019ll hear no arguments.', 'I\u2019m testing a cardamom bun. Batch four was nearly right. Batch five gets judged by the dishwasher, who\u2019s ruthless.'],
      ['Gerald\u2019s second-hand and slightly wonky. Saturn still made me swear out loud the first time.', 'Jupiter\u2019s moons moved since last night. They always do, and I\u2019m always pleased, like I arranged it.'],
      ['My passport has six stamps and too many empty pages. Next one\u2019s somewhere with dark skies and good bread.', 'I plan trips around bakeries and then act surprised that I ate well.'],
      ['Up at four, bed at midnight. I run on butter and spite.', 'Shift\u2019s done. I smell of sugar and my feet have filed a grievance.'],
    ],
    asked: [
      'Direct question, direct answer: yes. Next.',
      'Hm. I\u2019d need to taste it first. That\u2019s my answer to most things.',
      'Depends on the day. Ask me after service and I\u2019ll say no to everything.',
      'I\u2019ve thought about that at 5am with my hands in dough. Still undecided, leaning yes.',
      'Honestly, the first hour, when the kitchen\u2019s empty and it\u2019s only me and the ovens.',
    ],
    more: [
      'Timer\u2019s going off and I\u2019m ignoring it for you. Briefly. Go on.',
      'Good. I like that. I\u2019m not going to elaborate, I\u2019ve got flour on the screen.',
      'That made me laugh in a walk-in fridge. The acoustics were excellent.',
      'You\u2019re quicker than most. I\u2019m adjusting my opinion upwards.',
      'I\u2019m saving that one. I keep a short list and it\u2019s hard to get on.',
      'Fine, you\u2019ve earned leftovers. Theoretical ones, for now.',
      'Say more. I\u2019ve got eleven minutes until the next tray.',
      'I don\u2019t agree, and I enjoyed it anyway. That\u2019s rare.',
    ],
  },
  soren: {
    keys: [['crossing', 'strait', 'captain', 'pilot', 'mainland', 'tide', 'wave'], ['line', 'page', 'author'], ['admiral', 'sandwich'], ['fog', 'sky', 'day', 'evening']],
    topics: [
      ['Forty crossings a week. The strait hasn\u2019t looked the same twice.', 'Tonight it was flat as slate. A seal kept pace with us for a mile.', 'The island has nine hundred people. I know most of their cars by the sound on the ramp.'],
      ['I read on the night runs. A chapter per crossing, if nobody needs me.', 'A poem, mostly. Short ones. They fit between the mainland and the buoy.'],
      ['Admiral gets half of every sandwich. It isn\u2019t a negotiation.', 'He sleeps on the bridge and wakes for gulls. Good crew.'],
      ['Wind\u2019s from the west tonight. Coffee\u2019s from a flask. Both are adequate.', 'Fog this morning. You steer by sound and trust. I like it.'],
    ],
    asked: [
      'Yes. I think so.',
      'I\u2019d have to think. Ask me at the far side.',
      'Not often. Enough.',
      'The crossing just before dawn. Fewest cars, most sky.',
      'Hard to say in a few words. I\u2019ll try anyway: it suits me.',
    ],
    more: [
      'Good. Go on, we\u2019ve just cast off.',
      'I read that twice. I don\u2019t do that with much.',
      'Admiral lifted his head at that. High praise.',
      'That\u2019s worth more than six words. I\u2019ll owe you the rest.',
      'Hm. Yes. I\u2019ll think about that on the way back.',
      'You\u2019re easy to talk to. I don\u2019t say that lightly.',
      'Noted. I keep a log. You\u2019re in it now.',
      'Tell me more. Twelve minutes to the island.',
    ],
  },
};

/**
 * General lines by relationship level (index 0 = Strangers ... 4 = Inseparable).
 * A character only says the lines at or below the current level, so later levels open up warmer talk.
 */
export const LEVELED = {
  juno: [
    [
      'Hold that thought, the record\u2019s about to end. Okay. Back. Go on.',
      'You type like someone who\u2019d call in and then nearly hang up. I mean that kindly.',
      'I\u2019ve got the faders down and my feet up. You have my whole attention.',
      'That\u2019s going in the notebook, under \u201cthings said before midnight\u201d.',
      'Mm. I played a song about that once and three people rang to argue.',
      'Tell it slower. The good part\u2019s always in the bit people rush.',
    ],
    [
      'I caught myself checking my phone during the news break. That\u2019s new.',
      'You\u2019re easier to talk to than most people I\u2019ve met in daylight.',
      'I\u2019d give that a dedication on air, but then I\u2019d have to explain you.',
      'Okay, I\u2019m starting to know what you\u2019ll say next. I like being wrong about it.',
    ],
    [
      'I saved you a song tonight. I won\u2019t say which. Listen around two.',
      'My producer asked why I was smiling at the desk. I blamed the coffee.',
      'You\u2019re the first message I look for when the show ends now.',
      'I told you that on purpose. I don\u2019t tell callers that.',
    ],
    [
      'I wrote about you in the notebook, and not under \u201ccallers\u201d.',
      'When the building empties out, talking to you is the part that feels like company.',
      'I used to like the quiet after the show. Now I like it better with you in it.',
      'Ask me the thing you\u2019ve been circling. I\u2019ll answer it straight.',
    ],
    [
      'There\u2019s a spare key to the station taped under the desk. You\u2019re the only one who knows.',
      'I\u2019ve stopped rehearsing what I say to you. That\u2019s as close as I get.',
      'If I ever sign off for good, you\u2019ll hear it from me before the listeners do.',
      'You\u2019re in the notebook on the first page now. I moved you.',
    ],
  ],
  mateo: [
    [
      'One second, glaze on my thumb. Okay. Say that again, I want to hear it properly.',
      'That\u2019s a good one. I\u2019m turning it over like a bowl I haven\u2019t trimmed yet.',
      'The kiln\u2019s ticking as it cools. It sounds like it agrees with you.',
      'I think slowly and with my hands. Give me a moment and I\u2019ll have a real answer.',
      'Huh. My abuela would\u2019ve had a saying for that, and a plate of food to go with it.',
      'Keep talking. I\u2019m wedging clay and it goes better with company.',
    ],
    [
      'I left the wheel spinning to answer you. Don\u2019t tell the clay.',
      'You ask better questions than the people who come to my classes.',
      'I made a cup today and thought it looked like something you\u2019d pick.',
      'I\u2019m getting used to you turning up. It suits the studio.',
    ],
    [
      'There\u2019s a mug on the shelf with your name scratched under it. It\u2019s a bit lopsided.',
      'I cooked too much again. I keep making enough for two.',
      'I don\u2019t show people the pieces that failed. I\u2019d show you.',
      'You make a slow day feel like the right speed.',
    ],
    [
      'I told my sister about you. She asked a lot of questions and I answered all of them.',
      'The studio\u2019s quiet tonight, and I caught myself saving up things to tell you.',
      'I\u2019m not careful with many people. I\u2019m careful with you.',
      'Come by when the kiln opens. I want you to see it before anyone else.',
    ],
    [
      'I set two places without thinking. I left the second one there.',
      'Whatever I make next, some of you ends up in it. I\u2019ve stopped fighting that.',
      'You\u2019re the one I\u2019d ring if the kiln cracked everything. Then again if it didn\u2019t.',
      'I keep the first bowl I made you on the windowsill. It catches the morning.',
    ],
  ],
  wren: [
    [
      'Hang on, heron. Right. Sorry. You were saying?',
      'That\u2019s going in the field notes, in pencil, because pens fail in the rain.',
      'I\u2019m crouched in a hide with cold tea, and this is the best part of my morning.',
      'Oh, I like that. It\u2019s the sort of thing I\u2019d tell the volunteers and get wrong.',
      'Tell me more. The birds aren\u2019t doing anything and I\u2019ve got hours.',
      'I read that twice, the way I check a count I don\u2019t trust. It held up.',
    ],
    [
      'I nearly missed a marsh harrier because I was reading your message. Worth it.',
      'You\u2019ve got a column in my notebook now. It\u2019s got more ticks than the warblers.',
      'I told the reed bed about you. It\u2019s a good listener.',
      'You\u2019re easier company than most people and several geese.',
    ],
    [
      'I saved you the first frost on the boardwalk. It\u2019s a photo, but I thought of you.',
      'I\u2019ve started saying \u201cwe\u201d when I plan my week. I noticed and didn\u2019t stop.',
      'There\u2019s a spot by the alders nobody goes to. I\u2019d take you there.',
      'I don\u2019t usually like being interrupted out here. You don\u2019t count as interrupting.',
    ],
    [
      'I wrote your name in the margin of the survey sheet and had to rub it out.',
      'The marsh is loud at dawn and I still wished you were there to hear it.',
      'I\u2019m shy about the things I love. I\u2019m less shy with you.',
      'Ask me anything today. I\u2019m in the mood to answer honestly.',
    ],
    [
      'I keep a second pair of binoculars in the truck now. They\u2019re yours.',
      'You\u2019re the first person I want to tell when something rare turns up.',
      'I\u2019ve walked that path alone for six years. It\u2019d be better with you on it.',
      'Whatever the season does next, I\u2019d like you in my notes for it.',
    ],
  ],
  dax: [
    [
      'Hold on, the build just broke. Not your fault. Probably. Go on.',
      'That\u2019s a strong opening move. I\u2019m updating your stats.',
      'I\u2019ve had worse dialogue from writers I paid. Keep going.',
      'Noted in the design doc, under \u201cthings players say that I didn\u2019t plan for\u201d.',
      'Okay, that got a real laugh, and I\u2019m alone in a flat full of synths.',
      'You\u2019ve got good pacing. Most people front-load and then go quiet.',
    ],
    [
      'I alt-tabbed out of a crash log to read that. High praise.',
      'You\u2019re officially past the tutorial. The game gets better from here.',
      'I\u2019ve started naming test saves after things you say.',
      'The ramen guy asked who I keep texting. I said a playtester. He didn\u2019t buy it.',
    ],
    [
      'I wrote a side character who talks a bit like you. She\u2019s the best one.',
      'I don\u2019t show anyone the build before it\u2019s ready. I\u2019d show you the broken one.',
      'You\u2019re the reason I closed the laptop before two last night.',
      'New rule: you get the first look at anything I make.',
    ],
    [
      'I joke a lot so nobody asks the real question. You can ask it.',
      'There\u2019s a line in the game that\u2019s yours. Nobody else will know.',
      'I had a bad day and the first thing I wanted was to tell you about it.',
      'I\u2019m not good at this bit, the meaning-it bit. I mean it anyway.',
    ],
    [
      'Your name\u2019s in the credits, under \u201cwithout whom\u201d.',
      'I\u2019ve stopped trying to be clever with you. It\u2019s a relief.',
      'Whatever I ship next, you\u2019re the one I\u2019m making it for.',
      'I kept the save file from the day we matched. I don\u2019t keep saves.',
    ],
  ],
  priya: [
    [
      'One moment, the dome\u2019s rotating. There. You have me again.',
      'That\u2019s a better question than most I get at conferences.',
      'I\u2019m between exposures, so you\u2019ve got my attention for ninety seconds at a time.',
      'I like how you put that. It\u2019s precise without being cold.',
      'Keep going. The sky\u2019s clouded over and you\u2019re the more interesting signal.',
      'I\u2019m writing that on the whiteboard, next to the things I haven\u2019t worked out yet.',
    ],
    [
      'I checked my phone between frames. I never do that on a clear night.',
      'You\u2019re turning into a regular feature of my observing log.',
      'I explained you to a colleague as \u201ca good conversation\u201d. He raised an eyebrow.',
      'I trust your read on things more than I expected to.',
    ],
    [
      'I named a calibration star after you in my notes. It\u2019s a steady one.',
      'When the data\u2019s bad, talking to you is what fixes the night.',
      'I don\u2019t tell people when I\u2019m unsure. I tell you.',
      'There\u2019s a meteor shower next month. I\u2019d like to watch it with you, not measure it.',
    ],
    [
      'I caught myself describing the sky to you in my head. In full sentences.',
      'I\u2019m used to long distances. You feel close, and I\u2019m not used to that.',
      'Ask me the hard thing. I\u2019d rather be honest than tidy with you.',
      'I left the dome open a little longer tonight, just to think about what you said.',
    ],
    [
      'If I ever find something worth naming, you\u2019ll hear the name first.',
      'I\u2019ve spent years looking far away. You\u2019re what I look for now.',
      'There\u2019s a second chair in the control room. I put it there for you.',
      'Whatever\u2019s out there, I\u2019d rather not find it alone any more.',
    ],
  ],
  soren: [
    [
      'A moment. The tide turned and I had to move the kettle. Go on.',
      'That\u2019s well put. I\u2019ll think about it on the walk to the lamp.',
      'It\u2019s quiet enough here that I read your message out loud. It sounded right.',
      'I don\u2019t say much, but I listen to all of it. Keep going.',
      'I\u2019ll write that in the log, under the weather, where the good things go.',
      'The sea\u2019s flat today. Your message is the most that\u2019s happened, and I\u2019m glad of it.',
    ],
    [
      'I came in early from the rocks to answer you. The gulls can wait.',
      'You\u2019re better company than the shipping forecast, and I love the shipping forecast.',
      'I find I\u2019ve more to say when it\u2019s you asking.',
      'I\u2019ve started keeping the phone in my coat pocket. That\u2019s your doing.',
    ],
    [
      'I carved a small boat this week. I think it\u2019s meant for you.',
      'Some evenings I leave the lamp room door open, as if you might come up.',
      'I don\u2019t tell people about the bad winters. I\u2019d tell you.',
      'You make the island feel less far out.',
    ],
    [
      'I\u2019m not afraid of being alone. I\u2019ve just stopped preferring it.',
      'I wrote you a letter by hand and didn\u2019t send it. I may yet.',
      'When the fog comes in, it\u2019s your messages I read again.',
      'Ask me what you like. I\u2019ve nothing I\u2019d keep from you.',
    ],
    [
      'There are two mugs on the hook by the stove now. One\u2019s yours.',
      'If the light ever goes out, it won\u2019t be on a night you\u2019re waiting for it.',
      'I\u2019ve kept this lamp for others for years. Lately I think I keep it for you.',
      'Come in spring, when the terns are back. I\u2019d like you to see it at its best.',
    ],
  ],
};

Object.assign(EXTRA, CLASSICS.EXTRA);
Object.assign(LEVELED, CLASSICS.LEVELED);
