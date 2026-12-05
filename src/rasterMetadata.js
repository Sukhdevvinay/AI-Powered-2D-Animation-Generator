const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
export const MAX_RASTER_ARTWORK_BYTES = 2 * 1024 * 1024;
const MAX_RASTER_DIMENSION = 8192;
const MAX_RASTER_PIXELS = 16_777_216;
const PNG_CRC_TABLE = new Uint32Array(256);

for (let index = 0; index < PNG_CRC_TABLE.length; index += 1) {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  PNG_CRC_TABLE[index] = value >>> 0;
}

function readUint32BE(bytes, offset) {
  return (
    (bytes[offset] * 0x1000000 +
      (bytes[offset + 1] << 16) +
      (bytes[offset + 2] << 8) +
      bytes[offset + 3]) >>>
    0
  );
}

function readUint32LE(bytes, offset) {
  return (
    (bytes[offset] +
      (bytes[offset + 1] << 8) +
      (bytes[offset + 2] << 16) +
      bytes[offset + 3] * 0x1000000) >>>
    0
  );
}

function readUint24LE(bytes, offset) {
  return bytes[offset] + (bytes[offset + 1] << 8) + (bytes[offset + 2] << 16);
}

function ascii(bytes, offset, length) {
  return String.fromCharCode(...bytes.subarray(offset, offset + length));
}

