// Exercises tool schemas and project operations across objects, assets,
// assemblies, character motion, attachments, and invalid-operation rollback.

// Import the assert module so we can check that expected values match actual values in tests
import assert from 'node:assert/strict';

// Import the test function which lets us define and run individual test cases
import test from 'node:test';

// Import helper functions to create a new project and to load (parse) a saved project
import { createProject, parseProject } from './project.js';

// Import the helper function that creates a new character object for use in tests
import { createCharacter } from './character.js';

// Import the main function that runs animation tools on a project
import { executeAnimationTool } from './animationTools.js';

// Import the function that returns all registered object templates (like tree, bench, etc.)
import { getObjectTemplateRegistry } from './objectTemplates.js';

// Helper function that creates a simple project with one character already added, for use in tests
function projectWithCharacter() {
  // Create and return a new project containing one character placed at center, lasting 10 seconds
  return createProject(
    [createCharacter('character-1', 400, 300, 'Character 1')],
    'Tool test',
    10,
  );
}

// Helper function that runs a tool on a project and checks that it succeeded, then returns the result
function run(project, tool, args) {
  // Execute the named tool with the given arguments on the given project
  const result = executeAnimationTool(project, tool, args);
  // Check that the result says it was successful; if not, show the error message
  assert.equal(result.ok, true, result.error?.message);
  // Return the full result so the caller can inspect it
  return result;
}

// Test: adding a character and moving it should work without changing the original project
test('tool APIs add characters and apply transforms immutably', () => {
  // Create an empty project with no objects
  const original = createProject([], 'Tools');
  // Run the add_character tool to add a character with specific position and name
  const added = run(original, 'add_character', {
    // Unique ID for this character
    id: 'character-1',
    // Horizontal position on screen
    x: 500,
    // Vertical position on screen
    y: 300,
    // Display name of the character
    name: 'Actor',
  });

  // Run the set_character_transform tool to move and rotate the character
  const moved = run(added.project, 'set_character_transform', {
    // Which character to transform
    characterId: 'character-1',
    // New position, rotation, and horizontal scale to apply
    properties: { x: 700, rotation: 15, scaleX: 1.2 },
  });

  // Check that the original project still has no objects (it was not changed)
  assert.equal(original.objects.length, 0);
  // Check that the added character has more than 17 body parts
  assert.ok(added.result.partCount > 17);
  // Check that the character was placed at x=500 after adding
  assert.equal(added.project.objects[0].x, 500);
  // Check that the character moved to x=700 after the transform
  assert.equal(moved.project.objects[0].x, 700);
  // Check that the rotation was set to 15 degrees
  assert.equal(moved.project.objects[0].rotation, 15);
  // Check that the horizontal scale was set to 1.2
  assert.equal(moved.project.objects[0].scaleX, 1.2);
});

// Test: placing an image asset into the scene and changing its size and origin point
test('image tool places an imported asset as an editable scene object', () => {
  // Define a fake image asset (an SVG file) to import into the project
  const asset = {
    // Unique ID for this asset
    id: 'art-1',
    // The filename of the artwork
    name: 'cloud.svg',
    // The file format type
    mimeType: 'image/svg+xml',
    // Convert the raw SVG text into a base64-encoded data URL that can be stored in the project
    dataUrl: `data:image/svg+xml;base64,${Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><circle cx="50" cy="50" r="40"/></svg>',
    ).toString('base64')}`,
    // The anchor point within the image (0.5 means the center)
    origin: { x: 0.5, y: 0.5 },
    // The natural width of the image in pixels
    width: 200,
    // The natural height of the image in pixels
    height: 100,
  };
  // Create a project with no scene objects but with the asset available to use
  const original = createProject([], 'Asset tool test', 10, [asset]);
  // Run the add_image_object tool to place the asset into the scene at a given position
  const added = run(original, 'add_image_object', {
    // Unique ID for the new scene object
    id: 'image-1',
    // Which imported asset to use as the image
    assetId: asset.id,
    // Horizontal position in the scene
    x: 300,
    // Vertical position in the scene
    y: 240,
  });
  // Run the set_object_property tool to change the width of the image object to 320
  const resized = run(added.project, 'set_object_property', {
    // Which object to change
    objectId: 'image-1',
    // The property to update
    property: 'width',
    // The new value for width
    value: 320,
  });
  // Run the set_object_property tool again to change the horizontal origin point
  const adjustedOrigin = run(resized.project, 'set_object_property', {
    // Which object to change
    objectId: 'image-1',
    // The property to update (originX is the horizontal anchor within the image)
    property: 'originX',
    // The new origin value (0.25 means 25% from the left edge)
    value: 0.25,
  });

  // Check that the result of adding the image contains the correct IDs
  assert.deepEqual(added.result, {
    objectId: 'image-1',
    assetId: 'art-1',
  });
  // Check that the new scene object has type 'image'
  assert.equal(added.project.objects[0].type, 'image');
  // Check that the width matches the original asset width (200)
  assert.equal(added.project.objects[0].width, 200);
  // Check that the horizontal origin was copied from the asset (0.5)
  assert.equal(added.project.objects[0].originX, 0.5);
  // Check that the vertical origin was copied from the asset (0.5)
  assert.equal(added.project.objects[0].originY, 0.5);
  // Check that the width was updated to 320 after resizing
  assert.equal(resized.project.objects[0].width, 320);
  // Check that the horizontal origin was updated to 0.25
  assert.equal(adjustedOrigin.project.objects[0].originX, 0.25);
  // Check that the original added project still has origin 0.5 (immutability)
  assert.equal(added.project.objects[0].originX, 0.5);
  // Check that the original project still has no objects
  assert.equal(original.objects.length, 0);
});

// Test: trying to place an image using an asset ID that was never imported should fail with an error
test('image tool rejects references to artwork that is not imported', () => {
  // Try to add an image object using an asset ID ('missing') that does not exist in the project
  const result = executeAnimationTool(createProject([]), 'add_image_object', {
    // The scene object ID
    id: 'image-1',
    // A fake/non-existent asset ID
    assetId: 'missing',
    // Position (doesn't matter since it should fail before placing)
    x: 0,
    y: 0,
  });

  // Check that the tool call failed
  assert.equal(result.ok, false);
  // Check that the error message mentions that no artwork asset was found
  assert.match(result.error.message, /no imported artwork asset/i);
});

// Test: changing a property on a plain object and setting a keyframe on a character part
test('tool APIs set supported object properties and create part keyframes', () => {
  // Define a plain rectangle object to place in the scene
  const rectangle = {
    // Unique ID for this rectangle
    id: 'rect-1',
    // The shape type
    type: 'rectangle',
    // Position and size
    x: 10,
    y: 20,
    width: 40,
    height: 30,
    // Initial fill color (red)
    fill: '#ff0000',
  };
  // Create a project with both the rectangle and a character
  const original = createProject(
    [rectangle, createCharacter('character-1', 400, 300, 'Character 1')],
  );
  // Run the set_object_property tool to change the rectangle's fill color to green
  const changed = run(original, 'set_object_property', {
    // Which object to update
    objectId: 'rect-1',
    // The property to change
    property: 'fill',
    // The new fill color (green)
    value: '#00ff00',
  });
  // Run the set_keyframe tool to add a rotation keyframe on the character's right upper arm
  const character = run(changed.project, 'set_keyframe', {
    // The character object to target
    objectId: 'character-1',
    // The specific body part to animate
    partId: 'character-1_right-upper-arm',
    // The property to animate
    property: 'rotation',
    // At which frame this keyframe applies
    frame: 15,
    // The rotation value at this frame (degrees)
    value: -35,
    // The easing style for the transition
    easing: 'ease-in-out',
  });

  // Check that the original rectangle still has its old fill color (red)
  assert.equal(original.objects[0].fill, '#ff0000');
  // Check that the first object in the updated project now has green fill
  assert.equal(character.project.objects[0].fill, '#00ff00');
  // Check that the rotation keyframe was added correctly on the right upper arm part
  assert.deepEqual(
    character.project.objects[1].parts.find((part) =>
      part.id.endsWith('_right-upper-arm'),
    ).keyframes.rotation,
    [{ frame: 15, value: -35, easing: 'ease-in-out' }],
  );
});

