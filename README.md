# Isochrone Map

Drop a pin anywhere on the globe and see how far you can walk in 5, 10, 20, 30, 45, or 60 minutes — concentric color bands powered by the Mapbox Isochrone API and turf.js polygon subtraction.

**[Live demo →](https://reneebe.github.io/isochrone-map/)**

## Stack

- Vite + React + TypeScript + Tailwind v4
- Mapbox GL JS for the basemap
- Mapbox Isochrone API for the polygons
- Mapbox Geocoding for address-to-lat/lng + reverse geocoding
- Browser Geolocation API for "Use my location"
- Overpass API for POI counts inside the 30-min polygon
- turf.js for polygon subtraction (true annular bands, no alpha stacking)

## Local dev

```bash
npm install
cp .env.example .env.local  # then add your Mapbox public token
npm run dev
```

## Notes

- Mapbox Isochrone API caps walking duration at 60 min (a 90-min ring would need `contours_meters` instead).
- Mapbox does not factor in elevation. A future day will swap in OpenRouteService (slope-aware, Tobler's hiking function) for comparison.
