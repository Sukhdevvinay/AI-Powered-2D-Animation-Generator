# Phase 8.7 - AI Artwork and Character Creation Design

**Status:** Phases 8.7.1–8.7.6 are complete; 8.7.7 SVG generation and 8.7.9 raster generation are implemented with live-provider acceptance pending; 8.7.8 SVG quality validation and safe repair preview is complete.
**Phase 8.6:** Live general-story acceptance remains pending. A resumed courier/robot request was blocked by OpenRouter HTTP 429 (`free-models-per-day`); no proposal was produced, and the remaining acceptance checks are untested.

## 1. Goals and boundaries

Design a general-purpose path from natural-language descriptions to reusable, editable, animation-ready artwork in the existing editor. The system must support unfamiliar characters, props, vehicles, furniture, buildings, and environments through composition and capability discovery, not story-specific templates.

The design must preserve deterministic project validation, stable object identity, scene continuity, explicit review before project mutation, and the existing animation tool boundary. Generated artwork is input to the editor, not permission to bypass its project model or validators.

### Design boundaries

- The original design milestone did not implement image generation, character generation, rigging, or editing UI. Later implementation milestones are tracked below.
- Phase 8.7.6 made no live provider requests and did not change Phase 8.6 status.
- Do not add fixed character, prop, location, or story categories.
- Do not weaken geometry, continuity, asset-safety, or animation validation.

## 2. Existing architecture and constraints

The current system separates planning from deterministic execution: the LLM receives capability and tool schemas, proposes operations, and the application validates and executes them. Story generation can create primitive objects, assemblies, template instances, characters, and image instances, but it can only place image assets already present in the project.

Existing integration points:

- Project objects are validated and serialized by [src/project.js](./src/project.js). Current object types include primitives, images, characters, and assemblies. IDs are checked for uniqueness across project resources and nested parts/components.
- Artwork assets are currently embedded in project JSON as validated PNG, WebP, or SVG data. [src/assetPipeline.js](./src/assetPipeline.js) applies a 2 MB per-file, 100-assets-per-project, and 8 MB aggregate limit; SVG validation rejects active content and external references.
- `add_image_object` places an existing asset as one image object. `create_assembly` composes editable rectangle, circle, text, and path components. These are useful integration paths, not a general artwork or rig-generation service; see [src/animationTools.js](./src/animationTools.js).
- Characters use a specialized parent-child part hierarchy with stable part IDs and editable shapes, including ellipse, rounded rectangle, and line. The existing factory in [src/character.js](./src/character.js) defines one current character style; it should not become the limit of future character generation.
- Assemblies and characters already have relationships, transforms, anchors, and keyframes. Current keyframes primarily animate numeric transforms and opacity; existing tools provide selected higher-level actions such as walking and gestures.
- Story continuity tracks stable scene-level entity IDs, appearances, and attachment state in [src/story.js](./src/story.js). Asset identity and scene-instance identity should remain separate.
- Registered templates and metadata search in [src/objectTemplates.js](./src/objectTemplates.js) and [src/assetSearch.js](./src/assetSearch.js) can inform asset discovery, but templates must remain optional reusable resources rather than mandatory categories.

The planner does not synthesize artwork. The editor now imports PNG, WebP, and SVG through a reviewable flow: raster files and unsupported SVG remain image-level objects, while the supported SVG subset converts to editable assemblies. This does not provide raster segmentation, specialized character-part conversion, or AI generation.

## 3. Design principles

