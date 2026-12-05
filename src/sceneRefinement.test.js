// Verifies repair proposals are isolated, bounded, and reported accurately,
// and that invalid repairs or newly introduced warnings are rejected.

// Import strict assertions from Node.js assertion library.
import assert from 'node:assert/strict';
// Import test runner functions from Node.js standard test suite.
import test from 'node:test';
// Import project creation factory function.
import { createProject } from './project.js';
// Import scene repair functions and constants to test.
import {
  // Generates prompt instructions for AI to fix warnings.
  createSceneRepairPrompt,
  // Constant defining max allowed refinement attempts.
  MAX_SCENE_REFINEMENT_ATTEMPTS,
  // Function to execute and score an AI repair proposal on a copy.
  validateSceneRepairProposal,
// End of imports from sceneRefinement.
} from './sceneRefinement.js';
// Import scene quality analyzer.
import { analyzeSceneQuality } from './sceneQuality.js';

// Helper function to build a mock AI plan envelope around an array of tool operations.
function repairPlan(operations) {
  // Return plan object containing summary, unsupported list, and operations array.
  return {
    // Human-readable summary description of the repair plan.
    summary: 'Move the object back inside the stage.',
    // List of unsupported capabilities (empty).
    unsupportedCapabilities: [],
    // Operations array.
    operations,
  // End of plan envelope.
  };
// End of repairPlan helper.
}

// Helper function to create a test project containing a rectangle that is placed partially off-stage.
function outsideStageProject() {
  // Create project with a box positioned near right stage boundary (x = 1270).
  return createProject(
    // Array of initial project objects.
    [
      // Single rectangle object.
      {
        // Object ID.
        id: 'box',
        // Shape type.
        type: 'rectangle',
        // X position placed outside safe stage area.
        x: 1270,
        // Y position.
        y: 50,
        // Width in pixels.
        width: 30,
        // Height in pixels.
        height: 30,
        // Fill color red.
        fill: '#ff0000',
      // End of rectangle object.
      },
    // End of objects list.
    ],
    // Project title string.
    'Repair test',
  // End of createProject call.
  );
// End of outsideStageProject helper.
}

// Unit test: Verify that a proposed repair plan executes on an isolated copy, fixes warnings, and leaves original untouched.
test('repair proposal validates on a copy and reports before/after quality', async () => {
  // Create original project with an off-stage object.
  const original = outsideStageProject();
  // Deep clone original project to later prove it remained completely unchanged.
  const before = structuredClone(original);
  // Extract initial quality warnings from original scene.
  const warnings = analyzeSceneQuality(original).warnings;
  // Run repair validation with an operation that moves box back inside stage (x: 1200).
  const repair = await validateSceneRepairProposal(
    // Original project input.
    original,
    // Repair plan that moves the box and runs validations.
    repairPlan([
      // Move box back into safe stage bounds.
      {
        tool: 'set_object_property',
        args: { objectId: 'box', property: 'x', value: 1200 },
      },
      // Final quality analysis tool.
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      // Final project validation tool.
      { tool: 'validate_project', args: {} },
    ]),
  );

  // Assert that after repair, warning count drops to zero.
  assert.equal(repair.quality.warningCount, 0);
  // Assert that in repaired copy, box has moved to x: 1200.
  assert.equal(repair.project.objects[0].x, 1200);
  // Assert that in original project, box is still at x: 1270.
  assert.equal(original.objects[0].x, 1270);
  // Assert that original object is deeply equal to the untouched snapshot.
  assert.deepEqual(original, before);
  // Assert that the generated prompt includes the warnings section.
  assert.match(createSceneRepairPrompt(warnings), /Warnings:/);
// End of test.
});

// Unit test: Verify that if a repair plan fixes nothing, qualityImproved is reported as false.
test('repair proposal is not marked as improved when warnings remain unchanged', async () => {
  // Create original project with off-stage box.
  const original = outsideStageProject();
  // Validate repair plan that executes validation tools without moving the box.
  const repair = await validateSceneRepairProposal(
    // Target project.
    original,
    // Repair plan with no corrective operations.
    repairPlan([
      // Quality check.
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      // Validation check.
      { tool: 'validate_project', args: {} },
    ]),
  );

  // Assert that warning count remains 1.
  assert.equal(repair.quality.warningCount, 1);
  // Assert that qualityImproved is false because no issues were solved.
  assert.equal(repair.qualityImproved, false);
  // Assert that qualityChange metrics accurately show 0 resolved and 0 introduced.
  assert.deepEqual(repair.qualityChange, {
    beforeWarningCount: 1,
    afterWarningCount: 1,
    resolvedWarningCount: 0,
    introducedWarningCount: 0,
  });
  // Assert original position is unaffected.
  assert.equal(original.objects[0].x, 1270);
// End of test.
});

// Unit test: Verify that if a repair causes a new warning (e.g. overlap), qualityImproved is false and warning is tracked.
test('repair previews report before and after counts and reject introduced warnings', async () => {
  // Create a clean project with two well-separated boxes (0 warnings).
  const original = createProject(
    [
      {
        id: 'box-1',
        type: 'rectangle',
        x: 100,
        y: 100,
        width: 40,
        height: 40,
        fill: '#ff0000',
      },
      {
        id: 'box-2',
        type: 'rectangle',
        x: 300,
        y: 100,
        width: 40,
        height: 40,
        fill: '#00ff00',
      },
    ],
    'Introduced warning test',
  );
  // Propose a bad repair that moves box-2 directly on top of box-1 (x: 110), introducing an overlap defect.
  const repair = await validateSceneRepairProposal(
    original,
    repairPlan([
      {
        tool: 'set_object_property',
        args: { objectId: 'box-2', property: 'x', value: 110 },
      },
      { tool: 'analyze_scene_quality', args: { timeline: true } },
      { tool: 'validate_project', args: {} },
    ]),
  );

  // Assert that qualityChange shows 1 newly introduced warning.
  assert.deepEqual(repair.qualityChange, {
    beforeWarningCount: 0,
    afterWarningCount: 1,
    resolvedWarningCount: 0,
    introducedWarningCount: 1,
  });
  // Assert that proposal is marked as not improved.
  assert.equal(repair.qualityImproved, false);
  // Assert original object is not modified.
  assert.equal(original.objects[1].x, 300);
  // Assert repaired copy shows the new position.
  assert.equal(repair.project.objects[1].x, 110);
// End of test.
});

// Unit test: Verify that invalid operations cause promise rejection and attempt count is strictly capped at 1.
test('invalid repair operations roll back and refinement attempts are capped', async () => {
  // Create project with off-stage box.
  const original = outsideStageProject();
  // Deep clone to verify immutability on failure.
  const before = structuredClone(original);
  // Assert that passing an invalid hex color rejects with validation error.
  await assert.rejects(
    validateSceneRepairProposal(
      original,
      repairPlan([
        {
          tool: 'set_object_property',
          args: { objectId: 'box', property: 'fill', value: 'not-a-color' },
        },
      ]),
    ),
    /Operation 1 .*valid six-digit hex/i,
  );
  // Assert that attempting a 2nd refinement attempt rejects with attempt limit error.
  await assert.rejects(
    validateSceneRepairProposal(original, repairPlan([]), { attempt: 2 }),
    /limited to 1 refinement attempt/i,
  );

  // Assert that MAX_SCENE_REFINEMENT_ATTEMPTS is 1.
  assert.equal(MAX_SCENE_REFINEMENT_ATTEMPTS, 1);
  // Assert that original scene data was completely rolled back and preserved.
  assert.deepEqual(original, before);
// End of test.
});
