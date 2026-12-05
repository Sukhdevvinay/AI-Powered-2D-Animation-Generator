# Phase 8.7.2 - Artwork-to-Editable-Object Pipeline Design

**Status:** Design baseline; the supported import/conversion slice was implemented in Phase 8.7.6. See [progress evidence](./PHASE_8_7_PROGRESS.md).
**Phase 8.6:** Live story-generation acceptance remains pending and unchanged.
**Phase 8.7:** Implementation is active at milestone 8.7.7.

This design builds on [PHASE_8_7_DESIGN.md](./PHASE_8_7_DESIGN.md) and [PHASE_8_7_1_CHARACTER_ARTWORK_DATA_CONTRACT.md](./PHASE_8_7_1_CHARACTER_ARTWORK_DATA_CONTRACT.md). It distinguishes source artwork from the editable graph that may be derived from it. Import, vector structure, and raster segmentation are different capabilities; none implies the others.

## 1. Goals and non-goals

Design a safe, reviewable, general-purpose pipeline that can:

- Import or receive supported artwork while preserving its original source.
- Determine whether the source is best represented as one image, editable vector components, or segmented raster layers.
- Convert only representations that fit the current project model.
- Preserve component order, stable IDs, transforms, hierarchy, and animation compatibility where the representation supports them.
- Identify unsupported features and fall back explicitly rather than silently dropping visual content.
- Save and reload accepted assets and resulting editor objects.

The implemented boundary does not include provider integration, automatic artwork generation, raster segmentation, character-part conversion, or image-backed assemblies. It does not change Phase 8.6, existing project data, or current validators.

## 2. Existing pipeline and format support

### Current import flow

`importArtworkFile` in [src/assetPipeline.js](./src/assetPipeline.js):

1. Accepts PNG, WebP, and SVG files only. The browser file input in [src/App.jsx](./src/App.jsx) has the same allowlist.
2. Rejects empty files and files larger than 2 MB; checks the extension and, when provided, the browser MIME type.
3. Reads PNG/WebP as base64 data URLs. SVG is read as text, checked by `validateSvgSource`, and then embedded as a data URL.
4. Verifies the encoded file's signature/content and decodes it as a browser image to get non-zero natural dimensions.
5. Returns a project asset with a generated ID, source bytes, dimensions, metadata, and a centered origin.

`validateSvgSource` rejects DTD/entity declarations, scripts, foreign objects, embedded image/media/object content, SVG animation, event-handler attributes, external or active URI schemes, external links, CSS imports, and external CSS URLs. It also checks well-formed SVG in environments with `DOMParser`. The editor then attempts conversion with `convertSvgToAssembly` in [src/svgConversion.js](./src/svgConversion.js): supported SVG becomes an editable assembly linked to its source asset; unsupported conversion features retain the source as an image-level object and surface a diagnostic. PNG/WebP also remain image-level objects.

Import review is temporary: **Apply** adds the source asset and its converted assembly or image-level object; **Cancel** leaves the project unchanged. Image-level objects are initially sized with their largest dimension no greater than 480 stage units and positioned around the stage center using their normalized origin.

### Current project asset and object representation

- `ProjectAsset` records are embedded in `project.assets[]`, including `id`, `name`, `mimeType`, `kind`, `category`, `tags`, `origin`, `editableParts`, dimensions, and base64 `dataUrl`. `editableParts` is only a list of IDs; the component graph lives in the scene assembly, whose `sourceAssetId` links back to the original asset.
- `normalizeAssets` in [src/project.js](./src/project.js) validates and normalizes assets. The asset ID shares a uniqueness set with scene objects and their nested part/component IDs.
- Current limits are 2 MB per artwork file, 100 assets per project, and 8 MB total artwork bytes. The app also limits project file loading to 15 MB.
- A scene `image` object stores an `assetId`, position, dimensions, origin, and ordinary object transform/keyframes. `parseProject` rejects references to missing assets.
- The renderer in `App.jsx` loads asset data URLs into image caches and displays image-level objects as one `KonvaImage`. SVG elements are independently editable only when the supported converter maps them to assembly components.
- `add_image_object` can place only an asset that already exists in the project. The tool does not import provider output or extract components.

