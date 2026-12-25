// YouTube pages can't read deck sites directly, so the fetches happen here.
// Each loader returns { name, cards, leading }: `leading` lists the groups to show
// first (commander etc.); a card without a `group` is grouped by its type.
const LOADERS = {
  archidekt: { id: /^\d+$/, load: loadArchidekt },
  manapool: { id: /^[0-9a-f-]{36}$/i, load: loadManaPool },
  mtggoldfish: { id: /^(?:deck|archetype)\/[\w-]+$/, load: loadGoldfish },
  tappedout: { id: /^[\w-]+$/, load: loadTappedOut },
  deckstats: { id: /^\d+(?:\/\d+)?$/, load: loadDeckstats },
  manabox: { id: /^[\w-]+$/, load: loadManaBox },
  mtgtop8: { id: /^\d+$/, load: loadMtgTop8 },
  deckswin: { id: /^(?:l\/\w+|mtg\/entries\/[0-9a-f-]{36})$/i, load: loadDecksWin },
  tcgplayer: { id: /^\d+$/, load: loadTcgplayer },
  scryfall: { id: /^[0-9a-f-]{36}$/i, load: loadScryfall },
};
// Sites the small window may open, and the ones whose deck can be read from it.
const WINDOW_HOSTS = /^(?:[\w-]+\.)?(?:moxfield\.com|archidekt\.com|manapool\.com|mtggoldfish\.com|tappedout\.net|deckstats\.net|aetherhub\.com|manabox\.app|melee\.gg|mtgtop8\.com|mtgdecks\.net|decks\.win|tcgplayer\.com|scryfall\.com|mtgo\.com|magic\.gg|topdecked\.com|cubecobra\.com|deckbox\.org|edhrec\.com|hareruyamtg\.com)$/i;
const READ_IN_WINDOW = ['mtggoldfish', 'tappedout', 'deckstats'];

if (globalThis.chrome?.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    const answer = job => { job.then(reply, err => reply({ error: err.message })); return true; }; // reply comes later
    if (msg?.type === 'deck') {
      const loader = Object.hasOwn(LOADERS, msg.site) && LOADERS[msg.site];
      if (loader && loader.id.test(msg.id)) return answer(loader.load(msg.id).then(deck => ({ deck: arrange(deck) })));
    }
    if (msg?.type === 'window-open') return answer(openWindow(msg));
    if (msg?.type === 'window-poll') return answer(pollWindow(msg));
    if (msg?.type === 'window-show') return answer(showWindow(msg));
    if (msg?.type === 'window-close') return answer(closeWindow(msg));
    if (msg?.type === 'window-read') return answer(readWindow(msg));
    if (msg?.type === 'paste') return answer(readPaste(msg));
  });
}

// ---------- deck window: minimized while decks load, shown when the user is needed ----------

async function openWindow({ url, tabId, hidden, left, top }) {
  const target = new URL(url);
  if (!WINDOW_HOSTS.test(target.hostname)) throw new Error('Unknown deck site.');
  target.protocol = 'https:';
  if (tabId) {
    try {
      await chrome.tabs.update(tabId, { url: target.href });
      if (!hidden) await showWindow({ tabId, show: true, left, top });
      return { tabId };
    } catch { /* it was closed: open a new one */ }
  }
  const options = { url: target.href, type: 'popup' };
  const size = { width: 520, height: 720 };
  if (hidden) {
    // Asking for a minimized window at creation isn't always honoured, so start it
    // small and unfocused, then minimize it.
    const win = await chrome.windows.create({ ...options, width: 200, height: 150, left: 0, top: 0, focused: false }).catch(() => chrome.windows.create({ ...options, focused: false }));
    await chrome.windows.update(win.id, { state: 'minimized' });
    return { tabId: win.tabs[0].id };
  }
  const win = await chrome.windows.create({ ...options, ...size, left, top }).catch(() => chrome.windows.create({ ...options, ...size }));
  return { tabId: win.tabs[0].id };
}

async function showWindow({ tabId, show, focus = true, left, top }) {
  const { windowId } = await chrome.tabs.get(tabId);
  if (!show) await chrome.windows.update(windowId, { state: 'minimized' });
  else {
    await chrome.windows.update(windowId, { state: 'normal', focused: focus });
    await chrome.windows.update(windowId, { left, top, width: 520, height: 720 }).catch(() => {});
  }
  return {};
}

