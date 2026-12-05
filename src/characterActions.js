// Converts named poses, gestures, walks, transitions, and paired interactions
// into validated keyframes on the existing editable character rig.
import {
  addOrUpdateKeyframe,
  evaluateObjectAtFrame,
  evaluateProperty,
  interpolateValue,
} from './animation.js';

export const CHARACTER_ACTIONS = ['idle', 'wave', 'walk', 'run'];
export const MOTION_TRANSITION_STATES = [
  'idle',
  'wave',
  'walk',
  'run',
  'riding',
  'stop',
];
export const CHARACTER_POSES = [
  'standing',
  'sitting',
  'walking',
  'waving',
  'riding',
  'excited',
  'sad',
  'disappointed',
  'angry',
  'surprised',
  'curious',
  'confident',
  'proud',
  'shy',
  'embarrassed',
  'thinking',
  'greeting',
  'farewell',
  'presenting',
  'apologetic',
  'reassuring',
];
export const CHARACTER_GESTURES = [
  'raise-arms',
  'lower-arms',
  'raise-left-arm',
  'raise-right-arm',
  'lower-left-arm',
  'lower-right-arm',
  'point-left',
  'point-right',
  'point-up',
  'point-down',
  'open-hands',
  'close-hands',
  'shrug',
  'nod',
  'shake-head',
  'lean-forward',
  'lean-back',
  'turn-torso-left',
  'turn-torso-right',
  'wave',
  'celebrate',
  'disappointed',
  'think',
];
export const CHARACTER_EXPRESSIONS = [
  'neutral',
  'happy',
  'sad',
  'angry',
  'surprised',
  'scared',
  'confused',
];
export const CHARACTER_EMOTION_POSES = {
  happy: 'excited',
  sad: 'sad',
  angry: 'angry',
  surprised: 'surprised',
  scared: 'surprised',
  confused: 'thinking',
};
export const CHARACTER_EMOTION_JOINT_OVERRIDES = {
  happy: { head: -4 },
  sad: { head: 10 },
  angry: { head: -5 },
  surprised: { head: -8, 'left-upper-arm': -105, 'right-upper-arm': 105 },
  scared: { head: 8, 'left-upper-arm': -78, 'right-upper-arm': 78 },
  confused: { head: -8 },
};
export const CHARACTER_INTERACTIONS = ['handshake', 'hand-holding', 'hug'];
export const CHARACTER_INTERACTION_DEFINITIONS = {
  handshake: {
    contactStart: 0.3,
    contactEnd: 0.7,
    handRotation: 0,
    handPulse: 8,
    thumbCurl: 0,
    fingerCurl: 0,
  },
  'hand-holding': {
    contactStart: 0.25,
    contactEnd: 0.75,
    handRotation: 6,
    handPulse: 0,
    thumbCurl: 16,
    fingerCurl: 12,
  },
  hug: {
    contactStart: 0.25,
    contactEnd: 0.75,
    handRotation: 0,
    handPulse: 0,
    thumbCurl: 8,
    fingerCurl: 6,
  },
};
const MAX_ACTION_FRAMES = 600 * 30;
const CHARACTER_PART_OUTLINE_WIDTH = 1.6;

