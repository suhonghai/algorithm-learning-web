<script setup>
import { ref, computed, watch, onMounted, onBeforeUnmount } from 'vue'
import { useRoute } from 'vue-router'
import { findProblem, difficultyClass } from '../utils/data.js'
import { templateCodeFor, canPractice as canPracticeOf } from '../utils/practice.js'
import { runTests, runInSandbox, deserializeValue } from '../utils/sandbox.js'
import {
  getSolution,
  setSolution,
  isPracticeMode,
  setPracticeMode,
  markPassed,
  isPassed,
} from '../composables/useStore.js'
import CodeEditor from '../components/CodeEditor.vue'
import TestResultList from '../components/TestResultList.vue'

const route = useRoute()

const problem = computed(() => findProblem(route.params.id))

/* ---------------- 练习模式 / 编辑器内容 ---------------- */

const practice = ref(false)
const code = ref('')
const showReference = ref(false)
const loading = ref(false)
const results = ref([])
const status = ref(null) // { type: 'ok'|'err'|'busy', text }
const timeout = ref(3000)

const canPractice = computed(() => canPracticeOf(problem.value))

const draftKey = computed(() => {
  if (!problem.value) return ''
  return `${problem.value.id}::${practice.value ? 'practice' : 'solution'}`
})

function templateCode() {
  return templateCodeFor(problem.value, practice.value)
}

function loadDraft() {
  if (!problem.value) return
  practice.value = isPracticeMode(problem.value.id)
  const saved = getSolution(draftKey.value)
  code.value = saved || templateCode()
}

watch(problem, loadDraft, { immediate: true })
watch(draftKey, () => {
  // 切换模式后切到另一个草稿（各自独立保存，互不覆盖）
  const saved = getSolution(draftKey.value)
  code.value = saved || templateCode()
})

watch(code, (v) => {
  if (draftKey.value) setSolution(draftKey.value, v)
})

function togglePractice() {
  if (!canPractice.value) return
  const next = !practice.value
  practice.value = next
  setPracticeMode(problem.value.id, next)
}

function resetCode() {
  code.value = templateCode()
}

/* ---------------- 运行 ---------------- */

async function run() {
  if (!problem.value) return
  loading.value = true
  status.value = { type: 'busy', text: '运行中…' }
  results.value = []
  const t = timeout.value
  try {
    const tests = problem.value.tests || []
    if (tests.length) {
      const res = await runTests({
        code: code.value,
        entryFn: problem.value.entryFn,
        helpers: problem.value.helpers || [],
        tests,
        timeout: t,
      })
      results.value = res
      const failed = res.filter((r) => !r.pass)
      // 入口函数名对不上时沙箱会自动兜底匹配，给个提示让用户知道
      const fallback = res.find((r) => r.usedFallback)
      const fallbackHint = fallback
        ? `（已自动匹配函数 \`${fallback.fnName}\`）`
        : ''
      if (failed.length === 0) {
        status.value = { type: 'ok', text: `全部通过：${res.length}/${res.length} 条用例${fallbackHint}` }
        markPassed(problem.value.id, true)
      } else {
        status.value = {
          type: 'err',
          text: `${failed.length}/${res.length} 条用例未通过（${t}ms 超时限制）${fallbackHint}`,
        }
        markPassed(problem.value.id, false)
      }
    } else {
      // 没有测试用例时，至少跑一次，把编译 / 运行错误暴露出来
      const res = await runInSandbox({
        code: code.value,
        entryFn: problem.value.entryFn,
        helpers: problem.value.helpers || [],
        args: [],
        timeout: t,
      })
      results.value = [
        {
          label: '自检（该题暂无标准用例）',
          args: [],
          expected: undefined,
          actual: res.ok ? deserializeValue(res.value) : undefined,
          pass: !!res.ok,
          error: res.error || null,
          timeout: !!res.timeout,
          logs: res.logs || [],
          duration: res.duration,
        },
      ]
      status.value = res.ok
        ? { type: 'ok', text: '代码可以正常运行（该题用例待补充）' }
        : { type: 'err', text: res.error }
    }
  } catch (e) {
    status.value = { type: 'err', text: '运行异常：' + (e && e.message ? e.message : e) }
  } finally {
    loading.value = false
  }
}

const passed = computed(() => (problem.value ? isPassed(problem.value.id) : false))

/* 该题用到了哪几种用例模式（return / mutate / class） */
const testModes = computed(() => {
  const set = new Set()
  for (const t of (problem.value && problem.value.tests) || []) set.add(t.check || 'return')
  return [...set]
})

const CHECK_LABEL = { return: '比较返回值', mutate: '原地修改', class: '实例方法' }

/* ---------------- 手机端：题目描述默认收起 ----------------
   手机上首屏很宝贵，描述默认折成一条摘要条（标题 + 题号 + 难度），
   点一下展开；平板和电脑保持原来的整段显示。 */
const NARROW = '(max-width: 767px)'
const isNarrow = ref(false)
const descOpen = ref(false)
let mq = null

function syncNarrow(e) {
  isNarrow.value = e.matches
}

onMounted(() => {
  mq = window.matchMedia(NARROW)
  isNarrow.value = mq.matches
  mq.addEventListener('change', syncNarrow)
})

onBeforeUnmount(() => {
  if (mq) mq.removeEventListener('change', syncNarrow)
})

const descCollapsed = computed(() => isNarrow.value && !descOpen.value)