async function closeWindow({ tabId }) {
  await chrome.tabs.remove(tabId).catch(() => {});
  return {};
}

// Asked about once a second while a deck loads. Only looks; it never touches a human
// check. `oldDoc` is the previous deck's page, which stays until the new one arrives.
// `seen` is what the last look found: a list counts once it has stopped growing.
async function pollWindow({ tabId, site, oldDoc, seen, tried, patient }) {
  try { await chrome.tabs.get(tabId); } catch { return { state: 'closed' }; }
  const run = async (func, args = []) => (await chrome.scripting.executeScript({ target: { tabId }, injectImmediately: true, func, args }))[0];
  let look;
  try { look = await run(lookAtPage); } catch { return { state: 'waiting' }; } // loading, or on another site
  const doc = look.documentId;
  if (doc === oldDoc || !look.result) return { state: 'waiting' };
  if (look.result.check) return { state: 'check' };
  try {
    if (READ_IN_WINDOW.includes(site)) {
      const page = (await run(readDeckPage, [site])).result;
      if (!page) return { state: 'waiting' };
      if (page.failed) return { state: 'failed' };
      return { state: 'done', doc, deck: arrange(await withCardData(site === 'deckstats' ? parseDeckstats(page.html) : parseText(page.text, page.html))) };
    }
    const page = (await run(collectPageText)).result;
    const found = parsePageText(page.text, site === 'cubecobra');
    const total = found.cards.reduce((n, c) => n + c.qty, 0);
    const now = doc + ' ' + total + ' ' + found.cards.length;
    if (total < (patient ? 5 : 40) || now !== seen || now === tried || !(look.result.loaded || patient)) return { state: 'waiting', seen: now };
    try {
      return { state: 'done', doc, deck: arrange({ ...await keepRealCards(found), name: page.title || 'Deck' }) };
    } catch (err) { return { state: 'waiting', seen: now, tried: now, error: err.message }; }
  } catch { return { state: 'waiting' }; }
}

function lookAtPage() {
  if (!document.body) return null;
  const check = /^just a moment|attention required|are you (?:a )?(?:human|robot)|captcha/i.test(document.title)
    || !!document.querySelector('script[src*="/challenge-platform/"][src*="/orchestrate/"], #challenge-form, #challenge-error-text');
  return { check, loaded: document.readyState === 'complete' };
}

// Runs inside the small window. Returns null until the deck itself is on the page.
async function readDeckPage(site) {
  if (site === 'deckstats') {
    const data = location.hostname.endsWith('deckstats.net') && document.querySelector('script[data-page][type="application/json"]');
    return data && data.textContent.includes('"entries":[{') ? { html: data.outerHTML } : null;
  }
  const link = document.querySelector('a[href*="/deck/download/"]');
  const url = site === 'mtggoldfish'
    ? location.hostname.endsWith('mtggoldfish.com') && link?.pathname
    : location.hostname.endsWith('tappedout.net') && document.querySelector('[data-name]') && location.pathname + '?fmt=txt';
  if (!url) return null;
  try {
    const res = await fetch(url);
    const text = await res.text();
    if (res.ok && /^\d+x? \S/m.test(text) && !/<html/i.test(text)) return { text, html: document.documentElement.outerHTML };
  } catch { /* reported below */ }
  return { failed: true };
}

// "Read deck": the user has the decklist open in the small window and asks for it.
// Works on any site's layout: collect the text on the page, keep what are real cards.
async function readWindow({ tabId, site }) {
  let page;
  try {
    [{ result: page }] = await chrome.scripting.executeScript({ target: { tabId }, func: collectPageText });
  } catch { throw new Error("Can't read this page. Open the decklist in the small window first."); }
  const deck = await keepRealCards(parsePageText(page.text, site === 'cubecobra'));
  await chrome.tabs.remove(tabId).catch(() => {});
  return { deck: arrange({ ...deck, name: page.title || 'Deck' }) };
}

// Runs inside the small window. Text the user selected wins over the whole page.
function collectPageText() {
  const selected = String(getSelection());
  const text = selected.split('\n').length > 4 ? selected
    : [...document.querySelectorAll('textarea')].map(t => t.value).concat(document.body.innerText).join('\n\n');
  return { text: text.slice(0, 300000), title: document.title.split(/\s[|•·–—]\s/)[0].trim().slice(0, 100) };
}

