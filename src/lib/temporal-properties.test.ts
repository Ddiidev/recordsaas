import assert from 'node:assert/strict'
import test from 'node:test'
import type { FrameStyles, TemporalPropertiesRegion, WebcamLayout, WebcamStyles } from '../types'
import {
  applyTemporalTransitionToRect,
  captureTemporalMainScreenProperties,
  captureTemporalWebcamProperties,
  getTemporalPropertiesProgress,
  resolveTemporalFrameStyles,
  resolveTemporalWebcamProperties,
} from './temporal-properties.ts'

const frameStyles: FrameStyles = {
  padding: 10,
  background: { type: 'color', color: '#123456' },
  borderRadius: 12,
  shadowBlur: 8,
  shadowOffsetX: 1,
  shadowOffsetY: 2,
  shadowColor: 'rgba(0, 0, 0, 0.4)',
  borderWidth: 2,
  borderColor: 'rgba(255, 255, 255, 0.2)',
}

const webcamStyles: WebcamStyles = {
  shape: 'rectangle',
  borderRadius: 8,
  size: 25,
  sizeOnZoom: 25,
  shadowBlur: 10,
  shadowOffsetX: 0,
  shadowOffsetY: 4,
  shadowColor: 'rgba(0, 0, 0, 0.4)',
  isFlipped: false,
  scaleOnZoom: false,
  smartPosition: false,
  border: true,
  borderWidth: 2,
  borderColor: 'rgba(255, 255, 255, 0.2)',
  crop: { top: 0, right: 0, bottom: 0, left: 0 },
}

const webcamLayout: WebcamLayout = {
  mode: 'side-by-side',
  side: 'right',
  webcamWidthPercent: 30,
}

const region: TemporalPropertiesRegion = {
  id: 'temporal-1',
  type: 'temporal-properties',
  laneId: 'lane-1',
  startTime: 10,
  duration: 4,
  target: 'webcam',
  webcam: captureTemporalWebcamProperties(true, webcamLayout, { pos: 'bottom-right' }, webcamStyles),
  mainScreen: captureTemporalMainScreenProperties(frameStyles),
  transition: 'fade',
  transitionDuration: 1,
  zIndex: 0,
}

test('uses a symmetric transition at region boundaries', () => {
  assert.equal(getTemporalPropertiesProgress(region, 10), 0)
  assert.equal(getTemporalPropertiesProgress(region, 10.5), 0.5)
  assert.equal(getTemporalPropertiesProgress(region, 12), 1)
  assert.equal(getTemporalPropertiesProgress(region, 13.5), 0.5)
  assert.equal(getTemporalPropertiesProgress(region, 14), 0)
})

test('switches background at the transition midpoint while interpolating main-screen properties', () => {
  const target = {
    ...captureTemporalMainScreenProperties(frameStyles),
    padding: 30,
    borderRadius: 24,
    background: { type: 'gradient' as const, gradientStart: '#111111', gradientEnd: '#eeeeee' },
  }
  const entering = resolveTemporalFrameStyles(frameStyles, target, 0.25)
  const resolved = resolveTemporalFrameStyles(frameStyles, target, 0.5)
  assert.equal(entering.background, frameStyles.background)
  assert.equal(resolved.padding, 20)
  assert.equal(resolved.borderRadius, 18)
  assert.deepEqual(resolved.background, target.background)
})

test('fades webcam visibility without mutating unrelated webcam styles', () => {
  const target = captureTemporalWebcamProperties(
    false,
    { mode: 'overlay', side: 'left', webcamWidthPercent: 42 },
    { pos: 'top-left' },
    { ...webcamStyles, size: 45, sizeOnZoom: 35, scaleOnZoom: true, smartPosition: true },
  )
  const resolved = resolveTemporalWebcamProperties(
    true,
    webcamLayout,
    { pos: 'bottom-right' },
    webcamStyles,
    target,
    0.25,
  )
  assert.equal(resolved.alpha, 0.75)
  assert.equal(resolved.styles.size, 30)
  assert.equal(resolved.styles.sizeOnZoom, 27.5)
  assert.equal(resolved.styles.scaleOnZoom, false)
  assert.equal(resolved.styles.smartPosition, false)
  assert.equal(resolved.layout.mode, 'side-by-side')

  const atMidpoint = resolveTemporalWebcamProperties(
    true,
    webcamLayout,
    { pos: 'bottom-right' },
    webcamStyles,
    target,
    0.5,
  )
  assert.equal(atMidpoint.layout.mode, 'overlay')
  assert.equal(atMidpoint.styles.scaleOnZoom, true)
  assert.equal(atMidpoint.styles.smartPosition, true)
})

test('scale and slide keep a single rect and return to its exact destination', () => {
  const rect = { x: 10, y: 20, width: 200, height: 100 }
  assert.deepEqual(applyTemporalTransitionToRect(rect, 'scale', 1), rect)
  assert.deepEqual(applyTemporalTransitionToRect(rect, 'slide', 1), rect)
  assert.deepEqual(applyTemporalTransitionToRect(rect, 'scale', 0), rect)
  assert.equal(applyTemporalTransitionToRect(rect, 'scale', 0.5).width, 176)
  assert.equal(applyTemporalTransitionToRect(rect, 'slide', 0.5).x, 34)
})