### Existing editable objects

`normalizeAssembly` in [src/project.js](./src/project.js) accepts assemblies composed of rectangle, circle, text, and path components. Components have IDs, optional `parentId`, local position, rotation, scale, opacity, appearance/geometry, and supported numeric keyframes. Assembly paths use finite point pairs (4-128 pairs), a closed/open flag, fill/stroke, stroke width, and a tension value. Parent references and cycles are validated. Component order is retained for rendering.

Characters use the narrower `character.parts[]` contract documented in the Phase 8.7.1 data contract: ellipse, rounded rectangle, or line parts. It is not a general SVG path or image-region container.

## 3. Representation levels

Every intake should produce an explicit representation classification and report its limitations:

| Level | Source | Engine result | What is editable |
|---|---|---|---|
| **Image-level** | PNG, WebP, or SVG kept intact | One `ProjectAsset` plus one `image` scene object | Image instance position, size, rotation, scale, opacity, and supported object keyframes. Internal pixels or SVG elements are not independently editable. |
| **Structured vector** | SVG or generated component manifest with safely extractable, supported geometry | `assembly` with `components[]`, or `character` with supported `parts[]` | Supported component transforms, appearance fields, hierarchy, and numeric keyframes. Unsupported source styling or geometry must be reported. |
| **Segmented raster** | Source bitmap plus segmentation masks/cutouts | Source asset plus proposed component layers | Regions may be movable as separate images only if stored as separate assets and image objects. Current assemblies cannot contain image-backed components; full grouped editing needs an explicit future schema/renderer extension. |
| **Rig-ready character** | Structured character graph with valid pivots and supported character parts | `character` object with stable `parts[]` hierarchy | Per-part selection/editing and keyframes within the existing character limits. Segmentation alone does not produce a rig. |

Do not treat "SVG", "has editableParts IDs", "has segmentation masks", or "returned HTTP 200" as proof that an asset is component-editable or animation-ready.

## 4. Proposed architecture

```text
Imported file or generated source + optional component manifest
                         |
                         v
             Temporary intake and source validation
                         |
                         v
           Representation classifier and diagnostics
              /             |               \
             /              |                \
        Raster             SVG          Structured manifest
          |                 |                   |
 preserve original     safe parse and       validate declared
 as one image           element mapping      graph and geometry
          |                 |                   |
          +----------> Normalized Artwork Graph <----------+
                              |
                              v
               Capability-aware conversion planner
                  /              |                \
                 /               |                 \
            image object      assembly         character parts
           or image layers   components       when schema fits
                  \              |                 /
                   \             |                /
                    v            v               v
                  Candidate project + diagnostics
                              |
                              v
         Project parse, geometry checks, and preview
                 |                         |
          explicit accept               cancel
                 |                         |
                 v                         v
       persist source + objects       discard temporary
```

### Normalized Artwork Graph (proposal-time representation)

Use one intermediate representation so SVG parsing, optional raster segmentation, and future generators do not each write project JSON directly:

```json
{
  "format": "animator-artwork-conversion",
  "version": 1,
  "source": {
    "assetId": "temporary-or-existing-asset-id",
    "kind": "raster",
    "width": 512,
    "height": 512
  },
  "capability": "image-level",
  "nodes": [],
  "diagnostics": []
}
```

Each proposed node should have a stable node key for this conversion, optional source-element/region identity, parent key, source order, local transform, geometry or source-region reference, appearance, and requested destination type. It may also record confidence and conversion loss when extraction is probabilistic. This is an intermediate proposal contract, not a current saved-project type.

Before application, assign actual project IDs that meet the project's ID pattern and global uniqueness rules. If the manifest or source-to-node mapping must survive reload, it must be added to a versioned project/asset schema; current `editableParts` metadata cannot preserve that mapping.

## 5. Intake and conversion rules

