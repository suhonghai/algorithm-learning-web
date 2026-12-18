// 浏览器端到端验证：真无头 Chrome 里跑题目页的「运行」按钮
//
// 覆盖的是 node:vm 测不到的那一层 ——
//   iframe sandbox + srcdoc + postMessage 握手 + Monaco 加载 + Vue 渲染 + DOM 交互
//
// 用法：
//   node test/browser-e2e.mjs [baseUrl]
//   默认 http://127.0.0.1:5178
//
// 无头 Chrome 的生命周期交给公共模块管理（进程组 kill + profile 清理 + 退出钩子），
// 跑完不会留下残留进程，也不会污染系统 Chrome。

import { spawnHeadlessChrome, cleanupHeadlessChrome } from '/Users/suesea/.claude/tools/chrome-headless.mjs'

const BASE = process.argv[2] || 'http://127.0.0.1:5178'
const PORT = 9333
const PROFILE = '/tmp/algo-e2e-chrome'
const WS_BASE = `http://127.0.0.1:${PORT}`

// 被验证的题目：覆盖普通函数 / 原地修改 / 树参数 / class 型 四种用例模式
const CASES = [
  { id: 'no7_binarysearch/stage1/LeetCode_704', label: '普通函数 (return)', expect: 2 },
  { id: 'no2_twopointertechnique/stage2/LeetCode_75', label: '原地修改 (mutate)', expect: 3 },
  { id: 'no3_bfs/stage1/LeetCode_102', label: '树参数 (__tree__)', expect: 3 },
  { id: 'no9_prefixsum/stage4/LeetCode_437', label: '树参数 (__tree__)', expect: 2 },
  { id: 'no8_stack/stage1/LeetCode_155', label: 'class 型 (class)', expect: 1 },
  { id: 'no9_prefixsum/stage1/LeetCode_303', label: 'class 型 (class)', expect: 1 },
]

let ws = null
let msgId = 0
const pending = new Map()
const consoleErrors = []

function send(method, params = {}) {
  const id = ++msgId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    ws.send(JSON.stringify({ id, method, params }))
    setTimeout(() => {
      if (pending.has(id)) {
        pending.delete(id)
        reject(new Error(`CDP 超时: ${method}`))
      }
    }, 30000)
  })
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitFor(fn, { timeout = 15000, interval = 200, what = '条件' } = {}) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) {
    const v = await fn()
    if (v) return v
    await sleep(interval)
  }
  throw new Error(`等待超时: ${what}`)
}

/** 用 DOM 域取元素中心坐标（Runtime.evaluate 在 SPA 导航后不可靠） */
async function boxOf(selector) {
  const { root } = await send('DOM.getDocument', { depth: -1 })
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
  if (!nodeId) return null
  await send('DOM.scrollIntoViewIfNeeded', { nodeId }).catch(() => {})
  const { model } = await send('DOM.getBoxModel', { nodeId })
  const c = model.content
  return {
    x: (c[0] + c[2] + c[4] + c[6]) / 4,
    y: (c[1] + c[3] + c[5] + c[7]) / 4,
  }
}

/** 发真实鼠标事件点击（Element Plus 之类靠 mouseenter/click 触发的必须这么点） */
async function clickAt(x, y) {
  const base = { x, y, button: 'left', clickCount: 1, buttons: 1 }
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...base, buttons: 0 })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base })
}

async function outerHTML(selector) {
  const { root } = await send('DOM.getDocument', { depth: -1 })
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
  if (!nodeId) return null
  const { outerHTML: html } = await send('DOM.getOuterHTML', { nodeId })
  return html
}

