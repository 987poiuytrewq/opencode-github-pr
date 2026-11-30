import { describe, expect, test } from "bun:test"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { currentBranch, parseGitHubRemote, detectRepo } from "../../plugins/infra/git"
import { makeFakeRepo } from "../helpers/graphql-mock"

describe("parseGitHubRemote", () => {
  test("parses HTTPS url", () => {
    expect(parseGitHubRemote("https://github.com/foo/bar.git")).toEqual({
      owner: "foo",
      repo: "bar",
    })
  })

  test("parses SSH url", () => {
    const ssh = "git" + "@" + "github.com:foo/bar.git"
    expect(parseGitHubRemote(ssh)).toEqual({ owner: "foo", repo: "bar" })
  })

  test("strips .git suffix", () => {
    expect(parseGitHubRemote("https://github.com/foo/bar.git")).toEqual({
      owner: "foo",
      repo: "bar",
    })
  })

  test("returns null for non-github urls", () => {
    expect(parseGitHubRemote("https://gitlab.com/foo/bar")).toBeNull()
  })

  test("returns null for malformed input", () => {
    expect(parseGitHubRemote("not-a-url")).toBeNull()
  })
})

describe("detectRepo", () => {
  test("detects the bare common repo beside a linked worktree", () => {
    const root = mkdtempSync(join(tmpdir(), "pr-dash-bare-worktree-"))
    const worktree = join(root, "main")
    const commonGitDir = join(root, ".bare")
    const worktreeGitDir = join(commonGitDir, "worktrees", "main")
    mkdirSync(worktree, { recursive: true })
    mkdirSync(worktreeGitDir, { recursive: true })
    mkdirSync(join(commonGitDir, "objects"), { recursive: true })
    mkdirSync(join(commonGitDir, "refs"), { recursive: true })
    writeFileSync(join(worktree, ".git"), `gitdir: ${worktreeGitDir}\n`)
    writeFileSync(join(worktreeGitDir, "commondir"), "../..\n")
    writeFileSync(join(worktreeGitDir, "HEAD"), "ref: refs/heads/main\n")
    writeFileSync(join(commonGitDir, "HEAD"), "ref: refs/heads/main\n")
    writeFileSync(
      join(commonGitDir, "config"),
      `[core]\n\tbare = true\n[remote "origin"]\n\turl = git@github.com:foo/bar.git\n`,
    )

    try {
      expect(detectRepo(worktree)).toEqual({ owner: "foo", repo: "bar" })
      expect(currentBranch(worktree)).toBe("main")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("detects the bare repo from its parent directory", () => {
    const root = mkdtempSync(join(tmpdir(), "pr-dash-bare-parent-"))
    const commonGitDir = join(root, ".bare")
    mkdirSync(join(commonGitDir, "objects"), { recursive: true })
    mkdirSync(join(commonGitDir, "refs"), { recursive: true })
    writeFileSync(join(commonGitDir, "HEAD"), "ref: refs/heads/main\n")
    writeFileSync(
      join(commonGitDir, "config"),
      `[core]\n\tbare = true\n[remote "origin"]\n\turl = https://github.com/foo/bar.git\n`,
    )

    try {
      expect(detectRepo(root)).toEqual({ owner: "foo", repo: "bar" })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("reads .git/config and returns owner/repo", () => {
    const dir = makeFakeRepo("foo", "bar")
    try {
      expect(detectRepo(dir)).toEqual({ owner: "foo", repo: "bar" })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("finds the nearest repository from a nested directory", () => {
    const dir = makeFakeRepo("foo", "bar")
    const nested = join(dir, "src", "deep")
    mkdirSync(nested, { recursive: true })
    try {
      expect(detectRepo(nested)).toEqual({ owner: "foo", repo: "bar" })
      expect(currentBranch(nested)).toBe("main")
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("reads shared config and HEAD from a linked worktree", () => {
    const root = mkdtempSync(join(tmpdir(), "pr-dash-worktree-"))
    const worktree = join(root, "checkout")
    const commonGitDir = join(root, "repo.git")
    const worktreeGitDir = join(commonGitDir, "worktrees", "checkout")
    mkdirSync(worktree, { recursive: true })
    mkdirSync(worktreeGitDir, { recursive: true })
    writeFileSync(join(worktree, ".git"), `gitdir: ${worktreeGitDir}\n`)
    writeFileSync(join(worktreeGitDir, "commondir"), "../..\n")
    writeFileSync(
      join(commonGitDir, "config"),
      `[remote "origin"]\n\turl = git@github.com:foo/bar.git\n`,
    )
    writeFileSync(join(worktreeGitDir, "HEAD"), "ref: refs/heads/e2e-plugin-install\n")

    try {
      const nested = join(worktree, "src", "nested")
      mkdirSync(nested, { recursive: true })

      expect(detectRepo(nested)).toEqual({ owner: "foo", repo: "bar" })
      expect(currentBranch(nested)).toBe("e2e-plugin-install")
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  test("returns null for a detached HEAD", () => {
    const dir = makeFakeRepo("foo", "bar")
    try {
      writeFileSync(join(dir, ".git", "HEAD"), `${"a".repeat(40)}\n`)
      expect(currentBranch(dir)).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("returns null when no .git/config exists", () => {
    const dir = mkdtempSync(join(tmpdir(), "pr-dash-"))
    try {
      expect(detectRepo(dir)).toBeNull()
      expect(currentBranch(dir)).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test("returns null when no [remote origin] section", () => {
    const dir = mkdtempSync(join(tmpdir(), "pr-dash-"))
    try {
      expect(detectRepo(dir)).toBeNull()
      expect(currentBranch(dir)).toBeNull()
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
