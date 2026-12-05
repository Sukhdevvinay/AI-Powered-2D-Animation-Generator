# Phase 8.6 — Natural-Language Story Generation

## Status

The implementation and mocked workflow verification are complete. Full acceptance still requires a successful live proposal and visual/playback review. Phase 8.7.9 has since been completed; Phase 8.6 was resumed on 2026-12-02 and retried on 2026-12-03. The initial browser retry found a missing `fill` on a `create_assembly` path component; after the generic correction, the next request received HTTP 200 model output but exhausted attempt 3 with JSON truncated at the 12,000-token limit. No proposal was produced or applied. See [the live-provider report](./phase-8.6-live-provider-verification.md).

## Architecture

The story-generation flow accepts an ordinary-language prompt and asks the existing planner for a structured outline, then materializes each proposed scene using the editor's existing generic animation tools. Scenes are built independently from blank scene projects and share the current asset-library IDs; generated content is not hardcoded to particular stories, locations, or props.

The normalized proposal includes scene order, summaries, durations, transitions, animation plans, unsupported requirements, clarifications, and a story-level continuity registry. Recurring entities retain stable IDs, with optional per-scene ownership and attachment declarations. The existing camera, transition, and beat-planning tools are reused.

Proposals are validated before review and again before apply. The review UI supports scene name and summary edits, transition edits, and selected static object-property edits; those edits update both the proposal preview data and the corresponding creation operation. Composition and continuity validation can block invalid edits. The existing storyboard remains unchanged until the user explicitly confirms replacement, and applying is rejected if the source story changed after planning.

Generation is bounded to 2–6 scenes and 80 aggregate animation operations. Each scene plan retains existing operation limits and must end with timeline quality analysis and project validation. Stories without newer metadata remain compatible with the existing version-1 story format.

## Coverage

- Generic multi-scene planning with recurring stable IDs and scene-specific positions.
- Simultaneous multi-character beats, camera keyframes, transitions, and ownership changes through existing tools.
- Unsupported-capability and clarification reporting in the planner contract.
- Proposal schema, operation limits, scene-count limit, continuity validation, and composition validation.
- Proposal-local editing, stale-story protection, preview, discard, and explicit apply.
- Asset-library metadata passed to the story planner without repeating full artwork payloads.
- Regression for rejecting an edited object placed outside the stage.

## Browser verification

Used a deterministic mocked planner response in a fresh `localhost` origin, separate from the existing `127.0.0.1` browser origin. Confirmed the two-scene proposal preview and recurring-entity summary appeared while the existing one-scene project on the QA origin remained unchanged before explicit apply.

An out-of-stage object edit was rejected and disabled apply. A valid edit changed the first scene name, object position, and fade duration/color; explicit apply succeeded, and the edited values were present after reload. The QA origin was restored to its original single-scene state afterward.

The pre-existing `127.0.0.1` autosave was not modified during this isolated browser run. Its last observed state was an `Untitled project` with two scenes (object counts 2 and 0); this state was preserved as requested.

No live AI provider request was made. Browser verification used a mocked proposal and focused on proposal review, editing, validation, apply, and reload; it does not establish live-provider behavior or full visual coverage of all generated stories.

## Tests and build

- Complete Node regression suite: **198 passed, 0 failed**.
- `npm run build`: **passed**.
- `git diff --check`: **passed** before report creation.
- Vite emitted the non-blocking advisory that the minified JavaScript bundle exceeds 500 kB.

## Scope and limitations

The planner can compose only the capabilities exposed by the existing tool registry and assets already in the project. It reports unsupported requirements instead of claiming arbitrary asset synthesis. Proposal object editing is limited to supported static properties; animated tracks remain reviewable through their plan operations. No conversation memory or RAG was introduced, and Phase 8.7 was not started.
