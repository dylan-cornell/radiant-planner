import { findTransition, type TransitionSearch, type TransitionMessage } from './transition.ts'

const send = (message: TransitionMessage) => self.postMessage(message)
self.onmessage = ({ data }: MessageEvent<TransitionSearch>) => {
  try {
    send({ result: findTransition(data, (checking) => send({ checking })) })
  } catch (error) {
    send({ error: error instanceof Error ? error.message : 'Could not check transitions.' })
  }
}
