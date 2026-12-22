import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ELEVATED_STATIONS,
  saveProfile,
  type CharacterId,
  type GraphicsQuality,
  type HoverboardId,
  type PlayerProfile,
  type UpgradeKey,
} from './core/catalog';
import {
  applyRunToProfile,
  classifySwipeGesture,
  getEffectiveMultiplier,
  purchaseOrSelectCharacter,
  purchaseOrSelectHoverboard,
  purchaseUpgrade,
  type RunSummary,
  type RunnerAction,
} from './core/simulation';
import { createRunnerEngine, type PreparedRenderer } from './engine/createRunnerEngine';
import type { HudState, RunnerEngine } from './engine/MetroRunnerEngine';
import { SoundEngine } from './engine/sound';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { GameHud, type GameHudHandle } from './ui/GameHud';
import { GameOverModal, PauseModal } from './ui/Modals';
import { ShopSheet, type ShopTab } from './ui/ShopSheet';
import { TitleScreen } from './ui/TitleScreen';

function createInitialHud(profile: PlayerProfile): HudState {
  return {
    mode: 'title',
    score: 0,
    distance: 0,
    tokens: 0,
    multiplier: getEffectiveMultiplier(profile),
    multiplierBoosted: false,
    zone: 'elevated',
    weather: 'sunny',
    currentStation: ELEVATED_STATIONS[0],
    stationBannerVisible: false,
    stationBannerKind: 'next',
    activePowerUps: [],
    hoverboardReady: true,
    hoverboardCooldownRatio: 1,
    hoverboardActive: false,
    kaapiActive: false,
    headstartActive: false,
    headstartAvailable: false,
    chaserClose: false,
    callout: null,
    voiceOver: null,
    lastStationName: 'Indiranagar',
    gameOverQuip: '',
    runSummary: null,
  };
}

interface AppProps {
  renderer: PreparedRenderer;
  initialProfile: PlayerProfile;
}

