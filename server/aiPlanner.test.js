// Verifies planner prompt construction, provider configuration, output
// validation, bounded correction behavior, and repair-mode restrictions.
// Import the strict assertion module from Node.js.
import assert from 'node:assert/strict';
// Import the native Node.js test runner function.
import test from 'node:test';
// Import the animation plan generator function from the server planner.
import {
  createPlanEndpointHandler,
  generateAnimationPlan,
} from './aiPlanner.js';
// Import the project creation helper.
import { createProject, parseProject } from '../src/project.js';
// Import the template instantiation function.
import { createObjectFromTemplate } from '../src/objectTemplates.js';
import { createCharacter } from '../src/character.js';
import {
  createStory,
  createStoryContinuityContext,
  createStoryScene,
  parseStory,
} from '../src/story.js';
import { createStoryTimeline, resolveStoryTimelinePosition } from '../src/storyTransitions.js';
import { evaluateProjectAtFrame } from '../src/sceneEvaluation.js';
import {
  confirmAndApplyStoryGenerationProposal,
  validateStoryGenerationProposal,
} from '../src/storyGeneration.js';

// Global blank test project instance for tests that don't need initial scene objects.
const project = createProject([], 'Planner test');

// Helper function to mock an HTTP fetch response returning a JSON completion payload.
function completion(content) {
  // Return an object that mimics the Fetch Response API.
  return {
    // HTTP status OK flag (200).
    ok: true,
    // Method that resolves to the completion response structure.
    json: async () => ({
      // OpenAI/OpenRouter choices array.
      choices: [{ message: { content: JSON.stringify(content) } }],
    // End of response object.
    }),
  // End of return object.
  };
// End of completion helper.
}

function minimalStoryOutline() {
  const entityId = 'recurring-park-sign';
  return {
    type: 'animator-story-outline',
    title: 'The Park Meeting',
    summary: 'Two scenes introduce the same park sign.',
    unsupportedCapabilities: [],
    clarifications: [],
    entities: [
      {
        id: entityId,
        kind: 'object',
        name: 'Park sign',
        description: 'A small blue sign near a park path.',
      },
    ],
    scenes: ['Arrival', 'Meeting'].map((name, index) => ({
      name,
      summary: `${name} shows the recurring park sign.`,
      durationSeconds: 8,
      transitionToNext:
        index === 0
          ? { type: 'fade', durationFrames: 15 }
          : { type: 'cut' },
      appearances: [{ entityId }],
      animationPlan: {
        summary: `Create the park sign in ${name}.`,
        unsupportedCapabilities: [],
        operations: [
          {
            tool: 'add_object',
            args: {
              id: entityId,
              type: 'circle',
              x: 200,
              y: 200,
              radius: 24,
              fill: '#336699',
            },
          },
          { tool: 'analyze_scene_quality', args: { timeline: true } },
          { tool: 'validate_project', args: {} },
        ],
      },
    })),
  };
}

// Unit test: Verify that planner prompt requests JSON structured output, uses server API key, and injects capabilities into system prompt.
test('planner requests structured output with server-only credentials and capability context', async () => {
  // Variable to capture outgoing fetch URL and options.
  let captured;
  // Invoke planner with a bicycle prompt and mocked network fetch.
  const result = await generateAnimationPlan(
    // Input parameters object.
    { prompt: 'Make a bicycle animation', project },
    // Provider options.
    {
      // Mocked server API key.
      apiKey: 'server-test-secret',
      // Test model name.
      model: 'test-model',
      // Mocked fetch implementation to capture network request.
      fetchImpl: async (url, options) => {
        // Record URL and request options.
        captured = { url, options };
        // Return dummy completion indicating bicycle creation is not supported.
        return completion({
          // Summary text.
          summary: 'A character can walk.',
          // Unsupported capabilities list.
          unsupportedCapabilities: ['Bicycle objects and wheel rotation are unavailable.'],
          // Empty operations list.
          operations: [],
        // Close completion content.
        });

      // End of fetchImpl.
      },
    // Close options.
    },
  // Close generateAnimationPlan.
  );

  // Parse HTTP request body sent to provider.
  const request = JSON.parse(captured.options.body);
  // Verify request URL targets the default OpenAI completions endpoint.
  assert.equal(captured.url, 'https://api.openai.com/v1/chat/completions');
  // Verify authorization header includes the bearer token.
  assert.equal(
    // Extract Authorization header.
    captured.options.headers.Authorization,
    // Expected bearer format.
    'Bearer server-test-secret',
  // Close assert.equal.
  );
  // Verify JSON mode is enforced in the request.
  assert.deepEqual(request.response_format, { type: 'json_object' });
  // Verify system prompt mentions character action sequencing capability.
  assert.match(request.messages[0].content, /apply_character_sequence/);
  assert.match(request.messages[0].content, /coordinate_character_beats/);
  assert.match(request.messages[0].content, /up to 50 scheduled beats/i);
  // Verify system prompt mentions object attachment capability.
  assert.match(request.messages[0].content, /attach_object/);
  // Verify system prompt explains coordinated vehicle rider coupling.
  assert.match(
    // Target content string.
    request.messages[0].content,
    // Regex matching rider coordination description.
    /coordinate_rider.*wheel.*pedal.*rider coupling/i,
  // Close assert.match.
  );
  // Verify system prompt mentions motion transitions.
  assert.match(request.messages[0].content, /motionTransitions/);
  assert.match(request.messages[0].content, /characterExpressions/);
  assert.match(request.messages[0].content, /emotionalActing/);
  assert.match(request.messages[0].content, /apply_character_expression/);
  assert.match(request.messages[0].content, /apply_character_emotion_sequence/);
  assert.match(request.messages[0].content, /syncBodyPose/);
  assert.match(request.messages[0].content, /interaction:"hug"/);
  // Verify system prompt mentions multi-stage motion guidance.
  assert.match(request.messages[0].content, /multi-stage motion/i);
  // Verify system prompt explains that the runner automatically adds dependency edges.
  assert.match(request.messages[0].content, /automatically adds direct dependsOn edges/i);
  // Verify system prompt mentions character posing tool.
  assert.match(request.messages[0].content, /apply_character_pose/);
  // Verify system prompt mentions character interaction tool.
  assert.match(request.messages[0].content, /apply_character_interaction/);
  // Verify system prompt describes contact and release interaction lifecycle.
  assert.match(request.messages[0].content, /approach, contact, and release/);
  // Verify system prompt mentions supported poses including sitting and riding.
  assert.match(request.messages[0].content, /sitting.*riding/);
  // Verify system prompt mentions scene quality diagnostic tool.
  assert.match(request.messages[0].content, /analyze_scene_quality/);
  // Verify system prompt mentions timeline quality check option.
  assert.match(request.messages[0].content, /timeline:true/);
  // Verify system prompt mentions refinement instructions.
  assert.match(request.messages[0].content, /supported refinements/i);
  // Verify system prompt lists bicycle vehicle template.
  assert.match(request.messages[0].content, /bicycle/i);
  // Verify system prompt lists flower cluster template.
  assert.match(request.messages[0].content, /flower-cluster/);
  // Verify system prompt lists park path template.
  assert.match(request.messages[0].content, /park-path/);
  assert.match(
    request.messages[0].content,
    /full instance component ID, never the template-relative ID/i,
  );
  assert.match(request.messages[0].content, /parkPath.*surface.*parkPath_surface/i);
  assert.match(
    request.messages[0].content,
    /Stage coordinates are 1280x720 pixels: \(0,0\) is the top-left, \+x points right, and \+y points down/i,
  );
  assert.match(
    request.messages[0].content,
    /create_template x\/y is the assembly origin, not the template metadata bounds top-left/i,
  );
  assert.match(request.messages[0].content, /target at least 48px/i);
  assert.match(request.messages[0].content, /strict 32px minimum/i);
  assert.match(request.messages[0].content, /layerConstraints/);
  assert.match(request.messages[0].content, /depthRole values do not prescribe universal layer order/i);
  // Verify system prompt includes scene composition rules.
  assert.match(request.messages[0].content, /composition rules/i);
  // Verify system prompt describes smooth curved path joins.
  assert.match(request.messages[0].content, /rounded joins/i);
  // Verify system prompt lists fence segment template.
  assert.match(request.messages[0].content, /fence-segment/);
  // Verify user message includes the user prompt text.
  assert.match(request.messages[1].content, /Make a bicycle animation/);
  // Verify user message defines canvas dimensions as 1280x720.
  assert.match(request.messages[1].content, /stage.*1280.*720/i);
  // Verify result returns the unsupported capabilities array provided by the model.
  assert.deepEqual(result.unsupportedCapabilities, [
    // Limitation string.
    'Bicycle objects and wheel rotation are unavailable.',
  // Close array.
  ]);
// End of test.
});

test('planner receives tracked story identities and validates a recurring scene proposal', async () => {
  let captured;
  const recurringCharacter = createCharacter(
    'wedding-boy',
    400,
    300,
    'Wedding boy',
  );
  const story = createStory(
    'Wedding story',
    [
      createStoryScene(
        'arrival',
        'Arrival',
        createProject([recurringCharacter], 'Arrival'),
      ),
      createStoryScene('meeting', 'Meeting', createProject([], 'Meeting')),
    ],
    'meeting',
    {
      entities: [
        {
          id: 'wedding-boy',
          kind: 'character',
          name: 'Wedding boy',
          sceneStates: [{ sceneId: 'arrival' }, { sceneId: 'meeting' }],
        },
      ],
    },
  );
  const continuityContext = createStoryContinuityContext(story, 'meeting');
  const result = await generateAnimationPlan(
    {
      prompt: 'Continue the story with the same boy.',
      project: story.scenes[1].project,
      continuityContext,
    },
    {
      apiKey: 'server-test-secret',
      fetchImpl: async (url, options) => {
        captured = { url, options };
        return completion({
          summary: 'The same boy arrives in the meeting scene.',
          unsupportedCapabilities: [],
          operations: [
            {
              tool: 'add_character',
              args: {
                id: 'wedding-boy',
                x: 700,
                y: 400,
                name: 'Wedding boy',
              },
            },
          ],
        });
      },
    },
  );
  const request = JSON.parse(captured.options.body);
  const userContext = JSON.parse(request.messages[1].content);

  assert.equal(result.operations[0].args.id, 'wedding-boy');
  assert.equal(userContext.storyContinuity.sceneId, 'meeting');
  assert.equal(userContext.storyContinuity.entities[0].id, 'wedding-boy');
});

test('planner rejects a proposal that omits an identity required in the target scene', async () => {
  const recurringCharacter = createCharacter(
    'recurring-child',
    400,
    300,
    'Recurring child',
  );
  const story = createStory(
    'Continuity enforcement',
    [
      createStoryScene(
        'first',
        'First',
        createProject([recurringCharacter], 'First'),
      ),
      createStoryScene('second', 'Second', createProject([], 'Second')),
    ],
    'second',
    {
      entities: [
        {
          id: 'recurring-child',
          kind: 'character',
          name: 'Recurring child',
          sceneStates: [{ sceneId: 'first' }, { sceneId: 'second' }],
        },
      ],
    },
  );
  let requestCount = 0;

  await assert.rejects(
    generateAnimationPlan(
      {
        prompt: 'Continue the story.',
        project: story.scenes[1].project,
        continuityContext: createStoryContinuityContext(story, 'second'),
      },
      {
        apiKey: 'server-test-secret',
        fetchImpl: async () => {
          requestCount += 1;
          return completion({
            summary: 'An empty scene.',
            unsupportedCapabilities: [],
            operations: [],
          });
        },
      },
    ),
    /missing recurring "Recurring child"/i,
  );
  assert.equal(requestCount, 3);
});

