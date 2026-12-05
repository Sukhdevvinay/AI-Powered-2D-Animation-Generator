import assert from 'node:assert/strict';
import test from 'node:test';
import {
  addCameraKeyframe,
  createDefaultCamera,
  evaluateCameraAtFrame,
  moveCameraKeyframe,
  normalizeCamera,
  removeCameraKeyframe,
  updateCameraKeyframeEasing,
} from './camera.js';

test('default camera centers the stage at unit zoom', () => {
  assert.deepEqual(createDefaultCamera(1000, 600), {
    x: 500,
    y: 300,
    zoom: 1,
    keyframes: { x: [], y: [], zoom: [] },
  });
});

test('camera keyframes interpolate position and zoom using easing', () => {
  const camera = normalizeCamera(
    {
      x: 640,
      y: 360,
      zoom: 1,
      keyframes: {
        x: [
          { frame: 0, value: 640, easing: 'ease-in' },
          { frame: 60, value: 840 },
        ],
        zoom: [
          { frame: 0, value: 1, easing: 'ease-in' },
          { frame: 60, value: 2 },
        ],
      },
    },
    1280,
    720,
    10,
  );

  assert.deepEqual(evaluateCameraAtFrame(camera, 30), {
    x: 690,
    y: 360,
    zoom: 1.25,
  });
  assert.deepEqual(evaluateCameraAtFrame(camera, 60), {
    x: 840,
    y: 360,
    zoom: 2,
  });
});

test('a later first camera key interpolates from the static scene framing', () => {
  const camera = normalizeCamera(
    {
      x: 640,
      y: 360,
      zoom: 1,
      keyframes: {
        x: [{ frame: 30, value: 940 }],
        y: [],
        zoom: [],
      },
    },
    1280,
    720,
    2,
  );

  assert.equal(evaluateCameraAtFrame(camera, 0).x, 640);
  assert.equal(evaluateCameraAtFrame(camera, 15).x, 790);
  assert.equal(evaluateCameraAtFrame(camera, 30).x, 940);
});

test('camera validation rejects invalid zoom, duplicate frames, and out-of-duration keys', () => {
  assert.throws(() => normalizeCamera({ zoom: 0 }), /between 0.1 and 5/);
  assert.throws(
    () =>
      normalizeCamera({
        keyframes: {
          x: [
            { frame: 0, value: 640 },
            { frame: 0, value: 650 },
          ],
        },
      }),
    /duplicates frame 0/,
  );
  assert.throws(
    () =>
      normalizeCamera(
        { keyframes: { zoom: [{ frame: 31, value: 2 }] } },
        1280,
        720,
        1,
      ),
    /within the scene duration/,
  );
});

test('camera keyframes can be updated, moved, eased, and removed immutably', () => {
  const original = createDefaultCamera();
  const first = addCameraKeyframe(original, 'x', 0, 640, 'linear');
  const updated = addCameraKeyframe(first, 'x', 0, 700, 'ease-out');
  const moved = moveCameraKeyframe(updated, 'x', 0, 30);
  const eased = updateCameraKeyframeEasing(moved, 'x', 30, 'ease-in-out');
  const removed = removeCameraKeyframe(eased, 'x', 30);

  assert.equal(original.keyframes.x.length, 0);
  assert.deepEqual(updated.keyframes.x, [
    { frame: 0, value: 700, easing: 'ease-out' },
  ]);
  assert.deepEqual(eased.keyframes.x, [
    { frame: 30, value: 700, easing: 'ease-in-out' },
  ]);
  assert.deepEqual(removed.keyframes.x, []);
});
