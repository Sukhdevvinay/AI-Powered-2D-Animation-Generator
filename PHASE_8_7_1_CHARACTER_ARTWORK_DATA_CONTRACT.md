# Phase 8.7.1 - Character and Artwork Data Contract

**Status:** Documentation and architecture review only. No implementation or provider work has started.
**Phase 8.6:** Live story-generation acceptance remains pending and unchanged.
**Phase 8.7:** Architecture documentation is complete; implementation has not started.

This contract refines [PHASE_8_7_DESIGN.md](./PHASE_8_7_DESIGN.md) against the current animation engine. It distinguishes the schema the engine accepts today from the extension required for future generated artwork. The JSON example below is compatible with the current character part schema; it does not claim that artwork generation or generalized rigging is implemented.

## 1. Contract decision

Use the existing project object shape for an engine-compatible editable character:

- The character remains a project object with `type: "character"`.
- Its `parts` array is the editable vector component graph.
- Each part has one stable ID, a local transform, supported primitive geometry, style, an optional parent, and optional keyframes.
- Parent links form one rooted, acyclic hierarchy.
- A reusable raster/vector image remains a project artwork asset referenced by an `image` object. It is not automatically an editable character part.

This is the narrowest contract that works with the current renderer, project validator, and per-part keyframe tools. Generated output that does not fit it must remain image-level artwork or be rejected with a clear limitation; do not smuggle arbitrary SVG, image regions, or new rig properties into the existing part schema.

## 2. Current engine data model

### Character object

Current required fields:

| Field | Contract |
|---|---|
| `id` | Stable project object ID matching `[A-Za-z0-9_-]{1,128}`; globally unique within its scene project. |
| `type` | Exactly `"character"`. |
| `name` | String, at most 100 characters. |
| `x`, `y` | Character root position in stage coordinates. |
| `parts` | 1-1000 part records; exactly one must have `parentId: null`. |

Supported common optional object fields include `rotation`, `scaleX`, `scaleY`, `opacity`, root `keyframes`, and anchors. Root transforms are world/stage transforms; the parts' transforms are local to the character hierarchy.

### Character part

The current normalized part schema is:

```text
{
  id, parentId, shape, x, y, width, height, rotation, fill, cornerRadius,
  role?, depthOrder?, shapeOffsetX?, shapeOffsetY?, scaleX?, scaleY?, opacity?,
  points?, stroke?, strokeWidth?, tension?, keyframes?
}
```

Rules enforced by `normalizeCharacter` in [src/project.js](./src/project.js):

- `id` is globally unique in the containing project, including against assets, objects, and other parts. It must match `[A-Za-z0-9_-]{1,128}`.
- `parentId` is required and is either `null` or another part ID in this character.
- There must be exactly one root; every other parent must exist; cycles are rejected.
- `shape` is one of `ellipse`, `roundedRect`, or `line`.
- `role`, when present, is only `joint` or `detail`. It is not an anatomy schema or a general semantic label.
- `width` and `height` are finite and at least 1. Fill is a six-digit hex color.
- `cornerRadius` is optional and cannot exceed half the smaller dimension.
- Optional `scaleX` and `scaleY` are finite and at least 0.01; omitted fields render at scale 1.
- Part `opacity`, when present, is between 0 and 1.
- A `line` requires at least two coordinate pairs, a valid stroke color, positive stroke width, and tension in the supported range.
- `depthOrder` is only accepted for the canonical left/right upper-arm ID suffixes, only as `behind` or `front`, and only on direct children of the root. This is a legacy, specialized exception, not general component ordering.
- Part keyframes use the existing numeric property keyframe format and validation described below.

Unknown part fields are not a safe extension point: `normalizeCharacter` constructs and returns a normalized allowlist, so fields it does not know about are not preserved.

## 3. Stable ID strategy

The existing factory in [src/character.js](./src/character.js) forms part IDs as `${characterId}_${partKey}`. Keep this identity pattern for characters produced in the current format:

1. Allocate one character ID when the logical character is first created.
2. Derive a stable, safe component suffix for each part. Do not regenerate a different character or part ID for every scene appearance.
3. Use `${characterId}_${stablePartKey}` for each part. Preserve the same ID for the same logical part across all story scenes.
4. Ensure the final IDs fit the 128-character limit and are unique against every other project ID. If generated names collide, resolve the collision deterministically before preview and preserve the resulting mapping.
5. Keep display names separate from IDs. The current model derives inspector labels from the suffix; a future display-label field would require an explicit schema change.

Scene projects are parsed independently, so the same entity and part IDs may appear in separate scene projects. Within a scene project, IDs must remain unique. Story continuity uses the scene-level entity ID, not an asset ID or a part ID.

