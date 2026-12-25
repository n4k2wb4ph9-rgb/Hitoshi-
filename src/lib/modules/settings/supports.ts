const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
const isAndroid = ua.includes('Android')
const isIPad = typeof navigator !== 'undefined' && (
  ua.includes('iPad') ||
  (ua.includes('Macintosh') && !ua.includes('Chrome') &&
    // WorkerNavigator has no maxTouchPoints, but the service worker imports this module
    ((navigator as typeof navigator & { maxTouchPoints?: number }).maxTouchPoints ?? 0) > 0)
)
const isIOS = /iPhone|iPod/i.test(ua) || /applewebkit\/[\d.]+ \(khtml, like gecko\)(?!.*chrome\/)(?!.*safari\/)/i.test(ua)

export default {
  isAndroid,
  isAndroidTV: ua.includes('AndroidTV'),
  isIOS,
  isIPad,
  isMobile: isAndroid || isIOS || isIPad,
  // @ts-expect-error deviceMemory is not yet in all TS DOM libs
  isUnderPowered: typeof navigator !== 'undefined' && (navigator.platform === 'Linux armv8l' || navigator.deviceMemory < 4 || ua.includes('AndroidTV'))
}
