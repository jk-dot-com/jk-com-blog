import cloudflare from "@astrojs/cloudflare";
import { cacheCloudflare } from "@astrojs/cloudflare/cache";
import react from "@astrojs/react";
import { d1, r2, sandbox } from "@emdash-cms/cloudflare";
import { cloudflareEmail } from "@emdash-cms/cloudflare/plugins";
import { embedsPlugin } from "@emdash-cms/plugin-embeds";
import { aiSearch } from "@emdash-cms/plugin-ai-search";
import seo from "@moorage/plugin-seo";
import siteHealth from "@moorage/plugin-site-health";
import indexnow from "@tagperfect/emdash-plugin-indexnow";
import { formsPlugin } from "@emdash-cms/plugin-forms";
import webhookNotifier from "@emdash-cms/plugin-webhook-notifier";
import { defineConfig, fontProviders } from "astro/config";
import emdash from "emdash/astro";

// Public pages are served from Workers Cache. EmDash purges by these tags on publish and on menu,
// settings, widget and taxonomy edits; byline edits show up when maxAge expires.
const cached = {
	maxAge: 3600,
	swr: 86_400,
	tags: [
		"posts",
		"pages",
		"emdash:settings",
		"emdash:menu:primary",
		"emdash:menu:social",
		"emdash:widget-area:sidebar",
		"emdash:widget-area:footer",
		"emdash:taxonomy:category",
		"emdash:taxonomy:tag",
		// Purged by src/middleware.ts.
		"sections",
		"all",
	],
};

export default defineConfig({
	output: "server",
	adapter: cloudflare(),
	cache: { provider: cacheCloudflare() },
	// List public routes one by one: a catch-all would also cache /_emdash/.
	routeRules: {
		"/": cached,
		"/posts": cached,
		"/posts/[slug]": cached,
		"/pages/[slug]": cached,
		"/category/[slug]": cached,
		"/tag/[slug]": cached,
		"/archives/[year]/[month]": cached,
		"/photos": cached,
		"/rss.xml": cached,
		"/sitemap.xml": cached,
		"/sitemap-[collection].xml": cached,
	},
	image: {
		layout: "constrained",
		responsiveStyles: true,
	},
	integrations: [
		react(),
		emdash({
			database: d1({ binding: "DB", session: "auto", coalesce: true }),
			storage: r2({ binding: "MEDIA" }),
			// Cached pages are shared, so the editor toolbar has to be added in the browser.
			toolbar: "client",
			// Astro records the allowed image origin at build time; without it EmDash serves every image at full size.
			siteUrl: "https://blog.jaysonknight.com",
			plugins: [
				formsPlugin(),
				// Cloudflare Email Sending; the sender must be on a domain onboarded under Email Service.
				cloudflareEmail({
					from: { email: "cms@mail.jaysonknight.com", name: "JK.com Blog" },
				}),
				// Native plugins: they need React admin pages, Astro renderers, or direct runtime access.
				aiSearch(),
				embedsPlugin(),
			],
			// Sandboxed plugins run in isolated Dynamic Workers (needs Workers Paid + the LOADER binding).
			sandboxed: [seo, siteHealth, indexnow, webhookNotifier],
			// The hosted plugin registry is the default catalog once a sandbox runner is configured.
			sandboxRunner: sandbox(),
		}),
	],
	fonts: [
		{
			provider: fontProviders.google(),
			name: "Space Grotesk",
			cssVariable: "--font-heading",
			weights: [400, 500, 600, 700],
			fallbacks: ["system-ui", "sans-serif"],
		},
		{
			provider: fontProviders.google(),
			name: "JetBrains Mono",
			cssVariable: "--font-mono",
			weights: [400, 500, 700],
			fallbacks: ["monospace"],
		},
	],
	devToolbar: { enabled: false },
});
