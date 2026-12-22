import {
  CHARACTERS,
  ELEVATED_STATIONS,
  HOVERBOARDS,
  UNDERGROUND_STATIONS,
  UPGRADES,
  createMissionsForTier,
  type CharacterId,
  type HoverboardId,
  type HoverboardPerk,
  type MetroStation,
  type PlayerProfile,
  type UpgradeKey,
  type WeatherMode,
  type ZoneMode,
} from './catalog';

export const TRACK_TILE_WORLD_LENGTH = 20;

export const LANE_POSITIONS = [-3.1, 0, 3.1] as const;
export const TRAIN_ROOF_Y = 3.05;
export const DRONE_FLIGHT_Y = 6.2;
export const GRAVITY = -48;
export const JUMP_VELOCITY = 17.6;
export const SNEAKERS_JUMP_VELOCITY = 24.4;
export const DOUBLE_JUMP_VELOCITY = 16.2;
export const FAST_FALL_VELOCITY = -38;
export const ROLL_DURATION = 0.62;
export const COYOTE_TIME = 0.12;
export const INPUT_BUFFER_TIME = 0.16;
export const STUMBLE_CHASE_WINDOW = 8.0;
export const HOVERBOARD_COOLDOWN = 14.0;
export const HEADSTART_WINDOW = 3.2;
export const HEADSTART_DISTANCE = 250;
export const ZONE_DISTANCE_INTERVAL = 720;
export const WEATHER_CYCLE_DISTANCE = 200;
export const FIXED_DT = 1 / 120;
export const MAX_FRAME_DT = 0.1;
export const METRES_PER_UNIT = 0.45;

export function getBoardCooldown(profile: PlayerProfile) {
  return Math.max(6, HOVERBOARD_COOLDOWN - ((profile.upgrades.hoverboard ?? 1) - 1) * 1.4);
}

/** Bound catch-up after a stall and keep fractional steps for the next render. */
export class SimulationClock {
  private remainder = 0;

  reset() {
    this.remainder = 0;
  }

  advance(seconds: number, step: (dt: number) => boolean): number {
    this.remainder += Math.max(0, Math.min(seconds, MAX_FRAME_DT));
    while (this.remainder + 1e-10 >= FIXED_DT) {
      this.remainder = Math.max(0, this.remainder - FIXED_DT);
      if (!step(FIXED_DT)) {
        this.reset();
        return 1;
      }
    }
    return this.remainder / FIXED_DT;
  }
}

export type RunnerAction = 'none' | 'left' | 'right' | 'jump' | 'roll';

export interface CameraFraming {
  fov: number;
  chaseZ: number;
  chaseY: number;
  lobbyRadius: number;
  lobbyY: number;
  lobbyLookY: number;
}

/**
 * Dynamically adapts camera FOV & distance so all 3 Namma Metro lanes,
 * oncoming trains, and the hero character stay 100% framed in both
 * narrow mobile portrait (375x812, 390x844) and wide desktop (1440x900).
 */
export function computeCameraFraming(width: number, height: number): CameraFraming {
  const aspect = width / Math.max(1, height);
  if (aspect < 0.72) {
    return {
      fov: 76,
      chaseZ: 11.4,
      chaseY: 5.55,
      lobbyRadius: 6.8,
      lobbyY: 2.35,
      lobbyLookY: 1.25,
    };
  }
  if (aspect < 1.05) {
    return {
      fov: 68,
      chaseZ: 9.8,
      chaseY: 5.05,
      lobbyRadius: 5.9,
      lobbyY: 2.3,
      lobbyLookY: 1.32,
    };
  }
  return {
    fov: 60,
    chaseZ: 8.5,
    chaseY: 4.55,
    lobbyRadius: 5.2,
    lobbyY: 2.25,
    lobbyLookY: 1.38,
  };
}

/**
 * Classifies a touch or pointer swipe vector into a deliberate runner action.
 * Uses a 40px threshold + axis dominance ratio so small jitters never misfire.
 */
