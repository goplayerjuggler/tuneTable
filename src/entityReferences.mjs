// How references, releases, artists and instruments become the tune-shaped
// references that tune rows show (`tune.referencesFromEntities`).
//
// Shared by the build (Node; see build/build-entities.mjs) and the app
// (browser), hence plain `.mjs` with no imports. A list JSON carries the
// entities once, and each tune only links to its references:
// `{ referenceId, indices }`, `indices` being the positions of the tune in the
// reference's `tunes`. `hydrateReferencesFromEntities` expands those links into
// the shape `formatReference` renders (artists, album, url, notes, _tuneList).
// A reference's own `year` is shown at the start of its notes.
//
// To name the other tunes of a reference, the build adds to each of its `tunes`
// entries that is found in the database: `inDatabase: { idStr, name, rhythm }`
// (`idStr` as in a note link: `theSessionId=2`). A list needn't contain those tunes.
// In the app, a link to such a tune that is not in the list shown goes to the tune in the default list (setUpCrossRefLink in src/index.js).
//
// A `tunes` entry may give its own `name` and `rhythm`; they take precedence over the database's,
// and are the only ones for a tune that is not in the database: `{ name: "Mo Ghloine", rhythm: "song" }`.
//
// A `tunes` entry may give `n`, the number of times the tune is played there (a number, or a
// fraction as a string: "7/3"), shown as "×n" after its name in the list of the reference's tunes.
//
// (In a reference written inside a tune, `singleTune` is shorthand for a `tunes` list of
// that tune alone; the build expands it, so the app never sees it.)
//
// A `tunes` entry may also have `abcX`: the `X:` header of the item of `tune.abc` that
// the reference is about. The hydrated reference carries those as `abcX` (strings), and
// getCombinedReferences (processTuneData.js) merges the ABC's N: and H: comments into it.
//
// Credits sharing the same instruments are grouped ("A, B (fiddles)": an instrument's plural
// is its `enPlural`, else guessed), and a credit may list the `members` of a band.
//
// A release of type "album" (the default type) is shown as the reference's `album`; any
// other release (a book…) is named at the start of the notes instead. A release's `lead`
// credits (the first `release.lead` of them) are named after its title: "Title (year), by A, B".
//
// A release's credits are the fallback for a reference with no credits of its own that apply.
// A release credit may be limited to some of the release's tracks with `trackNumbers`
// (matching the references' `trackNumber`); without it, it applies to every track.

// ─── Identity and lookup ──────────────────────────────────────────────────────

export const has = (v) => v != null;

/** The type of a release that doesn't give one. */
export const DEFAULT_RELEASE_TYPE = "album";

/** The `X:` header values, as strings, of some ABC text: one for a tune, several for a multi-tune string, none for no ABC. */
export const abcXs = (abc) =>
  [...(abc ?? "").matchAll(/^X:[ \t]*(\S+)/gm)].map((m) => m[1]);

// At least one of these must be non-null on each release.
export const RELEASE_ID_FIELDS = [
  "id",
  "mbId",
  "discogsId",
  "theSessionRecordingId"
];

/** Builds a finder that resolves a reference object against a list, by any of `fields`. */
const lookup = (list, fields) => {
  const maps = fields.map((f) => [
    f,
    new Map(list.filter((e) => has(e[f])).map((e) => [e[f], e]))
  ]);
  return (ref) => {
    for (const [f, map] of maps)
      if (has(ref[f]) && map.has(ref[f])) return map.get(ref[f]);
  };
};

const asReleaseRef = ({
  releaseId,
  mbId,
  discogsId,
  theSessionRecordingId
}) => ({ id: releaseId, mbId, discogsId, theSessionRecordingId });

/** `resolveArtist` (by `id`, then `qId`) and `resolveRelease` (a reference's release) over the given lists. */
export const entityResolvers = (artists, releases) => {
  const findRelease = lookup(releases, RELEASE_ID_FIELDS);
  return {
    resolveArtist: lookup(artists, ["id", "qId"]),
    resolveRelease: (ref) => findRelease(asReleaseRef(ref))
  };
};

/** The entity model of a list JSON (`{ references, releases, artists, instruments }`; any may be absent). */
export const createEntityModel = ({
  references = [],
  releases = [],
  artists = [],
  instruments = {}
}) => ({
  references,
  releases,
  artists,
  instruments,
  ...entityResolvers(artists, releases)
});

// ─── Tune-shaped references ───────────────────────────────────────────────────

/** The name of a credited artist: the known artist's, else the credit's own (none for an unknown performer). */
const creditName = (c, { resolveArtist }) => resolveArtist(c)?.name ?? c.name;

/** "A, B": the lead artists of a release (its first `release.lead` credits) — those it comes under. */
const leadLine = (release, model) =>
  (release?.credits ?? [])
    .slice(0, release.lead ?? 0)
    .map((c) => creditName(c, model))
    .filter(Boolean)
    .join(", ");

