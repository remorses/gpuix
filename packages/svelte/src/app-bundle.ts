/**
 * The packaging around a compiled executable — the macOS `.app`'s plist, icns, signature and
 * notarization, the Windows icon resources — and the app metadata both are filled from, as the entry's
 * source declares it. Nothing here needs Bun, so the tests run it on Node; `build.ts` is the Bun half.
 */

import { Parser, type CallExpression, type Expression, type Literal, type Node, type SpreadElement } from 'acorn';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import type { AppOptions, AppUpdateOptions } from './types.js';
import { is_public_key } from './update.js';
import { write_zip } from './zip.js';

export interface AppInfo {
	name: string;
	/** `name` as a file name: lowercase ASCII words joined by `-`. */
	slug: string;
	identifier: string;
	version: string;
	/** Absolute path; `DEFAULT_ICON` when the entry gives none. */
	icon: string;
	copyright?: string;
	publisher?: string;
	description?: string;
	update?: AppUpdateOptions;
}

/** What the executable knows about itself at runtime: `AppInfo` without the build-only icon, as `GPUIX_APP_INFO`. */
export type EmbeddedAppInfo = Omit<AppInfo, 'icon'>;

/** One platform's build, as `build({ archive: true })` writes it beside the archive for `@gpuix/svelte update manifest`. */
export interface UpdateFragment {
	platform: string;
	version: string;
	file: string;
	sha256: string;
	size: number;
}

/** The `app` options and window title written in the entry's `render()` call. */
export type EntryApp = AppOptions & { title?: string };

export const MIN_MACOS = '13.0';

// One level up from both src/ and the published lib/.
export const DEFAULT_ICON = fileURLToPath(new URL('../assets/icon.png', import.meta.url));

const UNREADABLE = "the build reads the app options from the entry's source, so they have to be written out there (or in a top-level const)";

