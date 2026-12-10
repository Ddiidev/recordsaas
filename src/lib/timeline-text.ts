/// <reference lib="es2022.intl" />

import type { TextRegion, TimelineLane } from '../types'
import { isRegionActiveAtTime, sortRegionsByLanePrecedence } from './timeline-lanes'
import { getTextAppearance, getTextFontStack, TEXT_WEIGHTS } from './timeline-text-style'
import { getTextMotion } from './timeline-text-motion'

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

export function getTimelineTextLayout(
  ctx: CanvasRenderingContext2D, region: TextRegion, width: number, height: number,
) {
  const lines = region.text.split(/\r?\n/).slice(0, 6)
  const appearance = getTextAppearance(region)
  const fontSize = Math.min(
    height / (lines.length * 1.25 + 0.9),
    Math.max(8, region.fontSize * Math.min(width, height) / 1080),
  )
  const font = `${appearance.italic ? 'italic ' : ''}${TEXT_WEIGHTS[appearance.fontWeight]} ${fontSize}px ${getTextFontStack(appearance.fontFamily)}`
  const lineHeight = fontSize * 1.25
  const padding = fontSize * 0.45
  const maxTextWidth = Math.max(1, width * 0.85 - padding * 2)
  ctx.save()
  ctx.font = font
  const textWidth = Math.min(maxTextWidth, Math.max(...lines.map((line) => ctx.measureText(line).width)))
  ctx.restore()
  const boxWidth = textWidth + padding * 2
  const boxHeight = lines.length * lineHeight + padding * 2
  const centerX = Math.min(width - boxWidth / 2, Math.max(boxWidth / 2, region.x * width))
  const centerY = Math.min(height - boxHeight / 2, Math.max(boxHeight / 2, region.y * height))
  return { appearance, fontSize, font, lines, lineHeight, padding, maxTextWidth, textWidth, boxWidth, boxHeight, centerX, centerY }
}

function drawCallout(ctx: CanvasRenderingContext2D, layout: ReturnType<typeof getTimelineTextLayout>) {
  const { appearance, boxWidth, boxHeight, centerX, centerY, fontSize } = layout
  const left = centerX - boxWidth / 2
  const top = centerY - boxHeight / 2
  if (appearance.showLeader) {
    ctx.strokeStyle = appearance.color
    ctx.lineWidth = Math.max(1, fontSize * 0.075)
    ctx.beginPath()
    ctx.moveTo(left, centerY)
    ctx.lineTo(Math.max(0, left - fontSize * 0.85), Math.max(0, top - fontSize * 0.4))
    ctx.stroke()
  }
  ctx.save()
  ctx.globalAlpha *= appearance.backgroundOpacity
  ctx.fillStyle = appearance.backgroundColor
  ctx.beginPath()
  const radius = fontSize * appearance.cornerRadius / 100
  ctx.roundRect(left, top, boxWidth, boxHeight, Math.min(radius, boxWidth / 2, boxHeight / 2))
  ctx.fill()
  ctx.restore()
}

function drawTextRegion(ctx: CanvasRenderingContext2D, region: TextRegion, time: number, width: number, height: number) {
  const layout = getTimelineTextLayout(ctx, region, width, height)
  const { appearance, fontSize, font, lines, lineHeight, maxTextWidth, textWidth, centerX, centerY } = layout
  const motion = getTextMotion(appearance, time - region.startTime, region.duration, fontSize)
  const outputScale = Math.min(width, height) / 1080
  ctx.save()
  ctx.globalAlpha *= appearance.opacity * motion.opacity
  ctx.translate(centerX + motion.offsetX, centerY + motion.offsetY)
  ctx.rotate(motion.rotation)
  ctx.scale(motion.scale, motion.scale)
  ctx.translate(-centerX, -centerY)
  ctx.font = font
  ctx.textAlign = appearance.alignment
  ctx.textBaseline = 'middle'
  if (region.style === 'callout') {
    drawCallout(ctx, layout)
  } else {
    ctx.shadowColor = 'rgba(0, 0, 0, 0.8)'
    ctx.shadowBlur = Math.max(1, fontSize * 0.16)
    ctx.shadowOffsetY = Math.max(1, fontSize * 0.05)
  }

  const alignOffset = { left: -0.5, center: 0, right: 0.5 }[appearance.alignment]
  const textX = centerX + textWidth * alignOffset
  const outlineWidth = appearance.outlineWidth * outputScale
  ctx.lineJoin = 'round'
  ctx.strokeStyle = appearance.outlineColor
  ctx.fillStyle = appearance.color
  if (outlineWidth > 0) ctx.lineWidth = 2 * outlineWidth
  const animatedLines = motion.reveal < 1 ? lines.map((line) => Array.from(graphemes.segment(line))) : []
  let remaining = Math.floor(animatedLines.reduce((total, line) => total + line.length, 0) * motion.reveal)
  lines.forEach((line, index) => {
    const offset = (index - (lines.length - 1) / 2) * lineHeight
    const segments = animatedLines[index]
    const visible = segments ? segments.slice(0, remaining).map(({ segment }) => segment).join('') : line
    if (segments) remaining = Math.max(0, remaining - segments.length)
    if (outlineWidth > 0) {
      const fillAlpha = ctx.globalAlpha
      ctx.globalAlpha = fillAlpha * appearance.outlineOpacity
      ctx.strokeText(visible, textX, centerY + offset, maxTextWidth)
      ctx.globalAlpha = fillAlpha
    }
    ctx.fillText(visible, textX, centerY + offset, maxTextWidth)
  })
  ctx.restore()
}

export function drawTimelineText(
  ctx: CanvasRenderingContext2D,
  regions: Record<string, TextRegion> | undefined,
  lanes: TimelineLane[],
  time: number,
  width: number,
  height: number,
) {
  if (!regions) return
  const active = Object.values(regions).filter(
    (region) => typeof region?.text === 'string' && region.text.trim() && isRegionActiveAtTime(region, time),
  )
  if (active.length === 0) return
  const ordered = sortRegionsByLanePrecedence(active, lanes).reverse()
  for (const region of ordered) drawTextRegion(ctx, region, time, width, height)
}
