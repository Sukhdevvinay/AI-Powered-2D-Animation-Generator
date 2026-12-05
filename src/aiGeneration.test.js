// Checks plan shape, dependency inference, tool execution, cancellation, and
// rollback so failed AI plans cannot change the input project.

// Import strict assertions from Node.js standard assertion library.
import assert from 'node:assert/strict';
// Import test runner from Node.js built-in test module.
import test from 'node:test';
// Import plan executor under test.
import { executeAnimationPlan } from './aiGeneration.js';
// Import character factory.
import { createCharacter } from './character.js';
// Import project creation and parsing utilities.
import { createProject, parseProject } from './project.js';

// Helper function to build a starter test project populated with one character.
function projectWithCharacter(durationSeconds = 10) {
  // Return project containing 'character-1' at position (400, 300).
  return createProject(
    // Objects list.
    [createCharacter('character-1', 400, 300, 'Character 1')],
    // Project title.
    'AI test',
    // Duration in seconds.
    durationSeconds,
  // End of createProject call.
  );
// End of projectWithCharacter helper.
}

// Helper function to package an array of tool operations into a valid AI plan envelope.
function plan(operations, unsupportedCapabilities = []) {
  // Return plan structure with summary, unsupported list, and operations array.
  return {
    // Summary string.
    summary: 'Test animation plan',
    // Unsupported capabilities array.
    unsupportedCapabilities,
    // Operations list.
    operations,
  // End of plan envelope.
  };
// End of plan helper.
}

// Unit test: Verify multi-step plans execute against a separate working copy without mutating original project.
test('multi-step plans execute against one working project copy', async () => {
  // Create empty initial project.
  const original = createProject([], 'AI test');
  // Execute a plan that adds a character and applies an action sequence.
  const result = await executeAnimationPlan(
    original,
    plan([
      {
        tool: 'add_character',
        args: { id: 'character-1', x: 400, y: 300, name: 'Actor' },
      },
      {
        tool: 'apply_character_sequence',
        dependsOn: [0],
        args: {
          characterId: 'character-1',
          startFrame: 0,
          actions: [
            { action: 'wave', durationFrames: 60 },
            { action: 'walk', durationFrames: 60, loop: true },
          ],
        },
      },
    ]),
  );

  // Assert original project still has 0 objects (immutability preserved).
  assert.equal(original.objects.length, 0);
  // Assert resulting working project contains character parts with animated rotation keyframes.
  assert.equal(
    result.project.objects[0].parts.some(
      (part) => part.keyframes?.rotation?.length > 0,
    ),
    true,
  );
  // Assert both operations produced results.
  assert.equal(result.results.length, 2);
  // Assert character ID exists in output project.
  assert.equal(result.project.objects[0].id, 'character-1');
// End of test.
});

test('AI plans execute coordinated character beats through the normal reviewable plan path', async () => {
  const original = createProject([], 'Coordinated AI plan', 10);
  const result = await executeAnimationPlan(
    original,
    plan([
      {
        tool: 'add_character',
        args: { id: 'friend-1', x: 350, y: 300, name: 'Friend 1' },
      },
      {
        tool: 'add_character',
        args: { id: 'friend-2', x: 500, y: 300, name: 'Friend 2' },
      },
      {
        tool: 'coordinate_character_beats',
        args: {
          beats: [
            {
              tool: 'apply_character_action',
              args: {
                characterId: 'friend-1',
                action: 'walk',
                startFrame: 30,
                durationFrames: 60,
                loop: true,
              },
            },
            {
              tool: 'apply_character_expression',
              args: {
                characterId: 'friend-2',
                expression: 'happy',
                startFrame: 45,
                durationFrames: 30,
              },
            },
          ],
        },
      },
    ]),
  );

  assert.equal(original.objects.length, 0);
  assert.equal(result.results[2].tool, 'coordinate_character_beats');
  assert.equal(result.results[2].result.beatCount, 2);
  assert.deepEqual(result.plan.operations[2].dependsOn, [0, 1]);
  assert.deepEqual(result.project.objects.map((character) => character.id), [
    'friend-1',
    'friend-2',
  ]);
});

