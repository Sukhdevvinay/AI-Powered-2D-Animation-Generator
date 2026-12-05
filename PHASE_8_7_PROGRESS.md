# Phase 8.7 Progress

## Current direction

Phase 8.7 is active. Phase 8.6 Stage 1 mocked acceptance passes, but live acceptance remains incomplete. The original long prompt hit the 12,000-token limit; the shorter three-scene prompt completed at 10,102 tokens but failed strict character-composition validation at 21.26px clearance versus the required 32px. Generic transformed-bound diagnostics and correction instructions are now strengthened and mock-tested. Incremental story planning remains under investigation; no new live request is authorized until staged-generation mocks pass.

| Milestone | Status | Evidence |
| --- | --- | --- |
| Phase 8.6 - Live story acceptance | Incomplete; short prompt failed composition validation | Long prompt output was truncated at 12,000 tokens. The shorter prompt completed at 10,102 tokens but was rejected at 21.26px character clearance versus the strict 32px minimum. No proposal was applied; preview, cancellation, apply, playback, persistence, camera, transitions, and visual review remain pending. See [live-provider report](./reports/phase-8.6-live-provider-verification.md). |
| Phase 8.7.1 - Character/artwork data contract | Complete | [Data contract](./PHASE_8_7_1_CHARACTER_ARTWORK_DATA_CONTRACT.md) |
| Phase 8.7.2 - Artwork conversion pipeline | Complete | [Pipeline design](./PHASE_8_7_2_ARTWORK_TO_EDITABLE_OBJECT_PIPELINE.md) |
| Phase 8.7.3 - Custom character/object generation design | Complete | [Generation workflow design](./PHASE_8_7_3_CUSTOM_CHARACTER_OBJECT_GENERATION_DESIGN.md) |
| Phase 8.7.4 - Generic editable character component selection and movement | Complete | Direct part selection/dragging verified; see evidence below. |
| Phase 8.7.5 - Complete individual character part editing | Complete | Component transforms, appearance editing, keyframes, persistence, and whole-character compatibility verified below. |
| Phase 8.7.6 - Editable artwork import/conversion implementation | Complete | Supported SVG conversion, image-level fallback, import review, and persistence verified below. |
| Phase 8.7.7 - Generic character/object generation implementation | Implemented; live validation pending | SVG generation, conversion, review/apply, project validation, and save/load verified with mocked provider output. Live requests returned HTTP 429. |
| Phase 8.7.8 - SVG quality validation and safe repair preview | Complete | Structural/editability reports, visual heuristics, deterministic repair preview, original preservation, and explicit Apply. |
| Phase 8.7.9 - AI-generated raster artwork support | Complete; mocked acceptance verified | Separate OpenAI Images adapter returns validated PNG/WebP proposals through the existing review/apply flow. Live-provider acceptance remains pending. |
| Phase 8.7.10 - Raster segmentation and editable reconstruction | Proposed | Generic research and validation; no category-specific reconstruction. |
| Phase 8.7.11 - Recurring asset identity and continuity | Proposed | Reusable asset identity distinct from scene instances. |
| Phase 8.7.12 - Rig-ready character generation | Proposed | Requires a truthful rig-readiness contract. |
| Phase 8.7.13 - Natural-language asset-generation acceptance | Proposed | Keep separate from Phase 8.6 acceptance. |
| Phase 8.7 overall | Active | 8.7.9 is implemented; live-provider acceptance for 8.7.7/8.7.9 remains pending. |

## Phase 8.6 composition and staged-planning follow-up — 2026-12-04

