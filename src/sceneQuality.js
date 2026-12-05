import { evaluateProjectAtFrame } from './sceneEvaluation.js';

const MIN_CHARACTER_CLEARANCE_PX = 32;

function transformMatrix(x, y, rotation, scaleX, scaleY) {
  const radians = (rotation * Math.PI) / 180;
  return {
    a: Math.cos(radians) * scaleX,
    b: Math.sin(radians) * scaleX,
    c: -Math.sin(radians) * scaleY,
    d: Math.cos(radians) * scaleY,
    e: x,
    f: y,
  };
}

function compose(parent, local) {
  const localMatrix = transformMatrix(
    local.x,
    local.y,
    local.rotation ?? 0,
    local.scaleX ?? 1,
    local.scaleY ?? 1,
  );
  return {
    a: parent.a * localMatrix.a + parent.c * localMatrix.b,
    b: parent.b * localMatrix.a + parent.d * localMatrix.b,
    c: parent.a * localMatrix.c + parent.c * localMatrix.d,
    d: parent.b * localMatrix.c + parent.d * localMatrix.d,
    e: parent.a * localMatrix.e + parent.c * localMatrix.f + parent.e,
    f: parent.b * localMatrix.e + parent.d * localMatrix.f + parent.f,
  };
}

function boundsForEllipse(matrix, width, height, offsetX = 0, offsetY = 0) {
  const centerX = matrix.a * offsetX + matrix.c * offsetY + matrix.e;
  const centerY = matrix.b * offsetX + matrix.d * offsetY + matrix.f;
  const radiusX = width / 2;
  const radiusY = height / 2;
  const extentX = Math.hypot(matrix.a * radiusX, matrix.c * radiusY);
  const extentY = Math.hypot(matrix.b * radiusX, matrix.d * radiusY);
  return {
    left: centerX - extentX,
    right: centerX + extentX,
    top: centerY - extentY,
    bottom: centerY + extentY,
  };
}

function boundsForShape(matrix, width, height, offsetX = 0, offsetY = 0) {
  const halfWidth = width / 2;
  const halfHeight = height / 2;
  const corners = [
    [offsetX - halfWidth, offsetY - halfHeight],
    [offsetX + halfWidth, offsetY - halfHeight],
    [offsetX + halfWidth, offsetY + halfHeight],
    [offsetX - halfWidth, offsetY + halfHeight],
  ].map(([x, y]) => ({
    x: matrix.a * x + matrix.c * y + matrix.e,
    y: matrix.b * x + matrix.d * y + matrix.f,
  }));
  return {
    left: Math.min(...corners.map((point) => point.x)),
    right: Math.max(...corners.map((point) => point.x)),
    top: Math.min(...corners.map((point) => point.y)),
    bottom: Math.max(...corners.map((point) => point.y)),
  };
}

function boundsForObject(object) {
  if (object.type === 'rectangle') {
    return boundsForShape(
      transformMatrix(
        object.x,
        object.y,
        object.rotation ?? 0,
        object.scaleX ?? 1,
        object.scaleY ?? 1,
      ),
      object.width,
      object.height,
      object.width / 2,
      object.height / 2,
    );
  }
  if (object.type === 'image') {
    return boundsForShape(
      transformMatrix(
        object.x,
        object.y,
        object.rotation ?? 0,
        object.scaleX ?? 1,
        object.scaleY ?? 1,
      ),
      object.width,
      object.height,
      (0.5 - (object.originX ?? 0)) * object.width,
      (0.5 - (object.originY ?? 0)) * object.height,
    );
  }
  if (object.type === 'circle') {
    return boundsForEllipse(
      transformMatrix(
        object.x,
        object.y,
        object.rotation ?? 0,
        object.scaleX ?? 1,
        object.scaleY ?? 1,
      ),
      object.radius * 2,
      object.radius * 2,
    );
  }
  if (object.type === 'text') {
    return boundsForShape(
      transformMatrix(
        object.x,
        object.y,
        object.rotation ?? 0,
        object.scaleX ?? 1,
        object.scaleY ?? 1,
      ),
      object.width,
      object.fontSize,
      object.width / 2,
      object.fontSize / 2,
    );
  }
  const descendants =
    object.type === 'character'
      ? getCharacterPartBounds(object)
      : getAssemblyComponentBounds(object);
  if (!descendants.length) return null;
  return {
    left: Math.min(...descendants.map((item) => item.bounds.left)),
    right: Math.max(...descendants.map((item) => item.bounds.right)),
    top: Math.min(...descendants.map((item) => item.bounds.top)),
    bottom: Math.max(...descendants.map((item) => item.bounds.bottom)),
  };
}

