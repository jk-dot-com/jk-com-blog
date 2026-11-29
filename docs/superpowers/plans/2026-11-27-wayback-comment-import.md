# Wayback Comment Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show the old blog's reader comments and verified trackbacks on their posts.

**Architecture:** Offline Node scripts parse the archived HTML, verify trackbacks, and write a SQL file plus a report. After the author reviews the report, `wrangler d1 execute --remote` applies the SQL. No site code changes.

**Tech Stack:** Node (CommonJS), `linkedom` (already installed), `node:test`, wrangler, D1.

**Spec:** `docs/superpowers/specs/2026-11-27-wayback-comment-import-design.md`

## Global Constraints

- No new dependencies. No changes to page code, comment settings or post content.
- Rows: `collection='posts'`, `author_email=''`, `author_user_id`/`ip_hash`/`user_agent` NULL, `status='approved'`, `moderation_metadata='{"source":"wayback"}'`.
- `created_at` and `updated_at` use ISO form `YYYY-MM-DDTHH:MM:SS.000Z`. Archive times carry no zone; keep the clock time as written.
- Ids are deterministic and inserts are `INSERT OR IGNORE`.
- Nothing is written to the remote database before the author approves the report.
- Inputs and outputs live in `$WAYBACK_DATA/comments/` or `data/comments/` (gitignored). Raw HTML is untrusted: parse it, never execute it.

## Review Focus

- The same comment in several snapshots, one copy truncated: appears once, longest body wins.
- Non-comment markup (`div.comments` wrappers, `.commentText.livepreview`, comment forms, "no comments"): yields nothing.
- Quotes, newlines, non-ASCII and `;` in names or bodies: survive SQL round trip exactly.
- Trackback URL that is dead, parked, private-network or non-HTTP: not verified, never crashes the run.
- A page that matches no post, or two: reported, never guessed.

## Files

- Create `scripts/wayback/comments-parse.js`: HTML to records, matching, dedupe (pure).
- Create `scripts/wayback/trackbacks.js`: verification.
- Create `scripts/wayback/comments.js`: CLI, report, SQL.
- Create `scripts/wayback/comments.test.js`: all tests.
- Modify `scripts/wayback/README.md`, `.gitignore` (add `scripts/wayback/data/comments/`).

Work on a branch, not `main` (a push to `main` deploys). All commands run in `scripts/wayback`.

---

### Task 1: Parse, match, dedupe

**Files:** Create `comments-parse.js`, `comments.test.js`.

**Interfaces (Produces):**
- `parseComments(html: string) -> {layout, items: Raw[]}`; `layout` is `'cs2007' | 'cstable' | 'dottext' | 'cs11' | null`.
  `Raw = {sourceId: string|null, kind: 'comment'|'trackback', author, authorUrl: string|null, title: string, date: string|null, body: string}`
- `matchPost(pageUrl: string, html: string, posts) -> {slug} | {reason: 'unmatched'|'ambiguous'}`
- `dedupe(items: (Raw & {slug})[]) -> same[]`

| layout | item | name / date / body |
|---|---|---|
| `cs2007` | `.CommonCommentArea` | `.CommonMessageHeader strong a` or first `strong`; trackback title is the second `strong`; `.CommonMessageDate` (`on 02-09-2005 1:02 AM`, month first); body is the sibling content after the date |
| `cstable` | `#comments td.CommentContent` | `.CommentTitle a`; `.CommentFooter` (`January 23, 2004 9:54 AM`); `.CommentText` |
| `dottext` | `dl.comments` `dt` + following `dd` (classes `comment`, `owner`) | last link in `dt`, else the text before `said:`; `.commentsfooter` date; `dd` minus footer |
| `cs11` | `div.comments` having `.commentPostSub` | `.commentPostSub a` and the date before `by`; `.postComment span` title; `.bodyPost` |

