import assert from 'node:assert/strict';
import test from 'node:test';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import {
  convertSvgToAssembly,
  SvgConversionError,
} from './svgConversion.js';
import { analyzeSvgArtwork } from './svgQuality.js';

function inspect(source, options = {}) {
  let assembly = null;
  let conversionError = '';
  try {
    assembly = convertSvgToAssembly(source, {
      assemblyId: 'quality-assembly',
      name: 'Quality test',
      width: options.width ?? 100,
      height: options.height ?? 100,
      stageWidth: 1280,
      stageHeight: 720,
      DOMParserClass: DOMParser,
    });
  } catch (error) {
    if (!(error instanceof SvgConversionError)) throw error;
    conversionError = error.message;
  }
  return analyzeSvgArtwork(source, {
    assembly,
    conversionError,
    width: options.width ?? 100,
    height: options.height ?? 100,
    DOMParserClass: DOMParser,
    XMLSerializerClass: XMLSerializer,
  });
}

test('SVG quality report counts editable components and flags visual risks', () => {
  const report = inspect(`
    <svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"
      viewBox="0 0 100 100">
      <rect id="outside" x="-10" y="10" width="20" height="20"/>
      <rect id="tiny" x="50" y="50" width="0.1" height="0.1"/>
    </svg>
  `);

  assert.equal(report.editableComponents, 2);
  assert.equal(report.nonEditableComponents, 0);
  assert.ok(report.findings.some((finding) => finding.code === 'off_canvas_component'));
  assert.ok(report.findings.some((finding) => finding.code === 'tiny_component'));
  assert.equal(report.valid, true);
});

test('unsupported SVG features are reported without claiming editability', () => {
  const report = inspect(`
    <svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"
      viewBox="0 0 100 100">
      <defs><filter id="shadow"/></defs>
      <rect id="body" x="10" y="10" width="40" height="50"/>
    </svg>
  `);

  assert.equal(report.editableComponents, 0);
  assert.ok(report.nonEditableComponents > 0);
  assert.ok(report.unsupportedElements.includes('defs'));
  assert.ok(report.findings.some((finding) => finding.code === 'conversion_unavailable'));
});

test('high overlap between sibling components is reported as an uncertain heuristic', () => {
  const report = inspect(`
    <svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"
      viewBox="0 0 100 100">
      <rect id="first" x="10" y="10" width="40" height="40"/>
      <rect id="second" x="14" y="10" width="40" height="40"/>
    </svg>
  `);

  assert.ok(report.findings.some((finding) => finding.code === 'possible_overlap'));
  assert.ok(report.findings.find((finding) => finding.code === 'possible_overlap').message.includes('may be intentional'));
});

test('safe repair preview removes empty or invisible elements and retains the source', () => {
  const source = `
    <svg xmlns="http://www.w3.org/2000/svg" width="100" height="100">
      <g id="empty"></g>
      <path id="blank" d=""/>
      <rect id="hidden" x="1" y="1" width="10" height="10" opacity="0"/>
      <rect id="visible" x="20" y="20" width="30" height="30"/>
    </svg>
  `;
  const report = inspect(source);

  assert.ok(report.repairPreview);
  assert.equal(report.valid, true);
  assert.ok(report.repairPreview.actions.length >= 3);
  assert.match(report.repairPreview.source, /viewBox="0 0 100 100"/);
  assert.doesNotMatch(report.repairPreview.source, /id="empty"|id="blank"|id="hidden"/);
  assert.match(report.repairPreview.source, /id="visible"/);
  assert.match(source, /id="hidden"/);
});

test('malformed viewBox is an error and is not repaired by guessing coordinates', () => {
  const report = inspect(`
    <svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"
      viewBox="0 0 NaN 100">
      <rect x="10" y="10" width="40" height="40"/>
    </svg>
  `);

  assert.equal(report.valid, false);
  assert.ok(report.findings.some((finding) => finding.code === 'invalid_viewbox'));
  assert.equal(report.repairPreview, null);
});

test('malformed path geometry is distinguished from unsupported features', () => {
  const report = inspect(`
    <svg xmlns="http://www.w3.org/2000/svg" width="100" height="100"
      viewBox="0 0 100 100">
      <path d="M 0 0 L"/>
    </svg>
  `);

  assert.equal(report.valid, false);
  assert.ok(report.findings.some((finding) => finding.code === 'malformed_path_geometry'));
});
