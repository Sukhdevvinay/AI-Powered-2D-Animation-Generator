// Creates the editor's editable character rig, including its styled body parts,
// joint hierarchy, and default positions for use in scenes and motion plans.

// Default skin tone hex color (warm peach).
const SKIN = '#efc5a4';
// Default shirt fabric color (vibrant soft blue).
const SHIRT = '#5b8def';
// Default pants fabric color (dark slate navy).
const PANTS = '#40516f';
// Default shoe color (dark charcoal).
const SHOE = '#252b38';
// Dark ink color for eyes, pupils, and fine facial outlines.
const INK = '#252b38';
// Hair base color (rich brunette brown).
const HAIR = '#563a2d';
// Hair highlight tint (lighter warm brown).
const HAIR_LIGHT = '#79523d';
// Darker skin tone used for neck shadows, nose, and ear shading.
const SKIN_SHADE = '#dfaa89';
// Soft coral pink color for rosy cheek blush.
const BLUSH = '#e99a92';
// Light highlight color for shirt details and pocket.
const SHIRT_LIGHT = '#91b5ff';
// Off-white trim color for shirt collar and buttons.
const SHIRT_TRIM = '#f4f6fb';
// Darker blue for shirt shadows and seams.
const SHIRT_SHADE = '#4f78d0';
// Darker slate shade for pants seams and creases.
const PANTS_SHADE = '#53627d';
// Light grayish-blue for shoe laces.
const LACE = '#b7c0d0';
// Outline color used when drawing character body parts on the canvas.
export const CHARACTER_OUTLINE = '#59453f';
// Deep dark rubber color for the soles of shoes.
const SOLE = '#171d28';

