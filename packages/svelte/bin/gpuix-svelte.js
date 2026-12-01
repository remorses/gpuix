#!/usr/bin/env node
// @ts-check
/**
 * `gpuix-svelte [--bun] [runtime flags] <entry> [args]` — runs the entry with the
 * conditions Svelte's custom renderer needs and the `.svelte` loader installed.
 */

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const at = args.findIndex((arg) => !arg.startsWith('--'));
if (at === -1) {
	console.error('usage: gpuix-svelte [--bun] [runtime flags] <entry.ts> [args]\n       gpuix-svelte update keygen | manifest | verify');
	process.exit(2);
}

// The release-side commands of @gpuix/svelte/update need no runtime flags or loader.
if (args[at] === 'update') {
	const { run } = await import('../dist/update.js');
	await run(args.slice(at + 1));
}

const flags = args.slice(0, at);
const entry = resolve(args[at]);
const rest = args.slice(at + 1);

const bun =
	flags.includes('--bun') ||
	process.versions.bun != null ||
	(process.env.npm_config_user_agent ?? '').startsWith('bun/');

const conditions = ['--conditions', 'svelte-custom-renderer', '--conditions', 'development'];
// Through the package's own exports, which are dist/*.js once built.
const loader = bun
	? ['--preload', fileURLToPath(import.meta.resolve('@gpuix/svelte/plugin'))]
	: ['--import', import.meta.resolve('@gpuix/svelte/register')];

const runtime = (() => {
	if (!bun) return process.execPath;
	if (process.versions.bun == null) return 'bun';
	// Bun named `node`, as `bun run` puts it on PATH where Node is not installed, ignores `--conditions` (oven-sh/bun#44611).
	if (!/^node(\.exe)?$/i.test(basename(process.execPath))) return process.execPath;
	const beside = join(dirname(process.execPath), process.platform === 'win32' ? 'bun.exe' : 'bun');
	return existsSync(beside) ? beside : 'bun';
})();
const shell = runtime === 'bun' && process.platform === 'win32';
const quote = (arg) => (shell && /[\s"&|<>^]/.test(arg) ? `"${arg.replace(/"/g, '""')}"` : arg);

const child = spawn(runtime, [...quote(conditions.join(' ')).split(' '), ...loader, entry, ...rest].map(quote), {
	stdio: 'inherit',
	shell,
	env: process.env
});
child.on('exit', (code, signal) => {
	if (signal) process.kill(process.pid, signal);
	else process.exit(code ?? 1);
});
