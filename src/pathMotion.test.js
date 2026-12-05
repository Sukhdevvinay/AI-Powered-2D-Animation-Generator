// Verifies path-following and coordinated walking/riding, including reverse
// travel, wheel and pedal synchronization, transitions, and safe dismounts.

// Import strict assertions from Node.js assertion library.
import assert from 'node:assert/strict';
// Import test runner from Node.js standard library.
import test from 'node:test';
// Import character rig factory function.
import { createCharacter } from './character.js';
// Import scene evaluator helper to get world positions at specific frames.
import { evaluateProjectAtFrame } from './sceneEvaluation.js';
// Import project creation and parsing tools.
import { createProject, parseProject } from './project.js';
// Import tool runner function.
import { executeAnimationTool } from './animationTools.js';
// Import path sample generator.
import { createPathMotionSamples } from './pathMotion.js';

// Helper function to execute an animation tool and verify it succeeded without errors.
function run(project, tool, args) {
  // Execute the requested tool with arguments.
  const result = executeAnimationTool(project, tool, args);
  // Assert execution result status is true.
  assert.equal(result.ok, true, result.error?.message);
  // Return the result record.
  return result;
// End of run helper function.
}

// Helper function to build a standardized test project containing a path curve, tree, bike, and character.
function makeMotionProject(pathId = 'path') {
  // Create base project with a character named 'Walker'.
  let project = createProject(
    [createCharacter('walker', 120, 300, 'Walker')],
    'Curved path motion',
    10,
  );
  // Add curved path template assembly.
  project = run(project, 'create_template', {
    templateId: 'park-path-curve',
    id: pathId,
    x: 640,
    y: 360,
  }).project;
  // Add tree template.
  project = run(project, 'create_template', {
    templateId: 'tree',
    id: 'tree',
    x: 200,
    y: 180,
  }).project;
  // Add bicycle assembly template.
  project = run(project, 'create_template', {
    templateId: 'bicycle',
    id: 'bike',
    x: 240,
    y: 500,
  }).project;
  // Return configured project.
  return project;
// End of makeMotionProject helper.
}

// Helper function to animate an object along the curved path from frame 0 to frame 60.
function follow(project, objectId, options = {}) {
  // Run follow_path tool.
  return run(project, 'follow_path', {
    objectId,
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 60,
    ...options,
  }).project;
// End of follow helper.
}

test('path motion tools require full instantiated component IDs', () => {
  const source = makeMotionProject('parkPath');
  const pathArgs = {
    pathObjectId: 'parkPath',
    pathComponentId: 'parkPath_surface',
    startFrame: 0,
    endFrame: 30,
  };
  const followed = run(source, 'follow_path', {
    objectId: 'tree',
    ...pathArgs,
  });
  const walked = run(source, 'walk_path', {
    characterId: 'walker',
    ...pathArgs,
  });

  assert.equal(followed.result.pathComponentId, 'parkPath_surface');
  assert.equal(walked.result.pathComponentId, 'parkPath_surface');

  for (const [tool, targetArgs] of [
    ['follow_path', { objectId: 'tree' }],
    ['walk_path', { characterId: 'walker' }],
  ]) {
    const invalid = executeAnimationTool(source, tool, {
      ...targetArgs,
      ...pathArgs,
      pathComponentId: 'surface',
    });
    assert.equal(invalid.ok, false);
    assert.match(invalid.error.message, /Assembly "parkPath" has no component "surface"/);
  }
});

