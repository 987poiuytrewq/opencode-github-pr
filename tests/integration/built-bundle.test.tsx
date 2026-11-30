/** @jsxImportSource @opentui/solid */
// The published package loads dist/pr-dashboard.tui.js, not the .tsx source.
// If that bundle is compiled without Solid's JSX transform, every prop is
// evaluated once and nothing reacts (no hover, no re-truncation, stale icons)
// even though all the source-based tests pass. These tests build the real
// bundle with the production build function and exercise it.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test } from "bun:test"
import { mkdirSync, readFileSync, rmSync } from "node:fs"
import { join } from "node:path"
import { testRender } from "@opentui/solid"
import { buildTui } from "../../scripts/build-tui"
import { makeFakeRepo, makeSearchResponse, makeThreadCountResponse } from "../helpers/graphql-mock"
import { createMockTuiApi } from "../helpers/tui-api-mock"

// Inside the project so the bundle's external imports resolve to node_modules.
// Not under dist/, which is published.
const outdir = join(import.meta.dir, "../../node_modules/.cache/built-bundle-test")
const bundlePath = join(outdir, "pr-dashboard.tui.js")
const UNDERLINE = 8

let plugin: { setup: (api: any) => Promise<(() => void) | void> }

beforeAll(async () => {
  rmSync(outdir, { recursive: true, force: true })
  mkdirSync(outdir, { recursive: true })
  await buildTui(outdir)
  plugin = (await import(bundlePath)).default
})

afterAll(() => rmSync(outdir, { recursive: true, force: true }))

const renderers: Array<Awaited<ReturnType<typeof testRender>>> = []
const cleanups: Array<() => void> = []
const origCwd = process.cwd()

// The bundle inlines its own copy of the Octokit client, so the setOctokit()
// mock used by source-based tests cannot reach it. Stub the network instead.
const origFetch = globalThis.fetch
const origToken = process.env.GITHUB_TOKEN

beforeEach(() => {
  process.env.GITHUB_TOKEN = "test-token"
})
afterEach(async () => {
  globalThis.fetch = origFetch
  if (origToken === undefined) delete process.env.GITHUB_TOKEN
  else process.env.GITHUB_TOKEN = origToken
  await Promise.all(renderers.splice(0).map((r) => r.dispose()))
  for (const cleanup of cleanups.splice(0)) cleanup()
  process.chdir(origCwd)
})

async function mountBundle(title: string, width = 50) {
  process.chdir(makeFakeRepo())
  {
    globalThis.fetch = (async (_url: unknown, init?: { body?: string }) => {
      const query: string = JSON.parse(init?.body ?? "{}").query ?? ""
      let data: unknown = makeThreadCountResponse().data
      if (query.includes("SearchPullRequests") || query.includes("pullRequests(")) {
        const response = makeSearchResponse(1)
        const node = response.repository.pullRequests.nodes[0]
        node.title = title
        // makeFakeRepo() is on "main"; the default scope shows current-branch PRs.
        node.headRefName = "main"
        const connection = { nodes: [node], issueCount: 1, totalCount: 1, pageInfo: { hasNextPage: false, endCursor: null } }
        data = query.includes("SearchPullRequests")
          ? { viewer: response.viewer, search: connection }
          : { viewer: response.viewer, repository: { pullRequests: connection } }
      }
      return new Response(JSON.stringify({ data }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    }) as typeof fetch
    const { api, registry } = createMockTuiApi()
    const cleanup = await plugin.setup(api)
    if (cleanup) cleanups.push(cleanup)
    const slot = registry.slots[0].slots.sidebar_content
    const r = await testRender(() => slot({ theme: api.theme }, { session_id: "s" }), { width, height: 20 })
    renderers.push(r)
    // Wait for the async PR load to land.
    for (let i = 0; i < 50 && !r.captureCharFrame().includes(title.slice(0, 5)); i++) {
      await Bun.sleep(20)
      await r.flush()
    }
    return r
  }
}

describe("built bundle (what npm users run)", () => {
  test("is compiled with Solid's JSX transform, not the plain jsx runtime", () => {
    const code = readFileSync(bundlePath, "utf8")
    expect(code).toContain("createComponent")
    expect(code).not.toContain("jsxDEV")
  })

  test("PR title underlines on hover", async () => {
    const r = await mountBundle("Short title")
    const lines = r.captureCharFrame().split("\n")
    const row = lines.findIndex((line) => line.includes("Short title"))
    expect(row).toBeGreaterThanOrEqual(0)
    const underlined = () =>
      r.captureSpans().lines.flatMap((l) => l.spans)
        .some((s) => (s.attributes & UNDERLINE) !== 0 && s.text.includes("Short title"))
    expect(underlined()).toBe(false)
    await r.mockMouse.moveTo(lines[row].indexOf("Short title"), row)
    await r.flush()
    expect(underlined()).toBe(true)
  })

  // Width 24 differs from the dashboard's default title width (48), so these
  // only pass if the real width is measured and re-measured on resize.
  test("long titles are truncated to the row width", async () => {
    const long = "A very long pull request title that must remain on one line"
    const r = await mountBundle(long, 24)
    const frame = r.captureCharFrame()
    expect(frame).toContain("A very long pull…")
    expect(frame).not.toContain("remain on one line")
  })

  test("title is re-truncated when the terminal is widened", async () => {
    const title = "A pull request title that fits when wide"
    const r = await mountBundle(title, 24)
    expect(r.captureCharFrame()).toContain("A pull request title…")
    r.resize(60, 20)
    await r.flush()
    expect(r.captureCharFrame()).toContain(title)
  })

  test("title is re-truncated when the terminal is narrowed", async () => {
    const title = "A pull request title that fits when wide"
    const r = await mountBundle(title, 60)
    expect(r.captureCharFrame()).toContain(title)
    r.resize(24, 20)
    await r.flush()
    const frame = r.captureCharFrame()
    expect(frame).toContain("A pull request title…")
    expect(frame).not.toContain("fits when wide")
  })

  test("renders the PR status icon", async () => {
    const r = await mountBundle("Short title")
    const row = r.captureCharFrame().split("\n").find((line) => line.includes("Short title")) ?? ""
    // Icon (or fallback bullet) precedes the title on the same row.
    expect(row.slice(0, row.indexOf("Short title")).trim().length).toBeGreaterThan(0)
  })
})
