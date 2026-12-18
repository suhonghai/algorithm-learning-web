/**
 * 页面渲染冒烟测试（不需要浏览器）。
 *
 * 用 Vite 的 SSR 能力加载 .vue 单文件组件，渲染成 HTML 字符串，
 * 校验 4 个页面都能正常渲染出关键内容。
 *
 * Monaco 在 Node 里无法 import，这里用一个 stub 顶替（不影响页面模板 / setup 的正确性）。
 *
 *   node test/ssr-render.mjs
 */
import { createServer } from 'vite'
import vue from '@vitejs/plugin-vue'
import { createSSRApp } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { createRouter, createMemoryHistory } from 'vue-router'
import { fileURLToPath, URL } from 'node:url'

let passed = 0
let failed = 0

function assert(name, cond, extra) {
  if (cond) {
    passed++
    console.log('  ✓', name)
  } else {
    failed++
    console.log('  ✗', name, extra === undefined ? '' : String(extra).slice(0, 300))
  }
}

const server = await createServer({
  configFile: false,
  root: process.cwd(),
  logLevel: 'error',
  server: { middlewareMode: true, hmr: false },
  appType: 'custom',
  resolve: {
    alias: {
      'monaco-editor': fileURLToPath(new URL('./stubs/monaco-stub.js', import.meta.url)),
    },
  },
  plugins: [vue()],
})

const load = async (p) => (await server.ssrLoadModule(p)).default

const HomePage = await load('/src/pages/HomePage.vue')
const PatternPage = await load('/src/pages/PatternPage.vue')
const ProblemPage = await load('/src/pages/ProblemPage.vue')
const HandbookPage = await load('/src/pages/HandbookPage.vue')
const App = await load('/src/App.vue')

const routes = [
  { path: '/', component: HomePage },
  { path: '/pattern/:slug', component: PatternPage },
  { path: '/problem/:id(.*)', component: ProblemPage },
  { path: '/handbook', component: HandbookPage },
]

async function renderApp(url) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(url)
  await router.isReady()
  const app = createSSRApp(App)
  app.use(router)
  return renderToString(app)
}

async function render(url) {
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(url)
  await router.isReady()
  const comp = router.currentRoute.value.matched[0].components.default
  const app = createSSRApp(comp)
  app.use(router)
  return renderToString(app)
}

console.log('\n== 页面渲染冒烟测试 ==\n')

/* 首页 */
{
  const html = await render('/')
  const cards = (html.match(/pattern-card/g) || []).length
  assert('首页渲染出 11 个模式卡片', cards >= 11, cards)
  assert('首页含「滑动窗口」', html.includes('滑动窗口'))
  assert('首页含「拓扑排序」', html.includes('拓扑排序'))
  assert('首页含模式数量统计', html.includes('11 个模式'))
  assert('首页含题目数统计', html.includes('道题'))
}

/* 模式页 */
{
  const html = await render('/pattern/no1_slidingwindow')
  assert('模式页渲染出标题', html.includes('滑动窗口'))
  assert('模式页按 Stage 分组', html.includes('Stage 1') && html.includes('Stage 4'))
  assert('模式页含题目「无重复字符的最长子串」', html.includes('无重复字符的最长子串'))
  assert('模式页含题目「滑动窗口最大值」', html.includes('滑动窗口最大值'))
}

/* 有「用例待补充」题目的模式页（从数据里动态找，不写死 pattern） */
{
  const data = (await server.ssrLoadModule('/src/data/index.js')).default
  let noTestPattern = null
  for (const p of data.patterns || []) {
    for (const pb of p.problems || []) {
      if (!(pb.tests || []).length) {
        noTestPattern = p.slug
        break
      }
    }
    if (noTestPattern) break
  }
  if (noTestPattern) {
    const html = await render('/pattern/' + noTestPattern)
    assert('模式页标记用例待补充', html.includes('用例待补充'))
  } else {
    assert('模式页标记用例待补充（数据里没有空用例题，跳过）', true)
  }
  const bfs = await render('/pattern/no3_bfs')
  assert('模式页含树题', bfs.includes('二叉树的层序遍历'))
}

/* 题目详情页 */
{
  const html = await render('/problem/no1_slidingwindow/stage2/LeetCode_3')
  assert('题目页渲染出标题', html.includes('无重复字符的最长子串'))
  assert('题目页有运行按钮', html.includes('运行'))
  assert('题目页有重置按钮', html.includes('重置为参考答案'))
  assert('题目页有练习模式开关', html.includes('练习模式'))
  assert('题目页显示入口签名', html.includes('lengthOfLongestSubstring(s)'))
  assert('题目页显示 LeetCode 链接', html.includes('leetcode.cn'))
  assert('题目页含测试结果 / 代码对比两个 tab', html.includes('测试结果') && html.includes('代码对比'))
}

/* 树题（helpers = TreeNode） */
{
  const html = await render('/problem/no3_bfs/stage1/LeetCode_102')
  assert('树题渲染出标题', html.includes('二叉树的层序遍历'))
  assert('树题提示注入 TreeNode', html.includes('TreeNode'))
}

/* 用例待补充的题 */
{
  const html = await render('/problem/no1_slidingwindow/stage4/LeetCode_239')
  assert('无用例题正常渲染', html.includes('滑动窗口最大值'))
}

/* mutate 模式题目（原地修改） */
{
  const html = await render('/problem/no2_twopointertechnique/stage2/LeetCode_75')
  assert('mutate 题渲染出标题', html.includes('颜色分类'))
  assert('mutate 题显示用例模式说明', html.includes('原地修改'), html.slice(0, 200))
}

/* class 模式题目（实例方法） */
{
  const html = await render('/problem/no8_stack/stage1/LeetCode_155')
  assert('class 题渲染出标题', html.includes('最小栈'))
  assert('class 题显示用例模式说明', html.includes('实例方法'))
}

/* 应用外壳（顶栏 / 搜索框 / 主题切换） */
{
  const html = await renderApp('/')
  assert('顶栏含全局搜索框', html.includes('global-search'))
  assert('顶栏含导航（精讲手册）', html.includes('精讲手册'))
  assert('顶栏含主题切换按钮', html.includes('icon-btn'))
}

/* 手册页 */
{
  const html = await render('/handbook')
  assert('手册页渲染出左侧目录', html.includes('hb-side'))
  assert('手册页渲染出题卡', html.includes('hb-problem'))
  assert('手册页渲染出 11 个模式组', (html.match(/hb-nav-group-head/g) || []).length === 11)
  assert('手册页渲染出 73 张题卡', (html.match(/class="hb-problem/g) || []).length === 73)
}

await server.close()

console.log(`\n结果: ${passed} 通过 / ${failed} 失败\n`)
process.exit(failed ? 1 : 0)
