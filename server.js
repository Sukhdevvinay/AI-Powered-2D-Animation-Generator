// This is the standalone Node.js production web server for the Animator application.
// It serves static front-end files (HTML, CSS, JS, etc.) and routes AI planning API requests.

// Load environment variables from the local .env file into Node's process.env.
import 'dotenv/config';
// Import the createServer function from Node's built-in HTTP module to create an HTTP server.
import { createServer } from 'node:http';
// Import promise-based file system functions to read files and check file status.
import { readFile, stat } from 'node:fs/promises';
// Import Node's path module to safely join and resolve file paths across Windows/Mac/Linux.
import path from 'node:path';
// Import fileURLToPath to convert file:// URLs into standard filesystem paths.
import { fileURLToPath } from 'node:url';
// Import the AI animation plan endpoint handler logic.
import { createPlanEndpointHandler } from './server/aiPlanner.js';
import { createArtworkGenerationHandler } from './server/artworkGenerator.js';

// Get the directory path where this server.js file lives on your computer.
const root = path.dirname(fileURLToPath(import.meta.url));
// Build the absolute path to the 'dist' folder containing the compiled production build.
const dist = path.join(root, 'dist');
// Define a lookup table of file extensions to their standard HTTP MIME types and encodings.
const mimeTypes = {
  // CSS stylesheets are sent as text/css.
  '.css': 'text/css; charset=utf-8',
  // HTML documents are sent as text/html.
  '.html': 'text/html; charset=utf-8',
  // JavaScript files are sent as text/javascript.
  '.js': 'text/javascript; charset=utf-8',
  // JSON data files are sent as application/json.
  '.json': 'application/json; charset=utf-8',
  // SVG vector graphics are sent as image/svg+xml.
  '.svg': 'image/svg+xml',
};
// Initialize an instance of the AI plan handler to reuse across API requests.
const planHandler = createPlanEndpointHandler();
const artworkGenerationHandler = createArtworkGenerationHandler();

// Create an HTTP server that listens for incoming web requests and sends responses.
const server = createServer(async (request, response) => {
  // Extract just the pathname portion from the incoming request URL (e.g., '/index.html' or '/api/...').
  const pathname = new URL(request.url, 'http://localhost').pathname;
  if (pathname === '/api/health') {
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, {
        Allow: 'GET, HEAD',
        'Content-Type': 'application/json; charset=utf-8',
      }).end(JSON.stringify({ error: 'Method not allowed.' }));
      return;
    }
    const body = JSON.stringify({ ok: true, service: 'animator', api: 'generate-plan' });
    response.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': Buffer.byteLength(body),
    });
    response.end(request.method === 'HEAD' ? undefined : body);
    return;
  }
  // Check if the requested path is the AI planning API route.
  if (pathname === '/api/generate-plan') {
    // Forward the request and response to our AI plan handler to process the AI generation.
    await planHandler(request, response);
    // Exit the request handler early so we do not attempt to serve static files.
    return;
  }
  if (pathname === '/api/generate-artwork') {
    await artworkGenerationHandler(request, response);
    return;
  }
  // For static file serving, only allow HTTP GET and HEAD methods (reject POST, PUT, DELETE, etc.).
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    // Send HTTP status 405 Method Not Allowed and tell the client which methods are supported.
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    // Stop processing this request.
    return;
  }

  // If the user visits the root '/', default to serving '/index.html', otherwise use the requested path.
  const requestedPath = pathname === '/' ? '/index.html' : pathname;
  // Resolve the safe target filesystem path inside the 'dist' directory.
  const filePath = path.resolve(dist, `.${requestedPath}`);
  // Security check: prevent directory traversal attacks (e.g. requesting '../../passwords') outside dist.
  if (!filePath.startsWith(`${dist}${path.sep}`)) {
    // If someone tries to access a file outside the dist directory, return 404 Not Found.
    response.writeHead(404).end();
    // Stop processing this request.
    return;
  }
  // Wrap file system operations in a try-catch block to handle missing files or errors safely.
  try {
    // Check if the target file or directory exists and get its metadata.
    const fileStat = await stat(filePath);
    // If the path is a directory, look for index.html inside it; otherwise use the exact file path.
    const resolvedPath = fileStat.isDirectory()
      ? path.join(filePath, 'index.html')
      : filePath;
    // Read the entire file content from disk into memory.
    const contents = await readFile(resolvedPath);
    // Send HTTP status 200 OK along with appropriate headers (Content-Type and Content-Length).
    response.writeHead(200, {
      // Look up the Content-Type header by file extension, falling back to generic binary stream.
      'Content-Type':
        mimeTypes[path.extname(resolvedPath)] ?? 'application/octet-stream',
      // Tell the browser the exact size of the file in bytes.
      'Content-Length': contents.length,
    });
    // Send the response body (if HEAD request, send nothing; if GET request, send the file data).
    response.end(request.method === 'HEAD' ? undefined : contents);
  } catch {
    // If the file does not exist or cannot be read, return HTTP status 404 Not Found with error text.
    response.writeHead(404).end('Not found');
  }
});

// Determine the port number from the PORT environment variable, or default to 4173.
const port = Number(process.env.PORT || 4173);
// Start the server listening on all network interfaces ('0.0.0.0') on the configured port.
server.listen(port, '0.0.0.0', () => {
  // Print a friendly confirmation message to the console once the server is up and running.
  console.log(`Animator server listening on http://localhost:${port}`);
});