function pngChunkCrc(bytes, offset, length) {
  let crc = 0xffffffff;
  const end = offset + length;
  for (let index = offset; index < end; index += 1) {
    crc =
      PNG_CRC_TABLE[(crc ^ bytes[index]) & 0xff] ^
      (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function validateDimensions(width, height) {
  if (
    !Number.isInteger(width) ||
    !Number.isInteger(height) ||
    width < 1 ||
    height < 1
  ) {
    throw new Error('Raster artwork has invalid pixel dimensions.');
  }
  if (
    width > MAX_RASTER_DIMENSION ||
    height > MAX_RASTER_DIMENSION ||
    width * height > MAX_RASTER_PIXELS
  ) {
    throw new Error(
      `Raster artwork must be at most ${MAX_RASTER_DIMENSION}px per side and ${MAX_RASTER_PIXELS / 1_000_000} megapixels.`,
    );
  }
  return { width, height };
}

function inspectPng(bytes) {
  if (
    bytes.length < 45 ||
    !PNG_SIGNATURE.every((byte, index) => bytes[index] === byte)
  ) {
    throw new Error('Artwork data is not a valid PNG file.');
  }

  let offset = PNG_SIGNATURE.length;
  let width = 0;
  let height = 0;
  let colorType = -1;
  let sawHeader = false;
  let sawImageData = false;
  let sawEnd = false;
  let hasTransparency = false;
  while (offset + 12 <= bytes.length) {
    const dataLength = readUint32BE(bytes, offset);
    const chunkEnd = offset + 12 + dataLength;
    if (chunkEnd > bytes.length) {
      throw new Error('Artwork PNG contains a truncated chunk.');
    }
    const chunkType = ascii(bytes, offset + 4, 4);
    const dataOffset = offset + 8;
    const expectedCrc = readUint32BE(bytes, dataOffset + dataLength);
    const actualCrc = pngChunkCrc(bytes, offset + 4, dataLength + 4);
    if (expectedCrc !== actualCrc) {
      throw new Error('Artwork PNG contains a corrupt chunk checksum.');
    }

    if (!sawHeader && (chunkType !== 'IHDR' || dataLength !== 13)) {
      throw new Error('Artwork PNG must begin with a valid IHDR chunk.');
    }
    if (chunkType === 'IHDR') {
      if (sawHeader || offset !== PNG_SIGNATURE.length || dataLength !== 13) {
        throw new Error('Artwork PNG contains an invalid IHDR chunk.');
      }
      width = readUint32BE(bytes, dataOffset);
      height = readUint32BE(bytes, dataOffset + 4);
      const bitDepth = bytes[dataOffset + 8];
      colorType = bytes[dataOffset + 9];
      const validDepths = {
        0: [1, 2, 4, 8, 16],
        2: [8, 16],
        3: [1, 2, 4, 8],
        4: [8, 16],
        6: [8, 16],
      };
      if (
        !validDepths[colorType]?.includes(bitDepth) ||
        bytes[dataOffset + 10] !== 0 ||
        bytes[dataOffset + 11] !== 0 ||
        bytes[dataOffset + 12] > 1
      ) {
        throw new Error('Artwork PNG uses unsupported or invalid image parameters.');
      }
      validateDimensions(width, height);
      hasTransparency = colorType === 4 || colorType === 6;
      sawHeader = true;
    } else if (chunkType === 'IDAT') {
      if (!sawHeader || dataLength === 0) {
        throw new Error('Artwork PNG is missing valid image data.');
      }
      sawImageData = true;
    } else if (chunkType === 'tRNS') {
      if (!sawHeader || colorType === 4 || colorType === 6 || !dataLength) {
        throw new Error('Artwork PNG contains an invalid transparency chunk.');
      }
      hasTransparency = true;
    } else if (chunkType === 'IEND') {
      if (dataLength !== 0 || !sawImageData || chunkEnd !== bytes.length) {
        throw new Error('Artwork PNG has an invalid or incomplete end chunk.');
      }
      sawEnd = true;
      break;
    } else if (!sawHeader) {
      throw new Error('Artwork PNG has an invalid chunk order.');
    }
    offset = chunkEnd;
  }

  if (!sawHeader || !sawImageData || !sawEnd) {
    throw new Error('Artwork PNG is incomplete.');
  }
  return {
    format: 'png',
    ...validateDimensions(width, height),
    hasTransparency,
    isAnimated: false,
  };
}

function inspectWebp(bytes) {
  if (
    bytes.length < 20 ||
    ascii(bytes, 0, 4) !== 'RIFF' ||
    ascii(bytes, 8, 4) !== 'WEBP' ||
    readUint32LE(bytes, 4) + 8 !== bytes.length
  ) {
    throw new Error('Artwork data is not a valid WebP file.');
  }

  let offset = 12;
  let width = 0;
  let height = 0;
  let imageChunkCount = 0;
  let animationFrameCount = 0;
  let isAnimated = false;
  let hasTransparency = false;
  let hasExtendedHeader = false;
  while (offset + 8 <= bytes.length) {
    const chunkType = ascii(bytes, offset, 4);
    const dataLength = readUint32LE(bytes, offset + 4);
    const dataOffset = offset + 8;
    const paddedLength = dataLength + (dataLength % 2);
    if (dataOffset + paddedLength > bytes.length) {
      throw new Error('Artwork WebP contains a truncated chunk.');
    }
    if (
      dataLength % 2 &&
      bytes[dataOffset + dataLength] !== 0
    ) {
      throw new Error('Artwork WebP contains an invalid chunk padding byte.');
    }
    if (chunkType === 'VP8X') {
      if (hasExtendedHeader || offset !== 12 || dataLength !== 10) {
        throw new Error('Artwork WebP contains an invalid VP8X chunk.');
      }
      const flags = bytes[dataOffset];
      if (flags & 0xc1) {
        throw new Error('Artwork WebP contains unsupported VP8X flags.');
      }
      width = readUint24LE(bytes, dataOffset + 4) + 1;
      height = readUint24LE(bytes, dataOffset + 7) + 1;
      hasTransparency = Boolean(flags & 0x10);
      hasExtendedHeader = true;
    } else if (chunkType === 'VP8L') {
      if (dataLength < 5 || bytes[dataOffset] !== 0x2f) {
        throw new Error('Artwork WebP contains an invalid lossless image chunk.');
      }
      const imageHeader = readUint32LE(bytes, dataOffset + 1);
      if (imageHeader >>> 29) {
        throw new Error('Artwork WebP uses an unsupported lossless format version.');
      }
      const imageWidth = (imageHeader & 0x3fff) + 1;
      const imageHeight = ((imageHeader >>> 14) & 0x3fff) + 1;
      if (!hasExtendedHeader) {
        width = imageWidth;
        height = imageHeight;
      }
      hasTransparency ||= Boolean(imageHeader & 0x10000000);
      imageChunkCount += 1;
    } else if (chunkType === 'VP8 ') {
      if (
        dataLength < 10 ||
        bytes[dataOffset + 3] !== 0x9d ||
        bytes[dataOffset + 4] !== 0x01 ||
        bytes[dataOffset + 5] !== 0x2a
      ) {
        throw new Error('Artwork WebP contains an invalid lossy image chunk.');
      }
      if (!hasExtendedHeader) {
        width = (bytes[dataOffset + 6] | (bytes[dataOffset + 7] << 8)) & 0x3fff;
        height = (bytes[dataOffset + 8] | (bytes[dataOffset + 9] << 8)) & 0x3fff;
      }
      imageChunkCount += 1;
    } else if (chunkType === 'ALPH') {
      hasTransparency = true;
    } else if (chunkType === 'ANIM') {
      isAnimated = true;
    } else if (chunkType === 'ANMF') {
      if (dataLength < 16) {
        throw new Error('Artwork WebP contains an invalid animation frame.');
      }
      isAnimated = true;
      animationFrameCount += 1;
    }
    offset = dataOffset + paddedLength;
  }

  if (
    offset !== bytes.length ||
    (isAnimated
      ? !hasExtendedHeader || animationFrameCount === 0 || imageChunkCount !== 0
      : imageChunkCount !== 1)
  ) {
    throw new Error('Artwork WebP is incomplete or contains unsupported image data.');
  }
  return {
    format: 'webp',
    ...validateDimensions(width, height),
    hasTransparency,
    isAnimated,
  };
}

export function inspectRasterArtwork(bytes, mimeType) {
  if (!(bytes instanceof Uint8Array)) {
    throw new Error('Raster artwork must be supplied as binary image data.');
  }
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_RASTER_ARTWORK_BYTES) {
    throw new Error('Raster artwork must be between 1 byte and 2 MB.');
  }
  let metadata;
  if (mimeType === 'image/png') {
    metadata = inspectPng(bytes);
  } else if (mimeType === 'image/webp') {
    metadata = inspectWebp(bytes);
  } else {
    throw new Error('Only PNG and WebP raster artwork is supported.');
  }
  return {
    ...metadata,
    byteLength: bytes.byteLength,
    megapixels: Number(((metadata.width * metadata.height) / 1_000_000).toFixed(2)),
  };
}