// Factory function to create a complete, fully rigged 2D character object with hierarchical body parts.
export function createCharacter(id, x, y, name) {
  // Helper function to create a primary articulable body part definition (e.g. torso, head, arm, leg).
  const part = (
    // Unique sub-part name key (e.g. 'head', 'left-upper-arm').
    key,
    // Parent body part key that this part attaches to (or null for root torso).
    parentKey,
    // Geometric shape type: 'roundedRect', 'ellipse', or an editable line stroke.
    shape,
    // Horizontal pivot offset from parent joint.
    partX,
    // Vertical pivot offset from parent joint.
    partY,
    // Width of the shape in pixels.
    width,
    // Height of the shape in pixels.
    height,
    // Fill color hex string.
    fill,
    // Default starting rotation in degrees (defaults to 0).
    rotation = 0,
    // Optional additional geometry/style fields for editable facial strokes.
    style = {},
  // Function body returning part definition object.
  ) => ({
    // Prefixed unique identifier for the part.
    id: `${id}_${key}`,
    // Identifier of parent joint in hierarchy.
    parentId: parentKey ? `${id}_${parentKey}` : null,
    // 2D shape rendering kind.
    shape,
    // Local X coordinate.
    x: partX,
    // Local Y coordinate.
    y: partY,
    // Offset along X for rotation pivot centering.
    shapeOffsetX: 0,
    // Offset along Y for rotation pivot centering.
    shapeOffsetY: 0,
    // Bounding width.
    width,
    // Bounding height.
    height,
    // Initial rotation.
    rotation,
    // Shape fill color.
    fill,
    // Corner radius for rounded rectangles (rounds ends into pills).
    cornerRadius: shape === 'roundedRect' ? Math.min(width, height) / 2 : 0,
    ...style,
  // End of part definition.
  });
  // Helper function to create cosmetic visual details (buttons, pupils, laces) marked with role: 'detail'.
  const detail = (
    // Unique detail name key.
    key,
    // Parent body part this detail is attached to.
    parentKey,
    // Geometric shape.
    shape,
    // Offset X.
    partX,
    // Offset Y.
    partY,
    // Width.
    width,
    // Height.
    height,
    // Fill color.
    fill,
    // Rotation angle.
    rotation = 0,
    // Optional additional geometry/style fields.
    style = {},
  // Return spread part with 'detail' role marker.
  ) => ({
    // Inherit standard part properties.
    ...part(
      key,
      parentKey,
      shape,
      partX,
      partY,
      width,
      height,
      fill,
      rotation,
      style,
    ),
    // Mark as non-structural cosmetic detail.
    role: 'detail',
  // End of detail definition.
  });

  // Construct the main character object containing all body parts in render layer order.
  const character = {
    // Unique ID of the character in the scene.
    id,
    // Object type discriminator.
    type: 'character',
    // Friendly display name.
    name,
    // World X position on stage.
    x,
    // World Y position on stage.
    y,
    // World rotation angle.
    rotation: 0,
    // Horizontal scale (1 = normal scale).
    scaleX: 1,
    // Vertical scale (1 = normal scale).
    scaleY: 1,
    // Full opacity.
    opacity: 1,
    // Array of all parts and attached details making up the body rig.
    parts: [
      // Central torso / body root.
      part('torso', null, 'roundedRect', 0, 0, 68, 90, SHIRT),
      // Neck connecting torso to head.
      detail('neck', 'torso', 'roundedRect', 0, -41, 22, 26, SKIN_SHADE),
      // Hair volume drawn behind the head.
      detail('hair-back', 'torso', 'ellipse', 0, -69, 70, 50, HAIR),
      // Left ear positioned on side of head.
      detail('left-ear', 'torso', 'ellipse', -31, -49, 16, 22, SKIN_SHADE),
      // Right ear positioned on side of head.
      detail('right-ear', 'torso', 'ellipse', 31, -49, 16, 22, SKIN_SHADE),
      // Head base ellipse.
      part('head', 'torso', 'ellipse', 0, -46, 66, 74, SKIN),
      // Hair cap over top of forehead.
      detail('hair-cap', 'head', 'ellipse', 0, -53, 58, 30, HAIR_LIGHT),
      // Left eyebrow angled over left eye.
      detail('left-eyebrow', 'head', 'roundedRect', -14, -42, 13, 4, HAIR, -4),
      // Right eyebrow angled over right eye.
      detail('right-eyebrow', 'head', 'roundedRect', 14, -42, 13, 4, HAIR, 4),
      // Left eyeball white background.
      part('left-eye', 'head', 'ellipse', -14, -31, 11, 14, '#ffffff'),
      // Left eye pupil dark dot.
      detail('left-pupil', 'left-eye', 'ellipse', 0, 1, 4, 7, INK),
      // Left eye shine highlight.
      detail('left-eye-glint', 'left-pupil', 'ellipse', -0.5, -1.5, 2, 2.5, '#ffffff'),
      // Right eyeball white background.
      part('right-eye', 'head', 'ellipse', 14, -31, 11, 14, '#ffffff'),
      // Right eye pupil dark dot.
      detail('right-pupil', 'right-eye', 'ellipse', 0, 1, 4, 7, INK),
      // Right eye shine highlight.
      detail('right-eye-glint', 'right-pupil', 'ellipse', -0.5, -1.5, 2, 2.5, '#ffffff'),
      // Nose shadow dot.
      detail('nose', 'head', 'ellipse', 0, -18, 8, 9, SKIN_SHADE),
      // Left cheek blush.
      detail('left-cheek', 'head', 'ellipse', -21, -13, 10, 6, BLUSH),
      // Right cheek blush.
      detail('right-cheek', 'head', 'ellipse', 21, -13, 10, 6, BLUSH),
      // Mouth shape.
      part('mouth', 'head', 'ellipse', 0, -6, 18, 8, '#a7464e'),
      // Upper lip / teeth highlight inside mouth.
      detail('mouth-highlight', 'mouth', 'roundedRect', 0, -1, 10, 2.5, '#fff3e8'),
      detail('mouth-smile', 'head', 'line', 0, -6, 18, 5, INK, 0, {
        points: [-9, 0, -5, 3, 0, 4, 5, 3, 9, 0],
        stroke: INK,
        strokeWidth: 2,
        tension: 0.45,
        opacity: 0,
      }),
      detail('mouth-frown', 'head', 'line', 0, -6, 18, 5, INK, 0, {
        points: [-9, 4, -5, 1, 0, 0, 5, 1, 9, 4],
        stroke: INK,
        strokeWidth: 2,
        tension: 0.45,
        opacity: 0,
      }),
      // Left shoulder / upper arm connected to torso.
      part('left-upper-arm', 'torso', 'ellipse', -34, -30, 28, 56, SHIRT, -8),
      // Left elbow / forearm connected to left upper arm.
      part('left-lower-arm', 'left-upper-arm', 'ellipse', 0, 50, 22, 48, SKIN, -3),
      // Left shirt sleeve hem shadow.
      detail('left-sleeve-edge', 'left-upper-arm', 'roundedRect', 0, 45, 24, 6, SHIRT_SHADE),
      // Left wrist cuff trim.
      detail('left-cuff', 'left-lower-arm', 'roundedRect', 0, 3, 21, 7, SHIRT_TRIM),
      // Left hand palm connected to lower arm.
      part('left-hand', 'left-lower-arm', 'ellipse', 0, 42, 26, 24, SKIN),
      // Left thumb finger.
      detail('left-thumb', 'left-hand', 'ellipse', -10, 0, 10, 13, SKIN, -28),
      // Left index finger.
      detail('left-finger-1', 'left-hand', 'roundedRect', -9, 10, 4, 8, SKIN),
      // Left middle finger.
      detail('left-finger-2', 'left-hand', 'roundedRect', -3, 12, 4, 10, SKIN),
      // Left ring finger.
      detail('left-finger-3', 'left-hand', 'roundedRect', 3, 12, 4, 10, SKIN),
      // Left pinky finger.
      detail('left-finger-4', 'left-hand', 'roundedRect', 9, 10, 4, 8, SKIN),
      // Right shoulder / upper arm connected to torso.
      part('right-upper-arm', 'torso', 'ellipse', 34, -30, 28, 56, SHIRT, 8),
      // Right elbow / forearm connected to right upper arm.
      part('right-lower-arm', 'right-upper-arm', 'ellipse', 0, 50, 22, 48, SKIN, 3),
      // Right shirt sleeve hem shadow.
      detail('right-sleeve-edge', 'right-upper-arm', 'roundedRect', 0, 45, 24, 6, SHIRT_SHADE),
      // Right wrist cuff trim.
      detail('right-cuff', 'right-lower-arm', 'roundedRect', 0, 3, 21, 7, SHIRT_TRIM),
      // Right hand palm connected to lower arm.
      part('right-hand', 'right-lower-arm', 'ellipse', 0, 42, 26, 24, SKIN),
      // Right thumb finger.
      detail('right-thumb', 'right-hand', 'ellipse', 10, 0, 10, 13, SKIN, 28),
      // Right index finger.
      detail('right-finger-1', 'right-hand', 'roundedRect', -9, 10, 4, 8, SKIN),
      // Right middle finger.
      detail('right-finger-2', 'right-hand', 'roundedRect', -3, 12, 4, 10, SKIN),
      // Right ring finger.
      detail('right-finger-3', 'right-hand', 'roundedRect', 3, 12, 4, 10, SKIN),
      // Right pinky finger.
      detail('right-finger-4', 'right-hand', 'roundedRect', 9, 10, 4, 8, SKIN),
      // Left shirt collar flap.
      detail('left-collar', 'torso', 'roundedRect', -8, -39, 18, 8, SHIRT_TRIM, 28),
      // Right shirt collar flap.
      detail('right-collar', 'torso', 'roundedRect', 8, -39, 18, 8, SHIRT_TRIM, -28),
      // Shirt breast pocket detail.
      detail('shirt-pocket', 'torso', 'roundedRect', 20, -4, 13, 17, SHIRT_LIGHT),
      // Vertical seam line on shirt.
      detail('shirt-seam', 'torso', 'roundedRect', -21, -1, 3, 29, SHIRT_SHADE),
      // Top shirt button.
      detail('shirt-button-1', 'torso', 'ellipse', 0, -13, 3, 3, SHIRT_TRIM),
      // Middle shirt button.
      detail('shirt-button-2', 'torso', 'ellipse', 0, 0, 3, 3, SHIRT_TRIM),
      // Bottom shirt button.
      detail('shirt-button-3', 'torso', 'ellipse', 0, 13, 3, 3, SHIRT_TRIM),
      // Left thigh / upper leg connected to torso hip.
      part('left-upper-leg', 'torso', 'ellipse', -16, 40, 28, 54, PANTS),
      // Left shin / lower leg connected to left knee.
      part('left-lower-leg', 'left-upper-leg', 'ellipse', 0, 48, 23, 47, PANTS),
      // Left knee crease seam.
      detail('left-knee-seam', 'left-upper-leg', 'roundedRect', 0, 47, 17, 3, PANTS_SHADE),
      // Left shoe / foot connected to left lower leg.
      part('left-foot', 'left-lower-leg', 'roundedRect', -4, 43, 38, 18, SHOE),
      // Left shoe rubber sole.
      detail('left-shoe-sole', 'left-foot', 'roundedRect', 0, 16, 34, 4, SOLE),
      // Left shoe leather reflection highlight.
      detail('left-shoe-highlight', 'left-foot', 'roundedRect', 4, 4, 14, 3, '#747d8d', -5),
      // Left shoe top lace.
      detail('left-shoe-lace-1', 'left-foot', 'roundedRect', -1, 7, 10, 2, LACE, -8),
      // Left shoe bottom lace.
      detail('left-shoe-lace-2', 'left-foot', 'roundedRect', 1, 11, 10, 2, LACE, 8),
      // Right thigh / upper leg connected to torso hip.
      part('right-upper-leg', 'torso', 'ellipse', 16, 40, 28, 54, PANTS),
      // Right shin / lower leg connected to right knee.
      part('right-lower-leg', 'right-upper-leg', 'ellipse', 0, 48, 23, 47, PANTS),
      // Right knee crease seam.
      detail('right-knee-seam', 'right-upper-leg', 'roundedRect', 0, 47, 17, 3, PANTS_SHADE),
      // Right shoe / foot connected to right lower leg.
      part('right-foot', 'right-lower-leg', 'roundedRect', 4, 43, 38, 18, SHOE),
      // Right shoe rubber sole.
      detail('right-shoe-sole', 'right-foot', 'roundedRect', 0, 16, 34, 4, SOLE),
      // Right shoe leather reflection highlight.
      detail('right-shoe-highlight', 'right-foot', 'roundedRect', 4, 4, 14, 3, '#747d8d', -5),
      // Right shoe top lace.
      detail('right-shoe-lace-1', 'right-foot', 'roundedRect', -1, 7, 10, 2, LACE, -8),
      // Right shoe bottom lace.
      detail('right-shoe-lace-2', 'right-foot', 'roundedRect', 1, 11, 10, 2, LACE, 8),
    // End of parts list.
    ],
  // End of character object.
  };

  // Build a lookup map of parts by their short key name for quick access.
  const partByKey = new Map(
    // Map each part to a key-value pair [shortKey, partObject].
    character.parts.map((item) => [
      // Strip off the character id prefix to obtain just the key name.
      item.id.slice(id.length + 1),
      // The part object reference.
      item,
    // End of mapping pair.
    ]),
  // End of Map constructor.
  );
  // Define joint rotation pivot offsets so arms, legs, and head rotate around natural joints rather than geometric centers.
  const shapeOffsets = {
    // Head rotates around base of skull / neck joint.
    head: [0, -35],
    // Left upper arm rotates around shoulder socket.
    'left-upper-arm': [0, 26],
    // Left lower arm rotates around elbow joint.
    'left-lower-arm': [0, 20],
    // Left hand rotates around wrist joint.
    'left-hand': [0, 11],
    // Right upper arm rotates around shoulder socket.
    'right-upper-arm': [0, 26],
    // Right lower arm rotates around elbow joint.
    'right-lower-arm': [0, 20],
    // Right hand rotates around wrist joint.
    'right-hand': [0, 11],
    // Left upper leg rotates around hip socket.
    'left-upper-leg': [0, 27],
    // Left lower leg rotates around knee joint.
    'left-lower-leg': [0, 23.5],
    // Left foot rotates around ankle joint.
    'left-foot': [0, 9],
    // Right upper leg rotates around hip socket.
    'right-upper-leg': [0, 27],
    // Right lower leg rotates around knee joint.
    'right-lower-leg': [0, 23.5],
    // Right foot rotates around ankle joint.
    'right-foot': [0, 9],
  // End of shapeOffsets dictionary.
  };
  // Iterate through all defined joint offsets and apply them to the corresponding body parts.
  for (const [key, [offsetX, offsetY]] of Object.entries(shapeOffsets)) {
    // Find the part object by its short key name.
    const item = partByKey.get(key);
    // Assign horizontal rotation pivot offset.
    item.shapeOffsetX = offsetX;
    // Assign vertical rotation pivot offset.
    item.shapeOffsetY = offsetY;
  // End of joint offset assignment loop.
  }

  // Return the fully configured character rig object.
  return character;
// End of createCharacter factory function.
}
