import test from 'ava'
import { appNamed, type App } from '../apps.js'
import {
  evenSplit,
  layoutChecksum,
  leafOrder,
  planLayout,
  rowCounts,
  tmuxLayout,
  tooSmallText,
  type Box,
  type FxPlace,
  type Layout,
  type LayoutResult,
  type Size,
} from '../layout.js'

const apps = (...names: string[]) => names.map((name) => appNamed(name))
const fx = appNamed('fx')

const plan = (size: Size, names: string[], withFx = true, place?: FxPlace) => {
  const result = planLayout(
    size,
    apps(...names),
    withFx ? fx : undefined,
    place
  )
  return result
}

/**
The layout planned, or a failed test when it doesn't fit.
*/
const fitted = (result: LayoutResult): Layout => {
  if (!result.ok) {
    throw new Error(
      `Needs ${result.needed.columns}×${result.needed.rows} in ${result.size.columns}×${result.size.rows}`
    )
  }

  return result.layout
}

const needed = (result: LayoutResult): Size => {
  if (result.ok) {
    throw new Error('It fits')
  }

  return result.needed
}

const fits = (
  t: { true: (value: boolean, message?: string) => void },
  layout: Layout,
  all: App[]
) => {
  for (const [index, app] of all.entries()) {
    const box = layout.boxes[index]!
    t.true(
      box.width >= app.minColumns && box.height >= app.minRows,
      `${app.title} ${box.width}×${box.height}`
    )
  }

  // No two boxes overlap, and every box is inside the window.
  const inside = (box: Box) =>
    box.x >= 0 &&
    box.y >= 0 &&
    box.x + box.width <= layout.size.columns &&
    box.y + box.height <= layout.size.rows
  t.true(
    layout.boxes.every((box) => inside(box)),
    'inside'
  )
  for (const [i, a] of layout.boxes.entries()) {
    for (const b of layout.boxes.slice(i + 1)) {
      const apart =
        a.x + a.width < b.x + 1 ||
        b.x + b.width < a.x + 1 ||
        a.y + a.height < b.y + 1 ||
        b.y + b.height < a.y + 1
      t.true(apart, 'apart')
    }
  }
}

test('cells split evenly with a border between', (t) => {
  t.deepEqual(evenSplit(80, 2), [40, 39])
  t.deepEqual(evenSplit(100, 3), [33, 33, 32])
  t.deepEqual(evenSplit(50, 1), [50])
  t.deepEqual(rowCounts(3, 2), [2, 1])
  t.deepEqual(rowCounts(4, 3), [2, 2])
  t.deepEqual(rowCounts(5, 3), [3, 2])
})

const band = ['drums', 'bass', 'synth']

test('a wide window: tFx narrow on the right, the rest side by side', (t) => {
  const layout = fitted(plan({ columns: 220, rows: 40 }, band))
  t.is(layout.fxAt, 'side')
  t.deepEqual(layout.boxes[3], { x: 164, y: 0, width: 56, height: 40 })
  t.deepEqual(layout.rows, [3])
  fits(t, layout, [...apps(...band), fx])
})

test('tFx goes on the side whenever it fits, even with less room', (t) => {
  // Along the top the others would get one row of 31, on the side two rows
  // of 25.
  const size = { columns: 200, rows: 50 }
  const layout = fitted(plan(size, band))
  t.is(layout.fxAt, 'side')
  t.deepEqual(layout.rows, [2, 1])
  fits(t, layout, [...apps(...band), fx])

  const five = ['piano', 'bass', 'guide', 'synth', 'drums']
  const jam = fitted(plan({ columns: 214, rows: 44 }, five))
  t.is(jam.fxAt, 'side')
  t.deepEqual(jam.rows, [3, 2])
  fits(t, jam, [...apps(...five), fx])
})

test('tFx goes in the corner only where nothing else fits', (t) => {
  const five = ['piano', 'bass', 'guide', 'synth', 'drums']
  const size = { columns: 150, rows: 41 }
  t.false(plan(size, five, true, 'side').ok)
  t.false(plan(size, five, true, 'top').ok)
  const layout = fitted(plan(size, five))
  t.is(layout.fxAt, 'corner')
  fits(t, layout, [...apps(...five), fx])
})

test('a tall, narrow window puts tFx along the top', (t) => {
  const layout = fitted(plan({ columns: 100, rows: 60 }, band))
  t.is(layout.fxAt, 'top')
  t.deepEqual(layout.boxes[3], { x: 0, y: 0, width: 100, height: 18 })
  fits(t, layout, [...apps(...band), fx])
})

