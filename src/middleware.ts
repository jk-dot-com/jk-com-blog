import { defineMiddleware } from "astro:middleware";

// Report-only: violations are logged by /csp-report and nothing is blocked.
const CSP = [
	"default-src 'self'",
	"script-src 'self' 'unsafe-inline' https://static.cloudflareinsights.com https://challenges.cloudflare.com",
	"style-src 'self' 'unsafe-inline'",
	"img-src 'self' data: https:",
	"font-src 'self'",
	"connect-src 'self' https://cloudflareinsights.com",
	"frame-src https:",
	"object-src 'none'",
	"base-uri 'self'",
	"form-action 'self'",
	"frame-ancestors 'self'",
	"report-uri /csp-report",
].join("; ");

export const onRequest = defineMiddleware(async ({ url, request, cache }, next) => {
	const response = await next();
	const { pathname } = url;

	// EmDash (1.8) doesn't purge cached pages when a Section changes, and /photos and posts render Sections.
	if (pathname.startsWith("/_emdash/api/sections") && !["GET", "HEAD"].includes(request.method) && response.ok && cache.enabled) {
		// A failed purge must not fail the save; the page then updates when maxAge expires.
		await cache.invalidate({ tags: ["sections"] }).catch((error) => console.error("[cache] sections purge failed:", error));
	}

	const type = response.headers.get("content-type") ?? "";
	if (pathname.startsWith("/_emdash") || response.status !== 200) return response;

	// Resized media keeps its URL (media keys are unique), so browsers can hold it for 30 days.
	if (pathname === "/_image") {
		const headers = new Headers(response.headers);
		headers.set("Cache-Control", "public, max-age=2592000");
		return new Response(response.body, { status: 200, headers });
	}

	// EmDash owns the sitemaps and only lists collections, so add the hand-written /photos page here.
	if (pathname === "/sitemap-pages.xml") {
		const xml = await response.text();
		const origin = xml.match(/<loc>(https?:\/\/[^/<]+)/)?.[1] ?? url.origin;
		return new Response(xml.replace("</urlset>", `  <url>\n    <loc>${origin}/photos</loc>\n  </url>\n</urlset>`), {
			status: 200,
			headers: response.headers,
		});
	}

	if (type.includes("text/html")) {
		const headers = new Headers(response.headers);
		headers.set("Content-Security-Policy-Report-Only", CSP);
		return new Response(response.body, { status: 200, headers });
	}
	return response;
});
