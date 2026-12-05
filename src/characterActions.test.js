// Checks generated character actions and interactions for deterministic timing,
// editable joint keyframes, safe composition, and project round-trip behavior.

// Import strict assertions from Node.js built-in assertion module.
import assert from 'node:assert/strict';
// Import test runner function from Node.js test library.
import test from 'node:test';
// Import factory function to create a rigged 2D character.
import { createCharacter } from './character.js';
// Import character action and gesture planning functions to test.
import {
  CHARACTER_GESTURES,
  CHARACTER_POSES,
  CHARACTER_EXPRESSIONS,
  // Applies planned keyframes to character parts.
  applyCharacterAction,
  // Creates keyframe plan for a standard action (e.g. wave, walk).
  createCharacterActionPlan,
  // Creates keyframe plan for a series of consecutive actions.
  createCharacterActionSequencePlan,
  // Creates keyframe plan for a 2-character physical interaction (e.g. hand-holding).
  createCharacterInteractionPlan,
  // Creates static or blended keyframe pose plan.
  createCharacterPosePlan,
  // Creates keyframe plan for an expressive gesture.
  createCharacterGesturePlan,
  // Creates keyframe plan for a sequential series of gestures.
  createCharacterGestureSequencePlan,
  createCharacterExpressionPlan,
  createCharacterEmotionPlan,
  createCharacterEmotionSequencePlan,
// End of imports from characterActions.
} from './characterActions.js';
// Import helper to evaluate object state at a frame.
import { evaluateObjectAtFrame } from './animation.js';
// Import project parser to test persistence.
import { parseProject } from './project.js';

// Helper function to find a specific body part of a character by its name suffix (e.g. 'right-hand').
function getPart(character, suffix) {
  // Search parts array for item whose ID ends with '_' followed by the suffix.
  return character.parts.find((part) => part.id.endsWith(`_${suffix}`));
// End of getPart helper.
}

// Unit test: Verify expressive poses and gestures create deterministic, reproducible joint keyframes.
test('expressive poses and gestures create editable deterministic joint plans', () => {
  // Create a test actor character at (400, 300).
  const character = createCharacter('actor', 400, 300, 'Actor');
  // Generate pose plan for 'excited' pose from frame 0 over 15 frames.
  const pose = createCharacterPosePlan(character, 'excited', 0, 15);
  // Generate gesture plan for 'celebrate' gesture from frame 15 over 30 frames.
  const gesture = createCharacterGesturePlan(character, 'celebrate', 15, 30, {
    // 80% gesture movement intensity.
    intensity: 0.8,
    // Ease-out transition easing.
    easing: 'ease-out',
  // End of gesture options.
  });
  // Verify pose plan animates at least 13 joints.
  assert.ok(pose.length >= 13);
  // Verify gesture plan has at least 4 keyframes.
  assert.ok(gesture.keyframes.length >= 4);
  // Verify determinism: repeating the exact same call produces identical part IDs and frame numbers.
  assert.deepEqual(
    // Map current keyframes to [partId, frame] pairs.
    gesture.keyframes.map(({ partId, frame }) => [partId, frame]),
    // Map second call's keyframes to [partId, frame] pairs.
    createCharacterGesturePlan(character, 'celebrate', 15, 30, {
      intensity: 0.8,
      easing: 'ease-out',
    }).keyframes.map(({ partId, frame }) => [partId, frame]),
  // End of assertion.
  );
// End of test.
});

// Unit test: Verify gesture sequences chain smoothly in chronological order and reject conflicting overlapping gestures on the same part.
test('gesture sequences compose sequentially and reject same-part overlap', () => {
  // Create test character.
  const character = createCharacter('actor', 400, 300, 'Actor');
  // Plan sequence of two non-conflicting gestures starting at frame 10.
  const sequence = createCharacterGestureSequencePlan(character, [
    // Step 1: Raise arms for 20 frames.
    { gesture: 'raise-arms', durationFrames: 20 },
    // Step 2: Nod for 15 frames.
    { gesture: 'nod', durationFrames: 15 },
  ], 10);
  // Assert total end frame is 10 + 20 + 15 = 45.
  assert.equal(sequence.endFrame, 45);
  // Assert sequence contains 2 steps.
  assert.equal(sequence.steps.length, 2);
  // Assert that overlapping head gestures (nod and shake-head simultaneously) throw a conflict error on torso/head.
  assert.throws(
    // Function attempting conflicting gestures.
    () => createCharacterGestureSequencePlan(character, [
      { gesture: 'nod', durationFrames: 20 },
      { gesture: 'shake-head', startFrame: 20, durationFrames: 15 },
    ], 10),
    // Expected error regex matching conflict on body part.
    /conflicts on torso/,
  // End of assert.throws.
  );
// End of test.
});

