export interface StateViewport {
  key: string;
  label: string;
  center: [number, number];
  zoom: number;
  bounds?: [[number, number], [number, number]];
}

export const INDIA_VIEWPORT: StateViewport = {
  key: 'india',
  label: 'India Overview',
  center: [79.0, 21.8],
  zoom: 4.5,
  bounds: [
    [68.0, 6.5],
    [97.5, 35.5],
  ],
};

export const STATE_VIEWPORTS: Record<string, StateViewport> = {
  india: INDIA_VIEWPORT,
  Kerala: {
    key: 'Kerala',
    label: 'Kerala',
    center: [76.35, 10.35],
    zoom: 8.2,
    bounds: [
      [74.8, 8.15],
      [77.5, 12.85],
    ],
  },
  'Tamil Nadu': {
    key: 'Tamil Nadu',
    label: 'Tamil Nadu',
    center: [78.65, 10.9],
    zoom: 6.8,
  },
  Karnataka: {
    key: 'Karnataka',
    label: 'Karnataka',
    center: [75.9, 14.7],
    zoom: 6.6,
  },
  Maharashtra: {
    key: 'Maharashtra',
    label: 'Maharashtra',
    center: [75.6, 19.3],
    zoom: 6.3,
  },
  Delhi: {
    key: 'Delhi',
    label: 'Delhi NCR',
    center: [77.21, 28.63],
    zoom: 9.8,
  },
  Telangana: {
    key: 'Telangana',
    label: 'Telangana',
    center: [79.05, 17.85],
    zoom: 7.0,
  },
  'Andhra Pradesh': {
    key: 'Andhra Pradesh',
    label: 'Andhra Pradesh',
    center: [80.0, 15.8],
    zoom: 6.5,
  },
  Gujarat: {
    key: 'Gujarat',
    label: 'Gujarat',
    center: [71.6, 22.4],
    zoom: 6.5,
  },
  'Uttar Pradesh': {
    key: 'Uttar Pradesh',
    label: 'Uttar Pradesh',
    center: [80.5, 26.9],
    zoom: 6.3,
  },
  Rajasthan: {
    key: 'Rajasthan',
    label: 'Rajasthan',
    center: [73.8, 26.6],
    zoom: 6.1,
  },
  'West Bengal': {
    key: 'West Bengal',
    label: 'West Bengal',
    center: [87.8, 23.6],
    zoom: 6.6,
  },
  Haryana: {
    key: 'Haryana',
    label: 'Haryana',
    center: [76.2, 29.1],
    zoom: 7.4,
  },
  Punjab: {
    key: 'Punjab',
    label: 'Punjab',
    center: [75.3, 31.0],
    zoom: 7.4,
  },
  Chandigarh: {
    key: 'Chandigarh',
    label: 'Chandigarh',
    center: [76.78, 30.73],
    zoom: 11.8,
  },
  Odisha: {
    key: 'Odisha',
    label: 'Odisha',
    center: [84.4, 20.5],
    zoom: 6.7,
  },
  Assam: {
    key: 'Assam',
    label: 'Assam',
    center: [92.8, 26.2],
    zoom: 6.9,
  },
  Goa: {
    key: 'Goa',
    label: 'Goa',
    center: [74.0, 15.35],
    zoom: 9.2,
  },
};
