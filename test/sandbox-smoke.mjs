/**
 * 沙箱 runner 的离线冒烟测试。
 *
 * 不需要浏览器：把 runner 源码塞进 node:vm 里跑，模拟 iframe 的
 * addEventListener / parent.postMessage，然后逐条断言返回值。
 *
 *   node test/sandbox-smoke.mjs
 */

import { runInVm as runOnce } from './vmRunner.mjs'

let passed = 0
let failed = 0

function assert(name, cond, extra) {
  if (cond) {
    passed++
    console.log('  ✓', name)
  } else {
    failed++
    console.log('  ✗', name, extra === undefined ? '' : JSON.stringify(extra))
  }
}

console.log('\n== 沙箱 runner 冒烟测试 ==\n')

/* 1. var foo = function(){} 风格 */
{
  const r = runOnce({
    code: 'var foo = function (a, b) { return a + b; };',
    entryFn: 'foo',
    args: [2, 3],
  })
  assert('var 风格入口函数可用', r.ok === true && r.value === 5, r)
}

/* 2. function foo(){} 风格 */
{
  const r = runOnce({
    code: 'function foo(a, b) { return a * b; }',
    entryFn: 'foo',
    args: [4, 5],
  })
  assert('function 声明风格入口函数可用', r.ok === true && r.value === 20, r)
}

/* 3. 入口函数名字对不上，但代码里只有一个函数 → 自动兜底匹配 */
{
  const r = runOnce({
    code: 'function slidingWindow(s) { return s.length; }',
    entryFn: 'lengthOfLongestSubstring',
    args: ['abc'],
  })
  assert(
    '入口函数名不匹配时，唯一候选函数自动兜底',
    r.ok === true && r.value === 3 && r.usedFallback === true && r.fnName === 'slidingWindow',
    r,
  )
}

/* 3b. 有多个候选函数 → 报歧义错误并列出候选 */
{
  const r = runOnce({
    code: 'function slidingWindow(s) { return 1; }\nfunction helper(s) { return 2; }',
    entryFn: 'lengthOfLongestSubstring',
  })
  assert(
    '多个候选函数时报歧义错误并列出函数名',
    r.ok === false && /没有找到入口函数/.test(r.error) && /slidingWindow/.test(r.error),
    r,
  )
}

/* 3c. 一个函数都没有 */
{
  const r = runOnce({ code: 'var x = 1;', entryFn: 'foo' })
  assert('没有函数定义时报错', r.ok === false && /没有找到入口函数/.test(r.error), r)
}

/* 4. 编译错误 */
{
  const r = runOnce({ code: 'function foo( { return 1; }', entryFn: 'foo' })
  assert('语法错误被捕获', r.ok === false && /编译失败/.test(r.error), r)
}

/* 5. 运行时错误 */
{
  const r = runOnce({ code: 'function foo() { null.x; }', entryFn: 'foo' })
  assert('运行时错误被捕获', r.ok === false && /运行出错/.test(r.error), r)
}

/* 6. undefined 返回值不被 JSON 静默丢掉 */
{
  const r = runOnce({ code: 'function foo() { return undefined; }', entryFn: 'foo' })
  assert('undefined 被显式序列化', r.ok === true && r.value && r.value['@@type'] === 'undefined', r)
}

/* 7. NaN / Infinity */
{
  const r = runOnce({ code: 'function foo() { return [NaN, Infinity, -Infinity]; }', entryFn: 'foo' })
  assert(
    'NaN / Infinity 被显式序列化',
    r.ok === true &&
      r.value[0]['@@type'] === 'nan' &&
      r.value[1]['@@type'] === 'infinity' &&
      r.value[2]['@@type'] === '-infinity',
    r,
  )
}

/* 8. 循环引用 */
{
  const r = runOnce({
    code: 'function foo() { const a = { name: "a" }; a.self = a; return a; }',
    entryFn: 'foo',
  })
  assert('循环引用被标记为 circular', r.ok === true && r.value.self['@@type'] === 'circular', r)
}

/* 9. 返回函数 */
{
  const r = runOnce({ code: 'function foo() { return function inner() {}; }', entryFn: 'foo' })
  assert('函数返回值被标记', r.ok === true && r.value['@@type'] === 'function', r)
}

/* 10. TreeNode 注入 + 入参还原 + 返回值可读化 */
{
  const r = runOnce({
    code: 'function foo(root) { return root.left.val + root.right.val; }',
    entryFn: 'foo',
    helpers: ['TreeNode'],
    args: [{ __tree__: [1, 2, 3] }],
  })
  assert('TreeNode 注入后入参被还原成真实实例', r.ok === true && r.value === 5, r)
}

/* 11. 返回 TreeNode -> 层序数组 */
{
  const r = runOnce({
    code: 'function foo(root) { return root; }',
    entryFn: 'foo',
    helpers: ['TreeNode'],
    args: [{ __tree__: [3, 9, 20, null, null, 15, 7] }],
  })
  assert(
    'TreeNode 返回值转成层序数组',
    r.ok === true &&
      r.value['@@type'] === 'TreeNode' &&
      JSON.stringify(r.value.tree) === JSON.stringify([3, 9, 20, null, null, 15, 7]),
    r,
  )
}

