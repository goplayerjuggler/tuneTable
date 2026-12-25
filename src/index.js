"use strict";
import "./styles.css";

import {
	normaliseKey,
	sort as sortTunesArray,
	contourToSvg,
	sortConstants,
	canDoubleBarLength,
	canHalveBarLength,
	convertStandardTune,
	convertToStandardTune
} from "@goplayerjuggler/abc-tools";

import manifest from "./generated/tune-lists-manifest.json";
import {
	processTuneData,
	reprocessTune,
	stripDerivedAka
} from "./processTuneData.js";
// import theSessionImport from "./thesession-import.js";
import AbcJs from "abcjs";
import AbcModal from "./modules/modals/AbcModal.js";
import EditModal from "./modules/modals/EditModal.js";
import AddTunesModal from "./modules/modals/AddTunesModal.js";
import LoadJsonModal from "./modules/modals/LoadJsonModal.js";
import {
	TuneListSelectorModal,
	relativeTime
} from "./modules/modals/TuneListSelectorModal.js";
import TuneListSlotManager from "./modules/TuneListSlotManager.js";

import TheSessionImportModal from "./modules/modals/TheSessionImportModal.js";
import TuneSelectionsModal from "./modules/modals/TuneSelectionsModal.js";
import { eventBus } from "./modules/events/EventBus.js";
import javascriptify from "@goplayerjuggler/abc-tools/src/javascriptify.js";
import IntroModal from "./modules/modals/IntroModal.js";
import { formatReference } from "./utils.js";
import { referenceTags } from "./settings.js";
import { artistInfoTest, linkArtists, namesOf, openArtistDialog } from "./modules/modals/artistDialog.js";
import {
	createEntityModel,
	hydrateReferencesFromEntities
} from "./entityReferences.mjs";

// Legacy key kept for one-time cleanup only
const storageKey = "tunesData";
const CURRENT_LIST_KEY = "currentTuneList";
window.currentSortType = sortConstants.PREDEFINED_SORT_NAMES[0];

let editModal,
	getAbcModal,
	addTunesModal,
	loadJsonModal,
	tuneListSelectorModal,
	tuneSelectionsModal;

let slotManager;
let currentListState = null;
let isDirty = false;
let activeBadgeFilters = new Map(); // Map<metaType, Set<lowercaseValue>> — badge-click filter state
let pendingUrlParams = null;
let pendingSetParam = null;
let _manifestCache = null;
let _spinnerHidden = false;

// Lookup maps for cross-reference resolution; populated by calculateCrossRefs when a list is loaded.
let _crBySessionId = new Map();
let _crByTtId = new Map();

/* Lazy SVG system ----------------------------------------------------------

SVGs are rendered only when their row is near the viewport and destroyed when
it leaves — keeping memory constant regardless of scroll position.

Two IntersectionObservers per render pass:
  rowObserver      (rootMargin "1000px") — adds rows to the buffer queue as
				   they approach the viewport; removes and destroys on exit.
  viewportObserver (rootMargin "0px")    — upgrades visible rows to the urgent
				   queue and downgrades them back to buffer when they scroll out.

Two render queues, both drained one idle slot at a time:
  urgentQueue — scheduled with requestIdleCallback { timeout: 200 } so visible
				rows get SVGs promptly even under load (important for
				page-up/page-down jumps).
  bufferQueue — scheduled with plain requestIdleCallback; runs only when
				urgentQueue is empty.

requestIdleCallback (rIC) is a browser API that defers work until the browser
has spare time between frames, avoiding jank. The optional timeout parameter
sets a deadline: if the browser hasn't found idle time by then, the callback
fires anyway. Safari doesn't support rIC, so a setTimeout(fn, 0) fallback is
used throughout.

Both SVG types are generated on demand and cached on the tune object:
  tune.incipitSvg  — outerHTML string from abcjs, via a single persistent
					 hidden sandbox div (#abcjs-sandbox). cloneNode(true) ensures
					 no event listener references escape into the live DOM.
  tune.contour.svg — SVG string from contourToSvg(). processTuneData sets this
					 to null to defer generation until first render.

After each renderTable() call, a background rIC chain pre-generates both SVG
types for all visible tunes so rows are cache-warm before the user reaches them.
A generation counter aborts stale precalc chains when renderTable() is called again.

Cache invalidation (in EditModal / wherever abc/contour data is mutated):
  - tune.incipit changed  → set tune.incipitSvg = null
  - tune.contour changed  → set tune.contour.svg = null

Cache invalidation ( wherever abc/contour data is mutated):
	EditModal
  - tune.abc changed      → set tune.incipitSvg = null and tune.contour.svg = null
  - tune.incipit changed  → set tune.incipitSvg = null and tune.contour.svg = null
	AbcModal
  - tune.abc changed      → set tune.incipitSvg = null but preserve tune.contour & tune.contour.svg
	This is because the two operations supported by AbcModal (transposition and bar length changes) should
	have no impact on the contour (octave shifts aside, which we want to avoid anyway...)
*/
const INCIPIT_OPTIONS = {
	scale: 0.8,
	staffwidth: 330,
	paddingtop: 1,
	paddingbottom: 1,
	paddingright: 1,
	paddingleft: 1
};

// Two-tier render queue: urgent = currently in viewport, buffer = in pre-render margin only.
// Urgent items are scheduled with a timeout so they fire even when the browser is busy;
// buffer items run purely at idle priority.
const urgentQueue = new Set();
const bufferQueue = new Set();
let urgentHandle = null;
let bufferHandle = null;
let viewportObserver = null; // rootMargin "0px"  — upgrades rows to urgent
let rowObserver = null; // rootMargin "1000px" — adds rows to buffer queue
let precalcGeneration = 0;

// Single persistent hidden div for all abcjs renders.
// visibility:hidden keeps it in layout flow (abcjs needs real dimensions) but off-screen.
function getAbcjsSandbox() {
	let el = document.getElementById("abcjs-sandbox");
	if (!el) {
		el = document.createElement("div");
		el.id = "abcjs-sandbox";
		el.style.cssText =
			"visibility:hidden;position:absolute;pointer-events:none;top:0;left:0;";
		document.body.appendChild(el);
	}
	return el;
}

// Render incipit into sandbox, clone the SVG (no event listeners on clone),
// cache outerHTML on the tune, then clear the sandbox without innerHTML leaks.
function renderAndCacheIncipit(tune) {
	AbcJs.renderAbc("abcjs-sandbox", tune.incipit, INCIPIT_OPTIONS);
	const svgEl = getAbcjsSandbox().querySelector("svg");
	if (svgEl) tune.incipitSvg = svgEl.cloneNode(true).outerHTML;
	getAbcjsSandbox().replaceChildren();
}

// Generate and cache contour SVG on demand.
// No-op if already cached or no contour data present.
function ensureContourSvg(tune) {
	if (tune.contour && tune.contour.svg === null) {
		tune.contour.svg = contourToSvg(tune.contour);
	}
}

// Inject cached (or freshly generated) SVGs into a row's placeholder divs.
function injectSvgs(row, tune) {
	const contourEl = row.querySelector(".tune-contour");
	if (contourEl) {
		ensureContourSvg(tune);
		if (tune.contour?.svg) {
			contourEl.innerHTML = tune.contour.svg;
			contourEl.classList.remove("svg-pending");
			contourEl.removeAttribute("title");
		}
	}

	const incipitEl = row.querySelector(".tune-incipit");
	if (incipitEl && tune.incipit) {
		if (!tune.incipitSvg) renderAndCacheIncipit(tune);
		if (tune.incipitSvg) {
			incipitEl.innerHTML = tune.incipitSvg;
			incipitEl.classList.remove("svg-pending");
			incipitEl.removeAttribute("title");
		}
	}
}

// Remove SVG DOM nodes from a row. Text content is in separate elements and untouched.
// data-pending marks elements that have data to render; restore svg-pending so the
// placeholder reappears if the row is scrolled back into view.
function destroySvgs(row) {
	const contourEl = row.querySelector(".tune-contour");
	if (contourEl) {
		contourEl.replaceChildren();
		if (contourEl.hasAttribute("data-pending"))
			contourEl.classList.add("svg-pending");
	}
	const incipitEl = row.querySelector(".tune-incipit");
	if (incipitEl) {
		incipitEl.replaceChildren();
		if (incipitEl.hasAttribute("data-pending"))
			incipitEl.classList.add("svg-pending");
	}
}

function drainOne(queue) {
	const { value: index, done } = queue.values().next();
	if (done) return;
	queue.delete(index);
	const tune = window.filteredData?.[index];
	const row = document.getElementById("tunesTableBody")?.children[index];
	if (tune && row) injectSvgs(row, tune);
}

function scheduleQueues() {
	if (urgentQueue.size > 0 && urgentHandle === null) {
		const run = () => {
			urgentHandle = null;
			drainOne(urgentQueue);
			if (urgentQueue.size > 0) scheduleQueues();
			else if (bufferQueue.size > 0) scheduleQueues();
		};
		urgentHandle =
			typeof requestIdleCallback !== "undefined"
				? requestIdleCallback(run, { timeout: 200 }) // fire promptly for visible rows
				: setTimeout(run, 0);
	} else if (
		bufferQueue.size > 0 &&
		bufferHandle === null &&
		urgentQueue.size === 0
	) {
		const run = () => {
			bufferHandle = null;
			drainOne(bufferQueue);
			if (bufferQueue.size > 0) scheduleQueues();
		};
		bufferHandle =
			typeof requestIdleCallback !== "undefined"
				? requestIdleCallback(run) // pure idle for off-screen buffer rows
				: setTimeout(run, 0);
	}
}