// Test: applying a sequence of actions to a character and checking that keyframes are generated
test('action and sequence tools return scheduled generated keyframes', () => {
  // Create a project with one character using the helper function
  const original = projectWithCharacter();
  // Run the apply_character_sequence tool to add a chain of actions to the character
  const sequence = run(original, 'apply_character_sequence', {
    // Which character to animate
    characterId: 'character-1',
    // Which frame the sequence starts at
    startFrame: 30,
    // The list of actions to perform one after another
    actions: [
      // A wave action lasting 60 frames
      { action: 'wave', durationFrames: 60 },
      // A walk action lasting 60 frames that loops
      { action: 'walk', durationFrames: 60, loop: true },
      // An idle action lasting 30 frames
      { action: 'idle', durationFrames: 30 },
    ],
  });
  // Get the first (and only) character object from the updated project
  const character = sequence.project.objects[0];

  // Check that the sequence result contains the correct start and end frames for each action
  assert.deepEqual(
    // Extract only action name, start frame, and end frame from each step
    sequence.result.steps.map(({ action, startFrame, endFrame }) => [
      action,
      startFrame,
      endFrame,
    ]),
    // Expected values: wave runs 30-90, walk 90-150, idle 150-180
    [
      ['wave', 30, 90],
      ['walk', 90, 150],
      ['idle', 150, 180],
    ],
  );
  // Check that the right-hand part has at least one rotation keyframe (meaning animation was applied)
  assert.ok(
    character.parts.find((part) => part.id.endsWith('_right-hand'))
      .keyframes.rotation.length > 0,
  );

  // Run a single additional action (wave) starting from frame 180
  const nextAction = run(sequence.project, 'apply_character_action', {
    characterId: 'character-1',
    action: 'wave',
    startFrame: 180,
    durationFrames: 60,
  });
  // Check that the action correctly ends at frame 240 (180 start + 60 duration)
  assert.equal(nextAction.result.endFrame, 240);
});

test('character beat schedules coordinate three characters and preserve timelines on save/load', () => {
  const original = createProject(
    [
      createCharacter('friend-1', 350, 300, 'Friend 1'),
      createCharacter('friend-2', 500, 300, 'Friend 2'),
      createCharacter('friend-3', 650, 300, 'Friend 3'),
    ],
    'Coordinated beats',
    10,
  );
  const before = structuredClone(original);
  const result = run(original, 'coordinate_character_beats', {
    beats: [
      {
        tool: 'apply_character_sequence',
        args: {
          characterId: 'friend-1',
          startFrame: 30,
          actions: [
            { action: 'walk', durationFrames: 30 },
            { action: 'wave', durationFrames: 30 },
          ],
        },
      },
      {
        tool: 'apply_character_action',
        args: {
          characterId: 'friend-2',
          action: 'walk',
          startFrame: 30,
          durationFrames: 60,
          loop: true,
        },
      },
      {
        tool: 'apply_character_expression',
        args: {
          characterId: 'friend-3',
          expression: 'happy',
          startFrame: 45,
          durationFrames: 30,
        },
      },
    ],
  });
  const restored = parseProject(JSON.stringify(result.project));

  assert.equal(result.result.beatCount, 3);
  assert.deepEqual(
    result.result.beats.map(({ startFrame, endFrame }) => [startFrame, endFrame]),
    [[30, 90], [30, 90], [45, 75]],
  );
  assert.deepEqual(restored.objects.map((character) => character.id), [
    'friend-1',
    'friend-2',
    'friend-3',
  ]);
  const scrubbed = run(result.project, 'preview_animation', {
    startFrame: 30,
    endFrame: 90,
    stepFrames: 30,
  });
  assert.deepEqual(
    scrubbed.result.samples.map(({ frame }) => frame),
    [30, 60, 90],
  );
  assert.ok(restored.objects.every((character) =>
    character.parts.some((part) => part.keyframes?.rotation?.length),
  ));
  assert.deepEqual(original, before);
  assert.deepEqual(parseProject(JSON.stringify(original)), before);
});

test('character beat schedules allow concurrent facial acting but reject overlapping rig-channel writes atomically', () => {
  const original = projectWithCharacter();
  const concurrent = executeAnimationTool(original, 'coordinate_character_beats', {
    beats: [
      {
        tool: 'apply_character_action',
        args: {
          characterId: 'character-1',
          action: 'walk',
          startFrame: 30,
          durationFrames: 60,
          loop: true,
        },
      },
      {
        tool: 'apply_character_expression',
        args: {
          characterId: 'character-1',
          expression: 'happy',
          startFrame: 45,
          durationFrames: 30,
        },
      },
    ],
  });
  assert.equal(concurrent.ok, true, concurrent.error?.message);

  const before = structuredClone(original);
  const conflict = executeAnimationTool(original, 'coordinate_character_beats', {
    beats: [
      {
        tool: 'apply_character_action',
        args: {
          characterId: 'character-1',
          action: 'wave',
          startFrame: 10,
          durationFrames: 40,
        },
      },
      {
        tool: 'apply_character_action',
        args: {
          characterId: 'character-1',
          action: 'walk',
          startFrame: 20,
          durationFrames: 40,
          loop: true,
        },
      },
    ],
  });
  assert.equal(conflict.ok, false);
  assert.match(conflict.error.message, /overlapping frame range with beat 1/i);
  assert.deepEqual(original, before);

  const oversized = executeAnimationTool(original, 'coordinate_character_beats', {
    beats: Array.from({ length: 51 }, () => ({
      tool: 'apply_character_action',
      args: {
        characterId: 'character-1',
        action: 'idle',
        startFrame: 0,
        durationFrames: 1,
      },
    })),
  });
  assert.equal(oversized.ok, false);
  assert.match(oversized.error.message, /at most 50 items/i);
  assert.deepEqual(original, before);
});

test('character beat schedules create paired handshake and hug interactions', () => {
  const original = createProject(
    [
      createCharacter('partner-1', 400, 300, 'Partner 1'),
      createCharacter('partner-2', 520, 300, 'Partner 2'),
    ],
    'Paired beats',
    10,
  );
  for (const interaction of ['handshake', 'hug']) {
    const result = run(original, 'coordinate_character_beats', {
      beats: [
        {
          tool: 'apply_character_interaction',
          args: {
            firstCharacterId: 'partner-1',
            secondCharacterId: 'partner-2',
            interaction,
            startFrame: 30,
            durationFrames: 60,
          },
        },
      ],
    });
    assert.equal(result.result.beats[0].result.interaction, interaction);
    assert.deepEqual(
      result.result.beats[0].result.participantIds,
      ['partner-1', 'partner-2'],
    );
    assert.deepEqual(parseProject(JSON.stringify(result.project)), result.project);
  }
});

// Test: applying a named pose to a character and checking it creates editable keyframes that survive saving/loading
test('named character poses create editable persistent joint keyframes', () => {
  // Create a project with one character
  const original = projectWithCharacter();
  // Apply the 'riding' pose to the character starting at frame 0 for 30 frames
  const posed = run(original, 'apply_character_pose', {
    characterId: 'character-1',
    pose: 'riding',
    startFrame: 0,
    durationFrames: 30,
  });
  // Find the left upper leg part from the posed character
  const upperLeg = posed.project.objects[0].parts.find((part) =>
    part.id.endsWith('_left-upper-leg'),
  );
  // Serialize the project to JSON and then parse it back to simulate saving and reloading
  const restored = parseProject(JSON.stringify(posed.project));
  // Find the left upper leg part in the restored (re-loaded) project
  const restoredLeg = restored.objects[0].parts.find((part) =>
    part.id.endsWith('_left-upper-leg'),
  );

  // Check that the result correctly identifies the pose name as 'riding'
  assert.equal(posed.result.pose, 'riding');
  // Check that the last rotation keyframe on the upper leg has a value of 45 degrees
  assert.equal(upperLeg.keyframes.rotation.at(-1).value, 45);
  // Check that the keyframes survived the save/load cycle exactly
  assert.deepEqual(restoredLeg.keyframes, upperLeg.keyframes);
  // Check that the original project's part at index 11 has no keyframes (was not modified)
  assert.equal(original.objects[0].parts[11].keyframes, undefined);
});