function formatBoundsNumber(value) {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)));
}

function getCharacterPartBounds(character) {
  const transforms = new Map();
  const bounds = [];
  function visit(part) {
    const parentTransform = part.parentId
      ? transforms.get(part.parentId)
      : transformMatrix(
          character.x,
          character.y,
          character.rotation ?? 0,
          character.scaleX ?? 1,
          character.scaleY ?? 1,
        );
    const transform = compose(parentTransform, part);
    transforms.set(part.id, transform);
    const shapeBounds =
      part.shape === 'ellipse' ? boundsForEllipse : boundsForShape;
    bounds.push({
      id: part.id,
      parentId: part.parentId,
      role: part.role,
      bounds: shapeBounds(
        transform,
        part.width,
        part.height,
        part.shapeOffsetX ?? 0,
        part.shapeOffsetY ?? 0,
      ),
    });
    for (const child of character.parts.filter((item) => item.parentId === part.id)) {
      visit(child);
    }
  }
  for (const root of character.parts.filter((part) => part.parentId === null)) {
    visit(root);
  }
  return bounds;
}

export function getAssemblyComponentBounds(assembly) {
  const transforms = new Map();
  const bounds = [];
  function visit(component) {
    const parentTransform = component.parentId
      ? transforms.get(component.parentId)
      : transformMatrix(
          assembly.x,
          assembly.y,
          assembly.rotation ?? 0,
          assembly.scaleX ?? 1,
          assembly.scaleY ?? 1,
        );
    const transform = compose(parentTransform, component);
    transforms.set(component.id, transform);
    if (component.type !== 'group') {
      const xCoordinates =
        component.type === 'path'
        ? component.points.filter((_, index) => index % 2 === 0)
        : [];
      const yCoordinates =
        component.type === 'path'
        ? component.points.filter((_, index) => index % 2 === 1)
        : [];
      const width =
        component.type === 'circle'
        ? component.radius * 2
        : component.type === 'path'
          ? Math.max(...xCoordinates) - Math.min(...xCoordinates) +
            (component.strokeEnabled === false ? 0 : component.strokeWidth)
          : component.width;
      const height =
        component.type === 'circle'
        ? component.radius * 2
        : component.type === 'text'
          ? component.fontSize * 1.3
          : component.type === 'path'
            ? Math.max(...yCoordinates) - Math.min(...yCoordinates) +
              (component.strokeEnabled === false ? 0 : component.strokeWidth)
            : component.height;
      const shapeBounds =
        component.type === 'circle' ? boundsForEllipse : boundsForShape;
      const pathCenterX = component.type === 'path'
        ? (Math.max(...xCoordinates) + Math.min(...xCoordinates)) / 2
        : 0;
      const pathCenterY = component.type === 'path'
        ? (Math.max(...yCoordinates) + Math.min(...yCoordinates)) / 2
        : 0;
      bounds.push({
        id: component.id,
        parentId: component.parentId,
        bounds: shapeBounds(
        transform,
        width,
        height,
        pathCenterX,
        pathCenterY,
        ),
      });
    }
    for (const child of assembly.components.filter(
      (item) => item.parentId === component.id,
    )) {
      visit(child);
    }
  }
  for (const root of assembly.components.filter(
    (component) => component.parentId === null,
  )) {
    visit(root);
  }
  return bounds;
}

