/**
 * Headless testing on the real GPUI pipeline, the same harness `@gpuix/react/testing`
 * and `@gpuix/solid/testing` build on: `TestGpuixRenderer` runs the platform backend
 * without a window; this mounts Svelte components into it and drives them.
 */
export * from "./_test_impl.js"
export { TestGpuixRenderer, hasTestGpuixRenderer } from "@gpuix/native"
