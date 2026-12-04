// Starlight Expedition — procedural galaxy generation.
// Six star systems, each with a star, planets, moons, one anomaly and drifting
// asteroids; one station (Haven Station) in the first system. Everything derives
// from the seed, so the same seed always yields the same galaxy.

import { makeRng, TAU } from './rng.js';

export const WORLD_W = 5200;
export const WORLD_H = 3600;

const SYSTEM_NAMES = [
  'Aurora Reach',
  'Verdant Expanse',
  'Cinder Belt',
  'Halcyon Deep',
  'Ember Shallows',
  'Frost Meridian',
];

const STAR_COLORS = ['#ffd27d', '#ffb347', '#9fd8ff', '#ff9d7d', '#e8b4ff', '#a8ffd0'];

const PLANET_TYPES = [
  { kind: 'ocean', base: '#3a7bd5', band: '#7fb3e8', land: '#4fae5f' },
  { kind: 'desert', base: '#d9a05b', band: '#b97f3e', land: '#8a6a3f' },
  { kind: 'ice', base: '#cfe8ff', band: '#9fc6e8', land: '#e8f4ff' },
  { kind: 'rocky', base: '#9a8a7a', band: '#6f6156', land: '#c2b3a2' },
  { kind: 'gas giant', base: '#e0a458', band: '#c98a3e', land: '#f0c98a' },
  { kind: 'jungle', base: '#4fae5f', band: '#2f7d3e', land: '#8fd07a' },
];

const NAME_A = ['Verdant', 'Tessell', 'Korr', 'Mirell', 'Ostra', 'Vey', 'Cald', 'Nym', 'Zeth', 'Ilyra', 'Bore', 'Sable', 'Lumen', 'Thessa', 'Orin', 'Pell', 'Drav', 'Kel', 'Umbriel', 'Saros'];
const NAME_B = ['Prime', 'Minor', 'Major', 'Reach', 'Falls', 'Gate', 'Hollow', 'Rise', 'Deep', 'II', 'III', 'IV'];

const ANOMALY_KINDS = [
  { kind: 'derelict beacon', note: 'Anomaly: derelict beacon — ancient signal, +80 data' },
  { kind: 'quantum rift', note: 'Anomaly: quantum rift — readings off the charts, +60 data' },
  { kind: 'ancient probe', note: 'Anomaly: ancient probe — pre-human tech, +100 data' },
];

function uniquePlanetName(rng, used) {
  for (let tries = 0; tries < 40; tries++) {
    const name = `${rng.pick(NAME_A)} ${rng.pick(NAME_B)}`;
    if (!used.has(name)) {
      used.add(name);
      return name;
    }
  }
  const name = `Uncharted ${used.size + 1}`;
  used.add(name);
  return name;
}

export function generateGalaxy(seed) {
  const rng = makeRng(seed);
  const usedNames = new Set();
  const systems = [];

  for (let s = 0; s < 6; s++) {
    const col = s % 3;
    const row = Math.floor(s / 3);
    const cx = 900 + col * 1700 + rng.range(-220, 220);
    const cy = 800 + row * 1800 + rng.range(-220, 220);
    const star = {
      x: cx,
      y: cy,
      radius: rng.range(58, 88),
      color: STAR_COLORS[s],
    };
    const planetCount = rng.int(2, 4);
    const planets = [];
    for (let p = 0; p < planetCount; p++) {
      const type = rng.pick(PLANET_TYPES);
      const moons = [];
      const moonCount = rng.int(0, 2);
      for (let m = 0; m < moonCount; m++) {
        moons.push({
          orbitRadius: rng.range(42, 62),
          angle: rng.range(0, TAU),
          speed: rng.range(0.25, 0.6) * (rng.chance(0.5) ? 1 : -1),
          radius: rng.range(4, 8),
          color: '#c8ccd4',
        });
      }
      planets.push({
        id: `s${s}p${p}`,
        system: s,
        name: uniquePlanetName(rng, usedNames),
        type: type.kind,
        base: type.base,
        band: type.band,
        land: type.land,
        orbitRadius: 240 + p * 115 + rng.range(-18, 18),
        angle: rng.range(0, TAU),
        speed: rng.range(0.02, 0.055) * (rng.chance(0.5) ? 1 : -1),
        radius: rng.range(18, 38),
        data: rng.int(60, 160),
        he3: rng.int(0, 24),
        xeno: rng.int(0, 12),
        scanned: false,
        moons,
      });
    }
    const anomalyKind = rng.pick(ANOMALY_KINDS);
    const anomalyAngle = rng.range(0, TAU);
    const anomalyRadius = rng.range(400, 640);
    const anomaly = {
      id: `s${s}a`,
      system: s,
      kind: anomalyKind.kind,
      note: anomalyKind.note,
      x: cx + Math.cos(anomalyAngle) * anomalyRadius,
      y: cy + Math.sin(anomalyAngle) * anomalyRadius,
      data: rng.int(60, 100),
      scanned: false,
    };
    const asteroids = [];
    for (let a = 0; a < 8; a++) {
      const ang = rng.range(0, TAU);
      const rad = rng.range(210, 720);
      asteroids.push({
        x: cx + Math.cos(ang) * rad,
        y: cy + Math.sin(ang) * rad,
        vx: rng.range(-8, 8),
        vy: rng.range(-8, 8),
        radius: rng.range(6, 14),
        rot: rng.range(0, TAU),
        spin: rng.range(-0.4, 0.4),
        verts: Array.from({ length: 7 }, () => rng.range(0.7, 1.15)),
      });
    }
    systems.push({ index: s, name: SYSTEM_NAMES[s], star, planets, anomaly, asteroids });
  }

  // Haven Station orbits the first system's star.
  const s0 = systems[0];
  const station = {
    name: 'Haven Station',
    x: s0.star.x + 300,
    y: s0.star.y - 180,
    radius: 26,
  };

  // Background starfield: three parallax layers.
  const stars = [];
  for (let i = 0; i < 340; i++) {
    stars.push({
      x: rng.range(0, WORLD_W),
      y: rng.range(0, WORLD_H),
      layer: rng.pick([0.25, 0.5, 0.85]),
      size: rng.range(0.6, 2.2),
      twinkle: rng.range(0, TAU),
      bright: rng.range(0.35, 1),
    });
  }
  const nebulae = [];
  const nebColors = ['rgba(88,60,180,', 'rgba(24,110,140,', 'rgba(150,50,90,', 'rgba(40,90,60,'];
  for (let i = 0; i < 9; i++) {
    nebulae.push({
      x: rng.range(0, WORLD_W),
      y: rng.range(0, WORLD_H),
      radius: rng.range(260, 560),
      color: rng.pick(nebColors),
      alpha: rng.range(0.05, 0.12),
    });
  }

  return { seed, systems, station, stars, nebulae };
}

export function planetPosition(system, planet, time) {
  const a = planet.angle + planet.speed * time;
  return {
    x: system.star.x + Math.cos(a) * planet.orbitRadius,
    y: system.star.y + Math.sin(a) * planet.orbitRadius,
  };
}

export function moonPosition(planetPos, moon, time) {
  const a = moon.angle + moon.speed * time;
  return {
    x: planetPos.x + Math.cos(a) * moon.orbitRadius,
    y: planetPos.y + Math.sin(a) * moon.orbitRadius,
  };
}

export function allPlanets(galaxy) {
  return galaxy.systems.flatMap((s) => s.planets);
}

export function surveyedSystems(galaxy) {
  return galaxy.systems.filter((s) => s.planets.length > 0 && s.planets.every((p) => p.scanned)).length;
}
