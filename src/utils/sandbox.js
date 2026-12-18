/**
 * 浏览器内 JS 代码沙箱运行器（主线程侧）。
 *
 * 设计要点：
 *  1. hidden iframe + `srcdoc` + `sandbox="allow-scripts"`（**不给 allow-same-origin**）
 *     → iframe 处于 opaque origin，用户代码无法触碰父页面 DOM / cookie / localStorage。
 *  2. 每次运行创建 **独立的 iframe**，因此：
 *       - 并发运行互不干扰（每条消息都带 runId，旧消息无法污染新结果）
 *       - 某一条用例死循环时，只销毁那一个 iframe，不影响其它用例
 *  3. 主线程 setTimeout 超时保护（默认 3000ms）：未收到回传即销毁 iframe 并报
 *     「执行超时（可能存在死循环）」。这是防止用户代码把页面卡死的关键。
 *  4. iframe 构造失败 / 崩溃时同样能恢复，不会白屏。
 */
import { buildRunnerSource } from './sandboxRunner.js'

const DEFAULT_TIMEOUT = 3000

let runSeq = 0

function nextRunId() {
  runSeq += 1
  return `run-${Date.now().toString(36)}-${runSeq}`
}

/** 把 runner 源码包成一个完整的 html 文档 */
function buildRunnerHtml(runId) {
  const src = buildRunnerSource(runId)
  return (
    '<!DOCTYPE html><html><head><meta charset="utf-8">' +
    '<script>' +
    src +
    '<\/script></head><body></body></html>'
  )
}

/**
 * 在沙箱里执行一段代码并取回结果。
 *
 * 支持三种用例模式（由 `check` 决定，缺省为 'return'）：
 *   'return'  比较入口函数的返回值
 *   'mutate'  入口函数原地修改 args[0]，比较修改后的 args[0]
 *   'class'   new className(...ctorArgs) 后按 ops 顺序调用方法
 *
 * @param {object} options
 * @param {string} options.code          用户代码
 * @param {string} options.entryFn       入口函数名
 * @param {string[]} [options.helpers]   需要注入的辅助定义：'TreeNode' | 'ListNode'
 * @param {any[]} [options.args]         调用入口函数的实参（可含 __tree__ / __list__ 标记）
 * @param {string} [options.check]       'return' | 'mutate' | 'class'
 * @param {string} [options.className]   class 模式的类名
 * @param {any[]} [options.ctorArgs]     class 模式的构造参数
 * @param {Array} [options.ops]          class 模式的操作列表
 * @param {number} [options.timeout]     超时毫秒数，默认 3000
 * @returns {Promise<{ok: boolean, value?: any, values?: any[], error?: string, logs: string[], duration: number, timeout?: boolean}>}
 */
export function runInSandbox({
  code = '',
  entryFn = null,
  helpers = [],
  args = [],
  check = 'return',
  className = null,
  ctorArgs = [],
  ops = [],
  timeout = DEFAULT_TIMEOUT,
}) {
  return new Promise((resolve) => {
    if (typeof document === 'undefined') {
      resolve({ ok: false, error: '当前环境不支持沙箱（缺少 document）', logs: [], duration: 0 })
      return
    }

    const runId = nextRunId()
    const iframe = document.createElement('iframe')
    let settled = false
    let timer = null
    let readyTimer = null

    iframe.setAttribute('sandbox', 'allow-scripts')
    iframe.setAttribute('aria-hidden', 'true')
    iframe.setAttribute('title', 'code-sandbox')
    iframe.style.cssText = 'position:absolute;width:0;height:0;border:0;visibility:hidden;display:none;'
    iframe.srcdoc = buildRunnerHtml(runId)

    function cleanup() {
      if (timer) {
        clearTimeout(timer)
        timer = null
      }
      if (readyTimer) {
        clearTimeout(readyTimer)
        readyTimer = null
      }
      window.removeEventListener('message', onMessage)
      try {
        iframe.remove()
      } catch (e) {
        /* ignore */
      }
    }

    function finish(payload) {
      if (settled) return
      settled = true
      cleanup()
      resolve({ logs: [], duration: 0, ...payload })
    }

    function onMessage(event) {
      // iframe 是 opaque origin，event.origin 会是 "null"，只能靠 source + runId 校验
      if (event.source !== iframe.contentWindow) return
      const data = event.data
      if (!data || typeof data !== 'object') return
      if (data.runId !== runId) return // 旧运行的迟到消息，丢弃

      if (data.ready) {
        // runner 已就绪，正式下发任务
        if (readyTimer) {
          clearTimeout(readyTimer)
          readyTimer = null
        }
        try {
          iframe.contentWindow.postMessage(
            { type: 'run', runId, code, entryFn, helpers, args, check, className, ctorArgs, ops },
            '*',
          )
        } catch (e) {
          finish({ ok: false, error: '沙箱通信失败：' + (e && e.message ? e.message : e), logs: [], duration: 0 })
        }
        return
      }

      finish({
        ok: !!data.ok,
        value: data.value,
        values: data.values,
        error: data.error,
        logs: Array.isArray(data.logs) ? data.logs : [],
        duration: typeof data.duration === 'number' ? data.duration : 0,
        fnName: data.fnName,
        usedFallback: !!data.usedFallback,
      })
    }

    window.addEventListener('message', onMessage)

    timer = setTimeout(() => {
      finish({
        ok: false,
        timeout: true,
        error: `执行超时（超过 ${timeout}ms，可能存在死循环）`,
        logs: [],
        duration: timeout,
      })
    }, timeout)

    // runner 没能在合理时间内握手 → iframe 构造失败 / 脚本崩了，回收掉不让页面卡住
    readyTimer = setTimeout(() => {
      finish({
        ok: false,
        error: '沙箱初始化失败（iframe 未能启动）',
        logs: [],
        duration: 0,
      })
    }, Math.min(timeout, 2000))

    iframe.addEventListener('error', () => {
      finish({ ok: false, error: '沙箱 iframe 加载失败', logs: [], duration: 0 })
    })

    try {
      document.body.appendChild(iframe)
    } catch (e) {
      finish({ ok: false, error: '沙箱创建失败：' + (e && e.message ? e.message : e), logs: [], duration: 0 })
    }
  })
}