/** `title` and `app` from the entry's one top-level `render()` call; `source` is JavaScript, its types already stripped. */
export function read_app_options(source: string): EntryApp {
	const program = Parser.parse(source, { ecmaVersion: 'latest', sourceType: 'module' });
	const renders = new Set<string>();
	const consts = new Map<string, Expression>();
	const top: Array<Expression | null | undefined> = [];
	for (const outer of program.body) {
		const statement = outer.type === 'ExportNamedDeclaration' && outer.declaration ? outer.declaration : outer;
		if (statement.type === 'ImportDeclaration' && statement.source.value === '@gpuix/svelte') {
			for (const specifier of statement.specifiers) {
				if (specifier.type !== 'ImportSpecifier') continue;
				const imported = specifier.imported.type === 'Identifier' ? specifier.imported.name : specifier.imported.value;
				if (imported === 'render') renders.add(specifier.local.name);
			}
		} else if (statement.type === 'ExpressionStatement') {
			top.push(statement.expression);
		} else if (statement.type === 'VariableDeclaration') {
			for (const { id, init } of statement.declarations) {
				top.push(init);
				if (statement.kind === 'const' && id.type === 'Identifier' && init) consts.set(id.name, init);
			}
		}
	}
	const calls = top.filter(
		(node): node is CallExpression => node?.type === 'CallExpression' && node.callee.type === 'Identifier' && renders.has(node.callee.name)
	);
	if (calls.length === 0) throw new Error("no top-level render() from '@gpuix/svelte', which is where the build reads the app options (a render_hot entry can't be compiled)");
	if (calls.length > 1) throw new Error(`render() is called ${calls.length} times at the top level; the build reads the app options from one call`);

	const text = (node: Node) => source.slice(node.start, node.end);
	const follow = (node: Expression | SpreadElement) => (node.type === 'Identifier' && consts.get(node.name)) || node;

	function string(node: Expression | undefined): string | undefined {
		const value = node && follow(node);
		if (value?.type === 'Literal' && typeof value.value === 'string') return value.value;
		if (value?.type === 'TemplateLiteral' && value.expressions.length === 0) return value.quasis[0].value.cooked ?? undefined;
		// `new URL('./icon.png', import.meta.url)` names the same file as './icon.png' does from the entry.
		if (value?.type === 'NewExpression' && value.callee.type === 'Identifier' && value.callee.name === 'URL') {
			const [href, base] = value.arguments;
			if (href && href.type !== 'SpreadElement' && (!base || text(base) === 'import.meta.url')) return string(href);
		}
		return undefined;
	}

	function object(node: Expression | SpreadElement, path: string): Map<string, Expression> {
		const value = follow(node);
		if (value.type !== 'ObjectExpression') throw new Error(`${path} is \`${text(node)}\`; ${UNREADABLE}`);
		const fields = new Map<string, Expression>();
		for (const property of value.properties) {
			if (property.type === 'SpreadElement' || property.computed) throw new Error(`${path} has \`${text(property)}\`; ${UNREADABLE}`);
			const key = property.key.type === 'Identifier' ? property.key.name : String((property.key as Literal).value);
			fields.set(key, property.value as Expression);
		}
		return fields;
	}

	const options = calls[0].arguments[1];
	if (!options) return {};
	const fields = object(options, "render()'s second argument");
	const app: Record<string, string | Record<string, string>> = {};
	const declared = fields.get('app');
	if (declared) {
		for (const [key, node] of object(declared, 'app')) {
			if (key === 'update') {
				const update: Record<string, string> = {};
				for (const [field, inner] of object(node, 'app.update')) {
					if (field !== 'manifest' && field !== 'publicKey') throw new Error(`app.update.${field} is not an option (manifest and publicKey are)`);
					const value = string(inner);
					if (value === undefined || inner.type === 'NewExpression') throw new Error(`app.update.${field} is \`${text(inner)}\`; ${UNREADABLE}`);
					update[field] = value;
				}
				// A wrong value here ships in an executable that can never update itself to a fixed one.
				if (!update.manifest) throw new Error('app.update has no manifest URL');
				if (!is_manifest_url(update.manifest)) throw new Error(`app.update.manifest is ${update.manifest}; it has to be an https URL (http only to this machine)`);
				if (update.publicKey !== undefined && !is_public_key(update.publicKey)) {
					throw new Error('app.update.publicKey is not the base64 key @gpuix/svelte update keygen printed');
				}
				app[key] = update;
				continue;
			}
			const value = string(node);
			if (value === undefined) throw new Error(`app.${key} is \`${text(node)}\`; ${UNREADABLE}`);
			app[key] = value;
		}
	}
	// A title worked out at runtime only costs the name its fallback, and package.json covers that.
	const title = string(fields.get('title'));
	return (title === undefined ? app : { ...app, title }) as EntryApp;
}

function is_manifest_url(url: string): boolean {
	try {
		const { protocol, hostname } = new URL(url);
		return protocol === 'https:' || (protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(hostname));
	} catch {
		return false;
	}
}

export function app_slug(name: string): string {
	return (
		name
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, '-')
			.replace(/^-+|-+$/g, '') || 'app'
	);
}

export function resolve_app_info(declared: EntryApp, entry: string): AppInfo {
	const pkg = nearest_package(dirname(entry));
	const name = declared.name || declared.title || pkg?.name || 'app';
	const slug = app_slug(name);
	return {
		name,
		slug,
		identifier: declared.identifier || `local.${slug}`,
		version: declared.version || pkg?.version || '0.0.0',
		icon: declared.icon ? icon_path(declared.icon, entry) : DEFAULT_ICON,
		copyright: declared.copyright,
		publisher: declared.publisher,
		description: declared.description,
		update: declared.update
	};
}

/** The host's `.node` prebuild, which one of `@gpuix/native`'s optional dependencies carries. */
export function native_addon(): string {
	const from_native = createRequire(createRequire(import.meta.url).resolve('@gpuix/native'));
	const prebuilds = Object.keys(from_native('./package.json').optionalDependencies ?? {});
	const prebuild = prebuilds.find((name) => name.startsWith(`@gpuix/native-${process.platform}-${process.arch}`));
	if (!prebuild) throw new Error(`@gpuix/native has no prebuild for ${process.platform}-${process.arch}`);
	return from_native.resolve(prebuild);
}

