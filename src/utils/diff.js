/**
 * 极简行级 diff（LCS 动态规划），用于「你写的代码 vs 参考答案」对比。
 * 不引第三方 diff 库，保持依赖最少。
 *
 * @param {string} oldText 左侧（你的代码）
 * @param {string} newText 右侧（参考答案）
 * @returns {Array<{type: 'same'|'add'|'del', left: string|null, right: string|null, leftNo: number|null, rightNo: number|null}>}
 */
export function diffLines(oldText = '', newText = '') {
  const a = String(oldText).split('\n')
  const b = String(newText).split('\n')
  const n = a.length
  const m = b.length

  // 长度保护：超大文件退化成「整体替换」，避免 O(n*m) 卡死页面
  if (n * m > 4_000_000) {
    return [
      ...a.map((line) => ({ type: 'del', left: line, right: null, leftNo: null, rightNo: null })),
      ...b.map((line) => ({ type: 'add', left: null, right: line, leftNo: null, rightNo: null })),
    ]
  }

  // dp[i][j] = a[i..] 与 b[j..] 的最长公共子序列长度
  const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1])
    }
  }

  const rows = []
  let i = 0
  let j = 0
  let leftNo = 1
  let rightNo = 1
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      rows.push({ type: 'same', left: a[i], right: b[j], leftNo: leftNo++, rightNo: rightNo++ })
      i++
      j++
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      rows.push({ type: 'del', left: a[i], right: null, leftNo: leftNo++, rightNo: null })
      i++
    } else {
      rows.push({ type: 'add', left: null, right: b[j], leftNo: null, rightNo: rightNo++ })
      j++
    }
  }
  while (i < n) {
    rows.push({ type: 'del', left: a[i], right: null, leftNo: leftNo++, rightNo: null })
    i++
  }
  while (j < m) {
    rows.push({ type: 'add', left: null, right: b[j], leftNo: null, rightNo: rightNo++ })
    j++
  }
  return rows
}

/** 统计 diff 结果：新增行数 / 删除行数 */
export function diffStats(rows = []) {
  let added = 0
  let removed = 0
  for (const r of rows) {
    if (r.type === 'add') added++
    else if (r.type === 'del') removed++
  }
  return { added, removed }
}
