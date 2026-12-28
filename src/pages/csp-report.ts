import type { APIRoute } from "astro";

// Browsers post CSP violation reports here; they show up in Workers Logs. Anyone can post, so cap the size.
export const POST: APIRoute = async ({ request }) => {
	if (Number(request.headers.get("content-length")) <= 8192) {
		console.log("csp-report", (await request.text()).slice(0, 2000));
	}
	return new Response(null, { status: 204 });
};
