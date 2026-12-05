# Phase 8.6 — Live-Provider Verification

## Result

**Blocked: no storyboard proposal was produced.** No proposal was applied, and no animation playback, generated-scene persistence, or visual-output review could be performed.

## Test setup

- Used the supplied “The Wedding Surprise” prompt (2,992 characters).
- Used the separate `http://localhost:5173` QA origin with a blank, one-scene test project.
- Verified the server-side OpenRouter key was configured without displaying its value.
- The configured provider/model were OpenRouter / `openrouter/free`.
- No browser mock route was active during either live attempt. A stale mock from earlier QA was found intercepting an initial attempt; it was removed and the app reloaded before the two actual provider requests.

## Live attempts

1. The application returned HTTP 502: `The openrouter provider returned a non-JSON completion (model openrouter/free, application/json, attempt 1).` Server diagnostics recorded provider HTTP 200 with `response_json_parse`, no request ID, and an unreadable response body.
2. Retrying the same prompt returned HTTP 400: `The LLM request was cancelled or timed out.` No proposal appeared.

The browser screenshot attached in the session shows the final error state. Validation and application of a generated proposal were therefore not reached.

## Resumption attempt after Phase 8.7.9

- On 2026-12-02, used a fresh blank QA origin at `http://127.0.0.1:5204` and requested a four-scene courier-and-courier-robot story with recurring identities, visible gestures/keyframes, and a cross-dissolve.
- The configured provider was OpenRouter and the configured model was `nvidia/nemotron-3.5-super-vl:free`. The provider returned HTTP 429 with `free-models-per-day`; the application surfaced the quota error and produced no proposal.
- No retry was made. The isolated project remained at one scene with zero objects; no proposal was previewed or applied. Its temporary local storage was cleared after the check.

## Second resumption retry

- On 2026-12-03, retried the same courier-and-courier-robot prompt through the application's live `/api/generate-plan` endpoint on an isolated `127.0.0.1:5205` server.
- The request remained pending for four minutes and was then stopped by the test harness; no HTTP status or provider completion was received.
- No proposal was produced or applied, and no project state or browser local storage was changed by this API-level attempt.

## Third resumption retry

- On 2026-12-03, retried the same courier-and-courier-robot prompt again through `/api/generate-plan` on a fresh isolated `127.0.0.1:5206` server.
- The test harness aborted the request after exactly 180 seconds; no HTTP status or provider completion was received.
- No proposal was produced or applied, and no project state was changed.

## Browser UI availability check

- On 2026-12-03, submitted the same four-scene courier/robot prompt in the app UI on a fresh isolated `http://127.0.0.1:5207` origin. The configured provider/model remained OpenRouter / `nvidia/nemotron-3.5-super-vl:free`.
- The UI remained at “Planning scenes and validating continuity…” for about 3½ minutes, with no proposal or provider error. The request was canceled from the UI; the browser recorded the API request as aborted.
- The isolated storyboard remained at one scene with zero objects; no proposal was applied. The isolated origin's local storage was cleared afterward.
- This confirms the app UI is reachable but the live planning request did not complete during the check. It does not distinguish provider unavailability from a stalled/slow request and is not a successful live acceptance test.

## Browser UI retry—waited for model response

- On 2026-12-03, resubmitted the exact same courier/robot prompt in the shared browser UI on the isolated `127.0.0.1:5207` origin. The request was left running until the app returned a result; it was not canceled.
- OpenRouter (`nvidia/nemotron-3.5-super-vl:free`) returned model output, and the planner reached attempt 3. The application rejected the plan: operation 1 (`create_assembly`) for assembly `entryPath` contained path component `route`, which omitted its required `fill` field. The captured diagnostic identified the offending operation fragment; the complete raw outline was not retained.
- The provider therefore responded, but this request did not produce a valid storyboard proposal. No proposal was applied; the blank one-scene, zero-object project remained unchanged.
- Only the isolated QA origin was used and its local storage was cleared after the response.

## Schema-correction live retry

- On 2026-12-03, submitted the same courier/robot prompt once on a new isolated QA origin, `127.0.0.1:5209`. The project was blank (one scene, zero objects) before submission.
- The UI remained in “Planning scenes and validating continuity…” until the provider returned. No request was canceled.
- OpenRouter returned HTTP 200 model output, but the planner exhausted attempt 3 with malformed JSON. Server diagnostics for attempts 2 and 3 report `finishReason=length`, `completionTokens=12000`, and `errorCategory=plan_json_parse`; the final browser error reports truncation at the provider token limit. The browser also recorded an application-side HTTP 502 for the failed plan request.
- No valid proposal or preview was produced, and nothing was applied. The QA project remained one scene with zero objects. A browser screenshot of the final error state was captured in the session.

