import { lazy, Suspense, useState, useEffect } from 'react'
import { IconoirProvider } from 'iconoir-react'
import { useShallow } from 'zustand/react/shallow'
import { RecorderPage } from './pages/RecorderPage'
import { useEditorStore } from './store/editorStore'

const EditorPage = lazy(() => import('./pages/EditorPage').then(({ EditorPage }) => ({ default: EditorPage })))
const RendererPage = lazy(() => import('./pages/RendererPage').then(({ RendererPage }) => ({ default: RendererPage })))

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

  const Page = route.startsWith('#renderer') ? RendererPage : route.startsWith('#editor') ? EditorPage : RecorderPage

  return (
    <IconoirProvider iconProps={{ width: '1em', height: '1em', strokeWidth: 1.85 }}>
      <Suspense fallback={null}>
        <Page />
      </Suspense>
    </IconoirProvider>
  )
}

export default App
