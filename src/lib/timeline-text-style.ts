import type { TextRegion, TextRegionAppearance } from '../types'

export const TEXT_FONTS = {
  system: 'system-ui, sans-serif',
  arial: 'Arial, "Liberation Sans", sans-serif',
  georgia: 'Georgia, "Liberation Serif", serif',
  courier: '"Courier New", "Liberation Mono", monospace',
} as const

export const TEXT_WEIGHTS = { regular: 400, semibold: 600, bold: 700 } as const
export const TEXT_ENTRANCES = ['none', 'fade', 'slide', 'pop', 'typewriter', 'bounce', 'spin'] as const
export const TEXT_EXITS = ['none', 'fade', 'slide', 'pop', 'spin', 'shrink'] as const
export const TEXT_LOOPS = ['none', 'pulse', 'float', 'shake', 'swing'] as const
export const TEXT_EFFECT_MIN = 0.1
export const TEXT_EFFECT_MAX = 5
export const TEXT_SIZE_MIN = 8
export const TEXT_SIZE_MAX = 160
export const TEXT_OUTLINE_MAX = 12
export const TEXT_RADIUS_MAX = 100
export const TEXT_BACKGROUND = '#0f172a'
const LEGACY_BACKGROUND = 'rgba(15, 23, 42, 0.82)'

export const TEXT_APPEARANCE_DEFAULTS = {
  fontFamily: 'system',
  fontWeight: 'semibold',
  italic: false,
  alignment: 'center',
  opacity: 1,
  outlineColor: '#000000',
  outlineWidth: 0,
  backgroundOpacity: 0.82,
  cornerRadius: 45,
  showLeader: true,
  enterAnimation: 'none',
  exitAnimation: 'none',
  loopAnimation: 'none',
  enterDuration: 0.4,
  exitDuration: 0.4,
  loopDuration: 1.5,
} as const satisfies Required<TextRegionAppearance>

export function getTextAppearance(region: TextRegion) {
  const legacyBackground = region.backgroundColor === LEGACY_BACKGROUND
  const backgroundColor = legacyBackground ? TEXT_BACKGROUND : region.backgroundColor
  const backgroundOpacity = region.backgroundOpacity ?? (legacyBackground ? TEXT_APPEARANCE_DEFAULTS.backgroundOpacity : 1)
  return { ...TEXT_APPEARANCE_DEFAULTS, ...region, backgroundColor, backgroundOpacity }
}
