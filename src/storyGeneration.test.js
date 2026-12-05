import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeStoryGenerationOutline } from './storyGeneration.js';

function animationPlan(id) {
  return {
    summary: `Create ${id}.`,
    unsupportedCapabilities: [],
    operations: [
      {
        tool: 'add_character',
        args: {
          id: 'traveler',
          x: 300,
          y: 400,
          name: 'Traveler',
        },
      },
      {
        tool: 'add_object',
        args: {
          id,
          type: 'circle',
          x: 200,
          y: 200,
          radius: 24,
          fill: '#336699',
        },
      },
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      { tool: 'validate_project', args: {} },
    ],
  };
}

function outline(overrides = {}) {
  return {
    type: 'animator-story-outline',
    title: 'The Glass Orchard',
    summary: 'A traveler discovers a changing orchard.',
    unsupportedCapabilities: [],
    clarifications: [],
    entities: [
      {
        id: 'traveler',
        kind: 'character',
        name: 'Traveler',
        description: 'A traveler wearing a blue coat.',
      },
    ],
    scenes: [
      {
        name: 'Arrival',
        summary: 'The traveler enters an unfamiliar orchard.',
        durationSeconds: 8,
        transitionToNext: { type: 'fade', durationFrames: 15 },
        appearances: [{ entityId: 'traveler' }],
        animationPlan: animationPlan('traveler-prop'),
      },
      {
        name: 'Discovery',
        summary: 'The traveler finds a glowing fruit.',
        durationSeconds: 9,
        transitionToNext: { type: 'cut' },
        appearances: [{ entityId: 'traveler' }],
        animationPlan: animationPlan('glowing-fruit'),
      },
    ],
    ...overrides,
  };
}

test('story outline assigns stable scene IDs and ordered continuity states', () => {
  const normalized = normalizeStoryGenerationOutline(outline());

  assert.deepEqual(
    normalized.scenes.map((scene) => scene.id),
    ['story-scene-1', 'story-scene-2'],
  );
  assert.deepEqual(
    normalized.entities[0].sceneStates.map((state) => state.sceneId),
    ['story-scene-1', 'story-scene-2'],
  );
});

test('story outline reports only safe names and paths for unsupported fields', () => {
  const unexpectedRootField = outline();
  unexpectedRootField.extraMetadata = { privateValue: 'must not appear in diagnostics' };
  assert.throws(
    () => normalizeStoryGenerationOutline(unexpectedRootField),
    (error) => {
      assert.match(error.message, /\$\.extraMetadata/);
      assert.deepEqual(error.rejectedFieldPaths, ['$.extraMetadata']);
      assert.doesNotMatch(error.message, /privateValue|must not appear/);
      return true;
    },
  );

  const unexpectedNestedField = outline();
  unexpectedNestedField.scenes[0].appearances[0].unexpectedState = 'private value';
  assert.throws(
    () => normalizeStoryGenerationOutline(unexpectedNestedField),
    (error) => {
      assert.match(
        error.message,
        /\$\.scenes\[0\]\.appearances\[0\]\.unexpectedState/,
      );
      assert.doesNotMatch(error.message, /private value/);
      return true;
    },
  );

  const unexpectedEmptyField = outline();
  unexpectedEmptyField[''] = 'not logged';
  assert.throws(
    () => normalizeStoryGenerationOutline(unexpectedEmptyField),
    (error) => {
      assert.match(error.message, /\$\[""\]/);
      assert.doesNotMatch(error.message, /not logged/);
      return true;
    },
  );
});

test('story outline defaults omitted optional fields without weakening required fields', () => {
  const input = outline();
  delete input.unsupportedCapabilities;
  delete input.clarifications;
  for (const scene of input.scenes) {
    delete scene.transitionToNext;
    delete scene.animationPlan.unsupportedCapabilities;
    for (const appearance of scene.appearances) {
      delete appearance.ownerId;
      delete appearance.attachment;
      delete appearance.changeNote;
    }
  }

  const normalized = normalizeStoryGenerationOutline(input);
  assert.deepEqual(normalized.unsupportedCapabilities, []);
  assert.deepEqual(normalized.clarifications, []);
  assert.ok(
    normalized.scenes.every(
      (scene) => scene.transitionToNext.type === 'cut',
    ),
  );
  assert.ok(
    normalized.scenes.every(
      (scene) => scene.animationPlan.unsupportedCapabilities.length === 0,
    ),
  );
  assert.ok(
    normalized.entities[0].sceneStates.every(
      (state) => state.ownerId === null && state.attachment === null && !state.changeNote,
    ),
  );

  const missingRequiredTitle = outline();
  delete missingRequiredTitle.title;
  assert.throws(
    () => normalizeStoryGenerationOutline(missingRequiredTitle),
    /Story title must contain/i,
  );
});

test('story outline rejects malformed nested attachments and operation fields with JSON paths', () => {
  const invalidAttachment = outline();
  invalidAttachment.scenes[0].appearances[0].attachment = {
    parentId: 'tree',
    anchorId: 'branch',
    extra: true,
  };
  assert.throws(
    () => normalizeStoryGenerationOutline(invalidAttachment),
    /\$\.scenes\[0\]\.appearances\[0\]\.attachment\.extra/,
  );

  const invalidOperation = outline();
  invalidOperation.scenes[0].animationPlan.operations[0].commentary = 'not a tool argument';
  assert.throws(
    () => normalizeStoryGenerationOutline(invalidOperation),
    /\$\.scenes\[0\]\.animationPlan\.operations\[0\]\.commentary/,
  );
});

test('story outline normalizes an explicit zero-duration cut transition', () => {
  const input = outline();
  input.scenes[0].transitionToNext = {
    type: 'cut',
    durationFrames: 0,
  };

  const normalized = normalizeStoryGenerationOutline(input);
  assert.deepEqual(normalized.scenes[0].transitionToNext, { type: 'cut' });
});

test('story outline rejects malformed plans, missing recurring appearances, and invalid transitions', () => {
  const missingEntity = outline();
  missingEntity.scenes[0].appearances = [];
  missingEntity.scenes[1].appearances = [];

  assert.throws(
    () => normalizeStoryGenerationOutline(missingEntity),
    /does not appear in any scene/i,
  );

  const invalidTransition = outline();
  invalidTransition.scenes[0].transitionToNext = {
    type: 'fade',
    durationFrames: 0,
  };
  assert.throws(
    () => normalizeStoryGenerationOutline(invalidTransition),
    /transition duration/i,
  );

  const incompletePlan = outline();
  incompletePlan.scenes[0].animationPlan.operations.pop();
  assert.throws(
    () => normalizeStoryGenerationOutline(incompletePlan),
    /must finish with analyze_scene_quality/i,
  );
});

test('story outline requires each declared appearance to create the exact stable entity ID', () => {
  const input = outline();
  input.scenes[0].animationPlan.operations =
    input.scenes[0].animationPlan.operations.filter(
      (operation) => operation.tool !== 'add_character',
    );

  assert.throws(
    () => normalizeStoryGenerationOutline(input),
    /declares "Traveler" \(traveler\) as present.*does not create that exact stable entity ID/i,
  );
});
