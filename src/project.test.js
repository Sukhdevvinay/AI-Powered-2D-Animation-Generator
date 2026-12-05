// Tests project creation and serialization validation for keyframes, assets,
// assemblies, attachments, compatibility, and invalid or cyclic references.

// Import strict assertions from Node.js standard assertion library.
import assert from 'node:assert/strict';
// Import test runner function from Node.js built-in test module.
import test from 'node:test';
// Import project parser and schema validator function.
import { parseProject } from './project.js';
// Import character factory function.
import { createCharacter } from './character.js';

// Base dummy project schema used as a baseline across serialization unit tests.
const baseProject = {
  // Schema version integer (1).
  version: 1,
  // Stage width in pixels.
  width: 1280,
  // Stage height in pixels.
  height: 720,
  // Objects list containing one animated red rectangle.
  objects: [
    // Rectangle definition.
    {
      // Object ID.
      id: 'rectangle-1',
      // Type identifier.
      type: 'rectangle',
      // X coordinate.
      x: 100,
      // Y coordinate.
      y: 200,
      // Width.
      width: 120,
      // Height.
      height: 80,
      // Rotation angle.
      rotation: 0,
      // Fill color hex.
      fill: '#ff0000',
      // Animated properties map.
      keyframes: {
        // X position keyframes intentionally listed out of order to test automatic sorting.
        x: [
          // Frame 60 keyframe.
          { frame: 60, value: 600, easing: 'ease-out' },
          // Frame 0 keyframe.
          { frame: 0, value: 100 },
        // End of keyframes list.
        ],
      // End of keyframes map.
      },
    // End of rectangle object.
    },
  // End of objects list.
  ],
// End of baseProject template.
};

// Unit test: Verify that parseProject preserves keyframes and automatically sorts them chronologically by frame number.
test('project loading preserves and orders keyframes by frame', () => {
  // Parse baseProject JSON string into validated project object.
  const project = parseProject(JSON.stringify(baseProject));

  // Assert keyframes for property x are sorted in ascending order of frame (0 before 60).
  assert.deepEqual(project.objects[0].keyframes.x, [
    // First keyframe at frame 0.
    { frame: 0, value: 100 },
    // Second keyframe at frame 60.
    { frame: 60, value: 600, easing: 'ease-out' },
  // End of keyframes array.
  ]);
// End of test.
});

// Unit test: Verify project parsing rejects duplicate keyframe definitions on the same timeline frame.
test('project loading rejects duplicate keyframes at the same frame', () => {
  // Clone base project.
  const project = structuredClone(baseProject);
  // Add another keyframe on frame 0 to create an illegal collision.
  project.objects[0].keyframes.x.push({ frame: 0, value: 250 });

  // Assert parser throws error about duplicate keyframes.
  assert.throws(
    () => parseProject(JSON.stringify(project)),
    /duplicate x keyframes at frame 0/i,
  );
// End of test.
});

// Unit test: Verify project parsing rejects unsupported or unrecognized easing strings.
test('project loading rejects unsupported easing values', () => {
  // Clone base project.
  const project = structuredClone(baseProject);
  // Set invalid easing curve 'bounce'.
  project.objects[0].keyframes.x[0].easing = 'bounce';

  // Assert parser throws unsupported easing error.
  assert.throws(
    () => parseProject(JSON.stringify(project)),
    /unsupported easing type/i,
  );
// End of test.
});

