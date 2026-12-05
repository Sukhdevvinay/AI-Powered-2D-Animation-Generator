# Phase 8.7.3 - Custom Character and Object Generation Workflow Design

**Status:** Architecture reference. SVG generation is implemented in Phase 8.7.7 and raster generation in 8.7.9; live-provider acceptance remains pending.
**Phase 8.6:** Acceptance resumed after 8.7.9, but the latest courier/robot request was blocked by the OpenRouter free-model daily limit; see the live-provider report.
**Phase 8.7 implementation:** See the canonical progress tracker for completed milestones and current limitations.

This design defines a general workflow for turning natural-language descriptions into reviewable character and object assets that fit the existing editor. It builds on [PHASE_8_7_DESIGN.md](./PHASE_8_7_DESIGN.md), [PHASE_8_7_1_CHARACTER_ARTWORK_DATA_CONTRACT.md](./PHASE_8_7_1_CHARACTER_ARTWORK_DATA_CONTRACT.md), and [PHASE_8_7_2_ARTWORK_TO_EDITABLE_OBJECT_PIPELINE.md](./PHASE_8_7_2_ARTWORK_TO_EDITABLE_OBJECT_PIPELINE.md).

## 1. Scope and design decisions

The workflow must support subjects the application has not seen before. It interprets an open description into visual requirements and chooses among the editor's actual representations. It must not depend on a fixed list of character, prop, vehicle, furniture, building, or environment generators.

This architecture remains a proposal for a broader generic asset-authoring system. The implemented generation boundary currently supports:

- The editor imports PNG, WebP, and SVG through `importArtworkFile` in [src/assetPipeline.js](./src/assetPipeline.js), subject to its safety and size limits. Supported SVG becomes an editable assembly; unsupported SVG and raster files remain image-level assets.
- [server/artworkGenerator.js](./server/artworkGenerator.js) retains the SVG text-generation route and dispatches PNG/WebP requests to a separate OpenAI Images API adapter. The provider receives the user's description and fixed generation instructions; project contents are not included.
- Generated raster output is validated for format, size, dimensions, and transparency-capable encoding, then decoded through the existing import pipeline before the user can review it. The preview accurately presents it as one image object without segmentation.
- `add_image_object` in [src/animationTools.js](./src/animationTools.js) places an asset already present in the project; generation and import happen through the separate editor proposal flow.
- `create_assembly` creates supported rectangle, circle, text, and path components. It is the closest current route for a custom editable object, but only within the assembly schema.
- `add_character` calls the fixed-style `createCharacter` factory in [src/character.js](./src/character.js). It does not accept a generated part graph. The current character part and keyframe limits are defined in the Phase 8.7.1 contract.
- `ProjectAsset.editableParts` is metadata, not a component graph. The existing artwork conversion limitations are defined in Phase 8.7.2.
- Story continuity has its own entity IDs in [src/story.js](./src/story.js). A continuity ID, project object ID, asset ID, and part/component ID are different identities.

### Canonical roadmap alignment

This design is Phase 8.7.3 in the canonical sequence in [PHASE_8_7_DESIGN.md](./PHASE_8_7_DESIGN.md), after the 8.7.1 data contract and 8.7.2 artwork conversion design. The generation workflow was implemented after the 8.7.5 component-editing milestone in 8.7.7; 8.7.8 covers SVG quality validation and safe repair preview; 8.7.9 adds image-level PNG/WebP generation. Earlier roadmap numbering has been superseded by the canonical tracker.

## 2. Principles

1. **Open descriptions, constrained outputs.** Subject names and visual traits are open-ended. Output formats, geometry, limits, and animation capabilities are restricted to validated editor contracts.
2. **Plan before generating.** Produce a typed visual brief and a representation decision before requesting or constructing artwork.
3. **Describe capability, not a binary editability claim.** Report image-level, component-level, or rig-ready output and the specific operations each supports.
4. **Prefer reusable construction where it meets the request.** Compose editable primitives when their appearance is adequate; use source artwork when fidelity needs exceed available geometry.
5. **Keep the original.** Preserve validated source artwork alongside any derived graph when feasible. Unsupported conversion must not silently discard or approximate essential content.
6. **Keep generation isolated.** Provider output and generated manifests are untrusted proposal data, never direct project mutations.
7. **Use explicit Apply.** Preview and cancellation do not change project state, autosave, or existing assets.
8. **Separate identities.** Reusable design, scene instance, story entity, and component have separate IDs and lifetimes.
9. **Reuse existing validators.** No generated output may bypass `parseProject`, scene-quality checks, continuity checks, keyframe validation, or asset-safety checks.
10. **Treat templates as optional examples.** Search may find reusable assets or templates, but a template match is not a requirement or substitute for interpreting a novel description.

