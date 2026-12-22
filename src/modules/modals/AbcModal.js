import {
	canDoubleBarLength,
	canHalveBarLength,
	convertStandardTune,
	convertToStandardTune,
	getHeaders,
	stripHeaders
} from "@goplayerjuggler/abc-tools";
import Modal from "./Modal.js";
import AbcJs from "abcjs";
import { getCombinedReferences, reprocessTune } from "../../processTuneData.js";
import {
	findTuneByEntry,
	resolveAbcForEntry,
	tuneMatchesEntry
} from "../setUtils.js";
import { sendToEskinsTool } from "./sendToEskinsTool.js";
import { findAbcIndicesByX, formatReference, getAbcX } from "../../utils.js";
/**
 * ### AbcModal
 * **Purpose**: Display sheet music for a single tune or for a full set of tunes.
 *
 * **Modes**:
 * - *Solo mode* (default): renders the tune that was clicked, with full editing controls.
 * - *Set mode*: renders all tunes in a set as a single concatenated score; editing
 *   controls are hidden (transpose, bar length, ABC text view, save, settings nav).
 *
 * When the tune belongs to one or more sets (from `window._setLists`), a context
 * selector row appears above the controls so the user can switch between solo and
 * each set the tune belongs to.
 *
 * **Features**:
 * - Render ABC notation as sheet music (both modes)
 * - Pagination for long scores, with click and keyboard navigation (both modes)
 * - Auto-hiding header to maximise score viewing area
 * - Toggle between rendered and text views (solo only)
 * - Copy the current ABC to the clipboard (solo only)
 * - Transpose up/down by semitones (solo only)
 * - Double or halve bar length (solo only)
 * - Navigate between multiple tune settings (solo only)
 * - Show the metadata of the displayed setting (key, source, composer…) (solo only)
 * - Dirty-state detection with Save button (solo only)
 * - Share link to the current setting, via the `abcX` URL parameter (solo only,
 *   settings after the first)
 *
 * **Key methods**:
 * - `openWithTune(tune, { abcX })`: Initialise and open the modal for a tune,
 *   optionally on the setting whose X header matches `abcX`
 * - `openWithSet(setContext)`: Initialise and open the modal directly in set mode
 * - `selectContext(idx)`: Switch between solo view (0) and set views (1+)
 * - `transpose(semitones)`: Transpose the displayed music (solo)
 * - `navigate(direction)`: Move between tune settings (solo)
 * - `toggleView()`: Switch between rendered and text views (solo)
 * - `copyAbc()`: Copy the current ABC to the clipboard (solo)
 * - `share()`: Copy a link that reopens the current setting (solo)
 * - `nextPage() / prevPage()`: Paginate the score
 * - `save()`: Persist all modified settings back to the tune data (solo)
 *
 * **State variables for ABC content (solo mode):**
 * - `currentTuneAbc` — the pre-transposition base for the active setting.
 *   Only ever changed by `changeBarLength`. Always the input to
 *   `transposeAbcNotation`, so transpositions accumulate correctly (+1
 *   then +1 equals +2).
 * - `currentTransposedAbc` — the effective ABC for the active setting:
 *   `currentTuneAbc` transposed by `currentTranspose`, or `currentTuneAbc`
 *   itself when `currentTranspose === 0`. Used for display, and as the
 *   value committed to `currentAbcArray` on navigate, and to `tune.abc`
 *   on save.
 * - `currentAbcArray` — working copy of all settings for the open tune.
 *   Initialised from `tune.abc` at open; only written to in `navigate()`
 *   (committing the departing setting before switching index). Compared
 *   against `originalAbcArray` by `isDirty`.
 * - `originalAbcArray` — immutable snapshot of `currentAbcArray` at open,
 *   used solely for dirty-state comparison.
 *
 * **State variables for context / set mode:**
 * - `setContexts` — array of set contexts found in `window._setLists` that
 *   contain the current tune. Each entry: `{ setListName, setName, tunes }`.
 *   Deduplicates sets by their tunes-array content. They are followed by one context
 *   per reference of the tune that covers several tunes (see findReferenceContexts).
 * - `currentContextIndex` — 0 = solo; 1+ = `setContexts[currentContextIndex - 1]`.
 */
