import type { PlayerProfile } from '../core/catalog';
import type { RunSummary } from '../core/simulation';
import { Canvas2DRunnerEngine } from './Canvas2DRunnerEngine';
import type {
  HudLiveCounters,
  HudState,
  RunnerEngine,
} from './MetroRunnerEngine';
import { SoundEngine } from './sound';

export interface AcquiredWebGL2 {
  canvas: HTMLCanvasElement;
  context: WebGL2RenderingContext;
  antialias: boolean;
  software: boolean;
}

/**
 * Safely probes and acquires a WebGL2 context BEFORE instantiating
 * THREE.WebGLRenderer so broken drivers (e.g. Linux Mesa/llvmpipe) cleanly fall
 * back to Canvas2DRunnerEngine without logging WebGL errors.
 */
function acquireWebGL2Context(preferAntialias: boolean): AcquiredWebGL2 | null {
  if (typeof document === 'undefined') return null;
  const attempts: Array<{ antialias: boolean; powerPreference?: WebGLPowerPreference }> =
    preferAntialias
      ? [
          { antialias: true, powerPreference: 'high-performance' },
          { antialias: false, powerPreference: 'default' },
          { antialias: false },
        ]
      : [{ antialias: false, powerPreference: 'default' }, { antialias: false }];

  for (const attrs of attempts) {
    try {
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('webgl2', {
        alpha: false,
        antialias: attrs.antialias,
        depth: true,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: attrs.powerPreference,
      }) as WebGL2RenderingContext | null;
      if (ctx && !ctx.isContextLost()) {
        const info = ctx.getExtension('WEBGL_debug_renderer_info');
        const name = ctx.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : ctx.RENDERER);
        const software = /swiftshader|llvmpipe|softpipe|swrast/i.test(String(name));
        return { canvas, context: ctx, antialias: attrs.antialias, software };
      }
    } catch {
      // Try next profile
    }
  }
  return null;
}

// Only fetch Three.js when this device can use it. Mesa also drives real
// GPUs, so match specific software rasterizers rather than a driver vendor.
export async function prepareRenderer(profile: PlayerProfile) {
  const preference = new URLSearchParams(window.location.search).get('renderer');
  if (preference === '2d') return null;
  const webgl = acquireWebGL2Context(profile.quality === 'high');
  if (!webgl) return null;
  if (!webgl.software || preference === '3d') {
    try {
      const { MetroRunnerEngine } = await import('./MetroRunnerEngine');
      return { webgl, MetroRunnerEngine };
    } catch (error) {
      console.warn('Unable to load the 3D renderer. Using Canvas.', error);
    }
  }
  webgl.context.getExtension('WEBGL_lose_context')?.loseContext();
  return null;
}

export type PreparedRenderer = Awaited<ReturnType<typeof prepareRenderer>>;

export function createRunnerEngine(
  renderer: PreparedRenderer,
  container: HTMLElement,
  profile: PlayerProfile,
  sound: SoundEngine,
  onHud: (hud: HudState) => void,
  onRunEnd: (summary: RunSummary) => void,
  onLiveTick?: (live: HudLiveCounters) => void,
): RunnerEngine {
  if (renderer && !renderer.webgl.context.isContextLost()) {
    try {
      return new renderer.MetroRunnerEngine(
        container, profile, sound, onHud, onRunEnd, renderer.webgl, onLiveTick,
      );
    } catch (error) {
      console.warn('Unable to initialise 3D graphics. Using Canvas.', error);
      container.replaceChildren();
    }
  }
  return new Canvas2DRunnerEngine(container, profile, sound, onHud, onRunEnd, onLiveTick);
}
