// Import the function that runs a sequence of AI-proposed animation instructions on a project.
import { executeAnimationPlan } from './aiGeneration.js';
// Import the quality analyzer that checks scenes for visual issues, layer errors, and timeline problems.
import { analyzeSceneTimelineQuality } from './sceneQuality.js';

// Builds bounded repair prompts and validates proposed repairs on a project
// copy, comparing before/after quality without changing the original scene.
// Set the maximum allowed repair attempts to 1 to avoid runaway automated loops.
export const MAX_SCENE_REFINEMENT_ATTEMPTS = 1;

// Function to construct a text prompt given to an AI model to fix quality warnings in the scene.
export function createSceneRepairPrompt(warnings) {
  // Check if warnings is an array and has at least one warning issue to fix.
  if (!Array.isArray(warnings) || warnings.length === 0) {
    // Throw an error if called with no warnings.
    throw new Error('Scene repair requires at least one quality warning.');
  // End of warnings array check.
  }
  // Take up to 8 warnings and extract only essential fields to keep the prompt compact and focused.
  const actionableWarnings = warnings.slice(0, 8).map((warning) => ({
    // The machine-readable error code (e.g., 'OUT_OF_STAGE').
    code: warning.code,
    // The unique ID of the object having the issue.
    objectId: warning.objectId,
    // The ID of any other object involved (e.g. an overlapping sibling).
    relatedObjectId: warning.relatedObjectId,
    // The ID of an assembly component if applicable.
    componentId: warning.componentId,
    // The ID of a character body part if applicable.
    partId: warning.partId,
    // A shortened human-readable explanation of the issue (up to 240 characters).
    message: warning.message?.slice(0, 240),
  // End of actionable warning object mapping.
  }));
  // Combine all prompt instructions and the warning data into a single multi-line prompt string.
  return [
    // Instruct the AI to propose a single small repair plan.
    'Propose one small, editable repair plan for the current project.',
    // Instruct the AI to touch only problem areas and avoid altering good objects.
    'Address only the listed geometry or declared layer issues. Preserve unrelated objects and existing animation.',
    // Instruct the AI to stay strictly within tool capabilities and not delete objects arbitrarily.
    'Use only supported tools. Do not invent semantic facts, delete objects, or claim that a warning is resolved unless the proposed operations do so.',
    // Instruct the AI to include validation tool operations at the end of the plan.
    'Include validate_project and analyze_scene_quality with timeline:true as final validation operations.',
    // Provide the JSON-encoded list of actionable warnings for the AI to inspect.
    `Warnings: ${JSON.stringify(actionableWarnings)}`,
    // If there were more than 8 warnings, remind the AI that only the first batch is shown.
    ...(warnings.length > actionableWarnings.length
      // Warning text telling the AI to avoid broad sweeping changes.
      ? [`Only the first ${actionableWarnings.length} of ${warnings.length} warnings are included; avoid broad changes.`]
      // Empty array spread if no extra warnings exist.
      : []),
  // Join the instruction lines with newlines.
  ].join('\n');
// End of createSceneRepairPrompt function.
}

// Helper function to build a unique string identifier key for a warning to compare before vs after.
function getWarningKey(warning) {
  // Join the code, objectId, and sub-part identifier with colons.
  return [
    // Warning error code.
    warning.code,
    // Primary object ID.
    warning.objectId,
    // Secondary identifier: related object, character part, or component ID (or empty string if none).
    warning.relatedObjectId ?? warning.partId ?? warning.componentId ?? '',
  // Join with colon delimiter.
  ].join(':');
// End of getWarningKey function.
}

// Function to safely execute and test an AI repair proposal on a copy of the project.
export async function validateSceneRepairProposal(
  // The current project object to be repaired.
  project,
  // The AI-generated plan containing operations to apply.
  plan,
  // Optional execution options including attempt counter, abort signal, and async control yielding.
  { attempt = 1, signal, yieldControl } = {},
// End of parameter list.
) {
  // Ensure the attempt number is valid and does not exceed the allowed maximum.
  if (
    // Must be an integer.
    !Number.isInteger(attempt) ||
    // Must be at least 1.
    attempt < 1 ||
    // Cannot exceed MAX_SCENE_REFINEMENT_ATTEMPTS.
    attempt > MAX_SCENE_REFINEMENT_ATTEMPTS
  // Condition check.
  ) {
    // Throw error if attempt count is out of bounds.
    throw new Error(
      // Error message displaying current attempt limit.
      `Scene repair is limited to ${MAX_SCENE_REFINEMENT_ATTEMPTS} refinement attempt.`,
    // End of Error constructor.
    );
  // End of attempt check.
  }
  // Create an exact deep copy of the original project so we never accidentally mutate the user's scene.
  const originalProject = structuredClone(project);
  // Execute the repair plan operations on the project copy.
  const execution = await executeAnimationPlan(project, plan, {
    // Pass along abort signal so operations can be cancelled if user aborts.
    signal,
    // Pass along async yielding callback to keep the UI responsive.
    yieldControl,
  // End of executeAnimationPlan options.
  });
  // Analyze scene quality after the repair plan has been applied.
  const quality = analyzeSceneTimelineQuality(execution.project);
  // Analyze scene quality on the original project prior to any modifications.
  const beforeQuality = analyzeSceneTimelineQuality(originalProject);
  // Collect unique keys of all warnings that existed before repair into a Set.
  const originalWarningKeys = new Set(
    // Map each warning to its unique key string.
    beforeQuality.warnings.map(getWarningKey),
  // End of Set.
  );
  // Collect unique keys of all warnings that exist after repair into a Set.
  const repairedWarningKeys = new Set(quality.warnings.map(getWarningKey));
  // Count how many original warnings were eliminated by the repair plan.
  const resolvedWarningCount = [...originalWarningKeys].filter(
    // Keep keys that no longer appear in the repaired warnings Set.
    (key) => !repairedWarningKeys.has(key),
  // Length is the count of resolved warnings.
  ).length;
  // Count how many brand new warnings were accidentally introduced by the repair plan.
  const introducedWarningCount = [...repairedWarningKeys].filter(
    // Keep keys that were not in the original warnings Set.
    (key) => !originalWarningKeys.has(key),
  // Length is the count of introduced warnings.
  ).length;
  // Return a comprehensive diagnostic report comparing before and after quality.
  return {
    // The resulting project state with the repairs applied.
    project: execution.project,
    // The quality analysis results for the repaired project.
    quality,
    // True only if at least one warning was resolved and zero new warnings were created.
    qualityImproved: resolvedWarningCount > 0 && introducedWarningCount === 0,
    // Detailed counts of before, after, resolved, and introduced warning counts.
    qualityChange: {
      // Total warning count before repair.
      beforeWarningCount: beforeQuality.warningCount,
      // Total warning count after repair.
      afterWarningCount: quality.warningCount,
      // How many warnings were successfully fixed.
      resolvedWarningCount,
      // How many new warnings were introduced.
      introducedWarningCount,
    // End of qualityChange object.
    },
    // High-level summary of the plan execution.
    summary: execution.summary,
    // List of any tools/capabilities that the plan attempted to use which are unsupported.
    unsupportedCapabilities: execution.unsupportedCapabilities,
    // Individual execution results for each step in the repair plan.
    results: execution.results,
    // Deep copy of the project as it was before repair.
    originalProject,
    // Current attempt number.
    attempt,
    // Maximum attempts allowed.
    attemptLimit: MAX_SCENE_REFINEMENT_ATTEMPTS,
  // End of return object.
  };
// End of validateSceneRepairProposal function.
}
