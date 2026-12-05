// Selects a dependency-complete subset of animation schemas for the planner prompt.
// The complete registry remains available to the executor and is used as the safe fallback.
import { ANIMATION_TOOL_SCHEMAS } from '../src/animationTools.js';
import { STORY_TRANSITION_TOOL_SCHEMAS } from '../src/storyTransitions.js';

const CORE_TOOLS = new Set([
  'validate_project',
  'analyze_scene_quality',
  'set_scene_duration',
  'preview_animation',
]);

const GROUPS = {
  composition: [
    'add_object',
    'create_assembly',
    'create_template',
    'duplicate_object',
    'delete_object',
    'group_objects',
    'ungroup_assembly',
    'reorder_layer',
    'set_object_property',
    'set_component_property',
    'set_component_parent',
    'define_anchor',
    'inspect_anchors',
    'attach_object',
    'detach_object',
    'validate_relationships',
  ],
  assets: ['add_image_object'],
  characters: [
    'add_character',
    'apply_character_action',
    'apply_character_sequence',
    'apply_character_pose',
    'apply_character_expression',
    'apply_character_emotion_sequence',
    'apply_character_gesture',
    'apply_character_gesture_sequence',
    'apply_character_interaction',
    'coordinate_character_beats',
    'transition_motion',
    'set_character_transform',
  ],
  pathMotion: ['follow_path', 'walk_path', 'coordinate_rider', 'dismount_rider'],
  keyframes: ['set_keyframe'],
  camera: ['set_camera', 'set_camera_keyframe'],
};

const DEPENDENCIES = {
  create_template: ['composition'],
  create_assembly: ['composition'],
  add_image_object: ['assets'],
  apply_character_action: ['characters'],
  apply_character_sequence: ['characters'],
  apply_character_pose: ['characters'],
  apply_character_expression: ['characters'],
  apply_character_emotion_sequence: ['characters'],
  apply_character_gesture: ['characters'],
  apply_character_gesture_sequence: ['characters'],
  apply_character_interaction: ['characters'],
  coordinate_character_beats: ['characters'],
  transition_motion: ['characters'],
  set_character_transform: ['characters'],
  follow_path: ['pathMotion', 'composition'],
  walk_path: ['pathMotion', 'characters', 'composition'],
  coordinate_rider: ['pathMotion', 'characters', 'composition'],
  dismount_rider: ['pathMotion', 'characters', 'composition'],
  attach_object: ['composition'],
  detach_object: ['composition'],
  set_component_property: ['composition'],
  set_component_parent: ['composition'],
  set_keyframe: ['keyframes'],
  set_camera: ['camera'],
  set_camera_keyframe: ['camera'],
};

const DOMAIN_PATTERNS = {
  assets: /\b(asset|artwork|image|png|webp|svg|imported|illustration)\b/i,
  characters: /\b(character|person|people|man|woman|boy|girl|face|emotion|expression|gesture|pose|wave|hug|handshake|hand-hold|hand holding|act|acting)\b/i,
  pathMotion: /\b(walk|walking|run|running|ride|riding|bicycle|bike|vehicle|rider|dismount|path|travel|pedal|wheel|move along)\b/i,
  composition: /\b(create|add|build|make|scene|park|stadium|room|background|foreground|tree|cloud|bench|prop|object|place|put|attach|layer|group|delete|remove)\b/i,
  keyframes: /\b(keyframe|keyframes|timeline|frame|animate|animation|motion|transition|duration)\b/i,
  camera: /\b(camera|framing|pan|panning|zoom|zooming|reframe|reframing)\b/i,
};

function allToolNames() {
  return Object.keys(ANIMATION_TOOL_SCHEMAS);
}

function addGroup(selected, groupName) {
  for (const tool of GROUPS[groupName] ?? []) selected.add(tool);
}

function closeDependencies(selected) {
  let changed = true;
  while (changed) {
    changed = false;
    for (const tool of [...selected]) {
      for (const group of DEPENDENCIES[tool] ?? []) {
        const before = selected.size;
        addGroup(selected, group);
        changed ||= selected.size !== before;
      }
    }
  }
  return selected;
}

function matchingToolNames(text) {
  const matches = new Set();
  for (const tool of allToolNames()) {
    if (new RegExp(`\\b${tool}\\b`, 'i').test(text)) matches.add(tool);
  }
  return matches;
}

export function selectAnimationToolNames(prompt, mode = 'scene', additionalContext = '') {
  if (mode === 'story_transition') {
    return new Set(Object.keys(STORY_TRANSITION_TOOL_SCHEMAS));
  }
  if (mode === 'story_generation') {
    return new Set(allToolNames());
  }
  if (mode === 'repair') {
    return new Set([
      'analyze_scene_quality',
      'set_object_property',
      'set_character_transform',
      'set_component_property',
      'reorder_layer',
      'validate_project',
    ]);
  }

  const text = `${prompt ?? ''}\n${additionalContext ?? ''}`;
  const selected = matchingToolNames(text);
  const matchedDomains = Object.entries(DOMAIN_PATTERNS)
    .filter(([, pattern]) => pattern.test(text))
    .map(([domain]) => domain);

  // A direct tool mention is already a reliable classification signal.
  // Otherwise, unknown or very generic requests use every schema safely.
  if (selected.size === 0 && matchedDomains.length === 0) {
    return new Set(allToolNames());
  }
  for (const domain of matchedDomains) addGroup(selected, domain);
  for (const tool of [...selected]) {
    for (const group of DEPENDENCIES[tool] ?? []) addGroup(selected, group);
  }
  closeDependencies(selected);
  for (const tool of CORE_TOOLS) selected.add(tool);
  return selected;
}

export function selectAnimationToolSchemas(prompt, mode = 'scene', additionalContext = '') {
  if (mode === 'story_transition') {
    return STORY_TRANSITION_TOOL_SCHEMAS;
  }
  const selectedNames = selectAnimationToolNames(prompt, mode, additionalContext);
  return Object.fromEntries(
    allToolNames()
      .filter((tool) => selectedNames.has(tool))
      .map((tool) => [tool, ANIMATION_TOOL_SCHEMAS[tool]]),
  );
}