function cancelRenderQueue() {
	if (urgentHandle !== null) {
		typeof cancelIdleCallback !== "undefined"
			? cancelIdleCallback(urgentHandle)
			: clearTimeout(urgentHandle);
		urgentHandle = null;
	}
	if (bufferHandle !== null) {
		typeof cancelIdleCallback !== "undefined"
			? cancelIdleCallback(bufferHandle)
			: clearTimeout(bufferHandle);
		bufferHandle = null;
	}
	urgentQueue.clear();
	bufferQueue.clear();
}

function getRowObserver() {
	if (!rowObserver) {
		// Buffer observer: pre-render rows approaching the viewport.
		rowObserver = new IntersectionObserver(
			(entries) => {
				entries.forEach((entry) => {
					const index = parseInt(entry.target.dataset.tuneIndex, 10);
					if (entry.isIntersecting) {
						bufferQueue.add(index);
						scheduleQueues();
					} else {
						// Left buffer entirely: cancel and free DOM.
						bufferQueue.delete(index);
						urgentQueue.delete(index);
						destroySvgs(entry.target);
					}
				});
			},
			{ rootMargin: "1000px" }
		);
	}
	if (!viewportObserver) {
		// Viewport observer: upgrade/downgrade between urgent and buffer queues.
		viewportObserver = new IntersectionObserver(
			(entries) => {
				entries.forEach((entry) => {
					const index = parseInt(entry.target.dataset.tuneIndex, 10);
					if (entry.isIntersecting) {
						// Promote to urgent — process ahead of buffer rows.
						bufferQueue.delete(index);
						urgentQueue.add(index);
						scheduleQueues();
					} else {
						// Back to buffer priority if still in the outer margin.
						urgentQueue.delete(index);
						if (bufferQueue.has(index)) scheduleQueues(); // resume if stalled
					}
				});
			},
			{ rootMargin: "0px" }
		);
	}
	return rowObserver;
}

function resetObserver() {
	rowObserver?.disconnect();
	viewportObserver?.disconnect();
	cancelRenderQueue();
}
// Background precalculation: after table render, generate all SVG caches at
// idle priority so that most rows are ready before the user scrolls to them.
// A generation counter ensures stale callbacks from prior renderTable() calls abort early.
function schedulePrecalculation() {
	const gen = ++precalcGeneration;
	const tunes = window.filteredData.slice(); // snapshot; filteredData may change
	let i = 0;

	const step = (deadline) => {
		if (gen !== precalcGeneration) return; // renderTable() was called again; abort
		while (i < tunes.length) {
			const tune = tunes[i++];
			ensureContourSvg(tune);
			if (tune.incipit && !tune.incipitSvg) renderAndCacheIncipit(tune);
			// Yield back to browser if idle time is running out
			if (deadline.timeRemaining() < 5 && i < tunes.length) break;
		}
		if (i < tunes.length && gen === precalcGeneration) {
			if (typeof requestIdleCallback !== "undefined") {
				requestIdleCallback(step);
			} else {
				setTimeout(() => step({ timeRemaining: () => Infinity }), 0);
			}
		}
	};

	if (typeof requestIdleCallback !== "undefined") {
		requestIdleCallback(step);
	} else {
		setTimeout(() => step({ timeRemaining: () => Infinity }), 0);
	}
}

// -- Storage ------------------------------------------------------------------

async function saveTunesToStorage() {
	if (currentListState?.source === "local") {
		try {
			await slotManager.saveSlot(
				currentListState.sourceId,
				currentListState.displayName,
				prepareTunesForExport(window.tunesData, { keepGenerated: true }), // strip derived properties
				window._setLists ?? []
			);
		} catch (e) {
			console.error("Failed to save slot:", e);
		}
	} else {
		const id = slotManager.generateSlotId();
		const name = `${currentListState?.displayName ?? "Tune list"} (local copy)`;
		await slotManager.saveSlot(
			id,
			name,
			prepareTunesForExport(window.tunesData, { keepGenerated: true }),
			window._setLists ?? []
		);
		currentListState = {
			source: "local",
			sourceId: id,
			displayName: name,
			loadedAt: new Date().toISOString()
		};
		localStorage.setItem(CURRENT_LIST_KEY, JSON.stringify(currentListState));
		isDirty = false;
	}
	updateFooter();
}

/** Save set lists to local storage without re-saving tunes. Called by TuneSelectionsModal. */
async function saveSetListsToStorage(setLists) {
	window._setLists = setLists;
	await saveTunesToStorage();
}

async function fetchManifest() {
	if (_manifestCache) return _manifestCache;
	try {
		_manifestCache = manifest;
		const params = new URLSearchParams(window.location.search);
		//pwd protect the "su" (Steam Up!) server list
		//not really sensitive data, but prefer not to show this info to casual users
		const sha = async (input) => {
			const encoder = new TextEncoder();
			const data = encoder.encode(input);
			const hashBuffer = await crypto.subtle.digest("SHA-256", data);
			const hashArray = Array.from(new Uint8Array(hashBuffer));
			const hashHex = hashArray
				.map((b) => b.toString(16).padStart(2, "0"))
				.join("");
			return hashHex;
		};
		if (
			!params.has("suPwd") ||
			(await sha(params.get("suPwd"))) !==
				"c6d77287906f75674e46e1a01cefb0ec32f42baf7bc3b200e303f25e48f06468"
		)
			_manifestCache.lists = _manifestCache.lists?.filter(
				(l) => l.id !== "group-su"
			);

		return _manifestCache;
	} catch {
		return null;
	}
}

function readCurrentListState() {
	try {
		const stored = localStorage.getItem(CURRENT_LIST_KEY);
		return stored ? JSON.parse(stored) : null;
	} catch {
		return null;
	}
}

// -- List loading -------------------------------------------------------------

async function onListSelected({
	source,
	sourceId,
	displayName,
	tunes,
	setLists,
	lastUpdate,
	defaultSort,
	// entities of the list: absent in local lists saved with the old, expanded shape
	references,
	releases,
	artists,
	instruments
}) {
	// Kept for features that show details of recordings, artists etc.
	window.entities = createEntityModel({
		references,
		releases,
		artists,
		instruments
	});

	// Server/external tunes are raw; local tunes are already processed.
	// Links to entities are expanded first, since processTuneData builds `combinedReferences` from them.
	window.tunesData = hydrateReferencesFromEntities(
		(tunes ?? []).filter(Boolean),
		window.entities
	).map(processTuneData);

	calculateCrossRefs(window.tunesData);

	window._setLists = setLists ?? [];
	tuneSelectionsModal.loadSetLists(window._setLists);

	currentListState = {
		source,
		sourceId,
		displayName,
		//loadedAt: new Date().toISOString(),
		lastUpdate,
		defaultSort
	};
	localStorage.setItem(CURRENT_LIST_KEY, JSON.stringify(currentListState));

	if (source === "local") await slotManager.touchSlot(sourceId);

	isDirty = false;
	if (defaultSort) window.currentSortType = defaultSort;
	sortWithDefaultSort();
	populateFilters();

	if (pendingUrlParams) {
		applyUrlFilters(pendingUrlParams);
		pendingUrlParams = null;
	} else {
		applyFilters();
	}

	updateFooter();
}

async function loadServerListById(
	listId,
	listFile,
	displayName,
	lastUpdate,
	defaultSort
) {
	const res = await fetch(`./tune-lists/${listFile}`);
	if (!res.ok) throw new Error(`HTTP ${res.status}`);
	await onListSelected({
		...(await res.json()), // tunes, setLists and entities
		source: "server",
		sourceId: listId,
		displayName,
		lastUpdate,
		defaultSort
	});
}

async function resumeCurrentList(listState, manifest) {
	if (listState.source === "local") {
		const selection = await slotManager.getListSelection(listState.sourceId);
		if (!selection) throw new Error("Slot not found");
		await onListSelected(selection);
	} else if (listState.source === "server") {
		const listInfo = manifest?.lists.find((l) => l.id === listState.sourceId);
		if (!listInfo) throw new Error("Server list not found in manifest");
		await loadServerListById(
			listState.sourceId,
			listInfo.file,
			listInfo.name,
			listInfo.lastUpdate,
			listInfo.defaultSort
		);
	} else {
		throw new Error(`Unsupported source: ${listState.source}`);
	}
}

function applyUrlFilters(params) {
	let filtered = false;
	let handledById = false;
	const abcX = params.get("abcX");
	if (params.has("q")) {
		const q = params.get("q");
		if (q) {
			document.getElementById("searchInput").value = q;
			applyFilters();
			filtered = true;
		}
	}

	const idProperties = ["ttId", "theSessionId"];
	for (let i = 0; i < idProperties.length; i++) {
		const idProperty = idProperties[i];
		const value = +params.get(idProperty);
		if (value) {
			selectByIdProperty(idProperty, value, abcX);
			filtered = handledById = true;
			break;
		}
	}

	if (params.has("n")) {
		const n = params.get("n");
		if (n) {
			filterByName(n);
			populateFilters();
			filtered = true;
		}
	}
	if (!filtered) applyFilters();

	// abcX on a link that narrowed the list to one tune: open the viewer on that
	// setting. (The ttId / theSessionId case is handled in selectByIdProperty.)
	if (abcX !== null && !handledById && window.filteredData.length === 1)
		openAbcModal(window.filteredData[0], abcX);
}

