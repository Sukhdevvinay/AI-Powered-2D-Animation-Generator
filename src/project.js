// Import the list of properties that can be animated and the supported easing (speed curve) types
import {
  ANIMATABLE_PROPERTIES,
  EASING_TYPES,
} from './animation.js';
// Import limits and helpers related to artwork/asset handling from the asset pipeline module
import {
  MAX_PROJECT_ASSETS,
  MAX_TOTAL_ARTWORK_BYTES,
  SUPPORTED_ARTWORK_TYPES,
  validateAssetSource,
} from './assetPipeline.js';
import { normalizeCamera } from './camera.js';

// Defines the versioned project shape and creates, parses, and validates saved
// editor data, including legacy projects, assets, animation, and relationships.

// The version number for this project file format — used to check compatibility when loading a saved file
export const PROJECT_VERSION = 1;
// The width of the animation stage in pixels (like a canvas width)
export const PROJECT_WIDTH = 1280;
// The height of the animation stage in pixels (like a canvas height)
export const PROJECT_HEIGHT = 720;
// How long a new project lasts by default, in seconds
export const DEFAULT_DURATION_SECONDS = 10;
// The longest a project can be, in seconds (10 minutes)
export const MAX_DURATION_SECONDS = 600;
// The key used to store/retrieve the project data in the browser's local storage (autosave)
export const AUTOSAVE_KEY = 'animator-editor-project-v1';

// The maximum number of objects (shapes, images, etc.) allowed in a project
const MAX_OBJECTS = 10000;
// The maximum number of body parts a character object can have
const MAX_CHARACTER_PARTS = 1000;
// The maximum number of components an assembly object can have
const MAX_ASSEMBLY_COMPONENTS = 1000;
// The maximum number of anchor points an object can have
const MAX_ANCHORS = 100;
// The maximum number of characters allowed in a text object's content
const MAX_TEXT_LENGTH = 10000;
// A regular expression (pattern) that valid IDs must match — only letters, numbers, dashes, underscores, 1–128 chars
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
// A regular expression that valid hex color codes must match — e.g. #ff0000 for red
const COLOR_PATTERN = /^#[0-9a-f]{6}$/i;

// Check if a value is a plain object (not an array and not null)
function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

// Make sure a value is a valid finite number and optionally at least a minimum value; throw an error if not
function requireNumber(value, label, minimum = -Infinity) {
  // If the value is not a number, is infinite (like Infinity), or is below the minimum, throw an error
  if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum) {
    throw new Error(`${label} must be a finite number${minimum > -Infinity ? ` greater than or equal to ${minimum}` : ''}.`);
  }
  // Return the value since it passed all the checks
  return value;
}

// Take a raw keyframes object and validate + clean up each keyframe for each animated property
function normalizeKeyframes(value, label) {
  // If no keyframes were provided, just return nothing (undefined)
  if (value === undefined) return undefined;
  // Keyframes must be a plain object, not an array or null
  if (!isRecord(value)) throw new Error(`${label} keyframes must be an object.`);

  // Start with an empty object to hold the cleaned-up keyframes
  const keyframes = {};
  // Loop through each animated property (like x, y, opacity) and its list of keyframes
  for (const [property, frames] of Object.entries(value)) {
    // Check that the property is one the app actually supports animating
    if (!ANIMATABLE_PROPERTIES.includes(property)) {
      throw new Error(`${label} has an unsupported keyframe property "${property}".`);
    }
    // The keyframes for each property must be in an array
    if (!Array.isArray(frames)) {
      throw new Error(`${label} ${property} keyframes must be an array.`);
    }

    // Keep track of frame numbers we've already seen, so we can detect duplicates
    const seenFrames = new Set();
    // Process each individual keyframe in the list
    keyframes[property] = frames
      .map((keyframe, frameIndex) => {
        // Build a human-readable label for this specific keyframe (for error messages)
        const frameLabel = `${label} ${property} keyframe ${frameIndex + 1}`;
        // Each keyframe must be a plain object
        if (!isRecord(keyframe)) {
          throw new Error(`${frameLabel} must be an object.`);
        }
        // The frame number must be a whole number (integer) that is 0 or greater
        if (!Number.isInteger(keyframe.frame) || keyframe.frame < 0) {
          throw new Error(`${frameLabel} frame must be a non-negative integer.`);
        }
        // No two keyframes for the same property can sit on the same frame number
        if (seenFrames.has(keyframe.frame)) {
          throw new Error(`${label} has duplicate ${property} keyframes at frame ${keyframe.frame}.`);
        }
        // Remember this frame number so we can catch duplicates later
        seenFrames.add(keyframe.frame);
        // Validate and get the numeric value of this keyframe
        const value = requireNumber(keyframe.value, `${frameLabel} value`);
        // For scaleX and scaleY, the value must be at least 0.01 (can't scale to zero or negative)
        if (
          (property === 'scaleX' || property === 'scaleY') &&
          value < 0.01
        ) {
          throw new Error(`${frameLabel} scale must be at least 0.01.`);
        }
        // For opacity, the value must be between 0 (invisible) and 1 (fully visible)
        if (
          property === 'opacity' &&
          (value < 0 || value > 1)
        ) {
          throw new Error(`${frameLabel} opacity must be between 0 and 1.`);
        }
        // If an easing type is provided, make sure it's one of the supported types
        if (
          keyframe.easing !== undefined &&
          !EASING_TYPES.includes(keyframe.easing)
        ) {
          throw new Error(`${frameLabel} has an unsupported easing type.`);
        }

        // Return a clean, standardized keyframe object
        return {
          // The frame number at which this keyframe happens
          frame: keyframe.frame,
          // The numeric value at this keyframe (e.g. x position, opacity level)
          value,
          // Only include the easing field if it was actually provided
          ...(keyframe.easing === undefined
            ? {}
            : { easing: keyframe.easing }),
        };
      })
      // Sort the keyframes in order from first frame to last frame
      .sort((first, second) => first.frame - second.frame);
  }

  // Return the fully validated and sorted keyframes object
  return keyframes;
}

