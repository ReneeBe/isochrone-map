import { useEffect, useState } from 'react';
import { Map } from './components/Map';
import { SearchBar } from './components/SearchBar';
import { StatPanel } from './components/StatPanel';
import {
  fetchWalkingIsochrones,
  geocode,
  reverseGeocode,
  type IsochroneFeatureCollection,
  type LngLat,
} from './lib/mapbox';
import { styleIsochrones, gradientCss } from './lib/colors';
import { countPoisInIsochrone, type PoiCounts } from './lib/overpass';

const CONTOURS: number[] = [5, 10, 20, 30, 45, 60];

const POI_TARGET_MIN = 30;

type Theme = 'light' | 'dark';

export default function App() {
  const [pin, setPin] = useState<LngLat | null>(null);
  const [placeName, setPlaceName] = useState<string | null>(null);
  const [isochrones, setIsochrones] = useState<IsochroneFeatureCollection | null>(null);
  const [pois, setPois] = useState<PoiCounts | null>(null);
  const [loadingIso, setLoadingIso] = useState(false);
  const [loadingPois, setLoadingPois] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isLocating, setIsLocating] = useState(false);
  const [theme, setTheme] = useState<Theme>(() => {
    const saved = localStorage.getItem('isochrone-theme') as Theme | null;
    if (saved === 'light' || saved === 'dark') return saved;
    return 'light';
  });

  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('isochrone-theme', theme);
  }, [theme]);

  useEffect(() => {
    if (!pin) {
      setIsochrones(null);
      setPois(null);
      return;
    }
    let cancelled = false;
    (async () => {
      setError(null);
      setLoadingIso(true);
      setIsochrones(null);
      setPois(null);
      try {
        const fc = await fetchWalkingIsochrones(pin, CONTOURS);
        if (cancelled) return;
        const styled = styleIsochrones(fc, CONTOURS);
        // Use the raw FC for POI counting — its polygons are guaranteed simple.
        const rawForPois = fc;
        setIsochrones(styled);
        setLoadingIso(false);

        setLoadingPois(true);
        try {
          const counts = await countPoisInIsochrone(rawForPois, POI_TARGET_MIN);
          if (cancelled) return;
          setPois(counts);
        } catch (poiErr) {
          if (cancelled) return;
          console.warn('POI count failed:', poiErr);
          setPois(null);
        }
      } catch (e) {
        if (cancelled) return;
        setError(e instanceof Error ? e.message : 'Something went wrong');
      } finally {
        if (!cancelled) {
          setLoadingIso(false);
          setLoadingPois(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pin]);

  const handleSearch = async (query: string) => {
    setError(null);
    try {
      const result = await geocode(query);
      if (!result) {
        setError('No results for that query');
        return;
      }
      setPlaceName(result.placeName);
      setPin(result.center);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Geocoding failed');
    }
  };

  const handleUseMyLocation = () => {
    setError(null);
    if (!('geolocation' in navigator)) {
      setError('Geolocation is not supported by this browser');
      return;
    }
    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        setIsLocating(false);
        const point: LngLat = {
          lng: pos.coords.longitude,
          lat: pos.coords.latitude,
        };
        setPin(point);
        setPlaceName(null);
        try {
          const name = await reverseGeocode(point);
          setPlaceName(name);
        } catch {
          // ignore
        }
      },
      (err) => {
        setIsLocating(false);
        setError(
          err.code === err.PERMISSION_DENIED
            ? 'Location permission denied'
            : 'Could not get your location',
        );
      },
      { enableHighAccuracy: true, timeout: 8000 },
    );
  };

  const handleMapClick = async (point: LngLat) => {
    setPin(point);
    setPlaceName(null);
    try {
      const name = await reverseGeocode(point);
      setPlaceName(name);
    } catch {
      // ignore
    }
  };

  const poiMinutes = POI_TARGET_MIN;

  return (
    <div className="relative w-full h-screen overflow-hidden">
      <Map
        pin={pin}
        isochrones={isochrones}
        onMapClick={handleMapClick}
        theme={theme}
        placeName={placeName}
      />

      <div className="pointer-events-none absolute inset-0 flex flex-col p-4 md:p-6 gap-3">
        <div className="flex justify-between items-start gap-3">
          <div className="pointer-events-auto flex flex-col gap-3 max-w-md">
            <div className="flex flex-col gap-1">
              <h1 className="text-lg md:text-xl font-bold tracking-tight drop-shadow-lg text-zinc-900 dark:text-white">
                Walking reach
              </h1>
              <p className="text-xs drop-shadow text-zinc-700 dark:text-zinc-400">
                Drop a pin or search an address. See how far you can walk in 5, 10, 20, 30, 45, or 60 minutes.
              </p>
            </div>

            <SearchBar
              onSearch={handleSearch}
              onUseMyLocation={handleUseMyLocation}
              isLoading={loadingIso}
              isLocating={isLocating}
              placeName={placeName}
            />

            {error && (
              <p className="text-xs px-3 py-2 rounded-xl backdrop-blur border bg-red-100/80 border-red-300/70 text-red-800 dark:bg-red-950/70 dark:border-red-900/60 dark:text-red-300">
                {error}
              </p>
            )}

            {pin && (
              <StatPanel pois={pois} isLoading={loadingPois} largestMinutes={poiMinutes} />
            )}
          </div>

          <div className="pointer-events-auto">
            <ThemeToggle
              theme={theme}
              onToggle={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            />
          </div>
        </div>

        <div className="flex-1" />

        <div className="pointer-events-auto self-end">
          <Legend contours={CONTOURS} loading={loadingIso && !!pin} />
        </div>
      </div>
    </div>
  );
}

function ThemeToggle({ theme, onToggle }: { theme: Theme; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
      className="w-10 h-10 flex items-center justify-center rounded-xl backdrop-blur border transition-colors bg-white/80 border-zinc-300/60 hover:bg-white dark:bg-zinc-900/80 dark:border-zinc-700/60 dark:hover:bg-zinc-900"
    >
      {theme === 'dark' ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-200">
          <circle cx="12" cy="12" r="4" />
          <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-zinc-700">
          <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
        </svg>
      )}
    </button>
  );
}

function Legend({ contours, loading }: { contours: number[]; loading: boolean }) {
  if (contours.length === 0) return null;
  const min = Math.min(...contours);
  const max = Math.max(...contours);
  const span = max - min || 1;

  const labelStops = contours;

  return (
    <div className="backdrop-blur border rounded-xl p-3 flex flex-col gap-2 w-60 bg-white/80 border-zinc-300/60 dark:bg-zinc-900/80 dark:border-zinc-700/60">
      <p className="text-[10px] uppercase tracking-wider text-zinc-500 dark:text-zinc-500">
        Walk time (min)
      </p>
      <div className="relative">
        {loading ? (
          <div className="skeleton h-2.5 rounded-full" />
        ) : (
          <div
            className="h-2.5 rounded-full"
            style={{ background: gradientCss() }}
          />
        )}
        <div className="relative mt-1.5 h-4">
          {labelStops.map((m) => {
            const pct = ((m - min) / span) * 100;
            return (
              <span
                key={m}
                className="absolute -translate-x-1/2 text-[10px] tabular-nums text-zinc-600 dark:text-zinc-400"
                style={{ left: `${pct}%` }}
              >
                {m}
              </span>
            );
          })}
        </div>
      </div>
    </div>
  );
}