// -- Footer -------------------------------------------------------------------

function updateFooter() {
	const el = document.getElementById("spLastUpdated");
	if (!el || !currentListState) return;

	const tuneCount = window.tunesData?.length ?? 0;
	const setCount = window._setLists?.length ?? 0;
	const counts = `${tuneCount} tune${tuneCount !== 1 ? "s" : ""}${setCount > 0 ? `, ${setCount} set${setCount !== 1 ? "s" : ""}` : ""}`;
	const dirty = isDirty
		? ' <span class="footer-local-warning">&bull; Unsaved changes</span>'
		: "";

	el.innerHTML =
		`tune list: ${currentListState.displayName}` +
		` (${currentListState.source}; ${counts})Tunes sorted by: “${window.currentSortType}”` +
		` &bull; Last updated: ${relativeTime(currentListState.lastUpdate ?? currentListState.modified)}${dirty}` +
		//+ ` &bull; Loaded ${relativeTime(currentListState.loadedAt)}`
		`<button id="footer-list-link">tune lists</button>
		<br/><button id="footer-about-link" title="About “Tune table”" type="button"
		aria-label="About “Tune table”">
		about “Tune table”
	  </button>
	  
		
	  `;
	document
		.getElementById("footer-list-link")
		?.addEventListener("click", (e) => {
			e.preventDefault();
			openTuneListSelector();
		});
	document
		.getElementById("footer-about-link")
		?.addEventListener("click", (e) => {
			e.preventDefault();
			new IntroModal().open();
		});
}

function openTuneListSelector() {
	if (isDirty) {
		if (
			!confirm(
				`You have unsaved changes to "${currentListState?.displayName}". Switch list anyway?`
			)
		)
			return;
	}
	tuneListSelectorModal.openWithContext(_manifestCache, currentListState);
}

// -- Tune operations ----------------------------------------------------------

async function emptyTunes() {
	if (!confirm("You may lose some data. This cannot be undone. Continue?"))
		return;
	window.tunesData = [];
	window.filteredData = [];
	window._setLists = [];
	tuneSelectionsModal.loadSetLists(window._setLists);
	renderTable();
	await saveTunesToStorage();
}

/**
 * A copy of `tunes` without derived properties.
 * `keepGenerated`: keep the generated `_tuneList` and `_tunes` of references from entities. They are not
 * wanted in exported tune data, but a saved slot has no entities to generate it from again.
 */
function prepareTunesForExport(tunes, { keepGenerated = false } = {}) {
	// deep copy so the original data is never mutated.
	const tunesCopy = JSON.parse(JSON.stringify(tunes));
	tunesCopy.forEach((tune) => {
		["name", "key", "rhythm", "meter", "composer", "origin", "incipit"].forEach(
			(prop) => {
				if (tune[`${prop}IsFromAbc`]) {
					delete tune[prop];
					delete tune[`${prop}IsFromAbc`];
				}
			}
		);
		stripDerivedAka(tune);
		delete tune.selected;
		delete tune.incipitSvg;
		delete tune.referencesFromAbc;
		if (tune.abc) {
			//delete data that's derived from the abc in 99% of cases
			delete tune.incipit;
		}
		delete tune.contour;
		// Strip cross-reference runtime annotations
		delete tune._crId;
		delete tune._isCrTarget;
		delete tune._resolvedCrossRefs;
		(tune.references ?? []).forEach((ref) => delete ref._crId);
		(tune.referencesFromEntities ?? []).forEach((ref) => {
			delete ref._crId;
			if (!keepGenerated) {
				delete ref._tuneList;
				delete ref._tunes;
			}
		});

		if (tune.scores?.length === 0) delete tune.scores;
		if (tune.references?.length === 0) delete tune.references;
		delete tune.combinedReferences;
	});
	return tunesCopy;
}

function copyTuneDataToClipboard(tunes, button) {
	const result = javascriptify(prepareTunesForExport(tunes));
	navigator.clipboard.writeText(result).then(
		() => {
			const originalText = button.textContent;
			button.textContent = "✓ Code copied!";
			setTimeout(() => {
				button.textContent = originalText;
			}, 2000);
		},
		(err) => {
			console.error("Failed to copy code:", err);
			alert("Failed to copy code");
		}
	);
}
/**
 * Link to a tune in the current server list, or in the server list `listId`.
 * With `abcX`, the link also opens the score viewer on the setting whose X header matches.
 */
function getShareUrl(tune, abcX, listId = currentListState.sourceId) {
	const root = window.location.origin + (window.location.pathname ?? "");
	const remaining = tune.ttId
		? "ttId=" + tune.ttId
		: tune.theSessionId
			? "theSessionId=" + tune.theSessionId
			: "n=" + encodeURIComponent(tune.name);
	const abc = abcX == null ? "" : `&abcX=${encodeURIComponent(abcX)}`;
	return `${root}?l=${listId}&${remaining}${abc}`;
}
// Share links address a tune of a server list by id (or name); local lists have no stable address.
const canShare = () => currentListState?.source === "server";

function copyShareToClipboard(tune, button) {
	const result = getShareUrl(tune);
	navigator.clipboard.writeText(result).then(
		() => {
			const originalText = button.textContent;
			button.textContent = "✓ share link copied!";
			if (!tune.ttId && !tune.theSessionId)
				button.textContent = "⚠ name-only link";
			setTimeout(() => {
				button.textContent = originalText;
			}, 2000);
		},
		(err) => {
			console.error("Failed to copy share link:", err);
			alert("Failed to copy share link");
		}
	);
}

function copyTunesToClipboard() {
	copyTuneDataToClipboard(
		window.tunesData,
		document.getElementById("copyTunesBtn")
	);
}
/**
 * Apply a bar-length conversion to all eligible tunes in tunesData.
 * Mirrors the per-tune changeBarLength / save logic in AbcModal.
 * @param {1|-1} direction  1 = double, -1 = halve
 */
async function bulkChangeBarLength(direction) {
	const checkFn = direction === 1 ? canDoubleBarLength : canHalveBarLength;
	const convertFn =
		direction === 1 ? convertStandardTune : convertToStandardTune;
	const toArray = (abc) => (Array.isArray(abc) ? abc : [abc]);

	const indices = window.tunesData.reduce((acc, tune, idx) => {
		if (tune.abc && toArray(tune.abc).some(checkFn)) acc.push(idx);
		return acc;
	}, []);

	if (!indices.length) {
		alert("No tunes are eligible for this conversion.");
		return;
	}
	if (
		!confirm(
			`Apply bar-length conversion to ${indices.length} tune${indices.length !== 1 ? "s" : ""}?`
		)
	)
		return;

	for (const idx of indices) {
		const tune = window.tunesData[idx];
		const isArray = Array.isArray(tune.abc);
		try {
			const newAbc = toArray(tune.abc).map((abc) =>
				checkFn(abc) ? (convertFn(abc) ?? abc) : abc
			);
			tune.abc = isArray ? newAbc : newAbc[0];
			// Regenerate incipit; preserve contour (bar-length changes don't affect melodic contour)
			window.tunesData[idx] = reprocessTune(tune, { removeContour: false });
		} catch (error) {
			console.log(
				`error: ${error} / tune: ${JSON.stringify({ name: tune.name, theSessionId: tune.theSessionId, abc: tune.abc, incipit: tune.incipit })}`
			);
		}
	}

	await saveTunesToStorage();
	populateFilters();
	applyFilters(); // → renderTable() → lazy observer regenerates on-screen incipits first
}

/**
 * Copy a single tune's data to clipboard as a JavaScript literal.
 * @param {number} tuneIndex - Index of the tune in filteredData
 */
function copySingleTune(tuneIndex, triggerButton) {
	const tune = window.filteredData[tuneIndex];
	copyTuneDataToClipboard([tune], triggerButton);
}

function copyShare(tuneIndex, triggerButton) {
	const tune = window.filteredData[tuneIndex];
	copyShareToClipboard(tune, triggerButton);
}
// Add New Tune
async function addNewTune() {
	const newTune = {
		name: "New Tune",
		key: "",
		rhythm: "",
		abc: null,
		references: [],
		combinedReferences: [],
		scores: [],
		incipit: null
	};

	window.tunesData.push(newTune);
	window.filteredData.push(newTune);

	await saveTunesToStorage();
	renderTable();

	// Open edit modal for the new tune
	const newIndex = window.filteredData.length - 1;
	editModal.openWithTune(newTune, newIndex);
}

