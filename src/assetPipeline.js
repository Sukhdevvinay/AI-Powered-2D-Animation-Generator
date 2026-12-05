// Imports supported artwork as embedded data, enforces project/file size limits,
// and validates raster signatures and SVG content before assets enter a project.

// Maximum allowed size for a single artwork file (2 Megabytes in bytes: 2 * 1024 * 1024).
export const MAX_ARTWORK_BYTES = 2 * 1024 * 1024;
// Maximum number of image/vector assets allowed in a single project.
export const MAX_PROJECT_ASSETS = 100;
// Maximum total size of all assets combined in a single project (8 Megabytes in bytes).
export const MAX_TOTAL_ARTWORK_BYTES = 8 * 1024 * 1024;
// Dictionary mapping permitted file extensions to their corresponding standard MIME types.
export const SUPPORTED_ARTWORK_TYPES = {
  // Portable Network Graphics format.
  '.png': 'image/png',
  // WebP modern compressed image format.
  '.webp': 'image/webp',
  // Scalable Vector Graphics XML format.
  '.svg': 'image/svg+xml',
// End of supported artwork types map.
};

// Helper function to decode a base64 string into a raw Uint8Array byte array.
function base64ToBytes(value) {
  // Check if standard browser atob (ASCII-to-binary) function is available.
  if (typeof atob === 'function') {
    // Decode base64 string into binary string.
    const decoded = atob(value);
    // Convert binary string characters into an array of 8-bit unsigned integers.
    return Uint8Array.from(decoded, (character) => character.charCodeAt(0));
  // End of atob check.
  }
  // Throw error if running in an environment without base64 decoding support.
  throw new Error('This environment cannot decode embedded artwork data.');
// End of base64ToBytes function.
}

// Helper function to convert raw byte array into a base64 encoded string safely in chunks.
function bytesToBase64(bytes) {
  // Initialize empty string accumulator for binary representation.
  let binary = '';
  // Process the byte array in chunks of 32,768 (0x8000) bytes to prevent call stack overflow with String.fromCharCode.
  for (let index = 0; index < bytes.length; index += 0x8000) {
    // Append converted characters from current byte slice to binary string.
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  // End of chunk loop.
  }
  // Convert binary string to base64 using btoa.
  return btoa(binary);
// End of bytesToBase64 function.
}

// Function to calculate exact byte size of decoded binary data from a data URL string.
export function getAssetByteLength(dataUrl) {
  // If dataUrl is not a string, return 0 bytes.
  if (typeof dataUrl !== 'string') return 0;
  // Locate the comma separator between metadata prefix ('data:...;base64,') and the payload.
  const separator = dataUrl.indexOf(',');
  // If no comma found, it is not a valid data URL, return 0 bytes.
  if (separator < 0) return 0;
  // Extract just the base64-encoded payload portion.
  const payload = dataUrl.slice(separator + 1);
  // Calculate base64 padding count ('==' is 2 padding bytes, '=' is 1 padding byte, otherwise 0).
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  // Formula: every 4 base64 characters represent 3 bytes; subtract padding bytes to get exact length.
  return Math.floor((payload.length * 3) / 4) - padding;
// End of getAssetByteLength function.
}

// Function to extract and decode raw bytes from a base64 data URL while verifying its MIME type.
export function decodeAssetSource(dataUrl, mimeType) {
  // Expected data URL prefix (e.g., 'data:image/png;base64,').
  const prefix = `data:${mimeType};base64,`;
  // Check that input is a string starting with the expected prefix.
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith(prefix)) {
    // Throw error if format does not match.
    throw new Error(`Artwork data must be a base64 ${mimeType} data URL.`);
  // End of prefix check.
  }
  // Strip prefix to extract pure base64 payload.
  const payload = dataUrl.slice(prefix.length);
  // Regex check ensuring payload contains only valid base64 characters (A-Z, a-z, 0-9, +, /, and padding =).
  if (!payload || !/^[A-Za-z0-9+/]*={0,2}$/.test(payload)) {
    // Throw error if invalid characters are detected.
    throw new Error('Artwork data contains invalid base64.');
  // End of regex check.
  }
  // Decode base64 payload into raw binary bytes.
  const bytes = base64ToBytes(payload);
  // Check that file size does not exceed single artwork size limit.
  if (bytes.length > MAX_ARTWORK_BYTES) {
    // Throw error if file is over 2MB.
    throw new Error('Artwork files must be 2 MB or smaller.');
  // End of file size check.
  }
  // Return the decoded byte array.
  return bytes;
// End of decodeAssetSource function.
}