1. **Capability-driven, not category-driven.** Describe an asset by a component graph, geometry, anchors, and optional motion capabilities. Semantic labels help humans and tools but do not determine which object types are allowed.
2. **Separate source asset from scene instance.** One reusable generated asset may be instantiated in several scenes. Instance transforms and animation do not mutate the source asset.
3. **Preserve a useful fallback.** An unfamiliar object can still be placed as a monolithic image when editable decomposition is unavailable. Label that limitation honestly and allow later replacement or decomposition.
4. **Prefer editable structure when requested or required.** Characters and objects that need articulated motion should be generated or converted into components with pivots, parent relationships, and motion capabilities.
5. **Validate at every boundary.** Provider output is untrusted. Validate file format, content, geometry, IDs, hierarchy, size, transforms, anchors, project compatibility, and animation operations before use.
6. **Keep the user in control.** Generation creates a reviewable proposal and temporary assets. Only explicit acceptance adds assets or scene objects to the project. Cancellation leaves project and saved data unchanged.
7. **Make provenance and limitations visible.** Record provider/model and generation settings where allowed, surface unsupported requirements, and retain the original source for regeneration or comparison.

## 4. Proposed system architecture

```text
Natural-language brief
        |
        v
Prompt interpreter / visual plan
        |-- entity descriptions and identity constraints
        |-- scene placement and intended motion
        |-- required editability and output fidelity
        v
Asset planner <----> Asset library search
        |                 |-- project assets
        |                 |-- reusable user assets
        |                 `-- registered templates (optional)
        |
        +--> Structured vector/component authoring
        `--> Pluggable artwork-generation provider
                  (server-side adapter; provider-specific)
        |
        v
Untrusted generation result + component manifest
        |
        v
Asset validation, normalization, ID assignment, diagnostics
        |
        v
Preview proposal (no project mutation)
        |-- image/asset review
        |-- component hierarchy and editability review
        |-- composition, bounds, and motion checks
        v
Explicit accept
        |
        v
Persistent reusable asset + scene object instances
        |
        v
Existing project/story validators, animation tools, playback, save
```

### Responsibilities

- **Prompt interpreter:** Extract visual descriptions, style, pose, palette, output format, scene needs, and requested editability. Preserve ambiguity as a clarification instead of silently inventing an important design choice.
- **Asset planner:** Decide whether to reuse an available asset, compose editable primitives, request structured vector artwork, or request generated raster/vector artwork. It may make a best-effort choice for unfamiliar subjects without mapping them into a fixed list of allowed categories.
- **Provider adapter:** Isolate provider-specific APIs and response formats behind a job interface. Keep credentials server-side. Report provider, model, request/response identifiers when available, duration, status, finish reason, and errors. Provider availability or an HTTP success is not a substitute for validating the returned asset.
- **Component extractor/normalizer:** Convert provider output and any component manifest into the editor's supported normalized asset/component representation. Do not infer rig quality solely from a prose description or a flat image.
- **Validator and preview:** Enforce safe asset handling and structural/project rules, then present an isolated proposal. The existing project remains untouched until explicit acceptance.
- **Project integration:** Store accepted assets in the reusable asset library and add scene instances through the project model and existing validated operations.

## 5. Prompt-to-artwork workflow

1. **Interpret the request.** Build a typed visual brief per entity: user description, visual traits, style, palette, pose/view, intended scene role, identity relationships, required editability, and intended motion. Do not assign story-specific IDs or categories based on a fixed vocabulary.
2. **Resolve reuse first.** Search project and reusable assets using names, tags, descriptions, and visual metadata. Reuse an asset only when its identity and appearance match the requested entity; present meaningful substitutions for review.
3. **Choose a representation.**
   - Primitive composition for simple editable geometry.
   - Structured vector/component graph for editable stylized art.
   - Raster or vector source artwork for visual fidelity where decomposition is unavailable.
   - Rigged component graph when articulated movement is requested and the output can satisfy the rig contract.