export default class AbcModal extends Modal {
	constructor(callbacks) {
		super({
			id: "abcModal",
			size: "large",
			title: "Score viewer",
			autoHideHeader: true,
			onClose: () => this._onClose(),
			autoHideDelay: 0,
			content: `
        <div id="abcRendered" class="abc-rendered"></div>
        <div id="abcText" class="abc-text">
          <pre id="abcTextContent"></pre>
        </div>
        <div id="abcReferences" class="abc-references"></div>
        <div class="modal-controls abc-modal-controls">
          <div class="control-row">
            <button id="saveAbcBtn" class="save-btn" style="display:none"
              aria-label="Save changes">
              💾 Save
            </button>
			 <button id="eskinBtn" class="nav-btn" aria-label="Open in Michael Eskin’s ABC Transcription Tools">Open in ABC Transcription Tools</button>
            <button id="doubleBtn" class="transpose-btn"
              aria-label="Double bar length">2 × bar</button>
            <button id="halveBtn" class="transpose-btn"
              aria-label="Halve bar length">½ bar</button>
            <button id="transposeDownBtn" class="transpose-btn"
              aria-label="Transpose down one semitone">♭</button>
            <button id="transposeUpBtn" class="transpose-btn"
              aria-label="Transpose up one semitone">♯</button>
            <button class="toggle-view-btn" id="toggleViewBtn">ABC text</button>
            <button id="copyAbcBtn" class="nav-btn" aria-label="Copy ABC to clipboard">Copy ABC</button>
            <button id="shareAbcBtn" class="nav-btn" aria-label="Copy a link to this setting" style="display:none">Share</button>
          </div>
          <div class="control-row nav-row">
            <div id="abcContextRow" style="display:none">
              <label for="abcContextSelect">Mode</label>
              <select id="abcContextSelect"></select>
            </div>
            <div class="nav-group" id="abcSettingNav">
              <button id="prevAbcBtn" class="nav-btn" aria-label="Previous setting">↑ Prev</button>
              <span id="abcCounter" aria-live="polite"></span>
              <button id="nextAbcBtn" class="nav-btn" aria-label="Next setting">↓ Next</button>
            </div>
            <div class="nav-group" id="abcPageNav">
              <button id="prevPageBtn" class="nav-btn" aria-label="Previous page">← Prev</button>
              <span id="pageCounter" aria-live="polite"></span>
              <button id="nextPageBtn" class="nav-btn" aria-label="Next page">Next →</button>
            </div>
          </div>
        </div>
      `
		});

		this.callbacks = callbacks;
		this._resizeHandler = null;
	}

	onOpen() {
		// Resolve element references and set up listeners once — the modal HTML
		// is created at construction time and persists for the lifetime of the instance.
		if (!this.elements) {
			this.elements = {
				rendered: document.getElementById("abcRendered"),
				references: document.getElementById("abcReferences"),
				text: document.getElementById("abcText"),
				textContent: document.getElementById("abcTextContent"),
				toggleBtn: document.getElementById("toggleViewBtn"),
				transposeUpBtn: document.getElementById("transposeUpBtn"),
				transposeDownBtn: document.getElementById("transposeDownBtn"),
				prevBtn: document.getElementById("prevAbcBtn"),
				nextBtn: document.getElementById("nextAbcBtn"),
				doubleBtn: document.getElementById("doubleBtn"),
				halveBtn: document.getElementById("halveBtn"),
				counter: document.getElementById("abcCounter"),
				prevPageBtn: document.getElementById("prevPageBtn"),
				nextPageBtn: document.getElementById("nextPageBtn"),
				pageCounter: document.getElementById("pageCounter"),
				pageNav: document.getElementById("abcPageNav"),
				saveBtn: document.getElementById("saveAbcBtn"),
				contextRow: document.getElementById("abcContextRow"),
				contextSelect: document.getElementById("abcContextSelect"),
				eskinBtn: document.getElementById("eskinBtn"),
				copyAbcBtn: document.getElementById("copyAbcBtn"),
				shareBtn: document.getElementById("shareAbcBtn")
			};
			this.setupControls();
		}

		// Pagination state
		this.currentPage = 0;
		this.allSvgs = [];
		this.LINES_PER_PAGE = 10;

		// Ensure rendered view is shown
		this.elements.rendered.style.display = "block";
		this.elements.text.classList.remove("active");
		this.elements.toggleBtn.textContent = "ABC text";

		this.updateContextRow();
		this.updateControls();
		if (this.isSetMode) this.renderSetAbc();
		else this.updateDisplayAfterTranspose();

		// Re-render score when the window is resized (e.g. orientation change, zoom).
		// Debounced at 250 ms to avoid thrashing abcjs on continuous resize events.
		this._resizeHandler = this._debounce(() => {
			if (!this.isOpen()) return;
			if (this.isSetMode) this.renderSetAbc();
			else this.updateDisplayAfterTranspose();
		}, 250);
		window.addEventListener("resize", this._resizeHandler);
	}

