// What the Deban this build works with is called. The panel's build writes the names in; see
// scripts/build.mjs.
import { BUILD } from '../../worker/deban/build.mjs'

export const APP = BUILD.names

// A Chinese or Japanese name is not followed by the space a Latin one is.
export const spaced = (text) => text.replace(/(测试|測試|テスト) (?=[^\x00-\x7F])/g, '$1')