// Function to sanitize and validate SVG vector content against security risks (XSS, scripts, external resources).
export function validateSvgSource(source) {
  // Validate that source is text containing an opening <svg> tag.
  if (typeof source !== 'string' || !/<svg(?:\s|>)/i.test(source)) {
    // Throw error if not valid SVG document text.
    throw new Error('The vector artwork is not a valid SVG document.');
  // End of basic SVG check.
  }
  // Temporarily strip standard harmless W3C SVG namespace declarations so regexes don't false-positive on 'http://'.
  const sourceWithoutNamespaces = source.replace(
    // Match standard W3C xmlns attributes for svg and xlink.
    /\sxmlns(?::\w+)?\s*=\s*["']https?:\/\/www\.w3\.org\/(?:2000\/svg|1999\/xlink)["']/gi,
    // Replace with empty string.
    '',
  // End of replace.
  );
  // Security checks: reject scripts, external URLs, event handlers, animations, or embedding tags.
  if (
    // Check for dangerous elements like script, foreignObject, iframe, embed, or animation tags.
    /<!DOCTYPE|<!ENTITY|<(?:script|foreignObject|iframe|object|embed|image|audio|video|animate|animateTransform|set)\b/i.test(
      sourceWithoutNamespaces,
    ) ||
    // Check for inline JavaScript event handlers (e.g. onload, onclick, onerror).
    /\bon[a-z]+\s*=/i.test(sourceWithoutNamespaces) ||
    // Check for risky URI schemes like javascript:, vbscript:, http:, or data:.
    /(?:javascript|vbscript|https?|file|data):/i.test(sourceWithoutNamespaces) ||
    // Check for CSS url() loading external web assets (other than local fragment # anchors).
    /url\(\s*["']?(?!#)/i.test(sourceWithoutNamespaces) ||
    // Check for CSS @import statements that fetch external stylesheets.
    /@import\b/i.test(sourceWithoutNamespaces) ||
    // Check for external href links.
    /(?:href|xlink:href)\s*=\s*["'](?!#)/i.test(sourceWithoutNamespaces)
  // End of security check conditions.
  ) {
    // Throw error if unsafe content is detected.
    throw new Error(
      // Error message describing disallowed content.
      'SVG artwork contains scripts, external references, or unsupported active content.',
    // End of Error constructor.
    );
  // End of security check.
  }
  // If in a browser environment with DOMParser, parse XML to guarantee well-formed markup.
  if (typeof DOMParser !== 'undefined') {
    // Parse XML string into an XML DOM document.
    const document = new DOMParser().parseFromString(source, 'image/svg+xml');
    // Check if parser reported XML syntax errors or if root tag is not svg.
    if (
      // XML parsing error node created by browser.
      document.querySelector('parsererror') ||
      // Root element must be 'svg'.
      document.documentElement.localName !== 'svg'
    // End of XML check condition.
    ) {
      // Throw error if XML is malformed.
      throw new Error('The vector artwork is not well-formed SVG.');
    // End of XML error handling.
    }
  // End of DOMParser check.
  }
  // Return the validated SVG source text.
  return source;
// End of validateSvgSource function.
}

// Function to validate binary asset data and verify magic numbers / signatures according to MIME type.
export function validateAssetSource(dataUrl, mimeType) {
  // Extract and decode base64 bytes from the data URL.
  const bytes = decodeAssetSource(dataUrl, mimeType);
  // Validate SVG text content.
  if (mimeType === 'image/svg+xml') {
    // Decode UTF-8 text from bytes and validate SVG security and syntax.
    validateSvgSource(new TextDecoder().decode(bytes));
  // Validate PNG image signature (magic number: 89 50 4E 47 0D 0A 1A 0A).
  } else if (
    // Check if MIME type is PNG.
    mimeType === 'image/png' &&
    // Compare first 8 bytes against standard PNG header signature bytes.
    ![0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every(
      // Compare each byte with expected magic byte.
      (byte, index) => bytes[index] === byte,
    // End of every.
    )
  // PNG condition.
  ) {
    // Throw error if PNG magic bytes do not match.
    throw new Error('Artwork data is not a valid PNG file.');
  // Validate WebP image signature (starts with 'RIFF' and contains 'WEBP' at bytes 8-12).
  } else if (
    // Check if MIME type is WebP.
    mimeType === 'image/webp' &&
    // Check that length is at least 12 bytes and has RIFF ... WEBP headers.
    (bytes.length < 12 ||
      // Bytes 0-3 must spell 'RIFF'.
      String.fromCharCode(...bytes.subarray(0, 4)) !== 'RIFF' ||
      // Bytes 8-11 must spell 'WEBP'.
      String.fromCharCode(...bytes.subarray(8, 12)) !== 'WEBP')
  // WebP condition.
  ) {
    // Throw error if WebP magic signature does not match.
    throw new Error('Artwork data is not a valid WebP file.');
  // End of format checks.
  }
  // Return the verified raw byte array.
  return bytes;
// End of validateAssetSource function.
}

// Helper function to read a browser File or Blob object as a base64 Data URL string using FileReader.
function readFileAsDataUrl(file) {
  // Wrap asynchronous FileReader in a Promise.
  return new Promise((resolve, reject) => {
    // Create new FileReader instance.
    const reader = new FileReader();
    // Reject promise if file read fails.
    reader.onerror = () => reject(new Error(`Could not read "${file.name}".`));
    // Resolve when reading completes successfully.
    reader.onload = () => {
      // Ensure the result is a string.
      if (typeof reader.result !== 'string') {
        // Reject if result is not a string.
        reject(new Error(`Could not read "${file.name}" as artwork data.`));
      // Otherwise resolve with data URL string.
      } else {
        // Resolve with result.
        resolve(reader.result);
      // End of result check.
      }
    // End of onload.
    };
    // Initiate asynchronous read as Data URL.
    reader.readAsDataURL(file);
  // End of Promise executor.
  });
// End of readFileAsDataUrl function.
}

// Helper function to convert raw SVG text into a base64 data URL string.
function svgToDataUrl(source) {
  // Encode SVG text string into UTF-8 bytes.
  const bytes = new TextEncoder().encode(source);
  // Return data URL with image/svg+xml MIME type and base64 encoded bytes.
  return `data:image/svg+xml;base64,${bytesToBase64(bytes)}`;
// End of svgToDataUrl function.
}

// Helper function to load an image in the browser and read its natural pixel width and height.
function readImageDimensions(dataUrl) {
  // Wrap asynchronous image loading in a Promise.
  return new Promise((resolve, reject) => {
    // Create new HTML Image element.
    const image = new Image();
    // Handle image load success event.
    image.onload = () => {
      // Validate that image has valid non-zero natural dimensions.
      if (!image.naturalWidth || !image.naturalHeight) {
        // Reject if dimensions are missing or 0.
        reject(new Error('Artwork has invalid image dimensions.'));
        // Exit handler.
        return;
      // End of dimensions check.
      }
      // Resolve promise with width and height in pixels.
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    // End of onload.
    };
    // Reject promise if image fails to decode or load.
    image.onerror = () => reject(new Error('The selected artwork could not be decoded.'));
    // Set image source to the data URL to start loading.
    image.src = dataUrl;
  // End of Promise executor.
  });
// End of readImageDimensions function.
}

// Main function to import, validate, sanitize, and extract metadata from an uploaded artwork file.
export async function importArtworkFile(file, id) {
  // Validate that input file is a Blob/File instance and has a filename string.
  if (!(file instanceof Blob) || typeof file.name !== 'string') {
    // Throw error if invalid file argument.
    throw new Error('Choose a PNG, WebP, or SVG artwork file.');
  // End of file instance check.
  }
  // Validate file size is greater than 0 and within single file size limit.
  if (file.size <= 0 || file.size > MAX_ARTWORK_BYTES) {
    // Throw error if size is outside valid range.
    throw new Error('Artwork files must be between 1 byte and 2 MB.');
  // End of size check.
  }
  // Extract file extension in lowercase (e.g., '.png', '.svg').
  const extension = `.${file.name.split('.').pop()?.toLowerCase()}`;
  // Look up expected MIME type for this extension.
  const expectedType = SUPPORTED_ARTWORK_TYPES[extension];
  // Reject if extension is not in supported types list.
  if (!expectedType) {
    // Throw error for unsupported file extensions.
    throw new Error('Only PNG, WebP, and SVG artwork files are supported.');
  // End of extension check.
  }
  // If browser provided a MIME type on the file, verify it matches the extension's expected MIME type.
  if (file.type && file.type !== expectedType) {
    // Throw error if extension and MIME type contradict each other.
    throw new Error(`The selected file extension does not match ${file.type}.`);
  // End of MIME type check.
  }

  // Declare variable to hold data URL string.
  let dataUrl;
  // Handle SVG vector files separately to sanitize XML content before converting to data URL.
  if (expectedType === 'image/svg+xml') {
    // Read text, validate against security threats, and encode into data URL.
    const source = validateSvgSource(await file.text());
    // Convert clean SVG to data URL.
    dataUrl = svgToDataUrl(source);
  // For raster images (PNG, WebP), read directly as data URL.
  } else {
    // Read raster file into base64 data URL.
    dataUrl = await readFileAsDataUrl(file);
  // End of file type handling.
  }
  // Validate raw binary signature and get decoded byte array.
  const bytes = validateAssetSource(dataUrl, expectedType);
  // Read pixel width and height of the image.
  const dimensions = await readImageDimensions(dataUrl);
  // Return completed asset record object ready to be added to project metadata.
  return {
    // Unique identifier for this asset.
    id,
    // File name truncated to a maximum of 160 characters.
    name: file.name.slice(0, 160),
    // MIME type string (e.g., 'image/png').
    mimeType: expectedType,
    // Kind: 'vector' for SVG, 'raster' for bitmap PNG/WebP.
    kind: expectedType === 'image/svg+xml' ? 'vector' : 'raster',
    // Category classification for search and organization.
    category: 'illustration',
    // Search tags array (initially empty).
    tags: [],
    // Anchor origin point normalized (0.5, 0.5 centers anchor in the middle of image).
    origin: { x: 0.5, y: 0.5 },
    // Array of editable sub-parts (empty for flat artwork).
    editableParts: [],
    // The complete embedded base64 data URL.
    dataUrl,
    // Size of the raw binary image in bytes.
    byteLength: bytes.length,
    // Spread in width and height pixel dimensions.
    ...dimensions,
  // End of asset record object.
  };
// End of importArtworkFile function.
}
