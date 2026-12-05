// Samples editable paths in world space and turns eased travel into object,
// character, wheel, and rider keyframes while preserving attachment transforms.

// Import helper functions to apply easing curves, evaluate objects at frames, and evaluate properties.
import {
  // Calculates eased progression along a timeline.
  applyEasing,
  // Evaluates position, rotation, and scale for an object at a specific frame.
  evaluateObjectAtFrame,
  // Evaluates a single animated property's value at a specific frame.
  evaluateProperty,
// End of imports from animation.js.
} from './animation.js';

// Constant conversion factor to turn radians into degrees (180 / PI).
const DEG_PER_RADIAN = 180 / Math.PI;
// Number of discrete sample points used to accurately approximate curved path length and tangents.
const PATH_SAMPLE_COUNT = 256;

// Helper function to clamp a number between minimum and maximum bounds.
function clamp(value, minimum, maximum) {
  // Returns value constrained within [minimum, maximum].
  return Math.min(maximum, Math.max(minimum, value));
// End of clamp function.
}

// Builds a 2D affine transformation matrix (a, b, c, d, e, f) from an object's position, rotation, and scale.
function matrixFromObject(object) {
  // Convert object rotation from degrees to radians.
  const rotation = ((object.rotation ?? 0) * Math.PI) / 180;
  // Get horizontal scale factor, defaulting to 1.
  const scaleX = object.scaleX ?? 1;
  // Get vertical scale factor, defaulting to 1.
  const scaleY = object.scaleY ?? 1;
  // Cosine of rotation angle.
  const cos = Math.cos(rotation);
  // Sine of rotation angle.
  const sin = Math.sin(rotation);
  // Return standard 2D affine matrix components: [ [a, c, e], [b, d, f], [0, 0, 1] ].
  return {
    // Matrix component 'a' (horizontal scale and rotation).
    a: cos * scaleX,
    // Matrix component 'b' (shear and rotation).
    b: sin * scaleX,
    // Matrix component 'c' (shear and rotation).
    c: -sin * scaleY,
    // Matrix component 'd' (vertical scale and rotation).
    d: cos * scaleY,
    // Matrix component 'e' (translation along X axis).
    e: object.x ?? 0,
    // Matrix component 'f' (translation along Y axis).
    f: object.y ?? 0,
  // End of affine matrix.
  };
// End of matrixFromObject function.
}

// Multiplies two 2D affine transformation matrices (parent * local) to combine hierarchical transformations.
function multiplyMatrices(parent, local) {
  // Compute resulting combined matrix components.
  return {
    // Combined 'a' component.
    a: parent.a * local.a + parent.c * local.b,
    // Combined 'b' component.
    b: parent.b * local.a + parent.d * local.b,
    // Combined 'c' component.
    c: parent.a * local.c + parent.c * local.d,
    // Combined 'd' component.
    d: parent.b * local.c + parent.d * local.d,
    // Combined 'e' translation X.
    e: parent.a * local.e + parent.c * local.f + parent.e,
    // Combined 'f' translation Y.
    f: parent.b * local.e + parent.d * local.f + parent.f,
  // End of combined matrix.
  };
// End of multiplyMatrices function.
}

// Transforms a 2D point (x, y) using an affine matrix to obtain world coordinates.
function transformPoint(matrix, point) {
  // Apply matrix multiplication to point: (x', y') = (a*x + c*y + e, b*x + d*y + f).
  return {
    // Transformed X coordinate.
    x: matrix.a * point.x + matrix.c * point.y + matrix.e,
    // Transformed Y coordinate.
    y: matrix.b * point.x + matrix.d * point.y + matrix.f,
  // End of transformed point.
  };
// End of transformPoint function.
}

// Transforms a 2D directional vector (ignoring translation components e and f).
function transformVector(matrix, vector) {
  // Apply linear rotation and scale to vector without position offset.
  return {
    // Transformed vector X.
    x: matrix.a * vector.x + matrix.c * vector.y,
    // Transformed vector Y.
    y: matrix.b * vector.x + matrix.d * vector.y,
  // End of transformed vector.
  };
// End of transformVector function.
}