Built-in character action and expression planners in [src/characterActions.js](./src/characterActions.js) target canonical suffixes such as `left-upper-arm`, `right-upper-leg`, `left-eye`, and `mouth-smile`. A custom component with a different ID can still be animated with the generic component keyframe operation, but it does not automatically acquire the semantics of those presets. Do not fabricate a canonical suffix for a component that does not represent that part. General rig-to-action bindings would be a later, separately validated contract.

## 4. Component hierarchy and transforms

The renderer in [src/App.jsx](./src/App.jsx) nests a component `Group` under its parent's group:

```text
stage/camera
  -> character object (x, y, rotation, scaleX, scaleY, opacity)
      -> root part
          -> child part
              -> descendant part
```

- The character object's transform is in stage space.
- Each part's `x` and `y` are local to its parent's origin. The root part is local to the character object.
- Each part's `rotation` is in degrees around its group origin. Parent transforms therefore affect descendants.
- Each part's optional `scaleX` and `scaleY` are local scale factors around that same origin. Omitted base scale fields mean 1.
- `shapeOffsetX` and `shapeOffsetY` position the drawn shape relative to that part's group origin; they are not another parent offset. The part's geometry dimensions remain `width` and `height`.
- Part order in `parts` is retained for rendering sibling parts. The existing `depthOrder` override is limited to the special upper-arm handling described above; do not rely on it for arbitrary generated layer relationships.
- The character object's root transform supports position, rotation, scale, and opacity.
- A part's static local transform supports position, rotation, optional positive scale, and optional opacity. Part geometry can also be resized via `width`/`height`.
- Part transforms use the existing numeric property keyframe format. At the current frame, edits update an existing keyframe track; without a track, the inspector updates the base value.

### Per-part scale compatibility

Phase 8.7.5 extends `normalizeCharacter` to preserve optional `scaleX` and `scaleY` fields and rejects values below 0.01. The fields remain optional in serialized projects: old projects continue to omit them and render at scale 1, while edited non-default values survive parse/save/reload. The existing flat transform fields are retained; no nested-transform migration is introduced.

## 5. Compatible example character

This is a minimal, current-schema example with a torso root, head, eyes, articulated arms, hands, and legs. It uses only supported part shapes and fields. The right upper arm has actual rotation keyframes.

