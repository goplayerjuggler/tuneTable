import { referenceTags } from "./settings.js";
/**
 * Adds line breaks to plain text to limit width, preserving words where possible.
 * @param {string} text - The input plain text.
 * @param {number} maxWidth - The maximum width of each line.
 * @param {number} minWidth - The minimum width before trying to break a word (not used unless a word is too long).
 * @param {string} newLinePrefix - The prefix to add at the start of each new line.
 * @returns {string} - The text with line breaks and optional prefixes.
 */
function addLineBreaks(text, maxWidth = 40, newLinePrefix = "N:") {
	const words = text.split(/\s+/);
	const lines = [];
	let currentLine = "";

	for (let i = 0; i < words.length; i++) {
		let word = words[i];

		// If the word is longer than maxWidth, forcibly break it
		while (word.length > maxWidth) {
			if (currentLine.length > 0) {
				lines.push(currentLine);
				currentLine = "";
			}
			lines.push(word.slice(0, maxWidth));
			word = word.slice(maxWidth);
		}

		// If adding the word would exceed maxWidth
		if (currentLine.length && currentLine.length + 1 + word.length > maxWidth) {
			lines.push(currentLine);
			currentLine = word;
		} else {
			// Add a space if not the first word in the line
			currentLine = currentLine.length ? currentLine + " " + word : word;
		}
	}
	if (currentLine.length > 0) lines.push(currentLine);

	// Add prefix
	return lines.map((l) => newLinePrefix + l).join("\n");
}

const noCrossRefLink = (label) => `[${label}]`;
//label=>`[${label}] (cross-reference not on-screen)`;

// Replace:
// - line returns with <br />
// - [label](target) patterns in note text.
// Internal ID patterns (ttId=, theSessionId=) become anchor links to the target tune's row;
// all other patterns become external links.
function formatNoteLinks(text, setUpCrossRefLink = noCrossRefLink) {
	return text
		.replace(/\n/g, "<br />")
		.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, target) => {
			if (/^(?:ttId|theSessionId)=/.test(target)) {
				return setUpCrossRefLink(label, target);
			}
			return `<a href="${target}" target="_blank" rel="noopener noreferrer">${label}</a>`;
		});
}

const externalLink = (url, text) =>
	`<a href="${url}" target="_blank" rel="noopener noreferrer">${text}</a>`;