// Unit test: Verify different objects (tree prop, character, vehicle) follow the curved path deterministically.
test('tree, character, and bicycle share deterministic curved-path motion', () => {
  // Build test scene.
  let project = makeMotionProject();
  // Animate tree along path.
  project = follow(project, 'tree');
  // Animate character along path.
  project = follow(project, 'walker');
  // Animate bicycle along path.
  project = follow(project, 'bike');

  // Verify all 3 objects received 61 keyframes (frames 0 to 60 inclusive).
  for (const objectId of ['tree', 'walker', 'bike']) {
    const object = project.objects.find((candidate) => candidate.id === objectId);
    assert.equal(object.keyframes.x.length, 61);
    assert.equal(object.keyframes.y.length, 61);
    assert.equal(object.keyframes.rotation.length, 61);
  }

  // Evaluate project world states at start (0), midpoint (30), and end (60).
  const frame0 = evaluateProjectAtFrame(project, 0);
  const frame30 = evaluateProjectAtFrame(project, 30);
  const frame60 = evaluateProjectAtFrame(project, 60);
  // Verify positions change across time intervals for each object.
  for (const objectId of ['tree', 'walker', 'bike']) {
    const start = frame0.find((object) => object.id === objectId);
    const middle = frame30.find((object) => object.id === objectId);
    const end = frame60.find((object) => object.id === objectId);
    assert.notDeepEqual({ x: start.x, y: start.y }, { x: end.x, y: end.y });
    assert.notDeepEqual({ x: start.x, y: start.y }, { x: middle.x, y: middle.y });
    assert.ok(Number.isFinite(start.rotation));
    assert.ok(Number.isFinite(middle.rotation));
    assert.ok(Number.isFinite(end.rotation));
  }

  // Verify evaluation is pure and produces identical results on repeated evaluation.
  assert.deepEqual(evaluateProjectAtFrame(project, 30), evaluateProjectAtFrame(project, 30));
// End of test.
});

// Unit test: Verify path orientation, reverse travel, editing path spline points, and project persistence.
test('path direction, reverse travel, editable geometry, and reload are preserved', () => {
  // Create base motion project.
  const original = makeMotionProject();
  // Follow path forward with orientToPath enabled.
  const forward = run(original, 'follow_path', {
    objectId: 'tree',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 30,
    orientToPath: true,
  }).project;
  // Follow path in reverse (from progress 1.0 to 0.0).
  const reverse = run(original, 'follow_path', {
    objectId: 'bike',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 30,
    startProgress: 1,
    endProgress: 0,
  }).project;
  // Extract initial evaluated objects.
  const forwardStart = evaluateProjectAtFrame(forward, 0).find((item) => item.id === 'tree');
  const reverseStart = evaluateProjectAtFrame(reverse, 0).find((item) => item.id === 'bike');
  // Reverse direction turns objects around (rotation differs by > 90 degrees).
  assert.ok(Math.abs(forwardStart.rotation - reverseStart.rotation) > 90);

  // Edit path component's spline points geometry.
  const edited = run(original, 'set_component_property', {
    assemblyId: 'path',
    componentId: 'path_surface',
    property: 'points',
    value: [-520, 180, -260, -100, 0, 170, 260, -90, 520, 120],
  }).project;
  // Regenerate motion on edited path.
  const editedMotion = run(edited, 'follow_path', {
    objectId: 'tree',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 30,
  }).project;
  // Verify keyframe positions updated to reflect new path shape.
  const before = forward.objects.find((item) => item.id === 'tree').keyframes.x[30].value;
  const after = editedMotion.objects.find((item) => item.id === 'tree').keyframes.x[30].value;
  assert.notEqual(before, after);

  // Verify edited motion survives save and reload round-trip.
  const restored = parseProject(JSON.stringify(editedMotion));
  assert.deepEqual(
    restored.objects.find((item) => item.id === 'tree').keyframes,
    editedMotion.objects.find((item) => item.id === 'tree').keyframes,
  );
  assert.deepEqual(
    evaluateProjectAtFrame(restored, 15),
    evaluateProjectAtFrame(editedMotion, 15),
  );
// End of test.
});