test('all registered expressive poses and gesture primitives resolve to editable rig joints', () => {
  const character = createCharacter('pose-catalog', 400, 300, 'Pose Catalog');
  for (const poseName of CHARACTER_POSES) {
    const plan = createCharacterPosePlan(character, poseName, 0, 6);
    assert.ok(plan.length > 0, `${poseName} should create keyframes`);
    assert.ok(plan.every(({ partId, property }) =>
      character.parts.some((part) => part.id === partId) && property === 'rotation'));
  }
  for (const gestureName of CHARACTER_GESTURES) {
    const plan = createCharacterGesturePlan(character, gestureName, 0, 12);
    assert.ok(plan.keyframes.length > 0, `${gestureName} should create keyframes`);
    assert.ok(plan.keyframes.every(({ partId }) =>
      character.parts.some((part) => part.id === partId)));
  }
});

test('raising then lowering both arms composes back to the starting rotations', () => {
  const character = createCharacter('celebrator', 400, 300, 'Celebrator');
  const sequence = createCharacterGestureSequencePlan(character, [
    { gesture: 'raise-arms', durationFrames: 12 },
    { gesture: 'lower-arms', durationFrames: 12 },
  ], 5);
  for (const suffix of ['left-upper-arm', 'right-upper-arm', 'left-lower-arm', 'right-lower-arm']) {
    const part = sequence.character.parts.find((item) => item.id.endsWith(`_${suffix}`));
    assert.equal(evaluateObjectAtFrame(part, sequence.endFrame).rotation, part.rotation ?? 0);
  }
});

test('facial expressions create deterministic editable face keyframes and synchronize body poses', () => {
  const character = createCharacter('expression-actor', 400, 300, 'Expression Actor');
  const legacyCharacter = {
    ...character,
    parts: character.parts.filter((part) => !part.id.endsWith('_mouth-smile') && !part.id.endsWith('_mouth-frown')),
  };
  const legacyExpression = createCharacterExpressionPlan(legacyCharacter, 'happy', 0, 10);
  assert.ok(legacyExpression.keyframes.length > 0);
  assert.equal(legacyExpression.affectedParts.includes('mouth-smile'), false);
  const eye = getPart(character, 'left-eye');
  const withPriorScale = {
    ...character,
    parts: character.parts.map((part) => part.id === eye.id
      ? { ...part, keyframes: { scaleY: [{ frame: 0, value: 1 }, { frame: 10, value: 0.9 }] } }
      : part),
  };
  for (const expression of CHARACTER_EXPRESSIONS) {
    const plan = createCharacterExpressionPlan(withPriorScale, expression, 10, 15, {
      intensity: 0.8,
      easing: 'ease-out',
    });
    assert.ok(plan.keyframes.length > 0, `${expression} should key facial controls`);
    assert.ok(plan.keyframes.every(({ partId }) =>
      withPriorScale.parts.some((part) => part.id === partId)));
    assert.equal(plan.keyframes.every(({ easing }) => easing === 'ease-out'), true);
    assert.equal(plan.keyframes.find(({ partId, property, frame }) =>
      partId === eye.id && property === 'scaleY' && frame === 10).value, 0.9);
  }
  const synced = createCharacterEmotionPlan(character, 'happy', 20, 30, {
    syncBodyPose: true,
  });
  const faceOnly = createCharacterEmotionPlan(character, 'happy', 20, 30, {
    syncBodyPose: false,
  });
  assert.equal(synced.bodyPose, 'excited');
  assert.ok(synced.keyframes.some(({ partId }) => partId === getPart(character, 'torso').id));
  assert.equal(faceOnly.bodyPose, null);
  assert.equal(faceOnly.keyframes.some(({ partId }) => partId === getPart(character, 'torso').id), false);
});