- Trackback: the name link has `title="TrackBack"`. Its URL is the `href`; for `/utility/Redirect.aspx?U=` decode `U`.
- `sourceId` comes from the permalink `#1015` or `<a name="1015">` when present.
- Body: `<br>` and block ends become newlines; entities decoded; each link whose text isn't its URL becomes `text (url)`; relative URLs resolve against `http://jaysonknight.com`.
- Matching, first hit wins: URL path (case-insensitive, no host, port or query) in `post.oldPaths`; then the numeric `<id>.aspx` basename against ids in `oldPaths`. A `.Text` page can mix comments from several posts (the sample has permalinks to different posts), so match each item by its own permalink path when it has one, and by the page otherwise.
- Page URL: `wb3/N.html.meta` `url`. For `wb/*.html`, compare the filename with `oldPaths` and `url` sanitised by `s.replace(/[^a-z0-9]/gi,'_').slice(-120)`.
- Dedupe key: `slug` + `sourceId`; without an id, `slug` + author + date + kind + (trackback URL). Merge copies with and without an id on that fallback key. Keep the longest body.

- [ ] **Step 1: Write failing tests.** One fixture per layout, trimmed from a real snapshot, as inline strings. Assert for each: `layout`, item count, and exact `author`, `date`, `kind`, `body`. Required cases:
  - `cs2007`: `author:'TrackBack'`, `kind:'trackback'`, `authorUrl:'http://meandering-blog.com/archive/2005/02/08/742.aspx'`, `title:'re: .Text to CS migration'`, `date:'2005-02-09T01:11:00.000Z'`
  - `cstable`: `authorUrl:'http://hdconsultants.us/archive/2004/01/24/401.aspx'`, `date:'2004-01-25T03:47:00.000Z'`
  - `dottext`: a linked and an unlinked name (`RichB`); body link renders as the plain URL once
  - `cs11`: `sourceId:'1015'`; `12:06 AM` gives hour `00`
  - livepreview and comment-form markup: `items: []`
  - `matchPost` hit by path with `:80`, hit by id for `/0001/01/01/<id>.aspx`, `unmatched`, `ambiguous`
  - `dedupe`: truncated plus full copy gives one item with the full body
- [ ] **Step 2:** `node --test comments.test.js` fails (module missing).
- [ ] **Step 3:** Implement. Reuse `decodeCS`/`clean` from `convert.js` where they fit.
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5:** Commit `Parse archived blog comments`.

### Task 2: Verify trackbacks

**Files:** Create `trackbacks.js`; extend `comments.test.js`.

**Interfaces:**
- Consumes: `Raw`, `matchPost`.
- Produces: `linksToPost(html, pageUrl, post) -> boolean`
- `verifyTrackback(item, post, posts, fetcher) -> Promise<{status:'verified', url, via:'live'|'wayback'|'own'} | {status:'no-link'|'lookup-failed'|'bad-url', detail}>`, where `fetcher(url) -> Promise<{status, finalUrl, text}>`.

Rules:
- A link counts only if an `a[href]` (after stripping any Wayback prefix and Redirect.aspx wrapper) is on `jaysonknight.com` or `blog.jaysonknight.com` and its path equals one of the post's `oldPaths` or `/posts/<slug>`, or its numeric id matches. A home page or archive-list link doesn't count.
- Source on the author's own hosts: resolve to its imported post and check that post's body links locally; return the current `/posts/<slug>` URL (`via:'own'`). If it isn't among the imported posts, continue to the Wayback check.
- Live first. Otherwise the Wayback snapshot closest to the trackback date: `https://web.archive.org/web/<yyyymmdd>id_/<url>` (follows to the nearest capture). Return the final snapshot URL without `id_`.
- Wayback 404 means `no-link`. Timeout (20 s), 429 or 5xx is retried 3 times with backoff, then `lookup-failed`. If Wayback fails that way, the result is `lookup-failed`, not `no-link`.
- The real fetcher accepts only http(s), rejects hosts that resolve to loopback, private or link-local addresses (checked again on every redirect), and reads at most 2 MB. Send a generic `User-Agent` with no personal details.
- Cache definitive results by URL and slug in `data/comments/trackback-cache.json`; never cache `lookup-failed`.