const testModeHint = computed(() => {
  const modes = testModes.value
  if (modes.includes('mutate')) {
    return '包含「原地修改」用例：比较的是入口函数执行后第一个参数被修改后的值，而不是返回值。'
  }
  if (modes.includes('class')) {
    return '包含「实例方法」用例：会 new 出一个实例并按顺序调用各个方法，只有带期望值的那一步才做比对。'
  }
  return ''
})
</script>

<template>
  <div v-if="problem" class="problem-layout">
    <!-- 左栏：题目描述 -->
    <section class="col panel">
      <div class="col-head">
        <span>题目描述</span>
        <span class="spacer" />
        <a
          v-if="problem.leetcodeUrl"
          :href="problem.leetcodeUrl"
          target="_blank"
          rel="noopener noreferrer"
          class="badge badge-accent"
          >LeetCode ↗</a
        >
      </div>
      <button v-if="isNarrow" class="desc-summary" @click="descOpen = !descOpen">
        <span class="ds-title">{{ problem.title }}</span>
        <span class="ds-meta">#{{ problem.leetcodeNo }} · {{ problem.difficulty }}</span>
        <span class="ds-caret">{{ descOpen ? '收起 ▲' : '展开 ▼' }}</span>
      </button>
      <div class="col-body desc-block" v-show="!descCollapsed">
        <div class="problem-title-row">
          <h1>{{ problem.title }}</h1>
          <span class="badge" :class="difficultyClass(problem.difficulty)">{{ problem.difficulty }}</span>
          <span v-if="passed" class="badge badge-easy">已通过</span>
        </div>
        <div style="color: var(--text-faint); font-size: 12.5px; margin-bottom: 12px">
          #{{ problem.leetcodeNo }} · Stage {{ problem.stage }} ·
          <code>{{ problem.signature }}</code>
        </div>

        <h3>描述</h3>
        <div class="desc-text">{{ problem.desc }}</div>

        <template v-if="(problem.examples || []).length">
          <h3>示例</h3>
          <div v-for="(ex, i) in problem.examples" :key="i" class="example-item">
            <div class="ex-label">{{ ex.label }}</div>
            <pre>{{ ex.input }}</pre>
            <pre>输出: {{ ex.output }}</pre>
          </div>
        </template>

        <template v-if="(problem.constraints || []).length">
          <h3>提示</h3>
          <ul class="constraint-list">
            <li v-for="(c, i) in problem.constraints" :key="i">{{ c }}</li>
          </ul>
        </template>

        <template v-if="testModes.length && testModes.some((m) => m !== 'return')">
          <h3>用例模式</h3>
          <div style="display: flex; gap: 6px; flex-wrap: wrap">
            <span v-for="m in testModes" :key="m" class="badge badge-muted">{{ CHECK_LABEL[m] || m }}</span>
          </div>
          <div style="color: var(--text-dim); font-size: 12.6px; margin-top: 6px">{{ testModeHint }}</div>
        </template>

        <template v-if="(problem.helpers || []).length">
          <h3>辅助定义</h3>
          <div style="color: var(--text-dim); font-size: 12.8px">
            运行时会自动注入：<code v-for="h in problem.helpers" :key="h">{{ h }}</code>
          </div>
        </template>
      </div>
    </section>

    <!-- 中栏：代码编辑器 -->
    <section class="col panel">
      <div class="editor-toolbar">
        <button class="btn btn-primary" :disabled="loading" @click="run">
          {{ loading ? '运行中…' : '▶ 运行' }}
        </button>
        <button class="btn" :disabled="loading" @click="resetCode">
          {{ practice && canPractice ? '重置为骨架' : '重置为参考答案' }}
        </button>
        <button class="btn" @click="showReference = !showReference">
          {{ showReference ? '隐藏参考答案' : '显示参考答案' }}
        </button>

        <span class="spacer" />

        <label class="switch" :class="{ disabled: !canPractice }" :title="canPractice ? '' : '该题没有提供 TODO 骨架'">
          <input type="checkbox" :checked="practice" :disabled="!canPractice" @change="togglePractice" />
          练习模式
        </label>

        <span class="toolbar-label">单条超时</span>
        <select
          v-model.number="timeout"
          class="btn timeout-select"
          title="单条用例的执行上限，防止死循环卡死页面"
        >
          <option :value="1000">1s</option>
          <option :value="3000">3s</option>
          <option :value="5000">5s</option>
          <option :value="10000">10s</option>
        </select>
      </div>

      <div v-if="!canPractice" style="padding: 6px 12px; font-size: 12px; color: var(--text-faint); border-bottom: 1px solid var(--border)">
        该题未提供 TODO 骨架，练习模式不可用。
      </div>

      <CodeEditor v-model="code" language="javascript" />

      <div v-if="showReference" style="flex: 0 0 42%; display: flex; flex-direction: column; border-top: 1px solid var(--border)">
        <div class="col-head">
          <span>参考答案（只读）</span>
          <span class="spacer" />
          <span class="col-note">Monaco readonly</span>
        </div>
        <CodeEditor :model-value="problem.solution" :read-only="true" language="javascript" />
      </div>

      <div v-if="status" class="run-status" :class="status.type">{{ status.text }}</div>
    </section>

    <!-- 右栏：测试结果 -->
    <section class="col panel">
      <div class="tabs">
        <span class="tab-label">测试结果</span>
      </div>
      <div class="col-body">
        <TestResultList :results="results" :loading="loading" />
      </div>
    </section>
  </div>

  <div v-else class="container">
    <div class="empty-hint">
      没有找到这道题。<RouterLink to="/">返回首页</RouterLink>
    </div>
  </div>
</template>
