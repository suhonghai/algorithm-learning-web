import raw, { DATA_SOURCE } from '../data/index.js'

export { DATA_SOURCE }

/** 所有模式 */
export function allPatterns() {
  return Array.isArray(raw.patterns) ? raw.patterns : []
}

/** 扁平化后的所有题目 */
export function allProblems() {
  const out = []
  for (const p of allPatterns()) {
    const list = Array.isArray(p.problems) ? p.problems : []
    for (const pb of list) out.push({ ...pb, patternName: p.name })
  }
  return out
}

export function findPattern(slug) {
  return allPatterns().find((p) => p.slug === slug) || null
}

export function findProblem(id) {
  if (!id) return null
  const problems = allProblems()
  return problems.find((p) => p.id === id) || null
}

/** 模式的阶段分布：{1: n, 2: n, 3: n, 4: n} */
export function stageDistribution(pattern) {
  const dist = { 1: 0, 2: 0, 3: 0, 4: 0 }
  const list = (pattern && pattern.problems) || []
  for (const pb of list) {
    const s = Number(pb.stage)
    if (dist[s] === undefined) dist[s] = 0
    dist[s] += 1
  }
  return dist
}

/** 按 stage 分组（1~4 固定顺序，忽略空组） */
export function groupByStage(problems = []) {
  const groups = []
  for (let s = 1; s <= 4; s++) {
    const items = problems
      .filter((p) => Number(p.stage) === s)
      .sort((a, b) => (a.leetcodeNo || 0) - (b.leetcodeNo || 0))
    if (items.length) groups.push({ stage: s, items })
  }
  return groups
}

/**
 * 搜索题目：题号 / 中文标题 / 关键词 / 模式名
 */
export function searchProblems(keyword) {
  const kw = String(keyword || '').trim().toLowerCase()
  if (!kw) return []
  const problems = allProblems()
  const patterns = allPatterns()
  const patternKeywords = new Map()
  for (const p of patterns) {
    patternKeywords.set(
      p.slug,
      [p.name, p.coreIdea, ...(p.keywords || [])].join(' ').toLowerCase(),
    )
  }

  return problems.filter((pb) => {
    const hay = [
      pb.title,
      String(pb.leetcodeNo || ''),
      pb.desc,
      (pb.keywords || []).join(' '),
      pb.patternName,
      patternKeywords.get(pb.pattern) || '',
    ]
      .join(' ')
      .toLowerCase()
    return hay.includes(kw)
  })
}

/** 难度对应的 css class */
export function difficultyClass(difficulty) {
  const d = String(difficulty || '').toLowerCase()
  if (d.includes('easy')) return 'badge-easy'
  if (d.includes('hard')) return 'badge-hard'
  if (d.includes('medium')) return 'badge-medium'
  return 'badge-muted'
}

export { templateCodeFor, canPractice } from './practice.js'

/** 题目详情页用的路由 */
export function problemPath(problem) {
  return `/problem/${problem.id}`
}