// Unit test: Verify plans support distance-synchronized walking on a curved path and infer dependency links.
test('AI plans can use validated distance-synchronized walking on a registered path', async () => {
  // Execute animation plan that builds a path, adds a walker, and runs walk_path.
  const result = await executeAnimationPlan(
    createProject([], 'Walking dependency test', 4),
    plan([
      {
        tool: 'create_template',
        args: {
          id: 'walkway',
          templateId: 'park-path-curve',
          x: 640,
          y: 360,
        },
      },
      {
        tool: 'add_character',
        args: { id: 'walker', x: 200, y: 300, name: 'Walker' },
      },
      {
        tool: 'walk_path',
        args: {
          characterId: 'walker',
          pathObjectId: 'walkway',
          pathComponentId: 'walkway_surface',
          startFrame: 0,
          endFrame: 90,
          strideLength: 120,
          easing: 'ease-in-out',
        },
      },
    ]),
  );

  // Assert walk_path automatically inferred dependencies on path (0) and character (1).
  assert.deepEqual(result.plan.operations[2].dependsOn, [0, 1]);
  // Extract walker object from resulting project.
  const walker = result.project.objects.find((object) => object.id === 'walker');
  // Assert walker has 91 position keyframes.
  assert.equal(walker.keyframes.x.length, 91);
  // Assert walker legs have synchronized rotation keyframes.
  assert.ok(walker.parts.find((part) => part.id === 'walker_left-upper-leg').keyframes.rotation.length);
// End of test.
});

// Unit test: Verify sequencing riding, stopping transition, and waving follow-up with inferred dependencies.
test('AI plans can sequence coordinated riding, stopping, and a waving follow-up', async () => {
  // Execute plan that builds scene, coordinates bike rider, stops, and transitions to wave.
  const result = await executeAnimationPlan(
    createProject([], 'Motion tools dependency test', 8),
    plan([
      {
        tool: 'create_template',
        args: { id: 'path', templateId: 'park-path-curve', x: 640, y: 360 },
      },
      {
        tool: 'create_template',
        args: { id: 'bike', templateId: 'bicycle', x: 640, y: 500 },
      },
      {
        tool: 'add_character',
        args: { id: 'rider', x: 598, y: 458, name: 'Rider' },
      },
      {
        tool: 'coordinate_rider',
        args: {
          riderId: 'rider', vehicleId: 'bike', pathObjectId: 'path',
          pathComponentId: 'path_surface', startFrame: 0, endFrame: 150,
          wheelComponentIds: ['bike_rear_wheel', 'bike_front_wheel'],
          pedalComponentId: 'bike_pedal_crank', easing: 'ease-in-out',
        },
      },
      {
        tool: 'transition_motion',
        args: {
          characterId: 'rider', targetState: 'stop', startFrame: 120,
          durationFrames: 30, easing: 'ease-in-out',
        },
      },
      {
        tool: 'transition_motion',
        args: {
          characterId: 'rider', targetState: 'wave', startFrame: 150,
          durationFrames: 15, easing: 'ease-in-out',
        },
      },
    ]),
  );
  // Verify coordinate_rider depends on path, bike, and rider.
  assert.deepEqual(result.plan.operations[3].dependsOn, [0, 1, 2]);
  // Verify stop transition depends on rider.
  assert.deepEqual(result.plan.operations[4].dependsOn, [2]);
  // Verify wave transition depends on rider.
  assert.deepEqual(result.plan.operations[5].dependsOn, [2]);
  // Verify rider is attached to bicycle seat.
  const rider = result.project.objects.find((object) => object.id === 'rider');
  assert.deepEqual(rider.attachment, { parentId: 'bike', anchorId: 'seat' });
  // Verify torso keyframes exist.
  assert.ok(rider.parts.find((part) => part.id === 'rider_torso').keyframes.rotation.length);
// End of test.
});

// Unit test: Verify semantic dependency rules enforce dismounting before independent character actions.
test('AI plans require an explicit dismount before an independent rider action', async () => {
  // Execute plan with riding, stopping, dismounting, and wave action.
  const result = await executeAnimationPlan(
    createProject([], 'Dismount dependency test', 8),
    plan([
      { tool: 'create_template', args: { id: 'path', templateId: 'park-path-curve', x: 640, y: 360 } },
      { tool: 'create_template', args: { id: 'bike', templateId: 'bicycle', x: 640, y: 500 } },
      { tool: 'add_character', args: { id: 'rider', x: 598, y: 458, name: 'Rider' } },
      {
        tool: 'coordinate_rider',
        args: {
          riderId: 'rider', vehicleId: 'bike', pathObjectId: 'path', pathComponentId: 'path_surface',
          startFrame: 0, endFrame: 120, wheelComponentIds: ['bike_rear_wheel', 'bike_front_wheel'],
          pedalComponentId: 'bike_pedal_crank', easing: 'ease-in-out',
        },
      },
      { tool: 'transition_motion', args: { characterId: 'rider', targetState: 'stop', startFrame: 120, durationFrames: 30 } },
      {
        tool: 'dismount_rider',
        args: {
          riderId: 'rider', vehicleId: 'bike', startFrame: 150, detachFrame: 160, endFrame: 180,
          targetX: 900, targetY: 420, targetRotation: 0, easing: 'ease-in-out',
        },
      },
      { tool: 'apply_character_action', args: { characterId: 'rider', action: 'wave', startFrame: 180, durationFrames: 15, loop: false } },
    ]),
  );
  // Verify rider is detached after dismounting.
  const rider = result.project.objects.find((object) => object.id === 'rider');
  assert.equal(rider.attachment, undefined);
  // Verify dismount depends on bike, rider, riding motion, and stop transition.
  assert.deepEqual(result.plan.operations[5].dependsOn, [1, 2, 3, 4]);
  // Verify subsequent wave action depends on rider and dismount completion.
  assert.deepEqual(result.plan.operations[6].dependsOn, [2, 5]);
// End of test.
});

