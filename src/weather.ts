import { weatherLabel } from "./dashboard.js";

export type WeatherReading = {
  query: string;
  unit: "f" | "c";
  temp: number;
  high?: number;
  low?: number;
  code: number;
  condition: string;
  place: string;
  fetchedAt: number;
};

const CACHE_KEY = "weatherCache";
const CACHE_TTL_MS = 15 * 60 * 1000;

export async function getCachedWeather(query: string, unit: "f" | "c"): Promise<WeatherReading | null> {
  if (!globalThis.chrome?.storage?.local) return null;
  const cached = (await chrome.storage.local.get(CACHE_KEY))[CACHE_KEY] as WeatherReading | undefined;
  if (!cached) return null;
  if (cached.query !== query.trim().toLowerCase() || cached.unit !== unit) return null;
  if (Date.now() - cached.fetchedAt > CACHE_TTL_MS) return null;
  return cached;
}

export async function fetchWeather(rawQuery: string, unit: "f" | "c", force = false): Promise<WeatherReading> {
  const trimmed = rawQuery.trim();
  if (!trimmed) throw new Error("Enter a ZIP code or city.");

  const cacheKey = trimmed.toLowerCase();
  if (!force) {
    const cached = await getCachedWeather(cacheKey, unit);
    if (cached) return cached;
  }

  const isUsZip = /^\d{5}(?:-\d{4})?$/.test(trimmed);
  const searchTerm = isUsZip ? trimmed.slice(0, 5) : trimmed;

  const geoParams = new URLSearchParams({ name: searchTerm, count: "5", language: "en", format: "json" });
  if (isUsZip) geoParams.set("countryCode", "US");

  const geoRes = await fetch(`https://geocoding-api.open-meteo.com/v1/search?${geoParams}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!geoRes.ok) throw new Error("Weather lookup unavailable right now.");
  const geo = await geoRes.json();
  const candidates: any[] = Array.isArray(geo?.results) ? geo.results : [];
  const place =
    (isUsZip
      ? candidates.find((c) => Array.isArray(c.postcodes) && c.postcodes.includes(searchTerm)) ||
        candidates.find((c) => c.country_code === "US")
      : null) || candidates[0];

  if (!place || typeof place.latitude !== "number" || typeof place.longitude !== "number") {
    throw new Error(isUsZip ? `No location found for ZIP ${searchTerm}.` : `No location found for "${trimmed}".`);
  }

  const forecastParams = new URLSearchParams({
    latitude: String(place.latitude),
    longitude: String(place.longitude),
    current: "temperature_2m,weather_code",
    daily: "temperature_2m_max,temperature_2m_min",
    temperature_unit: unit === "c" ? "celsius" : "fahrenheit",
    timezone: "auto",
    forecast_days: "1",
  });

  const wxRes = await fetch(`https://api.open-meteo.com/v1/forecast?${forecastParams}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!wxRes.ok) throw new Error("Could not fetch forecast.");
  const wx = await wxRes.json();
  const temp = Math.round(Number(wx?.current?.temperature_2m));
  const code = Number(wx?.current?.weather_code ?? 0);
  if (!Number.isFinite(temp)) throw new Error("Forecast data was incomplete.");

  const highRaw = wx?.daily?.temperature_2m_max?.[0];
  const lowRaw = wx?.daily?.temperature_2m_min?.[0];
  const region = place.admin1 && place.admin1 !== place.name ? `, ${place.admin1}` : "";
  const reading: WeatherReading = {
    query: cacheKey,
    unit,
    temp,
    high: Number.isFinite(highRaw) ? Math.round(highRaw) : undefined,
    low: Number.isFinite(lowRaw) ? Math.round(lowRaw) : undefined,
    code,
    condition: weatherLabel(code),
    place: `${place.name}${region}`,
    fetchedAt: Date.now(),
  };

  if (globalThis.chrome?.storage?.local) {
    await chrome.storage.local.set({ [CACHE_KEY]: reading }).catch(() => {});
  }
  return reading;
}
