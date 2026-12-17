import type { Result } from './Insights.tsx'

export function csv({ b, p, baseline }: Result) {
  const rows: (string | number)[][] = [
    [
      'Scenario',
      'Shelter ID',
      'Shelter',
      'Priority',
      'Requested',
      'Planned',
      'Unmet',
      'Nearest first',
      'Closes (min)',
      'Volunteer',
      'Load',
      'ETA (min)',
      'Delay (min)',
      'Stock',
    ],
  ]
  for (const s of b.shelters) {
    const trips = p.trips.filter((t) => t.shelter === s.id)
    const info = [
      b.name,
      s.id,
      s.name,
      s.priority,
      s.need,
      p.coverage[s.id],
      s.need - p.coverage[s.id],
      baseline.coverage[s.id],
      s.closes,
    ]
    if (!trips.length) rows.push([...info, '', 0, '', b.delay, b.stock])
    trips.forEach((t, k) =>
      rows.push([
        ...(k ? [b.name, s.id, s.name, s.priority, '', '', '', '', s.closes] : info),
        b.drivers.find((d) => d.id === t.driver)!.name,
        t.quantity,
        t.eta,
        b.delay,
        b.stock,
      ]),
    )
  }
  return rows
    .map((r) =>
      r
        .map((v) => {
          let str = String(v)
          if (/^\s*[=+@-]/.test(str)) str = "'" + str
          return '"' + str.replaceAll('"', '""') + '"'
        })
        .join(','),
    )
    .join('\r\n')
}
export function download(result: Result) {
  const url = URL.createObjectURL(
    new Blob(['\uFEFF' + csv(result)], { type: 'text/csv;charset=utf-8' }),
  )
  const a = document.createElement('a')
  a.href = url
  a.download = 'WarmLink-' + result.b.name.replaceAll(' ', '-') + '.csv'
  a.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 2000)
}
