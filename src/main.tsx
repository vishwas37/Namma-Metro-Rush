import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { loadProfile } from './core/catalog';
import { prepareRenderer } from './engine/createRunnerEngine';

// Station signs are painted into textures once. Load the local typefaces first.
const fonts = Promise.allSettled([
  document.fonts.load('700 16px Fredoka'),
  document.fonts.load('700 16px "Noto Sans Kannada"', 'ನಮ್ಮ'),
  document.fonts.load('16px "Titan One"'),
]);
const profile = loadProfile();
const ready = Promise.race([fonts, new Promise(resolve => setTimeout(resolve, 1200))]);
void Promise.all([prepareRenderer(profile), ready]).then(([renderer]) => {
  createRoot(document.getElementById('root')!).render(
    <App renderer={renderer} initialProfile={profile} />,
  );
});
