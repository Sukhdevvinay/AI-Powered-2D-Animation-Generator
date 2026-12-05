// Provides immutable keyframe editing plus easing and interpolation for
// evaluating object and component properties at any timeline frame.

// List of supported object properties that can have keyframe animations attached.
export const ANIMATABLE_PROPERTIES = [
  // Horizontal position on stage (X coordinate in pixels).
  'x',
  // Vertical position on stage (Y coordinate in pixels).
  'y',
  // Rotation angle in degrees (clockwise).
  'rotation',
  // Horizontal scaling factor (1 = 100% normal width, -1 = flipped horizontally).
  'scaleX',
  // Vertical scaling factor (1 = 100% normal height).
  'scaleY',
  // Opacity / transparency level (1 = completely visible, 0 = completely invisible).
  'opacity',
// End of animatable properties list.
];

// List of supported easing transition algorithms between keyframes.
export const EASING_TYPES = ['linear', 'ease-in', 'ease-out', 'ease-in-out'];

// Function to calculate the eased progress value (between 0.0 and 1.0) based on an easing curve.
export function applyEasing(progress, easing = 'linear') {
  // Clamp progress between 0 and 1 to prevent overshoot or negative calculations.
  const normalizedProgress = Math.max(0, Math.min(progress, 1));
  // Ease-in: starts slow and accelerates quadratically (t^2).
  if (easing === 'ease-in') return normalizedProgress ** 2;
  // Ease-out: starts fast and decelerates smoothly near the end (1 - (1-t)^2).
  if (easing === 'ease-out') {
    // Return quadratic ease-out calculation.
    return 1 - (1 - normalizedProgress) ** 2;
  // End of ease-out check.
  }
  // Ease-in-out: smooth S-curve starting slow, speeding up in the middle, and slowing down at the end (cubic Hermite curve 3t^2 - 2t^3).
  if (easing === 'ease-in-out') {
    // Return smoothstep cubic curve calculation.
    return 3 * normalizedProgress ** 2 - 2 * normalizedProgress ** 3;
  // End of ease-in-out check.
  }
  // Default to linear easing (progress increases at constant steady rate).
  return normalizedProgress;
// End of applyEasing function.
}

// Function to insert a new keyframe or update an existing keyframe for a given property without mutating the original object.
export function addOrUpdateKeyframe(
  // The object or component to animate.
  object,
  // The property name being animated (e.g. 'x', 'y', 'rotation').
  property,
  // The timeline frame number where this keyframe applies.
  frame,
  // The numeric target value at this frame.
  value,
  // Optional easing style to use when transitioning away from this keyframe.
  easing,
// End of parameters.
) {
  // Check if the property being animated is in our allowed ANIMATABLE_PROPERTIES list.
  if (!ANIMATABLE_PROPERTIES.includes(property)) {
    // Throw an error if someone passes an invalid or unsupported property name.
    throw new Error(`Unsupported animated property "${property}".`);
  // End of property check.
  }
  // Validate that the frame number is a non-negative integer (e.g. 0, 1, 2...).
  if (!Number.isInteger(frame) || frame < 0) {
    // Throw an error if frame is negative or not an integer.
    throw new Error('Keyframe frame must be a non-negative integer.');
  // End of frame check.
  }
  // Validate that the property value is a real finite number (reject NaN and Infinity).
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    // Throw an error if value is not a valid number.
    throw new Error('Keyframe value must be a finite number.');
  // End of value check.
  }
  // If an easing parameter was passed, verify it matches one of our allowed EASING_TYPES.
  if (easing !== undefined && !EASING_TYPES.includes(easing)) {
    // Throw an error for unrecognized easing curves.
    throw new Error(`Unsupported easing type "${easing}".`);
  // End of easing check.
  }

  // Retrieve existing keyframes for this property, or default to an empty array.
  const propertyKeyframes = object.keyframes?.[property] ?? [];
  // Check if a keyframe already exists on this exact same frame number.
  const existingIndex = propertyKeyframes.findIndex(
    // Match by frame index.
    (keyframe) => keyframe.frame === frame,
  // End of findIndex.
  );
  // Create a shallow copy of the keyframes array for immutable update.
  const nextKeyframes = [...propertyKeyframes];
  // Construct the updated or new keyframe object.
  const keyframe = {
    // Preserve existing keyframe data if updating.
    ...(nextKeyframes[existingIndex] ?? {}),
    // Assign frame number.
    frame,
    // Assign new target value.
    value,
    // Assign easing if provided.
    ...(easing === undefined ? {} : { easing }),
  // End of keyframe object.
  };

  // If a keyframe was already at this frame number, replace it in place.
  if (existingIndex >= 0) {
    // Replace existing keyframe.
    nextKeyframes[existingIndex] = keyframe;
  // Otherwise, add the new keyframe and sort all keyframes chronologically by frame number.
  } else {
    // Add new keyframe to array.
    nextKeyframes.push(keyframe);
    // Sort array in ascending order of frame number.
    nextKeyframes.sort((first, second) => first.frame - second.frame);
  // End of keyframe insertion.
  }

  // Return a new copy of the object with the updated keyframes structure.
  return {
    // Copy all original object properties.
    ...object,
    // Update keyframes container.
    keyframes: {
      // Copy existing keyframes for other properties.
      ...object.keyframes,
      // Replace the keyframes array for this specific property.
      [property]: nextKeyframes,
    // End of keyframes.
    },
  // End of return object.
  };
