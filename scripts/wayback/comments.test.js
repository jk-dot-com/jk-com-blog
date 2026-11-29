const test = require("node:test");
const assert = require("node:assert");
const { parseComments, matchPost, dedupe, dedupeKey } = require("./comments-parse");

// Fixtures are trimmed from real snapshots.
const cs2007 = `<div class="CommonContentBoxContent">
<div class="CommonCommentArea Owner"><div class="CommonCommentContent">
	<div class="CommonMessageHeader">
		<strong><a title="TrackBack" href="http://meandering-blog.com/archive/2005/02/08/742.aspx">TrackBack</a></strong>
		wrote
		<strong>re: .Text to CS migration</strong>
	</div>
	<div class="CommonMessageDate">
		on 02-09-2005 1:11 AM
	</div>
	<div><div style="clear:both;"></div></div>
</div></div>
<div class="CommonCommentArea"><div class="CommonCommentContent">
	<div class="CommonMessageHeader"><strong>eComTim</strong> wrote <strong>re: Migration</strong></div>
	<div class="CommonMessageDate">on Fri, Apr 15 2005 4:55 PM</div>
	<div>A &amp; B?<br><br>See <a target="_new" href="/CS/blogs/">my blog</a>.<div style="clear:both;"></div></div>
</div></div></div>`;

const cstable = `<div id="comments"><h3>Comments</h3><table>
<tr><td class="Comment CommentAvatar">&nbsp;</td><td class="Comment CommentContent" width="100%">
	<h4 class="CommentTitle"><a title="TrackBack" href="/utility/Redirect.aspx?U=http%3a%2f%2fhdconsultants.us%2farchive%2f2004%2f01%2f24%2f401.aspx">jayson knight</a> said:</h4>
	<div class="CommentText">JAYSON has posted a code-packed look at Xen/X#.</div>
	<div class="CommentFooter">January 25, 2004 3:47 AM </div>
</td></tr>
<tr><td class="Comment CommentContent"><h4 class="CommentTitle">
	Adam said: </h4><div class="CommentText"><p>One</p><p>Two <a href="javascript:alert(1)">x</a></p><script>alert(1)</script></div>
	<div class="CommentFooter">March 3, 2004 12:30 PM</div></td></tr>
<tr><td colspan="2" class="Comment CommentContent">No Comments</td></tr>
</table></div>`;

const dottext = `<dl class="comments">
<dt class="comment">
	<a href="/jayson/archive/2003/12/13/xsharp.aspx#179">#</a>
	<a title="Fabrice" rel="nofollow" href="http://weblogs.asp.net/fmarguerie">Fabrice</a> said:
</dt>
<dd class="comment">
	<p>The X# project has been cancelled it seems.<br><a target="_new" href="http://dotnet.wikis.com/wc.dll?Wiki~XSharp">http://dotnet.wikis.com/wc.dll?Wiki~XSharp</a><div style="clear:both;"></div></p>
	<div class="commentsfooter">
		Tuesday, December 16, 2003 7:33 PM
	</div>
</dd>
<dt class="comment">
	<a href="/jayson/archive/2003/12/13/xsharp.aspx#190">#</a>
	RichB said:
</dt>
<dd class="comment"><p>More info on X#:<br><br>here<div style="clear:both;"></div></p>
	<div class="commentsfooter">22 December 03 at 3:40 PM</div></dd>
<dt class="nocomments">No Comments</dt>
</dl>`;

const cs11 = `<div class="comments">
<div class="commentPostSub">Wednesday, February 16, 2005 12:06 AM by
	<a title="Robert McLaws" href="/utility/Redirect.aspx?U=http%3a%2f%2fweblogs.asp.net%2frmclaws" target="_blank">Robert McLaws</a></div>
<h3 class="postComment"><a Title="permalink" href="/blog/archive/2005/02/15/1013.aspx#1015"></a>
	<span>re: Community Server Migration Script -- Round 3<a name="1015"></a></span></h3>
<div class="bodyPost">
	  Just so you guys know.<br>
	<p>
	</p>
</div></div>
<div class="comments">
<div class="commentPostSub">Tuesday, February 15, 2005 1:27 AM by
	<a title="TrackBack" href="/utility/Redirect.aspx?U=http%3a%2f%2fjaysonknight.com%2fblog%2farchive%2f0001%2f01%2f01%2f959.aspx" target="_blank"></a></div>
<h3 class="postComment"><a Title="permalink" href="/blog/archive/2005/02/15/1013.aspx#1016"></a><span>Round 2<a name="1016"></a></span></h3>
<div class="bodyPost"> <br> </div></div>`;

const check = (html, layout, expected) => {
	const r = parseComments(html);
	assert.strictEqual(r.layout, layout);
	assert.deepStrictEqual(
		r.items.map((i) => [i.author, i.date, i.kind, i.body]),
		expected,
	);
	return r.items;
};

test("cs2007", () => {
	const [a, b] = check(cs2007, "cs2007", [
		["TrackBack", "2005-02-09T01:11:00.000Z", "trackback", ""],
		["eComTim", "2005-04-15T16:55:00.000Z", "comment", "A & B?\n\nSee my blog (http://jaysonknight.com/CS/blogs/)."],
	]);
	assert.strictEqual(a.authorUrl, "http://meandering-blog.com/archive/2005/02/08/742.aspx");
	assert.strictEqual(a.title, "re: .Text to CS migration");
	assert.strictEqual(a.sourceId, null);
	assert.strictEqual(b.authorUrl, null);
});

test("cstable", () => {
	const [a, b] = check(cstable, "cstable", [
		["jayson knight", "2004-01-25T03:47:00.000Z", "trackback", "JAYSON has posted a code-packed look at Xen/X#."],
		["Adam", "2004-03-03T12:30:00.000Z", "comment", "One\nTwo x"],
	]);
	assert.strictEqual(a.authorUrl, "http://hdconsultants.us/archive/2004/01/24/401.aspx");
	assert.strictEqual(b.authorUrl, null);
});

