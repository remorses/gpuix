---
"@gpuix/native": minor
"@gpuix/svelte": minor
---

Add `@gpuix/svelte`, a Svelte 5 renderer for GPUIX. Components compile to a
shadow tree that projects onto GPUI through the shared mutation protocol, so
Svelte reaches the same elements, events, styles, headless testing, and
automation as React and Solid. Scoped `<style>` blocks compile to native
styles with `:hover`, `:active`, `:focus-visible`, `@media` queries, and
`var()` custom properties. Run an entry through the `gpuix-svelte` bin, which
passes the conditions Svelte's custom renderer needs and installs the
`.svelte` loader for Bun or Node. The renderer began as
[gpuix-svelte](https://github.com/khromov/gpuix-svelte) by Stanislav Khromov
(MIT), ported here with the author's permission.