export function classifySwipeGesture(dx: number, dy: number, thresholdPx = 40): RunnerAction {
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);
  if (Math.max(absX, absY) < thresholdPx) return 'none';
  if (absX >= absY * 1.15) {
    return dx > 0 ? 'right' : 'left';
  }
  if (absY >= absX * 1.15) {
    return dy < 0 ? 'jump' : 'roll';
  }
  if (Math.max(absX, absY) < thresholdPx * 1.35) return 'none';
  return absX >= absY ? (dx > 0 ? 'right' : 'left') : dy < 0 ? 'jump' : 'roll';
}

export interface SupportBox {
  lane: number;
  zStart: number;
  zEnd: number;
  topY: number;
  isRamp?: boolean;
  rampStartZ?: number;
  rampEndZ?: number;
}

export interface PlayerKinematics {
  lane: number;
  x: number;
  prevX: number;
  vx: number;
  y: number;
  prevY: number;
  vy: number;
  grounded: boolean;
  coyoteTimer: number;
  rolling: boolean;
  rollTimer: number;
  bufferedAction: 'none' | 'jump' | 'roll';
  rollOnLanding: boolean;
  laneQueue: number[];
  laneOvershoot: number;
  bufferTimer: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
  laneChangeCooldown: number;
  laneFromX: number;
  laneTargetX: number;
  laneTransitionElapsed: number;
  laneTransitionDuration: number;
  airJumpsRemaining: number;
  droneActive: boolean;
  sneakersActive: boolean;
  activeBoardPerk: HoverboardPerk | null;
}

export function createInitialPlayerKinematics(): PlayerKinematics {
  return {
    lane: 1,
    x: 0,
    prevX: 0,
    vx: 0,
    y: 0,
    prevY: 0,
    vy: 0,
    grounded: true,
    coyoteTimer: COYOTE_TIME,
    rolling: false,
    rollTimer: 0,
    bufferedAction: 'none',
    rollOnLanding: false,
    laneQueue: [],
    laneOvershoot: 0,
    bufferTimer: 0,
    scaleX: 1,
    scaleY: 1,
    scaleZ: 1,
    laneChangeCooldown: 0,
    laneFromX: 0,
    laneTargetX: 0,
    laneTransitionElapsed: 1,
    laneTransitionDuration: 0.118,
    airJumpsRemaining: 0,
    droneActive: false,
    sneakersActive: false,
    activeBoardPerk: null,
  };
}

export function queuePlayerAction(state: PlayerKinematics, action: RunnerAction): void {
  if (action === 'none') return;
  // Horizontal and vertical commands can arrive together between physics ticks.
  if (action === 'left' || action === 'right') {
    if (state.laneQueue.length < 2) state.laneQueue.push(action === 'left' ? -1 : 1);
    return;
  }
  state.bufferedAction = action;
  state.bufferTimer = INPUT_BUFFER_TIME;
}

export function resolveSupportHeight(
  playerX: number,
  playerY: number,
  supports: SupportBox[],
  playerZ = 0,
  forgivingRoofSnap = false,
): number {
  let highest = 0;
  const snapTolerance = forgivingRoofSnap ? 0.5 : 0.45;
  for (let i = 0; i < supports.length; i++) {
    const s = supports[i];
    const laneCenter = LANE_POSITIONS[s.lane];
    if (Math.abs(playerX - laneCenter) > 1.42) continue;

    if (
      s.isRamp &&
      s.rampStartZ !== undefined &&
      s.rampEndZ !== undefined &&
      playerZ <= s.rampStartZ + 0.72 &&
      playerZ >= s.rampEndZ - 0.9
    ) {
      const span = Math.max(0.1, s.rampStartZ - s.rampEndZ);
      const t = Math.max(0, Math.min(1, (s.rampStartZ - playerZ) / span));
      const rampY = t * s.topY;
      if (playerY >= rampY - 1.12) {
        highest = Math.max(highest, rampY);
      }
    }

    if (playerZ <= s.zStart + 0.7 && playerZ >= s.zEnd - 0.55) {
      if (playerY >= s.topY - snapTolerance) {
        highest = Math.max(highest, s.topY);
      }
    }
  }
  return highest;
}

export interface PhysicsStepEvents {
  jumped: boolean;
  doubleJumped: boolean;
  landed: boolean;
  slammed: boolean;
  rolled: boolean;
  switchedLane: number;
}

