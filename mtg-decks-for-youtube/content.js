// Adds the decks panel to YouTube watch pages.
(() => {
  const CSS = `
    /* !important: YouTube's own reset would otherwise win over :host */
    :host { display: block; margin: 0 0 16px !important; font-family: Roboto, Arial, sans-serif; font-size: 14px;
      --bg: #f2f2f2; --fg: #0f0f0f; --dim: #606060; --line: #0002; --chip: #0000000d; --on: #0f0f0f; --on-fg: #fff; color: var(--fg); }
    :host(.dark) { color-scheme: dark; --bg: #212121; --fg: #f1f1f1; --dim: #aaa; --line: #fff3; --chip: #ffffff1a; --on: #f1f1f1; --on-fg: #0f0f0f; }
    :host(.wide) { position: fixed; inset: 64px 24px 24px; z-index: 2100; margin: 0 !important; }
    * { box-sizing: border-box; }
    .panel { background: var(--bg); border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; max-height: 100%; }
    /* beside the video: as tall as the video frame */
    :host(.fit:not(.wide, .folded)) .panel { height: var(--video-height); }
    :host(.wide) .panel { height: 100%; box-shadow: 0 8px 40px #0008; }
    header { display: flex; align-items: center; gap: 4px; padding: 8px 8px 8px 14px; }
    h2 { font-size: 16px; font-weight: 500; margin: 0; flex: 1; }
    button { font: inherit; color: inherit; background: none; border: 0; cursor: pointer; border-radius: 8px; }
    button:focus-visible, a:focus-visible { outline: 2px solid #3ea6ff; outline-offset: -2px; }
    header button { padding: 6px 10px; font-size: 13px; color: var(--dim); }
    header button:hover { background: var(--chip); }
    .tabs { display: flex; flex-wrap: wrap; gap: 6px; padding: 0 12px 10px; max-height: 168px; overflow-y: auto; flex: none; }
    .tabs button { background: var(--chip); padding: 6px 10px; text-align: left; max-width: 100%; }
    .tabs button[aria-selected=true] { background: var(--on); color: var(--on-fg); }
    .tabs b { font-weight: 500; display: block; overflow: hidden; text-overflow: ellipsis; }
    .tabs small { display: block; font-size: 12px; opacity: .75; overflow: hidden; text-overflow: ellipsis; }
    .bar { display: flex; gap: 12px; align-items: baseline; padding: 8px 14px; border-top: 1px solid var(--line); font-size: 13px; }
    .bar span { flex: 1; color: var(--dim); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
    .bar a, .bar button { color: inherit; text-decoration: underline; padding: 0; white-space: nowrap; }
    .body { height: 460px; overflow-y: auto; }
    :host(.wide) .body, :host(.fit) .body { height: auto; flex: 1; min-height: 0; }
    .body.short, :host(.wide) .body.short, :host(.fit) .body.short { height: auto; flex: none; }
    iframe { display: block; width: 100%; height: 100%; border: 0; background: #fff; color-scheme: light; }
    .note { padding: 6px 14px 16px; margin: 0; color: var(--dim); line-height: 1.4; }
    .action { margin: 0 14px 14px; padding: 8px 14px; border-radius: 18px; background: var(--on); color: var(--on-fg); font-weight: 500; }
    .cards { padding: 0 14px 14px; columns: 170px; column-gap: 18px; }
    section { margin-bottom: 12px; }
    h3 { font-size: 13px; font-weight: 500; margin: 0 0 4px; break-after: avoid; }
    .card { display: flex; gap: 8px; font-size: 13px; line-height: 20px; color: inherit; text-decoration: none; break-inside: avoid; }
    .card:hover { text-decoration: underline; }
    .card i { font-style: normal; color: var(--dim); min-width: 14px; text-align: right; }
    .preview { position: fixed; width: 244px; border-radius: 12px; pointer-events: none; z-index: 2200; box-shadow: 0 6px 24px #0009; }
    [hidden] { display: none !important; }`;

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  let current = null; // { videoId, host, stop }

  // ---------- description ----------

  // YouTube keeps the full description in the page's player data. After in-page
  // navigation that data is stale, so fetch the new video's page instead.
  function readDescription(source, videoId) {
    const at = source.indexOf(`"videoDetails":{"videoId":"${videoId}"`);
    if (at < 0) return null;
    const m = source.slice(at, at + 60000).match(/"shortDescription":("(?:[^"\\]|\\.)*")/);
    return m ? JSON.parse(m[1]) : null;
  }

  async function getDescription(videoId) {
    for (const s of document.scripts) {
      const found = readDescription(s.textContent, videoId);
      if (found !== null) return found;
    }
    const res = await fetch(`/watch?v=${videoId}`);
    return readDescription(await res.text(), videoId) || '';
  }

  // ---------- panel ----------

  function buildPanel(decks) {
    const host = el('div', { id: 'mtg-decks-panel' });
    const root = host.attachShadow({ mode: 'open' });
    const tabs = el('div', { className: 'tabs' });
    tabs.setAttribute('role', 'tablist');
    const bar = el('div', { className: 'bar' });
    const body = el('div', { className: 'body' });
    const content = el('div', { style: 'display:contents' }, tabs, bar, body);
    const preview = el('img', { className: 'preview', hidden: true, alt: '' });
    preview.onerror = () => (preview.hidden = true);

    const wide = el('button', { textContent: 'Expand' });
    const setWide = on => {
      host.classList.toggle('wide', on);
      wide.textContent = on ? 'Shrink' : 'Expand';
    };
    wide.onclick = () => setWide(!host.classList.contains('wide'));

    const fold = el('button');
    const setFolded = on => {
      content.hidden = wide.hidden = on;
      host.classList.toggle('folded', on);
      fold.textContent = on ? 'Show' : 'Hide';
      fold.setAttribute('aria-expanded', String(!on));
      if (on) setWide(false);
      else if (!bar.hasChildNodes()) select(0); // load nothing until it's visible
    };
    fold.onclick = () => {
      const on = !content.hidden;
      localStorage.setItem('mtg-decks-folded', on ? '1' : '');
      setFolded(on);
    };

    const buttons = decks.map((d, i) => {
      const button = el('button', { onclick: () => select(i) }, el('b'), el('small'));
      button.setAttribute('role', 'tab');
      return button;
    });
    const paintTab = i => {
      const d = decks[i];
      const [title, sub] = buttons[i].children;
      title.textContent = d.player || d.deck || `Deck ${i + 1}`;
      sub.textContent = d.player ? d.deck : '';
      sub.hidden = !sub.textContent;
    };
    decks.forEach((_, i) => paintTab(i));
    tabs.append(...buttons);

    let selected = -1;
    function select(i) {
      selected = i;
      const d = decks[i];
      preview.hidden = true;
      buttons.forEach((b, k) => b.setAttribute('aria-selected', String(k === i)));
      const info = el('span', { textContent: d.siteName });
      const open = el('a', { href: d.url, target: '_blank', rel: 'noopener noreferrer', textContent: 'New tab', title: `Open on ${d.siteName}` });
      const pop = el('button', { textContent: 'Small window', onclick: () => openWindow(i) });
      bar.replaceChildren(info, pop, open);
      body.className = 'body';

      if (d.view === 'embed') {
        body.replaceChildren(el('iframe', { src: `https://moxfield.com/embed/${d.id}`, title: 'Decklist on Moxfield' }));
      } else if (d.view === 'api') {
        note('Loading deck…');
        loadDeck(d).then(deck => {
          if (!d.player && !d.deck) { d.deck = deck.name; paintTab(i); }
          if (selected === i) showDeck(deck, info, open);
        }, err => selected === i && note(err.message, 'Open small window', () => openWindow(i)));
      } else {
        note(`${d.siteName} decks can't be shown inside this panel.`, 'Open in small window', () => openWindow(i));
      }
    }

    function note(text, action, onclick) {
      body.className = 'body short';
      body.replaceChildren(el('p', { className: 'note', textContent: text }));
      if (action) body.append(el('button', { className: 'action', textContent: action, onclick }));
    }

    // Some sites want a CAPTCHA or a login first. The user does that in a small
    // window; once the deck shows up there, it is read and the window closes.
    let popup = null; // { tabId, turn }
    let turn = 0;
    async function openWindow(i) {
      const d = decks[i];
      const mine = ++turn;
      const readable = d.site === 'mtggoldfish' || d.site === 'tappedout';
      const ask = msg => chrome.runtime.sendMessage(msg);
      const opened = await ask({
        type: 'window-open', url: d.url, tabId: popup?.tabId,
        left: Math.max(0, Math.round(screenX + outerWidth - 560)), top: Math.max(0, Math.round(screenY + 90)),
      });
      if (!opened?.tabId) return selected === i && note(opened?.error || 'Could not open the window.');
      popup = { tabId: opened.tabId };
      if (readable && selected === i && !body.querySelector('.cards'))
        note(`If ${d.siteName} asks, pass the check or log in in the small window. The deck will then appear here.`, 'Show window again', () => openWindow(i));

      while (mine === turn && !stopped) {
        await new Promise(done => setTimeout(done, 1000));
        const r = await ask({ type: 'window-check', tabId: opened.tabId, site: d.site }).catch(() => null);
        if (mine !== turn || stopped) return;
        if (r?.state === 'done') {
          popup = null;
          cache.set(d.site + ':' + d.id, Promise.resolve(r.deck));
        } else if (r?.state === 'closed') popup = null;
        else if (r?.state === 'waiting') continue;
        else {
          if (selected === i) note(r?.error || "Couldn't read the list, but the deck is open in the small window.", 'Show window again', () => openWindow(i));
          return;
        }
        // Done or closed: show it, or try once more in case the user logged in.
        if (selected === i && d.view !== 'link') select(i);
        return;
      }
    }
    let stopped = false;

    function showDeck(deck, info, open) {
      const count = g => g.cards.reduce((n, c) => n + c.qty, 0);
      const line = c => `${c.qty} ${c.realName}`;
      const side = deck.groups.filter(g => g.name === 'Sideboard');
      const main = deck.groups.filter(g => g.name !== 'Sideboard');
      info.textContent = `${deck.name} · ${main.reduce((n, g) => n + count(g), 0)} cards`;
      info.title = deck.name;

      const copy = el('button', { textContent: 'Copy list' });
      copy.onclick = async () => {
        const text = [main, side].map(gs => gs.flatMap(g => g.cards.map(line)).join('\n')).filter(Boolean).join('\n\nSideboard\n');
        try { await navigator.clipboard.writeText(text); copy.textContent = 'Copied'; }
        catch { copy.textContent = 'Copy failed'; }
        setTimeout(() => (copy.textContent = 'Copy list'), 1500);
      };
      open.before(copy);

      body.className = 'body';
      body.replaceChildren(el('div', { className: 'cards' }, ...deck.groups.map(g =>
        el('section', {}, el('h3', { textContent: `${g.name} (${count(g)})` }), ...g.cards.map(card)))));
      body.scrollTop = 0;
    }

    function card(c) {
      const row = el('a', {
        className: 'card', target: '_blank', rel: 'noopener noreferrer',
        href: `https://scryfall.com/search?q=${encodeURIComponent(`!"${c.realName}"`)}`,
      }, el('i', { textContent: c.qty }), el('span', { textContent: c.name }));
      const show = () => {
        if (!/^[0-9a-f-]{36}$/.test(c.uid || '')) return;
        const r = row.getBoundingClientRect();
        preview.src = `https://cards.scryfall.io/normal/front/${c.uid[0]}/${c.uid[1]}/${c.uid}.jpg`;
        preview.style.left = `${r.left >= 256 ? r.left - 252 : Math.min(r.right + 8, innerWidth - 252)}px`;
        preview.style.top = `${Math.max(8, Math.min(r.top - 100, innerHeight - 350))}px`;
        preview.hidden = false;
      };
      row.onmouseenter = row.onfocus = show;
      row.onmouseleave = row.onblur = () => (preview.hidden = true);
      return row;
    }

    const title = decks.length === 1 ? 'Deck in this video' : `${decks.length} decks in this video`;
    root.append(
      el('style', { textContent: CSS }),
      el('div', { className: 'panel' }, el('header', {}, el('h2', { textContent: title }), wide, fold), content),
      preview,
    );
    return {
      host,
      start: () => setFolded(!!localStorage.getItem('mtg-decks-folded')),
      stop: () => { stopped = true; host.remove(); },
    };
  }

  const cache = new Map();
  function loadDeck(d) {
    const key = d.site + ':' + d.id;
    if (!cache.has(key)) {
      const job = chrome.runtime.sendMessage({ type: 'deck', site: d.site, id: d.id }).then(r => {
        if (!r?.deck) throw new Error(r?.error || 'Could not load this deck.');
        return r.deck;
      });
      job.catch(() => cache.delete(key)); // allow a retry
      cache.set(key, job);
    }
    return cache.get(key);
  }

  // ---------- placement ----------

  const visible = node => node && node.getClientRects().length > 0;

  // Right column when there is one, otherwise under the video.
  function place(host) {
    const flexy = document.querySelector('ytd-watch-flexy');
    const side = flexy?.querySelector('#secondary-inner');
    const target = visible(side) ? side : flexy?.querySelector('#below');
    if (!target) return;
    if (host.parentElement !== target) target.prepend(host);
    host.classList.toggle('dark', document.documentElement.hasAttribute('dark'));
    matchVideoHeight(host);
  }

  // When the panel starts level with the video, end it level too. In theater mode or a
  // narrow window it sits below the video and keeps its own height.
  function matchVideoHeight(host) {
    if (document.fullscreenElement || host.classList.contains('wide')) return;
    const video = document.querySelector('#movie_player')?.getBoundingClientRect();
    const top = host.getBoundingClientRect().top;
    const fits = !!video && Math.abs(video.top - top) < 40 && video.bottom - top >= 300;
    host.classList.toggle('fit', fits);
    if (fits) host.style.setProperty('--video-height', `${video.bottom - top}px`);
  }

  async function update() {
    const videoId = location.pathname === '/watch' ? new URLSearchParams(location.search).get('v') : null;
    if (videoId === (current?.videoId ?? null)) return;
    current?.stop?.();
    if (!videoId) { current = null; return; }
    const mine = (current = { videoId });

    let decks;
    try {
      decks = MtgDeckParser.parse(await getDescription(videoId));
    } catch (err) {
      console.warn('[MTG Decks] could not read the description', err);
      return;
    }
    if (current !== mine || !decks.length) return;

    const { host, start, stop } = buildPanel(decks);
    // YouTube builds and rearranges its columns late, so keep the panel in place.
    const timer = setInterval(() => place(host), 1000);
    const resized = new ResizeObserver(() => place(host)); // follow the player at once
    const player = document.querySelector('#movie_player');
    if (player) resized.observe(player);
    mine.stop = () => { clearInterval(timer); resized.disconnect(); stop(); };
    place(host);
    start();
  }

  document.addEventListener('yt-navigate-finish', update);
  update();
})();
