import { inflateSync } from 'node:zlib';
import {
  DEFAULT_MODEL,
  OPENROUTER_DEFAULT_MODEL,
} from './aiPlanner.js';
import {
  inspectRasterArtwork,
  MAX_RASTER_ARTWORK_BYTES,
} from '../src/rasterMetadata.js';

const MAX_PROMPT_LENGTH = 4000;
const MAX_SVG_LENGTH = 1024 * 1024;
const MAX_REQUEST_BYTES = 16 * 1024;
const DEFAULT_IMAGE_MODEL = 'gpt-image-2.5-sunburst';
const RASTER_LIMITATIONS = [
  'Raster artwork is one image object; its pixels are not individually editable.',
];

const ARTWORK_SYSTEM_PROMPT = [
  'Create original artwork from the user description. Do not copy named copyrighted characters, logos, or a living artist’s exact style; offer an original high-level alternative when requested.',
  'Return exactly one JSON object with fields: name (short string), description (one concise sentence), svg (one complete SVG source string), and limitations (array of strings).',
  'Generate one self-contained SVG suitable for an animation editor, with width and height and a viewBox. Prefer clear, separate SVG groups and elements for visually distinct editable parts. Use stable descriptive IDs on groups and shapes.',
  'Use only SVG elements svg, g, rect, circle, ellipse, line, polyline, polygon, and path. Use only simple solid colors, opacity, stroke, and supported transforms. Do not use text, defs, filters, masks, gradients, clipping, CSS, external resources, data URLs, scripts, or animation.',
  'Keep the SVG concise (under 1 MB), geometry inside the viewBox, and output faithful to the prompt. Do not include markdown fences or commentary. State any unmet requirements in limitations.',
].join('\n');

function createHttpError(message, statusCode) {
  const error = new Error(message);
  error.statusCode = statusCode;
  return error;
}

function parseJsonContent(content) {
  const normalized = content
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(normalized);
}

function validateArtworkResponse(value) {
  if (
    !value ||
    typeof value !== 'object' ||
    Array.isArray(value) ||
    Object.keys(value).some(
      (key) => !['name', 'description', 'svg', 'limitations'].includes(key),
    )
  ) {
    throw createHttpError('The artwork model returned an invalid response shape.', 502);
  }
  if (
    typeof value.name !== 'string' ||
    !value.name.trim() ||
    value.name.length > 100
  ) {
    throw createHttpError('The artwork model returned an invalid asset name.', 502);
  }
  if (
    typeof value.description !== 'string' ||
    !value.description.trim() ||
    value.description.length > 600
  ) {
    throw createHttpError('The artwork model returned an invalid description.', 502);
  }
  if (
    typeof value.svg !== 'string' ||
    !value.svg.trim() ||
    Buffer.byteLength(value.svg, 'utf8') > MAX_SVG_LENGTH
  ) {
    throw createHttpError('The artwork model must return SVG under 1 MB.', 502);
  }
  if (
    !Array.isArray(value.limitations) ||
    value.limitations.length > 20 ||
    value.limitations.some(
      (item) => typeof item !== 'string' || !item.trim() || item.length > 300,
    )
  ) {
    throw createHttpError('The artwork model returned invalid limitations.', 502);
  }
  return {
    name: value.name.trim(),
    description: value.description.trim(),
    format: 'svg',
    svg: value.svg,
    limitations: value.limitations.map((item) => item.trim()),
  };
}

function validateRasterFormat(format) {
  if (format !== 'png' && format !== 'webp') {
    throw createHttpError('Artwork format must be SVG, PNG, or WebP.', 400);
  }
  return format;
}

function validatePngImageData(bytes) {
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  const bitDepth = bytes[24];
  const colorType = bytes[25];
  const interlaceMethod = bytes[28];
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  const bitsPerPixel = channels * bitDepth;
  const passes =
    interlaceMethod === 0
      ? [[0, 0, 1, 1]]
      : [
          [0, 0, 8, 8],
          [4, 0, 8, 8],
          [0, 4, 4, 8],
          [2, 0, 4, 4],
          [0, 2, 2, 4],
          [1, 0, 2, 2],
          [0, 1, 1, 2],
        ];
  let expectedLength = 0;
  const rows = [];
  for (const [startX, startY, stepX, stepY] of passes) {
    const passWidth =
      width <= startX ? 0 : Math.ceil((width - startX) / stepX);
    const passHeight =
      height <= startY ? 0 : Math.ceil((height - startY) / stepY);
    const rowLength = Math.ceil((passWidth * bitsPerPixel) / 8);
    if (passWidth && passHeight) {
      expectedLength += passHeight * (rowLength + 1);
      rows.push({ rowLength, passHeight });
    }
  }

  const idatChunks = [];
  for (let offset = 8; offset + 12 <= bytes.length; ) {
    const dataLength = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') {
      idatChunks.push(bytes.subarray(offset + 8, offset + 8 + dataLength));
    }
    offset += dataLength + 12;
    if (type === 'IEND') break;
  }
  let decoded;
  try {
    decoded = inflateSync(Buffer.concat(idatChunks), {
      maxOutputLength: expectedLength,
    });
  } catch {
    throw createHttpError('The image provider returned corrupt PNG image data.', 502);
  }
  if (decoded.length !== expectedLength) {
    throw createHttpError('The image provider returned incomplete PNG image data.', 502);
  }
  let offset = 0;
  for (const { rowLength, passHeight } of rows) {
    for (let row = 0; row < passHeight; row += 1) {
      if (decoded[offset] > 4) {
        throw createHttpError('The image provider returned invalid PNG scanline data.', 502);
      }
      offset += rowLength + 1;
    }
  }
}

