import { Component, lazy, Suspense, useState, useEffect, type ReactNode } from 'react'
import { IconoirProvider } from 'iconoir-react'
import { useShallow } from 'zustand/react/shallow'
import { Button } from './components/ui/button'
import { RecorderPage } from './pages/RecorderPage'
import { useEditorStore } from './store/editorStore'

const EditorPage = lazy(() => import('./pages/EditorPage').then(({ EditorPage }) => ({ default: EditorPage })))
const RendererPage = lazy(() => import('./pages/RendererPage').then(({ RendererPage }) => ({ default: RendererPage })))

class EditorErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  render() {
    if (!this.state.failed) return this.props.children

    return (
      <main className="flex min-h-screen flex-col items-center justify-center gap-3 bg-background p-6 text-center text-foreground">
        <h1 className="text-xl font-semibold" role="alert">The editor could not load.</h1>
        <p className="text-sm text-muted-foreground">Reload the editor to try again. Unsaved changes may be lost.</p>
        <Button onClick={() => window.location.reload()}>Reload Editor</Button>
      </main>
    )
  }
}

function App() {
  const [route, setRoute] = useState(window.location.hash)
  const [systemPrefersDark, setSystemPrefersDark] = useState(
    () => window.matchMedia('(prefers-color-scheme: dark)').matches,
  )
  const { mode } = useEditorStore(
    useShallow((state) => ({
      mode: state.mode,
    })),
  )
  const { initializeSettings } = useEditorStore.getState()

  useEffect(() => {
    initializeSettings()
  }, [initializeSettings])

  useEffect(() => {
    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches)
    }

    mediaQuery.addEventListener('change', onChange)
    return () => {
      mediaQuery.removeEventListener('change', onChange)
    }
  }, [])

  const effectiveMode = mode === 'auto' ? (systemPrefersDark ? 'dark' : 'light') : mode

  useEffect(() => {
    const root = document.documentElement
    root.setAttribute('data-theme', 'ocean-blue')

    if (effectiveMode === 'dark') {
      root.classList.add('dark')
    } else {
      root.classList.remove('dark')
    }

    window.electronAPI.updateTitleBarOverlay(
      effectiveMode === 'dark'
        ? { color: '#1D2025', symbolColor: '#EEEEEE' }
        : { color: '#F9FAFB', symbolColor: '#333333' },
    )
  }, [effectiveMode])

  useEffect(() => {
    const handleHashChange = () => {
      setRoute(window.location.hash)
    }

    window.addEventListener('hashchange', handleHashChange)
    return () => {
      window.removeEventListener('hashchange', handleHashChange)
    }
  }, [])
  useEffect(() => {
    if (!window.location.hash) {
      window.location.hash = '#recorder'
    }
  }, [])

  let page = <RecorderPage />
  if (route.startsWith('#renderer')) {
    page = <Suspense fallback={null}><RendererPage /></Suspense>
  } else if (route.startsWith('#editor')) {
    page = (
      <EditorErrorBoundary>
        <Suspense fallback={
          <main className="grid min-h-screen place-items-center bg-background text-sm text-foreground">
            <p role="status">Loading editor…</p>
          </main>
        }>
          <EditorPage />
        </Suspense>
      </EditorErrorBoundary>
    )
  }

  return (
    <IconoirProvider iconProps={{ width: '1em', height: '1em', strokeWidth: 1.85 }}>
      {page}
    </IconoirProvider>
  )
}

export default App