// Unit test: Verify character factory builds a valid parent-child hierarchy across limbs, face, and clothing details.
test('character creation builds a stable parent-linked body hierarchy', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Build lookup map of parts by full ID.
  const parts = new Map(character.parts.map((part) => [part.id, part]));

  // Verify root type is character.
  assert.equal(character.type, 'character');
  // Torso is the root joint (parentId is null).
  assert.equal(parts.get('character-1_torso').parentId, null);
  // Head attaches to torso.
  assert.equal(parts.get('character-1_head').parentId, 'character-1_torso');
  // Limb shapes are ellipses.
  assert.equal(parts.get('character-1_left-upper-arm').shape, 'ellipse');
  assert.equal(parts.get('character-1_left-lower-arm').shape, 'ellipse');
  assert.equal(parts.get('character-1_left-upper-leg').shape, 'ellipse');
  assert.equal(parts.get('character-1_left-lower-leg').shape, 'ellipse');
  // Hand width is 26px.
  assert.equal(parts.get('character-1_left-hand').width, 26);
  // Lower arm attaches to upper arm.
  assert.equal(
    parts.get('character-1_left-lower-arm').parentId,
    'character-1_left-upper-arm',
  );
  // Hand attaches to lower arm.
  assert.equal(
    parts.get('character-1_left-hand').parentId,
    'character-1_left-lower-arm',
  );
  // Rig contains over 17 distinct components.
  assert.ok(parts.size > 17);
  // Hair cap marked as detail role.
  assert.equal(parts.get('character-1_hair-cap').role, 'detail');
  // Pupil attaches to eye.
  assert.equal(parts.get('character-1_left-pupil').parentId, 'character-1_left-eye');
  // Finger attaches to hand.
  assert.equal(parts.get('character-1_left-finger-1').parentId, 'character-1_left-hand');
  // Shoe sole marked as detail.
  assert.equal(parts.get('character-1_left-shoe-sole').role, 'detail');
  // Iterate decorative parts and verify each has 'detail' role and points to a real existing parent part.
  for (const suffix of [
    'left-thumb',
    'right-thumb',
    'left-sleeve-edge',
    'right-sleeve-edge',
    'left-knee-seam',
    'right-knee-seam',
    'left-shoe-lace-1',
    'right-shoe-lace-1',
  ]) {
    const decorativePart = parts.get(`character-1_${suffix}`);
    assert.equal(decorativePart.role, 'detail');
    assert.ok(parts.has(decorativePart.parentId));
  }
  // Verify facial layout vertical ordering: eyebrows above eyes, eyes above nose, nose above mouth.
  assert.ok(
    parts.get('character-1_left-eyebrow').y <
      parts.get('character-1_left-eye').y,
  );
  assert.ok(
    parts.get('character-1_left-eye').y <
      parts.get('character-1_nose').y,
  );
  assert.ok(parts.get('character-1_nose').y < parts.get('character-1_mouth').y);
// End of test.
});

// Unit test: Verify project loading preserves character parts hierarchy, scale, opacity, and root keyframes.
test('project loading preserves character hierarchy and root animation data', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Set non-default horizontal scale.
  character.scaleX = 1.5;
  // Set non-default vertical scale.
  character.scaleY = 0.75;
  // Set non-default opacity.
  character.opacity = 0.8;
  // Add animation keyframes to character root.
  character.keyframes = {
    x: [
      { frame: 0, value: 400 },
      { frame: 30, value: 600, easing: 'ease-in-out' },
    ],
  };
  // Parse project containing this character.
  const project = parseProject(
    JSON.stringify({ ...baseProject, objects: [character] }),
  );

  // Assert parts list preserved.
  assert.deepEqual(project.objects[0].parts, character.parts);
  // Assert keyframes preserved.
  assert.deepEqual(project.objects[0].keyframes, character.keyframes);
  // Assert scaleX preserved.
  assert.equal(project.objects[0].scaleX, 1.5);
  // Assert scaleY preserved.
  assert.equal(project.objects[0].scaleY, 0.75);
  // Assert opacity preserved.
  assert.equal(project.objects[0].opacity, 0.8);
// End of test.
});

test('project loading preserves character part scale and opacity', () => {
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  const head = character.parts.find((part) =>
    part.id.endsWith('_head'),
  );
  head.scaleX = 1.25;
  head.scaleY = 0.75;
  head.opacity = 0.6;

  const project = parseProject(
    JSON.stringify({ ...baseProject, objects: [character] }),
  );
  const restoredHead = project.objects[0].parts.find(
    (part) => part.id === head.id,
  );

  assert.equal(restoredHead.scaleX, 1.25);
  assert.equal(restoredHead.scaleY, 0.75);
  assert.equal(restoredHead.opacity, 0.6);
});