## 3. Proposed architecture

```mermaid
flowchart TD
    U[Natural-language description] --> I[Prompt interpreter]
    I --> B[Typed visual brief]
    B --> C{Clarification needed?}
    C -- Yes --> Q[Ask focused question]
    Q --> B
    C -- No --> L[Optional reuse search]
    L --> P[Representation planner]
    P -->|Existing asset| R[Candidate reuse]
    P -->|Editable geometry fits| G[Primitive or structured component authoring]
    P -->|Fidelity dominates| A[Artwork generation adapter]
    P -->|Rig requested and supportable| H[Character component proposal]
    A --> V[Phase 8.7.2 intake and conversion]
    G --> V
    H --> V
    R --> N[Normalize candidate and assign provisional identities]
    V --> N
    N --> X[Validate in isolated project copy]
    X --> D[Preview: source, structure, capabilities, warnings]
    D -->|Cancel| Z[Discard temporary candidate]
    D -->|Explicit Apply| T[Atomic project transaction]
    T --> S[Existing project, story, animation, and save/load paths]
```

### Component responsibilities

- **Prompt interpreter:** Extract requested entities, visual attributes, relationships, style, output needs, and requested motion capabilities. Keep the original user wording available for comparison with the normalized brief.
- **Visual planner:** Decide whether to reuse, construct, or request artwork. It selects by representation needs and supported capabilities, not a hardcoded subject-to-generator table.
- **Optional reuse search:** Search the current project and any approved reusable library by free-form metadata and content features. Treat search results as suggestions requiring identity and appearance confirmation.
- **Generation adapter:** Isolate provider-specific APIs and response formats behind a job interface. Keep credentials server-side. A provider response is only raw candidate input; HTTP success does not establish valid or usable artwork.
- **Artwork converter:** Send source files and structured manifests through the Phase 8.7.2 validation and conversion boundary. Do not have a model write project JSON or invoke mutating editor tools directly.
- **Candidate validator:** Map supported results into current project types, run project and scene checks, and produce structured diagnostics. Reject unsupported fields rather than dropping them.
- **Proposal and transaction layer:** Display the exact candidate, then commit accepted assets and scene instances together. Cancellation or failure leaves the baseline unchanged.

## 4. Prompt interpretation

The prompt interpreter should transform natural language into a constrained visual specification without reducing unfamiliar concepts to known categories.

### Fields to understand

- **Entities:** Open-ended descriptions of the requested character, object, prop, or coherent environment element.
- **Appearance:** Explicit traits such as silhouette, relative proportions, colors, surface cues, facial expression, materials, and style. Keep adjectives and relationships when they cannot be mapped confidently.
- **Structure hints:** User-requested components or separability, such as "the wheels should rotate" or "make the eyes independently editable." These are requirements to evaluate, not a promise that generation can satisfy them.
- **Motion intent:** Requested movement and the minimum capabilities it requires, such as object-level translation or articulated parts. Do not infer rig support from words like "character" or "robot."
- **Composition and context:** Requested view, pose, scale, background transparency, and intended scene placement where specified.
- **Constraints:** Required properties, user-provided references, preferred representation, and exclusions. Separate must-haves from preferences.
- **Uncertainty:** Missing or conflicting details that could materially change identity, silhouette, or editability.

Ask a focused clarification only when the ambiguity affects a required outcome and cannot be safely surfaced as a candidate choice. Otherwise preserve it as an explicit assumption in the proposal for user review. Never invent an important characteristic and present it as user-specified.

### Proposed visual brief