test('story-generation planner materializes generic scenes with continuity, overlaps, camera, and compact asset references', async () => {
  let captured;
  const scenePlan = (operations, summary) => ({
    summary,
    unsupportedCapabilities: [],
    operations: [
      ...operations,
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      { tool: 'validate_project', args: {} },
    ],
  });
  const outline = {
    type: 'animator-story-outline',
    title: 'The Compass at the Tide',
    summary: 'A clockmaker and guardian exchange a compass in a glass city.',
    unsupportedCapabilities: [],
    clarifications: [],
    entities: [
      {
        id: 'clockmaker',
        kind: 'character',
        name: 'Clockmaker',
        description: 'A clockmaker in a dark coat.',
      },
      {
        id: 'guardian',
        kind: 'character',
        name: 'Guardian',
        description: 'A guardian with a bright scarf.',
      },
      {
        id: 'compass',
        kind: 'object',
        name: 'Compass',
        description: 'A small blue compass.',
      },
    ],
    scenes: [
      {
        name: 'The Meeting',
        summary: 'The clockmaker meets the guardian beside the ocean city.',
        durationSeconds: 8,
        transitionToNext: {
          type: 'cross-dissolve',
          durationFrames: 15,
        },
        appearances: [
          { entityId: 'clockmaker' },
          {
            entityId: 'compass',
            ownerId: 'clockmaker',
            attachment: null,
            changeNote: '',
          },
        ],
        animationPlan: scenePlan(
          [
            {
              tool: 'add_character',
              args: {
                id: 'clockmaker',
                x: 300,
                y: 430,
                name: 'Clockmaker',
              },
            },
            {
              tool: 'add_object',
              args: {
                id: 'compass',
                type: 'circle',
                x: 650,
                y: 430,
                radius: 20,
                fill: '#336699',
              },
            },
            {
              tool: 'set_camera_keyframe',
              args: { property: 'x', frame: 0, value: 640 },
            },
            {
              tool: 'set_camera_keyframe',
              args: {
                property: 'x',
                frame: 120,
                value: 700,
                easing: 'ease-in-out',
              },
            },
          ],
          'Introduce the recurring characters and compass.',
        ),
      },
      {
        name: 'The Exchange',
        summary: 'The guardian accepts the compass as they set out together.',
        durationSeconds: 8,
        transitionToNext: { type: 'cut' },
        appearances: [
          { entityId: 'clockmaker' },
          { entityId: 'guardian' },
          {
            entityId: 'compass',
            ownerId: 'guardian',
            attachment: null,
            changeNote: 'The clockmaker hands the compass to the guardian.',
          },
        ],
        animationPlan: scenePlan(
          [
            {
              tool: 'add_character',
              args: {
                id: 'clockmaker',
                x: 300,
                y: 430,
                name: 'Clockmaker',
              },
            },
            {
              tool: 'add_character',
              args: {
                id: 'guardian',
                x: 850,
                y: 430,
                name: 'Guardian',
              },
            },
            {
              tool: 'add_object',
              args: {
                id: 'compass',
                type: 'circle',
                x: 650,
                y: 430,
                radius: 20,
                fill: '#336699',
              },
            },
            {
              tool: 'coordinate_character_beats',
              args: {
                beats: [
                  {
                    tool: 'apply_character_action',
                    args: {
                      characterId: 'clockmaker',
                      action: 'wave',
                      startFrame: 0,
                      durationFrames: 60,
                    },
                  },
                  {
                    tool: 'apply_character_action',
                    args: {
                      characterId: 'guardian',
                      action: 'walk',
                      startFrame: 0,
                      durationFrames: 60,
                    },
                  },
                ],
              },
            },
            {
              tool: 'set_camera_keyframe',
              args: { property: 'x', frame: 0, value: 640 },
            },
            {
              tool: 'set_camera_keyframe',
              args: {
                property: 'x',
                frame: 120,
                value: 700,
                easing: 'ease-in-out',
              },
            },
          ],
          'Coordinate a simultaneous greeting and approach.',
        ),
      },
    ],
  };

  const proposal = await generateAnimationPlan(
    {
      prompt:
        'A glass city rises from a singing ocean, where a clockmaker meets a guardian and gives them a compass.',
      project,
      mode: 'story_generation',
    },
    {
      apiKey: 'server-test-secret',
      fetchImpl: async (url, options) => {
        captured = { url, options };
        return completion(outline);
      },
    },
  );
  const request = JSON.parse(captured.options.body);
  const userContext = JSON.parse(request.messages[1].content);

  assert.equal(captured.url, 'https://api.openai.com/v1/chat/completions');
  assert.match(request.messages[0].content, /unfamiliar concepts/i);
  assert.match(request.messages[0].content, /animator-story-outline/);
  assert.match(
    request.messages[0].content,
    /Target at least 48px of clear space between interacting character silhouettes/i,
  );
  assert.match(
    request.messages[0].content,
    /actual part dimensions, scale, rotation, transformed bounds, and every relevant animation frame/i,
  );
  assert.match(
    request.messages[0].content,
    /strict 32px minimum/i,
  );
  assert.deepEqual(userContext.assetLibrary, []);
  assert.equal(proposal.story.scenes.length, 2);
  assert.equal(proposal.story.scenes[0].transitionToNext.type, 'cross-dissolve');
  assert.equal(proposal.story.scenes[0].project.objects[0].id, 'clockmaker');
  assert.equal(
    proposal.story.scenes[1].project.objects.find((object) => object.id === 'clockmaker').x,
    300,
  );
  assert.equal(
    proposal.story.scenes[0].project.camera.keyframes.x.length,
    2,
  );
  assert.equal(proposal.story.continuity.entities.length, 3);
  assert.equal(
    proposal.story.continuity.entities.find((entity) => entity.id === 'compass')
      .sceneStates[1].ownerId,
    'guardian',
  );
  assert.ok(
    proposal.scenePlans[1].operations.some(
      (operation) => operation.tool === 'coordinate_character_beats',
    ),
  );
  assert.equal(Object.hasOwn(proposal.story.scenes[0].project, 'assets'), false);
  assert.deepEqual(proposal.assetIds, []);

  const currentStory = { name: 'Existing storyboard' };
  const baseStoryJson = JSON.stringify(currentStory);
  const appliedStories = [];
  const cancelledApplication = confirmAndApplyStoryGenerationProposal({
    proposal,
    currentStory,
    baseStoryJson,
    confirmApply: () => false,
    applyStory: (story) => appliedStories.push(story),
  });
  assert.deepEqual(cancelledApplication, { status: 'cancelled' });
  assert.deepEqual(appliedStories, []);

  const appliedApplication = confirmAndApplyStoryGenerationProposal({
    proposal,
    currentStory,
    baseStoryJson,
    confirmApply: () => true,
    applyStory: (story) => appliedStories.push(story),
  });
  assert.deepEqual(appliedApplication, { status: 'applied' });
  assert.deepEqual(
    appliedStories,
    [validateStoryGenerationProposal(proposal).story],
  );
  const staleApplication = confirmAndApplyStoryGenerationProposal({
    proposal,
    currentStory: { name: 'Changed storyboard' },
    baseStoryJson,
    confirmApply: () => {
      throw new Error('Stale proposals must not request confirmation.');
    },
    applyStory: () => {
      throw new Error('Stale proposals must not be applied.');
    },
  });
  assert.deepEqual(staleApplication, { status: 'stale' });

  const invalidEditedStory = structuredClone(proposal.story);
  invalidEditedStory.scenes[0].project.objects[0].x = -1000;
  assert.throws(
    () =>
      validateStoryGenerationProposal({
        ...proposal,
        story: invalidEditedStory,
      }),
    /composition issues/i,
  );
});

test('story-generation retries with rejected outline paths and converts the corrected outline', async () => {
  const validOutline = minimalStoryOutline();
  const invalidOutline = {
    ...validOutline,
    storyMetadata: { privateNote: 'must not be copied into diagnostics' },
  };
  const requests = [];
  const proposal = await generateAnimationPlan(
    {
      prompt: 'Create a short story about a meeting in a park.',
      project,
      mode: 'story_generation',
    },
    {
      provider: 'openrouter',
      apiKey: 'server-test-secret',
      model: 'test/story-outline-model',
      fetchImpl: async (url, options) => {
        requests.push({ url, body: JSON.parse(options.body) });
        return completion(requests.length === 1 ? invalidOutline : validOutline);
      },
    },
  );

  assert.equal(requests.length, 2);
  assert.equal(
    requests[0].url,
    'https://openrouter.ai/api/v1/chat/completions',
  );
  assert.equal(requests[0].body.response_format.type, 'json_schema');
  assert.equal(
    requests[0].body.response_format.json_schema.name,
    'animator_story_outline',
  );
  assert.deepEqual(
    requests[0].body.response_format.json_schema.schema.required,
    ['type', 'title', 'summary', 'entities', 'scenes'],
  );
  assert.equal(
    requests[0].body.response_format.json_schema.schema.additionalProperties,
    false,
  );
  const correction = JSON.parse(
    requests[1].body.messages.at(-1).content,
  );
  assert.match(correction.validationError, /\$\.storyMetadata/);
  assert.match(correction.correctionInstructions, /remove the unsupported properties/i);
  assert.match(correction.correctionInstructions, /\$\.storyMetadata/);
  assert.match(correction.correctionInstructions, /correction attempt 1 of 2/i);
  assert.match(requests[1].body.messages[0].content, /No additional properties are allowed/i);
  assert.equal(proposal.story.name, 'The Park Meeting');
  assert.equal(proposal.story.scenes.length, 2);
  assert.deepEqual(
    proposal.story.continuity.entities.map((entity) => entity.id),
    ['recurring-park-sign'],
  );
  assert.equal(proposal.scenePlans.length, 2);
});

test('story-generation identifies a missing path fill and retries with a corrected assembly', async () => {
  const outlineWithPaths = (includeFirstFill) => {
    const outline = minimalStoryOutline();
    for (const scene of outline.scenes) {
      scene.animationPlan.operations[0] = {
        tool: 'create_assembly',
        args: {
          id: 'recurring-park-sign',
          name: 'Park sign',
          x: 200,
          y: 200,
          components: [
            {
              id: 'route',
              type: 'path',
              x: 0,
              y: 0,
              ...(includeFirstFill ? { fill: '#336699' } : {}),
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
          ],
        },
      };
    }
    return outline;
  };
  const requests = [];
  const proposal = await generateAnimationPlan(
    {
      prompt: 'Create a short story about a meeting in a park.',
      project,
      mode: 'story_generation',
    },
    {
      provider: 'openrouter',
      apiKey: 'server-test-secret',
      model: 'test/story-outline-model',
      fetchImpl: async (url, options) => {
        const body = JSON.parse(options.body);
        requests.push(body);
        return completion(
          requests.length === 1
            ? outlineWithPaths(false)
            : outlineWithPaths(true),
        );
      },
    },
  );

  assert.equal(requests.length, 2);
  assert.match(
    requests[0].messages[0].content,
    /Every create_assembly component, including type:"path", must include id, type, x, y, and fill/,
  );
  assert.match(requests[0].messages[0].content, /"fill":"#3f9b62"/);

  const correction = JSON.parse(requests[1].messages.at(-1).content);
  assert.match(
    correction.validationError,
    /Operation 1 \(create_assembly\) failed: Tool arguments components item 1 \(component "route", type "path"\) is missing required "fill"/,
  );
  assert.match(
    correction.correctionInstructions,
    /Every create_assembly component, including type:"path".*never omit it/,
  );

  const assembly = proposal.story.scenes[0].project.objects.find(
    ({ id }) => id === 'recurring-park-sign',
  );
  assert.deepEqual(
    assembly.components.map(({ fill }) => fill),
    ['#336699', '#cc6633'],
  );
  assert.equal(proposal.story.scenes.length, 2);
});

test('planner gives walk_path retries an explicit assembly-target correction', async () => {
  const invalidPlan = {
    summary: 'Walk across the platform.',
    unsupportedCapabilities: [],
    operations: [
      { tool: 'add_object', args: { id: 'platform', type: 'rectangle', x: 100, y: 500, width: 400, height: 40, fill: '#aa8866' } },
      { tool: 'add_character', args: { id: 'walker', name: 'Walker', x: 120, y: 450 } },
      { tool: 'walk_path', args: { characterId: 'walker', pathObjectId: 'platform', pathComponentId: 'platform', startFrame: 0, endFrame: 60 } },
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      { tool: 'validate_project', args: {} },
    ],
  };
  const correctedPlan = {
    summary: 'Walk across the platform.',
    unsupportedCapabilities: [],
    operations: [
      { tool: 'create_assembly', args: { id: 'platform', name: 'Platform path', x: 100, y: 500, components: [{ id: 'route', type: 'path', x: 0, y: 0, fill: '#aa8866', points: [0, 0, 100, 0, 200, 0, 300, 0], closed: false }] } },
      { tool: 'add_character', args: { id: 'walker', name: 'Walker', x: 120, y: 450 } },
      { tool: 'walk_path', args: { characterId: 'walker', pathObjectId: 'platform', pathComponentId: 'route', startFrame: 0, endFrame: 60, startProgress: 0, endProgress: 1, stepFrames: 5, strideLength: 40 } },
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      { tool: 'validate_project', args: {} },
    ],
  };
  const requests = [];
  const plan = await generateAnimationPlan(
    { prompt: 'Make a character walk across a platform.', project, mode: 'scene' },
    {
      apiKey: 'server-test-secret',
      fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body);
        requests.push(body);
        return completion(requests.length === 1 ? invalidPlan : correctedPlan);
      },
    },
  );
  assert.equal(requests.length, 2);
  const correction = JSON.parse(requests[1].messages.at(-1).content);
  assert.match(correction.validationError, /walk_path.*platform.*must be a assembly/i);
  assert.match(correction.correctionInstructions, /exact component id/i);
  assert.match(correction.correctionInstructions, /set_keyframe root motion/i);
  assert.equal(plan.operations.find((operation) => operation.tool === 'walk_path').args.pathComponentId, 'route');
});

