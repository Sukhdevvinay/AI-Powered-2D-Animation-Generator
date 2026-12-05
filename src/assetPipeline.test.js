// Verifies accepted artwork data formats and rejects malformed raster payloads,
// unsafe SVG features, and external SVG references.

// Import strict assertions from Node.js standard assertion library.
import assert from 'node:assert/strict';
// Import test runner functions from Node.js built-in test runner.
import test from 'node:test';
// Import asset validation functions to test from assetPipeline module.
import {
  // Function to decode and check base64 data URLs.
  decodeAssetSource,
  // Function to validate file signatures and formats.
  validateAssetSource,
  // Function to parse and sanitize SVG text.
  validateSvgSource,
// End of imports.
} from './assetPipeline.js';

// Helper function to encode raw SVG text into a standard base64 data URL string for testing.
function svgDataUrl(source) {
  // Convert source text to Buffer and then base64 string formatted with SVG data URL scheme.
  return `data:image/svg+xml;base64,${Buffer.from(source).toString('base64')}`;
// End of svgDataUrl helper.
}

// Unit test: Verify that valid SVG documents with standard namespaces and local #paint anchors pass without error.
test('SVG validation accepts common namespace and local artwork references', () => {
  // A clean, safe sample SVG string using a standard xmlns and a local gradient/pattern fill ('url(#paint)').
  const source =
    '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24"><path fill="url(#paint)" d="M0 0h24v24z"/></svg>';

  // Assert that validateSvgSource accepts this safe markup without throwing an error.
  assert.doesNotThrow(() => validateSvgSource(source));
  // Assert that validating the encoded data URL returns bytes matching the source byte length.
  assert.equal(validateAssetSource(svgDataUrl(source), 'image/svg+xml').length, Buffer.byteLength(source));
// End of unit test.
});

// Unit test: Verify that dangerous active elements (<script>) and external URLs in SVGs are rejected.
test('SVG validation rejects active elements and external references', () => {
  // Assert that embedded <script> tags throw an unsupported active content security error.
  assert.throws(
    // Test function attempting to validate unsafe SVG script.
    () =>
      // SVG containing an inline <script> tag.
      validateSvgSource(
        '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      ),
    // Expected error regex pattern.
    /unsupported active content/i,
  // End of assert.throws.
  );
  // Assert that external hyperlinks in <use href="..."> throw an unsupported active content error.
  assert.throws(
    // Test function attempting to validate SVG with external link.
    () =>
      // SVG referencing an external internet URL.
      validateSvgSource(
        '<svg xmlns="http://www.w3.org/2000/svg"><use href="https://example.com/art.svg#shape"/></svg>',
      ),
    // Expected error regex pattern.
    /unsupported active content/i,
  // End of assert.throws.
  );
// End of unit test.
});

// Unit test: Verify that invalid base64 characters and fake PNG bytes are caught and rejected.
test('asset data URLs validate base64 and raster signatures', () => {
  // Assert that non-base64 characters like '!' cause decodeAssetSource to throw an error.
  assert.throws(
    // Attempt to decode malformed base64 string.
    () => decodeAssetSource('data:image/png;base64,not-base64!', 'image/png'),
    // Expected error regex.
    /invalid base64/i,
  // End of assert.throws.
  );
  // Assert that a file claiming to be a PNG but lacking the PNG magic number signature is rejected.
  assert.throws(
    // Attempt to validate invalid PNG binary data.
    () =>
      // Pass encoded plain text "not a png" as PNG data.
      validateAssetSource(
        `data:image/png;base64,${Buffer.from('not a png').toString('base64')}`,
        'image/png',
      ),
    // Expected error regex.
    /not a valid PNG/i,
  // End of assert.throws.
  );
// End of unit test.
});