This is a versioned planning structure, not a current saved-project type:

```json
{
  "format": "animator-visual-brief",
  "version": 1,
  "requestId": "request_01",
  "sourcePrompt": "Create a small blue robot with two arms and expressive eyes.",
  "entities": [
    {
      "key": "entity_01",
      "intent": "character",
      "description": "A small blue robot with two arms and expressive eyes.",
      "appearanceRequirements": [
        "small relative scale",
        "blue primary color",
        "two visible arms",
        "expressive eyes"
      ],
      "componentRequirements": [
        {
          "description": "left arm",
          "independentlyEditable": true,
          "motionIntent": "arm gesture"
        },
        {
          "description": "right arm",
          "independentlyEditable": true,
          "motionIntent": "arm gesture"
        },
        {
          "description": "eyes",
          "independentlyEditable": true,
          "motionIntent": "expression"
        }
      ],
      "style": "unspecified",
      "view": "unspecified",
      "requiredCapabilities": ["component-editing"],
      "preferredCapabilities": ["articulated-motion"],
      "assumptions": [],
      "unresolvedQuestions": []
    }
  ]
}
```

The `intent` field guides editor integration; it must not constrain the entity's shape vocabulary. Component descriptions and semantic labels are hints. Actual components must be explicitly present in a validated candidate graph.

## 5. Representation selection

Select the least complex representation that satisfies the visual and editing requirements. Do not promise a capability simply because a provider or conversion step was requested to produce it.

| Candidate representation | Choose when | What it can truthfully provide | Important limits |
|---|---|---|---|
| Existing asset | A matching reusable asset exists and is confirmed to depict the requested logical design. | Reuse with a new scene instance or an intentionally reused identity. | Similar names or tags do not establish identity. Reuse must not silently substitute another character or design. |
| Primitive assembly | Supported editor shapes can meet the requested silhouette and editability needs. | Editable assembly components using current rectangle, circle, text, and path rules. | Does not automatically become a character rig. Complex shapes may be poor approximations; do not force a primitive fit. |
| Structured vector/component artwork | The source can be expressed in a safe, supported component manifest and component editing is required. | Only components successfully mapped through the Phase 8.7.2 conversion rules. | SVG alone is not proof of editability; unsupported styling and geometry require fallback or surfaced loss. |
| Raster image artwork | Visual fidelity or detail matters more than independent part editing, or a component structure cannot be validated. | Image-level transform and supported object animation. | No internal pixel editing, articulated joints, or direct component keyframes. Segmentation is optional and cannot restore occluded pixels. |
| Current character parts | The required character can be represented with the current character part schema and its hierarchy/pivots support the requested motion. | Supported editable character parts and generic numeric keyframes; compatible built-in actions only where their mappings fit. | Current parts are limited to ellipse, rounded rectangle, and line. Arbitrary SVG paths, image regions, joints, and advanced rigging are not supported. |

### Decision rules

1. Determine required editability and motion first. If the user requires independently moving components, image-level output alone does not satisfy the request.
2. Estimate whether current primitives can preserve the requested silhouette and key details. If not, do not produce a misleading editable approximation.
3. Request structured source and a component manifest when component editing is required and the generation route can provide them. Treat each output as untrusted.
4. Use raster output when it is the best supported visual result, but mark it image-level and explain any unmet component requirements.
5. When no candidate satisfies a must-have, report the unmet requirement and offer concrete alternatives: image-level output, a reduced editable approximation clearly labeled as such, or a revised prompt.
6. Hybrid raster-plus-vector output is not one editable object under the current engine. It may be represented as separate scene objects only when the user accepts the separation; otherwise it requires a future image-backed component/container schema.

## 6. Prompt-to-asset workflow