test('emotion synchronization shapes body language and sequences emotions through eased holds', () => {
  const character = createCharacter('emotion-sequence', 400, 300, 'Emotion Sequence');
  const surprised = createCharacterEmotionPlan(character, 'surprised', 0, 20, {
    easing: 'ease-out',
    intensity: 0.8,
    syncBodyPose: true,
  });
  assert.equal(surprised.bodyPose, 'surprised');
  const leftArm = getPart(character, 'left-upper-arm');
  const head = getPart(character, 'head');
  assert.equal(surprised.keyframes.find(({ partId, frame }) => partId === leftArm.id && frame === 20).value, -84);
  assert.equal(surprised.keyframes.find(({ partId, frame }) => partId === head.id && frame === 20).value, -6.4);
  assert.equal(surprised.keyframes.filter(({ partId }) => partId === head.id).every(({ easing }) => easing === 'ease-out'), true);

  const sequence = createCharacterEmotionSequencePlan(character, [
    { expression: 'happy', durationFrames: 10, holdFrames: 5, easing: 'linear' },
    { expression: 'sad', durationFrames: 20, syncBodyPose: true },
  ], 30);
  assert.deepEqual(sequence.steps.map(({ startFrame, endFrame }) => [startFrame, endFrame]), [[30, 40], [45, 65]]);
  assert.equal(sequence.endFrame, 65);
  const smile = getPart(sequence.character, 'mouth-smile');
  const frown = getPart(sequence.character, 'mouth-frown');
  assert.equal(evaluateObjectAtFrame(smile, 40).opacity, 1);
  assert.equal(evaluateObjectAtFrame(smile, 45).opacity, 1);
  assert.equal(evaluateObjectAtFrame(smile, 65).opacity, 0);
  assert.equal(evaluateObjectAtFrame(frown, 65).opacity, 1);
});

// Unit test: Verify that waving animates arm joints and finger details without rotating the character root container.
test('wave creates timed joint keyframes without rotating the character root', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Create waving animation plan starting at frame 30 for 60 frames.
  const plan = createCharacterActionPlan(character, 'wave', 30, 60);
  // Apply action keyframes onto the character rig.
  const { character: animated } = applyCharacterAction(character, plan);
  // Retrieve animated body parts.
  const upperArm = getPart(animated, 'right-upper-arm');
  const lowerArm = getPart(animated, 'right-lower-arm');
  const hand = getPart(animated, 'right-hand');
  const thumb = getPart(animated, 'right-thumb');
  const firstFinger = getPart(animated, 'right-finger-1');

  // Verify that character root itself did not rotate.
  assert.equal(animated.rotation, 0);
  // Verify upper arm keyframe frames [start hold, raise, wave peak, settle].
  assert.deepEqual(
    upperArm.keyframes.rotation.map(({ frame }) => frame),
    [0, 30, 40, 90],
  );
  // Verify arm raised angle at frame 40 is -87 degrees.
  assert.equal(
    upperArm.keyframes.rotation.find(({ frame }) => frame === 40).value,
    -87,
  );
  // Verify lower arm, hand, thumb, and finger have multiple keyframe cycles.
  assert.equal(lowerArm.keyframes.rotation.length, 8);
  assert.equal(hand.keyframes.rotation.length, 8);
  assert.equal(thumb.keyframes.rotation.length, 8);
  assert.equal(firstFinger.keyframes.rotation.length, 8);
  // Verify finger rotates between frame 30 and 40.
  assert.notEqual(
    evaluateObjectAtFrame(firstFinger, 40).rotation,
    evaluateObjectAtFrame(firstFinger, 30).rotation,
  );
  // Verify resting rotation at frame 0 is default 8 degrees.
  assert.equal(evaluateObjectAtFrame(upperArm, 0).rotation, 8);
  // Verify raised rotation at frame 40 is -87 degrees.
  assert.equal(evaluateObjectAtFrame(upperArm, 40).rotation, -87);
  // Verify original input character was not mutated.
  assert.equal(character.parts.find((part) => part.id === upperArm.id).keyframes, undefined);
// End of test.
});

// Unit test: Verify that walking creates seamless alternating arm and leg motion cycles with vertical torso bobbing.
test('walk repeats a seamless arm and leg cycle over the requested duration', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Plan walk action starting at frame 15 for 75 frames with looping enabled.
  const plan = createCharacterActionPlan(character, 'walk', 15, 75, true);
  // Apply action keyframes to character.
  const { character: animated } = applyCharacterAction(character, plan);
  // Get leg, arm, and torso parts.
  const leftLeg = getPart(animated, 'left-upper-leg');
  const rightArm = getPart(animated, 'right-upper-arm');
  const torso = getPart(animated, 'torso');

  // Verify keyframe frame numbers for left leg.
  assert.deepEqual(
    leftLeg.keyframes.rotation.map(({ frame }) => frame),
    [0, 15, 21, 28, 33, 40, 46, 53, 58, 65, 71, 78, 83, 90],
  );
  // Verify left leg rotation at frame 15 is 0 degrees (neutral pass).
  assert.equal(
    leftLeg.keyframes.rotation.find(({ frame }) => frame === 15).value,
    0,
  );
  // Verify last left leg keyframe ends at 0 degrees.
  assert.equal(leftLeg.keyframes.rotation.at(-1).value, 0);
  // Verify peak forward swing angle of left leg at frame 21 is +18 degrees.
  assert.equal(
    leftLeg.keyframes.rotation.find(({ frame }) => frame === 21).value,
    18,
  );
  // Verify peak backward swing angle of right leg at frame 21 is opposite (-18 degrees).
  assert.equal(
    getPart(animated, 'right-upper-leg').keyframes.rotation.find(
      ({ frame }) => frame === 21,
    ).value,
    -18,
  );
  // Verify right arm initial swing rotation at frame 15 is 8 degrees.
  assert.equal(
    rightArm.keyframes.rotation.find(({ frame }) => frame === 15).value,
    8,
  );
  // Verify torso vertical bounce keyframes exist at frame 0, 15, and 90.
  assert.equal(torso.keyframes.y[0].frame, 0);
  assert.equal(torso.keyframes.y[1].frame, 15);
  assert.equal(torso.keyframes.y.at(-1).frame, 90);
  // Verify character rig has full set of parts.
  assert.ok(animated.parts.length > 17);
// End of test.
});

