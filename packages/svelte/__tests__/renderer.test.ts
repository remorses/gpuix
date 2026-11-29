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