async function generateRasterArtwork(
  prompt,
  format,
  { apiKey, imageModel, rasterProvider, fetchImpl, signal },
) {
  const resolvedProvider =
    rasterProvider ?? process.env.ARTWORK_RASTER_PROVIDER?.trim().toLowerCase() ?? 'openai';
  if (resolvedProvider !== 'openai') {
    throw createHttpError(
      `Raster artwork generation is not supported by provider "${resolvedProvider}". Configure ARTWORK_RASTER_PROVIDER=openai.`,
      503,
    );
  }
  const resolvedApiKey = apiKey ?? process.env.OPENAI_API_KEY;
  if (!resolvedApiKey) {
    throw createHttpError(
      'Raster artwork generation is not configured. Set OPENAI_API_KEY on the server.',
      503,
    );
  }
  const resolvedModel =
    imageModel ?? process.env.OPENAI_IMAGE_MODEL ?? DEFAULT_IMAGE_MODEL;

  let response;
  try {
    response = await fetchImpl('https://api.openai.com/v1/images/generations', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${resolvedApiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: resolvedModel,
        prompt: [
          'Create original artwork. Do not copy named copyrighted characters, logos, or a living artist’s exact style.',
          prompt.trim(),
        ].join('\n\n'),
        n: 1,
        size: '1024x1024',
        quality: 'medium',
        output_format: format,
        background: 'transparent',
      }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') {
      throw createHttpError('Artwork generation was cancelled.', 499);
    }
    console.warn(
      `[artworkGenerator] Raster provider request failed (${resolvedModel}).`,
    );
    throw createHttpError('Unable to reach the configured raster artwork provider.', 502);
  }

  if (!response.ok) {
    const message =
      response.status === 401 || response.status === 403
        ? 'OpenAI rejected the server API key. Check its configuration.'
        : response.status === 402
          ? 'The image provider requires payment or additional account credits.'
          : response.status === 429
            ? 'The image provider is rate-limited (HTTP 429); retry later and check provider quota.'
            : `The image provider returned HTTP ${response.status}.`;
    console.warn(
      `[artworkGenerator] Raster provider response error (${resolvedModel}, HTTP ${response.status}).`,
    );
    throw createHttpError(message, 502);
  }

  let completion;
  try {
    completion = await response.json();
  } catch {
    throw createHttpError('The raster provider returned an unreadable response.', 502);
  }
  if (completion?.output_format && completion.output_format !== format) {
    throw createHttpError('The image provider returned an unexpected artwork format.', 502);
  }
  const base64 = completion?.data?.[0]?.b64_json;
  const maxEncodedLength = Math.ceil(MAX_RASTER_ARTWORK_BYTES / 3) * 4;
  if (
    typeof base64 !== 'string' ||
    base64.length === 0 ||
    base64.length > maxEncodedLength ||
    base64.length % 4 !== 0 ||
    !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64)
  ) {
    throw createHttpError('The image provider returned invalid or oversized image data.', 502);
  }
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('base64') !== base64) {
    throw createHttpError('The image provider returned malformed base64 image data.', 502);
  }
  let metadata;
  try {
    metadata = inspectRasterArtwork(bytes, `image/${format}`);
  } catch (error) {
    throw createHttpError(
      `The image provider returned invalid ${format.toUpperCase()} artwork: ${error.message}`,
      502,
    );
  }
  if (format === 'png') {
    validatePngImageData(bytes);
  }

  return {
    name: `Generated ${format.toUpperCase()} artwork`,
    description: `Generated ${format.toUpperCase()} raster artwork.`,
    format,
    mimeType: `image/${format}`,
    base64,
    width: metadata.width,
    height: metadata.height,
    byteLength: metadata.byteLength,
    hasTransparency: metadata.hasTransparency,
    limitations: RASTER_LIMITATIONS,
  };
}

