import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import {
  inspectRasterArtwork,
  MAX_RASTER_ARTWORK_BYTES,
} from './rasterMetadata.js';

function crc32(bytes) {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, crc]);
}

function pngFixture({ width = 2, height = 3, transparent = true } = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = transparent ? 6 : 2;
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);
  const channels = transparent ? 4 : 3;
  const scanlines = Buffer.alloc(height * (1 + width * channels));
  return Buffer.concat([
    signature,
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(scanlines)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function webpChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const length = Buffer.alloc(4);
  length.writeUInt32LE(data.length);
  return Buffer.concat([
    typeBytes,
    length,
    data,
    data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0),
  ]);
}

function webpFixture({ width = 2, height = 3, transparent = true } = {}) {
  const extendedHeader = Buffer.alloc(10);
  extendedHeader[0] = transparent ? 0x10 : 0;
  const widthMinusOne = width - 1;
  const heightMinusOne = height - 1;
  extendedHeader[4] = widthMinusOne & 0xff;
  extendedHeader[5] = (widthMinusOne >>> 8) & 0xff;
  extendedHeader[6] = (widthMinusOne >>> 16) & 0xff;
  extendedHeader[7] = heightMinusOne & 0xff;
  extendedHeader[8] = (heightMinusOne >>> 8) & 0xff;
  extendedHeader[9] = (heightMinusOne >>> 16) & 0xff;
  const imageHeader = Buffer.alloc(5);
  imageHeader[0] = 0x2f;
  imageHeader.writeUInt32LE(
    widthMinusOne | (heightMinusOne << 14) | (transparent ? 0x10000000 : 0),
    1,
  );
  const chunks = Buffer.concat([
    webpChunk('VP8X', extendedHeader),
    webpChunk('VP8L', imageHeader),
  ]);
  const riffHeader = Buffer.alloc(12);
  riffHeader.write('RIFF', 0);
  riffHeader.writeUInt32LE(4 + chunks.length, 4);
  riffHeader.write('WEBP', 8);
  return Buffer.concat([riffHeader, chunks]);
}

test('raster metadata validates PNG structure and reports dimensions and transparency', () => {
  const bytes = pngFixture();
  assert.deepEqual(inspectRasterArtwork(bytes, 'image/png'), {
    format: 'png',
    width: 2,
    height: 3,
    hasTransparency: true,
    isAnimated: false,
    byteLength: bytes.length,
    megapixels: 0,
  });
  assert.equal(
    inspectRasterArtwork(pngFixture({ transparent: false }), 'image/png')
      .hasTransparency,
    false,
  );
});

test('raster metadata validates WebP dimensions and alpha flags', () => {
  const bytes = webpFixture();
  const metadata = inspectRasterArtwork(bytes, 'image/webp');
  assert.equal(metadata.format, 'webp');
  assert.equal(metadata.width, 2);
  assert.equal(metadata.height, 3);
  assert.equal(metadata.hasTransparency, true);
  assert.equal(metadata.isAnimated, false);
  assert.equal(
    inspectRasterArtwork(
      webpFixture({ transparent: false }),
      'image/webp',
    ).hasTransparency,
    false,
  );
});

test('raster metadata rejects malformed signatures, checksums, and truncated data', () => {
  assert.throws(
    () => inspectRasterArtwork(Buffer.from('not an image'), 'image/png'),
    /not a valid PNG/i,
  );
  const corrupted = pngFixture();
  corrupted[corrupted.length - 5] ^= 0xff;
  assert.throws(
    () => inspectRasterArtwork(corrupted, 'image/png'),
    /checksum/i,
  );
  assert.throws(
    () => inspectRasterArtwork(webpFixture().subarray(0, 20), 'image/webp'),
    /not a valid WebP/i,
  );
});

test('raster metadata enforces supported MIME types, byte limits, and dimensions', () => {
  assert.throws(
    () => inspectRasterArtwork(pngFixture(), 'image/jpeg'),
    /only PNG and WebP/i,
  );
  assert.throws(
    () =>
      inspectRasterArtwork(
        Buffer.alloc(MAX_RASTER_ARTWORK_BYTES + 1),
        'image/png',
      ),
    /between 1 byte and 2 MB/i,
  );
  assert.throws(
    () => inspectRasterArtwork(pngFixture({ width: 8193 }), 'image/png'),
    /at most 8192px per side/i,
  );
});
