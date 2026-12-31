import type { App } from './apps.js'

export type Size = { readonly columns: number; readonly rows: number }

export type Box = {
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
}

/**
Where tFx goes: beside the others, above them, in the corner with a third of
the top row, or the first of those that fits.
*/
export type FxPlace = 'auto' | 'side' | 'top' | 'corner'

export const FX_PLACES: readonly FxPlace[] = ['auto', 'side', 'top', 'corner']

/**
The most apps beside tFx in the corner, so that each has a third as well.
*/
const BESIDE_CORNER = 2

export type LayoutNode =
  | { readonly box: Box; readonly pane: number }
  | {
      readonly box: Box
      /**
      `columns` puts the children side by side, `rows` one above another.
      */
      readonly split: 'columns' | 'rows'
      readonly children: readonly LayoutNode[]
    }

export type Layout = {
  readonly size: Size
  readonly fxAt: 'corner' | 'side' | 'top' | 'none'
  /**
  The apps per row of the grid the apps besides tFx are tiled in.
  */
  readonly rows: readonly number[]
  readonly tree: LayoutNode
  /**
  Each pane's box, in jam order: the apps, then tFx.
  */
  readonly boxes: readonly Box[]
}

export type LayoutResult =
  | { readonly ok: true; readonly layout: Layout }
  | {
      readonly ok: false
      /**
      The smallest window this jam fits in.
      */
      readonly needed: Size
      readonly size: Size
    }

/**
`total` cells cut into `count` parts with a one-cell border between each,
the first parts a cell bigger where it doesn't divide evenly.
*/
export const evenSplit = (total: number, count: number): number[] => {
  const room = total - (count - 1)
  const base = Math.floor(room / count)
  const extra = room - base * count
  return Array.from({ length: count }, (_, index) =>
    index < extra ? base + 1 : base
  )
}

/**
How many apps go on each row when `count` apps are tiled at most `columns`
to a row: as even as it can be, fuller rows first.
*/
export const rowCounts = (count: number, columns: number): number[] => {
  const rows = Math.ceil(count / columns)
  const base = Math.floor(count / rows)
  const extra = count - base * rows
  return Array.from({ length: rows }, (_, index) =>
    index < extra ? base + 1 : base
  )
}

type Grid = {
  readonly tree: LayoutNode
  readonly boxes: Box[]
  readonly score: number
  /**
  TFx's box, when it is in the corner.
  */
  readonly corner?: Box
}

/**
How well each app fits its box, as the worst of each app's room over its
minimum: 1 or more fits.
*/
const fitScore = (apps: readonly App[], boxes: readonly Box[]): number =>
  Math.min(
    ...apps.map((app, index) => {
      const box = boxes[index]!
      return Math.min(box.width / app.minColumns, box.height / app.minRows)
    })
  )

const tileGrid = (
  apps: readonly App[],
  area: Box,
  counts: readonly number[],
  cornerWidth?: number
): Grid => {
  const heights = evenSplit(area.height, counts.length)
  const boxes: Box[] = []
  const rowNodes: LayoutNode[] = []
  let { y } = area
  let pane = 0
  let corner: Box | undefined
  for (const [row, count] of counts.entries()) {
    const height = heights[row]!
    const hasCorner = row === 0 && cornerWidth !== undefined
    const widths = evenSplit(
      hasCorner ? area.width - cornerWidth - 1 : area.width,
      count
    )
    let { x } = area
    const cells: LayoutNode[] = []
    for (const width of widths) {
      const box = { x, y, width, height }
      boxes.push(box)
      cells.push({ box, pane })
      pane++
      x += width + 1
    }

    if (hasCorner) {
      corner = { x, y, width: cornerWidth, height }
      cells.push({ box: corner, pane: apps.length })
    }

    const rowBox = { x: area.x, y, width: area.width, height }
    rowNodes.push(
      cells.length === 1
        ? cells[0]!
        : { box: rowBox, split: 'columns', children: cells }
    )
    y += height + 1
  }

  const tree: LayoutNode =
    rowNodes.length === 1
      ? rowNodes[0]!
      : { box: area, split: 'rows', children: rowNodes }
  return {
    tree,
    boxes,
    score: fitScore(apps, boxes),
    ...(corner !== undefined && { corner }),
  }
}

/**
The smallest area these apps fit in when tiled `counts` to a row, with the
rows the same height and the boxes in a row the same width.
*/
const gridNeeds = (apps: readonly App[], counts: readonly number[]): Size => {
  let start = 0
  let columns = 0
  let tallest = 0
  for (const count of counts) {
    const row = apps.slice(start, start + count)
    start += count
    const widest = Math.max(...row.map((app) => app.minColumns))
    columns = Math.max(columns, count * widest + count - 1)
    tallest = Math.max(tallest, ...row.map((app) => app.minRows))
  }

  return { columns, rows: counts.length * tallest + counts.length - 1 }
}