test("dottext", () => {
	const [a, b] = check(dottext, "dottext", [
		["Fabrice", "2003-12-16T19:33:00.000Z", "comment", "The X# project has been cancelled it seems.\nhttp://dotnet.wikis.com/wc.dll?Wiki~XSharp"],
		["RichB", "2003-12-22T15:40:00.000Z", "comment", "More info on X#:\n\nhere"],
	]);
	assert.strictEqual(a.authorUrl, "http://weblogs.asp.net/fmarguerie");
	assert.strictEqual(a.sourceId, "179");
	assert.strictEqual(a.permalink, "/jayson/archive/2003/12/13/xsharp.aspx#179");
	assert.strictEqual(b.authorUrl, null);
});

test("cs11", () => {
	const [a, b] = check(cs11, "cs11", [
		["Robert McLaws", "2005-02-16T00:06:00.000Z", "comment", "Just so you guys know."],
		["TrackBack", "2005-02-15T01:27:00.000Z", "trackback", ""],
	]);
	assert.strictEqual(a.sourceId, "1015");
	assert.strictEqual(a.title, "re: Community Server Migration Script -- Round 3");
	assert.strictEqual(a.permalink, "/blog/archive/2005/02/15/1013.aspx#1015");
	assert.strictEqual(b.authorUrl, "http://jaysonknight.com/blog/archive/0001/01/01/959.aspx");
});

test("live preview and comment form are not comments", () => {
	const html = `<div id="commentPreview" class="commentText livepreview"></div><dl><dt id="x_form___NameTitle">Name</dt><dd><textarea class="livepreview">hi</textarea></dd></dl>`;
	assert.deepStrictEqual(parseComments(html), { layout: null, items: [] });
});

const posts = [
	{ slug: "a", oldPaths: ["/blog/archive/2003/10/28/145.aspx", "/blog/archive/2003/10/28/Welcome.aspx"] },
	{ slug: "b", oldPaths: ["/blog/archive/2003/10/28/146.aspx", "/blog/dup.aspx"] },
	{ slug: "c", oldPaths: ["/blog/dup.aspx"] },
];

test("matchPost", () => {
	assert.deepStrictEqual(matchPost("http://jaysonknight.com:80/blog/archive/2003/10/28/welcome.aspx?x=1#2", "", posts), { slug: "a" });
	assert.deepStrictEqual(matchPost("/blog/archive/2003/10/28/145.aspx#179", "", posts), { slug: "a" });
	assert.deepStrictEqual(matchPost("http://jaysonknight.com/blog/archive/0001/01/01/146.aspx", "", posts), { slug: "b" });
	assert.deepStrictEqual(matchPost("http://jaysonknight.com/blog/archive/2003/10/28/999.aspx", "", posts), { reason: "unmatched" });
	assert.deepStrictEqual(matchPost("http://jaysonknight.com/blog/dup.aspx", "", posts), { reason: "ambiguous" });
});

const item = (o) => ({ slug: "a", sourceId: null, permalink: null, kind: "comment", author: "Bo", authorUrl: null, title: "", date: "2005-01-01T00:00:00.000Z", body: "Hello", ...o });

test("dedupe keeps the longest body", () => {
	const out = dedupe([item({}), item({ body: "Hello world" })]);
	assert.deepStrictEqual(out.map((i) => i.body), ["Hello world"]);
});

test("dedupe merges copies with and without an id, in any order", () => {
	const out = dedupe([item({ body: "Hello world" }), item({ sourceId: "5" })]);
	assert.strictEqual(out.length, 1);
	assert.deepStrictEqual([out[0].sourceId, out[0].body], ["5", "Hello world"]);
});

test("dedupe keeps distinct ids, posts and trackback URLs apart", () => {
	assert.strictEqual(dedupe([item({ sourceId: "1" }), item({ sourceId: "2" }), item({ slug: "b" })]).length, 3);
	const tb = (authorUrl) => item({ kind: "trackback", authorUrl });
	assert.strictEqual(dedupe([tb("http://x/1"), tb("http://x/2")]).length, 2);
});

test("dedupeKey", () => {
	assert.strictEqual(dedupeKey(item({ sourceId: "5" })), dedupeKey(item({ sourceId: "5", author: "z" })));
	assert.notStrictEqual(dedupeKey(item({})), dedupeKey(item({ slug: "b" })));
	assert.strictEqual(typeof dedupeKey(item({})), "string");
});

test("a stray CDATA opener in the page does not hide the comments", () => {
	assert.strictEqual(parseComments(`<div><![CDATA[<br>x</div>${cstable}`).items.length, 2);
});

test("non-breaking spaces become spaces, digits are left alone", () => {
	const html = cstable.replace("JAYSON has posted a code-packed look at Xen/X#.", "a&nbsp;b 00a0");
	assert.strictEqual(parseComments(html).items[0].body, "a b 00a0");
});

// CS 1.0 EntryComments skin (wb3/0081).
const cs10 = `<div id="comments"><h3>Comments</h3>
<h4><a id="_ctl0_Comments__ctl0_PermaLink" Title="permalink" href="/blog/archive/2004/03/24/243.aspx#268">#</a>
	<span>Performance Tuning<a name="268"></a> @ Tuesday, May 04, 2004 3:03 PM</span></h4>
<p class="posteds">&nbsp;<a id="_ctl0_Comments__ctl0_NameLink" title="TrackBack" href="/utility/Redirect.aspx?U=http%3a%2f%2fjorriss.com%2f229.aspx" target="_blank"></a></p>
<h4><a id="_ctl0_Comments__ctl2_PermaLink" Title="permalink" href="/blog/archive/2004/03/24/243.aspx#1123">#</a>
	<span>re: Tuning @ home<a name="1123"></a> @ Wednesday, March 02, 2005 10:04 PM</span></h4>
	Hi,<br>I liked it.<br><br>Al
<p class="posteds">&nbsp;<a id="_ctl0_Comments__ctl2_NameLink" title="Al Mehdi" target="_blank">Al Mehdi</a></p>
</div>`;