// Test: applying a 'hand-holding' interaction between two characters and validating all resulting data
test('paired interaction tool persists both characters and reports wrist contact', () => {
  // Create a project with two characters standing near each other
  const project = createProject(
    [
      // First character placed at x=350
      createCharacter('character-1', 350, 300, 'Character 1'),
      // Second character placed at x=500
      createCharacter('character-2', 500, 300, 'Character 2'),
    ],
    'Interaction test',
    10,
  );
  // Apply a hand-holding interaction between the two characters
  const interaction = run(project, 'apply_character_interaction', {
    // The first participant
    firstCharacterId: 'character-1',
    // The second participant
    secondCharacterId: 'character-2',
    // Which interaction type to perform
    interaction: 'hand-holding',
    // Starting frame
    startFrame: 0,
    // Duration in frames
    durationFrames: 30,
    // How far they both travel together horizontally
    sharedTravelX: 120,
    // How far they both travel together vertically
    sharedTravelY: 15,
    // The first character's arm appears in front
    firstArmDepth: 'front',
    // The second character's arm appears behind
    secondArmDepth: 'behind',
  });
  // Serialize and re-parse the project to simulate saving and reloading
  const restored = parseProject(JSON.stringify(interaction.project));
  // Find the right upper arm of the first character in the restored project
  const firstArm = restored.objects[0].parts.find((part) =>
    part.id.endsWith('_right-upper-arm'),
  );
  // Find the left upper arm of the second character in the restored project
  const secondArm = restored.objects[1].parts.find((part) =>
    part.id.endsWith('_left-upper-arm'),
  );

  // Check that both character IDs are listed as participants
  assert.deepEqual(interaction.result.participantIds, [
    'character-1',
    'character-2',
  ]);
  // Check that the interaction type is recorded as 'hand-holding'
  assert.equal(interaction.result.interaction, 'hand-holding');
  // Check that the contact point (where their hands meet) is at the expected coordinates
  assert.deepEqual(interaction.result.contactPoint, { x: 425, y: 302 });
  // Check that the shared travel distance matches what we requested
  assert.deepEqual(interaction.result.sharedTravel, { x: 120, y: 15 });
  // Check the frame when contact begins
  assert.equal(interaction.result.contactStartFrame, 8);
  // Check the frame when contact ends
  assert.equal(interaction.result.contactEndFrame, 23);
  // Check how many keyframes were generated total across both characters
  assert.equal(interaction.result.keyframeCount, 76);
  // Check that the first character's arm has a non-zero rotation at the contact start frame
  assert.equal(
    firstArm.keyframes.rotation.find(({ frame }) => frame === 8).value !== 0,
    true,
  );
  // Check that the first arm's last keyframe is at frame 30
  assert.equal(firstArm.keyframes.rotation.at(-1).frame, 30);
  // Check that the second arm's last keyframe is also at frame 30
  assert.equal(secondArm.keyframes.rotation.at(-1).frame, 30);
  // Check that the first character's arm has the 'front' depth order
  assert.equal(firstArm.depthOrder, 'front');
  // Check that the second character's left upper arm has the 'behind' depth order
  assert.equal(
    restored.objects[1].parts.find((part) =>
      part.id.endsWith('_left-upper-arm'),
    ).depthOrder,
    'behind',
  );
  // Check that the first character's x-position keyframes match the expected travel path
  assert.deepEqual(restored.objects[0].keyframes.x, [
    { frame: 8, value: 350 },
    { frame: 23, value: 470, easing: 'ease-in-out' },
    { frame: 30, value: 470, easing: 'ease-in-out' },
  ]);
  // Check that the second character's x-position keyframes match the expected travel path
  assert.deepEqual(restored.objects[1].keyframes.x, [
    { frame: 8, value: 500 },
    { frame: 23, value: 620, easing: 'ease-in-out' },
    { frame: 30, value: 620, easing: 'ease-in-out' },
  ]);
});

// Test: sequences that are too long for the scene or use invalid action fields should be rejected and leave the project unchanged
test('sequence tools reject scene overflow and malformed actions atomically', () => {
  // Create a project with a character
  const original = projectWithCharacter();
  // Create a modified version of the project with a very short duration (2 seconds)
  const shortProject = {
    // Copy all properties from original...
    ...original,
    // ...but override the duration to only 2 seconds
    durationSeconds: 2,
  };
  // Take a deep snapshot of the short project so we can verify it wasn't changed later
  const before = structuredClone(shortProject);
  // Try to apply a sequence that would exceed the 2-second scene duration
  const overflow = executeAnimationTool(
    shortProject,
    'apply_character_sequence',
    {
      characterId: 'character-1',
      startFrame: 0,
      // These two actions together (60+60=120 frames) exceed the short project's length
      actions: [
        { action: 'wave', durationFrames: 60 },
        { action: 'walk', durationFrames: 60 },
      ],
    },
  );
  // Try to apply a sequence with an unrecognized field ('extra') in the action object
  const malformed = executeAnimationTool(
    original,
    'apply_character_sequence',
    {
      characterId: 'character-1',
      startFrame: 0,
      // The 'extra: true' field is not a known field and should cause an error
      actions: [{ action: 'wave', durationFrames: 30, extra: true }],
    },
  );

  // Check that the overflow attempt failed
  assert.equal(overflow.ok, false);
  // Check that the error message mentions 'duration'
  assert.match(overflow.error.message, /duration/i);
  // Check that the short project was not modified at all
  assert.deepEqual(shortProject, before);
  // Check that the malformed action attempt also failed
  assert.equal(malformed.ok, false);
  // Check that the error message mentions the unsupported 'extra' field
  assert.match(malformed.error.message, /unsupported "extra"/i);
});

// Test: calling tools with bad arguments should return structured errors and must not change the project
test('failed tool calls return structured errors without changing input', () => {
  // Create a project with one character
  const original = projectWithCharacter();
  // Take a deep snapshot so we can verify the project is unchanged after failed calls
  const before = structuredClone(original);
  // Try to set a transform that includes 'opacity: 2' which is not a valid property for characters
  const invalidTransform = executeAnimationTool(
    original,
    'set_character_transform',
    {
      characterId: 'character-1',
      // 'opacity' is not a supported transform property here
      properties: { x: 500, opacity: 2 },
    },
  );
  // Try to set a property called 'parts' on an object, which is a protected/internal field
  const unknownProperty = executeAnimationTool(
    original,
    'set_object_property',
    { objectId: 'character-1', property: 'parts', value: [] },
  );
  // Try to apply an action to a character ID ('missing') that does not exist in the project
  const unknownCharacter = executeAnimationTool(
    original,
    'apply_character_action',
    {
      // This ID does not match any object in the project
      characterId: 'missing',
      action: 'wave',
      startFrame: 0,
      durationFrames: 30,
    },
  );

  // Check that the invalid transform was rejected
  assert.equal(invalidTransform.ok, false);
  // Check that the error code is 'invalid_tool_call'
  assert.equal(invalidTransform.error.code, 'invalid_tool_call');
  // Check that the error message mentions 'opacity'
  assert.match(invalidTransform.error.message, /opacity/i);
  // Check that the unknown property attempt was rejected
  assert.equal(unknownProperty.ok, false);
  // Check that the error message says the property is 'not supported'
  assert.match(unknownProperty.error.message, /not supported/i);
  // Check that the unknown character attempt was rejected
  assert.equal(unknownCharacter.ok, false);
  // Check that the error message says there is 'no scene object' with that ID
  assert.match(unknownCharacter.error.message, /no scene object/i);
  // Check that the original project is completely unchanged after all these failed calls
  assert.deepEqual(original, before);
});

// Test: changing scene duration should persist, but it must not be allowed to cut off existing keyframes
test('duration changes are persisted and cannot truncate existing keyframes', () => {
  // Create an empty project
  const original = createProject([], 'Tools');
  // Run the set_scene_duration tool to extend the duration to 12.5 seconds
  const extended = run(original, 'set_scene_duration', {
    durationSeconds: 12.5,
  });

  // Check that the duration was updated in the project
  assert.equal(extended.project.durationSeconds, 12.5);
  // Check that the duration persists after serializing and re-loading the project
  assert.equal(
    parseProject(JSON.stringify(extended.project)).durationSeconds,
    12.5,
  );

  // Create a project with a character and apply a wave action lasting 60 frames
  const keyed = run(projectWithCharacter(), 'apply_character_action', {
    characterId: 'character-1',
    action: 'wave',
    startFrame: 0,
    durationFrames: 60,
  }).project;
  // Try to shorten the project to only 1 second, which would cut off the existing keyframes
  const shortened = executeAnimationTool(keyed, 'set_scene_duration', {
    durationSeconds: 1,
  });
  // Take a snapshot of the keyed project before the failed attempt
  const keyedBefore = structuredClone(keyed);
  // Check that shortening was rejected because it would truncate existing keyframes
  assert.equal(shortened.ok, false);
  // Check that the project was not changed at all
  assert.deepEqual(keyed, keyedBefore);
});

// Test: previewing an animation returns evaluated (interpolated) values, and project validation normalizes the data
test('preview returns evaluated copies and project validation normalizes input', () => {
  // Create a project with a character and apply a wave action
  const project = run(projectWithCharacter(), 'apply_character_action', {
    characterId: 'character-1',
    action: 'wave',
    startFrame: 0,
    durationFrames: 60,
  }).project;
  // Get the first character object from the project
  const character = project.objects[0];
  // Find the right upper arm part in the original (non-evaluated) character
  const arm = character.parts.find((part) =>
    part.id.endsWith('_right-upper-arm'),
  );
  // Run the preview_animation tool to get snapshots of the scene at specific frames
  const preview = run(project, 'preview_animation', {
    // Start the preview at frame 0
    startFrame: 0,
    // End the preview at frame 60
    endFrame: 60,
    // Sample every 30 frames (so we get frames 0, 30, and 60)
    stepFrames: 30,
  });
  // Get the character from the second sample (frame 30, index 1)
  const previewCharacter = preview.result.samples[1].objects[0];
  // Find the right upper arm in the evaluated preview character at frame 30
  const previewArm = previewCharacter.parts.find((part) =>
    part.id.endsWith('_right-upper-arm'),
  );
  // Run the validate_project tool to check the project for any issues
  const validation = run(project, 'validate_project', {});

  // Check that the preview produced 3 samples (one for each sampled frame)
  assert.equal(preview.result.samples.length, 3);
  // Check that the right upper arm's rotation at frame 30 is -49 degrees
  assert.equal(previewArm.rotation, -49);
  // Check that the preview character is a different object (copy) from the original
  assert.notEqual(previewCharacter, character);
  // Check that the original arm's stored rotation (not evaluated) is 8 degrees
  assert.equal(arm.rotation, 8);
  // Check that the validation result says the project is valid
  assert.equal(validation.result.valid, true);
  // Check that the validated project matches the parsed/normalized version of the project
  assert.deepEqual(validation.project, parseProject(JSON.stringify(project)));
});