- Strengthened generic character-spacing correction diagnostics with both characters' transformed bounds and a computed minimum clearance increase. Correction instructions now name the operation families whose coordinates must change and require changed values before revalidation.
- Mocked composition correction coverage passes, including exact measured clearance, strict 32px minimum, transformed-bound feedback, successful keyframe repositioning, and timeline sampling.
- Focused planner/scene-quality suite: 68 passed, 0 failed. Production build passed. `git diff --check` passed.
- Full suite: 254 passed, 2 failed. The two failures are the pre-existing raster/artwork tests expecting `/set OPENAI_API_KEY/i` while the implementation reports `OpenAI rejected the server API key. Check its configuration.` They are documented separately and are not counted as a passing full suite.
- Incremental planning is not yet implemented. The current atomic story-outline provider/materializer boundary must be extracted before adding compact outline, per-scene, action/keyframe, and camera/transition stages with server-side checkpoints and scene-level retry recovery. No new live request is authorized until those staged-generation mocks exist.
- Controlled live composition retest: OpenRouter completed at 9,908 tokens without truncation, but the model's bounded corrections left `walk_path` targeting non-assembly object `platform`; no proposal was produced or applied. This is now the current live defect to cover with mocks before any further live request.

## Phase 8.7.4 evidence

- Added an opt-in **Edit character parts on canvas** mode in `src/App.jsx`. With it off, characters retain whole-object selection and dragging. With it on, canvas selection and dragging target individual rig parts; the character root transformer and dragging are disabled.
- An isolated browser test selected and dragged a character component. Its local position changed from `(0, 0)` to approximately `(18.46, 9.23)`, while the character root remained at `(640, 360)`.
- After autosave and reload, the edited component coordinates were still present in the isolated project's local storage.
- With part-edit mode off, a separate isolated browser test confirmed whole-character dragging still moved the root.
- At 8.7.4 completion, the Node test suite passed: 229 tests, 0 failed. The production build succeeded; Vite reported the large-chunk warning.
- Browser checks used only the temporary `127.0.0.1:5194` origin. The existing `localhost:5193` project was not interacted with. No saved user project, schema, provider, or Phase 8.6 acceptance state was changed.

## Phase 8.7.5 evidence

- Reconciled the milestone numbering before implementation; [PHASE_8_7_DESIGN.md](./PHASE_8_7_DESIGN.md) is the canonical roadmap.
- Character part scale now survives normalization and save/load while remaining optional for older projects.
- In the isolated browser, selected the head and used its canvas handles to rotate it (about 11.3 degrees) and resize it (scale X about 1.51, scale Y about 1.20). Moved the parent head and confirmed its facial children followed it.
- The part inspector changed and retained local position, rotation, scale, opacity, and fill color. Added a rotation keyframe to the selected head.
- After reload, the part transforms and appearance values, the selected head keyframe, and the character root position were still present.
- With part-edit mode disabled, dragging the character moved its root from `(640, 360)` to approximately `(670.77, 375.38)`.
- Full automated suite: `node --test` passed 231 tests, 0 failed. `npm run build` succeeded; Vite reported the existing large-chunk warning.
- Browser verification used only the temporary `127.0.0.1:5194` origin; it did not interact with the existing `localhost:5193` project or make provider calls.

## Phase 8.7.6 evidence

- Added transactional artwork intake: PNG and WebP remain image-level assets, while supported SVG is converted into editable assemblies. Unsupported SVG features retain the original artwork as an image-level object with a diagnostic; preview/cancel do not mutate the project.
- SVG conversion preserves supported primitive/path geometry, nested groups, transforms, paint, opacity, stable component IDs, and a reference to the source asset. Unsupported syntax and geometry fail closed rather than being silently approximated.
- In the isolated browser, imported `phase-8-7-6-hair-test.svg` (100×100) and confirmed its source asset and three editable components were listed. Dragging the selected hair-lock by 15 screen pixels changed local X from `12.5` to about `18.27` while local Y and scale stayed unchanged. After reload, the changed local X and source asset remained; the separate hair-back component retained local X `24` and opacity `0.6`.
- PNG and WebP browser previews identified both as raster artwork, explicitly stating they remain single image objects. Cancel left the asset library unchanged; applying PNG and WebP added image objects. PNG source-asset metadata remained after reload.
- SVG containing an unsupported `<defs>/<filter>` feature produced an explicit conversion diagnostic and was applied as one image object with no editable parts.
- Full automated suite: `node --test` passed 237 tests, 0 failed. `npm run build` succeeded; Vite reported the existing large-chunk warning.
- Browser verification used only the temporary `127.0.0.1:5194` origin; it did not interact with the existing `localhost:5193` project or make provider calls.

