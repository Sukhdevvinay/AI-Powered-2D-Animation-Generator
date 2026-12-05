// Tests scene-quality diagnostics against character rigs, animation, images,
// assemblies, paths, layering, and representative park-and-rider compositions.
// Import the strict assertion library from Node.js for validating conditions.
import assert from 'node:assert/strict';
// Import the test runner module from Node.js.
import test from 'node:test';
// Import the character rig builder function.
import { createCharacter } from './character.js';
// Import the core animation tool dispatcher function.
import { executeAnimationTool } from './animationTools.js';
// Import functions to initialize a new project and parse JSON project strings.
import { createProject, parseProject } from './project.js';
// Import the scene quality diagnostic analyzer function.
import {
  analyzeCharacterTimeline,
  analyzeSceneQuality,
  analyzeSceneTimelineQuality,
} from './sceneQuality.js';
import { buildSceneRenderSequence } from './sceneRenderOrder.js';
// Import helper functions for object templates and the template registry.
import {
  // Function to instantiate an object instance from a registered template.
  createObjectFromTemplate,
  // Function to retrieve all registered object templates.
  getObjectTemplateRegistry,
// End of object template imports.
} from './objectTemplates.js';

// Unit test: Verify that a freshly created character rig has 16 properly connected skeletal joints and 0 quality warnings.
test('generated character rig has connected parent-child geometry', () => {
  // Create a test project containing a single default character rig.
  const project = createProject(
    // List of initial objects containing the character at position (500, 400).
    [createCharacter('character-1', 500, 400, 'Character')],
    // Project title.
    'Quality test',
  // Close createProject.
  );
  // Run scene quality analysis on the project.
  const quality = analyzeSceneQuality(project);

  // Assert that the scene quality is marked as valid (no critical issues).
  assert.equal(quality.valid, true, JSON.stringify(quality.warnings));
  // Assert that exactly 16 character joints were analyzed and validated.
  assert.equal(quality.rigJointCount, 16);
  // Assert that zero warning messages were produced.
  assert.equal(quality.warningCount, 0);
// End of test.
});

// Unit test: Verify that disconnected character parts and out-of-stage objects produce corresponding quality warnings.
test('scene quality identifies disconnected parts and out-of-stage objects', () => {
  // Create a character rig at position (500, 400).
  const character = createCharacter('character-1', 500, 400, 'Character');
  // Locate the character's head body part.
  const head = character.parts.find((part) => part.id.endsWith('_head'));
  // Intentionally offset the head shape horizontally to detach it from the neck joint.
  head.shapeOffsetX = 200;
  // Create a project containing the modified character and a rectangle extending past the stage boundary.
  const project = createProject(
    // Initial scene objects list.
    [
      // The character with the detached head.
      character,
      // A rectangle placed at x=1270 with width=30 (extends to x=1300, beyond 1280 canvas width).
      {
        // Unique ID for the rectangle.
        id: 'rectangle-1',
        // Object shape type is rectangle.
        type: 'rectangle',
        // Horizontal position near canvas right boundary.
        x: 1270,
        // Vertical position near top edge.
        y: 40,
        // Width of the rectangle.
        width: 30,
        // Height of the rectangle.
        height: 20,
        // Red fill color.
        fill: '#ff0000',
      // Close rectangle definition.
      },
    // Close objects array.
    ],
    // Project title.
    'Quality test',
  // Close createProject.
  );

  // Execute the scene quality analysis animation tool.
  const result = executeAnimationTool(project, 'analyze_scene_quality');
  // Assert that the tool executed successfully.
  assert.equal(result.ok, true, result.error?.message);
  // Assert that scene quality reports the scene as invalid due to defects.
  assert.equal(result.result.valid, false);
  // Verify that disconnected_character_part warning is present in results.
  assert.ok(
    // Search warnings array.
    result.result.warnings.some(
      // Match warning code for disconnected character part.
      (warning) => warning.code === 'disconnected_character_part',
    // Close some callback.
    ),
  // Close assert.ok.
  );
  // Verify that object_outside_stage warning is present in results.
  assert.ok(
    // Search warnings array.
    result.result.warnings.some(
      // Match warning code for object outside stage boundary.
      (warning) => warning.code === 'object_outside_stage',
    // Close some callback.
    ),
  // Close assert.ok.
  );
  // Assert that the character head's offset in the project was preserved.
  assert.equal(
    // Navigate to the head part in the first object.
    result.project.objects[0].parts.find((part) => part.id.endsWith('_head'))
      // Retrieve its shapeOffsetX property.
      .shapeOffsetX,
    // Expected value 200.
    200,
  // Close assert.equal.
  );
// End of test.
});

test('stage-boundary diagnostics report exact bounds and overflow on every edge', () => {
  const project = createProject(
    [
      {
        id: 'inside',
        type: 'rectangle',
        x: 0,
        y: 0,
        width: 20,
        height: 20,
        fill: '#336699',
      },
      {
        id: 'left',
        name: 'Left object',
        type: 'rectangle',
        x: -5,
        y: 20,
        width: 10,
        height: 10,
        fill: '#336699',
      },
      {
        id: 'top',
        type: 'rectangle',
        x: 20,
        y: -7,
        width: 10,
        height: 10,
        fill: '#336699',
      },
      {
        id: 'right',
        type: 'rectangle',
        x: 1275,
        y: 20,
        width: 10,
        height: 10,
        fill: '#336699',
      },
      {
        id: 'bottom',
        type: 'rectangle',
        x: 20,
        y: 715,
        width: 10,
        height: 10,
        fill: '#336699',
      },
      {
        id: 'rotated',
        type: 'assembly',
        x: 5,
        y: 5,
        rotation: 45,
        components: [
          {
            id: 'rotated_part',
            parentId: null,
            type: 'rectangle',
            x: 0,
            y: 0,
            rotation: 0,
            width: 20,
            height: 10,
            fill: '#336699',
          },
        ],
      },
    ],
    'Stage boundary diagnostics',
  );
  const warnings = analyzeSceneQuality(project).warnings.filter(
    (warning) => warning.code === 'object_outside_stage',
  );
  const byId = new Map(warnings.map((warning) => [warning.objectId, warning]));

  assert.equal(byId.has('inside'), false);
  assert.equal(byId.get('left').objectName, 'Left object');
  assert.deepEqual(byId.get('left').bounds, {
    left: -5,
    right: 5,
    top: 20,
    bottom: 30,
  });
  assert.deepEqual(byId.get('left').stage, { width: 1280, height: 720 });
  assert.deepEqual(byId.get('left').overflow, {
    left: 5,
    top: 0,
    right: 0,
    bottom: 0,
  });
  assert.deepEqual(byId.get('top').overflow, {
    left: 0,
    top: 7,
    right: 0,
    bottom: 0,
  });
  assert.deepEqual(byId.get('right').overflow, {
    left: 0,
    top: 0,
    right: 5,
    bottom: 0,
  });
  assert.deepEqual(byId.get('bottom').overflow, {
    left: 0,
    top: 0,
    right: 0,
    bottom: 5,
  });
  assert.ok(byId.get('rotated').bounds.left < 0);
  assert.ok(byId.get('rotated').bounds.top < 0);
  assert.match(byId.get('rotated').message, /bounds left=.*top=.*right=.*bottom=/);
});