async function readPaste({ text }) {
  const deck = await withCardData(parseText(String(text).slice(0, 100000), ''));
  return { deck: arrange({ ...deck, name: 'Pasted list' }) };
}

// Finds "4 Lightning Bolt", "4x Lightning Bolt", or a lone "4" followed by the name.
// The result still holds page noise such as "3 days ago"; keepRealCards drops that.
function parsePageText(text, namesOnly) {
  const cards = [];
  let section = null, pending = 0;
  for (const raw of text.split(/[\n\t]| {3,}/)) {
    const token = raw.trim();
    if (!token) continue;
    const alone = token.match(/^(\d{1,2})\s?x?$/i);
    if (alone) { pending = Number(alone[1]); continue; }
    const heading = token.match(/^(commander|companion|side(?:\s?board)?|maybe\s?board|considering|deck|main\s?(?:deck|board)?|creature|planeswalker|battle|instant|sorcer(?:y|ie)|artifact|enchantment|land|spell)s?\s*[:([]?\s*\d*\s*(?:cards?)?\s*[)\]:]?(?:\s*\(\d+ distinct\))?$/i)?.[1].toLowerCase();
    if (heading) {
      if (/^side/.test(heading)) section = 'Sideboard';
      else if (/^(?:maybe|consid)/.test(heading)) section = 'skip';
      else if (/^comm/.test(heading)) section = 'Commander';
      else if (/^comp/.test(heading)) section = 'Companion';
      else if (/^(?:deck|main)/.test(heading) || /^Comm|^Comp/.test(section || '')) section = null;
      pending = 0;
      continue;
    }
    const m = token.match(/^(\d{1,2})\s?x?\s+(.+)$/i);
    const qty = m ? Number(m[1]) : pending || (namesOnly ? 1 : 0);
    pending = 0;
    const name = cleanName(m ? m[2] : token);
    if (qty && section !== 'skip' && name.length > 1 && name.length < 90 && /^\p{L}/u.test(name)) cards.push(plain(qty, name, section));
  }
  return { name: 'Deck', cards, leading: ['Commander', 'Companion'] };
}

// Drop prices, "(SET) 123" and foil marks after a card name.
const cleanName = name => name.replace(/\s+\([A-Za-z0-9]{2,6}\)(?:\s.*)?$/, '').replace(/\s+\[[A-Za-z0-9]{2,6}\].*$/, '').replace(/\s+\*[A-Z]+\*.*$/, '').replace(/\s+[$€£]\s?[\d.,]+.*$/, '').trim();

async function keepRealCards(deck) {
  const unique = new Set(deck.cards.map(c => frontFace(c.name)));
  if (unique.size > 900) throw new Error('There is too much on this page. Select just the decklist in the small window, then press Read deck again.');
  await withCardData(deck);
  // A page can show the same list twice (text and pictures), so count each card once.
  const best = new Map();
  let commanders = 0;
  for (const c of deck.cards) {
    if (!c.uid) continue;
    if (c.group === 'Commander' && ++commanders > 2) c.group = null;
    const key = (c.group === 'Sideboard' ? 'side ' : 'main ') + c.uid;
    const old = best.get(key);
    if (!old) best.set(key, c);
    else { old.qty = Math.max(old.qty, c.qty); old.group ||= c.group; }
  }
  const cards = [...best.values()];
  if (cards.length < 5) throw new Error("Couldn't find a decklist on this page. Open the list as text there, or select it, and press Read deck again. You can also paste the list.");
  return { ...deck, cards };
}

// ---------- loaders ----------

async function get(url, siteName) {
  // Cookies are included so a check passed or a login made in the small window counts.
  const res = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(15000) });
  if (res.headers.get('cf-mitigated') || res.status === 429 || res.status === 503)
    throw new Error(`${siteName} wants to check that you're human. Load it from here, and a small window opens for the check if it's still needed.`);
  if (res.status === 404 || res.status === 403) throw new Error(`${siteName} won't show this deck. It may be private, deleted, or waiting for you to log in or pass a check.`);
  if (!res.ok) throw new Error(`${siteName} answered with error ${res.status}.`);
  return res;
}