// Unit test: Verify acceptance scene creates a park, road, character attached to a bicycle, and animated keyframes.
test('acceptance scene builds park, road, attached character, and coordinated keyframes', async () => {
  // Create an initial blank project lasting 10 seconds.
  const original = createProject([], '7.3 acceptance', 10);
  // Execute the animation plan on the original project.
  const result = await executeAnimationPlan(
    // Pass the base project.
    original,
    // Provide the animation plan specification.
    {
      // Summary description of the animation plan goal.
      summary:
        // Plain English text explaining what scene is being built.
        'Build an editable park road scene with an attached waving character and coordinated bicycle motion.',
      // List known unsupported capabilities or limitations for transparency.
      unsupportedCapabilities: [
        // Limitation note that character stays in standing rig pose on seat.
        'The character is attached to the bicycle seat but remains in the rig’s standing pose.',
        // Limitation note that wheels spin via explicit keyframes rather than physics simulation.
        'Wheel spin is keyframed with bicycle travel, not physically coupled to distance.',
      // Close unsupportedCapabilities array.
      ],
      // List of discrete animation operations to execute in order.
      operations: [
        // Operation 0: Set scene total duration.
        {
          // Tool name to set duration.
          tool: 'set_scene_duration',
          // Arguments for duration in seconds.
          args: { durationSeconds: 8 },
        // Close operation 0.
        },
        // Operation 1: Add grass rectangle background object.
        {
          // Tool name to add generic object.
          tool: 'add_object',
          // Object properties definition.
          args: {
            // Identifier for the grass object.
            id: 'acceptance-grass',
            // Type of shape is rectangle.
            type: 'rectangle',
            // Horizontal position starting at left edge.
            x: 0,
            // Vertical position near bottom half of scene.
            y: 460,
            // Full width of canvas.
            width: 1280,
            // Height of grass patch.
            height: 260,
            // Green color hex code.
            fill: '#83c977',
          // Close args object.
          },
        // Close operation 1.
        },
        // Operation 2: Add road rectangle object.
        {
          // Tool name to add generic object.
          tool: 'add_object',
          // Object properties definition.
          args: {
            // Identifier for the road object.
            id: 'acceptance-road',
            // Type of shape is rectangle.
            type: 'rectangle',
            // Horizontal position starting at left edge.
            x: 0,
            // Vertical position on top of grass area.
            y: 560,
            // Full width of canvas.
            width: 1280,
            // Height of the roadway.
            height: 100,
            // Dark gray asphalt color hex code.
            fill: '#555b66',
          // Close args object.
          },
        // Close operation 2.
        },
        // Operation 3: Instantiate a tree template on the left side.
        {
          // Tool name to create template instance.
          tool: 'create_template',
          // Arguments for template creation.
          args: {
            // Identifier for left tree.
            id: 'acceptance-tree-left',
            // Template identifier for tree object.
            templateId: 'tree',
            // Horizontal position of tree on left.
            x: 130,
            // Vertical position of tree.
            y: 430,
          // Close args object.
          },
        // Close operation 3.
        },
        // Operation 4: Instantiate a tree template on the right side.
        {
          // Tool name to create template instance.
          tool: 'create_template',
          // Arguments for template creation.
          args: {
            // Identifier for right tree.
            id: 'acceptance-tree-right',
            // Template identifier for tree object.
            templateId: 'tree',
            // Horizontal position of tree on right.
            x: 1120,
            // Vertical position of tree.
            y: 420,
          // Close args object.
          },
        // Close operation 4.
        },
        // Operation 5: Instantiate a bicycle template.
        {
          // Tool name to create template instance.
          tool: 'create_template',
          // Arguments for bicycle template creation.
          args: {
            // Identifier for bicycle.
            id: 'acceptance-bike',
            // Template identifier for bicycle vehicle.
            templateId: 'bicycle',
            // Starting horizontal position.
            x: 350,
            // Starting vertical position on road.
            y: 500,
          // Close args object.
          },
        // Close operation 5.
        },
        // Operation 6: Add a humanoid cartoon character.
        {
          // Tool name to add character rig.
          tool: 'add_character',
          // Arguments for character creation.
          args: {
            // Identifier for character.
            id: 'acceptance-character',
            // Initial horizontal position matching bike seat.
            x: 308,
            // Initial vertical position matching bike seat.
            y: 458,
            // User-friendly display name.
            name: 'Cartoon character',
          // Close args object.
          },
        // Close operation 6.
        },
        // Operation 7: Attach character to the bicycle seat.
        {
          // Tool name to attach one object to another.
          tool: 'attach_object',
          // Explicit operation dependencies (requires bicycle and character created first).
          dependsOn: [5, 6],
          // Arguments for attachment link.
          args: {
            // Child object ID being attached.
            objectId: 'acceptance-character',
            // Parent vehicle object ID.
            parentId: 'acceptance-bike',
            // Anchor point ID on parent vehicle.
            anchorId: 'seat',
          // Close args object.
          },
        // Close operation 7.
        },
        // Operation 8: Set starting horizontal position keyframe for bicycle at frame 0.
        {
          // Tool name to set an object keyframe.
          tool: 'set_keyframe',
          // Depends on bicycle creation operation.
          dependsOn: [5],
          // Keyframe property values.
          args: {
            // Target bicycle object ID.
            objectId: 'acceptance-bike',
            // Animated property is horizontal coordinate x.
            property: 'x',
            // Timeline frame number.
            frame: 0,
            // Start x position value.
            value: 350,
          // Close args object.
          },
        // Close operation 8.
        },
        // Operation 9: Set ending horizontal position keyframe for bicycle at frame 240.
        {
          // Tool name to set an object keyframe.
          tool: 'set_keyframe',
          // Depends on bicycle creation operation.
          dependsOn: [5],
          // Keyframe property values.
          args: {
            // Target bicycle object ID.
            objectId: 'acceptance-bike',
            // Animated property is horizontal coordinate x.
            property: 'x',
            // Timeline frame number (8 seconds at 30 fps).
            frame: 240,
            // End x position value showing rightward travel.
            value: 930,
          // Close args object.
          },
        // Close operation 9.
        },
        // Generate wheel rotation keyframes for both wheels.
        ...['rear_wheel', 'front_wheel'].flatMap((wheel) => [
          // Starting rotation keyframe at frame 0.
          {
            // Tool name to set component keyframe.
            tool: 'set_keyframe',
            // Depends on bicycle creation operation.
            dependsOn: [5],
            // Keyframe arguments.
            args: {
              // Target parent vehicle ID.
              objectId: 'acceptance-bike',
              // Dynamic component ID for the specific wheel.
              componentId: `acceptance-bike_${wheel}`,
              // Animated property is rotation in degrees.
              property: 'rotation',
              // Frame number 0.
              frame: 0,
              // Starting angle 0 degrees.
              value: 0,
            // Close args object.
            },
          // Close start keyframe operation.
          },
          // Ending rotation keyframe at frame 240.
          {
            // Tool name to set component keyframe.
            tool: 'set_keyframe',
            // Depends on bicycle creation operation.
            dependsOn: [5],
            // Keyframe arguments.
            args: {
              // Target parent vehicle ID.
              objectId: 'acceptance-bike',
              // Dynamic component ID for the specific wheel.
              componentId: `acceptance-bike_${wheel}`,
              // Animated property is rotation in degrees.
              property: 'rotation',
              // Frame number 240.
              frame: 240,
              // End angle 720 degrees (2 full rotations).
              value: 720,
            // Close args object.
            },
          // Close end keyframe operation.
          },
        // Close flatMap callback array.
        ]),
        // Operation: Animate character waving while riding.
        {
          // Tool name to apply character skeletal action.
          tool: 'apply_character_action',
          // Depends on character creation and attachment.
          dependsOn: [6, 7],
          // Character action parameters.
          args: {
            // Character identifier.
            characterId: 'acceptance-character',
            // Preset action name.
            action: 'wave',
            // Start at beginning of timeline.
            startFrame: 0,
            // Continue waving for 240 frames.
            durationFrames: 240,
          // Close args object.
          },
        // Close character action operation.
        },
        // Operation: Validate scene object relationships and attachment tree.
        {
          // Tool name to validate relationships.
          tool: 'validate_relationships',
          // Empty arguments object.
          args: {},
        // Close relationship validation operation.
        },
        // Operation: Validate entire project schema and animation timeline.
        {
          // Tool name to validate project integrity.
          tool: 'validate_project',
          // Empty arguments object.
          args: {},
        // Close project validation operation.
        },
      // Close operations array.
      ],
    // Close plan specification object.
    },
  // Close executeAnimationPlan call.
  );
  // Sample scene animation preview at key frames to verify interpolated positions.
  const samples = await executeAnimationPlan(
    // Pass the resulting project.
    result.project,
    // Provide preview operation plan.
    {
      // Summary of preview operation.
      summary: 'Sample final scene during coordinated movement.',
      // Empty unsupported capabilities list.
      unsupportedCapabilities: [],
      // Preview operations list.
      operations: [
        // Preview sampling operation.
        {
          // Tool name for sampling animation frames.
          tool: 'preview_animation',
          // Arguments: sample every 120 frames from 0 to 240.
          args: { startFrame: 0, endFrame: 240, stepFrames: 120 },
        // Close preview operation.
        },
      // Close operations array.
      ],
    // Close preview plan object.
    },
  // Close executeAnimationPlan preview call.
  );
  // Find character object state at start frame 0.
  const startFrameBoy = samples.results[0].result.samples[0].objects.find(
    // Match character ID.
    (object) => object.id === 'acceptance-character',
  // Close find callback.
  );
  // Find character object state at middle frame 120.
  const middleFrameBoy = samples.results[0].result.samples[1].objects.find(
    // Match character ID.
    (object) => object.id === 'acceptance-character',
  // Close find callback.
  );
  // Find bicycle vehicle state at end frame 240.
  const endFrameBike = samples.results[0].result.samples[2].objects.find(
    // Match bicycle ID.
    (object) => object.id === 'acceptance-bike',
  // Close find callback.
  );
  // Find bicycle rear wheel component in end frame sample.
  const endRearWheel = endFrameBike.components.find(
    // Match rear wheel component ID.
    (component) => component.id === 'acceptance-bike_rear_wheel',
  // Close find callback.
  );

  // Assert duration is updated to 8 seconds.
  assert.equal(result.project.durationSeconds, 8);
  // Assert project has 6 objects created (grass, road, 2 trees, bike, character).
  assert.equal(result.project.objects.length, 6);
  // Assert character starts at horizontal position 308.
  assert.equal(startFrameBoy.x, 308);
  // Assert character moves with bike to horizontal position 598 at frame 120.
  assert.equal(middleFrameBoy.x, 598);
  // Assert rear wheel has rotated 720 degrees at end frame.
  assert.equal(endRearWheel.rotation, 720);
  // Assert unsupported capabilities count is 2.
  assert.equal(result.unsupportedCapabilities.length, 2);
  // Assert character is properly attached to bicycle parent ID.
  assert.equal(result.project.objects[5].attachment.parentId, 'acceptance-bike');
  // Serialize and parse project to verify JSON persistence round-trip.
  const restored = parseProject(JSON.stringify(result.project));
  // Assert restored objects equal result project objects.
  assert.deepEqual(restored.objects, result.project.objects);
  // Assert character has keyframes on at least one body part for waving.
  assert.ok(
    // Check if any part has rotation keyframes.
    restored.objects[5].parts.some(
      // Verify rotation keyframes array is non-empty.
      (part) => part.keyframes?.rotation?.length,
    // Close some callback.
    ),
  // Close assert.ok.
  );
// End of test.
});

