<script setup>
import { computed } from 'vue'
import { diffLines, diffStats } from '../utils/diff.js'

const props = defineProps({
  mine: { type: String, default: '' },
  reference: { type: String, default: '' },
})

const rows = computed(() => diffLines(props.mine, props.reference))
const stats = computed(() => diffStats(rows.value))
</script>

<template>
  <div>
    <div style="display: flex; gap: 10px; align-items: center; margin-bottom: 9px; font-size: 12.5px">
      <span class="badge badge-muted">你的代码 → 参考答案</span>
      <span class="badge badge-easy">+{{ stats.added }} 行</span>
      <span class="badge badge-hard">−{{ stats.removed }} 行</span>
      <span v-if="stats.added === 0 && stats.removed === 0" class="badge badge-accent">完全一致</span>
    </div>

    <div v-if="!mine" class="empty-hint">编辑器里还没有代码，先写点东西再对比吧。</div>

    <div v-else class="diff-view">
      <div v-for="(r, i) in rows" :key="i" class="diff-row" :class="r.type">
        <span class="ln">{{ r.leftNo || '' }}</span>
        <span class="ln">{{ r.rightNo || '' }}</span>
        <span class="code"
          ><span class="sign">{{ r.type === 'add' ? '+' : r.type === 'del' ? '-' : ' ' }}</span>
          {{ r.type === 'del' ? r.left : r.right }}</span
        >
      </div>
    </div>
  </div>
</template>
