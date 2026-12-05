// Defines the validated animation-tool API used by the editor and AI planner;
// each operation works on normalized project data and rejects invalid changes.
import { addOrUpdateKeyframe } from './animation.js';
import { createCharacter } from './character.js';
import {
  applyCharacterAction,
  createCharacterInteractionPlan,
  createCharacterActionPlan,
  createSynchronizedWalkingPlan,
  createCharacterActionSequencePlan,
  createCharacterPosePlan,
  createCharacterGesturePlan,
  createCharacterGestureSequencePlan,
  createCharacterEmotionPlan,
  createCharacterEmotionSequencePlan,
  createCharacterMotionTransitionPlan,
  CHARACTER_INTERACTIONS,
  CHARACTER_POSES,
  CHARACTER_GESTURES,
  CHARACTER_EXPRESSIONS,
  MOTION_TRANSITION_STATES,
} from './characterActions.js';
import {
  MAX_DURATION_SECONDS,
  parseProject,
} from './project.js';
import {
  addCameraKeyframe,
  CAMERA_PROPERTIES,
  createDefaultCamera,
  normalizeCamera,
} from './camera.js';
import {
  createObjectFromTemplate,
} from './objectTemplates.js';
import {
  evaluateProjectAtFrame,
  worldPointToAttachmentOffset,
} from './sceneEvaluation.js';
import {
  createPathMotionSamples,
  createWheelMotionKeyframes,
} from './pathMotion.js';
import { analyzeSceneQuality } from './sceneQuality.js';
import { analyzeSceneTimelineQuality } from './sceneQuality.js';
import {
  applyComponentKeyframes,
  createRiderCoordinationPlan,
} from './vehicleMotion.js';

const FRAME_RATE = 30;
const MAX_PREVIEW_SAMPLES = 300;
const CHARACTER_TRANSFORM_PROPERTIES = [
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'opacity',
];
const OBJECT_PROPERTIES = {
  rectangle: [
    ...CHARACTER_TRANSFORM_PROPERTIES,
    'width',
    'height',
    'fill',
    'depthRole',
  ],
  circle: [...CHARACTER_TRANSFORM_PROPERTIES, 'radius', 'fill', 'depthRole'],
  text: [
    ...CHARACTER_TRANSFORM_PROPERTIES,
    'width',
    'fontSize',
    'fill',
    'text',
    'align',
    'depthRole',
  ],
  character: [...CHARACTER_TRANSFORM_PROPERTIES, 'name', 'depthRole'],
  assembly: [...CHARACTER_TRANSFORM_PROPERTIES, 'name', 'depthRole'],
  image: [
    ...CHARACTER_TRANSFORM_PROPERTIES,
    'width',
    'height',
    'name',
    'depthRole',
    'originX',
    'originY',
  ],
};

