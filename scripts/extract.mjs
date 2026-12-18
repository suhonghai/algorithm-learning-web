#!/usr/bin/env node
/**
 * 算法解答抽取器
 * ---------------------------------------------------------------
 * 读取仓库中的 73 个 JS 解答文件（noX_xxx/practice/stageN/LeetCode_N.js），
 * 结合根目录 README.md 的题目索引表，产出结构化 JSON：
 *
 *   web/src/data/questions.json     前端唯一数据来源
 *   web/scripts/extract-report.json 抽取质量报告
 *
 * 纯 Node ESM，零第三方依赖。幂等：除 generatedAt 外两次运行产物完全一致。
 *
 * 用法: node web/scripts/extract.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(HERE, '..');

/**
 * 题库来源仓库（algorithm-interview-patterns）的位置。
 * 本项目是独立的，不与题库仓库耦合，路径按以下优先级解析：
 *   1. 环境变量 ALGO_SRC_REPO
 *   2. 命令行参数 --src-repo <path>
 *   3. 默认：本项目同级目录下的 algorithm-interview-patterns
 */
function resolveSrcRepo() {
  const fromEnv = process.env.ALGO_SRC_REPO;
  if (fromEnv) return path.resolve(fromEnv);
  const i = process.argv.indexOf('--src-repo');
  if (i !== -1 && process.argv[i + 1]) return path.resolve(process.argv[i + 1]);
  return path.resolve(WEB_DIR, '..', 'algorithm-interview-patterns');
}

const REPO_ROOT = resolveSrcRepo();
const SRC_DIR = path.join(REPO_ROOT, 'algorithm-interview-patterns', 'src', 'main', 'java');
const README_FILE = path.join(REPO_ROOT, 'README.md');
const OUT_JSON = path.join(WEB_DIR, 'src', 'data', 'questions.json');
const OUT_REPORT = path.join(HERE, 'extract-report.json');
const OVERRIDES_FILE = path.join(HERE, 'manual-overrides.json');
/**
 * 本项目自带的 Java 解法兜底目录（目录结构与题库仓库一致）。
 * 题库仓库里有 3 道题（1004 / 209 / 239）的 Java 类是空的 —— 仓库作者没写 Java 版，
 * 这 3 份由本项目手写补齐，放在这里由抽取脚本在仓库版本为空时回退使用。
 */
const LOCAL_JAVA_DIR = path.join(WEB_DIR, 'java');

/* ------------------------------------------------------------------ *
 * 通用小工具
 * ------------------------------------------------------------------ */

function readText(file) {
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

/* ------------------------------------------------------------------ *
 * 1. 解析 README.md —— 模式元信息 + 题目索引表
 * ------------------------------------------------------------------ */

/**
 * README 结构:
 *   ### 模式 1: 滑动窗口 (`no1_slidingwindow`)
 *   > 核心思想: ...
 *   | 阶段 | 题号 | 题目 | 难度 |
 *   | Stage 1 | [643](https://leetcode.cn/problems/...) | 子数组最大平均数 I | Easy |
 */
function parseReadme(readme) {
  const patterns = [];
  const bySlug = new Map();

  const headRe = /^###\s*模式\s*(\d+)\s*[:：]\s*(.+?)\s*\(`([^`]+)`\)\s*$/gm;
  let m;
  while ((m = headRe.exec(readme)) !== null) {
    const p = {
      no: Number(m[1]),
      slug: m[3],
      name: m[2].trim(),
      coreIdea: '',
      keywords: [],
      complexity: '',
      problems: [],
    };
    patterns.push(p);
    bySlug.set(p.slug, p);
  }

  // 每个模式段落里的「核心思想」和题目索引表
  for (let i = 0; i < patterns.length; i++) {
    const start = readme.indexOf(`### 模式 ${patterns[i].no}:`);
    const end = i + 1 < patterns.length ? readme.indexOf(`### 模式 ${patterns[i + 1].no}:`) : readme.length;
    const section = readme.slice(start, end);

    const idea = />\s*核心思想\s*[:：]\s*(.+)/.exec(section);
    if (idea) patterns[i].coreIdea = idea[1].trim();

    const rowRe = /^\|\s*Stage\s*(\d+)\s*\|\s*\[(\d+)\]\(([^)]+)\)\s*\|\s*([^|]*?)\s*\|\s*([^|]*?)\s*\|/gm;
    let r;
    while ((r = rowRe.exec(section)) !== null) {
      patterns[i].problems.push({
        stage: Number(r[1]),
        leetcodeNo: Number(r[2]),
        url: r[3].trim(),
        title: r[4].trim(),
        difficulty: r[5].trim(),
      });
    }
  }

  // 「特征识别速查」表 -> 关键词 + 复杂度（与 11 个模式同序）
  const quickStart = readme.indexOf('## 特征识别速查');
  const quickEnd = readme.indexOf('## 题目索引');
  if (quickStart >= 0 && quickEnd > quickStart) {
    const quick = readme.slice(quickStart, quickEnd);
    const rows = [];
    const qRe = /^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|/gm;
    let q;
    while ((q = qRe.exec(quick)) !== null) {
      const cells = [q[1], q[2], q[3]].map((s) => s.trim());
      if (cells[0].startsWith(':---') || cells[0] === '看到这些关键词') continue;
      rows.push(cells);
    }
    rows.forEach((cells, idx) => {
      const p = patterns[idx];
      if (!p) return;
      p.keywords = cells[0].split(/[、,，]/).map((s) => s.trim()).filter(Boolean);
      p.complexity = cells[2];
    });
  }

  return { patterns, bySlug };
}

/* ------------------------------------------------------------------ *
 * 2. JS 字面量解析（用于把「输入：nums = [1,2,3]」转成真实 JS 值）
 * ------------------------------------------------------------------ */

