import { useId, useRef, useState, memo } from 'react'
import {
  Warehouse,
  Maximize2,
  Plus,
  Minus,
  LocateFixed,
  ChevronLeft,
  ChevronRight,
  ArrowUpRight,
  X,
} from 'lucide-react'
import type { Plan, Shelter } from './engine/model.ts'
import { access } from './engine/access.ts'
import './map-day3.css'
import { mapSlots, type Scenario } from './scenarios.ts'
import { Dialog, priorities, tone } from './ui.tsx'

// A fictional city schematic, drawn locally. Route shapes never enter the solver.
const sites = [
  [487, 115, 'M370 230 L385 209 405 207 414 178 440 168 446 136 477 132 487 115'],
  [656, 213, 'M370 230 L414 232 453 214 488 216 525 197 564 198 606 221 656 213'],
  [146, 172, 'M370 230 L336 217 301 217 284 191 240 195 211 169 181 164 146 172'],
  [517, 350, 'M370 230 L385 261 413 272 427 305 460 306 478 338 517 350'],
  [274, 82, 'M370 230 L348 188 347 158 314 142 308 106 274 82'],
  [181, 331, 'M370 230 L330 258 292 258 273 296 220 300 181 331'],
] as const
const streets = [
  'M-20 108L95 145 146 172 207 211 245 255 306 280 369 340 398 450',
  'M-10 289L125 264 186 271 273 296 324 346 447 377 540 446',
  'M96 -10L138 61 165 87 211 169 224 233 181 331 143 440',
  'M254 -10L274 82 260 121 224 156 181 164 132 205 80 210 -5 182',
  'M386 -12L366 55 380 99 348 157 284 191 252 223 273 296 292 403',
  'M-10 368L118 338 181 331 289 355 329 403 373 440',
  'M10 50L100 91 167 97 274 82 365 54 455 72 487 115 566 111 609 140 700 134 826 58',
  'M-10 238L105 204 119 146 87 103 66 -20',
  'M-10 320L74 286 128 310 180 330 196 404 225 460',
  'M197 -10L222 45 308 106 371 111 439 168 489 216 491 257 550 288 583 322 740 306 832 339',
  'M493 -10L472 58 487 115 530 160 525 197 550 240 581 265 655 274 753 239 878 251',
  'M556 -10L527 69 566 110 561 175 522 218 517 260 478 338 489 425',
  'M413 -8L432 27 414 92 446 136 420 210 413 272 391 316 375 396 350 453',
  'M732 -22L710 74 739 127 696 180 730 237 733 307 710 377 792 432',
  'M831 161L766 171 699 136 664 139 645 106 584 71 540 12',
  'M847 360L769 376 708 376 676 350 599 380 517 350 427 364 372 338 331 310 332 257 336 217 314 142 280 115',
  'M-20 414L44 379 121 378 181 331 220 300 242 243 284 191 308 106',
  'M663 -13L641 83 624 113 666 164 656 213 678 247 649 317 663 394 641 461',
  'M165 432L222 376 302 340 375 299 413 272 489 255 524 198 595 185 650 156 717 180 827 147',
  'M260 2L285 38 319 45 385 115 425 125 516 74 574 81',
  'M281 441L307 387 367 364 427 305 517 311 582 288 627 309 695 261 742 273 812 220',
  ...sites.map((s) => s[2]),
]
const parks = [
  'M24 61l65 20 -7 43 -57 -17z',
  'M296 0L359 0 341 47 307 42Z',
  'M334 65l32 -9 12 41 -24 31 -28 -17z',
  'M386 120l40 9 -6 32 -48 12z',
  'M476 64l41 -30 15 35 -39 31z',
  'M456 144l23 -5 24 22 -17 32 -41 -13z',
  'M175 177l32 -1 15 36 -30 -8z',
  'M76 298l62 -19 24 20 -44 25 -46 -4z',
  'M128 347l46 -12 10 65 -74 12z',
  'M318 272l-42 29 27 28 22 -18z',
  'M428 311l30 1 16 22 -42 20z',
  'M499 231l28 -11 18 28 -36 9z',
  'M734 251l64 6 -19 45 -41 -2z',
  'M660 102l26 -20 22 28 -34 24z',
  'M704 327l25 1 -15 35 -26 -13z',
  'M2 395l40 -21 26 53 -66 14z',
  'M497 378l38 9 25 41 -52 -4z',
  'M360 388l25 -12 13 61 -61 -4z',
  'M185 38l24 5 -8 29 -26 -5z',
  'M71 188l33 0 -12 22 -34 0z',
]
const river = 'M605 -25 C550 50 658 74 593 161 S669 246 601 325 Q575 358 607 450'
const labels = [
  [86, 102, 'SHASTRI NAGAR'],
  [153, 260, 'KAROL BAGH'],
  [271, 379, 'PAHARGANJ'],
  [446, 52, 'CIVIL LINES'],
  [493, 258, 'OLD DELHI'],
  [731, 103, 'SEELAMPUR'],
  [723, 333, 'GANDHI NAGAR'],
  [289, 179, 'SADAR BAZAR'],
] as const
const City = memo(function City() {
  const id = useId().replace(/[^a-z0-9]/gi, '')
  return (
    <svg className="streets" viewBox="0 0 820 420" preserveAspectRatio="none" aria-hidden>
      <defs>
        {[17, -18, 38, -6, 74].map((a, i) => (
          <pattern
            key={i}
            id={id + i}
            width={92 + i * 2}
            height={75 + i * 3}
            patternUnits="userSpaceOnUse"
            patternTransform={'rotate(' + a + ')'}
          >
            <rect width="105" height="90" fill="#efeee9" />
            <path
              d="M0 0H110 M0 0V100 M0 27H47V0 M46 27V80 M0 59H45 M17 27V59 M46 14H100 M46 51H100 M77 52V14 M60 14V0 M0 13H29V28 M30 58V90"
              stroke="#fff"
              strokeWidth="2.2"
              fill="none"
            />
            <path
              d="M22 32h19v13h-19z M49 56h33v8H49z M51 20h15v13H51z M7 3h14v5H7z"
              fill="#e7e6df"
            />
          </pattern>
        ))}
      </defs>
      <rect width="820" height="420" fill={'url(#' + id + '0)'} />
      <path
        d="M0 230L131 207 192 290 334 305 429 420H0Z M318 0L401 162 506 198 664 0Z"
        fill={'url(#' + id + '1)'}
      />
      <path
        d="M0 0H249L279 81 175 165 0 112Z M343 243L521 187 663 300 623 434 408 421Z"
        fill={'url(#' + id + '2)'}
      />
      <path
        d="M294 0L325 114 367 243 211 297 148 178Z M639 0H820V423H630Z"
        fill={'url(#' + id + '3)'}
      />
      <path
        d="M522 74L640 65 585 277 490 220Z M0 150L102 185 70 284 0 309Z"
        fill={'url(#' + id + '4)'}
      />
      {parks.map((d) => (
        <path key={d} d={d} fill="#cfe4c6" />
      ))}
      <path d={river} stroke="#d5e9ce" strokeWidth="78" fill="none" />
      <path d={river} stroke="#acd8ed" strokeWidth="43" fill="none" />
      <path d="M600 177Q586 205 625 235Q607 209 600 177" fill="#cfe4c6" />
      <path d="M205 -10Q330 118 318 221 T384 430" stroke="#d2d1c9" strokeWidth="5" fill="none" />
      <path
        d="M205 -10Q330 118 318 221 T384 430"
        stroke="#fcfbf8"
        strokeWidth="3"
        strokeDasharray="4 3"
        fill="none"
      />
      {[0, 1].map((layer) => (
        <g key={layer} fill="none" strokeLinejoin="round" strokeLinecap="round">
          {streets.map((d, i) => (
            <path
              d={d}
              key={d}
              stroke={layer ? (i % 6 === 0 ? '#ffedc5' : '#fff') : '#dfddd5'}
              strokeWidth={(layer ? 4.3 : 6.2) + (i % 6 === 0 ? 3 : 0)}
            />
          ))}
        </g>
      ))}
      {labels.map(([x, y, n]) => (
        <text
          key={n}
          x={x}
          y={y}
          textAnchor="middle"
          fontSize="10"
          letterSpacing="1.3"
          fontWeight="600"
          fill="#898d86"
        >
          {n}
        </text>
      ))}
      <text
        x="604"
        y="357"
        transform="rotate(-83 604 357)"
        fontSize="12"
        fontStyle="italic"
        letterSpacing="2"
        fill="#4585ab"
      >
        Yamuna
      </text>
    </svg>
  )
})
type MapProps = {
  batch: Scenario
  plan: Plan
  previous?: Plan
  onSelect: (j: number) => void
}

