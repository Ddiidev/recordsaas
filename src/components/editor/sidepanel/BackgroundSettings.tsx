// Settings panel for video background (wallpaper, color, gradient, image)
import { useState, useEffect } from 'react'
import { useEditorStore } from '../../../store/editorStore'
import { cn } from '../../../lib/utils'
import { WALLPAPERS } from '../../../lib/constants'
import { Photo, Check, CloudUpload, X, Plus } from '@icons'
import { PaintBrushIcon } from '../../ui/icons'
import { ControlGroup } from './ControlGroup'
import { Button } from '../../ui/button'
import { ColorPickerRoundedRect } from '../../ui/color-picker'
import { toMediaUrl } from '../../../lib/media-url'
import type { Background } from '../../../types'

type BackgroundTab = 'color' | 'gradient' | 'image' | 'wallpaper'

type BackgroundUpdate = (updates: Partial<Background>) => void

// --- Sub-components for each tab ---

const WallpaperSelector = ({
  background,
  updateBackground,
}: {
  background: Background
  updateBackground: BackgroundUpdate
}) => {
  return (
    <div className="grid grid-cols-6 gap-2">
      {WALLPAPERS.slice(0, 18).map((wallpaper, index) => (
        <button
          key={`${wallpaper.thumbnailUrl}-${index}`}
          onClick={() =>
            updateBackground({ type: 'wallpaper', thumbnailUrl: wallpaper.thumbnailUrl, imageUrl: wallpaper.imageUrl })
          }
          className={cn(
            'relative aspect-square rounded-lg overflow-hidden border-2 transition-all duration-200 hover:scale-105',
            background.thumbnailUrl === wallpaper.thumbnailUrl
              ? 'border-primary ring-2 ring-primary/20 scale-105'
              : 'border-sidebar-border hover:border-primary/50',
          )}
        >
          <img
            src={wallpaper.thumbnailUrl || '/placeholder.svg'}
            alt={`Wallpaper ${index + 1}`}
            className="w-full h-full object-cover"
          />
          {background.thumbnailUrl === wallpaper.thumbnailUrl && (
            <div className="absolute inset-0 bg-primary/10 flex items-center justify-center backdrop-blur-[1px]">
              <div className="w-5 h-5 bg-primary rounded-full flex items-center justify-center shadow-sm">
                <Check className="w-3 h-3 text-primary-foreground" />
              </div>
            </div>
          )}
        </button>
      ))}
    </div>
  )
}

const COLOR_PRESETS = [
  '#7c3aed',
  '#3b82f6',
  '#10b981',
  '#ef4444',
  '#f97316',
  '#ec4899',
  '#8b5cf6',
  '#14b8a6',
  '#eab308',
  '#6366f1',
  '#6b7280',
  '#000000',
  '#ffffff',
  '#f43f5e',
  '#22c55e',
  '#0ea5e9',
  '#d946ef',
]

const ColorSelector = ({
  background,
  updateBackground,
}: {
  background: Background
  updateBackground: BackgroundUpdate
}) => {
  return (
    <div className="grid grid-cols-6 gap-2">
      {COLOR_PRESETS.map((color) => (
        <button
          key={color}
          onClick={() => updateBackground({ type: 'color', color })}
          className={cn(
            'w-full aspect-square rounded-lg border-2 transition-all duration-200 hover:scale-105',
            background.color === color
              ? 'border-primary ring-2 ring-primary/20 scale-105'
              : 'border-sidebar-border hover:border-primary/50',
          )}
          style={{ backgroundColor: color }}
          title={color}
        >
          {background.color === color && (
            <div className="w-full h-full flex items-center justify-center">
              <div className="w-5 h-5 bg-white/90 rounded-full flex items-center justify-center shadow-sm">
                <Check className="w-3 h-3 text-gray-800" />
              </div>
            </div>
          )}
        </button>
      ))}
      <label
        className={cn(
          'relative w-full aspect-square rounded-lg border-2 cursor-pointer transition-all duration-200 hover:scale-105',
          'border-sidebar-border hover:border-primary/50',
        )}
        title="Custom Color"
      >
        <input
          type="color"
          value={background.color || '#ffffff'}
          onChange={(e) => updateBackground({ type: 'color', color: e.target.value })}
          className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        />
        <div
          className="absolute inset-0 w-full h-full rounded-lg"
          style={{
            background:
              'conic-gradient(from 90deg at 50% 50%, #ef4444 0%, #eab308 25%, #10b981 50%, #3b82f6 75%, #7c3aed 100%)',
            opacity: 0.9,
          }}
        />
        <div className="absolute inset-0 flex items-center justify-center bg-black/10 rounded-lg">
          <Plus className="w-4 h-4 text-white/90 drop-shadow-sm" />
        </div>
      </label>
    </div>
  )
}

