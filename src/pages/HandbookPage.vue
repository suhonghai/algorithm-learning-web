<script setup>
/**
 * 精讲手册（新版）
 *
 * 形态：左边是 11 个模式的目录菜单，右边是全部 73 道题的题目 + 答案。
 *
 * 关键点：
 *  - 答案区用 CodeEditor（Monaco 只读），但 **懒加载**：只有点开某题答案时才挂载，
 *    收起时销毁。所以初始状态一个 Monaco 实例都没有（73 个实例会把页面拖死）。
 *  - 目录菜单点击后用 scrollIntoView 定位，用 scroll-margin-top 让目标不被顶栏挡住。
 *  - 顶栏高度是实测的（窄屏顶栏会换行变高），写进 --hb-head 供 sticky / scroll-margin 用。
 */
import { ref, computed, nextTick, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import raw from '../data/index.js'
import { difficultyClass } from '../utils/data.js'
import { theme, toggleTheme } from '../composables/useStore.js'
import CodeEditor from '../components/CodeEditor.vue'

const route = useRoute()
const router = useRouter()

/* 首页 / 模式 快捷切换：顶栏在这一页是隐藏的，所以窄栏上自己放一个 */
const HOME_PATH = '/'
const PATTERN_PATH = '/pattern/no1_slidingwindow'
const switchTarget = computed(() => (route.path === HOME_PATH ? PATTERN_PATH : HOME_PATH))
const switchLabel = computed(() => (route.path === HOME_PATH ? '进入模式详情' : '回到首页'))
function switchView() {
  router.push(switchTarget.value)
}

const patterns = raw.patterns || []
const TOTAL = patterns.reduce((n, p) => n + (p.problems || []).length, 0)

/** 答案区支持的语言（暂时只有 JS / Java） */
const LANGS = [
  { key: 'js', label: 'JavaScript', monaco: 'javascript' },
  { key: 'java', label: 'Java', monaco: 'java' },
]

const keyword = ref('')
const openAnswers = ref(new Set())
/** 每道题各自记住当前选中的语言：problemId -> 'js' | 'java' */
const langMap = ref(new Map())
const openFolds = ref(new Set())
const collapsedGroups = ref(new Set())
const drawerOpen = ref(false)
const isMobile = ref(false)
const showToTop = ref(false)
const flashId = ref(null)

/** DOM 元素登记表（不进响应式，滚动定位用） */
const problemEls = new Map()
const patternEls = new Map()
const answerEls = new Map()

function setProblemEl(id, el) {
  if (el) problemEls.set(id, el)
  else problemEls.delete(id)
}
function setPatternEl(slug, el) {
  if (el) patternEls.set(slug, el)
  else patternEls.delete(slug)
}
function setAnswerEl(id, el) {
  if (el) answerEls.set(id, el)
  else answerEls.delete(id)
}

/* ---------------- 搜索过滤 ---------------- */

function matchProblem(pb, pattern, kw) {
  if (!kw) return true
  const hay = [
    pb.title,
    pb.leetcodeNo,
    pb.desc,
    (pb.keywords || []).join(' '),
    pattern.name,
    pattern.coreIdea,
  ]
    .join(' ')
    .toLowerCase()
  return hay.includes(kw)
}

/** 过滤后的模式分组（左右两栏共用；空模式不显示） */
const groups = computed(() => {
  const kw = keyword.value.trim().toLowerCase()
  return patterns
    .map((p) => ({
      ...p,
      problems: (p.problems || []).filter((pb) => matchProblem(pb, p, kw)),
    }))
    .filter((g) => g.problems.length > 0)
})

/* ---------------- 滚动定位 + 高亮 ---------------- */

let flashTimer = null

function flash(id) {
  flashId.value = null
  nextTick(() => {
    flashId.value = id
    clearTimeout(flashTimer)
    flashTimer = setTimeout(() => {
      flashId.value = null
    }, 1500)
  })
}

function scrollToProblem(id) {
  const el = problemEls.get(id)
  if (!el) return
  // 抽屉开着的话先收起（顺带解锁 body 滚动），再定位
  const wasOpen = drawerOpen.value
  if (wasOpen) closeDrawer()
  nextTick(() => {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
    flash(id)
  })
}

function scrollToPattern(slug) {
  const el = patternEls.get(slug)
  if (!el) return
  const wasOpen = drawerOpen.value
  if (wasOpen) closeDrawer()
  nextTick(() => {
    el.scrollIntoView({ behavior: 'smooth', block: 'start' })
  })
}

/* ---------------- 手机端抽屉 ---------------- */

function openDrawer() {
  drawerOpen.value = true
  lockBody()
}

function closeDrawer() {
  drawerOpen.value = false
  unlockBody()
}

function toggleGroup(slug) {
  const next = new Set(collapsedGroups.value)
  if (next.has(slug)) next.delete(slug)
  else next.add(slug)
  collapsedGroups.value = next
}

function groupCollapsed(slug) {
  return collapsedGroups.value.has(slug)
}

/** 组头：手机上折叠/展开该模式的题目列表；电脑上定位到该模式 */
function onGroupHead(g) {
  if (isMobile.value) toggleGroup(g.slug)
  else scrollToPattern(g.slug)
}

let bodyOverflow = ''
function lockBody() {
  bodyOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
}
function unlockBody() {
  document.body.style.overflow = bodyOverflow || ''
}

function onKeydown(e) {
  if (e.key === 'Escape' && drawerOpen.value) closeDrawer()
}

function toTop() {
  window.scrollTo({ top: 0, behavior: 'smooth' })
}

/** 滚过一屏才显示「回到顶部」悬浮钮 */
function onScroll() {
  const y = window.scrollY || document.documentElement.scrollTop || 0
  showToTop.value = y > 600
}

/* ---------------- 答案展开 / 收起 ---------------- */

function toggleAnswer(id) {
  const next = new Set(openAnswers.value)
  if (next.has(id)) {
    next.delete(id)
    openAnswers.value = next
    return
  }
  next.add(id)
  openAnswers.value = next
  // 展开后把答案区滚进视野，用户点了按钮得看得到结果
  nextTick(() => {
    const el = answerEls.get(id)
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  })
}

function isOpen(id) {
  return openAnswers.value.has(id)
}

/* ---------------- 答案区语言切换 ---------------- */

function answerLang(id) {
  return langMap.value.get(id) || 'js'
}

function setAnswerLang(id, lang) {
  const next = new Map(langMap.value)
  next.set(id, lang)
  langMap.value = next
}

/** 取某种语言的解法；数据层还没给 solutions 时退回旧的 solution 字段 */
function codeOf(pb, lang) {
  const fromSolutions = pb.solutions && pb.solutions[lang]
  if (fromSolutions) return fromSolutions
  return lang === 'js' ? pb.solution || '' : ''
}

function monacoLangOf(lang) {
  const hit = LANGS.find((l) => l.key === lang)
  return hit ? hit.monaco : 'javascript'
}

/* ---------------- 示例 / 约束 折叠 ---------------- */

function toggleFold(key) {
  const next = new Set(openFolds.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  openFolds.value = next
}

function foldOpen(key) {
  return openFolds.value.has(key)
}

/* ---------------- 顶栏高度实测 ----------------
   --hb-head：内容上方压着的东西有多高（手册页不显示全局顶栏 → 0）
   --hb-bar ：手册页自己那条窄栏有多高（只有手机上有，用来算滚动定位的留白） */

function measureHeader() {
  const h = document.querySelector('.app-header')
  const v = h ? h.offsetHeight : 0
  document.documentElement.style.setProperty('--hb-head', `${v}px`)
  const bar = document.querySelector('.hb-phone-bar')
  const b = bar ? bar.offsetHeight : 0
  document.documentElement.style.setProperty('--hb-bar', `${b}px`)
}

let resizeTimer = null
function onResize() {
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    measureHeader()
    syncMobile()
  }, 120)
}

