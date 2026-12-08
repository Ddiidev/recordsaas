import { defineConfig } from 'vite'
import electron, { ElectronOptions } from 'vite-plugin-electron'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { nodePolyfills } from 'vite-plugin-node-polyfills'
import path from 'node:path'
import fs from 'node:fs'

const mediaPipeWasmFiles = [
  'vision_wasm_internal.js',
  'vision_wasm_internal.wasm',
  'vision_wasm_module_internal.js',
  'vision_wasm_module_internal.wasm',
]

const mediaPipeWasmPlugin = () => ({
  name: 'recordsaas-mediapipe-wasm',
  configureServer(server: { middlewares: { use: (path: string, handler: (req: any, res: any, next: () => void) => void) => void } }) {
    server.middlewares.use('/mediapipe/wasm', (request, response, next) => {
      const fileName = path.basename(request.url || '')
      if (!mediaPipeWasmFiles.includes(fileName)) return next()
      const filePath = path.join(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm', fileName)
      response.setHeader('Content-Type', fileName.endsWith('.wasm') ? 'application/wasm' : 'application/javascript')
      fs.createReadStream(filePath).pipe(response)
    })
  },
  generateBundle() {
    for (const fileName of mediaPipeWasmFiles) {
      this.emitFile({
        type: 'asset',
        fileName: 'mediapipe/wasm/' + fileName,
        source: fs.readFileSync(path.join(__dirname, 'node_modules/@mediapipe/tasks-vision/wasm', fileName)),
      })
    }
  },
})

const cjsPreload = (entry: string, fileName: string): ElectronOptions => ({
  vite: {
    build: {
      rollupOptions: {
        input: entry,
        output: {
          format: 'cjs',
          entryFileNames: fileName,
        },
      },
    },
  },
})

// https://vitejs.dev/config/
export default defineConfig({
  base: './',
  resolve: {
    alias: {
      '@icons': path.resolve(__dirname, 'src/components/ui/icons.tsx'),
    },
  },
  plugins: [
    tailwindcss(),
    react(),
    mediaPipeWasmPlugin(),
    electron([
      // Main process
      {
        entry: 'electron/main/index.ts',
      },
      // Renderer preload
      cjsPreload(path.join(__dirname, 'electron/preload.ts'), 'preload.cjs'),
      // Temporary windows preload
      cjsPreload(path.join(__dirname, 'electron/temp-preload.ts'), 'temp-preload.cjs'),
    ] as ElectronOptions[]),
    nodePolyfills(), // this is necessary to avoid "Buffer is not defined issue"
  ],
})
