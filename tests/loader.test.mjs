import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../mtg-decks-for-youtube/background.js';

const { parseManaPool, parseText, parsePageText, parseDeckstats, parseManaBox, parseMtgTop8, parseTcgplayer, parseScryfall, arrange } = MtgDeckLoader;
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

test('Commander and Deck headings (decks.win)', () => {
  assert.deepEqual(list(parseText('Commander\n1 Tasigur, the Golden Fang\n\nDeck\n1 Chrome Mox\n\nSideboard\n2 Duress\n', '')),
    [[1, 'Tasigur, the Golden Fang', 'Commander'], [1, 'Chrome Mox', null], [2, 'Duress', 'Sideboard']]);
});
test('MTGTop8: a tiny sideboard next to 99 cards is the commander', () => {
  assert.equal(parseMtgTop8('99 Island\nSideboard\n1 Talrand, Sky Summoner').cards[1].group, 'Commander');
  assert.equal(parseMtgTop8('60 Island\nSideboard\n1 Duress').cards[1].group, 'Sideboard');
});
test('Deckstats page', () => {
  const props = { deck: { name: 'M' }, entries: [{ zone: 'commander', amount: 1, name: 'Marchesa', is_commander: true }, { zone: 'main', amount: 9, name: 'Island' }, { zone: 'sideboard', amount: 1, name: 'Duress' }, { zone: 'maybeboard', amount: 1, name: 'Shock' }] };
  assert.deepEqual(list(parseDeckstats(`<script data-page="app" type="application/json">${JSON.stringify({ props })}</script>`)), [[1, 'Marchesa', 'Commander'], [9, 'Island', null], [1, 'Duress', 'Sideboard']]);
});
test('ManaBox page', () => {
  const c = (n, q, b) => `&quot;name&quot;:[0,&quot;${n}&quot;],&quot;quantity&quot;:[0,${q}],&quot;boardCategory&quot;:[0,${b}]`;
  assert.deepEqual(list(parseManaBox('<title>D</title>' + c('Sisay', 1, 0) + c('Urza&#39;s Saga', 2, 3) + c('Duress', 3, 4) + c('Shock', 1, 5))), [[1, 'Sisay', 'Commander'], [2, "Urza's Saga", null], [3, 'Duress', 'Sideboard']]);
});
test('TCGplayer and Scryfall data', () => {
  assert.deepEqual(list(parseTcgplayer({ deck: { subDecks: { commandzone: [{ cardID: 1, quantity: 1 }], maindeck: [{ cardID: 2, quantity: 4 }] } }, cards: { 1: { name: 'Zinnia' }, 2: { name: 'Opt' } } })), [[1, 'Zinnia', 'Commander'], [4, 'Opt', null]]);
  const e = (name, count = 1) => [{ found: true, count, card_digest: { name } }];
  assert.deepEqual(list(parseScryfall({ name: 'K', entries: { commanders: e('Kenrith'), nonlands: e('Opt'), lands: e('Island', 5), maybeboard: e('Shock'), outside: [{ found: false, count: 1 }] } })).map(c => c.slice(0, 2)), [[1, 'Kenrith'], [1, 'Opt'], [5, 'Island']]);
});

const page = (text, cube) => list(parsePageText(text, cube));
test('page reader: rows, table cells, split lines, headings', () => {
  assert.deepEqual(page('Commander (1)\n1 Krenko, Mob Boss\nCreatures (2)\n4x Goblin Guide $3.20\n4\tLightning Bolt\t$1.00\nLands\n20\nMountain\nSideboard (3)\n2 Pyroblast (ICE) 212\nMaybeboard\n1 Shock'), [
    [1, 'Krenko, Mob Boss', 'Commander'], [4, 'Goblin Guide', null], [4, 'Lightning Bolt', null], [20, 'Mountain', null], [2, 'Pyroblast', 'Sideboard']]);
});
test('page reader: AetherHub headings', () => {
  assert.deepEqual(page('Main 60 cards (22 distinct)\nInstant, Sorcery, Enchantment, Artifact (28)\n2 Unsummon\t\t$0.27\nPlaneswalker (3)\n1 Chandra, Flameshaper\t\t$0.96\nLand (25)\n2 Island\nSide 15 cards (11 distinct)\n2 Tishana\'s Tidebinder\n2 Negate\t\t$0.36'), [
    [2, 'Unsummon', null], [1, 'Chandra, Flameshaper', null], [2, 'Island', null], [2, "Tishana's Tidebinder", 'Sideboard'], [2, 'Negate', 'Sideboard']]);
});
test('page reader: cube lists have names only', () => assert.deepEqual(page('Opt\nShock', true), [[1, 'Opt', null], [1, 'Shock', null]]));
test('page reader: no quantities, no cards', () => assert.deepEqual(page('Opt\nShock'), []));
test('pasted list: blank lines between types, Arena set codes', () => {
  assert.deepEqual(list(parseText('Creatures\n4 Goblin Guide (ZEN) 126\n\nInstants\n4 Lightning Bolt\n\nLands\n20 Mountain', '')).map(c => [c[1], c[2]]), [['Goblin Guide', null], ['Lightning Bolt', null], ['Mountain', null]]);
  assert.deepEqual(list(parseText('Commander\n1 Krenko\n\n99 Mountain', '')).map(c => c[2]), ['Commander', null]);
});

test('unreadable Mana Pool page gives a clear error', () => {
  assert.throws(() => parseManaPool('<html></html>'), /Couldn't read/);
});
