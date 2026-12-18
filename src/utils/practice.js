/**
 * 练习模式相关的纯函数。
 *
 * 单独放一个文件（不 import 数据），是为了能被 Node 直接 import 做单元测试
 * —— src/data/index.js 里是 JSON import，Node 原生 ESM 需要 import attribute。
 */

/**
 * 练习模式下编辑器应该显示的内容。
 *  - practice = true  且该题有 skeleton → 显示 TODO 骨架
 *  - 否则 → 显示参考答案
 */
export function templateCodeFor(problem, practice) {
  if (!problem) return ''
  if (practice && problem.skeleton && problem.skeleton.trim()) return problem.skeleton
  return problem.solution || ''
}

/** 该题能否开启练习模式（有没有 TODO 骨架） */
export function canPractice(problem) {
  return !!(problem && problem.skeleton && problem.skeleton.trim())
}