const CHARACTER_POSE_ROTATIONS = {
  standing: {
    torso: 0,
    'left-upper-arm': 0,
    'left-lower-arm': 0,
    'left-hand': 0,
    'right-upper-arm': 0,
    'right-lower-arm': 0,
    'right-hand': 0,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  sitting: {
    torso: 0,
    'left-upper-arm': -8,
    'left-lower-arm': 12,
    'left-hand': 0,
    'right-upper-arm': 8,
    'right-lower-arm': -12,
    'right-hand': 0,
    'left-upper-leg': 82,
    'left-lower-leg': -82,
    'left-foot': 0,
    'right-upper-leg': -82,
    'right-lower-leg': 82,
    'right-foot': 0,
  },
  walking: {
    torso: 0,
    'left-upper-arm': -18,
    'left-lower-arm': 8,
    'left-hand': 0,
    'right-upper-arm': 18,
    'right-lower-arm': -8,
    'right-hand': 0,
    'left-upper-leg': 18,
    'left-lower-leg': -8,
    'left-foot': 0,
    'right-upper-leg': -18,
    'right-lower-leg': 8,
    'right-foot': 0,
  },
  waving: {
    torso: 0,
    'left-upper-arm': 0,
    'left-lower-arm': 0,
    'left-hand': 0,
    'right-upper-arm': -95,
    'right-lower-arm': -50,
    'right-hand': 15,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  riding: {
    torso: 8,
    'left-upper-arm': -28,
    'left-lower-arm': 42,
    'left-hand': 0,
    'right-upper-arm': 28,
    'right-lower-arm': -42,
    'right-hand': 0,
    'left-upper-leg': 45,
    'left-lower-leg': -55,
    'left-foot': 0,
    'right-upper-leg': -45,
    'right-lower-leg': 55,
    'right-foot': 0,
  },
  excited: {
    torso: -4,
    'left-upper-arm': -135,
    'left-lower-arm': -25,
    'left-hand': 10,
    'right-upper-arm': 135,
    'right-lower-arm': 25,
    'right-hand': -10,
    'left-upper-leg': -6,
    'left-lower-leg': 8,
    'left-foot': 0,
    'right-upper-leg': 6,
    'right-lower-leg': -8,
    'right-foot': 0,
  },
  sad: {
    torso: 10,
    'left-upper-arm': 18,
    'left-lower-arm': 28,
    'left-hand': 0,
    'right-upper-arm': -18,
    'right-lower-arm': -28,
    'right-hand': 0,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  disappointed: {
    torso: 13,
    'left-upper-arm': 14,
    'left-lower-arm': 22,
    'left-hand': 4,
    'right-upper-arm': -14,
    'right-lower-arm': -22,
    'right-hand': -4,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  angry: {
    torso: -6,
    'left-upper-arm': 22,
    'left-lower-arm': -35,
    'left-hand': -8,
    'right-upper-arm': -22,
    'right-lower-arm': 35,
    'right-hand': 8,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  surprised: {
    torso: -3,
    'left-upper-arm': -55,
    'left-lower-arm': -30,
    'left-hand': 0,
    'right-upper-arm': 55,
    'right-lower-arm': 30,
    'right-hand': 0,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  curious: {
    torso: -7,
    'left-upper-arm': 6,
    'left-lower-arm': -12,
    'left-hand': 8,
    'right-upper-arm': -24,
    'right-lower-arm': -40,
    'right-hand': 12,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  confident: {
    torso: -5,
    'left-upper-arm': 12,
    'left-lower-arm': -18,
    'left-hand': 0,
    'right-upper-arm': -12,
    'right-lower-arm': 18,
    'right-hand': 0,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  proud: {
    torso: -8,
    'left-upper-arm': 18,
    'left-lower-arm': -20,
    'left-hand': 2,
    'right-upper-arm': -18,
    'right-lower-arm': 20,
    'right-hand': -2,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  shy: {
    torso: 8,
    'left-upper-arm': -35,
    'left-lower-arm': 45,
    'left-hand': 0,
    'right-upper-arm': 25,
    'right-lower-arm': -35,
    'right-hand': 0,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  embarrassed: {
    torso: 12,
    'left-upper-arm': -22,
    'left-lower-arm': 38,
    'left-hand': 10,
    'right-upper-arm': 30,
    'right-lower-arm': -42,
    'right-hand': -10,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  thinking: {
    torso: 4,
    'left-upper-arm': 18,
    'left-lower-arm': -40,
    'left-hand': 8,
    'right-upper-arm': -30,
    'right-lower-arm': -55,
    'right-hand': 12,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  greeting: {
    torso: 0,
    'left-upper-arm': 0,
    'left-lower-arm': 0,
    'left-hand': 0,
    'right-upper-arm': -80,
    'right-lower-arm': -40,
    'right-hand': 10,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  farewell: {
    torso: 0,
    'left-upper-arm': 0,
    'left-lower-arm': 0,
    'left-hand': 0,
    'right-upper-arm': -95,
    'right-lower-arm': -48,
    'right-hand': 12,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  presenting: {
    torso: -2,
    'left-upper-arm': -55,
    'left-lower-arm': 25,
    'left-hand': 0,
    'right-upper-arm': 8,
    'right-lower-arm': -12,
    'right-hand': 0,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  apologetic: {
    torso: 12,
    'left-upper-arm': -15,
    'left-lower-arm': 24,
    'left-hand': 5,
    'right-upper-arm': 15,
    'right-lower-arm': -24,
    'right-hand': -5,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
  reassuring: {
    torso: 2,
    'left-upper-arm': -30,
    'left-lower-arm': 18,
    'left-hand': 0,
    'right-upper-arm': 30,
    'right-lower-arm': -18,
    'right-hand': 0,
    'left-upper-leg': 0,
    'left-lower-leg': 0,
    'left-foot': 0,
    'right-upper-leg': 0,
    'right-lower-leg': 0,
    'right-foot': 0,
  },
};

const GESTURE_DEFINITIONS = {
  'raise-arms': { tracks: { 'left-upper-arm': [0, -125], 'right-upper-arm': [0, 125], 'left-lower-arm': [0, -35], 'right-lower-arm': [0, 35] } },
  'lower-arms': { tracks: { 'left-upper-arm': [0, 125], 'right-upper-arm': [0, -125], 'left-lower-arm': [0, 35], 'right-lower-arm': [0, -35] } },
  'raise-left-arm': { tracks: { 'left-upper-arm': [0, -105], 'left-lower-arm': [0, -25] } },
  'raise-right-arm': { tracks: { 'right-upper-arm': [0, 105], 'right-lower-arm': [0, 25] } },
  'point-left': { tracks: { torso: [0, -4], 'left-upper-arm': [0, 75], 'left-lower-arm': [0, -12], 'left-hand': [0, -8] } },
  'point-right': { tracks: { torso: [0, 4], 'right-upper-arm': [0, -75], 'right-lower-arm': [0, 12], 'right-hand': [0, 8] } },
  'point-up': { tracks: { 'right-upper-arm': [0, -125], 'right-lower-arm': [0, -15], 'right-hand': [0, -12] } },
  'point-down': { tracks: { 'right-upper-arm': [0, 55], 'right-lower-arm': [0, 12], 'right-hand': [0, 8] } },
  'lower-left-arm': { tracks: { 'left-upper-arm': [0, 105], 'left-lower-arm': [0, 25] } },
  'lower-right-arm': { tracks: { 'right-upper-arm': [0, -105], 'right-lower-arm': [0, -25] } },
  'open-hands': { tracks: {
    'left-hand': [0, -18], 'right-hand': [0, 18], 'left-lower-arm': [0, -10], 'right-lower-arm': [0, 10],
    ...Object.fromEntries([1, 2, 3, 4].map((finger) => [`left-finger-${finger}`, [0, finger === 1 ? -16 : 12]])),
    ...Object.fromEntries([1, 2, 3, 4].map((finger) => [`right-finger-${finger}`, [0, finger === 1 ? 16 : -12]])),
    'left-thumb': [0, -20], 'right-thumb': [0, 20],
  } },
  'close-hands': { tracks: {
    'left-hand': [0, 18], 'right-hand': [0, -18], 'left-lower-arm': [0, 10], 'right-lower-arm': [0, -10],
    ...Object.fromEntries([1, 2, 3, 4].map((finger) => [`left-finger-${finger}`, [0, finger === 1 ? 16 : -12]])),
    ...Object.fromEntries([1, 2, 3, 4].map((finger) => [`right-finger-${finger}`, [0, finger === 1 ? -16 : 12]])),
    'left-thumb': [0, 20], 'right-thumb': [0, -20],
  } },
  shrug: { tracks: { 'left-upper-arm': [0, -28], 'right-upper-arm': [0, 28], torso: [0, -5] } },
  nod: { tracks: { torso: [0, 8, -6, 0] } },
  'shake-head': { tracks: { torso: [0, -8, 8, -8, 0] } },
  'lean-forward': { tracks: { torso: [0, 15] } },
  'lean-back': { tracks: { torso: [0, -15] } },
  'turn-torso-left': { tracks: { torso: [0, -18] } },
  'turn-torso-right': { tracks: { torso: [0, 18] } },
  wave: { tracks: { 'right-lower-arm': [0, -50, -82, -48, -82, -50, 0], 'right-hand': [0, 15, -18, 18, -18, 15, 0] } },
  celebrate: { tracks: { torso: [0, -4], 'left-upper-arm': [0, -135], 'right-upper-arm': [0, 135], 'left-lower-arm': [0, -25], 'right-lower-arm': [0, 25] } },
  disappointed: { tracks: { torso: [0, 12], 'left-upper-arm': [0, 18], 'right-upper-arm': [0, -18] } },
  think: { tracks: { torso: [0, 4], 'right-upper-arm': [0, -30], 'right-lower-arm': [0, -55], 'right-hand': [0, 12] } },
};

// Facial values are expressed as local offsets and scale multipliers from the
// existing rig defaults so saved characters keep their original part IDs.
const FACIAL_EXPRESSION_DEFINITIONS = {
  neutral: {},
  happy: {
    'left-eyebrow': { y: -2, rotation: -6 },
    'right-eyebrow': { y: -2, rotation: 6 },
    'left-eye': { scaleY: 1.08 },
    'right-eye': { scaleY: 1.08 },
    mouth: { scaleX: 1.3, scaleY: 0.72, y: 1 },
    'mouth-highlight': { scaleX: 1.25, opacity: 1 },
    'mouth-smile': { opacity: 1 },
  },
  sad: {
    'left-eyebrow': { y: -3, rotation: 12 },
    'right-eyebrow': { y: -3, rotation: -12 },
    'left-eye': { scaleY: 0.82 },
    'right-eye': { scaleY: 0.82 },
    'left-pupil': { y: 2 },
    'right-pupil': { y: 2 },
    mouth: { scaleX: 0.72, scaleY: 0.72, y: -1 },
    'mouth-highlight': { scaleX: 0.6, opacity: 0.65 },
    'mouth-frown': { opacity: 1 },
  },
  angry: {
    'left-eyebrow': { y: 4, rotation: 15 },
    'right-eyebrow': { y: 4, rotation: -15 },
    'left-eye': { scaleY: 0.72 },
    'right-eye': { scaleY: 0.72 },
    mouth: { scaleX: 1.12, scaleY: 0.58 },
    'mouth-highlight': { scaleX: 1.2, opacity: 1 },
  },
  surprised: {
    'left-eyebrow': { y: -7, rotation: -8 },
    'right-eyebrow': { y: -7, rotation: 8 },
    'left-eye': { scaleY: 1.42 },
    'right-eye': { scaleY: 1.42 },
    mouth: { scaleX: 0.78, scaleY: 1.7, y: -2 },
    'mouth-highlight': { scaleY: 0.35, opacity: 0.45 },
  },
  scared: {
    'left-eyebrow': { y: -5, rotation: 10 },
    'right-eyebrow': { y: -5, rotation: -10 },
    'left-eye': { scaleY: 1.35 },
    'right-eye': { scaleY: 1.35 },
    'left-pupil': { scaleX: 0.82, y: 1 },
    'right-pupil': { scaleX: 0.82, y: 1 },
    mouth: { scaleX: 0.72, scaleY: 1.55, y: -2 },
    'mouth-highlight': { scaleY: 0.25, opacity: 0.3 },
  },
  confused: {
    'left-eyebrow': { y: -6, rotation: -15 },
    'right-eyebrow': { y: 2, rotation: -2 },
    'left-eye': { scaleY: 1.08 },
    'right-eye': { scaleY: 0.92 },
    'left-pupil': { x: 1.5, y: -1 },
    'right-pupil': { x: -1, y: 1 },
    mouth: { scaleX: 0.76, scaleY: 0.8, rotation: -8 },
    'mouth-highlight': { scaleX: 0.55, opacity: 0.55 },
  },
};

const FACIAL_EXPRESSION_PARTS = {
  'left-eyebrow': ['y', 'rotation'],
  'right-eyebrow': ['y', 'rotation'],
  'left-eye': ['scaleY'],
  'right-eye': ['scaleY'],
  'left-pupil': ['x', 'y', 'scaleX'],
  'right-pupil': ['x', 'y', 'scaleX'],
  mouth: ['y', 'rotation', 'scaleX', 'scaleY'],
  'mouth-highlight': ['scaleX', 'scaleY', 'opacity'],
  'mouth-smile': ['opacity'],
  'mouth-frown': ['opacity'],
};

export function registerCharacterPose(poseName, jointRotations) {
  if (
    typeof poseName !== 'string' ||
    !/^[a-z][a-z0-9_-]{0,63}$/.test(poseName) ||
    !jointRotations ||
    typeof jointRotations !== 'object' ||
    Array.isArray(jointRotations) ||
    Object.keys(jointRotations).length === 0 ||
    Object.entries(jointRotations).some(
      ([partName, rotation]) =>
        !/^[a-z][a-z0-9_-]{0,63}$/.test(partName) ||
        typeof rotation !== 'number' ||
        !Number.isFinite(rotation),
    )
  ) {
    throw new Error('Character poses require a valid ID and finite joint rotations.');
  }
  if (!CHARACTER_POSES.includes(poseName)) CHARACTER_POSES.push(poseName);
  CHARACTER_POSE_ROTATIONS[poseName] = { ...jointRotations };
}

const ACTION_PRESETS = {
  idle: {
    cycleFrames: 1,
    tracks: [
      { part: 'torso', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'torso', property: 'y', points: [[0, 0], [1, 0]] },
      { part: 'right-upper-arm', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'right-lower-arm', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'right-hand', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'left-upper-arm', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'left-lower-arm', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'left-hand', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'left-upper-leg', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'left-lower-leg', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'right-upper-leg', property: 'rotation', points: [[0, 0], [1, 0]] },
      { part: 'right-lower-leg', property: 'rotation', points: [[0, 0], [1, 0]] },
    ],
  },
  wave: {
    cycleFrames: 60,
    tracks: [
      {
        part: 'right-upper-arm',
        property: 'rotation',
        points: [[0, 0], [10, -95], [60, 0]],
      },
      {
        part: 'right-lower-arm',
        property: 'rotation',
        points: [[0, 0], [10, -50], [20, -82], [30, -48], [40, -82], [50, -50], [60, 0]],
      },
      {
        part: 'right-hand',
        property: 'rotation',
        points: [[0, 0], [10, 15], [20, -18], [30, 18], [40, -18], [50, 15], [60, 0]],
      },
      {
        part: 'right-thumb',
        property: 'rotation',
        points: [[0, 0], [10, -8], [20, 6], [30, -8], [40, 6], [50, -8], [60, 0]],
      },
      ...[1, 2, 3, 4].map((finger, index) => ({
        part: `right-finger-${finger}`,
        property: 'rotation',
        points: [
          [0, 0],
          [10, index < 2 ? 8 : -8],
          [20, index < 2 ? -6 : 6],
          [30, index < 2 ? 8 : -8],
          [40, index < 2 ? -6 : 6],
          [50, index < 2 ? 8 : -8],
          [60, 0],
        ],
      })),
    ],
  },
  walk: {
    cycleFrames: 30,
    tracks: [
      { part: 'torso', property: 'y', points: [[0, 0], [7, -4], [15, 0], [22, -4], [30, 0]] },
      { part: 'left-upper-leg', property: 'rotation', points: [[0, 0], [7, 18], [15, 0], [22, -18], [30, 0]] },
      { part: 'left-lower-leg', property: 'rotation', points: [[0, 0], [7, -8], [15, 0], [22, 8], [30, 0]] },
      { part: 'right-upper-leg', property: 'rotation', points: [[0, 0], [7, -18], [15, 0], [22, 18], [30, 0]] },
      { part: 'right-lower-leg', property: 'rotation', points: [[0, 0], [7, 8], [15, 0], [22, -8], [30, 0]] },
      { part: 'left-upper-arm', property: 'rotation', points: [[0, 0], [7, -12], [15, 0], [22, 12], [30, 0]] },
      { part: 'left-lower-arm', property: 'rotation', points: [[0, 0], [7, 5], [15, 0], [22, -5], [30, 0]] },
      { part: 'right-upper-arm', property: 'rotation', points: [[0, 0], [7, 12], [15, 0], [22, -12], [30, 0]] },
      { part: 'right-lower-arm', property: 'rotation', points: [[0, 0], [7, -5], [15, 0], [22, 5], [30, 0]] },
    ],
  },
};

// Running uses the same editable rig cycle as walking; callers express the
// increased pace through a shorter/root-motion interval while retaining the
// same validated joint channels and interpolation behavior.
ACTION_PRESETS.run = ACTION_PRESETS.walk;

function makeTrackFrames(points, durationFrames, loop, cycleFrames) {
  const pointsByFrame = new Map();
  const sample = (frame) => {
    const sourceFrame = loop
      ? frame % cycleFrames
      : (frame / durationFrames) * cycleFrames;
    const sourceKeyframes = points.map(([pointFrame, value]) => ({
      frame: pointFrame,
      value,
    }));
    return interpolateValue(sourceKeyframes, sourceFrame);
  };

  if (loop) {
    const cycleCount = Math.max(1, Math.round(durationFrames / cycleFrames));
    const cycleLength = durationFrames / cycleCount;
    for (let cycle = 0; cycle < cycleCount; cycle += 1) {
      const cycleStart = cycle * cycleLength;
      for (const [pointFrame, value] of points) {
        const frame = Math.round(
          cycleStart + (pointFrame / cycleFrames) * cycleLength,
        );
        if (frame <= durationFrames) pointsByFrame.set(frame, value);
      }
    }
  } else {
    for (const [pointFrame, value] of points) {
      const frame = Math.round((pointFrame / cycleFrames) * durationFrames);
      pointsByFrame.set(frame, value);
    }
  }

  if (loop) pointsByFrame.set(durationFrames, points[0][1]);
  else pointsByFrame.set(durationFrames, sample(durationFrames));
  return [...pointsByFrame.entries()]
    .sort(([firstFrame], [secondFrame]) => firstFrame - secondFrame)
    .map(([frame, offset]) => ({ frame, offset }));
}

export function createCharacterActionPlan(
  character,
  actionName,
  startFrame,
  durationFrames,
  loop = false,
) {
  if (!character || character.type !== 'character') {
    throw new Error('Select a character before applying an action.');
  }

  const preset = ACTION_PRESETS[actionName];
  if (!preset) throw new Error(`Unsupported character action "${actionName}".`);
  if (!Number.isInteger(startFrame) || startFrame < 0) {
    throw new Error('Action start frame must be a non-negative integer.');
  }
  if (
    !Number.isInteger(durationFrames) ||
    durationFrames < 1 ||
    durationFrames > MAX_ACTION_FRAMES
  ) {
    throw new Error(
      `Action duration must be between 1 and ${MAX_ACTION_FRAMES} frames.`,
    );
  }

  const partsByName = new Map(
    character.parts.map((part) => [
      part.id.startsWith(`${character.id}_`)
        ? part.id.slice(character.id.length + 1)
        : part.id,
      part,
    ]),
  );

  return preset.tracks.flatMap((track) => {
    const part = partsByName.get(track.part);
    if (!part) {
      throw new Error(`Character is missing required rig part "${track.part}".`);
    }
    const neutralValue = part[track.property] ?? 0;
    const baseValue = evaluateProperty(
      neutralValue,
      part.keyframes?.[track.property],
      startFrame,
    );
    const trackPoints =
      actionName === 'idle'
        ? [
            [0, 0],
            [1, neutralValue - baseValue],
          ]
        : track.points;
    const actionKeyframes = makeTrackFrames(
      trackPoints,
      durationFrames,
      loop && actionName !== 'idle',
      preset.cycleFrames,
    ).map(({ frame, offset }) => ({
      partId: part.id,
      property: track.property,
      frame: startFrame + frame,
      value: baseValue + offset,
      easing: 'linear',
    }));
    const hasPriorKeyframe = (part.keyframes?.[track.property] ?? []).some(
    (keyframe) => keyframe.frame <= startFrame,
    );
    if (startFrame > 0 && !hasPriorKeyframe) {
      actionKeyframes.unshift({
        partId: part.id,
        property: track.property,
        frame: 0,
        value: neutralValue,
        easing: 'linear',
        preRoll: true,
      });
    }
    return actionKeyframes;
  });
}

export function createSynchronizedWalkingPlan(
  character,
  motionSamples,
  { strideLength = 80, blendFrames = 6, phaseOffset = 0 } = {},
) {
  if (!character || character.type !== 'character') {
    throw new Error('Select a character before synchronizing walking.');
  }
  if (!Array.isArray(motionSamples) || motionSamples.length < 2) {
    throw new Error('Walking synchronization requires at least two motion samples.');
  }
  if (!Number.isFinite(strideLength) || strideLength < 1) {
    throw new Error('Stride length must be at least one scene unit.');
  }
  if (!Number.isInteger(blendFrames) || blendFrames < 0) {
    throw new Error('Walking blend frames must be a non-negative integer.');
  }
  if (!Number.isFinite(phaseOffset)) {
    throw new Error('Walking phase offset must be finite.');
  }

  const partsByName = new Map(
    character.parts.map((part) => [
      part.id.startsWith(`${character.id}_`)
        ? part.id.slice(character.id.length + 1)
        : part.id,
      part,
    ]),
  );
  const tracks = [
    ['torso', 'y', 3, (phase) => -Math.max(0, Math.sin(phase))],
    ['left-upper-leg', 'rotation', 20, (phase) => Math.sin(phase)],
    ['left-lower-leg', 'rotation', 8, (phase) => -Math.sin(phase)],
    ['right-upper-leg', 'rotation', 20, (phase) => -Math.sin(phase)],
    ['right-lower-leg', 'rotation', 8, (phase) => Math.sin(phase)],
    ['left-upper-arm', 'rotation', 13, (phase) => -Math.sin(phase)],
    ['left-lower-arm', 'rotation', 5, (phase) => Math.sin(phase)],
    ['right-upper-arm', 'rotation', 13, (phase) => Math.sin(phase)],
    ['right-lower-arm', 'rotation', 5, (phase) => -Math.sin(phase)],
  ];
  const baseValues = new Map();
  for (const [partName, property] of tracks) {
    const part = partsByName.get(partName);
    if (!part) throw new Error(`Character is missing required rig part "${partName}".`);
    baseValues.set(`${partName}:${property}`, evaluateProperty(
      part[property] ?? 0,
      part.keyframes?.[property],
      motionSamples[0].frame,
    ));
  }

  const firstFrame = motionSamples[0].frame;
  const lastFrame = motionSamples.at(-1).frame;
  return motionSamples.flatMap((sample) => {
    const startBlend = blendFrames === 0
      ? 1
      : Math.min(1, (sample.frame - firstFrame) / blendFrames);
    const endBlend = blendFrames === 0
      ? 1
      : Math.min(1, (lastFrame - sample.frame) / blendFrames);
    const blend = Math.max(0, Math.min(1, startBlend, endBlend));
    const phase =
      (sample.distanceFromStart / strideLength) * Math.PI * 2 + phaseOffset;
    return tracks.map(([partName, property, amplitude, waveform]) => ({
      partId: partsByName.get(partName).id,
      property,
      frame: sample.frame,
      value:
        baseValues.get(`${partName}:${property}`) +
        amplitude * waveform(phase) * blend,
      easing: 'linear',
    }));
  });
}

export function createRidingMotionKeyframes(
  character,
  motionSamples,
  { pedalRotationSamples, blendFrames = 6 } = {},
) {
  if (!character || character.type !== 'character') {
    throw new Error('Rider coordination requires a character target.');
  }
  if (!Array.isArray(motionSamples) || motionSamples.length < 2) {
    throw new Error('Rider coordination requires at least two motion samples.');
  }
  if (!Array.isArray(pedalRotationSamples) || pedalRotationSamples.length !== motionSamples.length) {
    throw new Error('Rider coordination requires one pedal sample per motion sample.');
  }
  if (!Number.isInteger(blendFrames) || blendFrames < 0) {
    throw new Error('Rider blend frames must be a non-negative integer.');
  }
  const partsByName = new Map(
    character.parts.map((part) => [
      part.id.startsWith(`${character.id}_`)
        ? part.id.slice(character.id.length + 1)
        : part.id,
      part,
    ]),
  );
  const requiredParts = [
    'torso',
    'left-upper-arm',
    'left-lower-arm',
    'right-upper-arm',
    'right-lower-arm',
    'left-upper-leg',
    'left-lower-leg',
    'left-foot',
    'right-upper-leg',
    'right-lower-leg',
    'right-foot',
  ];
  for (const partName of requiredParts) {
    if (!partsByName.has(partName)) {
      throw new Error(`Rider is missing required rig part "${partName}".`);
    }
  }
  const basePose = CHARACTER_POSE_ROTATIONS.riding;
  const firstFrame = motionSamples[0].frame;
  const lastFrame = motionSamples.at(-1).frame;
  const tracks = [
    ['torso', 8],
    ['left-upper-arm', -28],
    ['left-lower-arm', 42],
    ['right-upper-arm', 28],
    ['right-lower-arm', -42],
    ['left-upper-leg', 45],
    ['left-lower-leg', -55],
    ['left-foot', 0],
    ['right-upper-leg', -45],
    ['right-lower-leg', 55],
    ['right-foot', 0],
  ];
  return motionSamples.flatMap((sample, index) => {
    const blend = blendFrames === 0
      ? 1
      : Math.min(
        1,
        (sample.frame - firstFrame) / blendFrames,
        (lastFrame - sample.frame) / blendFrames,
      );
    const pedalRadians = (pedalRotationSamples[index] * Math.PI) / 180;
    const legSwing = Math.sin(pedalRadians) * blend;
    const values = {
      torso: basePose.torso,
      'left-upper-arm': basePose['left-upper-arm'],
      'left-lower-arm': basePose['left-lower-arm'],
      'right-upper-arm': basePose['right-upper-arm'],
      'right-lower-arm': basePose['right-lower-arm'],
      'left-upper-leg': basePose['left-upper-leg'] + legSwing * 16,
      'left-lower-leg': basePose['left-lower-leg'] - legSwing * 14,
      'left-foot': basePose['left-foot'],
      'right-upper-leg': basePose['right-upper-leg'] - legSwing * 16,
      'right-lower-leg': basePose['right-lower-leg'] + legSwing * 14,
      'right-foot': basePose['right-foot'],
    };
    return tracks.map(([partName]) => ({
      partId: partsByName.get(partName).id,
      property: 'rotation',
      frame: sample.frame,
      value: values[partName],
      easing: 'linear',
    }));
  });
}

export function createCharacterPosePlan(
  character,
  poseName,
  startFrame,
  durationFrames = 1,
  { easing = 'linear' } = {},
) {
  if (!character || character.type !== 'character') {
    throw new Error('Select a character before applying a pose.');
  }
  const pose = CHARACTER_POSE_ROTATIONS[poseName];
  if (!pose) throw new Error(`Unsupported character pose "${poseName}".`);
  if (
    !Number.isInteger(startFrame) ||
    startFrame < 0 ||
    !Number.isInteger(durationFrames) ||
    durationFrames < 1 ||
    durationFrames > MAX_ACTION_FRAMES
  ) {
    throw new Error('Pose start frame and duration must be valid frame values.');
  }
  if (!['linear', 'ease-in', 'ease-out', 'ease-in-out'].includes(easing)) {
    throw new Error('Pose easing is not supported.');
  }
  const partsByName = new Map(
    character.parts.map((part) => [
      part.id.startsWith(`${character.id}_`)
        ? part.id.slice(character.id.length + 1)
        : part.id,
      part,
    ]),
  );
  return Object.entries(pose).flatMap(([partName, targetRotation]) => {
    const part = partsByName.get(partName);
    if (!part) {
      throw new Error(`Character is missing required rig part "${partName}".`);
    }
    const startRotation = evaluateProperty(
      part.rotation ?? 0,
      part.keyframes?.rotation,
      startFrame,
    );
    const frames = [
      { frame: startFrame, value: startRotation },
      { frame: startFrame + durationFrames, value: targetRotation },
    ];
    if (frames[0].frame === frames[1].frame) {
      return [{ partId: part.id, property: 'rotation', ...frames[1], easing }];
    }
    return frames.map((keyframe) => ({
      partId: part.id,
      property: 'rotation',
      easing,
      ...keyframe,
    }));
  });
}

export function createCharacterExpressionPlan(
  character,
  expressionName,
  startFrame,
  durationFrames,
  { intensity = 1, easing = 'ease-in-out' } = {},
) {
  if (!character || character.type !== 'character') {
    throw new Error('Select a character before applying a facial expression.');
  }
  const expression = FACIAL_EXPRESSION_DEFINITIONS[expressionName];
  if (!expression) throw new Error(`Unsupported facial expression "${expressionName}".`);
  if (!Number.isInteger(startFrame) || startFrame < 0 ||
      !Number.isInteger(durationFrames) || durationFrames < 1 ||
      durationFrames > MAX_ACTION_FRAMES) {
    throw new Error('Expression start frame and duration must be valid frame values.');
  }
  if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1) {
    throw new Error('Expression intensity must be between 0 and 1.');
  }
  if (!['linear', 'ease-in', 'ease-out', 'ease-in-out'].includes(easing)) {
    throw new Error('Expression easing is not supported.');
  }

  const partsByName = new Map(character.parts.map((part) => [
    part.id.startsWith(`${character.id}_`)
      ? part.id.slice(character.id.length + 1)
      : part.id,
    part,
  ]));
  const keyframes = [];
  const affectedParts = [];
  for (const [partName, properties] of Object.entries(FACIAL_EXPRESSION_PARTS)) {
    const part = partsByName.get(partName);
    if (!part && ['mouth-smile', 'mouth-frown'].includes(partName)) continue;
    if (!part) throw new Error(`Character is missing required facial rig part "${partName}".`);
    affectedParts.push(partName);
    const offsets = expression[partName] ?? {};
    for (const property of properties) {
      const neutralValue = part[property] ?? (
        property === 'scaleX' || property === 'scaleY' || property === 'opacity' ? 1 : 0
      );
      const currentValue = evaluateProperty(neutralValue, part.keyframes?.[property], startFrame);
      const adjustment = offsets[property];
      const expressionValue = property === 'scaleX' || property === 'scaleY'
        ? neutralValue * (adjustment === undefined ? 1 : adjustment)
        : property === 'opacity'
          ? adjustment ?? neutralValue
          : neutralValue + (adjustment ?? 0);
      const targetValue = neutralValue + (expressionValue - neutralValue) * intensity;
      keyframes.push(
        { partId: part.id, property, frame: startFrame, value: currentValue, easing },
        { partId: part.id, property, frame: startFrame + durationFrames, value: targetValue, easing },
      );
    }
  }
  return {
    expression: expressionName,
    startFrame,
    endFrame: startFrame + durationFrames,
    intensity,
    easing,
    affectedParts,
    keyframes,
  };
}

export function createCharacterEmotionPlan(
  character,
  emotionName,
  startFrame,
  durationFrames,
  { intensity = 1, easing = 'ease-in-out', syncBodyPose = true } = {},
) {
  const expressionPlan = createCharacterExpressionPlan(
    character,
    emotionName,
    startFrame,
    durationFrames,
    { intensity, easing },
  );
  const bodyPose = syncBodyPose ? CHARACTER_EMOTION_POSES[emotionName] : null;
  const poseKeyframes = bodyPose
    ? createCharacterPosePlan(character, bodyPose, startFrame, durationFrames, { easing })
      .map((keyframe) => keyframe.frame === startFrame + durationFrames
        ? { ...keyframe, value: keyframe.value * intensity }
        : keyframe)
    : [];
  if (bodyPose) {
    const partsByName = new Map(character.parts.map((part) => [
      part.id.startsWith(`${character.id}_`)
        ? part.id.slice(character.id.length + 1)
        : part.id,
      part,
    ]));
    for (const [partName, rotation] of Object.entries(CHARACTER_EMOTION_JOINT_OVERRIDES[emotionName] ?? {})) {
      const part = partsByName.get(partName);
      if (!part) throw new Error(`Character is missing required emotion rig part "${partName}".`);
      const endFrame = startFrame + durationFrames;
      const targetKeyframe = poseKeyframes.find((keyframe) =>
        keyframe.partId === part.id && keyframe.property === 'rotation' && keyframe.frame === endFrame);
      const targetValue = rotation * intensity;
      if (targetKeyframe) {
        targetKeyframe.value = targetValue;
      } else {
        poseKeyframes.push(
          {
            partId: part.id,
            property: 'rotation',
            frame: startFrame,
            value: evaluateProperty(part.rotation ?? 0, part.keyframes?.rotation, startFrame),
            easing,
          },
          { partId: part.id, property: 'rotation', frame: endFrame, value: targetValue, easing },
        );
      }
    }
  }
  return {
    ...expressionPlan,
    bodyPose,
    keyframes: [...expressionPlan.keyframes, ...poseKeyframes],
  };
}

export function createCharacterEmotionSequencePlan(
  character,
  emotions,
  startFrame,
  {
    intensity = 1,
    easing = 'ease-in-out',
    syncBodyPose = true,
    replaceExisting = false,
  } = {},
) {
  if (!Array.isArray(emotions) || emotions.length === 0 || emotions.length > 50) {
    throw new Error('An emotion sequence must contain between 1 and 50 emotions.');
  }
  if (!Number.isInteger(startFrame) || startFrame < 0) {
    throw new Error('Emotion sequence start frame must be a non-negative integer.');
  }
  let cursor = startFrame;
  let endFrame = startFrame;
  let workingCharacter = character;
  let keyframeCount = 0;
  let replacedKeyframes = 0;
  const steps = [];
  for (const [index, emotion] of emotions.entries()) {
    if (!emotion || typeof emotion !== 'object') {
      throw new Error(`Emotion sequence item ${index + 1} must be an object.`);
    }
    const durationFrames = emotion.durationFrames;
    const holdFrames = emotion.holdFrames ?? 0;
    if (!Number.isInteger(holdFrames) || holdFrames < 0 || holdFrames > MAX_ACTION_FRAMES) {
      throw new Error(`Emotion sequence item ${index + 1} holdFrames must be a valid non-negative frame value.`);
    }
    const plan = createCharacterEmotionPlan(
      workingCharacter,
      emotion.expression,
      cursor,
      durationFrames,
      {
        intensity: emotion.intensity ?? intensity,
        easing: emotion.easing ?? easing,
        syncBodyPose: emotion.syncBodyPose ?? syncBodyPose,
      },
    );
    const applied = applyCharacterAction(workingCharacter, plan.keyframes, {
      replaceExisting,
      replaceFrames: index > 0 && !replaceExisting ? [cursor] : [],
    });
    workingCharacter = applied.character;
    keyframeCount += plan.keyframes.length - applied.replacedKeyframes;
    replacedKeyframes += applied.replacedKeyframes;
    steps.push({
      expression: plan.expression,
      bodyPose: plan.bodyPose,
      startFrame: cursor,
      endFrame: plan.endFrame,
      durationFrames,
      holdFrames,
      intensity: plan.intensity,
      easing: plan.easing,
    });
    endFrame = plan.endFrame;
    cursor = endFrame + holdFrames;
  }
  return {
    characterId: character.id,
    startFrame,
    endFrame,
    steps,
    keyframeCount,
    replacedKeyframes,
    character: workingCharacter,
  };
}

function gestureTrackPoints(values, durationFrames) {
  const lastIndex = values.length - 1;
  return values.map((value, index) => [
    Math.round((index / lastIndex) * durationFrames),
    value,
  ]);
}

export function createCharacterGesturePlan(
  character,
  gestureName,
  startFrame,
  durationFrames,
  { intensity = 1, easing = 'ease-in-out' } = {},
) {
  if (!character || character.type !== 'character') {
    throw new Error('Select a character before applying a gesture.');
  }
  const definition = GESTURE_DEFINITIONS[gestureName];
  if (!definition) throw new Error(`Unsupported character gesture "${gestureName}".`);
  if (!Number.isInteger(startFrame) || startFrame < 0 ||
      !Number.isInteger(durationFrames) || durationFrames < 1 ||
      durationFrames > MAX_ACTION_FRAMES) {
    throw new Error('Gesture start frame and duration must be valid frame values.');
  }
  if (!Number.isFinite(intensity) || intensity < 0 || intensity > 2) {
    throw new Error('Gesture intensity must be between 0 and 2.');
  }
  if (!['linear', 'ease-in', 'ease-out', 'ease-in-out'].includes(easing)) {
    throw new Error('Gesture easing is not supported.');
  }
  const partsByName = new Map(
    character.parts.map((part) => [
      part.id.startsWith(`${character.id}_`)
        ? part.id.slice(character.id.length + 1)
        : part.id,
      part,
    ]),
  );
  const keyframes = [];
  for (const [partName, values] of Object.entries(definition.tracks)) {
    const part = partsByName.get(partName);
    if (!part) throw new Error(`Character is missing required rig part "${partName}".`);
    const base = evaluateProperty(part.rotation ?? 0, part.keyframes?.rotation, startFrame);
    const points = gestureTrackPoints(values, durationFrames);
    const sourceKeyframes = points.map(([frame, value]) => ({ frame, value }));
    for (const [frame, value] of points) {
      const easedValue = interpolateValue(sourceKeyframes, frame);
      keyframes.push({
        partId: part.id,
        property: 'rotation',
        frame: startFrame + frame,
        value: base + easedValue * intensity,
        easing,
      });
    }
  }
  return {
    gesture: gestureName,
    startFrame,
    endFrame: startFrame + durationFrames,
    intensity,
    easing,
    affectedParts: Object.keys(definition.tracks),
    keyframes,
  };
}

export function createCharacterGestureSequencePlan(
  character,
  gestures,
  startFrame,
) {
  if (!Array.isArray(gestures) || gestures.length === 0 || gestures.length > 50) {
    throw new Error('A gesture sequence must contain between 1 and 50 gestures.');
  }
  if (!Number.isInteger(startFrame) || startFrame < 0) {
    throw new Error('Gesture sequence start frame must be a non-negative integer.');
  }
  let cursor = startFrame;
  let workingCharacter = character;
  const steps = [];
  const ranges = [];
  const keyframes = [];
  for (const [index, gesture] of gestures.entries()) {
    if (!gesture || typeof gesture !== 'object') {
      throw new Error(`Gesture sequence item ${index + 1} must be an object.`);
    }
    const durationFrames = gesture.durationFrames;
    const gestureStartFrame = gesture.startFrame ?? cursor;
    if (!Number.isInteger(gestureStartFrame) || gestureStartFrame < startFrame) {
      throw new Error(`Gesture sequence item ${index + 1} start frame must be an integer at or after the sequence start.`);
    }
    const plan = createCharacterGesturePlan(
      workingCharacter,
      gesture.gesture,
      gestureStartFrame,
      durationFrames,
      { intensity: gesture.intensity ?? 1, easing: gesture.easing ?? 'ease-in-out' },
    );
    const channels = new Set(plan.affectedParts.map((part) => `${part}:rotation`));
    for (const prior of ranges) {
      if (plan.startFrame < prior.endFrame && [...channels].some((channel) => prior.channels.has(channel))) {
        throw new Error(`Gesture sequence conflicts on ${[...channels].find((channel) => prior.channels.has(channel))?.split(':')[0] ?? 'a rig part'}. Compose gestures sequentially or use different body parts.`);
      }
    }
    ranges.push({ startFrame: plan.startFrame, endFrame: plan.endFrame, channels });
    keyframes.push(...plan.keyframes);
    workingCharacter = applyCharacterAction(workingCharacter, plan.keyframes, {
      replaceFrames: index > 0 ? [plan.startFrame] : [],
    }).character;
    steps.push({ gesture: plan.gesture, startFrame: plan.startFrame, endFrame: plan.endFrame, durationFrames, intensity: plan.intensity });
    cursor = Math.max(cursor, plan.endFrame);
  }
  return { characterId: character.id, startFrame, endFrame: cursor, steps, keyframes, keyframeCount: keyframes.length, character: workingCharacter };
}

export function createCharacterMotionTransitionPlan(
  character,
  startFrame,
  durationFrames,
  targetState,
  easing = 'ease-in-out',
  rootTargets = {},
  rootEasing = easing,
) {
  if (!character || character.type !== 'character') {
    throw new Error('Select a character before creating a motion transition.');
  }
  if (!MOTION_TRANSITION_STATES.includes(targetState)) {
    throw new Error(`Unsupported motion transition state "${targetState}".`);
  }
  const easingTypes = ['linear', 'ease-in', 'ease-out', 'ease-in-out'];
  if (!easingTypes.includes(easing) || !easingTypes.includes(rootEasing)) {
    throw new Error('Motion transition easing is not supported.');
  }
  if (
    !Number.isInteger(startFrame) ||
    startFrame < 0 ||
    !Number.isInteger(durationFrames) ||
    durationFrames < 1 ||
    durationFrames > MAX_ACTION_FRAMES
  ) {
    throw new Error('Motion transition start frame and duration must be valid frame values.');
  }
  const poseName = targetState === 'idle' || targetState === 'stop'
    ? 'standing'
    : targetState === 'walk' || targetState === 'run'
      ? 'walking'
      : targetState === 'wave'
        ? 'waving'
        : 'riding';
  const pose = CHARACTER_POSE_ROTATIONS[poseName];
  const partsByName = new Map(
    character.parts.map((part) => [
      part.id.startsWith(`${character.id}_`)
        ? part.id.slice(character.id.length + 1)
        : part.id,
      part,
    ]),
  );
  const endFrame = startFrame + durationFrames;
  const keyframes = Object.entries(pose).flatMap(([partName, targetRotation]) => {
    const part = partsByName.get(partName);
    if (!part) throw new Error(`Character is missing required rig part "${partName}".`);
    const startRotation = evaluateProperty(
      part.rotation ?? 0,
      part.keyframes?.rotation,
      startFrame,
    );
    return [
      { partId: part.id, property: 'rotation', frame: startFrame, value: startRotation, easing },
      { partId: part.id, property: 'rotation', frame: endFrame, value: targetRotation, easing: 'linear' },
    ];
  });
  const rootKeyframes = Object.entries(rootTargets).map(([property, targetValue]) => {
    if (!['x', 'y', 'rotation'].includes(property)) {
      throw new Error(`Unsupported transition root property "${property}".`);
    }
    if (typeof targetValue !== 'number' || !Number.isFinite(targetValue)) {
      throw new Error(`Transition root property "${property}" must be finite.`);
    }
    const startValue = evaluateProperty(
      character[property] ?? 0,
      character.keyframes?.[property],
      startFrame,
    );
    return [
      { partId: character.id, property, frame: startFrame, value: startValue, easing: rootEasing },
      { partId: character.id, property, frame: endFrame, value: targetValue, easing: 'linear' },
    ];
  }).flat();
  return {
    targetState,
    startFrame,
    endFrame,
    easing,
    rootEasing,
    keyframes,
    rootKeyframes,
  };
}

function solveArmRotations(shoulder, target, upperLength, lowerLength) {
  const dx = target.x - shoulder.x;
  const dy = target.y - shoulder.y;
  const distance = Math.hypot(dx, dy);
  if (
    distance < Math.abs(upperLength - lowerLength) ||
    distance > upperLength + lowerLength
  ) {
    throw new Error('The selected characters are too far apart for hand contact.');
  }
  const along = (upperLength ** 2 - lowerLength ** 2 + distance ** 2) / (2 * distance);
  const perpendicular = Math.sqrt(Math.max(0, upperLength ** 2 - along ** 2));
  const unitX = dx / distance;
  const unitY = dy / distance;
  const elbowCandidates = [-1, 1].map((direction) => ({
    x: shoulder.x + along * unitX - direction * perpendicular * unitY,
    y: shoulder.y + along * unitY + direction * perpendicular * unitX,
  }));
  const elbow = elbowCandidates.reduce((lower, candidate) =>
    candidate.y > lower.y ? candidate : lower,
  );
  const armRotation = (start, end) =>
    (Math.atan2(-(end.x - start.x), end.y - start.y) * 180) / Math.PI;
  const upperRotation = armRotation(shoulder, elbow);
  return {
    upperRotation,
    lowerRotation: armRotation(elbow, target) - upperRotation,
  };
}

export function createCharacterInteractionPlan(
  firstCharacter,
  secondCharacter,
  interactionName,
  startFrame,
  durationFrames = 1,
  sharedTravel = { x: 0, y: 0 },
) {
  if (
    !firstCharacter ||
    firstCharacter.type !== 'character' ||
    !secondCharacter ||
    secondCharacter.type !== 'character' ||
    firstCharacter.id === secondCharacter.id
  ) {
    throw new Error('Choose two different characters for an interaction.');
  }
  if (!CHARACTER_INTERACTIONS.includes(interactionName)) {
    throw new Error(`Unsupported character interaction "${interactionName}".`);
  }
  if (
    !Number.isInteger(startFrame) ||
    startFrame < 0 ||
    !Number.isInteger(durationFrames) ||
    durationFrames < 3 ||
    durationFrames > MAX_ACTION_FRAMES
  ) {
    throw new Error('Interaction start frame and duration must be valid frame values.');
  }
  if (
    !sharedTravel ||
    !Number.isFinite(sharedTravel.x ?? 0) ||
    !Number.isFinite(sharedTravel.y ?? 0)
  ) {
    throw new Error('Shared interaction travel must have finite x and y values.');
  }
  const travel = { x: sharedTravel.x ?? 0, y: sharedTravel.y ?? 0 };
  const definition = CHARACTER_INTERACTION_DEFINITIONS[interactionName];
  const contactStartFrame =
    startFrame + Math.round(durationFrames * definition.contactStart);
  const contactEndFrame =
    startFrame + Math.round(durationFrames * definition.contactEnd);
  const endFrame = startFrame + durationFrames;

  const firstAtFrame = evaluateObjectAtFrame(firstCharacter, startFrame);
  const secondAtFrame = evaluateObjectAtFrame(secondCharacter, startFrame);
  const firstAtContact = evaluateObjectAtFrame(
    firstCharacter,
    contactStartFrame,
  );
  const secondAtContact = evaluateObjectAtFrame(
    secondCharacter,
    contactStartFrame,
  );
  for (const character of [
    firstAtFrame,
    secondAtFrame,
    firstAtContact,
    secondAtContact,
  ]) {
    if (
      (character.rotation ?? 0) !== 0 ||
      (character.scaleX ?? 1) !== 1 ||
      (character.scaleY ?? 1) !== 1
    ) {
      throw new Error('Hand interactions require unrotated characters at scale 1.');
    }
  }

  const firstIsLeft =
    firstAtContact.x < secondAtContact.x ||
    (firstAtContact.x === secondAtContact.x &&
      firstCharacter.id.localeCompare(secondCharacter.id) < 0);
  const initialSeparation = Math.abs(firstAtContact.x - secondAtContact.x);
  const minimumSeparation = interactionName === 'hug' ? 72 : 95;
  if (initialSeparation < minimumSeparation) {
    throw new Error(`Place the characters side by side at least ${minimumSeparation} units apart.`);
  }
  const firstSide = firstIsLeft ? 1 : -1;
  const secondSide = -firstSide;
  const hugApproach = interactionName === 'hug'
    ? Math.min(24, Math.max(0, (initialSeparation - 72) / 2))
    : 0;
  const firstContactX = firstAtContact.x + firstSide * hugApproach;
  const secondContactX = secondAtContact.x + secondSide * hugApproach;
  if (interactionName === 'hug' && Math.abs(firstContactX - secondContactX) > 150) {
    throw new Error('Move the characters closer before planning a hug.');
  }
  const getArmParts = (character, side) => {
    const sideName = side > 0 ? 'right' : 'left';
    const parts = new Map(
      character.parts.map((part) => [
        part.id.slice(character.id.length + 1),
        part,
      ]),
    );
    const upperArm = parts.get(`${sideName}-upper-arm`);
    const lowerArm = parts.get(`${sideName}-lower-arm`);
    const hand = parts.get(`${sideName}-hand`);
    const thumb = parts.get(`${sideName}-thumb`);
    const fingers = [1, 2, 3, 4]
      .map((index) => parts.get(`${sideName}-finger-${index}`))
      .filter(Boolean);
    if (!upperArm || !lowerArm || !hand || lowerArm.y <= 0 || hand.y <= 0) {
      throw new Error(`Character "${character.name}" is missing a usable arm.`);
    }
    return { upperArm, lowerArm, hand, thumb, fingers, side };
  }
  const firstArm = getArmParts(firstCharacter, firstSide);
  const secondArm = getArmParts(secondCharacter, secondSide);
  const firstTorso = firstCharacter.parts.find(
    (part) => part.parentId === null,
  );
  const secondTorso = secondCharacter.parts.find(
    (part) => part.parentId === null,
  );
  if (!firstTorso || !secondTorso) {
    throw new Error('Both characters must have a root torso joint.');
  }
  const firstTorsoAtContact = evaluateObjectAtFrame(
    firstTorso,
    contactStartFrame,
  );
  const secondTorsoAtContact = evaluateObjectAtFrame(
    secondTorso,
    contactStartFrame,
  );
  if (
    firstTorsoAtContact.rotation !== 0 ||
    secondTorsoAtContact.rotation !== 0 ||
    firstTorsoAtContact.x !== 0 ||
    secondTorsoAtContact.x !== 0
  ) {
    throw new Error('Hand interactions require unrotated torsos with no horizontal offset.');
  }
  const firstShoulder = {
    x:
      firstContactX +
      firstTorsoAtContact.x +
      firstArm.upperArm.x,
    y:
      firstAtContact.y +
      firstTorsoAtContact.y +
      firstArm.upperArm.y,
  };
  const secondShoulder = {
    x:
      secondContactX +
      secondTorsoAtContact.x +
      secondArm.upperArm.x,
    y:
      secondAtContact.y +
      secondTorsoAtContact.y +
      secondArm.upperArm.y,
  };
  const contactPoint = {
    x: (firstShoulder.x + secondShoulder.x) / 2,
    y: (firstShoulder.y + secondShoulder.y) / 2 + 32,
  };
  const makeCharacterPlan = (character, arm, shoulder) => {
    const palmEdgeOffset =
      arm.hand.width / 2 + CHARACTER_PART_OUTLINE_WIDTH / 2;
    const sideOffset =
      arm.side > 0 ? -palmEdgeOffset : palmEdgeOffset;
    const partner = character.id === firstCharacter.id
      ? { ...secondAtContact, x: secondContactX }
      : { ...firstAtContact, x: firstContactX };
    const target = interactionName === 'hug'
      ? { x: partner.x - arm.side * 20, y: partner.y - 8 }
      : { x: contactPoint.x + sideOffset, y: contactPoint.y };
    const rotations = solveArmRotations(shoulder, target, arm.lowerArm.y, arm.hand.y);
    const baseRotations = new Map(
      [arm.upperArm, arm.lowerArm, arm.hand, arm.thumb, ...arm.fingers]
        .filter(Boolean)
        .map((part) => [
          part.id,
          evaluateProperty(
            part.rotation ?? 0,
            part.keyframes?.rotation,
            startFrame,
          ),
        ]),
    );
    const interactionParts = [
      [arm.upperArm, rotations.upperRotation],
      [arm.lowerArm, rotations.lowerRotation],
      [arm.hand, arm.side * definition.handRotation],
      ...(arm.thumb
        ? [[arm.thumb, -arm.side * definition.thumbCurl]]
        : []),
      ...arm.fingers.map((finger) => [
        finger,
        arm.side * definition.fingerCurl,
      ]),
    ];
    const keyframes = interactionParts.flatMap(([part, targetRotation]) => {
      const base = baseRotations.get(part.id) ?? 0;
      const points = [
        { frame: startFrame, value: base },
        {
          frame: contactStartFrame,
          value: targetRotation,
          easing: 'ease-in-out',
        },
        { frame: contactEndFrame, value: targetRotation },
        { frame: endFrame, value: base, easing: 'ease-in-out' },
      ];
      if (part.id === arm.hand.id && definition.handPulse > 0) {
        for (const [fraction, direction] of [
          [0.35, 1],
          [0.65, -1],
        ]) {
          const frame = Math.round(
            contactStartFrame +
              (contactEndFrame - contactStartFrame) * fraction,
          );
          if (frame > contactStartFrame && frame < contactEndFrame) {
            points.push({
              frame,
              value: targetRotation + arm.side * definition.handPulse * direction,
            });
          }
        }
      }
      return points
        .sort((first, second) => first.frame - second.frame)
        .map((point) => ({
          partId: part.id,
          property: 'rotation',
          ...point,
        }));
    });
    for (const property of ['x', 'y']) {
      const delta = travel[property];
      if (delta === 0) continue;
      const initial = evaluateProperty(
        character[property] ?? 0,
        character.keyframes?.[property],
        contactStartFrame,
      );
      if (interactionName === 'hug' && property === 'x') continue;
      keyframes.push(
        { partId: character.id, property, frame: contactStartFrame, value: initial },
        { partId: character.id, property, frame: contactEndFrame, value: initial + delta, easing: 'ease-in-out' },
        { partId: character.id, property, frame: endFrame, value: initial + delta, easing: 'ease-in-out' },
      );
    }
    if (interactionName === 'hug') {
      const initialX = evaluateProperty(
        character.x ?? 0,
        character.keyframes?.x,
        startFrame,
      );
      const contactX = character.id === firstCharacter.id ? firstContactX : secondContactX;
      const travelX = travel.x;
      keyframes.push(
        { partId: character.id, property: 'x', frame: startFrame, value: initialX },
        { partId: character.id, property: 'x', frame: contactStartFrame, value: contactX, easing: 'ease-in-out' },
        { partId: character.id, property: 'x', frame: contactEndFrame, value: contactX + travelX },
        { partId: character.id, property: 'x', frame: endFrame, value: initialX + travelX, easing: 'ease-in-out' },
      );
    }
    return {
      characterId: character.id,
      contactArmId: arm.upperArm.id,
      keyframes,
    };
  };

  return {
    interaction: interactionName,
    startFrame,
    endFrame,
    contactStartFrame,
    contactEndFrame,
    contactPoint,
    contactPoints: interactionName === 'hug'
      ? [
          { characterId: firstCharacter.id, x: secondContactX - firstSide * 20, y: secondAtContact.y - 8 },
          { characterId: secondCharacter.id, x: firstContactX - secondSide * 20, y: firstAtContact.y - 8 },
        ]
      : [
          { characterId: firstCharacter.id, x: contactPoint.x + (firstSide > 0 ? -1 : 1) * (firstArm.hand.width / 2 + CHARACTER_PART_OUTLINE_WIDTH / 2), y: contactPoint.y },
          { characterId: secondCharacter.id, x: contactPoint.x + (secondSide > 0 ? -1 : 1) * (secondArm.hand.width / 2 + CHARACTER_PART_OUTLINE_WIDTH / 2), y: contactPoint.y },
        ],
    sharedTravel: travel,
    participants: [
      makeCharacterPlan(firstCharacter, firstArm, firstShoulder),
      makeCharacterPlan(secondCharacter, secondArm, secondShoulder),
    ],
  };
}

export function applyCharacterAction(
  character,
  plan,
  { replaceExisting = false, replaceFrames = [], overlapStrategy } = {},
) {
  if (!character || character.type !== 'character' || !Array.isArray(plan)) {
    throw new Error('A character and a valid action keyframe plan are required.');
  }

  const plannedKeys = new Set(
    plan.map(({ partId, property, frame }) => `${partId}:${property}:${frame}`),
  );
  if (plannedKeys.size !== plan.length) {
    throw new Error('An action cannot generate duplicate keyframes.');
  }

  if (
    !Array.isArray(replaceFrames) ||
    replaceFrames.some((frame) => !Number.isInteger(frame) || frame < 0)
  ) {
    throw new Error('Action replacement frames must be non-negative integers.');
  }
  const replaceFrameSet = new Set(replaceFrames);
  const strategy = overlapStrategy ?? (replaceExisting ? 'replace' : 'reject');
  if (!['reject', 'replace', 'sequence', 'blend'].includes(strategy)) {
    throw new Error('Action overlapStrategy must be reject, replace, sequence, or blend.');
  }
  if (strategy === 'replace' && !replaceExisting) {
    throw new Error('Action overlapStrategy "replace" requires replaceExisting:true.');
  }
  const actionPlan = plan.filter((keyframe) => !keyframe.preRoll);
  const actionChannels = new Set(
    actionPlan.map(({ partId, property }) => `${partId}:${property}`),
  );
  const rangesByChannel = new Map();
  const valuesByChannel = new Map();
  for (const keyframe of actionPlan) {
    const key = `${keyframe.partId}:${keyframe.property}`;
    const range = rangesByChannel.get(key) ?? {
      start: keyframe.frame,
      end: keyframe.frame,
    };
    range.start = Math.min(range.start, keyframe.frame);
    range.end = Math.max(range.end, keyframe.frame);
    rangesByChannel.set(key, range);
    const values = valuesByChannel.get(key) ?? new Map();
    values.set(keyframe.frame, keyframe.value);
    valuesByChannel.set(key, values);
  }

  const collisions = [];
  let replacedCount = 0;
  const targets = [...character.parts, character];
  const nextTargets = targets.map((part) => {
    const channels = [...actionChannels].filter((key) =>
      key.startsWith(`${part.id}:`),
    );
    if (channels.length === 0) return part;

    let updatedPart = part;
    for (const channel of channels) {
      const property = channel.slice(part.id.length + 1);
      const range = rangesByChannel.get(channel);
      const generatedValues = valuesByChannel.get(channel);
      const existing = updatedPart.keyframes?.[property] ?? [];
      const overlapping = existing.filter(({ frame }) =>
        frame >= range.start && frame <= range.end,
      );
      const rejectedOverlaps = overlapping.filter(
        ({ frame, value }) =>
          strategy !== 'replace' &&
          !replaceFrameSet.has(frame) &&
          !(frame === range.start && generatedValues.get(frame) === value),
      );
      collisions.push(...rejectedOverlaps.map((keyframe) => ({
          partId: part.id,
          property,
          frame: keyframe.frame,
        })));
      const framesToReplace = new Set([
        ...(replaceExisting
          ? overlapping.map(({ frame }) => frame)
          : overlapping
              .filter(
                ({ frame, value }) =>
                  replaceFrameSet.has(frame) ||
                  (frame === range.start &&
                    generatedValues.get(frame) === value),
              )
              .map(({ frame }) => frame)),
      ]);
      replacedCount += framesToReplace.size;
      if (framesToReplace.size) {
        const remainingKeyframes = existing.filter(
          ({ frame }) => !framesToReplace.has(frame),
        );
        const nextKeyframes = { ...updatedPart.keyframes };
        if (remainingKeyframes.length) {
          nextKeyframes[property] = remainingKeyframes;
        } else {
          delete nextKeyframes[property];
        }
        updatedPart = {
          ...updatedPart,
          keyframes: nextKeyframes,
        };
      }
    }
    return updatedPart;
  });

  if (collisions.length && strategy !== 'replace') {
    const collisionSummary = collisions
      .map(({ partId, property, frame }) => `${partId}.${property}@${frame}`)
      .join(', ');
    const lastCollisionFrame = Math.max(...collisions.map(({ frame }) => frame));
    const strategyAdvice = strategy === 'sequence'
      ? ` Schedule this action at a later non-overlapping start frame (after ${lastCollisionFrame}).`
      : strategy === 'blend'
        ? ' Joint-keyframe blending is not supported for this action; use transition_motion for compatible motion blending or choose sequence.'
        : ' Choose an explicit overlapStrategy: sequence, replace with replaceExisting:true, or a supported transition blend.';
    throw new Error(
      `Action overlaps ${collisions.length} existing joint keyframe${collisions.length === 1 ? '' : 's'} (${collisionSummary}); overlap strategy "${strategy}" rejected the operation.${strategyAdvice}`,
    );
  }

  let updatedCharacter = {
    ...nextTargets.find((target) => target.id === character.id),
    parts: nextTargets.filter((target) => target.id !== character.id),
  };
  for (const keyframe of plan) {
    if (keyframe.partId === character.id) {
      updatedCharacter = addOrUpdateKeyframe(
        updatedCharacter,
        keyframe.property,
        keyframe.frame,
        keyframe.value,
        keyframe.easing,
      );
    } else {
      updatedCharacter = {
        ...updatedCharacter,
        parts: updatedCharacter.parts.map((part) =>
          part.id === keyframe.partId
            ? addOrUpdateKeyframe(
                part,
                keyframe.property,
                keyframe.frame,
                keyframe.value,
                keyframe.easing,
              )
            : part,
        ),
      };
    }
  }

  return { character: updatedCharacter, replacedKeyframes: replacedCount };
}

export function createCharacterActionSequencePlan(
  character,
  actions,
  startFrame,
) {
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > 100) {
    throw new Error('An action sequence must contain between 1 and 100 actions.');
  }
  if (!Number.isInteger(startFrame) || startFrame < 0) {
    throw new Error('Sequence start frame must be a non-negative integer.');
  }

  let cursor = startFrame;
  let workingCharacter = character;
  let replacedKeyframes = 0;
  let totalDurationFrames = 0;
  const steps = [];

  for (const [index, action] of actions.entries()) {
    if (!action || typeof action !== 'object') {
      throw new Error(`Sequence action ${index + 1} must be an object.`);
    }
    const durationFrames = action.durationFrames;
    if (!Number.isInteger(durationFrames) || durationFrames < 1) {
      throw new Error(
        `Sequence action ${index + 1} duration must be at least one frame.`,
      );
    }
    if (
      action.loop !== undefined &&
      typeof action.loop !== 'boolean'
    ) {
      throw new Error(`Sequence action ${index + 1} loop must be a boolean.`);
    }
    if (
      action.replaceExisting !== undefined &&
      typeof action.replaceExisting !== 'boolean'
    ) {
      throw new Error(
        `Sequence action ${index + 1} replaceExisting must be a boolean.`,
      );
    }
    if (
      action.overlapStrategy !== undefined &&
      !['reject', 'replace', 'sequence', 'blend'].includes(action.overlapStrategy)
    ) {
      throw new Error(
        `Sequence action ${index + 1} overlapStrategy must be reject, replace, sequence, or blend.`,
      );
    }
    totalDurationFrames += durationFrames;
    if (totalDurationFrames > MAX_ACTION_FRAMES) {
      throw new Error(
        `Action sequence duration must not exceed ${MAX_ACTION_FRAMES} frames.`,
      );
    }

    const actionStartFrame = cursor;
    const plan = createCharacterActionPlan(
      workingCharacter,
      action.action,
      actionStartFrame,
      durationFrames,
      action.loop ?? false,
    );
    const result = applyCharacterAction(workingCharacter, plan, {
      replaceExisting: action.replaceExisting ?? false,
      overlapStrategy: action.overlapStrategy,
      replaceFrames: index > 0 ? [actionStartFrame] : [],
    });
    workingCharacter = result.character;
    replacedKeyframes += result.replacedKeyframes;
    cursor += durationFrames;
    steps.push({
      action: action.action,
      startFrame: actionStartFrame,
      endFrame: cursor,
      durationFrames,
      loop: Boolean(action.loop),
      keyframeCount: plan.length,
    });
  }

  return {
    character: workingCharacter,
    startFrame,
    endFrame: cursor,
    steps,
    replacedKeyframes,
    keyframeCount: steps.reduce((count, step) => count + step.keyframeCount, 0),
  };
}
