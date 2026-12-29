// Someone talking about hurting themselves gets a plain, human answer that leaves the story, whoever they are chatting with.
const CRISIS = /\b(kill(ing)? myself|suicid(e|al)|end(ing)? my (own )?life|end it all|(want|going|ready) to die|wanna die|(hurt(ing)?|harm(ing)?|cut(ting)?) myself on purpose|(want|going|need) to (hurt|harm|cut) myself|self[- ]?harm(ing)?|(don['’]?t|do not) want to (live|be alive|exist)( any ?more)?|better off dead|(might|may|could|plan to|about to) (hurt|harm|cut) myself|(thinking (about|of)|considering) (hurting|harming|cutting) myself|(don['’]?t|do not) feel safe (alone|with myself)|can['’]?t keep myself safe)\b(?! (of|from) (laugh|embarrass|shame|bored))/i;
export const isCrisis = (text) => CRISIS.test(text || '');
export const CRISIS_LINES = [
  'I’m stepping out of the story for a moment, because this matters more. I’m glad you told me. If you might hurt yourself, please call or text 988 now if you’re in the US or Canada, or your local emergency number anywhere else. Is there someone who can be with you right now?',
  'I’m still here, and I’m taking this seriously. I’m a character in a game, so please reach a real person too: call or text 988 in the US or Canada, or your local emergency number. You don’t have to know what to say. Who could you call first?',
];
