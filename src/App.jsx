// Implements the React animation editor: stage rendering and editing, timeline
// controls, project persistence, artwork, character motion, and AI plan review.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Circle,
  Ellipse,
  Group,
  Image as KonvaImage,
  Layer,
  Line,
  Rect,
  Stage,
  Text,
  Transformer,
} from 'react-konva';

import {
  ANIMATABLE_PROPERTIES,
  addOrUpdateKeyframe,
  evaluateObjectAtFrame,
  moveKeyframe,
  removeKeyframe,
  updateKeyframeEasing,
} from './animation.js';
import {
  addCameraKeyframe,
  CAMERA_PROPERTIES,
  createDefaultCamera,
  evaluateCameraAtFrame,
  moveCameraKeyframe,
  normalizeCamera,
  removeCameraKeyframe,
  updateCameraKeyframeEasing,
} from './camera.js';

import {
  AUTOSAVE_KEY,
  createProject,
  DEFAULT_DURATION_SECONDS,
  parseProject,
  PROJECT_HEIGHT as STAGE_HEIGHT,
  PROJECT_WIDTH as STAGE_WIDTH,
} from './project.js';
import {
  createEmptySceneProject,
  createStory,
  createStoryScene,
  createStoryContinuityContext,
  createStoryWithActiveProject,
  analyzeStoryContinuity,
  moveStoryScene,
  parseStory,
  validateStoryContinuityProposal,
} from './story.js';
import StoryPreview from './StoryPreview.jsx';
import {
  createStoryTimeline,
  createStoryTransitionContext,
  normalizeSceneTransition,
  resolveStoryTimelinePosition,
  validateStoryTransitionPlan,
  STORY_TRANSITION_FRAME_RATE,
} from './storyTransitions.js';
import {
  confirmAndApplyStoryGenerationProposal,
  hydrateStoryGenerationProposal,
  validateStoryGenerationProposal,
} from './storyGeneration.js';

import { CHARACTER_OUTLINE, createCharacter } from './character.js';
import {
  applyCharacterAction,
  CHARACTER_ACTIONS,
  CHARACTER_INTERACTIONS,
  CHARACTER_POSES,
  CHARACTER_GESTURES,
  CHARACTER_EXPRESSIONS,
  createCharacterInteractionPlan,
  createCharacterActionPlan,
  createCharacterActionSequencePlan,
  createCharacterPosePlan,
  createCharacterGesturePlan,
  createCharacterGestureSequencePlan,
  createCharacterEmotionPlan,
  createCharacterEmotionSequencePlan,
} from './characterActions.js';
import { executeAnimationPlan } from './aiGeneration.js';
import { executeAnimationTool } from './animationTools.js';
import {
  analyzeCharacterTimeline,
  analyzeSceneTimelineQuality,
} from './sceneQuality.js';
import { buildSceneRenderSequence } from './sceneRenderOrder.js';
import {
  decodeAssetSource,
  getAssetByteLength,
  importArtworkFile,
  MAX_TOTAL_ARTWORK_BYTES,
} from './assetPipeline.js';
import { convertSvgToAssembly, SvgConversionError } from './svgConversion.js';
import { analyzeSvgArtwork } from './svgQuality.js';
import { inspectRasterArtwork } from './rasterMetadata.js';
import {
  createSceneRepairPrompt,
  MAX_SCENE_REFINEMENT_ATTEMPTS,
  validateSceneRepairProposal,
} from './sceneRefinement.js';

import {
  evaluateProjectAtFrame,
  worldPointToAttachmentOffset,
} from './sceneEvaluation.js';

const FRAME_RATE = 30;
const PIXELS_PER_SECOND = 100;

function createObjectId() {
  return `object-${crypto.randomUUID()}`;
}

function createSceneId() {
  return `scene-${crypto.randomUUID()}`;
}

function updateAnimationTarget(object, partId, update) {
  if (!partId) return update(object);
  if (object.type === 'character') {
    return {
      ...object,
      parts: object.parts.map((part) =>
        part.id === partId ? update(part) : part,
      ),
    };
  }
  if (object.type === 'assembly') {
    return {
      ...object,
      components: object.components.map((component) =>
        component.id === partId ? update(component) : component,
      ),
    };
  }
  return object;
}

function readAutosavedStory() {
  try {
    const savedProject = localStorage.getItem(AUTOSAVE_KEY);
    const story = savedProject
      ? parseStory(savedProject)
      : createStory('Untitled project', [
          createStoryScene(
            'scene-1',
            'Scene 1',
            createEmptySceneProject('Untitled project'),
          ),
        ]);
    return {
      story,
      activeProject: story.scenes.find(
        (scene) => scene.id === story.activeSceneId,
      ).project,
      status: savedProject ? 'Restored autosaved project' : 'Autosave ready',
    };
  } catch (error) {
    const story = createStory('Untitled project', [
      createStoryScene(
        'scene-1',
        'Scene 1',
        createEmptySceneProject('Untitled project'),
      ),
    ]);
    return {
      story,
      activeProject: story.scenes[0].project,
      status: `Autosave unavailable: ${error.message}`,
    };
  }
}

