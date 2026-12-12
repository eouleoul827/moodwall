"""The display weather reader: parsing, back-off, staleness and the computed sun."""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest

from app import weather as module
from app.config import Settings
from app.weather import (
    CONDITIONS,
    KST,
    REFRESH_SECONDS,
    WeatherService,
    WeatherUnavailable,
    parse_open_meteo,
    sun_times,
)

JEONJU = SimpleNamespace(weather_provider="open-meteo", weather_latitude=35.8131, weather_longitude=127.0896)


def body(code=3, temperature=6.4, observed=None):
    observed = int((observed or datetime.now(UTC)).timestamp())
    return {"current": {"time": observed, "interval": 900, "temperature_2m": temperature, "weather_code": code}}


def client(handler):
    return httpx.AsyncClient(transport=httpx.MockTransport(handler))


def test_settings_default_to_jeonju_university_without_any_environment():
    settings = Settings(
        _env_file=None,
        database_url="postgresql://unused/test",
        secret_key="synthetic-test-session-key-01234567890123456789",
        qr_key="synthetic-test-qr-key-01234567890123456789012345",
    )
    assert (settings.weather_provider, settings.weather_latitude, settings.weather_longitude) == (
        "open-meteo",
        35.8131,
        127.0896,
    )


@pytest.mark.parametrize(
    ("code", "condition"),
    [(0, "CLEAR"), (1, "CLEAR"), (2, "PARTLY_CLOUDY"), (3, "CLOUDY"), (45, "CLOUDY"), (53, "RAIN"), (66, "RAIN")]
    + [(81, "RAIN"), (73, "SNOW"), (86, "SNOW"), (95, "STORM"), (99, "STORM")],
)
def test_wmo_codes_map_to_the_design_skies(code, condition):
    now = datetime.now(UTC)
    assert parse_open_meteo(body(code, observed=now), now).condition == condition


def test_every_mapped_condition_is_one_the_wall_can_draw():
    assert set(CONDITIONS.values()) == {"CLEAR", "PARTLY_CLOUDY", "CLOUDY", "RAIN", "SNOW", "STORM"}


@pytest.mark.parametrize(
    "value",
    [
        None,
        [],
        {"current": None},
        {"current": {"time": 1, "weather_code": 3, "temperature_2m": 1}},
        body(code=4),
        body(code="3"),
        body(code=True),
        body(code=None),
        {"current": {"time": "2026-12-09T16:45", "weather_code": 3, "temperature_2m": 6.4}},
    ],
)
def test_unusable_responses_are_refused(value):
    with pytest.raises(WeatherUnavailable):
        parse_open_meteo(value, datetime.now(UTC))


def test_observation_time_must_be_plausible():
    now = datetime.now(UTC)
    with pytest.raises(WeatherUnavailable):
        parse_open_meteo(body(observed=now + timedelta(hours=2)), now)
    with pytest.raises(WeatherUnavailable):
        parse_open_meteo(body(observed=now - timedelta(hours=3)), now)


@pytest.mark.parametrize("temperature", [None, "6", float("nan"), 99, True])
def test_a_bad_temperature_keeps_the_sky_but_not_the_number(temperature):
    now = datetime.now(UTC)
    reading = parse_open_meteo(body(temperature=temperature, observed=now), now)
    assert reading.condition == "CLOUDY" and reading.temperature_c is None


def test_sun_times_match_the_published_jeonju_times_within_two_minutes():
    # Open-Meteo for 35.81 N 127.09 E: 2026-12-09 sunrise 07:29, sunset 17:17 (KST).
    sunrise, sunset = sun_times(date(2026, 12, 9), 35.8131, 127.0896)
    assert abs(sunrise - datetime(2026, 12, 9, 7, 29, tzinfo=KST)) <= timedelta(minutes=2)
    assert abs(sunset - datetime(2026, 12, 9, 17, 17, tzinfo=KST)) <= timedelta(minutes=2)
    summer_rise, summer_set = sun_times(date(2026, 6, 21), 35.8131, 127.0896)
    assert summer_rise.astimezone(KST).hour == 5 and summer_set.astimezone(KST).hour == 19
    assert sun_times(date(2026, 12, 21), 78.2, 15.6) is None


