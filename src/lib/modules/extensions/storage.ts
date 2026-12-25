import { persisted } from 'svelte-persisted-store'

import type { ExtensionConfig } from './types'

type ExtensionID = string
type SavedExtensions = Record<ExtensionID, ExtensionConfig>
type ExtensionsOptions = {
  [K in keyof SavedExtensions]: {
    options: Record<string, never>
    enabled: boolean
  }
}

export function sanitizeExtensionUrl (url: string): string {
  if (url.startsWith('https:/') && !url.startsWith('https://')) {
    url = 'https://' + url.slice(7)
  } else if (url.startsWith('http:/') && !url.startsWith('http://')) {
    url = 'http://' + url.slice(6)
  }
  return url.replace(/\/+$/, '')
}

export const MANIFEST_VERSION = 2

export const savedConfigs = persisted<SavedExtensions>('extensions', {})
export const savedOptions = persisted<ExtensionsOptions>('extensionoptions', {})

export const jsurl = (url: string) => url
export const safejson = async <T> (_url: string): Promise<T | null> => null
export const safejs = async (_url: string): Promise<string | null> => null

class DisabledCodeManager {
  extensions = new Map<ExtensionID, { test: () => Promise<unknown> }>()
  async delete (_id: ExtensionID) {}
  async initiate (_configs: ExtensionConfig[]) {}
  async enableCORS (_urls: string[]) {}
  async downloadScripts (_configs: ExtensionConfig[], _update = false) { return [] as ExtensionID[] }
}

export const storage = new class ConfigManager {
  codeManager = new DisabledCodeManager()
  ready = Promise.resolve()

  _validateConfig (config: Partial<ExtensionConfig> | null): boolean {
    return !!config && ['name', 'version', 'id', 'type', 'accuracy', 'icon', 'update', 'code'].every(prop => prop in config)
  }

  configs (): SavedExtensions {
    return {}
  }

  async import (_url: string) {
    throw new Error('Torrent extensions are disabled in the standalone web app. Configure custom streams in src/lib/videoSource.ts.')
  }

  async delete (_id: ExtensionID) {}
  async deleteRepository (_updateUrl: string) {}
  async update () {}
}()
