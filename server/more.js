import { CLASSICS } from './classics/index.js';
// What the later levels open up: a second date at Close (paid in gems), a keepsake photo at
// Inseparable, and the line each character sends after a date so it carries into the chat.

export const MORE = {
  juno: {
    afterDate: 'Still thinking about the booth. The baker asked who the voice was, by the way. I said a regular.',
    afterSecond: 'The roof was a good idea. I played the tape back when I got home. You laugh right before you say something true.',
    keepsake: { scene: 'vinyl', caption: 'The highlife record from that night. I wrote the date on the sleeve so I don’t pretend to forget.' },
    date: {
      title: 'The roof above the station',
      scenes: [
        {
          text: 'Juno props the fire door with a milk crate. The roof has two deckchairs, an aerial and the whole city going quiet. She hands you a portable recorder. "I collect voices. Give me one thing you’d only say at this hour."',
          choices: [
            { text: 'Say something true and a little embarrassing.', delta: 5, reply: 'She doesn’t laugh. She presses stop very gently. "That one I’m keeping off air."' },
            { text: 'Turn the recorder around and ask her first.', delta: 4, reply: '"Unfair." She thinks. "I’m scared the night will stop needing me." Then, quieter: "Your turn."' },
          ],
        },
        {
          text: 'The first tram of the morning goes by underneath. Juno pulls a blanket across both deckchairs without asking. "I’ve never brought a caller up here," she says. "You stopped being a caller a while ago."',
          choices: [
            { text: 'Stay until the sun is properly up.', delta: 5, reply: 'You watch the windows light one at a time. She names the people behind three of them. She’s probably making it up.' },
            { text: 'Ask what you are, if not a caller.', delta: 4, reply: '"The person I save the good records for." She looks at the aerial instead of you when she says it.' },
          ],
        },
      ],
    },
  },
  mateo: {
    afterDate: 'Your bowl came out of the kiln this morning. It’s lopsided and I’ve put it on the good shelf.',
    afterSecond: 'My forearms are wrecked and I can’t stop smiling. You climb like you argue: stubborn, then suddenly graceful.',
    keepsake: { scene: 'summit', caption: 'The top of the route, from the ledge. Your chalk print is still on the last hold.' },
    date: {
      title: 'Saturday at the crag',
      scenes: [
        {
          text: 'Mateo ties you in and checks the knot twice. The rock is warm already. "I’ve got you," he says, taking up the slack. "Take the left line if you want easy. The right one is more fun."',
          choices: [
            { text: 'Take the right one.', delta: 5, reply: 'You fall twice. He catches you twice, and the second time he’s laughing. "That’s the route. You’re doing it."' },
            { text: 'Take the left and enjoy the view.', delta: 3, reply: 'You top out fast. He whistles. "Efficient. I’d have shown off and regretted it."' },
          ],
        },
        {
          text: 'At the top there’s a ledge wide enough for two. He unwraps sandwiches from a tea towel and passes you a cup he made, slightly crooked. "I only bring the crooked ones up here. They’ve earned it."',
          choices: [
            { text: 'Ask to keep the cup.', delta: 5, reply: 'He turns it over. Your initial is already scratched into the base. "I was hoping you’d ask."' },
            { text: 'Tell him this is your favourite Saturday in a long time.', delta: 4, reply: 'He goes quiet, then bumps your shoulder with his. "Mine too. Don’t tell the kiln."' },
          ],
        },
      ],
    },
  },
  wren: {
    afterDate: 'The heron was back on transect four today. I told it about you. It was unmoved, but I wasn’t.',
    afterSecond: 'I pressed the orchid photo into my field book next to the date. That page is yours now.',
    keepsake: { scene: 'meadow', caption: 'The marsh orchid, exactly where you spotted it. I’ve marked it on the map with your initial.' },
    date: {
      title: 'The meadow nobody surveys',
      scenes: [
        {
          text: 'Wren leads you through a gap in a hedge to a wet meadow that isn’t on her survey sheet. "This one’s not for work," she says. "There’s an orchid here I’ve looked for three summers. Help me look?"',
          choices: [
            { text: 'Get down in the grass and look properly.', delta: 5, reply: 'Twenty minutes later your knees are soaked and you’re pointing. She makes a sound you’ve never heard her make.' },
            { text: 'Ask her how to tell it from the others.', delta: 4, reply: 'She shows you the spotted leaf with one finger. "Now you’ll see them everywhere. Sorry. That’s permanent."' },
          ],
        },
        {
          text: 'She doesn’t pick it. She photographs it, then sits back on her heels. "I didn’t write down the grid reference," she says. "I think I want this one to be findable only by us."',
          choices: [
            { text: 'Promise to come back next summer.', delta: 5, reply: '"Same week," she says, and writes it in the back of her notebook where the private pages are.' },
            { text: 'Say nothing and sit down next to her.', delta: 4, reply: 'A lark goes up. Neither of you identifies it out loud, which for her is a declaration.' },
          ],
        },
      ],
    },
  },
  dax: {
    afterDate: 'I patched the lighthouse level after your run. The bug you found is now a feature with your name in the credits.',
    afterSecond: 'I shipped the build at 4am. The keeper has a line now that only shows up if you wait. You’ll know it.',
    keepsake: { scene: 'desk', caption: 'My desk the night we finished the ending. The sticky note is the line you wrote.' },
    date: {
      title: 'Writing the ending',
      scenes: [
        {
          text: 'Dax turns the second monitor toward you. The lighthouse game has everything except a last scene. "I’ve rewritten it nine times," he says. "You’ve played it more than anyone. How does the keeper’s story end?"',
          choices: [
            { text: 'The keeper leaves the light on and goes.', delta: 5, reply: 'He types it in, plays it, and sits very still. "That’s it. That was it the whole time."' },
            { text: 'The keeper stays, but isn’t alone any more.', delta: 5, reply: '"You’re putting a second character in my one-character game." He’s already drawing them.' },
          ],
        },
        {
          text: 'It’s late. The build is compiling and the room is lit by the progress bar. Dax spins his chair to face you. "I don’t show people unfinished things. You’ve seen every broken version of this."',
          choices: [
            { text: 'Tell him the broken versions were your favourite.', delta: 5, reply: 'He laughs, then doesn’t. "Then I’m keeping one bug in. Just for you to find."' },
            { text: 'Ask what he’ll make next.', delta: 4, reply: '"Something with two players." He says it to the progress bar, which reaches a hundred.' },
          ],
        },
      ],
    },
  },
  priya: {
    afterDate: 'Gerald is still pointed where you left him. I haven’t had the heart to move the telescope.',
    afterSecond: 'The tart is on the menu from Friday. It has your name on the card. Spelled right, I checked.',
    keepsake: { scene: 'oven', caption: 'First tray of the tart we invented, 5:10am. The burnt one in the corner is mine, I got distracted.' },
    date: {
      title: 'The kitchen before opening',
      scenes: [
        {
          text: 'Priya lets you in the back door at half four. The kitchen is warm and smells of butter. She ties an apron on you. "I need a new tart for the menu and I’m out of ideas. What did you love eating as a kid?"',
          choices: [
            { text: 'Tell her, in far too much detail.', delta: 5, reply: 'She’s already zesting something. "Keep talking. I’m baking the story, not the recipe."' },
            { text: 'Ask what she loved first.', delta: 4, reply: '"My grandmother’s burnt sugar. I’ve been chasing it for ten years." She hands you a whisk. "Help me chase."' },
          ],
        },
        {
          text: 'The first tray comes out as the sky goes pale. She breaks one tart in half and gives you the bigger piece. Through the skylight, one planet is still out. "That’s Venus," she says. "It stays for the people who got up."',
          choices: [
            { text: 'Tell her it’s the best thing you’ve eaten.', delta: 4, reply: 'She tastes hers, frowns, then grins. "It needs salt. And you, apparently."' },
            { text: 'Name the tart together.', delta: 5, reply: 'You argue for five minutes and settle on something ridiculous. She writes it on the board in her best handwriting.' },
          ],
        },
      ],
    },
  },
  soren: {
    afterDate: 'The crew asked who was in the wheelhouse last night. I said a friend. They didn’t believe the word.',
    afterSecond: 'I rowed back alone and the boat felt too light. I’ve left your oar where you put it.',
    keepsake: { scene: 'harbor', caption: 'The cove from the rowing boat. Nobody else has this photograph.' },
    date: {
      title: 'The day off',
      scenes: [
        {
          text: 'On his one free day Søren doesn’t take the ferry. He walks you down to a rowing boat with peeling blue paint. "My father’s," he says. "It goes one place the ferry can’t. Do you want an oar?"',
          choices: [
            { text: 'Take an oar and row badly.', delta: 5, reply: 'You go in a slow circle. He corrects it with one stroke and the smallest smile. "Good. Again."' },
            { text: 'Sit in the bow and let him row.', delta: 3, reply: 'He rows like other people breathe. You watch the harbour get small and he watches you watch it.' },
          ],
        },
        {
          text: 'The cove has no path down to it. He ships the oars and lets the boat drift. "I came here every week when my father was ill," he says. "I haven’t brought anyone. I wanted to see if it was still mine with someone in it."',
          choices: [
            { text: 'Ask him if it is.', delta: 5, reply: 'He looks at the water for a long time. "It’s better." For him that’s a speech.' },
            { text: 'Tell him you’ll keep it secret.', delta: 4, reply: '"I know. That’s why you’re in the boat."' },
          ],
        },
      ],
    },
  },
};

Object.assign(MORE, CLASSICS.MORE);
