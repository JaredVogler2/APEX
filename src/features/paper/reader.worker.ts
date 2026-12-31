import type { GrayImage } from './align'
import { scan } from './scan'

self.onmessage = (event: MessageEvent<GrayImage>) => {
  self.postMessage(scan(event.data))
}
