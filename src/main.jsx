// This file is the main entry point for the React application in the browser.
// It connects React components to the real HTML webpage.

// Import the core React library to enable component support and JSX syntax.
import React from 'react';
// Import ReactDOM client tools to create a root element and render React into the HTML DOM.
import ReactDOM from 'react-dom/client';
// Import the root App component which contains the entire user interface and logic.
import App from './App.jsx';
// Import the global CSS stylesheet so the styling applies to the whole application.
import './styles.css';

// Find the HTML element with id 'root' in index.html, create a React root there, and start rendering.
ReactDOM.createRoot(document.getElementById('root')).render(
  // Wrap the application in StrictMode to highlight potential bugs and deprecated practices during development.
  <React.StrictMode>
    {/* Render our main application component on the page */}
    <App />
  {/* Close the StrictMode wrapper */}
  </React.StrictMode>,
// Close the render function call
);
