import assert from 'node:assert/strict';
import test from 'node:test';
import { createCharacter } from './character.js';
import { createProject } from './project.js';
import {
  createStory,
  createStoryScene,
  createStoryContinuityContext,
  createStoryWithActiveProject,
  analyzeStoryContinuity,
  moveStoryScene,
  parseStory,
  validateStoryContinuityProposal,
} from './story.js';

function scene(id, name, project = createProject([], name)) {
  return createStoryScene(id, name, project);
}

test('legacy single-scene projects load as a story without changing scene content', () => {
  const legacyProject = createProject(
    [createCharacter('maya', 400, 300, 'Maya')],
    'Legacy project',
    8,
  );
  legacyProject.objects[0].keyframes = {
    x: [{ frame: 0, value: 400 }, { frame: 60, value: 520 }],
  };

  const story = parseStory(JSON.stringify(legacyProject));

  assert.equal(story.format, 'animator-story');
  assert.equal(story.name, 'Legacy project');
  assert.equal(story.activeSceneId, 'scene-1');
  assert.equal(story.scenes.length, 1);
  assert.equal(story.scenes[0].project.objects[0].id, 'maya');
  assert.deepEqual(story.scenes[0].project.objects[0].keyframes.x, [
    { frame: 0, value: 400 },
    { frame: 60, value: 520 },
  ]);
});

test('story serialization preserves scene order, independent projects, and recurring IDs', () => {
  const character = createCharacter('friend-a', 400, 300, 'Friend A');
  const firstSceneProject = createProject([character], 'First scene', 8);
  const secondSceneProject = createProject(
    [{ ...character, x: 700 }],
    'Second scene',
    12,
  );
  const story = createStory('Two friends', [
    scene('scene-a', 'Meet', firstSceneProject),
    scene('scene-b', 'Walk', secondSceneProject),
    scene('scene-c', 'Goodbye'),
  ], 'scene-b');

  const loaded = parseStory(JSON.stringify(story));

  assert.deepEqual(loaded.scenes.map(({ id }) => id), [
    'scene-a',
    'scene-b',
    'scene-c',
  ]);
  assert.equal(loaded.activeSceneId, 'scene-b');
  assert.equal(loaded.scenes[0].project.durationSeconds, 8);
  assert.equal(loaded.scenes[1].project.durationSeconds, 12);
  assert.equal(loaded.scenes[0].project.objects[0].id, 'friend-a');
  assert.equal(loaded.scenes[1].project.objects[0].id, 'friend-a');
  assert.equal(loaded.scenes[0].project.objects[0].x, 400);
  assert.equal(loaded.scenes[1].project.objects[0].x, 700);
});

test('story serialization preserves optional scene summaries without changing legacy scenes', () => {
  const story = createStory('Summaries', [
    {
      id: 'scene-a',
      name: 'Arrival',
      summary: 'A traveler enters the orchard.',
      project: createProject([], 'Arrival'),
    },
    scene('scene-b', 'Discovery'),
  ]);
  const loaded = parseStory(JSON.stringify(story));

  assert.equal(loaded.scenes[0].summary, 'A traveler enters the orchard.');
  assert.equal(Object.hasOwn(loaded.scenes[1], 'summary'), false);
});

test('continuity registry preserves recurring character and prop identity across independent scene positions', () => {
  const friend = createCharacter('friend-a', 400, 300, 'Friend A');
  const gift = {
    id: 'gift-box',
    type: 'rectangle',
    name: 'Gift',
    x: 420,
    y: 310,
    width: 30,
    height: 24,
    fill: '#ff0000',
  };
  const movedFriend = { ...friend, x: 800, y: 500 };
  const movedGift = { ...gift, x: 820, y: 510 };
  const story = createStory(
    'Continuity',
    [
      scene('scene-a', 'Wedding hall', createProject([friend, gift], 'Wedding hall')),
      scene('scene-b', 'Outside', createProject([movedFriend, movedGift], 'Outside')),
      scene('scene-c', 'Garden', createProject([{ ...movedFriend, x: 1000 }, movedGift], 'Garden')),
    ],
    'scene-a',
    {
      entities: [
        {
          id: 'friend-a',
          kind: 'character',
          name: 'Friend A',
          sceneStates: [
            { sceneId: 'scene-a' },
            { sceneId: 'scene-b' },
            { sceneId: 'scene-c' },
          ],
        },
        {
          id: 'gift-box',
          kind: 'object',
          name: 'Gift',
          sceneStates: [
            { sceneId: 'scene-a', ownerId: 'friend-a' },
            { sceneId: 'scene-b', ownerId: 'friend-a' },
            { sceneId: 'scene-c', ownerId: 'friend-a' },
          ],
        },
      ],
    },
  );
  const loaded = parseStory(JSON.stringify(story));
  const context = createStoryContinuityContext(loaded, 'scene-c');

  assert.equal(loaded.continuity.entities.length, 2);
  assert.equal(analyzeStoryContinuity(loaded).valid, true);
  assert.deepEqual(
    context.entities.find((entity) => entity.id === 'friend-a').sceneStates.map(
      (state) => state.position,
    ),
    [{ x: 400, y: 300 }, { x: 800, y: 500 }, { x: 1000, y: 500 }],
  );
  assert.deepEqual(
    validateStoryContinuityProposal(
      loaded.scenes[2].project,
      context,
    ).issues,
    [],
  );
});

