// Builds provider prompts from the editor's supported tools and project assets,
// validates proposed scene or repair plans, and exposes the planning API.
import { ANIMATION_TOOL_SCHEMAS } from '../src/animationTools.js';
import {
  createProject,
  parseProject,
} from '../src/project.js';
import { createDefaultCamera } from '../src/camera.js';
import {
  executeAnimationPlan,
  validateAnimationPlanShape,
} from '../src/aiGeneration.js';
import { searchAssetMetadata } from '../src/assetSearch.js';
import {
  getObjectTemplateRegistry,
  searchObjectTemplates,
} from '../src/objectTemplates.js';
import { PROJECT_HEIGHT, PROJECT_WIDTH } from '../src/project.js';
import {
  CHARACTER_POSES,
  CHARACTER_GESTURES,
  CHARACTER_EXPRESSIONS,
  MOTION_TRANSITION_STATES,
} from '../src/characterActions.js';
import {
  analyzeCharacterTimeline,
  analyzeSceneQuality,
  analyzeSceneTimelineQuality,
} from '../src/sceneQuality.js';
import { selectAnimationToolSchemas } from './toolSelection.js';
import {
  analyzeStoryContinuity,
  createStory,
  createStoryContinuityContext,
  normalizeStoryContinuityContext,
  validateStoryContinuityProposal,
} from '../src/story.js';
import {
  normalizeStoryTransitionContext,
  validateStoryTransitionPlan,
} from '../src/storyTransitions.js';
import {
  normalizeStoryGenerationOutline,
  STORY_GENERATION_PROPOSAL_TYPE,
  validateStoryGenerationProposal,
} from '../src/storyGeneration.js';

const MAX_PROMPT_LENGTH = 4000;
const MAX_REQUEST_BYTES = 12 * 1024 * 1024;
const MAX_LLM_OUTPUT_TOKENS = 12_000;
const MAX_PLAN_CORRECTION_ATTEMPTS = 2;
const MAX_PROVIDER_DIAGNOSTIC_PREVIEW_LENGTH = 240;
const REPAIR_TOOLS = new Set([
  'analyze_scene_quality',
  'reorder_layer',
  'set_character_transform',
  'set_component_property',
  'set_object_property',
  'validate_project',
]);
export const DEFAULT_MODEL = 'gpt-4o-mini';
export const OPENROUTER_DEFAULT_MODEL = 'nvidia/nemotron-3.5-super-vl:free';
const STORY_OUTLINE_JSON_SCHEMA = {
  type: 'object',
  properties: {
    type: { type: 'string', enum: ['animator-story-outline'] },
    title: { type: 'string' },
    summary: { type: 'string' },
    unsupportedCapabilities: {
      type: 'array',
      items: { type: 'string' },
    },
    clarifications: {
      type: 'array',
      items: { type: 'string' },
    },
    entities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          kind: { type: 'string', enum: ['character', 'object'] },
          name: { type: 'string' },
          description: { type: 'string' },
        },
        required: ['id', 'kind', 'name', 'description'],
        additionalProperties: false,
      },
    },
    scenes: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          summary: { type: 'string' },
          durationSeconds: { type: 'number', minimum: 1, maximum: 600 },
          transitionToNext: {
            anyOf: [
              {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['cut'] },
                  durationFrames: { type: 'integer', enum: [0] },
                },
                required: ['type'],
                additionalProperties: false,
              },
              {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['fade'] },
                  durationFrames: { type: 'integer', minimum: 1 },
                  color: { type: 'string' },
                },
                required: ['type', 'durationFrames'],
                additionalProperties: false,
              },
              {
                type: 'object',
                properties: {
                  type: { type: 'string', enum: ['cross-dissolve'] },
                  durationFrames: { type: 'integer', minimum: 1 },
                },
                required: ['type', 'durationFrames'],
                additionalProperties: false,
              },
            ],
          },
          appearances: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                entityId: { type: 'string' },
                ownerId: {
                  anyOf: [{ type: 'string' }, { type: 'null' }],
                },
                attachment: {
                  anyOf: [
                    { type: 'null' },
                    {
                      type: 'object',
                      properties: {
                        parentId: { type: 'string' },
                        anchorId: { type: 'string' },
                      },
                      required: ['parentId', 'anchorId'],
                      additionalProperties: false,
                    },
                  ],
                },
                changeNote: { type: 'string' },
              },
              required: ['entityId'],
              additionalProperties: false,
            },
          },
          animationPlan: {
            type: 'object',
            properties: {
              summary: { type: 'string' },
              unsupportedCapabilities: {
                type: 'array',
                items: { type: 'string' },
              },
              operations: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    tool: { type: 'string' },
                    args: { type: 'object' },
                    dependsOn: {
                      type: 'array',
                      items: { type: 'integer', minimum: 0 },
                    },
                  },
                  required: ['tool', 'args'],
                  additionalProperties: false,
                },
              },
            },
            required: ['summary', 'operations'],
            additionalProperties: false,
          },
        },
        required: [
          'name',
          'summary',
          'durationSeconds',
          'appearances',
          'animationPlan',
        ],
        additionalProperties: false,
      },
    },
  },
  required: ['type', 'title', 'summary', 'entities', 'scenes'],
  additionalProperties: false,
};

const CAPABILITIES = {
  objects: [
    'rectangle',
    'circle',
    'text',
    'imported transparent PNG, WebP, and SVG image objects',
    'editable 17-part character',
    'editable primitive assemblies with component hierarchy',
    'editable smooth curved vector paths with tension, rounded joins, and measured bounds',
  ],
  actions: ['idle', 'wave', 'walk', 'run'],
  characterPoses: CHARACTER_POSES,
  characterGestures: CHARACTER_GESTURES,
  characterExpressions: CHARACTER_EXPRESSIONS,
  emotionalActing: [
    'timed facial emotion sequences with easing and holds',
    'emotion-synchronized body poses with adjustable intensity',
    'editable facial and body keyframes composed with actions, gestures, and paired interactions',
  ],
  motionTransitions: MOTION_TRANSITION_STATES,
  motionSystems: [
    'editable curved-path travel with linear and eased timing',
    'distance-synchronized walking for characters',
    'distance-synchronized bicycle wheels and pedals',
    'attached rider coordination with riding pose and pedal phase',
    'validated rider dismount with stop-before-detach, world-transform preservation, and editable movement beside the vehicle',
    'pose and optional root-motion transitions without frame jumps',
  ],
  camera: {
    center: 'stage-space world point placed at the center of the viewport',
    zoom: { minimum: 0.1, maximum: 5 },
    animation: 'independent x, y, and zoom keyframes at 30 FPS with easing',
  },
  properties: [
    'x',
    'y',
    'rotation',
    'scaleX',
    'scaleY',
    'opacity',
    'component local position and rotation',
    'component dimensions and fill',
    'component-level rotation and synchronized root/component keyframes',
    'named local-space anchors and persistent object attachments',
  ],
  limitations: [
    'Assemblies contain editable primitive and curved-path parts; they are not specialized rigs',
    'Generic component keyframes are manual; use follow_path for wheel coupling or coordinate_rider for wheel, pedal, and rider coupling',
    'Walking and riding synchronization is available only through the validated walk_path and coordinate_rider operations, not arbitrary action keyframes',
    'AI cannot synthesize or import artwork; it can place only assets already in the project asset library',
    'No video generation',
  ],
};

function compactTemplateMetadata(template) {
  const { editableParts = [], ...metadata } = template;
  return {
    ...metadata,
    editablePartCount: editableParts.length,
    editablePartIds: editableParts.map((part) => part.id),
    componentHierarchy: editableParts
      .filter((part) => part.parentId)
      .map((part) => [part.id, part.parentId]),
  };
}

// The complete template metadata is already included in the system capability
// registry. Search results therefore need only identify the ranked candidates;
// repeating their geometry and editable-part metadata in the user context is
// redundant.
function compactTemplateSearchMatch(template) {
  return {
    id: template.id,
    matchScore: template.matchScore,
  };
}

const CHARACTER_SPACING_INSTRUCTIONS =
  'Target at least 48px of clear space between interacting character silhouettes throughout the animation, giving margin above the validator\'s strict 32px minimum. Do not measure center-to-center: account for actual part dimensions, scale, rotation, transformed bounds, and every relevant animation frame. Preserve natural interactions and requested animations while maintaining the 48px target during approach, contact, and final poses.';

const STAGE_COORDINATE_INSTRUCTIONS =
  `Stage coordinates are 1280x720 pixels: (0,0) is the top-left, +x points right, and +y points down. Keep every generated object\'s complete transformed bounding box inside [0,1280]x[0,720], including dimensions, scale, rotation, strokes, nested component offsets, and attachment offsets; never position by center alone. Rectangle/text x/y are upper-left, circle/character/assembly x/y are local origins, and component x/y are parent-local pivots. A create_template x/y is the assembly origin, not the template metadata bounds top-left: transform the complete local geometry about that origin. For example, park-backdrop has local bounds approximately [-640,-360,640,360], so its origin belongs at (640,360) to cover the stage.`;

const LAYER_ORDER_INSTRUCTIONS =
  'Choose each scene\'s actual front-to-back stacking from its viewpoint and action. Object names, templates, and depthRole values do not prescribe universal layer order; depthRole is optional contextual metadata. The object list and reorder_layer determine rendered order. If a pairwise front/behind relationship is an explicit requirement, declare it in the final analyze_scene_quality layerConstraints as {behindObjectId,inFrontOfObjectId}; those constraints are checked against the actual stack.';

const ASSEMBLY_COMPONENT_INSTRUCTIONS =
  'Every create_assembly component, including type:"path", must include id, type, x, y, and fill. fill must be a six-digit hex color (#RRGGBB). A path requires at least 8 numeric points values, meaning 4 complete x/y pairs; never provide only 4 numbers such as [0,0,700,0]. For example: {"id":"trail","type":"path","x":0,"y":0,"fill":"#3f9b62","points":[0,0,20,20,40,0,60,20]}. Give each component its own fill; never omit it.';