// Computes a point on a Cardinal spline between control points p1 and p2 using tangents from p0 and p3.
function cardinalPoint(p0, p1, p2, p3, t, tension) {
  // Spline scale factor derived from tension parameter.
  const s = (1 - tension) / 2;
  // Squared interpolation factor (t^2).
  const t2 = t * t;
  // Cubed interpolation factor (t^3).
  const t3 = t2 * t;
  // Tangent slope along X at p1.
  const m1x = s * (p2.x - p0.x);
  // Tangent slope along Y at p1.
  const m1y = s * (p2.y - p0.y);
  // Tangent slope along X at p2.
  const m2x = s * (p3.x - p1.x);
  // Tangent slope along Y at p2.
  const m2y = s * (p3.y - p1.y);
  // Calculate Hermite polynomial basis functions for Cardinal spline interpolation.
  return {
    // Interpolated X coordinate.
    x:
      // Weight for p1 position.
      (2 * t3 - 3 * t2 + 1) * p1.x +
      // Weight for m1 tangent.
      (t3 - 2 * t2 + t) * m1x +
      // Weight for p2 position.
      (-2 * t3 + 3 * t2) * p2.x +
      // Weight for m2 tangent.
      (t3 - t2) * m2x,
    // Interpolated Y coordinate.
    y:
      // Weight for p1 position.
      (2 * t3 - 3 * t2 + 1) * p1.y +
      // Weight for m1 tangent.
      (t3 - 2 * t2 + t) * m1y +
      // Weight for p2 position.
      (-2 * t3 + 3 * t2) * p2.y +
      // Weight for m2 tangent.
      (t3 - t2) * m2y,
  // End of interpolated point.
  };
// End of cardinalPoint function.
}

// Calculates the coordinate point and tangent direction vector at a given progress ratio (0.0 to 1.0) along a path.
function pathPointAndTangent(points, tension, progress, closed) {
  // Convert flat coordinate array [x0, y0, x1, y1...] into point objects [{x, y}...].
  const localPoints = [];
  // Loop through coordinate pairs by steps of 2.
  for (let index = 0; index < points.length; index += 2) {
    // Push point object containing x and y coordinates.
    localPoints.push({ x: points[index], y: points[index + 1] });
  // End of loop.
  }
  // Determine number of segments: closed paths connect back to start, open paths end at last point.
  const segmentCount = closed ? localPoints.length : localPoints.length - 1;
  // Map normalized progress to fractional segment index.
  const scaled = clamp(progress, 0, 1) * segmentCount;
  // Determine integer index of the current active segment.
  const segment = Math.min(segmentCount - 1, Math.floor(scaled));
  // Remainder t is progress within the current segment (0.0 to 1.0).
  const t = scaled - segment;
  // Helper function to safely retrieve points with boundary wrapping for closed paths or clamping for open paths.
  const pointAt = (index) => {
    // Wrap around for closed path loops.
    if (closed) return localPoints[(index + localPoints.length) % localPoints.length];
    // Clamp to valid range for open paths.
    return localPoints[clamp(index, 0, localPoints.length - 1)];
  // End of pointAt helper.
  };
  // Calculate point on spline using 4-point cardinal window (previous, segment start, segment end, next).
  const point = cardinalPoint(
    // Point before segment.
    pointAt(segment - 1),
    // Starting point of segment.
    pointAt(segment),
    // Ending point of segment.
    pointAt(segment + 1),
    // Point after segment.
    pointAt(segment + 2),
    // Progress within segment.
    t,
    // Spline tension curve tightness.
    tension,
  // End of cardinalPoint call.
  );
  // Sample a tiny step ahead on the spline to compute the tangent slope vector.
  const nextProgress = Math.min(1, progress + 1 / (segmentCount * 10000));
  // Scaled position of the lookahead point.
  const nextScaled = nextProgress * segmentCount;
  // Segment index of lookahead point.
  const nextSegment = Math.min(segmentCount - 1, Math.floor(nextScaled));
  // Lookahead point coordinates on the spline.
  const nextPoint = cardinalPoint(
    // Previous point.
    pointAt(nextSegment - 1),
    // Current segment start.
    pointAt(nextSegment),
    // Current segment end.
    pointAt(nextSegment + 1),
    // Following point.
    pointAt(nextSegment + 2),
    // Progress within lookahead segment.
    nextScaled - nextSegment,
    // Tension.
    tension,
  // End of cardinalPoint call.
  );
  // Tangent vector pointing forward in direction of motion.
  let tangent = { x: nextPoint.x - point.x, y: nextPoint.y - point.y };
  // If at the very end of the path (progress >= 1), sample backwards to determine tangent at terminus.
  if (progress >= 1) {
    // Sample tiny step backwards.
    const previousProgress = Math.max(0, progress - 1 / (segmentCount * 10000));
    // Scaled position of lookback point.
    const previousScaled = previousProgress * segmentCount;
    // Segment index of lookback point.
    const previousSegment = Math.min(segmentCount - 1, Math.floor(previousScaled));
    // Lookback point on spline.
    const previousPoint = cardinalPoint(
      // Previous point.
      pointAt(previousSegment - 1),
      // Segment start.
      pointAt(previousSegment),
      // Segment end.
      pointAt(previousSegment + 1),
      // Following point.
      pointAt(previousSegment + 2),
      // Progress within lookback segment.
      previousScaled - previousSegment,
      // Tension.
      tension,
    // End of cardinalPoint call.
    );
    // Backward-sampled tangent vector.
    tangent = { x: point.x - previousPoint.x, y: point.y - previousPoint.y };
  // End of end-of-path tangent check.
  }
  // Return the point coordinates and tangent vector.
  return { point, tangent };
// End of pathPointAndTangent function.
}