	// ── Helpers ───────────────────────────────────────────────────────────────

	/** Returns the available pixel width for the rendered score. */
	_getStaffWidth() {
		const el = this.elements?.rendered;
		if (el) {
			const w = el.clientWidth;
			if (w > 100) return Math.floor(w - 40); // 20 px padding each side
		}
		return 900; // fallback for initial render before layout
	}

	/** Simple debounce utility. */
	_debounce(fn, ms) {
		let t;
		return (...args) => {
			clearTimeout(t);
			t = setTimeout(() => fn(...args), ms);
		};
	}

	// ── Context (solo / set) ──────────────────────────────────────────────────

	/** True when a set context is active (currentContextIndex > 0). */
	get isSetMode() {
		return this.currentContextIndex > 0;
	}

	/**
	 * Search `window._setLists` for sets containing the given tune.
	 * Deduplicates sets by their tunes-array content, so the same set appearing
	 * in multiple set lists is shown only once (first occurrence wins for naming).
	 * @param {object} tune
	 * @returns {{ setListName: string, setName: string, tunes: object[] }[]}
	 */
	findSetContexts(tune) {
		const setLists = window._setLists ?? [];
		const seen = new Set();
		const contexts = [];

		for (const setList of setLists) {
			for (const set of setList.sets ?? []) {
				const tunes = set.tunes ?? [];
				if (!tunes.some((entry) => tuneMatchesEntry(tune, entry))) continue;

				const key = JSON.stringify(tunes);
				if (seen.has(key)) continue;
				seen.add(key);

				contexts.push({ setListName: setList.name, setName: set.name, tunes });
			}
		}
		return contexts;
	}

	/**
	 * Contexts, shaped like those of `findSetContexts`, for the tune's references that
	 * cover several tunes (`_tunes`) and have a score for at least one other tune.
	 * The scores are shown in the reference's order, each on the setting given by its `abcX`.
	 * @param {object} tune
	 * @returns {{ label: string, setListName: string, setName: string, tunes: object[] }[]}
	 */
	findReferenceContexts(tune) {
		return (tune.referencesFromEntities ?? []).flatMap((ref) => {
			const entries = (ref._tunes ?? []).map((t) => ({ ...t, x: t.abcX }));
			const scored = entries.filter((entry) =>
				resolveAbcForEntry(
					entry,
					findTuneByEntry(entry, window.tunesData ?? [])
				)
			);
			if (!scored.some((entry) => !tuneMatchesEntry(tune, entry))) return [];

			const names = entries.map(
				(e) => e.name ?? e.inDatabase?.name ?? e.title ?? "?"
			);
			const who = ref.artists ?? ref.album ?? names.join(" / ");
			const count =
				scored.length < entries.length
					? `${scored.length} of ${entries.length} scores`
					: `${entries.length} tunes`;
			return [
				{
					label: `Reference: ${who.length > 50 ? `${who.slice(0, 49)}…` : who} (${count})`,
					setListName: names.join(" / "), // shown as the option's tooltip
					setName: who, // the name passed to ABC Transcription Tools
					tunes: entries
				}
			];
		});
	}

	/**
	 * Switch the display context: 0 = solo tune; 1+ = set at `setContexts[idx - 1]`.
	 * Resets to rendered view (set mode has no text view) and page 0.
	 * @param {number} idx
	 */
	selectContext(idx) {
		this.currentContextIndex = idx;
		if (this.elements?.contextSelect) this.elements.contextSelect.value = idx;
		this.currentPage = 0;

		// Set mode has no text view — switch back to rendered if needed
		if (this.isSetMode && this.currentViewMode === "text") {
			this.currentViewMode = "rendered";
			this.elements.rendered.style.display = "block";
			this.elements.text.classList.remove("active");
			this.elements.toggleBtn.textContent = "ABC text";
		}

		this.updateContextRow();
		this.updateControls();

		if (this.isSetMode) {
			this.renderSetAbc();
		} else {
			this.updateDisplayAfterTranspose();
		}
	}

	/**
	 * Rebuild the context-selector row.
	 * Hidden when the tune belongs to no sets, when opened directly in set mode
	 * (no solo tune to return to), or when only one option would be shown.
	 */
	updateContextRow() {
		const { contextRow, contextSelect } = this.elements;
		if (!this.setContexts?.length) {
			contextRow.style.display = "none";
			return;
		}
		const options = [
			...(this.tune ? [{ label: "Single tune", idx: 0 }] : []),
			...this.setContexts.map((ctx, i) => ({
				label: ctx.label ?? `Set: ${ctx.setName}`,
				idx: i + 1,
				title: ctx.setListName
			}))
		];
		if (options.length <= 1) {
			contextRow.style.display = "none";
			return;
		}
		contextRow.style.display = "";
		contextSelect.innerHTML = "";
		options.forEach(({ label, idx, title }) => {
			const opt = document.createElement("option");
			opt.value = idx;
			opt.textContent = label;
			if (title) opt.title = title;
			if (idx === this.currentContextIndex) opt.selected = true;
			contextSelect.appendChild(opt);
		});
	}

