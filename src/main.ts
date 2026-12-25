import './style.css'
import { World, type Mode } from './world'
import { palette, type Hue, type Lantern } from './lanterns'
import { request, remember, stored, type Wish } from './api'
import { setupFullscreen } from './fullscreen'

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const canvas = el<HTMLCanvasElement>('sky')
const title = document.querySelector('h1')!
const hint = el('hint'),
  notice = el('notice'),
  writer = el<HTMLFormElement>('writer')
const message = el<HTMLTextAreaElement>('message'),
  nickname = el<HTMLInputElement>('name')
const report = el<HTMLButtonElement>('report')
const touch = matchMedia('(pointer:coarse)').matches
let world: World
let mode: Mode = 'fly',
  age = 0,
  epoch = 0,
  last = 0,
  paused = false
let color: Hue = 'gold',
  saved = '',
  requestId = ''
let remote: Wish | null | undefined,
  error = '',
  readAbort: AbortController | undefined
let noticeTimer = 0,
  intro = -1,
  directed = false,
  selected = false,
  started = false
const returning = !!stored('wishes:visited')
const keys = new Set<string>()
const directions = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']
let pointer: { id: number; x: number; y: number; time: number; drag: boolean } | null = null
let dx = 0,
  dy = 0
const free = () => mode === 'fly' || mode === 'approach'

function tell(text: string, ms = 3500) {
  clearTimeout(noticeTimer)
  notice.hidden = !text
  notice.textContent = text
  if (ms) noticeTimer = window.setTimeout(() => (notice.hidden = true), ms)
}

function resetInput() {
  pointer = null
  dx = dy = 0
  keys.clear()
}

function change(next: Mode) {
  mode = next
  age = 0
  epoch++
  document.body.dataset.mode = next
  el('controls').hidden = next !== 'fly'
  writer.hidden = next !== 'write'
  el('reader').hidden = next !== 'read'
  el('send').hidden = next !== 'ready'
  el('copy').hidden = true
  if (next !== 'fly') {
    selected = true
    title.classList.remove('show')
    hint.classList.remove('show')
    if (!free()) resetInput()
  } else {
    readAbort?.abort()
    world.target = null
    remote = undefined
    world.own = null
  }
  if (next === 'ready') el('release').focus({ preventScroll: true })
  if (next === 'read') el('content').focus({ preventScroll: true })
}

function select(l: Lantern) {
  if (!free() || l === world.target) return
  readAbort?.abort()
  const abort = (readAbort = new AbortController())
  remote = undefined
  error = ''
  world.target = l
  change(l.pos.length() <= 7 ? 'focus' : 'approach')
  request('read', {}, abort.signal)
    .then((data) => {
      if (!abort.signal.aborted) remote = data
    })
    .catch((e) => {
      if (!abort.signal.aborted) {
        error = e.message
        remote = null
      }
    })
}

function read() {
  if (!remote) return
  tell('')
  remember(remote.id)
  el('content').textContent = remote.content
  el('author').textContent = remote.nickname ? '— ' + remote.nickname : '어느 여행자로부터'
  report.disabled = false
  change('read')
  el('content').scrollTop = 0
}

report.onclick = async () => {
  if (mode !== 'read' || !remote || report.disabled) return
  const key = epoch
  report.disabled = true
  try {
    const result = await request('report', { id: remote.id })
    if (epoch === key)
      tell(result.reported ? '신고가 접수됐어요.' : '이미 신고했거나 숨겨진 소원이에요.')
  } catch (e) {
    if (epoch === key) {
      report.disabled = false
      tell((e as Error).message)
    }
  }
}