// Unit test: Verify riding pose bends upper and lower legs symmetrically for seated bicycle posture.
test('riding pose bends legs in mirrored directions and reaches the target pose', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Plan riding pose transition from frame 0 to frame 30.
  const plan = createCharacterPosePlan(character, 'riding', 0, 30);
  // Apply pose keyframes.
  const { character: animated } = applyCharacterAction(character, plan);

  // Left upper leg rotated forward (+45 deg).
  assert.equal(
    evaluateObjectAtFrame(getPart(animated, 'left-upper-leg'), 30).rotation,
    45,
  );
  // Right upper leg mirrored (-45 deg).
  assert.equal(
    evaluateObjectAtFrame(getPart(animated, 'right-upper-leg'), 30).rotation,
    -45,
  );
  // Left lower leg bent at knee (-55 deg).
  assert.equal(
    evaluateObjectAtFrame(getPart(animated, 'left-lower-leg'), 30).rotation,
    -55,
  );
  // Right lower leg bent mirrored (+55 deg).
  assert.equal(
    evaluateObjectAtFrame(getPart(animated, 'right-lower-leg'), 30).rotation,
    55,
  );
// End of test.
});

// Unit test: Verify 2-character cooperative hand-holding maintains exact palm contact across shared movement.
test('paired hand interactions preserve palm-edge contact during shared travel', () => {
  // Create first character at x: 350.
  const first = createCharacter('character-1', 350, 300, 'Character 1');
  // Create second character at x: 500.
  const second = createCharacter('character-2', 500, 300, 'Character 2');
  // Plan hand-holding interaction moving (+120, +15) between frames 30 and 60.
  const plan = createCharacterInteractionPlan(
    first,
    second,
    'hand-holding',
    30,
    30,
    { x: 120, y: 15 },
  );
  // Apply generated interaction keyframes to both character rigs.
  const animated = new Map(
    plan.participants.map((participant) => [
      participant.characterId,
      applyCharacterAction(
        participant.characterId === first.id ? first : second,
        participant.keyframes,
      ).character,
    ]),
  );
  // Kinematics helper to compute world wrist position from shoulder, elbow, and wrist transforms.
  const wristPosition = (character, side, frame) => {
    // Get upper arm.
    const upperArm = getPart(character, `${side}-upper-arm`);
    // Get lower arm.
    const lowerArm = getPart(character, `${side}-lower-arm`);
    // Get hand.
    const hand = getPart(character, `${side}-hand`);
    // Get upper arm rotation.
    const upperRotation = evaluateObjectAtFrame(upperArm, frame).rotation;
    // Get lower arm rotation.
    const lowerRotation = evaluateObjectAtFrame(lowerArm, frame).rotation;
    // Vector offset to elbow joint rotated by upper arm angle.
    const elbowOffset = rotateVector(0, lowerArm.y, upperRotation);
    // Vector offset to wrist rotated by combined shoulder + elbow angle.
    const wristOffset = rotateVector(0, hand.y, upperRotation + lowerRotation);
    // Root character transform.
    const root = evaluateObjectAtFrame(character, frame);
    // Sum root, shoulder, elbow, and wrist offsets.
    return {
      x: root.x + upperArm.x + elbowOffset.x + wristOffset.x,
      y: root.y + upperArm.y + elbowOffset.y + wristOffset.y,
    };
  };
  // Math helper to rotate a 2D offset vector by degrees.
  const rotateVector = (x, y, degrees) => {
    // Degrees to radians.
    const radians = (degrees * Math.PI) / 180;
    // Return rotated 2D vector coordinates.
    return {
      x: x * Math.cos(radians) - y * Math.sin(radians),
      y: x * Math.sin(radians) + y * Math.cos(radians),
    };
  };
  // Get animated first character.
  const firstAnimated = animated.get(first.id);
  // Get animated second character.
  const secondAnimated = animated.get(second.id);
  // Compute first character's right wrist position at contact start frame.
  const firstWrist = wristPosition(
    firstAnimated,
    'right',
    plan.contactStartFrame,
  );
  // Compute second character's left wrist position at contact start frame.
  const secondWrist = wristPosition(
    secondAnimated,
    'left',
    plan.contactStartFrame,
  );
  // Palm edge half-width offset.
  const palmEdgeOffset = getPart(first, 'right-hand').width / 2 + 0.8;
  // Expected target location for first character's wrist.
  const firstTarget = {
    x: plan.contactPoint.x - palmEdgeOffset,
    y: plan.contactPoint.y,
  };
  // Expected target location for second character's wrist.
  const secondTarget = {
    x: plan.contactPoint.x + palmEdgeOffset,
    y: plan.contactPoint.y,
  };

  // Both participants receive 38 keyframes.
  assert.deepEqual(
    plan.participants.map((participant) => participant.keyframes.length),
    [38, 38],
  );
  // First character's finger curls into grasp pose (12 deg).
  assert.equal(
    evaluateObjectAtFrame(
      getPart(firstAnimated, 'right-finger-1'),
      plan.contactStartFrame,
    ).rotation,
    12,
  );
  // Check exact alignment of first wrist with target.
  assert.ok(Math.abs(firstWrist.x - firstTarget.x) < 1e-8);
  assert.ok(Math.abs(firstWrist.y - firstTarget.y) < 1e-8);
  // Check exact alignment of second wrist with target.
  assert.ok(Math.abs(secondWrist.x - secondTarget.x) < 1e-8);
  assert.ok(Math.abs(secondWrist.y - secondTarget.y) < 1e-8);
  // Check wrist positions at end of travel displacement.
  const firstInMotion = wristPosition(
    firstAnimated,
    'right',
    plan.contactEndFrame,
  );
  const secondInMotion = wristPosition(
    secondAnimated,
    'left',
    plan.contactEndFrame,
  );
  assert.ok(Math.abs(firstInMotion.x - firstTarget.x - 120) < 1e-8);
  assert.ok(Math.abs(firstInMotion.y - firstTarget.y - 15) < 1e-8);
  assert.ok(Math.abs(secondInMotion.x - secondTarget.x - 120) < 1e-8);
  assert.ok(Math.abs(secondInMotion.y - secondTarget.y - 15) < 1e-8);
  // Verify contact points stay locked together throughout travel duration.
  const midpointFrame = Math.floor(
    (plan.contactStartFrame + plan.contactEndFrame) / 2,
  );
  for (const frame of [
    plan.contactStartFrame,
    midpointFrame,
    plan.contactEndFrame,
  ]) {
    const firstContactWrist = wristPosition(firstAnimated, 'right', frame);
    const secondContactWrist = wristPosition(secondAnimated, 'left', frame);
    assert.ok(
      Math.abs(
        firstContactWrist.x +
          palmEdgeOffset -
          (secondContactWrist.x - palmEdgeOffset),
      ) < 1e-8,
    );
    assert.ok(Math.abs(firstContactWrist.y - secondContactWrist.y) < 1e-8);
  }
  // Settle back to neutral pose (8 deg) after release at frame 90.
  assert.equal(
    evaluateObjectAtFrame(getPart(firstAnimated, 'right-upper-arm'), 90).rotation,
    8,
  );
// End of test.
});