// Validate and clean up a character object (a rigged figure made of body parts)
function normalizeCharacter(value, label, ids, common) {
  // The character must have a name that is a string no longer than 100 characters
  if (typeof value.name !== 'string' || value.name.length > 100) {
    throw new Error(`${label} name must be a string of at most 100 characters.`);
  }
  // The character must have a parts array with at least 1 and at most MAX_CHARACTER_PARTS body parts
  if (
    !Array.isArray(value.parts) ||
    value.parts.length === 0 ||
    value.parts.length > MAX_CHARACTER_PARTS
  ) {
    throw new Error(
      `${label} parts must be an array of 1 to ${MAX_CHARACTER_PARTS} body parts.`,
    );
  }

  // Track the IDs of parts already processed in this character to catch duplicates
  const partIds = new Set();
  // Process each body part one by one
  const parts = value.parts.map((part, index) => {
    // Create a label for this part for use in error messages
    const partLabel = `${label} part ${index + 1}`;
    // Each part must be a plain object
    if (!isRecord(part)) throw new Error(`${partLabel} must be an object.`);
    // The part's ID must be a string that matches the allowed ID pattern
    if (typeof part.id !== 'string' || !ID_PATTERN.test(part.id)) {
      throw new Error(`${partLabel} has an invalid ID.`);
    }
    // The ID must not already exist anywhere in the project
    if (ids.has(part.id) || partIds.has(part.id)) {
      throw new Error(`Duplicate object or character part ID "${part.id}".`);
    }
    // Register this ID in both the global and local ID sets
    ids.add(part.id);
    partIds.add(part.id);
    // Character parts support the established shapes plus editable facial strokes.
    if (!['ellipse', 'roundedRect', 'line'].includes(part.shape)) {
      throw new Error(`${partLabel} has an unsupported shape.`);
    }
    const points = part.shape === 'line'
      ? (() => {
          if (!Array.isArray(part.points) || part.points.length < 4 || part.points.length % 2 !== 0) {
            throw new Error(`${partLabel} line points must contain at least two coordinate pairs.`);
          }
          return part.points.map((point, pointIndex) =>
            requireNumber(point, `${partLabel} line point ${pointIndex + 1}`));
        })()
      : undefined;
    // The parentId must be either null (no parent) or a string
    if (part.parentId !== null && typeof part.parentId !== 'string') {
      throw new Error(`${partLabel} parent ID must be a string or null.`);
    }
    // If a parentId string is given, it must match the valid ID pattern
    if (part.parentId !== null && !ID_PATTERN.test(part.parentId)) {
      throw new Error(`${partLabel} has an invalid parent ID.`);
    }
    // If a role is specified, it must be either 'joint' or 'detail'
    if (
      part.role !== undefined &&
      !['joint', 'detail'].includes(part.role)
    ) {
      throw new Error(`${partLabel} role must be joint or detail.`);
    }
    // Depth order (which layer it draws on) is only allowed on upper-arm joints and must be 'behind' or 'front'
    if (
      part.depthOrder !== undefined &&
      (!['behind', 'front'].includes(part.depthOrder) ||
        !/(?:left|right)-upper-arm$/.test(part.id.slice(value.id.length + 1)))
    ) {
      throw new Error(
        `${partLabel} depth order is only supported on upper-arm joints and must be behind or front.`,
      );
    }
    // The fill color must be a valid six-digit hex color string like #ff0000
    if (typeof part.fill !== 'string' || !COLOR_PATTERN.test(part.fill)) {
      throw new Error(`${partLabel} must have a valid six-digit hex fill color.`);
    }

    // Validate and get the width (must be at least 1)
    const width = requireNumber(part.width, `${partLabel} width`, 1);
    // Validate and get the height (must be at least 1)
    const height = requireNumber(part.height, `${partLabel} height`, 1);
    // Calculate the corner radius — if not given, default based on shape; for roundedRect, use the largest possible circle
    const cornerRadius =
      part.cornerRadius === undefined
        ? part.shape === 'roundedRect'
          ? Math.min(width, height) / 2
          : 0
        : requireNumber(part.cornerRadius, `${partLabel} corner radius`, 0);
    // The corner radius can't be bigger than half of the smallest side (otherwise the shape would look wrong)
    if (cornerRadius > Math.min(width, height) / 2) {
      throw new Error(`${partLabel} corner radius is too large.`);
    }
    const opacity = part.opacity === undefined
      ? undefined
      : requireNumber(part.opacity, `${partLabel} opacity`, 0);
    if (opacity !== undefined && opacity > 1) {
      throw new Error(`${partLabel} opacity must be at most 1.`);
    }
    const scaleX =
      part.scaleX === undefined
        ? undefined
        : requireNumber(part.scaleX, `${partLabel} horizontal scale`, 0.01);
    const scaleY =
      part.scaleY === undefined
        ? undefined
        : requireNumber(part.scaleY, `${partLabel} vertical scale`, 0.01);
    let lineStyle = {};
    if (part.shape === 'line') {
      if (typeof part.stroke !== 'string' || !COLOR_PATTERN.test(part.stroke)) {
        throw new Error(`${partLabel} must have a valid line stroke color.`);
      }
      const strokeWidth = requireNumber(part.strokeWidth, `${partLabel} stroke width`, 0.1);
      const tension = part.tension === undefined
        ? 0
        : requireNumber(part.tension, `${partLabel} line tension`, 0);
      if (tension > 1) throw new Error(`${partLabel} line tension must not exceed 1.`);
      lineStyle = { stroke: part.stroke, strokeWidth, tension };
    }
    // Validate and normalize any keyframe animations on this part
    const keyframes = normalizeKeyframes(part.keyframes, partLabel);

    // Return the clean, validated body part object
    return {
      // The unique ID of this part
      id: part.id,
      // The ID of this part's parent (or null if it's the root part)
      parentId: part.parentId,
      // The shape type (ellipse, roundedRect, or line)
      shape: part.shape,
      // Only include role if it was provided
      ...(part.role === undefined ? {} : { role: part.role }),
      // Only include depthOrder if it was provided
      ...(part.depthOrder === undefined
        ? {}
        : { depthOrder: part.depthOrder }),
      // The local x position of this part relative to its parent
      x: requireNumber(part.x, `${partLabel} local x position`),
      // The local y position of this part relative to its parent
      y: requireNumber(part.y, `${partLabel} local y position`),
      // Only include horizontal shape offset if it was provided
      ...(part.shapeOffsetX === undefined
        ? {}
        : {
            shapeOffsetX: requireNumber(
              part.shapeOffsetX,
              `${partLabel} shape horizontal offset`,
            ),
          }),
      // Only include vertical shape offset if it was provided
      ...(part.shapeOffsetY === undefined
        ? {}
        : {
            shapeOffsetY: requireNumber(
              part.shapeOffsetY,
              `${partLabel} shape vertical offset`,
            ),
          }),
      // The width of this part
      width,
      // The height of this part
      height,
      // The rotation angle in degrees; defaults to 0 if not provided
      rotation:
        part.rotation === undefined
          ? 0
          : requireNumber(part.rotation, `${partLabel} rotation`),
      ...(scaleX === undefined ? {} : { scaleX }),
      ...(scaleY === undefined ? {} : { scaleY }),
      // The fill color of this part
      fill: part.fill,
      // The corner radius for rounding the corners of the shape
      cornerRadius,
      ...(opacity === undefined ? {} : { opacity }),
      ...(points ? { points } : {}),
      ...lineStyle,
      // Only include keyframes if there are any
      ...(keyframes && Object.keys(keyframes).length > 0 ? { keyframes } : {}),
    };
  });

  // Build a quick-lookup map from each part's ID to the part itself
  const partsById = new Map(parts.map((part) => [part.id, part]));
  // Find all parts that have no parent (i.e., the root part)
  const roots = parts.filter((part) => part.parentId === null);
  // A character must have exactly one root body part (the main body)
  if (roots.length !== 1) {
    throw new Error(`${label} must have exactly one root body part.`);
  }
  // Loop through every part to do extra structural checks
  for (const part of parts) {
    // Depth-ordered upper arms must be direct children of the root body part
    if (part.depthOrder !== undefined && part.parentId !== roots[0].id) {
      throw new Error(
        `${label} depth-ordered upper arms must be direct children of the root body part.`,
      );
    }
    // If a part claims to have a parent, that parent must actually exist in the parts list
    if (part.parentId !== null && !partsById.has(part.parentId)) {
      throw new Error(`${label} part "${part.id}" has an unknown parent ID.`);
    }

    // Check for circular parent references (a part cannot eventually be its own ancestor)
    // Start by visiting the current part's own ID
    const visited = new Set([part.id]);
    // Start climbing up the parent chain
    let ancestorId = part.parentId;
    // Keep going up the chain until we reach a part with no parent
    while (ancestorId !== null) {
      // If we encounter an ID we've already visited, there's a cycle
      if (visited.has(ancestorId)) {
        throw new Error(`${label} parts must not contain parent cycles.`);
      }
      // Mark this ancestor as visited
      visited.add(ancestorId);
      // Move to the next ancestor up the chain
      ancestorId = partsById.get(ancestorId)?.parentId;
    }
  }

  // Return the validated character object, spreading the common fields and adding character-specific ones
  return {
    // Spread common fields shared by all object types (id, x, y, rotation, etc.)
    ...common,
    // Set the type explicitly to 'character'
    type: 'character',
    // The display name of the character
    name: value.name,
    // The list of validated body parts
    parts,
  };
}

