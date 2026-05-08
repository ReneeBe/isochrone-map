export const MAPBOX_TOKEN = import.meta.env.VITE_MAPBOX_TOKEN as string;

if (!MAPBOX_TOKEN) {
  console.warn('VITE_MAPBOX_TOKEN is missing. Set it in .env.local');
}

export type LngLat = { lng: number; lat: number };

export type GeocodeResult = {
  placeName: string;
  center: LngLat;
};

export async function geocode(query: string): Promise<GeocodeResult | null> {
  const url = new URL(
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${encodeURIComponent(query)}.json`,
  );
  url.searchParams.set('access_token', MAPBOX_TOKEN);
  url.searchParams.set('limit', '1');
  url.searchParams.set('types', 'address,place,locality,neighborhood,poi');

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Geocode failed: ${res.status}`);
  const data = (await res.json()) as {
    features: Array<{ place_name: string; center: [number, number] }>;
  };
  const f = data.features[0];
  if (!f) return null;
  return {
    placeName: f.place_name,
    center: { lng: f.center[0], lat: f.center[1] },
  };
}

export async function reverseGeocode(point: LngLat): Promise<string> {
  const url = new URL(
    `https://api.mapbox.com/geocoding/v5/mapbox.places/${point.lng},${point.lat}.json`,
  );
  url.searchParams.set('access_token', MAPBOX_TOKEN);
  url.searchParams.set('limit', '1');

  const res = await fetch(url.toString());
  if (!res.ok) return `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`;
  const data = (await res.json()) as {
    features: Array<{ place_name: string }>;
  };
  return data.features[0]?.place_name ?? `${point.lat.toFixed(4)}, ${point.lng.toFixed(4)}`;
}

export type IsochroneFeatureCollection = {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    properties: { contour: number; color: string; opacity: number; fill: string; 'fill-opacity': number };
    geometry: { type: 'Polygon'; coordinates: number[][][] };
  }>;
};

// Mapbox default walking speed is 5 km/h = 83.33 m/min.
const WALKING_M_PER_MIN = 5000 / 60;

async function fetchIsochroneByMinutes(
  point: LngLat,
  minutes: number[],
): Promise<IsochroneFeatureCollection> {
  const url = new URL(
    `https://api.mapbox.com/isochrone/v1/mapbox/walking/${point.lng},${point.lat}`,
  );
  url.searchParams.set('contours_minutes', minutes.join(','));
  url.searchParams.set('polygons', 'true');
  url.searchParams.set('denoise', '0.5');
  url.searchParams.set('access_token', MAPBOX_TOKEN);

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Isochrone failed: ${res.status}`);
  return (await res.json()) as IsochroneFeatureCollection;
}

async function fetchIsochroneByMeters(
  point: LngLat,
  meters: number[],
  minuteEquivalents: number[],
): Promise<IsochroneFeatureCollection> {
  const url = new URL(
    `https://api.mapbox.com/isochrone/v1/mapbox/walking/${point.lng},${point.lat}`,
  );
  url.searchParams.set('contours_meters', meters.join(','));
  url.searchParams.set('polygons', 'true');
  url.searchParams.set('denoise', '0.5');
  url.searchParams.set('access_token', MAPBOX_TOKEN);

  const res = await fetch(url.toString());
  if (!res.ok) throw new Error(`Isochrone failed: ${res.status}`);
  const fc = (await res.json()) as IsochroneFeatureCollection;
  // Rewrite the contour value from meters to minute-equivalent so downstream code is uniform.
  fc.features = fc.features.map((f, i) => ({
    ...f,
    properties: { ...f.properties, contour: minuteEquivalents[i] ?? f.properties.contour },
  }));
  return fc;
}

export async function fetchWalkingIsochrones(
  point: LngLat,
  contoursMinutes: number[],
): Promise<IsochroneFeatureCollection> {
  // Mapbox walking caps minutes at 60. Anything above we request in meters.
  const withinMinutes = contoursMinutes.filter((m) => m <= 60);
  const aboveMinutes = contoursMinutes.filter((m) => m > 60);

  const requests: Promise<IsochroneFeatureCollection>[] = [];

  // contours_minutes: max 4 per request
  for (let i = 0; i < withinMinutes.length; i += 4) {
    const batch = withinMinutes.slice(i, i + 4);
    requests.push(fetchIsochroneByMinutes(point, batch));
  }

  // contours_meters for >60 min, max 4 per request
  for (let i = 0; i < aboveMinutes.length; i += 4) {
    const batchMin = aboveMinutes.slice(i, i + 4);
    const batchMeters = batchMin.map((m) => Math.round(m * WALKING_M_PER_MIN));
    requests.push(fetchIsochroneByMeters(point, batchMeters, batchMin));
  }

  const results = await Promise.all(requests);
  return {
    type: 'FeatureCollection',
    features: results.flatMap((r) => r.features),
  };
}