// Unit test: Verify that executing a plan infers and adds dependency edges between operations when an earlier operation created a resource.
test('plan execution adds dependency edges for resources created earlier', async () => {
  // Create an initial project object for dependency validation.
  const original = createProject([], 'Dependency validation');
  // Deep clone the original project to verify it is not mutated directly.
  const before = structuredClone(original);
  // Execute an animation plan that adds a character and then animates it.
  const result = await executeAnimationPlan(
    // Pass the base project.
    original,
    // Define the plan operations.
    plan([
      // First operation: Create a new character actor.
      {
        // Tool name to add a character.
        tool: 'add_character',
        // Character arguments.
        args: { id: 'new-character', x: 100, y: 100, name: 'Actor' },
      // Close character creation operation.
      },
      // Second operation: Apply wave action to the character.
      {
        // Tool name to apply character action.
        tool: 'apply_character_action',
        // Action arguments.
        args: {
          // Character ID to animate.
          characterId: 'new-character',
          // Action name.
          action: 'wave',
          // Start frame.
          startFrame: 0,
          // Duration in frames.
          durationFrames: 30,
        // Close args.
        },
      // Close action operation.
      },
    // Close operations array.
    ]),
  // Close executeAnimationPlan call.
  );
  // Verify that the second operation automatically has a dependency edge pointing to the first operation (index 0).
  assert.deepEqual(result.plan.operations[1].dependsOn, [0]);
  // Verify that the new character exists in the resulting project.
  assert.equal(result.project.objects[0].id, 'new-character');
  // Verify that the input original project was never mutated.
  assert.deepEqual(original, before);
// End of test.
});

