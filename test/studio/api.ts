/** A dataset in memory, answered as the Sanity API does: what a Studio asks to edit documents and assets. */
import {createHash, randomUUID} from 'node:crypto'
import type {IncomingMessage, ServerResponse} from 'node:http'
import {Mutation} from '@sanity/mutator'
import {evaluate, parse} from 'groq-js'

import {DATASET, PROJECT_ID} from './env.ts'

type Doc = {_id: string; _type: string; _rev: string; [field: string]: unknown}
type Listener = {response: ServerResponse; filter: string; params: Record<string, unknown>; result: boolean}

const USER = {
  id: 'tester',
  name: 'Tester',
  displayName: 'Tester',
  email: 'tester@example.com',
  provider: 'sanity',
  role: 'administrator',
  roles: [{name: 'administrator', title: 'Administrator'}],
}

const docs = new Map<string, Doc>()
const files = new Map<string, {body: Buffer; type: string}>()
const listeners = new Set<Listener>()

async function match(filter: string, params: Record<string, unknown>, doc: Doc | null) {
  if (!doc) return false
  const found = await evaluate(parse(`count(*[${filter}]) > 0`, {params}), {dataset: [doc], params})
  return (await found.get()) === true
}

const event = (response: ServerResponse, name: string, data: unknown, id = randomUUID()) =>
  response.write(`id: ${id}\nevent: ${name}\ndata: ${JSON.stringify(data)}\n\n`)

