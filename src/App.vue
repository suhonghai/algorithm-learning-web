<script setup>
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { theme, toggleTheme, applyTheme, searchKeyword } from './composables/useStore.js'

watch(theme, () => applyTheme())

const route = useRoute()
const router = useRouter()

/* 精讲手册页自带一条窄栏（☰ + 标题 + 主题），全局顶栏在那一页是重复的，
   整条藏起来，只留手册页自己的。 */
const isHandbook = computed(() => route.path === '/handbook')

/* 首页 / 模式 快捷切换：主题按钮旁边的 ⇄，点一下在「首页(模式列表)」和
   「模式详情」之间跳。电脑上顶栏本来就有「模式」链接，用不上它，
   所以这个按钮只在手机（≤767px）上显示。 */
const HOME_PATH = '/'
const PATTERN_PATH = '/pattern/no1_slidingwindow'
const switchTarget = computed(() => (route.path === HOME_PATH ? PATTERN_PATH : HOME_PATH))
const switchLabel = computed(() => (route.path === HOME_PATH ? '进入模式详情' : '回到首页'))
function switchView() {
  router.push(switchTarget.value)
}
</script>

<template>
  <div class="app-shell" :class="{ 'is-handbook': isHandbook }">
    <header class="app-header" v-if="!isHandbook">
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

      <!-- 首页 / 模式 快捷切换：电脑上顶栏本来就有「模式」链接，用不上它，
           所以只在手机窄栏（≤767px）上出现 -->
      <button class="switch-btn" :title="switchLabel" :aria-label="switchLabel" @click="switchView">
        ⇄
      </button>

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
