# Phase 8.5 — Cross-Scene Continuity

## Status

Implementation and verification are complete and ready for review. Phase 8.6 has not been started.

## Architecture

Added an optional version-1 story continuity registry for recurring characters and objects. Each tracked entity keeps a stable ID and explicit expected appearances by scene. Per-scene metadata records ownership, attachment state, and an intentional-change note. Position is available as planner context but is not treated as an identity invariant.

Continuity analysis reports missing or mistyped entities, unexplained appearance/ownership/attachment changes, invalid owners, attachment-state mismatches, and tracked attachment parents not expected in the same scene. Legacy stories without continuity data load with an empty registry.

The storyboard UI can track the selected character or prop, choose expected scenes, declare ownership and attachment state, sync attachment state from scene content, document intentional changes, and review continuity issues. Story updates, scene duplication, and scene deletion preserve or update the registry.

The AI planner receives the explicit continuity manifest for the target story, is instructed to reuse IDs and preserve declared state, and validates its proposed scene before returning it. The client also validates before preview and apply, and rejects applying a plan if the story changes after planning. Existing preview and explicit-apply behavior remains in place.

## Coverage

- Recurring character and prop IDs across three scenes with different positions.
- Missing recurring-entity detection.
- Appearance changes and documented appearance changes.
- Ownership handover and documented handover.
- Attachment changes, missing tracked attachment-parent expectations, and documented attachment changes.
- Proposal validation for required entities and declared owner/attachment state.
- Legacy story migration and continuity save/load round trip.
- Planner receives continuity context and rejects proposals that omit required entities.
- Story scene operations preserve or prune continuity as appropriate.

## Browser verification

Opened the editor in the integrated browser and exercised the continuity controls with a synthetic three-scene storyboard. Tracked a prop and character, duplicated the story to three scenes, assigned the character as the prop owner across scenes, and verified that removing/re-adding a scene expectation inherits the preceding owner. Reloaded the editor and confirmed that scene IDs, tracked IDs, per-scene expectations, and owners persisted.

Loaded a separate synthetic case with a recurring entity missing from the third scene and confirmed that the storyboard displayed the missing-entity warning. Restored the original autosaved storyboard exactly, including its original two objects and camera keyframes.

Browser verification was focused on continuity controls and persistence; it was not a full visual review of every editor interaction. No live AI provider request was made.

## Tests and build

- Complete Node regression suite: **193 passed, 0 failed**.
- Focused story and AI planner tests: **35 passed, 0 failed**.
- `npm run build`: **passed**.
- `git diff --check`: **passed**.
- Vite emitted the non-blocking advisory that the minified JavaScript bundle exceeds 500 kB.

## Scope

No scene object transforms, character identities, animation keyframes, camera data, or transitions are rewritten by continuity validation. No conversation memory or RAG was introduced. Phase 8.6 has not been started.