## Data safety

## Stage 2 availability check — 2026-12-04

- Used a fresh isolated production server on `http://127.0.0.1:5210` with a blank one-scene project and no mock route.
- Submitted the full courier-and-robot train-station prompt once and waited for the application response without canceling.
- OpenRouter was reachable and returned HTTP 200, but the configured model `nvidia/nemotron-3.5-super-vl:free` returned `finishReason=length` with `completionTokens=12000` on all three bounded planner attempts. The application surfaced the truncation error as HTTP 502; no valid proposal was produced.
- The provider response began with a complete-looking `animator-story-outline` envelope but was truncated before valid JSON completion. No storyboard preview, Cancel/Apply flow, playback, scrubbing, or save/reload acceptance could be performed.
- The browser remained at one scene with zero objects. No existing autosave or project state was modified. A failure-state screenshot was captured in the isolated QA browser session.
- No retry was made after the provider returned the quota-independent token-limit failure.

## Short-prompt diagnostic — 2026-12-04

- Reused the isolated blank QA origin at `http://127.0.0.1:5210` and submitted the exact requested three-scene courier/robot prompt once.
- OpenRouter returned HTTP 200 with a complete response at `finishReason=stop` and `completionTokens=10102`; the response was not truncated at the 12,000-token limit.
- The planner reached its bounded correction attempt 3 but rejected the generated storyboard during strict composition validation: Courier and Delivery Robot measured 21.26px of clearance, below the required 32px minimum. The application returned HTTP 502 with `errorCategory=plan_validation`.
- No valid proposal was shown. Preview, Cancel/Apply, playback, scrubbing, and save/reload were not reached. The blank project remained one scene with zero objects, and no autosave was changed. A failure-state screenshot was captured in the isolated QA browser session.
- This confirms the token-limit problem is avoided by the shorter prompt, but live generation still fails strict scene validation.

## Composition-correction implementation — 2026-12-04

- Character-spacing diagnostics now include the transformed bounds of both conflicting characters and the computed minimum clearance increase needed to reach the strict 32px threshold.
- Correction prompts explicitly identify the operation families that must change (`add_character`, `set_keyframe`, `walk_path`, or transition root targets), require changed coordinates, and preserve all requested actions and stable IDs.
- Existing strict validation remains unchanged; no threshold was lowered and no invalid proposal can be applied.
- Mock coverage verifies exact clearance feedback, transformed bounds, correction instructions, and that a successful correction changes the rejected character position before revalidation.

## Incremental-planning investigation

- The current provider adapter and story materializer still treat one `animator-story-outline` response as the atomic generation unit. A staged implementation should first extract a reusable provider-request/retry boundary, then add compact outline, per-scene content, action/keyframe, and camera/transition stages with stable IDs and scene-level checkpoints.
- Partial results must remain server-side and unapplied until the assembled proposal passes the existing schema, composition, continuity, timeline, and project validators. A failed scene should be replaceable from its checkpoint without regenerating successful scenes.
- No live request was made after the short-prompt failure. Incremental implementation and longer-story live acceptance remain pending.

## Follow-up verification — 2026-12-04

- Mocked composition correction tests passed: 68/68 focused tests, including transformed-bound diagnostics and a corrected character keyframe position.
- Production build passed and `git diff --check` passed.
- Full suite result: 254 passed, 2 failed. Both failures are the known raster/artwork error-message expectation mismatch (`/set OPENAI_API_KEY/i` versus the current invalid-key message); no Phase 8.6 composition test failed.
- Incremental planning remains a design/investigation item, not a completed implementation. The next implementation must split provider generation into validated, unapplied outline/scene/action/camera stages with stable IDs and per-scene retry checkpoints.

## Live composition-correction retest — 2026-12-04

- Confirmed the 68-test focused mocked suite and production build before the request.
- Used a fresh blank QA origin at `http://127.0.0.1:5211` and submitted the same short three-scene prompt once. OpenRouter returned HTTP 200 with `finishReason=stop` and `completionTokens=9908`; the token limit was not reached.
- The generated response failed during bounded plan execution, before composition acceptance: operation 12 called `walk_path` with `pathObjectId:"platform"`, but the generated `platform` object was not an assembly. The final application error was `errorCategory=plan_validation` on attempt 3.
- The provider therefore produced a complete response, but its correction attempts did not repair the invalid path target. No proposal was shown or applied, and the isolated project remained one scene with zero objects. A failure-state screenshot was captured.
- No retry was made. The next fix should improve generic tool/schema guidance and correction diagnostics for path targets; it must not weaken validation or coerce a non-assembly into an assembly.

