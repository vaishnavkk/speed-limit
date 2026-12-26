import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(webDir, '..');
const targetDir = path.join(webDir, 'public', 'data');
const targetStatesDir = path.join(targetDir, 'states');
const targetRulesDir = path.join(targetDir, 'rules');
const targetGeoDir = path.join(targetDir, 'geo');

const customDbDir = process.env.DATABASE_DIR
  ? path.resolve(process.env.DATABASE_DIR)
  : path.join(repoRoot, 'database');

const customRulesDir = process.env.RULES_DIR
  ? path.resolve(process.env.RULES_DIR)
  : path.join(customDbDir, 'rules');

const customRoadsDir = process.env.ROADS_DIR
  ? path.resolve(process.env.ROADS_DIR)
  : path.join(customDbDir, 'roads');

const customBoundariesDir = process.env.BOUNDARIES_DIR
  ? path.resolve(process.env.BOUNDARIES_DIR)
  : path.join(customDbDir, 'boundaries');

const customStatesDir = path.join(customRoadsDir, 'states');

const mappings = [
  {
    src: path.join(customRoadsDir, 'india_major_roads.geojson'),
    dest: path.join(targetDir, 'india_major_roads.geojson'),
    label: 'India major roads GeoJSON',
  },
  {
    src: path.join(customBoundariesDir, 'india_boundary_soi.geojson'),
    dest: path.join(targetDir, 'india_boundary_soi.geojson'),
    label: 'Survey of India external boundary GeoJSON',
  },
  {
    src: path.join(customBoundariesDir, 'india_states_soi.geojson'),
    dest: path.join(targetDir, 'india_states_soi.geojson'),
    label: 'Survey of India 36 State/UT boundaries GeoJSON',
  },
  {
    src: path.join(customRulesDir, 'index.json'),
    dest: path.join(targetDir, 'rules_index.json'),
    label: 'Rules index JSON',
  },
  {
    src: path.join(customRoadsDir, 'india_roads_summary.json'),
    dest: path.join(targetDir, 'summary.json'),
    label: 'Database summary JSON',
  },
  {
    src: path.join(customRoadsDir, 'school_zones.geojson'),
    dest: path.join(targetDir, 'school_zones.geojson'),
    label: 'School zones GeoJSON',
  },
  {
    src: path.join(customRoadsDir, 'speed_shields.geojson'),
    dest: path.join(targetDir, 'speed_shields.geojson'),
    label: 'Speed-limit shield anchors GeoJSON',
  },
  {
    src: path.join(customRoadsDir, 'india_backbone.geojson'),
    dest: path.join(targetGeoDir, 'india_backbone.geojson'),
    label: 'India national backbone GeoJSON (<5 MB)',
  },
  {
    src: path.join(customRoadsDir, 'india_speed_limits.pmtiles'),
    dest: path.join(targetDir, 'india_speed_limits.pmtiles'),
    label: 'India speed limits PMTiles vector archive',
  },
  {
    src: path.join(customRulesDir, 'india_national_rules.json'),
    dest: path.join(targetRulesDir, 'india_national_rules.json'),
    label: 'India national rules JSON',
  },
  {
    src: path.join(customRulesDir, 'india_states_rules.json'),
    dest: path.join(targetRulesDir, 'india_states_rules.json'),
    label: 'India 36-state rules JSON',
  },
  {
    src: path.join(customRulesDir, 'india_expressways.json'),
    dest: path.join(targetRulesDir, 'india_expressways.json'),
    label: 'India expressways rules JSON',
  },
  {
    src: path.join(customDbDir, 'SCHEMA.md'),
    dest: path.join(targetDir, 'SCHEMA.md'),
    label: 'Database schema markdown',
  },
  {
    src: path.join(customRulesDir, 'SOURCES.md'),
    dest: path.join(targetDir, 'SOURCES.md'),
    label: 'Rules sources markdown',
  },
];

fs.mkdirSync(targetDir, { recursive: true });
fs.mkdirSync(targetStatesDir, { recursive: true });
fs.mkdirSync(targetRulesDir, { recursive: true });
fs.mkdirSync(targetGeoDir, { recursive: true });

let copiedCount = 0;
for (const { src, dest, label } of mappings) {
  if (fs.existsSync(src)) {
    fs.copyFileSync(src, dest);
    const sizeKb = (fs.statSync(dest).size / 1024).toFixed(1);
    console.log(`[sync-data] Copied ${label} (${sizeKb} KB)`);
    copiedCount++;
  } else if (fs.existsSync(dest)) {
    console.log(`[sync-data] Source missing (${src}), keeping existing ${path.basename(dest)}`);
  } else {
    console.log(`[sync-data] Pending: ${src} not yet present`);
  }
}

if (fs.existsSync(customStatesDir)) {
  const stateFiles = fs
    .readdirSync(customStatesDir)
    .filter((name) => name.endsWith('.geojson'))
    .sort();
  const expectedSet = new Set(stateFiles);

  for (const existing of fs.readdirSync(targetStatesDir)) {
    if (existing.endsWith('.geojson') && !expectedSet.has(existing)) {
      fs.unlinkSync(path.join(targetStatesDir, existing));
    }
  }

  let stateBytes = 0;
  for (const file of stateFiles) {
    const src = path.join(customStatesDir, file);
    const dest = path.join(targetStatesDir, file);
    fs.copyFileSync(src, dest);
    stateBytes += fs.statSync(dest).size;
    copiedCount++;
  }

  const totalMb = (stateBytes / (1024 * 1024)).toFixed(2);
  console.log(`[sync-data] Copied ${stateFiles.length} state/UT GeoJSON files (${totalMb} MB) into public/data/states/`);
} else {
  console.log(`[sync-data] Pending: ${customStatesDir} not yet present`);
}

console.log(`[sync-data] Done (${copiedCount} files synced from ${customDbDir}).`);
