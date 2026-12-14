// Option panels for the three tabs.
import { ColorInput, Disclosure, Field, NumberInput, Segmented, Select, Slider, Switch } from './components'
import type { Option } from './components'
import type { Translate } from './i18n'
import { COLOR_OPTIONS, FPS_OPTIONS, GIF_PRESETS, LOOP_OPTIONS, PDF_SCALES, SCALES } from './settings'
import type { GifPreset, Settings } from './settings'

export type Update = <K extends 'anim' | 'gif' | 'webp' | 'pdf'>(key: K, patch: Partial<Settings[K]>) => void

interface PanelProps {
  t: Translate
  s: Settings
  update: Update
}

const scaleOptions = (values: number[]): Option<number>[] => values.map((v) => ({ value: v, label: `${v}×` }))

function loopOptions(t: Translate): Option<number>[] {
  return LOOP_OPTIONS.map((n) => ({
    value: n,
    label: n === 0 ? t('loopForever') : n === 1 ? t('loopOnce') : t('loopTimes', { n }),
  }))
}

function sourceOptions(t: Translate): Option<Settings['anim']['source']>[] {
  return [
    { value: 'sequence', label: t('sourceSequence') },
    { value: 'animation', label: t('sourceAnimation') },
  ]
}

/** Source, timing and loop: shared by GIF and animated WebP. */
function AnimTiming({ t, s, update, showEngine }: PanelProps & { showEngine: boolean }) {
  const a = s.anim
  return (
    <>
      <Field label={t('source')}>
        <Segmented label={t('source')} value={a.source} options={sourceOptions(t)} onChange={(source) => update('anim', { source })} />
      </Field>
      {a.source === 'sequence' ? (
        <Field label={t('delay')}>
          <NumberInput label={t('delay')} value={a.delay} min={20} max={60000} step={10} suffix="ms" onChange={(v) => v !== null && update('anim', { delay: v })} />
        </Field>
      ) : (
        <>
          <Field label={t('fps')}>
            <Select label={t('fps')} value={a.fps} options={FPS_OPTIONS.map((f) => ({ value: f, label: `${f} fps` }))} onChange={(fps) => update('anim', { fps })} />
          </Field>
          {showEngine && (
            <Field label={t('engine')} hint={s.gif.engine === 'hq' ? t('engineHint') : undefined}>
              <Segmented
                label={t('engine')}
                value={s.gif.engine}
                options={[
                  { value: 'hq', label: t('engineHq') },
                  { value: 'fast', label: t('engineFast') },
                ]}
                onChange={(engine) => update('gif', { engine })}
              />
            </Field>
          )}
        </>
      )}
      <Field label={t('loop')}>
        <Select label={t('loop')} value={a.loop} options={loopOptions(t)} onChange={(loop) => update('anim', { loop })} />
      </Field>
    </>
  )
}

export function GifPanel(props: PanelProps & { advancedOpen: boolean; toggleAdvanced: () => void }) {
  const { t, s, update } = props
  const g = s.gif
  const native = s.anim.source === 'animation' && g.engine === 'fast'
  const presets: Option<GifPreset>[] = [
    { value: 'best', label: t('presetBest') },
    { value: 'balanced', label: t('presetBalanced') },
    { value: 'small', label: t('presetSmall') },
  ]
  if (g.preset === 'custom') presets.push({ value: 'custom', label: t('presetCustom') })
  return (
    <section class="section">
      <AnimTiming t={t} s={s} update={update} showEngine />
      <Field label={t('scale')}>
        <Segmented label={t('scale')} value={g.scale} options={scaleOptions(SCALES)} onChange={(scale) => update('gif', { scale })} />
      </Field>
      {s.anim.source === 'sequence' && (
        <Field label={t('background')}>
          <div class="inline">
            <Segmented
              label={t('background')}
              value={g.background}
              options={[
                { value: 'color', label: t('bgColor') },
                { value: 'transparent', label: t('bgTransparent') },
              ]}
              onChange={(background) => update('gif', { background })}
            />
            {g.background === 'color' && <ColorInput label={t('bgColor')} value={g.bgColor} onChange={(bgColor) => update('gif', { bgColor })} />}
          </div>
        </Field>
      )}
      {!native && (
        <>
          <Field label={t('quality')}>
            <Segmented
              label={t('quality')}
              value={g.preset}
              options={presets}
              onChange={(preset) => {
                if (preset !== 'custom') update('gif', { preset, ...GIF_PRESETS[preset] })
              }}
            />
          </Field>
          <Disclosure title={t('advanced')} open={props.advancedOpen} onToggle={props.toggleAdvanced}>
            <Field label={t('colors')}>
              <Select
                label={t('colors')}
                value={g.colors}
                options={COLOR_OPTIONS.map((c) => ({ value: c, label: String(c) }))}
                onChange={(colors) => update('gif', { colors, preset: 'custom' })}
              />
            </Field>
            <Field label={t('palette')}>
              <Segmented
                label={t('palette')}
                value={g.palette}
                options={[
                  { value: 'frame', label: t('paletteFrame') },
                  { value: 'global', label: t('paletteGlobal') },
                ]}
                onChange={(palette) => update('gif', { palette, preset: 'custom' })}
              />
            </Field>
            <Field label={t('dither')}>
              <Segmented
                label={t('dither')}
                value={g.dither}
                options={[
                  { value: 'fs', label: t('ditherFs') },
                  { value: 'ordered', label: t('ditherOrdered') },
                  { value: 'none', label: t('ditherNone') },
                ]}
                onChange={(dither) => update('gif', { dither, preset: 'custom' })}
              />
            </Field>
          </Disclosure>
        </>
      )}
    </section>
  )
}

