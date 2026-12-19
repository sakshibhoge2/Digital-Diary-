import React, { useEffect } from 'react';
import ReactDOM from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { createBrowserRouter, RouterProvider } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { VaultProvider } from './context/VaultContext';
import { PreferencesProvider, useAccountPreferences } from './account/PreferencesContext';
import './styles/index.css';
import './styles/fonts.css';

function Experience() {
  const { preferences } = useAccountPreferences();
  useEffect(() => {
    document.documentElement.classList.toggle('account-reduced-motion', preferences.reducedMotion);
    return () => document.documentElement.classList.remove('account-reduced-motion');
  }, [preferences.reducedMotion]);
  return <MotionConfig reducedMotion={preferences.reducedMotion ? 'always' : 'user'}><VaultProvider><App /></VaultProvider></MotionConfig>;
}
const router = createBrowserRouter([{ path: '*', element:
  <AuthProvider><PreferencesProvider><Experience /></PreferencesProvider></AuthProvider>,
}]);
ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode><RouterProvider router={router} /></React.StrictMode>,
);
