import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const source = path.join(root, 'native', 'RecordSaaS.Caret', 'RecordSaaS.Caret.cpp')
const outputDir = path.join(root, 'binaries', 'windows')
const output = path.join(outputDir, 'recordsaas-text-caret.exe')

if (process.platform !== 'win32') {
  console.log('[build:caret] Windows-only helper skipped on this platform.')
  process.exit(0)
}

mkdirSync(outputDir, { recursive: true })
const vswhere = path.join(process.env['ProgramFiles(x86)'] || 'C:/Program Files (x86)',
  'Microsoft Visual Studio', 'Installer', 'vswhere.exe')
const installationPath = execFileSync(vswhere, [
  '-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath',
], { encoding: 'utf8' }).trim()
if (!installationPath) throw new Error('Install the Visual Studio C++ x64 build tools to build the Windows caret helper.')
const vcvars = path.join(installationPath, 'VC', 'Auxiliary', 'Build', 'vcvars64.bat')
const buildDir = mkdtempSync(path.join(os.tmpdir(), 'recordsaas-caret-build-'))
const buildScript = path.join(buildDir, 'build.cmd')
try {
  writeFileSync(buildScript, [
    '@echo off',
    'call "' + vcvars + '"',
    'if errorlevel 1 exit /b %errorlevel%',
    'cl /nologo /std:c++17 /EHsc /W4 /O2 /MT "' + source +
      '" ole32.lib oleaut32.lib user32.lib uiautomationcore.lib /Fe:"' + output + '"',
    '',
  ].join('\r\n'), 'utf8')
  execFileSync('cmd.exe', ['/d', '/c', 'build.cmd'], { cwd: buildDir, stdio: 'inherit', windowsHide: true })
} finally {
  rmSync(buildDir, { recursive: true, force: true })
}
console.log(`[build:caret] Built ${output}`)