function choose(hue: Hue) {
  color = hue
  for (const b of el('colors').children) b.setAttribute('aria-pressed', String(b.id === hue))
}
for (const hue of Object.keys(palette) as Hue[]) {
  const b = document.createElement('button')
  b.type = 'button'
  b.id = hue
  b.setAttribute('aria-label', palette[hue][0])
  b.title = palette[hue][0]
  b.style.setProperty('--color', palette[hue][1])
  b.onclick = () => choose(hue)
  el('colors').append(b)
}
let composing = false
const lengthOf = (value: string) => Array.from(value).length
function validate(required = false) {
  const n = lengthOf(message.value.trim())
  el('count').textContent = n + ' / 300'
  const issue =
    n > 300
      ? '소원은 300자까지 적을 수 있어요.'
      : lengthOf(nickname.value.trim()) > 30
        ? '닉네임은 30자까지 적을 수 있어요.'
        : required && !n
          ? '소원을 적어 주세요.'
          : ''
  el('error').textContent = issue
  return !issue
}
writer.noValidate = true
writer.oninput = () => {
  if (!composing) validate()
}
writer.addEventListener('compositionstart', () => (composing = true))
writer.addEventListener('compositionend', () => {
  composing = false
  validate()
})
el('wish').onclick = () => {
  if (mode !== 'fly') return
  tell('')
  writer.reset()
  choose('gold')
  validate()
  world.plane.ink('')
  requestId = saved = ''
  change('unfold')
}
function draft() {
  return { content: message.value.trim(), nickname: nickname.value.trim(), color }
}
writer.onsubmit = (e) => {
  e.preventDefault()
  if (mode !== 'write' || composing || !validate(true)) return
  const input = draft()
  world.plane.ink(input.content + '\n\n' + input.nickname)
  world.prepare(color)
  change('pack')
}
async function send() {
  if (mode !== 'ready') return
  change('sending')
  tell('소원을 보내고 있어요…', 0)
  try {
    const body = draft()
    const key = JSON.stringify(body)
    if (saved !== key) {
      requestId = crypto.randomUUID()
      saved = key
    }
    const data = await request('submit', { ...body, requestId })
    if (!data?.id) throw Error('등록을 확인하지 못했어요. 다시 시도해 주세요.')
    remember(data.id)
    tell('')
    change('release')
  } catch (e) {
    change('ready')
    tell((e as Error).message, 5500)
  }
}
el('release').onclick = send
function back() {
  if (!el('copy').hidden) {
    el('copy').hidden = true
    return
  }
  if (mode === 'read') change('return')
  else if (mode === 'focus' || mode === 'approach') {
    readAbort?.abort()
    if (mode === 'approach') change('fly')
    else {
      const at = age
      change('return')
      age = Math.max(0, 1 - at / 2)
    }
    tell('')
  } else if (mode === 'ready') {
    tell('')
    change('edit')
  } else if (mode === 'write') {
    world.plane.ink('')
    change('cancel')
  }
}
for (const id of ['close', 'cancel', 'edit', 'continue']) el(id).onclick = back
el('share').onclick = async () => {
  const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')!
  const url = import.meta.env.PROD ? canonical.href : import.meta.env.VITE_SITE_URL || location.origin + '/'
  if (navigator.share) {
    try {
      await navigator.share({ title: 'Best Wishes for 2027', url })
      return
    } catch (e) {
      if ((e as Error).name === 'AbortError') return
    }
  }
  try {
    await navigator.clipboard.writeText(url)
    tell('링크를 복사했어요.')
  } catch {
    el('copy').hidden = false
    const link = el('copy').querySelector('input')!
    link.value = url
    link.select()
  }
}

function manual() {
  directed = true
  if (mode === 'approach') change('fly')
}
window.addEventListener('keydown', (e) => {
  if (e.isComposing) return
  if (e.key === 'Escape') {
    back()
    return
  }
  if (!free() || !directions.includes(e.code) || e.target instanceof HTMLInputElement) return
  e.preventDefault()
  manual()
  keys.add(e.code)
})
window.addEventListener('keyup', (e) => keys.delete(e.code))
window.addEventListener('blur', resetInput)
canvas.onpointerdown = (e) => {
  if (pointer || e.button !== 0 || (!free() && mode !== 'ready')) return
  canvas.setPointerCapture(e.pointerId)
  pointer = { id: e.pointerId, x: e.clientX, y: e.clientY, time: e.timeStamp, drag: false }
}
canvas.onpointermove = (e) => {
  if (!pointer) {
    if (e.pointerType === 'mouse')
      canvas.style.cursor =
        free() && world.lights.pick(e.clientX, e.clientY, false) ? 'pointer' : 'default'
    return
  }
  if (pointer.id !== e.pointerId) return
  const x = e.clientX - pointer.x,
    y = e.clientY - pointer.y
  if (Math.hypot(x, y) > 9) pointer.drag = true
  if (pointer.drag && free()) {
    manual()
    dx = x / 78
    dy = -y / 78
  }
}
canvas.onpointerup = (e) => {
  if (!pointer || pointer.id !== e.pointerId) return
  const p = pointer
  pointer = null
  dx = dy = 0
  if (mode === 'ready' && p.y - e.clientY > 55) {
    void send()
    return
  }
  if (
    !free() ||
    p.drag ||
    Math.hypot(p.x - e.clientX, p.y - e.clientY) > 9 ||
    e.timeStamp - p.time > 350
  )
    return
  const rect = canvas.getBoundingClientRect()
  const hit = world.lights.pick(e.clientX - rect.left, e.clientY - rect.top, e.pointerType === 'touch')
  if (hit) select(hit)
}
canvas.onpointercancel = canvas.onlostpointercapture = (e) => {
  if (pointer?.id === e.pointerId) resetInput()
}