/** Notes as HTML: markdown links, bare URLs and ``` blocks. */
const formatNotes = (text, setUpCrossRefLink, onUrl) =>
	formatNoteLinks(text, setUpCrossRefLink)
		.replace(/(?<!")https?:\/\/[^\s<>"']+/g, (url) => {
			try {
				const { hostname, pathname, search } = new URL(url);
				onUrl?.(url);
				return externalLink(url, hostname + pathname + search);
			} catch {
				// In case URL parsing fails, leave the original
				return url;
			}
		})
		.replace(/```([^`]+)```/g, "<pre>$1</pre>");

/** Links shown as their domain, so as not to waste space on the full URL. */
const domainLinks = (urls) =>
	urls
		.map((url) =>
			externalLink(url, url.match(/^(?:https?:\/\/)?(?:www\.)?([^/]+)/)[1])
		)
		.join(" ");

// Reference types marked in a reference's header line; others (web, book, none) are not.
const REFERENCE_TYPE_ICONS = { audio: "🎧", video: "🎬" };

const formatReference = (ref, acc, setUpCrossRefLink = noCrossRefLink) => {
	let notesHtml = "";
	if (ref.notes || ref.album) {
		// "album: X | Track 4 (3:17)"; multi-line notes stay on their own lines
		const sep = ref.notes?.includes("\n") ? "\n" : " | ";
		const rawText = [ref.album && `album: ${ref.album}`, ref.notes]
			.filter(Boolean)
			.join(sep);
		const formattedNotes = formatNotes(rawText, setUpCrossRefLink, (url) => {
			if (/^https?:\/\/thesession\.org\/tunes\/\d+/.test(url))
				acc.hasTheSessionLink = true;
		});

		const lines = rawText.split("\n");
		if (lines.length > 12) {
			const truncatedNotes = formatNoteLinks(
				lines.slice(0, 5).join("\n"),
				setUpCrossRefLink
			);
			notesHtml = `
					<div class="notes notes-truncated"">
					  ${truncatedNotes}
					  <br /><button class="more-btn" onclick="expandNotes(this)">More…</button>
					</div>
					<div class="notes notes-full" style="display: none;">
					  ${formattedNotes}
					  <br /><button class="more-btn" onclick="collapseNotes(this)">Less</button>
					</div>`;
		} else {
			notesHtml = `<div class="notes">${formattedNotes}</div>`;
		}
	}
	// All the links, each shown as its domain so as not to waste space on the full url.
	// An entry written by hand may have `urls`; one from an entity has `url` and `moreUrls`.
	const urls = [
		...new Set([ref.urls ?? ref.url, ref.moreUrls ?? []].flat().filter(Boolean))
	];
	if (urls.some((url) => /\/\/(www\.)?thesession\.org\/tunes\/\d+/.test(url)))
		acc.hasTheSessionLink = true;
	const links = domainLinks(urls);
	const theSession = ref.theSessionRecordingId
		? `${links ? " " : ""}<a href="https://thesession.org/recordings/${ref.theSessionRecordingId}" target="_blank" rel="noopener noreferrer">thessession</a>`
		: "";
	const iti = ref.itirid
		? `${links || ref.theSessionRecordingId ? " " : ""}<a href="https://www.irishtune.info/album/${ref.itirid}/" target="_blank" rel="noopener noreferrer">irishtune.info</a>`
		: "";
	const icon = REFERENCE_TYPE_ICONS[ref.type];
	const typeMark = icon
		? `<span role="img" aria-label="${ref.type}" title="${ref.type}">${icon}</span> `
		: "";
	const artists =
		ref.artists && (acc.artistsHtml?.(ref.artists) ?? ref.artists);
	const refHeader =
		ref.artists && links
			? `<div class="url">${typeMark}${artists} ${links}${theSession + iti}</div>`
			: ref.artists
				? `<div class="artists">${typeMark}${artists}</div>`
				: links
					? `<div class="url">${typeMark}${links}</div>`
					: "";
	const refItemId = ref._crId ? ` id="cr-r${ref._crId}"` : "";
	const tuneListHtml = ref._tuneList
		? `<div class="notes tune-list">${formatNoteLinks(ref._tuneList, setUpCrossRefLink)}</div>`
		: "";
	const tags = referenceTags(ref);
	const tagsHtml = tags.length
		? `<div class="reference-tags">${acc.tagHtml ? tags.map(acc.tagHtml).join(" ") : `tags: ${tags.join(", ")}`}</div>`
		: "";
	acc.referencesHtml += `
		<div class="reference-item"${refItemId}>

			${refHeader}
			${notesHtml}
			${tuneListHtml}
			${tagsHtml}
		</div>`;
};

/**
 * Reads the X: (reference number) header of an ABC setting.
 * @param {string} abc
 * @returns {string|null} The trimmed value, or null if there is no X header.
 */
const getAbcX = (abc) => abc.match(/^X:\s*(.*?)\s*$/m)?.[1] || null;

/**
 * Indices of the settings in `abcArray` whose X header equals `x`.
 * Callers decide what to do with zero or several matches.
 * @param {string[]} abcArray
 * @param {string|number} x
 * @returns {number[]}
 */
const findAbcIndicesByX = (abcArray, x) =>
	abcArray.flatMap((abc, i) => (getAbcX(abc) === String(x).trim() ? [i] : []));

export {
	addLineBreaks,
	findAbcIndicesByX,
	formatNoteLinks,
	formatNotes,
	domainLinks,
	formatReference,
	getAbcX
};