// Unit test: Verify that pose operations automatically receive inferred dependencies on the character creation step.
test('pose operations receive inferred character-creation dependencies', async () => {
  // Create an initial project.
  const original = createProject([], 'Pose dependency');
  // Execute an animation plan with character creation followed by pose assignment.
  const result = await executeAnimationPlan(
    // Pass the base project.
    original,
    // Define the plan.
    plan([
      // Operation 0: Create the character.
      {
        // Tool name to add character.
        tool: 'add_character',
        // Character arguments.
        args: { id: 'pose-actor', x: 200, y: 300, name: 'Actor' },
      // Close add_character operation.
      },
      // Operation 1: Apply sitting pose.
      {
        // Tool name to apply pose.
        tool: 'apply_character_pose',
        // Pose arguments.
        args: {
          // Character ID.
          characterId: 'pose-actor',
          // Target pose name.
          pose: 'sitting',
          // Start frame.
          startFrame: 0,
          // Transition duration.
          durationFrames: 30,
        // Close args.
        },
      // Close apply_character_pose operation.
      },
    // Close operations array.
    ]),
  // Close executeAnimationPlan call.
  );
  // Verify operation 1 depends on operation 0.
  assert.deepEqual(result.plan.operations[1].dependsOn, [0]);
  // Verify rotation keyframes were created for the character's parts.
  assert.ok(
    // Check if any part contains rotation keyframes.
    result.project.objects[0].parts.some(
      // Check length of rotation keyframes.
      (part) => part.keyframes?.rotation?.length,
    // Close some callback.
    ),
  // Close assert.ok.
  );
// End of test.
});

