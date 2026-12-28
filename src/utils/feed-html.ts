import { escapeHTML, toHTML, uriLooksSafe } from "@portabletext/to-html";

type Img = { src?: string; alt?: string; caption?: string; asset?: { url?: string } };
type Span = { text?: string };

// Feed readers resolve nothing, so every URL has to be absolute.
export function feedHtml(content: unknown, origin: string): string {
	if (!Array.isArray(content)) return "";
	const abs = (href: string) => escapeHTML(new URL(href, origin).href);
	const img = (i: Img) => {
		const src = i.asset?.url ?? i.src;
		return src && uriLooksSafe(src) ? `<img src="${abs(src)}" alt="${escapeHTML(i.alt ?? "")}" />` : "";
	};

	return toHTML(content, {
		onMissingComponent: false,
		components: {
			types: {
				code: ({ value }) => `<pre><code>${escapeHTML(value.code ?? "")}</code></pre>`,
				break: () => "<hr />",
				image: ({ value }) => img(value),
				gallery: ({ value }) => (value.images ?? []).map(img).join(""),
				table: ({ value }) =>
					`<table>${(value.rows ?? [])
						.map(
							(row: { cells?: { isHeader?: boolean; content?: Span[] }[] }) =>
								`<tr>${(row.cells ?? [])
									.map((cell) => {
										const tag = cell.isHeader ? "th" : "td";
										const text = (cell.content ?? []).map((s) => s.text ?? "").join("");
										return `<${tag}>${escapeHTML(text)}</${tag}>`;
									})
									.join("")}</tr>`,
						)
						.join("")}</table>`,
			},
			marks: {
				link: ({ children, value }) => {
					const href: string = value?.href ?? "";
					return href && uriLooksSafe(href) ? `<a href="${abs(href)}">${children}</a>` : children;
				},
			},
		},
	});
}