export function createSystemPrompt(mode = 'scene', toolSchemas = ANIMATION_TOOL_SCHEMAS) {
  if (mode === 'story_transition') {
    return [
      'Create a storyboard transition plan as JSON. Do not edit scene projects or invent tools.',
      'Use only set_scene_transition for boundaries that are adjacent in the supplied storyboard order.',
      'A transition is either cut, fade, or cross-dissolve. Cuts use only {type:"cut"}; fades use a positive durationFrames and an optional six-digit hex color; cross-dissolves use a positive durationFrames and no color.',
      'Transition duration is measured in frames at 30 FPS. Preserve scene order, scene durations, scene identities, objects, animation keyframes, and camera data.',
      'Return exactly { "summary": string, "unsupportedCapabilities": string[], "operations": [{ "tool": "set_scene_transition", "args": { "fromSceneId": string, "toSceneId": string, "transition": object } }] }.',
      `Available story transition tools and argument schemas: ${JSON.stringify(toolSchemas)}`,
    ].join('\n');
  }
  const capabilities = {
    ...CAPABILITIES,
    stage: { width: PROJECT_WIDTH, height: PROJECT_HEIGHT },
    templates: getObjectTemplateRegistry().map(compactTemplateMetadata),
  };
  if (mode === 'story_generation') {
    return [
      'Turn the user\'s free-form story description into a complete, reviewable storyboard proposal. Do not edit the existing storyboard.',
      'Do not use story-specific templates, fixed character/location categories, or invented tools. Interpret unfamiliar concepts faithfully, compose only the supplied generic tools, and list unsupported visual requirements or unresolved ambiguities explicitly.',
      'Create 2 to 6 ordered scenes. Give each a concise name, a meaningful visual summary, duration from 1 to 600 seconds, transition to the next scene, tracked entity appearances, and a complete animationPlan. The last scene uses {type:"cut"}.',
      'Track every recurring character or prop exactly once in entities with a stable ID, kind, name, and visual description. Reuse that exact ID and kind in every listed scene. Include each tracked entity in every scene where it appears, and do not claim appearance in a scene unless its animationPlan creates it.',
      'For each scene appearance, create the exact stable entity ID with add_character, add_object, create_template, create_assembly, add_image_object, or duplicate_object.newId. Never declare a character or object present unless that scene creates or explicitly duplicates it.',
      'Do not mark environment objects as recurring merely because they are visible in several scenes. Track an object only when it is deliberately the same recurring entity; otherwise recreate it under a scene-specific ID.',
      'For every intended entrance, exit, walk, run, jump, wave, gesture, expression, or interaction, add the matching character tool and verify editable keyframes are present. Use walk_path or synchronized root keyframes for movement and apply_character_action/pose/gesture/interaction for the visible rig motion. A character must not remain static when the story summary and scene beat require motion.',
      'Scene appearance states may declare ownerId, attachment {parentId,anchorId}, and changeNote. Owners must be tracked characters appearing in that same scene. Attachments must be built by the scene operations with the exact parent and anchor. Add a non-empty changeNote for intentional appearance, ownership, or attachment changes. Position may change freely between scenes.',
      'Each scene starts with an empty object list and the same project asset library. Use only its existing asset IDs. Plan each scene independently, keep all actions, interactions, and simultaneous character beats within that scene, and preserve camera independence from object transforms.',
      STAGE_COORDINATE_INSTRUCTIONS,
      LAYER_ORDER_INSTRUCTIONS,
      ASSEMBLY_COMPONENT_INSTRUCTIONS,
      CHARACTER_SPACING_INSTRUCTIONS,
      'Each animationPlan must follow the animation-plan schema, create at least one visual element, stay within the scene duration and operation limits, and end with analyze_scene_quality using timeline:true followed by validate_project. Reuse the generic tools for characters, objects, interactions, keyframes, camera, and transitions.',
      'Report unsupported requirements in unsupportedCapabilities. Put material ambiguity, contradiction, or assumptions needing user review in clarifications; do not silently invent a resolution.',
      'Use only the keys in the response shape. Do not add a wrapper or separate root-level characters, locations, actions, or timeline fields; put tracked identities in entities and scene content in scenes. unsupportedCapabilities, clarifications, and animationPlan.unsupportedCapabilities may be omitted only when empty. transitionToNext may be omitted only for a cut; appearance ownerId, attachment, and changeNote may be omitted when inapplicable.',
      'Return exactly { "type":"animator-story-outline", "title":string, "summary":string, "unsupportedCapabilities":string[], "clarifications":string[], "entities":[{"id":string,"kind":"character"|"object","name":string,"description":string}], "scenes":[{"name":string,"summary":string,"durationSeconds":number,"transitionToNext":object,"appearances":[{"entityId":string,"ownerId":string|null,"attachment":{"parentId":string,"anchorId":string}|null,"changeNote":string}],"animationPlan":{"summary":string,"unsupportedCapabilities":string[],"operations":[{"tool":string,"args":object}]}}] }. No additional properties are allowed.',
      `Capabilities: ${JSON.stringify(capabilities)}`,
      `Available animation tools and argument schemas: ${JSON.stringify(toolSchemas)}`,
    ].join('\n');
  }
  const sceneInstructions = [
    'Plan only capabilities supported by the registry and tools. Do not report unsupported or omitted work as created. Preserve existing objects and IDs; new IDs must be unique and contain only letters, digits, underscores, or hyphens.',
    'Use assetSearch templates and imported artwork first. Imported artwork must use an existing project asset ID; never invent data or IDs. Never silently substitute unrelated assets. If no faithful support exists, disclose the limitation and list the missing asset/capability in unsupportedCapabilities.',
    'Treat every named object, quantity, relationship, and time interval as required. Missing requested scenery is not acceptable. Audit all items before output. Use create_template for suitable registered templates, including the bicycle. Build visible flower clusters from editable circles rather than omitting them or substituting unrelated marks.',
    'Render requested titles as single-line text with explicit width and clear of clouds/foreground objects.',
    STAGE_COORDINATE_INSTRUCTIONS,
    ASSEMBLY_COMPONENT_INSTRUCTIONS,
    'Background rectangles start at (0,0) with stage-bounded dimensions. For template and custom assemblies, calculate the complete world-space bounds from component geometry, nested offsets, assembly origin, scale, and rotation before choosing placement.',
    'Composition rules: select object placement and actual z-order from the requested viewpoint and interactions. Natural parks may use park-backdrop with sky, rolling hills, and a distant treeline when the story calls for it. Keep stage margins; do not infer z-order from object names or template types.',
    CHARACTER_SPACING_INSTRUCTIONS,
    'For a requested continuous, winding, or curved walking path, create one suitable editable path. Place and layer it according to the requested perspective and motion; do not force a fixed position or depth relative to characters, trees, or props.',
    'Frames are integers at 30 FPS and stay within duration. Use apply_character_action/sequence or apply_character_pose. Character action overlap handling is explicit: omit overlapStrategy or use reject to preserve existing keys; use replace only with replaceExisting:true and only when replacement is intended; use sequence by moving the action to a later non-overlapping frame range; use blend only through transition_motion because direct joint-keyframe blending is unsupported. Never silently replace or discard keys. Use apply_character_gesture for one gesture or gesture sequence for composed gestures; reject overlapping rig tracks.',
    'Use follow_path for editable paths or set_keyframe for generic motion. Use walk_path for character travel and follow_path wheelComponentIds or coordinate_rider for wheel/pedal/rider coupling.',
    'walk_path requires pathObjectId to resolve to an assembly containing an open path component. For custom create_assembly paths, use one of the exact open path component IDs declared in that assembly; never invent a template-style suffix such as "_surface". For template paths, use the full instantiated component ID. If validation lists available path component IDs, copy one exactly. Never target a rectangle, circle, text object, character, or assembly without a path.',
    'Use apply_character_expression for one emotion or apply_character_emotion_sequence for timed emotions and holds. Preserve poses and avoid face/body conflicts unless replaceExisting:true. Never invent face parts or rebuild rigs.',
    'For emotional performances, schedule explicit compatible beats. Set syncBodyPose:false for overlapping gestures or perform body motion after the pose transition. Hold the final expression. A hug uses apply_character_interaction interaction:"hug", with reachable, unrotated torsos and transition_motion to idle first when needed.',
    'Verify character motion against the scene beat: entrances and exits use start/end root keyframes or a movement tool; walking uses walk_path or synchronized walking keyframes; waving, gestures, expressions, and interactions use the matching character tool. Do not describe motion as complete unless the resulting character has corresponding editable keyframes.',
    'For simultaneous or sequential actions across characters, use coordinate_character_beats with up to 50 scheduled beats. Each beat contains an existing character tool and its exact args, with explicit startFrame and duration. Independent characters or rig channels may overlap; never overlap writes to the same character channel. Preserve the plan-wide 50-operation limit and use the normal preview, validation, and explicit apply flow.',
    'For multi-stage motion, schedule non-overlapping ranges. Bicycle dismount uses coordinate_rider, then transition_motion stop, then dismount_rider; keep the bicycle stationary and align vehicle/rider frames. Only after dismount succeeds may the rider walk or wave independently.',
    'For two-character interactions, use apply_character_interaction for handshake, hand-holding, or hug. It keys an approach, contact, and release; sharedTravelX/sharedTravelY and arm depthOrder must stay coordinated. Disclose unreachable or scale/rotation constraints.',
    'When storyContinuity is supplied, reuse each tracked entity’s stable ID and kind in every listed scene. Include all entities required for the active scene, preserve declared owner and attachment state, and do not treat different scene positions as an identity change. Appearance, ownership, or attachment changes require a non-empty intentional changeNote in the supplied scene state.',
    'Use attach_object only with a named parent anchor; attachment offsets and child roots are anchor-local. Imported artwork is independent and uses add_image_object with asset origin and normalized originX/originY.',
    'Camera framing is independent of every object transform. Use set_camera for static framing and set_camera_keyframe for camera center or zoom motion. Camera x/y are the stage-space point at the viewport center; do not simulate camera movement by moving scene objects.',
  ];
  const repairInstructions = [
    'This is a focused repair request for an existing scene, not a scene-generation request.',
    'Object names and asset words inside the warning messages are references to existing scene content; they are not requests to create those assets.',
    'Preserve existing objects and all animation. Do not add, delete, duplicate, group, or ungroup objects. Only make small transform, component-property, or layer-order edits to existing objects.',
    'Use only set_object_property, set_character_transform, set_component_property, reorder_layer, validate_project, and analyze_scene_quality.',
    'Address only the supplied warnings. Keep objects inside stage bounds and retain their existing depth roles. Include validate_project and analyze_scene_quality with timeline:true as final validation operations.',
  ];
  return [
    mode === 'repair'
      ? 'Create a focused scene-repair plan as JSON. Do not execute code or invent tools.'
      : 'Create an animation plan as JSON. Do not execute code or invent tools.',
    'Use only the listed tool names and their exact schemas.',
    'Every fill value must be a six-digit hexadecimal color in the exact form #RRGGBB (for example #3f9b62); named colors and short hex are invalid.',
    'Return exactly { "summary": string, "unsupportedCapabilities": string[], "operations": [{ "tool": string, "args": object }] }.',
    ...(mode === 'repair' ? repairInstructions : sceneInstructions),
    LAYER_ORDER_INSTRUCTIONS,
    'Use reorder_layer to arrange actual rendered stacking. Substantial geometric overlaps are review warnings, not proof of an error.',
    'When animation operations reference assembly components, always use the full instance component ID, never the template-relative ID. Construct it as "{assemblyId}_{templateComponentId}" (for example, if assembly ID is "parkPath" and template component ID is "surface", use "parkPath_surface").',
    'For set_keyframe template components, use objectId equal to the assembly ID and componentId equal to the full component ID (for example objectId:"bike", componentId:"bike_rear_wheel"). Key component rotation at shared frames for coordinated motion; manual wheel rotation is not physically coupled to travel unless coordinate_rider is used.',
    'For scene construction, use add_object, create_template, or create_assembly. Create dependencies before operations that reference their IDs; the executor automatically adds direct dependsOn edges for references created by earlier operations.',
    'Decompose work into environment, objects, relationships, transforms, animations, and validation. Build referenced objects/anchors before use.',
    'Set duration before keyframes and convert seconds to frames at 30 FPS. Keep keys/actions within duration and align time ranges for coordinated motion. For stationary holds, key the unchanged start/end of the hold and hold the travel endpoint afterward.',
    'Rightward travel requires greater final x than initial x; leftward travel requires smaller final x. Use ease-in-out for smooth endpoints and do not repeat the same value for a travel segment.',
    'Apply static reusable poses at the beginning of their interval with a 1-frame pose transition. The waving pose is supported and is listed as "waving" in characterPoses; use apply_character_action for timed waving and apply_character_pose for a static waving posture. Before adding an action, inspect existing keyframes and select an explicit valid overlap strategy; if diagnostics list conflicting joints and frames, correct the action range or strategy in the returned plan.',
    'Only claim registered actions, poses, expressions, and motion states. Riding is physically coordinated only with coordinate_rider; a riding pose alone is a keyed posture.',
    'Use concise plans without unrelated filler. Finish attachments with validate_relationships and generated scenes with analyze_scene_quality timeline:true plus validate_project. Treat quality findings as actionable warnings, propose only small supported refinements, re-analyze, and disclose unresolved findings.',
    'Prefer registered templates. Use create_assembly only for genuinely custom editable designs with valid #RRGGBB components. Do not add unrequested props.',
    `Capabilities: ${JSON.stringify(capabilities)}`,
    `Available project tools and argument schemas: ${JSON.stringify(toolSchemas)}`,
  ].join('\n');
}

