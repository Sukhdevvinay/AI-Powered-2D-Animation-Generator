import assert from 'node:assert/strict';
import test from 'node:test';

import {
  buildFocusedRetryContext,
  buildFullProjectContext,
  buildProjectContext,
  collectFocusedRetryObjectIds,
  compactValidationError,
  createSystemPrompt,
} from './aiPlanner.js';
import { createCharacter } from '../src/character.js';
import { createProject } from '../src/project.js';
import { createObjectFromTemplate } from '../src/objectTemplates.js';

test('compact AI project context is smaller without losing editable structure', () => {
  const character = createCharacter('rider', 420, 420, 'Rider');
  character.parts[0].keyframes = {
    rotation: [
      { frame: 0, value: 0 },
      { frame: 120, value: 15, easing: 'ease-in-out' },
    ],
  };
  character.attachment = {
    parentId: 'bicycle',
    anchorId: 'seat',
    offsetX: 0,
    offsetY: 4,
    rotationOffset: 0,
  };
  const bicycle = createObjectFromTemplate('bicycle', 'bicycle', 620, 500);
  bicycle.components[0].keyframes = {
    rotation: [{ frame: 0, value: 0 }, { frame: 120, value: 360 }],
  };
  const project = createProject([bicycle, character], 'Compact context test', 10, [
    {
      id: 'asset-cloud',
      name: 'cloud.svg',
      mimeType: 'image/svg+xml',
      dataUrl: 'data:image/svg+xml;base64,SECRET_BYTES_MUST_NOT_BE_SENT',
      kind: 'vector',
      category: 'environment',
      tags: ['cloud', 'sky'],
      origin: { x: 0.5, y: 0.5 },
      editableParts: ['puff-left', 'puff-right'],
      width: 120,
      height: 60,
    },
  ]);

  const full = buildFullProjectContext(project, 'Place the cloud artwork near the rider.');
  const compact = buildProjectContext(project, 'Place the cloud artwork near the rider.');

  assert.ok(JSON.stringify(compact).length < JSON.stringify(full).length);
  assert.equal(compact.objects[0].components[0].keyframes.rotation[1].value, 360);
  assert.equal(compact.objects[1].parts[0].keyframes.rotation[1].value, 15);
  assert.deepEqual(compact.objects[1].attachment, character.attachment);
  assert.equal(compact.assetSearch.importedArtwork[0].id, 'asset-cloud');
  assert.equal(compact.assetSearch.importedArtwork[0].dataUrl, undefined);
  assert.equal(compact.assets, undefined);
  assert.equal(project.assets[0].dataUrl.includes('SECRET_BYTES'), true);
});

test('template search results are references while the system registry retains metadata', () => {
  const project = createProject([]);
  const prompt = 'Create a park with flowers and a curved walking path.';
  const compact = buildProjectContext(project, prompt);
  const matches = compact.assetSearch.registeredTemplates;

  assert.ok(matches.some(({ id }) => id === 'flower-cluster'));
  assert.ok(matches.some(({ id }) => id === 'park-path-curve'));
  assert.ok(matches.every((match) => Object.keys(match).sort().join(',') === 'id,matchScore'));

  const systemPrompt = createSystemPrompt();
  assert.match(systemPrompt, /"id":"flower-cluster"/);
  assert.match(systemPrompt, /"editablePartIds"/);
  assert.match(systemPrompt, /"id":"park-path-curve"/);
});

test('focused retry context keeps named objects and attachment parents only', () => {
  const parent = createObjectFromTemplate('bicycle', 'bike', 620, 500);
  const rider = createCharacter('rider', 620, 420, 'Rider');
  rider.attachment = {
    parentId: 'bike',
    anchorId: 'seat',
    offsetX: 0,
    offsetY: 0,
    rotationOffset: 0,
  };
  const unrelated = createObjectFromTemplate('tree', 'tree', 120, 300);
  const project = createProject([parent, rider, unrelated]);
  const focused = buildFocusedRetryContext(
    project,
    'Repair the bicycle scene.',
    'Object "rider" is disconnected from its parent "bike".',
  );

  assert.deepEqual(
    focused.objects.map(({ id }) => id),
    ['bike', 'rider'],
  );
  assert.equal(focused.contextScope.includes('focused validation retry'), true);
});

test('focused retry context follows attachment children and preserves an accumulated relationship set', () => {
  const bicycle = createObjectFromTemplate('bicycle', 'bike', 620, 500);
  const rider = createCharacter('rider', 620, 420, 'Rider');
  rider.attachment = {
    parentId: 'bike',
    anchorId: 'seat',
    offsetX: 0,
    offsetY: 0,
    rotationOffset: 0,
  };
  const unrelated = createObjectFromTemplate('tree', 'tree', 120, 300);
  const project = createProject([bicycle, rider, unrelated]);

  const idsFromParent = collectFocusedRetryObjectIds(
    project,
    'The bicycle "bike" is missing its attached rider.',
  );
  assert.deepEqual([...idsFromParent].sort(), ['bike', 'rider']);

  const previousIds = collectFocusedRetryObjectIds(
    project,
    'Object "rider" is disconnected.',
  );
  const cumulativeIds = collectFocusedRetryObjectIds(
    project,
    'The rider is clear, but the park path is blocked.',
    previousIds,
  );
  assert.equal(cumulativeIds.has('rider'), true);
  assert.equal(cumulativeIds.has('bike'), true);

  const expanded = buildFocusedRetryContext(
    project,
    'Repair the bicycle scene.',
    'The previous correction was insufficient.',
    { expandProjectContext: true },
  );
  assert.equal(expanded.objects.length, 3);
  assert.equal(expanded.contextScope.includes('expanded validation retry'), true);
});

test('validation retry feedback is compact and strips provider metadata', () => {
  const compact = compactValidationError(
    'Object "rider" is outside stage. '.repeat(100) +
      ' [provider=openrouter, model=openai/gpt-4o-mini, attempt=2]',
    240,
  );
  assert.ok(compact.length <= 240);
  assert.doesNotMatch(compact, /\[provider=/);
  assert.doesNotMatch(compact, /model=/);
});

test('compact AI context omits empty keyframe and default transform fields', () => {
  const project = createProject([
    {
      id: 'rect',
      type: 'rectangle',
      name: 'rect',
      x: 0,
      y: 0,
      width: 180,
      height: 100,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      fill: '#3f9b62',
    },
  ]);
  const compact = buildProjectContext(project, 'Move the rectangle.');
  const object = compact.objects[0];
  assert.equal(object.width, undefined);
  assert.equal(object.height, undefined);
  assert.equal(object.rotation, undefined);
  assert.equal(object.scaleX, undefined);
  assert.equal(object.keyframes, undefined);
  assert.equal(object.x, 0);
  assert.equal(object.y, 0);
});