// Samples a path into discrete world-space points and measures cumulative travel distance along the curve.
function buildPathSamples(path, matrix) {
  // Array to hold sample points.
  const samples = [];
  // Cumulative distance accumulator in pixels.
  let distance = 0;
  // Step through path sample points from 0 to PATH_SAMPLE_COUNT.
  for (let index = 0; index <= PATH_SAMPLE_COUNT; index += 1) {
    // Progress ratio between 0 and 1.
    const progress = index / PATH_SAMPLE_COUNT;
    // Calculate local spline point and tangent.
    const local = pathPointAndTangent(
      // Flat coordinates array.
      path.points,
      // Path curve tension (defaults to 0.35).
      path.tension ?? 0.35,
      // Normalized progress.
      progress,
      // Closed loop flag (defaults to false).
      path.closed ?? false,
    // End of pathPointAndTangent call.
    );
    // Transform point to world coordinates using the parent assembly matrix.
    const point = transformPoint(matrix, local.point);
    // Transform tangent vector into world orientation.
    const tangent = transformVector(matrix, local.tangent);
    // Measure Euclidean distance from previous sample to accumulate total path length.
    if (index > 0) {
      // Previous sample point.
      const previous = samples[index - 1].point;
      // Add distance between current and previous point to total.
      distance += Math.hypot(point.x - previous.x, point.y - previous.y);
    // End of distance accumulation.
    }
    // Record sample object containing progress, world point, tangent, and cumulative distance.
    samples.push({ progress, point, tangent, distance });
  // End of sampling loop.
  }
  // Return array of path samples.
  return samples;
// End of buildPathSamples function.
}

// Finds the point and tangent corresponding to a specific distance along the sampled path by linear interpolation.
function pointAtDistance(samples, progress) {
  // Target distance in pixels corresponding to the requested progress ratio.
  const target = progress * samples.at(-1).distance;
  // Find the first sample that has reached or exceeded target distance.
  let right = samples.findIndex((sample) => sample.distance >= target);
  // If target exceeds total distance, clamp to final sample index.
  if (right < 0) right = samples.length - 1;
  // If target is at the very beginning, return first sample immediately.
  if (right === 0) return samples[0];
  // Sample immediately preceding target distance.
  const left = samples[right - 1];
  // Sample immediately following target distance.
  const current = samples[right];
  // Distance span between left and current samples.
  const span = current.distance - left.distance;
  // Fractional ratio between left and current samples.
  const ratio = span === 0 ? 0 : (target - left.distance) / span;
  // Linearly interpolate point position and tangent direction between adjacent samples.
  return {
    // Interpolated world point.
    point: {
      // X coordinate interpolated.
      x: left.point.x + (current.point.x - left.point.x) * ratio,
      // Y coordinate interpolated.
      y: left.point.y + (current.point.y - left.point.y) * ratio,
    // End of point.
    },
    // Interpolated tangent vector.
    tangent: {
      // Tangent X interpolated.
      x: left.tangent.x + (current.tangent.x - left.tangent.x) * ratio,
      // Tangent Y interpolated.
      y: left.tangent.y + (current.tangent.y - left.tangent.y) * ratio,
    // End of tangent.
    },
  // End of interpolated sample.
  };
// End of pointAtDistance function.
}