// Unit test: Verify easing curves alter speed of travel along path without changing the physical path curve shape.
test('follow_path applies temporal easing without changing path geometry', () => {
  // Make motion project.
  const source = makeMotionProject();
  // Generate animations with linear, ease-in, ease-out, and ease-in-out curves.
  const linear = follow(source, 'tree', { easing: 'linear' });
  const easeIn = follow(source, 'tree', { easing: 'ease-in' });
  const easeOut = follow(source, 'tree', { easing: 'ease-out' });
  const easeInOut = follow(source, 'tree', { easing: 'ease-in-out' });
  // Helper to extract object position at frame.
  const position = (project, frame) => {
    const object = evaluateProjectAtFrame(project, frame).find((item) => item.id === 'tree');
    return { x: object.x, y: object.y };
  };
  // Start and end positions.
  const start = position(linear, 0);
  const end = position(linear, 60);
  // Distance helper from starting point.
  const distanceFromStart = (point) => Math.hypot(point.x - start.x, point.y - start.y);

  // Ease-in is slower at midpoint than linear.
  assert.ok(distanceFromStart(position(easeIn, 30)) < distanceFromStart(position(linear, 30)));
  // Ease-out is faster at midpoint than linear.
  assert.ok(distanceFromStart(position(easeOut, 30)) > distanceFromStart(position(linear, 30)));
  // Ease-in-out starts slower in first quarter than linear.
  assert.ok(distanceFromStart(position(easeInOut, 15)) < distanceFromStart(position(linear, 15)));
  // All curves start at exact same beginning point.
  assert.deepEqual(position(easeIn, 0), start);
  // All curves end at exact same ending point.
  assert.deepEqual(position(easeIn, 60), end);
  assert.deepEqual(position(easeOut, 60), end);
  assert.deepEqual(position(easeInOut, 60), end);
  assert.deepEqual(position(easeInOut, 30), position(easeInOut, 30));
// End of test.
});

// Unit test: Verify bicycle wheels rotate proportionally to distance traveled, accounting for forward and reverse motion.
test('follow_path synchronizes bicycle wheels from signed travelled distance', () => {
  // Create project.
  const source = makeMotionProject();
  // Path motion options.
  const options = {
    project: source,
    object: source.objects.find((item) => item.id === 'bike'),
    pathAssembly: source.objects.find((item) => item.id === 'path'),
    pathComponent: source.objects
      .find((item) => item.id === 'path')
      .components.find((item) => item.id === 'path_surface'),
    startFrame: 0,
    endFrame: 60,
    startProgress: 0,
    endProgress: 1,
    orientToPath: true,
    rotationOffset: 0,
    stepFrames: 1,
    easing: 'linear',
  };
  // Generate sample points.
  const samples = createPathMotionSamples(options);
  // Animate bike forward with wheel synchronization.
  const forward = follow(source, 'bike', {
    wheelComponentIds: ['bike_rear_wheel', 'bike_front_wheel'],
  });
  // Animate bike backward with wheel synchronization.
  const reverse = follow(source, 'bike', {
    startProgress: 1,
    endProgress: 0,
    wheelComponentIds: ['bike_rear_wheel', 'bike_front_wheel'],
  });
  // Helper to get component.
  const wheel = (project, id) => project.objects
    .find((item) => item.id === 'bike')
    .components.find((item) => item.id === id);
  // Calculate expected total rotation angle: (distance / wheelRadius) * (180 / PI).
  const expectedForward = samples.at(-1).distanceFromStart / 38 * (180 / Math.PI);
  // Verify 61 keyframes on each wheel.
  assert.equal(wheel(forward, 'bike_rear_wheel').keyframes.rotation.length, 61);
  assert.equal(wheel(forward, 'bike_front_wheel').keyframes.rotation.length, 61);
  // Starting rotation is 0.
  assert.equal(wheel(forward, 'bike_rear_wheel').keyframes.rotation[0].value, 0);
  // Ending rotation matches formula.
  assert.equal(wheel(forward, 'bike_front_wheel').keyframes.rotation.at(-1).value, expectedForward);
  // Both wheels rotate by identical angle.
  assert.equal(
    wheel(forward, 'bike_rear_wheel').keyframes.rotation.at(-1).value,
    wheel(forward, 'bike_front_wheel').keyframes.rotation.at(-1).value,
  );
  // Forward motion has positive wheel rotation angle.
  assert.ok(wheel(forward, 'bike_front_wheel').keyframes.rotation[30].value > 0);
  // Reverse motion has negative wheel rotation angle.
  assert.ok(wheel(reverse, 'bike_front_wheel').keyframes.rotation[30].value < 0);

  // Verify wheels save and reload.
  const restored = parseProject(JSON.stringify(forward));
  assert.deepEqual(
    wheel(restored, 'bike_front_wheel').keyframes.rotation,
    wheel(forward, 'bike_front_wheel').keyframes.rotation,
  );
  assert.deepEqual(
    evaluateProjectAtFrame(restored, 30),
    evaluateProjectAtFrame(forward, 30),
  );
// End of test.
});

