import { createRouter, createWebHashHistory } from 'vue-router'

const routes = [
  {
    path: '/',
    name: 'home',
    component: () => import('../pages/HomePage.vue'),
    meta: { title: '首页' },
  },
  {
    path: '/pattern/:slug',
    name: 'pattern',
    component: () => import('../pages/PatternPage.vue'),
    meta: { title: '模式' },
  },
  {
    // id 形如 no1_slidingwindow/stage1/LeetCode_643，含斜杠，用 catch-all 参数
    path: '/problem/:id(.*)',
    name: 'problem',
    component: () => import('../pages/ProblemPage.vue'),
    meta: { title: '题目' },
  },
  {
    path: '/handbook',
    name: 'handbook',
    component: () => import('../pages/HandbookPage.vue'),
    meta: { title: '算法精讲手册' },
  },
  {
    path: '/:pathMatch(.*)*',
    name: 'not-found',
    component: () => import('../pages/NotFoundPage.vue'),
    meta: { title: '页面不存在' },
  },
]

const router = createRouter({
  // 用 hash 模式：静态部署到任意路径都能直接打开，不需要服务端 rewrite
  history: createWebHashHistory(),
  routes,
  scrollBehavior(to, from, saved) {
    if (saved) return saved
    return { top: 0 }
  },
})

router.afterEach((to) => {
  const t = to.meta && to.meta.title
  document.title = t ? `${t} · 算法模式速学` : '算法模式速学'
})

export default router