### Step 1: Preserve and validate the source

- Keep the original file as an immutable temporary source while conversion is reviewed.
- Validate extension/MIME agreement, non-zero size, current per-file and project quotas, file signature, decodability, and non-zero dimensions.
- Continue to use the current PNG/WebP/SVG allowlist until a new format has an explicit decoder, validation policy, rendering path, persistence representation, and tests. Do not accept a file merely because its extension says it is supported.
- Keep current SVG active-content and external-resource restrictions. A separate converter must use a safe XML parser and an explicit element/attribute allowlist; it must not treat sanitized source text as trusted project geometry.

### Step 2: Classify source structure

**Raster (PNG/WebP):**

- Default to image-level artwork.
- Optional segmentation may propose semantic masks, pixel bounds, confidence, and a stable region key. It is an assistive extraction step, not a deterministic project parser.
- A mask does not reveal pixels hidden behind another part. Moving a cutout may expose holes or seams; rotating a cutout does not create a joint or hidden surface. Report this and require visual review.
- To create independent raster objects today, each cutout must be encoded as its own supported image asset and placed as its own `image` object. This consumes asset count/byte quota and does not create a native assembly component.

**SVG:**

- Keep the validated SVG source as an embedded vector asset. On explicit import Apply, convert the supported allowlisted subset to an assembly; retain the complete source and use one image object when conversion cannot preserve all visible content.
- The implemented assembly component types include rectangles, circles, text, paths, and non-rendering `group` nodes. Groups preserve nested `<g>` parentage and transforms and can be selected, transformed, styled through their children, animated, and saved like other components. Names such as `hair-back` or `hair-fringe` are ordinary source IDs, not special-case anatomy.
- Supported vector elements are `<rect>`, `<circle>`, `<ellipse>`, `<line>`, `<polyline>`, `<polygon>`, and a bounded subset of `<path>`. Ellipses become 32-point paths. Cubic and quadratic curves are flattened with a fixed 0.75-source-unit flatness threshold and a maximum of 128 points per path.
- Supported path commands are move, line, horizontal/vertical line, cubic/quadratic curve, and close. Arc/smooth commands, multiple subpaths, clipping, filters, masks, gradients, patterns, CSS classes/stylesheets, unsupported colors, and unsupported attributes cause whole-image fallback with a surfaced diagnostic.
- Solid colors, fill/stroke enablement, stroke color/width/cap/join, component opacity, and translate/rotate/positive scale transforms are preserved where representable. Separate fill/stroke opacity, dashed strokes, skew, reflection, and near-zero scales are unsupported and fall back rather than being silently approximated.
- SVG `<text>` is retained in the source image because font and text layout are not in the structured converter's current subset.
- Source asset identity is stored on the converted assembly as `sourceAssetId` and validated against the project asset library. Component IDs are sanitized and prefixed by the assembly ID; source IDs therefore remain recognizable and stable after acceptance and save/reload.

**Structured artwork manifest:**

- Validate the manifest as untrusted input. Its IDs, parent links, types, transforms, geometry, style, anchors, keyframes, and source references must pass the same allowlists and bounds as equivalent hand-authored project data.
- Manifest metadata does not authorize new object types, keyframe properties, image embedding mechanisms, or renderer behavior.
- Missing source geometry, ambiguous parent mappings, unsupported kinds, or mismatched component counts produce explicit diagnostics and a rejected or lower-editability proposal.

### Step 3: Convert only supported nodes