const COMPONENT_PROPERTIES = [
  'x',
  'y',
  'rotation',
  'scaleX',
  'scaleY',
  'opacity',
  'width',
  'height',
  'radius',
  'fill',
  'text',
  'fontSize',
  'align',
  'cornerRadius',
  'points',
  'tension',
  'closed',
  'stroke',
  'strokeWidth',
];
const COMPONENT_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['id', 'type', 'x', 'y', 'fill'],
  properties: {
    id: { type: 'string' },
    type: { enum: ['rectangle', 'circle', 'text', 'path'] },
    parentId: { type: 'string', nullable: true },
    x: { type: 'number', description: 'Component center/pivot x in parent-local coordinates.' },
    y: { type: 'number', description: 'Component center/pivot y in parent-local coordinates.' },
    rotation: { type: 'number' },
    scaleX: { type: 'number', minimum: 0.01 },
    scaleY: { type: 'number', minimum: 0.01 },
    opacity: { type: 'number', minimum: 0, maximum: 1 },
    width: { type: 'number', minimum: 1 },
    height: { type: 'number', minimum: 1 },
    radius: { type: 'number', minimum: 1 },
    cornerRadius: { type: 'number', minimum: 0 },
    fill: {
      type: 'string',
      pattern: '^#[0-9a-fA-F]{6}$',
      description: 'Six-digit hex color such as #3f9b62.',
    },
    text: { type: 'string' },
    fontSize: { type: 'number', minimum: 1 },
    align: { enum: ['left', 'center', 'right'] },
    points: {
      type: 'array',
      minItems: 8,
      maxItems: 256,
      items: { type: 'number' },
      description:
        'For path components, provide at least 8 numeric values: 4 complete x/y coordinate pairs. Do not provide only two pairs such as [0,0,700,0].',
    },
    tension: { type: 'number', minimum: 0, maximum: 1.5 },
    closed: { type: 'boolean' },
    stroke: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    strokeWidth: { type: 'number', minimum: 0 },
  },
};
const OBJECT_TYPE_SCHEMA = { enum: ['rectangle', 'circle', 'text'] };
export const ANIMATION_TOOL_SCHEMAS = {
  add_image_object: {
    description:
      'Place an imported PNG, WebP, or SVG artwork asset as an independently editable scene object. x/y locate the instance origin; originX/originY are normalized source-art coordinates from 0 to 1 and default to the asset origin.',
    required: ['id', 'assetId', 'x', 'y'],
    properties: {
      id: { type: 'string' },
      assetId: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      width: { type: 'number', minimum: 1 },
      height: { type: 'number', minimum: 1 },
      name: { type: 'string' },
      originX: { type: 'number', minimum: 0, maximum: 1 },
      originY: { type: 'number', minimum: 0, maximum: 1 },
      rotation: { type: 'number' },
      scaleX: { type: 'number', minimum: 0.01 },
      scaleY: { type: 'number', minimum: 0.01 },
      opacity: { type: 'number', minimum: 0, maximum: 1 },
    },
  },
  add_object: {
    description: 'Create a validated editable primitive scene object.',
    required: ['id', 'type', 'x', 'y', 'fill'],
    properties: {
      id: { type: 'string' },
      type: OBJECT_TYPE_SCHEMA,
      x: {
        type: 'number',
        description:
          'Rectangle and text upper-left x coordinate; circle center x coordinate.',
      },
      y: {
        type: 'number',
        description:
          'Rectangle and text upper-left y coordinate; circle center y coordinate.',
      },
      fill: {
        type: 'string',
        pattern: '^#[0-9a-fA-F]{6}$',
        description: 'Six-digit hex color such as #3f9b62.',
      },
      width: { type: 'number', minimum: 5 },
      height: { type: 'number', minimum: 5 },
      radius: { type: 'number', minimum: 5 },
      text: { type: 'string' },
      fontSize: { type: 'number', minimum: 5 },
      align: { enum: ['left', 'center', 'right'] },
      rotation: { type: 'number' },
      depthRole: { enum: ['background', 'midground', 'foreground'] },
    },
  },
  create_assembly: {
    description: 'Create an editable assembly from local-coordinate primitive components.',
    required: ['id', 'name', 'x', 'y', 'components'],
    properties: {
      id: { type: 'string' },
      name: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      rotation: { type: 'number' },
      scaleX: { type: 'number', minimum: 0.01 },
      scaleY: { type: 'number', minimum: 0.01 },
      depthRole: { enum: ['background', 'midground', 'foreground'] },
      components: {
        type: 'array',
        description:
          'Every component, including type "path", requires id, type, x, y, and fill. Path components also require points containing at least 8 numeric values (4 x/y pairs); never use a 4-number path.',
        items: COMPONENT_SCHEMA,
      },
    },
  },
  create_template: {
    description:
      'Create a complete editable assembly from a registered object template. Use this for named templates such as bicycle, tree, cloud, or bench instead of approximating them with custom parts. x/y locate the template assembly origin, not its metadata bounds top-left; account for the template dimensions, origin, scale, rotation, and all component offsets so its complete transformed bounds stay inside the stage.',
    required: ['id', 'templateId', 'x', 'y'],
    properties: {
      id: { type: 'string' },
      templateId: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      scaleX: { type: 'number', minimum: 0.01 },
      scaleY: { type: 'number', minimum: 0.01 },
      name: { type: 'string' },
      depthRole: { enum: ['background', 'midground', 'foreground'] },
    },
  },
  define_anchor: {
    description: 'Define or update a named local-space attachment anchor on a scene object.',
    required: ['objectId', 'anchorId', 'x', 'y'],
    properties: {
      objectId: { type: 'string' },
      anchorId: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      rotation: { type: 'number' },
    },
  },
  inspect_anchors: {
    description: 'List the explicitly defined attachment anchors on a scene object.',
    required: ['objectId'],
    properties: { objectId: { type: 'string' } },
  },
  attach_object: {
    description: 'Attach a scene object to a named parent anchor; offsets are local to that anchor.',
    required: ['objectId', 'parentId', 'anchorId'],
    properties: {
      objectId: { type: 'string' },
      parentId: { type: 'string' },
      anchorId: { type: 'string' },
      offsetX: { type: 'number' },
      offsetY: { type: 'number' },
      rotationOffset: { type: 'number' },
    },
  },
  detach_object: {
    description: 'Remove an object attachment while preserving its current world transform.',
    required: ['objectId'],
    properties: {
      objectId: { type: 'string' },
      frame: { type: 'integer', minimum: 0 },
    },
  },
  validate_relationships: {
    description: 'Validate all object anchors, attachments, and attachment cycles in the project.',
    required: [],
    properties: {},
  },
  set_component_property: {
    description: 'Set one supported property on an editable assembly component.',
    required: ['assemblyId', 'componentId', 'property', 'value'],
    properties: {
      assemblyId: { type: 'string' },
      componentId: { type: 'string' },
      property: { enum: COMPONENT_PROPERTIES },
      value: {},
    },
  },
  set_component_parent: {
    description: 'Set or remove an assembly component parent relationship.',
    required: ['assemblyId', 'componentId'],
    properties: {
      assemblyId: { type: 'string' },
      componentId: { type: 'string' },
      parentId: { type: 'string', nullable: true },
    },
  },
  group_objects: {
    description: 'Group unanimated primitive scene objects into an editable assembly.',
    required: ['assemblyId', 'name', 'objectIds', 'x', 'y'],
    properties: {
      assemblyId: { type: 'string' },
      name: { type: 'string' },
      objectIds: { type: 'array', items: { type: 'string' } },
      x: { type: 'number' },
      y: { type: 'number' },
    },
  },
  ungroup_assembly: {
    description: 'Ungroup a simple assembly into editable primitive scene objects.',
    required: ['assemblyId'],
    properties: { assemblyId: { type: 'string' } },
  },
  duplicate_object: {
    description: 'Duplicate a scene object or complete editable assembly.',
    required: ['objectId', 'newId'],
    properties: {
      objectId: { type: 'string' },
      newId: { type: 'string' },
    },
  },
  delete_object: {
    description: 'Delete one scene object by ID.',
    required: ['objectId'],
    properties: { objectId: { type: 'string' } },
  },
  reorder_layer: {
    description: 'Move an object to a specified scene layer index.',
    required: ['objectId', 'index'],
    properties: {
      objectId: { type: 'string' },
      index: { type: 'integer', minimum: 0 },
    },
  },
  add_character: {
    description: 'Add a validated editable character to the scene.',
    required: ['id', 'x', 'y', 'name'],
    properties: {
      id: { type: 'string' },
      x: { type: 'number' },
      y: { type: 'number' },
      name: { type: 'string' },
      scaleX: { type: 'number', minimum: 0.01 },
      scaleY: { type: 'number', minimum: 0.01 },
      depthRole: { enum: ['background', 'midground', 'foreground'] },
    },
  },
  apply_character_action: {
    description: 'Apply an action as editable character-part keyframes. Overlap handling is explicit: reject (default), replace only with replaceExisting:true, sequence by choosing a later non-overlapping frame range, or blend only through a compatible motion tool.',
    required: ['characterId', 'action', 'startFrame', 'durationFrames'],
    properties: {
      characterId: { type: 'string' },
      action: { enum: ['idle', 'wave', 'walk', 'run'] },
      startFrame: { type: 'integer', minimum: 0 },
      durationFrames: { type: 'integer', minimum: 1 },
      loop: { type: 'boolean' },
      replaceExisting: { type: 'boolean' },
      overlapStrategy: { enum: ['reject', 'replace', 'sequence', 'blend'] },
    },
  },
  apply_character_pose: {
    description:
      'Create editable joint-local keyframes for a reusable character pose.',
    required: ['characterId', 'pose', 'startFrame', 'durationFrames'],
    properties: {
      characterId: { type: 'string' },
      pose: { enum: CHARACTER_POSES },
      startFrame: { type: 'integer', minimum: 0 },
      durationFrames: { type: 'integer', minimum: 1 },
    },
  },
  apply_character_expression: {
    description:
      'Animate the existing editable eyebrows, eyes, pupils, and mouth into a named facial expression. Optionally synchronize it with the matching existing body pose; all generated keys are editable and conflicts are rejected unless replacement is explicitly requested.',
    required: ['characterId', 'expression', 'startFrame', 'durationFrames'],
    properties: {
      characterId: { type: 'string' },
      expression: { enum: CHARACTER_EXPRESSIONS },
      startFrame: { type: 'integer', minimum: 0 },
      durationFrames: { type: 'integer', minimum: 1 },
      intensity: { type: 'number', minimum: 0, maximum: 1 },
      easing: { enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
      syncBodyPose: { type: 'boolean' },
      replaceExisting: { type: 'boolean' },
    },
  },
  apply_character_emotion_sequence: {
    description:
      'Schedule a sequence of smooth editable facial-emotion transitions. Each step can synchronize its expression with the matching body pose, includes an optional hold, and shares start/end boundaries without jumps. Existing overlapping face or body tracks are rejected unless replaceExisting is explicitly true.',
    required: ['characterId', 'startFrame', 'emotions'],
    properties: {
      characterId: { type: 'string' },
      startFrame: { type: 'integer', minimum: 0 },
      intensity: { type: 'number', minimum: 0, maximum: 1 },
      easing: { enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
      syncBodyPose: { type: 'boolean' },
      replaceExisting: { type: 'boolean' },
      emotions: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
            items: {
          type: 'object',
          additionalProperties: false,
          required: ['expression', 'durationFrames'],
          properties: {
            expression: { enum: CHARACTER_EXPRESSIONS },
            durationFrames: { type: 'integer', minimum: 1 },
            holdFrames: { type: 'integer', minimum: 0 },
            intensity: { type: 'number', minimum: 0, maximum: 1 },
            easing: { enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
            syncBodyPose: { type: 'boolean' },
          },
        },
      },
    },
  },
  apply_character_gesture: {
    description:
      'Apply one reusable expressive gesture as editable joint keyframes. Gesture conflicts are rejected unless replacement is explicitly requested.',
    required: ['characterId', 'gesture', 'startFrame', 'durationFrames'],
    properties: {
      characterId: { type: 'string' },
      gesture: { enum: CHARACTER_GESTURES },
      startFrame: { type: 'integer', minimum: 0 },
      durationFrames: { type: 'integer', minimum: 1 },
      intensity: { type: 'number', minimum: 0, maximum: 2 },
      easing: { enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
      replaceExisting: { type: 'boolean' },
    },
  },
  apply_character_gesture_sequence: {
    description:
      'Compose compatible reusable gestures sequentially into editable joint keyframes. Overlapping gestures that affect the same rig part are rejected.',
    required: ['characterId', 'startFrame', 'gestures'],
    properties: {
      characterId: { type: 'string' },
      startFrame: { type: 'integer', minimum: 0 },
      gestures: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['gesture', 'durationFrames'],
          properties: {
            gesture: { enum: CHARACTER_GESTURES },
            startFrame: { type: 'integer', minimum: 0 },
            durationFrames: { type: 'integer', minimum: 1 },
            intensity: { type: 'number', minimum: 0, maximum: 2 },
            easing: { enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
          },
        },
      },
    },
  },
  transition_motion: {
    description:
      'Blend a character from its evaluated current pose into idle, wave, walk, riding, or stop over a deterministic frame range. Joint pose easing and root motion are independent. For an attached character, rootX/rootY/rootRotation are desired world targets converted to attachment-local offsets so the attachment remains valid.',
    required: ['characterId', 'targetState', 'startFrame', 'durationFrames'],
    properties: {
      characterId: { type: 'string' },
      targetState: { enum: MOTION_TRANSITION_STATES },
      startFrame: { type: 'integer', minimum: 0 },
      durationFrames: { type: 'integer', minimum: 1 },
      easing: { enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
      rootX: { type: 'number' },
      rootY: { type: 'number' },
      rootRotation: { type: 'number' },
      rootEasing: { enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
    },
  },
  apply_character_interaction: {
    description:
      'Keyframe a contact-aware handshake, hand-holding, or hug between two characters. Hand interactions solve inner arms to a shared wrist point; hugs wrap each inner arm toward the other character’s torso. All participant joint keyframes are validated and applied atomically.',
    required: [
      'firstCharacterId',
      'secondCharacterId',
      'interaction',
      'startFrame',
      'durationFrames',
    ],
    properties: {
      firstCharacterId: { type: 'string' },
      secondCharacterId: { type: 'string' },
      interaction: { enum: CHARACTER_INTERACTIONS },
      startFrame: { type: 'integer', minimum: 0 },
      durationFrames: { type: 'integer', minimum: 3 },
      sharedTravelX: { type: 'number' },
      sharedTravelY: { type: 'number' },
      firstArmDepth: { enum: ['normal', 'behind', 'front'] },
      secondArmDepth: { enum: ['normal', 'behind', 'front'] },
      replaceExisting: { type: 'boolean' },
    },
  },
  apply_character_sequence: {
    description: 'Schedule actions in order on adjacent timeline frames.',
    required: ['characterId', 'startFrame', 'actions'],
    properties: {
      characterId: { type: 'string' },
      startFrame: { type: 'integer', minimum: 0 },
      actions: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['action', 'durationFrames'],
          properties: {
            action: { type: 'string', enum: ['idle', 'wave', 'walk', 'run'] },
            durationFrames: { type: 'integer', minimum: 1 },
            loop: { type: 'boolean' },
            replaceExisting: { type: 'boolean' },
            overlapStrategy: { enum: ['reject', 'replace', 'sequence', 'blend'] },
          },
        },
      },
    },
  },
  coordinate_character_beats: {
    description:
      'Schedule up to 50 existing character animation tools at explicit timeline frames. Beats can overlap on independent characters or rig channels; overlapping writes to the same animation channel are rejected. Each beat is an object with a supported character tool name and that tool’s exact args.',
    required: ['beats'],
    properties: {
      beats: {
        type: 'array',
        minItems: 1,
        maxItems: 50,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['tool', 'args'],
          properties: {
            tool: {
              enum: [
                'apply_character_action',
                'apply_character_sequence',
                'apply_character_pose',
                'apply_character_expression',
                'apply_character_emotion_sequence',
                'apply_character_gesture',
                'apply_character_gesture_sequence',
                'apply_character_interaction',
                'transition_motion',
                'walk_path',
              ],
            },
            args: { type: 'object', additionalProperties: true },
          },
        },
      },
    },
  },
  set_character_transform: {
    description: 'Set supported root transform properties on a character.',
    required: ['characterId', 'properties'],
    properties: {
      characterId: { type: 'string' },
      properties: { type: 'object' },
    },
  },
  set_object_property: {
    description: 'Set one supported property on a scene object.',
    required: ['objectId', 'property', 'value'],
    properties: {
      objectId: { type: 'string' },
      property: { type: 'string' },
      value: {},
    },
  },
  set_camera: {
    description:
      'Set the scene camera center in stage coordinates and its zoom without changing any object transforms. Use set_camera_keyframe for animated camera movement.',
    required: ['x', 'y', 'zoom'],
    properties: {
      x: { type: 'number', minimum: -100000, maximum: 100000 },
      y: { type: 'number', minimum: -100000, maximum: 100000 },
      zoom: { type: 'number', minimum: 0.1, maximum: 5 },
    },
  },
  set_camera_keyframe: {
    description:
      'Create or update an independent scene camera keyframe. x/y are the stage-space point at the center of the view; zoom is the camera scale. This never changes object transforms.',
    required: ['property', 'frame', 'value'],
    properties: {
      property: { enum: CAMERA_PROPERTIES },
      frame: { type: 'integer', minimum: 0 },
      value: { type: 'number' },
      easing: { enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
    },
  },
  set_keyframe: {
    description:
      'Create or update a scene object keyframe. For an assembly component, pass the assembly ID as objectId and the component ID as componentId; a component ID passed alone as objectId is also resolved to its owning assembly.',
    required: ['objectId', 'property', 'frame', 'value'],
    properties: {
      objectId: { type: 'string' },
      partId: { type: 'string' },
      componentId: { type: 'string' },
      property: {
        enum: ['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'],
        description:
          'The object property to animate. A requested movement must have different start and end values.',
      },
      frame: { type: 'integer', minimum: 0 },
      value: { type: 'number' },
      easing: {
        enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'],
        description: 'Use ease-in-out for smooth travel when requested.',
      },
    },
  },
  follow_path: {
    description:
      'Bake deterministic root transform keyframes for a scene object following an editable path component. Works for primitives, images, characters, and assemblies such as trees or bicycles. The path is sampled in world space and can be re-baked after its geometry is edited. For pathComponentId, use the exact component ID declared by a custom create_assembly; only template-created assemblies use instantiated IDs such as "parkPath_surface".',
    required: [
      'objectId',
      'pathObjectId',
      'pathComponentId',
      'startFrame',
      'endFrame',
    ],
    properties: {
      objectId: { type: 'string' },
      pathObjectId: { type: 'string' },
      pathComponentId: { type: 'string' },
      startFrame: { type: 'integer', minimum: 0 },
      endFrame: { type: 'integer', minimum: 0 },
      startProgress: { type: 'number', minimum: 0, maximum: 1 },
      endProgress: { type: 'number', minimum: 0, maximum: 1 },
      orientToPath: { type: 'boolean' },
      rotationOffset: { type: 'number' },
      stepFrames: { type: 'integer', minimum: 1, maximum: 30 },
      easing: {
        enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'],
        description:
          'Time-based motion preset. Geometry remains arc-length sampled independently from this temporal easing.',
      },
      wheelComponentIds: {
        type: 'array',
        maxItems: 16,
        items: { type: 'string' },
        description:
          'Optional circle component IDs. Their rotation is derived from signed distance travelled divided by each wheel radius.',
      },
    },
  },
  walk_path: {
    description:
      'Move a character along an editable path while synchronizing its existing leg and opposite arm rig tracks to signed travelled distance. Supports easing, reverse travel, stride length, and smooth start/stop blending. For a custom create_assembly path, use one of the open path component IDs declared in that assembly exactly; never invent a template-style suffix. Template-created assemblies may use instantiated IDs such as "parkPath_surface".',
    required: [
      'characterId',
      'pathObjectId',
      'pathComponentId',
      'startFrame',
      'endFrame',
    ],
    properties: {
      characterId: { type: 'string' },
      pathObjectId: { type: 'string' },
      pathComponentId: { type: 'string' },
      startFrame: { type: 'integer', minimum: 0 },
      endFrame: { type: 'integer', minimum: 0 },
      startProgress: { type: 'number', minimum: 0, maximum: 1 },
      endProgress: { type: 'number', minimum: 0, maximum: 1 },
      orientToPath: { type: 'boolean' },
      rotationOffset: { type: 'number' },
      stepFrames: { type: 'integer', minimum: 1, maximum: 30 },
      easing: {
        enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'],
      },
      strideLength: {
        type: 'number',
        minimum: 1,
        description: 'Scene units travelled per complete two-step walking cycle.',
      },
      blendFrames: { type: 'integer', minimum: 0, maximum: 60 },
      phaseOffset: { type: 'number' },
      replaceExisting: { type: 'boolean' },
    },
  },
  coordinate_rider: {
    description:
      'Bake a reusable coordinated vehicle and rider animation: the vehicle follows an editable path, wheels and pedals rotate from travelled distance, and a character remains attached to the vehicle seat with a riding pose and pedal-synchronized legs.',
    required: [
      'riderId',
      'vehicleId',
      'pathObjectId',
      'pathComponentId',
      'startFrame',
      'endFrame',
      'wheelComponentIds',
      'pedalComponentId',
    ],
    properties: {
      riderId: { type: 'string' },
      vehicleId: { type: 'string' },
      pathObjectId: { type: 'string' },
      pathComponentId: { type: 'string' },
      startFrame: { type: 'integer', minimum: 0 },
      endFrame: { type: 'integer', minimum: 0 },
      wheelComponentIds: {
        type: 'array',
        minItems: 2,
        maxItems: 16,
        items: { type: 'string' },
      },
      pedalComponentId: { type: 'string' },
      seatAnchorId: { type: 'string' },
      riderOffsetX: { type: 'number' },
      riderOffsetY: { type: 'number' },
      riderRotationOffset: { type: 'number' },
      pedalRatio: { type: 'number', exclusiveMinimum: 0 },
      blendFrames: { type: 'integer', minimum: 0, maximum: 60 },
      startProgress: { type: 'number', minimum: 0, maximum: 1 },
      endProgress: { type: 'number', minimum: 0, maximum: 1 },
      orientToPath: { type: 'boolean' },
      rotationOffset: { type: 'number' },
      stepFrames: { type: 'integer', minimum: 1, maximum: 30 },
      easing: {
        enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'],
      },
    },
  },
  dismount_rider: {
    description:
      'Stop a coordinated vehicle and its wheel/pedal motion at startFrame, blend the rider into a standing pose, detach from the vehicle seat while preserving world transform, and move the rider beside the stationary vehicle with editable root keyframes.',
    required: [
      'riderId',
      'vehicleId',
      'startFrame',
      'detachFrame',
      'endFrame',
      'targetX',
      'targetY',
    ],
    properties: {
      riderId: { type: 'string' },
      vehicleId: { type: 'string' },
      startFrame: { type: 'integer', minimum: 0 },
      detachFrame: { type: 'integer', minimum: 1 },
      endFrame: { type: 'integer', minimum: 1 },
      targetX: { type: 'number' },
      targetY: { type: 'number' },
      targetRotation: { type: 'number' },
      easing: { enum: ['linear', 'ease-in', 'ease-out', 'ease-in-out'] },
    },
  },
  set_scene_duration: {
    description: 'Set scene duration in seconds without truncating keyframes.',
    required: ['durationSeconds'],
    properties: {
      durationSeconds: { type: 'number', minimum: 1, maximum: 600 },
    },
  },
  preview_animation: {
    description: 'Evaluate display-only scene copies over a frame range.',
    required: ['startFrame', 'endFrame', 'stepFrames'],
    properties: {
      startFrame: { type: 'integer', minimum: 0 },
      endFrame: { type: 'integer', minimum: 0 },
      stepFrames: { type: 'integer', minimum: 1 },
    },
  },
  validate_project: {
    description: 'Validate and normalize the complete project model.',
    required: [],
    properties: {},
  },
  analyze_scene_quality: {
    description:
      'Analyze scene geometry at a frame or across the animated timeline, including stage bounds, actual overlap candidates, attachments, and component connections. depthRole is contextual metadata, not a universal stacking rule. Optionally declare exact pairwise ordering constraints with layerConstraints; object-list order and reorder_layer determine the actual stack.',
    required: [],
    properties: {
      frame: { type: 'integer', minimum: 0 },
      timeline: { type: 'boolean' },
      overlapThreshold: { type: 'number', minimum: 0, maximum: 1 },
      includeOverlapCandidates: { type: 'boolean' },
      attachmentDistanceMultiplier: { type: 'number', minimum: 0.1, maximum: 20 },
      characterConnectionTolerance: { type: 'number', minimum: 0, maximum: 20 },
      assemblyConnectionTolerance: { type: 'number', minimum: 0, maximum: 20 },
      intermediateSteps: { type: 'integer', minimum: 0, maximum: 10 },
      maxFrames: { type: 'integer', minimum: 2, maximum: 600 },
      maxTranslationChangePerFrame: { type: 'number', minimum: 1 },
      maxRotationChangePerFrame: { type: 'number', minimum: 1 },
      layerConstraints: {
        type: 'array',
        maxItems: 100,
        items: {
          type: 'object',
          required: ['behindObjectId', 'inFrontOfObjectId'],
          properties: {
            behindObjectId: { type: 'string' },
            inFrontOfObjectId: { type: 'string' },
          },
          additionalProperties: false,
        },
      },
    },
  },
};

for (const schema of Object.values(ANIMATION_TOOL_SCHEMAS)) {
  schema.type = 'object';
  schema.additionalProperties = false;
}

function requireRecord(value, label) {
  // Confirm an argument is a plain object before its named fields are read.
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label} must be an object.`);
  }
  return value;
}

function validateSchemaValue(value, schema, label) {
  // Recursively enforce the declared tool schema so malformed AI or UI input
  // cannot reach the project mutation logic.
  if (schema.type === 'object') {
    requireRecord(value, label);
    for (const required of schema.required ?? []) {
      if (!Object.hasOwn(value, required)) {
        const componentContext =
          typeof value.id === 'string' && typeof value.type === 'string'
            ? ` (component "${value.id}", type "${value.type}")`
            : '';
        throw new Error(
          `${label}${componentContext} is missing required "${required}".`,
        );
      }
    }
    for (const [key, propertyValue] of Object.entries(value)) {
      const propertySchema = schema.properties?.[key];
      if (!propertySchema) {
        if (schema.additionalProperties === false) {
          throw new Error(`${label} contains unsupported "${key}".`);
        }
        continue;
      }
      const componentContext =
        typeof value.id === 'string' && typeof value.type === 'string'
          ? ` (component "${value.id}", type "${value.type}")`
          : '';
      validateSchemaValue(
        propertyValue,
        propertySchema,
        `${label}${componentContext} ${key}`,
      );
    }
    return;
  }

  if (schema.type === 'array') {
    if (!Array.isArray(value)) throw new Error(`${label} must be an array.`);
    if (schema.minItems !== undefined && value.length < schema.minItems) {
      throw new Error(
        `${label} must contain at least ${schema.minItems} items; received ${value.length}.`,
      );
    }
    if (schema.maxItems !== undefined && value.length > schema.maxItems) {
      throw new Error(`${label} must contain at most ${schema.maxItems} items.`);
    }
    value.forEach((item, index) =>
      validateSchemaValue(item, schema.items, `${label} item ${index + 1}`),
    );
    return;
  }
  if (schema.nullable && value === null) return;
  if (
    schema.type === 'string' &&
    typeof value !== 'string'
  ) {
    throw new Error(`${label} must be a string.`);
  }
  if (
    schema.pattern &&
    (typeof value !== 'string' || !new RegExp(schema.pattern).test(value))
  ) {
    throw new Error(`${label} must match ${schema.description ?? schema.pattern}.`);
  }
  if (
    schema.type === 'number' &&
    (typeof value !== 'number' || !Number.isFinite(value))
  ) {
    throw new Error(`${label} must be a finite number.`);
  }
  if (
    schema.type === 'integer' &&
    (!Number.isInteger(value) || !Number.isFinite(value))
  ) {
    throw new Error(`${label} must be an integer.`);
  }
  if (schema.type === 'boolean' && typeof value !== 'boolean') {
    throw new Error(`${label} must be a boolean.`);
  }
  if (schema.enum && !schema.enum.includes(value)) {
    throw new Error(`${label} must be one of: ${schema.enum.join(', ')}.`);
  }
  if (
    typeof value === 'number' &&
    schema.minimum !== undefined &&
    value < schema.minimum
  ) {
    throw new Error(`${label} must be greater than or equal to ${schema.minimum}.`);
  }
  if (
    typeof value === 'number' &&
    schema.maximum !== undefined &&
    value > schema.maximum
  ) {
    throw new Error(`${label} must be less than or equal to ${schema.maximum}.`);
  }
}

function requireString(value, label) {
  // Require non-empty user-facing IDs and labels where a tool expects text.
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} must be a non-empty string.`);
  }
  return value;
}

