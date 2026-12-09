import { useEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import QRCode from 'qrcode';
import { createMoodwallDisplayRuntime } from '@clients/display/playback-browser.mjs';
import { DISPLAY_PALETTES, particleStyles, seedFor, themeFor, THEMES } from './themes.js';
import './display.css';
import './display-scene.css';
import DisplayBackdrop from './DisplayBackdrop.jsx';
import RoundedCloudField from './RoundedCloudField.jsx';
import WeatherSky from './WeatherSky.jsx';
import { currentCondition, displayPeriod, skyInk, skyPhase, useDisplayWeather, WEATHER_SKIES } from './weather.js';
import MoodBackground from './background/MoodBackground.jsx';
import { prepareMoodBackground } from './background/assets.js';
import { createEasterEggs, EGG_LABELS } from './easter-eggs.js';
import './easter-eggs.css';
import LedQr from './LedQr.jsx';
import { AUTH_ERRORS, displayRequest, useDisplaySession } from './display-session.js';
import { createDisplayDiagnostics } from './display-diagnostics.js';

const EMPTY_BUBBLES = { visible: false, bubbles: [], totalCount: 0 };
// The forecast and drifting field describe the same retained pool; the heading counts the whole day.
export const MAX_DRIFTING_CLOUDS = 30;
const RECHECK_AFTER_403_MS = 30_000;
const ICON_CLOUD = 'M32 75h41a17 17 0 0 0 1-34 25 25 0 0 0-46-1 18 18 0 0 0 4 35Z';
const ICON_MOON = 'M46 19A18 18 0 1 0 57 42 14 14 0 0 1 46 19Z';
const iconCloud = (fill = '#fff', transform) =>
  <path d={ICON_CLOUD} transform={transform} fill={fill} stroke="currentColor" strokeWidth="2" />;

// Without a reading this is the approved sun-behind-cloud mark; with one it draws the
// weather the sky shows (no temperature), and a moon instead of the sun after sunset.
function WeatherIcon({ className = '', condition = null, night = false }) {
  const label = condition ? WEATHER_SKIES[condition].label : null;
  const a11y = label ? { role: 'img', 'aria-label': `지금 날씨 ${label}` } : { 'aria-hidden': true };
  const wet = ['RAIN', 'SNOW', 'STORM'].includes(condition);
  return <svg className={className} viewBox="0 0 100 100" fill="none" data-weather={condition ?? 'DEFAULT'} {...a11y}>
    {condition === 'CLEAR' ? night
      ? <><path d={ICON_MOON} transform="translate(-2 3) scale(1.3)" fill="#f6d49b" /><circle cx="80" cy="26" r="3" fill="#f6d49b" /><circle cx="74" cy="76" r="2" fill="#f6d49b" /></>
      : <><circle cx="50" cy="50" r="20" fill="#f6d49b" />
        <path d="M78 50h8M70 70l6 6M50 78v8M30 70l-6 6M22 50h-8M30 30l-6-6M50 22v-8M70 30l6-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></>
    : condition === 'CLOUDY' ? <>{iconCloud('#dfe4ea', 'translate(24 -6) scale(.8)')}{iconCloud('#fff', 'translate(-4 6)')}</>
    : wet ? <>{iconCloud(condition === 'STORM' ? '#c9d0da' : '#fff', 'translate(0 -12)')}
      {condition === 'RAIN' && <path d="M38 72l-4 12M54 72l-4 12M70 72l-4 12" stroke="#5b9be0" strokeWidth="6" strokeLinecap="round" />}
      {condition === 'SNOW' && [[36, 76], [54, 84], [70, 74]].map(([cx, cy]) => <circle key={cx} cx={cx} cy={cy} r="6" fill="#fff" stroke="currentColor" strokeWidth="2" />)}
      {condition === 'STORM' && <path d="M56 58 44 76h10l-6 16 16-22H54l6-12Z" fill="#f6c945" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />}</>
    : <>{condition && night ? <path d={ICON_MOON} transform="translate(-8 -10)" fill="#f6d49b" /> : <circle cx="40" cy="36" r="18" fill="#f6d49b" />}
      {iconCloud()}
      {!(condition && night) && <path d="M40 21v-7M19 36h-7M24 20l-5-5M59 19l5-5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />}</>}
  </svg>;
}

function EmotionMark({ sceneId = 'neutral', className = '' }) {
  const isHeart = ['joy', 'excitement'].includes(sceneId);
  return <svg className={className} viewBox="0 0 100 100" aria-hidden="true">
    {isHeart ? <path d="M50 83 17 53C-4 31 27 9 50 32 73 9 104 31 83 53Z" fill="currentColor" /> :
      sceneId === 'sadness' ? <><path d="M20 55h58a15 15 0 0 0-2-30 25 25 0 0 0-46 0 15 15 0 0 0-10 30Z" fill="currentColor" /><path d="m30 68-5 12m25-12-5 12m25-12-5 12" stroke="currentColor" strokeWidth="5" strokeLinecap="round" /></> :
      sceneId === 'tired' ? <path d="M24 70h51a17 17 0 0 0-2-34 24 24 0 0 0-45-3 19 19 0 0 0-4 37Z" fill="currentColor" /> :
      sceneId === 'anger' ? <path d="M51 8C74 32 33 34 65 55c-1-15 8-20 8-20 27 36 9 58-23 58-37 0-46-34-22-58 0 21 8 22 10 23C27 30 52 24 51 8Z" fill="currentColor" /> :
      <path d="m50 5 11 30 32 15-32 13-11 32-12-32L6 50l32-15Z" fill="currentColor" />}
  </svg>;
}

function SceneParticles({ item }) {
  const seed = seedFor(item.sceneSeed);
  const theme = themeFor(item);
  return <div className={`mw-particles mw-effect-${theme.effect}`} aria-hidden="true">
    {Array.from({ length: 30 }, (_, index) => <span key={index} style={particleStyles(seed, index)}>
      {['hearts', 'petals', 'sparkles'].includes(theme.effect) && <EmotionMark sceneId={item.sceneId} />}
    </span>)}
  </div>;
}


// Everyday (neutral) clouds still get their spotlight and drift on the wall, but the
// forecast only weighs the seven moods against each other, so its bars add up to 100%.
const FORECAST_MOODS = Object.keys(THEMES).filter(id => id !== 'neutral');

function MoodForecast({ bubbles, condition = null, night = false }) {
  const counts = useMemo(() => {
    const values = FORECAST_MOODS.map(id => ({ id, ...THEMES[id], count: 0 }));
    for (const bubble of bubbles) {
      const value = values.find(entry => entry.id === bubble.sceneId);
      if (value) value.count++;
    }
    return values;
  }, [bubbles]);
  const total = counts.reduce((sum, entry) => sum + entry.count, 0);
  const top = counts.reduce((a, b) => a.count >= b.count ? a : b);
  // Only everyday clouds in the sky: nothing to weigh, but the sky is not empty either.
  const heading = total ? top.forecast : bubbles.length ? THEMES.neutral.forecast : '어떤 기분이든\n들려주세요';
  return <aside className="mw-forecast" aria-label="이 화면의 기분 분포">
    <div className="mw-eyebrow">지금의 무드 예보</div>
    <div className="mw-forecast-heading"><WeatherIcon className="mw-weather-icon" condition={condition} night={night} />
      <h2>{heading}</h2></div>
    <div className="mw-mood-bars">{counts.map(entry =>
      <div className="mw-mood-row" key={entry.id}>
        <span>{entry.label}</span><div className="mw-mood-track"><i style={{ width: `${total ? entry.count / total * 100 : 0}%`, background: entry.color }} /></div>
        <small>{total ? Math.round(entry.count / total * 100) : 0}%</small>
      </div>)}</div>
  </aside>;
}

export default function DisplayApp({ runtimeFactory = createMoodwallDisplayRuntime, fetcher = fetch, BubbleFieldComponent = RoundedCloudField, easterEggs }) {
  // Only a new credential starts a new runtime. Session metadata can refresh
  // independently; playback/snapshot responses remain authoritative for mode.
  const { runtimeSession: session, csrfRef, invalidate, check } = useDisplaySession(fetcher);
  const [bubbles, setBubbles] = useState(EMPTY_BUBBLES), [spotlight, setSpotlight] = useState(null);
  const [qr, setQr] = useState(null), [mode, setMode] = useState('MOODWALL'), [now, setNow] = useState(Date.now());
  const [authority, setAuthority] = useState({ connected: false, until: 0 });
  const [fatal, setFatal] = useState(false), [todayCount, setTodayCount] = useState(null);
  // Jeonju University weather and today's sun, read by the server (never by this page).
  const weather = useDisplayWeather(fetcher, Boolean(session));
  const sceneElement = useRef(null), runtimeRef = useRef(null), diagnosticsRef = useRef(null), spotlightRef = useRef(null);
  const eggsRef = useRef(null);
  if (!eggsRef.current) eggsRef.current = easterEggs || createEasterEggs();
  // The visible clock and day/night colours follow the server, not a library laptop's clock.
  const clockOffsetRef = useRef(0), lastRecheckRef = useRef(-Infinity);
  const syncClock = serverNow => {
    const parsed = Date.parse(serverNow);
    if (Number.isFinite(parsed)) clockOffsetRef.current = parsed - Date.now();
  };

  useEffect(() => {
    const clock = setInterval(() => setNow(Date.now() + clockOffsetRef.current), 1000);
    return () => clearInterval(clock);
  }, []);

  // A signage panel must not follow the laptop's "reduce animations" setting, which
  // managed school PCs often switch off for speed; viewers cannot change it anyway.
  useEffect(() => {
    document.documentElement.classList.add('mw-signage');
    return () => document.documentElement.classList.remove('mw-signage');
  }, []);

  // Keep the laptop from blanking the panel while the wall is visible.
  useEffect(() => {
    if (!session || typeof navigator === 'undefined' || !navigator.wakeLock?.request) return undefined;
    let active = true, lock = null;
    const acquire = async () => {
      if (!active || document.visibilityState !== 'visible' || (lock && !lock.released)) return;
      try { lock = await navigator.wakeLock.request('screen'); } catch { /* power policy may refuse */ }
      if (!active) void lock?.release().catch(() => {});
    };
    void acquire();
    document.addEventListener('visibilitychange', acquire);
    return () => {
      active = false; document.removeEventListener('visibilitychange', acquire);
      void lock?.release().catch(() => {});
    };
  }, [session]);

  useEffect(() => {
    if (!session) return;
    let active = true, bubbleSignature = '', qrTimer = null, qrBusy = false, qrAgain = false, invalidated = false;
    let qrNotBefore = 0, latestControl = null, currentMode = session.mode;
    const controller = new AbortController();
    const diagnostics = createDisplayDiagnostics({ fetcher, csrfToken: () => csrfRef.current });
    diagnosticsRef.current = diagnostics;
    setMode(session.mode); setBubbles(EMPTY_BUBBLES); setQr(null); setFatal(false);
    setAuthority({ connected: false, until: 0 });
    const revoke = () => {
      if (!active || invalidated) return;
      invalidated = true;
      runtimeRef.current?.resetAuthentication();
      controller.abort(); clearTimeout(qrTimer);
      setQr(null); setBubbles(EMPTY_BUBBLES); setSpotlight(null);
      setAuthority({ connected: false, until: 0 }); invalidate();
    };
    // 403 is never a revocation: refresh the session (a new CSRF token) at a bounded rate.
    const recheck = () => {
      if (performance.now() - lastRecheckRef.current < RECHECK_AFTER_403_MS) return;
      lastRecheckRef.current = performance.now(); void check();
    };
    const observedFetch = async (path, options) => {
      const response = await fetcher(path, options);
      if (!active || invalidated) return response;
      if (AUTH_ERRORS.has(response.status)) revoke();
      else if (response.status === 403) recheck();
      return response;
    };
    const renderer = {
      async prepare(item, { signal }) {
        if (signal.aborted) throw signal.reason;
        if (item.sceneVersion !== '1' || !Object.hasOwn(THEMES, item.sceneId)) {
          diagnostics.record('RENDER', 'ASSET_FAILURE');
          throw Object.assign(new Error('UNSUPPORTED_SCENE'), { code: 'ASSET_FAILURE' });
        }
        try {
          await prepareMoodBackground(item.sceneId, { signal });
          if (signal.aborted) throw signal.reason;
          await document.fonts?.load('400 96px "Jua"', item.content);
          if (signal.aborted) throw signal.reason;
          await document.fonts?.load('700 96px "Noto Sans KR"', item.content);
          if (signal.aborted) throw signal.reason;
          await document.fonts?.ready;
          if (signal.aborted) throw signal.reason;
          diagnostics.record('RENDER', 'ASSET_FAILURE', 'RECOVERED');
        } catch (error) { if (!signal.aborted) diagnostics.record('RENDER', 'ASSET_FAILURE'); throw error; }
      },
      show(item, display) {
        if (!active || invalidated || document.visibilityState !== 'visible') throw new Error('PAGE_HIDDEN');
        if (currentMode !== 'MOODWALL') throw new Error('PAGE_HIDDEN');
        spotlightRef.current = item;
        // The controller passes the server-chosen full-screen time for the progress bar.
        const durationMs = Number.isInteger(display?.durationMs) ? display.durationMs : 15_000;
        // Decided once per message; a re-shown message keeps the same easter egg.
        const egg = eggsRef.current.next(item);
        flushSync(() => setSpotlight({ ...item, displayDurationMs: durationMs, egg }));
        if (sceneElement.current) sceneElement.current.hidden = false;
      },
      hide() {
        spotlightRef.current = null;
        if (sceneElement.current) sceneElement.current.hidden = true;
        if (active) setSpotlight(null);
      },
    };
    const runtime = runtimeFactory({ boardId: session.boardId, renderer, csrfToken: () => csrfRef.current,
      fetch: observedFetch,
      renderBubbles(view) {
        if (!active || invalidated) return;
        const retained = view.visible ? view.bubbles.filter(bubble => bubble.phase !== 'AMBIENT').slice(-MAX_DRIFTING_CLOUDS) : [];
        const signature = JSON.stringify([view.visible, retained.map(bubble => [bubble.id, bubble.content, bubble.sceneId, bubble.phase])]);
        if (signature !== bubbleSignature) {
          bubbleSignature = signature; setBubbles({ ...view, bubbles: retained, totalCount: retained.length });
        }
      },
      onState(state) {
        if (!active || invalidated) return;
        if (state.storageAvailable === false) diagnostics.record('CACHE', 'STORAGE_UNAVAILABLE');
        else if (state.storageAvailable === true) diagnostics.record('CACHE', 'STORAGE_UNAVAILABLE', 'RECOVERED');
        if (state.fatal) { renderer.hide(); setFatal(true); setAuthority({ connected: false, until: 0 }); return; }
        // Playback and snapshots travel independently. A late snapshot must not
        // pause a newer presentation, nor may a late playback reopen a pause.
        if (/^\d+$/.test(state.deviceGeneration) && /^\d+$/.test(state.revision)) {
          const next = { generation: BigInt(state.deviceGeneration), revision: BigInt(state.revision), at: Date.parse(state.serverNow) };
          if (latestControl && (next.generation < latestControl.generation ||
              next.generation === latestControl.generation && (next.revision < latestControl.revision ||
              next.revision === latestControl.revision && next.at < latestControl.at))) return;
          latestControl = next;
        }
        if (state.serverNow) syncClock(state.serverNow);
        if (state.mode) { currentMode = state.mode; setMode(state.mode); }
        if (state.source === 'playback' && Number.isInteger(state.todayCount)) setTodayCount(state.todayCount);
        if (state.mode && state.mode !== 'MOODWALL' || Array.isArray(state.removedIds) && state.removedIds.includes(spotlightRef.current?.id)) {
          renderer.hide(); runtimeRef.current?.player?.pause('HIDDEN');
        }
        if (state.connected === false) { setAuthority({ connected: false, until: 0 }); return; }
        if (state.connected === true) diagnostics.record(state.source === 'snapshot' ? 'CACHE' : 'PLAYBACK', 'CONNECTION_FAILED', 'RECOVERED');
        if (state.source === 'playback' && state.attempt?.status === 'PLAYING') {
          diagnostics.record('PLAYBACK', 'PLAYBACK_OWNED', 'RECOVERED');
          diagnostics.record('PLAYBACK', 'PLAYBACK_INTERRUPTED', 'RECOVERED');
        }
        if (state.source === 'playback' && state.attempt?.status === 'DONE') diagnostics.record('PLAYBACK', 'PLAYBACK_UNKNOWN', 'RECOVERED');
        // Runtime uses the RTT-adjusted server clock; raw serverNow would extend a slow response's lease.
        if (Number.isFinite(state.monotonicLeaseUntil)) setAuthority({ connected: true, until: state.monotonicLeaseUntil });
      },
      onProblem(error) {
        if (!active || invalidated) return;
        if (AUTH_ERRORS.has(error?.status)) revoke();
        else {
          if (error?.status === 403) recheck();
          const code = error?.code === 'PLAYBACK_OWNED' ? 'PLAYBACK_OWNED'
            : ['STORAGE_UNAVAILABLE', 'CACHE_STORAGE_UNAVAILABLE', 'COMPLETED_CACHE_UNVERIFIED'].includes(error?.code) ? 'STORAGE_UNAVAILABLE'
            : error?.fatal ? 'RENDER_FAILURE'
            : error?.outcome === 'UNKNOWN' ? 'PLAYBACK_UNKNOWN'
            : error?.outcome === 'INTERRUPTED' ? 'PLAYBACK_INTERRUPTED' : 'CONNECTION_FAILED';
          diagnostics.record(code === 'STORAGE_UNAVAILABLE' || error?.source === 'snapshot' ? 'CACHE' : error?.fatal ? 'RENDER' : 'PLAYBACK', code);
        }
      },
    });
    runtimeRef.current = runtime;
    const refreshQr = async () => {
      if (!active || invalidated) return;
      if (qrBusy) { qrAgain = true; return; }
      if (performance.now() < qrNotBefore) {
        clearTimeout(qrTimer); qrTimer = setTimeout(refreshQr, qrNotBefore - performance.now()); return;
      }
      qrBusy = true; clearTimeout(qrTimer);
      const started = performance.now();
      try {
        const ticket = await displayRequest('/api/display/qr', { signal: controller.signal, fetcher: observedFetch });
        const url = new URL(ticket.joinUrl);
        if (!['https:', 'http:'].includes(url.protocol)) throw new Error('INVALID_QR');
        // One pixel per module; LedQr enlarges it by whole physical pixels.
        const image = await QRCode.toDataURL(ticket.joinUrl, { errorCorrectionLevel: 'M', margin: 2, scale: 1, color: { dark: '#32372fff', light: '#ffffffff' } });
        if (!active || invalidated) return;
        const validFor = Date.parse(ticket.validUntil) - Date.parse(ticket.serverNow);
        const rotatesIn = Date.parse(ticket.rotatesAt) - Date.parse(ticket.serverNow);
        if (!Number.isFinite(validFor) || validFor <= 0 || !Number.isFinite(rotatesIn) || performance.now() >= started + validFor) throw new Error('INVALID_QR');
        syncClock(ticket.serverNow);
        setQr({ image, expires: started + validFor });
        diagnostics.record('QR', 'QR_UNAVAILABLE', 'RECOVERED');
        qrNotBefore = 0;
        qrTimer = setTimeout(refreshQr, Math.max(1000, Math.min(30_000, rotatesIn)));
      } catch (error) {
        if (active && !invalidated && error.name !== 'AbortError') {
          diagnostics.record('QR', 'QR_UNAVAILABLE');
          const delay = error.status === 429 ? Math.max(5000, error.retryAfterMs || 5000) : 5000;
          qrNotBefore = performance.now() + delay;
          qrTimer = setTimeout(refreshQr, delay);
        }
      } finally { qrBusy = false; if (active && !invalidated && qrAgain) { qrAgain = false; void refreshQr(); } }
    };
    let events;
    try {
      if (typeof EventSource !== 'undefined') {
        events = new EventSource('/api/display/events');
        events.addEventListener('state.changed', () => void runtime.refresh());
        events.addEventListener('qr.changed', () => void refreshQr());
      }
    } catch { diagnostics.record('PLAYBACK', 'CONNECTION_FAILED'); }
    runtime.start(); void refreshQr();
    return () => {
      active = false; runtime.stop(); runtimeRef.current = null;
      controller.abort(); clearTimeout(qrTimer); events?.close(); diagnostics.stop(); diagnosticsRef.current = null;
    };
  }, [session, runtimeFactory, fetcher, invalidate, check, csrfRef]);

  const validQr = Boolean(qr && mode === 'MOODWALL' && authority.connected && performance.now() < authority.until && performance.now() < qr.expires);
  const wallAvailable = Boolean(session && mode === 'MOODWALL' && bubbles.visible && !fatal);
  useEffect(() => {
    if (wallAvailable) diagnosticsRef.current?.record('RENDER', 'RENDER_FAILURE', 'RECOVERED');
  }, [wallAvailable]);
  const date = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', weekday: 'long' }).format(now);
  const time = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  const period = displayPeriod(now, weather?.sun), palette = DISPLAY_PALETTES[period], theme = themeFor(spotlight, period);
  const condition = currentCondition(weather, now), phase = skyPhase(now, weather?.sun);
  // The wall shows at most 30; the server counts every cloud of the day. Never fewer than are on screen.
  const dayCount = Math.max(todayCount ?? 0, bubbles.bubbles.length);
  if (!session || fatal) return <DisplayBackdrop />;

  return <main className={`mw-display mw-cloud-wall mw-display-${period}${skyInk(condition, phase) === 'dark' ? ' mw-sky-ink-dark' : ''}`} style={{ '--scene-color': theme.color, '--scene-tint': theme.tint,
    '--mw-bg': palette.bg, '--mw-panel': palette.panel, '--mw-ink': palette.ink, '--mw-sub': palette.sub,
    '--mw-line': palette.line, '--mw-track': palette.track, '--mw-sky-top': palette.skyTop,
    '--mw-sky-bottom': palette.skyBottom, '--mw-cloud-ink': palette.cloudInk, '--mw-shadow': palette.shadow }}>
    {!wallAvailable && <DisplayBackdrop />}
    <div className="mw-display-frame">
    <div className="mw-wall-content" hidden={!wallAvailable}>
      <WeatherSky condition={condition} phase={phase} />
      <BubbleFieldComponent view={bubbles} period={period} serverNow={now} />
      <div className="mw-wall-layout">
        <aside className="mw-join-panel">
          <div className="mw-wordmark">MOOD WALL</div>
          <h1>오늘 기분,<br />한 줄로 남겨요</h1>
          <div className="mw-qr-box">{validQr ? <LedQr image={qr.image} alt="기분을 남기는 참여 QR 코드" /> : <WeatherIcon />}</div>
          {validQr && <p>카메라로 찍어주세요</p>}
        </aside>
        <section className="mw-wall-center">
          <header className="mw-wall-heading"><div><p>{date}</p><h2><em key={dayCount}>{dayCount}</em>개의 구름이 머물다 갔어요</h2></div><time>{time}</time></header>
        </section>
        <MoodForecast bubbles={bubbles.bubbles} condition={condition} night={phase === 'night'} />
      </div>
    </div>
    <section ref={sceneElement} className="mw-spotlight" hidden={!spotlight} aria-live="polite" aria-label="새로운 메시지">
      {spotlight && <div className="mw-spotlight-inner has-mood-bg" key={spotlight.id}>
        <MoodBackground emotion={spotlight.sceneId} content={spotlight.content} seed={spotlight.sceneSeed ?? spotlight.id} side="left" special={spotlight.egg?.kind} />
        {spotlight.egg && <p className={`mw-egg-banner is-${spotlight.egg.kind}`}>{EGG_LABELS[spotlight.egg.kind](spotlight.egg)}</p>}
        <SceneParticles item={spotlight} /><EmotionMark className="mw-scene-mark" sceneId={spotlight.sceneId} />
        <header><span className="mw-emotion-pill">{theme.label}</span><p>새 구름이 도착했어요</p></header>
        <p className="mw-full-message" style={{ '--message-font': [...spotlight.content].length > 24 ? 4.5 : 5.1667 }}>{spotlight.content}</p>
        <footer><span>익명 · 방금 전</span>{validQr && <div className="mw-spotlight-qr"><p>나도 남기기<br /><small>QR을 찍어주세요</small></p><div className="mw-spotlight-qr-box"><LedQr image={qr.image} alt="기분을 남기는 참여 QR 코드" /></div></div>}</footer>
        <div className="mw-duration-track" data-duration-seconds={spotlight.displayDurationMs / 1000}
          style={{ '--play-duration': `${spotlight.displayDurationMs}ms` }} aria-hidden="true"><i /></div>
      </div>}
    </section>
    </div>
  </main>;
}
