import { createProject, parseProject } from './project.js';
import { normalizeCamera } from './camera.js';
import { normalizeSceneTransition } from './storyTransitions.js';

export const STORY_FORMAT = 'animator-story';
export const STORY_VERSION = 1;
export const MAX_STORY_SCENES = 100;
export const MAX_CONTINUITY_ENTITIES = 500;
export const MAX_CONTINUITY_APPEARANCES = 5000;

const SCENE_ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

function normalizeContinuityAttachment(attachment, label) {
  if (attachment === null) return null;
  if (!attachment || typeof attachment !== 'object' || Array.isArray(attachment)) {
    throw new Error(`${label} attachment must be an object or null.`);
  }
  if (
    Object.keys(attachment).some(
      (key) => !['parentId', 'anchorId'].includes(key),
    )
  ) {
    throw new Error(`${label} attachment contains unsupported fields.`);
  }
  if (
    typeof attachment.parentId !== 'string' ||
    !SCENE_ID_PATTERN.test(attachment.parentId) ||
    typeof attachment.anchorId !== 'string' ||
    !SCENE_ID_PATTERN.test(attachment.anchorId)
  ) {
    throw new Error(`${label} attachment must identify a parent and anchor.`);
  }
  return { parentId: attachment.parentId, anchorId: attachment.anchorId };
}

function normalizeContinuity(input, scenes) {
  const continuity = input ?? { entities: [] };
  if (!continuity || typeof continuity !== 'object' || Array.isArray(continuity)) {
    throw new Error('Story continuity must be an object.');
  }
  if (Object.keys(continuity).some((key) => key !== 'entities')) {
    throw new Error('Story continuity contains unsupported fields.');
  }
  if (!Array.isArray(continuity.entities)) {
    throw new Error('Story continuity entities must be an array.');
  }
  if (continuity.entities.length > MAX_CONTINUITY_ENTITIES) {
    throw new Error(
      `Story continuity must contain at most ${MAX_CONTINUITY_ENTITIES} entities.`,
    );
  }

  const sceneIds = new Set(scenes.map((scene) => scene.id));
  const entityIds = new Set();
  let appearanceCount = 0;
  const entities = continuity.entities.map((entity, entityIndex) => {
    const label = `Continuity entity ${entityIndex + 1}`;
    if (!entity || typeof entity !== 'object' || Array.isArray(entity)) {
      throw new Error(`${label} must be an object.`);
    }
    if (
      Object.keys(entity).some(
        (key) => !['id', 'kind', 'name', 'sceneStates'].includes(key),
      )
    ) {
      throw new Error(`${label} contains unsupported fields.`);
    }
    if (typeof entity.id !== 'string' || !SCENE_ID_PATTERN.test(entity.id)) {
      throw new Error(`${label} has an invalid stable ID.`);
    }
    if (entityIds.has(entity.id)) {
      throw new Error(`Continuity ID "${entity.id}" is registered more than once.`);
    }
    entityIds.add(entity.id);
    if (!['character', 'object'].includes(entity.kind)) {
      throw new Error(`${label} kind must be character or object.`);
    }
    if (
      typeof entity.name !== 'string' ||
      !entity.name.trim() ||
      entity.name.trim().length > 100
    ) {
      throw new Error(`${label} name must contain 1 to 100 characters.`);
    }
    if (
      !Array.isArray(entity.sceneStates) ||
      entity.sceneStates.length === 0 ||
      entity.sceneStates.length > MAX_STORY_SCENES
    ) {
      throw new Error(`${label} must list at least one scene appearance.`);
    }
    appearanceCount += entity.sceneStates.length;
    if (appearanceCount > MAX_CONTINUITY_APPEARANCES) {
      throw new Error(
        `Story continuity cannot contain more than ${MAX_CONTINUITY_APPEARANCES} entity appearances.`,
      );
    }
    const stateSceneIds = new Set();
    const sceneStates = entity.sceneStates.map((state, stateIndex) => {
      const stateLabel = `${label} scene state ${stateIndex + 1}`;
      if (!state || typeof state !== 'object' || Array.isArray(state)) {
        throw new Error(`${stateLabel} must be an object.`);
      }
      if (
        Object.keys(state).some(
          (key) =>
            !['sceneId', 'ownerId', 'attachment', 'changeNote'].includes(key),
        )
      ) {
        throw new Error(`${stateLabel} contains unsupported fields.`);
      }
      if (typeof state.sceneId !== 'string' || !sceneIds.has(state.sceneId)) {
        throw new Error(`${stateLabel} references an unknown scene.`);
      }
      if (stateSceneIds.has(state.sceneId)) {
        throw new Error(`${stateLabel} duplicates scene "${state.sceneId}".`);
      }
      stateSceneIds.add(state.sceneId);
      if (
        state.ownerId !== undefined &&
        state.ownerId !== null &&
        (typeof state.ownerId !== 'string' ||
          !SCENE_ID_PATTERN.test(state.ownerId) ||
          state.ownerId === entity.id)
      ) {
        throw new Error(`${stateLabel} has an invalid owner ID.`);
      }
      if (
        state.changeNote !== undefined &&
        (typeof state.changeNote !== 'string' ||
          state.changeNote.trim().length > 500)
      ) {
        throw new Error(`${stateLabel} change note must be at most 500 characters.`);
      }
      return {
        sceneId: state.sceneId,
        ownerId: state.ownerId ?? null,
        attachment:
          state.attachment === undefined
            ? null
            : normalizeContinuityAttachment(state.attachment, stateLabel),
        changeNote: state.changeNote?.trim() ?? '',
      };
    });
    return {
      id: entity.id,
      kind: entity.kind,
      name: entity.name.trim(),
      sceneStates,
    };
  });

  return { entities };
}

