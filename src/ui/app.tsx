import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { AnimInfo, NodeInfo, SelectionMessage } from '../shared/messages'
import { mergeCustomOrder, sortNodes } from '../shared/ordering'
import type { SortMode } from '../shared/ordering'
import logo from './assets/logo.png'
import { onSelection, request, requestBytes, SandboxError, send } from './bridge'
import { Notice } from './components'
import { Cancelled, planExport, runExport } from './exporters'
import type { ExportInput, Job, Outcome } from './exporters'
import { translator } from './i18n'
import type { StringKey, Translate } from './i18n'
import { DEFAULT_SETTINGS, parseSettings } from './settings'
import type { Settings, Tab } from './settings'
import { SelectionList } from './SelectionList'
import type { ListItem } from './SelectionList'
import { GifPanel, PdfPanel, WebpPanel } from './tabs'
import type { Update } from './tabs'
import { saveBlob } from './util/download'
import { bytesToBlob, formatBytes, supportsWebpEncoding } from './util/image'

type JobView =
  | { kind: 'idle'; message?: string }
  | { kind: 'running'; label: string; fraction: number | null }
  | { kind: 'done'; outcome: Outcome; previewUrl: string | null; notices: StringKey[] }
  | { kind: 'error'; message: string; notices: StringKey[] }

const THUMB_LIMIT = 40
const thumbCache = new Map<string, string>()

function uniqueAnims(nodes: NodeInfo[]): AnimInfo[] {
  const seen = new Set<string>()
  const out: AnimInfo[] = []
  for (const n of nodes) {
    if (n.anim && !seen.has(n.anim.frameId)) {
      seen.add(n.anim.frameId)
      out.push(n.anim)
    }
  }
  return out
}

function errorMessage(e: unknown, t: Translate): string {
  if (e instanceof SandboxError) {
    if (e.code === 'not-found') return t('errNotFound')
    if (e.code === 'no-animation') return t('errNoAnimation')
    if (e.code === 'unsupported') return t('errUnsupported')
  }
  return t('errFailed', { msg: e instanceof Error ? e.message : String(e) })
}

const size = (w: number, h: number) => `${Math.round(w)} × ${Math.round(h)}`

