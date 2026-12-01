/**
 * dsh-issue-report — Client 半（Web）。
 *
 * 在聊天输入框左侧工具行（宿主的 conversation.input.left 槽位）加一个
 * 「排查问题」按钮：点击弹出表单，填写环境 / 示例数据 / 关注点，点「确定」后
 * 把这些内容格式化为 Markdown 写入当前会话的聊天输入框（不自动发送）。
 *
 * 写入优先走宿主公开的 inputActions.captureInsertion() + insertText()：
 * 它在当前光标处插入一次可撤销的纯文本编辑，保留已有草稿与引用 chip；
 * 只有旧版本缺少这两个方法时才回退到 setDraft()（会把引用 chip 变成纯文本）。
 * 输入框正在提交（phase !== 'plain'）时不允许确定。
 *
 * 弹窗用原生 <dialog> + showModal()，处于浏览器 top layer，因此不会被
 * composer 的固定定位包含块与堆叠上下文裁剪；关闭时浏览器把焦点还给打开它
 * 的输入框（按钮的 mousedown 被抑制，所以触发时焦点仍在编辑器里）。
 *
 * 约束：本文件是宿主直接装载的零构建产物（window.__ModuleLoader__.load），
 * 不 require 任何 Harness Client 包；样式只用 --dsw-* token 并带兜底值。
 */