// Unit test: Verify rider stays attached to bicycle seat while pedals, wheels, and character legs animate in sync.
test('coordinate_rider keeps a cyclist attached while synchronizing pedals and legs', () => {
  // Create project and add rider character.
  let source = makeMotionProject();
  source = run(source, 'add_character', {
    id: 'rider',
    x: 198,
    y: 458,
    name: 'Rider',
  }).project;
  // Coordinate rider with bicycle along path curve.
  const coordinated = run(source, 'coordinate_rider', {
    riderId: 'rider',
    vehicleId: 'bike',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 60,
    wheelComponentIds: ['bike_rear_wheel', 'bike_front_wheel'],
    pedalComponentId: 'bike_pedal_crank',
    easing: 'ease-in-out',
  }).project;
  // Get bike and rider objects.
  const bike = coordinated.objects.find((item) => item.id === 'bike');
  const rider = coordinated.objects.find((item) => item.id === 'rider');
  // Verify rider is attached to bike seat anchor.
  assert.deepEqual(rider.attachment, { parentId: 'bike', anchorId: 'seat' });
  // Verify bike received 61 keyframes.
  assert.equal(bike.keyframes.x.length, 61);
  // Verify wheel, pedal, and leg keyframe arrays.
  assert.equal(bike.components.find((item) => item.id === 'bike_rear_wheel').keyframes.rotation.length, 61);
  assert.equal(bike.components.find((item) => item.id === 'bike_pedal_crank').keyframes.rotation.length, 61);
  assert.equal(rider.parts.find((item) => item.id === 'rider_left-upper-leg').keyframes.rotation.length, 61);
  assert.equal(rider.parts.find((item) => item.id === 'rider_right-upper-leg').keyframes.rotation.length, 61);

  // Evaluate world transforms at frame 30.
  const frame30 = evaluateProjectAtFrame(coordinated, 30);
  const evaluatedBike = frame30.find((item) => item.id === 'bike');
  const evaluatedRider = frame30.find((item) => item.id === 'rider');
  // Calculate expected world position of seat anchor on rotating bicycle.
  const seatAngle = (evaluatedBike.rotation * Math.PI) / 180;
  const expectedSeatOffset = {
    x: -42 * Math.cos(seatAngle) + 42 * Math.sin(seatAngle),
    y: -42 * Math.sin(seatAngle) - 42 * Math.cos(seatAngle),
  };
  // Rider position matches bike seat anchor location.
  assert.ok(Math.abs(evaluatedRider.x - (evaluatedBike.x + expectedSeatOffset.x)) < 1e-6);
  assert.ok(Math.abs(evaluatedRider.y - (evaluatedBike.y + expectedSeatOffset.y)) < 1e-6);
  // Left and right legs are bent at different angles while pedaling.
  assert.notEqual(
    evaluatedRider.parts.find((item) => item.id === 'rider_left-upper-leg').rotation,
    evaluatedRider.parts.find((item) => item.id === 'rider_right-upper-leg').rotation,
  );
  // Pedal crank is actively rotating.
  assert.notEqual(
    evaluatedBike.components.find((item) => item.id === 'bike_pedal_crank').rotation,
    0,
  );

  // Restored project evaluates identically.
  const restored = parseProject(JSON.stringify(coordinated));
  assert.deepEqual(evaluateProjectAtFrame(restored, 30), frame30);

  // Test reverse riding coordination.
  const reversed = run(source, 'coordinate_rider', {
    riderId: 'rider',
    vehicleId: 'bike',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 60,
    startProgress: 1,
    endProgress: 0,
    wheelComponentIds: ['bike_rear_wheel', 'bike_front_wheel'],
    pedalComponentId: 'bike_pedal_crank',
    blendFrames: 0,
  }).project;
  const reversedBike = reversed.objects.find((item) => item.id === 'bike');
  // Reverse motion results in negative wheel and pedal rotations.
  assert.ok(reversedBike.components.find((item) => item.id === 'bike_front_wheel')
    .keyframes.rotation[30].value < 0);
  assert.ok(reversedBike.components.find((item) => item.id === 'bike_pedal_crank')
    .keyframes.rotation[30].value < 0);
// End of test.
});

