import { validateAnimationPlanShape } from './aiGeneration.js';
import { MAX_DURATION_SECONDS, parseProject } from './project.js';
import {
  analyzeCharacterTimeline,
  analyzeSceneTimelineQuality,
} from './sceneQuality.js';
import {
  analyzeStoryContinuity,
  createStory,
} from './story.js';
import { normalizeSceneTransition } from './storyTransitions.js';

export const STORY_GENERATION_PROPOSAL_TYPE = 'animator-story-proposal';
export const MAX_GENERATED_STORY_SCENES = 6;
export const MAX_GENERATED_STORY_OPERATIONS = 80;

const APPEARANCE_CREATION_TOOLS = new Set([
  'add_character',
  'add_image_object',
  'add_object',
  'create_assembly',
  'create_template',
  'duplicate_object',
]);

function collectCreatedEntityIds(operation) {
  if (!operation || typeof operation !== 'object') return [];
  const createdIds = [];
  if (operation.tool === 'duplicate_object') {
    if (typeof operation.args?.newId === 'string') {
      createdIds.push(operation.args.newId);
    }
  } else if (APPEARANCE_CREATION_TOOLS.has(operation.tool)) {
    if (typeof operation.args?.id === 'string') {
      createdIds.push(operation.args.id);
    }
  }
  if (operation.tool === 'coordinate_character_beats' && Array.isArray(operation.args?.beats)) {
    for (const beat of operation.args.beats) {
      createdIds.push(...collectCreatedEntityIds({
        tool: beat?.tool,
        args: beat?.args,
      }));
    }
  }
  return createdIds;
}