// Delete Tune
async function deleteTune(tuneIndex) {
	const tune = window.filteredData[tuneIndex];

	if (tuneSelectionsModal?.isTuneInSetLists(tune)) {
		alert(`"${tune.name}" is in one or more set lists and can't be deleted.`);
		return;
	}

	if (!confirm(`Delete tune "${tune.name}"? This cannot be undone.`)) {
		return;
	}

	const originalTuneDataIndex = window.tunesData.findIndex((t) => t === tune);

	if (originalTuneDataIndex !== -1) {
		window.tunesData.splice(originalTuneDataIndex, 1);
	}

	await saveTunesToStorage();
	populateFilters();
	applyFilters();
}

// The context menu closes (and is removed from the DOM) before this runs, so
// only the row needs updating; the menu item is rebuilt from tune.selected
// the next time the menu opens.
function toggleTuneSelected(tuneIndex, row) {
	const tune = window.filteredData[tuneIndex];
	tune.selected = !tune.selected;
	row.classList.toggle("tune-selected", tune.selected);
}

function expandNotes(btn) {
	const truncated = btn.closest(".notes-truncated");
	const full = truncated.nextElementSibling; // .notes-full
	truncated.style.display = "none";
	full.style.display = "block";
}

function collapseNotes(btn) {
	const full = btn.closest(".notes-full");
	const truncated = full.previousElementSibling; // .notes-truncated
	full.style.display = "none";
	truncated.style.display = "block";
}

// Extract all metadata values from a tune for display and filtering.
// Returns an array of { type, value } objects covering rhythm, parts, key,
// composer(s), origin, tags, and structure.
function getTuneMetadata(tune) {
	const tags = [].concat(tune.tags ?? []);
	const origins = tune.origin
		? tune.origin.match(/([^;]+)\.?/g).map((o) => o.trim())
		: [];
	//next bit removes the last full stop. Must be a better way...!
	if (origins.length > 1) {
		origins[origins.length - 1] = origins[origins.length - 1].replace(
			/\.$/,
			""
		);
	}
	const composers = tune.composer ? tune.composer.split("; ") : [];

	return [
		tune.rhythm && { type: "rhythm", value: tune.rhythm },
		tune.parts && { type: "parts", value: tune.parts },
		tune.key && { type: "key", value: tune.key },
		...composers.map((v) => ({ type: "composer", value: v })),
		...origins.map((v) => ({ type: "origin", value: v })),
		...tags.map((v) => ({ type: "tag", value: v })),
		tune.structure && { type: "structure", value: tune.structure }
	].filter(Boolean);
}

// The tags a tune gets from its references (and their releases and, if enabled, artists).
// They are rendered with the reference, not with the tune, but filter it too.
function getFilterMetadata(tune) {
	return [
		...getTuneMetadata(tune),
		...tune.combinedReferences.flatMap((ref) =>
			referenceTags(ref).map((value) => ({ type: "tag", value }))
		)
	];
}

function badgeHtml(type, value) {
	const isActive = !!activeBadgeFilters.get(type)?.has(value.toLowerCase());
	return `<button type="button" class="badge${isActive ? " badge--active" : ""}" aria-pressed="${isActive}" data-meta-type="${type}" data-meta-value="${value}">${value}</button>`;
}

// Toggle a badge filter on/off. Uses AND-logic between types, OR-logic within
// the same type: clicking two tags shows tunes matching either tag.
// anchorTune / anchorOffset: restore the tune's vertical position after re-render.
function toggleBadgeFilter(type, value, anchorTune, anchorOffset) {
	const key = value.toLowerCase();
	if (!activeBadgeFilters.has(type)) activeBadgeFilters.set(type, new Set());
	const set = activeBadgeFilters.get(type);
	set.has(key) ? set.delete(key) : set.add(key);
	if (set.size === 0) activeBadgeFilters.delete(type);

	applyFilters();

	// After re-render, scroll so the anchor tune is back at the same viewport position.

	const newIndex = window.filteredData.indexOf(anchorTune);
	if (newIndex >= 0) {
		const newRow =
			document.getElementById("tunesTableBody")?.children[newIndex];
		if (newRow)
			window.scrollBy(0, newRow.getBoundingClientRect().top - anchorOffset);
	}
}

// -- Cross-references ---------------------------------------------------------

// Extract just the musician names from an artists string "name, instrument; name2, instrument2; ..."
function extractArtistNames(artists) {
	if (!artists) return "";
	return artists
		.split(";")
		.map((a) => a.trim().split(",")[0].trim())
		.filter(Boolean)
		.join(", ");
}

// Parse an identifier strings like "key=123", with key = ttId or theSessionId, into a plain object.
function parseTuneIdStr(str) {
	const split = str?.split("=");
	if (split?.length !== 2 || ["ttId", "theSessionId"].indexOf(split[0]) < 0)
		return;
	const obj = {};
	obj[split[0]] = +split[1];
	return obj;
}

// Resolve an ID object (with theSessionId or ttId) to a tune in the current data set.
function resolveTuneById(idObj) {
	if (idObj.theSessionId) return _crBySessionId.get(idObj.theSessionId) ?? null;
	if (idObj.ttId) return _crByTtId.get(idObj.ttId) ?? null;
	return null;
}

const CR_NOT_ON_SCREEN = ""; //" (currently not on-screen)";
const DEFAULT_LIST_ID = "default";

// Replace [label](target) patterns in note text.
// Internal ID patterns (ttId=, theSessionId=) become anchor links to the target tune's row.
// A tune that is not in the current list (e.g. another tune of a reference with several
// tunes, in a list that has only some of them) becomes an external link to that tune in
// the default list, like a share link. Unless this is the default list: the tune can't be found there either.
// All other patterns become external links.
function setUpCrossRefLink(label, target) {
	const t = resolveTuneById(parseTuneIdStr(target));
	if (t) {
		if (window.filteredData.indexOf(t) >= 0)
			return `<a href="#cr-t${t._crId}">${label}</a>`;
		else return `[${label}]${CR_NOT_ON_SCREEN}`;
	}
	if (
		currentListState?.source === "server" &&
		currentListState.sourceId === DEFAULT_LIST_ID
	)
		return `[${label}]`;
	const href = getShareUrl(parseTuneIdStr(target), undefined, DEFAULT_LIST_ID);
	return `<a href="${href}" target="_blank" rel="noopener noreferrer">${label}</a>`;
}

// Matches [label](ttId=…) / [label](theSessionId=…) patterns embedded in reference notes.
const CROSS_REF_LINK_RE = /\[([^\]]+)\]\(((?:ttId|theSessionId)=[^)]+)\)/g;

// Push a _resolvedCrossRefs entry onto `target`, pointing back at `source`'s reference
// at `refIndex`, unless one for the same (source, refIndex) pair is already present —
// this can happen when an explicit crossReferences entry and an auto-detected note
// link both describe the same pairing during the migration to note-embedded links.
function addResolvedCrossRef(target, source, refIndex, ref, extra = {}) {
	const alreadyPresent = target._resolvedCrossRefs.some(
		(cr) => cr.tuneId === source._crId && cr.refIndex === refIndex
	);
	if (alreadyPresent) return;

	target._resolvedCrossRefs.push({
		tuneName: source.name,
		tuneId: source._crId,
		refIndex,
		artistNames: extractArtistNames(ref.artists),
		...extra
	});
}

/**
 * The "See …" pointers (formerly, "See entry under …") of a tune row (`tune._resolvedCrossRefs`) as one
 * block. One item per tune pointed to (a tune with several references to this one is
 * listed once, with their details together); tunes that are on screen are links, the
 * others are named in a second list. `onScreenIds` holds the `_crId` of the tunes shown.
 */
function crossRefsHtml(crossRefs, onScreenIds) {
	const groups = new Map();
	crossRefs.forEach(({ tuneId, tuneName, artistNames, notes }) => {
		//`<a href="#cr-r${cr.tuneId}-${cr.refIndex}">${cr.artistNames}</a>`
		//260506 broken - todo - fix
		const detail = [artistNames, notes].filter(Boolean).join(": ");
		const group = groups.get(tuneId) ?? { tuneId, tuneName, details: [] };
		if (detail) group.details.push(detail);
		groups.set(tuneId, group);
	});
	const onScreen = [];
	const offScreen = [];
	groups.forEach((g) =>
		(onScreenIds.has(g.tuneId) ? onScreen : offScreen).push(g)
	);

	const item = (g, name) =>
		name + (g.details.length ? ` (${g.details.join(" / ")})` : "");
	const sentences = [];
	if (onScreen.length)
		sentences.push(
			`See ${onScreen
				.map((g) => item(g, `<a href="#cr-t${g.tuneId}">${g.tuneName}</a>`))
				.join("; ")}.`
		);
	if (offScreen.length)
		sentences.push(
			`Cross-referenced to: ${offScreen.map((g) => item(g, g.tuneName)).join("; ")}.${CR_NOT_ON_SCREEN}`
		);
	return sentences.length
		? `<div class="reference-item reference-item--cr">[${sentences.join(" ")}]</div>`
		: "";
}