export function buildFullProjectContext(project, prompt) {
  return {
    stage: { width: project.width, height: project.height },
    durationSeconds: project.durationSeconds,
    camera: project.camera ?? createDefaultCamera(project.width, project.height),
    assetSearch: {
      registeredTemplates: searchObjectTemplates(prompt, 50).map(
        compactTemplateMetadata,
      ),
      importedArtwork: searchAssetMetadata(
        prompt,
        (project.assets ?? []).map((asset) => ({
          id: asset.id,
          name: asset.name,
          category: asset.category,
          tags: asset.tags,
          kind: asset.kind,
          width: asset.width,
          height: asset.height,
          origin: asset.origin,
          editableParts: asset.editableParts,
        })),
        20,
      ),
    },
    assets: (project.assets ?? []).map((asset) => ({
      id: asset.id,
      name: asset.name,
      mimeType: asset.mimeType,
      kind: asset.kind,
      category: asset.category,
      tags: asset.tags,
      width: asset.width,
      height: asset.height,
      origin: asset.origin,
      editableParts: asset.editableParts,
    })),
    objects: project.objects.map((object) => ({
      id: object.id,
      type: object.type,
      name: object.name ?? object.text ?? object.id,
      ...(object.assetId === undefined ? {} : { assetId: object.assetId }),
      x: object.x,
      y: object.y,
      ...(object.width === undefined ? {} : { width: object.width }),
      ...(object.height === undefined ? {} : { height: object.height }),
      ...(object.originX === undefined ? {} : { originX: object.originX }),
      ...(object.originY === undefined ? {} : { originY: object.originY }),
      ...(object.type === 'character'
        ? {
            parts: object.parts.map((part) => ({
              id: part.id,
              parentId: part.parentId,
              role: part.role ?? 'joint',
              shape: part.shape,
              x: part.x,
              y: part.y,
              rotation: part.rotation ?? 0,
              width: part.width,
              height: part.height,
              shapeOffsetX: part.shapeOffsetX ?? 0,
              shapeOffsetY: part.shapeOffsetY ?? 0,
              keyframes: part.keyframes ?? {},
            })),
          }
        : {}),
      ...(object.type === 'assembly'
        ? {
            components: object.components.map((component) => ({
              id: component.id,
              parentId: component.parentId,
              type: component.type,
              x: component.x,
              y: component.y,
              rotation: component.rotation ?? 0,
              ...(component.width === undefined
                ? {}
                : { width: component.width }),
              ...(component.height === undefined
                ? {}
                : { height: component.height }),
              ...(component.radius === undefined
                ? {}
                : { radius: component.radius }),
              keyframes: component.keyframes ?? {},
            })),
          }
        : {}),
      ...(object.width === undefined ? {} : { width: object.width }),
      ...(object.height === undefined ? {} : { height: object.height }),
      ...(object.radius === undefined ? {} : { radius: object.radius }),
      rotation: object.rotation ?? 0,
      depthRole: object.depthRole ?? null,
      keyframes: object.keyframes ?? {},
      anchors: object.anchors ?? [],
      attachment: object.attachment ?? null,
    })),
  };
}

function nonEmpty(value) {
  if (value === undefined || value === null) return undefined;
  if (Array.isArray(value) && value.length === 0) return undefined;
  if (typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0) {
    return undefined;
  }
  return value;
}

function optionalValue(target, key, value, defaultValue) {
  if (value === undefined || value === defaultValue) return;
  const compact = nonEmpty(value);
  if (compact !== undefined) target[key] = compact;
}

function compactKeyframes(keyframes) {
  if (!keyframes || typeof keyframes !== 'object') return undefined;
  const compact = {};
  for (const [property, frames] of Object.entries(keyframes)) {
    if (!Array.isArray(frames) || frames.length === 0) continue;
    compact[property] = frames.map((keyframe) => ({
      frame: keyframe.frame,
      value: keyframe.value,
      ...(keyframe.easing && keyframe.easing !== 'linear'
        ? { easing: keyframe.easing }
        : {}),
    }));
  }
  return nonEmpty(compact);
}

function compactCharacterPart(part) {
  const compact = {
    id: part.id,
    parentId: part.parentId,
    role: part.role ?? 'joint',
  };
  optionalValue(compact, 'keyframes', compactKeyframes(part.keyframes), undefined);
  return compact;
}

function compactAssemblyComponent(component) {
  const compact = {
    id: component.id,
    parentId: component.parentId,
    type: component.type,
    x: component.x,
    y: component.y,
  };
  optionalValue(compact, 'rotation', component.rotation, 0);
  optionalValue(compact, 'width', component.width, undefined);
  optionalValue(compact, 'height', component.height, undefined);
  optionalValue(compact, 'radius', component.radius, undefined);
  optionalValue(compact, 'keyframes', compactKeyframes(component.keyframes), undefined);
  return compact;
}

function compactObjectContext(object) {
  const compact = {
    id: object.id,
    type: object.type,
    name: object.name ?? object.text ?? object.id,
    x: object.x,
    y: object.y,
  };
  optionalValue(compact, 'assetId', object.assetId, undefined);
  optionalValue(compact, 'width', object.width, object.type === 'rectangle' ? 180 : object.type === 'text' ? 220 : undefined);
  optionalValue(compact, 'height', object.height, object.type === 'rectangle' ? 100 : undefined);
  optionalValue(compact, 'radius', object.radius, object.type === 'circle' ? 48 : undefined);
  optionalValue(compact, 'originX', object.originX, undefined);
  optionalValue(compact, 'originY', object.originY, undefined);
  optionalValue(compact, 'rotation', object.rotation, 0);
  optionalValue(compact, 'scaleX', object.scaleX, 1);
  optionalValue(compact, 'scaleY', object.scaleY, 1);
  optionalValue(compact, 'opacity', object.opacity, 1);
  optionalValue(compact, 'depthRole', object.depthRole, null);
  optionalValue(compact, 'anchors', object.anchors, undefined);
  optionalValue(compact, 'attachment', object.attachment, null);
  optionalValue(compact, 'keyframes', compactKeyframes(object.keyframes), undefined);
  if (object.type === 'character') {
    compact.parts = object.parts.map(compactCharacterPart);
  }
  if (object.type === 'assembly') {
    compact.components = object.components.map(compactAssemblyComponent);
  }
  return compact;
}

function compactImportedArtwork(asset) {
  const compact = {
    id: asset.id,
    name: asset.name,
    kind: asset.kind,
    category: asset.category,
    tags: asset.tags,
    width: asset.width,
    height: asset.height,
    origin: asset.origin,
  };
  if (asset.editableParts?.length) compact.editableParts = asset.editableParts;
  if (asset.matchScore !== undefined) compact.matchScore = asset.matchScore;
  return compact;
}

function createProjectContext(project, prompt, objects = project.objects) {
  const registeredTemplates = searchObjectTemplates(prompt, 50).map(
    compactTemplateSearchMatch,
  );
  const importedArtwork = searchAssetMetadata(
    prompt,
    (project.assets ?? []).map((asset) => ({
      id: asset.id,
      name: asset.name,
      category: asset.category,
      tags: asset.tags,
      kind: asset.kind,
      width: asset.width,
      height: asset.height,
      origin: asset.origin,
      editableParts: asset.editableParts,
    })),
    20,
  ).map(compactImportedArtwork);
  return {
    stage: { width: project.width, height: project.height },
    durationSeconds: project.durationSeconds,
    camera: project.camera ?? createDefaultCamera(project.width, project.height),
    assetSearch: {
      registeredTemplates,
      importedArtwork,
    },
    objects: objects.map(compactObjectContext),
  };
}

// AI-only project projection. The saved project remains full-fidelity and unchanged.
export function buildProjectContext(project, prompt) {
  return createProjectContext(project, prompt);
}

