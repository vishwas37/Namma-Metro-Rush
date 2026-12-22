import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FIXED_DT,
  SimulationClock,
  bounceFromHazard,
  getBoardCooldown,
  LANE_POSITIONS,
  TRACK_TILE_WORLD_LENGTH,
  TRAIN_ROOF_Y,
  WEATHER_CYCLE_DISTANCE,
  ZONE_DISTANCE_INTERVAL,
  applyRunToProfile,
  classifySwipeGesture,
  computeCameraFraming,
  computeTrackUvOffsetDelta,
  createInitialPlayerKinematics,
  evaluateHazardInteraction,
  getEffectiveMultiplier,
  getNextUpcomingStation,
  getPowerUpDuration,
  getWeatherForDistance,
  getWeatherPhysicsProfile,
  getZoneForDistance,
  purchaseOrSelectCharacter,
  purchaseOrSelectHoverboard,
  purchaseUpgrade,
  queuePlayerAction,
  resolveSupportHeight,
  stepPlayerPhysics,
  type HazardCollider,
  type SupportBox,
} from './simulation';
import { createDefaultProfile } from './catalog';

test('mobile portrait vs desktop camera framing widens FOV and pulls camera back on portrait', () => {
  const mobile = computeCameraFraming(390, 844);
  const desktop = computeCameraFraming(1440, 900);
  assert.ok(mobile.fov > desktop.fov, 'Portrait mobile needs wider FOV so all 3 lanes stay visible');
  assert.ok(mobile.chaseZ > desktop.chaseZ, 'Portrait mobile pulls chase camera back');
  assert.ok(mobile.lobbyRadius > desktop.lobbyRadius, 'Portrait lobby pulls back to frame runner + train');
});

test('swipe classifier uses 40px threshold, rejects jitter, and resolves all 4 directions cleanly', () => {
  assert.equal(classifySwipeGesture(10, 8), 'none');
  assert.equal(classifySwipeGesture(28, 5), 'none');
  assert.equal(classifySwipeGesture(-46, 10), 'left');
  assert.equal(classifySwipeGesture(48, -12), 'right');
  assert.equal(classifySwipeGesture(6, -44), 'jump');
  assert.equal(classifySwipeGesture(-5, 45), 'roll');
});

test('lane switching, jump buffering, fast-fall slam, and ramp roof running work seamlessly', () => {
  const p = createInitialPlayerKinematics();
  queuePlayerAction(p, 'right');
  const sw = stepPlayerPhysics(p, 0.016, []);
  assert.equal(sw.switchedLane, 1);
  assert.equal(p.lane, 2);

  queuePlayerAction(p, 'jump');
  const jp = stepPlayerPhysics(p, 0.016, []);
  assert.equal(jp.jumped, true);

  for (let i = 0; i < 4; i++) stepPlayerPhysics(p, 0.016, []);
  queuePlayerAction(p, 'roll');
  const slam = stepPlayerPhysics(p, 0.016, []);
  assert.equal(slam.slammed, true);

  let landed = false;
  for (let i = 0; i < 20; i++) {
    if (stepPlayerPhysics(p, 0.016, []).landed) {
      landed = true;
      break;
    }
  }
  assert.equal(landed, true);
  assert.equal(p.rolling, true);

  const supports: SupportBox[] = [
    {
      lane: 1,
      zStart: 4,
      zEnd: -12,
      topY: TRAIN_ROOF_Y,
      isRamp: true,
      rampStartZ: 10,
      rampEndZ: 4,
    },
  ];
  assert.ok(Math.abs(resolveSupportHeight(0, 1.5, supports, 7) - TRAIN_ROOF_Y * 0.5) < 0.05);
  assert.equal(resolveSupportHeight(0, TRAIN_ROOF_Y, supports, 0), TRAIN_ROOF_Y);
});

