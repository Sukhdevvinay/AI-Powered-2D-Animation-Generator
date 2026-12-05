// Validates AI plan envelopes, infers operation dependencies, and executes each
// plan on a working project copy so partial or cancelled plans are not applied.

// Import the tool that runs animation operations on the project, and the list of allowed tools
import { executeAnimationTool, ANIMATION_TOOL_SCHEMAS } from './animationTools.js';

// Import the function that parses and validates a saved project file
import { parseProject } from './project.js';

// Set the maximum number of operations allowed in one AI plan (to prevent huge plans)
const MAX_PLAN_OPERATIONS = 50;

// Checks the shape of an AI response before any tool is allowed to run.
// The AI may describe operations, but the editor still validates every tool and argument.
// This function takes a "plan" object and makes sure it has everything it needs
export function validateAnimationPlanShape(plan) {
  // Check if the plan exists, is a plain object, and is NOT an array — it must be a proper object
  if (!plan || typeof plan !== 'object' || Array.isArray(plan)) {
    // If the check fails, throw an error message to stop execution
    throw new Error('The generated plan must be an object.');
  }
  // Check that the plan only has the allowed fields: 'summary', 'unsupportedCapabilities', and 'operations'
  if (
    Object.keys(plan).some(
      (key) =>
        !['summary', 'unsupportedCapabilities', 'operations'].includes(key),
    )
  ) {
    // If there are any extra unexpected fields, throw an error
    throw new Error('The generated plan contains unsupported fields.');
  }
  // Make sure the plan has a 'summary' field that is a non-empty string of text
  if (typeof plan.summary !== 'string' || !plan.summary.trim()) {
    // Throw an error if summary is missing or blank
    throw new Error('The generated plan is missing a summary.');
  }
  // Make sure 'unsupportedCapabilities' is a list (array), even if it's empty
  if (!Array.isArray(plan.unsupportedCapabilities)) {
    // Throw an error if it's missing or not a list
    throw new Error('The generated plan must list unsupported capabilities.');
  }
  // Check each item in the unsupportedCapabilities list — every item must be a non-empty string
  if (
    plan.unsupportedCapabilities.some(
      (capability) =>
        typeof capability !== 'string' || !capability.trim(),
    )
  ) {
    // Throw an error if any capability entry is blank or not a string
    throw new Error('Unsupported capabilities must be non-empty descriptions.');
  }
  // Make sure 'operations' is a list AND that it doesn't have more items than the allowed maximum
  if (
    !Array.isArray(plan.operations) ||
    plan.operations.length > MAX_PLAN_OPERATIONS
  ) {
    // Throw an error if operations is missing, not a list, or exceeds the limit
    throw new Error(
      `The generated plan must contain no more than ${MAX_PLAN_OPERATIONS} operations.`,
    );
  }

  // Loop through each operation in the list, keeping track of its position (index)
  for (const [index, operation] of plan.operations.entries()) {
    // Check that each operation is a real object (not null, not an array) and only has allowed fields
    if (
      !operation ||
      typeof operation !== 'object' ||
      Array.isArray(operation) ||
      Object.keys(operation).some(
        (key) => !['tool', 'args', 'dependsOn'].includes(key),
      )
    ) {
      // If the structure is wrong, throw an error showing which operation number is broken
      throw new Error(`Operation ${index + 1} has an invalid structure.`);
    }
    // Check that the 'tool' field is a string AND that the tool name exists in the known tools list
    if (
      typeof operation.tool !== 'string' ||
      !Object.hasOwn(ANIMATION_TOOL_SCHEMAS, operation.tool)
    ) {
      // Throw an error naming which operation and which tool name is not recognized
      throw new Error(
        `Operation ${index + 1} uses unsupported tool "${operation.tool}".`,
      );
    }
    // Check that 'args' is a plain object (not null, not an array) — it holds the tool's input values
    if (
      !operation.args ||
      typeof operation.args !== 'object' ||
      Array.isArray(operation.args)
    ) {
      // Throw an error if arguments are in the wrong format
      throw new Error(`Operation ${index + 1} arguments must be an object.`);
    }
    // Only check 'dependsOn' if it was actually provided — it's optional
    if (operation.dependsOn !== undefined) {
      // 'dependsOn' must be a list of whole numbers, each pointing to an earlier operation (by index)
      // No duplicates allowed, and no index can be the same as or after the current operation
      // Check if dependsOn is an array, has only valid earlier non-negative integer indices, and has no duplicates
      if (
        // Must be an array
        !Array.isArray(operation.dependsOn) ||
        // Check every dependency index in the list
        operation.dependsOn.some(
          // Condition for an invalid dependency index
          (dependency) =>
            // Must be an integer
            !Number.isInteger(dependency) ||
            // Cannot be negative
            dependency < 0 ||
            // Must point strictly to an earlier operation
            dependency >= index,
        // End of some
        ) ||
        // Make sure there are no duplicate index values in the dependsOn list
        new Set(operation.dependsOn).size !== operation.dependsOn.length
      // End of condition
      ) {
        // Throw an error if dependsOn is malformed
        throw new Error(
          `Operation ${index + 1} dependencies must be unique earlier operation indices.`,
        );
      }
    }
  }
  // If everything passed, return the validated plan object
  return plan;
}