test("cs10", () => {
	const [a, b] = check(cs10, "cs10", [
		["TrackBack", "2004-05-04T15:03:00.000Z", "trackback", ""],
		["Al Mehdi", "2005-03-02T22:04:00.000Z", "comment", "Hi,\nI liked it.\n\nAl"],
	]);
	assert.deepStrictEqual([a.sourceId, a.title, a.authorUrl], ["268", "Performance Tuning", "http://jorriss.com/229.aspx"]);
	assert.deepStrictEqual([b.sourceId, b.title, b.authorUrl, b.permalink], ["1123", "re: Tuning @ home", null, "/blog/archive/2004/03/24/243.aspx#1123"]);
});

test("double-encoded entities in bodies are decoded once more, as text", () => {
	const html = cstable.replace("JAYSON has posted a code-packed look at Xen/X#.", "my laptop &amp;rsquo;sold&amp;rsquo; &amp;lt;b&amp;gt;");
	assert.strictEqual(parseComments(html).items[0].body, "my laptop ’sold’ <b>");
});

// Every order of a small list.
const orders = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => orders(list.filter((_, j) => j !== i)).map((rest) => [x, ...rest])));
const sorted = (out) => out.map((i) => JSON.stringify(i, Object.keys(i).sort())).sort();
const merged = (list) => {
	const results = orders(list).map(dedupe);
	for (const r of results) assert.deepStrictEqual(sorted(r), sorted(results[0]), "depends on input order");
	for (const r of results) assert.deepStrictEqual(r.map(dedupeKey).sort(), results[0].map(dedupeKey).sort());
	assert.strictEqual(new Set(results[0].map(dedupeKey)).size, results[0].length, "survivor keys collide");
	return results[0];
};

test("dedupe keeps different comments by one author in the same minute", () => {
	const out = merged([item({ body: "Probably safer to filter out anything not allowed." }), item({ body: "apparently not." }), item({ body: "Probably safer to filter" })]);
	assert.deepStrictEqual(out.map((i) => i.body).sort(), ["Probably safer to filter out anything not allowed.", "apparently not."]);
});

test("dedupe merges copies that differ only by encoding", () => {
	assert.strictEqual(merged([item({ body: "my laptop &amp;ldquo;sold&amp;rdquo;&amp;nbsp; on eBay" }), item({ body: "My laptop “sold” on eBay..." })]).length, 1);
});

const tb = (o) => item({ kind: "trackback", author: "TrackBack", authorUrl: "http://x.com/1", body: "", ...o });

test("second pass merges trackbacks on the normalized URL, ignoring author and date", () => {
	const out = merged([
		tb({ sourceId: "427", authorUrl: "http://www.JaysonKnight.com:80/blog/archive/2004/09/12/426.aspx" }),
		tb({ author: "jayson knight", date: "2004-01-01T00:00:00.000Z", authorUrl: "https://jaysonknight.com/blog/posts/426.aspx/" }),
	]);
	assert.strictEqual(out.length, 1);
	assert.strictEqual(out[0].sourceId, "427");
	assert.strictEqual(merged([tb({}), tb({ authorUrl: "http://x.com/2" })]).length, 2);
	assert.strictEqual(merged([tb({ sourceId: "1" }), tb({ sourceId: "2" })]).length, 2);
	assert.strictEqual(merged([tb({}), tb({ slug: "b" })]).length, 2);
});

test("an id-less copy cannot bridge two different ids", () => {
	assert.strictEqual(merged([tb({ sourceId: "1" }), tb({ sourceId: "2" }), tb({ author: "x" })]).length, 2);
});

test("second pass matches comments 0, 7 or 8 hours apart", () => {
	const at = (h, m, o) => item({ date: `2005-01-01T${h}:${m}:00.000Z`, body: "Same text", ...o });
	for (const [h, m] of [["10", "01"], ["17", "00"], ["18", "01"], ["02", "00"]])
		assert.strictEqual(merged([at("10", "00", { author: "Bo" }), at(h, m, { author: "BO" })]).length, 1, `${h}:${m}`);
	for (const [h, m] of [["10", "02"], ["16", "00"], ["19", "00"]]) assert.strictEqual(merged([at("10", "00"), at(h, m)]).length, 2, `${h}:${m}`);
	assert.strictEqual(merged([at("10", "00"), at("18", "00", { author: "Al" })]).length, 2);
	// A prefix pair needs 40 characters in the shorter copy.
	const long = "x".repeat(40);
	assert.strictEqual(merged([at("10", "00", { body: long }), at("18", "00", { body: long + "tail" })]).length, 1);
	assert.strictEqual(merged([at("10", "00", { body: long.slice(1) }), at("18", "00", { body: long })]).length, 2);
});

test("merged date: CS layouts win, then the earlier date; the longest body is kept", () => {
	const copy = (layout, hour, body = "Same text") => item({ layout, sourceId: "9", date: `2005-01-01T${hour}:00:00.000Z`, body });
	for (const cs of ["cs2007", "cstable"]) {
		const [out] = merged([copy("dottext", "02", "Same text, longer"), copy(cs, "10"), copy("cs11", "03")]);
		assert.deepStrictEqual([out.date, out.body], ["2005-01-01T10:00:00.000Z", "Same text, longer"]);
	}
	assert.strictEqual(merged([copy("dottext", "10"), copy("cs11", "02")])[0].date, "2005-01-01T02:00:00.000Z");
});

