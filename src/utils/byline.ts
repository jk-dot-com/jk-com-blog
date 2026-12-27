type BylineRef = { slug: string; isGuest: boolean; websiteUrl: string | null; avatarStorageKey?: string | null };

/** The media route is keyed by storage key; the media id (`avatarMediaId`) is a 404. */
export const avatarSrc = (byline: BylineRef) =>
	byline.avatarStorageKey ? `/_emdash/api/media/file/${byline.avatarStorageKey}` : undefined;

/** Site authors link to the page sharing their byline slug (`/pages/about-me`); guests to their own site. */
export const bylineHref = (byline: BylineRef) =>
	byline.isGuest ? (byline.websiteUrl ?? undefined) : `/pages/${byline.slug}`;