/* 12. ListNode 注入 */
{
  const r = runOnce({
    code: 'function foo(head) { const out = []; let n = head; while (n) { out.push(n.val); n = n.next; } return out; }',
    entryFn: 'foo',
    helpers: ['ListNode'],
    args: [{ __list__: [1, 2, 3] }],
  })
  assert('ListNode 注入后入参被还原成真实实例', r.ok === true && JSON.stringify(r.value) === '[1,2,3]', r)
}

/* 13. console.log 被捕获 */
{
  const r = runOnce({
    code: 'function foo() { console.log("hello", 42); return 1; }',
    entryFn: 'foo',
  })
  assert('console 输出被捕获', r.ok === true && r.logs.some((l) => l.includes('hello') && l.includes('42')), r.logs)
}

/* 13b. mutate 模式：比较 args[0] 被原地修改后的值 */
{
  const r = runOnce({
    code: 'var sortColors = function (nums) { let p0 = 0, p2 = nums.length - 1, i = 0; while (i <= p2) { if (nums[i] === 0) { [nums[p0], nums[i]] = [nums[i], nums[p0]]; p0++; i++; } else if (nums[i] === 2) { [nums[p2], nums[i]] = [nums[i], nums[p2]]; p2--; } else { i++; } } };',
    entryFn: 'sortColors',
    check: 'mutate',
    args: [[2, 0, 2, 1, 1, 0]],
  })
  assert(
    'mutate 模式返回修改后的 args[0]',
    r.ok === true && JSON.stringify(r.value) === JSON.stringify([0, 0, 1, 1, 2, 2]),
    r,
  )
}

/* 13c. class 模式（class 声明写法） */
{
  const r = runOnce({
    code: `class MinStack {
  constructor() { this.s = []; this.m = []; }
  push(v) { this.s.push(v); this.m.push(Math.min(v, this.m.length ? this.m[this.m.length - 1] : v)); }
  pop() { this.s.pop(); this.m.pop(); }
  top() { return this.s[this.s.length - 1]; }
  getMin() { return this.m[this.m.length - 1]; }
}`,
    entryFn: 'MinStack',
    check: 'class',
    className: 'MinStack',
    ctorArgs: [],
    ops: [
      { op: 'push', args: [-2] },
      { op: 'push', args: [0] },
      { op: 'push', args: [-3] },
      { op: 'getMin', args: [], expect: -3 },
      { op: 'pop', args: [] },
      { op: 'top', args: [], expect: 0 },
    ],
  })
  assert(
    'class 模式（class 声明）只回传带 expect 的 op',
    r.ok === true && r.values.length === 2 && r.values[0].value === -3 && r.values[1].value === 0,
    r,
  )
}

/* 13d. class 模式（var 构造函数 + 原型方法写法） */
{
  const r = runOnce({
    code: `var buildPreSum = function (nums) { const p = new Array(nums.length + 1).fill(0); for (let i = 0; i < nums.length; i++) p[i + 1] = p[i] + nums[i]; return p; };
var NumArray = function (nums) { this.preSum = buildPreSum(nums); };
NumArray.prototype.sumRange = function (l, r) { return this.preSum[r + 1] - this.preSum[l]; };`,
    entryFn: 'NumArray',
    check: 'class',
    className: 'NumArray',
    ctorArgs: [[-2, 0, 3, -5, 2, -1]],
    ops: [
      { op: 'sumRange', args: [0, 2], expect: 1 },
      { op: 'sumRange', args: [2, 5], expect: -1 },
    ],
  })
  assert(
    'class 模式（原型式写法）能 new 出来并调原型方法',
    r.ok === true && r.values.length === 2 && r.values[0].value === 1 && r.values[1].value === -1,
    r,
  )
}

/* 13e. class 模式：方法不存在时报错 */
{
  const r = runOnce({
    code: 'class Foo { constructor() {} }',
    entryFn: 'Foo',
    check: 'class',
    className: 'Foo',
    ctorArgs: [],
    ops: [{ op: 'missingMethod', args: [] }],
  })
  assert('class 模式方法不存在时报错', r.ok === false && /没有方法/.test(r.error), r)
}

/* 14. runId 不匹配的旧消息被忽略 */
{
  const r = runOnce({
    code: 'function foo(){return 1}',
    entryFn: 'foo',
    runId: 'run-A',
    messageRunId: 'run-B', // 迟到的旧消息
  })
  assert('runId 不匹配的旧消息不产生结果', r.ok === false && /没有回传/.test(r.error || ''), r)
}

/* 15. 真实题目代码（mock 里的 LeetCode_643） */
{
  const r = runOnce({
    code: `function LeetCode_643(s,k){
    let left = 0;
    let sum =0;
    let max = -Infinity;
    for (let right=0;right<s.length;right++){
      sum+=s[right];
      while(right-left+1===k){
        max = Math.max(max,sum/k)
        sum-=s[left];
        left++
      }
    }
    return max
}`,
    entryFn: 'LeetCode_643',
    args: [[1, 12, -5, -6, 50, 3], 4],
  })
  assert('真实题目代码跑通并得到 12.75', r.ok === true && Math.abs(r.value - 12.75) < 1e-9, r)
}

console.log(`\n结果: ${passed} 通过 / ${failed} 失败\n`)
process.exit(failed ? 1 : 0)
