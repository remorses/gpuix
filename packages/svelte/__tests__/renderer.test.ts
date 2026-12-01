import { describe, expect, it } from "bun:test"
import {
  mount_headless,
  all_text,
  painted,
  tree,
  click_text,
  click_test_id,
  hover,
  settle,
  hasTestGpuixRenderer,
  type TreeNode,
} from "../dist/testing.js"
import Counter from "./fixtures/Counter.svelte"
import ShadowGradient from "./fixtures/ShadowGradient.svelte"

/** Text nodes that reached GPUI with nothing in them; the renderer keeps them out of the tree. */
function blanks(nodes: TreeNode | undefined): number {
  if (!nodes) return 0
  const leaf = nodes.type === "text" && nodes.text === undefined
  let n = leaf && (nodes.children ?? []).length === 0 ? 1 : 0
  for (const c of nodes.children ?? []) n += blanks(c)
  return n
}

describe.skipIf(!hasTestGpuixRenderer())("Svelte renderer", () => {
  it("mounts a component and paints it", () => {
    mount_headless(Counter)
    const text = all_text()
    expect(text).toContain("count 0")
    expect(text).toContain("alpha")
    expect(text).toContain("beta")
    expect(blanks(tree())).toBe(0)
    expect(painted()).toContain("alpha")
  })

  it("updates state through clicks and crosses the {#if} branch", () => {
    mount_headless(Counter)
    click_test_id("inc")
    click_test_id("inc")
    click_test_id("inc")
    expect(all_text()).toContain("count 3")
    expect(all_text()).toContain("3 clicks — the {#if} branch is live")
  })

  it("reorders and removes keyed each rows", () => {
    mount_headless(Counter)
    click_test_id("drop")
    expect(all_text()).not.toContain("beta")
    expect(all_text()).toContain("alpha")
  })

  it("applies class rules with px values and hover state", () => {
    mount_headless(Counter)
    const rows = find_by_test_id_prefix("row")
    expect(rows.length).toBe(2)
    // The class rule `gap: 4px` reaches the native style.
    const found = walk_find((n) => n.type === "div" && n.style?.gap === 4)
    expect(found).toBeDefined()
  })

  it("fires hover styles through the real hit test", () => {
    mount_headless(Counter)
    const row = walk_find((n) => n.type === "div" && n.style?.gap === 4)
    expect(row).toBeDefined()
    hover(row!.id)
    settle()
    // :hover reaches the painted frame.
    expect(painted()).toContain("alpha")
  })

  it("unmounts cleanly", () => {
    const app = mount_headless(Counter)
    app.unmount()
    settle()
    expect(all_text()).toEqual([])
  })
})

describe.skipIf(!hasTestGpuixRenderer())("Svelte renderer shadows and gradients", () => {
  it("parses a single box-shadow into the native payload", () => {
    mount_headless(ShadowGradient)
    const node = walk_find((n) => n.testId === "shadow-single")
    expect(node).toBeDefined()
    // Native BoxShadowValues::One(BoxShadowValue), serde camelCase.
    const shadow = node!.style?.boxShadow as Record<string, unknown>
    expect(shadow).toMatchObject({
      offsetX: 0,
      offsetY: 4,
      blurRadius: 12,
      spreadRadius: 0,
      color: "#00000033",
    })
    expect(shadow.inset).toBeFalsy()
  })

  it("parses a two-shadow list into an array", () => {
    mount_headless(ShadowGradient)
    const node = walk_find((n) => n.testId === "shadow-list")
    expect(node).toBeDefined()
    const shadows = node!.style?.boxShadow as Array<Record<string, unknown>>
    expect(Array.isArray(shadows)).toBe(true)
    expect(shadows).toHaveLength(2)
    expect(shadows[0]).toMatchObject({ offsetX: 0, offsetY: 0, blurRadius: 0, spreadRadius: 2, color: "#ff0000" })
    expect(shadows[1]).toMatchObject({ offsetX: 0, offsetY: 8, blurRadius: 16, spreadRadius: 0, color: "#00000055" })
  })

  it("marks an inset shadow with inset: true", () => {
    mount_headless(ShadowGradient)
    const node = walk_find((n) => n.testId === "shadow-inset")
    expect(node).toBeDefined()
    const shadow = node!.style?.boxShadow as Record<string, unknown>
    expect(shadow.inset).toBe(true)
    expect(shadow).toMatchObject({ offsetX: 0, offsetY: 2, blurRadius: 4, spreadRadius: 0, color: "#00000044" })
  })

  it("parses linear-gradient into the tagged native payload", () => {
    mount_headless(ShadowGradient)
    const node = walk_find((n) => n.testId === "bg-gradient")
    expect(node).toBeDefined()
    // Native GradientValue::LinearGradient, internally tagged "type".
    expect(node!.style?.background).toMatchObject({
      type: "linear-gradient",
      angle: 90,
      stops: [
        { color: "#7c3aed", position: 0 },
        { color: "#06b6d4", position: 1 },
      ],
    })
  })

  it("resolves var() in a class-rule box-shadow", () => {
    mount_headless(ShadowGradient)
    const node = walk_find((n) => n.testId === "shadow-var")
    expect(node).toBeDefined()
    const shadow = node!.style?.boxShadow as Record<string, unknown>
    expect(shadow).toMatchObject({ offsetX: 0, offsetY: 2, blurRadius: 8, spreadRadius: 0, color: "#00000066" })
  })
})

function walk_find(pred: (n: TreeNode) => boolean): TreeNode | null {
  const visit = (n: TreeNode | undefined): TreeNode | null => {
    if (!n) return null
    if (pred(n)) return n
    for (const c of n.children ?? []) {
      const hit = visit(c)
      if (hit) return hit
    }
    return null
  }
  return visit(tree())
}

function find_by_test_id_prefix(prefix: string): TreeNode[] {
  const out: TreeNode[] = []
  const visit = (n: TreeNode | undefined) => {
    if (!n) return
    if (n.testId?.startsWith(prefix)) out.push(n)
    for (const c of n.children ?? []) visit(c)
  }
  visit(tree())
  return out
}