## Phase 8.7.7 evidence

- Added the server-side `/api/generate-artwork` endpoint in `server/artworkGenerator.js`, using the configured OpenAI/OpenRouter credentials without exposing them to the browser. The request contains only the user's prompt, not project contents.
- The first implementation requests original SVG with an allowlisted element/style vocabulary, bounded prompt/output sizes, and explicit limitation metadata. Returned SVG passes the existing source safety checks, supported SVG conversion, and `parseProject` validation before it can enter the review dialog.
- Generated assets use the existing explicit preview → Apply/Cancel flow. Supported SVG components become editable assemblies; unsupported content remains a single image-level asset with a diagnostic. Applied assets persist through the existing project save/reload path.
- Browser verification with a mocked provider generated a multi-group robot SVG, confirmed its editable hierarchy, confirmed Cancel left the asset library unchanged, and confirmed Apply plus reload preserved the vector asset.
- Four authorized live prompts (robot, delivery character, bicycle, unfamiliar nested kinetic object) were submitted without project data. All returned HTTP 429, so real-provider artwork generation and output quality could not be verified. The API now surfaces a rate-limit/quota-specific message; retry after provider availability is restored.
- Full automated suite: `node --test` passed 241 tests, 0 failed. `npm run build` succeeded; Vite reported the existing large-chunk warning.
- At the end of 8.7.7, generation produced SVG only. Phase 8.7.9 adds a separate OpenAI image-generation adapter for PNG/WebP. Automatic raster segmentation, a cross-project asset library, recurring-identity workflow, and rig-ready output remain out of scope.

## Phase 8.7.8 evidence

- Added `src/svgQuality.js`, a local analyzer that uses the existing secure SVG intake and conversion boundary. It reports structural errors, missing/invalid viewBox and dimensions, empty or invisible components/groups, unsupported elements, unusually small components, viewBox overflow, and substantial sibling-bounds overlaps.
- Editability counts come from the converted assembly; when conversion is unavailable, the SVG is accurately presented as a single image-level object with a diagnostic. Overlap and bounds checks are heuristics, not visual recognition.
- Safe repair previews only remove empty/invisible vector nodes and add missing dimensions/viewBox using the already measured import dimensions. Unsupported elements and ambiguous geometry are not rewritten. Preview/cancel leave the project unchanged; Apply stores the repaired asset and the original source as assets.
- Focused local SVG tests cover supported geometry, unsupported features, off-canvas/tiny warnings, malformed viewBox/path, repair preview, and original-source retention. No provider calls are part of validation.
- Full automated suite: `node --test` passed 247 tests, 0 failed. `npm run build` succeeded; Vite reported the existing large-chunk warning. `git diff --check` passed.
- In an isolated browser at `127.0.0.1:5197`, a local SVG with an empty group/path and a transparent component produced a safe-repair preview that converted to one editable component. Cancel left the artwork library empty; Apply retained both original and repaired SVG assets, and both survived reload. The temporary origin's local storage was cleared and its server stopped.
- Known limits: geometric overlap detection only flags high-overlap sibling bounds and may include intentional layering; it cannot judge composition, distinguish visual quality, or repair malformed/unsupported geometry that requires interpretation.

## Phase 8.7.9 evidence

