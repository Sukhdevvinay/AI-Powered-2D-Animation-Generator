import { MAX_DURATION_SECONDS } from './project.js';

export const STORY_TRANSITION_FRAME_RATE = 30;
export const MAX_STORY_TRANSITION_FRAMES =
  MAX_DURATION_SECONDS * STORY_TRANSITION_FRAME_RATE;

const SCENE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/;
const TRANSITION_TYPES = ['cut', 'fade', 'cross-dissolve'];

export const STORY_TRANSITION_TOOL_SCHEMAS = {
  set_scene_transition: {
    type: 'object',
    additionalProperties: false,
    required: ['fromSceneId', 'toSceneId', 'transition'],
    properties: {
      fromSceneId: {
        type: 'string',
        pattern: SCENE_ID_PATTERN.source,
      },
      toSceneId: {
        type: 'string',
        pattern: SCENE_ID_PATTERN.source,
      },
      transition: {
        type: 'object',
        additionalProperties: false,
        required: ['type'],
        properties: {
          type: { type: 'string', enum: TRANSITION_TYPES },
          durationFrames: {
            type: 'integer',
            minimum: 0,
            maximum: MAX_STORY_TRANSITION_FRAMES,
          },
          color: {
            type: 'string',
            pattern: COLOR_PATTERN.source,
          },
        },
      },
    },
  },
};

export function normalizeSceneTransition(input = { type: 'cut' }) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('A scene transition must be an object.');
  }
  if (Object.keys(input).some((key) => !['type', 'durationFrames', 'color'].includes(key))) {
    throw new Error('A scene transition contains unsupported fields.');
  }
  if (!TRANSITION_TYPES.includes(input.type)) {
    throw new Error(`Unsupported scene transition type "${input.type}".`);
  }

  if (input.type === 'cut') {
    if (input.durationFrames !== undefined && input.durationFrames !== 0) {
      throw new Error('Cut transitions must have a duration of zero frames.');
    }
    if (input.color !== undefined) {
      throw new Error('Cut transitions do not have a fade color.');
    }
    return { type: 'cut' };
  }

  if (
    !Number.isInteger(input.durationFrames) ||
    input.durationFrames < 1 ||
    input.durationFrames > MAX_STORY_TRANSITION_FRAMES
  ) {
    throw new Error(
      `Transition duration must be 1 to ${MAX_STORY_TRANSITION_FRAMES} frames.`,
    );
  }

  if (input.type === 'fade') {
    const color = input.color ?? '#000000';
    if (typeof color !== 'string' || !COLOR_PATTERN.test(color)) {
      throw new Error('Fade color must be a six-digit hexadecimal color.');
    }
    return { type: 'fade', durationFrames: input.durationFrames, color };
  }

  if (input.color !== undefined) {
    throw new Error('Cross-dissolve transitions do not have a fade color.');
  }
  return { type: 'cross-dissolve', durationFrames: input.durationFrames };
}

export function createStoryTransitionContext(story) {
  return {
    scenes: story.scenes.map((scene, index) => ({
      id: scene.id,
      name: scene.name,
      durationSeconds: scene.project.durationSeconds,
      transitionToNext: normalizeSceneTransition(scene.transitionToNext),
      nextSceneId: story.scenes[index + 1]?.id ?? null,
    })),
  };
}

export function normalizeStoryTransitionContext(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Transition planning requires a storyboard context.');
  }
  if (
    !Array.isArray(input.scenes) ||
    input.scenes.length < 2 ||
    input.scenes.length > 100
  ) {
    throw new Error('Transition planning requires 2 to 100 storyboard scenes.');
  }

  const sceneIds = new Set();
  const scenes = input.scenes.map((scene, index) => {
    if (!scene || typeof scene !== 'object' || Array.isArray(scene)) {
      throw new Error(`Storyboard context scene ${index + 1} must be an object.`);
    }
    if (typeof scene.id !== 'string' || !SCENE_ID_PATTERN.test(scene.id)) {
      throw new Error(`Storyboard context scene ${index + 1} has an invalid ID.`);
    }
    if (sceneIds.has(scene.id)) {
      throw new Error(`Storyboard context contains duplicate scene ID "${scene.id}".`);
    }
    sceneIds.add(scene.id);
    if (
      typeof scene.name !== 'string' ||
      !scene.name.trim() ||
      scene.name.length > 100
    ) {
      throw new Error(`Storyboard context scene ${index + 1} has an invalid name.`);
    }
    if (
      typeof scene.durationSeconds !== 'number' ||
      !Number.isFinite(scene.durationSeconds) ||
      scene.durationSeconds < 1 ||
      scene.durationSeconds > MAX_DURATION_SECONDS
    ) {
      throw new Error(`Storyboard context scene ${index + 1} has an invalid duration.`);
    }
    return {
      id: scene.id,
      name: scene.name.trim(),
      durationSeconds: scene.durationSeconds,
      transitionToNext: normalizeSceneTransition(scene.transitionToNext),
      nextSceneId: null,
    };
  });

  scenes.forEach((scene, index) => {
    scene.nextSceneId = scenes[index + 1]?.id ?? null;
    if (
      input.scenes[index].nextSceneId !== undefined &&
      input.scenes[index].nextSceneId !== scene.nextSceneId
    ) {
      throw new Error(`Storyboard context scene "${scene.id}" has an invalid next scene.`);
    }
  });
  return { scenes };
}

