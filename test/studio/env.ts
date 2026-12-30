export const PROJECT_ID = 'finder'
export const DATASET = 'test'
export const PORT = Number(process.env.PORT ?? 4399)
/** The Studio reaches its API at `<project>.<host>`: Chromium resolves every `*.localhost` to this machine. */
export const API_HOST = `http://localhost:${PORT}`
export const TOKEN = 'test-token'