test('continuity validation reports missing entities, ownership and appearance changes, and supports documented changes', () => {
  const firstCharacter = createCharacter('recurring-friend', 300, 300, 'Friend');
  const secondCharacter = createCharacter('other-friend', 500, 300, 'Other friend');
  const changedCharacter = structuredClone(firstCharacter);
  changedCharacter.parts.find((part) => part.id.endsWith('_torso')).fill = '#ff00ff';
  const firstGift = {
    id: 'recurring-gift',
    type: 'rectangle',
    x: 350,
    y: 300,
    width: 20,
    height: 20,
    fill: '#ff0000',
  };
  const story = createStory(
    'Continuity warnings',
    [
      scene(
        'scene-a',
        'Meet',
        createProject([firstCharacter, secondCharacter, firstGift], 'Meet'),
      ),
      scene(
        'scene-b',
        'Handover',
        createProject([changedCharacter, secondCharacter, firstGift], 'Handover'),
      ),
      scene('scene-c', 'Exit', createProject([], 'Exit')),
    ],
    'scene-a',
    {
      entities: [
        {
          id: 'recurring-friend',
          kind: 'character',
          name: 'Friend',
          sceneStates: [
            { sceneId: 'scene-a' },
            { sceneId: 'scene-b' },
            { sceneId: 'scene-c' },
          ],
        },
        {
          id: 'other-friend',
          kind: 'character',
          name: 'Other friend',
          sceneStates: [{ sceneId: 'scene-a' }, { sceneId: 'scene-b' }],
        },
        {
          id: 'recurring-gift',
          kind: 'object',
          name: 'Gift',
          sceneStates: [
            { sceneId: 'scene-a', ownerId: 'recurring-friend' },
            { sceneId: 'scene-b', ownerId: 'other-friend' },
          ],
        },
      ],
    },
  );
  const initialIssues = analyzeStoryContinuity(story).issues;
  assert.ok(initialIssues.some((issue) => issue.code === 'missing-entity' && issue.sceneId === 'scene-c'));
  assert.ok(initialIssues.some((issue) => issue.code === 'unexplained-appearance-change'));
  assert.ok(initialIssues.some((issue) => issue.code === 'unexplained-ownership-change'));

  const documented = createStory(
    story.name,
    story.scenes,
    story.activeSceneId,
    {
      entities: story.continuity.entities.map((entity) => ({
        ...entity,
        sceneStates: entity.sceneStates.map((state) =>
          state.sceneId === 'scene-b'
            ? { ...state, changeNote: 'Gift is intentionally handed to the other friend; the character changes clothes.' }
            : state,
        ),
      })),
    },
  );
  const documentedIssues = analyzeStoryContinuity(documented).issues;
  assert.equal(
    documentedIssues.some((issue) =>
      ['unexplained-appearance-change', 'unexplained-ownership-change'].includes(issue.code),
    ),
    false,
  );
});

test('continuity proposal validation rejects missing recurring entities and preserves declared state', () => {
  const character = createCharacter('tracked-character', 400, 300, 'Tracked');
  const object = {
    id: 'tracked-prop',
    type: 'rectangle',
    x: 440,
    y: 310,
    width: 20,
    height: 20,
    fill: '#00ff00',
  };
  const story = createStory(
    'Proposal validation',
    [
      scene('scene-a', 'Earlier', createProject([character, object], 'Earlier')),
      scene('scene-b', 'Next', createProject([], 'Next')),
    ],
    'scene-b',
    {
      entities: [
        {
          id: 'tracked-character',
          kind: 'character',
          name: 'Tracked',
          sceneStates: [{ sceneId: 'scene-a' }, { sceneId: 'scene-b' }],
        },
        {
          id: 'tracked-prop',
          kind: 'object',
          name: 'Prop',
          sceneStates: [
            { sceneId: 'scene-a', ownerId: 'tracked-character' },
            { sceneId: 'scene-b', ownerId: 'tracked-character' },
          ],
        },
      ],
    },
  );
  const context = createStoryContinuityContext(story, 'scene-b');
  const missing = validateStoryContinuityProposal(createProject([], 'Next'), context);
  assert.equal(missing.valid, false);
  assert.equal(missing.issues.filter((issue) => issue.code === 'missing-entity').length, 2);

  const preservedProject = createProject(
    [
      { ...character, x: 800 },
      { ...object, x: 840 },
    ],
    'Next',
  );
  assert.deepEqual(
    validateStoryContinuityProposal(preservedProject, context).issues,
    [],
  );
});

