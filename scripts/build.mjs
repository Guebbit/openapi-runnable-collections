/**
 * @file Build ESM, CommonJS and declarations from one source tree — `npm run build`.
 *
 * Node decides a file's module system from the nearest package.json `type`. The root is
 * `"type": "module"`, so the CommonJS output needs its own marker file saying otherwise — without
 * it Node parses dist/cjs/*.js as ESM and the `require` half of the exports map fails at runtime.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The package root, so this works from whatever directory it was invoked in. */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Run a local binary from the package root, failing the build if it does.
 *
 * @param {string[]} arguments_ - the command and its flags, as `npx` takes them
 * @returns {string} whatever the child wrote — empty here, since its output is inherited
 * @throws {Error} if the child exits non-zero, which is what aborts the build
 */
const run = (arguments_) =>
    execFileSync('npx', arguments_, { cwd: root, stdio: 'inherit', encoding: 'utf8' });

// `tsc` never cleans its outDir, so a deleted source would leave its old .js behind and
// `files: ["dist"]` would happily publish it.
fs.rmSync(path.join(root, 'dist'), { recursive: true, force: true });

run(['tsc', '-p', 'tsconfig.build.esm.json']);
run(['tsc', '-p', 'tsconfig.build.cjs.json']);

fs.writeFileSync(
    path.join(root, 'dist', 'cjs', 'package.json'),
    `${JSON.stringify({ type: 'commonjs' }, undefined, 4)}\n`
);
fs.writeFileSync(
    path.join(root, 'dist', 'esm', 'package.json'),
    `${JSON.stringify({ type: 'module' }, undefined, 4)}\n`
);

console.log('built dist/esm and dist/cjs, each with its own declarations');
