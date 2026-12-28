type BylineRef = { slug: string; isGuest: boolean; websiteUrl: string | null; avatarStorageKey?: string | null };

/** The media route is keyed by storage key; the media id (`avatarMediaId`) is a 404. */
export const avatarSrc = (byline: BylineRef) => {
	if (!byline.avatarStorageKey) return undefined;
	const path = `/_emdash/api/media/file/${byline.avatarStorageKey}`;
	// Avatars display at 96px or less, so serve a 2x resize. Dev keeps the local original.
	if (!import.meta.env.PROD) return path;
	return `/_image?href=${encodeURIComponent(`https://blog.jaysonknight.com${path}`)}&w=192&h=192&f=webp&fit=cover`;
};

/** Site authors link to the page sharing their byline slug (`/pages/about-me`); guests to their own site. */
export const bylineHref = (byline: BylineRef) =>
	byline.isGuest ? (byline.websiteUrl ?? undefined) : `/pages/${byline.slug}`;