test('stage bounds include template origins and nested assembly component offsets', () => {
  const misplacedBackdrop = createObjectFromTemplate(
    'park-backdrop',
    'misplaced-backdrop',
    0,
    0,
  );
  const centeredBackdrop = createObjectFromTemplate(
    'park-backdrop',
    'centered-backdrop',
    640,
    360,
  );
  const nestedAssembly = {
    id: 'nested',
    type: 'assembly',
    x: 100,
    y: 100,
    rotation: 0,
    components: [
      {
        id: 'nested_parent',
        parentId: null,
        type: 'rectangle',
        x: 10,
        y: 20,
        rotation: 0,
        width: 10,
        height: 10,
        fill: '#336699',
      },
      {
        id: 'nested_child',
        parentId: 'nested_parent',
        type: 'circle',
        x: 5,
        y: 0,
        rotation: 0,
        radius: 5,
        fill: '#336699',
      },
    ],
  };
  const project = createProject(
    [misplacedBackdrop, centeredBackdrop, nestedAssembly],
    'Template and assembly bounds',
  );
  const warnings = analyzeSceneQuality(project).warnings.filter(
    (warning) => warning.code === 'object_outside_stage',
  );
  const byId = new Map(warnings.map((warning) => [warning.objectId, warning]));

  assert.deepEqual(byId.get('misplaced-backdrop').bounds, {
    left: -640,
    right: 640,
    top: -360,
    bottom: 360,
  });
  assert.deepEqual(byId.get('misplaced-backdrop').overflow, {
    left: 640,
    top: 360,
    right: 0,
    bottom: 0,
  });
  assert.equal(byId.has('centered-backdrop'), false);
  assert.equal(byId.has('nested'), false);
});

// Unit test: Verify that imported artwork images outside stage boundaries trigger out-of-stage warnings.
test('scene quality includes imported artwork in stage-bound checks', () => {
  // Define an imported SVG image asset object.
  const asset = {
    // Unique asset ID.
    id: 'asset-1',
    // Asset file name.
    name: 'art.svg',
    // MIME type for SVG vector image.
    mimeType: 'image/svg+xml',
    // Base64 data URL representing an SVG image.
    dataUrl: `data:image/svg+xml;base64,${Buffer.from(
      // Minimal SVG string with 30 width and 20 height.
      '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>',
    // Convert buffer to base64 string.
    ).toString('base64')}`,
    // Intrinsic width of image.
    width: 30,
    // Intrinsic height of image.
    height: 20,
  // Close asset definition.
  };
  // Create a project containing an image object referencing the asset.
  const project = createProject(
    // Scene objects list.
    [
      // Image object placed at x=1270 with width=30 (extends beyond 1280 stage edge).
      {
        // Unique object ID.
        id: 'image-1',
        // Shape type is image.
        type: 'image',
        // Reference to the imported asset ID.
        assetId: asset.id,
        // Horizontal position.
        x: 1270,
        // Vertical position.
        y: 40,
        // Display width.
        width: 30,
        // Display height.
        height: 20,
      // Close image object.
      },
    // Close objects array.
    ],
    // Project title.
    'Quality test',
    // Project duration in seconds.
    10,
    // Project imported assets list.
    [asset],
  // Close createProject.
  );

  // Run scene quality analysis on the project.
  const quality = analyzeSceneQuality(project);

  // Assert that an object_outside_stage warning was flagged for the image.
  assert.ok(
    // Search warnings array.
    quality.warnings.some(
      // Match object outside stage warning code.
      (warning) => warning.code === 'object_outside_stage',
    // Close some callback.
    ),
  // Close assert.ok.
  );
// End of test.
});

// Unit test: Verify that image boundary calculations properly account for custom origin offset points.
test('scene quality evaluates images around their normalized origin points', () => {
  // Define an imported image asset with 30x20 dimensions.
  const asset = {
    // Unique asset ID.
    id: 'asset-origin',
    // Asset file name.
    name: 'origin.svg',
    // Image MIME type.
    mimeType: 'image/svg+xml',
    // Data URL with base64 encoded SVG content.
    dataUrl: `data:image/svg+xml;base64,${Buffer.from(
      // Minimal empty SVG element.
      '<svg xmlns="http://www.w3.org/2000/svg" width="30" height="20"/>',
    // Convert buffer to base64.
    ).toString('base64')}`,
    // Asset width.
    width: 30,
    // Asset height.
    height: 20,
  // Close asset definition.
  };
  // Create project with image located at right edge but with right-aligned origin (originX=1).
  const project = createProject(
    // Scene objects array.
    [
      // Image placed at x=1280 with originX=1, so its entire bounds span [1250, 1280] inside stage.
      {
        // Object ID.
        id: 'image-origin',
        // Type image.
        type: 'image',
        // Linked asset ID.
        assetId: asset.id,
        // Position x at canvas right edge.
        x: 1280,
        // Position y at canvas center.
        y: 360,
        // Display width.
        width: 30,
        // Display height.
        height: 20,
        // Horizontal origin at right edge (1.0).
        originX: 1,
        // Vertical origin at center (0.5).
        originY: 0.5,
      // Close image object.
      },
    // Close objects array.
    ],
    // Project title.
    'Quality test',
    // Duration in seconds.
    10,
    // Asset library array.
    [asset],
  // Close createProject.
  );

  // Assert that zero warnings were generated because bounds are within stage.
  assert.equal(analyzeSceneQuality(project).warningCount, 0);
// End of test.
});