1. **Start a generation proposal.** Capture the prompt, selected intent, requested capabilities, destination, and optional existing story entity. Assign a temporary request ID, not permanent project IDs.
2. **Interpret and show the visual brief.** Summarize key traits, component requirements, assumptions, and unresolved questions. Allow the user to refine the brief before expensive generation.
3. **Search optionally for reuse.** Search existing project assets and registered templates, using [src/assetSearch.js](./src/assetSearch.js) and [src/objectTemplates.js](./src/objectTemplates.js) where appropriate. Search must not turn a novel request into a mandatory template choice.
4. **Plan the output representation.** Choose existing asset, editable primitive composition, structured vector/character graph, or image-level artwork. State which requirements the selected output can meet.
5. **Generate or construct a candidate.** Use a provider-independent job interface for external generation. For deterministic geometry, construct a structured candidate using supported shape definitions. Do not execute arbitrary model-authored code.
6. **Preserve source and manifest.** Keep raw output in temporary storage and validate its declared format, bytes, dimensions, and manifest. A manifest is a proposal, not trusted project data.
7. **Convert through Phase 8.7.2.** Apply its supported-format intake, element/geometry mapping, hierarchy checks, stable ID assignment, diagnostics, and fallback rules. The generation workflow must not duplicate or bypass those checks.
8. **Build an isolated candidate project.** Map accepted representations to current project records, calculate scene placement, and validate with `createProject`/`parseProject`, geometry checks, and relevant story continuity checks.
9. **Present a review proposal.** Show source art and stage-scale preview, representation level, component tree, identity mapping, expected editable/motion capabilities, quota cost, provenance allowed by policy, and all losses or unsupported requirements.
10. **Apply explicitly or cancel.** On Apply, persist the accepted asset and its scene instance atomically from the user's perspective. On cancel, discard temporary data and preserve the original project and autosave.
11. **Animate through supported paths.** Use existing object/assembly/character keyframes and tools only where their target types and mappings fit. Run timeline/scene validation before save or playback.
12. **Save and reload.** Verify that the exact source, component graph, asset reference, IDs, and scene instance survive the existing project/story persistence path.

## 7. Proposed request, candidate, and identity contracts

These are conceptual proposal-time shapes. They must be versioned and validated before any future implementation uses them. They are not fields to add to project JSON without a separate schema and migration design.

### Generation request

```json
{
  "format": "animator-artwork-request",
  "version": 1,
  "requestId": "request_01",
  "prompt": "Open natural-language description",
  "intent": "character",
  "requiredCapabilities": ["component-editing"],
  "preferredRepresentations": ["structured-vector", "raster"],
  "destination": {
    "mode": "current-scene",
    "sceneId": "scene_01"
  },
  "identity": {
    "reuseEntityId": null,
    "reuseAssetId": null
  }
}
```

The request describes user intent, not permission to commit data. Required and preferred capabilities must use a controlled capability vocabulary, while descriptions and semantic labels remain open-ended. A provider-specific request format must not leak into the editor's project schema.

### Candidate result

```json
{
  "format": "animator-artwork-candidate",
  "version": 1,
  "requestId": "request_01",
  "revision": 1,
  "entityKey": "entity_01",
  "representation": "structured-vector",
  "source": {
    "mimeType": "image/svg+xml",
    "width": 512,
    "height": 512,
    "temporaryRef": "candidate-source-reference"
  },
  "manifest": {
    "format": "animator-artwork-conversion",
    "version": 1,
    "nodes": []
  },
  "capabilities": {
    "imageTransform": true,
    "componentEditing": true,
    "articulatedMotion": false
  },
  "diagnostics": []
}
```

The temporary source reference is not a durable asset ID. The manifest must follow the Phase 8.7.2 normalized-artwork rules. `capabilities` must be derived from validated structure and actual engine support, not copied from provider claims.

### Identity model

| Identity | Meaning | Lifetime and rule |
|---|---|---|
| `requestId` | One generation or regeneration transaction. | Temporary; never used as a saved story or project identity. |
| `candidateId` / revision | One previewable result for a request. | Temporary; each regenerated result is distinct until accepted. |
| `assetId` | Reusable source/design record in a project asset collection. | Persistent if accepted. Different source revisions receive explicit asset revisions or IDs; do not silently mutate shared artwork. |
| Project object `id` | A particular scene instance, such as an image, assembly, or character object. | Unique with all objects/assets/components in the containing project. |
| Story continuity entity `id` | The logical character or object that persists across scene appearances. | Stable across appearances when it is the same entity. Keep separate from source asset identity. |
| Component/part `id` | A selectable component of an assembly or character instance. | Unique in its project and stable across equivalent appearances. For current character parts, follow the Phase 8.7.1 `${characterId}_${stablePartKey}` convention. |