export function WebpPanel({ t, s, update }: PanelProps) {
  const w = s.webp
  return (
    <section class="section">
      <Field label={t('mode')}>
        <Segmented
          label={t('mode')}
          value={w.mode}
          options={[
            { value: 'images', label: t('webpImages') },
            { value: 'animated', label: t('webpAnimated') },
          ]}
          onChange={(mode) => update('webp', { mode })}
        />
      </Field>
      {w.mode === 'animated' && <AnimTiming t={t} s={s} update={update} showEngine={false} />}
      <Field label={t('scale')}>
        <Segmented label={t('scale')} value={w.scale} options={scaleOptions(SCALES)} onChange={(scale) => update('webp', { scale })} />
      </Field>
      <Field label={t('quality')}>
        <div class="stack">
          <Slider label={t('quality')} value={w.quality} min={1} max={100} disabled={w.lossless} onChange={(quality) => update('webp', { quality })} />
          <Switch label={t('lossless')} checked={w.lossless} onChange={(lossless) => update('webp', { lossless })} />
        </div>
      </Field>
    </section>
  )
}

export function PdfPanel({ t, s, update, pdfName, setPdfName, fileName }: PanelProps & { pdfName: string; setPdfName: (v: string) => void; fileName: string }) {
  const p = s.pdf
  return (
    <section class="section">
      <Field label={t('pdfOutput')}>
        <Segmented
          label={t('pdfOutput')}
          value={p.output}
          options={[
            { value: 'one', label: t('pdfOne') },
            { value: 'separate', label: t('pdfSeparate') },
          ]}
          onChange={(output) => update('pdf', { output })}
        />
      </Field>
      <Field label={t('pdfType')} hint={p.mode === 'vector' ? t('pdfVectorHint') : t('pdfCompressedHint')}>
        <Segmented
          label={t('pdfType')}
          value={p.mode}
          options={[
            { value: 'vector', label: t('pdfVector') },
            { value: 'compressed', label: t('pdfCompressed') },
          ]}
          onChange={(mode) => update('pdf', { mode })}
        />
      </Field>
      {p.mode === 'compressed' && (
        <>
          <Field label={t('scale')}>
            <Segmented label={t('scale')} value={p.scale} options={scaleOptions(PDF_SCALES)} onChange={(scale) => update('pdf', { scale })} />
          </Field>
          <Field label={t('imageQuality')}>
            <Slider label={t('imageQuality')} value={p.quality} min={40} max={100} onChange={(quality) => update('pdf', { quality })} />
          </Field>
        </>
      )}
      {p.output === 'one' && (
        <Field label={t('fileName')}>
          <span class="text">
            <input
              type="text"
              value={pdfName}
              placeholder={fileName}
              onInput={(e) => setPdfName((e.currentTarget as HTMLInputElement).value)}
            />
            <span class="suffix">.pdf</span>
          </span>
        </Field>
      )}
    </section>
  )
}
