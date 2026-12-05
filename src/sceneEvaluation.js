// Evaluates project objects at a frame, resolves parent attachments into world
// transforms, and converts world positions into anchor-relative offsets.

// Import helper to calculate an individual object's properties (position, scale, rotation) at any timeline frame.
import { evaluateObjectAtFrame } from './animation.js';

// Helper function to rotate a 2D coordinate point (x, y) around origin (0, 0) by an angle in degrees.
function rotatePoint(x, y, rotation) {
  // Convert degrees to radians for trigonometric functions (Math.cos, Math.sin).evaluateProjectAtFrame
  const radians = (rotation * Math.PI) / 180;
  // Return the rotated x and y coordinates using standard 2D rotation matrix formula.
  return {
    // Rotated X coordinate: x * cos(θ) - y * sin(θ)
    x: x * Math.cos(radians) - y * Math.sin(radians),
    // Rotated Y coordinate: x * sin(θ) + y * cos(θ)
    y: x * Math.sin(radians) + y * Math.cos(radians),
  // End of return object.
  };
// End of rotatePoint function.
}

// Helper function to evaluate animated properties for both a parent object and all its internal children.
function evaluateLocalTargets(object, frame) {
  // Shallow copy the object after evaluating its own animated properties at the target frame.
  const evaluated = { ...evaluateObjectAtFrame(object, frame) };
  // If the object is a character rig, evaluate each body part's animated properties at the frame.
  if (object.type === 'character') {
    // Map each body part to its evaluated state.
    evaluated.parts = object.parts.map((part) =>
      // Evaluate animated properties for this individual body part.
      evaluateObjectAtFrame(part, frame),
    // End of parts map.
    );
  // End of character check.
  }
  // If the object is an assembly (like a bicycle or vehicle), evaluate each component at the frame.
  if (object.type === 'assembly') {
    // Map each assembly component to its evaluated state.
    evaluated.components = object.components.map((component) =>
      // Evaluate animated properties for this component.
      evaluateObjectAtFrame(component, frame),
    // End of components map.
    );
  // End of assembly check.
  }
  // Return the evaluated object with evaluated child parts/components.
  return evaluated;
// End of evaluateLocalTargets function.
}

