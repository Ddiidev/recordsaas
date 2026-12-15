type FreezeRequest = { url: string; seconds: number }

export class PreviewFreezeFrame {
  private request: FreezeRequest | null = null
  private video: HTMLVideoElement | null = null
  private status: 'pending' | 'ready' | 'failed' = 'pending'
  private timeout: number | undefined

  show(url: string, seconds: number, redraw: () => void) {
    if (this.request?.url !== url || this.request.seconds !== seconds) {
      this.open({ url, seconds }, redraw)
    }
    return { status: this.status, source: this.status === 'ready' ? this.video : null }
  }

  clear() {
    window.clearTimeout(this.timeout)
    const video = this.video
    if (video) {
      video.onloadedmetadata = null
      video.onloadeddata = null
      video.onseeked = null
      video.onerror = null
      video.removeAttribute('src')
      video.load()
    }
    this.video = null
    this.request = null
  }

  private open(request: FreezeRequest, redraw: () => void) {
    this.clear()
    const video = document.createElement('video')
    this.video = video
    this.request = request
    this.status = 'pending'
    video.crossOrigin = 'anonymous'
    video.preload = 'auto'
    video.muted = true
    video.playsInline = true

    const finish = (status: 'ready' | 'failed') => {
      if (this.video !== video || this.status !== 'pending') return
      window.clearTimeout(this.timeout)
      this.status = status
      redraw()
    }
    const isFrameReady = () => {
      if (!video.seeking && video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) finish('ready')
    }
    video.onloadedmetadata = () => {
      const end = Number.isFinite(video.duration) ? Math.max(0, video.duration - 0.001) : request.seconds
      const target = Math.min(end, request.seconds)
      if (target > 0) video.currentTime = target
    }
    video.onseeked = isFrameReady
    video.onloadeddata = isFrameReady
    video.onerror = () => finish('failed')
    this.timeout = window.setTimeout(() => finish('failed'), 8_000)
    video.src = request.url
  }
}

export class PreviewFreezeFrames {
  private scope: string | null = null
  private frames = new Map<string, PreviewFreezeFrame>()

  setScope(scope: string | null) {
    if (this.scope === scope) return
    this.clear()
    this.scope = scope
  }

  show(url: string, seconds: number, redraw: () => void) {
    const key = JSON.stringify([url, seconds])
    let frame = this.frames.get(key)
    if (!frame) {
      frame = new PreviewFreezeFrame()
      this.frames.set(key, frame)
    }
    return frame.show(url, seconds, redraw)
  }

  clear() {
    this.frames.forEach((frame) => frame.clear())
    this.frames.clear()
    this.scope = null
  }
}