// Compare the trips within a shelter by driver ID. A time change alone is
// different from a reassignment, even when the final quantities are equal.
function routeInfo({ batch, plan, previous }: MapProps, site: Shelter) {
  const id = site.id
  const quantity = plan.coverage[id]
  const trips = plan.trips.filter((t) => t.shelter === id)
  const before = previous?.coverage[id]
  let change = ''
  let badge = ''
  let rank = 0
  if (previous && typeof before === 'number') {
    const old = previous.trips.filter((t) => t.shelter === id)
    const byDriver = new Map(old.map((t) => [t.driver, t]))
    if (before !== quantity) {
      change = quantity === 0 ? 'Route lost' : before === 0 ? 'New route' : 'Load changed'
      badge = before + ' → ' + quantity
      rank = quantity === 0 ? 5 : quantity < before ? 4 : 3
    } else if (old.length !== trips.length || trips.some((t) => !byDriver.has(t.driver))) {
      badge = 'Reassigned'
      change = 'Volunteers changed'
      rank = 2
    } else if (trips.some((t) => byDriver.get(t.driver)?.quantity !== t.quantity)) {
      badge = 'Loads'
      change = 'Loads redistributed'
      rank = 2
    } else if (trips.some((t) => byDriver.get(t.driver)?.eta !== t.eta)) {
      badge = 'ETA'
      change = 'Arrival time changed'
      rank = 1
    }
  }
  let summary: string
  if (trips.length) {
    const latest = Math.max(...trips.map((t) => t.eta))
    const margin = site.closes - latest
    const names = trips.map(
      (t) => batch.drivers.find((d) => d.id === t.driver)!.name + ' · ' + t.eta + ' min',
    )
    summary =
      names.join(' / ') +
      ' · ' +
      (trips.length > 1 ? 'Last arrival ' : '') +
      (margin ? margin + ' min early' : 'at closing')
  } else {
    const { earliest, eligible } = access(batch, site)
    summary = !isFinite(earliest)
      ? 'No available volunteers'
      : !eligible.length
        ? 'Fastest arrival ' + earliest + ' min · ' + (earliest - site.closes) + ' min late'
        : !batch.stock
          ? 'No blankets in stock'
          : !plan.remaining
            ? 'All stock assigned to other shelters'
            : 'No trip assigned in this plan'
  }
  return { site, quantity, summary, badge, change, rank, lost: quantity === 0 && !!before }
}
type Route = ReturnType<typeof routeInfo>
function View({
  batch,
  onSelect,
  routes,
  active,
  focus,
}: MapProps & {
  routes: Route[]
  active: number
  focus: (index: number) => void
}) {
  const slots = mapSlots(batch.shelters)
  const current = routes[active]
  const [zoom, Z] = useState(1),
    [pos, P] = useState([0, 0])
  const drag = useRef<number[] | null>(null)
  function move(x: number, y: number, z: number) {
    const clamp = (v: number) => Math.min((z - 1) * 50, Math.max(-(z - 1) * 50, v))
    P([clamp(x), clamp(y)])
    Z(z)
  }
  const point = (x: number, y: number) => ({ left: x / 8.2 + '%', top: y / 4.2 + '%' })
  function centerRoute(index: number) {
    focus(index)
    if (zoom > 1) {
      const [x, y] = sites[slots[index]]
      move((50 - x / 8.2) * zoom, (50 - y / 4.2) * zoom, zoom)
    }
  }
  return (
    <>
      <div
        className={'atlas' + (zoom > 1 ? ' pannable' : '')}
        onPointerDown={(e) => {
          if (zoom <= 1 || (e.target as HTMLElement).closest('button')) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drag.current = [e.clientX, e.clientY, ...pos]
        }}
        onPointerMove={(e) => {
          if (!drag.current) return
          const [x, y, l, t] = drag.current
          move(
            l + (100 * (e.clientX - x)) / e.currentTarget.clientWidth,
            t + (100 * (e.clientY - y)) / e.currentTarget.clientHeight,
            zoom,
          )
        }}
        onLostPointerCapture={() => (drag.current = null)}
        onPointerUp={() => (drag.current = null)}
      >
        <div
          className="plane"
          style={{
            width: zoom * 100 + '%',
            height: zoom * 100 + '%',
            left: 50 - 50 * zoom + pos[0] + '%',
            top: 50 - 50 * zoom + pos[1] + '%',
          }}
        >
          <City />
          <svg className="streets" viewBox="0 0 820 420" preserveAspectRatio="none" aria-hidden>
            {routes.map(
              ({ site, quantity, lost }, j) =>
                (quantity > 0 || lost) && (
                  <g
                    key={site.id}
                    className={tone(site.priority)}
                    fill="none"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  >
                    <path
                      d={sites[slots[j]][2]}
                      stroke="white"
                      strokeWidth={active === j ? 10 : 8}
                    />
                    <path
                      d={sites[slots[j]][2]}
                      stroke={lost ? '#737a87' : 'var(--hue)'}
                      strokeDasharray={lost ? '6 9' : undefined}
                      strokeWidth={active === j ? 6 : 4}
                      opacity={active === j ? 1 : 0.86}
                    />
                  </g>
                ),
            )}
          </svg>
          {routes.map(({ site, quantity, badge, change, lost }, j) => {
            const flag = badge || (quantity < site.need ? quantity + '/' + site.need : '')
            return (
              <button
                key={site.id}
                onClick={() => {
                  focus(j)
                  onSelect(j)
                }}
                onMouseEnter={() => focus(j)}
                onFocus={(e) =>
                  e.currentTarget.matches(':focus-visible') ? centerRoute(j) : focus(j)
                }
                aria-label={[site.name, quantity + ' of ' + site.need + ' blankets', change]
                  .filter(Boolean)
                  .join(', ')}
                aria-current={active === j ? 'true' : undefined}
                className={
                  'pin ' +
                  tone(site.priority) +
                  (!quantity ? ' missed' : quantity < site.need ? ' partial' : '')
                }
                style={point(sites[slots[j]][0], sites[slots[j]][1])}
              >
                <strong>{j + 1}</strong>
                {flag && (
                  <small className={'route-flag' + (lost ? ' lost' : badge ? ' changed' : '')}>
                    {flag}
                  </small>
                )}
                <span>{site.name}</span>
              </button>
            )
          })}
          <div className="pin hub" style={point(370, 230)}>
            <strong>
              <Warehouse size={19} />
            </strong>
            <span>{batch.hub}</span>
          </div>
        </div>
        <div className="mapTools">
          <button
            aria-label="Zoom in"
            disabled={zoom >= 2.5}
            onClick={() => move(pos[0], pos[1], zoom + 0.5)}
          >
            <Plus />
          </button>
          <button
            aria-label="Zoom out"
            disabled={zoom <= 1}
            onClick={() => move(pos[0], pos[1], zoom - 0.5)}
          >
            <Minus />
          </button>
          <button aria-label="Recenter map" onClick={() => move(0, 0, 1)}>
            <LocateFixed />
          </button>
        </div>
        <small className="attribution">Illustrative map</small>
      </div>
      {current && (
        <div className={'route-inspector ' + tone(current.site.priority)}>
          <button
            className="route-details"
            onClick={() => onSelect(active)}
            aria-label={'View details for ' + current.site.name}
          >
            <b>{active + 1}</b>
            <span aria-live="polite" aria-atomic="true">
              <span className="route-info">
                <strong>
                  {current.site.name} <ArrowUpRight aria-hidden />
                </strong>
                <span>
                  {current.quantity}/{current.site.need} blankets
                </span>
                {current.change && <em>{current.change}</em>}
              </span>
              <span className="route-assignment">{current.summary}</span>
            </span>
          </button>
          {routes.length > 1 && (
            <div className="route-cycle">
              <button
                aria-label="Previous shelter on map"
                onClick={() => centerRoute((active + routes.length - 1) % routes.length)}
              >
                <ChevronLeft />
              </button>
              <button
                aria-label="Next shelter on map"
                onClick={() => centerRoute((active + 1) % routes.length)}
              >
                <ChevronRight />
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}

export function CityMap(props: MapProps) {
  const [large, L] = useState(false)
  const [selection, setSelection] = useState<{ plan: Plan; index: number }>()
  const routes = props.batch.shelters.map((site) => routeInfo(props, site))
  const initial = routes.reduce((best, r, j) => (r.rank > routes[best].rank ? j : best), 0)
  const active = selection?.plan === props.plan ? selection.index : initial
  function focus(index: number) {
    if (index !== active) setSelection({ plan: props.plan, index })
  }
  const panel = (isLarge: boolean) => (
    <>
      <div className="panelTop">
        <h2>Dispatch map</h2>
        <div className="legend">
          {priorities.map((p) => (
            <span key={p} className={tone(p)}>
              <i />
              {p}
            </span>
          ))}
        </div>
        <button
          className="square"
          aria-label={isLarge ? 'Close map' : 'Expand map'}
          onClick={() => L(!isLarge)}
        >
          {isLarge ? <X /> : <Maximize2 />}
        </button>
      </div>
      <View
        {...props}
        routes={routes}
        active={active}
        focus={focus}
        onSelect={(j) => {
          L(false)
          props.onSelect(j)
        }}
      />
    </>
  )
  return (
    <section className="card map">
      {panel(false)}
      {large && (
        <Dialog label="Expanded dispatch map" close={() => L(false)} className="expanded">
          {panel(true)}
        </Dialog>
      )}
    </section>
  )
}
