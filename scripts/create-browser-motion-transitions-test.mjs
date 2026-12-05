// This script generates a test scene JSON file demonstrating character motion transitions (walking, riding, and stopping).

// Import the Node.js file system module to write files to disk.
import fs from 'node:fs';
// Import the core animation tool executor to run actions on projects.
import { executeAnimationTool } from '../src/animationTools.js';
// Import project creation function to initialize a new animation project.
import { createProject } from '../src/project.js';

// Helper function to run a tool command on a project and return the updated project state.
function run(project, tool, args) {
  // Execute the requested tool with the given arguments.
  const result = executeAnimationTool(project, tool, args);
  // Throw an error if the tool execution fails.
  if (!result.ok) throw result.error;
  // Return the resulting updated project object.
  return result.project;
// End of run helper function.
}

// Create a new blank project titled 'Browser motion transitions test' with a 10-second duration.
let project = createProject([], 'Browser motion transitions test', 10);
// Add a curved park path template to serve as the track for walking and riding.
project = run(project, 'create_template', {
  // Use the 'park-path-curve' template with custom ID and position centered on canvas.
  templateId: 'park-path-curve', id: 'transition_path', x: 640, y: 360,
// End of create_template tool call.
});
// Add a bicycle template assembly onto the path.
project = run(project, 'create_template', {
  // Use the 'bicycle' template with custom ID and position.
  templateId: 'bicycle', id: 'transition_bike', x: 640, y: 500,
// End of bicycle creation tool call.
});
// Add a character to ride the bicycle.
project = run(project, 'add_character', {
  // Set character ID, starting position, and display name.
  id: 'transition_rider', x: 598, y: 458, name: 'Transition Rider',
// End of add_character tool call.
});
// Coordinate the rider, bicycle wheels, and pedals along the curved path for 240 frames.
project = run(project, 'coordinate_rider', {
  // Specify rider and vehicle IDs.
  riderId: 'transition_rider', vehicleId: 'transition_bike',
  // Specify path object and component IDs.
  pathObjectId: 'transition_path', pathComponentId: 'transition_path_surface',
  // Timeline frame range for riding motion (from frame 0 to frame 240).
  startFrame: 0, endFrame: 240,
  // Wheel component IDs for rotational synchronization.
  wheelComponentIds: ['transition_bike_rear_wheel', 'transition_bike_front_wheel'],
  // Pedal crank component ID for pedaling rotation.
  pedalComponentId: 'transition_bike_pedal_crank',
  // Smooth acceleration and deceleration easing with 12-frame blend into riding pose.
  easing: 'ease-in-out', blendFrames: 12,
// End of coordinate_rider tool call.
});
// Add a second character who will walk along the path.
project = run(project, 'add_character', {
  // Set walker ID, initial position, and name.
  id: 'transition_walker', x: 140, y: 260, name: 'Transition Walker',
// End of add_character tool call.
});
// Animate the walker character walking along the path surface.
project = run(project, 'walk_path', {
  // Specify walker ID and path target.
  characterId: 'transition_walker', pathObjectId: 'transition_path',
  // Path component ID and timeline duration (frames 0 to 150).
  pathComponentId: 'transition_path_surface', startFrame: 0, endFrame: 150,
  // Easing and stride distance per step in pixels.
  easing: 'ease-in-out', strideLength: 80,
// End of walk_path tool call.
});
// Transition the walker to come to a smooth stop starting at frame 75 over 24 frames.
project = run(project, 'transition_motion', {
  // Specify character ID and target motion state ('stop').
  characterId: 'transition_walker', targetState: 'stop',
  // Start stopping at frame 75 over 24 frames duration with ease-in-out curve.
  startFrame: 75, durationFrames: 24, easing: 'ease-in-out',
// End of walker transition_motion tool call.
});
// Transition the bicycle rider to come to a stop starting at frame 150 over 30 frames.
project = run(project, 'transition_motion', {
  // Specify rider ID and target motion state ('stop').
  characterId: 'transition_rider', targetState: 'stop',
  // Start stopping at frame 150 over 30 frames duration.
  startFrame: 150, durationFrames: 30, easing: 'ease-in-out',
// End of rider transition_motion tool call.
});

// Write the completed project data out to a formatted JSON test file.
fs.writeFileSync(
  // Output file path.
  'browser-motion-transitions-test.json',
  // Pretty-print JSON with 2-space indentation.
  JSON.stringify(project, null, 2),
  // UTF-8 file encoding.
  'utf8',
// End of writeFileSync call.
);
