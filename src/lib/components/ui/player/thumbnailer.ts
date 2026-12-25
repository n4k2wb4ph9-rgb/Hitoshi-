interface RenderItem {
  index: number
  run: () => void
  promise: Promise<string | undefined>
}

export default class Thumbnailer {
  video = document.createElement('video')
  canvas: OffscreenCanvas | HTMLCanvasElement | null = null
  ctx: OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D | null = null
  thumbnails: string[] = []
  size = 700
  interval = 12
  currentTask: RenderItem | undefined
  nextTask: RenderItem | undefined
  src: string | undefined
  supported = false

  constructor (src?: string) {
    if (typeof OffscreenCanvas !== 'undefined') {
      try {
        this.canvas = new OffscreenCanvas(0, 0)
        this.ctx = this.canvas.getContext('2d')
      } catch {}
    } else if (typeof document !== 'undefined') {
      this.canvas = document.createElement('canvas')
      this.ctx = this.canvas.getContext('2d')
    }

    this.supported = Boolean(this.ctx && typeof this.video.requestVideoFrameCallback === 'function')
    this.video.preload = 'metadata'
    this.video.playbackRate = 0
    this.video.muted = true
    this.video.playsInline = true
    this.video.crossOrigin = 'anonymous'

    if (src && !this._isHLS(src) && this.supported) {
      this.video.src = this.src = src
      this.video.load()
    } else {
      this.src = src
    }
  }

  _isHLS (url: string) {
    return url.split('?')[0]?.toLowerCase().endsWith('.m3u8') ?? false
  }

  ctrl = new AbortController()

  setVideo (currentVideo: HTMLVideoElement) {
    this.ctrl.abort()
    this.ctrl = new AbortController()
    if (!this.ctx) return
    currentVideo.addEventListener('timeupdate', () => {
      const index = Math.floor(currentVideo.currentTime / this.interval)
      const thumbnail = this.thumbnails[index]
      if (!thumbnail) this._paintThumbnail(currentVideo, index, currentVideo.videoWidth, currentVideo.videoHeight)
    }, this.ctrl)
  }

  _nextTask () {
    this.currentTask = undefined
    if (this.nextTask) {
      this.currentTask = this.nextTask
      this.nextTask = undefined
      this.currentTask.run()
    }
  }

  _createTask (index: number): RenderItem {
    const { promise, resolve } = Promise.withResolvers<string | undefined>()

    const run = () => {
      if (!this.supported || !this.src || this._isHLS(this.src)) {
        resolve(undefined)
        this._nextTask()
        return
      }
      const vfc = this.video.requestVideoFrameCallback(async (_now, meta) => {
        clearTimeout(timeout)
        resolve(await this._paintThumbnail(this.video, index, meta.width, meta.height))
        this._nextTask()
      })
      const timeout = setTimeout(() => {
        this.video.cancelVideoFrameCallback?.(vfc)
        this.video.load()
        resolve(undefined)
        this._nextTask()
      }, 3000)
      this.video.currentTime = index * this.interval
    }

    return { index, run, promise }
  }

  _createThumbnail (index: number) {
    if (!this.currentTask) {
      this.currentTask = this._createTask(index)
      this.currentTask.run()
      return this.currentTask.promise
    }

    if (index === this.currentTask.index) return this.currentTask.promise

    if (!this.nextTask) {
      this.nextTask = this._createTask(index)
      return this.nextTask.promise
    }

    if (index === this.nextTask.index) return this.nextTask.promise

    this.nextTask = this._createTask(index)
    return this.nextTask.promise
  }

  async _paintThumbnail (video: CanvasImageSource, index: number, width: number, height: number) {
    if (this.thumbnails[index] || !this.canvas || !this.ctx) return this.thumbnails[index]
    if (!width || !height) return undefined
    try {
      this.canvas.width = this.size
      this.canvas.height = height / width * this.size
      this.ctx.drawImage(video, 0, 0, this.canvas.width, this.canvas.height)
      if ('convertToBlob' in this.canvas) {
        this.thumbnails[index] = URL.createObjectURL(await this.canvas.convertToBlob({ type: 'image/jpeg' }))
      } else {
        const blob = await new Promise<Blob | null>(resolve => (this.canvas as HTMLCanvasElement).toBlob(resolve, 'image/jpeg'))
        if (!blob) return undefined
        this.thumbnails[index] = URL.createObjectURL(blob)
      }
      return this.thumbnails[index]
    } catch {
      return undefined
    }
  }

  async getThumbnail (index: number): Promise<string | undefined> {
    if (!Number.isFinite(index) || !this.supported || !this.src || this._isHLS(this.src)) return undefined

    const thumbnail = this.thumbnails[index]
    if (thumbnail) return thumbnail

    return await this._createThumbnail(index)
  }

  updateSource (src?: string) {
    if (src === this.src || !src) return
    for (const thumbnail of this.thumbnails) URL.revokeObjectURL(thumbnail)
    this.thumbnails = []
    this.currentTask = undefined
    this.nextTask = undefined
    this.src = src
    if (!this._isHLS(src) && this.supported) {
      this.video.src = src
      this.video.load()
    }
  }

  destroy () {
    this.video.remove()
    this.ctrl.abort()
    for (const thumbnail of this.thumbnails) URL.revokeObjectURL(thumbnail)
    this.thumbnails = []
  }
}
