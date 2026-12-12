"""Jeonju University weather for the display wall, read by the server alone.

The wall's browser never contacts a weather service: the api process asks Open-Meteo for the
current temperature and WMO weather code at the configured coordinates, keeps the reading in
memory and serves it with today's sunrise and sunset, which it computes itself. Every failure
(slow DNS on the library PC included) keeps the last reading and waits longer before asking
again, and a reading older than two hours is no longer shown, so the wall falls back to its
default sky. This task is deliberately outside the intake and /ready maintenance budgets.

Open-Meteo data is CC BY 4.0 (https://open-meteo.com/en/license).
"""

from __future__ import annotations

import asyncio
import logging
import math
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta, timezone

import httpx

logger = logging.getLogger("moodwall")

KST = timezone(timedelta(hours=9))
OPEN_METEO_URL = "https://api.open-meteo.com/v1/forecast"
REFRESH_SECONDS = 15 * 60
RETRY_SECONDS = 60
# The whole call, DNS lookup included, ends within this many seconds.
CALL_TIMEOUT_SECONDS = 5
SHOW_FOR = timedelta(hours=2)
MAX_RESPONSE_BYTES = 64 * 1024

# WMO weather interpretation codes (Open-Meteo "weather_code") mapped to the design's skies.
CONDITIONS = {
    0: "CLEAR",
    1: "CLEAR",
    2: "PARTLY_CLOUDY",
    3: "CLOUDY",
    45: "CLOUDY",
    48: "CLOUDY",
    **dict.fromkeys((51, 53, 55, 56, 57, 61, 63, 65, 66, 67, 80, 81, 82), "RAIN"),
    **dict.fromkeys((71, 73, 75, 77, 85, 86), "SNOW"),
    **dict.fromkeys((95, 96, 99), "STORM"),
}


class WeatherUnavailable(Exception):
    """The provider answered, but not with a usable current reading."""


@dataclass(frozen=True)
class WeatherReading:
    condition: str
    temperature_c: float | None
    observed_at: datetime


def sun_times(day: date, latitude: float, longitude: float) -> tuple[datetime, datetime] | None:
    """Sunrise and sunset (UTC) on a Korean calendar day; NOAA's general solar equations.

    Accurate to about a minute at Jeonju, which is all a slow sky fade needs. None when the
    sun neither rises nor sets that day.
    """
    days = 366 if day.year % 4 == 0 and (day.year % 100 != 0 or day.year % 400 == 0) else 365
    gamma = 2 * math.pi / days * (day.timetuple().tm_yday - 1)
    equation = 229.18 * (
        0.000075
        + 0.001868 * math.cos(gamma)
        - 0.032077 * math.sin(gamma)
        - 0.014615 * math.cos(2 * gamma)
        - 0.040849 * math.sin(2 * gamma)
    )
    declination = (
        0.006918
        - 0.399912 * math.cos(gamma)
        + 0.070257 * math.sin(gamma)
        - 0.006758 * math.cos(2 * gamma)
        + 0.000907 * math.sin(2 * gamma)
        - 0.002697 * math.cos(3 * gamma)
        + 0.00148 * math.sin(3 * gamma)
    )
    phi = math.radians(latitude)
    cos_hour = math.cos(math.radians(90.833)) / (math.cos(phi) * math.cos(declination)) - math.tan(phi) * math.tan(
        declination
    )
    if not -1 <= cos_hour <= 1:
        return None
    hour_angle = math.degrees(math.acos(cos_hour))
    # Minutes after 00:00 UTC of the same date; Korea's morning is the previous UTC evening.
    midnight = datetime(day.year, day.month, day.day, tzinfo=UTC)
    sunrise = midnight + timedelta(minutes=720 - 4 * (longitude + hour_angle) - equation)
    sunset = midnight + timedelta(minutes=720 - 4 * (longitude - hour_angle) - equation)
    return sunrise.replace(microsecond=0), sunset.replace(microsecond=0)


def parse_open_meteo(value: object, now: datetime) -> WeatherReading:
    """Accept only a current reading with a known code and a plausible observation time."""
    if not isinstance(value, dict) or not isinstance(value.get("current"), dict):
        raise WeatherUnavailable("NO_CURRENT")
    current = value["current"]
    code, temperature, observed = current.get("weather_code"), current.get("temperature_2m"), current.get("time")
    if type(code) is not int or code not in CONDITIONS:
        raise WeatherUnavailable("UNKNOWN_CODE")
    if type(observed) is not int:
        raise WeatherUnavailable("NO_TIME")
    observed_at = datetime.fromtimestamp(observed, UTC)
    if not now - SHOW_FOR <= observed_at <= now + timedelta(hours=1):
        raise WeatherUnavailable("IMPLAUSIBLE_TIME")
    if type(temperature) not in (int, float) or not math.isfinite(temperature) or not -60 < temperature < 60:
        temperature = None
    return WeatherReading(CONDITIONS[code], None if temperature is None else round(float(temperature), 1), observed_at)


class WeatherService:
    def __init__(self, settings):
        self.settings = settings
        self.reading: WeatherReading | None = None
        self.failures = 0
        # None until the first outcome; the log records only changes between available and not.
        self.available: bool | None = None

    @property
    def enabled(self) -> bool:
        return self.settings.weather_provider == "open-meteo"

    async def fetch(self, client: httpx.AsyncClient) -> WeatherReading:
        response = await client.get(
            OPEN_METEO_URL,
            params={
                "latitude": f"{self.settings.weather_latitude:.4f}",
                "longitude": f"{self.settings.weather_longitude:.4f}",
                "current": "temperature_2m,weather_code",
                "timeformat": "unixtime",
            },
        )
        if response.status_code != 200 or len(response.content) > MAX_RESPONSE_BYTES:
            raise WeatherUnavailable(f"HTTP_{response.status_code}")
        try:
            value = response.json()
        except ValueError:
            raise WeatherUnavailable("INVALID_JSON") from None
        return parse_open_meteo(value, datetime.now(UTC))

    async def refresh(self, client: httpx.AsyncClient) -> float:
        """One attempt. Returns the seconds to wait before the next one."""
        try:
            async with asyncio.timeout(CALL_TIMEOUT_SECONDS):
                reading = await self.fetch(client)
        except Exception as error:
            self.failures += 1
            if self.available is not False:
                reason = error.args[0] if isinstance(error, WeatherUnavailable) else type(error).__name__
                logger.warning("weather_unavailable reason=%s", reason)
            self.available = False
            return min(RETRY_SECONDS * 2 ** (self.failures - 1), REFRESH_SECONDS)
        self.reading, self.failures = reading, 0
        if self.available is not True:
            logger.info("weather_available")
        self.available = True
        return REFRESH_SECONDS

    async def run(self) -> None:
        timeout = httpx.Timeout(CALL_TIMEOUT_SECONDS, connect=2)
        async with httpx.AsyncClient(timeout=timeout, follow_redirects=False) as client:
            while True:
                await asyncio.sleep(await self.refresh(client))

    def snapshot(self, now: datetime) -> dict:
        sun = sun_times(now.astimezone(KST).date(), self.settings.weather_latitude, self.settings.weather_longitude)
        reading = self.reading if self.enabled else None
        if reading is not None and now - reading.observed_at > SHOW_FOR:
            reading = None
        return {
            "condition": reading.condition if reading else None,
            "temperatureC": reading.temperature_c if reading else None,
            "observedAt": reading.observed_at if reading else None,
            "sunrise": sun[0] if sun else None,
            "sunset": sun[1] if sun else None,
            "serverNow": now,
        }
