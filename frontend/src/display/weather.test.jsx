import { act, render, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WeatherSky, { BOLT_CYCLE_MS, PARTICLES, SKY_FADE_MS } from './WeatherSky.jsx';
import { readFileSync } from 'node:fs';
import {
  currentCondition, displayPeriod, parseWeather, skyInk, skyPhase, useDisplayWeather, weatherCaption,
  WEATHER_MAX_BACKOFF_MS, WEATHER_PATH, WEATHER_REFRESH_MS, WEATHER_SKIES, WEATHER_STALE_MS,
} from './weather.js';

const reading = {
  condition: 'RAIN', temperatureC: 6.4, observedAt: '2026-12-09T07:45:00Z',
  sunrise: '2026-12-08T22:29:00Z', sunset: '2026-12-09T08:17:00Z', serverNow: '2026-12-09T07:50:00Z',
};
const at = value => Date.parse(value);
const json = (value, status = 200) => ({ ok: status >= 200 && status < 300, status, headers: new Headers(), json: async () => value });

describe('weather reading', () => {
  it('accepts only the reviewed shape and keeps the sun without a condition', () => {
    expect(parseWeather(reading)).toEqual({ condition: 'RAIN', temperatureC: 6.4, observedAt: at(reading.observedAt),
      sun: { sunrise: at(reading.sunrise), sunset: at(reading.sunset) } });
    expect(parseWeather({ ...reading, condition: null, temperatureC: null }))
      .toMatchObject({ condition: null, temperatureC: null, sun: { sunrise: at(reading.sunrise) } });
    for (const condition of ['__proto__', 'constructor', 'url(x)', 'rain', 3]) {
      expect(parseWeather({ ...reading, condition })?.condition).toBeNull();
    }
    expect(parseWeather({ ...reading, temperatureC: '6' }).temperatureC).toBeNull();
    expect(parseWeather({ ...reading, temperatureC: 99 }).temperatureC).toBeNull();
    expect(parseWeather({ ...reading, sunrise: reading.sunset, sunset: reading.sunrise }).sun).toBeNull();
    expect(parseWeather({ ...reading, observedAt: 'yesterday' })).toMatchObject({ condition: null, temperatureC: null });
    expect(parseWeather({ boardId: 'x', joinUrl: 'https://example.test' })).toBeNull();
    expect(parseWeather(null)).toBeNull();
  });

  it('drops a condition that is more than three hours old', () => {
    const weather = parseWeather(reading);
    expect(currentCondition(weather, weather.observedAt + WEATHER_STALE_MS)).toBe('RAIN');
    expect(currentCondition(weather, weather.observedAt + WEATHER_STALE_MS + 1)).toBeNull();
    expect(currentCondition(null, Date.now())).toBeNull();
  });

  it('turns the panels at sunrise and sunset and the sky through dawn and dusk', () => {
    const sun = parseWeather(reading).sun;
    expect(displayPeriod(at('2026-12-08T22:28:59Z'), sun)).toBe('night');
    expect(displayPeriod(at('2026-12-08T22:29:00Z'), sun)).toBe('day');
    expect(displayPeriod(at('2026-12-09T08:16:59Z'), sun)).toBe('day');
    expect(displayPeriod(at('2026-12-09T08:17:00Z'), sun)).toBe('night');
    expect(skyPhase(at('2026-12-08T21:58:59Z'), sun)).toBe('night');
    expect(skyPhase(at('2026-12-08T21:59:00Z'), sun)).toBe('dusk');
    expect(skyPhase(at('2026-12-08T22:48:59Z'), sun)).toBe('dusk');
    expect(skyPhase(at('2026-12-08T22:49:00Z'), sun)).toBe('day');
    expect(skyPhase(at('2026-12-09T07:51:59Z'), sun)).toBe('day');
    expect(skyPhase(at('2026-12-09T07:52:00Z'), sun)).toBe('dusk');
    expect(skyPhase(at('2026-12-09T08:46:59Z'), sun)).toBe('dusk');
    expect(skyPhase(at('2026-12-09T08:47:00Z'), sun)).toBe('night');
  });

  it('falls back to the fixed Korean hours when the server knows no sun', () => {
    expect(displayPeriod(at('2026-11-04T21:00:00Z'), null)).toBe('day');
    expect(skyPhase(at('2026-11-05T09:00:00Z'), null)).toBe('night');
  });

  it('uses dark text only over the bright skies', () => {
    expect(skyInk(null, 'day')).toBe('light');
    expect(skyInk('CLEAR', 'day')).toBe('dark');
    expect(skyInk('CLEAR', 'dusk')).toBe('dark');
    expect(skyInk('CLEAR', 'night')).toBe('light');
    expect(skyInk('RAIN', 'day')).toBe('light');
    expect(skyInk('STORM', 'dusk')).toBe('light');
    expect(skyInk('SNOW', 'day')).toBe('dark');
  });

  it('captions the weather in Korean with a rounded temperature', () => {
    expect(weatherCaption('RAIN', 6.4)).toBe('비 6°C');
    expect(weatherCaption('SNOW', -2.5)).toBe('눈 -2°C');
    expect(weatherCaption('CLOUDY', null)).toBe('흐림');
    expect(weatherCaption(null, 6)).toBe('');
    expect(Object.keys(WEATHER_SKIES)).toEqual(['CLEAR', 'PARTLY_CLOUDY', 'CLOUDY', 'RAIN', 'SNOW', 'STORM']);
  });
});

describe('weather polling', () => {
  afterEach(() => vi.useRealTimers());

  it('asks once on open, then every ten minutes, and only with a session', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => json(reading));
    const { result, rerender, unmount } = renderHook(({ enabled }) => useDisplayWeather(fetcher, enabled), { initialProps: { enabled: false } });
    await act(async () => {});
    expect(fetcher).not.toHaveBeenCalled();
    rerender({ enabled: true });
    await act(async () => {});
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher.mock.calls[0][0]).toBe(WEATHER_PATH);
    expect(fetcher.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'same-origin' });
    expect(result.current.condition).toBe('RAIN');
    await act(async () => vi.advanceTimersByTimeAsync(WEATHER_REFRESH_MS - 1));
    expect(fetcher).toHaveBeenCalledTimes(1);
    await act(async () => vi.advanceTimersByTimeAsync(1));
    expect(fetcher).toHaveBeenCalledTimes(2);
    unmount();
    await act(async () => vi.advanceTimersByTimeAsync(WEATHER_MAX_BACKOFF_MS));
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps the last reading and waits longer after failures, up to an hour', async () => {
    vi.useFakeTimers();
    const fetcher = vi.fn(async () => json(reading));
    const { result, unmount } = renderHook(() => useDisplayWeather(fetcher, true));
    await act(async () => {});
    fetcher.mockImplementation(async () => json({ code: 'NOT_FOUND' }, 404));
    const waits = [];
    let last = fetcher.mock.calls.length, elapsed = 0;
    while (waits.length < 5) {
      await act(async () => vi.advanceTimersByTimeAsync(60_000));
      elapsed += 60_000;
      if (fetcher.mock.calls.length !== last) { waits.push(elapsed); elapsed = 0; last = fetcher.mock.calls.length; }
    }
    expect(waits).toEqual([10, 20, 40, 60, 60].map(minutes => minutes * 60_000));
    expect(result.current.condition).toBe('RAIN');
    fetcher.mockImplementation(async () => json({ ...reading, condition: 'SNOW' }));
    await act(async () => vi.advanceTimersByTimeAsync(WEATHER_MAX_BACKOFF_MS));
    expect(result.current.condition).toBe('SNOW');
    const settled = fetcher.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(WEATHER_REFRESH_MS));
    expect(fetcher).toHaveBeenCalledTimes(settled + 1);
    unmount();
  });
});

