/**
 * ★★★ 数据接入点 ★★★
 *
 * 当前使用真实数据 `questions.json`（由 `web/scripts/extract.mjs` 生成）。
 *
 * 如果要临时切回 mock 数据（例如真数据还没生成时做前端联调），
 * **只需要把下面这一行的 'questions.json' 改成 'questions.mock.json'**，
 * 其它任何文件都不需要动。
 *
 *   import raw from './questions.json'   ← 改这一行
 */
import raw from './questions.json'

export const DATA_SOURCE = 'real'

export default raw
