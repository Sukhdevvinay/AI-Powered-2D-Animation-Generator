# Phase 8.2 — Camera Framing and Motion

## Status

Implementation and verification are complete. Phase 8.3 has not been started.

## Architecture

Each scene project can now store its own camera alongside its objects and artwork:

```json
{
  "camera": {
    "x": 640,
    "y": 360,
    "zoom": 1,
    "keyframes": {
      "x": [],
      "y": [],
      "zoom": []
    }
  }
}
```

Camera `x` and `y` identify the stage-space point placed at the viewport center. Zoom is constrained to `0.1`–`5`; camera coordinates are bounded to ±100,000. Camera keyframes use the existing easing curves and 30 FPS scene timeline.

The editor applies camera translation and scale to the Konva content layer. Object positions, dimensions, and animation tracks remain in their original coordinate space. Each storyboard scene retains its own camera through scene selection, autosave, project save/load, duplication, and AI plan preview/application.

The properties panel exposes camera center, zoom, keyframe easing, keyframe creation, and selected-keyframe deletion. Camera tracks support scrubbing, selecting, dragging, easing, and playback.

The AI planner receives the active camera state and exposes validated `set_camera` and `set_camera_keyframe` tools for camera-related prompts. Camera tools remain excluded from the scene-repair allowlist. The existing 50-operation plan limit is unchanged.

## Compatibility

- The project file version remains unchanged.
- `parseProject()` continues to accept legacy projects without a camera field and preserves that legacy return shape.
- Story normalization supplies a default centered camera to legacy single-scene projects and existing storyboard scenes.
- Existing object IDs, artwork assets, object transforms, and animation keyframes are unchanged by camera operations.
- Camera keyframes are validated against scene duration; shortening a scene cannot truncate camera keys.

## Verification

### Tests

- Complete regression suite: **174 passed, 0 failed**.
- Focused camera/model/persistence/tool/planner suite: **85 passed, 0 failed**.
- Coverage includes legacy project compatibility, per-scene camera isolation, save/load round-tripping, keyframe interpolation and easing, tool validation, object-transform isolation, planner schema selection, and repair-tool restrictions.

### Production build

- `npm run build`: **passed**.
- Vite emitted a non-blocking advisory that the minified JavaScript bundle exceeds 500 kB.

### Browser verification

Using a temporary fourth scene in the existing local storyboard:

- Edited camera center and zoom while confirming the selected rectangle's object X remained unchanged.
- Created camera keys at frames 0 and 30; selected and changed easing.
- Scrubbed to 1.5 seconds and dragged a camera key to frame 60.
- Confirmed playback advanced.
- Confirmed a sibling scene retained its default camera while the edited scene retained its own framing.
- Saved and reloaded; the active scene, camera state, and all six camera markers persisted.
- Restored the original autosaved storyboard after the browser test.

Screenshot: [phase-8.2-camera-browser.png](./phase-8.2-camera-browser.png)

## Files changed for Phase 8.2

- `src/camera.js`, `src/camera.test.js`
- `src/project.js`, `src/project.test.js`
- `src/story.js`, `src/story.test.js`
- `src/App.jsx`, `src/styles.css`
- `src/animationTools.js`, `src/animationTools.test.js`
- `server/toolSelection.js`, `server/toolSelection.test.js`
- `server/aiPlanner.js`, `server/aiPlanner.test.js`
- `reports/phase-8.2-camera-browser.png`

## Acceptance decision

Phase 8.2 implementation evidence and verification are ready for project-manager review. Do not begin Phase 8.3 until approval.