// Collects IDs that already exist in a project so the executor can tell which
// later operations refer to newly created resources.
// This helper scans the project and returns a Set of all currently known IDs
function collectProjectResourceIds(project) {
  // Create an empty Set to hold all the IDs we find
  const ids = new Set();
  // Loop through every object in the project
  for (const object of project.objects) {
    // Add the object's own ID to the set
    ids.add(object.id);
    // Loop through each "part" of the object (if it has any) and add each part's ID
    for (const part of object.parts ?? []) ids.add(part.id);
    // Loop through each "component" of the object (if it has any) and add each component's ID
    for (const component of object.components ?? []) ids.add(component.id);
  }
  // Loop through each asset in the project (if any exist) and add each asset's ID
  for (const asset of project.assets ?? []) ids.add(asset.id);
  // Return the complete set of all found IDs
  return ids;
}

// Lists the object, character-part, component, or artwork IDs each tool uses.
// This lets the executor infer "create first, then use" dependencies safely.
// Given one operation, this function returns all the resource IDs that the operation references
function getReferencedResourceIds(operation) {
  // Pull out the arguments (inputs) of this operation for easy access
  const args = operation.args;
  // Use a switch statement to handle each tool type differently
  switch (operation.tool) {
    // These tools all work with a single object or assembly — return whichever ID is provided
    case 'define_anchor':
    case 'inspect_anchors':
    case 'detach_object':
    case 'ungroup_assembly':
    case 'delete_object':
    case 'reorder_layer':
      return [args.objectId ?? args.assemblyId];
    // This tool involves two objects: the one being attached, and the one it attaches to
    case 'attach_object':
      return [args.objectId, args.parentId];
    // These tools work on a component inside an assembly — may also reference a parent component
    case 'set_component_property':
    case 'set_component_parent':
      // Filter out any undefined values so only valid IDs are returned
      return [args.assemblyId, args.componentId, args.parentId].filter(Boolean);
    // This tool groups multiple objects together — return all of their IDs
    case 'group_objects':
      return args.objectIds;
    // This tool duplicates one object — return just the original object's ID
    case 'duplicate_object':
      return [args.objectId];
    // All these character tools operate on a single character — return the character's ID
    case 'apply_character_action':
    case 'apply_character_sequence':
    case 'apply_character_pose':
    case 'apply_character_expression':
    case 'apply_character_emotion_sequence':
    case 'apply_character_gesture':
    case 'apply_character_gesture_sequence':
    case 'transition_motion':
    case 'set_character_transform':
      return [args.characterId];
    case 'apply_character_interaction':
      return [args.firstCharacterId, args.secondCharacterId].filter(Boolean);
    case 'coordinate_character_beats':
      return (Array.isArray(args.beats) ? args.beats : [])
        .flatMap((beat) => {
          if (
            !beat ||
            typeof beat !== 'object' ||
            beat.tool === 'coordinate_character_beats' ||
            !beat.args ||
            typeof beat.args !== 'object' ||
            Array.isArray(beat.args)
          ) {
            return [];
          }
          return getReferencedResourceIds(beat);
        })
        .filter(Boolean);
    // This tool changes a property of an object — return that object's ID
    case 'set_object_property':
      return [args.objectId];
    // This tool sets a keyframe — could involve an object, a part, or a component
    case 'set_keyframe':
      // Filter out undefined so only the IDs that exist are returned
      return [args.objectId, args.partId, args.componentId].filter(Boolean);
    // This tool makes an object follow a path — references the object, the path, and optional wheels
    case 'follow_path':
      return [
        args.objectId,
        args.pathObjectId,
        args.pathComponentId,
        // Spread the wheel component IDs if there are any, otherwise use an empty list
        ...(args.wheelComponentIds ?? []),
      ].filter(Boolean);
    // This tool makes a character walk along a path — references the character and the path
    case 'walk_path':
      return [args.characterId, args.pathObjectId, args.pathComponentId].filter(Boolean);
    // This tool coordinates a rider on a vehicle along a path — references many parts
    case 'coordinate_rider':
      return [
        args.riderId,
        args.vehicleId,
        args.pathObjectId,
        args.pathComponentId,
        // Spread wheel component IDs if any exist
        ...(args.wheelComponentIds ?? []),
        args.pedalComponentId,
      ].filter(Boolean);
    // This tool dismounts a rider from a vehicle — references both the rider and the vehicle
    case 'dismount_rider':
      return [args.riderId, args.vehicleId].filter(Boolean);
    // For any tool not listed above, return an empty list (no known resource IDs)
    default:
      return [];
  }
}