	/**
	 * Build and render the score for the current set context.
	 * ABC is read from `window.tunesData`, respecting each entry's preferred setting.
	 *
	 * Each tune is rendered individually into a scratch element so that
	 * `oneSvgPerLine: true` works correctly for every tune (ABCJS only honours
	 * that option for the first tune in a multi-tune string). The resulting SVGs
	 * are harvested across all tunes and fed into the shared pagination system.
	 */
	renderSetAbc() {
		const ctx = this.setContexts[this.currentContextIndex - 1];
		const scratch = document.createElement("div");
		scratch.style.cssText =
			"position:absolute;visibility:hidden;pointer-events:none";
		document.body.appendChild(scratch);

		const staffwidth = this._getStaffWidth();
		const abcOptions = {
			scale: 1.0,
			staffwidth,
			paddingtop: 10,
			paddingbottom: 10,
			paddingright: 20,
			paddingleft: 20,
			responsive: "resize",
			oneSvgPerLine: true
			//fields: { header: false } omit N:, V2 : does nothing
		};

		const svgs = [];
		for (const entry of ctx.tunes) {
			const tune = (window.tunesData ?? []).find((t) =>
				tuneMatchesEntry(t, entry)
			);
			let abc = resolveAbcForEntry(entry, tune);
			if (!abc) continue;
			scratch.innerHTML = "";
			AbcJs.renderAbc(
				scratch,
				stripHeaders(abc, ["N", "S", "D", "Z", "R", "H"]),
				abcOptions
			);
			scratch
				.querySelectorAll("svg")
				.forEach((svg) => svgs.push(svg.cloneNode(true)));
		}

		document.body.removeChild(scratch);

		this.elements.rendered.innerHTML = "";
		this.allSvgs = svgs;
		this.updatePagination();
		this._updateReferences();
	}

	// ── Controls ──────────────────────────────────────────────────────────────

	/**
	 * Show or hide all mode-dependent controls in one pass.
	 * Transpose, toggle-view and copy-ABC buttons are always hidden in set mode;
	 * the per-setting controls (nav, bar-length, save) delegate to their own
	 * update methods, which also check `isSetMode` internally.
	 */
	updateControls() {
		const setMode = this.isSetMode;
		[
			this.elements.transposeUpBtn,
			this.elements.transposeDownBtn,
			this.elements.toggleBtn,
			this.elements.copyAbcBtn
		].forEach((el) => el && (el.style.display = setMode ? "none" : ""));

		this.updateNavigationButtons();
		this.updateBarLengthButtons();
		this.updateSaveButton();
		this.updateShareButton();
	}

	updateBarLengthButtons() {
		const show = !this.isSetMode;
		this.elements.doubleBtn.style.display =
			show && canDoubleBarLength(this.currentTuneAbc) ? "block" : "none";
		this.elements.halveBtn.style.display =
			show && canHalveBarLength(this.currentTuneAbc) ? "block" : "none";
	}

	/**
	 * Returns true if any setting in `currentAbcArray` differs from the
	 * snapshot taken when the modal was opened (`originalAbcArray`).
	 * Transposing back to the original key, or reverting a bar-length change,
	 * will therefore restore a clean state.
	 *
	 * Note: `currentAbcArray` is only updated when leaving a setting (navigate)
	 * or saving — not on every transposition step — so that `currentTuneAbc`
	 * always remains the unmodified base for cumulative transposition.
	 */
	get isDirty() {
		const effectiveArray = this.currentAbcArray.map((abc, i) =>
			i === this.currentAbcIndex ? this.currentTransposedAbc : abc
		);
		return effectiveArray.some((abc, i) => abc !== this.originalAbcArray[i]);
	}

	updateSaveButton() {
		this.elements.saveBtn.style.display =
			!this.isSetMode && this.isDirty ? "inline-block" : "none";
	}

	/**
	 * Share is offered only for settings after the first: a plain link to the
	 * tune already opens on the first one. Needs the host app to support links.
	 */
	updateShareButton() {
		this.elements.shareBtn.style.display =
			!this.isSetMode &&
			this.currentAbcIndex > 0 &&
			this.callbacks?.canShare?.()
				? ""
				: "none";
	}

