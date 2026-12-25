// Run with: node --test tests/
import { test } from 'node:test';
import assert from 'node:assert/strict';
import '../mtg-decks-for-youtube/parser.js';

const M = n => `https://moxfield.com/decks/AAAAAAAAAAAAAAAAAAAA${n}`;
const labels = text => MtgDeckParser.parse(text).map(d => [d.player, d.deck]);

const cases = {
  'name before link': [`Decklists\nDallas: ${M(1)}\nGary: ${M(2)}`, [['', 'Dallas'], ['', 'Gary']]],
  "possessive on the line above": [`Deck Lists:\n\nHigher’s Kinnan:\nhttps://www.archidekt.com/decks/6541122/x\n\nEllie's Millicent\nhttps://archidekt.com/decks/2/y`, [['Higher', 'Kinnan'], ['Ellie', 'Millicent']]],
  'quoted deck name': [`Arin's "Narset Masterpieces" deck list:\n${M(1)}`, [['Arin', 'Narset Masterpieces']]],
  'possessive with Decklist': [`Kibler’s Agatha of the Vile Cauldron Decklist:\n${M(1)} `, [['Kibler', 'Agatha of the Vile Cauldron']]],
  'dashes': [`Zeb - Lucia - ${M(1)}\n\nMIke - Kinnan - ${M(2)}`, [['Zeb', 'Lucia'], ['MIke', 'Kinnan']]],
  'parentheses': [`Mia (Ramos, Dragon Engine):\n${M(1)}`, [['Mia', 'Ramos, Dragon Engine']]],
  'name above a Deck: line': [`*⭐Our Players⭐*\n\nZMain\nDeck: ${M(1)}\n\nVeggie\nDeck: ${M(2)}`, [['', 'ZMain'], ['', 'Veggie']]],
  'player and deck on two lines': [`NeonMushroom's Deck\nGrixis Froculus \n\n${M(1)}\n\nMax's Deck\nBroodscale Combo \n\n${M(2)}`, [['NeonMushroom', 'Grixis Froculus'], ['Max', 'Broodscale Combo']]],
  'blank line between': [`Dr.Teeth\n\n${M(1)}\n\n\nTerrageddon\n\n${M(2)}`, [['', 'Dr.Teeth'], ['', 'Terrageddon']]],
  'prose is not a label': [`And it's one of my favorite decks!\n\nDecklist: ${M(1)}`, [['', '']]],
  'long prose above is not a label': [`Thank you again Foster for coming on the podcast! Here is his list, Kinnan Flips\n\n${M(1)}`, [['', '']]],
  'played by': [`Kinnan played by Zeb: ${M(1)}`, [['Zeb', 'Kinnan']]],
  'text after link': [`${M(1)} - Bob's Atraxa`, [['Bob', 'Atraxa']]],
  'two on one line': [`Bob: ${M(1)} | Ann: ${M(2)}`, [['', 'Bob'], ['', 'Ann']]],
  'card names are not players': [`Urza's Tron: ${M(1)}`, [['', "Urza's Tron"]]],
  'apostrophe inside the commander': [`Rachel (Nashi, Moon Sage’s Scion):\n${M(1)}\nZeb - Atraxa, Praetors' Voice - ${M(2)}\nAtraxa, Praetors' Voice: ${M(3)}`, [['Rachel', 'Nashi, Moon Sage’s Scion'], ['Zeb', "Atraxa, Praetors' Voice"], ['', "Atraxa, Praetors' Voice"]]],
  'names ending in s': [`James' Krenko: ${M(1)}`, [['James', 'Krenko']]],
  'slug when there is no label': [`Decklists:\nhttps://archidekt.com/decks/5/mono_red_burn`, [['', 'Mono Red Burn']]],
  'Commander at Home: Mana Pool lists': ['Decks: \n\nWort: https://manapool.com/lists/bfc653ee-690b-489e-a2ba-355504e8d7ff?ref=cah\n\nJorn: https://manapool.com/lists/6200eb30-37ba-4389-b535-48554990e655?ref=cah', [['', 'Wort'], ['', 'Jorn']]],
  'Shuffle Up & Play: bare links with a shared prefix': ['Shop at https://www.manapool.com/tcc\n►Decklists\n\nhttps://archidekt.com/decks/22418601/sup_kydele_chosen_of_kruphix\nhttps://archidekt.com/decks/22418610/sup_jorn_god_of_winter\nhttps://archidekt.com/decks/22418619/sup_shorikai_genesis_engine\n\n►Are you looking to play?', [['', 'Kydele Chosen Of Kruphix'], ['', 'Jorn God Of Winter'], ['', 'Shorikai Genesis Engine']]],
  'Skill Check: commander names above links': ['Deck lists-\n\nIan Malcolm, Chaotician: \nhttps://www.archidekt.com/decks/8201536/ian_malcolm_x\n\nOloro, Ageless Ascetic\nhttps://www.archidekt.com/decks/8362698/old_timers_oloro', [['', 'Ian Malcolm, Chaotician'], ['', 'Oloro, Ageless Ascetic']]],
  'decks.win: title above a wordy link line': ['Boros Artifacts · 1st of 63 at Pauper Challenge 32\nFull list and every card: https://decks.win/l/bdarrmvs', [['', 'Boros Artifacts · 1st of 63 at Pauper Challenge 32']]],
  'duplicates and non-deck links': [`https://moxfield.com/ https://moxfield.com/users/Bob https://moxfield.com/decks/public\nBob: ${M(1)}\nBob: ${M(1)}/primer`, [['', 'Bob']]],
  'no links': ['Just a video', []],
};
for (const [name, [text, want]] of Object.entries(cases))
  test(name, () => assert.deepEqual(labels(text), want));

