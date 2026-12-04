// Starlight Expedition — the game: state, physics, rendering, input and shots.
// Original code. 2D canvas, offline, seeded procedural galaxy, keyboard + mouse.

import { generateGalaxy, planetPosition, moonPosition, allPlanets, surveyedSystems, WORLD_W, WORLD_H } from './world.js';
import { sfx, unlockAudio } from './audio.js';
import { clamp, lerp, dist, mulberry32, TAU } from './rng.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;

const SHIP_RADIUS = 14;
const THRUST_ACCEL = 260;
const TURN_RATE = 3.4;
const MAX_SPEED = 340;
const FUEL_BURN = 3.0;
const SCAN_RANGE = 220;
const SCAN_TIME = 2.0;
const ANOMALY_SCAN_TIME = 1.5;

function hashString(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function createGame(canvas) {
  const ctx = canvas.getContext('2d');
  const params = new URLSearchParams(window.location.search);
  const seed = Number.parseInt(params.get('seed') ?? '1', 10) || 1;
  const shot = params.get('shot');
  const shotMode = shot === 'start' || shot === 'play' || shot === 'scan' || shot === 'end';

  let galaxy = generateGalaxy(seed);
  let state = freshState();

  function freshState() {
    const s0 = galaxy.systems[0];
    return {
      screen: 'title',
      time: 0,
      ship: {
        x: galaxy.station.x + 90,
        y: galaxy.station.y + 60,
        vx: 0,
        vy: 0,
        angle: -Math.PI / 2,
      },
      fuel: 100,
      hull: 100,
      he3: 0,
      xeno: 0,
      data: 0,
      waypoint: null,
      scanning: null,
      log: [],
      cam: { x: WORLD_W / 2, y: WORLD_H / 2, zoom: 0.32 },
      minimap: false,
      docked: false,
      dockAnnounced: false,
      collideCooldown: 0,
      thrusting: false,
      turning: 0,
      loseReason: '',
      scans: 0,
      distance: 0,
      particles: [],
      scanBeepAt: 0,
      startedAt: 0,
    };
  }

  function log(msg) {
    state.log.push(msg);
    if (state.log.length > 40) state.log.shift();
  }

  function reset() {
    galaxy = generateGalaxy(seed);
    state = freshState();
    state.screen = 'playing';
    state.startedAt = state.time;
    log('Expedition launched — SS Wayfinder leaving Haven Station.');
    log('Survey every planet in all 6 systems to complete the expedition.');
  }

  function surveyCount() {
    return allPlanets(galaxy).filter((p) => p.scanned).length;
  }

  function totalPlanets() {
    return allPlanets(galaxy).length;
  }

  function nearestPlanet(x, y, maxDist) {
    let best = null;
    let bestD = maxDist;
    for (const sys of galaxy.systems) {
      for (const p of sys.planets) {
        if (p.scanned) continue;
        const pos = planetPosition(sys, p, state.time);
        const d = dist(x, y, pos.x, pos.y);
        if (d < bestD) {
          bestD = d;
          best = { sys, planet: p, pos };
        }
      }
    }
    return best;
  }

  function nearestAnomaly(x, y, maxDist) {
    let best = null;
    let bestD = maxDist;
    for (const sys of galaxy.systems) {
      const a = sys.anomaly;
      if (a.scanned) continue;
      const d = dist(x, y, a.x, a.y);
      if (d < bestD) {
        bestD = d;
        best = { sys, anomaly: a };
      }
    }
    return best;
  }

  function tryScan() {
    if (state.screen !== 'playing' || state.scanning) return;
    const { x, y } = state.ship;
    const target = nearestPlanet(x, y, SCAN_RANGE);
    if (target) {
      if (state.fuel < 2) {
        log('Not enough fuel to run the survey array.');
        return;
      }
      state.fuel -= 2;
      state.scanning = { kind: 'planet', sys: target.sys, planet: target.planet, progress: 0, duration: SCAN_TIME };
      sfx.scanStart();
      return;
    }
    const anom = nearestAnomaly(x, y, SCAN_RANGE);
    if (anom) {
      if (state.fuel < 2) {
        log('Not enough fuel to run the survey array.');
        return;
      }
      state.fuel -= 2;
      state.scanning = { kind: 'anomaly', sys: anom.sys, anomaly: anom.anomaly, progress: 0, duration: ANOMALY_SCAN_TIME };
      sfx.scanStart();
      return;
    }
    log('No survey target in range — fly closer to a planet or anomaly.');
  }

  function finishScan() {
    const sc = state.scanning;
    if (!sc) return;
    state.scanning = null;
    state.scans++;
    if (sc.kind === 'planet') {
      const p = sc.planet;
      p.scanned = true;
      state.data += p.data;
      state.he3 += p.he3;
      state.xeno += p.xeno;
      log(`Surveyed ${p.name} (${p.type}) — +${p.data} data${p.he3 ? `, +${p.he3} He-3` : ''}${p.xeno ? `, +${p.xeno} Xenocrystals` : ''}.`);
      sfx.scanDone();
    } else {
      const a = sc.anomaly;
      a.scanned = true;
      state.data += a.data;
      log(`${a.note} — +${a.data} data.`);
      sfx.scanDone();
    }
    if (surveyCount() === totalPlanets()) {
      state.screen = 'win';
      sfx.win();
      log('Expedition complete — all 6 systems surveyed.');
    }
  }

  function lose(reason) {
    if (state.screen !== 'playing') return;
    state.screen = 'lose';
    state.loseReason = reason;
    sfx.lose();
    log(reason === 'fuel' ? 'Fuel exhausted — SS Wayfinder is stranded.' : 'Hull breached — SS Wayfinder is lost.');
  }

  function update(dt) {
    state.time += dt;
    if (state.screen !== 'playing') return;
    const ship = state.ship;
    const keys = input.keys;

    // Rotation.
    let turn = 0;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) turn -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) turn += 1;
    state.turning = turn;
    ship.angle += turn * TURN_RATE * dt;

    // Thrust: manual or waypoint autopilot.
    let thrust = keys.has('KeyW') || keys.has('ArrowUp');
    if (state.waypoint) {
      const d = dist(ship.x, ship.y, state.waypoint.x, state.waypoint.y);
      if (d < 30) {
        state.waypoint = null;
      } else {
        const want = Math.atan2(state.waypoint.y - ship.y, state.waypoint.x - ship.x);
        let diff = want - ship.angle;
        while (diff > Math.PI) diff -= TAU;
        while (diff < -Math.PI) diff += TAU;
        ship.angle += clamp(diff, -TURN_RATE * dt, TURN_RATE * dt);
        if (Math.abs(diff) < 0.6) thrust = true;
      }
    }
    state.thrusting = thrust && state.fuel > 0;
    if (state.thrusting) {
      ship.vx += Math.cos(ship.angle) * THRUST_ACCEL * dt;
      ship.vy += Math.sin(ship.angle) * THRUST_ACCEL * dt;
      state.fuel = Math.max(0, state.fuel - FUEL_BURN * dt);
      spawnExhaust();
      if (state.fuel <= 0) {
        lose('fuel');
        return;
      }
    }
    // Brake.
    if (keys.has('KeyS') || keys.has('ArrowDown')) {
      ship.vx *= Math.max(0, 1 - 2.4 * dt);
      ship.vy *= Math.max(0, 1 - 2.4 * dt);
    }
    // Mild drag and speed cap.
    ship.vx *= Math.max(0, 1 - 0.1 * dt);
    ship.vy *= Math.max(0, 1 - 0.1 * dt);
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > MAX_SPEED) {
      ship.vx = (ship.vx / speed) * MAX_SPEED;
      ship.vy = (ship.vy / speed) * MAX_SPEED;
    }
    const prevX = ship.x;
    const prevY = ship.y;
    ship.x += ship.vx * dt;
    ship.y += ship.vy * dt;
    state.distance += dist(prevX, prevY, ship.x, ship.y);
    // World bounds: soft bounce.
    if (ship.x < 40) { ship.x = 40; ship.vx = Math.abs(ship.vx) * 0.5; }
    if (ship.x > WORLD_W - 40) { ship.x = WORLD_W - 40; ship.vx = -Math.abs(ship.vx) * 0.5; }
    if (ship.y < 40) { ship.y = 40; ship.vy = Math.abs(ship.vy) * 0.5; }
    if (ship.y > WORLD_H - 40) { ship.y = WORLD_H - 40; ship.vy = -Math.abs(ship.vy) * 0.5; }

    // Collisions with planets, stars, asteroids.
    state.collideCooldown = Math.max(0, state.collideCooldown - dt);
    if (state.collideCooldown <= 0) {
      for (const sys of galaxy.systems) {
        const starD = dist(ship.x, ship.y, sys.star.x, sys.star.y);
        if (starD < sys.star.radius + SHIP_RADIUS) {
          collide(sys.star.x, sys.star.y, 15, 'star');
          break;
        }
        for (const p of sys.planets) {
          const pos = planetPosition(sys, p, state.time);
          if (dist(ship.x, ship.y, pos.x, pos.y) < p.radius + SHIP_RADIUS) {
            collide(pos.x, pos.y, 8, 'planet');
            break;
          }
        }
        for (const a of sys.asteroids) {
          if (dist(ship.x, ship.y, a.x, a.y) < a.radius + SHIP_RADIUS) {
            collide(a.x, a.y, 5, 'asteroid');
            break;
          }
        }
      }
    }
    // Asteroids drift whether or not a collision just happened.
    for (const sys of galaxy.systems) {
      for (const a of sys.asteroids) {
        a.x += a.vx * dt;
        a.y += a.vy * dt;
        a.rot += a.spin * dt;
        if (a.x < sys.star.x - 780) a.x = sys.star.x + 780;
        if (a.x > sys.star.x + 780) a.x = sys.star.x - 780;
        if (a.y < sys.star.y - 780) a.y = sys.star.y + 780;
        if (a.y > sys.star.y + 780) a.y = sys.star.y - 780;
      }
    }

    // Haven Station: refuel and repair in range.
    const st = galaxy.station;
    const stD = dist(ship.x, ship.y, st.x, st.y);
    if (stD < 170) {
      if (!state.docked) {
        state.docked = true;
        if (!state.dockAnnounced) {
          log('Docked at Haven Station — refuelling and repairing hull.');
          state.dockAnnounced = true;
          sfx.dock();
        }
      }
      state.fuel = Math.min(100, state.fuel + 25 * dt);
      state.hull = Math.min(100, state.hull + 4 * dt);
    } else {
      state.docked = false;
      state.dockAnnounced = false;
    }

    // Scanning progress.
    if (state.scanning) {
      const sc = state.scanning;
      const targetPos = sc.kind === 'planet'
        ? planetPosition(sc.sys, sc.planet, state.time)
        : { x: sc.anomaly.x, y: sc.anomaly.y };
      if (dist(ship.x, ship.y, targetPos.x, targetPos.y) > SCAN_RANGE + 60) {
        state.scanning = null;
        log('Survey interrupted — target out of range.');
      } else {
        sc.progress += dt / sc.duration;
        if (state.time - state.scanBeepAt > 0.5) {
          state.scanBeepAt = state.time;
          sfx.scanTick();
        }
        spawnScanSparkles(targetPos);
        if (sc.progress >= 1) finishScan();
      }
    }

    // Particles.
    for (const pt of state.particles) {
      pt.life -= dt;
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
    }
    state.particles = state.particles.filter((pt) => pt.life > 0);
    if (state.particles.length > 220) state.particles.length = 220;

    // Camera follows the ship.
    const cam = state.cam;
    cam.zoom = 1;
    cam.x = lerp(cam.x, ship.x, Math.min(1, 4 * dt));
    cam.y = lerp(cam.y, ship.y, Math.min(1, 4 * dt));
  }

  function collide(cx, cy, damage, what) {
    const ship = state.ship;
    const d = Math.max(1, dist(ship.x, ship.y, cx, cy));
    const nx = (ship.x - cx) / d;
    const ny = (ship.y - cy) / d;
    ship.x = cx + nx * (SHIP_RADIUS + (what === 'star' ? 70 : 40));
    ship.y = cy + ny * (SHIP_RADIUS + (what === 'star' ? 70 : 40));
    const dot = ship.vx * nx + ship.vy * ny;
    if (dot < 0) {
      ship.vx -= 1.6 * dot * nx;
      ship.vy -= 1.6 * dot * ny;
    }
    state.hull = Math.max(0, state.hull - damage);
    state.collideCooldown = 0.8;
    sfx.thud();
    log(`Collision with ${what === 'star' ? 'a star' : what === 'planet' ? 'a planet' : 'an asteroid'} — hull -${damage}.`);
    if (state.hull <= 0) lose('hull');
  }

  function spawnExhaust() {
    const ship = state.ship;
    const back = ship.angle + Math.PI;
    state.particles.push({
      x: ship.x + Math.cos(back) * 16,
      y: ship.y + Math.sin(back) * 16,
      vx: Math.cos(back) * 60 + (Math.random() - 0.5) * 30,
      vy: Math.sin(back) * 60 + (Math.random() - 0.5) * 30,
      life: 0.45,
      max: 0.45,
      color: '#ffb347',
      size: 3,
    });
  }

  function spawnScanSparkles(targetPos) {
    const rng = mulberry32(Math.floor(state.time * 60) + 7);
    state.particles.push({
      x: targetPos.x + (rng() - 0.5) * 50,
      y: targetPos.y + (rng() - 0.5) * 50,
      vx: (rng() - 0.5) * 20,
      vy: (rng() - 0.5) * 20,
      life: 0.5,
      max: 0.5,
      color: '#7fd8ff',
      size: 2,
    });
  }

  // ---------------------------------------------------------- rendering

  function toScreen(wx, wy) {
    const cam = state.cam;
    return {
      x: (wx - cam.x) * cam.zoom + VIEW_W / 2,
      y: (wy - cam.y) * cam.zoom + VIEW_H / 2,
    };
  }

  function drawBackground() {
    const g = ctx.createLinearGradient(0, 0, 0, VIEW_H);
    g.addColorStop(0, '#050818');
    g.addColorStop(0.6, '#04060f');
    g.addColorStop(1, '#0a0618');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    const cam = state.cam;
    // Nebulae (world space, faint radial gradients).
    for (const n of galaxy.nebulae) {
      const p = toScreen(n.x, n.y);
      const r = n.radius * cam.zoom;
      if (p.x < -r || p.x > VIEW_W + r || p.y < -r || p.y > VIEW_H + r) continue;
      const rg = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r);
      rg.addColorStop(0, `${n.color}${n.alpha})`);
      rg.addColorStop(1, `${n.color}0)`);
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r, 0, TAU);
      ctx.fill();
    }
    // Background stars (world space, twinkle by frozen/live time).
    for (const s of galaxy.stars) {
      const p = toScreen(s.x, s.y);
      if (p.x < -4 || p.x > VIEW_W + 4 || p.y < -4 || p.y > VIEW_H + 4) continue;
      const tw = 0.6 + 0.4 * Math.sin(state.time * 1.7 + s.twinkle);
      ctx.globalAlpha = s.bright * tw;
      ctx.fillStyle = '#e8ecff';
      ctx.beginPath();
      ctx.arc(p.x, p.y, s.size * cam.zoom + 0.4, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawStar(sys) {
    const p = toScreen(sys.star.x, sys.star.y);
    const r = sys.star.radius * state.cam.zoom;
    if (p.x < -r * 3 || p.x > VIEW_W + r * 3 || p.y < -r * 3 || p.y > VIEW_H + r * 3) return;
    const glow = ctx.createRadialGradient(p.x, p.y, 0, p.x, p.y, r * 3.2);
    glow.addColorStop(0, sys.star.color);
    glow.addColorStop(0.25, sys.star.color + '55');
    glow.addColorStop(1, sys.star.color + '00');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r * 3.2, 0, TAU);
    ctx.fill();
    ctx.fillStyle = sys.star.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    ctx.beginPath();
    ctx.arc(p.x - r * 0.25, p.y - r * 0.25, r * 0.45, 0, TAU);
    ctx.fill();
    // System name.
    ctx.font = `600 ${Math.max(11, 13 * state.cam.zoom)}px system-ui, sans-serif`;
    ctx.fillStyle = 'rgba(232,236,255,0.85)';
    ctx.textAlign = 'center';
    ctx.fillText(sys.name, p.x, p.y + r + 20);
  }

  function drawPlanet(sys, planet) {
    const pos = planetPosition(sys, planet, state.time);
    const p = toScreen(pos.x, pos.y);
    const r = planet.radius * state.cam.zoom;
    if (p.x < -r - 30 || p.x > VIEW_W + r + 30 || p.y < -r - 30 || p.y > VIEW_H + r + 30) return;
    // Orbit ring.
    ctx.strokeStyle = 'rgba(180,200,255,0.14)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(toScreen(sys.star.x, sys.star.y).x, toScreen(sys.star.x, sys.star.y).y, planet.orbitRadius * state.cam.zoom, 0, TAU);
    ctx.stroke();
    // Body.
    const decor = mulberry32(hashString(planet.id));
    ctx.save();
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.clip();
    ctx.fillStyle = planet.base;
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    // Bands.
    ctx.fillStyle = planet.band;
    for (let i = 0; i < 3; i++) {
      const by = p.y - r + decor() * r * 2;
      ctx.globalAlpha = 0.55;
      ctx.fillRect(p.x - r, by, r * 2, r * 0.16);
    }
    ctx.globalAlpha = 1;
    // Land/crater blobs.
    ctx.fillStyle = planet.land;
    for (let i = 0; i < 5; i++) {
      const bx = p.x - r + decor() * r * 2;
      const by = p.y - r + decor() * r * 2;
      ctx.globalAlpha = 0.5;
      ctx.beginPath();
      ctx.arc(bx, by, r * (0.12 + decor() * 0.2), 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // Night-side shading.
    const shade = ctx.createLinearGradient(p.x - r, p.y - r, p.x + r, p.y + r);
    shade.addColorStop(0, 'rgba(255,255,255,0.18)');
    shade.addColorStop(0.5, 'rgba(0,0,0,0)');
    shade.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = shade;
    ctx.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    ctx.restore();
    // Surveyed ring.
    if (planet.scanned) {
      ctx.strokeStyle = '#7dff9e';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(p.x, p.y, r + 5, 0, TAU);
      ctx.stroke();
      ctx.fillStyle = '#7dff9e';
      ctx.font = 'bold 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('✓', p.x, p.y - r - 9);
    }
    // Moons.
    for (const m of planet.moons) {
      const mp = moonPosition(pos, m, state.time);
      const ms = toScreen(mp.x, mp.y);
      ctx.fillStyle = m.color;
      ctx.beginPath();
      ctx.arc(ms.x, ms.y, Math.max(2, m.radius * state.cam.zoom), 0, TAU);
      ctx.fill();
    }
    // Name label (hidden while this planet is being scanned: the SCANNING
    // label and progress ring already mark it, and the ring crosses the name).
    if (!(state.scanning && state.scanning.kind === 'planet' && state.scanning.planet === planet)) {
      ctx.font = `${Math.max(10, 12 * state.cam.zoom)}px system-ui, sans-serif`;
      ctx.fillStyle = planet.scanned ? 'rgba(125,255,158,0.9)' : 'rgba(232,236,255,0.8)';
      ctx.textAlign = 'center';
      ctx.fillText(planet.name, p.x, p.y + r + 14);
    }
  }

  function drawAnomaly(sys) {
    const a = sys.anomaly;
    const p = toScreen(a.x, a.y);
    if (p.x < -30 || p.x > VIEW_W + 30 || p.y < -30 || p.y > VIEW_H + 30) return;
    const pulse = 0.6 + 0.4 * Math.sin(state.time * 2.4);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = a.scanned ? 'rgba(125,255,158,0.9)' : `rgba(255,214,125,${0.5 + pulse * 0.5})`;
    ctx.lineWidth = 2;
    ctx.strokeRect(-9, -9, 18, 18);
    ctx.restore();
    ctx.font = '11px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(255,214,125,0.9)';
    ctx.textAlign = 'center';
    ctx.fillText(a.scanned ? 'anomaly ✓' : 'anomaly ?', p.x, p.y + 24);
  }

  function drawStation() {
    const st = galaxy.station;
    const p = toScreen(st.x, st.y);
    const r = st.radius * state.cam.zoom;
    if (p.x < -60 || p.x > VIEW_W + 60 || p.y < -60 || p.y > VIEW_H + 60) return;
    ctx.strokeStyle = '#9fd8ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, p.y, r, 0, TAU);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(p.x - r - 14, p.y);
    ctx.lineTo(p.x + r + 14, p.y);
    ctx.moveTo(p.x, p.y - r - 10);
    ctx.lineTo(p.x, p.y + r + 10);
    ctx.stroke();
    ctx.fillStyle = '#cfe8ff';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5, 0, TAU);
    ctx.fill();
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(207,232,255,0.9)';
    ctx.textAlign = 'center';
    ctx.fillText('Haven Station — refuel + repair', p.x, p.y + r + 16);
  }

  function drawAsteroids() {
    for (const sys of galaxy.systems) {
      for (const a of sys.asteroids) {
        const p = toScreen(a.x, a.y);
        if (p.x < -30 || p.x > VIEW_W + 30 || p.y < -30 || p.y > VIEW_H + 30) continue;
        const r = a.radius * state.cam.zoom;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(a.rot);
        ctx.fillStyle = '#8a7f72';
        ctx.beginPath();
        for (let i = 0; i < a.verts.length; i++) {
          const ang = (i / a.verts.length) * TAU;
          const rr = r * a.verts[i];
          if (i === 0) ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
          else ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }
  }

  function drawShip() {
    const ship = state.ship;
    const p = toScreen(ship.x, ship.y);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ship.angle);
    // Thruster flame.
    if (state.thrusting) {
      const flick = 12 + Math.sin(state.time * 40) * 4;
      ctx.fillStyle = '#ffb347';
      ctx.beginPath();
      ctx.moveTo(-12, 5);
      ctx.lineTo(-12 - flick, 0);
      ctx.lineTo(-12, -5);
      ctx.closePath();
      ctx.fill();
    }
    // Hull.
    ctx.fillStyle = '#e8ecff';
    ctx.beginPath();
    ctx.moveTo(18, 0);
    ctx.lineTo(-12, 10);
    ctx.lineTo(-7, 0);
    ctx.lineTo(-12, -10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#3a7bd5';
    ctx.beginPath();
    ctx.arc(4, 0, 4, 0, TAU);
    ctx.fill();
    ctx.restore();
    // Waypoint line + marker.
    if (state.waypoint) {
      const w = toScreen(state.waypoint.x, state.waypoint.y);
      ctx.strokeStyle = 'rgba(127,216,255,0.5)';
      ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(w.x, w.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const pulse = 6 + Math.sin(state.time * 5) * 2;
      ctx.strokeStyle = '#7fd8ff';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(w.x, w.y, pulse + 6, 0, TAU);
      ctx.stroke();
    }
    // Scan beam + progress ring.
    if (state.scanning) {
      const sc = state.scanning;
      const targetPos = sc.kind === 'planet'
        ? planetPosition(sc.sys, sc.planet, state.time)
        : { x: sc.anomaly.x, y: sc.anomaly.y };
      const t = toScreen(targetPos.x, targetPos.y);
      ctx.strokeStyle = 'rgba(127,216,255,0.8)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(t.x, t.y);
      ctx.stroke();
      ctx.setLineDash([]);
      const pr = (sc.kind === 'planet' ? sc.planet.radius : 24) * state.cam.zoom + 12;
      ctx.strokeStyle = 'rgba(127,216,255,0.35)';
      ctx.lineWidth = 5;
      ctx.beginPath();
      ctx.arc(t.x, t.y, pr, 0, TAU);
      ctx.stroke();
      ctx.strokeStyle = '#7fd8ff';
      ctx.beginPath();
      ctx.arc(t.x, t.y, pr, -Math.PI / 2, -Math.PI / 2 + sc.progress * TAU);
      ctx.stroke();
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillStyle = '#bfe9ff';
      ctx.textAlign = 'center';
      ctx.fillText(`SCANNING ${Math.floor(sc.progress * 100)}%`, t.x, t.y - pr - 10);
    }
    // Particles.
    for (const pt of state.particles) {
      const pp = toScreen(pt.x, pt.y);
      ctx.globalAlpha = Math.max(0, pt.life / pt.max);
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      ctx.arc(pp.x, pp.y, pt.size, 0, TAU);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function bar(x, y, w, h, frac, color, label, valueText) {
    ctx.fillStyle = 'rgba(4,8,20,0.72)';
    ctx.fillRect(x - 4, y - 4, w + 8, h + 18);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = color;
    ctx.fillRect(x, y, Math.max(0, w * clamp(frac, 0, 1)), h);
    ctx.font = '600 11px system-ui, sans-serif';
    ctx.fillStyle = '#e8ecff';
    ctx.textAlign = 'left';
    ctx.fillText(label, x, y + h + 12);
    ctx.textAlign = 'right';
    ctx.fillText(valueText, x + w, y + h + 12);
    ctx.textAlign = 'left';
  }

  function drawHUD() {
    // Top bar.
    ctx.fillStyle = 'rgba(4,8,20,0.78)';
    ctx.fillRect(0, 0, VIEW_W, 64);
    ctx.fillStyle = '#ffd27d';
    ctx.font = '700 17px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('SS WAYFINDER', 16, 24);
    ctx.fillStyle = 'rgba(232,236,255,0.75)';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText(`Systems surveyed  ${surveyedSystems(galaxy)}/6   ·   Planets ${surveyCount()}/${totalPlanets()}`, 16, 44);
    bar(300, 14, 150, 10, state.fuel / 100, state.fuel < 25 ? '#ff6b5e' : '#ffb347', 'FUEL', `${Math.floor(state.fuel)}`);
    bar(480, 14, 150, 10, state.hull / 100, state.hull < 30 ? '#ff6b5e' : '#7dff9e', 'HULL', `${Math.floor(state.hull)}`);
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.fillStyle = '#e8ecff';
    ctx.fillText(`He-3  ${state.he3}`, 660, 24);
    ctx.fillText(`Xenocrystals  ${state.xeno}`, 660, 44);
    ctx.fillStyle = '#ffd27d';
    ctx.font = '700 14px system-ui, sans-serif';
    ctx.fillText(`SURVEY DATA  ${state.data}`, 830, 26);
    ctx.fillStyle = 'rgba(232,236,255,0.75)';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('M chart · P pause · E scan · click: waypoint', 830, 46);
    if (state.fuel < 25 && state.screen === 'playing') {
      const blink = Math.sin(state.time * 6) > 0;
      if (blink) {
        ctx.fillStyle = '#ff6b5e';
        ctx.font = '700 14px system-ui, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('LOW FUEL — return to Haven Station', VIEW_W / 2, 88);
        ctx.textAlign = 'left';
      }
    }
    // Captain's log panel.
    const lx = VIEW_W - 316;
    const ly = 76;
    ctx.fillStyle = 'rgba(4,8,20,0.72)';
    ctx.fillRect(lx, ly, 300, 168);
    ctx.strokeStyle = 'rgba(180,200,255,0.25)';
    ctx.strokeRect(lx + 0.5, ly + 0.5, 300, 168);
    ctx.fillStyle = '#ffd27d';
    ctx.font = '700 12px system-ui, sans-serif';
    ctx.fillText("CAPTAIN'S LOG", lx + 12, ly + 20);
    ctx.font = '12px system-ui, sans-serif';
    const entries = state.log.slice(-4);
    let ey = ly + 42;
    for (const line of entries) {
      ctx.fillStyle = 'rgba(232,236,255,0.85)';
      ey += wrapText(line, lx + 12, ey, 276, 15);
    }
    if (entries.length === 0) {
      ctx.fillStyle = 'rgba(232,236,255,0.55)';
      ctx.fillText('No discoveries yet. Fly to a planet and press E.', lx + 12, ly + 42);
    }
    // Controls hint.
    ctx.fillStyle = 'rgba(232,236,255,0.6)';
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillText('W/↑ thrust · A/D steer · S brake · click planet to scan · click space for waypoint', 16, VIEW_H - 14);
  }

  // Wraps `text` into lines of at most maxWidth and draws them from (x, y);
  // returns the total height used, so the next entry starts below the wrap.
  function wrapText(text, x, y, maxWidth, lineHeight) {
    const words = text.split(' ');
    let line = '';
    let cy = y;
    let used = 0;
    for (const word of words) {
      const test = line ? `${line} ${word}` : word;
      if (ctx.measureText(test).width > maxWidth && line) {
        ctx.fillText(line, x, cy);
        line = word;
        cy += lineHeight;
        used += lineHeight;
      } else {
        line = test;
      }
    }
    ctx.fillText(line, x, cy);
    return used + lineHeight + 4;
  }

  function drawMinimap() {
    const mw = 640;
    const mh = 440;
    const mx = (VIEW_W - mw) / 2;
    const my = (VIEW_H - mh) / 2;
    ctx.fillStyle = 'rgba(4,8,20,0.92)';
    ctx.fillRect(mx, my, mw, mh);
    ctx.strokeStyle = '#ffd27d';
    ctx.lineWidth = 2;
    ctx.strokeRect(mx + 1, my + 1, mw - 2, mh - 2);
    ctx.fillStyle = '#ffd27d';
    ctx.font = '700 16px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('STAR CHART — press M to close', mx + 20, my + 30);
    const sx = (wx) => mx + 40 + (wx / WORLD_W) * (mw - 80);
    const sy = (wy) => my + 60 + (wy / WORLD_H) * (mh - 100);
    for (const sys of galaxy.systems) {
      const px = sx(sys.star.x);
      const py = sy(sys.star.y);
      const done = sys.planets.every((p) => p.scanned);
      ctx.fillStyle = sys.star.color;
      ctx.beginPath();
      ctx.arc(px, py, done ? 10 : 7, 0, TAU);
      ctx.fill();
      ctx.fillStyle = done ? '#7dff9e' : '#e8ecff';
      ctx.font = '13px system-ui, sans-serif';
      ctx.fillText(`${sys.name}${done ? ' ✓' : ''}  (${sys.planets.filter((p) => p.scanned).length}/${sys.planets.length})`, px + 14, py + 5);
    }
    const shipP = { x: sx(state.ship.x), y: sy(state.ship.y) };
    ctx.strokeStyle = '#7fd8ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(shipP.x, shipP.y, 8, 0, TAU);
    ctx.stroke();
    ctx.fillStyle = '#7fd8ff';
    ctx.beginPath();
    ctx.arc(shipP.x, shipP.y, 3, 0, TAU);
    ctx.fill();
    ctx.font = '12px system-ui, sans-serif';
    ctx.fillStyle = '#7fd8ff';
    ctx.fillText('SS Wayfinder', shipP.x + 12, shipP.y - 8);
    ctx.fillStyle = 'rgba(232,236,255,0.7)';
    ctx.fillText('Haven Station is in Aurora Reach — refuel and repair there.', mx + 20, my + mh - 18);
  }

  function drawTitle() {
    drawBackground();
    // Show the whole galaxy behind the title.
    const savedCam = state.cam;
    state.cam = { x: WORLD_W / 2, y: WORLD_H / 2, zoom: 0.24 };
    for (const sys of galaxy.systems) drawStar(sys);
    state.cam = savedCam;
    ctx.fillStyle = 'rgba(4,6,16,0.55)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ffd27d';
    ctx.font = '700 64px system-ui, sans-serif';
    ctx.fillText('STARLIGHT EXPEDITION', VIEW_W / 2, 210);
    ctx.fillStyle = '#e8ecff';
    ctx.font = '22px system-ui, sans-serif';
    ctx.fillText('Chart six star systems. Survey every world. Bring the Wayfinder home.', VIEW_W / 2, 258);
    ctx.font = '16px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(232,236,255,0.85)';
    const lines = [
      'W / ↑ — thrust      A / D — steer      S — brake',
      'Click space — set waypoint      Click a planet (or press E nearby) — scan it',
      'M — star chart      P — pause      Dock at Haven Station to refuel and repair',
    ];
    lines.forEach((l, i) => ctx.fillText(l, VIEW_W / 2, 330 + i * 28));
    const blink = Math.sin(state.time * 3) > -0.2;
    if (blink) {
      ctx.fillStyle = '#7fd8ff';
      ctx.font = '700 22px system-ui, sans-serif';
      ctx.fillText('Press ENTER or click to launch', VIEW_W / 2, 470);
    }
    ctx.fillStyle = 'rgba(232,236,255,0.6)';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('Survey all 6 systems to complete the expedition. Hull 0 or fuel 0 ends it.', VIEW_W / 2, 540);
    ctx.textAlign = 'left';
  }

  function drawEndScreen(win) {
    ctx.fillStyle = 'rgba(4,6,16,0.82)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    if (win) {
      ctx.fillStyle = '#7dff9e';
      ctx.font = '700 52px system-ui, sans-serif';
      ctx.fillText('EXPEDITION COMPLETE', VIEW_W / 2, 190);
      ctx.fillStyle = '#e8ecff';
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillText('All six systems surveyed. The Wayfinder returns home a legend.', VIEW_W / 2, 236);
    } else {
      ctx.fillStyle = '#ff6b5e';
      ctx.font = '700 52px system-ui, sans-serif';
      ctx.fillText('EXPEDITION LOST', VIEW_W / 2, 190);
      ctx.fillStyle = '#e8ecff';
      ctx.font = '20px system-ui, sans-serif';
      ctx.fillText(state.loseReason === 'fuel'
        ? 'Fuel exhausted — SS Wayfinder drifts silent among the stars.'
        : 'Hull breached — SS Wayfinder is lost to the void.', VIEW_W / 2, 236);
    }
    ctx.fillStyle = '#ffd27d';
    ctx.font = '700 20px system-ui, sans-serif';
    ctx.fillText('EXPEDITION TOTALS', VIEW_W / 2, 310);
    ctx.fillStyle = '#e8ecff';
    ctx.font = '18px system-ui, sans-serif';
    const rows = [
      `Systems surveyed  ${surveyedSystems(galaxy)}/6`,
      `Planets surveyed  ${surveyCount()}/${totalPlanets()}`,
      `Survey Data  ${state.data}`,
      `Helium-3  ${state.he3}      Xenocrystals  ${state.xeno}`,
      `Distance flown  ${Math.floor(state.distance / 100) * 100} units`,
    ];
    rows.forEach((r, i) => ctx.fillText(r, VIEW_W / 2, 350 + i * 32));
    const blink = Math.sin(state.time * 3) > -0.2;
    if (blink) {
      ctx.fillStyle = '#7fd8ff';
      ctx.font = '700 20px system-ui, sans-serif';
      ctx.fillText('Press R or click to fly again', VIEW_W / 2, 560);
    }
    ctx.textAlign = 'left';
  }

  function drawPaused() {
    ctx.fillStyle = 'rgba(4,6,16,0.6)';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8ecff';
    ctx.font = '700 44px system-ui, sans-serif';
    ctx.fillText('PAUSED', VIEW_W / 2, VIEW_H / 2 - 10);
    ctx.font = '18px system-ui, sans-serif';
    ctx.fillText('Press P to resume', VIEW_W / 2, VIEW_H / 2 + 30);
    ctx.textAlign = 'left';
  }

  function render() {
    if (state.screen === 'title') {
      drawTitle();
      return;
    }
    drawBackground();
    for (const sys of galaxy.systems) drawStar(sys);
    for (const sys of galaxy.systems) {
      for (const p of sys.planets) drawPlanet(sys, p);
      drawAnomaly(sys);
    }
    drawStation();
    drawAsteroids();
    drawShip();
    drawHUD();
    if (state.screen === 'win') drawEndScreen(true);
    else if (state.screen === 'lose') drawEndScreen(false);
    else if (state.screen === 'paused') drawPaused();
    if (state.minimap && (state.screen === 'playing' || state.screen === 'paused')) drawMinimap();
  }

  // ---------------------------------------------------------- input

  const input = { keys: new Set() };

  function screenPosToWorld(cx, cy) {
    const rect = canvas.getBoundingClientRect();
    const px = ((cx - rect.left) / rect.width) * VIEW_W;
    const py = ((cy - rect.top) / rect.height) * VIEW_H;
    const cam = state.cam;
    return { x: (px - VIEW_W / 2) / cam.zoom + cam.x, y: (py - VIEW_H / 2) / cam.zoom + cam.y };
  }

  function onKeyDown(e) {
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    unlockAudio();
    if (e.repeat) return;
    input.keys.add(e.code);
    if (e.code === 'Enter' || e.code === 'Space') {
      if (state.screen === 'title') {
        sfx.click();
        reset();
      } else if (state.screen === 'win' || state.screen === 'lose') {
        reset();
      }
    }
    if (e.code === 'KeyP' && (state.screen === 'playing' || state.screen === 'paused')) {
      state.screen = state.screen === 'playing' ? 'paused' : 'playing';
    }
    if (e.code === 'KeyM' && (state.screen === 'playing' || state.screen === 'paused')) {
      state.minimap = !state.minimap;
    }
    if (e.code === 'KeyE') tryScan();
    if (e.code === 'KeyR' && (state.screen === 'win' || state.screen === 'lose')) reset();
  }

  function onKeyUp(e) {
    input.keys.delete(e.code);
  }

  function onClick(e) {
    unlockAudio();
    if (state.screen === 'title') {
      sfx.click();
      reset();
      return;
    }
    if (state.screen === 'win' || state.screen === 'lose') {
      reset();
      return;
    }
    if (state.screen !== 'playing') return;
    const w = screenPosToWorld(e.clientX, e.clientY);
    // Clicking a planet in range scans it; otherwise the click sets a waypoint.
    const target = nearestPlanet(w.x, w.y, 60);
    if (target && dist(state.ship.x, state.ship.y, target.pos.x, target.pos.y) < SCAN_RANGE) {
      tryScan();
      return;
    }
    const anom = nearestAnomaly(w.x, w.y, 60);
    if (anom && dist(state.ship.x, state.ship.y, anom.anomaly.x, anom.anomaly.y) < SCAN_RANGE) {
      tryScan();
      return;
    }
    state.waypoint = { x: clamp(w.x, 0, WORLD_W), y: clamp(w.y, 0, WORLD_H) };
    sfx.waypoint();
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('click', onClick);

  // ---------------------------------------------------------- shots

  function applyShot(name) {
    state.time = 0;
    if (name === 'start') {
      state.screen = 'title';
      state.cam = { x: WORLD_W / 2, y: WORLD_H / 2, zoom: 0.24 };
      return;
    }
    const sys1 = galaxy.systems[1];
    const p0 = sys1.planets[0];
    const p0Pos = planetPosition(sys1, p0, 0);
    if (name === 'play') {
      state.screen = 'playing';
      galaxy.systems[0].planets.forEach((p) => { p.scanned = true; });
      state.ship = { x: p0Pos.x + 150, y: p0Pos.y - 90, vx: 40, vy: 20, angle: 0.5 };
      state.fuel = 82;
      state.hull = 96;
      state.he3 = 14;
      state.xeno = 3;
      state.data = 240;
      state.waypoint = planetPosition(sys1, sys1.planets[1], 0);
      state.cam = { x: state.ship.x, y: state.ship.y, zoom: 1 };
      log('Surveyed Verdant Prime (ocean) — +120 data, +8 He-3.');
      log('Surveyed Korr Minor (desert) — +90 data, +6 He-3, +3 Xenocrystals.');
      log('Waypoint set — flying to the next world in Verdant Expanse.');
      return;
    }
    if (name === 'scan') {
      state.screen = 'playing';
      galaxy.systems[0].planets.forEach((p) => { p.scanned = true; });
      const p1 = sys1.planets[1];
      const p1Pos = planetPosition(sys1, p1, 0);
      state.ship = { x: p1Pos.x + 130, y: p1Pos.y - 70, vx: 0, vy: 0, angle: 0.9 };
      state.fuel = 78;
      state.hull = 96;
      state.he3 = 14;
      state.xeno = 3;
      state.data = 240;
      state.scanning = { kind: 'planet', sys: sys1, planet: p1, progress: 0.55, duration: SCAN_TIME };
      state.cam = { x: state.ship.x, y: state.ship.y, zoom: 1 };
      log('Surveyed Verdant Prime (ocean) — +120 data, +8 He-3.');
      log('Survey array running — hold position until the scan completes.');
      return;
    }
    if (name === 'end') {
      for (const p of allPlanets(galaxy)) p.scanned = true;
      for (const s of galaxy.systems) s.anomaly.scanned = true;
      state.screen = 'win';
      state.ship = { x: galaxy.station.x + 90, y: galaxy.station.y + 60, vx: 0, vy: 0, angle: -Math.PI / 2 };
      state.fuel = 61;
      state.hull = 88;
      state.he3 = 96;
      state.xeno = 41;
      state.data = 1840;
      state.distance = 48200;
      state.cam = { x: state.ship.x, y: state.ship.y, zoom: 1 };
      log('Expedition complete — all 6 systems surveyed.');
      return;
    }
  }

  // ---------------------------------------------------------- main loop

  let last = 0;
  function frame(t) {
    const dt = Math.min(0.05, (t - last) / 1000 || 0.016);
    last = t;
    if (!shotMode) {
      update(dt);
      render();
      requestAnimationFrame(frame);
    }
  }

  if (shotMode) {
    applyShot(shot);
    render();
    window.__shotReady = true;
  } else {
    render();
    requestAnimationFrame(frame);
  }

  // Exposed for automated play-testing only: the live state and galaxy.
  // Getters, so a reset (which replaces both) stays visible to the tester.
  Object.defineProperty(window, '__game', {
    value: {
      get state() { return state; },
      get galaxy() { return galaxy; },
      seed,
      version: 'starlight-expedition 1.0.0',
    },
  });

  return { state, galaxy, reset, render, update };
}