Names, descriptions, visual similarity, and content hashes do not replace identity decisions. Reuse an existing continuity ID only when the user confirms the candidate is the same logical entity or the validated story plan establishes that identity. A redesign is a new asset revision or explicit continuity change, not an accidental replacement.

Each story scene currently embeds a separate project, and `normalizeScene` in [src/story.js](./src/story.js) validates it with `parseProject`. An identical `assetId` in two scene projects does not create a story-level shared asset library. Initial implementation must either persist the required asset in each project or design a separately versioned story-level asset store; it must not imply global sharing where none exists.

## 8. Editor integration and user transaction

### Current integration boundary

- For image-level artwork, validate and add the asset to `project.assets`, then create an `image` object referencing its `assetId`. The current editor has separate import and Add-to-stage actions.
- For editable objects, map the candidate to a supported `assembly` and its `components[]`, then validate it as project data. Existing `create_assembly` is a primitive assembly tool, not an artwork generator.
- For custom characters, map only to the Phase 8.7.1 character schema. Existing `add_character` invokes the fixed `createCharacter` factory, so arbitrary validated character parts require a new explicit constructor/integration boundary. Do not overload the current tool silently.
- A generation-result proposal cannot call current mutation tools before user acceptance. Provider completion, file decoding, or successful conversion is not Apply.

### Transaction states

```text
idle
  -> interpreting
  -> generating_or_constructing
  -> validating
  -> preview_ready
       -> cancelled -> discard temporary data; baseline unchanged
       -> applied   -> persist asset + scene object + continuity update as one user transaction
       -> failed    -> show diagnostic; baseline unchanged
```

Apply must verify the project/story has not changed incompatibly since the proposal was built. If the selected scene, asset list, or continuity state changed, revalidate against the current baseline or require a fresh proposal. If persistence fails partway, restore the baseline and surface the error; never report success with only an asset or only an instance applied.

Preview should include:

- Final-size stage preview and a source-artwork view.
- Component hierarchy and selectable-component count where applicable.
- Actual representation and capabilities, including unfulfilled must-haves.
- Scene placement and transformed bounds.
- Stable-ID mapping for an existing recurring entity.
- Estimated bytes/assets and any conversion losses.
- Regeneration/refinement controls that create a new candidate revision without changing the baseline.

## 9. Validation and failure handling

### Validate the request

- Enforce prompt and request size limits, approved provider/settings, and supported capability names.
- Preserve user requirements; distinguish required capability from preferred appearance or format.
- Reject malformed request envelopes with an actionable message before provider work begins.

### Validate generation results

- Treat text, structured JSON, image bytes, manifests, provider diagnostics, and metadata as untrusted.
- Check the declared MIME type against file signature, byte limits, decodability, dimensions, safe SVG rules, and project quotas using the Phase 8.7.2 pipeline.
- Validate schema version, node kinds, component counts, finite transforms, colors, path limits, parent existence, acyclic hierarchy, unique IDs, anchors, and supported keyframes.
- Never trust provider-supplied project IDs, unsupported `capabilities`, semantic labels, rig claims, or provenance as evidence that validation passed.
- Parse the full candidate project with current validators and run relevant scene bounds, timeline, attachment, and story-continuity checks.
- Ensure that existing versions and their save/load behavior remain unchanged. Persistent new metadata requires explicit schema support and a migration plan.

### Failure and regeneration

- Separate provider failure, timeout/cancellation, unsupported format, conversion loss, invalid geometry, quota failure, project conflict, and persistence failure in diagnostics.
- Retry only when a transient error or bounded correction is appropriate. Do not loop indefinitely or hide failed candidates behind a success-shaped fallback.
- Offer a lower-editability representation only as a clearly labeled alternative. If it violates a must-have, require the user to revise or explicitly relax that requirement.
- Regeneration creates a new revision. Preserve the previous candidate for comparison until the user chooses one; do not overwrite an accepted shared asset unexpectedly.
- Cancellation discards the candidate even if an external provider cannot stop its already-running job. A late response must not apply automatically.

