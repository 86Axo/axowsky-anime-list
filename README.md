# Axo86's Anime List

A one-page personal anime profile: my list from [OglądajAnime](https://ogladajanime.pl/anime_list/194074), enriched with [MyAnimeList](https://myanimelist.net) data, with my own tier-based rating system on top.

Live: <https://axo86.pages.dev>

Everything runs on free tiers that need no credit card and do not pause when idle.

## How it works

```
data/import/*.csv ─┐
                   ├─► scripts/sync.ts ─► data/anime.json ─► astro build ─► Cloudflare Pages
OA public list ────┘        │
                            └─► Jikan (MAL), AniList as backup ⇄ data/mal-cache.json
scripts/community.ts ─► AniList ─► data/community.json      community scores, cover colors, series

Browser ─► /api/annotations (Pages Function) ─► D1      refined scores, reviews, tags
/admin  ─► GitHub sign-in ─► PUT /api/annotations/:key  (owner only)
```

- **List data** (title, status, score, progress, type, date added) comes only from OglądajAnime: the CSV export, plus one polite request per run for the public list page, which also carries the slug and the date added that the CSV lacks. OA anime pages are never fetched.
- **Everything else** (covers, genres, studios, episode length, MAL score, links) comes from MyAnimeList through the keyless [Jikan API](https://jikan.moe), cached in `data/mal-cache.json`.
- **Backup source.** When Jikan is unreachable, the sync asks [AniList](https://anilist.co) instead (also free and keyless). AniList entries carry their MAL id, so titles are still keyed by and linked to MAL. See "When Jikan is down" below.
- **Community scores** (what everyone else rates a title, to set my score against) are the MAL score when Jikan has it. While Jikan is down, AniList's community score stands in: it is on the same 1–100 scale and every AniList entry carries its MAL id. `npm run community` keeps them in `data/community.json` for my OglądajAnime list and the titles I added by hand (read from the public `/api/entries`, else from the daily backup; eight small requests for the whole list, refreshed weekly by the daily workflow); the page always names which community a number comes from. The same file holds each cover's main color as AniList gives it, which titles are seasons of one series (`series`, from AniList's relations; see `src/lib/series.ts`), and when the next episodes of a show that is still coming out are due (`airs`).
- **Annotations** (refined score, review, tags, favorite character, best episode) live in a Cloudflare D1 database. The page is built with the annotations that exist at build time and re-checks the API on load, so an edit shows up without a rebuild (for other visitors within a minute).

## Stack

| Part | Choice | Why |
| --- | --- | --- |
| Site | [Astro](https://astro.build) + TypeScript (strict), static output | Plain HTML and CSS, one small script for search, filters and the theme |
| Hosting + API | Cloudflare Pages + Pages Functions | Free, never sleeps, static files and API on one platform |
| Database | Cloudflare D1 (SQLite) | Free, does not pause on inactivity (Supabase's free tier does; Turso would mean a second vendor) |
| Admin sign-in | GitHub OAuth, restricted to one account | No passwords to store. Cloudflare Access is supported as an alternative (see below) |
| Sync | GitHub Actions | Free for public repositories |
| Charts | Hand-written HTML/CSS/SVG | No chart library to download |
| Font | Inter Variable, self-hosted | One family, no third-party font requests |
| Tests | Vitest + Playwright (+ axe) | Unit tests for the data logic, end-to-end smoke tests against the real Pages runtime |

## Updating the list

Three ways, most reliable first:

1. **Export a CSV.** On OglądajAnime open your list, press the export button, put the file in `data/import/` and push. The newest file (by the date in its name) is used. Pushing a CSV starts the sync right away.
2. **Run the sync on your own computer** (`npm run sync`, then commit and push `data/`). From a home connection the public list page loads fine, and it also carries the date added, which the CSV does not have.
3. **Wait for the daily run.** The `Sync anime list` workflow runs every day and asks OglądajAnime for the public list once. At the time of writing OglądajAnime answers GitHub's servers with HTTP 403, so the scheduled run keeps the last known list and only refreshes MAL data. It logs the refusal and never tries to get around it. If OglądajAnime stops refusing, list changes will be picked up daily with no further work.

You can also run it by hand: GitHub → Actions → *Sync anime list* → *Run workflow*, or locally:

```bash
npm run sync               # full run
npm run sync -- --no-oa    # do not contact OglądajAnime, use the CSV
npm run sync -- --offline  # no network at all
npm run sync -- --accept-big-change  # believe the live list even if a lot of it changed at once
npm run community          # community scores, cover colors and series (weekly; add -- --force to refresh now)
```

Notes and hand-added titles are built into the page and the newest ones are loaded from the database after it paints (a row they change fades into its new values). So that this swap is rarely seen, the workflow "Keep the page current" compares the live page with the database every 15 minutes (`scripts/baked-check.ts`, three GETs to the site) and deploys only when they differ, so a change in the admin panel is built in by itself. GitHub often starts such frequent runs late: a few hours is normal. Visitors see the change right away all the same, because the page loads it from the database.

The daily workflow runs `npm run community` right after the sync. If AniList cannot be reached it keeps the previous file and the run still succeeds.

The sync commits `data/anime.json` only when something changed, and then starts the deploy.

**Nothing from outside is believed blindly** (`scripts/lib/check.ts`):

- Every value from Jikan and AniList has to be of the right kind and in a sane range (a year, an episode count, a score, a cover from the two known image hosts). One that is not is refused and what was known before stays.
- A live list in which more than a fifth of the titles is missing, has no score any more or has another status, or that is more than twice as long, is not used: yesterday's list stays. If you really changed that much, run the sync with `--accept-big-change` (on GitHub: *Run workflow* and tick the box).
- Community scores that come back with a fifth of them missing are not used either.
- Before the commit the tests run on the new data and the page is built from it. If that fails, yesterday's data is put back, so it can never stand in the way of the next deploys.

In each case the rest of the run is finished (the copy of my notes, too), and a refused list or a failed build ends the workflow red, so GitHub sends an e-mail that says what was refused.

Status mapping: Oglądam → Watching, Obejrzane → Completed, Planuje → Plan to Watch, Wstrzymane → On Hold, Porzucone → Dropped. OA's "Nie oglądam" (progress without a list status) becomes Completed when every episode is watched, otherwise On Hold.

## Fixing a wrong MAL match

`data/unmatched.md` lists every title that was matched with low confidence or not at all, with the runner-up candidate. A title without a match still links to MyAnimeList, but to a search for its name instead of its page. To fix one, add its OglądajAnime slug (or exact title) and the right MAL id to `data/overrides.json`:

```json
{
  "86-eighty-six-2nd-season": 48569,
  "Some Exact OA Title": 12345,
  "a-title-that-is-not-on-mal": null
}
```

Push the file (this starts the sync) or run `npm run sync`. The MAL id is the number in the MAL URL: `myanimelist.net/anime/48569/...`.

## When Jikan is down

Jikan is a volunteer-run service and has outages. The sync then falls back to AniList for every title it still needs:

- Titles are matched with the same rules and keep their MAL id, so links and annotation keys do not change.
- Covers, genres, studios, episode counts and lengths come from AniList. Its genre list differs a little from MAL's.
- There is no MAL score in that data, so the MAL score column and the "Sort: MAL score" option are hidden until at least one MAL score is known.
- On the first run where Jikan answers again, every entry that only has AniList data is replaced with MAL data, and titles AniList could not match confidently are searched again on Jikan. Nothing needs to be done by hand.

`data/unmatched.md` says how many titles currently use backup data.

## Editing annotations

Open `/admin` and sign in with GitHub. The panel has four tabs.

**Notes and scores.** Search or filter the list, click a title and edit:

- **My score** (1–100): type a number or drag the slider; the tier badge next to it updates as you go. Leave it empty to keep the OglądajAnime score × 10. **No score** under it shows the title with no score at all (the row is marked "no score"); the number is kept for when you untick it. A Plan to Watch title shows no score either way.
- **Status and progress**: the status and the episodes watched. Picking Completed fills in every episode, Plan to Watch sets 0. For a title on your OglądajAnime list the change is kept with your notes, next to what the list said at the time; the page shows your change until the list says something new for that title, and from then on the list wins again (the row is marked "own progress" while your change is in effect). For a title added by hand it changes the title itself.
- **To check**: this filter (with how many) leaves the titles whose status, episodes, score or picks do not fit together, each marked with why: Completed with episodes missing or without a score (unless "No score" is ticked), Plan to Watch with episodes watched, a best episode I have not reached, a character that is only a number. These are for you to fix here.
- **+1**: every row of the list shows how many episodes I have seen, with a button that adds one and saves it, without opening the title. Several clicks in a row are one save, "Undo" takes them back, and if a save fails the row says so and shows the stored number again. The last episode makes a title Completed; a title that was planned, on hold or dropped becomes Watching. The status filter "Watching, on the go" leaves the shows past their first episode.
- **Select several**: tick any number of titles (a tick stays when a search hides its row, and "Select all shown" takes everything the filters leave), pick a status and press Change. It follows the same rules as the editor, saves four titles at a time and can be undone until the next change. The status filter "Watching, episode 0–1" finds the titles that are saved as Watching but not really started.
- **Picks to score**: this filter (with how many) leaves the titles whose favorite character or best episode has no score yet. The row you are working in stays until you close it.
- **Every episode watched** makes a title Completed on the page (and in this panel), whatever status the list gives it: "Watching 24/24" shows as Completed. An unknown episode total changes nothing.
- **Favorite quote or scene**: a line or a moment (up to 300 characters) and, optionally, who says it. The details panel shows it as a quote.
- **Favorite character**: pick one from the cast shown under the field, or type a name (a first name or nickname is enough). The panel gets the cast from AniList in your browser and saves the picture of the character you chose. (It cannot be done on the server: AniList refuses requests from Cloudflare Workers.) The public page shows the picture and the name directly on the row. You can also give the character a score from 1 to 100. One character has one score: picked for several titles, it counts for all of them.
- **Best episode**: pick it from the list of episodes, or type its number and, if you like, its title (the title follows the number until you write your own). The panel gets the episode names from ani.zip in your browser, which knows them per season; AniList stands in when it has none, and there is a link to the episode list on MAL for the rest. The row then shows the number and name as a pill next to the favorite character, and the details panel shows both on cards. Titles with a single episode (films) do not have the field. The episode can have a score of its own, too.
- **Honorable mention**: a checkbox that marks the title in gold (see "Changing the rating system").
- **Tags**: type and press Enter; tags you have used before are offered as one-click suggestions.
- **Review**: shown on the public page as an expandable line.

Save is enabled only when something changed (Ctrl+Enter also saves). "Remove all notes" asks for a second click.

**Score picks.** Every favorite character and every best episode in one list, each with a score box and a slider, so they can be scored without opening the titles one by one. It starts with the ones that have no score yet; untick "Without a score only" to change the others. "Save N scores" saves them together. A character is listed once and has one score, however many titles they are picked for.

**Top 10 order.** The Top 10 is sorted by final score. Where several titles share a score, this tab lets you put them in order with the arrow buttons and save. A title can never be moved above a higher score; change its score for that. "Back to automatic order" removes the manual positions, and ties fall back to date added.

**Add anime.** For a title that is not on your OglądajAnime list. Type at least three letters of its name; the panel searches AniList from your browser and lists the matches (titles already on your list, or already added, are marked and cannot be added twice). Pick one, set the status, episodes watched, an optional score from 1 to 100 and the date, then "Add to my list". It appears on the public page like any other title, with its cover, genres, MAL link and AniList's community score (stored when you add it, then refreshed weekly with the rest). Under "Added by hand" you can change the status and progress of these titles later, or remove one (two clicks; your notes on it are kept). If a title you added by hand later appears on your OglądajAnime list, that entry takes over, the hand-added copy is no longer shown, and the panel says so.

Hand-added titles are stored in the database (`manual_entries`), not in `data/anime.json`, so the sync never touches them.

Annotations are keyed by MAL id (`mal:123`) and also remember the title’s OA slug (`oa:some-slug`), so they survive title changes, removals on OglądajAnime and a change of MAL match (see the next section).

## Your scores and notes are safe

What you set in the admin panel (your own scores, reviews, tags, favorite characters and best episodes with their scores, honorable mentions, Top 10 order, hand-added titles) lives only in the D1 database. Nothing in the sync, the build or a deployment writes to it.

- **The panel never saves blindly.** If the notes cannot be loaded, the panel says so and saving is off, because saving empty fields would wipe them. If a title's notes changed in another tab or on another device since the panel loaded them, the server refuses the save (HTTP 409) and the panel tells you: "Discard changes" shows the newer version, "Save" replaces it with yours. Leaving the panel with unsaved changes asks first.
- **An empty save deletes nothing by accident.** Emptying a title's notes deletes them, so the server takes that only from someone who has seen the stored version; anything else is refused.
- **The site is never published without them.** If the database does not answer while the site is built (it is down, or its free daily limit is used up), the notes come from the page that is live now, else from the daily copy below. Without any of the three the build stops and the site stays as it is (`src/lib/baked-annotations.ts`).
- **Nothing typed is lost.** What you type while a save is on its way stays as the next change to save. When the session has ended, saving says so with a link that signs you in in a new tab; come back and press Save again.
- **A list update never overwrites them.** The sync only refreshes the OglądajAnime data in `data/anime.json`. Your own score always wins over the OglądajAnime score; a title without your own score shows its OglądajAnime score × 10, so changing a score on OglądajAnime updates only those titles.
- **A change of MAL match does not lose them.** Notes are stored under the title’s MAL id and remember its OglądajAnime slug as well. If a later sync matches the title to a different MAL entry (for example when Jikan is back and finds a better match), the notes are found again through the slug. If two list rows ever end up with the same MAL id, the server refuses to overwrite one title’s notes with the other’s (HTTP 409) and the panel stores the second title’s notes under its own slug.
- **There is a daily copy in the repository.** The sync saves all notes and hand-added titles to `data/backup/annotations.json` and `data/backup/entries.json`, so every change is in the Git history. It never replaces a good copy with an empty or much smaller one. Run it by hand with `npm run backup`.

To restore, turn a backup into SQL and run it (it rewrites the backed-up records and leaves others alone):

```bash
npx tsx scripts/restore.ts restore.sql
```

```bash
npx wrangler d1 execute DB --remote --file restore.sql
```

For an older copy, take the file from an earlier commit first: `git show <commit>:data/backup/annotations.json > old.json`, then `npx tsx scripts/restore.ts restore.sql old.json`. A full export of the database is `npx wrangler d1 export DB --remote --output backup.sql`.

## If someone wants to break the site

- **Writing** needs the signed session of the one GitHub account and a request from the site itself; both are checked on the server at every save (`server/auth.ts`).
- **Text is never code.** Titles, notes and names from other services are escaped wherever they are shown, and the Content-Security-Policy allows the site's own files and one known inline script (the theme, in `src/layouts/Layout.astro`). The build stops if it finds any other script in a page (`scripts/postbuild.ts`).
- **Bad data from other services** cannot get into the page or block its updates, see [Updating the list](#updating-the-list).
- **The database's daily limit.** Visitors get a copy of the notes that Cloudflare keeps for a minute (`server/public-read.ts`), so many requests cannot use up the rows the free plan allows per day. Signed in, you always see the database itself, and after a save the next visitor gets the new version.
- **Old versions.** Every deployment stays online at an address of its own, with its old code. The Deploy workflow keeps the newest ten and deletes the rest (`scripts/prune-deployments.ts`).
- **The Cloudflare token** is given only to the steps that talk to Cloudflare. Packages may not run programs while they are installed (`.npmrc`), and the workflows may use only GitHub's own actions (a repository setting).
- **What stays possible:** using up the 100,000 function calls a day. The page then shows the notes it was built with, the panel waits until midnight UTC, and nothing costs anything.
- **To end every session at once** (a lost laptop), set a new `SESSION_SECRET`, see [Admin setup](#admin-setup-github-sign-in). Protect the GitHub and Cloudflare accounts with two-factor sign-in: whoever has the GitHub account has the panel.

## Changing the rating system

Thresholds, tier names and labels are in [`src/config/rating.ts`](src/config/rating.ts). Tier colors are in [`src/styles/tokens.css`](src/styles/tokens.css) as `--tier-<id>-bg`, `-fg` and `-solid`, each defined once for both themes with `light-dark()`. A unit test computes the contrast of every tier in both themes, so a color that is too faint fails the build.

I rate strictly: 50 already means "OK" and most titles land between 50 and 85. So the scale has seventeen tiers, five points wide from S down to F, with room at the bottom to tell "bad" from "garbage" from "unwatchable". Colors run from magenta-violet and violet at the top through blue, teal, green and yellow to red at the bottom.

| Score | Tier | Label |
| --- | --- | --- |
| 95–100 | S+ | Masterpiece (100: Perfect) |
| 90–94 | S | Exceptional |
| 85–89 | A+ | Excellent |
| 80–84 | A | Great |
| 75–79 | B+ | Very good |
| 70–74 | B | Good |
| 65–69 | C+ | Enjoyable |
| 60–64 | C | Decent |
| 55–59 | D+ | Fine |
| 50–54 | D | OK |
| 45–49 | E+ | Mixed |
| 40–44 | E | Weak |
| 35–39 | F+ | Poor |
| 30–34 | F | Bad |
| 20–29 | F− | Awful |
| 10–19 | Z | Garbage |
| 1–9 | Z− | Unwatchable |

The final score is the refined score when set, otherwise the OA score × 10 (OA 1 → Z, 5 → D, 9 → S, 10 → S+). The "+" tiers in between are reached with a refined score (65 → C+). A Plan to Watch title shows no score at all, and neither does one marked "No score" in the admin panel; a refined score on either is kept and shows again once the title is started or the mark is taken off. In the list every badge has the same width, so letters, numbers and labels line up from row to row.

No badge carries icons or glyphs; the top of the scale stands out by finish instead.

**S+** (95–100): the letter block is a violet-to-magenta gradient, the badge has a hairline edge, the cover gets a thin ring, badge and cover have a soft, still glow (smaller than the breathing one of a perfect 100), the row gets a faint band of tint (shorter and paler than a perfect row's), and every nine seconds a faint glint crosses the badge.

**A perfect 100** outshines the rest of S+: the whole badge is filled with the gradient, a brighter glint crosses it every four seconds and its glow slowly breathes; the label reads "Perfect"; a bright point of light runs round a glowing frame on the cover; and the row is tinted. The glint passes under the text, so it never costs contrast. Nothing moves when the system asks for reduced motion. The score and label are in `PERFECT_SCORE` / `PERFECT_LABEL` in `src/config/rating.ts`.

**Honorable mention** is for a title that deserves a nod whatever its tier. Tick "Give this title an honorable mention" in the admin panel and it gets three gold marks: a bookmark hanging from the top of its cover, a thin gold edge on the left of its row, and the words "Honorable mention" centered under its score. The tier badge itself stays as it is. In the Top 10 and on the watching cards the bookmark alone marks it. "Honorable mentions" above the list shows only those.

**Top 10.** The covers of the first three stand on one podium (2 · 1 · 3). The front of each step carries the place in gold, silver or bronze, the title, the score, my favorite character and the best episode, and is tinted with the main color of its cover (from AniList; the violet accent without one). The steps grow with their text and always keep their order. Places 4–10 follow as one row of seven covers with large numbers. On a phone first place stands above the other two, and the row is swiped.

Three tabs pick what the ten are taken from: "All titles", "One per series" (only the best title of each series, with "best of 11" next to its score when more of the series is rated; the same series as in the grouped list) and "Movies". Under them stand the honorable mentions that did not make the Top 10 of all titles, rated ones first; "Show in the list" opens the list with only those. The code is in `src/scripts/top.ts`.

A phone gets the smaller cover file for places 4–10, and for a PNG on second or third place: at that size the difference is hard to see, and the ten covers weigh about a third (`topSizes` in `src/lib/render.ts`).

"Save as picture" next to the heading downloads the Top 10 on the screen (all titles, one per series or movies) as one PNG (1600×1000, dark, titles in the language picked with JP | EN), for places where a link would only show text. The browser draws it from the same data and colors (`src/scripts/top-picture.ts`, loaded on the first click); nothing is sent anywhere.

## What else the page shows

- **Best by genre.** A card for each of eight genres: my three best titles as a hand of cards, my mean score in the genre, a strip that shows how my scores spread over the tiers, and the titles with their scores. Two buttons pick the genres: "Most watched" (the most titles started) or "Rated highest" (my highest mean score, from at least 10 rated titles). Each title shows once: the genres take turns picking their best title that is still free. Pointing at a title brings its cover to the front. A click on a title or a cover opens the details; a click anywhere else on a card shows the full list filtered to that genre, and the count on the card is the number of titles that list will show. The cards are in `src/scripts/genres.ts` and swiped on a phone.
- **Hot takes.** A small chart of how far all my scores are from the community's, in steps of five points, with my mean distance from it. Pointing at a bar tells how many titles it stands for and a click shows them in the list (`?q=gap:-20`); on a phone a tap picks a bar and the link in the sentence leads to the list (`src/scripts/columns.ts`). Below it, the five titles I rate furthest above the community and the five furthest below: a scale from 0 to 100 with both scores and the distance between them filled in. Plan to Watch entries are left out, and so is anything less than five points apart. "All 179" opens the full list sorted by that distance ("Sort: me vs AniList", `?sort=gap`). On a phone the two lists are swiped.
- **Favorite characters.** A ranking by the score I give each character in the admin panel (same scale and tiers as the titles): the top five on cards with the whole portrait, which turn over one after another when the section comes into view, the next ones as numbered rows. The characters without a score follow as round portraits, in one of three orders: from my best-rated titles down, by the number of titles I picked them for, or by name. "Show all" opens the rest. A character picked for several titles appears once; "+1" next to the title, or on the edge of the portrait, opens a small list of all of them, each with its own details. On a phone the cards are swiped.
- **Best episodes.** A ranking of the same kind for the best episode of each title. The top four are frames of a film strip that runs in when the section comes into view: the cover cropped like a video, the number of the episode, and a bar along the edge that shows where in the season it lies. A small chart under it counts how many of my best episodes are the first one, come early, in the middle, late, or are the finale (a tile per episode, a click opens the title). It works like the chart of the hot takes: pointing at a column tells how many episodes it holds, a click next to its tiles shows their titles in the list (`?q=best:finale`), and on a phone a tap picks the column. The next places and the ones not scored yet follow as rows. On a phone the strip is swiped. Only the first entries of both sections are in the page; the rest is rendered when asked for.
- **Full list.** Headings divide the list and stay under the top bar while their part scrolls by: the tier when it is sorted by my score, the first letter by title, ten points at a time by the community's score, and "I rate it higher / lower" by the gap (`listHeads` in `src/lib/query.ts`; a list of fewer than 20 rows has none). At their right end, "Filters" leads back up to the search and the filters. The rows on the screen are drawn first and the others a few per frame (`renderList` in `src/scripts/app.ts`), so a slow phone answers a tap sooner.
- **Filter by tier.** A small bar chart above the list shows how many titles each tier has under the other filters; its columns are the buttons (`?tier=s`), and a second click lets go. "Honorable mentions" next to the number of titles shows only those (`?tier=highlighted`). A click on "Title", "My score" or "Community" over the list sorts by that column, a second one turns the order. Sorted by title, the list goes by the names shown (JP or EN).
- **Community column.** The list has a "Community" column with the community score and my gap to it (+17 green, −12 red), for every title that shows a score. It can be sorted by, by their score or by my gap. Narrow screens leave the column out unless the list is sorted by it; the details panel always has it.
- **Tier list view.** The third view button (next to list and grid) lays every title that passes the filters out as covers in one row per tier, S+ at the top. Filters, search and sorting still apply; `?view=tiers` links straight to it.
- **Draw an anime.** The button under my name deals a card like in a gacha game, from the titles I rate A+ or better (`drawPool` in `src/lib/model.ts`): the page goes dark, a face-down card flies in, light in the color of the tier falls on it, and it turns round to the cover. A click turns it over to my score, the favorite character and the best episode. No title comes twice until all have been drawn. A click during the show skips to the end, "Details" opens the title's panel, and with reduced motion the card is simply there. The code and its styles (`src/scripts/draw.ts`, `src/styles/draw.css`) are fetched when the button is first pointed at or pressed.
- **Foil covers.** With a mouse, the S+ covers of the Top 10, the S+ characters and a drawn S+ card tilt after the pointer and shimmer like a holographic card (`src/scripts/holo.ts`).
- **Details panel.** A click anywhere on a row (or on a title in the Top 10, the watching cards, the genre cards, hot takes or the character gallery) opens a panel with the large cover, score and tier, the community score, status, progress, episode length, genres, favorite character, best episode, favorite quote, tags, review and the MAL link. Escape, the close button or a click outside closes it. This is the only place with the link to MyAnimeList: on the rows and cards it added a stop for the keyboard to every title.
- **A link to one title.** While the panel is open the address says which title it is (`?anime=mal:41457`), so it can be copied, or "Copy link" in the panel used. Opening such a link opens the panel. The open panel is its own step in the browser history, so Back (the gesture on a phone) closes it instead of leaving the page, and Forward opens it again.
- **Link previews.** "Copy link" gives a shorter address, `/a/41457/`. Pasted on Discord and the like it shows the cover, my score, the status, the favorite character and the best episode; opened, it goes to the title's panel. Each title has such a page, made at build time (`src/pages/a/[id].astro`), so the preview is as fresh as the last build. The address in the address bar (`?anime=…`) works as well, but shows the general preview of the site.
- **Group seasons.** The button above the list (list view) folds the seasons, films and specials of a series into one row: the first title in the current order, then "+9 more from this series" with the average score. Search, filters and sorting apply as usual; `?group=1` links straight to it. The choice made with the button is remembered in the browser.
- **When the list data does not load**, the page tries twice more, then says so at the bottom with a "Try again" button.
- **Straight to the list.** "Browse all N titles" under the name jumps to the list. On phones the section links scroll sideways, fade out at the edge while there is more, and start with "List".
- **The header leads on.** Each of its six numbers is a link to what it counts: the list with that filter, "Currently watching", "Where the time went" or the scale. The line above a number shows its share (the first one: the whole list by status). The menu marks the section on the screen; on a phone, where it is a row to swipe, the marked link stays in sight (`src/scripts/menu.ts`). The magnifier goes to the search from anywhere, like the "/" key.
- **How I rate.** The "Scores by tier" chart names the scores each tier covers (S+ 95–100 … Z− 1–9); the mean score in the header links to it. Every rated title is a tile there, in the main color of its cover, best score first (gray when no color is known). With a mouse, a tile shows its title and score, and a click opens its details.
- **Charts that answer each other.** Pick a tier, a genre, a format, a year of release or a studio, and it becomes the lens for all charts: its titles stay lit, the rest steps back, and every number counts only them ("how do my scores for 2024 spread, which genres were those?"). A line under the top bar sums it up (titles, my mean score, hours) and "Show in the list" opens the full list with exactly those titles. A second click, or the ×, lets go. Genres and studios can be ordered by the number of titles or by my mean (from 10 and 4 rated titles). "Years" has a column per year with a tile per title; on a phone, a finger drawn along it runs through the years. "Where the time went" adds up the hours of a series, seasons and films together. All of it counts the titles I have started. The counting and the HTML are in `src/lib/charts.ts`; `src/scripts/charts.ts` is fetched once the section comes near the screen.
- **Currently watching** gives every show the same card, since several run side by side: the next episode, a tick for each episode (my best one so far in gold; a show of more than 30 gets a plain bar), and how many episodes and how much time are left. Four tabs split them up: "On the go" (past the first episode), "Nearly done" (three episodes or fewer to go), "Just started" (one episode seen) and "Not started" (none yet). The soonest finished come first; the menu next to the tabs orders them by the community's score, the year or the title instead. While the next episode of a show is not out yet, its card says when it airs. The arrows turn a page for the mouse, a phone swipes, and the number says which page it is. The groups come from `watchGroups` in `src/lib/model.ts`, the tabs and pages from `src/scripts/watching.ts`.
- **Search** ignores dashes and other punctuation: "Eighty-Six", "eighty six" and "86: Eighty Six" find each other. When nothing on the list matches exactly, it shows close matches instead and says so ("No exact match for “atack on titan”: 4 close matches"): a word of 4–7 letters may have one typo, a longer one two, and a swap of two letters counts as one (`searchList` in `src/lib/query.ts`). When only the other filters keep the list empty, it says how many titles match on the whole list, and a button shows them. It looks through titles, my favorite characters, studios and tags. A year written out ("2016") finds what came out then; `studio:MAPPA`, `studio:"A-1 Pictures"` and `year:2016` ask for exactly that, and `gap:-20` for the titles I score about 20 points below the community (18 to 22).
- **English titles.** The JP | EN switch next to the theme button shows the English title wherever there is one (the romaji one moves to the line under it), and is remembered; the half in use is filled. The admin panel has the same switch, and the two share the choice. Both are in the page, so switching never redraws or flashes it.
- **Show all.** The list grows by a page as it is scrolled; "Show all" puts every matching title on the page at once.
- **Links to a section** (`…#list`) stay on that section while the page finishes loading, until you scroll yourself.
- **Pictures that fail to load.** A cover turns into a block in its own main color (violet when AniList gives none) with the first letter of the title; a character picture turns into a circle with the first letter of the name; the faint covers behind the header simply leave a gap.
- **Back to top.** The button shows only while you scroll up, so it never sits on what is at the right edge.
- **Closing a panel** puts the page back exactly where it was, even when the address still has an older `#section`.
- **Status tabs** count the titles each would show with the search and the other filters as they are. On phones they fade out at the right edge while more are hidden there, and in the list each row's status shrinks to its colored dot beside the episodes.
- **Grids fill their rows:** genre cards go four to a row (a phone swipes them), and places 4–10 of the Top 10 take one row of seven. A jump from the menu lands on the section's title, just under the header.
- **Header numbers** count up for the eye only: screen readers are given the final values at once.
- **Footer date.** "Updated" is the newest of the OglądajAnime list, my notes and my hand-added titles; when the list is older, its own date (`listDate` in `data/sync-meta.json`: the day it was last read, or the date in the CSV's name) is named next to it. An unknown episode count shows as "TBA". The top-genre number counts Plan to Watch too, so the header names how many of them are planned ("219 titles (4 planned)"); the genre chart counts only started titles.
- **Small screens.** Up to 800 px wide the section links are a row of pills under the name that scrolls sideways. On touch screens the small buttons of the bar take taps a little outside what is drawn.
- **Footer.** It names the sources really in use (AniList alone while Jikan is down) and where the cover images load from.
- **Motion.** Cards lift slightly under the pointer, the panel fades in, and the Top 10, genre cards, hot takes, characters and charts settle into place as they scroll in (movement only, never fading, so nothing is ever hidden). When the page opens, the header numbers count up from zero. The podium rises out of the floor the first time it comes into view, covers and all, third place first and first place last. The covers of each genre lie in a pile and are spread the first time they come into view, and again when the genres change. In the hot takes the bars of the chart grow and my score moves away from the community's, once. The highlight behind the status tabs slides to the tab that was clicked. After a change of sort, status or filter, the rows on screen that stay glide to their new places (not while typing in the search). When the view changes, the covers on screen fly to their new places and sizes. Switching to the tier list also brings its rows in one after another. The tiles of "Scores by tier" draw in from the left, once. Opening a title's details flies its cover from the row into the panel, and back on closing. The gold bookmark of an honorable mention swings under the pointer. All of it is off when the system asks for reduced motion; the pieces that run once live in `src/scripts/motion.ts`.
- **Look.** Page and section titles, genre card names, chart titles and the hot takes columns are set in Outfit (self-hosted, like Inter), each section title with a short violet bar. The page scrollbar is thin and violet. Statuses in the list are tinted pills. A character's portrait ring takes the main color of their title's cover, and hovering a character shows every title they were picked for in full. On phones the section links sit in a second row of pills that scrolls sideways. A round button in the corner goes back to the top once the header is out of sight, and the footer signs off with the avatar.
- **Background glow.** A soft violet light behind the header and the Top 10, and a faint grain. It is one self-contained block at the end of `src/styles/global.css` (“Background glow”): delete that block to go back to the plain background.

## Performance

The page keeps its effects but makes them cheap:

- **Endless effects run only on screen.** The S+ glint, the perfect glow and ring and the drifting header covers pause while their element is off screen and continue in step when it is back (`runOnlyOnScreen` in `src/scripts/motion.ts`). Dozens of them running out of sight made scrolling stutter.
- **Only opacity and transform move.** The perfect ring turns a square under a frame-shaped mask (`.cover-ring`) instead of changing a gradient's angle, and the breathing glow fades between its smallest and largest shadow on two layers instead of changing `box-shadow`. Both look the same and run on the graphics card, without repainting the page on every frame. Keep it that way when adding motion.
- **The cover flight is a plain animation, not a view transition.** A copy of the panel's cover, shown as a popover above everything, moves and scales from the row into the panel while the panel fades (`fly()` in `src/scripts/app.ts`). A view transition looked the same but first took a picture of the whole page, which froze it for 50–130 ms at every click.
- **One letter, one small font file.** Only the "ą" of OglądajAnime needs Inter's extended Latin set, so that letter has its own 2 KB file instead of the package's 84 KB one (`src/styles/fonts.css`, which also says how it was cut).
- **Loading.** The header covers that are on screen first load without waiting. The stylesheet is inlined into the page, the list data is preloaded with the page, and the newest notes are requested at once, alongside it.
- **The page and its data always match.** The build gives the list data an address made from its content (`/_astro/data.<hash>.json`, see `scripts/postbuild.ts`), so after a deploy a browser cannot pair the new page with the old list it still had, and an unchanged list is not downloaded again. `/data.json` holds the same for the admin panel and the tools, and is never kept.

Measured on a phone-like setup (4× slower CPU): scrolling went from about 21 to 60 frames a second, and the idle page went from keeping the main thread fully busy to almost nothing.

## Local development

```bash
npm install
npm run dev                # Astro dev server (no API)
npm run build              # static build into dist/
npm run db:migrate:local   # create the local D1 database
npm run pages:dev          # dist/ + Pages Functions + local D1 on http://localhost:8788
npm test                   # unit tests
npm run test:e2e           # builds, starts wrangler, runs Playwright
npm run check              # type check
```

For `/admin` locally, copy `.dev.vars.example` to `.dev.vars` and fill it in.

## Deployment

One-time setup:

1. **D1 database**: `npx wrangler login`, then `npx wrangler d1 create axo86-annotations`. Copy the printed `database_id` into `wrangler.toml`, then `npm run db:migrate`.
2. **Pages project**: Cloudflare dashboard → Workers & Pages → Create → at the bottom, "Looking to deploy Pages? Get started" → Import an existing Git repository → pick this repository. Project name `axo86`, build command `npm run build`, output directory `dist`. The D1 binding and `ADMIN_GITHUB_ID` are read from `wrangler.toml`.
3. **Deploy token**: the `Deploy` workflow builds the site in GitHub Actions and uploads it with wrangler, on every push to `main` and after every sync that changed the data. It needs two repository secrets:
   - `CLOUDFLARE_API_TOKEN`: Cloudflare dashboard → My Profile → API Tokens → Create Token → Custom token → permission *Account · Cloudflare Pages · Edit*.
   - `CLOUDFLARE_ACCOUNT_ID`: the account id shown on the Workers & Pages overview.

   Set them with `gh secret set CLOUDFLARE_API_TOKEN` and `gh secret set CLOUDFLARE_ACCOUNT_ID` (each prompts for the value). Until they are set the workflow only prints a warning.
4. **Admin sign-in**: see the next section.

After that, every push to `main` and every data change deploys. Cloudflare's own Git-triggered builds are not relied on: in this project they did not start on push, and the workflow makes the deploy visible next to the sync that caused it.

### Admin setup (GitHub sign-in)

1. GitHub → Settings → Developer settings → OAuth Apps → *New OAuth App*.
   - Homepage URL: `https://axo86.pages.dev`
   - Authorization callback URL: `https://axo86.pages.dev/api/auth/callback`
2. Copy the Client ID, generate a client secret.
3. Store the three secrets in the Pages project (each command prompts for the value, nothing is written to the repository):

```bash
npx wrangler pages secret put GITHUB_CLIENT_ID --project-name axo86
npx wrangler pages secret put GITHUB_CLIENT_SECRET --project-name axo86
npx wrangler pages secret put SESSION_SECRET --project-name axo86
```

For `SESSION_SECRET` use any long random string, for example the output of `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`.

Only the GitHub account whose numeric id equals `ADMIN_GITHUB_ID` in `wrangler.toml` can sign in. The session is a signed, HttpOnly, `__Host-` cookie that lasts 7 days. Using the panel prolongs it (at most once a day), up to 90 days after the sign-in. The server checks it on `/admin` and on every write; writes also require a same-origin request. Until the secrets are set, `/admin` and the write API refuse everything.

### Alternative: Cloudflare Access

If you prefer Cloudflare Access (Zero Trust), create an Access application covering `/admin` and `/api/annotations/*` and set `ACCESS_TEAM_DOMAIN` (for example `your-team.cloudflareaccess.com`) and `ACCESS_AUD` (the application's audience tag). When both are set, the API verifies the Access JWT on every request instead of using GitHub sign-in. Note that enabling Zero Trust may ask for a payment method even on the free plan, which is why GitHub sign-in is the default here.

## Environment variables and secrets

| Name | Where | Secret | Purpose |
| --- | --- | --- | --- |
| `SESSION_SECRET` | Pages secret | yes | Signs the admin session cookie |
| `GITHUB_CLIENT_ID` | Pages secret | no, but kept with the others | GitHub OAuth app id |
| `GITHUB_CLIENT_SECRET` | Pages secret | yes | GitHub OAuth app secret |
| `ADMIN_GITHUB_ID` | `wrangler.toml` `[vars]` | no | Numeric id of the GitHub account allowed to sign in |
| `CLOUDFLARE_API_TOKEN` | GitHub repository secret | yes | Lets the Deploy workflow upload to Cloudflare Pages (Pages: Edit only) |
| `CLOUDFLARE_ACCOUNT_ID` | GitHub repository secret | no, but kept out of the public repo | Which Cloudflare account to deploy to |
| `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD` | Pages variables | no | Only for the Cloudflare Access alternative |
| `BAKE_ANNOTATIONS` | build environment | no | Set to `0` to build without any notes (used by the tests) |
| `DB` | `wrangler.toml` D1 binding | no | The database: annotations and hand-added titles |

The sync itself needs no secrets: it uses the built-in `GITHUB_TOKEN` to commit. No secret is ever committed; `.dev.vars` and `.env*` are git-ignored.

## Free tiers used

Limits as published at the time of writing. This site uses a tiny fraction of each.

| Service | Used for | Free limit | Card needed | Pauses when idle |
| --- | --- | --- | --- | --- |
| Cloudflare Pages | Hosting, `*.pages.dev` subdomain | Unlimited static requests and bandwidth, 500 builds per month | No | No |
| Cloudflare Pages Functions | Annotations API, sign-in | 100,000 requests per day | No | No |
| Cloudflare D1 | Annotations | 5 GB storage, 5 million rows read and 100,000 rows written per day | No | No |
| GitHub (public repository) | Code, Actions | Actions minutes are free for public repositories | No | Scheduled workflows are switched off after 60 days without repository activity |
| GitHub OAuth app | Admin sign-in | Free | No | No |
| Jikan API | MAL metadata | No key; 3 requests per second, 60 per minute | No | No |
| AniList API | Backup metadata when Jikan is down; community scores and cover colors; favorite character pictures | No key; 90 requests per minute (30 while AniList runs in its degraded mode) | No | No |
| ani.zip | Episode names in the admin panel (one request per title opened there) | No key; no published limit | No | No |
| MyAnimeList CDN, AniList CDN | Cover images | Hot-linked, lazy-loaded | No | No |

About the 60-day rule: the sync makes a small "heartbeat" commit to `data/sync-meta.json` when nothing else has changed for 30 days, so the schedule stays active on its own.

## Project layout

```
data/            import/ (CSV exports), anime.json, mal-cache.json, community.json, overrides.json, unmatched.md, sync-meta.json, backup/ (daily copy of my notes)
scripts/         sync.ts and its parsers, community.ts, matcher, Jikan and AniList clients; postbuild.ts (security headers, address of the list data); screenshot helpers
src/config/      rating.ts (tiers), site.ts
src/lib/         shared model, filtering, HTML templates used by both the build and the browser
src/pages/       index.astro, admin.astro, 404.astro, data.json.ts
src/styles/      tokens.css (OKLCH design tokens), global.css
functions/       Cloudflare Pages Functions: /api/annotations, /api/entries, /api/auth/*, /admin gate
server/          auth and database code used by the functions
migrations/      D1 schema
tests/           unit/ (Vitest), e2e/ (Playwright)
```

## Decorative motifs

Three original, abstract SVG motifs, each drawn from simple geometry and themed through `currentColor`:

- **Sunrise** as the logo and favicon, after *Akatsuki no Yona*.
- **Woven threads** as section dividers, after *Maquia*.
- **Spider lily** for empty states, after *86: Eighty Six*.

The motifs use no character likenesses, logos or official artwork. Separately, covers from my list move behind the header (the same MAL / AniList images used in the list). On a computer they make a tilted wall of three rows: my Top 10 in the middle, places 11–34 above and below, flowing against each other in seamless loops. The outer rows fly in from the depth when the page opens, and the wall leans a few degrees after the mouse. The covers are faint behind the text and nearly gone behind the numbers, so the header stays readable even over a white cover. On narrow screens (under 960 px) the Top 10 runs as a strip across the top instead, and with reduced motion everything stands still. The page arrives with the Top 10 row only; `src/scripts/wall.ts` adds the rest once the page has loaded, and not at all when the browser asks to save data.

The round picture next to the name is my avatar, [`public/avatar.webp`](public/avatar.webp) (192 px, also used in the social preview image). The theme is black and violet in dark mode and white and violet in light mode; the colors are OKLCH tokens in `src/styles/tokens.css`.
