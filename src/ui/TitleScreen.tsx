import React from 'react';
import {
  Play,
  ShoppingBag,
  Trophy,
  Volume2,
  VolumeX,
  Megaphone,
  Lock,
} from 'lucide-react';
import {
  CHARACTERS,
  type CharacterId,
  type PlayerProfile,
} from '../core/catalog';
import { getEffectiveMultiplier } from '../core/simulation';
import { MetroTokenIcon, NammaRunnerLogo } from './Icons';

interface TitleScreenProps {
  profile: PlayerProfile;
  onStart: () => void;
  onOpenShop: (tab: 'characters' | 'hoverboards' | 'upgrades' | 'missions') => void;
  onSelectCharacter: (id: CharacterId) => void;
  onToggleMute: () => void;
  onToggleAnnouncer: () => void;
  onLobbyTap: () => void;
}

export function TitleScreen({
  profile,
  onStart,
  onOpenShop,
  onSelectCharacter,
  onToggleMute,
  onToggleAnnouncer,
  onLobbyTap,
}: TitleScreenProps) {
  const multiplier = getEffectiveMultiplier(profile);
  const completedMissions = profile.missions.filter((m) => m.completed).length;

  return (
    <div className="lobby fixed inset-0 z-20 flex flex-col items-center pointer-events-none safe-area-pad">
      <header className="flex justify-between items-start w-full gap-2 pointer-events-auto">
        <div className="flex items-center gap-2">
          <div className="lobby-stat" aria-label={`${profile.tokens} tokens`}>
            <MetroTokenIcon className="size-5" />
            {profile.tokens.toLocaleString()}
          </div>
          <div className="lobby-stat" title="Best score" aria-label={`Best score ${profile.highScore}`}>
            <Trophy className="size-4 text-[#FFD60A]" />
            {profile.highScore.toLocaleString()}
          </div>
        </div>
        <div className="flex gap-2">
          <button type="button" className="lobby-tool" onClick={onToggleAnnouncer}
            aria-pressed={profile.announcerEnabled}
            aria-label={profile.announcerEnabled ? 'Disable Station Announcer' : 'Enable Station Announcer'}>
            <Megaphone size={20} />
          </button>
          <button type="button" className="lobby-tool" onClick={onToggleMute}
            aria-pressed={!profile.soundMuted}
            aria-label={profile.soundMuted ? 'Unmute Audio' : 'Mute Audio'}>
            {profile.soundMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
          </button>
        </div>
      </header>

      <NammaRunnerLogo className="lobby-logo drop-shadow-[0_5px_0_rgba(26,20,35,0.45)]" />
      <button type="button" onClick={onLobbyTap} aria-label="Greet your runner"
        className="flex-1 w-full min-h-0 pointer-events-auto cursor-pointer focus:outline-none" />

      <div className="lobby-dock pointer-events-auto">
        <div className="runner-picker no-scrollbar" role="group" aria-label="Choose runner">
          {CHARACTERS.map((char) => {
            const unlocked = profile.unlockedCharacters.includes(char.id);
            const selected = profile.selectedCharacter === char.id;
            return (
              <button
                key={char.id}
                type="button"
                aria-pressed={selected}
                aria-label={unlocked ? char.name : `Unlock ${char.name} in shop`}
                onClick={() => (unlocked ? onSelectCharacter(char.id) : onOpenShop('characters'))}
              >
                <span className="size-3 rounded-full border border-[#1A1423]" style={{ backgroundColor: char.accentHex }} />
                {char.shortName}
                {!unlocked && <Lock size={13} className="text-[#ffd60a]" />}
              </button>
            );
          })}
        </div>
        <nav aria-label="Main menu" className="lobby-actions font-display">
          <button type="button" onClick={() => onOpenShop('characters')}>
            <ShoppingBag /> SHOP
          </button>
          <button type="button" data-start="true" onClick={onStart}>
            <Play fill="currentColor" /> PLAY
            <span lang="kn" className="font-kannada">ಓಡು!</span>
          </button>
          <button type="button" onClick={() => onOpenShop('missions')}
            aria-label={`Missions, ${completedMissions} of 3 complete, ${multiplier}x multiplier`}>
            <Trophy /> MISSIONS
            <span className="multiplier">×{multiplier}</span>
          </button>
        </nav>
        <p className="lobby-hint">
          <span className="sm:hidden">Swipe to move, jump or roll · Double-tap for your board</span>
          <span className="hidden sm:inline">Arrows or WASD to move · Space for your board · P to pause</span>
        </p>
      </div>
    </div>
  );
}