const traction = {
  sunny: { slippery: false, laneDuration: 0.13 },
  light_rain: { slippery: false, laneDuration: 0.145 },
  heavy_monsoon: { slippery: true, laneDuration: 0.22 },
} as const;

export function getWeatherPhysicsProfile(weather: WeatherMode) {
  return traction[weather];
}

function beginLaneChange(state: PlayerKinematics, lane: number, duration: number, wet: boolean) {
  state.lane = lane;
  state.laneFromX = state.x;
  state.laneTargetX = LANE_POSITIONS[lane];
  state.laneTransitionElapsed = 0;
  state.laneTransitionDuration = duration;
  state.laneOvershoot = wet ? 0.14 * Math.sign(state.laneTargetX - state.x) : 0;
}

export function bounceFromHazard(state: PlayerKinematics, lane: number) {
  // A late dodge may already point away from the impact. Never send it back into the train.
  const direction = state.x < LANE_POSITIONS[lane] ? -1 : 1;
  const safeLane = Math.max(0, Math.min(2, lane + direction));
  state.laneQueue.length = 0;
  state.laneChangeCooldown = 0.075;
  beginLaneChange(state, safeLane, 0.12, false);
}

function smoothStep(t: number) {
  return t * t * (3 - 2 * t);
}

export function stepPlayerPhysics(
  state: PlayerKinematics,
  dt: number,
  supports: SupportBox[],
  weather: WeatherMode = 'sunny',
): PhysicsStepEvents {
  const events: PhysicsStepEvents = {
    jumped: false,
    doubleJumped: false,
    landed: false,
    slammed: false,
    rolled: false,
    switchedLane: 0,
  };

  const clampedDt = Math.max(0, Math.min(dt, 0.05));
  state.prevX = state.x;
  state.prevY = state.y;

  const weatherPhys = getWeatherPhysicsProfile(weather);
  const zapSideways = state.activeBoardPerk === 'zap_sideways';
  const superJump = state.sneakersActive || state.activeBoardPerk === 'super_jump';
  const hasDoubleJump = state.activeBoardPerk === 'double_jump';
  const smoothDrift = state.activeBoardPerk === 'smooth_drift';

  if (state.bufferTimer > 0) {
    state.bufferTimer -= clampedDt;
    if (state.bufferTimer <= 0) state.bufferedAction = 'none';
  }
  if (state.laneChangeCooldown > 0) {
    state.laneChangeCooldown = Math.max(0, state.laneChangeCooldown - clampedDt);
  }

  if (state.laneQueue.length && state.laneChangeCooldown <= 0) {
    const direction = state.laneQueue.shift()!;
    const lane = state.lane + direction;
    if (lane >= 0 && lane < LANE_POSITIONS.length) {
      const wet = weatherPhys.slippery && state.grounded && !state.droneActive && !zapSideways;
      state.laneChangeCooldown = zapSideways ? 0.04 : wet ? 0.11 : 0.09;
      beginLaneChange(state, lane, zapSideways ? 0.04 : weatherPhys.laneDuration, wet);
      events.switchedLane = direction;
    }
  }

  // Keep the curve chosen at takeoff through jumps and weather changes. Wet rails
  // add a short, bounded glide past the lane centre before easing back.
  if (state.laneTransitionElapsed < state.laneTransitionDuration) {
    state.laneTransitionElapsed = Math.min(
      state.laneTransitionDuration, state.laneTransitionElapsed + clampedDt,
    );
    const t = state.laneTransitionElapsed / state.laneTransitionDuration;
    const peak = state.laneTargetX + state.laneOvershoot;
    const arrival = state.laneOvershoot ? 0.72 : 1;
    state.x = t >= 1 ? state.laneTargetX
      : t <= arrival ? lerpNumber(state.laneFromX, peak, smoothStep(t / arrival))
      : lerpNumber(peak, state.laneTargetX, smoothStep((t - arrival) / (1 - arrival)));
  }
  state.vx = clampedDt > 0 ? (state.x - state.prevX) / clampedDt : 0;

  if (state.droneActive) {
    state.coyoteTimer = 0;
    state.rollOnLanding = false;
    state.bufferedAction = 'none';
    const flyAlpha = 1 - Math.exp(-8.5 * clampedDt);
    state.y += (DRONE_FLIGHT_Y - state.y) * flyAlpha;
    state.vy = 0;
    state.grounded = false;
    state.rolling = false;
    state.rollTimer = 0;
    const damp = 1 - Math.exp(-12 * clampedDt);
    state.scaleX += (1 - state.scaleX) * damp;
    state.scaleY += (1 - state.scaleY) * damp;
    state.scaleZ += (1 - state.scaleZ) * damp;
    return events;
  }

  if (state.grounded) {
    state.coyoteTimer = COYOTE_TIME;
    state.airJumpsRemaining = hasDoubleJump ? 1 : 0;
  } else {
    state.coyoteTimer = Math.max(0, state.coyoteTimer - clampedDt);
  }

  // Jump (including instant Roll-to-Jump cancel and mid-air Double Jump board perk)
  if (state.bufferedAction === 'jump') {
    if (state.grounded || state.coyoteTimer > 0) {
      state.vy = superJump ? SNEAKERS_JUMP_VELOCITY : JUMP_VELOCITY;
      state.grounded = false;
      state.coyoteTimer = 0;
      state.rolling = false;
      state.rollTimer = 0;
      state.scaleX = 0.8;
      state.scaleY = 1.26;
      state.scaleZ = 0.8;
      state.bufferedAction = 'none';
      state.bufferTimer = 0;
      state.rollOnLanding = false;
      events.jumped = true;
    } else if (hasDoubleJump && state.airJumpsRemaining > 0) {
      state.vy = DOUBLE_JUMP_VELOCITY;
      state.airJumpsRemaining -= 1;
      state.rolling = false;
      state.rollTimer = 0;
      state.scaleX = 0.82;
      state.scaleY = 1.22;
      state.scaleZ = 0.82;
      state.bufferedAction = 'none';
      state.bufferTimer = 0;
      state.rollOnLanding = false;
      events.jumped = true;
      events.doubleJumped = true;
    }
  }

  // Roll or instant Jump-to-Roll fast-fall slam
  if (state.bufferedAction === 'roll') {
    state.bufferedAction = 'none';
    state.bufferTimer = 0;
    if (!state.grounded) {
      state.rollOnLanding = true;
      state.coyoteTimer = 0;
      state.vy = FAST_FALL_VELOCITY;
      state.scaleX = 0.85;
      state.scaleY = 1.18;
      state.scaleZ = 0.85;
      events.slammed = true;
    } else {
      state.rolling = true;
      state.rollTimer = ROLL_DURATION;
      state.scaleX = 1.24;
      state.scaleY = 0.6;
      state.scaleZ = 1.18;
      events.rolled = true;
    }
  }

  if (state.rolling) {
    state.rollTimer -= clampedDt;
    if (state.rollTimer <= 0) {
      state.rolling = false;
      state.rollTimer = 0;
    }
  }

  const prevGrounded = state.grounded;
  const prevVy = state.vy;
  // Smooth Drift board perk gently slows falling descent (unless fast-fall slamming)
  const effectiveGravity =
    smoothDrift && state.vy < 0 && state.vy > FAST_FALL_VELOCITY * 0.75 ? GRAVITY * 0.52 : GRAVITY;
  state.y += state.vy * clampedDt + 0.5 * effectiveGravity * clampedDt * clampedDt;
  state.vy += effectiveGravity * clampedDt;

  const supportY = resolveSupportHeight(state.x, Math.max(state.prevY, state.y), supports, 0, superJump);
  if (state.y <= supportY && state.vy <= 0) {
    state.y = supportY;
    state.vy = 0;
    state.grounded = true;
    state.airJumpsRemaining = hasDoubleJump ? 1 : 0;
    if (!prevGrounded) {
      events.landed = true;
      const hardLand = prevVy < -24;
      state.scaleX = hardLand ? 1.32 : 1.2;
      state.scaleY = hardLand ? 0.7 : 0.8;
      state.scaleZ = hardLand ? 1.26 : 1.18;
      if (state.rollOnLanding) {
        state.rollOnLanding = false;
        state.rolling = true;
        state.rollTimer = ROLL_DURATION;
        events.rolled = true;
      }
    }
  } else {
    state.grounded = false;
  }

  const targetSx = state.rolling ? 1.12 : 1;
  const targetSy = state.rolling ? 0.56 : 1;
  const targetSz = state.rolling ? 1.12 : 1;
  const squashAlpha = 1 - Math.exp(-14 * clampedDt);
  state.scaleX += (targetSx - state.scaleX) * squashAlpha;
  state.scaleY += (targetSy - state.scaleY) * squashAlpha;
  state.scaleZ += (targetSz - state.scaleZ) * squashAlpha;

  return events;
}

