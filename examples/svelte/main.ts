/**
 * The GPUIX counter example, in Svelte.
 *
 * Run it with the package's own bin, which passes the conditions Svelte's
 * custom renderer needs and installs the `.svelte` loader:
 *
 *   cd examples/svelte && bun --conditions svelte-custom-renderer --preload @gpuix/svelte/plugin main.ts
 */

import { render } from "@gpuix/svelte"
import Counter from "./counter.svelte"

render(Counter, { title: "GPUIX Svelte Counter", width: 320, height: 200 })