test('continuity proposals require documented ownership handovers and attachment changes', () => {
  const firstOwner = createCharacter('friend-a', 300, 300, 'Friend A');
  const secondOwner = createCharacter('friend-b', 500, 300, 'Friend B');
  const anchorA = {
    id: 'gift-bag-a',
    type: 'rectangle',
    x: 350,
    y: 300,
    width: 30,
    height: 24,
    fill: '#112233',
    anchors: [{ id: 'hand-a', x: 0, y: 0 }],
  };
  const anchorB = {
    ...anchorA,
    id: 'gift-bag-b',
    anchors: [{ id: 'hand-b', x: 0, y: 0 }],
  };
  const gift = {
    id: 'shared-present',
    type: 'rectangle',
    x: 360,
    y: 310,
    width: 20,
    height: 20,
    fill: '#ff0000',
  };
  const firstGift = {
    ...gift,
    attachment: { parentId: 'gift-bag-a', anchorId: 'hand-a' },
  };
  const secondGift = {
    ...gift,
    attachment: { parentId: 'gift-bag-b', anchorId: 'hand-b' },
  };
  const scenes = [
    scene(
      'scene-a',
      'Before handover',
      createProject([firstOwner, secondOwner, anchorA, anchorB, firstGift], 'Before'),
    ),
    scene(
      'scene-b',
      'After handover',
      createProject([firstOwner, secondOwner, anchorA, anchorB, secondGift], 'After'),
    ),
  ];
  const continuity = {
    entities: [
      {
        id: 'friend-a',
        kind: 'character',
        name: 'Friend A',
        sceneStates: [{ sceneId: 'scene-a' }, { sceneId: 'scene-b' }],
      },
      {
        id: 'friend-b',
        kind: 'character',
        name: 'Friend B',
        sceneStates: [{ sceneId: 'scene-a' }, { sceneId: 'scene-b' }],
      },
      {
        id: 'gift-bag-a',
        kind: 'object',
        name: 'First bag',
        sceneStates: [{ sceneId: 'scene-a' }, { sceneId: 'scene-b' }],
      },
      {
        id: 'gift-bag-b',
        kind: 'object',
        name: 'Second bag',
        sceneStates: [{ sceneId: 'scene-a' }, { sceneId: 'scene-b' }],
      },
      {
        id: 'shared-present',
        kind: 'object',
        name: 'Present',
        sceneStates: [
          {
            sceneId: 'scene-a',
            ownerId: 'friend-a',
            attachment: { parentId: 'gift-bag-a', anchorId: 'hand-a' },
          },
          {
            sceneId: 'scene-b',
            ownerId: 'friend-b',
            attachment: { parentId: 'gift-bag-b', anchorId: 'hand-b' },
          },
        ],
      },
    ],
  };
  const story = createStory('Handover', scenes, 'scene-b', continuity);
  const context = createStoryContinuityContext(story, 'scene-b');
  const unapproved = validateStoryContinuityProposal(
    story.scenes[1].project,
    context,
  );
  assert.ok(unapproved.issues.some((issue) => issue.code === 'unexplained-ownership-change'));
  assert.ok(unapproved.issues.some((issue) => issue.code === 'unexplained-attachment-change'));

  const intentional = createStory(
    story.name,
    scenes,
    'scene-b',
    {
      entities: continuity.entities.map((entity) =>
        entity.id === 'shared-present'
          ? {
              ...entity,
              sceneStates: entity.sceneStates.map((state) =>
                state.sceneId === 'scene-b'
                  ? { ...state, changeNote: 'Friend A hands the present to Friend B.' }
                  : state,
              ),
            }
          : entity,
      ),
    },
  );
  const approvedContext = createStoryContinuityContext(intentional, 'scene-b');
  assert.deepEqual(
    validateStoryContinuityProposal(
      intentional.scenes[1].project,
      approvedContext,
    ).issues,
    [],
  );
});

