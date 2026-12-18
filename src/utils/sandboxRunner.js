/**
 * 沙箱 iframe 内部运行的 runner 脚本。
 *
 * 这个函数会被 `Function.prototype.toString()` 取出源码，注入到 hidden iframe 里执行，
 * 因此它 **必须完全自包含**：
 *   - 不能引用任何模块作用域的变量（只允许用 window / document / 内建对象）
 *   - 不能使用 import / export
 *   - 不能使用模板字符串（避免与外层模板字符串转义冲突）
 *
 * iframe 的 sandbox 属性是 `allow-scripts`（**没有** allow-same-origin），
 * 所以 iframe 内是一个 opaque origin，拿不到父页面的 DOM / localStorage / cookie。
 */

/* eslint-disable no-undef */
function sandboxRunnerMain(runId) {
  // ---------------------------------------------------------------------
  // 1. 辅助数据结构定义
  //    契约 DATA_SCHEMA.md 规定的精确实现。这里在 runner 作用域内各留一份，
  //    用于「把 JSON 里的树/链表标记还原成真实实例」。
  //    注入给用户代码的那一份在 new Function 的作用域里（见 buildSource），
  //    两份不是同一个构造函数，所以序列化时用「结构识别」而不是 instanceof。
  // ---------------------------------------------------------------------
  function TreeNode(val, left, right) {
    this.val = val === undefined ? 0 : val
    this.left = left === undefined ? null : left
    this.right = right === undefined ? null : right
  }
  function ListNode(val, next) {
    this.val = val === undefined ? 0 : val
    this.next = next === undefined ? null : next
  }

  // 同样挂到全局，方便用户代码在 new Function 里直接引用
  try {
    window.TreeNode = TreeNode
    window.ListNode = ListNode
  } catch (e) {
    /* ignore */
  }

  var HELPER_SRC = [
    'function TreeNode(val, left, right) {',
    '  this.val = (val === undefined ? 0 : val);',
    '  this.left = (left === undefined ? null : left);',
    '  this.right = (right === undefined ? null : right);',
    '}',
    'function ListNode(val, next) {',
    '  this.val = (val === undefined ? 0 : val);',
    '  this.next = (next === undefined ? null : next);',
    '}',
  ].join('\n')

  // ---------------------------------------------------------------------
  // 2. 序列化：把任意返回值转成可以安全 postMessage 的纯 JSON
  // ---------------------------------------------------------------------
  var TYPE_KEY = '@@type'

  function isPlainObject(v) {
    return Object.prototype.toString.call(v) === '[object Object]'
  }

  function treeToLevelOrder(node) {
    // 层序遍历，null 占位，和 LeetCode 的 [3,9,20,null,null,15,7] 表示法一致
    if (!node) return null
    var out = []
    var queue = [node]
    while (queue.length) {
      var cur = queue.shift()
      if (cur === null || cur === undefined) {
        out.push(null)
        continue
      }
      out.push(cur.val)
      queue.push(cur.left === undefined ? null : cur.left)
      queue.push(cur.right === undefined ? null : cur.right)
    }
    while (out.length && out[out.length - 1] === null) out.pop()
    return out
  }

  function listToArray(node) {
    var out = []
    var guard = 0
    while (node && guard < 100000) {
      out.push(node.val)
      node = node.next
      guard++
    }
    return out
  }

  /** 判断一个对象是不是 TreeNode / ListNode 实例（结构识别，兼容多份构造函数） */
  function detectNodeKind(v) {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return null
    var ctorName = v.constructor && v.constructor.name ? v.constructor.name : ''
    if (ctorName === 'TreeNode') return 'TreeNode'
    if (ctorName === 'ListNode') return 'ListNode'
    var hasVal = 'val' in v
    var hasNext = 'next' in v
    var hasLeft = 'left' in v
    var hasRight = 'right' in v
    if (hasVal && !hasNext && (hasLeft || hasRight)) return 'TreeNode'
    if (hasVal && hasNext && !hasLeft && !hasRight) return 'ListNode'
    return null
  }

  function serialize(value, seen) {
    if (seen === undefined) seen = []
    if (value === undefined) {
      var m = {}
      m[TYPE_KEY] = 'undefined'
      return m
    }
    if (value === null) return null

    var t = typeof value
    if (t === 'number') {
      if (value !== value) {
        var nan = {}
        nan[TYPE_KEY] = 'nan'
        return nan
      }
      if (!isFinite(value)) {
        var inf = {}
        inf[TYPE_KEY] = value > 0 ? 'infinity' : '-infinity'
        return inf
      }
      return value
    }
    if (t === 'string' || t === 'boolean') return value
    if (t === 'bigint') {
      var bg = {}
      bg[TYPE_KEY] = 'bigint'
      bg.value = value.toString()
      return bg
    }
    if (t === 'symbol') {
      var sy = {}
      sy[TYPE_KEY] = 'symbol'
      sy.value = String(value)
      return sy
    }
    if (t === 'function') {
      var fn = {}
      fn[TYPE_KEY] = 'function'
      fn.value = value.name || 'anonymous'
      return fn
    }

    // 对象 / 数组：循环引用检测
    for (var i = 0; i < seen.length; i++) {
      if (seen[i] === value) {
        var circ = {}
        circ[TYPE_KEY] = 'circular'
        return circ
      }
    }
    seen.push(value)

    try {
      var kind = detectNodeKind(value)
      if (kind === 'TreeNode') {
        var tn = {}
        tn[TYPE_KEY] = 'TreeNode'
        tn.tree = treeToLevelOrder(value)
        return tn
      }
      if (kind === 'ListNode') {
        var ln = {}
        ln[TYPE_KEY] = 'ListNode'
        ln.list = listToArray(value)
        return ln
      }
      if (Array.isArray(value)) {
        var arr = []
        for (var j = 0; j < value.length; j++) {
          arr.push(serialize(value[j], seen))
        }
        return arr
      }
      if (isPlainObject(value)) {
        var obj = {}
        var keys = Object.keys(value)
        for (var k = 0; k < keys.length; k++) {
          obj[keys[k]] = serialize(value[keys[k]], seen)
        }
        return obj
      }
      // Map / Set / Date 等特殊对象
      var other = {}
      other[TYPE_KEY] = 'object'
      other.ctor = (value.constructor && value.constructor.name) || 'Object'
      if (typeof value.toISOString === 'function') {
        try {
          other.value = value.toISOString()
        } catch (e) {
          other.value = String(value)
        }
      }
      return other
    } finally {
      seen.pop()
    }
  }

  // ---------------------------------------------------------------------
  // 3. 反序列化测试参数：把 JSON 里的树 / 链表标记还原成真实实例
  // ---------------------------------------------------------------------
  function buildTreeFromLevelOrder(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null
    var root = new TreeNode(arr[0], null, null)
    var queue = [root]
    var i = 1
    while (queue.length && i < arr.length) {
      var node = queue.shift()
      if (i < arr.length && arr[i] !== null && arr[i] !== undefined) {
        node.left = new TreeNode(arr[i], null, null)
        queue.push(node.left)
      }
      i++
      if (i < arr.length && arr[i] !== null && arr[i] !== undefined) {
        node.right = new TreeNode(arr[i], null, null)
        queue.push(node.right)
      }
      i++
    }
    return root
  }

  function buildTreeFromObject(spec) {
    if (spec === null || spec === undefined) return null
    if (Array.isArray(spec)) return buildTreeFromLevelOrder(spec)
    var node = new TreeNode(spec.val === undefined ? 0 : spec.val, null, null)
    if (spec.left !== undefined && spec.left !== null) node.left = buildTreeFromObject(spec.left)
    if (spec.right !== undefined && spec.right !== null) node.right = buildTreeFromObject(spec.right)
    return node
  }

  function buildListFromArray(arr) {
    if (!Array.isArray(arr) || arr.length === 0) return null
    var head = new ListNode(arr[0], null)
    var cur = head
    for (var i = 1; i < arr.length; i++) {
      cur.next = new ListNode(arr[i], null)
      cur = cur.next
    }
    return head
  }

  function reviveArg(arg) {
    if (arg === null || typeof arg !== 'object') return arg
    if (Object.prototype.hasOwnProperty.call(arg, '__tree__')) {
      return buildTreeFromObject(arg.__tree__)
    }
    if (Object.prototype.hasOwnProperty.call(arg, '__list__')) {
      return buildListFromArray(arg.__list__)
    }
    if (Array.isArray(arg)) {
      var out = []
      for (var i = 0; i < arg.length; i++) out.push(reviveArg(arg[i]))
      return out
    }
    var obj = {}
    var keys = Object.keys(arg)
    for (var k = 0; k < keys.length; k++) obj[keys[k]] = reviveArg(arg[keys[k]])
    return obj
  }

  // ---------------------------------------------------------------------
  // 4. 捕获 console 输出（用户代码里常有 console.log）
  // ---------------------------------------------------------------------
  var consoleLogs = []

  function stringifyArg(a) {
    if (typeof a === 'string') return a
    try {
      return JSON.stringify(a)
    } catch (e) {
      return String(a)
    }
  }

  function pushLog(kind, args) {
    var parts = []
    for (var i = 0; i < args.length; i++) parts.push(stringifyArg(args[i]))
    consoleLogs.push(kind + ': ' + parts.join(' '))
    if (consoleLogs.length > 200) consoleLogs.shift()
  }

  try {
    window.console = {
      log: function () {
        pushLog('log', arguments)
      },
      info: function () {
        pushLog('info', arguments)
      },
      warn: function () {
        pushLog('warn', arguments)
      },
      error: function () {
        pushLog('error', arguments)
      },
      debug: function () {
        pushLog('debug', arguments)
      },
    }
  } catch (e) {
    /* ignore */
  }

  // ---------------------------------------------------------------------
  // 5. 主流程：收到 run 消息 → 拼代码 → new Function → 调用 → 序列化回传
  // ---------------------------------------------------------------------
  function post(payload) {
    payload.runId = runId
    try {
      window.parent.postMessage(payload, '*')
    } catch (e) {
      /* 父页面可能已经销毁，忽略 */
    }
  }

  function describeError(e) {
    if (!e) return '未知错误'
    if (e instanceof Error) {
      var msg = e.name + ': ' + e.message
      if (e.stack) {
        var lines = String(e.stack).split('\n')
        var userFrames = []
        for (var i = 0; i < lines.length; i++) {
          var line = lines[i]
          if (line.indexOf('sandboxRunnerMain') !== -1) continue
          if (line.indexOf('anonymous') !== -1) userFrames.push(line)
        }
        if (userFrames.length) msg += '\n' + userFrames.slice(0, 4).join('\n')
      }
      return msg
    }
    return String(e)
  }

  function buildSource(code, entryFn, helpers) {
    var helperSrc = ''
    var needTree = false
    var needList = false
    for (var i = 0; i < helpers.length; i++) {
      if (helpers[i] === 'TreeNode') needTree = true
      if (helpers[i] === 'ListNode') needList = true
    }
    if (needTree || needList) {
      helperSrc = HELPER_SRC + '\n'
    }
    return helperSrc
  }

  var IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/

  /**
   * 扫描代码里顶层（以及任意层级）的函数声明，作为「入口函数找不到」时的兜底候选。
   * 练习分支的 TODO 骨架里函数名常是 slidingWindow / twoPointer 这类通用名，
   * 和 entryFn 对不上，这时用唯一的一个候选函数顶上。
   */
  function findCandidateFns(code) {
    var src = String(code || '')
    var names = []
    var seen = {}
    var re = /(?:^|[\n;{}])\s*(?:function\s+([A-Za-z_$][\w$]*)\s*\(|(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>))/g
    var m
    while ((m = re.exec(src)) !== null) {
      var name = m[1] || m[2]
      if (!name || seen[name]) continue
      seen[name] = true
      names.push(name)
    }
    return names
  }

  function buildFactory(code, entryFn, helpers, candidates, className) {
    // 关键：用 new Function 拿到 entryFn。
    // 源文件里既可能是 `function foo(){}`（函数声明，会被提升）
    // 也可能是 `var foo = function(){}`（赋值表达式，按顺序执行）
    // 末尾统一用 `typeof foo !== 'undefined' ? foo : undefined` 兜底取出。
    var parts = []
    if (entryFn && IDENT_RE.test(entryFn)) {
      parts.push("__entry: (typeof " + entryFn + " !== 'undefined') ? " + entryFn + ' : undefined')
    }
    // class 模式的构造函数（class 声明 / var 构造函数表达式 两种写法都靠它取）
    if (className && IDENT_RE.test(className)) {
      parts.push("__cls: (typeof " + className + " !== 'undefined') ? " + className + ' : undefined')
    }
    for (var i = 0; i < candidates.length; i++) {
      var n = candidates[i]
      if (!IDENT_RE.test(n)) continue
      parts.push('__c' + i + ": (typeof " + n + " !== 'undefined') ? " + n + ' : undefined')
    }
    return buildSource(code, entryFn, helpers) + '\n' + code + '\n;return {' + parts.join(',') + '};'
  }

  function handleRun(msg) {
    var started = Date.now()
    consoleLogs = []
    var code = msg.code || ''
    var entryFn = msg.entryFn
    var helpers = Array.isArray(msg.helpers) ? msg.helpers : []
    var args = Array.isArray(msg.args) ? msg.args : []
    // 三种用例模式：
    //   'return'（缺省） 比较函数返回值
    //   'mutate'        原地修改类题目，比较 args[0] 被修改后的值
    //   'class'         class 型题目，new 出来之后按 ops 顺序调方法
    var check = msg.check || 'return'
    var className = msg.className || null
    var ctorArgs = Array.isArray(msg.ctorArgs) ? msg.ctorArgs : []
    var ops = Array.isArray(msg.ops) ? msg.ops : []

    if (!entryFn || typeof entryFn !== 'string') {
      post({ ok: false, error: '该题未指定入口函数（entryFn），无法运行。', logs: consoleLogs, duration: 0 })
      return
    }

    var fn = null
    var usedFallback = false
    var fnName = entryFn
    var candidates = findCandidateFns(code)
    var exported = null
    try {
      // eslint-disable-next-line no-new-func
      var factory = new Function(buildFactory(code, entryFn, helpers, candidates, className))
      exported = factory()
    } catch (e) {
      post({
        ok: false,
        error: '代码编译失败：' + describeError(e),
        logs: consoleLogs,
        duration: Date.now() - started,
      })
      return
    }

    if (exported && typeof exported.__entry === 'function') {
      fn = exported.__entry
    } else if (exported) {
      // 入口函数名对不上（常见于 TODO 骨架里的通用函数名）：
      // 如果代码里恰好只有一个函数定义，就用它顶上
      var defined = []
      for (var ci = 0; ci < candidates.length; ci++) {
        var v = exported['__c' + ci]
        if (typeof v === 'function') defined.push({ name: candidates[ci], fn: v })
      }
      if (defined.length === 1) {
        fn = defined[0].fn
        fnName = defined[0].name
        usedFallback = true
      }
    }

    if (typeof fn !== 'function') {
      var definedNames = []
      for (var ni = 0; ni < candidates.length; ni++) {
        if (exported && typeof exported['__c' + ni] === 'function') definedNames.push(candidates[ni])
      }
      var extra = definedNames.length
        ? '检测到的函数：' + definedNames.join('、') + '。请把其中一个改名为 `' + entryFn + '`，或删掉多余的。'
        : '请确认函数名是否正确。'
      post({
        ok: false,
        error: '代码中没有找到入口函数 `' + entryFn + '`，' + extra,
        logs: consoleLogs,
        duration: Date.now() - started,
      })
      return
    }

    var realArgs = []
    for (var j = 0; j < args.length; j++) {
      realArgs.push(reviveArg(args[j]))
    }

    // ------------------------------------------------------------------
    // class 模式：new 一个实例，按 ops 顺序调用方法
    // ------------------------------------------------------------------
    if (check === 'class') {
      var Ctor = exported && typeof exported.__cls === 'function' ? exported.__cls : fn
      var ctorName = className || fnName
      var realCtorArgs = []
      for (var ci2 = 0; ci2 < ctorArgs.length; ci2++) realCtorArgs.push(reviveArg(ctorArgs[ci2]))

      var inst
      try {
        inst = Reflect.construct(Ctor, realCtorArgs)
      } catch (e) {
        post({
          ok: false,
          error: '构造 `' + ctorName + '` 失败：' + describeError(e),
          logs: consoleLogs,
          duration: Date.now() - started,
        })
        return
      }

      var opResults = []
      for (var oi = 0; oi < ops.length; oi++) {
        var op = ops[oi] || {}
        var method = inst[op.op]
        if (typeof method !== 'function') {
          post({
            ok: false,
            error: '实例 `' + ctorName + '` 上没有方法 `' + op.op + '`（请检查方法名拼写）。',
            logs: consoleLogs,
            duration: Date.now() - started,
          })
          return
        }
        var opArgs = []
        for (var ai = 0; ai < (op.args || []).length; ai++) opArgs.push(reviveArg(op.args[ai]))
        var opRet
        try {
          opRet = method.apply(inst, opArgs)
        } catch (e) {
          post({
            ok: false,
            error: '调用 `' + ctorName + '.' + op.op + '()` 出错：' + describeError(e),
            logs: consoleLogs,
            duration: Date.now() - started,
          })
          return
        }
        // 只有带 expect 的 op 才需要比对
        if (Object.prototype.hasOwnProperty.call(op, 'expect')) {
          try {
            opResults.push({ op: op.op, value: serialize(opRet) })
          } catch (e) {
            post({
              ok: false,
              error: '结果序列化失败：' + describeError(e),
              logs: consoleLogs,
              duration: Date.now() - started,
            })
            return
          }
        }
      }

      post({
        ok: true,
        values: opResults,
        logs: consoleLogs,
        duration: Date.now() - started,
        fnName: ctorName,
        usedFallback: usedFallback,
      })
      return
    }

    // ------------------------------------------------------------------
    // return / mutate 模式：调用一次入口函数
    // ------------------------------------------------------------------
    var result
    try {
      result = fn.apply(null, realArgs)
    } catch (e) {
      post({ ok: false, error: '运行出错：' + describeError(e), logs: consoleLogs, duration: Date.now() - started })
      return
    }

    // mutate 模式：比对的是 args[0] 被原地修改后的值
    var toSerialize = check === 'mutate' ? realArgs[0] : result

    var serialized
    try {
      serialized = serialize(toSerialize)
    } catch (e) {
      post({
        ok: false,
        error: '结果序列化失败：' + describeError(e),
        logs: consoleLogs,
        duration: Date.now() - started,
      })
      return
    }

    post({
      ok: true,
      value: serialized,
      logs: consoleLogs,
      duration: Date.now() - started,
      fnName: fnName,
      usedFallback: usedFallback,
    })
  }

  window.addEventListener('message', function (event) {
    var msg = event.data
    if (!msg || msg.type !== 'run') return
    if (msg.runId !== runId) return // 防止旧消息污染新的运行结果
    try {
      handleRun(msg)
    } catch (e) {
      post({ ok: false, error: '沙箱内部异常：' + describeError(e), logs: consoleLogs, duration: 0 })
    }
  })

  // 通知父页面：runner 已就绪，可以发消息了
  post({ ok: true, ready: true })
}
/* eslint-enable no-undef */

/**
 * 生成 iframe 内 runner 的完整 JS 源码。
 * @param {string|number} runId 本次运行的唯一标识
 * @returns {string} 可直接放进 <script> 里的 JS 源码
 */
export function buildRunnerSource(runId) {
  return '(' + sandboxRunnerMain.toString() + ')(' + JSON.stringify(String(runId)) + ');'
}

/** runner 里注入的 helper 定义，主线程做预览/展示时用同一份，避免两边不一致 */
export const HELPER_SOURCE = `function TreeNode(val, left, right) {
  this.val = (val === undefined ? 0 : val)
  this.left = (left === undefined ? null : left)
  this.right = (right === undefined ? null : right)
}
function ListNode(val, next) {
  this.val = (val === undefined ? 0 : val)
  this.next = (next === undefined ? null : next)
}`