test('hazard collisions prevent train tunneling/pass-through and support shield, side stumble, and close calls', () => {
  const gantry: HazardCollider = {
    id: 1,
    kind: 'gantry_low',
    lane: 1,
    zStart: 0.3,
    zEnd: -0.3,
    height: 3.3,
    clearanceBottomY: 1.3,
  };
  assert.equal(
    evaluateHazardInteraction(
      { playerX: 0, playerY: 0, playerRolling: true, invincible: false, hoverboardActive: false, chaserClose: false },
      gantry,
    ),
    'close_call',
  );
  assert.equal(
    evaluateHazardInteraction(
      { playerX: 0, playerY: 0, playerRolling: false, invincible: false, hoverboardActive: false, chaserClose: false },
      gantry,
    ),
    'crash',
  );

  // Fast moving train crossing Z=0 in a single frame must NEVER tunnel through the player
  const fastTrain: HazardCollider = {
    id: 2,
    kind: 'train_moving',
    lane: 1,
    prevZStart: -1.4,
    prevZEnd: -19.4,
    zStart: 1.2,
    zEnd: -16.8,
    height: TRAIN_ROOF_Y,
  };
  assert.equal(
    evaluateHazardInteraction(
      { playerX: 0, playerY: 0, playerRolling: false, invincible: false, hoverboardActive: false, chaserClose: false },
      fastTrain,
    ),
    'crash',
  );
  assert.equal(
    evaluateHazardInteraction(
      { playerX: 0, playerY: 0, playerRolling: false, invincible: false, hoverboardActive: true, chaserClose: false },
      fastTrain,
    ),
    'shield_break',
  );

  // Glancing side brush against the middle of a train triggers side stumble (never ghosting)
  const sideTrain: HazardCollider = {
    id: 3,
    kind: 'train_static',
    lane: 1,
    prevZStart: 3.5,
    prevZEnd: -12.5,
    zStart: 5.0,
    zEnd: -11.0,
    height: TRAIN_ROOF_Y,
  };
  assert.equal(
    evaluateHazardInteraction(
      { playerX: 1.35, playerY: 0, playerRolling: false, invincible: false, hoverboardActive: false, chaserClose: false },
      sideTrain,
    ),
    'stumble',
  );
});

test('zone transitions, weather cycling, slippery Heavy Monsoon floor, shop unlocks, and mission multipliers work end-to-end', () => {
  assert.equal(getZoneForDistance(0), 'elevated');
  assert.equal(getZoneForDistance(ZONE_DISTANCE_INTERVAL + 5), 'underground');

  // Weather cycles cleanly: Sunny -> Light Rain -> Heavy Monsoon -> Sunny
  assert.equal(getWeatherForDistance(0, 'elevated'), 'sunny');
  assert.equal(getWeatherForDistance(WEATHER_CYCLE_DISTANCE + 10, 'elevated'), 'light_rain');
  assert.equal(getWeatherForDistance(WEATHER_CYCLE_DISTANCE * 2 + 10, 'elevated'), 'heavy_monsoon');
  assert.equal(getWeatherForDistance(WEATHER_CYCLE_DISTANCE * 3 + 10, 'elevated'), 'sunny');
  assert.equal(getWeatherForDistance(WEATHER_CYCLE_DISTANCE * 2 + 10, 'underground'), 'sunny');

  assert.equal(getWeatherPhysicsProfile('sunny').slippery, false);
  assert.equal(getWeatherPhysicsProfile('light_rain').slippery, false);
  assert.equal(getWeatherPhysicsProfile('heavy_monsoon').slippery, true);

  // Heavy Monsoon produces a slightly slippery wet-rail slide vs crisp Sunny traction
  const sunnyRunner = createInitialPlayerKinematics();
  const monsoonRunner = createInitialPlayerKinematics();
  queuePlayerAction(sunnyRunner, 'right');
  queuePlayerAction(monsoonRunner, 'right');

  stepPlayerPhysics(sunnyRunner, 0.04, [], 'sunny');
  stepPlayerPhysics(monsoonRunner, 0.04, [], 'heavy_monsoon');
  assert.ok(
    monsoonRunner.x < sunnyRunner.x,
    'Heavy Monsoon wet floor should have lower initial lateral grip than Sunny',
  );

  // Monsoon runner experiences a subtle wet overshoot past target lane before settling cleanly
  let maxX = monsoonRunner.x;
  for (let i = 0; i < 60; i++) {
    stepPlayerPhysics(monsoonRunner, 0.016, [], 'heavy_monsoon');
    if (monsoonRunner.x > maxX) maxX = monsoonRunner.x;
  }
  assert.ok(
    maxX > LANE_POSITIONS[2] + 0.04 && maxX <= 3.55,
    'Heavy Monsoon should create a controlled slippery overshoot within viaduct bounds',
  );
  assert.ok(
    Math.abs(monsoonRunner.x - LANE_POSITIONS[2]) < 0.05,
    'Heavy Monsoon runner should settle cleanly back onto the target lane',
  );

  let profile = createDefaultProfile();
  profile.tokens = 500;
  profile = purchaseOrSelectCharacter(profile, 'skater').profile;
  profile = purchaseOrSelectHoverboard(profile, 'bmtc_volvo').profile;
  const durBefore = getPowerUpDuration(profile, 'kaapi');
  profile = purchaseUpgrade(profile, 'kaapi').profile;
  assert.ok(getPowerUpDuration(profile, 'kaapi') > durBefore);

  const res = applyRunToProfile(profile, {
    score: 5200,
    distance: 780,
    tokensCollected: 45,
    stationsPassed: 3,
    kaapiUsed: 1,
    closeCalls: 4,
  });
  assert.equal(getEffectiveMultiplier(res.profile), 2);
  assert.ok(res.bonusTokens > 0);
});

