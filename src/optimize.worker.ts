import { compare } from './optimize.ts'
import type { Search } from './optimize.ts'

self.onmessage = ({ data }: MessageEvent<Search>) => {
  try {
    self.postMessage(compare(data))
  } catch (error) {
    self.postMessage({ error: error instanceof Error ? error.message : 'Could not compare layouts.' })
  }
}
