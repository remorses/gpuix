/**
 * Preloaded (`--preload @gpuix/svelte/plugin` from the bin, or `bunfig.toml`'s `preload`) so
 * it is in place before the entry module resolves. `Bun.build` ignores runtime registrations,
 * so the hooks are also exported for a build script to wire up itself.
 */

import { plugin, type OnLoadArgs, type OnLoadResult, type OnResolveArgs, type PluginBuilder } from 'bun';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { WRONG_SVELTE } from './loader-config.js';

export { RENDERER_MODULE } from './loader-config.js';

try {
	Bun.resolveSync('svelte/renderer', import.meta.dir);
} catch {
	throw new Error(WRONG_SVELTE);
}

// After the check, since compile.ts imports svelte/compiler itself.
const { compile_module, compile_svelte } = await import('./compile.js');

// `compileModule` does not strip types, so a `.svelte.ts` goes through Bun's transpiler first.
const transpiler = new Bun.Transpiler({ loader: 'ts' });

/** What a reload evaluates again; a package component is not what is being edited. */
const reloads = (path: string) => path.endsWith('.svelte') && !path.includes('node_modules');

let reloading = false;

// Older Bun kept `render_hot`'s `?v=N` cache-buster in `args.path`, so strip it before touching
// the filesystem; 1.4.4 drops it, and `invalidate_svelte` below empties `require.cache` instead.
export function load_svelte(args: OnLoadArgs): OnLoadResult {
	const path = args.path.replace(/\?.*$/, '');
	const query = args.path.slice(path.length);

	return { contents: compile_svelte(path, query, query !== '' || (reloading && reloads(path))), loader: 'js' };
}

export function load_module(args: OnLoadArgs): OnLoadResult {
	const path = args.path.replace(/\?.*$/, '');
	const source = path.endsWith('.ts') ? transpiler.transformSync(readFileSync(path, 'utf8')) : undefined;

	return { contents: compile_module(path, source), loader: 'js' };
}

// The ESM loader finds its `.node` through `createRequire(import.meta.url)`, which
// `Bun.build` can't trace, so a compiled binary would ship without the addon.
export const resolve_native_cjs = () => ({ path: createRequire(import.meta.url).resolve('@gpuix/native') });

type ExportTarget = string | { [condition: string]: ExportTarget };

function pick(target: ExportTarget | undefined, accepted: Set<string>): string | undefined {
	if (typeof target !== 'object') return target;
	for (const [condition, inner] of Object.entries(target)) {
		const found = accepted.has(condition) ? pick(inner, accepted) : undefined;
		if (found) return found;
	}
}

/**
 * `Bun.build` resolves `svelte` from the importer, so an app on a linked @gpuix/svelte checkout would bundle the app's
 * copy beside the checkout's; this pins every import to the copy resolved from here, under the build's own conditions.
 * Use as `build.onResolve({ filter: /^svelte(\/|$)/ }, resolve_svelte(conditions))`.
 */
export function resolve_svelte(conditions: string[]) {
	const manifest_path = createRequire(import.meta.url).resolve('svelte/package.json');
	const dir = manifest_path.slice(0, -'package.json'.length);
	const exports: Record<string, ExportTarget> = JSON.parse(readFileSync(manifest_path, 'utf8')).exports;
	const accepted = new Set([...conditions, 'import', 'default']);

	return (args: OnResolveArgs) => {
		const target = pick(exports[args.path === 'svelte' ? '.' : `./${args.path.slice('svelte/'.length)}`], accepted);
		return target ? { path: dir + target.slice(2) } : undefined;
	};
}

/**
 * The runtime twin of `resolve_svelte`: a runtime `onResolve` never sees a bare specifier, so each of svelte's entry
 * points becomes a virtual module re-exporting the copy that resolves from here, the one the renderer imports.
 */
function pin_svelte(build: PluginBuilder) {
	const manifest: { exports: Record<string, string | Record<string, string>> } = JSON.parse(readFileSync(Bun.resolveSync('svelte/package.json', import.meta.dir), 'utf8'));

	for (const [key, target] of Object.entries(manifest.exports)) {
		// package.json stays out: a virtual module also answers `require.resolve`, which then returns no path to read.
		if (typeof target === 'string' ? !/\.[cm]?js$/.test(target) : Object.keys(target).every((condition) => condition === 'types')) continue;
		const specifier = key === '.' ? 'svelte' : `svelte/${key.slice(2)}`;
		build.module(specifier, () => ({
			contents: `export * from ${JSON.stringify(Bun.resolveSync(specifier, import.meta.dir))};`,
			loader: 'js'
		}));
	}
}

/** `render_hot`'s reload: Bun re-evaluates a module dropped from `require.cache`, whatever the import's query. */
function invalidate_svelte() {
	reloading = true;
	const cache = createRequire(import.meta.url).cache;
	for (const key of Object.keys(cache)) {
		if (reloads(key)) delete cache[key];
	}
}

(globalThis as Record<symbol, unknown>)[Symbol.for('@gpuix/svelte.invalidate')] = invalidate_svelte;

plugin({
	name: '@gpuix/svelte',
	setup(build) {
		pin_svelte(build);
		build.onLoad({ filter: /\.svelte\.[jt]s(\?.*)?$/ }, load_module);
		build.onLoad({ filter: /\.svelte(\?.*)?$/ }, load_svelte);
	}
});