// End of addOrUpdateKeyframe function.
}

// Function to delete a keyframe at a specific frame number for a given property.
export function removeKeyframe(object, property, frame) {
  // Look up existing keyframes for this property.
  const propertyKeyframes = object.keyframes?.[property];
  // If no keyframes exist for this property, return original object unchanged.
  if (!propertyKeyframes) return object;

  // Filter out the keyframe that matches the target frame number.
  const nextKeyframes = propertyKeyframes.filter(
    // Keep all keyframes except the one at target frame.
    (keyframe) => keyframe.frame !== frame,
  // End of filter.
  );
  // If the filtered array has the same length, nothing was removed; return object unchanged.
  if (nextKeyframes.length === propertyKeyframes.length) return object;

  // Make a shallow copy of the keyframes map.
  const keyframes = { ...object.keyframes };
  // If any keyframes remain for this property, store the filtered list.
  if (nextKeyframes.length) keyframes[property] = nextKeyframes;
  // Otherwise, if the list is now empty, delete the property key entirely to keep object clean.
  else delete keyframes[property];

  // Return a new copy of the object with updated keyframes.
  return {
    // Copy original object properties.
    ...object,
    // Assign updated keyframes map.
    keyframes,
  // End of return object.
  };
// End of removeKeyframe function.
}

// Function to update only the easing curve on a specific existing keyframe.
export function updateKeyframeEasing(object, property, frame, easing) {
  // Verify that the requested easing type is valid.
  if (!EASING_TYPES.includes(easing)) {
    // Throw an error if easing is unsupported.
    throw new Error(`Unsupported easing type "${easing}".`);
  // End of easing check.
  }

  // Get keyframes for this property.
  const propertyKeyframes = object.keyframes?.[property];
  // If no keyframes exist for this property, return original object unchanged.
  if (!propertyKeyframes) return object;

  // Return a copy of object with the updated easing on the target keyframe.
  return {
    // Copy original object.
    ...object,
    // Update keyframes container.
    keyframes: {
      // Copy keyframes of other properties.
      ...object.keyframes,
      // Map through property keyframes and update easing on matching frame.
      [property]: propertyKeyframes.map((keyframe) =>
        // If frame matches, return copy with new easing; otherwise keep existing keyframe.
        keyframe.frame === frame ? { ...keyframe, easing } : keyframe,
      // End of map.
      ),
    // End of keyframes.
    },
  // End of return object.
  };
// End of updateKeyframeEasing function.
}

// Function to move an existing keyframe from one frame position to another.
export function moveKeyframe(object, property, fromFrame, toFrame) {
  // Validate that the property is animatable.
  if (!ANIMATABLE_PROPERTIES.includes(property)) {
    // Throw an error if property is invalid.
    throw new Error(`Unsupported animated property "${property}".`);
  // End of property check.
  }
  // Validate that source frame is a non-negative integer.
  if (!Number.isInteger(fromFrame) || fromFrame < 0) {
    // Throw error if source frame is invalid.
    throw new Error('Source frame must be a non-negative integer.');
  // End of fromFrame check.
  }
  // Validate that destination frame is a non-negative integer.
  if (!Number.isInteger(toFrame) || toFrame < 0) {
    // Throw error if destination frame is invalid.
    throw new Error('Destination frame must be a non-negative integer.');
  // End of toFrame check.
  }

  // Get current keyframes for the property, or empty array.
  const propertyKeyframes = object.keyframes?.[property] ?? [];
  // Find the keyframe located at the source frame.
  const source = propertyKeyframes.find(
    // Match source frame.
    (keyframe) => keyframe.frame === fromFrame,
  // End of find.
  );

  // If no keyframe was found at source, or if source and destination frames are identical, do nothing.
  if (!source || fromFrame === toFrame) return object;
  // If destination frame already contains another keyframe, abort to prevent overwriting.
  if (propertyKeyframes.some((keyframe) => keyframe.frame === toFrame)) {
    // Return object unchanged when destination is occupied.
    return object;
  // End of destination check.
  }

  // Map over keyframes to update the frame number of the target keyframe, then re-sort chronologically.
  const nextKeyframes = propertyKeyframes
    // Map to update frame number.
    .map((keyframe) =>
      // If keyframe matches source frame, change its frame to destination frame.
      keyframe.frame === fromFrame
        ? { ...keyframe, frame: toFrame }
        : keyframe,
    // End of map.
    )
    // Sort array by frame ascending.
    .sort((first, second) => first.frame - second.frame);

  // Return a new copy of object with the updated keyframe order.
  return {
    // Copy original object.
    ...object,
    // Update keyframes container.
    keyframes: {
      // Copy existing keyframes.
      ...object.keyframes,
      // Replace with updated keyframes list.
      [property]: nextKeyframes,
    // End of keyframes.
    },
  // End of return object.
  };
// End of moveKeyframe function.
}