// Unit test: Verify interactions reject characters that are too far apart, improperly aligned, scaled, or short.
test('paired interactions reject unreachable or transformed characters', () => {
  // Base character.
  const first = createCharacter('character-1', 200, 300, 'Character 1');
  // Character placed too far away (distance 800px).
  const distant = createCharacter('character-2', 1000, 300, 'Character 2');
  // Scaled character.
  const scaled = { ...createCharacter('character-3', 300, 300, 'Character 3'), scaleX: 1.2 };
  // Character placed too close.
  const nearby = createCharacter('character-4', 260, 300, 'Character 4');

  // Reject distant characters.
  assert.throws(
    () => createCharacterInteractionPlan(first, distant, 'hand-holding', 0, 30),
    /too far apart/i,
  );
  // Reject characters placed side-by-side for handshake (handshake requires facing each other).
  assert.throws(
    () => createCharacterInteractionPlan(first, nearby, 'handshake', 0, 30),
    /side by side/i,
  );
  // Reject non-uniform scale.
  assert.throws(
    () => createCharacterInteractionPlan(first, scaled, 'handshake', 0, 30),
    /scale 1/i,
  );
  // Reject tiny durations (< 6 frames).
  assert.throws(
    () => createCharacterInteractionPlan(first, distant, 'handshake', 0, 2),
    /duration/i,
  );
// End of test.
});

