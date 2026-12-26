export type LngLatBoundsTuple = [[number, number], [number, number]];

export interface StateViewport {
  key: string;
  isoCode: string | null;
  label: string;
  center: [number, number];
  zoom: number;
  bounds: LngLatBoundsTuple;
  aliases?: string[];
}

export const INDIA_VIEWPORT: StateViewport = {
  key: 'india',
  isoCode: null,
  label: 'India Overview',
  center: [82.2, 22.1],
  zoom: 4.15,
  bounds: [
    [68.0, 6.5],
    [97.5, 37.2],
  ],
};

export const ALL_STATES: StateViewport[] = [
  {
    key: 'IN-AN',
    isoCode: 'IN-AN',
    label: 'Andaman and Nicobar Islands',
    center: [92.73, 11.67],
    zoom: 8.3,
    bounds: [
      [92.54, 10.56],
      [93.05, 13.28],
    ],
    aliases: ['andaman', 'nicobar'],
  },
  {
    key: 'IN-AP',
    isoCode: 'IN-AP',
    label: 'Andhra Pradesh',
    center: [80.25, 15.95],
    zoom: 6.6,
    bounds: [
      [76.76, 12.63],
      [84.78, 19.28],
    ],
  },
  {
    key: 'IN-AR',
    isoCode: 'IN-AR',
    label: 'Arunachal Pradesh',
    center: [94.45, 27.83],
    zoom: 7.1,
    bounds: [
      [91.86, 26.88],
      [97.03, 28.79],
    ],
  },
  {
    key: 'IN-AS',
    isoCode: 'IN-AS',
    label: 'Assam',
    center: [92.88, 26.15],
    zoom: 6.9,
    bounds: [
      [89.75, 24.22],
      [96.01, 27.97],
    ],
  },
  {
    key: 'IN-BR',
    isoCode: 'IN-BR',
    label: 'Bihar',
    center: [85.75, 25.93],
    zoom: 7.1,
    bounds: [
      [83.35, 24.43],
      [88.14, 27.43],
    ],
  },
  {
    key: 'IN-CH',
    isoCode: 'IN-CH',
    label: 'Chandigarh',
    center: [76.77, 30.71],
    zoom: 11.8,
    bounds: [
      [76.71, 30.67],
      [76.81, 30.74],
    ],
  },
  {
    key: 'IN-CG',
    isoCode: 'IN-CG',
    label: 'Chhattisgarh',
    center: [82.35, 20.84],
    zoom: 6.8,
    bounds: [
      [80.31, 17.78],
      [84.4, 23.9],
    ],
  },
  {
    key: 'IN-DH',
    isoCode: 'IN-DH',
    label: 'Dadra and Nagar Haveli and Daman and Diu',
    center: [72.95, 20.3],
    zoom: 9.2,
    bounds: [
      [70.87, 20.13],
      [73.03, 20.74],
    ],
    aliases: ['daman', 'diu', 'dadra', 'silvassa'],
  },
  {
    key: 'IN-DL',
    isoCode: 'IN-DL',
    label: 'Delhi',
    center: [77.15, 28.65],
    zoom: 10.2,
    bounds: [
      [76.94, 28.47],
      [77.33, 28.86],
    ],
    aliases: ['delhi ncr', 'new delhi'],
  },
  {
    key: 'IN-GA',
    isoCode: 'IN-GA',
    label: 'Goa',
    center: [74.02, 15.35],
    zoom: 9.2,
    bounds: [
      [73.81, 14.91],
      [74.27, 15.8],
    ],
  },
  {
    key: 'IN-GJ',
    isoCode: 'IN-GJ',
    label: 'Gujarat',
    center: [71.6, 22.42],
    zoom: 6.6,
    bounds: [
      [68.53, 20.12],
      [74.44, 24.73],
    ],
  },
  {
    key: 'IN-HR',
    isoCode: 'IN-HR',
    label: 'Haryana',
    center: [76.2, 29.2],
    zoom: 7.5,
    bounds: [
      [74.47, 27.58],
      [77.58, 30.92],
    ],
  },
  {
    key: 'IN-HP',
    isoCode: 'IN-HP',
    label: 'Himachal Pradesh',
    center: [77.13, 31.75],
    zoom: 7.6,
    bounds: [
      [75.61, 30.39],
      [78.64, 33.1],
    ],
  },
  {
    key: 'IN-JK',
    isoCode: 'IN-JK',
    label: 'Jammu and Kashmir',
    center: [74.79, 33.45],
    zoom: 7.8,
    bounds: [
      [73.77, 32.37],
      [75.81, 34.53],
    ],
    aliases: ['j&k', 'jammu', 'kashmir'],
  },
  {
    key: 'IN-JH',
    isoCode: 'IN-JH',
    label: 'Jharkhand',
    center: [85.66, 23.67],
    zoom: 7.3,
    bounds: [
      [83.4, 22.07],
      [87.91, 25.27],
    ],
  },
  {
    key: 'IN-KA',
    isoCode: 'IN-KA',
    label: 'Karnataka',
    center: [76.31, 15.03],
    zoom: 6.6,
    bounds: [
      [74.08, 11.61],
      [78.55, 18.46],
    ],
  },
  {
    key: 'IN-KL',
    isoCode: 'IN-KL',
    label: 'Kerala',
    center: [76.25, 10.35],
    zoom: 8.2,
    bounds: [
      [74.87, 8.3],
      [77.27, 12.78],
    ],
  },
  {
    key: 'IN-LA',
    isoCode: 'IN-LA',
    label: 'Ladakh',
    center: [76.9, 33.9],
    zoom: 7.8,
    bounds: [
      [75.44, 32.94],
      [77.92, 34.61],
    ],
    aliases: ['leh'],
  },
  {
    key: 'IN-LD',
    isoCode: 'IN-LD',
    label: 'Lakshadweep',
    center: [72.64, 10.56],
    zoom: 12.0,
    bounds: [
      [72.18, 8.27],
      [73.7, 11.6],
    ],
    aliases: ['kavaratti'],
  },
  {
    key: 'IN-MP',
    isoCode: 'IN-MP',
    label: 'Madhya Pradesh',
    center: [78.36, 23.95],
    zoom: 6.4,
    bounds: [
      [74.04, 21.14],
      [82.67, 26.77],
    ],
  },
  {
    key: 'IN-MH',
    isoCode: 'IN-MH',
    label: 'Maharashtra',
    center: [76.2, 19.1],
    zoom: 6.5,
    bounds: [
      [72.69, 15.59],
      [80.83, 21.95],
    ],
  },
  {
    key: 'IN-MN',
    isoCode: 'IN-MN',
    label: 'Manipur',
    center: [93.77, 24.74],
    zoom: 8.2,
    bounds: [
      [92.94, 23.83],
      [94.59, 25.64],
    ],
  },
  {
    key: 'IN-ML',
    isoCode: 'IN-ML',
    label: 'Meghalaya',
    center: [91.24, 25.58],
    zoom: 8.1,
    bounds: [
      [89.84, 25.03],
      [92.64, 26.12],
    ],
  },
  {
    key: 'IN-MZ',
    isoCode: 'IN-MZ',
    label: 'Mizoram',
    center: [92.84, 23.32],
    zoom: 8.0,
    bounds: [
      [92.29, 22.12],
      [93.39, 24.51],
    ],
  },
  {
    key: 'IN-NL',
    isoCode: 'IN-NL',
    label: 'Nagaland',
    center: [94.37, 26.26],
    zoom: 8.3,
    bounds: [
      [93.55, 25.5],
      [95.2, 27.03],
    ],
  },
  {
    key: 'IN-OD',
    isoCode: 'IN-OD',
    label: 'Odisha',
    center: [84.45, 20.3],
    zoom: 6.8,
    bounds: [
      [81.4, 17.82],
      [87.5, 22.53],
    ],
    aliases: ['orissa'],
  },
  {
    key: 'IN-PY',
    isoCode: 'IN-PY',
    label: 'Puducherry',
    center: [79.81, 11.93],
    zoom: 10.5,
    bounds: [
      [75.53, 10.83],
      [82.22, 16.75],
    ],
    aliases: ['pondicherry'],
  },
  {
    key: 'IN-PB',
    isoCode: 'IN-PB',
    label: 'Punjab',
    center: [75.4, 31.05],
    zoom: 7.6,
    bounds: [
      [73.89, 29.66],
      [76.91, 32.45],
    ],
  },
  {
    key: 'IN-RJ',
    isoCode: 'IN-RJ',
    label: 'Rajasthan',
    center: [74.15, 26.58],
    zoom: 6.3,
    bounds: [
      [70.05, 23.07],
      [78.26, 30.09],
    ],
  },
  {
    key: 'IN-SK',
    isoCode: 'IN-SK',
    label: 'Sikkim',
    center: [88.56, 27.29],
    zoom: 9.6,
    bounds: [
      [88.28, 27.08],
      [88.84, 27.5],
    ],
  },
  {
    key: 'IN-TN',
    isoCode: 'IN-TN',
    label: 'Tamil Nadu',
    center: [78.4, 10.9],
    zoom: 6.9,
    bounds: [
      [76.25, 8.08],
      [80.33, 13.59],
    ],
  },
  {
    key: 'IN-TS',
    isoCode: 'IN-TS',
    label: 'Telangana',
    center: [79.05, 17.84],
    zoom: 7.3,
    bounds: [
      [77.31, 15.87],
      [81.16, 19.82],
    ],
  },
  {
    key: 'IN-TR',
    isoCode: 'IN-TR',
    label: 'Tripura',
    center: [91.78, 23.73],
    zoom: 8.5,
    bounds: [
      [91.25, 23.0],
      [92.31, 24.47],
    ],
  },
  {
    key: 'IN-UK',
    isoCode: 'IN-UK',
    label: 'Uttarakhand',
    center: [79.25, 29.91],
    zoom: 7.5,
    bounds: [
      [77.63, 28.76],
      [80.88, 31.07],
    ],
  },
  {
    key: 'IN-UP',
    isoCode: 'IN-UP',
    label: 'Uttar Pradesh',
    center: [80.6, 27.1],
    zoom: 6.5,
    bounds: [
      [77.1, 24.12],
      [84.59, 30.34],
    ],
  },
  {
    key: 'IN-WB',
    isoCode: 'IN-WB',
    label: 'West Bengal',
    center: [87.88, 24.1],
    zoom: 6.8,
    bounds: [
      [85.88, 21.56],
      [89.88, 27.18],
    ],
  },
];

