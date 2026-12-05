<img width="1917" height="925" alt="image" src="https://github.com/user-attachments/assets/3f156085-ebfd-459b-ada8-841b8a5cb96e" />
<img width="1917" height="1018" alt="Screenshot 2026-12-05 132940" src="https://github.com/user-attachments/assets/478a5f90-a90e-4f43-973c-8c929905d86f" />
<img width="1852" height="910" alt="Screenshot 2026-12-02 151059" src="https://github.com/user-attachments/assets/ff73c47b-d723-4ea7-850e-72678bfd0f68" />
<img width="1852" height="841" alt="Screenshot 2026-12-02 151145" src="https://github.com/user-attachments/assets/2426cf6e-5078-4d30-9ae2-5234a1bbf458" />
<img width="1852" height="843" alt="Screenshot 2026-12-02 151122" src="https://github.com/user-attachments/assets/07003497-fcb0-4022-b8d7-88e5279e9b6e" />
<img width="352" height="915" alt="Screenshot 2026-11-30 121735" src="https://github.com/user-attachments/assets/48230232-d907-460e-9219-265de5c5e242" />


# Animator

React, Vite, and Konva 2D animation editor with a server-side AI animation planner.

## Run locally

Use Node.js 18 or newer, then install dependencies and start Vite:

```sh
npm install
npm run dev
```

AI planning supports OpenAI and OpenRouter. Configure a provider key in a
project-root `.env` file; it is loaded by the server only and is never placed
in frontend variables or sent to the browser. Copy `.env.example` to `.env`,
then add your key and provider:

PowerShell:

```powershell
Copy-Item .env.example .env
# Open .env in your editor and set OPENROUTER_API_KEY to your key.
npm run dev
```

POSIX shell:

```sh
cp .env.example .env
# Open .env in your editor and set OPENROUTER_API_KEY to your key.
npm run dev
```

The `.env` file is ignored by Git. Never commit it or paste the key into chat.
Restart the server after changing `.env`.

OpenRouter uses `https://openrouter.ai/api/v1/chat/completions` and defaults to
`nvidia/nemotron-3.5-super-vl:free`, whose listed endpoint supports
`response_format` and `structured_outputs`. Requests require a matching endpoint;
choose another model with structured-output support before setting
`OPENROUTER_MODEL`. If
`LLM_PROVIDER` is omitted, the server selects OpenRouter when
`OPENROUTER_API_KEY` is present; otherwise it uses OpenAI. For direct OpenAI
use, set `LLM_PROVIDER=openai` and `OPENAI_API_KEY`; its default model is
`gpt-4o-mini`, configurable with `OPENAI_MODEL`. Without a key, the editor
remains usable and the AI panel reports which provider key is missing.
OpenRouter story-generation requests include a JSON Schema response format for
the outline shape; server-side validation still checks field paths, tool
arguments, continuity, and scene limits before returning a proposal.
For the current live-generation diagnostic, the planner has no server-imposed
generation deadline. Provider response bodies are read completely before
parsing; client disconnects are still logged and cancelled separately, and
neither an incomplete response nor an invalid proposal can be applied.
If AI generation reports `Failed to fetch`, the editor cannot reach its local
planning endpoint. Start or restart `npm run dev`, open the local URL printed
by Vite (normally `http://localhost:5173/`), and refresh the page. A missing
API key is a separate server response; set the provider's key in the same
terminal before starting the development server.
If the planner reports HTTP 401 or 403, the provider rejected the key. Revoke
any key shared in chat, create a replacement in the provider dashboard, set
the matching environment variable, and restart Vite. Do not paste keys into
chat or commit them to the project.
If the planner reports HTTP 402, check the provider account's credits, billing
status, and access to the configured model.

For a production build, run `npm run build`, then `npm start`. The Node server
serves `dist/` and the same protected `/api/generate-plan` endpoint. Set
`PORT` to change its default port of 4173.

## Scene construction and AI boundaries