export type HazardKind =
  | 'train_static'
  | 'train_ramp'
  | 'train_moving'
  | 'barrier_jump'
  | 'barricade_bbmp'
  | 'gantry_low'
  | 'pillar_narrow';

export interface HazardCollider {
  id: number;
  kind: HazardKind;
  lane: number;
  zStart: number;
  zEnd: number;
  prevZStart?: number;
  prevZEnd?: number;
  height: number;
  clearanceBottomY?: number;
  rampLength?: number;
  closeCallTriggered?: boolean;
}

export type HazardOutcome = 'none' | 'close_call' | 'stumble' | 'shield_break' | 'crash';

export interface HazardEvalContext {
  playerX: number;
  playerY: number;
  playerRolling: boolean;
  invincible: boolean;
  hoverboardActive: boolean;
  chaserClose: boolean;
}

export function evaluateHazardInteraction(
  ctx: HazardEvalContext,
  hazard: HazardCollider,
): HazardOutcome {
  if (ctx.invincible) return 'none';

  const laneX = LANE_POSITIONS[hazard.lane];
  const dx = Math.abs(ctx.playerX - laneX);
  const isTrain = hazard.kind.startsWith('train');
  const isPillar = hazard.kind === 'pillar_narrow';
  const playerHalfWidth = 0.48;
  const hazardHalfWidth = isTrain ? 1.24 : isPillar ? 0.62 : 1.08;
  const playerHeight = ctx.playerRolling ? 0.92 : 1.85;
  const playerTop = ctx.playerY + playerHeight;

  const effectiveFrontZ =
    hazard.kind === 'train_ramp' && hazard.rampLength
      ? hazard.zStart - hazard.rampLength
      : hazard.zStart;
  const prevEffectiveFrontZ =
    hazard.prevZStart !== undefined
      ? hazard.kind === 'train_ramp' && hazard.rampLength
        ? hazard.prevZStart - hazard.rampLength
        : hazard.prevZStart
      : effectiveFrontZ;
  const prevBackZ = hazard.prevZEnd ?? hazard.zEnd;

  const playerHalfZ = 0.48;
  const zNowOverlap = effectiveFrontZ >= -playerHalfZ && hazard.zEnd <= playerHalfZ;
  const zSweptThrough = prevEffectiveFrontZ < -playerHalfZ && hazard.zEnd > playerHalfZ;
  const zSweptFront =
    prevEffectiveFrontZ <= playerHalfZ &&
    effectiveFrontZ >= -playerHalfZ &&
    prevBackZ <= playerHalfZ;
  const zOverlap = zNowOverlap || zSweptThrough || zSweptFront;

  if (!zOverlap) {
    if (
      !hazard.closeCallTriggered &&
      hazard.zStart >= -0.3 &&
      hazard.zEnd <= 1.2 &&
      dx >= hazardHalfWidth + playerHalfWidth &&
      dx <= hazardHalfWidth + playerHalfWidth + 1.35 &&
      ctx.playerY < hazard.height
    ) {
      return 'close_call';
    }
    return 'none';
  }

  if (dx >= hazardHalfWidth + playerHalfWidth) {
    if (
      !hazard.closeCallTriggered &&
      dx <= hazardHalfWidth + playerHalfWidth + 1.25 &&
      ctx.playerY < hazard.height
    ) {
      return 'close_call';
    }
    return 'none';
  }

  if (hazard.kind === 'gantry_low') {
    const bottomClear = hazard.clearanceBottomY ?? 1.25;
    if (playerTop <= bottomClear) {
      return hazard.closeCallTriggered ? 'none' : 'close_call';
    }
    if (ctx.playerY >= hazard.height - 0.15) return 'none';
  } else if (isTrain) {
    if (ctx.playerY >= hazard.height - 0.45) return 'none';
  } else if (isPillar) {
    if (ctx.playerY >= hazard.height - 0.25) return 'none';
  } else {
    if (ctx.playerY >= hazard.height - 0.35) return 'none';
  }

  // Glancing side brush into train side or barrier outer edge triggers side-bump stumble
  const isTrainSideHit =
    isTrain &&
    dx > hazardHalfWidth - 0.18 &&
    effectiveFrontZ > 1.25 &&
    prevEffectiveFrontZ > 0.65;
  const isBarrierEdgeClip =
    !isTrain && !isPillar && dx > hazardHalfWidth + playerHalfWidth - 0.28;

  if (ctx.hoverboardActive) return 'shield_break';
  if ((isTrainSideHit || isBarrierEdgeClip) && !ctx.chaserClose) return 'stumble';
  return 'crash';
}