// Calculates the global world transformation matrix for a component within an assembly hierarchy.
function componentWorldMatrix(assembly, components, componentId, frame) {
  // Map components by ID for quick lookup.
  const byId = new Map(components.map((component) => [component.id, component]));
  // Set to detect circular parent-child dependency references in component hierarchy.
  const active = new Set();
  // Recursive resolver function.
  function resolve(id) {
    // If id is currently being resolved, circular cycle detected.
    if (active.has(id)) throw new Error('Path component hierarchy contains a cycle.');
    // Mark component as active.
    active.add(id);
    // Find component by ID.
    const component = byId.get(id);
    // Throw error if component ID does not exist in assembly.
    if (!component) throw new Error(`Assembly has no component "${id}".`);
    // Compute local transformation matrix of component evaluated at given frame.
    const local = matrixFromObject(evaluateObjectAtFrame(component, frame));
    // If component has a parent component, multiply with parent matrix; otherwise multiply with assembly root matrix.
    const matrix = component.parentId
      // Component is child of another component: recursively resolve parent.
      ? multiplyMatrices(resolve(component.parentId), local)
      // Component is attached to root assembly: multiply assembly matrix by component matrix.
      : multiplyMatrices(matrixFromObject(evaluateObjectAtFrame(assembly, frame)), local);
    // Unmark component from active set.
    active.delete(id);
    // Return combined affine matrix.
    return matrix;
  // End of resolve function.
  }
  // Return resolved world matrix for the requested component ID.
  return resolve(componentId);
// End of componentWorldMatrix function.
}

// Main function to generate timeline motion samples for an object moving along a path.
export function createPathMotionSamples({
  // Project data context.
  project,
  // The moving object being animated.
  object,
  // Assembly object that contains the path component.
  pathAssembly,
  // The path component shape containing spline points.
  pathComponent,
  // Starting frame number for the travel motion.
  startFrame,
  // Ending frame number for the travel motion.
  endFrame,
  // Starting position ratio along path (0.0 = start, 1.0 = end).
  startProgress,
  // Ending position ratio along path.
  endProgress,
  // Whether object should automatically turn to face the direction of travel.
  orientToPath,
  // Additional rotation angle adjustment in degrees.
  rotationOffset,
  // How many frames between keyframe samples (step interval).
  stepFrames,
  // Easing curve style for motion along path.
  easing,
// End of parameters.
}) {
  // Calculate world transform matrix for the path component.
  const matrix = componentWorldMatrix(
    // Parent assembly.
    pathAssembly,
    // Components array.
    pathAssembly.components,
    // Path component ID.
    pathComponent.id,
    // Base frame 0.
    0,
  // End of componentWorldMatrix call.
  );
  // Sample the path in world space.
  const samples = buildPathSamples(pathComponent, matrix);
  // Build array of frame numbers to sample based on stepFrames interval.
  const frames = [];
  // Loop from startFrame to endFrame stepping by stepFrames.
  for (let frame = startFrame; frame <= endFrame; frame += stepFrames) frames.push(frame);
  // Ensure the final endFrame is always included even if step interval does not land on it exactly.
  if (frames.at(-1) !== endFrame) frames.push(endFrame);
  // Total distance in pixels along entire path.
  const totalDistance = samples.at(-1).distance;
  // Generate sample object for each target frame.
  return frames.map((frame) => {
    // Linear time ratio from 0.0 at startFrame to 1.0 at endFrame.
    const ratio = (frame - startFrame) / (endFrame - startFrame || 1);
    // Apply easing to time ratio.
    const easedRatio = applyEasing(ratio, easing);
    // Calculate path progress ratio using eased progress.
    const progress = startProgress + (endProgress - startProgress) * easedRatio;
    // Interpolate world point and tangent for this progress ratio.
    const sample = pointAtDistance(samples, progress);
    // If moving in reverse along path, invert tangent vector so object faces direction of travel.
    const tangent = endProgress < startProgress
      // Invert tangent vector when moving backward.
      ? { x: -sample.tangent.x, y: -sample.tangent.y }
      // Normal tangent vector when moving forward.
      : sample.tangent;
    // Calculate rotation angle in degrees from tangent vector if orientToPath is enabled.
    const rotation = orientToPath && Math.hypot(tangent.x, tangent.y) > 1e-8
      // Arc tangent of tangent slope converted to degrees plus offset.
      ? Math.atan2(tangent.y, tangent.x) * DEG_PER_RADIAN + rotationOffset
      // Undefined rotation if orientation is disabled.
      : undefined;
    // Return sample record for this frame.
    return {
      // Timeline frame number.
      frame,
      // Stage X position.
      x: sample.point.x,
      // Stage Y position.
      y: sample.point.y,
      // Rotation angle in degrees (or undefined).
      rotation,
      // Progress along path (0.0 to 1.0).
      progress,
      // Cumulative distance traveled from start of this motion in pixels.
      distanceFromStart: (progress - startProgress) * totalDistance,
      // Total length of the entire path curve in pixels.
      pathLength: totalDistance,
    // End of sample record.
    };
  // End of frames map.
  });
// End of createPathMotionSamples function.
}

