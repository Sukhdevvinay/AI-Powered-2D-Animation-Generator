import assert from 'node:assert/strict';
import test from 'node:test';
import { deflateSync } from 'node:zlib';
import {
  createArtworkGenerationHandler,
  generateArtwork,
} from './artworkGenerator.js';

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
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])));
  return Buffer.concat([length, typeBytes, data, checksum]);
}

function pngFixture({
  width = 2,
  height = 3,
  transparent = true,
  compressedData,
} = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = transparent ? 6 : 2;
  const channels = transparent ? 4 : 3;
  const scanlines = Buffer.alloc(height * (1 + width * channels));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', compressedData ?? deflateSync(scanlines)),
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
  extendedHeader.writeUIntLE(width - 1, 4, 3);
  extendedHeader.writeUIntLE(height - 1, 7, 3);
  const imageHeader = Buffer.alloc(6);
  imageHeader[0] = 0x2f;
  imageHeader.writeUInt32LE(
    width - 1 |
      ((height - 1) << 14) |
      (transparent ? 0x10000000 : 0),
    1,
  );
  const chunks = Buffer.concat([
    webpChunk('VP8X', extendedHeader),
    webpChunk('VP8L', imageHeader),
  ]);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0);
  header.writeUInt32LE(4 + chunks.length, 4);
  header.write('WEBP', 8);
  return Buffer.concat([header, chunks]);
}

function providerResponse(content, options = {}) {
  return {
    ok: options.ok ?? true,
    status: options.status ?? 200,
    json: async () => ({
      choices: [{ message: { content: JSON.stringify(content) } }],
    }),
  };
}

function imageProviderResponse(bytes, format, options = {}) {
  return {
    ok: options.ok ?? true,
    status: options.status ?? 200,
    json: async () => ({
      output_format: options.outputFormat ?? format,
      data: [{ b64_json: bytes.toString('base64') }],
    }),
  };
}

const sampleArtwork = {
  name: 'Blue Bot',
  description: 'A small blue robot with two articulated arms.',
  svg: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><g id="body"><rect id="torso" x="30" y="25" width="40" height="55" fill="#2266aa"/></g></svg>',
  limitations: [],
};

test('artwork generation uses server credentials and requests SVG-only structured output', async () => {
  let captured;
  const result = await generateArtwork(
    { prompt: 'A small blue robot with two articulated arms.' },
    {
      provider: 'openrouter',
      apiKey: 'server-only-key',
      model: 'test/art-model',
      fetchImpl: async (url, options) => {
        captured = { url, options };
        return providerResponse(sampleArtwork);
      },
    },
  );

  assert.equal(result.name, sampleArtwork.name);
  assert.equal(result.svg, sampleArtwork.svg);
  assert.equal(captured.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(captured.options.headers.Authorization, 'Bearer server-only-key');
  const body = JSON.parse(captured.options.body);
  assert.equal(body.model, 'test/art-model');
  assert.deepEqual(body.response_format, { type: 'json_object' });
  assert.deepEqual(body.provider, { require_parameters: true });
  assert.match(body.messages[0].content, /only SVG elements/);
  assert.equal(body.messages[1].content, 'A small blue robot with two articulated arms.');
});

test('raster generation supports PNG and WebP through the OpenAI image adapter', async () => {
  for (const [format, bytes] of [
    ['png', pngFixture()],
    ['webp', webpFixture()],
  ]) {
    let captured;
    const result = await generateArtwork(
      { prompt: 'A blue robot with expressive eyes.', format },
      {
        apiKey: 'server-only-key',
        imageModel: 'test/image-model',
        fetchImpl: async (url, options) => {
          captured = { url, options };
          return imageProviderResponse(bytes, format);
        },
      },
    );

    assert.equal(result.format, format);
    assert.equal(result.mimeType, `image/${format}`);
    assert.equal(result.width, 2);
    assert.equal(result.height, 3);
    assert.equal(result.hasTransparency, true);
    assert.match(result.limitations[0], /one image object/i);
    assert.equal(captured.url, 'https://api.openai.com/v1/images/generations');
    assert.equal(captured.options.headers.Authorization, 'Bearer server-only-key');
    const body = JSON.parse(captured.options.body);
    assert.equal(body.model, 'test/image-model');
    assert.equal(body.output_format, format);
    assert.equal(body.background, 'transparent');
    assert.equal(body.prompt.includes('A blue robot with expressive eyes.'), true);
  }
});

test('raster generation rejects unsupported formats, providers, and missing credentials', async () => {
  await assert.rejects(
    generateArtwork({ prompt: 'An object.', format: 'jpeg' }, { apiKey: 'test-key' }),
    /must be SVG, PNG, or WebP/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'An object.', format: 'png' },
      { rasterProvider: 'openrouter', apiKey: 'test-key' },
    ),
    /not supported by provider "openrouter"/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'An object.', format: 'png' },
      { rasterProvider: 'openai' },
    ),
    /set OPENAI_API_KEY/i,
  );
});