	updateNavigationButtons() {
		if (this.isSetMode || this.currentAbcArray.length <= 1) {
			this.elements.prevBtn.style.display = "none";
			this.elements.nextBtn.style.display = "none";
			this.elements.counter.style.display = "none";
		} else {
			this.elements.prevBtn.style.display = "inline-block";
			this.elements.nextBtn.style.display = "inline-block";
			this.elements.counter.style.display = "inline-block";
			this.elements.counter.textContent = `${this.currentAbcIndex + 1} / ${this.currentAbcArray.length}`;
		}
	}

	setupControls() {
		//move the close button from the header to the footer
		const closeButton = document.querySelector("#abcModal .modal__close");
		const newParent = document.querySelector("#abcModal .control-row.nav-row");
		newParent.appendChild(closeButton);

		this.elements.doubleBtn?.addEventListener("click", () =>
			this.changeBarLength(1)
		);
		this.elements.halveBtn?.addEventListener("click", () =>
			this.changeBarLength(-1)
		);
		this.elements.toggleBtn?.addEventListener("click", () => this.toggleView());
		this.elements.copyAbcBtn?.addEventListener("click", () => this.copyAbc());
		this.elements.shareBtn?.addEventListener("click", () => this.share());
		this.elements.transposeUpBtn?.addEventListener("click", () =>
			this.transpose(1)
		);
		this.elements.transposeDownBtn?.addEventListener("click", () =>
			this.transpose(-1)
		);
		this.elements.prevBtn?.addEventListener("click", () => this.navigate(-1));
		this.elements.nextBtn?.addEventListener("click", () => this.navigate(1));
		this.elements.saveBtn?.addEventListener(
			"click",
			async () => await this.save()
		);
		this.elements.prevPageBtn?.addEventListener("click", () => this.prevPage());
		this.elements.nextPageBtn?.addEventListener("click", () => this.nextPage());

		// Click navigation on the rendered score — left half = prev, right half = next
		this.elements.rendered?.addEventListener("click", (e) => {
			if (this.currentViewMode !== "rendered") return;
			// the page controls live inside the rendered area; they handle their own clicks
			if (e.target.closest("#abcPageNav")) return;
			const rect = this.elements.rendered.getBoundingClientRect();
			if (e.clientX - rect.left < rect.width / 2) this.prevPage();
			else this.nextPage();
		});

		this.elements.contextSelect?.addEventListener("change", (e) =>
			this.selectContext(Number(e.target.value))
		);

		// Keyboard navigation — added once; isOpen() prevents firing when closed
		document.addEventListener("keydown", (e) => {
			if (!this.isOpen()) return;
			let handled = true;
			switch (e.key) {
				case "ArrowLeft":
					this.prevPage();
					break;
				case "ArrowRight":
					this.nextPage();
					break;
				case "ArrowUp":
					this.navigate(-1);
					break;
				case "ArrowDown":
					this.navigate(1);
					break;
				default:
					handled = false;
					break;
			}
			if (handled) {
				e.preventDefault();
				e.stopPropagation();
			}
		});

		this.elements.eskinBtn?.addEventListener("click", () =>
			this._sendToEskinsTool()
		);
	}

	// ── Lifecycle ─────────────────────────────────────────────────────────────

	/**
	 * Initialise and open the modal for a given tune.
	 * Discovers any sets in `window._setLists` that contain this tune and
	 * stores them in `setContexts` for the context-selector row.
	 * @param {object} tune - must have an `abc` property
	 * @param {{ abcX?: string|null }} [options] - `abcX`: open on the setting whose X
	 *   header equals this (from the `abcX` URL parameter); ignored, with a warning,
	 *   unless exactly one setting matches
	 */
	openWithTune(tune, { abcX } = {}) {
		if (!tune.abc) return;
		this.tune = tune;
		this.currentAbcArray = Array.isArray(tune.abc) ? [...tune.abc] : [tune.abc];
		this.originalAbcArray = [...this.currentAbcArray];
		this.currentAbcIndex = this._indexForX(abcX);
		this.currentTuneAbc = this.currentAbcArray[this.currentAbcIndex];
		this.currentTranspose = 0;
		this.currentViewMode = "rendered";
		this.currentPage = 0;
		this.currentContextIndex = 0;
		this.setContexts = [
			...this.findSetContexts(tune),
			...this.findReferenceContexts(tune)
		];

		this.open();
	}

