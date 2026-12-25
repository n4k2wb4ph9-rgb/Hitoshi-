import { EventEmitter } from 'events'

import { writable } from 'simple-store-svelte'

import client from '../anilist/client.js'

import type { ChatMessage, ChatUser } from '#lib/components/ui/chat'
import type { MediaState, PlayerState } from './events.js'

export function generateRandomHexCode (len: number) {
  let hexCode = ''
  while (hexCode.length < len) {
    hexCode += (Math.round(Math.random() * 15)).toString(16)
  }
  return hexCode
}

type PeerList = Record<string, { user: ChatUser }>

export class W2GClient extends EventEmitter<{ index: [number], player: [PlayerState] }> {
  player: PlayerState = { paused: true, time: 0 }
  index = 0
  media: MediaState | undefined
  isHost
  code
  destroyed = false

  messages = writable<ChatMessage[]>([])
  self: ChatUser = { guest: false, ...(client.client.viewer.value?.viewer ?? { id: generateRandomHexCode(16), avatar: null, name: 'Guest', guest: true }) }
  peers = writable<PeerList>({ [this.self.id]: { user: this.self } })

  get inviteLink () {
    return `${typeof location !== 'undefined' ? location.origin : ''}/#/app/w2g/${this.code}`
  }

  constructor (code: string, isHost: boolean, media?: MediaState) {
    super()
    this.isHost = isHost
    this.code = code
    this.media = media
  }

  mediaChange (media: MediaState) {
    this.media = media
  }

  mediaIndexChanged (index: number) {
    this.index = index
  }

  playerStateChanged (state: PlayerState) {
    this.player = state
  }

  message (message: string) {
    this.messages.update(messages => [...messages, ({
      message,
      user: this.self,
      type: 'outgoing',
      date: new Date()
    })])
  }

  destroy () {
    this.destroyed = true
    this.removeAllListeners()
    this.isHost = false
    this.peers.value = {}
  }
}
