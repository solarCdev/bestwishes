import type { Hue } from './lanterns'

export type Wish = {
  id: string
  content: string
  nickname: string | null
  color: Hue
  created_at: string
}
export function stored(key: string, value?: string) {
  try {
    if (value !== undefined) localStorage.setItem(key, value)
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const url = import.meta.env.VITE_SUPABASE_URL
let token = stored('wishes:session') || ''
const recent: string[] = []
export function remember(id: string) {
  if (recent.includes(id)) recent.splice(recent.indexOf(id), 1)
  recent.unshift(id)
  if (recent.length > 20) recent.pop()
}

export async function request(
  operation: 'read' | 'submit' | 'report',
  payload: object = {},
  signal?: AbortSignal,
) {
  if (!url) throw Error('소원 저장소가 연결되지 않았어요.')
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort)
  const timeout = setTimeout(abort, 12000)
  async function post(action: string, body: object = {}) {
    const r = await fetch(url + '/functions/v1/wishes', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'X-Session': token },
      body: JSON.stringify({ operation: action, payload: body }),
    })
    if (r.status === 401) {
      token = ''
      throw Error('세션이 만료됐어요. 다시 시도해 주세요.')
    }
    if (r.status === 429) throw Error('잠시 쉬었다가 1분 뒤에 다시 시도해 주세요.')
    if (r.status === 409) throw Error('이미 처리된 요청이에요. 내용을 확인해 주세요.')
    if (r.status === 400) throw Error('입력한 소원을 다시 확인해 주세요.')
    if (!r.ok) throw Error('소원 저장소에 연결할 수 없어요. 다시 시도해 주세요.')
    return await r.json()
  }
  try {
    if (!token || Number(token.split('.')[1]) <= Date.now()) {
      token = (await post('session')).session
      stored('wishes:session', token)
    }
    return await post(operation, operation === 'read' ? { excluded: recent } : payload)
  } catch (error) {
    if (controller.signal.aborted) throw Error('응답이 늦어지고 있어요. 다시 시도해 주세요.')
    if (error instanceof TypeError || error instanceof SyntaxError)
      throw Error('연결을 확인하고 다시 시도해 주세요.')
    throw error
  } finally {
    clearTimeout(timeout)
    signal?.removeEventListener('abort', abort)
  }
}
