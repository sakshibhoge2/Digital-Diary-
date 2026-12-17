import React from 'react';
import ReactDOM from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { VaultProvider } from './context/VaultContext';
import './styles/index.css';

const router = createBrowserRouter([{ path: '*', element:
  <MotionConfig reducedMotion="user"><AuthProvider><VaultProvider><App /></VaultProvider></AuthProvider></MotionConfig>,
}]);
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><RouterProvider router={router} /></React.StrictMode>,
);