test('raster generation reports provider failures and rejects malformed base64', async () => {
  await assert.rejects(
    generateArtwork(
      { prompt: 'A generated object.', format: 'png' },
      {
        apiKey: 'test-key',
        fetchImpl: async () => imageProviderResponse(null, 'png', { ok: false, status: 429 }),
      },
    ),
    /rate-limited.*HTTP 429/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'A generated object.', format: 'png' },
      {
        apiKey: 'test-key',
        fetchImpl: async () => ({
          ok: true,
          status: 200,
          json: async () => ({
            output_format: 'png',
            data: [{ b64_json: 'not-base64' }],
          }),
        }),
      },
    ),
    /invalid or oversized image data/i,
  );
});

test('raster generation rejects mismatched formats, corrupted bytes, and oversized output', async () => {
  await assert.rejects(
    generateArtwork(
      { prompt: 'An object.', format: 'png' },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          imageProviderResponse(pngFixture(), 'png', { outputFormat: 'webp' }),
      },
    ),
    /unexpected artwork format/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'An object.', format: 'png' },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          imageProviderResponse(Buffer.from('not a PNG'), 'png'),
      },
    ),
    /invalid PNG artwork/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'An object.', format: 'png' },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          imageProviderResponse(
            pngFixture({ compressedData: Buffer.from([1, 2, 3]) }),
            'png',
          ),
      },
    ),
    /corrupt PNG image data/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'An object.', format: 'png' },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          imageProviderResponse(pngFixture({ width: 8193 }), 'png'),
      },
    ),
    /at most 8192px per side/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'An object.', format: 'webp' },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          imageProviderResponse(Buffer.alloc(2 * 1024 * 1024 + 1), 'webp'),
      },
    ),
    /between 1 byte and 2 MB/i,
  );
});

test('artwork generation rejects malformed provider output and oversized SVG', async () => {
  await assert.rejects(
    generateArtwork(
      { prompt: 'An unfamiliar object.' },
      {
        apiKey: 'test-key',
        fetchImpl: async () => providerResponse({ ...sampleArtwork, extra: true }),
      },
    ),
    /invalid response shape/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'An unfamiliar object.' },
      {
        apiKey: 'test-key',
        fetchImpl: async () =>
          providerResponse({ ...sampleArtwork, svg: 'x'.repeat(1024 * 1024 + 1) }),
      },
    ),
    /under 1 MB/i,
  );
});

test('artwork generation reports missing credentials and provider failures', async () => {
  await assert.rejects(
    generateArtwork({ prompt: 'A custom bicycle.' }, { provider: 'openai' }),
    /set OPENAI_API_KEY/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'A custom bicycle.' },
      {
        provider: 'openai',
        apiKey: 'test-key',
        fetchImpl: async () => providerResponse(null, { ok: false, status: 401 }),
      },
    ),
    /rejected the server API key/i,
  );
  await assert.rejects(
    generateArtwork(
      { prompt: 'A custom bicycle.' },
      {
        provider: 'openrouter',
        apiKey: 'test-key',
        fetchImpl: async () => providerResponse(null, { ok: false, status: 429 }),
      },
    ),
    /rate-limited.*retry later/i,
  );
});

test('artwork endpoint validates method and returns a generated proposal', async () => {
  const createRequest = (value) => ({
    method: 'POST',
    async *[Symbol.asyncIterator]() {
      yield Buffer.from(JSON.stringify(value));
    },
  });
  const createResponse = () => ({
    writableEnded: false,
    destroyed: false,
    headers: {},
    on() {},
    setHeader(name, value) {
      this.headers[name] = value;
    },
    end(body) {
      this.writableEnded = true;
      this.body = body;
    },
  });
  const handler = createArtworkGenerationHandler({
    apiKey: 'test-key',
    fetchImpl: async () => providerResponse(sampleArtwork),
  });

  const getResponse = createResponse();
  await handler({ method: 'GET' }, getResponse);
  assert.equal(getResponse.statusCode, 405);
  assert.equal(getResponse.headers.Allow, 'POST');

  const postResponse = createResponse();
  await handler(createRequest({ prompt: 'A small blue robot.' }), postResponse);
  assert.equal(postResponse.statusCode, 200);
  assert.equal(JSON.parse(postResponse.body).artwork.name, 'Blue Bot');
});
