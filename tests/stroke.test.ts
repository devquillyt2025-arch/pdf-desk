import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { markBold, strokeRatio } from '../src/ocr/stroke.ts'
import type { TextRun } from '../src/engine/types.ts'

/** A row of vertical strokes (like the stems of "llll") on paper: `ref` rows of letter, `tail` extra rows below. */
function stems(ref: number, stroke: number, opts: { tail?: number; paper?: number; ink?: number; gap?: number } = {}) {
  const { tail = 0, paper = 245, ink = 25, gap = 7 } = opts
  const h = ref + tail
  const w = 12 * (Math.ceil(stroke) + gap)
  const lum = new Float32Array(w * h).fill(paper)
  for (let n = 0; n < 12; n++) {
    const x0 = n * (Math.ceil(stroke) + gap) + 2
    for (let y = 0; y < h; y++) {
      // a whole-pixel part and a soft edge, like a scan
      for (let x = 0; x < Math.floor(stroke); x++) lum[y * w + x0 + x] = ink
      const frac = stroke - Math.floor(stroke)
      if (frac > 0) lum[y * w + x0 + Math.floor(stroke)] = paper - (paper - ink) * frac
    }
  }
  return { lum, w, h }
}

describe('stroke weight of scanned lettering', () => {
  test('reads the pen width as a fraction of the letter height', () => {
    const { lum, w, h } = stems(30, 3)
    const r = strokeRatio(lum, w, h)
    assert.ok(Math.abs(r - 0.1) < 0.02, `3px strokes on 30px letters ≈ 0.10, got ${r}`)
  })

  test('a bold line reads clearly heavier than a plain one at any size', () => {
    for (const ref of [16, 24, 40, 80]) {
      const plain = stems(ref, ref * 0.1)
      const bold = stems(ref, ref * 0.19)
      const a = strokeRatio(plain.lum, plain.w, plain.h)
      const b = strokeRatio(bold.lum, bold.w, bold.h)
      assert.ok(b > a * 1.5, `letters ${ref}px: bold ${b.toFixed(3)} vs plain ${a.toFixed(3)}`)
    }
  })

  test('the tails of g, y, p do not make a line look lighter', () => {
    const tailed = stems(30, 3, { tail: 12 })
    const plain = stems(30, 3)
    const a = strokeRatio(tailed.lum, tailed.w, tailed.h, 30)
    const b = strokeRatio(plain.lum, plain.w, plain.h)
    assert.ok(Math.abs(a - b) < 0.01, `${a} vs ${b}`)
    // measured against the whole box it would read lighter — that is what `ref` is for
    assert.ok(strokeRatio(tailed.lum, tailed.w, tailed.h) < a)
  })

  test('cannot tell on faint, tiny or empty boxes: 0, never a guess', () => {
    const faint = stems(30, 3, { paper: 200, ink: 160 })
    assert.equal(strokeRatio(faint.lum, faint.w, faint.h), 0, 'no contrast')
    const tiny = stems(8, 1)
    assert.equal(strokeRatio(tiny.lum, tiny.w, tiny.h), 0, 'letters under 12px')
    assert.equal(strokeRatio(new Float32Array(30 * 30).fill(250), 30, 30), 0, 'blank paper')
    assert.equal(strokeRatio(new Float32Array(0), 0, 0), 0)
  })

  test('works the same on a dark-on-light photocopy and a grey scan', () => {
    const photocopy = stems(30, 4, { paper: 255, ink: 0 })
    const grey = stems(30, 4, { paper: 210, ink: 70 })
    const a = strokeRatio(photocopy.lum, photocopy.w, photocopy.h)
    const b = strokeRatio(grey.lum, grey.w, grey.h)
    assert.ok(Math.abs(a - b) < 0.02, `${a} vs ${b}`)
  })
})

const run = (id: string): TextRun =>
  ({ id, page: 0, source: 'ocr', text: id, rect: [0, 0, 1, 1], x: 0, baseline: 1, xs: [], size: 10, fontName: 'scan', style: { family: 'sans', bold: false, italic: false, size: 10, color: [0, 0, 0] }, hidden: false }) as TextRun

describe('which scanned lines are bold', () => {
  test('only the lines clearly heavier than the page’s usual ones', () => {
    const runs = ['a', 'b', 'c', 'd', 'e', 'f'].map(run)
    markBold(runs, [0.1, 0.103, 0.099, 0.101, 0.16, 0.185])
    assert.deepEqual(runs.map((r) => r.style.bold), [false, false, false, false, true, true])
  })

  test('a blurrier scan is judged against its own blur: all lines read heavier, none become bold', () => {
    const runs = ['a', 'b', 'c', 'd', 'e'].map(run)
    markBold(runs, [0.13, 0.135, 0.128, 0.132, 0.133])
    assert.ok(runs.every((r) => !r.style.bold))
  })

  test('the same bold line is still found on a blurrier scan', () => {
    const runs = ['a', 'b', 'c', 'd', 'e'].map(run)
    markBold(runs, [0.13, 0.135, 0.128, 0.132, 0.2])
    assert.deepEqual(runs.map((r) => r.style.bold), [false, false, false, false, true])
  })

  test('lines that could not be measured (0) are left plain and do not skew the page', () => {
    const runs = ['a', 'b', 'c', 'd', 'e', 'f'].map(run)
    markBold(runs, [0, 0, 0.1, 0.1, 0.1, 0.1])
    assert.ok(runs.every((r) => !r.style.bold))
  })

  test('with too few lines to know the page, only an unmistakable weight counts', () => {
    const runs = ['a', 'b'].map(run)
    markBold(runs, [0.1, 0.17])
    assert.deepEqual(runs.map((r) => r.style.bold), [false, true])
    const one = [run('x')]
    markBold(one, [0.136])
    assert.equal(one[0].style.bold, false, 'a plain digit on the sample scan reads 0.136')
  })

  test('leaves the rest of the style alone', () => {
    const r = run('a')
    markBold([r], [0.2])
    assert.deepEqual(r.style, { family: 'sans', bold: true, italic: false, size: 10, color: [0, 0, 0] })
  })
})
