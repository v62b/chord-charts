// Song tags. The player's own list, with speed and language filled in from the chart until the player says otherwise.
import { state } from './store.js';

export const SPEED = ['Fast', 'Medium', 'Slow'], LANGUAGE = ['Spanish', 'Bilingual', 'Other language'];
export const IDEAS = ['Hymn', 'Christmas', 'Easter', 'Communion', 'Opener', 'Response', 'Learning', 'Youth', 'Acoustic'];
const groupOf = t => [SPEED, LANGUAGE].find(g => g.includes(t));

const ES = new Set('que de la el en tu mi los las es por con para eres esta estas te su del una un se lo al yo como mas todo toda siempre dios senor santo gloria amor vida corazon cristo nombre'.split(' '));
const EN = new Set('the you and of to my is your i for me we are be all with that his he our am will was have on it this from love god lord'.split(' '));
// Portuguese and French share small words with Spanish, so they're told apart by their own.
const PT = new Set('je mon ma toi est et pour nous vous les dans avec seigneur dieu nao voce meu minha teu tua seu sua eu uma com em os ele senhor deus sao'.split(' '));
const SUNG = new Set('oh ooh ah whoa woah yeah hey la na hallelujah alleluia aleluya amen'.split(' '));
const known = new WeakMap();   // counting words is slow for a big library, and lines only change by being replaced
function languageOf(s) {
  if (known.has(s.lines)) return known.get(s.lines);
  let es = 0, en = 0, pt = 0, all = 0;
  for (const l of s.lines) if (l.type === 'lyric') for (const w of l.text.replace(/\s+-\s+/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().match(/\p{L}+/gu) || []) { if (SUNG.has(w)) continue; all++; if (PT.has(w)) pt++; if (ES.has(w)) es++; if (EN.has(w)) en++; }
  const other = all >= 25 && en < all * 0.08 && (es < all * 0.08 || pt > es * 0.5);
  const tag = other ? 'Other language' : es < 8 ? null : en < es * 0.2 ? 'Spanish' : es >= en * 0.2 ? 'Bilingual' : null;
  known.set(s.lines, tag); return tag;
}
function speedOf(s) { const bpm = parseFloat(s.tempo); return !(bpm > 20 && bpm < 400) ? null : bpm >= 115 ? 'Fast' : bpm >= 80 ? 'Medium' : 'Slow'; }

const automatic = s => [speedOf(s), languageOf(s)].filter(t => t && !s.notTags?.includes(t) && !s.tags?.some(o => groupOf(o) === groupOf(t)));
// In the order of the player's list. Tags no longer on the list don't show.
export const tagsOf = s => { const has = [...(s.tags || []), ...automatic(s)]; return state.settings.tags.filter(t => has.includes(t)); };

export function toggleTag(s, t) {
  const on = tagsOf(s).includes(t), group = groupOf(t);
  s.tags = (s.tags || []).filter(o => o !== t && (on || !group || groupOf(o) !== group));   // a song has one speed
  s.notTags = (s.notTags || []).filter(o => o !== t);
  if (!on) s.tags.push(t); else if (automatic(s).includes(t)) s.notTags.push(t);
}
// Fast and Medium together mean either one. Anything else has to match as well.
export function hasTags(s, picked) {
  if (!picked.size) return true;
  const mine = tagsOf(s);
  return [...picked].every(t => { const g = groupOf(t); return g ? g.some(o => picked.has(o) && mine.includes(o)) : mine.includes(t); });
}
