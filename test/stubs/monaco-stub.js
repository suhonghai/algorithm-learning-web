// SSR 测试用的 Monaco 替身：Node 里无法真正加载 monaco-editor
const noopEditor = () => ({
  getValue: () => '',
  setValue: () => {},
  onDidChangeModelContent: () => {},
  updateOptions: () => {},
  focus: () => {},
  dispose: () => {},
  getModel: () => null,
})
export const editor = { create: noopEditor, setTheme: () => {} }
export default { editor: { create: noopEditor, setTheme: () => {} } }
