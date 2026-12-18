<script setup>
import { formatValue } from '../utils/sandbox.js'

defineProps({
  results: { type: Array, default: () => [] },
  loading: { type: Boolean, default: false },
})

const CHECK_LABEL = {
  return: '返回值',
  mutate: '原地修改',
  class: '实例方法',
}
</script>

<template>
  <div>
    <div v-if="loading" class="empty-hint">运行中…</div>

    <div v-else-if="!results.length" class="empty-hint">
      还没有运行结果。点击上方「运行」按钮执行测试用例。
    </div>

    <div v-else class="test-list">
      <div v-for="(r, i) in results" :key="i" class="test-item" :class="r.pass ? 'pass' : 'fail'">
        <div class="ti-head">
          <span class="ti-mark">{{ r.pass ? '✓' : '✗' }}</span>
          <span class="ti-label">{{ r.label || `用例 ${i + 1}` }}</span>
          <span v-if="r.check && r.check !== 'return'" class="badge badge-muted">
            {{ CHECK_LABEL[r.check] || r.check }}
          </span>
          <span class="ti-time">{{ r.duration }}ms</span>
        </div>

        <div class="ti-body">
          <!-- class 模式：逐步展示每个 op 的比对 -->
          <template v-if="r.steps">
            <div v-for="(st, si) in r.steps" :key="si" class="row">
              <span class="k">{{ st.op }}</span>
              <span class="v">
                <span :class="st.pass ? 'good' : 'bad'">{{ formatValue(st.actual) }}</span>
                <span style="color: var(--text-faint)"> / 期望 {{ formatValue(st.expected) }}</span>
                <span :class="st.pass ? 'good' : 'bad'">{{ st.pass ? ' ✓' : ' ✗' }}</span>
              </span>
            </div>
            <div v-if="!r.steps.length" class="row">
              <span class="k">操作</span>
              <span class="v">该用例没有需要校验的操作</span>
            </div>
          </template>

          <!-- return / mutate 模式 -->
          <template v-else>
            <div v-if="(r.args || []).length" class="row">
              <span class="k">输入</span>
              <span class="v">{{ r.args.map((a) => formatValue(a)).join(', ') }}</span>
            </div>
            <div class="row">
              <span class="k">期望</span>
              <span class="v good">{{ formatValue(r.expected) }}</span>
            </div>
            <div class="row">
              <span class="k">实际</span>
              <span class="v" :class="r.pass ? 'good' : 'bad'">{{ formatValue(r.actual) }}</span>
            </div>
          </template>

          <div v-if="r.error" class="ti-error">{{ r.error }}</div>
        </div>

        <pre v-if="r.logs && r.logs.length" class="ti-logs">{{ r.logs.join('\n') }}</pre>
      </div>
    </div>
  </div>
</template>