export function getZoneForDistance(distanceMeters: number): ZoneMode {
  return Math.floor(Math.max(0, distanceMeters) / ZONE_DISTANCE_INTERVAL) % 2 === 0
    ? 'elevated'
    : 'underground';
}

export function getWeatherForDistance(distanceMeters: number, zone: ZoneMode): WeatherMode {
  if (zone === 'underground') return 'sunny';
  const cycle = Math.floor(Math.max(0, distanceMeters) / WEATHER_CYCLE_DISTANCE) % 3;
  return cycle === 0 ? 'sunny' : cycle === 1 ? 'light_rain' : 'heavy_monsoon';
}

export function getRunSpeed(
  distanceMeters: number,
  kaapiBoostActive: boolean,
  headstartActive = false,
): number {
  const base = Math.min(46, 22 + distanceMeters * 0.0145);
  if (headstartActive) return Math.max(58, base * 2.15);
  return kaapiBoostActive ? base * 1.65 : base;
}

export function getPowerUpDuration(profile: PlayerProfile, key: UpgradeKey): number {
  const def = UPGRADES.find((u) => u.key === key);
  if (!def) return 6;
  const level = Math.max(1, Math.min(def.maxLevel, profile.upgrades[key] ?? 1));
  return def.baseDuration + (level - 1) * def.perLevelBonus;
}

