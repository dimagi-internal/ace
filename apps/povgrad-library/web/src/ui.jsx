// UI primitives in the Connect Web design system (styles.css holds the tokens).
import { h, Fragment } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { ICONS, ICON_ALIASES } from './icons.js'

export function Icon({ name, size = 16, class: cls, label }) {
  const key = ICON_ALIASES[name] || name
  const inner = ICONS[key] || ICONS['circle-dot']
  return (
    <svg class={'icon ' + (cls || '')} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden={label ? undefined : 'true'}
      role={label ? 'img' : undefined} aria-label={label} dangerouslySetInnerHTML={{ __html: inner }} />
  )
}

export function Button({ variant = 'secondary', size = 'md', icon, iconRight, children, class: cls, busy, ...rest }) {
  return (
    <button type="button" class={`btn btn-${variant} btn-${size} ${cls || ''}`} disabled={busy || rest.disabled} {...rest}>
      {busy ? <Icon name="loader-circle" class="spin" /> : icon ? <Icon name={icon} /> : null}
      {children ? <span>{children}</span> : null}
      {iconRight ? <Icon name={iconRight} /> : null}
    </button>
  )
}

export function Switch({ checked, onChange, disabled, label, locked }) {
  return (
    <button type="button" role="switch" aria-checked={checked ? 'true' : 'false'} aria-label={label}
      class={'switch' + (checked ? ' on' : '') + (locked ? ' locked' : '')} disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}>
      <span class="switch-thumb">{locked ? <Icon name="lock" size={10} /> : null}</span>
    </button>
  )
}

export function Badge({ tone = 'neutral', icon, children, title, class: cls }) {
  return (
    <span class={`badge badge-${tone} ${cls || ''}`} title={title}>
      {icon ? <Icon name={icon} size={12} /> : null}
      {children}
    </span>
  )
}