test('planner corrects a custom walk_path component using the assembly-declared ID', async () => {
  const planWithPathId = (pathComponentId) => ({
    summary: 'Walk along the custom route.',
    unsupportedCapabilities: [],
    operations: [
      {
        tool: 'create_assembly',
        args: {
          id: 'walkPath',
          name: 'Walk path',
          x: 100,
          y: 400,
          components: [{ id: 'route-a', type: 'path', x: 0, y: 0, fill: '#336699', points: [0, 0, 200, 0, 400, 20, 600, 0], closed: false }],
        },
      },
      { tool: 'add_character', args: { id: 'walker', name: 'Walker', x: 100, y: 300 } },
      { tool: 'walk_path', args: { characterId: 'walker', pathObjectId: 'walkPath', pathComponentId, startFrame: 0, endFrame: 30, stepFrames: 5 } },
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      { tool: 'validate_project', args: {} },
    ],
  });
  const requests = [];
  const plan = await generateAnimationPlan(
    { prompt: 'Make a character walk along a custom path.', project, mode: 'scene' },
    {
      apiKey: 'server-test-secret',
      fetchImpl: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return completion(planWithPathId(requests.length === 1 ? 'walkPath_surface' : 'route-a'));
      },
    },
  );
  assert.equal(requests.length, 2);
  const correction = JSON.parse(requests[1].messages.at(-1).content);
  assert.match(correction.validationError, /walkPath.*walkPath_surface.*route-a/i);
  assert.match(correction.correctionInstructions, /exact component id/i);
  assert.equal(
    plan.operations.find((operation) => operation.tool === 'walk_path').args.pathComponentId,
    'route-a',
  );
});

test('planner corrects a short custom path with a complete four-point path', async () => {
  const pathPlan = (points) => ({
    summary: 'Create a path.',
    unsupportedCapabilities: [],
    operations: [
      {
        tool: 'create_assembly',
        args: {
          id: 'route-assembly',
          name: 'Route assembly',
          x: 100,
          y: 100,
          components: [{ id: 'route', type: 'path', x: 0, y: 0, fill: '#336699', points }],
        },
      },
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      { tool: 'validate_project', args: {} },
    ],
  });
  const requests = [];
  const plan = await generateAnimationPlan(
    { prompt: 'Create a short editable path.', project, mode: 'scene' },
    {
      apiKey: 'server-test-secret',
      fetchImpl: async (_url, options) => {
        const body = JSON.parse(options.body);
        requests.push(body);
        return completion(
          pathPlan(
            requests.length === 1
              ? [0, 0, 100, 0]
              : [0, 0, 100, 20, 200, 40, 300, 60],
          ),
        );
      },
    },
  );

  assert.equal(requests.length, 2);
  const correction = JSON.parse(requests[1].messages.at(-1).content);
  assert.match(
    correction.validationError,
    /route.*points must contain at least 8 items; received 4/i,
  );
  assert.match(
    correction.correctionInstructions,
    /at least 8 numeric points values.*never provide only 4 numbers/i,
  );
  assert.deepEqual(
    plan.operations[0].args.components[0].points,
    [0, 0, 100, 20, 200, 40, 300, 60],
  );
});

test('planner stops after repeated invalid short-path corrections', async () => {
  const invalidPlan = {
    summary: 'Create a path.',
    unsupportedCapabilities: [],
    operations: [
      {
        tool: 'create_assembly',
        args: {
          id: 'route-assembly',
          name: 'Route assembly',
          x: 100,
          y: 100,
          components: [{ id: 'route', type: 'path', x: 0, y: 0, fill: '#336699', points: [0, 0, 100, 0, 200, 0] }],
        },
      },
    ],
  };
  const requests = [];
  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Create a short editable path.', project, mode: 'scene' },
      {
        apiKey: 'server-test-secret',
        fetchImpl: async (_url, options) => {
          requests.push(JSON.parse(options.body));
          return completion(invalidPlan);
        },
      },
    ),
    /points must contain at least 8 items; received 6.*attempt=3/i,
  );
  assert.equal(requests.length, 3);
});

test('story-generation retries moving-character composition conflicts with exact clearance feedback', async () => {
  const scenePlan = (boyEndX, waving = false) => {
    const operations = [
      {
        tool: 'add_character',
        args: { id: 'boy', x: 300, y: 350, name: 'Boy' },
      },
      {
        tool: 'add_character',
        args: { id: 'girl', x: 700, y: 350, name: 'Girl' },
      },
    ];
    if (boyEndX !== null) {
      operations.push(
        {
          tool: 'set_keyframe',
          args: { objectId: 'boy', property: 'x', frame: 0, value: 300 },
        },
        {
          tool: 'set_keyframe',
          args: {
            objectId: 'boy',
            property: 'x',
            frame: 60,
            value: boyEndX,
          },
        },
      );
    }
    if (waving) {
      operations.push(
        {
          tool: 'apply_character_action',
          args: {
            characterId: 'boy',
            action: 'wave',
            startFrame: 0,
            durationFrames: 30,
          },
        },
        {
          tool: 'apply_character_action',
          args: {
            characterId: 'girl',
            action: 'wave',
            startFrame: 0,
            durationFrames: 30,
          },
        },
      );
    }
    return {
      summary: 'The boy approaches the girl and they wave.',
      unsupportedCapabilities: [],
      operations: [
        ...operations,
        { tool: 'analyze_scene_quality', args: { timeline: true } },
        { tool: 'validate_project', args: {} },
      ],
    };
  };
  const outlineAt = (boyEndX) => ({
    type: 'animator-story-outline',
    title: 'A Park Greeting',
    summary: 'A boy approaches a girl and they wave.',
    unsupportedCapabilities: [],
    clarifications: [],
    entities: [
      {
        id: 'boy',
        kind: 'character',
        name: 'Boy',
        description: 'A boy wearing a blue shirt.',
      },
      {
        id: 'girl',
        kind: 'character',
        name: 'Girl',
        description: 'A girl wearing a yellow dress.',
      },
    ],
    scenes: [
      {
        name: 'Approach',
        summary: 'The boy walks toward the girl.',
        durationSeconds: 2,
        transitionToNext: { type: 'fade', durationFrames: 15 },
        appearances: [{ entityId: 'boy' }, { entityId: 'girl' }],
        animationPlan: scenePlan(boyEndX),
      },
      {
        name: 'Greeting',
        summary: 'The boy and girl wave to each other.',
        durationSeconds: 2,
        transitionToNext: { type: 'cut' },
        appearances: [{ entityId: 'boy' }, { entityId: 'girl' }],
        animationPlan: scenePlan(null, true),
      },
    ],
  });
  const requests = [];
  const proposal = await generateAnimationPlan(
    {
      prompt: 'A boy walks toward a girl in a park and they wave to each other.',
      project,
      mode: 'story_generation',
    },
    {
      provider: 'openrouter',
      apiKey: 'server-test-secret',
      model: 'test/story-outline-model',
      fetchImpl: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return completion(outlineAt(requests.length === 1 ? 620 : 500));
      },
    },
  );

  assert.equal(requests.length, 2);
  const correction = JSON.parse(requests[1].messages.at(-1).content);
  assert.match(correction.validationError, /measured 0px/);
  assert.match(correction.validationError, /at least 32px/);
  assert.equal(correction.compositionConflicts.length, 1);
  assert.deepEqual(
    (({ firstEntityId, firstEntityName, secondEntityId, secondEntityName,
      measuredClearancePx, requiredClearancePx, targetClearancePx,
      conflictingFrames, omittedConflictingFrameCount }) => ({
      firstEntityId, firstEntityName, secondEntityId, secondEntityName,
      measuredClearancePx, requiredClearancePx, targetClearancePx,
      conflictingFrames, omittedConflictingFrameCount,
    }))(correction.compositionConflicts[0]),
    {
      firstEntityId: 'boy', firstEntityName: 'Boy',
      secondEntityId: 'girl', secondEntityName: 'Girl',
      measuredClearancePx: 0, requiredClearancePx: 32, targetClearancePx: 48,
      conflictingFrames: [60], omittedConflictingFrameCount: 0,
    },
  );
  assert.equal(correction.compositionConflicts[0].requiredIncreasePx, 32);
  assert.ok(correction.compositionConflicts[0].firstBounds);
  assert.ok(correction.compositionConflicts[0].secondBounds);
  assert.ok(
    correction.compositionConflicts[0].controllingOperations.some(
      ({ tool }) => tool === 'add_character' || tool === 'set_keyframe',
    ),
  );
  assert.match(correction.correctionInstructions, /Composition validation failed/);
  assert.match(correction.correctionInstructions, /Boy \(boy\) and Girl \(girl\) have 0px clearance/);
  assert.match(
    correction.correctionInstructions,
    /Required minimum: 32px; target: 48px/,
  );
  assert.match(correction.correctionInstructions, /Aim for 48px clearance/);
  assert.match(correction.correctionInstructions, /set_keyframe values/i);
  assert.match(correction.correctionInstructions, /transformed bounds/i);
  assert.match(correction.correctionInstructions, /walking and waving animations/);
  assert.equal(correction.compositionCorrectionHistory.length, 1);
  assert.equal(
    proposal.story.scenes[0].project.objects.find((object) => object.id === 'boy').keyframes.x.at(-1).value,
    500,
  );
  assert.equal(proposal.story.scenes.length, 2);
});

test('planner diagnoses repeated composition corrections without stale-bound acceptance', async () => {
  const invalidPlan = {
    summary: 'Two characters stand together.',
    unsupportedCapabilities: [],
    operations: [
      { tool: 'add_character', args: { id: 'first', name: 'First', x: 300, y: 350 } },
      { tool: 'add_character', args: { id: 'second', name: 'Second', x: 320, y: 350 } },
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      { tool: 'validate_project', args: {} },
    ],
  };
  const requests = [];
  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Create two characters standing together.', project, mode: 'scene' },
      {
        apiKey: 'server-test-secret',
        fetchImpl: async (_url, options) => {
          requests.push(JSON.parse(options.body));
          const responsePlan = requests.length === 1
            ? invalidPlan
            : structuredClone(invalidPlan);
          if (requests.length > 1) {
            responsePlan.operations[0].args.x += 10;
            responsePlan.operations[1].args.x += 10;
          }
          return completion(responsePlan);
        },
      },
    ),
    /measured .*px.*attempt=3/i,
  );
  assert.equal(requests.length, 3);
  const finalCorrection = JSON.parse(requests[2].messages.at(-1).content);
  assert.equal(finalCorrection.compositionCorrectionHistory.length, 2);
  assert.equal(
    finalCorrection.compositionCorrectionHistory.at(-1).effectiveness.improved,
    false,
  );
  assert.equal(
    finalCorrection.compositionCorrectionHistory.at(-1).effectiveness.conflicts[0].geometryChanged,
    true,
  );
  assert.match(
    finalCorrection.correctionInstructions,
    /previous correction did not improve measured clearance/i,
  );
});

test('story-generation reports rejected field paths after bounded failed corrections', async () => {
  const invalidOutline = {
    ...minimalStoryOutline(),
    generationNotes: 'private value must not be logged',
  };
  const requests = [];
  await assert.rejects(
    generateAnimationPlan(
      {
        prompt: 'Create a short story about a meeting in a park.',
        project,
        mode: 'story_generation',
      },
      {
        provider: 'openrouter',
        apiKey: 'server-test-secret',
        model: 'test/story-outline-model',
        fetchImpl: async (url, options) => {
          requests.push(JSON.parse(options.body));
          return completion(invalidOutline);
        },
      },
    ),
    (error) => {
      assert.match(error.message, /\$\.generationNotes/);
      assert.doesNotMatch(error.message, /private value/);
      assert.deepEqual(
        error.providerMetadata.rejectedFieldPaths,
        ['$.generationNotes'],
      );
      return true;
    },
  );

  assert.equal(requests.length, 3);
  const retryMessages = requests.slice(1).map((request) =>
    JSON.parse(request.messages.at(-1).content),
  );
  assert.notDeepEqual(retryMessages[0], retryMessages[1]);
  assert.match(retryMessages[1].correctionInstructions, /correction attempt 2 of 2/i);
  assert.ok(
    retryMessages.every((message) =>
      message.validationError.includes('$.generationNotes'),
    ),
  );
});