test('project loading rejects invalid character part scale values', () => {
  for (const [property, value, error] of [
    ['scaleX', 0, /horizontal scale must be/i],
    ['scaleY', -1, /vertical scale must be/i],
  ]) {
    const character = createCharacter('character-1', 400, 300, 'Character 1');
    character.parts[0][property] = value;

    assert.throws(
      () =>
        parseProject(
          JSON.stringify({ ...baseProject, objects: [character] }),
        ),
      error,
    );
  }
});

// Unit test: Verify arm depth order ('front' vs 'back') survives save/load and rejects invalid depth strings.
test('project loading preserves supported independent arm depth order', () => {
  // Create test character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Find right upper arm part.
  const arm = character.parts.find((part) =>
    part.id.endsWith('_right-upper-arm'),
  );
  // Set depth order to 'front'.
  arm.depthOrder = 'front';
  // Parse project.
  const project = parseProject(
    JSON.stringify({ ...baseProject, objects: [character] }),
  );

  // Assert depthOrder 'front' is preserved.
  assert.equal(
    project.objects[0].parts.find((part) => part.id === arm.id).depthOrder,
    'front',
  );
  // Clone and assign invalid depth order 'middle'.
  const invalid = structuredClone(character);
  invalid.parts.find((part) => part.id.endsWith('_right-upper-arm')).depthOrder =
    'middle';
  // Assert parseProject throws error on invalid depth order.
  assert.throws(
    () => parseProject(JSON.stringify({ ...baseProject, objects: [invalid] })),
    /depth order/i,
  );
// End of test.
});

// Unit test: Verify scale and opacity on generic scene objects are persisted.
test('project loading preserves optional scale and opacity on scene objects', () => {
  // Create object with scale and opacity.
  const object = {
    ...baseProject.objects[0],
    scaleX: 1.25,
    scaleY: 0.8,
    opacity: 0.4,
  };
  // Parse project.
  const project = parseProject(
    JSON.stringify({ ...baseProject, objects: [object] }),
  );

  // Assert scaleX is 1.25.
  assert.equal(project.objects[0].scaleX, 1.25);
  // Assert scaleY is 0.8.
  assert.equal(project.objects[0].scaleY, 0.8);
  // Assert opacity is 0.4.
  assert.equal(project.objects[0].opacity, 0.4);
// End of test.
});

// Unit test: Verify project duration defaults to 10 seconds for old files and preserves explicit durations.
test('project duration defaults for old projects and persists configured values', () => {
  // Parse legacy project without durationSeconds field.
  const legacyProject = parseProject(JSON.stringify(baseProject));
  // Parse modern project with durationSeconds: 12.5.
  const project = parseProject(
    JSON.stringify({ ...baseProject, durationSeconds: 12.5 }),
  );

  // Default duration is 10 seconds.
  assert.equal(legacyProject.durationSeconds, 10);
  // Explicit duration preserved.
  assert.equal(project.durationSeconds, 12.5);
// End of test.
});

// Unit test: Verify legacy project files without assets field load with an empty asset array.
test('legacy projects load with an empty asset library', () => {
  // Parse base project.
  const project = parseProject(JSON.stringify(baseProject));

  // Assets array is initialized to [].
  assert.deepEqual(project.assets, []);
// End of test.
});