/** A radio group drawn as cards; arrow keys move between options. */
export function OptionCards({ options, value, onChange, disabled, label, columns }) {
  const refs = useRef([])
  const idx = Math.max(0, options.findIndex((o) => o.value === value))
  const move = (e, i) => {
    const d = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0
    if (!d) return
    e.preventDefault()
    const n = (i + d + options.length) % options.length
    if (!disabled) onChange(options[n].value)
    refs.current[n] && refs.current[n].focus()
  }
  return (
    <div class="option-cards" role="radiogroup" aria-label={label} style={columns ? { gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` } : null}>
      {options.map((o, i) => {
        const on = o.value === value
        const card = (
          <button type="button" role="radio" aria-checked={on ? 'true' : 'false'} tabIndex={i === idx ? 0 : -1}
            ref={(el) => { refs.current[i] = el }} class={'option-card' + (on ? ' selected' : '')} disabled={disabled}
            onClick={() => onChange(o.value)} onKeyDown={(e) => move(e, i)}>
            <span class="option-card-head">
              <span class="radio-dot" aria-hidden="true" />
              <span class="option-card-title">{o.label}</span>
              {o.badge}
            </span>
            {o.description ? <span class="option-card-desc">{o.description}</span> : null}
            {o.meta ? <span class="option-card-meta">{o.meta}</span> : null}
          </button>
        )
        // an info button sits beside the card, never inside it (a button may not hold a button)
        return o.info ? <div class="option-card-wrap">{card}{o.info}</div> : card
      })}
    </div>
  )
}

/** A compact segmented control (radio group). */
export function Segmented({ options, value, onChange, disabled, label, size }) {
  return (
    <div class={'segmented' + (size === 'sm' ? ' segmented-sm' : '')} role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button type="button" role="radio" aria-checked={o.value === value ? 'true' : 'false'} disabled={disabled}
          class={'seg' + (o.value === value ? ' on' : '')} title={o.title} onClick={() => onChange(o.value)}
          onKeyDown={(e) => {
            const i = options.findIndex((x) => x.value === value)
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault()
              const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length
              onChange(options[n].value)
              const sib = e.currentTarget.parentNode.children[n]
              if (sib) sib.focus()
            }
          }}>
          {o.icon ? <Icon name={o.icon} size={14} /> : null}{o.label}
          {o.count != null ? <span class="seg-count">{o.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

export function Chips({ options, values, onChange, disabled, label }) {
  const set = new Set(values || [])
  return (
    <div class="chips" role="group" aria-label={label}>
      {options.map((o) => {
        const on = set.has(o.value)
        return (
          <button type="button" class={'chip' + (on ? ' on' : '')} aria-pressed={on ? 'true' : 'false'} disabled={disabled}
            onClick={() => {
              const next = options.map((x) => x.value).filter((v) => (v === o.value ? !on : set.has(v)))
              onChange(next)
            }}>
            {on ? <Icon name="check" size={12} /> : null}{o.label}
          </button>
        )
      })}
    </div>
  )
}

/** A text input that reports on blur or Enter, so typing does not save every keystroke. */
export function TextInput({ value, onCommit, placeholder, disabled, id, multiline, ariaLabel, type = 'text', prefix, suffix, class: cls, ...rest }) {
  const [draft, setDraft] = useState(value == null ? '' : String(value))
  useEffect(() => { setDraft(value == null ? '' : String(value)) }, [value])
  const commit = () => { if (draft !== (value == null ? '' : String(value))) onCommit(draft) }
  const props = {
    id, value: draft, placeholder, disabled, 'aria-label': ariaLabel, class: 'input-el',
    onInput: (e) => setDraft(e.currentTarget.value), onBlur: commit,
    onKeyDown: (e) => { if (e.key === 'Enter' && !multiline) { e.currentTarget.blur() } if (e.key === 'Escape') { setDraft(value == null ? '' : String(value)) } },
    ...rest,
  }
  return (
    <div class={'input' + (disabled ? ' disabled' : '') + (multiline ? ' input-multi' : '') + ' ' + (cls || '')}>
      {prefix ? <span class="input-affix">{prefix}</span> : null}
      {multiline ? <textarea rows={3} {...props} /> : <input type={type} {...props} />}
      {suffix ? <span class="input-affix">{suffix}</span> : null}
    </div>
  )
}

export function Select({ value, options, onChange, disabled, id, placeholder, ariaLabel }) {
  return (
    <div class={'select' + (disabled ? ' disabled' : '')}>
      <select id={id} value={value == null ? '' : String(value)} disabled={disabled} aria-label={ariaLabel}
        onChange={(e) => onChange(e.currentTarget.value)}>
        <option value="">{placeholder || 'Not set'}</option>
        {options.map((o) => <option value={String(o.value)}>{o.label}</option>)}
      </select>
      <Icon name="chevron-down" size={16} class="select-caret" />
    </div>
  )
}

export function Tabs({ tabs, value, onChange, label }) {
  return (
    <div class="tabs" role="tablist" aria-label={label}>
      {tabs.map((t) => (
        <button type="button" role="tab" aria-selected={t.value === value ? 'true' : 'false'} class={'tab' + (t.value === value ? ' on' : '') + (t.muted ? ' tab-muted' : '')}
          tabIndex={t.value === value ? 0 : -1} onClick={() => onChange(t.value)}
          onKeyDown={(e) => {
            if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
            e.preventDefault()
            const i = tabs.findIndex((x) => x.value === value)
            const n = (i + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
            onChange(tabs[n].value)
            const sib = e.currentTarget.parentNode.children[n]
            if (sib) sib.focus()
          }}>
          {t.icon ? <Icon name={t.icon} size={15} /> : null}
          {t.label}
          {t.count != null ? <span class="tab-count">{t.count}</span> : null}
        </button>
      ))}
    </div>
  )
}

function useEscape(open, onClose) {
  useEffect(() => {
    if (!open) return undefined
    const f = (e) => { if (e.key === 'Escape') onClose() }
    document.addEventListener('keydown', f)
    return () => document.removeEventListener('keydown', f)
  }, [open, onClose])
}

function useFocusFirst(open, ref) {
  useEffect(() => {
    if (!open || !ref.current) return undefined
    const prev = document.activeElement
    const el = ref.current.querySelector('[data-autofocus]') || ref.current.querySelector('button, input, select, textarea, [tabindex]')
    if (el) el.focus()
    return () => { if (prev && prev.focus) prev.focus() }
  }, [open])
}

export function Drawer({ open, onClose, title, subtitle, children, footer, width }) {
  const ref = useRef(null)
  useEscape(open, onClose)
  useFocusFirst(open, ref)
  if (!open) return null
  return (
    <div class="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <aside class="drawer" role="dialog" aria-modal="true" aria-label={typeof title === 'string' ? title : 'Details'} ref={ref} style={width ? { width } : null}>
        <header class="drawer-head">
          <div class="drawer-titles">
            {subtitle ? <div class="drawer-sub">{subtitle}</div> : null}
            <h2 class="drawer-title">{title}</h2>
          </div>
          <Button variant="ghost" size="sm" icon="x" aria-label="Close" onClick={onClose} />
        </header>
        <div class="drawer-body">{children}</div>
        {footer ? <footer class="drawer-foot">{footer}</footer> : null}
      </aside>
    </div>
  )
}

let infoSeq = 0
/**
 * A quiet (i) button that opens a short popover: `info` is { title, lines, quiet?, reference } (logic.js
 * choiceInfo / componentInfo / variantInfo / SETTINGS_INFO). Keyboard: Enter/Space open, Escape closes
 * and returns focus; a click outside closes. Internal keys sit under a "Reference" fold.
 */
export function InfoButton({ info, label }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState(null)
  const btn = useRef(null)
  const pop = useRef(null)
  const id = useRef('info-' + (++infoSeq)).current
  const place = () => {
    const b = btn.current && btn.current.getBoundingClientRect()
    if (!b) return
    const w = Math.min(320, window.innerWidth - 16)
    const left = Math.max(8, Math.min(b.left + b.width / 2 - 24, window.innerWidth - w - 8))
    const below = b.bottom + 6
    const ph = pop.current ? pop.current.offsetHeight : 160
    const top = below + ph > window.innerHeight - 8 && b.top - ph - 6 > 8 ? b.top - ph - 6 : below
    setPos({ left, top, width: w })
  }
  useEffect(() => {
    if (!open) return undefined
    place()
    const raf = requestAnimationFrame(place)
    const onDoc = (e) => { if (pop.current && !pop.current.contains(e.target) && btn.current && !btn.current.contains(e.target)) setOpen(false) }
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); btn.current && btn.current.focus() } }
    document.addEventListener('mousedown', onDoc)
    document.addEventListener('keydown', onKey, true)
    window.addEventListener('scroll', place, true)
    window.addEventListener('resize', place)
    return () => {
      cancelAnimationFrame(raf)
      document.removeEventListener('mousedown', onDoc)
      document.removeEventListener('keydown', onKey, true)
      window.removeEventListener('scroll', place, true)
      window.removeEventListener('resize', place)
    }
  }, [open])
  if (!info) return null
  const name = label || info.title
  return (
    <span class="info">
      <button type="button" class={'info-btn' + (open ? ' on' : '')} ref={btn} aria-label={'About ' + name} aria-expanded={open ? 'true' : 'false'}
        aria-controls={id} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen(!open) }}>
        <Icon name="info" size={13} />
      </button>
      {open ? (
        <div class="info-pop" id={id} role="dialog" aria-label={name} ref={pop} onClick={(e) => e.stopPropagation()}
          style={pos ? { left: pos.left + 'px', top: pos.top + 'px', width: pos.width + 'px' } : { visibility: 'hidden' }}>
          <div class="info-title">{info.title}</div>
          {info.lines.map((l) => <p class="info-line">{l}</p>)}
          {info.quiet ? <p class="info-quiet">{info.quiet}</p> : null}
          {info.reference && info.reference.length ? (
            <details class="info-ref">
              <summary>Reference</summary>
              <dl>{info.reference.map(([k, v]) => <><dt>{k}</dt><dd>{v}</dd></>)}</dl>
            </details>
          ) : null}
        </div>
      ) : null}
    </span>
  )
}

export function Modal({ open, onClose, title, children, footer, width }) {
  const ref = useRef(null)
  useEscape(open, onClose)
  useFocusFirst(open, ref)
  if (!open) return null
  return (
    <div class="overlay overlay-center" onClick={(e) => { if (e.target === e.currentTarget) onClose() }}>
      <div class="modal" role="dialog" aria-modal="true" aria-label={title} ref={ref} style={width ? { width } : null}>
        <header class="modal-head">
          <h2 class="modal-title">{title}</h2>
          <Button variant="ghost" size="sm" icon="x" aria-label="Close" onClick={onClose} />
        </header>
        <div class="modal-body">{children}</div>
        {footer ? <footer class="modal-foot">{footer}</footer> : null}
      </div>
    </div>
  )
}

export function Callout({ tone = 'info', icon, title, children, action }) {
  return (
    <div class={'callout callout-' + tone} role={tone === 'error' ? 'alert' : undefined}>
      <Icon name={icon || (tone === 'warning' ? 'triangle-alert' : tone === 'error' ? 'circle-alert' : tone === 'success' ? 'circle-check' : 'info')} size={18} class="callout-icon" />
      <div class="callout-text">
        {title ? <div class="callout-title">{title}</div> : null}
        {children ? <div class="callout-body">{children}</div> : null}
      </div>
      {action ? <div class="callout-action">{action}</div> : null}
    </div>
  )
}

export function Spinner({ label }) {
  return <span class="spinner" role="status"><Icon name="loader-circle" class="spin" size={18} />{label ? <span>{label}</span> : null}</span>
}

export function Empty({ icon = 'search', title, children, action }) {
  return (
    <div class="empty">
      <span class="empty-icon"><Icon name={icon} size={22} /></span>
      <div class="empty-title">{title}</div>
      {children ? <div class="empty-body">{children}</div> : null}
      {action}
    </div>
  )
}

// ---- Toasts ----------------------------------------------------------------------------------------
let toastSeq = 0
const toastListeners = new Set()
let toastList = []
export function toast(text, tone = 'error') {
  const id = ++toastSeq
  toastList = toastList.concat([{ id, text, tone }])
  toastListeners.forEach((f) => f(toastList))
  setTimeout(() => dismissToast(id), tone === 'error' ? 8000 : 4000)
}
export function dismissToast(id) {
  toastList = toastList.filter((t) => t.id !== id)
  toastListeners.forEach((f) => f(toastList))
}
export function Toasts() {
  const [list, setList] = useState(toastList)
  useEffect(() => { toastListeners.add(setList); return () => toastListeners.delete(setList) }, [])
  return (
    <div class="toasts" aria-live="polite">
      {list.map((t) => (
        <div class={'toast toast-' + t.tone} key={t.id}>
          <Icon name={t.tone === 'error' ? 'circle-alert' : 'circle-check'} size={18} />
          <span>{t.text}</span>
          <button type="button" class="toast-x" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><Icon name="x" size={14} /></button>
        </div>
      ))}
    </div>
  )
}

export function formatDate(iso) {
  if (!iso) return ''
  const day = String(iso).match(/^(\d{4})-(\d{2})-(\d{2})$/)
  const d = day ? new Date(Number(day[1]), Number(day[2]) - 1, Number(day[3])) : new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}

export { Fragment }

/** A small muted line under a page's title: the viewer's role here, and the library version (what a build records). */
export function PageMeta({ ctx }) {
  return (
    <div class="page-meta">
      <span title={ctx.isEditor ? 'You can change the library and programs.' : 'You can read everything and try settings; only editors save them.'}>
        <Icon name={ctx.isEditor ? 'pencil' : 'eye'} size={12} />{ctx.isEditor ? 'You can edit' : 'Read only'}
      </span>
      {ctx.libraryVersion ? <span class="page-meta-sep" aria-hidden="true">·</span> : null}
      {ctx.libraryVersion ? <span title="The library version a build records">Library {ctx.libraryVersion}</span> : null}
    </div>
  )
}
