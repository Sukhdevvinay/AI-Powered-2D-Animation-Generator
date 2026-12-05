// Builds a deterministic park, bicycle, and rider project through the same
// animation tools used by the editor, then saves it for browser-level testing.

// Import Node's file system module to write files to disk.
import fs from 'node:fs';
// Import character factory function.
import { createCharacter } from '../src/character.js';
// Import animation tool executor.
import { executeAnimationTool } from '../src/animationTools.js';
// Import project creation factory function.
import { createProject } from '../src/project.js';

// Check if the command line arguments include the '--reverse' flag to run the animation backward.
const reverse = process.argv.includes('--reverse');

// Helper function to execute an animation tool on a project and return the updated project copy.
function run(project, tool, args) {
  // Execute the requested tool with provided arguments.
  const result = executeAnimationTool(project, tool, args);
  // Throw error if the tool fails.
  if (!result.ok) throw result.error;
  // Return the resulting updated project.
  return result.project;
// End of run helper function.
}

// Initialize a new empty project titled 'Browser rider coordination test' with 10 seconds duration.
let project = createProject([], 'Browser rider coordination test', 10);
// Add a curved park path template object centered at (640, 360).
project = run(project, 'create_template', {
  // Template ID for curved park path.
  templateId: 'park-path-curve',
  // Unique object ID.
  id: 'test_path',
  // Center X coordinate.
  x: 640,
  // Center Y coordinate.
  y: 360,
// End of path create_template call.
});
// Add a bicycle template assembly object at position (640, 500).
project = run(project, 'create_template', {
  // Template ID for bicycle assembly.
  templateId: 'bicycle',
  // Unique object ID.
  id: 'test_bike',
  // X position.
  x: 640,
  // Y position.
  y: 500,
// End of bike create_template call.
});
// Add a character to sit on and ride the bicycle.
project = run(project, 'add_character', {
  // Unique character ID.
  id: 'test_rider',
  // Rider initial X position.
  x: 598,
  // Rider initial Y position.
  y: 458,
  // Character name.
  name: 'Test Rider',
// End of add_character call.
});
// Coordinate the rider's pedaling, wheels turning, and bicycle travel along the path curve.
project = run(project, 'coordinate_rider', {
  // The rider character ID.
  riderId: 'test_rider',
  // The bicycle assembly ID.
  vehicleId: 'test_bike',
  // The path object containing the spline.
  pathObjectId: 'test_path',
  // The specific component inside the path object representing the track surface.
  pathComponentId: 'test_path_surface',
  // Starting timeline frame.
  startFrame: 0,
  // Ending timeline frame (240 frames = 8 seconds at 30 fps).
  endFrame: 240,
  // List of wheels that will spin based on distance traveled.
  wheelComponentIds: ['test_bike_rear_wheel', 'test_bike_front_wheel'],
  // Component ID for bicycle pedal crank that rotates with pedaling.
  pedalComponentId: 'test_bike_pedal_crank',
  // Start at end of path if reverse flag is active, otherwise start at beginning.
  startProgress: reverse ? 1 : 0,
  // Move toward start if reverse flag is active, otherwise move toward end.
  endProgress: reverse ? 0 : 1,
  // Smoothly accelerate and decelerate at path ends.
  easing: 'ease-in-out',
  // Transition smoothly into riding pose over 12 frames.
  blendFrames: 12,
// End of coordinate_rider call.
});

// Save the resulting scene data into a JSON test file.
fs.writeFileSync(
  // Choose output filename depending on whether reverse motion was tested.
  reverse
    // Filename for reverse motion test.
    ? 'browser-rider-coordination-reverse-test.json'
    // Filename for forward motion test.
    : 'browser-rider-coordination-test.json',
  // Format JSON with 2-space indent.
  JSON.stringify(project, null, 2),
  // File encoding.
  'utf8',
// End of writeFileSync call.
);