/** "jig" -> "jigs", "march" -> "marches"; a word already ending in "s" is left alone. */
const plural = (word) =>
  /(ch|sh|ss|x|z)$/.test(word)
    ? `${word}es`
    : word.endsWith("s")
      ? word
      : `${word}s`;

/** The credits, each followed by its `members` (of a band or group), if any. */
export const withMembers = (credits) =>
  credits.flatMap((c) => [c, ...withMembers(c.members ?? [])]);

/**
 * "Name (role, instrument, …), …" for the given credits.
 * Consecutive credits with the same instruments are grouped, with the instruments in the
 * plural: "A, B (fiddles)". A credit with `members` (a band) is "Band (fiddles): A, B".
 * As soon as there is a group or a band, ";" separates the items, to show where each ends.
 * A credit that is `unsure` shows a "?" after each of its instruments, or after the name if it has none: "A (fiddle?)", "A?".
 * A credit with no name but a role or instruments shows "?" as the name: "? (piano)".
 */
function creditLine(credits, model) {
  const { instruments } = model;
  const label = (key, many) => {
    const { en = key, enPlural } = instruments[key] ?? {};
    return many ? (enPlural ?? plural(en)) : en;
  };
  const groups = [];
  for (const c of credits) {
    const name =
      creditName(c, model) ??
      // An unknown performer ("?") is shown only if there is a role or instrument to show.
      (c.role || c.instruments?.length ? "?" : null);
    if (!name) continue;
    // Only credits that differ by their name alone can be grouped.
    const key =
      !c.role && !c.unsure && !c.members && c.instruments?.length
        ? c.instruments.join()
        : null;
    const last = groups.at(-1);
    if (key && last?.key === key) last.names.push(name);
    else groups.push({ key, credit: c, names: [name] });
  }
  let separator = ", ";
  return groups
    .map(({ credit: c, names }) => {
      // `unsure`: the credit may not apply (to this track, or to this instrument).
      const mark = c.unsure ? "?" : "";
      const members = c.members && creditLine(c.members, model);
      const many = names.length > 1 || c.members?.length > 1;
      if (names.length > 1 || members) separator = "; ";
      const details = [
        c.role,
        ...(c.instruments ?? []).map((k) => `${label(k, many)}${mark}`)
      ].filter(Boolean);
      const item = details.length
        ? `${names.join(", ")} (${details.join(", ")})`
        : `${names[0]}${mark}`;
      return members ? `${item}: ${members}` : item;
    })
    .join(separator);
}

/**
 * Counts the rhythms of the tunes, in order of first appearance: "2 jigs; hop jig".
 * A tune's rhythm is the reference's own (`entry.rhythm`, which a tune not in the database
 * needs), else the database's.
 */
function rhythmSummary(entries) {
  const counts = new Map();
  for (const { rhythm: own, inDatabase } of entries) {
    const rhythm = (own ?? inDatabase?.rhythm)?.trim().toLowerCase();
    if (rhythm) counts.set(rhythm, (counts.get(rhythm) ?? 0) + 1);
  }
  return [...counts]
    .map(([rhythm, n]) => (n > 1 ? `${n} ${plural(rhythm)}` : rhythm))
    .join("; ");
}

/**
 * The tunes of a reference, in order, as seen from the tune at `indices`: "A / B / C (2 jigs; reel)".
 * Every other tune found in the database is a note link (`[B](theSessionId=2)`, resolved
 * by formatNoteLinks); the tune itself, and any tune not in the database, is plain text.
 * A tune is named as the reference names it (`entry.name`), else as the database does,
 * followed by a subscript "×n" if the entry says how many times it is played (`entry.n`).
 * Null for a reference with no tunes, or with only one that has no `n` and that
 * the reference doesn't name differently from the database.
 */
function tuneListLine(entries, indices) {
  const renamed = indices.some(
    (i) => entries[i].name && entries[i].name !== entries[i].inDatabase?.name
  );
  if (entries.length < 2 && !renamed && !entries.some((e) => has(e.n)))
    return null;
  const labels = entries.map((entry, i) => {
    const name = (
      entry.name ??
      entry.inDatabase?.name ??
      entry.title ??
      `#${entry.theSessionId ?? entry.ttId ?? "?"}`
    ).replace(/[[\]]/g, ""); // brackets would break the link syntax
    const label =
      entry.inDatabase && !indices.includes(i)
        ? `[${name}](${entry.inDatabase.idStr})`
        : name;
    return has(entry.n)
      ? `${label}<sub class="tune-n" title="Times played: ${entry.n}">×${entry.n}</sub>`
      : label;
  });
  const summary = rhythmSummary(entries);
  return labels.join(" / ") + (summary ? ` (${summary})` : "");
}

/**
 * A reference seen from one of its tunes, shaped like a manual `references` entry.
 * `indices` are the positions in `ref.tunes` of that tune (several if the reference
 * mentions it more than once: they are merged into one reference).
 * `abcX` lists the settings of the tune (`X:` headers) that those mentions point to.
 */
