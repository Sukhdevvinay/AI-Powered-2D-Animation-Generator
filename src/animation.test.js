// Tests keyframe interpolation, easing, and editing, including boundary cases
// and the guarantee that evaluation does not mutate saved animation data.

// Import strict assertions from Node.js standard assertion module.
import assert from 'node:assert/strict';
// Import built-in test runner function from Node.js.
import test from 'node:test';
// Import keyframe calculation and manipulation functions from animation module.
import {
  // Adds or edits an existing keyframe on an object.
  addOrUpdateKeyframe,
  // Applies easing math curves to time progression.
  applyEasing,
  // Calculates an object's visual properties at a frame.
  evaluateObjectAtFrame,
  // Evaluates a single animated property's value at a frame.
  evaluateProperty,
  // Interpolates between keyframe points.
  interpolateValue,
  // Moves a keyframe to a different frame.
  moveKeyframe,
  // Deletes a keyframe.
  removeKeyframe,
  // Changes the easing curve on a keyframe.
  updateKeyframeEasing,
// End of imports from animation.js.
} from './animation.js';

// Unit test: Verify linear interpolation calculates exact keyframe values and midpoint values accurately.
test('interpolation returns exact and linearly interpolated values', () => {
  // Define test keyframes array: value starts at 100 on frame 0, reaches 400 at frame 60.
  const keyframes = [
    // Starting keyframe: frame 0, value 100.
    { frame: 0, value: 100 },
    // Ending keyframe: frame 60, value 400.
    { frame: 60, value: 400 },
  // End of keyframes array.
  ];

  // At frame 0, value must match starting keyframe exactly (100).
  assert.equal(interpolateValue(keyframes, 0), 100);
  // At midpoint frame 30, value must be exactly halfway between 100 and 400 (250).
  assert.equal(interpolateValue(keyframes, 30), 250);
  // At frame 60, value must match ending keyframe exactly (400).
  assert.equal(interpolateValue(keyframes, 60), 400);
// End of test.
});

// Unit test: Verify that queries outside the keyframe range hold (clamp to) the nearest boundary value.
test('interpolation holds endpoint values outside the keyed range', () => {
  // Define keyframes covering frames 10 to 40.
  const keyframes = [
    // First keyframe at frame 10.
    { frame: 10, value: 20 },
    // Last keyframe at frame 40.
    { frame: 40, value: 80 },
  // End of keyframes array.
  ];

  // For frame 0 (before the first keyframe at frame 10), it should clamp to frame 10's value (20).
  assert.equal(interpolateValue(keyframes, 0), 20);
  // For frame 50 (after the last keyframe at frame 40), it should clamp to frame 40's value (80).
  assert.equal(interpolateValue(keyframes, 50), 80);
// End of test.
});

// Unit test: Verify that an empty keyframe channel returns undefined or falls back to static base value.
test('empty channels preserve their base value', () => {
  // When no keyframes exist, interpolateValue returns undefined.
  assert.equal(interpolateValue([], 10), undefined);
  // evaluateProperty falls back to the static base value (42) when keyframes list is empty.
  assert.equal(evaluateProperty(42, [], 10), 42);
// End of test.
});

// Unit test: Verify that having multiple keyframes on the exact same frame does not cause division by zero.
test('duplicate-frame input does not divide by zero', () => {
  // Assert interpolateValue handles duplicate frame numbers safely without NaN or crashes.
  assert.equal(
    // Call interpolateValue with two keyframes on frame 0.
    interpolateValue(
      // Keyframes list.
      [
        // First keyframe at frame 0.
        { frame: 0, value: 100 },
        // Second keyframe at frame 0.
        { frame: 0, value: 300 },
      // End of keyframes list.
      ],
      // Query frame 0.
      0,
    // End of call.
    ),
    // Expected result is the value of the first keyframe (100).
    100,
  // End of assertion.
  );
// End of test.
});

