import { useMemo } from 'react'
import { useEditorStore } from '../../../store/editorStore'
import { ColorPicker } from '../../ui/color-picker'
import { Slider } from '../../ui/slider'
import { Collapse } from '../../ui/collapse'
import { rgbaToHexAlpha, hexToRgb } from '../../../lib/utils'
import { BoxPadding, Shadow, BorderAll, ZoomIn } from '@icons'
import { DEFAULTS } from '../../../lib/constants'
import type { FrameStyles } from '../../../types'

type FrameEffectsUpdate = Pick<
  FrameStyles,
  | 'padding'
  | 'borderRadius'
  | 'shadowBlur'
  | 'shadowOffsetX'
  | 'shadowOffsetY'
  | 'shadowColor'
  | 'borderWidth'
  | 'borderColor'
  | 'portraitScreenZoom'
  | 'portraitScreenPanX'
  | 'portraitScreenPanY'
>

interface FrameEffectsSettingsProps {
  frameStyles?: FrameStyles
  onUpdateFrameStyle?: (updates: Partial<FrameEffectsUpdate>) => void
}

export function FrameEffectsSettings({
  frameStyles: providedFrameStyles,
  onUpdateFrameStyle,
}: FrameEffectsSettingsProps) {
  const { frameStyles: storeFrameStyles, updateFrameStyle: updateStoreFrameStyle } = useEditorStore()
  const aspectRatio = useEditorStore((state) => state.aspectRatio)
  const frameStyles = providedFrameStyles ?? storeFrameStyles
  const updateFrameStyle = onUpdateFrameStyle ?? updateStoreFrameStyle

  const handleStyleChange = (name: keyof FrameEffectsUpdate, value: string | number) => {
    updateFrameStyle({
      [name]: typeof value === 'string' ? Number.parseFloat(value) || 0 : value,
    })
  }

  const { hex: shadowHex, alpha: shadowAlpha } = useMemo(
    () => rgbaToHexAlpha(frameStyles.shadowColor),
    [frameStyles.shadowColor],
  )

  const { hex: borderHex, alpha: borderAlpha } = useMemo(
    () => rgbaToHexAlpha(frameStyles.borderColor),
    [frameStyles.borderColor],
  )

  const handleShadowColorChange = (newHex: string) => {
    const rgb = hexToRgb(newHex)
    if (rgb) {
      const newRgbaColor = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${shadowAlpha})`
      updateFrameStyle({ shadowColor: newRgbaColor })
    }
  }

  const handleShadowOpacityChange = (newAlpha: number) => {
    const rgb = hexToRgb(shadowHex)
    if (rgb) {
      const newRgbaColor = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${newAlpha})`
      updateFrameStyle({ shadowColor: newRgbaColor })
    }
  }

  const handleBorderColorChange = (newHex: string) => {
    const rgb = hexToRgb(newHex)
    if (rgb) {
      const newRgbaColor = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${borderAlpha})`
      updateFrameStyle({ borderColor: newRgbaColor })
    }
  }

  const handleBorderOpacityChange = (newAlpha: number) => {
    const rgb = hexToRgb(borderHex)
    if (rgb) {
      const newRgbaColor = `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${newAlpha})`
      updateFrameStyle({ borderColor: newRgbaColor })
    }
  }

  // --- Reset Handlers ---
  const handleResetPadding = () => {
    updateFrameStyle({ padding: DEFAULTS.FRAME.PADDING.defaultValue })
  }

  const handleResetShadow = () => {
    updateFrameStyle({
      shadowBlur: DEFAULTS.FRAME.SHADOW.BLUR.defaultValue,
      shadowOffsetX: DEFAULTS.FRAME.SHADOW.OFFSET_X.defaultValue,
      shadowOffsetY: DEFAULTS.FRAME.SHADOW.OFFSET_Y.defaultValue,
      shadowColor: DEFAULTS.FRAME.SHADOW.DEFAULT_COLOR_RGBA,
    })
  }

  const handleResetBorder = () => {
    updateFrameStyle({
      borderRadius: DEFAULTS.FRAME.RADIUS.defaultValue,
      borderWidth: DEFAULTS.FRAME.BORDER.WIDTH.defaultValue,
      borderColor: DEFAULTS.FRAME.BORDER.DEFAULT_COLOR_RGBA,
    })
  }

  return (
    <div className="space-y-4">
      {/* Padding Section */}
      <Collapse
        title="Padding"
        description="Space around your video content"
        icon={<BoxPadding />}
        defaultOpen={true}
        onReset={handleResetPadding}
      >
        <div className="space-y-3">
          <label className="flex items-center justify-between text-sm text-muted-foreground">
            <span>Padding</span>
            <span className="text-xs font-semibold text-primary tabular-nums">{frameStyles.padding}%</span>
          </label>
          <Slider
            min={DEFAULTS.FRAME.PADDING.min}
            max={DEFAULTS.FRAME.PADDING.max}
            step={DEFAULTS.FRAME.PADDING.step}
            value={frameStyles.padding}
            onChange={(value) => handleStyleChange('padding', value)}
          />
        </div>
      </Collapse>

      {aspectRatio === '9:16' && (
        <Collapse
          title="Portrait screen"
          description="Scale and position the main screen in vertical video"
          icon={<ZoomIn className="h-4 w-4" />}
          defaultOpen={false}
          onReset={() => updateFrameStyle({ portraitScreenZoom: 1, portraitScreenPanX: 0, portraitScreenPanY: 0 })}
        >
          <div className="space-y-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Zoom</span>
                <span className="text-xs font-semibold text-primary tabular-nums">
                  {(frameStyles.portraitScreenZoom ?? 1).toFixed(1)}×
                </span>
              </div>
              <Slider
                min={1}
                max={3}
                step={0.1}
                value={frameStyles.portraitScreenZoom ?? 1}
                onChange={(value) => updateFrameStyle({ portraitScreenZoom: value })}
              />
            </div>
            {(['portraitScreenPanX', 'portraitScreenPanY'] as const).map((field) => {
              const value = frameStyles[field] ?? 0
              return (
                <div key={field} className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-sm text-muted-foreground">{field.endsWith('PanX') ? 'Pan X' : 'Pan Y'}</span>
                    <span className="text-xs font-semibold text-primary tabular-nums">
                      {Math.round(value * 100)}%
                    </span>
                  </div>
                  <Slider
                    min={-0.5}
                    max={0.5}
                    step={0.01}
                    value={value}
                    onChange={(nextValue) => updateFrameStyle({ [field]: nextValue })}
                  />
                </div>
              )
            })}
          </div>
        </Collapse>
      )}

      {/* Shadow Section */}
      <Collapse
        title="Shadow"
        description="Add depth with drop shadows"
        icon={<Shadow />}
        defaultOpen={true}
        onReset={handleResetShadow}
      >
        <div className="space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Blur</span>
              <span className="text-xs font-semibold text-primary tabular-nums">{frameStyles.shadowBlur}px</span>
            </div>
            <Slider
              min={DEFAULTS.FRAME.SHADOW.BLUR.min}
              max={DEFAULTS.FRAME.SHADOW.BLUR.max}
              step={DEFAULTS.FRAME.SHADOW.BLUR.step}
              value={frameStyles.shadowBlur}
              onChange={(v) => handleStyleChange('shadowBlur', v)}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Offset X</span>
                <span className="text-xs font-semibold text-primary tabular-nums">{frameStyles.shadowOffsetX}px</span>
              </div>
              <Slider
                min={DEFAULTS.FRAME.SHADOW.OFFSET_X.min}
                max={DEFAULTS.FRAME.SHADOW.OFFSET_X.max}
                step={DEFAULTS.FRAME.SHADOW.OFFSET_X.step}
                value={frameStyles.shadowOffsetX}
                onChange={(v) => handleStyleChange('shadowOffsetX', v)}
              />
            </div>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Offset Y</span>
                <span className="text-xs font-semibold text-primary tabular-nums">{frameStyles.shadowOffsetY}px</span>
              </div>
              <Slider
                min={DEFAULTS.FRAME.SHADOW.OFFSET_Y.min}
                max={DEFAULTS.FRAME.SHADOW.OFFSET_Y.max}
                step={DEFAULTS.FRAME.SHADOW.OFFSET_Y.step}
                value={frameStyles.shadowOffsetY}
                onChange={(v) => handleStyleChange('shadowOffsetY', v)}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <ColorPicker label="Color" value={shadowHex} onChange={handleShadowColorChange} />
            </div>
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Opacity</span>
                <span className="text-xs font-semibold text-primary tabular-nums">
                  {Math.round(shadowAlpha * 100)}%
                </span>
              </div>
              <Slider
                min={DEFAULTS.FRAME.SHADOW.OPACITY.min}
                max={DEFAULTS.FRAME.SHADOW.OPACITY.max}
                step={DEFAULTS.FRAME.SHADOW.OPACITY.step}
                value={shadowAlpha}
                onChange={handleShadowOpacityChange}
              />
            </div>
          </div>
        </div>
      </Collapse>

      {/* Border Section */}
      <Collapse
        title="Border"
        description="Frame your video with a border"
        icon={<BorderAll />}
        defaultOpen={false}
        onReset={handleResetBorder}
      >
        <div className="space-y-4">
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Radius</span>
              <span className="text-xs font-semibold text-primary tabular-nums">{frameStyles.borderRadius}px</span>
            </div>

            <Slider
              min={DEFAULTS.FRAME.RADIUS.min}
              max={DEFAULTS.FRAME.RADIUS.max}
              step={DEFAULTS.FRAME.RADIUS.step}
              value={frameStyles.borderRadius}
              onChange={(value) => handleStyleChange('borderRadius', value)}
            />
          </div>
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Thickness</span>
              <span className="text-xs font-semibold text-primary tabular-nums">{frameStyles.borderWidth}px</span>
            </div>
            <Slider
              min={DEFAULTS.FRAME.BORDER.WIDTH.min}
              max={DEFAULTS.FRAME.BORDER.WIDTH.max}
              step={DEFAULTS.FRAME.BORDER.WIDTH.step}
              value={frameStyles.borderWidth}
              onChange={(v) => handleStyleChange('borderWidth', v)}
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <ColorPicker label="Color" value={borderHex} onChange={handleBorderColorChange} />
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-sm text-muted-foreground">Opacity</span>
                <span className="text-xs font-semibold text-primary tabular-nums">
                  {Math.round(borderAlpha * 100)}%
                </span>
              </div>
              <Slider
                min={DEFAULTS.FRAME.BORDER.OPACITY.min}
                max={DEFAULTS.FRAME.BORDER.OPACITY.max}
                step={DEFAULTS.FRAME.BORDER.OPACITY.step}
                value={borderAlpha}
                onChange={handleBorderOpacityChange}
              />
            </div>
          </div>
        </div>
      </Collapse>
    </div>
  )
}