export function toReference(ref, indices, model) {
  const release = model.resolveRelease(ref);
  const [url, ...moreUrls] = ref.urls?.length
    ? ref.urls
    : (release?.urls ?? []);
  // Per mention of the tune: its time range, then its own notes.
  const mentions = indices.flatMap((i) => {
    const { startTime, endTime, notes } = ref.tunes[i];
    return [
      startTime && `Tune from ${startTime}${endTime ? ` to ${endTime}` : ""}`,
      notes
    ];
  });
  const abcX = [
    ...new Set(
      indices
        .map((i) => ref.tunes[i].abcX)
        .filter(has)
        .map(String)
    )
  ];
  // A credit applies to the tune if it has no `indexes` or they include one of its positions;
  // a release's credit applies to the track if it has no `trackNumbers` or they include the reference's.
  const onTune = (c) =>
    !c.indexes || c.indexes.some((i) => indices.includes(i));
  const onTrack = (c) =>
    !c.trackNumbers || c.trackNumbers.includes(ref.trackNumber);
  const tuneList = tuneListLine(ref.tunes ?? [], indices);
  // Tags of the reference and of its release; and, apart, those of the artists
  // credited on this tune (not those of `unsure` credits), which are only used if
  // `enableArtistTags` is set. The same fallback as for `artists`.
  const ownCredits = (ref.credits ?? []).filter(onTune);
  const releaseCredits = (release?.credits ?? []).filter(onTrack);
  const unique = (entities) => [
    ...new Set(entities.flatMap((entity) => entity?.tags ?? []))
  ];
  const tags = unique([ref, release]);
  const artistTags = unique(
    withMembers(ownCredits.length ? ownCredits : releaseCredits)
      .filter((c) => !c.unsure)
      .map((c) => model.resolveArtist(c))
  );
  // "Title (year), by A, B" (no "by" without lead artists); nothing if the release has no title.
  const releaseLabel =
    release?.title &&
    [
      `${release.title}${release.year ? ` (${release.year})` : ""}`,
      leadLine(release, model) && `by ${leadLine(release, model)}`
    ]
      .filter(Boolean)
      .join(", ");
  const isAlbum =
    (release?.type ?? DEFAULT_RELEASE_TYPE) === DEFAULT_RELEASE_TYPE;
  // "Track 4 (3:17)"; without a track number, "(3:17)"; neither if both are absent.
  const trackInfo = has(ref.trackNumber)
    ? `Track ${ref.trackNumber}${ref.duration ? ` (${ref.duration})` : ""}`
    : ref.duration && `(${ref.duration})`;
  const notes = [
    !isAlbum && releaseLabel,
    ref.year, // of the reference itself: that of its release, if any, is in the label
    [trackInfo, ref.title].filter(Boolean).join(": "),
    ...mentions,
    ref.notes
  ]
    .filter(Boolean)
    .join(" | ");

  return {
    referenceId: ref.id,
    _tunes: ref.tunes?.length > 1 ? ref.tunes : undefined, // generated too: the score viewer offers their scores
    _tuneList: tuneList || undefined, // generated, so not part of `notes` nor exported: formatReference renders it, calculateCrossRefs scans it apart
    type: ref.type,
    language: ref.language,
    abcX: abcX.length ? abcX : undefined,
    tags: tags.length ? tags : undefined,
    artistTags: artistTags.length ? artistTags : undefined,
    // The reference's own credits that apply to the tune, else the release's that apply to the track.
    artists:
      creditLine((ref.credits ?? []).filter(onTune), model) ||
      creditLine((release?.credits ?? []).filter(onTrack), model) ||
      undefined,
    url,
    moreUrls: moreUrls.length ? moreUrls : undefined,
    album: (isAlbum && releaseLabel) || undefined,
    notes,
    theSessionRecordingId: release?.theSessionRecordingId || undefined,
    itirid: release?.itirid || undefined
  };
}

/**
 * Expands the `referencesFromEntities` links of a list's tunes (`{ referenceId, indices }`)
 * into tune-shaped references, using the entities of the same list JSON (`data`).
 * Call it on loading a list, before processTuneData. Mutates and returns `tunes`.
 * Already expanded references (e.g. in a local list) are left as they are; a link to
 * a reference that is not in `data` is dropped.
 */
export function hydrateReferencesFromEntities(tunes, data) {
  const model = createEntityModel(data);
  const referencesById = new Map(model.references.map((r) => [r.id, r]));
  tunes.forEach((tune) => {
    if (!tune.referencesFromEntities) return;
    tune.referencesFromEntities = tune.referencesFromEntities.flatMap(
      (link) => {
        if (!link.indices) return [link];
        const ref = referencesById.get(link.referenceId);
        return ref ? [toReference(ref, link.indices, model)] : [];
      }
    );
  });
  return tunes;
}
