import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(webDir, '..');
const targetDir = path.join(webDir, 'public', 'data');

const customDbDir = process.env.DATABASE_DIR
  ? path.resolve(process.env.DATABASE_DIR)
  : path.join(repoRoot, 'database');

const customRulesDir = process.env.RULES_DIR
  ? path.resolve(process.env.RULES_DIR)
  : path.join(customDbDir, 'rules');

const customRoadsDir = process.env.ROADS_DIR
  ? path.resolve(process.env.ROADS_DIR)
  : path.join(customDbDir, 'roads');

const mappings = [
  {
    src: path.join(customRoadsDir, 'india_major_roads.geojson'),
    dest: path.join(targetDir, 'india_major_roads.geojson'),
    label: 'India major roads GeoJSON',
  },
  {
    src: path.join(customRoadsDir, 'kerala_roads.geojson'),
    dest: path.join(targetDir, 'kerala_roads.geojson'),
    label: 'Kerala roads GeoJSON',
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

console.log(`[sync-data] Done (${copiedCount} files synced from ${customDbDir}).`);