/** `update-<platform>.json`'s platform key, the same string `@gpuix/svelte/update` looks its asset up by. */
export function update_platform(platform = process.platform, arch = process.arch): string {
	return `${platform}-${arch}`;
}

/** `<slug>-<version>-<platform>.zip`. */
export function archive_name(info: Pick<AppInfo, 'slug' | 'version'>, platform = update_platform()): string {
	return `${info.slug}-${info.version}-${platform}.zip`;
}

/**
 * The archive that ships and that `@gpuix/svelte/update` installs: the `.app`, `.exe` or
 * executable at the zip's top level, written by src/zip.ts on every platform (modes kept, so
 * the executable bit and a signature's layout survive).
 */
export function write_archive(output: string, out: string) {
	rmSync(out, { force: true });
	write_zip(output, out);
}

export function sha256_file(path: string): string {
	return createHash('sha256').update(readFileSync(path)).digest('hex');
}

export function update_fragment(info: Pick<AppInfo, 'version'>, archive: string, platform = update_platform()): UpdateFragment {
	return { platform, version: info.version, file: basename(archive), sha256: sha256_file(archive), size: statSync(archive).size };
}

function icon_path(icon: string | URL, entry: string): string {
	const text = String(icon);
	return text.startsWith('file:') ? fileURLToPath(text) : resolve(dirname(entry), text);
}

function nearest_package(dir: string): { name?: string; version?: string } | null {
	for (let at = dir; ; at = dirname(at)) {
		const file = join(at, 'package.json');
		if (existsSync(file)) {
			try {
				return JSON.parse(readFileSync(file, 'utf8'));
			} catch {
				return null;
			}
		}
		if (dirname(at) === at) return null;
	}
}

