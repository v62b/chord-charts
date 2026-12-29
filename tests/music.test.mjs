import assert from 'assert';
import { transpose as t, numberBar, toNumber, parseChord, guessKey, stepKey, MAJOR_KEYS, sameKey, pretty } from '../music.js';
import { parseText } from '../parse.js';
const row = (s, a, b) => s.split(' ').map(c => t(c, a, b)).join(' ');
assert.equal(row('G D/F# Em C Am7 Bm F D7sus4 G/B', 'G', 'A'), 'A E/G# F#m D Bm7 C#m G E7sus4 A/C#');
assert.equal(row('G D/F# Em C F', 'G', 'Ab'), 'Ab Eb/G Fm Db Gb');
assert.equal(row('Eb Bb/D Cm Ab Bbsus4', 'Eb', 'D'), 'D A/C# Bm G Asus4');
assert.equal(row('C G/B Am D7/F# F', 'C', 'F#'), 'F# C#/E# D#m G#7/C B');
assert.equal(row('Em D C B7 Am', 'Em', 'Gm'), 'Gm F Eb D7 Cm');
assert.equal(row('/B (C) Gmaj7(add13)', 'G', 'D'), '/F# (G) Dmaj7(add13)');
assert.equal(numberBar('G').map(b => b.num + b.chord).join(' '), '1G 2Am 3Bm 4C 5D 6Em 7F#° b7F');
assert.equal(numberBar('Em').map(b => b.num + b.chord).join(' '), '1Em 2F#° b3G 4Am 5Bm b6C b7D 5B');
const n = (c, k) => { const x = toNumber(c, k); return x.num + x.qual + (x.bass ? '/' + x.bass : ''); };
assert.equal(['G', 'D/F#', 'Em7', 'F', 'A7/C#'].map(c => n(c, 'G')).join(' '), '1 5/7 6m7 b7 27/#4');
for (const a of MAJOR_KEYS) for (const b of MAJOR_KEYS) for (const c of ['C', 'F#m7', 'Bb/D', 'Ebmaj7', 'Asus4', 'E/G#']) {
  assert.equal(n(t(c, a, b), b), n(c, a), `${c} ${a}->${b}`);   // numbers never change with the key
  const back = parseChord(t(t(c, a, b), b, a)); assert.ok(sameKey(back.root, parseChord(c).root));
}
let k = 'G'; for (let i = 0; i < 12; i++) k = stepKey(k, 1); assert.equal(k, 'G');
for (const bad of ['Be', 'Add', 'Dad', 'God', 'Am I', 'Go', 'Bless', 'Face', 'Edge', 'Bad', 'Fade', 'Cage']) assert.equal(parseChord(bad), null, bad);
for (const ok of ['Gmaj7', 'F#m7b5', 'C2', 'Dsus', 'A7sus4', 'Bb6/9', 'E°', 'C(add9)', 'Cadd9', 'G+', 'B♭', 'Dm7/C', 'Gsus4/D', 'G5', 'Cmaj9', '(G)', 'Edim7', 'EbM7']) assert.ok(parseChord(ok), ok);
assert.equal(guessKey(['G', 'C', 'D', 'Em', 'G']), 'G'); assert.equal(guessKey(['Em', 'C', 'G', 'D', 'Em']), 'Em'); assert.equal(guessKey(['D', 'G', 'A', 'Bm', 'D']), 'D');
const p = parseText('Verse 1\n    G      C\nA mighty fortress\n\nBridge over water\nIntro: G  D/F#  Em (x2)\nC\n[G]Hey [D]you'); 
console.log(p.lines.map(l => l.type + ':' + (l.text ?? l.items?.map(i => i.c || i.t).join(' ') ?? '')).join('\n')); console.log(pretty('Bbm7b5/Eb'), pretty('b7'), pretty('F#°'), pretty('Cadd9'));
console.log('music ok');