function App() {
  const workspaceRef = useRef(null);
  const transformerRef = useRef(null);
  const selectedCharacterPartRef = useRef(null);
  const selectedAssemblyComponentRef = useRef(null);
  const objectRefs = useRef(new Map());
  const hasMountedAutosave = useRef(false);
  const [initialState] = useState(readAutosavedStory);
  const initialProject = initialState.activeProject;
  const [story, setStory] = useState(initialState.story);
  const [activeSceneId, setActiveSceneId] = useState(
    initialState.story.activeSceneId,
  );
  const [sceneNameDrafts, setSceneNameDrafts] = useState({});
  const [storyPreviewActive, setStoryPreviewActive] = useState(false);
  const [storyPreviewFrame, setStoryPreviewFrame] = useState(0);
  const [storyPlaybackState, setStoryPlaybackState] = useState('stopped');
  const [transitionPrompt, setTransitionPrompt] = useState('');
  const [storyTransitionPlan, setStoryTransitionPlan] = useState(null);
  const [transitionAiStatus, setTransitionAiStatus] = useState('');
  const [storyGenerationPrompt, setStoryGenerationPrompt] = useState('');
  const [storyGenerationPlan, setStoryGenerationPlan] = useState(null);
  const [storyGenerationBusy, setStoryGenerationBusy] = useState(false);
  const [storyGenerationPreviewSceneId, setStoryGenerationPreviewSceneId] =
    useState('');
  const [storyGenerationStatus, setStoryGenerationStatus] = useState('');
  const [objects, setObjects] = useState(initialProject.objects);
  const [assets, setAssets] = useState(initialProject.assets ?? []);
  const [camera, setCamera] = useState(
    initialProject.camera ?? createDefaultCamera(STAGE_WIDTH, STAGE_HEIGHT),
  );
  const [cameraEasing, setCameraEasing] = useState('ease-in-out');
  const [cameraStatus, setCameraStatus] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState(
    initialProject.assets?.[0]?.id ?? '',
  );
  const [loadedAssetImages, setLoadedAssetImages] = useState({});
  const [projectName, setProjectName] = useState(initialState.story.name);
  const [projectStatus, setProjectStatus] = useState(initialState.status);
  const [isLoadingProject, setIsLoadingProject] = useState(false);
  const fileInputRef = useRef(null);
  const artworkInputRef = useRef(null);
  const artworkGenerationAbortControllerRef = useRef(null);
  const assetImageCacheRef = useRef(new Map());
  const timelineViewportRef = useRef(null);
  const isScrubbingTimeline = useRef(false);
  const keyframeDragRef = useRef(null);
  const playbackRef = useRef({
    active: false,
    frameRequestId: null,
    startFrame: 0,
    startTimestamp: 0,
  });
  const storyPlaybackRef = useRef({
    active: false,
    frameRequestId: null,
    startFrame: 0,
    startTimestamp: 0,
  });
  const storyAssetImageCacheRef = useRef(new Map());
  const [storySceneAssetImages, setStorySceneAssetImages] = useState({});
  const [selectedObjectId, setSelectedObjectId] = useState(null);
  const [selectedCharacterPartId, setSelectedCharacterPartId] = useState(null);
  const [characterPartEditing, setCharacterPartEditing] = useState(false);
  const [assemblyComponentEditing, setAssemblyComponentEditing] = useState(false);
  const [pendingArtworkImport, setPendingArtworkImport] = useState(null);
  const pendingArtworkImportRef = useRef(null);
  const [artworkGenerationOpen, setArtworkGenerationOpen] = useState(false);
  const [artworkGenerationPrompt, setArtworkGenerationPrompt] = useState('');
  const [artworkGenerationFormat, setArtworkGenerationFormat] = useState('svg');
  const [artworkGenerationBusy, setArtworkGenerationBusy] = useState(false);
  const [artworkGenerationStatus, setArtworkGenerationStatus] = useState('');
  const [selectedKeyframe, setSelectedKeyframe] = useState(null);
  const [selectedAnimatedProperty, setSelectedAnimatedProperty] =
    useState('x');
  const [selectedAction, setSelectedAction] = useState('wave');
  const [selectedPose, setSelectedPose] = useState('standing');
  const [selectedGesture, setSelectedGesture] = useState('wave');
  const [gestureIntensity, setGestureIntensity] = useState(1);
  const [gestureEasing, setGestureEasing] = useState('ease-in-out');
  const [gestureSequence, setGestureSequence] = useState([]);
  const [selectedExpression, setSelectedExpression] = useState('happy');
  const [expressionIntensity, setExpressionIntensity] = useState(1);
  const [expressionEasing, setExpressionEasing] = useState('ease-in-out');
  const [syncExpressionBody, setSyncExpressionBody] = useState(true);
  const [emotionSequence, setEmotionSequence] = useState([]);
  const [emotionHoldSeconds, setEmotionHoldSeconds] = useState(0.5);
  const [selectedInteraction, setSelectedInteraction] = useState('handshake');
  const [interactionPartnerId, setInteractionPartnerId] = useState('');
  const [sharedTravelX, setSharedTravelX] = useState(0);
  const [sharedTravelY, setSharedTravelY] = useState(0);
  const [actionSequence, setActionSequence] = useState('idle, wave, walk, idle');
  const [actionStartSeconds, setActionStartSeconds] = useState(0);
  const [actionDurationSeconds, setActionDurationSeconds] = useState(2);
  const [actionLoops, setActionLoops] = useState(false);
  const [replaceActionKeyframes, setReplaceActionKeyframes] = useState(false);
  const [actionStatus, setActionStatus] = useState('');
  const [walkPathId, setWalkPathId] = useState('');
  const [walkEasing, setWalkEasing] = useState('ease-in-out');
  const [walkStrideLength, setWalkStrideLength] = useState(80);
  const [aiPrompt, setAiPrompt] = useState('');
  const [aiPlanState, setAiPlanState] = useState(null);
  const [isRepairPreview, setIsRepairPreview] = useState(false);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiStatus, setAiStatus] = useState('');
  const [aiProgress, setAiProgress] = useState(null);
  const aiAbortControllerRef = useRef(null);
  const [draggedKeyframeFrame, setDraggedKeyframeFrame] = useState(null);
  const [stageScale, setStageScale] = useState(1);
  const [durationSeconds, setDurationSeconds] = useState(
    initialProject.durationSeconds ?? DEFAULT_DURATION_SECONDS,
  );
  const [currentFrame, setCurrentFrame] = useState(0);
  const storyTimeline = createStoryTimeline(story);
  const storyTotalFrames = storyTimeline.totalFrames;
  const storyTotalFramesRef = useRef(storyTotalFrames);
  storyTotalFramesRef.current = storyTotalFrames;
  const storyPreviewPosition = storyPreviewActive
    ? resolveStoryTimelinePosition(storyTimeline, storyPreviewFrame)
    : null;
  const totalFrames = Math.round(durationSeconds * FRAME_RATE);
  const totalFramesRef = useRef(totalFrames);
  totalFramesRef.current = totalFrames;
  const [playbackState, setPlaybackState] = useState('stopped');
  const currentTime = currentFrame / FRAME_RATE;
  const displayedProject = isRepairPreview && aiPlanState
    ? aiPlanState.repair?.project ?? aiPlanState.previewProject
    : { objects, assets, camera };
  const displayedProjectObjects = displayedProject.objects;
  const displayedAssets = displayedProject.assets ?? [];
  const displayedCamera = displayedProject.camera ?? camera;
  const evaluatedCamera = evaluateCameraAtFrame(displayedCamera, currentFrame);
  const displayObjects = evaluateProjectAtFrame(
    { objects: displayedProjectObjects },
    currentFrame,
  );
  const selectedObjectData = objects.find(
    (object) => object.id === selectedObjectId,
  );
  const selectedObject = displayObjects.find(
    (object) => object.id === selectedObjectId,
  ) ?? null;
  const selectedArtwork = assets.find((asset) => asset.id === selectedAssetId);
  const selectedCharacterPart =
    selectedObject?.type === 'character'
      ? evaluateObjectAtFrame(
          selectedObject.parts.find(
            (part) => part.id === selectedCharacterPartId,
          ) ??
            selectedObject.parts.find((part) => part.parentId === null) ??
            selectedObject.parts[0],
          currentFrame,
        )
      : null;
  const selectedAssemblyComponent =
    selectedObject?.type === 'assembly'
      ? evaluateObjectAtFrame(
          selectedObject.components.find(
            (component) => component.id === selectedCharacterPartId,
          ) ?? selectedObject.components[0],
          currentFrame,
        )
      : null;
  const selectedKeyframeTarget = selectedKeyframe?.target === 'camera'
    ? camera
    : selectedKeyframe
    ? (() => {
        const owner = objects.find(
          (object) => object.id === selectedKeyframe.objectId,
        );
        return (
          owner?.parts?.find((part) => part.id === selectedKeyframe.partId) ??
          owner?.components?.find(
            (component) => component.id === selectedKeyframe.partId,
          ) ??
          owner
        );
      })()
    : null;
  const selectedKeyframeData = selectedKeyframeTarget?.keyframes?.[
    selectedKeyframe?.property
  ]?.find((keyframe) => keyframe.frame === selectedKeyframe.frame);

  const selectedIndex = objects.findIndex(
    (object) => object.id === selectedObjectId,
  );

  const timelineWidth = durationSeconds * PIXELS_PER_SECOND;
  const [pathPointsDraft, setPathPointsDraft] = useState(null);

  function createCurrentProject() {
    return createProject(objects, projectName, durationSeconds, assets, camera);
  }

  function createCurrentStory(baseStory = story, nextActiveSceneId = activeSceneId) {
    return createStoryWithActiveProject(
      baseStory,
      activeSceneId,
      createCurrentProject(),
      nextActiveSceneId,
    );
  }

  function updateStoryFrom(baseStory, name, scenes, nextActiveSceneId) {
    return createStory(
      name,
      scenes,
      nextActiveSceneId,
      baseStory.continuity,
    );
  }

  function continuitySceneState(entity, sceneId, baseStory) {
    const sceneIndex = baseStory.scenes.findIndex(
      (scene) => scene.id === sceneId,
    );
    const scene = baseStory.scenes[sceneIndex];
    const object = scene.project.objects.find(
      (candidate) => candidate.id === entity.id,
    );
    const previousState = baseStory.scenes
      .slice(0, sceneIndex)
      .reverse()
      .map((candidate) =>
        entity.sceneStates.find((state) => state.sceneId === candidate.id),
      )
      .find(Boolean);
    return {
      sceneId,
      ownerId: previousState?.ownerId ?? null,
      attachment: object
        ? object.attachment ?? null
        : previousState?.attachment ?? null,
    };
  }

  function updateContinuity(patch) {
    try {
      setStory((current) => {
        const currentStory = createCurrentStory(current);
        const nextContinuity = patch(currentStory.continuity, currentStory);
        return createStory(
          currentStory.name,
          currentStory.scenes,
          activeSceneId,
          nextContinuity,
        );
      });
      setProjectStatus('Cross-scene continuity updated');
    } catch (error) {
      setProjectStatus(`Continuity update failed: ${error.message}`);
    }
  }

  function trackSelectedEntity() {
    if (!selectedObjectData) return;
    const currentStory = createCurrentStory();
    if (
      currentStory.continuity.entities.some(
        (entity) => entity.id === selectedObjectData.id,
      )
    ) {
      setProjectStatus(`"${selectedObjectData.name ?? selectedObjectData.id}" is already tracked.`);
      return;
    }
    const entity = {
      id: selectedObjectData.id,
      kind: selectedObjectData.type === 'character' ? 'character' : 'object',
      name: selectedObjectData.name ?? selectedObjectData.id,
      sceneStates: currentStory.scenes
        .filter((scene) =>
          scene.project.objects.some(
            (object) =>
              object.id === selectedObjectData.id &&
              (object.type === 'character' ? 'character' : 'object') ===
                (selectedObjectData.type === 'character' ? 'character' : 'object'),
          ),
        )
        .map((scene) => {
          const object = scene.project.objects.find(
            (candidate) => candidate.id === selectedObjectData.id,
          );
          return {
            sceneId: scene.id,
            ownerId: null,
            attachment: object.attachment ?? null,
          };
        }),
    };
    updateContinuity((continuity) => ({
      entities: [...continuity.entities, entity],
    }));
  }

  function toggleContinuityScene(entityId, sceneId, include) {
    updateContinuity((continuity, currentStory) => ({
      entities: continuity.entities
        .map((entity) => {
          if (entity.id !== entityId) return entity;
          const sceneStates = include
            ? [
                ...entity.sceneStates,
                continuitySceneState(entity, sceneId, currentStory),
              ]
            : entity.sceneStates.filter((state) => state.sceneId !== sceneId);
          return { ...entity, sceneStates };
        })
        .filter((entity) => entity.sceneStates.length > 0),
    }));
  }

  function updateContinuityState(entityId, sceneId, updates) {
    updateContinuity((continuity) => ({
      entities: continuity.entities.map((entity) =>
        entity.id === entityId
          ? {
              ...entity,
              sceneStates: entity.sceneStates.map((state) =>
                state.sceneId === sceneId ? { ...state, ...updates } : state,
              ),
            }
          : entity,
      ),
    }));
  }

  function syncContinuityAttachment(entityId, sceneId) {
    const currentStory = createCurrentStory();
    const scene = currentStory.scenes.find(
      (candidate) => candidate.id === sceneId,
    );
    const object = scene?.project.objects.find(
      (candidate) => candidate.id === entityId,
    );
    if (!object) {
      setProjectStatus('Add the tracked entity to this scene before syncing its attachment.');
      return;
    }
    updateContinuityState(entityId, sceneId, {
      attachment: object.attachment ?? null,
    });
  }

  function loadSceneIntoEditor(scene) {
    stopStoryPreview();
    stopPlayback();
    setObjects(scene.project.objects);
    setAssets(scene.project.assets ?? []);
    setCamera(scene.project.camera ?? createDefaultCamera(STAGE_WIDTH, STAGE_HEIGHT));
    setCameraStatus('');
    setSelectedAssetId(scene.project.assets?.[0]?.id ?? '');
    setDurationSeconds(scene.project.durationSeconds);
    setSelectedObjectId(null);
    setSelectedCharacterPartId(null);
    setCharacterPartEditing(false);
    setSelectedKeyframe(null);
    setInteractionPartnerId('');
    setWalkPathId('');
    setCurrentFrame(0);
    setAiPlanState(null);
    setIsRepairPreview(false);
    setAiProgress(null);
    setAiStatus('');
    setActionStatus('');
  }

  function updateSceneTransition(sceneId, field, value) {
    stopStoryPreview();
    try {
      const currentStory = createCurrentStory();
      const sceneIndex = currentStory.scenes.findIndex(
        (scene) => scene.id === sceneId,
      );
      if (sceneIndex < 0 || sceneIndex === currentStory.scenes.length - 1) {
        return;
      }

      const existing = normalizeSceneTransition(
        currentStory.scenes[sceneIndex].transitionToNext,
      );
      let nextTransition;
      if (field === 'type') {
        if (value === 'cut') {
          nextTransition = { type: 'cut' };
        } else if (value === 'fade') {
          nextTransition = {
            type: 'fade',
            durationFrames:
              existing.type === 'cut' ? FRAME_RATE : existing.durationFrames,
            color: existing.type === 'fade' ? existing.color : '#000000',
          };
        } else if (value === 'cross-dissolve') {
          nextTransition = {
            type: 'cross-dissolve',
            durationFrames:
              existing.type === 'cut' ? FRAME_RATE : existing.durationFrames,
          };
        } else {
          throw new Error(`Unsupported scene transition type "${value}".`);
        }
      } else if (field === 'duration') {
        const durationSeconds = Number(value);
        if (
          !Number.isFinite(durationSeconds) ||
          durationSeconds <= 0 ||
          durationSeconds > 600
        ) {
          throw new Error(
            'Transition duration must be greater than 0 and at most 600 seconds.',
          );
        }
        nextTransition = {
          ...existing,
          durationFrames: Math.round(
            durationSeconds * STORY_TRANSITION_FRAME_RATE,
          ),
        };
      } else if (field === 'color' && existing.type === 'fade') {
        nextTransition = { ...existing, color: value };
      } else {
        throw new Error('This transition setting cannot be changed.');
      }

      nextTransition = normalizeSceneTransition(nextTransition);
      setStory(
        updateStoryFrom(
          currentStory,
          currentStory.name,
          currentStory.scenes.map((scene) =>
            scene.id === sceneId
              ? { ...scene, transitionToNext: nextTransition }
              : scene,
          ),
          activeSceneId,
        ),
      );
      setStoryTransitionPlan(null);
      setTransitionAiStatus('');
      setProjectStatus(
        `Updated transition after ${currentStory.scenes[sceneIndex].name}`,
      );
    } catch (error) {
      setProjectStatus(`Transition update failed: ${error.message}`);
    }
  }

  async function generateStoryTransitionPlan(event) {
    event.preventDefault();
    if (!transitionPrompt.trim()) {
      setTransitionAiStatus('Describe the transition you want to create.');
      return;
    }
    stopStoryPreview();

    const baseStory = createCurrentStory();
    if (baseStory.scenes.length < 2) {
      setTransitionAiStatus(
        'Create at least two scenes before planning transitions.',
      );
      return;
    }
    const controller = new AbortController();
    aiAbortControllerRef.current = controller;
    setAiBusy(true);
    setStoryTransitionPlan(null);
    setTransitionAiStatus(
      'Asking the planner for story-level transition proposals…',
    );
    try {
      const response = await fetch('/api/generate-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'story_transition',
          prompt: transitionPrompt,
          storyContext: createStoryTransitionContext(baseStory),
        }),
        signal: controller.signal,
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(
          payload.error ?? `Transition plan request failed (${response.status}).`,
        );
      }
      const plan = validateStoryTransitionPlan(
        payload.plan,
        createStoryTransitionContext(baseStory),
      );
      setStoryTransitionPlan({
        plan,
        baseStoryJson: JSON.stringify(baseStory),
      });
      setTransitionAiStatus(
        plan.unsupportedCapabilities.length
          ? 'Transition plan validated. Review the boundary changes and listed limitations.'
          : 'Transition plan validated. Review it before applying.',
      );
    } catch (error) {
      if (aiAbortControllerRef.current === controller) {
        setTransitionAiStatus(
          error.name === 'AbortError'
            ? 'Transition planning cancelled. The storyboard was not changed.'
            : `Transition planning failed: ${error.message}`,
        );
      }
    } finally {
      if (aiAbortControllerRef.current === controller) {
        aiAbortControllerRef.current = null;
        setAiBusy(false);
      }
    }
  }

  function applyStoryTransitionPlan() {
    if (!storyTransitionPlan) return;
    try {
      stopStoryPreview();
      const currentStory = createCurrentStory();
      if (JSON.stringify(currentStory) !== storyTransitionPlan.baseStoryJson) {
        setStoryTransitionPlan(null);
        setTransitionAiStatus(
          'The storyboard changed after planning. Request a fresh transition proposal before applying it.',
        );
        return;
      }
      const plan = validateStoryTransitionPlan(
        storyTransitionPlan.plan,
        createStoryTransitionContext(currentStory),
      );
      const transitionsByScene = new Map(
        plan.operations.map((operation) => [
          operation.args.fromSceneId,
          operation.args.transition,
        ]),
      );
      setStory(
        updateStoryFrom(
          currentStory,
          currentStory.name,
          currentStory.scenes.map((scene) =>
            transitionsByScene.has(scene.id)
              ? {
                  ...scene,
                  transitionToNext: transitionsByScene.get(scene.id),
                }
              : scene,
          ),
          activeSceneId,
        ),
      );
      setStoryTransitionPlan(null);
      setTransitionAiStatus('Validated transition settings applied.');
    } catch (error) {
      setTransitionAiStatus(
        `Transition proposal could not be applied: ${error.message}`,
      );
    }
  }

  async function generateStoryGenerationPlan(event) {
    event.preventDefault();
    if (!storyGenerationPrompt.trim()) {
      setStoryGenerationStatus('Describe the story you want to storyboard.');
      return;
    }

    stopStoryPreview();
    const baseStory = createCurrentStory();
    const baseProject = createCurrentProject();
    const controller = new AbortController();
    aiAbortControllerRef.current = controller;
    setAiBusy(true);
    setStoryGenerationBusy(true);
    setStoryGenerationPlan(null);
    setStoryGenerationStatus('Planning scenes and validating continuity…');
    try {
      const response = await fetch('/api/generate-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'story_generation',
          prompt: storyGenerationPrompt,
          project: baseProject,
        }),
        signal: controller.signal,
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(
          payload.error ??
            `Story generation request failed (${response.status}).`,
        );
      }
      if (!payload.plan) {
        throw new Error('The planning service returned no storyboard proposal.');
      }
      const proposal = hydrateStoryGenerationProposal(
        payload.plan,
        baseProject.assets ?? [],
      );
      setStoryGenerationPlan({
        proposal,
        baseStoryJson: JSON.stringify(baseStory),
      });
      setStoryGenerationPreviewSceneId(proposal.story.scenes[0].id);
      setStoryGenerationStatus(
        proposal.clarifications.length || proposal.unsupportedCapabilities.length
          ? 'Storyboard proposal validated. Review the scenes, clarifications, and limitations before replacing the current storyboard.'
          : 'Storyboard proposal validated. Review and edit it before replacing the current storyboard.',
      );
    } catch (error) {
      if (aiAbortControllerRef.current === controller) {
        setStoryGenerationStatus(
          error.name === 'AbortError'
            ? 'Story generation cancelled. The storyboard was not changed.'
            : `Story generation failed: ${error.message}`,
        );
      }
    } finally {
      if (aiAbortControllerRef.current === controller) {
        aiAbortControllerRef.current = null;
        setAiBusy(false);
        setStoryGenerationBusy(false);
      }
    }
  }

  function updateStoryGenerationScene(sceneId, field, value) {
    if (!storyGenerationPlan) return;
    setStoryGenerationPlan((current) => {
      if (!current) return current;
      const scenes = current.proposal.story.scenes.map((scene) =>
        scene.id === sceneId ? { ...scene, [field]: value } : scene,
      );
      return {
        ...current,
        proposal: {
          ...current.proposal,
          story: { ...current.proposal.story, scenes },
        },
      };
    });
  }

  function updateStoryGenerationObject(sceneId, objectId, field, value) {
    if (!storyGenerationPlan) return;
    const editableTools = new Set([
      'add_character',
      'add_image_object',
      'add_object',
      'create_assembly',
      'create_template',
    ]);
    setStoryGenerationPlan((current) => {
      if (!current) return current;
      const scenes = current.proposal.story.scenes.map((scene) => {
        if (scene.id !== sceneId) return scene;
        return {
          ...scene,
          project: {
            ...scene.project,
            objects: scene.project.objects.map((object) =>
              object.id === objectId
                ? { ...object, [field]: value }
                : object,
            ),
          },
        };
      });
      const scenePlans = current.proposal.scenePlans.map((scenePlan) =>
        scenePlan.sceneId !== sceneId
          ? scenePlan
          : {
              ...scenePlan,
              operations: scenePlan.operations.map((operation) =>
                editableTools.has(operation.tool) &&
                operation.args.id === objectId &&
                Object.hasOwn(operation.args, field)
                  ? {
                      ...operation,
                      args: { ...operation.args, [field]: value },
                    }
                  : operation,
              ),
            },
      );
      return {
        ...current,
        proposal: {
          ...current.proposal,
          story: { ...current.proposal.story, scenes },
          scenePlans,
        },
      };
    });
  }

  function updateStoryGenerationTransition(sceneId, field, value) {
    if (!storyGenerationPlan) return;
    const scene = storyGenerationPlan.proposal.story.scenes.find(
      (candidate) => candidate.id === sceneId,
    );
    if (!scene) return;
    const existing = scene.transitionToNext;
    let transition = existing;
    if (field === 'type') {
      transition =
        value === 'cut'
          ? { type: 'cut' }
          : value === 'fade'
            ? {
                type: 'fade',
                durationFrames: existing.durationFrames ?? 30,
                color: existing.color ?? '#000000',
              }
            : {
                type: 'cross-dissolve',
                durationFrames: existing.durationFrames ?? 30,
              };
    } else if (field === 'duration') {
      const seconds = Number(value);
      if (Number.isFinite(seconds)) {
        transition = {
          ...existing,
          durationFrames: Math.round(
            seconds * STORY_TRANSITION_FRAME_RATE,
          ),
        };
      }
    } else if (field === 'color' && existing.type === 'fade') {
      transition = { ...existing, color: value };
    }
    updateStoryGenerationScene(sceneId, 'transitionToNext', transition);
  }

  function discardStoryGenerationPlan() {
    setStoryGenerationPlan(null);
    setStoryGenerationStatus(
      'Storyboard proposal discarded. The current storyboard was not changed.',
    );
  }

  function cancelStoryGeneration() {
    if (!storyGenerationBusy) return;
    aiAbortControllerRef.current?.abort();
    setStoryGenerationPlan(null);
    setStoryGenerationStatus(
      'Story generation cancelled. The storyboard was not changed.',
    );
    setAiBusy(false);
    setStoryGenerationBusy(false);
  }

  function applyStoryGenerationPlan() {
    if (!storyGenerationPlan || !storyGenerationValidation?.proposal) {
      setStoryGenerationStatus(
        `Storyboard proposal cannot be applied${storyGenerationValidation?.error ? `: ${storyGenerationValidation.error}` : '.'}`,
      );
      return;
    }
    const currentStory = createCurrentStory();
    try {
      const application = confirmAndApplyStoryGenerationProposal({
        proposal: storyGenerationPlan.proposal,
        currentStory,
        baseStoryJson: storyGenerationPlan.baseStoryJson,
        confirmApply: () =>
          window.confirm(
            'Replace the current storyboard with this reviewed proposal? This replaces all existing scenes and their content.',
          ),
        applyStory: (nextStory) => {
          const activeScene = nextStory.scenes.find(
            (scene) => scene.id === nextStory.activeSceneId,
          );
          if (!activeScene) {
            throw new Error('The proposal has no active scene.');
          }
          stopPlayback();
          setStory(nextStory);
          setActiveSceneId(activeScene.id);
          setSceneNameDrafts({});
          setObjects(activeScene.project.objects);
          setAssets(activeScene.project.assets ?? []);
          setCamera(
            activeScene.project.camera ??
              createDefaultCamera(
                activeScene.project.width,
                activeScene.project.height,
              ),
          );
          setSelectedAssetId(activeScene.project.assets?.[0]?.id ?? '');
          setProjectName(nextStory.name);
          setDurationSeconds(activeScene.project.durationSeconds);
          setSelectedObjectId(null);
          setSelectedCharacterPartId(null);
          setCharacterPartEditing(false);
          setSelectedKeyframe(null);
          setCurrentFrame(0);
          setAiPlanState(null);
          setIsRepairPreview(false);
          setAiProgress(null);
          setStoryTransitionPlan(null);
          setTransitionAiStatus('');
          setStoryGenerationPlan(null);
        },
      });
      if (application.status === 'stale') {
        setStoryGenerationPlan(null);
        setStoryGenerationStatus(
          'The storyboard changed after planning. Request a fresh proposal before applying it.',
        );
        return;
      }
      if (application.status === 'cancelled') return;
      setStoryGenerationStatus(
        `Reviewed storyboard applied: ${storyGenerationPlan.proposal.story.scenes.length} scenes replaced the previous storyboard.`,
      );
      setProjectStatus('Generated storyboard applied and autosaved locally');
    } catch (error) {
      setStoryGenerationStatus(
        `Storyboard proposal could not be applied: ${error.message}`,
      );
    }
  }

  function selectScene(sceneId) {
    stopStoryPreview();
    if (sceneId === activeSceneId) return;
    const scene = story.scenes.find((item) => item.id === sceneId);
    if (!scene) {
      setProjectStatus(`Could not select missing scene "${sceneId}".`);
      return;
    }

    try {
      setStory((current) =>
        createStoryWithActiveProject(
          current,
          activeSceneId,
          createCurrentProject(),
          sceneId,
        ),
      );
      setActiveSceneId(sceneId);
      loadSceneIntoEditor(scene);
      setProjectStatus(`Selected ${scene.name}`);
    } catch (error) {
      setProjectStatus(`Scene selection failed: ${error.message}`);
    }
  }

  function addScene() {
    stopStoryPreview();
    try {
      const id = createSceneId();
      const scene = createStoryScene(
        id,
        `Scene ${story.scenes.length + 1}`,
        createEmptySceneProject(projectName),
      );
      setStory((current) => {
        const currentStory = createCurrentStory(current);
        return updateStoryFrom(
          currentStory,
          projectName,
          [...currentStory.scenes, scene],
          id,
        );
      });
      setActiveSceneId(id);
      loadSceneIntoEditor(scene);
      setProjectStatus(`Created ${scene.name}`);
    } catch (error) {
      setProjectStatus(`Scene creation failed: ${error.message}`);
    }
  }

  function duplicateActiveScene() {
    stopStoryPreview();
    if (story.scenes.length >= 100) {
      setProjectStatus('A story cannot contain more than 100 scenes.');
      return;
    }
    try {
      const activeScene = story.scenes.find(
        (scene) => scene.id === activeSceneId,
      );
      if (!activeScene) throw new Error('The active scene no longer exists.');
      const duplicate = createStoryScene(
        createSceneId(),
        `${activeScene.name} copy`.slice(0, 100),
        createCurrentProject(),
      );
      setStory((current) => {
        const currentStory = createCurrentStory(current);
        const duplicateStates = currentStory.continuity.entities.map((entity) => {
          const sourceState = entity.sceneStates.find(
            (state) => state.sceneId === activeSceneId,
          );
          const copiedObject = duplicate.project.objects.find(
            (object) => object.id === entity.id,
          );
          return sourceState && copiedObject
            ? {
                ...entity,
                sceneStates: [
                  ...entity.sceneStates,
                  {
                    ...sourceState,
                    sceneId: duplicate.id,
                  },
                ],
              }
            : entity;
        });
        return createStory(
          projectName,
          [...currentStory.scenes, duplicate],
          duplicate.id,
          { entities: duplicateStates },
        );
      });
      setActiveSceneId(duplicate.id);
      loadSceneIntoEditor(duplicate);
      setProjectStatus(`Duplicated ${activeScene.name}`);
    } catch (error) {
      setProjectStatus(`Scene duplication failed: ${error.message}`);
    }
  }

  function commitSceneName(sceneId, value) {
    const name = value.trim();
    if (!name || name.length > 100) {
      setProjectStatus('Scene names must contain 1 to 100 characters.');
      setSceneNameDrafts((drafts) => {
        const nextDrafts = { ...drafts };
        delete nextDrafts[sceneId];
        return nextDrafts;
      });
      return;
    }
    try {
      setStory((current) =>
        updateStoryFrom(
          current,
          projectName,
          current.scenes.map((scene) =>
            scene.id === sceneId ? { ...scene, name } : scene,
          ),
          activeSceneId,
        ),
      );
      setSceneNameDrafts((drafts) => {
        const nextDrafts = { ...drafts };
        delete nextDrafts[sceneId];
        return nextDrafts;
      });
      setProjectStatus(`Renamed scene to ${name}`);
    } catch (error) {
      setProjectStatus(`Scene rename failed: ${error.message}`);
    }
  }

  function moveScene(sceneId, offset) {
    stopStoryPreview();
    try {
      setStory((current) =>
        updateStoryFrom(
          current,
          projectName,
          moveStoryScene(current.scenes, sceneId, offset),
          activeSceneId,
        ),
      );
    } catch (error) {
      setProjectStatus(`Scene reorder failed: ${error.message}`);
    }
  }

  function deleteScene(sceneId) {
    stopStoryPreview();
    if (story.scenes.length === 1) {
      setProjectStatus('A story must keep at least one scene.');
      return;
    }
    const sceneToDelete = story.scenes.find((scene) => scene.id === sceneId);
    if (!sceneToDelete) return;
    if (!window.confirm(`Delete "${sceneToDelete.name}"? This cannot be undone.`)) {
      return;
    }

    if (sceneId !== activeSceneId) {
      setStory((current) => {
        const currentStory = createCurrentStory(current);
        const remainingScenes = currentStory.scenes.filter(
          (scene) => scene.id !== sceneId,
        );
        const continuity = {
          entities: currentStory.continuity.entities
            .map((entity) => ({
              ...entity,
              sceneStates: entity.sceneStates.filter(
                (state) => state.sceneId !== sceneId,
              ),
            }))
            .filter((entity) => entity.sceneStates.length > 0),
        };
        return createStory(
          projectName,
          remainingScenes,
          activeSceneId,
          continuity,
        );
      });
      setProjectStatus(`Deleted ${sceneToDelete.name}`);
      return;
    }

    const deletedIndex = story.scenes.findIndex(
      (scene) => scene.id === sceneId,
    );
    const remainingScenes = story.scenes.filter(
      (scene) => scene.id !== sceneId,
    );
    const nextActiveScene =
      remainingScenes[Math.min(deletedIndex, remainingScenes.length - 1)];
    setStory((current) => {
      const currentStory = createCurrentStory(current);
      const remainingScenes = currentStory.scenes.filter(
        (scene) => scene.id !== sceneId,
      );
      const continuity = {
        entities: currentStory.continuity.entities
          .map((entity) => ({
            ...entity,
            sceneStates: entity.sceneStates.filter(
              (state) => state.sceneId !== sceneId,
            ),
          }))
          .filter((entity) => entity.sceneStates.length > 0),
      };
      return createStory(
        projectName,
        remainingScenes,
        nextActiveScene.id,
        continuity,
      );
    });
    setActiveSceneId(nextActiveScene.id);
    loadSceneIntoEditor(nextActiveScene);
    setProjectStatus(`Deleted ${sceneToDelete.name}`);
  }

  useEffect(() => {
    setPathPointsDraft(
      selectedAssemblyComponent?.type === 'path'
        ? selectedAssemblyComponent.points.join(', ')
        : null,
    );
  }, [selectedObjectId, selectedAssemblyComponent?.id]);

  useEffect(() => {
    const transformer = transformerRef.current;
    if (!transformer) return;

    const selectedObjectData = objects.find(
      (object) => object.id === selectedObjectId,
    );
    const editingCharacterPart =
      characterPartEditing && selectedObjectData?.type === 'character';
    const editingAssemblyComponent =
      assemblyComponentEditing && selectedObjectData?.type === 'assembly';
    const selectedNode = editingCharacterPart
      ? selectedCharacterPartRef.current
      : editingAssemblyComponent
        ? selectedAssemblyComponentRef.current
        : objectRefs.current.get(selectedObjectId);
    transformer.nodes(selectedNode ? [selectedNode] : []);
    transformer.getLayer()?.batchDraw();
  }, [
    objects,
    selectedObjectId,
    selectedCharacterPartId,
    loadedAssetImages,
    characterPartEditing,
    assemblyComponentEditing,
  ]);

  useEffect(() => {
    const workspace = workspaceRef.current;
    if (!workspace) return undefined;

    const resizeObserver = new ResizeObserver(([entry]) => {
      const { width, height } = entry.contentRect;
      setStageScale(Math.min(width / STAGE_WIDTH, height / STAGE_HEIGHT, 1));
    });

    resizeObserver.observe(workspace);
    return () => resizeObserver.disconnect();
  }, []);

  useEffect(
    () => () => {
      playbackRef.current.active = false;
      storyPlaybackRef.current.active = false;
      if (playbackRef.current.frameRequestId !== null) {
        cancelAnimationFrame(playbackRef.current.frameRequestId);
      }
      if (storyPlaybackRef.current.frameRequestId !== null) {
        cancelAnimationFrame(storyPlaybackRef.current.frameRequestId);
      }
    },
    [],
  );

  useEffect(() => {
    let cancelled = false;
    Promise.all(
      displayedAssets.map(
        (asset) =>
          new Promise((resolve, reject) => {
            const cached = assetImageCacheRef.current.get(asset.id);
            if (cached?.dataUrl === asset.dataUrl && cached.image.complete) {
              resolve([asset.id, cached.image]);
              return;
            }
            const image = new Image();
            image.onload = () => {
              assetImageCacheRef.current.set(asset.id, {
                dataUrl: asset.dataUrl,
                image,
              });
              resolve([asset.id, image]);
            };
            image.onerror = () =>
              reject(new Error(`Could not load artwork "${asset.name}".`));
            image.src = asset.dataUrl;
          }),
      ),
    )
      .then((entries) => {
        if (!cancelled) setLoadedAssetImages(Object.fromEntries(entries));
      })
      .catch((error) => {
        if (!cancelled) {
          setProjectStatus(`Artwork loading failed: ${error.message}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [displayedAssets]);

  useEffect(() => {
    let cancelled = false;
    const sceneAssets = story.scenes.flatMap((scene) =>
      (scene.project.assets ?? []).map((asset) => ({
        sceneId: scene.id,
        asset,
      })),
    );
    Promise.all(
      sceneAssets.map(
        ({ sceneId, asset }) =>
          new Promise((resolve, reject) => {
            const cacheKey = `${sceneId}\u0000${asset.id}`;
            const cached = storyAssetImageCacheRef.current.get(cacheKey);
            if (cached?.dataUrl === asset.dataUrl && cached.image.complete) {
              resolve([sceneId, asset.id, cached.image]);
              return;
            }
            const image = new Image();
            image.onload = () => {
              storyAssetImageCacheRef.current.set(cacheKey, {
                dataUrl: asset.dataUrl,
                image,
              });
              resolve([sceneId, asset.id, image]);
            };
            image.onerror = () =>
              reject(
                new Error(
                  `Could not load artwork "${asset.name}" in ${sceneId}.`,
                ),
              );
            image.src = asset.dataUrl;
          }),
      ),
    )
      .then((entries) => {
        if (cancelled) return;
        const imagesByScene = {};
        for (const [sceneId, assetId, image] of entries) {
          imagesByScene[sceneId] ??= {};
          imagesByScene[sceneId][assetId] = image;
        }
        setStorySceneAssetImages(imagesByScene);
      })
      .catch((error) => {
        if (!cancelled) {
          setProjectStatus(`Story preview artwork loading failed: ${error.message}`);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [story.scenes]);

  useEffect(() => {
    if (!hasMountedAutosave.current) {
      hasMountedAutosave.current = true;
      return;
    }

    try {
      localStorage.setItem(
        AUTOSAVE_KEY,
        JSON.stringify(createCurrentStory()),
      );
      setProjectStatus('Autosaved locally');
    } catch (error) {
      setProjectStatus(`Autosave failed: ${error.message}`);
    }
  }, [objects, assets, camera, projectName, durationSeconds, story, activeSceneId]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (event.key !== 'Delete' && event.key !== 'Backspace') return;

      const target = event.target;
      const tagName = target?.tagName?.toLowerCase();
      if (
        tagName === 'input' ||
        tagName === 'textarea' ||
        target?.isContentEditable
      ) {
        return;
      }

      if (selectedKeyframe) {
        event.preventDefault();
        deleteSelectedKeyframe();
        return;
      }

      if (!selectedObjectId) return;

      event.preventDefault();
      setObjects((currentObjects) =>
        currentObjects.filter((object) => object.id !== selectedObjectId),
      );
      setSelectedObjectId(null);
      setSelectedKeyframe(null);
      setCharacterPartEditing(false);
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedKeyframe, selectedObjectId]);

  function addObject(type) {
    const offset = (objects.length % 8) * 24;
    const common = {
      id: createObjectId(),
      type,
      x: type === 'circle' ? 640 + offset : 500 + offset,
      y: type === 'circle' ? 360 + offset : 276 + offset,
      rotation: 0,
      fill:
        type === 'circle'
          ? '#f2aa4c'
          : type === 'text'
            ? '#20242d'
            : '#5b8def',
    };
    const object =
      type === 'rectangle'
        ? { ...common, width: 280, height: 168 }
        : type === 'circle'
          ? { ...common, radius: 92 }
          : {
              ...common,
              x: 500 + offset,
              y: 276 + offset,
              text: 'Text',
              width: 300,
              fontSize: 48,
              align: 'left',
            };

    setObjects((currentObjects) => [...currentObjects, object]);
    // console.log("object id : ",object.id);
    // console.log("object : ",object);
    setSelectedObjectId(object.id);
    setSelectedCharacterPartId(null);
    setCharacterPartEditing(false);
    setSelectedKeyframe(null);
    console.log("After object ",object.id," objects : ",object," selectObjectId : ",selectedObjectId);
  }

  function addArtworkToStage(assetId) {
    const asset = assets.find((item) => item.id === assetId);
    if (!asset) {
      setProjectStatus('Could not add artwork: select an imported asset first.');
      return;
    }
    const scale = Math.min(1, 480 / Math.max(asset.width, asset.height));
    const width = Math.max(1, Math.round(asset.width * scale));
    const height = Math.max(1, Math.round(asset.height * scale));
    const object = {
      id: createObjectId(),
      type: 'image',
      assetId: asset.id,
      name: asset.name,
      x: Math.round(
        STAGE_WIDTH / 2 + ((asset.origin?.x ?? 0) - 0.5) * width,
      ),
      y: Math.round(
        STAGE_HEIGHT / 2 + ((asset.origin?.y ?? 0) - 0.5) * height,
      ),
      width,
      height,
      rotation: 0,
      originX: asset.origin?.x ?? 0,
      originY: asset.origin?.y ?? 0,
    };
    setObjects((currentObjects) => [...currentObjects, object]);
    setSelectedObjectId(object.id);
    setSelectedCharacterPartId(null);
    setCharacterPartEditing(false);
    setAssemblyComponentEditing(false);
    setSelectedKeyframe(null);
  }

  function createArtworkImageObject(asset) {
    const scale = Math.min(1, 480 / Math.max(asset.width, asset.height));
    const width = Math.max(1, Math.round(asset.width * scale));
    const height = Math.max(1, Math.round(asset.height * scale));
    return {
      id: createObjectId(),
      type: 'image',
      assetId: asset.id,
      name: asset.name,
      x: STAGE_WIDTH / 2 + ((asset.origin?.x ?? 0.5) - 0.5) * width,
      y: STAGE_HEIGHT / 2 + ((asset.origin?.y ?? 0.5) - 0.5) * height,
      width,
      height,
      rotation: 0,
      originX: asset.origin?.x ?? 0.5,
      originY: asset.origin?.y ?? 0.5,
    };
  }

  function updatePendingArtworkImport(value) {
    pendingArtworkImportRef.current = value;
    setPendingArtworkImport(value);
  }

  async function prepareArtworkImportEntries(files, { inspectRaster = false } = {}) {
    if (assets.length + files.length > 100) {
      throw new Error('A project can contain at most 100 imported artwork assets.');
    }
    const entries = [];
    let totalBytes = assets.reduce(
      (total, asset) => total + getAssetByteLength(asset.dataUrl),
      0,
    );
    for (const file of files) {
      const asset = await importArtworkFile(
        file,
        `asset-${crypto.randomUUID()}`,
      );
      totalBytes += asset.byteLength;
      if (totalBytes > MAX_TOTAL_ARTWORK_BYTES) {
        throw new Error('Project artwork assets cannot exceed 8 MB combined.');
      }
      let assembly = null;
      let diagnostic = '';
      let quality = null;
      let rasterMetadata = null;
      if (asset.mimeType === 'image/svg+xml') {
        const source = new TextDecoder().decode(
          decodeAssetSource(asset.dataUrl, asset.mimeType),
        );
        try {
          assembly = convertSvgToAssembly(source, {
            assemblyId: createObjectId(),
            name: asset.name.replace(/\.[^.]+$/, ''),
            width: asset.width,
            height: asset.height,
            stageWidth: STAGE_WIDTH,
            stageHeight: STAGE_HEIGHT,
          });
          assembly.sourceAssetId = asset.id;
          asset.editableParts = assembly.components
            .slice(1)
            .map((component) => component.id);
        } catch (error) {
          if (!(error instanceof SvgConversionError)) throw error;
          diagnostic = error.message;
        }
        quality = analyzeSvgArtwork(source, {
          assembly,
          conversionError: diagnostic,
          width: asset.width,
          height: asset.height,
        });
      } else if (inspectRaster) {
        rasterMetadata = inspectRasterArtwork(
          decodeAssetSource(asset.dataUrl, asset.mimeType),
          asset.mimeType,
        );
        if (
          rasterMetadata.width !== asset.width ||
          rasterMetadata.height !== asset.height
        ) {
          throw new Error('Raster artwork dimensions do not match the decoded image.');
        }
      }
      entries.push({ asset, assembly, diagnostic, quality, rasterMetadata });
    }
    return entries;
  }

  async function importArtwork(event) {
    const files = Array.from(event.currentTarget.files ?? []);
    event.currentTarget.value = '';
    if (files.length === 0) return;
    try {
      const entries = await prepareArtworkImportEntries(files);
      updatePendingArtworkImport({ entries });
      setProjectStatus('Review the artwork import. The project is unchanged until you apply it.');
    } catch (error) {
      setProjectStatus(
        `Artwork import failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  async function generateCustomArtwork(event) {
    event.preventDefault();
    if (!artworkGenerationPrompt.trim()) {
      setArtworkGenerationStatus('Describe the character or object to create.');
      return;
    }
    const controller = new AbortController();
    artworkGenerationAbortControllerRef.current = controller;
    setArtworkGenerationBusy(true);
    const format = artworkGenerationFormat;
    setArtworkGenerationStatus(`Generating original ${format.toUpperCase()} artwork…`);
    try {
      const response = await fetch('/api/generate-artwork', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt: artworkGenerationPrompt, format }),
        signal: controller.signal,
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(
          payload.error ?? `Artwork generation failed (${response.status}).`,
        );
      }
      const artwork = payload?.artwork;
      if (!artwork || artwork.format !== format || !Array.isArray(artwork.limitations)) {
        throw new Error('The artwork service returned an invalid proposal.');
      }
      if (
        typeof artwork.name !== 'string' ||
        typeof artwork.description !== 'string' ||
        artwork.limitations.some((item) => typeof item !== 'string')
      ) {
        throw new Error('The artwork service returned invalid artwork metadata.');
      }
      if (controller.signal.aborted) {
        const error = new Error('Artwork generation was cancelled.');
        error.name = 'AbortError';
        throw error;
      }
      const safeName =
        artwork.name
          .replace(/[\u0000-\u001f<>:"/\\|?*]+/g, ' ')
          .trim()
          .slice(0, 90) || 'Generated artwork';
      let file;
      let rasterMetadata = null;
      if (format === 'svg') {
        if (typeof artwork.svg !== 'string') {
          throw new Error('The artwork service returned invalid SVG data.');
        }
        file = new File([artwork.svg], `${safeName}.svg`, {
          type: 'image/svg+xml',
        });
      } else {
        const mimeType = `image/${format}`;
        if (
          artwork.mimeType !== mimeType ||
          typeof artwork.base64 !== 'string' ||
          typeof artwork.width !== 'number' ||
          typeof artwork.height !== 'number' ||
          typeof artwork.hasTransparency !== 'boolean'
        ) {
          throw new Error('The artwork service returned invalid raster data.');
        }
        let binary;
        try {
          binary = atob(artwork.base64);
        } catch {
          throw new Error('The artwork service returned malformed base64 image data.');
        }
        const bytes = Uint8Array.from(binary, (character) =>
          character.charCodeAt(0),
        );
        rasterMetadata = inspectRasterArtwork(bytes, mimeType);
        if (
          rasterMetadata.width !== artwork.width ||
          rasterMetadata.height !== artwork.height ||
          rasterMetadata.hasTransparency !== artwork.hasTransparency
        ) {
          throw new Error('The artwork service returned inconsistent raster metadata.');
        }
        file = new File([bytes], `${safeName}.${format}`, { type: mimeType });
      }
      const entries = await prepareArtworkImportEntries(
        [file],
        { inspectRaster: format !== 'svg' },
      );
      if (controller.signal.aborted) {
        const error = new Error('Artwork generation was cancelled.');
        error.name = 'AbortError';
        throw error;
      }
      parseProject(
        JSON.stringify(
          createProject(
            [
              ...objects,
              ...entries.map(
                ({ asset, assembly }) =>
                  assembly ?? createArtworkImageObject(asset),
              ),
            ],
            projectName,
            durationSeconds,
            [...assets, ...entries.map(({ asset }) => asset)],
            camera,
          ),
        ),
      );
      updatePendingArtworkImport({
        entries,
        generation: {
          description: artwork.description,
          limitations: artwork.limitations,
          format,
        },
      });
      setArtworkGenerationOpen(false);
      setArtworkGenerationStatus('');
      setProjectStatus(
        `Generated ${format.toUpperCase()} artwork passed project validation. Review it before applying.`,
      );
    } catch (error) {
      const message =
        error.name === 'AbortError'
          ? 'Artwork generation canceled; the project was not changed.'
          : `Artwork generation failed; the project was not changed: ${error.message}`;
      setArtworkGenerationStatus(message);
      setProjectStatus(message);
    } finally {
      if (artworkGenerationAbortControllerRef.current === controller) {
        artworkGenerationAbortControllerRef.current = null;
        setArtworkGenerationBusy(false);
      }
    }
  }

  function cancelCustomArtworkGeneration() {
    artworkGenerationAbortControllerRef.current?.abort();
    setArtworkGenerationOpen(false);
    setArtworkGenerationBusy(false);
    setProjectStatus('Artwork generation canceled; the project was not changed.');
  }

  function cancelArtworkImport() {
    updatePendingArtworkImport(null);
    setProjectStatus('Artwork import canceled; the project was not changed.');
  }

  async function previewArtworkRepair(entryIndex) {
    const importSnapshot = pendingArtworkImportRef.current;
    if (!importSnapshot) return;
    const entry = importSnapshot.entries[entryIndex];
    if (!entry?.quality?.repairPreview || entry.originalEntry) return;
    try {
      const sourceName = entry.asset.name.replace(/\.[^.]+$/, '');
      const repairedFile = new File(
        [entry.quality.repairPreview.source],
        `${sourceName}-repaired.svg`,
        { type: 'image/svg+xml' },
      );
      const [repairedEntry] = await prepareArtworkImportEntries([repairedFile]);
      if (pendingArtworkImportRef.current !== importSnapshot) return;
      const entries = importSnapshot.entries.map((current, index) =>
        index === entryIndex
          ? {
              ...repairedEntry,
              originalAsset: entry.asset,
              originalEntry: entry,
            }
          : current,
      );
      const importedAssets = entries.flatMap(({ asset, originalAsset }) =>
        originalAsset ? [originalAsset, asset] : [asset],
      );
      const importedObjects = entries.map(
        ({ asset, assembly }) => assembly ?? createArtworkImageObject(asset),
      );
      parseProject(
        JSON.stringify(
          createProject(
            [...objects, ...importedObjects],
            projectName,
            durationSeconds,
            [...assets, ...importedAssets],
            camera,
          ),
        ),
      );
      updatePendingArtworkImport({ ...importSnapshot, entries });
      setProjectStatus(
        'Safe-repair preview is ready. The original SVG will be preserved if you apply the import.',
      );
    } catch (error) {
      setProjectStatus(
        `Artwork repair preview could not be prepared: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  function useOriginalArtwork(entryIndex) {
    const importSnapshot = pendingArtworkImportRef.current;
    if (!importSnapshot) return;
    const entry = importSnapshot.entries[entryIndex];
    if (!entry?.originalEntry) return;
    const entries = importSnapshot.entries.map((current, index) =>
      index === entryIndex ? entry.originalEntry : current,
    );
    updatePendingArtworkImport({ ...importSnapshot, entries });
    setProjectStatus('Showing the original artwork; no project changes have been made.');
  }

  function applyArtworkImport() {
    if (!pendingArtworkImport) return;
    try {
      const importedAssets = pendingArtworkImport.entries.flatMap(
        ({ asset, originalAsset }) =>
          originalAsset ? [originalAsset, asset] : [asset],
      );
      const importedObjects = pendingArtworkImport.entries.map(
        ({ asset, assembly }) => assembly ?? createArtworkImageObject(asset),
      );
      const normalizedProject = parseProject(
        JSON.stringify(
          createProject(
            [...objects, ...importedObjects],
            projectName,
            durationSeconds,
            [...assets, ...importedAssets],
            camera,
          ),
        ),
      );
      setAssets(normalizedProject.assets);
      setObjects(normalizedProject.objects);
      setSelectedAssetId(
        pendingArtworkImport.entries[0]?.asset.id ?? importedAssets[0]?.id ?? '',
      );
      setSelectedObjectId(importedObjects[0]?.id ?? null);
      setSelectedCharacterPartId(
        importedObjects[0]?.type === 'assembly'
          ? importedObjects[0].components[0]?.id ?? null
          : null,
      );
      setCharacterPartEditing(false);
      setAssemblyComponentEditing(false);
      setSelectedKeyframe(null);
      updatePendingArtworkImport(null);
      setProjectStatus(
        `Added ${importedObjects.length} artwork object${importedObjects.length === 1 ? '' : 's'} to the project${pendingArtworkImport.entries.some((entry) => entry.originalAsset) ? ' and preserved the original artwork' : ''}.`,
      );
    } catch (error) {
      setProjectStatus(
        `Artwork import could not be applied: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  }

  function addCharacter() {
    const number =
      objects.filter((object) => object.type === 'character').length + 1;
    const character = createCharacter(
      createObjectId(),
      STAGE_WIDTH / 2,
      STAGE_HEIGHT / 2,
      `Character ${number}`,
    );
    setObjects((currentObjects) => [...currentObjects, character]);
    setSelectedObjectId(character.id);
    setSelectedCharacterPartId(
      character.parts.find((part) => part.parentId === null)?.id ??
        character.parts[0]?.id,
    );
    setCharacterPartEditing(false);
    setSelectedKeyframe(null);
  }

  function selectCharacterPart(characterId, partId) {
    setSelectedObjectId(characterId);
    setSelectedCharacterPartId(partId);
    setSelectedKeyframe(null);
  }

  function updateCharacterPart(partId, patch, characterId = selectedObjectId) {
    if (!characterId) return;
    setObjects((currentObjects) =>
      currentObjects.map((object) =>
        object.id === characterId && object.type === 'character'
          ? {
              ...object,
              parts: object.parts.map((part) =>
                part.id === partId
                  ? Object.entries(patch).reduce(
                      (updatedPart, [property, value]) => {
                        const nextPart = { ...updatedPart, [property]: value };
                        return updatedPart.keyframes?.[property]?.length
                          ? addOrUpdateKeyframe(
                              nextPart,
                              property,
                              currentFrame,
                              value,
                            )
                          : nextPart;
                      },
                      part,
                    )
                  : part,
              ),
            }
          : object,
      ),
    );
  }

  function addJointKeyframe() {
    if (!selectedObject || !['character', 'assembly'].includes(selectedObject.type)) return;
    const target = selectedObject.type === 'character'
      ? selectedCharacterPart
      : selectedAssemblyComponent;
    if (!target) return;
    const partId = target.id;
    const value = target.rotation ?? 0;
    setObjects((currentObjects) => currentObjects.map((object) =>
      object.id === selectedObject.id
        ? updateAnimationTarget(object, partId, (part) =>
            addOrUpdateKeyframe(part, 'rotation', currentFrame, value),
          )
        : object));
    setSelectedKeyframe({
      objectId: selectedObject.id,
      partId,
      property: 'rotation',
      frame: currentFrame,
    });
  }

  function addKeyframe() {
    if (!selectedObjectData) return;
    const characterPartTarget =
      characterPartEditing && selectedObjectData.type === 'character'
        ? selectedCharacterPart
        : null;
    const partId = characterPartTarget?.id ?? null;
    const target = characterPartTarget ?? selectedObjectData;
    const value = target[selectedAnimatedProperty] ??
      (['opacity', 'scaleX', 'scaleY'].includes(selectedAnimatedProperty) ? 1 : 0);
    setObjects((currentObjects) => currentObjects.map((object) =>
      object.id === selectedObjectData.id
        ? updateAnimationTarget(object, partId, (animationTarget) =>
            addOrUpdateKeyframe(
              animationTarget,
              selectedAnimatedProperty,
              currentFrame,
              value,
            ),
          )
        : object));
    setSelectedKeyframe({
      objectId: selectedObjectData.id,
      ...(partId ? { partId } : {}),
      property: selectedAnimatedProperty,
      frame: currentFrame,
    });
  }

  function updateAssemblyComponent(componentId, patch) {
    if (!selectedObjectData || selectedObjectData.type !== 'assembly') return;
    setObjects((currentObjects) => currentObjects.map((object) =>
      object.id === selectedObjectData.id
        ? {
            ...object,
            components: object.components.map((component) => {
              if (component.id !== componentId) return component;
              let updated = { ...component, ...patch };
              for (const [property, value] of Object.entries(patch)) {
                if (component.keyframes?.[property]?.length) {
                  updated = addOrUpdateKeyframe(updated, property, currentFrame, value);
                }
              }
              return updated;
            }),
          }
        : object));
  }

  // function applySelectedCharacterAction() {
  //   if (!selectedObject || selectedObject.type !== 'character') {
  //     setActionStatus('Select a character before applying an action.');
  //     return;
  //   }

  //   const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
  //   const durationFrames = Math.round(
  //     Number(actionDurationSeconds) * FRAME_RATE,
  //   );
  //   if (
  //     !Number.isFinite(startFrame) ||
  //     startFrame < 0 ||
  //     !Number.isFinite(durationFrames) ||
  //     durationFrames < 1 ||
  //     startFrame + durationFrames > totalFrames
  //   ) {
  //     setActionStatus(
  //       `Choose a start time and duration that fit within the ${durationSeconds}-second timeline.`,
  //     );
  //     return;
  //   }

  //   try {
  //     const plan = createCharacterActionPlan(
  //       selectedObjectData,
  //       selectedAction,
  //       startFrame,
  //       durationFrames,
  //       actionLoops,
  //     );
  //     const result = applyCharacterAction(selectedObjectData, plan, {
  //       replaceExisting: replaceActionKeyframes,
  //     });
  //     pausePlayback();
  //     setObjects((currentObjects) =>
  //       currentObjects.map((object) =>
  //         object.id === selectedObject.id ? result.character : object,
  //       ),
  //     );
  //     const firstPartId = plan[0]?.partId ?? null;
  //     setSelectedCharacterPartId(firstPartId);
  //     setSelectedKeyframe(null);
  //     setCurrentFrame(startFrame);
  //     setActionStatus(
  //       `${selectedAction[0].toUpperCase()}${selectedAction.slice(1)} applied: ${plan.length} joint keyframes added${result.replacedKeyframes ? `; ${result.replacedKeyframes} overlapping keys replaced` : ''}.`,
  //     );
  //   } catch (error) {
  //     setActionStatus(error.message);
  //   }
  // }

  function applySelectedSynchronizedWalk() {
    if (!selectedObjectData || selectedObjectData.type !== 'character') {
      setActionStatus('Select a character before applying synchronized walking.');
      return;
    }
    const pathAssembly = objects.find(
      (object) =>
        object.type === 'assembly' &&
        object.id === walkPathId &&
        object.components.some((component) => component.type === 'path'),
    ) ?? objects.find(
      (object) =>
        object.type === 'assembly' &&
        object.components.some((component) => component.type === 'path'),
    );
    const pathComponent = pathAssembly?.components.find(
      (component) => component.type === 'path',
    );
    if (!pathAssembly || !pathComponent) {
      setActionStatus('Add or select an editable path assembly first.');
      return;
    }
    const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
    const durationFrames = Math.round(Number(actionDurationSeconds) * FRAME_RATE);
    try {
      const result = executeAnimationTool(
        createCurrentProject(),
        'walk_path',
        {
          characterId: selectedObjectData.id,
          pathObjectId: pathAssembly.id,
          pathComponentId: pathComponent.id,
          startFrame,
          endFrame: startFrame + durationFrames,
          easing: walkEasing,
          strideLength: Number(walkStrideLength),
          blendFrames: Math.min(6, Math.max(0, Math.round(durationFrames / 8))),
          replaceExisting: replaceActionKeyframes,
        },
      );
      if (!result.ok) throw new Error(result.error.message);
      pausePlayback();
      setObjects(result.project.objects);
      setCurrentFrame(startFrame);
      setSelectedKeyframe(null);
      setActionStatus(
        `Synchronized walk applied on ${pathAssembly.name}: ${result.result.walkKeyframeCount} joint keyframes; ${walkEasing} timing.`,
      );
    } catch (error) {
      setActionStatus(error.message);
    }
  }

  function applySelectedCharacterPose() {
    if (!selectedObjectData || selectedObjectData.type !== 'character') {
      setActionStatus('Select a character before applying a pose.');
      return;
    }
    const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
    const durationFrames = Math.round(Number(actionDurationSeconds) * FRAME_RATE);
    if (
      !Number.isInteger(startFrame) ||
      startFrame < 0 ||
      !Number.isInteger(durationFrames) ||
      durationFrames < 1 ||
      startFrame + durationFrames > totalFrames
    ) {
      setActionStatus('Choose pose timing that fits within the scene timeline.');
      return;
    }
    try {
      const plan = createCharacterPosePlan(
        selectedObjectData,
        selectedPose,
        startFrame,
        durationFrames,
      );
      const updatedCharacter = {
        ...selectedObjectData,
        parts: selectedObjectData.parts.map((part) => {
          const keyframes = plan.filter((keyframe) => keyframe.partId === part.id);
          return keyframes.reduce(
            (updated, keyframe) =>
              addOrUpdateKeyframe(
                updated,
                keyframe.property,
                keyframe.frame,
                keyframe.value,
                keyframe.easing ?? 'linear',
              ),
            part,
          );
        }),
      };
      pausePlayback();
      setObjects((currentObjects) =>
        currentObjects.map((object) =>
          object.id === selectedObjectData.id ? updatedCharacter : object,
        ),
      );
      setSelectedKeyframe(null);
      setCurrentFrame(startFrame);
      setActionStatus(
        `${selectedPose[0].toUpperCase()}${selectedPose.slice(1)} pose keyed: ${plan.length} editable joint keyframes.`,
      );
    } catch (error) {
      setActionStatus(error.message);
    }
  }

  function applySelectedCharacterGesture() {
    if (!selectedObjectData || selectedObjectData.type !== 'character') {
      setActionStatus('Select a character before applying a gesture.');
      return;
    }
    const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
    const durationFrames = Math.round(Number(actionDurationSeconds) * FRAME_RATE);
    if (!Number.isInteger(startFrame) || startFrame < 0 || !Number.isInteger(durationFrames) || durationFrames < 1 || startFrame + durationFrames > totalFrames) {
      setActionStatus('Choose gesture timing that fits within the scene timeline.');
      return;
    }
    try {
      const plan = createCharacterGesturePlan(
        selectedObjectData,
        selectedGesture,
        startFrame,
        durationFrames,
        { intensity: Number(gestureIntensity), easing: gestureEasing },
      );
      const result = applyCharacterAction(selectedObjectData, plan.keyframes, {
        replaceExisting: replaceActionKeyframes,
      });
      pausePlayback();
      setObjects((currentObjects) => currentObjects.map((object) =>
        object.id === selectedObjectData.id ? result.character : object));
      setSelectedKeyframe(null);
      setCurrentFrame(startFrame);
      setActionStatus(`${selectedGesture} gesture applied: ${plan.keyframes.length} editable joint keyframes${result.replacedKeyframes ? `; ${result.replacedKeyframes} overlapping keys replaced` : ''}.`);
    } catch (error) {
      setActionStatus(error.message);
    }
  }

  function applySelectedCharacterExpression() {
    if (!selectedObjectData || selectedObjectData.type !== 'character') {
      setActionStatus('Select a character before applying a facial expression.');
      return;
    }
    const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
    const durationFrames = Math.round(Number(actionDurationSeconds) * FRAME_RATE);
    if (!Number.isInteger(startFrame) || startFrame < 0 || !Number.isInteger(durationFrames) || durationFrames < 1 || startFrame + durationFrames > totalFrames) {
      setActionStatus('Choose expression timing that fits within the scene timeline.');
      return;
    }
    try {
      const plan = createCharacterEmotionPlan(selectedObjectData, selectedExpression, startFrame, durationFrames, {
        intensity: Number(expressionIntensity),
        easing: expressionEasing,
        syncBodyPose: syncExpressionBody,
      });
      const result = applyCharacterAction(selectedObjectData, plan.keyframes, {
        replaceExisting: replaceActionKeyframes,
      });
      pausePlayback();
      setObjects((currentObjects) => currentObjects.map((object) =>
        object.id === selectedObjectData.id ? result.character : object));
      setSelectedKeyframe(null);
      setCurrentFrame(startFrame);
      setActionStatus(`${selectedExpression[0].toUpperCase()}${selectedExpression.slice(1)} expression applied${plan.bodyPose ? ` with ${plan.bodyPose} body pose` : ''}: ${plan.keyframes.length} editable face/body keyframes.`);
    } catch (error) {
      setActionStatus(error.message);
    }
  }

  function queueSelectedCharacterEmotion() {
    const durationFrames = Math.round(Number(actionDurationSeconds) * FRAME_RATE);
    const holdFrames = Math.round(Number(emotionHoldSeconds) * FRAME_RATE);
    if (!Number.isInteger(durationFrames) || durationFrames < 1 || !Number.isInteger(holdFrames) || holdFrames < 0) {
      setActionStatus('Choose a valid emotion transition and hold duration.');
      return;
    }
    setEmotionSequence((steps) => [...steps, {
      expression: selectedExpression,
      durationFrames,
      holdFrames,
      intensity: Number(expressionIntensity),
      easing: expressionEasing,
      syncBodyPose: syncExpressionBody,
    }]);
  }

  function applySelectedCharacterEmotionSequence() {
    if (!selectedObjectData || selectedObjectData.type !== 'character') {
      setActionStatus('Select a character before applying an emotion sequence.');
      return;
    }
    if (emotionSequence.length === 0) {
      setActionStatus('Add at least one emotion transition to the sequence first.');
      return;
    }
    const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
    try {
      const plan = createCharacterEmotionSequencePlan(
        selectedObjectData,
        emotionSequence,
        startFrame,
        { replaceExisting: replaceActionKeyframes },
      );
      if (plan.endFrame > totalFrames) {
        setActionStatus('The emotion sequence extends past the scene timeline.');
        return;
      }
      pausePlayback();
      setObjects((currentObjects) => currentObjects.map((object) =>
        object.id === selectedObjectData.id ? plan.character : object));
      setSelectedKeyframe(null);
      setCurrentFrame(startFrame);
      setActionStatus(`Emotion sequence applied: ${plan.steps.map(({ expression }) => expression).join(' → ')}; ${plan.keyframeCount} editable face/body keyframes.`);
      setEmotionSequence([]);
    } catch (error) {
      setActionStatus(error.message);
    }
  }

  function applySelectedCharacterAction() {
    if (!selectedObjectData || selectedObjectData.type !== 'character') {
      setActionStatus('Select a character before applying an action.');
      return;
    }
    const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
    const durationFrames = Math.round(Number(actionDurationSeconds) * FRAME_RATE);
    if (!Number.isInteger(startFrame) || startFrame < 0 || !Number.isInteger(durationFrames) || durationFrames < 1 || startFrame + durationFrames > totalFrames) {
      setActionStatus(`Choose a start time and duration that fit within the ${durationSeconds}-second timeline.`);
      return;
    }
    try {
      const plan = createCharacterActionPlan(selectedObjectData, selectedAction, startFrame, durationFrames, actionLoops);
      const result = applyCharacterAction(selectedObjectData, plan, { replaceExisting: replaceActionKeyframes });
      pausePlayback();
      setObjects((currentObjects) => currentObjects.map((object) =>
        object.id === selectedObjectData.id ? result.character : object));
      setSelectedCharacterPartId(plan[0]?.partId ?? null);
      setSelectedKeyframe(null);
      setCurrentFrame(startFrame);
      setActionStatus(`${selectedAction[0].toUpperCase()}${selectedAction.slice(1)} applied: ${plan.length} joint keyframes added${result.replacedKeyframes ? `; ${result.replacedKeyframes} overlapping keys replaced` : ''}.`);
    } catch (error) {
      setActionStatus(error.message);
    }
  }

  function applySelectedCharacterSequence() {
    if (!selectedObjectData || selectedObjectData.type !== 'character') {
      setActionStatus('Select a character before applying an action sequence.');
      return;
    }
    const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
    const durationFrames = Math.round(Number(actionDurationSeconds) * FRAME_RATE);
    const actionNames = actionSequence.split(',').map((action) => action.trim().toLowerCase()).filter(Boolean);
    if (!Number.isInteger(startFrame) || startFrame < 0 || !Number.isInteger(durationFrames) || durationFrames < 1 || actionNames.length === 0 || actionNames.some((action) => !CHARACTER_ACTIONS.includes(action))) {
      setActionStatus('Enter known comma-separated actions and valid start/duration values.');
      return;
    }
    try {
      const sequence = createCharacterActionSequencePlan(selectedObjectData, actionNames.map((action) => ({
        action,
        durationFrames,
        loop: action === 'walk' && actionLoops,
        replaceExisting: replaceActionKeyframes,
      })), startFrame);
      if (sequence.endFrame > totalFrames) throw new Error(`This sequence ends at ${(sequence.endFrame / FRAME_RATE).toFixed(2)} seconds, beyond the ${durationSeconds}-second timeline.`);
      pausePlayback();
      setObjects((currentObjects) => currentObjects.map((object) =>
        object.id === selectedObjectData.id ? sequence.character : object));
      setSelectedCharacterPartId(sequence.character.parts[0]?.id ?? null);
      setSelectedKeyframe(null);
      setCurrentFrame(startFrame);
      setActionStatus(`Sequence scheduled through ${(sequence.endFrame / FRAME_RATE).toFixed(2)}s: ${sequence.steps.map(({ action }) => action).join(' → ')} (${sequence.keyframeCount} joint keys).`);
    } catch (error) {
      setActionStatus(error.message);
    }
  }

  function queueSelectedCharacterGesture() {
    const durationFrames = Math.round(Number(actionDurationSeconds) * FRAME_RATE);
    if (!Number.isInteger(durationFrames) || durationFrames < 1) {
      setActionStatus('Choose a valid gesture duration before adding it to the sequence.');
      return;
    }
    setGestureSequence((steps) => [...steps, {
      gesture: selectedGesture,
      durationFrames,
      intensity: Number(gestureIntensity),
      easing: gestureEasing,
    }]);
  }

  function applySelectedCharacterGestureSequence() {
    if (!selectedObjectData || selectedObjectData.type !== 'character') {
      setActionStatus('Select a character before applying a gesture sequence.');
      return;
    }
    if (gestureSequence.length === 0) {
      setActionStatus('Add at least one gesture to the sequence first.');
      return;
    }
    const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
    try {
      const plan = createCharacterGestureSequencePlan(selectedObjectData, gestureSequence, startFrame);
      if (plan.endFrame > totalFrames) {
        setActionStatus('The gesture sequence extends past the scene timeline.');
        return;
      }
      pausePlayback();
      setObjects((currentObjects) => currentObjects.map((object) =>
        object.id === selectedObjectData.id ? plan.character : object));
      setSelectedKeyframe(null);
      setCurrentFrame(startFrame);
      setActionStatus(`Gesture sequence applied: ${plan.steps.map(({ gesture }) => gesture).join(' → ')}; ${plan.keyframeCount} editable joint keyframes.`);
      setGestureSequence([]);
    } catch (error) {
      setActionStatus(error.message);
    }
  }

  function applySelectedCharacterInteraction() {
    if (!selectedObjectData || selectedObjectData.type !== 'character') {
      setActionStatus('Select a character before applying an interaction.');
      return;
    }
    const partner = objects.find(
      (object) =>
        object.id === interactionPartnerId && object.type === 'character',
    );
    if (!partner) {
      setActionStatus('Choose another character for the interaction.');
      return;
    }
    const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
    const durationFrames = Math.round(Number(actionDurationSeconds) * FRAME_RATE);
    if (
      !Number.isInteger(startFrame) ||
      startFrame < 0 ||
      !Number.isInteger(durationFrames) ||
      durationFrames < 1 ||
      startFrame + durationFrames > totalFrames
    ) {
      setActionStatus(
        'Choose interaction timing that fits within the scene timeline.',
      );
      return;
    }
    try {
      const plan = createCharacterInteractionPlan(
        selectedObjectData,
        partner,
        selectedInteraction,
        startFrame,
        durationFrames,
        { x: Number(sharedTravelX), y: Number(sharedTravelY) },
      );
      const updatedCharacters = new Map(
        plan.participants.map((participant) => {
          const character =
            participant.characterId === selectedObjectData.id
              ? selectedObjectData
              : partner;
          return [
            participant.characterId,
            applyCharacterAction(
              character,
              participant.keyframes,
              { replaceExisting: replaceActionKeyframes },
            ).character,
          ];
        }),
      );
      pausePlayback();
      setObjects((currentObjects) =>
        currentObjects.map(
          (object) => updatedCharacters.get(object.id) ?? object,
        ),
      );
      setCurrentFrame(startFrame);
      setSelectedKeyframe(null);
      setActionStatus(
        `${selectedInteraction === 'handshake' ? 'Handshake' : selectedInteraction === 'hand-holding' ? 'Hand-holding' : 'Hug'} approach, contact, and release keyed for both characters; contact starts at frame ${plan.contactStartFrame}.`,
      );
    } catch (error) {
      setActionStatus(error.message);
    }
  }

  // function applySelectedCharacterSequence() {
  //   if (!selectedObject || selectedObject.type !== 'character') {
  //     setActionStatus('Select a character before applying an action sequence.');
  //     return;
  //   }

  //   const startFrame = Math.round(Number(actionStartSeconds) * FRAME_RATE);
  //   const durationFrames = Math.round(
  //     Number(actionDurationSeconds) * FRAME_RATE,
  //   );
  //   const actionNames = actionSequence
  //     .split(',')
  //     .map((action) => action.trim().toLowerCase())
  //     .filter(Boolean);
  //   if (
  //     !Number.isFinite(startFrame) ||
  //     startFrame < 0 ||
  //     !Number.isFinite(durationFrames) ||
  //     durationFrames < 1 ||
  //     actionNames.some((action) => !CHARACTER_ACTIONS.includes(action))
  //   ) {
  //     setActionStatus(
  //       'Enter known comma-separated actions and valid start/duration values.',
  //     );
  //     return;
  //   }

  //   try {
  //     const sequence = createCharacterActionSequencePlan(
  //       selectedObjectData,
  //       actionNames.map((action) => ({
  //         action,
  //         durationFrames,
  //         loop: action === 'walk' && actionLoops,
  //         replaceExisting: replaceActionKeyframes,
  //       })),
  //       startFrame,
  //     );
  //     if (sequence.endFrame > totalFrames) {
  //       throw new Error(
  //         `This sequence ends at ${(sequence.endFrame / FRAME_RATE).toFixed(2)} seconds, beyond the ${durationSeconds}-second timeline.`,
  //       );
  //     }

  //     pausePlayback();
  //     setObjects((currentObjects) =>
  //       currentObjects.map((object) =>
  //         object.id === selectedObject.id ? sequence.character : object,
  //       ),
  //     );
  //     setSelectedCharacterPartId(sequence.character.parts[0]?.id ?? null);
  //     setSelectedKeyframe(null);
  //     setCurrentFrame(startFrame);
  //     setActionStatus(
  //       `Sequence scheduled through ${(sequence.endFrame / FRAME_RATE).toFixed(2)}s: ${sequence.steps.map((step) => step.action).join(' → ')} (${sequence.keyframeCount} joint keys).`,
  //     );
  //   } catch (error) {
  //     setActionStatus(error.message);
  //   }
  // }

  function pausePlayback() {
    const playback = playbackRef.current;
    if (!playback.active) return;

    playback.active = false;
    if (playback.frameRequestId !== null) {
      cancelAnimationFrame(playback.frameRequestId);
      playback.frameRequestId = null;
    }
    setPlaybackState('paused');
  }

  function stopPlayback() {
    stopStoryPreview();
    const playback = playbackRef.current;
    playback.active = false;
    if (playback.frameRequestId !== null) {
      cancelAnimationFrame(playback.frameRequestId);
      playback.frameRequestId = null;
    }
    setCurrentFrame(0);
    setPlaybackState('stopped');
  }

  function stopStoryPreview() {
    const playback = storyPlaybackRef.current;
    playback.active = false;
    if (playback.frameRequestId !== null) {
      cancelAnimationFrame(playback.frameRequestId);
      playback.frameRequestId = null;
    }
    setStoryPreviewActive(false);
    setStoryPreviewFrame(0);
    setStoryPlaybackState('stopped');
  }

  function pauseStoryPlayback() {
    const playback = storyPlaybackRef.current;
    if (playback.active) {
      playback.active = false;
      if (playback.frameRequestId !== null) {
        cancelAnimationFrame(playback.frameRequestId);
        playback.frameRequestId = null;
      }
    }
    setStoryPlaybackState('paused');
  }

  function startStoryPlayback() {
    const playback = storyPlaybackRef.current;
    if (playback.active || storyTotalFramesRef.current <= 0) return;
    pausePlayback();

    const startFrame =
      storyPreviewFrame >= storyTotalFramesRef.current
        ? 0
        : storyPreviewFrame;
    setStoryPreviewActive(true);
    setStoryPreviewFrame(startFrame);
    playback.active = true;
    playback.startFrame = startFrame;
    playback.startTimestamp = performance.now();
    setStoryPlaybackState('playing');

    function advanceStoryPlayback(timestamp) {
      if (!playback.active) return;
      const exactFrame = Math.min(
        playback.startFrame +
          ((timestamp - playback.startTimestamp) / 1000) *
            STORY_TRANSITION_FRAME_RATE,
        storyTotalFramesRef.current,
      );
      setStoryPreviewFrame(Math.floor(exactFrame));
      if (exactFrame >= storyTotalFramesRef.current) {
        playback.active = false;
        playback.frameRequestId = null;
        setStoryPlaybackState('stopped');
        return;
      }
      playback.frameRequestId = requestAnimationFrame(advanceStoryPlayback);
    }

    playback.frameRequestId = requestAnimationFrame(advanceStoryPlayback);
  }

  function seekStoryPreview(frame) {
    pausePlayback();
    pauseStoryPlayback();
    setStoryPreviewActive(true);
    setStoryPreviewFrame(
      Math.max(0, Math.min(Math.round(frame), storyTotalFramesRef.current)),
    );
  }

  function startPlayback() {
    stopStoryPreview();
    const playback = playbackRef.current;
    if (playback.active) return;

    const startFrame =
      currentFrame >= totalFramesRef.current ? 0 : currentFrame;
    if (startFrame !== currentFrame) setCurrentFrame(startFrame);

    playback.active = true;
    playback.startFrame = startFrame;
    playback.startTimestamp = performance.now();
    setPlaybackState('playing');

    function advancePlayback(timestamp) {
      if (!playback.active) return;

      const elapsedSeconds = (timestamp - playback.startTimestamp) / 1000;
      const exactFrame = Math.min(
        playback.startFrame + elapsedSeconds * FRAME_RATE,
        totalFramesRef.current,
      );
      const nextFrame = Math.floor(exactFrame);
      setCurrentFrame(nextFrame);

      if (exactFrame >= totalFramesRef.current) {
        playback.active = false;
        playback.frameRequestId = null;
        setPlaybackState('stopped');
        return;
      }

      playback.frameRequestId = requestAnimationFrame(advancePlayback);
    }

    playback.frameRequestId = requestAnimationFrame(advancePlayback);
  }

  function goToStart() {
    stopStoryPreview();
    const playback = playbackRef.current;
    playback.active = false;
    if (playback.frameRequestId !== null) {
      cancelAnimationFrame(playback.frameRequestId);
      playback.frameRequestId = null;
    }
    setCurrentFrame(0);
    setPlaybackState('stopped');
  }

  function setTimelineTime(time) {
    stopStoryPreview();
    pausePlayback();
    const frame = Math.round(time * FRAME_RATE);
    setCurrentFrame(Math.max(0, Math.min(frame, totalFrames)));
  }

  function setTimelineFrameFromPointer(event) {
    const viewport = timelineViewportRef.current;
    if (!viewport) return 0;
    const bounds = viewport.getBoundingClientRect();
    const offset = event.clientX - bounds.left + viewport.scrollLeft;
    return Math.max(
      0,
      Math.min(
        totalFrames,
        Math.round((offset / PIXELS_PER_SECOND) * FRAME_RATE),
      ),
    );
  }

  function handleKeyframePointerDown(
    event,
    objectId,
    partId,
    property,
    frame,
  ) {
    event.stopPropagation();
    event.preventDefault();
    stopStoryPreview();
    pausePlayback();
    keyframeDragRef.current = {
      target: 'object',
      objectId,
      partId,
      property,
      fromFrame: frame,
      toFrame: frame,
    };
    setSelectedKeyframe({ objectId, partId, property, frame });
    setSelectedObjectId(objectId);
    if (partId) setSelectedCharacterPartId(partId);
    setSelectedAnimatedProperty(property);
    setCurrentFrame(frame);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleKeyframePointerMove(event) {
    if (!keyframeDragRef.current) return;
    const nextFrame = setTimelineFrameFromPointer(event);
    keyframeDragRef.current.toFrame = nextFrame;
    setDraggedKeyframeFrame(nextFrame);
  }

  function finishKeyframeDrag(event) {
    const drag = keyframeDragRef.current;
    if (!drag) return;
    keyframeDragRef.current = null;
    setDraggedKeyframeFrame(null);
    if (drag.fromFrame !== drag.toFrame && drag.target === 'camera') {
      const targetHasKeyframe = camera.keyframes?.[drag.property]?.some(
        (keyframe) => keyframe.frame === drag.toFrame,
      );
      if (!targetHasKeyframe) {
        const updatedCamera = normalizeCamera(
          moveCameraKeyframe(
            camera,
            drag.property,
            drag.fromFrame,
            drag.toFrame,
          ),
          STAGE_WIDTH,
          STAGE_HEIGHT,
          durationSeconds,
        );
        setCamera(updatedCamera);
        setSelectedKeyframe({
          target: 'camera',
          property: drag.property,
          frame: drag.toFrame,
        });
        setCurrentFrame(drag.toFrame);
      }
    } else if (drag.fromFrame !== drag.toFrame) {
      const owner = objects.find((object) => object.id === drag.objectId);
      const target = drag.partId
        ? owner?.parts?.find((part) => part.id === drag.partId) ??
          owner?.components?.find(
            (component) => component.id === drag.partId,
          )
        : owner;
      const targetHasKeyframe = target?.keyframes?.[drag.property]?.some(
        (keyframe) => keyframe.frame === drag.toFrame,
      );
      if (!targetHasKeyframe) {
        setObjects((currentObjects) =>
          currentObjects.map((object) =>
            object.id === drag.objectId
              ? updateAnimationTarget(object, drag.partId, (animationTarget) =>
                  moveKeyframe(
                    animationTarget,
                    drag.property,
                    drag.fromFrame,
                    drag.toFrame,
                  ),
                )
              : object,
          ),
        );
        setSelectedKeyframe({
          objectId: drag.objectId,
          partId: drag.partId,
          property: drag.property,
          frame: drag.toFrame,
        });
        setCurrentFrame(drag.toFrame);
      }
    }

    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function handleKeyframeClick(event, objectId, partId, property, frame) {
    event.stopPropagation();
    if (event.detail !== 0) return;
    setSelectedObjectId(objectId);
    setSelectedKeyframe({ objectId, partId, property, frame });
    if (partId) setSelectedCharacterPartId(partId);
    setSelectedAnimatedProperty(property);
    setTimelineTime(frame / FRAME_RATE);
  }

  function handleCameraKeyframePointerDown(event, property, frame) {
    event.stopPropagation();
    event.preventDefault();
    stopStoryPreview();
    pausePlayback();
    keyframeDragRef.current = {
      target: 'camera',
      property,
      fromFrame: frame,
      toFrame: frame,
    };
    setSelectedKeyframe({ target: 'camera', property, frame });
    setCurrentFrame(frame);
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function handleCameraKeyframeClick(event, property, frame) {
    event.stopPropagation();
    if (event.detail !== 0) return;
    setSelectedKeyframe({ target: 'camera', property, frame });
    setTimelineTime(frame / FRAME_RATE);
  }

  function scrubTimeline(event) {
    const viewport = timelineViewportRef.current;
    if (!viewport) return;

    const bounds = viewport.getBoundingClientRect();
    const offset = event.clientX - bounds.left + viewport.scrollLeft;
    setTimelineTime((offset / timelineWidth) * durationSeconds);
  }

  function handleTimelinePointerDown(event) {
    if (event.target.closest('[data-track-id]')) return;
    isScrubbingTimeline.current = true;
    event.currentTarget.setPointerCapture(event.pointerId);
    scrubTimeline(event);
  }

  function handleTimelinePointerMove(event) {
    if (keyframeDragRef.current) {
      handleKeyframePointerMove(event);
    } else if (isScrubbingTimeline.current) {
      scrubTimeline(event);
    }
  }

  function handleTimelinePointerUp(event) {
    isScrubbingTimeline.current = false;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  }

  function changeDuration(value) {
    const duration = Number(value);
    if (!Number.isFinite(duration) || duration < 1 || duration > 600) return;
    const lastFrame = Math.round(duration * FRAME_RATE);
    if (
      Object.values(camera.keyframes ?? {}).some((frames) =>
        frames.some((keyframe) => keyframe.frame > lastFrame),
      )
    ) {
      setProjectStatus(
        'Duration cannot be shortened below existing camera keyframes.',
      );
      return;
    }

    pausePlayback();
    setDurationSeconds(duration);
    setCurrentFrame((frame) =>
      Math.min(frame, Math.round(duration * FRAME_RATE)),
    );
  }

  function updateCameraProperty(property, rawValue) {
    const value = Number(rawValue);
    try {
      const hasKeyframes = (camera.keyframes?.[property] ?? []).length > 0;
      const updated =
        currentFrame === 0 && !hasKeyframes
          ? { ...camera, [property]: value }
          : addCameraKeyframe(
              camera,
              property,
              currentFrame,
              value,
              cameraEasing,
            );
      setCamera(
        normalizeCamera(
          updated,
          STAGE_WIDTH,
          STAGE_HEIGHT,
          durationSeconds,
        ),
      );
      setCameraStatus(
        currentFrame === 0 && !hasKeyframes
          ? `Camera ${property} updated.`
          : `Camera ${property} keyed at frame ${currentFrame}.`,
      );
    } catch (error) {
      setCameraStatus(`Camera update failed: ${error.message}`);
    }
  }

  function addCameraKeyframes() {
    try {
      const values = evaluateCameraAtFrame(camera, currentFrame);
      const updated = CAMERA_PROPERTIES.reduce(
        (nextCamera, property) =>
          addCameraKeyframe(
            nextCamera,
            property,
            currentFrame,
            values[property],
            cameraEasing,
          ),
        camera,
      );
      setCamera(
        normalizeCamera(
          updated,
          STAGE_WIDTH,
          STAGE_HEIGHT,
          durationSeconds,
        ),
      );
      setSelectedKeyframe({
        target: 'camera',
        property: 'x',
        frame: currentFrame,
      });
      setCameraStatus(`Camera keyframes added at frame ${currentFrame}.`);
    } catch (error) {
      setCameraStatus(`Could not add camera keyframes: ${error.message}`);
    }
  }

  function deleteSelectedCameraKeyframe() {
    if (selectedKeyframe?.target !== 'camera') return false;
    if (aiBusy || isRepairPreview || isLoadingProject) return true;
    try {
      setCamera(
        normalizeCamera(
          removeCameraKeyframe(
            camera,
            selectedKeyframe.property,
            selectedKeyframe.frame,
          ),
          STAGE_WIDTH,
          STAGE_HEIGHT,
          durationSeconds,
        ),
      );
      setCameraStatus(
        `Deleted camera ${selectedKeyframe.property} keyframe at frame ${selectedKeyframe.frame}.`,
      );
      setSelectedKeyframe(null);
    } catch (error) {
      setCameraStatus(`Could not delete camera keyframe: ${error.message}`);
    }
    return true;
  }

  function saveProject() {
    const savedStory = createCurrentStory();
    const projectFile = new Blob([JSON.stringify(savedStory, null, 2)], {
      type: 'application/json',
    });
    const downloadUrl = URL.createObjectURL(projectFile);
    const link = document.createElement('a');
    link.href = downloadUrl;
    link.download = `${projectName.replace(/[<>:"/\\|?*]/g, '_') || 'untitled-project'}.animator.json`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 0);

    try {
      localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(savedStory));
      setProjectStatus('Project downloaded and autosaved locally');
    } catch (error) {
      setProjectStatus(`Project downloaded; autosave failed: ${error.message}`);
    }
  }


  function analyzeCurrentScene() {
    try {
      const baseProject = createCurrentProject();
      const quality = analyzeSceneTimelineQuality(baseProject);
      setAiPlanState({
        plan: {
          summary: 'Quality review of the current editable scene.',
          unsupportedCapabilities: [],
          operations: [],
        },
        previewProject: baseProject,
        quality,
        repairAttempts: 0,
        baseProject,
        baseProjectJson: JSON.stringify(baseProject),
      });
      setIsRepairPreview(false);
      setAiStatus(
        quality.warningCount
          ? `Scene analysis complete: ${quality.warningCount} warning(s) need review.`
          : 'Scene analysis complete: no configured quality warnings found.',
      );
    } catch (error) {
      setAiStatus(`Scene analysis failed: ${error.message}`);
    }
  }

  async function generateAnimationPlan(event) {
    event.preventDefault();
    if (!aiPrompt.trim()) {
      setAiStatus('Describe the animation you want to create.');
      return;
    }

    const baseStory = createCurrentStory();
    const continuityContext = createStoryContinuityContext(
      baseStory,
      activeSceneId,
    );
    const controller = new AbortController();
    aiAbortControllerRef.current = controller;
    const baseProject = createCurrentProject();
    setAiBusy(true);
    setAiPlanState(null);
    setIsRepairPreview(false);
    setAiProgress(null);
    setAiStatus('Asking the planning model for a supported animation plan…');
    let planReceived = false;
    try {
      const response = await fetch('/api/generate-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: aiPrompt,
          project: baseProject,
          continuityContext,
        }),
        signal: controller.signal,
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error ?? `Plan request failed (${response.status}).`);
      }
      if (!payload.plan) {
        throw new Error('The planning service returned no plan.');
      }
      planReceived = true;

      const validation = await executeAnimationPlan(baseProject, payload.plan, {
        signal: controller.signal,
      });
      const continuityValidation = validateStoryContinuityProposal(
        validation.project,
        continuityContext,
      );
      if (!continuityValidation.valid) {
        throw new Error(
          `Cross-scene continuity validation failed: ${continuityValidation.issues.map((issue) => issue.message).join(' ')}`,
        );
      }
      const quality = analyzeSceneTimelineQuality(validation.project);
      setAiPlanState({
        plan: payload.plan,
        previewProject: validation.project,
        quality,
        repairAttempts: 0,
        baseProject,
        baseProjectJson: JSON.stringify(baseProject),
        baseStoryJson: JSON.stringify(baseStory),
        continuityContext,
      });
      setAiStatus(
        payload.plan.unsupportedCapabilities.length
          ? 'Plan validated. Unsupported requests are listed below; only the supported steps can be applied.'
          : 'Plan validated. Review it before applying changes.',
      );
    } catch (error) {
      if (aiAbortControllerRef.current === controller) {
        if (error.name === 'AbortError') {
          setAiStatus('Generation cancelled. The project was not changed.');
        } else if (error instanceof TypeError && /fetch/i.test(error.message)) {
          setAiStatus(
            'AI request failed: Cannot reach the planning server. Start or restart the app with npm run dev, open its local URL, and refresh the page.',
          );
        } else if (!planReceived) {
          setAiStatus(`AI planning request failed: ${error.message}`);
        } else {
          setAiStatus(`Plan failed validation: ${error.message}`);
        }
      }
    } finally {
      if (aiAbortControllerRef.current === controller) {
        aiAbortControllerRef.current = null;
        setAiBusy(false);
      }
    }
  }

  async function proposeSceneRepair() {
    if (
      !aiPlanState ||
      aiPlanState.repairAttempts >= MAX_SCENE_REFINEMENT_ATTEMPTS
    ) return;
    const controller = new AbortController();
    aiAbortControllerRef.current = controller;
    setAiBusy(true);
    setAiProgress(null);
    setAiPlanState((current) =>
      current ? { ...current, repairAttempts: current.repairAttempts + 1 } : current,
    );
    setAiStatus('Requesting one bounded quality-repair proposal…');
    try {
      const response = await fetch('/api/generate-plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'repair',
          prompt: createSceneRepairPrompt(aiPlanState.quality.warnings),
          project: aiPlanState.previewProject,
        }),
        signal: controller.signal,
      });
      const payload = await response.json();
      if (!response.ok) {
        throw new Error(payload.error ?? `Repair request failed (${response.status}).`);
      }
      if (!payload.plan) {
        throw new Error('The planning service returned no repair proposal.');
      }
      const repair = await validateSceneRepairProposal(
        aiPlanState.previewProject,
        payload.plan,
        { signal: controller.signal },
      );
      setAiPlanState((current) =>
        current
          ? { ...current, repair: { plan: payload.plan, ...repair } }
          : current,
      );
      setIsRepairPreview(false);
      setAiStatus(
        repair.qualityImproved
          ? `Repair proposal improves scene quality: ${repair.qualityChange.beforeWarningCount} warning(s) before, ${repair.qualityChange.afterWarningCount} after. Review before applying.`
          : `Repair proposal is not safe to apply: ${repair.qualityChange.beforeWarningCount} warning(s) before, ${repair.qualityChange.afterWarningCount} after, including ${repair.qualityChange.introducedWarningCount} new warning(s).`,
      );
    } catch (error) {
      if (aiAbortControllerRef.current === controller) {
        setAiStatus(
          error.name === 'AbortError'
            ? 'Repair proposal cancelled. The project was not changed.'
            : `Repair proposal failed validation; the project was not changed: ${error.message}`,
        );
      }
    } finally {
      if (aiAbortControllerRef.current === controller) {
        aiAbortControllerRef.current = null;
        setAiBusy(false);
      }
    }
  }

  async function applyGeneratedPlan() {
    if (!aiPlanState) return;
    const currentProject = createCurrentProject();
    const currentStory = createCurrentStory();
    if (
      aiPlanState.baseStoryJson &&
      JSON.stringify(currentStory) !== aiPlanState.baseStoryJson
    ) {
      setAiPlanState(null);
      setIsRepairPreview(false);
      setAiStatus(
        'The storyboard or continuity data changed after planning. Generate a fresh plan before applying it.',
      );
      return;
    }
    if (JSON.stringify(currentProject) !== aiPlanState.baseProjectJson) {
      setAiPlanState(null);
      setIsRepairPreview(false);
      setAiStatus(
        'The project changed after planning. Generate a fresh plan before applying it.',
      );
      return;
    }

    const controller = new AbortController();
    aiAbortControllerRef.current = controller;
    setAiBusy(true);
    setAiProgress({ completed: 0, total: aiPlanState.plan.operations.length });
    setAiStatus('Applying and validating operations on a temporary project copy…');
    try {
      const result = aiPlanState.repair
        ? {
            project: parseProject(JSON.stringify(aiPlanState.repair.project)),
            results: aiPlanState.repair.results,
            unsupportedCapabilities:
              aiPlanState.repair.unsupportedCapabilities,
          }
        : await executeAnimationPlan(
            aiPlanState.baseProject,
            aiPlanState.plan,
            {
              signal: controller.signal,
              onProgress: setAiProgress,
            },
          );
      if (aiPlanState.continuityContext) {
        const continuityValidation = validateStoryContinuityProposal(
          result.project,
          aiPlanState.continuityContext,
        );
        if (!continuityValidation.valid) {
          throw new Error(
            `Cross-scene continuity validation failed: ${continuityValidation.issues.map((issue) => issue.message).join(' ')}`,
          );
        }
      }
      if (controller.signal.aborted) {
        throw new Error('Animation generation was cancelled.');
      }
      pausePlayback();
      setObjects(result.project.objects);
      setAssets(result.project.assets ?? []);
      setCamera(
        result.project.camera ??
          createDefaultCamera(result.project.width, result.project.height),
      );
      setDurationSeconds(result.project.durationSeconds);
      setProjectName(result.project.name);
      setSelectedObjectId(null);
      setSelectedCharacterPartId(null);
      setCharacterPartEditing(false);
      setSelectedKeyframe(null);
      setCurrentFrame(0);
      setAiPlanState(null);
      setIsRepairPreview(false);
      setAiStatus(
        result.unsupportedCapabilities.length
          ? `Supported steps applied. ${result.unsupportedCapabilities.length} requested capability/capabilities remain unsupported.`
          : `Animation created successfully: ${result.results.length} operation(s) applied.`,
      );
    } catch (error) {
      if (aiAbortControllerRef.current === controller) {
        setAiStatus(
          error.message === 'Animation generation was cancelled.'
            ? 'Generation cancelled. The project was not changed.'
            : `Generation failed; no changes were committed: ${error.message}`,
        );
      }
    } finally {
      if (aiAbortControllerRef.current === controller) {
        aiAbortControllerRef.current = null;
        setAiBusy(false);
        setAiProgress(null);
      }
    }
  }

  function cancelAnimationGeneration() {
    aiAbortControllerRef.current?.abort();
    setAiPlanState(null);
    setIsRepairPreview(false);
    setAiBusy(false);
    setAiProgress(null);
    setAiStatus('Generation cancelled. The project was not changed.');
  }

  async function loadProject(event) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (!file) return;
    if (file.size > 15 * 1024 * 1024) {
      setProjectStatus('Load failed: project files must be 15 MB or smaller.');
      return;
    }

    setIsLoadingProject(true);
    try {
      const loadedStory = parseStory(await file.text());
      const scene = loadedStory.scenes.find(
        (item) => item.id === loadedStory.activeSceneId,
      );
      stopStoryPreview();
      stopPlayback();
      setStory(loadedStory);
      setActiveSceneId(loadedStory.activeSceneId);
      setSceneNameDrafts({});
      setObjects(scene.project.objects);
      setAssets(scene.project.assets ?? []);
      setCamera(
        scene.project.camera ??
          createDefaultCamera(STAGE_WIDTH, STAGE_HEIGHT),
      );
      setCameraStatus('');
      setSelectedAssetId(scene.project.assets?.[0]?.id ?? '');
      setProjectName(loadedStory.name);
      setDurationSeconds(scene.project.durationSeconds);
      setSelectedObjectId(null);
      setSelectedCharacterPartId(null);
      setCharacterPartEditing(false);
      setSelectedKeyframe(null);
      setCurrentFrame(0);
      setAiPlanState(null);
      setIsRepairPreview(false);
      setAiProgress(null);
      setAiStatus('');
      try {
        localStorage.setItem(AUTOSAVE_KEY, JSON.stringify(loadedStory));
        setProjectStatus(`Loaded ${file.name} and autosaved locally`);
      } catch (error) {
        setProjectStatus(
          `Loaded ${file.name}; autosave failed: ${error.message}`,
        );
      }
    } catch (error) {
      setProjectStatus(`Load failed: ${error.message}`);
    } finally {
      setIsLoadingProject(false);
    }
  }

  function deleteSelectedObject() {
    if (!selectedObjectId) return;
    const attachedObjects = objects.filter(
      (object) => object.attachment?.parentId === selectedObjectId,
    );
    if (attachedObjects.length) {
      setProjectStatus(
        `Cannot delete this object while ${attachedObjects.map((object) => object.id).join(', ')} is attached. Detach them first.`,
      );
      return;
    }
    setObjects((currentObjects) =>
      currentObjects.filter((object) => object.id !== selectedObjectId),
    );
    setSelectedObjectId(null);
    setCharacterPartEditing(false);
    setSelectedKeyframe(null);
  }

  function updateSelectedObject(patch) {
    if (!selectedObjectId) return;
    updateObject(selectedObjectId, patch);
  }

  function updateObject(objectId, patch) {
    setObjects((currentObjects) => {
      const objectToUpdate = currentObjects.find((object) => object.id === objectId);
      let normalizedPatch = patch;
      if (objectToUpdate?.attachment) {
        const evaluated = evaluateProjectAtFrame(
          { objects: currentObjects },
          currentFrame,
        );
        const worldObject = evaluated.find((object) => object.id === objectId);
        const parentWorld = evaluated.find(
          (object) => object.id === objectToUpdate.attachment.parentId,
        );
        const parent = currentObjects.find(
          (object) => object.id === objectToUpdate.attachment.parentId,
        );
        const anchor = parent?.anchors?.find(
          (item) => item.id === objectToUpdate.attachment.anchorId,
        );
        if (!parentWorld || !anchor) {
          setProjectStatus('Cannot update object: its attachment anchor is unavailable.');
          return currentObjects;
        }
        normalizedPatch = { ...patch };
        if ('x' in patch || 'y' in patch) {
          const offset = worldPointToAttachmentOffset(parentWorld, anchor, {
            x: patch.x ?? worldObject.x,
            y: patch.y ?? worldObject.y,
          });
          normalizedPatch.x = offset.x;
          normalizedPatch.y = offset.y;
        }
        if ('rotation' in patch) {
          normalizedPatch.rotation =
            patch.rotation -
            (parentWorld.rotation ?? 0) -
            (anchor.rotation ?? 0);
        }
        if ('scaleX' in patch) {
          normalizedPatch.scaleX =
            patch.scaleX / (parentWorld.scaleX ?? 1);
        }
        if ('scaleY' in patch) {
          normalizedPatch.scaleY =
            patch.scaleY / (parentWorld.scaleY ?? 1);
        }
      }
      return currentObjects.map((object) => {
        if (object.id !== objectId) return object;

        let updatedObject = { ...object, ...normalizedPatch };
        for (const [property, value] of Object.entries(normalizedPatch)) {
          if (object.keyframes?.[property]?.length) {
            updatedObject = addOrUpdateKeyframe(
              updatedObject,
              property,
              currentFrame,
              value,
            );
          }
        }
        return updatedObject;
      });
    });
  }

  // function addKeyframe() {
  //   if (!selectedObject) return;

  //   setObjects((currentObjects) =>
  //     currentObjects.map((object) => {
  //       if (object.id !== selectedObject.id) return object;
  //       let updatedObject = object;
  //       const value =
  //         selectedObject[selectedAnimatedProperty] ??
  //         (selectedAnimatedProperty === 'opacity' ||
  //         selectedAnimatedProperty === 'scaleX' ||
  //         selectedAnimatedProperty === 'scaleY'
  //           ? 1
  //           : 0);
  //       updatedObject = addOrUpdateKeyframe(
  //         updatedObject,
  //         selectedAnimatedProperty,
  //         currentFrame,
  //         value,
  //       );
  //       return updatedObject;
  //     }),
  //   );
  //   setSelectedKeyframe({
  //     objectId: selectedObject.id,
  //     property: selectedAnimatedProperty,
  //     frame: currentFrame,
  //   });
  // }

  function deleteSelectedKeyframe() {
    if (!selectedKeyframe) return;
    pausePlayback();
    if (deleteSelectedCameraKeyframe()) return;
    setObjects((currentObjects) =>
      currentObjects.map((object) =>
        object.id === selectedKeyframe.objectId
          ? updateAnimationTarget(
              object,
              selectedKeyframe.partId,
              (animationTarget) =>
                removeKeyframe(
                  animationTarget,
                  selectedKeyframe.property,
                  selectedKeyframe.frame,
                ),
            )
          : object,
      ),
    );
    setSelectedKeyframe(null);
  }

  function changeSelectedKeyframeEasing(easing) {
    if (!selectedKeyframe) return;
    if (selectedKeyframe.target === 'camera') {
      try {
        setCamera(
          normalizeCamera(
            updateCameraKeyframeEasing(
              camera,
              selectedKeyframe.property,
              selectedKeyframe.frame,
              easing,
            ),
            STAGE_WIDTH,
            STAGE_HEIGHT,
            durationSeconds,
          ),
        );
        setCameraStatus(
          `Camera easing set to ${easing} at frame ${selectedKeyframe.frame}.`,
        );
      } catch (error) {
        setCameraStatus(`Could not update camera easing: ${error.message}`);
      }
      return;
    }
    setObjects((currentObjects) =>
      currentObjects.map((object) =>
        object.id === selectedKeyframe.objectId
          ? updateAnimationTarget(
              object,
              selectedKeyframe.partId,
              (animationTarget) =>
                updateKeyframeEasing(
                  animationTarget,
                  selectedKeyframe.property,
                  selectedKeyframe.frame,
                  easing,
                ),
            )
          : object,
      ),
    );
  }

  function moveSelectedLayer(destination) {
    if (selectedIndex < 0) return;

    setObjects((currentObjects) => {
      const nextObjects = [...currentObjects];
      const currentIndex = nextObjects.findIndex(
        (object) => object.id === selectedObjectId,
      );
      if (currentIndex < 0) return currentObjects;

      const [selected] = nextObjects.splice(currentIndex, 1);
      let targetIndex;

      if (destination === 'front') {
        targetIndex = nextObjects.length;
      } else if (destination === 'back') {
        targetIndex = 0;
      } else if (destination === 'forward') {
        targetIndex = Math.min(currentIndex + 1, nextObjects.length);
      } else {
        targetIndex = Math.max(currentIndex - 1, 0);
      }

      nextObjects.splice(targetIndex, 0, selected);
      return nextObjects;
    });
  }

  function renderProperty(label, value, onChange, options = {}) {
    const { type = 'number', min, max, step = 1 } = options;
    return (
      <label className="property-field" key={label}>
        <span>{label}</span>
        <input
          type={type}
          value={value}
          min={min}
          max={max}
          step={step}
          onChange={(event) => onChange(event.currentTarget.value)}
        />
      </label>
    );
  }

  function renderNumberProperty(
    label,
    property,
    minimum = -Infinity,
    maximum,
  ) {
    return renderProperty(
      label,
      selectedObject[property] ??
        (property === 'scaleX' ||
        property === 'scaleY' ||
        property === 'opacity'
          ? 1
          : 0),
      (value) => {
        const number = Number(value);
        if (!Number.isFinite(number) || number < minimum) return;
        updateSelectedObject({ [property]: number });
      },
      {
        min: Number.isFinite(minimum) ? minimum : undefined,
        max: maximum,
      },
    );
  }

  function renderCharacterPartNumberProperty(
    label,
    property,
    minimum = -Infinity,
    maximum,
  ) {
    const defaultValue =
      ['scaleX', 'scaleY', 'opacity'].includes(property) ? 1 : undefined;
    return renderProperty(
      label,
      selectedCharacterPart[property] ?? defaultValue,
      (value) => {
        const number = Number(value);
        if (
          !Number.isFinite(number) ||
          number < minimum ||
          (Number.isFinite(maximum) && number > maximum)
        ) {
          return;
        }
        const patch = { [property]: number };
        if (
          selectedCharacterPart.shape === 'roundedRect' &&
          ['width', 'height'].includes(property)
        ) {
          const width =
            property === 'width' ? number : selectedCharacterPart.width;
          const height =
            property === 'height' ? number : selectedCharacterPart.height;
          patch.cornerRadius = Math.min(
            selectedCharacterPart.cornerRadius,
            width / 2,
            height / 2,
          );
        }
        updateCharacterPart(
          selectedCharacterPart.id,
          patch,
          selectedObject.id,
        );
      },
      {
        min: Number.isFinite(minimum) ? minimum : undefined,
        max: Number.isFinite(maximum) ? maximum : undefined,
      },
    );
  }

  const objectTrackNames = new Map();
  const trackCounts = new Map();

  objects.forEach((object) => {
    const number = (trackCounts.get(object.type) ?? 0) + 1;
    trackCounts.set(object.type, number);
    objectTrackNames.set(
      object.id,
      object.type === 'character' || object.type === 'assembly'
        ? object.name
        : `${object.type} ${number}`,
    );
  });
  const timelineRows = objects.flatMap((object) => {
    const rows = [
      {
        objectId: object.id,
        partId: null,
        label: objectTrackNames.get(object.id),
        type: object.type,
        keyframes: object.keyframes ?? {},
      },
    ];
    if (object.type === 'character') {
      rows.push(
        ...object.parts
          .filter((part) =>
            Object.values(part.keyframes ?? {}).some(
              (keyframes) => keyframes.length > 0,
            ),
          )
          .map((part) => ({
            objectId: object.id,
            partId: part.id,
            label: part.id
              .slice(object.id.length + 1)
              .replaceAll('-', ' '),
            type: object.type,
            keyframes: part.keyframes,
          })),
      );
    }
    if (object.type === 'assembly') {
      rows.push(
        ...object.components
          .filter((component) =>
            Object.values(component.keyframes ?? {}).some(
              (keyframes) => keyframes.length > 0,
            ),
          )
          .map((component) => ({
            objectId: object.id,
            partId: component.id,
            label: component.id
              .replace(`${object.id}_`, '')
              .replaceAll('_', ' ')
              .replaceAll('-', ' '),
            type: object.type,
            keyframes: component.keyframes,
          })),
      );
    }
    return rows;
  });
  const cameraTimelineRows = CAMERA_PROPERTIES.map((property) => ({
    target: 'camera',
    property,
    label: `Camera ${property.toUpperCase()}`,
    keyframes: displayedCamera.keyframes?.[property] ?? [],
  }));
  const allTimelineRows = [...cameraTimelineRows, ...timelineRows];
  const formatTime = (time) => {
    const seconds = Math.floor(time);
    const minutesPart = String(Math.floor(seconds / 60)).padStart(2, '0');
    const secondsPart = String(seconds % 60).padStart(2, '0');
    return `${minutesPart}:${secondsPart}`;
  };
  const renderCharacterPart = (character, part) => {
    const displayedPart = evaluateObjectAtFrame(part, currentFrame);
    const isPartSelected =
      !isRepairPreview &&
      characterPartEditing &&
      selectedObjectId === character.id &&
      selectedCharacterPartId === part.id;
    const selectPart = (event) => {
      event.cancelBubble = true;
      selectCharacterPart(character.id, part.id);
    };
    let selectionBounds = null;
    if (isPartSelected && displayedPart.shape === 'line') {
      const points = displayedPart.points ?? [];
      const xPoints = points.filter((_, index) => index % 2 === 0);
      const yPoints = points.filter((_, index) => index % 2 === 1);
      const minX = Math.min(...xPoints);
      const maxX = Math.max(...xPoints);
      const minY = Math.min(...yPoints);
      const maxY = Math.max(...yPoints);
      selectionBounds = {
        x: minX,
        y: minY,
        width: Math.max(maxX - minX, 1),
        height: Math.max(maxY - minY, 1),
      };
    } else if (isPartSelected) {
      const offsetX = displayedPart.shapeOffsetX ?? 0;
      const offsetY = displayedPart.shapeOffsetY ?? 0;
      selectionBounds =
        displayedPart.shape === 'ellipse'
          ? {
              x: offsetX,
              y: offsetY,
              width: displayedPart.width,
              height: displayedPart.height,
            }
          : {
              x: offsetX - displayedPart.width / 2,
              y: offsetY - displayedPart.height / 2,
              width: displayedPart.width,
              height: displayedPart.height,
            };
    }
    return (
      <Group
        key={part.id}
        ref={isPartSelected ? selectedCharacterPartRef : undefined}
        x={displayedPart.x}
        y={displayedPart.y}
        rotation={displayedPart.rotation}
        scaleX={displayedPart.scaleX ?? 1}
        scaleY={displayedPart.scaleY ?? 1}
        opacity={displayedPart.opacity ?? 1}
        draggable={characterPartEditing && !isRepairPreview}
        onClick={
          characterPartEditing && !isRepairPreview ? selectPart : undefined
        }
        onTap={
          characterPartEditing && !isRepairPreview ? selectPart : undefined
        }
        onDragStart={
          characterPartEditing && !isRepairPreview ? selectPart : undefined
        }
        onDragEnd={
          !characterPartEditing || isRepairPreview
            ? undefined
            : (event) => {
                event.cancelBubble = true;
                const { x, y } = event.target.position();
                updateCharacterPart(part.id, { x, y }, character.id);
              }
        }
        onTransformEnd={
          !isPartSelected
            ? undefined
            : (event) => {
                event.cancelBubble = true;
                const { x, y } = event.target.position();
                updateCharacterPart(
                  part.id,
                  {
                    x,
                    y,
                    rotation: event.target.rotation(),
                    scaleX: event.target.scaleX(),
                    scaleY: event.target.scaleY(),
                  },
                  character.id,
                );
              }
        }
      >
        {displayedPart.shape === 'ellipse' ? (
          <Ellipse
            x={displayedPart.shapeOffsetX ?? 0}
            y={displayedPart.shapeOffsetY ?? 0}
            width={displayedPart.width}
            height={displayedPart.height}
            fill={displayedPart.fill}
            stroke={CHARACTER_OUTLINE}
            strokeWidth={displayedPart.role === 'detail' ? 0.8 : 1.6}
          />
        ) : displayedPart.shape === 'line' ? (
          <Line
            points={displayedPart.points}
            stroke={displayedPart.stroke}
            strokeWidth={displayedPart.strokeWidth ?? 2}
            tension={displayedPart.tension ?? 0}
            lineCap="round"
            lineJoin="round"
          />
        ) : (
          <Rect
            x={(displayedPart.shapeOffsetX ?? 0) - displayedPart.width / 2}
            y={(displayedPart.shapeOffsetY ?? 0) - displayedPart.height / 2}
            width={displayedPart.width}
            height={displayedPart.height}
            cornerRadius={displayedPart.cornerRadius}
            fill={displayedPart.fill}
            stroke={CHARACTER_OUTLINE}
            strokeWidth={displayedPart.role === 'detail' ? 0.8 : 1.6}
          />
        )}
        {character.parts
          .filter(
            (child) =>
              child.parentId === part.id && child.depthOrder === undefined,
          )
          .map((child) => renderCharacterPart(character, child))}
        {selectionBounds && (
          <Rect
            x={selectionBounds.x}
            y={selectionBounds.y}
            width={selectionBounds.width}
            height={selectionBounds.height}
            stroke="#3978e8"
            strokeWidth={2}
            dash={[4, 3]}
            fillEnabled={false}
            listening={false}
          />
        )}
      </Group>
    );
  };
  const renderDetachedArm = (character, part) => {
    const torso = character.parts.find((candidate) => candidate.parentId === null);
    if (!torso) return null;
    const displayedTorso = evaluateObjectAtFrame(torso, currentFrame);
    return (
      <Group
        key={`depth-${character.id}-${part.id}`}
        x={character.x}
        y={character.y}
        rotation={character.rotation ?? 0}
        scaleX={character.scaleX ?? 1}
        scaleY={character.scaleY ?? 1}
        opacity={character.opacity ?? 1}
        onClick={
          isRepairPreview
            ? undefined
            : (event) => {
                event.cancelBubble = true;
                selectCharacterPart(character.id, part.id);
              }
        }
        onTap={
          isRepairPreview
            ? undefined
            : (event) => {
                event.cancelBubble = true;
                selectCharacterPart(character.id, part.id);
              }
        }
      >
        <Group
          x={displayedTorso.x}
          y={displayedTorso.y}
          rotation={displayedTorso.rotation ?? 0}
          scaleX={displayedTorso.scaleX ?? 1}
          scaleY={displayedTorso.scaleY ?? 1}
          opacity={displayedTorso.opacity ?? 1}
        >
          {renderCharacterPart(character, part)}
        </Group>
      </Group>
    );
  };
  // renderSequence -> displayObjects -> EvaluateProjectAtFrame -> SceneEvaluation.js
  const renderSequence = buildSceneRenderSequence(displayObjects);
  const activeScene = story.scenes.find(
    (scene) => scene.id === activeSceneId,
  );
  const continuityView = useMemo(() => {
    const currentStory = createCurrentStory();
    return {
      story: currentStory,
      report: analyzeStoryContinuity(currentStory),
    };
  }, [
    story,
    activeSceneId,
    objects,
    assets,
    camera,
    durationSeconds,
    projectName,
  ]);
  const storyGenerationValidation = useMemo(() => {
    if (!storyGenerationPlan) return null;
    try {
      return {
        proposal: validateStoryGenerationProposal(
          storyGenerationPlan.proposal,
        ),
        error: '',
      };
    } catch (error) {
      return { proposal: null, error: error.message };
    }
  }, [storyGenerationPlan]);
  const storyGenerationProposal =
    storyGenerationValidation?.proposal ?? storyGenerationPlan?.proposal;
  const storyGenerationPreviewScene =
    storyGenerationProposal?.story.scenes.find(
      (scene) => scene.id === storyGenerationPreviewSceneId,
    ) ?? storyGenerationProposal?.story.scenes[0];
  const storyCharacterAnimationReport = useMemo(
    () =>
      storyGenerationProposal
        ? storyGenerationProposal.story.scenes.map((scene) => ({
            sceneId: scene.id,
            sceneName: scene.name,
            ...analyzeCharacterTimeline(scene.project),
          }))
        : [],
    [storyGenerationProposal],
  );

  return (
    <main className="editor">

      <header className="topbar">
        <a className="brand" href="/" aria-label="Animator home">
          <span className="brand-mark" aria-hidden="true">A</span>
          <span>Animator</span>
        </a>
        <div className="toolbar" role="toolbar" aria-label="Editor tools">
          <div className="tool-group" role="group" aria-label="Add objects">
            <button
              className="tool-button"
              onClick={() => addObject('rectangle')}
              disabled={storyPreviewActive}
              type="button"
            >
              <span className="rectangle-icon" aria-hidden="true" />
              <span>Rectangle</span>
            </button>
            <button
              className="tool-button"
              onClick={() => addObject('circle')}
              disabled={storyPreviewActive}
              type="button"
            >
              <span className="circle-icon" aria-hidden="true" />
              <span>Circle</span>
            </button>
            <button
              className="tool-button"
              onClick={() => addObject('text')}
              disabled={storyPreviewActive}
              type="button"
            >
              <span aria-hidden="true">T</span>
              <span>Text</span>
            </button>
            <button
              className="tool-button"
              onClick={addCharacter}
              disabled={storyPreviewActive}
              type="button"
              aria-label="Add Character"
            >
              <span aria-hidden="true">♙</span>
              <span>Add Character</span>
            </button>
          </div>
          <div className="tool-group layer-tools" role="group" aria-label="Layer order">
            <button
              className="icon-button"
              aria-label="Bring to front"
              title="Bring to front"
              disabled={storyPreviewActive || selectedIndex < 0 || selectedIndex === objects.length - 1}
              onClick={() => moveSelectedLayer('front')}
              type="button"
            >
              ⇈
            </button>
            <button
              className="icon-button"
              aria-label="Bring forward"
              title="Bring forward"
              disabled={storyPreviewActive || selectedIndex < 0 || selectedIndex === objects.length - 1}
              onClick={() => moveSelectedLayer('forward')}
              type="button"
            >
              ↑
            </button>
            <button
              className="icon-button"
              aria-label="Send backward"
              title="Send backward"
              disabled={storyPreviewActive || selectedIndex <= 0}
              onClick={() => moveSelectedLayer('backward')}
              type="button"
            >
              ↓
            </button>
            <button
              className="icon-button"
              aria-label="Send to back"
              title="Send to back"
              disabled={storyPreviewActive || selectedIndex <= 0}
              onClick={() => moveSelectedLayer('back')}
              type="button"
            >
              ⇊
            </button>
          </div>
          <button
            className="tool-button delete-button"
            onClick={deleteSelectedObject}
            disabled={storyPreviewActive}
            // disabled={!selectedObject}
            type="button"
          >
            Delete
          </button>
        </div>
        
        <div className="project-actions">
          <input
            ref={fileInputRef}
            className="hidden-file-input"
            type="file"
            accept=".json,.animator.json,application/json"
            onChange={loadProject}
            aria-label="Choose project file"
          />
          <input
            ref={artworkInputRef}
            className="hidden-file-input"
            type="file"
            accept=".png,.webp,.svg,image/png,image/webp,image/svg+xml"
            multiple
            onChange={importArtwork}
            aria-label="Import PNG, WebP, or SVG artwork"
          />
          <button
            className="tool-button"
            onClick={() => artworkInputRef.current?.click()}
            disabled={storyPreviewActive || Boolean(pendingArtworkImport)}
            type="button"
          >
            Import artwork
          </button>
          <button
            className="tool-button"
            onClick={() => {
              setArtworkGenerationStatus('');
              setArtworkGenerationOpen(true);
            }}
            disabled={
              storyPreviewActive ||
              Boolean(pendingArtworkImport) ||
              artworkGenerationBusy
            }
            type="button"
          >
            Generate artwork
          </button>
          <select
            value={selectedAssetId}
            onChange={(event) => setSelectedAssetId(event.currentTarget.value)}
            aria-label="Imported artwork library"
            disabled={assets.length === 0 || storyPreviewActive}
          >
            {assets.length === 0 ? (
              <option value="">No imported artwork</option>
            ) : (
              assets.map((asset) => (
                <option key={asset.id} value={asset.id}>
                  {asset.name} ({asset.kind}, {asset.width}×{asset.height})
                </option>
              ))
            )}
          </select>
          {selectedArtwork && (
            <span
              className="asset-metadata"
              title={`${selectedArtwork.tags.join(', ') || 'No tags'}; origin ${Math.round(selectedArtwork.origin.x * 100)}%, ${Math.round(selectedArtwork.origin.y * 100)}%; ${selectedArtwork.editableParts.length} editable parts`}
            >
              {selectedArtwork.category} ·{' '}
              {selectedArtwork.editableParts.length
                ? `${selectedArtwork.editableParts.length} editable parts`
                : 'single artwork layer'}
            </span>
          )}
          <button
            className="tool-button"
            onClick={() => addArtworkToStage(selectedAssetId)}
            disabled={!selectedAssetId || storyPreviewActive}
            type="button"
          >
            Add to stage
          </button>
          <button
            className="tool-button"
            onClick={() => fileInputRef.current?.click()}
            disabled={isLoadingProject || aiBusy}
            type="button"
          >
            Load
          </button>
          <button className="tool-button" onClick={saveProject} type="button">
            Save
          </button>
          <span className="save-status" role="status" title={projectStatus}>
            {projectStatus}
          </span>
        </div>
      </header>

      <section className="storyboard-panel" aria-labelledby="storyboard-title">
        <div className="storyboard-heading">
          <div className="storyboard-copy">
            <h2 id="storyboard-title">Storyboard</h2>
            <p>
              {story.scenes.length} scene{story.scenes.length === 1 ? '' : 's'}.
              Each scene has its own objects, artwork, and timeline.
            </p>
          </div>
          <div className="storyboard-actions" role="group" aria-label="Scene actions">
            <button
              className="tool-button"
              onClick={addScene}
              disabled={
                story.scenes.length >= 100 ||
                aiBusy ||
                isLoadingProject ||
                storyPreviewActive
              }
              type="button"
            >
              Add Scene
            </button>
            <button
              className="tool-button"
              onClick={duplicateActiveScene}
              disabled={
                story.scenes.length >= 100 ||
                aiBusy ||
                isLoadingProject ||
                storyPreviewActive
              }
              type="button"
            >
              Duplicate Scene
            </button>
            <button
              className="tool-button storyboard-delete-button"
              onClick={() => deleteScene(activeSceneId)}
              disabled={
                story.scenes.length <= 1 ||
                aiBusy ||
                isLoadingProject ||
                storyPreviewActive
              }
              type="button"
            >
              Delete Scene
            </button>
          </div>
        </div>
        <div className="storyboard-scenes" aria-label="Scenes">
          {story.scenes.map((scene, index) => (
            <div
              className={`storyboard-scene${scene.id === activeSceneId ? ' is-active' : ''}`}
              key={scene.id}
            >
              <button
                className="storyboard-scene-select"
                id={`scene-tab-${scene.id}`}
                aria-pressed={scene.id === activeSceneId}
                onClick={() => selectScene(scene.id)}
                disabled={aiBusy || isLoadingProject || storyPreviewActive}
                type="button"
              >
                <span className="storyboard-scene-number">
                  {String(index + 1).padStart(2, '0')}
                </span>
                <span className="storyboard-scene-summary">
                  {scene.name}
                  {scene.id === activeSceneId ? ' · Editing' : ''}
                </span>
              </button>
              <label
                className="visually-hidden"
                htmlFor={`scene-name-${scene.id}`}
              >
                Rename {scene.name}
              </label>
              <input
                id={`scene-name-${scene.id}`}
                className="storyboard-scene-name"
                value={sceneNameDrafts[scene.id] ?? scene.name}
                maxLength={100}
                onChange={(event) => {
                  const name = event.currentTarget.value;
                  setSceneNameDrafts((drafts) => ({
                    ...drafts,
                    [scene.id]: name,
                  }));
                }}
                onBlur={(event) => {
                  if (sceneNameDrafts[scene.id] !== undefined) {
                    commitSceneName(scene.id, event.currentTarget.value);
                  }
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter') event.currentTarget.blur();
                }}
                disabled={aiBusy || isLoadingProject || storyPreviewActive}
              />
              <div className="storyboard-scene-order" role="group" aria-label={`Order ${scene.name}`}>
                <button
                  className="icon-button"
                  aria-label={`Move ${scene.name} up`}
                  title="Move scene up"
                  disabled={
                    index === 0 ||
                    aiBusy ||
                    isLoadingProject ||
                    storyPreviewActive
                  }
                  onClick={() => moveScene(scene.id, -1)}
                  type="button"
                >
                  ↑
                </button>
                <button
                  className="icon-button"
                  aria-label={`Move ${scene.name} down`}
                  title="Move scene down"
                  disabled={
                    index === story.scenes.length - 1 ||
                    aiBusy ||
                    isLoadingProject ||
                    storyPreviewActive
                  }
                  onClick={() => moveScene(scene.id, 1)}
                  type="button"
                >
                  ↓
                </button>
              </div>
              <div className="storyboard-transition">
                {story.scenes[index + 1] ? (
                  <>
                    <label className="storyboard-transition-field">
                      <span>To {story.scenes[index + 1].name}</span>
                      <select
                        aria-label={`Transition after ${scene.name}`}
                        value={scene.transitionToNext.type}
                        onChange={(event) =>
                          updateSceneTransition(
                            scene.id,
                            'type',
                            event.currentTarget.value,
                          )
                        }
                        disabled={aiBusy || isLoadingProject || storyPreviewActive}
                      >
                        <option value="cut">Cut</option>
                        <option value="fade">Fade through color</option>
                        <option value="cross-dissolve">Cross-dissolve</option>
                      </select>
                    </label>
                    {scene.transitionToNext.type !== 'cut' && (
                      <>
                        <label className="storyboard-transition-field">
                          <span>Duration (seconds)</span>
                          <input
                            type="number"
                            min={1 / STORY_TRANSITION_FRAME_RATE}
                            max="600"
                            step={1 / STORY_TRANSITION_FRAME_RATE}
                            value={Number(
                              (
                                scene.transitionToNext.durationFrames /
                                STORY_TRANSITION_FRAME_RATE
                              ).toFixed(3),
                            )}
                            aria-label={`Transition duration after ${scene.name} in seconds`}
                            onChange={(event) =>
                              updateSceneTransition(
                                scene.id,
                                'duration',
                                event.currentTarget.value,
                              )
                            }
                            disabled={aiBusy || isLoadingProject || storyPreviewActive}
                          />
                        </label>
                        {scene.transitionToNext.type === 'fade' && (
                          <label className="storyboard-transition-field">
                            <span>Fade color</span>
                            <input
                              type="color"
                              value={scene.transitionToNext.color}
                              aria-label={`Fade color after ${scene.name}`}
                              onChange={(event) =>
                                updateSceneTransition(
                                  scene.id,
                                  'color',
                                  event.currentTarget.value,
                                )
                              }
                              disabled={aiBusy || isLoadingProject || storyPreviewActive}
                            />
                          </label>
                        )}
                      </>
                    )}
                  </>
                ) : (
                  <span className="storyboard-transition-end">End of story</span>
                )}
              </div>
            </div>
          ))}
        </div>
        <section
          className="continuity-panel"
          aria-labelledby="continuity-title"
        >
          <div className="continuity-heading">
            <div className="storyboard-copy">
              <h3 id="continuity-title">Cross-scene continuity</h3>
              <p>
                Track recurring identities and per-scene ownership. Position
                may change freely; document intentional appearance, ownership,
                or attachment changes.
              </p>
            </div>
            <button
              className="tool-button"
              type="button"
              onClick={trackSelectedEntity}
              disabled={
                !selectedObjectData ||
                continuityView.story.continuity.entities.some(
                  (entity) => entity.id === selectedObjectData.id,
                ) ||
                aiBusy ||
                isLoadingProject ||
                storyPreviewActive
              }
            >
              Track Selected Character or Prop
            </button>
          </div>
          {continuityView.story.continuity.entities.length === 0 ? (
            <p className="continuity-empty">
              Select a character or prop on the stage and track it to require
              the same stable ID in selected scenes.
            </p>
          ) : (
            <div className="continuity-entities">
              {continuityView.story.continuity.entities.map((entity) => (
                <article className="continuity-entity" key={entity.id}>
                  <div className="continuity-entity-heading">
                    <strong>{entity.name}</strong>
                    <span>{entity.kind} · {entity.id}</span>
                    <button
                      className="icon-button"
                      type="button"
                      aria-label={`Stop tracking ${entity.name}`}
                      onClick={() =>
                        updateContinuity((continuity) => ({
                          entities: continuity.entities.filter(
                            (candidate) => candidate.id !== entity.id,
                          ),
                        }))
                      }
                      disabled={aiBusy || isLoadingProject || storyPreviewActive}
                    >
                      Remove
                    </button>
                  </div>
                  <div className="continuity-scene-states">
                    {continuityView.story.scenes.map((scene) => {
                      const entityState = entity.sceneStates.find(
                        (state) => state.sceneId === scene.id,
                      );
                      const actualObject = scene.project.objects.find(
                        (object) => object.id === entity.id,
                      );
                      const ownerChoices =
                        continuityView.story.continuity.entities.filter(
                          (candidate) =>
                            candidate.kind === 'character' &&
                            candidate.id !== entity.id &&
                            candidate.sceneStates.some(
                              (state) => state.sceneId === scene.id,
                            ),
                        );
                      return (
                        <div
                          className="continuity-scene-state"
                          key={`${entity.id}-${scene.id}`}
                        >
                          <label>
                            <input
                              type="checkbox"
                              checked={Boolean(entityState)}
                              onChange={(event) =>
                                toggleContinuityScene(
                                  entity.id,
                                  scene.id,
                                  event.currentTarget.checked,
                                )
                              }
                              disabled={aiBusy || isLoadingProject || storyPreviewActive}
                            />
                            <span>{scene.name}</span>
                          </label>
                          {entityState && (
                            <>
                              <span className="continuity-position">
                                {actualObject
                                  ? `Position ${Math.round(actualObject.x)}, ${Math.round(actualObject.y)}`
                                  : 'Expected entity missing'}
                              </span>
                              {entity.kind === 'object' && (
                                <label className="continuity-field">
                                  <span>Owner</span>
                                  <select
                                    aria-label={`Owner of ${entity.name} in ${scene.name}`}
                                    value={entityState.ownerId ?? ''}
                                    onChange={(event) =>
                                      updateContinuityState(
                                        entity.id,
                                        scene.id,
                                        { ownerId: event.currentTarget.value || null },
                                      )
                                    }
                                    disabled={aiBusy || isLoadingProject || storyPreviewActive}
                                  >
                                    <option value="">None</option>
                                    {ownerChoices.map((owner) => (
                                      <option key={owner.id} value={owner.id}>
                                        {owner.name}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              )}
                              <label className="continuity-field">
                                <span>Attachment parent</span>
                                <select
                                  aria-label={`Attachment parent of ${entity.name} in ${scene.name}`}
                                  value={entityState.attachment?.parentId ?? ''}
                                  onChange={(event) => {
                                    const parentId = event.currentTarget.value;
                                    updateContinuityState(
                                      entity.id,
                                      scene.id,
                                      {
                                        attachment: parentId
                                          ? {
                                              parentId,
                                              anchorId:
                                                entityState.attachment?.anchorId ??
                                                'anchor',
                                            }
                                          : null,
                                      },
                                    );
                                  }}
                                  disabled={aiBusy || isLoadingProject || storyPreviewActive}
                                >
                                  <option value="">Detached</option>
                                  {continuityView.story.continuity.entities
                                    .filter(
                                      (candidate) =>
                                        candidate.id !== entity.id &&
                                        candidate.sceneStates.some(
                                          (state) => state.sceneId === scene.id,
                                        ),
                                    )
                                    .map((parent) => (
                                      <option key={parent.id} value={parent.id}>
                                        {parent.name}
                                      </option>
                                    ))}
                                </select>
                              </label>
                              {entityState.attachment && (
                                <label className="continuity-field">
                                  <span>Attachment anchor ID</span>
                                  <input
                                    type="text"
                                    value={entityState.attachment.anchorId}
                                    onChange={(event) =>
                                      updateContinuityState(
                                        entity.id,
                                        scene.id,
                                        {
                                          attachment: {
                                            ...entityState.attachment,
                                            anchorId: event.currentTarget.value,
                                          },
                                        },
                                      )
                                    }
                                    disabled={aiBusy || isLoadingProject || storyPreviewActive}
                                  />
                                </label>
                              )}
                              {actualObject?.attachment && (
                                <span className="continuity-attachment">
                                  Attached to {actualObject.attachment.parentId}
                                  ({actualObject.attachment.anchorId})
                                </span>
                              )}
                              <button
                                className="continuity-sync-button"
                                type="button"
                                onClick={() =>
                                  syncContinuityAttachment(entity.id, scene.id)
                                }
                                disabled={!actualObject || aiBusy || isLoadingProject || storyPreviewActive}
                              >
                                Sync attachment state
                              </button>
                              <label className="continuity-change-note">
                                <span>Intentional change note</span>
                                <input
                                  type="text"
                                  maxLength={500}
                                  value={entityState.changeNote}
                                  placeholder="Explain appearance, ownership, or attachment changes"
                                  onChange={(event) =>
                                    updateContinuityState(
                                      entity.id,
                                      scene.id,
                                      { changeNote: event.currentTarget.value },
                                    )
                                  }
                                  disabled={aiBusy || isLoadingProject || storyPreviewActive}
                                />
                              </label>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </article>
              ))}
            </div>
          )}
          {continuityView.report.issues.length > 0 && (
            <div className="continuity-warnings" role="status">
              <strong>
                {continuityView.report.issues.length} continuity issue(s) to
                review
              </strong>
              <ul>
                {continuityView.report.issues.slice(0, 8).map((issue, index) => (
                  <li key={`${issue.code}-${issue.entityId}-${issue.sceneId}-${index}`}>
                    {issue.message}
                  </li>
                ))}
                {continuityView.report.issues.length > 8 && (
                  <li>
                    And {continuityView.report.issues.length - 8} more issue(s).
                  </li>
                )}
              </ul>
            </div>
          )}
        </section>
      </section>

      <section className="story-preview-panel" aria-labelledby="story-preview-title">
        <div className="story-preview-heading">
          <div className="storyboard-copy">
            <h2 id="story-preview-title">Story playback</h2>
            <p>
              Read-only preview across scenes and transitions. Scene editing
              timelines remain independent.
            </p>
          </div>
          <div className="story-preview-controls" role="group" aria-label="Story playback controls">
            <button
              className="playback-button playback-toggle"
              onClick={
                storyPlaybackState === 'playing'
                  ? pauseStoryPlayback
                  : startStoryPlayback
              }
              type="button"
              aria-label={
                storyPlaybackState === 'playing'
                  ? 'Pause story playback'
                  : 'Play story'
              }
              title={
                storyPlaybackState === 'playing'
                  ? 'Pause story'
                  : 'Play story'
              }
              disabled={aiBusy || isLoadingProject}
            >
              {storyPlaybackState === 'playing' ? 'Ⅱ' : '▶'}
            </button>
            <button
              className="playback-button"
              onClick={stopStoryPreview}
              type="button"
              aria-label="Stop story preview"
              title="Stop story preview"
              disabled={!storyPreviewActive}
            >
              ■
            </button>
            <output className="playback-time" aria-live="off">
              {(storyPreviewFrame / STORY_TRANSITION_FRAME_RATE).toFixed(2)}s /
              {' '}{(storyTotalFrames / STORY_TRANSITION_FRAME_RATE).toFixed(2)}s
            </output>
          </div>
        </div>
        <div
          className="story-timeline-track"
          aria-label="Story timeline segments"
        >
          {storyTimeline.segments.map((segment, index) => {
            const scene = story.scenes.find(
              (item) =>
                item.id ===
                (segment.kind === 'scene'
                  ? segment.sceneId
                  : segment.fromSceneId),
            );
            const nextScene =
              segment.kind === 'transition'
                ? story.scenes.find((item) => item.id === segment.toSceneId)
                : null;
            const durationLabel = (
              segment.durationFrames / STORY_TRANSITION_FRAME_RATE
            ).toFixed(2);
            return (
              <div
                className={`story-timeline-segment ${segment.kind}${segment.kind === 'transition' ? ` ${segment.transition.type}` : ''}`}
                key={`${segment.kind}-${segment.startFrame}-${index}`}
                style={{
                  width: `${(segment.durationFrames / storyTotalFrames) * 100}%`,
                }}
                title={
                  segment.kind === 'scene'
                    ? `${scene?.name ?? 'Scene'}: ${durationLabel}s`
                    : `${segment.transition.type} to ${nextScene?.name ?? 'next scene'}: ${durationLabel}s`
                }
                aria-hidden="true"
              />
            );
          })}
          <span
            className="story-timeline-playhead"
            style={{
              left: `${(storyPreviewFrame / storyTotalFrames) * 100}%`,
            }}
            aria-hidden="true"
          />
        </div>
        <label className="visually-hidden" htmlFor="story-preview-time">
          Story preview time
        </label>
        <input
          id="story-preview-time"
          className="story-preview-scrubber"
          type="range"
          min="0"
          max={Math.max(storyTotalFrames, 1)}
          step="1"
          value={Math.min(storyPreviewFrame, storyTotalFrames)}
          onChange={(event) =>
            seekStoryPreview(Number(event.currentTarget.value))
          }
          disabled={isLoadingProject}
        />
      </section>

      <section
        className="story-transition-ai-panel"
        aria-labelledby="story-transition-ai-title"
      >
        <div className="storyboard-copy">
          <h2 id="story-transition-ai-title">Plan transitions with AI</h2>
          <p>
            Proposals are limited to adjacent scene boundaries and require
            review before application. Scene contents are not sent as planning
            context.
          </p>
        </div>
        <form
          className="story-transition-ai-form"
          onSubmit={generateStoryTransitionPlan}
        >
          <label className="visually-hidden" htmlFor="story-transition-prompt">
            Transition request
          </label>
          <textarea
            id="story-transition-prompt"
            value={transitionPrompt}
            maxLength={4000}
            rows={2}
            placeholder="For example: Use a short fade to black before the final scene."
            onChange={(event) => setTransitionPrompt(event.currentTarget.value)}
            disabled={aiBusy || story.scenes.length < 2 || storyPreviewActive}
          />
          <div className="story-transition-ai-actions">
            <button
              className="tool-button ai-primary-button"
              type="submit"
              disabled={
                aiBusy ||
                story.scenes.length < 2 ||
                !transitionPrompt.trim() ||
                storyPreviewActive
              }
            >
              {aiBusy ? 'Planning…' : 'Propose Transitions'}
            </button>
            {storyTransitionPlan && (
              <>
                <button
                  className="tool-button ai-primary-button"
                  type="button"
                  onClick={applyStoryTransitionPlan}
                  disabled={aiBusy || isLoadingProject || storyPreviewActive}
                >
                  Apply Reviewed Plan
                </button>
                <button
                  className="tool-button"
                  type="button"
                  onClick={() => {
                    setStoryTransitionPlan(null);
                    setTransitionAiStatus(
                      'Transition proposal discarded. The storyboard was not changed.',
                    );
                  }}
                  disabled={aiBusy || storyPreviewActive}
                >
                  Discard Plan
                </button>
              </>
            )}
          </div>
        </form>
        {transitionAiStatus && (
          <div className="story-transition-ai-status" role="status">
            {transitionAiStatus}
          </div>
        )}
        {storyTransitionPlan && (
          <div className="story-transition-plan" aria-label="Transition plan review">
            <h3>{storyTransitionPlan.plan.summary}</h3>
            {storyTransitionPlan.plan.unsupportedCapabilities.length > 0 && (
              <ul>
                {storyTransitionPlan.plan.unsupportedCapabilities.map(
                  (capability) => (
                    <li key={capability}>{capability}</li>
                  ),
                )}
              </ul>
            )}
            <ol>
              {storyTransitionPlan.plan.operations.map((operation, index) => {
                const fromScene = story.scenes.find(
                  (scene) => scene.id === operation.args.fromSceneId,
                );
                const toScene = story.scenes.find(
                  (scene) => scene.id === operation.args.toSceneId,
                );
                const transition = operation.args.transition;
                const duration =
                  transition.type === 'cut'
                    ? ''
                    : ` (${(
                        transition.durationFrames /
                        STORY_TRANSITION_FRAME_RATE
                      ).toFixed(2)}s)`;
                const color =
                  transition.type === 'fade'
                    ? ` through ${transition.color}`
                    : '';
                return (
                  <li key={`${operation.args.fromSceneId}-${index}`}>
                    {fromScene?.name ?? operation.args.fromSceneId} →{' '}
                    {toScene?.name ?? operation.args.toSceneId}:&nbsp;
                    {transition.type}
                    {duration}
                    {color}
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </section>

      <section
        className="story-generation-panel"
        aria-labelledby="story-generation-title"
      >
        <div className="storyboard-copy">
          <h2 id="story-generation-title">Generate a storyboard from a story</h2>
          <p>
            Describe a story in your own words. The planner builds a reviewable
            multi-scene proposal using existing generic animation tools; it
            never changes the current storyboard until you explicitly apply it.
          </p>
        </div>
        <form
          className="story-generation-form"
          onSubmit={generateStoryGenerationPlan}
        >
          <label className="visually-hidden" htmlFor="story-generation-prompt">
            Story description
          </label>
          <textarea
            id="story-generation-prompt"
            value={storyGenerationPrompt}
            maxLength={4000}
            rows={3}
            placeholder="For example: A boy enters a park, notices a bicycle, rides along a curved path, and stops near a tree."
            onChange={(event) =>
              setStoryGenerationPrompt(event.currentTarget.value)
            }
            disabled={aiBusy || storyPreviewActive || isLoadingProject}
          />
          <div className="story-generation-actions">
            <button
              className="tool-button ai-primary-button"
              type="submit"
              disabled={
                aiBusy ||
                !storyGenerationPrompt.trim() ||
                storyPreviewActive ||
                isLoadingProject
              }
            >
              {storyGenerationBusy ? 'Generating…' : 'Propose Storyboard'}
            </button>
            {storyGenerationBusy && (
              <button
                className="tool-button"
                type="button"
                onClick={cancelStoryGeneration}
              >
                Cancel
              </button>
            )}
            {storyGenerationPlan && (
              <>
                <button
                  className="tool-button ai-primary-button"
                  type="button"
                  onClick={applyStoryGenerationPlan}
                  disabled={
                    aiBusy ||
                    isLoadingProject ||
                    storyPreviewActive ||
                    Boolean(storyGenerationValidation?.error)
                  }
                >
                  Replace Storyboard with Reviewed Proposal
                </button>
                <button
                  className="tool-button"
                  type="button"
                  onClick={discardStoryGenerationPlan}
                  disabled={aiBusy || storyPreviewActive}
                >
                  Discard Proposal
                </button>
              </>
            )}
          </div>
        </form>
        {storyGenerationStatus && (
          <div className="story-generation-status" role="status">
            {storyGenerationStatus}
          </div>
        )}
        {storyGenerationValidation?.error && (
          <div className="story-generation-error" role="alert">
            Proposal validation failed: {storyGenerationValidation.error}
          </div>
        )}
        {storyGenerationProposal && (
          <div className="story-generation-review">
            <div className="story-generation-review-heading">
              <div>
                <h3>{storyGenerationProposal.title}</h3>
                <p>{storyGenerationProposal.summary}</p>
              </div>
              <span>
                {storyGenerationProposal.story.scenes.length} proposed scenes
              </span>
            </div>
            {storyGenerationProposal.clarifications.length > 0 && (
              <div className="story-generation-notes">
                <strong>Clarifications and assumptions</strong>
                <ul>
                  {storyGenerationProposal.clarifications.map((item, index) => (
                    <li key={`${index}-${item}`}>{item}</li>
                  ))}
                </ul>
              </div>
            )}
            {storyGenerationProposal.unsupportedCapabilities.length > 0 && (
              <div className="story-generation-notes">
                <strong>Unsupported requirements</strong>
                <ul>
                  {storyGenerationProposal.unsupportedCapabilities.map(
                    (item, index) => (
                      <li key={`${index}-${item}`}>{item}</li>
                    ),
                  )}
                </ul>
              </div>
            )}
            {storyGenerationProposal.story.continuity.entities.length > 0 && (
              <div className="story-generation-entities">
                <strong>Tracked recurring identities</strong>
                <ul>
                  {storyGenerationProposal.story.continuity.entities.map(
                    (entity) => (
                      <li key={entity.id}>
                        {entity.name} ({entity.kind}; {entity.id}) —{' '}
                        {entity.sceneStates.length} appearance
                        {entity.sceneStates.length === 1 ? '' : 's'}
                      </li>
                    ),
                  )}
                </ul>
              </div>
            )}
            {storyCharacterAnimationReport.some(
              (report) => report.characterCount > 0,
            ) && (
              <div className="story-generation-notes">
                <strong>Character animation verification</strong>
                <ul>
                  {storyCharacterAnimationReport
                    .filter((report) => report.characterCount > 0)
                    .map((report) => (
                      <li key={report.sceneId}>
                        {report.sceneName}:{' '}
                        {report.characters
                          .map(
                            (character) =>
                              `${character.name} (${character.timelineAnimated ? `${character.rootKeyframeProperties.length} root properties, ${character.animatedPartIds.length} animated rig parts` : 'no timeline keyframes'})`,
                          )
                          .join('; ')}
                      </li>
                    ))}
                </ul>
              </div>
            )}
            {storyGenerationPreviewScene && (
              <div className="story-generation-preview">
                <label htmlFor="story-generation-preview-scene">
                  Read-only scene preview
                </label>
                <select
                  id="story-generation-preview-scene"
                  value={storyGenerationPreviewScene.id}
                  onChange={(event) =>
                    setStoryGenerationPreviewSceneId(event.currentTarget.value)
                  }
                >
                  {storyGenerationProposal.story.scenes.map((scene, index) => (
                    <option key={scene.id} value={scene.id}>
                      {index + 1}. {scene.name}
                    </option>
                  ))}
                </select>
                <div className="story-generation-preview-stage">
                  <StoryPreview
                    story={storyGenerationProposal.story}
                    position={{
                      kind: 'scene',
                      sceneId: storyGenerationPreviewScene.id,
                      localFrame: 0,
                    }}
                    assetImagesByScene={{
                      [storyGenerationPreviewScene.id]: loadedAssetImages,
                    }}
                    stageWidth={STAGE_WIDTH}
                    stageHeight={STAGE_HEIGHT}
                  />
                </div>
              </div>
            )}
            <div className="story-generation-scene-list">
              {storyGenerationProposal.story.scenes.map((scene, index) => {
                const scenePlan =
                  storyGenerationProposal.scenePlans.find(
                    (candidate) => candidate.sceneId === scene.id,
                  );
                const nextScene =
                  storyGenerationProposal.story.scenes[index + 1];
                return (
                  <article
                    className="story-generation-scene"
                    key={scene.id}
                  >
                    <h4>Scene {index + 1}</h4>
                    <label>
                      Scene name
                      <input
                        value={scene.name}
                        maxLength={100}
                        onChange={(event) =>
                          updateStoryGenerationScene(
                            scene.id,
                            'name',
                            event.currentTarget.value,
                          )
                        }
                      />
                    </label>
                    <label>
                      Scene summary
                      <textarea
                        value={scene.summary ?? ''}
                        maxLength={2000}
                        rows={2}
                        onChange={(event) =>
                          updateStoryGenerationScene(
                            scene.id,
                            'summary',
                            event.currentTarget.value,
                          )
                        }
                      />
                    </label>
                    <p>
                      Duration: {scene.project.durationSeconds}s ·{' '}
                      {scene.project.objects.length} editable elements
                    </p>
                    {scenePlan && scene.project.objects.length > 0 && (
                      <div className="story-generation-object-edits">
                        <strong>Edit proposed scene objects</strong>
                        <p>
                          Static properties update only this proposal. Animated
                          tracks remain available in the operation review.
                        </p>
                        {scene.project.objects.map((object) => {
                          const creation = scenePlan.operations.find(
                            (operation) =>
                              [
                                'add_character',
                                'add_image_object',
                                'add_object',
                                'create_assembly',
                                'create_template',
                              ].includes(operation.tool) &&
                              operation.args.id === object.id,
                          );
                          if (!creation) return null;
                          const numericFields = [
                            ['x', 'X position', undefined],
                            ['y', 'Y position', undefined],
                            ['width', 'Width', 5],
                            ['height', 'Height', 5],
                            ['radius', 'Radius', 5],
                            ['scaleX', 'Horizontal scale', 0.01],
                            ['scaleY', 'Vertical scale', 0.01],
                          ].filter(
                            ([field]) =>
                              Object.hasOwn(creation.args, field) &&
                              Number.isFinite(object[field]) &&
                              !(
                                ['x', 'y'].includes(field) &&
                                object.keyframes?.[field]?.length
                              ),
                          );
                          const label = object.name ?? object.text ?? object.id;
                          return (
                            <fieldset
                              className="story-generation-object"
                              key={object.id}
                            >
                              <legend>
                                {label} ({object.type})
                              </legend>
                              <div className="story-generation-object-fields">
                                {numericFields.map(([field, fieldLabel, minimum]) => (
                                  <label key={field}>
                                    {fieldLabel}
                                    <input
                                      type="number"
                                      min={minimum}
                                      step="any"
                                      value={object[field]}
                                      aria-label={`${fieldLabel} of ${label}`}
                                      onChange={(event) =>
                                        updateStoryGenerationObject(
                                          scene.id,
                                          object.id,
                                          field,
                                          Number(event.currentTarget.value),
                                        )
                                      }
                                    />
                                  </label>
                                ))}
                                {Object.hasOwn(creation.args, 'fill') &&
                                  typeof object.fill === 'string' && (
                                    <label>
                                      Fill color
                                      <input
                                        type="color"
                                        value={object.fill}
                                        aria-label={`Fill color of ${label}`}
                                        onChange={(event) =>
                                          updateStoryGenerationObject(
                                            scene.id,
                                            object.id,
                                            'fill',
                                            event.currentTarget.value,
                                          )
                                        }
                                      />
                                    </label>
                                  )}
                                {Object.hasOwn(creation.args, 'text') &&
                                  typeof object.text === 'string' && (
                                    <label className="story-generation-object-text">
                                      Text
                                      <input
                                        value={object.text}
                                        aria-label={`Text of ${label}`}
                                        onChange={(event) =>
                                          updateStoryGenerationObject(
                                            scene.id,
                                            object.id,
                                            'text',
                                            event.currentTarget.value,
                                          )
                                        }
                                      />
                                    </label>
                                  )}
                              </div>
                            </fieldset>
                          );
                        })}
                      </div>
                    )}
                    {nextScene && (
                      <div className="story-generation-transition">
                        <label>
                          Transition to {nextScene.name}
                          <select
                            value={scene.transitionToNext.type}
                            onChange={(event) =>
                              updateStoryGenerationTransition(
                                scene.id,
                                'type',
                                event.currentTarget.value,
                              )
                            }
                          >
                            <option value="cut">Cut</option>
                            <option value="fade">Fade through color</option>
                            <option value="cross-dissolve">
                              Cross-dissolve
                            </option>
                          </select>
                        </label>
                        {scene.transitionToNext.type !== 'cut' && (
                          <label>
                            Duration (seconds)
                            <input
                              type="number"
                              min={1 / STORY_TRANSITION_FRAME_RATE}
                              max="600"
                              step={1 / STORY_TRANSITION_FRAME_RATE}
                              value={
                                scene.transitionToNext.durationFrames /
                                STORY_TRANSITION_FRAME_RATE
                              }
                              onChange={(event) =>
                                updateStoryGenerationTransition(
                                  scene.id,
                                  'duration',
                                  event.currentTarget.value,
                                )
                              }
                            />
                          </label>
                        )}
                        {scene.transitionToNext.type === 'fade' && (
                          <label>
                            Fade color
                            <input
                              type="color"
                              value={scene.transitionToNext.color}
                              onChange={(event) =>
                                updateStoryGenerationTransition(
                                  scene.id,
                                  'color',
                                  event.currentTarget.value,
                                )
                              }
                            />
                          </label>
                        )}
                      </div>
                    )}
                    {scenePlan && (
                      <details>
                        <summary>
                          Review {scenePlan.operations.length} animation
                          operations
                        </summary>
                        <ol>
                          {scenePlan.operations.map((operation, operationIndex) => (
                            <li key={`${operationIndex}-${operation.tool}`}>
                              <code>{operation.tool}</code>
                              <pre>{JSON.stringify(operation.args, null, 2)}</pre>
                            </li>
                          ))}
                        </ol>
                      </details>
                    )}
                  </article>
                );
              })}
            </div>
          </div>
        )}
      </section>

      <section className="ai-generation-panel" aria-labelledby="ai-generation-title">
        <div className="ai-generation-copy">
          <h2 id="ai-generation-title">Generate with AI</h2>
          <p>
            Describe an animation. Review the supported plan before applying it;
            the model cannot edit the canvas directly.
          </p>
        </div>
        <form className="ai-generation-form" onSubmit={generateAnimationPlan}>
          <label className="visually-hidden" htmlFor="animation-prompt">
            Animation description
          </label>
          <textarea
            id="animation-prompt"
            value={aiPrompt}
            maxLength={4000}
            placeholder="For example: Make the character wave, then walk across the scene."
            onChange={(event) => setAiPrompt(event.currentTarget.value)}
            disabled={aiBusy || storyPreviewActive}
            rows={2}
          />
          <div className="ai-generation-actions">
            <button
              className="tool-button"
              type="button"
              onClick={analyzeCurrentScene}
              disabled={aiBusy || storyPreviewActive}
            >
              Analyze Current Scene
            </button>
            <button
              className="tool-button ai-primary-button"
              type="submit"
              disabled={aiBusy || !aiPrompt.trim() || storyPreviewActive}
            >
              {aiBusy && !aiProgress ? 'Planning…' : 'Generate Animation'}
            </button>
            {(aiBusy || aiPlanState) && (
              <button
                className="tool-button"
                type="button"
                onClick={
                  aiBusy
                    ? cancelAnimationGeneration
                    : () => {
                        setAiPlanState(null);
                      setIsRepairPreview(false);
                      setAiStatus('Plan cancelled. The project was not changed.');
                      }
                }
                disabled={storyPreviewActive}
              >
                {aiBusy ? 'Cancel' : 'Discard Plan'}
              </button>
            )}
            {aiPlanState && (
              <button
                className="tool-button ai-primary-button"
                type="button"
                onClick={applyGeneratedPlan}
                disabled={
                  aiBusy ||
                  storyPreviewActive ||
                  (aiPlanState.repair
                    ? aiPlanState.repair.results.length === 0 ||
                      !aiPlanState.repair.qualityImproved
                    : aiPlanState.plan.operations.length === 0)
                }
              >
                {aiPlanState.repair ? 'Apply Refined Project' : 'Apply Supported Steps'}
              </button>
            )}
            {aiPlanState?.quality.warningCount > 0 &&
              !aiPlanState.repair &&
              aiPlanState.repairAttempts < MAX_SCENE_REFINEMENT_ATTEMPTS && (
                <button
                  className="tool-button"
                  type="button"
                  onClick={proposeSceneRepair}
                  disabled={aiBusy || storyPreviewActive}
                >
                  Propose One Repair Pass
                </button>
              )}
            {aiPlanState && (
              <button
                className="tool-button"
                type="button"
                onClick={() => {
                  setIsRepairPreview((visible) => !visible);
                  if (!isRepairPreview) setCurrentFrame(0);
                }}
                aria-pressed={isRepairPreview}
                disabled={storyPreviewActive}
              >
                {isRepairPreview
                  ? 'Exit Scene Preview'
                  : aiPlanState.repair
                    ? 'Preview Repair on Stage'
                    : 'Preview Planned Scene'}
              </button>
            )}
          </div>
        </form>
        {aiStatus && (
          <div className="ai-generation-status" role="status" aria-live="polite">
            {aiStatus}
            {aiProgress && aiBusy && (
              <span>
                {' '}
                ({aiProgress.completed}/{aiProgress.total} operations validated)
              </span>
            )}
          </div>
        )}
        {aiPlanState && (
          <div className="ai-plan-review" aria-label="Generated animation plan">
            <h3>Plan review</h3>
            <p>{aiPlanState.plan.summary}</p>
            {aiPlanState.quality.intentionalOverlapCount > 0 && (
              <p>
                {aiPlanState.quality.intentionalOverlapCount} scenery overlap(s)
                are classified as intentional layers and excluded from the
                actionable warning count.
              </p>
            )}
            {aiPlanState.quality.warningCount > 0 && (
              <div className="ai-unsupported" role="alert">
                <strong>Scene quality warnings to review:</strong>
                <ul>
                  {aiPlanState.quality.warnings.map((warning, index) => (
                    <li
                      key={`${warning.code}-${warning.objectId}-${warning.partId ?? index}`}
                    >
                      {warning.message}
                      {warning.frames?.length
                        ? ` (frames: ${warning.frames.join(', ')})`
                        : ''}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {aiPlanState.plan.unsupportedCapabilities.length > 0 && (
              <div className="ai-unsupported">
                <strong>Not supported — these steps will not be created:</strong>
                <ul>
                  {aiPlanState.plan.unsupportedCapabilities.map(
                    (capability, index) => (
                      <li key={`${index}-${capability}`}>{capability}</li>
                    ),
                  )}
                </ul>
              </div>
            )}
            <ol className="ai-operation-list">
              {aiPlanState.plan.operations.map((operation, index) => (
                <li key={`${index}-${operation.tool}`}>
                  <code>{operation.tool}</code>
                  <pre>{JSON.stringify(operation.args, null, 2)}</pre>
                </li>
              ))}
              {aiPlanState.plan.operations.length === 0 && (
                <li>No supported operations were generated.</li>
              )}
            </ol>
            {aiPlanState.repair && (
              <div className="ai-repair-review" aria-label="Validated repair proposal">
                <h3>
                  Repair proposal (attempt {aiPlanState.repair.attempt} of{' '}
                  {aiPlanState.repair.attemptLimit})
                </h3>
                <p>{aiPlanState.repair.summary}</p>
                <p>
                  Warnings before: {aiPlanState.repair.qualityChange.beforeWarningCount};
                  {' '}after: {aiPlanState.repair.qualityChange.afterWarningCount}.
                  {' '}{aiPlanState.repair.qualityChange.resolvedWarningCount} resolved;
                  {' '}{aiPlanState.repair.qualityChange.introducedWarningCount} introduced.
                </p>
                <p>
                  {aiPlanState.repair.qualityImproved
                    ? 'This validated preview introduces no new warnings and is available to apply.'
                    : 'This repair is rejected and cannot be applied because it does not improve quality without introducing warnings.'}
                </p>
                {aiPlanState.repair.quality.warnings.length > 0 && (
                  <ul>
                    {aiPlanState.repair.quality.warnings.map((warning, index) => (
                      <li key={`${warning.code}-${warning.objectId}-${index}`}>
                        {warning.message}
                      </li>
                    ))}
                  </ul>
                )}
                <ol className="ai-operation-list">
                  {aiPlanState.repair.plan.operations.map((operation, index) => (
                    <li key={`repair-${index}-${operation.tool}`}>
                      <code>{operation.tool}</code>
                      <pre>{JSON.stringify(operation.args, null, 2)}</pre>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
      </section>

      <div className="editor-content">
        <section
          className="workspace"
          id="scene-editor-panel"
          ref={workspaceRef}
          aria-label={
            storyPreviewActive
              ? 'Read-only story preview'
              : `Editor canvas: ${activeScene?.name ?? 'Scene'}`
          }
        >
          {isRepairPreview && (
            <div className="ai-generation-status" role="status">
              Read-only preview of the generated scene. The project is unchanged
              until you apply the reviewed plan.
            </div>
          )}
          {storyPreviewActive && (
            <div className="ai-generation-status" role="status">
              Read-only story preview. Scene contents remain unchanged; stop
              preview to return to the selected scene editor.
            </div>
          )}
          <div
            className="stage-frame"
            style={{
              width: STAGE_WIDTH * stageScale,
              height: STAGE_HEIGHT * stageScale,
            }}
          >
            <div
              className="stage-scaler"
              style={{ transform: `scale(${stageScale})` }}
            >
              {storyPreviewActive ? (
                <StoryPreview
                  story={story}
                  position={storyPreviewPosition}
                  assetImagesByScene={storySceneAssetImages}
                  stageWidth={STAGE_WIDTH}
                  stageHeight={STAGE_HEIGHT}
                />
              ) : (
                <Stage
                width={STAGE_WIDTH}
                height={STAGE_HEIGHT}
                onMouseDown={(event) => {
                  if (isRepairPreview) return;
                  if (event.target === event.target.getStage()) {
                    setSelectedObjectId(null);
                    setSelectedCharacterPartId(null);
                    setCharacterPartEditing(false);
                    // setSelectedKeyframe(null);
                  }
                }}
                onTouchStart={(event) => {
                  if (isRepairPreview) return;
                  if (event.target === event.target.getStage()) {
                    setSelectedObjectId(null);
                    setSelectedCharacterPartId(null);
                    setCharacterPartEditing(false);
                    // setSelectedKeyframe(null);
                  }
                }}
              >
                <Layer
                  x={
                    STAGE_WIDTH / 2 -
                    evaluatedCamera.x * evaluatedCamera.zoom
                  }
                  y={
                    STAGE_HEIGHT / 2 -
                    evaluatedCamera.y * evaluatedCamera.zoom
                  }
                  scaleX={evaluatedCamera.zoom}
                  scaleY={evaluatedCamera.zoom}
                >
                  {renderSequence.map(({ kind, object, character, part }) => {
                    if (kind === 'arm') {
                      return renderDetachedArm(character, part);
                    }
                    const isSelected = object.id === selectedObjectId;
                    const handleSelect = () => {
                      setSelectedObjectId(object.id);
                      setSelectedCharacterPartId(
                        object.type === 'character'
                          ? object.parts.find((part) => part.parentId === null)
                              ?.id ?? object.parts[0]?.id
                          : object.type === 'assembly'
                            ? object.components[0]?.id
                            : null,
                      );
                      setCharacterPartEditing(false);
                      setAssemblyComponentEditing(false);
                      setSelectedKeyframe(null);
                    };
                    const handleDragEnd = (event) => {
                      const { x, y } = event.target.position();
                      updateObject(object.id, { x, y });
                    };
                    const handleTransformEnd = (event) => {
                      const node = event.target;
                      const scaleX = node.scaleX();
                      const scaleY = node.scaleY();
                      const { x, y } = node.position();
                      const rotation = node.rotation();
                      node.scaleX(1);
                      node.scaleY(1);

                      const currentObject = objects.find(
                        (item) => item.id === object.id,
                      );
                      if (!currentObject) return;

                      const patch = { x, y, rotation };
                      if (
                        currentObject.type === 'character' ||
                        currentObject.type === 'assembly'
                      ) {
                        patch.scaleX = scaleX;
                        patch.scaleY = scaleY;
                      } else if (currentObject.type === 'rectangle') {
                        patch.width = Math.max(
                          5,
                          currentObject.width * scaleX,
                        );
                        patch.height = Math.max(
                          5,
                          currentObject.height * scaleY,
                        );
                      } else if (currentObject.type === 'circle') {
                        patch.radius = Math.max(
                          5,
                          currentObject.radius * Math.max(scaleX, scaleY),
                        );
                      } else if (currentObject.type === 'image') {
                        patch.width = Math.max(
                          1,
                          currentObject.width * scaleX,
                        );
                        patch.height = Math.max(
                          1,
                          currentObject.height * scaleY,
                        );
                      } else {
                        patch.width = Math.max(
                          10,
                          currentObject.width * scaleX,
                        );
                        patch.fontSize = Math.max(
                          5,
                          currentObject.fontSize * scaleY,
                        );
                      }
                      updateObject(object.id, patch);
                    };
                    const sharedProps = {
                      ref: (node) => {
                        if (node) objectRefs.current.set(object.id, node);
                        else objectRefs.current.delete(object.id);
                      },
                      x: object.x,
                      y: object.y,
                      rotation: object.rotation ?? 0,
                      scaleX: object.scaleX ?? 1,
                      scaleY: object.scaleY ?? 1,
                      opacity: object.opacity ?? 1,
                      fill: object.fill,
                      draggable: !isRepairPreview,
                      stroke: isSelected ? '#20242d' : undefined,
                      strokeWidth: isSelected ? 3 : 0,
                      onClick: isRepairPreview ? undefined : handleSelect,
                      onTap: isRepairPreview ? undefined : handleSelect,
                      onDragStart: isRepairPreview ? undefined : handleSelect,
                      onDragEnd: isRepairPreview ? undefined : handleDragEnd,
                      onTransformEnd: isRepairPreview
                        ? undefined
                        : handleTransformEnd,
                    };

                    if (object.type === 'character') {
                      const rootCharacterProps = {
                        ref: (node) => {
                          if (node) objectRefs.current.set(object.id, node);
                          else objectRefs.current.delete(object.id);
                        },
                        x: object.x,
                        y: object.y,
                        rotation: object.rotation ?? 0,
                        scaleX: object.scaleX ?? 1,
                        scaleY: object.scaleY ?? 1,
                        opacity: object.opacity ?? 1,
                        draggable:
                          !isRepairPreview &&
                          !(
                            isSelected &&
                            ((object.type === 'character' && characterPartEditing) ||
                              (object.type === 'assembly' && assemblyComponentEditing))
                          ),
                        onClick: isRepairPreview ? undefined : handleSelect,
                        onTap: isRepairPreview ? undefined : handleSelect,
                        onDragStart: isRepairPreview ? undefined : handleSelect,
                        onDragEnd: isRepairPreview ? undefined : handleDragEnd,
                        onTransformEnd: isRepairPreview
                          ? undefined
                          : handleTransformEnd,
                      };
                      return (
                        <Group key={object.id} {...rootCharacterProps}>
                          {object.parts
                            .filter(
                              (part) =>
                                part.parentId === null &&
                                part.depthOrder === undefined,
                            )
                            .map((part) => renderCharacterPart(object, part))}
                        </Group>
                      );
                    }

                    if (object.type === 'assembly') {
                      const editingComponents =
                        isSelected && assemblyComponentEditing && !isRepairPreview;
                      const selectComponent = (event, componentId) => {
                        event.cancelBubble = true;
                        setSelectedObjectId(object.id);
                        setSelectedCharacterPartId(componentId);
                        setSelectedKeyframe(null);
                      };
                      const renderComponent = (component) => {
                        const displayedComponent = evaluateObjectAtFrame(
                          component,
                          currentFrame,
                        );
                        const children = object.components.filter(
                          (item) => item.parentId === component.id,
                        );
                        const componentSelected =
                          editingComponents &&
                          selectedCharacterPartId === component.id;
                        const componentEventProps = editingComponents
                          ? {
                              onClick: (event) =>
                                selectComponent(event, component.id),
                              onTap: (event) =>
                                selectComponent(event, component.id),
                            }
                          : {};
                        return (
                          <Group
                            key={displayedComponent.id}
                            ref={
                              componentSelected
                                ? selectedAssemblyComponentRef
                                : undefined
                            }
                            x={displayedComponent.x}
                            y={displayedComponent.y}
                            rotation={displayedComponent.rotation ?? 0}
                            scaleX={displayedComponent.scaleX ?? 1}
                            scaleY={displayedComponent.scaleY ?? 1}
                            opacity={displayedComponent.opacity ?? 1}
                            draggable={componentSelected}
                            onClick={componentEventProps.onClick}
                            onTap={componentEventProps.onTap}
                            onDragStart={(event) => {
                              if (event.target !== event.currentTarget) return;
                              event.cancelBubble = true;
                            }}
                            onDragEnd={(event) => {
                              if (event.target !== event.currentTarget) return;
                              event.cancelBubble = true;
                              const { x, y } = event.target.position();
                              updateAssemblyComponent(component.id, { x, y });
                            }}
                            onTransformEnd={(event) => {
                              if (!componentSelected) return;
                              event.cancelBubble = true;
                              const node = event.target;
                              const { x, y } = node.position();
                              updateAssemblyComponent(component.id, {
                                x,
                                y,
                                rotation: node.rotation(),
                                scaleX: node.scaleX(),
                                scaleY: node.scaleY(),
                              });
                            }}
                          >
                            {displayedComponent.type === 'group' ? null : displayedComponent.type === 'rectangle' ? (
                              <Rect
                                x={-displayedComponent.width / 2}
                                y={-displayedComponent.height / 2}
                                width={displayedComponent.width}
                                height={displayedComponent.height}
                                cornerRadius={displayedComponent.cornerRadius}
                                fill={displayedComponent.fill}
                                fillEnabled={displayedComponent.fillEnabled}
                                stroke={displayedComponent.stroke}
                                strokeEnabled={displayedComponent.strokeEnabled}
                                strokeWidth={displayedComponent.strokeWidth}
                                {...componentEventProps}
                              />
                            ) : displayedComponent.type === 'circle' ? (
                              <Circle
                                radius={displayedComponent.radius}
                                fill={displayedComponent.fill}
                                fillEnabled={displayedComponent.fillEnabled}
                                stroke={displayedComponent.stroke}
                                strokeEnabled={displayedComponent.strokeEnabled}
                                strokeWidth={displayedComponent.strokeWidth}
                                {...componentEventProps}
                              />
                            ) : displayedComponent.type === 'path' ? (
                              <Line
                                points={displayedComponent.points}
                                tension={displayedComponent.tension}
                                closed={displayedComponent.closed}
                                fill={displayedComponent.fill}
                                fillEnabled={displayedComponent.fillEnabled}
                                stroke={displayedComponent.stroke}
                                strokeEnabled={displayedComponent.strokeEnabled}
                                strokeWidth={displayedComponent.strokeWidth}
                                lineCap={displayedComponent.strokeLinecap}
                                lineJoin={displayedComponent.strokeLinejoin}
                                {...componentEventProps}
                              />
                            ) : (
                              <Text
                                x={-displayedComponent.width / 2}
                                y={-(displayedComponent.fontSize * 1.3) / 2}
                                text={displayedComponent.text}
                                width={displayedComponent.width}
                                fontSize={displayedComponent.fontSize}
                                fontFamily="Arial"
                                align={displayedComponent.align}
                                fill={displayedComponent.fill}
                                fillEnabled={displayedComponent.fillEnabled}
                                stroke={displayedComponent.stroke}
                                strokeEnabled={displayedComponent.strokeEnabled}
                                strokeWidth={displayedComponent.strokeWidth}
                                {...componentEventProps}
                              />
                            )}
                            {children.map(renderComponent)}
                          </Group>
                        );
                      };
                      return (
                        <Group key={object.id} {...sharedProps}>
                          {object.components
                            .filter((component) => component.parentId === null)
                            .map(renderComponent)}
                        </Group>
                      );
                    }

                    if (object.type === 'rectangle') {
                      return (
                        <Rect
                          key={object.id}
                          {...sharedProps}
                          width={object.width}
                          height={object.height}
                          cornerRadius={4}
                        />
                      );
                    }
                    if (object.type === 'circle') {
                      return (
                        <Circle
                          key={object.id}
                          {...sharedProps}
                          radius={object.radius}
                        />
                      );
                    }
                    if (object.type === 'image') {
                      const image = loadedAssetImages[object.assetId];
                      return image ? (
                        <KonvaImage
                          key={object.id}
                          {...sharedProps}
                          image={image}
                          width={object.width}
                          height={object.height}
                          offsetX={(object.originX ?? 0) * object.width}
                          offsetY={(object.originY ?? 0) * object.height}
                        />
                      ) : null;
                    }
                    return (
                      <Text
                        key={object.id}
                        {...sharedProps}
                        text={object.text}
                        width={object.width}
                        fontSize={object.fontSize}
                        fontFamily="Arial"
                        align={object.align}
                      />
                    );
                  })}
                  {!isRepairPreview && (
                    <Transformer
                    ref={transformerRef}
                    anchorFill="#ffffff"
                    anchorStroke="#3978e8"
                    anchorSize={10}
                    borderStroke="#3978e8"
                    borderStrokeWidth={1.5}
                    // keepRatio={
                    //   selectedObject?.type === 'circle' ||
                    //   selectedObject?.type === 'image'
                    // }
                    // enabledAnchors={
                    //   selectedObject?.type === 'circle' ||
                    //   selectedObject?.type === 'image'
                    //     ? [
                    //         'top-left',
                    //         'top-right',
                    //         'bottom-left',
                    //         'bottom-right',
                    //       ]
                    //     : undefined
                    // }
                    rotateEnabled
                    rotateAnchorOffset={36}
                    />
                  )}
                </Layer>
                </Stage>
              )}
            </div>
          </div>
        </section>

        <aside className="properties-panel" aria-label="Properties panel">
          <h2>Properties</h2>
          <fieldset
            className="story-preview-disabled-fields"
            disabled={storyPreviewActive}
          >
          <section className="camera-panel" aria-label="Camera framing">
            <h3>Camera framing</h3>
            <p>
              Camera center and zoom move the view without changing scene object
              transforms.
            </p>
            {[
              {
                property: 'x',
                label: 'Center X',
                min: -100000,
                max: 100000,
                step: 1,
              },
              {
                property: 'y',
                label: 'Center Y',
                min: -100000,
                max: 100000,
                step: 1,
              },
              {
                property: 'zoom',
                label: 'Zoom',
                min: 0.1,
                max: 5,
                step: 0.1,
              },
            ].map(({ property, label, min, max, step }) => (
              <label className="property-field" key={property}>
                <span>{label}</span>
                <input
                  type="number"
                  min={min}
                  max={max}
                  step={step}
                  value={Number(evaluatedCamera[property].toFixed(2))}
                  onChange={(event) =>
                    updateCameraProperty(property, event.currentTarget.value)
                  }
                  disabled={aiBusy || isRepairPreview || isLoadingProject}
                  aria-label={`Camera ${label}`}
                />
              </label>
            ))}
            <label className="property-field property-field-stacked">
              <span>Camera keyframe easing</span>
              <select
                value={cameraEasing}
                onChange={(event) => setCameraEasing(event.currentTarget.value)}
                disabled={aiBusy || isRepairPreview || isLoadingProject}
                aria-label="Camera keyframe easing"
              >
                <option value="linear">Linear</option>
                <option value="ease-in">Ease in</option>
                <option value="ease-out">Ease out</option>
                <option value="ease-in-out">Ease in/out</option>
              </select>
            </label>
            <button
              className="inspector-keyframe-button"
              onClick={addCameraKeyframes}
              disabled={aiBusy || isRepairPreview || isLoadingProject}
              type="button"
            >
              Keyframe Camera at {currentFrame}
            </button>
            {selectedKeyframe?.target === 'camera' && selectedKeyframeData && (
              <>
                <label className="property-field property-field-stacked">
                  <span>
                    Easing after camera {selectedKeyframe.property} at frame{' '}
                    {selectedKeyframe.frame}
                  </span>
                  <select
                    value={selectedKeyframeData.easing ?? 'linear'}
                    onChange={(event) =>
                      changeSelectedKeyframeEasing(event.currentTarget.value)
                    }
                    disabled={aiBusy || isRepairPreview || isLoadingProject}
                    aria-label="Selected camera keyframe easing"
                  >
                    <option value="linear">Linear</option>
                    <option value="ease-in">Ease in</option>
                    <option value="ease-out">Ease out</option>
                    <option value="ease-in-out">Ease in/out</option>
                  </select>
                </label>
                <button
                  className="inspector-keyframe-button delete-keyframe-button"
                  onClick={deleteSelectedKeyframe}
                  disabled={aiBusy || isRepairPreview || isLoadingProject}
                  type="button"
                >
                  Delete Selected Camera Keyframe
                </button>
              </>
            )}
            {cameraStatus && (
              <output className="camera-status" role="status">
                {cameraStatus}
              </output>
            )}
          </section>
          {!selectedObject ? (
            <p className="empty-properties">Select an object to edit its properties.</p>
          ) : (
            <div className="property-list">
              <div className="selected-type">
                {selectedObject.type[0].toUpperCase() +
                  selectedObject.type.slice(1)}
              </div>
              {renderNumberProperty('X', 'x')}
              {renderNumberProperty('Y', 'y')}
              {selectedObject.type === 'character' ||
              selectedObject.type === 'assembly' ? null : selectedObject.type === 'circle' ? (
                renderNumberProperty('Radius', 'radius', 5)
              ) : (
                <>
                  {renderNumberProperty(
                    'Width',
                    'width',
                    selectedObject.type === 'image'
                      ? 1
                      : selectedObject.type === 'text'
                        ? 10
                        : 5,
                  )}
                  {(selectedObject.type === 'rectangle' ||
                    selectedObject.type === 'image') &&
                    renderNumberProperty(
                      'Height',
                      'height',
                      selectedObject.type === 'image' ? 1 : 5,
                    )}
                </>
              )}
              {renderNumberProperty('Rotation', 'rotation')}
              {renderNumberProperty('Scale X', 'scaleX', 0.01)}
              {renderNumberProperty('Scale Y', 'scaleY', 0.01)}
              {renderNumberProperty('Opacity', 'opacity', 0, 1)}
              {selectedObject.type === 'character' && (
                <>
                  <label className="property-field property-field-stacked">
                    <span>Character name</span>
                    <input
                      type="text"
                      value={selectedObject.name}
                      onChange={(event) =>
                        updateSelectedObject({ name: event.currentTarget.value })
                      }
                    />
                  </label>
                  <div className="character-rig-properties">
                    <h3>Rig part</h3>
                    <label className="action-checkbox">
                      <input
                        type="checkbox"
                        checked={characterPartEditing}
                        onChange={(event) =>
                          setCharacterPartEditing(event.currentTarget.checked)
                        }
                        aria-label="Edit character parts on canvas"
                        disabled={isRepairPreview}
                      />
                      <span>Click or drag body parts on stage</span>
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Body part</span>
                      <select
                        value={selectedCharacterPart.id}
                        onChange={(event) =>
                          setSelectedCharacterPartId(event.currentTarget.value)
                        }
                        aria-label="Character body part"
                      >
                        {selectedObject.parts.map((part) => (
                          <option key={part.id} value={part.id}>
                            {part.id
                              .slice(selectedObject.id.length + 1)
                              .replaceAll('-', ' ')}
                          </option>
                        ))}
                      </select>
                    </label>
                    {renderCharacterPartNumberProperty('Local X', 'x')}
                    {renderCharacterPartNumberProperty('Local Y', 'y')}
                    {selectedCharacterPart.shape !== 'line' && (
                      <>
                        {renderCharacterPartNumberProperty('Width', 'width', 1)}
                        {renderCharacterPartNumberProperty('Height', 'height', 1)}
                      </>
                    )}
                    {selectedCharacterPart.shape === 'roundedRect' &&
                      renderCharacterPartNumberProperty(
                        'Corner radius',
                        'cornerRadius',
                        0,
                        Math.min(
                          selectedCharacterPart.width,
                          selectedCharacterPart.height,
                        ) / 2,
                      )}
                    {renderCharacterPartNumberProperty(
                      'Rotation',
                      'rotation',
                    )}
                    {renderCharacterPartNumberProperty(
                      'Scale X',
                      'scaleX',
                      0.01,
                    )}
                    {renderCharacterPartNumberProperty(
                      'Scale Y',
                      'scaleY',
                      0.01,
                    )}
                    {renderCharacterPartNumberProperty(
                      'Opacity',
                      'opacity',
                      0,
                      1,
                    )}
                    {selectedCharacterPart.shape === 'line' ? (
                      <>
                        {renderProperty(
                          'Line stroke',
                          selectedCharacterPart.stroke,
                          (stroke) =>
                            updateCharacterPart(
                              selectedCharacterPart.id,
                              { stroke },
                              selectedObject.id,
                            ),
                          { type: 'color' },
                        )}
                        {renderCharacterPartNumberProperty(
                          'Stroke width',
                          'strokeWidth',
                          0.1,
                        )}
                        {renderCharacterPartNumberProperty(
                          'Line tension',
                          'tension',
                          0,
                          1,
                        )}
                      </>
                    ) : (
                      renderProperty(
                        'Part fill',
                        selectedCharacterPart.fill,
                        (fill) =>
                          updateCharacterPart(
                            selectedCharacterPart.id,
                            { fill },
                            selectedObject.id,
                          ),
                        { type: 'color' },
                      )
                    )}
                    {/(?:left|right)-upper-arm$/.test(
                      selectedCharacterPart.id.slice(selectedObject.id.length + 1),
                    ) && (
                      <label className="property-field property-field-stacked">
                        <span>Arm depth</span>
                        <select
                          value={selectedCharacterPart.depthOrder ?? 'normal'}
                          onChange={(event) =>
                            updateCharacterPart(
                              selectedCharacterPart.id,
                              event.currentTarget.value === 'normal'
                                ? { depthOrder: undefined }
                                : { depthOrder: event.currentTarget.value },
                              selectedObject.id,
                            )
                          }
                          aria-label="Arm depth order"
                        >
                          <option value="normal">Character layer</option>
                          <option value="behind">Behind characters</option>
                          <option value="front">In front of characters</option>
                        </select>
                      </label>
                    )}
                    <button
                      className="inspector-keyframe-button"
                      onClick={addJointKeyframe}
                      type="button"
                    >
                      Add Joint Rotation Keyframe
                    </button>
                  </div>
                  <div className="character-actions">
                    <h3>Actions</h3>
                    <label className="property-field property-field-stacked">
                      <span>Reusable pose</span>
                      <select
                        value={selectedPose}
                        onChange={(event) =>
                          setSelectedPose(event.currentTarget.value)
                        }
                        aria-label="Character pose"
                      >
                        {CHARACTER_POSES.map((pose) => (
                          <option key={pose} value={pose}>
                            {pose[0].toUpperCase() + pose.slice(1)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      className="inspector-keyframe-button"
                      onClick={applySelectedCharacterPose}
                      type="button"
                    >
                      Apply Editable Pose
                    </button>
                    <h3>Facial expression</h3>
                    <label className="property-field property-field-stacked">
                      <span>Expression</span>
                      <select
                        value={selectedExpression}
                        onChange={(event) => setSelectedExpression(event.currentTarget.value)}
                        aria-label="Character facial expression"
                      >
                        {CHARACTER_EXPRESSIONS.map((expression) => (
                          <option key={expression} value={expression}>
                            {expression[0].toUpperCase() + expression.slice(1)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Expression intensity</span>
                      <input
                        type="number"
                        min="0"
                        max="1"
                        step="0.1"
                        value={expressionIntensity}
                        onChange={(event) => setExpressionIntensity(event.currentTarget.value)}
                        aria-label="Expression intensity"
                      />
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Expression easing</span>
                      <select
                        value={expressionEasing}
                        onChange={(event) => setExpressionEasing(event.currentTarget.value)}
                        aria-label="Expression easing"
                      >
                        <option value="linear">Linear</option>
                        <option value="ease-in">Ease in</option>
                        <option value="ease-out">Ease out</option>
                        <option value="ease-in-out">Ease in-out</option>
                      </select>
                    </label>
                    <label className="action-checkbox">
                      <input
                        type="checkbox"
                        checked={syncExpressionBody}
                        onChange={(event) => setSyncExpressionBody(event.currentTarget.checked)}
                        aria-label="Synchronize expression with body pose"
                      />
                      <span>Sync matching body pose</span>
                    </label>
                    <button
                      className="inspector-keyframe-button"
                      onClick={applySelectedCharacterExpression}
                      type="button"
                    >
                      Apply Facial Expression
                    </button>
                    <label className="property-field property-field-stacked">
                      <span>Hold before next emotion (seconds)</span>
                      <input
                        type="number"
                        min="0"
                        step={1 / FRAME_RATE}
                        value={emotionHoldSeconds}
                        onChange={(event) => setEmotionHoldSeconds(event.currentTarget.value)}
                        aria-label="Emotion hold duration in seconds"
                      />
                    </label>
                    <button
                      className="inspector-keyframe-button"
                      onClick={queueSelectedCharacterEmotion}
                      type="button"
                    >
                      Add Emotion Transition
                    </button>
                    {emotionSequence.length > 0 && (
                      <div className="gesture-sequence-list" aria-label="Emotion sequence steps">
                        <ol>
                          {emotionSequence.map((step, index) => (
                            <li key={`${step.expression}-${index}`}>
                              {step.expression} ({(step.durationFrames / FRAME_RATE).toFixed(1)}s transition, {(step.holdFrames / FRAME_RATE).toFixed(1)}s hold)
                              <button
                                className="inspector-keyframe-button"
                                onClick={() => setEmotionSequence((steps) => steps.filter((_, stepIndex) => stepIndex !== index))}
                                type="button"
                                aria-label={`Remove ${step.expression} from emotion sequence`}
                              >
                                Remove
                              </button>
                            </li>
                          ))}
                        </ol>
                        <button
                          className="inspector-keyframe-button"
                          onClick={applySelectedCharacterEmotionSequence}
                          type="button"
                        >
                          Apply Emotion Sequence
                        </button>
                      </div>
                    )}
                    <h3>Gesture primitive</h3>
                    <label className="property-field property-field-stacked">
                      <span>Gesture</span>
                      <select
                        value={selectedGesture}
                        onChange={(event) => setSelectedGesture(event.currentTarget.value)}
                        aria-label="Character gesture"
                      >
                        {CHARACTER_GESTURES.map((gesture) => (
                          <option key={gesture} value={gesture}>
                            {gesture.split('-').map((word) => word[0].toUpperCase() + word.slice(1)).join(' ')}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Gesture intensity</span>
                      <input
                        type="number"
                        min="0"
                        max="2"
                        step="0.1"
                        value={gestureIntensity}
                        onChange={(event) => setGestureIntensity(event.currentTarget.value)}
                        aria-label="Gesture intensity"
                      />
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Gesture easing</span>
                      <select
                        value={gestureEasing}
                        onChange={(event) => setGestureEasing(event.currentTarget.value)}
                        aria-label="Gesture easing"
                      >
                        <option value="linear">Linear</option>
                        <option value="ease-in">Ease in</option>
                        <option value="ease-out">Ease out</option>
                        <option value="ease-in-out">Ease in-out</option>
                      </select>
                    </label>
                    <button
                      className="inspector-keyframe-button"
                      onClick={applySelectedCharacterGesture}
                      type="button"
                    >
                      Apply Editable Gesture
                    </button>
                    <button
                      className="inspector-keyframe-button"
                      onClick={queueSelectedCharacterGesture}
                      type="button"
                    >
                      Add Gesture to Sequence
                    </button>
                    {gestureSequence.length > 0 && (
                      <div className="gesture-sequence-list" aria-label="Gesture sequence steps">
                        <ol>
                          {gestureSequence.map((step, index) => (
                            <li key={`${step.gesture}-${index}`}>
                              {step.gesture} ({(step.durationFrames / FRAME_RATE).toFixed(1)}s)
                              <button
                                className="inspector-keyframe-button"
                                onClick={() => setGestureSequence((steps) => steps.filter((_, stepIndex) => stepIndex !== index))}
                                type="button"
                                aria-label={`Remove ${step.gesture} from sequence`}
                              >
                                Remove
                              </button>
                            </li>
                          ))}
                        </ol>
                        <button
                          className="inspector-keyframe-button"
                          onClick={applySelectedCharacterGestureSequence}
                          type="button"
                        >
                          Apply Gesture Sequence
                        </button>
                      </div>
                    )}
                    <h3>Two-character interaction</h3>
                    <label className="property-field property-field-stacked">
                      <span>Interaction partner</span>
                      <select
                        value={interactionPartnerId}
                        onChange={(event) =>
                          setInteractionPartnerId(event.currentTarget.value)
                        }
                        aria-label="Interaction partner"
                      >
                        <option value="">Select another character</option>
                        {objects
                          .filter(
                            (object) =>
                              object.type === 'character' &&
                              object.id !== selectedObject.id,
                          )
                          .map((character) => (
                            <option key={character.id} value={character.id}>
                              {character.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Interaction</span>
                      <select
                        value={selectedInteraction}
                        onChange={(event) =>
                          setSelectedInteraction(event.currentTarget.value)
                        }
                        aria-label="Character interaction"
                      >
                        {CHARACTER_INTERACTIONS.map((interaction) => (
                          <option key={interaction} value={interaction}>
                            {interaction === 'hand-holding'
                              ? 'Hand-holding'
                              : interaction === 'hug'
                                ? 'Hug'
                                : 'Handshake'}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Shared travel X (units)</span>
                      <input
                        type="number"
                        value={sharedTravelX}
                        onChange={(event) =>
                          setSharedTravelX(event.currentTarget.value)
                        }
                        aria-label="Interaction shared travel X"
                      />
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Shared travel Y (units)</span>
                      <input
                        type="number"
                        value={sharedTravelY}
                        onChange={(event) =>
                          setSharedTravelY(event.currentTarget.value)
                        }
                        aria-label="Interaction shared travel Y"
                      />
                    </label>
                    <button
                      className="inspector-keyframe-button"
                      onClick={applySelectedCharacterInteraction}
                      disabled={!interactionPartnerId}
                      type="button"
                    >
                      Apply Paired Interaction
                    </button>
                    <label className="property-field property-field-stacked">
                      <span>Action</span>
                      <select
                        value={selectedAction}
                        onChange={(event) =>
                          setSelectedAction(event.currentTarget.value)
                        }
                        aria-label="Character action"
                      >
                        {CHARACTER_ACTIONS.map((action) => (
                          <option key={action} value={action}>
                            {action[0].toUpperCase() + action.slice(1)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Action sequence</span>
                      <input
                        type="text"
                        value={actionSequence}
                        onChange={(event) =>
                          setActionSequence(event.currentTarget.value)
                        }
                        aria-label="Action sequence"
                      />
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Start time (seconds)</span>
                      <input
                        type="number"
                        min="0"
                        step={1 / FRAME_RATE}
                        value={actionStartSeconds}
                        onChange={(event) =>
                          setActionStartSeconds(event.currentTarget.value)
                        }
                        aria-label="Action start time in seconds"
                      />
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Duration (seconds)</span>
                      <input
                        type="number"
                        min={1 / FRAME_RATE}
                        max={durationSeconds}
                        step={1 / FRAME_RATE}
                        value={actionDurationSeconds}
                        onChange={(event) =>
                          setActionDurationSeconds(event.currentTarget.value)
                        }
                        aria-label="Action duration in seconds"
                      />
                    </label>
                    <label className="action-checkbox">
                      <input
                        type="checkbox"
                        checked={actionLoops}
                        disabled={selectedAction === 'idle'}
                        onChange={(event) =>
                          setActionLoops(event.currentTarget.checked)
                        }
                        aria-label="Loop action"
                      />
                      <span>Loop action</span>
                    </label>
                    <label className="action-checkbox">
                      <input
                        type="checkbox"
                        checked={replaceActionKeyframes}
                        onChange={(event) =>
                          setReplaceActionKeyframes(
                            event.currentTarget.checked,
                          )
                        }
                        aria-label="Replace overlapping action keyframes"
                      />
                      <span>Replace overlapping joint keys</span>
                    </label>
                    <button
                      className="inspector-keyframe-button"
                      onClick={applySelectedCharacterAction}
                      type="button"
                    >
                      Apply Action
                    </button>
                    <h3>Path walking</h3>
                    <label className="property-field property-field-stacked">
                      <span>Editable path</span>
                      <select
                        value={walkPathId}
                        onChange={(event) => setWalkPathId(event.currentTarget.value)}
                        aria-label="Walking path"
                      >
                        <option value="">Auto-select first path</option>
                        {objects
                          .filter(
                            (object) =>
                              object.type === 'assembly' &&
                              object.components.some((component) => component.type === 'path'),
                          )
                          .map((path) => (
                            <option key={path.id} value={path.id}>
                              {path.name}
                            </option>
                          ))}
                      </select>
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Walking easing</span>
                      <select
                        value={walkEasing}
                        onChange={(event) => setWalkEasing(event.currentTarget.value)}
                        aria-label="Walking easing"
                      >
                        <option value="linear">Linear</option>
                        <option value="ease-in">Ease in</option>
                        <option value="ease-out">Ease out</option>
                        <option value="ease-in-out">Ease in-out</option>
                      </select>
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Stride length (scene units)</span>
                      <input
                        type="number"
                        min="1"
                        step="1"
                        value={walkStrideLength}
                        onChange={(event) => setWalkStrideLength(event.currentTarget.value)}
                        aria-label="Walking stride length"
                      />
                    </label>
                    <button
                      className="inspector-keyframe-button"
                      onClick={applySelectedSynchronizedWalk}
                      type="button"
                    >
                      Apply Synchronized Walk
                    </button>
                    <button
                      className="inspector-keyframe-button"
                      onClick={applySelectedCharacterSequence}
                      type="button"
                    >
                      Apply Sequence
                    </button>
                    {actionStatus && (
                      <p className="action-status" role="status">
                        {actionStatus}
                      </p>
                    )}
                  </div>
                </>
              )}
              {selectedObject.type === 'assembly' && (
                <>
                  <label className="property-field property-field-stacked">
                    <span>Assembly name</span>
                    <input
                      type="text"
                      value={selectedObject.name}
                      onChange={(event) =>
                        updateSelectedObject({ name: event.currentTarget.value })
                      }
                    />
                  </label>
                  <div className="character-rig-properties">
                    <h3>Assembly component</h3>
                    <label className="action-checkbox">
                      <input
                        type="checkbox"
                        checked={assemblyComponentEditing}
                        onChange={(event) =>
                          setAssemblyComponentEditing(event.currentTarget.checked)
                        }
                        aria-label="Edit assembly components on canvas"
                        disabled={isRepairPreview}
                      />
                      <span>Click or drag components on stage</span>
                    </label>
                    <label className="property-field property-field-stacked">
                      <span>Component</span>
                      <select
                        value={selectedAssemblyComponent.id}
                        onChange={(event) =>
                          setSelectedCharacterPartId(event.currentTarget.value)
                        }
                        aria-label="Assembly component"
                      >
                        {selectedObject.components.map((component) => (
                          <option key={component.id} value={component.id}>
                            {component.id
                              .slice(selectedObject.id.length + 1)
                              .replaceAll('_', ' ')
                              .replaceAll('-', ' ')}
                          </option>
                        ))}
                      </select>
                    </label>
                    {['x', 'y', 'rotation', 'scaleX', 'scaleY', 'opacity'].map((property) =>
                      renderProperty(
                        ['x', 'y', 'rotation'].includes(property)
                          ? `Local ${property.toUpperCase()}`
                          : property === 'opacity'
                            ? 'Opacity'
                            : property === 'scaleX'
                              ? 'Scale X'
                              : 'Scale Y',
                        selectedAssemblyComponent[property] ??
                          (['scaleX', 'scaleY', 'opacity'].includes(property)
                            ? 1
                            : 0),
                        (value) => {
                          const number = Number(value);
                          if (
                            !Number.isFinite(number) ||
                            (['scaleX', 'scaleY'].includes(property) && number < 0.01) ||
                            (property === 'opacity' && (number < 0 || number > 1))
                          ) return;
                          updateAssemblyComponent(
                            selectedAssemblyComponent.id,
                            { [property]: number },
                          );
                        },
                        {
                          min: ['scaleX', 'scaleY'].includes(property)
                            ? 0.01
                            : property === 'opacity'
                              ? 0
                              : undefined,
                          max: property === 'opacity' ? 1 : undefined,
                          step: ['scaleX', 'scaleY', 'opacity'].includes(property)
                            ? 0.05
                            : 1,
                        },
                      ),
                    )}
                    {selectedAssemblyComponent.type === 'rectangle' &&
                      ['width', 'height'].map((property) =>
                        renderProperty(
                          property[0].toUpperCase() + property.slice(1),
                          selectedAssemblyComponent[property],
                          (value) => {
                            const number = Number(value);
                            if (!Number.isFinite(number) || number < 1) return;
                            updateAssemblyComponent(
                              selectedAssemblyComponent.id,
                              { [property]: number },
                            );
                          },
                          { min: 1 },
                        ),
                      )}
                    {selectedAssemblyComponent.type === 'circle' &&
                      renderProperty(
                        'Radius',
                        selectedAssemblyComponent.radius,
                        (value) => {
                          const number = Number(value);
                          if (!Number.isFinite(number) || number < 1) return;
                          updateAssemblyComponent(
                            selectedAssemblyComponent.id,
                            { radius: number },
                          );
                        },
                        { min: 1 },
                      )}
                    {selectedAssemblyComponent.type === 'text' && (
                      <>
                        <label className="property-field property-field-stacked">
                          <span>Component text</span>
                          <input
                            type="text"
                            value={selectedAssemblyComponent.text}
                            onChange={(event) =>
                              updateAssemblyComponent(
                                selectedAssemblyComponent.id,
                                { text: event.currentTarget.value },
                              )
                            }
                          />
                        </label>
                        {['width', 'fontSize'].map((property) =>
                          renderProperty(
                            property === 'fontSize' ? 'Font size' : 'Width',
                            selectedAssemblyComponent[property],
                            (value) => {
                              const number = Number(value);
                              if (!Number.isFinite(number) || number < 1) return;
                              updateAssemblyComponent(
                                selectedAssemblyComponent.id,
                                { [property]: number },
                              );
                            },
                            { min: 1 },
                          ),
                        )}
                      </>
                    )}
                    {selectedAssemblyComponent.type === 'path' && (
                      <>
                        <label className="property-field property-field-stacked">
                          <span>Path points (local x/y pairs)</span>
                          <textarea
                            rows={4}
                            aria-label="Path points"
                            value={
                              pathPointsDraft ??
                              selectedAssemblyComponent.points.join(', ')
                            }
                            onChange={(event) => {
                              const draft = event.currentTarget.value;
                              setPathPointsDraft(draft);
                              const points = draft
                                .split(/[,\s]+/)
                                .filter(Boolean)
                                .map(Number);
                              if (
                                points.length < 4 ||
                                points.length > 256 ||
                                points.length % 2 !== 0 ||
                                points.some((point) => !Number.isFinite(point))
                              ) {
                                return;
                              }
                              updateAssemblyComponent(
                                selectedAssemblyComponent.id,
                                { points },
                              );
                            }}
                          />
                        </label>
                        {renderProperty(
                          'Curve tension',
                          selectedAssemblyComponent.tension,
                          (value) => {
                            const tension = Number(value);
                            if (!Number.isFinite(tension) || tension < 0 || tension > 1.5) return;
                            updateAssemblyComponent(
                              selectedAssemblyComponent.id,
                              { tension },
                            );
                          },
                          { min: 0, max: 1.5, step: 0.05 },
                        )}
                        <label className="action-checkbox">
                          <input
                            type="checkbox"
                            checked={selectedAssemblyComponent.closed}
                            onChange={(event) =>
                              updateAssemblyComponent(
                                selectedAssemblyComponent.id,
                                { closed: event.currentTarget.checked },
                              )
                            }
                            aria-label="Close path"
                          />
                          <span>Close path</span>
                        </label>
                      </>
                    )}
                    {selectedAssemblyComponent.type !== 'group' && (
                      <>
                        <label className="action-checkbox">
                          <input
                            type="checkbox"
                            checked={selectedAssemblyComponent.fillEnabled}
                            onChange={(event) =>
                              updateAssemblyComponent(
                                selectedAssemblyComponent.id,
                                { fillEnabled: event.currentTarget.checked },
                              )
                            }
                            aria-label="Enable component fill"
                          />
                          <span>Enable fill</span>
                        </label>
                        {renderProperty(
                          'Component fill',
                          selectedAssemblyComponent.fill,
                          (fill) =>
                            updateAssemblyComponent(
                              selectedAssemblyComponent.id,
                              { fill },
                            ),
                          { type: 'color' },
                        )}
                        <label className="action-checkbox">
                          <input
                            type="checkbox"
                            checked={selectedAssemblyComponent.strokeEnabled}
                            onChange={(event) =>
                              updateAssemblyComponent(
                                selectedAssemblyComponent.id,
                                { strokeEnabled: event.currentTarget.checked },
                              )
                            }
                            aria-label="Enable component stroke"
                          />
                          <span>Enable stroke</span>
                        </label>
                        {renderProperty(
                          'Stroke color',
                          selectedAssemblyComponent.stroke,
                          (stroke) =>
                            updateAssemblyComponent(
                              selectedAssemblyComponent.id,
                              { stroke },
                            ),
                          { type: 'color' },
                        )}
                        {renderProperty(
                          'Stroke width',
                          selectedAssemblyComponent.strokeWidth,
                          (value) => {
                            const strokeWidth = Number(value);
                            if (!Number.isFinite(strokeWidth) || strokeWidth < 0) return;
                            updateAssemblyComponent(
                              selectedAssemblyComponent.id,
                              { strokeWidth },
                            );
                          },
                          { min: 0 },
                        )}
                      </>
                    )}
                    <button
                      className="inspector-keyframe-button"
                      onClick={addJointKeyframe}
                      type="button"
                    >
                      Add Component Rotation Keyframe
                    </button>
                  </div>
                </>
              )}
              {selectedObject.type === 'text' && (
                <>
                  <label className="property-field property-field-stacked">
                    <span>Text</span>
                    <textarea
                      rows={3}
                      value={selectedObject.text}
                      onChange={(event) =>
                        updateSelectedObject({ text: event.currentTarget.value })
                      }
                    />
                  </label>
                  {renderNumberProperty('Font size', 'fontSize', 5)}
                  <label className="property-field">
                    <span>Alignment</span>
                    <select
                      value={selectedObject.align}
                      onChange={(event) =>
                        updateSelectedObject({ align: event.currentTarget.value })
                      }
                    >
                      <option value="left">Left</option>
                      <option value="center">Center</option>
                      <option value="right">Right</option>
                    </select>
                  </label>
                </>
              )}
              {selectedObject.type === 'image' && (
                <>
                  <label className="property-field property-field-stacked">
                    <span>Artwork asset</span>
                    <select
                      value={selectedObject.assetId}
                      onChange={(event) =>
                        updateSelectedObject({
                          assetId: event.currentTarget.value,
                        })
                      }
                    >
                      {assets.map((asset) => (
                        <option key={asset.id} value={asset.id}>
                          {asset.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="property-field property-field-stacked">
                    <span>Object name</span>
                    <input
                      type="text"
                      value={selectedObject.name}
                      onChange={(event) =>
                        updateSelectedObject({ name: event.currentTarget.value })
                      }
                    />
                  </label>
                  <label className="property-field">
                    <span>Origin X (%)</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={Math.round((selectedObject.originX ?? 0) * 100)}
                      onChange={(event) => {
                        const percent = Number(event.currentTarget.value);
                        if (!Number.isFinite(percent) || percent < 0 || percent > 100) return;
                        updateSelectedObject({ originX: percent / 100 });
                      }}
                    />
                  </label>
                  <label className="property-field">
                    <span>Origin Y (%)</span>
                    <input
                      type="number"
                      min="0"
                      max="100"
                      step="1"
                      value={Math.round((selectedObject.originY ?? 0) * 100)}
                      onChange={(event) => {
                        const percent = Number(event.currentTarget.value);
                        if (!Number.isFinite(percent) || percent < 0 || percent > 100) return;
                        updateSelectedObject({ originY: percent / 100 });
                      }}
                    />
                  </label>
                </>
              )}
              {selectedObject.type !== 'character' &&
                selectedObject.type !== 'assembly' &&
                selectedObject.type !== 'image' &&
                renderProperty(
                  'Fill',
                  selectedObject.fill,
                  (fill) => updateSelectedObject({ fill }),
                  { type: 'color' },
                )}
              <div className="animation-properties">
                <h3>Animation</h3>
                <label className="property-field property-field-stacked">
                  <span>Property to keyframe</span>
                  <select
                    value={selectedAnimatedProperty}
                    onChange={(event) =>
                      setSelectedAnimatedProperty(event.currentTarget.value)
                    }
                    aria-label="Property to keyframe"
                  >
                    {ANIMATABLE_PROPERTIES.map((property) => (
                      <option key={property} value={property}>
                        {property}
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="inspector-keyframe-button"
                  onClick={addKeyframe}
                  type="button"
                >
                  Add / Update Keyframe
                </button>
                {selectedKeyframeData &&
                  selectedKeyframe?.objectId === selectedObject.id && (
                    <>
                      <label className="property-field property-field-stacked">
                        <span>
                          Easing after {selectedKeyframe.property} at frame{' '}
                          {selectedKeyframe.frame}
                        </span>
                        <select
                          value={selectedKeyframeData.easing ?? 'linear'}
                          onChange={(event) =>
                            changeSelectedKeyframeEasing(
                              event.currentTarget.value,
                            )
                          }
                          aria-label="Selected keyframe easing"
                        >
                          <option value="linear">Linear</option>
                          <option value="ease-in">Ease in</option>
                          <option value="ease-out">Ease out</option>
                          <option value="ease-in-out">Ease in/out</option>
                        </select>
                      </label>
                      <button
                        className="inspector-keyframe-button delete-keyframe-button"
                        onClick={deleteSelectedKeyframe}
                        type="button"
                      >
                        Delete Selected Keyframe
                      </button>
                    </>
                  )}
              </div>
            </div>
          )}
          </fieldset>
        </aside>
      </div>

      <section className="timeline-panel" aria-label="Animation timeline">
        <div className="timeline-heading">
          <div className="timeline-title">
            <h2>Timeline</h2>
            <span>{FRAME_RATE} FPS</span>
            <button
              className="add-keyframe-button"
              // onClick={addKeyframe}
              // disabled={!selectedObject}
              type="button"
              // title={
              //   selectedObject
              //     ? `Record ${selectedObject.type} position at ${currentTime.toFixed(2)} seconds`
              //     : 'Select an object to add a keyframe'
              // }
            >
              Add Keyframe
            </button>
            <div className="playback-controls" role="group" aria-label="Playback controls">
              <button
                className="playback-button"
                onClick={goToStart}
                type="button"
                aria-label="Go to start"
                title="Go to start"
              >
                |◀
              </button>
              <button
                className="playback-button playback-toggle"
                onClick={
                  playbackState === 'playing' ? pausePlayback : startPlayback
                }
                type="button"
                aria-label={playbackState === 'playing' ? 'Pause' : 'Play'}
                title={playbackState === 'playing' ? 'Pause' : 'Play'}
              >
                {playbackState === 'playing' ? 'Ⅱ' : '▶'}
              </button>
              <button
                className="playback-button"
                onClick={stopPlayback}
                type="button"
                aria-label="Stop"
                title="Stop"
              >
                ■
              </button>
            </div>
            <output className="playback-time" aria-live="off">
              {formatTime(currentTime)} / {formatTime(durationSeconds)}
            </output>
          </div>
          <label className="duration-control">
            <span>Duration</span>
            <input
              type="number"
              min="1"
              max="600"
              step="0.5"
              value={durationSeconds}
              onChange={(event) => changeDuration(event.currentTarget.value)}
              aria-label="Animation duration in seconds"
              disabled={storyPreviewActive}
            />
            <span>sec</span>
          </label>
          <label className="current-time-control">
            <span>Current time</span>
            <input
              type="number"
              min="0"
              max={durationSeconds}
              step={1 / FRAME_RATE}
              value={Number(currentTime.toFixed(3))}
              onChange={(event) =>
                setTimelineTime(Number(event.currentTarget.value) || 0)
              }
              aria-label="Current time in seconds"
            />
            <span>s</span>
          </label>
        </div>

        <div className="timeline-body">
          <div className="track-label-column">
            <div className="track-label-header">CAMERA / OBJECTS</div>
            {cameraTimelineRows.map((row) => (
              <div className="track-label camera-track-label" key={row.property}>
                <span className="track-type-icon camera" />
                <span>{row.label}</span>
              </div>
            ))}
            {timelineRows.map((row) => (
              <button
                className={`track-label${row.objectId === selectedObjectId && (!row.partId || row.partId === selectedCharacterPartId) ? ' selected' : ''}${row.partId ? ' part-track-label' : ''}`}
                key={`${row.objectId}-${row.partId ?? 'root'}`}
                onClick={() => {
                  setSelectedObjectId(row.objectId);
                  setSelectedCharacterPartId(row.partId);
                  if (row.type !== 'character' || !row.partId) {
                    setCharacterPartEditing(false);
                  }
                  setSelectedKeyframe(null);
                }}
                type="button"
              >
                <span className={`track-type-icon ${row.type}`} />
                <span>{row.label}</span>
              </button>
            ))}
          </div>

          <div
            className="timeline-scroll"
            ref={timelineViewportRef}
            onPointerDown={handleTimelinePointerDown}
            onPointerMove={handleTimelinePointerMove}
            onPointerUp={handleTimelinePointerUp}
            onPointerCancel={handleTimelinePointerUp}
            role="group"
            aria-label="Timeline ruler, camera, and object tracks. Click or drag to scrub."
          >
            <div
              className="timeline-content"
              style={{ width: timelineWidth }}
            >
              <div className="timeline-ruler">
                {Array.from(
                  { length: Math.floor(durationSeconds) + 1 },
                  (_, second) => (
                  <div
                    className="ruler-tick"
                    key={second}
                    style={{ left: `${second * PIXELS_PER_SECOND}px` }}
                  >
                    <span>{second}s</span>
                  </div>
                  ),
                )}
                {durationSeconds % 1 !== 0 && (
                  <div
                    className="ruler-tick"
                    style={{ left: `${timelineWidth}px` }}
                  >
                    <span>{durationSeconds}s</span>
                  </div>
                )}
              </div>
              <div className="timeline-tracks">
                {allTimelineRows.map((row) => {
                  const isCameraTrack = row.target === 'camera';
                  const properties = isCameraTrack
                    ? [row.property]
                    : ANIMATABLE_PROPERTIES;
                  const isTrackSelected = isCameraTrack
                    ? selectedKeyframe?.target === 'camera' &&
                      selectedKeyframe.property === row.property
                    : row.objectId === selectedObjectId &&
                      (!row.partId || row.partId === selectedCharacterPartId);

                  return (
                    <div
                      className={`timeline-track${isCameraTrack ? ' camera-timeline-track' : ''}${isTrackSelected ? ' selected' : ''}`}
                      data-track-id={isCameraTrack ? undefined : row.objectId}
                      key={
                        isCameraTrack
                          ? `camera-${row.property}`
                          : `${row.objectId}-${row.partId ?? 'root'}`
                      }
                      onClick={
                        isCameraTrack
                          ? undefined
                          : () => {
                              setSelectedObjectId(row.objectId);
                              setSelectedCharacterPartId(row.partId);
                              if (row.type !== 'character' || !row.partId) {
                                setCharacterPartEditing(false);
                              }
                              setSelectedKeyframe(null);
                            }
                      }
                      role="group"
                      aria-label={`${isCameraTrack ? 'Camera' : 'Select'} ${row.label} track`}
                    >
                      <span
                        className="track-grid"
                        style={{
                          backgroundSize: `${PIXELS_PER_SECOND}px 100%`,
                        }}
                      />
                      {properties.flatMap((property, propertyIndex) =>
                        (isCameraTrack
                          ? row.keyframes
                          : row.keyframes?.[property] ?? []
                        ).map((keyframe) => {
                          const isSelected = isCameraTrack
                            ? selectedKeyframe?.target === 'camera' &&
                              selectedKeyframe.property === property &&
                              selectedKeyframe.frame === keyframe.frame
                            : selectedKeyframe?.objectId === row.objectId &&
                              selectedKeyframe?.partId === row.partId &&
                              selectedKeyframe.property === property &&
                              selectedKeyframe.frame === keyframe.frame;
                          const drag = keyframeDragRef.current;
                          const isDraggedKeyframe = isCameraTrack
                            ? drag?.target === 'camera' &&
                              drag.property === property &&
                              drag.fromFrame === keyframe.frame
                            : drag?.target !== 'camera' &&
                              drag?.objectId === row.objectId &&
                              drag?.partId === row.partId &&
                              drag?.property === property &&
                              drag?.fromFrame === keyframe.frame;
                          const markerFrame =
                            isDraggedKeyframe && draggedKeyframeFrame !== null
                              ? draggedKeyframeFrame
                              : keyframe.frame;

                          return (
                            <button
                              className={`keyframe-marker${row.partId ? ' character-keyframe-marker' : ''}${isCameraTrack ? ' camera-keyframe-marker' : ''}${isSelected ? ' selected' : ''}`}
                              key={`${property}-${keyframe.frame}`}
                              data-keyframe-marker
                              disabled={
                                isCameraTrack &&
                                (isRepairPreview || aiBusy || isLoadingProject)
                              }
                              style={{
                                left: `${(markerFrame / FRAME_RATE) * PIXELS_PER_SECOND}px`,
                                top: `${((propertyIndex + 0.5) / properties.length) * 100}%`,
                              }}
                              onPointerDown={(event) =>
                                isCameraTrack
                                  ? handleCameraKeyframePointerDown(
                                      event,
                                      property,
                                      keyframe.frame,
                                    )
                                  : handleKeyframePointerDown(
                                      event,
                                      row.objectId,
                                      row.partId,
                                      property,
                                      keyframe.frame,
                                    )
                              }
                              onPointerMove={handleKeyframePointerMove}
                              onPointerUp={finishKeyframeDrag}
                              onPointerCancel={finishKeyframeDrag}
                              onClick={(event) =>
                                isCameraTrack
                                  ? handleCameraKeyframeClick(
                                      event,
                                      property,
                                      keyframe.frame,
                                    )
                                  : handleKeyframeClick(
                                      event,
                                      row.objectId,
                                      row.partId,
                                      property,
                                      keyframe.frame,
                                    )
                              }
                              type="button"
                              aria-label={`Select ${property} keyframe at ${(keyframe.frame / FRAME_RATE).toFixed(2)} seconds for ${row.label}`}
                              title={`${row.label} ${property}: ${(keyframe.frame / FRAME_RATE).toFixed(2)}s, ${keyframe.value}`}
                            />
                          );
                        }),
                      )}
                    </div>
                  );
                })}
                {objects.length === 0 && (
                  <div className="timeline-empty">
                    Camera tracks are ready. Add objects to animate the scene.
                  </div>
                )}
              </div>
              <div
                className="timeline-playhead"
                style={{
                left: `${currentTime * PIXELS_PER_SECOND}px`,
                }}
                aria-hidden="true"
              >
                <span className="playhead-cap" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {artworkGenerationOpen && (
        <div className="artwork-import-backdrop">
          <section
            className="artwork-import-dialog artwork-generation-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="artwork-generation-title"
          >
            <header className="artwork-import-heading">
              <div>
                <h2 id="artwork-generation-title">Generate custom artwork</h2>
                <p>
                  Describe any character or object. The provider receives your
                  description and generation instructions, not project contents.
                  The result is validated through the artwork import pipeline
                  before it can be applied. Raster output remains a single image
                  object; its pixels are not individually editable.
                </p>
              </div>
            </header>
            <form
              className="artwork-generation-form"
              onSubmit={generateCustomArtwork}
            >
              <label htmlFor="custom-artwork-prompt">
                Character or object description
              </label>
              <textarea
                id="custom-artwork-prompt"
                className="artwork-generation-prompt"
                value={artworkGenerationPrompt}
                maxLength={4000}
                rows={4}
                placeholder="For example: A tiny blue robot with expressive eyes, two articulated arms, and a rounded body."
                onChange={(event) =>
                  setArtworkGenerationPrompt(event.currentTarget.value)
                }
                disabled={artworkGenerationBusy}
              />
              <label htmlFor="custom-artwork-format">Output format</label>
              <select
                id="custom-artwork-format"
                className="artwork-generation-format"
                value={artworkGenerationFormat}
                onChange={(event) =>
                  setArtworkGenerationFormat(event.currentTarget.value)
                }
                disabled={artworkGenerationBusy}
              >
                <option value="svg">SVG — editable components where supported</option>
                <option value="png">PNG — single raster image</option>
                <option value="webp">WebP — single raster image</option>
              </select>
              {artworkGenerationStatus && (
                <p className="artwork-generation-status" role="status" aria-live="polite">
                  {artworkGenerationStatus}
                </p>
              )}
              <div className="artwork-import-actions">
                <button
                  className="tool-button"
                  onClick={cancelCustomArtworkGeneration}
                  type="button"
                >
                  {artworkGenerationBusy ? 'Cancel generation' : 'Cancel'}
                </button>
                <button
                  className="tool-button ai-primary-button"
                  type="submit"
                  disabled={
                    artworkGenerationBusy || !artworkGenerationPrompt.trim()
                  }
                >
                  {artworkGenerationBusy
                    ? 'Generating…'
                    : `Generate ${artworkGenerationFormat.toUpperCase()}`}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}

      {pendingArtworkImport && (
        <div className="artwork-import-backdrop">
          <section
            className="artwork-import-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="artwork-import-title"
          >
            <header className="artwork-import-heading">
              <div>
                <h2 id="artwork-import-title">Review artwork import</h2>
                <p>
                  Nothing is added to the project until you apply this import.
                  Original files are retained as project assets.
                </p>
                {pendingArtworkImport.generation && (
                  <>
                    <p>{pendingArtworkImport.generation.description}</p>
                    {pendingArtworkImport.generation.format !== 'svg' && (
                      <p>
                        Representation: {pendingArtworkImport.generation.format.toUpperCase()} raster image.
                        It will be added as one image object, not as individually editable parts.
                      </p>
                    )}
                    {pendingArtworkImport.generation.limitations.length > 0 && (
                      <ul className="artwork-generation-limitations">
                        {pendingArtworkImport.generation.limitations.map(
                          (limitation, index) => (
                            <li key={`${index}-${limitation}`}>{limitation}</li>
                          ),
                        )}
                      </ul>
                    )}
                  </>
                )}
              </div>
            </header>
            <div className="artwork-import-list">
              {pendingArtworkImport.entries.map((entry, entryIndex) => {
                const componentDepths = new Map();
                const qualityFindings = entry.quality?.findings.slice(0, 12) ?? [];
                for (const component of entry.assembly?.components ?? []) {
                  componentDepths.set(
                    component.id,
                    component.parentId
                      ? (componentDepths.get(component.parentId) ?? 0) + 1
                      : 0,
                  );
                }
                return (
                  <article className="artwork-import-item" key={entry.asset.id}>
                    <img
                      src={entry.asset.dataUrl}
                      alt={`Preview of ${entry.asset.name}`}
                    />
                    <div className="artwork-import-details">
                      <h3>{entry.asset.name}</h3>
                      <p>
                        {entry.asset.kind === 'raster'
                          ? 'Raster artwork will be added as one image object; its pixels are not separated into editable parts.'
                          : entry.assembly
                            ? `${entry.asset.editableParts.length} editable SVG components in a transformable assembly.`
                            : `SVG will be retained as one image object because editable conversion was unavailable: ${entry.diagnostic}`}
                      </p>
                      {entry.assembly && (
                        <ul className="artwork-component-list" aria-label="Converted SVG component hierarchy">
                          {entry.assembly.components.slice(1).map((component) => (
                            <li
                              key={component.id}
                              style={{
                                paddingInlineStart: `${Math.max(0, (componentDepths.get(component.id) ?? 1) - 1) * 14}px`,
                              }}
                            >
                              {component.id.replace(`${entry.assembly.id}_`, '').replaceAll('-', ' ')}
                              <span>{component.type}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                      {entry.quality && (
                        <section
                          className="artwork-quality-report"
                          aria-label={`SVG quality report for ${entry.asset.name}`}
                        >
                          <strong>
                            Quality check: {entry.quality.valid ? 'no structural errors' : 'review required'}
                          </strong>
                          <p>
                            {entry.quality.editableComponents} editable component
                            {entry.quality.editableComponents === 1 ? '' : 's'};{' '}
                            {entry.quality.nonEditableComponents} not individually editable.
                          </p>
                          {entry.quality.findings.length > 0 && (
                            <ul>
                              {qualityFindings.map((finding, findingIndex) => (
                                <li
                                  className={`artwork-quality-${finding.severity}`}
                                  key={`${finding.code}-${finding.elementId ?? findingIndex}`}
                                >
                                  {finding.message}
                                </li>
                              ))}
                              {entry.quality.findings.length > qualityFindings.length && (
                                <li>
                                  {entry.quality.findings.length - qualityFindings.length} additional finding
                                  {entry.quality.findings.length - qualityFindings.length === 1 ? '' : 's'} omitted.
                                </li>
                              )}
                            </ul>
                          )}
                          {entry.quality.repairPreview && !entry.originalEntry && (
                            <>
                              <p>
                                Safe deterministic repairs are available for preview.
                                Unsupported artwork will not be rewritten.
                              </p>
                              <ul>
                                {entry.quality.repairPreview.actions.map((action) => (
                                  <li key={action}>{action}</li>
                                ))}
                              </ul>
                              <button
                                className="tool-button"
                                onClick={() => previewArtworkRepair(entryIndex)}
                                type="button"
                              >
                                Preview safe repairs
                              </button>
                            </>
                          )}
                          {entry.originalEntry && (
                            <>
                              <p>
                                Repaired preview. The original source will also be
                                preserved as “{entry.originalAsset.name}”.
                              </p>
                              <details className="artwork-original-preview">
                                <summary>View original artwork</summary>
                                <img
                                  src={entry.originalAsset.dataUrl}
                                  alt={`Original ${entry.originalAsset.name}`}
                                />
                              </details>
                              <button
                                className="tool-button"
                                onClick={() => useOriginalArtwork(entryIndex)}
                                type="button"
                              >
                                Use original instead
                              </button>
                            </>
                          )}
                        </section>
                      )}
                      {entry.rasterMetadata && (
                        <section
                          className="artwork-quality-report"
                          aria-label={`Raster validation report for ${entry.asset.name}`}
                        >
                          <strong>Raster validation: passed</strong>
                          <p>
                            {entry.rasterMetadata.format.toUpperCase()} ·{' '}
                            {entry.rasterMetadata.width} × {entry.rasterMetadata.height}px ·{' '}
                            {entry.rasterMetadata.megapixels} MP ·{' '}
                            {(entry.rasterMetadata.byteLength / 1024).toFixed(1)} KB
                          </p>
                          <p>
                            Transparency encoding:{' '}
                            {entry.rasterMetadata.hasTransparency ? 'present' : 'not detected'}.
                            {entry.rasterMetadata.isAnimated ? ' Animated WebP.' : ''}
                          </p>
                          <p>One image object; pixels are not individually editable.</p>
                        </section>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
            <div className="artwork-import-actions">
              <button
                className="tool-button"
                onClick={cancelArtworkImport}
                type="button"
              >
                Cancel
              </button>
              <button
                className="tool-button ai-primary-button"
                onClick={applyArtworkImport}
                type="button"
                autoFocus
              >
                Apply import to stage
              </button>
            </div>
          </section>
        </div>
      )}

      <footer className="statusbar">
        <span>
          Stage <strong>{STAGE_WIDTH} × {STAGE_HEIGHT}</strong>
        </span>
        <span>
          {objects.length} {objects.length === 1 ? 'object' : 'objects'}
        </span>
      </footer>
    </main>
  );
}

export default App;