// Unit test: Verify mathematical correctness and bounds clamping of easing algorithms.
test('easing functions transform normalized progress and preserve boundaries', () => {
  // Ease-in progress at 0 is 0.
  assert.equal(applyEasing(0, 'ease-in'), 0);
  // Ease-out progress at 1 is 1.
  assert.equal(applyEasing(1, 'ease-out'), 1);
  // Linear progress at 0.5 is 0.5.
  assert.equal(applyEasing(0.5, 'linear'), 0.5);
  // Ease-in (quadratic t^2) at 0.5 is 0.25 (0.5 * 0.5).
  assert.equal(applyEasing(0.5, 'ease-in'), 0.25);
  // Ease-out (1 - (1-t)^2) at 0.5 is 0.75 (1 - 0.25).
  assert.equal(applyEasing(0.5, 'ease-out'), 0.75);
  // Ease-in-out at 0.5 is symmetric at 0.5.
  assert.equal(applyEasing(0.5, 'ease-in-out'), 0.5);
  // Negative progress clamps to 0.
  assert.equal(applyEasing(-1, 'linear'), 0);
  // Progress greater than 1 clamps to 1.
  assert.equal(applyEasing(2, 'linear'), 1);
// End of test.
});

// Unit test: Verify that easing on a keyframe applies to the time span following that keyframe.
test('easing metadata applies to the segment after its keyframe', () => {
  // Create object with ease-in keyframe on frame 0 transitioning to frame 60.
  const object = {
    // Base static X.
    x: 10,
    // Keyframes container.
    keyframes: {
      // Keyframes for X property.
      x: [
        // Frame 0 keyframe with ease-in easing specified.
        { frame: 0, value: 0, easing: 'ease-in' },
        // Frame 60 keyframe.
        { frame: 60, value: 100 },
      // End of keyframes array.
      ],
    // End of keyframes container.
    },
  // End of object.
  };

  // At frame 30 (50% progress), ease-in yields 25% progress: 0 + (100 - 0) * 0.25 = 25.
  assert.equal(evaluateObjectAtFrame(object, 30).x, 25);
  // Ensure the original object retains its easing setting intact.
  assert.equal(object.keyframes.x[0].easing, 'ease-in');
// End of test.
});

// Unit test: Verify that adding a keyframe at an existing frame updates it instead of creating duplicates.
test('adding a keyframe updates the same frame instead of duplicating it', () => {
  // Initial object with keyframe on frame 0 with value 100.
  const object = {
    // Unique ID.
    id: 'rectangle-1',
    // Shape type.
    type: 'rectangle',
    // Static X.
    x: 100,
    // Static Y.
    y: 200,
    // Existing keyframe.
    keyframes: { x: [{ frame: 0, value: 100 }] },
  // End of object.
  };

  // Update frame 0 value to 150.
  const updated = addOrUpdateKeyframe(object, 'x', 0, 150);
  // Assert updated object contains only one keyframe with new value 150.
  assert.deepEqual(updated.keyframes.x, [{ frame: 0, value: 150 }]);
  // Assert original object was not mutated and retains value 100.
  assert.equal(object.keyframes.x[0].value, 100);
// End of test.
});

// Unit test: Verify that removing the last keyframe of a property deletes that property key cleanly.
test('keyframe removal deletes empty channels without mutating source data', () => {
  // Initial object with keyframes on both x and y properties.
  const object = {
    // Keyframes map.
    keyframes: {
      // Single keyframe on x.
      x: [{ frame: 0, value: 20 }],
      // Single keyframe on y.
      y: [{ frame: 0, value: 30 }],
    // End of keyframes.
    },
  // End of object.
  };
  // Remove the keyframe on x at frame 0.
  const updated = removeKeyframe(object, 'x', 0);

  // Assert that property x is deleted from keyframes, leaving only y.
  assert.deepEqual(updated.keyframes, { y: [{ frame: 0, value: 30 }] });
  // Assert original object was not mutated.
  assert.equal(object.keyframes.x.length, 1);
// End of test.
});