test('hug interaction wraps each inner arm toward the partner torso with editable contact and release keys', () => {
  const first = createCharacter('hug-left', 400, 300, 'Left');
  const second = createCharacter('hug-right', 520, 300, 'Right');
  const plan = createCharacterInteractionPlan(first, second, 'hug', 30, 60);
  assert.equal(plan.interaction, 'hug');
  assert.deepEqual(plan.contactPoints, [
    { characterId: first.id, x: 476, y: 292 },
    { characterId: second.id, x: 444, y: 292 },
  ]);
  assert.equal(plan.participants.length, 2);
  assert.equal(plan.participants[0].keyframes.find((keyframe) =>
    keyframe.partId === first.id && keyframe.property === 'x' && keyframe.frame === plan.contactStartFrame).value, 424);
  assert.equal(plan.participants[0].keyframes.find((keyframe) =>
    keyframe.partId === first.id && keyframe.property === 'x' && keyframe.frame === plan.endFrame).value, 400);
  for (const participant of plan.participants) {
    const upperArm = participant.keyframes.find((keyframe) =>
      keyframe.partId === participant.contactArmId && keyframe.frame === plan.contactStartFrame);
    const release = participant.keyframes.find((keyframe) =>
      keyframe.partId === participant.contactArmId && keyframe.frame === plan.endFrame);
    assert.ok(upperArm);
    assert.ok(release);
  }
});

// Unit test: Verify idle animation eases smoothly from current pose to neutral without jumping at frame 0.
test('idle eases from the evaluated pose to neutral without a frame-zero jump', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Give arm an existing rotation keyframe at frame 30 with value 24.
  const arm = getPart(character, 'right-upper-arm');
  // Arm keyframes setting up initial pose.
  arm.keyframes = {
    // Rotation keyframes.
    rotation: [
      // Frame 0 rotation 0.
      { frame: 0, value: 0 },
      // Frame 30 rotation 24.
      { frame: 30, value: 24 },
    // End of rotation list.
    ],
  // End of keyframes.
  };
  // Plan idle action starting at frame 30 for 45 frames.
  const plan = createCharacterActionPlan(character, 'idle', 30, 45);
  // Apply idle action.
  const { character: animated } = applyCharacterAction(character, plan);
  // Retrieve animated parts.
  const animatedArm = getPart(animated, 'right-upper-arm');
  const torso = getPart(animated, 'torso');

  // Verify root rotation remains 0.
  assert.equal(animated.rotation, 0);
  // Verify arm smoothly eases from 24 deg at frame 30.
  assert.equal(
    animatedArm.keyframes.rotation.find(({ frame }) => frame === 30).value,
    24,
  );
  // Verify idle sequence ends at frame 75 (30 + 45).
  assert.equal(animatedArm.keyframes.rotation.at(-1).frame, 75);
  // Verify evaluated arm angle at frame 30 is exactly 24 degrees.
  assert.equal(evaluateObjectAtFrame(animatedArm, 30).rotation, 24);
  // Verify evaluated arm angle settles back to neutral 8 degrees at frame 75.
  assert.equal(evaluateObjectAtFrame(animatedArm, 75).rotation, 8);
  // Verify torso returns to vertical resting position y: 0.
  assert.equal(torso.keyframes.y.at(-1).value, 0);
// End of test.
});

// Unit test: Verify generated action keyframes survive serializing to JSON and parsing back into project model.
test('generated action keyframes survive project save and reload', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Plan waving action.
  const plan = createCharacterActionPlan(character, 'wave', 30, 60);
  // Apply waving keyframes.
  const { character: animated } = applyCharacterAction(character, plan);
  // Serialize project to JSON string and parse back with parseProject.
  const project = parseProject(
    JSON.stringify({
      version: 1,
      name: 'Wave test',
      width: 1280,
      height: 720,
      objects: [animated],
    }),
  );

  // Assert parsed character's hand keyframes match the in-memory animated character's hand keyframes.
  assert.deepEqual(
    getPart(project.objects[0], 'right-hand').keyframes.rotation,
    getPart(animated, 'right-hand').keyframes.rotation,
  );
// End of test.
});

