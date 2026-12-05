const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const MAX_SVG_ELEMENTS = 1000;
const MAX_PATH_POINTS = 128;
const MAX_PATH_DATA_LENGTH = 20000;

const COLOR_NAMES = {
  black: '#000000',
  blue: '#0000ff',
  gray: '#808080',
  green: '#008000',
  lime: '#00ff00',
  maroon: '#800000',
  navy: '#000080',
  olive: '#808000',
  purple: '#800080',
  red: '#ff0000',
  silver: '#c0c0c0',
  teal: '#008080',
  white: '#ffffff',
  yellow: '#ffff00',
};

const STYLE_PROPERTIES = new Set([
  'fill',
  'stroke',
  'stroke-width',
  'opacity',
  'fill-opacity',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
]);

export class SvgConversionError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SvgConversionError';
  }
}

function unsupported(message) {
  throw new SvgConversionError(message);
}

function parseNumberList(value, label) {
  const text = String(value ?? '').trim();
  const numberPattern = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  const numbers = [];
  let cursor = 0;
  let match;
  while ((match = numberPattern.exec(text))) {
    if (!/^[\s,]*$/.test(text.slice(cursor, match.index))) {
      unsupported(`${label} contains unsupported syntax.`);
    }
    const number = Number(match[0]);
    if (!Number.isFinite(number)) unsupported(`${label} must contain finite numbers.`);
    numbers.push(number);
    cursor = numberPattern.lastIndex;
  }
  if (!numbers.length || !/^[\s,]*$/.test(text.slice(cursor))) {
    unsupported(`${label} must contain finite numbers.`);
  }
  return numbers;
}

function parseLength(value, fallback, label) {
  if (value === null || value === undefined || value === '') return fallback;
  const match = String(value).trim().match(
    /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?:px)?$/i,
  );
  const number = match ? Number(match[1]) : NaN;
  if (!Number.isFinite(number) || number <= 0) {
    unsupported(`${label} must be a positive number in pixels.`);
  }
  return number;
}

function parseCoordinate(value, fallback, label) {
  if (value === null || value === undefined || value === '') return fallback;
  const match = String(value).trim().match(
    /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?:px)?$/i,
  );
  const number = match ? Number(match[1]) : NaN;
  if (!Number.isFinite(number)) unsupported(`${label} must be a finite number in pixels.`);
  return number;
}

