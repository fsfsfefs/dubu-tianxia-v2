import {SharedInkToolbar} from './features/reader/sharedInk';
import React from 'react';
import {createRoot} from 'react-dom/client';
import {App} from './App';
import {installAndroidCompatibility} from './androidCompatibility';

installAndroidCompatibility();
if (navigator.userAgent.includes('DubuTablet/')) {
  document.documentElement.dataset.platform = 'android';
  void import('./android-tablet.css');
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App/><SharedInkToolbar/></React.StrictMode>);