// Unit test: Verify that character joint offsets remain intact after JSON serialization and parsing.
test('character joint offsets persist through project serialization', () => {
  // Create a project with a character rig.
  const project = createProject(
    // Character at position (500, 400).
    [createCharacter('character-1', 500, 400, 'Character')],
    // Project title.
    'Quality test',
  // Close createProject.
  );
  // Serialize project to JSON and deserialize back to test persistence.
  const restored = parseProject(JSON.stringify(project));
  // Find head body part in the restored character rig.
  const head = restored.objects[0].parts.find((part) =>
    // Match head part ID.
    part.id.endsWith('_head'),
  // Close find callback.
  );

  // Assert that vertical shape offset is preserved as -35.
  assert.equal(head.shapeOffsetY, -35);
  // Assert that restored project passes quality validation.
  assert.equal(analyzeSceneQuality(restored).valid, true);
// End of test.
});

// Unit test: Verify that scene quality diagnostics evaluate animated object transforms at specified frames.
test('scene quality evaluates animated transforms at the requested frame', () => {
  // Create a project with a rectangle starting at (10, 10).
  const project = createProject(
    // Scene objects array.
    [
      // Small rectangle object.
      {
        // Unique ID.
        id: 'rectangle-1',
        // Type rectangle.
        type: 'rectangle',
        // Start position x inside stage.
        x: 10,
        // Start position y inside stage.
        y: 10,
        // Width of rectangle.
        width: 20,
        // Height of rectangle.
        height: 20,
        // Red fill color.
        fill: '#ff0000',
      // Close rectangle object.
      },
    // Close objects array.
    ],
    // Project title.
    'Quality test',
  // Close createProject.
  );
  // Set initial position keyframe at frame 0 (x=10).
  const startingKey = executeAnimationTool(project, 'set_keyframe', {
    // Target rectangle ID.
    objectId: 'rectangle-1',
    // Keyframe property x.
    property: 'x',
    // Frame 0.
    frame: 0,
    // Value 10.
    value: 10,
  // Close tool args.
  });
  // Assert that initial keyframe was applied successfully.
  assert.equal(startingKey.ok, true, startingKey.error?.message);
  // Set second position keyframe at frame 30 moving outside stage (x=1270).
  const keyed = executeAnimationTool(startingKey.project, 'set_keyframe', {
    // Target rectangle ID.
    objectId: 'rectangle-1',
    // Keyframe property x.
    property: 'x',
    // Frame 30.
    frame: 30,
    // Value 1270 (x+width = 1290, outside stage).
    value: 1270,
  // Close tool args.
  });
  // Assert that second keyframe was applied successfully.
  assert.equal(keyed.ok, true, keyed.error?.message);

  // Analyze scene quality at default frame 0.
  const initial = executeAnimationTool(
    // Pass animated project.
    keyed.project,
    // Tool name.
    'analyze_scene_quality',
  // Close executeAnimationTool.
  );
  // Analyze scene quality specifically evaluated at frame 30.
  const animated = executeAnimationTool(
    // Pass animated project.
    keyed.project,
    // Tool name.
    'analyze_scene_quality',
    // Evaluate at frame 30.
    { frame: 30 },
  // Close executeAnimationTool.
  );

  // Assert frame 0 analysis is valid because object is inside stage.
  assert.equal(initial.result.valid, true);
  // Assert analyzed frame number matches requested frame 30.
  assert.equal(animated.result.frame, 30);
  // Assert frame 30 analysis flags object_outside_stage warning.
  assert.ok(
    // Search warnings in frame 30 result.
    animated.result.warnings.some(
      // Check for object_outside_stage warning code.
      (warning) => warning.code === 'object_outside_stage',
    // Close some callback.
    ),
  // Close assert.ok.
  );
// End of test.
});

// Unit test: Overlap warnings remain geometric, while only explicit layer constraints are enforced.
test('scene quality reports overlap candidates and enforces explicit layer constraints', () => {
  const project = createProject(
    [
      {
        // Unique object ID.
        id: 'foreground-1',
        // Type rectangle.
        type: 'rectangle',
        // Position x.
        x: 200,
        // Position y.
        y: 100,
        // Rectangle width.
        width: 100,
        // Rectangle height.
        height: 100,
        // Red fill color.
        fill: '#ff0000',
        depthRole: 'foreground',
      },
      {
        id: 'background-1',
        type: 'rectangle',
        x: 210,
        y: 110,
        width: 100,
        height: 100,
        fill: '#00ff00',
        depthRole: 'background',
      },
    // Close objects array.
    ],
    'Layer check',
  );
  const unconstrained = analyzeSceneQuality(project);

  assert.ok(
    unconstrained.warnings.some(
      (warning) => warning.code === 'object_overlap_candidate',
    ),
  );
  assert.equal(
    unconstrained.warnings.some((warning) =>
      warning.code.includes('layer_order'),
    ),
    false,
  );

  const validConstraint = executeAnimationTool(project, 'analyze_scene_quality', {
    layerConstraints: [
      { behindObjectId: 'foreground-1', inFrontOfObjectId: 'background-1' },
    ],
  });
  assert.equal(validConstraint.ok, true, validConstraint.error?.message);
  assert.equal(
    validConstraint.result.warnings.some((warning) =>
      warning.code.includes('layer_order'),
    ),
    false,
  );

  const constrained = executeAnimationTool(project, 'analyze_scene_quality', {
    layerConstraints: [
      { behindObjectId: 'background-1', inFrontOfObjectId: 'foreground-1' },
    ],
  });
  assert.equal(constrained.ok, true, constrained.error?.message);
  const violation = constrained.result.warnings.find(
    (warning) => warning.code === 'layer_order_constraint_violated',
  );
  assert.equal(violation.objectId, 'background-1');
  assert.equal(violation.relatedObjectId, 'foreground-1');
  assert.match(violation.message, /must be behind/);
});

