// GPUIX Svelte - Svelte bindings for GPUI.
//
// The renderer is a Svelte custom renderer: a component's markup compiles to
// calls on the shadow tree in `renderer.ts`, which projects them onto GPUI
// through the shared `@gpuix/native` mutation protocol.
export { render } from "./render.js"
export { render_hot } from "./hot.js"
export {
  create_root,
  dismiss_layer,
  get_native,
  node_of,
  on_selection_change,
  on_window_key,
  set_css_vars,
  set_native,
  set_tab_navigation,
  unwrap_text,
  with_native_id,
} from "./renderer.js"
export { dismiss_scope } from "./layers.js"
export { parse_css_text, build_style } from "./style.js"
export { to_gpui_event, GPUI_EVENTS } from "./events.js"
export { TextSearch, find_ranges, type TextSearchOptions, type SearchMatches } from "./search.js"
export {
  createTextSearchController,
  observeSelectedText,
  observeWindowInsets,
  observeWindowSize,
  pushDismissLayer,
  readWindowInsets,
  readWindowSize,
} from "@gpuix/native/host"
export type { DismissLayer } from "@gpuix/native/host"
export { GpuixRenderer, isTerminal } from "@gpuix/native"
export type { EventModifiers, EventPayload, WindowOptions } from "@gpuix/native"
export type { AnyComponent, GpuixEvent, GpuiStyle, ShadowNode } from "./types.js"
export type { RenderOptions } from "./types.js"