test("matchPost falls back to the date and title slug of the permalink", () => {
	const list = [
		{ slug: "x", title: "XSharp", date: "2003-12-13T10:00:00", oldPaths: ["/blog/archive/2003/12/13/171.aspx"] },
		{ slug: "q", title: "Interesting QA's -- Round 2", date: "2004-03-01T10:00:00", oldPaths: [] },
		{ slug: "d1", title: "Twice", date: "2004-04-01T01:00:00", oldPaths: [] },
		{ slug: "d2", title: "twice!", date: "2004-04-01T02:00:00", oldPaths: [] },
		{ slug: "n", title: "...", date: "2004-05-01T02:00:00", oldPaths: [] },
	];
	const m = (p) => matchPost("/jayson/archive/" + p, "", list);
	assert.deepStrictEqual(m("2003/12/13/xsharp.aspx#179"), { slug: "x" });
	assert.deepStrictEqual(m("2004/03/01/Interesting-QA_2700_s-_2D002D00_-Round-2.aspx"), { slug: "q" });
	assert.deepStrictEqual(m("2003/12/14/xsharp.aspx"), { reason: "unmatched" });
	assert.deepStrictEqual(m("2003/12/13/other.aspx"), { reason: "unmatched" });
	assert.deepStrictEqual(m("2004/05/01/_2E00__2E00_.aspx"), { reason: "unmatched" });
	assert.deepStrictEqual(m("2004/04/01/Twice.aspx"), { reason: "ambiguous" });
});

// --- trackbacks.js ---
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");
const { EventEmitter } = require("node:events");
const { PassThrough } = require("node:stream");
const { linksToPost, verifyTrackback, cachedVerify, createFetcher, isPublicAddress } = require("./trackbacks");

const target = {
	slug: "target",
	date: "2005-02-08",
	oldPaths: ["/blog/archive/2005/02/08/742.aspx", "/blog/archive/2005/02/08/My-Post.aspx"],
	data: { content: [] },
};
const citing = {
	slug: "citing",
	oldPaths: ["/blog/archive/2005/03/01/900.aspx"],
	data: { content: [{ _type: "block", markDefs: [{ _type: "link", href: "http://jaysonknight.com/blog/archive/2005/02/08/742.aspx" }] }] },
};
const silent = { slug: "silent", oldPaths: ["/blog/archive/2005/03/02/901.aspx"], data: { content: [] } };
const both = [target, citing, silent];
const trackback = (authorUrl) => ({ kind: "trackback", authorUrl, date: "2005-02-09T01:11:00.000Z" });
const a = (href) => `<p><a href="${href}">x</a></p>`;
const page = (text, status = 200) => ({ status, text });
const good = a("http://jaysonknight.com/blog/archive/2005/02/08/742.aspx");

// answer(url) returns {status, text, finalUrl?} or throws.
function fake(answer) {
	const calls = [];
	const fetcher = async (url) => {
		calls.push(url);
		return { finalUrl: url, text: "", ...answer(url) };
	};
	return { calls, fetcher };
}
const isWayback = (u) => u.startsWith("https://web.archive.org/");
const verify = (url, f, delays = []) => verifyTrackback(trackback(url), target, both, f.fetcher, { sleep: async (ms) => delays.push(ms) });
const failWith = (props) => () => {
	throw Object.assign(new Error("fake failure"), props);
};

test("linksToPost counts only links to this post", () => {
	const links = (href) => linksToPost(a(href), "http://other.example/p", target);
	for (const href of [
		"http://jaysonknight.com/BLOG/archive/2005/02/08/my-post.aspx#12",
		"https://blog.jaysonknight.com/posts/target/",
		"http://www.JaysonKnight.com/posts/target",
		"http://jaysonknight.com/jayson/archive/2005/02/08/742.aspx",
		"https://web.archive.org/web/2005id_/http://jaysonknight.com/blog/archive/2005/02/08/742.aspx",
		"/web/20050210000000/http://jaysonknight.com/posts/target",
		"/utility/Redirect.aspx?U=http%3a%2f%2fjaysonknight.com%2fposts%2ftarget",
	])
		assert.ok(links(href), href);
	for (const href of [
		"http://jaysonknight.com/",
		"http://jaysonknight.com/blog/archive/2005/02/08.aspx",
		"http://jaysonknight.com/blog/category/742.aspx",
		"http://jaysonknight.com/blog/archive/2005/02/09/999.aspx",
		"http://notjaysonknight.com/posts/target",
		"http://jaysonknight.com.evil.example/posts/target",
		"/posts/target",
		"javascript:alert(1)",
	])
		assert.ok(!links(href), href);
});

test("a live page that links is verified live", async () => {
	const f = fake(() => page(good));
	assert.deepStrictEqual(await verify("http://other.example/p", f), { status: "verified", url: "http://other.example/p", via: "live" });
	assert.equal(f.calls.length, 1);
});

test("a parked live page falls back to the snapshot", async () => {
	const f = fake((u) =>
		isWayback(u) ? { status: 200, text: good, finalUrl: "https://web.archive.org/web/20050211000000id_/http://other.example/p" } : page("parked"),
	);
	assert.deepStrictEqual(await verify("http://other.example/p", f), {
		status: "verified",
		url: "https://web.archive.org/web/20050211000000/http://other.example/p",
		via: "wayback",
	});
	assert.equal(f.calls[1], "https://web.archive.org/web/20050209id_/http://other.example/p");
});

test("a home-page link only is no-link, as is a Wayback 404", async () => {
	assert.equal((await verify("http://other.example/p", fake(() => page(a("http://jaysonknight.com/"))))).status, "no-link");
	const gone = fake(() => page("", 404));
	assert.equal((await verify("http://other.example/p", gone)).status, "no-link");
	assert.equal(gone.calls.length, 2);
});

test("a redirect to the blog itself proves nothing", async () => {
	const f = fake((u) => (isWayback(u) ? page("", 404) : { status: 200, text: good, finalUrl: "http://jaysonknight.com/" }));
	assert.equal((await verify("http://other.example/p", f)).status, "no-link");
});

test("429, 5xx and timeouts are retried 3 times, then lookup-failed", async () => {
	for (const bad of [() => page("", 429), () => page("", 503), failWith({ name: "TimeoutError" })]) {
		const f = fake(bad);
		const delays = [];
		assert.equal((await verify("http://other.example/p", f, delays)).status, "lookup-failed");
		assert.equal(f.calls.filter(isWayback).length, 4);
		assert.equal(f.calls.length, 8);
		assert.deepStrictEqual(delays, [2000, 4000, 8000, 2000, 4000, 8000]);
	}
});