```json
{
  "id": "mira_01",
  "type": "character",
  "name": "Mira",
  "x": 640,
  "y": 470,
  "rotation": 0,
  "scaleX": 1,
  "scaleY": 1,
  "opacity": 1,
  "parts": [
    {
      "id": "mira_01_torso",
      "parentId": null,
      "shape": "roundedRect",
      "role": "joint",
      "x": 0,
      "y": 0,
      "width": 58,
      "height": 82,
      "rotation": 0,
      "fill": "#4b79c9",
      "cornerRadius": 12
    },
    {
      "id": "mira_01_head",
      "parentId": "mira_01_torso",
      "shape": "ellipse",
      "role": "joint",
      "x": 0,
      "y": -62,
      "width": 58,
      "height": 64,
      "rotation": 0,
      "fill": "#efc5a4",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_left-eye",
      "parentId": "mira_01_head",
      "shape": "ellipse",
      "role": "detail",
      "x": -12,
      "y": -6,
      "width": 9,
      "height": 12,
      "rotation": 0,
      "fill": "#ffffff",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_left-pupil",
      "parentId": "mira_01_left-eye",
      "shape": "ellipse",
      "role": "detail",
      "x": 0,
      "y": 1,
      "width": 4,
      "height": 6,
      "rotation": 0,
      "fill": "#252b38",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_right-eye",
      "parentId": "mira_01_head",
      "shape": "ellipse",
      "role": "detail",
      "x": 12,
      "y": -6,
      "width": 9,
      "height": 12,
      "rotation": 0,
      "fill": "#ffffff",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_right-pupil",
      "parentId": "mira_01_right-eye",
      "shape": "ellipse",
      "role": "detail",
      "x": 0,
      "y": 1,
      "width": 4,
      "height": 6,
      "rotation": 0,
      "fill": "#252b38",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_left-upper-arm",
      "parentId": "mira_01_torso",
      "shape": "ellipse",
      "role": "joint",
      "x": -32,
      "y": -25,
      "shapeOffsetY": 21,
      "width": 20,
      "height": 44,
      "rotation": 0,
      "fill": "#4b79c9",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_left-lower-arm",
      "parentId": "mira_01_left-upper-arm",
      "shape": "ellipse",
      "role": "joint",
      "x": 0,
      "y": 39,
      "shapeOffsetY": 19,
      "width": 16,
      "height": 40,
      "rotation": 0,
      "fill": "#efc5a4",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_left-hand",
      "parentId": "mira_01_left-lower-arm",
      "shape": "ellipse",
      "role": "detail",
      "x": 0,
      "y": 37,
      "width": 20,
      "height": 18,
      "rotation": 0,
      "fill": "#efc5a4",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_right-upper-arm",
      "parentId": "mira_01_torso",
      "shape": "ellipse",
      "role": "joint",
      "x": 32,
      "y": -25,
      "shapeOffsetY": 21,
      "width": 20,
      "height": 44,
      "rotation": 0,
      "fill": "#4b79c9",
      "cornerRadius": 0,
      "keyframes": {
        "rotation": [
          { "frame": 0, "value": 0, "easing": "ease-in-out" },
          { "frame": 12, "value": -55, "easing": "ease-in-out" },
          { "frame": 24, "value": 0 }
        ]
      }
    },
    {
      "id": "mira_01_right-lower-arm",
      "parentId": "mira_01_right-upper-arm",
      "shape": "ellipse",
      "role": "joint",
      "x": 0,
      "y": 39,
      "shapeOffsetY": 19,
      "width": 16,
      "height": 40,
      "rotation": 0,
      "fill": "#efc5a4",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_right-hand",
      "parentId": "mira_01_right-lower-arm",
      "shape": "ellipse",
      "role": "detail",
      "x": 0,
      "y": 37,
      "width": 20,
      "height": 18,
      "rotation": 0,
      "fill": "#efc5a4",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_left-upper-leg",
      "parentId": "mira_01_torso",
      "shape": "ellipse",
      "role": "joint",
      "x": -15,
      "y": 38,
      "shapeOffsetY": 21,
      "width": 22,
      "height": 44,
      "rotation": 0,
      "fill": "#40516f",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_left-lower-leg",
      "parentId": "mira_01_left-upper-leg",
      "shape": "ellipse",
      "role": "joint",
      "x": 0,
      "y": 40,
      "shapeOffsetY": 20,
      "width": 18,
      "height": 42,
      "rotation": 0,
      "fill": "#40516f",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_left-foot",
      "parentId": "mira_01_left-lower-leg",
      "shape": "roundedRect",
      "role": "detail",
      "x": 0,
      "y": 39,
      "width": 32,
      "height": 14,
      "rotation": 0,
      "fill": "#252b38",
      "cornerRadius": 7
    },
    {
      "id": "mira_01_right-upper-leg",
      "parentId": "mira_01_torso",
      "shape": "ellipse",
      "role": "joint",
      "x": 15,
      "y": 38,
      "shapeOffsetY": 21,
      "width": 22,
      "height": 44,
      "rotation": 0,
      "fill": "#40516f",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_right-lower-leg",
      "parentId": "mira_01_right-upper-leg",
      "shape": "ellipse",
      "role": "joint",
      "x": 0,
      "y": 40,
      "shapeOffsetY": 20,
      "width": 18,
      "height": 42,
      "rotation": 0,
      "fill": "#40516f",
      "cornerRadius": 0
    },
    {
      "id": "mira_01_right-foot",
      "parentId": "mira_01_right-lower-leg",
      "shape": "roundedRect",
      "role": "detail",
      "x": 0,
      "y": 39,
      "width": 32,
      "height": 14,
      "rotation": 0,
      "fill": "#252b38",
      "cornerRadius": 7
    }
  ]
}
```

This example intentionally omits per-part static scale because the current normalizer drops it. The arm's rotation keys use the existing `keyframes[property] = [{frame, value, easing?}]` representation. The JSON is a character object, not a complete project file; it must be placed in a project and validated by `parseProject` before acceptance.

## 6. Individual component selection and editing

Current editor behavior in [src/App.jsx](./src/App.jsx):

- Selecting a character on stage selects the character root. The root inspector edits its stage `x`, `y`, `rotation`, `scaleX`, `scaleY`, and `opacity`.
- The character inspector has a body-part dropdown populated from `parts`. The chosen part exposes local `x`, `y`, `width`, `height`, `rotation`, and fill editing.
- Timeline rows are added for character parts that have keyframes. Selecting a part row selects that part for inspection and keyframe editing.
- The generic canvas renderer recursively draws child parts, but it does not provide direct hit-selection for every nested part. The exceptional detached upper-arm rendering has its own click handling. A generated character must not be described as fully direct-manipulation-editable until the selection model is generalized.
- `updateCharacterPart` writes a static value when the field has no keys. If that field already has keyframes, it inserts/updates a key at the current frame. The current part inspector does not expose parent editing, line-point editing, stroke editing, static per-part scale, or arbitrary layer ordering.