The model only proposes a reviewable JSON plan using the existing validated
animation tools. The browser validates the entire plan against a temporary
project copy, and applies it to editor state only after explicit approval and
successful validation of every operation. If provider output fails tool
validation, the server makes at most two bounded correction requests using the
validation error and still returns a plan only after all operations validate.
Failed or exhausted attempts leave the project unchanged.

Scene primitives are rectangles, circles, and text. Editable assemblies can
also contain smoothed vector paths with editable local points, curve tension,
rounded joins, fill/stroke styling, measured bounds, parent-child relationships,
and component keyframes. Registered starter templates include the editable park
sky/meadow and city-skyline backdrop, layered trees, clouds, flowers and wildflower clusters, organic shrubs and rocks, curved and
legacy park paths, detailed lamps, fence segments, houses, benches, tables,
chairs, and a primitive bicycle silhouette. Environment and prop parts remain
individually editable after placement, including the park sky/meadow backdrop
and its parented skyline windows. Developers can extend
these templates using
`registerObjectTemplate` in `src/objectTemplates.js`; the planner discovers the
registered template IDs when it builds its capability prompt.

Available construction tools include `add_object`, `create_assembly`,
`create_template`, `group_objects`, `ungroup_assembly`,
`set_component_property`, `set_component_parent`, `duplicate_object`,
`delete_object`, and `reorder_layer`. Relationship tools include
`define_anchor`, `inspect_anchors`, `attach_object`, `detach_object`, and
`validate_relationships`. Reusable standing, sitting, walking, waving, and
riding poses are written as editable character-part keyframes using
`apply_character_pose`; they are keyframed joint postures, not specialized
physics or pedal coupling. Additional joint-rotation presets can be registered
with `registerCharacterPose` in `src/characterActions.js`. Root and component
transforms use the same keyframe evaluator; assembly components rotate around their local origins, and
parented components retain their relative transforms. The bicycle template has
editable spokes, a seat anchor, and pedals parented to a rotatable crank.
Attached objects inherit the parent's animated transform and can be animated
relative to the named anchor. An object with existing root transform
keyframes must have those keys removed or baked before it can be attached.
Deleting a parent with attached children is rejected until they are detached.
The starter character keeps its animated joint IDs while adding editable
decorative face, hand, clothing, and shoe parts; decorative parts are marked
`role: "detail"` so scene-quality analysis does not count them as rig joints.
Its articulated arms and legs use overlapping elliptical forms for softer
joint transitions, with separately editable palms and fingers.
Facial expressions reuse the existing eyebrow, eye, pupil, and mouth part IDs.
The character inspector and AI tools `apply_character_expression` and
`apply_character_emotion_sequence` can keyframe neutral, happy, sad, angry,
surprised, scared, and confused expressions with intensity and easing. Emotion
sequences support timed holds and optional synchronization with matching body
poses, including head and arm refinements. Face and body changes are validated
atomically, remain editable in the timeline, and persist with the project.
Two-character handshakes, hand-holding, and hugs can be keyed from the character
inspector or with `apply_character_interaction`. Paired tracks animate an
approach, a shared contact interval, and a release. Optional shared X/Y travel
moves both characters by the same vector while the hand contact is held.
Handshakes touch at the palm edges; hand-holding additionally curls fingers.
Interactions require unrotated, unit-scale characters with reachable positions.
Each upper arm can be rendered behind all foreground scene objects, in the
character's normal layer, or in front of all scene objects. Physical hand
constraints are not maintained outside the generated paired interaction.
The plan executor adds direct `dependsOn` edges when an operation references an
object or component created by an earlier step. Resources must still be created
before use, and missing references fail validation. All steps run against a
working copy and only the complete result can be applied. Plans are limited to
50 operations and prompts to 4,000 characters.

