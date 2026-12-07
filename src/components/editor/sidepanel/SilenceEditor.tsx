import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Loader2, Scissors, Search, Volume3 } from '@icons'
import { useEditorStore } from '../../../store/editorStore'
import { analyzeSilence, defaultSilenceSettings } from '../../../lib/silence-edit'
import { formatTime } from '../../../lib/utils'
import { Button } from '../../ui/button'
import { Collapse } from '../../ui/collapse'
import { Input } from '../../ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '../../ui/select'
import { Switch } from '../../ui/switch'

export function SilenceEditor() {
  const { canUseMicrophone, canUseComputerAudio } = useEditorStore(useShallow((state) => ({
    canUseMicrophone: !!state.audioPath && !state.assetTimelineEditing,
    canUseComputerAudio: !!state.systemAudioPath && !state.assetTimelineEditing,
  })))
  const [settings, setSettings] = useState(defaultSilenceSettings)
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof analyzeSilence>> | null>(null)
  const [selected, setSelected] = useState<number[]>([])
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const source = canUseMicrophone && canUseComputerAudio ? settings.source : canUseMicrophone ? 'recording' : 'systemAudio'
  if (!canUseMicrophone && !canUseComputerAudio) return null

  const fields = [
    { key: 'thresholdDb', label: 'Threshold (dB)', min: -80, max: -10, step: 1 },
    { key: 'minimumSilenceSeconds', label: 'Minimum silence (s)', min: 0.1, max: 30, step: 0.1 },
    { key: 'paddingSeconds', label: 'Keep at each edge (s)', min: 0, max: 1, step: 0.01 },
  ] as const
  const valid = fields.every(({ key, min, max }) => settings[key] >= min && settings[key] <= max)

  async function analyze() {
    setPending(true)
    setPreview(null)
    setMessage('')
    try {
      const result = await analyzeSilence({ ...settings, source })
      setPreview(result)
      setSelected(result.ranges.map((_, index) => index))
      if (!result.ranges.length) setMessage('No new cuts found with these settings.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setPending(false)
    }
  }

  const apply = () => {
    if (!preview) return
    try {
      const cuts = preview.apply(selected.map((index) => preview.ranges[index]))
      setPreview(null)
      setMessage(`${cuts.length} silence cuts added. Undo restores them together.`)
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error))
    }
  }

  return (
    <Collapse title="Remove silence" icon={<Volume3 className="h-4 w-4" />} defaultOpen={false}>
      <div className="space-y-3">
        <div className="space-y-1.5">
          <p className="text-sm font-medium text-foreground">Audio source</p>
          <Select value={source} disabled={pending}
            onValueChange={(value: typeof source) => {
              setSettings({ ...settings, source: value })
              setPreview(null)
            }}>
            <SelectTrigger variant="minimal" aria-label="Audio source">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {canUseMicrophone && <SelectItem value="recording">Recorded microphone</SelectItem>}
              {canUseComputerAudio && <SelectItem value="systemAudio">Computer audio</SelectItem>}
            </SelectContent>
          </Select>
        </div>
        {fields.map(({ key, label, ...limits }) => (
          <label key={key} className="flex items-center justify-between gap-3 text-sm font-medium text-foreground">
            {label}
            <Input type="number" className="h-9 w-24 tabular-nums" {...limits} value={settings[key]} disabled={pending}
              onChange={(event) => {
                setSettings({ ...settings, [key]: event.target.valueAsNumber })
                setPreview(null)
              }} />
          </label>
        ))}
        <Button variant="outline" className="w-full gap-2" onClick={() => void analyze()} disabled={pending || !valid}>
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
          {pending ? 'Analyzing…' : 'Analyze silence'}
        </Button>
        {preview && preview.ranges.length > 0 && (
          <>
            <p className="text-xs text-muted-foreground">{preview.ranges.length} proposed cuts · {formatTime(preview.removableSeconds, true)}</p>
            <ul className="max-h-44 divide-y divide-border overflow-y-auto rounded-md border border-border">
              {preview.ranges.map(({ start, end }, index) => (
                <li key={start} className="flex items-center justify-between gap-2 px-2 py-1">
                  <Button size="sm" variant="ghost" className="tabular-nums"
                    onClick={() => useEditorStore.getState().setCurrentTime(start)}>
                    {formatTime(start, true)} – {formatTime(end, true)}
                  </Button>
                  <Switch aria-label={`Keep cut from ${formatTime(start, true)} to ${formatTime(end, true)}`}
                    checked={selected.includes(index)} onCheckedChange={(checked) => {
                      setSelected((previous) => checked ? [...previous, index] : previous.filter((item) => item !== index))
                    }} />
                </li>
              ))}
            </ul>
            <Button className="w-full gap-2" disabled={!selected.length} onClick={apply}>
              <Scissors className="h-4 w-4" /> Apply {selected.length} cuts
            </Button>
          </>
        )}
        {message && <p className="text-xs text-muted-foreground" role="status">{message}</p>}
      </div>
    </Collapse>
  )
}
