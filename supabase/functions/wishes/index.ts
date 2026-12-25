import { createClient } from 'npm:@supabase/supabase-js@2.121.0'

const admin = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
const db = createClient(Deno.env.get('SUPABASE_URL')!, admin, {
  auth: { persistSession: false, autoRefreshToken: false },
})
const utf8 = new TextEncoder()
const key = crypto.subtle.importKey(
  'raw',
  utf8.encode('best-wishes/session/v1/' + admin),
  { name: 'HMAC', hash: 'SHA-256' },
  false,
  ['sign', 'verify'],
)
const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-session',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

function respond(data: unknown, status = 200) {
  return Response.json(data, { status, headers })
}

async function session() {
  const value = crypto.randomUUID() + '.' + (Date.now() + 30 * 86400000)
  const signature = await crypto.subtle.sign('HMAC', await key, utf8.encode(value))
  return value + '.' + btoa(String.fromCharCode(...new Uint8Array(signature)))
}

async function actor(token: string) {
  if (!/^[0-9a-f-]{36}\.\d{13}\.[A-Za-z0-9+/]{43}=$/.test(token)) return null
  const [id, expire, sig] = token.split('.')
  if (Number(expire) < Date.now()) return null
  const bytes = Uint8Array.from(atob(sig), (v) => v.charCodeAt(0))
  return (await crypto.subtle.verify('HMAC', await key, bytes, utf8.encode(id + '.' + expire)))
    ? id
    : null
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers })
  if (req.method !== 'POST') return respond(null, 405)
  if (
    !req.headers.get('content-type')?.startsWith('application/json') ||
    Number(req.headers.get('content-length')) > 8192
  )
    return respond(null, 400)
  try {
    const raw = await req.text()
    if (raw.length > 8192) return respond(null, 413)
    const body = JSON.parse(raw)
    if (body?.operation === 'session') return respond({ session: await session() })
    const id = await actor(req.headers.get('x-session') || '')
    if (!id) return respond(null, 401)
    if (!['read', 'report', 'submit'].includes(body?.operation) || !body.payload)
      return respond(null, 400)
    const { data, error } = await db.rpc('wish_action', {
      actor_id: id,
      operation: body.operation,
      payload: body.payload,
    })
    if (error) {
      if (error.message === 'limited') return respond(null, 429)
      if (error.message === 'conflict') return respond(null, 409)
      if (error.message === 'invalid' || error.code.startsWith('22')) return respond(null, 400)
      return respond(null, 503)
    }
    return respond(data)
  } catch (error) {
    return respond(null, error instanceof SyntaxError ? 400 : 503)
  }
})