const listenTo = (query: string) => {
  const inside = /^\s*\*\s*\[([^]*?)\]\s*(\{[^]*|\|[^]*|\[[^]*)?$/.exec(query)?.[1]
  return inside?.trim() || 'true'
}

const idsOf = (mutation: Record<string, any>): string[] => {
  const {create, createOrReplace, createIfNotExists, patch} = mutation
  const target = create ?? createOrReplace ?? createIfNotExists ?? patch ?? mutation.delete
  return [target.id ?? target._id]
}

let queue: Promise<unknown> = Promise.resolve()

/** Applies a transaction and tells every listener, one after the other: the order is what the Studio relies on. */
export function transact(mutations: Record<string, any>[], transactionId: string = randomUUID()) {
  const done = queue.then(async () => {
    const timestamp = new Date().toISOString()
    const results = []
    const byDocument = new Map<string, Record<string, any>[]>()
    for (const mutation of mutations)
      for (const id of idsOf(mutation)) byDocument.set(id, [...(byDocument.get(id) ?? []), mutation])
    for (const [id, own] of byDocument) {
      const before = docs.get(id) ?? null
      const stamped = own.map(({create, createOrReplace, createIfNotExists, ...rest}) => {
        const dated = (doc: Record<string, unknown>) => ({_createdAt: timestamp, _updatedAt: timestamp, ...doc})
        if (create) return {create: dated(create)}
        if (createOrReplace) return {createOrReplace: dated(createOrReplace)}
        if (createIfNotExists) return {createIfNotExists: dated(createIfNotExists)}
        return rest
      })
      const applied = new Mutation({
        mutations: stamped as any,
        transactionId,
        resultRev: transactionId,
        previousRev: before?._rev,
        timestamp: new Date(timestamp),
      }).apply(before as any) as Doc | null
      const after = applied && {...applied, _rev: transactionId, _updatedAt: timestamp}
      if (after) docs.set(id, after)
      else docs.delete(id)
      const operation = !before ? 'create' : after ? 'update' : 'delete'
      results.push({id, operation, document: after})
      for (const listener of listeners) {
        const [was, is] = [await match(listener.filter, listener.params, before), await match(listener.filter, listener.params, after)]
        if (!was && !is) continue
        event(listener.response, 'mutation', {
          eventId: `${transactionId}#${id}`,
          documentId: id,
          transactionId,
          transition: was && is ? 'update' : is ? 'appear' : 'disappear',
          identity: USER.id,
          mutations: stamped,
          ...(before && {previousRev: before._rev}),
          resultRev: transactionId,
          timestamp,
          // Mendoza patches that replace the whole document: `null` for one that does not exist.
          effects: {apply: [0, after], revert: [0, before]},
          visibility: 'query',
          operation,
          transactionTotalEvents: byDocument.size,
          transactionCurrentEvent: results.length,
          ...(listener.result && {result: after}),
        })
      }
    }
    return {transactionId, results}
  })
  queue = done.catch(() => undefined)
  return done
}

/** The mutations behind each document action the Studio sends in place of mutations. */
function fromAction(action: Record<string, any>): Record<string, any>[] {
  switch (action.actionType) {
    case 'sanity.action.document.create':
    case 'sanity.action.document.version.create':
      return [{createIfNotExists: action.attributes ?? action.document}]
    case 'sanity.action.document.edit': {
      const published = docs.get(action.publishedId)
      return [
        ...(published && !docs.has(action.draftId)
          ? [{createIfNotExists: {...published, _id: action.draftId}}]
          : []),
        {patch: {id: action.draftId, ...action.patch}},
      ]
    }
    case 'sanity.action.document.publish': {
      const draft = docs.get(action.draftId)
      return draft
        ? [{createOrReplace: {...draft, _id: action.publishedId}}, {delete: {id: action.draftId}}]
        : []
    }
    case 'sanity.action.document.discard':
      return [{delete: {id: action.draftId ?? action.versionId}}]
    default:
      throw new Error(`Unknown action: ${action.actionType}`)
  }
}

async function bodyOf(request: IncomingMessage) {
  const chunks: Buffer[] = []
  for await (const chunk of request) chunks.push(chunk as Buffer)
  return Buffer.concat(chunks)
}

const paramsOf = (url: URL) =>
  Object.fromEntries(
    [...url.searchParams].flatMap(([key, value]) => (key.startsWith('$') ? [[key.slice(1), JSON.parse(value)]] : [])),
  )

async function run(query: string, params: Record<string, unknown>, perspective: string | null) {
  let dataset = [...docs.values()]
  if (perspective === 'published') dataset = dataset.filter((doc) => !doc._id.startsWith('drafts.'))
  else if (perspective && perspective !== 'raw') {
    const drafts = new Set(dataset.flatMap((doc) => (doc._id.startsWith('drafts.') ? [doc._id.slice(7)] : [])))
    dataset = dataset
      .filter((doc) => !drafts.has(doc._id))
      .map((doc) => (doc._id.startsWith('drafts.') ? {...doc, _id: doc._id.slice(7), _originalId: doc._id} : doc))
  }
  // Comments and full text search are not part of groq-js: a list is answered whole.
  const plain = query.replace(/^\s*\/\/.*$/gm, '').replace(/\[@, _id\] match text::query\([^)]*\)/g, 'true')
  return (await evaluate(parse(plain, {params}), {dataset, params, identity: USER.id})).get()
}

/** Answers a request of the Studio or of a test; false when the path is not the API's. */
export async function answer(request: IncomingMessage, response: ServerResponse): Promise<boolean> {
  const url = new URL(request.url!, `http://${request.headers.host}`)
  const image = files.get(url.pathname)
  const path = /^\/v[^/]+(\/.*)$/.exec(url.pathname)?.[1]
  if (!path && !image) return false
  response.setHeader('access-control-allow-origin', request.headers.origin ?? '*')
  response.setHeader('access-control-allow-credentials', 'true')
  response.setHeader('access-control-allow-headers', request.headers['access-control-request-headers'] ?? '*')
  response.setHeader('access-control-allow-methods', 'GET, POST, PUT, PATCH, DELETE, HEAD')
  if (request.method === 'OPTIONS') return (response.writeHead(204).end(), true)
  if (image) return (response.writeHead(200, {'content-type': image.type}).end(image.body), true)
  const json = (value: unknown, status = 200) => {
    response.writeHead(status, {'content-type': 'application/json'}).end(JSON.stringify(value))
    return true
  }
  const [, area, kind, , ...rest] = path!.split('/')
  try {
    if (area === 'users') return json(kind === 'me' ? USER : [USER])
    if (area === 'data' && kind === 'query') {
      const sent = request.method === 'POST' ? JSON.parse(String(await bodyOf(request))) : null
      const query = sent?.query ?? url.searchParams.get('query')
      const params = sent?.params ?? paramsOf(url)
      return json({ms: 1, query, result: await run(query, params, url.searchParams.get('perspective'))})
    }
    if (area === 'data' && kind === 'doc') {
      const ids = decodeURIComponent(rest.join('/')).split(',')
      return json({documents: ids.flatMap((id) => docs.get(id) ?? []), omitted: []})
    }
    if (area === 'data' && kind === 'mutate') {
      const sent = JSON.parse(String(await bodyOf(request)))
      return json(await transact(sent.mutations, sent.transactionId))
    }
    if (area === 'data' && kind === 'actions') {
      const sent = JSON.parse(String(await bodyOf(request)))
      return json(await transact([sent.actions].flat().flatMap(fromAction), sent.transactionId))
    }
    if (area === 'data' && kind === 'listen') {
      response.writeHead(200, {'content-type': 'text/event-stream', 'cache-control': 'no-cache'})
      const listener = {
        response,
        filter: listenTo(url.searchParams.get('query') ?? ''),
        params: paramsOf(url),
        result: url.searchParams.get('includeResult') !== 'false',
      }
      event(response, 'welcome', {listenerName: randomUUID()})
      listeners.add(listener)
      request.on('close', () => listeners.delete(listener))
      return true
    }
    if (area === 'assets') {
      const body = await bodyOf(request)
      const hash = createHash('sha1').update(body).digest('hex')
      const type = request.headers['content-type'] ?? 'image/png'
      const extension = type.split('/')[1]!
      // Every image a test sends is a PNG: its size is in its header.
      const [width, height] = [body.readUInt32BE(16), body.readUInt32BE(20)]
      const _id = `image-${hash}-${width}x${height}-${extension}`
      const asset = {
        _id,
        _type: 'sanity.imageAsset',
        originalFilename: url.searchParams.get('filename') ?? undefined,
        url: `${url.origin}/images/${PROJECT_ID}/${DATASET}/${hash}-${width}x${height}.${extension}`,
        path: `images/${PROJECT_ID}/${DATASET}/${hash}-${width}x${height}.${extension}`,
        size: body.length,
        assetId: hash,
        sha1hash: hash,
        extension,
        mimeType: type,
        metadata: {_type: 'sanity.imageMetadata', dimensions: {width, height, aspectRatio: width / height}},
      }
      files.set(new URL(asset.url).pathname, {body, type})
      await transact([{createIfNotExists: asset}])
      return json({document: docs.get(_id)})
    }
    if (path!.endsWith('/acl') || path!.includes('/grants'))
      return json([{filter: '_id in path("**")', permissions: ['read', 'update', 'create', 'history', 'editHistory', 'publish']}])
    if (path!.includes('/events/documents/')) return json({events: {}})
    if (area === 'data' && kind === 'history') return (response.writeHead(200).end(), true)
    if (path!.endsWith('/preferences')) return json([])
    if (path!.endsWith('/applications')) return json({data: []})
    if (path!.endsWith('/announcements') || path === '/features') return json([])
    if (path === '/intake/telemetry-status') return json({status: 'denied'})
    if (path === '/ping' || (area === 'data' && kind === 'ping')) return json({})
    if (path!.endsWith('/datasets')) return json([{name: 'test', aclMode: 'public'}])
    if (/^\/projects\/[^/]+$/.test(path!))
      return json({id: 'finder', displayName: 'Finder', organizationId: 'org', members: [], features: [], metadata: {}})
  } catch (error) {
    return json({error: {description: String(error)}, message: String(error)}, 400)
  }
  if (process.env.DEBUG) console.log('404:', request.method, url.pathname)
  return json({message: 'Not found'}, 404)
}