// Follows the operation's declared dependency links to find every earlier
// operation that must complete before it can run.
// This function walks up the chain of dependencies (like a family tree) and collects them all
function collectDependencyAncestors(plan, operation) {
  // Create a Set to hold all the ancestor (earlier dependency) indices we find
  const ancestors = new Set();
  // Start with the direct dependencies of this operation (or an empty list if there are none)
  const pending = [...(operation.dependsOn ?? [])];
  // Keep looping as long as there are still dependencies left to process
  while (pending.length) {
    // Take the last dependency index from the list to process next
    const dependency = pending.pop();
    // If we've already seen this dependency, skip it to avoid going in circles
    if (ancestors.has(dependency)) continue;
    // Mark this dependency as visited by adding it to the ancestors set
    ancestors.add(dependency);
    // Also add this dependency's own dependencies to the pending list to process later
    pending.push(...(plan.operations[dependency].dependsOn ?? []));
  }
  // Return the full set of all ancestor dependency indices
  return ancestors;
}

// Runs a complete plan against a private working copy and returns the result
// only after every operation succeeds; errors or cancellation leave input intact.
// This is the main function that actually executes the AI plan step by step
export async function executeAnimationPlan(
  // The original project data
  projectInput,
  // The plan created by the AI
  planInput,
  // Optional settings: a signal to cancel, a progress callback, and a function to pause briefly between steps
  { signal, onProgress, yieldControl = () => new Promise((resolve) => setTimeout(resolve, 0)) } = {},
) {
  // Validate and clone the plan, and parse a cloned project to normalize it
  // before making any changes.

  // Validate the plan shape and make a deep copy of it so we don't accidentally change the original
  const plan = structuredClone(validateAnimationPlanShape(planInput));
  // Parse a fresh copy of the project from the input (so we work on a safe clone, not the real project)
  let workingProject = parseProject(JSON.stringify(projectInput));
  // Create an empty list to store the results of each operation as it completes
  const results = [];
  // Collect all resource IDs that already exist in the project before we start
  let previousResourceIds = collectProjectResourceIds(workingProject);
  // Create a Map to track which operation created each new resource ID
  const creatorsByResourceId = new Map();

  // Loop through each operation in the plan, tracking its position (index)
  for (const [index, operation] of plan.operations.entries()) {
    // Check if the user has cancelled the process — if yes, stop immediately
    if (signal?.aborted) {
      // Throw an error to stop execution cleanly
      throw new Error('Animation generation was cancelled.');
    }
    // Find all ancestor dependencies for the current operation (not just direct ones)
    const dependencyAncestors = collectDependencyAncestors(plan, operation);
    // Add ordering that the tool graph alone cannot infer: riders must finish
    // their ride and stop before dismounting, and dismount before walking/posing.

    // Create an empty list to hold any extra "smart" dependencies we figure out from context
    const semanticDependencies = [];
    // Special rule: if this operation dismounts a rider, it must wait for the riding and stopping to finish first
    if (operation.tool === 'dismount_rider') {
      // Find the last time this rider was set to ride a vehicle (coordinate_rider) before this step
      const ridingIndex = plan.operations.findLastIndex(
        // Match operation candidate
        (candidate, candidateIndex) =>
          // Must occur strictly before current operation
          candidateIndex < index &&
          // Tool must be coordinate_rider
          candidate.tool === 'coordinate_rider' &&
          // Must match rider ID
          candidate.args.riderId === operation.args.riderId &&
          // Must match vehicle ID
          candidate.args.vehicleId === operation.args.vehicleId,
      // End of findLastIndex
      );
      // Find the last time this rider was told to stop (transition_motion with targetState 'stop') before this step
      const stopIndex = plan.operations.findLastIndex(
        // Match operation candidate
        (candidate, candidateIndex) =>
          // Must occur strictly before current operation
          candidateIndex < index &&
          // Tool must be transition_motion
          candidate.tool === 'transition_motion' &&
          // Must match character ID
          candidate.args.characterId === operation.args.riderId &&
          // Target state must be 'stop'
          candidate.args.targetState === 'stop',
      // End of findLastIndex
      );
      // If a riding operation was found, add it as a required dependency
      if (ridingIndex >= 0) semanticDependencies.push(ridingIndex);
      // If a stop operation was found, add it as a required dependency
      if (stopIndex >= 0) semanticDependencies.push(stopIndex);
    } else if (
      // Special rule: if this operation controls a character's movement or pose, it must wait for the character to dismount first
      ['apply_character_action', 'apply_character_sequence', 'apply_character_pose', 'apply_character_expression', 'apply_character_emotion_sequence', 'apply_character_gesture', 'apply_character_gesture_sequence', 'transition_motion', 'walk_path'].includes(operation.tool)
    ) {
      // Find the last dismount operation for this character before the current step
      const dismountIndex = plan.operations.findLastIndex(
        // Match operation candidate
        (candidate, candidateIndex) =>
          // Must occur strictly before current operation
          candidateIndex < index &&
          // Tool must be dismount_rider
          candidate.tool === 'dismount_rider' &&
          // Must match rider ID
          candidate.args.riderId === operation.args.characterId,
      // End of findLastIndex
      );
      // If a dismount was found, add it as a required dependency
      if (dismountIndex >= 0) semanticDependencies.push(dismountIndex);
    }
    // If we found any extra smart dependencies, merge them into the operation's dependsOn list
    if (semanticDependencies.length) {
      // Combine existing and new dependencies, remove duplicates, and sort them in order
      operation.dependsOn = [
        ...new Set([...(operation.dependsOn ?? []), ...semanticDependencies]),
      ].sort((first, second) => first - second);
    }
    // For each resource ID this operation uses, check if another earlier operation created it
    for (const resourceId of getReferencedResourceIds(operation)) {
      // Look up which operation (if any) created this resource
      const creatorIndex = creatorsByResourceId.get(resourceId);
      // If a creator exists and it's not already in the ancestor set, we need to add it as a dependency
      if (creatorIndex !== undefined && !dependencyAncestors.has(creatorIndex)) {
        // Add the creator's index to dependsOn so this operation runs after the resource is created
        operation.dependsOn = [
          ...new Set([...(operation.dependsOn ?? []), creatorIndex]),
        ].sort((first, second) => first - second);
      }
    }
    // Give the UI a chance to update and the user a chance to cancel between
    // operations rather than freezing the editor during a long plan.

    // Report progress to the UI: how many operations are done vs. total
    onProgress?.({ completed: index, total: plan.operations.length });
    // Pause briefly so the browser/UI can update and the user can cancel if needed
    await yieldControl();
    // Check again if the user cancelled during the yield pause
    if (signal?.aborted) {
      // If cancelled, throw an error to stop cleanly
      throw new Error('Animation generation was cancelled.');
    }

    // Run the actual animation tool for this operation on the working project copy
    const execution = executeAnimationTool(
      workingProject,
      operation.tool,
      operation.args,
    );
    // Check if the tool ran successfully
    if (!execution.ok) {
      // If the tool failed, throw a detailed error message so we know exactly what went wrong
      const error = new Error(
        `Operation ${index + 1} (${operation.tool}) failed: ${execution.error.message} Arguments: ${JSON.stringify(operation.args)}`,
      );
      error.operationIndex = index;
      error.operation = operation;
      error.toolError = execution.error;
      throw error;
    }
    // Commit only to the local working copy. Track newly appearing IDs so
    // later operations can depend on the operation that created each resource.

    // Update the working project with the result of this successful operation
    workingProject = execution.project;
    // Scan the updated project to find all current resource IDs
    const currentResourceIds = collectProjectResourceIds(workingProject);
    // Compare old and new IDs — any new ID was just created by this operation
    for (const resourceId of currentResourceIds) {
      // If this ID wasn't in the project before this operation, record who created it
      if (!previousResourceIds.has(resourceId)) {
        // Store a mapping from the new resource ID to this operation's index
        creatorsByResourceId.set(resourceId, index);
      }
    }
    // Update the "previous" snapshot to the current state for the next loop iteration
    previousResourceIds = currentResourceIds;
    // Record this operation's tool name and result in the results list
    results.push({ tool: operation.tool, result: execution.result });
    // Report updated progress — this operation is now fully done
    onProgress?.({ completed: index + 1, total: plan.operations.length });
  }

  // Do one final cancellation check before returning an applicable project.
  // Check one last time if the user cancelled right at the end
  if (signal?.aborted) {
    // Throw a cancellation error even if all operations completed, to respect the cancel signal
    throw new Error('Animation generation was cancelled.');
  }
  // Return the final result: the updated project, all operation results, the plan, its summary, and unsupported features
  return {
    // The updated project with all changes applied
    project: workingProject,
    // The list of results from each operation
    results,
    // The full plan that was executed
    plan,
    // A human-readable summary of what the plan does
    summary: plan.summary,
    // A list of things the AI couldn't do because they aren't supported
    unsupportedCapabilities: plan.unsupportedCapabilities,
  };
}
