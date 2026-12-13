# Backlink tracker

This note explains how the backlink list works, so you can find it again.

## What it is

`ops/queue/backlinks.csv` holds the list of sites where you can get a link to
your utility tools site. Each row also lives in the same SQLite database as the
tools and blog posts: `ops/queue/queue.db`, table `backlinks`.

- 237 sites: 210 dofollow, 9 mixed (check each one), 18 nofollow.
- `link_type` says what the table row claims. Always check the live page: open
  the page, inspect the link, and read its `rel`. `nofollow`, `ugc` or
  `sponsored` means the link gives no ranking value.
- DR numbers are rough Ahrefs values. They change every month.

## Open the page

```bash
cd ops/queue
python queue.py ui
```

Then open <http://127.0.0.1:8765/backlinks>. The queue dashboard has a tab
that links to it.

The page has a stats row, a progress bar, a search box, and filters for status,
link type and category. The table shows one short row per site:

| Column | Use |
| --- | --- |
| ID | Site ID, for example `L233` |
| Site | Site name, category, DR and `link_type` |
| Status | Site status: `todo`, `in_progress`, `done`, `skipped` |
| Posts | Posts marked done, out of all posts on that site |
| Updated | Time of the last change |

Click a row to open its details. The details hold the site fields (name, URL,
submit page, DR, category, link type, status, requirements, notes) and one
card for every post you publish on that site. A site can have many posts: a
listing, a profile, a comment and a blog post all live side by side.

Each post card has its own title, live URL, target page, `rel` check, status
and notes. Delete a post with the Delete button on its card.

The posts live in the `backlink_posts` table, one row per post:
`L233-P1`, `L233-P2`, and so on.

Saving is automatic. A dropdown saves at once. A text field saves 700 ms after
the last key press, or at once when you click away. A small toast says
`Saved L001`.

Clearing a text field and leaving it empty erases the stored value.

## Command line

```bash
cd ops/queue

python queue.py backlink-list                       # all rows as JSON
python queue.py backlink-list --status todo --link-type dofollow
python queue.py backlink-list --category launch --search indie

python queue.py backlink-update L001 --status done \
  --post-title "My tool on X" --post-url https://x.com/my-post \
  --target-url /tools/my-tool --rel noopener --note "Live, dofollow"

python queue.py backlink-update L001 --submit-url https://example.com/new-form
python queue.py backlink-add --site "New Dir" --url https://newdir.com \
  --submit-url https://newdir.com/submit --dr 55 --category tool-directory
python queue.py backlink-delete L999
python queue.py backlink-stats

# One site, many posts
python queue.py backlink-list --search facebook   # shows each site with its posts
python queue.py backlink-post-add L001 --title "My listing" \
  --url https://example.com/my-listing --target-url /tools/my-tool \
  --rel noopener --status done
python queue.py backlink-post-update L001-P1 --backlink-id L001 --status done
python queue.py backlink-post-delete L001-P2 --backlink-id L001
```

- `--note` appends `YYYY-MM-DD: text`. `--notes` replaces all notes.
- A blank CLI value means "keep the old value". The web page can clear fields;
  the CLI cannot.
- IDs are stable (`L001`, `L002`, ...). Seeding matches on URL, so new CSV rows
  get new IDs and old IDs do not move.

## Add a new site

1. Add a row at the end of `ops/queue/backlinks.csv` with the columns
   `site_name,url,submit_url,dr,category,link_type,requirements`.
2. Run `python queue.py backlink-seed`. Only new URLs are added.

## Check done on 12 Dec 2026

- Duplicate domains: none.
- 476 links checked (site URL and submit URL for each row):
  357 answered 200–399.
- 76 answered 403 and 12 answered 429: these sites block automatic checks, not
  proof that the page is dead. Open them by hand.
- 14 answered 404, 15 did not answer on the first try. A slower second check
  showed that most of the timeouts were temporary.
- Fixed submit links: Indie Dev Tools (`/add-tool`), TheSaaSDirectory
  (`/create-listing/`), PRLog (`/submit-free-press-release.html`), FileHorse
  (`/submit/`), Crozdesk (`vendor.revleads.com/user/signup`), Dreevoo
  (`http://dreevoo.com/contribute_link.php`), Futurepedia (paid only now).
- Removed Alltop: the site no longer accepts submissions.
- Telegraph and Rentry did not answer from this network. They work in general,
  so they stay on the list with a note.

## Problems and fixes

- Two servers on port 8765: Windows lets a second socket bind a used port, so
  an old server answered and the new pages gave 404. `serve_ui` now refuses to
  start when the port is busy and prints a clear message.
- Clearing a note did nothing: the update code treated a blank value as "keep
  the old value". The web API now passes `clear_blank=True`.
- Text edits were lost when you clicked a filter before leaving the field. The
  page now saves while you type and flushes pending saves before a reload.
- The queue dashboard showed no tools and no details. The prompt template
  inside the page script held two raw backticks. They ended the template early
  and stopped the whole script, so the table never loaded. Both are escaped
  now. Keep backticks inside `EXACT_ORIGINAL_PROMPT` escaped as `\``.
- The backlink page used to edit values inside table columns. It now opens one
  detail panel per site, and each site can hold many posts, so all posts on one
  site stay together.
- The posts table is created on first start. Old single-post values move into
  the first post card of their site, so no earlier work is lost.
