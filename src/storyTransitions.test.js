import assert from 'node:assert/strict';
import test from 'node:test';
import { createProject } from './project.js';
import {
  createStory,
  createStoryScene,
} from './story.js';
import {
  createStoryTimeline,
  resolveStoryTimelinePosition,
  validateStoryTransitionPlan,
} from './storyTransitions.js';

function createTestStory() {
  return createStory('Three scenes', [
    createStoryScene('scene-a', 'Opening', createProject([], 'Opening', 2)),
    createStoryScene('scene-b', 'Middle', createProject([], 'Middle', 1),),
    createStoryScene('scene-c', 'Ending', createProject([], 'Ending', 3)),
  ]);
}

test('story timeline maps independent scenes and inserted transitions in order', () => {
  const story = createTestStory();
  story.scenes[0].transitionToNext = {
    type: 'fade',
    durationFrames: 30,
    color: '#123456',
  };
  story.scenes[1].transitionToNext = {
    type: 'cross-dissolve',
    durationFrames: 15,
  };
  const normalizedStory = createStory(story.name, story.scenes);
  const originalProjects = structuredClone(normalizedStory.scenes.map(({ project }) => project));
  const timeline = createStoryTimeline(normalizedStory);

  assert.equal(timeline.totalFrames, 225);
  assert.deepEqual(
    resolveStoryTimelinePosition(timeline, 59),
    { kind: 'scene', sceneId: 'scene-a', localFrame: 59, globalFrame: 59 },
  );
  assert.deepEqual(
    resolveStoryTimelinePosition(timeline, 60),
    {
      kind: 'transition',
      fromSceneId: 'scene-a',
      toSceneId: 'scene-b',
      transition: { type: 'fade', durationFrames: 30, color: '#123456' },
      transitionFrame: 0,
      progress: 0,
      globalFrame: 60,
    },
  );
  assert.equal(resolveStoryTimelinePosition(timeline, 75).progress, 0.5);
  assert.deepEqual(
    resolveStoryTimelinePosition(timeline, 90),
    { kind: 'scene', sceneId: 'scene-b', localFrame: 0, globalFrame: 90 },
  );
  assert.equal(resolveStoryTimelinePosition(timeline, 135).kind, 'scene');
  assert.equal(resolveStoryTimelinePosition(timeline, 225).localFrame, 90);
  assert.deepEqual(
    normalizedStory.scenes.map(({ project }) => project),
    originalProjects,
  );
});

test('cut boundaries add no time and exact boundary scrubbing selects the next scene', () => {
  const story = createTestStory();
  const timeline = createStoryTimeline(story);

  assert.equal(timeline.totalFrames, 180);
  assert.deepEqual(
    resolveStoryTimelinePosition(timeline, 60),
    { kind: 'scene', sceneId: 'scene-b', localFrame: 0, globalFrame: 60 },
  );
});

test('transition normalization rejects unsupported types, durations, colors, and fields', () => {
  const story = createTestStory();
  const invalidCases = [
    [{ type: 'wipe' }, /Unsupported scene transition type/],
    [{ type: 'cut', durationFrames: 1 }, /Cut transitions must have a duration/],
    [{ type: 'fade', durationFrames: 0 }, /Transition duration must be/],
    [{ type: 'fade', durationFrames: 30, color: 'black' }, /six-digit hexadecimal/],
    [{ type: 'cross-dissolve', durationFrames: 30, color: '#000000' }, /do not have a fade color/],
    [{ type: 'fade', durationFrames: 30, extra: true }, /unsupported fields/],
  ];

  for (const [transition, error] of invalidCases) {
    const opening = createStoryScene(
      'scene-a',
      'Opening',
      createProject([], 'Opening'),
    );
    assert.throws(
      () => createStory('Invalid transition', [
        { ...opening, transitionToNext: transition },
      ]),
      error,
    );
  }
});

test('AI transition plans are restricted to unique adjacent scene boundaries', () => {
  const story = createTestStory();
  const scenes = story.scenes.map((scene, index) => ({
    id: scene.id,
    nextSceneId: story.scenes[index + 1]?.id ?? null,
  }));
  const validPlan = {
    summary: 'Fade into the middle scene.',
    unsupportedCapabilities: [],
    operations: [{
      tool: 'set_scene_transition',
      args: {
        fromSceneId: 'scene-a',
        toSceneId: 'scene-b',
        transition: { type: 'fade', durationFrames: 30, color: '#123456' },
      },
    }],
  };

  assert.equal(
    validateStoryTransitionPlan(validPlan, { scenes }).operations[0].args.transition.color,
    '#123456',
  );
  assert.throws(
    () => validateStoryTransitionPlan({
      ...validPlan,
      operations: [{
        ...validPlan.operations[0],
        args: {
          ...validPlan.operations[0].args,
          toSceneId: 'scene-c',
        },
      }],
    }, { scenes }),
    /next scene in storyboard order/,
  );
  assert.throws(
    () => validateStoryTransitionPlan({
      ...validPlan,
      operations: Array(51).fill(validPlan.operations[0]),
    }, { scenes }),
    /1 to 50 operations/,
  );
  assert.throws(
    () => validateStoryTransitionPlan({
      ...validPlan,
      operations: [{
        tool: 'set_scene_transition',
        args: {
          fromSceneId: 'scene-a',
          toSceneId: 'scene-b',
          transition: { type: 'fade', durationFrames: 0, color: 'black' },
        },
      }],
    }, { scenes }),
    /Transition duration must be/,
  );
});
