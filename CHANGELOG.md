# Changelog

All notable changes to Forest Capture are documented here. The format
loosely follows [Keep a Changelog](https://keepachangelog.com/).

This file starts now; the entries under **3.1.0** below summarize the
project's history up to this point from its merged pull requests, not a
changelog kept live during that work.

## [Unreleased]

### Added
- **Light Availability**, a new survey tool alongside Quadrat/Transect/
  Herbarium/Invasive Species: records a paired lux reading — an
  under-canopy reading and an open-sky reference reading taken at the
  same moment — plus GPS, date/time, observer, and sky condition, and
  derives **%Light** (under-canopy ÷ open-reference × 100) live as both
  fields are filled in. Readings are entered manually (matching how the
  Herbarium and Germplasm tools already handle manual measurements)
  rather than read from the browser's `AmbientLightSensor` API, which
  has inconsistent support across browsers and none on iOS, and doesn't
  match how foresters actually take this reading in the field with a
  dedicated lux meter. The paired-reading method itself is standard
  practice: a single absolute lux reading is meaningless on a day with
  shifting cloud cover, but the ratio between two simultaneous readings
  cancels that variation out. Fully wired into the rest of the app: a
  Toolbar entry, the Data and Edit Data screens' generic record list/
  editor/delete flow, the HTML survey report, and its own XLSX export
  sheet (`Light_Readings`). Translated across all 9 supported
  languages; also added dictionary entries for "Observer", "GPS
  Coordinates & Altitude", "Save to Survey", "Update Record", and
  "Notes / Remarks" — labels shared with other tools that turned out to
  have never been translated at all. Covered by `tests/light-calc.test.js`
  (the %Light formula's edge cases: 0%, exactly 100%, above 100% for a
  sunfleck, and divide-by-zero/invalid-input guards) and
  `tests/light.test.js` (a Puppeteer E2E spec mirroring
  `invasive.test.js`'s navigation/validation/save/edit/Edit-Data-screen
  coverage). (#35)
- Automated test coverage for code that previously had none, run on
  every PR as part of the existing (but previously under-used) test
  infrastructure — `npm run test:unit` (jsdom) and `npm run test:e2e`
  (a real Puppeteer browser, already wired into CI via
  `android-build.yml` as the "Run E2E Tests" step, which is why every
  PR's "build" check has actually been exercising it this whole time
  without anyone adding to it):
  - `tests/utils.test.js` — `toMetric()`/`toImperial()`, the exact
    function whose gaps caused shipped bugs more than once this
    project (#17, #24): every conversion type, round-trip behavior,
    and the exact rounding each one returns.
  - `tests/i18n.test.js` — `t()`'s dictionary lookup, fallback, and
    `{placeholder}` substitution, and `walkDOMAndTranslate()`'s text/
    placeholder/title/aria-label translation (including a revert-to-
    English check). The aria-label case specifically guards against
    the "translatable in principle, never actually translated"
    regression just found and fixed in #28.
  - `tests/gps-format.test.js` — `fmtCoords()`'s decimal-degrees/DMS/
    UTM formatting, including the degree/minute/second decomposition
    and hemisphere sign reviewed during the scientific-accuracy audit.
  - `tests/invasive.test.js` — a new Puppeteer E2E spec for the
    Invasive Species tool (navigation, required-field validation,
    save, edit, and Edit Data screen integration), mirroring the
    existing `germplasm.test.js`. (#29)
- **Invasive Species Monitoring**, a new survey tool alongside Quadrat/
  Transect/Herbarium: logs a species (with autocomplete), observation
  date/observer, GPS location and habitat type, an infestation
  assessment (area + unit, cover class, growth stage, spread risk), a
  control/management record (status, method, treatment date), notes,
  and an optional photo (same capture/upload pipeline as the Herbarium
  tool). Fully wired into the rest of the app: a Toolbar entry point,
  the Data and Edit Data screens' generic record list/editor/delete
  flow, the HTML survey report, and its own XLSX export sheet
  (`Invasive_Species`, alongside the existing `Prism_Sweeps`). Every
  user-facing message is translated across all 9 supported languages,
  consistent with the i18n coverage work in #27. (#28)
- Found, while adding the new tool's translations, that most of the
  ~24 `aria-label`s added in the accessibility pass (#26) — "Edit
  voucher", "Satellite map layer", "Send message", and so on — had
  never actually gotten a dictionary entry, even though
  `walkDOMAndTranslate()` was already set up to translate them (#27):
  the mechanism worked, but almost nothing had been added for it to
  translate, so those labels were silently stuck in English in every
  language. Added the missing ~32 translations. (#28)
- i18n coverage for dynamically-generated content. Every `toast()` call
  across the app (~140 call sites, ~100 distinct messages) now routes
  through the translation layer and has real dictionary entries in all
  9 supported languages — previously toast messages were raw JS string/
  template literals that bypassed `t()` entirely, so switching languages
  translated static labels but left every save/delete/error/export
  notification in English. The `t()` engine itself gained `{placeholder}`
  substitution (`t('Quadrat #{n} saved', { n: q.number })`) so a message
  built from a live value — a record number, a filename, a percentage —
  can be translated without translating the value itself. Also found
  and fixed ~10 pre-existing `t()` calls (in export.js, analytics.js's
  regen-status chart, the connectivity banner) that were silently
  non-functional because no dictionary entry existed for them, and
  extended `walkDOMAndTranslate()` to translate `aria-label` the same
  way it already does `title`/`placeholder`, so the accessible names
  added in the accessibility pass are translatable too. Confirm/prompt/
  alert dialog body text (the Germplasm validation warnings, delete
  confirmations, etc.) is a deliberately separate scope boundary not
  covered here. (#27)
- Accessibility pass on the app's shared interaction primitives: the
  toast notification region now announces to screen readers
  (`role="status"`/`aria-live="polite"`); the custom confirm/prompt/alert
  dialogs (used everywhere `window.confirm`/`prompt`/`alert` would
  otherwise appear) now expose `role="alertdialog"`/`aria-modal="true"`
  with their message wired via `aria-describedby`, trap Tab focus inside
  the dialog while open, and restore focus to whatever triggered them on
  close; and roughly two dozen icon-only buttons across the app (Settings,
  map layer/locate/waypoint controls, GPS-fill, edit/delete/remove icons
  in Quadrat, Transect, Prism, Herbarium, Germplasm, Media and Waypoints)
  now have `aria-label`s, where previously only a mouse-hover `title` (or
  nothing) identified them. (#26)
- Soft data-validation warnings on the Germplasm tool (ICFRE/NBPGR/ISTA),
  surfaced as a confirm-to-proceed prompt rather than a hard block: ISTA
  purity components (Pure Seed + Other Crop + Weed + Inert) not summing to
  ~100% as ISTA Rules require, ISTA germination categories exceeding 100%
  combined, any percentage field outside 0–100%, an out-of-range
  latitude/longitude, and a seed-lot/accession/label number that duplicates
  an existing record for the same body. (#25)

### Fixed
- Two bugs found during a live, hands-on walkthrough of every tool in a
  real browser (not just the automated suites, which hadn't exercised
  either path): the Settings panel's account button (Sign Out/Offline
  Mode/Log In) was set via raw string literals with no dictionary entry
  at all, so it stayed stuck in English regardless of the active
  language — the same "mechanism exists, dictionary entry missing" bug
  class as #28, now also guarded by a regression test and made to
  re-translate on every language switch, not just the first; and the
  Clinometer's manual-angle fallback was unreachable on any device
  without a real motion sensor, including a plain desktop/laptop
  browser, because it used `DeviceOrientationEvent`'s mere presence as
  proof a sensor would report in, when the API is defined globally
  there too with no accelerometer behind it — height was always stuck
  at 0.00m with no way to enter an angle manually. (#30)
- Three more scientific-accuracy/data-integrity bugs found during a full
  audit of every tool's formulas and protocols against forestry/ecology
  conventions: the Prism Sweep tool's DBH field was labeled unit-aware
  (cm/in) but never actually converted, so an imperial-mode entry was
  stored as if it were metric; the Clinometer's distance field had the
  same gap, and its height result was always suffixed "m" regardless of
  the active unit system; and the canopy-cover photo tool's computed Leaf
  Area Index (LAI) was calculated but had no field to be saved into, so it
  was silently discarded on every save instead of persisting with the
  survey. Also fixed the Clinometer's "Apply to Species" button, which
  reported success without ever writing the computed height anywhere.
  Every other audited formula and protocol (Shannon-Wiener, Simpson's,
  Pielou's, Margalef's, Fisher's alpha, Chao1, Chave et al. 2014 AGB,
  Reineke's SDI, basal-area-factor prism sampling, line-intercept cover,
  two-angle clinometer trigonometry, CBI scoring, herbarium voucher
  fields) checked out against the published methods. (#24)

## [3.1.0]

### Added
- SylvX, an AI field assistant with three tiers: a cloud assistant
  (Gemini, function-calling) that proposes data edits but never writes
  one without explicit user confirmation; a fully offline rule-based
  app guide; and an optional on-device model (WebLLM) for advisory chat
  with zero network dependency. (#7)
- **Edit Data** tool: a generic list/edit/delete UI for every record
  type across every survey, plus the ability to use any tool directly
  without first creating a survey (one is auto-provisioned on first
  save). (#18)
- Live-switchable UI language (9 languages) with no app restart
  required. (#20)
- `tests/calculation.test.js` and `tests/analytics-worker.test.js`
  regression tests. (#16)

### Fixed
- A brand-new anonymous session's data could become silently
  unreachable the moment the app reloaded, due to a storage key
  resolved and cached before the session's real ID was established.
  High-impact for a field app, where reload/relaunch between sessions
  is routine. (#21)
- Three scientific-accuracy bugs: imperial-mode quadrat area was
  stored unconverted, inflating every per-hectare metric by ~10.76×;
  Simpson's index was mislabeled; and AGB silently mixed two different
  biomass formulas depending on whether height was recorded. (#17)
- The Gemini API key wasn't persisted across reloads, and a GPS fix
  exactly at the equator (latitude `0`) was treated as "no signal" at
  7 call sites due to a truthiness check. (#16)
- Five bugs found in a full-codebase review: a cross-survey message
  leak in the AI chat, a multi-device sync gap in survey storage, a
  CSV-export quoting bug, a race condition in the analytics worker,
  and a silent failure path in the audio recorder's web fallback.
  Also fixed a missing UI element that had made the species-
  accumulation chart dead code since it was written. (#15)
- A race condition in the offline AI model loader that could trigger
  two concurrent multi-hundred-MB model downloads. (#13)
- Two data-corruption bugs in the AI chat: a malformed-forever chat
  history if a write was left unconfirmed, and a cross-survey response
  leak during a fast survey switch. (#12)
- Firebase now loads lazily; an unreachable CDN can no longer break
  the rest of the app. (#10)
- No visible keyboard-focus indicator outside form inputs, and
  `--text-muted` failing WCAG AA contrast in both themes. (#19)
- A stored/reflected XSS gap in the shared HTML-escaping utility
  (missing `"`/`'` escaping) and in the original AI chat
  implementation. (#11, #6)

### Changed
- Leaflet (~1MB) now loads only when the Map screen is opened, instead
  of unconditionally on every page load. (#22)
- Dashboard's Aspect & Slope tile split into two tiles matching the
  other dashboard cards; the AI Chat input no longer renders behind
  the bottom nav bar. (#18)

### Security
- `puppeteer` and `sharp` bumped to resolve `npm audit` findings.
  (`@capacitor/cli`'s own finding is a known, deliberately deferred
  exception — see below.) (#14)

### Internal
- `node_modules`, `.idea`, and the generated `www/` build output are
  no longer tracked in git. (#9, #6)
- e2e tests wired into CI; a long-standing `cap` CLI permission bug
  that had failed every CI build was fixed. (#11, #8)

## Known, deliberately deferred

- **`LICENSE`** is currently "all rights reserved." Blocks any
  open-source publication path until changed on purpose.
- **`@capacitor/cli`**'s `tar` dependency is the one remaining `npm
  audit` finding. Fixing it requires an Android Gradle Plugin + CI JDK
  upgrade, which risks the native Android build — left as a documented
  risk rather than rushed. See PR #14's description for the full
  investigation.