type Candidate = {
  readonly fxAt: Layout['fxAt']
  readonly counts: number[]
  readonly area: Box
  readonly fxBox?: Box
  /**
  How wide tFx is at the end of the first row, in the corner.
  */
  readonly cornerWidth?: number
  readonly needed: Size
}

/**
The ways to tile the apps with tFx at the end of the first row, about a third
of the window wide: one or two apps beside it, and the rest below.
*/
const cornerCandidates = (
  size: Size,
  apps: readonly App[],
  fx: App
): Candidate[] => {
  const result: Candidate[] = []
  // The rows are all as high as the highest needs.
  const tallest = Math.max(fx.minRows, ...apps.map(({ minRows }) => minRows))
  const third = Math.floor((size.columns - 2) / 3)
  for (
    let beside = Math.min(BESIDE_CORNER, apps.length);
    beside >= 1;
    beside--
  ) {
    const first = gridNeeds(apps.slice(0, beside), [beside])
    const room = size.columns - first.columns - 1
    const below = apps.slice(beside)
    const rest =
      below.length === 0
        ? [[]]
        : below.map((_, index) => rowCounts(below.length, index + 1))
    for (const counts of rest) {
      const others =
        counts.length === 0 ? { columns: 0, rows: 0 } : gridNeeds(below, counts)
      const rows = counts.length + 1
      result.push({
        fxAt: 'corner',
        counts: [beside, ...counts],
        area: { x: 0, y: 0, width: size.columns, height: size.rows },
        cornerWidth: Math.max(fx.minColumns, Math.min(third, room)),
        needed: {
          columns: Math.max(first.columns + 1 + fx.minColumns, others.columns),
          rows: rows * tallest + rows - 1,
        },
      })
    }
  }

  return result
}

const candidates = (
  size: Size,
  apps: readonly App[],
  fx: App | undefined,
  place: FxPlace
): Candidate[] => {
  if (fx !== undefined && place === 'corner') {
    return cornerCandidates(size, apps, fx)
  }

  const result: Candidate[] = []
  const places: Array<'side' | 'top' | 'none'> =
    fx === undefined
      ? ['none']
      : place === 'side' || place === 'top'
        ? [place]
        : []
  for (let columns = 1; columns <= apps.length; columns++) {
    const counts = rowCounts(apps.length, columns)
    // The same row counts come back for more than one column count.
    if (
      result.some(
        (candidate) => candidate.counts.join(',') === counts.join(',')
      )
    ) {
      continue
    }

    const grid = gridNeeds(apps, counts)
    for (const fxAt of places) {
      if (fx === undefined || fxAt === 'none') {
        result.push({
          fxAt,
          counts,
          area: { x: 0, y: 0, width: size.columns, height: size.rows },
          needed: grid,
        })
      } else if (fxAt === 'side') {
        const width = size.columns - fx.minColumns - 1
        result.push({
          fxAt,
          counts,
          area: { x: 0, y: 0, width, height: size.rows },
          fxBox: {
            x: width + 1,
            y: 0,
            width: fx.minColumns,
            height: size.rows,
          },
          needed: {
            columns: grid.columns + 1 + fx.minColumns,
            rows: Math.max(grid.rows, fx.minRows),
          },
        })
      } else {
        const height = size.rows - fx.minRows - 1
        result.push({
          fxAt,
          counts,
          area: { x: 0, y: fx.minRows + 1, width: size.columns, height },
          fxBox: { x: 0, y: 0, width: size.columns, height: fx.minRows },
          needed: {
            columns: Math.max(grid.columns, fx.minColumns),
            rows: grid.rows + 1 + fx.minRows,
          },
        })
      }
    }
  }

  return result
}

/**
How big a window of `size` gets when it grows to what's needed: of the sizes
that would fit, the smallest of these is the nearest.
*/
const grown = (needed: Size, size: Size): number =>
  Math.max(needed.columns, size.columns) * Math.max(needed.rows, size.rows)

/**
TFx on the side whenever that fits, then along the top, and in the corner
before giving up.
*/
const planAnywhere = (
  size: Size,
  apps: readonly App[],
  fx: App
): LayoutResult => {
  let nearest: LayoutResult | undefined
  for (const place of ['side', 'top', 'corner'] as const) {
    const result = planLayout(size, apps, fx, place)
    if (result.ok) {
      return result
    }

    if (
      nearest === undefined ||
      nearest.ok ||
      grown(result.needed, size) < grown(nearest.needed, size)
    ) {
      nearest = result
    }
  }

  return nearest!
}

