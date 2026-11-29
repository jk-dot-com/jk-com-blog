# Import old reader comments

**Intent:** show the old blog's reader comments on their posts.

## Approaches

1. **Import into EmDash's comment table (chosen).** Native display and admin moderation; needs a direct D1 write.
2. Separate read-only archive in R2. No database write and could keep commenter links, but needs new page code and has no admin moderation.

## Design

- **Source:** `wayback-raw-snapshots.zip` in R2 `jk-blog-wayback-archive`, extracted outside the repo.
- **Script:** `scripts/wayback/comments.js` parses each archived page layout (`linkedom`, already installed),
  matches pages to posts by old URL (`data/out2/_all.json`) and to EmDash ids (`data/out2/_state.json`),
  and removes duplicates across snapshots of the same post, keeping the most complete copy.
- **Keep:** reader comments and the author's replies, with original name and date.
- **Trackbacks and pingbacks:** keep only verified ones. Verified means the source page, either live or in a
  Wayback snapshot (preferring one near the trackback date), contains a link to that post's old or current URL.
  A domain that is merely online does not count, because expired domains get reused. The imported body is the
  excerpt plus the verified address (live URL if it passed, otherwise the snapshot URL). Unverified ones are left
  out and listed with the reason; a lookup that failed (rate limit, timeout) is retried and reported separately
  from a page that has no link. Self-trackbacks from the author's own posts follow the same rule.
- **Drop:** spam. Commenter name links are dropped.
- **Body:** plain text with line breaks. Each body link stays visible as its plain web address.
- **Fields:** `author_email` is empty, `author_user_id`, `ip_hash` and `user_agent` are null, `status` is `approved`.
  `parent_id` is set only where the archive shows which comment was answered.
- **Tag:** `moderation_metadata` is `{"source":"wayback"}`. Ids are derived from the source comment, so a
  second run adds nothing and admin edits are not overwritten. A rerun would restore comments deleted in the admin.
- **Dry run (default):** writes a SQL file and a report: totals, counts per layout, unmatched pages,
  dropped items with reasons, pages with comment markup that yielded nothing, suspected truncated bodies, and samples.
- **Live write:** only after the author has reviewed the report, using `wrangler d1 execute --remote` on that SQL file.
- **Undo:** `DELETE FROM _emdash_comments WHERE json_extract(moderation_metadata,'$.source')='wayback';`
- **Check:** an assert-based parser test with one sample per layout; after the write, row counts match the report,
  and sample posts and the admin comment list display correctly.

**Not changing:** page code, comment settings (new comments still close after 90 days), post content.

**Left to the builder:** parser details and spam heuristics, with every drop listed in the report.