- The latest QA origin’s saved project remained `Untitled project`, one scene, zero objects.
- The existing `127.0.0.1` two-scene autosave was not used or modified.
- No proposal was applied.

## Follow-up needed

## Path-target correction follow-up — 2026-12-04

- Implemented structured failed-operation metadata in `executeAnimationPlan`, allowing the planner to identify the exact `walk_path` operation that failed.
- Added generic correction guidance for the live defect: `pathObjectId` must resolve to an assembly with an open path; custom assemblies use the component ID declared in `create_assembly`, while template assemblies use their instantiated component ID. If no valid path exists, the planner must use root-motion keyframes.
- Added a mocked regression with a primitive `platform` target followed by a corrected custom assembly. The corrected `route` component passed execution and validation.
- Verification: planner/quality tests passed 69/69; production build passed. No additional live request was sent after the controlled failure.
- Status: the live retest itself remains failed and Phase 8.6 remains incomplete. Preview, Cancel, Apply, playback, scrubbing, camera/transition behavior, visual output review, and save/reload have not yet been live-accepted. Incremental planning remains unimplemented.

## Controlled live-provider retest — 2026-12-04

- Used a fresh blank QA origin at `http://127.0.0.1:5212` and submitted the short three-scene courier/robot prompt exactly once. The existing project and autosaves were not used or modified.
- OpenRouter returned HTTP 200 with `finishReason=stop`, `completionTokens=8910`, and `totalGenerationDurationMs=243408`. The provider response was complete and below the token limit.
- The proposal was rejected during bounded execution before composition acceptance: operation 4 attempted a `create_assembly` path with `points:[0,0,700,0]`. The editor requires at least 8 numeric point values (4 complete x/y pairs), so the request ended with `errorCategory=plan_validation` on attempt 3.
- No proposal was shown or applied. The QA project remained one scene with zero objects. Preview, Cancel/Apply, playback, scrubbing, camera/transitions, and save/reload were not reached. A failure-state screenshot was captured in the isolated browser session.
- This request did not reproduce the prior primitive `walk_path` target defect; it exposed a separate path-schema compliance failure. The tool schema and planner instructions now state the numeric minimum explicitly and warn against four-number paths.
- No second live request was sent. The next verification should use mocked coverage for this exact correction before another controlled live attempt. Incremental planning remains deferred until the short live story can produce a valid proposal or reaches the token limit.

## Path-schema regression coverage — 2026-12-04

- Path schema diagnostics now include the component ID/type, actual numeric-value count, and required minimum. Incomplete arrays are rejected; they are never padded or silently repaired.
- Added mocked coverage for two-point and three-point paths, valid four-point and longer paths, invalid-to-valid correction preserving direction, and repeated invalid corrections reaching the bounded retry limit.
- Focused path/planner/tool tests passed. The complete suite passed **260 tests with 2 known pre-existing raster/artwork failures** caused by the expected `/set OPENAI_API_KEY/i` wording not matching the current invalid-key message.
- Production build passed and `git diff --check` passed. No live request was made during this regression task.

## Controlled live retest after path-schema correction — 2026-12-04

- Preconditions passed: focused path/composition tests passed, production build passed, a fresh blank QA origin was started at `http://127.0.0.1:5213`, and no mock provider route was enabled.
- The exact short three-scene courier/robot prompt was submitted once. OpenRouter returned HTTP 200, `finishReason=stop`, `completionTokens=10491`, and `totalGenerationDurationMs=448336` (~7.5 minutes). The response was complete and below the token limit.
- The provider response passed the path-schema stage; the final bounded correction attempt failed strict composition validation. Courier/Delivery Robot clearance remained **21.26 px**, below the required **32 px** minimum, on attempt 3 (`errorCategory=plan_validation`).
- No valid storyboard proposal was produced. The isolated QA project remained one scene with zero objects. Preview, Cancel/Apply, playback, scrubbing, camera/transitions, visual artwork review, and save/reload were not reached. A failure-state screenshot was captured.
- No blind retry was made. The path-schema correction is live-compatible, but the real provider still does not correct this composition conflict reliably. Phase 8.6 remains incomplete; incremental planning is still deferred until this short live story can pass strict composition validation.