/** 手机（≤767）用抽屉，平板/电脑用常驻左栏 */
const mqMobile =
  typeof window !== 'undefined' && window.matchMedia
    ? window.matchMedia('(max-width: 767px)')
    : null
function syncMobile() {
  isMobile.value = !!(mqMobile && mqMobile.matches)
  if (!isMobile.value && drawerOpen.value) closeDrawer()
}

onMounted(() => {
  measureHeader()
  syncMobile()
  onScroll()
  window.addEventListener('resize', onResize)
  window.addEventListener('scroll', onScroll, { passive: true })
  window.addEventListener('keydown', onKeydown)
  if (mqMobile && mqMobile.addEventListener) mqMobile.addEventListener('change', syncMobile)
})

onBeforeUnmount(() => {
  window.removeEventListener('resize', onResize)
  window.removeEventListener('scroll', onScroll)
  window.removeEventListener('keydown', onKeydown)
  if (mqMobile && mqMobile.removeEventListener) mqMobile.removeEventListener('change', syncMobile)
  unlockBody()
  clearTimeout(resizeTimer)
  clearTimeout(flashTimer)
})
</script>

<template>
  <div class="hb-page">
    <!-- 手机端顶部窄栏：☰ + 标题 + 主题切换（电脑/平板上不显示） -->
    <div class="hb-phone-bar">
      <button
        class="hb-menu-toggle"
        :aria-expanded="drawerOpen"
        aria-label="打开目录"
        @click="openDrawer"
      >
        ☰
      </button>
      <span class="hb-phone-title">精讲手册</span>
      <button class="hb-switch-btn" :title="switchLabel" :aria-label="switchLabel" @click="switchView">
        ⇄
      </button>
      <button
        class="hb-theme-btn"
        :title="theme === 'dark' ? '切换到亮色' : '切换到暗色'"
        @click="toggleTheme()"
      >
        {{ theme === 'dark' ? '☀' : '☾' }}
      </button>
    </div>

    <!-- 抽屉遮罩：点一下收起 -->
    <div v-if="drawerOpen" class="hb-overlay" @click="closeDrawer"></div>

    <div class="hb-layout">
      <!-- ---------------- 左侧目录（电脑/平板：常驻；手机：左滑抽屉） ---------------- -->
      <aside class="hb-side" :class="{ 'is-open': drawerOpen }">
        <div class="hb-drawer-head">
          <span class="hb-drawer-title">目录</span>
          <button class="hb-drawer-close" aria-label="关闭目录" @click="closeDrawer">✕</button>
        </div>
        <div class="hb-side-inner">
          <!-- 站点导航：全局顶栏在手册页是隐藏的，这里补上回去别的页面的入口 -->
          <nav class="hb-site-nav">
            <span class="hb-site-nav-title">导航</span>
            <RouterLink class="hb-site-link" to="/" @click="closeDrawer">首页</RouterLink>
            <RouterLink class="hb-site-link" to="/pattern/no1_slidingwindow" @click="closeDrawer">
              模式
            </RouterLink>
            <button
              class="hb-site-link hb-theme-toggle"
              :title="theme === 'dark' ? '切换到亮色' : '切换到暗色'"
              @click="toggleTheme()"
            >
              {{ theme === 'dark' ? '亮色主题' : '暗色主题' }}
            </button>
          </nav>

          <div class="hb-search-box">
            <span class="hb-search-icon">⌕</span>
            <input
              v-model="keyword"
              class="hb-search"
              type="search"
              placeholder="搜索题号 / 标题 / 关键词"
              aria-label="搜索题目"
            />
            <button v-if="keyword" class="hb-search-clear" title="清空" @click="keyword = ''">✕</button>
          </div>

          <nav class="hb-nav">
            <div v-for="g in groups" :key="g.slug" class="hb-nav-group">
              <button class="hb-nav-group-head" @click="onGroupHead(g)">
                <span class="hb-nav-no">{{ g.no }}</span>
                <span class="hb-nav-name">{{ g.name }}</span>
                <span class="hb-nav-count">{{ g.problems.length }}</span>
                <span v-if="isMobile" class="hb-nav-caret">
                  {{ groupCollapsed(g.slug) ? '▶' : '▼' }}
                </span>
              </button>
              <p class="hb-nav-idea" :title="g.coreIdea">{{ g.coreIdea }}</p>
              <ul v-show="!isMobile || !groupCollapsed(g.slug)" class="hb-nav-list">
                <li v-for="pb in g.problems" :key="pb.id">
                  <button
                    class="hb-nav-item"
                    :data-no="pb.leetcodeNo"
                    :data-id="pb.id"
                    @click="scrollToProblem(pb.id)"
                  >
                    <span class="hb-nav-pno">{{ pb.leetcodeNo }}</span>
                    <span class="hb-nav-ptitle">{{ pb.title }}</span>
                  </button>
                </li>
              </ul>
            </div>
            <p v-if="!groups.length" class="hb-nav-empty">没有匹配的题目</p>
          </nav>
        </div>
      </aside>

      <!-- ---------------- 右侧正文 ---------------- -->
      <main class="hb-main">
        <section
          v-for="g in groups"
          :key="g.slug"
          class="hb-group"
          :ref="(el) => setPatternEl(g.slug, el)"
        >
          <header class="hb-group-head">
            <h2 class="hb-group-title">
              <span class="hb-gno">{{ g.no }}</span>
              <span class="hb-gname">{{ g.name }}</span>
            </h2>
            <p class="hb-idea">{{ g.coreIdea }}</p>
            <div class="hb-gmeta">
              <span class="hb-chip">{{ g.complexity }}</span>
              <span class="hb-chip">{{ g.problems.length }} 题</span>
            </div>
          </header>

          <article
            v-for="pb in g.problems"
            :key="pb.id"
            class="hb-problem"
            :class="{ 'is-flash': flashId === pb.id }"
            :data-no="pb.leetcodeNo"
            :data-id="pb.id"
            :ref="(el) => setProblemEl(pb.id, el)"
          >
            <div class="hb-p-head">
              <a
                class="hb-p-no"
                :href="pb.leetcodeUrl"
                target="_blank"
                rel="noopener noreferrer"
                :title="`LeetCode ${pb.leetcodeNo}`"
              >
                {{ pb.leetcodeNo }}
              </a>
              <h3 class="hb-p-title">{{ pb.title }}</h3>
              <span class="badge" :class="difficultyClass(pb.difficulty)">{{ pb.difficulty }}</span>
              <span class="badge badge-muted">Stage {{ pb.stage }}</span>
            </div>

            <div class="hb-p-left">
              <p class="hb-desc">{{ pb.desc }}</p>

              <div v-if="pb.examples && pb.examples.length" class="hb-fold">
                <button
                  class="hb-fold-toggle"
                  :aria-expanded="foldOpen(`${pb.id}:ex`)"
                  @click="toggleFold(`${pb.id}:ex`)"
                >
                  <span class="hb-fold-caret">{{ foldOpen(`${pb.id}:ex`) ? '▼' : '▶' }}</span>
                  示例（{{ pb.examples.length }}）
                </button>
                <div v-if="foldOpen(`${pb.id}:ex`)" class="hb-fold-body">
                  <div v-for="(ex, i) in pb.examples" :key="i" class="hb-example">
                    <span class="hb-example-label">{{ ex.label || `示例 ${i + 1}` }}</span>
                    <div class="hb-example-io">
                      <div><span class="hb-io-k">输入</span><code>{{ ex.input }}</code></div>
                      <div><span class="hb-io-k">输出</span><code>{{ ex.output }}</code></div>
                    </div>
                  </div>
                </div>
              </div>

              <div v-if="pb.constraints && pb.constraints.length" class="hb-fold">
                <button
                  class="hb-fold-toggle"
                  :aria-expanded="foldOpen(`${pb.id}:ct`)"
                  @click="toggleFold(`${pb.id}:ct`)"
                >
                  <span class="hb-fold-caret">{{ foldOpen(`${pb.id}:ct`) ? '▼' : '▶' }}</span>
                  提示 / 约束（{{ pb.constraints.length }}）
                </button>
                <ul v-if="foldOpen(`${pb.id}:ct`)" class="hb-constraints">
                  <li v-for="(c, i) in pb.constraints" :key="i">{{ c }}</li>
                </ul>
              </div>
            </div>

            <div class="hb-p-right">
              <div class="hb-actions">
                <button class="btn btn-sm hb-toggle" @click="toggleAnswer(pb.id)">
                  {{ isOpen(pb.id) ? '收起答案' : '查看答案' }}
                </button>
                <RouterLink class="btn btn-sm btn-primary" :to="`/problem/${pb.id}`">
                  在题目页打开 →
                </RouterLink>
              </div>

              <div
                v-if="isOpen(pb.id)"
                class="hb-answer"
                :ref="(el) => setAnswerEl(pb.id, el)"
              >
                <div class="hb-lang-tabs">
                  <button
                    v-for="l in LANGS"
                    :key="l.key"
                    class="hb-lang-tab"
                    :class="{ 'is-active': answerLang(pb.id) === l.key }"
                    @click="setAnswerLang(pb.id, l.key)"
                  >
                    {{ l.label }}
                  </button>
                </div>
                <div
                  v-if="codeOf(pb, answerLang(pb.id))"
                  class="hb-answer-editor"
                  :key="`${pb.id}:${answerLang(pb.id)}`"
                >
                  <CodeEditor
                    :model-value="codeOf(pb, answerLang(pb.id))"
                    :read-only="true"
                    :language="monacoLangOf(answerLang(pb.id))"
                  />
                </div>
                <p v-else class="hb-answer-empty">该语言暂无解法</p>
              </div>
            </div>
          </article>
        </section>

        <p v-if="!groups.length" class="hb-empty">没有匹配的题目，换个关键词试试。</p>
      </main>
    </div>

    <!-- 回到顶部（滚过一屏才出现） -->
    <button
      class="hb-to-top"
      :class="{ 'is-visible': showToTop }"
      aria-label="回到顶部"
      @click="toTop"
    >
      ↑
    </button>
  </div>
</template>