// Test: calling a non-existent tool, using out-of-range frames, and requesting huge previews should all fail
test('tool validation rejects unknown tools, invalid frames, and oversized previews', () => {
  // Create a project with one character
  const project = projectWithCharacter();
  // Try to call a tool named 'delete_everything' which does not exist
  const unknownTool = executeAnimationTool(project, 'delete_everything', {});
  // Try to set a keyframe at frame 301, which exceeds the scene's duration
  const invalidFrame = executeAnimationTool(project, 'set_keyframe', {
    objectId: 'character-1',
    property: 'x',
    // Frame 301 is beyond the allowed timeline length
    frame: 301,
    value: 0,
  });
  // Try to preview 300 frames with step=1, which would generate 300 samples (too many)
  const oversizedPreview = executeAnimationTool(project, 'preview_animation', {
    startFrame: 0,
    endFrame: 300,
    stepFrames: 1,
  });

  // Check that the unknown tool error code is 'unknown_tool'
  assert.equal(unknownTool.error.code, 'unknown_tool');
  // Check that the out-of-range frame error mentions 'duration'
  assert.match(invalidFrame.error.message, /duration/i);
  // Check that the oversized preview error mentions '300 samples'
  assert.match(oversizedPreview.error.message, /300 samples/i);
});

test('character action tools expose explicit overlap strategies and preserve atomicity', () => {
  const project = projectWithCharacter();
  const first = run(project, 'apply_character_action', {
    characterId: 'character-1', action: 'wave', startFrame: 0, durationFrames: 60,
  });
  const before = parseProject(JSON.stringify(first.project));
  const rejected = executeAnimationTool(first.project, 'apply_character_action', {
    characterId: 'character-1', action: 'idle', startFrame: 0, durationFrames: 60,
    overlapStrategy: 'reject',
  });
  assert.equal(rejected.ok, false);
  assert.match(rejected.error.message, /overlaps.*existing joint keyframe/i);
  assert.deepEqual(first.project, before);
  const replaced = run(first.project, 'apply_character_action', {
    characterId: 'character-1', action: 'idle', startFrame: 0, durationFrames: 60,
    overlapStrategy: 'replace', replaceExisting: true,
  });
  const reloaded = parseProject(JSON.stringify(replaced.project));
  assert.deepEqual(reloaded, replaced.project);
});

// Test: creating template objects (tree, cloud, house, etc.) and verifying their structure and metadata
test('templates create editable park, room, and vehicle assemblies', () => {
  // Start with an empty project
  const original = createProject([], 'Scene categories');
  // List of template types and unique IDs to create, in order
  const categories = [
    ['tree', 'tree-1'],
    ['tree', 'tree-2'],
    ['cloud', 'cloud-1'],
    ['park-backdrop', 'backdrop-1'],
    ['flower', 'flower-1'],
    ['flower-cluster', 'flowers-1'],
    ['shrub', 'shrub-1'],
    ['rock', 'rocks-1'],
    ['park-path', 'path-1'],
    ['park-path-curve', 'curved-path-1'],
    ['park-lamp', 'lamp-1'],
    ['fence-segment', 'fence-1'],
    ['house', 'house-1'],
    ['bench', 'bench-1'],
    ['table', 'table-1'],
    ['chair', 'chair-1'],
    ['bicycle', 'bicycle-1'],
  ];
  // Loop through each template entry, creating it one at a time and passing the updated project forward
  const result = categories.reduce(
    // For each [templateId, id] pair with its index, run the create_template tool
    (current, [templateId, id], index) => {
      // Create this template at a staggered x position and a fixed y position
      const execution = run(current, 'create_template', {
        templateId,
        id,
        // Space each object 100 pixels apart horizontally
        x: 100 + index * 100,
        y: 300,
      });
      // Pass the resulting project to the next iteration
      return execution.project;
    },
    // Start with the empty original project
    original,
  );
  // Build a lookup map from object ID to object so we can quickly find objects by ID
  const byId = new Map(result.objects.map((object) => [object.id, object]));

  // Check that the template registry contains exactly these template IDs in this order
  assert.deepEqual(
    getObjectTemplateRegistry().map(({ id }) => id),
    [
      'tree',
      'cloud',
      'park-backdrop',
      'flower',
      'flower-cluster',
      'shrub',
      'rock',
      'park-path',
      'park-path-curve',
      'park-lamp',
      'fence-segment',
      'house',
      'bench',
      'table',
      'chair',
      'bicycle',
    ],
  );
  // Look up the metadata for the 'tree' template from the registry
  const treeMetadata = getObjectTemplateRegistry().find(
    ({ id }) => id === 'tree',
  );
  // Check that the 'trunk' editable part of the tree has the correct shape and position data
  assert.deepEqual(
    treeMetadata.editableParts.find(({ id }) => id === 'trunk'),
    {
      id: 'trunk',
      parentId: null,
      type: 'rectangle',
      x: 0,
      y: 42,
      rotation: 0,
      width: 28,
      height: 100,
    },
  );
  // Check that the tree template type is 'editable-vector'
  assert.equal(treeMetadata.kind, 'editable-vector');
  // Check that the tree belongs to the 'environment' category
  assert.equal(treeMetadata.category, 'environment');
  // Check that the tree has a positive width
  assert.ok(treeMetadata.width > 0);
  // Check that the tree has a positive height
  assert.ok(treeMetadata.height > 0);
  // Check that the tree is wider than 180 pixels
  assert.ok(treeMetadata.width > 180);
  // Check that the tree is taller than 220 pixels
  assert.ok(treeMetadata.height > 220);
  // Check that the tree template's tags include 'park'
  assert.ok(treeMetadata.tags.includes('park'));
  // Check that the tree's x origin is between 0 and 1
  assert.ok(treeMetadata.origin.x >= 0 && treeMetadata.origin.x <= 1);
  // Check that the tree's y origin is between 0 and 1
  assert.ok(treeMetadata.origin.y >= 0 && treeMetadata.origin.y <= 1);
  // Look up the park backdrop object we created
  const backdrop = byId.get('backdrop-1');
  // Check that the sky component of the backdrop has a width of 1280 pixels
  assert.equal(backdrop.components.find((part) => part.id.endsWith('_sky')).width, 1280);
  // Check that the backdrop includes a distant treeline component drawn as a path shape
  assert.ok(
    backdrop.components.some(
      (part) =>
        part.id.endsWith('_distant_treeline') && part.type === 'path',
    ),
  );
  // Check that the backdrop includes a meadow component drawn as a path shape
  assert.ok(
    backdrop.components.some(
      (part) => part.id.endsWith('_meadow') && part.type === 'path',
    ),
  );
  // Check that the park backdrop has no building or window components (it's a park, not a city)
  assert.ok(
    backdrop.components.every(
      (part) => !part.id.includes('building') && !part.id.includes('window'),
    ),
  );
  // Check that the house assembly has exactly 6 components
  assert.equal(byId.get('house-1').components.length, 6);
  // Check that the table object is of type 'assembly'
  assert.equal(byId.get('table-1').type, 'assembly');
  // Check that the bicycle assembly has exactly 19 components
  assert.equal(byId.get('bicycle-1').components.length, 19);
  // Check that at least one bicycle component is a circle shape (e.g. the wheels)
  assert.ok(byId.get('bicycle-1').components.some((part) => part.type === 'circle'));
  // Check that the flower cluster contains a component with the specific center ID
  assert.ok(
    byId
      .get('flowers-1')
      .components.some((part) => part.id === 'flowers-1_center_center'),
  );
  // Check that the park path includes a component called 'path-1_surface'
  assert.ok(
    byId.get('path-1').components.some((part) => part.id === 'path-1_surface'),
  );
  // Check that the curved path includes a surface component drawn as a path shape
  assert.ok(
    byId
      .get('curved-path-1')
      .components.some(
        (part) => part.id === 'curved-path-1_surface' && part.type === 'path',
      ),
  );
  // Check that the lamp object includes a 'globe' component (the light part)
  assert.ok(
    byId
      .get('lamp-1')
      .components.some((part) => part.id === 'lamp-1_globe'),
  );
  // Look up the metadata for the 'flower-cluster' template from the registry
  const flowerMetadata = getObjectTemplateRegistry().find(
    ({ id }) => id === 'flower-cluster',
  );
  // Check that the flower cluster belongs to the 'environment' category
  assert.equal(flowerMetadata.category, 'environment');
  // Check that the flower cluster's tags include 'wildflowers'
  assert.ok(flowerMetadata.tags.includes('wildflowers'));
  // Check that the flower cluster has valid (positive) dimensions
  assert.ok(flowerMetadata.width > 0 && flowerMetadata.height > 0);
  // Check that the flower cluster has an editable part called 'stem_center'
  assert.ok(
    flowerMetadata.editableParts.some(
      ({ id }) => id === 'stem_center',
    ),
  );
  // Check that the original project still has no objects (all creates were immutable)
  assert.equal(original.objects.length, 0);
});