- Added a format coordinator to `/api/generate-artwork`. SVG continues through the existing OpenAI/OpenRouter structured-text adapters. PNG/WebP use a separate OpenAI Images API adapter (`OPENAI_API_KEY`, optional `OPENAI_IMAGE_MODEL`, and `ARTWORK_RASTER_PROVIDER=openai`); OpenRouter raster generation is not implemented. The provider receives the user's description and fixed generation instructions, never project contents.
- Raster requests ask for a transparent background and one 1024×1024 image. PNG/WebP output is bounded to 2 MB, 8192 pixels per edge, and 16 megapixels. The server validates MIME/format, PNG checksums and decompressed scanlines, WebP RIFF/chunk structure and dimensions, and transparency-capable encoding. The browser decodes the image through the existing import boundary before preview. Transparency metadata reports alpha/transparency encoding, not whether pixels are visibly transparent.
- Added an SVG/PNG/WebP selector. Raster preview reports format, dimensions, approximate megapixels, byte size, transparency encoding, and animated-WebP status, and clearly identifies the output as a single non-segmented image object. Existing explicit Apply/Cancel and asset/project persistence are reused; no project schema changes were needed.
- Mocked browser verification on isolated `127.0.0.1:5203`: generated PNG preview displayed validation and editability limits; Cancel left the asset library empty. Generated a browser-native WebP fixture, reviewed and applied it, then reloaded and confirmed the asset persisted as one raster image. No provider request was made.
- Focused raster/API tests passed; the complete suite passed 255 tests. `npm run build` succeeded with the existing Vite large-chunk warning; `git diff --check` passed.
- Known limits: raster generation currently uses only OpenAI's Images API; live image-provider acceptance, provider quota/availability, image composition quality, and alpha-pixel visibility have not been verified. Raster segmentation is not implemented.

## Scope boundary and follow-up

## Live path-target correction follow-up — 2026-12-04

- The controlled live retest completed at HTTP 200 with `finishReason=stop` and 9,908 completion tokens, but failed before composition validation because `walk_path` targeted the primitive `platform` object instead of an assembly path.
- `executeAnimationPlan` now preserves the failed operation and tool-error metadata so the planner can produce an operation-specific retry instead of a generic validation message.
- Planner and tool-schema guidance now distinguishes custom `create_assembly` component IDs from template-instantiated component IDs. The correction explicitly requires an assembly containing an open path, the exact declared custom component ID, or root-motion keyframes when no valid path exists.
- Added mocked regression coverage for the primitive-target failure and corrected retry. The planner now returns a custom assembly path using the declared `route` component and revalidates it.
- The focused planner/quality suite passed 69/69 and the production build passed. Incremental planning is still not implemented; the next architectural task remains staged, unapplied generation with stable IDs and per-scene retry checkpoints.

## Live path-schema retest follow-up — 2026-12-04

- The fresh-origin live retest reached HTTP 200 and `finishReason=stop` at 8,910 completion tokens, but failed before composition validation because the provider emitted a four-number custom path where the editor requires at least eight numeric values.
- Updated the component schema and planner instructions to state the minimum explicitly and provide a valid four-pair example. No validation threshold was weakened.
- The QA project stayed blank and no existing project or autosave changed. No second live request was made; mocked correction coverage is the next step.

## Path-schema regression coverage — 2026-12-04

- Added strict diagnostics for incomplete path arrays, including component identity, actual count, and required minimum; no automatic padding was introduced.
- Mocked tests cover two-point/three-point rejection, valid four-point and longer paths, corrected direction-preserving plans, and repeated invalid corrections.
- Full suite: 260 passed, 2 known pre-existing raster/artwork failures. Production build and `git diff --check` passed.

## Controlled live retest after path-schema correction — 2026-12-04

- Fresh QA origin and blank project used; latest path/composition corrections were deployed and no mock route was enabled.
- OpenRouter completed the exact short prompt with HTTP 200, `finishReason=stop`, and 10,491 completion tokens in 448,336 ms.
- Path validation no longer blocked the response. The remaining live failure is composition correction: courier/robot clearance stayed at 21.26 px versus the strict 32 px minimum after bounded retries.
- The project remained unchanged and blank; no retry was made. The next targeted task is to inspect why the live correction response repeats the insufficient coordinates. Incremental planning remains deferred.

## Generic character-clearance correction investigation — 2026-12-04

