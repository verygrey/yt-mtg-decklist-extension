# MTG Decks for YouTube

A Chrome extension that shows the decklists from a Magic: The Gathering video next to the video. It reads the deck links in the description, works out who played which deck, and gives each deck its own button. It works for any format, including Commander.

## Install

1. On this page, press **Code → Download ZIP** and unzip it somewhere permanent. Chrome loads the extension from that folder, so don't delete it.
2. Open `chrome://extensions` and turn on **Developer mode** (top right).
3. Press **Load unpacked** and choose the `mtg-decks-for-youtube` folder.
4. Open a YouTube video that links decklists in its description.

To update, download the new version, replace the folder, and press the reload arrow on the extension in `chrome://extensions`.

## Supported sites

| How decks load | Sites |
|---|---|
| Automatically | Archidekt, Moxfield (its own embedded view), Mana Pool, MTGGoldfish, TappedOut, Deckstats, ManaBox, MTGTop8, decks.win, TCGplayer, Scryfall |
| With **Load deck** or **Load all decks** | AetherHub, MTGDecks, Cube Cobra, TopDecked, Melee, MTGO, Magic.gg, Deckbox, EDHREC, Hareruya |

Sites in the second row load through a minimized window that closes when it is done. If a site wants to check that you're human, the window comes forward so you can pass the check. The extension never tries to pass it for you.

Not every site in the second row has been tested on real pages. If a deck doesn't load, use **Paste list** with the text from the site's own Copy or Export button.

## Privacy

The extension has no server, account, ads or analytics. It contacts only YouTube, the linked deck sites, and Scryfall, which receives card names and returns card types and pictures. Your browser's cookies for a deck site are used when loading decks from it, so a login or a passed check there counts.

## Development

Plain JavaScript, no build step. Run the tests with Node.js:

```
node --test tests/parser.test.mjs tests/loader.test.mjs
```

## Credits

Card data and pictures come from [Scryfall](https://scryfall.com). This is an unofficial fan project, not affiliated with or endorsed by Wizards of the Coast, YouTube, Scryfall or any deck site. Magic: The Gathering is a trademark of Wizards of the Coast.