function normalizeScene(scene, index) {
  if (!scene || typeof scene !== 'object' || Array.isArray(scene)) {
    throw new Error(`Scene ${index + 1} must be an object.`);
  }
  if (typeof scene.id !== 'string' || !SCENE_ID_PATTERN.test(scene.id)) {
    throw new Error(`Scene ${index + 1} has an invalid ID.`);
  }
  if (
    typeof scene.name !== 'string' ||
    !scene.name.trim() ||
    scene.name.trim().length > 100
  ) {
    throw new Error(`Scene ${index + 1} name must contain 1 to 100 characters.`);
  }
  if (
    scene.summary !== undefined &&
    (typeof scene.summary !== 'string' || scene.summary.length > 2000)
  ) {
    throw new Error(`Scene "${scene.name}" summary must be at most 2000 characters.`);
  }
  if (!scene.project || typeof scene.project !== 'object' || Array.isArray(scene.project)) {
    throw new Error(`Scene "${scene.name}" must contain a project.`);
  }

  const project = parseProject(JSON.stringify(scene.project));
  return {
    id: scene.id,
    name: scene.name.trim(),
    ...(scene.summary === undefined ? {} : { summary: scene.summary.trim() }),
    transitionToNext: normalizeSceneTransition(scene.transitionToNext),
    project: {
      ...project,
      camera: normalizeCamera(
        project.camera,
        project.width,
        project.height,
        project.durationSeconds,
      ),
    },
  };
}

export function createStory(name, scenes, activeSceneId, continuity) {
  if (typeof name !== 'string' || name.trim().length > 100) {
    throw new Error('Story name must be a string of at most 100 characters.');
  }
  if (
    !Array.isArray(scenes) ||
    scenes.length === 0 ||
    scenes.length > MAX_STORY_SCENES
  ) {
    throw new Error(`A story must contain 1 to ${MAX_STORY_SCENES} scenes.`);
  }

  const normalizedScenes = scenes.map(normalizeScene);
  const sceneIds = new Set();
  for (const scene of normalizedScenes) {
    if (sceneIds.has(scene.id)) {
      throw new Error(`Duplicate scene ID "${scene.id}".`);
    }
    sceneIds.add(scene.id);
  }

  const selectedSceneId = activeSceneId ?? normalizedScenes[0].id;
  if (!sceneIds.has(selectedSceneId)) {
    throw new Error(`Active scene "${selectedSceneId}" does not exist.`);
  }

  return {
    format: STORY_FORMAT,
    version: STORY_VERSION,
    name: name.trim() || 'Untitled story',
    activeSceneId: selectedSceneId,
    scenes: normalizedScenes,
    continuity: normalizeContinuity(continuity, normalizedScenes),
  };
}