## 10. Examples

### A. Small blue robot with expressive eyes

1. Interpret the requested appearance and independently editable arms/eyes as requirements.
2. Check if a reusable asset truly represents the intended robot; otherwise plan a new candidate.
3. If current character shapes and pivots can provide the requested pose/motion, produce a supported component graph. Otherwise report that a raster result can show the robot but cannot provide independently animated arms or eyes.
4. Validate the candidate through the Phase 8.7.2 pipeline. Do not accept a flat image as a rig.
5. Preview its colors, part tree, actual motion support, and stage bounds. Apply to the scene only after confirmation.

This is an illustrative prompt, not a robot-specific generator or template.

### B. Unfamiliar object with a moving part

For an object described in unfamiliar terms, extract its visible shape, part relationship, and requested motion. If supported primitive or vector components can represent it, construct that graph without needing a category-specific generator. If a detailed image is needed but the moving part cannot be separated and validated, state that conflict and offer image-level art or a simpler explicitly labeled editable approximation.

### C. Detailed painterly character

Prefer raster artwork when the visual requirement is painterly detail that current primitives cannot reproduce. The proposal reports image-level editability. If the user requires a rig, request an alternate structured output or report the unsupported requirement; do not call the raster image animation-ready at the component level.

## 11. Limitations and unresolved product decisions

- Current project assets are embedded in scene projects with 2 MB per-file, 100-assets-per-project, and 8 MB aggregate artwork limits. Provider output must fit these limits unless a separately reviewed storage/schema change is implemented.
- Current import accepts PNG, WebP, and SVG only. Other formats require explicit decoder, safety, renderer, persistence, and test support.
- Current character parts do not support arbitrary paths or image-backed regions. Current assemblies and characters have different component schemas and rendering semantics.
- The current character action presets rely on expected component mappings. A generated character may support generic numeric keyframes without automatically supporting walking, waving, facial expressions, inverse kinematics, deformation, or arbitrary joints.
- Current `editableParts` does not persist graph metadata; future lineage, provenance, or component manifests need explicit versioned schema support.
- Scene-level continuity tracks logical entities, not shared binary assets. A cross-scene asset library requires a separate storage and migration decision.
- Generation may be inconsistent, incomplete, or visually poor even when its output is structurally valid. User preview and explicit acceptance remain necessary.
- Remaining product decisions include prompt/artwork retention and provenance policy, reusable asset storage scope, acceptable image-level fallback, and the minimum evidence required for a "rig-ready" label. The current raster adapter uses OpenAI Images API; live availability and quota behavior remain unverified.

## 12. Likely implementation dependencies

No source files were changed for this design. Likely implementation touchpoints include:

| File | Current responsibility | Future dependency |
|---|---|---|
| [src/App.jsx](./src/App.jsx) | Artwork import/Add-to-stage, editor selection, scene state, proposal UI, autosave/save/load. | Generation panel, candidate preview, cancellation and explicit Apply transaction, integration with the selected scene. |
| [src/assetPipeline.js](./src/assetPipeline.js) | PNG/WebP/SVG import validation and SVG safety. | Reuse current intake for generated files; add formats only with a reviewed validation/render/persistence path. |
| [src/project.js](./src/project.js) | Project object/asset normalization, ID uniqueness, assembly/character validation, `createProject` and `parseProject`. | Validate accepted output; add versioned fields/migration only if the chosen data contract requires them. |
| [src/character.js](./src/character.js) | Current fixed-style `createCharacter` factory. | Preserve legacy factory behavior; add a separate validated generic-character constructor if arbitrary supported parts are accepted. |
| [src/animationTools.js](./src/animationTools.js) | Registered operation schemas and execution for `add_image_object`, `create_assembly`, `add_character`, and animation. | Extend only with explicit validated operations; current `add_character` is not a generic manifest importer. |
| [src/story.js](./src/story.js) | Story scene projects, continuity entity IDs, parsing, and validation. | Map accepted recurring entities to stable IDs; decide how shared assets work across per-scene projects. |
| [src/assetSearch.js](./src/assetSearch.js), [src/objectTemplates.js](./src/objectTemplates.js) | Optional template/artwork metadata search and registered editable assemblies. | Use for optional reuse suggestions, never as the only route for unknown subjects. |
| [src/sceneQuality.js](./src/sceneQuality.js) | Existing geometry, bounds, and timeline diagnostics. | Reuse for candidate placement; add checks only when a supported new representation requires them. |
| [src/storyGeneration.js](./src/storyGeneration.js), [src/aiGeneration.js](./src/aiGeneration.js) | Story-proposal validation and execution of registered animation plans. | Keep scene/story planning distinct from artwork generation; do not overload the animation-plan operation schema with arbitrary asset payloads. |
| [server/aiPlanner.js](./server/aiPlanner.js) | Provider-backed scene/transition planning and diagnostics. | Keep scene/story planning distinct from artwork generation and avoid changing story-planning semantics. |
| [server/artworkGenerator.js](./server/artworkGenerator.js) | SVG generation and PNG/WebP coordinator with server-side provider adapters. | Add providers only through capability-specific adapters; preserve server-side credentials and bounded validation. |
| Project, asset, story, editor, and server tests | Current deterministic validation and workflows. | Add fixture-based generation-result, malformed-output, quota, preview/cancel/apply, continuity, persistence, and failure tests before any live acceptance. |

## 13. Original proposal-time implementation roadmap (superseded)

The following checklist records the proposal-time implementation sequence only. It is superseded by the canonical milestone statuses in [PHASE_8_7_PROGRESS.md](./PHASE_8_7_PROGRESS.md); do not treat completed steps here as unstarted or use this checklist to renumber the phase.

1. **Confirm implementation prerequisites:** Follow the canonical sequence in [PHASE_8_7_DESIGN.md](./PHASE_8_7_DESIGN.md): complete individual component editing before artwork conversion and generation implementation. Keep Phase 8.6 acceptance separate and deferred unless explicitly requested.
2. **Build provider-independent visual briefs:** Define typed request/result/diagnostic contracts, add deterministic fixture tests, and show/refine the interpreted brief without making provider calls in unit tests.
3. **Add an isolated generation job boundary:** Implement progress, cancellation, timeout, provider diagnostics, and server-side credentials. Generation must return temporary bytes/manifests, never mutate projects.
4. **Integrate representation planning and conversion:** Reuse the Phase 8.7.2 conversion pipeline; deliver truthful image-level, structured-vector, and supported primitive/character candidates with explicit fallback.
5. **Add proposal and transaction UX:** Implement source/component preview, capability disclosures, quota estimates, explicit Apply/Cancel, stale-baseline detection, and atomic project/autosave handling.
6. **Support generic character authoring only where validated:** Add any needed component constructor, hierarchy selection, or action binding with schema, renderer, inspector, and migration tests. Do not imply support for rigs beyond those tested.
7. **Verify save, reload, and cross-scene identity:** Test reusable assets, stable entity/component IDs, story continuity, animation, import/export, missing assets, and project limits. Plan live provider acceptance separately from the design milestone.

## 14. Design acceptance checklist

- [x] Natural-language-to-visual-brief workflow defined without subject-specific generators.
- [x] Representation choices and truthful editability levels distinguished.
- [x] Conceptual request, candidate, and identity contracts documented.
- [x] Phase 8.7.1 character contract and Phase 8.7.2 conversion pipeline integrated.
- [x] Validation, failure, regeneration, preview, Apply, and cancellation behavior defined.
- [x] Current engine boundaries and likely implementation touchpoints identified.
- [x] Examples cover editable, unfamiliar, and image-level cases without introducing fixed templates.
- [x] Phase 8.6 acceptance remains separate; its latest requested status is tracked in [PHASE_8_7_PROGRESS.md](./PHASE_8_7_PROGRESS.md).

At the time this architecture proposal was written, no provider request, saved-project modification, source implementation, automated test run, or production build was performed. Subsequent implementation and verification are recorded in [PHASE_8_7_PROGRESS.md](./PHASE_8_7_PROGRESS.md).