- [ ] **Step 1: Write failing tests** with a fake fetcher: live link gives `verified/live`; live parked page plus linking snapshot gives `verified/wayback`; home-page link only gives `no-link`; repeated 429 gives `lookup-failed`; `javascript:`, `http://127.0.0.1/`, `http://10.0.0.1/` give `bad-url` with no fetch; own-blog source gives `own`.
- [ ] **Step 2:** Run; they fail.
- [ ] **Step 3:** Implement. Run lookups one at a time with at least 1 s between Wayback requests.
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5:** Commit `Verify archived trackbacks`.

### Task 3: Dry run, report and SQL

**Files:** Create `comments.js`; modify `README.md`, `.gitignore`; extend the tests.

**Interfaces:**
- Consumes: Tasks 1 and 2; `data/out2/_all.json`; `_state.json` `posts[slug]` as `content_id`.
- Produces: `toRow(item, contentId) -> object`, `toSql(rows) -> string`; files `comments.sql`, `report.md`, `rows.json` in `data/comments/`.

Rules:
- `id` is `wb_` + first 24 hex of SHA-256 of the dedupe key.
- `parent_id` is always NULL unless an archived layout shows an explicit reply link; if one does, record the evidence in the report. (`re:` titles are not evidence.)
- Trackback row: `author_name` is the source hostname (old layouts give the literal "TrackBack" or the wrong name); `body` is title, excerpt and verified URL, empty parts omitted, newline-separated.
- A comment with an empty body, name or unparseable date is dropped with that reason.
- Spam: drop, with reason, comments with 5 or more links, or pharma/casino/porn keyword hits with a link. Don't guess further.
- SQL: one `INSERT OR IGNORE` per row, strings quoted by doubling `'`; no `BEGIN`/`COMMIT` (D1 rejects them). Split into several files if one exceeds wrangler's limits; a single row over 90 KB is dropped and reported.
- Report: totals by kind; per layout; unmatched/ambiguous pages; drops with reasons; trackbacks verified (by `via`), `no-link` and `lookup-failed` listed separately; pages with comment markup but no items; suspected truncation (non-trackback body ending in `…` or `...`, or mid-word); 15 sample rows. Posts or slugs missing from `_state.json` are listed.
- The script has no remote-write option.

- [ ] **Step 1: Write failing tests:** `toRow` gives the Global Constraints values exactly, and the same id on a second call; `toSql` for author `O'Brien` and body `a;\n"b" é` loaded into `node:sqlite` `DatabaseSync(':memory:')` reads back identical, and running it twice leaves one row.
- [ ] **Step 2:** Run; they fail.
- [ ] **Step 3:** Implement. Document in the README: unzip `wayback-raw-snapshots.zip` into `data/comments/raw/`, run `node comments.js`, apply, undo.
- [ ] **Step 4:** Tests pass.
- [ ] **Step 5:** Run `node comments.js` on the real archive. Expected: report written, no crashes. Open every "markup but no items" page group and at least 3 parsed pages per layout against the raw HTML. Fix parser gaps (add a fixture for each) and rerun.
- [ ] **Step 6:** Apply the SQL to a scratch copy of the schema in `node:sqlite`; the row count equals the report total.
- [ ] **Step 7:** Commit `Add archived comment import dry run`.

### Task 4: Review and live import

- [ ] **Step 1: STOP.** Give the author `report.md`. Continue only after explicit approval of the live write.
- [ ] **Step 2:** Confirm `SELECT count(*) FROM _emdash_comments` and note it. Record a D1 Time Travel bookmark: `pnpm exec wrangler d1 time-travel info my-emdash-site`.
- [ ] **Step 3:** From the repo root: `pnpm exec wrangler d1 execute my-emdash-site --remote --file scripts/wayback/data/comments/comments.sql` (each part, if split).
- [ ] **Step 4:** Verify `SELECT count(*) FROM _emdash_comments WHERE json_extract(moderation_metadata,'$.source')='wayback'` equals the report total.
- [ ] **Step 5:** Check three posts (most comments, one with a trackback, one non-ASCII): count, order, names, dates, body text. Allow for page caching. Ask the author to confirm the admin comment list loads.
- [ ] **Step 6:** If anything is wrong, run the spec's undo `DELETE` and report.