function requireFiniteNumber(value, label) {
  // Prevent NaN and Infinity from entering scene coordinates or keyframes.
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number.`);
  }
  return value;
}

function normalizeProject(project) {
  // Round-trip through the shared project parser to validate and normalize
  // data before an animation tool reads or modifies it.
  return parseProject(JSON.stringify(project));
}

function requireSceneFrame(project, frame, label) {
  // Check that a frame is a whole number inside the configured project timeline.
  if (!Number.isInteger(frame) || frame < 0) {
    throw new Error(`${label} must be a non-negative integer.`);
  }
  if (frame > Math.round(project.durationSeconds * FRAME_RATE)) {
    throw new Error(`${label} exceeds the scene duration.`);
  }
}

function rotatePoint(x, y, rotation) {
  // Rotate a local-space point around its origin using a degree-based angle.
  const radians = (rotation * Math.PI) / 180;
  return {
    x: x * Math.cos(radians) - y * Math.sin(radians),
    y: x * Math.sin(radians) + y * Math.cos(radians),
  };
}

function findObject(project, id, expectedType) {
  // Find an existing scene object and report useful errors for missing or
  // wrong-type IDs instead of letting later code fail indirectly.
  requireString(id, expectedType === 'character' ? 'Character ID' : 'Object ID');
  const object = project.objects.find((candidate) => candidate.id === id);
  if (!object) throw new Error(`No scene object exists with ID "${id}".`);
  if (expectedType && object.type !== expectedType) {
    throw new Error(`Object "${id}" must be a ${expectedType}.`);
  }
  return object;
}

function findPathComponent(pathAssembly, requestedId) {
  const component = pathAssembly.components.find(
    (candidate) => candidate.id === requestedId,
  );
  if (!component) {
    const availablePathIds = pathAssembly.components
      .filter((candidate) => candidate.type === 'path' && !candidate.closed)
      .map((candidate) => candidate.id);
    throw new Error(
      `Assembly "${pathAssembly.id}" has no component "${requestedId}"; no editable path component matches it. Available open path component IDs: ${availablePathIds.length ? availablePathIds.map((id) => `"${id}"`).join(', ') : 'none'}. For a custom assembly, use one of these IDs exactly; do not construct a template-style ID.`,
    );
  }
  if (component.type !== 'path') {
    const availablePathIds = pathAssembly.components
      .filter((candidate) => candidate.type === 'path' && !candidate.closed)
      .map((candidate) => candidate.id);
    throw new Error(
      `Assembly "${pathAssembly.id}" component "${requestedId}" is not an editable path. Available open path component IDs: ${availablePathIds.length ? availablePathIds.map((id) => `"${id}"`).join(', ') : 'none'}.`,
    );
  }
  if (component.closed) {
    throw new Error(
      `Assembly "${pathAssembly.id}" component "${requestedId}" is a closed path; walk_path requires an open path component.`,
    );
  }
  return component;
}

function findAsset(project, id) {
  // Only allow image-placement tools to reference artwork already in the project.
  requireString(id, 'Artwork asset ID');
  const asset = project.assets.find((candidate) => candidate.id === id);
  if (!asset) throw new Error(`No imported artwork asset exists with ID "${id}".`);
  return asset;
}

function validateChangedProject(project) {
  // Re-run the project validator after edits so each successful tool returns
  // a complete, internally consistent project.
  return normalizeProject(project);
}

function assertNoKeyframesBeyond(project, durationSeconds) {
  // Prevent shortening the timeline past existing animation keys.
  const lastFrame = Math.round(durationSeconds * FRAME_RATE);
  for (const [property, keyframes] of Object.entries(
    project.camera?.keyframes ?? {},
  )) {
    if (keyframes.some((keyframe) => keyframe.frame > lastFrame)) {
      throw new Error(
        `Duration cannot be shortened below the camera ${property} keyframes.`,
      );
    }
  }
  for (const object of project.objects) {
    const targets = [
      object,
      ...(object.type === 'character'
        ? object.parts
        : object.type === 'assembly'
          ? object.components
          : []),
    ];
    for (const target of targets) {
      for (const keyframes of Object.values(target.keyframes ?? {})) {
        if (keyframes.some((keyframe) => keyframe.frame > lastFrame)) {
          throw new Error(
            `Duration cannot be shortened below the keyframes on "${target.id}".`,
          );
        }
      }
    }
  }
}

function getCharacterBeatTiming(toolName, args) {
  const startFrame = args.startFrame;
  let endFrame;
  if (toolName === 'apply_character_sequence') {
    endFrame =
      startFrame +
      args.actions.reduce((total, action) => total + action.durationFrames, 0);
  } else if (toolName === 'apply_character_emotion_sequence') {
    endFrame =
      startFrame +
      args.emotions.reduce(
        (total, emotion) =>
          total + emotion.durationFrames + (emotion.holdFrames ?? 0),
        0,
      );
  } else if (toolName === 'apply_character_gesture_sequence') {
    let cursor = startFrame;
    for (const gesture of args.gestures) {
      const gestureStart = gesture.startFrame ?? cursor;
      cursor = Math.max(cursor, gestureStart + gesture.durationFrames);
    }
    endFrame = cursor;
  } else if (toolName === 'walk_path') {
    endFrame = args.endFrame;
  } else {
    endFrame = startFrame + args.durationFrames;
  }

  if (
    !Number.isInteger(startFrame) ||
    !Number.isInteger(endFrame) ||
    endFrame <= startFrame
  ) {
    throw new Error(`Character beat "${toolName}" must have a valid, positive frame range.`);
  }
  return { startFrame, endFrame };
}

function getCharacterBeatParticipants(args) {
  return [
    args.characterId,
    args.firstCharacterId,
    args.secondCharacterId,
  ].filter((id) => typeof id === 'string');
}

function collectProjectKeyframes(project) {
  const keyframes = new Map();
  for (const object of project.objects) {
    const targets = [
      object,
      ...(object.type === 'character'
        ? object.parts
        : object.type === 'assembly'
          ? object.components
          : []),
    ];
    for (const target of targets) {
      for (const [property, entries] of Object.entries(target.keyframes ?? {})) {
        for (const keyframe of entries) {
          const channel = JSON.stringify([object.id, target.id, property]);
          const key = JSON.stringify([channel, keyframe.frame]);
          keyframes.set(key, {
            channel,
            label: `${object.id}/${target.id}/${property}`,
            value: JSON.stringify(keyframe),
          });
        }
      }
    }
  }
  return keyframes;
}

function getChangedAnimationChannels(before, after) {
  const previous = collectProjectKeyframes(before);
  const next = collectProjectKeyframes(after);
  const changed = new Map();
  for (const key of new Set([...previous.keys(), ...next.keys()])) {
    const priorKeyframe = previous.get(key);
    const nextKeyframe = next.get(key);
    if (priorKeyframe?.value !== nextKeyframe?.value) {
      const changedKeyframe = nextKeyframe ?? priorKeyframe;
      changed.set(changedKeyframe.channel, changedKeyframe.label);
    }
  }
  return changed;
}

function runCharacterBeatSchedule(project, args) {
  const scheduledChannels = [];
  const beats = [];
  let workingProject = project;
  for (const [index, beat] of args.beats.entries()) {
    if (!CHARACTER_BEAT_TOOLS.has(beat.tool)) {
      throw new Error(`Character beat ${index + 1} uses unsupported tool "${beat.tool}".`);
    }
    validateSchemaValue(
      beat.args,
      ANIMATION_TOOL_SCHEMAS[beat.tool],
      `Character beat ${index + 1} arguments`,
    );
    const timing = getCharacterBeatTiming(beat.tool, beat.args);
    const before = workingProject;
    const participants = new Set(getCharacterBeatParticipants(beat.args));
    let applied;
    try {
      applied = runTool(before, beat.tool, beat.args);
    } catch (error) {
      const prior = scheduledChannels.find(
        (scheduled) =>
          timing.startFrame < scheduled.endFrame &&
          scheduled.startFrame < timing.endFrame &&
          [...participants].some((id) => scheduled.participants.has(id)),
      );
      if (
        prior &&
        error instanceof Error &&
        /overlap|conflict/i.test(error.message)
      ) {
        throw new Error(
          `Character beat ${index + 1} failed during an overlapping frame range with beat ${prior.index}: ${error.message}`,
        );
      }
      throw error;
    }
    const channels = getChangedAnimationChannels(before, applied.project);
    for (const prior of scheduledChannels) {
      if (
        timing.startFrame < prior.endFrame &&
        prior.startFrame < timing.endFrame
      ) {
        for (const [channel, label] of channels) {
          if (prior.channels.has(channel)) {
            throw new Error(
              `Character beat ${index + 1} overlaps beat ${prior.index + 1} on ${label} between frames ${Math.max(timing.startFrame, prior.startFrame)} and ${Math.min(timing.endFrame, prior.endFrame)}.`,
            );
          }
        }
      }
    }
    scheduledChannels.push({
      index: index + 1,
      startFrame: timing.startFrame,
      endFrame: timing.endFrame,
      participants,
      channels: new Set(channels.keys()),
    });
    workingProject = applied.project;
    beats.push({
      tool: beat.tool,
      startFrame: timing.startFrame,
      endFrame: timing.endFrame,
      result: applied.result,
    });
  }
  return {
    project: workingProject,
    result: { beatCount: beats.length, beats },
  };
}

const CHARACTER_BEAT_TOOLS = new Set([
  'apply_character_action',
  'apply_character_sequence',
  'apply_character_pose',
  'apply_character_expression',
  'apply_character_emotion_sequence',
  'apply_character_gesture',
  'apply_character_gesture_sequence',
  'apply_character_interaction',
  'transition_motion',
  'walk_path',
]);

function runTool(project, toolName, args) {
  // Dispatch a validated tool name to its implementation; each case returns
  // a new project rather than mutating the caller's project object.
  if (toolName === 'coordinate_character_beats') {
    return runCharacterBeatSchedule(project, args);
  }

  if (toolName === 'validate_project') {
    return { project, result: { valid: true, objectCount: project.objects.length } };
  }

  if (toolName === 'analyze_scene_quality') {
    const qualityOptions = {
      overlapThreshold: args.overlapThreshold ?? 0.65,
      includeOverlapCandidates: args.includeOverlapCandidates ?? true,
      attachmentDistanceMultiplier:
        args.attachmentDistanceMultiplier ?? 4,
      characterConnectionTolerance:
        args.characterConnectionTolerance ?? 1,
      assemblyConnectionTolerance:
        args.assemblyConnectionTolerance ?? 5,
      layerConstraints: args.layerConstraints ?? [],
    };
    if (args.timeline) {
      return {
        project,
        result: analyzeSceneTimelineQuality(project, {
          ...qualityOptions,
          intermediateSteps: args.intermediateSteps ?? 2,
          maxFrames: args.maxFrames ?? 600,
          maxTranslationChangePerFrame:
            args.maxTranslationChangePerFrame ?? 60,
          maxRotationChangePerFrame:
            args.maxRotationChangePerFrame ?? 90,
        }),
      };
    }
    const frame = args.frame ?? 0;
    requireSceneFrame(project, frame, 'Quality analysis frame');
    return {
      project,
      result: analyzeSceneQuality(project, frame, qualityOptions),
    };
  }

  if (toolName === 'add_image_object') {
    const asset = findAsset(project, args.assetId);
    const naturalScale = Math.min(
      1,
      480 / Math.max(asset.width, asset.height),
    );
    const imageObject = {
      id: args.id,
      type: 'image',
      assetId: asset.id,
      name: args.name ?? asset.name,
      x: args.x,
      y: args.y,
      width: args.width ?? Math.max(1, Math.round(asset.width * naturalScale)),
      height: args.height ?? Math.max(1, Math.round(asset.height * naturalScale)),
      rotation: args.rotation ?? 0,
      originX: args.originX ?? asset.origin?.x ?? 0,
      originY: args.originY ?? asset.origin?.y ?? 0,
      ...(args.scaleX === undefined ? {} : { scaleX: args.scaleX }),
      ...(args.scaleY === undefined ? {} : { scaleY: args.scaleY }),
      ...(args.opacity === undefined ? {} : { opacity: args.opacity }),
      ...(args.depthRole === undefined ? {} : { depthRole: args.depthRole }),
    };
    const updatedProject = validateChangedProject({
      ...project,
      objects: [...project.objects, imageObject],
    });
    return {
      project: updatedProject,
      result: { objectId: imageObject.id, assetId: asset.id },
    };
  }

  if (toolName === 'add_object') {
    const object = {
      id: args.id,
      type: args.type,
      x: args.x,
      y: args.y,
      rotation: args.rotation ?? 0,
      fill: args.fill,
      ...(args.type === 'rectangle'
        ? { width: args.width ?? 180, height: args.height ?? 100 }
        : args.type === 'circle'
          ? { radius: args.radius ?? 48 }
          : {
              text: args.text ?? 'Text',
              width: args.width ?? 220,
              fontSize: args.fontSize ?? 36,
              align: args.align ?? 'left',
            }),
      ...(args.depthRole === undefined ? {} : { depthRole: args.depthRole }),
    };
    const updatedProject = validateChangedProject({
      ...project,
      objects: [...project.objects, object],
    });
    return {
      project: updatedProject,
      result: { objectId: object.id, type: object.type },
    };
  }

  if (toolName === 'create_assembly') {
    const assembly = validateChangedProject({
      ...project,
      objects: [
        ...project.objects,
        {
          id: args.id,
          type: 'assembly',
          name: args.name,
          x: args.x,
          y: args.y,
          rotation: args.rotation ?? 0,
          scaleX: args.scaleX ?? 1,
          scaleY: args.scaleY ?? 1,
          opacity: 1,
          ...(args.depthRole === undefined
            ? {}
            : { depthRole: args.depthRole }),
          components: args.components,
        },
      ],
    });
    return {
      project: assembly,
      result: {
        assemblyId: args.id,
        componentCount: assembly.objects.at(-1).components.length,
      },
    };
  }

  if (toolName === 'create_template') {
    const template = createObjectFromTemplate(
      args.templateId,
      args.id,
      args.x,
      args.y,
      args.name,
    );
    if (args.depthRole !== undefined) template.depthRole = args.depthRole;
    if (args.scaleX !== undefined) template.scaleX = args.scaleX;
    if (args.scaleY !== undefined) template.scaleY = args.scaleY;
    const updatedProject = validateChangedProject({
      ...project,
      objects: [...project.objects, template],
    });
    return {
      project: updatedProject,
      result: {
        assemblyId: template.id,
        templateId: args.templateId,
        componentCount: template.components.length,
      },
    };
  }

  if (toolName === 'define_anchor') {
    requireRecord(args, 'Tool arguments');
    const object = findObject(project, args.objectId);
    const anchorId = requireString(args.anchorId, 'Anchor ID');
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(anchorId)) {
      throw new Error(
        'Anchor ID must contain only letters, digits, underscores, or hyphens.',
      );
    }
    const anchor = {
      id: anchorId,
      x: requireFiniteNumber(args.x, 'Anchor x position'),
      y: requireFiniteNumber(args.y, 'Anchor y position'),
      rotation:
        args.rotation === undefined
          ? 0
          : requireFiniteNumber(args.rotation, 'Anchor rotation'),
    };
    const anchors = [
      ...(object.anchors ?? []).filter((item) => item.id !== anchorId),
      anchor,
    ];
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((candidate) =>
        candidate.id === object.id ? { ...candidate, anchors } : candidate,
      ),
    });
    return {
      project: updatedProject,
      result: { objectId: object.id, anchor },
    };
  }

  if (toolName === 'inspect_anchors') {
    const object = findObject(project, args.objectId);
    return {
      project,
      result: { objectId: object.id, anchors: object.anchors ?? [] },
    };
  }

  if (toolName === 'attach_object') {
    requireRecord(args, 'Tool arguments');
    const child = findObject(project, args.objectId);
    const parent = findObject(project, args.parentId);
    if (child.id === parent.id) {
      throw new Error('An object cannot be attached to itself.');
    }
    if (child.attachment) {
      throw new Error(`Object "${child.id}" is already attached.`);
    }
    const animatedRootTransforms = ['x', 'y', 'rotation', 'scaleX', 'scaleY'].filter(
      (property) => child.keyframes?.[property]?.length,
    );
    if (animatedRootTransforms.length) {
      throw new Error(
        `Cannot attach "${child.id}" while it has root transform keyframes (${animatedRootTransforms.join(', ')}); remove or bake those keys first.`,
      );
    }
    const anchor = parent.anchors?.find((item) => item.id === args.anchorId);
    if (!anchor) {
      throw new Error(
        `Object "${parent.id}" has no anchor "${args.anchorId}". Define the anchor before attaching objects.`,
      );
    }
    const hasOffsetX = args.offsetX !== undefined;
    const hasOffsetY = args.offsetY !== undefined;
    if (hasOffsetX !== hasOffsetY) {
      throw new Error('offsetX and offsetY must be provided together.');
    }
    const evaluated = evaluateProjectAtFrame(project, 0);
    const childWorld = evaluated.find((item) => item.id === child.id);
    const parentWorld = evaluated.find((item) => item.id === parent.id);
    const localPosition = worldPointToAttachmentOffset(
      parentWorld,
      anchor,
      childWorld,
    );
    const offsetX = hasOffsetX
      ? requireFiniteNumber(args.offsetX, 'Attachment horizontal offset')
      : localPosition.x;
    const offsetY = hasOffsetY
      ? requireFiniteNumber(args.offsetY, 'Attachment vertical offset')
      : localPosition.y;
    const rotationOffset =
      args.rotationOffset === undefined
        ? childWorld.rotation - parentWorld.rotation - anchor.rotation
        : requireFiniteNumber(args.rotationOffset, 'Attachment rotation offset');
    const scaleX = (childWorld.scaleX ?? 1) / (parentWorld.scaleX ?? 1);
    const scaleY = (childWorld.scaleY ?? 1) / (parentWorld.scaleY ?? 1);
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === child.id
          ? {
              ...object,
              x: offsetX,
              y: offsetY,
              rotation: rotationOffset,
              scaleX,
              scaleY,
              attachment: {
                parentId: parent.id,
                anchorId: anchor.id,
              },
            }
          : object,
      ),
    });
    return {
      project: updatedProject,
      result: {
        objectId: child.id,
        parentId: parent.id,
        anchorId: anchor.id,
        offsetX,
        offsetY,
        rotationOffset,
      },
    };
  }

  if (toolName === 'detach_object') {
    requireRecord(args, 'Tool arguments');
    const object = findObject(project, args.objectId);
    if (!object.attachment) {
      throw new Error(`Object "${object.id}" is not attached.`);
    }
    const frame = args.frame ?? 0;
    requireSceneFrame(project, frame, 'Detach frame');
    const animatedProperties = ['x', 'y', 'rotation', 'scaleX', 'scaleY'].filter(
      (property) => object.keyframes?.[property]?.length,
    );
    if (animatedProperties.length) {
      throw new Error(
        `Cannot detach "${object.id}" while it has root transform keyframes (${animatedProperties.join(', ')}); remove or bake those keyframes first.`,
      );
    }
    const worldObject = evaluateProjectAtFrame(project, frame).find(
      (candidate) => candidate.id === object.id,
    );
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((candidate) => {
        if (candidate.id !== object.id) return candidate;
        const { attachment, ...detached } = candidate;
        return {
          ...detached,
          x: worldObject.x,
          y: worldObject.y,
          rotation: worldObject.rotation,
          scaleX: worldObject.scaleX,
          scaleY: worldObject.scaleY,
        };
      }),
    });
    return {
      project: updatedProject,
      result: { objectId: object.id, detachedAtFrame: frame },
    };
  }

  if (toolName === 'validate_relationships') {
    const normalized = validateChangedProject(project);
    return {
      project: normalized,
      result: {
        valid: true,
        attachmentCount: normalized.objects.filter((object) => object.attachment).length,
        anchorCount: normalized.objects.reduce(
          (count, object) => count + (object.anchors?.length ?? 0),
          0,
        ),
      },
    };
  }

  if (toolName === 'set_component_property') {
    const assembly = findObject(project, args.assemblyId, 'assembly');
    requireString(args.componentId, 'Component ID');
    const component = assembly.components.find(
      (item) => item.id === args.componentId,
    );
    if (!component) {
      throw new Error(`Assembly has no component "${args.componentId}".`);
    }
    if (
      ['points', 'tension', 'closed', 'stroke', 'strokeWidth'].includes(
        args.property,
      ) &&
      component.type !== 'path'
    ) {
      throw new Error(
        `Property "${args.property}" is only supported for path components.`,
      );
    }
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === assembly.id
          ? {
              ...object,
              components: object.components.map((item) =>
                item.id === component.id
                  ? { ...item, [args.property]: args.value }
                  : item,
              ),
            }
          : object,
      ),
    });
    return {
      project: updatedProject,
      result: {
        assemblyId: assembly.id,
        componentId: component.id,
        property: args.property,
        value: args.value,
      },
    };
  }

  if (toolName === 'set_component_parent') {
    const assembly = findObject(project, args.assemblyId, 'assembly');
    const component = assembly.components.find(
      (item) => item.id === args.componentId,
    );
    if (!component) {
      throw new Error(`Assembly has no component "${args.componentId}".`);
    }
    if (args.parentId === args.componentId) {
      throw new Error('A component cannot parent itself.');
    }
    if (
      args.parentId !== undefined &&
      !assembly.components.some((item) => item.id === args.parentId)
    ) {
      throw new Error(`Assembly has no parent component "${args.parentId}".`);
    }
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === assembly.id
          ? {
              ...object,
              components: object.components.map((item) =>
                item.id === component.id
                  ? { ...item, parentId: args.parentId ?? null }
                  : item,
              ),
            }
          : object,
      ),
    });
    return {
      project: updatedProject,
      result: {
        assemblyId: assembly.id,
        componentId: component.id,
        parentId: args.parentId ?? null,
      },
    };
  }

  if (toolName === 'group_objects') {
    const objectIds = args.objectIds;
    if (!Array.isArray(objectIds) || objectIds.length < 2) {
      throw new Error('Grouping requires at least two scene object IDs.');
    }
    if (new Set(objectIds).size !== objectIds.length) {
      throw new Error('Grouping object IDs must be unique.');
    }
    const selected = objectIds.map((id) => findObject(project, id));
    if (selected.some((object) => !['rectangle', 'circle', 'text'].includes(object.type))) {
      throw new Error('Only primitive objects can be grouped into an assembly.');
    }
    if (selected.some((object) => object.keyframes)) {
      throw new Error('Animated objects must be unanimated before grouping.');
    }
    const components = selected.map((object) => {
      const rotation = object.rotation ?? 0;
      const scaleX = object.scaleX ?? 1;
      const scaleY = object.scaleY ?? 1;
      const common = {
        id: object.id,
        parentId: null,
        type: object.type,
        rotation,
        scaleX,
        scaleY,
        opacity: object.opacity ?? 1,
        fill: object.fill,
      };
      if (object.type === 'rectangle') {
        const center = rotatePoint(
          (object.width * scaleX) / 2,
          (object.height * scaleY) / 2,
          rotation,
        );
        return {
          ...common,
          x: object.x + center.x - args.x,
          y: object.y + center.y - args.y,
          width: object.width,
          height: object.height,
        };
      }
      if (object.type === 'circle') {
        return {
          ...common,
          x: object.x - args.x,
          y: object.y - args.y,
          radius: object.radius,
        };
      }
      const center = rotatePoint(
        (object.width * scaleX) / 2,
        (object.fontSize * scaleY * 0.65),
        rotation,
      );
      return {
        ...common,
        x: object.x + center.x - args.x,
        y: object.y + center.y - args.y,
        text: object.text,
        width: object.width,
        fontSize: object.fontSize,
        align: object.align,
      };
    });
    const firstIndex = Math.min(
      ...selected.map((object) =>
        project.objects.findIndex((item) => item.id === object.id),
      ),
    );
    const remaining = project.objects.filter(
      (object) => !objectIds.includes(object.id),
    );
    remaining.splice(
      Math.min(firstIndex, remaining.length),
      0,
      {
        id: args.assemblyId,
        type: 'assembly',
        name: args.name,
        x: args.x,
        y: args.y,
        rotation: 0,
        components,
      },
    );
    const updatedProject = validateChangedProject({
      ...project,
      objects: remaining,
    });
    return {
      project: updatedProject,
      result: { assemblyId: args.assemblyId, componentCount: components.length },
    };
  }

  if (toolName === 'ungroup_assembly') {
    const assembly = findObject(project, args.assemblyId, 'assembly');
    if (
      assembly.rotation !== 0 ||
      (assembly.scaleX ?? 1) !== 1 ||
      (assembly.scaleY ?? 1) !== 1 ||
      assembly.keyframes
    ) {
      throw new Error(
        'Ungrouping currently requires an unanimated assembly with zero rotation and unit scale.',
      );
    }
    if (
      assembly.components.some(
        (component) => component.parentId !== null || component.keyframes,
      )
    ) {
      throw new Error(
        'Ungrouping currently requires unanimated, unparented components.',
      );
    }
    const objects = assembly.components.map((component) => {
      const common = {
        id: component.id,
        type: component.type,
        rotation: component.rotation ?? 0,
        scaleX: component.scaleX ?? 1,
        scaleY: component.scaleY ?? 1,
        opacity: (assembly.opacity ?? 1) * (component.opacity ?? 1),
        fill: component.fill,
      };
      if (component.type === 'rectangle') {
        const offset = rotatePoint(
          (component.width * common.scaleX) / 2,
          (component.height * common.scaleY) / 2,
          common.rotation,
        );
        return {
          ...common,
          x: assembly.x + component.x - offset.x,
          y: assembly.y + component.y - offset.y,
          width: component.width,
          height: component.height,
        };
      }
      if (component.type === 'circle') {
        return {
          ...common,
          x: assembly.x + component.x,
          y: assembly.y + component.y,
          radius: component.radius,
        };
      }
      const offset = rotatePoint(
        (component.width * common.scaleX) / 2,
        component.fontSize * common.scaleY * 0.65,
        common.rotation,
      );
      return {
        ...common,
        x: assembly.x + component.x - offset.x,
        y: assembly.y + component.y - offset.y,
        text: component.text,
        width: component.width,
        fontSize: component.fontSize,
        align: component.align,
      };
    });
    const index = project.objects.findIndex((object) => object.id === assembly.id);
    const remaining = project.objects.filter((object) => object.id !== assembly.id);
    remaining.splice(index, 0, ...objects);
    const updatedProject = validateChangedProject({
      ...project,
      objects: remaining,
    });
    return {
      project: updatedProject,
      result: { assemblyId: assembly.id, objectCount: objects.length },
    };
  }

  if (toolName === 'duplicate_object') {
    const object = findObject(project, args.objectId);
    let copy = structuredClone(object);
    copy.id = args.newId;
    if (object.type === 'character') {
      const replacements = new Map(
        object.parts.map((part) => [
          part.id,
          `${args.newId}_${part.id.slice(object.id.length + 1)}`,
        ]),
      );
      copy.parts = copy.parts.map((part) => ({
        ...part,
        id: replacements.get(part.id),
        parentId: part.parentId === null ? null : replacements.get(part.parentId),
      }));
    }
    if (object.type === 'assembly') {
      const replacements = new Map(
        object.components.map((component, index) => [
          component.id,
          `${args.newId}_component_${index + 1}`,
        ]),
      );
      copy.components = copy.components.map((component) => ({
        ...component,
        id: replacements.get(component.id),
        parentId:
          component.parentId === null ? null : replacements.get(component.parentId),
      }));
    }
    copy.x += 24;
    copy.y += 24;
    const updatedProject = validateChangedProject({
      ...project,
      objects: [...project.objects, copy],
    });
    return {
      project: updatedProject,
      result: { objectId: object.id, duplicateId: copy.id },
    };
  }

  if (toolName === 'delete_object') {
    const object = findObject(project, args.objectId);
    const attachedObjects = project.objects.filter(
      (candidate) => candidate.attachment?.parentId === object.id,
    );
    if (attachedObjects.length) {
      throw new Error(
        `Cannot delete "${object.id}" while objects are attached to it: ${attachedObjects.map((item) => item.id).join(', ')}. Detach them first.`,
      );
    }
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.filter((candidate) => candidate.id !== object.id),
    });
    return {
      project: updatedProject,
      result: { deletedObjectId: object.id },
    };
  }

  if (toolName === 'reorder_layer') {
    const object = findObject(project, args.objectId);
    if (args.index >= project.objects.length) {
      throw new Error('Layer index must be within the scene object list.');
    }
    const objects = project.objects.filter((candidate) => candidate.id !== object.id);
    objects.splice(args.index, 0, object);
    return {
      project: { ...project, objects },
      result: { objectId: object.id, index: args.index },
    };
  }

  if (toolName === 'add_character') {
    requireRecord(args, 'Tool arguments');
    const id = requireString(args.id, 'Character ID');
    const name = requireString(args.name, 'Character name');
    const character = createCharacter(
      id,
      requireFiniteNumber(args.x, 'Character x position'),
      requireFiniteNumber(args.y, 'Character y position'),
      name,
    );
    if (args.scaleX !== undefined) character.scaleX = args.scaleX;
    if (args.scaleY !== undefined) character.scaleY = args.scaleY;
    if (args.depthRole !== undefined) character.depthRole = args.depthRole;
    const updatedProject = validateChangedProject({
      ...project,
      objects: [...project.objects, character],
    });
    return {
      project: updatedProject,
      result: { characterId: id, partCount: character.parts.length },
    };
  }

  if (toolName === 'apply_character_action') {
    requireRecord(args, 'Tool arguments');
    const character = findObject(project, args.characterId, 'character');
    if (typeof args.action !== 'string') {
      throw new Error('Action must be a string.');
    }
    const durationFrames = args.durationFrames;
    const startFrame = args.startFrame;
    requireSceneFrame(project, startFrame, 'Action start frame');
    if (!Number.isInteger(durationFrames) || durationFrames < 1) {
      throw new Error('Action duration must be at least one frame.');
    }
    requireSceneFrame(project, startFrame + durationFrames, 'Action end frame');
    if (args.loop !== undefined && typeof args.loop !== 'boolean') {
      throw new Error('Action loop must be a boolean.');
    }
    if (
      args.replaceExisting !== undefined &&
      typeof args.replaceExisting !== 'boolean'
    ) {
      throw new Error('replaceExisting must be a boolean.');
    }
    if (
      args.overlapStrategy !== undefined &&
      !['reject', 'replace', 'sequence', 'blend'].includes(args.overlapStrategy)
    ) {
      throw new Error('overlapStrategy must be reject, replace, sequence, or blend.');
    }
    const plan = createCharacterActionPlan(
      character,
      args.action,
      startFrame,
      durationFrames,
      args.loop ?? false,
    );
    const applied = applyCharacterAction(character, plan, {
      replaceExisting: args.replaceExisting ?? false,
      overlapStrategy: args.overlapStrategy,
    });
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === character.id ? applied.character : object,
      ),
    });
    return {
      project: updatedProject,
      result: {
        characterId: character.id,
        action: args.action,
        startFrame,
        endFrame: startFrame + durationFrames,
        keyframeCount: plan.length,
        replacedKeyframes: applied.replacedKeyframes,
      },
    };
  }

  if (toolName === 'apply_character_pose') {
    const character = findObject(project, args.characterId, 'character');
    requireSceneFrame(project, args.startFrame, 'Pose start frame');
    requireSceneFrame(
      project,
      args.startFrame + args.durationFrames,
      'Pose end frame',
    );
    const plan = createCharacterPosePlan(
      character,
      args.pose,
      args.startFrame,
      args.durationFrames,
    );
    const updatedCharacter = {
      ...character,
      parts: character.parts.map((part) => {
        const keys = plan.filter((keyframe) => keyframe.partId === part.id);
        if (keys.length === 0) return part;
        const keyframes = { ...part.keyframes };
        for (const keyframe of keys) {
          keyframes.rotation = addOrUpdateKeyframe(
            { keyframes },
            'rotation',
            keyframe.frame,
            keyframe.value,
            keyframe.easing ?? 'linear',
          ).keyframes.rotation;
        }
        return { ...part, keyframes };
      }),
    };
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === character.id ? updatedCharacter : object,
      ),
    });
    return {
      project: updatedProject,
      result: {
        characterId: character.id,
        pose: args.pose,
        startFrame: args.startFrame,
        endFrame: args.startFrame + args.durationFrames,
        keyframeCount: plan.length,
      },
    };
  }

  if (toolName === 'apply_character_expression') {
    requireRecord(args, 'Tool arguments');
    const character = findObject(project, args.characterId, 'character');
    requireSceneFrame(project, args.startFrame, 'Expression start frame');
    requireSceneFrame(
      project,
      args.startFrame + args.durationFrames,
      'Expression end frame',
    );
    const plan = createCharacterEmotionPlan(
      character,
      args.expression,
      args.startFrame,
      args.durationFrames,
      {
        intensity: args.intensity ?? 1,
        easing: args.easing ?? 'ease-in-out',
        syncBodyPose: args.syncBodyPose ?? false,
      },
    );
    const applied = applyCharacterAction(character, plan.keyframes, {
      replaceExisting: args.replaceExisting ?? false,
    });
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === character.id ? applied.character : object,
      ),
    });
    return {
      project: updatedProject,
      result: {
        characterId: character.id,
        expression: plan.expression,
        bodyPose: plan.bodyPose,
        startFrame: plan.startFrame,
        endFrame: plan.endFrame,
        intensity: plan.intensity,
        easing: plan.easing,
        affectedParts: plan.affectedParts,
        keyframeCount: plan.keyframes.length,
        replacedKeyframes: applied.replacedKeyframes,
      },
    };
  }

  if (toolName === 'apply_character_emotion_sequence') {
    requireRecord(args, 'Tool arguments');
    const character = findObject(project, args.characterId, 'character');
    requireSceneFrame(project, args.startFrame, 'Emotion sequence start frame');
    const plan = createCharacterEmotionSequencePlan(
      character,
      args.emotions,
      args.startFrame,
      {
        intensity: args.intensity ?? 1,
        easing: args.easing ?? 'ease-in-out',
        syncBodyPose: args.syncBodyPose ?? true,
        replaceExisting: args.replaceExisting ?? false,
      },
    );
    requireSceneFrame(project, plan.endFrame, 'Emotion sequence end frame');
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === character.id ? plan.character : object,
      ),
    });
    return {
      project: updatedProject,
      result: {
        characterId: character.id,
        startFrame: plan.startFrame,
        endFrame: plan.endFrame,
        steps: plan.steps,
        keyframeCount: plan.keyframeCount,
        replacedKeyframes: plan.replacedKeyframes,
      },
    };
  }

  if (toolName === 'apply_character_gesture' || toolName === 'apply_character_gesture_sequence') {
    requireRecord(args, 'Tool arguments');
    const character = findObject(project, args.characterId, 'character');
    const startFrame = args.startFrame;
    requireSceneFrame(project, startFrame, 'Gesture start frame');
    let plan;
    if (toolName === 'apply_character_gesture') {
      requireSceneFrame(project, startFrame + args.durationFrames, 'Gesture end frame');
      plan = createCharacterGesturePlan(character, args.gesture, startFrame, args.durationFrames, {
        intensity: args.intensity ?? 1,
        easing: args.easing ?? 'ease-in-out',
      });
    } else {
      plan = createCharacterGestureSequencePlan(character, args.gestures, startFrame);
      requireSceneFrame(project, plan.endFrame, 'Gesture sequence end frame');
    }
    const applied = toolName === 'apply_character_gesture_sequence'
      ? { character: plan.character, replacedKeyframes: 0 }
      : applyCharacterAction(character, plan.keyframes, {
          replaceExisting: args.replaceExisting ?? false,
        });
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === character.id ? applied.character : object,
      ),
    });
    return {
      project: updatedProject,
      result: toolName === 'apply_character_gesture'
        ? {
            characterId: character.id,
            gesture: plan.gesture,
            startFrame: plan.startFrame,
            endFrame: plan.endFrame,
            intensity: plan.intensity,
            affectedParts: plan.affectedParts,
            keyframeCount: plan.keyframes.length,
            replacedKeyframes: applied.replacedKeyframes,
          }
        : {
            characterId: character.id,
            startFrame: plan.startFrame,
            endFrame: plan.endFrame,
            steps: plan.steps,
            keyframeCount: plan.keyframeCount,
            replacedKeyframes: applied.replacedKeyframes,
          },
    };
  }

  if (toolName === 'transition_motion') {
    requireRecord(args, 'Tool arguments');
    const character = findObject(project, args.characterId, 'character');
    const startFrame = args.startFrame;
    const durationFrames = args.durationFrames;
    requireSceneFrame(project, startFrame, 'Motion transition start frame');
    requireSceneFrame(project, startFrame + durationFrames, 'Motion transition end frame');
    const rootTargets = Object.fromEntries([
      ['x', args.rootX],
      ['y', args.rootY],
      ['rotation', args.rootRotation],
    ].filter(([, value]) => value !== undefined));
    let transitionRootTargets = rootTargets;
    let rootTargetSpace = 'local';
    if (Object.keys(rootTargets).length && character.attachment) {
      const parent = findObject(project, character.attachment.parentId, 'assembly');
      const anchor = parent.anchors?.find((candidate) => candidate.id === character.attachment.anchorId);
      if (!anchor) throw new Error(`Attached character "${character.id}" has no valid parent anchor.`);
      const evaluatedAtEnd = evaluateProjectAtFrame(project, startFrame + durationFrames);
      const parentAtEnd = evaluatedAtEnd.find((object) => object.id === parent.id);
      const characterAtEnd = evaluatedAtEnd.find((object) => object.id === character.id);
      const targetWorld = {
        x: rootTargets.x ?? characterAtEnd.x,
        y: rootTargets.y ?? characterAtEnd.y,
      };
      const localOffset = worldPointToAttachmentOffset(parentAtEnd, anchor, targetWorld);
      transitionRootTargets = {
        ...(rootTargets.x === undefined && rootTargets.y === undefined ? {} : { x: localOffset.x, y: localOffset.y }),
        ...(rootTargets.rotation === undefined ? {} : { rotation: rootTargets.rotation - (parentAtEnd.rotation ?? 0) - (anchor.rotation ?? 0) }),
      };
      rootTargetSpace = 'world-converted-to-attachment-local';
    }
    const plan = createCharacterMotionTransitionPlan(
      character,
      startFrame,
      durationFrames,
      args.targetState,
      args.easing ?? 'ease-in-out',
      transitionRootTargets,
      args.rootEasing ?? args.easing ?? 'ease-in-out',
    );
    const updatedCharacter = plan.keyframes.concat(plan.rootKeyframes).reduce(
      (current, keyframe) => {
        if (keyframe.partId === character.id) {
          return addOrUpdateKeyframe(current, keyframe.property, keyframe.frame, keyframe.value, keyframe.easing);
        }
        return {
          ...current,
          parts: current.parts.map((part) => part.id === keyframe.partId
            ? addOrUpdateKeyframe(part, keyframe.property, keyframe.frame, keyframe.value, keyframe.easing)
            : part),
        };
      },
      character,
    );
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) => object.id === character.id ? updatedCharacter : object),
    });
    return {
      project: updatedProject,
      result: {
        characterId: character.id,
        targetState: plan.targetState,
        startFrame: plan.startFrame,
        endFrame: plan.endFrame,
        durationFrames,
        jointKeyframeCount: plan.keyframes.length,
        rootKeyframeCount: plan.rootKeyframes.length,
        attached: Boolean(character.attachment),
        rootTargetSpace,
        easing: plan.easing,
        rootEasing: plan.rootEasing,
      },
    };
  }

  if (toolName === 'apply_character_interaction') {
    const firstCharacter = findObject(
      project,
      args.firstCharacterId,
      'character',
    );
    const secondCharacter = findObject(
      project,
      args.secondCharacterId,
      'character',
    );
    requireSceneFrame(project, args.startFrame, 'Interaction start frame');
    requireSceneFrame(
      project,
      args.startFrame + args.durationFrames,
      'Interaction end frame',
    );
    if (
      args.replaceExisting !== undefined &&
      typeof args.replaceExisting !== 'boolean'
    ) {
      throw new Error('replaceExisting must be a boolean.');
    }
    const interactionPlan = createCharacterInteractionPlan(
      firstCharacter,
      secondCharacter,
      args.interaction,
      args.startFrame,
      args.durationFrames,
      {
        x: args.sharedTravelX ?? 0,
        y: args.sharedTravelY ?? 0,
      },
    );
    const updatedById = new Map();
    for (const [index, participant] of interactionPlan.participants.entries()) {
      const sourceCharacter =
        participant.characterId === firstCharacter.id
          ? firstCharacter
          : secondCharacter;
      const depthOrder =
        index === 0 ? args.firstArmDepth : args.secondArmDepth;
      const appliedCharacter = applyCharacterAction(
        sourceCharacter,
        participant.keyframes,
        { replaceExisting: args.replaceExisting ?? false },
      ).character;
      if (depthOrder === undefined) {
        updatedById.set(participant.characterId, appliedCharacter);
        continue;
      }
      updatedById.set(participant.characterId, {
        ...appliedCharacter,
        parts: appliedCharacter.parts.map((part) => {
          if (part.id !== participant.contactArmId) return part;
          if (depthOrder === 'normal') {
            const normalPart = { ...part };
            delete normalPart.depthOrder;
            return normalPart;
          }
          return { ...part, depthOrder };
        }),
      });
    }
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map(
        (object) => updatedById.get(object.id) ?? object,
      ),
    });
    return {
      project: updatedProject,
      result: {
        interaction: interactionPlan.interaction,
        participantIds: [firstCharacter.id, secondCharacter.id],
        startFrame: interactionPlan.startFrame,
        endFrame: interactionPlan.endFrame,
        contactStartFrame: interactionPlan.contactStartFrame,
        contactEndFrame: interactionPlan.contactEndFrame,
        contactPoint: interactionPlan.contactPoint,
        sharedTravel: interactionPlan.sharedTravel,
        keyframeCount: interactionPlan.participants.reduce(
          (count, participant) => count + participant.keyframes.length,
          0,
        ),
      },
    };
  }

  if (toolName === 'apply_character_sequence') {
    requireRecord(args, 'Tool arguments');
    const character = findObject(project, args.characterId, 'character');
    requireSceneFrame(project, args.startFrame, 'Sequence start frame');
    if (!Array.isArray(args.actions)) {
      throw new Error('Sequence actions must be an array.');
    }
    const sequence = createCharacterActionSequencePlan(
      character,
      args.actions,
      args.startFrame,
    );
    requireSceneFrame(project, sequence.endFrame, 'Sequence end frame');
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === character.id ? sequence.character : object,
      ),
    });
    return {
      project: updatedProject,
      result: {
        characterId: character.id,
        startFrame: sequence.startFrame,
        endFrame: sequence.endFrame,
        steps: sequence.steps,
        keyframeCount: sequence.keyframeCount,
        replacedKeyframes: sequence.replacedKeyframes,
      },
    };
  }

  if (toolName === 'set_character_transform') {
    requireRecord(args, 'Tool arguments');
    const character = findObject(project, args.characterId, 'character');
    const properties = requireRecord(args.properties, 'Transform properties');
    const entries = Object.entries(properties);
    if (entries.length === 0) {
      throw new Error('At least one character transform property is required.');
    }
    for (const [property, value] of entries) {
      if (!CHARACTER_TRANSFORM_PROPERTIES.includes(property)) {
        throw new Error(`Unsupported character transform property "${property}".`);
      }
      requireFiniteNumber(value, `Character ${property}`);
    }
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) =>
        object.id === character.id
          ? { ...object, ...properties }
          : object,
      ),
    });
    return {
      project: updatedProject,
      result: { characterId: character.id, properties },
    };
  }

  if (toolName === 'set_object_property') {
    requireRecord(args, 'Tool arguments');
    const object = findObject(project, args.objectId);
    const property = requireString(args.property, 'Property name');
    if (!OBJECT_PROPERTIES[object.type].includes(property)) {
      throw new Error(
        `Property "${property}" is not supported for ${object.type} objects.`,
      );
    }
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((candidate) =>
        candidate.id === object.id
          ? { ...candidate, [property]: args.value }
          : candidate,
      ),
    });
    return {
      project: updatedProject,
      result: { objectId: object.id, property, value: args.value },
    };
  }

  if (toolName === 'set_camera') {
    const currentCamera =
      project.camera ?? createDefaultCamera(project.width, project.height);
    const camera = normalizeCamera(
      {
        ...currentCamera,
        x: args.x,
        y: args.y,
        zoom: args.zoom,
      },
      project.width,
      project.height,
      project.durationSeconds,
    );
    const updatedProject = validateChangedProject({ ...project, camera });
    return {
      project: updatedProject,
      result: { camera },
    };
  }

  if (toolName === 'set_camera_keyframe') {
    requireSceneFrame(project, args.frame, 'Camera keyframe frame');
    const currentCamera =
      project.camera ?? createDefaultCamera(project.width, project.height);
    const camera = normalizeCamera(
      addCameraKeyframe(
        currentCamera,
        args.property,
        args.frame,
        args.value,
        args.easing,
      ),
      project.width,
      project.height,
      project.durationSeconds,
    );
    const updatedProject = validateChangedProject({ ...project, camera });
    return {
      project: updatedProject,
      result: {
        property: args.property,
        frame: args.frame,
        value: args.value,
        ...(args.easing === undefined ? {} : { easing: args.easing }),
      },
    };
  }

  if (toolName === 'set_keyframe') {
    requireRecord(args, 'Tool arguments');
    let object = project.objects.find((candidate) => candidate.id === args.objectId);
    let inferredComponentId;
    if (!object && args.partId === undefined && args.componentId === undefined) {
      object = project.objects.find(
        (candidate) =>
          (candidate.type === 'assembly' || candidate.type === 'character') &&
          (candidate.components ?? candidate.parts ?? []).some(
            (component) => component.id === args.objectId,
          ),
      );
      if (object) inferredComponentId = args.objectId;
    }
    if (!object) object = findObject(project, args.objectId);
    requireSceneFrame(project, args.frame, 'Keyframe frame');
    let target = object;
    if (args.partId !== undefined && args.componentId !== undefined) {
      throw new Error('Provide either partId or componentId, not both.');
    }
    const targetId = args.componentId ?? args.partId ?? inferredComponentId;
    if (targetId !== undefined) {
      if (object.type !== 'character' && object.type !== 'assembly') {
        throw new Error('Only characters and assemblies have editable components.');
      }
      const targets =
        object.type === 'character' ? object.parts : object.components;
      target = targets.find((part) => part.id === targetId);
      if (!target) {
        throw new Error(`Object has no component "${targetId}".`);
      }
    }
    if (typeof args.property !== 'string') {
      throw new Error('Keyframe property must be a string.');
    }
    const updatedTarget = addOrUpdateKeyframe(
      target,
      args.property,
      args.frame,
      args.value,
      args.easing,
    );
    const updatedObject =
      target === object
        ? updatedTarget
        : {
            ...object,
              ...(object.type === 'character'
                ? {
                    parts: object.parts.map((part) =>
                      part.id === target.id ? updatedTarget : part,
                    ),
                  }
                : {
                    components: object.components.map((part) =>
                      part.id === target.id ? updatedTarget : part,
                    ),
                  }),
            };
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((candidate) =>
        candidate.id === object.id ? updatedObject : candidate,
      ),
    });
    return {
      project: updatedProject,
      result: {
        objectId: object.id,
        ...(targetId === undefined ? {} : { componentId: targetId }),
        property: args.property,
        frame: args.frame,
        value: args.value,
      },
    };
  }

  if (toolName === 'follow_path') {
    const object = findObject(project, args.objectId);
    const pathAssembly = findObject(project, args.pathObjectId, 'assembly');
    if (object.id === pathAssembly.id) {
      throw new Error('The object following a path must be different from the path assembly.');
    }
    if (object.attachment) {
      throw new Error(
        `Cannot bake path motion for attached object "${object.id}"; animate its parent or detach it first.`,
      );
    }
    if (args.startFrame > args.endFrame) {
      throw new Error('Path motion end frame must not precede the start frame.');
    }
    requireSceneFrame(project, args.startFrame, 'Path motion start frame');
    requireSceneFrame(project, args.endFrame, 'Path motion end frame');
    const pathComponent = findPathComponent(pathAssembly, args.pathComponentId);
    const samples = createPathMotionSamples({
      project,
      object,
      pathAssembly,
      pathComponent,
      startFrame: args.startFrame,
      endFrame: args.endFrame,
      startProgress: args.startProgress ?? 0,
      endProgress: args.endProgress ?? 1,
      orientToPath: args.orientToPath ?? true,
      rotationOffset: args.rotationOffset ?? 0,
      stepFrames: args.stepFrames ?? 1,
      easing: args.easing ?? 'linear',
    });
    const wheelKeyframes = args.wheelComponentIds === undefined
      ? []
      : createWheelMotionKeyframes({
        assembly: object,
        wheelComponentIds: args.wheelComponentIds,
        motionSamples: samples,
      });
    let updatedObject = object;
    for (const sample of samples) {
      updatedObject = addOrUpdateKeyframe(
        updatedObject,
        'x',
        sample.frame,
        sample.x,
        'linear',
      );
      updatedObject = addOrUpdateKeyframe(
        updatedObject,
        'y',
        sample.frame,
        sample.y,
        'linear',
      );
      if (sample.rotation !== undefined) {
        updatedObject = addOrUpdateKeyframe(
          updatedObject,
          'rotation',
          sample.frame,
          sample.rotation,
          'linear',
        );
      }
    }
    for (const wheel of wheelKeyframes) {
      const component = updatedObject.components.find(
        (candidate) => candidate.id === wheel.componentId,
      );
      const updatedComponent = wheel.keyframes.reduce(
        (currentComponent, keyframe) => addOrUpdateKeyframe(
          currentComponent,
          'rotation',
          keyframe.frame,
          keyframe.value,
          'linear',
        ),
        component,
      );
      updatedObject = {
        ...updatedObject,
        components: updatedObject.components.map((candidate) =>
          candidate.id === wheel.componentId ? updatedComponent : candidate,
        ),
      };
    }
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((candidate) =>
        candidate.id === object.id ? updatedObject : candidate,
      ),
    });
    return {
      project: updatedProject,
      result: {
        objectId: object.id,
        pathObjectId: pathAssembly.id,
        pathComponentId: pathComponent.id,
        startFrame: args.startFrame,
        endFrame: args.endFrame,
        keyframeCount: samples.length,
        wheelComponentIds: args.wheelComponentIds ?? [],
        wheelKeyframeCount: wheelKeyframes.reduce(
          (count, wheel) => count + wheel.keyframes.length,
          0,
        ),
        orientedToPath: args.orientToPath ?? true,
        easing: args.easing ?? 'linear',
      },
    };
  }

  if (toolName === 'walk_path') {
    const character = findObject(project, args.characterId, 'character');
    const pathAssembly = findObject(project, args.pathObjectId, 'assembly');
    if (character.id === pathAssembly.id) {
      throw new Error('The character following a path must be different from the path assembly.');
    }
    if (character.attachment) {
      throw new Error(
        `Cannot synchronize walking for attached character "${character.id}"; animate its parent or detach it first.`,
      );
    }
    if (args.startFrame > args.endFrame) {
      throw new Error('Walking end frame must not precede the start frame.');
    }
    requireSceneFrame(project, args.startFrame, 'Walking start frame');
    requireSceneFrame(project, args.endFrame, 'Walking end frame');
    const pathComponent = findPathComponent(pathAssembly, args.pathComponentId);
    const samples = createPathMotionSamples({
      project,
      object: character,
      pathAssembly,
      pathComponent,
      startFrame: args.startFrame,
      endFrame: args.endFrame,
      startProgress: args.startProgress ?? 0,
      endProgress: args.endProgress ?? 1,
      orientToPath: args.orientToPath ?? true,
      rotationOffset: args.rotationOffset ?? 0,
      stepFrames: args.stepFrames ?? 1,
      easing: args.easing ?? 'linear',
    });
    const walkPlan = createSynchronizedWalkingPlan(character, samples, {
      strideLength: args.strideLength ?? 80,
      blendFrames: args.blendFrames ?? 6,
      phaseOffset: args.phaseOffset ?? 0,
    });
    let updatedCharacter = character;
    for (const sample of samples) {
      updatedCharacter = addOrUpdateKeyframe(
        updatedCharacter,
        'x',
        sample.frame,
        sample.x,
        'linear',
      );
      updatedCharacter = addOrUpdateKeyframe(
        updatedCharacter,
        'y',
        sample.frame,
        sample.y,
        'linear',
      );
      if (sample.rotation !== undefined) {
        updatedCharacter = addOrUpdateKeyframe(
          updatedCharacter,
          'rotation',
          sample.frame,
          sample.rotation,
          'linear',
        );
      }
    }
    const applied = applyCharacterAction(character, walkPlan, {
      replaceExisting: args.replaceExisting ?? false,
    });
    updatedCharacter = {
      ...updatedCharacter,
      parts: applied.character.parts,
    };
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((candidate) =>
        candidate.id === character.id ? updatedCharacter : candidate,
      ),
    });
    return {
      project: updatedProject,
      result: {
        characterId: character.id,
        pathObjectId: pathAssembly.id,
        pathComponentId: pathComponent.id,
        startFrame: args.startFrame,
        endFrame: args.endFrame,
        sampleCount: samples.length,
        walkKeyframeCount: walkPlan.length,
        strideLength: args.strideLength ?? 80,
        easing: args.easing ?? 'linear',
        replacedKeyframes: applied.replacedKeyframes,
      },
    };
  }

  if (toolName === 'coordinate_rider') {
    const rider = findObject(project, args.riderId, 'character');
    const vehicle = findObject(project, args.vehicleId, 'assembly');
    const pathAssembly = findObject(project, args.pathObjectId, 'assembly');
    if (rider.id === vehicle.id || rider.id === pathAssembly.id || vehicle.id === pathAssembly.id) {
      throw new Error('Rider, vehicle, and path assembly must be different objects.');
    }
    if (rider.keyframes && Object.keys(rider.keyframes).some(
      (property) => rider.keyframes[property]?.length,
    )) {
      throw new Error(
        `Cannot coordinate attached rider "${rider.id}" while it has root transform keyframes; remove or bake those keys first.`,
      );
    }
    if (rider.attachment && rider.attachment.parentId !== vehicle.id) {
      throw new Error(`Rider "${rider.id}" is already attached to another object.`);
    }
    if (args.startFrame > args.endFrame) {
      throw new Error('Rider coordination end frame must not precede the start frame.');
    }
    requireSceneFrame(project, args.startFrame, 'Rider coordination start frame');
    requireSceneFrame(project, args.endFrame, 'Rider coordination end frame');
    const pathComponent = findPathComponent(pathAssembly, args.pathComponentId);
    const seatAnchorId = args.seatAnchorId ?? 'seat';
    const seatAnchor = vehicle.anchors?.find((anchor) => anchor.id === seatAnchorId);
    if (!seatAnchor) {
      throw new Error(
        `Vehicle "${vehicle.id}" has no seat anchor "${seatAnchorId}".`,
      );
    }
    const samples = createPathMotionSamples({
      project,
      object: vehicle,
      pathAssembly,
      pathComponent,
      startFrame: args.startFrame,
      endFrame: args.endFrame,
      startProgress: args.startProgress ?? 0,
      endProgress: args.endProgress ?? 1,
      orientToPath: args.orientToPath ?? true,
      rotationOffset: args.rotationOffset ?? 0,
      stepFrames: args.stepFrames ?? 1,
      easing: args.easing ?? 'linear',
    });
    const plan = createRiderCoordinationPlan({
      rider,
      vehicle,
      motionSamples: samples,
      wheelComponentIds: args.wheelComponentIds,
      pedalComponentId: args.pedalComponentId,
      pedalRatio: args.pedalRatio ?? 1,
      blendFrames: args.blendFrames ?? 6,
    });
    let updatedVehicle = vehicle;
    for (const sample of samples) {
      updatedVehicle = addOrUpdateKeyframe(updatedVehicle, 'x', sample.frame, sample.x, 'linear');
      updatedVehicle = addOrUpdateKeyframe(updatedVehicle, 'y', sample.frame, sample.y, 'linear');
      if (sample.rotation !== undefined) {
        updatedVehicle = addOrUpdateKeyframe(
          updatedVehicle,
          'rotation',
          sample.frame,
          sample.rotation,
          'linear',
        );
      }
    }
    updatedVehicle = {
      ...updatedVehicle,
      components: updatedVehicle.components.map((component) => {
        const wheel = plan.wheelKeyframes.find((item) => item.componentId === component.id);
        if (wheel) return applyComponentKeyframes(component, wheel.keyframes);
        if (component.id === args.pedalComponentId) {
          return applyComponentKeyframes(component, plan.pedalRotationSamples.map((value, index) => ({
            frame: samples[index].frame,
            value,
          })));
        }
        return component;
      }),
    };
    const evaluated = evaluateProjectAtFrame(project, 0);
    const riderWorld = evaluated.find((object) => object.id === rider.id);
    const vehicleWorld = evaluated.find((object) => object.id === vehicle.id);
    const hasOffsetX = args.riderOffsetX !== undefined;
    const hasOffsetY = args.riderOffsetY !== undefined;
    if (hasOffsetX !== hasOffsetY) {
      throw new Error('riderOffsetX and riderOffsetY must be provided together.');
    }
    const localOffset = hasOffsetX
      ? {
          x: requireFiniteNumber(args.riderOffsetX, 'Rider horizontal offset'),
          y: requireFiniteNumber(args.riderOffsetY, 'Rider vertical offset'),
        }
      : worldPointToAttachmentOffset(vehicleWorld, seatAnchor, riderWorld);
    const riderRotation = args.riderRotationOffset === undefined
      ? riderWorld.rotation - vehicleWorld.rotation - (seatAnchor.rotation ?? 0)
      : requireFiniteNumber(args.riderRotationOffset, 'Rider rotation offset');
    const updatedRider = {
      ...rider,
      x: localOffset.x,
      y: localOffset.y,
      rotation: riderRotation,
      scaleX: (riderWorld.scaleX ?? 1) / (vehicleWorld.scaleX ?? 1),
      scaleY: (riderWorld.scaleY ?? 1) / (vehicleWorld.scaleY ?? 1),
      attachment: {
        parentId: vehicle.id,
        anchorId: seatAnchor.id,
      },
      parts: plan.riderKeyframes.reduce((currentParts, keyframe) =>
        currentParts.map((part) =>
          part.id === keyframe.partId
            ? addOrUpdateKeyframe(part, keyframe.property, keyframe.frame, keyframe.value, keyframe.easing)
            : part,
        ),
      rider.parts),
    };
    const updatedProject = validateChangedProject({
      ...project,
      objects: project.objects.map((candidate) => {
        if (candidate.id === vehicle.id) return updatedVehicle;
        if (candidate.id === rider.id) return updatedRider;
        return candidate;
      }),
    });
    return {
      project: updatedProject,
      result: {
        riderId: rider.id,
        vehicleId: vehicle.id,
        pathObjectId: pathAssembly.id,
        pathComponentId: pathComponent.id,
        seatAnchorId: seatAnchor.id,
        sampleCount: samples.length,
        wheelComponentIds: args.wheelComponentIds,
        pedalComponentId: args.pedalComponentId,
        riderKeyframeCount: plan.riderKeyframes.length,
        easing: args.easing ?? 'linear',
      },
    };
  }

  if (toolName === 'dismount_rider') {
    requireRecord(args, 'Tool arguments');
    const rider = findObject(project, args.riderId, 'character');
    const vehicle = findObject(project, args.vehicleId, 'assembly');
    if (!rider.attachment || rider.attachment.parentId !== vehicle.id) {
      throw new Error(
        `Rider "${rider.id}" must be attached to vehicle "${vehicle.id}" before dismounting.`,
      );
    }
    if (args.startFrame >= args.detachFrame || args.detachFrame > args.endFrame) {
      throw new Error('Dismount frames must satisfy startFrame < detachFrame <= endFrame.');
    }
    requireSceneFrame(project, args.startFrame, 'Dismount start frame');
    requireSceneFrame(project, args.detachFrame, 'Dismount frame');
    requireSceneFrame(project, args.endFrame, 'Dismount end frame');
    if (args.detachFrame >= Math.round(project.durationSeconds * FRAME_RATE)) {
      throw new Error('Dismount frame must leave at least one frame to verify the stopped vehicle.');
    }
    const rootKeyframed = ['x', 'y', 'rotation', 'scaleX', 'scaleY'].filter(
      (property) => rider.keyframes?.[property]?.length,
    );
    if (rootKeyframed.length) {
      throw new Error(
        `Cannot dismount rider "${rider.id}" while it has root transform keyframes (${rootKeyframed.join(', ')}); coordinate the rider first, then dismount.`,
      );
    }
    const stopSample = evaluateProjectAtFrame(project, args.startFrame)
      .find((object) => object.id === vehicle.id);
    const frozenVehicle = {
      ...vehicle,
      keyframes: {
        ...vehicle.keyframes,
        x: addOrUpdateKeyframe(
          { ...vehicle, keyframes: { ...vehicle.keyframes, x: (vehicle.keyframes?.x ?? []).filter((keyframe) => keyframe.frame <= args.startFrame) } },
          'x', args.startFrame, stopSample.x, 'linear',
        ).keyframes.x,
        y: addOrUpdateKeyframe(
          { ...vehicle, keyframes: { ...vehicle.keyframes, y: (vehicle.keyframes?.y ?? []).filter((keyframe) => keyframe.frame <= args.startFrame) } },
          'y', args.startFrame, stopSample.y, 'linear',
        ).keyframes.y,
        rotation: addOrUpdateKeyframe(
          { ...vehicle, keyframes: { ...vehicle.keyframes, rotation: (vehicle.keyframes?.rotation ?? []).filter((keyframe) => keyframe.frame <= args.startFrame) } },
          'rotation', args.startFrame, stopSample.rotation, 'linear',
        ).keyframes.rotation,
      },
      components: vehicle.components.map((component) => {
        const evaluatedComponent = stopSample.components?.find((candidate) => candidate.id === component.id);
        if (!evaluatedComponent?.keyframes?.rotation?.length) return component;
        const base = {
          ...component,
          keyframes: {
            ...component.keyframes,
            rotation: (component.keyframes.rotation ?? []).filter((keyframe) => keyframe.frame <= args.startFrame),
          },
        };
        return {
          ...base,
          keyframes: {
            ...base.keyframes,
            rotation: addOrUpdateKeyframe(base, 'rotation', args.startFrame, evaluatedComponent.rotation, 'linear').keyframes.rotation,
          },
        };
      }),
    };
    const motionProject = validateChangedProject({
      ...project,
      objects: project.objects.map((object) => object.id === vehicle.id ? frozenVehicle : object),
    });
    const before = evaluateProjectAtFrame(motionProject, Math.max(0, args.detachFrame - 1))
      .find((object) => object.id === vehicle.id);
    const atDetach = evaluateProjectAtFrame(motionProject, args.detachFrame)
      .find((object) => object.id === vehicle.id);
    const after = evaluateProjectAtFrame(motionProject, args.detachFrame + 1)
      .find((object) => object.id === vehicle.id);
    const stationary = [before, atDetach, after].every((sample) => sample) &&
      Math.abs(before.x - atDetach.x) < 0.0001 &&
      Math.abs(before.y - atDetach.y) < 0.0001 &&
      Math.abs(before.rotation - atDetach.rotation) < 0.0001 &&
      Math.abs(atDetach.x - after.x) < 0.0001 &&
      Math.abs(atDetach.y - after.y) < 0.0001 &&
      Math.abs(atDetach.rotation - after.rotation) < 0.0001;
    if (!stationary) {
      throw new Error(
        `Vehicle "${vehicle.id}" must be stationary before rider "${rider.id}" dismounts; stop the vehicle before frame ${args.detachFrame}.`,
      );
    }

    const easing = args.easing ?? 'ease-in-out';
    const posePlan = createCharacterMotionTransitionPlan(
      rider,
      args.startFrame,
      args.detachFrame - args.startFrame,
      'idle',
      easing,
      {},
      easing,
    );
    const posedRider = posePlan.keyframes.concat(posePlan.rootKeyframes).reduce(
      (current, keyframe) => keyframe.partId === rider.id
        ? addOrUpdateKeyframe(current, keyframe.property, keyframe.frame, keyframe.value, keyframe.easing)
        : {
            ...current,
            parts: current.parts.map((part) => part.id === keyframe.partId
              ? addOrUpdateKeyframe(part, keyframe.property, keyframe.frame, keyframe.value, keyframe.easing)
              : part),
          },
      rider,
    );
    const posedProject = {
      ...motionProject,
      objects: motionProject.objects.map((object) => object.id === rider.id ? posedRider : object),
    };
    const riderWorld = evaluateProjectAtFrame(posedProject, args.detachFrame)
      .find((object) => object.id === rider.id);
    const detachedRider = {
      ...posedRider,
      x: riderWorld.x,
      y: riderWorld.y,
      rotation: riderWorld.rotation,
      scaleX: riderWorld.scaleX,
      scaleY: riderWorld.scaleY,
    };
    delete detachedRider.attachment;
    const movedRider = {
      ...detachedRider,
      keyframes: {
        ...detachedRider.keyframes,
        x: addOrUpdateKeyframe(
          addOrUpdateKeyframe(detachedRider, 'x', args.detachFrame, riderWorld.x, 'linear'),
          'x', args.endFrame, args.targetX, easing,
        ).keyframes.x,
        y: addOrUpdateKeyframe(
          addOrUpdateKeyframe(detachedRider, 'y', args.detachFrame, riderWorld.y, 'linear'),
          'y', args.endFrame, args.targetY, easing,
        ).keyframes.y,
        rotation: addOrUpdateKeyframe(
          addOrUpdateKeyframe(detachedRider, 'rotation', args.detachFrame, riderWorld.rotation, 'linear'),
          'rotation', args.endFrame, args.targetRotation ?? riderWorld.rotation, easing,
        ).keyframes.rotation,
      },
    };
    const updatedProject = validateChangedProject({
      ...posedProject,
      objects: posedProject.objects.map((object) => object.id === rider.id ? movedRider : object),
    });
    return {
      project: updatedProject,
      result: {
        riderId: rider.id,
        vehicleId: vehicle.id,
        startFrame: args.startFrame,
        detachedAtFrame: args.detachFrame,
        endFrame: args.endFrame,
        worldTransformPreserved: true,
        targetState: 'idle',
      },
    };
  }

  if (toolName === 'set_scene_duration') {
    requireRecord(args, 'Tool arguments');
    const durationSeconds = requireFiniteNumber(
      args.durationSeconds,
      'Scene duration',
    );
    if (durationSeconds < 1 || durationSeconds > MAX_DURATION_SECONDS) {
      throw new Error(
        `Scene duration must be between 1 and ${MAX_DURATION_SECONDS} seconds.`,
      );
    }
    assertNoKeyframesBeyond(project, durationSeconds);
    const updatedProject = validateChangedProject({
      ...project,
      durationSeconds,
    });
    return {
      project: updatedProject,
      result: { durationSeconds },
    };
  }

  if (toolName === 'preview_animation') {
    requireRecord(args, 'Tool arguments');
    const { startFrame, endFrame, stepFrames } = args;
    requireSceneFrame(project, startFrame, 'Preview start frame');
    requireSceneFrame(project, endFrame, 'Preview end frame');
    if (endFrame < startFrame) {
      throw new Error('Preview end frame must not precede the start frame.');
    }
    if (!Number.isInteger(stepFrames) || stepFrames < 1) {
      throw new Error('Preview step must be at least one frame.');
    }
    const sampleCount = Math.ceil((endFrame - startFrame) / stepFrames) + 1;
    if (sampleCount > MAX_PREVIEW_SAMPLES) {
      throw new Error(
        `Preview range exceeds the limit of ${MAX_PREVIEW_SAMPLES} samples.`,
      );
    }
    const samples = [];
    for (let frame = startFrame; frame <= endFrame; frame += stepFrames) {
      samples.push({
        frame,
        objects: evaluateProjectAtFrame(project, frame),
      });
    }
    if (
      samples.length &&
      samples[samples.length - 1].frame !== endFrame &&
      samples.length < MAX_PREVIEW_SAMPLES
    ) {
      samples.push({
        frame: endFrame,
        objects: evaluateProjectAtFrame(project, endFrame),
      });
    }
    return {
      project,
      result: { samples },
    };
  }

  throw new Error(`Unknown animation tool "${toolName}".`);
}

export function executeAnimationTool(projectInput, toolName, args = {}) {
  // Public safe entry point: validate input and tool arguments, run one edit,
  // then return either a validated project or a structured error result.
  const tool = typeof toolName === 'string' ? toolName : '';
  try {
    if (!ANIMATION_TOOL_SCHEMAS[tool]) {
      return {
        ok: false,
        tool,
        error: {
          code: 'unknown_tool',
          message: `Unknown animation tool "${tool}".`,
        },
      };
    }
    validateSchemaValue(args, ANIMATION_TOOL_SCHEMAS[tool], 'Tool arguments');
    const project = normalizeProject(projectInput);
    const execution = runTool(project, tool, args);
    return {
      ok: true,
      tool,
      project: execution.project,
      result: execution.result,
    };
  } catch (error) {
    return {
      ok: false,
      tool,
      error: {
        code: 'invalid_tool_call',
        message:
          error instanceof Error ? error.message : 'Animation tool failed.',
      },
    };
  }
}
