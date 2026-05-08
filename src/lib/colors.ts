import difference from '@turf/difference';
import { featureCollection, polygon } from '@turf/helpers';
import type { Feature, Polygon, MultiPolygon } from 'geojson';
import type { IsochroneFeatureCollection } from './mapbox';

// Spectral palette, anchored to the exact contour positions on the [5, 60]
// scale so each band gets its precise palette color and the legend gradient
// aligns perfectly with the tick labels.
const GRADIENT: Array<{ t: number; hex: string }> = [
  { t: 0.0, hex: '#d53e4f' }, // 5 min — red
  { t: 5 / 55, hex: '#fc8d59' }, // 10 min — orange
  { t: 15 / 55, hex: '#fee08b' }, // 20 min — yellow
  { t: 25 / 55, hex: '#e6f598' }, // 30 min — chartreuse
  { t: 40 / 55, hex: '#99d594' }, // 45 min — green
  { t: 1.0, hex: '#3288bd' }, // 60 min — blue
];

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  return [
    parseInt(h.slice(0, 2), 16),
    parseInt(h.slice(2, 4), 16),
    parseInt(h.slice(4, 6), 16),
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const toHex = (x: number) => Math.round(x).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

export function colorAt(t: number): string {
  const clamped = Math.max(0, Math.min(1, t));
  for (let i = 0; i < GRADIENT.length - 1; i++) {
    const a = GRADIENT[i];
    const b = GRADIENT[i + 1];
    if (clamped >= a.t && clamped <= b.t) {
      const local = (clamped - a.t) / (b.t - a.t);
      const [ar, ag, ab] = hexToRgb(a.hex);
      const [br, bg, bb] = hexToRgb(b.hex);
      return rgbToHex(lerp(ar, br, local), lerp(ag, bg, local), lerp(ab, bb, local));
    }
  }
  return GRADIENT[GRADIENT.length - 1].hex;
}

export function styleIsochrones(
  fc: IsochroneFeatureCollection,
  allContours: number[],
): IsochroneFeatureCollection {
  if (allContours.length === 0) {
    return { type: 'FeatureCollection', features: [] };
  }
  const minC = Math.min(...allContours);
  const maxC = Math.max(...allContours);
  const span = maxC - minC || 1;

  // Sort innermost → outermost.
  const ascending = [...fc.features].sort(
    (a, b) => a.properties.contour - b.properties.contour,
  );

  // Build non-overlapping annular bands by subtracting the previous polygon
  // from each successive one. The innermost stays whole.
  const bands: Array<{ feature: Feature<Polygon | MultiPolygon>; contour: number }> = [];
  for (let i = 0; i < ascending.length; i++) {
    const f = ascending[i];
    const fPoly = polygon(f.geometry.coordinates);

    if (i === 0) {
      bands.push({ feature: fPoly, contour: f.properties.contour });
      continue;
    }

    const prev = ascending[i - 1];
    const prevPoly = polygon(prev.geometry.coordinates);

    try {
      const fc = featureCollection([fPoly, prevPoly]);
      const diff = difference(fc);
      if (diff) {
        bands.push({ feature: diff, contour: f.properties.contour });
      } else {
        // No difference (current ⊆ previous) — skip this band rather than
        // letting it overlap.
      }
    } catch {
      // Fall back to the original polygon so we don't lose the ring entirely.
      bands.push({ feature: fPoly, contour: f.properties.contour });
    }
  }

  return {
    type: 'FeatureCollection',
    features: bands.map(({ feature, contour }) => {
      const t = (contour - minC) / span;
      const color = colorAt(t);
      return {
        type: 'Feature' as const,
        geometry: feature.geometry,
        properties: {
          contour,
          fill: color,
          color,
          'fill-opacity': 0.45,
          opacity: 1,
        },
      };
    }),
  } as IsochroneFeatureCollection;
}

export function gradientCss(): string {
  const stops = GRADIENT.map((g) => `${g.hex} ${(g.t * 100).toFixed(0)}%`).join(', ');
  return `linear-gradient(to right, ${stops})`;
}