// Validate and clean up an assembly object (a group of simple shapes like rectangles, circles, text, paths)
function normalizeAssembly(value, label, ids, common, assetsById) {
  // The assembly must have a non-empty name string no longer than 100 characters
  if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 100) {
    throw new Error(`${label} name must be a non-empty string of at most 100 characters.`);
  }
  // The components array must exist and have between 1 and MAX_ASSEMBLY_COMPONENTS items
  if (
    !Array.isArray(value.components) ||
    value.components.length === 0 ||
    value.components.length > MAX_ASSEMBLY_COMPONENTS
  ) {
    throw new Error(
      `${label} components must be an array of 1 to ${MAX_ASSEMBLY_COMPONENTS} components.`,
    );
  }

  // Validate and normalize each component in the assembly
  const components = value.components.map((component, index) => {
    // Build a human-readable label for this component for error messages
    const componentLabel = `${label} component ${index + 1}`;
    // Each component must be a plain object
    if (!isRecord(component)) {
      throw new Error(`${componentLabel} must be an object.`);
    }
    // The component's ID must be a valid string matching the ID pattern
    if (typeof component.id !== 'string' || !ID_PATTERN.test(component.id)) {
      throw new Error(`${componentLabel} has an invalid ID.`);
    }
    // The component ID must not already be used elsewhere in the project
    if (ids.has(component.id)) {
      throw new Error(`Duplicate object or component ID "${component.id}".`);
    }
    // Register this component's ID globally
    ids.add(component.id);
    // Components are drawable shapes/text or transform-only hierarchy groups.
    if (!['rectangle', 'circle', 'text', 'path', 'group'].includes(component.type)) {
      throw new Error(`${componentLabel} has an unsupported type.`);
    }
    // If a parentId is given, it must be either null or a valid ID string
    if (
      component.parentId !== undefined &&
      component.parentId !== null &&
      (typeof component.parentId !== 'string' ||
        !ID_PATTERN.test(component.parentId))
    ) {
      throw new Error(`${componentLabel} parent ID must be a valid ID or null.`);
    }
    const fill =
      component.type === 'group' && component.fill === undefined
        ? '#000000'
        : component.fill;
    // The fill color must be valid even when fill is disabled.
    if (typeof fill !== 'string' || !COLOR_PATTERN.test(fill)) {
      throw new Error(`${componentLabel} must have a valid six-digit hex fill color.`);
    }
    const fillEnabled = component.fillEnabled ?? component.type !== 'group';
    const strokeEnabled = component.strokeEnabled ?? component.type === 'path';
    if (typeof fillEnabled !== 'boolean' || typeof strokeEnabled !== 'boolean') {
      throw new Error(`${componentLabel} fill and stroke enabled flags must be booleans.`);
    }
    const stroke = component.stroke ?? fill;
    if (typeof stroke !== 'string' || !COLOR_PATTERN.test(stroke)) {
      throw new Error(`${componentLabel} must have a valid six-digit hex stroke color.`);
    }
    const strokeWidth =
      component.strokeWidth === undefined
        ? component.type === 'path'
          ? 2
          : 1
        : requireNumber(component.strokeWidth, `${componentLabel} stroke width`, 0);

    // Build the base object with fields that are common across all component types
    const normalized = {
      // The unique ID for this component
      id: component.id,
      // The shape/content type of this component
      type: component.type,
      // The parent component's ID, or null if it has no parent (use ?? to default to null)
      parentId: component.parentId ?? null,
      // The local x position relative to its parent
      x: requireNumber(component.x, `${componentLabel} local x position`),
      // The local y position relative to its parent
      y: requireNumber(component.y, `${componentLabel} local y position`),
      // Rotation in degrees; defaults to 0 if not provided
      rotation:
        component.rotation === undefined
          ? 0
          : requireNumber(component.rotation, `${componentLabel} rotation`),
      // Horizontal scale factor; defaults to 1 (no scaling) if not provided
      scaleX:
        component.scaleX === undefined
          ? 1
          : requireNumber(component.scaleX, `${componentLabel} horizontal scale`, 0.01),
      // Vertical scale factor; defaults to 1 (no scaling) if not provided
      scaleY:
        component.scaleY === undefined
          ? 1
          : requireNumber(component.scaleY, `${componentLabel} vertical scale`, 0.01),
      // Opacity from 0 (invisible) to 1 (fully visible); defaults to 1
      opacity:
        component.opacity === undefined
          ? 1
          : requireNumber(component.opacity, `${componentLabel} opacity`, 0),
      // The fill color as a hex string
      fill,
      fillEnabled,
      stroke,
      strokeEnabled,
      strokeWidth,
    };
    // Opacity cannot be greater than 1 (fully visible is the maximum)
    if (normalized.opacity > 1) {
      throw new Error(`${componentLabel} opacity must be less than or equal to 1.`);
    }

    // Groups carry transforms and hierarchy but do not draw geometry.
    if (component.type === 'group') {
      // No shape-specific properties apply to transform-only groups.
    // Handle type-specific fields for rectangles
    } else if (component.type === 'rectangle') {
      // Width must be a number of at least 1
      normalized.width = requireNumber(
        component.width,
        `${componentLabel} width`,
        1,
      );
      // Height must be a number of at least 1
      normalized.height = requireNumber(
        component.height,
        `${componentLabel} height`,
        1,
      );
      // Corner radius defaults to 0 (sharp corners) if not given
      normalized.cornerRadius =
        component.cornerRadius === undefined
          ? 0
          : requireNumber(
              component.cornerRadius,
              `${componentLabel} corner radius`,
              0,
            );
      // The corner radius cannot exceed half the smallest side
      if (
        normalized.cornerRadius >
        Math.min(normalized.width, normalized.height) / 2
      ) {
        throw new Error(`${componentLabel} corner radius is too large.`);
      }
    // Handle type-specific fields for circles
    } else if (component.type === 'circle') {
      // Radius must be a number of at least 1
      normalized.radius = requireNumber(
        component.radius,
        `${componentLabel} radius`,
        1,
      );
    // Handle type-specific fields for text components
    } else if (component.type === 'text') {
      // The text content must be a string no longer than MAX_TEXT_LENGTH characters
      if (
        typeof component.text !== 'string' ||
        component.text.length > MAX_TEXT_LENGTH
      ) {
        throw new Error(
          `${componentLabel} text must be a string of at most ${MAX_TEXT_LENGTH} characters.`,
        );
      }
      // Text alignment must be left, center, or right (defaults to left if not given)
      if (!['left', 'center', 'right'].includes(component.align ?? 'left')) {
        throw new Error(`${componentLabel} text alignment must be left, center, or right.`);
      }
      // Store the text content
      normalized.text = component.text;
      // Width must be at least 1
      normalized.width = requireNumber(
        component.width,
        `${componentLabel} width`,
        1,
      );
      // Font size must be at least 1
      normalized.fontSize = requireNumber(
        component.fontSize,
        `${componentLabel} font size`,
        1,
      );
      // Store text alignment; defaults to 'left' if not provided
      normalized.align = component.align ?? 'left';
    // Handle type-specific fields for path (custom drawn shape) components
    } else {
      // Paths must contain between 2 and 128 x/y coordinate pairs.
      if (
        !Array.isArray(component.points) ||
        component.points.length < 4 ||
        component.points.length > 256 ||
        component.points.length % 2 !== 0
      ) {
        throw new Error(
          `${componentLabel} path points must contain 2 to 128 x/y coordinate pairs.`,
        );
      }
      // Validate each point coordinate is a finite number
      normalized.points = component.points.map((coordinate, coordinateIndex) =>
        requireNumber(
          coordinate,
          `${componentLabel} path coordinate ${coordinateIndex + 1}`,
        ),
      );
      // Tension controls how curved the path is; defaults to 0.35 if not given
      normalized.tension =
        component.tension === undefined
          ? 0.35
          : requireNumber(component.tension, `${componentLabel} path tension`, 0);
      // Tension cannot be more than 1.5 (too curvy)
      if (normalized.tension > 1.5) {
        throw new Error(`${componentLabel} path tension must be at most 1.5.`);
      }
      // Closed determines if the path's end connects back to the start; defaults to false (open path)
      normalized.closed = component.closed ?? false;
      // The closed flag must be a true or false boolean
      if (typeof normalized.closed !== 'boolean') {
        throw new Error(`${componentLabel} path closed flag must be a boolean.`);
      }
      // Open paths (not closed) must have a stroke width of at least 1 so they're visible
      if (!normalized.closed && normalized.strokeEnabled && normalized.strokeWidth < 1) {
        throw new Error(`${componentLabel} open paths need a visible stroke width.`);
      }
      if (!['butt', 'round', 'square'].includes(component.strokeLinecap ?? 'round')) {
        throw new Error(`${componentLabel} path line cap is invalid.`);
      }
      if (!['miter', 'round', 'bevel'].includes(component.strokeLinejoin ?? 'round')) {
        throw new Error(`${componentLabel} path line join is invalid.`);
      }
      normalized.strokeLinecap = component.strokeLinecap ?? 'round';
      normalized.strokeLinejoin = component.strokeLinejoin ?? 'round';
    }

    // Validate and normalize any animation keyframes for this component
    const keyframes = normalizeKeyframes(
      component.keyframes,
      componentLabel,
    );
    // Only attach keyframes to the component if there are any
    if (keyframes && Object.keys(keyframes).length > 0) {
      normalized.keyframes = keyframes;
    }
    // Return the fully validated component object
    return normalized;
  });

  // Build a quick-lookup map from component ID to component object
  const componentsById = new Map(components.map((item) => [item.id, item]));
  // Check every component for structural issues (unknown parent, or circular parent chains)
  for (const component of components) {
    // If a component has a parentId that doesn't exist in the assembly, that's an error
    if (component.parentId !== null && !componentsById.has(component.parentId)) {
      throw new Error(
        `${label} component "${component.id}" has an unknown parent ID.`,
      );
    }
    // Start cycle detection by visiting the current component's own ID
    const visited = new Set([component.id]);
    // Start climbing up the parent chain
    let ancestorId = component.parentId;
    // Keep walking up the chain until there is no more parent
    while (ancestorId !== null) {
      // If we see an ID we've already visited, there's a circular reference
      if (visited.has(ancestorId)) {
        throw new Error(`${label} components must not contain parent cycles.`);
      }
      // Mark this ancestor as visited
      visited.add(ancestorId);
      // Move to the next ancestor; fall back to null if the ancestor has no parent
      ancestorId = componentsById.get(ancestorId)?.parentId ?? null;
    }
  }

  let sourceAssetId;
  if (value.sourceAssetId !== undefined) {
    sourceAssetId = requireId(value.sourceAssetId, `${label} source asset ID`);
    if (!assetsById.has(sourceAssetId)) {
      throw new Error(`${label} references an unknown source artwork asset.`);
    }
  }

  // Return the validated assembly object with common fields and assembly-specific ones
  return {
    // Spread the common fields shared by all object types
    ...common,
    // Set the type explicitly to 'assembly'
    type: 'assembly',
    // Trim any extra whitespace from the assembly name
    name: value.name.trim(),
    // The list of validated components
    components,
    ...(sourceAssetId === undefined ? {} : { sourceAssetId }),
  };
}

