# Contributing

Follow the shared [contributing guide](https://github.com/brun-network/.github/blob/main/CONTRIBUTING.md): commits, branches, pull requests, changelog, releases. This page adds what is particular to this plugin.

## Tests

Node 22.18 or later.

```sh
npm install
npx playwright install chromium   # once
npm test               # the pure logic, in Node
npm run test:browser   # the field in a real Studio, in Chromium, on a computer and a phone screen
npm run check          # typecheck, unit tests, build, package lint
npm run studio         # that Studio, on http://localhost:4399
```

The Studio of the tests talks to `test/studio/api.ts`, a Sanity API held in memory: no account, no project, nothing leaves your computer. It forgets everything when it stops. To open it by hand, set a token first, in the console of the page:

```js
localStorage.setItem('__studio_auth_token_finder', JSON.stringify({token: 'test', time: new Date().toISOString()}))
```

An upload, a listener or a rule of access that only the real API has is out of its reach: try a change to these in a real project too.

`CHROMIUM=/path/to/chromium` uses a browser already there.

## Where things are

| File | Role |
| --- | --- |
| `src/define-finder-field.ts` | The schema field |
| `src/components/finder.tsx` | The open level, the uploads and every write |
| `src/components/finder-level.tsx` | One level: selection, menus, dialogs, keyboard |
| `src/components/finder-grid.tsx`, `finder-tiles.tsx` | The tiles and rows, and their drag |
| `src/components/member-form.tsx` | The form of a member, at any depth |
| `src/components/use-*.ts` | Assets, clipboard, uploads, view, zoom, prepared previews |
| `src/lib/` | Pure functions, tested in Node: paths, moves, order, names, validation |

Every patch is computed on the value as it is when it is sent, and written on key paths: an edit made elsewhere at the same time is kept.

Use what Sanity exports as public or beta, never what it marks as internal, and let a type's own preview, input and options do the work: that is what keeps other plugins compatible.