	/**
	 * Index of the setting whose X header matches `abcX`; 0 when `abcX` is absent
	 * or does not identify exactly one setting.
	 */
	_indexForX(abcX) {
		if (abcX == null) return 0;
		const matches = findAbcIndicesByX(this.currentAbcArray, abcX);
		if (matches.length !== 1)
			console.warn(
				`abcX=${abcX}: ${matches.length} matching settings in "${this.tune.name}"; showing the first setting`
			);
		return matches.length === 1 ? matches[0] : 0;
	}

	/**
	 * Initialise and open the modal directly in set mode for a given set context.
	 * No solo-tune controls are shown; the context-selector row is hidden (there
	 * is no solo tune to switch back to).
	 * @param {{  setName: string, tunes: object[], onClose:callback }} setContext
	 */
	openWithSet(setContext) {
		this._onCloseCb = setContext.onClose ?? null;
		this.tune = null;
		this.currentAbcArray = [];
		this.originalAbcArray = [];
		this.currentAbcIndex = 0;
		this.currentTuneAbc = "";
		this.currentTransposedAbc = "";
		this.currentTranspose = 0;
		this.currentViewMode = "rendered";
		this.currentPage = 0;
		this.setContexts = [setContext];
		this.currentContextIndex = 1;

		this.open();
	}

	toggleView() {
		if (this.currentViewMode === "rendered") {
			this.currentViewMode = "text";
			this.elements.rendered.style.display = "none";
			this.elements.text.classList.add("active");
			this.elements.toggleBtn.textContent = "Score";
		} else {
			this.currentViewMode = "rendered";
			this.elements.rendered.style.display = "block";
			this.elements.text.classList.remove("active");
			this.elements.toggleBtn.textContent = "ABC text";
		}
	}

	/**
	 * Copy the currently displayed ABC (transposed, current bar length,
	 * current setting) to the clipboard. Solo mode only.
	 */
	copyAbc() {
		this._copyToClipboard(this.elements.copyAbcBtn, this.currentTransposedAbc);
	}

	/**
	 * Copy a link that reopens the current setting (via the `abcX` URL parameter).
	 * Alerts instead if the setting can't be addressed unambiguously: its X header
	 * is missing, or shared with another setting of the same tune. Checked against
	 * the settings as stored (`originalAbcArray`), since that is what a link resolves to.
	 */
	share() {
		const abcX = getAbcX(this.originalAbcArray[this.currentAbcIndex]);
		if (abcX === null)
			return alert("This setting has no X: header, so it can't be linked to.");
		if (findAbcIndicesByX(this.originalAbcArray, abcX).length > 1)
			return alert(
				`Several settings of this tune have X: ${abcX}. Give each setting a unique X: header to link to it.`
			);
		const { ttId, theSessionId } = this.tune;
		this._copyToClipboard(
			this.elements.shareBtn,
			this.callbacks.getShareUrl(this.tune, abcX),
			// without an id the link falls back on a name search, which may match other tunes
			ttId || theSessionId ? "✓ Link copied!" : "⚠ Name-only link copied"
		);
	}

	/** Copy `text` to the clipboard, briefly relabelling `button` on success. */
	_copyToClipboard(button, text, doneLabel = "✓ Copied!") {
		navigator.clipboard.writeText(text).then(
			() => {
				const originalText = button.textContent;
				button.textContent = doneLabel;
				setTimeout(() => {
					button.textContent = originalText;
				}, 2000);
			},
			(err) => {
				console.error("Failed to copy:", err);
				alert("Failed to copy to the clipboard");
			}
		);
	}

	navigate(direction) {
		if (this.isSetMode) return;

		// Commit the effective (possibly transposed) ABC for the current setting
		// before switching, so isDirty and save() see the right value
		this.currentAbcArray[this.currentAbcIndex] = this.currentTransposedAbc;

		this.currentAbcIndex =
			(this.currentAbcIndex + direction + this.currentAbcArray.length) %
			this.currentAbcArray.length;

		this.currentTuneAbc = this.currentAbcArray[this.currentAbcIndex];
		this.currentTranspose = 0;
		this.currentPage = 0;
		this.updateDisplayAfterTranspose();
		this.updateBarLengthButtons();
		this.updateNavigationButtons();
		this.updateShareButton();
	}

	transpose(semitones) {
		if (this.isSetMode) return;
		this.currentTranspose += semitones;
		this.updateDisplayAfterTranspose();
	}

	nextPage() {
		if (this.allSvgs.length === 0) return;
		const totalPages = Math.ceil(this.allSvgs.length / this.LINES_PER_PAGE);
		if (this.currentPage < totalPages - 1) {
			this.currentPage++;
			this.updatePagination();
		}
	}