## Generic character-clearance correction investigation — 2026-12-04

- The strict validator already recalculates evaluated objects and transformed silhouette bounds at every sampled timeline frame through `analyzeSceneTimelineQuality`; no stale project copy was found in the mocked path.
- Added bounded correction history. Each composition retry now records the conflicting IDs, measured clearance, required clearance, conflicting frames, and both transformed bounds. When the next response repeats the same measured geometry, the correction prompt explicitly reports that the previous correction did not improve the conflict and requires changing the controlling root/keyframe/path target at the reported frame.
- Final validation errors retain the correction history for provider diagnostics. Invalid repeated responses remain rejected; the 32px minimum is unchanged.
- Mocked coverage now includes successful position correction, repeated identical correction responses, transformed-bound recalculation, and bounded failure without stale-bound acceptance. Existing walk-path and animation-preservation tests remain passing.
- Verification: focused composition/planner tests passed; full suite **261 passed, 2 known pre-existing raster/artwork failures**; production build passed; `git diff --check` passed.
- Limitation: the prior live response body is intentionally stored only as a sanitized preview, so exact per-attempt provider coordinates cannot be reconstructed from that run. The new diagnostics will expose correction-history measurements on the next controlled run.

## Controlled live retry with correction history — 2026-12-04

- Preconditions passed: focused composition tests and production build passed; a fresh blank QA origin at `http://127.0.0.1:5214` was used with no mock route enabled. The exact short prompt was submitted once.
- OpenRouter returned HTTP 200 with `finishReason=stop`, `completionTokens=9990`, and `totalGenerationDurationMs=288015` (~4.8 minutes). The response was complete and below the token limit.
- Attempt 1 composition diagnostics were captured: courier/robot clearance was `0px` at frames `0,10,20,30,32,33,35,37,38,40,42,43,45,47,48,50,52,53,55,57`; courier bounds were `{left:374.7749,right:501.8336,top:402,bottom:669}` and robot bounds were `{left:494.7749,right:585.2251,top:402,bottom:669}`.
- The provider correction moved past the initial composition blocker, but the final bounded attempt was rejected by a different validator: explicit layer constraints required both `courier` and `robot` to be behind `platform1`. Final error category was `plan_validation`, attempt 3.
- No valid proposal was produced. The QA project remained one scene with zero objects. Preview, Cancel/Apply, playback, scrubbing, camera/transition review, artwork review, and save/reload were not reached. A failure-state screenshot was captured; no blind retry was made.
- Interpretation: this run shows the new composition correction can change the failure mode, but full live acceptance remains blocked by provider-generated layer-order constraints. The 32px requirement remains unchanged and incremental planning stays deferred.

## Additional controlled live retry — 2026-12-04

- Used a new blank QA origin at `http://127.0.0.1:5215` with the exact short prompt and no mock route. The request was submitted once.
- OpenRouter returned HTTP 200, `finishReason=stop`, `completionTokens=10319`, and `totalGenerationDurationMs=281379` (~4.7 minutes).
- The final plan failed during operation execution: `walk_path` referenced `pathObjectId:"walkPath"` and `pathComponentId:"walkPath_surface"`, but custom assembly `walkPath` did not contain component `walkPath_surface`. This is a custom-assembly versus template-component-ID correction failure.
- Composition history was also captured for attempt 2: courier/robot clearance was `0px` at frames `0,80,160,240`; courier bounds were `{left:255.2175,right:344.7825,top:332,bottom:599}` and robot bounds were `{left:341.9349,right:418.0651,top:359.7,bottom:586.65}`.
- No valid proposal was produced. The QA project remained blank; preview, Cancel/Apply, playback, scrubbing, camera/transition review, and save/reload were not reached. A failure screenshot was captured and no blind retry was made.
- The path-schema issue remains resolved, but live generation still has a generic path-component-ID failure and unresolved composition conflicts. Phase 8.6 remains incomplete; incremental planning remains deferred.

## Generic custom-assembly path-ID correction — 2026-12-04

