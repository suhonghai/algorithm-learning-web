<script setup>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { findPattern, groupByStage, difficultyClass } from '../utils/data.js'

const route = useRoute()
const pattern = computed(() => findPattern(route.params.slug))
const groups = computed(() => groupByStage(pattern.value?.problems || []))

const stageHints = {
  1: '入门：掌握基本模板',
  2: '变形：引入常见技巧',
  3: '综合：多技巧组合',
  4: '压轴：高难度经典',
}
</script>

<template>
  <div class="container">
    <template v-if="pattern">
      <section class="pattern-header">
        <div class="ph-top">
          <span class="pc-no" style="width: 30px; height: 30px; font-size: 13px">{{ pattern.no }}</span>
          <h1>{{ pattern.name }}</h1>
          <span class="badge badge-accent">复杂度 {{ pattern.complexity }}</span>
          <span class="badge badge-muted">{{ (pattern.problems || []).length }} 道题</span>
        </div>

        <p class="ph-idea">{{ pattern.coreIdea }}</p>

        <div class="ph-meta">
          <span class="kw-chip" v-for="k in pattern.keywords" :key="k">{{ k }}</span>
          <RouterLink class="btn btn-sm" to="/">← 返回模式列表</RouterLink>
        </div>
      </section>

      <section v-for="g in groups" :key="g.stage" class="stage-group">
        <h2>
          <span class="stage-pill">Stage {{ g.stage }}</span>
          {{ stageHints[g.stage] || '' }}
          <span class="stage-hint">{{ g.items.length }} 题</span>
        </h2>

        <div class="problem-list">
          <RouterLink
            v-for="p in g.items"
            :key="p.id"
            class="problem-row"
            :to="`/problem/${p.id}`"
          >
            <span class="pr-no">#{{ p.leetcodeNo }}</span>
            <span class="pr-title">{{ p.title }}</span>
            <span class="pr-tags">
              <span
                v-if="(p.tests || []).length"
                class="badge badge-muted"
                title="已有测试用例"
              >{{ p.tests.length }} 用例</span>
              <span v-else class="badge badge-muted" title="用例待补充">用例待补充</span>
              <span class="badge" :class="difficultyClass(p.difficulty)">{{ p.difficulty }}</span>
            </span>
          </RouterLink>
        </div>
      </section>
    </template>

    <div v-else class="empty-hint">没有找到这个模式。<RouterLink to="/">返回首页</RouterLink></div>
  </div>
</template>