test('entering MG Road never announces MG Road as next station and track UV scrolls 1:1 with world units', () => {
  const afterIndiranagar = getNextUpcomingStation('indiranagar', 'elevated');
  assert.equal(afterIndiranagar.id, 'mg_road');

  const afterMgRoad = getNextUpcomingStation('mg_road', 'elevated');
  assert.notEqual(afterMgRoad.id, 'mg_road', 'Entering MG Road must never announce MG Road as next station');
  assert.equal(afterMgRoad.id, 'jayanagar');

  const enteringTunnel = getNextUpcomingStation('mg_road', 'underground', 0);
  assert.equal(enteringTunnel.id, 'majestic');

  // Track UV scroll delta matches 1 full repeat per TRACK_TILE_WORLD_LENGTH (20m)
  assert.equal(computeTrackUvOffsetDelta(TRACK_TILE_WORLD_LENGTH), 1);
  assert.ok(Math.abs(computeTrackUvOffsetDelta(1) - 0.05) < 1e-9);
});

test('jump and two rapid lane commands survive a single render frame', () => {
  const p = createInitialPlayerKinematics();
  queuePlayerAction(p, 'left');
  for (let i = 0; i < 20; i++) stepPlayerPhysics(p, FIXED_DT, []);
  queuePlayerAction(p, 'right');
  queuePlayerAction(p, 'jump');
  queuePlayerAction(p, 'right');
  const first = stepPlayerPhysics(p, FIXED_DT, []);
  assert.equal(first.jumped, true);
  assert.equal(first.switchedLane, 1);
  for (let i = 0; i < 35; i++) stepPlayerPhysics(p, FIXED_DT, []);
  assert.equal(p.x, LANE_POSITIONS[2]);
  assert.ok(p.y > 2.5);
});