// Unit test: Verify embedded SVG artwork assets and referencing image objects survive save and load round trips.
test('embedded artwork and editable image objects round-trip through project save/load', () => {
  // Create sample SVG base64 data URL.
  const dataUrl = `data:image/svg+xml;base64,${Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="20" height="30"><rect width="20" height="30"/></svg>',
  ).toString('base64')}`;
  // Create artwork asset record.
  const artwork = {
    id: 'asset-tree',
    name: 'tree.svg',
    mimeType: 'image/svg+xml',
    kind: 'vector',
    category: 'environment',
    tags: ['tree', 'park'],
    origin: { x: 0.5, y: 1 },
    editableParts: ['trunk', 'canopy'],
    dataUrl,
    width: 20,
    height: 30,
  };
  // Create scene image object placing the asset on stage.
  const imageObject = {
    id: 'image-tree',
    type: 'image',
    assetId: artwork.id,
    name: artwork.name,
    x: 200,
    y: 100,
    width: 40,
    height: 60,
    originX: 0.5,
    originY: 1,
    rotation: 15,
    opacity: 0.7,
  };
  // Save and parse project.
  const restored = parseProject(
    JSON.stringify({
      ...baseProject,
      objects: [imageObject],
      assets: [artwork],
    }),
  );

  // Assert artwork asset restored completely.
  assert.deepEqual(restored.assets, [artwork]);
  // Assert image object restored completely.
  assert.deepEqual(restored.objects[0], imageObject);
// End of test.
});

// Unit test: Verify legacy artwork records without modern metadata get default origin and category assignments.
test('legacy artwork defaults to top-left origins and normalized metadata', () => {
  // Legacy PNG asset without origin, kind, or tags.
  const asset = {
    id: 'legacy-art',
    name: 'legacy.png',
    mimeType: 'image/png',
    dataUrl: `data:image/png;base64,${Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ]).toString('base64')}`,
    width: 1,
    height: 1,
  };
  // Parse project.
  const project = parseProject(
    JSON.stringify({ ...baseProject, assets: [asset] }),
  );

  // Assert missing fields are filled with safe defaults (raster, artwork, origin: 0,0).
  assert.deepEqual(project.assets[0], {
    ...asset,
    kind: 'raster',
    category: 'artwork',
    tags: [],
    origin: { x: 0, y: 0 },
    editableParts: [],
  });
});

// Unit test: Verify image objects require an existing artwork asset ID and reject dangling asset IDs.
test('image objects require an existing artwork asset and unique resource IDs', () => {
  // Create image object referencing a non-existent asset ID.
  const imageObject = {
    // Unique ID.
    id: 'image-tree',
    // Object type.
    type: 'image',
    // Missing asset ID.
    assetId: 'missing-asset',
    // X position.
    x: 0,
    // Y position.
    y: 0,
    // Width.
    width: 20,
    // Height.
    height: 30,
  // End of image object.
  };

  // Assert parser throws unknown artwork asset error.
  assert.throws(
    // Test function.
    () =>
      // Attempt to parse project with dangling asset reference.
      parseProject(
        JSON.stringify({ ...baseProject, objects: [imageObject] }),
      ),
    // Expected regex error.
    /unknown artwork asset/i,
  // End of assert.throws.
  );
// End of test.
});

// Unit test: Verify that project loading rejects out-of-range animation durations (e.g. > 600 seconds).
test('project loading rejects invalid animation durations', () => {
  // Clone base project.
  const project = structuredClone(baseProject);
  // Set duration to 601 seconds (over 600s max limit).
  project.durationSeconds = 601;

  // Assert parser throws error about duration out of bounds.
  assert.throws(
    () => parseProject(JSON.stringify(project)),
    /duration/i,
  );
// End of test.
});

// Unit test: Verify opacity keyframes must be between 0 and 1, and scale keyframes must be positive.
test('project loading validates opacity and scale keyframe values', () => {
  // Clone project and set illegal opacity (1.5 > 1).
  const invalidOpacity = structuredClone(baseProject);
  invalidOpacity.objects[0].keyframes = {
    opacity: [{ frame: 0, value: 1.5 }],
  };
  // Clone project and set illegal scale (0 < 0.01).
  const invalidScale = structuredClone(baseProject);
  invalidScale.objects[0].keyframes = {
    scaleX: [{ frame: 0, value: 0 }],
  };

  // Assert opacity validation fails.
  assert.throws(
    () => parseProject(JSON.stringify(invalidOpacity)),
    /opacity must be between 0 and 1/i,
  );
  // Assert scale validation fails.
  assert.throws(
    () => parseProject(JSON.stringify(invalidScale)),
    /scale must be at least 0\.01/i,
  );
// End of test.
});

