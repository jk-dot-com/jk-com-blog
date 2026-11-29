// Check that a trackback's source really linked to the post. The URLs are 20 years old and the pages
// are untrusted: only public addresses are fetched, and HTML is parsed, never executed.
const dns = require("node:dns");
const fs = require("node:fs");
const http = require("node:http");
const https = require("node:https");
const net = require("node:net");
const path = require("node:path");
const zlib = require("node:zlib");
const { pipeline, Writable } = require("node:stream");
const { setTimeout: sleep } = require("node:timers/promises");
const { parseHTML } = require("linkedom");
const { matchPost } = require("./comments-parse");
const { DATA } = require("./paths");

const CACHE_FILE = path.join(DATA, "comments", "trackback-cache.json");
const BLOG = "https://blog.jaysonknight.com";
// The author's hosts: links to these count, and a source on one is the author's own (its live page is now the new blog).
const OWN_HOSTS = new Set(["jaysonknight.com", "www.jaysonknight.com", "blog.jaysonknight.com"]);
// url.port is "" for the scheme's default.
const PORTS = new Set(["", "80", "443", "8080"]);
const MAX_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 10;
const BACKOFF = [2000, 4000, 8000];
const HEADERS = { "user-agent": "Mozilla/5.0 (compatible; link-checker/1.0)", accept: "text/html,*/*;q=0.8", "accept-encoding": "identity" };

function blockList(type, ranges) {
	const list = new net.BlockList();
	for (const range of ranges) {
		const [address, bits] = range.split("/");
		list.addSubnet(address, Number(bits), type);
	}
	return list;
}
const PRIVATE_V4 = blockList("ipv4", [
	"0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24",
	"192.0.2.0/24", "192.88.99.0/24", "192.168.0.0/16", "198.18.0.0/15", "198.51.100.0/24", "203.0.113.0/24",
	"168.63.129.16/32", "224.0.0.0/4", "240.0.0.0/4",
]);
// IPv6 is allow-listed: only global unicast, which already excludes loopback, link-local, unique-local,
// multicast, IPv4-mapped and NAT64. Then the ranges inside it that tunnel to IPv4 or are not routed.
const GLOBAL_V6 = blockList("ipv6", ["2000::/3"]);
const SPECIAL_V6 = blockList("ipv6", ["2001::/23", "2001:db8::/32", "2002::/16", "3fff::/20"]);

function isPublicAddress(address) {
	const family = net.isIP(address);
	if (family === 4) return !PRIVATE_V4.check(address, "ipv4");
	if (family !== 6 || address.includes("%")) return false;
	return GLOBAL_V6.check(address, "ipv6") && !SPECIAL_V6.check(address, "ipv6");
}

const blocked = (message) => Object.assign(new Error(message), { code: "BLOCKED" });

// The checks that need no DNS. Returns the parsed URL or throws BLOCKED. `anyPort` is for a source
// that is only validated and named in a Wayback address, not connected to.
function safeUrl(text, { anyPort = false } = {}) {
	let url;
	try {
		url = new URL(text);
	} catch {
		throw blocked("not a URL");
	}
	if (url.protocol !== "http:" && url.protocol !== "https:") throw blocked(`protocol ${url.protocol}`);
	if (url.username || url.password) throw blocked("URL has credentials");
	const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "");
	if (host === "localhost" || host.endsWith(".localhost") || (net.isIP(host) && !isPublicAddress(host))) throw blocked(`private host ${host}`);
	if (!anyPort && !PORTS.has(url.port)) throw blocked(`port ${url.port}`);
	url.hash = "";
	return url;
}

// Passed to the request as its `lookup`, so the addresses checked are the ones connected to:
// there is no second resolution for DNS rebinding to change.
const guardedLookup = (resolver) => (hostname, options, callback) =>
	resolver(hostname, { ...options, all: true }, (error, addresses) => {
		if (error) return callback(error);
		if (!addresses.length || !addresses.every((a) => isPublicAddress(a.address)))
			return callback(blocked(`${hostname} resolves to a non-public address`));
		if (options.all) callback(null, addresses);
		else callback(null, addresses[0].address, addresses[0].family);
	});

const DECODERS = { gzip: zlib.createGunzip, "x-gzip": zlib.createGunzip, deflate: zlib.createInflate, br: zlib.createBrotliDecompress };

// At most MAX_BYTES of the decoded body. Wayback replays compressed captures even when asked not to.
function readBody(res) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		const done = () => resolve(Buffer.concat(chunks).subarray(0, MAX_BYTES).toString("utf8"));
		const sink = new Writable({
			write(chunk, _encoding, next) {
				chunks.push(chunk);
				size += chunk.length;
				if (size < MAX_BYTES) return next();
				done();
				res.destroy();
			},
		});
		const decoder = DECODERS[res.headers["content-encoding"]?.toLowerCase()]?.();
		// pipeline() waits for every stream to close, and a finished response may never do so.
		decoder?.on("error", reject);
		pipeline(res, ...(decoder ? [decoder] : []), sink, (error) => (error ? reject(error) : done()));
	});
}

