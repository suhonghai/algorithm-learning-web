<script setup>
import { ref, onMounted, onBeforeUnmount, watch, nextTick } from 'vue'
import * as monaco from 'monaco-editor'
import { theme as appTheme } from '../composables/useStore.js'

const props = defineProps({
  modelValue: { type: String, default: '' },
  readOnly: { type: Boolean, default: false },
  language: { type: String, default: 'javascript' },
  placeholder: { type: String, default: '' },
  autoFocus: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue', 'change'])

const host = ref(null)
const failed = ref(false)
let editor = null
let applyingExternal = false

function currentTheme() {
  return appTheme.value === 'dark' ? 'vs-dark' : 'vs'
}

onMounted(async () => {
  await nextTick()
  try {
    editor = monaco.editor.create(host.value, {
      value: props.modelValue || '',
      language: props.language,
      theme: currentTheme(),
      readOnly: props.readOnly,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      lineHeight: 21,
      tabSize: 2,
      scrollBeyondLastLine: false,
      renderLineHighlight: props.readOnly ? 'none' : 'line',
      smoothScrolling: true,
      padding: { top: 10, bottom: 10 },
      contextmenu: true,
      scrollbar: { verticalScrollbarSize: 10, horizontalScrollbarSize: 10 },
    })
    editor.onDidChangeModelContent(() => {
      if (applyingExternal) return
      const v = editor.getValue()
      emit('update:modelValue', v)
      emit('change', v)
    })
    if (props.autoFocus) editor.focus()
  } catch (e) {
    // Monaco 加载失败时退回纯 textarea，页面不至于白屏
    console.error('[CodeEditor] Monaco 初始化失败，已回退到 textarea：', e)
    failed.value = true
  }
})

onBeforeUnmount(() => {
  if (editor) {
    editor.dispose()
    editor = null
  }
})

// 主题切换
watch(appTheme, () => {
  if (editor) monaco.editor.setTheme(currentTheme())
})

// 外部（切换参考答案 / 重置 / 从 localStorage 恢复）改变内容
watch(
  () => props.modelValue,
  (val) => {
    if (!editor) return
    if (editor.getValue() === (val || '')) return
    applyingExternal = true
    editor.setValue(val || '')
    applyingExternal = false
  },
)

watch(
  () => props.readOnly,
  (v) => {
    if (editor) editor.updateOptions({ readOnly: v })
  },
)

function onFallbackInput(e) {
  emit('update:modelValue', e.target.value)
  emit('change', e.target.value)
}
</script>

<template>
  <div class="editor-host">
    <!--
      宿主用绝对定位填满 .editor-host，不能用 height:100%。
      .editor-host 的高度是 min-height + flex 撑出来的，不确定；
      height:100% 遇到不确定的父高度会解析成 0，Monaco 就塌成 5px，
      代码看不见（窄屏 / 平板上必现，因为那里 .col 是 height:auto）。
      inset:0 走的是「包含块的内边距盒」，跟父高度是否确定无关。
    -->
    <div ref="host" v-show="!failed" style="position: absolute; inset: 0" />
    <textarea
      v-if="failed"
      class="fallback"
      :value="modelValue"
      :placeholder="placeholder"
      :readonly="readOnly"
      spellcheck="false"
      @input="onFallbackInput"
    />
  </div>
</template>