// Test: editing components within an assembly (like a tree), re-parenting parts, and adding keyframes to components
test('assemblies support component edits, parent relationships, and keyframes', () => {
  // Start with an empty project
  let project = createProject([], 'Assembly tools');
  // Create a tree template object and get the updated project
  project = run(project, 'create_template', {
    templateId: 'tree',
    id: 'tree-1',
    x: 300,
    y: 400,
  }).project;
  // Get the tree object from the project
  const tree = project.objects[0];
  // Store the ID of the trunk component for use in later operations
  const trunkId = 'tree-1_trunk';
  // Store the ID of the canopy (top leafy part) component
  const canopyId = 'tree-1_canopy';
  // Run the set_component_parent tool to make the canopy a child of the trunk
  project = run(project, 'set_component_parent', {
    // Which assembly (tree) this component belongs to
    assemblyId: tree.id,
    // The component to re-parent
    componentId: canopyId,
    // The new parent component
    parentId: trunkId,
  }).project;
  // Run the set_component_property tool to change the trunk's width to 36 pixels
  project = run(project, 'set_component_property', {
    assemblyId: tree.id,
    componentId: trunkId,
    // Property to change
    property: 'width',
    // New value
    value: 36,
  }).project;
  // Add a rotation keyframe to the canopy component at frame 30 with value 15 degrees
  project = run(project, 'set_keyframe', {
    // The parent assembly object
    objectId: tree.id,
    // The specific component to keyframe
    componentId: canopyId,
    property: 'rotation',
    frame: 30,
    value: 15,
  }).project;

  // Check that the canopy's parentId is now set to the trunk's ID
  assert.equal(
    project.objects[0].components.find((part) => part.id === canopyId).parentId,
    trunkId,
  );
  // Check that the trunk's width was updated to 36
  assert.equal(
    project.objects[0].components.find((part) => part.id === trunkId).width,
    36,
  );
  // Check that the canopy's first rotation keyframe has value 15
  assert.equal(
    project.objects[0].components.find((part) => part.id === canopyId)
      .keyframes.rotation[0].value,
    15,
  );
});

test('create_assembly requires path fills and preserves distinct component fills', () => {
  const original = createProject([], 'Path assembly');
  const components = [
    {
      id: 'route',
      type: 'path',
      x: 0,
      y: 0,
      fill: '#336699',
      points: [0, 0, 20, 20, 40, 0, 60, 20],
    },
    {
      id: 'accent',
      type: 'path',
      x: 0,
      y: 30,
      fill: '#cc6633',
      points: [0, 0, 20, 20, 40, 0, 60, 20],
    },
  ];
  const created = run(original, 'create_assembly', {
    id: 'custom-mark',
    name: 'Custom mark',
    x: 200,
    y: 200,
    components,
  });

  assert.deepEqual(
    created.project.objects[0].components.map(({ fill }) => fill),
    ['#336699', '#cc6633'],
  );

  const missingFill = executeAnimationTool(original, 'create_assembly', {
    id: 'invalid-mark',
    name: 'Invalid mark',
    x: 200,
    y: 200,
    components: [
      {
        id: 'route',
        type: 'path',
        x: 0,
        y: 0,
        points: [0, 0, 20, 20, 40, 0, 60, 20],
      },
    ],
  });

  assert.equal(missingFill.ok, false);
  assert.match(
    missingFill.error.message,
    /components item 1 \(component "route", type "path"\) is missing required "fill"/,
  );
  assert.deepEqual(original.objects, []);
});

test('path schema requires four coordinate pairs and accepts longer paths', () => {
  const original = createProject([], 'Path length validation');
  const createPath = (points) =>
    executeAnimationTool(original, 'create_assembly', {
      id: 'path-assembly',
      name: 'Path assembly',
      x: 100,
      y: 100,
      components: [
        {
          id: 'route',
          type: 'path',
          x: 0,
          y: 0,
          fill: '#336699',
          points,
        },
      ],
    });

  for (const [points, received] of [
    [[0, 0, 100, 0], 4],
    [[0, 0, 100, 0, 200, 0], 6],
  ]) {
    const result = createPath(points);
    assert.equal(result.ok, false);
    assert.match(
      result.error.message,
      new RegExp(
        `components item 1 \\(component "route", type "path"\\) points must contain at least 8 items; received ${received}`,
      ),
    );
  }

  assert.equal(createPath([0, 0, 100, 0, 200, 0, 300, 0]).ok, true);
  assert.equal(
    createPath([0, 0, 100, 0, 200, 0, 300, 0, 400, 0, 500, 0]).ok,
    true,
  );
  assert.deepEqual(original.objects, []);
});

// Test: grouping, ungrouping, duplicating, deleting, and reordering objects all work correctly
test('grouping, ungrouping, duplication, deletion, and layer order validate', () => {
  // Create a project with three simple shapes: two rectangles and one circle
  const original = createProject(
    [
      {
        // First rectangle
        id: 'rect-a',
        type: 'rectangle',
        x: 100,
        y: 120,
        width: 60,
        height: 40,
        rotation: 30,
        scaleX: 1.2,
        scaleY: 0.8,
        fill: '#ff0000',
      },
      {
        // A circle shape
        id: 'circle-a',
        type: 'circle',
        x: 220,
        y: 180,
        radius: 30,
        fill: '#00ff00',
      },
      {
        // Second rectangle
        id: 'rect-b',
        type: 'rectangle',
        x: 340,
        y: 250,
        width: 60,
        height: 40,
        fill: '#0000ff',
      },
    ],
    'Group test',
  );
  // Group the first rectangle and the circle into a new assembly called 'group-1'
  const grouped = run(original, 'group_objects', {
    // ID for the new group
    assemblyId: 'group-1',
    // Display name for the group
    name: 'Grouped shapes',
    // IDs of objects to include in the group
    objectIds: ['rect-a', 'circle-a'],
    // Position of the group's anchor point
    x: 150,
    y: 160,
  }).project;
  // Ungroup the assembly back into individual objects
  const restored = run(grouped, 'ungroup_assembly', {
    assemblyId: 'group-1',
  }).project;
  // Duplicate the group to create a copy called 'group-copy'
  const duplicated = run(grouped, 'duplicate_object', {
    objectId: 'group-1',
    newId: 'group-copy',
  }).project;
  // Move 'rect-b' to layer index 0 (the back/bottom of the layer stack)
  const reordered = run(duplicated, 'reorder_layer', {
    objectId: 'rect-b',
    index: 0,
  }).project;
  // Delete the duplicated group object
  const deleted = run(reordered, 'delete_object', {
    objectId: 'group-copy',
  }).project;

  // Check that after grouping, there are only 2 top-level objects (the group and rect-b)
  assert.equal(grouped.objects.length, 2);
  // Check that after ungrouping, all 3 original objects are back
  assert.equal(restored.objects.length, 3);
  // Check that the first restored object is rect-a
  assert.equal(restored.objects[0].id, 'rect-a');
  // Check that rect-a's x position was correctly restored to 100
  assert.equal(restored.objects[0].x, 100);
  // Check that the y position was correctly restored (allowing for tiny floating point differences)
  assert.ok(Math.abs(restored.objects[0].y - 120) < 1e-9);
  // Check that the rotation was correctly restored to 30 degrees
  assert.equal(restored.objects[0].rotation, 30);
  // Check that the horizontal scale was correctly restored to 1.2
  assert.equal(restored.objects[0].scaleX, 1.2);
  // Check that after duplication there are 3 top-level objects
  assert.equal(duplicated.objects.length, 3);
  // Check that component IDs in the copy start with 'group-copy_' (not the original prefix)
  assert.equal(duplicated.objects[2].components[0].id.startsWith('group-copy_'), true);
  // Check that after reordering, the first object in the list is rect-b
  assert.equal(reordered.objects[0].id, 'rect-b');
  // Check that after deletion, 'group-copy' no longer exists in the project
  assert.equal(deleted.objects.some((object) => object.id === 'group-copy'), false);
});