test('AI plans can apply synchronized facial emotion tools to a newly created character', async () => {
  const original = createProject([], 'Facial emotion plan');
  const result = await executeAnimationPlan(original, plan([
    {
      tool: 'add_character',
      args: { id: 'emotion-actor', x: 400, y: 300, name: 'Actor' },
    },
    {
      tool: 'apply_character_expression',
      args: {
        characterId: 'emotion-actor',
        expression: 'scared',
        startFrame: 15,
        durationFrames: 30,
        easing: 'ease-out',
        syncBodyPose: true,
      },
    },
  ]));
  assert.deepEqual(result.plan.operations[1].dependsOn, [0]);
  const actor = result.project.objects[0];
  assert.ok(actor.parts.find((part) => part.id.endsWith('_left-eye')).keyframes.scaleY.length > 0);
  assert.ok(actor.parts.find((part) => part.id.endsWith('_mouth')).keyframes.scaleY.length > 0);
  assert.ok(actor.parts.find((part) => part.id.endsWith('_torso')).keyframes.rotation.length > 0);
  assert.deepEqual(original.objects, []);
});

test('AI plans can compose emotional transitions, a wave, and a hug into one acting sequence', async () => {
  const original = createProject([], 'Emotion acting plan');
  const result = await executeAnimationPlan(original, plan([
    {
      tool: 'add_character',
      args: { id: 'acting-actor', x: 400, y: 300, name: 'Actor' },
    },
    {
      tool: 'add_character',
      args: { id: 'acting-friend', x: 520, y: 300, name: 'Friend' },
    },
    {
      tool: 'apply_character_emotion_sequence',
      args: {
        characterId: 'acting-actor',
        startFrame: 0,
        emotions: [
          { expression: 'surprised', durationFrames: 30, easing: 'ease-out' },
          { expression: 'happy', durationFrames: 30, holdFrames: 15, easing: 'ease-in-out' },
        ],
      },
    },
    {
      tool: 'apply_character_action',
      args: {
        characterId: 'acting-actor',
        action: 'wave',
        startFrame: 75,
        durationFrames: 45,
      },
    },
    {
      tool: 'transition_motion',
      args: {
        characterId: 'acting-actor',
        targetState: 'idle',
        startFrame: 120,
        durationFrames: 15,
        easing: 'ease-in-out',
      },
    },
    {
      tool: 'apply_character_interaction',
      args: {
        firstCharacterId: 'acting-actor',
        secondCharacterId: 'acting-friend',
        interaction: 'hug',
        startFrame: 135,
        durationFrames: 60,
        firstArmDepth: 'front',
        secondArmDepth: 'front',
      },
    },
  ]));
  assert.deepEqual(result.plan.operations[2].dependsOn, [0]);
  assert.deepEqual(result.plan.operations[3].dependsOn, [0]);
  assert.deepEqual(result.results[2].result.steps.map(({ expression }) => expression), ['surprised', 'happy']);
  assert.equal(result.results[5].result.interaction, 'hug');
  assert.deepEqual(result.unsupportedCapabilities, []);
  assert.ok(result.project.objects[0].keyframes.x.length > 0);
  assert.ok(result.project.objects[1].keyframes.x.length > 0);
  assert.ok(result.project.objects[0].parts.find((part) => part.id.endsWith('_mouth-smile')).keyframes.opacity.length > 0);
  assert.ok(result.project.objects[0].parts.find((part) => part.id.endsWith('_left-upper-arm')).keyframes.rotation.length > 0);
  assert.ok(result.project.objects[1].parts.find((part) => part.id.endsWith('_left-upper-arm')).keyframes.rotation.length > 0);
});