function parseLiteral(src) {
  const s = String(src);
  let i = 0;
  const ok = (value) => ({ ok: true, value });
  const bad = { ok: false };

  function skipWs() {
    while (i < s.length && /\s/.test(s[i])) i++;
  }

  function readString() {
    const quote = s[i];
    i++;
    let out = '';
    while (i < s.length) {
      const ch = s[i];
      if (ch === '\\') {
        const n = s[i + 1];
        i += 2;
        if (n === 'n') out += '\n';
        else if (n === 't') out += '\t';
        else if (n === 'r') out += '\r';
        else if (n === 'b') out += '\b';
        else if (n === 'f') out += '\f';
        else if (n === '0') out += '\0';
        else if (n === 'u') {
          out += String.fromCharCode(parseInt(s.slice(i, i + 4), 16));
          i += 4;
        } else out += n;
        continue;
      }
      if (ch === quote) {
        i++;
        return ok(out);
      }
      out += ch;
      i++;
    }
    return bad;
  }

  function readValue() {
    skipWs();
    if (i >= s.length) return bad;
    const c = s[i];
    if (c === '[') {
      i++;
      const arr = [];
      skipWs();
      if (s[i] === ']') { i++; return ok(arr); }
      for (;;) {
        const v = readValue();
        if (!v.ok) return bad;
        arr.push(v.value);
        skipWs();
        if (s[i] === ',') { i++; continue; }
        if (s[i] === ']') { i++; return ok(arr); }
        return bad;
      }
    }
    if (c === '{') {
      i++;
      const obj = {};
      skipWs();
      if (s[i] === '}') { i++; return ok(obj); }
      for (;;) {
        skipWs();
        let key;
        if (s[i] === '"' || s[i] === "'") {
          const k = readString();
          if (!k.ok) return bad;
          key = k.value;
        } else {
          const km = /^[A-Za-z_$][\w$]*/.exec(s.slice(i));
          if (!km) return bad;
          key = km[0];
          i += km[0].length;
        }
        skipWs();
        if (s[i] !== ':') return bad;
        i++;
        const v = readValue();
        if (!v.ok) return bad;
        obj[key] = v.value;
        skipWs();
        if (s[i] === ',') { i++; continue; }
        if (s[i] === '}') { i++; return ok(obj); }
        return bad;
      }
    }
    if (c === '"' || c === "'") return readString();
    if (s.startsWith('true', i)) { i += 4; return ok(true); }
    if (s.startsWith('false', i)) { i += 5; return ok(false); }
    if (s.startsWith('null', i)) { i += 4; return ok(null); }
    const nm = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(s.slice(i));
    if (nm) {
      i += nm[0].length;
      return ok(Number(nm[0]));
    }
    return bad;
  }

  const v = readValue();
  if (!v.ok) return bad;
  skipWs();
  if (i !== s.length) return bad;
  return v;
}

/** 按顶层逗号切分（忽略括号/引号内部） */
function splitTopLevel(text) {
  const out = [];
  let depth = 0;
  let cur = '';
  let quote = null;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === '\\') { cur += text[i + 1] ?? ''; i++; continue; }
      if (ch === quote) quote = null;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; cur += ch; continue; }
    if (ch === '(' || ch === '[' || ch === '{') { depth++; cur += ch; continue; }
    if (ch === ')' || ch === ']' || ch === '}') { depth--; cur += ch; continue; }
    if (ch === ',' && depth === 0) { out.push(cur); cur = ''; continue; }
    cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter((s) => s.length > 0);
}

/* ------------------------------------------------------------------ *
 * 3. 解析 JS 文件头部的 JSDoc 题目描述块
 * ------------------------------------------------------------------ */

/**
 * JSDoc 结构（各文件写法不完全一致，需要容错）:
 *   @ClassName LeetCode_643
 *   @Description
 *   题面正文...
 *   示例 1：
 *   输入：nums = [1,12,-5,-6,50,3], k = 4
 *   输出：12.75
 *   解释：...
 *   提示：
 *   1 <= k <= n
 */
function splitHeaderAndSolution(source) {
  const start = source.indexOf('/**');
  if (start < 0) return { header: '', solution: source.trim() };
  const end = source.indexOf('*/', start);
  if (end < 0) return { header: '', solution: source.trim() };
  const header = source.slice(start, end + 2);
  const solution = source.slice(end + 2).trim();
  return { header, solution };
}

function cleanHeader(header) {
  return header
    .replace(/^\/\*\*+/, '')
    .replace(/\*+\/$/, '')
    .split('\n')
    .map((line) => line.replace(/^\s*\*+\s?/, '').replace(/<p>/g, '').trimEnd())
    .join('\n');
}

const MARKER_RE = /(示例|输入|输出|解释|提示|题目)\s*(\d*)\s*[:：]/g;

