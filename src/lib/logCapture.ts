import { get } from 'svelte/store'

import { debug as debugLevelSetting } from '#lib/modules/settings/settings'

export type LogLevel = 'debug' | 'log' | 'info' | 'warn' | 'error'

export interface LogEntry {
  timestamp: string
  level: LogLevel
  namespace: string
  message: string
}

type DebugLogHook = (namespace: string, args: unknown[]) => boolean

interface LogCaptureGlobals {
  __hayaseDebugLog?: DebugLogHook
}

const STORAGE_KEY = 'hayase-logs-v1'
const MAX_ENTRIES = 500
const MAX_MESSAGE_LENGTH = 2000
const PERSIST_DEBOUNCE_MS = 250

const CONSOLE_LEVELS: LogLevel[] = ['error', 'warn', 'info', 'log', 'debug']

let buffer: LogEntry[] = []
let installed = false
let persistTimer: ReturnType<typeof setTimeout> | undefined

const globals = globalThis as LogCaptureGlobals
const originalConsole: Record<LogLevel, (...args: unknown[]) => void> = {

  debug: console.debug.bind(console) as (...args: unknown[]) => void,

  error: console.error.bind(console) as (...args: unknown[]) => void,

  info: console.info.bind(console) as (...args: unknown[]) => void,

  log: console.log.bind(console) as (...args: unknown[]) => void,

  warn: console.warn.bind(console) as (...args: unknown[]) => void
}

/**
 * Whether capture is enabled. Mirrors the existing Logging Levels setting
 * (`debug-key`): '' (None) is off, any pattern ('ui:*', '*', torrent string)
 * is on. The `debug` package itself still gates individual namespaces by
 * pattern; this gate only controls buffering of console/debug output.
 */
export function isLogCaptureEnabled (): boolean {
  try {
    if (typeof window === 'undefined') return false
    return get(debugLevelSetting).trim() !== ''
  } catch {
    return false
  }
}

function stripAnsi (message: string): string {
  // eslint-disable-next-line no-control-regex
  return message.replace(/\u001B\[[0-9;]*m/g, '')
}

const SECRET_JSON_PATTERN = /("(?:access_token|refresh_token|code_verifier|client_secret|password|passwd|nzbPassword|simklClientSecret|api_key)"\s*:\s*")[^"]*(")/gi
const SECRET_ASSIGNMENT_PATTERN = /\b(access_token|refresh_token|code_verifier|client_secret|password|passwd|api_key|authorization)(\s*[:=]\s*)[^\s,;&}]+/gi
const SECRET_URL_PARAM_PATTERN = /([?&](?:code|access_token|refresh_token|code_verifier|client_secret|password)=)[^&\s]+/gi
const BEARER_PATTERN = /Bearer\s+[A-Za-z0-9\-._~+/=]+/gi
const JWT_PATTERN = /\beyJ[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\b/g

/** Strip ANSI codes, redact secrets, and bound the length of a log message. */
export function scrubLogMessage (message: string): string {
  let scrubbed = stripAnsi(message)
  scrubbed = scrubbed.replace(/\b(authorization)(\s*[:=]\s*)(?:Bearer\s+)?[^\s,;&}]+/gi, '$1$2<redacted>')
  scrubbed = scrubbed.replace(BEARER_PATTERN, 'Bearer <redacted>')
  scrubbed = scrubbed.replace(SECRET_URL_PARAM_PATTERN, '$1<redacted>')
  scrubbed = scrubbed.replace(SECRET_JSON_PATTERN, '$1<redacted>$2')
  scrubbed = scrubbed.replace(SECRET_ASSIGNMENT_PATTERN, '$1$2<redacted>')
  scrubbed = scrubbed.replace(JWT_PATTERN, '<redacted-jwt>')
  if (scrubbed.length > MAX_MESSAGE_LENGTH) {
    scrubbed = `${scrubbed.slice(0, MAX_MESSAGE_LENGTH)}…[truncated ${scrubbed.length - MAX_MESSAGE_LENGTH} chars]`
  }
  return scrubbed
}

function formatValue (value: unknown, seen: Set<object>): string {
  if (typeof value === 'string') return value
  if (value instanceof Error) return value.stack ?? value.message
  if (value === null) return 'null'
  if (value === undefined) return 'undefined'
  if (typeof value === 'function') return '[function]'
  if (typeof value === 'symbol') return '[symbol]'
  if (typeof value === 'number' || typeof value === 'bigint') return value.toString()
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value !== 'object') return '[unknown]'
  if (seen.has(value)) return '[circular]'
  seen.add(value)
  try {
    return JSON.stringify(value, (_key, nested: unknown) => {
      if (typeof nested === 'object' && nested !== null) {
        if (seen.has(nested)) return '[circular]'
      }
      return nested
    }) ?? '[object]'
  } catch {
    return '[object]'
  }
}

