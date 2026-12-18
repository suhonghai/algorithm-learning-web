// 精讲手册页（新版）浏览器端到端验证：真无头 Chrome 里跑
//
// 覆盖：
//   - 左侧 11 个模式组 / 右侧 73 张题卡
//   - 点菜单里的题号 → 右侧滚动定位（不被顶栏挡住）
//   - 点「查看答案」→ Monaco 出现、宽度 > 0、高度 > 100px（不能塌成 5px）
//   - 初始状态 0 个 Monaco 实例（懒加载）
//   - 搜索框过滤 → 题卡变少
//   - 控制台 0 错误
//
// 用法：node test/handbook-e2e.mjs [baseUrl]
// 无头 Chrome 的生命周期交给公共模块管理（进程组 kill + profile 清理 + 退出钩子）。

import { spawnHeadlessChrome, cleanupHeadlessChrome } from '/Users/suesea/.claude/tools/chrome-headless.mjs'

const BASE = process.argv[2] || 'http://127.0.0.1:4178'
const PORT = 9334
const PROFILE = '/tmp/algo-handbook-e2e-chrome'
const WS_BASE = `http://127.0.0.1:${PORT}`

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

/** DOM 域取元素中心坐标 */
async function boxOf(selector) {
  const { root } = await send('DOM.getDocument', { depth: -1 })
  const { nodeId } = await send('DOM.querySelector', { nodeId: root.nodeId, selector })
  if (!nodeId) return null
  await send('DOM.scrollIntoViewIfNeeded', { nodeId }).catch(() => {})
  const { model } = await send('DOM.getBoxModel', { nodeId })
  const c = model.content
  return { x: (c[0] + c[2] + c[4] + c[6]) / 4, y: (c[1] + c[3] + c[5] + c[7]) / 4 }
}

async function clickAt(x, y) {
  const base = { x, y, button: 'left', clickCount: 1, buttons: 1 }
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...base, buttons: 0 })
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', ...base })
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', ...base })
}

/** 在页面里执行表达式（只读统计用；本文件里都是纯查询） */
async function evalJs(expression) {
  const { result, exceptionDetails } = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true,
  })
  if (exceptionDetails) throw new Error(exceptionDetails.text || '页面脚本异常')
  return result.value
}

let passed = 0
let failed = 0
const failures = []

function check(name, cond, extra) {
  if (cond) {
    passed++
    console.log(`  ✓ ${name}${extra ? '  ' + extra : ''}`)
  } else {
    failed++
    failures.push(`${name} ${extra === undefined ? '' : String(extra)}`)
    console.log(`  ✗ ${name}  ${extra === undefined ? '' : String(extra)}`)
  }
}