// Unit test: Verify a non-looping action scales its keyframe timestamps proportionally to its duration.
test('non-looping action scales its keyframes to its duration and start frame', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Plan non-looping wave starting at frame 45 with duration 30.
  const plan = createCharacterActionPlan(character, 'wave', 45, 30, false);
  // Filter keyframes for upper arm.
  const upperArm = plan.filter(
    (keyframe) => keyframe.partId.endsWith('_right-upper-arm'),
  );

  // Verify frame sequence scaled correctly: start hold at 0, begin motion at 45, peak at 50, end at 75.
  assert.deepEqual(
    upperArm.map(({ frame }) => frame),
    [0, 45, 50, 75],
  );
// End of test.
});

// Unit test: Verify wave begins from whatever pose the character was already in at the configured start frame.
test('wave starts from the already animated pose at its configured start frame', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Get upper arm.
  const arm = getPart(character, 'right-upper-arm');
  // Give arm an existing rotation keyframe at frame 30 with value 38.
  arm.keyframes = {
    rotation: [
      { frame: 0, value: 8 },
      { frame: 30, value: 38 },
    ],
  };
  // Plan wave starting at frame 30.
  const plan = createCharacterActionPlan(character, 'wave', 30, 60);
  // Find initial arm keyframe in the generated plan.
  const firstArmKey = plan.find(
    (keyframe) =>
      keyframe.partId === arm.id &&
      keyframe.property === 'rotation' &&
      keyframe.frame === 30,
  );

  // Verify initial keyframe adopts the existing pose value 38 instead of jumping to a default.
  assert.equal(firstArmKey.value, 38);
// End of test.
});

// Unit test: Verify multi-action sequences calculate adjacent start/end frames and maintain boundary continuity.
test('sequences calculate adjacent start and end frames and preserve boundary poses', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Create sequence of wave (60 frames), walk (60 frames), and idle (30 frames) starting at frame 30.
  const sequence = createCharacterActionSequencePlan(
    character,
    [
      { action: 'wave', durationFrames: 60 },
      { action: 'walk', durationFrames: 60, loop: true },
      { action: 'idle', durationFrames: 30 },
    ],
    30,
  );
  // Get arm and hand parts.
  const upperArm = getPart(sequence.character, 'right-upper-arm');
  const hand = getPart(sequence.character, 'right-hand');

  // Verify chronological frame boundaries: [30-90], [90-150], [150-180].
  assert.deepEqual(
    sequence.steps.map(({ startFrame, endFrame }) => [startFrame, endFrame]),
    [[30, 90], [90, 150], [150, 180]],
  );
  // Verify total sequence end frame is 180.
  assert.equal(sequence.endFrame, 180);
  // Verify 3 steps planned.
  assert.equal(sequence.steps.length, 3);
  // Verify arm settles to neutral (8 deg) at transition boundary frame 90.
  assert.equal(
    upperArm.keyframes.rotation.find(({ frame }) => frame === 90).value,
    8,
  );
  // Verify hand settles to neutral (0 deg) at boundary frame 90.
  assert.equal(
    hand.keyframes.rotation.find(({ frame }) => frame === 90).value,
    0,
  );
  // Verify evaluated upper arm rotation at boundary frame 90 is 8 degrees.
  assert.equal(
    evaluateObjectAtFrame(upperArm, 90).rotation,
    8,
  );
  // Verify evaluated upper arm rotation at boundary frame 150 is 8 degrees.
  assert.equal(
    evaluateObjectAtFrame(upperArm, 150).rotation,
    8,
  );
  // Verify evaluated upper arm rotation at final frame 180 is 8 degrees.
  assert.equal(
    evaluateObjectAtFrame(upperArm, 180).rotation,
    8,
  );
// End of test.
});

// Unit test: Verify that if a sequence fails due to an overlap conflict, the source character remains untouched.
test('sequence failure leaves its source character unchanged on overlap', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Put a conflicting keyframe inside the sequence's proposed frame window.
  const upperArm = getPart(character, 'right-upper-arm');
  upperArm.keyframes = { rotation: [{ frame: 45, value: 42 }] };
  // Clone original character to verify immutability.
  const original = structuredClone(character);

  // Assert creating sequence throws overlap error.
  assert.throws(
    () =>
      createCharacterActionSequencePlan(
        character,
        [
          { action: 'wave', durationFrames: 60 },
          { action: 'walk', durationFrames: 60 },
        ],
        30,
      ),
    /overlaps/i,
  );
  // Assert character remained completely unchanged.
  assert.deepEqual(character, original);
// End of test.
});