// Unit test: Verify that plans throw an error when referencing non-existent resources.
test('plans still reject references to resources that do not exist', async () => {
  // Create an initial blank project.
  const original = createProject([], 'Invalid reference');
  // Assert that execution rejects with an error indicating the missing object.
  await assert.rejects(
    // Attempt to execute plan modifying a non-existent object ID.
    executeAnimationPlan(
      // Pass the original project.
      original,
      // Define plan with an invalid object reference.
      plan([
        // Operation attempting to set property on missing object.
        {
          // Tool name to set property.
          tool: 'set_object_property',
          // Arguments pointing to non-existent ID.
          args: { objectId: 'missing-object', property: 'fill', value: '#ff0000' },
        // Close operation.
        },
      // Close operations array.
      ]),
    // Close executeAnimationPlan call.
    ),
    // Expected regular expression matching error message.
    /No scene object exists with ID "missing-object"/i,
  // Close assert.rejects.
  );
// End of test.
});

// Unit test: Verify that unsupported capability disclosures provided by AI are returned verbatim and not faked.
test('unsupported capability disclosures are returned without being faked', async () => {
  // Create an initial project.
  const original = createProject([], 'AI test');
  // Execute an animation plan with explicit unsupported capabilities listed.
  const result = await executeAnimationPlan(
    // Pass the base project.
    original,
    // Define plan with operations and unsupported capabilities disclosures.
    plan(
      // Array of operations.
      [
        // Add single character operation.
        {
          // Tool name.
          tool: 'add_character',
          // Arguments for character.
          args: { id: 'character-1', x: 400, y: 300, name: 'Actor' },
        // Close operation.
        },
      // Close operations array.
      ],
      // Array of unsupported capability strings.
      [
        'Bicycle creation and character attachment are not supported.',
        'Camera panning is not supported by this editor.',
      ],
    // Close plan helper call.
    ),
  // Close executeAnimationPlan call.
  );

  // Assert that one character object was created.
  assert.equal(result.project.objects.length, 1);
  // Assert that the returned unsupported capability matches the bicycle disclosure text.
  assert.match(result.unsupportedCapabilities[0], /bicycle/i);
  assert.match(result.unsupportedCapabilities[1], /camera/i);
  assert.equal(result.plan.operations.some(({ tool }) => /camera/i.test(tool)), false);
// End of test.
});

// Unit test: Verify that invalid tools and out-of-range arguments fail validation before committing any changes to the project.
test('invalid tools and arguments fail before any project can be committed', async () => {
  // Create project containing a pre-existing character.
  const original = projectWithCharacter();
  // Deep clone to verify immutability on validation failure.
  const before = structuredClone(original);
  // Assert rejection when property value is out of bounds (opacity > 1).
  await assert.rejects(
    // Attempt execution with invalid opacity.
    executeAnimationPlan(
      // Pass base project.
      original,
      // Define plan with invalid second operation.
      plan([
        // Valid first transform operation.
        {
          // Tool name.
          tool: 'set_character_transform',
          // Valid transform args.
          args: {
            // Target character.
            characterId: 'character-1',
            // Valid horizontal coordinate.
            properties: { x: 500 },
          // Close args.
          },
        // Close first operation.
        },
        // Invalid second transform operation.
        {
          // Tool name.
          tool: 'set_character_transform',
          // Invalid args with opacity exceeding 1.
          args: {
            // Target character.
            characterId: 'character-1',
            // Invalid opacity value 4.
            properties: { opacity: 4 },
          // Close args.
          },
        // Close second operation.
        },
      // Close operations array.
      ]),
    // Close executeAnimationPlan call.
    ),
    // Expected error message regex.
    /Operation 2 .* opacity/i,
  // Close assert.rejects.
  );
  // Assert rejection when plan uses an unsupported tool name.
  await assert.rejects(
    // Attempt execution with illegal tool.
    executeAnimationPlan(
      // Pass base project.
      original,
      // Define plan with run_javascript tool.
      plan([{ tool: 'run_javascript', args: { code: 'bad' } }]),
    // Close executeAnimationPlan call.
    ),
    // Expected error message regex.
    /unsupported tool/i,
  // Close assert.rejects.
  );
  // Verify original project state remains untouched after failed operations.
  assert.deepEqual(original, before);
// End of test.
});

// Unit test: Verify that any operation causing animation overflow past scene duration rolls back all previous operations.
test('scene overflow rolls back the whole animation plan', async () => {
  // Create a 2-second project with a character (60 frames total).
  const original = projectWithCharacter(2);
  // Deep clone project before running plan.
  const before = structuredClone(original);
  // Assert rejection when action duration exceeds scene limit.
  await assert.rejects(
    // Execute plan with action spanning 61 frames.
    executeAnimationPlan(
      // Pass base project.
      original,
      // Define plan.
      plan([
        // First operation: Valid transform.
        {
          // Tool name.
          tool: 'set_character_transform',
          // Arguments.
          args: { characterId: 'character-1', properties: { x: 800 } },
        // Close operation.
        },
        // Second operation: Action exceeding 60-frame scene length.
        {
          // Tool name.
          tool: 'apply_character_action',
          // Arguments with 61 frames duration.
          args: {
            // Character ID.
            characterId: 'character-1',
            // Action name.
            action: 'wave',
            // Start frame 0.
            startFrame: 0,
            // 61 frames overflows 2-second project (60 frames).
            durationFrames: 61,
          // Close args.
          },
        // Close operation.
        },
      // Close operations array.
      ]),
    // Close executeAnimationPlan call.
    ),
    // Expected error message regex.
    /Operation 2 .* duration/i,
  // Close assert.rejects.
  );
  // Verify that all changes were rolled back and project matches original.
  assert.deepEqual(original, before);
// End of test.
});

