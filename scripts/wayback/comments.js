// Dry run of the old-comment import: reads archived pages, writes rows.json, comments.sql and report.md
// to data/comments/. It never writes to a database; applying the SQL is a separate, manual step (README).
// The archived HTML is untrusted: it is parsed, never executed.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { parseComments, matchPost, dedupe, dedupeKey, decodeEntities } = require("./comments-parse");
const { cachedVerify, createFetcher } = require("./trackbacks");
const { DATA } = require("./paths");

const DIR = path.join(DATA, "comments");
const RAW = path.join(DIR, "raw");
const comparable = (s) => decodeEntities(s).toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const postText = (post) => comparable(post.data.content.map((b) => b.code || (b.children || []).map((c) => c.text).join("")).join(" "));

// Some posts were recovered twice, as X and X-N. They are one post only if the title and the body text both match:
// other -N slugs are later posts that reused a title.
function duplicateRemap(posts) {
	const bySlug = new Map(posts.map((p) => [p.slug, p]));
	const remap = {};
	for (const post of posts) {
		const base = bySlug.get(post.slug.match(/^(.+)-\d+$/)?.[1]);
		if (base && postText(post) && postText(post) === postText(base) && comparable(post.title) === comparable(base.title)) remap[post.slug] = base.slug;
	}
	return remap;
}

// Bodies and names are plain text, but some were encoded more than once in the archive.
function decodeAll(s) {
	let out = s;
	for (let before; before !== out; ) [before, out] = [out, decodeEntities(out)];
	return out.replaceAll("\xa0", " ").replaceAll("\0", "").trim();
}

const TAG_LIKE = /<\/?[a-z][a-z0-9:-]*(\s[^<>]*)?\/?>/i;
const reviewRows = (rows) => ({
	tags: rows.filter((r) => TAG_LIKE.test(r.body)).map((r) => r.id),
	links: rows.filter((r) => (r.body.match(LINK)?.length || 0) >= 3).map((r) => r.id),
});

const DOUBLE_SUBMIT_MS = 30 * 60 * 1000;

// Takes {item, row} entries and keeps the earliest of: trackbacks with one verified URL on a post, and a comment
// submitted twice (same post, author and text, under 30 minutes apart). Bodies are compared before redaction.
function collapse(entries) {
	const seen = new Map();
	const removed = new Set();
	const sameUrl = [];
	const doubles = [];
	const oldestFirst = [...entries].sort((a, b) => a.row.created_at.localeCompare(b.row.created_at) || a.row.id.localeCompare(b.row.id));
	for (const entry of oldestFirst) {
		const { item, row } = entry;
		const trackback = item.kind === "trackback";
		const key = JSON.stringify(
			trackback ? [row.content_id, item.verifiedUrl] : [row.content_id, decodeAll(item.author).toLowerCase(), comparable(item.body)],
		);
		const at = Date.parse(row.created_at);
		if (seen.has(key) && (trackback || at - seen.get(key) < DOUBLE_SUBMIT_MS)) {
			removed.add(entry);
			(trackback ? sameUrl : doubles).push(entry);
		} else seen.set(key, at);
	}
	return { kept: entries.filter((e) => !removed.has(e)), sameUrl, doubles };
}

// The id prefix also catches imported rows whose metadata was changed in the admin.
const UNDO = String.raw`DELETE FROM _emdash_comments WHERE json_extract(moderation_metadata,'$.source')='wayback' OR id LIKE 'wb\_%' ESCAPE '\';`;

const MAX_ROW_BYTES = 90 * 1024;

const COLUMNS = [
	"id", "collection", "content_id", "parent_id", "author_name", "author_email", "author_user_id", "body", "status",
	"ip_hash", "user_agent", "moderation_metadata", "created_at", "updated_at",
];

