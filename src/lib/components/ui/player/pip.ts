import { writable } from 'simple-store-svelte'
import { get } from 'svelte/store'

import type Subtitles from './subtitles'
import type VideoDeband from 'video-deband'

import native from '#lib/modules/native'
import { settings } from '#lib/modules/settings'

type WebKitVideoElement = HTMLVideoElement & {
  webkitSupportsPresentationMode?: (mode: 'inline' | 'picture-in-picture' | 'fullscreen') => boolean
  webkitSetPresentationMode?: (mode: 'inline' | 'picture-in-picture' | 'fullscreen') => void
  webkitPresentationMode?: 'inline' | 'picture-in-picture' | 'fullscreen'
}

export default class PictureInPicture {
  element = writable<HTMLVideoElement | null>(null)

  video: HTMLVideoElement | null = null
  subtitles: Subtitles | null = null
  deband: VideoDeband | null = null

  ctrl = new AbortController()

  constructor () {
    this._attachListeners(document.documentElement, false)

    document.addEventListener('visibilitychange', () => {
      if (get(settings).playerAutoPiP) this.pip(document.visibilityState !== 'visible' && !this.video?.paused)
    }, this.ctrl)
  }

  _setElements (video: HTMLVideoElement, subtitles?: Subtitles, deband?: VideoDeband) {
    this.video = video
    this.subtitles = subtitles ?? null
    this.deband = deband ?? null
  }

  _attachListeners <T extends HTMLElement> (element: T, once = true): T {
    element.addEventListener('enterpictureinpicture', () => {
      this.element.set(document.pictureInPictureElement as HTMLVideoElement | null)
    }, { signal: this.ctrl.signal, once })
    element.addEventListener('leavepictureinpicture', () => {
      this.element.set(null)
      native.focus()
    }, { signal: this.ctrl.signal, once })
    return element
  }

  pip (enable = !this.element.value) {
    enable ? this._on() : this._off()
  }

  _off () {
    const webkitVideo: WebKitVideoElement | null = this.video
    if (webkitVideo?.webkitPresentationMode === 'picture-in-picture' && webkitVideo.webkitSetPresentationMode) {
      try {
        webkitVideo.webkitSetPresentationMode('inline')
      } catch {}
      this.element.set(null)
      return
    }
    if (this.element.value && typeof document.exitPictureInPicture === 'function') {
      document.exitPictureInPicture().catch(() => {})
    }
  }

  async _on () {
    if (this.element.value || !this.video) return

    const webkitVideo = this.video as WebKitVideoElement
    if (typeof this.video.requestPictureInPicture !== 'function') {
      if (webkitVideo.webkitSupportsPresentationMode?.('picture-in-picture') && webkitVideo.webkitSetPresentationMode) {
        try {
          webkitVideo.webkitSetPresentationMode('picture-in-picture')
          this.element.set(this.video)
        } catch {}
      }
      return
    }

    const canBurnSubs = typeof this.video.requestVideoFrameCallback === 'function' &&
      typeof HTMLCanvasElement !== 'undefined' &&
      'captureStream' in HTMLCanvasElement.prototype

    if (!this.subtitles || !Object.keys(this.subtitles._tracks.value).length || !canBurnSubs) {
      try {
        if (!this.deband) {
          return await this.video.requestPictureInPicture()
        }
        return await this._attachListeners(await this.deband.getVideo()).requestPictureInPicture()
      } catch {
        return
      }
    }

    const canvas = document.createElement('canvas')
    const context = canvas.getContext('2d')
    if (!context) return

    const video = this._attachListeners(document.createElement('video'))
    video.srcObject = canvas.captureStream()
    video.muted = true
    video.playsInline = true
    video.play().catch(() => {})

    const ctrl = new AbortController()

    let loop = 0
    canvas.width = this.video.videoWidth
    canvas.height = this.video.videoHeight
    this.subtitles.renderer?.resize?.(false, this.video.videoWidth, this.video.videoHeight)
    const renderFrame = () => {
      context.drawImage(this.deband?.canvas ?? this.video!, 0, 0)
      this.subtitles?.renderer?.drawTo(context, canvas.width, canvas.height)
      loop = this.video!.requestVideoFrameCallback(renderFrame)
    }
    ctrl.signal.addEventListener('abort', () => {
      this.subtitles?.renderer?.resize?.()
      if (loop) this.video?.cancelVideoFrameCallback?.(loop)
      canvas.remove()
      video.remove()
    })

    this.ctrl.signal.addEventListener('abort', () => ctrl.abort(), ctrl)
    video.addEventListener('leavepictureinpicture', () => ctrl.abort(), ctrl)
    video.addEventListener('play', () => context.drawImage(this.deband?.canvas ?? this.video!, 0, 0), ctrl)

    try {
      setTimeout(renderFrame, 10)
      await video.play()
      if (this.video.paused) video.pause()
      const pipWindow = await video.requestPictureInPicture()
      pipWindow.addEventListener('resize', () => {
        const { width, height } = pipWindow
        if (isNaN(width) || isNaN(height) || !isFinite(width) || !isFinite(height)) return
        this.subtitles?.renderer?.resize?.(false, width, height)
      }, ctrl)
    } catch (err) {
      console.warn('Failed to enable Picture-in-Picture:', err)
      ctrl.abort()
    }
  }

  destroy () {
    this._off()
    this.ctrl.abort()
    this.element.set(null)
  }
}