function parseHeader(headerRaw) {
  const body = cleanHeader(headerRaw)
    .replace(/@Description/g, '')
    .replace(/@ClassName\s+\S+/g, '')
    .replace(/@Author[^\n]*/g, '')
    .replace(/@Date[^\n]*/g, '');

  // 扫描标记，把正文切成「标记 + 间隙」序列
  const marks = [];
  MARKER_RE.lastIndex = 0;
  let m;
  while ((m = MARKER_RE.exec(body)) !== null) {
    marks.push({
      type: m[1],
      digits: m[2] || '',
      start: m.index,
      end: m.index + m[0].length,
    });
  }

  // gaps[i] = marks[i-1] 之后的正文；gaps[0] = 第一个标记之前的正文
  const gaps = [];
  let cursor = 0;
  for (const mark of marks) {
    gaps.push(body.slice(cursor, mark.start));
    cursor = mark.end;
  }
  gaps.push(body.slice(cursor));

  const descParts = [];
  const examples = [];
  const constraints = [];
  let current = null;
  let seq = 0;

  const startExample = (label) => {
    current = { label, input: '', output: '' };
    examples.push(current);
    seq += 1;
  };

  for (let idx = 0; idx < marks.length; idx++) {
    const mark = marks[idx];
    const gap = (gaps[idx + 1] || '').trim();
    switch (mark.type) {
      case '题目':
        descParts.push(gap);
        break;
      case '示例': {
        seq += 1;
        const label = mark.digits ? `示例${mark.digits}` : `示例${seq}`;
        current = { label, input: '', output: '' };
        examples.push(current);
        break;
      }
      case '输入':
        if (!current) startExample(`示例${seq + 1}`);
        current.input += (current.input ? '\n' : '') + gap;
        break;
      case '输出':
        if (!current) startExample(`示例${seq + 1}`);
        current.output += (current.output ? '\n' : '') + gap;
        break;
      case '解释':
        break; // 解释不进入契约字段
      case '提示': {
        current = null;
        // 「提示」之后到下一个「示例」标记之前的正文都是约束
        for (let k = idx + 1; k < gaps.length; k++) {
          if (k > idx + 1 && marks[k] && marks[k].type === '示例') break;
          const t = (gaps[k] || '').trim();
          if (t) constraints.push(t);
        }
        break;
      }
      default:
        break;
    }
  }

  // desc：首个标记之前的正文 + 「题目」段
  const preText = (gaps[0] || '').trim();
  const desc = [preText, ...descParts].filter(Boolean).join('\n').trim();

  const cleanExamples = examples
    .map((ex) => ({ label: ex.label, input: ex.input.trim(), output: ex.output.trim() }))
    .filter((ex) => ex.input || ex.output);

  const cleanConstraints = constraints
    .flatMap((c) => c.split('\n'))
    .map((c) => c.trim())
    .filter(Boolean);

  return { desc, examples: cleanExamples, constraints: cleanConstraints };
}

/* ------------------------------------------------------------------ *
 * 4. 顶层函数候选 & entryFn 判定
 * ------------------------------------------------------------------ */

const HELPER_NAME_RE = /^(dfs|helper)/i;
const HELPER_EXACT_RE = /^(traverse|solve)$/i;
const HELPER_SUFFIX_RE = /helper$/i;

