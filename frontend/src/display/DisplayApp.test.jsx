import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DisplayApp from './DisplayApp.jsx';
import { createEasterEggs } from './easter-eggs.js';

vi.mock('qrcode', () => ({ default: { create: vi.fn(() => ({ modules: { size: 21, get: () => 0 } })) } }));
vi.mock('./background/assets.js', () => ({ assetUrl: file=>`/assets/${file}`, prepareMoodBackground: vi.fn(async () => {}) }));
const session = { csrfToken: 'display-csrf', boardId: '00000000-0000-4000-8000-000000000001', mode: 'MOODWALL', credentialExpiresAt: '2027-01-01T00:00:00Z' };
const ticket = { joinUrl: 'https://school.example/join#ticket=private-qr-ticket', rotatesAt: '2026-11-04T09:05:00Z', validUntil: '2026-11-04T09:10:00Z', serverNow: '2026-11-04T09:00:00Z' };
const item = { id: '00000000-0000-4000-8000-000000000010', content: '<img src=x onerror=alert(1)>', sceneId: 'joy', sceneVersion: '1', sceneSeed: 'abc', emotion: 'JOY', phase: 'FLOATING' };
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
let events;
const originalFonts = Object.getOwnPropertyDescriptor(document, 'fonts');
beforeEach(() => {
  events = [];
  vi.stubGlobal('BroadcastChannel', class { close() {} postMessage() {} });
  vi.stubGlobal('EventSource', class {
    listeners = new Map(); close = vi.fn();
    constructor(path) { this.path = path; events.push(this); }
    addEventListener(type, listener) { this.listeners.set(type, listener); }
  });
});
afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals();
  if (originalFonts) Object.defineProperty(document, 'fonts', originalFonts); else Reflect.deleteProperty(document, 'fonts');
});
function harness(fetchOverride, ready = true, props = {}) {
  let wiring;
  const runtime = { start: vi.fn(() => {
    if (ready) {
      wiring.onState({ source: 'snapshot', connected: true, mode: 'MOODWALL', leaseRemainingMs: 30_000,
        monotonicLeaseUntil: performance.now() + 30_000 });
      wiring.renderBubbles({ visible: true, bubbles: [], totalCount: 0 });
    }
  }), stop: vi.fn(), resetAuthentication: vi.fn(), refresh: vi.fn(async () => ({})) };
  const factory = vi.fn(options => { wiring = options; return runtime; });
  const fetcher = fetchOverride || vi.fn(async path => response(path === '/api/display/session' ? session : path === '/api/display/diagnostics' ? { accepted: true } : ticket));
  const view = render(<DisplayApp runtimeFactory={factory} fetcher={fetcher} {...props} />);
  return { ...view, factory, runtime, fetcher, get wiring() { return wiring; } };
}
function expectQuiet() {
  expect(screen.queryByRole('alert')).toBeNull();
  expect(screen.queryByRole('button')).toBeNull();
  expect(screen.queryByLabelText('전광판 등록 코드')).toBeNull();
  expect(screen.queryByText(/연결을 다시|새로고침|참여 QR을.*준비|등록 코드를/)).toBeNull();
}
describe('public display', () => {
  it('restores the cookie, starts one runtime and renders a real QR after online authority', async () => {
    vi.useFakeTimers();
    const app = harness();
    await act(async () => {});
    expect(screen.getByAltText('기분을 남기는 참여 QR 코드')).toBeTruthy();
    expect(app.factory).toHaveBeenCalledTimes(1); expect(app.runtime.start).toHaveBeenCalledTimes(1);
    expect(app.wiring.boardId).toBe(session.boardId); expect(app.wiring.csrfToken()).toBe('display-csrf');
    expect(app.fetcher.mock.calls[0][1].credentials).toBe('same-origin');
    expect(screen.getByText('카메라로 찍어주세요')).toBeTruthy();
    expect(screen.getByText('첫 번째 구름을 띄워볼까요?')).toBeTruthy();
    expect(screen.queryByText(/이 벽의|QR을 찍으면 내 한 줄이 화면 가득 떠요/)).toBeNull();
    expect(screen.queryByText(/폰|30자|1시간에 3번/)).toBeNull(); expectQuiet();
    app.unmount(); expect(app.runtime.stop).toHaveBeenCalledTimes(1); expect(events[0].close).toHaveBeenCalledTimes(1);
  });
  it('draws the server-read Jeonju weather and shows it as the forecast icon, without a temperature', async () => {
    // The wall clock follows the ticket's serverNow (09:00Z); the server says it is snowing at -1.4°C.
    const weather = { condition: 'SNOW', temperatureC: -1.4, observedAt: '2026-11-04T08:50:00Z',
      sunrise: '2026-11-03T22:00:00Z', sunset: '2026-11-04T10:00:00Z', serverNow: '2026-11-04T09:00:00Z' };
    const app = harness(vi.fn(async path => response(path === '/api/display/session' ? session
      : path === '/api/display/weather' ? weather : path === '/api/display/diagnostics' ? { accepted: true } : ticket)));
    // The visible clock adopts the server time on its next one-second tick.
    await waitFor(() => expect(screen.getByRole('img', { name: '지금 날씨 눈' })).toBeTruthy(), { timeout: 3000 });
    const wall = app.container.querySelector('main');
    expect(wall.querySelector('.mw-forecast .mw-weather-icon').dataset.weather).toBe('SNOW');
    expect(wall.textContent).not.toMatch(/°C|눈 -1/);
    expect(wall.classList.contains('mw-sky-ink-dark')).toBe(true);
    expect(wall.classList.contains('mw-display-day')).toBe(true);
    expect(wall.querySelector('.mw-wx-layer:last-child').dataset.weather).toBe('SNOW');
    expect(app.fetcher.mock.calls.filter(([path]) => path === '/api/display/weather')).toHaveLength(1);
    app.unmount();
  });
  it('keeps the approved sky when the server has no weather route', async () => {
    const app = harness(vi.fn(async path => path === '/api/display/weather' ? response({ code: 'NOT_FOUND' }, 404)
      : response(path === '/api/display/session' ? session : path === '/api/display/diagnostics' ? { accepted: true } : ticket)));
    await waitFor(() => expect(app.fetcher.mock.calls.some(([path]) => path === '/api/display/weather')).toBe(true));
    await act(async () => {});
    const wall = app.container.querySelector('main');
    expect(wall.querySelector('.mw-wx-layer:last-child').dataset.weather).toBe('DEFAULT');
    expect(wall.classList.contains('mw-sky-ink-dark')).toBe(false);
    expect(wall.querySelector('.mw-forecast .mw-weather-icon').dataset.weather).toBe('DEFAULT'); expectQuiet();
    app.unmount();
  });
  it('does not publish a QR, count or forecast before synchronized authority', async () => {
    const app = harness(undefined, false);
    await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    expect(screen.queryByAltText('기분을 남기는 참여 QR 코드')).toBeNull();
    expect(screen.queryByRole('heading', { name: /개의 기분/ })).toBeNull(); expectQuiet();
    app.unmount();
  });
  it('commits escaped text synchronously and hides immediately on interruption', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    await app.wiring.renderer.prepare(item, { signal: new AbortController().signal });
    act(() => app.wiring.renderer.show(item));
    const stage = screen.getByRole('region', { name: '새로운 메시지' });
    expect(stage.hidden).toBe(false); expect(stage.querySelector('.mw-full-message').textContent).toBe(item.content);
    expect(stage.querySelector('img[src="x"]')).toBeNull();
    act(() => app.wiring.renderer.hide()); expect(stage.hidden).toBe(true);
    await expect(app.wiring.renderer.prepare({ ...item, sceneId: 'https://evil.invalid/scene' }, { signal: new AbortController().signal })).rejects.toThrow('UNSUPPORTED_SCENE');
    expectQuiet();
  });
  it('shows the JJ easter egg banner for a keyword message and keeps it on a re-show', async () => {
    const app = harness(undefined, true, { easterEggs: createEasterEggs({ storage: null }) });
    await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    const egg = { ...item, id: '00000000-0000-4000-8000-000000000020', content: '제이제이 최고야' };
    act(() => app.wiring.renderer.show(egg));
    const stage = screen.getByRole('region', { name: '새로운 메시지' });
    expect(stage.querySelector('.mw-egg-banner').textContent).toBe('제이제이 등장!');
    expect(stage.querySelector('.mw-full-message').textContent).toBe('제이제이 최고야');
    act(() => app.wiring.renderer.show(egg));
    expect(stage.querySelector('.mw-egg-banner').textContent).toBe('제이제이 등장!');
    act(() => app.wiring.renderer.show({ ...item, id: '00000000-0000-4000-8000-000000000021', content: '그냥 좋은 하루' }));
    expect(stage.querySelector('.mw-egg-banner')).toBeNull();
    app.unmount();
  });
  it('removes expired ambient text and never shows disconnected cached text', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    const bubble = { ...item, content: '오늘도 수고했어' };
    act(() => app.wiring.renderBubbles({ visible: true, bubbles: [bubble], totalCount: 1 }));
    expect(screen.getByLabelText(bubble.content)).toBeTruthy();
    act(() => app.wiring.renderBubbles({ visible: true, bubbles: [{ ...bubble, phase: 'AMBIENT' }], totalCount: 1 }));
    expect(screen.queryByLabelText(bubble.content)).toBeNull();
    expect(document.querySelector('.mw-wall-heading em').textContent).toBe('0');
    act(() => app.wiring.renderBubbles({ visible: false, bubbles: [], totalCount: 0 }));
    expect(screen.queryByLabelText(bubble.content)).toBeNull(); expectQuiet();
  });
  it('renders cloud artwork and cache counts without the removed helper labels', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    act(() => app.wiring.renderBubbles({ visible: true, bubbles: [{ ...item, content: '오늘도 수고했어' }], totalCount: 450 }));
    expect(screen.getByRole('heading', { name: /^1개의 구름이\s*머물다 갔어요$/ })).toBeTruthy();
    expect(screen.queryByText('이 화면에 남은 기분 기준')).toBeNull();
    expect(screen.queryByText(/450|°C|약 1분|3회 경고|5회 정지/)).toBeNull();
    expect(screen.getByLabelText('오늘도 수고했어').closest('.rw-reading-cloud').dataset.cloudShape).toBeTruthy();
    act(() => app.wiring.renderer.show(item));
    expect(screen.getByRole('region', { name: '새로운 메시지' }).querySelector('.mw-duration-track').dataset.durationSeconds).toBe('15');
    act(() => app.wiring.renderer.show({ ...item, id: '00000000-0000-4000-8000-000000000011' }, { durationMs: 9000 }));
    const track = screen.getByRole('region', { name: '새로운 메시지' }).querySelector('.mw-duration-track');
    expect(track.dataset.durationSeconds).toBe('9'); expect(track.style.getPropertyValue('--play-duration')).toBe('9000ms');
    expectQuiet();
  });
  it('reflects corrected content and emotion without changing the message identity', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    const bubble = { ...item, content:'오늘도 응원해', sceneId:'support' };
    act(() => app.wiring.renderBubbles({ visible:true, bubbles:[bubble], totalCount:1 }));
    const cloud = document.querySelector('.rw-reading-cloud');
    const before = cloud.style.getPropertyValue('--rw-cloud-tint');
    act(() => app.wiring.renderBubbles({ visible:true, bubbles:[{...bubble,sceneId:'joy'}], totalCount:1 }));
    expect(document.querySelector('.rw-reading-cloud')).toBe(cloud);
    expect(cloud.style.getPropertyValue('--rw-cloud-tint')).not.toBe(before);
    act(() => app.wiring.renderBubbles({ visible:true, bubbles:[{...bubble,content:'오늘도 고마워'}], totalCount:1 }));
    expect(screen.queryByLabelText('오늘도 응원해')).toBeNull();
    expect(screen.getByLabelText('오늘도 고마워')).toBeTruthy();
    app.unmount();
  });
  it('uses SSE hints and silently stops on authentication failure without a registration form', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    act(() => events[0].listeners.get('state.changed')({ data: '{}' })); expect(app.runtime.refresh).toHaveBeenCalledTimes(1);
    const before = app.fetcher.mock.calls.length;
    act(() => events[0].listeners.get('qr.changed')({ data: '{}' }));
    await waitFor(() => expect(app.fetcher.mock.calls.length).toBeGreaterThan(before));
    await act(async () => app.wiring.onProblem({ status: 401, code: 'AUTH_REQUIRED' }));
    expect(app.runtime.resetAuthentication).toHaveBeenCalledTimes(1); expect(app.runtime.stop).toHaveBeenCalledTimes(1);
    expect(screen.queryByAltText('기분을 남기는 참여 QR 코드')).toBeNull(); expectQuiet();
  });
  it('keeps an authorized message on snapshot trouble and does not disclose ownership errors', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    act(() => app.wiring.renderer.show(item));
    act(() => app.wiring.onState({ source: 'snapshot', connected: false }));
    act(() => app.wiring.onProblem({ status: 409, code: 'PLAYBACK_OWNED' }));
    expect(screen.getByText(item.content)).toBeTruthy();
    expect(screen.queryByAltText('기분을 남기는 참여 QR 코드')).toBeNull();
    expect(app.runtime.stop).not.toHaveBeenCalled(); expectQuiet();
  });
  it('loads incoming glyphs and rejects failed or cancelled preparation without a public notice', async () => {
    const load = vi.fn(async () => []);
    Object.defineProperty(document, 'fonts', { configurable: true, value: { load, ready: Promise.resolve() } });
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    await app.wiring.renderer.prepare(item, { signal: new AbortController().signal });
    expect(load).toHaveBeenCalledWith('400 96px "Jua"', item.content);
    expect(load).toHaveBeenCalledWith('700 96px "Noto Sans KR"', item.content);
    load.mockRejectedValueOnce(new Error('FONT_UNAVAILABLE'));
    await expect(app.wiring.renderer.prepare(item, { signal: new AbortController().signal })).rejects.toThrow('FONT_UNAVAILABLE');
    const cancelled = new AbortController(); cancelled.abort(new Error('NO_LONGER_VISIBLE'));
    await expect(app.wiring.renderer.prepare(item, { signal: cancelled.signal })).rejects.toThrow('NO_LONGER_VISIBLE'); expectQuiet();
  });
  it('waits for background images before declaring a new scene ready', async () => {
    const { prepareMoodBackground } = await import('./background/assets.js');
    let finish;
    prepareMoodBackground.mockImplementationOnce(()=>new Promise(resolve=>{finish=resolve;}));
    const app=harness(); await waitFor(()=>expect(app.runtime.start).toHaveBeenCalled());
    let ready=false;
    const prepared=app.wiring.renderer.prepare(item,{signal:new AbortController().signal}).then(()=>{ready=true;});
    await act(async()=>{}); expect(ready).toBe(false);
    await act(async()=>{finish();await prepared;}); expect(ready).toBe(true);
    prepareMoodBackground.mockRejectedValueOnce(new Error('BACKGROUND_IMAGE_FAILED'));
    await expect(app.wiring.renderer.prepare(item,{signal:new AbortController().signal})).rejects.toThrow('BACKGROUND_IMAGE_FAILED');
    expectQuiet();app.unmount();
  });
  it('keeps the runtime alive when QR conversion fails', async () => {
    const { default: QRCode } = await import('qrcode'); QRCode.create.mockImplementationOnce(() => { throw new Error('SECRET_QR_FAILURE'); });
    const app = harness(); await waitFor(() => expect(QRCode.create).toHaveBeenCalled());
    expect(app.runtime.stop).not.toHaveBeenCalled(); expect(screen.queryByText('SECRET_QR_FAILURE')).toBeNull(); expectQuiet();
  });
  it('does not restart a fifteen-second playback on same-credential session checks', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    act(() => app.wiring.renderer.show(item));
    const before = app.fetcher.mock.calls.filter(([path]) => path === '/api/display/session').length;
    await act(async () => { fireEvent.focus(window); });
    await waitFor(() => expect(app.fetcher.mock.calls.filter(([path]) => path === '/api/display/session').length).toBe(before + 1));
    expect(app.factory).toHaveBeenCalledTimes(1); expect(app.runtime.stop).not.toHaveBeenCalled(); expect(screen.getByText(item.content)).toBeTruthy();
  });
  it.each(['focus', '403'])('keeps playing when a %s session check returns the server-renewed expiry', async trigger => {
    let checks = 0;
    const app = harness(vi.fn(async path => {
      if (path !== '/api/display/session') return response(ticket);
      checks++; return response(checks === 1 ? session : { ...session, credentialExpiresAt: '2027-06-30T00:00:00Z' });
    }));
    await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    act(() => app.wiring.renderer.show(item));
    await act(async () => {
      if (trigger === 'focus') fireEvent.focus(window);
      else app.wiring.onProblem({ status: 403, code: 'CSRF_REJECTED' });
    });
    expect(checks).toBe(2);
    expect(app.factory).toHaveBeenCalledTimes(1); expect(app.runtime.stop).not.toHaveBeenCalled(); expect(screen.getByText(item.content)).toBeTruthy();
  });
  it.each([
    { boardId: '00000000-0000-4000-8000-000000000002' },
    { csrfToken: 'replacement-display-csrf' },
  ])('stops the old playback when the credential identity changes %j', async replacement => {
    let checks = 0;
    const app = harness(vi.fn(async path => path === '/api/display/session'
      ? response(++checks === 1 ? session : { ...session, ...replacement }) : response(ticket)));
    await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    act(() => app.wiring.renderer.show(item));
    const previousEvents = events[0];
    await act(async () => { fireEvent.focus(window); });
    expect(checks).toBe(2); expect(app.runtime.stop).toHaveBeenCalledTimes(1);
    expect(previousEvents.close).toHaveBeenCalledTimes(1); expect(app.factory).toHaveBeenCalledTimes(2);
    expect(app.wiring.boardId).toBe(replacement.boardId || session.boardId);
    expect(app.wiring.csrfToken()).toBe(replacement.csrfToken || session.csrfToken);
  });
  it('stops active playback when a session check invalidates the credential', async () => {
    let checks = 0;
    const app = harness(vi.fn(async path => path === '/api/display/session'
      ? (++checks === 1 ? response(session) : response({ code: 'AUTH_REQUIRED' }, 401)) : response(ticket)));
    await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    act(() => app.wiring.renderer.show(item));
    await act(async () => { fireEvent.focus(window); });
    expect(checks).toBe(2); expect(app.runtime.stop).toHaveBeenCalledTimes(1);
    expect(app.factory).toHaveBeenCalledTimes(1); expect(events[0].close).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(item.content)).toBeNull(); expectQuiet();
  });
  it('turns runtime fatal errors into a quiet backdrop', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    act(() => app.wiring.renderer.show(item)); act(() => app.wiring.onState({ source: 'runtime', connected: false, fatal: true }));
    expect(screen.queryByText(item.content)).toBeNull(); expectQuiet();
  });
  it.each([{ mode: 'PAUSED' }, { removedIds: [item.id] }])('immediately hides an active message on authoritative control %j', async control => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    app.runtime.player = { pause: vi.fn() };
    act(() => app.wiring.renderer.show(item));
    act(() => app.wiring.onState({ source: 'snapshot', connected: true, ...control }));
    expect(screen.queryByText(item.content)).toBeNull(); expect(app.runtime.player.pause).toHaveBeenCalledWith('HIDDEN'); expectQuiet();
  });
  it('silently retries a slow-starting network at serial 5 to 30 second intervals', async () => {
    vi.useFakeTimers(); let attempts = 0;
    const app = harness(vi.fn(async path => {
      if (path !== '/api/display/session') return response(ticket);
      attempts++; if (attempts === 1) throw new TypeError('OFFLINE');
      return attempts <= 6 ? response({ code: 'UNAVAILABLE' }, 503) : response(session);
    }));
    await act(async () => {}); expectQuiet(); expect(attempts).toBe(1);
    for (const [index, delay] of [5000, 10_000, 20_000, 30_000, 30_000, 30_000].entries()) {
      await act(async () => vi.advanceTimersByTimeAsync(delay - 1)); expect(attempts).toBe(index + 1);
      await act(async () => vi.advanceTimersByTimeAsync(1)); expect(attempts).toBe(index + 2);
    }
    expect(app.runtime.start).toHaveBeenCalledTimes(1);
    expect(app.fetcher.mock.calls.some(([path]) => path === '/api/display/pair')).toBe(false); app.unmount();
  });
  it('silently stops startup retries for HTTP 401, including an HTML error', async () => {
    vi.useFakeTimers(); const app = harness(vi.fn(async () => new Response('Access denied', { status: 401 })));
    await act(async () => {}); expectQuiet(); await act(async () => vi.advanceTimersByTimeAsync(120_000));
    expect(app.fetcher).toHaveBeenCalledTimes(1); expect(app.runtime.start).not.toHaveBeenCalled(); app.unmount();
  });
  it('keeps retrying a 403 (school web filter page, CSRF or origin) quietly with bounded backoff', async () => {
    vi.useFakeTimers(); let attempts = 0;
    const app = harness(vi.fn(async path => path === '/api/display/session'
      ? (++attempts <= 3 ? new Response('Access denied', { status: 403 }) : response(session)) : response(ticket)));
    await act(async () => {}); expectQuiet();
    await act(async () => vi.advanceTimersByTimeAsync(5000 + 10_000 + 20_000));
    expect(attempts).toBe(4); expect(app.runtime.start).toHaveBeenCalledTimes(1); expectQuiet(); app.unmount();
  });
  it('a 403 during playback refreshes the session instead of blanking the wall', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByAltText('기분을 남기는 참여 QR 코드')).toBeTruthy());
    const before = app.fetcher.mock.calls.filter(([path]) => path === '/api/display/session').length;
    app.fetcher.mockImplementationOnce(async () => response({ code: 'CSRF_REJECTED' }, 403));
    await act(async () => { await app.wiring.fetch('/api/display/heartbeat', { method: 'POST' }); });
    await waitFor(() => expect(app.fetcher.mock.calls.filter(([path]) => path === '/api/display/session').length).toBe(before + 1));
    expect(app.runtime.resetAuthentication).not.toHaveBeenCalled();
    expect(screen.getByAltText('기분을 남기는 참여 QR 코드')).toBeTruthy(); app.unmount();
  });
  it('shows the newest thirty clouds but counts the whole day in the heading', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    const many = Array.from({ length: 45 }, (_, index) => ({ ...item, content: `구름 ${index}`,
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` }));
    const heading = () => document.querySelector('.mw-wall-heading em').textContent;
    act(() => app.wiring.renderBubbles({ visible: true, bubbles: many, totalCount: 45 }));
    expect(document.querySelectorAll('.rw-cloud-track')).toHaveLength(30);
    expect(screen.queryByText('구름 0')).toBeNull(); expect(screen.getByText('구름 44')).toBeTruthy();
    // Before the server's day count arrives, the heading never shows fewer than are on screen.
    expect(heading()).toBe('30');
    act(() => app.wiring.onState({ source: 'playback', connected: true, mode: 'MOODWALL', todayCount: 57 }));
    expect(heading()).toBe('57'); expect(document.querySelectorAll('.rw-cloud-track')).toHaveLength(30);
    expect(screen.getByRole('heading', { name: /^57개의 구름이\s*머물다 갔어요$/ })).toBeTruthy();
    // Only playback state carries the day count; a snapshot without it leaves the heading alone.
    act(() => app.wiring.onState({ source: 'snapshot', connected: true, mode: 'MOODWALL', todayCount: 3 }));
    expect(heading()).toBe('57');
    act(() => app.wiring.onState({ source: 'playback', connected: true, mode: 'MOODWALL', todayCount: 12 }));
    expect(heading()).toBe('30'); app.unmount();
  });
  it('keeps everyday clouds on the wall and in the spotlight but out of the forecast', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    const cloud = (index, sceneId) => ({ ...item, sceneId, content: `구름 ${index}`,
      id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}` });
    const rows = () => [...document.querySelectorAll('.mw-mood-row')]
      .map(row => [row.querySelector('span').textContent, row.querySelector('small').textContent]);
    const forecast = () => document.querySelector('.mw-forecast h2').textContent;
    expect(forecast()).toBe('어떤 기분이든\n들려주세요');
    act(() => app.wiring.renderBubbles({ visible: true, bubbles: [cloud(1, 'neutral'), cloud(2, 'neutral')], totalCount: 2 }));
    expect(document.querySelectorAll('.rw-cloud-track')).toHaveLength(2);
    expect(rows().map(([label]) => label)).toEqual(['축하', '기쁨', '응원', '설렘', '피곤', '슬픔', '화남']);
    expect(rows().every(([, share]) => share === '0%')).toBe(true);
    expect(forecast()).toBe('여러 기분이 머무는 곳');
    act(() => app.wiring.renderBubbles({ visible: true, totalCount: 6, bubbles: [cloud(1, 'neutral'), cloud(2, 'neutral'),
      cloud(3, 'joy'), cloud(4, 'joy'), cloud(5, 'joy'), cloud(6, 'sadness')] }));
    expect(document.querySelectorAll('.rw-cloud-track')).toHaveLength(6);
    expect(document.querySelector('.mw-wall-heading em').textContent).toBe('6');
    expect(Object.fromEntries(rows())).toMatchObject({ 기쁨: '75%', 슬픔: '25%', 축하: '0%' });
    expect(forecast()).toBe('웃음이 모이고 있어요');
    act(() => app.wiring.renderer.show(cloud(7, 'neutral')));
    expect(screen.getByRole('region', { name: '새로운 메시지' }).querySelector('.mw-emotion-pill').textContent).toBe('일상');
    app.unmount();
  });
  it('recovers from malformed successful proxy responses without exposing them', async () => {
    vi.useFakeTimers(); let attempts = 0;
    const app = harness(vi.fn(async path => path === '/api/display/session'
      ? (++attempts === 1 ? new Response('<html>private proxy failure</html>', { status: 200 }) : response(session)) : response(ticket)));
    await act(async () => {}); expectQuiet();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(attempts).toBe(2); expect(app.runtime.start).toHaveBeenCalledTimes(1); app.unmount();
  });
  it('honors the server retry delay during startup rate limiting', async () => {
    vi.useFakeTimers(); let attempts = 0;
    const app = harness(vi.fn(async path => path === '/api/display/session'
      ? (++attempts === 1 ? new Response(JSON.stringify({ code: 'RATE_LIMITED' }), { status: 429, headers: { 'Retry-After': '60' } }) : response(session)) : response(ticket)));
    await act(async () => {}); await act(async () => vi.advanceTimersByTimeAsync(59_999));
    expect(attempts).toBe(1); expectQuiet(); await act(async () => vi.advanceTimersByTimeAsync(1)); expect(attempts).toBe(2); app.unmount();
  });
  it.each([null, {}, { ...session, boardId: 'invalid' }, { ...session, mode: 'INVALID' },
    { ...session, csrfToken: '' }, { ...session, credentialExpiresAt: 'invalid' }])('retries invalid successful session data %j', async invalid => {
    vi.useFakeTimers(); let attempts = 0;
    const app = harness(vi.fn(async path => path === '/api/display/session'
      ? response(++attempts === 1 ? invalid : session) : response(ticket)));
    await act(async () => {}); expect(app.runtime.start).not.toHaveBeenCalled(); expectQuiet();
    await act(async () => vi.advanceTimersByTimeAsync(5000));
    expect(app.runtime.start).toHaveBeenCalledTimes(1); app.unmount();
  });
  it('preserves HTML 429 retry headers across focus and visibility hints', async () => {
    vi.useFakeTimers(); let attempts = 0;
    const app = harness(vi.fn(async path => path === '/api/display/session'
      ? (++attempts === 1 ? new Response('private proxy failure', { status: 429, headers: { 'Retry-After': '60' } }) : response(session)) : response(ticket)));
    await act(async () => {});
    for (let index = 0; index < 3; index++) {
      fireEvent.focus(window); fireEvent(document, new Event('visibilitychange'));
      await act(async () => vi.advanceTimersByTimeAsync(10_000));
    }
    expect(attempts).toBe(1); await act(async () => vi.advanceTimersByTimeAsync(29_999)); expect(attempts).toBe(1);
    await act(async () => vi.advanceTimersByTimeAsync(1)); expect(attempts).toBe(2); expectQuiet(); app.unmount();
  });
  it('coalesces QR hints during an in-flight request and its Retry-After delay', async () => {
    vi.useFakeTimers(); let qrRequests = 0, finish;
    const app = harness(vi.fn(async path => {
      if (path === '/api/display/session') return response(session);
      if (path !== '/api/display/qr') return response({ accepted: true });
      qrRequests++; return qrRequests === 1 ? new Promise(resolve => { finish = resolve; }) : response(ticket);
    }));
    await act(async () => {}); expect(qrRequests).toBe(1);
    act(() => events[0].listeners.get('qr.changed')({}));
    await act(async () => finish(new Response('rate limited', { status: 429, headers: { 'Retry-After': '60' } })));
    expect(qrRequests).toBe(1);
    await act(async () => vi.advanceTimersByTimeAsync(30_000));
    act(() => events[0].listeners.get('qr.changed')({}));
    await act(async () => vi.advanceTimersByTimeAsync(29_999)); expect(qrRequests).toBe(1);
    await act(async () => vi.advanceTimersByTimeAsync(1)); expect(qrRequests).toBe(2); expectQuiet(); app.unmount();
  });
  it('ignores delayed older control responses and does not reopen a newer pause', async () => {
    const app = harness(); await waitFor(() => expect(app.runtime.start).toHaveBeenCalled());
    app.runtime.player = { pause: vi.fn() };
    const control = { connected: true, deviceGeneration: '1', serverNow: ticket.serverNow };
    act(() => app.wiring.onState({ ...control, source: 'playback', revision: '11', mode: 'MOODWALL' }));
    act(() => app.wiring.renderer.show(item));
    act(() => app.wiring.onState({ ...control, source: 'snapshot', revision: '10', mode: 'PAUSED', removedIds: [item.id] }));
    expect(screen.getByText(item.content)).toBeTruthy(); expect(app.runtime.player.pause).not.toHaveBeenCalled();
    act(() => app.wiring.onState({ ...control, source: 'snapshot', revision: '12', mode: 'PAUSED' }));
    expect(screen.queryByText(item.content)).toBeNull(); expect(app.runtime.player.pause).toHaveBeenCalledWith('HIDDEN');
    act(() => app.wiring.onState({ ...control, source: 'playback', revision: '11', mode: 'MOODWALL' }));
    expect(() => app.wiring.renderer.show(item)).toThrow('PAGE_HIDDEN'); expectQuiet();
  });
  it('cancels retries and unfinished lookups when unmounted', async () => {
    vi.useFakeTimers(); const failed = harness(vi.fn(async () => { throw new TypeError('OFFLINE'); }));
    await act(async () => {}); failed.unmount(); await act(async () => vi.advanceTimersByTimeAsync(60_000)); expect(failed.fetcher).toHaveBeenCalledTimes(1);
    let finish, requestSignal;
    const pending = harness(vi.fn((_path, options) => { requestSignal = options.signal; return new Promise(resolve => { finish = resolve; }); }));
    pending.unmount(); expect(requestSignal.aborted).toBe(true);
    await act(async () => finish(response(session))); expect(pending.runtime.start).not.toHaveBeenCalled();
  });
  it('ignores an old successful lookup after the request lifecycle changes', async () => {
    let finish, oldSignal;
    const app = harness(vi.fn((_path, options) => { oldSignal = options.signal; return new Promise(resolve => { finish = resolve; }); }));
    app.rerender(<DisplayApp runtimeFactory={app.factory} fetcher={vi.fn(async () => response({ code: 'AUTH_REQUIRED' }, 401))} />);
    expect(oldSignal.aborted).toBe(true); await act(async () => {}); await act(async () => finish(response(session)));
    expect(app.runtime.start).not.toHaveBeenCalled(); expectQuiet();
  });
});