// Function to compute a property's value at a given frame, using its base static value if no keyframes apply.
export function evaluateProperty(baseValue, keyframes = [], frame = 0) {
  // If no keyframes exist for this property, return the static base value directly.
  if (keyframes.length === 0) return baseValue;

  // Interpolate the value across the keyframes at the target frame.
  const value = interpolateValue(keyframes, frame);
  // Return interpolated value, or fallback to base value if interpolation returned undefined.
  return value === undefined ? baseValue : value;
// End of evaluateProperty function.
}

// Function to interpolate between keyframes at a specific frame number.
export function interpolateValue(keyframes, frame) {
  // If keyframes array is null, undefined, or empty, return undefined.
  if (!keyframes?.length) return undefined;

  // Create a copy of keyframes sorted by frame number in ascending order.
  const sorted = [...keyframes].sort(
    // Sort by frame ascending.
    (first, second) => first.frame - second.frame,
  // End of sort.
  );

  // If the target frame is before or at the first keyframe, clamp to first keyframe's value.
  if (frame <= sorted[0].frame) {
    // Return first keyframe value.
    return sorted[0].value;
  // End of before-first-frame check.
  }

  // Get the last keyframe in the sequence.
  const last = sorted[sorted.length - 1];
  // If the target frame is at or after the last keyframe, clamp to last keyframe's value.
  if (frame >= last.frame) {
    // Return last keyframe value.
    return last.value;
  // End of after-last-frame check.
  }

  // Iterate through adjacent pairs of keyframes to find which interval contains the target frame.
  for (let index = 0; index < sorted.length - 1; index += 1) {
    // The starting keyframe of the interval.
    const first = sorted[index];
    // The ending keyframe of the interval.
    const second = sorted[index + 1];

    // If the target frame is outside this interval, skip to next pair.
    if (frame < first.frame || frame > second.frame) continue;
    // If the target frame coincides exactly with second keyframe, return its value directly.
    if (frame === second.frame) return second.value;

    // Calculate the distance in frames between first and second keyframe.
    const frameSpan = second.frame - first.frame;
    // Edge case guard: if span is zero or negative, return second value.
    if (frameSpan <= 0) return second.value;

    // Calculate normalized progress (0.0 at first frame, 1.0 at second frame).
    const progress = (frame - first.frame) / frameSpan;
    // Apply easing curve defined on first keyframe to calculate eased progress.
    const easedProgress = applyEasing(progress, first.easing);
    // Linearly interpolate between first.value and second.value using the eased progress.
    return first.value + (second.value - first.value) * easedProgress;
  // End of loop over intervals.
  }

  // Fallback return if no interval matched.
  return undefined;
// End of interpolateValue function.
}

// Function to evaluate all animatable properties on an object at a specific timeline frame.
export function evaluateObjectAtFrame(object, frame) {
  // If object has no keyframes defined at all, return it as-is.
  if (!object.keyframes) return object;

  // Make a shallow copy of the object to hold evaluated property values.
  const evaluatedObject = { ...object };
  // Loop over every property that can be animated.
  for (const property of ANIMATABLE_PROPERTIES) {
    // Look up keyframes for this property.
    const keyframes = object.keyframes[property];
    // If keyframes exist and are not empty, evaluate value at current frame.
    if (keyframes?.length) {
      // Evaluate property using current object value as fallback base value.
      evaluatedObject[property] = evaluateProperty(
        // Fallback default: object property value, or 1 for scale/opacity if undefined.
        object[property] ?? 1,
        // The keyframes array.
        keyframes,
        // The target frame number.
        frame,
      // End of evaluateProperty call.
      );
    // End of keyframes length check.
    }
  // End of properties loop.
  }

  // Return the newly evaluated object.
  return evaluatedObject;
// End of evaluateObjectAtFrame function.
}