function findCandidates(solution) {
  const candidates = [];
  const seen = new Set();
  const lines = solution.split('\n');

  const push = (name, params, kind) => {
    if (!name || seen.has(name)) return;
    seen.add(name);
    candidates.push({ name, params, kind });
  };

  for (const line of lines) {
    // function foo(a, b) {
    let m = /^function\s+([A-Za-z_$][\w$]*)\s*\(([^)]*)\)/.exec(line);
    if (m) {
      push(m[1], splitParams(m[2]), 'function');
      continue;
    }
    // var foo = function (a, b) {
    m = /^(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*function\s*\(([^)]*)\)/.exec(line);
    if (m) {
      push(m[1], splitParams(m[2]), 'function');
      continue;
    }
    // const foo = (a, b) => {
    m = /^(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*\(([^)]*)\)\s*=>/.exec(line);
    if (m) {
      push(m[1], splitParams(m[2]), 'function');
      continue;
    }
    // const foo = a => {
    m = /^(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*=>/.exec(line);
    if (m) {
      push(m[1], [m[2]], 'function');
      continue;
    }
    // class Foo {
    m = /^class\s+([A-Za-z_$][\w$]*)/.exec(line);
    if (m) {
      push(m[1], [], 'class');
      continue;
    }
    // var alias = otherName;   —— 别名，不是独立实现
    m = /^(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*;\s*$/.exec(line);
    if (m) {
      push(m[1], null, 'alias');
    }
  }

  return candidates;
}

function splitParams(raw) {
  if (!raw || !raw.trim()) return [];
  return raw.split(',').map((p) => p.trim()).filter(Boolean);
}

function isHelperName(name) {
  return HELPER_NAME_RE.test(name) || HELPER_EXACT_RE.test(name) || HELPER_SUFFIX_RE.test(name);
}

/**
 * entryFn 判定（契约 §entryFn）：
 *   1. 顶层候选恰好 1 个 -> 直接用
 *   2. 多个 -> 排除 dfs / helper / traverse / xxxHelper / solve 等辅助语义
 *   3. 仍不唯一 -> null，交给 manual-overrides.json
 */
function detectEntryFn(candidates) {
  const real = candidates.filter((c) => c.kind !== 'alias');
  if (real.length === 0) return null;
  if (real.length === 1) return real[0];
  const primary = real.filter((c) => !isHelperName(c.name));
  if (primary.length === 1) return primary[0];
  return null;
}

function formatSignature(name, params) {
  return `${name}(${(params || []).join(', ')})`;
}

/* ------------------------------------------------------------------ *
 * 5. helpers 判定
 * ------------------------------------------------------------------ */

function detectHelpers(solution, params, signature) {
  const helpers = [];
  const text = `${solution}\n${signature || ''}`;
  if (/\bTreeNode\b/.test(text)) helpers.push('TreeNode');
  if (/\bListNode\b/.test(text)) helpers.push('ListNode');
  // 隐式二叉树/链表：形参是 root/head 之类，且代码里访问 .left/.right/.next
  const treeish = params.some((p) => /^(root|tree|node)/i.test(p)) && /\.(left|right)\b/.test(solution);
  if (treeish && !helpers.includes('TreeNode')) helpers.push('TreeNode');
  const listish = params.some((p) => /^(head|list)/i.test(p)) && /\.next\b/.test(solution);
  if (listish && !helpers.includes('ListNode')) helpers.push('ListNode');
  return helpers;
}

/* ------------------------------------------------------------------ *
 * 6. 由示例自动生成测试用例
 * ------------------------------------------------------------------ */

function buildArgs(inputText, params) {
  const parts = splitTopLevel(inputText);
  if (parts.length === 0) return null;
  if (parts.length !== params.length) return null;

  const pairs = parts.map((p) => {
    const m = /^([A-Za-z_$][\w$]*)\s*=\s*([\s\S]+)$/.exec(p);
    return m ? { key: m[1], raw: m[2].trim() } : { key: null, raw: p };
  });

  const args = new Array(params.length).fill(undefined);
  const used = new Array(pairs.length).fill(false);

  // 先按参数名匹配
  params.forEach((pn, pi) => {
    const idx = pairs.findIndex((pr, j) => !used[j] && pr.key && pr.key.toLowerCase() === pn.toLowerCase());
    if (idx >= 0) {
      used[idx] = true;
      args[pi] = pairs[idx].raw;
    }
  });
  // 剩余按出现顺序补位
  let pi = 0;
  pairs.forEach((pr, j) => {
    if (used[j]) return;
    while (pi < params.length && args[pi] !== undefined) pi++;
    if (pi < params.length) {
      args[pi] = pr.raw;
      pi++;
    }
  });
  if (args.some((a) => a === undefined)) return null;

  const values = args.map((raw) => parseLiteral(raw));
  if (values.some((v) => !v.ok)) return null;
  return values.map((v) => v.value);
}

function buildTests(examples, entry, params, helpers) {
  if (!entry || entry.kind === 'class') return [];
  // 树/链表结构的参数无法用 JSON 字面量表达，交人工
  const hasTreeArg = helpers.includes('TreeNode')
    && params.some((p) => /root|tree|node/i.test(p));
  if (hasTreeArg) return [];

  const tests = [];
  for (const ex of examples) {
    if (!ex.input || !ex.output) continue;
    const args = buildArgs(ex.input, params);
    if (!args) continue;
    const expected = parseLiteral(ex.output);
    if (!expected.ok) continue;
    tests.push({ label: ex.label, args, expected: expected.value });
  }
  return tests;
}

/* ------------------------------------------------------------------ *
 * 7. practice 分支的 TODO 骨架
 * ------------------------------------------------------------------ */

function readPracticeSkeleton(relPathNoExt, entry, params) {
  const rel = `${relPathNoExt}.java`;
  let text;
  try {
    text = execFileSync('git', ['show', `practice:${rel}`], {
      cwd: REPO_ROOT,
      encoding: 'utf8',
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return { skeleton: '', source: 'missing' };
  }
  const js = javaSkeletonToJs(text, rel, entry);
  if (js) return { skeleton: js, source: 'practice' };
  // practice 分支里没有方法框架（只有题目描述），退回按 JS 解法签名生成空壳
  if (entry && entry.kind !== 'class') {
    const p = (params || []).join(', ');
    return {
      skeleton: `function ${entry.name}(${p}) {\n  // TODO: 在这里实现你的解法\n}`,
      source: 'stub',
    };
  }
  return { skeleton: '', source: 'missing' };
}

/* --- Java TODO 骨架 -> JS 练习骨架 --------------------------------- */

/** 抽取类名与所有方法（排除 main） */
function extractJavaMethods(src) {
  const classMatch = /public\s+class\s+(\w+)/.exec(src);
  const fileClassName = classMatch ? classMatch[1] : null;

  const methods = [];
  const lines = src.split('\n');
  for (let li = 0; li < lines.length; li++) {
    const line = lines[li];
    const head = /^[ \t]*(?:public|private|protected)[ \t]+(.*)$/.exec(line);
    if (!head) continue;
    const open = line.indexOf('(');
    const close = line.indexOf(')');
    if (open < 0 || close < open || !line.slice(close + 1).trimStart().startsWith('{')) continue;

    const prefix = line.slice(head[0].length - head[1].length, open).trim(); // 如 "static List<List<Integer>> bfs"
    const tokens = prefix.split(/[ \t]+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const name = tokens[tokens.length - 1];
    const typePart = tokens.slice(0, -1).join(' ');
    if (name === 'main') continue;

    const params = line.slice(open + 1, close);

    // 方法体：从 '{' 开始做花括号配平
    let offset = 0;
    for (let k = 0; k < li; k++) offset += lines[k].length + 1;
    const openBrace = offset + line.indexOf('{', close);
    let depth = 0;
    let end = -1;
    for (let i = openBrace; i < src.length; i++) {
      if (src[i] === '{') depth++;
      else if (src[i] === '}') {
        depth--;
        if (depth === 0) { end = i; break; }
      }
    }
    if (end < 0 || end <= openBrace) continue;

    const bodyStart = openBrace + 1;
    methods.push({
      name,
      isConstructor: tokens.length === 1,
      params,
      body: src.slice(bodyStart, end),
    });
    // 跳过方法体，继续扫描
    const consumed = src.slice(0, end).split('\n').length;
    li = consumed - 1;
  }

  const ctor = methods.find((m) => m.isConstructor);
  const className = ctor ? ctor.name : fileClassName;
  return { className, methods };
}

/** Java 右值 -> JS 右值 */
function convertRhs(expr) {
  let e = expr.trim();
  e = e.replace(/\.length\(\)/g, '.length');
  e = e.replace(/new\s+ArrayList<>\(\)/g, '[]');
  e = e.replace(/List\.of\(\)/g, '[]');
  e = e.replace(/new\s+[\w$.]+[<>\[\]]*\s*\{([^{}]*)\}/g, (m, items) => `[${items}]`);
  // 二维数组要放在一维之前处理，否则会截断成 "new Array(m).fill(false)[n]"
  e = e.replace(/new\s+[\w$.]+\[[^\]]+\]\[[^\]]+\]/g, '[]');
  e = e.replace(/new\s+boolean\[([^\]]+)\]/g, 'new Array($1).fill(false)');
  e = e.replace(/new\s+(?:int|double|long)\[([^\]]+)\]/g, (m, size) => (size.trim() === '0' ? '[]' : `new Array(${size}).fill(0)`));
  // Java 的二维数组字面量 {{1,2},{3,4}} -> JS 的 [[1,2],[3,4]]
  if (/^\{.*\}$/.test(e) && e.includes('{')) {
    e = `[${e.slice(1, -1).replace(/\{([^{}]*)\}/g, '[$1]')}]`;
  }
  return e;
}

