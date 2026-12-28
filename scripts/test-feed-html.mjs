// Run: node scripts/test-feed-html.mjs
import assert from "node:assert/strict";
import { feedHtml } from "../src/utils/feed-html.ts";

const out = feedHtml(
	[
		{ _type: "block", style: "normal", markDefs: [{ _key: "a", _type: "link", href: "javascript:alert(1)" }, { _key: "b", _type: "link", href: "/posts/x" }], children: [{ _type: "span", text: "bad", marks: ["a"] }, { _type: "span", text: "<ok>", marks: ["b"] }] },
		{ _type: "code", code: "a < b" },
		{ _type: "image", asset: { url: "/m.jpg" }, alt: '"q"' },
		{ _type: "unknown" },
	],
	"https://e.test",
);
assert.ok(!out.includes("javascript:"));
assert.ok(out.includes('<a href="https://e.test/posts/x">&lt;ok&gt;</a>'));
assert.ok(out.includes("<pre><code>a &lt; b</code></pre>"));
assert.ok(out.includes('<img src="https://e.test/m.jpg" alt="&quot;q&quot;" />'));
console.log("ok");