test('every preset fits a 160×47 window, and each app gets its minimum', (t) => {
  for (const names of [
    band,
    ['piano', 'synth'],
    ['drums', 'sampler'],
    ['drums', 'bass'],
    ['band', 'piano'],
  ]) {
    fits(t, fitted(plan({ columns: 160, rows: 47 }, names)), [
      ...apps(...names),
      fx,
    ])
  }
})

test('all six apps and tFx fit a big window', (t) => {
  const names = ['drums', 'piano', 'bass', 'band', 'sampler', 'synth']
  fits(t, fitted(plan({ columns: 240, rows: 64 }, names)), [
    ...apps(...names),
    fx,
  ])
})

test('a window too small says how big it needs to be', (t) => {
  const size = { columns: 80, rows: 24 }
  const result = plan(size, band)
  t.false(result.ok)
  const smallest = needed(result)
  // The size it names does fit.
  fits(t, fitted(plan(smallest, band)), [...apps(...band), fx])
  t.deepEqual(smallest, { columns: 101, rows: 41 })
  t.is(
    tooSmallText(smallest, size, { appCount: 3, fx: true }),
    `This jam needs a window of at least ${smallest.columns}×${smallest.rows}, so every app has room to draw, and this one is 80×24. Try fewer apps, or --no-fx, or a bigger window (or a smaller font).`
  )
})

test('one app alone fills the window, or says so', (t) => {
  const alone = fitted(plan({ columns: 80, rows: 24 }, ['piano'], false))
  t.deepEqual(alone.boxes, [{ x: 0, y: 0, width: 80, height: 24 }])
  t.is(alone.fxAt, 'none')
  t.deepEqual(needed(plan({ columns: 40, rows: 10 }, ['piano'], false)), {
    columns: 44,
    rows: 12,
  })
})

test('four apps go around tFx in the corner, which has a third of the top', (t) => {
  // The window of a real jam.
  const size = { columns: 214, rows: 44 }
  const names = ['piano', 'bass', 'synth', 'drums']
  const layout = fitted(plan(size, names, true, 'corner'))
  t.is(layout.fxAt, 'corner')
  t.deepEqual(layout.rows, [2, 2])
  t.deepEqual(layout.boxes, [
    { x: 0, y: 0, width: 71, height: 22 },
    { x: 72, y: 0, width: 71, height: 22 },
    { x: 0, y: 23, width: 107, height: 21 },
    { x: 108, y: 23, width: 106, height: 21 },
    { x: 144, y: 0, width: 70, height: 22 },
  ])
  fits(t, layout, [...apps(...names), fx])
  t.true(
    tmuxLayout(layout, [1, 2, 3, 4, 5]).endsWith(
      '214x44,0,0[214x22,0,0{71x22,0,0,1,71x22,72,0,2,70x22,144,0,5},214x21,0,23{107x21,0,23,3,106x21,108,23,4}]'
    )
  )
  t.deepEqual(leafOrder(layout.tree), [0, 1, 4, 2, 3])
})

test('the corner works for any number of apps, and says what it needs', (t) => {
  const names = ['drums', 'piano', 'bass', 'band', 'sampler', 'synth']
  for (let count = 1; count <= names.length; count++) {
    const some = names.slice(0, count)
    const smallest = needed(
      plan({ columns: 60, rows: 10 }, some, true, 'corner')
    )
    for (const size of [smallest, { columns: 240, rows: 80 }]) {
      const layout = fitted(plan(size, some, true, 'corner'))
      t.is(layout.fxAt, 'corner')
      fits(t, layout, [...apps(...some), fx])
    }
  }
})

test('tFx stays where it is told to go', (t) => {
  const size = { columns: 200, rows: 50 }
  t.is(fitted(plan(size, ['drums', 'bass'], true, 'top')).fxAt, 'top')
  t.is(fitted(plan(size, ['drums', 'bass'], true, 'side')).fxAt, 'side')
  t.false(plan({ columns: 100, rows: 60 }, band, true, 'side').ok)
})

test('the checksum is tmux’s own', (t) => {
  // The example in tmux's manual for select-layout.
  t.is(layoutChecksum('159x48,0,0{79x48,0,0,79x48,80,0}'), 'bb62')
})

test('the layout is written as tmux reads it', (t) => {
  const layout = fitted(
    plan({ columns: 120, rows: 60 }, ['drums', 'bass'], true, 'top')
  )
  t.deepEqual(leafOrder(layout.tree), [2, 0, 1])
  const text = tmuxLayout(layout, [5, 6, 7])
  t.is(
    text.slice(5),
    '120x60,0,0[120x18,0,0,7,120x41,0,19{60x41,0,19,5,59x41,61,19,6}]'
  )
  t.is(text.slice(0, 4), layoutChecksum(text.slice(5)))
})