4. **Generate one reusable asset per entity or coherent environment unit.** Scene composition remains separate. This helps keep recurring characters visually consistent while permitting scene-specific position, scale, pose, and animation.
5. **Request source plus structure where supported.** For editable output, the generation job should request a source image or vector plus a manifest mapping components, pivots, hierarchy, anchors, and optional semantic hints. The provider may return less than requested; normalize only what is verifiable and expose any loss of editability.
6. **Validate and normalize.** Decode the declared format; verify signature, dimensions, byte limits, and safe SVG restrictions; validate component geometry and hierarchy; assign collision-free IDs; and run project validation on an isolated candidate.
7. **Review proposal.** Show source art, component tree, editability level, dimensions, estimated asset use, limitations, and intended placement. Preview cannot write to the saved project or its autosave state.
8. **Accept or cancel.** On explicit acceptance, atomically persist assets and instances. On cancellation, discard temporary assets and ensure that project state, autosave, and existing asset records are unchanged.
9. **Compose and animate.** Use existing scene and animation tools to place, order, attach, and animate accepted instances. Validate the complete result before playback or save.

### Unfamiliar objects and graceful fallback

The system should plan around the requested object's properties and composition rather than requiring a registered template. It can compose available primitives, request a generated image, and optionally derive an editable component graph. If the required visual or motion capability cannot be produced, it must report the limitation and offer a less-editable preview for the user to accept or reject. It must not claim articulated editability for a flat bitmap or silently replace a novel object with an unrelated template.

## 6. Proposed data structures

The following are conceptual, versioned shapes, not current runtime schemas or finalized implementation contracts.

### Reusable asset record

```json
{
  "id": "asset_stable_id",
  "schemaVersion": 1,
  "name": "User-facing name",
  "kind": "raster | vector | componentGraph | characterRig",
  "contentHash": "sha256:...",
  "source": {
    "mimeType": "image/png",
    "width": 512,
    "height": 512,
    "storageRef": "asset-blob-reference"
  },
  "description": "Open description of the asset",
  "tags": ["optional", "search", "terms"],
  "origin": { "x": 0.5, "y": 1.0 },
  "components": [],
  "anchors": [],
  "provenance": {
    "source": "generated | user-imported | authored",
    "provider": "optional provider identifier",
    "model": "optional model identifier",
    "requestId": "optional diagnostic identifier"
  }
}
```

Metadata should not contain secrets. Store sensitive prompts or provider payloads only when necessary, disclosed, and consistent with product retention policy. The hash identifies content for deduplication and integrity; it does not replace format validation.

### Component graph

```json
{
  "id": "local_component_id",
  "parentId": "parent_local_component_id_or_null",
  "kind": "group | vectorShape | imageRegion | joint",
  "semanticRole": "optional descriptive hint",
  "transform": {
    "x": 0,
    "y": 0,
    "rotation": 0,
    "scaleX": 1,
    "scaleY": 1,
    "pivotX": 0,
    "pivotY": 0
  },
  "geometry": {},
  "appearance": {},
  "anchors": [],
  "rigBinding": {
    "jointType": "fixed | hinge | slider",
    "limits": {}
  },
  "keyframes": {}
}
```

Rules for the future contract:

- Component IDs are stable within the reusable asset and unique within that asset. At instantiation, map them deterministically into instance-scoped project IDs (following the existing parent-prefixed pattern where compatible) so separate instances cannot collide.
- `parentId` references only a component in the same asset. The graph must be acyclic, have valid roots, and define transforms in parent-local coordinates.
- Geometry is a discriminated, allowlisted structure; it cannot contain executable markup, arbitrary scripts, or external resource URLs.
- `semanticRole` is optional metadata (for example, a face feature, wheel, or handle). It supports UI labeling and tool selection; it must not be required for rendering or validation.
- `rigBinding` is optional. A visual component can exist without being a joint. Joint type and constraints are explicit rather than inferred from names.
- Anchors are named local-space points for attachments and interactions. They are validated against the component that owns them.
- `keyframes` refer to supported properties and validated frames. New animatable properties or rig operations require explicit schema, evaluator, validator, and test support; artwork generation cannot introduce them by itself.

### Scene instance and continuity

```json
{
  "id": "stable_scene_entity_id",
  "assetId": "asset_stable_id",
  "transform": {
    "x": 640,
    "y": 360,
    "rotation": 0,
    "scaleX": 1,
    "scaleY": 1,
    "opacity": 1
  },
  "componentOverrides": {},
  "keyframes": {},
  "attachment": null
}
```