export async function generateArtwork(
  { prompt, format = 'svg' },
  {
    apiKey,
    model,
    imageModel,
    provider,
    rasterProvider,
    fetchImpl = fetch,
    signal,
  } = {},
) {
  if (typeof prompt !== 'string' || !prompt.trim()) {
    throw createHttpError('Describe the character or object to create.', 400);
  }
  if (prompt.length > MAX_PROMPT_LENGTH) {
    throw createHttpError(
      `Artwork descriptions must be ${MAX_PROMPT_LENGTH} characters or fewer.`,
      400,
    );
  }
  if (format !== 'svg') {
    validateRasterFormat(format);
    return generateRasterArtwork(prompt, format, {
      apiKey,
      imageModel,
      rasterProvider,
      fetchImpl,
      signal,
    });
  }

  const configuredProvider =
    provider ?? process.env.LLM_PROVIDER?.trim().toLowerCase();
  const resolvedProvider =
    configuredProvider ||
    (process.env.OPENROUTER_API_KEY ? 'openrouter' : 'openai');
  if (!['openai', 'openrouter'].includes(resolvedProvider)) {
    throw createHttpError(`Unsupported LLM provider "${resolvedProvider}".`, 503);
  }
  const resolvedApiKey =
    apiKey ??
    (resolvedProvider === 'openrouter'
      ? process.env.OPENROUTER_API_KEY
      : process.env.OPENAI_API_KEY);
  if (!resolvedApiKey) {
    throw createHttpError(
      resolvedProvider === 'openrouter'
        ? 'AI artwork generation is not configured. Set OPENROUTER_API_KEY on the server.'
        : 'AI artwork generation is not configured. Set OPENAI_API_KEY on the server.',
      503,
    );
  }
  const resolvedModel =
    model ??
    (resolvedProvider === 'openrouter'
      ? process.env.OPENROUTER_MODEL || OPENROUTER_DEFAULT_MODEL
      : process.env.OPENAI_MODEL || DEFAULT_MODEL);

  let response;
  try {
    response = await fetchImpl(
      resolvedProvider === 'openrouter'
        ? 'https://openrouter.ai/api/v1/chat/completions'
        : 'https://api.openai.com/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resolvedApiKey}`,
          'Content-Type': 'application/json',
          ...(resolvedProvider === 'openrouter'
            ? { 'X-Title': 'Animator 2D Scene Editor' }
            : {}),
        },
        body: JSON.stringify({
          model: resolvedModel,
          temperature: 0.4,
          max_tokens: 8000,
          ...(resolvedProvider === 'openrouter'
            ? {
                reasoning: { max_tokens: 3000, exclude: true },
                provider: { require_parameters: true },
              }
            : {}),
          response_format: { type: 'json_object' },
          messages: [
            { role: 'system', content: ARTWORK_SYSTEM_PROMPT },
            { role: 'user', content: prompt.trim() },
          ],
        }),
        signal,
      },
    );
  } catch (error) {
    if (signal?.aborted || error?.name === 'AbortError') {
      throw createHttpError('Artwork generation was cancelled.', 499);
    }
    console.warn(
      `[artworkGenerator] Provider request failed (${resolvedProvider}/${resolvedModel}).`,
    );
    throw createHttpError('Unable to reach the configured AI artwork provider.', 502);
  }

  if (!response.ok) {
    const message =
      response.status === 401 || response.status === 403
        ? `${resolvedProvider === 'openrouter' ? 'OpenRouter' : 'OpenAI'} rejected the server API key. Check its configuration.`
        : response.status === 402
          ? 'The AI provider requires payment or additional account credits.'
          : response.status === 429
            ? 'The AI artwork provider is rate-limited (HTTP 429); retry later and check provider quota.'
          : `The AI artwork provider returned HTTP ${response.status}.`;
    console.warn(
      `[artworkGenerator] Provider response error (${resolvedProvider}/${resolvedModel}, HTTP ${response.status}).`,
    );
    throw createHttpError(message, 502);
  }

  let completion;
  try {
    completion = await response.json();
  } catch {
    throw createHttpError('The AI provider returned an unreadable response.', 502);
  }
  const content = completion?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw createHttpError('The AI provider returned no artwork content.', 502);
  }
  let parsed;
  try {
    parsed = parseJsonContent(content);
  } catch {
    throw createHttpError('The AI provider returned malformed artwork JSON.', 502);
  }
  return validateArtworkResponse(parsed);
}

async function readJsonBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (Buffer.byteLength(body) > MAX_REQUEST_BYTES) {
      throw createHttpError('Artwork request body exceeds the 16 KB limit.', 413);
    }
  }
  try {
    return JSON.parse(body);
  } catch {
    throw createHttpError('Request body must be valid JSON.', 400);
  }
}

function sendJson(response, statusCode, body) {
  response.statusCode = statusCode;
  response.setHeader('Content-Type', 'application/json; charset=utf-8');
  response.end(JSON.stringify(body));
}

export function createArtworkGenerationHandler(options = {}) {
  return async (request, response) => {
    if (request.method !== 'POST') {
      response.setHeader('Allow', 'POST');
      return sendJson(response, 405, { error: 'Method not allowed.' });
    }
    const controller = new AbortController();
    response.on('close', () => {
      if (!response.writableEnded) controller.abort();
    });
    try {
      const input = await readJsonBody(request);
      const artwork = await generateArtwork(input, {
        ...options,
        signal: controller.signal,
      });
      return sendJson(response, 200, { artwork });
    } catch (error) {
      if (response.destroyed) return;
      const statusCode = error.statusCode ?? 400;
      return sendJson(response, statusCode, {
        error: error instanceof Error ? error.message : 'Artwork generation failed.',
      });
    }
  };
}