test('scene quality allows path-in-front-of-tree and character-behind-prop compositions', () => {
  const tree = createObjectFromTemplate('tree', 'tree1', 640, 540);
  tree.depthRole = 'midground';
  const path = createObjectFromTemplate('park-path-curve', 'parkPath', 640, 540);
  path.depthRole = 'background';
  const character = createCharacter('character1', 860, 430, 'Character');
  character.depthRole = 'foreground';
  const prop = {
    id: 'foreground-prop',
    type: 'rectangle',
    x: 850,
    y: 400,
    width: 110,
    height: 140,
    fill: '#336699',
    depthRole: 'background',
  };
  const project = createProject(
    [tree, path, character, prop],
    'Contextual layers',
  );
  const quality = analyzeSceneQuality(project);

  assert.equal(
    quality.warnings.some((warning) => warning.code.includes('layer_order')),
    false,
  );
  assert.equal(
    quality.warnings.some(
      (warning) => warning.code === 'character_obscures_prop',
    ),
    false,
  );
});

test('scene layer ordering is independent in each scene and overlapping layers remain reviewable', () => {
  const back = {
    id: 'back',
    type: 'rectangle',
    x: 100,
    y: 100,
    width: 100,
    height: 100,
    fill: '#336699',
    depthRole: 'background',
  };
  const front = {
    id: 'front',
    type: 'rectangle',
    x: 110,
    y: 110,
    width: 100,
    height: 100,
    fill: '#993366',
    depthRole: 'foreground',
  };
  const firstScene = analyzeSceneQuality(
    createProject([back, front], 'Scene one'),
  );
  const secondScene = analyzeSceneQuality(
    createProject([front, back], 'Scene two'),
  );

  for (const result of [firstScene, secondScene]) {
    assert.ok(
      result.warnings.some(
        (warning) => warning.code === 'object_overlap_candidate',
      ),
    );
    assert.equal(
      result.warnings.some((warning) => warning.code.includes('layer_order')),
      false,
    );
  }
});

test('editor and storyboard rendering follow object order instead of depthRole grouping', () => {
  const lower = { id: 'lower', type: 'rectangle', depthRole: 'foreground' };
  const character = {
    id: 'character',
    type: 'character',
    parts: [
      { id: 'body', parentId: null },
      { id: 'arm-behind', parentId: 'body', depthOrder: 'behind' },
    ],
  };
  const backgroundHintedTop = {
    id: 'background-hinted-top',
    type: 'rectangle',
    depthRole: 'background',
  };

  const sequence = buildSceneRenderSequence([
    lower,
    character,
    backgroundHintedTop,
  ]);
  assert.deepEqual(
    sequence.map(({ kind, object, character: owner, part }) =>
      kind === 'arm' ? `arm:${owner.id}:${part.id}` : object.id,
    ),
    ['lower', 'arm:character:arm-behind', 'character', 'background-hinted-top'],
  );
});

test('layer-order constraints reject missing or self-referential object pairs', () => {
  const project = createProject(
    [{ id: 'only', type: 'rectangle', x: 20, y: 20, width: 20, height: 20 }],
    'Invalid layer constraints',
  );
  const result = analyzeSceneQuality(project, 0, {
    layerConstraints: [
      { behindObjectId: 'missing', inFrontOfObjectId: 'only' },
      { behindObjectId: 'only', inFrontOfObjectId: 'only' },
    ],
  });

  assert.equal(
    result.warnings.filter(
      (warning) => warning.code === 'invalid_layer_order_constraint',
    ).length,
    2,
  );
});

// Unit test: Verify that composition analysis detects character spacing and geometric path clearance.
test('scene composition flags crowded characters and geometric path conflicts', () => {
  // Create curved path object from template at center stage.
  const path = createObjectFromTemplate(
    // Template ID.
    'park-path-curve',
    // Object ID.
    'park-path',
    // Position x.
    640,
    // Position y.
    360,
  // Close createObjectFromTemplate.
  );
  // Set descriptive name.
  path.name = 'Curved Park Path';
  // Create bench object directly overlapping the path center.
  const bench = createObjectFromTemplate('bench', 'bench-1', 640, 360);
  // Set descriptive name.
  bench.name = 'Wooden Bench';
  // Create first character placed immediately next to center.
  const firstCharacter = createCharacter(
    // Character ID.
    'character-1',
    // Position x.
    620,
    // Position y.
    360,
    // Display name.
    'Character One',
  // Close createCharacter.
  );
  // Create second character placed only 30 pixels away (crowding first character and bench).
  const secondCharacter = createCharacter(
    // Character ID.
    'character-2',
    // Position x.
    650,
    // Position y.
    360,
    // Display name.
    'Character Two',
  // Close createCharacter.
  );
  // Analyze scene composition quality at frame 0.
  const quality = analyzeSceneQuality(
    // Create project with all crowded objects.
    createProject(
      // List of scene objects.
      [path, bench, firstCharacter, secondCharacter],
      // Project title.
      'Crowded park',
    // Close createProject.
    ),
    // Frame 0.
    0,
    // Options: skip generic overlap candidates to focus on compositional rules.
    { includeOverlapCandidates: false },
  // Close analyzeSceneQuality.
  );

  // Assert that insufficient character spacing is flagged.
  assert.ok(
    // Search warnings.
    quality.warnings.some((warning) => warning.code === 'character_spacing'),
  // Close assert.ok.
  );
  // Assert that prop/character blocking the path clearance is flagged.
  assert.ok(
    // Search warnings.
    quality.warnings.some((warning) => warning.code === 'path_clearance'),
  // Close assert.ok.
  );
// End of test.
});