test('story-transition planner receives only storyboard context and validates scene boundaries', async () => {
  let captured;
  const storyContext = {
    scenes: [
      {
        id: 'scene-a',
        name: 'Opening',
        durationSeconds: 4,
        transitionToNext: { type: 'cut' },
        nextSceneId: 'scene-b',
      },
      {
        id: 'scene-b',
        name: 'Ending',
        durationSeconds: 6,
        transitionToNext: { type: 'cut' },
        nextSceneId: null,
      },
    ],
  };
  const plan = await generateAnimationPlan(
    {
      prompt: 'Fade from the opening to the ending in blue.',
      mode: 'story_transition',
      storyContext,
    },
    {
      apiKey: 'server-test-secret',
      fetchImpl: async (url, options) => {
        captured = { url, options };
        return completion({
          summary: 'Fade through blue.',
          unsupportedCapabilities: [],
          operations: [{
            tool: 'set_scene_transition',
            args: {
              fromSceneId: 'scene-a',
              toSceneId: 'scene-b',
              transition: {
                type: 'fade',
                durationFrames: 30,
                color: '#0000ff',
              },
            },
          }],
        });
      },
    },
  );

  const request = JSON.parse(captured.options.body);
  assert.deepEqual(Object.keys(JSON.parse(request.messages[1].content)), [
    'request',
    'storyboard',
  ]);
  assert.match(request.messages[0].content, /scene projects/i);
  assert.deepEqual(plan.operations[0].args.transition, {
    type: 'fade',
    durationFrames: 30,
    color: '#0000ff',
  });
});

test('story-transition planner rejects non-adjacent scene targets after bounded corrections', async () => {
  const storyContext = {
    scenes: [
      {
        id: 'scene-a',
        name: 'Opening',
        durationSeconds: 4,
        transitionToNext: { type: 'cut' },
        nextSceneId: 'scene-b',
      },
      {
        id: 'scene-b',
        name: 'Middle',
        durationSeconds: 4,
        transitionToNext: { type: 'cut' },
        nextSceneId: 'scene-c',
      },
      {
        id: 'scene-c',
        name: 'Ending',
        durationSeconds: 4,
        transitionToNext: { type: 'cut' },
        nextSceneId: null,
      },
    ],
  };
  let calls = 0;
  await assert.rejects(
    generateAnimationPlan(
      {
        prompt: 'Add a fade before the ending.',
        mode: 'story_transition',
        storyContext,
      },
      {
        apiKey: 'server-test-secret',
        fetchImpl: async () => {
          calls += 1;
          return completion({
            summary: 'Fade into the ending.',
            unsupportedCapabilities: [],
            operations: [{
              tool: 'set_scene_transition',
              args: {
                fromSceneId: 'scene-a',
                toSceneId: 'scene-c',
                transition: { type: 'fade', durationFrames: 30 },
              },
            }],
          });
        },
      },
    ),
    /next scene in storyboard order/,
  );
  assert.equal(calls, 3);
});

// Unit test: Verify that planner prompt includes metadata for user-imported assets and exposes the add_image_object tool.
test('planner receives imported artwork metadata and the image placement tool', async () => {
  // Create project containing an imported SVG cloud asset.
  const artworkProject = createProject([], 'Planner artwork test', 10, [
    // Asset metadata definition.
    {
      // Asset ID.
      id: 'asset-cloud',
      // Asset filename.
      name: 'cloud.svg',
      // MIME type.
      mimeType: 'image/svg+xml',
      // Base64 encoded dummy SVG data URL.
      dataUrl: `data:image/svg+xml;base64,${Buffer.from(
        // Vector image string.
        '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"/>',
      // Convert to base64.
      ).toString('base64')}`,
      // Kind vector.
      kind: 'vector',
      // Category environment.
      category: 'environment',
      // Tags.
      tags: ['cloud', 'sky'],
      // Center origin point.
      origin: { x: 0.5, y: 0.5 },
      // Sub-parts.
      editableParts: ['puff-left', 'puff-right'],
      // Width.
      width: 120,
      // Height.
      height: 60,
    // Close asset.
    },
  // Close assets array.
  ]);
  // Add an image object to the project referencing the asset.
  artworkProject.objects.push({
    // Object ID.
    id: 'placed-cloud',
    // Shape type image.
    type: 'image',
    // Linked asset ID.
    assetId: 'asset-cloud',
    // Center horizontal coordinate.
    x: 640,
    // Center vertical coordinate.
    y: 360,
    // Width.
    width: 120,
    // Height.
    height: 60,
    // Normalized origin x.
    originX: 0.5,
    // Normalized origin y.
    originY: 0.5,
  // Close object.
  });
  // Variable to capture messages sent to provider.
  let messages;
  // Generate animation plan with cloud artwork.
  await generateAnimationPlan(
    // Input parameters.
    { prompt: 'Place the cloud artwork.', project: artworkProject },
    // Provider options.
    {
      // API key.
      apiKey: 'test-key',
      // Mock fetch implementation.
      fetchImpl: async (_url, options) => {
        // Capture message list from request body.
        messages = JSON.parse(options.body).messages;
        // Return dummy completion.
        return completion({
          // Summary text.
          summary: 'Place the imported cloud asset.',
          // Unsupported capabilities.
          unsupportedCapabilities: [],
          // Operations list.
          operations: [],
        // Close completion content.
        });
      // End of fetchImpl.
      },
    // Close options.
    },
  // Close generateAnimationPlan.
  );

  // Assert system prompt includes add_image_object tool specification.
  assert.match(messages[0].content, /add_image_object/);
  // Extract project context serialized in user prompt.
  const context = JSON.parse(messages[1].content).currentProject;
  // Verify the compact asset-search entry retains all metadata needed for placement.
  assert.equal(context.assetSearch.importedArtwork[0].id, 'asset-cloud');
  assert.equal(context.assetSearch.importedArtwork[0].kind, 'vector');
  assert.equal(context.assetSearch.importedArtwork[0].category, 'environment');
  assert.deepEqual(context.assetSearch.importedArtwork[0].tags, ['cloud', 'sky']);
  assert.deepEqual(context.assetSearch.importedArtwork[0].origin, { x: 0.5, y: 0.5 });
  assert.deepEqual(context.assetSearch.importedArtwork[0].editableParts, ['puff-left', 'puff-right']);
  // Verify placed image object references asset ID.
  assert.equal(context.objects[0].assetId, 'asset-cloud');
  // Verify image originX is preserved.
  assert.equal(context.objects[0].originX, 0.5);
  // Verify image originY is preserved.
  assert.equal(context.objects[0].originY, 0.5);
  // Verify image width is preserved.
  assert.equal(context.objects[0].width, 120);
  // Verify heavy base64 dataUrl is stripped from prompt context to save tokens.
  assert.doesNotMatch(messages[1].content, /data:image/);
// End of test.
});

// Unit test: Verify that planner prompt includes editable template subcomponents and accurate pose capabilities.
test('planner receives editable template geometry and accurate pose capabilities', async () => {
  // Create tree assembly object at (100, 500).
  const tree = createObjectFromTemplate('tree', 'tree-1', 100, 500);
  // Variable to capture outgoing prompt messages.
  let messages;
  // Generate animation plan.
  await generateAnimationPlan(
    // Input parameters.
    {
      // User prompt requesting waving character near tree.
      prompt: 'Place the tree and have the character wave.',
      // Project containing the tree object.
      project: createProject([tree], 'Planner geometry test'),
    // Close input.
    },
    // Options.
    {
      // Mock API key.
      apiKey: 'test-key',
      // Mock fetch implementation.
      fetchImpl: async (_url, options) => {
        // Capture request messages.
        messages = JSON.parse(options.body).messages;
        // Return dummy completion.
        return completion({
          // Summary text.
          summary: 'A supported wave plan.',
          // Unsupported capabilities.
          unsupportedCapabilities: [],
          // Operations.
          operations: [],
        // Close completion.
        });
      // End of fetchImpl.
      },
    // Close options.
    },
  // Close generateAnimationPlan.
  );

  // Extract current project context sent to LLM.
  const currentProject = JSON.parse(messages[1].content).currentProject;
  // Locate tree trunk subcomponent in the project context.
  const trunk = currentProject.objects[0].components.find((part) =>
    // Match trunk ID.
    part.id.endsWith('_trunk'),
  // Close find callback.
  );
  // Assert trunk local x coordinate is 0.
  assert.equal(trunk.x, 0);
  // Assert trunk local y coordinate is 42.
  assert.equal(trunk.y, 42);
  // Assert trunk width is 28.
  assert.equal(trunk.width, 28);
  // Assert trunk height is 100.
  assert.equal(trunk.height, 100);
  // Assert system prompt confirms that waving pose is supported.
  assert.match(messages[0].content, /waving pose is supported/i);
  // Assert system prompt warns model about handling missing requested scenery.
  assert.match(messages[0].content, /missing requested scenery/i);
// End of test.
});