// Validate and clean up an array of anchor points on an object (snap/attach points)
function normalizeAnchors(value, label) {
  // If no anchors were provided, return nothing (undefined)
  if (value === undefined) return undefined;
  // Anchors must be an array and cannot exceed the maximum allowed count
  if (!Array.isArray(value) || value.length > MAX_ANCHORS) {
    throw new Error(`${label} anchors must be an array of at most ${MAX_ANCHORS} items.`);
  }
  // Keep track of anchor IDs to detect duplicates
  const seen = new Set();
  // Process and validate each anchor
  return value.map((anchor, index) => {
    // Create a human-readable label for this anchor for error messages
    const anchorLabel = `${label} anchor ${index + 1}`;
    // Each anchor must be a plain object
    if (!isRecord(anchor)) throw new Error(`${anchorLabel} must be an object.`);
    // The anchor's ID must be a valid string matching the ID pattern
    if (typeof anchor.id !== 'string' || !ID_PATTERN.test(anchor.id)) {
      throw new Error(`${anchorLabel} has an invalid ID.`);
    }
    // The same anchor ID must not appear twice on the same object
    if (seen.has(anchor.id)) {
      throw new Error(`${label} has duplicate anchor ID "${anchor.id}".`);
    }
    // Register this anchor ID as seen
    seen.add(anchor.id);
    // Return the clean, validated anchor object
    return {
      // The unique ID for this anchor point
      id: anchor.id,
      // The x position of the anchor on the object
      x: requireNumber(anchor.x, `${anchorLabel} x position`),
      // The y position of the anchor on the object
      y: requireNumber(anchor.y, `${anchorLabel} y position`),
      // The rotation of the anchor; defaults to 0 if not provided
      rotation:
        anchor.rotation === undefined
          ? 0
          : requireNumber(anchor.rotation, `${anchorLabel} rotation`),
    };
  });
}