function collectCharacterAnimationIntentIds(operations, project) {
  const characterIds = new Set(
    (project?.objects ?? [])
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
      for (const key of [
        'characterId',
        'objectId',
      ]) {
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

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const SENSITIVE_FIELD_NAME_PATTERN =
  /(?:api[_-]?key|access[_-]?token|password|secret|credential|email|phone|address|ssn)/i;

function assertRecord(value, label, path) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${label}${path ? ` at ${path}` : ''} must be an object.`);
  }
}

function safeFieldPath(path, key) {
  if (
    key.length > 63 ||
    !/^[A-Za-z0-9_$-]*$/.test(key) ||
    SENSITIVE_FIELD_NAME_PATTERN.test(key)
  ) {
    return `${path}.[redacted-field]`;
  }
  if (!key) return `${path}[""]`;
  if (/^[A-Za-z_$]/.test(key)) return `${path}.${key}`;
  return `${path}[${JSON.stringify(key)}]`;
}

function assertOnlyKeys(value, allowed, label, path = '$') {
  const rejectedFieldPaths = Object.keys(value)
    .filter((key) => !allowed.includes(key))
    .slice(0, 8)
    .map((key) => safeFieldPath(path, key));
  if (rejectedFieldPaths.length) {
    const error = new Error(
      `${label} contains unsupported fields at ${rejectedFieldPaths.join(', ')}.`,
    );
    error.rejectedFieldPaths = rejectedFieldPaths;
    throw error;
  }
}

function requireText(value, label, maximumLength, { allowEmpty = false } = {}) {
  if (
    typeof value !== 'string' ||
    value.trim().length > maximumLength ||
    (!allowEmpty && !value.trim())
  ) {
    throw new Error(
      `${label} must ${allowEmpty ? 'be' : 'contain'} at most ${maximumLength} characters${allowEmpty ? '' : ' and cannot be empty'}.`,
    );
  }
  return value.trim();
}

function normalizeTextList(value, label, maximumItems = 30) {
  if (
    !Array.isArray(value) ||
    value.length > maximumItems ||
    value.some(
      (item) =>
        typeof item !== 'string' ||
        !item.trim() ||
        item.trim().length > 500,
    )
  ) {
    throw new Error(
      `${label} must be an array of at most ${maximumItems} non-empty strings, each no longer than 500 characters.`,
    );
  }
  return value.map((item) => item.trim());
}

function normalizeOptionalTextList(value, label) {
  return normalizeTextList(value === undefined ? [] : value, label);
}

function normalizeAttachment(value, label, path) {
  if (value === undefined || value === null) return null;
  assertRecord(value, label, path);
  assertOnlyKeys(value, ['parentId', 'anchorId'], label, path);
  if (
    typeof value.parentId !== 'string' ||
    !ID_PATTERN.test(value.parentId) ||
    typeof value.anchorId !== 'string' ||
    !ID_PATTERN.test(value.anchorId)
  ) {
    throw new Error(`${label} at ${path} must identify a parent and anchor.`);
  }
  return { parentId: value.parentId, anchorId: value.anchorId };
}

function normalizeAnimationPlan(plan, sceneIndex, path) {
  const label = `Scene ${sceneIndex + 1} animation plan`;
  assertRecord(plan, label, path);
  assertOnlyKeys(
    plan,
    ['summary', 'unsupportedCapabilities', 'operations'],
    label,
    path,
  );
  if (Array.isArray(plan.operations)) {
    for (const [index, operation] of plan.operations.entries()) {
      const operationPath = `${path}.operations[${index}]`;
      const operationLabel = `Scene ${sceneIndex + 1} operation ${index + 1}`;
      assertRecord(operation, operationLabel, operationPath);
      assertOnlyKeys(
        operation,
        ['tool', 'args', 'dependsOn'],
        operationLabel,
        operationPath,
      );
    }
  }
  const normalizedInput =
    plan.unsupportedCapabilities === undefined
      ? { ...plan, unsupportedCapabilities: [] }
      : plan;
  let normalized;
  try {
    normalized = validateAnimationPlanShape(normalizedInput);
  } catch (error) {
    throw new Error(`Scene ${sceneIndex + 1} animation plan: ${error.message}`);
  }

  const operations = normalized.operations;
  if (
    operations.length < 3 ||
    operations.at(-2)?.tool !== 'analyze_scene_quality' ||
    operations.at(-2)?.args.timeline !== true ||
    operations.at(-1)?.tool !== 'validate_project'
  ) {
    throw new Error(
      `Scene ${sceneIndex + 1} plan must finish with analyze_scene_quality using timeline:true, then validate_project.`,
    );
  }
  if (
    !operations.some((operation) =>
      [
        'add_character',
        'add_image_object',
        'add_object',
        'create_assembly',
        'create_template',
      ].includes(operation.tool),
    )
  ) {
    throw new Error(
      `Scene ${sceneIndex + 1} plan must create at least one visual element.`,
    );
  }
  return normalized;
}

export function normalizeStoryGenerationOutline(input) {
  assertRecord(input, 'The generated story outline', '$');
  assertOnlyKeys(
    input,
    ['type', 'title', 'summary', 'unsupportedCapabilities', 'clarifications', 'entities', 'scenes'],
    'The generated story outline',
    '$',
  );
  if (input.type !== 'animator-story-outline') {
    throw new Error('The generated outline has an unsupported type.');
  }
  const title = requireText(input.title, 'Story title', 100);
  const summary = requireText(input.summary, 'Story summary', 2000);
  const unsupportedCapabilities = normalizeOptionalTextList(
    input.unsupportedCapabilities,
    'Unsupported capabilities',
  );
  const clarifications = normalizeOptionalTextList(
    input.clarifications,
    'Clarifications',
  );

  if (
    !Array.isArray(input.entities) ||
    input.entities.length > 100
  ) {
    throw new Error('A story outline must contain at most 100 tracked entities.');
  }
  const entityIds = new Set();
  const entities = input.entities.map((entity, index) => {
    const label = `Entity ${index + 1}`;
    assertRecord(entity, label);
    assertOnlyKeys(
      entity,
      ['id', 'kind', 'name', 'description'],
      label,
      `$.entities[${index}]`,
    );
    if (typeof entity.id !== 'string' || !ID_PATTERN.test(entity.id)) {
      throw new Error(`${label} must have a valid stable ID.`);
    }
    if (entityIds.has(entity.id)) {
      throw new Error(`Stable entity ID "${entity.id}" is used more than once.`);
    }
    entityIds.add(entity.id);
    if (!['character', 'object'].includes(entity.kind)) {
      throw new Error(`${label} kind must be character or object.`);
    }
    return {
      id: entity.id,
      kind: entity.kind,
      name: requireText(entity.name, `${label} name`, 100),
      description: requireText(
        entity.description,
        `${label} description`,
        500,
      ),
      sceneStates: [],
    };
  });

  if (
    !Array.isArray(input.scenes) ||
    input.scenes.length < 2 ||
    input.scenes.length > MAX_GENERATED_STORY_SCENES
  ) {
    throw new Error(
      `A generated story must contain 2 to ${MAX_GENERATED_STORY_SCENES} scenes.`,
    );
  }

  let operationCount = 0;
  const scenes = input.scenes.map((scene, index) => {
    const label = `Scene ${index + 1}`;
    assertRecord(scene, label, `$.scenes[${index}]`);
    assertOnlyKeys(
      scene,
      [
        'name',
        'summary',
        'durationSeconds',
        'transitionToNext',
        'appearances',
        'animationPlan',
      ],
      label,
      `$.scenes[${index}]`,
    );
    if (
      typeof scene.durationSeconds !== 'number' ||
      !Number.isFinite(scene.durationSeconds) ||
      scene.durationSeconds < 1 ||
      scene.durationSeconds > MAX_DURATION_SECONDS
    ) {
      throw new Error(
        `${label} duration must be from 1 to ${MAX_DURATION_SECONDS} seconds.`,
      );
    }
    const transition =
      scene.transitionToNext === undefined
        ? { type: 'cut' }
        : scene.transitionToNext;
    if (
      transition &&
      typeof transition === 'object' &&
      !Array.isArray(transition)
    ) {
      assertOnlyKeys(
        transition,
        ['type', 'durationFrames', 'color'],
        `${label} transition`,
        `$.scenes[${index}].transitionToNext`,
      );
    }
    const transitionToNext = normalizeSceneTransition(transition);
    if (
      index === input.scenes.length - 1 &&
      transitionToNext.type !== 'cut'
    ) {
      throw new Error('The final scene cannot have an outgoing transition.');
    }
    if (!Array.isArray(scene.appearances) || scene.appearances.length > 100) {
      throw new Error(`${label} appearances must be an array of at most 100 entities.`);
    }

    const appearances = [];
    const appearanceIds = new Set();
    for (const [appearanceIndex, appearance] of scene.appearances.entries()) {
      const appearanceLabel = `${label} appearance ${appearanceIndex + 1}`;
      assertRecord(appearance, appearanceLabel);
      assertOnlyKeys(
        appearance,
        ['entityId', 'ownerId', 'attachment', 'changeNote'],
        appearanceLabel,
        `$.scenes[${index}].appearances[${appearanceIndex}]`,
      );
      if (
        typeof appearance.entityId !== 'string' ||
        !entityIds.has(appearance.entityId)
      ) {
        throw new Error(`${appearanceLabel} references an unknown stable entity.`);
      }
      if (appearanceIds.has(appearance.entityId)) {
        throw new Error(`${appearanceLabel} duplicates an entity in this scene.`);
      }
      appearanceIds.add(appearance.entityId);

      if (
        appearance.ownerId !== undefined &&
        appearance.ownerId !== null &&
        (typeof appearance.ownerId !== 'string' ||
          !ID_PATTERN.test(appearance.ownerId))
      ) {
        throw new Error(`${appearanceLabel} has an invalid owner ID.`);
      }
      const attachment = normalizeAttachment(
        appearance.attachment,
        `${appearanceLabel} attachment`,
        `$.scenes[${index}].appearances[${appearanceIndex}].attachment`,
      );
      const state = {
        sceneId: `story-scene-${index + 1}`,
        ownerId: appearance.ownerId ?? null,
        attachment,
        changeNote: requireText(
          appearance.changeNote ?? '',
          `${appearanceLabel} change note`,
          500,
          { allowEmpty: true },
        ),
      };
      const entity = entities.find((candidate) => candidate.id === appearance.entityId);
      entity.sceneStates.push(state);
      appearances.push({ entityId: appearance.entityId });
    }

    const animationPlan = normalizeAnimationPlan(
      scene.animationPlan,
      index,
      `$.scenes[${index}].animationPlan`,
    );
    const createdEntityIds = new Set(
      animationPlan.operations.flatMap(collectCreatedEntityIds),
    );
    for (const appearanceId of appearanceIds) {
      if (!createdEntityIds.has(appearanceId)) {
        const entity = entities.find((candidate) => candidate.id === appearanceId);
        throw new Error(
          `${label} declares "${entity?.name ?? appearanceId}" (${appearanceId}) as present, but its animation plan does not create that exact stable entity ID.`,
        );
      }
    }
    operationCount += animationPlan.operations.length;
    if (operationCount > MAX_GENERATED_STORY_OPERATIONS) {
      throw new Error(
        `A generated story cannot contain more than ${MAX_GENERATED_STORY_OPERATIONS} animation operations.`,
      );
    }

    return {
      id: `story-scene-${index + 1}`,
      name: requireText(scene.name, `${label} name`, 100),
      summary: requireText(scene.summary, `${label} summary`, 2000),
      durationSeconds: scene.durationSeconds,
      transitionToNext,
      appearances,
      animationPlan,
    };
  });

  const unusedEntity = entities.find((entity) => entity.sceneStates.length === 0);
  if (unusedEntity) {
    throw new Error(
      `Tracked entity "${unusedEntity.name}" does not appear in any scene.`,
    );
  }

  return {
    title,
    summary,
    unsupportedCapabilities,
    clarifications,
    entities,
    scenes,
  };
}

export function validateStoryGenerationProposal(input) {
  assertRecord(input, 'The generated story proposal', '$');
  assertOnlyKeys(
    input,
    [
      'type',
      'title',
      'summary',
      'assetIds',
      'unsupportedCapabilities',
      'clarifications',
      'story',
      'scenePlans',
    ],
    'The generated story proposal',
    '$',
  );
  if (input.type !== STORY_GENERATION_PROPOSAL_TYPE) {
    throw new Error('The generated proposal has an unsupported type.');
  }
  const title = requireText(input.title, 'Story title', 100);
  const summary = requireText(input.summary, 'Story summary', 2000);
  if (
    !Array.isArray(input.assetIds) ||
    input.assetIds.length > 100 ||
    input.assetIds.some((id) => typeof id !== 'string' || !ID_PATTERN.test(id)) ||
    new Set(input.assetIds).size !== input.assetIds.length
  ) {
    throw new Error('The proposal has an invalid shared asset-library reference.');
  }
  const unsupportedCapabilities = normalizeOptionalTextList(
    input.unsupportedCapabilities,
    'Unsupported capabilities',
  );
  const clarifications = normalizeOptionalTextList(
    input.clarifications,
    'Clarifications',
  );
  if (
    !Array.isArray(input.scenePlans) ||
    input.scenePlans.length < 2 ||
    input.scenePlans.length > MAX_GENERATED_STORY_SCENES
  ) {
    throw new Error(
      `A story proposal must include 2 to ${MAX_GENERATED_STORY_SCENES} scene plans.`,
    );
  }
  const story = createStory(
    input.story?.name,
    input.story?.scenes,
    input.story?.activeSceneId,
    input.story?.continuity,
  );
  if (story.name !== title) {
    throw new Error('The proposal title must match the storyboard name.');
  }
  if (story.scenes.length !== input.scenePlans.length) {
    throw new Error('The proposal must include one animation plan per scene.');
  }

  let operationCount = 0;
  const scenePlans = input.scenePlans.map((scenePlan, index) => {
    const scene = story.scenes[index];
    const label = `Scene ${index + 1} plan`;
    assertRecord(scenePlan, label, `$.scenePlans[${index}]`);
    assertOnlyKeys(
      scenePlan,
      ['sceneId', 'summary', 'unsupportedCapabilities', 'operations'],
      label,
      `$.scenePlans[${index}]`,
    );
    if (scenePlan.sceneId !== scene.id) {
      throw new Error(`${label} is not in matching storyboard order.`);
    }
    const animationPlan = normalizeAnimationPlan(
      {
        summary: scenePlan.summary,
        unsupportedCapabilities: scenePlan.unsupportedCapabilities,
        operations: scenePlan.operations,
      },
      index,
    );
    operationCount += animationPlan.operations.length;
    if (operationCount > MAX_GENERATED_STORY_OPERATIONS) {
      throw new Error(
        `A generated story cannot contain more than ${MAX_GENERATED_STORY_OPERATIONS} animation operations.`,
      );
    }
    return { sceneId: scene.id, ...animationPlan };
  });

  const continuity = analyzeStoryContinuity(story);
  if (!continuity.valid) {
    throw new Error(
      `The proposal failed cross-scene continuity validation: ${continuity.issues.map((issue) => issue.message).join(' ')}`,
    );
  }

  for (const [index, scene] of story.scenes.entries()) {
    const normalizedProject = parseProject(JSON.stringify(scene.project));
    if (
      normalizedProject.durationSeconds !== scene.project.durationSeconds
    ) {
      throw new Error(`Scene "${scene.name}" has an invalid duration.`);
    }
    const characterIntentIds = collectCharacterAnimationIntentIds(
      scenePlans[index].operations,
      normalizedProject,
    );
    const characterAnimation = analyzeCharacterTimeline(normalizedProject);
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
      throw new Error(
        `Scene "${scene.name}" declares character animation, but these characters have no editable root or rig keyframes: ${missingCharacterAnimation.map((character) => `"${character.name}" (${character.id})`).join(', ')}.`,
      );
    }
    const creationTools = new Set([
      'add_character',
      'add_image_object',
      'add_object',
      'create_assembly',
      'create_template',
    ]);
    const createdIds = new Set(
      scenePlans[index].operations
        .filter((operation) => creationTools.has(operation.tool))
        .map((operation) => operation.args.id),
    );
    const layerConstraints = scenePlans[index].operations.flatMap((operation) =>
      operation.tool === 'analyze_scene_quality'
        ? operation.args.layerConstraints ?? []
        : [],
    );
    const invalidWarnings = analyzeSceneTimelineQuality(normalizedProject, {
      layerConstraints,
    }).warnings.filter(
      (warning) =>
        [
          'object_outside_stage',
          'layer_order_constraint_violated',
          'invalid_layer_order_constraint',
          'character_spacing',
        ].includes(warning.code) &&
        (createdIds.has(warning.objectId) ||
          createdIds.has(warning.relatedObjectId)),
    );
    if (invalidWarnings.length) {
      throw new Error(
        `Scene "${scene.name}" has composition issues: ${invalidWarnings.map((warning) => warning.message).join(' ')}`,
      );
    }
  }

  return {
    type: STORY_GENERATION_PROPOSAL_TYPE,
    title,
    summary,
    assetIds: [...input.assetIds],
    unsupportedCapabilities,
    clarifications,
    story,
    scenePlans,
  };
}

export function confirmAndApplyStoryGenerationProposal({
  proposal,
  currentStory,
  baseStoryJson,
  confirmApply,
  applyStory,
}) {
  if (JSON.stringify(currentStory) !== baseStoryJson) {
    return { status: 'stale' };
  }
  if (typeof confirmApply !== 'function' || typeof applyStory !== 'function') {
    throw new Error('Story application requires confirmation and apply handlers.');
  }

  const validatedProposal = validateStoryGenerationProposal(proposal);
  if (!confirmApply()) return { status: 'cancelled' };
  applyStory(validatedProposal.story);
  return { status: 'applied' };
}

export function hydrateStoryGenerationProposal(input, assets) {
  assertRecord(input, 'The generated story proposal');
  if (!Array.isArray(assets)) {
    throw new Error('The active asset library is unavailable.');
  }
  const expectedAssetIds = assets.map((asset) => asset.id).sort();
  const proposalAssetIds = Array.isArray(input.assetIds)
    ? [...input.assetIds].sort()
    : [];
  if (
    expectedAssetIds.length !== proposalAssetIds.length ||
    expectedAssetIds.some((id, index) => id !== proposalAssetIds[index])
  ) {
    throw new Error(
      'The project asset library changed while the story was being generated. Request a fresh proposal.',
    );
  }
  const story = input.story;
  assertRecord(story, 'The proposed storyboard');
  if (!Array.isArray(story.scenes)) {
    throw new Error('The proposed storyboard has no scene list.');
  }
  const hydrated = {
    ...input,
    story: {
      ...story,
      scenes: story.scenes.map((scene) => ({
        ...scene,
        project: {
          ...scene.project,
          assets,
        },
      })),
    },
  };
  return validateStoryGenerationProposal(hydrated);
}
