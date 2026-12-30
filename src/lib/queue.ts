/** Runs tasks at most `limit` at a time, in the order they came. */
export function createQueue(limit: number) {
  const waiting: (() => void)[] = []
  let running = 0
  return async function enqueue<T>(task: () => Promise<T>): Promise<T> {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve))
    else running++
    try {
      return await task()
    } finally {
      const next = waiting.shift()
      if (next) next()
      else running--
    }
  }
}
