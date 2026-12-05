import { EASING_TYPES, evaluateProperty } from './animation.js';

export const CAMERA_PROPERTIES = ['x', 'y', 'zoom'];
export const CAMERA_MIN_ZOOM = 0.1;
export const CAMERA_MAX_ZOOM = 5;
export const CAMERA_COORDINATE_LIMIT = 100000;
export const CAMERA_FRAME_RATE = 30;

export function createDefaultCamera(width = 1280, height = 720) {
  return {
    x: width / 2,
    y: height / 2,
    zoom: 1,
    keyframes: { x: [], y: [], zoom: [] },
  };
}

function requireCameraNumber(value, label) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new Error(`${label} must be a finite number.`);
  }
  return value;
}

function normalizeCameraValue(property, value, label) {
  const number = requireCameraNumber(value, label);
  if (property === 'zoom') {
    if (number < CAMERA_MIN_ZOOM || number > CAMERA_MAX_ZOOM) {
      throw new Error(
        `${label} must be between ${CAMERA_MIN_ZOOM} and ${CAMERA_MAX_ZOOM}.`,
      );
    }
  } else if (
    number < -CAMERA_COORDINATE_LIMIT ||
    number > CAMERA_COORDINATE_LIMIT
  ) {
    throw new Error(
      `${label} must be between -${CAMERA_COORDINATE_LIMIT} and ${CAMERA_COORDINATE_LIMIT}.`,
    );
  }
  return number;
}

export function normalizeCamera(
  value,
  width = 1280,
  height = 720,
  durationSeconds = 600,
) {
  const defaults = createDefaultCamera(width, height);
  if (value === undefined) return defaults;
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Camera must be an object.');
  }
  if (Object.keys(value).some((key) => !['x', 'y', 'zoom', 'keyframes'].includes(key))) {
    throw new Error('Camera contains unsupported fields.');
  }
  if (
    value.keyframes !== undefined &&
    (!value.keyframes ||
      typeof value.keyframes !== 'object' ||
      Array.isArray(value.keyframes))
  ) {
    throw new Error('Camera keyframes must be an object.');
  }

  const keyframes = value.keyframes ?? {};
  if (Object.keys(keyframes).some((property) => !CAMERA_PROPERTIES.includes(property))) {
    throw new Error('Camera has an unsupported keyframe property.');
  }

  const lastFrame = Math.round(durationSeconds * CAMERA_FRAME_RATE);
  const normalizedKeyframes = {};
  for (const property of CAMERA_PROPERTIES) {
    const frames = keyframes[property] ?? [];
    if (!Array.isArray(frames)) {
      throw new Error(`Camera ${property} keyframes must be an array.`);
    }
    const seenFrames = new Set();
    normalizedKeyframes[property] = frames
      .map((keyframe, index) => {
        const label = `Camera ${property} keyframe ${index + 1}`;
        if (!keyframe || typeof keyframe !== 'object' || Array.isArray(keyframe)) {
          throw new Error(`${label} must be an object.`);
        }
        if (
          !Number.isInteger(keyframe.frame) ||
          keyframe.frame < 0 ||
          keyframe.frame > lastFrame
        ) {
          throw new Error(`${label} frame must be within the scene duration.`);
        }
        if (seenFrames.has(keyframe.frame)) {
          throw new Error(`${label} duplicates frame ${keyframe.frame}.`);
        }
        seenFrames.add(keyframe.frame);
        if (
          keyframe.easing !== undefined &&
          !EASING_TYPES.includes(keyframe.easing)
        ) {
          throw new Error(`${label} has an unsupported easing type.`);
        }
        return {
          frame: keyframe.frame,
          value: normalizeCameraValue(
            property,
            keyframe.value,
            `${label} value`,
          ),
          ...(keyframe.easing === undefined ? {} : { easing: keyframe.easing }),
        };
      })
      .sort((first, second) => first.frame - second.frame);
  }

  return {
    x: normalizeCameraValue('x', value.x ?? defaults.x, 'Camera x'),
    y: normalizeCameraValue('y', value.y ?? defaults.y, 'Camera y'),
    zoom: normalizeCameraValue('zoom', value.zoom ?? defaults.zoom, 'Camera zoom'),
    keyframes: normalizedKeyframes,
  };
}

export function evaluateCameraAtFrame(camera, frame) {
  const normalized = camera ?? createDefaultCamera();
  return Object.fromEntries(
    CAMERA_PROPERTIES.map((property) => [
      property,
      evaluateProperty(
        normalized[property],
        (normalized.keyframes?.[property] ?? [])[0]?.frame > 0
          ? [
              { frame: 0, value: normalized[property] },
              ...normalized.keyframes[property],
            ]
          : normalized.keyframes?.[property] ?? [],
        frame,
      ),
    ]),
  );
}

export function addCameraKeyframe(camera, property, frame, value, easing) {
  if (!CAMERA_PROPERTIES.includes(property)) {
    throw new Error(`Unsupported camera property "${property}".`);
  }
  if (!Number.isInteger(frame) || frame < 0) {
    throw new Error('Camera keyframe frame must be a non-negative integer.');
  }
  const normalizedValue = normalizeCameraValue(
    property,
    value,
    `Camera ${property} keyframe value`,
  );
  if (easing !== undefined && !EASING_TYPES.includes(easing)) {
    throw new Error(`Unsupported easing type "${easing}".`);
  }
  const current = camera ?? createDefaultCamera();
  const propertyKeyframes = current.keyframes?.[property] ?? [];
  const existing = propertyKeyframes.find((keyframe) => keyframe.frame === frame);
  const keyframe = {
    ...(existing ?? {}),
    frame,
    value: normalizedValue,
    ...(easing === undefined ? {} : { easing }),
  };
  return {
    ...current,
    keyframes: {
      ...current.keyframes,
      [property]: existing
        ? propertyKeyframes.map((candidate) =>
            candidate.frame === frame ? keyframe : candidate,
          )
        : [...propertyKeyframes, keyframe].sort(
            (first, second) => first.frame - second.frame,
          ),
    },
  };
}

export function removeCameraKeyframe(camera, property, frame) {
  const frames = camera.keyframes?.[property];
  if (!frames) return camera;
  const nextFrames = frames.filter((keyframe) => keyframe.frame !== frame);
  if (nextFrames.length === frames.length) return camera;
  return {
    ...camera,
    keyframes: {
      ...camera.keyframes,
      [property]: nextFrames,
    },
  };
}

export function moveCameraKeyframe(camera, property, fromFrame, toFrame) {
  const frames = camera.keyframes?.[property] ?? [];
  const source = frames.find((keyframe) => keyframe.frame === fromFrame);
  if (
    !source ||
    fromFrame === toFrame ||
    frames.some((keyframe) => keyframe.frame === toFrame)
  ) {
    return camera;
  }
  return {
    ...camera,
    keyframes: {
      ...camera.keyframes,
      [property]: frames
        .map((keyframe) =>
          keyframe.frame === fromFrame
            ? { ...keyframe, frame: toFrame }
            : keyframe,
        )
        .sort((first, second) => first.frame - second.frame),
    },
  };
}

export function updateCameraKeyframeEasing(camera, property, frame, easing) {
  if (!EASING_TYPES.includes(easing)) {
    throw new Error(`Unsupported easing type "${easing}".`);
  }
  const frames = camera.keyframes?.[property];
  if (!frames) return camera;
  return {
    ...camera,
    keyframes: {
      ...camera.keyframes,
      [property]: frames.map((keyframe) =>
        keyframe.frame === frame ? { ...keyframe, easing } : keyframe,
      ),
    },
  };
}