test('legacy stories default to cuts and save/load preserves configured transitions', () => {
  const legacyStory = {
    format: 'animator-story',
    version: 1,
    name: 'Legacy story',
    activeSceneId: 'scene-a',
    scenes: [
      { id: 'scene-a', name: 'Opening', project: createProject([], 'Opening', 4) },
      { id: 'scene-b', name: 'Ending', project: createProject([], 'Ending', 6) },
    ],
  };

  const migrated = parseStory(JSON.stringify(legacyStory));
  assert.deepEqual(migrated.scenes[0].transitionToNext, { type: 'cut' });

  const configured = createStory(
    migrated.name,
    [
      {
        ...migrated.scenes[0],
        transitionToNext: {
          type: 'fade',
          durationFrames: 45,
          color: '#3467ab',
        },
      },
      {
        ...migrated.scenes[1],
        transitionToNext: { type: 'cross-dissolve', durationFrames: 30 },
      },
    ],
    migrated.activeSceneId,
  );
  const loaded = parseStory(JSON.stringify(configured));

  assert.deepEqual(loaded.scenes.map((scene) => scene.transitionToNext), [
    { type: 'fade', durationFrames: 45, color: '#3467ab' },
    { type: 'cross-dissolve', durationFrames: 30 },
  ]);
  assert.deepEqual(loaded.scenes.map((scene) => scene.project.durationSeconds), [4, 6]);
});

test('active scene updates do not alter sibling scene projects', () => {
  const first = scene(
    'scene-a',
    'One',
    createProject([{ id: 'box', type: 'rectangle', x: 20, y: 30, width: 40, height: 50, fill: '#ff0000' }], 'One'),
  );
  const second = scene(
    'scene-b',
    'Two',
    createProject([{ id: 'box', type: 'rectangle', x: 200, y: 300, width: 40, height: 50, fill: '#00ff00' }], 'Two'),
  );
  const story = createStory('Isolation', [first, second], 'scene-a');
  const updated = createStoryWithActiveProject(
    story,
    'scene-a',
    createProject([{ id: 'box', type: 'rectangle', x: 99, y: 30, width: 40, height: 50, fill: '#ff0000' }], 'One'),
  );

  assert.equal(updated.scenes[0].project.objects[0].x, 99);
  assert.equal(updated.scenes[1].project.objects[0].x, 200);
  assert.equal(story.scenes[0].project.objects[0].x, 20);
});

test('story parsing rejects duplicate IDs and invalid active scenes', () => {
  assert.throws(
    () => createStory('Invalid', [scene('scene-a', 'One')], 'missing'),
    /Active scene "missing" does not exist/,
  );
  assert.throws(
    () => createStory('Invalid', [scene('scene-a', 'One'), scene('scene-a', 'Two')]),
    /Duplicate scene ID "scene-a"/,
  );
  assert.throws(
    () => parseStory(JSON.stringify({ format: 'animator-story', version: 2, scenes: [] })),
    /Unsupported story version/,
  );
});

test('scene reordering is bounded and keeps scene objects intact', () => {
  const scenes = [scene('scene-a', 'A'), scene('scene-b', 'B'), scene('scene-c', 'C')];

  const reordered = moveStoryScene(scenes, 'scene-b', 1);

  assert.deepEqual(reordered.map(({ id }) => id), [
    'scene-a',
    'scene-c',
    'scene-b',
  ]);
  assert.equal(moveStoryScene(scenes, 'scene-a', -1), scenes);
  assert.throws(() => moveStoryScene(scenes, 'scene-a', 2), /one position at a time/);
});

test('story normalization supplies an independent camera to each legacy scene', () => {
  const story = createStory('Legacy story', [
    scene('scene-a', 'A'),
    scene('scene-b', 'B'),
  ]);
  const firstCamera = story.scenes[0].project.camera;
  const secondCamera = story.scenes[1].project.camera;

  assert.deepEqual(firstCamera, {
    x: 640,
    y: 360,
    zoom: 1,
    keyframes: { x: [], y: [], zoom: [] },
  });
  assert.notEqual(firstCamera, secondCamera);

  const updated = createStoryWithActiveProject(
    story,
    'scene-a',
    createProject([], 'A', 10, [], {
      x: 400,
      y: 250,
      zoom: 1.5,
      keyframes: {
        x: [{ frame: 30, value: 500 }],
      },
    }),
  );
  const loaded = parseStory(JSON.stringify(updated));

  assert.equal(loaded.scenes[0].project.camera.x, 400);
  assert.equal(loaded.scenes[0].project.camera.keyframes.x[0].frame, 30);
  assert.equal(loaded.scenes[1].project.camera.x, 640);
});