// Validate and clean up the array of artwork assets (images, SVGs) in a project
function normalizeAssets(value, ids) {
  // Use an empty array if no assets were provided
  const assets = value ?? [];
  // Assets must be an array and cannot exceed the maximum allowed count
  if (!Array.isArray(assets) || assets.length > MAX_PROJECT_ASSETS) {
    throw new Error(
      `Project artwork assets must be an array of at most ${MAX_PROJECT_ASSETS} items.`,
    );
  }
  // Track the total byte size of all assets to enforce the combined size limit
  let totalBytes = 0;
  // Process and validate each asset in the list
  return assets.map((asset, index) => {
    // Create a human-readable label for this asset for error messages
    const label = `Artwork asset ${index + 1}`;
    // Each asset must be a plain object
    if (!isRecord(asset)) throw new Error(`${label} must be an object.`);
    // The asset's ID must be a valid string matching the ID pattern
    if (typeof asset.id !== 'string' || !ID_PATTERN.test(asset.id)) {
      throw new Error(`${label} has an invalid ID.`);
    }
    // The asset's ID must not already be in use anywhere in the project
    if (ids.has(asset.id)) {
      throw new Error(`Duplicate project resource ID "${asset.id}".`);
    }
    // Register this asset's ID globally
    ids.add(asset.id);
    // The asset must have a non-empty name that is at most 160 characters
    if (
      typeof asset.name !== 'string' ||
      !asset.name.trim() ||
      asset.name.length > 160
    ) {
      throw new Error(`${label} name must be between 1 and 160 characters.`);
    }
    // The asset's MIME type (file format) must be one of the supported types
    if (!Object.values(SUPPORTED_ARTWORK_TYPES).includes(asset.mimeType)) {
      throw new Error(`${label} has an unsupported artwork format.`);
    }
    // Validate the actual data URL (the encoded file content) and get the raw bytes
    const bytes = validateAssetSource(asset.dataUrl, asset.mimeType);
    // Add this asset's byte size to the running total
    totalBytes += bytes.length;
    // The combined size of all assets cannot exceed 8 MB
    if (totalBytes > MAX_TOTAL_ARTWORK_BYTES) {
      throw new Error('Project artwork assets cannot exceed 8 MB combined.');
    }
    // Determine whether this is a vector (SVG) or raster (bitmap) image
    const kind = asset.mimeType === 'image/svg+xml' ? 'vector' : 'raster';
    // If a kind was explicitly given, it must match what we calculated from the MIME type
    if (asset.kind !== undefined && asset.kind !== kind) {
      throw new Error(`${label} kind does not match its artwork format.`);
    }
    // Default the category to 'artwork' if not provided
    const category = asset.category ?? 'artwork';
    // The category must be a non-empty string of at most 64 characters
    if (
      typeof category !== 'string' ||
      !category.trim() ||
      category.length > 64
    ) {
      throw new Error(`${label} category must be a non-empty string of at most 64 characters.`);
    }
    // Default tags to an empty array if not provided
    const tags = asset.tags ?? [];
    // Tags must be an array of up to 32 non-empty strings, each at most 40 characters
    if (
      !Array.isArray(tags) ||
      tags.length > 32 ||
      tags.some(
        (tag) =>
          typeof tag !== 'string' ||
          !tag.trim() ||
          tag.length > 40,
      )
    ) {
      throw new Error(`${label} tags must be up to 32 non-empty strings of at most 40 characters.`);
    }
    // Default origin to the top-left corner (0, 0) if not provided
    const origin = asset.origin ?? { x: 0, y: 0 };
    // The origin must be a plain object with x and y values between 0 and 1 (normalized coordinates)
    if (
      !isRecord(origin) ||
      typeof origin.x !== 'number' ||
      !Number.isFinite(origin.x) ||
      origin.x < 0 ||
      origin.x > 1 ||
      typeof origin.y !== 'number' ||
      !Number.isFinite(origin.y) ||
      origin.y < 0 ||
      origin.y > 1
    ) {
      throw new Error(`${label} origin must use normalized x and y values from 0 to 1.`);
    }
    // Default editableParts to an empty array if not provided
    const editableParts = asset.editableParts ?? [];
    // editableParts must be an array of valid ID strings, with no more than 1000 entries
    if (
      !Array.isArray(editableParts) ||
      editableParts.length > 1000 ||
      editableParts.some(
        (partId) => typeof partId !== 'string' || !ID_PATTERN.test(partId),
      )
    ) {
      throw new Error(`${label} editable parts must be an array of valid part IDs.`);
    }
    // Return the clean, validated asset object
    return {
      // The unique ID of this asset
      id: asset.id,
      // The display name of the asset (trimmed of whitespace)
      name: asset.name.trim(),
      // The MIME type (file format) of the asset, e.g. 'image/png'
      mimeType: asset.mimeType,
      // Whether this is a 'vector' or 'raster' image
      kind,
      // The category the asset belongs to (trimmed of whitespace)
      category: category.trim(),
      // De-duplicated and trimmed list of tags
      tags: [...new Set(tags.map((tag) => tag.trim()))],
      // The origin point as normalized x/y values (0 to 1)
      origin: { x: origin.x, y: origin.y },
      // A copy of the editableParts array
      editableParts: [...editableParts],
      // The raw data URL containing the encoded file content
      dataUrl: asset.dataUrl,
      // The width of the asset in pixels (must be at least 1)
      width: requireNumber(asset.width, `${label} width`, 1),
      // The height of the asset in pixels (must be at least 1)
      height: requireNumber(asset.height, `${label} height`, 1),
    };
  });
}