/**
 * 跑一组测试用例。每条用例使用独立 iframe，互不影响（用户代码若修改了入参也不会污染下一条）。
 *
 * 每条用例支持三种 `check` 模式（缺省 'return'）：
 *   'return'  比较入口函数的返回值
 *   'mutate'  比较 args[0] 被入口函数原地修改后的值
 *   'class'   new className(...ctorArgs) 后按 ops 顺序调用，只有带 expect 的 op 才比对
 *
 * @param {object} options
 * @param {string} options.code
 * @param {string} options.entryFn
 * @param {string[]} [options.helpers]
 * @param {Array} options.tests
 * @param {number} [options.timeout]
 * @returns {Promise<Array>} 每个元素为 { label, args, expected, actual, pass, error, logs, duration, steps? }
 */
export async function runTests({ code, entryFn, helpers = [], tests = [], timeout = DEFAULT_TIMEOUT }) {
  const list = Array.isArray(tests) ? tests : []
  return Promise.all(
    list.map(async (test) => {
      const started = performance.now()
      const check = test.check || 'return'
      const res = await runInSandbox({
        code,
        entryFn,
        helpers,
        args: test.args || [],
        check,
        className: test.className || null,
        ctorArgs: test.ctorArgs || [],
        ops: test.ops || [],
        timeout,
      })
      const duration = res.duration || Math.round(performance.now() - started)

      // ---- class 模式：逐步比对 ----
      if (check === 'class') {
        const expects = (test.ops || [])
          .filter((op) => op && Object.prototype.hasOwnProperty.call(op, 'expect'))
          .map((op) => ({ op: op.op, expected: deserializeValue(op.expect) }))
        const values = Array.isArray(res.values) ? res.values : []
        const steps = expects.map((e, i) => {
          const actual = values[i] ? deserializeValue(values[i].value) : undefined
          return {
            op: e.op,
            expected: e.expected,
            actual,
            pass: values[i] ? deepEqual(actual, e.expected) : false,
          }
        })
        return {
          label: test.label || '',
          args: test.args || [],
          expected: undefined,
          actual: undefined,
          steps,
          pass: res.ok && steps.every((s) => s.pass),
          error: res.error || null,
          timeout: !!res.timeout,
          logs: res.logs || [],
          duration,
          fnName: res.fnName,
          usedFallback: !!res.usedFallback,
          check,
        }
      }

      // ---- return / mutate 模式：比较单个值 ----
      const actual = res.ok ? deserializeValue(res.value) : undefined
      const expected = deserializeValue(test.expected)
      const pass = res.ok ? deepEqual(actual, expected) : false
      return {
        label: test.label || '',
        args: test.args || [],
        expected,
        actual,
        pass,
        error: res.error || null,
        timeout: !!res.timeout,
        logs: res.logs || [],
        duration,
        fnName: res.fnName,
        usedFallback: !!res.usedFallback,
        check,
      }
    }),
  )
}

const TYPE_KEY = '@@type'

