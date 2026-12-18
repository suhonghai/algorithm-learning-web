/**
 * 端到端检查：拿 **真实数据**（src/data/questions.json）里的每道题，
 * 用沙箱 runner 跑一遍参考答案，逐条比对期望值。
 *
 * 这是「沙箱能不能真的跑通一道题并比对测试用例」的最直接验证。
 * 支持三种用例模式：return / mutate / class。
 *
 *   node test/realdata-check.mjs
 */
import { readFileSync } from 'node:fs'
import { fileURLToPath, URL } from 'node:url'
import { runInVm } from './vmRunner.mjs'
import { deepEqual, deserializeValue } from '../src/utils/sandbox.js'

const dataPath = fileURLToPath(new URL('../src/data/questions.json', import.meta.url))
const raw = readFileSync(dataPath, 'utf8')
const data = JSON.parse(raw)

const problems = []
for (const p of data.patterns || []) {
  for (const pb of p.problems || []) problems.push({ ...pb, patternName: p.name })
}

console.log(`\n== 真实数据端到端检查（${problems.length} 道题）==\n`)

/** 按 check 模式跑一条用例，返回 { ok, actual, steps } */
function runOne(pb, t, code) {
  const check = t.check || 'return'
  const res = runInVm({
    code: code === undefined ? pb.solution || '' : code,
    entryFn: pb.entryFn,
    helpers: pb.helpers || [],
    args: t.args || [],
    check,
    className: t.className || null,
    ctorArgs: t.ctorArgs || [],
    ops: t.ops || [],
    runId: `${pb.id}::${t.label}`,
  })
  if (!res.ok) return { ok: false, error: res.error, check }

  if (check === 'class') {
    const expects = (t.ops || [])
      .filter((op) => op && Object.prototype.hasOwnProperty.call(op, 'expect'))
      .map((op) => ({ op: op.op, expected: deserializeValue(op.expect) }))
    const values = Array.isArray(res.values) ? res.values : []
    const steps = expects.map((e, i) => {
      const actual = values[i] ? deserializeValue(values[i].value) : undefined
      return { op: e.op, expected: e.expected, actual, pass: !!values[i] && deepEqual(actual, e.expected) }
    })
    return { ok: steps.every((s) => s.pass), steps, check }
  }

  const actual = deserializeValue(res.value)
  const expected = deserializeValue(t.expected)
  return { ok: deepEqual(actual, expected), actual, expected, check }
}

let okTests = 0
let failTests = 0
let compileFail = 0
let runFail = 0
const modeCount = { return: 0, mutate: 0, class: 0 }
const failures = []

for (const pb of problems) {
  for (const t of pb.tests || []) {
    const mode = t.check || 'return'
    modeCount[mode] = (modeCount[mode] || 0) + 1
    const r = runOne(pb, t)
    if (!r.ok) {
      if (/编译失败/.test(r.error || '')) compileFail++
      else runFail++
      failures.push({ id: pb.id, label: t.label, mode, error: r.error })
      failTests++
      continue
    }
    okTests++
  }
}

/* --------- 练习模式：TODO 骨架能不能编译 + 找到入口函数 --------- */
let skelOk = 0
let skelFail = 0
const skelFailures = []
for (const pb of problems) {
  const sk = pb.skeleton
  if (!sk || !sk.trim()) continue
  const t = (pb.tests || [])[0]
  if (!t) continue
  const r = runOne(pb, t, sk)
  // 骨架是空的，结果通常和期望值不等 —— 这里只关心
  // 「能不能编译 + 能不能定位到入口函数 / 类 / 方法」
  const fatal = /编译失败|没有找到入口函数|没有方法|构造/.test(r.error || '')
  if (fatal) {
    skelFail++
    skelFailures.push({ id: pb.id, error: r.error })
  } else {
    skelOk++
  }
}

console.log(`  通过用例: ${okTests} / ${okTests + failTests}`)
console.log(`  失败用例: ${failTests}  (编译错误 ${compileFail} / 运行错误 ${runFail})`)
console.log(`  按模式: ${JSON.stringify(modeCount)}`)
console.log(`  覆盖题目: ${problems.filter((p) => (p.tests || []).length).length} / ${problems.length}`)
console.log(`  练习骨架可编译可定位: ${skelOk} / ${skelOk + skelFail}`)

if (failures.length) {
  console.log('\n  失败明细（前 20 条）:')
  for (const f of failures.slice(0, 20)) {
    console.log('   -', f.id, '|', f.label, '|', f.mode, '|', f.error || '')
  }
}

if (skelFailures.length) {
  console.log('\n  骨架失败明细（前 20 条）:')
  for (const f of skelFailures.slice(0, 20)) {
    console.log('   -', f.id, '|', (f.error || '').split('\n')[0])
  }
}

console.log('')
process.exit(failTests || skelFail ? 1 : 0)
