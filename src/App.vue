<script setup>
import { watch } from 'vue'
import { theme, toggleTheme, applyTheme, searchKeyword } from './composables/useStore.js'

watch(theme, () => applyTheme())
</script>

<template>
  <div class="app-shell">
    <header class="app-header">
      <RouterLink to="/" class="brand">
        <span class="logo">A</span>
        <span>算法模式速学</span>
      </RouterLink>

      <nav class="nav-links">
        <RouterLink to="/">模式</RouterLink>
        <RouterLink to="/handbook">精讲手册</RouterLink>
      </nav>

      <div class="header-spacer" />

      <div class="global-search">
        <span class="search-icon">⌕</span>
        <input
          v-model="searchKeyword"
          type="search"
          placeholder="搜索题号 / 中文标题 / 关键词…"
          aria-label="全局搜索"
        />
        <button v-if="searchKeyword" class="clear-btn" title="清空" @click="searchKeyword = ''">✕</button>
      </div>

      <button class="icon-btn" :title="theme === 'dark' ? '切换到亮色' : '切换到暗色'" @click="toggleTheme()">
        {{ theme === 'dark' ? '☀' : '☾' }}
      </button>
    </header>

    <main class="app-main">
      <RouterView v-slot="{ Component }">
        <component :is="Component" />
      </RouterView>
    </main>
  </div>
</template>