/**
 * 把沙箱回传的序列化结果还原成普通 JS 值。
 * 约定（与 sandboxRunner.js 中的 serialize 一一对应）：
 *   { "@@type": "undefined" }      -> undefined
 *   { "@@type": "nan" }            -> NaN
 *   { "@@type": "infinity" }       -> Infinity
 *   { "@@type": "-infinity" }      -> -Infinity
 *   { "@@type": "bigint"|"symbol"|"function"|"circular"|"object", value }
 *   { "@@type": "TreeNode", tree } ->  层序数组
 *   { "@@type": "ListNode", list } ->  链表值数组
 */
export function deserializeValue(v) {
  if (v === null || typeof v !== 'object') return v
  if (Array.isArray(v)) return v.map(deserializeValue)

  const kind = v[TYPE_KEY]
  if (kind === 'undefined') return undefined
  if (kind === 'nan') return NaN
  if (kind === 'infinity') return Infinity
  if (kind === '-infinity') return -Infinity
  if (kind === 'bigint' || kind === 'symbol') return v.value
  if (kind === 'function') return `[Function ${v.value || 'anonymous'}]`
  if (kind === 'circular') return '[Circular]'
  if (kind === 'TreeNode') return { __node: 'TreeNode', tree: v.tree }
  if (kind === 'ListNode') return { __node: 'ListNode', list: v.list }
  if (kind === 'object') return `[${v.ctor || 'Object'}]`

  const out = {}
  for (const key of Object.keys(v)) {
    if (key === TYPE_KEY) continue
    out[key] = deserializeValue(v[key])
  }
  return out
}

/** 深比较：数字允许 1e-9 的相对误差（浮点题需要），NaN === NaN 视为相等 */
export function deepEqual(a, b) {
  if (a === b) return true
  if (typeof a === 'number' && typeof b === 'number') {
    if (Number.isNaN(a) && Number.isNaN(b)) return true
    const diff = Math.abs(a - b)
    return diff <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b))
  }
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false
    if (a.length !== b.length) return false
    for (let i = 0; i < a.length; i++) {
      if (!deepEqual(a[i], b[i])) return false
    }
    return true
  }
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    // TreeNode / ListNode 归一化成可比较的结构
    const na = normalizeNode(a)
    const nb = normalizeNode(b)
    if (na !== a || nb !== b) return deepEqual(na, nb)
    const ka = Object.keys(a)
    const kb = Object.keys(b)
    if (ka.length !== kb.length) return false
    for (const k of ka) {
      if (!Object.prototype.hasOwnProperty.call(b, k)) return false
      if (!deepEqual(a[k], b[k])) return false
    }
    return true
  }
  return false
}

function normalizeNode(v) {
  if (v && typeof v === 'object' && v.__node === 'TreeNode') return v.tree
  if (v && typeof v === 'object' && v.__node === 'ListNode') return v.list
  return v
}

/**
 * 把值格式化成人类可读的字符串，用于结果面板展示。
 */
export function formatValue(v, indent = 0) {
  if (v === undefined) return 'undefined'
  if (v === null) return 'null'
  if (typeof v === 'number') {
    if (Number.isNaN(v)) return 'NaN'
    if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity'
    return String(v)
  }
  if (typeof v === 'string') return JSON.stringify(v)
  if (typeof v === 'boolean') return String(v)
  if (Array.isArray(v)) {
    if (v.length === 0) return '[]'
    const pad = '  '.repeat(indent + 1)
    const closePad = '  '.repeat(indent)
    const items = v.map((x) => pad + formatValue(x, indent + 1))
    return '[\n' + items.join(',\n') + '\n' + closePad + ']'
  }
  if (v && typeof v === 'object') {
    if (v.__node === 'TreeNode') return 'TreeNode ' + formatValue(v.tree, indent)
    if (v.__node === 'ListNode') return 'ListNode ' + formatValue(v.list, indent)
    // 测试入参里的树 / 链表标记
    if (Object.prototype.hasOwnProperty.call(v, '__tree__')) return 'TreeNode ' + formatValue(v.__tree__, indent)
    if (Object.prototype.hasOwnProperty.call(v, '__list__')) return 'ListNode ' + formatValue(v.__list__, indent)
    const keys = Object.keys(v)
    if (keys.length === 0) return '{}'
    const pad = '  '.repeat(indent + 1)
    const closePad = '  '.repeat(indent)
    const items = keys.map((k) => `${pad}${k}: ${formatValue(v[k], indent + 1)}`)
    return '{\n' + items.join(',\n') + '\n' + closePad + '}'
  }
  return String(v)
}

export { DEFAULT_TIMEOUT }