export function App() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS)
  const [loaded, setLoaded] = useState(false)
  const [selection, setSelection] = useState<SelectionMessage | null>(null)
  const [customOrder, setCustomOrder] = useState<string[] | null>(null)
  const [delays, setDelays] = useState<Record<string, number>>({})
  const [pdfName, setPdfName] = useState('')
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [thumbs, setThumbs] = useState<Record<string, string>>({})
  const [job, setJob] = useState<JobView>({ kind: 'idle' })
  const cancelled = useRef(false)
  const webp = useMemo(supportsWebpEncoding, [])

  const t = useMemo(() => translator(settings.lang), [settings.lang])
  const busy = job.kind === 'running'

  // Start-up: settings + first selection.
  useEffect(() => {
    const off = onSelection(setSelection)
    send({ type: 'ui-ready' })
    request({ type: 'load-settings' })
      .then((r) => setSettings(parseSettings(r.settings)))
      .catch(() => undefined)
      .finally(() => setLoaded(true))
    return off
  }, [])

  // Persist settings (debounced) once the stored ones have been read.
  useEffect(() => {
    if (!loaded) return
    const timer = setTimeout(() => send({ type: 'save-settings', settings }), 300)
    return () => clearTimeout(timer)
  }, [settings, loaded])

  useEffect(() => {
    document.documentElement.lang = settings.lang
    document.documentElement.dir = settings.lang === 'ar' ? 'rtl' : 'ltr'
  }, [settings.lang])

  const update: Update = (key, patch) => setSettings((s) => ({ ...s, [key]: { ...s[key], ...patch } }))
  const setTab = (tab: Tab) => {
    setSettings((s) => ({ ...s, tab }))
    if (!busy) setJob({ kind: 'idle' })
  }

  // ---- ordering ----
  const nodes = selection?.nodes ?? []
  const autoOrdered = useMemo(() => sortNodes(nodes, settings.sort), [nodes, settings.sort])
  const ordered = useMemo(() => {
    if (!customOrder) return autoOrdered
    const byId = new Map(nodes.map((n) => [n.id, n]))
    return mergeCustomOrder(
      customOrder,
      autoOrdered.map((n) => n.id),
    ).map((id) => byId.get(id) as NodeInfo)
  }, [autoOrdered, customOrder, nodes])
  const anims = useMemo(() => uniqueAnims(ordered), [ordered])
  const sortMode: SortMode = customOrder ? 'custom' : settings.sort

  const onSort = (mode: SortMode) => {
    if (mode === 'custom') return
    setCustomOrder(null)
    setSettings((s) => ({ ...s, sort: mode }))
  }
  const onMove = (index: number, delta: -1 | 1) => {
    const ids = ordered.map((n) => n.id)
    const j = index + delta
    if (j < 0 || j >= ids.length) return
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    setCustomOrder(ids)
  }

  // ---- what the list shows ----
  const animMode = (settings.tab === 'gif' || (settings.tab === 'webp' && settings.webp.mode === 'animated')) && settings.anim.source === 'animation'
  const sequenceMode = (settings.tab === 'gif' || (settings.tab === 'webp' && settings.webp.mode === 'animated')) && settings.anim.source === 'sequence'
  const items: ListItem[] = animMode
    ? anims.map((a) => ({ id: a.frameId, name: a.frameName, meta: `${size(a.width, a.height)} · ${t('summaryDuration', { s: a.duration.toFixed(1) })}` }))
    : ordered.map((n) => ({ id: n.id, name: n.name, meta: size(n.width, n.height) }))

  // ---- thumbnails ----
  const thumbIds = items
    .slice(0, THUMB_LIMIT)
    .map((i) => i.id)
    .join(',')
  useEffect(() => {
    let alive = true
    const timer = setTimeout(async () => {
      for (const id of thumbIds.split(',').filter(Boolean)) {
        if (!alive) return
        try {
          const bytes = await requestBytes({ type: 'export-image', nodeId: id, constraint: { type: 'HEIGHT', value: 64 } })
          const old = thumbCache.get(id)
          thumbCache.set(id, URL.createObjectURL(bytesToBlob(bytes, 'image/png')))
          if (old) setTimeout(() => URL.revokeObjectURL(old), 1000)
          if (alive) setThumbs(Object.fromEntries(thumbCache))
        } catch {
          // A missing thumbnail is not worth an error message.
        }
      }
    }, 150)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [thumbIds, selection])

  // ---- export ----
  const fileName = selection?.fileName || 'Untitled'
  const input: ExportInput = { settings, nodes: ordered, anims, delays, fileName, pdfName }
  const plan = planExport(input, t, { webp, motion: selection?.motionSupported ?? true })

  const start = async () => {
    if (busy || plan.error) return
    if (job.kind === 'done' && job.previewUrl) URL.revokeObjectURL(job.previewUrl)
    cancelled.current = false
    const notices: StringKey[] = []
    const api: Job = {
      t,
      progress: (label, fraction) => setJob({ kind: 'running', label, fraction }),
      notice: (key) => {
        if (!notices.includes(key)) notices.push(key)
      },
      isCancelled: () => cancelled.current,
    }
    setJob({ kind: 'running', label: '', fraction: 0 })
    try {
      const outcome = await runExport(input, api)
      const previewUrl = outcome.previewable ? URL.createObjectURL(outcome.saved.blob) : null
      setJob({ kind: 'done', outcome, previewUrl, notices })
    } catch (e) {
      if (e instanceof Cancelled) setJob({ kind: 'idle', message: t('cancelled') })
      else {
        console.error(e)
        setJob({ kind: 'error', message: errorMessage(e, t), notices })
      }
    }
  }

  const exportLabel = settings.tab === 'gif' ? t('exportGif') : settings.tab === 'webp' ? t('exportWebp') : t('exportPdf')
  const empty = animMode ? { title: t('emptyAnimTitle'), hint: t('emptyAnimHint') } : { title: t('emptyTitle'), hint: t('emptyHint') }
  const tabs: { id: Tab; label: string }[] = [
    { id: 'gif', label: 'GIF' },
    { id: 'webp', label: 'WebP' },
    { id: 'pdf', label: 'PDF' },
  ]

  return (
    <div class="app">
      <header class="header">
        <img class="logo" src={logo} alt="" />
        <span class="title">Trend Export</span>
        <button
          type="button"
          class="lang"
          disabled={busy}
          onClick={() => setSettings((s) => ({ ...s, lang: s.lang === 'en' ? 'ar' : 'en' }))}
        >
          {t('langToggle')}
        </button>
      </header>

      <nav class="tabs" role="tablist">
        {tabs.map((tab) => (
          <button
            type="button"
            role="tab"
            aria-selected={settings.tab === tab.id}
            class={settings.tab === tab.id ? 'on' : ''}
            disabled={busy}
            onClick={() => setTab(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      <main class="content">
        <fieldset disabled={busy}>
          <SelectionList
            t={t}
            items={items}
            thumbs={thumbs}
            empty={empty}
            truncated={selection?.truncated ?? false}
            sort={animMode || (settings.tab === 'webp' && settings.webp.mode === 'images') ? undefined : { mode: sortMode, onSort, onMove }}
            delays={
              sequenceMode
                ? {
                    values: delays,
                    fallback: settings.anim.delay,
                    onChange: (id, v) =>
                      setDelays((d) => {
                        const next = { ...d }
                        if (v === null) delete next[id]
                        else next[id] = v
                        return next
                      }),
                  }
                : undefined
            }
          />
          {settings.tab === 'gif' && (
            <GifPanel t={t} s={settings} update={update} advancedOpen={advancedOpen} toggleAdvanced={() => setAdvancedOpen((o) => !o)} />
          )}
          {settings.tab === 'webp' && <WebpPanel t={t} s={settings} update={update} />}
          {settings.tab === 'pdf' && <PdfPanel t={t} s={settings} update={update} pdfName={pdfName} setPdfName={setPdfName} fileName={fileName} />}
        </fieldset>
      </main>

      <footer class="footer">
        {job.kind === 'done' && (
          <ResultCard t={t} outcome={job.outcome} previewUrl={job.previewUrl} />
        )}
        {(job.kind === 'done' || job.kind === 'error') &&
          job.notices.map((k) => (
            <Notice kind="info" key={k}>
              {t(k)}
            </Notice>
          ))}
        {job.kind === 'error' && <Notice kind="error">{job.message}</Notice>}
        {job.kind === 'idle' && job.message && <Notice kind="info">{job.message}</Notice>}
        {!busy && plan.warning && <Notice kind="warning">{plan.warning}</Notice>}

        {job.kind === 'running' ? (
          <div class="progress" aria-live="polite">
            <div class={'bar' + (job.fraction === null ? ' indeterminate' : '')}>
              <div class="fill" style={{ width: `${Math.round((job.fraction ?? 0.3) * 100)}%` }} />
            </div>
            <div class="footer-row">
              <span class="summary">{job.label}</span>
              <button type="button" class="secondary" onClick={() => (cancelled.current = true)}>
                {t('cancel')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div class={'summary' + (plan.error ? ' reason' : '')}>
              {plan.error ??
                plan.summary.map((part, i) => (
                  <>
                    {i > 0 && '  ·  '}
                    <bdi>{part}</bdi>
                  </>
                ))}
            </div>
            <button type="button" class="primary" disabled={!!plan.error} onClick={start}>
              {exportLabel}
            </button>
          </>
        )}
        <p class="credit" dir="ltr">
          Developed by Abdulrahman zazo
        </p>
      </footer>
    </div>
  )
}

function ResultCard({ t, outcome, previewUrl }: { t: Translate; outcome: Outcome; previewUrl: string | null }) {
  const total = outcome.files.reduce((s, f) => s + f.blob.size, 0)
  return (
    <div class="result">
      {previewUrl && (
        <span class="preview">
          <img src={previewUrl} alt="" />
        </span>
      )}
      <div class="result-text">
        <span class="result-title">
          <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
            <path d="M2.5 6.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          {t('saved')}
        </span>
        <span class="result-name" title={outcome.saved.name}>
          {outcome.saved.name}
        </span>
        <span class="result-meta">
          {outcome.files.length > 1 ? (
            <>
              <bdi>{t('summaryFiles', { n: outcome.files.length })}</bdi> · {t('total')} <bdi>{formatBytes(total)}</bdi>
            </>
          ) : (
            <bdi>{formatBytes(outcome.saved.blob.size)}</bdi>
          )}
        </span>
      </div>
      <button type="button" class="link" onClick={() => saveBlob(outcome.saved.blob, outcome.saved.name)}>
        {t('saveAgain')}
      </button>
    </div>
  )
}
