export const HOSTNAME = 'hayase.local'
export const REMOTE_HOSTS_KEY = 'hayase-remote-hosts'

export interface SavedHostInfo {
  name: string
  key: string
  external: string
}

export interface LocalHostInfo {
  name: string
  key: string
  external?: string
}

export interface RemoteHostInfo {
  name: string
  external: string
}

export type HostInfo = LocalHostInfo | RemoteHostInfo

export default async function connect (_key: string, _domain: string) {
  throw new Error('Remote torrent host connections are disabled in the standalone web app.')
}