// Unit test: Verify that characters referencing unknown parent IDs throw a validation error.
test('project loading rejects characters with invalid hierarchy references', () => {
  // Create character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Set second part's parentId to non-existent part.
  character.parts[1].parentId = 'missing-part';

  // Assert parseProject catches unknown parent ID.
  assert.throws(
    () => parseProject(JSON.stringify({ ...baseProject, objects: [character] })),
    /unknown parent ID/i,
  );
// End of test.
});

// Unit test: Verify character hierarchy cycles (e.g. torso child of head) are detected and rejected.
test('project loading rejects character hierarchy cycles', () => {
  // Create character.
  const character = createCharacter('character-1', 400, 300, 'Character 1');
  // Make torso a child of head, creating a circular loop.
  character.parts[0].parentId = 'character-1_head';

  // Assert parseProject catches cycle or lack of unique root.
  assert.throws(
    () => parseProject(JSON.stringify({ ...baseProject, objects: [character] })),
    /exactly one root|parent cycles/i,
  );
// End of test.
});

// Unit test: Verify multi-part assemblies preserve component relationships and component keyframes.
test('project loading preserves editable assembly components and local keyframes', () => {
  // Define house assembly with walls root component and attached animated door component.
  const assembly = {
    // Unique assembly ID.
    id: 'house-1',
    // Assembly type.
    type: 'assembly',
    // Display name.
    name: 'House',
    // World X.
    x: 600,
    // World Y.
    y: 360,
    // Rotation.
    rotation: 0,
    // Components list.
    components: [
      // Walls component.
      {
        id: 'house-1_walls',
        type: 'rectangle',
        parentId: null,
        x: 0,
        y: 0,
        width: 120,
        height: 90,
        fill: '#ffaa00',
      },
      // Door component attached to walls.
      {
        id: 'house-1_door',
        type: 'rectangle',
        parentId: 'house-1_walls',
        x: 0,
        y: 20,
        width: 24,
        height: 50,
        fill: '#663322',
        keyframes: {
          rotation: [{ frame: 0, value: 0 }],
        },
      },
    // End of components.
    ],
  // End of assembly object.
  };
  // Parse project.
  const project = parseProject(
    JSON.stringify({ ...baseProject, objects: [assembly] }),
  );
  // Re-serialize and restore.
  const restored = parseProject(JSON.stringify(project));

  // Assert assembly preserved.
  assert.deepEqual(restored.objects[0], project.objects[0]);
  // Assert parent link to walls preserved.
  assert.equal(restored.objects[0].components[1].parentId, 'house-1_walls');
  // Assert rotation keyframe preserved.
  assert.equal(restored.objects[0].components[1].keyframes.rotation[0].value, 0);
// End of test.
});

// Unit test: Verify editable curved path splines preserve points, tension, closed state, and stroke width.
test('project loading preserves SVG groups, paint flags, and source artwork links', () => {
  const asset = {
    id: 'asset-hair-svg',
    name: 'hair.svg',
    mimeType: 'image/svg+xml',
    kind: 'vector',
    category: 'illustration',
    tags: [],
    origin: { x: 0.5, y: 0.5 },
    editableParts: [
      'assembly-hair_svg-root',
      'assembly-hair_hair-back',
      'assembly-hair_front-lock',
    ],
    dataUrl: `data:image/svg+xml;base64,${Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><path d="M 0 0 L 10 10"/></svg>',
    ).toString('base64')}`,
    width: 10,
    height: 10,
  };
  const assembly = {
    id: 'assembly-hair',
    type: 'assembly',
    name: 'Imported hair',
    sourceAssetId: asset.id,
    x: 640,
    y: 360,
    components: [
      {
        id: 'assembly-hair_svg-root',
        type: 'group',
        parentId: null,
        x: -5,
        y: -5,
        scaleX: 1,
        scaleY: 1,
      },
      {
        id: 'assembly-hair_hair-back',
        type: 'group',
        parentId: 'assembly-hair_svg-root',
        x: 0,
        y: 0,
        rotation: 12,
        opacity: 0.8,
      },
      {
        id: 'assembly-hair_front-lock',
        type: 'path',
        parentId: 'assembly-hair_hair-back',
        x: 0,
        y: 0,
        points: [-5, 0, 0, -5, 5, 0],
        closed: true,
        fill: '#aabbcc',
        fillEnabled: true,
        stroke: '#000000',
        strokeEnabled: false,
        strokeWidth: 0,
        tension: 0,
      },
    ],
  };
  const project = parseProject(
    JSON.stringify({ ...baseProject, assets: [asset], objects: [assembly] }),
  );
  const restored = parseProject(JSON.stringify(project));

  assert.deepEqual(restored, project);
  assert.equal(restored.objects[0].sourceAssetId, asset.id);
  assert.equal(restored.objects[0].components[1].type, 'group');
  assert.equal(restored.objects[0].components[2].parentId, 'assembly-hair_hair-back');
  assert.equal(restored.objects[0].components[2].fillEnabled, true);
  assert.equal(restored.objects[0].components[2].strokeEnabled, false);

  assert.throws(
    () =>
      parseProject(
        JSON.stringify({
          ...baseProject,
          objects: [{ ...assembly, sourceAssetId: 'missing-artwork' }],
        }),
      ),
    /unknown source artwork asset/i,
  );
});

