import assert from 'node:assert/strict';
import test from 'node:test';

import { ANIMATION_TOOL_SCHEMAS } from '../src/animationTools.js';
import { selectAnimationToolNames, selectAnimationToolSchemas } from './toolSelection.js';

test('tool selection keeps park composition dependencies and removes unrelated motion tools', () => {
  const selected = selectAnimationToolNames('Create a park with trees, clouds, and a bench.');
  assert.ok(selected.has('create_template'));
  assert.ok(selected.has('add_object'));
  assert.ok(selected.has('validate_project'));
  assert.equal(selected.has('coordinate_rider'), false);
  assert.equal(selected.has('apply_character_emotion_sequence'), false);
});

test('tool selection closes bicycle riding and dismount dependencies', () => {
  const selected = selectAnimationToolNames('Ride a bicycle, then stop and dismount before walking away.');
  for (const tool of ['create_template', 'add_character', 'coordinate_rider', 'transition_motion', 'dismount_rider', 'walk_path']) {
    assert.ok(selected.has(tool), `missing dependency tool ${tool}`);
  }
});

test('tool selection supports combined interaction and emotion requests', () => {
  const selected = selectAnimationToolNames('Two characters hug, wave, and show surprised facial expressions.');
  for (const tool of ['add_character', 'apply_character_interaction', 'apply_character_gesture', 'apply_character_expression', 'apply_character_emotion_sequence']) {
    assert.ok(selected.has(tool), `missing combined-task tool ${tool}`);
  }
});

test('multi-character story requests include the coordinated beat scheduler and its action tools', () => {
  const selected = selectAnimationToolNames(
    'Coordinate simultaneous actions for three characters, including walking while talking.',
  );
  for (const tool of [
    'coordinate_character_beats',
    'apply_character_action',
    'apply_character_expression',
    'apply_character_interaction',
  ]) {
    assert.ok(selected.has(tool), `missing multi-character tool ${tool}`);
  }
});

test('repair selection is restricted to repair-safe tools', () => {
  const selected = selectAnimationToolNames('Repair the scene-quality warnings.', 'repair');
  assert.deepEqual([...selected].sort(), [
    'analyze_scene_quality',
    'reorder_layer',
    'set_character_transform',
    'set_component_property',
    'set_object_property',
    'validate_project',
  ]);
});

test('ambiguous requests fall back to the full registered schema set', () => {
  const selected = selectAnimationToolSchemas('Do something interesting.');
  assert.deepEqual(Object.keys(selected).sort(), Object.keys(ANIMATION_TOOL_SCHEMAS).sort());
});

test('camera prompts include independent camera operations and repair excludes them', () => {
  const cameraTools = selectAnimationToolNames(
    'Pan the camera and zoom in smoothly over two seconds.',
  );
  const repairTools = selectAnimationToolNames(
    'Repair this camera framing issue.',
    'repair',
  );

  assert.ok(cameraTools.has('set_camera'));
  assert.ok(cameraTools.has('set_camera_keyframe'));
  assert.equal(repairTools.has('set_camera'), false);
  assert.equal(repairTools.has('set_camera_keyframe'), false);
});

test('story-transition planning exposes only the story-level transition tool', () => {
  const selected = selectAnimationToolNames(
    'Fade from the opening to the ending.',
    'story_transition',
  );
  const schemas = selectAnimationToolSchemas(
    'Fade from the opening to the ending.',
    'story_transition',
  );

  assert.deepEqual([...selected], ['set_scene_transition']);
  assert.deepEqual(Object.keys(schemas), ['set_scene_transition']);
  assert.equal(schemas.set_scene_transition.properties.transition.type, 'object');
});

test('story generation keeps the complete generic tool catalog for unfamiliar stories', () => {
  const selected = selectAnimationToolNames(
    'A glass city grows out of a singing ocean, then a clockmaker meets its guardian.',
    'story_generation',
  );
  const schemas = selectAnimationToolSchemas(
    'A glass city grows out of a singing ocean, then a clockmaker meets its guardian.',
    'story_generation',
  );

  assert.deepEqual([...selected].sort(), Object.keys(ANIMATION_TOOL_SCHEMAS).sort());
  assert.deepEqual(Object.keys(schemas).sort(), Object.keys(ANIMATION_TOOL_SCHEMAS).sort());
});
