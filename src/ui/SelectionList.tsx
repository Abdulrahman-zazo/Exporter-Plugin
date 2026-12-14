// The list of layers (or animated frames) that will be exported, with ordering controls.
import type { SortMode } from '../shared/ordering'
import { NumberInput, Select } from './components'
import type { Translate } from './i18n'

export interface ListItem {
  id: string
  name: string
  meta: string
}

interface Props {
  t: Translate
  items: ListItem[]
  thumbs: Record<string, string>
  /** Omit to hide ordering controls (order does not matter). */
  sort?: { mode: SortMode; onSort: (m: SortMode) => void; onMove: (index: number, delta: -1 | 1) => void }
  delays?: { values: Record<string, number>; fallback: number; onChange: (id: string, v: number | null) => void }
  empty: { title: string; hint: string }
  truncated: boolean
}

const ArrowUp = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <path d="M5 2l4 5H1z" fill="currentColor" />
  </svg>
)
const ArrowDown = () => (
  <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
    <path d="M5 8L1 3h8z" fill="currentColor" />
  </svg>
)

export function SelectionList({ t, items, thumbs, sort, delays, empty, truncated }: Props) {
  const sortOptions: { value: SortMode; label: string }[] = [
    { value: 'ltr', label: t('sortLtr') },
    { value: 'rtl', label: t('sortRtl') },
    { value: 'layer', label: t('sortLayer') },
    { value: 'name', label: t('sortName') },
  ]
  if (sort?.mode === 'custom') sortOptions.push({ value: 'custom', label: t('sortCustom') })

  return (
    <section class="section">
      <div class="section-head">
        <span class="section-title">
          {t('selection')}
          {items.length > 0 && <span class="count">{items.length}</span>}
        </span>
        {sort && items.length > 1 && (
          <Select label={t('order')} value={sort.mode} options={sortOptions} onChange={sort.onSort} />
        )}
      </div>
      {items.length === 0 ? (
        <div class="empty">
          <svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true">
            <rect x="4.5" y="4.5" width="19" height="19" rx="2" fill="none" stroke="currentColor" stroke-dasharray="3 2" />
            <path d="M14 10v8M10 14h8" stroke="currentColor" stroke-linecap="round" />
          </svg>
          <strong>{empty.title}</strong>
          <span>{empty.hint}</span>
        </div>
      ) : (
        <ul class="list">
          {items.map((item, i) => (
            <li class="row" key={item.id}>
              <span class="thumb">{thumbs[item.id] ? <img src={thumbs[item.id]} alt="" /> : null}</span>
              <span class="row-text">
                <span class="row-name" title={item.name}>
                  {item.name}
                </span>
                <span class="row-meta">{item.meta}</span>
              </span>
              {delays && (
                <NumberInput
                  small
                  label={t('frameDelay')}
                  value={delays.values[item.id] ?? null}
                  placeholder={delays.fallback}
                  min={20}
                  max={60000}
                  step={10}
                  suffix="ms"
                  onChange={(v) => delays.onChange(item.id, v)}
                />
              )}
              {sort && items.length > 1 && (
                <span class="row-move">
                  <button type="button" class="icon" title={t('moveUp')} aria-label={t('moveUp')} disabled={i === 0} onClick={() => sort.onMove(i, -1)}>
                    <ArrowUp />
                  </button>
                  <button
                    type="button"
                    class="icon"
                    title={t('moveDown')}
                    aria-label={t('moveDown')}
                    disabled={i === items.length - 1}
                    onClick={() => sort.onMove(i, 1)}
                  >
                    <ArrowDown />
                  </button>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
      {truncated && <div class="hint">{t('truncated')}</div>}
    </section>
  )
}
