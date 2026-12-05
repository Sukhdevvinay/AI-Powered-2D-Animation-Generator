import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMParser } from '@xmldom/xmldom';
import {
  convertSvgToAssembly,
  SvgConversionError,
} from './svgConversion.js';

const convert = (source, options = {}) =>
  convertSvgToAssembly(source, {
    assemblyId: 'assembly-svg',
    name: 'Imported SVG',
    width: 200,
    height: 100,
    stageWidth: 200,
    stageHeight: 100,
    DOMParserClass: DOMParser,
    ...options,
  });

test('SVG conversion preserves nested hair groups, styles, and transforms', () => {
  const assembly = convert(`
    <svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"
      viewBox="0 0 200 100" fill="#222222" stroke="none">
      <g id="hair-back" transform="translate(20 30)" opacity="0.8">
        <g id="hair-fringe" transform="rotate(10)">
          <path id="front-lock" d="M 0 0 L 50 0 L 45 18 Z" fill="#abc"/>
        </g>
      </g>
      <rect id="outline" x="100" y="10" width="30" height="40"
        fill="none" stroke="#f00" stroke-width="2"/>
      <line id="seam" x1="20" y1="80" x2="70" y2="80"
        fill="none" stroke="#000"/>
    </svg>
  `);
  const parts = new Map(assembly.components.map((component) => [component.id, component]));
  const hairBack = parts.get('assembly-svg_hair-back');
  const hairFringe = parts.get('assembly-svg_hair-fringe');
  const lock = parts.get('assembly-svg_front-lock');
  const outline = parts.get('assembly-svg_outline');
  const seam = parts.get('assembly-svg_seam');

  assert.equal(assembly.type, 'assembly');
  assert.equal(hairBack.type, 'group');
  assert.equal(hairBack.parentId, 'assembly-svg_svg-root');
  assert.equal(hairBack.x, 20);
  assert.equal(hairBack.y, 30);
  assert.equal(hairBack.opacity, 0.8);
  assert.equal(hairFringe.parentId, hairBack.id);
  assert.equal(hairFringe.rotation, 10);
  assert.equal(lock.parentId, hairFringe.id);
  assert.equal(lock.fill, '#aabbcc');
  assert.equal(outline.fillEnabled, false);
  assert.equal(outline.strokeEnabled, true);
  assert.equal(outline.stroke, '#ff0000');
  assert.equal(seam.type, 'path');
  assert.equal(seam.fillEnabled, false);
  assert.equal(seam.points.length, 4);
});

test('SVG conversion supports primitive geometry, px dimensions, and cubic paths', () => {
  const assembly = convert(`
    <svg xmlns="http://www.w3.org/2000/svg" width="200px" height="100px"
      viewBox="0 0 200 100">
      <rect id="rounded" x="5" y="5" width="40" height="30" rx="4" fill="red"/>
      <circle id="eye" cx="70" cy="20" r="8" fill="#00ff00"/>
      <ellipse id="body" cx="100" cy="50" rx="20" ry="12" fill="#0000ff"/>
      <path id="curve" d="M 130 50 C 130 20 180 20 180 50 Z" fill="#ffffff"/>
    </svg>
  `);
  const parts = new Map(assembly.components.map((component) => [component.id, component]));

  assert.equal(parts.get('assembly-svg_rounded').cornerRadius, 4);
  assert.equal(parts.get('assembly-svg_rounded').fill, '#ff0000');
  assert.equal(parts.get('assembly-svg_eye').type, 'circle');
  assert.equal(parts.get('assembly-svg_body').type, 'path');
  assert.equal(parts.get('assembly-svg_body').points.length, 64);
  assert.ok(parts.get('assembly-svg_curve').points.length > 6);
  assert.ok(parts.get('assembly-svg_curve').points.length <= 256);
});

test('unsupported SVG features fail closed for image-level fallback', () => {
  assert.throws(
    () =>
      convert(`
        <svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
          <defs><filter id="shadow"/></defs>
          <rect width="50" height="50"/>
        </svg>
      `),
    (error) =>
      error instanceof SvgConversionError &&
      /<defs> is not supported/.test(error.message),
  );
});

test('SVG skew and reflected transforms are rejected instead of approximated', () => {
  for (const transform of ['matrix(1 0.2 0 1 0 0)', 'scale(-1 1)']) {
    assert.throws(
      () =>
        convert(`
          <svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
            <g transform="${transform}">
              <rect x="0" y="0" width="30" height="20"/>
            </g>
          </svg>
        `),
      (error) => error instanceof SvgConversionError,
    );
  }
});