export const STATE_VIEWPORTS: Record<string, StateViewport> = {
  india: INDIA_VIEWPORT,
  ...Object.fromEntries(ALL_STATES.map((s) => [s.key, s])),
};

const STATE_LOOKUP = new Map<string, StateViewport>();
for (const entry of [INDIA_VIEWPORT, ...ALL_STATES]) {
  STATE_LOOKUP.set(entry.key.toLowerCase(), entry);
  STATE_LOOKUP.set(entry.label.toLowerCase(), entry);
  if (entry.isoCode) {
    STATE_LOOKUP.set(entry.isoCode.toLowerCase(), entry);
  }
  for (const alias of entry.aliases ?? []) {
    STATE_LOOKUP.set(alias.toLowerCase(), entry);
  }
}

export function findStateByQuery(query: string): StateViewport | undefined {
  const normalized = query.trim().toLowerCase();
  if (!normalized) return undefined;
  return STATE_LOOKUP.get(normalized);
}

export function findStateCodeByName(stateName: string | null | undefined): string | null {
  if (!stateName) return null;
  const match = findStateByQuery(stateName);
  return match?.isoCode ?? null;
}

export function boundsIntersect(a: LngLatBoundsTuple, b: LngLatBoundsTuple): boolean {
  return a[0][0] <= b[1][0] && a[1][0] >= b[0][0] && a[0][1] <= b[1][1] && a[1][1] >= b[0][1];
}

export function findIntersectingStates(viewportBounds: LngLatBoundsTuple): StateViewport[] {
  const viewCenterLon = (viewportBounds[0][0] + viewportBounds[1][0]) / 2;
  const viewCenterLat = (viewportBounds[0][1] + viewportBounds[1][1]) / 2;

  return ALL_STATES.filter((st) => boundsIntersect(st.bounds, viewportBounds)).sort((a, b) => {
    const distA = Math.hypot(a.center[0] - viewCenterLon, a.center[1] - viewCenterLat);
    const distB = Math.hypot(b.center[0] - viewCenterLon, b.center[1] - viewCenterLat);
    return distA - distB;
  });
}