export function getUpgradeCost(profile: PlayerProfile, key: UpgradeKey): number | null {
  const def = UPGRADES.find((u) => u.key === key);
  if (!def) return null;
  const level = profile.upgrades[key] ?? 1;
  if (level >= def.maxLevel) return null;
  return Math.round(def.baseCost * Math.pow(1.65, level - 1));
}

export function getEffectiveMultiplier(profile: PlayerProfile): number {
  const completedCount = profile.missions.filter((m) => m.completed).length;
  return Math.max(1, profile.missionTier + Math.floor(completedCount / 3));
}

export function lerpNumber(a: number, b: number, alpha: number): number {
  return a + (b - a) * alpha;
}

export function purchaseOrSelectCharacter(
  profile: PlayerProfile,
  id: CharacterId,
): { profile: PlayerProfile; changed: boolean } {
  const def = CHARACTERS.find((c) => c.id === id);
  if (!def) return { profile, changed: false };
  if (profile.unlockedCharacters.includes(id)) {
    return {
      profile: { ...profile, selectedCharacter: id },
      changed: profile.selectedCharacter !== id,
    };
  }
  if (profile.tokens < def.cost) return { profile, changed: false };
  return {
    profile: {
      ...profile,
      tokens: profile.tokens - def.cost,
      unlockedCharacters: [...profile.unlockedCharacters, id],
      selectedCharacter: id,
    },
    changed: true,
  };
}

export function purchaseOrSelectHoverboard(
  profile: PlayerProfile,
  id: HoverboardId,
): { profile: PlayerProfile; changed: boolean } {
  const def = HOVERBOARDS.find((h) => h.id === id);
  if (!def) return { profile, changed: false };
  if (profile.unlockedHoverboards.includes(id)) {
    return {
      profile: { ...profile, selectedHoverboard: id },
      changed: profile.selectedHoverboard !== id,
    };
  }
  if (profile.tokens < def.cost) return { profile, changed: false };
  return {
    profile: {
      ...profile,
      tokens: profile.tokens - def.cost,
      unlockedHoverboards: [...profile.unlockedHoverboards, id],
      selectedHoverboard: id,
    },
    changed: true,
  };
}

