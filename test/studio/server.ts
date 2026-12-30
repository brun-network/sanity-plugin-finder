/** Builds the lab Studio, then serves it with its API: `npm run studio`, or Playwright before the specs. */
import {readFile, rm} from 'node:fs/promises'
import {createServer} from 'node:http'
import {extname, join} from 'node:path'
import {build} from 'esbuild'

import {answer} from './api.ts'
import {API_HOST, DATASET, PORT, PROJECT_ID} from './env.ts'

const out = join(import.meta.dirname, 'dist')
await rm(out, {recursive: true, force: true})
await build({
  entryPoints: {studio: join(import.meta.dirname, 'studio.tsx')},
  outdir: out,
  bundle: true,
  splitting: true,
  format: 'esm',
  jsx: 'automatic',
  target: 'chrome140',
  logLevel: 'error',
  loader: {'.woff2': 'file', '.svg': 'file', '.png': 'file'},
  define: {
    'process.env.NODE_ENV': '"development"',
    'process.env': '{}',
    '__CONFIG__': JSON.stringify({projectId: PROJECT_ID, dataset: DATASET, apiHost: API_HOST}),
  },
})

// Over HTTP/1.1 a browser opens 6 connections to a host, and each listener keeps one: they get a host each.
const LISTENERS = `<script>{
  const {fetch} = window
  let opened = 0
  window.fetch = (input, init) =>
    fetch(/\\/listen\\//.test(input) ? String(input).replace('//', () => '//l' + ++opened + '.') : input, init)
}</script>`

const PAGE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Finder lab</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/studio.css"><link rel="icon" href="data:,">
${LISTENERS}<style>html,body,#sanity{height:100%;margin:0}</style></head>
<body><div id="sanity"></div><script type="module" src="/studio.js"></script></body></html>`
const TYPES: Record<string, string> = {'.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2'}

createServer(async (request, response) => {
  if (await answer(request, response)) return
  const {pathname} = new URL(request.url!, API_HOST)
  const type = TYPES[extname(pathname)]
  const body = type && (await readFile(join(out, pathname)).catch(() => null))
  if (type && !body) return void response.writeHead(404).end()
  response.writeHead(200, {'content-type': type || 'text/html'}).end(body || PAGE)
}).listen(PORT, () => console.log(`Finder lab on ${API_HOST}`))