function boxesOverlap(first, second, tolerance = 1) {
  return (
    first.left <= second.right + tolerance &&
    first.right >= second.left - tolerance &&
    first.top <= second.bottom + tolerance &&
    first.bottom >= second.top - tolerance
  );
}

function intersectionRatio(first, second) {
  const width = Math.max(
    0,
    Math.min(first.right, second.right) - Math.max(first.left, second.left),
  );
  const height = Math.max(
    0,
    Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top),
  );
  const intersection = width * height;
  const smallerArea = Math.min(
    (first.right - first.left) * (first.bottom - first.top),
    (second.right - second.left) * (second.bottom - second.top),
  );
  return smallerArea > 0 ? intersection / smallerArea : 0;
}

function isContained(first, second) {
  return (
    (first.left <= second.left &&
      first.top <= second.top &&
      first.right >= second.right &&
      first.bottom >= second.bottom) ||
    (second.left <= first.left &&
      second.top <= first.top &&
      second.right >= first.right &&
      second.bottom >= first.bottom)
  );
}

function getOpenPathSegments(assembly) {
  if (assembly.type !== 'assembly') return [];
  const transforms = new Map();
  const paths = [];

  function visit(component) {
    const parentTransform = component.parentId
      ? transforms.get(component.parentId)
      : transformMatrix(
          assembly.x,
          assembly.y,
          assembly.rotation ?? 0,
          assembly.scaleX ?? 1,
          assembly.scaleY ?? 1,
        );
    if (!parentTransform) return;
    const transform = compose(parentTransform, component);
    transforms.set(component.id, transform);

    if (
      component.type === 'path' &&
      component.strokeEnabled !== false &&
      !component.closed &&
      Array.isArray(component.points) &&
      component.points.length >= 4
    ) {
      const points = [];
      for (let index = 0; index < component.points.length; index += 2) {
        const x = component.points[index];
        const y = component.points[index + 1];
        points.push({
          x: transform.a * x + transform.c * y + transform.e,
          y: transform.b * x + transform.d * y + transform.f,
        });
      }
      const scale = Math.max(
        Math.hypot(transform.a, transform.b),
        Math.hypot(transform.c, transform.d),
      );
      paths.push({
        strokeWidth: (component.strokeWidth ?? 0) * scale,
        points,
      });
    }

    for (const child of assembly.components.filter(
      (item) => item.parentId === component.id,
    )) {
      visit(child);
    }
  }

  for (const root of assembly.components.filter(
    (component) => component.parentId === null,
  )) {
    visit(root);
  }

  const widestStroke = Math.max(0, ...paths.map((path) => path.strokeWidth));
  return paths
    .filter((path) => path.strokeWidth >= widestStroke - 0.01)
    .flatMap((path) =>
      path.points.slice(1).map((point, index) => ({
        start: path.points[index],
        end: point,
        halfStroke: path.strokeWidth / 2,
      })),
    );
}

function segmentIntersectsBounds(start, end, bounds) {
  const deltaX = end.x - start.x;
  const deltaY = end.y - start.y;
  const p = [-deltaX, deltaX, -deltaY, deltaY];
  const q = [
    start.x - bounds.left,
    bounds.right - start.x,
    start.y - bounds.top,
    bounds.bottom - start.y,
  ];
  let minimum = 0;
  let maximum = 1;
  for (let index = 0; index < p.length; index += 1) {
    if (p[index] === 0) {
      if (q[index] < 0) return false;
      continue;
    }
    const ratio = q[index] / p[index];
    if (p[index] < 0) minimum = Math.max(minimum, ratio);
    else maximum = Math.min(maximum, ratio);
    if (minimum > maximum) return false;
  }
  return true;
}

function hasPathClearanceConflict(pathSegments, bounds, clearance = 12) {
  return pathSegments.some((segment) => {
    const margin = segment.halfStroke + clearance;
    return segmentIntersectsBounds(segment.start, segment.end, {
      left: bounds.left - margin,
      right: bounds.right + margin,
      top: bounds.top - margin,
      bottom: bounds.bottom + margin,
    });
  });
}

