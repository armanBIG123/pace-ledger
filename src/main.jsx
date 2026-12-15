import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.jsx';
import { applyBrand } from './lib/brand.js';
import './styles/app.css';

// Before anyone signs in: this address's brand (Fides on its portal).
applyBrand(null);

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