// Unit test: Verify that moving a keyframe changes its frame number and rejects collisions with existing frames.
test('moving a keyframe keeps it unique and rejects occupied frames', () => {
  // Initial object with keyframes at frame 0 and frame 30.
  const object = {
    // Keyframes map.
    keyframes: {
      // Keyframes list.
      x: [
        // Frame 0 keyframe.
        { frame: 0, value: 10 },
        // Frame 30 keyframe.
        { frame: 30, value: 20 },
      // End of keyframes list.
      ],
    // End of keyframes map.
    },
  // End of object.
  };
  // Move keyframe from frame 0 to frame 15.
  const moved = moveKeyframe(object, 'x', 0, 15);
  // Assert that keyframe moved to frame 15.
  assert.deepEqual(moved.keyframes.x, [
    // Frame 15 keyframe.
    { frame: 15, value: 10 },
    // Frame 30 keyframe.
    { frame: 30, value: 20 },
  // End of list.
  ]);
  // Assert that trying to move to frame 30 (which is already occupied) is rejected and returns unchanged.
  assert.equal(moveKeyframe(moved, 'x', 15, 30), moved);
  // Assert original object was not mutated.
  assert.equal(object.keyframes.x[0].frame, 0);
// End of test.
});

// Unit test: Verify updating easing alters only the targeted keyframe's easing and preserves other channels.
test('changing easing preserves keyframe values and other channels', () => {
  // Initial object with keyframes on x and y.
  const object = {
    // Keyframes container.
    keyframes: {
      // Keyframe on x.
      x: [{ frame: 0, value: 10 }],
      // Keyframe on y.
      y: [{ frame: 0, value: 20 }],
    // End of keyframes container.
    },
  // End of object.
  };
  // Update easing on x keyframe to 'ease-out'.
  const updated = updateKeyframeEasing(object, 'x', 0, 'ease-out');

  // Assert x keyframe now has easing: 'ease-out'.
  assert.deepEqual(updated.keyframes.x, [
    // Updated keyframe object.
    { frame: 0, value: 10, easing: 'ease-out' },
  // End of list.
  ]);
  // Assert y keyframe is untouched.
  assert.deepEqual(updated.keyframes.y, [{ frame: 0, value: 20 }]);
// End of test.
});

// Unit test: Verify that evaluating an object creates a new display copy without mutating saved project data.
test('object evaluation interpolates a display copy without mutating saved data', () => {
  // Create object with keyframes across multiple animated properties (x, rotation, scaleX, opacity).
  const object = {
    // Unique ID.
    id: 'rectangle-1',
    // Base static X.
    x: 12,
    // Base static Y.
    y: 20,
    // Keyframes map.
    keyframes: {
      // Keyframes for x (100 to 400).
      x: [
        // Frame 0 keyframe.
        { frame: 0, value: 100 },
        // Frame 60 keyframe.
        { frame: 60, value: 400 },
      // End of x.
      ],
      // Keyframes for rotation (0 to 180).
      rotation: [
        // Frame 0 keyframe.
        { frame: 0, value: 0 },
        // Frame 60 keyframe.
        { frame: 60, value: 180 },
      // End of rotation.
      ],
      // Keyframes for scaleX (1 to 3).
      scaleX: [
        // Frame 0 keyframe.
        { frame: 0, value: 1 },
        // Frame 60 keyframe.
        { frame: 60, value: 3 },
      // End of scaleX.
      ],
      // Keyframes for opacity (1 to 0).
      opacity: [
        // Frame 0 keyframe.
        { frame: 0, value: 1 },
        // Frame 60 keyframe.
        { frame: 60, value: 0 },
      // End of opacity.
      ],
    // End of keyframes map.
    },
  // End of object.
  };

  // Evaluate object at frame 30 (the 50% midpoint).
  const evaluated = evaluateObjectAtFrame(object, 30);
  // Assert interpolated x is 250 (halfway between 100 and 400).
  assert.equal(evaluated.x, 250);
  // Assert interpolated rotation is 90 (halfway between 0 and 180).
  assert.equal(evaluated.rotation, 90);
  // Assert interpolated scaleX is 2 (halfway between 1 and 3).
  assert.equal(evaluated.scaleX, 2);
  // Assert interpolated opacity is 0.5 (halfway between 1 and 0).
  assert.equal(evaluated.opacity, 0.5);
  // Assert that original object static property was not modified.
  assert.equal(object.x, 12);
  // Assert original keyframe 0 value is preserved.
  assert.equal(object.keyframes.x[0].value, 100);
  // Assert original keyframe 1 value is preserved.
  assert.equal(object.keyframes.x[1].value, 400);
  // Assert evaluated object is a separate copy and not the same object reference.
  assert.notEqual(evaluated, object);
// End of test.
});
