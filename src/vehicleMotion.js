// Coordinates rider, wheel, and crank keyframes from shared travel samples so
// vehicle motion and the character's riding pose stay in sync.

// Import helper functions to calculate property values at specific frames and to add/update animation keyframes.
import { evaluateProperty, addOrUpdateKeyframe } from './animation.js';
// Import function that generates character keyframes specifically for a riding motion (legs pedaling, torso angle).
import { createRidingMotionKeyframes } from './characterActions.js';
// Import function that creates rotational keyframes for vehicle wheels based on movement distance.
import { createWheelMotionKeyframes } from './pathMotion.js';

// Constant conversion factor to convert radians (from math) into degrees (used by rotation properties).
const DEG_PER_RADIAN = 180 / Math.PI;

// Helper function that checks if a numeric value is valid (finite number, not NaN or Infinity).
function requireFinite(value, label) {
  // If the value is not a valid finite number, throw an error with the given label.
  if (!Number.isFinite(value)) throw new Error(`${label} must be finite.`);
  // Return the validated finite number.
  return value;
// End of requireFinite function.
}

// Main function that calculates synchronized keyframes for a vehicle's wheels, pedals, and its rider.
export function createRiderCoordinationPlan({
  // The character object representing the rider who sits on the vehicle.
  rider,
  // The vehicle object (must be a multi-part assembly like a bicycle).
  vehicle,
  // An array of motion samples containing positions and distances over time.
  motionSamples,
  // The IDs of the components inside the vehicle assembly that act as wheels.
  wheelComponentIds,
  // The ID of the pedal or crank component inside the vehicle assembly.
  pedalComponentId,
  // How fast the pedals turn relative to the wheels (defaults to 1:1 gear ratio).
  pedalRatio = 1,
  // Number of frames over which to smoothly blend into and out of the riding pose.
  blendFrames = 6,
// End of function parameter list.
}) {
  // Validate that the rider exists and is indeed a character type.
  if (!rider || rider.type !== 'character') {
    // If not a valid character, throw a descriptive error.
    throw new Error('Rider coordination requires a character target.');
  // End of rider check.
  }
  // Validate that the vehicle exists and is an assembly object made of parts.
  if (!vehicle || vehicle.type !== 'assembly') {
    // If not a valid assembly, throw an error.
    throw new Error('Rider coordination requires an assembly vehicle target.');
  // End of vehicle check.
  }
  // Validate that we have at least 2 motion samples so motion between two points can be computed.
  if (!Array.isArray(motionSamples) || motionSamples.length < 2) {
    // If fewer than two samples exist, throw an error.
    throw new Error('Rider coordination requires at least two motion samples.');
  // End of motion samples check.
  }
  // Ensure the pedal gear ratio is a finite number.
  requireFinite(pedalRatio, 'Pedal ratio');
  // Ensure the pedal ratio is positive so pedals don't turn backward or freeze.
  if (pedalRatio <= 0) throw new Error('Pedal ratio must be greater than zero.');
  // Calculate the rotation keyframes for the vehicle's wheels along the motion path.
  const wheelKeyframes = createWheelMotionKeyframes({
    // Pass the vehicle assembly object containing wheel components.
    assembly: vehicle,
    // Pass the IDs of the wheels to animate.
    wheelComponentIds,
    // Pass the path samples detailing how far the vehicle moved.
    motionSamples,
  // End of wheel keyframes calculation.
  });
  // Search the vehicle assembly's components to find the specific pedal component by ID.
  const pedal = vehicle.components.find((component) => component.id === pedalComponentId);
  // Throw an error if the specified pedal component ID does not exist in the assembly.
  if (!pedal) throw new Error(`Assembly has no pedal component "${pedalComponentId}".`);
  // Ensure the pedal is a shape that supports 2D rotation (rectangle or circle).
  if (!['rectangle', 'circle'].includes(pedal.type)) {
    // Throw an error if the pedal type cannot be rotated.
    throw new Error(`Pedal component "${pedalComponentId}" must be a transformable shape.`);
  // End of pedal shape check.
  }
  // Extract the radius of the wheel from the first calculated wheel keyframe.
  const wheelRadius = wheelKeyframes[0].radius;
  // Evaluate what rotation angle the pedal starts with at the first motion frame.
  const initialPedalRotation = evaluateProperty(
    // Base rotation value of the pedal if no keyframe exists.
    pedal.rotation ?? 0,
    // Existing rotation keyframes on the pedal component, if any.
    pedal.keyframes?.rotation,
    // Frame number where the motion begins.
    motionSamples[0].frame,
  // End of evaluateProperty call.
  );
  // Calculate the rotation angle of the pedal for each sampled moment along the path.
  const pedalRotationSamples = motionSamples.map((sample) =>
    // Add the starting rotation angle to the angle rotated due to distance traveled.
    initialPedalRotation
      // Distance traveled divided by wheel radius gives radians; convert to degrees and scale by pedal ratio.
      + (sample.distanceFromStart / wheelRadius) * DEG_PER_RADIAN * pedalRatio,
  // End of map.
  );
  // Generate character pose keyframes (legs, feet, arms) so the rider pedals along with the vehicle.
  const riderKeyframes = createRidingMotionKeyframes(rider, motionSamples, {
    // Pass the calculated rotation angles of the pedal.
    pedalRotationSamples,
    // Pass the blending duration in frames.
    blendFrames,
  // End of createRidingMotionKeyframes options.
  });
  // Return the coordinated plan containing wheel keyframes, pedal part, pedal rotations, and rider keyframes.
  return { wheelKeyframes, pedal, pedalRotationSamples, riderKeyframes };
// End of createRiderCoordinationPlan function.
}

// Helper function to attach an array of rotation keyframes onto an assembly component.
export function applyComponentKeyframes(component, keyframes) {
  // Use reduce to sequentially insert or update each rotation keyframe onto the component.
  return keyframes.reduce(
    // Reducer callback: adds the current keyframe to the component copy.
    (current, keyframe) => addOrUpdateKeyframe(
      // The current state of the component.
      current,
      // The property we are animating (rotation).
      'rotation',
      // The timeline frame number for this keyframe.
      keyframe.frame,
      // The rotation angle in degrees at this frame.
      keyframe.value,
      // The interpolation type between frames ('linear' produces constant smooth turning).
      'linear',
    // End of addOrUpdateKeyframe call.
    ),
    // Initial value for reduce is the starting component.
    component,
  // End of reduce.
  );
// End of applyComponentKeyframes function.
}