export function validateStoryTransitionPlan(plan, storyContext) {
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    throw new Error('The generated transition plan must be an object.');
  }
  if (
    Object.keys(plan).some(
      (key) => !['summary', 'unsupportedCapabilities', 'operations'].includes(key),
    )
  ) {
    throw new Error('The generated transition plan contains unsupported fields.');
  }
  if (typeof plan.summary !== 'string' || !plan.summary.trim()) {
    throw new Error('The generated transition plan is missing a summary.');
  }
  if (
    !Array.isArray(plan.unsupportedCapabilities) ||
    plan.unsupportedCapabilities.some(
      (capability) => typeof capability !== 'string' || !capability.trim(),
    )
  ) {
    throw new Error('The generated transition plan has invalid unsupported capabilities.');
  }
  if (
    !Array.isArray(plan.operations) ||
    plan.operations.length === 0 ||
    plan.operations.length > 50
  ) {
    throw new Error('A transition plan must contain 1 to 50 operations.');
  }
  if (!storyContext || !Array.isArray(storyContext.scenes)) {
    throw new Error('Transition planning requires a valid storyboard context.');
  }

  const sceneIds = new Set(storyContext.scenes.map((scene) => scene.id));
  const updatedBoundaries = new Set();
  const operations = plan.operations.map((operation, index) => {
    if (
      !operation ||
      typeof operation !== 'object' ||
      Array.isArray(operation) ||
      Object.keys(operation).some((key) => key !== 'tool' && key !== 'args') ||
      operation.tool !== 'set_scene_transition'
    ) {
      throw new Error(`Transition operation ${index + 1} must use set_scene_transition.`);
    }
    const args = operation.args;
    if (!args || typeof args !== 'object' || Array.isArray(args)) {
      throw new Error(`Transition operation ${index + 1} arguments must be an object.`);
    }
    if (
      !Object.hasOwn(args, 'fromSceneId') ||
      !Object.hasOwn(args, 'toSceneId') ||
      !Object.hasOwn(args, 'transition')
    ) {
      throw new Error(
        `Transition operation ${index + 1} requires fromSceneId, toSceneId, and transition.`,
      );
    }
    if (
      Object.keys(args).some(
        (key) => !['fromSceneId', 'toSceneId', 'transition'].includes(key),
      ) ||
      !SCENE_ID_PATTERN.test(args.fromSceneId ?? '') ||
      !SCENE_ID_PATTERN.test(args.toSceneId ?? '') ||
      !sceneIds.has(args.fromSceneId) ||
      !sceneIds.has(args.toSceneId)
    ) {
      throw new Error(`Transition operation ${index + 1} references an invalid scene.`);
    }

    const fromIndex = storyContext.scenes.findIndex(
      (scene) => scene.id === args.fromSceneId,
    );
    if (storyContext.scenes[fromIndex + 1]?.id !== args.toSceneId) {
      throw new Error(
        `Transition operation ${index + 1} must target the next scene in storyboard order.`,
      );
    }
    const boundary = `${args.fromSceneId}\u0000${args.toSceneId}`;
    if (updatedBoundaries.has(boundary)) {
      throw new Error('A transition plan cannot update the same scene boundary twice.');
    }
    updatedBoundaries.add(boundary);

    return {
      tool: 'set_scene_transition',
      args: {
        fromSceneId: args.fromSceneId,
        toSceneId: args.toSceneId,
        transition: normalizeSceneTransition(args.transition),
      },
    };
  });

  return { ...plan, operations };
}

export function createStoryTimeline(story) {
  const segments = [];
  let cursorFrame = 0;

  story.scenes.forEach((scene, index) => {
    const durationFrames = Math.round(
      scene.project.durationSeconds * STORY_TRANSITION_FRAME_RATE,
    );
    segments.push({
      kind: 'scene',
      sceneId: scene.id,
      startFrame: cursorFrame,
      endFrame: cursorFrame + durationFrames,
      durationFrames,
    });
    cursorFrame += durationFrames;

    const nextScene = story.scenes[index + 1];
    if (!nextScene) return;

    const transition = normalizeSceneTransition(scene.transitionToNext);
    if (transition.type === 'cut') return;

    segments.push({
      kind: 'transition',
      fromSceneId: scene.id,
      toSceneId: nextScene.id,
      transition,
      startFrame: cursorFrame,
      endFrame: cursorFrame + transition.durationFrames,
      durationFrames: transition.durationFrames,
    });
    cursorFrame += transition.durationFrames;
  });

  return { segments, totalFrames: cursorFrame };
}

export function resolveStoryTimelinePosition(timeline, frame) {
  const boundedFrame = Math.max(
    0,
    Math.min(Math.round(frame), timeline.totalFrames),
  );
  const segment =
    timeline.segments.find(
      (item) => boundedFrame >= item.startFrame && boundedFrame < item.endFrame,
    ) ?? timeline.segments[timeline.segments.length - 1];

  if (!segment) return null;
  if (segment.kind === 'scene') {
    return {
      kind: 'scene',
      sceneId: segment.sceneId,
      localFrame: Math.min(
        segment.durationFrames,
        Math.max(0, boundedFrame - segment.startFrame),
      ),
      globalFrame: boundedFrame,
    };
  }

  const transitionFrame = Math.min(
    segment.durationFrames - 1,
    Math.max(0, boundedFrame - segment.startFrame),
  );
  return {
    kind: 'transition',
    fromSceneId: segment.fromSceneId,
    toSceneId: segment.toSceneId,
    transition: segment.transition,
    transitionFrame,
    progress: transitionFrame / segment.durationFrames,
    globalFrame: boundedFrame,
  };
}