/**
 * Annotate tunes with cross-reference data. Called once when a full data set is loaded.
 *
 * Cross-refs come from two sources:
 *   1. Explicit tune.crossReferences entries — still supported for the (now rare) case
 *      where the reverse side needs its own custom note beyond what's already in the
 *      target reference's text.
 *   2. [label](ttId=…) / [label](theSessionId=…) links embedded directly in a
 *      reference's notes (e.g. a track listing that names another tune) — this is now
 *      the normal way to record a cross-reference, and needs no entry on the linked
 *      tune's side at all.
 * Both paths resolve refIndex against the same ordering, so indices mean the same thing regardless of which path produced them.
 *
 * A tune whose own references link to tune B never gets a pointer to B as well (from
 * either source): its row already links to B. So when A and B link to each other,
 * neither row gets a pointer.
 *
 * The tune list that the build keeps beside the notes of a reference entity with
 * several tunes (`ref._tuneList`, see tuneListLine in entityReferences.mjs) only makes
 * its targets reachable by anchor: it adds no pointer, since every tune in it shows
 * that reference itself. Links in `notes` work as usual.
 *
 * Sets on each tune:
 *   _crId              — stable integer ID (tunesData index) for generating anchor targets
 *   _isCrTarget         — true if this tune's row is the target of any cross-reference link
 *                         (either a reverse "See entry under X" pointer, or a direct inline
 *                         link from another tune's note text)
 *   _resolvedCrossRefs — array of { tuneName, tuneId, refIndex, artistNames, notes } for rendering
 * Sets on each referenced reference object:
 *   _crId              — string "tuneId-refIndex" for generating anchor IDs on reference items
 */
function calculateCrossRefs(tunes) {
	_crBySessionId = new Map();
	_crByTtId = new Map();

	tunes.forEach((tune, idx) => {
		tune._crId = idx;
		tune._isCrTarget = false;
		tune._resolvedCrossRefs = [];
		if (tune.theSessionId) _crBySessionId.set(tune.theSessionId, tune);
		if (tune.ttId) _crByTtId.set(tune.ttId, tune);
	});

	// The links in each tune's own reference notes, resolved: { ref, refIndex, target }.
	const linksByTune = new Map(tunes.map((tune) => [tune, crossRefLinks(tune)]));
	const linksTo = (from, to) =>
		linksByTune.get(from).some((link) => link.target === to);

	tunes.forEach((tune) => {
		// 1. Resolve explicit crossReferences entries
		(tune.crossReferences ?? []).forEach((cr) => {
			const target = resolveTuneById(cr);
			if (!target || linksTo(tune, target)) return;

			const refIndex = cr.index ?? 0;
			// explicit crossReferences
			const ref = target.combinedReferences?.[refIndex];
			if (!ref) return;

			target._isCrTarget = true;
			ref._crId = `${target._crId}-${refIndex}`;

			addResolvedCrossRef(
				tune,
				target,
				refIndex,
				ref,
				cr.notes ? { notes: cr.notes } : {}
			);
		});

		// 2. Auto-detect cross-ref links embedded in this tune's own reference notes.
		// Each match marks the linked tune as directly reachable (for the inline link
		// itself) and, unless that tune's row links back here already, adds the reverse
		// pointer to its row. Links in a build-generated tune list get no pointer.
		linksByTune.get(tune).forEach(({ ref, refIndex, target, generated }) => {
			target._isCrTarget = true; // linked tune: direct inline-link target
			if (generated || linksTo(target, tune)) return; // generated tune list, or its row links back here (or it is this tune)

			tune._isCrTarget = true; // this tune: target of the reverse pointer below
			ref._crId = `${tune._crId}-${refIndex}`;

			addResolvedCrossRef(target, tune, refIndex, ref);
		});
	});
}

/**
 * The tunes linked from a tune's own references, via `[label](theSessionId=…|ttId=…)`
 * in their notes. `generated` is true for links in the build-generated tune list
 * (`ref._tuneList`), which is kept apart from the notes.
 */
function crossRefLinks(tune) {
	const links = [];
	const scan = (ref, refIndex, text, generated) => {
		if (!text) return;
		CROSS_REF_LINK_RE.lastIndex = 0; // shared /g regex: reset state per text
		let m;
		while ((m = CROSS_REF_LINK_RE.exec(text)) !== null) {
			const target = resolveTuneById(parseTuneIdStr(m[2]));
			if (target) links.push({ ref, refIndex, target, generated });
		}
	};
	tune.combinedReferences.forEach((ref, refIndex) => {
		scan(ref, refIndex, ref.notes, false);
		scan(ref, refIndex, ref._tuneList, true);
	});
	return links;
}
// Sorts beyond abc-tools' predefined ones, as sort levels; ties fall back to the
// name, which ignores leading articles ("The Kesh" files under K).
const FILE_DATE_SORTS = {
	fileDateNewest: [
		{ type: "property", property: "fileDate", order: "desc" },
		{ type: "name" }
	],
	fileDateOldest: [{ type: "property", property: "fileDate" }, { type: "name" }]
};
// Labels for the "Change ordering" menu. In abc-tools' names, "Desc" reverses the level before it.
const SORT_LABELS = {
	rhythmContourName: "Rhythm, contour, name",
	rhythmContourDescName: "Rhythm, contour (descending), name",
	meterContourName: "Meter, contour, name",
	meterContourDescName: "Meter, contour (descending), name",
	nameContour: "Name, contour",
	nameDescContour: "Name (descending), contour",
	fileDateNewest: "File date: newest first",
	fileDateOldest: "File date: oldest first"
};
const SORT_OPTIONS = [
	...sortConstants.PREDEFINED_SORT_NAMES,
	...Object.keys(FILE_DATE_SORTS)
];

/** Sort `tunes` in place according to `window.currentSortType`. */
function sortTunes(tunes) {
	const sortLevels = FILE_DATE_SORTS[window.currentSortType];
	sortTunesArray(
		tunes,
		sortLevels ? { sortLevels } : { predefinedSort: window.currentSortType }
	);
}

function sortWithDefaultSort() {
	sortTunes(window.tunesData);
}

function openTheSessionImport(e, dropdown, howToOpen) {
	e.preventDefault();
	dropdown.classList.remove("active");
	const modal = new TheSessionImportModal(
		window.tunesData,
		copyTuneDataToClipboard,
		async (setLists) => {
			const existing = tuneSelectionsModal.getSetLists();
			window._setLists = [...existing, ...setLists];
			tuneSelectionsModal.loadSetLists(window._setLists);
			await saveTunesToStorage();
		}
	);
	if (howToOpen === 0) modal.open();
	if (howToOpen === 1) modal.openInSetsMode();
}

// -- Filters ------------------------------------------------------------------

// Chromatic sort order for tonics, sharp/flat-aware.
// Maps each tonic to its chromatic position (C=0 … B=11).
// Enharmonics share a position (e.g. F♯ and G♭ both = 6) and are kept as
// separate entries with separate counts; relative order between them is
// not guaranteed and not significant.
const TONIC_SORT_KEY = new Map([
	["C", 0],
	["C♯", 1],
	["D♭", 1],
	["D", 2],
	["D♯", 3],
	["E♭", 3],
	["E", 4],
	["F", 5],
	["F♯", 6],
	["G♭", 6],
	["G", 7],
	["G♯", 8],
	["A♭", 8],
	["A", 9],
	["A♯", 10],
	["B♭", 10],
	["B", 11]
]);

// Split a normalised key string (e.g. "D major", "B♭ minor") into { tonic, mode }.
// Keys with no space (unusual) are treated as tonic-only with an empty mode.
function splitKey(keyStr) {
	const spaceIdx = keyStr.indexOf(" ");
	return spaceIdx === -1
		? { tonic: keyStr, mode: "" }
		: { tonic: keyStr.slice(0, spaceIdx), mode: keyStr.slice(spaceIdx + 1) };
}