| Source node | Current target | Conversion rule |
|---|---|---|
| Whole PNG/WebP/SVG | `ProjectAsset` + `image` | Preserve exact source; map dimensions and normalized origin; assign a unique asset ID and object ID. |
| SVG rectangle | Assembly rectangle | Map bounds, corner radius if representable, local transform, and solid fill. Reject unsupported stroke/effect differences or retain the source image. |
| SVG circle | Assembly circle | Map center/radius, transform, and supported simple appearance. |
| SVG ellipse | 32-point assembly path | Keep the approximation bounded and the original source asset available. |
| SVG line/polyline/polygon/path | Assembly path when supported | Parse supported commands, flatten curves with a 0.75-unit threshold, enforce 2-128 coordinate pairs, preserve open/closed state, and validate stroke/fill. Unsupported commands or point limits require whole-image fallback. |
| SVG text | Image-level fallback | Preserve exact source; font layout is not currently represented in the assembly converter. |
| SVG group | Non-rendering assembly `group` component | Preserve parent-child links, transforms, and opacity. Generic groups (including hair layers) use the same component editing controls. |
| Character component | Character part when supported | Use only ellipse, rounded rectangle, or line with a stable ID and valid parent. Complex filled paths and image regions cannot be character parts today. |
| Raster segmentation region | New image asset + image object | Preserve alpha and source-space placement. Do not claim a rig, joint, or grouped assembly. |

When a source contains both convertible and non-convertible elements, the default should be all-or-nothing structured conversion for the requested object. A partial conversion may omit essential visual content. If partial conversion is offered later, preview must display exactly what will be omitted or retained as an overlay and require explicit user acceptance.

### Step 4: Normalize transforms, origins, and stacking

- Resolve SVG `viewBox` and source dimensions once into source-local coordinates. Normalize around an explicit origin; the current import path sets normalized asset origin to `{x: 0.5, y: 0.5}`.
- Compose nested group transforms in document order. Preserve rotation and non-uniform scale only where the target schema represents them; otherwise bake into geometry or fall back.
- Keep all local component coordinates finite and ensure the final transformed bounds are measured in the scene coordinate system.
- Preserve source z-order in assembly component order. Avoid deriving order from names or generic background/foreground categories.
- Character part order and the limited upper-arm `depthOrder` exception do not provide general arbitrary SVG layer ordering.
- Verify anchor positions and pivots after transform composition. A valid rotation keyframe with a misplaced pivot may render incorrectly.

## 6. Hierarchy and stable IDs

- Preserve the source graph's parent-child relationships with assembly `group` nodes for SVG groups. Character parts remain drawable character-specific nodes; no SVG group is rewritten into a body-part template.
- Use `parentId` references within one assembly or character and reject missing parents and cycles. Assembly components may have multiple roots; a character must have exactly one root.
- Use the source element ID only as input metadata. Sanitize/normalize it into an ID that meets `[A-Za-z0-9_-]{1,128}` and is unique across every project asset, scene object, and nested component. Preserve a deterministic source-to-project ID map during one accepted conversion.
- If an imported SVG has no element IDs, derive node keys from a stable source fingerprint plus traversal identity for that immutable source revision. Do not promise that IDs survive a source edit or a new raster segmentation run.
- Once accepted, persist the actual component IDs in the assembly/character object. Reusing the same asset/entity in another scene should reuse stable IDs where scene continuity requires it.
- If future editing needs source-element lineage, persist a versioned manifest. Current project normalization strips unknown object/component fields, and `ProjectAsset.editableParts` is only a list of strings.

## 7. Raster segmentation limits and fallback

Segmentation can suggest separate visible regions; it cannot guarantee a clean animation rig. The pipeline should assess at least:

- Whether every region uses the source image coordinate space and expected pixel dimensions.
- Whether masks are valid, non-empty, within source bounds, and have a usable transparent cutout.
- Whether regions overlap or leave uncovered source pixels, including antialiased boundaries.
- Whether moving a region would expose a hole due to occlusion or missing hidden pixels.
- Whether the proposed parent graph and pivots make sense for the requested motion.
- Whether region identities are stable enough to preserve across scenes and save/reload.

If confidence or reconstruction is insufficient, keep the full image as the authoritative image-level asset. Present segmentation as optional editable layers with warnings, not as a replacement for the source. Never report "rig-ready" based only on mask count or labels.

For multiple image layers, current object-level attachments can follow a parent object's named anchor, but attachments are not an image-backed assembly. They require a valid anchor, have object-level transform semantics, and do not create a single component tree or editor selection unit. A true grouped raster-artwork object requires a future asset-backed container/assembly representation and renderer support.