	prevPage() {
		if (this.currentPage > 0) {
			this.currentPage--;
			this.updatePagination();
		}
	}

	updatePagination() {
		if (this.allSvgs.length === 0) return;

		const totalPages = Math.ceil(this.allSvgs.length / this.LINES_PER_PAGE);

		this.elements.rendered.innerHTML = "";
		const startLine = this.currentPage * this.LINES_PER_PAGE;
		const endLine = Math.min(
			startLine + this.LINES_PER_PAGE,
			this.allSvgs.length
		);
		for (let i = startLine; i < endLine; i++) {
			if (this.allSvgs[i])
				this.elements.rendered.appendChild(this.allSvgs[i].cloneNode(true));
		}

		// Page controls go inside a wrapper around the last system on the page;
		// CSS positions them absolutely over its bottom right corner, so they are
		// fully visible but take no vertical space. Rebuilt on every render,
		// which empties the container.
		const { rendered, pageNav } = this.elements;
		const lastLine = document.createElement("div");
		lastLine.className = "abc-last-line";
		lastLine.append(rendered.lastElementChild, pageNav);
		rendered.appendChild(lastLine);
		this.updatePaginationButtons(totalPages);
	}

	updatePaginationButtons(totalPages) {
		const { pageNav, pageCounter, prevPageBtn, nextPageBtn, rendered } =
			this.elements;
		const paged = totalPages > 1;
		pageNav.style.display = paged ? "" : "none";
		// clicking the score turns pages, so only advertise that when there are some
		rendered.style.cursor = paged ? "pointer" : "";
		pageCounter.textContent = `${this.currentPage + 1} / ${totalPages}`;
		prevPageBtn.disabled = this.currentPage === 0;
		nextPageBtn.disabled = this.currentPage >= totalPages - 1;
	}

	changeBarLength(direction) {
		const newAbc =
			direction === 1
				? convertStandardTune(this.currentTuneAbc)
				: convertToStandardTune(this.currentTuneAbc);
		if (newAbc) {
			this.currentTuneAbc = newAbc;
			this.currentPage = 0;
			this.updateBarLengthButtons();
			this.updateDisplayAfterTranspose();
		}
	}

	/**
	 * The details of the displayed setting, as a definition list (null if there are
	 * none). Key, meter and source are the setting's own; for rhythm, composer and
	 * origin, a value entered in the tune's data takes precedence over the ABC's.
	 */
	_metadataList() {
		const { tune } = this;
		const abc = getHeaders(this.currentTransposedAbc);
		// const pick = (prop) =>
		// 	(!tune[`${prop}IsFromAbc`] && tune[prop]) || abc[prop] || tune[prop];
		const list = (value) => [value ?? []].flat().join(", ");

		const rows = [
			["AKA", list(tune.aka)],
			// ["Rhythm", pick("rhythm")],
			["Key", abc.key],
			// ["Meter", abc.meter],
			["Parts", tune.parts],
			["Structure", tune.structure],
			// ["Composer", pick("composer")],
			//["Origin", pick("origin")],
			["Source", abc.source],
			["Recording", abc.recording],
			["Tags", list(tune.tags)]
			//leave out Rhythm, Meter, Composer, and Origin as they're already nicely rendered by abcjs
		].filter(([, value]) => value);
		if (!rows.length) return null;

		const dl = document.createElement("dl");
		dl.className = "abc-metadata";
		for (const [label, value] of rows) {
			const item = document.createElement("div");
			const dt = document.createElement("dt");
			const dd = document.createElement("dd");
			dt.textContent = label + ":";
			dd.textContent = value;
			item.append(dt, dd);
			dl.appendChild(item);
		}
		return dl;
	}

