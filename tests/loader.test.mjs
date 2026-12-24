import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../mtg-decks-for-youtube/background.js';

const { parseManaPool, parseText, arrange } = MtgDeckLoader;
const card = (id, name, types, { main = 1, side = 0, cmd = false, cmc = 1 } = {}) =>
  `{id:${id},card_id:"c",quantity:1,quantity_main:${main},quantity_sideboard:${side},is_commander:${cmd},is_companion:null,` +
  `card:{name:${JSON.stringify(name)},flavorName:null,scryfallId:"9bcc3bab-46f8-4ed2-abdb-7a117ad07d03",` +
  `types:${JSON.stringify(types)},supertypes:[],manaValue:"${cmc}",set:{name:"Zendikar"}}}`;

test('Mana Pool page', () => {
  const html = 'x data:{deck:{id:"e8",name:"My \\"Deck\\"",cards:[' + [
    card(1, 'Forest', ['Land'], { main: 16, cmc: 0 }),
    card(2, 'Dryad Arbor', ['Land', 'Creature'], { cmc: 0 }),
    card(3, 'Wort, the Raidmother', ['Creature'], { cmd: true, cmc: 6 }),
    card(4, 'Pyroblast', ['Instant'], { main: 2, side: 1 }),
  ].join() + ']';
  const deck = arrange(parseManaPool(html));
  assert.equal(deck.name, 'My "Deck"');
  assert.deepEqual(deck.groups.map(g => [g.name, g.cards.map(c => `${c.qty} ${c.realName}`)]), [
    ['Commander', ['1 Wort, the Raidmother']],
    ['Instants', ['2 Pyroblast']],
    ['Lands', ['1 Dryad Arbor', '16 Forest']],
    ['Sideboard', ['1 Pyroblast']],
  ]);
});

const list = deck => deck.cards.map(c => [c.qty, c.name, c.group]);
test('MTGGoldfish text: blank line starts the sideboard', () => {
  const deck = parseText('4 Arbor Elf\r\n14 Forest\r\n\r\n3 Breath Weapon\r\n', '<title>Naya Ramp by TheM_A_D: 5-0, Pauper League | MTGGoldfish</title>');
  assert.equal(deck.name, 'Naya Ramp by TheM_A_D: 5-0, Pauper League');
  assert.deepEqual(list(deck), [[4, 'Arbor Elf', null], [14, 'Forest', null], [3, 'Breath Weapon', 'Sideboard']]);
});
test('TappedOut text: commander comes from the page', () => {
  const deck = parseText('1 Azor, the Lawbringer\n1 Urza&x\n1 Lavinia, Azorius Renegade\n\n\n',
    '<title>Lavinia Sphinxes (Commander / EDH MTG Deck)</title><h3>Commander (1)</h3><div><a data-name="Lavinia, Azorius Renegade">x</a></div><h3>Instant (14)</h3><a data-name="Azor, the Lawbringer">');
  assert.equal(deck.name, 'Lavinia Sphinxes');
  assert.deepEqual(list(deck).map(c => c[2]), [null, null, 'Commander']);
});
test('headings, maybeboard skipped', () => {
  assert.deepEqual(list(parseText('Commander\n1 Opt\n\nMaybeboard:\n1 Shock\n\nSideboard:\n2x Duress', '')), [[1, 'Opt', 'Commander'], [2, 'Duress', 'Sideboard']]);
});

test('unreadable Mana Pool page gives a clear error', () => {
  assert.throws(() => parseManaPool('<html></html>'), /Couldn't read/);
});