function populateFilters() {
	activeBadgeFilters.clear(); // reset badge filters when the tune list changes

	// Build a flat list of normalised key strings from all tunes
	const allKeys = window.tunesData
		.map((tune) => tune.key)
		.filter(Boolean)
		.map((k) => normaliseKey(k).join(" "));

	// Count tunes per rhythm, tonic, and mode (global counts across all tunes)
	const rhythmCounts = new Map();
	const tonicCounts = new Map();
	const modeCounts = new Map();

	window.tunesData.forEach((tune) => {
		if (tune.rhythm) {
			const r = tune.rhythm.toLowerCase();
			rhythmCounts.set(r, (rhythmCounts.get(r) ?? 0) + 1);
		}
	});
	allKeys.forEach((k) => {
		const { tonic, mode } = splitKey(k);
		tonicCounts.set(tonic, (tonicCounts.get(tonic) ?? 0) + 1);
		if (mode) modeCounts.set(mode, (modeCounts.get(mode) ?? 0) + 1);
	});

	// Sort by count descending, then alphanumerically
	const sortByCountThenAlpha = (a, b, counts) => {
		const countDiff = (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
		if (countDiff !== 0) return countDiff;
		return a.localeCompare(b);
	};

	// Musical sort for tonics: by chromatic position (C=0 … B=11).
	// Enharmonics share a position; relative order between them is not significant.
	const tonics = [...new Set(allKeys.map((k) => splitKey(k).tonic))].sort(
		(a, b) => (TONIC_SORT_KEY.get(a) ?? 999) - (TONIC_SORT_KEY.get(b) ?? 999)
	);

	const rhythms = [...rhythmCounts.keys()].sort((a, b) =>
		sortByCountThenAlpha(a, b, rhythmCounts)
	);

	const modes = [
		...new Set(allKeys.map((k) => splitKey(k).mode).filter(Boolean))
	].sort((a, b) => sortByCountThenAlpha(a, b, modeCounts));

	const toOption = (value, counts) =>
		`<option value="${value}">${value} (${counts.get(value) ?? 0})</option>`;

	document.getElementById("rhythmFilter").innerHTML =
		'<option value="">All rhythms</option>' +
		rhythms.map((r) => toOption(r, rhythmCounts)).join("");

	document.getElementById("tonicFilter").innerHTML =
		'<option value="">All tonics</option>' +
		tonics.map((t) => toOption(t, tonicCounts)).join("");

	document.getElementById("modeFilter").innerHTML =
		'<option value="">All modes</option>' +
		modes.map((m) => toOption(m, modeCounts)).join("");

	// Tunes with at least one reference of each type
	const typeCounts = new Map();
	window.tunesData.forEach((tune) => {
		new Set(tune.combinedReferences.map((ref) => ref.type)).forEach((type) =>
			typeCounts.set(type, (typeCounts.get(type) ?? 0) + 1)
		);
	});
	document.getElementById("typeFilter").innerHTML =
		'<option value="">All references</option>' +
		["audio", "video"]
			.filter((type) => typeCounts.has(type))
			.map((type) => toOption(type, typeCounts))
			.join("");
}

function openAbcModal(tune, abcX) {
	if (!tune.abc) return;
	getAbcModal().openWithTune(tune, { abcX });
}
function findSetByName(name) {
	const needle = name.toLowerCase();
	for (const setList of window._setLists ?? []) {
		const set = setList.sets?.find((s) => s.name?.toLowerCase() === needle);
		if (set)
			return { setListName: setList.name, setName: set.name, tunes: set.tunes };
	}
	return null;
}
function scrollToFirstTune(tunes) {
	const first = tunes?.[0];
	if (!first || !first._crId) return;
	const el = document.getElementById(`cr-t${first._crId}`);
	el?.scrollIntoView({ block: "center" });
}

// -- Tune context menu --------------------------------------------------------
// Only one menu exists at any time: it is built when a row's actions button (or
// AKA link) is clicked, and removed when it closes, rather than keeping one per
// row in the DOM.

let tuneMenu = null; // { el, trigger } while a menu is open

function closeTuneMenu() {
	if (!tuneMenu) return;
	tuneMenu.el.remove();
	tuneMenu.trigger.setAttribute("aria-expanded", "false");
	tuneMenu = null;
}

/**
 * Replace the menu's contents.
 * @param {HTMLElement} menu
 * @param {{ cls?: string, label: string, action: Function, keepOpen?: boolean }[]} items
 *   `keepOpen` items (sub-menu navigation) leave the menu open; all others close it first.
 */
function fillMenu(menu, items) {
	menu.replaceChildren(
		...items.map(({ cls = "", label, action, keepOpen }) => {
			const btn = document.createElement("button");
			btn.className = `tune-menu-item ${cls}`.trim();
			btn.setAttribute("role", "menuitem");
			btn.textContent = label;
			btn.addEventListener("click", (e) => {
				// keepOpen: stop the document-level handler from closing the menu
				if (keepOpen) e.stopPropagation();
				else closeTuneMenu();
				action();
				// the sub-menu replaced the focused button
				if (keepOpen) menu.querySelector("button")?.focus();
			});
			return btn;
		})
	);
}

const scrollToTop = () => window.scrollTo({ top: 0, behavior: "instant" });

function openTuneMenu(trigger) {
	const row = trigger.closest("tr");
	const index = Number(row.dataset.tuneIndex);
	const tune = window.filteredData[index];

	const menu = document.createElement("div");
	menu.className = "tune-context-menu";
	menu.setAttribute("role", "menu");

	const mainItems = [
		{
			cls: `btn-select${tune.selected ? " btn-select--checked" : ""}`,
			label: `${tune.selected ? "☑" : "☐"} Select`,
			action: () => toggleTuneSelected(index, row)
		},
		//no extra check on ttId / theSessionId being available
		...(canShare()
			? [
					{
						cls: "btn-share",
						label: "🔗 Copy share link",
						action: () => copyShare(index, trigger)
					}
				]
			: []),
		{ cls: "btn-delete", label: "🗑 Delete", action: () => deleteTune(index) },
		{
			cls: "btn-copy",
			label: "📋 Copy code",
			action: () => copySingleTune(index, trigger)
		},
		{
			cls: "btn-edit",
			label: "✏️ Edit",
			action: () => editModal.openWithTune(tune, index)
		},
		{ label: "⬆️ Go to top", action: scrollToTop },
		{
			label: "↕️ Change ordering…",
			keepOpen: true,
			action: () => fillMenu(menu, sortItems)
		}
	];
	const sortItems = [
		...SORT_OPTIONS.map((type) => ({
			label: `${type === window.currentSortType ? "◉" : "○"} ${SORT_LABELS[type] ?? type}`,
			action: () => {
				setSort(type);
				scrollToTop();
			}
		})),
		{ label: "← Back", keepOpen: true, action: () => fillMenu(menu, mainItems) }
	];

	fillMenu(menu, mainItems);
	trigger.after(menu);
	trigger.setAttribute("aria-expanded", "true");
	tuneMenu = { el: menu, trigger };
}

/** The popup listing a tune's alternative names; it closes like the actions menu. */
function openAkaPopup(trigger) {
	const tune = window.filteredData[trigger.closest("tr").dataset.tuneIndex];
	const list = document.createElement("ul");
	list.className = "tune-context-menu aka-popup";
	list.setAttribute("aria-label", "Also known as");
	list.append(
		...tune.aka.map((name) => {
			const item = document.createElement("li");
			item.textContent = name;
			return item;
		})
	);
	// let the names be selected and copied without closing the popup
	list.addEventListener("click", (e) => e.stopPropagation());
	trigger.after(list);
	trigger.setAttribute("aria-expanded", "true");
	tuneMenu = { el: list, trigger };
}

/**
 * Single delegated click handler for the table body, replacing per-row listeners
 * for the actions button, the AKA link, the tune title and the incipit.
 */
function onTableClick(e) {
	const trigger = e.target.closest(".tune-menu-trigger, .aka-trigger");
	if (trigger) {
		// keep the document-level handler from closing the menu being opened
		e.stopPropagation();
		const reopen = tuneMenu?.trigger !== trigger;
		closeTuneMenu();
		if (reopen)
			trigger.matches(".aka-trigger")
				? openAkaPopup(trigger)
				: openTuneMenu(trigger);
		return;
	}
	const artistLink = e.target.closest(".artist-link");
	if (artistLink) {
		openArtistDialog(window.entities.artists[artistLink.dataset.artist], {
			instruments: window.entities.instruments,
			tunes: window.tunesData,
			onTune: (tune) => {
				document.getElementById("searchInput").value = tune.name;
				applyFilters();
			}
		});
		return;
	}
	const scoreLink = e.target.closest(
		"a.tune-name.has-abc, .tune-incipit--clickable"
	);
	if (scoreLink) {
		e.preventDefault();
		openAbcModal(
			window.filteredData[scoreLink.closest("tr").dataset.tuneIndex]
		);
	}
}

function renderTable() {
	const tbody = document.getElementById("tunesTableBody");

	// Disconnect the previous observer and flush all pending SVG work before
	// rebuilding the DOM. Old row elements are about to be discarded.
	resetObserver();

	if (window.filteredData.length === 0) {
		tbody.innerHTML =
			'<tr><td colspan="2" class="no-results">No tunes found matching your criteria.</td></tr>';
		return;
	}

	tbody.innerHTML = "";
	const observer = getRowObserver();
	const onScreenIds = new Set(window.filteredData.map((t) => t._crId));
	const hasArtistInfo = artistInfoTest(window.tunesData);
	window.filteredData.forEach((tune, index) => {
		const row = document.createElement("tr");
		row.dataset.tuneIndex = index; // used by the IntersectionObserver callback
		if (tune.selected) row.classList.add("tune-selected");
		if (tune._isCrTarget) row.id = `cr-t${tune._crId}`;

		// ── References column ─────────────────────────────────────────
		const acc = {
			referencesHtml: "",
			hasTheSessionLink: false,
			tagHtml: (tag) => badgeHtml("tag", tag),
			artistsHtml: (line) => linkArtists(line, window.entities?.artists, hasArtistInfo)
		};
		tune.combinedReferences.forEach((ref) =>
			formatReference(ref, acc, setUpCrossRefLink)
		);

		acc.referencesHtml += crossRefsHtml(
			tune._resolvedCrossRefs ?? [],
			onScreenIds
		);

		// ── Score links ───────────────────────────────────────────────
		const scores = [...tune.scores];
		if (tune.theSessionId && !acc.hasTheSessionLink) {
			const setting = tune.theSessionSettingId
				? `#setting${tune.theSessionSettingId}`
				: "";
			scores.push({
				url: `https://thesession.org/tunes/${tune.theSessionId}${setting}`,
				name: "thesession"
			});
		}
		if (tune.norbeckId) {
			scores.push({
				url: `https://www.norbeck.nu/abc/display.asp?rhythm=${tune.norbeckR ?? tune.rhythm.replace(" ", "+")}&ref=${tune.norbeckId}`,
				name: "norbeck"
			});
		}
		if (tune.itiId) {
			scores.push({
				url: `https://www.irishtune.info/tune/${tune.itiId}/`,
				name: "irishtune.info"
			});
		}
		const scoresHtml =
			scores.length > 0
				? `<div class="tune-scores">${scores.map((s) => `<a href="${s.url}" target="_blank" rel="noopener noreferrer">${s.name}</a>`).join(", ")}</div>`
				: "";

		// ── Tune name ─────────────────────────────────────────────────
		const hasAbc = !!tune.abc;
		const akaHtml = tune.aka?.length
			? '<sup class="aka"><button type="button" class="aka-trigger" title="Also known as…" aria-haspopup="true" aria-expanded="false">AKA</button></sup>'
			: "";
		const settingsLabel =
			Array.isArray(tune.abc) && tune.abc.length > 1
				? ` <span class="tune-settings-count">(${tune.abc.length} settings)</span>`
				: "";

		const nameHtml =
			(hasAbc
				? `<a href="#" class="tune-name has-abc" data-tune-index="${index}">${tune.name}</a>`
				: `<span class="tune-name" data-tune-index="${index}">${tune.name}</span>`) +
			akaHtml +
			(hasAbc ? settingsLabel : "");

		const metadata = getTuneMetadata(tune)
			.map(({ type, value }) => badgeHtml(type, value))
			.join(" ");

		// .tune-contour and .tune-incipit are always present as empty placeholders;
		// SVG content is injected lazily by the IntersectionObserver / render queue.
		const contourHtml = tune.contour
			? '<div class="tune-contour svg-pending" data-pending title="preparing the contour…"></div>'
			: '<div class="tune-contour"></div>';

		const incipitClass = tune.incipit
			? 'tune-incipit svg-pending" data-pending title="preparing the incipit…'
			: "tune-incipit";

		// ── Row HTML ──────────────────────────────────────────────────
		row.innerHTML = `
			<td>
				<div class="tune-main-row">
					<div class="tune-info">
						<div class="tune-name-row">${nameHtml}</div>
						<div class="tune-meta">${metadata}</div>
					</div>
					<div class="tune-right">
						<div class="tune-actions">
							<button class="btn-icon tune-menu-trigger" title="Actions" aria-haspopup="true"
								aria-expanded="false">⋯</button>
						</div>
					   ${contourHtml}
					</div>
				</div>
				<div class="${hasAbc ? "tune-incipit--clickable " : ""}${incipitClass}"></div>
			</td>
			<td class="col-references">${acc.referencesHtml}${scoresHtml}</td>`;

		// Badge clicks toggle metadata filters; preserve the tune's viewport position
		row.addEventListener("click", (e) => {
			const badge = e.target.closest(".badge");
			if (!badge) return;
			const anchorOffset = row.getBoundingClientRect().top;
			toggleBadgeFilter(
				badge.dataset.metaType,
				badge.dataset.metaValue,
				tune,
				anchorOffset
			);
			// re-rendering replaced the button: give it back the focus
			const { metaType, metaValue } = badge.dataset;
			document
				.querySelector(
					`tr[data-tune-index="${window.filteredData.indexOf(tune)}"] .badge[data-meta-type="${metaType}"][data-meta-value="${CSS.escape(metaValue)}"]`
				)
				?.focus({ preventScroll: true });
		});

		tbody.appendChild(row);
		observer.observe(row);
		viewportObserver.observe(row);
	});

	document.getElementById("spCount").innerText =
		`${window.filteredData.length}/${window.tunesData.length} tunes`;

	schedulePrecalculation();
}

function applyFilters() {
	const searchTerm = document.getElementById("searchInput").value.toLowerCase();
	const rhythmFilter = document.getElementById("rhythmFilter").value;
	const tonicFilter = document.getElementById("tonicFilter").value;
	const modeFilter = document.getElementById("modeFilter").value;
	const typeFilter = document.getElementById("typeFilter").value;

	const activeCount = [rhythmFilter, tonicFilter, modeFilter, typeFilter].filter(
		Boolean
	).length;
	document.getElementById("filterBtn").textContent = activeCount
		? `Filter (${activeCount})`
		: "Filter";

	// Extracted to avoid repeating the same checks in every search branch.
	// Tonic and mode are matched against the normalised key string split on first space.
	const matchesDropdowns = (tune) => {
		if (rhythmFilter !== "" && tune.rhythm?.toLowerCase() !== rhythmFilter)
			return false;
		if (tonicFilter !== "" || modeFilter !== "") {
			const normKey = tune.key ? normaliseKey(tune.key).join(" ") : "";
			const { tonic, mode } = splitKey(normKey);
			if (tonicFilter !== "" && tonic !== tonicFilter) return false;
			if (modeFilter !== "" && mode !== modeFilter) return false;
		}
		if (
			typeFilter !== "" &&
			!tune.combinedReferences.some((ref) => ref.type === typeFilter)
		)
			return false;
		return true;
	};

	// AND across types, OR within the same type
	const matchesBadgeFilters = (tune) => {
		if (activeBadgeFilters.size === 0) return true;
		const meta = getFilterMetadata(tune);
		for (const [type, values] of activeBadgeFilters) {
			if (
				!meta.some((m) => m.type === type && values.has(m.value.toLowerCase()))
			)
				return false;
		}
		return true;
	};

	// searching one spelling of an artist's name finds the others too
	const spellings = (window.entities?.artists ?? [])
		.filter(
			(a) =>
				a.aka && namesOf(a).some((n) => n.toLowerCase().includes(searchTerm))
		)
		.flatMap(namesOf);
	const namesMatch = (text) =>
		[searchTerm, ...(searchTerm ? spellings : [])].some((name) =>
			text?.toLowerCase().includes(name.toLowerCase())
		);

	window.filteredData = window.tunesData.filter((tune) => {
		if (!matchesDropdowns(tune)) return false;
		if (!matchesBadgeFilters(tune)) return false;
		if (searchTerm === "") return true;

		// Search in tune name
		if (tune.name?.toLowerCase().includes(searchTerm)) return true;

		// Search in aka (alternate names, including the ABC's extra titles)
		if (tune.aka?.some((t) => t.toLowerCase().includes(searchTerm)))
			return true;

		// Search in metadata (rhythm, parts, key, composer, origin, tags, structure)
		if (
			getFilterMetadata(tune).some((m) =>
				m.value.toLowerCase().includes(searchTerm)
			)
		)
			return true;

		if (namesMatch(tune.composer)) return true;

		// Search in references (artists and notes)
		if (
			tune.combinedReferences.some(
				(ref) =>
					namesMatch(ref.artists) ||
					ref.notes?.toLowerCase().includes(searchTerm)
			)
		)
			return true;

		// Search in ABC content
		if (tune.abc) {
			const abcContent = Array.isArray(tune.abc)
				? tune.abc.join(" ")
				: tune.abc;
			if (abcContent.toLowerCase().includes(searchTerm)) return true;
		}

		return false;
	});
	renderTable();
}

function filterByName(searchTerm) {
	window.filteredData = window.tunesData.filter((tune) =>
		tune.name?.toLowerCase().includes(searchTerm.toLowerCase())
	);
	renderTable();
}

function selectByIdProperty(idProperty, id, abcX) {
	const tunes = window.tunesData.filter((tune) => tune[idProperty] === id);
	if (tunes.length > 0) {
		tunes[0]._isCrTarget = true;
		tunes[0].selected = true;
	}

	populateFilters();
	applyFilters();
	removeSpinner();

	scrollToFirstTune(tunes);
	// This is reached via a share link (ttId=/theSessionId= URL params), so
	// open the score viewer directly as well as scrolling to the tune.

	const first = tunes[0];
	if (first?.abc) openAbcModal(first, abcX);
}

function removeSpinner() {
	if (!_spinnerHidden) {
		document.getElementById("page-spinner").setAttribute("hidden", "");
		document.getElementById("page-main").removeAttribute("hidden");
	}
	_spinnerHidden = true;
}

/**
 * Switch to the given sort. `tunesData` is re-sorted, then the filters are
 * reapplied, so the order survives later filter changes.
 */
function setSort(sortType) {
	window.currentSortType = sortType;
	sortWithDefaultSort();
	applyFilters();
	updateFooter();
}

/** Column header click: cycle through abc-tools' predefined sorts. */
function sortData() {
	const names = sortConstants.PREDEFINED_SORT_NAMES;
	// indexOf is -1 for a sort outside the cycle (e.g. file date), which restarts it
	setSort(names[(names.indexOf(window.currentSortType) + 1) % names.length]);
}

// -- Initialisation -----------------------------------------------------------

async function initialiseData() {
	// Expose global functions
	window.addNewTune = addNewTune;
	window.applyFilters = applyFilters;
	window.collapseNotes = collapseNotes;
	window.copyTunesToClipboard = copyTunesToClipboard;
	window.copySingleTune = copySingleTune;
	window.deleteTune = deleteTune;
	window.toggleTuneSelected = toggleTuneSelected;
	window.emptyTunes = emptyTunes;
	window.expandNotes = expandNotes;
	window.populateFilters = populateFilters;
	window.saveTunesToStorage = saveTunesToStorage;
	window.sortWithDefaultSort = sortWithDefaultSort;
	window.openTuneSelections = () => tuneSelectionsModal?.open();
	window.saveSetListsToStorage = saveSetListsToStorage;

	eventBus.on("tuneImported", async (tuneData) => {
		window.tunesData.push(tuneData);
		await saveTunesToStorage();
	});
	eventBus.on("refreshTable", () => {
		sortWithDefaultSort();
		populateFilters();
		applyFilters();
	});

	const callbacks = {
		saveTunesToStorage,
		populateFilters,
		applyFilters,
		renderTable,
		sortWithDefaultSort,
		canShare,
		getShareUrl
	};

	slotManager = new TuneListSlotManager();
	await slotManager.init();

	editModal = new EditModal(callbacks);
	getAbcModal = () => new AbcModal(callbacks);
	addTunesModal = new AddTunesModal(callbacks);
	loadJsonModal = new LoadJsonModal(callbacks);
	tuneListSelectorModal = new TuneListSelectorModal({
		slotManager,
		onSelect: onListSelected
	});
	tuneSelectionsModal = new TuneSelectionsModal({
		saveSetListsToStorage,
		applyFilters
	});

	window.tunesData = [];
	window.filteredData = [];
	window._setLists = [];

	// Cleanup from previous storage format
	localStorage.removeItem(storageKey + "_saveDate");
	localStorage.removeItem(storageKey + "_setLists");

	// -- Async: resolve which list to load ------------------------------------

	const manifest = await fetchManifest();
	const params = new URLSearchParams(window.location.search);

	// Store q/n params for post-load application via onListSelected
	if (
		params.has("q") ||
		params.has("n") ||
		params.has("ttId") ||
		params.has("theSessionId")
	)
		pendingUrlParams = params;
	if (params.has("s")) pendingSetParam = params.get("s");

	// ?g= auto-selects a matching server list
	const gParam = params.get("g");
	if (gParam && manifest) {
		const match = manifest.lists.find(
			(l) => l.group?.toLowerCase() === gParam.toLowerCase()
		);
		if (match) {
			try {
				await loadServerListById(
					match.id,
					match.file,
					match.name,
					match.lastUpdate,
					match.defaultSort
				);
				return;
			} catch (e) {
				console.warn("Failed to auto-load ?g= list:", e);
			}
		}
	}
	// ?l= auto-selects a matching server list
	const lParam = params.get("l");
	if (lParam && manifest) {
		const match = manifest.lists.find(
			(l) => l.id.toLowerCase() === lParam.toLowerCase()
		);
		if (match) {
			try {
				await loadServerListById(
					match.id,
					match.file,
					match.name,
					match.lastUpdate
				);
				return;
			} catch (e) {
				console.warn("Failed to auto-load ?l= list:", e);
			}
		}
	}

	// Resume last used list
	const saved = readCurrentListState();
	if (saved) {
		try {
			await resumeCurrentList(saved, manifest);
			return;
		} catch (e) {
			console.warn("Failed to resume last list:", e);
			localStorage.removeItem(CURRENT_LIST_KEY);
		}
	}

	// Signal to caller: open the selector
	return { needsSelector: true, manifest };
}

// -- DOMContentLoaded ---------------------------------------------------------

document.addEventListener("DOMContentLoaded", async function () {
	let initResult;
	try {
		initResult = await initialiseData();
	} catch (e) {
		console.error("Initialisation error:", e);
	} finally {
		removeSpinner();
	}

	document.getElementById("searchForm").addEventListener("submit", (e) => {
		e.preventDefault();
		applyFilters();
	});
	document
		.getElementById("rhythmFilter")
		.addEventListener("change", applyFilters);
	document
		.getElementById("tonicFilter")
		.addEventListener("change", applyFilters);
	document
		.getElementById("modeFilter")
		.addEventListener("change", applyFilters);
	document
		.getElementById("typeFilter")
		.addEventListener("change", applyFilters);

	document.getElementById("clearFiltersBtn").addEventListener("click", () => {
		document
			.querySelectorAll("#filterPanel select")
			.forEach((select) => (select.value = ""));
		applyFilters();
	});

	document.querySelectorAll("th.sortable").forEach((th) => {
		th.addEventListener("click", function () {
			sortData();
		});
	});

	document
		.getElementById("tunesTableBody")
		.addEventListener("click", onTableClick);

	// Dropdown menu
	const editMenuBtn = document.getElementById("editMenuBtn");
	const dropdown = editMenuBtn.parentElement;

	// Toggle .active and aria-expanded in one place
	const setDropdownOpen = (open) => {
		dropdown.classList.toggle("active", open);
		editMenuBtn.setAttribute("aria-expanded", String(open));
	};

	editMenuBtn.addEventListener("click", (e) => {
		e.stopPropagation();
		setDropdownOpen(!dropdown.classList.contains("active"));
	});

	// Close any open tune context menus when clicking outside
	document.addEventListener("click", (e) => {
		if (!dropdown.contains(e.target)) setDropdownOpen(false);
		closeTuneMenu();
	});

	// Helper: close dropdown then invoke action
	const dropdownAction = (id, fn) => {
		document.getElementById(id)?.addEventListener("click", (e) => {
			e.preventDefault();
			setDropdownOpen(false);
			fn(e);
		});
	};

	dropdownAction("addTunesBtn", () => addTunesModal.open());
	dropdownAction("loadJsonBtn", () => loadJsonModal.open());
	dropdownAction("addNewTuneBtn", () => addNewTune());
	dropdownAction("copyTunesBtn", () => copyTunesToClipboard());
	dropdownAction("emptyTunesBtn", () => emptyTunes());
	dropdownAction("manageSlotsBtn", () => openTuneListSelector());
	dropdownAction("tuneListSelectorBtn", () => openTuneListSelector());
	dropdownAction("doubleBtn2", () => bulkChangeBarLength(1));
	dropdownAction("halveBtn2", () => bulkChangeBarLength(-1));

	// thesession import: openTheSessionImport needs the original event and dropdown ref
	document
		.getElementById("thesession-import-btn")
		?.addEventListener("click", (e) => openTheSessionImport(e, dropdown, 0));

	// document
	// 	.getElementById("thesession-sets-import-btn")
	// 	?.addEventListener("click", (e) => openTheSessionImport(e, dropdown, 1));

	const tuneSelectionsBtn = document.getElementById("tuneSelectionsBtn");
	if (tuneSelectionsBtn) {
		tuneSelectionsBtn.addEventListener("click", (e) => {
			e.preventDefault();
			setDropdownOpen(false);
			tuneSelectionsModal.open();
		});
		// Keep enabled state in sync when the dropdown opens
		editMenuBtn.addEventListener("click", () => {
			tuneSelectionsBtn.disabled = !tuneSelectionsModal.isEnabled();
			const toArray = (abc) => (Array.isArray(abc) ? abc : [abc]);
			document
				.getElementById("doubleBtn2")
				?.toggleAttribute(
					"disabled",
					!window.tunesData?.some(
						(t) => t.abc && toArray(t.abc).some(canDoubleBarLength)
					)
				);
			document
				.getElementById("halveBtn2")
				?.toggleAttribute(
					"disabled",
					!window.tunesData?.some(
						(t) => t.abc && toArray(t.abc).some(canHalveBarLength)
					)
				);
		});
	}

	window.addEventListener("beforeunload", (e) => {
		if (isDirty) {
			e.preventDefault();
			e.returnValue = "";
		}
	});

	// ── Help / intro button ───────────────────────────────────────────────────
	const helpBtns = document.getElementsByClassName("btn-help");
	for (let index = 0; index < helpBtns.length; index++) {
		const el = helpBtns[index];
		el.addEventListener("click", () => {
			new IntroModal().open();
		});
	}

	// ── Post-load action ──────────────────────────────────────────────────────
	// Shared logic that runs either immediately (returning user) or after the
	// intro modal is dismissed (first-time user).
	//
	// Priority order:
	//   1. No list loaded yet         → open the tune-list selector.
	//   2. URL params narrowed to one tune or set → open the score viewer for it
	//   3. Otherwise                  → do nothing; table is already shown.
	function runPostLoadAction() {
		if (initResult?.needsSelector) {
			tuneListSelectorModal.openWithContext(initResult.manifest, null);
			return;
		}
		// ?s= opens the set viewer for a named set
		if (pendingSetParam) {
			const setData = findSetByName(pendingSetParam);

			if (setData)
				getAbcModal().openWithSet({
					...setData,
					onClose: () => scrollToFirstTune(setData.tunes)
				});
			else console.warn(`?s=: no set found matching "${pendingSetParam}"`);
			pendingSetParam = null;
			return;
		}
		// // Open score viewer automatically when a ?n= / ?q= param resolves to a
		// // single tune with ABC notation attached.
		// if (
		// 	window.location.search.length > 0 &&
		// 	window.filteredData?.length === 1 &&
		// 	window.filteredData[0].abc
		// ) {
		// 	openAbcModal(window.filteredData[0]);
		// }
	}

	if (!IntroModal.hasBeenSeen()) {
		// First visit: always show intro first, regardless of URL params.
		// The post-load action fires only after the user dismisses it.
		new IntroModal({ onDismiss: runPostLoadAction }).open();
	} else {
		runPostLoadAction();
	}
});
