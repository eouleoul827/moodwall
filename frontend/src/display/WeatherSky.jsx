import { useEffect, useRef, useState } from 'react';
import { CLOUD_VARIANTS } from './cloud-variants.mjs';
import { WEATHER_SKIES } from './weather.js';
import './weather-sky.css';

// The design's weather sky (moodwall-design/display/display-idle.html), sized for the LED wall.
// Particle counts are below the design's 110-160 raindrops for the TU15Pro player's Chromium.
export const SKY_FADE_MS = 4000;
export const PARTICLES = Object.freeze({ stars: 36, rain: 56, stormRain: 72, snow: 44 });
const OVERCAST = Object.freeze({
  PARTLY_CLOUDY: { count: 3, day: '#FFFFFF', night: '#3A4357', opacity: [.32, .5] },
  CLOUDY: { count: 5, day: '#EEF1F4', night: '#3A4357', opacity: [.38, .58] },
  RAIN: { count: 5, day: '#8C99A8', night: '#252C3B', opacity: [.42, .6] },
  STORM: { count: 5, day: '#4A5363', night: '#252C3B', opacity: [.45, .62] },
});
// The approved sky before weather, and whenever the server has none (rounded-clouds.css).
const DEFAULT_SKY = Object.freeze({
  day: 'linear-gradient(165deg,#415d7c 0%,#607d99 70%,#7890a7 100%)',
  night: 'radial-gradient(ellipse at 70% 80%,#554e6b35,transparent 56%),linear-gradient(165deg,#142847 0%,#203959 100%)',
});

// The design's deterministic scatter, so a re-render never moves a particle.
function scatter(seed) { const x = Math.sin(seed * 9301 + 49297) * 233280; return x - Math.floor(x); }
const fixed = (value, digits = 2) => Number(value.toFixed(digits));

function background(condition, phase) {
  if (!condition) return DEFAULT_SKY[phase === 'night' ? 'night' : 'day'];
  const [top, bottom] = WEATHER_SKIES[condition][phase];
  return `linear-gradient(180deg,${top} 0%,${bottom} 100%)`;
}

// Every looping effect is a Web Animation of transform or opacity, never a CSS animation.
// React listens for animationiteration at its root, and Chromium then restyles each CSS loop
// on the main thread at every turn: at 6x CPU, 56 raindrops cost 388-587 ms/s as CSS loops
// and 8 ms/s as Web Animations. Nothing runs per frame in JavaScript.
// Distances are LED units (--mw-u, 1% of the frame the sky spans), in pixels when loops start.
function useLoops(build) {
  const ref = useRef(null);
  useEffect(() => {
    const root = ref.current;
    if (!root || typeof root.animate !== 'function') return undefined;
    // Staff previews honour reduced motion; the signage wall does not (see DisplayApp).
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      && !document.documentElement.classList.contains('mw-signage')) return undefined;
    let running = [];
    const start = () => {
      for (const animation of running) animation.cancel();
      const unit = (root.closest('.mw-wx-sky') ?? root).getBoundingClientRect().width / 100 || 1;
      running = build(root, value => `${(value * unit).toFixed(2)}px`);
    };
    start();
    window.addEventListener('resize', start);
    return () => { window.removeEventListener('resize', start); for (const animation of running) animation.cancel(); };
  }, [build]);
  return ref;
}
const loop = (element, keyframes, timing) => element.animate(keyframes, { iterations: Infinity, easing: 'linear', ...timing });
const each = (root, start) => [...root.children].flatMap(start);
const ms = seconds => Math.round(seconds * 1000);

const STARS = Array.from({ length: PARTICLES.stars }, (_, index) => ({
  left: fixed(scatter(index + 3000) * 100), top: fixed(scatter(index + 3100) * 65), size: fixed(.08 + scatter(index + 3200) * .12),
  duration: ms(2 + scatter(index + 3300) * 3), delay: -ms(scatter(index + 3400) * 5) }));
const twinkle = root => each(root, (star, index) => loop(star, [{ opacity: .25 }, { opacity: 1 }],
  { duration: STARS[index].duration / 2, delay: STARS[index].delay, direction: 'alternate', easing: 'ease-in-out' }));