test('one airborne roll produces one slam and one landing roll while changing lanes', () => {
  const p = createInitialPlayerKinematics();
  queuePlayerAction(p, 'jump');
  for (let i = 0; i < 40; i++) stepPlayerPhysics(p, FIXED_DT, []);
  queuePlayerAction(p, 'roll');
  let slams = 0;
  let rolls = 0;
  for (let i = 0; i < 25; i++) {
    if (i === 1) queuePlayerAction(p, 'left');
    const step = stepPlayerPhysics(p, FIXED_DT, []);
    if (step.slammed) slams++;
    if (step.rolled) {
      assert.ok(step.landed);
      rolls++;
    }
  }
  assert.deepEqual([slams, rolls, p.rolling, p.lane], [1, 1, true, 0]);
});

test('monsoon lane glide stays continuous through takeoff and a weather change', () => {
  const p = createInitialPlayerKinematics();
  queuePlayerAction(p, 'right');
  for (let i = 0; i < 36; i++) {
    if (i === 10) queuePlayerAction(p, 'jump');
    stepPlayerPhysics(p, FIXED_DT, [], i < 14 ? 'heavy_monsoon' : 'sunny');
    assert.ok(Math.abs(p.x - p.prevX) < 0.3);
    assert.ok(p.x >= 0 && p.x <= LANE_POSITIONS[2] + 0.15);
  }
  assert.equal(p.x, LANE_POSITIONS[2]);
});

test('late dodge and queued inputs cannot bounce the player back into the train', () => {
  const p = createInitialPlayerKinematics();
  queuePlayerAction(p, 'right');
  for (let i = 0; i < 8; i++) stepPlayerPhysics(p, FIXED_DT, []);
  queuePlayerAction(p, 'left');
  bounceFromHazard(p, 1);
  for (let i = 0; i < 20; i++) stepPlayerPhysics(p, FIXED_DT, []);
  assert.equal(p.x, LANE_POSITIONS[2]);
});

test('fast-fall lands on a crossed roof without teleporting from below', () => {
  const roof = [{ lane: 1, zStart: 2, zEnd: -12, topY: TRAIN_ROOF_Y }];
  const p = createInitialPlayerKinematics();
  p.y = TRAIN_ROOF_Y + 0.1;
  p.grounded = false;
  queuePlayerAction(p, 'roll');
  assert.ok(stepPlayerPhysics(p, 0.04, roof).landed);
  assert.equal(p.y, TRAIN_ROOF_Y);
  assert.equal(resolveSupportHeight(0, TRAIN_ROOF_Y - 0.75, roof), 0);
});

test('the same inputs at 30, 60, 90, 120 and 144 Hz give identical physics', () => {
  function replay(hz: number) {
    const clock = new SimulationClock();
    const p = createInitialPlayerKinematics();
    let ticks = 0;
    for (let frame = 0; frame < hz; frame++) {
      clock.advance(1 / hz, dt => {
        if (ticks === 0) queuePlayerAction(p, 'right');
        if (ticks === 50) queuePlayerAction(p, 'jump');
        if (ticks === 110) queuePlayerAction(p, 'left');
        stepPlayerPhysics(p, dt, []);
        ticks++;
        return true;
      });
    }
    assert.equal(ticks, 120);
    return p;
  }
  const reference = replay(120);
  for (const hz of [30, 60, 90, 144]) assert.deepEqual(replay(hz), reference);
});

test('clock limits catch-up, stops at a crash and drops residual time on restart', () => {
  const clock = new SimulationClock();
  let ticks = 0;
  clock.advance(5, () => { ticks++; return true; });
  assert.equal(ticks, 12);
  assert.equal(clock.advance(0.06, () => { ticks++; return false; }), 1);
  assert.equal(ticks, 13);
  clock.advance(FIXED_DT * 0.7, () => true);
  clock.reset();
  assert.equal(clock.advance(FIXED_DT / 2, () => assert.fail('stale time')), 0.5);
});

test('upgrading the board reduces recharge time in the shared cooldown model', () => {
  const profile = createDefaultProfile();
  const initial = getBoardCooldown(profile);
  profile.upgrades.hoverboard = 5;
  assert.ok(getBoardCooldown(profile) < initial);
  assert.ok(getBoardCooldown(profile) >= 6);
});
