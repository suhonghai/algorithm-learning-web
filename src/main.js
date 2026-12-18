import { createApp } from 'vue'
import App from './App.vue'
import router from './router/index.js'
import { applyTheme } from './composables/useStore.js'
import './styles/main.css'

applyTheme()

createApp(App).use(router).mount('#app')