function Stars({ opacity }) {
  const ref = useLoops(twinkle);
  return <div ref={ref} className="mw-wx-stars" style={{ opacity }}>{STARS.map((star, index) =>
    <i key={index} style={{ left: `${star.left}%`, top: `${star.top}%`, '--s': star.size }} />)}</div>;
}

const glow = root => [loop(root, [{ transform: 'scale(1)' }, { transform: 'scale(1.08)' }], { duration: 4000, direction: 'alternate', easing: 'ease-in-out' })];

function Sun({ opacity, quiet = false }) {
  const ref = useLoops(glow);
  return <div ref={ref} className={`mw-wx-sun${quiet ? ' is-default' : ''}`} style={{ opacity }} />;
}

const CLOUDS = Array.from({ length: 5 }, (_, index) => {
  const width = 38 + scatter(index + 3500) * 20;
  return { width: fixed(width), height: fixed(width * 260 / 600), duration: ms(Math.round(170 + scatter(index + 3800) * 90)),
    delay: -ms(Math.round(scatter(index + 3900) * 240)) };
});
const drift = (root, px) => each(root, (cloud, index) => loop(cloud,
  [{ transform: 'translate3d(0,0,0)' }, { transform: `translate3d(${px(167)},0,0)` }],
  { duration: CLOUDS[index].duration, delay: CLOUDS[index].delay }));

function Overcast({ condition, night }) {
  const ref = useLoops(drift);
  const style = OVERCAST[condition];
  const [low, high] = style.opacity;
  return <div ref={ref} className="mw-wx-overcast">{CLOUDS.slice(0, style.count).map((cloud, index) =>
    <div key={index} className="mw-wx-overcast-cloud" style={{
      '--w': cloud.width, '--h': cloud.height, top: `${fixed(-12 + index * (70 / style.count) + scatter(index + 3600) * 8)}%`,
      opacity: fixed(low + scatter(index + 3700) * (high - low)) }}>
      <svg viewBox="0 0 600 260" preserveAspectRatio="none" aria-hidden="true">
        <path d={CLOUD_VARIANTS[(index * 3 + 1) % CLOUD_VARIANTS.length].path} fill={night ? style.night : style.day} />
      </svg>
    </div>)}</div>;
}

const DROPS = Array.from({ length: PARTICLES.stormRain }, (_, index) => ({
  left: fixed(scatter(index + 4000) * 112), length: fixed(2.1 + scatter(index + 4100) * 1.7),
  pace: scatter(index + 4200) * .4, delay: -ms(scatter(index + 4300) * 2) }));
const fall = storm => (root, px) => each(root, (drop, index) => loop(drop,
  [{ transform: `translate3d(0,${px(-5)},0) rotate(12deg)` }, { transform: `translate3d(${px(-8)},${px(42)},0) rotate(12deg)` }],
  { duration: ms((storm ? .6 : .8) + DROPS[index].pace), delay: DROPS[index].delay }));
const RAIN_FALL = fall(false), STORM_FALL = fall(true);

function Rain({ storm }) {
  const ref = useLoops(storm ? STORM_FALL : RAIN_FALL);
  return <div ref={ref} className="mw-wx-rain">{DROPS.slice(0, storm ? PARTICLES.stormRain : PARTICLES.rain).map((drop, index) =>
    <i key={index} style={{ left: `${drop.left}%`, '--len': drop.length }} />)}</div>;
}

const FLAKES = Array.from({ length: PARTICLES.snow }, (_, index) => ({
  left: fixed(scatter(index + 5000) * 100), size: fixed(.25 + scatter(index + 5100) * .37), opacity: fixed(.6 + scatter(index + 5200) * .4),
  duration: ms(9 + scatter(index + 5300) * 8), delay: -ms(scatter(index + 5400) * 17), sway: ms(3 + scatter(index + 5500) * 3) }));