test('character timeline diagnostics distinguish static and animated characters', () => {
  const staticCharacter = createCharacter('static', 400, 350, 'Static');
  const movingCharacter = createCharacter('moving', 700, 350, 'Moving');
  const project = createProject(
    [staticCharacter, movingCharacter],
    'Character timeline',
  );
  const report = analyzeCharacterTimeline(project);
  assert.equal(report.characterCount, 2);
  assert.equal(report.animatedCharacterCount, 0);
  assert.equal(
    report.characters.find((character) => character.id === 'static').timelineAnimated,
    false,
  );

  const firstSet = executeAnimationTool(
    project,
    'set_keyframe',
    { objectId: 'moving', property: 'x', frame: 0, value: 700 },
  );
  const secondSet = executeAnimationTool(
    firstSet.project,
    'set_keyframe',
    { objectId: 'moving', property: 'x', frame: 30, value: 900 },
  );
  const animatedReport = analyzeCharacterTimeline(secondSet.project);
  assert.equal(animatedReport.animatedCharacterCount, 1);
  assert.equal(
    animatedReport.characters.find((character) => character.id === 'moving')
      .timelineAnimated,
    true,
  );
});

test('character spacing uses transformed silhouette bounds and an inclusive 32px threshold', () => {
  const warningAt = (separation, { rotation = 0, scaleX = 1 } = {}) => {
    const first = createCharacter('first', 400, 350, 'First');
    first.rotation = rotation;
    first.scaleX = scaleX;
    const second = createCharacter(
      'second',
      400 + separation,
      350,
      'Second',
    );
    const quality = analyzeSceneQuality(
      createProject([first, second], 'Character spacing'),
      0,
      { includeOverlapCandidates: false },
    );
    return quality.warnings.find(
      (warning) => warning.code === 'character_spacing',
    );
  };

  assert.equal(warningAt(121.57), undefined);
  assert.equal(warningAt(132), undefined);
  assert.equal(warningAt(137.57), undefined);
  assert.equal(warningAt(137.56), undefined);

  const insufficient = warningAt(121.56);
  assert.equal(insufficient.measuredClearancePx, 31.99);
  assert.equal(insufficient.requiredClearancePx, 32);

  const nearThreshold = warningAt(120.7);
  assert.ok(nearThreshold);
  assert.equal(nearThreshold.measuredClearancePx, 31.13);
  assert.equal(nearThreshold.requiredClearancePx, 32);

  const overlapping = warningAt(80);
  assert.equal(overlapping.measuredClearancePx, 0);

  assert.ok(warningAt(122, { rotation: 90 }));
  assert.ok(warningAt(122, { scaleX: 2 }));
});

test('scene timeline quality reports character clearance conflicts during motion', () => {
  let project = createProject(
    [
      createCharacter('boy', 300, 350, 'Boy'),
      createCharacter('girl', 700, 350, 'Girl'),
    ],
    'Moving character spacing',
    2,
  );
  for (const [frame, value] of [
    [0, 300],
    [60, 620],
  ]) {
    const result = executeAnimationTool(project, 'set_keyframe', {
      objectId: 'boy',
      property: 'x',
      frame,
      value,
    });
    assert.equal(result.ok, true, result.error?.message);
    project = result.project;
  }

  const timeline = analyzeSceneTimelineQuality(project, {
    includeOverlapCandidates: false,
  });
  assert.equal(
    analyzeSceneQuality(project, 0, { includeOverlapCandidates: false }).warnings
      .some((warning) => warning.code === 'character_spacing'),
    false,
  );
  const spacingConflict = timeline.warnings.find(
    (warning) => warning.code === 'character_spacing',
  );
  assert.ok(spacingConflict);
  assert.ok(spacingConflict.frames.includes(60));
  assert.equal(spacingConflict.measuredClearancePx, 0);
});

// Unit test: Verify that well-spaced characters and clear pathways pass composition validation without warnings.
test('scene composition accepts separated characters and props clear of the path', () => {
  // Create curved path object at center.
  const path = createObjectFromTemplate(
    // Template ID.
    'park-path-curve',
    // Object ID.
    'park-path',
    // Position x.
    640,
    // Position y.
    360,
  // Close createObjectFromTemplate.
  );
  // Set descriptive name.
  path.name = 'Curved Park Path';
  // Create bench placed well below path at y=600.
  const bench = createObjectFromTemplate('bench', 'bench-1', 640, 600);
  // Set descriptive name.
  bench.name = 'Wooden Bench';
  // Create project with nicely separated characters on left and right sides.
  const project = createProject(
    // Scene objects list.
    [
      // Path object.
      path,
      // Bench object.
      bench,
      // Left character well separated at x=260.
      createCharacter('character-1', 260, 570, 'Character One'),
      // Right character well separated at x=1010.
      createCharacter('character-2', 1010, 570, 'Character Two'),
    // Close objects list.
    ],
    // Project title.
    'Balanced park',
  // Close createProject.
  );
  // Analyze scene quality.
  const quality = analyzeSceneQuality(project, 0, {
    // Exclude overlap candidate checks.
    includeOverlapCandidates: false,
  // Close options.
  });

  // Verify none of the spacing or path-clearance warnings were triggered.
  assert.equal(
    // Search warnings.
    quality.warnings.some((warning) =>
      // Check if warning code matches any clearance defect.
      [
        // Crowded character spacing code.
        'character_spacing',
        // Path obstruction code.
        'path_clearance',
      // Check inclusion.
      ].includes(warning.code),
    // Close some callback.
    ),
    // Must be false.
    false,
  // Close assert.equal.
  );
  // Assert depthRoleCounts for background is undefined (no background role explicitly set).
  assert.equal(quality.composition.depthRoleCounts.background, undefined);
  // Assert that object density calculation returns a positive value.
  assert.ok(quality.composition.objectDensityPer100kPixels > 0);
// End of test.
});

// Unit test: Verify that the natural park backdrop template contains distant trees and no urban skyscrapers.
test('natural park backdrops do not introduce an unrequested city skyline', () => {
  // Find the park-backdrop template in the template registry.
  const backdrop = getObjectTemplateRegistry().find(
    // Match template ID.
    (template) => template.id === 'park-backdrop',
  // Close find callback.
  );

  // Assert backdrop template exists.
  assert.ok(backdrop);
  // Assert backdrop has the 'nature' tag.
  assert.ok(backdrop.tags.includes('nature'));
  // Assert backdrop includes editable distant treeline part.
  assert.ok(backdrop.editableParts.some((part) => part.id === 'distant_treeline'));
  // Assert backdrop does NOT contain any building or skyline components.
  assert.equal(
    // Search editable parts for building in ID.
    backdrop.editableParts.some((part) => part.id.includes('building')),
    // Must be false.
    false,
  // Close assert.equal.
  );
// End of test.
});

