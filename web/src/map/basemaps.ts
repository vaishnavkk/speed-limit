import type { StyleSpecification } from 'maplibre-gl';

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

export function createAtlasBaseStyle(): StyleSpecification {
  return {
    version: 8,
    name: 'India Speed Limit Classic 2D Atlas',
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      'atlas-graticule': {
        type: 'geojson',
        data: buildGraticuleGeoJSON(),
      },
      'osm-tiles': {
        type: 'raster',
        tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
        tileSize: 256,
        maxzoom: 19,
        attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      },
    },
    layers: [
      {
        id: 'atlas-paper-bg',
        type: 'background',
        paint: {
          'background-color': '#f4f0e6',
        },
      },
      {
        id: 'atlas-graticule-lines',
        type: 'line',
        source: 'atlas-graticule',
        paint: {
          'line-color': '#e1dacb',
          'line-width': 1,
          'line-dasharray': [4, 4],
        },
      },
      {
        id: 'basemap-osm',
        type: 'raster',
        source: 'osm-tiles',
        layout: {
          visibility: 'visible',
        },
        paint: {
          'raster-opacity': 0.78,
          'raster-saturation': -0.35,
          'raster-brightness-min': 0.12,
          'raster-contrast': -0.08,
        },
      },
    ],
  };
}
