# Phase 8.3 — Cinematic Scene Transitions

## Status

Implementation and verification are complete; awaiting project-manager acceptance. Phase 8.4 has not been started.

## Architecture

Transitions are story-level metadata on each outgoing scene, separate from the scene's project data:

```json
{ "type": "cut" }
{ "type": "fade", "durationFrames": 15, "color": "#aa33cc" }
{ "type": "cross-dissolve", "durationFrames": 30 }
```

Durations use 30 FPS frames and are validated from 1 frame through the existing 600-second project maximum. Fade colors must be six-digit hexadecimal values. A cut contributes no time; a fade or cross-dissolve adds its duration after the outgoing scene's timeline. During a transition, the outgoing scene holds its final frame and the incoming scene holds its first frame. Story-wide playback and scrubbing map through these segments without changing either scene project.

`StoryPreview` renders the outgoing and incoming scene layers read-only. Cross-dissolves use weighted Konva layer compositing; this replaced a hidden-canvas readback implementation after full browser playback exposed a timing-dependent rendering failure. The transition preview uses the existing object, camera, and scene evaluation paths.

The storyboard exposes transition type, duration, and fade color. Scene and editor mutation controls are disabled while preview is active; story playback and scrubbing remain available. The AI transition path has a dedicated `story_transition` mode and `set_scene_transition` operation, restricted to unique adjacent scene boundaries and the existing 50-operation plan limit. The request contains only the prompt and normalized storyboard context; it does not send scene project data. Proposed changes require review and explicit application, and application is rejected if the story changed after planning.

## Persistence and compatibility

- Each scene persists its own `transitionToNext`; project version and scene project data remain unchanged.
- Stories without transition metadata normalize to cuts.
- Legacy single-scene project files still load as a one-scene story; their object IDs and keyframes are preserved.
- Existing scene objects, animation tracks, assets, and camera data are not modified by transition editing or playback.
- Story serialization preserves scene order and IDs. No continuity engine or Phase 8.4 work was added.

## Browser verification

Using a synthetic three-scene story:

- Created and renamed three scenes with distinct rectangle, circle, and text content; reordered a scene and restored its order. Scene IDs and each scene's project content remained associated and isolated.
- Configured a 0.5-second custom-color fade and a 1-second cross-dissolve. The resulting timeline was 31.5 seconds / 945 frames. Changing the fade to a cut reduced it to 31 seconds / 930 frames.
- Scrubbed into both transition regions and confirmed the editor controls were disabled during read-only preview.
- Played the complete three-scene story to 31.50 seconds / frame 945. No cross-dissolve rendering error occurred.
- Saved, reloaded, and loaded a serialized story through the project file input. Scene IDs, order, transitions, objects, and the rectangle's x keyframe were preserved.
- Loaded a legacy single-scene project in the browser; it migrated to one scene with its object and keyframe intact.
- Mocked the transition-planning endpoint. The request keys were `mode`, `prompt`, and `storyContext` (no `project`). The proposal left the story unchanged until applied; explicit application changed only the requested transition and left sibling scene projects unchanged. No live provider request was made.
- Restored the original autosaved storyboard exactly after QA.

Screenshots:

- [Fade preview](./phase-8.3-transition-browser.png)
- [Cross-dissolve preview](./phase-8.3-cross-dissolve-browser.png)
- [Transition planning controls](./phase-8.3-transition-controls-browser.png)

The browser harness did not expose the native download event. Save status/autosave, project-file input loading with the serialized story, browser reload, and model-level round trips were verified.

## Tests and build

- Complete Node regression suite: **182 passed, 0 failed**.
- `npm run build`: **passed**.
- `git diff --check`: **passed**.
- Vite reported a non-blocking advisory that the minified JavaScript bundle exceeds 500 kB.

## Files changed for Phase 8.3

- `src/App.jsx`, `src/styles.css`
- `src/StoryPreview.jsx`
- `src/story.js`, `src/story.test.js`
- `src/storyTransitions.js`, `src/storyTransitions.test.js`
- `server/aiPlanner.js`, `server/aiPlanner.test.js`
- `server/toolSelection.js`, `server/toolSelection.test.js`
- `reports/phase-8.3-transition-browser.png`
- `reports/phase-8.3-cross-dissolve-browser.png`
- `reports/phase-8.3-transition-controls-browser.png`

## Acceptance review

The implementation evidence is ready for Phase 8.3 review. Live-provider verification remains outstanding; no real provider call was made. Do not begin Phase 8.4 until approval.