// Unit test: Verify that curved path bounds are checked without imposing depth-role ordering.
test('curved park paths keep stroked geometry in bounds without role-based ordering', () => {
  // Create curved path object.
  const path = createObjectFromTemplate(
    // Template ID.
    'park-path-curve',
    // Object ID.
    'park-path',
    // Position x.
    640,
    // Position y.
    540,
  // Close createObjectFromTemplate.
  );
  // Set depth role to midground.
  path.depthRole = 'midground';
  // Create character standing on/near path.
  const character = createCharacter('character-1', 640, 500, 'Character');
  // Set depth role to foreground.
  character.depthRole = 'foreground';
  // Create project containing path followed by character.
  const project = createProject([path, character], 'Park composition');
  // Analyze quality of the composition.
  const quality = analyzeSceneQuality(project, 0, {
    // Exclude overlap candidate checks.
    includeOverlapCandidates: false,
  // Close options.
  });
  // Retrieve template metadata for the curved path.
  const pathMetadata = getObjectTemplateRegistry().find(
    // Match ID.
    ({ id }) => id === 'park-path-curve',
  // Close find callback.
  );

  // Assert component type is path.
  assert.equal(path.components[0].type, 'path');
  // Assert path is open (not closed loop).
  assert.equal(path.components[0].closed, false);
  // Assert stroke width matches road width (102 px).
  assert.equal(path.components[0].strokeWidth, 102);
  // Assert path curve spline has 18 control points.
  assert.equal(pathMetadata.editableParts[0].points.length, 18);
  // Assert path width spans across stage (>1100 px).
  assert.ok(pathMetadata.width > 1100);
  // Assert path height provides curve depth (>150 px).
  assert.ok(pathMetadata.height > 150);
  // Assert no out-of-stage warnings occur for the path.
  assert.equal(
    // Check for object_outside_stage warning.
    quality.warnings.some(
      // Match code.
      (warning) => warning.code === 'object_outside_stage',
    // Close some callback.
    ),
    // Must be false.
    false,
  // Close assert.equal.
  );
  // Depth roles do not impose an order on the actual scene stack.
  assert.equal(
    quality.warnings.some((warning) => warning.code.includes('layer_order')),
    false,
  );
// End of test.
});

// Unit test: Verify that assembly component connection warnings and layer depth roles survive JSON project serialization round trips.
test('assembly connection warnings and declared layer roles survive project round trips', () => {
  // Create tree assembly object at (400, 300).
  const assembly = createObjectFromTemplate('tree', 'tree-1', 400, 300);
  // Detach canopy component by moving it 100 pixels away from trunk.
  assembly.components.find((component) => component.id.endsWith('_canopy')).x = 500;
  // Assign midground depth role.
  assembly.depthRole = 'midground';
  // Create project containing the modified tree assembly.
  const project = createProject([assembly], 'Assembly quality');
  // Serialize project to JSON and deserialize back to verify state retention.
  const restored = parseProject(JSON.stringify(project));
  // Analyze scene quality on restored project.
  const result = analyzeSceneQuality(restored);

  // Assert depth role remains midground after reload.
  assert.equal(restored.objects[0].depthRole, 'midground');
  // Assert disconnected assembly component warning is detected.
  assert.ok(
    // Search warnings array.
    result.warnings.some(
      // Match warning code for detached assembly component.
      (warning) => warning.code === 'disconnected_assembly_component',
    // Close some callback.
    ),
  // Close assert.ok.
  );
// End of test.
});

test('assembly group transforms propagate to editable child bounds', () => {
  const assembly = {
    id: 'grouped-svg',
    type: 'assembly',
    name: 'Grouped SVG',
    x: 640,
    y: 360,
    components: [
      {
        id: 'grouped-svg_svg-root',
        type: 'group',
        parentId: null,
        x: 0,
        y: 0,
      },
      {
        id: 'grouped-svg_hair',
        type: 'group',
        parentId: 'grouped-svg_svg-root',
        x: 700,
        y: 0,
        rotation: 15,
      },
      {
        id: 'grouped-svg_lock',
        type: 'rectangle',
        parentId: 'grouped-svg_hair',
        x: 0,
        y: 0,
        width: 30,
        height: 20,
        fill: '#336699',
      },
    ],
  };
  const project = parseProject(JSON.stringify(createProject([assembly], 'Grouped SVG')));
  const quality = analyzeSceneQuality(project);

  assert.ok(
    quality.warnings.some(
      (warning) =>
        warning.code === 'object_outside_stage' &&
        warning.objectId === 'grouped-svg',
    ),
  );
  assert.equal(
    quality.warnings.some((warning) => warning.code === 'disconnected_assembly_component'),
    false,
  );
});

// Unit test: Verify that timeline quality analysis samples keyframes across time and flags sudden transform leaps.
test('timeline quality samples keyframes and reports fast transform jumps', () => {
  // Create project with a moving box that teleports 200 pixels in 1 frame.
  const project = createProject(
    // Scene objects list.
    [
      // Moving box object.
      {
        // Unique ID.
        id: 'moving-box',
        // Type rectangle.
        type: 'rectangle',
        // Start x.
        x: 100,
        // Start y.
        y: 100,
        // Box width.
        width: 30,
        // Box height.
        height: 30,
        // Red color.
        fill: '#ff0000',
        // Keyframes definition.
        keyframes: {
          // Horizontal animation track.
          x: [
            // Frame 0 at x=100.
            { frame: 0, value: 100 },
            // Frame 1 at x=300 (jump of 200 pixels in 1 frame).
            { frame: 1, value: 300 },
          // Close keyframe list.
          ],
        // Close keyframes object.
        },
      // Close box object.
      },
    // Close objects list.
    ],
    // Project title.
    'Timeline check',
  // Close createProject.
  );
  // Run scene quality analysis with timeline option enabled.
  const result = executeAnimationTool(project, 'analyze_scene_quality', {
    // Flag to enable full timeline sampling.
    timeline: true,
  // Close options.
  });

  // Assert tool execution succeeded.
  assert.equal(result.ok, true, result.error?.message);
  // Assert frame 1 was included in analyzed frames list.
  assert.ok(result.result.framesAnalyzed.includes(1));
  // Assert abrupt transform change warning was flagged.
  assert.ok(
    // Search warnings array.
    result.result.warnings.some(
      // Match abrupt transform change warning code.
      (warning) => warning.code === 'abrupt_transform_change',
    // Close some callback.
    ),
  // Close assert.ok.
  );
// End of test.
});

