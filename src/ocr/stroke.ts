import type { TextRun } from '../engine/types.ts'

/**
 * How heavy is the lettering in a box cut out of a scan? Returns the typical pen-stroke width as a fraction of the
 * height of the letters (top of the capitals down to the baseline), or 0 when the box has too little contrast or too
 * few strokes to tell. A plain weight comes out near 0.10–0.12, a bold one 0.15 and up.
 *
 * `lum` is the box's brightness, 0 (black) to 255 (white), row by row. `ref` is that letter height in pixels (the
 * box also holds the tails of g, y, p…, which must not count: a line with them is taller but not lighter).
 */
export function strokeRatio(lum: ArrayLike<number>, w: number, h: number, ref = h): number {
  ref = Math.min(h, ref)
  if (w < 6 || ref < 12) return 0 // too small to tell weight from blur
  const hist = new Uint32Array(256)
  for (let i = 0; i < w * h; i++) hist[Math.max(0, Math.min(255, Math.round(lum[i])))]++
  const total = w * h
  // paper = the bright end (most of a text box is paper); ink = the dark end
  let acc = 0
  let paper = 255
  for (let v = 255; v >= 0; v--) {
    acc += hist[v]
    if (acc >= total * 0.3) {
      paper = v
      break
    }
  }
  let sum = 0
  let n = 0
  const want = Math.ceil(total * 0.05)
  for (let v = 0; v < 256 && n < want; v++) {
    const take = Math.min(hist[v], want - n)
    sum += v * take
    n += take
  }
  const core = n ? sum / n : 0
  const range = paper - core
  if (range < 70) return 0
  // darkness 0 (paper) … 1 (ink core); a stroke is a run of pixels with darkness > 0.3, its width the darkness it holds
  const dark = (i: number) => Math.max(0, Math.min(1, (paper - lum[i]) / range))
  const widths: number[] = []
  const y0 = Math.floor(ref * 0.3)
  const y1 = Math.min(h, Math.ceil(ref * 0.85))
  const longest = ref * 0.45 // anything longer is a crossbar, not a stem
  for (let y = y0; y < y1; y++) {
    let run = 0
    let mass = 0
    for (let x = 0; x <= w; x++) {
      const d = x < w ? dark(y * w + x) : 0
      if (d > 0.3) {
        run++
        mass += d
      } else if (run) {
        if (run < longest) widths.push(Math.min(mass, run + 0.5))
        run = 0
        mass = 0
      }
    }
  }
  if (widths.length < 8) return 0
  widths.sort((a, b) => a - b)
  return widths[widths.length >> 1] / ref
}

/**
 * A scanned line is bold when its pen strokes are clearly heavier than the page's usual ones. Judged against the page,
 * not a fixed number: how thick a stroke looks depends on the scanner's blur and resolution, which are the same for
 * every line of one page.
 */
export function markBold(runs: TextRun[], strokes: number[]): void {
  const known = strokes.filter((v) => v > 0).sort((a, b) => a - b)
  const usual = known.length >= 4 ? known[known.length >> 1] : 0
  const limit = usual ? Math.max(MIN_BOLD_STROKE, usual * 1.25) : ALONE_BOLD_STROKE
  runs.forEach((r, i) => {
    if (strokes[i] >= limit) r.style = { ...r.style, bold: true }
  })
}

/** Never call a line bold below this stroke weight, whatever the rest of the page looks like. */
const MIN_BOLD_STROKE = 0.12
/** With too few lines to know what is usual on the page, only an unmistakable weight counts. */
const ALONE_BOLD_STROKE = 0.15
