import { validateSvgSource } from './assetPipeline.js';
import { getAssemblyComponentBounds } from './sceneQuality.js';

const DRAWABLE_ELEMENTS = new Set([
  'circle',
  'ellipse',
  'line',
  'path',
  'polygon',
  'polyline',
  'rect',
]);
const MAX_SVG_ELEMENTS = 1000;

function parseNumberList(value) {
  const numbers = [];
  const pattern = /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi;
  let cursor = 0;
  let match;
  while ((match = pattern.exec(value))) {
    if (!/^[\s,]*$/.test(value.slice(cursor, match.index))) return null;
    numbers.push(Number(match[0]));
    cursor = pattern.lastIndex;
  }
  if (!numbers.length || !/^[\s,]*$/.test(value.slice(cursor))) return null;
  return numbers.every(Number.isFinite) ? numbers : null;
}

function parseLength(value) {
  const match = String(value ?? '').trim().match(
    /^(\d+(?:\.\d*)?|\.\d+)(?:px)?$/i,
  );
  if (!match) return null;
  const result = Number(match[1]);
  return Number.isFinite(result) && result > 0 ? result : null;
}

function presentationValue(element, name, inherited) {
  const attributeValue = element.getAttribute(name);
  if (attributeValue !== null) return attributeValue.trim().toLowerCase();
  const style = element.getAttribute('style') ?? '';
  for (const declaration of style.split(';')) {
    const separator = declaration.indexOf(':');
    if (separator < 0) continue;
    if (declaration.slice(0, separator).trim().toLowerCase() === name) {
      return declaration.slice(separator + 1).trim().toLowerCase();
    }
  }
  return inherited;
}

function effectiveOpacity(element, inherited) {
  const value = presentationValue(element, 'opacity', null);
  if (value === null || value === '') return inherited;
  const opacity = Number(value);
  return Number.isFinite(opacity) && opacity >= 0 && opacity <= 1
    ? inherited * opacity
    : inherited;
}