async function loadArchidekt(id) {
  const data = await (await get(`https://archidekt.com/api/decks/${id}/`, 'Archidekt')).json();
  const categories = new Map((data.categories || []).map(c => [c.name, c]));
  const cards = [];
  for (const entry of data.cards || []) {
    if (entry.deletedAt || !entry.quantity) continue;
    const main = entry.categories?.[0];
    const category = categories.get(main);
    const own = category?.isPremier || main === 'Sideboard';
    if (!own && category && !category.includedInDeck) continue; // maybeboard and similar
    const oracle = entry.card.oracleCard;
    cards.push({
      qty: entry.quantity,
      name: entry.card.displayName || oracle.name,
      realName: oracle.name,
      cmc: oracle.cmc || 0,
      uid: entry.card.uid,
      types: oracle.types || [],
      group: own ? main : null,
    });
  }
  return { name: data.name, cards, leading: [...categories.values()].filter(c => c.isPremier).map(c => c.name) };
}

async function loadManaPool(id) {
  return parseManaPool(await (await get(`https://manapool.com/lists/${id}`, 'Mana Pool')).text());
}

async function loadGoldfish(id) {
  const html = await (await get(`https://www.mtggoldfish.com/${id}`, 'MTGGoldfish')).text();
  const file = html.match(/\/deck\/download\/\d+/)?.[0];
  if (!file) throw new Error("Couldn't find the decklist on this MTGGoldfish page.");
  return withCardData(parseText(await (await get('https://www.mtggoldfish.com' + file, 'MTGGoldfish')).text(), html));
}

async function loadTappedOut(id) {
  const url = `https://tappedout.net/mtg-decks/${id}/`;
  const html = await (await get(url, 'TappedOut')).text();
  return withCardData(parseText(await (await get(url + '?fmt=txt', 'TappedOut')).text(), html));
}

async function loadDeckstats(id) {
  return withCardData(parseDeckstats(await (await get(`https://deckstats.net/decks/${id}`, 'Deckstats')).text()));
}

const plain = (qty, name, group = null) => ({ qty, name, realName: name, cmc: 0, uid: '', types: [], group });

// Deckstats pages carry the whole deck as JSON.
function parseDeckstats(html) {
  const json = html.match(/<script\b[^>]*\bdata-page=[^>]*>([\s\S]*?)<\/script>/)?.[1];
  const { deck, entries } = (json && JSON.parse(json).props) || {};
  if (!entries?.length) throw new Error("Couldn't read this deck from Deckstats.");
  const cards = entries
    .filter(e => e.amount > 0 && !/maybe|token|consider/i.test(e.zone || ''))
    .map(e => plain(e.amount, e.name, e.is_commander ? 'Commander' : e.is_companion ? 'Companion' : /side/i.test(e.zone || '') ? 'Sideboard' : null));
  return { name: deck?.name || 'Deckstats deck', cards, leading: ['Commander', 'Companion'] };
}

async function loadManaBox(id) {
  return withCardData(parseManaBox(await (await get(`https://manabox.app/decks/${id}`, 'ManaBox')).text()));
}