Templates are reusable vector assets with categories, search tags, normalized
origins, measured local bounds, named anchors, and editable part hierarchies.
They are instantiated as normal assemblies, so their parts remain selectable,
animatable, and project-local after placement. Templates are not specialized
geometry or rigging. Wheel and crank rotations can be keyed, and the crank carries its
pedals, but wheel rotation is not automatically coupled to travel and a
character's legs are not automatically coupled to the pedals. Detaching an
object with root transform keyframes is rejected until those keys are removed
or baked. Ungrouping currently accepts only unanimated assemblies with zero
root rotation, unit root scale, and unanimated, unparented components.
For AI planning, the scene description is matched against template labels,
categories, and tags, as well as metadata for imported artwork already in the
project. The planner receives ranked matches and compact template metadata,
including bounds, anchors, component IDs, and parent-child relationships, then
selects supported assets and plans their editable placement.
When no suitable asset exists, it must disclose a faithful custom primitive
assembly or report the unsupported item instead of silently substituting an
unrelated asset. AI does not synthesize artwork or import files.
The riding posture is illustrative, not a specialized bicycle rig, and leg
motion is not coupled to pedals. Camera animation is not implemented. The
planner reports these limitations when requested rather than implying they are
supported.
Unsupported requests must be reported rather than described as completed.

The read-only `analyze_scene_quality` tool checks evaluated geometry at a chosen
frame or across keyframes and intermediate timeline samples. It reports
out-of-stage objects, disconnected character/assembly components, substantial
overlap candidates, abrupt transform changes, and violations of explicit
pairwise `layerConstraints`. The optional `depthRole` values
(`background`, `midground`, `foreground`) are contextual metadata and do not
impose a universal stacking order. Actual stacking follows the scene object
order and can be changed with `reorder_layer`; constraints are checked only
when explicitly declared. Overlap thresholds are configurable; containment is
ignored to avoid treating a background that encloses another object as an
overlap error. These are geometry heuristics, not semantic judgments: overlap
may be intentional. The AI plan review shows warnings and previews generated
or repaired projects on the stage without modifying editor state. A separate
repair request may propose at most one validated repair plan; it runs on a
project copy and can be applied only after review. Repairs may adjust existing
object or component properties and layer order, but cannot create or delete
scene objects. The analyzer remains read-only and repair failures leave the
original untouched.

Character part positions are joint-local, with optional shape offsets
positioning rendered geometry away from each joint pivot. These offsets persist,
and older projects without them remain valid.

Generated story proposals now verify character continuity and timeline intent.
A scene can declare a recurring entity only when the scene animation plan creates
that exact stable ID. When a plan explicitly invokes a character movement, pose,
gesture, expression, or interaction, proposal validation requires corresponding
editable root or rig keyframes. Static characters remain valid; no special
park-specific rules are added. The proposal review reports per-scene character
keyframe counts so walking, waving, and interaction tracks can be inspected
before Apply.

## Artwork assets

Import transparent PNG, WebP, or SVG files from **Import artwork**, then choose
an item in the artwork library and select **Add to stage**. Imported assets
carry media kind, category, tags, source dimensions, a normalized origin, and
editable-part metadata. The origin is adjustable on each placed image in the
properties panel. New artwork is placed by its origin; legacy projects without
origin metadata retain their previous top-left positioning. Each placed image
is an independent scene object that can be selected, moved, resized, rotated,
layered, animated, and replaced with another imported asset. PNG and WebP keep
their transparent pixels. Static SVG remains a single artwork layer; use
registered vector templates when individual editable parts are required. The
image bytes are embedded in the project file, so saved projects do not depend
on external file paths. Older project files without an `assets` collection
load with an empty artwork library.

Each source file is limited to 2 MB, a project can contain up to 100 assets, and
the combined embedded source data is limited to 8 MB. Project files up to 15 MB
can be loaded; browser local-storage quotas may be lower, in which case the
editor reports the autosave failure while keeping project download available.
SVG imports allow static vector artwork and local fragment references only;
scripts, event handlers, external resources, animation elements, embedded media,
and other active content are rejected.

The AI planner receives each imported asset's ID, name, kind, category, tags,
dimensions, origin, and editable-part metadata, not its image data. It may use
`add_image_object` to place only an existing library asset; it cannot import files, synthesize artwork, or invent asset IDs.
