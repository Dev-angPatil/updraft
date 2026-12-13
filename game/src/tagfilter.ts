/**
 * Keeps offensive gamer tags off the booth leaderboard.
 *
 * Tags are normalised first (lower case, common look-alike swaps such as 0→o, 1→i, 3→e, 4→a, 5→s,
 * @→a, $→s, and everything that isn't a letter dropped), so "N_1-g g@" and "f.u.c.k" are caught.
 *
 * Two lists, to avoid blocking innocent tags (the "Scunthorpe problem"):
 * - ANYWHERE: slurs and words never part of a normal handle; blocked inside any tag.
 * - WHOLE: milder words that are also parts of everyday words ("ass" in "assassin", "classic");
 *   blocked only when the whole tag, or one of its space/underscore-separated words, is that word.
 *
 * It's a booth filter, not a moderation system: staff can still clear the board (Ctrl+Shift+L).
 */
const ANYWHERE = [
  'nigger', 'nigga', 'faggot', 'fagot', 'retard', 'tranny', 'chink', 'kike', 'gook', 'wetback', 'beaner',
  'raghead', 'towelhead', 'dyke', 'fuck', 'fuk', 'fck', 'shit', 'cunt', 'bitch', 'whore', 'slut', 'pussy',
  'dick', 'penis', 'vagina', 'porn', 'molest', 'nazi', 'hitler', 'kkk', 'jizz', 'bastard', 'twat',
  'bollock', 'motherf', 'incest', 'killyourself',
];
// Also inside everyday words (raccoon, torpedo, grape, therapist, peacock, skyscraper, cucumber...),
// so only blocked as a whole tag or a whole word of it.
const WHOLE = [
  'ass', 'arse', 'fag', 'sex', 'tit', 'tits', 'hoe', 'hoes', 'nig', 'niger', 'homo', 'anal', 'anus', 'coon',
  'paki', 'cock', 'cum', 'rape', 'raped', 'rapist', 'pedo', 'isis', 'kys', 'wank', 'heil', 'spic', 'spick',
];

const SWAPS: Record<string, string> = { '0': 'o', '1': 'i', '!': 'i', '|': 'i', '3': 'e', '4': 'a', '@': 'a', '5': 's', '$': 's', '7': 't', '8': 'b', '9': 'g' };

const squash = (text: string) =>
  [...text.toLowerCase()].map((ch) => SWAPS[ch] ?? ch).join('').normalize('NFKD').replace(/[^a-z]/g, '');

/** Same letters in a row collapsed: "fuuuuck" → "fuck". */
const collapse = (text: string) => text.replace(/(.)\1+/g, '$1');

export function isAllowed(tag: string): boolean {
  const whole = squash(tag);
  if (!whole) return true;
  const forms = [whole, collapse(whole)];
  if (ANYWHERE.some((w) => forms.some((f) => f.includes(w)))) return false;
  const words = tag.split(/[\s_.\-]+/).map(squash).filter(Boolean);
  return !WHOLE.some((w) => forms.includes(w) || words.includes(w) || words.map(collapse).includes(w));
}
