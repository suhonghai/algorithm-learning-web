/**
 * 在 node:vm 里模拟 iframe 环境跑一次沙箱 runner。
 * 供 sandbox-smoke.mjs 和 realdata-check.mjs 共用。
 *
 * 注意：TODO 骨架里可能有死循环（比如 `while (left < right) { ... }` 没写 right++），
 * 所以这里必须带超时 —— 用 vm.Script 的 timeout 选项，和浏览器里
 * 「主线程 setTimeout 掐掉 iframe」是同一个思路。
 */
import vm from 'node:vm'
import { buildRunnerSource } from '../src/utils/sandboxRunner.js'

const DEFAULT_VM_TIMEOUT = 3000

/**
 * @param {object} opts
 * @param {string} opts.code
 * @param {string} opts.entryFn
 * @param {string[]} [opts.helpers]
 * @param {any[]} [opts.args]
 * @param {string} [opts.check]     'return' | 'mutate' | 'class'
 * @param {string} [opts.className]
 * @param {any[]} [opts.ctorArgs]
 * @param {Array} [opts.ops]
 * @param {string} [opts.runId]
 * @param {number} [opts.timeout]
 * @returns {object} runner 回传的消息
 */
export function runInVm({
  code,
  entryFn,
  helpers = [],
  args = [],
  check = 'return',
  className = null,
  ctorArgs = [],
  ops = [],
  runId = 'test-run',
  messageRunId = null,
  timeout = DEFAULT_VM_TIMEOUT,
}) {
  const outbox = []
  const listeners = []

  // 注意：不要把 Function / Object / Array 等内建对象从 Node realm 灌进来，
  // 否则 vm 里 new Function 创建的函数会落到 Node realm，
  // 全局标识符（如 console）解析到的是 Node 的全局而不是沙箱的全局。
  const ctxObj = {
    console: { log() {}, info() {}, warn() {}, error() {}, debug() {} },
  }
  ctxObj.window = ctxObj
  ctxObj.parent = {
    postMessage(msg) {
      outbox.push(msg)
    },
  }
  ctxObj.addEventListener = (type, fn) => {
    if (type === 'message') listeners.push(fn)
  }

  vm.createContext(ctxObj)
  vm.runInContext(buildRunnerSource(runId), ctxObj, { filename: 'sandbox-runner.js' })

  if (!outbox.find((m) => m.ready)) throw new Error('runner 没有发出 ready 信号')

  // 把消息派发放进 vm 里执行，才能用 vm.Script 的 timeout 掐住死循环
  ctxObj.__dispatch = (msg) => {
    for (const fn of listeners) fn({ data: msg })
  }
  ctxObj.__msg = {
    type: 'run',
    // messageRunId 用来模拟「迟到的旧消息」：消息里的 runId 与 runner 自身的不一致
    runId: messageRunId === null ? runId : messageRunId,
    code,
    entryFn,
    helpers,
    args,
    check,
    className,
    ctorArgs,
    ops,
  }

  try {
    new vm.Script('__dispatch(__msg)').runInContext(ctxObj, { timeout })
  } catch (e) {
    if (e && (e.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT' || /Script execution timed out/.test(e.message || ''))) {
      return {
        ok: false,
        timeout: true,
        error: `执行超时（超过 ${timeout}ms，可能存在死循环）`,
        logs: [],
        duration: timeout,
        runId,
      }
    }
    throw e
  }

  const result = outbox.find((m) => !m.ready)
  if (!result) {
    return {
      ok: false,
      error: 'runner 没有回传结果（消息里的 runId 与 runner 不匹配时会被忽略）',
      logs: [],
      duration: 0,
      runId,
    }
  }
  return result
}
