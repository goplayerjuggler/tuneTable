// Run-time settings, without UI. Each defaults to false, and can be turned on
// with a URL parameter (?enableArtistTags=true) or from the console
// (tuneTableSettings.enableArtistTags = true, then filter or search to redraw).
const params = new URLSearchParams(globalThis.location?.search);

export const settings = {
	/** Show the tags of credited artists in the tune list, and search and filter by them. */
	enableArtistTags: params.get("enableArtistTags") === "true"
};
globalThis.tuneTableSettings = settings;

/** The tags of a reference that are in use. */
export const referenceTags = (ref) => [
	...new Set(
		[ref.tags, settings.enableArtistTags && ref.artistTags].flatMap(
			(tags) => tags || []
		)
	)
];