// Main function to evaluate all scene objects at a given frame and compute their final world-space positions.
export function evaluateProjectAtFrame(project, frame) {
  // First pass: evaluate local properties for every object in the project.
  const objects = project.objects.map((object) =>
    // Evaluate this object and any sub-parts at the specified frame.
    evaluateLocalTargets(object, frame),
  // End of objects map.
  );
  // Create a lookup Map to quickly find any evaluated object by its ID.
  const objectsById = new Map(objects.map((object) => [object.id, object]));
  // Cache of already resolved world-space objects to avoid redundant computations.
  const evaluated = new Map();
  // Set tracking objects currently being resolved to detect attachment dependency cycles (infinite loops).
  const active = new Set();

  // Recursive helper function to resolve an object's final world transform including parent attachments.
  function resolve(objectId) {
    // If this object was already computed, return its cached world-space state immediately.
    if (evaluated.has(objectId)) return evaluated.get(objectId);
    // If the object is already marked active in the recursion stack, an attachment loop exists (e.g., A -> B -> A).
    if (active.has(objectId)) {
      // Throw an error alerting developer about circular attachment.
      throw new Error('Attachment graph contains a cycle.');
    // End of active check.
    }
    // Mark this object as actively being resolved.
    active.add(objectId);
    // Look up the evaluated object in our map.
    const object = objectsById.get(objectId);
    // If object is not found, throw an error.
    if (!object) {
      // Throw descriptive error when parent object does not exist.
      throw new Error(`Attachment parent "${objectId}" does not exist.`);
    // End of missing object check.
    }
    // Default world transform starts out as the object's local properties.
    let world = object;
    // If this object is attached to another object's anchor point, calculate its global world transform.
    if (object.attachment) {
      // Recursively resolve the world transform of the parent object first.
      const parent = resolve(object.attachment.parentId);
      // Find the specific anchor on the parent that this object attaches to.
      const anchor = parent.anchors?.find(
        // Match anchor ID.
        (candidate) => candidate.id === object.attachment.anchorId,
      // End of find.
      );
      // If the referenced anchor is missing from parent, throw an error.
      if (!anchor) {
        // Descriptive error for missing anchor.
        throw new Error(
          // Include anchor ID and parent ID.
          `Anchor "${object.attachment.anchorId}" does not exist on "${parent.id}".`,
        // End of Error constructor.
        );
      // End of anchor check.
      }
      // Get the parent's horizontal scale factor, defaulting to 1.
      const parentScaleX = parent.scaleX ?? 1;
      // Get the parent's vertical scale factor, defaulting to 1.
      const parentScaleY = parent.scaleY ?? 1;
      // Calculate how the anchor position on the parent rotates according to parent rotation.
      const anchorOffset = rotatePoint(
        // Scale anchor X by parent horizontal scale.
        anchor.x * parentScaleX,
        // Scale anchor Y by parent vertical scale.
        anchor.y * parentScaleY,
        // Rotate by parent's rotation angle.
        parent.rotation ?? 0,
      // End of anchorOffset rotatePoint call.
      );
      // Calculate relative offset of attached child object rotated by combined parent + anchor rotation.
      const relativeOffset = rotatePoint(
        // Scale child X offset by parent scale.
        object.x * parentScaleX,
        // Scale child Y offset by parent scale.
        object.y * parentScaleY,
        // Rotate by sum of parent rotation and anchor rotation.
        (parent.rotation ?? 0) + (anchor.rotation ?? 0),
      // End of relativeOffset rotatePoint call.
      );
      // Construct the child's final world transform combining parent transform, anchor position, and child offset.
      world = {
        // Retain original child object properties.
        ...object,
        // Final World X: parent X + anchor rotated offset X + child rotated offset X.
        x: parent.x + anchorOffset.x + relativeOffset.x,
        // Final World Y: parent Y + anchor rotated offset Y + child rotated offset Y.
        y: parent.y + anchorOffset.y + relativeOffset.y,
        // Final World Rotation: sum of parent rotation, anchor angle, and child's own rotation.
        rotation:
          (parent.rotation ?? 0) +
          (anchor.rotation ?? 0) +
          (object.rotation ?? 0),
        // Final World Scale X: parent scale multiplied by child scale.
        scaleX: (parent.scaleX ?? 1) * (object.scaleX ?? 1),
        // Final World Scale Y: parent scale multiplied by child scale.
        scaleY: (parent.scaleY ?? 1) * (object.scaleY ?? 1),
        // Final World Opacity: parent opacity multiplied by child opacity.
        opacity: (parent.opacity ?? 1) * (object.opacity ?? 1),
      // End of world object.
      };
    // End of attachment check.
    }
    // Remove object from active recursion stack since resolving is complete.
    active.delete(objectId);
    // Cache the resolved world object for future lookups.
    evaluated.set(objectId, world);
    // Return the calculated world-space object.
    return world;
  // End of resolve function.
  }

  // Resolve world transforms for all objects and return the resulting array.
  return objects.map((object) => resolve(object.id));
// End of evaluateProjectAtFrame function.
}

// Function to convert a world coordinate point into an offset relative to an anchor on a parent object.
export function worldPointToAttachmentOffset(parent, anchor, point) {
  // Compute anchor's rotated offset on the parent in world coordinates.
  const anchorOffset = rotatePoint(
    // Anchor X scaled by parent's horizontal scale.
    anchor.x * (parent.scaleX ?? 1),
    // Anchor Y scaled by parent's vertical scale.
    anchor.y * (parent.scaleY ?? 1),
    // Rotated by parent's rotation angle.
    parent.rotation ?? 0,
  // End of anchorOffset rotatePoint call.
  );
  // Calculate difference between target world point and parent's anchor location.
  const delta = {
    // Difference in X position.
    x: point.x - parent.x - anchorOffset.x,
    // Difference in Y position.
    y: point.y - parent.y - anchorOffset.y,
  // End of delta object.
  };
  // Un-rotate the delta by negative parent rotation to bring it into parent's local orientation.
  const parentLocal = rotatePoint(delta.x, delta.y, -(parent.rotation ?? 0));
  // Un-rotate further by negative anchor rotation to align with anchor's coordinate axes.
  const anchorLocal = rotatePoint(
    // Local X coordinate.
    parentLocal.x,
    // Local Y coordinate.
    parentLocal.y,
    // Un-rotate by anchor's angle.
    -(anchor.rotation ?? 0),
  // End of anchorLocal rotatePoint call.
  );
  // Divide by parent scale factors to yield normalized local offset coordinates.
  return {
    // Local X offset normalized by parent scaleX.
    x: anchorLocal.x / (parent.scaleX ?? 1),
    // Local Y offset normalized by parent scaleY.
    y: anchorLocal.y / (parent.scaleY ?? 1),
  // End of return object.
  };
// End of worldPointToAttachmentOffset function.
}
