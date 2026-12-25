import {
  findTransition,
  sizeTransitions,
  type TransitionSearch,
  type TransitionMessage,
  type SizingMessage,
} from './transition.ts'
import type { Plan } from './model.ts'

const send = (message: TransitionMessage | SizingMessage) => self.postMessage(message)
self.onmessage = ({ data }: MessageEvent<TransitionSearch | { plan: Plan }>) => {
  try {
    if ('id' in data) {
      send({ result: findTransition(data, (checking) => send({ checking })) })
    } else {
      send({ sizes: sizeTransitions(data.plan, (bank, checking) => send({ bank, checking })) })
    }
  } catch (error) {
    send({ error: error instanceof Error ? error.message : 'Could not check transitions.' })
  }
}
