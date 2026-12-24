// エヒロイの中継（Cloudflare Workers）。GitHub Pages のページからはアメブロのページを直接読めない（CORS）ため、ここで代わりに読む。
// 中継するのは次の 2 つだけ（2026-12-24 ユーザー決定「おすすめで」: 自分用・まずアメブロ・Instagram は自動で取らない）。
//   GET /entry?url=<アメブロの記事 URL>   … その 1 ページを読み、本文に載った画像の URL を返す
//   GET /image?u=<stat.ameba.jp の画像 URL> … その画像 1 枚を返す
//
// Why not 何でも中継できる形（?url= に任意の URL）: 公開の中継（オープンプロキシ）になり、ほかのサイトへの攻撃や無断収集に使われる。
//   読み先は ameblo.jp の記事ページと stat.ameba.jp の投稿画像に限り、URL は組み立て直してから読む（クエリや別のパスを通さない）。
// Why not 記事の一覧やブログ全体をたどる: 1 回の操作で読むのは、本人が貼った 1 ページだけにする（巡回・一括取得はしない）。
// Why not リダイレクトをたどる: たどった先が ameblo.jp の外になりうる。redirect: 'manual' で止め、エラーとして返す。

export const DEFAULT_ORIGINS = ['https://yoheykondo.github.io']
const UA = 'e-hiroi-relay/1.0 (personal use; reads one page per request)'
const MAX_HTML = 3 * 1024 * 1024
const MAX_IMAGE = 25 * 1024 * 1024
const MAX_IMAGES = 300
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

const ENTRY_HOSTS = ['ameblo.jp', 's.ameblo.jp']
const ENTRY_PATH = /^\/([A-Za-z0-9_-]{1,64})\/entry-(\d{6,15})\.html$/
// /user_images/20140915/22/<ブログID>/13/35/j/o0170017013067931301.jpg
const IMAGE_PATH = /^\/user_images\/(\d{8})\/(\d{2})\/([A-Za-z0-9_-]{1,64})\/([0-9a-f]{2})\/([0-9a-f]{2})\/([a-z])\/([A-Za-z0-9_-]{1,80})\.(jpe?g|png|gif|webp)$/i

function safeUrl(raw) {
  try {
    return new URL(String(raw ?? '').trim())
  } catch {
    return null
  }
}

