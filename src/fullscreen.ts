type WebKitDocument = Document & {
  webkitFullscreenEnabled?: boolean
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => void
}

export function setupFullscreen(button: HTMLButtonElement, tell: (message: string) => void) {
  const doc = document as WebKitDocument
  const root = doc.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void }
  const standard = typeof root.requestFullscreen === 'function' && typeof doc.exitFullscreen === 'function'
  const enter = standard ? root.requestFullscreen : root.webkitRequestFullscreen
  const exit = standard ? doc.exitFullscreen : doc.webkitExitFullscreen
  const enabled = standard ? doc.fullscreenEnabled : doc.webkitFullscreenEnabled
  if (!enter || !exit || !enabled) return

  const active = () => Boolean(standard ? doc.fullscreenElement : doc.webkitFullscreenElement)
  const icon = button.querySelector('path')!
  const expand = icon.getAttribute('d')!
  function sync() {
    const full = active()
    button.title = full ? '전체화면 종료' : '전체화면'
    button.setAttribute('aria-label', button.title)
    icon.setAttribute('d', full ? 'M4 9h5V4M15 4v5h5M4 15h5v5M15 20v-5h5' : expand)
  }
  function onError() {
    sync()
    tell(active() ? '브라우저 메뉴에서 전체화면을 종료해 주세요.' : '이 환경에서는 전체화면을 사용할 수 없어요.')
  }
  doc.addEventListener(standard ? 'fullscreenchange' : 'webkitfullscreenchange', sync)
  doc.addEventListener(standard ? 'fullscreenerror' : 'webkitfullscreenerror', onError)
  button.onclick = async () => {
    if (button.disabled) return
    button.disabled = true
    try {
      if (active()) await exit.call(doc)
      else await enter.call(root)
    } catch {
      onError()
    } finally {
      button.disabled = false
      sync()
    }
  }
  sync()
  button.hidden = false
}
