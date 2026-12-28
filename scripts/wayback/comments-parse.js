// Parse comments out of archived blog pages, match them to posts, and drop duplicate copies.
// The HTML is untrusted: it is parsed, never executed.
const { parseHTML } = require("linkedom");

const BASE = "http://jaysonknight.com";
// convert.js has clean(), but requiring that file reads data/posts.json, so it is not imported.
const squash = (s) => (s || "").replace(/\s+/g, " ").trim();

// Absolute http(s) URL, or null for anything else.
function resolve(href) {
	try {
		const u = new URL(href, BASE);
		return /^https?:$/.test(u.protocol) ? u.href : null;
	} catch {
		return null;
	}
}

function linkUrl(a) {
	const href = a?.getAttribute("href");
	const url = href ? resolve(href) : null;
	if (!url) return null;
	const u = new URL(url);
	if (u.pathname.toLowerCase() !== "/utility/redirect.aspx") return url;
	const target = u.searchParams.get("U");
	return target ? resolve(target) : null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

// The archive's clock time is kept as written and labelled Z.
function parseDate(text) {
	const s = squash(text);
	const time = s.match(/(\d{1,2}):(\d\d) ([AP])M/i);
	if (!time) return null;
	let m, y, mo, d;
	if ((m = s.match(/(\d\d)-(\d\d)-(\d{4})/))) [, mo, d, y] = m; // on 02-09-2005
	else if ((m = s.match(/([A-Z][a-z]{2,8}) (\d{1,2}),? (\d{4})/))) {
		[, , d, y] = m; // January 23, 2004 / Fri, Apr 15 2005
		mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1;
	} else if ((m = s.match(/(\d{1,2}) ([A-Z][a-z]{2,8}) (\d\d) at/))) {
		d = m[1]; // 05 February 05 at
		mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1;
		y = "20" + m[3];
	}
	if (!Number(mo)) return null;
	const p = (n) => String(n).padStart(2, "0");
	const hour = (Number(time[1]) % 12) + (time[3].toUpperCase() === "P" ? 12 : 0);
	return `${y}-${p(mo)}-${p(d)}T${p(hour)}:${time[2]}:00.000Z`;
}

const ENTITY = /&(?:#\d+|#x[0-9a-f]+|[a-z][a-z0-9]*);/gi;
// Only the entity itself goes through the HTML parser, so the result is text and never markup.
const decodeEntities = (s) => s.replace(ENTITY, (e) => parseHTML(`<i>${e}</i>`).document.querySelector("i").textContent);

const BLOCK = /^(p|div|li|ul|ol|pre|blockquote|table|tr|h[1-6]|hr)$/;

// Plain text of the given nodes: <br> and block ends become newlines, links keep their URL.
function bodyText(nodes) {
	let out = "";
	const walk = (n, pre) => {
		if (n.nodeType === 3) {
			let t = n.nodeValue.replace(/\xa0/g, " ");
			if (!pre) {
				t = t.replace(/[ \t\r\n]+/g, " ");
				if (!out || out.endsWith("\n")) t = t.replace(/^ /, "");
			}
			out += t;
			return;
		}
		if (n.nodeType !== 1) return;
		const tag = n.tagName.toLowerCase();
		if (tag === "script" || tag === "style") return;
		if (tag === "br") return void (out += "\n");
		const block = BLOCK.test(tag);
		if (block && out && !out.endsWith("\n")) out += "\n";
		const start = out.length;
		for (const c of n.childNodes) walk(c, pre || tag === "pre");
		if (tag === "a") {
			const text = out.slice(start).trim();
			const url = text && linkUrl(n);
			if (url && text !== url && text !== n.getAttribute("href") && resolve(text) !== url) out += ` (${url})`;
		}
		if (block && out && !out.endsWith("\n")) out += "\n";
	};
	for (const n of nodes) walk(n, false);
	// Some archived bodies were encoded twice. Decoded on the joined text, because
	// linkedom splits a text node at each entity.
	return decodeEntities(out).replace(/\xa0/g, " ").replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim();
}

// One Raw record. `root` is searched for the anchor id; `permalink` is the item's own link element.
function raw(root, { nameLink, name, title, date, body, permalink }) {
	const trackback = nameLink?.getAttribute("title")?.toLowerCase() === "trackback";
	const href = permalink?.getAttribute("href") || null;
	const anchor = [...(root?.querySelectorAll("a[name]") || [])].map((a) => a.getAttribute("name")).find((v) => /^\d+$/.test(v));
	return {
		sourceId: href?.match(/#(\d+)$/)?.[1] || anchor || null,
		permalink: href && !href.startsWith("#") ? href : null,
		kind: trackback ? "trackback" : "comment",
		author: squash(name) || (trackback ? "TrackBack" : ""),
		authorUrl: linkUrl(nameLink),
		title: squash(title),
		date: parseDate(date),
		body: body ? bodyText(body) : "",
	};
}

const said = (s) => squash(s).replace(/\s*said:$/, "");

const LAYOUTS = {
	cs2007: (doc) =>
		[...doc.querySelectorAll(".CommonCommentArea")].flatMap((el) => {
			const header = el.querySelector(".CommonMessageHeader");
			const date = el.querySelector(".CommonMessageDate");
			if (!header || !date) return [];
			const [who, subject] = header.querySelectorAll("strong");
			const body = [];
			// The body is read from the body <div>'s siblings, not by selector: it has no class.
			for (let n = date.nextSibling; n; n = n.nextSibling) body.push(n);
			const nameLink = who?.querySelector("a");
			return [raw(el, { nameLink, name: (nameLink || who)?.textContent, title: subject?.textContent, date: date.textContent, body })];
		}),
	cstable: (doc) =>
		[...doc.querySelectorAll("#comments td.CommentContent")].flatMap((el) => {
			const head = el.querySelector(".CommentTitle");
			if (!head) return []; // "No Comments" cell
			const nameLink = head.querySelector("a");
			const text = el.querySelector(".CommentText");
			return [
				raw(el, {
					nameLink,
					name: nameLink ? nameLink.textContent : said(head.textContent),
					date: el.querySelector(".CommentFooter")?.textContent,
					body: text && [text],
				}),
			];
		}),
	cs10: (doc) =>
		[...doc.querySelectorAll('#comments h4 > a[id$="_PermaLink"]')].map((permalink) => {
			const head = permalink.parentNode;
			// "title @ date"; the title may itself hold an @.
			const [, title, date] = head.querySelector("span")?.textContent.match(/^([\s\S]*) @ ([\s\S]*)$/) || [];
			const body = [];
			let n = head.nextSibling;
			for (; n && n.tagName !== "H4" && n.getAttribute?.("class") !== "posteds"; n = n.nextSibling) body.push(n);
			const nameLink = n?.getAttribute?.("class") === "posteds" ? n.querySelector('a[id$="_NameLink"]') : null;
			return raw(head, { nameLink, name: nameLink?.textContent, title, date, body, permalink });
		}),
	dottext: (doc) =>
		[...doc.querySelectorAll("dl.comments > dt")].flatMap((dt) => {
			const dd = dt.nextElementSibling;
			if (dt.getAttribute("class") === "nocomments" || dd?.tagName !== "DD") return [];
			const links = [...dt.querySelectorAll("a")];
			const permalink = links.find((a) => a.textContent.trim() === "#");
			const nameLink = links.filter((a) => a !== permalink).pop();
			const footer = dd.querySelector(".commentsfooter");
			const date = footer?.textContent;
			footer?.remove();
			return [
				raw(dt, {
					nameLink,
					name: nameLink ? nameLink.textContent : said(dt.textContent.replace("#", "")),
					date,
					body: [...dd.childNodes],
					permalink,
				}),
			];
		}),
	cs11: (doc) =>
		[...doc.querySelectorAll("div.comments")].flatMap((el) => {
			const sub = el.querySelector(".commentPostSub");
			if (!sub) return [];
			const nameLink = sub.querySelector("a");
			const body = el.querySelector(".bodyPost");
			const date = sub.textContent.split(/\bby\b/)[0];
			return [
				raw(el, {
					nameLink,
					name: nameLink ? nameLink.textContent : sub.textContent.slice(date.length + 2),
					title: el.querySelector(".postComment span")?.textContent,
					date,
					body: body && [body],
					// The link's attribute is written "Title", so it is not selected by title.
					permalink: el.querySelector(".postComment a[href]"),
				}),
			];
		}),
};

function parseComments(html) {
	// linkedom reads a CDATA opener pasted into a post as running on and drops the rest of the page.
	const { document } = parseHTML(html.replace(/<!\[CDATA\[/g, "&lt;![CDATA["));
	for (const [layout, parse] of Object.entries(LAYOUTS)) {
		const items = parse(document);
		// Each item keeps its layout: dedupe ranks dates by it.
		if (items.length) return { layout, items: items.map((i) => ({ ...i, layout })) };
	}
	return { layout: null, items: [] };
}

const bare = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

// Community Server wrote punctuation in slugs as _XXXX_ runs of byte-swapped UTF-16.
const decodeSlug = (s) =>
	s.replace(/_((?:[0-9a-f]{4})+)_/gi, (_, run) =>
		run.match(/.{4}/g).map((h) => String.fromCharCode(parseInt(h.slice(2) + h.slice(0, 2), 16))).join(""),
	);

// The last resort: the same day and the same title as the permalink's slug. Never the day alone.
function titleHits(path, posts) {
	const m = path.match(/\/(\d{4})\/(\d\d)\/(\d\d)\/([^/]+)\.aspx$/i);
	if (!m) return [];
	const [, y, mo, d, last] = m;
	const slug = bare(decodeSlug(last));
	return slug ? posts.filter((p) => p.date?.startsWith(`${y}-${mo}-${d}`) && bare(p.title || "") === slug) : [];
}

// `pageUrl` is the item's own permalink when it has one, else the page's URL.
// `html` is part of the interface but the URL is enough to match.
function matchPost(pageUrl, html, posts) {
	const url = resolve(pageUrl);
	if (!url) return { reason: "unmatched" };
	const path = new URL(url).pathname.toLowerCase();
	let hits = posts.filter((p) => p.oldPaths.some((o) => o.toLowerCase() === path));
	const id = path.match(/\/(\d+)\.aspx$/)?.[1];
	if (!hits.length && id) hits = posts.filter((p) => p.oldPaths.some((o) => o.toLowerCase().endsWith(`/${id}.aspx`)));
	if (!hits.length) hits = titleHits(new URL(url).pathname, posts);
	if (hits.length === 1) return { slug: hits[0].slug };
	return { reason: hits.length ? "ambiguous" : "unmatched" };
}

// Body text reduced to its letters and digits, however many times it was encoded.
function normalBody(body) {
	let s = body;
	for (let prev; prev !== s; ) [prev, s] = [s, decodeEntities(s)];
	return s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
}

function normalUrl(url) {
	const s = url.toLowerCase().replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/^([^/]*):80(?=\/|$)/, "$1").replace(/\/+$/, "");
	const own = s.match(/^jaysonknight\.com\/(?:[^?#]*\/)?(\d+)\.aspx(?:[?#].*)?$/);
	return own ? `jk:${own[1]}` : s;
}

const fallbackKey = (i) => JSON.stringify([i.slug, i.author, i.date, i.kind, i.kind === "trackback" ? i.authorUrl : null]);
// The body is part of an id-less key: one author can post two comments in the same minute.
const dedupeKey = (i) => (i.sourceId ? JSON.stringify([i.slug, i.sourceId]) : JSON.stringify([fallbackKey(i), normalBody(i.body)]));

const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const stable = (i) => JSON.stringify(i, Object.keys(i).sort());
// CS 2007 and table pages show the right clock; other copies are often 8 hours off.
const rank = (i) => (i.layout === "cs2007" || i.layout === "cstable" ? 0 : 1);
const preferred = (a, b) => rank(a) - rank(b) || !a.date - !b.date || compare(a.date, b.date) || compare(stable(a), stable(b));

const isPrefix = (a, b) => a.startsWith(b) || b.startsWith(a);

// First pass: the same fallback key, with a body that is equal or cut short.
const sameCopy = (a, b) => fallbackKey(a.item) === fallbackKey(b.item) && isPrefix(a.norm, b.norm);

// Second pass: copies whose author label or clock differs between layouts.
function sameAcrossLayouts({ item: a, norm: x }, { item: b, norm: y }) {
	if (a.slug !== b.slug || a.kind !== b.kind) return false;
	if (a.kind === "trackback" && a.authorUrl && b.authorUrl) return normalUrl(a.authorUrl) === normalUrl(b.authorUrl);
	if (a.author.toLowerCase() !== b.author.toLowerCase() || !a.date || !b.date) return false;
	const minutes = Math.abs(Date.parse(a.date) - Date.parse(b.date)) / 60000;
	if (![0, 420, 480].some((offset) => Math.abs(minutes - offset) <= 1)) return false;
	return x === y || (isPrefix(x, y) && Math.min(x.length, y.length) >= 40);
}

// Each group joins the first earlier one that has a matching member, unless that would put two ids together.
function mergeGroups(groups, same) {
	const out = [];
	for (const group of groups) {
		const home = out.find(
			(other) =>
				!(group.id && other.id && group.id !== other.id) && other.members.some((a) => group.members.some((b) => same(a, b))),
		);
		if (!home) out.push({ id: group.id, members: [...group.members] });
		else {
			home.members.push(...group.members);
			home.id ||= group.id;
		}
	}
	return out;
}

function survivor({ id, members }) {
	const ranked = members.map((m) => m.item).sort(preferred);
	const kept = { ...ranked[0], sourceId: id };
	// A truncated copy can be missing fields another one has.
	for (const k of ["date", "authorUrl", "title", "permalink"]) kept[k] = ranked.find((i) => i[k])?.[k] ?? kept[k];
	kept.body = ranked.map((i) => i.body).sort((a, b) => b.length - a.length || compare(a, b))[0];
	return kept;
}

// The result does not depend on the order of `items`: they are sorted first.
function dedupe(items) {
	const entries = items
		.map((item) => ({ item, norm: normalBody(item.body) }))
		// Copies with an id go first so id-less ones can join them, then the fullest bodies.
		.sort((a, b) => !a.item.sourceId - !b.item.sourceId || b.norm.length - a.norm.length || preferred(a.item, b.item));
	const byId = new Map();
	const groups = [];
	for (const entry of entries) {
		const { slug, sourceId } = entry.item;
		const key = sourceId && JSON.stringify([slug, sourceId]);
		if (byId.has(key)) byId.get(key).members.push(entry);
		else {
			const group = { id: sourceId, members: [entry] };
			if (key) byId.set(key, group);
			groups.push(group);
		}
	}
	return mergeGroups(mergeGroups(groups, sameCopy), sameAcrossLayouts).map(survivor);
}

module.exports = { parseComments, matchPost, dedupe, dedupeKey, decodeEntities };