// No email address or phone number is imported or reported, whoever it belongs to.
const bracketed = (word) => String.raw`\s*[\[({<]\s*(?:${word})\s*[\])}>]\s*`;
const SPELT_DOT = String.raw`(?:\s+dot\s+|_dot_|${bracketed(String.raw`dot|\.`)})`;
// A spaced "." needs space on both sides, or the next sentence would be read as the end of the domain.
const DOT = String.raw`(?:\.|\s+\.\s+|${SPELT_DOT})`;
const USER = String.raw`[\w+-]+(?:(?:\.|${SPELT_DOT})[\w+-]+)*`;
const SYMBOL_AT = String.raw`(?:@|%40|\s+@\s+|${bracketed("at|@")})`;
const ADDRESS = [
	String.raw`${SYMBOL_AT}[\w-]+(?:${DOT}[\w-]+)*?${DOT}[a-z]{2,10}(?![\w-])(?:\.[a-z]{2,10}(?![\w-]))*`,
	// The bare word "at" is ordinary English, so it counts only with a spelt-out dot or a mail provider.
	String.raw`\s+at\s+(?!(?:the|a|an|this|that|least|all|dot)\b)[\w-]+(?:${DOT}[\w-]+)*?${SPELT_DOT}(?:com|net|org|edu|gov|info|biz|us|uk|de|ca|au|io|me)\b(?:${SPELT_DOT}[a-z]{2}\b)?`,
	String.raw`\s+at\s+(?:gmail|yahoo|hotmail|aol|msn|outlook|comcast|earthlink)\.(?:com|net)\b`,
].join("|");
// A mailto: link takes its query with it.
const EMAIL = new RegExp(String.raw`mailto:\s*${USER}(?:${ADDRESS})(?:\?[^\s()<>"']*)?|(?<![\w+-])${USER}(?:${ADDRESS})`, "gi");
// Bounded so that dates, IP addresses, version numbers and ids in URLs do not match.
const PHONES = [
	/\btel:\+?[\d().-]{7,}\d/gi,
	// International before North American, so a leading +1 goes with the rest of its number.
	/(?<![\w.+])\+\d(?:[ .-]?\(?\d+\)?){1,6}(?![\w-]|\.\d)/g,
	/(?<![\w./=#+-])(?:1[ .-]?)?(?:\(\d{3}\) ?\d{3}[ .-]?\d{4}|\d{3}([ .-])\d{3}\1\d{4})(?![\w-]|\.\d)/g,
	// UK style: a leading 0 and three groups.
	/(?<![\w./=#+-])0\d{2,4}([ -])\d{3}\1\d{3,4}(?![\w-]|\.\d)/g,
	/\b1-8\d\d-(?=[A-Z0-9-]*[A-Z])[A-Z0-9]{3,}(?:-[A-Z0-9]+)*\b/g,
];
// Short or unseparated numbers count only after a word that says they are phone numbers.
const CUED_PHONE =
	/(\b(?:phone|call(?: me)?(?: at| on)?|tel|cell|mobile|fax|reach me(?: at| on)?)\b[^\d\n]{0,20}?)(?<![\w.-])(?:\d{3}[ .-]?\d{4}|\d{10,11}|0\d{2,4}[ -]\d{3,4}[ -]?\d{3,4})(?![\w-]|\.\d)/gi;

function redact(text) {
	let emails = 0;
	let phones = 0;
	const phone = () => (phones++, "[phone removed]");
	let out = text.replace(EMAIL, () => (emails++, "[email removed]"));
	// A "+" number needs 8 to 15 digits, so "+1" in a reply stays.
	for (const pattern of PHONES)
		out = out.replace(pattern, (m) => (m.startsWith("+") && !/^(?:\D*\d){8,15}\D*$/.test(m) ? m : phone()));
	out = out.replace(CUED_PHONE, (m, cue) => cue + phone());
	return { text: out, emails, phones };
}

const decoded = (s) => s.replace(/%([0-9a-f]{2})/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
const isClean = (url) => [url, decoded(url)].every((s) => redact(s).text === s);
// A URL holding an address loses its query and fragment; null if that is not enough.
const safeLink = (url) => [url, url.split(/[?#]/)[0]].find(isClean) ?? null;

// A trackback needs `verifiedUrl`; old layouts name it "TrackBack" or wrongly, so its host is the name.
// Null means the trackback's address cannot be shown, so there is no row.
function toRow(item, contentId) {
	const trackback = item.kind === "trackback";
	const url = trackback && item.verifiedUrl ? safeLink(item.verifiedUrl) : null;
	if (trackback && item.verifiedUrl && !url) return null;
	// Decoded before redaction, so an address written with entities is still found.
	const text = (s) => redact(decodeAll(s || "")).text;
	return {
		// The id hashes the unredacted key, so a change to the redaction rules cannot duplicate a row.
		id: `wb_${crypto.createHash("sha256").update(dedupeKey(item)).digest("hex").slice(0, 24)}`,
		collection: "posts",
		content_id: contentId,
		parent_id: null,
		author_name: text(trackback ? new URL(item.authorUrl).hostname : item.author),
		author_email: "",
		author_user_id: null,
		body: trackback ? [text(item.title), text(item.body), url].filter(Boolean).join("\n") : text(item.body),
		status: "approved",
		ip_hash: null,
		user_agent: null,
		moderation_metadata: '{"source":"wayback"}',
		created_at: item.date,
		updated_at: item.date,
	};
}

const quote = (v) => (v === null ? "NULL" : `'${String(v).replaceAll("'", "''")}'`);
const insert = (row) => `INSERT OR IGNORE INTO _emdash_comments (${COLUMNS.join(", ")}) VALUES (${COLUMNS.map((c) => quote(row[c])).join(", ")});\n`;
// No BEGIN/COMMIT: D1 rejects them.
const toSql = (rows) => rows.map(insert).join("");

const SPAM_WORDS = /\b(viagra|cialis|levitra|xanax|valium|ambien|phentermine|tramadol|pharmacy|casinos?|poker|blackjack|porn|porno|pornography|xxx)\b/i;
const LINK = /(?:https?:\/\/|\bwww\.)[^\s()<>"]+/gi;

// Why an item is not imported, or null. Spam rules apply to reader comments; trackbacks must pass verification instead.
function dropReason(item) {
	if (!item.date) return "unparseable date";
	if (item.kind === "trackback") return null;
	if (!item.body) return "empty body";
	if (!item.author) return "empty name";
	if ((decodeAll(item.body).match(/[\p{L}\p{N}]/gu)?.length || 0) < 2) return "body under 2 letters or digits";
	const links = item.body.match(LINK)?.length || 0;
	if (links >= 5) return "spam: 5 or more links";
	// "With a link": a link in the body, or the keyword is in the name or name link itself. A name link alone
	// does not count, or ordinary readers who mention one of these words would be dropped.
	const inName = item.authorUrl && SPAM_WORDS.test(`${item.author}\n${item.authorUrl}`);
	if (inName || (links && SPAM_WORDS.test([item.author, item.title, item.body].join("\n")))) return "spam: keyword with a link";
	return null;
}

const sanitise = (s) => s.replace(/[^a-z0-9]/gi, "_").slice(-120);

// wb/ snapshots have no metadata: the file name is the page URL, sanitised and cut to its last 120 characters.
function wbUrl(file, posts) {
	const name = file.replace(/\.html$/, "");
	const exact = posts.find((p) => p.url && sanitise(p.url) === name);
	if (exact) return exact.url;
	const plain = name.replace(/_aspx_utm_source_.*$/i, "_aspx").toLowerCase();
	const hits = new Set();
	for (const p of posts)
		for (const old of p.oldPaths) {
			const s = sanitise(old).toLowerCase();
			if (plain.endsWith(s) || (plain.length >= 40 && s.endsWith(plain))) hits.add(`http://jaysonknight.com${old}`);
		}
	return hits.size === 1 ? [...hits][0] : null;
}

function readPages(posts) {
	const pages = [];
	for (const folder of ["wb", "wb3"]) {
		const dir = path.join(RAW, folder);
		for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".html")).sort()) {
			const full = path.join(dir, file);
			const url = folder === "wb3" ? JSON.parse(fs.readFileSync(`${full}.meta`, "utf8")).url : wbUrl(file, posts);
			pages.push({ file: `${folder}/${file}`, url, html: fs.readFileSync(full, "utf8") });
		}
	}
	return pages;
}

// Class and id names that suggest a page carries comments.
const MARKUP = /(?:class|id)="[^"]*comment[^"]*"/gi;

const truncated = (body) => {
	if (/(\.\.\.|…)$/.test(body)) return true;
	// Mid-word: ends on a letter at the end of a sentence-length line, so short sign-offs do not count.
	return /\p{L}$/u.test(body) && body.split("\n").pop().split(/\s+/).length >= 8;
};

const tally = (list, key) => list.reduce((m, x) => m.set(key(x), (m.get(key(x)) || 0) + 1), new Map());
const bullets = (map) => [...map].sort((a, b) => b[1] - a[1]).map(([k, n]) => `- ${k}: ${n}`).join("\n") || "- none";
// Report text comes from untrusted pages: keep each value on one line, inside backticks.
const code = (s, length) => `\`${redact(String(s ?? "")).text.slice(0, length).replace(/[`\r\n]+/g, " ")}\``;

async function main(args) {
	if (args.some((a) => a !== "--force")) throw new Error("usage: node comments.js [--force]");
	const sqlFile = path.join(DIR, "comments.sql");
	// Row ids can change with the inputs or the parser, so an applied comments.sql must stay as it was.
	if (fs.existsSync(sqlFile) && !args.includes("--force")) throw new Error(`${sqlFile} exists. Read the README before passing --force.`);

	const posts = JSON.parse(fs.readFileSync(path.join(DATA, "out2", "_all.json"), "utf8"));
	const ids = JSON.parse(fs.readFileSync(path.join(DATA, "out2", "_state.json"), "utf8")).posts;
	const remap = duplicateRemap(posts);
	// For trackback checks each remapped post accepts links to either copy.
	const merged = posts
		.filter((p) => !remap[p.slug])
		.map((p) => ({ ...p, oldPaths: [...new Set(posts.filter((q) => (remap[q.slug] || q.slug) === p.slug).flatMap((q) => q.oldPaths))] }));
	const bySlug = new Map(merged.map((p) => [p.slug, p]));

	const pages = readPages(posts);
	const items = [];
	const stats = {};
	const stat = (layout) => (stats[layout] ||= { pages: 0, raw: 0, matched: 0, deduped: 0, rows: 0 });
	const misses = [];
	const empty = [];
	for (const page of pages) {
		const parsed = parseComments(page.html);
		if (!parsed.layout) {
			const marks = [...new Set((page.html.match(MARKUP) || []).map((m) => m.toLowerCase()))].sort();
			if (marks.length) empty.push({ file: page.file, group: marks.join(" ") });
			continue;
		}
		stat(parsed.layout).pages++;
		for (const item of parsed.items) {
			stat(item.layout).raw++;
			const url = item.permalink || page.url;
			const match = url ? matchPost(url, page.html, posts) : { reason: "unmatched" };
			if (!match.slug) {
				misses.push(`${match.reason} ${item.layout} ${code(url || page.file)}`);
				continue;
			}
			stat(item.layout).matched++;
			items.push({ ...item, slug: remap[match.slug] || match.slug, file: page.file });
		}
	}

	const survivors = dedupe(items);
	const drops = [];
	const drop = (item, reason) => drops.push({ item, reason });
	const candidates = [];
	for (const item of survivors) {
		stat(item.layout).deduped++;
		const reason = dropReason(item) || (!ids[item.slug] && "post not in _state.json");
		if (reason) drop(item, reason);
		else candidates.push(item);
	}

	// Sources the fetcher refused to contact (private address or port). Kept on disk because cached results are not refetched.
	const blockedFile = path.join(DIR, "blocked-live.json");
	const blocked = fs.existsSync(blockedFile) ? JSON.parse(fs.readFileSync(blockedFile, "utf8")) : {};
	const fetch = createFetcher();
	const trackbacks = candidates.filter((i) => i.kind === "trackback");
	const results = new Map();
	for (const [n, item] of trackbacks.entries()) {
		const key = JSON.stringify([item.authorUrl, item.slug]);
		const watched = (url) =>
			fetch(url).catch((e) => {
				if (e.code === "BLOCKED" && new URL(url).hostname !== "web.archive.org") {
					blocked[key] = e.message;
					fs.writeFileSync(blockedFile, JSON.stringify(blocked, null, "\t"));
				}
				throw e;
			});
		const result = await cachedVerify(item, bySlug.get(item.slug), merged, watched);
		results.set(item, result);
		console.log(`trackback ${n + 1}/${trackbacks.length} ${result.status} ${result.via || result.detail} ${JSON.stringify(redact(String(item.authorUrl)).text)}`);
	}

	const built = [];
	for (const item of candidates) {
		const result = results.get(item);
		if (result && result.status !== "verified") continue;
		const row = toRow(result ? { ...item, verifiedUrl: result.url } : item, ids[item.slug]);
		if (!row) {
			drop(item, "address in trackback URL");
			continue;
		}
		if (!row.author_name || !row.body) {
			drop(item, "empty after decoding");
			continue;
		}
		if (Buffer.byteLength(insert(row)) > MAX_ROW_BYTES) {
			drop(item, "row over 90 KB");
			continue;
		}
		built.push({ item: result ? { ...item, verifiedUrl: result.url } : item, row });
	}
	const { kept, sameUrl, doubles } = collapse(built);
	for (const x of sameUrl) drop(x.item, "duplicate trackback URL on the post");
	for (const x of doubles) drop(x.item, "double submit");
	const rows = kept.map((x) => x.row);
	for (const x of kept) stat(x.item.layout).rows++;
	if (new Set(rows.map((r) => r.id)).size !== rows.length) throw new Error("duplicate row ids");

	const of = (status) => trackbacks.filter((i) => results.get(i).status === status);
	const listed = (status) =>
		of(status).map((i) => `- ${i.slug}: ${code(i.authorUrl)} (${code(results.get(i).detail)})`).join("\n") || "- none";
	const blockedNow = trackbacks.filter((i) => blocked[JSON.stringify([i.authorUrl, i.slug])]);
	const blockedStatus = tally(blockedNow, (i) => results.get(i).status);
	const redactions = ["[email removed]", "[phone removed]"].map((mark) => {
		const counts = rows.map((r) => `${r.author_name}\n${r.body}`.split(mark).length - 1);
		return `- ${mark}: ${counts.reduce((a, b) => a + b, 0)} in ${counts.filter(Boolean).length} rows`;
	});
	const kind = (k) => kept.filter((x) => x.item.kind === k).length;
	const short = kept.filter((x) => x.item.kind !== "trackback" && truncated(x.item.body));
	const missing = posts.filter((p) => !ids[p.slug]).map((p) => p.slug);
	const groups = new Map();
	for (const e of empty) groups.set(e.group, [...(groups.get(e.group) || []), e.file]);
	const review = reviewRows(rows);
	const reviewList = (wanted) =>
		kept.filter((x) => wanted.includes(x.row.id)).map((x) => `- ${x.row.id} ${x.item.slug}: ${code(x.row.body, 200)}`).join("\n") || "- none";
	// A day of slack: post dates are often a synthetic noon, and the archive clocks differ by hours.
	const early = kept.filter((x) => Date.parse(x.row.created_at) < Date.parse(`${bySlug.get(x.item.slug).date}Z`) - 864e5);
	const pairs = Object.entries(remap).map(([copy, base]) => {
		const date = (slug) => posts.find((p) => p.slug === slug).date.slice(0, 10);
		return `| ${base} | ${date(base)} | ${copy} | ${date(copy)} | ${rows.filter((r) => r.content_id === ids[base]).length} |`;
	});
	const samples = Array.from({ length: Math.min(15, kept.length) }, (_, i) => kept[Math.floor((i * kept.length) / Math.min(15, kept.length))]);

	const report = [
		"# Wayback comment import: dry run",
		`## Totals\n- pages read: ${pages.length}\n- raw items: ${Object.values(stats).reduce((n, s) => n + s.raw, 0)}\n- matched: ${items.length}\n- after dedupe: ${survivors.length}\n- rows to import: ${rows.length}\n- comment rows: ${kind("comment")}\n- trackback rows: ${kind("trackback")}\n- posts with rows: ${new Set(rows.map((r) => r.content_id)).size}\n- earliest: ${rows.map((r) => r.created_at).sort()[0]}\n- latest: ${rows.map((r) => r.created_at).sort().at(-1)}`,
		`## Per layout\n| layout | pages | raw | matched | after dedupe | rows |\n|---|---|---|---|---|---|\n${Object.entries(stats).map(([k, s]) => `| ${k} | ${s.pages} | ${s.raw} | ${s.matched} | ${s.deduped} | ${s.rows} |`).join("\n")}`,
		`## Redactions\nEmail addresses and phone numbers are removed from the rows and from this report. In the rows:\n${redactions.join("\n")}`,
		"## Reply links\n`parent_id` is NULL on every row: no explicit reply link was found in any layout (`re:` titles are not evidence).",
		`## Unmatched and ambiguous (items per layout and URL)\n${bullets(tally(misses, (m) => m))}`,
		`## Drops\n${bullets(tally(drops, (d) => d.reason))}\n\n${drops.map((d) => `- ${d.reason} | ${d.item.slug} | ${d.item.kind} | ${code(d.item.author)} | ${code(d.item.authorUrl)} | ${code(d.item.body, 160)} | ${d.item.file}`).join("\n")}`,
		`## Trackbacks\n- checked: ${trackbacks.length}\n- verified: ${of("verified").length}\n${bullets(tally(of("verified"), (i) => `verified via ${results.get(i).via}`))}\n- no-link: ${of("no-link").length}\n- lookup-failed: ${of("lookup-failed").length}\n- bad-url: ${of("bad-url").length}`,
		`### Blocked live source\nLive fetch refused (private address or port, here or on a redirect): ${blockedNow.length}. A local DNS blocker can cause this.\n${bullets(blockedStatus)}\n\n${blockedNow.map((i) => `- ${i.slug}: ${code(i.authorUrl)} ${results.get(i).status} (${code(blocked[JSON.stringify([i.authorUrl, i.slug])])})`).join("\n")}`,
		`### no-link\n${listed("no-link")}`,
		`### lookup-failed\n${listed("lookup-failed")}`,
		`### bad-url\n${listed("bad-url")}`,
		`## Pages with comment markup but no items: ${empty.length}\n${[...groups].sort((a, b) => b[1].length - a[1].length).map(([g, files]) => `- ${files.length} pages, markup ${code(g)}: ${files.join(", ")}`).join("\n") || "- none"}`,
		`## Posts recovered twice (comments go to the first slug): ${pairs.length}\n| post | date | copy | date | rows on the post |\n|---|---|---|---|---|\n${pairs.join("\n")}`,
		`## Comments dated more than a day before their post: ${early.length}\n${bullets(tally(early, (x) => x.item.slug))}`,
		`## Review: rows with tag-like text (left as written): ${review.tags.length}\n${reviewList(review.tags)}`,
		`## Review: rows with 3 or more links: ${review.links.length}\n${reviewList(review.links)}`,
		`## Suspected truncation (comments ending in an ellipsis or mid-word): ${short.length}\n${short.map((x) => `- ${x.row.id} ${x.item.slug} ${x.item.file}: ${code(x.row.body.slice(-90))}`).join("\n") || "- none"}`,
		`## Undo\n    ${UNDO}`,
		`## Missing from _state.json\nPosts: ${missing.join(", ") || "none"}\nSlugs with dropped items: ${[...new Set(drops.filter((d) => d.reason === "post not in _state.json").map((d) => d.item.slug))].join(", ") || "none"}`,
		`## Sample rows\n${samples.map((x) => `Post ${x.item.slug}, layout ${x.item.layout}, from ${x.item.file}\n\n${JSON.stringify(x.row, null, 2).replace(/^/gm, "    ")}`).join("\n\n")}`,
	].join("\n\n");

	// shortcut: one SQL file, since wrangler imports files up to 5 GB; each statement is capped above.
	fs.writeFileSync(path.join(DIR, "rows.json"), JSON.stringify(rows, null, "\t"));
	// The last pass catches anything that reached the report without going through code() or toRow().
	fs.writeFileSync(path.join(DIR, "report.md"), `${redact(report).text}\n`);
	// "wx" refuses an existing file at write time, not only at the early check.
	fs.writeFileSync(sqlFile, toSql(rows), { flag: args.includes("--force") ? "w" : "wx" });
	console.log(`done: ${rows.length} rows in ${DIR}`);
}

if (require.main === module) {
	// Stays 1 unless main() finishes, so a run that stops early never looks successful.
	process.exitCode = 1;
	main(process.argv.slice(2)).then(
		() => (process.exitCode = 0),
		(e) => console.error(e.message),
	);
}

module.exports = { toRow, toSql, dropReason, wbUrl, redact, duplicateRemap, reviewRows, collapse, UNDO };
