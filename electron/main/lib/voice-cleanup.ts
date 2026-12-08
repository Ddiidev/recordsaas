export type VoiceCleanupPreset = 'off' | 'light' | 'medium'

export const getVoiceCleanupAudioFilter = (preset: VoiceCleanupPreset, reduceRumble: boolean): string => {
  const filters = [
    reduceRumble ? 'highpass=f=80' : '',
    preset === 'medium' ? 'afftdn=nr=18:nf=-45:tn=1' : preset === 'light' ? 'afftdn=nr=10:nf=-50:tn=1' : '',
  ].filter(Boolean)
  return filters.join(',')
}