export function createStoryScene(id, name, project) {
  return normalizeScene({ id, name, project }, 0);
}

export function parseStory(contents) {
  let data;
  try {
    data = JSON.parse(contents);
  } catch {
    throw new Error('The selected file is not valid JSON.');
  }

  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('The story file must contain a JSON object.');
  }

  if (data.format !== STORY_FORMAT) {
    const project = parseProject(JSON.stringify(data));
    return createStory(project.name, [
      createStoryScene('scene-1', 'Scene 1', project),
    ]);
  }

  if (data.version !== STORY_VERSION) {
    throw new Error(`Unsupported story version. Expected version ${STORY_VERSION}.`);
  }

  return createStory(data.name, data.scenes, data.activeSceneId, data.continuity);
}

export function createStoryWithActiveProject(
  story,
  activeSceneId,
  project,
  nextActiveSceneId = activeSceneId,
) {
  return createStory(
    story.name,
    story.scenes.map((scene) =>
      scene.id === activeSceneId ? { ...scene, project } : scene,
    ),
    nextActiveSceneId,
    story.continuity,
  );
}

function getEntityKind(object) {
  return object?.type === 'character' ? 'character' : 'object';
}

function getAppearanceSignature(object) {
  let appearance;
  if (object.type === 'character') {
    appearance = JSON.stringify(
      object.parts.map((part) => ({
        id: part.id,
        shape: part.shape,
        fill: part.fill,
        width: part.width,
        height: part.height,
        cornerRadius: part.cornerRadius,
        stroke: part.stroke,
        strokeWidth: part.strokeWidth,
      })),
    );
  } else if (object.type === 'assembly') {
    appearance = JSON.stringify(
      object.components.map((component) => ({
        id: component.id,
        type: component.type,
        shape: component.shape,
        fill: component.fill,
        width: component.width,
        height: component.height,
        radius: component.radius,
        stroke: component.stroke,
        strokeWidth: component.strokeWidth,
      })),
    );
  } else {
    appearance = JSON.stringify({
      type: object.type,
      fill: object.fill,
      stroke: object.stroke,
      strokeWidth: object.strokeWidth,
      width: object.width,
      height: object.height,
      radius: object.radius,
      points: object.points,
      text: object.text,
      assetId: object.assetId,
      opacity: object.opacity,
    });
  }
  let first = 2166136261;
  let second = 5381;
  for (let index = 0; index < appearance.length; index += 1) {
    const code = appearance.charCodeAt(index);
    first = Math.imul(first ^ code, 16777619);
    second = (Math.imul(second, 33) ^ code) >>> 0;
  }
  return `${(first >>> 0).toString(16)}${second.toString(16)}`;
}

function addContinuityIssue(issues, code, message, entityId, sceneId) {
  issues.push({ code, message, entityId, sceneId });
}