describe('weather sky', () => {
  afterEach(() => vi.useRealTimers());
  const layer = container => container.querySelector('.mw-wx-layer:last-child');

  it('keeps the approved sky when there is no weather', () => {
    const { container } = render(<WeatherSky condition={null} phase="day" />);
    expect(layer(container).dataset.weather).toBe('DEFAULT');
    expect(container.querySelector('.mw-wx-gradient').style.background).toContain('rgb(65, 93, 124)');
    expect(container.querySelector('.mw-wx-rain, .mw-wx-snow, .mw-wx-lightning, .mw-wx-overcast')).toBeNull();
  });

  it.each([
    ['CLEAR', 'day', { sun: 1, stars: 0, overcast: 0, rain: 0, snow: 0, lightning: 0 }],
    ['CLEAR', 'night', { sun: 0, stars: PARTICLES.stars, overcast: 0, rain: 0, snow: 0, lightning: 0 }],
    ['PARTLY_CLOUDY', 'dusk', { sun: 1, stars: 0, overcast: 3, rain: 0, snow: 0, lightning: 0 }],
    ['CLOUDY', 'day', { sun: 0, stars: 0, overcast: 5, rain: 0, snow: 0, lightning: 0 }],
    ['RAIN', 'night', { sun: 0, stars: 0, overcast: 5, rain: PARTICLES.rain, snow: 0, lightning: 0 }],
    ['SNOW', 'day', { sun: 0, stars: 0, overcast: 0, rain: 0, snow: PARTICLES.snow, lightning: 0 }],
    ['STORM', 'dusk', { sun: 0, stars: 0, overcast: 5, rain: PARTICLES.stormRain, snow: 0, lightning: 2 }],
  ])('draws the design effects for %s at %s', (condition, phase, expected) => {
    const { container } = render(<WeatherSky condition={condition} phase={phase} />);
    const count = selector => container.querySelectorAll(selector).length;
    expect(layer(container).dataset.weather).toBe(condition);
    expect(container.querySelector('.mw-wx-gradient').style.background).toContain('linear-gradient(180deg');
    expect({ sun: count('.mw-wx-sun'), stars: count('.mw-wx-stars i'), overcast: count('.mw-wx-overcast-cloud'),
      rain: count('.mw-wx-rain i'), snow: count('.mw-wx-snow > i'), lightning: count('.mw-wx-bolt') }).toEqual(expected);
  });

  // jsdom has no Web Animations; record what the sky would ask the compositor to run.
  function recordLoops() {
    const calls = [];
    Element.prototype.animate = function animate(keyframes, timing) {
      const animation = { cancel: vi.fn() };
      calls.push({ element: this, keyframes, timing, animation });
      return animation;
    };
    return calls;
  }
  afterEach(() => { delete Element.prototype.animate; });

  it('never flashes the whole wall', () => {
    const calls = recordLoops();
    const { container } = render(<WeatherSky condition="STORM" phase="night" />);
    expect(container.querySelector('.mw-wx-flash')).toBeNull();
    const bolts = calls.filter(call => call.element.classList.contains('mw-wx-bolt'));
    expect(bolts.map(call => call.timing.delay)).toEqual([0, -BOLT_CYCLE_MS / 2]);
    for (const { keyframes, timing } of bolts) {
      expect(Math.max(...keyframes.map(frame => frame.opacity))).toBe(.55);
      expect(timing).toMatchObject({ duration: BOLT_CYCLE_MS, iterations: Infinity });
    }
  });

  it.each([
    ['DEFAULT', 'day', 1], ['DEFAULT', 'night', PARTICLES.stars], ['CLEAR', 'day', 1], ['CLEAR', 'night', PARTICLES.stars],
    ['PARTLY_CLOUDY', 'day', 1 + 3], ['CLOUDY', 'dusk', 5], ['RAIN', 'day', 5 + PARTICLES.rain],
    ['SNOW', 'night', PARTICLES.snow], ['STORM', 'day', 5 + PARTICLES.stormRain + 2],
  ])('loops %s at %s only as compositor Web Animations', (condition, phase, loops) => {
    const calls = recordLoops();
    const { unmount } = render(<WeatherSky condition={condition === 'DEFAULT' ? null : condition} phase={phase} />);
    expect(calls).toHaveLength(loops);
    for (const { keyframes, timing } of calls) {
      expect(timing.iterations).toBe(Infinity);
      for (const frame of keyframes) {
        expect(Object.keys(frame).every(name => ['transform', 'opacity', 'offset'].includes(name))).toBe(true);
        expect(JSON.stringify(frame)).not.toMatch(/var\(|calc\(/);
      }
    }
    unmount();
    expect(calls.every(call => call.animation.cancel.mock.calls.length === 1)).toBe(true);
  });

  it('keeps no looping CSS animation, which would wake the main thread at every turn', () => {
    // Vitest runs in frontend/ (npm test); jsdom's import.meta.url is not a file URL.
    const skyCss = readFileSync('src/display/weather-sky.css', 'utf8');
    expect(skyCss.match(/@keyframes\s+[\w-]+/g)).toEqual(['@keyframes mwWxFadeIn']);
    expect(skyCss.match(/animation:[^;}]+/g)).toEqual(['animation:mwWxFadeIn 4s ease both', 'animation:none!important']);
  });

  it('holds the loops still in a reduced-motion staff preview but not on the wall', () => {
    const calls = recordLoops();
    const matchMedia = window.matchMedia;
    window.matchMedia = query => ({ matches: query === '(prefers-reduced-motion: reduce)' });
    try {
      render(<WeatherSky condition="RAIN" phase="day" />).unmount();
      expect(calls).toHaveLength(0);
      document.documentElement.classList.add('mw-signage');
      render(<WeatherSky condition="RAIN" phase="day" />).unmount();
      expect(calls).toHaveLength(5 + PARTICLES.rain);
    } finally {
      window.matchMedia = matchMedia;
      document.documentElement.classList.remove('mw-signage');
    }
  });

  it('fades a new sky in over the previous one, then removes the old layer', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(<WeatherSky condition="CLEAR" phase="day" />);
    expect(container.querySelectorAll('.mw-wx-layer')).toHaveLength(1);
    expect(layer(container).classList.contains('is-entering')).toBe(false);
    rerender(<WeatherSky condition="RAIN" phase="day" />);
    const layers = [...container.querySelectorAll('.mw-wx-layer')];
    expect(layers.map(node => node.dataset.weather)).toEqual(['CLEAR', 'RAIN']);
    expect(layers[1].classList.contains('is-entering')).toBe(true);
    act(() => { vi.advanceTimersByTime(SKY_FADE_MS + 500); });
    expect([...container.querySelectorAll('.mw-wx-layer')].map(node => node.dataset.weather)).toEqual(['RAIN']);
    expect(layer(container).classList.contains('is-entering')).toBe(false);
    rerender(<WeatherSky condition="RAIN" phase="dusk" />);
    expect([...container.querySelectorAll('.mw-wx-layer')].map(node => node.dataset.skyPhase)).toEqual(['day', 'dusk']);
  });
});