test('project loading preserves validated editable curved path geometry', () => {
  // Assembly containing a curved path component.
  const assembly = {
    id: 'path-assembly',
    type: 'assembly',
    name: 'Curved path',
    x: 640,
    y: 540,
    components: [
      {
        id: 'path-assembly_curve',
        type: 'path',
        parentId: null,
        x: 0,
        y: 0,
        fill: '#e8c98f',
        points: [-500, 60, -250, -20, 0, 40, 250, -30, 500, 20],
        tension: 0.4,
        closed: false,
        stroke: '#e8c98f',
        strokeWidth: 80,
      },
    ],
  };
  // Parse and restore project.
  const restored = parseProject(
    JSON.stringify({ ...baseProject, objects: [assembly] }),
  );

  // Assert spline points array preserved.
  assert.deepEqual(restored.objects[0].components[0].points, assembly.components[0].points);
  // Assert tension preserved (0.4).
  assert.equal(restored.objects[0].components[0].tension, 0.4);
  // Assert closed boolean preserved (false).
  assert.equal(restored.objects[0].components[0].closed, false);
  // Assert strokeWidth preserved (80).
  assert.equal(restored.objects[0].components[0].strokeWidth, 80);

  // Malform points array with odd number of coordinates (incomplete point pair).
  assembly.components[0].points = [-500, 60, 0, 40, 500];
  // Assert parser rejects odd coordinate count.
  assert.throws(
    () => parseProject(JSON.stringify({ ...baseProject, objects: [assembly] })),
    /path points must contain/i,
  );
// End of test.
});

// Unit test: Verify assembly component parent cycles and invalid component references are rejected.
test('project loading rejects invalid assembly component references and cycles', () => {
  // Assembly with cyclical references between components a and b.
  const assembly = {
    id: 'assembly-1',
    type: 'assembly',
    name: 'Invalid',
    x: 0,
    y: 0,
    components: [
      {
        id: 'assembly-1_a',
        type: 'circle',
        parentId: 'assembly-1_b',
        x: 0,
        y: 0,
        radius: 10,
        fill: '#ffffff',
      },
      {
        id: 'assembly-1_b',
        type: 'circle',
        parentId: 'assembly-1_a',
        x: 0,
        y: 0,
        radius: 10,
        fill: '#ffffff',
      },
    ],
  };
  // Assert cyclical parentage in assembly throws error.
  assert.throws(
    () => parseProject(JSON.stringify({ ...baseProject, objects: [assembly] })),
    /parent cycles/i,
  );

  // Component referencing parent outside assembly.
  assembly.components[0].parentId = 'not-in-assembly';
  assembly.components[1].parentId = null;
  // Assert unknown parent ID in assembly throws error.
  assert.throws(
    () => parseProject(JSON.stringify({ ...baseProject, objects: [assembly] })),
    /unknown parent ID/i,
  );
// End of test.
});

