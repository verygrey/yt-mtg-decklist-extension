// YouTube pages can't read deck sites directly, so the fetches happen here.
// Each loader returns { name, cards, leading }: `leading` lists the groups to show
// first (commander etc.); a card without a `group` is grouped by its type.
const LOADERS = {
  archidekt: { id: /^\d+$/, load: loadArchidekt },
  manapool: { id: /^[0-9a-f-]{36}$/i, load: loadManaPool },
  mtggoldfish: { id: /^(?:deck|archetype)\/[\w-]+$/, load: loadGoldfish },
  tappedout: { id: /^[\w-]+$/, load: loadTappedOut },
};
// Sites the small window may open, and the ones whose deck can be read from it.
const WINDOW_HOSTS = /^(?:[\w-]+\.)?(?:moxfield\.com|archidekt\.com|manapool\.com|mtggoldfish\.com|tappedout\.net|deckstats\.net|aetherhub\.com|manabox\.app|melee\.gg|mtgtop8\.com|mtgdecks\.net)$/i;
const READ_IN_WINDOW = ['mtggoldfish', 'tappedout'];

if (globalThis.chrome?.runtime?.onMessage) {
  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    const answer = job => { job.then(reply, err => reply({ error: err.message })); return true; }; // reply comes later
    if (msg?.type === 'deck') {
      const loader = Object.hasOwn(LOADERS, msg.site) && LOADERS[msg.site];
      if (loader && loader.id.test(msg.id)) return answer(loader.load(msg.id).then(deck => ({ deck: arrange(deck) })));
    }
    if (msg?.type === 'window-open') return answer(openWindow(msg));
    if (msg?.type === 'window-check') return answer(checkWindow(msg));
  });
}

// ---------- small window: the user passes a CAPTCHA or logs in there ----------

async function openWindow({ url, tabId, left, top }) {
  const target = new URL(url);
  if (!WINDOW_HOSTS.test(target.hostname)) throw new Error('Unknown deck site.');
  target.protocol = 'https:';
  if (tabId) {
    try {
      const tab = await chrome.tabs.update(tabId, { url: target.href });
      await chrome.windows.update(tab.windowId, { focused: true });
      return { tabId };
    } catch { /* it was closed: open a new one */ }
  }
  const options = { url: target.href, type: 'popup', width: 520, height: 720 };
  const win = await chrome.windows.create({ ...options, left, top }).catch(() => chrome.windows.create(options));
  return { tabId: win.tabs[0].id };
}

// Asked about once a second by the panel. Only looks; it never touches the check itself.
async function checkWindow({ tabId, site }) {
  try { await chrome.tabs.get(tabId); } catch { return { state: 'closed' }; }
  if (!READ_IN_WINDOW.includes(site)) return { state: 'waiting' };
  let page;
  try {
    [{ result: page }] = await chrome.scripting.executeScript({ target: { tabId }, func: readDeckPage, args: [site] });
  } catch { return { state: 'waiting' }; } // loading, or on a login page elsewhere
  if (!page) return { state: 'waiting' };
  if (page.failed) return { state: 'failed' };
  const deck = arrange(await withCardData(parseText(page.text, page.html)));
  await chrome.tabs.remove(tabId).catch(() => {});
  return { state: 'done', deck };
}

// Runs inside the small window. Returns null until the deck itself is on the page.
async function readDeckPage(site) {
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

// ---------- loaders ----------

async function get(url, siteName) {
  // Cookies are included so a check passed or a login made in the small window counts.
  const res = await fetch(url, { credentials: 'include', signal: AbortSignal.timeout(15000) });
  if (res.headers.get('cf-mitigated') || res.status === 429 || res.status === 503)
    throw new Error(`${siteName} wants to check that you're human. Open it in a small window and pass the check there.`);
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
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    const m = line.match(/^(\d+)x?\s+(.+)$/);
    if (m) {
      if (section === 'skip') continue;
      const name = m[2].trim();
      cards.push({ qty: Number(m[1]), name, realName: name, cmc: 0, uid: '', types: [], group: section || (commanders.has(frontFace(name)) ? 'Commander' : null) });
    } else if (/^maybe\s?board/i.test(line)) section = 'skip';
    else if (/^commander/i.test(line)) section = 'Commander';
    else if (/^side\s?board/i.test(line) || (!line && cards.length && section !== 'skip')) section = 'Sideboard';
  }
  if (!cards.length) throw new Error("Couldn't read this decklist.");
  const title = unescapeHtml(html.match(/<title>([^<]*)/)?.[1] || '').replace(/\s*(?:\||\((?=[^()]*MTG Deck\))).*$/, '').trim();
  return { name: title || 'Deck', cards, leading: ['Commander'] };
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

globalThis.MtgDeckLoader = { parseManaPool, parseText, arrange }; // for the tests
