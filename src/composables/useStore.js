/**
 * 全局状态（composable + localStorage，不引 Pinia）。
 *
 * 持久化内容：
 *   - theme            亮色 / 暗色
 *   - search           首页搜索关键词
 *   - solutions[pid]   每道题用户写的代码
 *   - practice[pid]    每道题是否开启「练习模式」
 *   - passed[pid]      是否已通过全部测试用例
 */
import { ref, watch } from 'vue'

const STORAGE_KEY = 'algorithm-patterns-web:v1'

function readStore() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch (e) {
    return {}
  }
}

const initial = readStore()

export const theme = ref(initial.theme === 'light' ? 'light' : 'dark')
export const searchKeyword = ref(initial.search || '')
export const solutions = ref(initial.solutions || {})
export const practiceFlags = ref(initial.practice || {})
export const passedMap = ref(initial.passed || {})

function persist() {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        theme: theme.value,
        search: searchKeyword.value,
        solutions: solutions.value,
        practice: practiceFlags.value,
        passed: passedMap.value,
      }),
    )
  } catch (e) {
    /* 隐私模式 / 配额满，忽略 */
  }
}

watch([theme, searchKeyword, solutions, practiceFlags, passedMap], persist, { deep: true })

export function toggleTheme() {
  theme.value = theme.value === 'dark' ? 'light' : 'dark'
}

export function getSolution(id) {
  return solutions.value[id] || ''
}

export function setSolution(id, code) {
  const next = { ...solutions.value }
  next[id] = code
  solutions.value = next
}

export function isPracticeMode(id) {
  return !!practiceFlags.value[id]
}

export function setPracticeMode(id, on) {
  const next = { ...practiceFlags.value }
  if (on) next[id] = true
  else delete next[id]
  practiceFlags.value = next
}

export function markPassed(id, passed) {
  const next = { ...passedMap.value }
  if (passed) next[id] = true
  else delete next[id]
  passedMap.value = next
}

export function isPassed(id) {
  return !!passedMap.value[id]
}

/** 把主题写到 <html> 上，供 CSS 变量切换 */
export function applyTheme() {
  if (typeof document === 'undefined') return
  document.documentElement.setAttribute('data-theme', theme.value)
}
