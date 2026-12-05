// Configuration file for Vite (the modern build and development tool for this project).
// Loads environment variables from the .env file into process.env.
import 'dotenv/config';
// Imports the helper function from Vite to get type-checking and autocompletion for config settings.
import { defineConfig } from 'vite';
// Imports the official Vite plugin for React to support JSX transform and fast refresh.
import react from '@vitejs/plugin-react';
// Imports the backend endpoint handler function for generating animation plans with AI.
import { createPlanEndpointHandler } from './server/aiPlanner.js';
import { createArtworkGenerationHandler } from './server/artworkGenerator.js';

// Export the main Vite configuration object so Vite can read and apply it.
export default defineConfig({
  // The plugins array holds extensions that add functionality to Vite during build and dev.
  plugins: [
    // Activate the React plugin so Vite understands JSX and React components.
    react(),
    // Define a custom local Vite development server plugin to handle backend API requests.
    {
      // Give this custom plugin a unique descriptive name.
      name: 'animation-planner-api',
      // The configureServer hook lets us add custom middleware functions to the Vite dev server.
      configureServer(server) {
        // Register an Express-style middleware on the dev server.
        server.middlewares.use(
          // Match any HTTP request whose URL path begins with '/api/generate-plan'.
          '/api/generate-plan',
          // Invoke the handler function that generates AI animation plans.
          createPlanEndpointHandler(),
        // End of server.middlewares.use call.
        );
        server.middlewares.use(
          '/api/generate-artwork',
          createArtworkGenerationHandler(),
        );
      // End of configureServer hook.
      },
    // End of custom plugin object.
    },
  // End of plugins array.
  ],
// End of Vite configuration object.
});
