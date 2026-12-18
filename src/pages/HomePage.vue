<script setup>
import { computed } from 'vue'
import { allPatterns, searchProblems, stageDistribution, DATA_SOURCE } from '../utils/data.js'
import { searchKeyword } from '../composables/useStore.js'

const patterns = allPatterns()

const results = computed(() => searchProblems(searchKeyword.value))
const searching = computed(() => String(searchKeyword.value || '').trim().length > 0)

const totalProblems = patterns.reduce((s, p) => s + ((p.problems || []).length), 0)

function distOf(p) {
  return stageDistribution(p)
}
</script>

<template>
  <div class="container">
    <section class="hero">
      <h1>11 种核心算法模式，条件反射式解题</h1>
      <p>
        拒绝题海战术。每个模式先讲清「核心思想 + 识别关键词」，再配精选经典题，
        在浏览器里直接写 JS、跑测试用例、与参考答案逐行对比。
        <template v-if="DATA_SOURCE === 'mock'">
          <br />
          <span class="badge badge-muted">当前为 Mock 数据，题目子集用于前端联调</span>
        </template>
      </p>
    </section>

    <!-- 搜索结果 -->
    <section v-if="searching" class="search-results">
      <div class="section-title">
        搜索结果
        <span class="sub">共 {{ results.length }} 道题</span>
      </div>
      <div v-if="results.length === 0" class="empty-hint">没有匹配的题目，换个关键词试试。</div>
      <RouterLink v-for="p in results" :key="p.id" class="result-row" :to="`/problem/${p.id}`">
        <span class="rr-no">#{{ p.leetcodeNo }}</span>
        <span class="rr-title">{{ p.title }}</span>
        <span class="badge badge-muted">Stage {{ p.stage }}</span>
        <span class="rr-pat">{{ p.patternName }}</span>
      </RouterLink>
    </section>

    <!-- 模式卡片 -->
    <section v-else>
      <div class="section-title">
        解题模式
        <span class="sub">{{ patterns.length }} 个模式 · 共 {{ totalProblems }} 道题</span>
      </div>

      <div class="pattern-grid">
        <RouterLink
          v-for="p in patterns"
          :key="p.slug"
          class="pattern-card"
          :to="`/pattern/${p.slug}`"
        >
          <div class="pc-head">
            <span class="pc-no">{{ p.no }}</span>
            <span class="pc-name">{{ p.name }}</span>
            <span class="badge badge-muted">{{ p.complexity }}</span>
          </div>

          <div class="pc-idea">{{ p.coreIdea }}</div>

          <div class="pc-kw">
            <span v-for="k in p.keywords" :key="k" class="kw-chip">{{ k }}</span>
          </div>

          <div class="pc-foot">
            <span>{{ (p.problems || []).length }} 道题</span>
            <span class="stage-bar" :title="`Stage 1:${distOf(p)[1]} Stage 2:${distOf(p)[2]} Stage 3:${distOf(p)[3]} Stage 4:${distOf(p)[4]}`">
              <i v-for="s in 4" :key="s" :class="{ on: distOf(p)[s] > 0 }" />
              <span style="margin-left: 6px">
                S1 {{ distOf(p)[1] }} · S2 {{ distOf(p)[2] }} · S3 {{ distOf(p)[3] }} · S4 {{ distOf(p)[4] }}
              </span>
            </span>
          </div>
        </RouterLink>
      </div>
    </section>
  </div>
</template>
