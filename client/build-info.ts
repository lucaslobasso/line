// Build-time facts shared by vite.config.ts and vite.tizen.config.ts (injected as globals,
// see src/version.ts): the short git hash, or LINE_COMMIT (Docker builds have no .git), or "dev".

import { execSync } from 'node:child_process'

export function commitHash(): string {
  if (process.env.LINE_COMMIT) return process.env.LINE_COMMIT.slice(0, 7)
  try {
    return execSync('git rev-parse --short HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || 'dev'
  } catch (e) {
    return 'dev'
  }
}