- Confirmed timeline composition validation recalculates transformed bounds per sampled frame; strict 32px validation remains unchanged.
- Added per-attempt composition correction history containing conflicting identities, measured/required clearance, frames, and transformed bounds. Repeated unchanged geometry now produces explicit feedback that the previous correction was ineffective.
- Added mocked coverage for successful correction, repeated identical responses, recalculated bounds, and bounded failure. Focused tests pass; full suite is 261 passed with 2 known raster/artwork failures; build and diff checks pass.
- No live request was made during implementation. The next controlled live run should capture the new per-attempt diagnostics; incremental planning remains deferred.

## Controlled live retry with correction history — 2026-12-04

- Fresh blank origin used with the exact short prompt and no mock route. OpenRouter completed with HTTP 200, `finishReason=stop`, and 9,990 completion tokens in 288,015 ms.
- Per-attempt diagnostics captured the initial courier/robot bounds and 0px clearance. The provider correction moved past composition validation, but the final plan failed explicit layer-order validation: courier and robot were required behind `platform1`.
- Project remained unchanged and blank; no acceptance workflow was run because no valid proposal existed. Screenshot and provider diagnostics were captured. Incremental planning remains deferred.

## Additional controlled live retry — 2026-12-04

- Fresh blank origin `127.0.0.1:5215` used with the exact prompt and no mock route. Provider completed with HTTP 200, `finishReason=stop`, and 10,319 completion tokens.
- Live failure: custom assembly `walkPath` was targeted with nonexistent template-style component ID `walkPath_surface`. Composition history also recorded 0px courier/robot clearance at frames 0, 80, 160, and 240 with transformed bounds.
- No proposal was applied and no downstream acceptance steps were possible. The next targeted fix is generic path-component-ID correction for custom assemblies; strict composition validation and 32px minimum remain unchanged.

## Generic custom-assembly path-ID correction — 2026-12-04

- Shared path resolution now handles exact custom component IDs for walk/follow/rider path tools and preserves template-instantiated ID behavior.
- Diagnostics list the targeted assembly, missing ID, available open path IDs, and reject substitution or silent component creation. Mocked tests cover valid/missing/incorrect/multiple IDs, correction, repeated invalid references, and atomicity.
- Focused path/planner tests: 92 passed. Full suite: 263 passed, 2 known raster/artwork failures. Build and diff checks passed. No live request was made during implementation.

## Controlled live retry after custom path-ID correction — 2026-12-04

- Fresh blank origin `127.0.0.1:5216` used with the exact prompt and no mock route. Provider completed with HTTP 200, `finishReason=stop`, and 9,358 completion tokens.
- Path-ID execution succeeded live. Composition clearance improved to 31.13px but remained below the strict 32px requirement; the proposal was correctly rejected.
- No downstream acceptance workflow ran because no valid proposal existed. Screenshot captured; server stopped. Incremental planning remains deferred.

## Final composition-clearance correction preparation — 2026-12-04

- Added regression coverage proving 31.13px fails and 32px remains the strict threshold.
- Correction feedback now reports both the exact minimum separation needed to pass and the preferred 48px target increase, reducing near-threshold under-correction without changing validation.
- Full suite: 263 passed, 2 known raster/artwork failures. Build and diff checks passed. No live request made during implementation.

Phase 8.7.4 adds direct selection and movement to the existing character-part model. Phase 8.7.5 adds part transforms, appearance editing, and keyframe integration. Phase 8.7.6 adds editable import for a supported SVG subset and image-level handling for raster and unsupported SVG. Phase 8.7.7 adds prompt-driven SVG generation and routes results through those existing checks. Phase 8.7.9 adds prompt-driven PNG/WebP generation as image-level artwork. Raster segmentation, recurring identity, rig-ready generation, and live-provider acceptance remain future work.

The numbering conflict is resolved in [PHASE_8_7_DESIGN.md](./PHASE_8_7_DESIGN.md): 8.7.8 covers SVG quality validation and repair, 8.7.9 covers raster generation, and 8.7.10–8.7.13 remain proposed. Phase 8.6 has resumed but remains blocked and incomplete pending provider quota and the full acceptance criteria.
## Controlled live retry after final-clearance correction — 2026-12-04