// Unit test: Verify that the scene quality analyzer gracefully handles arbitrary registered templates and custom attachments without crashing.
test('scene quality analyzer handles unrelated registered templates without prompt-specific rules', () => {
  // Create an indoor character rig.
  const roomCharacter = createCharacter('room-character', 280, 300, 'Room character');
  // Add a hand anchor point to character.
  roomCharacter.anchors = [{ id: 'hand', x: 20, y: -15 }];
  // Create a prop circle object attached to character's hand.
  const heldObject = {
    // Unique prop ID.
    id: 'room-prop',
    // Type circle.
    type: 'circle',
    // Position x.
    x: 300,
    // Position y.
    y: 285,
    // Circle radius.
    radius: 12,
    // Red fill.
    fill: '#ff0000',
    // Attachment link to character hand anchor.
    attachment: { parentId: 'room-character', anchorId: 'hand' },
  // Close prop definition.
  };
  // Create custom vehicle assembly object with body and wheels.
  const car = {
    // Assembly ID.
    id: 'car',
    // Type assembly.
    type: 'assembly',
    // Display name.
    name: 'Editable car',
    // Base position x.
    x: 500,
    // Base position y.
    y: 470,
    // Assembly child components.
    components: [
      // Car chassis body rectangle.
      {
        // Body ID.
        id: 'car-body',
        // Type rectangle.
        type: 'rectangle',
        // Root component parent ID.
        parentId: null,
        // Offset x.
        x: 0,
        // Offset y.
        y: 0,
        // Width.
        width: 160,
        // Height.
        height: 40,
        // Blue paint color.
        fill: '#3366cc',
      // Close body component.
      },
      // Left wheel circle.
      {
        // Left wheel ID.
        id: 'car-wheel-left',
        // Type circle.
        type: 'circle',
        // Child of car body.
        parentId: 'car-body',
        // Relative offset x.
        x: -50,
        // Relative offset y.
        y: 25,
        // Wheel radius.
        radius: 22,
        // Dark tire color.
        fill: '#333333',
      // Close left wheel component.
      },
      // Right wheel circle.
      {
        // Right wheel ID.
        id: 'car-wheel-right',
        // Type circle.
        type: 'circle',
        // Child of car body.
        parentId: 'car-body',
        // Relative offset x.
        x: 50,
        // Relative offset y.
        y: 25,
        // Wheel radius.
        radius: 22,
        // Dark tire color.
        fill: '#333333',
      // Close right wheel component.
      },
    // Close components array.
    ],
    // Keyframes moving car forward.
    keyframes: {
      // Horizontal coordinate track.
      x: [
        // Start keyframe at frame 0.
        { frame: 0, value: 500 },
        // End keyframe at frame 120.
        { frame: 120, value: 700 },
      // Close keyframes array.
      ],
    // Close keyframes object.
    },
  // Close car object.
  };
  // Define three distinct test scenes representing park, room, and vehicle scenarios.
  const scenes = [
    // Scene 1: Outdoor park with tree, cloud, and house templates.
    createProject(
      // Scene objects.
      [
        // Park tree.
        createObjectFromTemplate('tree', 'park-tree', 160, 400),
        // Sky cloud.
        createObjectFromTemplate('cloud', 'park-cloud', 400, 120),
        // Background house.
        createObjectFromTemplate('house', 'park-house', 800, 360),
      // Close objects.
      ],
      // Scene name.
      'Park',
    // Close scene 1.
    ),
    // Scene 2: Indoor room with table, chair, character, and held prop.
    createProject(
      // Scene objects.
      [
        // Room table.
        createObjectFromTemplate('table', 'room-table', 300, 420),
        // Room chair.
        createObjectFromTemplate('chair', 'room-chair', 300, 480),
        // Room character rig.
        roomCharacter,
        // Held item.
        heldObject,
      // Close objects.
      ],
      // Scene name.
      'Interacting room',
    // Close scene 2.
    ),
    // Scene 3: Road with animated car assembly.
    createProject(
      // Scene objects.
      [
        // Asphalt road rectangle.
        {
          // Object ID.
          id: 'road',
          // Type rectangle.
          type: 'rectangle',
          // Horizontal start.
          x: 0,
          // Vertical coordinate.
          y: 510,
          // Full stage width.
          width: 1280,
          // Road height.
          height: 100,
          // Dark asphalt color.
          fill: '#555555',
        // Close road object.
        },
        // Moving car assembly.
        car,
      // Close objects.
      ],
      // Scene name.
      'Moving vehicle',
    // Close scene 3.
    ),
  // Close scenes array.
  ];

  // Iterate over each scene and test quality analysis.
  for (const scene of scenes) {
    // Verify analyzer executes without throwing unexpected errors.
    assert.doesNotThrow(() => analyzeSceneQuality(scene));
    // Verify analyzer detects objects in each scene.
    assert.ok(analyzeSceneQuality(scene).objectCount > 0);
  // End of for loop.
  }
// End of test.
});