function parseColor(value) {
  const normalized = String(value ?? '').trim().toLowerCase();
  if (COLOR_NAMES[normalized]) return COLOR_NAMES[normalized];
  if (/^#[0-9a-f]{6}$/i.test(normalized)) return normalized.toLowerCase();
  if (/^#[0-9a-f]{3}$/i.test(normalized)) {
    return `#${normalized.slice(1).split('').map((digit) => `${digit}${digit}`).join('')}`;
  }
  const rgb = normalized.match(
    /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/,
  );
  if (rgb) {
    const channels = rgb.slice(1).map(Number);
    if (channels.every((channel) => channel <= 255)) {
      return `#${channels.map((channel) => channel.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  unsupported(`Color "${value}" is not supported by editable artwork.`);
}

function parseOpacity(value, label) {
  const opacity = Number(value);
  if (!Number.isFinite(opacity) || opacity < 0 || opacity > 1) {
    unsupported(`${label} must be between 0 and 1.`);
  }
  return opacity;
}

function parseStrokeWidth(value) {
  const match = String(value).trim().match(
    /^([-+]?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?)(?:px)?$/i,
  );
  const width = match ? Number(match[1]) : NaN;
  if (!Number.isFinite(width) || width < 0) {
    unsupported('SVG stroke width must be a non-negative number in pixels.');
  }
  return width;
}

function readStyle(element, inherited) {
  const values = { ...inherited };
  const declarations = {};
  const styleText = element.getAttribute('style');
  if (styleText) {
    for (const declaration of styleText.split(';').filter(Boolean)) {
      const separator = declaration.indexOf(':');
      if (separator <= 0) unsupported('SVG style declarations must use simple property:value pairs.');
      const property = declaration.slice(0, separator).trim().toLowerCase();
      const value = declaration.slice(separator + 1).trim();
      if (!STYLE_PROPERTIES.has(property)) {
        unsupported(`SVG style property "${property}" is not supported.`);
      }
      declarations[property] = value;
    }
  }
  for (const property of STYLE_PROPERTIES) {
    if (element.hasAttribute(property)) values[property] = element.getAttribute(property);
    if (Object.hasOwn(declarations, property)) values[property] = declarations[property];
  }

  const fillValue = values.fill ?? '#000000';
  const strokeValue = values.stroke ?? 'none';
  const fillEnabled = fillValue.toLowerCase() !== 'none';
  const strokeEnabled = strokeValue.toLowerCase() !== 'none';
  const fillOpacity = parseOpacity(values['fill-opacity'] ?? 1, 'SVG fill opacity');
  const strokeOpacity = parseOpacity(values['stroke-opacity'] ?? 1, 'SVG stroke opacity');
  if (fillOpacity !== 1 || strokeOpacity !== 1) {
    unsupported('Separate SVG fill/stroke opacity is not supported; use a single opacity value.');
  }
  const dashArray = values['stroke-dasharray'];
  if (dashArray && dashArray.toLowerCase() !== 'none') {
    unsupported('Dashed SVG strokes are not supported for editable conversion.');
  }

  return {
    inherited: {
      fill: fillValue,
      stroke: strokeValue,
      'stroke-width': values['stroke-width'] ?? '1',
      'fill-opacity': values['fill-opacity'] ?? '1',
      'stroke-opacity': values['stroke-opacity'] ?? '1',
      'stroke-dasharray': values['stroke-dasharray'] ?? 'none',
      'stroke-linecap': values['stroke-linecap'] ?? 'butt',
      'stroke-linejoin': values['stroke-linejoin'] ?? 'miter',
    },
    paint: {
      fill: fillEnabled ? parseColor(fillValue) : '#000000',
      fillEnabled,
      stroke: strokeEnabled ? parseColor(strokeValue) : '#000000',
      strokeEnabled,
      strokeWidth: parseStrokeWidth(values['stroke-width'] ?? 1),
      strokeLinecap: values['stroke-linecap'] ?? 'butt',
      strokeLinejoin: values['stroke-linejoin'] ?? 'miter',
    },
    opacity: values.opacity === undefined
      ? 1
      : parseOpacity(values.opacity, 'SVG opacity'),
  };
}

function assertSupportedAttributes(element, allowed) {
  for (const attribute of Array.from(element.attributes ?? [])) {
    if (
      attribute.name === 'xmlns' ||
      attribute.name.startsWith('xmlns:')
    ) {
      continue;
    }
    if (!allowed.has(attribute.name)) {
      unsupported(`SVG attribute "${attribute.name}" on <${element.localName}> is not supported.`);
    }
  }
}

function identityMatrix() {
  return { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };
}

function multiplyMatrices(left, right) {
  return {
    a: left.a * right.a + left.c * right.b,
    b: left.b * right.a + left.d * right.b,
    c: left.a * right.c + left.c * right.d,
    d: left.b * right.c + left.d * right.d,
    e: left.a * right.e + left.c * right.f + left.e,
    f: left.b * right.e + left.d * right.f + left.f,
  };
}

function transformMatrix(element) {
  const text = element.getAttribute('transform')?.trim() ?? '';
  if (!text) return identityMatrix();
  const transformPattern = /([A-Za-z]+)\s*\(([^)]*)\)/g;
  let cursor = 0;
  let matrix = identityMatrix();
  let match;
  while ((match = transformPattern.exec(text))) {
    if (!/^[\s,]*$/.test(text.slice(cursor, match.index))) {
      unsupported('SVG transform contains unsupported syntax.');
    }
    const values = parseNumberList(match[2], 'SVG transform');
    let next;
    const name = match[1];
    if (name === 'translate' && (values.length === 1 || values.length === 2)) {
      next = { ...identityMatrix(), e: values[0], f: values[1] ?? 0 };
    } else if (name === 'scale' && (values.length === 1 || values.length === 2)) {
      next = {
        a: values[0],
        b: 0,
        c: 0,
        d: values[1] ?? values[0],
        e: 0,
        f: 0,
      };
    } else if (name === 'rotate' && (values.length === 1 || values.length === 3)) {
      const radians = (values[0] * Math.PI) / 180;
      const rotation = {
        a: Math.cos(radians),
        b: Math.sin(radians),
        c: -Math.sin(radians),
        d: Math.cos(radians),
        e: 0,
        f: 0,
      };
      next = values.length === 1
        ? rotation
        : multiplyMatrices(
            multiplyMatrices(
              { ...identityMatrix(), e: values[1], f: values[2] },
              rotation,
            ),
            { ...identityMatrix(), e: -values[1], f: -values[2] },
          );
    } else if (name === 'matrix' && values.length === 6) {
      next = {
        a: values[0],
        b: values[1],
        c: values[2],
        d: values[3],
        e: values[4],
        f: values[5],
      };
    } else {
      unsupported(`SVG transform "${name}" is not supported.`);
    }
    matrix = multiplyMatrices(matrix, next);
    cursor = transformPattern.lastIndex;
  }
  if (!cursor || !/^[\s,]*$/.test(text.slice(cursor))) {
    unsupported('SVG transform contains unsupported syntax.');
  }
  return matrix;
}

function decomposeMatrix(matrix) {
  const scaleX = Math.hypot(matrix.a, matrix.b);
  const determinant = matrix.a * matrix.d - matrix.b * matrix.c;
  const scaleY = scaleX ? determinant / scaleX : 0;
  const dot = matrix.a * matrix.c + matrix.b * matrix.d;
  if (
    scaleX < 0.01 ||
    scaleY < 0.01 ||
    determinant <= 0 ||
    Math.abs(dot) > 1e-7 * Math.max(1, scaleX * scaleY)
  ) {
    unsupported('SVG skew, reflection, or near-zero scale cannot be represented by the editor.');
  }
  return {
    x: matrix.e,
    y: matrix.f,
    rotation: (Math.atan2(matrix.b, matrix.a) * 180) / Math.PI,
    scaleX,
    scaleY,
  };
}

function applyMatrix(matrix, point) {
  return {
    x: matrix.a * point.x + matrix.c * point.y + matrix.e,
    y: matrix.b * point.x + matrix.d * point.y + matrix.f,
  };
}

function elementTransform(element, center) {
  const matrix = transformMatrix(element);
  const transform = decomposeMatrix(matrix);
  const position = applyMatrix(matrix, center);
  return { ...transform, x: position.x, y: position.y };
}

function tokenizePathData(data) {
  if (typeof data !== 'string' || data.length > MAX_PATH_DATA_LENGTH) {
    unsupported('SVG path data is missing or exceeds the conversion limit.');
  }
  const tokens = [];
  const tokenPattern = /[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
  let cursor = 0;
  let match;
  while ((match = tokenPattern.exec(data))) {
    if (!/^[\s,]*$/.test(data.slice(cursor, match.index))) {
      unsupported('SVG path data contains unsupported syntax.');
    }
    tokens.push(/[a-z]/i.test(match[0]) ? match[0] : Number(match[0]));
    cursor = tokenPattern.lastIndex;
    if (tokens.length > 2000) unsupported('SVG path data exceeds the conversion limit.');
  }
  if (!tokens.length || !/^[\s,]*$/.test(data.slice(cursor))) {
    unsupported('SVG path data contains unsupported syntax.');
  }
  return tokens;
}

function pointLineDistance(point, start, end) {
  const dx = end.x - start.x;
  const dy = end.y - start.y;
  const length = Math.hypot(dx, dy);
  if (!length) return Math.hypot(point.x - start.x, point.y - start.y);
  return Math.abs(dy * point.x - dx * point.y + end.x * start.y - end.y * start.x) / length;
}

function midpoint(first, second) {
  return { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
}

function flattenCubic(start, firstControl, secondControl, end, output, depth = 0) {
  if (
    depth >= 12 ||
    Math.max(
      pointLineDistance(firstControl, start, end),
      pointLineDistance(secondControl, start, end),
    ) <= 0.75
  ) {
    output.push(end);
    return;
  }
  const first = midpoint(start, firstControl);
  const middle = midpoint(firstControl, secondControl);
  const last = midpoint(secondControl, end);
  const firstMiddle = midpoint(first, middle);
  const middleLast = midpoint(middle, last);
  const split = midpoint(firstMiddle, middleLast);
  flattenCubic(start, first, firstMiddle, split, output, depth + 1);
  flattenCubic(split, middleLast, last, end, output, depth + 1);
}

function flattenQuadratic(start, control, end, output, depth = 0) {
  if (depth >= 12 || pointLineDistance(control, start, end) <= 0.75) {
    output.push(end);
    return;
  }
  const first = midpoint(start, control);
  const last = midpoint(control, end);
  const split = midpoint(first, last);
  flattenQuadratic(start, first, split, output, depth + 1);
  flattenQuadratic(split, last, end, output, depth + 1);
}

function parsePathData(data) {
  const tokens = tokenizePathData(data);
  const points = [];
  let index = 0;
  let command = null;
  let current = { x: 0, y: 0 };
  let start = null;
  let closed = false;
  const readPair = (relative) => {
    if (typeof tokens[index] !== 'number' || typeof tokens[index + 1] !== 'number') {
      unsupported('SVG path command has an incomplete coordinate pair.');
    }
    const x = tokens[index];
    const y = tokens[index + 1];
    index += 2;
    return relative
      ? { x: current.x + x, y: current.y + y }
      : { x, y };
  };
  const readNumber = () => {
    if (typeof tokens[index] !== 'number') unsupported('SVG path command is missing a number.');
    return tokens[index++];
  };

  while (index < tokens.length) {
    if (typeof tokens[index] === 'string') command = tokens[index++];
    if (!command) unsupported('SVG path must begin with a move command.');
    const relative = command === command.toLowerCase();
    const upper = command.toUpperCase();
    if (upper === 'Z') {
      if (!start) unsupported('SVG path close command has no starting point.');
      current = start;
      closed = true;
      command = null;
      if (index < tokens.length) unsupported('Multiple SVG path subpaths are not supported.');
      break;
    }
    if (upper === 'M') {
      const point = readPair(relative);
      if (start) unsupported('Multiple SVG path subpaths are not supported.');
      start = point;
      current = point;
      points.push(point);
      command = relative ? 'l' : 'L';
    } else if (upper === 'L') {
      const point = readPair(relative);
      points.push(point);
      current = point;
    } else if (upper === 'H') {
      const x = readNumber();
      current = { x: relative ? current.x + x : x, y: current.y };
      points.push(current);
    } else if (upper === 'V') {
      const y = readNumber();
      current = { x: current.x, y: relative ? current.y + y : y };
      points.push(current);
    } else if (upper === 'C') {
      const firstControl = readPair(relative);
      const secondControl = readPair(relative);
      const end = readPair(relative);
      const curve = [];
      flattenCubic(current, firstControl, secondControl, end, curve);
      if (points.length + curve.length > MAX_PATH_POINTS) {
        unsupported(`SVG path exceeds ${MAX_PATH_POINTS} points after curve conversion.`);
      }
      points.push(...curve);
      current = end;
    } else if (upper === 'Q') {
      const control = readPair(relative);
      const end = readPair(relative);
      const curve = [];
      flattenQuadratic(current, control, end, curve);
      if (points.length + curve.length > MAX_PATH_POINTS) {
        unsupported(`SVG path exceeds ${MAX_PATH_POINTS} points after curve conversion.`);
      }
      points.push(...curve);
      current = end;
    } else {
      unsupported(`SVG path command "${command}" is not supported.`);
    }
    if (points.length > MAX_PATH_POINTS) {
      unsupported(`SVG path exceeds ${MAX_PATH_POINTS} points after curve conversion.`);
    }
  }
  if (points.length < 2) unsupported('SVG path requires at least two points.');
  return { points, closed };
}

function boundsCenter(points) {
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  return {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  };
}

function toLocalPoints(points, center) {
  return points.flatMap((point) => [point.x - center.x, point.y - center.y]);
}

function parseViewBox(root, width, height) {
  const value = root.getAttribute('viewBox');
  const viewBox = value
    ? parseNumberList(value, 'SVG viewBox')
    : [0, 0, width, height];
  if (viewBox.length !== 4 || viewBox[2] <= 0 || viewBox[3] <= 0) {
    unsupported('SVG viewBox must contain min-x, min-y, width, and height.');
  }
  const [minX, minY, boxWidth, boxHeight] = viewBox;
  const preserve = root.getAttribute('preserveAspectRatio')?.trim() || 'xMidYMid meet';
  let scaleX = width / boxWidth;
  let scaleY = height / boxHeight;
  let offsetX = 0;
  let offsetY = 0;
  if (preserve !== 'none') {
    const match = preserve.match(/^(xMin|xMid|xMax)(YMin|YMid|YMax)\s+(meet|slice)$/);
    if (!match || match[3] === 'slice') {
      unsupported('Only SVG preserveAspectRatio="none" or meet alignment is supported.');
    }
    const uniformScale = Math.min(scaleX, scaleY);
    const remainingX = width - boxWidth * uniformScale;
    const remainingY = height - boxHeight * uniformScale;
    scaleX = uniformScale;
    scaleY = uniformScale;
    offsetX = match[1] === 'xMin' ? 0 : match[1] === 'xMax' ? remainingX : remainingX / 2;
    offsetY = match[2] === 'YMin' ? 0 : match[2] === 'YMax' ? remainingY : remainingY / 2;
  }
  return {
    minX,
    minY,
    scaleX,
    scaleY,
    offsetX: offsetX - width / 2 - minX * scaleX,
    offsetY: offsetY - height / 2 - minY * scaleY,
  };
}

function makeComponentId(assemblyId, sourceId, sequence, usedIds) {
  const prefix = `${assemblyId}_`;
  const normalized = String(sourceId ?? '')
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 96) || `node-${sequence}`;
  const suffixLimit = 128 - prefix.length;
  let suffix = normalized.slice(0, suffixLimit);
  let id = `${prefix}${suffix}`;
  let collision = 1;
  while (usedIds.has(id)) {
    const ending = `-${collision++}`;
    suffix = `${normalized.slice(0, suffixLimit - ending.length)}${ending}`;
    id = `${prefix}${suffix}`;
  }
  usedIds.add(id);
  return id;
}

function assertNamespace(element) {
  if (element.namespaceURI && element.namespaceURI !== SVG_NAMESPACE) {
    unsupported(`SVG namespace "${element.namespaceURI}" is not supported.`);
  }
}

function componentStyle(style, transform, type, geometry = {}) {
  if (
    !['butt', 'round', 'square'].includes(style.strokeLinecap) ||
    !['miter', 'round', 'bevel'].includes(style.strokeLinejoin)
  ) {
    unsupported('SVG stroke line caps or joins are not supported.');
  }
  if (type === 'path' && style.strokeEnabled && !geometry.closed && style.strokeWidth < 1) {
    unsupported('Open SVG strokes must be at least one unit wide.');
  }
  return {
    type,
    parentId: null,
    ...transform,
    opacity: style.opacity,
    fill: style.fill,
    fillEnabled: style.fillEnabled,
    stroke: style.stroke,
    strokeEnabled: style.strokeEnabled,
    strokeWidth: style.strokeWidth,
    strokeLinecap: style.strokeLinecap,
    strokeLinejoin: style.strokeLinejoin,
    ...geometry,
  };
}

function allowedAttributesFor(tagName) {
  const common = [
    'id',
    'transform',
    'style',
    ...STYLE_PROPERTIES,
  ];
  const attributes = {
    svg: [...common, 'version', 'width', 'height', 'viewBox', 'preserveAspectRatio'],
    g: common,
    rect: [...common, 'x', 'y', 'width', 'height', 'rx', 'ry'],
    circle: [...common, 'cx', 'cy', 'r'],
    ellipse: [...common, 'cx', 'cy', 'rx', 'ry'],
    line: [...common, 'x1', 'y1', 'x2', 'y2'],
    polyline: [...common, 'points'],
    polygon: [...common, 'points'],
    path: [...common, 'd'],
  };
  return new Set(attributes[tagName] ?? []);
}

export function convertSvgToAssembly(
  source,
  {
    assemblyId,
    name,
    width,
    height,
    stageWidth = 1280,
    stageHeight = 720,
    maxDimension = 480,
    DOMParserClass = globalThis.DOMParser,
  },
) {
  if (typeof source !== 'string' || !source.trim()) {
    throw new SvgConversionError('SVG source is empty.');
  }
  if (!/^[A-Za-z0-9_-]{1,100}$/.test(assemblyId ?? '')) {
    throw new SvgConversionError('A valid assembly ID is required for SVG conversion.');
  }
  if (
    !Number.isFinite(width) || width < 1 ||
    !Number.isFinite(height) || height < 1
  ) {
    throw new SvgConversionError('SVG conversion requires valid source dimensions.');
  }
  if (typeof DOMParserClass !== 'function') {
    throw new SvgConversionError('This environment does not provide an XML parser for SVG conversion.');
  }

  const document = new DOMParserClass().parseFromString(source, 'image/svg+xml');
  const root = document.documentElement;
  if (
    !root ||
    root.localName !== 'svg' ||
    document.getElementsByTagName('parsererror').length > 0
  ) {
    throw new SvgConversionError('The SVG document could not be parsed for editable conversion.');
  }
  assertNamespace(root);
  assertSupportedAttributes(root, allowedAttributesFor('svg'));
  if (root.hasAttribute('transform')) {
    unsupported('A transform on the outer <svg> element is not supported.');
  }

  const viewportWidth = parseLength(root.getAttribute('width'), width, 'SVG width');
  const viewportHeight = parseLength(root.getAttribute('height'), height, 'SVG height');
  const viewport = parseViewBox(root, viewportWidth, viewportHeight);
  const sourceScale = Math.min(
    1,
    maxDimension / Math.max(viewportWidth, viewportHeight),
  );
  const rootStyle = readStyle(root, {
    fill: '#000000',
    stroke: 'none',
    'stroke-width': '1',
    'stroke-linecap': 'butt',
    'stroke-linejoin': 'miter',
  });
  const components = [];
  const usedIds = new Set();
  let sequence = 0;
  const nextId = (element) =>
    makeComponentId(assemblyId, element?.getAttribute('id'), ++sequence, usedIds);
  const rootId = makeComponentId(assemblyId, 'svg-root', ++sequence, usedIds);
  components.push({
    id: rootId,
    type: 'group',
    parentId: null,
    x: viewport.offsetX,
    y: viewport.offsetY,
    rotation: 0,
    scaleX: viewport.scaleX,
    scaleY: viewport.scaleY,
    opacity: rootStyle.opacity,
  });

  function addComponent(component) {
    if (components.length >= MAX_SVG_ELEMENTS) {
      unsupported(`SVG contains more than ${MAX_SVG_ELEMENTS} editable elements.`);
    }
    components.push(component);
  }

  function convertChildren(parent, parentId, inheritedStyle) {
    for (const element of Array.from(parent.childNodes ?? []).filter(
      (node) => node.nodeType === 1,
    )) {
      assertNamespace(element);
      const tag = element.localName;
      if (tag === 'title' || tag === 'desc') continue;
      if (!allowedAttributesFor(tag).size) {
        unsupported(`SVG element <${tag}> is not supported for editable conversion.`);
      }
      assertSupportedAttributes(element, allowedAttributesFor(tag));
      const { paint, opacity, inherited: childStyle } = readStyle(
        element,
        inheritedStyle,
      );

      if (tag === 'g') {
        const transform = decomposeMatrix(transformMatrix(element));
        const groupId = nextId(element);
        addComponent({
          id: groupId,
          type: 'group',
          parentId,
          ...transform,
          opacity,
        });
        convertChildren(element, groupId, childStyle);
        continue;
      }

      const id = nextId(element);
      let geometry;
      let type;
      let center;
      if (tag === 'rect') {
        const x = parseCoordinate(element.getAttribute('x'), 0, 'SVG rectangle x');
        const y = parseCoordinate(element.getAttribute('y'), 0, 'SVG rectangle y');
        const shapeWidth = parseCoordinate(
          element.getAttribute('width'),
          NaN,
          'SVG rectangle width',
        );
        const shapeHeight = parseCoordinate(
          element.getAttribute('height'),
          NaN,
          'SVG rectangle height',
        );
        const rx = parseCoordinate(
          element.getAttribute('rx') ?? element.getAttribute('ry'),
          0,
          'SVG rectangle corner radius',
        );
        const ry = parseCoordinate(
          element.getAttribute('ry') ?? element.getAttribute('rx'),
          0,
          'SVG rectangle corner radius',
        );
        if (
          ![x, y, shapeWidth, shapeHeight, rx, ry].every(Number.isFinite) ||
          shapeWidth <= 0 ||
          shapeHeight <= 0 ||
          rx < 0 ||
          ry < 0 ||
          Math.abs(rx - ry) > 1e-7
        ) {
          unsupported('SVG rectangles require positive dimensions and circular corner radii.');
        }
        type = 'rectangle';
        center = { x: x + shapeWidth / 2, y: y + shapeHeight / 2 };
        geometry = {
          width: shapeWidth,
          height: shapeHeight,
          cornerRadius: Math.min(rx, shapeWidth / 2, shapeHeight / 2),
        };
      } else if (tag === 'circle') {
        const cx = parseCoordinate(element.getAttribute('cx'), 0, 'SVG circle center x');
        const cy = parseCoordinate(element.getAttribute('cy'), 0, 'SVG circle center y');
        const radius = parseCoordinate(element.getAttribute('r'), NaN, 'SVG circle radius');
        if (![cx, cy, radius].every(Number.isFinite) || radius < 1) {
          unsupported('SVG circles require a radius of at least one unit.');
        }
        type = 'circle';
        center = { x: cx, y: cy };
        geometry = { radius };
      } else if (tag === 'ellipse') {
        const cx = parseCoordinate(element.getAttribute('cx'), 0, 'SVG ellipse center x');
        const cy = parseCoordinate(element.getAttribute('cy'), 0, 'SVG ellipse center y');
        const rx = parseCoordinate(element.getAttribute('rx'), NaN, 'SVG ellipse x radius');
        const ry = parseCoordinate(element.getAttribute('ry'), NaN, 'SVG ellipse y radius');
        if (![cx, cy, rx, ry].every(Number.isFinite) || rx < 1 || ry < 1) {
          unsupported('SVG ellipses require radii of at least one unit.');
        }
        const points = Array.from({ length: 32 }, (_, index) => {
          const angle = (2 * Math.PI * index) / 32;
          return { x: Math.cos(angle) * rx, y: Math.sin(angle) * ry };
        });
        type = 'path';
        center = { x: cx, y: cy };
        geometry = {
          points: toLocalPoints(points, { x: 0, y: 0 }),
          tension: 0,
          closed: true,
        };
      } else if (tag === 'line') {
        const points = [
          {
            x: parseCoordinate(element.getAttribute('x1'), 0, 'SVG line x1'),
            y: parseCoordinate(element.getAttribute('y1'), 0, 'SVG line y1'),
          },
          {
            x: parseCoordinate(element.getAttribute('x2'), 0, 'SVG line x2'),
            y: parseCoordinate(element.getAttribute('y2'), 0, 'SVG line y2'),
          },
        ];
        if (!points.every((point) => Number.isFinite(point.x) && Number.isFinite(point.y))) {
          unsupported('SVG line coordinates must be finite numbers.');
        }
        if (!paint.strokeEnabled) unsupported('SVG lines without a stroke are not visible.');
        type = 'path';
        center = boundsCenter(points);
        geometry = {
          points: toLocalPoints(points, center),
          tension: 0,
          closed: false,
        };
      } else if (tag === 'polygon' || tag === 'polyline') {
        const values = parseNumberList(element.getAttribute('points'), 'SVG points');
        const minimumPairs = tag === 'polygon' ? 3 : 2;
        if (
          values.length < minimumPairs * 2 ||
          values.length % 2 !== 0 ||
          values.length / 2 > MAX_PATH_POINTS
        ) {
          unsupported(`SVG ${tag} requires ${minimumPairs} to ${MAX_PATH_POINTS} coordinate pairs.`);
        }
        const points = [];
        for (let index = 0; index < values.length; index += 2) {
          points.push({ x: values[index], y: values[index + 1] });
        }
        const isClosed = tag === 'polygon' || (paint.fillEnabled && !paint.strokeEnabled);
        if (!isClosed && paint.fillEnabled && paint.strokeEnabled) {
          unsupported('A filled, stroked SVG polyline needs separate fill and stroke paths.');
        }
        center = boundsCenter(points);
        type = 'path';
        geometry = {
          points: toLocalPoints(points, center),
          tension: 0,
          closed: isClosed,
        };
      } else if (tag === 'path') {
        const path = parsePathData(element.getAttribute('d'));
        if (path.closed === false && paint.fillEnabled && paint.strokeEnabled) {
          unsupported('A filled, stroked open SVG path needs separate fill and stroke paths.');
        }
        center = boundsCenter(path.points);
        type = 'path';
        geometry = {
          points: toLocalPoints(path.points, center),
          tension: 0,
          closed: path.closed || (paint.fillEnabled && !paint.strokeEnabled),
        };
      }

      if (tag === 'line') {
        paint.fillEnabled = false;
      }
      if (!paint.fillEnabled && !paint.strokeEnabled) {
        unsupported(`SVG element <${tag}> has no visible fill or stroke.`);
      }
      if (type !== 'path' && paint.strokeEnabled && paint.strokeWidth < 0) {
        unsupported('SVG stroke width cannot be negative.');
      }
      const transform = elementTransform(element, center);
      addComponent({
        id,
        ...componentStyle({ ...paint, opacity }, transform, type, geometry),
        parentId,
      });
    }
  }

  convertChildren(root, rootId, rootStyle.inherited);
  if (!components.some((component) => component.type !== 'group')) {
    unsupported('The SVG contains no supported visible artwork elements.');
  }
  return {
    id: assemblyId,
    type: 'assembly',
    name: String(name || 'Imported SVG').slice(0, 100),
    x: stageWidth / 2,
    y: stageHeight / 2,
    rotation: 0,
    scaleX: sourceScale,
    scaleY: sourceScale,
    opacity: 1,
    components,
  };
}