- Fresh blank QA origin `127.0.0.1:5217`; exact short prompt; no mock routes; one request.
- Provider: HTTP 200, `finishReason=stop`, 9,546 completion tokens, 286,145 ms.
- New blocker before composition validation: `apply_character_action` attempted looping courier `idle` over frames 0–240 while 11 existing joint keyframes overlapped, without `replaceExisting`.
- Operation execution was rejected atomically. The blank project remained unchanged; no downstream acceptance workflow ran.
- Composition history captured the initial 21.26px courier/robot clearance at frames 0, 50, 100, and 150, but the 31.13px near-threshold correction could not be evaluated on this run.
- Screenshot and provider diagnostics captured; server stopped. Phase 8.6 remains incomplete. Next work is a generic mocked action-overlap correction/sequencing fix; strict 32px validation and incremental-planning deferral remain unchanged.

## Generic character-action overlap correction — 2026-12-04

- Root cause: overlapping joint writes were safely rejected, but the planner-facing action schema did not expose a structured overlap strategy or detailed joint/frame diagnostics.
- Implemented generic explicit strategies: `reject`, `replace` with `replaceExisting:true`, `sequence` with a later range, and `blend` rejection with `transition_motion` guidance for compatible blending.
- Added collision diagnostics, sequence validation, planner instructions, atomicity tests, unrelated-key preservation, and save/reload coverage.
- Focused tests: 112 passed. Full suite: 265 passed, 2 known pre-existing raster/artwork failures. Build and diagnostics passed; `git diff --check` passed.
- No live request during implementation. One controlled fresh-blank live retry is next; strict 32px validation and incremental planning remain unchanged.

## Controlled live retry after action-overlap correction — 2026-12-04

- Fresh blank QA origin `127.0.0.1:5218`; exact short prompt; no mock routes; one request submitted.
- Browser received `ERR_CONNECTION_RESET` from `POST /api/generate-plan`; UI reported `Failed to fetch`.
- No provider response or validation diagnostics were available. Project remained blank and unchanged; no downstream acceptance steps ran. Screenshot captured.
- This run is infrastructure-inconclusive, not a live pass/fail for action sequencing. Phase 8.6 remains incomplete and the 32px threshold is unchanged.

## Live QA connection recovery and controlled retry — 2026-12-04

- Diagnosed the prior reset as a stopped/non-listening QA server process; no provider diagnostic existed. Added `/api/health` for lifecycle verification without provider calls.
- Persistent-server checks passed: health 200, generate-plan GET 405, malformed generate-plan POST 400, and health remained 200 afterward.
- Stable live retry on fresh blank origin `127.0.0.1:5220`: HTTP 200, `finishReason=stop`, 8,154 completion tokens, 234,950 ms.
- Action-overlap and custom path gates passed far enough to reach composition validation. Final courier/robot clearance remained 21.26px versus strict 32px; proposal rejected atomically and project stayed blank.
- Screenshot and provider diagnostics captured; server stopped cleanly. Downstream preview/Apply/playback/persistence acceptance did not run. Phase 8.6 remains incomplete; composition correction is the remaining live blocker.

## Live composition-correction reliability — 2026-12-04

- Raw provider operation bodies for the 31.13px and 21.26px attempts are not both retained, so the exact live regression cause is not asserted without evidence.
- Fixed measurable-effectiveness tracking: changed bounds no longer count as improvement unless clearance increases; `geometryChanged` is reported separately.
- Composition diagnostics now identify the complete final-plan operations controlling each conflicting pair, including root/keyframe/path/action/transition operations, and correction feedback requires final post-operation validation.
- Focused reliability tests: 128 passed. Full suite: 265 passed, 2 known raster/artwork failures. Build and diff checks passed.
- No live request during implementation. One controlled fresh-blank live retry is next; strict 32px validation and incremental planning remain unchanged.
