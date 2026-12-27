// Packs a folder exactly as Skyrig uploads it. For the checks: node scripts/pack-app.mjs <folder> <file.tar.gz> [language it should find] [framework it should find]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { inspect, pack } from '../packages/artifacts/src/index.ts';
const [folder, file, runtime, framework] = process.argv.slice(2);
const app = inspect(resolve(folder));
console.log(JSON.stringify({ ...app, directory: undefined }));
if (runtime && app.runtime !== runtime) throw new Error(`Found ${app.runtime}, not ${runtime}`);
if (framework && (app.framework ?? '-') !== framework) throw new Error(`Found ${app.framework}, not ${framework}`);
writeFileSync(file, pack(app.directory, app.digest));