// Each flake falls and sways in one loop on one element: the sway is a sine sampled eight
// times a swing, so the fall stays linear. Half the elements and loops of a nested sway.
const SWAY_STEPS = 8;
const snowfall = (root, px) => each(root, (flake, index) => {
  const { duration, delay, sway } = FLAKES[index];
  const steps = Math.max(1, Math.round(duration / sway)) * SWAY_STEPS;
  return loop(flake, Array.from({ length: steps + 1 }, (_, step) => ({ offset: step / steps,
    transform: `translate3d(${px(.75 * Math.sin(step / SWAY_STEPS * 2 * Math.PI))},${px(-2 + 42 * step / steps)},0)` })),
  { duration, delay });
});

function Snow() {
  const ref = useLoops(snowfall);
  return <div ref={ref} className="mw-wx-snow">{FLAKES.map((flake, index) =>
    <i key={index} style={{ left: `${flake.left}%`, '--s': flake.size, opacity: flake.opacity }} />)}</div>;
}

// Photosensitivity: no full-screen flash. Two bolts share one 26-second cycle, so the sky
// lights once every 13 seconds, softly (at most 55%), in a narrow strip above the panels.
export const BOLT_CYCLE_MS = 26000;
const BOLTS = Object.freeze([{ left: '68%', scale: 1, delay: 0 }, { left: '41%', scale: .62, delay: -13000 }]);
const flash = root => each(root, (bolt, index) => loop(bolt, [{ opacity: 0, offset: 0 }, { opacity: 0, offset: .92 },
  { opacity: .55, offset: .93 }, { opacity: 0, offset: .952 }, { opacity: 0, offset: 1 }], { duration: BOLT_CYCLE_MS, delay: BOLTS[index].delay }));

function Lightning() {
  const ref = useLoops(flash);
  return <div ref={ref} className="mw-wx-lightning">{BOLTS.map(bolt =>
    <div key={bolt.left} className="mw-wx-bolt" style={{ left: bolt.left, '--bolt-scale': bolt.scale }}>
      <i className="mw-wx-bolt-glow" />
      <svg viewBox="0 0 120 420" aria-hidden="true"><path d="M70 0 L28 190 L62 190 L22 420 L104 150 L66 150 L96 0 Z" fill="#FFF7C8" /></svg>
    </div>)}</div>;
}

function SkyLayer({ condition, phase, entering }) {
  const night = phase === 'night';
  const sunny = condition === 'CLEAR' || condition === 'PARTLY_CLOUDY';
  return <div className={`mw-wx-layer${entering ? ' is-entering' : ''}`} data-weather={condition || 'DEFAULT'} data-sky-phase={phase}>
    <div className="mw-wx-gradient" style={{ background: background(condition, phase) }} />
    {!condition && !night && <Sun quiet opacity={.18} />}
    {!condition && night && <Stars opacity={.35} />}
    {sunny && !night && <Sun opacity={phase === 'dusk' ? .7 : 1} />}
    {sunny && night && <Stars opacity={condition === 'CLEAR' ? 1 : .7} />}
    {Object.hasOwn(OVERCAST, condition ?? '') && <Overcast condition={condition} night={night} />}
    {(condition === 'RAIN' || condition === 'STORM') && <Rain storm={condition === 'STORM'} />}
    {condition === 'SNOW' && <Snow />}
    {condition === 'STORM' && <Lightning />}
  </div>;
}

/** A new weather or time of day fades in over the previous sky, then the old layer goes. */
export default function WeatherSky({ condition = null, phase = 'day' }) {
  const key = `${condition || 'DEFAULT'}:${phase}`;
  const [layers, setLayers] = useState(() => [{ key, condition, phase, entering: false }]);
  // Adjusted during render, so the new sky starts in the same frame as the text colour made for it.
  if (layers[layers.length - 1].key !== key) {
    setLayers([...layers.slice(-1).map(layer => ({ ...layer, entering: false })), { key, condition, phase, entering: true }]);
  }
  useEffect(() => {
    if (layers.length < 2) return undefined;
    // Also drop the fade class: the sky is then whole even where the animation clock never ran.
    const timer = setTimeout(() => setLayers(current => current.slice(-1).map(layer => ({ ...layer, entering: false }))),
      SKY_FADE_MS + 500);
    return () => clearTimeout(timer);
  }, [layers]);
  return <div className="mw-wx-sky" aria-hidden="true">
    {layers.map(layer => <SkyLayer key={layer.key} {...layer} />)}
  </div>;
}