function onboarding(dt: number) {
  if (intro < 0 || selected || intro > 19) return
  intro += dt
  if (returning) return
  const show = (text: string) => {
    if (text !== hint.textContent) hint.textContent = text
    hint.classList.toggle('show', !!text)
  }
  if (intro < 3.3) return
  if (intro < 9 && !directed)
    show(touch ? '화면을 드래그해 방향을 바꿔 보세요.' : 'WASD 또는 방향키로 방향을 바꿔 보세요.')
  else if (intro < 18 && world.lights.hasTarget) show('가까운 등불을 눌러 소원을 만나 보세요.')
  else show('')
}

function advance() {
  switch (mode) {
    case 'approach':
      if (world.target!.pos.length() < 5.15) change('focus')
      else if (age > 6) change('fly')
      break
    case 'focus':
      if (age >= 1) {
        if (remote === undefined) {
          if (notice.hidden) tell('소원을 불러오고 있어요…', 0)
          age = 1
        } else if (remote === null) {
          tell(error || '아직 하늘에 담긴 소원이 없어요.')
          change('return')
          age = 0.5
        } else {
          if (!notice.hidden) tell('')
          if (age >= 2) read()
        }
      }
      break
    case 'return':
    case 'cancel':
      if (age >= 1) change('fly')
      break
    case 'unfold':
    case 'edit':
      if (age >= 1) {
        world.own = null
        change('write')
        writer.scrollTop = 0
      }
      break
    case 'pack':
      if (age >= 1) change('ready')
      break
    case 'release':
      if (age >= 1) change('new')
      break
    case 'new':
      if (age >= 1) {
        world.lights.release(world.own!)
        change('fly')
      }
      break
  }
}
const durations: Partial<Record<Mode, number>> = {
  unfold: 1.65,
  cancel: 1.15,
  pack: 2.7,
  edit: 1.45,
  release: 1.9,
  new: 1.65,
  return: 1.25,
}
const axis = (a: string, b: string) => Number(keys.has(a) || keys.has(b))
const limit = (x: number) => Math.max(-1, Math.min(1, x))
function frame(now: number) {
  if (paused || document.hidden) {
    last = 0
    return
  }
  const elapsed = last ? (now - last) / 1000 : 0
  last = now
  const dt = Math.min(elapsed, 0.07)
  world.monitor(elapsed)
  age += (dt / (durations[mode] || 1)) * (world.reduced && !free() ? 2.5 : 1)
  world.move(
    mode,
    dt,
    limit(dx + axis('KeyD', 'ArrowRight') - axis('KeyA', 'ArrowLeft')),
    limit(dy + axis('KeyW', 'ArrowUp') - axis('KeyS', 'ArrowDown')),
  )
  advance()
  world.lights.opening = selected ? 0 : Math.max(0, limit(((returning ? 2.3 : 3.4) - intro) / 0.8))
  world.draw(mode, mode === 'return' ? 2 * (1 - age) : age, dt)
  if (!started) {
    started = true
    Promise.race([
      document.fonts.load('64px Meshed'),
      new Promise((resolve) => setTimeout(resolve, 900)),
    ])
      .catch(() => {})
      .then(() => {
        if (!selected) {
          title.style.animationDuration = returning ? '2.1s' : '3.25s'
          title.classList.add('show')
          intro = 0
        }
        stored('wishes:visited', '1')
      })
  }
  onboarding(dt)
  requestAnimationFrame(frame)
}
function resize() {
  const viewport = el('viewport')
  viewport.style.height = (visualViewport?.height || innerHeight) + 'px'
  viewport.style.top = (visualViewport?.offsetTop || 0) + 'px'
}
function failure(text: string) {
  el('failure').hidden = false
  el('failure').textContent = text
}
try {
  world = new World(canvas, el('paper'))
  setupFullscreen(el<HTMLButtonElement>('fullscreen'), tell)
  resize()
  change('fly')
  window.addEventListener('resize', () => {
    world.resize()
    resize()
  })
  visualViewport?.addEventListener('resize', resize)
  visualViewport?.addEventListener('scroll', resize)
  document.addEventListener('visibilitychange', () => {
    resetInput()
    if (!document.hidden && !paused && !last) requestAnimationFrame(frame)
  })
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault()
    paused = true
    failure('밤하늘을 다시 불러오고 있어요. 복구되지 않으면 새로고침해 주세요.')
  })
  canvas.addEventListener('webglcontextrestored', () => {
    paused = false
    el('failure').hidden = true
    world.resize()
    if (!last) requestAnimationFrame(frame)
  })
  requestAnimationFrame(frame)
} catch (e) {
  console.error(e)
  failure(
    '종이비행기로 등불을 만나고 새해 소원을 보내는 작품입니다. 밤하늘을 표시할 수 없어요. WebGL 2를 지원하는 브라우저에서 하드웨어 가속을 켜고 다시 열어 주세요.',
  )
}