async def test_one_request_with_only_coordinates_and_no_identifying_data():
    seen = []

    def handler(request):
        seen.append(request)
        return httpx.Response(200, json=body())

    service = WeatherService(JEONJU)
    async with client(handler) as http:
        assert await service.refresh(http) == REFRESH_SECONDS
    assert len(seen) == 1
    assert seen[0].url.host == "api.open-meteo.com"
    assert dict(seen[0].url.params) == {
        "latitude": "35.8131",
        "longitude": "127.0896",
        "current": "temperature_2m,weather_code",
        "timeformat": "unixtime",
    }
    assert service.reading.condition == "CLOUDY" and service.reading.temperature_c == 6.4


async def test_failures_back_off_to_fifteen_minutes_and_keep_the_last_reading(caplog):
    replies = [httpx.Response(200, json=body(code=61))] + [httpx.Response(503)] * 6 + [httpx.Response(200, json=body())]
    service = WeatherService(JEONJU)
    caplog.set_level(logging.INFO, logger="moodwall")
    async with client(lambda request: replies.pop(0)) as http:
        waits = [await service.refresh(http) for _ in range(8)]
        assert service.reading.condition == "CLOUDY"
    assert waits == [REFRESH_SECONDS, 60, 120, 240, 480, 900, 900, REFRESH_SECONDS]
    # One line per change of state, not one per attempt.
    assert [record.getMessage() for record in caplog.records] == [
        "weather_available",
        "weather_unavailable reason=HTTP_503",
        "weather_available",
    ]


async def test_network_errors_and_slow_dns_are_bounded_and_survived(monkeypatch):
    monkeypatch.setattr(module, "CALL_TIMEOUT_SECONDS", 0.05)

    async def slow(request):
        await asyncio.sleep(1)
        return httpx.Response(200, json=body())

    def refused(request):
        raise httpx.ConnectError("name resolution failed", request=request)

    service = WeatherService(JEONJU)
    async with client(slow) as http:
        started = asyncio.get_running_loop().time()
        assert await service.refresh(http) == 60
        assert asyncio.get_running_loop().time() - started < 0.5
    async with client(refused) as http:
        assert await service.refresh(http) == 120
    async with client(lambda request: httpx.Response(200, text="<html>filter</html>")) as http:
        assert await service.refresh(http) == 240
    async with client(lambda request: httpx.Response(200, content=b" " * (64 * 1024 + 1))) as http:
        assert await service.refresh(http) == 480
    assert service.reading is None and service.available is False


def test_snapshot_hides_a_stale_or_disabled_reading_but_keeps_the_sun():
    service = WeatherService(JEONJU)
    now = datetime(2026, 12, 9, 7, 50, tzinfo=UTC)
    service.reading = module.WeatherReading("RAIN", 6.4, now - timedelta(minutes=10))
    value = service.snapshot(now)
    assert value["condition"] == "RAIN" and value["temperatureC"] == 6.4
    assert value["sunrise"].astimezone(KST).date() == date(2026, 12, 9)
    assert value["sunrise"] < now < value["sunset"] and value["serverNow"] == now
    service.reading = module.WeatherReading("RAIN", 6.4, now - timedelta(hours=2, seconds=1))
    assert service.snapshot(now)["condition"] is None
    assert service.snapshot(now)["sunset"] == value["sunset"]
    off = WeatherService(SimpleNamespace(**{**vars(JEONJU), "weather_provider": "off"}))
    off.reading = module.WeatherReading("RAIN", 6.4, now)
    assert not off.enabled
    assert off.snapshot(now)["condition"] is None and off.snapshot(now)["sunrise"] is not None


def test_snapshot_uses_the_korean_calendar_day():
    service = WeatherService(JEONJU)
    # 23:30 UTC on the 8th is already 08:30 on the 9th in Korea.
    value = service.snapshot(datetime(2026, 12, 8, 23, 30, tzinfo=UTC))
    assert value["sunrise"].astimezone(KST).date() == date(2026, 12, 9)