// Test: creating a curved path template, editing its points, and verifying that invalid point arrays are rejected
test('curved path template geometry remains editable and layer-aware', () => {
  // Create a curved park path template in a fresh project, with scale and depth role
  const created = run(createProject([], 'Curved path tools'), 'create_template', {
    templateId: 'park-path-curve',
    id: 'walkway',
    x: 640,
    y: 540,
    // Slight horizontal scale
    scaleX: 0.9,
    scaleY: 1,
    // Place this in the midground layer
    depthRole: 'midground',
  });
  // Store the original control points of the first component for later comparison
  const originalPoints = created.project.objects[0].components[0].points;
  // Run set_component_property to replace the edge path's points with new coordinates
  const changed = run(created.project, 'set_component_property', {
    assemblyId: 'walkway',
    componentId: 'walkway_edge',
    property: 'points',
    // New list of x/y coordinate pairs describing the curve shape
    value: [-500, 35, -250, -20, 0, 40, 250, -25, 500, -50],
  });
  // Serialize and re-parse the project to verify points are saved and loaded correctly
  const restored = parseProject(JSON.stringify(changed.project));

  // Check that the scaleX was stored correctly on the created object
  assert.equal(created.project.objects[0].scaleX, 0.9);
  // Check that the depthRole was stored correctly as 'midground'
  assert.equal(created.project.objects[0].depthRole, 'midground');
  // Check that the original component points were not changed by later edits (immutability)
  assert.deepEqual(created.project.objects[0].components[0].points, originalPoints);
  // Check that the new points were correctly saved and loaded from JSON
  assert.deepEqual(
    restored.objects[0].components[0].points,
    [-500, 35, -250, -20, 0, 40, 250, -25, 500, -50],
  );
  // Try to set the path points to an invalid array with only 2 numbers (needs at least 6 for a path)
  const invalid = executeAnimationTool(changed.project, 'set_component_property', {
    assemblyId: 'walkway',
    componentId: 'walkway_edge',
    property: 'points',
    // Only 2 values — not enough to form a valid path
    value: [1, 2],
  });
  // Check that setting invalid points was rejected
  assert.equal(invalid.ok, false);
  // Check that the error message mentions 'path points'
  assert.match(invalid.error.message, /path points/i);
});

test('walk_path resolves exact custom assembly IDs and lists available paths', () => {
  let project = createProject([], 'Custom path IDs');
  project = run(project, 'create_assembly', {
    id: 'walkPath',
    name: 'Custom walk path',
    x: 100,
    y: 400,
    components: [
      { id: 'platform-edge', type: 'rectangle', x: 0, y: 0, width: 700, height: 40, fill: '#aa8866' },
      { id: 'route-a', type: 'path', x: 0, y: 0, fill: '#336699', points: [0, 0, 200, 0, 400, 20, 600, 0], closed: false },
      { id: 'route-b', type: 'path', x: 0, y: 40, fill: '#cc6633', points: [0, 0, 200, 10, 400, 30, 600, 10], closed: false },
    ],
  }).project;
  project = run(project, 'add_character', {
    id: 'walker',
    name: 'Walker',
    x: 100,
    y: 300,
  }).project;
  const before = structuredClone(project);

  const missing = executeAnimationTool(project, 'walk_path', {
    characterId: 'walker',
    pathObjectId: 'walkPath',
    pathComponentId: 'walkPath_surface',
    startFrame: 0,
    endFrame: 30,
  });
  assert.equal(missing.ok, false);
  assert.match(missing.error.message, /Assembly "walkPath"/);
  assert.match(missing.error.message, /walkPath_surface/);
  assert.match(missing.error.message, /"route-a".*"route-b"/);
  assert.match(missing.error.message, /custom assembly.*exactly/i);
  assert.deepEqual(project, before);

  const valid = executeAnimationTool(project, 'walk_path', {
    characterId: 'walker',
    pathObjectId: 'walkPath',
    pathComponentId: 'route-b',
    startFrame: 0,
    endFrame: 30,
    stepFrames: 5,
  });
  assert.equal(valid.ok, true);
  assert.equal(valid.result.pathComponentId, 'route-b');
  assert.ok(valid.project.objects.find(({ id }) => id === 'walker').keyframes.x.length > 0);
});

// Test: assembly operations with missing components, circular parent relationships, and unknown templates should all fail safely
test('assembly tools reject unknown components and invalid parent cycles atomically', () => {
  // Create a house template object to use in this test
  const original = run(createProject([], 'Invalid assembly'), 'create_template', {
    templateId: 'house',
    id: 'house-1',
    x: 200,
    y: 300,
  }).project;
  // Take a deep snapshot to verify the project is unchanged after failed operations
  const before = structuredClone(original);
  // Try to edit a component that doesn't exist ('missing-part') in the house assembly
  const missing = executeAnimationTool(original, 'set_component_property', {
    assemblyId: 'house-1',
    // This component ID does not exist in the house
    componentId: 'missing-part',
    property: 'fill',
    value: '#ffffff',
  });
  // First, legitimately set the door's parent to the walls component
  const initiallyParented = run(original, 'set_component_parent', {
    assemblyId: 'house-1',
    // Make the door a child of the walls
    componentId: 'house-1_door',
    parentId: 'house-1_walls',
  }).project;
  // Now try to create a cycle: make walls a child of door (which is already a child of walls)
  const cyclic = executeAnimationTool(initiallyParented, 'set_component_parent', {
    assemblyId: 'house-1',
    componentId: 'house-1_walls',
    // This would create a cycle: walls -> door -> walls
    parentId: 'house-1_door',
  });
  // Try to create a template using an ID that doesn't exist in the registry
  const invalidTemplate = executeAnimationTool(original, 'create_template', {
    // 'not-a-template' is not a valid template ID
    templateId: 'not-a-template',
    id: 'bad-template',
    x: 0,
    y: 0,
  });

  // Check that the missing component edit was rejected
  assert.equal(missing.ok, false);
  // Check that the error mentions 'no component'
  assert.match(missing.error.message, /no component/i);
  // Check that the cyclic parent assignment was rejected
  assert.equal(cyclic.ok, false);
  // Check that the error mentions 'cycle'
  assert.match(cyclic.error.message, /cycle/i);
  // Check that the invalid template creation was rejected
  assert.equal(invalidTemplate.ok, false);
  // Check that the error mentions 'unknown object template'
  assert.match(invalidTemplate.error.message, /unknown object template/i);
  // Check that the original project is unchanged after all these failed operations
  assert.deepEqual(original, before);
});

// Test (async): running full animation plan scenarios for park, room, vehicle, and character interaction scenes
test('scene category plans can construct park, room, vehicle, and interaction compositions', async () => {
  // Dynamically import the executeAnimationPlan function (loaded at runtime)
  const { executeAnimationPlan } = await import('./aiGeneration.js');
  // Start with an empty project
  const start = createProject([], 'Category integration tests');
  // Define different scene scenarios, each with a name and a list of tool operations
  const scenarios = [
    {
      // A park scene with trees, cloud, house, and bench
      name: 'park',
      operations: [
        ['create_template', { id: 'park-tree-1', templateId: 'tree', x: 140, y: 470 }],
        ['create_template', { id: 'park-tree-2', templateId: 'tree', x: 300, y: 450 }],
        ['create_template', { id: 'park-cloud', templateId: 'cloud', x: 180, y: 120 }],
        ['create_template', { id: 'park-house', templateId: 'house', x: 680, y: 430 }],
        ['create_template', { id: 'park-bench', templateId: 'bench', x: 460, y: 490 }],
      ],
    },
    {
      // A room scene with a table and chair
      name: 'room',
      operations: [
        ['create_template', { id: 'room-table', templateId: 'table', x: 600, y: 400 }],
        ['create_template', { id: 'room-chair', templateId: 'chair', x: 500, y: 470 }],
      ],
    },
    {
      // A vehicle scene with a bicycle
      name: 'vehicle',
      operations: [
        ['create_template', { id: 'vehicle-bike', templateId: 'bicycle', x: 640, y: 400 }],
      ],
    },
    {
      // A scene where a character interacts with a bicycle
      name: 'character interaction',
      operations: [
        ['create_template', { id: 'interaction-bike', templateId: 'bicycle', x: 710, y: 430 }],
        ['add_character', { id: 'interaction-boy', x: 540, y: 400, name: 'Boy' }],
      ],
    },
  ];

  // Loop over each scenario and run its operations as an animation plan
  for (const scenario of scenarios) {
    // Convert the operations array into the format expected by executeAnimationPlan
    const operations = scenario.operations.map(([tool, args]) => ({
      tool,
      args,
    }));
    // For the character interaction scenario, add an extra action that depends on the character being added first
    if (scenario.name === 'character interaction') {
      operations.push({
        // Apply a wave animation to the character
        tool: 'apply_character_action',
        args: {
          characterId: 'interaction-boy',
          action: 'wave',
          startFrame: 0,
          durationFrames: 30,
        },
        // This operation must run after operation at index 1 (add_character)
        dependsOn: [1],
      });
    }
    // Execute the full plan of operations as a batch on the starting project
    const result = await executeAnimationPlan(
      start,
      {
        // A human-readable label for this test run
        summary: `Test ${scenario.name} composition`,
        // No special capabilities are excluded in this test
        unsupportedCapabilities: [],
        operations,
      },
    );
    // Check that the resulting project has at least as many objects as operations that were run
    assert.ok(result.project.objects.length >= scenario.operations.length);
  }
});