// アメブロの記事 URL を確かめ、読む URL を組み立て直す（クエリ・# は捨てる）
export function parseEntryUrl(raw) {
  const u = safeUrl(raw)
  if (!u || !['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port) return null
  if (!ENTRY_HOSTS.includes(u.hostname.toLowerCase())) return null
  const m = u.pathname.match(ENTRY_PATH)
  if (!m) return null
  return { blogId: m[1], entryId: m[2], url: `https://ameblo.jp/${m[1]}/entry-${m[2]}.html` }
}

// 投稿画像の URL を確かめ、元の大きさの URL にそろえる。
// 小さい版は t<幅高さ8桁>_<番号> という名前で、元の大きさは o<番号>（アメブロの記事の「拡大」リンクがその形）。
// Why not ?caw= などのクエリを残す: 縮小した版になるうえ、組み立て直さない値を読み先に渡さないため捨てる。
export function parseImageUrl(raw) {
  const u = safeUrl(typeof raw === 'string' && raw.startsWith('//') ? 'https:' + raw : raw)
  if (!u || !['https:', 'http:'].includes(u.protocol) || u.username || u.password || u.port) return null
  if (u.hostname.toLowerCase() !== 'stat.ameba.jp') return null
  const m = u.pathname.match(IMAGE_PATH)
  if (!m) return null
  const file = m[7].replace(/^t\d{8}_(\d+)$/, 'o$1')
  const path = `/user_images/${m[1]}/${m[2]}/${m[3]}/${m[4]}/${m[5]}/${m[6]}/${file}.${m[8]}`
  return { blogId: m[3], url: `https://stat.ameba.jp${path}` }
}

export function decodeEntities(s) {
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeChar(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeChar(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
}
function safeChar(n) {
  return Number.isInteger(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : ''
}

// 記事の本文の要素だけを切り出す。見つからなければ null（そのときはページ全体から、記事のブログ ID の画像だけを拾う）
export function sliceEntryBody(html) {
  const mark = html.search(/data-uranus-component=["']entryBody["']|\bid=["']entryBody["']/)
  if (mark < 0) return null
  const start = html.lastIndexOf('<', mark)
  const tag = (html.slice(start).match(/^<([a-zA-Z][a-zA-Z0-9]*)/) || [])[1]
  if (!tag) return null
  const re = new RegExp(`<(/?)${tag}\\b[^>]*?(/?)>`, 'gi')
  re.lastIndex = start
  let depth = 0
  let m
  while ((m = re.exec(html))) {
    if (m[1]) depth--
    else if (!m[2]) depth++
    if (depth === 0) return html.slice(start, re.lastIndex)
  }
  return html.slice(start)
}

export function extractTitle(html) {
  const og = html.match(/<meta\b[^>]*\bproperty=["']og:title["'][^>]*>/i)
  const content = og && og[0].match(/\bcontent=["']([^"']*)["']/i)
  const raw = content ? content[1] : (html.match(/<title>([\s\S]*?)<\/title>/i) || [])[1] || ''
  return decodeEntities(raw).replace(/\s+/g, ' ').trim().slice(0, 200)
}

// 本文に載った投稿画像の URL を、出てきた順に重ねずに返す
export function extractImages(html, blogId) {
  const region = sliceEntryBody(html) || html
  const out = []
  const seen = new Set()
  const re = /\b(?:src|data-src|data-original|href)\s*=\s*(["'])(.*?)\1/gi
  let m
  while ((m = re.exec(region)) && out.length < MAX_IMAGES) {
    const img = parseImageUrl(decodeEntities(m[2]))
    // ほかの人の記事の画像（関連記事のサムネイルなど）は拾わない
    if (!img || img.blogId.toLowerCase() !== String(blogId).toLowerCase() || seen.has(img.url)) continue
    seen.add(img.url)
    out.push(img.url)
  }
  return out
}

export function allowedOrigins(env) {
  const list = String((env && env.ALLOWED_ORIGINS) || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, ''))
    .filter(Boolean)
  return list.length ? list : DEFAULT_ORIGINS
}

// 文字列の長さ以外で、どこまで一致したかが時間に出ないように比べる
export function sameKey(a, b) {
  const x = new TextEncoder().encode(String(a ?? ''))
  const y = new TextEncoder().encode(String(b ?? ''))
  let diff = x.length ^ y.length
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0)
  return diff === 0
}

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'X-Access-Key',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  }
}

function json(body, status, origin) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...cors(origin) },
  })
}

async function readLimited(res, max) {
  const len = Number(res.headers.get('Content-Length') || 0)
  if (len > max) return null
  const buf = await res.arrayBuffer()
  return buf.byteLength > max ? null : buf
}

async function handleEntry(params, origin, fetchImpl) {
  const entry = parseEntryUrl(params.get('url'))
  if (!entry) return json({ error: 'アメブロの記事の URL（https://ameblo.jp/〇〇/entry-数字.html）ではありません' }, 400, origin)
  const res = await fetchImpl(entry.url, {
    redirect: 'manual',
    headers: { 'User-Agent': UA, Accept: 'text/html' },
    cf: { cacheTtl: 300, cacheEverything: true },
  })
  if (res.status !== 200) return json({ error: `記事を読めませんでした（HTTP ${res.status}）。公開をやめた記事や、URL の間違いかもしれません` }, 502, origin)
  if (!/text\/html/i.test(res.headers.get('Content-Type') || '')) return json({ error: '記事のページではありませんでした' }, 502, origin)
  const buf = await readLimited(res, MAX_HTML)
  if (!buf) return json({ error: '記事のページが大きすぎて読めませんでした' }, 502, origin)
  const html = new TextDecoder('utf-8').decode(buf)
  return json({ blogId: entry.blogId, entryId: entry.entryId, url: entry.url, title: extractTitle(html), images: extractImages(html, entry.blogId) }, 200, origin)
}

async function handleImage(params, origin, fetchImpl) {
  const img = parseImageUrl(params.get('u'))
  if (!img) return json({ error: 'アメブロの投稿画像の URL ではありません' }, 400, origin)
  const res = await fetchImpl(img.url, {
    redirect: 'manual',
    // 画像が載っているブログのページから読んだときと同じ参照元を付ける
    headers: { 'User-Agent': UA, Accept: 'image/*', Referer: `https://ameblo.jp/${img.blogId}/` },
    cf: { cacheTtl: 86400, cacheEverything: true },
  })
  if (res.status !== 200) return json({ error: `画像を読めませんでした（HTTP ${res.status}）` }, 502, origin)
  const type = (res.headers.get('Content-Type') || '').split(';')[0].trim().toLowerCase()
  // Why not 何でも返す: SVG や HTML を返すと、中のスクリプトが動く余地がある。写真の形式だけにする
  if (!IMAGE_TYPES.includes(type)) return json({ error: '画像ではありませんでした' }, 502, origin)
  const buf = await readLimited(res, MAX_IMAGE)
  if (!buf) return json({ error: '画像が大きすぎます（25MB まで）' }, 502, origin)
  return new Response(buf, {
    status: 200,
    headers: {
      'Content-Type': type,
      'Cache-Control': 'private, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'",
      ...cors(origin),
    },
  })
}

export async function handle(request, env, fetchImpl = fetch) {
  const origin = (request.headers.get('Origin') || '').replace(/\/+$/, '')
  // Why not Origin なしも通す: ブラウザ以外（curl など）から中継を使わせない。本当の鍵は ACCESS_KEY
  if (!origin || !allowedOrigins(env).includes(origin)) {
    return new Response('forbidden', { status: 403, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  }
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(origin) })
  if (request.method !== 'GET') return json({ error: 'GET だけを受け付けます' }, 405, origin)
  const key = env && env.ACCESS_KEY
  if (typeof key !== 'string' || key.length < 16) {
    return json({ error: '中継の合言葉（ACCESS_KEY）が設定されていないか、短すぎます（16 文字以上）' }, 500, origin)
  }
  if (!sameKey(request.headers.get('X-Access-Key'), key)) return json({ error: '合言葉が違います' }, 401, origin)
  const url = new URL(request.url)
  try {
    if (url.pathname === '/entry') return await handleEntry(url.searchParams, origin, fetchImpl)
    if (url.pathname === '/image') return await handleImage(url.searchParams, origin, fetchImpl)
  } catch {
    return json({ error: '読み込みに失敗しました。少し待ってからやり直してください' }, 502, origin)
  }
  return json({ error: 'ありません' }, 404, origin)
}

export default {
  fetch(request, env) {
    return handle(request, env)
  },
}