// Unit test: Verify walk_path synchronizes character walking strides to physical path distance.
test('walk_path synchronizes the existing character rig to travelled distance', () => {
  // Make motion project.
  const source = makeMotionProject();
  // Animate walker walking along path with 140px stride length.
  const walked = run(source, 'walk_path', {
    characterId: 'walker',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 60,
    strideLength: 140,
    blendFrames: 6,
  }).project;
  // Get character and part getter.
  const character = walked.objects.find((item) => item.id === 'walker');
  const part = (name) => character.parts.find((item) => item.id === `walker_${name}`);
  // Verify 61 keyframes on position and limbs.
  assert.equal(character.keyframes.x.length, 61);
  assert.equal(character.keyframes.y.length, 61);
  assert.equal(part('left-upper-leg').keyframes.rotation.length, 61);
  assert.equal(part('right-upper-arm').keyframes.rotation.length, 61);
  // Start and end poses settle to neutral (0).
  assert.equal(part('left-upper-leg').keyframes.rotation[0].value, 0);
  assert.equal(part('left-upper-leg').keyframes.rotation.at(-1).value, 0);
  assert.equal(part('torso').keyframes.y[0].value, 0);
  assert.equal(part('torso').keyframes.y.at(-1).value, 0);

  // Evaluate midpoint pose at frame 30.
  const middle = evaluateProjectAtFrame(walked, 30);
  const middleCharacter = middle.find((item) => item.id === 'walker');
  const middleLeftLeg = middleCharacter.parts.find((item) => item.id === 'walker_left-upper-leg');
  const middleRightLeg = middleCharacter.parts.find((item) => item.id === 'walker_right-upper-leg');
  const middleLeftArm = middleCharacter.parts.find((item) => item.id === 'walker_left-upper-arm');
  const middleRightArm = middleCharacter.parts.find((item) => item.id === 'walker_right-upper-arm');
  // Legs are in stride (rotation non-zero).
  assert.notEqual(middleLeftLeg.rotation, 0);
  // Left and right leg swing in opposite directions.
  assert.equal(Math.sign(middleLeftLeg.rotation), -Math.sign(middleRightLeg.rotation));
  // Left leg and left arm swing oppositely (natural human gait).
  assert.equal(Math.sign(middleLeftLeg.rotation), -Math.sign(middleLeftArm.rotation));
  // Left leg and right arm swing in same direction.
  assert.equal(Math.sign(middleLeftLeg.rotation), Math.sign(middleRightArm.rotation));

  // Restored project evaluates identically.
  const restored = parseProject(JSON.stringify(walked));
  assert.deepEqual(
    evaluateProjectAtFrame(restored, 30),
    evaluateProjectAtFrame(walked, 30),
  );
// End of test.
});

