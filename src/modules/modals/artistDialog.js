import { domainLinks, formatNotes } from "../../utils.js";

// The popup about an artist, opened from their name in a reference.
// A native modal <dialog> gives focus trapping, Esc and focus restoration.

const el = (tag, props = {}, ...children) => {
	const node = Object.assign(document.createElement(tag), props);
	node.append(...children.filter(Boolean));
	return node;
};

// ignores anything in brackets, case, accents and the style of apostrophe
const norm = (name) =>
	name
		.replace(/\s*\([^)]*\)/g, "")
		.normalize("NFD")
		.replace(/\p{M}/gu, "")
		.replace(/’/g, "'")
		.trim()
		.toLowerCase();

/** An artist's name and alternative spellings (`aka`: an array, or one string). */
export const namesOf = (a) => [a.name, ...[].concat(a.aka ?? [])].filter(Boolean);

/**
 * A predicate: is there enough about an artist to be worth a popup?
 * A single instrument isn't, as the credit line already tends to show it.
 */
export function artistInfoTest(tunes) {
	const composers = new Set(
		tunes.flatMap((t) => t.composer?.split("; ").map(norm) ?? [])
	);
	return (a) =>
		a.instruments?.length > 1 ||
		[a.b, a.d].some(Boolean) ||
		[a.aka, a.c, a.tags, a.notes, a.urls, a.url].some((v) => v?.length) ||
		namesOf(a).some((n) => composers.has(norm(n)));
}

/** Wrap the names of known artists, in a reference's credit line, in buttons. */
export function linkArtists(line, artists = [], hasInfo = () => true) {
	const ids = new Map(
		artists.flatMap((a, i) =>
			hasInfo(a) ? namesOf(a).map((n) => [n, i]) : []
		)
	);
	if (!ids.size) return line;
	const names = [...ids.keys()]
		.sort((a, b) => b.length - a.length)
		.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
	return line.replace(
		new RegExp(`(?<![\\p{L}\\p{N}])(${names.join("|")})(?![\\p{L}\\p{N}])`, "gu"),
		(name) =>
			`<button type="button" class="artist-link" aria-haspopup="dialog" data-artist="${ids.get(name)}">${name}</button>`
	);
}

export function openArtistDialog(artist, { instruments = {}, tunes, onTune }) {
	const names = new Set(namesOf(artist).map(norm));
	const compositions = tunes.filter((t) =>
		t.composer?.split("; ").some((c) => names.has(norm(c)))
	);
	const facts = [
		["Also known as", artist.aka],
		["Instruments", artist.instruments?.map((k) => instruments[k]?.en ?? k)],
		["Country", artist.c],
		["Tags", artist.tags]
	]
		.map(([label, v]) => [label, [].concat(v ?? []).join(", ")])
		.filter(([, v]) => v);

	// "(b)", "(? – d)" or "(b – d)"
	const years = artist.d ? `${artist.b ?? "?"} – ${artist.d}` : artist.b;

	const notes = [].concat(artist.notes ?? []);
	const urls = [].concat(artist.urls ?? artist.url ?? []);

	const dialog = el("dialog", { className: "artist-dialog" });
	dialog.setAttribute("aria-labelledby", "artistDialogTitle");
	dialog.append(
		el("h2", { id: "artistDialogTitle", textContent: years ? `${artist.name} (${years})` : artist.name }),
		el("dl", {}, ...facts.flatMap(([label, v]) => [
			el("dt", { textContent: label }),
			el("dd", { textContent: v })
		])),
		notes.length
			?
			el("div", { innerHTML: formatNotes(notes.join("\n")) })
			: "",
		urls.length ? el("p", { innerHTML: domainLinks(urls) }) : ""
	);
	if (compositions.length)
		dialog.append(
			el("h3", { textContent: "Compositions in this library" }),
			el("ul", {}, ...compositions.map((tune) =>
				el("li", {}, el("button", {
					type: "button",
					className: "artist-link",
					textContent: tune.name,
					onclick: () => {
						dialog.close();
						onTune(tune);
					}
				}))
			))
		);
	dialog.append(
		el("button", { type: "button", className: "filter-select artist-close", textContent: "Close", onclick: () => dialog.close() })
	);
	dialog.addEventListener("close", () => dialog.remove());
	document.body.append(dialog);
	dialog.showModal();
}