export function analyzeStoryContinuity(story) {
  const issues = [];
  const entitiesById = new Map(
    (story.continuity?.entities ?? []).map((entity) => [entity.id, entity]),
  );
  for (const entity of story.continuity?.entities ?? []) {
    const statesByScene = new Map(
      entity.sceneStates.map((state) => [state.sceneId, state]),
    );
    let previousAppearance = null;
    let previousOwnerId = null;
    let previousAttachment = null;
    let hasPreviousState = false;

    for (const scene of story.scenes) {
      const state = statesByScene.get(scene.id);
      if (!state) continue;
      const object = scene.project.objects.find(
        (candidate) => candidate.id === entity.id,
      );
      if (!object) {
        addContinuityIssue(
          issues,
          'missing-entity',
          `"${entity.name}" (${entity.id}) is expected in ${scene.name} but is missing.`,
          entity.id,
          scene.id,
        );
        continue;
      }
      if (getEntityKind(object) !== entity.kind) {
        addContinuityIssue(
          issues,
          'entity-kind-mismatch',
          `"${entity.name}" has a different entity type in ${scene.name}.`,
          entity.id,
          scene.id,
        );
      }

      const appearance = getAppearanceSignature(object);
      if (
        previousAppearance !== null &&
        appearance !== previousAppearance &&
        !state.changeNote
      ) {
        addContinuityIssue(
          issues,
          'unexplained-appearance-change',
          `"${entity.name}" has a different appearance in ${scene.name}; add a continuity change note if intentional.`,
          entity.id,
          scene.id,
        );
      }
      previousAppearance = appearance;

      const ownerId = state.ownerId ?? null;
      if (hasPreviousState && ownerId !== previousOwnerId && !state.changeNote) {
        addContinuityIssue(
          issues,
          'unexplained-ownership-change',
          `"${entity.name}" changes owner in ${scene.name}; add a continuity change note if intentional.`,
          entity.id,
          scene.id,
        );
      }
      if (ownerId) {
        const ownerEntity = entitiesById.get(ownerId);
        const ownerState = ownerEntity?.sceneStates.some(
          (candidate) => candidate.sceneId === scene.id,
        );
        const ownerObject = scene.project.objects.find(
          (candidate) => candidate.id === ownerId,
        );
        if (
          !ownerEntity ||
          ownerEntity.kind !== 'character' ||
          !ownerState ||
          ownerObject?.type !== 'character'
        ) {
          addContinuityIssue(
            issues,
            'invalid-owner',
            `"${entity.name}" has an owner that is not a tracked character present in ${scene.name}.`,
            entity.id,
            scene.id,
          );
        }
      }
      previousOwnerId = ownerId;

      const attachment = object.attachment ?? null;
      const declaredAttachment = state.attachment ?? null;
      if (JSON.stringify(attachment) !== JSON.stringify(declaredAttachment)) {
        addContinuityIssue(
          issues,
          'attachment-state-mismatch',
          `"${entity.name}" has an attachment in ${scene.name} that differs from its declared continuity state.`,
          entity.id,
          scene.id,
        );
      }
      if (
        hasPreviousState &&
        JSON.stringify(attachment) !== JSON.stringify(previousAttachment) &&
        !state.changeNote
      ) {
        addContinuityIssue(
          issues,
          'unexplained-attachment-change',
          `"${entity.name}" changes attachment in ${scene.name}; add a continuity change note if intentional.`,
          entity.id,
          scene.id,
        );
      }
      if (
        attachment &&
        entitiesById.has(attachment.parentId) &&
        !entitiesById
          .get(attachment.parentId)
          .sceneStates.some((parentState) => parentState.sceneId === scene.id)
      ) {
        addContinuityIssue(
          issues,
          'untracked-attachment-parent',
          `"${entity.name}" is attached to "${attachment.parentId}" in ${scene.name}, but the parent is not tracked in that scene.`,
          entity.id,
          scene.id,
        );
      }
      previousAttachment = attachment;
      hasPreviousState = true;
    }
  }

  return { valid: issues.length === 0, issues };
}

export function createStoryContinuityContext(story, sceneId) {
  if (!story.scenes.some((scene) => scene.id === sceneId)) {
    throw new Error(`Continuity context scene "${sceneId}" does not exist.`);
  }
  return {
    sceneId,
    entities: (story.continuity?.entities ?? []).map((entity) => ({
      id: entity.id,
      kind: entity.kind,
      name: entity.name,
      sceneStates: [...entity.sceneStates]
        .sort(
          (first, second) =>
            story.scenes.findIndex((scene) => scene.id === first.sceneId) -
            story.scenes.findIndex((scene) => scene.id === second.sceneId),
        )
        .map((state) => {
          const scene = story.scenes.find(
            (candidate) => candidate.id === state.sceneId,
          );
          const object = scene.project.objects.find(
            (candidate) => candidate.id === entity.id,
          );
          return {
            ...state,
            appearanceSignature: object
              ? getAppearanceSignature(object)
              : null,
            position: object ? { x: object.x, y: object.y } : null,
          };
        }),
    })),
  };
}