export function analyzeCharacterTimeline(project, frame = 0) {
  const evaluatedObjects = evaluateProjectAtFrame(project, frame);
  const characters = evaluatedObjects
    .filter((object) => object.type === 'character')
    .map((character) => {
      const rootKeyframeProperties = Object.entries(character.keyframes ?? {})
        .filter(([, keyframes]) => Array.isArray(keyframes) && keyframes.length > 0)
        .map(([property]) => property);
      const animatedParts = (character.parts ?? [])
        .map((part) => {
          const properties = Object.entries(part.keyframes ?? {})
            .filter(([, keyframes]) => Array.isArray(keyframes) && keyframes.length > 0)
            .map(([property]) => property);
          return properties.length
            ? { id: part.id, properties }
            : null;
        })
        .filter(Boolean);
      const rootKeyframeCount = rootKeyframeProperties.reduce(
        (count, property) =>
          count + ((character.keyframes?.[property]?.length ?? 0)),
        0,
      );
      const partKeyframeCount = animatedParts.reduce(
        (count, part) =>
          count +
          part.properties.reduce(
            (propertyCount, property) =>
              propertyCount +
              (((character.parts ?? []).find((candidate) => candidate.id === part.id)
                ?.keyframes?.[property]?.length ?? 0)),
            0,
          ),
        0,
      );
      return {
        id: character.id,
        name: character.name ?? character.id,
        rootKeyframeCount,
        partKeyframeCount,
        rootKeyframeProperties,
        animatedPartIds: animatedParts.map((part) => part.id),
        rootAnimated:
          rootKeyframeProperties.includes('x') ||
          rootKeyframeProperties.includes('y') ||
          rootKeyframeProperties.includes('rotation'),
        partAnimated: animatedParts.length > 0,
        timelineAnimated:
          rootKeyframeCount > 0 || partKeyframeCount > 0,
      };
    });
  return {
    characterCount: characters.length,
    animatedCharacterCount: characters.filter(
      (character) => character.timelineAnimated,
    ).length,
    characters,
  };
}

