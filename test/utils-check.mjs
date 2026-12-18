/**
 * 工具函数冒烟测试。
 *
 *   node test/utils-check.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { diffLines, diffStats } from '../src/utils/diff.js'
import { deepEqual, deserializeValue, formatValue } from '../src/utils/sandbox.js'
import { templateCodeFor, canPractice } from '../src/utils/practice.js'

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

console.log('\n== 工具函数冒烟测试 ==\n')

/* ---------- diff ---------- */
{
  const rows = diffLines('a\nb\nc', 'a\nx\nc')
  assert('相同行标记为 same', rows.filter((r) => r.type === 'same').length === 2, JSON.stringify(rows))
  assert('删除行被识别', rows.some((r) => r.type === 'del' && r.left === 'b'))
  assert('新增行被识别', rows.some((r) => r.type === 'add' && r.right === 'x'))
  const st = diffStats(rows)
  assert('diff 统计正确', st.added === 1 && st.removed === 1, JSON.stringify(st))

  const same = diffLines('x\ny', 'x\ny')
  assert('完全一致时无增删', diffStats(same).added === 0 && diffStats(same).removed === 0)
}

/* ---------- deepEqual / deserializeValue / formatValue ---------- */
{
  assert('数值相等', deepEqual(6.75, 6.75))
  assert('浮点误差容忍', deepEqual(0.1 + 0.2, 0.3))
  assert('NaN 与 NaN 相等', deepEqual(NaN, NaN))
  assert('数组深比较', deepEqual([1, [2, 3]], [1, [2, 3]]))
  assert('数组长度不同不相等', !deepEqual([1], [1, 2]))
  assert('undefined 与 undefined 相等', deepEqual(undefined, undefined))
  assert('undefined 与 null 不相等', !deepEqual(undefined, null))

  const d = deserializeValue({ '@@type': 'undefined' })
  assert('undefined 反序列化', d === undefined)
  assert('NaN 反序列化', Number.isNaN(deserializeValue({ '@@type': 'nan' })))
  assert('Infinity 反序列化', deserializeValue({ '@@type': 'infinity' }) === Infinity)

  assert('数组格式化', formatValue([1, 2]).includes('1'))
  assert('undefined 格式化', formatValue(undefined) === 'undefined')
  assert('树入参格式化', formatValue({ __tree__: [3, 9, 20] }).startsWith('TreeNode'))
}

/* ---------- 练习模式：编辑器内容选择（真实数据全量校验） ---------- */
{
  const data = JSON.parse(
    readFileSync(fileURLToPath(new URL('../src/data/questions.json', import.meta.url)), 'utf8'),
  )
  const probs = []
  for (const p of data.patterns || []) for (const pb of p.problems || []) probs.push(pb)

  let practiceOk = 0
  let solutionOk = 0
  let noSkeleton = 0
  for (const pb of probs) {
    // 练习模式：显示 skeleton（没有骨架的题退回参考答案）
    if (templateCodeFor(pb, true) === (pb.skeleton && pb.skeleton.trim() ? pb.skeleton : pb.solution || '')) {
      practiceOk++
    }
    // 普通模式：显示参考答案
    if (templateCodeFor(pb, false) === (pb.solution || '')) solutionOk++
    if (!canPractice(pb)) noSkeleton++
  }
  assert('练习模式内容选择正确（全部题目）', practiceOk === probs.length, `${practiceOk}/${probs.length}`)
  assert('普通模式内容选择正确（全部题目）', solutionOk === probs.length, `${solutionOk}/${probs.length}`)
  assert('练习模式开关可用性判断正确', noSkeleton === 0 || canPractice({ skeleton: '' }) === false)
  assert('空骨架的题会退回参考答案', templateCodeFor({ solution: 'SOL', skeleton: '' }, true) === 'SOL')
  assert('空骨架的题禁用练习模式', canPractice({ skeleton: '   ' }) === false)
}

console.log(`\n结果: ${passed} 通过 / ${failed} 失败\n`)
process.exit(failed ? 1 : 0)
