import {deflateSync} from 'node:zlib'

import {API_HOST, DATASET} from './env.ts'

export const RUN_PREFIX = 'test-'

const api = `${API_HOST}/v2025-02-19/data`
const headers = () => ({'Content-Type': 'application/json'})

export async function query<T>(groq: string, params: Record<string, unknown> = {}): Promise<T> {
  const url = new URL(`${api}/query/${DATASET}`)
  url.searchParams.set('query', groq)
  url.searchParams.set('perspective', 'raw')
  for (const [key, value] of Object.entries(params)) url.searchParams.set(`$${key}`, JSON.stringify(value))
  const res = await fetch(url, {headers: headers()})
  if (!res.ok) throw new Error(`Sanity query ${res.status}: ${await res.text()}`)
  return ((await res.json()) as {result: T}).result
}

export async function mutate(mutations: unknown[]): Promise<void> {
  if (mutations.length === 0) return
  const res = await fetch(`${api}/mutate/${DATASET}?returnIds=true`, {
    method: 'POST',
    headers: headers(),
    body: JSON.stringify({mutations}),
  })
  if (!res.ok) throw new Error(`Sanity mutate ${res.status}: ${await res.text()}`)
}

/** A run-unique id under the e2e prefix; Studio documents are created as drafts of it and never published. */
export const e2eId = (label: string) => `${RUN_PREFIX}${label}-${Math.random().toString(36).slice(2, 8)}`

/** Creates a draft of `type` and returns its published id (the Studio's URL id). */
export async function createDraft(type: string, fields: Record<string, unknown>, label = type) {
  const id = e2eId(label)
  await mutate([{create: {_id: `drafts.${id}`, _type: type, ...fields}}])
  return id
}

// The doc endpoint reads its own writes; a GROQ query can land on a replica a few hundred ms behind.
export async function getDocument<T>(id: string): Promise<T | null> {
  const res = await fetch(`${api}/doc/${DATASET}/${id}`, {headers: headers()})
  if (!res.ok) throw new Error(`Sanity doc ${res.status}: ${await res.text()}`)
  return ((await res.json()) as {documents: T[]}).documents[0] ?? null
}

export const getDraft = <T>(id: string) => getDocument<T>(`drafts.${id}`)

/**
 * A PNG of one random colour: every run uploads bytes no real asset holds, so Sanity's content-hash dedupe
 * can never hand a test an existing asset to rename or delete.
 */
export function uniquePng(width = 64, height = 48): Buffer {
  const [r, g, b] = Array.from({length: 3}, () => Math.floor(Math.random() * 256))
  const row = Buffer.alloc(1 + width * 3)
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3)
  const raw = Buffer.concat(Array.from({length: height}, () => row))
  const chunk = (type: string, data: Buffer) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function crc32(data: Buffer): number {
  let crc = ~0
  for (const byte of data) {
    crc ^= byte
    for (let k = 0; k < 8; k++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1))
  }
  return ~crc >>> 0
}

/** A file payload for `setInputFiles`, named under the e2e prefix. */
export const pngFile = (name: string) => ({
  name: `${RUN_PREFIX}${name}.png`,
  mimeType: 'image/png',
  buffer: uniquePng(),
})