test("a Wayback failure is never no-link", async () => {
	for (const bad of [() => page("", 403), failWith({ code: "ECONNRESET" }), () => ({ status: 200, finalUrl: "http://elsewhere.example/" })]) {
		const f = fake((u) => (isWayback(u) ? bad() : page("parked")));
		assert.equal((await verify("http://other.example/p", f)).status, "lookup-failed");
	}
});

test("unsafe URLs are bad-url and never fetched", async () => {
	for (const url of [
		"javascript:alert(1)", "http://127.0.0.1/", "http://10.0.0.1/", "http://2130706433/", "http://[::1]/",
		"http://[::ffff:10.0.0.1]/", "http://localhost/", "ftp://other.example/", "http://u:p@other.example/", null,
	]) {
		const f = fake(() => page(good));
		assert.equal((await verify(url, f)).status, "bad-url", String(url));
		assert.equal(f.calls.length, 0);
	}
});

const snapshot = { status: 200, text: good, finalUrl: "https://web.archive.org/web/20050211000000id_/http://rebind.example/" };

test("a blocked live source still gets the Wayback check", async () => {
	const f = fake((u) => (isWayback(u) ? snapshot : failWith({ code: "BLOCKED" })()));
	assert.equal((await verify("http://rebind.example/", f)).via, "wayback");
	assert.equal(f.calls.length, 2);
});

test("a source on an unusual port is not fetched live but is checked in Wayback", async () => {
	const source = "http://old.example:8000/p";
	const url = `https://web.archive.org/web/20050209id_/${source}`;
	const net = fakeNet({ "old.example": "93.184.216.34", "web.archive.org": "93.184.216.34" }, { [source]: { body: good }, [url]: { body: good } });
	assert.equal((await verifyTrackback(trackback(source), target, both, net.fetcher)).via, "wayback");
	assert.deepStrictEqual(net.seen.map((s) => s.url), [url]);
});

test("fetcher allows only ports 80, 443 and 8080, on redirects too", async () => {
	const ok = ["http://a.example/", "https://a.example/", "http://a.example:443/", "http://a.example:8080/"];
	const routes = Object.fromEntries(ok.map((u) => [u, {}]));
	routes["http://a.example/r"] = { status: 302, headers: { location: "http://a.example:22/" } };
	const net = fakeNet({ "a.example": "93.184.216.34" }, routes);
	for (const url of ok) assert.equal((await net.fetcher(url)).status, 200, url);
	for (const url of ["http://a.example:22/", "http://a.example:8000/", "https://a.example:6379/", "http://a.example/r"])
		await assert.rejects(net.fetcher(url), blocked, url);
	assert.equal(net.seen.length, ok.length + 1);
});

test("an unparseable redirect is a plain error, so a Wayback hop is lookup-failed", async () => {
	const url = "https://web.archive.org/web/20050209id_/http://other.example/p";
	const net = fakeNet(
		{ "other.example": "93.184.216.34", "web.archive.org": "93.184.216.34" },
		{ "http://other.example/p": {}, [url]: { status: 302, headers: { location: "http://[" } } },
	);
	await assert.rejects(net.fetcher(url), (e) => e.code !== "BLOCKED" && /redirect/.test(e.message));
	const result = await verifyTrackback(trackback("http://other.example/p"), target, both, net.fetcher, { sleep: async () => {} });
	assert.equal(result.status, "lookup-failed");
});

