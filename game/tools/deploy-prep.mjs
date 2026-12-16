/**
 * Readies dist/ for `vercel deploy dist` (npm run deploy):
 * - links it to the same Vercel project as game/ (vite empties dist/ on every build, and without the link
 *   the CLI silently creates a new project named "dist");
 * - tells Vercel the folder is already built, so it serves the files as they are instead of re-running the
 *   Vite preset's build on files that have no package.json.
 */
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';

if (!existsSync('.vercel/project.json')) {
  console.error('game/.vercel/project.json is missing: run `npx vercel link` in game/ and pick the updraft project.');
  process.exit(1);
}
cpSync('.vercel', 'dist/.vercel', { recursive: true });
writeFileSync('dist/vercel.json', JSON.stringify({ framework: null, buildCommand: '', installCommand: '', outputDirectory: '.' }) + '\n');
console.log('dist/ linked to Vercel project', JSON.parse(readFileSync('.vercel/project.json', 'utf8')).projectName);