The scene entity ID is stable across scene appearances when continuity says it is the same character or prop. `assetId` identifies reusable design data; it is not the continuity ID. Component overrides and animation belong to the instance or scene state, not the shared asset. Scene-specific changes must be explicit, reviewable, and covered by the existing continuity/change-note rules.

### Editability levels

Expose concrete capability instead of a binary "editable" label:

1. **Image-level:** move, scale, rotate, opacity; source remains one bitmap/vector asset.
2. **Component-level:** select, transform, recolor, reorder, and keyframe supported parts.
3. **Rig-ready:** component-level editing plus explicit joints/pivots, validated limits, anchors, and compatible motion operations.

An asset may have partial capabilities. The UI and planner must report them accurately.

## 7. Editable character architecture

Characters should be a specialization of the general component graph, not a catalogue of human-specific templates. A character asset can contain arbitrary visible components and optional joints. Semantic hints can make common tasks convenient without restricting what the graph can contain.

For a human-like character, the editor may label head, face, eyes, nose, mouth, torso, arms, hands, legs, and feet. For other subjects, it may label different parts or none. Individual eye, nose, mouth, limb, clothing, or accessory components remain independently selectable when the generated structure supports it.

Recommended separation:

- **Visual nodes:** Drawn geometry, fills, strokes, image regions, masks, and layer order.
- **Hierarchy:** Parent-child relationships and local transforms.
- **Rig graph:** Optional joints, pivots, degrees of freedom, constraints, and bindings between visual nodes and joints.
- **Semantic metadata:** Optional names and roles for UI, accessibility, and animation-tool targeting.
- **Motion data:** Keyframes or higher-level validated actions; do not make generation prose execute as animation.

Character generation must preserve one asset identity for recurring appearances. Scene instances may change pose and location, but persistent changes to the design should be intentional and explainable. A flat generated character image is still usable as image-level artwork, but must not be reported as component-editable or rig-ready.

## 8. Artwork integration and validation

1. Keep generated results in a temporary proposal namespace until acceptance.
2. Validate MIME type and file signature; enforce current limits unless a separately reviewed project-format change replaces them.
3. Sanitize/validate SVG using the existing secure restrictions. Do not loosen these restrictions to accommodate provider output; request a safe representation or reject it with a useful diagnostic.
4. Validate dimensions, finite transforms, colors, points, component count, ID uniqueness, parent references, graph acyclicity, anchors, and supported keyframes.
5. Create project asset records first, then scene instances that reference valid assets. Validate the resulting project with `parseProject`/`createProject` and relevant scene-quality checks before proposing acceptance.
6. On acceptance, persist the accepted asset and its references together. If any persistence step fails, surface the error and avoid a partially applied project.
7. On reload, verify asset references and component IDs resolve. Missing or corrupt assets should produce an explicit repair diagnostic, not a successful-looking placeholder.

The LLM may propose structured content, but only registered operations and validators may mutate project state. Generated geometry must not be used to bypass scene bounds, continuity, animation, or attachment validation.

## 9. Persistence and reusable asset strategy

### Initial compatibility path

Use the existing project asset model for the first implementation where its embedded-data limits are sufficient. Add versioned optional metadata only through a deliberate project-schema change with compatibility tests. Continue supporting existing projects and legacy data.

### Scalable library path

As a later milestone, separate reusable binary blobs from project instances:

- Store immutable asset blobs in a local asset store (such as IndexedDB) keyed by content hash.
- Keep project/story JSON references to asset IDs, hashes, schema versions, and component manifests.
- Deduplicate identical blobs; track references so deleting a scene instance does not delete a still-used asset.
- Export a self-contained project package that includes all referenced blobs and validates them on import.
- Provide explicit missing-asset recovery and migration; do not silently substitute content.
- Keep storage quotas, cleanup, and failure reporting visible. Do not remove the existing embedded format until import/export and migration are proven.