export function info_plist(info: AppInfo): string {
	const entries: Array<[string, string | boolean]> = [
		['CFBundleDevelopmentRegion', 'en'],
		['CFBundleDisplayName', info.name],
		['CFBundleExecutable', info.slug],
		['CFBundleIdentifier', info.identifier],
		['CFBundleInfoDictionaryVersion', '6.0'],
		['CFBundleName', info.name],
		['CFBundlePackageType', 'APPL'],
		['CFBundleShortVersionString', info.version],
		// At most three integers here, so a prerelease suffix stays on the string above only.
		['CFBundleVersion', /^v?(\d+(?:\.\d+){0,2})/.exec(info.version)?.[1] ?? '0'],
		['CFBundleIconFile', 'AppIcon'],
		['LSMinimumSystemVersion', MIN_MACOS],
		['NSHighResolutionCapable', true]
	];
	if (info.copyright) entries.push(['NSHumanReadableCopyright', info.copyright]);
	const body = entries
		.map(([key, value]) => `\t<key>${key}</key>\n\t${typeof value === 'boolean' ? `<${value}/>` : `<string>${escape_xml(value)}</string>`}`)
		.join('\n');
	return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
${body}
</dict>
</plist>
`;
}

function escape_xml(text: string): string {
	return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Under the hardened runtime Bun's JavaScriptCore JIT needs the executable-memory
// entitlements, and the GPUI addon is extracted and dlopen'd at launch without our
// team's signature, which library validation would otherwise refuse.
export const ENTITLEMENTS = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>com.apple.security.cs.allow-jit</key>
	<true/>
	<key>com.apple.security.cs.allow-unsigned-executable-memory</key>
	<true/>
	<key>com.apple.security.cs.disable-executable-page-protection</key>
	<true/>
	<key>com.apple.security.cs.allow-dyld-environment-variables</key>
	<true/>
	<key>com.apple.security.cs.disable-library-validation</key>
	<true/>
</dict>
</plist>
`;

/** Scales a PNG with what the platform ships: sips on macOS, .NET's System.Drawing through PowerShell on Windows. */
export function resize_png(png: string, size: number, out: string) {
	if (process.platform === 'darwin') {
		run('sips', ['-s', 'format', 'png', '-z', `${size}`, `${size}`, png, '--out', out]);
	} else if (process.platform === 'win32') {
		// The paths travel in the environment: PowerShell treats the typographic quotes as
		// delimiters too, so no quoting of a literal is safe.
		const script = [
			"$ErrorActionPreference = 'Stop'",
			'Add-Type -AssemblyName System.Drawing',
			'$src = [System.Drawing.Image]::FromFile($env:GPUIX_ICON_SRC)',
			`$bmp = New-Object System.Drawing.Bitmap ${size}, ${size}`,
			'$g = [System.Drawing.Graphics]::FromImage($bmp)',
			"$g.InterpolationMode = 'HighQualityBicubic'",
			`$g.DrawImage($src, 0, 0, ${size}, ${size})`,
			'$g.Dispose()',
			'$bmp.Save($env:GPUIX_ICON_OUT, [System.Drawing.Imaging.ImageFormat]::Png)',
			'$bmp.Dispose()',
			'$src.Dispose()'
		].join('; ');
		run('powershell', ['-NoProfile', '-NonInteractive', '-Command', script], { GPUIX_ICON_SRC: png, GPUIX_ICON_OUT: out });
	} else {
		throw new Error(`no image scaler on ${process.platform}`);
	}
}

/** iconutil reads only an .iconset directory holding the ten standard sizes; both tools ship with macOS. */
export function write_icns(png: string, out: string, scratch: string) {
	const iconset = join(scratch, 'AppIcon.iconset');
	rmSync(iconset, { recursive: true, force: true });
	mkdirSync(iconset, { recursive: true });
	for (const points of [16, 32, 128, 256, 512]) {
		resize_png(png, points, join(iconset, `icon_${points}x${points}.png`));
		resize_png(png, points * 2, join(iconset, `icon_${points}x${points}@2x.png`));
	}
	run('iconutil', ['-c', 'icns', iconset, '-o', out]);
	rmSync(iconset, { recursive: true, force: true });
}

export const ICON_SIZES = [256, 48, 32, 16];

export interface IconImage {
	size: number;
	bytes: Uint8Array;
}

/** One PNG per size; Windows has read PNG-compressed icons since Vista, 256 px included. */
export function windows_icons(png: string, scratch: string): IconImage[] {
	mkdirSync(scratch, { recursive: true });
	return ICON_SIZES.map((size) => {
		const file = join(scratch, `icon-${size}.png`);
		resize_png(png, size, file);
		const bytes = readFileSync(file);
		rmSync(file);
		return { size, bytes };
	});
}

export const RT_ICON = 3;
export const RT_GROUP_ICON = 14;

/** An RT_GROUP_ICON resource: an .ico directory whose entries name an RT_ICON id, counting from 1, where the file has an offset. */
export function icon_group(images: IconImage[]): Buffer {
	const group = Buffer.alloc(6 + 14 * images.length);
	group.writeUInt16LE(1, 2);
	group.writeUInt16LE(images.length, 4);
	images.forEach(({ size, bytes }, i) => {
		const at = 6 + 14 * i;
		// A 256 px entry writes its dimensions as 0, the one value the byte can't hold.
		group.writeUInt8(size === 256 ? 0 : size, at);
		group.writeUInt8(size === 256 ? 0 : size, at + 1);
		group.writeUInt16LE(1, at + 4);
		group.writeUInt16LE(32, at + 6);
		group.writeUInt32LE(bytes.length, at + 8);
		group.writeUInt16LE(i + 1, at + 12);
	});
	return group;
}

export interface PeResource {
	name: number | string;
	lang: number;
	data: Buffer;
}

/** Every resource of one type in a PE file. */
export function pe_resources(exe: Buffer, type: number): PeResource[] {
	const pe = exe.readUInt32LE(0x3c);
	const optional = pe + 24;
	const directories = optional + (exe.readUInt16LE(optional) === 0x20b ? 112 : 96);
	const sections = optional + exe.readUInt16LE(pe + 20);
	const offset_of = (rva: number) => {
		for (let i = 0; i < exe.readUInt16LE(pe + 6); i++) {
			const at = sections + 40 * i;
			const start = exe.readUInt32LE(at + 12);
			if (rva >= start && rva < start + Math.max(exe.readUInt32LE(at + 8), exe.readUInt32LE(at + 16))) return rva - start + exe.readUInt32LE(at + 20);
		}
		throw new Error(`RVA 0x${rva.toString(16)} is in no section`);
	};
	const resources = exe.readUInt32LE(directories + 16);
	if (resources === 0) return [];
	const root = offset_of(resources);
	// Names and subdirectories are offsets into the resource section; a set high bit marks a string or a subdirectory.
	const entries = (directory: number) =>
		Array.from({ length: exe.readUInt16LE(directory + 12) + exe.readUInt16LE(directory + 14) }, (_, i) => {
			const name = exe.readUInt32LE(directory + 16 + 8 * i);
			const string = root + (name & 0x7fffffff);
			return {
				name: name & 0x80000000 ? exe.toString('utf16le', string + 2, string + 2 + 2 * exe.readUInt16LE(string)) : name,
				at: root + (exe.readUInt32LE(directory + 20 + 8 * i) & 0x7fffffff)
			};
		});
	const of_type = entries(root).find((entry) => entry.name === type);
	if (!of_type) return [];
	return entries(of_type.at).flatMap(({ name, at }) =>
		entries(at).map(({ name: lang, at: leaf }) => {
			const start = offset_of(exe.readUInt32LE(leaf));
			return { name, lang: lang as number, data: exe.subarray(start, start + exe.readUInt32LE(leaf + 4)) };
		})
	);
}

export const LINUX_ICON_SIZES = [16, 24, 32, 48, 64, 128, 256];
export const X11_ICON_SIZES = [16, 24, 32, 48, 64, 128];

export interface Rgba {
	width: number;
	height: number;
	data: Uint8Array;
}

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/** Only the PNGs Bun.Image writes: 8-bit RGBA, not interlaced. */
export function decode_png(file: Uint8Array): Rgba {
	const png = Buffer.from(file.buffer, file.byteOffset, file.byteLength);
	if (png.length < 33 || !png.subarray(0, 8).equals(PNG_SIGNATURE) || png.toString('latin1', 12, 16) !== 'IHDR') throw new Error('not a PNG');
	const width = png.readUInt32BE(16);
	const height = png.readUInt32BE(20);
	if (png[24] !== 8 || png[25] !== 6 || png[28] !== 0) throw new Error(`only 8-bit RGBA PNGs without interlacing decode, not bit depth ${png[24]}, colour type ${png[25]}, interlace ${png[28]}`);
	const idat: Buffer[] = [];
	for (let at = 8; at + 12 <= png.length; ) {
		const length = png.readUInt32BE(at);
		if (at + 12 + length > png.length) throw new Error('truncated PNG chunk');
		const type = png.toString('latin1', at + 4, at + 8);
		if (type === 'IDAT') idat.push(png.subarray(at + 8, at + 8 + length));
		else if (type === 'IEND') break;
		at += 12 + length;
	}
	const raw = inflateSync(Buffer.concat(idat));
	const stride = width * 4;
	if (raw.length !== height * (stride + 1)) throw new Error(`PNG image data is ${raw.length} bytes, expected ${height * (stride + 1)}`);
	const data = new Uint8Array(stride * height);
	for (let y = 0; y < height; y++) {
		const filter = raw[y * (stride + 1)];
		if (filter > 4) throw new Error(`row ${y} has filter type ${filter}`);
		const line = y * (stride + 1) + 1;
		const row = y * stride;
		for (let x = 0; x < stride; x++) {
			const a = x >= 4 ? data[row + x - 4] : 0;
			const b = y > 0 ? data[row + x - stride] : 0;
			const c = x >= 4 && y > 0 ? data[row + x - stride - 4] : 0;
			let value = raw[line + x];
			if (filter === 1) value += a;
			else if (filter === 2) value += b;
			else if (filter === 3) value += (a + b) >> 1;
			else if (filter === 4) value += paeth(a, b, c);
			data[row + x] = value;
		}
	}
	return { width, height, data };
}

function paeth(a: number, b: number, c: number): number {
	const pa = Math.abs(b - c);
	const pb = Math.abs(a - c);
	const pc = Math.abs(a + b - 2 * c);
	return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
}

/** `_NET_WM_ICON`'s CARDINALs, little-endian like the X11 connection that sends them: each image's width and height, then its pixels as 0xAARRGGBB. */
export function net_wm_icon(images: Rgba[]): Buffer {
	const out = Buffer.alloc(images.reduce((n, { width, height }) => n + 8 + 4 * width * height, 0));
	let at = 0;
	for (const { width, height, data } of images) {
		at = out.writeUInt32LE(width, at);
		at = out.writeUInt32LE(height, at);
		for (let i = 0; i < data.length; i += 4, at += 4) out.set([data[i + 2], data[i + 1], data[i], data[i + 3]], at);
	}
	return out;
}

export function sign(target: string, identity: string, scratch: string) {
	const entitlements = join(scratch, 'entitlements.plist');
	mkdirSync(scratch, { recursive: true });
	writeFileSync(entitlements, ENTITLEMENTS);
	run('codesign', ['--force', '--options', 'runtime', '--timestamp', '--entitlements', entitlements, '--sign', identity, target]);
	run('codesign', ['--verify', '--strict', target]);
}

/** A keychain profile on a developer's machine; an Apple ID with an app-specific password on CI, where no keychain profile exists. */
export type NotaryAuth = { profile: string } | { apple_id: string; password: string; team_id: string };

/** `NOTARY_PROFILE`, else `APPLE_ID` + `APPLE_PASSWORD` + `APPLE_TEAM_ID`; null when neither is complete. */
export function notary_auth(env: Record<string, string | undefined> = process.env): NotaryAuth | null {
	if (env.NOTARY_PROFILE) return { profile: env.NOTARY_PROFILE };
	if (env.APPLE_ID && env.APPLE_PASSWORD && env.APPLE_TEAM_ID) return { apple_id: env.APPLE_ID, password: env.APPLE_PASSWORD, team_id: env.APPLE_TEAM_ID };
	return null;
}

/**
 * Stapling only works on a bundle, and the ticket has to be stapled before the zip that ships is
 * made, so the submission zip is rebuilt afterwards; `zip` is the one to ship.
 */
export function notarize(bundle: string, auth: NotaryAuth, zip: string, log: (line: string) => void) {
	run('ditto', ['-c', '-k', '--keepParent', bundle, zip]);
	log('notarizing (Apple usually takes a few minutes)');
	const credentials =
		'profile' in auth ? ['--keychain-profile', auth.profile] : ['--apple-id', auth.apple_id, '--password', auth.password, '--team-id', auth.team_id];
	const output = run('xcrun', ['notarytool', 'submit', zip, ...credentials, '--wait']);
	if (!/status: Accepted/.test(output)) {
		throw new Error(`notarization was not accepted; see \`xcrun notarytool log\` for the submission below\n${output}`);
	}
	run('xcrun', ['stapler', 'staple', bundle]);
	run('spctl', ['--assess', '--type', 'execute', bundle]);
	run('ditto', ['-c', '-k', '--keepParent', bundle, zip]);
}

export function run(command: string, args: string[], env?: Record<string, string>, cwd?: string): string {
	const { status, stdout, stderr, error } = spawnSync(command, args, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'pipe'],
		windowsHide: true,
		...(env && { env: { ...process.env, ...env } }),
		...(cwd && { cwd })
	});
	if (error) throw error;
	// notarytool's --password must not end up in a log through the error.
	const shown = args.map((arg, i) => (args[i - 1] === '--password' ? '***' : arg));
	if (status !== 0) throw new Error(`${command} ${shown.join(' ')} failed:\n${stderr || stdout}`);
	return stdout;
}
