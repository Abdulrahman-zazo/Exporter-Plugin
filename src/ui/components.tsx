// Small, Figma-styled form controls.
import type { ComponentChildren } from 'preact'
import { useEffect, useState } from 'preact/hooks'

export interface Option<T> {
  value: T
  label: string
}

export function Segmented<T extends string | number>(props: {
  value: T
  options: Option<T>[]
  onChange: (v: T) => void
  label?: string
}) {
  return (
    <div class="segmented" role="radiogroup" aria-label={props.label}>
      {props.options.map((o) => (
        <button
          type="button"
          role="radio"
          aria-checked={o.value === props.value}
          class={o.value === props.value ? 'on' : ''}
          onClick={() => props.onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

export function Field(props: { label: string; children: ComponentChildren; hint?: string }) {
  return (
    <div class="field">
      <span class="field-label">{props.label}</span>
      <div class="field-control">
        {props.children}
        {props.hint && <div class="hint">{props.hint}</div>}
      </div>
    </div>
  )
}

export function Select<T extends string | number>(props: { value: T; options: Option<T>[]; onChange: (v: T) => void; label?: string }) {
  return (
    <select
      class="select"
      aria-label={props.label}
      value={String(props.value)}
      onChange={(e) => {
        const raw = (e.currentTarget as HTMLSelectElement).value
        const hit = props.options.find((o) => String(o.value) === raw)
        if (hit) props.onChange(hit.value)
      }}
    >
      {props.options.map((o) => (
        <option value={String(o.value)}>{o.label}</option>
      ))}
    </select>
  )
}

/** Number input that commits on blur / Enter and clamps to [min, max]. */
export function NumberInput(props: {
  value: number | null
  placeholder?: number
  min: number
  max: number
  step?: number
  suffix?: string
  onChange: (v: number | null) => void
  label?: string
  small?: boolean
}) {
  const [text, setText] = useState(props.value === null ? '' : String(props.value))
  useEffect(() => setText(props.value === null ? '' : String(props.value)), [props.value])
  const commit = () => {
    if (text.trim() === '' && props.placeholder !== undefined) {
      props.onChange(null)
      return
    }
    const n = Number(text)
    if (!Number.isFinite(n)) {
      setText(props.value === null ? '' : String(props.value))
      return
    }
    const step = props.step ?? 1
    const v = Math.min(props.max, Math.max(props.min, Math.round(n / step) * step))
    setText(String(v))
    props.onChange(v)
  }
  return (
    <span class={'number' + (props.small ? ' small' : '')}>
      <input
        type="text"
        inputMode="numeric"
        aria-label={props.label}
        value={text}
        placeholder={props.placeholder !== undefined ? String(props.placeholder) : undefined}
        onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur()
        }}
      />
      {props.suffix && <span class="suffix">{props.suffix}</span>}
    </span>
  )
}

export function Slider(props: { value: number; min: number; max: number; onChange: (v: number) => void; label?: string; disabled?: boolean }) {
  const [v, setV] = useState(props.value)
  useEffect(() => setV(props.value), [props.value])
  return (
    <span class={'slider' + (props.disabled ? ' disabled' : '')}>
      <input
        type="range"
        aria-label={props.label}
        min={props.min}
        max={props.max}
        value={v}
        disabled={props.disabled}
        onInput={(e) => setV(Number((e.currentTarget as HTMLInputElement).value))}
        onChange={(e) => props.onChange(Number((e.currentTarget as HTMLInputElement).value))}
      />
      <span class="slider-value">{v}</span>
    </span>
  )
}

export function Switch(props: { checked: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <label class="switch">
      <input type="checkbox" checked={props.checked} onChange={(e) => props.onChange((e.currentTarget as HTMLInputElement).checked)} />
      <span class="track" aria-hidden="true" />
      <span>{props.label}</span>
    </label>
  )
}

export function ColorInput(props: { value: string; onChange: (v: string) => void; label?: string }) {
  const [text, setText] = useState(props.value.replace('#', '').toUpperCase())
  useEffect(() => setText(props.value.replace('#', '').toUpperCase()), [props.value])
  const commit = () => {
    const hex = text.trim().replace(/^#/, '')
    const full = /^[0-9a-f]{3}$/i.test(hex) ? hex.replace(/./g, (c) => c + c) : hex
    if (/^[0-9a-f]{6}$/i.test(full)) props.onChange('#' + full.toLowerCase())
    else setText(props.value.replace('#', '').toUpperCase())
  }
  return (
    <span class="color">
      <input
        type="color"
        aria-label={props.label}
        value={props.value}
        onChange={(e) => props.onChange((e.currentTarget as HTMLInputElement).value)}
      />
      <input
        type="text"
        class="hex"
        aria-label={props.label}
        value={text}
        maxLength={7}
        onInput={(e) => setText((e.currentTarget as HTMLInputElement).value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.currentTarget as HTMLInputElement).blur()
        }}
      />
    </span>
  )
}

export function Disclosure(props: { title: string; open: boolean; onToggle: () => void; children: ComponentChildren }) {
  return (
    <div class={'disclosure' + (props.open ? ' open' : '')}>
      <button type="button" class="disclosure-head" aria-expanded={props.open} onClick={props.onToggle}>
        <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true">
          <path d="M2 1l4 3-4 3z" fill="currentColor" />
        </svg>
        {props.title}
      </button>
      {props.open && <div class="disclosure-body">{props.children}</div>}
    </div>
  )
}

export function Notice(props: { kind: 'info' | 'warning' | 'error'; children: ComponentChildren }) {
  return (
    <div class={'notice ' + props.kind} role={props.kind === 'error' ? 'alert' : 'status'}>
      {props.children}
    </div>
  )
}