// Test: animating the bicycle's wheel and crank with keyframes and previewing the rotation at frame 15
test('bicycle components support persistent wheel and crank keyframes', () => {
  // Create a bicycle template in a fresh project
  const created = run(createProject([], 'Bicycle'), 'create_template', {
    id: 'bike-1',
    templateId: 'bicycle',
    x: 400,
    y: 300,
  });
  // Set the rear wheel rotation to 0 degrees at frame 0 (starting position)
  const wheelStart = run(created.project, 'set_keyframe', {
    objectId: 'bike-1',
    componentId: 'bike-1_rear_wheel',
    property: 'rotation',
    frame: 0,
    value: 0,
  });
  // Set the rear wheel rotation to 360 degrees at frame 30 (one full spin)
  const wheel = run(wheelStart.project, 'set_keyframe', {
    objectId: 'bike-1',
    componentId: 'bike-1_rear_wheel',
    property: 'rotation',
    frame: 30,
    value: 360,
  });
  // Set the pedal crank rotation to 0 degrees at frame 0
  const crankStart = run(wheel.project, 'set_keyframe', {
    objectId: 'bike-1',
    componentId: 'bike-1_pedal_crank',
    property: 'rotation',
    frame: 0,
    value: 0,
  });
  // Set the pedal crank rotation to 360 degrees at frame 30 (one full spin)
  const crank = run(crankStart.project, 'set_keyframe', {
    objectId: 'bike-1',
    componentId: 'bike-1_pedal_crank',
    property: 'rotation',
    frame: 30,
    value: 360,
  });
  // Preview the animation at frame 15 only (halfway through the spin)
  const preview = run(crank.project, 'preview_animation', {
    startFrame: 15,
    endFrame: 15,
    stepFrames: 1,
  });
  // Get the bicycle object from the preview sample
  const displayed = preview.result.samples[0].objects[0];
  // Helper function: find a component by its suffix in the displayed bicycle object
  const component = (suffix) =>
    displayed.components.find((item) => item.id === `bike-1_${suffix}`);

  // Check that the first anchor on the bicycle is called 'seat'
  assert.equal(crank.project.objects[0].anchors[0].id, 'seat');
  // Check that at frame 15 (halfway), the rear wheel has rotated 180 degrees
  assert.equal(component('rear_wheel').rotation, 180);
  // Check that at frame 15, the pedal crank has also rotated 180 degrees
  assert.equal(component('pedal_crank').rotation, 180);
  // Check that the left pedal is attached to the crank (correct parent relationship)
  assert.equal(component('pedal_left').parentId, 'bike-1_pedal_crank');
  // Check that the right pedal is also attached to the crank
  assert.equal(component('pedal_right').parentId, 'bike-1_pedal_crank');
  // Check that the rear wheel's second keyframe (at frame 30) has value 360 after a save/load cycle
  assert.equal(
    parseProject(JSON.stringify(crank.project)).objects[0].components
      .find((item) => item.id === 'bike-1_rear_wheel')
      .keyframes.rotation[1].value,
    360,
  );
});

// Test: attaching a character to a bicycle seat, then animating the bike and verifying the character follows correctly
test('attachments follow animated parent transforms and preserve their initial pose', () => {
  // Create a bicycle template
  const bike = run(createProject([], 'Attachment'), 'create_template', {
    id: 'bike-1',
    templateId: 'bicycle',
    x: 400,
    y: 300,
  });
  // Add a character (a boy) near the bicycle seat position
  const boy = run(bike.project, 'add_character', {
    id: 'boy-1',
    x: 430,
    y: 270,
    name: 'Boy',
  });
  // Attach the boy character to the bike's 'seat' anchor point
  const attached = run(boy.project, 'attach_object', {
    // The object to attach (the boy)
    objectId: 'boy-1',
    // The parent object to attach to (the bike)
    parentId: 'bike-1',
    // The specific anchor on the bike where the boy will sit
    anchorId: 'seat',
  });
  // Set the bike's x position at frame 0 to 400 (the starting position)
  const startX = run(attached.project, 'set_keyframe', {
    objectId: 'bike-1',
    property: 'x',
    frame: 0,
    value: 400,
  });
  // Set the bike's x position at frame 30 to 700 (the bike moves 300 pixels to the right)
  const moved = run(startX.project, 'set_keyframe', {
    objectId: 'bike-1',
    property: 'x',
    frame: 30,
    value: 700,
  });
  // Set the bike's rotation to 0 degrees at frame 0 (starting upright)
  const startRotation = run(moved.project, 'set_keyframe', {
    objectId: 'bike-1',
    property: 'rotation',
    frame: 0,
    value: 0,
  });
  // Set the bike's rotation to 90 degrees at frame 30 (tilted)
  const rotated = run(startRotation.project, 'set_keyframe', {
    objectId: 'bike-1',
    property: 'rotation',
    frame: 30,
    value: 90,
  });
  // Set the bike's horizontal scale to 1 (normal size) at frame 0
  const startScale = run(rotated.project, 'set_keyframe', {
    objectId: 'bike-1',
    property: 'scaleX',
    frame: 0,
    value: 1,
  });
  // Set the bike's horizontal scale to 2 (double wide) at frame 30
  const scaled = run(startScale.project, 'set_keyframe', {
    objectId: 'bike-1',
    property: 'scaleX',
    frame: 30,
    value: 2,
  });
  // Preview the animation at frame 0 and frame 30 to check where the boy ends up
  const preview = run(scaled.project, 'preview_animation', {
    startFrame: 0,
    endFrame: 30,
    // Step by 30 frames so we get exactly 2 samples: frame 0 and frame 30
    stepFrames: 30,
  });
  // Get the boy character from the first sample (frame 0)
  const frameZeroBoy = preview.result.samples[0].objects.find(
    (object) => object.id === 'boy-1',
  );
  // Get the boy character from the second sample (frame 30, after the bike moved)
  const movedBoy = preview.result.samples[1].objects.find(
    (object) => object.id === 'boy-1',
  );

  // Check that the boy starts at x=430 at frame 0
  assert.equal(frameZeroBoy.x, 430);
  // Check that the boy starts at y=270 at frame 0
  assert.equal(frameZeroBoy.y, 270);
  // Check that after the bike moves right, the boy's x is approximately 730 (allowing tiny floating point error)
  assert.ok(Math.abs(movedBoy.x - 730) < 0.0001);
  // Check that after the bike rotates, the boy's y is approximately 360
  assert.ok(Math.abs(movedBoy.y - 360) < 0.0001);
  // Check that the boy's rotation matches the bike's rotation (90 degrees)
  assert.equal(movedBoy.rotation, 90);
  // Check that the boy's horizontal scale matches the bike's scale (approximately 2)
  assert.ok(Math.abs(movedBoy.scaleX - 2) < 0.0001);
  // Run the validate_relationships tool and check that all parent/child relationships are still valid
  assert.equal(
    run(scaled.project, 'validate_relationships', {}).result.valid,
    true,
  );
});