// Unit test: Verify walk cycle frequency scales with speed, reflects easing, and inverts on reverse walking.
test('walk_path phase follows speed, easing, and reverse direction', () => {
  // Source motion project.
  const source = makeMotionProject();
  // Slow walk over 120 frames.
  const slow = run(source, 'walk_path', {
    characterId: 'walker',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 120,
    strideLength: 120,
    blendFrames: 0,
  }).project;
  // Fast walk over 60 frames.
  const fast = run(source, 'walk_path', {
    characterId: 'walker',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 60,
    strideLength: 120,
    blendFrames: 0,
  }).project;
  // Eased walk over 60 frames.
  const eased = run(source, 'walk_path', {
    characterId: 'walker',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 60,
    strideLength: 120,
    blendFrames: 0,
    easing: 'ease-in',
  }).project;
  // Reverse walk along path.
  const reverse = run(source, 'walk_path', {
    characterId: 'walker',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 60,
    startProgress: 1,
    endProgress: 0,
    strideLength: 120,
    blendFrames: 0,
  }).project;
  // Helper to extract left leg rotation angle.
  const legAt = (project, frame) => evaluateProjectAtFrame(project, frame)
    .find((item) => item.id === 'walker')
    .parts.find((item) => item.id === 'walker_left-upper-leg').rotation;

  // Stride phases differ between slow and fast walk at frame 30.
  assert.notEqual(legAt(slow, 30), legAt(fast, 30));
  // Stride phases differ between linear and eased walk at frame 30.
  assert.notEqual(legAt(fast, 30), legAt(eased, 30));
  // Reverse walking inverts limb swing direction.
  assert.equal(Math.sign(legAt(fast, 15)), -Math.sign(legAt(reverse, 15)));
// End of test.
});

// Unit test: Verify path motion tools atomically roll back on errors and reject invalid or attached objects.
test('path motion rejects invalid or attached targets atomically', () => {
  // Create test project.
  let project = makeMotionProject();
  // Snapshot JSON before invalid calls.
  const before = JSON.stringify(project);
  // Invalid frame order (start 20 > end 10).
  const invalid = executeAnimationTool(project, 'follow_path', {
    objectId: 'tree',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 20,
    endFrame: 10,
  });
  // Verify failure and error message.
  assert.equal(invalid.ok, false);
  assert.match(invalid.error.message, /end frame/i);
  // Verify project state was unchanged.
  assert.equal(JSON.stringify(project), before);

  // Missing path component.
  const notPath = executeAnimationTool(project, 'follow_path', {
    objectId: 'tree',
    pathObjectId: 'path',
    pathComponentId: 'missing',
    startFrame: 0,
    endFrame: 10,
  });
  assert.equal(notPath.ok, false);
  assert.match(notPath.error.message, /no component/i);

  // Attach walker to bicycle seat.
  project = run(project, 'attach_object', {
    objectId: 'walker',
    parentId: 'bike',
    anchorId: 'seat',
  }).project;
  // Attached objects cannot independently follow a path (must follow parent).
  const attached = executeAnimationTool(project, 'follow_path', {
    objectId: 'walker',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 10,
  });
  assert.equal(attached.ok, false);
  assert.match(attached.error.message, /attached/i);

  // Test invalid wheel shape (must be circle).
  const beforeWheelFailure = JSON.stringify(project);
  const invalidWheel = executeAnimationTool(project, 'follow_path', {
    objectId: 'bike',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 10,
    wheelComponentIds: ['bike_frame_top'],
  });
  assert.equal(invalidWheel.ok, false);
  assert.match(invalidWheel.error.message, /must be a circle/i);
  assert.equal(JSON.stringify(project), beforeWheelFailure);

  // Test missing pedal component for rider coordination.
  const beforeCoordinationFailure = JSON.stringify(project);
  const invalidCoordination = executeAnimationTool(project, 'coordinate_rider', {
    riderId: 'walker',
    vehicleId: 'bike',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 10,
    wheelComponentIds: ['bike_rear_wheel', 'bike_front_wheel'],
    pedalComponentId: 'bike_missing_pedal',
  });
  assert.equal(invalidCoordination.ok, false);
  assert.match(invalidCoordination.error.message, /pedal component/i);
  assert.equal(JSON.stringify(project), beforeCoordinationFailure);
// End of test.
});

