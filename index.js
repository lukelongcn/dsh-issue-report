/**
 * dsh-issue-report — Host 半。
 *
 * 本插件是纯浏览器 UI 插件：按钮、表单与写入聊天输入框都由 Client 半
 * （client.js）通过宿主的 conversation.input.left 槽位与 inputActions 完成。
 * Host 行只用于在 Plugins 页列出与启停本插件，因此这里不注册任何服务、
 * 路由、工具或事件。
 */
export function apply() {}