async function main() {
  spawnHeadlessChrome({ profile: PROFILE, port: PORT, size: '1600,1000' })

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
      consoleErrors.push(
        'EXCEPTION: ' + (d.exception?.description || d.text || '') +
          (d.url ? `  @${d.url.split('/').pop()}:${d.lineNumber}` : ''),
      )
    }
  })

  await send('Page.enable')
  await send('Runtime.enable')
  await send('DOM.enable')

  /* ---------------- 打开页面 ---------------- */
  await send('Page.navigate', { url: `${BASE}/#/handbook` })
  await waitFor(
    async () => (await evalJs('document.querySelectorAll(".hb-problem").length')) > 0,
    { what: '手册页题卡渲染', timeout: 20000 },
  )
  await sleep(500)

  /* ---------------- 结构 ---------------- */
  const navGroups = await evalJs('document.querySelectorAll(".hb-nav-group-head").length')
  check('左侧菜单有 11 个模式组', navGroups === 11, `实际 ${navGroups}`)

  const cards = await evalJs('document.querySelectorAll(".hb-problem").length')
  check('右侧有 73 张题卡', cards === 73, `实际 ${cards}`)

  const navItems = await evalJs('document.querySelectorAll(".hb-nav-item").length')
  check('左侧菜单列出 73 道题', navItems === 73, `实际 ${navItems}`)

  const overview = await evalJs('document.querySelectorAll(".hb-topbar").length')
  check('顶部冗余总览条已删除', overview === 0, `实际 ${overview}`)

  const toTopHidden = await evalJs(
    'document.querySelector(".hb-to-top") ? getComputedStyle(document.querySelector(".hb-to-top")).visibility : "none"',
  )
  check('「回到顶部」按钮初始隐藏', toTopHidden === 'hidden', toTopHidden)

  /* ---------------- 初始 0 个 Monaco ---------------- */
  const monacoInitial = await evalJs('document.querySelectorAll(".monaco-editor").length')
  check('初始 Monaco 实例数为 0', monacoInitial === 0, `实际 ${monacoInitial}`)

  /* ---------------- 点菜单里的题号 → 右侧滚动定位 ---------------- */
  // 选一道中间的题（够远，能真的滚动；又不在文档末尾，不会被滚动钳制）
  const targetNo = await evalJs(
    'document.querySelectorAll(".hb-nav-item")[40].getAttribute("data-no")',
  )
  const itemSel = `.hb-nav-item[data-no="${targetNo}"]`
  const navBox = await waitFor(() => boxOf(itemSel), { what: `左侧题号 ${targetNo}` })
  await clickAt(navBox.x, navBox.y)
  await sleep(1800) // 等平滑滚动结束

  const scrollInfo = await evalJs(`(() => {
    const card = document.querySelector('.hb-problem[data-no="${targetNo}"]');
    if (!card) return null;
    const r = card.getBoundingClientRect();
    // 手册页不显示全局顶栏（用它自己那条窄栏），窄栏也没显示时上方就是空的
    const bar = document.querySelector('.app-header') || document.querySelector('.hb-phone-bar');
    const headBottom = bar ? bar.getBoundingClientRect().bottom : 0;
    return { top: r.top, headBottom: headBottom, scrollY: window.scrollY };
  })()`)
  check(
    '点菜单题号后右侧滚动到位（顶部贴近视口且不被顶栏遮挡）',
    !!scrollInfo &&
      scrollInfo.top > scrollInfo.headBottom &&
      scrollInfo.top < scrollInfo.headBottom + 140 &&
      scrollInfo.scrollY > 100,
    scrollInfo
      ? `题号 ${targetNo} top=${Math.round(scrollInfo.top)} 顶栏底部=${Math.round(scrollInfo.headBottom)} scrollY=${Math.round(scrollInfo.scrollY)}`
      : '没找到目标卡片',
  )

  /* ---------------- 点「查看答案」→ Monaco 出现 ---------------- */
  const toggleSel = `.hb-problem[data-no="${targetNo}"] .hb-toggle`
  const toggle = await waitFor(() => boxOf(toggleSel), { what: '查看答案按钮' })
  await clickAt(toggle.x, toggle.y)
  await waitFor(
    async () => (await evalJs('document.querySelectorAll(".monaco-editor").length')) > 0,
    { what: 'Monaco 编辑器出现', timeout: 20000 },
  )
  await sleep(700)

  const monacoInfo = await evalJs(`(() => {
    const els = document.querySelectorAll('.monaco-editor');
    const host = document.querySelector('.hb-answer-editor');
    const hr = host ? host.getBoundingClientRect() : null;
    const er = els[0] ? els[0].getBoundingClientRect() : null;
    const text = els[0] ? els[0].innerText : '';
    return {
      count: els.length,
      w: er ? er.width : 0,
      h: er ? er.height : 0,
      hostH: hr ? hr.height : 0,
      len: (text || '').replace(/\\s+/g,'').length,
    };
  })()`)
  check('点「查看答案」后 Monaco 出现', monacoInfo.count === 1, `实例数 ${monacoInfo.count}`)
  check('Monaco 宽度 > 0', monacoInfo.w > 0, `${Math.round(monacoInfo.w)}px`)
  check('Monaco 高度 > 100px（不是塌成 5px）', monacoInfo.h > 100, `${Math.round(monacoInfo.h)}px`)
  check('Monaco 有代码内容（长度 > 100）', monacoInfo.len > 100, `长度 ${monacoInfo.len}`)

  const label = await evalJs(`document.querySelector('${toggleSel}')?.textContent?.trim()`)
  check('按钮文字变成「收起答案」', label === '收起答案', label)

  /* ---------------- 语言 tab（JavaScript / Java） ---------------- */
  const langTabs = await evalJs('document.querySelectorAll(".hb-answer .hb-lang-tab").length')
  check('答案区有 2 个语言 tab', langTabs === 2, `实际 ${langTabs}`)

  const activeLang = await evalJs(
    'document.querySelector(".hb-answer .hb-lang-tab.is-active")?.textContent?.trim() || ""',
  )
  check('默认选中 JavaScript', activeLang === 'JavaScript', activeLang)

  const javaTab = await waitFor(() => boxOf('.hb-answer .hb-lang-tab:nth-of-type(2)'), { what: 'Java tab' })
  await clickAt(javaTab.x, javaTab.y)
  await sleep(900)
  const javaState = await evalJs(`(() => {
    const active = document.querySelector('.hb-answer .hb-lang-tab.is-active');
    const empty = document.querySelector('.hb-answer-empty');
    const editors = document.querySelectorAll('.hb-answer .monaco-editor').length;
    let len = 0;
    const ed = document.querySelector('.hb-answer .monaco-editor');
    if (ed) len = (ed.innerText || '').replace(/\\s+/g, '').length;
    return { active: active ? active.textContent.trim() : '', empty: !!empty, editors, len };
  })()`)
  check('切到 Java tab', javaState.active === 'Java', javaState.active)
  check(
    'Java 无解法时显示「该语言暂无解法」而不是空白',
    javaState.empty ? true : javaState.editors > 0 && javaState.len > 50,
    JSON.stringify(javaState),
  )

  // 切回 JavaScript
  const jsTab = await boxOf('.hb-answer .hb-lang-tab:nth-of-type(1)')
  await clickAt(jsTab.x, jsTab.y)
  await sleep(900)

  /* ---------------- 再点一次收起 → Monaco 销毁 ---------------- */
  const toggle2 = await boxOf(toggleSel)
  await clickAt(toggle2.x, toggle2.y)
  await sleep(800)
  const monacoAfter = await evalJs('document.querySelectorAll(".monaco-editor").length')
  check('再点一次收起后 Monaco 被销毁', monacoAfter === 0, `实例数 ${monacoAfter}`)

  /* ---------------- 搜索过滤 ---------------- */
  const searchBox = await waitFor(() => boxOf('.hb-search'), { what: '搜索框' })
  await clickAt(searchBox.x, searchBox.y)
  await send('Input.insertText', { text: '滑动窗口' })
  await sleep(700)
  const afterSearch = await evalJs('document.querySelectorAll(".hb-problem").length')
  check('搜索后题卡数量变少', afterSearch > 0 && afterSearch < 73, `剩 ${afterSearch} 张`)

  const searchGroups = await evalJs('document.querySelectorAll(".hb-nav-group-head").length')
  check('搜索后空模式组不显示', searchGroups <= 11 && searchGroups > 0, `剩 ${searchGroups} 组`)

  // 清空
  await evalJs('(() => { const i=document.querySelector(".hb-search"); i.value=""; i.dispatchEvent(new Event("input",{bubbles:true})); })()')
  await sleep(600)
  const restored = await evalJs('document.querySelectorAll(".hb-problem").length')
  check('清空搜索后恢复 73 张题卡', restored === 73, `实际 ${restored}`)

  /* ---------------- 控制台错误 ---------------- */
  check('控制台 0 错误', consoleErrors.length === 0, consoleErrors.slice(0, 3).join(' | '))

  /* ---------------- 手机端：左滑抽屉 ---------------- */
  await send('Emulation.setDeviceMetricsOverride', {
    width: 375,
    height: 700,
    deviceScaleFactor: 1,
    mobile: true,
  })
  await send('Page.navigate', { url: `${BASE}/#/handbook` })
  await waitFor(
    async () => (await evalJs('document.querySelectorAll(".hb-problem").length')) === 73,
    { what: '手机宽度下手册页渲染', timeout: 20000 },
  )
  await sleep(600)

  const drawerClosed = await evalJs(
    'document.querySelector(".hb-side") ? getComputedStyle(document.querySelector(".hb-side")).visibility : "none"',
  )
  check('手机端抽屉默认收起', drawerClosed === 'hidden', drawerClosed)

  const toggleBox = await waitFor(() => boxOf('.hb-menu-toggle'), { what: '☰ 目录按钮' })
  await clickAt(toggleBox.x, toggleBox.y)
  await sleep(600)

  const drawerOpen = await evalJs(`(() => {
    const d = document.querySelector('.hb-side');
    const ov = document.querySelector('.hb-overlay');
    if (!d || !ov) return null;
    const r = d.getBoundingClientRect();
    return {
      vis: getComputedStyle(d).visibility,
      left: Math.round(r.left),
      width: Math.round(r.width),
      bodyLocked: getComputedStyle(document.body).overflow === 'hidden',
      hasOverlay: true,
    };
  })()`)
  check('点 ☰ 后抽屉从左边滑入', !!drawerOpen && drawerOpen.vis === 'visible' && drawerOpen.left === 0, JSON.stringify(drawerOpen))
  check('抽屉宽度不超过屏幕 84%', !!drawerOpen && drawerOpen.width <= 375 * 0.85, drawerOpen ? `${drawerOpen.width}px` : 'n/a')
  check('抽屉打开时有遮罩', !!drawerOpen && drawerOpen.hasOverlay)
  check('抽屉打开时锁定 body 滚动', !!drawerOpen && drawerOpen.bodyLocked)

  // 点遮罩收起（点在抽屉右侧的遮罩区域上）
  await clickAt(345, 120)
  await sleep(700)
  const afterMask = await evalJs(
    'document.querySelector(".hb-side") ? getComputedStyle(document.querySelector(".hb-side")).visibility : "none"',
  )
  check('点遮罩后抽屉收起', afterMask === 'hidden', afterMask)

  // 再打开 → 点菜单项 → 自动收起 + 定位
  const toggleBox2 = await boxOf('.hb-menu-toggle')
  await clickAt(toggleBox2.x, toggleBox2.y)
  await sleep(600)
  const navBox2 = await waitFor(() => boxOf('.hb-nav-item'), { what: '抽屉里的题号' })
  await clickAt(navBox2.x, navBox2.y)
  await sleep(1500)
  const afterPick = await evalJs(`(() => {
    const d = document.querySelector('.hb-side');
    return {
      vis: getComputedStyle(d).visibility,
      scrollY: Math.round(window.scrollY),
      bodyLocked: getComputedStyle(document.body).overflow === 'hidden',
    };
  })()`)
  check('点菜单项后抽屉自动收起', afterPick.vis === 'hidden', afterPick.vis)
  check('点菜单项后 body 滚动解锁', !afterPick.bodyLocked)
  check('点菜单项后右侧滚动定位', afterPick.scrollY > 100, `scrollY=${afterPick.scrollY}`)

  await send('Emulation.clearDeviceMetricsOverride')

  console.log(`\n手册页 E2E：通过 ${passed} / 失败 ${failed}`)
  if (failures.length) console.log('失败明细:\n' + failures.join('\n'))
  return failed === 0 && consoleErrors.length === 0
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