const JAVA_TYPE_RE = /^(?:final\s+)?((?:List<.*>)|(?:[\w$.]+(?:\s*<[^;=]*>)?(?:\s*\[\])*))\s+([\w$]+)$/;

/** Java 方法体 -> JS 方法体 */
function convertBody(body) {
  return body
    .split('\n')
    .map((line) => {
      let l = line.replace(/\.length\(\)/g, '.length');
      // 变量声明：类型 + 变量名 = 右值
      const decl = /^([ \t]*)([^=;]+?)[ \t]*=[ \t]*(.*?);([ \t]*)$/.exec(l);
      if (decl) {
        const typeMatch = JAVA_TYPE_RE.exec(decl[2].trim());
        if (typeMatch) {
          const type = typeMatch[1];
          const name = typeMatch[2];
          const isRef = /^List</.test(type) || /\[\]$/.test(type.replace(/\s+/g, ''));
          return `${decl[1]}${isRef ? 'const' : 'let'} ${name} = ${convertRhs(decl[3])};`;
        }
      }
      // return
      l = l.replace(/^([ \t]*)return[ \t]+(.*?);([ \t]*)$/, (m2, indent, expr) => `${indent}return ${convertRhs(expr)};`);
      // for 循环里的类型声明
      l = l.replace(/for[ \t]*\([ \t]*(?:final[ \t]+)?(?:int|long|double)[ \t]+/g, 'for (let ');
      return l;
    })
    .join('\n');
}

/** 去掉 `static class X { ... }` 内部类（按花括号配平） */
function removeInnerClass(src, name) {
  const re = new RegExp(`^[ \\t]*(?:static[ \\t]+)?class[ \\t]+${name}[ \\t]*\\{`, 'm');
  const m = re.exec(src);
  if (!m) return src;
  let depth = 0;
  let end = -1;
  for (let i = m.index + m[0].length - 1; i < src.length; i++) {
    if (src[i] === '{') depth++;
    else if (src[i] === '}') {
      depth--;
      if (depth === 0) { end = i; break; }
    }
  }
  if (end < 0) return src;
  return src.slice(0, m.index) + src.slice(end + 1);
}

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Java TODO 骨架 -> JS 练习骨架
 *
 * @param {string} text     practice 分支里的 Java 源码
 * @param {string} tag      调试用标识（文件路径）
 * @param {object} [entry]  JS 解法的入口信息 { name, kind, params }。
 *        practice 分支的 Java 用的是通用模板名（slidingWindow / twoPointer / bfs …），
 *        跟 JS 解法的 LeetCode 官方名（findAnagrams / lengthOfLongestSubstring / levelOrder …）
 *        对不上。练习模式下用户要自己实现的就是入口函数，所以必须改名对齐，
 *        否则在练习模式点「运行」会报「代码中没有找到入口函数 xxx」。
 *        entry.kind === 'class' 表示入口是类本身（MinStack / NumArray），不能改名成方法名。
 */
function javaSkeletonToJs(text, tag, entry) {
  let src = text
    .replace(/^\s*package\s+[\w.]+\s*;?\s*$/m, '')
    .replace(/^\s*import\s+.*$/gm, '');
  src = stripJavaDocHeader(src);
  // 内部类 TreeNode 由前端注入，骨架里不重复
  src = removeInnerClass(src, 'TreeNode');

  const { className, methods } = extractJavaMethods(src);
  if (!methods.length) {
    if (process.env.EXTRACT_DEBUG) console.error('[debug] 未找到方法:', tag);
    return '';
  }

  const entryName = entry && entry.name;
  // 入口是不是「类」：entry.kind 之外还要看命名约定 —— LeetCode 的 class 型题目
  // 入口名一定是 PascalCase（MinStack / NumArray），函数型一定是 camelCase。
  // manual-overrides 里 kind 兜底成 'function' 时只能靠这个约定区分。
  const entryIsClass = !!(entry && entry.kind === 'class')
    || !!(entryName && /^[A-Z]/.test(entryName));

  const toParams = (raw) => raw
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => {
      const m = /([\w$]+)$/.exec(p);
      return m ? m[1] : p;
    });

  let js;
  // 骨架里「要被用户实现的那个」的名字，改名时要用的源标识符
  let renameFrom = null;
  if (methods.length === 1 && !methods[0].isConstructor && !entryIsClass) {
    const m = methods[0];
    renameFrom = m.name;
    js = `function ${m.name}(${toParams(m.params).join(', ')}) {\n${convertBody(m.body)}\n}`;
  } else {
    const lines = methods.map((m) => {
      const params = toParams(m.params);
      const head = m.isConstructor ? `constructor(${params.join(', ')})` : `${m.name}(${params.join(', ')})`;
      return `  ${head} {\n${convertBody(m.body)}\n  }`;
    });
    js = `class ${className || 'Solution'} {\n${lines.join('\n\n')}\n}`;
    const named = methods.filter((m) => !m.isConstructor).map((m) => m.name);
    if (entryIsClass) {
      // 入口是类本身（MinStack / NumArray）：只有类名对不上时才改类名，
      // 绝不能去改方法名（那会把 push 改成 MinStack，把方法弄没了）
      renameFrom = className && className !== entryName ? className : null;
    } else if (named.includes(entryName)) {
      renameFrom = null; // 方法名已经就是入口，对上了
    } else if (named.length) {
      renameFrom = named[0];
    } else {
      renameFrom = className || null;
    }
  }

  // 入口函数改名，跟 JS 解法对齐（含 helper 里对该函数的调用处）
  if (entryName && renameFrom && renameFrom !== entryName) {
    const re = new RegExp(`\\b${escapeRegExp(renameFrom)}\\b`, 'g');
    js = js.replace(re, entryName);
    if (process.env.EXTRACT_DEBUG) {
      console.error(`[debug] 骨架入口改名: ${renameFrom} -> ${entryName} (${tag})`);
    }
  }

  // 语法自检：转不过去就退回原始 Java
  try {
    // eslint-disable-next-line no-new-func
    new Function(js);
    return js.replace(/\n{3,}/g, '\n\n').trim();
  } catch (err) {
    if (process.env.EXTRACT_DEBUG) console.error('[debug] 骨架语法自检失败:', err.message, '\n', js);
    return '';
  }
}