### Continuity and reuse

Use the same `assetId` for a recurring visual design and the same scene-level entity ID for a recurring story entity. A new copy with a different story identity may share the same reusable asset. Asset edits should create a new asset revision or explicit shared-asset update; they must not unexpectedly alter every scene using it.

## 10. Dependencies on existing animation tools

The first artwork integration should reuse existing capabilities wherever possible:

- `add_image_object` for image-level assets.
- `create_assembly` for custom editable primitive compositions.
- `create_template` and asset search for optional reuse.
- Existing character creation and character-action tools for supported rigged characters.
- `define_anchor`, `attach_object`, and relationship validation for attachments.
- Existing keyframe, camera, layer ordering, scene quality, continuity, playback, and save/reload paths for composed stories.

An accepted asset's component IDs and anchors must be addressable by these tools or a separately designed, validated extension. Tool schemas are the capability contract: unsupported operations should be reported, not invented. Adding a general rig evaluator, arbitrary vector component renderer, or new animation property is a separate implementation dependency with its own migration and test plan.

## 11. Canonical Phase 8.7 roadmap

This sequence supersedes the earlier numbering in this section and follows the completed design milestones and the current project direction. The older technical proposals are retained under the matching implementation stages below; they are not separate numbered milestones.

### 8.7.1 - Character and artwork data contract (complete)

- Define stable IDs, component hierarchy, transforms, animation compatibility, and persistence.
- See [PHASE_8_7_1_CHARACTER_ARTWORK_DATA_CONTRACT.md](./PHASE_8_7_1_CHARACTER_ARTWORK_DATA_CONTRACT.md).

### 8.7.2 - Artwork-to-editable-object pipeline design (complete)

- Define format intake, conversion boundaries, validation, asset references, and non-editable raster fallbacks.
- See [PHASE_8_7_2_ARTWORK_TO_EDITABLE_OBJECT_PIPELINE.md](./PHASE_8_7_2_ARTWORK_TO_EDITABLE_OBJECT_PIPELINE.md).

### 8.7.3 - Custom character and object generation workflow design (complete)

- Define generic prompt interpretation, representation choices, validation, preview, and editor integration.
- See [PHASE_8_7_3_CUSTOM_CHARACTER_OBJECT_GENERATION_DESIGN.md](./PHASE_8_7_3_CUSTOM_CHARACTER_OBJECT_GENERATION_DESIGN.md).

### 8.7.4 - Generic editable character component selection and movement (complete)

- Add opt-in selection and local movement of existing character parts without changing default whole-character manipulation.

### 8.7.5 - Complete individual character part editing (complete)

- Add per-part rotation, scale, and supported appearance editing with selection handles.
- Preserve parent-local transforms, keyframes, save/load compatibility, and whole-character editing.
- Do not add a new undo/redo system unless a shared history mechanism is introduced separately.

### 8.7.6 - Editable artwork import and conversion implementation (complete)

- Import PNG, WebP, and SVG through a temporary preview with explicit Apply/Cancel.
- Convert the supported generic SVG subset into editable assemblies while preserving groups, transforms, paint, source references, and stable component IDs.
- Keep raster files and unsupported SVG as single image objects; surface conversion limitations and preserve source artwork.
- Support generic group selection and transformation, including groups named for hair, without anatomy-specific conversion rules.
- Validate project persistence and rendering in the editor and story preview.

### 8.7.7 - Generic custom character and object generation implementation (implemented; live verification pending)

- The **Generate artwork** flow sends only the natural-language prompt to a server-side OpenAI/OpenRouter adapter. Credentials remain server-side.
- The text model returns bounded JSON metadata and SVG. The client runs it through the existing artwork import, SVG security checks/converter, and project validator.
- Supported SVG groups/elements become editable assemblies; unsupported SVG conversion is honestly retained as one image-level asset with a diagnostic.
- Preview is isolated and requires explicit Apply; Cancel does not add an asset or scene object. Applied assets use the existing project asset store and save/reload behavior.
- Mock-provider tests and browser flow verification pass. Live tests with four distinct prompts returned HTTP 429 before any artwork was generated, so model quality and unfamiliar-subject acceptance are not yet established.