// Unit test: Verify that failure in an attachment operation rolls back all earlier objects created in the same plan.
test('failed attachment plans roll back all created scene objects', async () => {
  // Create initial project for attachment rollback test.
  const original = createProject([], 'Attachment rollback');
  // Clone initial project.
  const before = structuredClone(original);
  // Assert rejection when attempting to attach to a non-existent anchor.
  await assert.rejects(
    // Execute plan that fails at third step.
    executeAnimationPlan(
      // Pass base project.
      original,
      // Define operations.
      plan([
        // Step 1: Create bicycle template.
        {
          // Tool name.
          tool: 'create_template',
          // Arguments.
          args: {
            // Bike ID.
            id: 'bike-1',
            // Template identifier.
            templateId: 'bicycle',
            // Position x.
            x: 400,
            // Position y.
            y: 300,
          // Close args.
          },
        // Close step 1.
        },
        // Step 2: Add character.
        {
          // Tool name.
          tool: 'add_character',
          // Arguments.
          args: { id: 'boy-1', x: 430, y: 270, name: 'Boy' },
        // Close step 2.
        },
        // Step 3: Attach character to invalid anchor.
        {
          // Tool name.
          tool: 'attach_object',
          // Explicit dependencies on steps 0 and 1.
          dependsOn: [0, 1],
          // Arguments.
          args: {
            // Child character ID.
            objectId: 'boy-1',
            // Parent bike ID.
            parentId: 'bike-1',
            // Non-existent anchor ID triggering failure.
            anchorId: 'missing-anchor',
          // Close args.
          },
        // Close step 3.
        },
      // Close operations array.
      ]),
    // Close executeAnimationPlan call.
    ),
    // Expected error regex.
    /Operation 3 .* no anchor/i,
  // Close assert.rejects.
  );
  // Verify rollback left project completely unchanged.
  assert.deepEqual(original, before);
// End of test.
});

// Unit test: Verify that cancelling an in-flight plan aborts execution between steps and leaves original project untouched.
test('cancelled plans stop between operations and keep input untouched', async () => {
  // Create project with character.
  const original = projectWithCharacter();
  // Clone project for state verification.
  const before = structuredClone(original);
  // Create AbortController to signal cancellation.
  const controller = new AbortController();
  // Assert rejection due to cancellation signal.
  await assert.rejects(
    // Execute plan with abort signal and yield callback.
    executeAnimationPlan(
      // Pass base project.
      original,
      // Define plan operations.
      plan([
        // First transform operation.
        {
          // Tool name.
          tool: 'set_character_transform',
          // Arguments.
          args: { characterId: 'character-1', properties: { x: 500 } },
        // Close first operation.
        },
        // Second transform operation.
        {
          // Tool name.
          tool: 'set_character_transform',
          // Arguments.
          args: { characterId: 'character-1', properties: { y: 500 } },
        // Close second operation.
        },
      // Close operations array.
      ]),
      // Execution options.
      {
        // Pass abort controller signal.
        signal: controller.signal,
        // Callback invoked between operations that immediately aborts.
        yieldControl: async () => controller.abort(),
      // Close options.
      },
    // Close executeAnimationPlan call.
    ),
    // Expected cancellation error regex.
    /cancelled/i,
  // Close assert.rejects.
  );
  // Verify input project remains untouched after cancellation.
  assert.deepEqual(original, before);
// End of test.
});

// Unit test: Verify that malformed plan envelopes with unrecognized fields are rejected.
test('malformed plan envelopes are rejected', async () => {
  // Assert rejection when plan contains illegal properties.
  await assert.rejects(
    // Attempt execution with extra field.
    executeAnimationPlan(
      // Create blank base project.
      createProject([], 'AI test'),
      // Provide invalid envelope with unrecognized 'arbitraryCode' key.
      {
        // Valid summary field.
        summary: 'Bad plan',
        // Valid unsupported capabilities list.
        unsupportedCapabilities: [],
        // Valid operations list.
        operations: [],
        // Unrecognized extra field.
        arbitraryCode: 'no',
      // Close plan object.
      },
    // Close executeAnimationPlan call.
    ),
    // Expected error regex for unsupported fields.
    /unsupported fields/i,
  // Close assert.rejects.
  );
// End of test.
});