- Added shared path-component resolution for `walk_path`, `follow_path`, and `coordinate_rider`. Custom assemblies now require the exact declared open-path component ID; template-created assemblies retain their instantiated IDs.
- Missing or non-path references now report the assembly ID, requested component ID, available open path IDs, and the instruction not to construct a template-style suffix. No component is created or substituted automatically.
- Updated tool schemas and planner guidance to communicate the distinction clearly. Added tests for valid custom IDs, missing `walkPath_surface`, incorrect IDs, multiple paths, provider correction to the actual declared ID, repeated invalid corrections, and atomic no-partial-application behavior.
- Verification: focused path/planner suite passed **92 tests**; complete suite passed **263 tests with 2 known pre-existing raster/artwork failures**; production build passed; `git diff --check` passed; diagnostics clear.
- No live request was made during this implementation. The next step is one controlled live retry, followed separately by the 32px composition check and full acceptance workflow only if a valid proposal is produced.

## Controlled live retry after custom path-ID correction — 2026-12-04

- Used fresh blank QA origin `http://127.0.0.1:5216` with the exact short prompt and no mock route. Submitted one request.
- OpenRouter returned HTTP 200, `finishReason=stop`, `completionTokens=9358`, and `totalGenerationDurationMs=270807` (~4.5 minutes).
- The custom path-ID blocker did not recur; the provider reached composition validation. Courier/robot clearance improved to **31.13px**, but remained below the strict **32px** minimum, so the proposal was rejected on attempt 3.
- The project remained blank and unchanged. Preview, Cancel/Apply, playback, scrubbing, camera/transition review, and save/reload were not reached. A near-threshold failure screenshot was captured and the QA server was stopped.
- Result: path handling is live-passed for this attempt; composition correction is improved but not yet passing. Phase 8.6 remains incomplete and no blind retry was made.

## Final composition-clearance correction preparation — 2026-12-04

- Added explicit near-threshold regression coverage: 31.13px is rejected and 32px remains the unchanged acceptance boundary.
- Composition correction diagnostics now distinguish the minimum additional separation required to pass (`requiredIncreasePx`) from the preferred 48px target separation (`targetIncreasePx`). This avoids asking the provider for only a rounding-sized nudge near the threshold while preserving strict validation.
- Existing animated-frame, root-keyframe, repeated-correction, path-motion, and multi-character tests remain covered. Full suite: **263 passed, 2 known pre-existing raster/artwork failures**; production build passed; `git diff --check` passed.
- No live request was made during this implementation. The next step is one controlled live retry with the same short prompt.

The first live result exposed the missing path `fill`; the schema/prompt correction is implemented and its mocked regression tests pass. The correction was verified by the complete 257-test suite and a successful production build. The follow-up live retry confirmed provider connectivity but did not yield parseable output because the completion hit the 12,000-token limit. No valid proposal exists, so preview/cancel/apply, playback/scrubbing, save/reload, camera, transitions, and visual-output acceptance remain unverified. Do not mark Phase 8.6 complete.
## Controlled live retry after final-clearance correction — 2026-12-04

- Used fresh blank QA origin `http://127.0.0.1:5217` with the exact short prompt and no mock route. Submitted one request.
- OpenRouter returned HTTP 200, `finishReason=stop`, `completionTokens=9546`, and `totalGenerationDurationMs=286145` (~4.8 minutes). The provider response was complete.
- The proposal did not reach composition validation. Operation 10 failed while applying `apply_character_action`: the provider requested looping `idle` for `courier` over frames `0–240` while 11 existing joint keyframes overlapped, without enabling replacement. The application correctly rejected the operation and did not apply a partial proposal.
- Captured composition history still records the initial live conflict: courier/robot clearance `21.26px` versus required `32px` at frames `0,50,100,150`, with courier bounds `{left:330.6333,right:429.3667,top:422,bottom:689}` and robot bounds `{left:450.6333,right:549.3667,top:422,bottom:689}`.
- Project remained blank and unchanged. Preview, Cancel/Apply, playback, scrubbing, camera/transition review, and save/reload were not reached. A failure screenshot and provider diagnostics were captured; no blind retry was made.
- Result: the near-threshold composition correction could not be evaluated because a new generic action-overlap/schema failure blocked execution first. Phase 8.6 remains incomplete. The next targeted task is to make provider-generated action sequencing explicitly avoid existing joint-keyframe overlaps or request replacement only when semantically safe, with mocked regression coverage before another live request. Incremental planning remains deferred.

## Generic character-action overlap correction — 2026-12-04