function matchesErrorIdentifier(identifier, errorText) {
  if (!identifier || typeof identifier !== 'string') return false;
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9_-])${escaped}(?=$|[^A-Za-z0-9_-])`).test(
    errorText,
  );
}

export function compactValidationError(errorText, maxCharacters = 1200) {
  if (typeof errorText !== 'string') return 'Unknown validation error.';
  const compact = errorText
    .replace(/\s+/g, ' ')
    .replace(/\s*\[[^\]]*(?:provider|model|attempt)[^\]]*\]\s*$/i, '')
    .trim();
  if (!compact) return 'Unknown validation error.';
  if (compact.length <= maxCharacters) return compact;
  const slice = compact.slice(0, maxCharacters);
  const boundary = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('; '), slice.lastIndexOf(', '));
  const cut = boundary > maxCharacters * 0.6 ? boundary + 1 : maxCharacters - 3;
  return `${slice.slice(0, cut).trimEnd()}...`;
}

export function collectFocusedRetryObjectIds(
  project,
  errorText,
  previousObjectIds = new Set(),
) {
  const selectedIds = new Set(
    [...previousObjectIds].filter((id) =>
      project.objects.some((object) => object.id === id),
    ),
  );
  for (const object of project.objects) {
    const identifiers = [
      object.id,
      object.name,
      ...(object.parts ?? []).map((part) => part.id),
      ...(object.components ?? []).map((component) => component.id),
    ];
    if (identifiers.some((identifier) => matchesErrorIdentifier(identifier, errorText))) {
      selectedIds.add(object.id);
    }
  }
  if (selectedIds.size === 0) return selectedIds;

  let changed = true;
  while (changed) {
    changed = false;
    for (const object of project.objects) {
      if (
        selectedIds.has(object.id) &&
        object.attachment?.parentId &&
        !selectedIds.has(object.attachment.parentId)
      ) {
        selectedIds.add(object.attachment.parentId);
        changed = true;
      }
      if (
        object.attachment?.parentId &&
        selectedIds.has(object.attachment.parentId) &&
        !selectedIds.has(object.id)
      ) {
        selectedIds.add(object.id);
        changed = true;
      }
    }
  }
  return selectedIds;
}

// Retry projection: retain the validation-named objects and their attachment
// relationships, plus any IDs accumulated across earlier correction attempts.
// Unmapped or repeated failures expand back to the complete compact context.
export function buildFocusedRetryContext(
  project,
  prompt,
  errorText,
  {
    previousObjectIds = new Set(),
    expandProjectContext = false,
  } = {},
) {
  if (typeof errorText !== 'string' || !errorText.trim()) {
    return {
      ...buildProjectContext(project, prompt),
      contextScope: 'expanded validation retry; validation error did not contain usable object identifiers',
    };
  }
  if (expandProjectContext) {
    return {
      ...buildProjectContext(project, prompt),
      contextScope: 'expanded validation retry; complete compact project context restored after repeated or insufficient focused repair',
    };
  }
  const selectedIds = collectFocusedRetryObjectIds(
    project,
    errorText,
    previousObjectIds,
  );
  if (selectedIds.size === 0) {
    return {
      ...buildProjectContext(project, prompt),
      contextScope: 'expanded validation retry; validation error did not map safely to the project',
    };
  }
  const focusedObjects = project.objects.filter((object) => selectedIds.has(object.id));
  return {
    ...createProjectContext(project, prompt, focusedObjects),
    contextScope: 'focused validation retry; omitted objects were unchanged and not named by the validation error',
  };
}

function validatePromptRequirements(prompt, plan) {
  const operations = plan.operations;
  const unsupportedCapabilities = plan.unsupportedCapabilities.join(' ');
  const templateOperations = operations.filter(
    (operation) => operation.tool === 'create_template',
  );
  if (
    /\b(camera|framing|pan|panning|zoom|zooming|reframe|reframing)\b/i.test(prompt) &&
    !operations.some(
      (operation) =>
        operation.tool === 'set_camera' ||
        operation.tool === 'set_camera_keyframe',
    )
  ) {
    throw new Error(
      'The request requires a camera operation, but the plan does not set or animate the camera.',
    );
  }
  const requireTemplate = (templateId, minimum = 1) => {
    const count = templateOperations.filter(
      (operation) => operation.args.templateId === templateId,
    ).length;
    if (count < minimum) {
      throw new Error(
        `The scene request needs at least ${minimum} "${templateId}" registered template instance(s); the plan includes ${count}.`,
      );
    }
  };
  const isParkScene = /\b(?:park|public park|garden)\b/i.test(prompt);
  if (
    isParkScene &&
    /\b(?:sky|grass|meadow)\b/i.test(prompt)
  ) {
    requireTemplate('park-backdrop');
  }
  if (isParkScene && /\btrees?\b/i.test(prompt)) {
    requireTemplate(
      'tree',
      /\b(?:several|many|multiple)\b[^.]{0,40}\btrees\b/i.test(prompt) ? 3 : 1,
    );
  }
  if (isParkScene && /\b(?:flowers?|flower beds?|wildflowers?)\b/i.test(prompt)) {
    requireTemplate(
      'flower-cluster',
      /\b(?:flower beds?|flowers|wildflowers)\b/i.test(prompt) ? 2 : 1,
    );
  }
  if (isParkScene && /\b(?:shrubs?|bushes?)\b/i.test(prompt)) requireTemplate('shrub');
  if (isParkScene && /\bbenches?\b/i.test(prompt)) requireTemplate('bench');
  if (isParkScene && /\b(?:lamps?|streetlights?)\b/i.test(prompt)) {
    requireTemplate('park-lamp', /\blamps\b/i.test(prompt) ? 2 : 1);
  }
  if (isParkScene && /\bfences?\b/i.test(prompt)) {
    requireTemplate('fence-segment', /\bfence sections\b/i.test(prompt) ? 2 : 1);
  }
  if (isParkScene && /\brocks?\b/i.test(prompt)) {
    requireTemplate('rock', /\b(?:few|several|many)\b[^.]{0,30}\brocks\b/i.test(prompt) ? 2 : 1);
  }
  if (isParkScene && /\bclouds?\b/i.test(prompt)) {
    requireTemplate('cloud', /\bclouds\b/i.test(prompt) ? 2 : 1);
  }
  if (/\btwo\b[^.]{0,60}\bcharacters\b/i.test(prompt)) {
    const characterCount = operations.filter(
      (operation) => operation.tool === 'add_character',
    ).length;
    if (characterCount < 2) {
      throw new Error(
        `The request requires two characters, but the plan creates ${characterCount}.`,
      );
    }
  }
  if (
    /\b(?:continuous|winding|curved)\b/i.test(prompt) &&
    /\b(?:path|pathway|walkway)\b/i.test(prompt) &&
    !operations.some(
      (operation) =>
        operation.tool === 'create_template' &&
        operation.args.templateId === 'park-path-curve',
    )
  ) {
    throw new Error(
      'A continuous or winding path requires one editable park-path-curve template; disconnected path segments are not an acceptable substitute.',
    );
  }
  if (
    /\battach(?:ed|ment)?\b/i.test(prompt) &&
    !operations.some((operation) =>
      operation.tool === 'attach_object' || operation.tool === 'coordinate_rider',
    )
  ) {
    throw new Error(
      'The request requires an object attachment, but the plan has no attach_object operation. Defining an anchor is not a substitute for attaching the child object.',
    );
  }
  if (/\b(?:get off|dismount|off the bicycle|stand beside)\b/i.test(prompt)) {
    const dismountIndex = operations.findIndex(
      (operation) => operation.tool === 'dismount_rider',
    );
    if (dismountIndex < 0) {
      throw new Error(
        'The request requires an explicit dismount_rider operation; moving an attached rider is not a dismount.',
      );
    }
    const hasRide = operations.some(
      (operation, index) => index < dismountIndex && operation.tool === 'coordinate_rider',
    );
    if (!hasRide) {
      throw new Error('dismount_rider requires a preceding coordinate_rider riding interval.');
    }
    const hasStop = operations.some(
      (operation, index) => index < dismountIndex &&
        operation.tool === 'transition_motion' &&
        operation.args.targetState === 'stop',
    );
    if (!hasStop) {
      throw new Error('dismount_rider requires a preceding stop transition for the vehicle and rider.');
    }
    const hasFollowUpAction = operations.some(
      (operation, index) => index > dismountIndex &&
        (operation.tool === 'apply_character_action' || operation.tool === 'walk_path' || operation.tool === 'transition_motion'),
    );
    if (!hasFollowUpAction) {
      throw new Error('The dismounted rider must have a later independent standing, walking, or waving action.');
    }
  }
  if (
    /\beditable title text object\b/i.test(prompt) &&
    !operations.some(
      (operation) =>
        operation.tool === 'add_object' &&
        operation.args.type === 'text' &&
        typeof operation.args.text === 'string' &&
        operation.args.text.trim(),
    )
  ) {
    throw new Error(
      'The request requires an editable title text object, but the plan does not create one.',
    );
  }
  if (/\beditable title text object\b/i.test(prompt)) {
    const title = operations.find(
      (operation) =>
        operation.tool === 'add_object' &&
        operation.args.type === 'text' &&
        typeof operation.args.text === 'string' &&
        operation.args.text.trim(),
    );
    if (
      !title ||
      !Number.isFinite(title.args.width) ||
      title.args.width < title.args.text.length * (title.args.fontSize ?? 24) * 0.5 ||
      title.args.x < 0 ||
      title.args.x + title.args.width > PROJECT_WIDTH
    ) {
      throw new Error(
        'The editable scene title needs an explicit single-line width that fits the stage.',
      );
    }
  }
  if (
    /\b(?:three|3)\s+(?:visibly recognizable\s+)?flower[- ]cluster assemblies\b/i.test(
      prompt,
    )
  ) {
    const flowerClusters = operations.filter(
      (operation) =>
        operation.tool === 'create_assembly' &&
        /flower|petal/i.test(
          `${operation.args.id} ${operation.args.name} ${operation.args.components
            .map((component) => component.id)
            .join(' ')}`,
        ),
    );
    if (flowerClusters.length < 3) {
      throw new Error(
        `The request requires three editable flower-cluster assemblies, but the plan creates ${flowerClusters.length}.`,
      );
    }
  }
  if (
    /\b(?:wave|waving)\b/i.test(unsupportedCapabilities) &&
    (CAPABILITIES.actions.includes('wave') ||
      CHARACTER_POSES.includes('waving'))
  ) {
    throw new Error(
      'The plan incorrectly reports waving as unsupported; the wave action and waving pose are available.',
    );
  }
}

function collectCharacterAnimationIntentIds(operations, project) {
  const characterIds = new Set(
    (project.objects ?? [])
      .filter((object) => object.type === 'character')
      .map((object) => object.id),
  );
  const intentionalIds = new Set();
  for (const operation of operations ?? []) {
    const args = operation.args ?? {};
    if (
      [
        'apply_character_action',
        'apply_character_sequence',
        'apply_character_pose',
        'apply_character_expression',
        'apply_character_emotion_sequence',
        'apply_character_gesture',
        'apply_character_gesture_sequence',
        'transition_motion',
        'walk_path',
        'follow_path',
      ].includes(operation.tool)
    ) {
      for (const key of ['characterId', 'objectId']) {
        if (characterIds.has(args[key])) intentionalIds.add(args[key]);
      }
    }
    if (operation.tool === 'apply_character_interaction') {
      for (const key of ['firstCharacterId', 'secondCharacterId']) {
        if (characterIds.has(args[key])) intentionalIds.add(args[key]);
      }
    }
    if (operation.tool === 'set_keyframe') {
      if (characterIds.has(args.objectId)) intentionalIds.add(args.objectId);
      if (typeof args.partId === 'string') {
        for (const character of project.objects ?? []) {
          if (
            character.type === 'character' &&
            (character.parts ?? []).some((part) => part.id === args.partId)
          ) {
            intentionalIds.add(character.id);
          }
        }
      }
    }
    if (operation.tool === 'coordinate_character_beats') {
      for (const beat of args.beats ?? []) {
        for (const id of collectCharacterAnimationIntentIds(
          [{ tool: beat?.tool, args: beat?.args }],
          project,
        )) {
          intentionalIds.add(id);
        }
      }
    }
  }
  return [...intentionalIds];
}

function validateGeneratedScene(project, plan, prompt) {
  const creationTools = new Set([
    'add_character',
    'add_image_object',
    'add_object',
    'create_assembly',
    'create_template',
  ]);
  const createdIds = new Set(
    plan.operations
      .filter((operation) => creationTools.has(operation.tool))
      .map((operation) => operation.args.id),
  );
  const layerConstraints = plan.operations.flatMap((operation) =>
    operation.tool === 'analyze_scene_quality'
      ? operation.args.layerConstraints ?? []
      : [],
  );
  const quality = analyzeSceneQuality(project, 0, { layerConstraints });
  const characterIntentIds = collectCharacterAnimationIntentIds(
    plan.operations,
    project,
  );
  const characterAnimation = analyzeCharacterTimeline(project);
  const missingCharacterAnimation = characterIntentIds
    .map((characterId) =>
      characterAnimation.characters.find(
        (character) => character.id === characterId,
      ),
    )
    .filter(
      (character) =>
        character && !character.timelineAnimated,
    );
  if (missingCharacterAnimation.length) {
    const conflicts = missingCharacterAnimation.map((character) => ({
      characterId: character.id,
      characterName: character.name,
      rootKeyframeCount: character.rootKeyframeCount,
      partKeyframeCount: character.partKeyframeCount,
    }));
    const error = new Error(
      `Character animation was declared but no editable root or rig keyframes were generated: ${conflicts.map((conflict) => `"${conflict.characterName}" (${conflict.characterId})`).join(', ')}.`,
    );
    error.characterAnimationConflicts = conflicts;
    throw error;
  }
  const stageWarnings = quality.warnings.filter(
    (warning) =>
      warning.code === 'object_outside_stage' &&
      createdIds.has(warning.objectId),
  );
  if (stageWarnings.length) {
    const stageBoundaryConflicts = stageWarnings.map((warning) => ({
      objectId: warning.objectId,
      objectName: warning.objectName ?? warning.objectId,
      boundingBox: warning.bounds,
      stage: warning.stage,
      overflow: warning.overflow,
    }));
    const error = new Error(
      `Generated objects must stay within the ${project.width}x${project.height} stage: ${stageWarnings.map((warning) => warning.message).join(' ')}`,
    );
    error.stageBoundaryConflicts = stageBoundaryConflicts;
    throw error;
  }

  const layerWarnings = quality.warnings.filter(
    (warning) =>
      warning.code === 'layer_order_constraint_violated' ||
      warning.code === 'invalid_layer_order_constraint',
  );
  if (layerWarnings.length) {
    const error = new Error(
      `Generated scene violates explicit layer-order constraints: ${layerWarnings.map((warning) => warning.message).join(' ')}`,
    );
    error.layerOrderConflicts = layerWarnings.map((warning) => ({
      behindObjectId: warning.objectId,
      inFrontOfObjectId: warning.relatedObjectId,
      message: warning.message,
    }));
    throw error;
  }

  const characterCount = project.objects.filter(
    (object) => object.type === 'character',
  ).length;
  const characterSpacingWarnings =
    characterCount > 1
      ? analyzeSceneTimelineQuality(project).warnings.filter(
          (warning) =>
            warning.code === 'character_spacing' &&
            (createdIds.has(warning.objectId) ||
              createdIds.has(warning.relatedObjectId)),
        )
      : quality.warnings.filter(
          (warning) =>
            warning.code === 'character_spacing' &&
            (createdIds.has(warning.objectId) ||
              createdIds.has(warning.relatedObjectId)),
        );
  if (characterSpacingWarnings.length) {
    const error = new Error(
      `Generated scene has composition conflicts that must be corrected: ${characterSpacingWarnings.map((warning) => warning.message).join(' ')}`,
    );
    const characterSpacingConflicts = characterSpacingWarnings.map(
      (warning) => {
        const frames = Array.isArray(warning.frames)
          ? warning.frames
          : [warning.frame];
        return {
          firstEntityId: warning.objectId,
          firstEntityName: warning.objectName ?? warning.objectId,
          secondEntityId: warning.relatedObjectId,
          secondEntityName:
            warning.relatedObjectName ?? warning.relatedObjectId,
          measuredClearancePx: warning.measuredClearancePx,
          requiredClearancePx: warning.requiredClearancePx,
          targetClearancePx: 48,
          requiredIncreasePx: Math.max(
            0,
            Math.ceil(
              (warning.requiredClearancePx - warning.measuredClearancePx) * 100,
            ) / 100,
          ),
          targetIncreasePx: Math.max(
            0,
            Math.ceil(
              (48 - warning.measuredClearancePx) * 100,
            ) / 100,
          ),
          firstBounds: warning.firstBounds,
          secondBounds: warning.secondBounds,
          conflictingFrames: frames.filter(Number.isInteger).slice(0, 20),
          omittedConflictingFrameCount: Math.max(0, frames.length - 20),
        };
      },
    );
    if (characterSpacingConflicts.length) {
      const controllingOperations = collectCompositionControlOperations(
        plan,
        characterSpacingConflicts,
      );
      characterSpacingConflicts.forEach((conflict) => {
        conflict.controllingOperations = controllingOperations[
          `${conflict.firstEntityId}:${conflict.secondEntityId}`
        ] ?? [];
      });
      error.compositionConflicts = characterSpacingConflicts;
    }
    throw error;
  }

}

function collectCompositionControlOperations(plan, conflicts) {
  const operations = plan?.operations ?? [];
  const result = {};
  for (const conflict of conflicts) {
    const ids = new Set([conflict.firstEntityId, conflict.secondEntityId]);
    result[`${conflict.firstEntityId}:${conflict.secondEntityId}`] = operations
      .map((operation, index) => {
        const args = operation.args ?? {};
        const referencesConflict = [
          args.id,
          args.objectId,
          args.characterId,
          args.firstCharacterId,
          args.secondCharacterId,
          args.riderId,
        ].some((id) => ids.has(id));
        if (!referencesConflict) return null;
        const relevantArgs = {};
        for (const key of [
          'id', 'objectId', 'characterId', 'pathObjectId', 'pathComponentId',
          'startFrame', 'endFrame', 'durationFrames', 'frame', 'property',
          'x', 'y', 'points', 'loop', 'targetState',
        ]) {
          if (args[key] !== undefined) relevantArgs[key] = args[key];
        }
        return { index, tool: operation.tool, args: relevantArgs };
      })
      .filter(Boolean);
  }
  return result;
}

function formatCharacterSpacingCorrection(conflicts, correctionEffectiveness = null) {
  if (!Array.isArray(conflicts) || conflicts.length === 0) return '';
  return [
    'Composition validation failed.',
    ...conflicts.map((conflict) => {
      const frames = conflict.conflictingFrames?.length
        ? ` Conflicting animation frames: ${conflict.conflictingFrames.join(', ')}${conflict.omittedConflictingFrameCount ? `, plus ${conflict.omittedConflictingFrameCount} more` : ''}.`
        : '';
      const bounds = conflict.firstBounds && conflict.secondBounds
        ? ` Current transformed bounds: ${conflict.firstEntityId}=${JSON.stringify(conflict.firstBounds)}, ${conflict.secondEntityId}=${JSON.stringify(conflict.secondBounds)}.`
        : '';
      return `${conflict.firstEntityName} (${conflict.firstEntityId}) and ${conflict.secondEntityName} (${conflict.secondEntityId}) have ${conflict.measuredClearancePx}px clearance. Required minimum: ${conflict.requiredClearancePx}px; target: ${conflict.targetClearancePx}px; increase clearance by at least ${conflict.requiredIncreasePx ?? Math.max(0, conflict.requiredClearancePx - conflict.measuredClearancePx)}px to pass, and preferably by ${conflict.targetIncreasePx ?? Math.max(0, conflict.targetClearancePx - conflict.measuredClearancePx)}px to reach the target.${frames}${bounds}`;
    }),
    'Move one or both conflicting characters apart by correcting their positions, scales, rotations, or motion paths using complete transformed bounds. Check approach, interaction, and final animation frames.',
    'Change the relevant add_character x/y, set_keyframe values, walk_path points, or transition root targets in the returned operations; do not only describe a correction. Preserve every named object and action, and verify the corrected coordinates differ from the rejected values.',
    'Preserve stable identities, the intended interaction, and requested walking and waving animations. Aim for 48px clearance; never fall below the strict 32px minimum.',
    ...(correctionEffectiveness?.improved === false
      ? [`The previous correction did not improve measured clearance: it remained ${correctionEffectiveness.conflicts?.[0]?.measuredClearancePx}px after a previous ${correctionEffectiveness.conflicts?.[0]?.previousMeasuredClearancePx}px measurement. Geometry may have changed without improving separation; change every controlling root/keyframe/path target at the reported frames and verify the final complete proposal after all later operations.`]
      : []),
  ].join('\n');
}

function compareCompositionCorrection(previous, current) {
  if (!previous?.length || !current?.length) return null;
  const previousByPair = new Map(
    previous.map((conflict) => [
      `${conflict.firstEntityId}:${conflict.secondEntityId}`,
      conflict,
    ]),
  );
  const comparisons = current.map((conflict) => {
    const prior = previousByPair.get(
      `${conflict.firstEntityId}:${conflict.secondEntityId}`,
    );
    if (!prior) return null;
    return {
      firstEntityId: conflict.firstEntityId,
      secondEntityId: conflict.secondEntityId,
      previousMeasuredClearancePx: prior.measuredClearancePx,
      measuredClearancePx: conflict.measuredClearancePx,
      improved: conflict.measuredClearancePx > prior.measuredClearancePx,
      geometryChanged:
        JSON.stringify(conflict.firstBounds) !== JSON.stringify(prior.firstBounds) ||
        JSON.stringify(conflict.secondBounds) !== JSON.stringify(prior.secondBounds),
      previousFrames: prior.conflictingFrames ?? [],
      frames: conflict.conflictingFrames ?? [],
    };
  }).filter(Boolean);
  if (!comparisons.length) return null;
  return {
    improved: comparisons.every((comparison) => comparison.improved),
    conflicts: comparisons,
  };
}

function formatLayerOrderCorrection(conflicts) {
  if (!Array.isArray(conflicts) || conflicts.length === 0) return '';
  return [
    'Explicit layer-order validation failed.',
    ...conflicts.map(
      (conflict) =>
        `"${conflict.behindObjectId}" must be behind "${conflict.inFrontOfObjectId}": ${conflict.message}`,
    ),
    'Preserve the declared relationship and use reorder_layer to correct the actual stack. Do not change unrelated depthRole metadata or remove scene objects.',
  ].join('\n');
}

function formatCharacterAnimationCorrection(conflicts) {
  if (!Array.isArray(conflicts) || conflicts.length === 0) return '';
  return [
    'Character animation validation failed.',
    ...conflicts.map(
      (conflict) =>
        `"${conflict.characterName}" (${conflict.characterId}) has no editable timeline keyframes (root keys=${conflict.rootKeyframeCount}; rig keys=${conflict.partKeyframeCount}).`,
    ),
    'For every intended movement or action, add the matching tool: use walk_path/set_keyframe for travel or entrance/exit, and apply_character_action/pose/gesture/interaction for visible rig motion. Re-analyze timeline:true and preserve the character IDs declared in the outline.',
  ].join('\n');
}

function formatPathMotionCorrection(conflicts) {
  if (!Array.isArray(conflicts) || conflicts.length === 0) return '';
  return [
    'Path-motion validation failed.',
    ...conflicts.map(
      (conflict) =>
        `walk_path for character ${conflict.characterId} targets pathObjectId "${conflict.pathObjectId}" and pathComponentId "${conflict.pathComponentId}", but that target is not a valid assembly path.`,
    ),
    'Correct the complete operations by creating or selecting an assembly with an open path component, then use the exact component id declared by that custom assembly or the full instantiated component ID for a template. Do not target a primitive platform or invent a path ID. If no suitable path exists, use set_keyframe root motion instead. Revalidate the corrected scene before returning it.',
  ].join('\n');
}

function formatStageBoundaryCorrection(conflicts) {
  if (!Array.isArray(conflicts) || conflicts.length === 0) return '';
  return [
    'Stage-boundary validation failed.',
    'The stage is 1280x720 pixels with origin (0,0) at top-left, +x to the right, and +y downward.',
    ...conflicts.map((conflict) => {
      const bounds = conflict.boundingBox;
      const overflow = Object.entries(conflict.overflow ?? {})
        .filter(([, amount]) => amount > 0)
        .map(([edge, amount]) => `${edge}=${amount}px`)
        .join(', ');
      return `${conflict.objectName} (${conflict.objectId}): actual bounding box left=${bounds.left}, top=${bounds.top}, right=${bounds.right}, bottom=${bounds.bottom}; stage=${conflict.stage.width}x${conflict.stage.height}; overflow=${overflow}.`;
    }),
    'Correct the object or assembly origin, scale, or rotation so its entire transformed bounding box fits inside the stage. Account for template local bounds and nested component offsets. Do not merely clamp coordinates or remove required story content.',
  ].join('\n');
}

async function materializeStoryGenerationProposal(outlineInput, project, signal) {
  const outline = normalizeStoryGenerationOutline(outlineInput);
  const scenes = [];
  const scenePlans = [];
  const unsupportedCapabilities = new Set(outline.unsupportedCapabilities);

  for (const [index, outlineScene] of outline.scenes.entries()) {
    if (signal?.aborted) {
      throw new Error('Story generation was cancelled.');
    }
    const seedProject = createProject(
      [],
      outlineScene.name,
      outlineScene.durationSeconds,
      project.assets ?? [],
      createDefaultCamera(project.width, project.height),
    );
    const execution = await executeAnimationPlan(
      seedProject,
      outlineScene.animationPlan,
      { signal },
    );
    validateGeneratedScene(execution.project, execution.plan, '');
    const sceneId = `story-scene-${index + 1}`;
    scenes.push({
      id: sceneId,
      name: outlineScene.name,
      summary: outlineScene.summary,
      transitionToNext: outlineScene.transitionToNext,
      project: execution.project,
    });
    scenePlans.push({
      sceneId,
      summary: execution.summary,
      unsupportedCapabilities: execution.unsupportedCapabilities,
      operations: execution.plan.operations,
    });
    for (const capability of execution.unsupportedCapabilities) {
      unsupportedCapabilities.add(capability);
    }
  }

  const story = createStory(
    outline.title,
    scenes,
    scenes[0].id,
    {
      entities: outline.entities.map(
        ({ id, kind, name, sceneStates }) => ({
          id,
          kind,
          name,
          sceneStates,
        }),
      ),
    },
  );
  const continuityReport = analyzeStoryContinuity(story);
  if (!continuityReport.valid) {
    throw new Error(
      `The generated storyboard failed cross-scene continuity validation: ${continuityReport.issues.map((issue) => issue.message).join(' ')}`,
    );
  }
  for (const scene of story.scenes) {
    const validation = validateStoryContinuityProposal(
      scene.project,
      createStoryContinuityContext(story, scene.id),
    );
    if (!validation.valid) {
      throw new Error(
        `Scene "${scene.name}" failed continuity validation: ${validation.issues.map((issue) => issue.message).join(' ')}`,
      );
    }
  }

  const proposal = validateStoryGenerationProposal({
    type: STORY_GENERATION_PROPOSAL_TYPE,
    title: outline.title,
    summary: outline.summary,
    assetIds: (project.assets ?? []).map((asset) => asset.id),
    unsupportedCapabilities: [...unsupportedCapabilities],
    clarifications: outline.clarifications,
    story,
    scenePlans,
  });
  return {
    ...proposal,
    story: {
      ...proposal.story,
      scenes: proposal.story.scenes.map((scene) => {
        const { assets, ...projectWithoutAssets } = scene.project;
        return { ...scene, project: projectWithoutAssets };
      }),
    },
  };
}

export async function generateAnimationPlan(
  { prompt, project, mode = 'scene', storyContext, continuityContext },
  {
    apiKey,
    model,
    provider,
    fetchImpl = fetch,
    signal: requestSignal,
  } = {},
) {
  if (typeof prompt !== 'string' || !prompt.trim()) {
    throw new Error('Enter an animation description.');
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    throw new Error(`Prompt must be ${MAX_PROMPT_LENGTH} characters or fewer.`);
  }
  if (!['scene', 'repair', 'story_transition', 'story_generation'].includes(mode)) {
    throw new Error(`Unsupported planning mode "${mode}".`);
  }
  const normalizedStoryContext =
    mode === 'story_transition'
      ? normalizeStoryTransitionContext(storyContext)
      : null;
  const normalizedContinuityContext =
    mode === 'scene' && continuityContext !== undefined
      ? normalizeStoryContinuityContext(continuityContext)
      : null;
  const configuredProvider =
    provider ?? process.env.LLM_PROVIDER?.trim().toLowerCase();
  const resolvedProvider =
    configuredProvider ||
    (process.env.OPENROUTER_API_KEY ? 'openrouter' : 'openai');
  if (!['openai', 'openrouter'].includes(resolvedProvider)) {
    throw new Error(`Unsupported LLM provider "${resolvedProvider}".`);
  }
  const resolvedApiKey =
    apiKey ??
    (resolvedProvider === 'openrouter'
      ? process.env.OPENROUTER_API_KEY
      : process.env.OPENAI_API_KEY);
  if (!resolvedApiKey) {
    const error = new Error(
      resolvedProvider === 'openrouter'
        ? 'AI generation is not configured. Set OPENROUTER_API_KEY on the server.'
        : 'AI generation is not configured. Set OPENAI_API_KEY on the server.',
    );
    error.statusCode = 503;
    throw error;
  }
  const resolvedModel =
    model ??
    (resolvedProvider === 'openrouter'
      ? process.env.OPENROUTER_MODEL || OPENROUTER_DEFAULT_MODEL
      : process.env.OPENAI_MODEL || DEFAULT_MODEL);
  const responseFormat =
    resolvedProvider === 'openrouter' && mode === 'story_generation'
      ? {
          type: 'json_schema',
          json_schema: {
            name: 'animator_story_outline',
            strict: false,
            schema: STORY_OUTLINE_JSON_SCHEMA,
          },
        }
      : { type: 'json_object' };

  const normalizedProject =
    mode === 'story_transition'
      ? null
      : parseProject(JSON.stringify(project));
  const storyGenerationContext =
    mode === 'story_generation'
      ? buildProjectContext(normalizedProject, prompt)
      : null;
  const storyAssetLibrary =
    mode === 'story_generation'
      ? (normalizedProject.assets ?? []).map((asset) => ({
          id: asset.id,
          name: asset.name,
          mimeType: asset.mimeType,
          kind: asset.kind,
          category: asset.category,
          tags: asset.tags,
          width: asset.width,
          height: asset.height,
          origin: asset.origin,
          editableParts: asset.editableParts,
        }))
      : null;
  const generationStartedAt = Date.now();
  const generationDurationMs = () =>
    Math.max(0, Date.now() - generationStartedAt);
  const controller = new AbortController();
  let abortSource = '';
  const abortController = (source) => {
    if (controller.signal.aborted) return;
    abortSource = source;
    controller.abort();
  };
  const createAbortError = (attempt) => {
    const source = abortSource || 'client_disconnect';
    const error = new Error(
      'The LLM request was cancelled because the client disconnected.',
    );
    error.name = 'AbortError';
    error.statusCode = 499;
    error.providerMetadata = {
      provider: resolvedProvider,
      model: resolvedModel,
      requestedModel: resolvedModel,
      attempt,
      errorCategory: source,
      abortSource: source,
      contentType: 'unavailable',
      responsePreview: '[client disconnected]',
    };
    return error;
  };
  const abortRequest = () => abortController('client_disconnect');
  requestSignal?.addEventListener('abort', abortRequest, { once: true });
  if (requestSignal?.aborted) abortRequest();
  let selectedToolSchemas = selectAnimationToolSchemas(prompt, mode);
  let messages = [
    { role: 'system', content: createSystemPrompt(mode, selectedToolSchemas) },
    {
      role: 'user',
      content:
        mode === 'story_transition'
          ? JSON.stringify({
              request: prompt.trim(),
              storyboard: normalizedStoryContext,
            })
          : mode === 'story_generation'
            ? JSON.stringify({
                request: prompt.trim(),
                stage: {
                  width: normalizedProject.width,
                  height: normalizedProject.height,
                },
                assetLibrary: storyAssetLibrary,
                assetSearch: storyGenerationContext.assetSearch,
              })
          : JSON.stringify({
              request: prompt.trim(),
              currentProject: buildProjectContext(normalizedProject, prompt),
              ...(normalizedContinuityContext
                ? { storyContinuity: normalizedContinuityContext }
                : {}),
            }),
    },
  ];
  const logAttemptFailure = (metadata) =>
    logProviderDiagnostics({
      ...metadata,
      generationDurationMs: generationDurationMs(),
    });
  let retryRelevantObjectIds = new Set();
  let previousValidationError = '';
  let previousCompositionConflicts = [];
  let compositionCorrectionHistory = [];
  const retryWithJsonReminder = (reason, previousContent = '') => {
    messages = [
      ...messages,
      ...(previousContent
        ? [{ role: 'assistant', content: previousContent }]
        : []),
      {
        role: 'user',
        content: `The previous completion ${reason}. Return one complete JSON object matching the requested schema, without markdown or commentary.`,
      },
    ];
  };
  try {
    for (let attempt = 0; attempt <= MAX_PLAN_CORRECTION_ATTEMPTS; attempt += 1) {
      if (controller.signal.aborted) {
        throw createAbortError(attempt + 1);
      }
      let response;
      try {
        response = await fetchImpl(
          resolvedProvider === 'openrouter'
            ? 'https://openrouter.ai/api/v1/chat/completions'
            : 'https://api.openai.com/v1/chat/completions',
          {
            method: 'POST',
            headers: {
              Authorization: `Bearer ${resolvedApiKey}`,
              'Content-Type': 'application/json',
              ...(resolvedProvider === 'openrouter'
                ? { 'X-Title': 'Animator 2D Scene Editor' }
                : {}),
            },
            body: JSON.stringify({
              model: resolvedModel,
              temperature: 0,
              max_tokens: MAX_LLM_OUTPUT_TOKENS,
              ...(resolvedProvider === 'openrouter'
                ? { reasoning: { max_tokens: 5_000, exclude: true } }
                : {}),
              ...(resolvedProvider === 'openrouter'
                ? { provider: { require_parameters: true } }
                : {}),
              response_format: responseFormat,
              messages,
            }),
            signal: controller.signal,
          },
        );
      } catch (error) {
        if (controller.signal.aborted) {
          throw createAbortError(attempt + 1);
        }
        const providerError = new Error('Unable to reach the configured LLM provider.');
        providerError.statusCode = 502;
        providerError.providerMetadata = {
          provider: resolvedProvider,
          model: resolvedModel,
          requestedModel: resolvedModel,
          attempt: attempt + 1,
          errorCategory: 'network_error',
          contentType: 'unavailable',
          responsePreview: '[no HTTP response]',
        };
        throw providerError;
      }

      if (!response.ok) {
        const { detail: providerDetail, responsePreview } = await readProviderError(
          response,
          { apiKey: resolvedApiKey, prompt, project: normalizedProject },
        );
        if (controller.signal.aborted) {
          throw createAbortError(attempt + 1);
        }
        const unsupportedStructuredOutput =
          resolvedProvider === 'openrouter' &&
          [400, 404, 422].includes(response.status) &&
          /no endpoints?|no providers?|requested parameters|response[_ -]?format|structured[_ -]?outputs?/i.test(
            providerDetail,
          );
        const metadata = createProviderResponseMetadata(
          response,
          resolvedProvider,
          resolvedModel,
          attempt,
          unsupportedStructuredOutput
            ? 'unsupported_structured_output_model'
            : 'provider_http_error',
          responsePreview,
        );
        const message =
          unsupportedStructuredOutput
            ? `OpenRouter model "${resolvedModel}" has no endpoint supporting the structured JSON parameters required by this request. Choose a model with response_format and structured_outputs support.`
            : response.status === 401 || response.status === 403
            ? `${resolvedProvider === 'openrouter' ? 'OpenRouter' : 'OpenAI'} rejected the API key (HTTP ${response.status}). Verify ${resolvedProvider === 'openrouter' ? 'OPENROUTER_API_KEY' : 'OPENAI_API_KEY'} in the server environment and replace any revoked key.`
            : response.status === 402
              ? `${resolvedProvider === 'openrouter' ? 'OpenRouter' : 'OpenAI'} returned HTTP 402 (payment required). Check the provider account's credits, billing status, and model access.`
            : `The LLM provider returned HTTP ${response.status}${providerDetail ? `: ${providerDetail}` : '.'}`;
        const error = new Error(message);
        error.providerMetadata = metadata;
        error.statusCode = unsupportedStructuredOutput ? 400 : 502;
        throw error;
      }
      const responseRedactions = {
        apiKey: resolvedApiKey,
        prompt,
        project: normalizedProject,
      };
      let rawCompletion;
      try {
        rawCompletion =
          typeof response.text === 'function'
            ? await response.text()
            : JSON.stringify(await response.json());
      } catch {
        if (controller.signal.aborted) {
          throw createAbortError(attempt + 1);
        }
        const metadata = createProviderResponseMetadata(
          response,
          resolvedProvider,
          resolvedModel,
          attempt,
          'response_body_read',
          '[body preview unavailable]',
        );
        const error = new Error(
          `The ${resolvedProvider} provider response body could not be read (model ${resolvedModel}, attempt ${attempt + 1}).`,
        );
        error.providerMetadata = metadata;
        error.statusCode = 502;
        if (attempt < MAX_PLAN_CORRECTION_ATTEMPTS) {
          logAttemptFailure(metadata);
          retryWithJsonReminder('could not be read');
          continue;
        }
        throw error;
      }
      if (controller.signal.aborted) {
        throw createAbortError(attempt + 1);
      }
      if (typeof rawCompletion !== 'string') rawCompletion = '';
      if (!rawCompletion.trim()) {
        const metadata = createProviderResponseMetadata(
          response,
          resolvedProvider,
          resolvedModel,
          attempt,
          'empty_provider_response',
          '[empty body; 0 bytes]',
        );
        const error = new Error(
          `The ${resolvedProvider} provider returned an empty response body (model ${resolvedModel}, attempt ${attempt + 1}).`,
        );
        error.providerMetadata = metadata;
        error.statusCode = 502;
        if (attempt < MAX_PLAN_CORRECTION_ATTEMPTS) {
          logAttemptFailure(metadata);
          retryWithJsonReminder('was an empty HTTP response');
          continue;
        }
        throw error;
      }
      let completion;
      try {
        completion = JSON.parse(rawCompletion);
      } catch {
        const metadata = createProviderResponseMetadata(
          response,
          resolvedProvider,
          resolvedModel,
          attempt,
          'response_json_parse',
          sanitizeProviderResponsePreview(rawCompletion, responseRedactions),
        );
        const error = new Error(
          `The ${resolvedProvider} provider returned a non-JSON completion (model ${resolvedModel}, ${metadata.contentType}, attempt ${attempt + 1}).`,
        );
        error.providerMetadata = metadata;
        error.statusCode = 502;
        if (attempt < MAX_PLAN_CORRECTION_ATTEMPTS) {
          logAttemptFailure(metadata);
          retryWithJsonReminder('was not a valid JSON provider response');
          continue;
        }
        throw error;
      }
      const completionObject =
        completion &&
        typeof completion === 'object' &&
        !Array.isArray(completion)
          ? completion
          : {};
      const choice = completionObject.choices?.[0];
      const content = choice?.message?.content;
      const responseMetadata = {
        ...createProviderResponseMetadata(
          response,
          resolvedProvider,
          completionObject.model ?? resolvedModel,
          attempt,
          'plan_response',
        ),
        requestedModel: resolvedModel,
        ...(typeof completionObject.model === 'string'
          ? { resolvedModel: completionObject.model }
          : {}),
        ...(choice?.finish_reason ? { finishReason: choice.finish_reason } : {}),
        ...(Number.isFinite(completionObject.usage?.completion_tokens)
          ? { completionTokens: completionObject.usage.completion_tokens }
          : {}),
        ...(Number.isFinite(completionObject.usage?.reasoning_tokens)
          ? { reasoningTokens: completionObject.usage.reasoning_tokens }
          : {}),
      };
      if (typeof content !== 'string' || !content.trim()) {
        const finishReason = choice?.finish_reason
          ? ` (finish reason: ${choice.finish_reason})`
          : '';
        const emptyContent = typeof content === 'string';
        const error = new Error(
          emptyContent
            ? `The LLM provider returned empty plan content${finishReason} [${formatProviderMetadata(responseMetadata)}].`
            : `The LLM provider returned no structured plan${finishReason} [${formatProviderMetadata(responseMetadata)}].`,
        );
        error.providerMetadata = {
          ...responseMetadata,
          errorCategory: emptyContent
            ? 'empty_model_response'
            : 'missing_plan_content',
          responsePreview: sanitizeProviderResponsePreview(
            rawCompletion,
            responseRedactions,
          ),
        };
        error.statusCode = 502;
        if (attempt < MAX_PLAN_CORRECTION_ATTEMPTS) {
          logAttemptFailure(error.providerMetadata);
          retryWithJsonReminder(
            emptyContent ? 'contained empty plan content' : 'omitted required plan content',
          );
          continue;
        }
        throw error;
      }
      let plan;
      try {
        plan = parsePlanJson(content);
      } catch (error) {
        const detail = choice?.finish_reason === 'length'
          ? ' The completion was truncated at the provider token limit.'
          : '';
        const parseError = new Error(
          `The LLM provider returned malformed plan JSON.${detail} [${formatProviderMetadata(responseMetadata)}].`,
        );
        parseError.providerMetadata = {
          ...responseMetadata,
          errorCategory: 'plan_json_parse',
          responsePreview: sanitizeProviderResponsePreview(
            content,
            responseRedactions,
          ),
        };
        parseError.statusCode = 502;
        if (attempt < MAX_PLAN_CORRECTION_ATTEMPTS) {
          logAttemptFailure(parseError.providerMetadata);
          retryWithJsonReminder('contained malformed plan JSON', content);
          continue;
        }
        throw parseError;
      }
      try {
        if (mode === 'story_transition') {
          const transitionPlan = validateStoryTransitionPlan(
            plan,
            normalizedStoryContext,
          );
          logProviderCompletion({
            ...responseMetadata,
            totalGenerationDurationMs: generationDurationMs(),
          });
          return transitionPlan;
        }
        if (mode === 'story_generation') {
          const proposal = await materializeStoryGenerationProposal(
            plan,
            normalizedProject,
            controller.signal,
          );
          logProviderCompletion({
            ...responseMetadata,
            totalGenerationDurationMs: generationDurationMs(),
          });
          return proposal;
        }
        validateAnimationPlanShape(plan);
        if (mode === 'repair') {
          const disallowed = plan.operations.find(
            (operation) => !REPAIR_TOOLS.has(operation.tool),
          );
          if (disallowed) {
            throw new Error(
              `Repair plans cannot use "${disallowed.tool}"; only existing-object edits and validation tools are allowed.`,
            );
          }
          const finalOperations = plan.operations.slice(-2);
          if (
            finalOperations[0]?.tool !== 'validate_project' ||
            finalOperations[1]?.tool !== 'analyze_scene_quality' ||
            finalOperations[1].args.timeline !== true
          ) {
            throw new Error(
              'Repair plans must finish with validate_project and analyze_scene_quality with timeline:true.',
            );
          }
        } else {
          validatePromptRequirements(prompt, plan);
        }
        const execution = await executeAnimationPlan(
          normalizedProject,
          plan,
          { signal: controller.signal },
        );
        validateGeneratedScene(
          execution.project,
          plan,
          mode === 'scene' ? prompt : '',
        );
        if (normalizedContinuityContext) {
          const continuityValidation = validateStoryContinuityProposal(
            execution.project,
            normalizedContinuityContext,
          );
          if (!continuityValidation.valid) {
            throw new Error(
              `The proposal failed cross-scene continuity validation: ${continuityValidation.issues.map((issue) => issue.message).join(' ')}`,
            );
          }
        }
        logProviderCompletion({
          ...responseMetadata,
          totalGenerationDurationMs: generationDurationMs(),
        });
        return execution.plan;
      } catch (error) {
        if (controller.signal.aborted) {
          throw createAbortError(attempt + 1);
        }
        if (
          attempt === MAX_PLAN_CORRECTION_ATTEMPTS
        ) {
          if (error instanceof Error && !error.message.includes('provider=')) {
            error.message = `${error.message} [${formatProviderMetadata({
              provider: resolvedProvider,
              model: resolvedModel,
              attempt: attempt + 1,
            })}]`;
          }
          if (error && typeof error === 'object' && !error.providerMetadata) {
            error.providerMetadata = {
              ...responseMetadata,
              errorCategory: 'plan_validation',
              ...(Array.isArray(error.rejectedFieldPaths)
                ? { rejectedFieldPaths: error.rejectedFieldPaths }
                : {}),
              responsePreview: sanitizeProviderResponsePreview(
                content,
                responseRedactions,
              ),
            };
          }
          if (error && typeof error === 'object' && !error.statusCode) {
            error.statusCode = 502;
          }
          if (error && typeof error === 'object' && compositionCorrectionHistory.length) {
            error.compositionCorrectionHistory = compositionCorrectionHistory;
            if (error.providerMetadata) {
              error.providerMetadata.compositionCorrectionHistory =
                compositionCorrectionHistory;
            }
          }
          throw error;
        }
        const validationError =
          error instanceof Error ? error.message : 'Unknown validation error.';
        const compactValidation = compactValidationError(validationError);
        const repeatedValidationError =
          previousValidationError !== '' &&
          previousValidationError === compactValidation;
        if (mode !== 'story_transition') {
          retryRelevantObjectIds = collectFocusedRetryObjectIds(
            normalizedProject,
            validationError,
            retryRelevantObjectIds,
          );
        }
        previousValidationError = compactValidation;
        const rejectedFieldPaths = Array.isArray(error?.rejectedFieldPaths)
          ? error.rejectedFieldPaths
          : [];
        const compositionConflicts = Array.isArray(error?.compositionConflicts)
          ? error.compositionConflicts
          : [];
        const compositionEffectiveness = compareCompositionCorrection(
          previousCompositionConflicts,
          compositionConflicts,
        );
        if (compositionConflicts.length) {
          compositionCorrectionHistory = [
            ...compositionCorrectionHistory,
            {
              attempt: attempt + 1,
              conflicts: compositionConflicts.map((conflict) => ({
                firstEntityId: conflict.firstEntityId,
                secondEntityId: conflict.secondEntityId,
                measuredClearancePx: conflict.measuredClearancePx,
                requiredClearancePx: conflict.requiredClearancePx,
                conflictingFrames: conflict.conflictingFrames ?? [],
                firstBounds: conflict.firstBounds,
                secondBounds: conflict.secondBounds,
                controllingOperations: conflict.controllingOperations ?? [],
              })),
              ...(compositionEffectiveness
                ? { effectiveness: compositionEffectiveness }
                : {}),
            },
          ].slice(-3);
          previousCompositionConflicts = compositionConflicts;
        }
        const stageBoundaryConflicts = Array.isArray(
          error?.stageBoundaryConflicts,
        )
          ? error.stageBoundaryConflicts
          : [];
        const layerOrderConflicts = Array.isArray(error?.layerOrderConflicts)
          ? error.layerOrderConflicts
          : [];
        const characterAnimationConflicts = Array.isArray(
          error?.characterAnimationConflicts,
        )
          ? error.characterAnimationConflicts
          : [];
        const pathMotionConflicts =
          error?.operation?.tool === 'walk_path' && error.operation.args
            ? [{
                characterId: error.operation.args.characterId,
                pathObjectId: error.operation.args.pathObjectId,
                pathComponentId: error.operation.args.pathComponentId,
                message: error.toolError?.message ?? validationError,
              }]
            : [];
        selectedToolSchemas = selectAnimationToolSchemas(
          prompt,
          mode,
          validationError,
        );
        messages = [
          {
            role: 'system',
            content: createSystemPrompt(mode, selectedToolSchemas),
          },
          {
            role: 'user',
            content:
              mode === 'story_transition'
                ? JSON.stringify({
                    request: prompt.trim(),
                    validationError: compactValidation,
                    correctionInstructions:
                      'The previous transition plan was rejected and not applied. Correct only the transition operations and use adjacent scene IDs from the supplied storyboard.',
                    storyboard: normalizedStoryContext,
                  })
                : mode === 'story_generation'
                  ? JSON.stringify({
                      request: prompt.trim(),
                      validationError: compactValidation,
                      compositionConflicts,
                      compositionCorrectionHistory,
                      stageBoundaryConflicts,
                      layerOrderConflicts,
                      characterAnimationConflicts,
                      pathMotionConflicts,
                      correctionInstructions: [
                        'The complete storyboard proposal was rejected and no scene or project was changed.',
                        'Return the full corrected animator-story-outline, preserving the original user request and generic planning approach.',
                        ...(compositionConflicts.length
                          ? [formatCharacterSpacingCorrection(compositionConflicts, compositionEffectiveness)]
                          : []),
                        ...(stageBoundaryConflicts.length
                          ? [formatStageBoundaryCorrection(stageBoundaryConflicts)]
                          : []),
                        ...(layerOrderConflicts.length
                          ? [formatLayerOrderCorrection(layerOrderConflicts)]
                          : []),
                        ...(characterAnimationConflicts.length
                          ? [formatCharacterAnimationCorrection(characterAnimationConflicts)]
                          : []),
                        ...(pathMotionConflicts.length
                          ? [formatPathMotionCorrection(pathMotionConflicts)]
                          : []),
                        rejectedFieldPaths.length
                          ? `Remove the unsupported properties at these JSON paths: ${rejectedFieldPaths.join(', ')}. Do not rename them, wrap the outline, or replace them with additional fields.`
                          : 'Use only the keys explicitly listed in the outline schema; do not add wrapper fields or separate characters, locations, actions, or timeline properties.',
                        `This is correction attempt ${attempt + 1} of ${MAX_PLAN_CORRECTION_ATTEMPTS}; do not repeat the rejected structure.`,
                        'Fix every reported schema, scene-plan, animation, or continuity error. Keep all scene operations within their own scene and preserve stable IDs.',
                        ASSEMBLY_COMPONENT_INSTRUCTIONS,
                        'Use the same asset IDs and available tools; do not claim unsupported steps as completed.',
                      ].join('\n'),
                      stage: {
                        width: normalizedProject.width,
                        height: normalizedProject.height,
                      },
                      assetLibrary: storyAssetLibrary,
                      assetSearch: storyGenerationContext.assetSearch,
                    })
                : JSON.stringify({
                    request: prompt.trim(),
                    validationError: compactValidation,
                    correctionInstructions: [
                      'Your previous plan failed validation and was not applied.',
                      'Correct every named object in the validation error by changing its operation arguments and moving it clear of the reported geometry. Do not repeat the same coordinates or merely describe a correction; return the complete corrected plan.',
                      ...(compositionConflicts.length
                        ? [formatCharacterSpacingCorrection(compositionConflicts, compositionEffectiveness)]
                        : []),
                      ...(stageBoundaryConflicts.length
                        ? [formatStageBoundaryCorrection(stageBoundaryConflicts)]
                        : []),
                      ...(layerOrderConflicts.length
                        ? [formatLayerOrderCorrection(layerOrderConflicts)]
                        : []),
                      ...(characterAnimationConflicts.length
                        ? [formatCharacterAnimationCorrection(characterAnimationConflicts)]
                        : []),
                      ...(pathMotionConflicts.length
                        ? [formatPathMotionCorrection(pathMotionConflicts)]
                        : []),
                      ASSEMBLY_COMPONENT_INSTRUCTIONS,
                      'The JSON root may contain only summary, unsupportedCapabilities, and operations; each operation may contain only tool, args, and optional dependsOn. Preserve the original scene request and capabilities.',
                      'Follow every tool argument schema and include all required fields; for set_keyframe, property, frame, value, and objectId are mandatory, and component tracks use componentId. All primitive and component fill fields must be valid six-digit hex colors like #3f9b62, never named colors.',
                    ].join('\n'),
                    currentProject: buildFocusedRetryContext(
                      normalizedProject,
                      prompt,
                      validationError,
                      {
                        previousObjectIds: retryRelevantObjectIds,
                        expandProjectContext:
                          attempt >= 1 || repeatedValidationError,
                      },
                    ),
                    stageBoundaryConflicts,
                    layerOrderConflicts,
                    characterAnimationConflicts,
                    pathMotionConflicts,
                    compositionCorrectionHistory,
                  }),
          },
        ];
      }
    }
    throw new Error('The generated plan could not be validated.');
  } catch (error) {
    if (error && typeof error === 'object' && error.providerMetadata) {
      error.providerMetadata = {
        ...error.providerMetadata,
        totalGenerationDurationMs: generationDurationMs(),
      };
    }
    throw error;
  } finally {
    requestSignal?.removeEventListener('abort', abortRequest);
  }
}