### 8.7.8 - SVG quality validation and safe repair preview (complete)

- Analyze imported and generated SVG for dimensions, viewBox, drawable geometry, unsupported elements, empty/invisible/tiny components, off-canvas components, and substantial sibling-bounds overlaps.
- Report editable and image-level component counts honestly; unsupported SVG remains intact as a single image object.
- Offer only deterministic, non-destructive repairs: remove empty/invisible components and add dimensions/viewBox derived from the exact import dimensions. Preserve the original source and require preview plus explicit Apply.
- Keep the quality analyzer local and deterministic; it does not make provider calls or claim perceptual image understanding.

### 8.7.9 - AI-generated raster artwork support (complete; live-provider acceptance pending)

- Add a separate OpenAI Images API adapter for PNG/WebP. SVG continues through the existing structured-text provider adapters; OpenRouter raster generation is not implemented.
- Preserve the existing single-image fallback and explicitly report that raster pixels are not individually editable.
- Validate the requested and returned format, PNG structure/checksums/decompressed scanlines, WebP RIFF/chunk structure and dimensions, a 2 MB per-file limit, an 8192-pixel edge limit, and a 16-megapixel limit. Browser image decoding runs before preview.
- Report dimensions, size, alpha/transparency encoding, and animated-WebP status. Alpha metadata does not claim that pixels are visibly transparent.
- Reuse the existing preview, explicit Apply/Cancel, asset embedding, and save/reload behavior. No project schema change or live provider request was made for implementation verification.

### 8.7.10 - Raster segmentation and editable reconstruction (proposed)

- Explore generic segmentation and reconstruction without character- or object-specific paths.
- Clearly distinguish reconstructed components from source pixels and retain the original artwork.

### 8.7.11 - Recurring asset identity and continuity (proposed)

- Add reusable asset provenance and cross-scene identity workflows without confusing asset identity with scene-instance identity.

### 8.7.12 - Rig-ready character generation (proposed)

- Define and validate a truthful rig-readiness contract beyond simple component editability.

### 8.7.13 - Natural-language asset-generation acceptance (proposed)

- Test unfamiliar subjects, reusable identity, animation, bounds, ordering, quotas, and missing-asset recovery.
- Keep Phase 8.6 acceptance separate; it is the next requested acceptance work.

## 12. Acceptance criteria for a future implementation

- A natural-language request for an unfamiliar subject can produce a truthful proposal without a subject-specific template or code path.
- The proposal reports whether each asset is image-level, component-level, or rig-ready and clearly lists unsupported requirements.
- Component IDs and parent links remain valid and stable across save/reload and recurring scene instances.
- Accepted assets are reusable; instance transforms and animation do not unexpectedly mutate the shared source.
- Preview and cancellation do not modify project data or autosave; explicit acceptance is required for mutation.
- Unsafe, malformed, oversized, unsupported, or structurally invalid provider output is rejected with a surfaced diagnostic.
- Existing project files remain readable, scene and animation validators remain strict, and the complete generated story plays and saves correctly.

## 13. Decisions before expanding generation

1. The first raster adapter uses OpenAI Images API (`OPENAI_API_KEY`, optional `OPENAI_IMAGE_MODEL`, `ARTWORK_RASTER_PROVIDER=openai`); OpenRouter raster output is unsupported. Live provider quotas and availability remain unverified.
2. Should reusable generated assets remain project-local or be shared across projects through a user library?
3. What provenance and prompt-retention policy should apply to generated assets?
4. Which general rig capabilities are required for an initial "rig-ready" label, beyond editable components and existing supported animation tools?

The current vertical slice produces SVG or image-level PNG/WebP and retains project-local asset persistence. It does not claim raster editability, automatic segmentation, or rig readiness.