// Function to generate keyframe objects (frame, x, y, rotation) for path motion.
export function createPathMotionKeyframes(options) {
  // Generate motion samples and extract only keyframe properties.
  return createPathMotionSamples(options).map(
    // Map each sample to keyframe properties.
    ({ frame, x, y, rotation }) => ({ frame, x, y, rotation }),
  // End of map.
  );
// End of createPathMotionKeyframes function.
}

// Function to generate rotational keyframes for vehicle wheels synchronized to distance traveled.
export function createWheelMotionKeyframes({
  // The vehicle assembly containing wheels.
  assembly,
  // IDs of wheel components in assembly.
  wheelComponentIds,
  // Motion samples containing distanceFromStart per frame.
  motionSamples,
// End of parameters.
}) {
  // Validate that vehicle is an assembly.
  if (!assembly || assembly.type !== 'assembly') {
    // Throw error if target is not an assembly.
    throw new Error('Wheel synchronization requires an assembly target.');
  // End of assembly check.
  }
  // Validate that wheel component IDs array is provided and not empty.
  if (!Array.isArray(wheelComponentIds) || wheelComponentIds.length === 0) {
    // Throw error if no wheel IDs provided.
    throw new Error('Wheel synchronization requires at least one component ID.');
  // End of wheelComponentIds check.
  }
  // Validate that wheel component IDs do not contain duplicates.
  if (new Set(wheelComponentIds).size !== wheelComponentIds.length) {
    // Throw error if duplicate IDs found.
    throw new Error('Wheel component IDs must be unique.');
  // End of duplicate check.
  }
  // Create map of assembly components by ID for quick lookup.
  const componentsById = new Map(
    // Map component to [id, component].
    assembly.components.map((component) => [component.id, component]),
  // End of Map.
  );
  // Generate rotation keyframe data for each wheel component.
  return wheelComponentIds.map((componentId) => {
    // Look up component by ID.
    const component = componentsById.get(componentId);
    // Throw error if component is missing from assembly.
    if (!component) {
      // Error message for missing component.
      throw new Error(`Assembly has no wheel component "${componentId}".`);
    // End of component check.
    }
    // Verify that wheel component is a circle shape.
    if (component.type !== 'circle') {
      // Throw error if component is not a circle.
      throw new Error(`Wheel component "${componentId}" must be a circle.`);
    // End of shape check.
    }
    // Verify that circle radius is a finite positive number.
    if (!Number.isFinite(component.radius) || component.radius <= 0) {
      // Throw error if radius is non-positive or not finite.
      throw new Error(`Wheel component "${componentId}" must have a positive radius.`);
    // End of radius check.
    }
    // Evaluate initial rotation of wheel at starting frame.
    const initialRotation = evaluateProperty(
      // Default rotation angle.
      component.rotation ?? 0,
      // Existing keyframes.
      component.keyframes?.rotation,
      // Start frame.
      motionSamples[0].frame,
    // End of evaluateProperty call.
    );
    // Return wheel animation definition with calculated rotation keyframes.
    return {
      // Wheel component ID.
      componentId,
      // Wheel radius in pixels.
      radius: component.radius,
      // Keyframe rotation values for each motion sample.
      keyframes: motionSamples.map((sample) => ({
        // Frame number.
        frame: sample.frame,
        // Rotation angle = initial + (distance / radius) in degrees.
        value:
          initialRotation +
          (sample.distanceFromStart / component.radius) * DEG_PER_RADIAN,
      // End of keyframe object.
      })),
    // End of wheel animation record.
    };
  // End of wheelComponentIds map.
  });
// End of createWheelMotionKeyframes function.
}