// Analyzes evaluated scene geometry at one or more timeline samples and reports
// actionable layout, connectivity, overlap, and declared layer-order warnings.
export function analyzeSceneQuality(
  project,
  frame = 0,
  {
    overlapThreshold = 0.65,
    includeOverlapCandidates = true,
    attachmentDistanceMultiplier = 4,
    characterConnectionTolerance = 1,
    assemblyConnectionTolerance = 5,
    layerConstraints = [],
  } = {},
) {
  const warnings = [];
  let rigJointCount = 0;
  const evaluatedObjects = evaluateProjectAtFrame(project, frame);
  const objectBounds = new Map();
  const evaluatedById = new Map(evaluatedObjects.map((object) => [object.id, object]));
  const intentionalOverlaps = [];
  for (const object of evaluatedObjects) {
    const bounds = boundsForObject(object);
    if (bounds) objectBounds.set(object.id, bounds);
    if (bounds) {
      const overflow = {
        left: Math.max(0, -bounds.left),
        top: Math.max(0, -bounds.top),
        right: Math.max(0, bounds.right - project.width),
        bottom: Math.max(0, bounds.bottom - project.height),
      };
      const outsideEdges = Object.keys(overflow).filter(
        (edge) => overflow[edge] > 0,
      );
      if (outsideEdges.length) {
        const boundsSummary = `left=${formatBoundsNumber(bounds.left)}, top=${formatBoundsNumber(bounds.top)}, right=${formatBoundsNumber(bounds.right)}, bottom=${formatBoundsNumber(bounds.bottom)}`;
        const overflowSummary = outsideEdges
          .map(
            (edge) =>
              `${edge} by ${formatBoundsNumber(overflow[edge])}px`,
          )
          .join(', ');
        warnings.push({
          code: 'object_outside_stage',
          objectId: object.id,
          objectName: object.name ?? object.id,
          bounds,
          stage: { width: project.width, height: project.height },
          overflow,
          message: `"${object.name ?? object.id}" extends beyond the ${outsideEdges.join(', ')} edge of the stage (bounds ${boundsSummary}; overflow ${overflowSummary}; stage ${project.width}x${project.height}).`,
        });
      }
    }
    if (object.type !== 'character') continue;
    const parts = getCharacterPartBounds(object);
    const partsById = new Map(parts.map((part) => [part.id, part]));
    for (const part of parts) {
      if (!part.parentId || part.role === 'detail') continue;
      rigJointCount += 1;
      const parent = partsById.get(part.parentId);
      if (
        parent &&
        !boxesOverlap(
          part.bounds,
          parent.bounds,
          characterConnectionTolerance,
        )
      ) {
        warnings.push({
          code: 'disconnected_character_part',
          objectId: object.id,
          partId: part.id,
          parentId: part.parentId,
          message: `Character part "${part.id}" does not touch parent part "${part.parentId}".`,
        });
      }
    }
  }
  for (const object of evaluatedObjects) {
    if (object.type !== 'assembly') continue;
    const descendants = getAssemblyComponentBounds(object);
    const descendantsById = new Map(
      descendants.map((item) => [item.id, item]),
    );
    for (const item of descendants) {
      if (!item.parentId) continue;
      const parent = descendantsById.get(item.parentId);
      if (
        parent &&
        !boxesOverlap(
          item.bounds,
          parent.bounds,
          assemblyConnectionTolerance,
        )
      ) {
        warnings.push({
          code: 'disconnected_assembly_component',
          objectId: object.id,
          componentId: item.id,
          parentId: item.parentId,
          message: `Component "${item.id}" does not touch parent component "${item.parentId}".`,
        });
      }
    }
  }

  const layerOrder = new Map(evaluatedObjects.map((object, index) => [object.id, index]));
  for (const constraint of layerConstraints) {
    const behindObjectId = constraint?.behindObjectId;
    const inFrontOfObjectId = constraint?.inFrontOfObjectId;
    const behindIndex = layerOrder.get(behindObjectId);
    const inFrontIndex = layerOrder.get(inFrontOfObjectId);
    if (
      typeof behindObjectId !== 'string' ||
      typeof inFrontOfObjectId !== 'string' ||
      behindObjectId === inFrontOfObjectId ||
      behindIndex === undefined ||
      inFrontIndex === undefined
    ) {
      warnings.push({
        code: 'invalid_layer_order_constraint',
        objectId: behindObjectId ?? '',
        relatedObjectId: inFrontOfObjectId ?? '',
        message: `Layer-order constraint must reference two distinct objects in this scene: "${behindObjectId}" behind "${inFrontOfObjectId}".`,
      });
      continue;
    }
    if (behindIndex >= inFrontIndex) {
      warnings.push({
        code: 'layer_order_constraint_violated',
        objectId: behindObjectId,
        relatedObjectId: inFrontOfObjectId,
        behindIndex,
        inFrontIndex,
        message: `Explicit layer-order constraint violated: "${behindObjectId}" must be behind "${inFrontOfObjectId}".`,
      });
    }
  }
  const pathObjects = evaluatedObjects.filter(
    (object) =>
      object.type === 'assembly' &&
      object.components.some(
        (component) => component.type === 'path' && !component.closed,
      ),
  );
  const pathObjectIds = new Set(pathObjects.map((object) => object.id));
  const characterObjects = evaluatedObjects.filter(
    (object) => object.type === 'character',
  );
  const compositionWarningKeys = new Set();
  const addCompositionWarning = (warning) => {
    const key = `${warning.code}:${warning.objectId}:${warning.relatedObjectId}`;
    if (compositionWarningKeys.has(key)) return;
    compositionWarningKeys.add(key);
    warnings.push(warning);
  };

  for (
    let firstIndex = 0;
    firstIndex < characterObjects.length;
    firstIndex += 1
  ) {
    const first = characterObjects[firstIndex];
    const firstBounds = objectBounds.get(first.id);
    if (!firstBounds) continue;
    for (
      let secondIndex = firstIndex + 1;
      secondIndex < characterObjects.length;
      secondIndex += 1
    ) {
      const second = characterObjects[secondIndex];
      const secondBounds = objectBounds.get(second.id);
      if (!secondBounds) continue;
      const horizontalGap = Math.max(
        0,
        Math.max(firstBounds.left, secondBounds.left) -
          Math.min(firstBounds.right, secondBounds.right),
      );
      const verticalGap = Math.max(
        0,
        Math.max(firstBounds.top, secondBounds.top) -
          Math.min(firstBounds.bottom, secondBounds.bottom),
      );
      const gap = Math.hypot(horizontalGap, verticalGap);
      if (gap < MIN_CHARACTER_CLEARANCE_PX) {
        const measuredClearancePx = Math.floor(gap * 100) / 100;
        addCompositionWarning({
          code: 'character_spacing',
          severity: 'high',
          objectId: first.id,
          relatedObjectId: second.id,
          objectName: first.name ?? first.id,
          relatedObjectName: second.name ?? second.id,
          measuredClearancePx,
          requiredClearancePx: MIN_CHARACTER_CLEARANCE_PX,
          firstBounds: { ...firstBounds },
          secondBounds: { ...secondBounds },
          frame,
          message: `"${first.name ?? first.id}" and "${second.name ?? second.id}" need at least ${MIN_CHARACTER_CLEARANCE_PX}px of clear space between their silhouettes; measured ${measuredClearancePx}px.`,
        });
      }
    }
  }

  for (const object of evaluatedObjects) {
    const bounds = objectBounds.get(object.id);
    if (
      !bounds ||
      object.type === 'character' ||
      pathObjectIds.has(object.id)
    ) {
      continue;
    }
    const obstructingPath = pathObjects.find(
      (pathObject) =>
        layerOrder.get(pathObject.id) < layerOrder.get(object.id) &&
        hasPathClearanceConflict(
          getOpenPathSegments(pathObject),
          bounds,
        ),
    );
    if (obstructingPath) {
      addCompositionWarning({
        code: 'path_clearance',
        severity: 'medium',
        objectId: object.id,
        relatedObjectId: obstructingPath.id,
        message: `"${object.name ?? object.id}" intrudes into the walking path; move it to the path edge or farther away.`,
      });
    }
  }

  for (let firstIndex = 0; firstIndex < evaluatedObjects.length; firstIndex += 1) {
    const first = evaluatedObjects[firstIndex];
    const firstBounds = objectBounds.get(first.id);
    if (!firstBounds) continue;
    for (let secondIndex = firstIndex + 1; secondIndex < evaluatedObjects.length; secondIndex += 1) {
      const second = evaluatedObjects[secondIndex];
      const secondBounds = objectBounds.get(second.id);
      if (!secondBounds) continue;
      if (
        includeOverlapCandidates &&
        first.attachment?.parentId !== second.id &&
        second.attachment?.parentId !== first.id &&
        boxesOverlap(firstBounds, secondBounds) &&
        !isContained(firstBounds, secondBounds) &&
        intersectionRatio(firstBounds, secondBounds) >= overlapThreshold
      ) {
        const pathPair =
          pathObjectIds.has(first.id) || pathObjectIds.has(second.id);
        if (pathPair) {
          intentionalOverlaps.push({
            objectId: first.id,
            relatedObjectId: second.id,
            message: `"${first.name ?? first.id}" and "${second.name ?? second.id}" overlap at a path crossing.`,
          });
        } else {
          warnings.push({
            code: 'object_overlap_candidate',
            severity: 'medium',
            objectId: first.id,
            relatedObjectId: second.id,
            message: `"${first.name ?? first.id}" and "${second.name ?? second.id}" overlap substantially; verify that this is intentional.`,
          });
        }
      }
    }

    if (first.attachment) {
      const parentBounds = objectBounds.get(first.attachment.parentId);
      const parent = evaluatedById.get(first.attachment.parentId);
      if (parentBounds) {
        const scale = Math.max(
          parentBounds.right - parentBounds.left,
          parentBounds.bottom - parentBounds.top,
          1,
        );
        const anchor = parent?.anchors?.find(
          (candidate) => candidate.id === first.attachment.anchorId,
        );
        if (anchor) {
          const radians = ((parent.rotation ?? 0) * Math.PI) / 180;
          const anchorX =
            (anchor.x * (parent.scaleX ?? 1)) * Math.cos(radians) -
            (anchor.y * (parent.scaleY ?? 1)) * Math.sin(radians) +
            parent.x;
          const anchorY =
            (anchor.x * (parent.scaleX ?? 1)) * Math.sin(radians) +
            (anchor.y * (parent.scaleY ?? 1)) * Math.cos(radians) +
            parent.y;
          const delta = Math.hypot(first.x - anchorX, first.y - anchorY);
          if (delta > scale * attachmentDistanceMultiplier) {
            warnings.push({
              code: 'attachment_offset_outlier',
              objectId: first.id,
              relatedObjectId: first.attachment.parentId,
              message: `Attached object "${first.id}" is unusually far from anchor "${first.attachment.anchorId}"; check its relative placement.`,
            });
          }
        }
      }
    }
  }
  return {
    valid: warnings.length === 0,
    frame,
    objectCount: project.objects.length,
    rigJointCount,
    warningCount: warnings.length,
    warnings,
    intentionalOverlapCount: intentionalOverlaps.length,
    intentionalOverlaps,
    characterAnimation: analyzeCharacterTimeline(project, frame),
    composition: {
      depthRoleCounts: evaluatedObjects.reduce((counts, object) => {
        if (object.depthRole) {
          counts[object.depthRole] = (counts[object.depthRole] ?? 0) + 1;
        }
        return counts;
      }, {}),
      objectDensityPer100kPixels:
        (project.objects.length / (project.width * project.height)) * 100_000,
    },
  };
}