// Unit test: Verify that planner searches user prompt keywords against registered templates and imported assets, ranking relevant items.
test('planner searches scene requests against templates and imported artwork', async () => {
  // Create test project with an imported vintage lamp asset.
  const projectWithAssets = createProject([], 'Asset search test', 10, [
    // Asset metadata.
    {
      // Asset ID.
      id: 'asset-lamp',
      // Asset filename.
      name: 'vintage-park-lamp.svg',
      // Vector MIME type.
      mimeType: 'image/svg+xml',
      // Base64 encoded SVG image.
      dataUrl: `data:image/svg+xml;base64,${Buffer.from(
        // Minimal SVG lamp graphic.
        '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="180"/>',
      // Convert to base64.
      ).toString('base64')}`,
      // Kind vector.
      kind: 'vector',
      // Category environment.
      category: 'environment',
      // Search tags.
      tags: ['lamp', 'streetlight', 'park'],
      // Bottom-center origin.
      origin: { x: 0.5, y: 1 },
      // Sub-part IDs.
      editableParts: ['post', 'globe'],
      // Width.
      width: 100,
      // Height.
      height: 180,
    // Close asset.
    },
  // Close assets array.
  ]);
  // Variable to capture outgoing prompt messages.
  let messages;
  // Generate animation plan with park prompt mentioning flower beds, path, and lamp.
  await generateAnimationPlan(
    // Input parameters.
    {
      // User prompt text.
      prompt: 'Create a public park with flower beds and a winding path; use a lamp.',
      // Project with lamp asset.
      project: projectWithAssets,
    // Close input.
    },
    // Options.
    {
      // API key.
      apiKey: 'test-key',
      // Mock fetch implementation.
      fetchImpl: async (_url, options) => {
        // Capture request messages.
        messages = JSON.parse(options.body).messages;
        // Return dummy completion building park scene.
        return completion({
          // Summary text.
          summary: 'A park assembled from available assets.',
          // Unsupported capabilities.
          unsupportedCapabilities: [],
          // Operations creating path, flowers, and lamp.
          operations: [
            // Create park path curve.
            {
              // Tool name.
              tool: 'create_template',
              // Arguments.
              args: {
                // Object ID.
                id: 'park-path',
                // Template ID.
                templateId: 'park-path-curve',
                // Position x.
                x: 640,
                // Position y.
                y: 540,
                // Depth role.
                depthRole: 'midground',
              // Close args.
              },
            // Close operation.
            },
            // Generate two flower clusters at different x positions.
            ...['flowers-1', 'flowers-2'].map((id) => ({
              // Tool name.
              tool: 'create_template',
              // Arguments.
              args: {
                // Flower cluster ID.
                id,
                // Template ID.
                templateId: 'flower-cluster',
                // Position x (300 for first, 980 for second).
                x: id.endsWith('1') ? 300 : 980,
                // Position y.
                y: 680,
              // Close args.
              },
            // Close mapped operation.
            })),
            // Create park lamp object.
            {
              // Tool name.
              tool: 'create_template',
              // Arguments.
              args: {
                // Lamp object ID.
                id: 'lamp-1',
                // Template ID.
                templateId: 'park-lamp',
                // Position x.
                x: 1080,
                // Position y.
                y: 280,
              // Close args.
              },
            // Close operation.
            },
          // Close operations list.
          ],
        // Close completion content.
        });
      // End of fetchImpl.
      },
    // Close options.
    },
  // Close generateAnimationPlan.
  );

  // Extract project context serialized in user prompt.
  const context = JSON.parse(messages[1].content).currentProject;
  // Map template search results to their template IDs.
  const templateIds = context.assetSearch.registeredTemplates.map(
    // Return ID.
    ({ id }) => id,
  // Close map callback.
  );
  // Assert flower template matched keyword search.
  assert.ok(templateIds.includes('flower'));
  // Assert flower-cluster template matched keyword search.
  assert.ok(templateIds.includes('flower-cluster'));
  // Assert park-path template matched keyword search.
  assert.ok(templateIds.includes('park-path'));
  // Assert park-path-curve template matched keyword search.
  assert.ok(templateIds.includes('park-path-curve'));
  // Assert park-lamp template matched keyword search.
  assert.ok(templateIds.includes('park-lamp'));
  // Assert all matched templates have a match score greater than 0.
  assert.ok(
    // Verify every matched template.
    context.assetSearch.registeredTemplates.every(
      // Match score condition.
      ({ matchScore }) => matchScore > 0,
    // Close every callback.
    ),
  // Close assert.ok.
  );
  // Retrieve park-backdrop from search results.
  const backdrop = context.assetSearch.registeredTemplates.find(
    // Match ID.
    ({ id }) => id === 'park-backdrop',
  // Close find callback.
  );
  // Assert backdrop was included in relevant assets.
  assert.ok(backdrop);
  // Search results are references only; full metadata remains in the system
  // capability registry and is not duplicated in the user context.
  assert.deepEqual(Object.keys(backdrop).sort(), ['id', 'matchScore']);
  assert.equal(backdrop.editablePartIds, undefined);
  assert.match(messages[0].content, /"id":"park-backdrop"/);
  assert.match(messages[0].content, /"editablePartIds":\["sky"/);
  assert.match(messages[0].content, /distant_treeline/);
  assert.match(messages[0].content, /natural parks may use park-backdrop.*when the story calls for it/i);
  assert.doesNotMatch(messages[0].content, /never add a city skyline/i);
  // Assert imported lamp asset was found and ranked.
  assert.deepEqual(
    // Map imported artwork IDs.
    context.assetSearch.importedArtwork.map(({ id }) => id),
    // Expected ID list.
    ['asset-lamp'],
  // Close assert.deepEqual.
  );
  // Assert imported artwork width is provided in search summary.
  assert.equal(context.assetSearch.importedArtwork[0].width, 100);
  // Assert raw image bytes/dataUrl are excluded from prompt body.
  assert.doesNotMatch(messages[1].content, /data:image/);
  // Assert system prompt forbids silent substitution of unrelated templates.
  assert.match(messages[0].content, /never silently substitute unrelated/i);
// End of test.
});

// Unit test: Verify that planner validates returned coordinates and retries with a corrective prompt when an object is placed off-stage.
test('planner corrects off-stage curved-path placement before returning a plan', async () => {
  // Call counter tracking number of requests made to LLM.
  let callCount = 0;
  // Variable to capture corrective feedback message sent to LLM on retry.
  let correctionRequest;
  // Helper to build a plan placing the curved path at (x, y).
  const planAt = (x, y) => ({
    // Plan summary.
    summary: 'A continuous park path.',
    // Empty unsupported capabilities.
    unsupportedCapabilities: [],
    // Operations list.
    operations: [
      // Create template operation.
      {
        // Tool name.
        tool: 'create_template',
        // Arguments.
        args: {
          // Object ID.
          id: 'walkway',
          // Template ID.
          templateId: 'park-path-curve',
          // Position x.
          x,
          // Position y.
          y,
          // Depth role.
          depthRole: 'midground',
        // Close args.
        },
      // Close operation.
      },
    // Close operations.
    ],
  // Close planAt helper return.
  });

  // Generate animation plan for a winding path scene.
  const result = await generateAnimationPlan(
    // Input parameters.
    {
      // Prompt text.
      prompt: 'Create a park with a continuous winding path in background, midground, and foreground layers.',
      // Base project.
      project,
    // Close input.
    },
    // Options.
    {
      // Mock API key.
      apiKey: 'test-key',
      // Mock fetch implementation.
      fetchImpl: async (_url, options) => {
        // Increment call count.
        callCount += 1;
        // On first attempt, simulate bad LLM response placing path at invalid (0, 0) off-stage coordinate.
        if (callCount === 1) {
          // Return bad placement plan.
          return completion(planAt(0, 0));
        // End of first call branch.
        }
        // Capture correction prompt on second attempt.
        correctionRequest = JSON.parse(options.body).messages.at(-1).content;
        // Return corrected plan placing path on stage at (640, 540).
        return completion(planAt(640, 540));
      // End of fetchImpl.
      },
    // Close options.
    },
  // Close generateAnimationPlan.
  );

  // Assert planner made exactly 2 attempts (initial + 1 retry).
  assert.equal(callCount, 2);
  const correction = JSON.parse(correctionRequest);
  assert.match(correction.validationError, /must stay within the 1280x720 stage/i);
  assert.deepEqual(correction.stageBoundaryConflicts, [
    {
      objectId: 'walkway',
      objectName: 'Curved Park Path walkway',
      boundingBox: {
        left: -621,
        right: 621,
        top: -117,
        bottom: 96,
      },
      stage: { width: 1280, height: 720 },
      overflow: { left: 621, top: 117, right: 0, bottom: 0 },
    },
  ]);
  assert.match(
    correction.correctionInstructions,
    /actual bounding box left=-621, top=-117, right=621, bottom=96/i,
  );
  assert.match(
    correction.correctionInstructions,
    /overflow=left=621px, top=117px/i,
  );
  // Assert returned plan has corrected x position (640).
  assert.equal(result.operations[0].args.x, 640);
  // Assert returned plan has corrected y position (540).
  assert.equal(result.operations[0].args.y, 540);
// End of test.
});

test('planner retries an explicit layer-order violation with the exact constraint', async () => {
  let callCount = 0;
  let retryContext;
  const plan = (corrected) => ({
    summary: 'Two layered scene elements.',
    unsupportedCapabilities: [],
    operations: [
      {
        tool: 'add_object',
        args: {
          id: 'foreground',
          type: 'rectangle',
          x: 100,
          y: 100,
          width: 100,
          height: 100,
          fill: '#336699',
        },
      },
      {
        tool: 'add_object',
        args: {
          id: 'background',
          type: 'rectangle',
          x: 120,
          y: 120,
          width: 100,
          height: 100,
          fill: '#993366',
        },
      },
      ...(corrected
        ? [{ tool: 'reorder_layer', args: { objectId: 'background', index: 0 } }]
        : []),
      {
        tool: 'analyze_scene_quality',
        args: {
          layerConstraints: [
            { behindObjectId: 'background', inFrontOfObjectId: 'foreground' },
          ],
        },
      },
    ],
  });

  const result = await generateAnimationPlan(
    { prompt: 'Layer the backdrop behind the foreground.', project },
    {
      apiKey: 'test-key',
      fetchImpl: async (_url, options) => {
        callCount += 1;
        const messages = JSON.parse(options.body).messages;
        if (callCount === 2) retryContext = JSON.parse(messages.at(-1).content);
        return completion(plan(callCount > 1));
      },
    },
  );

  assert.equal(callCount, 2);
  assert.deepEqual(retryContext.layerOrderConflicts, [
    {
      behindObjectId: 'background',
      inFrontOfObjectId: 'foreground',
      message:
        'Explicit layer-order constraint violated: "background" must be behind "foreground".',
    },
  ]);
  assert.match(retryContext.correctionInstructions, /use reorder_layer/i);
  assert.ok(
    result.operations.some(
      (operation) =>
        operation.tool === 'reorder_layer' &&
        operation.args.objectId === 'background' &&
        operation.args.index === 0,
    ),
  );
});

test('story generation retries stage-boundary failures with exact object diagnostics', async () => {
  const invalidOutline = minimalStoryOutline();
  invalidOutline.scenes[0].animationPlan.operations[0].args = {
    ...invalidOutline.scenes[0].animationPlan.operations[0].args,
    x: -10,
  };
  const validOutline = minimalStoryOutline();
  const requests = [];
  const proposal = await generateAnimationPlan(
    {
      prompt: 'Create a short story about a meeting in a park.',
      project,
      mode: 'story_generation',
    },
    {
      provider: 'openrouter',
      apiKey: 'server-test-secret',
      model: 'test/story-outline-model',
      fetchImpl: async (_url, options) => {
        requests.push(JSON.parse(options.body));
        return completion(requests.length === 1 ? invalidOutline : validOutline);
      },
    },
  );

  assert.equal(requests.length, 2);
  const correction = JSON.parse(requests[1].messages.at(-1).content);
  assert.deepEqual(correction.stageBoundaryConflicts, [
    {
      objectId: 'recurring-park-sign',
      objectName: 'recurring-park-sign',
      boundingBox: { left: -34, right: 14, top: 176, bottom: 224 },
      stage: { width: 1280, height: 720 },
      overflow: { left: 34, top: 0, right: 0, bottom: 0 },
    },
  ]);
  assert.match(correction.correctionInstructions, /Stage-boundary validation failed/);
  assert.match(
    correction.correctionInstructions,
    /recurring-park-sign \(recurring-park-sign\)/,
  );
  assert.match(correction.correctionInstructions, /overflow=left=34px/);
  assert.equal(proposal.story.scenes.length, 2);
});

// Unit test: Verify that planner retries when characters are placed too closely together, prompting for proper character spacing.
test('planner retries overlapping character placement before returning a park scene', async () => {
  // Call counter for LLM interactions.
  let callCount = 0;
  // Variable to capture correction prompt text.
  let correctionRequest;
  // Helper to construct plan with two characters at specified horizontal separation.
  const planAt = (secondX) => ({
    // Summary.
    summary: 'Place two children with room between them.',
    // Unsupported capabilities.
    unsupportedCapabilities: [],
    // Operations list.
    operations: [
      // First character placed at x=500.
      {
        // Tool name.
        tool: 'add_character',
        // Arguments.
        args: { id: 'child-1', x: 500, y: 430, name: 'Child One' },
      // Close first character.
      },
      // Second character placed at specified coordinate secondX.
      {
        // Tool name.
        tool: 'add_character',
        // Arguments.
        args: { id: 'child-2', x: secondX, y: 430, name: 'Child Two' },
      // Close second character.
      },
    // Close operations array.
    ],
  // Close planAt helper return.
  });
  // Generate animation plan for park scene with two characters.
  const result = await generateAnimationPlan(
    // Input parameters.
    {
      // Prompt text.
      prompt: 'Create a public park with two characters standing apart.',
      // Base project.
      project,
    // Close input.
    },
    // Options.
    {
      // Mock API key.
      apiKey: 'test-key',
      // Mock fetch implementation.
      fetchImpl: async (_url, options) => {
        // Increment call count.
        callCount += 1;
        // On first attempt, simulate bad LLM response with x=520 (only 20px apart, overlapping).
        if (callCount === 1) return completion(planAt(520));
        // Capture correction message on retry.
        correctionRequest = JSON.parse(options.body).messages.at(-1).content;
        // Return valid separated plan with second character at x=850.
        return completion(planAt(850));
      // End of fetchImpl.
      },
    // Close options.
    },
  // Close generateAnimationPlan.
  );

  // Assert exactly 2 LLM requests occurred.
  assert.equal(callCount, 2);
  // Assert corrective feedback explicitly prompted for at least 32px of clear spacing.
  assert.match(correctionRequest, /need at least 32px of clear space/i);
  // Assert final returned plan uses the corrected x coordinate 850.
  assert.equal(result.operations[1].args.x, 850);
// End of test.
});

test('planner expands to compact full-project context after repeated focused retries and remains bounded', async () => {
  const bicycle = createObjectFromTemplate('bicycle', 'bike', 620, 500);
  const tree = createObjectFromTemplate('tree', 'tree-1', 120, 300);
  const retryProject = createProject([bicycle, tree], 'Retry expansion test');
  let callCount = 0;
  let thirdRequest;

  const invalidPlan = {
    summary: 'Repeated invalid repair',
    unsupportedCapabilities: [],
    operations: [
      {
        tool: 'set_object_property',
        args: {
          objectId: 'bike',
          property: 'invalidProperty',
          value: 1,
        },
      },
    ],
  };
  const validPlan = {
    summary: 'Move the bicycle safely.',
    unsupportedCapabilities: [],
    operations: [
      {
        tool: 'set_object_property',
        args: {
          objectId: 'bike',
          property: 'x',
          value: 640,
        },
      },
    ],
  };

  const result = await generateAnimationPlan(
    {
      prompt: 'Move the existing bicycle safely.',
      project: retryProject,
    },
    {
      apiKey: 'test-key',
      fetchImpl: async (_url, options) => {
        callCount += 1;
        if (callCount === 3) {
          thirdRequest = JSON.parse(options.body);
        }
        return completion(callCount < 3 ? invalidPlan : validPlan);
      },
    },
  );

  assert.equal(callCount, 3);
  assert.equal(result.operations[0].args.property, 'x');
  assert.equal(result.operations[0].args.value, 640);
  const thirdProject =
    JSON.parse(thirdRequest.messages[1].content).currentProject;
  assert.equal(thirdProject.objects.length, 2);
  assert.equal(thirdProject.contextScope.includes('expanded validation retry'), true);
});

test('planner stops after the bounded correction-attempt limit', async () => {
  let callCount = 0;
  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Change the bicycle.', project },
      {
        apiKey: 'test-key',
        fetchImpl: async () => {
          callCount += 1;
          return completion({
            summary: 'Invalid plan',
            unsupportedCapabilities: [],
            operations: [
              {
                tool: 'set_object_property',
                args: {
                  objectId: 'missing-object',
                  property: 'x',
                  value: 1,
                },
              },
            ],
          });
        },
      },
    ),
    /No scene object exists/,
  );
  assert.equal(callCount, 3);
});