// Unit test: Verify anchor points and object attachment links survive project save and reload.
test('project loading preserves anchors and attachments across save and reload', () => {
  // Bicycle assembly defining a 'seat' anchor point.
  const assembly = {
    id: 'bike-1',
    type: 'assembly',
    name: 'Bike',
    x: 400,
    y: 300,
    anchors: [{ id: 'seat', x: -42, y: -42, rotation: 0 }],
    components: [
      {
        id: 'bike-1_wheel',
        type: 'circle',
        parentId: null,
        x: -65,
        y: 22,
        radius: 38,
        fill: '#333333',
      },
    ],
  };
  // Character attached to bike's 'seat' anchor.
  const character = createCharacter('boy-1', 358, 258, 'Boy');
  character.attachment = {
    parentId: 'bike-1',
    anchorId: 'seat',
  };
  // Parse and restore project.
  const project = parseProject(
    JSON.stringify({ ...baseProject, objects: [assembly, character] }),
  );
  const restored = parseProject(JSON.stringify(project));

  // Assert objects array preserved.
  assert.deepEqual(restored.objects, project.objects);
  // Assert anchor point preserved on assembly.
  assert.deepEqual(restored.objects[0].anchors, assembly.anchors);
  // Assert attachment link preserved on character.
  assert.equal(restored.objects[1].attachment.parentId, 'bike-1');
// End of test.
});

// Unit test: Verify missing anchor references and attachment dependency loops are caught and rejected.
test('project loading rejects attachment references and cycles', () => {
  // Assembly with 'seat' anchor.
  const assembly = {
    id: 'assembly-1',
    type: 'assembly',
    name: 'Parent',
    x: 0,
    y: 0,
    anchors: [{ id: 'seat', x: 0, y: 0 }],
    components: [
      {
        id: 'assembly-1_part',
        type: 'circle',
        parentId: null,
        x: 0,
        y: 0,
        radius: 10,
        fill: '#ffffff',
      },
    ],
  };
  // Child attempting to attach to non-existent 'missing' anchor.
  const child = {
    ...baseProject.objects[0],
    id: 'child-1',
    attachment: {
      parentId: 'assembly-1',
      anchorId: 'missing',
    },
  };
  // Assert error thrown for missing anchor.
  assert.throws(
    () =>
      parseProject(
        JSON.stringify({ ...baseProject, objects: [assembly, child] }),
      ),
    /unknown anchor/i,
  );

  // Set child to attach to valid seat anchor, but add circular attachment back to child.
  const anchoredChild = {
    ...child,
    attachment: {
      ...child.attachment,
      anchorId: 'seat',
    },
    anchors: [{ id: 'origin', x: 0, y: 0 }],
  };
  assembly.attachment = {
    parentId: 'child-1',
    anchorId: 'origin',
  };
  // Assert circular attachment cycle (assembly -> child -> assembly) is caught and rejected.
  assert.throws(
    () =>
      parseProject(
        JSON.stringify({
          ...baseProject,
          objects: [assembly, anchoredChild],
        }),
      ),
    /must not contain cycles/i,
  );
// End of test.
});

test('project camera round-trips while legacy projects remain camera-optional', () => {
  const legacyProject = parseProject(JSON.stringify(baseProject));
  assert.equal(Object.hasOwn(legacyProject, 'camera'), false);

  const project = parseProject(
    JSON.stringify({
      ...baseProject,
      durationSeconds: 2,
      camera: {
        x: 350,
        y: 220,
        zoom: 1.75,
        keyframes: {
          x: [{ frame: 30, value: 500, easing: 'ease-in-out' }],
          zoom: [{ frame: 60, value: 2 }],
        },
      },
    }),
  );

  assert.deepEqual(project.camera, {
    x: 350,
    y: 220,
    zoom: 1.75,
    keyframes: {
      x: [{ frame: 30, value: 500, easing: 'ease-in-out' }],
      y: [],
      zoom: [{ frame: 60, value: 2 }],
    },
  });
});
