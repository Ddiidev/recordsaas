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
const baselineEditor = process.env.RECORDSAAS_PERF_BASELINE_EDITOR

try {
  await build({
    entryPoints: [path.join(root, 'scripts/verify-mcp-electron.mjs')],
    outfile: path.join(root, 'dist-electron/verify-mcp.mjs'),
    target: 'node22',
    platform: 'node',
    format: 'esm',
    bundle: true,
    external: ['electron', ...externalPackages],
    plugins: baselineEditor ? [{
      name: 'baseline-editor-window',
      setup(builder) {
        builder.onLoad({ filter: /[\\/]editor-window\.ts$/ }, async ({ path: file }) => ({
          contents: await fs.readFile(baselineEditor, 'utf8'),
          loader: 'ts',
          resolveDir: path.dirname(file),
        }))
      },
    }] : [],
    banner: {
      js: 'import { createRequire as createMcpVerifyRequire } from "node:module"; const require = createMcpVerifyRequire(import.meta.url);',
    },
  })
  const focusedPhases = ['typing-zoom', 'text-appearance', 'ui-performance'].filter(phase => process.argv.includes(`--${phase}`))
  const phases = focusedPhases.length ? focusedPhases : ['editor', 'restart']
  for (const phase of phases) {
    let rendererDist
    if (phase === 'ui-performance') {
      rendererDist = path.join(sandbox, 'performance-renderer')
      await fs.mkdir(rendererDist)
      for (const entry of ['assets', 'saving', 'recordsaas-appicon.png']) {
        await fs.cp(path.join(root, 'dist', entry), path.join(rendererDist, entry), { recursive: true })
      }
      const html = await fs.readFile(path.join(root, 'dist', 'index.html'), 'utf8')
      const commitCounter = `<script>
        window.reactCommits = 0;
        window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
          supportsFiber: true,
          inject: () => 1,
          onCommitFiberRoot: () => { window.reactCommits++; }
        };
      </script>`
      await fs.writeFile(path.join(rendererDist, 'index.html'), html.replace('<head>', '<head>' + commitCounter))
    }
    await new Promise((resolve, reject) => {
      const child = spawn(electron, [path.join(root, 'dist-electron/verify-mcp.mjs'), sandbox, phase], {
        cwd: root,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
        env: rendererDist ? {
          ...process.env,
          RECORDSAAS_RENDERER_DIST: rendererDist,
          RECORDSAAS_PERF_BASELINE: baselineEditor ? '1' : '0',
        } : process.env,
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
