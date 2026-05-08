import type { IsochroneFeatureCollection } from './mapbox';

export type PoiCounts = {
  restaurants: number;
  cafes: number;
  parks: number;
  transit: number;
};

function polygonToOverpassPoly(coords: number[][]): string {
  return coords.map(([lng, lat]) => `${lat} ${lng}`).join(' ');
}

export async function countPoisInIsochrone(
  isochrones: IsochroneFeatureCollection,
  targetMinutes: number,
): Promise<PoiCounts> {
  // Pick the polygon whose contour is closest to the target (e.g., 30 min).
  // Querying the full 90-min polygon would cover too much area and time out.
  const target = isochrones.features
    .slice()
    .sort(
      (a, b) =>
        Math.abs(a.properties.contour - targetMinutes) -
        Math.abs(b.properties.contour - targetMinutes),
    )[0];
  if (!target) return { restaurants: 0, cafes: 0, parks: 0, transit: 0 };

  const ring = target.geometry.coordinates[0];
  if (!ring || ring.length < 4) return { restaurants: 0, cafes: 0, parks: 0, transit: 0 };

  const poly = polygonToOverpassPoly(ring);

  const query = `
    [out:json][timeout:25];
    (
      nwr["amenity"="restaurant"](poly:"${poly}");
      nwr["amenity"="cafe"](poly:"${poly}");
      nwr["leisure"="park"](poly:"${poly}");
      nwr["public_transport"="station"](poly:"${poly}");
      nwr["railway"="station"](poly:"${poly}");
      nwr["highway"="bus_stop"](poly:"${poly}");
    );
    out tags 500;
  `;

  const ENDPOINTS = [
    'https://overpass.kumi.systems/api/interpreter',
    'https://overpass-api.de/api/interpreter',
    'https://overpass.osm.ch/api/interpreter',
  ];

  let lastError: Error | null = null;
  let data: { elements: Array<{ tags?: Record<string, string> }> } | null = null;

  for (const endpoint of ENDPOINTS) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        body: 'data=' + encodeURIComponent(query),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      });
      if (res.status === 429 || res.status === 504) {
        lastError = new Error(`${endpoint} returned ${res.status}`);
        continue;
      }
      if (!res.ok) {
        lastError = new Error(`Overpass failed: ${res.status}`);
        continue;
      }
      data = await res.json();
      break;
    } catch (e) {
      lastError = e instanceof Error ? e : new Error(String(e));
    }
  }

  if (!data) throw lastError ?? new Error('All Overpass endpoints failed');

  const counts: PoiCounts = { restaurants: 0, cafes: 0, parks: 0, transit: 0 };
  for (const el of data.elements) {
    const tags = el.tags ?? {};
    if (tags.amenity === 'restaurant') counts.restaurants++;
    else if (tags.amenity === 'cafe') counts.cafes++;
    else if (tags.leisure === 'park') counts.parks++;
    else if (
      tags.public_transport === 'station' ||
      tags.railway === 'station' ||
      tags.highway === 'bus_stop'
    )
      counts.transit++;
  }
  return counts;
}
