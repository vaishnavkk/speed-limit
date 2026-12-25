import type { StyleSpecification } from 'maplibre-gl';

export interface AtlasBoundaryUrls {
  countryUrl: string;
  statesUrl: string;
}

function buildGraticuleGeoJSON(): GeoJSON.FeatureCollection<GeoJSON.LineString> {
  const features: GeoJSON.Feature<GeoJSON.LineString>[] = [];
  for (let lon = 64; lon <= 100; lon += 4) {
    features.push({
      type: 'Feature',
      properties: { kind: 'graticule' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [lon, 4],
          [lon, 38],
        ],
      },
    });
  }
  for (let lat = 4; lat <= 38; lat += 4) {
    features.push({
      type: 'Feature',
      properties: { kind: 'graticule' },
      geometry: {
        type: 'LineString',
        coordinates: [
          [64, lat],
          [100, lat],
        ],
      },
    });
  }
  return { type: 'FeatureCollection', features };
}

export function createAtlasBaseStyle(boundaryUrls?: AtlasBoundaryUrls): StyleSpecification {
  const countryUrl = boundaryUrls?.countryUrl ?? './data/india_boundary_soi.geojson';
  const statesUrl = boundaryUrls?.statesUrl ?? './data/india_states_soi.geojson';

  return {
    version: 8,
    name: 'India Speed Limit Classic 2D Atlas (Survey of India Boundary)',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      'atlas-graticule': {
        type: 'geojson',
        data: buildGraticuleGeoJSON(),
      },
      'india-soi-country': {
        type: 'geojson',
        data: countryUrl,
        attribution:
          'India boundary aligned with <a href="https://surveyofindia.gov.in/">Survey of India</a> (via DataMeet)',
      },
      'india-soi-states': {
        type: 'geojson',
        data: statesUrl,
      },
      'osm-tiles': {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      },
    },
    layers: [
      {
        id: 'atlas-paper-bg',
        type: 'background',
        paint: {
          'background-color': '#e7eef1',
        },
      },
      {
        id: 'atlas-graticule-lines',
        type: 'line',
        source: 'atlas-graticule',
        paint: {
          'line-color': '#d2dde2',
          'line-width': 1,
          'line-dasharray': [4, 4],
        },
      },
      // Official Survey of India polygon fill (solid warm parchment) so the
      // overview map strictly follows official Indian legal boundaries
      // including all of Jammu & Kashmir, Ladakh, and Arunachal Pradesh.
      {
        id: 'india-soi-land-fill',
        type: 'fill',
        source: 'india-soi-country',
        paint: {
          'fill-color': '#faf6ec',
          'fill-opacity': [
            'interpolate',
            ['linear'],
            ['zoom'],
            3,
            1,
            8,
            1,
            10,
            0.25,
          ],
        },
      },
      // OSM raster street tiles are hidden at country/state overview zooms (z3–z7.8)
      // so third-party dashed/disputed lines never appear on the map of India.
      // They fade in smoothly at regional/local zoom (z8–z10.5) for street context.
      {
        id: 'basemap-osm',
        type: 'raster',
        source: 'osm-tiles',
        layout: {
          visibility: 'visible',
        },
        paint: {
          'raster-opacity': [
            'interpolate',
            ['linear'],
            ['zoom'],
            7.8,
            0,
            8.8,
            0.55,
            10.5,
            0.8,
          ],
          'raster-saturation': -0.35,
          'raster-brightness-min': 0.12,
          'raster-contrast': -0.08,
        },
      },
      // Crisp post-2019 36 State / UT internal boundaries (incl. J&K and Ladakh UTs)
      {
        id: 'india-soi-state-borders',
        type: 'line',
        source: 'india-soi-states',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#9b907c',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            3.5,
            0.7,
            7,
            1.1,
            10,
            1.4,
            13,
            0.9,
          ],
          'line-opacity': [
            'interpolate',
            ['linear'],
            ['zoom'],
            3.5,
            0.85,
            10,
            0.7,
            13,
            0.3,
          ],
        },
      },
      // Subtle parchment halo under external Survey of India border
      {
        id: 'india-soi-external-casing',
        type: 'line',
        source: 'india-soi-country',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#d7ccb4',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            3.5,
            3.6,
            7,
            4.6,
            10,
            5.2,
          ],
          'line-opacity': 0.75,
        },
      },
      // Bold solid external Survey of India international boundary (never dashed)
      {
        id: 'india-soi-external-border',
        type: 'line',
        source: 'india-soi-country',
        layout: {
          'line-join': 'round',
          'line-cap': 'round',
        },
        paint: {
          'line-color': '#352e25',
          'line-width': [
            'interpolate',
            ['linear'],
            ['zoom'],
            3.5,
            1.5,
            7,
            2.1,
            10,
            2.4,
          ],
        },
      },
    ],
  };
}