// Test: attachment operations that are invalid (bad anchor, cycles, animated parent deletion, animated detach) must all fail safely
test('attachments reject invalid anchors, cycles, unsafe deletion, and unsafe detaching', () => {
  // Create a bicycle template
  const bike = run(createProject([], 'Relationships'), 'create_template', {
    id: 'bike-1',
    templateId: 'bicycle',
    x: 400,
    y: 300,
  });
  // Add a boy character to the project
  const boy = run(bike.project, 'add_character', {
    id: 'boy-1',
    x: 430,
    y: 270,
    name: 'Boy',
  });
  // Try to attach the boy to an anchor called 'hand' that doesn't exist on the bike
  const noAnchor = executeAnimationTool(boy.project, 'attach_object', {
    objectId: 'boy-1',
    parentId: 'bike-1',
    // 'hand' is not a valid anchor on the bicycle
    anchorId: 'hand',
  });
  // Attach the boy to the valid 'seat' anchor
  const attached = run(boy.project, 'attach_object', {
    objectId: 'boy-1',
    parentId: 'bike-1',
    anchorId: 'seat',
  });
  // Try to delete the bike while the boy is still attached to it
  const deleteParent = executeAnimationTool(attached.project, 'delete_object', {
    // The bike cannot be deleted while something is attached to it
    objectId: 'bike-1',
  });
  // Add a keyframe to the boy's x property while he is attached (he should not be independently animated)
  const movingBoy = run(attached.project, 'set_keyframe', {
    objectId: 'boy-1',
    property: 'x',
    frame: 10,
    value: 5,
  });
  // Try to detach the boy at frame 10, but he has keyframes on his own x — this should be rejected
  const detachAnimated = executeAnimationTool(
    movingBoy.project,
    'detach_object',
    { objectId: 'boy-1', frame: 10 },
  );
  // Define a custom anchor point on the boy so the bike can try to attach to him
  const withAnchor = run(attached.project, 'define_anchor', {
    objectId: 'boy-1',
    anchorId: 'origin',
    x: 0,
    y: 0,
  });
  // Try to attach the bike to the boy (which is already attached to the bike) — this would create a cycle
  const cycle = executeAnimationTool(withAnchor.project, 'attach_object', {
    // Attaching the bike back to the boy who is already on the bike creates a loop
    objectId: 'bike-1',
    parentId: 'boy-1',
    anchorId: 'origin',
  });
  // Correctly detach the boy from the bike (no keyframes on boy, so this should work)
  const detached = run(attached.project, 'detach_object', {
    objectId: 'boy-1',
  });

  // Check that attaching to a non-existent anchor was rejected
  assert.equal(noAnchor.ok, false);
  // Check that the error message mentions 'no anchor'
  assert.match(noAnchor.error.message, /no anchor/i);
  // Check that deleting the parent while something is attached was rejected
  assert.equal(deleteParent.ok, false);
  // Check that the error message tells you to detach first
  assert.match(deleteParent.error.message, /detach them first/i);
  // Check that detaching an object that has its own keyframes was rejected
  assert.equal(detachAnimated.ok, false);
  // Check that the error message mentions 'keyframes'
  assert.match(detachAnimated.error.message, /keyframes/i);
  // Check that creating a parent cycle was rejected
  assert.equal(cycle.ok, false);
  // Check that the error message mentions 'cycles'
  assert.match(cycle.error.message, /cycles/i);
  // Check that after a successful detach, the boy no longer has an attachment property
  assert.equal(detached.project.objects[1].attachment, undefined);
  // Check that the boy's x position is back to his original position (430)
  assert.equal(detached.project.objects[1].x, 430);
  // Check that the boy's y position is back to his original position (270)
  assert.equal(detached.project.objects[1].y, 270);
});

test('gesture sequence tool applies editable keys and rejects conflicts without mutating the source project', () => {
  const original = projectWithCharacter();
  const before = structuredClone(original);
  const applied = executeAnimationTool(original, 'apply_character_gesture_sequence', {
    characterId: 'character-1',
    startFrame: 10,
    gestures: [
      { gesture: 'raise-arms', durationFrames: 12, intensity: 0.8, easing: 'ease-out' },
      { gesture: 'lower-arms', durationFrames: 12, intensity: 0.8, easing: 'ease-in-out' },
    ],
  });
  assert.equal(applied.ok, true);
  assert.ok(applied.result.keyframeCount > 0);
  assert.equal(applied.project.objects[0].parts.some((part) => part.keyframes?.rotation?.length), true);
  const conflicting = executeAnimationTool(original, 'apply_character_gesture_sequence', {
    characterId: 'character-1',
    startFrame: 10,
    gestures: [
      { gesture: 'nod', startFrame: 10, durationFrames: 20 },
      { gesture: 'shake-head', startFrame: 15, durationFrames: 20 },
    ],
  });
  assert.equal(conflicting.ok, false);
  assert.match(conflicting.error.message, /conflicts on torso/);
  assert.deepEqual(original, before);
});

test('facial expression tool animates the existing face rig, synchronizes body poses, and round-trips', () => {
  const original = projectWithCharacter();
  const applied = executeAnimationTool(original, 'apply_character_expression', {
    characterId: 'character-1',
    expression: 'happy',
    startFrame: 10,
    durationFrames: 15,
    easing: 'ease-in-out',
    syncBodyPose: true,
  });
  assert.equal(applied.ok, true);
  assert.equal(applied.result.bodyPose, 'excited');
  assert.ok(applied.result.keyframeCount > 0);
  const character = applied.project.objects[0];
  assert.ok(character.parts.find((part) => part.id.endsWith('_left-eyebrow')).keyframes.rotation.length > 0);
  assert.ok(character.parts.find((part) => part.id.endsWith('_left-eye')).keyframes.scaleY.length > 0);
  assert.ok(character.parts.find((part) => part.id.endsWith('_mouth')).keyframes.scaleX.length > 0);
  assert.ok(character.parts.find((part) => part.id.endsWith('_torso')).keyframes.rotation.length > 0);
  const restored = parseProject(JSON.stringify(applied.project));
  assert.deepEqual(restored, applied.project);

  const beforeInvalid = structuredClone(applied.project);
  const conflict = executeAnimationTool(applied.project, 'apply_character_expression', {
    characterId: 'character-1',
    expression: 'angry',
    startFrame: 20,
    durationFrames: 10,
  });
  assert.equal(conflict.ok, false);
  assert.match(conflict.error.message, /overlaps/i);
  assert.deepEqual(applied.project, beforeInvalid);
});

test('emotion sequence tool applies timed synchronized transitions and rolls back conflicts', () => {
  const original = projectWithCharacter();
  const result = executeAnimationTool(original, 'apply_character_emotion_sequence', {
    characterId: 'character-1',
    startFrame: 15,
    emotions: [
      { expression: 'happy', durationFrames: 15, holdFrames: 6, easing: 'ease-out' },
      { expression: 'sad', durationFrames: 24, syncBodyPose: true },
    ],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.result.steps.map(({ startFrame, endFrame }) => [startFrame, endFrame]), [[15, 30], [36, 60]]);
  assert.ok(result.project.objects[0].parts.find((part) => part.id.endsWith('_head')).keyframes.rotation.length > 0);
  const beforeConflict = structuredClone(result.project);
  const conflict = executeAnimationTool(result.project, 'apply_character_emotion_sequence', {
    characterId: 'character-1',
    startFrame: 25,
    emotions: [{ expression: 'angry', durationFrames: 18, syncBodyPose: true }],
  });
  assert.equal(conflict.ok, false);
  assert.match(conflict.error.message, /overlaps/i);
  assert.deepEqual(result.project, beforeConflict);
  const replacement = executeAnimationTool(result.project, 'apply_character_emotion_sequence', {
    characterId: 'character-1',
    startFrame: 25,
    replaceExisting: true,
    emotions: [{ expression: 'angry', durationFrames: 18, syncBodyPose: true }],
  });
  assert.equal(replacement.ok, true);
  assert.ok(replacement.result.replacedKeyframes > 0);
});

test('paired interaction tool exposes hug as a validated editable two-character action', () => {
  const original = createProject([
    createCharacter('hugger-1', 400, 300, 'Actor'),
    createCharacter('hugger-2', 520, 300, 'Friend'),
  ], 'Hug interaction', 10);
  const result = executeAnimationTool(original, 'apply_character_interaction', {
    firstCharacterId: 'hugger-1',
    secondCharacterId: 'hugger-2',
    interaction: 'hug',
    startFrame: 30,
    durationFrames: 60,
    firstArmDepth: 'front',
    secondArmDepth: 'front',
  });

  assert.equal(result.ok, true);
  assert.equal(result.result.interaction, 'hug');
  assert.equal(result.project.objects.length, 2);
  assert.ok(result.project.objects.every((character) => character.keyframes?.x?.length >= 2));
  assert.ok(result.project.objects.every((character) =>
    character.parts.some((part) => part.id.endsWith('-upper-arm') && part.keyframes?.rotation?.length)));
  assert.deepEqual(original.objects.map((character) => character.parts.some((part) => part.keyframes)), [false, false]);
});

test('camera tools persist independent framing keyframes without changing objects', () => {
  const original = projectWithCharacter();
  const framed = run(original, 'set_camera', {
    x: 400,
    y: 300,
    zoom: 1.5,
  });
  const animated = run(framed.project, 'set_camera_keyframe', {
    property: 'zoom',
    frame: 60,
    value: 2,
    easing: 'ease-in-out',
  });
  const invalid = executeAnimationTool(animated.project, 'set_camera', {
    x: 400,
    y: 300,
    zoom: 6,
  });
  const shortened = executeAnimationTool(
    animated.project,
    'set_scene_duration',
    { durationSeconds: 1.5 },
  );

  assert.equal(original.camera, undefined);
  assert.equal(framed.project.camera.x, 400);
  assert.equal(framed.project.camera.zoom, 1.5);
  assert.deepEqual(animated.project.camera.keyframes.zoom, [
    { frame: 60, value: 2, easing: 'ease-in-out' },
  ]);
  assert.equal(animated.project.objects[0].x, original.objects[0].x);
  assert.equal(invalid.ok, false);
  assert.match(invalid.error.message, /less than or equal to 5/);
  assert.equal(shortened.ok, false);
  assert.match(shortened.error.message, /camera zoom keyframes/);
});