function sendJson(response, statusCode, body) {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

function readProviderHeader(response, name, fallback = '') {
  try {
    return response.headers?.get?.(name) ?? fallback;
  } catch {
    return fallback;
  }
}

function collectProjectDiagnosticRedactions(project) {
  const values = new Set();
  const sensitiveField =
    /(?:id|name|text|title|label|description|caption|alt|asset|file|path|source|src|url|data|svg)/i;
  const visit = (value, key = '') => {
    if (typeof value === 'string') {
      if (sensitiveField.test(key) && value.length >= 3 && value.length <= 512) {
        values.add(value);
      }
      return;
    }
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, key));
      return;
    }
    if (value && typeof value === 'object') {
      Object.entries(value).forEach(([childKey, child]) => visit(child, childKey));
    }
  };
  visit(project);
  return [...values].sort((left, right) => right.length - left.length);
}

function sanitizeProviderResponsePreview(raw, { apiKey, prompt, project } = {}) {
  const rawBody = String(raw ?? '');
  if (!rawBody) return '[empty body; 0 bytes]';

  let preview = rawBody.slice(0, 4096);
  const redactions = [
    apiKey,
    prompt,
    ...collectProjectDiagnosticRedactions(project),
  ]
    .filter((value) => typeof value === 'string' && value.length >= 3)
    .sort((left, right) => right.length - left.length);
  for (const value of new Set(redactions)) {
    preview = preview.split(value).join('[redacted-request-content]');
  }

  preview = preview
    .replace(/Bearer\s+[^\s,;"'}]+/gi, 'Bearer [redacted]')
    .replace(
      /((?:api[_ -]?key|access[_ -]?token|secret)\s*[:=]\s*)["']?[^,\s;"'}]+/gi,
      '$1[redacted]',
    )
    .replace(/\b(?:sk|or-v1)-[A-Za-z0-9_-]{8,}\b/gi, '[redacted-key]')
    .replace(/\b[\w.%+-]+@[\w.-]+\.[A-Za-z]{2,}\b/g, '[redacted-email]')
    .replace(/data:[^,\s]{1,80},[A-Za-z0-9+/=_-]{16,}/gi, '[redacted-data-uri]')
    .replace(/\b\d{3,}\b/g, '[redacted-number]')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const byteLength = Buffer.byteLength(rawBody, 'utf8');
  return `[${byteLength} bytes] ${preview.slice(0, MAX_PROVIDER_DIAGNOSTIC_PREVIEW_LENGTH)}`;
}

function createProviderResponseMetadata(
  response,
  provider,
  model,
  attempt,
  errorCategory,
  responsePreview,
) {
  const requestId = readProviderHeader(response, 'x-request-id')
    .replace(/[^A-Za-z0-9._:-]/g, '_')
    .slice(0, 120);
  return {
    provider,
    model: String(model ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .slice(0, 120),
    requestedModel: String(model ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .slice(0, 120),
    ...(Number.isFinite(response.status) ? { status: response.status } : {}),
    contentType: String(
      readProviderHeader(response, 'content-type', 'unknown content type'),
    )
      .replace(/[\u0000-\u001f\u007f]/g, '')
      .slice(0, 120),
    ...(requestId ? { requestId } : {}),
    attempt: attempt + 1,
    errorCategory,
    ...(responsePreview ? { responsePreview } : {}),
  };
}

function logProviderDiagnostics(metadata) {
  if (!metadata || typeof metadata !== 'object') return;
  const safeField = (value, maxLength) =>
    String(value ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, maxLength);
  const diagnostic = {
    provider: safeField(metadata.provider, 40),
    model: safeField(metadata.model, 120),
    ...(metadata.requestedModel
      ? { requestedModel: safeField(metadata.requestedModel, 120) }
      : {}),
    ...(metadata.resolvedModel
      ? { resolvedModel: safeField(metadata.resolvedModel, 120) }
      : {}),
    status: metadata.status,
    contentType: safeField(metadata.contentType, 120),
    requestId: safeField(metadata.requestId, 120),
    attempt: metadata.attempt,
    errorCategory: safeField(metadata.errorCategory, 80),
    ...(metadata.abortSource
      ? { abortSource: safeField(metadata.abortSource, 80) }
      : {}),
    ...(metadata.finishReason
      ? { finishReason: safeField(metadata.finishReason, 80) }
      : {}),
    ...(Number.isFinite(metadata.completionTokens)
      ? { completionTokens: metadata.completionTokens }
      : {}),
    ...(Number.isFinite(metadata.reasoningTokens)
      ? { reasoningTokens: metadata.reasoningTokens }
      : {}),
    ...(Number.isFinite(metadata.generationDurationMs)
      ? { generationDurationMs: metadata.generationDurationMs }
      : {}),
    ...(Number.isFinite(metadata.totalGenerationDurationMs)
      ? { totalGenerationDurationMs: metadata.totalGenerationDurationMs }
      : {}),
    ...(Array.isArray(metadata.rejectedFieldPaths)
      ? {
          rejectedFieldPaths: metadata.rejectedFieldPaths
            .slice(0, 8)
            .map((path) => safeField(path, 160)),
        }
      : {}),
    ...(Array.isArray(metadata.compositionCorrectionHistory)
      ? {
          compositionCorrectionHistory: metadata.compositionCorrectionHistory
            .slice(-3)
            .map((entry) => ({
              attempt: entry.attempt,
              conflicts: (entry.conflicts ?? []).slice(0, 8).map((conflict) => ({
                firstEntityId: safeField(conflict.firstEntityId, 80),
                secondEntityId: safeField(conflict.secondEntityId, 80),
                measuredClearancePx: conflict.measuredClearancePx,
                requiredClearancePx: conflict.requiredClearancePx,
                conflictingFrames: (conflict.conflictingFrames ?? []).slice(0, 20),
                firstBounds: conflict.firstBounds,
                secondBounds: conflict.secondBounds,
                controllingOperations: (conflict.controllingOperations ?? []).slice(0, 20),
              })),
              ...(entry.effectiveness
                ? { effectiveness: entry.effectiveness }
                : {}),
            })),
        }
      : {}),
    responsePreview: safeField(metadata.responsePreview, 280),
  };
  console.warn(`[aiPlanner] Provider failure ${JSON.stringify(diagnostic)}`);
}

function logProviderCompletion(metadata) {
  const safeField = (value, maxLength) =>
    String(value ?? '')
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, maxLength);
  const diagnostic = {
    provider: safeField(metadata.provider, 40),
    requestedModel: safeField(metadata.requestedModel, 120),
    resolvedModel: safeField(metadata.resolvedModel ?? 'not reported', 120),
    status: metadata.status,
    requestId: safeField(metadata.requestId, 120),
    attempt: metadata.attempt,
    finishReason: safeField(metadata.finishReason ?? 'not reported', 80),
    totalGenerationDurationMs: metadata.totalGenerationDurationMs,
    ...(Number.isFinite(metadata.completionTokens)
      ? { completionTokens: metadata.completionTokens }
      : {}),
    ...(Number.isFinite(metadata.reasoningTokens)
      ? { reasoningTokens: metadata.reasoningTokens }
      : {}),
  };
  console.info(`[aiPlanner] Provider completion ${JSON.stringify(diagnostic)}`);
}

async function readProviderError(response, redactions) {
  if (typeof response.text !== 'function') {
    return { detail: '', responsePreview: '[body preview unavailable]' };
  }
  try {
    const raw = await response.text();
    if (!raw) return { detail: '', responsePreview: '[empty body; 0 bytes]' };
    let detail = raw;
    try {
      const parsed = JSON.parse(raw);
      detail = parsed?.error?.message ?? parsed?.message ?? raw;
    } catch {
      // Keep bounded plain text when a provider does not return JSON.
    }
    return {
      detail: String(detail)
        .replace(/Bearer\s+[A-Za-z0-9._~-]+/gi, 'Bearer <redacted>')
        .replace(/(api[_ -]?key\s*[:=]\s*)[^\s,;]+/gi, '$1<redacted>')
        .slice(0, 600),
      responsePreview: sanitizeProviderResponsePreview(raw, redactions),
    };
  } catch {
    return {
      detail: '',
      responsePreview: '[body preview unavailable: response body could not be read]',
    };
  }
}

function formatProviderMetadata(metadata) {
  return Object.entries(metadata)
    .filter(([, value]) => value !== undefined && value !== '')
    .map(([key, value]) => `${key}=${String(value).replace(/[\[\]<>\s]/g, '_')}`)
    .join(', ');
}

function parsePlanJson(content) {
  const normalized = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(normalized);
}

async function readJsonBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > MAX_REQUEST_BYTES) {
      const error = new Error('Request body exceeds the 12 MB limit.');
      error.statusCode = 413;
      throw error;
    }
  }
  try {
    return JSON.parse(body);
  } catch {
    const error = new Error('Request body must be valid JSON.');
    error.statusCode = 400;
    throw error;
  }
}

export function createPlanEndpointHandler(options = {}) {
  return async (request, response) => {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendJson(response, 405, { error: 'Method not allowed.' });
    }
    const controller = new AbortController();
    response.on('close', () => {
      if (!response.writableEnded) controller.abort();
    });
    try {
      const input = await readJsonBody(request);
      const plan = await generateAnimationPlan(input, {
        ...options,
        signal: controller.signal,
      });
      return sendJson(response, 200, { plan });
    } catch (error) {
      logProviderDiagnostics(error?.providerMetadata);
      if (response.destroyed) return;
      const statusCode = error.statusCode ?? 400;
      return sendJson(response, statusCode, {
        error: error instanceof Error ? error.message : 'Plan generation failed.',
      });
    }
  };
}