test('more deck sites', () => {
  const uuid = 'c6b91ee6-1656-4942-b76f-8c852d530ee4';
  const got = MtgDeckParser.parse([
    'https://deckstats.net/decks/800917-Marchesa-the-Black-Rose-EDH', 'https://deckstats.net/decks/38880/800917-marchesa/en', 'https://deckstats.net/decks/popular/',
    'https://manabox.app/decks/OaRZQaeCQmu-gm2KUqzJIg', 'https://www.mtgtop8.com/event?e=1234&d=700000&f=PAU', 'https://decks.win/l/bdarrmvs',
    'https://infinite.tcgplayer.com/magic-the-gathering/deck/Jace-Multiverse-Architech/554595/', `https://scryfall.com/@april/decks/${uuid}?as=visual&with=usd`,
    'https://scryfall.com/card/eld/303/x', 'https://www.mtgo.com/decklist/pauper-challenge-32-2026-12-20', 'https://edhrec.com/commanders/x',
  ].join('\n'));
  assert.deepEqual(got.map(d => [d.site, d.id]), [
    ['deckstats', '800917'], ['deckstats', '38880/800917'], ['manabox', 'OaRZQaeCQmu-gm2KUqzJIg'], ['mtgtop8', '700000'], ['deckswin', 'l/bdarrmvs'],
    ['tcgplayer', '554595'], ['scryfall', uuid], ['mtgo', 'pauper-challenge-32-2026-12-20']]);
});

test('sites and ids', () => {
  const got = MtgDeckParser.parse(`a (${M(1)}).\nmoxfield.com/decks/BBBBBBBBBBBBBBBB\nhttps://www.mtggoldfish.com/deck/7830830#paper\nhttp://tappedout.net/mtg-decks/lavinia-x/`);
  assert.deepEqual(got.map(d => [d.site, d.id, d.view]), [
    ['moxfield', 'AAAAAAAAAAAAAAAAAAAA1', 'embed'], ['moxfield', 'BBBBBBBBBBBBBBBB', 'embed'],
    ['mtggoldfish', 'deck/7830830', 'api'], ['tappedout', 'lavinia-x', 'api']]);
  assert.equal(got[1].url, 'https://moxfield.com/decks/BBBBBBBBBBBBBBBB');
});