window.__ModuleLoader__.load({
  id: 'dsh-issue-report',
  factory(require) {
    const React = require('react')
    const h = React.createElement
    const { useEffect, useId, useRef, useState } = React

    /** Client locale 字典命名空间。 */
    const NS = 'issue-report'
    /** 写入输入框的报告长度上限，超出时提示用户精简。 */
    const MAX_REPORT_LENGTH = 8000

    /** 简体中文字典（基线语言）。 */
    const zh = {
      button: '排查问题',
      'button.aria': '打开排查问题表单',
      'dialog.title': '排查问题',
      'dialog.description': '填写后点「确定」，内容会插入聊天输入框；不会自动发送，可以继续编辑。',
      'field.environment': '环境',
      'field.environment.placeholder': '例如：Windows 11、DSH 0.2.3、Chrome 130',
      'field.symptom': '示例数据',
      'field.symptom.placeholder': '操作步骤、报错信息、实际结果与预期结果',
      'field.focus': '关注点',
      'field.focus.placeholder': '希望重点排查的方向，例如日志、插件冲突、网络',
      'action.cancel': '取消',
      'action.confirm': '确定',
      'action.close': '关闭表单',
      'hint.empty': '至少填写一项后才能确定。',
      'error.empty': '至少填写一项内容。',
      'error.busy': '输入框当前不可写入（正在处理上一条消息）。',
      'error.unavailable': '当前输入框不可写入，请刷新页面后重试。',
      'error.insertFailed': '插入失败，请关闭后重新打开再试。',
      'error.tooLong': '内容过长，请精简后再试。',
      'draft.heading': '## 排查问题',
      'draft.environment': '环境',
      'draft.symptom': '示例数据',
      'draft.focus': '关注点',
      'draft.separator': '：',
    }

    /** 英文字典（基线语言）。 */
    const en = {
      button: 'Issue report',
      'button.aria': 'Open the issue report form',
      'dialog.title': 'Issue report',
      'dialog.description': 'Confirm inserts the answers into the chat composer. Nothing is sent automatically, so you can keep editing.',
      'field.environment': 'Environment',
      'field.environment.placeholder': 'e.g. Windows 11, DSH 0.2.3, Chrome 130',
      'field.symptom': 'Sample data',
      'field.symptom.placeholder': 'Steps, error output, actual and expected result',
      'field.focus': 'Focus',
      'field.focus.placeholder': 'Where to look first, e.g. logs, plugin conflicts, networking',
      'action.cancel': 'Cancel',
      'action.confirm': 'Confirm',
      'action.close': 'Close the form',
      'hint.empty': 'Fill in at least one field to confirm.',
      'error.empty': 'Fill in at least one field.',
      'error.busy': 'The composer is busy with the previous message.',
      'error.unavailable': 'The composer cannot be edited right now. Refresh the page and try again.',
      'error.insertFailed': 'Could not insert the report. Close the dialog, reopen it, and try again.',
      'error.tooLong': 'The report is too long. Shorten it and try again.',
      'draft.heading': '## Troubleshooting',
      'draft.environment': 'Environment',
      'draft.symptom': 'Sample data',
      'draft.focus': 'Focus',
      'draft.separator': ': ',
    }

    /** slot 未注入 t 时的兜底字典，保证组件不崩溃且文案可读。 */
    const FALLBACK = zh

    /** 组件局部样式：只引用宿主 token，并为每个 token 提供兜底色。 */
    const CSS = [
      // 低权重控件：与 composer 的「+」按钮同一底色 token，文字用次级标签色，
      // 不再使用 business 蓝，避免在工具行里比宿主控件更抢眼。
      '.dir-btn{display:inline-flex;align-items:center;gap:5px;height:28px;padding:0 9px;border:none;border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-specific-selector,#eef1f5);color:var(--dsw-alias-label-secondary,#5a6472);font-family:inherit;font-size:13px;font-weight:500;line-height:20px;white-space:nowrap;flex:none;cursor:pointer;transition:background .15s ease,color .15s ease}',
      '@media (hover:hover){.dir-btn:hover{background:color-mix(in srgb,var(--dsw-specific-selector,#eef1f5),var(--dsw-alias-label-primary,#1f2430) 6%);color:var(--dsw-alias-label-primary,#1f2430)}}',
      '.dir-btn:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#247bbf));outline-offset:2px}',
      '.dir-glyph{flex:none;display:block}',
      // 窄输入卡片下与宿主模式 chip 一样收紧为图标，避免把模型/发送组挤到第二行。
      '@container (max-width: 560px){.dir-button-text{display:none}}',
      '.dir-dialog{width:min(460px,calc(100vw - 32px));max-width:none;margin:auto;padding:0;border:none;background:transparent;color:var(--dsw-alias-label-primary,#1f2430);font-family:inherit}',
      '.dir-dialog::backdrop{background:rgba(12,17,24,.45)}',
      // 背景用不透明的抬升面（bg-layer-1），不用 bg-overlay：后者在深色主题里是
      // 半透明叠加色，单独当实底会发灰白，配 label-primary 的白字对比度不足。
      '.dir-panel{box-sizing:border-box;display:flex;flex-direction:column;gap:12px;padding:18px;border:1px solid var(--dsw-alias-border-l1,#d8dee7);border-radius:var(--dsw-radius-lg,16px);background:var(--dsw-alias-bg-layer-1,#ffffff);box-shadow:0 18px 48px rgba(12,17,24,.28);font-family:inherit;color:var(--dsw-alias-label-primary,#1f2430)}',
      '.dir-head{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}',
      '.dir-title{margin:0;font-size:15px;font-weight:600;line-height:22px;color:var(--dsw-alias-label-primary,#1f2430)}',
      '.dir-desc{margin:0;font-size:12px;line-height:18px;color:var(--dsw-alias-label-secondary,#5a6472)}',
      '.dir-close{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;flex:none;margin:-2px -4px 0 0;padding:0;border:none;border-radius:var(--dsw-radius-sm,8px);background:transparent;color:var(--dsw-alias-label-secondary,#5a6472);cursor:pointer}',
      '@media (hover:hover){.dir-close:hover{background:var(--dsw-alias-interactive-bg-hover-solid,#eef1f5);color:var(--dsw-alias-label-primary,#1f2430)}}',
      '.dir-close:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#247bbf));outline-offset:2px}',
      '.dir-field{display:flex;flex-direction:column;gap:6px}',
      '.dir-field-label{font-size:12px;font-weight:500;line-height:18px;color:var(--dsw-alias-label-secondary,#5a6472)}',
      '.dir-input{box-sizing:border-box;width:100%;min-height:52px;padding:8px 10px;border:1px solid var(--dsw-alias-border-l2,#c9d3e0);border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-bg-base,#ffffff);color:var(--dsw-alias-label-primary,#1f2430);font-family:inherit;font-size:13px;line-height:20px;resize:vertical}',
      '.dir-input::placeholder{color:var(--dsw-alias-label-secondary,#8b95a3);opacity:.75}',
      '.dir-input:focus{outline:none;border-color:var(--dsw-alias-state-business-primary,#247bbf);box-shadow:0 0 0 2px color-mix(in srgb,var(--dsw-alias-state-business-primary,#247bbf) 22%,transparent)}',
      '.dir-error,.dir-hint{margin:0;font-size:12px;line-height:18px}',
      '.dir-error{color:var(--dsw-alias-state-error-primary,#d64545)}',
      '.dir-hint{color:var(--dsw-alias-label-secondary,#5a6472)}',
      '.dir-foot{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-top:2px}',
      '.dir-foot-hint{flex:1 1 auto;min-width:0}',
      '.dir-actions{display:flex;flex:none;gap:8px}',
      '.dir-act{display:inline-flex;align-items:center;justify-content:center;height:30px;padding:0 14px;border:1px solid var(--dsw-alias-border-l2,#c9d3e0);border-radius:var(--dsw-radius-sm,8px);background:var(--dsw-alias-bg-base,#ffffff);color:var(--dsw-alias-label-primary,#1f2430);font-family:inherit;font-size:13px;font-weight:500;line-height:20px;cursor:pointer}',
      '@media (hover:hover){.dir-act:not(:disabled):hover{background:var(--dsw-alias-interactive-bg-hover-solid,#eef1f5)}}',
      '.dir-act:focus-visible{outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,#247bbf));outline-offset:2px}',
      // 主按钮用宿主的填充色 + 对应前景色成对 token；brand-primary 在深色主题
      // 是近白色，硬编码白字会不可见。
      '.dir-act-primary{border-color:transparent;background:var(--dsw-alias-button-primary-fill,#1f2430);color:var(--dsw-alias-label-primary-foreground,#ffffff)}',
      '@media (hover:hover){.dir-act-primary:not(:disabled):hover{background:var(--dsw-alias-button-primary-hover,#3a4657)}}',
      '.dir-act:disabled{opacity:.55;cursor:default}',
    ].join('')

    /**
     * 构造安全的翻译函数：t 缺失或返回 key 时回退到内置中文文案。
     * @param {((key: string) => string) | undefined} t - slot 注入的翻译函数。
     * @returns {(key: string) => string} 始终返回非空字符串的翻译函数。
     */
    function makeTranslator(t) {
      if (typeof t === 'function') {
        return (key) => {
          let value
          try {
            value = t(key)
          } catch {
            value = undefined
          }
          if (typeof value === 'string' && value !== '' && value !== key) return value
          return FALLBACK[key] ?? key
        }
      }
      return (key) => FALLBACK[key] ?? key
    }

    /**
     * 规范化一个表单字段：统一换行、去掉每行尾部空白与首尾空行。
     * @param {string} value - 原始输入。
     * @returns {string} 规范化后的文本；空字段返回空串。
     */
    function normalizeField(value) {
      if (typeof value !== 'string') return ''
      return value
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.trimEnd())
        .join('\n')
        .replace(/^\n+/, '')
        .replace(/\n+$/, '')
    }

    /**
     * 把三个字段格式化为一段 Markdown 列表；空字段整行省略。
     * @param {{ environment: string, symptom: string, focus: string }} values - 字段值。
     * @param {(key: string) => string} t - 翻译函数。
     * @returns {string} 报告文本；三个字段都为空时返回空串。
     */
    function formatReport(values, t) {
      const entries = [
        ['draft.environment', values.environment],
        ['draft.symptom', values.symptom],
        ['draft.focus', values.focus],
      ]
      const lines = []
      for (const [labelKey, raw] of entries) {
        const text = normalizeField(raw)
        if (text === '') continue
        const parts = text.split('\n')
        lines.push('- ' + t(labelKey) + t('draft.separator') + parts[0])
        for (const line of parts.slice(1)) {
          if (line === '') continue
          lines.push('  ' + line)
        }
      }
      if (lines.length === 0) return ''
      return t('draft.heading') + '\n\n' + lines.join('\n')
    }

    /**
     * 把报告写入聊天草稿：优先在光标处插入（保留已有文本与引用 chip），
     * 仅在旧版本缺少插入 API 时回退到整体替换。
     * @param {object} inputActions - Slot 标准属性里的输入动作。
     * @param {string} draft - 当前草稿文本。
     * @param {string} report - 要写入的报告。
     * @returns {boolean} 是否写入成功。
     */
    function insertReport(inputActions, draft, report) {
      const current = typeof draft === 'string' ? draft : ''
      const hasText = current.trim() !== ''
      const replaceDraft = () => {
        if (typeof inputActions.setDraft !== 'function') return false
        inputActions.setDraft(hasText ? current.replace(/\s+$/, '') + '\n\n' + report : report)
        return true
      }
      if (
        typeof inputActions.captureInsertion !== 'function'
        || typeof inputActions.insertText !== 'function'
      ) {
        return replaceDraft()
      }
      const span = inputActions.captureInsertion()
      if (span === null || span === undefined || typeof span.draftRev !== 'number') {
        return replaceDraft()
      }
      const atEnd = span.start === span.end && span.end >= current.length
      const prefix = hasText ? '\n\n' : ''
      const suffix = hasText && !atEnd ? '\n\n' : ''
      try {
        return inputActions.insertText(prefix + report + suffix, span) === true
      } catch {
        return replaceDraft()
      }
    }

    /**
     * 一个带标签的多行输入字段。
     * @param {object} props - 字段属性；onKeyDown 由对话框共享的键盘处理传入。
     * @returns {import('react').ReactElement} 字段节点。
     */
    function Field({ id, label, placeholder, value, onChange, rows, onKeyDown }) {
      return h(
        'div',
        { className: 'dir-field' },
        h('label', { className: 'dir-field-label', htmlFor: id }, label),
        h('textarea', {
          id,
          className: 'dir-input',
          value,
          rows,
          placeholder,
          spellCheck: false,
          onKeyDown,
          onChange: (event) => onChange(event.target.value),
        }),
      )
    }

    /**
     * 「排查问题」按钮与其模态表单。
     * @param {object} props - Slot 运行时属性：sessionId、useInput、inputActions、t。
     * @returns {import('react').ReactElement} 按钮与（打开时的）对话框。
     */
    function IssueReportButton(props) {
      const t = makeTranslator(props.t)
      const inputActions = props.inputActions
      const sessionId = props.sessionId

      // session 作用域的 slot 保证提供 useInput；无条件调用以遵守 Hook 规则。
      const input = props.useInput((state) => state)
      const draft = typeof input?.draft === 'string' ? input.draft : ''
      const phase = typeof input?.phase === 'string' ? input.phase : 'plain'
      const busy = phase !== 'plain'

      const [open, setOpen] = useState(false)
      const [environment, setEnvironment] = useState('')
      const [symptom, setSymptom] = useState('')
      const [focus, setFocus] = useState('')
      const [error, setError] = useState(null)
      const dialogRef = useRef(null)
      const fieldId = useId()

      // 切换会话时关闭弹窗，避免把旧会话的字段写进新会话。
      useEffect(() => {
        setOpen(false)
      }, [sessionId])

      // 对话框以原生模态打开：showModal() 把它放进浏览器 top layer，
      // 因此不会被 composer 的 fixed 包含块裁剪；Esc 由浏览器转成 close 事件。
      useEffect(() => {
        if (!open) return undefined
        const dialog = dialogRef.current
        if (dialog === null) return undefined
        if (!dialog.open) {
          try {
            dialog.showModal()
          } catch {
            dialog.setAttribute('open', '')
          }
        }
        // 显式聚焦第一个字段：autoFocus 在 showModal 之前执行无效，
        // 否则焦点会落到 DOM 顺序在前的关闭按钮上。
        const firstField = dialog.querySelector('textarea')
        if (firstField !== null) firstField.focus()
        const onClose = () => setOpen(false)
        dialog.addEventListener('close', onClose)
        return () => dialog.removeEventListener('close', onClose)
      }, [open])

      const close = () => {
        const dialog = dialogRef.current
        if (dialog !== null && dialog.open) {
          dialog.close()
          return
        }
        setOpen(false)
      }

      const submit = () => {
        const report = formatReport({ environment, symptom, focus }, t)
        if (report === '') {
          setError(t('error.empty'))
          return
        }
        if (busy) {
          setError(t('error.busy'))
          return
        }
        if (report.length > MAX_REPORT_LENGTH) {
          setError(t('error.tooLong'))
          return
        }
        if (inputActions === null || inputActions === undefined) {
          setError(t('error.unavailable'))
          return
        }
        if (!insertReport(inputActions, draft, report)) {
          setError(t('error.insertFailed'))
          return
        }
        // 写成功后清空表单，避免同一份报告被重复插入。
        setEnvironment('')
        setSymptom('')
        setFocus('')
        setError(null)
        close()
      }

      const onKeyDown = (event) => {
        if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
        event.preventDefault()
        // 阻止宿主的 Ctrl/Cmd+Enter 发送快捷键同时生效。
        event.stopPropagation()
        submit()
      }

      const empty = environment.trim() === '' && symptom.trim() === '' && focus.trim() === ''
      const hintText = busy ? t('error.busy') : empty ? t('hint.empty') : null

      const button = h(
        'button',
        {
          type: 'button',
          className: 'dir-btn',
          'aria-haspopup': 'dialog',
          'aria-label': t('button.aria'),
          title: t('button.aria'),
          // 与宿主 composer 按钮一致：点击不抢走编辑器的焦点，
          // 关闭弹窗后焦点回到输入框。
          onMouseDown: (event) => event.preventDefault(),
          onClick: () => {
            setError(null)
            setOpen(true)
          },
        },
        h(
          'svg',
          {
            className: 'dir-glyph',
            viewBox: '0 0 16 16',
            width: 14,
            height: 14,
            'aria-hidden': 'true',
            focusable: 'false',
          },
          h('path', {
            d: 'M3 2.5h7l3 3V13a.5.5 0 0 1-.5.5h-9A.5.5 0 0 1 3 13V3a.5.5 0 0 1 .5-.5Z',
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.3,
            strokeLinejoin: 'round',
          }),
          h('path', {
            d: 'M5.2 6.2h4.2M5.2 8.4h2.6',
            stroke: 'currentColor',
            strokeWidth: 1.2,
            strokeLinecap: 'round',
          }),
          h('circle', {
            cx: 10.4,
            cy: 10.2,
            r: 2,
            fill: 'none',
            stroke: 'currentColor',
            strokeWidth: 1.3,
          }),
          h('path', {
            d: 'm11.9 11.7 1.5 1.5',
            stroke: 'currentColor',
            strokeWidth: 1.3,
            strokeLinecap: 'round',
          }),
        ),
        h('span', { className: 'dir-button-text' }, t('button')),
      )

      const dialog = open
        ? h(
          'dialog',
          {
            ref: dialogRef,
            className: 'dir-dialog',
            'aria-labelledby': fieldId + '-title',
            'aria-describedby': fieldId + '-desc',
            onKeyDown,
            onClick: (event) => {
              // 点击 backdrop 时 target 是 dialog 本身；点击面板内部不关闭。
              if (event.target === dialogRef.current) close()
            },
          },
          h(
            'div',
            { className: 'dir-panel' },
            h(
              'div',
              { className: 'dir-head' },
              h('h2', { className: 'dir-title', id: fieldId + '-title' }, t('dialog.title')),
              h(
                'button',
                {
                  type: 'button',
                  className: 'dir-close',
                  'aria-label': t('action.close'),
                  title: t('action.close'),
                  onClick: close,
                },
                h(
                  'svg',
                  { viewBox: '0 0 16 16', width: 14, height: 14, 'aria-hidden': 'true', focusable: 'false' },
                  h('path', {
                    d: 'm4 4 8 8M12 4l-8 8',
                    stroke: 'currentColor',
                    strokeWidth: 1.5,
                    strokeLinecap: 'round',
                  }),
                ),
              ),
            ),
            h('p', { className: 'dir-desc', id: fieldId + '-desc' }, t('dialog.description')),
            h(Field, {
              id: fieldId + '-env',
              label: t('field.environment'),
              placeholder: t('field.environment.placeholder'),
              value: environment,
              onChange: setEnvironment,
              rows: 2,
              onKeyDown,
            }),
            h(Field, {
              id: fieldId + '-sym',
              label: t('field.symptom'),
              placeholder: t('field.symptom.placeholder'),
              value: symptom,
              onChange: setSymptom,
              rows: 4,
              onKeyDown,
            }),
            h(Field, {
              id: fieldId + '-focus',
              label: t('field.focus'),
              placeholder: t('field.focus.placeholder'),
              value: focus,
              onChange: setFocus,
              rows: 3,
              onKeyDown,
            }),
            h(
              'div',
              { className: 'dir-foot' },
              h(
                'p',
                {
                  id: fieldId + '-hint',
                  className: 'dir-foot-hint ' + (error !== null ? 'dir-error' : 'dir-hint'),
                  role: error !== null ? 'alert' : 'status',
                },
                error !== null ? error : hintText ?? '',
              ),
              h(
                'div',
                { className: 'dir-actions' },
                h(
                  'button',
                  { type: 'button', className: 'dir-act', onClick: close },
                  t('action.cancel'),
                ),
                h(
                  'button',
                  {
                    type: 'button',
                    className: 'dir-act dir-act-primary',
                    'aria-describedby': fieldId + '-hint',
                    disabled: busy || empty,
                    onClick: submit,
                  },
                  t('action.confirm'),
                ),
              ),
            ),
          ),
        )
        : null

      return h(React.Fragment, null, h('style', { 'data-dsh-plugin': 'dsh-issue-report' }, CSS), button, dialog)
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        try {
          ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'dsh-issue-report: dictionaries')
        } catch (error) {
          // 字典注册失败时组件仍用内置中文文案兜底，不阻断插件激活。
          console.warn('[dsh-issue-report] locale registration failed', error)
        }
        try {
          ctx.slots.inject('conversation.input.left', () =>
            ctx.slots.register(
              {
                name: 'conversation.input.left',
                id: 'dsh-issue-report',
                order: 20,
                locale: NS,
              },
              IssueReportButton,
            ),
          )
        } catch (error) {
          console.warn('[dsh-issue-report] failed to register the composer button', error)
        }
      },
    }
  },
})
