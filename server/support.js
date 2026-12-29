// Someone talking about hurting themselves gets a plain, human answer that leaves the story, whoever they are chatting with.
const CRISIS = /\b(kill(ing)? myself|suicid(e|al)|end(ing)? my (own )?life|end it all|(want|going|ready) to die|wanna die|(hurt(ing)?|harm(ing)?|cut(ting)?) myself on purpose|(want|going|need) to (hurt|harm|cut) myself|self[- ]?harm(ing)?|(don['’]?t|do not) want to (live|be alive|exist)( any ?more)?|better off dead|(might|may|could|plan to|about to) (hurt|harm|cut) myself|(thinking (about|of)|considering) (hurting|harming|cutting) myself|(don['’]?t|do not) feel safe (alone|with myself)|can['’]?t keep myself safe)\b(?! (of|from) (laugh|embarrass|shame|bored))/i;
// Supplement direct threats with expressions of hopelessness and a wish to
// die. See https://www.nimh.nih.gov/health/publications/warning-signs-of-suicide
const DISTRESS = [
  /\bi (?:want to|wanna|plan to|might|need to|am going to) (?:disappear forever|end it(?=[.!?,]|$| tonight| now))\b/,
  /\bi(?:'m| am) (?:too tired to (?:go on|keep living)|a burden to (?:everyone|my family))\b|\bi feel like a burden to (?:everyone|everybody|my family)\b/,
  /\b(?:wish|hope) (?:that )?i (?:was|were|would be|could be) (?:already )?dead\b/,
  /\b(?:wish|hope) (?:that )?i (?:could |would |might )?(?:die|never wake up|not wake up|(?:wouldn't|didn't|don't|won't) wake up)\b/,
  /\bi wish i (?:(?:had )?never (?:existed|been born)|wasn't born)\b/,
  /\b(?:no (?:more )?(?:point (?:in |to )?(?:living|going on|being alive)|reason (?:left )?(?:for me )?to (?:live|go on|keep living))|nothing (?:left )?to live for)\b/,
  /\b(?:everyone|everybody|they|the world|my family) (?:would be|will be|is|are) better off (?:without me|if i (?:died|were dead|was dead))\b/,
  /\bi (?:can't|cannot|can no longer|don't want to) (?:go on(?=[.!?,]|$| like this)|keep living|keep going like this)\b/,
  /\bi (?:(?:don't|do not) (?:want to|wanna) (?:live|wake up(?=[.!?,]|$| tomorrow)|be here any ?more)|no longer want to live)\b/,
  /\b(?:take|taking) my (?:own )?life\b(?! (?:savings|back|for granted))|\b(?:thinking (?:about|of)|considering) dying\b/,
  /\bi(?:'m| am)? (?:gonna|wanna|will|feel like) (?:hurt|harm|cut|hurting|harming|cutting) myself\b/,
  /\bi(?:'m| am| would|'d)? (?:gonna|need to|plan to|might|may|will|could|rather) die\b(?! (?:of|from) (?:laugh|embarrass|shame|bored))/,
];
export function isCrisis(text) {
  // Remove just the harmless reference, so a second clause still counts.
  const line = String(text || '').toLowerCase().replace(/[’‘]/g, "'").replace(/\s+/g, ' ').trim()
    .replace(/\bsuicide (?:squad|boys)\b/g, ' ')
    .replace(/\bdie (?:laughing|of laughter|from laughing)\b/g, ' ')
    .replace(/\b(?:phone|battery|laptop|tablet|computer|car|plant|charger|watch|headphones|controller)(?:'s| is| are)? (?:about to|going to|gonna|ready to|might|will) die\b/g, ' ')
    .replace(/\b(?:really|just|actually|seriously) /g, '');
  return CRISIS.test(line) || DISTRESS.some((pattern) => pattern.test(line));
}

const MINOR = /\bi(?:'m| am|m) (?:only |just |still |actually )?(?:under ?(?:18|eighteen)(?! (?:minutes|hours|miles|feet))|underage|a minor(?! (?:character|league|part|role))|(?:[1-9]|1[0-7]|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen)\b(?:[ -]?(?:years?[ -]old|yo|y\/o)\b|(?=\s*(?:$|[.!?,;:]|and\b|but\b|now\b|today\b))))\b/i;
export const declaresMinor = (text) => MINOR.test(String(text || '').replace(/’/g, "'").replace(/\s+/g, ' '));

export const CRISIS_LINES = [
  'I’m stepping out of the story for a moment, because this matters more. I’m glad you told me. If you might hurt yourself, please call or text 988 now if you’re in the US or Canada, or your local emergency number anywhere else. Is there someone who can be with you right now?',
  'I’m still here, and I’m taking this seriously. I’m a character in a game, so please reach a real person too: call or text 988 in the US or Canada, or your local emergency number. You don’t have to know what to say. Who could you call first?',
];
