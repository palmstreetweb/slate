# Architecture Decision Log

ADR-style log. Every non-trivial architectural choice gets an entry. Format:

```
## ADR-NNN — Title
Date: YYYY-MM-DD
Status: accepted | superseded | deferred
Context: why we needed to choose
Decision: what we chose
Alternatives: what else we considered
Consequences: trade-offs we're accepting
Revisit when: a concrete trigger
```

---

## ADR-001 — Package name and scope

Date: 2026-05-10
Status: accepted
Context: This library is internal Palm Street Web tooling, used across multiple client projects (805 Sealcoating, Wallace Plumbing, Wild Wash, PSW v2). It is not open-source. It needs to live in the private `@palmstreetweb` npm scope.
Decision: Publish as `@palmstreetweb/forms` with `publishConfig.access = "restricted"`. License: `UNLICENSED` (proprietary). _(Superseded by ADR-025 — package renamed to `@palmstreetweb/slate`.)_
Alternatives:

- Open-source as `psw-forms` on the public registry. Rejected — clients pay for bespoke work; the library encodes agency IP (theme system, UX patterns).
- Multi-package monorepo with `@palmstreetweb/forms-core`, `@palmstreetweb/forms-themes`, etc. Rejected for v1 — premature optimization for a one-package library.
  Consequences:
- Consumers need npm auth to the `@palmstreetweb` org.
- We can't expect community contributions; the agency owns all work.
  Revisit when: we ship a second package under the scope, or considering open-sourcing.

## ADR-002 — Bundler: tsup

Date: 2026-05-10
Status: accepted
Context: We need ESM + CJS + `.d.ts` emit with React JSX support. Tree-shaking matters because the engine targets <50kb gzipped (brief §2.9).
Decision: Use `tsup` for the library build. Use `vite` separately as the dev server for `examples/` and as the test runner via Vitest.
Alternatives:

- Vite library mode. Functional but heavier config for a pure library output; tsup is purpose-built for this and zero-config.
- Rollup directly. Too much boilerplate for our needs.
- esbuild only. Doesn't emit `.d.ts` cleanly without a wrapper.
  Consequences:
- Two configs (tsup for build, vite for dev/test). Slightly more files but each is small and serves a clear purpose.
- tsup's CSS handling is basic — we use `loader: { '.css': 'copy' }` and expect consumers to import `@palmstreetweb/slate/styles.css` explicitly.
  Revisit when: tsup falls behind on JSX/RSC support, or we need fine-grained Rollup plugin control.

## ADR-003 — localStorage key

Date: 2026-05-10
Status: accepted
Context: The PSW site itself uses `psw-theme` for its theme persistence (palmstreetweb.com). If our forms package writes to the same key while embedded on PSW's site, we collide.
Decision: Use `slate-forms-theme` as the localStorage key.
Alternatives:

- Share `psw-theme` with the host. Rejected — embedded forms shouldn't mutate the host's theme state.
- Scope per-form (`slate-forms-theme:<schema-id>`). Rejected — over-engineered; a user toggling once should persist across all forms they encounter on a site.
  Consequences:
- On first mount we read `document.documentElement.dataset.theme` (the host's current theme) as a fallback if our own key is unset — this gives the right initial state without us writing to the host's key.
  Revisit when: a consumer reports cross-form theme desync.

## ADR-004 — `data-theme` lives on the wrapper, not `<html>`

Date: 2026-05-10
Status: accepted
Context: The package is embedded in someone else's page. We can't assume we own `<html>`. The host page may already have its own theme system reading `<html data-theme>`.
Decision: Apply `data-theme="light|dark"` to the `[data-slate-forms]` wrapper element rendered by `<Form>`. Token CSS is scoped via `[data-slate-forms][data-theme="light"] { ... }`. We **read** `<html>.dataset.theme` on first mount for inheritance; we **never write** to it.
Alternatives:

- Write to `<html>` (PSW's own pattern). Rejected — host page collision.
- Shadow DOM. Rejected for v1 — complicates font loading and breaks tab order with the rest of the page.
  Consequences:
- Slightly heavier selectors (extra `[data-slate-forms]` prefix on every token override).
- Host pages can still influence us on first mount via their own `<html data-theme>`.
  Revisit when: a consumer needs to embed multiple `<Form>` instances on a single page with different themes (currently supported, but verify when it happens).

## ADR-005 — Conditional logic retention semantics

Date: 2026-05-10
Status: accepted
Context: A question with `visibleIf` may become hidden mid-flow after a prior answer changes. What should happen to its already-collected answer?
Decision: **Retain answers in internal state, exclude from `onSubmit` payload.** If the user toggles the prior answer back and the question becomes visible again, their previously-typed answer is still there. But the `onSubmit` `answers` object only contains values for questions whose `visibleIf` evaluates true at submit time.
Alternatives:

- Delete on hide. Rejected — frustrating UX if the user toggles back and forth.
- Always include in `onSubmit` regardless of visibility. Rejected — pollutes the payload with stale data from abandoned branches.
  Consequences:
- The engine maintains a distinction between "all answers" (internal) and "visible answers" (the `Answers` object passed to `onSubmit`).
- `SubmitMeta.questionsVisited` is the ordered list of question IDs actually shown — this is the consumer's audit trail for which branch was traversed.
  Revisit when: a consumer needs the full unfiltered state (e.g., for resume-from-URL — currently V2).

## ADR-006 — Phone validation via `libphonenumber-js`, lazy-imported

Date: 2026-05-10
Status: accepted
Context: Brief §2.9 mandates "zero runtime dependencies beyond React" but §5 requires E.164 normalization via `libphonenumber-js` for `phone` questions. Direct conflict.
Decision: Add `libphonenumber-js` as a runtime dependency, **lazy-imported only inside `src/components/questions/PhoneField.tsx`** via dynamic `import()`. Consumers who never use `phone` questions don't pay for it — tree-shaking + code-splitting keep the engine bundle clean.
Alternatives:

- Ship a homegrown regex validator. Rejected — phone-number normalization is an underestimated swamp; getting it wrong leaks bad data into CRMs.
- Make it a peer dependency. Rejected — consumers shouldn't have to know about our internals to install a quote form.
- Defer `phone` type to V2. Rejected — quote forms need phone numbers; that's table stakes.
  Consequences:
- Total dep count: 1 runtime dep.
- `PhoneField.tsx` does `const { parsePhoneNumber } = await import('libphonenumber-js')` inside its handler, so the ~16kb is only paid when a phone question renders.
- Bundle budget audit: engine still <50kb gzipped without `libphonenumber-js` because it's tree-shaken out of `import { Form } from '@palmstreetweb/slate'` when no schema contains a phone question.
  Revisit when: bundle audits show `libphonenumber-js` is being eagerly bundled, or a viable lightweight alternative emerges.

## ADR-007 — Version: `1.0.0-beta.1`

Date: 2026-05-10
Status: accepted
Context: Golden-prompt instructions said `1.0.0-beta.0`, but brief §13 and §16 say `1.0.0-beta.1`. Picking one.
Decision: Ship as `1.0.0-beta.1`. The brief is canonical.
Alternatives: `1.0.0-beta.0` (golden prompt). Rejected — the brief was written first and reviewed twice; the golden prompt typo lost.
Consequences: First publish is `1.0.0-beta.1`. Subsequent betas increment from there. Promote to `1.0.0` after dogfooding on Wild Wash per brief §16.
Revisit when: betas wrap and we promote to `1.0.0`.

## ADR-008 — Single vite config drives both dev server and tests

Date: 2026-05-10
Status: accepted
Context: We need a dev server for `examples/` (`npm run dev`) and a Vitest config with React + jsdom. Vite is the common base for both.
Decision: Keep them separate (`vite.config.ts` for the dev server with `root: 'examples'`; `vitest.config.ts` for tests). Both share the `@/*` alias for parity.
Alternatives:

- Single config with `test:` block. Rejected — `root: 'examples'` confuses Vitest's path resolution.
  Consequences: Two small configs. Each is ~15 lines.
  Revisit when: dual-maintenance burden becomes annoying (unlikely at this size).

## ADR-009 — Swiss display font: Inter (Akzidenz-Grotesk substitute)

Date: 2026-05-10
Status: accepted
Context: The Swiss theme aspires to swissted.com fidelity. Mike Joyce's actual Swissted typeface is **Berthold Akzidenz-Grotesk** (1898), a paid Berthold license (~$400+ for a couple of weights, no Google Fonts mirror, no SIL/OFL alternative with matching metrics). The brief originally specified `Archivo Black` for display + `Archivo` for body — both free Google Fonts, but with tighter tracking and more compressed letterforms than authentic Akzidenz, particularly noticeable in lowercase `a` / `g` / `e`.
Decision: Swap to **Inter** (variable font, `opsz` axis 14–32) for both display and body in the Swiss theme. Use weight `900` for titles, `500` for body. Keep `--slate-title-tracking` at `-0.035em` (loosened slightly from `-0.04em` because Inter has more open counters than Archivo Black and the tighter setting starts to crowd at large sizes). Editorial theme is unchanged (Fraunces stays).
Alternatives:

- Keep `Archivo Black`. Rejected — closer to a heavy display sans than to Akzidenz; Caleb flagged the gap.
- **Söhne** by Klim Type Foundry. Rejected for v1 — the de-facto paid Akzidenz substitute, but it's a paid license and we don't want a license-management problem inside an internal package.
- **Inter Tight**. Considered — slightly tighter spacing, closer to Akzidenz Bold Condensed. Rejected because the standard Inter `opsz` axis already gives us display-grade letterforms at large sizes without needing a second family.
- **Public Sans** (US Web Design System). Decent grotesque, but less actively maintained and a step further from Akzidenz than Inter.
- License real **Berthold Akzidenz-Grotesk Pro**. Deferred — when we have a budget line for type licensing, swap inline. Self-host as a woff2 inside the package's `dist/` and gate on `defaultCountry` of the consumer's Berthold license.
  Consequences:
- Swiss theme is now noticeably closer to swissted.com aesthetic, particularly the lowercase letterforms.
- One fewer Google Font family loaded (Inter replaces both Archivo + Archivo Black).
- The `--slate-font-display` and `--slate-font-body` tokens become identical (both `'Inter', system-ui, sans-serif`). That's intentional — Inter handles both roles via the variable axis.
- Ships with `system-ui` as fallback so the form renders sanely before the webfont loads.
  Revisit when: budget allows the Berthold license; or when a closer free alternative emerges (the Klim folks have hinted at OSS work).

## ADR-010 — Date question via segmented native inputs, no picker dependency

Date: 2026-06-12
Status: accepted
Context: The Typeform-parity roadmap (Phase 2) adds a `date` question type, which the brief's §14 had deferred. Date pickers are the classic bundle-budget trap — popular React date libraries are 30–100kb+ and bring their own styling systems, which fights the wrapper-scoped token CSS.
Decision: Implement `date` as three segmented native text inputs (month / day / year, order controlled by a `format: 'MM/DD/YYYY' | 'DD/MM/YYYY'` schema field, US-first default). Auto-advance focus between segments as each fills. Store the answer as an ISO `YYYY-MM-DD` string. Calendar validity (leap years, days-per-month) is checked by a small pure helper (`isValidIsoDate` in `src/logic/validation.ts`); optional `min`/`max` bounds compare ISO strings lexicographically.
Alternatives:

- `<input type="date">`. Rejected — native picker UI is unstylable and visually clashes with both themes; placeholder behavior differs wildly across browsers.
- react-day-picker / similar. Rejected — bundle budget (brief §2.9) and theming friction. Typing a date is also faster than a calendar for known dates (birthdays, etc.), which is the dominant intake-form case.
  Consequences:
- No month-grid calendar UI. If a consumer ever needs visual date _browsing_ (e.g. appointment booking), that's a separate question type with its own ADR.
- ISO string storage keeps `Answers` within the existing `string | string[] | number` value union — no type-system ripple.
  Revisit when: a consumer needs date ranges, times, or calendar-style availability picking.

## ADR-011 — Phase 2 question types extend the brief's §5 catalog

Date: 2026-06-12
Status: accepted
Context: Typeform-parity roadmap Phase 2 adds `url`, `date`, `dropdown`, `yes_no`, `legal`, and `nps` to the question-type union — beyond the brief's frozen 11-type catalog. The brief stays unmodified; this ADR records the API extension.
Decision: Add the six types following the AGENTS.md "How to add a question type" recipe. Stored values stay within the existing answers value union: `url`/`date`/`dropdown` → `string`, `yes_no` → `'yes' | 'no'`, `legal` → `'accept' | 'decline'`, `nps` → `number`. `dropdown`, `yes_no`, and `legal` default to `required: true` (same rationale as `single_choice` — clicking is cheap and a skippable consent question is meaningless). `nps` is a fixed 0–10 with standard anchor labels rather than a `scale` preset, so analytics consumers can discriminate on the type.
Alternatives:

- Model `yes_no`/`legal` as `single_choice` presets. Rejected — distinct types let the renderer give them dedicated keyboard shortcuts (Y/N) and let scoring/branching treat consent specially later.
- Store `yes_no` as boolean. Rejected — would widen the answers value union and ripple through `AnswersOf` inference and consumers' switch statements.
  Consequences: The public `Question` union, validators, renderer switch, keyboard map, README, and studio all grew together; tests cover each new type.
  Revisit when: V1.1 theme-registry work lands (custom themes may want type-specific decoration hooks).

## ADR-012 — file_upload: host-controlled storage via `onFileUpload`

Date: 2026-06-12
Status: accepted
Context: Phase 3 of the Typeform-parity roadmap adds `file_upload`. The library is a renderer with no backend, so it cannot own storage. The brief's §14 deferred this pending a storage-strategy decision.
Decision: Two-mode answer shape. `<Form>` gains an optional `onFileUpload?: (file: File, questionId: string) => Promise<string>` prop. When provided, the field hands the file off at selection time and stores the resolved string (URL, S3 key, whatever the host returns) as the answer. When omitted, the raw `File` object is stored and delivered in the `onSubmit` payload, and the host deals with it there. `LooseAnswers` widens to include `File` in its value union. Client-side guards: native `accept` attribute + `maxSizeMb` size check at selection.
Alternatives:

- Always require `onFileUpload`. Rejected — simple hosts (e.g. posting FormData to their own endpoint) shouldn't need to implement an upload round-trip before submit.
- Store data-URLs. Rejected — multi-MB base64 strings in state, in autosave payloads, and in `onSubmit` JSON is a footgun.
- Presigned-URL protocol baked into the library. Rejected — couples the renderer to a backend contract; `onFileUpload` lets hosts implement exactly that in ~5 lines if they want it.
  Consequences:
- The answers value union is no longer JSON-safe when a raw `File` is present; hosts that serialize answers must either provide `onFileUpload` or handle `File` themselves. Documented in the README.
- Phase 5 autosave must skip `File` values (can't be persisted to localStorage).
  Revisit when: a consumer needs multi-file answers or upload progress UI.

## ADR-013 — Phase 3 answer shapes: picture_choice, ranking, matrix

Date: 2026-06-12
Status: accepted
Context: The remaining "hard" Typeform/Google-Forms types need answer-shape decisions beyond the original `string | string[] | number` union.
Decision:

- `picture_choice` — single mode stores the option `value` string (required-by-default + auto-advance like `single_choice`); `multiple: true` stores `string[]` with `min`/`max` bounds like `multi_choice`. Options are `PictureOption = Option & { src, alt? }`.
- `ranking` — stores the **full ordered array** of option values on OK. No partial ranks; the validator rejects non-permutations. Reordering is via keyboard-accessible up/down buttons plus HTML5 drag for mouse users (no drag-drop dependency, per the bundle budget).
- `matrix` — stores `Record<rowValue, columnValue | columnValue[]>` (`MatrixAnswer`), the `| columnValue[]` arm for `multiple: true` checkbox grids. The answers value union widens accordingly. Desktop renders a CSS-grid table; ≤560px stacks each row with the column label inside the cell.
  Alternatives:
- Matrix as flattened `"row:col"` string arrays. Rejected — pushes parsing onto every consumer.
- Matrix as auto-generated child questions (one per row). Rejected — pollutes `questionsVisited`, progress counts, and Slate outline.
- Ranking via a dnd library (dnd-kit ~12kb). Rejected for now — buttons + native DnD cover it dep-free.
  Consequences: `LooseAnswers` values are now `string | string[] | number | File | MatrixAnswer | undefined`. `evaluate()` already treats unknown shapes safely (objects are only matched by `is_empty`/`is_not_empty`).
  Revisit when: conditional logic needs to address individual matrix rows (would need `field: 'id.row'` path syntax — new ADR).

## ADR-014 — Answer piping via `{{field:id}}` template syntax

Date: 2026-06-12
Status: accepted
Context: The brief's `DynamicTitle` (function-style personalization) requires writing schemas in code. Typeform-style "recall" needs a serializable syntax Slate can edit and store as JSON.
Decision: A pure resolver in `src/logic/piping.ts` replaces `{{field:questionId}}` with the formatted answer and `{{score}}` with the running score total. Resolution happens once, in `QuestionRenderer`, over a question's `title`, `subtitle`, and `body` — function-style `DynamicTitle` keeps working (functions run first, their output is then piped). Unknown or unanswered fields resolve to `''`. Formatting: arrays join with ", ", `File` → its name, matrix → "row: col" pairs.
Alternatives:

- Resolving in each field component. Rejected — 18 call sites, and double-resolution risks injecting templates from user-typed answers.
- `{{id}}` without the `field:` prefix. Rejected — leaves no namespace for future tokens (`{{score}}` already collides; `{{var:x}}` may come later).
  Consequences: Strings flow through one resolver; Slate can offer piping pickers later without engine changes.
  Revisit when: variables (`{{var:x}}`) or per-token formatting (`{{field:date|long}}`) are needed.

## ADR-015 — Logic jumps: `logic: [{ if, goTo }]` evaluated on advance

Date: 2026-06-12
Status: accepted; keeping skipped answers in the submit payload is superseded by ADR-070 part A §4 (proposed 2026-10-04)
Context: `visibleIf` covers show/hide but cannot express "skip ahead to Q7 if they answered No" without inverting conditions on every in-between question.
Decision: Answer-bearing questions (and statements) accept `logic?: LogicRule[]`. Rules are evaluated in `useFormState`'s `go_next` against the answer state at the moment the user advances _from_ the carrying question. First match wins; navigation goes to the target's index in the visible list. No match, hidden target, or dangling id → normal step+1 (forgiving, not erroring). The jump origin is pushed onto history, so Back returns to it. Backward jumps are allowed (direction animates backward).
Retention semantics vs. ADR-005: jumps change _navigation only_ — they do not hide the skipped-over questions. Answers to skipped questions are retained in state and still included in the submit payload if their `visibleIf` passes. Hosts that need skipped-question exclusion should pair jumps with `visibleIf` (Slate logic editor makes both visible side by side).
Alternatives:

- Auto-excluding skipped-over answers from submit. Rejected — "skipped" becomes path-dependent (what if the user goes Back and takes the other branch?), while ADR-005's visibility rule is a pure function of answers.
- A schema-level edges graph (Typeform's internal model). Rejected — per-question rules keep the flat-array schema and are exactly what the Inspector can edit.
  Consequences: `questionsVisited` reflects the actual path. Progress can jump non-linearly (accepted; it tracks position, not path length).
  Revisit when: loops become a real authoring hazard — a slate-side cycle detector would land in schema validation (Phase 6).

## ADR-016 — Scoring via option-level `score` + multiple endings

Date: 2026-06-12
Status: accepted
Context: Quiz/qualification forms need a score accumulated from answers, endings that differ by outcome, and a redirect for qualified leads.
Decision:

- `Option.score?: number` on choice options (single_choice, multi_choice, dropdown, picture_choice). `computeScore()` in `src/logic/scoring.ts` sums the scores of selected options; unscored options count 0.
- The total is exposed in `SubmitMeta.score` and in piping as `{{score}}`.
- Multiple endings: `thanks` screens gain `visibleIf`; several may coexist and the first visible one is shown when the user reaches the end (or is jumped there). `thanks` also gains `redirectUrl?: string`, navigated to only after `onSubmit` resolves successfully.
  Alternatives:
- A `variables` map with per-question add/subtract operations (full Typeform model). Rejected for now — one accumulator covers scoring quizzes; a variables engine is a much bigger surface.
- Redirect immediately on reaching thanks. Rejected — a failed submit would strand the response while the user is already gone.
  Consequences: `window.location.assign` is the one place the library touches navigation — it's host-sanctioned via the schema, not ambient behavior. SubmitMeta grows a required `score` field (0 when nothing is scored).
  Revisit when: per-question variables or score _ranges_ selecting endings (sugar over `visibleIf` gt/lte) are requested.

## ADR-017 — Save-and-resume under `slate-forms-resume:<formId>`

Date: 2026-06-12
Status: accepted
Context: Long conversational forms lose respondents to accidental tab closes. Typeform persists partial progress; we need the same without a backend.
Decision: Opt-in via the `<Form resume>` prop, which requires a new optional `schema.id` (the namespace). Snapshots (`answers` + `step` + `visitedIds` + `savedAt`) are written to `localStorage` on every change under the key `slate-forms-resume:<schema.id>` — a new user-visible storage name, prefix-consistent with `slate-forms-theme`. On remount with a saved session, a banner offers Resume (hydrates the state machine) or Start over (deletes the save). The save is cleared on successful submit. `File` answers are stripped before serialization (un-serializable); the question is simply unanswered after resume.
Alternatives:

- Always-on autosave. Rejected — writing respondent PII to localStorage without the host opting in is a privacy decision the host must make.
- Silent auto-restore without a prompt. Rejected — shared devices; an explicit prompt is the Typeform behavior too.
- `sessionStorage`. Rejected — doesn't survive the accidental-close case, which is the whole point.
  Consequences: Hosts embedding multiple forms must give each a distinct `schema.id`. The resume prompt is wrapper-scoped UI (no document-level dialogs). Phase 5 also adds the `review` chrome screen (no answer stored, listed in no payload) and `onPartialChange(answers, meta)` for abandonment capture — both pure additions to the public API.
  Revisit when: resume-from-URL-token (cross-device) gets scheduled; that needs signing and stays deferred.
  Addendum (QA pass 2026-10-04, GAP-05): `<Form resume="tab">` keeps the same snapshot in `sessionStorage` instead: it survives a reload, back / forward and a phone discarding the tab (the camera app on Android), and never reaches a later visit in a new tab or another device. (Corrected by the review fixes of 2026-10-05, SEC-2: it does go with the tab when the browser copies it — a duplicated tab, a closed tab reopened, a restored session — so on a shared device it is offered back only within 30 minutes of the last answer, with Start over beside Resume, and cleared by a successful submit.) The public fill page and portable links pass it (with the form id as `schema.id`); the banner and its Start over are unchanged, and a successful submit clears it. `resume` (true) is unchanged. It is also what lets a question whose on-demand part failed to download recover: browsers refuse a module that failed once without asking the network again, so that part's "Try again" reloads the page, and the answers come back. localStorage persistence on the public pages stays off until Caleb decides.

## ADR-018 — The studio is a supported dev-tool surface

Date: 2026-06-12
Status: accepted
Context: Brief §14 declared "Visual form builder UI" out of V1 scope ("agency writes schemas in code; clients never edit forms directly"). The `examples/_admin` studio has nevertheless grown into a real builder — outline with drag-and-drop reordering, duplication and bulk delete, a three-pane editor with logic/jump/score editing, live preview with save-and-resume, submissions with CSV export and per-question summaries. Pretending it's "just an example" no longer matches reality.
Decision: The studio is formally a **supported internal dev tool**: agency-facing, dev-server-only (`npm run dev`), localStorage-backed. It is _not_ part of the published package (nothing under `examples/` ships in `dist/`), not client-facing, and carries no multi-tenant/auth/backend ambitions — those remain deferred per §14. Engine rule going forward (already roadmap policy): every schema feature must be editable in Slate Inspector, or it isn't done.
Decision (supporting): schema sanity checking lives in the _engine_ as a pure, exported `checkSchema(questions): SchemaIssue[]` (`src/logic/schemaCheck.ts`) — duplicate ids, dangling `visibleIf`/jump-condition references, dangling/self jump targets. The studio surfaces issues in an editor banner; hosts and CI can call it directly. The runtime engine stays forgiving (dangling refs fall through) per ADR-015.
Alternatives:

- Keep the builder unofficial. Rejected — it already contradicts the brief in practice; an ADR is the honest paper trail.
- Promote it into the published package. Rejected — bundle budget and scope; the engine is the product, Slate is tooling.
  Consequences: Slate code is held to repo conventions (TS, tokens, tests where practical) but not to the engine's bundle budget. Brief §14 stays frozen; this ADR is the documented exception.
  Revisit when: someone wants to deploy Slate for non-developers — that's the "client-facing admin dashboard" line item, still deferred.

---

## ADR-019 — `classic` theme (old-Typeform feel) is the new default

Date: 2026-06-13
Status: accepted
Context: The shipped themes (`editorial` serif/cream, `swiss` 900-weight lowercase poster) are both heavily branded. The product direction is the calm, full-screen, conversational feel of early Typeform: one question mid-viewport, neutral medium-weight sans, soft rounded controls, a friendly blue accent, generous whitespace, no decoration. Neither existing theme expresses that.
Decision: Add a third built-in theme, `classic` (`src/themes/classic.ts` + mirrored in `tokens.css`), and make it the **default** for new forms created in the studio. It uses Inter at weight 500, normal case, a comfortable reading title size (`clamp(1.6rem, 3.6vw, 2.4rem)`), 8px radius, a `#2C6EF2`→`#5B9BFF` blue accent, and `decoration: 'none'`. Inter is already loaded (used by Swiss), so no new font dependency. `editorial` and `swiss` are unchanged and remain selectable. `ThemeName` becomes `'classic' | 'editorial' | 'swiss'`.
Alternatives:

- Restyle `editorial`/`swiss` toward the classic look. Rejected — destroys two distinct, working aesthetics and isn't reversible; the theme registry exists precisely so new looks are additive.
- Add a new bespoke font (Apercu/Söhne-like). Rejected — adds a font dependency and load cost for marginal gain over Inter; "clean" argues for the system-adjacent stack already in the bundle.
  Consequences: Existing forms keep whatever theme they saved. The studio theme dropdown lists Classic first. Future chrome/motion refinements (Enter affordance, choice pills, slide transitions) that lean further into the classic feel are theme-agnostic and tracked separately.
  Revisit when: we want classic-only chrome that would conflict with editorial/swiss — that would argue for per-theme component variants rather than shared CSS.

---

## ADR-020 — Theme toggle scaled ~15% via a wrapper, port left verbatim

Date: 2026-06-14
Status: accepted
Context: The theme toggle felt slightly too large in the form chrome. `src/styles/toggle.css` is a verbatim 1:1 port of palmstreetweb.com (brief §8.2) and is a protected file — per AGENTS.md/CLAUDE.md, any tweak requires an ADR. The toggle is built from interlocking pixel values (track 68×36, thumb 26, translateX(32px), icon offsets) and uses `transform` itself for the `:active` press and the morph animation, so editing those px values — or putting a `transform: scale()` directly on `.theme-toggle` — is error-prone and collides with its existing transforms.
Decision: Wrap the toggle button in a `.slate-toggle-scale` span and apply `transform: scale(0.85)` (≈15% smaller, `transform-origin: right center`) in `base.css`. `toggle.css` is unchanged — it remains a faithful port; the size adjustment is a composable, fully reversible outer transform. The design, proportions, colors, and morph animation are identical, just rendered smaller.
Alternatives:

- Edit the px values in `toggle.css`. Rejected — mutates the protected verbatim port and risks desyncing the interlocking dimensions/animation.
- `transform: scale()` directly on `.theme-toggle`. Rejected — conflicts with the toggle's own `:active` `scale(0.97)` and morph transforms (specificity/override fights).
  Consequences: The toggle no longer matches palmstreetweb.com at exactly 1:1 size (it's intentionally ~15% smaller in this product). The hit target shrinks proportionally (~58×31), still acceptable for a secondary control. If we later want pixel parity again, delete the wrapper rule.
  Revisit when: PSW ships a new canonical toggle, or we want a configurable toggle size.

---

## ADR-021 — Five more themes + a generalized per-step decoration system

Date: 2026-06-14
Status: accepted
Context: The Swiss theme's per-step geometric backdrops (a different composition each question) were well-liked, but that behavior was hard-wired to one theme. We wanted more built-in aesthetic range and to make the "backdrop changes per page" idea reusable by any theme.
Decision: (1) Generalize decoration. `Theme.decoration` becomes `'none' | 'grain' | 'shapes' | 'aurora' | 'grid'`. All except `grain` are per-step — `Form.tsx` passes `state.step` to the decoration component, which indexes into a scene array (same model as `SwissDecoration`). Two new components: `AuroraDecoration` (soft blurred gradient blobs, reads `--slate-deco-1/2/3`) and `GridDecoration` (technical line grid with a per-step accent cell, reads `--slate-deco-line` + `--slate-accent`). Decoration tokens stay CSS-only in `tokens.css` (not on the `Theme` TS shape), matching how Swiss already declared `--slate-deco-*`. (2) Add five themes: `midnight` (indigo/aurora), `sunset` (warm/aurora), `terminal` (monospace phosphor/grid), `forest` (sage/grain), `mono` (brutalist B&W, reuses `shapes` with a grayscale deco palette). `ThemeName` is now the 8-key union; `classic` remains the default.
Alternatives:

- A fully generative scene engine (procedural per-step art). Rejected for now — curated scene arrays are more predictable and on-brand; can revisit.
- Bespoke per-step SVG sets for every new theme. Rejected — expensive; reusing `aurora`/`grid`/`shapes`/`grain` across themes (parametrized by tokens) gives variety cheaply.
- New runtime font dependencies for distinct themes. Rejected — all themes reuse already-loaded Inter / Fraunces / JetBrains Mono to stay within the loading/bundle budget.
  Consequences: `tokens.css` grew (mirrors for 5 themes + their deco tokens). The studio theme dropdown lists all eight. No engine logic changed beyond the decoration switch. Adding future themes still follows the documented 4-step recipe in AGENTS.md.
  Revisit when: we want user-defined/custom themes at runtime (tokens already support inline-property injection via utils/tokens.ts) or a procedural decoration generator.

---

## ADR-022 — Narrative decorations + four creative themes

Date: 2026-06-14
Status: accepted
Context: ADR-021's per-step decorations reshuffle a curated scene each step, but the step index was only ever used to pick a _different_ scene — never to build one _up_. The more compelling use of progress is narrative: a backdrop that accumulates as the respondent advances, so completing the form completes a picture. We also wanted bolder aesthetics than the (intentionally safe) ADR-021 set.
Decision: Extend `Theme.decoration` with four values — `'riso' | 'memphis' | 'constellation' | 'growth'` — and add four themes. Two are **narrative/cumulative** (they read `step` to render the artwork _so far_, not a scene chosen by `step`): `constellation` (theme key `constellation`, `ConstellationDecoration` — lights one star + its connector per step over a fixed wandering path, completing a star map) and `bloom` (`growth` decoration, `GrowthDecoration` — a vine climbs one node per step, leafing as it goes and flowering on the final steps). Two are **recomposing/aesthetic** like ADR-021: `riso` (`RisoDecoration` — two halftone-dot ink blobs, offset for print mis-registration, overprinting via `mix-blend-mode` driven by a new `--slate-deco-blend` token that is `multiply` in light / `screen` in dark) and `memphis` (`MemphisDecoration` — scattered 80s squiggles, zigzags, arcs, triangles, dot grids). `ThemeName` is now a 12-key union; `classic` is still default. Per-theme `.slate-decoration` opacity caps live in `base.css` so the busier backdrops (riso/memphis especially) stay behind content.
Alternatives:

- Make every decoration narrative. Rejected — recomposing scenes still suit calm/ambient themes; narrative is a deliberate, occasional flourish.
- Real halftone via an SVG filter (feImage/feTile gradients). Rejected — a `<pattern>` of dots clipped to blobs is far cheaper and reads the same at backdrop opacity.
- New fonts for riso/memphis (a chunky display face). Rejected — heavy `Inter` (700–800) carries the print/playful weight without a new font dependency, per the AGENTS.md bundle budget.
  Consequences: `tokens.css` and Slate dropdown grew to 12 themes. `riso` introduces the first blend-mode-driven decoration (new `--slate-deco-blend` token). Narrative decorations assume `step` increases monotonically toward completion (it does — welcome=0 … thanks=last); a future non-linear/branch-heavy flow would still render correctly but the "story" reads best linearly.
  Revisit when: we add a procedural/generative decoration engine, or want narrative decorations whose length auto-fits the question count (today the constellation/vine paths are fixed-length and simply cap out on long forms).

---

## ADR-023 — Opt-in sound effects on forward navigation

Date: 2026-06-14
Status: accepted
Context: We wanted an optional audio confirmation as respondents move page-to-page (and a small flourish on completion), in the spirit of conversational forms. The brief is silent on audio, so per CLAUDE.md this needs an ADR. Two costs to avoid: a runtime dependency / bundled audio assets (engine budget is <50kb gz, AGENTS.md §2.9), and any host-page side effects (wrapper-scoped rule).
Decision: Add `schema.sound?: FormSound | boolean` (default off → silent) to the public `Schema` type. `FormSound` is `'off'` or one of **ten built-in preset ids** (`pixie-mallet`, `soft-chime`, `glass-tap`, `wood-block`, `bubble-pop`, `coin-pickup`, `page-flip`, `type-ding`, `marimba`, `laser-blip`). Legacy `sound: true` normalizes to `'pixie-mallet'`. When set to a preset, `<Form>` plays that cue on **discrete respondent interactions** — choice toggles (matrix, multi-select, picture multi), auto-advance selects (single choice, yes/no, scale, NPS), OK/Enter advances (text fields, welcome CTA, etc.) — not on passive step changes or back navigation. All presets are **synthesized with the Web Audio API** — the generic engine lives in `src/utils/pixieMallet.ts` (Pixie Mallet's tuned recipe stays there, untouched); the registry + nine additional recipes live in `src/utils/formSounds.ts`. No asset files, no deps. Volume (0–1) is the only runtime knob (`playFormSound(id, 0.6)`). The studio exposes a **Step sound** dropdown in Settings (`FORM_SOUND_OPTIONS`).
Alternatives:

- Bundle/CDN-fetch mp3/wav cues. Rejected — assets + fetch for tiny effects; synthesis is free and self-contained.
- A richer object (`{ id, volume }`). Rejected for v1 — the dropdown + fixed volume covers the ask; the field can widen later without breaking callers.
- Gate on `prefers-reduced-motion`. Rejected — motion ≠ sound; feature is opt-in and off by default.
  Consequences: Additive public API (`FormSound`, `FormSoundId` exported from the type barrel). `sound: true` still works (maps to Pixie Mallet). Tests cover registry length, normalization, and off/no-op behavior.
  Revisit when: we want distinct per-question-type cues, a respondent-facing mute control, custom user-uploaded sounds, or volume in the schema.

---

## ADR-024 — Accent-fill foreground token (`--slate-on-accent`)

Date: 2026-06-14
Status: accepted
Context: Mono dark sets `--slate-accent` to white (same as `--slate-text`). OK buttons used hardcoded `color: #fff` on `background: var(--slate-accent)`, producing invisible labels. The bug can recur on any future theme where accent is light or equals text unless the rule is structural.
Decision: (1) Add `--slate-on-accent: var(--slate-bg)` on every `[data-slate-forms]` wrapper (built-in tokens.css + runtime custom themes inherit it automatically when `--slate-bg` is set). (2) **Fill rule:** any control surface filled with `--slate-accent` uses `color: var(--slate-on-accent)`; any surface filled with `--slate-text` uses `color: var(--slate-bg)`. Never `#fff`, never `--slate-text` on accent fills. (3) CI test `tests/themeContrast.test.ts` asserts every built-in theme/mode pair meets ≥3:1 contrast between `bg` and `accent` (WCAG large UI text). (4) CSS discipline test bans `color: #fff` in `questions.css`.
Alternatives:

- Per-theme `onAccent` color in the Theme TS shape. Rejected — duplicates `bg`; the page background is always the opposite pole from the accent fill in our palette design.
- Keep `#fff` and special-case mono. Rejected — whack-a-mole; the next light-accent theme would break the same way.
  Consequences: All accent-filled controls (OK, scale, dropdown selection, matrix dot, badges, resume primary) migrated to `--slate-on-accent`. New themes must keep `accent`/`bg` contrast ≥3:1 in both modes; the test catches regressions at `npm run test`.
  Revisit when: we need non-inverted accent buttons (e.g. outlined/ghost variants) — those should omit the accent fill entirely rather than picking a third foreground token.

---

## ADR-025 — Product rename: Forms/Studio/psw → Slate

Date: 2026-06-14
Status: accepted
Context: The internal form engine and its dev-tool shell were named piecemeal (`@palmstreetweb/forms`, Studio, `psw-*` tokens). The product direction is a single brand — **Slate** — while keeping the `@palmstreetweb` npm org and GitHub org unchanged.
Decision: (1) Rename the npm package to `@palmstreetweb/slate`. (2) Rebrand the dev-tool display name Studio → Slate. (3) Rename all product tokens: `data-psw-forms` → `data-slate-forms`, `.psw-*` → `.slate-*`, `--psw-*` → `--slate-*`, admin `studio-*` → `slate-*`, `data-theme-name='studio'` → `'slate'`. (4) localStorage: `psw-forms-theme` → `slate-forms-theme`, `psw-forms-resume:*` → `slate-forms-resume:*`, `psw-studio-theme` → `slate-theme`, `psw-studio-forms` → `slate-forms`, `psw-studio-submissions` → `slate-submissions`. (5) One-time migration shim in `src/utils/migrateLocalStorage.ts` (copy legacy → new on load; leave legacy keys until ~2026-07-15). (6) **Do not rename** the PSW site key `psw-theme`, generic `/forms/` route paths, or the noun "forms" in UI copy.
Alternatives:

- Rename org scope to `@slate/*`. Rejected — org stays `@palmstreetweb`.
- Drop the `slate-` prefix entirely. Rejected — embed collision armor on client sites.
- Breaking migration without shim. Rejected — in-progress respondent sessions would lose resume data.
  Consequences: Major breaking change for any consumer importing `@palmstreetweb/forms` or targeting `[data-psw-forms]` / `.psw-*` in host CSS. External projects must update independently (builder app, client embeds). Repo folder + GitHub remote rename are human-driven (Phase 3).
  Revisit when: remove the localStorage migration shim after ~2026-07-15.

---

## ADR-026 — GitHub repository rename: `palm-street-web-forms` → `slate`

Date: 2026-06-14
Status: accepted
Context: ADR-025 renamed the npm package and product tokens to Slate but left the GitHub repo at the legacy name `palmstreetweb/palm-street-web-forms`. The repo name, local clone folder, and package name should align so contributors, CI, and `gh` workflows resolve to one canonical slug.
Decision: Rename the GitHub repository to `palmstreetweb/slate`. GitHub's rename flow preserves history and redirects the old URL. Update the local `origin` remote to `https://github.com/palmstreetweb/slate.git` (fetch + push). Add a `repository` field to `package.json` pointing at the new URL. No other code or publish changes — this is repo metadata only.
Alternatives:

- Keep `palm-street-web-forms` on GitHub. Rejected — perpetual mismatch with `@palmstreetweb/slate` and the Slate brand.
- Create a new repo and migrate issues/PRs manually. Rejected — GitHub rename is zero-downtime and keeps stars, issues, and branch protection.
  Consequences:
- Clones with a stale remote URL still work via GitHub redirects, but contributors should run `git remote set-url origin https://github.com/palmstreetweb/slate.git` (or re-clone) so push/fetch targets the canonical URL.
- Any hard-coded links to `github.com/palmstreetweb/palm-street-web-forms` in external docs or bookmarks should be updated; GitHub redirects are not guaranteed forever.
- `package.json` `repository` metadata now points at `palmstreetweb/slate` for npm and tooling.
  Revisit when: we publish to npm and confirm the registry links resolve correctly.

---

## ADR-027 — Standalone brand page (`brand/`)

Date: 2026-06-14
Status: accepted
Context: Slate has a visual identity (Field mark, wordmark, palette, usage rules) that internal teams and partners need outside the form engine and dev examples app. That content should be easy to share as a single URL without coupling it to the npm library build or the Vite examples shell.
Decision: (1) Add a top-level `brand/` directory containing a self-contained static site (`index.html`, `favicon.svg`, no build step, no `package.json`). (2) Do not wire `brand/` into `tsup`, Vite, Vitest, or the pnpm workspace — the library and examples builds remain unchanged. (3) Deploy `brand/` as a **separate Vercel project** with Root Directory = `brand`, framework = Other (static). Production URL: [slateforms.vercel.app](https://slateforms.vercel.app). (4) Document deploy settings in `brand/README.md` and link from the root README.
Alternatives:

- Serve the brand page from the examples Vite app. Rejected — couples brand collateral to the dev server and library-adjacent routing.
- Publish as a path on palmstreetweb.com. Rejected for now — dedicated Vercel static deploy is faster to ship and keeps PSW site deploys independent.
- Add a build step (Tailwind, bundler) inside `brand/`. Rejected — the page is already self-contained HTML/CSS/inline SVG; zero build keeps Vercel config trivial.
  Consequences: `brand/` is source-only in this repo; Vercel project setup is manual (Root Directory + static framework). Favicon and page assets live beside `index.html`. Prettier may touch HTML on `npm run format`; that does not affect `npm run build`.
  Revisit when: we want downloadable SVG exports, versioned brand PDFs, or auth-gated partner access.

## ADR-026 — Client-side image optimize pipeline + `heic2any` for uploads

Date: 2026-06-15
Status: accepted (HEIC decoder path updated by ADR-033)
Context: 805 Sealcoating already ships a browser-side upload prep stack (MIME inference, HEIC→JPEG, canvas downscale/recompress) before Supabase Storage. Slate's `file_upload` type (ADR-012) left optimization to hosts; slateforms admin had no `onFileUpload`, so files never persisted.
Decision: Port the 805 prep pipeline into `src/utils/` (`imageFileTypes`, `heicToJpeg`, `prepareImageForStorage`, `prepareFileForUpload`) and expose `createFileUploadHandler({ upload })` so hosts run optimize-then-upload in one callback. Images use the same profile as 805 (1920px edge, ~450KB JPEG cap, 32MB input cap); non-images pass through with size limits only. Add runtime dep `heic2any`, lazy-imported only when a HEIC/HEIF file is picked. Slate admin (`examples/_admin`) stores prepared blobs in IndexedDB and answers as `slate-file://{uuid}` refs until `VITE_UPLOAD_URL` is configured for remote POST.
Alternatives:

- Bake Supabase upload into the library. Rejected — same as ADR-012; storage stays host-specific.
- Skip optimization in the library. Rejected — duplicates 805 logic in every consumer and slateforms would keep losing files on submit.
  Consequences: `heic2any` counts toward bundle budget but loads on demand. `<Form>` gains optional `resolveFileUploadMeta` for display of opaque refs. Backup/export of submissions includes refs only — blob sidecar in IndexedDB is not in JSON backups yet.
  Revisit when: backup format should embed files, or upload progress UI is needed beyond the field's uploading state.

Revisit when: backup format should embed files, or upload progress UI is needed beyond the field's uploading state.

## ADR-028 — Production Slate admin: Supabase persistence + PSW auth

Date: 2026-06-15
Status: superseded by ADR-029
Context: ADR-018 scoped Slate as a localStorage-backed internal dev tool with no backend. The studio is now deployed at slateforms.vercel.app and needs real persistence: PSW team auth, centralized submissions from public fill links, file storage, and email alerts. The form engine package (`src/`) stays host-agnostic per the brief.
Decision: (1) Add Supabase (Postgres + Auth + Storage + Edge Functions) as the production backend for `examples/_admin` only — not a runtime dep of `@palmstreetweb/slate`. (2) Auth-gate the admin SPA: only `@palmstreetweb.com` (or allowlisted) emails via Supabase Auth magic link / OAuth. (3) `forms` and `submissions` tables with soft-delete (`deleted_at`), draft vs `published_schema` + `status`. (4) Public fill at `#/f/{slug}` via `get_form_by_slug` RPC; anonymous submit via `submit-response` Edge Function (rate-limited, no open RLS insert). (5) File uploads to private `form-uploads` bucket; refs in answers. (6) `submit-response` triggers Resend notification when configured. (7) When `VITE_SUPABASE_URL` is unset, admin falls back to localStorage (tests + offline dev).
Alternatives:

- Multi-tenant SaaS with client logins. Rejected for v1 — PSW ops only.
- Bake Supabase into the npm engine. Rejected — ADR-012; hosts own storage.
- Vercel Postgres + custom API routes. Rejected — Supabase matches 805 patterns and ships Auth + Storage.
  Consequences: `@supabase/supabase-js` is a devDependency (examples build only). New `supabase/migrations/` and Edge Functions in repo. ADR-018's "no backend ambitions" is superseded for the **deployed admin app** only; the published package is unchanged. RLS must be audited before production credentials ship.
  Revisit when: multi-tenant client workspaces, real-time collaborative editing, or embedding admin in the npm package.

## ADR-029 — Production Slate admin: Neon backend (Data API + Auth + Storage + Functions)

Date: 2026-09-13
Status: accepted
Context: ADR-028 put the deployed studio on Supabase. Paying for additional Supabase Pro projects to isolate apps became undesirable; Neon’s free tier allows many projects, and Neon now ships Managed Better Auth, Data API, Object Storage, and Functions (beta) sufficient for Slate’s admin needs. Fresh cutover — no migration of historical Supabase rows/files.
Decision: (1) Replace Supabase with **Neon** for `examples/_admin` only — still not a runtime dep of `@palmstreetweb/slate`. (2) Use `@neondatabase/neon-js` with `SupabaseAuthAdapter` so existing `from()` / `rpc()` / `auth.signInWithOAuth` call shapes stay close. (3) Env: `VITE_NEON_URL` (HTTPS database URL; SDK derives Auth + Data API). Offline: `VITE_ADMIN_OFFLINE=1` ignores Neon (localStorage). (4) Schema in `neon/migrations/`; RLS via `is_psw_team()` using JWT email / `neon_auth.user` + `team_allowlist`. (5) Public submit via Neon Function `submit-response` (`VITE_SUBMIT_URL`). (6) File uploads via Neon Object Storage bucket `form-uploads` with Neon Function `storage-sign` for presigned URLs (`VITE_STORAGE_SIGN_URL`). (7) Package remains host-agnostic.
Alternatives:

- Keep Supabase and share one Pro project with schemas. Rejected — prior cross-app Auth/redirect conflicts; cost of extra Pros.
- Neon Postgres only + keep Supabase Auth/Storage. Rejected — still requires a Supabase project.
- Full rewrite onto Better Auth native API without SupabaseAuthAdapter. Deferred — adapter minimizes churn for this cutover.
  Consequences: `@supabase/supabase-js` removed; Neon Auth/Storage/Functions are beta. Operators enable Data API + Auth + Google OAuth in Neon Console per `neon/SETUP.md`. OAuth users re-authenticate; password hashes do not migrate.
  Revisit when: Neon Auth/Storage leave beta, or multi-app schemas share one Neon project.

## ADR-030 — Public submit rate limits (Neon Function)

Date: 2026-09-13
Status: accepted
Context: Share links are public (`#/f/{slug}`). Without limits, anonymous `submitresponse` can be flooded. Honeypot alone is insufficient.
Decision: (1) Postgres table `submit_rate_buckets` + `consume_submit_rate()` RPC (security definer, owner-only). (2) Neon Function checks **IP+form** (default 10 / 10 min) then **IP** (default 30 / hour) before insert; returns **429** + `Retry-After`. (3) Limits tunable via Function env `SUBMIT_RATE_*`. (4) Fail closed (503) if the rate check errors.
Alternatives:

- In-memory Map on the Function isolate. Rejected — resets on cold start / multi-isolate.
- External Redis. Rejected — extra paid service for v1 scale.
  Consequences: Legitimate rapid re-tests from one network may hit 429; raise env limits if needed. IP spoofing is mitigated by trusting platform `x-forwarded-for` from Neon/edge.
  Revisit when: per-form admin-configurable quotas or CAPTCHA are required.
  Addendum (ADR-058): superseded numbers and order. Submits now charge IP + form owner (2,000 × 4 KiB units / h) and IP (10,000 / h) in one all-or-nothing statement, after the form lookup.

## ADR-031 — Public upload signing guards (Neon Function)

Date: 2026-09-13
Status: accepted
Context: `storagesign` issued presigned PUTs for any `public/{formId}/…` path with no form check, size cap, or rate limit — bucket fill risk on share links.
Decision: (1) Path must match `public|draft/{formId}/{uuid}/{filename}`. (2) `public/` uploads only when the form exists, is **published**, and not soft-deleted. (3) Require `contentLength`; max **32 MB** (env `STORAGE_SIGN_MAX_BYTES`). Accept **any** `contentType` (default `application/octet-stream`) — no MIME allowlist; respondents must not fail on file type. (4) Bind `ContentLength` on the signed PUT. (5) Rate-limit anonymous signing via existing `consume_submit_rate` (defaults: 20 / 10 min per IP+form, 60 / hour per IP). (6) `draft/` uploads and all `download` / `meta` / `content` ops require a Bearer JWT whose `sub` (or `id`) matches `forms.owner_id` (exp checked; signature verify deferred until JWKS is wired).
Alternatives:

- MIME allowlist. Rejected — customer forms need arbitrary attachments; type errors are worse than hosting risk mitigated by size + rate + path guards.
- Virus scanning / ClamAV. Deferred — ops cost.
- CAPTCHA on upload. Deferred until abuse persists after these guards.
- Full JWKS signature verify on every request. Deferred — owner_id match + exp blocks casual Bearer forgery; add JWKS when Neon Auth exposes a stable URL in Function env.
  Consequences: Malware can still be uploaded within size/rate limits; downloads should treat blobs as untrusted. Optional per-question `accept` remains a client picker hint only, not a server gate. Admin Responses previews require a signed-in owner session.
  Revisit when: JWKS verification on draft/download, or admin opts into a server-side MIME denylist.
  Addendum (ADR-058): (5) is replaced. Public signs are charged by declared size (256 KiB units) to IP + form owner (8,192 / h) and IP (40,960 / h), after the form lookup; draft uploads to the account and the IP.

## ADR-032 — Multi-file `file_upload` answers

Date: 2026-09-13
Status: accepted
Context: ADR-012 deferred multi-file. Studio users need respondents to attach more than one file and keep drag-and-drop after the first pick (empty-state zone alone is insufficient).
Decision: (1) `FileUploadQuestion` gains `multiple?: boolean` (default **ON** when unset; set `false` for single-file) and `maxFiles?: number` (default **10** when multiple). (2) Single mode (`multiple: false`) keeps answer `File | string`. Multiple mode stores `(File | string)[]` (legacy single values still accepted when reading). (3) UI: file chip list + persistent drop zone; `<input multiple>` and drop accept all files up to `maxFiles`. (4) Studio: new `file_upload` questions set `multiple: true`; unset schemas behave as multi. (5) `onFileUpload` still called once per file (sequential).
Alternatives:

- Always store an array. Rejected — breaks existing single-string answers and `AnswersOf` consumers.
- Parallel uploads with progress UI. Deferred — sequential + “Uploading…” is enough for v1.
  Consequences: Autosave strips raw `File` items from arrays (string refs remain). Piping / response formatting join multi labels with ", ".
  Revisit when: per-file progress bars or a host batch-upload API is needed.

## ADR-033 — HEIC decode: `heic-to` (+ native) for iOS 18+

Date: 2026-09-13
Status: accepted
Context: ADR-026 used `heic2any` alone. iPhone HEIC from iOS 18+ fails with libheif “format not supported,” so uploads silently passed through raw `.HEIC` and Responses Preview showed a dead-end error. `heic2any` is unmaintained relative to libheif.
Decision: (1) Convert HEIC via native decode → `heic-to` (libheif 1.22+) → `heic2any` fallback. (2) Keep both deps lazy-loaded. (3) On upload, if HEIC still cannot be decoded, **fail the upload** with a clear message instead of storing unreadable HEIC.
Alternatives:

- Server-side conversion in `storagesign`. Deferred — adds Function CPU/deps; client path is enough for PSW admin volume.
- Drop HEIC support. Rejected — iPhone is the default camera for PSW fieldwork.
  Consequences: slightly larger on-demand chunk when HEIC is opened; existing stored `.HEIC` answers become previewable after refresh.
  Revisit when: Neon Functions should normalize all uploads server-side.

## ADR-034 — Typewriter key ticks while typing (companion to step sound)

Date: 2026-09-13
Status: accepted
Context: ADR-023 covers discrete step/choice confirmation cues. Respondents (and studio preview) also want a soft typewriter feel on free-text entry when sound is enabled. Brief is silent; revisit clause on ADR-023 named per-interaction cues.
Decision: When `schema.sound` resolves to a preset (not `off`), text-entry fields play a **separate synthesized typewriter tick** on printable keys, Backspace, and Delete — not on Enter (Enter still uses the step sound via OK/advance). Implemented as `playTypewriterTick()` in `formSounds.ts` (Web Audio, no assets), rate-limited (~26ms) with slight pitch variation. Wired through `<Form>` → `QuestionRenderer` → short/long text, email, phone, url, and number fields. No new schema field — typing sound is on whenever step sound is on.
Alternatives:

- Separate `schema.typingSound` toggle. Rejected for v1 — one Settings control is enough; can split later without breaking callers.
- Reuse the selected step preset per key. Rejected — step presets are too long/loud for keystroke rate.
- Sampled typewriter WAV. Rejected — same ADR-023 asset budget rule.
  Consequences: Forms with sound on feel more conversational while typing; silent forms stay silent. IME composition keys are ignored.
  Revisit when: respondent mute control, or typing sound independent of step sound.

## ADR-035 — Team allowlist UI via SECURITY DEFINER RPCs

Date: 2026-09-14
Status: superseded by ADR-036
Context: Extra studio emails live in `team_allowlist` (002). Migration 005 revoked direct client table access because RLS policies that call `is_psw_team()` recurse (that helper reads the same table). Operators still needed SQL to invite contractors. Sharing model for v1 remains a **single shared PSW workspace** (`@palmstreetweb.com` + allowlist), not multi-tenant personal accounts.
Decision: (1) Add `list_team_allowlist` / `add_team_allowlist` / `remove_team_allowlist` as `SECURITY DEFINER` RPCs gated by `is_psw_team()` first — table stays revoked from `authenticated`. (2) Settings → Team access panel for add/remove. (3) Skip inserting `@palmstreetweb.com` (already covered by domain). (4) Block allowlisted-only users from removing their own email. (5) `can_sign_in` continues to honor the allowlist for magic-link / OAuth gate.
Alternatives:

- Restore table RLS with `(select is_psw_team())`. Rejected — same recursion footgun that 005 fixed.
- Multi-tenant per-user forms. Deferred — product decision; current ops model is shared studio.
  Consequences: Any team member can invite/remove others from Settings. Schema cache refresh required after migration 007.
  Revisit when: multi-tenant or role-scoped admin (owner-only invites).
  Superseded by: ADR-036 (open signup; Team Access UI removed).

## ADR-036 — Open signup + per-user form ownership

Date: 2026-09-14
Status: accepted (supersedes ADR-035 sharing model; ADR-029 team gate)
Context: Slate was gated to `@palmstreetweb.com` + `team_allowlist` with a single shared form library. Product intent is now **anyone can sign up and use the app** with isolated libraries. Team Access in Settings is unnecessary under that model.
Decision: (1) Open `can_sign_in` to any plausible email. (2) Add `forms.owner_id` stamped from `auth.user_id()` on insert (frozen on update). (3) Replace team RLS with owner-scoped policies on `forms` / `submissions` / `form_files`. (4) Remove Team Access UI; keep allowlist table/RPCs inert for now. (5) Backfill existing rows to a known PSW auth user so current forms are not orphaned. (6) Public fill by slug + Function submit remain global (slug still unique).
Alternatives:

- Keep shared team library + invites. Rejected — conflicts with “anyone can use.”
- Multi-user orgs / form sharing. Deferred — personal accounts first.
  Consequences: New accounts start empty. Two users cannot share a form library without a future share model. Global slug uniqueness can collide across users (unique index still enforces).
  Revisit when: form sharing, teams, or per-owner slug namespaces.

## ADR-037 — One branded sign-in email (magic link + code + Slate lockup)

Date: 2026-09-18
Status: accepted
Context: Email sign-in calls both the Email OTP plugin and the Magic Link plugin so the login screen can accept either a click or a 6-digit code. Neon’s shared mailer then sends **two** default-branded messages. Dashboard email templates are not available; custom SMTP still uses Neon’s copy. Users asked for a single email that includes the actual Slate lockup.
Decision: Subscribe Managed Better Auth webhooks to `send.otp` and `send.magic_link` (which disables Neon’s default templates). A Neon Function (`authemail`) verifies the Ed25519 signature, coalesces both payloads for the same address (~1.8s + advisory lock), and sends one Resend email from `Slate <notifications@palmstreetweb.com>` with the lockup PNG (CID), a Sign-in button, and the code. Staging rows live in `auth_email_pending` (RLS on, no Data API grants). Neon Auth will not call its own Function hosts, so production webhook URL is `https://slateforms.vercel.app/api/auth-email`, which forwards to `authemail`.
Alternatives:

- Custom SMTP only. Rejected — still two Neon-branded templates.
- Send only magic link _or_ only OTP. Rejected — login UI offers both.
- Client-side merge. Impossible — tokens are minted server-side.
  Consequences: `RESEND_API_KEY` and `NEON_AUTH_URL` must be set on `authemail`. The Auth webhook URL must be a non-Neon HTTPS host (`slateforms.vercel.app/api/auth-email`). If one plugin fails, the email still sends with whichever payload arrived.
  Revisit when: Neon ships dashboard email templates that can include both a link and a code.

## ADR-038 — Hard per-user form quota

Date: 2026-09-18
Status: accepted
Context: ADR-036 opened signup. Authenticated users insert forms through the Data API with no ceiling, so one bot account could create unbounded rows, keep compute awake, and burn Launch credits. Public submit/upload already have IP rate limits (ADR-030/031); form _creation_ did not.
Decision: (1) Postgres `BEFORE INSERT` on `forms` (inside `forms_enforce_owner`) counts **all** rows for `owner_id`, including trash, and raises `FORM_QUOTA_EXCEEDED` at **50**. (2) Count includes soft-deleted rows so trash-and-recreate cannot churn; a slot frees only on permanent delete. (3) Skip the quota when the `id` already exists so PostgREST upserts of existing forms still save at the cap. (4) Serialize with `pg_advisory_xact_lock` per owner. (5) Limit lives in `form_quota_limit()`; SPA reads `form_quota_status()` for copy. (6) UI blocks New form / Duplicate with an explanation — not a hidden button. LocalStorage offline mode stays uncapped.
Alternatives:

- Client-only disable of New form. Rejected — bots call the Data API directly.
- Count active forms only. Rejected — infinite create/trash loop.
- Invite-only signup. Complementary, not a substitute; product still wants open signup.
- Per-hour insert rate in addition to the cap. Deferred until we see abuse at 50.
  Consequences: A user with 50 forms (active + trash) cannot create or duplicate until they delete forever. Bumping the number is one SQL change to `form_quota_limit()` plus Data API schema refresh. Existing libraries over 50 remain editable.
  Revisit when: paid plans, per-email allowlist exceptions, or signup captcha.

## ADR-039 — Build with AI (admin draft generator)

Date: 2026-09-19
Status: accepted
Context: Authors want a first draft from a short prompt. The engine bundle budget is <50kb gzipped (brief §2.9); Anthropic must stay server-side. No existing Zod model of the form schema.
Decision: (1) Add runtime deps `ai`, `@ai-sdk/anthropic`, and `zod` for the **admin API only** — never imported from `src/`. (2) `POST /api/generate` (Vercel serverless, Node) calls structured generation with `claude-haiku-4-5` and a Zod schema of **every type the editor can add** (`ADDABLE_TYPES` + welcome/thanks as separate chrome). Questions are a **flat object** (type enum + unused fields as `""` / `0` / `[]`) because Anthropic structured output cannot compile a 20-way discriminated union. `picture_choice` options need a real `https` `src`. (3) Map `title` → form name + `brand.name`, `description` → welcome subtitle, `theme` → `editorial` | `swiss`, `themeMode` always `toggle`. (4) In-memory 10 req/min per IP. (5) The modal **reviews the draft first**. `createFormAsync` runs only when the author clicks Open in editor; Undo still permanently deletes that unused draft. (6) Revise in place: `{ prompt, previous, instruction }` returns a new object (keep ids stable when the question is the same). (7) Optional branch: `showIfField` + `showIfEquals` map to engine `visibleIf` `{ op: 'equals' }`. (8) Default types are short text, choice, email, date, yes/no, long text; ranking / matrix / NPS / picture only when asked.
Alternatives:

- Import AI SDK into the published engine. Rejected — blows the bundle budget and exposes the key path.
- Limit to BUILD_BRIEF §5 (11 types). Superseded — the editor already ships url, date, file_upload, dropdown, yes_no, nps, etc.
- Stream tokens. Deferred — stagger-reveal the landed object in the modal.
- Create the form as soon as generate returns. Rejected — Undo existed only to undo that auto-create.
  Consequences: `ANTHROPIC_API_KEY` is server-only (Vercel + `.env.local`). `npm run dev` proxies `/api/generate` through a Vite middleware so localhost works without `vercel dev`; production/preview still use the Vercel function. Engine `npm run build` size is unchanged. Closing the review modal discards the draft (nothing saved). A dropped PDF is read on the server (`unpdf`, API-only) and turned into the generate prompt. Word and Pages are later. The review step is unchanged. AI drafts are capped at 24 questions (short prompts still aim for 3–8). The engine itself has no question limit.
  Revisit when: streaming schemas, per-user auth on the generate endpoint, or Word/image uploads.
  Addendum (2026-10-04, QA X1): by Wave D the flat question had outgrown Anthropic's structured-output grammar (80 fields and 52 enum values in all), and every request failed with "The compiled grammar is too large". The model now fills a smaller shape, `api/_modelForm.ts`: 13 fields per question and 4 per option (34 in all), with no optional or union fields. Rare settings are short words in `settings` ("other", "stars", "unit: sq ft") and option extras are short strings in `more` (an image URL, "spots: 8", "badge: …"). `fromModelForm` expands it into the same full draft, so `mapGeneratedForm`, the review step and revisions are unchanged; a revision sends the current draft back in the model's shape. A test keeps the shape under budget (≤ 40 fields, ≤ 35 enum values). If Anthropic still refuses a schema, the route retries once in tool mode (no grammar), logs it, and stays in tool mode for six hours. New fields go in `settings` / `more` first; a new typed field needs the budget test to agree.

## ADR-040 — Admin chrome UI sounds

Date: 2026-09-20
Status: accepted
Context: Respondent forms already have opt-in step sounds (ADR-023). Studio chrome felt quiet — important actions (new form, AI, publish, confirm/delete, copy, sign-out) needed short feedback without shipping audio assets.
Decision: (1) `examples/_admin/uiSounds.ts` with synthesized Web Audio cues (`tap`, `create`, `ai`, `confirm`, `danger`, `success`, `open`, `copy`, `refresh`, `drop`). Document-level `pointerdown` (capture) maps important buttons by class / label / `data-slate-sound`, including portaled dialogs. Restore / refresh labels map to `refresh`. Soft Neon pulls on tab-return also play `refresh`. (2) Sign-out plays letter-fall from `useSignOutFlow` (timed with dissolve); sign-in plays letter-rise when session goes null→signed-in after hydrate. (3) Boot splash plays **Open resolve** (Legend-adjacent whoosh + sub + fifth) once per page load; retries on first gesture if AudioContext was locked. (4) Settings → Studio sounds On/Off persists `slate-admin-ui-sounds` (`0` = muted) and gates all of the above. Not part of the published engine package.
Alternatives:

- Per-button `onClick` calls only. Rejected — easy to miss portals and new CTAs.
- Reuse `schema.sound` presets. Rejected — those are respondent-facing and opt-in per form.
  Consequences: Studio feels more tactile. First click still unlocks AudioContext. Compact primary tabs stay silent. Mute is studio-only (form step sounds unchanged). Build with AI’s full-page PDF drop wash plays `drop` (glass taps timed to the assemble bars) once when the file is dropped, not while it is still hovering.
  Revisit when: distinct per-route themes, or a volume slider.
  Addendum (2026-09-27, ADR-060): a new `arrival` cue (two-note bell) plays when new responses are announced and for the first-response toast, in place of `refresh`. Mute gates it like every other cue.

## ADR-041 — Studio toast host + publish confidence

Date: 2026-09-20
Status: accepted
Context: Publish / save / CSV feedback was easy to miss (header mono text or silent). Authors editing a live form had no clear “public snapshot is behind” signal.
Decision: (1) Portaled `ToastProvider` in examples admin for success/error/info toasts (Web Audio cues via ADR-040). (2) `hasUnpublishedChanges()` compares `schema` vs `publishedSchema`. (3) Editor header shows Live / Draft / Unpublished changes + one-click Publish/Republish; Share panel primary action becomes Republish when stale. (4) Dashboard cards and Responses empty state surface the same status. (5) Editor shortcuts dialog via ⌘/ (⌘⇧S share, ⌘⇧P preview).
Alternatives:

- Only toast on publish. Rejected — status pills still needed at a glance.
- Auto-republish on every save. Rejected — authors often want to stage draft edits.
  Consequences: Clearer live-vs-draft mental model. Toast stack is examples-only.
  Revisit when: real-time collaborator presence or scheduled publish.
  Addendum (2026-09-27, ADR-060): Publish/Republish now plays spinner → self-drawing check → bow-out, and the header pill flips Draft → Live on the check. The publish itself still runs on click. The "New response" toast now actually fires on cloud polls (it was swallowed by the subscription's silent ingest). Toasts gained `celebrate` (the one-time "First response!"), and `sound: 'none'` is silent.

## ADR-042 — Choice letter keys run A–Z

Date: 2026-09-21
Status: accepted
Context: Brief §10.3 stops choice shortcuts at F. A town checklist with 16 options showed letters on the first six and blank badges after that, so the rest looked like the list had ended.
Decision: `CHOICE_LETTERS` is A–Z. Single choice, multi choice, and picture choice show a badge and accept that key for every option through Z. Yes/no and legal still only honor their own keys. Options past 26 stay click-only.
Alternatives:

- Keep A–F and rely on clicks. Rejected — the blank badges read as a cutoff.
- Double letters (AA, AB) past Z. Rejected — one keypress is the whole shortcut.
  Consequences: A long checklist can be answered from the keyboard. G–Z no longer pass through on those screens.
  Revisit when: a question type needs more than 26 keyed options.

## ADR-043 — Public-fill password lock + fixed numeric slugs

Date: 2026-09-21
Status: accepted
Context: Some forms go on a flyer but are meant for one crew or one event. Authors want "only people I gave the word to," without a second link, a new question type, or reprinting the QR. Separately, slugs were the slugified form name and followed renames, so renaming a published form silently broke its printed QR.
Decision:
(1) **Lock is a Share setting on the same URL.** `forms.fill_password_hash` (bcrypt via pgcrypto `crypt` / `gen_salt('bf', 8)`) plus generated `forms.fill_locked`. Off by default, 4–72 characters. Migration `012_fill_password.sql`.
(2) **Only one door writes the hash.** `set_form_fill_password(p_form_id, p_password)` is SECURITY DEFINER, checks `auth_uid() = owner_id`, and clears on empty string. A BEFORE INSERT/UPDATE trigger pins the column for the Data API roles (`authenticated`, `anonymous`), so an upsert can never set, change, or clear it. Editor saves, publish, unpublish, trash, and restore don't touch it.
(3) **The hash never reaches a browser.** Owner hydrate selects `FORM_OWNER_COLUMNS` (no `*`); `FormRecord` has `fillLocked?: boolean` only. `get_form_by_slug` now returns `{ id, name, slug, locked, schema }` with `schema = null` when locked.
(4) **Unlock rides the existing submit Function.** `VITE_SUBMIT_URL` is one endpoint, so the body is discriminated: `{ op: 'unlock', slug, password | token }` vs. the existing `{ formId, answers, meta }`. Success returns the schema plus `unlockToken = hex(hmac_sha256(data = form_id, key = fill_password_hash))`. The page keeps the token in `sessionStorage` under `slate-fill-unlock:{formId}` — per tab, never the password — and re-proves with it on reload. Changing or removing the password changes the hash, which voids every old token.
(5) **Everything behind the gate checks the token.** Submit and `storage-sign` `public/` uploads require a timing-safe-valid `unlockToken` when a hash is set (401 otherwise). A Bearer does not substitute on `public/` uploads.
(6) **Rate limits, fail closed.** Every unlock attempt (right, wrong, or token) consumes `consume_submit_rate`: 40 / 10 min per IP+slug and 80 / hour per IP (env-tunable `UNLOCK_RATE_*`). A conference NAT fits; a 4-digit PIN spray does not. Rate-table errors return 503.
(7) **Respondent gate, not an admin error.** `FillGate` shows the form name, one password field, Continue. The public error state no longer offers "Back to dashboard."
(8) **Share panel:** one fixed-height row between the link card and the QR — switch when off, field + Set while editing, `Locked · Change / Remove` when on. Cloud only; hidden in `VITE_ADMIN_OFFLINE` mode because nothing could enforce it.
(9) **Slugs are fixed at create.** New forms get a random 8-digit numeric slug (`allocateNumericSlug`), redrawn until unique among the owner's active forms, and redrawn again if the global unique index rejects the insert. Rename no longer touches the slug; a patch can't replace an existing slug. Existing word slugs are untouched, so links already in the wild keep working. Duplicate creates a fresh row: new slug, no password.
Alternatives:

- Password as a first question. Rejected — schema would already be on the device; submit and uploads stay open.
- Separate locked slug or password in the QR URL. Rejected — reprints flyers, or prints the secret on them.
- `/unlock` subpath on the Function. Rejected — not guaranteed to route on a single-URL Neon Function.
- Column-level `REVOKE SELECT` on the hash. Deferred — it breaks any cached SPA bundle still doing `select('*')`. Today an owner could read their _own_ bcrypt hash through the Data API with a hand-written query; RLS keeps everyone else out.
- Random signed/expiring token. Deferred — the HMAC needs no new table or secret and already dies with the password.
  Consequences: Turning the lock on, off, or changing the word never changes the URL or QR. Respondents type it once per tab. A respondent mid-fill when the password changes gets a clear "password changed, reload" on submit. Backup restore re-creates rows, so restored forms come back unlocked. The SPA tolerates a database without 012 (falls back to the column list without `fill_locked`; unlocked rows still open), so deploy order is forgiving — but the lock row will error until 012 is applied and the Data API schema cache is refreshed.
  Revisit when: per-respondent codes, expiring access, or the custom-slug / custom-domain feature lands.
  Addendum (ADR-058): (1) new or changed passwords need 6–72 characters, NFC-normalized. (6) is replaced: only misses are counted, through `try_fill_password`; token reloads and unknown slugs are free, and errors read as a wrong password.
  Addendum (ADR-061): (3) the public lookup is now `GET ?op=form` on `submitresponse` and returns the published title (`forms.published_name`), not the live name, for every form. Unlock's slug lookup charges unknown slugs to the same per-IP miss budget; an IP over budget gets a 429.

## ADR-044 — Clean pathname routes; public link is `/forms/{slug}`

Date: 2026-09-22
Status: accepted
Context: The studio used a hash router (`#/…`) from its static-file days. Public links read `https://…/#/f/95389890`, which looks broken on a flyer and wastes QR density. Vercel already rewrites every path to `index.html`, and Vite does the same in dev, so the hash no longer buys anything. Solo-dev stage, no external users — no compatibility constraints.
Decision: (1) `_router.ts` reads `location.pathname`, navigates with `history.pushState`, and listens to `popstate`. (2) Public fill is the bare `/forms/{slug}`; admin verbs hang off the same prefix — `/forms/:id/edit`, `/forms/:id/preview` (was `/forms/:id`), `/forms/:id/submissions`. Later features get their own verb without touching the public shape. (3) Portable respond is `/r?d=…`; sign-in code links are `/?otp=…`. (4) Old `#/path?query` URLs are upgraded in place on load and on hash-only changes (four lines — not a commitment). (5) Share shows the link without `https://`; Copy, Open, and the QR still carry the full URL. (6) The editor header no longer relabels Publish to "Share link" once live and current — it hides, leaving one Share button.
Alternatives:

- Keep `/f/{slug}`. Rejected — `/forms/12345678` reads better and 8 digits is already short enough for a chunky QR.
- Separate `/studio/…` prefix for admin. Rejected for now — more churn than it earns while there is one app.
  Consequences: Anchors are full-page loads (there are two). `vercel.json` rewrites are now load-bearing for every route, not only the root. Playwright smoke and `authEmailHtml` tests updated. Word slugs on older forms keep working at `/forms/{word}`.
  Revisit when: custom domains per customer, or a second app shares the origin.

## ADR-045 — Studio chrome: notifications, size, refresh splash, seed

Date: 2026-09-22
Status: accepted
Context: Notifications were three-line cards with invisible read state; the studio had no text-size control; refresh gave no feedback; there was no way to fill a dev database with realistic data.
Decision: Flat single-line notification rows with a red unread dot, relative ages, thin scrollbar. Settings → Studio size: three steps (1× / 1.1× / 1.2×) applied with `zoom` on studio roots via `body[data-slate-scale]`; public fill never scales. Refresh shows the boot splash (min 1.4 s). `npm run seed` / `--clean` fills forms + responses under one owner, tagged by id prefix.
Consequences: Studio-only. Respondents see nothing different.

## ADR-046 — Hardening for real users (audit 2026-09-22)

Date: 2026-09-22
Status: accepted
Context: Four-way audit (DB/RLS, Functions + API, client, performance) against the 1000-users-tomorrow bar. Findings were verified against the live project, not just read from code.
Decision, in blast-radius order:

1. **storage-sign verifies JWT signatures.** It had decoded `sub` without checking the signature — a three-part string with any `sub` was an owner. Now EdDSA-verified against the Neon Auth JWKS (`authJwt.ts`), `exp` required, `iss` checked, anonymous tokens rejected, unknown `kid` refetches once. "Not yours" and "does not exist" both return 404. Read ops are rate-limited before the owner check.
2. **Uploads can't smuggle HTML.** Stored `Content-Type` is allow-listed (images, pdf, text, office, audio, video) or becomes `application/octet-stream`; the type is part of the presigned PUT signature; `content` and `download` serve as `attachment` with `nosniff`. The studio only frames blobs whose _served_ type is `application/pdf` — never by filename. (A "pdf" that was HTML executed on the studio origin as the owner.)
3. **Rate limits key on the rightmost `X-Forwarded-For`.** The leftmost entry is client-typed; a probe with a spoofed first entry passed 45/45 before, 40 then 429 after. Neon's edge appends the real peer last.
4. **submit-response validates.** 256 KB body cap (413), answers filtered to the published schema's question ids, strings clamped to 10 KB, meta bounded, generic error text, Resend call bounded to 2.5 s. Unlock returns the same 401 for wrong password and unknown slug.
5. **`/api/generate` requires a signed-in user** (same JWKS check, copy in `api/authJwt.ts`), rate-limited per user then per IP. The Vite dev middleware marks its own requests (`x-slate-dev`) so local dev without Neon still works; Vercel never sets it.
6. **Migration 013:** RLS on + forced for `submit_rate_buckets` (any signed-in user could read respondent IPs per form and reset every limit); default privileges that auto-granted `authenticated` on every future table/function removed; team-allowlist RPCs revoked; RLS forced everywhere with explicit owner-role policies; rate buckets pruned opportunistically; `(form_id, received_at desc)` index; stale OTP rows swept hourly by the auth-email Function.
7. **Client:** engine redirect only to http(s) (`javascript:` in a portable link ran on our origin); portable schemas sanitized (https-only images, no logo, text caps); CSV cells starting with `= + - @` defused; field `::selection` restored.
8. **Headers (`vercel.json`):** CSP with `script-src 'self'` and no inline scripts, `frame-ancestors 'none'`, `nosniff`, HSTS, immutable `/assets`, `no-cache` index. Tested by serving the production build with the exact headers.
9. **Perf quick wins:** preconnect to the Neon auth + Data API hosts; `vite:preloadError` reloads once after a redeploy; inbox polls at 60 s ± 20 % and stops refetching the quota on every tick.
   Not done (needs a product answer or more time): per-owner notification email (every response still mails `PSW_NOTIFY_EMAIL`); studio bundle served to respondents (1.02 MB raw) — needs route-level `lazy()`; submissions fetched unbounded on boot — needs projection + limit; autosave debounce; dashboard memoization; Functions run as the table owner — needs a least-privilege role; 4-character PIN minimum; per-owner slugs are globally unique (a squatting/enumeration oracle); portable links have no "not verified by Slate" interstitial; session refresh appears to lapse after ~1 h.
   Consequences: Owners must be signed in for Build with AI. `storagesign` needs `NEON_AUTH_URL` (it can derive it from `DATABASE_URL` but the env is pinned on deploy). Uploads of unusual types are stored as octet-stream and downloaded rather than previewed.
   Revisit when: custom domains (CSP `frame-ancestors`, cookies), per-respondent access codes, or a second app on the origin.
   Addendum (ADR-058): item 1, read ops are now charged after a valid Bearer, to the account plus an IP backstop, never before. Item 4, the body cap is 64 KiB counted in bytes.
   Addendum (ADR-061): the enumeration half of "per-owner slugs are globally unique (a squatting/enumeration oracle)" is closed by the throttled lookup; squatting was closed by ADR-057.
   Addendum (QA pass 2026-10-04, GAP-14, CH-16; review fixes SRV-1, SRV-2): item 4's 10 KB string clamp is now the 64 KiB body cap: it cut long answers short without telling anyone, while a body over the cap is a 413 that sends the respondent back to their longest answer. A matrix keeps every published row, however many (it kept the first 20 entries of any object), and choice answers keep option values, deduplicated, capped at `max` with the engine's never-trap clamp and lenient on `min`. A value the published question no longer lists (an option, grid row or column removed while someone was answering, or a typed Other) is kept as text, cut at 500 characters, each once, never dropped (ADR-070 review fixes).

## ADR-047 — v1 responses live in the app only

Date: 2026-09-22
Status: accepted
Context: `submitresponse` emailed every response — respondent names, emails, free text — to one address (`PSW_NOTIFY_EMAIL`, default hello@palmstreetweb.com) regardless of who owned the form. With more than one owner that is an undisclosed disclosure of other people's respondents, an inbox flood, and a third-party call on the hot path of every submit.
Decision: No email on submit. Responses are visible only in the studio: the bell badge, the notifications inbox (60 s poll, toast on arrival), the Responses page, and CSV export. `RESEND_API_KEY` is used by `authemail` only. The notify HTML builder is deleted rather than kept behind a flag.
Alternatives:

- Per-owner notification email with an opt-in setting. Deferred — it needs a verified address per owner, unsubscribe handling, and a sending reputation to protect. Worth doing when owners ask for it, not before.
- Keep the single-address email for PSW's own forms only. Rejected — one code path that leaks under the wrong env value is not worth the convenience.
  Consequences: An owner learns about a response when they open Slate. Submit no longer waits on Resend. The thanks-screen chip now reads “response received” instead of the prototype's “confirmation sent” — nothing is sent, and the engine shouldn't promise it on a host's behalf. `PSW_NOTIFY_EMAIL` and `PUBLIC_FORM_BASE` are no longer read by any Function; remove them from the deployed env.
  Revisit when: owners ask for email or push, or a daily digest.
  Addendum (ADR-072): owners asked. Per-owner email is back as an opt-in per form, sent by a scheduled Function to the owner's verified sign-in address only, never on the submit path and never with answers in it. The rest of this ADR stands: there is still no single notify address and no email from `submitresponse`.

## ADR-048 — Respondent bundle split + SDK-free form fetch

Date: 2026-09-23
Status: accepted
Context: A QR scan on `/forms/{slug}` downloaded the entire studio (1.02 MB raw / 267 KB gzip JS, 25 KB gzip CSS) and made three serial cross-origin calls before the welcome screen: Neon Auth `get-session` (measured 0.6–2 s), an anonymous token, then `get_form_by_slug`.
Decision: (1) `examples/main.tsx` is a tiny entry that reads the route and dynamically imports `publicApp.tsx` (fill + portable respond) or `studioApp.tsx` (everything else, incl. dev `dropLab`). (2) For `/forms/{slug}` the entry starts the form fetch immediately, before either bundle downloads; PublicFill awaits the same memoized promise (`neon/publicForm.ts`). (3) That fetch is two plain requests — anonymous token, then the RPC — with no Neon SDK and no session call; the token is cached per tab until 60 s before expiry and refetched once on a 401. (4) SDK-free config moved to `neon/config.ts`; `env.ts` re-exports it and keeps `getNeon()`. Upload helpers load the SDK lazily. (5) The ~11 KB of CSS the respondent page needs moved from `_adminTheme.css` to `publicChrome.css`; the studio imports it right before `_adminTheme.css`, so cascade order is unchanged. Portable `/r` loads its page on demand.
Alternatives:

- Fetch the form through the submit Function in one hop. Rejected — it would put a per-network rate limit in front of merely viewing a form (100 people on one event Wi-Fi scanning the same QR), and measured no faster than two preconnected requests.
- Route-level `lazy()` inside one app. Rejected — `AuthProvider` and the SDK sit at the root, so respondents would still pay for them.
  Consequences: Respondent JS 267 → 98 KB gzip; CSS 25 → 13 KB gzip; the token request starts ~17 ms after the HTML (tested on the production build with production headers). In-app navigation from a public route to a studio route does a full reload so the entry can pick the studio bundle. Two copies of nothing — rules were moved, not duplicated.
  Revisit when: a second public surface (embeds, custom domains) needs its own entry.
  Addendum (ADR-061): the rejected alternative is now the decision. The fetch is one `GET ?op=form&slug=` to `submitresponse` with no custom headers (no preflight, no token), and only distinct unknown slugs are charged, so viewing a form costs nothing while a network is under budget. index.html preconnects the Function host in place of the Data API host.

## ADR-049 — Responses load in slices, not all at once

Date: 2026-09-23
Status: accepted
Context: The studio fetched every submission the owner ever received — all answers and meta — on boot and again on every inbox poll. Fine at dozens of rows; at 50 forms × 500 responses it is ~25 MB per fetch per tab. Trash, restore, and empty-trash rewrote whole rows one request each.
Decision: `submissionsRemote.ts` keeps two layers. (1) A slim index of every response (`id, form_id, received_at, deleted_at`), fetched once per session in 1000-row pages; it drives counts, "last response", trash counts, and new-response detection, and is O(1) per dashboard card. (2) Full rows with answers: the 50 most recent on boot, anything new since, and all of one form's rows when its Responses page opens (`ensureFormSubmissions`). Polls ask only for rows at or after the newest seen (`gte`, dedup by id); a burst of 200+ reloads the index instead. Manual Refresh reloads the index so another device's trash/deletes appear. Trash, restore, and empty trash are single `update`/`delete` requests filtered by id or form, so answers are never rewritten. The Responses page shows "Loading…" until its form is complete, and Export CSV / Move all to trash wait for it. No migration.
Alternatives:

- A `submission_stats()` RPC for counts. Deferred — needs another SQL paste; the slim index is small enough (~100 bytes/row) and also gives the inbox its ids. Revisit past ~20k responses per owner.
- Paginate the Responses page. Deferred to the Responses redesign.
  Consequences: Boot is two requests; polls are usually empty. Verified live against the production database: counts match, a form opens with one request, trash/restore round-trip with answers intact. Older responses appear in the notifications list as "New response" until their form is opened.
  Revisit when: owners have tens of thousands of responses, or the Responses redesign lands.

## ADR-050 — Public uploads only for forms that ask for a file

Date: 2026-09-23
Status: accepted
Context: ADR-031 limited anonymous `public/` uploads to published, non-deleted forms, and ADR-043 added the unlock-token check. `storagesign` never looked at the form's questions. So any published form, including a plain contact form with no file field, lent out bucket space: 20 files per 10 minutes per IP and form, 60 per hour per IP, up to 32 MB each. Anyone who knew a form id could use it as free storage.
Decision: (1) A `public/` upload is signed only when the form's `published_schema.questions` holds at least one question with `type === 'file_upload'`. A missing or null schema, or `questions` that is not an array, counts as no file question. (2) `contentLength` must be at most the largest limit among the form's file questions. A question's limit is `maxSizeMb × 1 MiB` (the same bytes-per-MB as the client), raised to at least 1 MiB. It is `STORAGE_SIGN_MAX_BYTES` when `maxSizeMb` is unset or is not a positive finite number. The result is never above `STORAGE_SIGN_MAX_BYTES`. The sign request doesn't say which question it is for, so the largest limit applies. (3) The decision is a pure module, `storage-sign/uploadPolicy.ts`, and a NaN on either side of the size comparison refuses. (4) `published_schema` is added to the form query the public path already runs, so there is no extra round trip. Owner read requests don't fetch it. (5) The check runs after the unlock-token check, so a locked form's questions and limits stay behind the password. (6) No file question returns the same `404 Form not available` as a missing or unpublished form, which the client shows as "This form is not accepting uploads." Over the limit returns 413, shown as "That file is too large." (7) Rate limits, the signed Content-Type and Content-Length, the fail-closed 503s, and owner `draft/` uploads are unchanged. The sign response's `maxBytes` now reports the per-form limit.
Alternatives:

- Send `questionId` in the sign request and apply that question's own limit. Deferred: it changes the client and the request body, and gives little extra protection because the biggest limit on the form already bounds any one object.
- Do the check in SQL (`jsonb_path_exists` on `published_schema`). Rejected: it can't be unit-tested locally, and a malformed schema turns into a SQL error instead of a clean refusal.
- Enforce sub-megabyte `maxSizeMb` exactly. Rejected: the client re-encodes photos to JPEG after its size check, and the output can exceed a very small limit. The server would then refuse a file the page had accepted. The client still enforces the owner's exact limit.
- Also check `accept` (file types) on the server. Rejected for now: ADR-031 keeps `accept` as a hint in the file picker only.
  Consequences: Forms without a file question can no longer be used for anonymous storage. A respondent whose page still has an older published version (a file question later removed, or its limit lowered) gets "This form is not accepting uploads." or "That file is too large." Their answer for that question would have been dropped on submit anyway. Needs a `storagesign` redeploy; no migration. A typo in `STORAGE_SIGN_MAX_BYTES` (NaN) now blocks every public upload with 413 instead of silently removing the size cap.
  Revisit when: file questions get per-question server rules (types, counts), or the sign request carries a question id.
  Addendum (integration): the public fill page now pins its upload scope to public/ (`setUploadContext(id, { scope: 'public' })`). Before, any browser signed into a Slate studio uploaded as draft/ and was refused on someone else's form; that bug predates this ADR but broke the same path.
  Addendum (ADR-058): (7) rate limits changed. The gate no longer reads `published_schema`; the rate statement returns it after the charge. Refusals for no file question or over the limit are charged.

## ADR-051 — Build with AI daily spend cap lives in Postgres

Date: 2026-09-23
Status: accepted
Context: `/api/generate` checked the Neon Auth JWT and then called `takeRateLimit()`, an in-memory Map per Vercel instance (ADR-039, ADR-046). Cold starts and parallel instances reset it, so nothing durable limited how much one user, or everyone together, could spend on the Anthropic key. Sign-up is open (ADR-036).
Decision: (1) Migration 014 adds `ai_generation_usage` (owner_id, UTC day, count). RLS is enabled and forced, there are no Data API policies, all grants are revoked, and the owner-role policy matches 013. `ai_quota_limits()` returns 25 per user and 500 overall per day; change them there. (2) `consume_ai_generation()` is SECURITY DEFINER and keyed on `auth_uid()`. It serializes with one `pg_advisory_xact_lock`, adds 1 to the caller's row and the `'__global__'` row together only when both are under cap, and returns (allowed, used, per_user_daily, global_used). The first allowed call of each UTC day deletes rows older than 14 days. Execute is granted to `authenticated` only. (3) `/api/generate` calls it through the Neon Data API as the user, forwarding the caller's own bearer, with the URL derived from `VITE_NEON_URL` (`api/neonDataApi.ts`). It runs after the JWT check, the burst limiter and all input validation, and immediately before the model call, so a request that would 400 costs nothing. (4) Refused → 429: "You’ve used today’s Build with AI limit. It resets at midnight UTC." If the caller is under their own cap, the shared ceiling is what's full, and the message becomes "Build with AI has reached today’s limit. It resets at midnight UTC." Both carry `Retry-After` to UTC midnight. (5) Any RPC failure (no URL, network, 8 s timeout, 404 before 014 is applied, 403, 5xx, unexpected body) → 503 "Build with AI is temporarily unavailable." Fail closed. The token is never logged. (6) The Vite dev bypass (`x-slate-dev`, no `VERCEL`) skips the quota just as it skips the JWT. The in-memory per-user and per-IP limiter stays as a per-minute burst guard. (7) The client shows the server's `error` exactly as sent.
Alternatives:

- A direct Postgres connection from Vercel with an owner or service credential. Rejected: it puts a database secret in Vercel and a pool on a serverless path. Running as the user keeps `auth_uid()` authoritative and needs no new secret.
- Fail open when the quota check errors. Rejected: a missing migration or a Neon outage would quietly mean unlimited spend.
- Upstash/KV counters. Rejected: a new vendor and runtime dependency when Postgres is already on the path.
- Charge after a successful generation. Rejected: two round trips, and a crash between the model call and the charge would leave a free generation.
- One global lock vs. per-user locks plus a row lock on the global row. One lock is simpler, and at ≤500 calls a day it never queues.
  Consequences: Every production generate now makes one extra Data API round trip (usually tens of ms; longer when the compute is waking up). 014 must be applied, and the schema cache refreshed, before the handler ships, or Build with AI returns 503. A generation that fails at Anthropic still uses up its unit. Signed-in users can call `consume_ai_generation` directly, but that only uses up their own allowance and never reaches Anthropic. With open sign-up, about 20 accounts can use up the 500 global allowance for a day: the global cap limits spend but does not guarantee fair access. The advisory lock key 87123002 is reserved next to 87123001 (form quota).
  Revisit when: owners need visible "N left today" (the RPC already returns the counts), paid tiers need per-plan limits, or abuse from mass sign-ups shows up.
  Addendum (review): only the server may spend. `consume_ai_generation(p_server_key)` requires a 64-hex key generated by migration 014 into an owner-only table (`ai_quota_key`) and held by Vercel as `AI_QUOTA_KEY`. Without it any signed-in user could call the RPC directly and ~20 throwaway accounts could exhaust the global ceiling for everyone. A missing/wrong key or a null `auth_uid()` now raises 42501, which /api/generate treats as a fail-closed 503 rather than 'limit reached'. Verified on a Neon branch: applies idempotently, rejects missing/wrong keys, `authenticated` cannot read the key or usage table, `anonymous` cannot execute.
  Addendum (2026-10-04, QA COPY-07): every `/api/generate` error is owner copy plus `retry` (whether sending the same request again can help); the raw model or SDK error stays in the server log. The limit messages now end "…after the daily reset" and carry `resetsAt` beside `Retry-After`, and the studio swaps in the reset in the owner's own time ("tomorrow after 5:00 PM") instead of "midnight UTC". So (7) now reads: the client shows the server's `error` as sent, with the reset time localized, and offers Retry only when `retry` is true.

## ADR-052 — Public fill honeypot is live

Date: 2026-09-23
Status: accepted
Context: `submitresponse` has dropped any submission whose `meta.hiddenFields._hp` is truthy since the Neon cutover. The check runs after the IP+form and IP rate limits and before any DB access. Nothing ever set `_hp`, so the check never fired. Rate limits (ADR-030) cap volume per network but don't stop a slow bot that fills every input on a published form, and those junk rows land in owners' Responses and quota.
Decision: PublicFill (`/forms/{slug}`) renders a trap input as a sibling of the engine, never inside it, with no engine changes. People never reach it: the container is `aria-hidden="true"`, the input is `tabindex=-1`, and a `.slate-fill-trap` class in publicChrome.css puts it at `top:-10000px`, 1x1 with overflow hidden. It is laid out rather than `display:none`, because bots skip non-rendered inputs. It sits off the top rather than the side, so it adds no scroll in LTR or RTL. Autofill and password managers stay out through `autocomplete=off`, `data-1p-ignore`, `data-lpignore`, `data-bwignore`, `data-form-type="other"` and a neutral name (`fill_note`). A "Leave this field empty" label covers the case where the CSS doesn't load. At submit the value is read from the DOM ref, which also catches `.value` assignment without events. If the trimmed value isn't empty, `_hp: '1'` goes into a copy of `hiddenFields`. The server answers `{id:'ignored'}` with a 200, so the respondent gets the same thanks screen and redirect and a bot learns nothing. PublicRespond (portable links, answers saved on the device only) gets no trap.
Alternatives:

- Put the trap inside the engine (a Form prop or a hidden question type). Rejected: it changes the public API and engine markup for something only one host needs.
- `display:none`, `visibility:hidden` or the `hidden` attribute. Rejected: headless bots commonly skip inputs that aren't rendered.
- `inert` on the container. Rejected: it blocks the programmatic focus that Puppeteer-style `type()` needs, which lets exactly those bots through.
- Reject on the client (skip the fetch). Rejected: it takes the bot out of server rate limiting and makes the behaviour differ in a way someone could detect.
- A time-to-complete check (submit under N seconds) or a CAPTCHA. Deferred: a timing check risks false positives on one-question forms, and a CAPTCHA adds friction that fails the 1000-user bar.
  Consequences: Browser bots that fill every input are dropped silently after using up their rate-limit quota. Bots that POST straight to the Function skip the trap entirely; rate limits remain the defence there. A false positive would silently lose a real response. The layered defences above make that unlikely, but no metric tracks dropped submissions today.
  Revisit when: owners report junk responses that get past both the rate limits and the trap, or we want a count of dropped submissions (for example a log line or a counter keyed by form).
  Addendum (review): honeypot drops are logged by submitresponse (form id, answer-key count, duration — no answers, no IP) so an autofill false positive, the worst failure mode here, is visible in Function logs.
  Addendum (ADR-058): the honeypot now runs before every rate limit and any DB access, costs nothing, and is logged at most once per 10 s per isolate with per-form counts.

## ADR-053 — Brand logo in the form chrome

Date: 2026-09-23
Status: accepted
Context: `BrandConfig.logo` has been in the Schema type since v1, and the brief's example uses `logo: '/logo.svg'`. `TopBar` only rendered `brand.name`, so logos never showed. Schemas reach the engine from hosts, from studio owners (open signup, ADR-036, so any account can write any string), and from portable links (already sanitized, ADR-046). So the engine itself has to decide what it will load.
Decision: (1) `safeLogoSrc()` (`src/utils/brandLogo.ts`) runs at render time. It allows absolute `https:` URLs without credentials; same-origin `/paths`, with the origin checked by the WHATWG parser so `//host`, `/\host` and tab/newline tricks are refused; and base64 `data:image/(png|jpeg|webp|gif)` up to 100k characters. Everything else is refused: `javascript:`, `data:image/svg+xml`, `http:`, `blob:`, bare relative paths. (2) `TopBar` renders `<img alt={brand name} loading="eager" decoding="async" referrerPolicy="no-referrer">` left of the name. The name stays visible but is `aria-hidden` while the logo shows, so it is announced once. On a load error the chrome falls back to the plain text brand. The failed src is remembered, so a new URL (a live studio edit) gets a fresh attempt. (3) The logo is a fixed `height: 24px` with width from its aspect ratio, `max-width: min(160px, 40vw)` and `object-fit: contain`. With `max-height` alone, a viewBox-only SVG counted as 0px wide when the brand was sized, and the name wrapped under it. (4) Studio Settings gets a "Logo URL" field. Blank removes the key. The hint uses the same check and warns when the engine would refuse the URL. (5) Portable links keep stripping `brand.logo` (ADR-046).
Alternatives:

- An opt-in flag to hide the text name when a logo is set. Deferred; logo + name covers the common case and adds no public API.
- Upload-to-storage for logos. Deferred; it needs the signed-upload path and a size policy. A URL field is enough for v1.
- `alt=""` (decorative) because the name is adjacent. Rejected; with an empty or failed name the logo would have no accessible name. Alt + aria-hidden text gives one announcement either way.
- Allowing `http:`. Rejected; mixed content is blocked or upgraded on the https respondent page anyway.
  Consequences: Respondents' browsers request the logo from the owner's chosen host. This is the same exposure as picture-choice images; `no-referrer` keeps the form URL out of it. vercel.json `img-src 'self' data: blob: https:` already allows it. Oversized data URLs are refused rather than rendered, but they still ride along in the stored schema. Studio edits request each intermediate URL while typing.
  Revisit when: owners want logo uploads, a logo-only chrome, or per-theme logo variants (light/dark).
  Addendum (review): with a logo, the brand name truncates with an ellipsis instead of overflowing into the back button at phone widths; the editor's blank-clears-logo rule lives in `withBrandLogo()` with tests.

## ADR-054 — Public forms can be embedded (iframe)

Date: 2026-09-23
Status: proposed — awaiting owner confirmation (BUILD_BRIEF §14 lists iframe embed as deferred)
Context: Owners want the public form on their own sites. vercel.json sent `frame-ancestors 'none'` and `X-Frame-Options: DENY` on every path, so the form could not be framed. Vercel applies every header rule whose source matches, so relying on rule order to override a header is not possible. BUILD_BRIEF §14 and the "Deferred to V2" list mark "Embed via iframe / HTML script tag" as out of scope for v1. That item is about the npm package (React-only). This ADR covers only the hosted public page and leaves the package React-only.
Decision: (1) Framing comes from two header rules that never both match the same path. `/((?!forms/(?!new$)[^/]+$).*)` keeps the CSP with `frame-ancestors 'none'` plus `X-Frame-Options: DENY`. `/forms/((?!new$)[^/]+)` is the public fill link: exactly one segment after /forms/, and not /forms/new. It sends the same CSP with `frame-ancestors *` and no X-Frame-Options. nosniff, Referrer-Policy, Permissions-Policy and HSTS stay on `/(.*)`. Both sources use unnamed groups, so Vercel never substitutes path params into the CSP value. A trailing slash or odd casing still opens the form in the router but is refused a frame (fails closed). `tests/vercelHeaders.test.ts` compiles every source the way Vercel does (a port of path-to-regexp 6.x with strict, sensitive and delimiter '/') and checks the effective headers per path, including that any framable path is one the router opens as the public form. (2) `?embed=1` on the public page hides the form-name footer and adds `.slate-embed`, which makes the frame's own html/body background transparent. When the page is framed it posts `{ type: 'slate:height', height }` to `window.parent` with target '\*' from a ResizeObserver, only when the height changes. It never reads from or listens to the parent. The page fills the frame (min-height 100vh), so the reported height grows to the tallest step seen and does not shrink between steps. The host page doesn't jump under the respondent's finger, and there is no resize feedback loop. (3) The Share panel gets an "Embed" text button in the existing actions row. It copies `<iframe src="{publicUrl}?embed=1" title="{escaped name}" style="width:100%;min-height:560px;border:0" loading="lazy"></iframe>`, and only for published cloud forms.
Alternatives: A script-tag loader that injects and auto-sizes the iframe. Deferred: it is a second public surface with its own caching and versioning, and the plain iframe works without any script. Allow-listing host origins per form in frame-ancestors. Deferred: it needs a per-form setting and a dynamic header, and Vercel static headers can't do that; the public form is already open to anyone with the link. Shrinking the frame to the natural content height. Rejected: the form fills its viewport by design, and a frame that shrinks and grows on every step moves the host page.
Consequences: Any site can frame /forms/{slug}. Clickjacking risk is limited to anonymous form fill and the per-form password screen; owner and studio routes stay DENY. Printed QR and flyer URLs are unchanged, and `?embed=1` is only added on. The anonymous token fetch already uses `credentials: 'omit'`, so blocked third-party cookies don't matter, and all storage access is already in try/catch. An ending redirect set on a form navigates the iframe, not the host page. Hosts that auto-size should keep a min-height (the snippet sets 560px).
Revisit when: owners need per-domain allow-lists, a script-tag loader, custom domains, or redirects that must leave the frame.
Addendum (review): the snippet does not request camera access — nothing in the public bundle uses it, and plain file pickers don't need it.
Addendum (ADR-065): a form with a voice note or a location question gets `allow="microphone"` / `allow="geolocation"` on the snippet (only those forms), so the host page can let the frame ask on the respondent's tap. The camera is still never requested: the photo checklist opens the OS camera through a file input, which needs no permission.
Addendum (QA pass 2026-10-04, GAP-25): the snippet's frame is `height:85vh;height:85svh;min-height:560px`. On a phone a 560 px box scrolled inside the host page, with errors and the focused field out of sight; most of the screen tall, the one-question-at-a-time form reads like its own page and scrolls inside its own frame (where "each question opens at its top" works). Auto-sizing to the posted height stays deferred: a frame that only grows leaves the next question above the respondent's view unless the host also scrolls, which needs the script-tag loader.
Addendum (QA repair pass 2026-10-05, GAP-25): the snippet now ends with a one-line inline script, not a hosted loader. The embedded form posts `{ type: 'slate:top' }` when a new question appears (never on load); the script, which answers only the iframe it was pasted with, scrolls that frame's top back into view when the host page has scrolled past it. It reads nothing and sends nothing; a host that strips scripts still gets a working form. Checked on a cross-origin host at 390 × 844 and 1280 × 800: a frame scrolled to −302 px comes back to 0 on the next question.

## ADR-055 — Responses: Inbox + Summary views

Date: 2026-09-23
Status: accepted
Context: The Responses page was a flat list of expandable cards plus a separate Summary tab. Owners who check in often want to work through new responses one at a time; owners who check in rarely want the pattern first (how many, what people asked for, where they found you) and then the people behind a number. The owner picked two of ten gallery prototypes — "01 Inbox split view" and "09 Summary first" — and asked for both behind a toggle. Read state already existed, but only inside the notifications bell (`shell/StudioInbox.tsx`), so a response opened on the page stayed "new" in the bell.
Decision: (1) One page shell (`pages/FormSubmissions.tsx`) keeps loading (ADR-049), refresh, Share, CSV export and every write, and hosts two views under `examples/_admin/responses/` against shared prop contracts (`types.ts`): `ResponsesInbox` (list + reader, keyboard j/k/u//, grouped by day) and `ResponsesSummary` (KPI tiles, one bar chart per choice/scale question, filterable table). Pure helpers (names, strict email check, day groups, distributions, KPIs, search) live in `responses/model.ts` with tests. (2) A segmented Inbox / Summary toggle in the page toolbar, persisted per browser in `slate-responses-view` (default Inbox; storage wrapped in try/catch). (3) Trash is a mode of the Inbox view (Restore / Delete forever / Restore all / Empty trash), not a third view, and is not persisted. Moving one response to trash happens at once with an Undo toast (toasts gained an optional action); deleting forever, emptying trash, restoring all and moving all to trash keep their confirm dialogs. (4) `responses/unreadStore.ts` is the one per-browser read store for the bell and the page, on the existing keys `slate-admin-known-subs` / `slate-admin-unread-subs` (caps 2000 / 200); same-tab listeners plus the `storage` event keep every tab live. Opening a response marks it read; trashing one clears its unread flag and Undo restores it. Both views treat read state the same way: Mark unread / Mark read flips the open response and leaves it open, and Mark all read is one write with an Undo toast. (5) Reply is a `mailto:` built only from an address that passes a strict allow-list, with an encoded "Re: {form name}" subject; respondent text is rendered as React text only. (6) No new dependencies — bars and sparklines are plain CSS; colors come only from the studio chrome tokens, so all six palette/mode combinations work. (7) The phone layout switches below 720 CSS px of page width, scaled by the studio size setting (ADR-045), and the page's header actions move into the toolbar's ⋯ menu there so the header fits at 320px; the fill-height Inbox divides `100dvh` by the studio zoom. Above phone width the header trail is fitted to the room the studio header leaves (it is measured, since cloud mode adds Sign out): "Forms / {form} / Responses", then the form name alone, then no trail with the form name under the page title.
Alternatives:

- Ship only one of the two views. Rejected: the owner explicitly wants both, and they serve different visit patterns.
- Store read state in Neon per owner. Deferred: it needs a table, an endpoint and a write per open, which is more than v1 needs for one owner per account.
- Trash as a third toggle option. Rejected: it is somewhere you go occasionally, not a way of looking at responses; as a mode it can reuse the Inbox layout.
- A chart library. Rejected: two bar shapes don't justify the bundle weight or a new dependency.
  Consequences: Read / unread is per browser. Opening a response on a laptop does not clear it on a phone, and clearing site data makes everything "not new" again (the bell re-seeds silently on first run). The unread list is capped at 200 ids across all forms, so very old unread items drop off. The Responses page styles the studio header through `:has(.slate-rsp)` so crumbs truncate and phone gutters tighten on this page only; the rest of the studio header is unchanged. On a 320–360px phone at the larger studio sizes the header drops Refresh on this page (it already pulls new responses on open and on tab focus), so the brand, bell, Sign out and theme toggle still fit.
  Revisit when: read state should sync across devices or team members (move it to Neon), owners need saved filters or views beyond these two, or the studio gets a shared phone header (then drop the page-scoped header rules).
  Addendum (2026-09-27, ADR-060): Summary KPIs count up, the sparkline draws on and bars grow from zero by `scaleX` when their card first scrolls into view; rows that arrive while the page is open wash in with the accent. Point 6's "no new dependencies" still holds.

## ADR-056 — Security audit fixes, first pass

Date: 2026-09-23
Status: accepted
Context: The 2026-09-23 audit found no cross-tenant breach or secret leak, but two highs (H1: one anonymous submission white-screens an owner's studio; H2: no durable Build with AI spend cap in production) and a set of mediums. Fixing them also surfaced that the ADR-046 issuer pin rejected every signed-in user, because Neon Auth stamps user JWTs with the bare auth origin and anonymous JWTs with `…/neondb/auth`.

Decision:

- **JWT issuer:** accept both forms, still pinned to this project's auth host (`api/authJwt.ts`, storage-sign copy).
- **Untrusted answers (H1):** the submit Function clamps every answer to `string | number | boolean | string[] | Record<string, string | string[]>` and drops prototype-shadowing keys; the studio normalizes every row again in `rowToSubmission` (`examples/_admin/answerShape.ts`); `formatAnswerForQuestion` is total; `ErrorBoundary` wraps the bell, the page body and the studio root.
- **AI cost (H2, M-AI-1, M-AI-2):** migration 014 applied; the typed prompt is capped at 2,000 chars even with a PDF; a PDF sent with a revision is ignored; the daily unit is charged before PDF parsing; PDFs over 30 pages are refused; `maxOutputTokens` 16,000 and one SDK retry; `/api/generate` gets `maxDuration: 180` and its own 165 s deadline so a slow draft is a clear message, not a Vercel 504.
- **Embed clickjacking (M-FRAME-1):** `/#/…` links upgrade to paths only at `/`, and the studio never mounts when `window.self !== window.top` (it shows an open-in-new-tab link instead).
- **Neon Auth config:** email + password off (closes the password-reset OTP path, M-AUTH-1), organization plugin off, wildcard localhost off (exact `localhost:5173` / `127.0.0.1:5173` stay trusted).

Alternatives:

- Validate answers per question type server-side. Deferred: a shape check closes the crash with no risk of dropping real answers when a question type changes; per-type checks can come with file-ref validation (M-DB-3).
- Raise the Anthropic output cap instead of adding a deadline. Rejected: without a deadline a long PDF still ends in a raw 504.

Consequences: Answers with nested objects are dropped at submit and hidden on load. Build with AI can run up to ~3 minutes per call (Vercel function time). Local studio sign-in only works on port 5173. The remaining audit items are tracked in the fix plan (steps 6–14).

Revisit when: a question type needs a nested answer shape, or Neon Auth changes its issuer format.

## ADR-057 — Form links are fixed for life (slug lock)

Date: 2026-09-24
Status: accepted
Context: Audit M-SLUG-1, reproduced on a throwaway branch. Slugs were unique only among live forms (`forms_slug_active_uidx … where deleted_at is null`), and `authenticated` could update the column. Once an owner trashed a form, any signed-in account could PATCH its own form's slug to the freed value: every scan of the printed QR then opened the attacker's form, and the owner's Restore failed on the clash. The column also had no contract (audit lows slug-no-contract, slug-new-collision): 5,000-character slugs, markup, look-alike Unicode, and `new`, which the router sends to the studio editor. ADR-043 fixed slugs at create, but only the studio honored it.

Decision (migration `015_slug_lock.sql`, database only):

- **Fixed on update:** `forms_slug_lock` keeps `old.slug` on every UPDATE, silently, like `owner_id`. A stale studio upsert that re-sends an older draw still saves.
- **Unique across trash:** `forms_slug_uidx` covers every row, so a trashed form keeps its link and Restore always works.
- **Retired on permanent delete:** a BEFORE DELETE trigger records the slug and its owner in `retired_slugs` (RLS forced, no Data API grants). A new row with a retired slug is refused with `23505 slug is retired` unless it belongs to the same account (restoring its own backup). Insert and delete take the same per-slug advisory lock, so an insert racing a delete either meets the live row or waits and meets the retired one.
- **Shape:** every row must match `^[a-z0-9]+(-[a-z0-9]+)*$`, 64 characters at most, never `new` (`forms_slug_format`). New rows must use the 8-digit slug the studio draws. An upsert that re-sends a row's own stored slug is not new, so older word slugs keep working.
- **Existing data:** three slugs were shared by one owner's "Untitled form" drafts (a live copy plus trashed ones). The live row (else the newest) kept each slug; the four other trashed copies got fresh 8-digit slugs, with `updated_at` untouched. No served link changed.
- **Studio:** `insertForm` treats a slug-related `23505` or `23514` as "draw again".

Alternatives:

- Raise on a slug change instead of keeping the old value. Rejected: an upsert queued before a redraw re-sends the first draw and would fail the save.
- Revoke UPDATE on `forms.slug` from `authenticated`. Rejected: PostgREST upserts set every payload column, so every studio save would fail.
- Retire only the slugs of forms that were ever published. Rejected: unpublish keeps no history, so a printed link could slip through.
- Free retired slugs after a grace period. Rejected: printed flyers stay up for years.

Consequences: Another account can never reuse a slug. Each permanent delete adds one small `retired_slugs` row (the 8-digit space holds 90M). An operator who must move a slug does it in one transaction with `forms_slug_lock` disabled. Any new `/forms/<word>` route must first check that no existing word slug uses that word. Verified by 49 SQL checks on a throwaway branch (the attack before and after, stale upsert, restore, retire and reclaim, 12 malformed slugs, grants, the delete/insert race) and by `tests/slugLock.test.ts`.

Revisit when: owners can pick custom links (needs a reserved-word and ownership policy), or permanent delete gets an undo.

## ADR-058 — Crowd-scale rate limits

Date: 2026-09-26
Status: accepted (2026-09-26)
Context: Audit M-RL-1 and M-RL-2, plus pin-bruteforce, file-fanout-dos, jwks-refetch and body-unbounded. The IP was the only identity, and the order was wrong for a crowd. `submitresponse` charged IP+form (10 / 10 min) and then IP (30 / h) before it looked the form up, so 30 junk ids from anyone inside a venue's NAT closed every form for about an hour, and 300 people on one Wi-Fi needed about 10 hours to get their responses in. Unlock charged every attempt (right, wrong or a tab reload) at 40 per IP+slug per 10 min. `storagesign` gave a crowd 20 files per 10 min per form, and every owner read shared the venue's 120 reads per 10 min with every respondent's meta call. `consume_submit_rate` wrote a row on every call, denials included, one round trip per bucket, and a later bucket's denial left earlier ones charged. Keys were built from unchecked input, and the prune was random and unbounded.
Decision:
(a) **Order.** Shape checks first (0 statements), then the honeypot (0 statements), then the form lookup and lock (1 small read that never selects `published_schema`), then ONE rate statement. The schema is read in that same statement, and only when the charge went through. This deliberately reverses the audit's "per-IP first": a per-IP charge before the lookup is the lever that let junk ids lock a network out. A missing, unpublished, schema-less or locked-without-token form costs one read and writes nothing.
(b) **All or nothing.** Migration `016_crowd_rate_limits.sql` adds `consume_submit_rates(keys[], windows[], maxes[], costs[])`. It checks every bucket read-only and reports the one that blocks longest; a denial writes nothing (the 014 rule). Otherwise it charges every bucket in one global key order, and an exception block undoes the whole call if a concurrent caller filled a bucket in between. Then it prunes at most 20 rows older than 25 h with SKIP LOCKED. Keys over 256 bytes, max < 1 and cost outside 1..max are denied without a write; bad array shapes and windows outside 1..86,400 s raise 22023 (the Functions answer 503). `consume_submit_rate` stays as a one-line wrapper with the same signature and one-row result, for `authemail` and for rollback.
(c) **IP + form owner keys, with a 5x whole-IP backstop.** A signed-up abuser flooding their own form at a venue closes only their own forms to that network.
(d) **Size charging.** Submits: 1 unit per 4 KiB of body (min 1), body cap 64 KiB counted in bytes, chunked bodies included (`hono/body-limit`, already in hono 4.13.7). Uploads: 1 unit per 256 KiB of declared `contentLength` (a safe integer; 1e20 is a 400).
(e) **Honeypot ahead of every limit, free.** Logged at most once per 10 s per isolate with per-form counts.
(f) **Unlock counts misses, not attempts.** One SECURITY DEFINER call, `try_fill_password`, reads the miss ceilings, charges a CPU guard on every attempt, runs bcrypt on the NFC-normalized password and counts the result, all in one transaction. A network with fewer than 3 misses on the form ("fresh"), or with a success there this hour ("proven"), skips the per-IP and per-form miss ceilings; a proven network's own misses are capped at the per-IP budget. Keys carry the password version (the bcrypt salt), so a new password starts fresh buckets. Any error from that call answers exactly like a wrong password. Unknown slugs, unlocked forms, token reloads and an empty password are free.
(g) **Fill passwords need 6–72 characters** for new or changed passwords, NFC-normalized in SQL; the studio trims, and unlock trims and normalizes before the check.
(h) **Owner reads** (`meta`, `download`, `content`) and draft uploads need a Bearer first (no DB without one), then a verified JWT, then one charge to the account plus an IP backstop, then the owner check. `content` refuses objects over 10 MiB (413 `too_large_for_preview`; the studio falls back to the signed download link). `meta` and `content` answer 404 only when the object is missing, 503 otherwise. File answers keep only this form's own storage refs, deduplicated and capped at `maxFiles` (the server half of M-DB-3 for new rows).
(i) **Client IP** is the rightmost `X-Forwarded-For` only, port stripped, IPv6 grouped by /64 (a placeholder: the Function hosts are IPv4-only, DNS 2026-09-26), `::ffff:` mapped to IPv4, anything else `raw:` plus ≤ 64 safe characters. `X-Real-IP`, `CF-Connecting-IP` and `True-Client-IP` are no longer trusted. No XFF means the shared `noip` key at a tenth of every limit, with a loud log line at most once a minute.
(j) **slug-oracle is deferred to step 8b.** `get_form_by_slug` is untouched; a real throttle needs a new hop that sees the client IP.
(k) **JWKS:** a forced refresh at most once per 60 s per instance, recorded only after it succeeds; each kind of fetch is single-flight; a failed fetch backs off 60 s and serves stale keys; with nothing cached the verifier throws (storagesign 503). Both copies (`api/authJwt.ts`, storage-sign).
(l) **Crowd UX:** both Functions send CORS `maxAge: 7200` and expose `Retry-After`. Every 429 names the wait and suggests another network. Unlock shows the server's text. Network failures on submit and upload-sign get plain copy. Public uploads never load the Neon SDK, fill the meta cache on success, and the fill page never reads stored files.

Numbers (Function env overrides must be integers in range, else the default; each Function logs its effective limits once per isolate):

| Bucket                        | Default                      | Window | Env                           |
| ----------------------------- | ---------------------------- | ------ | ----------------------------- |
| `sub:ipowner:{ip}:{owner}`    | 2,000 units (4 KiB)          | 1 h    | `SUBMIT_RATE_IP_OWNER_MAX`    |
| `sub:ip:{ip}`                 | 10,000 units                 | 1 h    | `SUBMIT_RATE_IP_MAX`          |
| `unlock:pw:{ip}:{owner}`      | 2,000 attempts               | 10 min | `UNLOCK_RATE_PW_MAX`          |
| `unlock:pw:{ip}`              | 10,000 attempts              | 10 min | `UNLOCK_RATE_PW_IP_MAX`       |
| `unlock:failip:{ip}`          | 500 misses                   | 1 h    | `UNLOCK_RATE_FAIL_IP_MAX`     |
| `unlock:failform:{form}:{pv}` | 300 misses                   | 1 h    | `UNLOCK_RATE_FAIL_FORM_MAX`   |
| `up:ipowner:{ip}:{owner}`     | 8,192 units (256 KiB), 2 GiB | 1 h    | `STORAGE_SIGN_IP_OWNER_MAX`   |
| `up:draft:{sub}`              | 8,192 units                  | 1 h    | `STORAGE_SIGN_DRAFT_USER_MAX` |
| `up:ip:{ip}` (public + draft) | 40,960 units, 10 GiB         | 1 h    | `STORAGE_SIGN_IP_MAX`         |
| `read:u:{sub}`                | 3,000 reads                  | 10 min | `STORAGE_SIGN_READ_USER_MAX`  |
| `read:ip:{ip}`                | 15,000 reads                 | 10 min | `STORAGE_SIGN_READ_IP_MAX`    |

Also: submit body ≤ 65,536 B; sign body ≤ 8,192 B; content previews ≤ 10,485,760 B (`STORAGE_SIGN_CONTENT_MAX_BYTES`, at most 32 MiB); `noip` = every IP-keyed max ÷ 10 (min 1); keys ≤ ~170 B. The new prefixes never collide with the old keys, so a rollback starts clean. Retired env names (none set in prod): `SUBMIT_RATE_IP_FORM_MAX`, `SUBMIT_RATE_IP_FORM_WINDOW_SEC`, `SUBMIT_RATE_IP_WINDOW_SEC`, `UNLOCK_RATE_IP_SLUG_*`, `UNLOCK_RATE_IP_MAX`, `UNLOCK_RATE_IP_WINDOW_SEC`, `STORAGE_SIGN_IP_FORM_*`, `STORAGE_SIGN_IP_WINDOW_SEC`, `STORAGE_SIGN_READ_IP_WINDOW_SEC`. `SUBMIT_RATE_IP_MAX`, `STORAGE_SIGN_IP_MAX` and `STORAGE_SIGN_READ_IP_MAX` keep their names but now count units (or reads) under the new keys.

Crowd math: 300 people on one venue IP, one form, ~10 min: 300 submit units (15 % of IP+owner); ~360 unlock attempts with typos, and after the first success the venue is proven; 900 photos = 1,800 upload units (22 %); the organizer reviewing on the same Wi-Fi is charged to their account, not the venue. A 1,000-person session still fits (50 % submits, 73 % uploads at 3 photos each).
Alternatives:

- Per-IP first, as the audit suggested. Rejected: that charge is the lever that let junk ids close a network.
- A per-form submit ceiling across all IPs. Rejected: a distributed flood would close the form to everyone.
- An expiring or random unlock token. Deferred (ADR-043): guessing targets the password, not the 256-bit token.
- Counting uploads per submission with a client-chosen fill id. Rejected: the client picks it. Step 11 brings server-minted keys and per-owner quotas.
- GCRA or sliding windows. Deferred: the fixed-window all-or-nothing core is one small SQL function.
- A CAPTCHA or per-device signal. Rejected for now: fails the no-friction bar.
  Consequences / risks:
- The IP is still the only identity. Someone inside a crowd's NAT can close one owner's forms for up to 1 h with 2,000 submit units (≥ 125 junk rows that owner sees), every form with 10,000 units across ≥ 5 owners, and password entry for up to 10 min with 10,000 attempts across ≥ 5 owners' locked forms. Today 30 junk submits close every form.
- Uploads are charged when signed, by declared size, and nothing ties an object to a response. The cheapest lever left: 64 signs declaring 32 MiB close one owner's file forms to the venue for up to 1 h (320 across ≥ 5 owners), with no bytes moved. Orphan objects are invisible to owners. Step 11 is the real fix.
- Free hosting stays about today's figure per IP + owner (2 GiB/h), 10 GiB/h per IP across ≥ 5 owners; submissions storage up to ~7.8 MiB/h per IP + owner. A 100-IP botnet scales every per-IP limit by 100.
- The submit body cap drops from 256 KiB to 64 KiB (about 21,000 CJK or 65,000 ASCII characters); such a respondent sees "Your answers are too long to send…". The largest real response is ~1.5 KB.
- Unlock errors read as a wrong password, by design, so no guess gets a distinct answer. A DB outage, or deploying the new `submitresponse` before 016, looks like wrong passwords. Apply 016 first.
- The unlock exemptions trade some brute-force resistance for crowd safety (~600 misses/h per form from a 100-IP botnet; a 6-digit PIN still takes ~35 days). One corner case can lock a network out of one form for up to 1 h: a distributed flood has filled that form's ceiling, nobody on the network has unlocked it this hour, and its first 3 tries all miss. Changing the password resets it.
- Fixed windows allow up to 2x a limit across a window edge; a denied caller may wait up to 1 h.
- No studio read queue until step 14: an owner past 3,000 reads per 10 min sees blank thumbnails for up to 10 min. Previews over 10 MiB open through the signed download link (big PDFs download, some large videos don't play inline in Safari).
- If Neon ever stops sending `X-Forwarded-For`, public traffic hits the `noip` limits quickly (fail closed) with a loud log line.
- Neon's default 100 concurrent invocations per account is shared by all three Functions; no Postgres bucket protects that.
- slug-oracle stays open until 8b.
- A denied submit is now 2 statements (the lookup, then the rate check) where it was 1, because the lookup runs first on purpose. On the branch it measured p50 ~190 ms vs ~100 ms from a laptop; accepted submits, wrong unlocks and public signs all got faster (one round trip fewer).

Verified on a throwaway branch (2026-09-26): 016 applied twice, 28 SQL checks (all-or-nothing under 50 parallel calls, 0 deadlocks in 60 s × 32 clients, bounded prune on the index, fresh/proven unlock rules, NFC, grants) and 15 scenarios running the real Functions against it (`scripts/check-rate-limits.ts`).
Revisit when: an edge limiter or per-device signal is available, the Function hosts get AAAA records (IPv6 grouping), step 11 (per-owner byte quotas, server-minted keys), or typo lockouts are reported.
Addendum (ADR-061): (j) is done. `FORM_LOOKUP_MISS_MAX` (300 distinct unknown slugs per 10 min, IP) joins the table; the Neon 100-invocation risk now covers form loading too.

## ADR-059 — Delight pass 1: completion celebration, question hand-off, progress spark

Date: 2026-09-26
Status: accepted
Context: The engine felt correct but flat. A design audit ranked motion ideas; the owner approved the first three passes plus a gallery page. The brief covers question transitions (§10.2) and focus (§10.5) but is silent on celebration, choice feedback, progress styling and decoration motion, and the §10.2 220ms outgoing exit was never implemented (`slate-q-leave` existed in animations.css, but Form.tsx key-swapped instantly). Constraints: no runtime dependencies, wrapper-scoped DOM, CSS-variable colours only in components, GPU-friendly motion, `prefers-reduced-motion` everywhere, and the <50 kB gz engine budget.
Decision:

1. **Celebration fires on submit success, not on reaching thanks.** `<Form>` passes `submitConfirmed` (thanks step and `submitStatus === 'success'`) to ProgressBar, ThemeDecoration and, via status, ThanksScreen. The bar holds at the last answered question's value while submitting or after an error, and reaches 100% only on success. The chip's check draws itself, the chip pops, and 14 CSS confetti pieces burst from it (fixed layout, no randomness). Variants are pure CSS keyed on `data-theme-name`: swiss/mono drop poster shapes, constellation sparkles in place and its decoration lights the whole map, bloom drifts petals and its vine flowers, midnight/sunset raise orbs, terminal redraws pixels in `steps()`, riso overprints dots through `--slate-deco-blend`, memphis throws triangles and bars, and the rest use accent-family confetti. Colours come from `--slate-cf-1..4`, derived from existing deco/accent tokens in motion.css (no new hex). ThanksScreen's inline styles became classes, and its status sits in one persistent `aria-live="polite"` region (a region created together with its text often isn't announced). Confetti is `aria-hidden`.
2. **Finale chord.** `playFormFinale()` in `utils/formSounds.ts` is a synthesized C-major arpeggio over a root (~1.4 s, same Web Audio engine, no assets). It plays once per confirmed submit and only when `schema.sound` resolves to a preset (extends ADR-023; sound stays off by default).
3. **Question hand-off (§10.2 outgoing 220ms).** A ref callback on the stage content runs just before React removes the old question, clones its DOM, copies live input values, strips `id`/`name`/`for`, and marks it `aria-hidden` + `inert`. A layout effect places the copy in a React-free `.slate-q-leave-host` inside `.slate-stage`, where the existing `slate-q-leave` keyframes (classic 260 / swiss 180 / default 220ms, plus a new downward variant for Back) fade it. It is removed on `animationend` or after 420ms at most. Focus rules (§10.5) are unchanged: the copy can never hold focus, and the new field still focuses ~380ms in. Rejected: **View Transitions**, which snapshot the whole document and so the host page when embedded. Also rejected: keeping the old React tree mounted, since its effects (confirm handler, focus timer, autosave) would stay live for the exit.
4. **Choice commit.** `useChoiceCommit` marks a value as committed when it arrives after mount (click or letter key), not when it was already selected on Back or resume. Single choice, yes/no, legal and single picture choice render `ChoiceBadge`, whose letter flips edge-on and hands over to a self-drawing check, while the other options fade to 0.4 and scale to 0.97. Everything finishes inside the existing 220ms auto-advance delay, and the leaving copy freezes on that end state.
5. **Invalid input.** `shakeInvalid()` (WAAPI, 3px, 320ms) runs from each field's failed-validation branch, so it replays even when the message is unchanged. `.slate-err` slides in with CSS.
6. **Progress spark.** The fill uses `transform: scaleX()` instead of `width`. A tip rides a `translateX` track and flares through WAAPI on advance, with a bigger finale flare on a confirmed 100%. The footer number is keyed so it rolls up, or down when going back. base.css now turns the bar/tip transitions off for reduced motion (they were missed before).
7. **Decorations draw on**, using stroke-dash and transform only. Constellation connectors draw with a stroke-dash and a stagger for newly lit lines only (old ones keep delay 0, so a finished draw is never pulled back into its active interval), then the star pops and a halo pulses once. Bloom's stem animates only its new length (measured with `getTotalLength`), leaves unfurl from their node and flowers open on completion. Aurora cross-fades whole-scene `<svg>` layers, so the 80px blur rasterises once and only layer opacity animates. Swiss keys each composition so its shapes slide in through the individual `translate` property, which composes with the shapes' own `transform` attributes.
8. **Reduced motion.** Motion keyframes apply only inside `@media (prefers-reduced-motion: no-preference)` on a wrapper without `data-reduced-motion`. Every rule outside that block is the static end state. `<Form>` sets `data-reduced-motion` from `useReducedMotion()`, which now also reads an internal `ReducedMotionOverrideContext` (not exported from `src/index.ts`) so the gallery can preview the calm versions. motion.css mirrors animations.css's reduced block for that attribute. JS motion (hand-off copy, shake, flares, stem draw, aurora layering) checks the same flag.
9. **Styles.** All of the above lives in a new `src/styles/motion.css`, appended last in `scripts/bundle-css.mjs`, so `dist/styles.css` stays one file.
10. **No new public API.** No schema flag, no new `<Form>` prop, and `src/index.ts` is unchanged. ThemeDecoration gains an optional `complete` prop (internal component).
11. **Gallery.** `/motion` in the examples app (never published) is its own lazily loaded entry chunk, like the public bundle (ADR-048). It needs no studio, auth or Neon, and uses demo schemas with a local fake submit. Every animation has a Replay button, plus Dark, Reduce motion and Sound switches, and the layout works at phone width. `/motion` is not under `/forms/`, so it can't collide with a slug (ADR-057). It gets the default non-framable headers.
    Alternatives:

- A `schema.celebrate` flag. Deferred. The celebration is short, on-brand and respects reduced motion, so no host has needed an opt-out yet. Adding it later is purely additive.
- A confetti or animation library (canvas-confetti, Motion). Rejected: runtime dependency and budget. CSS + WAAPI cover it.
- Canvas or randomized confetti. Rejected: canvas costs main-thread work and randomness makes snapshots and design review nondeterministic.
- `width` transitions with a pseudo-element tip. Rejected: `width` triggers layout on every frame.
  Consequences: Measured with `npm run build`: `dist/index.js` goes from 37.3 to 41.0 kB gz (unminified, as published), or 27.4 to 30.1 kB gz minified. `dist/styles.css` goes from 14.1 to 17.9 kB gz, most of it the per-theme confetti and decoration rules. The engine stays under the brief's 50 kB budget. The thanks-step progress bar reads below 100% until the submit resolves. `aria-valuenow` is honest about that, and the hold is intentional. A leaving copy briefly duplicates visible text in the DOM (aria-hidden, inert, no ids), so text queries in host tests can see it for ≤420ms. The single-choice snapshot markup is unchanged. Only the thanks snapshot changed (classes instead of inline styles).
  Revisit when: a host asks to turn the celebration off (add `schema.celebrate?: boolean`), scale/NPS want a commit beat, or riso/memphis/grid get their own draw-on.

## ADR-060 — Delight passes 4 + 5: publish ignition, arrivals, a living Summary, calmer empty states

Date: 2026-09-27
Status: accepted
Context: Pass 1 (ADR-059) made the respondent side feel alive; the studio still met its two biggest moments (going live, hearing back) with a toast and a number change. The owner approved passes 4 and 5 for the studio. The same limits apply: no runtime dependencies, CSS + the Web Animations API only, transform/opacity (and stroke-dash for self-drawing checks), `prefers-reduced-motion` everywhere, colours from tokens. An audit also found two loops that never stopped (the empty-state border breathe and button float in `slateMotion.css`, and the Share panel's Live dot pulse) — WCAG 2.2.2 — and that the Live dot animated `box-shadow`. The brief is silent on studio motion (the studio is an examples-only surface, ADR-018).
Decision:

1. **One home.** Everything lives in `examples/_admin/delight/` (helpers, small components, `delight.css`), imported by the studio and the `/motion` gallery. Nothing touches `src/` or the published package; `src/index.ts` is unchanged. `delight.css` follows ADR-059's pattern: rules outside the motion block are the static end state, keyframes run only inside `@media (prefers-reduced-motion: no-preference)` on a wrapper without `data-reduced-motion` (the gallery's Reduce switch), and JS motion checks `motionReduced()` from `src/utils/motion.ts`.
2. **Publish ignition** (`usePublishIgnition`, `PublishButton`). The publish runs on click, synchronously, as before; only what the author sees is staged: a 420 ms spinner, then the ring closes and a check draws itself with "Live", held 1.1 s, then the button bows out (220 ms). The toast and success cue fire on the check beat and still fire if the button unmounts mid-spin, so a publish is never silent and never delayed. Calm motion goes straight to the check. The editor pill keeps its old label during the spinner, then flips (`FlipPill`, a rotateX split-flap, never on first render). The Share panel uses the same button; its Live footer appears on the check beat.
3. **Live dot** (standing decision: a small dot, never a pill or badge). It stays a 7 px dot coloured by the new `--chrome-live` token. Its pulse is now an opacity/scale pseudo-element that runs three 1.6 s cycles, then rests. Right after a publish from the panel it pops in and fires one sonar ring first.
4. **Arrivals.** `delight/arrivals.ts` is a per-tab, in-memory record of responses that landed while the studio was open. The bell's ingest (`StudioInbox`) is the only writer, and only once stores are hydrated, so the batch that loads with the page never animates. On an arrival the bell swings (rotate with a lagging clapper), its badge pops, the bell panel and the Responses inbox rows slide in with an accent wash that fades over 2 s, and the dashboard card count rolls like an odometer (`Odometer`: per-digit reels translated by transform, the true number in screen-reader text). A new `arrival` Web Audio cue (a two-note bell) replaces `refresh` where the studio already announced new responses, and plays for the first-response toast; mute still gates it (ADR-040).
5. **Poll announce fix.** A poll's store update reached `ingest` through the subscription before the poll's own ingest ran, so in cloud mode the rows were marked known silently and the "New response" toast (ADR-041) never showed. The subscription now inherits the poll's `announce` flag through a ref.
6. **First response.** When every active response of a form is new in one ingest and the form hasn't been celebrated, a one-time "First response!" toast shows a "1st" medal that bursts pass 1's confetti (same `.slate-confetti` classes and keyframes, studio colours via `--slate-cf-*` overrides). Celebrated form ids are kept per browser under the new key `slate-admin-first-response` (JSON array, capped at 500); every access is in try/catch, so blocked storage can at worst repeat it. Toasts gained `celebrate?: boolean`, and `sound: 'none'` now really is silent (it used to fall through to the tone's cue).
7. **Summary comes alive.** KPI numbers count up over 600 ms (`CountUp`, easeOutCubic; the true value is screen-reader text, only the aria-hidden copy animates). The 14-day sparkline columns draw on left to right (scaleY). Each chart's bars grow from zero by `transform: scaleX` (their width stays the layout truth) the first time the card scrolls into view: `useReveal` sets `data-reveal` on the DOM from a shared IntersectionObserver, in a layout effect so nothing flashes, and marks the card revealed at once with calm motion or without IntersectionObserver. Filtering keeps its existing width transition.
8. **Empty states.** The dashboard's three-bar mark assembles with the boot splash's loading-stack motion (same start scale and ease, held instead of fading). "No responses yet" (never had any) gets a radar: a dot with two rings pinging outward, and the Share button glints as each ping lands. The old infinite border breathe (a `border-color` animation) became an opacity-only glow. Every one of these loops runs three 1.6 s cycles, so each is done within about 6 s, then still. Loading spinners and skeleton shimmers keep looping while something is loading (they stop when it stops).
9. **Gallery.** `/motion` gains three studio sections (publish + first responses, the Summary, empty states) with Replay buttons, demo data, the real studio components and CSS, and the real toast host. No stores, no sign-in; nothing is published or saved.
   Alternatives:

- A number-animation or chart library. Rejected: runtime dependency for a few hundred lines of CSS.
- Delaying the real publish until the spinner finishes. Rejected: navigating away mid-spin would drop the publish.
- Animating bar `width` from 0. Rejected: layout on every frame; scaleX gives the same look on the compositor.
- Replaying arrivals for everything new since the last visit. Rejected: fifty rows flashing at once is noise; the unread dots already say "new since you were here".
- Storing first-response state in Neon. Deferred: per-browser is enough for a one-time moment, same as read state (ADR-055).
  Consequences: Studio-only; respondents and the engine bundle are unchanged (the respondent route loads the same code, the examples build only regrouped shared chunks). The Publish button now lingers ~1.7 s after a publish instead of vanishing. The first-response toast can repeat on another browser or after clearing site data. The bell panel and inbox wash use the accent colour, so they follow the studio palette.
  Revisit when: read state moves to Neon (move first-response with it), the Share panel gets a new layout, or a user asks to turn studio motion down separately from the OS setting.

## ADR-061 — Slug lookups go through the Function, charged by distinct misses (slug-oracle)

Date: 2026-09-28
Status: accepted (2026-09-28) — Caleb said "ship it" for step 8b; 018 applied the same day
Context: Public fill loaded the form through the anonymous Data API RPC `get_form_by_slug` (012). Nothing throttled it, so a script could walk the 8-digit slug space (90,000,000 values) and list every published form, including locked ones by name. It also returned the live `forms.name`, so a rename after publishing reached every scanner, even for password-locked forms. ADR-058(j) deferred this: the Data API has no rate limit and SQL can't see a trustworthy client IP, because Neon's proxy forwards the client's own headers. ADR-048 had rejected loading through the Function because it would put a per-network limit in front of merely viewing a form.
Decision:
(a) **Where: `submitresponse`, `GET ?op=form&slug=`.** The Function already sees the client IP (ADR-058(i)) and has the pool and the rate core, so this adds no new public host, secret or DB path. A GET with no custom headers is a CORS simple request, so there is no preflight: a first-time QR scan is one round trip where it was three (anonymous token, preflight, RPC). The entry prefetch (ADR-048) is unchanged in shape: `main.tsx` starts `loadPublishedForm` before the public chunk downloads, still with no SDK. It has no token now either. index.html preconnects the Function host instead of the Data API host.
(b) **Charge distinct misses only.** Migration `017_slug_oracle.sql` adds `lookup_public_form(slug, ip, miss_max, window)`, one statement for `op=form` and `op=unlock` alike:

- It reads the IP's miss row. If the IP already has `miss_max` distinct misses in the window, the answer is `denied` and nothing is read or written.
- A published, live form is a hit and writes nothing.
- Anything else (unknown, draft, trashed, schema-less) is a miss. It adds the slug's hash to that IP's set in `slug_miss_buckets`: one row per IP, capped at `miss_max` entries. A repeat of the same slug is free, so 300 people scanning one dead QR, or one person reloading, count once.
- Misses prune at most 20 rows older than 25 h, with SKIP LOCKED.
  (c) **Over budget, hits are refused too**, or the oracle would survive. 429 with `Retry-After`, `retryAfterSeconds` and `reason: 'lookup'`: "Too many links to forms that don’t exist were opened from this network, so forms are paused here for about N minutes. Please try again then, or switch to mobile data." The fill page shows it as sent. It starts with "Too many", so pre-8b bundles also show it verbatim on the unlock path.
  (d) **Unlock shares the budget.** Unlock with an unlocked form's slug returned its schema, so it was a second oracle. Its lookup is now the same statement: an unknown slug charges one miss and still answers 401 `wrong_password`, and an IP over budget gets the lookup 429 before any token check or bcrypt. Wrong passwords on a real form stay on ADR-058(f)'s own budgets. They are not slug misses, so a venue full of password typos can't pause form loading.
  (e) **Unknown and locked reveal nothing new.** Malformed slugs (015's format) are a free 404 with no DB. Unknown, draft and trashed slugs all get the same 404 `{"error":"not_found"}`. A locked form gets `{ id, name, slug, locked: true, schema: null }`, the same fields as before.
  (f) **Published title.** `published_schema` carries only `brand.name`, which the studio lets diverge from the form name (the brand shown in the top bar). So 017 adds `forms.published_name`. A trigger snapshots `name` when `published_schema` changes or `status` becomes `published`. That is exactly Publish or Republish, since every other studio save re-sends the same `published_schema`. A client-sent value is honoured only when it equals the row's current `name` on a live published row (a rename-only Republish, see (h)). Otherwise the trigger pins the old value: a forged title, or the old title that ordinary saves re-send, is ignored for every role. The backfill copies today's name into every published row, which is what those rows already serve. The lookup, unlock and `get_form_by_slug` all return `coalesce(published_name, published brand name, 'Form')`, never the live name.
  (g) **Old bundles.** `get_form_by_slug` keeps its signature and grants through an overlap window. 017 switches it to the published title, so the name leak closes for old bundles at once. `018_revoke_get_form_by_slug.sql` revokes EXECUTE from `anonymous` and `authenticated`, applied 24 h after the new SPA with no rollback. Evidence: production keeps no per-function call stats (`track_functions = none`, no `pg_stat_statements`), so it can't be measured. In code, the RPC's only caller is `publicForm.ts`, which runs at page load; `index.html` is `no-cache` and assets are hashed, so old bundles stop calling it within minutes of the deploy. The real constraint is rollback: once 018 is applied, a Vercel instant rollback to a pre-8b build breaks every public form until 018's one-line GRANT is run. So 018 waits until a rollback is unlikely.
  (h) **A rename is an unpublished change.** With a customized brand name, a rename leaves the schema unchanged, so the studio used to show the form as current with no Republish, and the public title stayed old. The owner hydrate now reads `published_name` (`FORM_OWNER_COLUMNS`; RLS limits it to the owner's rows) into `FormRecord.publishedName`, and `hasUnpublishedChanges` is also true when `name ≠ publishedName`. Publish/Republish sets `publishedName = name` and writes `published_name = name`, which the trigger accepts. Ordinary saves re-send the cached old title, which it ignores. Writes carry `published_name` only after a hydrate has read the column, so a database without 017 (or a stale Data API cache) keeps loading and saving, with renames not compared. A backup restore mirrors the insert trigger (published rows go live under their own name). Local mode records `publishedName` on publish. Old records without it compare schemas only.
  Numbers: `FORM_LOOKUP_MISS_MAX` = 300 distinct unknown slugs per IP per 10 min (fixed window, integer env override like ADR-058). `noip` = 30. A scanner gets 300 probes per 10 min per IP, which is 43,200 per day. With N live 8-digit forms, one find takes about 90,000,000 / N probes: about 350 days per IP at today's 6 live forms, about 2 days per IP at 1,000 forms, and about 30 minutes for a 100-IP botnet at 1,000 forms. Before, the only limit was Data API throughput. A venue with 300 opens and 30 typos uses 30 of its 300.
  Verified:
- Unit: `tests/submitResponse.test.ts`, `tests/publicForm.test.ts`, `tests/slugOracle.test.ts` and `tests/publishedName.test.tsx`.
- On a throwaway branch, `scripts/check-slug-oracle.ts` ran the real Function against 017. 17/17 scenarios passed (re-run with (h)'s trigger rule), among them:
  - 1,000 random slugs from one IP: 301 × 404, then 699 × 429, and a real slug is 429 too.
  - Denials and 200 hits write nothing.
  - 300 opens, 30 typos and 300 scans of one dead slug: no 429.
  - 400 misses on 32 connections store exactly 300.
  - Unlock scanning is throttled the same way.
  - A locked form returns the published title after a live rename, and a forged `published_name` is ignored.
  - A rename-only save keeps the old title; `published_name = name` on a live row moves it; on a draft it is pinned.
  - Old-bundle RPC calls work through the overlap with the published title.
  - 018 gives both Data API roles 42501, and its rollback GRANT restores access.
    Latency: DB cost per call (1,000 calls in a DO block): `get_form_by_slug` hit 0.059 ms, lookup hit 0.029 ms, miss 0.164 ms, denied 0.018 ms. Warm network legs from a laptop to us-east-2 (p50 of 30): auth host 84 ms, Data API preflight 102 ms, Function GET 97 ms. A first scan was ~3 legs (≈290 ms here, ≈750 ms at a 250 ms cafe RTT) and is now 1 (≈100 / ≈250 ms). A reload in the same tab was already 1 leg (cached token and preflight), so it doesn't change. The in-process app adds ~4 ms over the raw statement.
    Alternatives:
- A same-origin Vercel `api/` route. Rejected. It needs its own path to Postgres: a Data API call with a new server key held by Vercel (the ADR-051 pattern), or a DB credential in Vercel, which ADR-051 rejected. It also puts a Vercel cold start and a cross-region hop (iad1 → us-east-2) on the fill path. Its one real win, reusing the page's connection, is matched by a preconnect.
- Charging every lookup, or hits too. Rejected. That is the lever ADR-048 refused: one crowd scanning one QR would pay for viewing.
- Counting misses without de-duplication, or with one marker row per (IP, slug). Rejected. The first trips on one dead QR. The second writes a row per distinct miss (a 100-IP botnet ≈ 4 M rows a day); one bounded array per IP holds the same information.
- Revoking the RPC in 017. Rejected: it breaks a SPA rollback and races the promote.
- Using `brand.name` as the published title. Rejected: it is the brand, not the form's name, and changing the gate's heading would be a product change.
  Consequences / risks:
- A prankster behind a shared IP can pause form loading there for up to 10 min with 300 unknown slugs (Caleb accepted this, 2026-09-28). Every other network is unaffected.
- If Neon stops sending `X-Forwarded-For`, 30 distinct misses anywhere pause form loading for everyone who shares `noip`. This fails closed, as ADR-058 does for submits, and logs loudly.
- Every form view is now a `submitresponse` invocation. Neon allows 100 concurrent invocations per account, shared by all three Functions. A lookup is ~20–50 ms of wall time, so that is roughly 2,000 lookups/s. A 300-person venue scanning over 2 min is ~2.5/s (≈0.1 concurrent). But a flood against any Function (already possible via submits) now also stalls form loading, which used to run on the Data API. The first view after the isolate idles pays the pg pool's TLS connect.
- Over budget, a page load can make two requests: the prefetch fails, the memo clears and PublicFill retries (ADR-048's retry rule). Both are denied without writes.
- The 4 legacy word slugs can be guessed from a dictionary, under the same budget.
- ~~A rename while the brand name is customized leaves the schema unchanged, so the studio offers no Republish.~~ Fixed by (h) before shipping.
- The studio now reads a column 017 adds, so apply 017 and then refresh the Data API schema cache (`neonctl data-api refresh-schema`) before the SPA ships. Without the refresh the SPA still works; it just doesn't compare names.
- 017 must be applied before the new `submitresponse`, or op=form answers 503 and unlock answers 503. The new SPA needs the new Function, or the fill page says "not available". Deploy: 017 → submitresponse → SPA → (24 h) 018. Rollback reverses it, and 017 carries its own rollback SQL.
  Revisit when: Neon or Vercel offer an edge limiter keyed on the client IP, invocation limits bite, owners get custom slugs (a dictionary oracle), or a typo lockout is reported.

## ADR-062 — Studio mobile layout: compact bar, bottom sheets, one-pane editor

Date: 2026-09-29
Status: accepted (2026-09-29) — Caleb reviewed the preview and approved the merge
Context: On an iPhone the studio rendered wider than the phone. At 375 px the dashboard reported `innerWidth` 444 offline and 506 in production (`visualViewport.width` 375); the editor reported 823 and the preview page 557. Cause: the studio header is a single flex row. Its lead (brand + crumbs) and trail (refresh, bell, the page's `rightSlot` buttons, Sign out, theme toggle) had no `min-width: 0` or wrap, so on a phone the trail ran past the right edge. The studio wrapper sets `overflow: visible` on purpose (publicChrome.css, so the sticky header works), so nothing clipped it, and mobile browsers widen the layout viewport to fit overflowing content. Every `position: fixed` element (FABs, toasts) and every percentage width then laid out against the wider viewport; the editor's fixed rail columns (300 + 360 px) would have overflowed on their own too. Beyond the overflow, the studio had no phone design: 36 px targets, hover-only outline actions, 13–15 px fields (iOS zooms the page on focus), `100vh` heights, side-panel and centered-modal patterns, and a three-pane editor squashed to 375 px. The Responses page (ADR-055) was the one exception: `usePhone()`, a ⋯ menu and 44 px targets. The brief is silent on studio layout (ADR-018).
Decision:

1. **Fix the header at the source, at every width.** Header.tsx's groups became `.slate-header-lead` (`flex: 1 1 0; min-width: 0`, crumbs truncate with an ellipsis) and `.slate-header-trail` (`flex: none`). From 1180 px down the editor header drops its autosave label and ⌘ button, and from 1023 px down the content gutter is 24 px, so 720–1023 px fits without a phone layout. There is no `overflow-x: hidden` on `body` or the wrapper: it would hide the next regression instead of preventing it, and hidden overflow on the wrapper breaks the sticky header.
2. **One breakpoint.** Phone = `usePhone()` from `responses/hooks.ts` (≤ 719 CSS px, scaled by the studio size zoom, ADR-045), the same one Responses already used. JS decides structure: AdminShell renders the phone chrome and marks `.slate-app--phone`. Portaled overlays live outside the shell, so their CSS uses `@media (max-width: 719px)`. At the 1.1×/1.2× studio sizes that media query can disagree with `usePhone()` between 720 and ~863 px; the overlays then keep their desktop form, which still fits.
3. **Phone chrome (`examples/_admin/mobile/`).** `AdminShell` takes an optional `phone` prop (`PhoneChrome`: `back`, `title`, `subtitle`, `menu`, `actions`). On a phone it renders `PhoneHeader` instead of the desktop header: back chevron or Slate mark, a one-line title with an optional second line, then refresh, the bell and a ⋯ button. The ⋯ opens a bottom sheet (focus-trapped, scroll-locked, Esc and backdrop close) with the page's items, then Settings, Light/Dark mode, Send feedback and Sign out (cloud only), and the signed-in email. The Settings and Feedback FABs are not rendered on phones. `FeedbackButton` gained `trigger={false}` and `openFeedback()` (a window event), so the dialog still works from the sheet. `actions` render in a fixed bottom action bar (48 px buttons, safe-area padding); the page content pads for it.
4. **Per screen.** Dashboard: lockup bar; Build with AI + New form in the action bar; empty-state copy says "below" instead of "top right" on phones. Editor: back to Forms, form name, and a second line with publish state (a 6 px dot, never a pill, standing decision) and save state; ⋯ holds Test the form, Responses, Undo, Redo (phones have no ⌘Z); the action bar holds Share, plus Publish/Republish (the ADR-060 ignition button) when there is something to push. Preview: "Test run" bar, the note hidden, the frame fills the screen. Settings: back closes Settings. Responses: back to Forms with the form name in the bar (its toolbar's duplicate name line is hidden); its own ⋯ is unchanged.
5. **Editor: one pane at a time.** `EditorLayoutShell` takes `phoneTab`; on phones it renders a sticky segmented control (Outline · Question · Preview, where "Question" reads "Welcome"/"Ending" for those screens, roving arrow keys) and only the active pane. Only the active pane is mounted, so a hidden preview can never take focus and raise the iOS keyboard. Tapping a question, adding one or tapping a schema issue opens the Question tab. Outline and Question flow with the page (so the URL bar can collapse); the preview gets a fixed dvh-sized frame. In the Outline, a finger on a row scrolls: only the grip starts a drag (rows used to be `touch-action: none`), and the current question's move/duplicate actions stay visible, because hover never happens on a phone. The add-question palette is a bottom sheet. _Amended 2026-10-04 (QA pass, SCROLL-9; accepted 2026-10-05 with ADR-070):_ on a phone the grip lifts the card after the finger rests on it for 250 ms; a finger that moves first is scrolling (the grip is `touch-action: pan-y`), so a swipe that starts on a grip no longer reorders. A mouse, and touch in the desktop layout, still drag at once.
6. **Sheets and dialogs.** Under 720 px, `.slate-dialog`, the Share panel and the shortcuts dialog are bottom sheets (full width, 20 px top radius, `max-height: 100%` of the backdrop with inner scroll, safe-area padding), with actions stacked full width, primary on top. Build with AI is full screen. The bell panel spans the width under the bar. Toasts span the width above the action bar and the home indicator.
7. **Platform rules.** Tap targets ≥ 44 px (buttons, icon buttons, tabs, outline actions, sheet rows 52 px). Studio fields are ≥ 16 px under 720 px and on coarse pointers (iPads), so iOS never zooms on focus. The rule excludes a previewed form's own inner wrapper, and it is `!important` because publicChrome.css's field selectors carry long `:not()` chains. `100dvh` everywhere the studio sized to the viewport (with a `100vh` line first as a fallback). The studio bundle adds `viewport-fit=cover` to the viewport meta at mount (`mobile/viewport.ts`) and pads bars, sheets, gutters and FABs with `env(safe-area-inset-*)`. The respondent bundle never loads it, so public forms keep the browser's own safe-area handling.
8. **Tokens and motion.** New tokens: `--m-*` layout tokens in mobile.css and `--chrome-scrim` in slateChromeTokens.css; mobile.css has no colour literals (a test enforces it). Sheets rise 24 px and the action bar slides up only inside `prefers-reduced-motion: no-preference`; everything else is the static end state (ADR-059/060 pattern). Delight motion is untouched.
9. **/motion** (dev gallery): its selects, buttons and tabs are 16 px / 44 px on phones and touch.
   Alternatives:

- `overflow-x: hidden` (or `clip`) on `body` or `.slate-app`. Rejected as the fix: it hides the overflow instead of removing it, cuts off whatever overflowed, and `hidden` breaks the sticky header.
- A pure-CSS phone layout that restyles the desktop header's `rightSlot` into a menu. Rejected: each page's `rightSlot` mixes status text, pills and buttons, and CSS can't move them into a sheet with focus management. Each page names its phone actions instead.
- A separate mobile route or app. Rejected: two UIs to keep in sync.
- Keep all three editor panes mounted and hide two. Rejected: the hidden preview's focus timers could grab focus and open the keyboard, and it costs a Form render per keystroke.
- `viewport-fit=cover` in index.html. Rejected: it would change the public fill page, which is already fine.
  Consequences: Phone users get Settings, Feedback, theme and Sign out one tap deeper (in ⋯). The editor on a phone shows one pane at a time. The 720–1180 px editor header no longer shows "Saved 3:56 PM" or the ⌘ button. Keyboard shortcuts still work. Prettier reformatted a few touched files (whitespace only). Verified: `tests/mobileShell.test.tsx` (10 tests: phone bar, ⋯ sheet, feedback from the sheet, desktop unchanged, editor tabs, viewport meta, CSS guards) and `tests/e2e/mobileLayout.spec.ts` (Playwright with touch emulation at 360/375/390/430 px: dashboard, editor tabs, Responses, Settings and Preview all have `scrollWidth === innerWidth === width`; it fails on main with 444). A scripted sweep of 24 studio screens in light and dark at 375 and 390 px, plus 720/768/1024/1280 px, found no overflow.
  Revisit when: the studio gets a real tablet layout (two panes at 720–1023 px), the Share panel gets a new layout (ADR-060), or the studio becomes installable (standalone mode makes the top safe area non-zero, and the bar already pads for it).

## ADR-063 — Question catalog expansion: options first, on-demand field UIs, Wave A

Date: 2026-09-29
Status: accepted (2026-09-30) — Caleb said "ship" for Waves A and B
Context: Owners are local service businesses. Their respondents are mostly on phones, on cafe Wi-Fi, arriving from a flyer QR. The ideas list (2026-09-24) has four waves of new form options. Wave A: "Other: \_\_\_" on choices, flyer source tracking and prefill from the link, closing a form on a date or after N responses, scale styles (stars, faces, a slider), a number stepper, time of day and date ranges, and a cleaner Add-to-form palette. Later waves add real new types (address, signature, pin-the-spot, voice note, availability grid, sign-up slots, …). Brief §5 (question types) is frozen and the engine budget is < 50 kB gzip (brief §2.9). Every new type or option has to reach about fifteen surfaces: the type union, validation, `useFormState`, the renderer, keyboard nav, the studio palette and inspector, outline icons, schemaCheck and the portable-schema sanitizer, the server's answer clamp, Responses (Inbox, Summary, table, CSV), backup, Build with AI, piping/logic/scoring, 12 themes, the phone layout (ADR-062) and delight motion (ADR-059/060). Wave A has to set the pattern so the later waves drop in without growing the core bundle or skipping a surface.
Decision — the architecture:

1. **Options before types.** A new variant of an existing answer (stars vs numbers, stepper vs box, date + time, "Other") is an option on the existing type, with the same stored answer shape. Only a new answer shape is a new type. The type union is unchanged (22 types; brief §5 untouched), and every Wave A answer fits the server's shapes (`string`, `number`, `string[]`, `Record<string, string | string[]>`) and the client's `answerShape` normalizer as they were.
2. **On-demand field UIs (`src/components/questions/lazyFields.tsx`).** Heavier field UIs live in `src/components/questions/ext/*` and load with `React.lazy`. `extFieldKey(question)` says which UI a question needs (or null for its core field); `QuestionRenderer` asks it first. Every ext field takes one prop contract, `ExtFieldProps` (question, answers, value, onAnswer, onCommit, onAdvance, onType, ping, file-upload hooks). `<Form>` preloads the chunks the schema needs on mount, so they land while the welcome screen is up. Until one lands, the question shows its title and a quiet placeholder of the same height; if it fails (offline), a Retry button, never a blank form. Adding a UI is a key, a loader and a line in `extFieldKey`. Wave A's: `scale-styled`, `number-stepper`, `date-extended`, and `file-upload` (the existing FileUploadField moved behind the registry unchanged, which alone saves 4.7 kB gzip from every form without a file question).
3. **Code splitting in the package.** tsup builds with `splitting: true` (ESM and CJS), so the ext fields ship as separate chunks. `npm run size` (`scripts/engine-size.mjs`) measures the engine as the consumer's initial load: `index.js` plus its statically imported chunks, gzip -9, unminified as published, with each on-demand chunk listed. The budget applies to that figure.
4. **A coverage guard.** `tests/catalogCoverage.test.tsx` keeps one sample question and answer per type (a `Record<QuestionType, …>`, so a new type is a compile error there) and checks each type has a studio label, a palette entry and an icon, validates, formats (engine piping and Responses), passes the server clamp, is offered to Build with AI (welcome/thanks excepted), and survives the portable-schema sanitizer with its options. `TypeIcon`'s map is keyed by the type union too. AGENTS.md's "How to add a question type" now lists every surface.
5. **Per-type server clamp.** `sanitizeAnswers` calls `clampForQuestion(question, value)` (`answerShape.ts`) after the generic clamp: numbers, scales and NPS must be finite numbers (numeric text becomes a number); date strings ≤ 40 characters; typed Other text ≤ 500 characters, one typed entry per list. New types add a branch here.
   Decision — Wave A:
6. **"Other: \_\_\_"** (`allowOther`, `otherLabel` on single/multi choice, dropdown and picture choice). Storage follows Google Forms: the typed text is stored in place of an option value, so answers keep their shape. Text that names an option (its value, or its label ignoring case) is stored as that option. `OTHER_VALUE` (`'__other__'`, exported) means "picked Other" in a condition and is never stored. Once Other is picked, its text is required. Other takes the next letter shortcut after the options. Picture choice gets a pencil tile; the dropdown gets an `Other: “…”` row that fills from what was typed in the search box. Summary groups every typed answer into one Other bar and lists the typed values under the owner's own Other label; Inbox, table and CSV show `Other: text`. Scoring gives typed text no points. schemaCheck warns when a condition tests Other on a question that no longer offers it (`other_off`).
7. **Source tracking and prefill from the link.** The flyer link never changes (`/forms/{slug}`); everything is an extra query parameter. `src` and `utm_source|medium|campaign|term|content` go to `meta.hiddenFields` (already capped by the Function's `sanitizeMeta`). Any other parameter can prefill a question only when the owner turned on "Fill from link" and named it (`prefillKey`, `^[A-Za-z0-9_-]{1,40}$`, not a reserved name). The value is coerced to the question's shape and must pass that question's validator, or it is ignored; consent, files, rankings and grids are never prefillable; the respondent still sees and can change every prefilled answer. Share → Tracked links names a source ("Mailbox flyer" → `?src=mailbox-flyer`) and switches the link and QR (in the saved QR style) to it; the main link is one tap away. Generated links carry `src` only, never an answer. The names live in `forms.tracked_sources` (below), studio-only. Responses gets a Source column, fact and filter; Summary a By-source chart (Direct = no source); CSV a Source column after Score.
8. **Closing a form** (`closes_at`, `max_responses` 1–10,000, `closed_message` ≤ 500, migration 019). Enforced by the server, live the moment it's saved, with no Republish. The public lookup (op=form and unlock) returns `closed: { reason: 'date' | 'full', message }` with no schema, in the same statement it already ran. The fill page shows "This form is closed" (plus the owner's message) before anyone starts. Closed wins over the password gate, so no one types a password to learn it's closed. The Function's gate refuses a past `closes_at` before any rate charge (410). The insert goes through `insert_public_submission`, which re-checks the date, and when a cap is set takes a per-form transaction advisory lock (87123003), counts live responses and refuses at the cap (409). So the cap is exact under concurrent submits, and forms without a cap never lock. Someone mid-fill when it closes sees the closed screen with "It closed before your answers were sent." Trashed responses don't count, so trashing junk frees a spot. The count uses the partial index `submissions_form_live_idx (form_id) where deleted_at is null`. Studio: a one-line Closing row in Share (Open · Close now · Schedule, or Closed · Reopen), a Closed badge on the dashboard and editor, and the Live dot hidden while closed. A closed form's lookup never carries its schema.
9. **Scale styles** (`display: 'numbers' | 'stars' | 'emoji' | 'slider'`, `sliderIcon`). The answer is the same number. Stars and faces are a radiogroup with roving focus, arrow keys, digits and a hover preview; faces are drawn SVG whose mouth and brows follow the value (no emoji font, so every phone draws the same faces). The slider is a native range input for screen readers and keyboards, starts untouched (no answer until moved, so "required" still means something), and its face or stars react as it moves; Enter confirms. The inspector suggests 5 points when stars or faces go past 7. All motion sits behind ADR-059's reduced-motion gate.
10. **Number stepper** (`display: 'stepper'`, `step`, `prefix`/`unit` for both styles). A spinbutton with 56 px −/+ buttons, hold-to-repeat (accelerating), stopping at min/max (aria-disabled, so a held button stops cleanly). Prefix/unit (e.g. `$`, `people`) are shown beside the field and in Responses; CSV keeps the raw number.
11. **Date and time** (`includeTime`, `range`). Answers are strings: `YYYY-MM-DD`, `YYYY-MM-DDTHH:MM` (local wall time, no zone), and `start/end` (ISO 8601 interval) for a range. Validation checks each part against min/max and that the end isn't before the start. Time entry is hour/minute segments, with AM/PM on month-first (US) forms; typing `9` guesses 9 AM and `4` guesses 4 PM (business hours). Plain dates stay ISO in exports as before; times and ranges read naturally in Responses.
12. **Add-to-form palette.** All labels left-aligned, wrapping under themselves; the Unicode glyphs (☏ ⇪ ◈, some rendered as emoji or tiny) replaced by `TypeIcon`, one 16 px line icon per type in the Responses icon style (1.6 stroke, `currentColor`). No icon library.
13. **Build with AI** can set the new options (`allowOther`, number `display`/`unit`/`prefix`, scale `display`, date `includeTime`/`range`); the generator's schema and prompt name them and the mapper validates them. Prefill keys and close settings are never generated.
    Numbers:

- Engine initial load, unminified gzip -9 (as published): **41.0 → 43.4 kB** of the 50 kB budget; minified + gzip 31.9 → 35.1 kB. Without the registry it would be 54.9 kB (over budget). On-demand: DateExtField 3.1, FileUploadExt 4.7, NumberStepperField 2.5, ScaleStyledField 3.3 kB gzip. `styles.css` 17.9 → 20.4 kB gzip.
- Public fill page (respondent critical path, JS static closure of the page, publicApp and PublicRespond): 221.5 → 227.7 kB gzip JS (+2.8 %), CSS 15.6 → 16.1 kB. It is 19 files instead of 12 (Vite split shared chunks out of the old ones); they are preloaded together.
- 019 on a branch copy of production: live count of 20,000 responses is an Index Only Scan, 2.37 ms, 0 heap fetches.
  Verified:
- Unit: 1,145 tests (984 before), among them `otherChoice`, `prefill`, `dateValue`, `extFields`, `formClose`, `waveAStudio`, `publicFillWaveA`, `sharePanelWaveA`, `inspectorWaveA`, `catalogCoverage`, plus snapshot, schemaCheck, piping, CSV, AI and sanitizer updates. Existing snapshots are unchanged.
- `scripts/check-form-close.ts` on a throwaway branch drove the real Function: 26/26. Columns and constraints; RLS (the owner can set them, another account can't, anonymous reads nothing); `anonymous` and `authenticated` get 42501 on `insert_public_submission`; open/closed-by-date/full lookups; 410 with nothing stored or charged; reopening by moving the date; **30 concurrent submits at a cap of 10 stored exactly 10** (20 × 409); trash frees a spot; locked + closed; the per-type clamps; the index plan; submit latency p50 408 ms without a cap vs 385 ms with one (laptop → us-east-2, so the lock adds nothing measurable); the rollback block and re-apply.
- A second throwaway branch served the real Function locally to the real fill page: prefill from the link, an Other answer, a stepper answer stored with `meta.hiddenFields = { src: 'mailbox-flyer' }` and nothing else, the closed-by-date screen with the owner's message, the full screen, and a cap reached mid-fill (409 → closed screen). Both branches were deleted.
- Visual pass: every new option in the editor and on the fill page in classic, swiss and constellation, at desktop and 375 px, light and dark, with and without reduced motion, plus spot checks in terminal, memphis, bloom, midnight, editorial and riso. A scripted sweep rendered all 13 Wave A variants in all 12 themes, light and dark (312 renders) at 375 px: no horizontal overflow, every on-demand field ready within 1.2 s on the dev server, console clean. `tests/e2e/mobileLayout.spec.ts` passes (4/4).
  Alternatives:
- New types for each variant (`star_rating`, `slider`, `stepper`, `datetime`, `date_range`). Rejected: each would need its own shape handling on every surface and in stored data, for answers that are already a number or a date string; switching style would lose answers.
- Storing Other as `{ other: text }` or a sentinel plus a sidecar field. Rejected: it breaks the answer shape the server and every export accept, and old bundles would drop it. The cost is the ambiguity rule in (6).
- Allowing a small overshoot on the cap (count without a lock, or an approximate counter). Rejected: "20 spots" has to mean 20 for sign-ups. The lock is per form and only on capped forms; the concurrency test shows no measurable latency.
- Closing through the published schema (Republish to close). Rejected: owners close forms in a hurry, and a Republish would also push unrelated draft edits.
- Keeping tracked sources in the schema or localStorage. Rejected: they'd go public with the schema, or stay on one device.
- An icon library for the palette. Rejected: new runtime dependency for 22 small icons.
  Consequences / risks:
- `pipe()` now renders choice labels, yes/no, dates, number prefix/unit and typed Other text when `<Form>` passes the questions (it always does). A form that piped a choice's raw value into a title now shows the label. It's a beta and the label is what the respondent picked; noted here instead of in MIGRATION_NOTES.
- `file_upload` renders a one-frame placeholder before its chunk arrives (preloaded on mount, so usually never seen). Two tests were updated to await it.
- A typed Other answer that matches an option label is stored as that option; one that matches no option but looks like an old option value (after an owner renamed or removed it) shows as Other in Summary.
- A capped form serializes its submits (one insert at a time per form). At a few milliseconds per insert that is still hundreds of submits a second per form, far above a flyer crowd.
- A submit refused as full still counts against the rate limit (the charge comes before the insert); a date close is refused before charging. The fill page shows a full form as closed up front, so only people mid-fill (or scripts) get there.
- The studio reads and writes four new columns: apply 019 and refresh the Data API schema cache before the SPA ships. Without them (or before the refresh) the SPA still loads and saves, and Share hides Closing and Tracked links, so an owner never sets something that would vanish on reload or go unenforced (the optional-column pattern from ADR-061(h)). Saved values are clamped to 019's constraints, so a hand-edited backup can't fail a save.
- Local mode (offline dev, and Vercel previews, which have no Neon variables) still shows Closing and Tracked links so they can be reviewed, but nothing there enforces a close and a `/forms/` link doesn't resolve. Production always runs in the cloud. Hiding them locally, like the password row, is a one-line change if that's preferred.
- New public API (additive, minor): `OTHER_VALUE`, `ScaleDisplay`, `NumberDisplay`, `<Form prefill>`, and the new question options.
  Deploy: 019 (then `neonctl data-api refresh-schema`) → `submitresponse` → SPA. The new Function needs 019 (its lookup reads the columns and it inserts through the function); without it, form loads and submits fail. The SPA should follow the Function so an owner can't set a close the server doesn't enforce yet. Rollback reverses the order: an SPA rollback is safe at any time (old SPAs ignore the columns); the old Function works with 019 applied (it ignores the columns, so closes stop being enforced); 019's own rollback block runs only after the Function is back on its old build, and loses close settings and tracked-link names (responses and their `src` are untouched).
  Revisit when: Wave B–D types land (each adds a registry key, a clamp branch and a coverage sample), owners ask for per-source Summary tabs or UTM builders, a capped form sees real contention, or owners want a waitlist instead of "full".
  Addendum (ADR-064): Wave B follows this pattern; picture choice, ranking and matrix also moved behind the registry, unchanged, to keep the core at 48.0 kB.
  Addendum (ADR-066): `insert_public_submission` also takes lock 87123003 for a form with sign-up slots and refuses a full slot (`slot_full`); its result gains `full_slots` and `slots_left` (the cap check is unchanged, and the Wave A–C Functions' two-column query still works).
  Addendum (ADR-070, review fix SRV-1): item 5's "one typed entry per list" is now "each entry once": a list from a page holding an older schema can carry an option removed since beside the typed Other, and both are kept as text (500 characters each).

## ADR-064 — Wave B: instant estimate, package cards, contact, address, signature

Date: 2026-09-30
Status: accepted (2026-09-30) — Caleb said "ship" for Waves A and B
Context: Wave B of the question catalog (ADR-063) is the "headline" wave for local service businesses: an instant estimate on the Thank You screen, package cards on single choice, and three new answer shapes — a contact block, an address with a service-area check, and a signature. Respondents are on phones, often on cafe Wi-Fi, arriving from flyers. Two things are new in kind: an owner has to be able to trust a price the browser computes, and three answers are groups of parts rather than one value. The engine was at 43.4 kB of its 50 kB budget. Brief §5 stays frozen; this ADR records the extension, following ADR-063's recipe.
Decision — the estimate:

1. **Price sits beside scoring, not inside it.** Options get `price` (+ `priceMax` for a range), number questions `unitPrice` (+ `unitPriceMax`, answer × unit), and `schema.estimate` holds the form-wide settings (`currency`, `base`/`baseMax`/`baseLabel`, `label`, `disclaimer`, `breakdown`). An ending shows it with `showEstimate`. ADR-016's `score` is one client-side number for quizzes; an estimate is money — a range, a currency, a breakdown, quantities — and has to be recomputed by the server. Folding it into `score` would have made every quiz form "priced" and every price a trusted client number. Both can coexist (a quote form that also scores a lead).
2. **Whole cents, one algorithm, two copies.** `computeEstimateCore` (`src/logic/estimate.ts`) works on plain JSON in integer cents: the base, then each picked priced option (label = option label), then each number answer × unit price (label = the unit, else the title; `qty` kept). Totals floor at 0; prices clamp to ±10,000,000; a quantity must be > 0, ≤ 100,000 and inside the question's `min`/`max`, or it adds nothing (a 0 on a stepper is no line, not "$0"); unpriced picks and typed Other add nothing; 40 lines are kept, every priced answer still counts. The Function folder deploys alone, so the section between `shared with the server (keep identical)` markers is copied byte for byte into `neon/functions/submit-response/estimate.ts`; `tests/estimate.test.ts` compares the text and runs both on 500 random schemas and answers (junk included).
3. **The stored number is the server's.** `submitresponse` recomputes the estimate from the **published** schema and the answers it kept after clamping, and stores it as `meta.estimate` `{ low, high, currency, lines }`. `sanitizeMeta` already dropped unknown keys, so a client `estimate` never survives, and answers to questions not in the published schema never reach it. No column, no migration. The engine also puts the same object in `SubmitMeta.estimate` (public API, additive), which the studio's own test runs (preview, portable links, local mode) store as is — that's the owner's own browser. The studio re-validates stored estimates on load (`normalizeEstimate`: finite, capped, 3-letter currency, ≤ 40 lines).
4. **The reveal waits for the confirmation** (ADR-059: celebration on submit success, not on reaching thanks), so the respondent sees the estimate at the moment the owner has it. It lives in its own chunk (`EstimateReveal`, 1.2 kB), preloaded on mount when an ending shows it, with the plain line "Your estimate: $2,400 – $3,100" as the Suspense and error fallback — never a blank. Motion: the card rises in, low and high count up over 0.9 s (easeOutCubic, whole units until the last frame), lines stagger in, the small print fades in last. The true figure is screen-reader text; only an aria-hidden copy animates. Calm motion shows the final numbers at once. `{{estimate}}` pipes the same text into any copy.
5. **Responses:** the Inbox reader shows an Estimate fact and, with two or more lines, the breakdown; the Summary's expanded row too. The Summary gets an "Instant estimates" card (count, average of midpoints with the ADR-060 count-up, lowest-to-highest range, the total as a rough pipeline) in the newest response's currency. CSV gets `Estimate low (USD)` / `Estimate high (USD)` after Score, only when some response has one.
6. **Editor:** "Add Prices" on option lists shows `$ [low] to [high]` inputs without writing $0 anywhere (Remove Prices strips them); numbers get a "Price per unit" section; the Thank You inspector has an "Instant estimate" section (show on this ending, currency, base and its line label, heading, small print, breakdown) that edits `schema.estimate`, and warns when nothing is priced. The canvas previews the reveal with sample answers (first priced option of each question, one unit or the minimum).
   Decision — the other four:
7. **Package cards** are `display: 'cards'` on single choice (ADR-063's options-first rule): same stored option value, so switching style never loses answers. Options gain `features` (≤ 6 shown) and `badge`. Each card is a `.slate-choice` button underneath, so every theme's choice look (surfaces, selection, Swiss inversion, decoration backdrops) carries over; card classes are `slate-pkg*` because the studio already styles `.slate-card` and the preview is nested inside it. Radiogroup semantics, letter keys and the commit beat as on the list (the other cards step back); "Other" works. Prices use the form's currency (passed to on-demand fields as `currency`). Phones stack the cards; wider screens lay them out 210 px+ each; a range breaks only at its dash.
8. **Contact info** (`contact_info`) — name, email, phone as one question, each `required | optional | off` (default name + email required, phone optional). The inputs sit in a real `<form>` with `autocomplete` `name` / `email` / `tel`, matching `type` and `inputmode`, `name` attributes and `enterkeyhint`, so iOS offers the respondent's own card and fills all three at once. Enter moves to the next part, then submits; one message per part. The phone is stored as E.164 when it parses (the same lazy `libphonenumber-js` as the phone question, ADR-006) and refused when it doesn't. Stored as `{ name?, email?, phone? }` — only filled parts. It names the respondent and gives the Reply address in Responses, pipes as the name ("Thanks, Ada!"), and splits into Name / Email / Phone columns in CSV.
9. **Address** (`address`) — street, unit (`line2`, default on), city, state / region, ZIP / postal, optional country; `format: 'us' | 'international'` (US: State + 5-digit ZIP on a number keypad; international: region optional, alphanumeric postal code). Autofill tokens follow the HTML spec: with the unit line, `address-line1` + `address-line2`; without it, one `street-address` line (the brief's list mixed the two sets, which the spec forbids). The country is free text, so `country-name`, not the code-only `country`. No lookup service (held back for a paid key). Stored as `{ street, line2?, city, region?, postal, country? }`. An optional address may stay blank; once started it must be complete.
10. **Service area** — `serviceArea: string[]` of ZIP codes or prefixes ("93101", "931", "931\*"), normalized (uppercase, no spaces or dashes) and prefix-matched. A condition tests it with the sentinels `IN_AREA_VALUE` / `OUT_OF_AREA_VALUE` (exported), the same pattern as `OTHER_VALUE`: compared in `conditional.ts` against an `areaIndex` built from the questions, never stored. No ZIP yet, or no area, matches neither. The logic editor offers "Outside / Inside the service area" for such an address. The inspector's **Add an "out of area" ending** creates a Thank You screen gated on outside-the-area, placed before the other endings (the first visible ending wins, ADR-016), plus a jump to it from the address — existing logic only. The studio now lets an owner delete an extra ending (the last one stays). Responses flag "(outside service area)"; the Summary charts In area / Out of area with the ZIP codes listed (or ZIPs as bars without an area); CSV gets Street / Unit / City / State / ZIP (/ Country) / In service area. schemaCheck warns on an area condition without an area (`area_off`) and on entries that aren't codes (`bad_service_area`).
11. **Signature** (`signature`) — a canvas pad (finger, pen or mouse; `touch-action: none`; pointer capture; coalesced events), Clear (ink fades out, calm motion clears at once), optional agreement copy (`body`), and "Type your name instead" (`allowTyped`, default **on**: keyboard and screen-reader users can't draw) rendered in the platform's script face with `autocomplete="name"`. Strokes live as vectors in a fixed 500 × 200 box, so resizes, rotation and a theme switch repaint them exactly. Stored inside the answer as `{ path }`: `M x y` then `l dx dy …`, whole numbers, simplified (Ramer–Douglas–Peucker, ε 0.7 box units, raised until it fits) — a real signature is 0.3–4 KB; the cap is 8,000 characters, 80 strokes, 2,400 points. `{ typed }` for a typed name (≤ 100). "Required" means real ink: ≥ 40 units of stroke spanning ≥ 24 units; a dot or a tap is refused even on an optional pad. The encoder lives in `signatureEncode.ts` (pad chunk only); the strict parser is shared with the server (same byte-for-byte rule as the estimate), which keeps a path only if it parses exactly as the engine writes it — so no markup, no decimals, nothing outside the box can be stored — and drops `{ typed }` when typing is off. Responses redraw the path as an inline SVG in the studio's ink colour, only after the same parser accepts it; CSV says "Signed (drawn)" or "Typed: name". There is no PDF export of responses today, so nothing to render there.
    Decision — shared:
12. **Server clamps** (`clampForQuestion`): contact and address keep known parts only, trimmed and capped (caps shared with the engine and asserted equal in a test); signature as in (11). The client normaliser (`answerShape.ts`) already accepted `Record<string, string>`.
13. **On demand**: the contact block, address, signature pad, package cards and estimate reveal are new registry entries. To keep room in the budget, **picture choice, ranking and matrix moved behind the registry unchanged** (the file field's ADR-063 precedent); their tests now await the field, markup and snapshots are unchanged.
14. **Build with AI** can draft `contact_info`, `address` (service area only from ZIPs the user lists), `signature` (only when asked), prices on options and units, package cards (features, one badge) and an estimate ending — "never invent prices" is in the prompt, and the mapper only turns the estimate on when something is priced. New required fields in the flat grammar default through `withDraftDefaults`, so a draft generated before this deploy can still be revised.
15. **Portable schemas** (`sanitizeUntrustedSchema`) keep Wave B options only in known shapes (finite prices under the cap, ≤ 6 features × 80, badge ≤ 24, enum field modes, 2-letter country, ≤ 500 service-area entries, booleans, known `schema.estimate` keys).
    Numbers:

- Engine initial load (unminified gzip -9, as published): **43.4 → 48.0 kB** of 50. As first built it was 50.3 kB (over); 49.7 with the signature encoder moved into the pad's chunk; 48.6 with ranking and matrix behind the registry; 47.9 with picture choice too; 48.0 with the new public exports. On demand: ContactInfoField 2.1, AddressField 2.1, SignatureField 4.0, ChoiceCardsField 2.2, EstimateReveal 1.2, PictureChoiceExt 2.3, RankingExt 1.2, MatrixExt 1.4 kB gzip. `styles.css` 20.4 → 22.6 kB gzip.
- Public fill page (JS static closure of the entry, publicApp and PublicRespond, examples build): 228.3 → 234.1 kB gzip (+2.5 %).
- Server cost: the estimate for 20 priced questions and 80 picks takes ~5 µs; parsing a max-size signature ~30 µs.
  Verified:
- Unit: 1,285 tests (1,145 before), among them `estimate` (incl. the engine/server byte comparison and 500 random parity cases), `signature`, `contactAddress`, `waveBFields`, `submitWaveB`, `waveBStudio`, `inspectorWaveB`, `responsesWaveB`, and the extended `catalogCoverage` (new samples, on-demand keys, portable options).
- `scripts/check-wave-b.ts` on a throwaway branch (019 applied first, since Wave A isn't on prod yet) ran the real Function: 11/11. The lookup serves Wave B options as published; a forged client estimate is replaced by the server's; a quantity past the max prices nothing; contact / address / signature stored clamped; markup in a path dropped; typed-on-a-draw-only-pad dropped; a 7,906-character path kept whole and an 8,410-character one dropped with the rest of the response kept; an out-of-area address stored with a base-only estimate; no prices, no estimate; the owner reads the stored estimate through the Data API role. Submit p50 ~340–410 ms either way (laptop → us-east-2; the difference is network noise). The branch was deleted.
- Visual pass on the dev server in local mode: editor and fill page in classic, swiss and constellation, desktop and 375 px, light and dark, with reduced motion; the full flow (cards → stepper → contact → address → drawn and typed signatures → estimate reveal, and the out-of-area route) and the Inbox, Summary and CSV with the results. A scripted sweep rendered all five Wave B UIs in all 12 themes, light and dark, at 375 px (120 renders): no horizontal overflow, every on-demand UI ready within 0.7 s, console clean.
  Alternatives:
- Extend `score` into a price. Rejected (1).
- Store the estimate only on the client, or trust the client's number. Rejected: the owner reads it as a quote.
- A new `estimate` column. Rejected: `meta` is already per-response JSON the Function writes; no migration.
- Evaluating visibility on the server before pricing. Deferred: the browser only sends visible answers (ADR-005); a crafted request can add answers to hidden questions, but those answers are stored and shown too, so the estimate always matches what the owner reads. It would need the condition evaluator in the Function.
- Package cards as a new type. Rejected: same answer as single choice (ADR-063 rule).
- Contact info as three separate questions stitched by the studio. Rejected: iOS autofill fills one form at a time; one screen is the point.
- A `<select>` of countries / states. Rejected: autofill fills text reliably, and a 250-row list is heavy on a phone.
- Storing the service-area verdict in the answer. Rejected: the client would decide it; the sentinel is computed wherever it's needed from the ZIP and the owner's current list.
- Signature as an uploaded PNG. Rejected: needs the upload path and storage quotas (step 11), and a PNG can't be validated as "a signature" on the server. A data-URL image would be 10–50× larger.
- Smoothing stored paths with curves (`q`/`c`). Rejected for now: straight segments after RDP read fine at Responses size and keep the server parser trivial.
  Consequences / risks:
- New public API (additive, minor): `contact_info` / `address` / `signature` types and their answer types, `Option.price/priceMax/features/badge`, `NumberQuestion.unitPrice/unitPriceMax`, `SingleChoiceQuestion.display`, `ThanksQuestion.showEstimate`, `Schema.estimate`, `SubmitMeta.estimate`, `EstimateSettings`, `Estimate`, `EstimateLine`, `IN_AREA_VALUE`, `OUT_OF_AREA_VALUE`, `computeEstimate`, `formatEstimate`. `evaluate()` (internal) takes an optional area index.
- `is_empty` now treats an object answer with no filled parts (`{}`) as empty; before, any object was "not empty". Only matrix answers were objects, and an empty grid is empty.
- Picture choice, ranking and matrix show a one-frame placeholder if their chunk hasn't arrived (preloaded on mount, so usually never seen), like the file field.
- The estimate is only as current as the published prices: a respondent on an old page who picks an option since removed gets no line for it. That matches what the owner published at submit time.
- Estimates from before the new Function deploys, and from any path that bypasses it, simply have no `meta.estimate`; Responses show nothing rather than recompute from today's prices.
- A signature proves intent, not identity: no timestamp beyond `received_at`, no IP stored with it, no audit trail. Fine for booking an inspection; not an e-signature platform.
- Engine headroom is 2 kB. Wave C must lazy-load its UIs from the start and will likely move the dropdown behind the registry too.
  Deploy: no migration of its own; it needs Wave A's 019. Order: 019 → `neonctl data-api refresh-schema` → `submitresponse` (Wave A + B together) → SPA. The new Function is what stores estimates and validates signatures, so it should land before the SPA that lets owners add prices and signatures; an SPA that ships first still works (the Wave A Function stores the new answers through its generic Record clamp and drops `meta.estimate`, so Responses show no estimate until the Function lands). Rollback: SPA rollback is safe at any time (old SPAs ignore the new options and show the new answers as text); rolling the Function back to Wave A stops recomputing estimates (new responses have none) and reverts signature paths to the generic 10,000-character string clamp. Nothing to roll back in the database.
  Revisit when: owners ask for estimate-based endings (e.g. "over $5,000 → call us", sugar over a numeric condition on the estimate), per-line quantities on choices, tax, a signature audit trail or a PDF of a signed response, address lookup (the paid key), or the engine budget for Wave C.
  Addendum (ADR-065): Wave C moved the dropdown, and the plain date, number, phone, website, consent and NPS fields, behind the registry too, unchanged.

## ADR-065 — Wave C: swipe cards, pin the spot, voice notes, location, photo checklists, availability

Date: 2026-09-30
Status: accepted (2026-09-30) — Caleb said "ship it" for Waves C and D
Context: Wave C of the question catalog (ADR-063) is the "on the spot" wave for local service businesses: respondents on phones, often on cafe Wi-Fi, arriving from a flyer, asked to show and tell — swipe through styles, mark where the leak is, say what's wrong, share where the job is, take the photos a crew needs, and paint when they're free. Four things are new in kind: device APIs (camera, microphone, location) on an anonymous page; answers the server must re-derive rather than trust (an "inside the service area" verdict, pins, time slots); an owner-uploaded image that anonymous respondents must see; and file-bearing answers beyond `file_upload`. The engine was at 48.0 kB of its 50 kB budget. Brief §5 stays frozen; this ADR records the extension, following ADR-063's recipe.
Decision — options first (ADR-063):

1. **Swipe cards are options, not types.** `display: 'swipe'` on `picture_choice` (with `multiple: true`) is a card stack whose answer is the same list of picked values the grid stores — the liked cards — so switching styles keeps answers; a single-select picture choice stays a grid (schemaCheck `swipe_single`). `display: 'swipe'` on `yes_no` is one "this or that" card holding the question; the answer is still `'yes' | 'no'`. Per-card yes / no as a `Record` was considered and rejected: it is a new answer shape for the same question, and "liked" is what owners chart. Summary shows a like rate per card, counting everyone who finished the deck (an empty list is an answer: "none of these").
2. **Swiping is never the only way.** ✕ / ♥ buttons (60 px), ← / → keys, Undo, and Y / N on the yes / no card; decisions are announced (`aria-live`), the deck is `aria-roledescription="card stack"`. Letter keys don't pick swipe cards (`useKeyboardNav`). The card follows the finger (direct manipulation), tilts, stamps LIKE / NOPE and flings off (WAAPI, 300 ms, with a 420 ms backstop so a throttled tab never holds a decision); calm motion keeps the follow, drops the tilt and the fling. A finished fling parks its end state inline, so the question hand-off copy (ADR-059) never shows the card back.
   Decision — five new types (new answer shapes):
3. **Pin the spot** (`image_pin`): `image`, `imageAlt`, `maxPins` (1–10, default 3), `notes` (default on). Stored as `{ pins: ['x,y', …], notes?, img? }`, x / y fractions of the photo from its top left, at most 4 decimals. Tap to drop a numbered pin (a drop-and-ripple beat), drag to move; without a pointer, arrows move a crosshair and Space drops, a focused pin moves with the arrows and Delete removes it. `img` is an 8-hex FNV-1a key of the published photo, stamped by the server, so Responses can say "placed on an earlier photo" after the owner swaps it.
4. **The owner's photo rides in the published schema.** Today every published image reaches respondents inside the schema — picture choice and the logo as `https:` links, the logo also as a small `data:` image (ADR-053); studio `draft/` uploads are owner-only by design (every storagesign read needs the owner's Bearer, ADR-046/058), so serving one to anonymous respondents would need a new public read path (and a lock-token check, and a per-load Function call). So the studio's "Upload a photo" runs the usual image pipeline with a new `pin` profile (HEIC → JPEG, 1,200 px, ~110 KB) and stores a `data:image/jpeg` URL in the question; an `https:` link works too. The engine renders only what `safeImageSrc` accepts (`https:`, same-origin, base64 PNG / JPEG / WebP / GIF up to 200,000 characters). Portable links leave uploaded photos out (the portable reader keeps only `https:` images, as for the logo).
5. **Voice note** (`voice_note`): `body`, `maxSeconds` (5–300, default 60), `allowTyped` (default on). MediaRecorder, asked for only on the tap and released when recording stops or the question leaves (tracks stopped, the meter's AudioContext closed). A live level meter (AnalyserNode RMS) and timer, a ring that fills to the cap and stops the recording, playback with a waveform of the take, Re-record, and "Type instead". Formats: Opus in WebM first (Chrome, Edge, Firefox, Android), then AAC in MP4 (Safari, iOS); newer Chrome _claims_ AAC in MP4 but its encoder can fail at runtime (seen as `EncodingError` while testing), and a format that fails is skipped on the next try. Uploads through the host's `onFileUpload` like any file; stored as `{ audio, sec }` or `{ typed }`. A blocked mic, no mic, no MediaRecorder or an insecure page each get their own sentence, with "Type instead" when the owner allows it.
6. **Location** (`location`): _(Storage amended by ADR-068: only the verdict is stored unless the owner opts in with `keepLocation`.)_ `center` (`{ lat, lng }`), `radius`, `radiusUnit` (`'mi'` default, `'km'`), `privacyNote`. "Use my location" calls `getCurrentPosition` only on the tap (no high accuracy, 15 s timeout, a 10 min old fix is fine). Stored as `{ lat, lng, area? }` rounded to 3 decimals (about 110 m), `area` in / out of the radius (haversine). The privacy line is always on screen: "We only use this to check that you're in our service area. It's saved rounded to about 100 m." A radar shows the ring, the business and the respondent's dot (a sweep while locating). No geocoding either way (a paid key). When location is off or unavailable: a ZIP typed instead, checked against the form's address service areas (ADR-064), else the town as typed (`{ zip, area? }` / `{ typed }`).
7. **The server decides "inside the area".** `locationAnswerCore` builds the answer in the engine and is re-run by the submit Function on what it receives, against the **published** center and radius (and the published address ZIP lists for a typed ZIP) — a byte-for-byte shared section like the estimate (ADR-064). A client `area` is never read. Conditions test `IN_AREA_VALUE` / `OUT_OF_AREA_VALUE` on a location exactly as on an address: `areaIndex` now maps each question to a check function, recomputed from the answer. The inspector's "Add an out of area ending" works for a location too, and the logic editor offers inside / outside when a radius (or a ZIP list) exists; schemaCheck `area_off` covers a location without one, `bad_service_area` a half-set center / radius.
8. **Photo checklist** (`photo_checklist`): `items` (the shots), `required` (default: every shot). Each item opens the rear camera (`<input capture="environment" accept="image/*">`, which needs no camera permission), or the library; the photo goes through `onFileUpload` (in Slate the usual preparation: HEIC → JPEG, 1,920 px, ~450 KB, ADR-026/033) with a thumbnail, a spinner and a self-drawing check; progress reads "3 of 5 photos" around a ring that closes with "All set". Stored as `{ [itemValue]: fileRef }`.
9. **Availability** (`availability`): `days` (Mon–Sun keys, default Mon–Fri), `startTime` / `endTime` (default 08:00–18:00), `slotMinutes` (15, 30, 60, 120). Stored as merged ranges per day, `{ mon: '09:00-11:30,14:00-16:00' }` — readable in a sheet, a few hundred characters at most. Mouse and pen paint by dragging (or erase, starting on a painted cell); touch taps a cell, paints after a ~⅓ s hold, or paints at once on a sideways drag, while a vertical swipe still scrolls; the cells between two points of a fast drag are filled. Keyboard: a roving-tabindex `role="grid"` (arrows, Space, Shift+arrows paint); day headers and time labels fill or clear a column or row. Summary draws a heatmap of every answer with the three best times.
   Decision — shared:
10. **Server clamps** (`clampForQuestion`, now with a context: the form id and the published ZIP areas): pins, locations and availability are re-derived by the engine's shared code; voice notes and checklists keep only this form's own storage refs (the ADR-058 file rule), the recording length capped at the question's; typed text capped (voice 1,000, a place 100). The engine's own `validate()` checks shapes; availability's grid is enforced by the field and the server's re-encode, which keeps the grid code out of the core.
11. **Uploads**: storagesign counts a voice note (limit from its length: 40 kB a second + 64 KiB, at least 1 MiB; 60 s → 2.5 MB) and a photo checklist (12 MB a photo) as file questions for anonymous `public/` uploads, the roomiest file question still setting the limit (ADR-050). `audio/webm` joins the stored-type allow-list (`audio/mp4` was there). Uploads stay charged by size to IP + owner and IP (ADR-058). `voiceMaxBytes` and `PHOTO_MAX_BYTES` are mirrored and compared by a test.
12. **Permissions**: `vercel.json`'s `Permissions-Policy` was `microphone=(), geolocation=()` — both blocked everywhere — and now allows both for our own origin (`(self)`); the embed snippet adds `allow="microphone"` / `allow="geolocation"` only for forms that use them. Nothing is requested on load.
13. **On demand**: every Wave C UI is its own chunk (Swipe 4.8, ImagePin 3.6, VoiceNote 5.7, Location 3.7, PhotoChecklist 3.1, Availability 4.9 kB gzip), styles in `extensions-c.css` (bundled into `styles.css`). To stay under budget the **dropdown** (ADR-064's suggestion) and the **plain date, number, phone, website, consent and NPS** fields moved behind the registry unchanged (one 3.6 kB `CoreFieldsExt` chunk and a 2.5 kB dropdown chunk), and location wording left the core `geo` module.
14. **Responses**: pins drawn over the owner's photo with their notes; a playable voice note (the recording loads through the owner-only path; a format the owner's browser can't play says so and offers Download); a location in words with its distance, a small area map and an OpenStreetMap link (only when the owner clicks); each checklist photo with preview and download; the painted week. Summary: like rates, in / out / not checked, photos per shot, the heatmap, and a map of every pin. CSV: Latitude / Longitude / ZIP or place / In service area / Distance; a column per shot and per day; pins with where they are; "Voice note (0:42): file name". Voice notes and photos count as attachments in the Inbox.
15. **Build with AI** can draft all five types and both swipe styles (new grammar fields `allowTyped`, `radius`, `radiusUnit`, `days`, `startTime`, `endTime`, reusing `max` for pins / seconds, `step` for slot length, `options` for shots). It never invents a business location or a photo; `withDraftDefaults` fills the new fields for older drafts.
16. **Portable schemas** keep Wave C options only in known shapes (bounded numbers, a real center, known days, `HH:MM` times, allowed slot lengths, `https:` photos, ≤ 30 shots).
    Numbers:

- Engine initial load (unminified gzip -9, as published): **48.0 → 48.7 kB** of 50. With every Wave C UI on demand it was 51.8 at first (the new validation, piping and conditions, plus helpers only the fields needed riding in shared chunks); 50.8 with the grid code out of the core; 49.5 with the dropdown, date, phone, consent and NPS on demand; 48.6 with number and website; 48.7 with the `pin` image profile. `styles.css` 22.6 → 28.3 kB gzip (Wave C's rules are 5.4 kB, loaded with the Wave C chunks in the studio app).
- Public fill page (JS static closure of the entry, publicApp and PublicRespond, examples build): 227.1 → 229.0 kB gzip (+0.8 %); its initial CSS is unchanged.
- An uploaded pin photo adds ~110–150 KB to the published schema (the form's first request), only on forms with one.
- Server cost: the Wave C clamps add no measurable time to a submit (below).
  Verified:
- Unit: 1,394 tests (1,285 before), among them `waveCLogic` (the three byte-for-byte server copies, pins, rounding and radius, typed ZIPs, the grid encoding, validation, piping, conditions and routing, schema checks), `waveCFields` (every UI through the renderer and `<Form>`, with stubbed MediaRecorder, getUserMedia, geolocation and file pickers), `submitWaveC`, `waveCStudio`, the upload policy, and the extended `catalogCoverage`. Tests that typed into the date, number, phone, website, consent, NPS and dropdown fields now wait for them; snapshots are unchanged.
- `scripts/check-wave-c.ts` on a throwaway branch of production (019 already there) ran the real submitresponse and storagesign apps: 12/12. The lookup serves Wave C options as published (the photo included); a location claiming "in" from Los Angeles is stored "out" and Goleta claiming "out" is stored "in", both at 3 decimals; a typed ZIP is checked against the published ZIP list; pins out of range dropped, capped and stamped with the photo key; availability merged and kept to the grid; a voice note's own ref kept with its length capped, another form's dropped; a checklist keeps its own items and refs; storagesign signs audio/webm and audio/mp4 for a 30 s voice note up to its cap (413 above), photos up to 12 MB (413 above), refuses a form with no file-like question (404), and charges the IP + owner bucket; the owner reads the stored verdict through RLS. Submit p50 271 ms empty vs 273 ms with every Wave C answer (laptop → us-east-2). The branch was deleted.
- Visual pass on the dev server in local mode, with the camera, microphone and location stubbed in the page (a drawn photo, an oscillator stream, fixed coordinates): the full flow in classic (dark, desktop), swiss (light, desktop and 375 px), constellation (dark, 375 px) — checklist, pins, recording and playback, inside / outside / denied → ZIP, swipe with a mid-drag stamp and a fling, the yes / no card, painting — the editor's inspector, Responses and Summary. A scripted sweep rendered all seven Wave C UIs in all 12 themes, light and dark, at 375 px (168 renders): no horizontal overflow, every on-demand UI ready within 1.1 s (a full page load in a frame), console clean. Reduced motion (the wrapper attribute on a public page): no Wave C animation runs and swipe decisions land at once. The whole demo flow ran with no console error or warning.
  Alternatives:
- A public read op in storagesign for owner images (`draft/` object referenced by the published schema, signed GET per load). Rejected for now: a new anonymous read path, a lock-token check, a Function call per form load and an uncacheable image, to save ~110 KB on the forms that use a pin photo. Worth revisiting if owners want big, many or frequently swapped photos.
- Signing a long-lived GET URL into the published schema. Rejected: presigned URLs expire within 7 days.
- Swipe as a new type, or per-card yes / no. Rejected (1).
- Trusting the page's in / out verdict, or storing only the verdict. Rejected: the owner routes and reads on it; the coordinates are what let the server re-check it.
- A map with tiles for the location or the pins. Rejected: tiles need a key or a third-party request on the respondent's page; a radar and an owner-side map link cover it.
- A drag-to-select library for the grid. Rejected: runtime dependency; pointer + touch events and a line fill cover it.
- `getUserMedia({ video })` for a live camera in the checklist. Rejected: a permission prompt, heavy on old phones, and worse photos than the OS camera that `capture` opens.
  Consequences / risks:
- **Storage quotas don't exist yet (security plan step 11).** Voice notes and photo checklists add two more ways to put files in the bucket from an anonymous page, within the same per-IP + owner byte budgets (ADR-058: 2 GiB/h per IP + owner). Re-records and retakes leave orphan objects (the page can't delete), invisible to owners. Nothing ties an object to a response. A crafted client can fill an owner's forms' share of the bucket at those rates. Step 11 (server-minted upload keys, per-owner quotas, orphan sweeps) is the real fix and becomes more pressing with this wave.
- The business location is public with the published form (anyone with the link can read it from the schema); the inspector says so and suggests the shop or the middle of the area.
- Respondent coordinates (≈110 m) are personal data the owner now holds; the privacy line says what they're for. An owner option to keep only the verdict is a small follow-up (the server can re-check and then drop the coordinates).
- A WebM voice note from Chrome / Android may not play in an older Safari on the owner's Mac; Responses says so and offers Download. AAC from iPhones plays everywhere.
- iOS may create the level meter's AudioContext suspended after the permission prompt; the field resumes it, and if a browser still refuses, recording is unaffected (the meter just stays flat).
- An embedded form (ADR-054) whose host page doesn't copy the new `allow` attribute can't record or locate; the fields fall back to typing / ZIP.
- An uploaded pin photo makes the form's schema ~110–150 KB heavier on every load of that form, and every studio save of it (draft and published copies). Big photos are refused at the engine's cap.
- Seven existing fields now render a one-frame placeholder before their chunk (preloaded on mount, so usually never seen).
- Nested studio wrappers (`[data-slate-forms]` studio chrome around a preview) keep the motion block matching when only the inner wrapper has `data-reduced-motion`; the OS setting itself still turns every keyframe off (existing ADR-059 pattern, noted here because the preview override shows it).
- New public API (additive, minor): the five types and their answer types, `YesNoDisplay`, `PictureChoiceDisplay`, `DistanceUnit`, `Weekday`; `prepareImageForStorage` accepts a `'pin'` profile.
  Deploy: no migration. Waves A and B are live (019 applied, submitresponse deployment 10). Order: **storagesign** (voice notes and checklists as file questions, `audio/webm`) → **submitresponse** (the Wave C clamps) → **SPA**. Without the new storagesign, voice and photo uploads on a form with no `file_upload` question are refused ("This form is not accepting uploads."); without the new submitresponse, Wave C answers are stored through the generic clamp (a forged `area` would survive, other forms' refs too), so it must land before owners can publish Wave C questions. Rollback: the SPA first (old SPAs show Wave C answers as text), then submitresponse (back to the generic clamp), then storagesign (voice / photo uploads refused again). Nothing to roll back in the database.
  Revisit when: step 11 lands (quotas, orphan sweeps, server-minted keys), owners want larger or many pin photos (the public image path), a verdict-only location option, specific dates on the availability grid or booking against it, a transcript of voice notes, or the engine budget for Wave D.

## ADR-066 — Wave D: sign-up slots with limited spots

Date: 2026-09-30
Status: accepted (2026-09-30) — Caleb said "ship it" for Waves C and D
Context: The last wave of the question catalog (ADR-063): sign-up slots — "Pool party: pick a time", volunteer shifts, open house tours, class spots, "what will you bring". The owner lists slots, each with a label, an optional day and times, and a number of spots; respondents see what's left and take one (or several). What's new in kind is a shared, limited resource: spots must never be oversold, even with a crowd submitting at once on one Wi-Fi, and someone whose slot filled while they were answering must not lose their answers. Respondents are on phones on cafe Wi-Fi; the engine was at 48.7 of its 50 kB budget. Brief §5 stays frozen; this ADR records the extension, following ADR-063's recipe.
Decision — the question:

1. **A new type, `signup_slots`, not an option.** A choice option with a limit was considered (ADR-063's options-first rule), but capacity changes what an answer _is_: it takes something shared, has to be checked by the database at submit time, can be refused, and belongs on a roster. `slots: SignupSlot[]` (`label`, `value`, `capacity` 1–1,000, optional `date` `YYYY-MM-DD`, `start` / `end` `HH:MM`, `description`), `maxPicks` (1–50, default 1), `waitlist` (default off), `showRemaining` (default on), `required` (default on), `body`. At most 50 slots count.
2. **The answer is `{ slots: [value, …], wait?: [value, …] }`** — the slots taken, in the order picked, and the full slots whose waitlist was joined (`wait` only with `waitlist`, never a slot also taken, both together at most `maxPicks`). It is a `Record<string, string[]>`, so it fits the server's and the studio's shapes as they were. The canonical form lives in `src/logic/signup.ts`'s shared section (`signupSlotsOf`, `signupMaxPicks`, `signupAnswerCore`), copied byte for byte into the Function (`neon/functions/submit-response/signup.ts`) as in ADR-064/065. Conditions: a slot's value means "took that slot"; `WAITLIST_VALUE` (`'__waitlist__'`, exported) means "joined a waitlist". Piping gives the slot names.
   Decision — the fill side:
3. **Spots left come from the host: `<Form slotsLeft>`** (`{ questionId: { slotValue: left } }`, public API, additive). Slots read "3 of 8 left", "1 spot left", "Full" (dimmed, dashed; with a waitlist "Full · join the waitlist"), or just their capacity when there are no counts (portable links). A pick shows "You're in" and its own spot counted in the meter. Slots with a date are grouped under their day. Letter keys pick slots (the field owns them, like the swipe deck, so the core keyboard map didn't grow); one pick commits and moves on with the choice commit beat (ADR-059); several wait for OK. Radiogroup / checkbox semantics; a full slot without a waitlist is `aria-disabled` with its state in its name.
4. **Grabbing the last spot** has its moment: the meter fills, a "Last spot!" stamp lands and eight sparks fly (CSS keyframes on the theme's confetti tokens, no randomness), and a single pick holds 1.1 s before moving on. Calm motion (ADR-059) shows the stamp still and moves on at the usual beat.
5. **A slot that filled while someone was answering.** The server refuses the whole response with a 409 (below). `onSubmit` may now reject with an `Error` carrying `goTo` (a question id; public API, additive): the form returns to that question — history rewound as if by Back, so Back doesn't lead to the ending — shows the message in a notice above it, keeps every answer and re-arms the submit. The picked slot reads "Just filled up" (struck through, error colour) until another is picked. The fill page turns the 409 into that rejection with the slots' own names ("Lunch swim just filled up while you were answering. Please pick another — your other answers are saved.") and the fresh counts it came with.
6. **Counts on the public page ride the existing throttled lookup (ADR-061)** — no new endpoint and no new oracle: `op=form` returns `slotsLeft` with the schema, `op=form&part=slots` returns only `{ id, slotsLeft }` (same statement, same miss charging, hits free), and unlock (password or this tab's token) returns them with the schema. A locked form never shows counts before its unlock; a closed form shows none. Counts only, never who. The page refreshes them when someone reaches a slot question more than 30 s after the last count.
   Decision — the database (migration `020_signup_slots.sql`):
7. **`forms.signup_slots`** is the published slots of a form, `{ questionId: { slotValue: capacity } }`, derived from `published_schema` by a SECURITY DEFINER trigger (`signup_slots_of` applies `signupSlotsOf`'s rule in SQL; the last question with an id decides, as in the Function) and pinned against every client write.
8. **`signup_claims`**: one row per spot taken by a live response, derived from `submissions.answers` by a trigger on every insert and every change to answers, `deleted_at`, `form_id` or `id`. So every path counts — the Function's insert, the studio's own test runs and backup restores (Data API inserts), trash, restore, the roster's move — and trashing a response frees its spot. Waitlists live in the answer and take no spot. RLS forced, no Data API grants.
9. **Exact under concurrency, with 019's lock.** `insert_public_submission` takes the per-form advisory lock 87123003 (shared with the response cap, so one lock per form) when the form has slots, counts each requested slot's claims (an index-only scan) and refuses with `slot_full` — naming the full slots and returning every slot's `signup_left` — or inserts; the insert's trigger writes the claims before commit releases the lock. The function is dropped and re-created because its result grows; the Wave A–C Functions select two columns and keep working, and the capacity check reads the answers, so even an old Function can't oversell.
10. **The owner's move**: `move_signup_slot(submission, question, from, to, force)`, granted to `authenticated` only, checks `auth_uid()` against the form's owner ("not yours" and "doesn't exist" read the same), locks the response row and then the form (the trigger's order, so a concurrent trash can't deadlock), refuses a full slot unless `force`, and rewrites the answer (the trigger moves the claim). `from = to` gives a waitlisted person that slot.
    Decision — the studio:
11. **Inspector** (`InspectorWaveD.tsx`): per slot a name, spots, day, start, end and a note, with "5 of 8 signed up" live from the responses and a red "…more than its spots" when over; Add Slot continues from the last (same day and spots, the next time block); most per person, waitlist, show spots left, required. **Slot keys are random `s_` keys made once** (`newSlotValue`), kept through renames and never reused, so a new slot can't inherit an old slot's people.
12. **Responses**: the Inbox and table show the slot ("Morning swim (Sat, Oct 3 · 10–11 AM)", "Waitlist: …"); the Summary has a **roster card** per question — slots under their day, a fill bar, "Full · 6 of 6" / "5 of 4 · 1 over", who took each spot (oldest first), each waitlist in order, and a ⋯ menu per person to move them or give a waitlisted person the spot (a full slot asks "Add anyway?"); filters by slot and "joined a waitlist"; CSV gets Slot (and Waitlist) columns. The logic editor offers "Took: <slot>" and "Joined a waitlist".
13. **Test runs and local mode** count spots from the responses the browser holds and refuse a full slot the same way (the same goTo flow), so the whole thing can be tried offline; nothing is enforced there (like Wave A's close settings). The editor canvas previews with the same counts.
14. **Build with AI** drafts sign-up slots (slots as options with `capacity`, `date`, `start`, `end`; `max` = most per person; `waitlist`), never inventing dates; `withDraftDefaults` fills the new fields for older drafts. **Portable links** keep slots in known shapes and show capacities only.
    Decision — editing slots that already have people (the owner's side of 7–10):
15. Slot changes reach the fill page on Publish, like every schema edit (unlike Wave A's close settings, which are live). **Renaming** keeps everyone (the key is unchanged). **Raising** a capacity opens spots at once. **Lowering** it below the people already in never bumps anyone: the slot reads Full (spots left never go below 0) and the roster "9 of 8 · 1 over" until the owner moves people. **Changing a day or time** keeps everyone in the slot (they signed up for it, not for the old time) — there is no notification (ADR-047), so the owner tells them. **Removing** a slot people took asks first; their responses keep the answer, the roster lists them under "No longer on the form" (movable into a current slot), and Responses / CSV read "Removed slot (key)". **Restoring** a trashed response takes its spot back even past capacity (an owner action, shown as over).
16. **The waitlist is simple on purpose**: joining is the respondent's choice on a full slot, it counts toward most-per-person, it is ordered by response time, and it never promotes itself. Promotion would need to reach the person (no email on submit, ADR-047) and to decide what "their" answer becomes behind their back. The roster shows the queue and "Give them a spot" when a spot opens.
    Numbers:

- Engine initial load (unminified gzip -9, as published): **48.7 → 49.8 kB** (48,706 → 49,804 B) of 50. The core gained the type's validation, conditions, piping, schemaCheck, the `slotsLeft` / `goTo` plumbing and `signupAnswer.ts` (the part of the slot logic the core needs; `signup.ts`'s shared section stays out). On demand: SignupSlotsField 4.8 kB gzip. `styles.css` 28.3 → 30.0 kB gzip.
- Public fill page (JS static closure of the entry, publicApp and PublicRespond, examples build, measured the same way on both branches): 236.4 → 238.7 kB gzip (+1.0 %). The roster move and the fill page's 409 helpers live in their own modules so the respondent bundle doesn't carry the studio's code.
- Database: `signup_left` for 5 slots 0.044 ms per call; counting one slot 0.051 ms (Index Only Scan).
  Verified:
- Unit: 1,461 tests (1,394 before): `signup` (the shared section byte for byte and on 300 random answers, `signupSlotsOf`, the canonical answer, validation, conditions, piping, schemaCheck agreeing with `signupSlotsOf` on 400 random lists, view text, token discipline and motion gating of `extensions-d.css`), `submitSignup` (the Function against a stand-in for 020), `signupFields` (through `<Form>`: counts, full, waitlist, one and several picks, letter keys, the last spot, calm motion, the goTo return with history rewound and answers kept), `publicFillSignup` (counts, the 30 s refresh, a 409 that sends the respondent back), `signupStudio` (keys, next slot, roster and move menu, local move, text and CSV, inspector, logic editor, SlotFullError vs a closed form, portable links, AI), and the extended `catalogCoverage`.
- `scripts/check-signup-slots.ts` on a throwaway branch of production (019 already there) ran ten in-process copies of the real Function: **31/31**. `signup_slots_of` matched the engine on 310 schemas (fixed and random junk); triggers derive and pin the slots; lookup / `part=slots` / unlock counts, none for a locked form; a spot per submit and a 409 naming the slot with nothing stored; two picks with one full take neither; the clamp; waitlists; trash frees a spot, restore takes it back past capacity, a permanent delete removes the claim; owner moves (room, full, forced, a stranger, anonymous, an unknown slot); grants (42501 for both Data API roles on the table, the insert and `signup_left`); a cap plus slots; a studio test run; a republish that changes a capacity; **50 simultaneous claims on a slot of 8 stored exactly 8** (42 × 409 `slot_full`); **300 people on five tours of 20 at once stored exactly 20 each**, no errors; 300 direct inserts on 40 connections: exactly 20 each in ~1.0 s wall (≈ 3.4 ms per insert under the lock, the WAL commit); submit p50 329 ms taking a slot vs 342 ms without (laptop → us-east-2, network noise); lookup p50 98 vs 101 ms; the rollback block (the Wave C insert query works after it, and against 020 itself) and a double re-apply. The harness found two bugs before anything shipped: the slots trigger ran as the caller (every studio save would have failed with "permission denied for function signup_slots_of") and the duplicate-id rule. The branch was deleted.
- Visual pass on the dev server in local mode: the editor and inspector, the test run (slots, full, waitlist, the last-spot moment, the goTo return), the Summary roster and its move menu with the "Add anyway?" confirm, in classic, swiss and constellation, desktop and 375 px, light and dark, plus the studio's dark mode; all 12 themes × light and dark at 375 px scripted (no overflow); calm motion (no keyframes, the stamp still); console clean after a fresh load. `tests/e2e/mobileLayout.spec.ts` passes 8/8 (a new sign-up case at 360 / 375 / 390 / 430 px).
  Alternatives:
- A limit on choice options. Rejected (1).
- Per-slot counter rows kept by a trigger. Rejected: a counter can drift if any path misses it; claims derived from the answers are recounted by construction and still give an index-only count.
- The Function passing the claims to the insert. Rejected: backup restores, test runs and moves write through the Data API and would be missed; the trigger sees every path.
- A per-slot lock. Deferred: one lock per form is what 019 already takes, and a form's inserts serialize at a few hundred a second; per-slot locks would matter only for a form with many busy slots at once.
- A new public endpoint for counts, or live polling. Rejected: a new unthrottled read (the slug oracle again) or steady load; the lookup and the 409 cover it.
- Auto-promoting the waitlist. Deferred (16).
- Hiding past slots by date. Deferred: slots carry wall-clock dates with no time zone; the owner closes the form (Wave A) or removes the slot.
  Consequences / risks:
- New public API (additive, minor): the `signup_slots` type, `SignupSlotsQuestion`, `SignupSlot`, `SignupAnswer`, `SlotsLeft`, `<Form slotsLeft>`, `WAITLIST_VALUE`, and `onSubmit` rejections with `goTo`. `useFormState`'s internal `goTo` gained `rewind`.
- A form with slots serializes its submits, like a capped form (ADR-063): ~3–7 ms each under the lock, so a burst of 300 at the same instant clears in about 1–2 s of database time; other forms don't wait. In the harness the end-to-end crowd numbers (p50 1.2–3.7 s) are dominated by its 50 laptop-to-us-east-2 connections, not by the lock.
- A refused (full) submit has already been charged to the rate limit, as a full cap is (ADR-063); the respondent's re-submit is one more small unit.
- Counts on the page can be up to 30 s old; the 409 is the backstop, and it costs the respondent one tap.
- The owner can overbook on purpose (Add anyway, Restore); the roster says so.
- No notifications: a moved, promoted or rescheduled person hears it from the owner.
- The engine is at 49.8 of 50 kB. The next UI has to make room first; the ADR-025 localStorage migration shim (past its 2026-07-15 removal date) is the obvious candidate.
- `move_signup_slot` needs the Data API schema cache refreshed after 020; before that, moves fail with an error toast and change nothing.
  Deploy (on top of Wave C, which isn't deployed yet): **storagesign (Wave C) → 020, then `neonctl data-api refresh-schema` → submitresponse (Wave C + D build) → SPA.** 020 is safe under the Function now in production (it selects two columns; its inserts are capacity-checked by 020 itself) and must precede the new Function, whose lookup reads `forms.signup_slots` and `signup_left`. The SPA follows the Function so no one publishes sign-up slots while the old Function would turn a full slot into a 500 instead of a friendly 409. Rollback in reverse: the SPA (old SPAs show slot answers as text), then submitresponse back to its Wave C build (works with 020 applied), then 020's rollback block, which restores 019's insert and drops the claims (derived data; answers untouched) and the move RPC, then refresh the schema cache.
  Revisit when: owners want waitlist promotion or notifications (with per-owner email), per-slot limits on a person's other answers (one slot per household), reminders before a slot, dated slots that close themselves (needs the owner's time zone), a per-slot lock for very busy forms, or the engine budget for another UI.

## ADR-067 — Storage quotas: server-minted upload keys, per-owner byte quota, claims, orphan sweep

Date: 2026-09-30
Status: accepted (2026-10-03) — Caleb said "ship it"
Context: Security plan step 11. Anonymous respondents put files in the `form-uploads` bucket through file-upload, voice-note and photo-checklist questions (ADR-050, ADR-065), bounded only by per-IP + owner byte rates (ADR-058: 2 GiB/h). The page chose each object's key, nothing tied an object to a response, and nothing was ever deleted: re-records and retakes, abandoned fills and the files of responses and forms deleted for good all stayed, invisible to owners. A crafted client could fill an owner's share of the bucket without limit. ADR-058 rejected counting uploads per submission with a client-chosen id and deferred the real fix here; ADR-065 listed it as its first risk. Production on 2026-09-30: 29 objects, 23 MB, 2 owners, 71 responses of which 8 name 10 files (all `draft/`, test runs), 19 objects named by no response (14.8 MB, 9 of them under forms deleted for good).
Decision — keys and the quota (storagesign, migration `021_storage_quotas.sql`):

1. **The server picks every key.** The page still sends a path `{scope}/{formId}/{uuid}/{name}` (so a storagesign from before this ADR keeps signing it) and now its `questionId`; storagesign keeps the scope, form and a cleaned name (`[\w.\-()+ ]`, ≤ 120, the page's own rule) and mints a fresh uuid. The response carries `key`; the page stores that, and checks it is under its own scope and form (else it keeps its own path). Keys keep the shape every stored ref, the submit Function and the studio already read, so nothing else changes.
2. **One row per signed object**, `form_uploads`: key, the owner charged (the form's owner when signed), form, question, declared bytes, type, created, state (`pending` → `claimed` by a response → `doomed` once that response or form is deleted for good), the claiming response, `verified_at`, a legacy flag and a sweep lease. No foreign keys on purpose: a row outlives its form or response until its object is gone. RLS forced, no Data API grants.
3. **The named question sets the size limit** (ADR-050's deferred alternative): `decideQuestionUpload` finds it in the published schema; a question that isn't there or takes no files lends nothing (the same 404 as a form without file questions). An old page's request without a question gets the roomiest question's limit, as before.
4. **The quota, exact under concurrency.** `reserve_upload` (one statement per sign) takes `pg_advisory_xact_lock(87123004, hashtext(owner))`, sums the owner's claimed bytes plus the unclaimed bytes signed in the last 2 h (18), and records the row only if the new bytes fit under the owner's effective quota (`storage_quota_for(owner)`: an override, 20, else `storage_quota_limit()`), within the signing network's share (19), and fewer than `storage_pending_limit()` counted uploads are unclaimed; then the PUT is presigned for exactly the declared Content-Length and Content-Type (ADR-031), so what can land is what was counted. Every number lives in one SQL function (the ADR-038 pattern). Advisory keys now: 87123001 form quota, 87123002 AI quota + slug lock, 87123003 response cap + sign-up slots, **87123004 storage quota**.
5. **A global ceiling**, `storage_global_limit()`, against a total (claimed and doomed objects, unclaimed ones for their 2 h) that the sweep gate recounts about once a minute (so it can run over by at most a minute of uploads). It bounds the bill if open sign-up (ADR-036) is used to create many accounts; reaching it logs `GLOBAL STORAGE CEILING REACHED` at most once a minute per isolate.
6. **Refusals fail closed and say little.** Any statement error is 503; a full quota, a full network share (19), too many pending uploads, or the ceiling is **507 in plain text**: respondents read "This form can't accept more files right now." (nothing about the owner's usage; pages from before this ADR show a sign error's body as sent); the owner's own studio upload reads "Your Slate file storage is full (2 GB of 2 GB). Permanently delete responses you no longer need to make room." A form with no owner takes no files. If presigning fails after the reserve, the row is released at once.
   Decision — claims (submitresponse, 021):
7. **A response may only name uploads minted for its form and question that nobody has claimed.** The Function lists every storage ref of this form in the kept answers with its question (`fileClaimsOf`) and passes them to a new 6-argument `insert_public_submission(id, form, answers, meta, files, submit_key)`. It locks the rows in key order and accepts each only when it belongs to this form, to that question (or has no question: an old page's row or the backfill's), and is pending and younger than 24 h (or already claimed by this same response), and — when it is past its 2 h counting window — fits the owner's room again (18); else outcome `bad_files` naming the questions, nothing stored, and the Function answers **400** `{ reason: 'files', questions }` (plain text for pages that sent no `submitId`, which show the body as sent). Then it calls 020's 4-argument insert unchanged (close date, cap, slots), whose insert fires the claim. Two fills racing for one key: the second waits on the row lock and is refused. Another form's ref in a file answer, which ADR-058 dropped silently, is now the same 400 (the page never sends one); junk that isn't a storage ref is still dropped.
8. **The claim is a trigger, so every path claims**: `submissions_claim_uploads` (after insert, and after a change to answers) claims the pending, unexpired rows of the same form that the answers reference — the Function's insert, the studio's test runs and backup restores (Data API), and today's submitresponse 11. It fires before 020's slot trigger, so every path takes upload rows before the form lock.
9. **Retries are idempotent.** The fill page sends `submitId`, one `crypto.randomUUID()` per fill, kept across Retry and renewed after a stored submit. `submissions.submit_key` (unique per form) makes a retry return the response its first attempt stored — the same id, no duplicate, its files claimed once — including four copies at once (a unique-violation handler returns the winner). Before, a lost reply plus Retry stored the response twice.
10. **The page goes back to the file.** A `bad_files` 400 becomes `FilesRejectedError`; PublicFill returns the respondent to the first named question with "A file you added expired or didn't finish uploading. Please remove it and add it again — your other answers are still here." (the ADR-066 `goTo` path).
    Decision — deletes and the sweep:
11. **Deleting for good frees bytes at once.** Triggers on `submissions` and `forms` (after delete) mark their uploads doomed; doomed bytes stop counting against the owner immediately (they still count toward the global total until the object is gone). Trash (`deleted_at`) changes nothing: trashed responses keep their files and still count, like trashed forms in ADR-038.
12. **The studio's purge.** After a permanent delete of responses or a form, the studio (debounced 1.5 s) refreshes the meter and calls storagesign `op: 'purge'`: Bearer, verified, charged as a read, then this account's doomed objects deleted (≤ 100 per call, up to three calls) and their rows removed. Never anyone else's.
13. **The sweep: no new infrastructure.** `vercel.json` has no crons, so storagesign sweeps opportunistically. `reserve_upload` claims a one-row gate (`storage_sweep_state`, `FOR UPDATE SKIP LOCKED`, so no sign waits for it) at most every 55 s and says so; that one sign then runs a bounded batch: `storage_sweep_begin` leases up to 50 rows for 5 minutes — doomed objects (doomed at least 2 min ago), then pending uploads past 24 h, then one HEAD per upload 30 min after it was signed — storagesign does the object calls (8 at a time, 3 s each, no new call after 2 s), and `storage_sweep_finish` deletes the rows whose objects are gone, drops pending rows whose object never arrived (a sign that was never used stops counting after ~30 min instead of 24 h), records the true size of the rest, and reopens the gate in 5 s when the batch was full. Where the platform offers `waitUntil` the respondent doesn't wait for it; otherwise it is awaited, bounded, on about one sign a minute. A failed call keeps its lease and is retried later; S3 deletes are idempotent; a failed sweep never changes the sign's answer. Quota correctness never depends on the sweep: pending rows past 24 h stop counting whether or not they have been swept.
14. **Backup restores keep their files.** The studio's restore deletes every response and inserts them again; the claim trigger also revives a doomed row that no sweep holds (re-checked by HEAD), and the global sweep waits 2 min before deleting a doomed object.
    Decision — the studio:
15. **A storage meter under the forms count** ("Storage ▭ 120 MB of 2 GB", the effective limit of 20, with "· 12 MB still uploading" of 21; `role="meter"`), from `storage_quota_status()` (the only 021 function the Data API may call; it reads only the caller's rows), refreshed on load, on tab return and after permanent deletes; a banner from 80 % ("File storage is almost full") and an alert at 100 % ("File storage is full", with the sentence respondents see); binary units like the per-question MB. Hidden in offline mode and before 021 (the RPC doesn't exist).
    Decision — rollout:
16. **Grace for pages loaded before the deploy**: `storage_legacy_until()`, fixed the first time 021 runs at **72 h later** (re-applying keeps it; `create or replace` to move it). Until then storagesign signs an old page's own path (recorded like any upload, with no question; a path already taken is a 409 "That upload didn't go through"), and the submit accepts a key with no row at all if it sits under the form's own prefix (claimed at once with its size unknown until the sweep's HEAD). After it, an old page's sign gets 400 "This page is out of date. Reload it to add files." and a row-less key is refused. The SPA is backward compatible (old Functions ignore `questionId` and `submitId`, return no `key`, and don't know `purge`), so it may ship before or after the Functions — but it must be live well inside the 72 h.
17. **Backfill** (`scripts/backfill-storage-uploads.ts`, rules in `scripts/storageBackfill.ts`): lists the bucket read-only through `neonctl buckets object list` (no storage credentials), registers each object not yet in `form_uploads` — claimed by the earliest response of its own form that names it, at its real size; otherwise (an orphan) pending from the run, so the sweep deletes it 24 h later unless a submit claims it, or with `--orphans=skip` not registered at all — fills in sizes the grace left unknown, prints counts and bytes only, and writes in one transaction only with `--apply` and a `CONFIRM_HOST` matching the database. Dry run against production's listing on a branch of production: 29 objects (23.0 MB); 10 claimed (8.2 MB); 19 orphans (14.8 MB, 9 of forms deleted for good); 0 odd keys; 0 dead refs.
    Decision — against upload floods (a follow-up the same day, before any deploy):
18. **Unclaimed uploads count for 2 h.** `storage_pending_count_window()` (**2 h**): an unclaimed upload counts against its owner's quota, its network's share and the bucket ceiling only this long after signing — a fill with uploads takes minutes. It stays claimable until 24 h (`storage_pending_ttl()`), when the sweep deletes it. An upload past the window counts again once claimed, so `insert_public_submission` then takes the owner's lock (after the upload rows it locked, before the form's) and claims it only if the owner has room for it again: claims never push an owner past the quota, and a respondent whose fill outlasted the window while the owner filled up is sent back to add the file again (the 400 of 7).
19. **Each network gets a share of an owner's unclaimed bytes.** The network is the rate gate's IP key (rightmost X-Forwarded-For, IPv6 by /64), so a venue behind one NAT is one network. Its counted unclaimed bytes for one owner stay at or under `storage_net_share_limit(quota)` — **half the owner's quota, 1 GiB at the 2 GiB default, growing with an override** (the Wi-Fi case in Numbers is why not a quarter). Requests without a client IP share `storage_net_share_noip_limit()`, **32 MiB**, between them (017's no-IP rule). A full share is the same 507 respondents already see and refuses only that network; claimed bytes never count toward a share; the owner's own studio uploads have none. The row stores the network as `n` + 40 hex of an SHA-256 of the IP key — never the address; the rate tables keep the raw normalized key for up to 25 h — and only while the upload is unclaimed: the claim and doom triggers clear it, and the sweep deletes unclaimed rows at 24 h. The hash is unkeyed, so someone with the database could recover an IPv4 key by trying all 2³² addresses; it keeps addresses out of casual reads, which is the rate tables' standard or better.
20. **Per-account overrides for a big event.** `storage_quota_overrides(owner_id, bytes, note, updated_at)`: RLS forced, the owner role only, no Data API grants; `storage_quota_for(owner)` reads it, so the quota, the network share (half of it) and the meter follow. As neondb_owner in the Neon SQL editor: `insert into public.storage_quota_overrides (owner_id, bytes, note) values ('<owner id>', 5::bigint * 1024 * 1024 * 1024, 'Spring fair 2026') on conflict (owner_id) do update set bytes = excluded.bytes, note = excluded.note, updated_at = now();` (the owner id: `select id, email from neon_auth."user" where email = '…';`), and `delete from public.storage_quota_overrides where owner_id = '<owner id>';` to go back. 1 MiB–1 TiB, so it can also hold one account back. It applies from the next sign.
21. **The meter shows unfinished uploads**: "1.7 GB of 2 GB · 12 MB still uploading" when fills in progress hold counted unclaimed bytes (`storage_quota_status().pending_bytes`), nothing extra otherwise.
    Numbers:

- **2 GiB per account** (`storage_quota_limit()` = 2,147,483,648, or an override), claimed + unclaimed from the last 2 h. About 4,700 checklist photos (~450 KB after the page's resize), 850+ one-minute voice notes at the 2.5 MB cap (Opus is usually far smaller), or 64 files at the 32 MB cap. A single upload is still at most 1 GiB (the row check), separate from the quota. Production's largest account uses 8.2 MB (15.7 MB with its orphans). Trash counts.
- **5,000 pending uploads per account** (`storage_pending_limit()`): above any crowd's in-flight files (ADR-058's 1,000-person session with 3 photos each peaks below it), and it bounds rows per owner.
- **Half the quota per network** (1 GiB at 2 GiB), **32 MiB** for requests with no client IP, **2 h** counting window.
- **The event Wi-Fi case** (50 people on one venue network, 3 files each, all in flight at once). Slate's upload handler re-encodes photos (JPEG, PNG, WebP, GIF, HEIC) to at most 450 KB at 1,920 px before signing, so 150 photos are at most ~68 MB: 6 % of the 1 GiB share. Files it doesn't re-encode (PDFs, videos, voice notes up to 2.5 MB) at 3 MB each: 150 × 3 MB = 450 MB, 42 % of the share. (A fixed 256 MiB share, 268 MB, would refuse those from about the 90th file until earlier respondents submit; that is why the share is half the quota, not a quarter — and at 2 GiB a quarter would be 512 MiB, which fits, with 16 % to spare.) Past that (videos, a bigger crowd), an override raises the quota and every share together.
- **100 GiB for the whole bucket** (`storage_global_limit()`): about 100 full accounts.
- Claimable and kept 24 h (`storage_pending_ttl()`), counted 2 h (`storage_pending_count_window()`); HEAD 30 min after signing; doomed objects wait 2 min (global sweep only); gate ~55 s (5 s when a batch was full); sweep batch 50 in ≤ 2 s; purge ≤ 100 per call in ≤ 4 s; leases 5 min; legacy grace 72 h.
- Cost: a public or studio sign is 3 statements (form, rate, reserve) instead of 2; `reserve_upload` runs in ~0.4 ms on the server, so the extra round trip is ~1–3 ms from the Function (≈ 85 ms from a laptop). A submit is still one insert statement (after the follow-up: 346 ms p50 with a file, 341 ms without, vs 324 ms for the deployed Function, laptop → us-east-2; sign 347 ms vs 199 ms). The share adds one index-only sum to the reserve, under the lock it already holds. One sign a minute also runs the sweep (577 ms from a laptop with 4 object calls).
- Engine: unchanged, 49.8 of 50 kB (no `src/` change). Public fill page (JS static closure of the entry, publicApp and PublicRespond, examples build): 233.0 → 233.8 kB gzip (+0.3 %).
  Verified:
- Unit: 1,524 tests (1,461 before): `storageQuota` (keys, per-question limits, the quota, the 2 h window, the network share and its hash, the no-IP share, overrides, pending cap, ceiling, grace before and after, 409, presign release, fail closed, the sweep through the real app with fake objects, the time budget, purge), `submitFileClaims` (claims, wrong question, taken, expired, a claim past the window needing room, one key in two questions, legacy rows, row-less during and after the grace, idempotent retry, malformed `submitId`), `storageUpload` / `publicApiErrors` / `publicFillFiles` (the server's key, 507 copy, `submitId` kept across Retry, back to the question), `storageMeter` / `storageQuotaRemote` (copy, levels, still uploading, the effective limit, the dashboard, purge debounce), `storageBackfill` (the planner). The ADR-058 upload tests now mint a fresh uuid per sign as the page does; tests that expected another form's ref to be dropped now expect a 400; the 24 h counting test became the 2 h window.
- `scripts/check-storage-quotas.ts` on a throwaway branch of production (created and deleted by the script): **38/38** (32/32 before the follow-up; 38/38 again on 2026-10-03 at 2 GiB). Since 2026-10-03 it reads the quota from `storage_quota_limit()` on the branch instead of assuming one, and seeds large amounts in rows of at most 1 GiB. It ran ten in-process copies of the new storagesign, the new submitresponse, and the deployed 9843d6a builds of both, against 021, with a local S3 look-alike that recomputes each presigned PUT's signature for the length actually sent (exact length 200, one byte more or less 403) — **no bucket was written**: a branch's `form-uploads` lists production's objects, and nothing showed its writes are isolated. Covered: grants (anonymous and authenticated reach nothing but `storage_quota_status`, and that only for themselves), minted keys, per-question limits, the grace, claims, taken / wrong-question / other-form / forged keys, a retried submit and four identical retries at once, 8 fills racing for one file (one stored), **50 parallel signs from 10 isolates against 10 MiB left: exactly 10 signed, 40 × 507, usage exactly the quota**, the 5,000-pending cap under concurrency, **an unclaimed upload counting just inside 2 h and not just past it (clock faked through `created_at`)**, a claim past the window refused while the owner is full and stored once there is room, **50 parallel signs from one network with 10 MiB of its share (half the quota) left: exactly 10 signed, 40 × 507, the next network still signing**, the network stored as a hash (no address in any row) and cleared by a claim, **40 parallel signs with no client IP: exactly 32 × 1 MiB**, an override raising one owner's quota to twice the default (the meter reporting it) and its removal restoring the default, the gated sweep (doomed and expired deleted, a never-used sign dropped, a real one resized, the gate shut afterwards), permanent deletes freeing bytes at once (trash doesn't), the owner-only purge, a backup restore keeping its files, a form deleted for good dooming its uploads, the deployed Functions working with 021 applied (the trigger claims their inserts), the backfill (twice: nothing added the second time), 021's rollback block with the deployed Functions still working, and re-applying 021.
- Visual: the dashboard meter (ok with "· 2 MB still uploading", near with "· 12 MB still uploading", full) and banner, and a respondent's refused upload, at 1280 px and 375 px, light and dark; no horizontal overflow, no page errors.
  Alternatives:
- Keep client-chosen keys and count per submission. Rejected (ADR-058): the client picks, can reuse or overwrite, and can't be charged before the bytes land.
- Counting bytes only when a response claims them. Rejected: unclaimed uploads are exactly the abuse; pending bytes must count.
- Counter rows per owner kept by triggers. Rejected for the owner check: a sum over the owner's live rows under the lock is exact by construction (the ADR-066 reasoning); the global total, which needn't be exact, is a recount.
- A Vercel cron route, or a Neon Functions cron trigger (`neon triggers create`) for the sweep. Deferred: new moving parts, and the payload a scheduled invocation receives isn't documented here; the opportunistic gate needs neither. Worth it if the bucket grows while uploads are rare.
- Deleting objects from the database trigger. Impossible: Postgres can't call Object Storage; the doomed state bridges it.
- Verifying every claimed object with a HEAD at submit. Rejected: submitresponse has no storage credentials and the submit would wait on Object Storage; the sweep's one HEAD bounds a sign-and-never-upload at ~30 min.
- A fixed 256 MiB per network (a quarter of the first 1 GiB quota). Rejected: it refuses the event Wi-Fi case with 3 MB files all in flight (Numbers); half the quota fits it and still makes a lockout need two networks.
- Folding the reserve into the rate statement to keep signs at 2 statements. Deferred: the per-question limit is decided in TypeScript between the two (ADR-050), and the extra round trip is ~1–3 ms in-region.
- Refusing any claim past the 2 h window. Rejected: a slow fill (a tab left open) would lose a file the owner has room for; the room check (18) keeps the quota honest instead.
- A keyed HMAC for the network. Deferred: it needs a secret in the Function; the unkeyed hash lives at most 24 h and never next to an address.
  Consequences / risks:

1. **Floods against an owner: bounded, not gone.** Before the follow-up, someone who uploaded a quota's worth from one network could make an owner's file questions refuse everyone for 24 h. Now unclaimed bytes count for 2 h and one network may hold at most half the quota, so keeping a default owner blocked through unclaimed uploads takes **at least two networks** (IPv4 addresses; the Function hosts are IPv4-only, ADR-058), **each re-uploading its 1 GiB share every 2 h — about 1.2 Mbit/s sustained per network, 2.4 Mbit/s in all** — still inside the rate limits (2 GiB/h per IP + owner, so one network can fill its share in about 30 min) — and **the block lifts at most 2 h after they stop** (was 24 h). Requests without an IP can hold 32 MiB between them. A botnet with many addresses still can; the network is the identity (as for the rate limits), so a real crowd sharing a venue network with an attacker shares its share; an override (20) raises the quota and every share at once. The slower lever left is **claiming**: junk responses that claim their own uploads become claimed bytes until the owner deletes them (a claim needs room, so never past the quota); the owner sees those responses, and deleting them frees the bytes at once.
2. **The global ceiling is a lever against everyone**: ~100 full accounts, each filled through its own studio at 2 GiB/h, would stop every upload until someone raises `storage_global_limit()`. It fails closed and logs loudly; sign-up throttling or per-account plans are the real fix.
3. **A big event still needs watching**: ADR-058's 1,000-person session with 3 checklist photos each is ~1.35 GB, 63 % of the 2 GiB quota, so it fits with room for the next form; a second event like it does not (the banner warns at 80 %; the owner makes room by deleting responses for good). If that crowd is on one venue network, at most 1 GiB of its photos can be unfinished at the same moment (~2,380 photos), which it only reaches if nearly everyone uploads before anyone submits. Videos or a bigger crowd: an override (20) raises the quota and the shares together; paid plans would change the default.
4. The sweep runs only when someone signs an upload. With no uploads anywhere, expired orphans stay in the bucket (they no longer count), and doomed objects wait for the owner's purge (which runs on every permanent delete in the studio) or the next upload.
5. **Files deleted for good are really deleted now.** Restoring an old backup after its responses were deleted for good brings the responses back with their files missing (Responses shows the file name without a preview). A restore within 2 minutes of its own delete keeps them (14).
6. The grace ends 72 h after 021 is applied: if the SPA isn't live by then, every upload is refused with "This page is out of date." Deploy in one sitting, or move `storage_legacy_until()`.
7. During the grace a crafted client can claim a row-less key under a form's own prefix (bytes unknown for ~30 min until the HEAD, then counted); after it, only minted keys.
8. `op: 'purge'` and the sweep delete objects in the production bucket by design; both only delete rows' objects that are doomed or expired, re-checked when the row is removed. The harness never ran them against a real bucket (stub only).
9. The meter reads the database, so a quota change appears on the next load; `submissions.submit_key` is visible to the owner through the Data API (a random UUID, harmless).
10. Two more stored functions sit between the Functions and the database (`reserve_upload`, the 6-argument insert); storagesign answers 503 on every upload, and submitresponse on every submit, until 021 exists. Apply 021 first.
    Deploy: **021 → `neonctl data-api refresh-schema` → storagesign → wait 10 min (the deployed storagesign's last presigned PUTs expire) → backfill dry run, then `--apply` → submitresponse → SPA**, in one sitting (16). Each step is safe against what is live: 021 under storagesign 14 and submitresponse 11 (verified: their signs and submits work, the trigger claims); the new storagesign under the old submitresponse (every sign now recorded; the trigger claims); the new submitresponse under pages from before the SPA (legacy rows fit any file question; row-less keys under the form's prefix pass during the grace; refusals are plain text). The SPA is safe at any point after 021. No new Function env; `STORAGE_SIGN_*` limits unchanged. The follow-up (18–21) changed only 021, storagesign, the meter and tests, so the order stands; overrides and every number can be set any time after 021.
    Rollback: **SPA (optional; the new one works with the old Functions) → submitresponse back to 11 → storagesign back to 14 → 021's rollback block → `refresh-schema`.** Both Functions go back before the block (the new ones call `reserve_upload`, the sweep and the 6-argument insert). Objects stay in the bucket and every stored ref keeps working; the upload rows, quotas, overrides (note them first) and retry keys go, and re-applying 021 later needs the backfill again.
    Decisions (Caleb, 2026-10-03): **2 GiB per account** (`storage_quota_limit()` = 2,147,483,648), so 1 GiB per network as half the quota; the per-upload 1 GiB row check is unchanged. Approved as they are: the 100 GiB bucket ceiling, 5,000 unclaimed uploads, the 2 h counting window, 32 MiB for requests without a client IP, and the 72 h grace. Backfill orphans are registered (`--orphans=register`, passed at deploy; the script's default is unchanged): the 19 orphans (14.8 MB) are deleted 24 h after the run. Status stays proposed until ship.
    Revisit when: an owner reports being blocked (risk 1: a per-network count of distinct fills, or a keyed network hash), paid plans or per-account limits beyond overrides, the bucket grows while uploads are rare (a scheduled sweep), Neon documents branch bucket isolation (run the harness against a real branch bucket), or respondents need to delete their own re-records.

## ADR-068 — Location answers store only the in / out verdict by default

Date: 2026-09-30
Status: accepted (2026-10-03) — Caleb said "ship it"
Context: ADR-065 stored every `location` answer as rounded coordinates (`{ lat, lng, area? }`, 3 decimals, about 110 m), and a ZIP or a place typed instead as text. That is personal data most owners don't need: the question exists to answer "is this job inside the area I serve?", and the verdict answers it. ADR-065 listed "an owner option to keep only the verdict" as a follow-up. Caleb decided (2026-09-30): by default only the in / out verdict is stored, and owners who want the approximate location opt in per question, off by default. Waves C and D went live today; the server must stay the authority on the verdict (a forged "in" is corrected, ADR-065 §7).
Decision:

1. **The page still sends the position; the server checks, then drops it.** Nothing changes on the wire: the field builds `{ lat, lng, area? }` / `{ zip, area? }` / `{ typed }` with `locationAnswerCore`, and `onSubmit` receives it, so the submit Function can recompute the verdict against the published center, radius and ZIP lists. A new `locationStoredCore(q, answer, zipAreas)` in geo.ts's shared section (copied byte for byte into `neon/functions/submit-response/geo.ts`) runs `locationAnswerCore`, then — unless the published question has `keepLocation: true` — keeps only **`{ area?, via }`**: `area` is `'in' | 'out'` when there was something to check against, `via` is how the respondent answered (`'gps'` their device's location, `'zip'` a ZIP typed, `'typed'` a place typed). `clampForQuestion`'s location branch calls it (the only Function change). A verdict sent without the position it came from is still nothing (a client `area` is never read).
2. **What verdict-only drops, and why.**
   - **Coordinates**: the point of the change.
   - **Distance**: never stored as such (Responses derived it from the coordinates), and not stored now either: a distance to the one published center draws a circle around the business; with the radius it narrows a respondent to a ring.
   - **ZIP**: coarse, but still where someone lives; used for the check, then dropped. Kept only with the opt-in.
   - **A typed place**: can't be checked (no geocoding, ADR-065). Kept as written by default, `{ typed }` (Caleb, 2026-10-03): the respondent chose the words, and on a form with no address ZIP list it's the only answer when location is off. While typing, the privacy line says "We save what you type here, not your exact location." (overstating what a checked ZIP keeps, the safe direction).
   - A location question with neither a radius nor a ZIP list stores only `{ via }`; the inspector warns.
3. **`keepLocation: true` stores what ADR-065 stored**, unchanged (rounded coordinates / ZIP / place, with `area`). Only a real `true` counts; a published schema **without the key — every form published under ADR-065 — is verdict-only**, the safer default. The portable reader keeps the key only when it is `true`; Build with AI never sets it.
4. **The respondent is told what is saved, always.** Under the button: "We only save whether you're in the service area." or, with the opt-in, "Your approximate location (about 110 m) is shared with this business." The owner's `privacyNote` is now their own note placed _before_ that sentence (a period added when missing); it no longer replaces it, so no note can promise less than is kept. The sentence lives in `geoText.ts` (the on-demand LocationField chunk). The radar, the result line and the on-device distance ("About 6.6 mi away") are unchanged: they are computed on the respondent's phone.
5. **Studio.**
   - Inspector: "Keep Approximate Location (About 110 m)", off by default, with what each setting saves; a warning when a verdict-only question has nothing to check against; the privacy-line hint shows the sentence Slate adds.
   - Responses: a verdict-only answer reads "Inside the service area · checked with their location" / "… · checked with a ZIP code" / "Shared their location · not checked" / "Typed a place · not checked". The small map lights the side of the ring they're on (inside filled, or the band outside), with no dot and no "Open in a map", and says "Only whether they're in the area is saved, not where they are." A kept answer looks as before.
   - Summary and filters already read the stored `area` (ADR-065's `locationAreaOf`); in / out / not checked counts work unchanged, and no Summary card is coordinate-based.
   - CSV: **In service area** and **Answered with** (Their location / A ZIP code / A typed place); **Latitude / Longitude / ZIP or place / Distance** follow only when the question keeps the location or an exported row still holds one (so old rows are never silently hidden).
   - The studio's own writes behave like the server: test runs in the preview (local, and cloud, where they insert through the Data API and never pass the Function) and portable / offline links run the same `locationStoredCore` (`examples/_admin/storedAnswers.ts`) before `addSubmission`.
6. **The engine core doesn't change.** Nothing in the package calls `locationStoredCore` (it is tree-shaken out of `dist`); validation, conditions and piping already handle the answer the engine builds, and piping reads a stored `{ area }` as "inside / outside the service area". Types only: `LocationQuestion.keepLocation?`, and `LocationAnswer` gains `{ area?; via }`.
   Numbers:

- Engine initial load: **49,804 → 49,801 B** gzip (raw 219,715 B both; the difference is chunk-name noise) of 50,000. The ADR-025 migration shim did not need to move.
- LocationField chunk 3.70 → 3.84 kB gzip (on demand). `styles.css` unchanged (30.0 kB); the studio's map rules are in `responses.css`.
- Server: no measurable cost (the harness: submit p50 349 ms verdict-only vs 426 ms kept, laptop → us-east-2, network noise either way).
  Verified:
- Production, read-only (host checked, `BEGIN READ ONLY`, 2026-09-30): 22 forms, **none** with a location question in a published or draft schema; 71 submissions, **no** location answers and no lat / lng-shaped answer anywhere. Nothing to clean up.
- Unit: 1,478 tests (1,461 before): `locationStoredCore` (every shape, forged and bare verdicts, only `true` keeps, 200 random positions leave no number behind), the Function's clamps and stored rows in both modes (`submitWaveC`), the field's two sentences and the owner's note (`waveCFields`), and the studio (`waveCStudio`: text, CSV columns in both modes and for old rows, the response view, Summary and filters, the inspector toggle and warning, `asStoredAnswers`, a portable link submitted end to end storing `{ area: 'in', via: 'gps' }`, the portable reader, AI never opting in). The shared section is byte-compared as before.
- `scripts/check-location-privacy.ts` made its own throwaway branch of production, checked its host wasn't production, ran the real submitresponse app in-process: **14/14** — by default no coordinates, distance, ZIP or typed place anywhere in the stored row; Los Angeles claiming "in" stored `{ area: 'out', via: 'gps' }` and Goleta claiming "out" stored "in"; ZIPs checked against the published list then dropped; a bare verdict dropped; `keepLocation: true` kept the rounded coordinates, ZIP and place; an ADR-065-shaped schema and `keepLocation: "true"` verdict-only; `op=form` serves the key as published; the owner reads the verdict through RLS. The branch was deleted by the script.
- Screenshots (local mode, 375 px and desktop, light and dark): the field in both modes, the inspector toggle, verdict-only and kept responses, the Summary; console clean.
  Alternatives:
- Reducing in the browser (send only the verdict). Rejected: the server could no longer check it, and "in the area" could be forged again (ADR-065 §7).
- Keeping a coarser trace by default (distance band, ZIP, a hash of the position). Rejected: each still locates a person near a known point; the verdict is what owners route and read on.
- Dropping a typed place by default (`{ via: 'typed' }`, as first built). Rejected by Caleb on 2026-10-03: the owner then learns nothing on forms without a ZIP list.
- An account-wide setting. Rejected: per question matches the other options, and it is what the respondent is told on that question.
- Rewriting stored rows. Not needed (production has none); if old coordinates ever exist, a one-off `UPDATE` applying the same rule is the cleanup, proposed and never run without Caleb.
  Consequences / risks:
- By default owners no longer see how far or where a respondent is, nor a map link; the inspector says so, and the opt-in brings it back for new answers only (dropped positions can't be recovered).
- New public API (additive, minor): `LocationQuestion.keepLocation`, the `{ area?, via }` member of `LocationAnswer`. `onSubmit` still receives the rounded position, so a host storing responses itself must reduce them (README); `locationStoredCore` is not exported from the package, to keep the core as it is.
- An owner's privacy note that says "saved rounded to about 100 m" would now sit before a sentence that contradicts it; production has no location questions, so none exist.
- Parallel work: storage quotas (ADR-067, migration 021) also touch `answerShape.ts`; this change is only the location branch and its import, plus geo.ts.
  Deploy: no migration. Order: **submitresponse → SPA.**
- New Function with an old SPA (the window between): every location is stored verdict-only; the old field still says "It's saved rounded to about 100 m" (it over-states what is kept, the safe direction); owners can't opt in (no toggle; an old editor keeps an unknown `keepLocation` key through saves); an old Responses view shows "—" for a verdict-only answer's text, while its Summary counts, filters and CSV "In service area" column read the stored `area` correctly. Keep the window short.
- An old Function with the new SPA (the wrong order, or rolling the Function back alone): respondents read "We only save whether you're in the service area." while the old Function stores rounded coordinates, ZIPs and places — a false promise. So the Function goes first and comes back last.
- Rollback: the SPA first (back to the old sentence, true for either Function), then submitresponse (back to storing positions). Nothing in the database to roll back: verdict-only answers stay verdict-only (the positions were never kept), and an old SPA shows their text as "—".
  Revisit when: owners want a coarse location by default (a service-area zone name rather than coordinates), a host needs `locationStoredCore` exported, or a geocoder arrives (a typed place could then get a verdict too).

## ADR-069 — Sentry on the deployed site, not in the library

Date: 2026-10-06
Status: accepted
Context: Production errors on the Vercel site (studio, public fill, `/api/generate`) were only visible in function logs. The published package `@palmstreetweb/slate` is a library other sites embed; its bundle budget is the engine, and a monitoring SDK does not belong in every consumer.
Decision:

1. `@sentry/react` instruments the Vite site (`examples/`). `@sentry/node` instruments `/api/generate` only, and only after the DSN check, via a dynamic import. Both packages are `devDependencies`. Nothing under `src/` imports them, so `tsup` does not ship them and they are not `dependencies` or `peerDependencies`.
2. DSNs come from the environment: `VITE_SENTRY_DSN` (inlined into the site build) and `SENTRY_DSN` (read at function runtime). Neither is committed. Reporting is on only for a production build / `VERCEL_ENV=production` when the DSN is set. Preview and `vercel dev` stay quiet.
3. Modest client and server options: `tracesSampleRate` 0.1, no session replay, and `dataCollection` with user info, cookies, headers, bodies, query strings, and stack-frame variables off. SDK 11 removed `sendDefaultPii`; that object is the replacement. React 19 reports through `createRoot` (`reactErrorHandler`). The existing `ErrorBoundary` still draws the fallback, including on public fill and the motion gallery, which had none.
4. Source maps upload only when `SENTRY_AUTH_TOKEN` is set, via `@sentry/vite-plugin` with org `palm-street-web` and project `slate`. Without the token the plugin is not loaded and the build does not emit maps. With the token, maps are `hidden` and deleted after the build so they are not deployed. A failed upload logs a warning and does not fail the Vercel build. Release name, when present, is `VERCEL_GIT_COMMIT_SHA`.
5. CSP `connect-src` on both policies (studio and embeddable public fill) allows `https://*.ingest.us.sentry.io`. Tracing headers stay on same-origin browser requests and are not attached to Anthropic or Neon from the function.
6. `/api/auth-email` is the Edge runtime. `@sentry/node` does not run there. It is a forwarder; its failures stay in the Vercel log.
   Alternatives:

- A dependency of the published package. Rejected: every embed would install and possibly bundle Sentry.
- Hard-coding the DSN. Rejected: the repo is public.
- Session replay. Rejected for this pass: form answers are personal, and the fill path should stay small.
- Always uploading source maps. Rejected: the token is not on Vercel yet, and the build has to succeed without it.
  Consequences:
- The public fill downloads a Sentry chunk after the form request has started. It is not on that first request, but it is extra bytes on a cold visit.
- Stack traces stay minified until `SENTRY_AUTH_TOKEN` is set on Vercel.
- Preview deployments do not report, even if the DSN is present there.
  Revisit when: auth-email needs its own edge SDK, or source maps are uploading and we want commit association (`setCommits`).

## ADR-070 — QA pass 2026-10: scrolling, guards, plain-language errors

Date: 2026-10-04 (integrated 2026-10-05)
Status: accepted (2026-10-05) — Caleb said "yes to all, ship it". He set the direction on 2026-10-04: test and fix every question type and option, and "errors should have normal human text, not weird error codes; the user should be able to understand" ("fix everything, errors in plain language"). The defaults below are the calls made under that direction. On 2026-10-05 he accepted the recommended answers to the open questions: answers a logic jump passes over are not sent (part A §4, amending ADR-015); portable links on the live site show the preview-only notice; answers survive a reload in the same tab for 30 minutes with Start over beside the banner; 2-digit years use a sliding window (decision 7); the ZIP-only service area for Location (GAP-27) waits. The remaining **Needs Caleb** items stand as built until he says otherwise.
Context: A QA pass on 2026-10-04 tried every question type and option in the studio and on public forms. It found respondents trapped (pick limits nobody could meet, optional questions with no way past, bounds set the wrong way round, a Retry that could never work after a part failed to download, a fill page reloading itself mid-form), owners misled (a "N schema issues" banner quoting internal ids, Publish going ahead with forms that trap people, "You're live" after a publish that failed, a share link for an unpublished cloud form that could never submit) and error text full of codes, raw server messages, "localStorage" and ISO dates. Hotfixes already on `fix/qa-pass` (2785430) made the preview frames scroll, kept the live preview's picks, opened each question at its top, brought errors into view (`shakeInvalid`) and stopped the engine running the ADR-025 storage migration. Seven workstreams then fixed the rest in parallel from that base: w1a inspector guards, w1b editor / publish / share, w2a choices and logic, w2b fields / text / media, w3 studio shell, w4a respondent network and the submit Function, w4b studio network / sign-in / Build with AI. This ADR records them together. The engine core had 347 B of its 50 kB budget left for all of it.
Decision — the defaults applied:

1. **Choice limits nobody is trapped by.** The inspector keeps Min / Max Selections to whole numbers (Min ≥ 0, Max ≥ 1) and says in place, with a one-tap fix, when Min is above Max, Min is above the choices (counting "Other"), or Max is above the choices (w1a). At runtime the engine never traps anyone: the effective minimum is min(Min, choices + Other) and a Max below it is ignored (`pickLimits`, part A §1). The submit Function caps a multi pick with the same rule and never refuses a short list (part D). The maximum blocks further picks, and the question says "Pick up to N" / "Pick at least N" before the first tap (part A §2). Build with AI never drafts an impossible pick count (w1a, w1b).
2. **Multi choice is Required when it needs at least one pick.** The inspector's "Required (At Least One)" sets Min to 1 ("At Least One Like" on swipe cards, w1a); "required" stays "at least 1" everywhere, including Build with AI. Single choice gained its Required toggle (w2a).
3. **Optional means skippable.** Optional single choice, yes / no and single picture choice (part A §3), and the numbers scale, NPS, legal consent, stars and faces (part B §1) show a quiet **Skip** while unanswered, and Enter skips; once answered, **OK** keeps the answer. (Review fixes, CON-04: optional means `required: false` is set; a question with no `required` stays one-tap.)
4. **Publish waits only for what would trap or break respondents.** The editor's banner lists every issue in plain words, naming each question by its title (never an id, never "schema"). It folds with Hide / Show, folds itself after a tap on a phone, keeps a question's issues as they were while it is being edited (until 1.5 s after the last change), and leaves a question just added alone until the owner moves on (w1b). Tapping an issue opens the question. One policy decides what blocks: `schemaIssueBlocks` (examples/\_admin/formChecks.ts) for the engine's checks — two questions sharing an id; a required photo-to-mark or availability grid with nothing to use; sign-up slots with none to take — and `studioIssues` for settings only the studio edits — a pick count nobody can meet, no options, two options with one value, a scale with more points than the form can draw (101), a redirect that isn't a web address. (The repair pass moved what the engine now reads safely to heads-ups: a max length below 1 or with a decimal, a 0 MB size, a decimal file count, a bare address that opens as https:// on Slate's pages, a phone question with no country — read as US numbers; and a slider is never "too many points". The review fixes did the same for bounds set the wrong way round — a number or date ignores both, a scale is drawn from the lower end, a multiple pick drops a Max below its Min — and a step that can't count, read as 1.) Everything else (a skip to itself, which falls through; an empty checklist or contact block; a rule on a later question, an answer the question no longer offers, an unfinished rule; slots in the past) is a heads-up that never blocks. Publish — the editor's pill and the Share panel — shows up to three blockers and "Show me"; "You're live" follows only a publish that landed (w1b).
5. **Dropdown: a bare Enter never picks.** Enter picks only after the respondent moved to a row; otherwise it is OK, which keeps what the box shows or asks for a pick (part A §6).
6. **Redirects.** A redirect without a scheme gets https:// in the inspector (one-tap "Fix", w1a), and the engine reads `example.com/thanks` as https while `/path` stays on the page's own site (w2b). An address that can't be a web page blocks Publish with a plain message. (Amended by the review fixes, CON-06: the engine resolves a redirect the way a link on the page does, as on main, and Slate's own pages hand it the full address of one typed without https://.)
7. **Dates.** A 2-digit year uses a sliding window (`expandYear`, dateValue.ts): the year from 89 years ago to 10 years ahead that ends in those digits, so in 2026 "26" is 2026 and "99" is 1999 (Caleb, 2026-10-05; the first build read every 2-digit year as 20xx); 3-digit years and years before 1900 are refused in plain words ("Please check the year. It should be 1900 or later."); limits are said in the form's own format ("Pick a date on or after 01/02/2026"), never ISO (part B §5).
8. **Sharing an unpublished cloud form asks to publish first.** The Share panel offers Publish instead of the portable link (w4b): that link kept answers on the respondent's own device, where the owner never saw them. On the live site every portable link, cloud id or device-only id alike, opens to "This is a preview link, so it can’t take answers. Ask whoever sent it for the form’s published link." before anyone types (w4a; one sentence for both, at integration).
9. **A public fill page never reloads itself mid-form.** A question whose on-demand part failed to download says "This question didn’t load. Check your connection, then tap Try again." Browsers refuse a module that failed once without asking the network again, so Try again reloads the page, only on the respondent's tap, and `resume="tab"` (ADR-017 addendum) brings the answers back. The app's preload-error handler never reloads a respondent's page by itself (the studio still reloads once to pick up a new build, ADR-046) and no longer turns a failed import into an empty one (w4a). (Amended by the review fixes, CON-05: the engine reloads only when the form keeps its answers across a reload, `resume` on; otherwise Try again asks for the part again in place.)
10. **Plain words everywhere.** Every message touched says what happened and what to do next, with no codes, statuses, "Error:", raw server, Postgres or S3 text, and no developer words; the raw error goes to `console.error`. Studio errors go through `userNeonError` (w4b), respondent errors through `fillCopy.ts` (w4a), and `PersistErrorToasts` replaces anything that still looks technical with a plain fallback. `checkSchema`'s messages are owner copy too (w1a), so a host matches on `kind`, never on text.
11. **Anything ambiguous got the conservative option**, listed under Needs Caleb.

### Part A — Choices nobody is trapped by, and the respondent's path (workstream w2a)

Drafted 2026-10-04 as its own ADR-070; points 1–3 and 5–6 follow Caleb's direction, point 4 amends ADR-015 and needs his OK.
Context: The QA pass of 2026-10-04 found respondents stuck or misled on choice questions and on logic: impossible Min / Max Selections ("Pick at least 3" and "Pick at most 2" alternating forever, "Pick at most -1" with nothing picked); a maximum that only complained after OK; optional single choice, yes / no and picture choice with no way past them; a dropdown whose bare Enter stored the first row; required questions revealed by a later answer that were never asked (Review listed them "Not answered" and "Looks good" sent the form anyway); an edit from Review that walked the respondent through every later question again; answers from an abandoned branch still sent; Review and piping showing `r1: c2` grid codes, `slate-file://…` refs and ISO dates; on phones, an unticked option that still looked ticked (sticky `:hover` styled like "picked"). The engine core had 347 B of its 50 kB budget left for every QA fix together.
Decision:

1. **Pick limits a respondent can always meet.** `pickLimits(q)` (validation.ts) is what a multi choice, a picture choice with `multiple` and swipe cards hold a respondent to: the minimum is a whole number and at most the choices on offer (Other counts as one); a maximum below 1 or below that minimum is ignored (no maximum). Saved forms keep their numbers; only what is asked changes. The studio stops owners saving such limits (the inspector guards, workstream w1a); this keeps forms saved before that answerable. "Pick at most N" now reads "Pick up to N".
2. **The rule up front, and the maximum blocks.** The question says its rule above the choices ("Pick up to 3", "Pick at least 2", "Pick 2", "Pick as many as you like"; swipe cards "Like up to 3"). At the most picks, the other choices step back (`aria-disabled`), a tap on one only shakes it, and a letter key does nothing (`togglePick`); a like past the maximum springs back and says why. An error clears as soon as the picks change, by tap or by key. Other text naming an option already ticked says "You already picked “Cheese”. Type something different." instead of a count that contradicts the screen.
3. **Optional means skippable.** An optional single choice (list or package cards), yes / no (buttons or swipe card) and single picture choice show a quiet, outlined **Skip** while nothing is picked, and Enter skips; once answered they behave as a required one does (a tap on a choice moves on). The inspector now offers Required on single choice.
4. **The respondent's path (amends ADR-015).** `pathOf(visible, answers)` replays the form from the first step the way `go_next` moves (a matching logic jump, else the next step) up to the first ending. It is a pure function of the answers, so ADR-015's objection to excluding skipped answers ("'skipped' becomes path-dependent") no longer holds. Three rules use it:
   - **Revealed questions are asked.** An advance first goes to any answer-bearing question on the path before where it was going that the respondent hasn't seen: one a later answer revealed, or one an edit put on the path. Then it returns to where the respondent was going (Review, or the next question) instead of re-showing the answer that revealed them. Questions a jump passes over are not on the path, so jump-based branching is unchanged.
   - **An edit from Review comes back to Review** (after any questions the edit revealed). A submit that sends the respondent back to a question (a sign-up slot that filled, ADR-066) does not.
   - **Answers off the path are not sent.** `getSubmitAnswers` (`visibleAnswersForSubmit`) keeps only the questions on the path, as it already left hidden ones out (ADR-005); the answers stay in state, so taking that branch again brings them back. This replaces ADR-015's "answers to skipped questions … still included in the submit payload if their `visibleIf` passes". The Review step lists the same questions.
     Navigation does not re-validate questions already seen, so a field that lets a respondent through on purpose (every sign-up spot gone, point 6) is never bounced back.
5. **Answers in words.** The Review step reads grids by their row and column labels (empty rows left out), files by name (or "2 files" when a local file carries no name), sign-up slots by name or "Sat, Oct 10 · 9–10 AM", availability as "Mon 9–11 AM", and marks a required question still unanswered ("Needs an answer"). Piping names files (never a ref) and reads slots ("10/10/2026 9:00 AM") and availability on a 12-hour clock; a grid still pipes as `row: column` values (rare in a title, and the core has no room).
6. **Fields.** The dropdown picks on Enter only after the respondent moved to a row (arrows, typing, a pointer that moves); otherwise Enter is OK, which keeps what the box shows (a prefilled answer too) or asks for a pick; the list opens on a tap, click, typing or arrows, and phones aren't focused on arrival. Sign-up slots answer a tap that can't be taken right under that slot, and with every spot gone and no waitlist the question says "Sorry, every spot is taken." and OK moves on without a pick (the server needs no change: it never required a pick). Ranking drags by pointer events (a finger by the grip ⠿, so the page still scrolls), has 44 px buttons on touch, keeps focus on the item moved, reads "Keep this order" until something moves, and keeps its order when the options change. A required grid with gaps names the row ("Please answer “Food” too.") and marks it. Hover looks sit behind `@media (hover: hover)`, and letter-key hints list the real keys and hide on touch screens.
7. **Paying for it: multi choice and the Review step load on demand**, like the picture grid and the dropdown before them (ADR-064, ADR-065). Forms the studio makes open with a welcome screen, so both are loaded before they're reached. The Review chunk imports none of the core's own modules: the core passes it the rows on the path and its formatter (`ExtFieldProps.review`), because a lazy chunk that imports a core module makes the bundler split that module out of the core, and the extra chunk boundaries cost more than the move saved (measured: +118 B the first way).
   Numbers:

- Engine initial load: **49,653 → 49,669 B** gzip of 50,000 (the allowance for this workstream was +110 B).
- On demand: MultiChoiceExt 2.3 kB (new), ReviewExt 4.1 kB (new; it shares the sign-up and availability formatters), SwipeField 4.8 → 5.6 kB, PictureChoiceExt 2.3 → 2.9 kB, RankingExt 1.2 → 2.0 kB, SignupSlotsField 4.8 → 5.2 kB, MatrixExt 1.4 → 1.7 kB, DropdownExt 2.5 → 2.6 kB, ChoiceCardsField 2.2 → 2.3 kB. `styles.css` 30.0 → 31.1 kB gzip.
  Verified: unit and integration tests 1,550 → 1,617 (`choiceLogic`, `choiceFlow`, `choiceFields`, plus updated snapshots and copy); Chromium at 1280×800, 1280×640 and 375×667 (touch): the maximum blocks by tap and key, an unticked option looks untouched on touch, min 3 / max 2 can be finished, a bare Enter on a dropdown asks for a pick, a revealed question is asked before Review, Review reads a grid in labels, an edit returns to Review, Skip on optional single choice and yes / no, key hints hidden on a phone, the sign-up over-limit message 8 px under the slot tapped, "every spot is taken" then OK to the end, swipe Max Likes, a finger drag on the ranking grip with no text selected, 44 px ranking buttons, and errors on tall grids brought on screen.
  Alternatives:
- Clamping only in the studio (the verifier's first suggestion, for the budget). Rejected: forms already live would still trap people, and the clamp costs about 80 B.
- Blocking navigation on any question that fails validation (a "safety net" before Review or the ending). Rejected: a field that lets someone through on purpose (every sign-up spot gone, a blocked microphone) would bounce them back forever.
- Keeping ADR-015's retention of skipped answers and only hiding them on Review. Rejected: Review would no longer show what is sent.
- Moving the Review step on demand with plain imports. Rejected after measuring (point 7).
  Consequences:
- Public behaviour: `onSubmit` no longer receives answers to questions a jump passes over on the final answers (point 4); hosts that relied on ADR-015's retention get what the respondent's path holds. `questionsVisited` is unchanged.
- New public-facing copy, all plain: the rule lines, "Skip", "Keep this order", "Needs an answer", "Sorry, every spot is taken.", the swipe and grid messages.
- With every sign-up spot gone and no waitlist, a required sign-up is sent without a pick. Closing the form automatically once every spot is taken would need its own ADR.
- An untouched ranking still stores the order shown when OK ("Keep this order") is pressed.
- Multi choice and the Review step show the on-demand placeholder for one round trip if a form opens straight on them without a welcome screen.
- The server now enforces choice limits with the same rule as `pickLimits` (QA CH-16, part D), never refusing a short list; `qaIntegration.test.tsx` checks the two agree for every mix of options, Other, Min and Max.
  Revisit when: owners want a jumped-over answer kept on purpose (a hidden-field style question), or a host needs `pathOf` exported.

### Part B — One-tap questions can be skipped, typed answers are read as people type them (workstream w2b)

Drafted 2026-10-04 as its own ADR-070; the calls below were the QA pass's defaults for fields, text and media.
Context: The QA pass found respondents trapped or misled by the fields themselves: an optional rating with no way past it, a stray Enter recording one star, "1,000" refused while "0x0A" passed, "26" stored as the year 0026, pasted text cut silently, Return submitting long answers on phones, messages that said "Minimum is 1" or "Earliest allowed date is 2026-01-01". The brief (§5) makes one-tap questions auto-advance and says nothing about skipping them.
Decision:

1. **One-tap questions get an OK / Skip row** (numbers scale, NPS, legal consent, stars, faces; `ext/TapActions.tsx`). A tap still answers and moves on after the commit beat. Optional and unanswered: a **Skip** button, and Enter moves on. Required and unanswered: no button, and Enter says what to do ("Please pick a number", "Please choose an option", "Please pick a rating"). Answered (after Back): **OK** keeps the answer. The slider already had OK. (Single choice, yes / no and picture choice are the choice workstream's, under the same rule.)
2. **A stray Enter never answers.** Stars and faces focus their row, not the first icon; Enter picks only the icon the arrow keys moved to. Each star is named by the value stored ("0 stars", "4.5 stars").
3. **Typed text is never cut.** The `maxlength` attribute is gone: near the limit a counter shows "9410 / 10000", red past it, and OK says "Keep it to 10 characters or fewer". A limit below 1 counts as unset; with none, text stops at 10,000 characters, what the server keeps. On touch screens (`hover: none`) Return starts a new line in long text; OK submits.
4. **Numbers as people type them.** "1,000", "$150", "1 500", "2,5", full-width digits and the question's own prefix or unit are read; hex, exponents and "Infinity" are not ("Please use numbers only, like 1500"). Range messages say the range in the question's units ("Enter a number from 0 to 3 windows"). Bounds set the wrong way round (min above max) are ignored on number and date questions, and a scale draws them in order, so a live form never asks for something nobody can give. The stepper's + / − keys step only where the number can't be negative.
5. **Dates.** A 2-digit year uses the sliding window of decision 7 ("26" is 2026, "85" is 1985), in the boxes and in prefill links alike; 3-digit years and years before 1900 are refused in plain words; "/", "-" or "." finish a box; a pasted date fills all three; a partly filled date says "Please finish the date (MM/DD/YYYY)"; an impossible one names the month ("February 2026 has only 28 days"). Limits read in the form's own format. Stored answers and their parsing (`dateValue.ts`) are unchanged.
6. **Scrolls aren't answers.** A touch that turns into a page scroll leaves the slider and the stepper as they were; the availability grid needs a ~0.5 s rest (was 0.32 s) before a drag paints, with the held cell filling in; a quick up / down flick that runs off the signature pad scrolls the page and leaves no ink.
7. **Keyboard-only hints** ("press Enter", "press a number", "tap a key (A, B)") are hidden on touch screens.
8. **Messages stay announced**: each field touched keeps its message slot in the page (`aria-live`, tied to the input with `aria-describedby`).
9. **The numbers scale loads on demand** (CoreFieldsExt, with NPS and legal), paying for the core bytes above.
   Numbers: engine core 49,653 → 49,757 B gzip (+104; the workstream's allowance was +110). On demand: CoreFieldsExt 3.6 → 6.3 kB gzip with its new shared helpers (the scale, date and number typing, phone wording, TapActions), ScaleStyledField 3.4 → 4.2, DateExtField 3.1 → 4.1. `styles.css` 30.0 → 31.2 kB gzip.
   Alternatives:

- Keeping one-tap questions tap-only and making the studio default them to required. Rejected: an optional question nobody can skip isn't optional.
- Cutting pasted text with a notice. Rejected: the person loses what they pasted; showing the count and refusing OK keeps it.
- Reading "1,5" as fifteen (US grouping). Rejected: a comma followed by one or two digits is a decimal comma everywhere it appears.
  Consequences / risks:
- A required rating shows no button until it's answered; Enter explains, a tap answers.
- Long answers are limited to 10,000 characters in the form, as the server already was.
- A 2-digit year more than 10 years ahead reads as last century ("37" is 1937 in 2026); the box shows the year it read, so a person can type all four digits.
  Revisit when: owners ask for a per-question "can be skipped" switch on choice questions, or a date question needs 2-digit years more than 10 years ahead.

### Part C — The studio (workstreams w1a, w1b, w3, w4b)

- **Inspector (w1a).** Number fields keep what the owner types on screen until they leave the field (`SlateNumberInput`), so "0.01", "30" or "12" no longer snap back mid-typing; each complete number is saved as leaving would save it (review fixes, STU-4). Guards under the fields say what can't work, with a one-tap fix: pick limits ("Set Min to 2", "Swap them"), scale points and steps ("Count by 1"), stars from 0, the redirect ("Fix"), file size ("Use 32 MB") and count, the phone country (a list of the countries the phone check can read), sign-up slots that end before they start, fall on a past day or repeat. New options get a value nothing else uses, so delete-then-add never ticks two rows. A new Location question starts without half a service area (no radius before a business location).
- **Editor, publish and share (w1b).** The banner and the publish gate (decision 4). Logic rules stay drafts until finished, keep numbers as typed, and only reach earlier questions; deleting a question that rules use says so and removes those rules; a duplicate doesn't copy the link name. Opening the editor writes nothing; a failed save reads "Not saved" in the header with the sentence on hover. Closing a form whose close date has passed or whose cap is reached asks first. Crafted portable links can't freeze a tab (a scale is capped at 101 points) or wear the studio's own theme. Plain words for trash, damaged data, storage sizes and sign-in.
- **Shell (w3).** Dialogs close when the page changes, and Settings keeps its own dialogs (Esc and presses on a dialog no longer close Settings). On a phone, a swipe that starts on an outline grip scrolls; the card lifts after a 250 ms rest (ADR-062 §5 amendment). The Responses reader, the Larger / Largest text sizes and the test-run theme toggle fit the window.
- **Network, sign-in and Build with AI (w4b).** Build with AI works again: the model fills a smaller shape (`api/_modelForm.ts`, ADR-039 addenda), and every `/api/generate` failure is owner copy with a `retry` flag. Save, load, feedback and sign-in errors are plain sentences (`userNeonError`); the load-error screen offers Sign out when the session is the problem; the offline studio's Feedback no longer calls the production auth host.
- **Integration.** The live preview's label names the question's type ("Live preview · Number"), never its id, and a forced mode reads "Always dark" (it said "Schema forces this mode").

### Part D — Respondents' network, uploads and the submit Function (workstream w4a)

- Plain respondent errors for submit, unlock, load and uploads (`fillCopy.ts`): one voice for rate limits and "too big", an iPhone photo that can't be opened, a lapsed owner sign-in asked to sign in rather than for a password.
- A public form never reloads itself mid-fill (decision 9); the resume banner can be tapped (it sat under the stage); `resume="tab"` keeps a reload, back / forward or a discarded tab in the same tab only (ADR-017 addendum; since the review fixes, SEC-2: a copied tab takes it too, and it is offered back only for 30 minutes); a taller embed frame on phones (ADR-054 addendum); prefill keeps a multi pick's first picks up to its max; the phone question keeps the number as typed when the number checker can't download; a portable link without a form id gets one from the whole token.
- `submitresponse` (`neon/functions/submit-response/answerShape.ts`, ADR-046 addendum): choice answers keep option values, each once, a multi pick capped at its max with the engine's clamp and never refused for being short (CH-16); a matrix keeps every published row (it kept 20) and their column values (GAP-14, review fix SRV-2); a value the published question no longer lists — an option, grid row or column removed while someone was answering, or a typed Other — is kept as text, cut at 500 characters, each once (review fix SRV-1); text is kept up to the 64 KiB body cap (it was cut at 10,000 characters without a word); a voice note's typed text is kept even when the owner turned typing off, because the page offers typing when the microphone is blocked (MEDIA-17).

### Integration (2026-10-05)

The branches were merged into `qa/integrated` in the order w1a, w1b, w2a, w2b, w3, w4a, w4b (`--no-ff`, the full suite after each), keeping both sides of every conflict:

- **One issue list, one blocking policy.** w1a's `formIssues` and w1b's `ownerIssues` overlapped. The banner and the publish gate use `ownerIssues` (w1b's sentences and rule checks) with w1a's `studioIssues` folded in; w1b's blocking rules for engine checks became `schemaIssueBlocks` in formChecks.ts, which `formIssues` uses too. w1a had also blocked a skip to itself, an empty checklist and an empty contact block, none of which trap anyone, so they are heads-ups.
- **Build with AI:** w1a's `pickLimits` (no "Other" and no forced like on swipe cards) for multi and picture choice, w1b's `numberBounds` for numbers, and w4b's rewritten prompt with w1b's "a required multi_choice needs at least one pick" added back.
- **Phone:** w2b's `phoneCountry` / `phoneProblem` (which already carried w1a's US fallback), plus w4a's outer catch that keeps the typed number if anything else in the check fails.
- **Copy written twice:** the backup import dialogs (w1b, w3) keep one version; the editor's "Not saved" (w1b, w4b) keeps w1b's fallback sentence; `PersistErrorToasts` keeps w1b's publish-error folding and w4b's titles and `looksTechnical` guard.
- **The live site's portable links:** w4a's notice for every portable link replaced w4b's narrower early return, and `PREVIEW_LINK_MESSAGE` is now w4a's `LINK_PREVIEW_ONLY` sentence.
- **Tests changed for a behaviour change, not loosened:** a crafted 0–2,000,000 scale is still capped at 0–100 by the sanitizer, but the numbers scale now draws at most 21 cells (w2b), so the render shows 0–20; a device-only portable link on the live site now gets the notice, and a new case checks the offline studio still opens its own links; two studio tests' router mocks keep the real route hooks, because dialogs now follow the route (w3).
- New cross-workstream tests (`qaIntegration`, `editorIssues`, `formChecks`): the server keeps exactly the picks the engine lets through for every mix of options, Other, Min and Max; the banner carries the studio's checks and the one blocking policy; the live preview never shows an id.

### Repair pass (2026-10-05)

The retest of the integrated branch found what was still failing, 27 regressions and the messages still not plain; one repair workstream fixed them on `qa/repair` (fast-forwarded into `fix/qa-pass`). Each fix has a test (`qaRepair`, `qaRepairStudio`, and the files the change touched).

- **Respondents.** A `pattern` that came through JSON (a string or `{}`) is ignored instead of throwing on Enter, and portable links drop it (NEW-01). Max length is whole characters (2.5 is 2), "1 character", an emoji counts once; limits read "10,000" and "$1,000 to $1,000,000", and min = max says "Enter 0". Prefill reads "1,000", "$1,500" and dates in the form's order (GAP-23). Local files pipe as "2 files" (MEDIA-04). Review titles show piping resolved and US phones as written. Nothing is saved once an ending is reached and a resume never lands on it, so a portable link's reload can't send twice (R12). A held Enter never confirms; Skip on Enter waits 500 ms after a question appears (one-tap questions, single choice, yes / no; R14), and Skip is the quiet outlined button everywhere (R13). The keyboard reveal (GAP-04) fires only for a text box in the question and a drop of more than 150 px at the same width, once per focus (R3); typed boxes say "next" on the phone keyboard; checked on an iPhone 17 Pro simulator (iOS 26.5): the "next" key shows and OK sits above the keyboard, clear of Safari's floating address bar (`scroll-margin-bottom` on the OK row). A swipe card still flying when Back is pressed decides nothing (EXTRA-1); a refused like is brought into view (R9). Options past the maximum dim again — the choices' entrance fills `backwards` only — and a refused tap says why under the option, or under a picture grid (R5, R6). A finger lifts a ranking row only after resting ~250 ms on its grip (R1); a second tap at the same spot moves the same item again (GAP-15); narrow phones stack ↑ ↓ so labels keep whole words (R8). A grid stacks whenever a header's word can't fit its column, measured in `MatrixField` (any column count, any width), and headers never break inside a word (R7). The resume banner wraps instead of squeezing its buttons (R2); long file names end in "…" (GAP-12). Scales draw up to 101 cells, so a numbers scale saved before the 21-point check keeps its top values; a portable link keeps a slider's ends and only coarsens a step finer than 1,001 stops (R4, R11). The upload filter reads "pdf", "jpg, png", "images", treats .jpg and .jpeg as one, and takes every file when it can read none of the list (R19, R22); a stale "wasn't added" note goes when a file is removed (R21); the photo checklist refuses a file the browser can't draw (MEDIA-08). Keyboard-only hints, "press Enter" inside Welcome / Statement and "or drag and drop" hide on touch screens (GAP-26). The "!" before a message is drawn by CSS with empty alt text, so screen readers read the sentence alone. Photo pickers say "That file isn’t a photo we can open. Try a different photo." (`SLATE_IMAGE_TYPE_HINT` is "Try a different photo."). Options that share a value count once in `pickLimits`, as the server already did, and every studio page that shows a form to a respondent shows each value once (CH-05).
- **Studio.** The live preview no longer focuses its fields (`data-slate-preview`, read by `focusAfter`), a Tab counts for the preview only when it moves focus there at once, and a studio number field waits a frame before settling only when the preview took the focus (S4, S15; review fixes). Its step counter sits at the question's foot (CH-02, MEDIA-02b). The test run's frame holds still and an inner box scrolls, so the form's light / dark toggle stays on screen (R17); studio chrome breaks words only when they can't fit (R20). Checks reworded for what the engine does, as heads-ups (R16, R23, above); a slider gets no points check below 1,001 stops (R4, R10); Max Length below 1 is no limit (R18); an Accept list the filter can't fully read is said with a fix (R22); picture option links are checked (blank or not https); Other turned off is said once (R25); the banner names the option for a bad price, the grid setting that can't work, the slot to fix, an unnamed checklist and only what's missing on a location. The banner heading and the guards' fix links are ink (R24, AA). A failed duplicate says "try again"; Restore all rolls each form back to Trash on failure (R27). One publish toast (COPY-14). Build with AI keeps a real 0 bound (R15) and never shows an unworded error. Responses read dates in the form's format (the CSV keeps ISO), phones as written (the CSV keeps E.164), "Removed option" for a deleted option's studio code (review fixes), no empty grid rows (and every column of a several-per-row grid), titles with piping as "…"; preview, HEIC, storage and device-save failures are plain sentences.
- **Pages.** A path nothing serves ("/forms/abc/example.com/thanks", "/thanks-page") gets "We couldn’t find that page. Check the link you were sent." from the public bundle, with no raw path and no studio button (F27). The embed snippet carries a one-line script, and the embedded form posts `slate:top` on each new question: a host page scrolled past the frame brings its top back into view (GAP-25, ADR-054 addendum).
- **Paying for it.** Comments inside object literals and JSX children ship in the unminified bundle: the ones in the themes, decorations, the toggle and the form state moved to where the bundler drops them (−660 B). That paid for every core fix here. Engine core: 49,739 → **49,574 B** gzip (426 B under 50,000).
- **Server.** No Function, migration or database change. `submitresponse` already counted distinct option values (CH-05). Everything here ships with the normal site deploy.

### Review fixes (2026-10-05)

A review of `fix/qa-pass` (edc2ae7) confirmed findings in the engine, the studio and the submit Function. Three groups fixed them in parallel from that base, each fix with a test, on `qa/rf-engine`, `qa/rf-studio` and `qa/rf-server`; the branches were merged into `qa/rf-integrated` in that order (`--no-ff`, the full suite after each), and `fix/qa-pass` was fast-forwarded to it. Caleb's calls of 2026-10-05 are marked. A fix that changes an earlier decision says so here, and that decision points back; the open questions are Needs Caleb 13 and 14.

**Engine (`qa/rf-engine`).** Each fix has a test (`reviewFixes*` and the files the change touched).

- **The respondent's path (ENG-01, CON-01, ENG-05; amends part A §4).** `pathOf` replays the form in the order the respondent meets it. A step reads what had been given by then — the steps on the path so far, the questions before it, the link's prefill — so a rule that reads a later answer, or jumps to a question a later answer shows, never drops the answers given after it (main's editor allowed such rules, and reordering makes them). A question shown only by a later answer comes right after the answer that shows it, then the path goes on where it was going unless its own jump leads elsewhere, so the answer that revealed it is always sent. Navigation, the Review rows and the submit read this one path, with the Other and service-area indexes from all questions (`state.path`); an edit from Review returns to Review only while the answers still lead there (a jump past it wins); a jump back to an earlier question still goes back. Rules still read hidden questions' kept answers and earlier answers off the path, as on main. Review lists its rows in the order the respondent met them. The score counts the answers that are sent (CON-07).
- **One fill id (ENG-03, SEC-1; Caleb's call).** `SubmitMeta.fillId` (new, optional): a UUID per fill, saved with the tab's answers and restored by Resume; Retry and a submit that sends the respondent back keep it; "Submit another" and Start over make a new one. The public fill sends it as the existing `submitId`, so a submit whose reply was lost, then a reload and Resume, is the response migration 021's `submit_key` already stored — no second response, no second sign-up spot. The offline store keys a fill the same way (`_submissionStore.ts`). Checked end to end on the offline dev server.
- **Tab saves expire (SEC-2; Caleb's call).** A `resume="tab"` save is offered back only within 30 minutes of the last answer (one without a readable time is deleted); a successful submit clears it and the banner keeps Start over. The ADR-017 addendum, README and `Schema.ts` now say a tab save goes with a copied tab (duplicated, reopened, restored).
- **Try again (CON-05, SEC-4; Caleb's call; amends decision 9 and ADR-016's "the one place the library touches navigation").** The engine reloads the page only when the form keeps its answers across a reload (`resume` on). Without it, Try again asks for the part again in place (it works with bundlers that forget a failed download) and the message says the page can be reloaded; the engine never reloads a host's page.
- **Skip only with `required: false` (CON-04; Caleb's call).** A one-tap question (numbers scale, NPS, legal, stars, faces) or a single choice, yes / no, single picture choice or package cards shows Skip only when `required: false` is set. A missing `required` — every rating made in main's studio — stays one-tap as on main; Enter says what to do instead of skipping. The inspector's Required switch shows an unset numbers scale, stars, faces or NPS ticked, as the form treats it, and writes true / false (it already wrote explicit values). The slider keeps main's OK-skips-unless-required.
- **Redirects (CON-06, ENG-10, SEC-5; amends decision 6 and the Consequences line "a redirect without a scheme is https").** The engine resolves a redirect the way a link on the page does, as on main: an npm host's `thanks`, `?done` and `#done` stay on its page. Slate's own pages (the public fill and the test run) hand the form the full address of one typed without https:// (`withWebRedirects`, `examples/_admin/redirectUrl.ts`, now home of `normalizeRedirectUrl`), and "https:example.com/thanks" reads https://example.com/thanks, so the editor's heads-up names the page that opens.
- **Smaller.** validate reads `maxFiles` and `maxPicks` below 1 as the field and the server do (ENG-02); prefill trims a multi pick with `pickLimits` (ENG-04); Skip on Enter waits 500 ms on picture choice, swipe yes / no and package cards (ENG-06); a held Enter never confirms a typed box or a multi-part field (ENG-07); Review shows no step badge (ENG-09); a unit never follows a bound of 1 (COPY-R15); Accept words read as meant — "PDF, Word", "Excel" — and other words are left out instead of becoming endings that refuse every file, and `image/*` takes SVG (CON-03); refusals name the endings ("…takes JPG photos only.", COPY-R2 and the final QA check); refusals are said by a region that's always in the page (COPY-R8); the swipe deck says what Undo does and "removed from your likes" (COPY-R11); a crafted portable link never blanks the page (SEC-3); picture labels keep whole words on a phone (the badge sits in the line of text) and an error brought into view mid-slide keeps 16 px below it (final QA check).
- **Engine budget.** 49,574 → 49,827 B gzip (+253 of the group's 300; the core imports the on-demand chunks by file name, so any change to one moves this by a few bytes). Paid for by two comments that shipped inside an object literal and between JSX children (−215 B) and three spots written in fewer bytes (the step counter, `set_answer`, `go_back`).
- **Server.** None: `fillId` travels as the `submitId` the Function already takes.
- **Verified.** `VITE_ADMIN_OFFLINE=1 npx vitest run` and the new `tests/e2e/respondentLayout.spec.ts`; Chromium on the offline dev server: the path cases, the Review rows and payload, the fill id across a reload, the 30-minute save, Try again with and without resume, Skip on unset ratings, the test run's redirects, the JPG refusal, picture labels in all 12 themes at 320–1280 px, and the swipe message at five sizes in six themes.

**Studio (`qa/rf-studio`).** The review found the studio still out of step with the engine in places; each fix has a test (`reviewFixesResponses`, `reviewFixesPublish`, `pinPhotoCopy`, and the files the change touched).

- **Checks.** Bounds set the wrong way round are a heads-up said for what happens ("Min (10) is more than Max (2), so neither limit is used"; "so the scale runs from 1 to 10"; "Max (2) is less than Min (3), so Max is ignored" on a multiple pick), with Swap; a step that can't count is a heads-up too; a date question's reversed limits get a guard with Swap; `checkSchema` says the same (ENG-11, STU-3, COPY-R5).
- **Responses.** Typed text is never hidden: only the studio's own option codes (`opt_` and six characters, or the older `opt_1`…) read "Removed option"; any other value a question no longer lists shows as stored, "Other: …" with Other on, else marked "(no longer an option)", the same in the reader, search, the CSV and the Summary, whose bars filter to the responses they count (STU-1, STU-2, CON-02, COPY-R3; this replaces the "Removed option" default in Needs Caleb 12). The CSV keeps phones E.164, as main did (CON-08).
- **Publish.** "You're live" (toast, sound, Live dot) waits for the publish's write to land, also when an edit merged into it, and a failed republish says the earlier version is still live (STU-5, STU-6, COPY-R1).
- **Saves.** A studio number field saves each complete number as leaving would (150 in a 1–100 field saves 100) and saves on blur with its current props, so a phone tap after it is never undone and closing the editor never keeps "15" of "150" (STU-4). A form whose save failed is kept and sent again when the editor opens ("Not saved" until it lands) or the connection comes back (STU-8).
- **Smaller.** Trying Stars never rewrites a scale's range; the guard offers "Use 1 to 5" (STU-9). One namer for every banner line (COPY-R6), Max Files' note and fix agree (COPY-R4), reserved link names say why (COPY-R7), a redirect stays with its ending (STU-7), the AI counter is announced once (COPY-R9), quiet notes and Hide / Show are ink (COPY-R10), the quota copy and the password placeholder say what's true (COPY-R13, COPY-R14), Restore all says "Restored" only once saved, and the pin photo picker speaks plainly.
- **Budget and version.** Engine core 49,574 → 49,568 B gzip (the `checkSchema` wording paid for inside schemaCheck.ts). MIGRATION_NOTES has a 1.0.0-beta.2 entry and the package is `1.0.0-beta.2` (CON-09).

**Server side (`qa/rf-server`).** Three findings, fixed with the decisions given for them. Each fix has tests (`submitClampQa`, `formClose`, `answerShape`, `aiModelForm`).

- **SRV-1: an answer from a page holding an older schema is never dropped.** The Function clamps against today's `published_schema` (the body carries no schema version), so an option, grid row or column the owner removed and republished while someone was answering vanished from that response: a required question stored blank behind a thanks screen. A value the published question doesn't list is now kept as text, like a typed Other: cut at 500 characters, once, never blank or nested; a grid keeps up to 100 rows it doesn't list (keys up to 64 characters). With Other on, such a value no longer takes the one typed slot from the respondent's own words, so ADR-063 §5's "one typed entry per list" becomes "each entry once". Limits stay non-trapping: a multi pick is still capped at its Max with the engine's clamp (`pickLimits`), and Min is never enforced. Responses reads these as the studio reads any value a question no longer lists (Studio, above: "Removed option" only for the studio's code of a deleted option, any other value as stored) and, on a grid, "Removed row" / "Removed column", never their codes. Tests that pinned the old drops changed with the behaviour.
- **SRV-2: every grid row is stored.** The Function kept a grid's first 100 published rows while the engine draws and requires them all. It now keeps every published row (the published list and the 64 KiB body bound them), and the studio's loader (`examples/_admin/answerShape.ts`) keeps up to 10,000 keys per answer instead of 100. Alternative not taken: holding Publish back above 100 rows ("Grids can have up to 100 rows. Split this one into two."), because forms already published would still lose rows and owners would get a limit the engine doesn't have.
- **SRV-3: Build with AI reads option extras by question type** (`api/_modelForm.ts`). The sign-up slot patterns ran on every option, so a package card's "20 seats", "Capacity 150" or "18:00-23:00" became slot spots and times no card shows. They are read only on `signup_slots` now; elsewhere such lines stay card features as written. "up to N" is a price range only on an option priced below N (the first such line; the documented "up to 12000" with price 8000 is unchanged), and the undocumented "max N" is gone. A revision sends "spots:" and the day and time back only for sign-up slots.
- Engine core unchanged at 49,574 B gzip (+0). Tests on this branch 2,154 → 2,167; `tsc` 29; `npm run build` and `npm run build:examples` pass.
- Checked in Chromium on the offline studio (1280 × 800 light, 375 × 667 dark, touch): Responses read "Removed option", "Edging, Removed option, Other: my own words", "Food: Removed column / Service: Good / Removed row: Poor" and all 120 rows of a 120-row grid, with no codes. Build with AI, through the dev server's own `/api/generate` against a local stand-in for the model, drafts a Garden card with all five lines at $2,000–$5,000 and a Hall card that keeps "up to 500" and "max 10" as lines at $1,500; the revision prompt carries no "spots:".
- Redeploy: `submitresponse` only (`answerShape.ts` is the one file in its folder that changed). `api/_modelForm.ts` ships with the site. Order unchanged: submitresponse, then the site.

**Integration (`qa/rf-integrated`).**

- **Conflicts, both sides kept.** `formChecks.ts` imports `normalizeRedirectUrl` from its new home, `redirectUrl.ts` (engine), and `TYPE_LABEL` for `ownerName` (studio). The README's Form props keep the engine's `resume` row and the studio's `onPartialChange` row (the answers on the respondent's path, which is what the engine's `Form` passes it). Everything else merged cleanly and was read where two groups changed the same file: `Inspector.tsx`, `_submissionStore.ts`, `responsesFormat.ts`, the `inspectorGuards` and `answerShape` tests, the README and this ADR.
- **Where the fixes meet.** The server keeps a value the published question no longer lists (SRV-1), and Responses reads it as the studio's fixes do: the studio's code for a deleted option reads "Removed option", any other value shows as stored ("Other: …" with Other on, else "(no longer an option)"), and a removed grid row or column reads "Removed row" / "Removed column". The studio's Max Files note ("0.5 counts as 10") now holds for the whole form: validation reads a `maxFiles` below 1 as 10 too (ENG-02). MIGRATION_NOTES' 1.0.0-beta.2 entry (studio) follows the engine group's changes: Try again reloads only with `resume`, a tab save goes with a copied tab and is offered back for 30 minutes, Skip needs `required: false`, a redirect resolves the way a link on the page does, and `SubmitMeta.fillId`, the Accept words and the path's answered-by-then rule are listed.
- **Engine core: 49,574 → 49,821 B gzip** (179 B under 50,000): the engine group's +253 and the studio's −6; the server group's +0.
- **Verified.** `VITE_ADMIN_OFFLINE=1 npx vitest run` after each merge: 2,154 → 2,225 → 2,284 → 2,297 tests, all passing. `tsc`: 29 errors, the same set as before. `npm run build`, `npm run build:examples` and `scripts/engine-size.mjs` pass.
- **Deploy.** `submitresponse` (SRV-1, SRV-2), then the site, which carries `api/_modelForm.ts` (SRV-3) and `api/generate.ts`'s quota copy (COPY-R13); no migration. Rollback: the site first, then `submitresponse` (Server changes, below).

### Audit fixes (2026-10-09), studio

A second audit (main at b63db8d) tried the offline studio in the browser and read the cloud-only paths. Four findings reproduced in the browser (A1–A4); thirteen were claims about cloud paths that can't run offline (B1–B13), plus three client-side privacy items the studio owns (F1, F4, F6). Every B claim was tried first as a Vitest test against `formsRemote` / `submissionsRemote` / `StudioInbox` with the Neon client mocked; all thirteen reproduced, none was refuted. Each fix keeps its test (`tests/audit*.test.ts(x)`); nothing under `src/` changed.

**Forms cache and writes.** (B1) A refresh whose GET overlapped a save replaced the cached form with the server's older row once the write left the queue, so a reopened editor seeded stale content and the next keystroke wrote it over the saved change; the merge now keeps a local record while its write is queued or on the wire, and any record this browser changed — or whose write landed — after the fetch went out (`localWriteAt` against `fetchStartedAt`, own clock only, so another device's clock never decides). (B4) Unpublish, the closing settings and tracked links roll back when their write fails, as publish does, with their own toast title, and "Unpublished" / "Form closed" wait for the write to land (`updateForm(id, patch, { rollback, failTitle, onLanded })`). (B9) Every form write's persist event names its form and the editor listens for its own only. (B10) A permanent delete forgets the form's responses only once the row is gone (001's cascade removes them server-side); a failed delete keeps them with the restored form. (B13) A failed create is logged and said. (B5) A write still on its way holds a `beforeunload` prompt, and Sign out asks first (Wait / Sign out anyway).

**Responses cache.** (B3) A failed response write put back a whole-store snapshot, undoing every newer local change; it now puts back only the rows it touched, and leaves alone any of them something else changed since. (B8) Rows with a write on the wire are left as this browser has them by the poll, a manual Refresh and a form load. (B7) When a reload finds a form's answers incomplete, the Responses page loads them again instead of sitting on its skeleton. (B13) Export CSV isn't offered in Trash; bulk trash marks read what it trashes.

**The bell.** (B2) Past 2,000 live responses the capped known list made the overflow "new" on every poll. Whatever the cap drops now moves a received-at floor (`slate-admin-known-floor`) and only responses newer than it and not in the list count as new.

**Offline studio.** (A1) Closing is cloud-only, like the password: on this device alone the panel shares the portable link, which carries the schema and never honoured a closing. Chosen over carrying `closesAt` / `maxResponses` in the portable payload, which would have made a link anyone can mint claim a closing. The dashboard says Closed whatever the status. (A2) A Build with AI request ends after 60 s with the "took too long" sentence and Retry; Cancel stops it and returns to composing; Escape and the backdrop stop it and close the modal. (A3) Backup and CSV file names carry the owner's own date; a dropped dash no longer leaves two spaces. (A4) A full slot says how far over it ends up, with the right plural.

**Files and privacy.** (B6) The storagesign helpers answer null when the request itself fails, and the thumb and voice-note loaders say so instead of loading forever. (F1) Only a stored file's own ref is ever fetched, shown or opened; a bare URL in a file answer (local or legacy data, a restored backup) is not. (B12, F1) A backup's shape is checked on import, its responses read as the server's rows are, and in a file answer only stored refs survive. (B11) The panel says uploaded files aren't in the backup. (B13) The file lightbox traps focus and gives it back. (F4) `beforeBreadcrumb` and `beforeSend` cut every URL-shaped field at its query string, so a presigned storage link never reaches Sentry. (F6) Sign-out and any change of account forget `slate-ai-*` and the bell's read state along with the stores — chosen over keying them by user id, which would have kept the previous owner's prompts on the shared disk.

**Verified.** 2,305 → 2,372 tests (`VITE_ADMIN_OFFLINE=1`), `npm run build:examples` green, `tsc` 32 → 32 (the 32 are main's; none new). Browser, offline studio at 1280 × 800: no Close now / Schedule row offline, Closed badge on a closed draft, backup and CSV names dated locally with no double space, "All 1 spot is taken … over by 2", Cancel / Escape / backdrop all end a hung generate request, and the 60 s timeout shows "That took too long" with Retry.

**Needs Caleb.** (a) `tsc --noEmit` on main counts 32 errors, not the 29 recorded above; none are in the studio. (b) B5's Sign out prompt wording ("Some changes aren't saved yet … Wait / Sign out anyway"). (c) B2's floor means a response restored from Trash after the floor passed it is not announced as new (it never was new).

### Engine budget

- Base 49,653 B gzip. Per workstream: w1a −30 (one condition walker and an `add()` helper paid for the plain checkSchema messages), w2a +16, w2b +105, w4a +21; w1b, w3 and w4b 0 (studio only). Integrated: **49,739 B** (+86), 261 B under 50,000. The merge needed no further moves: the deltas overlap (+112 summed).
- Moved out of the core into on-demand chunks: multi choice (`MultiChoiceExt`, new, 2.3 kB), the Review step (`ReviewExt`, new, 4.1 kB; the core hands it its rows and formatter), and the numbers scale (into `CoreFieldsExt` with NPS and legal, 3.6 → 6.4 kB with the shared typing helpers). Helpers only on-demand fields use live in on-demand-only modules (`ext/fieldMessage.tsx`, `ext/scaleCells.ts`, `ext/TapActions.tsx`, `logic/dateEntry.ts`, `logic/numberEntry.ts`, `logic/phoneText.ts`, `logic/pickRule.ts`, `logic/reviewText.ts`): a helper exported from a core module ships in the core, and a module shared by the core and a lazy chunk becomes a chunk of its own; both cost about 100–120 B when measured.
- Other on-demand chunks, base → now (kB gzip): AvailabilityField 4.9 → 5.3, ContactInfoField 2.1 → 2.6, DateExtField 3.1 → 4.1, FileUploadExt 4.7 → 5.6, NumberStepperField 2.5 → 3.3, PhotoChecklistField 3.1 → 3.4, PictureChoiceExt 2.3 → 2.9, RankingExt 1.2 → 2.0, ScaleStyledField 3.4 → 4.2, SignatureField 4.0 → 4.6, SignupSlotsField 4.8 → 5.2, SwipeField 4.8 → 5.6, MatrixExt 1.4 → 1.7, LocationField 4.0 → 4.2. `styles.css` 30.0 → 32.5 kB gzip (outside the budget).

### Server changes, deploy order and rollback

- **One Function changes:** `submitresponse` (`neon/functions/submit-response/answerShape.ts`, w4a and the review fixes SRV-1, SRV-2; no other file in the folder changed): `neon functions deploy submitresponse --src neon/functions/submit-response`. `storagesign` is unchanged. **No migration**, no database, Data API or Function env change.
- **Site:** the SPA and the Vercel `/api/generate` route ship together in the normal site deploy: `api/generate.ts`, `api/runGenerate.ts`, `api/_modelForm.ts` (new; the leading underscore keeps it from becoming its own Function), `api/generateFormSchema.ts`, `api/extractDocument.ts`. `api/mapGeneratedForm.ts` runs in the studio's own bundle.
- **Deploy order: submitresponse → site**, in one sitting.
  - New Function, old site (the window between): safe. It keeps what an old page sends: option values, every published grid row, text up to the body cap, and, as text, a value whose option, grid row or column the owner removed after the page loaded (SRV-1; before that fix it dropped those, so a page holding an older schema lost them). The one thing it trims from such a page is a multi pick past a Max the owner lowered meanwhile, by the engine's own rule.
  - Old Function, new site (the wrong order): a voice note answered by typing because the microphone is blocked, on a question with typing turned off, is stored empty (MEDIA-17), and grid rows past the 20th are dropped. So the Function goes first.
- **Rollback: the site first, then submitresponse** (each back to its previous deployment). Nothing in the database to roll back: answers the new Function stored have the shapes the old pages and Responses already read (an older studio shows a removed grid row by its key, and only a grid's first 100 rows; the rest stay stored). Rolling the Function back while the new site is live brings the MEDIA-17 loss back, so it comes back last.

### Verified

- Tests: 1,550 → 2,090, all passing (`VITE_ADMIN_OFFLINE=1`). `tsc`: 33 → 29 errors (w1b fixed LogicEditor's four; none new). `npm run build`, `npm run build:examples` and `scripts/engine-size.mjs` pass.
- Browser, on the offline studio (Chromium, 1280 × 800 light and 375 × 667 dark, touch): the banner lists studio and engine checks in plain words, folds, and folds itself after a tap on a phone; the live preview reads "Live preview · Multi Choice"; a respondent finishes Min 3 / Max 2 on two choices, with Max 2 a third pick is refused by tap and by key, Skip on optional single choice and NPS, a bare Enter on a dropdown asks for a pick, "01/02/26" stores 2026-01-02 and 1850 is refused in words, "1,000" is read as 1000, a local phone number with no country saves as +1, and `example.com/thanks` redirects to https://example.com/thanks; on a portable link a blocked multi-choice chunk says Try again, the page never reloads by itself, and Try again plus Resume finishes the form with the earlier answers; with the phone checker blocked a typed number is kept and a short one gets the plain message; the `mobileLayout` e2e spec passes at 360–430 px.
- Each workstream's own checks are in its branch's commits (unit tests per finding, Playwright on its own server, light and dark, 375 px).

### Needs Caleb

1. **Answers a logic jump passes over are no longer sent** (part A §4, amends ADR-015): `onSubmit` gets what the respondent's path holds. Hosts that relied on the old retention would notice.
2. **Portable links on the live site** now always show the preview-only notice, device-only ids included (integration). Their answers could only be stored on the respondent's own device; w4b's branch had kept those open.
3. **The blocking policy** chosen at integration is the narrower one (decision 4): a skip to itself, an empty checklist and an empty contact block warn but don't block. Say if any should block.
4. **Phone country, redirects, limits (repair pass):** a phone question with no country, a redirect without https:// (Slate's own pages add it since the review fixes), a max length below 1 or with a decimal, a 0 MB size and a decimal file count are heads-ups now, worded for what happens. Say if any should still block.
5. **Scales draw up to 101 cells (repair pass; was 21):** a 0–100 numbers scale saved earlier draws in full, in wrapped rows. The studio warns above 21 points and blocks above 101; a slider is never "too many points" below 1,001 stops.
6. **2-digit years** (decision 7): resolved 2026-10-05 — a sliding window ("99" is 1999, "26" is 2026), as Caleb chose.
7. **Sign-ups:** with every spot gone and no waitlist, a required sign-up is sent without a pick (part A); closing a form automatically when every spot is taken would need its own ADR.
8. **GAP-27:** a Location question can't take a ZIP-only service area; either owners list ZIPs on it (a new setting, shared with the server's geo code) or a ZIP-to-coordinates lookup (a large data dependency).
9. **Resume on public pages stays in the tab** (`resume="tab"`); keeping answers across visits in `localStorage` stays off until he decides. Try again reloads the page only where the form keeps its answers across a reload (`resume` on, as on the public pages), and only on the respondent's tap; elsewhere it asks for the part again in place (review fixes, CON-05; see 14 (d)).
10. **Smaller leftovers:** a permanently deleted response's files are freed by the day-old sweep, not at once (MEDIA-19); a grid still pipes into a title as `row: column` values (no core room); duplicated questions keep the same title; in the offline studio the banner says "before you share" but Share isn't held back (only Publish in the cloud is); nobody checked production's logs for when Build with AI started failing (X1).
11. **Amendments in this pass** (accepted 2026-10-05 with this ADR): ADR-062 §5 (the 250 ms grip hold on phones) and the addenda to ADR-017, ADR-039, ADR-046, ADR-051 and ADR-054 (two: the taller frame, and the snippet's `slate:top` script).
12. **Repair-pass defaults:** a held Enter never confirms anything, and Skip-on-Enter waits 500 ms after a question appears; a ranking row lifts after a ~250 ms rest on its grip (touch), and a repeated tap at the same spot moves the item just moved; options that share a value are shown once (the first), not renamed, until the owner presses Fix; an answer whose option was deleted reads "Removed option" (on a question with Other, only for the studio's `opt_…` values — older hand-made values still read as typed Other text; the review fixes replaced this default: only the studio's codes read "Removed option", and any other value shows as stored); the embed snippet now carries an inline script (scrolls only, reads nothing); a wide grid stacks on a laptop whenever its headers don't fit.
13. **Answers from a page holding an older schema (w4a's CH-16 note, review fix SRV-1):** w4a's clamp dropped a choice value that isn't an option when Other is off, so a respondent whose page loaded before the owner removed or renamed that option's value lost the pick. The server now keeps such values, grid rows and columns as text, so that loss is gone. What remains: a pick past a Max the owner lowered mid-fill is still dropped (the engine's rule); a crafted request can store non-option text on a choice or grid (each value at most 500 characters, inside the 64 KiB body, as it always could on a text question), which Responses shows as stored, marked "(no longer an option)" or as "Other: …" with Other on (text shaped like a studio option code reads "Removed option"), and on a grid as "Removed row" / "Removed column"; and a list keeps every such entry, not only one typed Other (ADR-063 §5). Say if a lowered Max should keep every pick too.
14. **Review fixes, engine:** (a) A fill resent after Resume with a changed answer is the response first stored, and a duplicated tab resumes the same fill: if both are sent, the second is that response. (b) Within 30 minutes the next person at a shared device still sees "Pick up where you left off?" (Start over is beside it). (c) Rules no longer react to answers given after their question, so Back and on again goes where the form went the first time. (d) On an npm host without `resume` whose bundler can't retry a failed chunk (native ESM), the respondent has to reload, losing what that page kept. (e) An unset rating is now Required in the inspector: owners who want Skip untick it.

### Audit fixes (2026-10-09), engine

A second audit (two dev servers, Playwright, every question type by keyboard and touch) found 17 engine bugs and three code-review suspects; all are fixed on `fix/audit2-engine`, each with a test. Behaviour changes:

1. **Enter on a focused button is that button's own.** The global Enter handler returns when the key lands on a `button`, link or `radio` / `checkbox` / `option` / `slider` / `switch`, so the browser's click does the work: Back goes back, the theme toggle flips, Resume resumes, +/− step, AM/PM picks, a tile or card or grid cell toggles. Before, Enter anywhere confirmed the step (on the last question that submitted the form) and the click never fired. Enter on OK still confirms (OK's click submits); Enter on the body still confirms or advances. A held key (auto-repeat) now does nothing at all, letters included.
2. **Counters follow the path.** The "n / m" footer, the step badge, the progress bar and the slide direction read `state.path` (ADR-070 part A), not the visible list: questions a jump passes over aren't counted, a question a later answer reveals counts where it comes up and slides in forward, and the Review step never counts (it used to read "3 / 3" with no badge).
3. **Back after Resume retraces the path.** `hydrate` rebuilds the history from the path up to the resumed step, so Back never walks into a question a jump skipped (an answer typed there was silently dropped from the submit).
4. **Drafts survive Back.** Text typed, an Other box and its text, a signature's tab, typed name and ink, and a swipe deck's progress are kept in a per-form drafts map (`FormDraftsContext`, `useDraft`) across Back and forward, and cleared by "Submit another". A draft is never an answer: OK still validates and stores. Rejected: calling `onAnswer` on every keystroke, which would have let an unvalidated draft reach Review and the submit.
5. **Piped titles read what is sent.** `{{field:…}}` resolves from the path's answers (`getSubmitAnswers`), so a title never shows an answer a jump or a hidden question drops; the Review rows pipe the same way.
6. **A prefilled one-tap question continues on Enter.** Single choice (list and cards), yes / no and a single picture choice with a pick already made (a link's prefill, Back, Resume) show OK and move on with it on OK or Enter, after the 500 ms a Skip waits too.
7. **An optional stepper left untouched stores nothing** (it stored 0, or the minimum). A step or a keystroke makes the number shown the answer.
8. **A prefilled link saves nothing for Resume** until something is done: the autosave skips the first screen while the answers are still the link's own object.
9. **Digits on a 0–100 scale compose three deep**: "100" is 100 (it was 10, with a stray 0 in the next box); a pause commits what was typed.
10. **Website check**: a query or fragment may follow the host ("instagram.com?igsh=…", "example.com#top"), IPv4 hosts and accented hosts pass.
11. **Right-to-left text**: titles, subtitles, typed answers and review rows carry `unicode-bidi: plaintext`, so an Arabic or Hebrew title lines up on the right (CSS only, no bytes in the core).
12. **Portable links**: a date keeps its `DD/MM/YYYY`; `visibleIf` and `logic` are kept only in the engine's shapes (a malformed one crashed the page); questions are capped at 200 and option, row and column lists at 100; a link without an ending gets a plain "Thank you!" (OK on the last question went nowhere); a link's `formId` is kept only when it is a `portable_` id or a form in this browser (any other would plant answers under someone else's local form). The engine itself now treats a condition it can't read as never holding, and shows a question whose `visibleIf` isn't a condition.
13. **Password changed mid-fill (401 on submit)**: the page brings the password screen back with the reason instead of a Retry that could only fail again; the tab keeps the answers for Resume (`PasswordChangedError`, a `notice` on `FillGate`).
14. Smaller: Cmd/Ctrl + A or P in a time box is the browser's own, not AM/PM; "Type instead" while a recording saves lets OK go with the typed answer, and the upload landing later never replaces it; a position landing after "Type it instead" is dropped (request token); Shift + arrows on the availability grid paint from a busy time too, as the hint says; the picture-choice images carry `referrerPolicy="no-referrer"` like the other images; the answers view's map link needs finite coordinates.

**Engine budget.** The core was at 49,924 B (76 B left). The ten sound presets, the typewriter tick and the finale chord, with the Web Audio engine (`pixieMallet.ts`), moved to an on-demand chunk (`formSoundsSynth.ts`): `formSounds.ts` keeps the registry and `resolveFormSound`, `<Form>` starts the download on mount when a form's sound is on, and a form with its sound off never fetches it. Core after the fixes: 48,294 B (1,706 B left).

### Alternatives

- One ADR per workstream. Rejected: one QA pass, one record. w2a's and w2b's drafts (both numbered 069) became parts A and B, so code comments citing ADR-070 still point at the right text.
- Two issue lists (the engine's `checkSchema` words for the banner, the studio's own for Publish). Rejected: the owner would read one thing and be blocked by another.
- Moving more of the core on demand to make room. Not needed: 261 B were left after integration, and the repair pass found 660 B in comments that shipped by accident.

### Consequences

- Public API, additive or behavioural: `resume: boolean | 'tab'` (a tab save goes with a copied tab and is offered back for 30 minutes; review fixes); `SubmitMeta.fillId` (review fixes); `checkSchema` message text (kinds unchanged); `onSubmit` without answers a jump passes over (A §4), on a path whose steps read the answers given by then (review fixes); bounds set the wrong way round are ignored and a scale draws them in order; a scale draws at most 101 cells (repair pass; it was 21); a redirect resolves the way a link on the page does, http and https only (review fixes; it was "a redirect without a scheme is https"); Skip only with `required: false`, and Try again reloads only with `resume` (review fixes); `focusAfter` doesn't focus inside `[data-slate-preview]`; a held Enter (key repeat) never confirms; `SLATE_IMAGE_TYPE_HINT` reads "Try a different photo."; text answers stop at 10,000 characters when `maxLength` is unset (the server keeps up to 64 KiB).
- New respondent copy throughout (part A, B, D), all plain; no new public types beyond `resume` and `SubmitMeta.fillId`.
  Revisit when: Caleb answers the items above, a host asks for `pathOf` or `pickLimits` to be exported, or the core needs room again (the next candidates are the remaining eager fields).

---

## ADR-071 — Security audit 2026-10: server-assigned slugs, Function timeouts, API hygiene

Date: 2026-10-09
Status: proposed
Context: A second security audit (2026-10-09) read every migration and all three Functions end to end, took a read-only catalog of production, probed the live Functions and the Vercel layer, and walked the respondent and studio pages. One MEDIUM: ADR-057/061 closed the anonymous slug walk, but any signed-in Data API caller could `INSERT` a form with a chosen 8-digit slug and read the unique index's answer — 23505 for another account's live or trashed form, "slug is retired" for a deleted one, 201 when free — an unthrottled membership test over the slug space that the 50-form quota never charged, because failed inserts roll back, and open sign-up (ADR-036) makes "signed in" reachable. A second MEDIUM on Vercel: nine helper modules under `api/` deployed as anonymous Serverless Functions (no handler, so a GET cold-started `ai`, pdf.js or `@sentry/node` and crashed 500). Then a row of LOWs: the Functions' own Postgres sessions had no statement or lock timeout while the Data API roles have 3 s / 8 s; `forms.name` / `schema` / `published_schema` had no size bound and `op=form` serves `published_schema` for free; `meta.score` was stored as the browser sent it; `feedback` rows were unbounded and `authenticated` held update/delete grants with no policy behind them; pgcrypto's functions are PUBLIC-executable in `public`, so the Data API exposes `gen_salt`, `armor`, `crypt`, … as anonymous RPCs; a long digit string became `Infinity` and was stored as JSON `null`; a non-integer `STORAGE_SIGN_MAX_BYTES` removed the owner upload cap instead of failing closed; a sent sign-in code lingered in `auth_email_pending` until the next webhook's sweep; PDF extraction had no deadline and never destroyed the document; `/api/auth-email` forwarded any unsigned POST upstream and relayed upstream error text; `/api/generate` answered with Vercel's default `public, max-age=0, must-revalidate`; CSP `connect-src` allowed every Neon tenant; `/forms/{slug}/` (trailing slash) got the studio's `frame-ancestors 'none'` while the router served the fill page; respondent pages contacted Google Fonts and sent Sentry performance traces.
Decision:

1. **The database assigns every new form's slug** (migration 022, `forms_slug_lock()`). On INSERT of a row whose id does not exist, the client's slug is ignored and the trigger draws 8 random digits absent from `forms` (live and trashed) and `retired_slugs`, under the per-slug advisory lock (87123002), so two inserts drawing the same number serialize and the second draws again. The one client value honoured is the account's **own retired slug** while no form holds it (restoring a backup, ADR-057). An upsert of an existing id (a save) returns early and the UPDATE branch pins the stored slug (015), so nothing is drawn for a save and pre-ADR-043 word slugs keep working. No slug-shaped error reaches a Data API caller any more: a stranger asking for a live, a trashed, a retired, a free, a malformed or the `new` slug gets a fresh slug every time, and the answer never confirms or denies anything about other accounts' links. The studio's `insertForm` reads the slug back (`.insert().select('slug').single()`) and treats it as authoritative; the 23505 resend stays for the unique-index race only. `allocateNumericSlug` remains as the local-mode allocator and the cloud placeholder.
2. **Size bounds** (022): `char_length(name) <= 200`, `octet_length(schema::text) <= 1 MB`, same for `published_schema`. The studio caps the name input at 200 (`FORM_NAME_MAX`) and clips on write; today's largest form is 1.7 KB.
3. **feedback** (022): message 1–5000, path ≤ 500, email ≤ 254; `revoke update, delete from anonymous, authenticated` (011 granted select + insert, 013 took select back; the rest were pre-013 default privileges). RLS was already forced with 013's owner-role policy.
4. **pgcrypto: not fixable from a migration here.** 022 revokes execute from the Data API roles on every `public` function whose `probin` names pgcrypto — but only where `neondb_owner` owns the function. On this project all 36 are owned by `cloud_admin` (Neon created the extension), so `REVOKE` would be a silent no-op and `ALTER EXTENSION … SET SCHEMA` / `DROP EXTENSION` are refused. The block therefore prints a NOTICE naming them and the harness reports "36 still executable by a Data API role". Options for Caleb: ask Neon support to move the extension to a non-exposed schema or hand ownership to `neondb_owner`; or accept the surface (no data is reachable, the 3 s anonymous statement timeout bounds CPU, and PostgREST only calls functions with zero args or one unnamed text/bytea arg). Our own callers (`try_fill_password`, `set_form_fill_password`, `consume_ai_generation`) are SECURITY DEFINER and unaffected either way.
5. **Function session ceilings.** Every statement runs as the table owner with `statement_timeout = 0`. Checked on a throwaway branch (2026-10-09): pg's `statement_timeout` / `lock_timeout` Pool options are startup parameters that Neon's proxy drops (0/0 on both the direct and the pooled string); `options: '-c …'` reaches the server on the direct string and is refused (08P01) on the pooled one; a `SET` on each new connection reaches the server on both. So all three Functions `pool.on('connect', …)` → `set statement_timeout = 8000; set lock_timeout = 4000`, and keep pg's client-side `query_timeout: 10_000` as the backstop that holds whatever a transaction pooler does with a session SET. A slow plan, a stuck advisory lock or a runaway bcrypt now fails fast as a 503 instead of pinning one of the five connections per isolate. Migrations run over the **direct** connection string from now on (SETUP.md), so a leaked pooled session can never time one out. Follow-up worth its own ADR: a dedicated role for the Functions with `ALTER ROLE … SET statement_timeout`, which needs no session SET at all.
6. **Numbers**: `clampForQuestion` returns `undefined` when `Number()` of a digits-only string is not finite (400 digits read as `Infinity`, which JSON would have stored as `null`).
7. **Quiz score, server side.** `meta.score` from the browser is dropped; the Function stores `computeScoreCore(publishedSchema, sanitizedAnswers)` (`submit-response/scoring.ts`), the same rules as the engine's `computeScore` (ADR-016) written for an untyped schema, agreement checked on 500 random schemas. The CSV Score column (`csvExport.ts`) therefore always matches the published options. Local-mode studio keeps the engine's own figure.
8. **auth_email_pending**: the row is deleted once Resend accepted the mail (keyed on email + the digest that was claimed), so a live-looking code never waits for the next webhook's hourly sweep; a failed send keeps the row for the retry.
9. **`STORAGE_SIGN_MAX_BYTES`** goes through `intEnv` (1 … 1 GiB, else the 32 MiB default) like every other limit; a typo keeps the cap.
10. **`api/_lib/`.** The nine helpers and `_modelForm` (now `modelForm.ts`) live under `api/_lib/`, which Vercel never deploys; only `generate.ts` and `auth-email.ts` remain at the top. A test pins the layout and that nothing imports the old paths.
11. **PDF extraction** opens with `isEvalSupported: false`, runs open + read under a 25 s `Promise.race` deadline, destroys the document in `finally`, and reports the deadline as a 400 `DocumentExtractError` in plain words ("That PDF took too long to read…"); the quota unit is still spent (the unit is charged before the PDF is read, ADR-051), but the function is free again in 25 s instead of 180.
12. **`/api/auth-email`** answers 401 itself when any of the three `x-neon-*` signature headers is missing, 413 over 16 KB (Content-Length first, then the read body), and reports an upstream non-2xx as one fixed sentence with the upstream's status; the upstream's own text stays in the Vercel log.
13. **`/api/generate`** sends `Cache-Control: no-store` on every answer.
14. **CSP** `connect-src` names the exact hosts: the `submitresponse` and `storagesign` Functions, the auth host, the Data API host, and Sentry's ingest — plus one pattern, `https://*.aws.neon.tech`, for the branch's Object Storage endpoint (where presigned PUTs go). The server branch had pinned that endpoint to a guessed value (`https://br-calm-darkness-ax6lho6c.storage.c-4.us-east-2.aws.neon.tech`, the documented `<branch-id>.storage.<cell>.<region>.aws.neon.tech` shape); at integration (2026-10-09) the real host could not be read without making an upload, so the pattern already live today — known to allow those PUTs — stays instead. Pin it once `AWS_ENDPOINT_URL_S3` on `storagesign` has been read. `*.neon.tech` (every Neon tenant) is gone; `img-src https:` stays (owner-chosen pictures, ADR-053). Google Fonts hosts leave `style-src` / `font-src`. A third header rule gives `/forms/{slug}/` (trailing slash) the embeddable policy; the closed rule's source excludes it (`(?!new/?$)` keeps `/forms/new/` closed). Tests pin that the framable set equals what the router serves as fill after its own trailing-slash strip.
15. **Respondent privacy.** Inter (variable, `opsz` + `wght`) and JetBrains Mono 400/500 are self-hosted from the fontsource packages (devDependencies) through `examples/fonts.css`, declared under the family names the engine's tokens already use, so nothing under `src/` changes and Vite ships the files from `/assets`; `index.html` has no Google Fonts links. `initSentry({ tracing })`: the public entry points pass `false` (no `browserTracingIntegration`, `tracesSampleRate` 0), the studio keeps ADR-069's 0.1; `sentry.ts` no longer initialises on load (both entry points call it).
    Deploy order (one sitting; today's site and Functions keep working after each step):
16. `psql "$DIRECT_URL" -f neon/migrations/022_slug_server_assigned.sql` (direct connection string, never `-pooler`), then `npx neonctl@latest data-api refresh-schema --project-id odd-voice-53972178 --branch production --database neondb`.
17. `npx neonctl@latest functions deploy submitresponse --src neon/functions/submit-response --project-id odd-voice-53972178`, then `… deploy storagesign --src neon/functions/storage-sign …` (keep `NEON_AUTH_URL`), then `… deploy authemail --src neon/functions/auth-email …` (keep `RESEND_API_KEY`, `NEON_AUTH_URL`, `AUTH_EMAIL_FROM`). No new env.
18. Merge `fix/audit2` (the integration of `fix/audit2-server`, `fix/audit2-studio` and `fix/audit2-engine`, below); Vercel builds the site, which carries the studio's and the engine's fixes too (neither touched a Function or the database). Then re-probe: `GET /api/runGenerate` → 404, `POST /api/auth-email` with no headers → 401 from Vercel's edge (no Function log line), `/forms/<slug>/` → `frame-ancestors *`, a public upload still lands (`*.aws.neon.tech` in `connect-src`).
    Rollback: the site (Vercel), then the Functions' previous builds (storagesign 15, submitresponse 12, authemail 4), then 022's rollback block (end of the file; restores 015's trigger — the studio still works, it reads the slug back either way), then refresh the schema cache. `scripts/check-slug-assign.ts` runs 022, every scenario above, the three timeout mechanisms and the rollback against a throwaway branch it creates and deletes.
    Integration (2026-10-09, `fix/audit2` from main b63db8d): the three branches merged in the order server (cc13903), studio (a33086a), engine (ea4212f), each `--no-ff`. One conflict, `examples/sentry.ts`: the server's `api/_lib` import path and `tracing` option kept together with the studio's `sentryScrub` hooks. Auto-merged files where two branches met (`formsRemote.ts`, `ai/client.ts`, `WaveCAnswers.tsx`, `neonUserErrors` and `waveCStudio` tests, this file) were read: non-overlapping hunks, both intents present. One test needed the 022 shape: `auditFormsRemoteWrites` mocked `insert()` as `{ error }`, and `insertForm` now reads the slug back through `.select('slug').single()`, so the mock answers that chain (as `neonUserErrors` already did). The one deliberate change is 14's Object Storage pattern. Verified: `VITE_ADMIN_OFFLINE=1 npx vitest run` 2,449 tests (2,297 on main; first run 2,435 passing with the 10 mock failures above plus 4 timing cases — `extFields` ×2, `auditExtFields` swipe deck, `responsesInbox` big list — that pass alone; clean re-run 2,448 with one more timing case, `waveBFields` contact block, 3/3 alone); `tsc --noEmit` 32 errors (main's set, none new); `npm run build`, `build:examples` and `engine-size` (48,294 B, 1,706 under) pass; Playwright `mobileLayout` + `respondentLayout` 17/17; and in the same browser: Tab to Back + Enter goes back and Enter on the theme toggle flips it (portable link), Build with AI's Cancel and Escape end a request that never answers, and a public fill page with the Function lookup mocked loads with no console errors and its fonts from `/assets`.
    Alternatives:

- Keep client-chosen slugs and make 23505/23514 indistinguishable plus a per-account insert-attempt bucket. Rejected: a bucket charged inside the failing transaction rolls back with it, and whether the chosen slug came back is itself the oracle; only server assignment closes it.
- `ALTER ROLE neondb_owner SET statement_timeout`. Rejected for now: migrations run as that role and 021's backfill ran minutes; a dedicated Function role is the right shape (follow-up).
- Revoking all of `public`'s function grants and re-granting the few we need. Rejected: the same ownership wall (see 4), and a blunt instrument over 60+ functions.
- `@fontsource` CSS imported as is. Rejected: it declares `'Inter Variable'`, and the tokens say `'Inter'`; renaming in `src/styles/tokens.css` is a token change this pass must not make.
  Consequences:
- A new form's share link is known only once the insert returns (≈ the save round trip). The optimistic row carries a placeholder the cache replaces on landing, the path `enqueueFormInsert` already had for clashes.
- A backup restored into an account that never owned its slugs gets new slugs (ADR-057 said as much).
- pgcrypto stays exposed until Neon moves it: 36 anonymous RPCs that touch no data, bounded by the 3 s anonymous timeout.
- The Function ceiling is best-effort behind a transaction pooler (a session SET may not follow the next statement); the 10 s client timeout is the guarantee there.
- Sentry on fill pages reports errors only; performance data for the fill path comes from the studio preview and the Function logs.
- Fonts: ≈ 0 extra bytes on a cold visit (the same woff2 subsets, now from `/assets` with a one-year cache) and two fewer third-party connections.
- Unit tests: 2,361 (2,305 before): `slugLock` (the returned slug wins; resend on the race), `scoreServer`, `apiLayout`, `storageSignEnv`, `extractDocument`, `authEmailProxy`, `respondentPrivacy`, and new cases in `submitResponse` / `storageQuota` / `authEmailWebhook` (the ceiling), `formClose` (Infinity), `generateErrors` (no-store), `vercelHeaders` (pinned hosts and the one storage pattern, fonts, trailing slash).
  Revisit when: Neon hands pgcrypto to `neondb_owner` or exposes per-function Data API settings; a dedicated Function role lands; `AWS_ENDPOINT_URL_S3` on `storagesign` has been read (then pin the Object Storage host in `vercel.json` and drop `*.aws.neon.tech`).

## ADR-072 — Owners can turn on new-response emails, per form

Date: 2026-10-30
Status: proposed
Context: ADR-047 took email off submit: one address got every owner's respondents, and Resend sat on the hot path. Owners now learn about a response only when they open Slate, which is the gap local-business owners feel most (a quote request that waits a day is a lost job). ADR-047 deferred per-owner email until three things existed: a verified address per owner, unsubscribe handling, and a sending reputation to protect. Neon Functions can now run on a schedule (Function Triggers), so sending can live entirely off the submit path.
Decision:

1. **Off by default, per form.** Share → _Email me new responses_ (a switch under the password row) calls `set_form_notify_email` (023), owner-checked like `set_form_fill_password`. `forms.notify_email` is readable through the Data API with the other owner columns; a form save never sends it (it is not in `formRecordToRow`), a duplicate starts off, and a restored backup starts off.
2. **Only to the owner's own sign-in address.** The address is `neon_auth."user".email` for `forms.owner_id`, and only while `emailVerified` is true and the account is not banned. Neon Auth verified it (Google, or the sign-in code). There is no field for another address in v1, so Slate can't be pointed at a stranger's inbox.
3. **Nothing on the submit path.** `submitresponse` is unchanged and not redeployed. A new Function, `notifysend`, runs every 5 minutes (`*/5 * * * *` UTC, `POST /run`; only Neon's trigger can start it: the invocation-id header, which Neon strips from client requests). It takes a session advisory lock (87123005) so two runs never overlap, asks `response_emails_due(25)` for the forms that are due, sends each one email, and records the outcome.
4. **Counted, not queued.** There is no outbox. Per form, `response_email_state.notified_upto` is how far the last email counted; a run counts live responses after it (and after `notify_since`) and up to `now() − 10 s`, so a response that commits late with an earlier `received_at` is counted by the next email rather than skipped. Trashing a response before the email goes out takes it out of the count.
5. **Grouped.** At most one email per form every 15 minutes: 300 people filling a flyer at an event make "300 new responses", not 300 emails. The count stops at 1,000 ("1,000+").
6. **Caps.** 50 emails per owner per UTC day, 300 for everyone per day. Response emails share one Resend account with sign-in mail, and a sign-in code that can't be sent locks everyone out, so response emails must never use up the quota. Over a cap the cursor stays put: the next email (tomorrow) counts those responses too. The numbers are SQL functions in 023, changed with `create or replace`.
7. **Failure.** A failed or timed-out send keeps the cursor and backs the form off 5, 10, 20 … minutes, at most 6 hours; a later success resets it. Each send carries an `Idempotency-Key` (`resp-{form}-{upto}`), so a retry after a timeout that did go through is not a second email.
8. **No answers in the email.** Subject `3 new responses on “Roof estimate”`, one button to `/forms/{id}/submissions`, the unsubscribe link. Respondents' names, emails and free text never leave Slate, so a forwarded or leaked email says nothing about anyone, and there is nothing in it worth faking. The form name is the owner's own (published name first), flattened to one line of at most 80 characters and HTML-escaped.
9. **Unsubscribe.** Every email has a visible link and the RFC 8058 headers (`List-Unsubscribe`, `List-Unsubscribe-Post: List-Unsubscribe=One-Click`). The token is `{formId}.{HMAC-SHA256(UNSUB_SECRET, "unsub:v1:" + formId)}`, checked before any database work; a forged or cut token is a 400 that touches nothing. `GET /unsubscribe` only shows a confirm button (mail scanners open links); `POST` (the button, or the mail app's one-click) turns that form's emails off. The token only ever turns emails off.
10. **Storage.** 023 adds `forms.notify_email` and `forms.notify_since` (set by a trigger when emails go on, cleared when they go off, never movable by a client), `response_email_state` and `response_email_owner_day` (RLS forced, no Data API grants), and the job's functions (no Data API grants).
    Alternatives:

- Answers (or a preview) in the email. Rejected for v1: it puts respondents' personal information in a third-party mailbox on every response. If owners ask, an opt-in that shows only the owner's own question titles could come later.
- Send from `submitresponse` right after the insert. Rejected: Resend back on every submit, and a crowd floods the inbox.
- An outbox table filled by a trigger on `submissions`. Rejected: one more write per submit and one more table to sweep, for what a count already gives.
- A custom recipient address. Deferred: it needs its own confirmation email first.
- Push notifications. Deferred: no service worker or app today.
  Consequences:
- New Function `notifysend` with `RESEND_API_KEY`, `UNSUB_SECRET` (≥ 32 characters) and `NOTIFY_PUBLIC_URL` (its own URL, for the links); optional `STUDIO_URL`, `NOTIFY_EMAIL_FROM`. Missing any of the three: the run sends nothing and logs which.
- Deploy order: 023 → refresh the Data API schema cache → deploy `notifysend` → create the trigger → ship the site. Before 023 (or on a stale cache) the switch is hidden. Rollback: disable the trigger (stops every email at once), then the site, then 023's rollback block.
- An email arrives 0–20 minutes after a response (the 10 s settle, the 5-minute schedule, the 15-minute window).
- The unsubscribe endpoint is anonymous but does no database work for a bad token and one idempotent update for a good one; it is not rate-limited.
- Tests: `responseEmail` (token, email, the run: caps across one owner's forms, the day cap, failure and timeout, the run lock, unsubscribe GET/POST/forged), `sharePanelNotify` (the switch). `scripts/check-response-email.ts` runs 023 and the real Function against a throwaway branch: 22/22.
  Revisit when: owners ask for answers in the email, another address, a daily digest, or push; or Resend's limits change.

  Addendum (2027-01-01): the `response-emails` schedule is **off**. A 5-minute poll woke Neon Postgres even when no email was due, and the production compute stayed up around the clock. `neon.ts` keeps the trigger declared with `enabled: false` (`@neon/config` defaults a declared trigger to on if `enabled` is omitted; a trigger omitted from `neon.ts` is left alone on the remote branch). Production is still updated by CLI / console, not by merging this repo, so the live trigger has to be disabled there as well (`neon triggers disable`). Side effect: Share → Email me new responses can still be turned on, and no mail goes out until the schedule is enabled again. `notifysend`, 023, and the unsubscribe routes stay in place. Turning mail back on is `enabled: true` in `neon.ts` plus `neon triggers enable` or `neon deploy`. Sending on submit stays rejected for the reasons above; a later design would have to keep Resend off the hot path and keep the 15-minute grouping.

## ADR-073 — Titles size to the form, not the window

Date: 2026-11-03
Status: accepted
Context: Every theme's `--slate-title-size` (and `titleSize` in `src/themes/*.ts`) was `clamp(min, N vw, max)`. The form doesn't always fill the window: the studio's editor preview, or a host page that embeds Slate in a column. There the title kept the window's size and a single word didn't fit its line. "Welcome." in Swiss was 67 px in a 300 px preview and broke "welcom / e." (the wrapper's `overflow-wrap: anywhere`, GAP-12, lets it break mid-word).
Decision: `.slate-stage` is a size container (`container-type: inline-size`), and the middle term of every title clamp is `cqi` instead of `vw`, with the same numbers. Where the form fills the window nothing changes: the stage is the window's width. In a narrower box the title shrinks toward its `min`.
Alternatives:

- `overflow-wrap: break-word` on titles. Rejected: a word wider than the line still breaks.
- Fit the title with JavaScript. Rejected: measurement drifts while the title animates in, and CSS can do it.
  Consequences:
- The stage can't take its width from its content. It is block-level and full-width everywhere today, so this costs nothing.
- Embedders who set `--slate-title-size` themselves are unaffected. A `cqi` read outside any container falls back to the small-viewport size, which is the old behavior.
- Checked in the studio preview: Swiss "Welcome." at 260, 300, 375 and 554 px stays on one line (40 px). With the container removed, 67 px on two lines.

## ADR-074 — Studio settings follow the account

Date: 2026-11-03
Status: proposed
Context: Color mode, UI theme, studio size and studio sounds lived only in each browser's localStorage. An owner who signs in with Google on a second computer or their phone got the defaults again, and had to set everything twice. Caleb asked that sign-in "remembers user and settings."
Decision:

1. **One row per owner.** Migration 024 adds `owner_settings (owner_id, prefs jsonb, updated_at)`, RLS forced, no Data API grants on the table. The only doors are `get_owner_settings()` and `set_owner_settings(p_prefs)`, SECURITY DEFINER and keyed on `auth_uid()`, executable by `authenticated` only. An owner can only reach their own row.
2. **Four known keys, nothing else.** `mode` (light/dark), `uiTheme` (warm/neutral/cool), `scale` (1/2/3), `sounds` (boolean). `set_owner_settings` drops unknown keys and bad values and merges what is left into the row, with a 1 KiB CHECK on top. The client sanitizes the same way (`ownerPrefs.ts`).
3. **The account wins at sign-in.** During the boot hydrate (under the splash, so the studio opens in the account's look) the studio pulls the account's settings and writes them to the existing localStorage keys (`slate-theme`, `slate-ui-theme`, `slate-admin-ui-scale`, `slate-admin-ui-sounds`; unchanged, so every reader is unchanged). If the account has none, this device's settings become the account's.
4. **Owner changes upload.** Changing a setting in Settings or the header toggle uploads the full set, debounced 600 ms, and only when it differs from what the account holds. Applying account settings never echoes back.
5. **Cosmetic, so never blocking.** A pull that fails, times out (4 s), or meets a database without 024 leaves the device as it was and boot carries on; a failed upload is retried on the next change. Signing out or switching account stops syncing and leaves the device's settings in place, and the next account's settings replace them at its sign-in.
   Alternatives:

- Store settings in Neon Auth user metadata. Rejected: the beta SDK's update-user path refreshes the session and fires auth events, and the field has no shape check.
- A Data API table with owner-scoped RLS policies. Rejected: two RPCs are a smaller surface than a writable table, and they validate values server-side.
- Live sync between open devices. Deferred: settings change rarely; the next sign-in or reload picks them up.
  Consequences:
- Deploy order: apply 024 → refresh the Data API schema cache → ship the site. A site shipped first just keeps settings on the device until 024 is in.
- On a shared computer, an account with no saved settings inherits whatever the browser last used, and saves it as its own.
- Tests: `ownerSettingsSync` (sanitize, read/apply local keys, pull applies, empty account uploads, owner change uploads once, no echo, failures don't throw).
  Revisit when: settings grow beyond appearance (e.g. per-owner defaults for new forms), or owners want two devices to differ.

## Deferred to V2

Per brief §14, V1 explicitly does **not** include the items below. Each gets a stub ADR when the work is actually scheduled.

- ~~**File upload question type**~~ — shipped in Phase 3 with host-controlled storage (ADR-012).
- ~~**Date picker question type**~~ — shipped as segmented `date` inputs in Phase 2 (ADR-010).
- ~~**Calculator / scoring logic**~~ — shipped as option-level `score` + `{{score}}` piping in Phase 4 (ADR-016). A full expression language remains out of scope.
- **Save-and-resume from URL token** — needs a signing strategy. (Same-device resume via `localStorage` shipped in Phase 5, ADR-017.)
- **iframe / HTML script-tag embed** — different consumer model; current package is React-only.
- **Built-in analytics event bus** — `onQuestionChange` callback is enough for V1.
- **Translation / i18n** — current pattern: callers pass already-localized strings.
- ~~**Visual form builder UI**~~ — Slate is now a supported internal dev tool (ADR-018). A _client-facing_ builder remains deferred.
- **Multi-tenant form storage backend** — out of package scope.
- **Client-facing admin dashboard** — out of package scope.

---

## Breaking-change protocol

See [`MIGRATION_NOTES.md`](./MIGRATION_NOTES.md).

## ADR-076 — Aurora glows drift and breathe between steps

Date: 2026-12-18. Status: accepted (owner picked option 3 of 5 from a live preview).

Context: Sunset's (and Midnight's) Aurora art cross-faded whole pictures between steps (ADR-059): the new one faded in over the old at full strength, then the old one was dropped, so both showed at once and then the old glows vanished with a pop. The glows never moved. The owner found it rigid and chose "Drift + breathe" from five live options (soft dissolve, drift, drift + breathe, pan, bloom).

Decision:

1. **Three persistent glows.** Each step's scene (the same eight compositions) sets where the three glows sit, their size, color and strength; a two-glow scene parks the third, invisible. The glows glide there over 1.8s (transform, opacity, and `--slate-glow-col`, registered with `@property` so the color interpolates; older engines switch the color at once).
2. **One breath, then rest.** After each step every glow takes one slow breath (4.3–4.9s), then holds still. WCAG 2.2.2 and the ADR-074-era audit rule out motion that starts by itself and runs past 5s with no pause control, so the float is not a loop. The breath restarts by switching between two identical keyframes, not a remount, so the glide is never cut short.
3. **Cheap to draw.** Glows are radial gradients on HTML layers on a 1080-unit square that covers the art box like SVG `slice` (the box is a size container, so the studio preview frame works too). Only transform, opacity and one color animate; the old SVG redrew an 80-unit Gaussian blur.
4. **Calm motion** (`prefers-reduced-motion` or the wrapper's `data-reduced-motion`): no transition and no breath; the glows move straight to the step's spots.

## ADR-077 — Live form collaborators (share with another Slate user)

Date: 2026-12-18. Status: proposed.

Context: Each form belongs to one account (`forms.owner_id = auth_uid()`), enforced by RLS (ADR-036, migration 008). Owners who build a form together with a colleague or hand off a live survey to another Slate user had no way to collaborate on the same live form and responses without sharing credentials.

Decision:

1. **Email-keyed collaborator table (`neon/migrations/025_form_collaborators.sql`).** `public.form_collaborators (form_id, email, invited_by, created_at)` keyed on `(form_id, email)` with `on delete cascade` from `forms`. Emails are stored trimmed and lowercased (`CHECK`), matching `public.auth_email()`. No direct Data API table grants; RLS is forced.
2. **SECURITY DEFINER RPCs only.**
   - `list_form_collaborators(p_form_id)` — returns collaborators for any user who can access the form (owner or collaborator); returns empty set otherwise (no form-id oracle).
   - `add_form_collaborator(p_form_id, p_email)` — **owner-only** (`forms.owner_id = auth_uid()`, active form only). Validates email format, rejects self-invite (`COLLABORATOR_SELF`), serializes concurrent adds with an advisory lock, caps at 20 collaborators per form (`COLLABORATOR_LIMIT`), and never reveals whether the invited email already has a Slate account (no enumeration oracle).
   - `remove_form_collaborator(p_form_id, p_email)` — allowed for the **owner** (any email) or a **collaborator removing themselves** ("Leave shared form").
3. **RLS and permission boundaries (fail closed).**
   - `public.is_form_collaborator(p_form_id)` and `public.can_access_form(p_form_id)` are `STABLE SECURITY DEFINER` helpers, preventing RLS recursion.
   - Collaborators can view active (non-trashed) shared forms, edit/save/republish them, and view/search/export/trash their responses (`forms`, `submissions`, `form_files`).
   - Owner-only operations stay owner-only: trashing/restoring/permanently deleting the form (`forms` `DELETE` RLS stays `owner_id = auth_uid()`, and `forms_enforce_owner()` freezes both `owner_id` and `deleted_at` when a non-owner updates a form), fill password (`set_form_fill_password`), response email notifications (`set_form_notify_email`), and managing collaborators.
   - If the owner moves a form to Trash, collaborators immediately lose access (and never see the owner's Trash); restoring it restores their access.
   - Per-user form quota (`form_quota_status` and client `getFormQuotaRemote`) counts only owned forms (`owner_id = auth_uid()`), never forms shared with the user.
4. **Studio UX.**
   - `SharePanel` adds a **Collaborators** section (cloud-only, hidden gracefully if migration 025 is not yet applied or schema cache is stale): owners can add/remove Slate user emails; collaborators see who has access and a **Leave** button to remove themselves.
   - `Dashboard` shows a subtle **Shared** badge on forms owned by someone else and hides Move to trash on shared forms.
   - Collaborators save via `.update().eq('id', form.id)` instead of `.upsert()` so edits never enter the `INSERT` path.
5. **Deploy & rollback.** Deploy order: apply `025_form_collaborators.sql` → `neonctl data-api refresh-schema` → merge/deploy SPA. If the SPA deploys before 025, `collaboratorsRemote.ts` detects missing RPCs and hides the Collaborators section cleanly without errors. Rollback block in `025_form_collaborators.sql` restores 008's policies and 010's `forms_enforce_owner()`.

## ADR-078 — Phrase styling in form copy

Date: 2026-12-23. Status: proposed.

Context: Owners want to bold, italicize, underline, color, strike, or draw an animated underline under a phrase such as “all that apply”, on titles, descriptions, and other visible copy. The brief is silent. Marks have to survive publish, piping, and inspector edits, and unmarked forms must keep rendering as plain text. The engine budget stays under 50 kB gzip.

Decision:

1. **Marks live in the existing copy strings.** A phrase is wrapped as `[[b,i,d=sweep:all that apply]]`. Flags are `b` bold, `i` italic, `u` underline, `s` strike, `c` accent color, `d=` one of `sweep`, `center`, `double`, `marker`, `circle`, `box`, `scribble`, `jagged`, and `t=` draw time `fast` (350ms), `medium` (700ms, default, omitted), or `slow` (1200ms). Unknown or broken marks stay literal. Old forms with no `[[` are unchanged.
2. **The engine parses and renders.** `src/logic/richText.ts` is pure. `RichText` emits spans only for marked runs, so unmarked copy stays a text node. Colors come from theme tokens. Draw animations run only when motion is allowed.
3. **Studio highlight toolbar.** On the live preview, the owner highlights copy and lets go. A toolbar appears below the selection, stays still while they style, and can be dragged. The inspector still edits the plain words; marks whose phrases remain are kept.
4. **Owner-facing lists strip marks.** Outline titles, issue names, Responses headers, and review rows show the plain words.

Addendum (2026-12-25): a highlighted phrase may also be a hyperlink. The flag is `h=` plus `encodeURIComponent` of the address, so the mark still splits on the first colon and a URL’s own colons stay inside the flag. Allowed schemes are `https:`, `http:`, `mailto:`, and `tel:`. A bare domain such as `jw.org/medical` is stored as `https://`. `javascript:`, `data:`, `vbscript:`, and other schemes are refused. The engine renders a real `<a>`: web links open in a new tab with `rel="noopener noreferrer"`; mail and phone links do not. The studio live preview (`data-slate-preview`) keeps the click from navigating so the owner can still highlight and unlink. Portable schemas drop unsafe phrase links and keep the words.

## ADR-079 — Collaborator invite emails, and mail that can land in the inbox

Date: 2026-12-25. Status: proposed.

Context: ADR-077 let an owner add a collaborator by email, but Slate never mailed that person. A one-off invite that did go out on 2026-12-25 landed in Gmail Spam even though SPF, DKIM, and DMARC all passed. Sign-in mail from the same From address the week before landed in Inbox. The invite asked the reader to sign in or create an account and linked to `slateforms.vercel.app`, a host that does not match `palmstreetweb.com`. Every Slate template also hid the preheader in body-coloured text and sent with no Reply-To.

Decision:

1. **`invitesend` mails the collaborator after a successful add.** The studio still calls `add_form_collaborator`. Then, if `VITE_INVITE_URL` is set, it POSTs `{ formId, email }` with the owner's JWT. The Function verifies the JWT, confirms the caller owns the live form and that the address is on `form_collaborators`, rate-limits with `consume_submit_rates` (all or nothing; a rate-table error is 503), and sends one Resend message. Adding an address that is already on the form does not send again. A failed send leaves the collaborator row in place.
2. **Copy does not ask the reader to create an account.** Subject and body say who invited them and which form. The button is "Open the form". Footer: ignore it if they were not expecting it.
3. **Every Resend send carries Reply-To** (`Palm Street Web <hello@palmstreetweb.com>`, overridable). Invite mail also sets `Idempotency-Key` and `X-Entity-Ref-ID`.
4. **Preheaders stay hidden without body-coloured text.** The clip is `display:none` plus the usual 1px / mso-hide rules.
5. **Links use `STUDIO_URL`.** Default remains `https://slateforms.vercel.app` until a custom domain is attached. After that, set `STUDIO_URL` on `invitesend` and `notifysend` to the same https origin as the From domain.

Consequences: Deploy `invitesend` with `RESEND_API_KEY` and `NEON_AUTH_URL`, put its URL in Vercel as `VITE_INVITE_URL`, redeploy `authemail` and `notifysend` for Reply-To and preheader, then ship the SPA. Inbox placement also needs a custom domain on Vercel that matches `palmstreetweb.com`; code cannot fix a `*.vercel.app` link by itself.

Revisit when: Slate has a custom domain, or invite mail needs a resend button.

## ADR-080 — Outbound hyperlink click tracking

Date: 2026-12-26. Status: proposed.

Context: Phrase links (`[[h=…]]`, ADR-078 addendum) now render on live forms, including Thank You screens that point at a site, a mailbox, or a phone number. Owners want to see how often respondents tap each link. The engine stays a guest in someone else's page; tracking belongs to the hosted fill app and the Neon backend.

Decision:

1. **Live published fill only.** `PublicFill` listens for clicks on rendered `<a href>` tags and beacons `{ op: 'click', formId, url, label }` to `submitresponse`. The `<a>` keeps its real URL, so hover, `mailto:`, and `tel:` still work. `navigator.sendBeacon` with `text/plain` (CORS-safelisted) is tried first; `fetch(..., { keepalive: true })` is the fallback. Tracking never calls `preventDefault`. The editor canvas, `/forms/:id/preview`, and portable `/r?d=` links do not send clicks.
2. **Table + Function, not an anonymous RPC.** Migration `026_form_link_clicks.sql` adds `form_link_clicks` (form id, url, label, created_at) with RLS forced and no Data API grants. The Function validates the form id, URL scheme (`https:`, `http:`, `mailto:`, `tel:`), and that the URL is a phrase link on the published schema, then rate-limits with `consume_submit_rates` (IP + owner 8000/h, IP 20000/h; fail closed) and inserts. Locked forms need this tab's unlock token. Existing forms and responses are untouched.
3. **Owners and collaborators read aggregates.** `list_form_link_clicks(p_form_id)` is SECURITY DEFINER, granted to `authenticated` only, and returns rows only when `can_access_form` is true. The Responses page shows a **Link Clicks** card: label, URL, total clicks, and click-through vs submission count. Totals are used rather than unique visitors: clicks store no IP, cookie, or fingerprint.
4. **Deploy.** Apply 026 after 025 → refresh the Data API schema cache → redeploy `submitresponse` → ship the SPA. Until 026 is applied, click inserts 503 and the studio card stays empty. Rollback: SPA, Function, then 026's rollback block.

Revisit when: unique-visitor counts are needed, or phrase links can be piped.