/* ------------------------------------------------------------------ *
 * 8. Java 解法抽取
 * ------------------------------------------------------------------ */

/**
 * 剥掉 Java 文件头的 JavaDoc 题目描述块（`/** ... *\/`）。
 *
 * 抽出的是**解法部分**：JavaDoc 头里装的是 @ClassName / @Description / 示例 / 提示，
 * 属于题面，不该混进解法展示。javaSkeletonToJs() 与 extractJavaSolution() 共用这一套逻辑。
 */
function stripJavaDocHeader(src) {
  const jsdocStart = src.indexOf('/**');
  const jsdocEnd = src.indexOf('*/');
  if (jsdocStart >= 0 && jsdocEnd > jsdocStart) return src.slice(jsdocEnd + 2);
  return src;
}

/** 去掉注释与字符串字面量，只留结构，用于「找方法 / 找调用」这类结构分析 */
function stripCommentsAndStrings(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
}

/** 每个字符「之前」的括号嵌套深度 */
function buildDepthMap(s) {
  const depth = new Int32Array(s.length);
  let d = 0;
  for (let i = 0; i < s.length; i++) {
    depth[i] = d;
    if (s[i] === '{') d++;
    else if (s[i] === '}') d--;
  }
  return depth;
}

/** 花括号配平：从 openIdx（'{'）开始找到匹配的 '}' */
function matchBrace(s, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < s.length; i++) {
    if (s[i] === '{') depth++;
    else if (s[i] === '}') {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

const JAVA_CONTROL_KEYWORDS = new Set([
  'if', 'for', 'while', 'switch', 'catch', 'return', 'new', 'synchronized',
  'assert', 'do', 'else', 'try', 'case', 'throw', 'super', 'this',
]);

/**
 * 题库仓库的 Java 解法里常常同时保留「原始思路 / 错解」和「标准解」，
 * main 里也会把两个都跑一遍。改入口名时要认准标准解，别把错解叫成入口。
 */
const JAVA_NON_ENTRY_HINT_RE = /wrong|mythought|myThought|original|legacy|another|notDp|template|standard|print/i;

/**
 * 分析一个 Java 源文件，找出：
 *   - outerClass：顶层 public class 的名字
 *   - classMethods：**直接**定义在外层类里的方法名（内部类里的方法不算）
 *   - mainCalls：main 方法体里调用到的、本类方法的名字（按出现顺序）
 */
function analyzeJavaClass(src) {
  const s = stripCommentsAndStrings(src);
  const depth = buildDepthMap(s);

  const classRe = /\bclass\s+([A-Za-z_$][\w$]*)/g;
  let cm = classRe.exec(s);
  const outerClass = cm ? cm[1] : null;

  // 外层类体的范围：第一个 "class X" 之后的第一个 '{'
  let outerBody = null;
  let outerDepth = null;
  if (cm) {
    const open = s.indexOf('{', classRe.lastIndex);
    if (open >= 0) {
      const close = matchBrace(s, open);
      outerBody = { start: open + 1, end: close >= 0 ? close : s.length };
      outerDepth = depth[open];
    }
  }
  if (!outerBody) return { outerClass, classMethods: [], mainCalls: [] };

  // 直接定义在外层类里的方法：外层类体内、深度 == outerDepth+1 的 `name(`
  const classMethods = [];
  const seen = new Set();
  const callRe = /([A-Za-z_$][\w$]*)\s*\(/g;
  let m;
  while ((m = callRe.exec(s)) !== null) {
    const name = m[1];
    if (JAVA_CONTROL_KEYWORDS.has(name) || seen.has(name)) continue;
    const at = m.index;
    if (at < outerBody.start || at > outerBody.end) continue;
    if (depth[at] !== outerDepth + 1) continue;
    seen.add(name);
    classMethods.push(name);
  }

  // main 方法体里调用到的本类方法
  const mainCalls = [];
  const mainIdx = classMethods.indexOf('main');
  if (mainIdx >= 0) {
    // 定位 main 的 '{'
    const mainRe = /\bmain\s*\([^)]*\)\s*(?:throws\s+[\w.,\s]+)?\{/g;
    let mm;
    while ((mm = mainRe.exec(s)) !== null) {
      const open = mm.index + mm[0].length - 1;
      if (depth[open] !== outerDepth + 1) continue;
      const close = matchBrace(s, open);
      const innerDepth = depth[open] + 1;
      const callRe2 = /([A-Za-z_$][\w$]*)\s*\(/g;
      let m2;
      while ((m2 = callRe2.exec(s)) !== null) {
        const at = m2.index;
        if (at <= open || at >= close) continue;
        if (depth[at] !== innerDepth) continue;
        const nm = m2[1];
        if (JAVA_CONTROL_KEYWORDS.has(nm)) continue;
        if (!seen.has(nm)) continue;
        if (!mainCalls.includes(nm)) mainCalls.push(nm);
      }
      break;
    }
  }

  return { outerClass, classMethods, mainCalls };
}

/**
 * 把 Java 源码整理成「可展示 + 可编译」的解法文本：
 *   - 去掉 package 声明（包名带仓库目录结构，展示时是噪音）
 *   - 保留 import（编译必需）
 *   - 剥掉文件头的 JavaDoc 题目描述块
 *   - 把入口方法改名成 entryFn（跟 JS 版对齐，读者切换语言时能对上）
 */
function formatJavaSolution(src, entryFn) {
  const imports = src.match(/^import\s+[^;]+;/gm) || [];
  let body = stripJavaDocHeader(src);
  body = body.replace(/^\s*package\s+[\w.]+\s*;?\s*$/m, '');
  body = body.replace(/^\s*import\s+[^;]+;\s*$/gm, '');
  body = body.trim();

  // 空的类体 => 仓库里没写 Java 解法
  const emptyClass = /public\s+class\s+[A-Za-z_$][\w$]*\s*\{\s*\}/.test(body);
  if (emptyClass) return { text: '', renamed: null, empty: true };

  const info = analyzeJavaClass(src);
  let renamed = null;
  if (entryFn && info.outerClass && entryFn !== info.outerClass) {
    // 入口名已经是本类的方法名 -> 不用改
    const already = info.classMethods.includes(entryFn);
    // 入口名跟内部类同名（class 型题目，如 MinStack / NumArray）-> 不用改
    const isInnerClass = new RegExp(`\\bclass\\s+${escapeRegExp(entryFn)}\\b`).test(src);
    if (!already && !isInnerClass) {
      // 优先用 main 里调用到的那个方法作为入口；跳过「原始思路 / 错解」那批
      const calls = info.mainCalls.filter((n) => n !== 'main');
      const preferred = calls.filter((n) => !JAVA_NON_ENTRY_HINT_RE.test(n));
      const candidate = (preferred.length ? preferred : calls)[0];
      if (candidate) {
        const re = new RegExp(`\\b${escapeRegExp(candidate)}\\b`, 'g');
        body = body.replace(re, entryFn);
        renamed = { from: candidate, to: entryFn };
      }
    }
  }

  const parts = [];
  if (imports.length) parts.push(imports.join('\n'));
  parts.push(body);
  return { text: parts.join('\n\n').replace(/\n{3,}/g, '\n\n').trim(), renamed, empty: false };
}

/**
 * 抽一道题的 Java 解法。
 * 优先用题库仓库里的 .java；仓库里那一版是空类时，回退到本项目 java/ 目录下的手写版本。
 */
function extractJavaSolution(file, entryFn) {
  const repoJava = path.join(file.absPath.replace(/\.js$/, '.java'));
  const localJava = path.join(LOCAL_JAVA_DIR, file.patternSlug, file.stageDir, file.file.replace(/\.js$/, '.java'));

  let source = readText(repoJava);
  let origin = 'repo';
  if (!source) {
    source = readText(localJava);
    origin = 'local';
  }
  if (!source) return { text: '', renamed: null, origin: 'missing', empty: true };

  const result = formatJavaSolution(source, entryFn);
  if (result.empty && origin === 'repo') {
    // 仓库里是空类 -> 试试本项目手写的兜底版本
    const local = readText(localJava);
    if (local) {
      const alt = formatJavaSolution(local, entryFn);
      if (!alt.empty) return { ...alt, origin: 'local' };
    }
  }
  return { ...result, origin };
}

/* ------------------------------------------------------------------ *
 * 9. 主流程
 * ------------------------------------------------------------------ */

function loadOverrides() {
  if (!fs.existsSync(OVERRIDES_FILE)) {
    ensureDir(path.dirname(OVERRIDES_FILE));
    fs.writeFileSync(OVERRIDES_FILE, '{}\n', 'utf8');
    return {};
  }
  try {
    const raw = fs.readFileSync(OVERRIDES_FILE, 'utf8').trim();
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (err) {
    console.error(`[extract] manual-overrides.json 解析失败，已忽略: ${err.message}`);
    return {};
  }
}

function listProblemFiles() {
  const files = [];
  if (!fs.existsSync(SRC_DIR)) return files;
  for (const patternDir of fs.readdirSync(SRC_DIR).sort()) {
    if (!/^no\d+_/.test(patternDir)) continue;
    const patternPath = path.join(SRC_DIR, patternDir);
    const practicePath = path.join(patternPath, 'practice');
    if (!fs.existsSync(practicePath)) continue;
    for (const stageDir of fs.readdirSync(practicePath).sort()) {
      const m = /^stage(\d+)$/.exec(stageDir);
      if (!m) continue;
      const stagePath = path.join(practicePath, stageDir);
      for (const file of fs.readdirSync(stagePath).sort()) {
        const fm = /^LeetCode_(\d+)\.js$/.exec(file);
        if (!fm) continue;
        files.push({
          patternSlug: patternDir,
          stageDir,
          stage: Number(m[1]),
          file,
          leetcodeNo: Number(fm[1]),
          absPath: path.join(stagePath, file),
          relNoExt: path.join('algorithm-interview-patterns', 'src', 'main', 'java', patternDir, 'practice', stageDir, file.replace(/\.js$/, '')),
        });
      }
    }
  }
  return files;
}

function stageFallbackDifficulty(stage) {
  if (stage <= 1) return 'Easy';
  if (stage === 2) return 'Medium';
  return 'Hard';
}

function main() {
  const readme = readText(README_FILE);
  if (!readme) {
    console.error(`[extract] 找不到 README.md: ${README_FILE}`);
    process.exit(1);
  }
  const { patterns } = parseReadme(readme);
  const patternMeta = new Map(patterns.map((p) => [p.slug, p]));

  const overrides = loadOverrides();
  const files = listProblemFiles();

  const report = {
    generatedAt: new Date().toISOString(),
    repoRoot: REPO_ROOT,
    sourceDir: path.relative(REPO_ROOT, SRC_DIR),
    totalProblems: 0,
    totalPatterns: 0,
    patterns: [],
    missingTitle: [],
    missingEntryFn: [],
    noTests: [],
    noDescription: [],
    missingUrl: [],
    missingDifficulty: [],
    skeletonFound: [],
    skeletonMissing: [],
    skeletonStub: [],
    overridesApplied: [],
    javaMissing: [],
    javaFromLocal: [],
    javaRenamed: [],
    notes: [],
  };

  const byPattern = new Map();

  for (const file of files) {
    const source = fs.readFileSync(file.absPath, 'utf8');
    const { header, solution } = splitHeaderAndSolution(source);
    const parsed = parseHeader(header);

    const meta = patternMeta.get(file.patternSlug);
    const indexRow = meta
      ? meta.problems.find((p) => p.leetcodeNo === file.leetcodeNo && p.stage === file.stage)
      : null;

    const id = `${file.patternSlug}/${file.stageDir}/${file.file.replace(/\.js$/, '')}`;
    const candidates = findCandidates(solution);
    const autoEntry = detectEntryFn(candidates);
    const override = overrides[id] || {};

    // --- entryFn / signature ---
    let entry = autoEntry;
    if (override.entryFn) {
      const found = candidates.find((c) => c.name === override.entryFn && c.kind !== 'alias');
      entry = found || { name: override.entryFn, params: override.signature ? [] : [], kind: 'function' };
      report.overridesApplied.push(id);
    }

    const params = entry && entry.params ? entry.params : [];
    const signature = override.signature
      || (entry ? formatSignature(entry.name, params) : null);

    // --- helpers ---
    const helpers = override.helpers || detectHelpers(solution, params, signature);

    // --- title / url / difficulty ---
    const title = override.title || (indexRow && indexRow.title) || `LeetCode ${file.leetcodeNo}`;
    const leetcodeUrl = override.leetcodeUrl !== undefined
      ? override.leetcodeUrl
      : (indexRow ? indexRow.url : null);
    const difficulty = override.difficulty
      || (indexRow && indexRow.difficulty)
      || stageFallbackDifficulty(file.stage);

    // --- tests ---
    let tests = override.tests || buildTests(parsed.examples, entry, params, helpers);
    const needsManualTests = !tests || tests.length === 0;

    // --- skeleton ---
    const skel = override.skeleton !== undefined
      ? { skeleton: override.skeleton, source: 'override' }
      : readPracticeSkeleton(file.relNoExt, entry, params);
    const skeleton = skel.skeleton;

    // --- 多语言解法 ---
    const entryFn = entry ? entry.name : null;
    const java = override.java !== undefined
      ? { text: override.java, renamed: null, origin: 'override', empty: !override.java }
      : extractJavaSolution(file, entryFn);
    const solutions = {
      js: override.solution !== undefined ? override.solution : solution,
      java: java.text || '',
    };

    const problem = {
      id,
      pattern: file.patternSlug,
      patternNo: meta ? meta.no : Number((/^no(\d+)_/.exec(file.patternSlug) || [0, 0])[1]),
      stage: file.stage,
      difficulty,
      leetcodeNo: file.leetcodeNo,
      title,
      leetcodeUrl: leetcodeUrl || null,
      desc: override.desc !== undefined ? override.desc : parsed.desc,
      examples: parsed.examples,
      constraints: parsed.constraints,
      solution: override.solution !== undefined ? override.solution : solution,
      solutions,
      entryFn: entry ? entry.name : null,
      signature,
      helpers,
      tests,
      needsManualTests,
      skeleton,
    };

    if (!indexRow) report.missingTitle.push({ id, leetcodeNo: file.leetcodeNo });
    if (!problem.entryFn) report.missingEntryFn.push({ id, leetcodeNo: file.leetcodeNo, candidates: candidates.map((c) => c.name) });
    if (needsManualTests) report.noTests.push({ id, leetcodeNo: file.leetcodeNo });
    if (!problem.desc) report.noDescription.push({ id, leetcodeNo: file.leetcodeNo });
    if (!problem.leetcodeUrl) report.missingUrl.push({ id, leetcodeNo: file.leetcodeNo });
    if (skeleton) report.skeletonFound.push(id);
    else report.skeletonMissing.push(id);
    if (skel.source === 'stub') report.skeletonStub.push(id);
    if (!solutions.java) report.javaMissing.push({ id, leetcodeNo: file.leetcodeNo, origin: java.origin });
    else {
      if (java.origin === 'local') report.javaFromLocal.push(id);
      if (java.renamed) report.javaRenamed.push({ id, ...java.renamed });
    }

    if (!byPattern.has(file.patternSlug)) byPattern.set(file.patternSlug, []);
    byPattern.get(file.patternSlug).push(problem);
  }

  // --- 组装 patterns ---
  const outPatterns = patterns.map((meta) => {
    const problems = (byPattern.get(meta.slug) || []).sort((a, b) => a.stage - b.stage || a.leetcodeNo - b.leetcodeNo);
    report.patterns.push({ pattern: meta.slug, no: meta.no, count: problems.length });
    return {
      no: meta.no,
      slug: meta.slug,
      name: meta.name,
      coreIdea: meta.coreIdea,
      keywords: meta.keywords,
      complexity: meta.complexity,
      problems,
    };
  });

  report.totalProblems = outPatterns.reduce((sum, p) => sum + p.problems.length, 0);
  report.totalPatterns = outPatterns.filter((p) => p.problems.length > 0).length;
  report.patterns.sort((a, b) => a.no - b.no);

  const payload = {
    generatedAt: report.generatedAt,
    patterns: outPatterns,
  };

  ensureDir(path.dirname(OUT_JSON));
  fs.writeFileSync(OUT_JSON, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.writeFileSync(OUT_REPORT, `${JSON.stringify(report, null, 2)}\n`, 'utf8');

  console.log(`[extract] 题目 ${report.totalProblems} 道 / ${report.totalPatterns} 个模式 -> ${path.relative(REPO_ROOT, OUT_JSON)}`);
  console.log(`[extract] 报告 -> ${path.relative(REPO_ROOT, OUT_REPORT)}`);
  console.log(`[extract] missingEntryFn=${report.missingEntryFn.length} noTests=${report.noTests.length} missingTitle=${report.missingTitle.length} noDescription=${report.noDescription.length}`);
  console.log(`[extract] java: 有解 ${report.totalProblems - report.javaMissing.length}/${report.totalProblems}，缺失 ${report.javaMissing.length}，手写兜底 ${report.javaFromLocal.length}，入口改名 ${report.javaRenamed.length}`);
}

main();