function getShapeSize(element) {
  const value = (name) => Number(element.getAttribute(name) ?? 0);
  const tagName = element.localName;
  if (tagName === 'rect') {
    return { width: value('width'), height: value('height') };
  }
  if (tagName === 'circle') {
    return { width: value('r') * 2, height: value('r') * 2 };
  }
  if (tagName === 'ellipse') {
    return { width: value('rx') * 2, height: value('ry') * 2 };
  }
  if (tagName === 'line') {
    const width = value('x2') - value('x1');
    const height = value('y2') - value('y1');
    return { width: Math.abs(width), height: Math.abs(height) };
  }
  if (tagName === 'polyline' || tagName === 'polygon') {
    const points = parseNumberList(element.getAttribute('points') ?? '');
    if (!points || points.length < 4 || points.length % 2 !== 0) {
      return { width: 0, height: 0 };
    }
    const xs = points.filter((_, index) => index % 2 === 0);
    const ys = points.filter((_, index) => index % 2 === 1);
    return {
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    };
  }
  if (tagName === 'path') {
    const values = (
      (element.getAttribute('d') ?? '').match(
        /[-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/gi,
      ) ?? []
    ).map(Number);
    if (!values || values.length < 4) return { width: 0, height: 0 };
    const xs = values.filter((_, index) => index % 2 === 0);
    const ys = values.filter((_, index) => index % 2 === 1);
    return {
      width: Math.max(...xs) - Math.min(...xs),
      height: Math.max(...ys) - Math.min(...ys),
    };
  }
  return { width: 0, height: 0 };
}

function hasNoGeometry(element) {
  const tagName = element.localName;
  if (tagName === 'path') return !(element.getAttribute('d') ?? '').trim();
  if (tagName === 'rect') {
    return !(Number(element.getAttribute('width')) > 0) ||
      !(Number(element.getAttribute('height')) > 0);
  }
  if (tagName === 'circle') return !(Number(element.getAttribute('r')) > 0);
  if (tagName === 'ellipse') {
    return !(Number(element.getAttribute('rx')) > 0) ||
      !(Number(element.getAttribute('ry')) > 0);
  }
  if (tagName === 'line') {
    return false;
  }
  if (tagName === 'polyline' || tagName === 'polygon') {
    const points = parseNumberList(element.getAttribute('points') ?? '');
    return !points || points.length < 4 || points.length % 2 !== 0;
  }
  return false;
}

function makeFinding(code, severity, message, elementId = null) {
  return { code, severity, message, ...(elementId ? { elementId } : {}) };
}

function boxArea(bounds) {
  return Math.max(0, bounds.right - bounds.left) *
    Math.max(0, bounds.bottom - bounds.top);
}

function overlapRatio(first, second) {
  const intersection =
    Math.max(0, Math.min(first.right, second.right) - Math.max(first.left, second.left)) *
    Math.max(0, Math.min(first.bottom, second.bottom) - Math.max(first.top, second.top));
  const smallerArea = Math.min(boxArea(first), boxArea(second));
  return smallerArea ? intersection / smallerArea : 0;
}

function inspectAssembly(assembly, width, height, findings) {
  if (!assembly) return;
  const componentBounds = getAssemblyComponentBounds(assembly).filter(
    ({ bounds }) => bounds,
  );
  const scaleX = Math.abs(assembly.scaleX ?? 1);
  const scaleY = Math.abs(assembly.scaleY ?? 1);
  const viewport = {
    left: assembly.x - (width * scaleX) / 2,
    right: assembly.x + (width * scaleX) / 2,
    top: assembly.y - (height * scaleY) / 2,
    bottom: assembly.y + (height * scaleY) / 2,
  };
  const tinyThreshold = Math.min(
    viewport.right - viewport.left,
    viewport.bottom - viewport.top,
  ) * 0.005;

  for (const item of componentBounds) {
    const { bounds } = item;
    const overflow =
      bounds.left < viewport.left - 1 ||
      bounds.right > viewport.right + 1 ||
      bounds.top < viewport.top - 1 ||
      bounds.bottom > viewport.bottom + 1;
    if (overflow) {
      findings.push(
        makeFinding(
          'off_canvas_component',
          'warning',
          'This component extends beyond the SVG viewBox.',
          item.id,
        ),
      );
    }
    if (
      Math.max(bounds.right - bounds.left, bounds.bottom - bounds.top) <
        tinyThreshold
    ) {
      findings.push(
        makeFinding(
          'tiny_component',
          'warning',
          'This component is unusually small relative to the SVG viewBox.',
          item.id,
        ),
      );
    }
  }

  for (let firstIndex = 0; firstIndex < componentBounds.length; firstIndex += 1) {
    const first = componentBounds[firstIndex];
    for (let secondIndex = firstIndex + 1; secondIndex < componentBounds.length; secondIndex += 1) {
      const second = componentBounds[secondIndex];
      if (first.parentId !== second.parentId) continue;
      const firstWidth = first.bounds.right - first.bounds.left;
      const secondWidth = second.bounds.right - second.bounds.left;
      const firstHeight = first.bounds.bottom - first.bounds.top;
      const secondHeight = second.bounds.bottom - second.bounds.top;
      const similarSize =
        Math.min(firstWidth, secondWidth) / Math.max(firstWidth, secondWidth) > 0.8 &&
        Math.min(firstHeight, secondHeight) / Math.max(firstHeight, secondHeight) > 0.8;
      const firstContainsSecond =
        first.bounds.left <= second.bounds.left &&
        first.bounds.right >= second.bounds.right &&
        first.bounds.top <= second.bounds.top &&
        first.bounds.bottom >= second.bounds.bottom;
      const secondContainsFirst =
        second.bounds.left <= first.bounds.left &&
        second.bounds.right >= first.bounds.right &&
        second.bounds.top <= first.bounds.top &&
        second.bounds.bottom >= first.bounds.bottom;
      const overlap = overlapRatio(first.bounds, second.bounds);
      if (overlap > 0.85 && !firstContainsSecond && !secondContainsFirst) {
        findings.push(
          makeFinding(
            similarSize && overlap > 0.95
              ? 'possible_duplicate_overlap'
              : 'possible_overlap',
            'info',
            'These sibling components have substantial bounding-box overlap; this may be intentional layering.',
            first.id,
          ),
        );
      }
    }
  }
}

function buildRepairPreview({
  document,
  root,
  width,
  height,
  XMLSerializerClass,
}) {
  const actions = [];
  const pruneNode = (node, parentOpacity, inert = false) => {
    const tagName = node.localName;
    if (!tagName || tagName === 'title' || tagName === 'desc') {
      return false;
    }
    if (tagName === 'g') {
      const opacity = effectiveOpacity(node, parentOpacity);
      if (!inert && opacity === 0) {
        node.parentNode?.removeChild(node);
        actions.push('Remove a group with zero effective opacity.');
        return false;
      }
      let hasDrawable = false;
      for (const child of Array.from(node.childNodes)) {
        if (child.nodeType !== 1) continue;
        hasDrawable = pruneNode(child, opacity, inert) || hasDrawable;
      }
      const hasOnlyWhitespace = Array.from(node.childNodes).every(
        (child) =>
          child.nodeType !== 1 &&
          (child.nodeType !== 3 || !child.textContent.trim()),
      );
      if (!inert && !hasDrawable && hasOnlyWhitespace) {
        node.parentNode?.removeChild(node);
        actions.push('Remove an empty group.');
      }
      return hasDrawable;
    }
    if (DRAWABLE_ELEMENTS.has(tagName)) {
      const opacity = effectiveOpacity(node, parentOpacity);
      const fill = presentationValue(node, 'fill', 'black');
      const stroke = presentationValue(node, 'stroke', 'none');
      const noPaint =
        tagName === 'line'
          ? stroke === 'none'
          : fill === 'none' && stroke === 'none';
      if (!inert && (opacity === 0 || noPaint || hasNoGeometry(node))) {
        node.parentNode?.removeChild(node);
        actions.push(
          hasNoGeometry(node)
            ? `Remove an empty ${tagName} element.`
            : 'Remove a component that cannot be visible.',
        );
        return false;
      }
      return !inert;
    }
    return false;
  };

  for (const child of Array.from(root.childNodes)) {
    if (child.nodeType === 1) pruneNode(child, 1);
  }

  if (!root.hasAttribute('viewBox')) {
    root.setAttribute('viewBox', `0 0 ${width} ${height}`);
    actions.push('Add a viewBox matching the imported artwork dimensions.');
  }

  if (!root.hasAttribute('width')) {
    root.setAttribute('width', String(width));
    actions.push('Add the imported artwork width.');
  }
  if (!root.hasAttribute('height')) {
    root.setAttribute('height', String(height));
    actions.push('Add the imported artwork height.');
  }

  if (!actions.length) return null;
  const Serializer = XMLSerializerClass ?? globalThis.XMLSerializer;
  if (!Serializer) return null;
  return {
    source: new Serializer().serializeToString(document),
    actions: [...new Set(actions)],
  };
}

export function analyzeSvgArtwork(
  source,
  {
    assembly = null,
    conversionError = '',
    width = 300,
    height = 150,
    DOMParserClass = globalThis.DOMParser,
    XMLSerializerClass = globalThis.XMLSerializer,
  } = {},
) {
  if (typeof DOMParserClass !== 'function') {
    throw new Error('SVG quality analysis requires an XML parser.');
  }
  validateSvgSource(source);
  const document = new DOMParserClass().parseFromString(source, 'image/svg+xml');
  if (
    document.getElementsByTagName('parsererror').length > 0 ||
    document.documentElement.localName !== 'svg'
  ) {
    throw new Error('The vector artwork is not well-formed SVG.');
  }

  const root = document.documentElement;
  const findings = [];
  const viewBoxText = root.getAttribute('viewBox');
  const viewBoxValues = viewBoxText ? parseNumberList(viewBoxText) : null;
  const viewBox =
    viewBoxValues?.length === 4 &&
    viewBoxValues[2] > 0 &&
    viewBoxValues[3] > 0
      ? viewBoxValues
      : null;
  const rootWidth = parseLength(root.getAttribute('width'));
  const rootHeight = parseLength(root.getAttribute('height'));
  const analysisWidth = rootWidth ?? width;
  const analysisHeight = rootHeight ?? height;
  const drawableCount = { value: 0 };
  const visibleDrawableCount = { value: 0 };
  const unsupportedTags = new Set();
  let unsupportedElementCount = 0;
  let elementCount = 0;

  if (!viewBoxText) {
    findings.push(
      makeFinding(
        'missing_viewbox',
        'warning',
        'The SVG has no viewBox; its imported pixel dimensions are used for conversion.',
      ),
    );
  } else if (!viewBox) {
    findings.push(
      makeFinding(
        'invalid_viewbox',
        'error',
        'The SVG viewBox must contain four finite values and have positive width and height.',
      ),
    );
  }
  if (!rootWidth || !rootHeight) {
    findings.push(
      makeFinding(
        'missing_dimensions',
        'warning',
        'Explicit positive width and height improve consistent sizing across SVG viewers.',
      ),
    );
  }
  if (analysisWidth / analysisHeight > 10 || analysisHeight / analysisWidth > 10) {
    findings.push(
      makeFinding(
        'extreme_aspect_ratio',
        'warning',
        'The SVG has an unusually extreme aspect ratio; review its framing before use.',
      ),
    );
  }

  const visit = (node, parentOpacity = 1, inert = false) => {
    let descendantDrawables = 0;
    for (const child of Array.from(node.childNodes)) {
      if (child.nodeType !== 1) continue;
      elementCount += 1;
      const tagName = child.localName;
      const id = child.getAttribute('id');
      if (tagName === 'g') {
        const groupDrawables = visit(
          child,
          effectiveOpacity(child, parentOpacity),
          inert,
        );
        descendantDrawables += groupDrawables;
        if (!inert && groupDrawables === 0) {
          findings.push(
            makeFinding(
              'empty_group',
              'warning',
              'This group contains no drawable components.',
              id,
            ),
          );
        }
      } else if (DRAWABLE_ELEMENTS.has(tagName)) {
        const opacity = effectiveOpacity(child, parentOpacity);
        const fill = presentationValue(child, 'fill', 'black');
        const stroke = presentationValue(child, 'stroke', 'none');
        const hasGeometry = !hasNoGeometry(child);
        const hasPaint =
          tagName === 'line'
            ? stroke !== 'none'
            : fill !== 'none' || stroke !== 'none';
        const isVisible = hasGeometry && opacity > 0 && hasPaint;
        if (!inert && hasGeometry) drawableCount.value += 1;
        if (!inert && isVisible) {
          visibleDrawableCount.value += 1;
          descendantDrawables += 1;
        }
        if (!inert && (opacity === 0 || !hasPaint)) {
          findings.push(
            makeFinding(
              'invisible_component',
              'warning',
              'This vector component has no visible paint or has zero opacity.',
              id,
            ),
          );
        }
        if (!inert && !hasGeometry) {
          findings.push(
            makeFinding(
              'empty_component',
              'warning',
              `This ${tagName} element has no drawable geometry.`,
              id,
            ),
          );
        } else if (!inert && !assembly) {
          const size = getShapeSize(child);
          const reference = viewBox
            ? Math.min(viewBox[2], viewBox[3])
            : Math.min(analysisWidth, analysisHeight);
          if (
            Math.max(size.width, size.height) < reference * 0.005 &&
            Math.max(size.width, size.height) > 0
          ) {
            findings.push(
              makeFinding(
                'tiny_component',
                'warning',
                'This component is unusually small relative to the SVG canvas.',
                id,
              ),
            );
          }
        }
        visit(child, opacity, inert);
      } else if (!['title', 'desc'].includes(tagName)) {
        unsupportedTags.add(tagName);
        unsupportedElementCount += 1;
        visit(child, parentOpacity, true);
      }
    }
    return descendantDrawables;
  };
  visit(root);

  if (elementCount >= MAX_SVG_ELEMENTS) {
    findings.push(
      makeFinding(
        'element_limit_exceeded',
        'error',
        `The SVG reaches the conversion limit of ${MAX_SVG_ELEMENTS} elements.`,
      ),
    );
  }
  if (visibleDrawableCount.value === 0 && unsupportedTags.size === 0) {
    findings.push(
      makeFinding(
        'empty_artwork',
        'error',
        'The SVG contains no supported drawable components.',
      ),
    );
  }
  if (unsupportedTags.size) {
    findings.push(
      makeFinding(
        'unsupported_elements',
        'warning',
        `Unsupported SVG elements will remain image-level artwork: ${[...unsupportedTags].join(', ')}.`,
      ),
    );
  }
  if (conversionError) {
    const emptyPathIsConversionBlocker =
      /SVG path data contains unsupported syntax/i.test(conversionError) &&
      Array.from(document.getElementsByTagName('path')).some(
        (path) => !(path.getAttribute('d') ?? '').trim(),
      );
    if (
      !emptyPathIsConversionBlocker &&
      /SVG path data (?:is missing|contains unsupported syntax)|SVG path command (?:has an incomplete coordinate pair|is missing a number)|SVG path must begin with a move command|SVG path requires at least two points/i.test(
        conversionError,
      )
    ) {
      findings.push(
        makeFinding(
          'malformed_path_geometry',
          'error',
          `The SVG contains malformed path geometry: ${conversionError}`,
        ),
      );
    }
    findings.push(
      makeFinding(
        'conversion_unavailable',
        'warning',
        `Editable conversion is unavailable; the original SVG can still be used as one image object. ${conversionError}`,
      ),
    );
  }

  if (assembly && viewBox) {
    inspectAssembly(assembly, analysisWidth, analysisHeight, findings);
  }

  const repairPreview = buildRepairPreview({
    document,
    root,
    width: analysisWidth,
    height: analysisHeight,
    XMLSerializerClass,
  });

  const editableComponents =
    assembly?.components.filter((component) => component.type !== 'group').length ?? 0;
  const nonEditableComponents = assembly
    ? unsupportedElementCount
    : drawableCount.value + unsupportedElementCount;
  return {
    elementCount,
    drawableCount: drawableCount.value,
    editableComponents,
    nonEditableComponents,
    unsupportedElements: [...unsupportedTags],
    valid: !findings.some((finding) => finding.severity === 'error'),
    findings,
    repairPreview: repairPreview
      ? {
          source: repairPreview.source,
          actions: repairPreview.actions,
        }
      : null,
  };
}