// Validate and clean up a single project object (a shape, image, character, etc. on the stage)
function normalizeObject(value, index, ids, assetsById) {
  // Create a human-readable label for this object for error messages
  const label = `Object ${index + 1}`;
  // The object must be a plain JavaScript object
  if (!isRecord(value)) throw new Error(`${label} must be an object.`);
  // The object's ID must be a valid string matching the allowed pattern
  if (typeof value.id !== 'string' || !ID_PATTERN.test(value.id)) {
    throw new Error(`${label} has an invalid ID.`);
  }
  // No two objects in the project can share the same ID
  if (ids.has(value.id)) throw new Error(`Duplicate object ID "${value.id}".`);
  // Register this object's ID so it won't be accepted again
  ids.add(value.id);

  // The type must be one of the six supported object types
  if (!['rectangle', 'circle', 'text', 'image', 'character', 'assembly'].includes(value.type)) {
    throw new Error(`${label} has an unsupported type.`);
  }

  // Build the common fields that every object type shares
  const common = {
    // The object's unique ID
    id: value.id,
    // The object's type (rectangle, circle, etc.)
    type: value.type,
    // The x position on the stage
    x: requireNumber(value.x, `${label} x position`),
    // The y position on the stage
    y: requireNumber(value.y, `${label} y position`),
    // Rotation in degrees; defaults to 0 if not provided
    rotation:
      value.rotation === undefined
        ? 0
        : requireNumber(value.rotation, `${label} rotation`),
  };
  // If a depthRole (layer) is specified, it must be one of the three valid options
  if (value.depthRole !== undefined) {
    if (!['background', 'midground', 'foreground'].includes(value.depthRole)) {
      throw new Error(`${label} depth role must be background, midground, or foreground.`);
    }
    // Store the validated depth role in the common object
    common.depthRole = value.depthRole;
  }
  // If a horizontal scale is provided, validate and store it
  if (value.scaleX !== undefined) {
    common.scaleX = requireNumber(value.scaleX, `${label} horizontal scale`, 0.01);
  }
  // If a vertical scale is provided, validate and store it
  if (value.scaleY !== undefined) {
    common.scaleY = requireNumber(value.scaleY, `${label} vertical scale`, 0.01);
  }
  // If opacity is provided, validate it and check it's not over 1
  if (value.opacity !== undefined) {
    common.opacity = requireNumber(value.opacity, `${label} opacity`, 0);
    // Opacity cannot exceed 1 (fully opaque)
    if (common.opacity > 1) {
      throw new Error(`${label} opacity must be less than or equal to 1.`);
    }
  }
  // Validate any animation keyframes on this object
  const keyframes = normalizeKeyframes(value.keyframes, label);
  // Only attach keyframes if there are any
  if (keyframes && Object.keys(keyframes).length > 0) {
    common.keyframes = keyframes;
  }
  // Validate any anchor points on this object
  const anchors = normalizeAnchors(value.anchors, label);
  // Only attach anchors if there are any
  if (anchors) common.anchors = anchors;
  // If this object is attached to another object, validate the attachment
  if (value.attachment !== undefined) {
    // The attachment must be a plain object
    if (!isRecord(value.attachment)) {
      throw new Error(`${label} attachment must be an object.`);
    }
    // Store the attachment, validating both the parentId and anchorId
    common.attachment = {
      // The ID of the parent object this object is attached to
      parentId: requireId(value.attachment.parentId, `${label} attachment parent ID`),
      // The ID of the specific anchor on the parent that this object attaches to
      anchorId: requireId(value.attachment.anchorId, `${label} attachment anchor ID`),
    };
    // An object cannot be attached to itself
    if (common.attachment.parentId === value.id) {
      throw new Error(`${label} cannot be attached to itself.`);
    }
  }

  // If the object is a character, delegate to the character normalizer
  if (value.type === 'character') {
    return normalizeCharacter(value, label, ids, common);
  }
  // If the object is an assembly, delegate to the assembly normalizer
  if (value.type === 'assembly') {
    return normalizeAssembly(value, label, ids, common, assetsById);
  }
  // Handle rectangle-specific validation
  if (value.type === 'rectangle') {
    // The fill color must be a valid hex color string
    if (typeof value.fill !== 'string' || !COLOR_PATTERN.test(value.fill)) {
      throw new Error(`${label} must have a valid six-digit hex fill color.`);
    }
    // Store the fill color in common fields
    common.fill = value.fill;
    // Return the rectangle object with width and height (each at least 5 pixels)
    return {
      // Spread the common fields
      ...common,
      // Width must be at least 5
      width: requireNumber(value.width, `${label} width`, 5),
      // Height must be at least 5
      height: requireNumber(value.height, `${label} height`, 5),
    };
  }

  // Handle circle-specific validation
  if (value.type === 'circle') {
    // The fill color must be a valid hex color string
    if (typeof value.fill !== 'string' || !COLOR_PATTERN.test(value.fill)) {
      throw new Error(`${label} must have a valid six-digit hex fill color.`);
    }
    // Store the fill color in common fields
    common.fill = value.fill;
    // Return the circle object with its radius (at least 5 pixels)
    return {
      // Spread the common fields
      ...common,
      // Radius must be at least 5
      radius: requireNumber(value.radius, `${label} radius`, 5),
    };
  }

  // Handle image-specific validation
  if (value.type === 'image') {
    // The image must reference an existing asset by its ID
    if (typeof value.assetId !== 'string' || !assetsById.has(value.assetId)) {
      throw new Error(`${label} references an unknown artwork asset.`);
    }
    // Use the asset's name if the object doesn't have its own name
    const name =
      value.name === undefined
        ? assetsById.get(value.assetId).name
        : value.name;
    // The name must be a string no longer than 160 characters
    if (typeof name !== 'string' || name.length > 160) {
      throw new Error(`${label} artwork name must be at most 160 characters.`);
    }
    // Return the image object with its dimensions and optional origin offsets
    return {
      // Spread the common fields
      ...common,
      // Set the type explicitly to 'image'
      type: 'image',
      // The ID of the asset this image displays
      assetId: value.assetId,
      // The display name for this image object
      name,
      // Width must be at least 1 pixel
      width: requireNumber(value.width, `${label} width`, 1),
      // Height must be at least 1 pixel
      height: requireNumber(value.height, `${label} height`, 1),
      // Only include horizontal origin if provided; validates it's between 0 and 1
      ...(value.originX === undefined
        ? {}
        : {
            originX: normalizeImageOrigin(value.originX, `${label} horizontal origin`),
          }),
      // Only include vertical origin if provided; validates it's between 0 and 1
      ...(value.originY === undefined
        ? {}
        : {
            originY: normalizeImageOrigin(value.originY, `${label} vertical origin`),
          }),
    };
  }

  // If we reach here, the type is 'text' — validate text-specific fields
  // The fill color must be a valid hex color string
  if (typeof value.fill !== 'string' || !COLOR_PATTERN.test(value.fill)) {
    throw new Error(`${label} must have a valid six-digit hex fill color.`);
  }
  // Store the fill color in common fields
  common.fill = value.fill;
  // The text content must be a string no longer than MAX_TEXT_LENGTH characters
  if (typeof value.text !== 'string' || value.text.length > MAX_TEXT_LENGTH) {
    throw new Error(`${label} text must be a string of at most ${MAX_TEXT_LENGTH} characters.`);
  }

  // Text alignment must be left, center, or right
  if (!['left', 'center', 'right'].includes(value.align)) {
    throw new Error(`${label} text alignment must be left, center, or right.`);
  }

  // Return the text object with all its properties
  return {
    // Spread the common fields
    ...common,
    // The text content to display
    text: value.text,
    // Width must be at least 10 pixels
    width: requireNumber(value.width, `${label} width`, 10),
    // Font size must be at least 5
    fontSize: requireNumber(value.fontSize, `${label} font size`, 5),
    // The text alignment (left, center, or right)
    align: value.align,
  };
}

