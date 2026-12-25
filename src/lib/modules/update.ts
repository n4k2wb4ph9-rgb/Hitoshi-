export const outdatedComponent = Promise.resolve<'ui' | 'client' | undefined>(undefined)

export const uiUpdate = new Promise(resolve => {
  if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
    navigator.serviceWorker.addEventListener('controllerchange', resolve, { once: true })
  }
})