export function normalizeStoryContinuityContext(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('A story continuity context must be an object.');
  }
  if (
    Object.keys(input).some((key) => !['sceneId', 'entities'].includes(key)) ||
    typeof input.sceneId !== 'string' ||
    !SCENE_ID_PATTERN.test(input.sceneId) ||
    !Array.isArray(input.entities) ||
    input.entities.length > MAX_CONTINUITY_ENTITIES
  ) {
    throw new Error('The story continuity context has an invalid shape.');
  }
  const entityIds = new Set();
  let stateCount = 0;
  const entities = input.entities.map((entity, entityIndex) => {
    if (
      !entity ||
      typeof entity !== 'object' ||
      Array.isArray(entity) ||
      Object.keys(entity).some(
        (key) => !['id', 'kind', 'name', 'sceneStates'].includes(key),
      ) ||
      typeof entity.id !== 'string' ||
      !SCENE_ID_PATTERN.test(entity.id) ||
      !['character', 'object'].includes(entity.kind) ||
      typeof entity.name !== 'string' ||
      !Array.isArray(entity.sceneStates) ||
      entity.sceneStates.length === 0 ||
      entity.sceneStates.length > MAX_STORY_SCENES
    ) {
      throw new Error(`Story continuity context entity ${entityIndex + 1} is invalid.`);
    }
    if (entityIds.has(entity.id)) {
      throw new Error(`Story continuity context repeats ID "${entity.id}".`);
    }
    entityIds.add(entity.id);
    stateCount += entity.sceneStates.length;
    if (stateCount > MAX_CONTINUITY_APPEARANCES) {
      throw new Error(
        `Story continuity context cannot exceed ${MAX_CONTINUITY_APPEARANCES} entity appearances.`,
      );
    }
    const stateIds = new Set();
    const sceneStates = entity.sceneStates.map((state, stateIndex) => {
      if (
        !state ||
        typeof state !== 'object' ||
        Array.isArray(state) ||
        Object.keys(state).some(
          (key) =>
            ![
              'sceneId',
              'ownerId',
              'attachment',
              'changeNote',
              'appearanceSignature',
              'position',
            ].includes(key),
        ) ||
        typeof state.sceneId !== 'string' ||
        !SCENE_ID_PATTERN.test(state.sceneId) ||
        (state.ownerId !== null &&
          (typeof state.ownerId !== 'string' ||
            !SCENE_ID_PATTERN.test(state.ownerId))) ||
        typeof state.changeNote !== 'string' ||
        state.changeNote.length > 500 ||
        (state.appearanceSignature !== null &&
          (typeof state.appearanceSignature !== 'string' ||
            state.appearanceSignature.length > 128)) ||
        (state.position !== null &&
          (!state.position ||
            typeof state.position !== 'object' ||
            !Number.isFinite(state.position.x) ||
            !Number.isFinite(state.position.y)))
      ) {
        throw new Error(
          `Story continuity context entity ${entityIndex + 1} state ${stateIndex + 1} is invalid.`,
        );
      }
      if (stateIds.has(state.sceneId)) {
        throw new Error(
          `Story continuity context repeats scene "${state.sceneId}" for "${entity.id}".`,
        );
      }
      stateIds.add(state.sceneId);
      return {
        sceneId: state.sceneId,
        ownerId: state.ownerId,
        attachment:
          state.attachment === null
            ? null
            : normalizeContinuityAttachment(
                state.attachment,
                `Continuity context entity "${entity.id}"`,
              ),
        changeNote: state.changeNote,
        appearanceSignature: state.appearanceSignature,
        position: state.position
          ? { x: state.position.x, y: state.position.y }
          : null,
      };
    });
    return {
      id: entity.id,
      kind: entity.kind,
      name: entity.name,
      sceneStates,
    };
  });
  return { sceneId: input.sceneId, entities };
}