- Root cause: action execution already rejected overlapping joint writes atomically, but the planner-facing action schema exposed only `replaceExisting` and supplied no structured overlap strategy or detailed conflicting joint/frame diagnostics. The provider therefore emitted an `idle` range over existing courier keys without resolving the conflict.
- Added explicit generic strategies: `reject` (default, preserves existing keys), `replace` (requires `replaceExisting:true`), `sequence` (requires a later non-overlapping range), and `blend` (rejects incompatible direct joint blending with guidance to use `transition_motion`). No strategy silently deletes or replaces keyframes.
- Diagnostics now identify each conflicting `part.property@frame`, the selected strategy, and actionable sequencing/replacement/blending guidance. The sequence tool accepts and validates the same strategy field.
- Planner instructions now describe existing-keyframe inspection, explicit strategy selection, loop/range requirements, and the supported motion-blending boundary.
- Focused suite: **112 passed**. Full suite: **265 passed, 2 known pre-existing raster/artwork failures**. Production build passed and diagnostics were clear. `git diff --check` passed.
- No saved project was modified and no live request was made during implementation. One controlled live retry is authorized next; downstream acceptance remains gated on action application, valid paths, 32px composition, and then preview/Cancel/Apply/playback/scrubbing/save-reload.

## Controlled live retry after action-overlap correction — 2026-12-04

- Used fresh blank QA origin `http://127.0.0.1:5218` with the exact short prompt and no mock route. Submitted one request.
- The request did not produce a provider diagnostic: the browser received `ERR_CONNECTION_RESET` for `POST /api/generate-plan`, and the UI reported `Story generation failed: Failed to fetch`.
- No live `finishReason`, token count, storyboard response, action validation, path execution, or composition measurement is available for this run. The blank project remained unchanged and no downstream acceptance workflow ran.
- A failure-state screenshot was captured. This is an infrastructure/test-run failure, not evidence that the action-overlap correction passed or failed with the provider. Phase 8.6 remains incomplete; a future live retry requires a stable QA server before submission and remains limited to one request.

## Live QA connection recovery and controlled retry — 2026-12-04

- Root cause of the prior inconclusive run: the QA server process was no longer listening on port 5218 when the browser request completed; logs contained only startup output and no provider response. The animation/API code did not produce a structured failure because the socket had already reset.
- Added `/api/health` to the standalone server for explicit lifecycle checks. A persistent server process on port 5220 returned HTTP 200 health responses before and during generation.
- Stability checks without provider calls passed: health GET returned 200; `GET /api/generate-plan` returned structured 405; malformed `POST /api/generate-plan` returned structured 400; a subsequent health GET still returned 200.
- Controlled live request used a fresh blank project and the exact short prompt with no mock route. OpenRouter returned HTTP 200, `finishReason=stop`, `completionTokens=8154`, and `totalGenerationDurationMs=234950` (~3.9 minutes).
- Character-action overlap handling passed this gate: the previous unresolved `idle`/joint-keyframe failure did not recur. Custom path execution also reached composition validation.
- Final composition correction still failed strict validation: courier/robot clearance was **21.26px** versus required **32px** after bounded corrections. The proposal was rejected and no partial application occurred.
- Project remained blank and unchanged. Preview, Cancel/Apply, playback, scrubbing, camera/transition review, and save/reload were not reached. A failure screenshot and provider diagnostics were captured; server stopped cleanly.
- Result: QA connection recovery passed, action-overlap execution passed this live attempt, but composition correction remains blocked. Phase 8.6 remains incomplete and incremental planning remains deferred.

## Live composition-correction reliability — 2026-12-04

- Comparison evidence is incomplete at the raw-provider-response level: retained reports contain the 31.13px final measurement from origin 5216 and the 21.26px final measurement from stable origin 5220, but not full provider operation bodies for both attempts. No unsupported causal claim is made.
- Identified and fixed a concrete planner diagnostic defect: correction effectiveness previously treated changed transformed bounds as improvement even when measured clearance did not increase. Effectiveness now requires a strict measured-clearance increase and separately reports `geometryChanged`.
- Final composition conflicts now retain generic controlling operations for both entities, including add-character roots, root keyframes, path IDs/targets, action ranges, and transition targets. Correction feedback explicitly requires checking the complete final proposal after later operations.
- Mock coverage includes unchanged clearance with changed geometry, operation-control diagnostics, strict near-threshold rejection, animated-frame sampling, path interpolation, keyframe/root corrections, repeated corrections, multi-character conflicts, and atomic rejection.
- Focused suite: 128 passed. Full suite: 265 passed, 2 known pre-existing raster/artwork failures. Production build passed; `git diff --check` passed.
- No live request was made during implementation. One controlled live retry is authorized next on a fresh blank QA origin; incremental planning remains deferred.