function formatArgs (args: unknown[]): string {
  const seen = new Set<object>()
  return args.map(arg => formatValue(arg, seen)).join(' ')
}

function isLogEntry (value: unknown): value is LogEntry {
  if (typeof value !== 'object' || value === null) return false
  const entry = value as Partial<LogEntry>
  return typeof entry.timestamp === 'string' && typeof entry.level === 'string' && typeof entry.namespace === 'string' && typeof entry.message === 'string'
}

function loadPersisted (): void {
  try {
    const raw = globalThis.sessionStorage?.getItem(STORAGE_KEY)
    if (!raw) return
    const parsed: unknown = JSON.parse(raw)
    if (Array.isArray(parsed)) {
      buffer = parsed.filter(isLogEntry).slice(-MAX_ENTRIES)
    }
  } catch {
    buffer = []
  }
}

export function flushLogCapturePersist (): void {
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = undefined
  }
  try {
    globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(buffer))
  } catch {
    // Quota exceeded (or storage unavailable): drop the oldest half and retry once.
    buffer = buffer.slice(Math.floor(buffer.length / 2))
    try {
      globalThis.sessionStorage?.setItem(STORAGE_KEY, JSON.stringify(buffer))
    } catch {}
  }
}

function schedulePersist (): void {
  if (persistTimer) return
  persistTimer = setTimeout(flushLogCapturePersist, PERSIST_DEBOUNCE_MS)
}

function pushEntry (level: LogLevel, namespace: string, rawMessage: string): void {
  if (!isLogCaptureEnabled()) return
  const message = scrubLogMessage(rawMessage)
  if (!message) return
  buffer.push({ timestamp: new Date().toISOString(), level, namespace, message })
  if (buffer.length > MAX_ENTRIES) buffer.splice(0, buffer.length - MAX_ENTRIES)
  schedulePersist()
}

/** All captured entries, oldest first. Returns a copy. */
export function getCapturedLogs (): LogEntry[] {
  return [...buffer]
}

export function clearCapturedLogs (): void {
  buffer = []
  if (persistTimer) {
    clearTimeout(persistTimer)
    persistTimer = undefined
  }
  try {
    globalThis.sessionStorage?.removeItem(STORAGE_KEY)
  } catch {}
}

/** Render entries as plain text lines: `<iso> [<level>] [<namespace>] <message>` */
export function formatCapturedLogs (entries: LogEntry[] = buffer): string {
  return entries.map(entry => `${entry.timestamp} [${entry.level}] [${entry.namespace}] ${entry.message}`).join('\n')
}

/**
 * Install capture once, early in the client boot (hooks.client.ts):
 * - wraps console.error/warn/info/log/debug (originals still run, output unchanged)
 * - registers the hook the patched `debug` package (src/patches/debug.ts)
 *   calls instead of console.log, so namespaced debug output is captured
 *   with its namespace and not double-captured as console output
 * - restores any persisted buffer from sessionStorage and flushes on pagehide
 */
export function installLogCapture (): void {
  if (installed || typeof window === 'undefined') return
  installed = true

  loadPersisted()

  globals.__hayaseDebugLog = (namespace, args) => {
    pushEntry('debug', namespace, formatArgs(args))
    originalConsole.log(...args)
    return true
  }

  for (const level of CONSOLE_LEVELS) {
    const original = originalConsole[level]
    const wrapped = (...args: unknown[]) => {
      try {
        pushEntry(level, 'console', formatArgs(args))
      } catch {}
      original(...args)
    }

    console[level] = wrapped as never
  }

  try {
    window.addEventListener('pagehide', flushLogCapturePersist)
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flushLogCapturePersist()
    })
  } catch {}
}
