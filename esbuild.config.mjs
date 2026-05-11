import esbuild from 'esbuild';
import process from 'process';
import builtins from 'builtin-modules';
import { copyFileSync, mkdirSync, existsSync, readFileSync, writeFileSync } from 'fs';
import { resolve } from 'path';

// Additional vaults to copy the built plugin into (edit as needed).
const COPY_TARGETS = [
  'D:/Documents/Obsidian Vaults/Home/.obsidian/plugins/story-engine',
];

const watch = process.argv.includes('--watch');

/** Increment and return the build number. */
function nextBuildNumber() {
  const path = resolve('build-number.json');
  const data = JSON.parse(readFileSync(path, 'utf-8'));
  data.build += 1;
  writeFileSync(path, JSON.stringify(data, null, 2) + '\n');
  return data.build;
}

const buildNumber = nextBuildNumber();
const manifest = JSON.parse(readFileSync(resolve('manifest.json'), 'utf-8'));
console.log(`Build #${buildNumber} — v${manifest.version}`);

const context = await esbuild.context({
  entryPoints: ['src/main.ts'],
  bundle: true,
  external: [
    // Obsidian provides these at runtime — do NOT bundle them
    'obsidian',
    'electron',
    '@codemirror/autocomplete',
    '@codemirror/collab',
    '@codemirror/commands',
    '@codemirror/language',
    '@codemirror/lint',
    '@codemirror/search',
    '@codemirror/state',
    '@codemirror/view',
    '@lezer/common',
    '@lezer/highlight',
    '@lezer/lr',
    // Node.js built-in modules (available in Electron without bundling)
    ...builtins,
  ],
  format: 'cjs',       // Obsidian expects CommonJS
  target: 'es2018',
  logLevel: 'info',
  sourcemap: 'inline', // Makes debugging easier during development
  treeShaking: true,
  outfile: 'main.js',  // Obsidian loads this file
  define: {
    'BUILD_NUMBER': JSON.stringify(buildNumber),
    'BUILD_VERSION': JSON.stringify(manifest.version),
  },
});

/** Copy built plugin files to additional vault targets. */
function copyToTargets() {
  const filesToCopy = ['main.js', 'manifest.json', 'styles.css'];
  for (const target of COPY_TARGETS) {
    if (!existsSync(target)) {
      mkdirSync(target, { recursive: true });
    }
    for (const file of filesToCopy) {
      const src = resolve(file);
      if (existsSync(src)) {
        copyFileSync(src, resolve(target, file));
      }
    }
    console.log(`Copied plugin to ${target}`);
  }
}

if (watch) {
  await context.watch();
  copyToTargets();
  console.log('Watching for changes...');
} else {
  await context.rebuild();
  copyToTargets();
  process.exit(0);
}