// Unit test: Verify that planner correctly identifies when no templates or assets match the user's prompt and informs the model to list unsupported capabilities.
test('planner identifies when no registered or imported asset matches the request', async () => {
  // Variable to capture outgoing prompt messages.
  let messages;
  // Generate animation plan for a mythical/non-existent observatory request.
  await generateAnimationPlan(
    // Input parameters.
    {
      // Prompt text requesting non-existent asset.
      prompt: 'Create a unicorn observatory.',
      // Base project.
      project,
    // Close input.
    },
    // Options.
    {
      // Mock API key.
      apiKey: 'test-key',
      // Mock fetch implementation.
      fetchImpl: async (_url, options) => {
        // Capture request messages.
        messages = JSON.parse(options.body).messages;
        // Return completion acknowledging missing capabilities.
        return completion({
          // Summary text.
          summary: 'The exact requested asset is unavailable.',
          // Unsupported capability explanation.
          unsupportedCapabilities: ['A unicorn observatory asset is unavailable.'],
          // Empty operations list.
          operations: [],
        // Close completion content.
        });
      // End of fetchImpl.
      },
    // Close options.
    },
  // Close generateAnimationPlan.
  );

  // Extract project context serialized in user prompt.
  const context = JSON.parse(messages[1].content).currentProject;
  // Verify registeredTemplates search results are empty.
  assert.deepEqual(context.assetSearch.registeredTemplates, []);
  // Verify importedArtwork search results are empty.
  assert.deepEqual(context.assetSearch.importedArtwork, []);
  // Verify system prompt instructs model to disclose missing assets in unsupportedCapabilities.
  assert.match(messages[0].content, /list the missing asset\/capability/i);
// End of test.
});

// Unit test: Verify that planner automatically infers and injects dependency edges between operations when an action targets a character created earlier.
test('planner returns validated plans with inferred dependency edges', async () => {
  // Generate animation plan with character creation and wave action without explicit dependsOn.
  const result = await generateAnimationPlan(
    // Input parameters.
    { prompt: 'Add a boy and make him wave.', project },
    // Options.
    {
      // Mock API key.
      apiKey: 'test-key',
      // Mock fetch implementation returning two operations.
      fetchImpl: async () =>
        // Return completion.
        completion({
          // Summary text.
          summary: 'Add a character and make him wave.',
          // Empty limitations list.
          unsupportedCapabilities: [],
          // Operations list.
          operations: [
            // Operation 0: Create boy character.
            {
              // Tool name.
              tool: 'add_character',
              // Arguments.
              args: { id: 'boy_1', x: 400, y: 300, name: 'Boy' },
            // Close operation 0.
            },
            // Operation 1: Apply wave action to boy.
            {
              // Tool name.
              tool: 'apply_character_action',
              // Arguments without dependsOn.
              args: {
                // Character ID.
                characterId: 'boy_1',
                // Action name.
                action: 'wave',
                // Start frame.
                startFrame: 0,
                // Duration in frames.
                durationFrames: 30,
              // Close args.
              },
            // Close operation 1.
            },
          // Close operations list.
          ],
        // Close completion content.
        }),
    // Close options.
    },
  // Close generateAnimationPlan.
  );

  // Verify that operation 1 was automatically assigned dependency on operation 0 ([0]).
  assert.deepEqual(result.operations[1].dependsOn, [0]);
// End of test.
});

test('planner reports missing credentials without calling the provider', async () => {
  let called = false;
  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Wave', project },
      {
        apiKey: '',
        fetchImpl: async () => {
          called = true;
        },
      },
    ),
    /set OPENAI_API_KEY/i,
  );
  assert.equal(called, false);
});

test('planner uses OpenRouter endpoint and model when configured', async () => {
  let captured;
  await generateAnimationPlan(
    { prompt: 'Make a scene', project },
    {
      provider: 'openrouter',
      apiKey: 'test-openrouter-key',
      model: 'openai/gpt-4o-mini',
      fetchImpl: async (url, options) => {
        captured = { url, options };
        return completion({
          summary: 'A valid test plan.',
          unsupportedCapabilities: [],
          operations: [],
        });
      },
    },
  );

  assert.equal(
    captured.url,
    'https://openrouter.ai/api/v1/chat/completions',
  );
  assert.equal(captured.options.headers['X-Title'], 'Animator 2D Scene Editor');
  assert.equal(
    JSON.parse(captured.options.body).model,
    'openai/gpt-4o-mini',
  );
  assert.deepEqual(JSON.parse(captured.options.body).provider, {
    require_parameters: true,
  });
  assert.deepEqual(
    JSON.parse(captured.options.body).response_format,
    { type: 'json_object' },
  );
});

test('planner defaults to the free OpenRouter model with JSON-mode support', async () => {
  const originalModel = process.env.OPENROUTER_MODEL;
  process.env.OPENROUTER_MODEL = '';
  let captured;
  try {
    await generateAnimationPlan(
      { prompt: 'Make a scene', project },
      {
        provider: 'openrouter',
        apiKey: 'test-openrouter-key',
        fetchImpl: async (url, options) => {
          captured = { url, options };
          return completion({
            summary: 'A valid test plan.',
            unsupportedCapabilities: [],
            operations: [],
          });
        },
      },
    );
  } finally {
    if (originalModel === undefined) delete process.env.OPENROUTER_MODEL;
    else process.env.OPENROUTER_MODEL = originalModel;
  }

  assert.equal(
    JSON.parse(captured.options.body).model,
    'nvidia/nemotron-3.5-super-vl:free',
  );
});

test('planner rejects OpenRouter endpoints that cannot provide structured output', async () => {
  let captured;
  let calls = 0;
  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Make a scene', project },
      {
        provider: 'openrouter',
        apiKey: 'test-openrouter-key',
        model: 'test/unsupported:free',
        fetchImpl: async (url, options) => {
          calls += 1;
          captured = { url, options };
          return {
            ok: false,
            status: 404,
            headers: { get: () => 'application/json' },
            text: async () =>
              JSON.stringify({
                error: {
                  message:
                    'No endpoints found that support the requested parameters.',
                },
              }),
          };
        },
      },
    ),
    /model "test\/unsupported:free".*no endpoint supporting the structured JSON parameters/i,
  );

  assert.equal(calls, 1);
  assert.deepEqual(JSON.parse(captured.options.body).provider, {
    require_parameters: true,
  });
});

test('planner honors the configured provider and reports its missing key', async () => {
  const originalProvider = process.env.LLM_PROVIDER;
  const originalOpenRouterKey = process.env.OPENROUTER_API_KEY;
  const originalOpenAIKey = process.env.OPENAI_API_KEY;
  delete process.env.OPENROUTER_API_KEY;
  delete process.env.OPENAI_API_KEY;
  process.env.LLM_PROVIDER = 'openrouter';
  try {
    await assert.rejects(
      generateAnimationPlan({ prompt: 'Make a scene', project }),
      /set OPENROUTER_API_KEY/i,
    );
  } finally {
    if (originalProvider === undefined) delete process.env.LLM_PROVIDER;
    else process.env.LLM_PROVIDER = originalProvider;
    if (originalOpenRouterKey === undefined) {
      delete process.env.OPENROUTER_API_KEY;
    } else {
      process.env.OPENROUTER_API_KEY = originalOpenRouterKey;
    }
    if (originalOpenAIKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = originalOpenAIKey;
  }
});

function validRepairPlan() {
  return {
    summary: 'The scene is valid and needs no repair.',
    unsupportedCapabilities: [],
    operations: [
      { tool: 'validate_project', args: {} },
      { tool: 'analyze_scene_quality', args: { timeline: true } },
    ],
  };
}

test('planner rejects malformed JSON and unknown tool calls', async () => {
  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Wave', project },
      {
        apiKey: 'test-key',
        fetchImpl: async () => ({
          ok: true,
          json: async () => ({
            choices: [{ message: { content: '{broken json' } }],
          }),
        }),
      },
    ),
    /malformed plan json/i,
  );
  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Wave', project },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          completion({
            summary: 'Unsupported',
            unsupportedCapabilities: [],
            operations: [{ tool: 'execute_script', args: { script: 'x' } }],
          }),
      },
    ),
    /unsupported tool/i,
  );
  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Make a character transparent', project },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          completion({
            summary: 'Invalid transform',
            unsupportedCapabilities: [],
            operations: [
              {
                tool: 'set_character_transform',
                args: {
                  characterId: 'missing-character',
                  properties: { opacity: 2 },
                },
              },
            ],
          }),
      },
    ),
    /Operation 1 .* no scene object/i,
  );
});

test('planner retries a malformed provider JSON envelope and accepts a valid retry', async () => {
  let calls = 0;
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    const result = await generateAnimationPlan(
      { mode: 'repair', prompt: 'Repair the blank scene.', project },
      {
        apiKey: 'test-key',
        fetchImpl: async () => {
          calls += 1;
          if (calls === 1) {
            return {
              ok: true,
              status: 200,
              headers: { get: () => 'application/json' },
              text: async () => '{"choices":',
            };
          }
          return completion(validRepairPlan());
        },
      },
    );

    assert.equal(calls, 2);
    assert.equal(result.operations.length, 2);
  } finally {
    console.warn = originalWarn;
  }
});

test('planner retries an empty model response and accepts a valid retry', async () => {
  let calls = 0;
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    const result = await generateAnimationPlan(
      { mode: 'repair', prompt: 'Repair the blank scene.', project },
      {
        apiKey: 'test-key',
        fetchImpl: async () => {
          calls += 1;
          if (calls === 1) {
            return {
              ok: true,
              status: 200,
              headers: { get: () => 'application/json' },
              text: async () =>
                JSON.stringify({
                  choices: [{ message: { content: '' } }],
                }),
            };
          }
          return completion(validRepairPlan());
        },
      },
    );

    assert.equal(calls, 2);
    assert.equal(result.operations.length, 2);
  } finally {
    console.warn = originalWarn;
  }
});

test('planner reports empty provider bodies after bounded retries', async () => {
  let calls = 0;
  const originalWarn = console.warn;
  console.warn = () => {};
  try {
    await assert.rejects(
      generateAnimationPlan(
        { mode: 'repair', prompt: 'Repair the blank scene.', project },
        {
          apiKey: 'test-key',
          fetchImpl: async () => {
            calls += 1;
            return {
              ok: true,
              status: 200,
              headers: { get: () => 'application/json' },
              text: async () => '',
            };
          },
        },
      ),
      /empty response body/i,
    );
    assert.equal(calls, 3);
  } finally {
    console.warn = originalWarn;
  }
});

test('planner retries a response missing required plan fields', async () => {
  let calls = 0;
  const result = await generateAnimationPlan(
    { mode: 'repair', prompt: 'Repair the blank scene.', project },
    {
      apiKey: 'test-key',
      fetchImpl: async () => {
        calls += 1;
        return completion(
          calls === 1
            ? { summary: 'Missing required fields.' }
            : validRepairPlan(),
        );
      },
    },
  );

  assert.equal(calls, 2);
  assert.equal(result.operations.length, 2);
});