// Validate an image's origin value (like anchor point); must be a number between 0 and 1
function normalizeImageOrigin(value, label) {
  // Make sure the value is a finite number and at least 0
  const origin = requireNumber(value, label, 0);
  // The origin cannot exceed 1 (normalized maximum)
  if (origin > 1) throw new Error(`${label} must be between 0 and 1.`);
  // Return the validated origin value
  return origin;
}

// Create a brand-new project object with the given objects, name, duration, and assets
export function createProject(
  objects,
  name = 'Untitled project',
  durationSeconds = DEFAULT_DURATION_SECONDS,
  assets = [],
  camera,
) {
  // Make sure the duration is a valid number and at least 1 second
  requireNumber(durationSeconds, 'Project duration', 1);
  // The duration cannot exceed the maximum allowed
  if (durationSeconds > MAX_DURATION_SECONDS) {
    throw new Error(
      `Project duration must be less than or equal to ${MAX_DURATION_SECONDS} seconds.`,
    );
  }
  // Return a new project object with all the standard fields filled in
  return {
    // The file format version number
    version: PROJECT_VERSION,
    // The name of the project
    name,
    // The width of the stage in pixels
    width: PROJECT_WIDTH,
    // The height of the stage in pixels
    height: PROJECT_HEIGHT,
    // How long the animation runs in seconds
    durationSeconds,
    // The list of objects (shapes, characters, etc.) on the stage
    objects,
    // The list of artwork assets (images, SVGs) used in the project
    assets,
    ...(camera === undefined
      ? {}
      : {
          camera: normalizeCamera(
            camera,
            PROJECT_WIDTH,
            PROJECT_HEIGHT,
            durationSeconds,
          ),
        }),
  };
}