const GRADIENT_PRESETS = [
  { name: 'Top to Bottom', direction: 'to bottom' },
  { name: 'Bottom to Top', direction: 'to top' },
  { name: 'Left to Right', direction: 'to right' },
  { name: 'Right to Left', direction: 'to left' },
  { name: 'Top-Left to Bottom-Right', direction: 'to bottom right' },
  { name: 'Bottom-Right to Top-Left', direction: 'to top left' },
  { name: 'Top-Right to Bottom-Left', direction: 'to bottom left' },
  { name: 'Bottom-Left to Top-Right', direction: 'to top right' },
  { name: 'Center Out', direction: 'circle-out' },
  { name: 'Center In', direction: 'circle-in' },
]

const GradientSelector = ({
  background,
  updateBackground,
}: {
  background: Background
  updateBackground: BackgroundUpdate
}) => {
  const [localGradient, setLocalGradient] = useState({
    start: background.gradientStart || '#6366f1',
    end: background.gradientEnd || '#9ca9ff',
  })

  useEffect(() => {
    if (background.type === 'gradient') {
      setLocalGradient({
        start: background.gradientStart || '#6366f1',
        end: background.gradientEnd || '#9ca9ff',
      })
    }
  }, [background.gradientStart, background.gradientEnd, background.type])

  const handleApplyGradient = () =>
    updateBackground({
      type: 'gradient',
      gradientStart: localGradient.start,
      gradientEnd: localGradient.end,
      gradientDirection: background.gradientDirection,
    })

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-12 gap-5">
        <div className="col-span-4">
          <h5 className="text-xs font-semibold text-muted-foreground mb-3 uppercase tracking-wider">Colors</h5>
          <div className="flex flex-col items-start gap-3">
            <ColorPickerRoundedRect
              label="Start"
              color={localGradient.start}
              name="gradientStart"
              onChange={(e) => setLocalGradient((p) => ({ ...p, start: e.target.value }))}
              size="sm"
            />
            <ColorPickerRoundedRect
              label="End"
              color={localGradient.end}
              name="gradientEnd"
              onChange={(e) => setLocalGradient((p) => ({ ...p, end: e.target.value }))}
              size="sm"
            />
          </div>
        </div>
        <div className="col-span-8">
          <h5 className="text-xs font-semibold text-muted-foreground mb-3 uppercase tracking-wider">Direction</h5>
          <div className="grid grid-cols-5 gap-1.5">
            {GRADIENT_PRESETS.map((preset) => {
              let bgStyle
              if (preset.direction === 'circle-in') {
                bgStyle = { background: `radial-gradient(circle, #ffffff, #808080)` }
              } else if (preset.direction.startsWith('circle')) {
                bgStyle = { background: `radial-gradient(circle, #808080, #ffffff)` }
              } else {
                bgStyle = { background: `linear-gradient(${preset.direction}, #808080, #ffffff)` }
              }

              return (
                <button
                  key={preset.direction}
                  className={cn(
                    'relative aspect-square rounded-lg overflow-hidden border-2 transition-all duration-200 hover:scale-105',
                    background.gradientDirection === preset.direction
                      ? 'border-primary ring-2 ring-primary/20 scale-105'
                      : 'border-sidebar-border hover:border-primary/50',
                  )}
                  style={bgStyle}
                  onClick={() => updateBackground({ type: 'gradient', gradientDirection: preset.direction })}
                  title={preset.name}
                >
                  {background.gradientDirection === preset.direction && (
                    <div className="absolute inset-0 bg-black/10 flex items-center justify-center">
                      <div className="w-5 h-5 bg-white/90 rounded-full flex items-center justify-center shadow-sm">
                        <Check className="w-3 h-3 text-gray-800" />
                      </div>
                    </div>
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>
      <Button onClick={handleApplyGradient} size="sm" className="w-full">
        <PaintBrushIcon className="w-4 h-4 mr-2" />
        Apply Colors
      </Button>
    </div>
  )
}

const ImageSelector = ({
  background,
  updateBackground,
}: {
  background: Background
  updateBackground: BackgroundUpdate
}) => {
  const handleImageUpload = async () => {
    const result = await window.electronAPI.importMediaImageAsset()
    if (!result.asset) return

    const imageUrl = toMediaUrl(result.asset.path) || result.asset.path
    updateBackground({ type: 'image', imagePath: result.asset.path, imageUrl })
  }

  const removeUploadedImage = () => {
    updateBackground({
      type: 'wallpaper',
      imagePath: undefined,
      imageUrl: WALLPAPERS[0].imageUrl,
      thumbnailUrl: WALLPAPERS[0].thumbnailUrl,
    })
  }

  return (
    <div className="relative group">
      <div
        onClick={() => void handleImageUpload()}
        className={cn(
          'flex flex-col items-center justify-center w-full rounded-xl cursor-pointer border-2 border-dashed transition-all duration-300 overflow-hidden',
          background.imageUrl
            ? 'h-48 border-primary/30 bg-sidebar-accent/10'
            : 'h-32 border-sidebar-border hover:border-primary/60 hover:bg-primary/5',
        )}
      >
        {background.imageUrl && background.type === 'image' ? (
          <>
            <img
              src={toMediaUrl(background.imageUrl) || '/placeholder.svg'}
              alt="Background"
              className="w-full h-full object-cover"
            />
            <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-all duration-300 flex items-center justify-center gap-3 backdrop-blur-sm">
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  removeUploadedImage()
                }}
                className="px-4 py-2 bg-destructive text-destructive-foreground rounded-lg font-medium text-sm hover:bg-destructive/90 transition-colors shadow-sm"
              >
                <X className="w-4 h-4 mr-1.5 inline" />
                Remove
              </button>
              <button
                onClick={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  void handleImageUpload()
                }}
                className="px-4 py-2 bg-primary text-primary-foreground rounded-lg font-medium text-sm hover:bg-primary/90 transition-colors shadow-sm"
              >
                <CloudUpload className="w-4 h-4 mr-1.5 inline" />
                Replace
              </button>
            </div>
          </>
        ) : (
          <div className="flex flex-col items-center gap-3 text-center p-6">
            <div className="w-12 h-12 rounded-full bg-primary/10 flex items-center justify-center">
              <CloudUpload className="w-6 h-6 text-primary" />
            </div>
            <div>
              <p className="text-sm font-semibold text-foreground mb-1">Upload Image</p>
              <p className="text-xs text-muted-foreground">PNG, JPG, GIF up to 10MB</p>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

// --- Main Component ---

interface BackgroundSettingsProps {
  background?: Background
  onUpdateBackground?: BackgroundUpdate
}

export function BackgroundSettings({ background: providedBackground, onUpdateBackground }: BackgroundSettingsProps) {
  const { frameStyles, updateBackground: updateStoreBackground } = useEditorStore()
  const background = providedBackground ?? frameStyles.background
  const updateBackground = onUpdateBackground ?? updateStoreBackground
  const [activeTab, setActiveTab] = useState<BackgroundTab>(background.type)

  useEffect(() => {
    setActiveTab(background.type)
  }, [background.type])

  const tabs = [
    {
      id: 'wallpaper',
      name: 'Wallpaper',
      component: <WallpaperSelector background={background} updateBackground={updateBackground} />,
    },
    {
      id: 'color',
      name: 'Color',
      component: <ColorSelector background={background} updateBackground={updateBackground} />,
    },
    {
      id: 'gradient',
      name: 'Gradient',
      component: <GradientSelector background={background} updateBackground={updateBackground} />,
    },
    {
      id: 'image',
      name: 'Image',
      component: <ImageSelector background={background} updateBackground={updateBackground} />,
    },
  ]

  return (
    <ControlGroup
      label="Background"
      icon={<Photo className="w-4 h-4 text-primary" />}
      description="Choose how your video background looks"
    >
      <div className="space-y-6">
        <div className="grid grid-cols-4 gap-1 p-1 bg-muted/10 border border-border rounded-lg">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id as BackgroundTab)}
              className={cn(
                'py-2.5 text-sm font-medium transition-all duration-200 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                activeTab === tab.id
                  ? 'bg-primary shadow-sm text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground hover:bg-muted/50',
              )}
            >
              {tab.name}
            </button>
          ))}
        </div>

        <div className="min-h-[200px]">{tabs.find((t) => t.id === activeTab)?.component}</div>
      </div>
    </ControlGroup>
  )
}