// Unit test: Verify transition_motion blends poses smoothly without jumps even when interrupting mid-motion.
test('motion transitions blend interrupted poses deterministically and preserve root separation', () => {
  // Make motion project and walk path for 90 frames.
  let project = makeMotionProject();
  project = run(project, 'walk_path', {
    characterId: 'walker',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 90,
    easing: 'ease-in-out',
  }).project;
  // Get pose at frame 30 before transition.
  const before = evaluateProjectAtFrame(project, 30).find((object) => object.id === 'walker');
  // Transition to 'riding' pose over 15 frames starting at frame 30, shifting root to (700, 420).
  const transitioned = run(project, 'transition_motion', {
    characterId: 'walker',
    targetState: 'riding',
    startFrame: 30,
    durationFrames: 15,
    easing: 'ease-in-out',
    rootX: 700,
    rootY: 420,
    rootEasing: 'ease-out',
  }).project;
  // Evaluate at start (30) and end (45) of transition.
  const atStart = evaluateProjectAtFrame(transitioned, 30).find((object) => object.id === 'walker');
  const atEnd = evaluateProjectAtFrame(transitioned, 45).find((object) => object.id === 'walker');
  // At start frame 30, position and rotation match previous motion without snapping.
  assert.deepEqual({ x: atStart.x, y: atStart.y, rotation: atStart.rotation }, {
    x: before.x,
    y: before.y,
    rotation: before.rotation,
  });
  // At end frame 45, torso is in riding lean (8 deg) and root is at (700, 420).
  assert.equal(atEnd.parts.find((part) => part.id.endsWith('_torso')).rotation, 8);
  assert.equal(atEnd.x, 700);
  assert.equal(atEnd.y, 420);
  // Restored project matches.
  assert.deepEqual(
    evaluateProjectAtFrame(transitioned, 37),
    evaluateProjectAtFrame(parseProject(JSON.stringify(transitioned)), 37),
  );
  // Interrupt the in-progress transition at frame 37 to transition to 'stop'.
  const interrupted = run(transitioned, 'transition_motion', {
    characterId: 'walker',
    targetState: 'stop',
    startFrame: 37,
    durationFrames: 8,
  }).project;
  // Interruption starts smoothly from intermediate blended pose at frame 37.
  const interruptionPose = evaluateProjectAtFrame(transitioned, 37).find((object) => object.id === 'walker');
  const interruptedStart = evaluateProjectAtFrame(interrupted, 37).find((object) => object.id === 'walker');
  assert.deepEqual(interruptedStart.parts.map((part) => part.rotation), interruptionPose.parts.map((part) => part.rotation));
// End of test.
});

// Unit test: Verify motion transitions preserve rider attachment parent links while converting world coordinates.
test('motion transitions preserve rider attachments while converting world root targets', () => {
  // Make motion project and coordinate rider on bicycle.
  let project = makeMotionProject();
  project = run(project, 'coordinate_rider', {
    riderId: 'walker',
    vehicleId: 'bike',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 60,
    wheelComponentIds: ['bike_rear_wheel', 'bike_front_wheel'],
    pedalComponentId: 'bike_pedal_crank',
  }).project;
  // Snapshot rider attachment.
  const attachmentBefore = project.objects.find((object) => object.id === 'walker').attachment;
  // Transition rider to stop pose.
  const blended = run(project, 'transition_motion', {
    characterId: 'walker',
    targetState: 'stop',
    startFrame: 30,
    durationFrames: 10,
  });
  // Verify rider is still attached to bike seat.
  assert.deepEqual(blended.project.objects.find((object) => object.id === 'walker').attachment, attachmentBefore);
  // Transition rider root position in world space.
  const moved = executeAnimationTool(project, 'transition_motion', {
    characterId: 'walker',
    targetState: 'idle',
    startFrame: 30,
    durationFrames: 10,
    rootX: 900,
  });
  // Verify tool converted world target into parent-local space.
  assert.equal(moved.ok, true, moved.error?.message);
  assert.equal(moved.result.rootTargetSpace, 'world-converted-to-attachment-local');
  assert.deepEqual(moved.project.objects.find((object) => object.id === 'walker').attachment, attachmentBefore);
// End of test.
});