// Unit test: Comprehensive regression test ensuring a park scene with a bicycle, attached rider in riding pose, and animated wheels survives serialization and playback.
test('park and bicycle regression preserves an attached rider, riding pose, and editable motion after reload', () => {
  // Initialize base empty project lasting 8 seconds.
  let project = createProject([], 'Park rider regression', 8);
  // Helper function to execute tool calls sequentially and update working project reference.
  const run = (tool, args) => {
    // Run tool with arguments on current project state.
    const result = executeAnimationTool(project, tool, args);
    // Assert operation succeeded without error.
    assert.equal(result.ok, true, result.error?.message);
    // Update local project reference.
    project = result.project;
    // Return tool result object.
    return result;
  // End of run helper.
  };
  // Step 1: Create bicycle vehicle template at (350, 480).
  run('create_template', {
    // Bicycle ID.
    id: 'bike',
    // Template ID.
    templateId: 'bicycle',
    // Position x.
    x: 350,
    // Position y.
    y: 480,
  // Close args.
  });
  // Step 2: Create park tree template at (150, 430).
  run('create_template', {
    // Tree ID.
    id: 'park-tree',
    // Template ID.
    templateId: 'tree',
    // Position x.
    x: 150,
    // Position y.
    y: 430,
  // Close args.
  });
  // Step 3: Create park house template at (1000, 380).
  run('create_template', {
    // House ID.
    id: 'park-house',
    // Template ID.
    templateId: 'house',
    // Position x.
    x: 1000,
    // Position y.
    y: 380,
  // Close args.
  });
  // Step 4: Add asphalt roadway rectangle across canvas bottom.
  run('add_object', {
    // Road ID.
    id: 'park-road',
    // Type rectangle.
    type: 'rectangle',
    // Horizontal start at 0.
    x: 0,
    // Vertical position.
    y: 530,
    // Canvas width.
    width: 1280,
    // Road height.
    height: 100,
    // Gray fill color.
    fill: '#555555',
  // Close args.
  });
  // Step 5: Add rider character rig at bicycle seat position.
  run('add_character', {
    // Character ID.
    id: 'rider',
    // Position x.
    x: 350,
    // Position y.
    y: 420,
    // Display name.
    name: 'Rider',
  // Close args.
  });
  // Step 6: Attach rider to bicycle seat anchor.
  run('attach_object', {
    // Child object ID.
    objectId: 'rider',
    // Parent vehicle ID.
    parentId: 'bike',
    // Seat anchor point on bicycle.
    anchorId: 'seat',
  // Close args.
  });
  // Step 7: Apply riding skeletal pose to character for 240 frames (8 seconds).
  run('apply_character_pose', {
    // Target character ID.
    characterId: 'rider',
    // Pose name.
    pose: 'riding',
    // Start frame.
    startFrame: 0,
    // Duration in frames.
    durationFrames: 240,
  // Close args.
  });
  // Step 8: Set bicycle starting horizontal position keyframe at frame 0.
  run('set_keyframe', {
    // Bicycle ID.
    objectId: 'bike',
    // Position x property.
    property: 'x',
    // Frame 0.
    frame: 0,
    // Start value 350.
    value: 350,
  // Close args.
  });
  // Step 9: Set bicycle ending horizontal position keyframe at frame 240.
  run('set_keyframe', {
    // Bicycle ID.
    objectId: 'bike',
    // Position x property.
    property: 'x',
    // Frame 240.
    frame: 240,
    // End value 800 (moves 450 pixels right).
    value: 800,
  // Close args.
  });
  // Loop over both wheels to set spin rotation keyframes.
  for (const wheel of ['rear_wheel', 'front_wheel']) {
    // Set wheel initial rotation keyframe at frame 0 (0 degrees).
    run('set_keyframe', {
      // Vehicle ID.
      objectId: 'bike',
      // Dynamic wheel component ID.
      componentId: `bike_${wheel}`,
      // Rotation property.
      property: 'rotation',
      // Frame 0.
      frame: 0,
      // Initial angle 0 degrees.
      value: 0,
    // Close args.
    });
    // Set wheel final rotation keyframe at frame 240 (720 degrees).
    run('set_keyframe', {
      // Vehicle ID.
      objectId: 'bike',
      // Dynamic wheel component ID.
      componentId: `bike_${wheel}`,
      // Rotation property.
      property: 'rotation',
      // Frame 240.
      frame: 240,
      // Final angle 720 degrees (2 complete rotations).
      value: 720,
    // Close args.
    });
  // End of wheel keyframe loop.
  }

  // Serialize and parse project to verify persistence round trip.
  const restored = parseProject(JSON.stringify(project));
  // Sample animation preview at frame 0 and frame 240.
  const start = executeAnimationTool(restored, 'preview_animation', {
    // Start frame.
    startFrame: 0,
    // End frame.
    endFrame: 240,
    // Step by 240 frames.
    stepFrames: 240,
  // Close args.
  });
  // Assert preview tool execution succeeded.
  assert.equal(start.ok, true, start.error?.message);
  // Extract sampled frames array.
  const frames = start.result.samples;
  // Find rider object at start frame 0.
  const startRider = frames[0].objects.find((object) => object.id === 'rider');
  // Find rider object at end frame 240.
  const endRider = frames[1].objects.find((object) => object.id === 'rider');
  // Find bicycle object at end frame 240.
  const endBike = frames[1].objects.find((object) => object.id === 'bike');
  // Find character's upper leg part to verify riding pose was preserved.
  const ridingLeg = endRider.parts.find((part) =>
    // Match left upper leg ID.
    part.id.endsWith('_left-upper-leg'),
  // Close find callback.
  );

  // Assert rider travelled 450 pixels horizontally attached to bicycle.
  assert.equal(endRider.x - startRider.x, 450);
  // Assert leg rotation angle is bent at 45 degrees in riding pose.
  assert.equal(ridingLeg.rotation, 45);
  // Assert rear wheel has rotated to 720 degrees.
  assert.equal(
    // Locate rear wheel component.
    endBike.components.find((component) => component.id === 'bike_rear_wheel')
      // Retrieve rotation.
      .rotation,
    // Expected rotation 720.
    720,
  // Close assert.equal.
  );
  // Analyze scene quality at final frame 240.
  const quality = analyzeSceneQuality(restored, 240);
  // Assert scene quality remains valid with 0 warnings at frame 240.
  assert.equal(quality.valid, true, JSON.stringify(quality.warnings));
// End of test.
});