// ManaBox keeps the cards in an HTML attribute: "name":[0,"Opt"],"quantity":[0,1],"boardCategory":[0,3]
function parseManaBox(html) {
  const boards = { 0: 'Commander', 1: 'Oathbreaker', 2: 'Signature spell', 3: null, 4: 'Sideboard' }; // 5 is the maybeboard
  const cards = [...unescapeHtml(html).matchAll(/"name":\[0,("(?:[^"\\]|\\.)*")\],"quantity":\[0,(\d+)\],"boardCategory":\[0,(\d+)\]/g)]
    .filter(m => m[3] in boards)
    .map(m => plain(Number(m[2]), JSON.parse(m[1]), boards[m[3]]));
  if (!cards.length) throw new Error("Couldn't read this deck from ManaBox.");
  return { name: unescapeHtml(html.match(/<title>([^<]*)/)?.[1] || '').trim() || 'ManaBox deck', cards, leading: ['Commander', 'Oathbreaker', 'Signature spell'] };
}

async function loadMtgTop8(id) {
  const file = await get(`https://www.mtgtop8.com/mtgo?d=${id}`, 'MTGTop8');
  return withCardData(parseMtgTop8(new TextDecoder('iso-8859-1').decode(await file.arrayBuffer())));
}

function parseMtgTop8(text) {
  const deck = parseText(text, '');
  // In 100-card formats MTGTop8 lists the commanders as a one or two card sideboard.
  const count = side => deck.cards.reduce((n, c) => n + ((c.group === 'Sideboard') === side ? c.qty : 0), 0);
  if (count(true) <= 2 && count(false) >= 98) for (const c of deck.cards) if (c.group === 'Sideboard') c.group = 'Commander';
  return { ...deck, name: 'MTGTop8 deck' };
}

async function loadDecksWin(id) {
  const page = await get(`https://decks.win/${id}`, 'decks.win'); // short links redirect to the deck
  const url = new URL(page.url);
  if (!/^\/mtg\/entries\/[0-9a-f-]+$/i.test(url.pathname)) throw new Error("Couldn't find a deck at this decks.win link.");
  const text = await (await get(`https://decks.win${url.pathname}/export?format=txt`, 'decks.win')).text();
  return withCardData(parseText(text, await page.text()));
}

async function loadTcgplayer(id) {
  const data = await (await get(`https://infinite-api.tcgplayer.com/deck/magic/${id}/?subDecks=true&cards=true`, 'TCGplayer')).json();
  return withCardData(parseTcgplayer(data.result));
}

function parseTcgplayer({ deck, cards: info }) {
  const groups = { commandzone: 'Commander', maindeck: null, sideboard: 'Sideboard' };
  const cards = Object.entries(deck.subDecks || {}).filter(([board]) => board in groups)
    .flatMap(([board, list]) => list.filter(c => info[c.cardID]).map(c => plain(c.quantity, info[c.cardID].name, groups[board])));
  if (!cards.length) throw new Error("Couldn't read this deck from TCGplayer.");
  return { name: deck.name || 'TCGplayer deck', cards, leading: ['Commander'] };
}

async function loadScryfall(id) {
  return withCardData(parseScryfall(await (await get(`https://api.scryfall.com/decks/${id}/export/json`, 'Scryfall')).json()));
}

function parseScryfall({ name, entries }) {
  const groups = { commanders: 'Commander', sideboard: 'Sideboard', outside: undefined, maybeboard: undefined };
  const cards = Object.entries(entries || {}).filter(([section]) => !(section in groups) || groups[section])
    .flatMap(([section, list]) => list.filter(e => e.found && e.count > 0).map(e => plain(e.count, e.card_digest.name, groups[section])));
  if (!cards.length) throw new Error('This Scryfall deck is empty.');
  return { name, cards, leading: ['Commander'] };
}

const unescapeHtml = s => s.replace(/&#(?:39|x27);|&apos;/gi, "'").replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const frontFace = name => name.split(/\s*\/\/?\s*/)[0].trim().toLowerCase();

// Reads "4 Lightning Bolt" lines. A blank line or a "Sideboard" heading starts the
// sideboard. The text doesn't mark the commander, so that comes from the page.
function parseText(text, html) {
  const at = html.search(/>\s*Commanders?\s*(?:\(\d+\))?\s*</i);
  const area = at < 0 ? '' : html.slice(at).split(/<h3|deck-category-header/)[0];
  const commanders = new Set([...area.matchAll(/data-(?:name|card-id)="([^"]+)"/g)]
    .map(m => frontFace(unescapeHtml(m[1]).replace(/\s*[[<].*$/, ''))));

  const cards = [];
  let section = null;
  // More than one blank line means they separate card types, not the sideboard.
  const blankIsSide = !/^\s*side\s?board/im.test(text) && text.trim().split(/\n\s*\n/).length === 2;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^(\d+)x?\s+(.+)$/);
    if (m) {
      if (section === 'skip') continue;
      const name = cleanName(m[2]);
      cards.push(plain(Number(m[1]), name, section || (commanders.has(frontFace(name)) ? 'Commander' : null)));
    } else if (/^maybe\s?board/i.test(line)) section = 'skip';
    else if (/^(?:deck|main\s?(?:deck|board)?)\b:?$/i.test(line)) section = null;
    else if (/^commander/i.test(line)) section = 'Commander';
    else if (/^companion/i.test(line)) section = 'Companion';
    else if (/^side\s?board/i.test(line)) section = 'Sideboard';
    else if (!line && cards.length && /^Com/.test(section || '')) section = null;
    else if (!line && cards.length && section !== 'skip' && blankIsSide) section = 'Sideboard';
  }
  if (!cards.length) throw new Error("Couldn't read this decklist.");
  const title = unescapeHtml(html.match(/<title>([^<]*)/)?.[1] || '').replace(/\s*(?:\||\((?=[^()]*MTG Deck\))).*$/, '').trim();
  return { name: title || 'Deck', cards, leading: ['Commander', 'Companion'] };
}

// Plain lists have only names; Scryfall adds type, cost and picture.
async function withCardData(deck) {
  const names = [...new Set(deck.cards.map(c => frontFace(c.name)))];
  const known = new Map();
  try {
    for (let i = 0; i < names.length; i += 75) {
      const res = await fetch('https://api.scryfall.com/cards/collection', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, credentials: 'omit',
        body: JSON.stringify({ identifiers: names.slice(i, i + 75).map(name => ({ name })) }), signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) break;
      for (const card of (await res.json()).data) known.set(frontFace(card.name), card);
    }
  } catch { /* the list is still useful without card data */ }
  for (const c of deck.cards) {
    const card = known.get(frontFace(c.name));
    if (card) Object.assign(c, { cmc: card.cmc || 0, uid: card.id, types: (card.type_line || '').split(/ \/\/ | — /)[0].split(' ') });
    else if (!known.size && !c.group) c.group = 'Main deck';
  }
  return deck;
}

// Mana Pool has no public deck API, but its list pages embed the cards as a
// JavaScript literal: {id:1,card_id:"…",quantity_main:1,…,card:{name:"…",…}}
function parseManaPool(html) {
  const string = (text, key) => {
    const m = text.match(new RegExp(`\\b${key}:("(?:[^"\\\\]|\\\\.)*")`));
    return m ? JSON.parse(m[1]) : '';
  };
  const number = (text, key) => Number(text.match(new RegExp(`\\b${key}:"?(\\d+(?:\\.\\d+)?)`))?.[1] || 0);

  const [head, ...chunks] = html.split(/\{id:\d+,card_id:/);
  const cards = [];
  for (const chunk of chunks) {
    const at = chunk.indexOf('card:{');
    if (at < 0) continue;
    const entry = chunk.slice(0, at), info = chunk.slice(at);
    const card = {
      name: string(info, 'flavorName') || string(info, 'name'),
      realName: string(info, 'name'),
      cmc: number(info, 'manaValue'),
      uid: string(info, 'scryfallId'),
      types: [...(info.match(/\btypes:\[([^\]]*)\]/)?.[1] || '').matchAll(/"([^"]+)"/g)].map(m => m[1]),
    };
    const main = number(entry, 'quantity_main'), side = number(entry, 'quantity_sideboard');
    const group = /is_commander:true/.test(entry) ? 'Commander' : /is_companion:true/.test(entry) ? 'Companion' : null;
    if (main) cards.push({ ...card, qty: main, group });
    if (side) cards.push({ ...card, qty: side, group: 'Sideboard' });
  }
  if (!cards.length) throw new Error("Couldn't read this deck from Mana Pool. Use the link above to open it.");
  const deck = head.slice(Math.max(0, head.lastIndexOf('deck:{id:')));
  return { name: string(deck, 'name') || 'Mana Pool deck', cards, leading: ['Commander', 'Companion'] };
}

const TYPES = ['Creature', 'Planeswalker', 'Battle', 'Instant', 'Sorcery', 'Artifact', 'Enchantment', 'Land'];
const plural = type => (type === 'Sorcery' ? 'Sorceries' : type + 's');

function arrange({ name, cards, leading }) {
  const groups = new Map();
  for (const { types, group: own, ...card } of cards) {
    // Lands win over other types (Dryad Arbor, artifact lands); then creatures.
    const type = types.includes('Land') ? 'Land' : TYPES.find(t => types.includes(t));
    const group = own || (type ? plural(type) : 'Other');
    if (!groups.has(group)) groups.set(group, []);
    groups.get(group).push(card);
  }
  const rank = g => {
    if (leading.includes(g)) return -1;
    if (g === 'Sideboard') return 100;
    const i = TYPES.findIndex(t => plural(t) === g);
    return i < 0 ? 50 : i;
  };
  return {
    name,
    groups: [...groups]
      .sort((a, b) => rank(a[0]) - rank(b[0]))
      .map(([g, list]) => ({ name: g, cards: list.sort((a, b) => a.cmc - b.cmc || a.name.localeCompare(b.name)) })),
  };
}

globalThis.MtgDeckLoader = { parseManaPool, parseText, parsePageText, keepRealCards, parseDeckstats, parseManaBox, parseMtgTop8, parseTcgplayer, parseScryfall, arrange, LOADERS }; // for the tests