// Unit test: Verify dismount_rider stops rider, unlinks attachment, and preserves global world position.
test('dismount_rider stops before detaching and preserves the rider world transform', () => {
  // Make motion project and coordinate rider.
  let project = makeMotionProject();
  project = run(project, 'coordinate_rider', {
    riderId: 'walker',
    vehicleId: 'bike',
    pathObjectId: 'path',
    pathComponentId: 'path_surface',
    startFrame: 0,
    endFrame: 60,
    wheelComponentIds: ['bike_rear_wheel', 'bike_front_wheel'],
    pedalComponentId: 'bike_pedal_crank',
    easing: 'ease-in-out',
  }).project;
  // Stop rider motion between frames 60 and 70.
  project = run(project, 'transition_motion', {
    characterId: 'walker',
    targetState: 'stop',
    startFrame: 60,
    durationFrames: 10,
  }).project;
  // Evaluate world position before detaching at frame 80.
  const beforeDetach = evaluateProjectAtFrame(project, 80).find((object) => object.id === 'walker');
  // Dismount rider between frame 70 and 100, detaching at frame 80 and stepping to (900, 420).
  const dismounted = run(project, 'dismount_rider', {
    riderId: 'walker',
    vehicleId: 'bike',
    startFrame: 70,
    detachFrame: 80,
    endFrame: 100,
    targetX: 900,
    targetY: 420,
    targetRotation: 0,
    easing: 'ease-in-out',
  });
  // Verify rider attachment is now undefined (dismounted into free world space).
  const rider = dismounted.project.objects.find((object) => object.id === 'walker');
  assert.equal(rider.attachment, undefined);
  // Verify position at detach frame exactly matches position before detaching (no visual pop).
  const atDetach = evaluateProjectAtFrame(dismounted.project, 80).find((object) => object.id === 'walker');
  assert.deepEqual(
    { x: atDetach.x, y: atDetach.y, rotation: atDetach.rotation },
    { x: beforeDetach.x, y: beforeDetach.y, rotation: beforeDetach.rotation },
  );
  // Verify destination reached at frame 100 (900, 420).
  const atEnd = evaluateProjectAtFrame(dismounted.project, 100).find((object) => object.id === 'walker');
  assert.deepEqual({ x: atEnd.x, y: atEnd.y }, { x: 900, y: 420 });
  // Verify vehicle stays parked in place after dismount.
  const vehicleAtDetach = evaluateProjectAtFrame(dismounted.project, 80).find((object) => object.id === 'bike');
  const vehicleAtEnd = evaluateProjectAtFrame(dismounted.project, 100).find((object) => object.id === 'bike');
  assert.deepEqual({ x: vehicleAtEnd.x, y: vehicleAtEnd.y, rotation: vehicleAtEnd.rotation }, {
    x: vehicleAtDetach.x,
    y: vehicleAtDetach.y,
    rotation: vehicleAtDetach.rotation,
  });
  // Reload project and verify frame 100 consistency.
  const reloaded = parseProject(JSON.stringify(dismounted.project));
  assert.deepEqual(evaluateProjectAtFrame(reloaded, 100), evaluateProjectAtFrame(dismounted.project, 100));
  // Verify attempting to dismount from wrong vehicle fails and keeps attachment intact.
  const failed = executeAnimationTool(project, 'dismount_rider', {
    riderId: 'walker',
    vehicleId: 'path',
    startFrame: 20,
    detachFrame: 30,
    endFrame: 40,
    targetX: 900,
    targetY: 420,
  });
  assert.equal(failed.ok, false);
  assert.match(failed.error.message, /attached to vehicle/i);
  assert.equal(project.objects.find((object) => object.id === 'walker').attachment.parentId, 'bike');
// End of test.
});