function NammaRunnerApp({ renderer, initialProfile }: AppProps) {
  const [profile, setProfile] = useState(initialProfile);
  const [hud, setHud] = useState<HudState>(() => createInitialHud(profile));
  const [shopOpen, setShopOpen] = useState(false);
  const [shopTab, setShopTab] = useState<ShopTab>('characters');
  const [webglError, setWebglError] = useState<string | null>(null);
  const [runBonuses, setRunBonuses] = useState<{ missions: string[]; tokens: number }>({
    missions: [],
    tokens: 0,
  });

  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<RunnerEngine | null>(null);
  const hudRef = useRef<GameHudHandle | null>(null);
  const soundRef = useRef<SoundEngine | null>(null);
  const profileRef = useRef<PlayerProfile>(profile);
  const modeRef = useRef(hud.mode);
  const shopOpenRef = useRef(shopOpen);

  const gesture = useRef<{
    id: number;
    x: number;
    y: number;
    started: number;
    action: RunnerAction;
    travel: number;
  } | null>(null);
  const lastTap = useRef<{ x: number; y: number; time: number } | null>(null);

  modeRef.current = hud.mode;
  shopOpenRef.current = shopOpen;

  // Mirror current game state to document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = hud.mode;
    gesture.current = null;
    lastTap.current = null;
  }, [hud.mode]);

  // Persist profile and push updates to engine
  const updateProfileState = useCallback((updater: (prev: PlayerProfile) => PlayerProfile) => {
    const next = updater(profileRef.current);
    if (next === profileRef.current) return;
    profileRef.current = next;
    setProfile(next);
    saveProfile(next);
    engineRef.current?.updateProfile(next);
  }, []);

  // Mount Three.js engine once inside isolated container ref
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const sound = new SoundEngine();
    sound.setMuted(profileRef.current.soundMuted);
    sound.setAnnouncerEnabled(profileRef.current.announcerEnabled);
    soundRef.current = sound;

    let engine: RunnerEngine | null = null;
    try {
      engine = createRunnerEngine(
        renderer,
        container,
        profileRef.current,
        sound,
        (nextHud) => setHud(nextHud),
        (summary: RunSummary) => {
          const result = applyRunToProfile(profileRef.current, summary);
          updateProfileState(() => result.profile);
          setRunBonuses({ missions: result.newlyCompletedMissions, tokens: result.bonusTokens });
        },
        (live) => {
          hudRef.current?.updateLive(live);
        },
      );
      engineRef.current = engine;

      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        engine.startRun();
      }
    } catch (err) {
      setWebglError(
        err instanceof Error ? err.message : 'Unable to initialize 3D WebGL track on this device.',
      );
    }

    const onVisibility = () => {
      if (document.hidden && modeRef.current === 'playing') {
        engineRef.current?.pause();
      }
    };
    const onBlur = () => engineRef.current?.pause();
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      engine?.dispose();
      engineRef.current = null;
      sound.dispose();
      soundRef.current = null;
    };
  }, [renderer, updateProfileState]);

  // Strictly gesture-gated audio unlock
  const unlockAudio = useCallback(() => {
    soundRef.current?.unlockFromGesture();
  }, []);

  const handleStart = useCallback(() => {
    unlockAudio();
    setShopOpen(false);
    setRunBonuses({ missions: [], tokens: 0 });
    engineRef.current?.startRun();
  }, [unlockAudio]);

  const handlePause = useCallback(() => {
    unlockAudio();
    engineRef.current?.pause();
  }, [unlockAudio]);

  const handleResume = useCallback(() => {
    unlockAudio();
    engineRef.current?.resume();
  }, [unlockAudio]);

  const handleLobby = useCallback(() => {
    unlockAudio();
    setShopOpen(false);
    engineRef.current?.returnToTitle();
  }, [unlockAudio]);

  const handleActivateHoverboard = useCallback(() => {
    unlockAudio();
    engineRef.current?.activateHoverboard();
  }, [unlockAudio]);

  const handleActivateHeadstart = useCallback(() => {
    unlockAudio();
    engineRef.current?.activateHeadstart();
  }, [unlockAudio]);

  const handleTouchAction = useCallback(
    (action: RunnerAction) => {
      unlockAudio();
      engineRef.current?.queueAction(action);
    },
    [unlockAudio],
  );

  const handleLobbyTap = useCallback(() => {
    unlockAudio();
    engineRef.current?.triggerLobbyWave();
  }, [unlockAudio]);

  const handleToggleMute = useCallback(() => {
    unlockAudio();
    updateProfileState((p) => ({ ...p, soundMuted: !p.soundMuted }));
    if (!profileRef.current.soundMuted) unlockAudio();
  }, [unlockAudio, updateProfileState]);

  const handleToggleAnnouncer = useCallback(() => {
    unlockAudio();
    updateProfileState((p) => ({ ...p, announcerEnabled: !p.announcerEnabled }));
  }, [unlockAudio, updateProfileState]);

  const handleToggleQuality = useCallback(
    (quality: GraphicsQuality) => {
      unlockAudio();
      updateProfileState((p) => ({ ...p, quality }));
    },
    [unlockAudio, updateProfileState],
  );

  const handleToggleTouchButtons = useCallback(() => {
    unlockAudio();
    updateProfileState((p) => ({ ...p, touchButtonsEnabled: !p.touchButtonsEnabled }));
  }, [unlockAudio, updateProfileState]);

  const handleSelectOrBuyCharacter = useCallback(
    (id: CharacterId) => {
      unlockAudio();
      updateProfileState((p) => {
        const res = purchaseOrSelectCharacter(p, id);
        if (res.changed) soundRef.current?.playToken();
        return res.profile;
      });
    },
    [unlockAudio, updateProfileState],
  );

  const handleSelectOrBuyHoverboard = useCallback(
    (id: HoverboardId) => {
      unlockAudio();
      updateProfileState((p) => {
        const res = purchaseOrSelectHoverboard(p, id);
        if (res.changed) soundRef.current?.playAutoHorn();
        return res.profile;
      });
    },
    [unlockAudio, updateProfileState],
  );

  const handleBuyUpgrade = useCallback(
    (key: UpgradeKey) => {
      unlockAudio();
      updateProfileState((p) => {
        const res = purchaseUpgrade(p, key);
        if (res.changed) soundRef.current?.playPowerUp();
        return res.profile;
      });
    },
    [unlockAudio, updateProfileState],
  );

  // Full desktop keyboard support
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if ((e.key === 'Enter' || e.key === ' ') && e.target instanceof HTMLButtonElement &&
          e.target.matches(':focus-visible')) return;
      soundRef.current?.unlockFromGesture();
      const key = e.key;
      const lower = key.toLowerCase();

      if (lower === 'm') {
        handleToggleMute();
        return;
      }

      if (shopOpenRef.current) {
        if (key === 'Escape') setShopOpen(false);
        return;
      }

      const mode = modeRef.current;

      if (mode === 'title') {
        if (key === 'Enter' || key === ' ') {
          e.preventDefault();
          handleStart();
        }
        return;
      }

      if (mode === 'gameover') {
        if (key === 'Enter' || key === ' ' || lower === 'r') {
          e.preventDefault();
          handleStart();
        } else if (key === 'Escape') {
          handleLobby();
        }
        return;
      }

      if (mode === 'paused') {
        if (key === 'Escape' || lower === 'p') {
          e.preventDefault();
          handleResume();
        } else if (lower === 'r') {
          e.preventDefault();
          handleStart();
        }
        return;
      }

      // Active gameplay controls
      if (key === 'ArrowLeft' || lower === 'a') {
        e.preventDefault();
        engineRef.current?.queueAction('left');
      } else if (key === 'ArrowRight' || lower === 'd') {
        e.preventDefault();
        engineRef.current?.queueAction('right');
      } else if (key === 'ArrowUp' || lower === 'w') {
        e.preventDefault();
        engineRef.current?.queueAction('jump');
      } else if (key === 'ArrowDown' || lower === 's') {
        e.preventDefault();
        engineRef.current?.queueAction('roll');
      } else if (key === ' ' || lower === 'e' || key === 'Shift') {
        e.preventDefault();
        engineRef.current?.activateHoverboard();
      } else if (lower === 'h') {
        e.preventDefault();
        engineRef.current?.activateHeadstart();
      } else if (key === 'Escape' || lower === 'p') {
        e.preventDefault();
        engineRef.current?.pause();
      } else if (lower === 'r') {
        e.preventDefault();
        handleStart();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleLobby, handleResume, handleStart, handleToggleMute]);

  // Track a single pointer through release, even when a fast flick leaves the canvas.
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!e.isPrimary || e.button !== 0 || modeRef.current !== 'playing') return;
    if (shopOpenRef.current || (e.target as Element).closest('button')) return;
    unlockAudio();
    e.currentTarget.setPointerCapture(e.pointerId);
    gesture.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      action: 'none', travel: 0, started: e.timeStamp,
    };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = gesture.current;
    if (!start || e.pointerId !== start.id || modeRef.current !== 'playing') return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    start.travel = Math.max(start.travel, Math.hypot(dx, dy));
    if (start.action === 'none') {
      const action = classifySwipeGesture(dx, dy, e.pointerType === 'touch' ? 30 : 40);
      if (action === 'none') return;
      engineRef.current?.queueAction(action);
      lastTap.current = null;
      start.action = action;
      start.x = e.clientX;
      start.y = e.clientY;
    } else if (start.action === 'jump') {
      if (dy < 0) {
        start.y = e.clientY;
        start.x = e.clientX;
      } else if (dy >= 48 && dy > Math.abs(dx) * 1.25) {
        engineRef.current?.queueAction('roll');
        start.action = 'roll';
      }
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const start = gesture.current;
    if (!start || e.pointerId !== start.id) return;
    onPointerMove(e);
    gesture.current = null;
    if (start.travel >= 16 || e.timeStamp - start.started > 280 || start.action !== 'none') return;
    const tap = lastTap.current;
    if (tap && e.timeStamp - tap.time < 280 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 60) {
      engineRef.current?.activateHoverboard();
      lastTap.current = null;
    } else {
      lastTap.current = { x: e.clientX, y: e.clientY, time: e.timeStamp };
    }
  };

  const cancelPointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (gesture.current?.id === e.pointerId) {
      gesture.current = null;
      lastTap.current = null;
    }
  };

  return (
    <div
      className="fixed inset-0 w-full h-full overflow-hidden bg-[#1A1423] select-none"
      style={{ touchAction: hud.mode === 'playing' ? 'none' : 'manipulation' }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={cancelPointer}
      onLostPointerCapture={cancelPointer}
    >
      {/* Isolated 3D WebGL Canvas Mount — zero React children inside! */}
      <div ref={mountRef} className="fixed inset-0 w-full h-full z-0" />

      {/* Graceful WebGL Hardware Fallback */}
      {webglError && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1A1423] p-6 text-white">
          <div className="w-full max-w-md rounded-2xl bg-[#241B35] border-4 border-[#1A1423] p-6 text-center">
            <h1 className="font-display text-2xl text-[#FFD60A] mb-2">
              WEBGL UNAVAILABLE
            </h1>
            <p className="text-sm text-white/80 mb-5">
              Your browser could not start 3D graphics ({webglError}). Enable hardware acceleration or try a modern mobile browser.
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full min-h-[48px] rounded-xl bg-[#2DC653] text-[#1A1423] font-display text-lg border-[3px] border-[#1A1423] cursor-pointer"
            >
              RETRY
            </button>
          </div>
        </div>
      )}

      {/* Title Screen */}
      {!webglError && hud.mode === 'title' && (
        <TitleScreen
          profile={profile}
          onStart={handleStart}
          onOpenShop={(t) => {
            unlockAudio();
            setShopTab(t);
            setShopOpen(true);
          }}
          onSelectCharacter={handleSelectOrBuyCharacter}
          onToggleMute={handleToggleMute}
          onToggleAnnouncer={handleToggleAnnouncer}
          onLobbyTap={handleLobbyTap}
        />
      )}

      {/* Active Gameplay HUD */}
      {!webglError && hud.mode === 'playing' && (
        <GameHud
          ref={hudRef}
          hud={hud}
          profile={profile}
          onPause={handlePause}
          onToggleMute={handleToggleMute}
          onToggleAnnouncer={handleToggleAnnouncer}
          onToggleQuality={handleToggleQuality}
          onActivateHoverboard={handleActivateHoverboard}
          onActivateHeadstart={handleActivateHeadstart}
          onTouchAction={handleTouchAction}
        />
      )}

      {/* Pause Modal */}
      {!webglError && hud.mode === 'paused' && (
        <PauseModal
          profile={profile}
          onResume={handleResume}
          onRestart={handleStart}
          onLobby={handleLobby}
          onToggleMute={handleToggleMute}
          onToggleAnnouncer={handleToggleAnnouncer}
          onToggleQuality={handleToggleQuality}
          onToggleTouchButtons={handleToggleTouchButtons}
        />
      )}

      {/* Game Over Modal */}
      {!webglError && hud.mode === 'gameover' && (
        <GameOverModal
          hud={hud}
          profile={profile}
          newlyCompletedMissions={runBonuses.missions}
          bonusTokens={runBonuses.tokens}
          onRestart={handleStart}
          onOpenShop={() => {
            unlockAudio();
            setShopTab('characters');
            setShopOpen(true);
          }}
          onLobby={handleLobby}
        />
      )}

      {/* Mobile Bottom-Sheet Shop & Missions */}
      {shopOpen && (
        <ShopSheet
          profile={profile}
          tab={shopTab}
          onChangeTab={setShopTab}
          onClose={() => setShopOpen(false)}
          onSelectOrBuyCharacter={handleSelectOrBuyCharacter}
          onSelectOrBuyHoverboard={handleSelectOrBuyHoverboard}
          onBuyUpgrade={handleBuyUpgrade}
        />
      )}
    </div>
  );
}

export default function App(props: AppProps) {
  return (
    <ErrorBoundary>
      <NammaRunnerApp {...props} />
    </ErrorBoundary>
  );
}