test('repair mode edits existing objects without reapplying scene asset requirements', async () => {
  const tree = createObjectFromTemplate('tree', 'tree-1', 100, 500);
  let systemPrompt;
  const result = await generateAnimationPlan(
    {
      mode: 'repair',
      prompt:
        'Propose a repair for the park path, shrub, and foreground layer warnings.',
      project: createProject([tree], 'Planner repair test'),
    },
    {
      apiKey: 'test-key',
      fetchImpl: async (_url, options) => {
        systemPrompt = JSON.parse(options.body).messages[0].content;
        return completion({
          summary: 'Adjust the existing tree to clear the path.',
          unsupportedCapabilities: [],
          operations: [
            {
              tool: 'set_object_property',
              args: {
                objectId: 'tree-1',
                property: 'x',
                value: 140,
              },
            },
            { tool: 'validate_project', args: {} },
            {
              tool: 'analyze_scene_quality',
              args: { timeline: true },
            },
          ],
        });
      },
    },
  );

  assert.match(systemPrompt, /focused repair request/i);
  assert.match(systemPrompt, /warning messages.*not requests to create/i);
  assert.doesNotMatch(systemPrompt, /Treat each specifically requested scene object as required/i);
  assert.equal(result.operations.length, 3);
});

test('repair mode rejects scene creation and deletion tools', async () => {
  await assert.rejects(
    generateAnimationPlan(
      {
        mode: 'repair',
        prompt: 'Repair an existing park scene.',
        project,
      },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          completion({
            summary: 'Add a missing shrub.',
            unsupportedCapabilities: [],
            operations: [
              {
                tool: 'create_template',
                args: {
                  id: 'shrub-1',
                  templateId: 'shrub',
                  x: 200,
                  y: 500,
                },
              },
            ],
          }),
      },
    ),
    /Repair plans cannot use "create_template"/i,
  );
});

test('repair mode requires final project and timeline validation operations', async () => {
  await assert.rejects(
    generateAnimationPlan(
      { mode: 'repair', prompt: 'Repair an existing scene.', project },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          completion({
            summary: 'No repair operation was needed.',
            unsupportedCapabilities: [],
            operations: [{ tool: 'analyze_scene_quality', args: {} }],
          }),
      },
    ),
    /must finish with validate_project and analyze_scene_quality with timeline:true/i,
  );
});

test('planner converts provider failures into explicit errors', async () => {
  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Wave', project },
      {
        apiKey: 'test-key',
        fetchImpl: async () => ({ ok: false, status: 429 }),
      },
    ),
    /HTTP 429/i,
  );

  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Wave', project },
      {
        provider: 'openrouter',
        apiKey: 'revoked-test-key',
        fetchImpl: async () => ({ ok: false, status: 401 }),
      },
    ),
    /OpenRouter rejected the API key \(HTTP 401\).*OPENROUTER_API_KEY/i,
  );

  await assert.rejects(
    generateAnimationPlan(
      { prompt: 'Wave', project },
      {
        provider: 'openrouter',
        apiKey: 'test-key',
        fetchImpl: async () => ({ ok: false, status: 402 }),
      },
    ),
    /OpenRouter returned HTTP 402 .*credits, billing status, and model access/i,
  );
});

test('planner logs sanitized diagnostics for malformed provider responses', async () => {
  const prompt = 'PRIVATE_PROMPT_MARKER';
  const projectWithPrivateName = createProject([], 'PRIVATE_SCENE_NAME');
  const providerBody = `invalid {"error":"bad response for ${prompt} and PRIVATE_SCENE_NAME","sceneWidth":1280,"debug":"Bearer server-secret-key","padding":"${'x'.repeat(300)}"}`;
  const response = {
    ok: true,
    status: 200,
    headers: {
      get(name) {
        return {
          'content-type': 'application/json',
          'x-request-id': 'request-test-42',
        }[name.toLowerCase()] ?? null;
      },
    },
    text: async () => providerBody,
  };
  const request = {
    method: 'POST',
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify({
        prompt,
        project: projectWithPrivateName,
      }));
    },
  };
  const endpointResponse = {
    writableEnded: false,
    destroyed: false,
    headers: {},
    on() {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.writableEnded = true;
      this.body = body;
    },
  };
  const logEntries = [];
  const originalWarn = console.warn;
  console.warn = (message) => logEntries.push(message);

  try {
    const handler = createPlanEndpointHandler({
      provider: 'openrouter',
      apiKey: 'server-secret-key',
      model: 'openrouter/free',
      fetchImpl: async () => response,
    });
    await handler(request, endpointResponse);
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(endpointResponse.statusCode, 502);
  assert.equal(logEntries.length, 3);
  assert.match(logEntries[0], /"status":200/);
  assert.match(logEntries[0], /"model":"openrouter\/free"/);
  assert.match(logEntries[0], /"contentType":"application\/json"/);
  assert.match(logEntries[0], /"requestId":"request-test-42"/);
  assert.match(logEntries[0], /"attempt":1/);
  assert.match(logEntries[0], /"errorCategory":"response_json_parse"/);
  assert.match(logEntries[0], /"responsePreview"/);
  const diagnostic = JSON.parse(
    logEntries[0].replace('[aiPlanner] Provider failure ', ''),
  );
  assert.deepEqual(
    logEntries.map((entry) =>
      JSON.parse(entry.replace('[aiPlanner] Provider failure ', '')).attempt,
    ),
    [1, 2, 3],
  );
  assert.ok(diagnostic.responsePreview.length <= 280);
  assert.match(diagnostic.responsePreview, /\[redacted-request-content\]/);
  assert.doesNotMatch(diagnostic.responsePreview, /1280/);
  assert.doesNotMatch(
    logEntries[0],
    /PRIVATE_PROMPT_MARKER|PRIVATE_SCENE_NAME|server-secret-key/,
  );
  assert.match(logEntries[0], /\[redacted-request-content\]/);
});

test('planner exposes camera tools and retains independent camera context', async () => {
  let messages;
  const projectWithCamera = createProject(
    [],
    'Camera test',
    10,
    [],
    {
      x: 640,
      y: 360,
      zoom: 1,
      keyframes: { x: [], y: [], zoom: [] },
    },
  );

  await generateAnimationPlan(
    {
      prompt: 'Pan the camera and zoom in smoothly over two seconds.',
      project: projectWithCamera,
    },
    {
      apiKey: 'test-key',
      fetchImpl: async (_url, options) => {
        messages = JSON.parse(options.body).messages;
        return completion({
          summary: 'Pan and zoom the scene camera.',
          unsupportedCapabilities: [],
          operations: [
            {
              tool: 'set_camera_keyframe',
              args: {
                property: 'x',
                frame: 60,
                value: 740,
                easing: 'ease-in-out',
              },
            },
            {
              tool: 'set_camera_keyframe',
              args: {
                property: 'zoom',
                frame: 60,
                value: 1.5,
                easing: 'ease-in-out',
              },
            },
          ],
        });
      },
    },
  );

  const context = JSON.parse(messages[1].content).currentProject;
  assert.match(messages[0].content, /set_camera_keyframe/);
  assert.deepEqual(context.camera, projectWithCamera.camera);
  assert.match(
    messages[0].content,
    /Camera framing is independent of every object transform/i,
  );
});

test('planner waits past ten minutes and logs the completed model metadata', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const requestedModel = 'nvidia/nemotron-3.5-super-vl:free';
  const resolvedModel = 'nvidia/nemotron-3.5-super-vl-20261015:free';
  let providerSignal;
  let resolveProvider;
  const logEntries = [];
  const originalInfo = console.info;
  console.info = (message) => logEntries.push(message);

  try {
    const generation = generateAnimationPlan(
      { prompt: 'Make a scene', project },
      {
        provider: 'openrouter',
        apiKey: 'test-key',
        model: requestedModel,
        fetchImpl: async (_url, options) => {
          providerSignal = options.signal;
          return new Promise((resolve) => {
            resolveProvider = resolve;
          });
        },
      },
    );

    t.mock.timers.tick(600_000);
    assert.equal(providerSignal.aborted, false);

    resolveProvider({
      ok: true,
      status: 200,
      headers: {
        get(name) {
          return name.toLowerCase() === 'content-type'
            ? 'application/json'
            : null;
        },
      },
      json: async () => ({
        model: resolvedModel,
        choices: [
          {
            message: {
              content: JSON.stringify({
                summary: 'Completed after the extended wait.',
                unsupportedCapabilities: [],
                operations: [],
              }),
            },
            finish_reason: 'stop',
          },
        ],
        usage: { completion_tokens: 80, reasoning_tokens: 1800 },
      }),
    });

    const result = await generation;
    assert.equal(result.summary, 'Completed after the extended wait.');
  } finally {
    console.info = originalInfo;
  }

  assert.equal(providerSignal.aborted, false);
  assert.equal(logEntries.length, 1);
  const diagnostic = JSON.parse(
    logEntries[0].replace('[aiPlanner] Provider completion ', ''),
  );
  assert.equal(diagnostic.requestedModel, requestedModel);
  assert.equal(diagnostic.resolvedModel, resolvedModel);
  assert.equal(diagnostic.finishReason, 'stop');
  assert.equal(diagnostic.status, 200);
  assert.equal(diagnostic.completionTokens, 80);
  assert.equal(diagnostic.reasoningTokens, 1800);
  assert.ok(diagnostic.totalGenerationDurationMs >= 0);
});

test('endpoint records client disconnects and does not retry the active provider request', async () => {
  let closeHandler;
  let providerCalls = 0;
  const request = {
    method: 'POST',
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify({ prompt: 'Make a scene', project }));
    },
  };
  const endpointResponse = {
    writableEnded: false,
    destroyed: false,
    on(eventName, handler) {
      if (eventName === 'close') closeHandler = handler;
    },
    setHeader() {},
    end() {
      this.writableEnded = true;
    },
  };
  const logEntries = [];
  const originalWarn = console.warn;
  console.warn = (message) => logEntries.push(message);

  try {
    const handler = createPlanEndpointHandler({
      provider: 'openrouter',
      apiKey: 'test-key',
      model: 'nvidia/test-model:free',
      fetchImpl: async (_url, options) => {
        providerCalls += 1;
        return new Promise((_resolve, reject) => {
          options.signal.addEventListener(
            'abort',
            () => {
              const error = new Error('Provider request aborted.');
              error.name = 'AbortError';
              reject(error);
            },
            { once: true },
          );
          endpointResponse.destroyed = true;
          closeHandler();
        });
      },
    });
    await handler(request, endpointResponse);
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(providerCalls, 1);
  assert.equal(endpointResponse.writableEnded, false);
  assert.equal(logEntries.length, 1);
  const diagnostic = JSON.parse(
    logEntries[0].replace('[aiPlanner] Provider failure ', ''),
  );
  assert.equal(diagnostic.errorCategory, 'client_disconnect');
  assert.equal(diagnostic.abortSource, 'client_disconnect');
  assert.equal(diagnostic.requestedModel, 'nvidia/test-model:free');
});