function collectAnimationFrames(project, intermediateSteps) {
  const endFrame = Math.round(project.durationSeconds * 30);
  const frames = new Set([0, endFrame]);
  for (const object of project.objects) {
    const targets = [
      object,
      ...(object.parts ?? []),
      ...(object.components ?? []),
    ];
    for (const target of targets) {
      for (const keyframes of Object.values(target.keyframes ?? {})) {
        for (const keyframe of keyframes) {
          frames.add(keyframe.frame);
        }
      }
    }
  }
  const keyframes = [...frames].sort((first, second) => first - second);
  for (let index = 0; index < keyframes.length - 1; index += 1) {
    const start = keyframes[index];
    const end = keyframes[index + 1];
    for (let step = 1; step <= intermediateSteps; step += 1) {
      frames.add(Math.round(start + ((end - start) * step) / (intermediateSteps + 1)));
    }
  }
  return [...frames].sort((first, second) => first - second);
}

export function analyzeSceneTimelineQuality(
  project,
  {
    intermediateSteps = 2,
    maxFrames = 600,
    maxTranslationChangePerFrame = 60,
    maxRotationChangePerFrame = 90,
    ...options
  } = {},
) {
  maxFrames = Math.max(2, maxFrames);
  const frames = collectAnimationFrames(project, intermediateSteps);
  const sampledFrames =
    frames.length > maxFrames
      ? frames
          .filter(
            (_, index) =>
              index % Math.ceil(frames.length / maxFrames) === 0,
          )
          .slice(0, maxFrames)
      : frames;
  const endFrame = Math.round(project.durationSeconds * 30);
  if (!sampledFrames.includes(0)) sampledFrames.unshift(0);
  if (!sampledFrames.includes(endFrame)) {
    if (sampledFrames.length >= maxFrames) sampledFrames.pop();
    sampledFrames.push(endFrame);
  }
  const warningMap = new Map();
  const intentionalOverlapMap = new Map();
  for (const frame of sampledFrames) {
    const analysis = analyzeSceneQuality(project, frame, options);
    for (const warning of analysis.warnings) {
      const key = `${warning.code}:${warning.objectId}:${warning.relatedObjectId ?? warning.partId ?? ''}`;
      const existing = warningMap.get(key);
      if (existing) {
        existing.frames.push(frame);
        if (
          warning.code === 'character_spacing' &&
          warning.measuredClearancePx < existing.measuredClearancePx
        ) {
          existing.measuredClearancePx = warning.measuredClearancePx;
          existing.firstBounds = warning.firstBounds;
          existing.secondBounds = warning.secondBounds;
          existing.frame = warning.frame;
          existing.message = warning.message;
        }
      } else {
        warningMap.set(key, { ...warning, frames: [frame] });
      }
    }
    for (const overlap of analysis.intentionalOverlaps) {
      const key = `${overlap.objectId}:${overlap.relatedObjectId}`;
      if (!intentionalOverlapMap.has(key)) {
        intentionalOverlapMap.set(key, overlap);
      }
    }
  }
  for (const object of project.objects) {
    const targets = [
      { id: object.id, keyframes: object.keyframes },
      ...(object.parts ?? []),
      ...(object.components ?? []),
    ];
    for (const target of targets) {
      for (const [property, keys] of Object.entries(target.keyframes ?? {})) {
        for (let index = 1; index < keys.length; index += 1) {
          const previous = keys[index - 1];
          const current = keys[index];
          const deltaPerFrame = Math.abs(current.value - previous.value) /
            Math.max(1, current.frame - previous.frame);
          const threshold =
            property === 'x' || property === 'y'
              ? maxTranslationChangePerFrame
              : property === 'rotation'
                ? maxRotationChangePerFrame
                : Infinity;
          if (deltaPerFrame > threshold) {
            const key = `abrupt_transform:${target.id}:${property}`;
            const existing = warningMap.get(key);
            if (existing) existing.frames.push(current.frame);
            else {
              warningMap.set(key, {
                code: 'abrupt_transform_change',
                objectId: object.id,
                targetId: target.id,
                property,
                frames: [current.frame],
                message: `"${target.id}" changes ${property} by ${deltaPerFrame.toFixed(1)} units per frame near frame ${current.frame}.`,
              });
            }
          }
        }
      }
    }
  }
  const warnings = [...warningMap.values()];
  return {
    valid: warnings.length === 0,
    framesAnalyzed: sampledFrames,
    warningCount: warnings.length,
    warnings,
    characterAnimation: {
      characterCount: new Set(
        project.objects
          .filter((object) => object.type === 'character')
          .map((object) => object.id),
      ).size,
      animatedCharacterCount: new Set(
        project.objects
          .filter((object) => {
            if (object.type !== 'character') return false;
            const rootHasKeys = Object.values(object.keyframes ?? {})
              .some((keyframes) => Array.isArray(keyframes) && keyframes.length > 0);
            const partHasKeys = (object.parts ?? []).some((part) =>
              Object.values(part.keyframes ?? {})
                .some((keyframes) => Array.isArray(keyframes) && keyframes.length > 0),
            );
            return rootHasKeys || partHasKeys;
          })
          .map((object) => object.id),
      ).size,
      characters: project.objects
        .filter((object) => object.type === 'character')
        .map((object) => {
          const rootKeyframeProperties = Object.entries(object.keyframes ?? {})
            .filter(([, keyframes]) => Array.isArray(keyframes) && keyframes.length > 0)
            .map(([property]) => property);
          const animatedParts = (object.parts ?? [])
            .map((part) => {
              const properties = Object.entries(part.keyframes ?? {})
                .filter(([, keyframes]) => Array.isArray(keyframes) && keyframes.length > 0)
                .map(([property]) => property);
              return properties.length
                ? { id: part.id, properties }
                : null;
            })
            .filter(Boolean);
          return {
            id: object.id,
            name: object.name ?? object.id,
            rootKeyframeProperties,
            animatedPartIds: animatedParts.map((part) => part.id),
            timelineAnimated:
              rootKeyframeProperties.length > 0 || animatedParts.length > 0,
          };
        }),
    },
    intentionalOverlapCount: intentionalOverlapMap.size,
    intentionalOverlaps: [...intentionalOverlapMap.values()],
  };
}
