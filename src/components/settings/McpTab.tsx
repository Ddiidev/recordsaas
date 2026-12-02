import { useCallback, useEffect, useState } from 'react'
import { Button } from '../ui/button'
import type { McpServerStatus } from '../../types/mcp'

const endpointFor = (port: number) => `http://127.0.0.1:${port}/mcp`

export function McpTab() {
  const [status, setStatus] = useState<McpServerStatus>({ enabled: false, port: 32123, running: false, endpoint: null })
  const [portValue, setPortValue] = useState('32123')
  const [error, setError] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const [saving, setSaving] = useState(false)

  const applySettings = useCallback(async (settings: { enabled?: boolean; port?: number }) => {
    setSaving(true)
    setError(null)
    try {
      const next = await window.electronAPI.setMcpSettings(settings)
      setStatus(next)
      setPortValue(String(next.port))
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setSaving(false)
    }
  }, [])

  useEffect(() => {
    let mounted = true
    window.electronAPI
      .getMcpServerStatus()
      .then((next) => {
        if (!mounted) return
        setStatus(next)
        setPortValue(String(next.port))
      })
      .catch((cause: unknown) => {
        if (mounted) setError(cause instanceof Error ? cause.message : String(cause))
      })
    const unsubscribe = window.electronAPI.onMcpStatusChanged((next) => {
      setStatus(next)
      setPortValue(String(next.port))
    })
    return () => {
      mounted = false
      unsubscribe()
    }
  }, [])

  const savePort = () => {
    if (!/^\d+$/.test(portValue)) {
      setError('Port must be an integer from 1024 to 65535.')
      setPortValue(String(status.port))
      return
    }
    const port = Number(portValue)
    if (port < 1024 || port > 65535) {
      setError('Port must be an integer from 1024 to 65535.')
      setPortValue(String(status.port))
      return
    }
    if (port !== status.port) void applySettings({ port })
  }

  const endpoint = endpointFor(status.port)
  const copyEndpoint = async () => {
    try {
      await navigator.clipboard.writeText(endpoint)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1400)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not copy the MCP URL.')
    }
  }

  return (
    <section className="mx-auto max-w-3xl space-y-6 p-8">
      <div>
        <h3 className="text-xl font-semibold text-foreground">Model Context Protocol</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Controle o editor localmente por ferramentas MCP, sem login ou token.
        </p>
      </div>

      <div className="rounded-lg border border-border bg-background p-5">
        <div className="flex items-center justify-between gap-6">
          <div>
            <p className="font-medium text-foreground">Servidor local</p>
            <p className="mt-1 text-sm text-muted-foreground">Disponível somente neste computador em 127.0.0.1.</p>
          </div>
          <label className="flex shrink-0 items-center gap-3 text-sm font-medium text-foreground">
            <span>{status.enabled ? 'Ativado' : 'Desativado'}</span>
            <input
              aria-label="Ativar servidor MCP local"
              type="checkbox"
              checked={status.enabled}
              disabled={saving}
              onChange={(event) => void applySettings({ enabled: event.currentTarget.checked })}
              className="h-4 w-4 accent-primary"
            />
          </label>
        </div>
        <div className="mt-5 flex flex-wrap items-end gap-4">
          <label className="w-36 space-y-1.5 text-sm">
            <span className="font-medium text-foreground">Porta</span>
            <input
              aria-label="Porta MCP"
              inputMode="numeric"
              value={portValue}
              onChange={(event) => setPortValue(event.currentTarget.value)}
              onBlur={savePort}
              onKeyDown={(event) => {
                if (event.key === 'Enter') {
                  savePort()
                  event.currentTarget.blur()
                }
              }}
              className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <div className="min-w-0 flex-1 space-y-1.5 text-sm">
            <span className="font-medium text-foreground">URL do endpoint</span>
            <code className="block truncate rounded-md bg-muted px-3 py-2 text-foreground">{endpoint}</code>
          </div>
          <Button type="button" variant="secondary" onClick={() => void copyEndpoint()}>
            {copied ? 'Copiado' : 'Copiar URL'}
          </Button>
        </div>
      </div>

      <div className="flex items-center gap-3 text-sm">
        <span className={`h-2.5 w-2.5 rounded-full ${status.running ? 'bg-green-500' : 'bg-muted-foreground/50'}`} />
        <span className="font-medium text-foreground">
          {status.running ? 'Servidor em execução' : status.enabled ? 'Servidor indisponível' : 'Servidor desligado'}
        </span>
        {saving && <span className="text-muted-foreground">Aplicando configuração…</span>}
      </div>
      {(error || status.error) && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {error || status.error}
        </p>
      )}

      <div className="space-y-2 text-sm text-muted-foreground">
        <p>Configuração persistida: MCP desligado por padrão, porta 32123. Alterações entram em vigor imediatamente.</p>
        <p>
          O servidor expõe quatro ferramentas: <code>editor_help</code>, <code>editor_state</code>,{' '}
          <code>editor_command</code> e <code>editor_preview</code>.
        </p>
      </div>
    </section>
  )
}