test('planner retries an interrupted provider body and reads the next response fully', async () => {
  let calls = 0;
  const logEntries = [];
  const originalWarn = console.warn;
  console.warn = (message) => logEntries.push(message);

  try {
    const result = await generateAnimationPlan(
      { prompt: 'Make a scene', project },
      {
        provider: 'openrouter',
        apiKey: 'test-key',
        model: 'test/story-model',
        fetchImpl: async () => {
          calls += 1;
          if (calls === 1) {
            const interruptedBody = new ReadableStream({
              start(controller) {
                controller.enqueue(new TextEncoder().encode('{"choices":['));
                controller.error(new Error('Provider stream interrupted.'));
              },
            });
            return new Response(interruptedBody, {
              status: 200,
              headers: { 'content-type': 'application/json' },
            });
          }
          return completion({
            summary: 'The complete retry response.',
            unsupportedCapabilities: [],
            operations: [],
          });
        },
      },
    );

    assert.equal(result.summary, 'The complete retry response.');
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(calls, 2);
  assert.equal(logEntries.length, 1);
  assert.match(logEntries[0], /"errorCategory":"response_body_read"/);
});

test('planner fully reads a long structured provider response', async () => {
  const longSummary = `Long structured response ${'x'.repeat(32_000)}`;
  const completionContent = JSON.stringify({
    summary: longSummary,
    unsupportedCapabilities: [],
    operations: [],
  });
  const providerBody = JSON.stringify({
    model: 'nvidia/test-model-20261015:free',
    choices: [
      {
        message: { content: completionContent },
        finish_reason: 'stop',
      },
    ],
  });
  const bytes = new TextEncoder().encode(providerBody);
  let offset = 0;
  const responseBody = new ReadableStream({
    pull(controller) {
      if (offset >= bytes.length) {
        controller.close();
        return;
      }
      const end = Math.min(offset + 4096, bytes.length);
      controller.enqueue(bytes.slice(offset, end));
      offset = end;
    },
  });
  const result = await generateAnimationPlan(
    { prompt: 'Make a scene', project },
    {
      provider: 'openrouter',
      apiKey: 'test-key',
      model: 'nvidia/test-model:free',
      fetchImpl: async () =>
        new Response(responseBody, {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
    },
  );

  assert.equal(result.summary, longSummary);
});

test('provider diagnostics distinguish requested aliases from the resolved model and include finish reason', async () => {
  const requestedModel = 'nvidia/nemotron-3.5-super-vl:free';
  const resolvedModel = 'nvidia/nemotron-3.5-super-vl-20261015:free';
  const invalidPlan = JSON.stringify({
    summary: '',
    unsupportedCapabilities: [],
    operations: [],
  });
  let providerCalls = 0;
  const request = {
    method: 'POST',
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify({ prompt: 'Make a scene', project }));
    },
  };
  const endpointResponse = {
    writableEnded: false,
    destroyed: false,
    on() {},
    setHeader() {},
    end(body) {
      this.writableEnded = true;
      this.body = body;
    },
  };
  const logEntries = [];
  const originalWarn = console.warn;
  console.warn = (message) => logEntries.push(message);

  try {
    const handler = createPlanEndpointHandler({
      provider: 'openrouter',
      apiKey: 'test-key',
      model: requestedModel,
      fetchImpl: async () => {
        providerCalls += 1;
        return {
          ok: true,
          status: 200,
          headers: {
            get(name) {
              return name.toLowerCase() === 'content-type'
                ? 'application/json'
                : null;
            },
          },
          json: async () => ({
            model: resolvedModel,
            choices: [
              {
                message: { content: invalidPlan },
                finish_reason: 'length',
              },
            ],
          }),
        };
      },
    });
    await handler(request, endpointResponse);
  } finally {
    console.warn = originalWarn;
  }

  assert.equal(providerCalls, 3);
  assert.equal(endpointResponse.statusCode, 502);
  assert.equal(logEntries.length, 1);
  const diagnostic = JSON.parse(
    logEntries[0].replace('[aiPlanner] Provider failure ', ''),
  );
  assert.equal(diagnostic.model, resolvedModel);
  assert.equal(diagnostic.requestedModel, requestedModel);
  assert.equal(diagnostic.finishReason, 'length');
});

test('Phase 8.6 Stage 1 mocked courier and robot story covers full editable acceptance', async () => {
  const scenePlan = (operations, summary) => ({
    summary,
    unsupportedCapabilities: [],
    operations: [
      ...operations,
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      { tool: 'validate_project', args: {} },
    ],
  });
  const station = {
    tool: 'create_assembly',
    args: {
      id: 'station', name: 'Train station', x: 640, y: 360,
      depthRole: 'background',
      components: [
        { id: 'roof', type: 'rectangle', x: 0, y: -250, fill: '#394b68', width: 900, height: 80 },
        { id: 'wall', type: 'rectangle', x: 0, y: 30, fill: '#d8c29d', width: 760, height: 420 },
        { id: 'sign', type: 'text', x: -110, y: -155, fill: '#fff4d6', text: 'TRAIN STATION', width: 220, fontSize: 28 },
      ],
    },
  };
  const train = {
    tool: 'create_assembly',
    args: {
      id: 'train', name: 'Blue train', x: 820, y: 500, depthRole: 'midground',
      components: [
        { id: 'body', type: 'rectangle', x: 0, y: 0, fill: '#3976b8', width: 300, height: 120 },
        { id: 'window', type: 'rectangle', x: 0, y: -25, fill: '#bfe7f4', width: 190, height: 45 },
        { id: 'wheel-a', type: 'circle', x: -95, y: 70, fill: '#252d3a', radius: 22 },
        { id: 'wheel-b', type: 'circle', x: 95, y: 70, fill: '#252d3a', radius: 22 },
      ],
    },
  };
  const packageObject = {
    tool: 'create_assembly',
    args: {
      id: 'package', name: 'Exchange package', x: 610, y: 420, depthRole: 'foreground',
      components: [
        { id: 'box', type: 'rectangle', x: 0, y: 0, fill: '#d58b45', width: 38, height: 32 },
        { id: 'tape', type: 'rectangle', x: 0, y: 0, fill: '#f3d36b', width: 7, height: 32 },
      ],
    },
  };
  const character = (id, name, x) => ({
    tool: 'add_character',
    args: { id, name, x, y: 500, depthRole: 'foreground' },
  });
  const common = (sceneIndex) => [
    { tool: 'create_template', args: { id: 'backdrop', templateId: 'park-backdrop', x: 640, y: 360, depthRole: 'background' } },
    station,
    train,
    packageObject,
    character('courier', 'Courier', sceneIndex === 1 ? 260 : sceneIndex === 2 ? 430 : 300),
    character('robot', 'Courier robot', sceneIndex === 1 ? 900 : sceneIndex === 2 ? 900 : 760),
    { tool: 'define_anchor', args: { objectId: sceneIndex === 1 ? 'courier' : 'robot', anchorId: 'hand', x: 34, y: -30 } },
    { tool: 'attach_object', args: { objectId: 'package', parentId: sceneIndex === 1 ? 'courier' : 'robot', anchorId: 'hand', offsetX: 0, offsetY: 0 } },
  ];
  const sceneOperations = [
    scenePlan([
      ...common(1),
      { tool: 'apply_character_action', args: { characterId: 'courier', action: 'walk', startFrame: 0, durationFrames: 75, loop: true } },
      { tool: 'set_keyframe', args: { objectId: 'courier', property: 'x', frame: 0, value: 260 } },
      { tool: 'set_keyframe', args: { objectId: 'courier', property: 'x', frame: 75, value: 430, easing: 'ease-in-out' } },
      { tool: 'apply_character_action', args: { characterId: 'robot', action: 'wave', startFrame: 30, durationFrames: 60 } },
      { tool: 'set_camera_keyframe', args: { property: 'x', frame: 0, value: 640 } },
      { tool: 'set_camera_keyframe', args: { property: 'x', frame: 120, value: 760, easing: 'ease-in-out' } },
    ], 'Courier arrives at the train station and waves to the robot.'),
    scenePlan([
      ...common(2),
      { tool: 'apply_character_action', args: { characterId: 'courier', action: 'run', startFrame: 0, durationFrames: 75, loop: true } },
      { tool: 'set_keyframe', args: { objectId: 'courier', property: 'x', frame: 0, value: 430 } },
      { tool: 'set_keyframe', args: { objectId: 'courier', property: 'x', frame: 75, value: 450, easing: 'ease-in-out' } },
      { tool: 'apply_character_action', args: { characterId: 'robot', action: 'walk', startFrame: 0, durationFrames: 75, loop: true } },
      { tool: 'set_keyframe', args: { objectId: 'robot', property: 'x', frame: 0, value: 900 } },
      { tool: 'set_keyframe', args: { objectId: 'robot', property: 'x', frame: 75, value: 1000, easing: 'ease-in-out' } },
      { tool: 'set_camera_keyframe', args: { property: 'zoom', frame: 0, value: 1 } },
      { tool: 'set_camera_keyframe', args: { property: 'zoom', frame: 120, value: 1.25, easing: 'ease-in-out' } },
    ], 'The courier runs in, and the robot receives the package in a handshake.'),
    scenePlan([
      ...common(3),
      { tool: 'apply_character_action', args: { characterId: 'robot', action: 'run', startFrame: 0, durationFrames: 75, loop: true } },
      { tool: 'set_keyframe', args: { objectId: 'robot', property: 'x', frame: 0, value: 760 } },
      { tool: 'set_keyframe', args: { objectId: 'robot', property: 'x', frame: 75, value: 820, easing: 'ease-in-out' } },
      { tool: 'apply_character_action', args: { characterId: 'courier', action: 'wave', startFrame: 30, durationFrames: 60 } },
      { tool: 'set_camera_keyframe', args: { property: 'x', frame: 0, value: 720 } },
      { tool: 'set_camera_keyframe', args: { property: 'x', frame: 120, value: 860, easing: 'ease-in-out' } },
    ], 'The robot runs to the train with the package while the courier waves goodbye.'),
  ];
  const outline = {
    type: 'animator-story-outline',
    title: 'Courier at the Last Train',
    summary: 'A courier and robot exchange a package at a train station.',
    unsupportedCapabilities: [], clarifications: [],
    entities: [
      { id: 'station', kind: 'object', name: 'Train station', description: 'A train station environment.' },
      { id: 'train', kind: 'object', name: 'Blue train', description: 'A blue train waiting at the station.' },
      { id: 'package', kind: 'object', name: 'Exchange package', description: 'A package passed between the courier and robot.' },
      { id: 'courier', kind: 'character', name: 'Courier', description: 'An editable courier character.' },
      { id: 'robot', kind: 'character', name: 'Courier robot', description: 'An editable robot character.' },
    ],
    scenes: [1, 2, 3].map((number, index) => ({
      name: ['Arrival', 'Exchange', 'Departure'][index],
      summary: ['The courier arrives.', 'The package changes hands.', 'The robot departs.'][index],
      durationSeconds: 5,
      transitionToNext: index === 0 ? { type: 'cross-dissolve', durationFrames: 15 } : index === 1 ? { type: 'fade', durationFrames: 12 } : { type: 'cut' },
      appearances: [
        { entityId: 'station' }, { entityId: 'train' },
        { entityId: 'courier' }, { entityId: 'robot' },
        { entityId: 'package', ownerId: index === 0 ? 'courier' : 'robot', attachment: { parentId: index === 0 ? 'courier' : 'robot', anchorId: 'hand' }, changeNote: index === 0 ? '' : 'The package is handed to the robot.' },
      ],
      animationPlan: sceneOperations[index],
    })),
  };
  const proposal = await generateAnimationPlan(
    { prompt: 'Tell a complete courier-and-robot story at a train station.', project, mode: 'story_generation' },
    { apiKey: 'server-test-secret', fetchImpl: async () => completion(outline) },
  );

  assert.equal(proposal.story.scenes.length, 3);
  assert.deepEqual(
    proposal.story.scenes.map((scene) => scene.transitionToNext.type),
    ['cross-dissolve', 'fade', 'cut'],
  );
  for (const scene of proposal.story.scenes) {
    const types = new Set(scene.project.objects.map((object) => object.type));
    assert.ok(types.has('character'));
    assert.ok(types.has('assembly'));
    assert.ok(scene.project.objects.some((object) => object.id === 'train'));
    assert.ok(scene.project.objects.some((object) => object.id === 'package'));
    assert.ok(scene.project.camera.keyframes.x.length > 0 || scene.project.camera.keyframes.zoom.length > 0);
    assert.ok(scene.project.objects.some((object) => Object.values(object.parts ?? []).some((part) => (part.keyframes?.rotation ?? []).length > 0)));
  }
  assert.ok(proposal.scenePlans[1].operations.some((operation) => operation.args?.action === 'run'));
  assert.equal(proposal.story.continuity.entities.find((entity) => entity.id === 'package').sceneStates[2].ownerId, 'robot');

  const timeline = createStoryTimeline(proposal.story);
  assert.ok(timeline.totalFrames > 0);
  assert.equal(resolveStoryTimelinePosition(timeline, 1).sceneId, 'story-scene-1');
  assert.equal(resolveStoryTimelinePosition(timeline, timeline.totalFrames - 1).sceneId, 'story-scene-3');
  const preview = evaluateProjectAtFrame(proposal.story.scenes[1].project, 120);
  assert.equal(preview.find((object) => object.id === 'courier').id, 'courier');

  const baseStoryJson = JSON.stringify({ name: 'Original storyboard' });
  const applied = [];
  assert.deepEqual(confirmAndApplyStoryGenerationProposal({
    proposal, currentStory: { name: 'Original storyboard' }, baseStoryJson,
    confirmApply: () => false, applyStory: (story) => applied.push(story),
  }), { status: 'cancelled' });
  assert.deepEqual(applied, []);
  assert.deepEqual(confirmAndApplyStoryGenerationProposal({
    proposal, currentStory: { name: 'Original storyboard' }, baseStoryJson,
    confirmApply: () => true, applyStory: (story) => applied.push(story),
  }), { status: 'applied' });
  const reloaded = parseStory(JSON.stringify(applied[0]));
  assert.equal(reloaded.scenes.length, 3);
  assert.equal(parseProject(JSON.stringify(reloaded.scenes[1].project)).objects.find((object) => object.id === 'robot').id, 'robot');
});
