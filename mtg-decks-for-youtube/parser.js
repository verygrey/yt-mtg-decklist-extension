// Finds deck links in a video description and works out who played what.
(() => {
  // To support another site, add a line. The first capture group is the deck id.
  // `view` says how the panel shows it: 'embed', 'api' (needs a
  // loader in background.js), or 'link' (opened in a small window, where
  // the user can have the list read).
  const SITES = [
    { site: 'moxfield', name: 'Moxfield', view: 'embed', rx: /^moxfield\.com\/(?:decks|embed)\/(?!(?:public|personal|liked|following)\b)([\w-]{6,})/i },
    { site: 'archidekt', name: 'Archidekt', view: 'api', rx: /^archidekt\.com\/(?:api\/)?decks\/(\d+)(?:\/([\w-]+))?/i },
    { site: 'manapool', name: 'Mana Pool', view: 'api', rx: /^manapool\.com\/lists\/([0-9a-f]{8}-[0-9a-f-]{27})/i },
    { site: 'mtggoldfish', name: 'MTGGoldfish', view: 'api', rx: /^mtggoldfish\.com\/((?:deck|archetype)\/(?!custom\b)[\w-]+)/i },
    { site: 'tappedout', name: 'TappedOut', view: 'api', rx: /^tappedout\.net\/mtg-decks\/([\w-]+)/i },
    { site: 'deckstats', name: 'Deckstats', view: 'api', rx: /^deckstats\.net\/decks\/(\d+(?:\/\d+)?)(?:-([\w-]+))?/i },
    { site: 'aetherhub', name: 'AetherHub', view: 'link', rx: /^aetherhub\.com\/((?:Deck|Metagame)\/[\w/-]+)/i },
    { site: 'manabox', name: 'ManaBox', view: 'api', rx: /^manabox\.app\/decks\/([\w-]+)/i },
    { site: 'melee', name: 'Melee', view: 'link', rx: /^melee\.gg\/(Decklist\/View\/[\w-]+)/i },
    { site: 'mtgtop8', name: 'MTGTop8', view: 'api', rx: /^mtgtop8\.com\/event\?(?:[\w=]+&)*d=(\d+)/i },
    { site: 'deckswin', name: 'decks.win', view: 'api', rx: /^decks\.win\/(l\/\w+|mtg\/entries\/[0-9a-f-]{36})/i },
    { site: 'tcgplayer', name: 'TCGplayer', view: 'api', rx: /^infinite\.tcgplayer\.com\/magic-the-gathering\/deck\/[^/]+\/(\d+)/i },
    { site: 'scryfall', name: 'Scryfall', view: 'api', rx: /^scryfall\.com\/@[^/]+\/decks\/([0-9a-f-]{36})/i },
    { site: 'mtgo', name: 'MTGO', view: 'link', rx: /^mtgo\.com\/(?:[a-z]{2}\/)?decklist\/([\w-]+)/i },
    { site: 'magicgg', name: 'Magic.gg', view: 'link', rx: /^magic\.gg\/decklists\/([\w-]+)/i },
    { site: 'topdecked', name: 'TopDecked', view: 'link', rx: /^topdecked\.com\/decks\/([\w/-]+)/i },
    { site: 'cubecobra', name: 'Cube Cobra', view: 'link', rx: /^cubecobra\.com\/cube\/(?:list|overview|deck)\/([\w-]+)/i },
    { site: 'deckbox', name: 'Deckbox', view: 'link', rx: /^deckbox\.org\/sets\/(\d+)/i },
    { site: 'edhrec', name: 'EDHREC', view: 'link', rx: /^edhrec\.com\/deckpreview\/([\w-]+)/i },
    { site: 'hareruya', name: 'Hareruya', view: 'link', rx: /^hareruyamtg\.com\/(?:[a-z]{2}\/)?deck\/(\d+)/i },
    { site: 'mtgdecks', name: 'MTGDecks', view: 'link', rx: /^mtgdecks\.net\/([\w-]+\/[\w-]*decklist[\w-]*)/i },
  ];

  const URL_RX = /(?:https?:\/\/|www\.)[^\s<>"]+|\b(?:moxfield\.com|archidekt\.com|manapool\.com)\/[^\s<>"]+/gi;
  // Text made only of these words says nothing about the player ("Decklist:", "Deck link").
  const FILLER = /^(?:(?:the|my|our|his|her|their|full|all|deck|decks|decklist|decklists|list|lists|link|links|url|here|is|are|on|at|for|in|this|video|moxfield|archidekt|manapool|mana pool|mtggoldfish|tappedout|deckstats|manabox|mtgtop8|tcgplayer|scryfall|aetherhub|and|every|each|cards?|prices?|with|of|today's|featured)\b[\s:,&/-]*)+$/i;
  const NOT_PLAYERS = /^(?:urza|thassa|yawgmoth|nykthos|today|week|this week|it|here|that|there|what|let|who)$/i;

  function matchSite(url) {
    const bare = url.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    for (const s of SITES) {
      const m = bare.match(s.rx);
      if (m) return { site: s.site, siteName: s.name, view: s.view, id: m[1], slug: m[2] || '' };
    }
    return null;
  }

  // Trim emoji, bullets, timestamps and dangling punctuation from both ends.
  function clean(text) {
    return text
      .replace(/^[^\p{L}\p{N}("“'’]+/u, '')
      .replace(/^\d{1,2}:\d{2}(?::\d{2})?\s*[-–—]?\s*/, '')
      .replace(/[^\p{L}\p{N})"”!?.+']+$/u, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  const isFiller = t => !t || FILLER.test(t);
  const isProse = t => t.length > 70 || t.split(' ').length > 10 || (/[.!?]$/.test(t) && t.split(' ').length > 4);
  const unquote = t => clean(t.replace(/^["“]+|["”]+$/g, ''));
  const dropDeckWord = t => {
    const out = unquote(unquote(t).replace(/\s*\b(?:deck\s?list|deck|list)s?$/i, ''));
    return isFiller(out) ? '' : out;
  };

  function splitLabel(label) {
    label = clean(label);
    let m;
    // No separators before the 's: in "Zeb - Atraxa, Praetors' Voice" it belongs to the card.
    if ((m = label.match(/^((?:(?!\s[-–—~])[^(,:|]){1,40}?)(?:['’]s|(?<=s)['’])\s+(.+)$/i)) && !NOT_PLAYERS.test(m[1]))
      return { player: clean(m[1]), deck: dropDeckWord(m[2]) };
    if ((m = label.match(/^(.+?)\s+(?:played|piloted)\s+by\s+(.+)$/i) || label.match(/^(.+?)\s+by\s+(.+)$/i)))
      return { player: clean(m[2]), deck: dropDeckWord(m[1]) };
    if ((m = label.match(/^(.+?)(?:\s+[-–—|~]+\s+|\s*:\s+|\s+(?:playing|plays|piloting|on)\s+)(.+)$/i))) {
      const [a, b] = [dropDeckWord(m[1]), dropDeckWord(m[2])];
      return a && b ? { player: a, deck: b } : { player: '', deck: a || b };
    }
    if ((m = label.match(/^([^()]+?)\s*\(([^()]+)\)$/)))
      return { player: clean(m[1]), deck: dropDeckWord(m[2]) };
    return { player: '', deck: dropDeckWord(label) };
  }

  // The label can sit on up to two lines above the link ("Max's Deck" / "Broodscale Combo").
  function labelAbove(lines, index, allowGap) {
    let i = index - 1;
    if (allowGap) while (i >= 0 && !lines[i].trim()) i--;
    const usable = k => {
      if (k < 0 || !lines[k].trim() || lines[k].match(URL_RX)) return '';
      const text = clean(lines[k]);
      return isFiller(text) || isProse(text) ? '' : text;
    };
    const near = usable(i);
    if (!near) return null;
    const upper = usable(i - 1);
    // Only a line naming a player ("Max's Deck") is joined; otherwise it may be anything.
    const owner = upper && upper.match(/^(.{1,40}?)(?:['’]s|(?<=s)['’])?\s+deck(?:\s?list)?$/i);
    return owner ? { player: clean(owner[1]), deck: dropDeckWord(near) } : splitLabel(near);
  }

  // Decks named only by their links often share words ("sup_jorn", "sup_shorikai" for the
  // show "Shuffle Up & Play"); those tell the viewer nothing, so drop them.
  function dropSharedWords(slugs) {
    let words = slugs.map(s => s.split(/[_-]+/).filter(Boolean));
    const shared = at => words.length > 1 && words.every(w => w.length > 1 && w.at(at).toLowerCase() === words[0].at(at).toLowerCase());
    while (shared(0)) words = words.map(w => w.slice(1));
    while (shared(-1)) words = words.map(w => w.slice(0, -1));
    return words.map(w => w.join(' '));
  }

  const prettySlug = slug => slug.replace(/[_-]+/g, ' ').trim().replace(/(^|\s)\p{L}/gu, c => c.toUpperCase());

  function parse(description) {
    const lines = description.split(/\r?\n/);
    const found = new Map();
    let previous = null; // label of the link on the line just above, for mirrored links

    lines.forEach((line, index) => {
      const urls = [...line.matchAll(URL_RX)];
      let cursor = 0;
      let lineLabel = null;
      urls.forEach((u, n) => {
        const url = u[0].replace(/[).,;:!?\]*]+$/, '');
        const before = clean(line.slice(cursor, u.index));
        cursor = u.index + u[0].length;
        const hit = matchSite(url);
        if (!hit) return;

        let label = null;
        if (!isFiller(before) && !isProse(before)) label = splitLabel(before);
        if (!label && n === urls.length - 1) {
          const after = clean(line.slice(cursor));
          if (!isFiller(after) && !isProse(after)) label = splitLabel(after);
        }
        if (!label && n === 0) label = labelAbove(lines, index, !before);
        if (!label && !before) label = lineLabel || previous;
        lineLabel = label;

        const key = hit.site + ':' + hit.id;
        const old = found.get(key);
        if (old && (old.player || old.deck)) return;
        found.set(key, {
          ...hit,
          url: /^https?:/i.test(url) ? url : 'https://' + url,
          player: label?.player || '',
          deck: label?.deck || '',
        });
      });
      previous = lineLabel;
    });
    const decks = [...found.values()];
    const unnamed = decks.filter(d => !d.player && !d.deck && d.slug);
    dropSharedWords(unnamed.map(d => d.slug)).forEach((slug, i) => (unnamed[i].deck = prettySlug(slug)));
    return decks;
  }

  globalThis.MtgDeckParser = { parse };
})();