For the first compatible character contract, component selection is by stable part ID via the inspector or timeline. A future hierarchy panel should display parent-child nesting and semantic labels while retaining IDs as the edit target. Direct canvas hit-testing should resolve the topmost rendered part, account for parent transforms and stroke bounds, and select the component without accidentally dragging the character root.

## 7. Animation compatibility

### Current keyframe contract

`ANIMATABLE_PROPERTIES` in [src/animation.js](./src/animation.js) is `x`, `y`, `rotation`, `scaleX`, `scaleY`, and `opacity`. A keyframe is:

```json
{ "frame": 12, "value": -55, "easing": "ease-in-out" }
```

`easing` is optional and may be `linear`, `ease-in`, `ease-out`, or `ease-in-out`. Frames are non-negative integers; values must be finite; scale key values must be at least 0.01; opacity key values must be in [0, 1]. Keys for each target/property cannot duplicate a frame.

- Root character keys are stored on the character object.
- Part keys are stored on the part record.
- `evaluateObjectAtFrame` interpolates supported numeric properties; `renderCharacterPart` evaluates each part before drawing its transformed group.
- `set_keyframe` in [src/animationTools.js](./src/animationTools.js) can address a character part by `partId` (or resolve the part ID as the target when appropriate). It validates the updated project after applying the key.
- Built-in action, pose, expression, and gesture tools in `src/animationTools.js` and [src/characterActions.js](./src/characterActions.js) produce editable part keyframes, but their mappings currently rely on canonical part IDs and expected shapes/parts. Generic per-part keyframes are the compatible fallback for custom rigs.

For custom rig motion, each target part must exist and have a useful parent-local origin/pivot. Keyframing `rotation` without a correct pivot is valid data but may create visibly incorrect motion. Static color and geometry changes are not currently keyframe properties.

### Animation contract for generated characters

1. Generation must not emit a requested action as prose alone; operations must target valid root/part IDs and supported properties.
2. The character object ID and target part IDs must remain stable throughout the scene and in recurring scene appearances.
3. Keep keyframes within the scene duration and validate them through existing project and timeline checks.
4. Use built-in actions only when the generated rig satisfies their expected part mapping. Otherwise use validated per-part keyframes or report the unsupported action.
5. Do not claim arbitrary joints, inverse kinematics, deformation, mesh warping, or color animation until a separate evaluator and validator support them.

## 8. Artwork-to-animation-object conversion

| Input from artwork workflow | Current engine conversion | Editability and limitation |
|---|---|---|
| PNG, WebP, or SVG | Validate and add a `project.assets[]` record, then create an `image` object referencing its `assetId`. | Image-level transform/keyframes only. An SVG remains one image object; its internal paths are not selectable scene parts. |
| Supported primitive component manifest for a character | Normalize each supported component into a `character.parts[]` entry with stable IDs, local transforms, geometry, style, and parent ID. | Component editing and existing part keyframes work within the schema and UI limitations above. |
| Supported primitive/path object manifest | Convert into an `assembly` and its `components[]`. | Existing assembly component tools apply; an assembly is not a specialized character rig. |
| Layered raster, arbitrary SVG groups, image regions, mesh, or unsupported curves | Keep the source as an image object or reject the requested editability level with a diagnostic. | Do not pretend that `editableParts` asset metadata or visual segmentation alone creates editable character parts. |

The import pipeline in [src/assetPipeline.js](./src/assetPipeline.js) validates current file formats, embedded data, and size limits. `ProjectAsset.editableParts` is currently metadata; it is not a renderer-backed component tree. `normalizeCharacter` does not accept image-backed parts or arbitrary path geometry. Supporting those representations requires a deliberate data-schema, renderer, selection, and keyframe extension.

The conversion should produce an isolated, reviewable candidate. Validate the complete candidate project before applying it. Preview/cancel must not alter project assets, scene objects, or autosave; explicit acceptance is required for mutation.

## 9. Save/load and backward compatibility

### Current persistence

- Project format version is `1` in [src/project.js](./src/project.js). `parseProject` currently accepts only that exact version, normalizes object/part/asset data, and rejects invalid IDs or hierarchy.
- Story format has its own version and each scene project is validated through `parseProject` in [src/story.js](./src/story.js).
- `saveProject` in [src/App.jsx](./src/App.jsx) downloads the story JSON as `.animator.json` and writes it to localStorage using `AUTOSAVE_KEY`. Autosave also serializes the current story; reload parses the story and its scene projects.
- Character part data, including supported keyframes, is saved inline in each scene's project JSON. Artwork source bytes are stored in the project's embedded asset records.