// `request` replaces http(s).request in tests. Redirects are followed here so each hop is checked.
function createFetcher({ resolver = dns.lookup, request, gap = 1000, timeoutMs = 20000 } = {}) {
	const lookup = guardedLookup(resolver);
	let nextWayback = 0;

	async function hop(url) {
		if (url.hostname === "web.archive.org") {
			const now = Date.now();
			const at = Math.max(now, nextWayback);
			nextWayback = at + gap;
			if (at > now) await sleep(at - now);
		}
		const abort = new AbortController();
		const { signal } = abort;
		let timer;
		try {
			return await new Promise((resolve, reject) => {
				// Not AbortSignal.timeout(): its timer lets Node exit with a stalled body still pending. Rejecting here
				// too settles the hop even when aborting a finished request raises nothing.
				timer = setTimeout(() => {
					abort.abort();
					reject(new Error("deadline"));
				}, timeoutMs);
				const send = request || (url.protocol === "https:" ? https : http).request;
				// agent: false, so no pooled or proxying connection skips the lookup.
				const req = send(url, { headers: HEADERS, lookup, agent: false, signal }, (res) => {
					const status = res.statusCode;
					const location = status >= 300 && status < 400 && res.headers.location;
					if (location) {
						resolve({ status, location });
						res.destroy();
					} else readBody(res).then((text) => resolve({ status, text }), reject);
				});
				req.on("error", reject);
				req.end();
			});
		} catch (error) {
			if (signal.aborted) throw Object.assign(new Error(`timed out after ${timeoutMs} ms`), { name: "TimeoutError" });
			throw error;
		} finally {
			clearTimeout(timer);
		}
	}

	return async function fetcher(start) {
		let url = safeUrl(start);
		for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects++) {
			const { status, location, text } = await hop(url);
			if (!location) return { status, finalUrl: url.href, text };
			const next = URL.parse(location, url);
			if (!next) throw new Error("unparseable redirect location");
			url = safeUrl(next.href);
		}
		throw new Error("too many redirects");
	};
}

const WAYBACK_PREFIX = /^(?:(?:https?:)?\/\/web\.archive\.org)?\/web\/\d+(?:[a-z]{2}_)?\/(?=https?:)/i;
const unarchive = (href) => href.trim().replace(WAYBACK_PREFIX, "");

function isPostLink(href, base, post) {
	let url = URL.parse(unarchive(href), base);
	if (url?.pathname.toLowerCase() === "/utility/redirect.aspx") {
		const wrapped = [...url.searchParams].find(([key]) => key.toLowerCase() === "u")?.[1];
		url = wrapped ? URL.parse(unarchive(wrapped), url) : null;
	}
	if (!url || !/^https?:$/.test(url.protocol) || !OWN_HOSTS.has(url.hostname)) return false;
	const pathname = url.pathname.toLowerCase().replace(/\/$/, "");
	const paths = post.oldPaths.map((p) => p.toLowerCase());
	if (paths.includes(pathname) || pathname === `/posts/${post.slug.toLowerCase()}`) return true;
	// Only post permalinks: category, feed and date-list pages also end in a number.
	const id = pathname.match(/\/(?:archive\/\d{4}\/\d\d\/\d\d|posts)\/(\d+)\.aspx$/)?.[1];
	return !!id && paths.some((p) => p.endsWith(`/${id}.aspx`));
}