test("a corrupt cache file starts an empty cache", async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-"));
	const file = path.join(dir, "cache.json");
	try {
		for (const junk of ["{\"trunc", "", "null"]) {
			fs.writeFileSync(file, junk);
			const f = fake(() => page(good));
			assert.equal((await cachedVerify(trackback("http://other.example/p"), target, both, f.fetcher, { file })).status, "verified", junk);
			assert.equal(Object.keys(JSON.parse(fs.readFileSync(file, "utf8"))).length, 1);
		}
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("an own-blog source is checked against the imported post", async () => {
	const f = fake(() => page(good));
	assert.deepStrictEqual(await verify("http://jaysonknight.com/blog/archive/2005/03/01/900.aspx", f), {
		status: "verified",
		url: "https://blog.jaysonknight.com/posts/citing",
		via: "own",
	});
	assert.equal((await verify("http://jaysonknight.com/blog/archive/2005/03/02/901.aspx", f)).status, "no-link");
	assert.equal(f.calls.length, 0);
	// Not imported: straight to Wayback, never the live site.
	await verify("http://jaysonknight.com/blog/archive/2004/01/01/5.aspx", f);
	assert.equal(f.calls.length, 1);
	assert.ok(isWayback(f.calls[0]));
});

test("definitive results are cached by URL and slug; failures are not", async () => {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tb-"));
	const file = path.join(dir, "sub", "cache.json");
	const run = (f, post = target) => cachedVerify(trackback("http://other.example/p"), post, both, f.fetcher, { file, sleep: async () => {} });
	try {
		await run(fake(() => page("", 429)));
		assert.ok(!fs.existsSync(file));
		// Live was only temporarily unavailable, so this no-link is not definitive.
		assert.equal((await run(fake((u) => page("", isWayback(u) ? 404 : 503)))).status, "no-link");
		assert.ok(!fs.existsSync(file));
		const ok = await run(fake(() => page(good)));
		const again = fake(() => page(""));
		assert.deepStrictEqual(await run(again), ok);
		assert.equal(again.calls.length, 0);
		await run(again, silent);
		assert.ok(again.calls.length > 0);
	} finally {
		fs.rmSync(dir, { recursive: true, force: true });
	}
});

test("only public addresses pass", () => {
	for (const ip of ["93.184.216.34", "8.8.8.8", "2606:4700::1111"]) assert.ok(isPublicAddress(ip), ip);
	for (const ip of [
		"0.0.0.0", "127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1",
		"168.63.129.16", "224.0.0.1", "255.255.255.255", "::", "::1", "fe80::1", "fe80::1%eth0", "fc00::1", "fd12::1", "fec0::1",
		"ff02::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "::ffff:8.8.8.8", "::127.0.0.1", "64:ff9b::7f00:1", "2002:7f00:1::",
		"2001::1", "2001:db8::1", "not-an-ip",
	])
		assert.ok(!isPublicAddress(ip), ip);
});

const answerWith = (list) => list.map((address) => ({ address, family: address.includes(":") ? 6 : 4 }));

// A stand-in for http.request: it resolves through opts.lookup, as net.connect does.
function fakeNet(dnsTable, routes, gap = 0) {
	const seen = [];
	const resolver = (host, opts, cb) => cb(null, answerWith([].concat(dnsTable[host])));
	const request = (url, opts, onResponse) => {
		const req = new EventEmitter();
		req.end = () =>
			opts.lookup(url.hostname, { all: true }, (err, addresses) => {
				if (err) return req.emit("error", err);
				seen.push({ url: url.href, at: Date.now(), headers: opts.headers, agent: opts.agent, addresses: addresses.map((x) => x.address) });
				const { status = 200, headers = {}, body = "" } = routes[url.href];
				const res = Object.assign(new PassThrough(), { statusCode: status, headers });
				onResponse(res);
				res.end(body);
			});
		return req;
	};
	return { seen, fetcher: createFetcher({ resolver, request, gap }) };
}
const blocked = { code: "BLOCKED" };

test("fetcher checks the address it connects to, on every redirect", async () => {
	const to = (location) => ({ status: 302, headers: { location } });
	const net = fakeNet(
		{ "a.example": "93.184.216.34", "evil.example": "10.0.0.5", "mixed.example": ["93.184.216.34", "::1"] },
		{
			"http://a.example/": to("/b"),
			"http://a.example/b": { body: "hi" },
			"http://a.example/e": to("http://evil.example/"),
			"http://a.example/l": to("http://[::ffff:127.0.0.1]/"),
			"http://a.example/f": to("file:///etc/passwd"),
		},
	);
	assert.deepStrictEqual(await net.fetcher("http://a.example/"), { status: 200, finalUrl: "http://a.example/b", text: "hi" });
	for (const url of ["http://evil.example/", "http://mixed.example/", "http://a.example/e", "http://a.example/l", "http://a.example/f", "http://127.0.0.1/", "file:///x"])
		await assert.rejects(net.fetcher(url), blocked, url);
	assert.ok(net.seen.every((s) => s.addresses.join() === "93.184.216.34" && s.agent === false));
	assert.deepStrictEqual(Object.keys(net.seen[0].headers).sort(), ["accept", "accept-encoding", "user-agent"]);
});

test("fetcher stops redirect loops, caps the body at 2 MB and unzips", async () => {
	const big = Buffer.alloc(3 * 1024 * 1024, "a");
	const net = fakeNet(
		{ "a.example": "93.184.216.34" },
		{
			"http://a.example/loop": { status: 301, headers: { location: "/loop" } },
			"http://a.example/big": { body: big },
			"http://a.example/gz": { headers: { "content-encoding": "gzip" }, body: zlib.gzipSync(big) },
		},
	);
	await assert.rejects(net.fetcher("http://a.example/loop"), /redirect/);
	for (const url of ["http://a.example/big", "http://a.example/gz"])
		assert.equal((await net.fetcher(url)).text, "a".repeat(2 * 1024 * 1024), url);
});

test("the real http.request resolves through the guard", async () => {
	let asked = 0;
	const resolver = (host, opts, cb) => (asked++, cb(null, answerWith(["127.0.0.1"])));
	await assert.rejects(createFetcher({ resolver, gap: 0 })("http://rebind.invalid/"), blocked);
	assert.equal(asked, 1);
});

test("fetcher times out", async () => {
	const fetcher = createFetcher({ resolver: () => {}, gap: 0, timeoutMs: 30 });
	const keepAlive = setTimeout(() => {}, 1000);
	await assert.rejects(fetcher("http://slow.invalid/"), { name: "TimeoutError" });
	clearTimeout(keepAlive);
});

test("fetcher spaces Wayback requests", async () => {
	const url = "https://web.archive.org/web/2005id_/http://x.example/";
	const net = fakeNet({ "web.archive.org": "93.184.216.34" }, { [url]: {} }, 60);
	await Promise.all([net.fetcher(url), net.fetcher(url)]);
	assert.ok(net.seen[1].at - net.seen[0].at >= 55);
});

// Task 3: rows and SQL.
const { toRow, toSql, dropReason } = require("./comments");
const reader = { slug: "p", sourceId: "7", kind: "comment", author: "O'Brien", authorUrl: "http://x.example/", title: "re: p", date: "2005-02-09T01:11:00.000Z", body: "a;\n\"b\" é" };
const SCHEMA = `CREATE TABLE "_emdash_comments" ("id" text primary key, "collection" text not null, "content_id" text not null, "parent_id" text, "author_name" text not null, "author_email" text not null, "author_user_id" text, "body" text not null, "status" text default 'pending' not null, "ip_hash" text, "user_agent" text, "moderation_metadata" text, "created_at" text default (datetime('now')), "updated_at" text default (datetime('now')))`;

test("toRow gives the fixed column values and a stable id", () => {
	const id = "wb_" + require("node:crypto").createHash("sha256").update(dedupeKey(reader)).digest("hex").slice(0, 24);
	assert.deepStrictEqual(toRow(reader, "CID"), {
		id, collection: "posts", content_id: "CID", parent_id: null, author_name: "O'Brien", author_email: "", author_user_id: null,
		body: "a;\n\"b\" é", status: "approved", ip_hash: null, user_agent: null, moderation_metadata: '{"source":"wayback"}',
		created_at: "2005-02-09T01:11:00.000Z", updated_at: "2005-02-09T01:11:00.000Z",
	});
	assert.strictEqual(toRow({ ...reader }, "CID").id, id);
});

test("a trackback row is named by its source host and ends with the verified URL", () => {
	const tb = { ...reader, kind: "trackback", author: "TrackBack", authorUrl: "http://blog.example.org/a.aspx", title: "", body: "excerpt", verifiedUrl: "https://web.archive.org/web/2005/http://blog.example.org/a.aspx" };
	const row = toRow(tb, "CID");
	assert.strictEqual(row.author_name, "blog.example.org");
	assert.strictEqual(row.body, `excerpt\n${tb.verifiedUrl}`);
});

test("toSql reads back identically and is idempotent", () => {
	const { DatabaseSync } = require("node:sqlite");
	const db = new DatabaseSync(":memory:");
	db.exec(SCHEMA);
	const row = toRow(reader, "CID");
	const sql = toSql([row]);
	assert.doesNotMatch(sql, /\b(BEGIN|COMMIT)\b/);
	db.exec(sql);
	db.exec(sql);
	assert.deepStrictEqual(db.prepare("SELECT * FROM _emdash_comments").all().map((r) => ({ ...r })), [row]);
});

test("dropReason: empty fields and spam", () => {
	assert.strictEqual(dropReason(reader), null);
	assert.strictEqual(dropReason({ ...reader, body: "" }), "empty body");
	assert.strictEqual(dropReason({ ...reader, author: "" }), "empty name");
	assert.strictEqual(dropReason({ ...reader, date: null }), "unparseable date");
	const links = (n) => Array.from({ length: n }, (_, i) => `http://www.a${i}.example/`).join("\n");
	assert.strictEqual(dropReason({ ...reader, body: links(4) }), null);
	assert.strictEqual(dropReason({ ...reader, body: links(5) }), "spam: 5 or more links");
	assert.strictEqual(dropReason({ ...reader, body: "cheap Viagra http://shop.example/" }), "spam: keyword with a link");
	assert.strictEqual(dropReason({ ...reader, authorUrl: null, body: "I got viagra mail again" }), null);
	assert.strictEqual(dropReason({ ...reader, body: "a specialist" }), null);
	// From real snapshots: a keyword in the text of someone who only has a name link is not spam.
	assert.strictEqual(dropReason({ ...reader, body: "a good excuse to drink or take valium" }), null);
	assert.strictEqual(dropReason({ ...reader, body: "no uri found for xxx.xxx.xxx.xxx" }), null);
	// A keyword in the name link itself is.
	assert.strictEqual(dropReason({ ...reader, authorUrl: "http://valium.example/", body: "Cool website!" }), "spam: keyword with a link");
	assert.strictEqual(dropReason({ ...reader, author: "online casino", body: "Nice" }), "spam: keyword with a link");
});

// R15: no email address or phone number is imported. Every address and number here is made up.
const { redact } = require("./comments");
const clean = (s) => redact(s).text;

test("redact removes email addresses, obfuscated ones included", () => {
	for (const s of [
		"jo.doe+x@mail.example.com", "mailto:jo@example.com", "MAILTO:jo@example.com?subject=hi", "jo%40example.com",
		"jo at example dot com", "jo AT example DOT co DOT uk", "jo [at] example [dot] com", "jo(at)example.com",
		"jo {at} example (dot) com", "jo @ example.com", "jo [@] example.com", "jo dot doe at example dot org", "jodoe at gmail.com",
		"jo@example dot com",
	])
		assert.strictEqual(clean(`write ${s} today`), "write [email removed] today", s);
	assert.strictEqual(clean("jo@example.com (Jo)."), "[email removed] (Jo).");
	assert.strictEqual(redact("a@b.example and c at d dot net").emails, 2);
});

test("redact removes phone numbers", () => {
	for (const s of ["(202) 555-0143", "202-555-0143", "202.555.0143", "202 555 0143", "1-202-555-0143", "+1 (202) 555-0143", "+44 20 555 0143", "+12025550143", "tel:+1-202-555-0143", "0202 555 0143", "02025-555-0143"])
		assert.strictEqual(clean(`number: ${s}.`), "number: [phone removed].", s);
	assert.strictEqual(clean("call me at 555-0143"), "call me at [phone removed]");
	assert.strictEqual(clean("my cell is 2025550143"), "my cell is [phone removed]");
	assert.strictEqual(redact("202-555-0143").phones, 1);
});

test("redact leaves dates, IPs, versions, ids and ordinary text alone", () => {
	for (const s of [
		"2005-02-09T01:11:00.000Z", "on 02-09-2005 1:11 AM", "192.168.100.200", "10.0.0.1:8080", "version 2.0.50727.1433", "build 8.00.2039",
		"KB 907417", "error 0x80070005", "id 2025550143", "{3F2504E0-4F89-11D3-9A0C-0305E82C3301}", "pages 100-2000", "1,000,000 hits",
		"look at microsoft.com today", "I was looking at the dot com bubble", "good at dot net stuff", "@Html.Partial(x)", "follow @someone",
		"http://example.com/blog/archive/2005/02/08/7421234567.aspx", "http://example.com/p?id=202-555-0143x", "+1 to that, 100% agreed",
	])
		assert.strictEqual(clean(s), s);
});

test("toRow redacts every field but hashes the unredacted key", () => {
	const dirty = { ...reader, author: "jo@example.com", body: "ring (202) 555-0143" };
	const row = toRow(dirty, "CID");
	assert.strictEqual(row.author_name, "[email removed]");
	assert.strictEqual(row.body, "ring [phone removed]");
	assert.strictEqual(row.id, "wb_" + require("node:crypto").createHash("sha256").update(dedupeKey(dirty)).digest("hex").slice(0, 24));
});

test("a trackback URL holding an address loses that part, or the row", () => {
	const tb = { ...reader, kind: "trackback", authorUrl: "http://a.example/x", title: "t", body: "b" };
	assert.strictEqual(toRow({ ...tb, verifiedUrl: "http://a.example/x?from=jo%40example.com" }, "CID").body, "t\nb\nhttp://a.example/x");
	assert.strictEqual(toRow({ ...tb, verifiedUrl: "http://a.example/u/jo@example.com/post" }, "CID"), null);
});

// Seen on a real Wayback capture: the response stream never finishes, so pipeline() never calls back.
function stuckRequest(bytes) {
	const { Readable } = require("node:stream");
	return (url, options, callback) => ({
		on() {
			return this;
		},
		end() {
			const res = new Readable({ read() {}, destroy() {} });
			res.statusCode = 200;
			res.headers = { "content-encoding": "gzip" };
			res.push(bytes);
			callback(res);
		},
	});
}

test("a body that stalls with nothing else keeping Node alive still times out", { timeout: 3000 }, async () => {
	const fetcher = createFetcher({ request: stuckRequest(require("node:zlib").gzipSync("x".repeat(100)).subarray(0, 12)), timeoutMs: 200 });
	await assert.rejects(fetcher("http://a.example/"), { name: "TimeoutError" });
});

test("a body that is not the gzip it claims to be is rejected at once", { timeout: 3000 }, async () => {
	const fetcher = createFetcher({ request: stuckRequest(Buffer.from("not gzip at all")), timeoutMs: 60000 });
	await assert.rejects(fetcher("http://a.example/"), /incorrect header check/);
});

// Review round 1: posts recovered twice, leftover entities, rows to review.
const { duplicateRemap, reviewRows } = require("./comments");
const recovered = (slug, title, ...text) => ({ slug, title, data: { content: text.map((t) => ({ _type: "block", children: [{ text: t }] })) } });

test("duplicateRemap maps X-N to X only when title and body text are the same", () => {
	const posts = [
		recovered("a", "One Space or Two?", "Same body text."),
		recovered("a-2", "One space or two", "Same body&nbsp;", "text"),
		recovered("a-3", "One Space or Two?", "A later, different post."),
		recovered("w", "Weekly Links", "links"),
		recovered("w-2", "Other title", "links"),
		recovered("top-10", "Ten", "x"),
		recovered("empty", "E"),
		recovered("empty-2", "E"),
	];
	assert.deepStrictEqual(duplicateRemap(posts), { "a-2": "a" });
});

test("toRow decodes leftover entities, before redaction, and keeps tag-like text", () => {
	const row = toRow({ ...reader, author: "Jo&#39;s", body: "&nbsp;it&amp;#39;s <b>bold</b>&nbsp;&amp;nbsp;and &lt;taps&gt; AT&T &bogus; jo&#64;example.com&nbsp;" }, "CID");
	assert.strictEqual(row.author_name, "Jo's");
	assert.strictEqual(row.body, "it's <b>bold</b>  and <taps> AT&T &bogus; [email removed]");
});

test("reviewRows lists rows with tag-like text and rows with 3 or more links", () => {
	const rows = [
		{ id: "tag", body: "see <a href=x>this</a>" },
		{ id: "links", body: "http://a.example/ (http://b.example/) www.c.example" },
		{ id: "plain", body: "a < b and c > d, <3 http://a.example/ http://b.example/" },
	];
	assert.deepStrictEqual(reviewRows(rows), { tags: ["tag"], links: ["links"] });
});

// Final review: one trackback per URL, double submits, near-empty comments, the undo statement.
const { collapse, UNDO } = require("./comments");
const entry = (id, minute, over = {}) => ({
	item: { kind: "comment", author: "Jo", body: "Same words here", ...over },
	row: { id, content_id: over.post || "P", created_at: new Date(Date.UTC(2005, 0, 1, 10, minute)).toISOString() },
});
const ids = (list) => list.map((x) => x.row.id);

test("collapse keeps the earliest trackback for each post and verified URL", () => {
	const tb = (id, minute, verifiedUrl, post) => entry(id, minute, { kind: "trackback", verifiedUrl, post, body: id });
	const out = collapse([tb("late", 50, "http://a.example/1"), tb("first", 0, "http://a.example/1"), tb("other-url", 1, "http://a.example/2"), tb("other-post", 2, "http://a.example/1", "Q")]);
	assert.deepStrictEqual(ids(out.kept).sort(), ["first", "other-post", "other-url"]);
	assert.deepStrictEqual(ids(out.sameUrl), ["late"]);
	assert.deepStrictEqual(out.doubles, []);
});

test("collapse removes a double submit: same post, author and text within 30 minutes", () => {
	const out = collapse([
		entry("copy", 29, { author: "JO", body: "same WORDS, here!" }),
		entry("first", 0),
		entry("thirty", 30),
		entry("other-post", 1, { post: "Q" }),
		entry("other-author", 1, { author: "Al" }),
		entry("other-body", 0, { body: "Different words" }),
	]);
	assert.deepStrictEqual(ids(out.doubles), ["copy"]);
	assert.deepStrictEqual(ids(out.kept).sort(), ["first", "other-author", "other-body", "other-post", "thirty"]);
});

test("collapse compares bodies before redaction", () => {
	const out = collapse([entry("a", 0, { body: "mail jo@example.com" }), entry("b", 1, { body: "mail al@example.com" })]);
	assert.deepStrictEqual(out.doubles, []);
});

test("a comment with fewer than 2 letters or digits is dropped", () => {
	for (const body of [".", ":)", "?!?", "&nbsp;&#33;", "a", "+1"]) assert.strictEqual(dropReason({ ...reader, body }), "body under 2 letters or digits", body);
	for (const body of ["ok", "+10", "好的"]) assert.strictEqual(dropReason({ ...reader, body }), null, body);
});

test("the undo statement removes every imported row and nothing else", () => {
	const { DatabaseSync } = require("node:sqlite");
	const db = new DatabaseSync(":memory:");
	db.exec(SCHEMA);
	const row = toRow(reader, "CID");
	db.exec(toSql([row, { ...row, id: "wb_edited", moderation_metadata: '{"reviewed":true}' }, { ...row, id: "wb_cleared", moderation_metadata: null }]));
	// "_" must be escaped: unescaped it would also match "wbx".
	db.exec(toSql([{ ...row, id: "wbx-unrelated", moderation_metadata: null }, { ...row, id: "01J-unrelated", moderation_metadata: '{"source":"web"}' }]));
	db.exec(UNDO);
	assert.deepStrictEqual(db.prepare("SELECT id FROM _emdash_comments ORDER BY id").all().map((r) => r.id), ["01J-unrelated", "wbx-unrelated"]);
});