## 8. Validation, preview, and error handling

### Source and parser validation

- File extension/MIME match, supported format, byte quotas, signature, decodable dimensions, valid SVG structure, and SVG active-content/external-reference checks.
- For structured SVG conversion: allowlist element names and attributes; reject unsupported namespace or styling behavior; parse numeric attributes and transform matrices as finite values; bound path complexity and generated samples.
- For segmentation: validate mask encoding, dimensions, region bounds, and any source/region correspondence before accepting derived image assets.

### Candidate project validation

- Enforce project ID syntax and uniqueness, asset references, object/component count limits, part/path point limits, finite transforms, valid colors, parent existence, acyclic hierarchies, keyframe constraints, valid anchors, and existing geometry rules.
- Run `createProject`/`parseProject` on an isolated candidate before preview. Run the existing scene-quality bounds and geometry diagnostics for proposed placements.
- Reject unsupported content with a precise diagnostic. Do not drop unsupported SVG nodes, replace them with guessed primitives, or use a success-shaped empty component list.
- Keep the original source available in the proposal when structured conversion fails, so the user can choose image-level placement instead.

### User-visible transaction

1. Build the candidate in temporary state; do not write to project state or autosave during import/preview.
2. Show the original source, proposed output, component tree, source-to-component mapping where available, editability level, conversion losses, warnings, and estimated project quota usage.
3. Preview at intended size and transform; allow selection of source versus converted representation.
4. Require explicit Apply. Cancellation discards temporary assets/components and leaves project objects, assets, and autosave unchanged.
5. Apply and persist all related assets and objects together. On error, report the cause and do not leave a partially applied conversion.

## 9. Persistence and references

### Current persistence path

- `ProjectAsset.dataUrl` embeds the validated PNG/WebP/SVG source bytes in each scene project's `assets` array.
- An image object references the asset by `assetId`; `parseProject` verifies that the asset exists. A converted assembly references its original source using `sourceAssetId`, also validated against the project asset library.
- Editable assembly geometry, non-rendering groups, paint flags, source-asset references, and character parts are serialized inline in `project.objects`.
- Story scenes each contain a project and are normalized by [src/story.js](./src/story.js), which calls `parseProject`. Save/load and autosave therefore round-trip source assets and converted geometry through project/story JSON.
- Project format version is currently 1 and `parseProject` accepts only that version.

### Requirements for future conversion persistence

- Persist source bytes if the user chooses to keep the original alongside converted objects; account for the per-file, total-byte, and asset-count limits before Apply.
- Persist accepted geometry and IDs in normal engine object records, not only in transient AI output.
- If source-to-component mapping, segmentation masks, confidence, or provenance must be editable after reload, add an explicit versioned manifest field and migration. Do not rely on current `editableParts` to carry this information.
- Keep source asset identity separate from scene object identity and story continuity IDs. A source may be reused by multiple instances; one scene instance can be edited without silently mutating the shared source.
- Verify file save, autosave, reload, story parsing, and asset cache loading before considering the pipeline complete.
- A future external content-addressed asset store may reduce embedded project size, but it requires packaging, reference counting, quota handling, offline/missing-asset behavior, and migration. It is not needed to define the first conversion boundary.

## 10. Likely implementation touchpoints

The initial design preceded implementation. Phase 8.7.6 added the first generic import/conversion path; the current implementation touchpoints are:

| File | Existing function/area | Likely change |
|---|---|---|
| [src/assetPipeline.js](./src/assetPipeline.js) | `importArtworkFile`, `validateAssetSource`, `validateSvgSource`, format/size constants | Validate and embed PNG/WebP/SVG source files; enforce existing MIME, content, and quota limits. |
| [src/svgConversion.js](./src/svgConversion.js) | `convertSvgToAssembly`, SVG/path/transform/style parsers | Convert only the allowlisted SVG subset. Reject unsupported visual features as a whole so the UI can retain the original as one image object. |
| [src/App.jsx](./src/App.jsx) | `importArtwork`, `applyArtworkImport`, `cancelArtworkImport`, assembly rendering and inspector | Stage a temporary preview, apply assets and converted/fallback objects transactionally, and expose component selection/editing. |
| [src/StoryPreview.jsx](./src/StoryPreview.jsx) | `renderAssemblyComponent` | Render groups and component fill/stroke/opacity consistently in story previews. |
| [src/project.js](./src/project.js) | `normalizeAssets`, `normalizeObject`, `normalizeAssembly`, `createProject`, `parseProject` | Validate group hierarchy, paint fields, two-or-more-point open paths, and source asset references without weakening existing checks. |
| [src/animationTools.js](./src/animationTools.js) | `add_image_object`, `create_assembly`, `create_template`, tool validation/dispatch | Reuse existing operations for supported targets; add new operations only for a defined and validated object schema. |
| [src/sceneEvaluation.js](./src/sceneEvaluation.js) | `evaluateProjectAtFrame`, attachment resolution | Extend only if a future container or image-backed component has new transform/hierarchy semantics. |
| [src/sceneQuality.js](./src/sceneQuality.js) | assembly bounds, path, overlap, and timeline diagnostics | Propagate container transforms; do not treat groups as drawable geometry. |
| [src/story.js](./src/story.js) | `normalizeScene`, `createStory`, `parseStory`, continuity | Preserve asset/component references and stable entity appearance across scene projects and reloads. |
| [src/animation.js](./src/animation.js), [src/characterActions.js](./src/characterActions.js) | keyframe targets and character action mappings | Only if the conversion introduces new animatable node types or a generic rig-binding contract. |
| Asset/project/story tests | `assetPipeline` and `project` tests; scene quality, story, and editor tests | Cover formats, safe rejection, conversion mappings, bounds, keyframes, IDs, fallback, cancellation, and persistence. |

## 11. Implementation milestones

The initial design proposed these milestones. Phase 8.7.6 completed the transactional import and supported SVG conversion slice; the remaining items are future work:

1. **Conversion contract and fixtures:** Implemented as a strict SVG-to-assembly converter and focused fixtures; no provider is used.
2. **Image-level baseline:** PNG/WebP and unsupported SVG remain source-backed single image objects; Apply is explicit and cancellation is non-mutating.
3. **Safe SVG subset:** Implemented for supported primitives, nested groups, transforms, solid paint, and bounded path commands. Unsupported elements remain intact as image-level artwork with a diagnostic.
4. **Character-part conversion:** Not implemented. Imported SVG stays an assembly rather than being rewritten into a specialized character template.
5. **Raster layer prototype:** Future opt-in segmentation work; PNG/WebP remain single image objects.
6. **Grouped image components, if needed:** Still future work; no raster segmentation regions or image-backed assembly nodes are created.
7. **End-to-end acceptance:** Automated and production-build checks are complete; browser acceptance covers preview/cancel/apply, editing, and save/reload for this implementation.

## 12. Acceptance criteria for a future implementation

- Every intake result has a truthful image-level, structured-vector, segmented-raster, or rig-ready classification.
- The original source can be retained and restored where accepted; an unsupported conversion never silently loses source content.
- SVG elements become editable only through an explicit allowlisted mapping to supported editor nodes; unsupported visual features remain in the source or produce a surfaced error.
- Raster segmentation never claims reconstruction or articulation that it has not produced and validated.
- Component order, hierarchy, transforms, IDs, and asset references survive parse/save/reload.
- Candidate projects pass existing asset, project, geometry, attachment, continuity, and animation validation without weakened rules.
- Preview/cancel do not modify project data or autosave; Apply is explicit and atomic from the user's perspective.
- Unknown or malformed formats and geometry fail with actionable diagnostics rather than silent defaults.

The original design milestone made no provider request or project mutation. Phase 8.7.6 implementation and verification evidence are tracked in [PHASE_8_7_PROGRESS.md](./PHASE_8_7_PROGRESS.md).