async function main() {
  spawnHeadlessChrome({ profile: PROFILE, port: PORT, size: '1600,1100' })

  await waitFor(
    async () => {
      try {
        const r = await fetch(`${WS_BASE}/json/version`)
        return r.ok
      } catch {
        return false
      }
    },
    { what: 'Chrome 启动', timeout: 20000 },
  )

  const targets = await (await fetch(`${WS_BASE}/json/list`)).json()
  const page = targets.find((t) => t.type === 'page')
  if (!page) throw new Error('没有可用的 page target')

  ws = new WebSocket(page.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve, { once: true })
    ws.addEventListener('error', reject, { once: true })
  })

  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? reject(new Error(m.error.message)) : resolve(m.result)
      return
    }
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') {
      consoleErrors.push(m.params.args.map((a) => a.value || a.description || '').join(' '))
    }
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails || {}
      const where = [d.url ? d.url.split('/').pop() : '', d.lineNumber !== undefined ? `:${d.lineNumber}` : ''].join('')
      consoleErrors.push(
        'EXCEPTION: ' + (d.exception?.description || d.text || '') + (where ? `  @${where}` : ''),
      )
    }
  })

  await send('Page.enable')
  await send('Runtime.enable')
  await send('DOM.enable')

  let pass = 0
  let fail = 0
  const failures = []

  for (const c of CASES) {
    const url = `${BASE}/#/problem/${c.id}`
    await send('Page.navigate', { url })
    await sleep(1200) // 等 SPA 路由 + Monaco 初始化

    const btn = await waitFor(() => boxOf('.editor-toolbar .btn.btn-primary'), {
      what: `运行按钮 (${c.id})`,
    }).catch(() => null)
    if (!btn) {
      fail++
      failures.push(`${c.id} 页面没渲染出运行按钮`)
      continue
    }

    await clickAt(btn.x, btn.y)

    // 等结果列表出现
    const html = await waitFor(
      async () => {
        const h = await outerHTML('.test-list')
        return h && h.includes('test-item') ? h : null
      },
      { what: `测试结果 (${c.id})`, timeout: 20000 },
    ).catch(() => null)

    if (!html) {
      fail++
      failures.push(`${c.id} 点运行后没有出现结果列表`)
      continue
    }

    const items = html.match(/test-item (pass|fail)/g) || []
    const nPass = items.filter((x) => x.endsWith('pass')).length
    const nFail = items.filter((x) => x.endsWith('fail')).length
    const marks = (html.match(/ti-mark[^>]*>([^<]*)</g) || []).map((s) => s.replace(/.*>/, '').replace(/</, ''))

    const ok = nFail === 0 && nPass === c.expect && marks.every((m) => m.includes('✓'))
    if (ok) {
      pass++
      console.log(`  ✓ ${c.label.padEnd(22)} ${c.id}  →  ${nPass} 条全通过 (${marks.join(',')})`)
    } else {
      fail++
      failures.push(`${c.id} 期望 ${c.expect} 条通过，实际 ${nPass} 通过 / ${nFail} 失败 (${marks.join(',')})`)
      console.log(`  ✗ ${c.label.padEnd(22)} ${c.id}  →  ${nPass} 通过 / ${nFail} 失败`)
    }

    if (c.id.endsWith('LeetCode_102')) {
      await send('Page.captureScreenshot', { format: 'png' }).then(async (r) => {
        const { writeFileSync } = await import('node:fs')
        writeFileSync('/tmp/algo-e2e-problem.png', Buffer.from(r.data, 'base64'))
      })
    }
  }

  console.log(`\n浏览器 E2E：通过 ${pass} / 失败 ${fail} / 共 ${CASES.length}`)
  if (consoleErrors.length) {
    console.log(`\n控制台错误 ${consoleErrors.length} 条:`)
    console.log(consoleErrors.slice(0, 10).join('\n'))
  }
  if (failures.length) console.log('\n失败明细:\n' + failures.join('\n'))
  return fail === 0 && consoleErrors.length === 0
}

main()
  .then((ok) => {
    cleanupHeadlessChrome()
    process.exit(ok ? 0 : 1)
  })
  .catch((e) => {
    console.error('E2E 执行失败:', e.message)
    cleanupHeadlessChrome()
    process.exit(1)
  })