### Compatibility requirements for implementation

1. Do not modify or migrate any user's saved project as part of this design task.
2. Existing version-1 character objects must keep the same IDs, part order, transforms, colors, hierarchy, and keyframes after load/save.
3. `normalizeCharacter` is an allowlist normalizer. Any new persistent field (for example, component base scale or a rig binding) must be deliberately validated and preserved; adding it only to generated JSON is insufficient.
4. If implementation changes the normalized project shape, add a deterministic migration path. Because `parseProject` rejects versions other than 1 today, a version bump must include a version-1 reader/migrator and compatibility tests before new-version files are emitted.
5. If a new project version is embedded in the current story wrapper, verify story parsing, autosave restoration, file open/save, scene copy/preview, and export/import behavior. Project and story versioning are distinct.
6. Preserve legacy characters by defaulting genuinely new optional fields (such as part scale) to neutral values. Never synthesize missing parts or rewrite identity IDs during migration.
7. Decide separately whether older application builds must open newer files. If that is required, provide an explicit legacy export; do not assume forward compatibility.

## 10. Files and functions affected by a future implementation

No files below were changed for this contract. The following are likely implementation touchpoints:

| File | Existing function or area | Future responsibility |
|---|---|---|
| [src/project.js](./src/project.js) | `normalizeCharacter`, `normalizeKeyframes`, `normalizeAssets`, `normalizeObject`, `createProject`, `parseProject`, `PROJECT_VERSION` | Validate/preserve any new part fields; enforce transforms, graph and asset references; perform version migration if needed. |
| [src/character.js](./src/character.js) | `createCharacter` | Keep current factory behavior for legacy characters; add a separate generic constructor/conversion path rather than hardcoding one generated style. |
| [src/App.jsx](./src/App.jsx) | `updateCharacterPart`, `renderCharacterPart`, `renderDetachedArm`, `timelineRows`, inspector and stage selection, artwork import, `saveProject`, autosave/load | Hierarchy/component selection, direct part manipulation, editing added fields, generalized rendering and persistence/UI error reporting. |
| [src/animation.js](./src/animation.js) | `ANIMATABLE_PROPERTIES`, `addOrUpdateKeyframe`, `evaluateObjectAtFrame` | Keep the numeric keyframe contract consistent if additional animatable channels are proposed. |
| [src/animationTools.js](./src/animationTools.js) | `ANIMATION_TOOL_SCHEMAS`, `set_keyframe` dispatch, character action/pose/expression dispatch | Validate addressing and animation of generated components; expose only supported behavior. |
| [src/characterActions.js](./src/characterActions.js) | Pose, action, expression, gesture target mappings | Separate canonical-rig assumptions from any future generic rig binding mechanism. |
| [src/assetPipeline.js](./src/assetPipeline.js) | Asset decoding and validation | Keep generated artwork within safe format, content, and size boundaries; support new formats only through reviewed validation. |
| [src/story.js](./src/story.js) | Scene project normalization and continuity | Preserve stable character/asset references and appearance state across scene projects. |
| [src/sceneQuality.js](./src/sceneQuality.js), [src/storyGeneration.js](./src/storyGeneration.js) | Geometry/timeline diagnostics and proposal validation | Extend only when the new schema requires it, without weakening existing checks. |

## 11. Verification required when implementation begins

Use focused tests before provider acceptance:

- Parse a compatible generated character and reject duplicate IDs, missing parents, multiple roots, cycles, unsupported shapes, invalid line geometry, invalid keyframes, and over-limit dimensions/parts.
- Round-trip a version-1 character without changing its parts, IDs, keyframes, or appearance.
- If adding base part scale, prove neutral defaults for old files, non-default persistence, frame interpolation, rendering, inspector edits, and invalid-scale rejection.
- Apply `set_keyframe` to root and individual part IDs; verify the evaluated value is visible at the expected frame and remains after save/reload.
- Verify child transforms inherit parent movement/rotation and the local pivot produces the intended visible articulation.
- Test repeated component IDs across separate scene projects while rejecting collisions within one project.
- Verify raster/vector fallback remains image-level and is never misreported as editable or rig-ready.
- Verify action presets work only on compatible mappings and unsupported mappings produce a surfaced diagnostic.
- Exercise explicit preview, cancellation, acceptance, save, reload, and story continuity after the data model is implemented.

No automated suite, production build, live provider request, or saved project was used or modified to create this documentation.