export function validateStoryContinuityProposal(project, context) {
  context = normalizeStoryContinuityContext(context);
  const issues = [];
  const sceneId = context.sceneId;
  const targetStates = new Map();
  for (const entity of context.entities) {
    const targetState = entity.sceneStates.find(
      (state) => state.sceneId === sceneId,
    );
    if (targetState) targetStates.set(entity.id, { entity, state: targetState });
  }

  for (const { entity, state } of targetStates.values()) {
    const object = project.objects.find((candidate) => candidate.id === entity.id);
    if (!object) {
      addContinuityIssue(
        issues,
        'missing-entity',
        `The proposal is missing recurring "${entity.name}" (${entity.id}) required in this scene.`,
        entity.id,
        sceneId,
      );
      continue;
    }
    if (getEntityKind(object) !== entity.kind) {
      addContinuityIssue(
        issues,
        'entity-kind-mismatch',
        `The proposal changes the type of recurring "${entity.name}".`,
        entity.id,
        sceneId,
      );
      continue;
    }
    if (state.ownerId) {
      const owner = project.objects.find(
        (candidate) => candidate.id === state.ownerId,
      );
      const ownerContinuity = targetStates.get(state.ownerId);
      if (
        owner?.type !== 'character' ||
        ownerContinuity?.entity.kind !== 'character'
      ) {
        addContinuityIssue(
          issues,
          'invalid-owner',
          `The proposal is missing the tracked owner of "${entity.name}" (${state.ownerId}).`,
          entity.id,
          sceneId,
        );
      }
    }
    if (
      JSON.stringify(object.attachment ?? null) !==
      JSON.stringify(state.attachment ?? null)
    ) {
      addContinuityIssue(
        issues,
        'attachment-state-mismatch',
        `The proposal does not preserve the declared attachment for "${entity.name}".`,
        entity.id,
        sceneId,
      );
    }
    const targetIndex = entity.sceneStates.findIndex(
      (candidate) => candidate.sceneId === sceneId,
    );
    const previousDeclaredState = entity.sceneStates
      .slice(0, targetIndex)
      .at(-1);
    if (
      previousDeclaredState &&
      (previousDeclaredState.ownerId ?? null) !== (state.ownerId ?? null) &&
      !state.changeNote
    ) {
      addContinuityIssue(
        issues,
        'unexplained-ownership-change',
        `The proposal changes ownership of recurring "${entity.name}" without an intentional continuity change note.`,
        entity.id,
        sceneId,
      );
    }
    if (
      previousDeclaredState &&
      JSON.stringify(previousDeclaredState.attachment ?? null) !==
        JSON.stringify(state.attachment ?? null) &&
      !state.changeNote
    ) {
      addContinuityIssue(
        issues,
        'unexplained-attachment-change',
        `The proposal changes the attachment of recurring "${entity.name}" without an intentional continuity change note.`,
        entity.id,
        sceneId,
      );
    }
    const previousState = entity.sceneStates
      .slice(0, targetIndex)
      .filter((candidate) => candidate.appearanceSignature !== null)
      .at(-1);
    if (
      previousState &&
      getAppearanceSignature(object) !== previousState.appearanceSignature &&
      !state.changeNote
    ) {
      addContinuityIssue(
        issues,
        'unexplained-appearance-change',
        `The proposal changes the appearance of recurring "${entity.name}" without an intentional continuity change note.`,
        entity.id,
        sceneId,
      );
    }
  }
  return { valid: issues.length === 0, issues };
}

export function moveStoryScene(scenes, sceneId, offset) {
  if (!Number.isInteger(offset) || Math.abs(offset) !== 1) {
    throw new Error('Scenes can only move one position at a time.');
  }
  const fromIndex = scenes.findIndex((scene) => scene.id === sceneId);
  const toIndex = fromIndex + offset;
  if (fromIndex < 0 || toIndex < 0 || toIndex >= scenes.length) {
    return scenes;
  }
  const reordered = [...scenes];
  [reordered[fromIndex], reordered[toIndex]] = [
    reordered[toIndex],
    reordered[fromIndex],
  ];
  return reordered;
}

export function createEmptySceneProject(name) {
  return createProject([], name);
}