// Parse and validate a JSON string representing a saved project, returning a clean project object
export function parseProject(contents) {
  // We'll store the parsed JSON here
  let project;
  // Attempt to parse the raw JSON text
  try {
    project = JSON.parse(contents);
  } catch {
    // If JSON.parse fails, the file is not valid JSON
    throw new Error('The selected file is not valid JSON.');
  }

  // The project must be a plain object (not an array or null)
  if (!isRecord(project)) throw new Error('The project file must contain a JSON object.');
  // The version in the file must match the version this code supports
  if (project.version !== PROJECT_VERSION) {
    throw new Error(`Unsupported project version. Expected version ${PROJECT_VERSION}.`);
  }
  // The stage dimensions must exactly match the expected width and height
  if (project.width !== PROJECT_WIDTH || project.height !== PROJECT_HEIGHT) {
    throw new Error(`The project stage must be ${PROJECT_WIDTH} × ${PROJECT_HEIGHT}.`);
  }
  // If a name is provided, it must be a string
  if (project.name !== undefined && typeof project.name !== 'string') {
    throw new Error('Project name must be a string.');
  }
  // Use the saved duration if given, otherwise fall back to the default; must be at least 1 second
  const durationSeconds =
    project.durationSeconds === undefined
      ? DEFAULT_DURATION_SECONDS
      : requireNumber(project.durationSeconds, 'Project duration', 1);
  // The duration cannot exceed the maximum allowed
  if (durationSeconds > MAX_DURATION_SECONDS) {
    throw new Error(
      `Project duration must be less than or equal to ${MAX_DURATION_SECONDS} seconds.`,
    );
  }
  // The objects field must be an array and must not exceed the maximum object count
  if (!Array.isArray(project.objects) || project.objects.length > MAX_OBJECTS) {
    throw new Error(`Project objects must be an array of at most ${MAX_OBJECTS} items.`);
  }

  // Create a shared set to track all IDs across the project (to catch duplicates)
  const ids = new Set();
  // Validate and normalize all artwork assets; pass ids to register their IDs
  const assets = normalizeAssets(project.assets, ids);
  const camera =
    project.camera === undefined
      ? undefined
      : normalizeCamera(
          project.camera,
          PROJECT_WIDTH,
          PROJECT_HEIGHT,
          durationSeconds,
        );
  // Build a quick-lookup map from asset ID to asset object
  const assetsById = new Map(assets.map((asset) => [asset.id, asset]));
  // Validate and normalize all stage objects, passing the ids and assets lookup
  const objects = project.objects.map((object, index) =>
    normalizeObject(object, index, ids, assetsById),
  );
  // Build a quick-lookup map from object ID to object (used for attachment validation below)
  const objectsById = new Map(objects.map((object) => [object.id, object]));
  // Check that every attachment references a real parent object and a real anchor on that parent
  for (const object of objects) {
    // If this object has no attachment, skip it
    if (!object.attachment) continue;
    // Try to find the parent object by its ID
    const parent = objectsById.get(object.attachment.parentId);
    // The parent must exist in the project
    if (!parent) {
      throw new Error(
        `Object "${object.id}" attachment references unknown parent "${object.attachment.parentId}".`,
      );
    }
    // The anchor on the parent must also exist
    if (!parent.anchors?.some((anchor) => anchor.id === object.attachment.anchorId)) {
      throw new Error(
        `Object "${object.id}" attachment references unknown anchor "${object.attachment.anchorId}" on "${parent.id}".`,
      );
    }
  }
  // Check for circular attachment chains (object A attached to B attached to A is not allowed)
  for (const object of objects) {
    // Start by visiting the current object's own ID
    const visited = new Set([object.id]);
    // Start climbing the attachment chain from this object's parent
    let parentId = object.attachment?.parentId;
    // Keep going up the chain while there is a parent
    while (parentId) {
      // If we see an ID we've already been to, there's a cycle
      if (visited.has(parentId)) {
        throw new Error('Project attachments must not contain cycles.');
      }
      // Mark this parent as visited
      visited.add(parentId);
      // Move to the next parent in the chain
      parentId = objectsById.get(parentId)?.attachment?.parentId;
    }
  }
  // Return the fully validated and clean project object
  return {
    // The file format version number
    version: PROJECT_VERSION,
    // The project name, trimmed of whitespace; falls back to 'Untitled project' if empty
    name: project.name?.trim() || 'Untitled project',
    // The stage width in pixels
    width: PROJECT_WIDTH,
    // The stage height in pixels
    height: PROJECT_HEIGHT,
    // The animation duration in seconds
    durationSeconds,
    // The list of validated stage objects
    objects,
    // The list of validated artwork assets
    assets,
    ...(camera === undefined ? {} : { camera }),
  };
}

// Validate that a value is a string matching the ID pattern; throw an error if not
function requireId(value, label) {
  // If the value is not a string or doesn't match the ID pattern, throw an error
  if (typeof value !== 'string' || !ID_PATTERN.test(value)) {
    throw new Error(`${label} must be a valid ID.`);
  }
  // Return the valid ID string
  return value;
}
