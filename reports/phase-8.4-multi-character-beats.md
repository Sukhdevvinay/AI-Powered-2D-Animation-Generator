# Phase 8.4 — Multi-Character Story Beats

## Status

Implementation and verification are complete; ready for project-manager review. Phase 8.5 has not been started.

## Architecture

Added `coordinate_character_beats`, a validated animation tool that schedules up to 50 existing character tools in one scene plan. Every beat keeps the existing tool name and exact argument schema, so current action, pose, expression, gesture, interaction, motion-transition, and path-walking implementations remain the execution layer.

Beats have explicit frame ranges. Independent characters and independent rig channels may overlap; writes to the same character channel during overlapping ranges are rejected. The schedule runs against a working project copy and returns one final validated project, so failures do not partially modify the input. Existing sequence tools remain available for sequential actions on one character.

The planner prompt and character-tool selection include the coordinator. Project resource dependency inference now follows character IDs referenced inside scheduled beats, including both participants in a paired interaction. The plan-wide 50-operation limit is unchanged; the coordinator also limits its beat list to 50.

No character IDs or rig hierarchies are regenerated. The tool does not edit story scene data, camera data, transitions, or the UI's review/preview/explicit-apply flow.

## Coverage

- Three-character schedule with independent movement, a sequential walk/wave, and facial acting.
- Concurrent facial expression during walking on one character.
- Rejection and rollback of overlapping writes to the same character's animation channels.
- Scheduled handshake and hug through the existing atomic interaction tool.
- Timeline preview sampling at frames 30, 60, and 90.
- Save/load round trip preserves character IDs and generated keyframes.
- AI plan execution resolves dependencies from characters created earlier in the plan.
- Oversized schedules are rejected.

## Browser verification

Opened the editor in the integrated browser and confirmed the storyboard, editor canvas, camera panel, AI generation controls, and animation timeline render. Played the story preview to 0.40 seconds and stopped it; the read-only preview returned to the scene editor without content changes.

The browser check used the default single-scene editor state; it did not submit a live AI request or exercise provider-backed proposal UI. Multi-character proposals and save/load behavior were verified through planner/tool regression tests and project serialization round trips.

## Tests and build

- Complete Node regression suite: **187 passed, 0 failed**.
- `npm run build`: **passed**.
- `git diff --check`: **passed**.
- Vite emitted the existing non-blocking advisory that the minified JavaScript bundle exceeds 500 kB.

## Files changed for Phase 8.4

- `src/animationTools.js`
- `src/animationTools.test.js`
- `src/aiGeneration.js`
- `src/aiGeneration.test.js`
- `server/aiPlanner.js`
- `server/aiPlanner.test.js`
- `server/toolSelection.js`
- `server/toolSelection.test.js`
- `reports/phase-8.4-multi-character-beats.md`

## Acceptance review

The implementation and regression evidence are ready for Phase 8.4 review. No live-provider test was performed. Do not begin Phase 8.5 until approval.