// Unit test: Verify sequence validation rejects empty step lists and non-positive durations.
test('sequence validation rejects empty lists and invalid durations', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Empty action list throws error.
  assert.throws(
    () => createCharacterActionSequencePlan(character, [], 0),
    /between 1 and 100/i,
  );
  // Step duration of 0 throws error.
  assert.throws(
    () =>
      createCharacterActionSequencePlan(
        character,
        [{ action: 'wave', durationFrames: 0 }],
        0,
      ),
    /duration/i,
  );
// End of test.
});

// Unit test: Verify actions reject keyframe overlaps by default unless replaceExisting option is true.
test('actions preserve existing keys outside the range and reject overlaps by default', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Add an existing keyframe at frame 50.
  const arm = getPart(character, 'right-upper-arm');
  arm.keyframes = {
    rotation: [
      { frame: 0, value: 8 },
      { frame: 50, value: 99 },
      { frame: 100, value: 10 },
    ],
  };
  // Plan wave spanning frames 30 to 90 (overlapping frame 50).
  const plan = createCharacterActionPlan(character, 'wave', 30, 60);

  // Default execution throws overlap error.
  assert.throws(
    () => applyCharacterAction(character, plan),
    /overlaps 1 existing joint keyframe/i,
  );

  // Passing replaceExisting: true overwrites the overlapping keyframe safely.
  const { character: replaced, replacedKeyframes } = applyCharacterAction(
    character,
    plan,
    { replaceExisting: true },
  );
  const updatedArm = getPart(replaced, 'right-upper-arm');

  // Exactly 1 keyframe was replaced.
  assert.equal(replacedKeyframes, 1);
  // Keyframes list includes new wave keyframes and preserves external keyframe at frame 100.
  assert.deepEqual(
    updatedArm.keyframes.rotation.map(({ frame }) => frame),
    [0, 30, 40, 90, 100],
  );
  // Preserves frame 0 value (8).
  assert.equal(updatedArm.keyframes.rotation[0].value, 8);
  // Preserves outside frame 100 value (10).
  assert.equal(updatedArm.keyframes.rotation.at(-1).value, 10);
// End of test.
});

test('action overlap strategies are explicit and preserve unrelated keyframes', () => {
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  const arm = getPart(character, 'right-upper-arm');
  arm.keyframes = {
    rotation: [
      { frame: 0, value: 8 },
      { frame: 50, value: 99 },
      { frame: 100, value: 10 },
    ],
  };
  const wave = createCharacterActionPlan(character, 'wave', 30, 60);

  assert.throws(
    () => applyCharacterAction(character, wave, { overlapStrategy: 'sequence' }),
    /right-upper-arm\.rotation@50.*later non-overlapping start frame/i,
  );
  assert.throws(
    () => applyCharacterAction(character, wave, { overlapStrategy: 'blend' }),
    /joint-keyframe blending is not supported.*transition_motion/i,
  );
  assert.throws(
    () => applyCharacterAction(character, wave, { overlapStrategy: 'replace' }),
    /requires replaceExisting:true/i,
  );

  const sequenced = applyCharacterAction(
    character,
    createCharacterActionPlan(character, 'wave', 120, 60),
    { overlapStrategy: 'sequence' },
  );
  const sequencedArm = getPart(sequenced.character, 'right-upper-arm');
  assert.equal(sequencedArm.keyframes.rotation.find(({ frame }) => frame === 50).value, 99);
  assert.ok(sequencedArm.keyframes.rotation.some(({ frame }) => frame === 120));
});

// Unit test: Verify validation of character parameter, duration, start frame, action name, and rig parts.
test('action plans validate character, duration, start frame, and rig parts', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');

  // Reject null character.
  assert.throws(
    () => createCharacterActionPlan(null, 'wave', 0, 30),
    /select a character/i,
  );
  // Reject negative start frame.
  assert.throws(
    () => createCharacterActionPlan(character, 'wave', -1, 30),
    /start frame/i,
  );
  // Reject duration 0.
  assert.throws(
    () => createCharacterActionPlan(character, 'wave', 0, 0),
    /duration/i,
  );
  // Running is a supported editable locomotion action.
  assert.ok(createCharacterActionPlan(character, 'run', 0, 30).length > 0);
  // Filter out required body part (right-hand).
  character.parts = character.parts.filter(
    (part) => !part.id.endsWith('_right-hand'),
  );
  // Reject character missing required rig part for wave action.
  assert.throws(
    () => createCharacterActionPlan(character, 'wave', 0, 30),
    /missing required rig part/i,
  );
// End of test.
});