export function purchaseUpgrade(
  profile: PlayerProfile,
  key: UpgradeKey,
): { profile: PlayerProfile; changed: boolean } {
  const cost = getUpgradeCost(profile, key);
  if (cost === null || profile.tokens < cost) return { profile, changed: false };
  return {
    profile: {
      ...profile,
      tokens: profile.tokens - cost,
      upgrades: {
        ...profile.upgrades,
        [key]: (profile.upgrades[key] ?? 1) + 1,
      },
    },
    changed: true,
  };
}

export interface RunSummary {
  score: number;
  distance: number;
  tokensCollected: number;
  stationsPassed: number;
  kaapiUsed: number;
  closeCalls: number;
  mysteryBoxes?: number;
  mysteryRewardLabel?: string;
  mysteryBonusTokens?: number;
}

export function applyRunToProfile(
  profile: PlayerProfile,
  run: RunSummary,
): { profile: PlayerProfile; newlyCompletedMissions: string[]; bonusTokens: number } {
  let bonusTokens = run.mysteryBonusTokens ?? 0;
  const newlyCompletedMissions: string[] = [];

  const updatedMissions = profile.missions.map((m) => {
    if (m.completed) return m;
    let delta = 0;
    if (m.metric === 'tokens') delta = run.tokensCollected;
    else if (m.metric === 'stations') delta = run.stationsPassed;
    else if (m.metric === 'kaapi') delta = run.kaapiUsed;
    else if (m.metric === 'closeCalls') delta = run.closeCalls;

    const nextProgress = Math.min(m.target, m.progress + delta);
    const nowDone = nextProgress >= m.target;
    if (nowDone && !m.completed) {
      bonusTokens += m.rewardTokens;
      newlyCompletedMissions.push(m.label);
    }
    return { ...m, progress: nextProgress, completed: nowDone };
  });

  const allCompleted = updatedMissions.every((m) => m.completed);
  const nextTier = allCompleted ? profile.missionTier + 1 : profile.missionTier;
  const finalMissions = allCompleted ? createMissionsForTier(nextTier) : updatedMissions;

  return {
    profile: {
      ...profile,
      tokens: profile.tokens + run.tokensCollected + bonusTokens,
      highScore: Math.max(profile.highScore, Math.round(run.score)),
      bestDistance: Math.max(profile.bestDistance, Math.round(run.distance)),
      missionTier: nextTier,
      missions: finalMissions,
    },
    newlyCompletedMissions,
    bonusTokens,
  };
}

/**
 * Exact 1:1 world-locked UV offset delta for scrolling the viaduct track texture
 * so rails & concrete plinths move at the exact physical speed of trains and piers
 * with zero stroboscopic flicker or sliding.
 */
export function computeTrackUvOffsetDelta(
  forwardStep: number,
  tileWorldLength = TRACK_TILE_WORLD_LENGTH,
): number {
  if (tileWorldLength <= 0) return 0;
  return forwardStep / tileWorldLength;
}

/**
 * Resolves the authentic next station ahead after passing/departing `currentStationId`,
 * guaranteeing that entering a station (e.g. MG Road) NEVER announces itself as "Next station".
 */
export function getNextUpcomingStation(
  currentStationId: string,
  upcomingZone: ZoneMode,
  nextZoneIndexOverride?: number,
): MetroStation {
  const list = upcomingZone === 'elevated' ? ELEVATED_STATIONS : UNDERGROUND_STATIONS;
  if (typeof nextZoneIndexOverride === 'number' && nextZoneIndexOverride >= 0) {
    const candidate = list[nextZoneIndexOverride % list.length];
    if (candidate.id !== currentStationId) return candidate;
  }
  const idx = list.findIndex((s) => s.id === currentStationId);
  if (idx >= 0) {
    return list[(idx + 1) % list.length];
  }
  return list[0];
}