	/**
	 * Rebuilds the metadata and notes/references blocks beneath the score for the
	 * current setting (solo mode only). Always clears the container first, so this is
	 * safe to call repeatedly (e.g. on every setting change) without
	 * accumulating duplicate content. Deliberately independent of pagination —
	 * references stay visible under the score on every page, not just the last.
	 */
	_updateReferences() {
		this.elements.references.innerHTML = "";
		if (this.isSetMode || !this.tune) return;

		const metadata = this._metadataList();
		if (metadata) this.elements.references.appendChild(metadata);

		// Only the reference from the currently-displayed setting is relevant here;
		const references = getCombinedReferences(this.tune, this.currentAbcIndex);
		if (!references.length && !this.tune.fileDate) return;

		const block = document.createElement("div");
		block.className = "abc-meta-fields notes";

		const heading = document.createElement("strong");
		heading.textContent = "Notes / references";
		block.appendChild(heading);

		const acc = { referencesHtml: "", hasTheSessionLink: false };

		references.forEach((ref) => formatReference(ref, acc));
		if (acc.referencesHtml) {
			const p = document.createElement("p");
			p.innerHTML = acc.referencesHtml;
			block.appendChild(p);
		}
		const fileEl = document.createElement("div");
		fileEl.className = "abc-file-info";
		if (this.tune.fileDate) {
			const p = document.createElement("p");
			p.textContent = `File date: ${this.tune.fileDate}`;
			// fileEl.textContent =`File name: ${this.tune.fileName}`;
			fileEl.appendChild(p);
		}
		if (this.tune.fileName) {
			const p = document.createElement("p");
			p.textContent = `File name: ${this.tune.fileName}`;
			fileEl.appendChild(p);
		}
		if (this.tune.fileDate || this.tune.fileName) block.appendChild(fileEl);

		this.elements.references.appendChild(block);
	}

	updateDisplayAfterTranspose() {
		// currentTuneAbc is always the pre-transposition base; transposition is
		// applied cumulatively via currentTranspose. The result is held in
		// currentTransposedAbc for use by isDirty, navigate, and save.
		this.currentTransposedAbc =
			this.currentTranspose !== 0
				? this.transposeAbcNotation(this.currentTuneAbc, this.currentTranspose)
				: this.currentTuneAbc;

		this.elements.textContent.textContent = this.currentTransposedAbc;

		const staffwidth = this._getStaffWidth();
		this.elements.rendered.innerHTML = "";
		AbcJs.renderAbc(
			"abcRendered",
			stripHeaders(this.currentTransposedAbc, ["N", "H", "D"]),
			{
				scale: 1.0,
				staffwidth,
				paddingtop: 10,
				paddingbottom: 10,
				paddingright: 20,
				paddingleft: 20,
				responsive: "resize",
				oneSvgPerLine: true
			}
		);

		this.allSvgs = Array.from(this.elements.rendered.querySelectorAll("svg"));
		this.updatePagination();
		this._updateReferences();
		this.updateSaveButton();
	}

	transposeAbcNotation(abc, transposeAmount) {
		const visualObj = AbcJs.renderAbc("*", abc);
		return AbcJs.strTranspose(abc, visualObj, transposeAmount);
	}

	/**
	 * Persist all modified settings to the source tune object and propagate
	 * the change through to storage and the UI.
	 * Saves all settings in `currentAbcArray`, not just the one currently visible.
	 */
	async save() {
		const tune = this.tune;
		const originalTuneDataIndex = window.tunesData.findIndex((t) => t === tune);

		// Commit the current setting's effective ABC before building the saved array
		const abcToSave = this.currentAbcArray.map((abc, i) =>
			i === this.currentAbcIndex ? this.currentTransposedAbc : abc
		);

		tune.abc = abcToSave.length === 1 ? abcToSave[0] : abcToSave;

		if (originalTuneDataIndex !== -1) {
			window.tunesData[originalTuneDataIndex] = reprocessTune(
				tune,
				// do not delete the contour - see note for Lazy SVG system in index.js
				{ removeContour: false }
			);
		}

		await this.callbacks.saveTunesToStorage();
		this.callbacks.applyFilters();
		this.close();
	}

	/**
	 * Collect the current ABC content — transposed setting in solo mode,
	 * or all resolved set-entry ABCs in set mode — and forward to Eskin's tool.
	 */
	_sendToEskinsTool() {
		if (this.isSetMode) {
			const ctx = this.setContexts[this.currentContextIndex - 1];
			const abcStrings = (ctx.tunes ?? []).flatMap((entry) => {
				const tune = (window.tunesData ?? []).find((t) =>
					tuneMatchesEntry(t, entry)
				);
				const abc = resolveAbcForEntry(entry, tune);
				return abc ? [abc] : [];
			});
			sendToEskinsTool(abcStrings, { shareName: ctx.setName });
		} else {
			// Solo mode: send the currently displayed (possibly transposed) setting
			sendToEskinsTool([this.currentTransposedAbc], {
				shareName: this.tune?.name ?? "Tune"
			});
		}
	}

	_onClose() {
		if (this._resizeHandler) {
			window.removeEventListener("resize", this._resizeHandler);
			this._resizeHandler = null;
		}

		this.currentTranspose = 0;
		this.currentAbcIndex = 0;
		this.currentPage = 0;
		this.allSvgs = [];
		this._onCloseCb?.();
		this._onCloseCb = null;
	}
}
