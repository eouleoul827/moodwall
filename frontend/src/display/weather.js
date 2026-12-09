import { useEffect, useState } from 'react';
import { displayRequest } from './display-session.js';
import { periodFor } from './themes.js';

// The server reads the weather at Jeonju University and computes today's sunrise and sunset.
// The wall never contacts a weather service itself; only these reviewed keys reach the page.
export const WEATHER_PATH = '/api/display/weather';
export const WEATHER_REFRESH_MS = 10 * 60_000;
// A failure or an older server (404) keeps the current sky and asks less often.
export const WEATHER_MAX_BACKOFF_MS = 60 * 60_000;
// The server stops sending a condition after two hours; this guards a wall that lost the server.
export const WEATHER_STALE_MS = 3 * 60 * 60_000;
// The sky turns over 20-30 minutes around sunrise and sunset, as the design note asks.
export const DAWN_BEFORE_MS = 30 * 60_000, DAWN_AFTER_MS = 20 * 60_000;
export const DUSK_BEFORE_MS = 25 * 60_000, DUSK_AFTER_MS = 30 * 60_000;

/** Design sky colours (moodwall-design/display/display-idle.html MW_SKY and MW_DUSK). */
export const WEATHER_SKIES = Object.freeze({
  CLEAR: { label: '맑음', day: ['#5FB4F0', '#CDEBFC'], dusk: ['#F28D6E', '#FFD2A1'], night: ['#0A1430', '#1D2E5C'], lightInk: { day: false, dusk: false } },
  // Not in the design's five: the clear sky with a few white clouds drifting over it.
  PARTLY_CLOUDY: { label: '구름많음', day: ['#5FB4F0', '#CDEBFC'], dusk: ['#F28D6E', '#FFD2A1'], night: ['#0A1430', '#1D2E5C'], lightInk: { day: false, dusk: false } },
  CLOUDY: { label: '흐림', day: ['#9AA8B6', '#D8DEE5'], dusk: ['#9A8C97', '#D8C5BF'], night: ['#151A26', '#2A3242'], lightInk: { day: false, dusk: false } },
  RAIN: { label: '비', day: ['#5E6E82', '#A3B1BF'], dusk: ['#565B72', '#9898AD'], night: ['#0E131E', '#222B3A'], lightInk: { day: true, dusk: true } },
  SNOW: { label: '눈', day: ['#AEBCCB', '#E6ECF2'], dusk: ['#A79DB3', '#E3D7DC'], night: ['#1A2234', '#323D55'], lightInk: { day: false, dusk: false } },
  STORM: { label: '뇌우', day: ['#363F4F', '#5F6A7B'], dusk: ['#383344', '#5D5367'], night: ['#07090F', '#1A1F2B'], lightInk: { day: true, dusk: true } },
});

function instant(value) {
  if (typeof value !== 'string' || value.length > 64) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Accept only the reviewed response shape; anything else means "no weather". */
export function parseWeather(value) {
  if (!value || typeof value !== 'object') return null;
  const sunrise = instant(value.sunrise), sunset = instant(value.sunset);
  const sun = sunrise !== null && sunset !== null && sunrise < sunset && sunset - sunrise < 86_400_000
    ? { sunrise, sunset } : null;
  const condition = typeof value.condition === 'string' && Object.hasOwn(WEATHER_SKIES, value.condition) ? value.condition : null;
  const observedAt = instant(value.observedAt);
  const temperature = typeof value.temperatureC === 'number' && Number.isFinite(value.temperatureC) &&
    value.temperatureC > -60 && value.temperatureC < 60 ? value.temperatureC : null;
  if (!sun && !condition) return null;
  return { sun, condition: condition && observedAt !== null ? condition : null,
    temperatureC: condition && observedAt !== null ? temperature : null, observedAt };
}

/** The condition to draw now, or null for the approved default sky. */
export function currentCondition(weather, now) {
  if (!weather?.condition || weather.observedAt === null) return null;
  return now - weather.observedAt <= WEATHER_STALE_MS ? weather.condition : null;
}

/** Panels and cloud colours: real daylight when the server knows the sun, else fixed hours. */
export function displayPeriod(now, sun) {
  if (!sun) return periodFor(now);
  return now >= sun.sunrise && now < sun.sunset ? 'day' : 'night';
}

/** The sky alone also has dawn and dusk. */
export function skyPhase(now, sun) {
  if (!sun) return periodFor(now);
  if (now >= sun.sunrise - DAWN_BEFORE_MS && now < sun.sunrise + DAWN_AFTER_MS) return 'dusk';
  if (now >= sun.sunset - DUSK_BEFORE_MS && now < sun.sunset + DUSK_AFTER_MS) return 'dusk';
  return displayPeriod(now, sun);
}

/** Dark text over the bright skies, light text over the dark ones and the default sky. */
export function skyInk(condition, phase) {
  if (!condition || phase === 'night') return 'light';
  return WEATHER_SKIES[condition].lightInk[phase] ? 'light' : 'dark';
}

export function weatherCaption(condition, temperatureC) {
  if (!condition) return '';
  const label = WEATHER_SKIES[condition].label;
  return temperatureC === null ? label : `${label} ${Math.round(temperatureC)}°C`;
}

/** Once when the wall opens, then every ten minutes. Failure keeps the last reading and
 *  doubles the wait up to an hour. Nothing is reported to diagnostics. */
export function useDisplayWeather(fetcher, enabled) {
  const [weather, setWeather] = useState(null);
  useEffect(() => {
    if (!enabled) { setWeather(null); return undefined; }
    let active = true, timer = null, delay = WEATHER_REFRESH_MS;
    const controller = new AbortController();
    const load = async () => {
      try {
        const value = parseWeather(await displayRequest(WEATHER_PATH, { signal: controller.signal, fetcher }));
        if (!active) return;
        if (value) { setWeather(value); delay = WEATHER_REFRESH_MS; }
        else delay = Math.min(delay * 2, WEATHER_MAX_BACKOFF_MS);
      } catch {
        if (!active || controller.signal.aborted) return;
        delay = Math.min(delay * 2, WEATHER_MAX_BACKOFF_MS);
      }
      if (active) timer = setTimeout(load, delay);
    };
    void load();
    return () => { active = false; controller.abort(); clearTimeout(timer); };
  }, [fetcher, enabled]);
  return weather;
}