function linksToPost(html, pageUrl, post) {
	const base = unarchive(pageUrl);
	// As in parseComments: linkedom drops the rest of a page after a stray CDATA opener.
	const { document } = parseHTML(html.replace(/<!\[CDATA\[/g, "&lt;![CDATA["));
	return [...document.querySelectorAll("a[href]")].some((a) => isPostLink(a.getAttribute("href"), base, post));
}

const isOwn = (url) => OWN_HOSTS.has(URL.parse(url)?.hostname);

// A response, or {error} once the retries are used up. 429, 5xx and timeouts are retried; with
// `retryAll` so is any network error (Wayback resets and refuses connections when rate limiting).
async function lookUp(url, fetcher, wait, retryAll) {
	for (let attempt = 0; ; attempt++) {
		let error;
		let transient;
		try {
			const res = await fetcher(url);
			if (res.status !== 429 && res.status < 500) return res;
			error = `HTTP ${res.status}`;
			transient = true;
		} catch (e) {
			if (e.code === "BLOCKED") throw e;
			error = e.message;
			transient = e.name === "TimeoutError";
		}
		if (!(transient || retryAll) || attempt === BACKOFF.length) return { error, transient };
		await wait(BACKOFF[attempt]);
	}
}

// `provisional` marks a no-link reached while the live site was only temporarily unavailable.
async function check(item, post, posts, fetcher, wait) {
	let source;
	try {
		source = safeUrl(item.authorUrl, { anyPort: true }).href;
	} catch (e) {
		return { status: "bad-url", detail: e.message };
	}
	let live;
	if (isOwn(source)) {
		const match = matchPost(source, "", posts);
		const own = match.slug && posts.find((p) => p.slug === match.slug);
		if (own) {
			const hrefs = own.data.content.flatMap((block) => block.markDefs || []).map((def) => def.href);
			if (hrefs.some((href) => href && isPostLink(href, "http://jaysonknight.com", post)))
				return { status: "verified", url: `${BLOG}/posts/${own.slug}`, via: "own" };
			return { status: "no-link", detail: `imported post ${own.slug} has no link` };
		}
	} else {
		try {
			live = await lookUp(source, fetcher, wait, false);
		} catch (e) {
			// Not fetched (private address or port, here or on a redirect); the archive can still answer.
			if (e.code !== "BLOCKED") throw e;
			live = { error: e.message, transient: false };
		}
		// A source that now redirects to the blog would "link" to it through the blog's own pages.
		if (live.status >= 200 && live.status < 300 && !isOwn(live.finalUrl) && linksToPost(live.text, live.finalUrl, post))
			return { status: "verified", url: source, via: "live" };
	}

	const day = (item.date || post.date).slice(0, 10).replaceAll("-", "");
	const snapshot = await lookUp(`https://web.archive.org/web/${day}id_/${source}`, fetcher, wait, true);
	const noLink = (detail) => ({ status: "no-link", detail, provisional: !!live?.transient });
	if (snapshot.status === 404) return noLink("no snapshot (Wayback 404)");
	const failed = (detail) => ({ status: "lookup-failed", detail: `Wayback: ${detail}` });
	if (snapshot.error) return failed(snapshot.error);
	if (!(snapshot.status >= 200 && snapshot.status < 300)) return failed(`HTTP ${snapshot.status}`);
	const original = snapshot.finalUrl.match(/^https:\/\/web\.archive\.org\/web\/\d+(?:id_)?\/(.+)$/)?.[1];
	if (!original) return failed(`ended outside a snapshot at ${snapshot.finalUrl}`);
	if (!isOwn(source) && isOwn(original)) return noLink("snapshot redirects to the blog");
	if (!linksToPost(snapshot.text, original, post)) return noLink("no link to the post, live or archived");
	return { status: "verified", url: snapshot.finalUrl.replace(/(\/web\/\d+)id_\//, "$1/"), via: "wayback" };
}

async function run(item, post, posts, fetcher, wait) {
	try {
		return await check(item, post, posts, fetcher, wait);
	} catch (e) {
		// BLOCKED here came from the Wayback lookup: the live one is caught in check().
		return { status: e.code === "BLOCKED" ? "bad-url" : "lookup-failed", detail: e.message };
	}
}

async function verifyTrackback(item, post, posts, fetcher, { sleep: wait = sleep } = {}) {
	const { provisional, ...result } = await run(item, post, posts, fetcher, wait);
	return result;
}

// A missing or corrupt file is an empty cache: it only saves repeat lookups.
function readCache(file) {
	if (!fs.existsSync(file)) return {};
	const text = fs.readFileSync(file, "utf8");
	try {
		return JSON.parse(text) || {};
	} catch {
		return {};
	}
}

// verifyTrackback with verified and no-link results kept by source URL and slug.
// shortcut: rereads and rewrites the whole file each time and assumes calls run one at a time;
// hold it in memory if there are ever thousands of trackbacks.
async function cachedVerify(item, post, posts, fetcher, { file = CACHE_FILE, sleep: wait = sleep } = {}) {
	const cache = readCache(file);
	const key = JSON.stringify([item.authorUrl, post.slug]);
	if (Object.hasOwn(cache, key)) return cache[key];
	const { provisional, ...result } = await run(item, post, posts, fetcher, wait);
	if (!provisional && (result.status === "verified" || result.status === "no-link")) {
		cache[key] = result;
		fs.mkdirSync(path.dirname(file), { recursive: true });
		fs.writeFileSync(`${file}.tmp`, JSON.stringify(cache, null, "\t"));
		fs.renameSync(`${file}.tmp`, file);
	}
	return result;
}

module.exports = { linksToPost, verifyTrackback, cachedVerify, createFetcher, isPublicAddress, CACHE_FILE };
