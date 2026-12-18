#!/usr/bin/env node
/**
 * Java 解法校验器
 * ---------------------------------------------------------------
 * 校验 questions.json 里每道题的 solutions.java：
 *
 *   1. 非空：73 题都必须有 Java 解法
 *   2. 干净：不含文件头题目描述的残留（@Description / @ClassName / 示例 / 输入 / 输出 / 提示）
 *   3. 结构完整：大括号配平、public class 存在、类名与文件名一致
 *   4. 入口对齐：Java 侧的入口方法名与 entryFn 一致（class 型题目看内部类名）
 *   5. 能编译：javac 可用时逐个编译；不可用时跳过第 5 项并说明
 *
 * 用法: node web/test/verify-java.mjs
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.resolve(HERE, '..');
const QUESTIONS = path.join(WEB_DIR, 'src', 'data', 'questions.json');

/** 文件头题目描述块的残留特征 */
const DESC_MARKERS = [
  '@Description',
  '@ClassName',
  '@Author',
  '@Date',
  '示例 1',
  '示例1',
  '输入：',
  '输出：',
  '提示：',
  '题目：',
];

/** 合法的方法名（用于入口名对齐检查） */
const IDENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

function hasJavac() {
  const r = spawnSync('javac', ['-version'], { encoding: 'utf8' });
  return r.status === 0;
}

function braceBalance(text) {
  // 先去掉注释与字符串字面量 —— 否则 "()[]{}" 这类字面量里的花括号会被误计
  const s = text
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ')
    .replace(/"(?:\\.|[^"\\])*"/g, '""')
    .replace(/'(?:\\.|[^'\\])*'/g, "''");
  let depth = 0;
  for (const ch of s) {
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
  }
  return depth;
}

function main() {
  if (!fs.existsSync(QUESTIONS)) {
    console.error(`[verify-java] 找不到 ${QUESTIONS}，先跑 node scripts/extract.mjs`);
    process.exit(1);
  }
  const data = JSON.parse(fs.readFileSync(QUESTIONS, 'utf8'));
  const problems = [];
  for (const p of data.patterns || []) for (const q of p.problems || []) problems.push(q);

  const javac = hasJavac();
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-java-'));
  const outDir = path.join(tmpRoot, 'out');
  fs.mkdirSync(outDir, { recursive: true });

  const failures = [];
  const rows = [];
  let compiled = 0;
  let compileAttempted = 0;
  let compileSkipped = 0;

  for (const q of problems) {
    const java = (q.solutions && q.solutions.java) || '';
    const errors = [];

    if (!java.trim()) {
      errors.push('solutions.java 为空');
    } else {
      for (const marker of DESC_MARKERS) {
        if (java.includes(marker)) errors.push(`残留题目描述标记: ${marker}`);
      }
      if (braceBalance(java) !== 0) errors.push('大括号不配平');

      const cls = /public\s+class\s+([A-Za-z_$][\w$]*)/.exec(java);
      if (!cls) errors.push('没有 public class');
      const expectedFile = path.basename(q.id) + '.java';
      if (cls && cls[1] !== path.basename(q.id)) {
        errors.push(`类名 ${cls[1]} 与文件名 ${expectedFile} 不一致`);
      }

      // 入口名对齐：entryFn 应该出现在 Java 解法里（方法名或内部类名）
      if (q.entryFn && IDENT_RE.test(q.entryFn) && !java.includes(q.entryFn)) {
        errors.push(`入口名 ${q.entryFn} 未出现在 Java 解法里`);
      }

      // 编译
      if (javac && cls) {
        compileAttempted++;
        const file = path.join(tmpRoot, `${cls[1]}.java`);
        fs.writeFileSync(file, java, 'utf8');
        const r = spawnSync('javac', ['-nowarn', '-d', outDir, file], { encoding: 'utf8' });
        if (r.status === 0) compiled++;
        else {
          const msg = (r.stderr || r.stdout || '').split('\n').slice(0, 4).join(' | ').trim();
          errors.push(`javac 编译失败: ${msg}`);
        }
      } else {
        compileSkipped++;
      }
    }

    if (errors.length) failures.push({ id: q.id, errors });
    rows.push({ id: q.id, ok: errors.length === 0 });
  }

  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* ignore */ }

  for (const row of rows) {
    console.log(`${row.ok ? 'PASS' : 'FAIL'}  ${row.id}`);
  }
  console.log('');
  if (failures.length) {
    console.log('--- 失败详情 ---');
    for (const f of failures) {
      console.log(`${f.id}`);
      for (const e of f.errors) console.log(`   - ${e}`);
    }
  }
  console.log(
    `[verify-java] ${rows.length - failures.length}/${rows.length} 题通过` +
    (javac
      ? `，javac 编译通过 ${compiled}/${compileAttempted}`
      : `，javac 不可用（跳过编译检查，${compileSkipped} 题）`),
  );

  if (failures.length) process.exit(1);
}

main();