/**
Lay the jam out in a window of `size`: tFx (when there is one) in a strip
as narrow as it can draw in, on the right or along the top, or in the corner
with a third of the top row, and the other apps tiled in the rest, each at
least its minimum size. Of the ways to tile them that fit, the one with the
most room for the most cramped app wins. When none fits, the window nearest
this one that would.
*/
export const planLayout = (
  size: Size,
  apps: readonly App[],
  fx?: App,
  place: FxPlace = 'auto'
): LayoutResult => {
  if (fx !== undefined && place === 'auto') {
    return planAnywhere(size, apps, fx)
  }

  const all = fx === undefined ? apps : [...apps, fx]
  let best: { layout: Layout; score: number } | undefined
  let smallest: Size | undefined
  for (const candidate of candidates(size, apps, fx, place)) {
    const { needed } = candidate
    if (smallest === undefined || grown(needed, size) < grown(smallest, size)) {
      smallest = needed
    }

    if (needed.columns > size.columns || needed.rows > size.rows) {
      continue
    }

    const grid = tileGrid(
      apps,
      candidate.area,
      candidate.counts,
      candidate.cornerWidth
    )
    const fxBox = grid.corner ?? candidate.fxBox
    const boxes = fxBox === undefined ? grid.boxes : [...grid.boxes, fxBox]
    // How big tFx is was settled above, so only the others' room
    // counts towards which way is best.
    const { score } = grid
    if (
      fitScore(all, boxes) < 1 ||
      (best !== undefined && score <= best.score)
    ) {
      continue
    }

    const whole = { x: 0, y: 0, width: size.columns, height: size.rows }
    const fxLeaf =
      candidate.fxBox === undefined
        ? undefined
        : { box: candidate.fxBox, pane: apps.length }
    const tree: LayoutNode =
      fxLeaf === undefined
        ? grid.tree
        : candidate.fxAt === 'side'
          ? { box: whole, split: 'columns', children: [grid.tree, fxLeaf] }
          : { box: whole, split: 'rows', children: [fxLeaf, grid.tree] }
    best = {
      score,
      layout: {
        size,
        fxAt: candidate.fxAt,
        rows: candidate.counts,
        tree,
        boxes,
      },
    }
  }

  return best === undefined
    ? { ok: false, needed: smallest!, size }
    : { ok: true, layout: best.layout }
}

/**
Tmux's checksum over a layout, which `select-layout` checks.
*/
export const layoutChecksum = (text: string): string => {
  let sum = 0
  for (const character of text) {
    // eslint-disable-next-line no-bitwise -- tmux's own 16-bit rotate
    sum = ((sum >> 1) + ((sum & 1) << 15) + character.codePointAt(0)!) & 0xff_ff
  }

  return sum.toString(16).padStart(4, '0')
}

const nodeText = (node: LayoutNode, paneIds: readonly number[]): string => {
  const { box } = node
  const head = `${box.width}x${box.height},${box.x},${box.y}`
  if ('pane' in node) {
    return `${head},${paneIds[node.pane]}`
  }

  const inner = node.children.map((child) => nodeText(child, paneIds)).join(',')
  return node.split === 'columns' ? `${head}{${inner}}` : `${head}[${inner}]`
}

/**
The panes in the order tmux fills a layout's places: depth first, left to
right and top to bottom.
*/
export const leafOrder = (node: LayoutNode): number[] =>
  'pane' in node
    ? [node.pane]
    : node.children.flatMap((child) => leafOrder(child))

/**
The layout as tmux's `select-layout` reads it, given each pane's tmux id
(the number in `%3`), in jam order.
*/
export const tmuxLayout = (
  layout: Layout,
  paneIds: readonly number[]
): string => {
  const text = nodeText(layout.tree, paneIds)
  return `${layoutChecksum(text)},${text}`
}

/**
What to say when the window is too small for the jam.
*/
export const tooSmallText = (
  needed: Size,
  size: Size,
  { appCount, fx }: { appCount: number; fx: boolean }
): string => {
  const tips = [
    ...(appCount > 1 ? ['fewer apps'] : []),
    ...(fx ? ['--no-fx'] : []),
    'a bigger window (or a smaller font)',
  ]
  return (
    `This jam needs a window of at least ${needed.columns}×${needed.rows}, so every app has room to draw, ` +
    `and this one is ${size.columns}×${size.rows}. Try ${tips.join(', or ')}.`
  )
}
