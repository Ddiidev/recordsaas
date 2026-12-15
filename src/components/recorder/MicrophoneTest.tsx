import { useEffect, useState } from 'react'
import { Microphone, Square } from '@icons'
import { Button } from '../ui/button'
import { SimpleTooltip } from '../ui/tooltip'

const normalizedLabel = (label: string) => label.trim().toLocaleLowerCase()

export function MicrophoneTest({ deviceId, label, disabled, testing, onTestingChange }: {
  deviceId: string
  label?: string
  disabled: boolean
  testing: boolean
  onTestingChange: (testing: boolean) => void
}) {
  const [level, setLevel] = useState(0)
  const [error, setError] = useState('')

  useEffect(() => {
    onTestingChange(false)
    setLevel(0)
    setError('')
  }, [deviceId, disabled, onTestingChange])

  useEffect(() => {
    if (!testing || disabled || !label) return
    let active = true
    let stream: MediaStream | undefined
    let audio: AudioContext | undefined
    let interval = 0
    const stopTracks = () => stream?.getTracks().forEach((track) => track.stop())

    async function start() {
      try {
        const permission = await navigator.mediaDevices.getUserMedia({ audio: true })
        permission.getTracks().forEach((track) => track.stop())
        if (!active) return

        const devices = await navigator.mediaDevices.enumerateDevices()
        const inputs = devices.filter((device) => device.kind === 'audioinput')
        const byLabel = inputs.filter((device) => !['default', 'communications'].includes(device.deviceId)
          && normalizedLabel(device.label) === normalizedLabel(label ?? ''))
        const selected = inputs.find((device) => device.deviceId === deviceId) ?? (byLabel.length === 1 ? byLabel[0] : undefined)
        if (!selected) throw new Error('The selected microphone could not be matched to a preview input.')
        if (!active) return

        stream = await navigator.mediaDevices.getUserMedia({ audio: { deviceId: { exact: selected.deviceId } } })
        if (!active) {
          stopTracks()
          return
        }
        audio = new AudioContext()
        const analyzer = audio.createAnalyser()
        audio.createMediaStreamSource(stream).connect(analyzer)
        const samples = new Float32Array(analyzer.fftSize)
        await audio.resume()
        if (!active) return
        interval = window.setInterval(() => {
          analyzer.getFloatTimeDomainData(samples)
          const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length)
          const decibels = 20 * Math.log10(Math.max(rms, 0.0001))
          setLevel(Math.max(0, Math.min(100, Math.round((decibels + 60) * 100 / 60))))
        }, 80)
      } catch (failure) {
        if (!active) return
        setError(failure instanceof Error ? failure.message : 'The microphone test could not start.')
        onTestingChange(false)
      }
    }
    void start()
    return () => {
      active = false
      window.clearInterval(interval)
      stopTracks()
      void audio?.close().catch(() => undefined)
    }
  }, [deviceId, disabled, label, testing, onTestingChange])

  if (!label || disabled) return null
  return (
    <>
      <SimpleTooltip content={testing ? 'Stop the microphone test' : 'Check the input level of the selected microphone'}>
        <Button
          size="icon"
          variant="toolbar"
          className="icon-hover h-8 w-8 shrink-0"
          aria-label={testing ? 'Stop microphone test' : 'Test microphone'}
          aria-pressed={testing}
          onClick={() => {
            setError('')
            setLevel(0)
            onTestingChange(!testing)
          }}
        >
          {testing ? <Square className="h-4 w-4" /> : <Microphone className="h-4 w-4" />}
        </Button>
      </SimpleTooltip>
      {testing && (
        <div role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={100} aria-valuenow={level}
          className="col-start-1 h-1.5 w-full overflow-hidden rounded-full border border-border/50 bg-muted">
          <div className="h-full rounded-full bg-primary" style={{ width: `${level}%` }} />
        </div>
      )}
      {error && <p className="col-span-2 text-xs text-destructive" role="status">{error}</p>}
    </>
  )
}
