import assert from 'node:assert/strict'
import fs from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import electron from 'electron'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const sandbox = await fs.mkdtemp(path.join(os.tmpdir(), 'recordsaas-mcp-'))
const packageJson = JSON.parse(await fs.readFile(path.join(root, 'package.json'), 'utf8'))
const externalPackages = ['global-mouse-events', ...Object.keys(packageJson.optionalDependencies || {})]

try {
  await build({
    entryPoints: [path.join(root, 'scripts/verify-mcp-electron.mjs')],
    outfile: path.join(root, 'dist-electron/verify-mcp.mjs'),
    target: 'node22',
    platform: 'node',
    format: 'esm',
    bundle: true,
    external: ['electron', ...externalPackages],
    banner: {
      js: 'import { createRequire as createMcpVerifyRequire } from "node:module"; const require = createMcpVerifyRequire(import.meta.url);',
    },
    plugins: [
      {
        name: 'fixture-export-authorization',
        setup(build) {
          build.onLoad({ filter: /[\\/]auth-manager\.ts$/ }, async ({ path: sourcePath }) => {
            const source = await fs.readFile(sourcePath, 'utf8')
            const renamed = source.replace(
              'export async function authorizeDesktopExport(',
              'async function authorizeDesktopExportReal(',
            )
            assert.notEqual(renamed, source)
            return {
              loader: 'ts',
              contents: `${renamed}\nexport async function authorizeDesktopExport(selection: ExportSelectionRequest) {
              const fixtureMode = (globalThis as { __mcpFixtureAuthorization?: string }).__mcpFixtureAuthorization
              if (!fixtureMode) return authorizeDesktopExportReal(selection)
              if (fixtureMode === 'slow') await new Promise(resolve => setTimeout(resolve, 2000))
              return { approved: selection, exportToken: 'local-test-fixture' }
            }`,
            }
          })
        },
      },
    ],
  })
  for (const phase of ['editor', 'restart']) {
    await new Promise((resolve, reject) => {
      const child = spawn(electron, [path.join(root, 'dist-electron/verify-mcp.mjs'), sandbox, phase], {
        cwd: root,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      })
      let output = ''
      child.stdout.on('data', (chunk) => {
        output += chunk
      })
      child.stderr.on('data', (chunk) => {
        output += chunk
      })
      const timeout = setTimeout(() => {
        child.kill()
        reject(new Error(`MCP ${phase} timed out.\n${output.slice(-12000)}`))
      }, 180_000)
      child.on('error', reject)
      child.on('exit', (code) => {
        clearTimeout(timeout)
        if (code === 0) {
          console.log(
            output
              .split('\n')
              .filter((line) => line.includes('[verify-mcp]'))
              .join('\n'),
          )
          resolve()
        } else reject(new Error(`MCP ${phase} failed (${code}).\n${output.slice(-18000)}`))
      })
    })
  }
  console.log('[verify-mcp] All checks passed.')
} finally {
  await fs.rm(path.join(root, 'dist-electron/verify-mcp.mjs'), { force: true })
  assert.equal(path.dirname(sandbox), path.resolve(os.tmpdir()))
  assert.ok(path.basename(sandbox).startsWith('recordsaas-mcp-'))
  await fs.rm(sandbox, { recursive: true, force: true })
}
